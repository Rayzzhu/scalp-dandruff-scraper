import * as THREE from '../../vendor/three.module.min.js';
import { createRayHit } from '../bvh.js';
import { partCenterX, getScalpHeight } from '../scalp.js';
import { createCuppedFlakeGeo } from '../flakes.js';
import { createKeratinPlugGeo, ResidueBatch } from '../plugs.js';

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const COLS = 56, ROWS = 44, STRIDE = COLS + 1;
const UP = new THREE.Vector3(0, 1, 0);
// Maximum density at the 1.6× setting. Unused instance slots are never drawn.
const CORE_CAPACITY = 864, FLAKE_CAPACITY = 2688;

// Fine pressed charcoal fibres, with a lighter heat-sealed border.
function makeClothTexture() {
  const side = 256;
  const data = new Uint8Array(side * side * 4);
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const i = (y * side + x) * 4;
      const edge = Math.min(x, y, side - x - 1, side - y - 1);
      const fibre = 10 * Math.sin(1.35 * x + 0.6 * Math.sin(y * 0.47));
      const grain = Math.random() * 50 + fibre;
      const value = (edge < 3 ? 192 : edge === 4 ? 76 : 121) + grain;
      data[i] = data[i + 1] = data[i + 2] = value;
      data[i + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, side, side);
  tex.generateMipmaps = true;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function makeTab() {
  const tab = new THREE.Group();
  const pad = new THREE.Shape();
  pad.moveTo(-0.32, 0.08);
  pad.lineTo(0.32, 0.08);
  pad.lineTo(0.32, -0.18);
  pad.quadraticCurveTo(0.32, -0.36, 0.14, -0.36);
  pad.lineTo(-0.14, -0.36);
  pad.quadraticCurveTo(-0.32, -0.36, -0.32, -0.18);
  const mat = new THREE.MeshStandardMaterial({
    color: 0xb58c62, emissive: 0x88603a, emissiveIntensity: 0.22,
    roughness: 0.55, side: THREE.DoubleSide,
  });
  const chevron = new THREE.Shape([
    new THREE.Vector2(-0.15, -0.19), new THREE.Vector2(0, -0.035),
    new THREE.Vector2(0.15, -0.19), new THREE.Vector2(0.11, -0.23),
    new THREE.Vector2(0, -0.12), new THREE.Vector2(-0.11, -0.23),
  ]);
  const arrow = new THREE.Mesh(new THREE.ShapeGeometry(chevron),
    new THREE.MeshBasicMaterial({ color: 0xfff6dc, side: THREE.DoubleSide }));
  arrow.position.z = 0.008;
  tab.add(new THREE.Mesh(new THREE.ShapeGeometry(pad), mat), arrow);
  return tab;
}

export class StripTool {
  constructor(flakeSystem, plugSystem = null, faceSystem = null) {
    this.flakes = flakeSystem;
    this.plugs = plugSystem;
    this.face = faceSystem;
    this.group = new THREE.Group();
    this.group.visible = false;
    this.zone = 'scalp';
    this.state = 'idle';
    this.bondDuration = 1.4;
    this.centerZ = 0;
    this.noseCenterX = -0.06;
    this.noseCenterY = -8.05;
    this.geo = new THREE.PlaneGeometry(2, 2, COLS, ROWS);
    this.geo.attributes.position.setUsage(THREE.DynamicDrawUsage);
    this.geo.attributes.normal.setUsage(THREE.DynamicDrawUsage);
    this._surface = createRayHit();
    const cloth = makeClothTexture();
    this.mat = new THREE.MeshStandardMaterial({
      color: 0x504944, map: cloth, bumpMap: cloth, bumpScale: 0.005,
      roughness: 0.89, side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.tabGroup = makeTab();
    this.tabMat = this.tabGroup.children[0].material;
    this.arrowMesh = this.tabGroup.children[1];
    this.group.add(this.mesh, this.tabGroup);

    this.capturedItems = [];
    this.cores = new ResidueBatch(CORE_CAPACITY, createKeratinPlugGeo(),
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.44 }));
    this.chips = new ResidueBatch(FLAKE_CAPACITY, createCuppedFlakeGeo(5, 0.012, 10, 0.21),
      new THREE.MeshStandardMaterial({
        vertexColors: true, roughness: 0.69, side: THREE.DoubleSide,
        transparent: true, forceSinglePass: true,
      }));
    this.group.add(this.cores.mesh, this.chips.mesh);
    this._depth = new Float32Array(STRIDE * (ROWS + 1));
    this._rest = new Float32Array(this._depth.length);
    this._bottom = new Float32Array(STRIDE);
    this._top = new Float32Array(STRIDE);
    this._normal = new THREE.Vector3();
    this._temp = new THREE.Vector3();
  }

  apply(sizeMode = 'regular', zone = 'scalp', onComplete = null) {
    this.sizeMode = sizeMode;
    this.zone = zone;
    this._onComplete = onComplete;
    this.state = 'bonding';
    this.bondTimer = this.peelProgress = 0;
    this.clearCaptured();
    this.mat.roughness = 0.48;
    this.tabMat.emissiveIntensity = 0.2;
    this.arrowMesh.visible = false;
    this.group.visible = true;
    const large = sizeMode === 'large';
    this.isNose = zone === 'face';
    this.halfW = this.isNose ? (large ? 2.40 : 1.95) : (large ? 1.22 : 0.95);
    this.halfLen = this.isNose ? (large ? 1.32 : 1.12) : (large ? 3.8 : 2.9);
    this._buildContactSheet();
    if (this.isNose) this.plugs.pressUnderSheet((x, y) => this._coversNose(x, y));
    this._updateDeformedGeometry();
  }

  hide() {
    this.group.visible = false;
    this.state = 'idle';
    this._onComplete = null;
    this.clearCaptured();
  }

  isNearPullTab(worldPos) {
    return this.group.visible && !!worldPos && worldPos.distanceTo(this.tabGroup.position) <= 2.45;
  }

  clearCaptured() {
    this.capturedItems.length = 0;
    this.cores.mesh.count = this.chips.mesh.count = 0;
  }

  update(dt) {
    if (!this.group.visible) return;
    if (this.state === 'bonding') {
      this.bondTimer += dt;
      const t = Math.min(1, this.bondTimer / this.bondDuration);
      this.mat.roughness = lerp(0.48, 0.89, t);
      if (t >= 1) {
        this.state = 'ready';
        this.arrowMesh.visible = true;
      }
    } else if (this.state === 'ready') {
      this.tabMat.emissiveIntensity = 0.44 + 0.36 * Math.sin(performance.now() * 0.006);
    }
  }

  // Material coordinates: x across the strip, s along the pull (+Y on the nose, -Z on the scalp).
  // Cache the surface once. A soft sheet bridges steep creases rather than folding into nostrils.
  _buildContactSheet() {
    const depth = this._depth;
    for (let c = 0; c <= COLS; c++) {
      const u = 2 * c / COLS - 1;
      const a = Math.abs(u);
      const edge = Math.sqrt(Math.max(0, 1 - Math.max(0, (a - 0.82) / 0.18) ** 2));
      const wing = Math.exp(-((a - 0.61) ** 2) * 12);
      const scallop = Math.exp(-((a - 0.41) ** 2) * 23);
      this._bottom[c] = -this.halfLen * (this.isNose
        ? 1 - 0.18 * scallop - 0.10 * a - 0.38 * (1 - edge) : 0.92 + 0.08 * edge);
      this._top[c] = this.halfLen * (this.isNose
        ? 0.69 + 0.30 * wing - 0.42 * (1 - edge) : 0.92 + 0.08 * edge);

      for (let r = 0; r <= ROWS; r++) {
        const k = r * STRIDE + c;
        const s = this.halfLen * (1 - 2 * r / ROWS);
        const z = this.centerZ - s;
        const x = this.halfW * u;
        this._rest[k] = lerp(this._top[c], this._bottom[c], r / ROWS);
        depth[k] = this.isNose
          ? (this.face?.sampleSurfacePoint(this.noseCenterX + x, this.noseCenterY + s, this._surface)?.point.z ?? 7.4) + 0.074
          : getScalpHeight(partCenterX(z) + x, z) + 0.105 + 0.12 * smoothstep(a, 0.36, 1);
      }
    }
    // A slope-limited upper envelope keeps triangle edges outside the scanned skin.
    const dx = 3.25 * this.halfW / COLS, dy = 3.05 * this.halfLen / ROWS;
    for (let k = 0; k < depth.length; k++) {
      if (k % STRIDE) depth[k] = Math.max(depth[k], depth[k - 1] - dx);
      if (k >= STRIDE) depth[k] = Math.max(depth[k], depth[k - STRIDE] - dy);
    }
    for (let k = depth.length - 1; k >= 0; k--) {
      if (k % STRIDE < COLS) depth[k] = Math.max(depth[k], depth[k + 1] - dx);
      if (k + STRIDE < depth.length) depth[k] = Math.max(depth[k], depth[k + STRIDE] - dy);
    }
  }

  _height(c, s) {
    const y = clamp((1 - s / this.halfLen) * ROWS * 0.5, 0, ROWS);
    const r = Math.min(ROWS - 1, Math.floor(y));
    const k = r * STRIDE + c;
    return lerp(this._depth[k], this._depth[k + STRIDE], y - r);
  }

  // The inverse of the sampled contour is used both for the hit test and the adhesive UV.
  _row(x, s) {
    const col = clamp((1 + x / this.halfW) * COLS * 0.5, 0, COLS);
    const i = Math.min(COLS - 1, Math.floor(col));
    const top = lerp(this._top[i], this._top[i + 1], col - i);
    const bottom = lerp(this._bottom[i], this._bottom[i + 1], col - i);
    return ROWS * (top - s) / (top - bottom);
  }

  _coversNose(x, y) {
    if (Math.abs(x - this.noseCenterX) > this.halfW) return false;
    const row = this._row(x - this.noseCenterX, y - this.noseCenterY);
    return row >= 0 && row <= ROWS;
  }

  peelStep(deltaRatio, softness, onItemsCaptured) {
    if (this.state !== 'ready' && this.state !== 'peeling') return;
    this.state = 'peeling';
    const start = (this.peelProgress * 2 - 1) * this.halfLen;
    this.peelProgress = clamp(this.peelProgress + deltaRatio, 0, 1);
    if (this.peelProgress >= 0.995) this.peelProgress = 1;
    const end = (this.peelProgress * 2 - 1) * this.halfLen;
    let picked;
    if (this.isNose) {
      const inside = (x, y) => this._coversNose(x, y);
      picked = this.plugs?.captureNoseStripArea(this.noseCenterX - this.halfW,
        this.noseCenterX + this.halfW, this.noseCenterY + start,
        this.noseCenterY + end, softness, inside) || [];
    } else {
      // Only narrow the grab at the rounded tips. A full swipe must also cover the wide middle.
      picked = [];
      const limit = this.halfLen * 0.92;
      for (const [a, b] of [[start, Math.min(end, -limit)], [Math.max(start, -limit), Math.min(end, limit)],
        [Math.max(start, limit), end]]) {
        if (b <= a) continue;
        const t = clamp((Math.abs(0.5 * (a + b)) - limit) / (this.halfLen - limit), 0, 1);
        const span = this.halfW * (0.82 + 0.18 * Math.sqrt(1 - t * t));
        picked.push(...this.flakes.captureStripArea(this.centerZ, this.halfLen, span,
          this.centerZ - b, this.centerZ - a, softness));
      }
    }
    for (const it of picked) {
      const x = this.isNose ? it.localX - this.noseCenterX : it.localX;
      const s = this.isNose ? it.localY - this.noseCenterY : -it.localZ;
      this.capturedItems.push({
        ...it, col: clamp((1 + x / this.halfW) * COLS * 0.5, 0, COLS),
        row: clamp(this._row(x, s), 0, ROWS), turn: Math.random() * Math.PI * 2,
      });
    }
    if (picked.length) onItemsCaptured?.(picked);
    this._updateDeformedGeometry();
    if (this.peelProgress >= 1) {
      this.state = 'done';
      const cb = this._onComplete;
      this._onComplete = null;
      cb?.(this.capturedItems);
    }
  }

  _updateDeformedGeometry() {
    const pos = this.geo.attributes.position;
    const front = (this.peelProgress * 2 - 1) * this.halfLen;
    const radius = this.isNose ? 0.24 : 0.46;
    const maxAngle = 2.72;
    let tabAngle = 0;
    for (let c = 0; c <= COLS; c++) {
      const x = (2 * c / COLS - 1) * this.halfW;
      const anchor = this._height(c, front);
      for (let r = 0; r <= ROWS; r++) {
        const k = r * STRIDE + c;
        const s = this._rest[k];
        const released = Math.max(0, front - s);
        const angle = Math.min(maxAngle, released / radius);
        const tail = released - radius * angle;
        // Integrate a circular bend followed by a straight, taut flap.
        const along = front - radius * Math.sin(angle) - tail * Math.cos(angle);
        const projected = released ? along : s;
        const lift = radius * (1 - Math.cos(angle)) + tail * Math.sin(angle);
        const surface = this._height(c, projected);
        const h = lerp(surface, Math.max(anchor, surface), smoothstep(released, 0, radius * 2)) + lift;
        if (this.isNose) pos.setXYZ(k, this.noseCenterX + x, this.noseCenterY + projected, h);
        else {
          const z = this.centerZ - projected;
          const cx = partCenterX(this.centerZ - Math.min(projected, front));
          pos.setXYZ(k, x + (released ? cx : partCenterX(z)), h, z);
        }
        if (r === ROWS && c === COLS / 2) tabAngle = angle;
      }
    }
    pos.needsUpdate = true;
    this.geo.computeVertexNormals();
    this.tabGroup.position.fromBufferAttribute(pos, ROWS * STRIDE + COLS / 2);
    this.tabGroup.rotation.x = (this.isNose ? 0 : -Math.PI / 2) - tabAngle;
    this.tabGroup.translateZ(0.038);
    this._placeCatches(this.geo, this.isNose ? this.cores : this.chips, false);
  }

  // Follow the triangle under each catch, including its rotating normal as the fold passes.
  _placeCatches(geo, batch, trophy) {
    const { position, normal } = geo.attributes;
    batch.mesh.count = 0;
    const p = batch.pose;
    const n = this._normal;
    const temp = this._temp;
    for (const it of this.capturedItems) {
      if (batch.mesh.count >= batch.mesh.instanceMatrix.count) break;
      const c = Math.min(COLS - 1, Math.floor(it.col));
      const r = Math.min(ROWS - 1, Math.floor(it.row));
      const u = it.col - c, v = it.row - r;
      const k = r * STRIDE + c;
      const first = u + v <= 1;
      const corner = first ? k : k + STRIDE + 1;
      const a = first ? u : 1 - v, b = first ? v : 1 - u;
      p.position.fromBufferAttribute(position, corner).multiplyScalar(1 - a - b)
        .addScaledVector(temp.fromBufferAttribute(position, k + 1), a)
        .addScaledVector(temp.fromBufferAttribute(position, k + STRIDE), b);
      n.fromBufferAttribute(normal, corner).multiplyScalar(1 - a - b)
        .addScaledVector(temp.fromBufferAttribute(normal, k + 1), a)
        .addScaledVector(temp.fromBufferAttribute(normal, k + STRIDE), b).normalize();
      if (!trophy) n.negate();
      p.position.addScaledVector(n, 0.009);
      if (this.isNose) {
        // The oxidised crown stays glued to the patch, the paler root stands proud.
        p.quaternion.setFromUnitVectors(UP, n.negate());
        p.rotateY(it.turn);
        p.rotateX(0.13);
        const w = (it.radiusScale || 1) * 1.12;
        p.scale.set(w, clamp(it.sizeMm / 1.73, 0.36, 2.4), w);
        batch.add(it.kind === 'filament' ? 0xfff7eb : 0xffefce);
      } else {
        const size = clamp(it.sizeMm * 0.069, 0.064, 0.26);
        p.quaternion.setFromUnitVectors(UP, n);
        p.rotateY(it.turn);
        p.scale.set(size, size * 1.5, size * 0.82);
        batch.add(it.colorHex || 0xffefc8);
      }
    }
  }

  createTrophyMesh() {
    const g = new THREE.Group();
    const geo = new THREE.PlaneGeometry(2, 2, COLS, ROWS);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i) * this.halfW;
      const s = this._rest[i];
      const arch = this.isNose ? 0.35 * Math.cos(1.27 * x / this.halfW) : 0.2 * Math.cos(s / this.halfLen * 1.42);
      pos.setXYZ(i, x, arch + 0.037 * Math.sin(3 * x + 2 * s), -s);
    }
    geo.computeVertexNormals();
    const source = this.isNose ? this.cores : this.chips;
    const batch = new ResidueBatch(Math.max(1, this.capturedItems.length),
      source.mesh.geometry, source.mesh.material);
    this._placeCatches(geo, batch, true);
    g.add(new THREE.Mesh(geo, this.mat), batch.mesh);
    g.userData.dispose = () => {
      geo.dispose();
      batch.mesh.dispose();
    };
    return g;
  }
}
