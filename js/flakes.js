import * as THREE from '../vendor/three.module.min.js';
import { partCenterX, partHalfWidth, getScalpHeight, getScalpNormal } from './scalp.js';
import { AMOUNT_COUNTS } from './state.js';

const LOOSE_LIMIT = 96;

// Ivory center, a translucent broken edge and a curled lip. Reused on
// skin and tools so the collected shapes retain their characteristic scales.
export function createCuppedFlakeGeo(seed = 1, thickness = 0.018, detail = 12, curl = 0.10) {
  const pos = [0, 0, 0], color = [0.96, 0.91, 0.82, 1], indices = [];
  for (let i = 0; i < detail; i++) {
    const a = (i / detail) * Math.PI * 2;
    const wave = 0.10 * Math.sin(2 * a + seed * 3.1) + 0.07 * Math.cos(3 * a + seed) + 0.042 * Math.sin(5 * a + seed);
    const r = 0.44 + wave;
    const x = Math.cos(a) * r;
    const z = -Math.sin(a) * r * (0.78 + 0.18 * Math.sin(seed * 1.7));
    const lift = thickness * 0.45 + r * r * curl * (0.66 + 0.55 * Math.cos(a + seed));
    pos.push(x * 0.65, lift * 0.21, z * 0.65, x, lift, z);
    color.push(1, 0.97, 0.91, 0.92, 1, 1, 1, 0.28 + 0.16 * Math.sin(a * 3));
    const k = 1 + i * 2, next = 1 + (i + 1) % detail * 2;
    indices.push(0, k, next, k, k + 1, next, next, k + 1, next + 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(color, 4));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// One instanced batch for the working edge of each tool. The finite visible
// sample rolls over as new pieces arrive, while the full tally is retained.
export class ResidueLayer {
  constructor(isComb, placePiece) {
    this.isComb = isComb;
    this.placePiece = placePiece;
    this.capacity = isComb ? 240 : 180;
    this.geometry = createCuppedFlakeGeo(4.7, 0.009, 10, 0.11);
    this.material = new THREE.MeshStandardMaterial({
      roughness: isComb ? 0.67 : 0.49,
      side: THREE.DoubleSide,
      vertexColors: true,
      transparent: true,
      opacity: 0.97,
      forceSinglePass: true,
    });
    this.mesh = new THREE.InstancedMesh(this.geometry, this.material, this.capacity);
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.tmp = new THREE.Object3D();
    this.color = new THREE.Color();
    this.clear();
  }

  clear() {
    this.items = [];
    this.count = 0;
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.moving = [];
  }

  add(items) {
    const now = performance.now();
    for (const it of items) {
      const index = this.count++ % this.capacity;
      const u = THREE.MathUtils.clamp((it.localX ?? (Math.random() * 2 - 1)) * 0.5 + 0.5, 0, 1);
      const y = 0.063 + Math.random() * (this.isComb ? 0.32 : 0.22);
      const size = it.kind === 'plaque' ? 0.145 : it.kind === 'fine' ? 0.062 : 0.093;
      const piece = { index, started: now, y, size, angle: Math.random() * Math.PI * 2 };
      this.placePiece(piece, u);
      this.items[index] = piece;
      this.moving.push(piece);
      this.mesh.setColorAt(index, this.color.setHex(it.colorHex ?? 0xf3dfba));
    }
    this.mesh.count = Math.min(this.count, this.capacity);
    this.mesh.visible = this.mesh.count > 0;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.update(now);
  }

  update(now = performance.now()) {
    if (!this.moving.length) return;
    for (let i = this.moving.length - 1; i >= 0; i--) {
      const piece = this.moving[i];
      const { index, started, x, y, z, size, angle } = piece;
      if (this.items[index] !== piece) {
        this.moving.splice(i, 1);
        continue;
      }
      const p = Math.min(1, (now - started) / 185);
      const arc = Math.sin(Math.PI * p);
      const travel = 1 - (1 - p) ** 3;
      this.tmp.position.set(x, y * travel + 0.034 * arc,
        THREE.MathUtils.lerp(piece.startZ ?? z, z, travel) + 0.048 * arc);
      this.tmp.scale.set(size, size * 4.3, size * 0.87);
      this.tmp.rotation.set(0.14 + p * 1.25 + arc * 0.35, angle, Math.cos(angle) * 0.34);
      this.tmp.updateMatrix();
      this.mesh.setMatrixAt(index, this.tmp.matrix);
      if (p >= 1) this.moving.splice(i, 1);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.boundingBox = this.mesh.boundingSphere = null;
  }

  cloneTool(model) {
    this.update(Infinity);
    const clone = model.clone();
    clone.userData.dispose = () => clone.traverse((child) => {
      if (child.isInstancedMesh) child.dispose();
    });
    return clone;
  }

  scatterOnCloth(group) {
    if (!this.items.length) return;
    const batch = new THREE.InstancedMesh(this.geometry, this.material, this.items.length);
    for (const { index, angle, size } of this.items) {
      const r = Math.sqrt(Math.random()) * 1.24;
      const x = this.isComb ? r * Math.cos(angle) : (Math.random() - 0.5) * 2;
      const z = this.isComb ? r * Math.sin(angle) * 0.85 : (Math.random() - 0.5) * 0.53;
      const fold = this.isComb ? 0.032 * Math.sin(x * 1.9) * Math.cos(z * 1.5) : 0;
      this.tmp.position.set(x, fold + 0.012 + Math.random() * 0.025, z);
      this.tmp.scale.set(size * 1.20, size * 4, size);
      this.tmp.rotation.set(Math.random() * 0.33, angle, Math.random() * 0.32);
      this.tmp.updateMatrix();
      batch.setMatrixAt(index, this.tmp.matrix);
      this.mesh.getColorAt(index, this.color);
      batch.setColorAt(index, this.color);
    }
    group.add(batch);
    return batch;
  }
}

export class FlakeSystem {
  constructor(scalp, hair) {
    this.hair = hair;
    this.scalp = scalp;
    this.group = new THREE.Group();
    this.plaquesGroup = new THREE.Group();
    this.looseGroup = new THREE.Group();
    this.group.add(this.plaquesGroup);
    this.group.add(this.looseGroup);

    this.fineGeo = createCuppedFlakeGeo(1.4, 0.005, 8, 0.05);
    this.looseMesh = new THREE.InstancedMesh(this.fineGeo, new THREE.MeshStandardMaterial({
      roughness: 0.85, side: THREE.DoubleSide, vertexColors: true,
      transparent: true, opacity: 0.93, forceSinglePass: true,
    }), LOOSE_LIMIT);
    this.looseMesh.count = 0;
    this.looseMesh.visible = false;
    this.looseMesh.frustumCulled = false;
    this.looseMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.looseGroup.add(this.looseMesh);
    this.clumpGeo = createCuppedFlakeGeo(3.5, 0.011, 9, 0.04);
    this.sleeveGeo = new THREE.CylinderGeometry(0.015, 0.022, 0.09, 7, 1, true);
    this.plaqueGeos = [
      createCuppedFlakeGeo(2.1, 0.010, 10, 0.09),
      createCuppedFlakeGeo(4.7, 0.012, 11, 0.11),
      createCuppedFlakeGeo(7.3, 0.009, 10, 0.08),
      createCuppedFlakeGeo(9.8, 0.011, 12, 0.10),
      createCuppedFlakeGeo(12.4, 0.010, 10, 0.09),
    ];

    this.fineMat = new THREE.MeshStandardMaterial({
      color: 0xf7f5f0,
      roughness: 0.92,
      metalness: 0.01,
      transparent: true,
      opacity: 0.84,
    });
    this.clumpMat = new THREE.MeshPhysicalMaterial({
      color: 0xf2e6cc,
      roughness: 0.44,
      metalness: 0.01,
      clearcoat: 0.22,
      transparent: true,
      opacity: 0.90,
    });
    this.sleeveMat = new THREE.MeshStandardMaterial({
      color: 0xf0e1c0,
      roughness: 0.62,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
    });

    this.plaqueMat = new THREE.MeshStandardMaterial({ roughness: 0.68, transparent: true, opacity: 0.85 });
    for (const mat of [this.fineMat, this.clumpMat, this.plaqueMat]) {
      mat.vertexColors = true;
      mat.side = THREE.DoubleSide;
      mat.forceSinglePass = true;
    }
    this.fineMesh = null;
    this.clumpMesh = null;
    this.sleeveMesh = null;

    this.fineItems = [];
    this.clumpItems = [];
    this.sleeveItems = [];
    this.plaques = [];
    this.looseItems = [];
    // Recycle bounded particle states, including the CPU transforms of loose flakes.
    this._loosePool = [];
    this._dustCursor = 0;
    this.dustMotes = Array.from({ length: 18 }, () => ({ position: new THREE.Vector3(), life: 1 }));
    this.dust = new THREE.InstancedMesh(new THREE.SphereGeometry(0.009, 5, 5),
      new THREE.MeshBasicMaterial({ color: 0xfaf7ef, transparent: true, opacity: 0.68, depthWrite: false }),
      this.dustMotes.length);
    this.dust.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.dust.visible = this.dust.frustumCulled = false;
    this.group.add(this.dust);
    this._axis = new THREE.Vector3();
    this._spin = new THREE.Quaternion();
    this._dustPose = new THREE.Object3D();
    this._dummy = new THREE.Object3D();
    this._up = new THREE.Vector3(0, 1, 0);
    this._q = new THREE.Quaternion();
  }

  generate(preset, amountId, settings) {
    this.clear();

    const baseTotal = AMOUNT_COUNTS[amountId] || 780;
    const mult = settings.amountMultiplier * (settings.quality === 'light' ? 0.72 : 1.0);
    const total = Math.max(120, Math.round(baseTotal * mult));

    const fineCount = Math.round(total * preset.fineRatio);
    const clumpCount = Math.round(total * preset.clumpRatio);
    const plaqueTarget = Math.max(28, Math.min(92, Math.round(total * preset.plaqueRatio * 0.72 * (0.7 + settings.flakeSize * 0.5))));
    const sleeveCount = Math.max(12, Math.round(total * preset.sleeveRatio));

    this._buildInstancedLayer('fine', fineCount, preset, settings);
    this._buildInstancedLayer('clump', clumpCount, preset, settings);
    this._buildInstancedLayer('sleeve', sleeveCount, preset, settings);
    this._buildPlaques(plaqueTarget, preset, settings);

    return this.getRemainingCount();
  }

  clear() {
    for (const key of ['fineMesh', 'clumpMesh', 'sleeveMesh']) {
      if (this[key]) {
        this.group.remove(this[key]);
        this[key].dispose();
        this[key] = null;
      }
    }
    while (this.plaquesGroup.children.length > 0) {
      const m = this.plaquesGroup.children[0];
      this.plaquesGroup.remove(m);
      m.dispose();
    }
    this.looseMesh.visible = false;
    this.looseMesh.count = 0;
    this.looseDirty = false;
    for (const m of this.dustMotes) m.life = 1;
    this.dust.visible = false;
    this.dust.count = 0;
    this._loosePool.push(...this.looseItems);
    this.fineItems = [];
    this.clumpItems = [];
    this.sleeveItems = [];
    this.plaques = [];
    this.looseItems = [];
  }

  _samplePartPosition(spread, onHair = false, z = (Math.random() - 0.5) * 10.1, rootBias = false) {
    const roots = this.hair?.strands;
    if (onHair && roots?.length) {
      const root = roots[Math.floor(Math.random() * roots.length)];
      const { x, y, z } = root.anchor;
      return { x, y, z, normal: getScalpNormal(x, z), tangent: root.tangent, offset: 0.011 };
    }
    const r = Math.random() * 2 - 1;
    const bias = rootBias ? Math.sign(r) * Math.pow(Math.abs(r), 0.60) : r;
    const x = partCenterX(z) + bias * spread * partHalfWidth(z);
    return { x, y: getScalpHeight(x, z), z, normal: getScalpNormal(x, z), offset: 0.005 };
  }

  _flakeColor(yellowBias, kind) {
    const c = new THREE.Color();
    const y = THREE.MathUtils.clamp(yellowBias + (Math.random() - 0.5) * 0.22, 0, 1);
    if (kind === 'fine') {
      c.setRGB(0.97, 0.96 - y * 0.04, 0.94 - y * 0.12);
    } else if (kind === 'clump') {
      c.setRGB(0.95, 0.89 - y * 0.09, 0.75 - y * 0.24);
    } else if (kind === 'sleeve') {
      c.setRGB(0.95, 0.90 - y * 0.08, 0.78 - y * 0.20);
    } else {
      // Slightly warmer, translucent ivory-amber so overlapping plaques read cleanly
      c.setRGB(0.94 - y * 0.04, 0.89 - y * 0.10, 0.79 - y * 0.24);
    }
    return c;
  }

  _buildInstancedLayer(kind, count, preset, settings) {
    const geo = kind === 'fine' ? this.fineGeo : kind === 'clump' ? this.clumpGeo : this.sleeveGeo;
    const mat = kind === 'fine' ? this.fineMat : kind === 'clump' ? this.clumpMat : this.sleeveMat;
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    mesh.castShadow = kind !== 'fine';
    const items = [];

    for (let i = 0; i < count; i++) {
      // Scatter 48% of fine dry scales visibly along the dark parted hair roots & shoulders
      const onHair = kind === 'sleeve' || (kind === 'fine' && Math.random() < 0.48);
      const spread = kind === 'sleeve' ? 1.55 : kind === 'clump' ? 1.18 : 1.16;
      const p = this._samplePartPosition(spread, onHair, (Math.random() - 0.5) * 10.1, !onHair);

      const scale = kind === 'fine'
        ? (0.036 + Math.random() * 0.068) * (onHair ? 1.05 : 1.0)
        : kind === 'clump'
          ? (0.058 + Math.random() * 0.088)
          : (0.62 + Math.random() * 0.42);

      const item = {
        id: `${kind}_${i}`,
        kind,
        x: p.x,
        y: p.y,
        z: p.z,
        normal: p.normal.clone(),
        rotY: Math.random() * Math.PI * 2,
        scale,
        adhesion: kind === 'fine'
          ? (onHair ? 0.14 : 0.22) + settings.hardness * 0.25
          : kind === 'clump'
            ? 0.44 + settings.hardness * 0.44
            : 0.72 + settings.hardness * 0.48,
        removed: false,
      };
      items.push(item);

      const surfaceOffset = kind === 'sleeve' ? 0.002 : p.offset;
      this._q.setFromUnitVectors(this._up, kind === 'sleeve' && p.tangent ? p.tangent : item.normal);
      this._dummy.position.set(item.x, item.y, item.z).addScaledVector(item.normal, surfaceOffset);
      this._dummy.quaternion.copy(this._q).multiply(this._spin.setFromAxisAngle(this._up, item.rotY));
      if (kind === 'fine') {
        this._dummy.scale.set(scale, 0.49, scale * (0.68 + Math.random() * 0.52));
      } else if (kind === 'clump') {
        this._dummy.scale.set(scale, 0.6 + Math.random() * 0.4, scale * (0.72 + Math.random() * 0.46));
      } else {
        this._dummy.scale.setScalar(scale);
      }
      this._dummy.updateMatrix();
      mesh.setMatrixAt(i, this._dummy.matrix);
      mesh.setColorAt(i, this._flakeColor(settings.flakeColor, kind));
    }

    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.instanceMatrix.needsUpdate = true;
    this.group.add(mesh);

    if (kind === 'fine') {
      this.fineMesh = mesh;
      this.fineItems = items;
    } else if (kind === 'clump') {
      this.clumpMesh = mesh;
      this.clumpItems = items;
    } else {
      this.sleeveMesh = mesh;
      this.sleeveItems = items;
    }
  }

  _buildPlaques(targetCount, preset, settings) {
    const batches = this.plaqueGeos.map((geo) => {
      const batch = new THREE.InstancedMesh(geo, this.plaqueMat, Math.ceil(targetCount / this.plaqueGeos.length));
      batch.count = 0;
      batch.castShadow = true;
      batch.receiveShadow = true;
      this.plaquesGroup.add(batch);
      return batch;
    });
    let attempts = 0;
    let count = 0;
    const maxAttempts = targetCount * 14;

    while (count < targetCount && attempts < maxAttempts) {
      attempts++;
      const z = (Math.random() - 0.5) * 10.2;
      const p = this._samplePartPosition(1.06, false, z, true);

      const rareCap = Math.min(5, Math.max(3, Math.floor(targetCount * 0.08)));
      const isRare = count < rareCap;
      const sizeScale = isRare
        ? 0.21 + Math.random() * 0.075
        : 0.072 + Math.random() * (0.072 + settings.flakeSize * 0.055);
      const minSpacing = 0.12 + sizeScale * 0.38;

      // Minimum-distance Poisson spacing so every plaque has a crisp readable silhouette
      let tooClose = false;
      for (const existing of this.plaques) {
        const dx = existing.x - p.x;
        const dz = existing.z - p.z;
        const need = Math.max(minSpacing, 0.14 + existing.sizeScale * 0.36);
        if (dx * dx + dz * dz < need * need) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;

      const sizeMm = Number((sizeScale * 10.4).toFixed(1));
      const batch = batches[count % batches.length];
      const index = batch.count++;
      const color = this._flakeColor(settings.flakeColor + (isRare ? 0.22 : 0.02), 'plaque');
      const mesh = new THREE.Object3D();
      const qNorm = new THREE.Quaternion().setFromUnitVectors(this._up, p.normal);
      const qYaw = new THREE.Quaternion().setFromAxisAngle(this._up, Math.random() * Math.PI * 2);
      const baseQuat = qNorm.clone().multiply(qYaw);

      mesh.position.set(p.x, p.y, p.z).addScaledVector(p.normal, 0.008);
      mesh.quaternion.copy(baseQuat);
      mesh.scale.set(sizeScale, isRare ? 1.25 : 0.95, sizeScale * (0.78 + Math.random() * 0.35));
      mesh.updateMatrix();
      batch.setMatrixAt(index, mesh.matrix);
      batch.setColorAt(index, color);

      this.scalp.addPlaqueShadow(p.x, p.z, 0.09 + sizeScale * 0.24);

      this.plaques.push({
        id: `plaque_${count}`,
        mesh, batch, index,
        x: p.x,
        y: p.y,
        z: p.z,
        normal: p.normal.clone(),
        baseQuat,
        hingeAxis: new THREE.Vector3(1, 0, 0),
        sizeScale,
        sizeMm,
        isRare,
        attached: 1.0,
        liftAngle: 0,
        hardness: (isRare ? 0.92 : 0.62) * (0.5 + settings.hardness * 0.7),
        removed: false,
        colorHex: color.getHex(),
      });
      count++;
    }
  }

  getRemainingCount() {
    let n = 0;
    for (const f of this.fineItems) if (!f.removed) n++;
    for (const c of this.clumpItems) if (!c.removed) n++;
    for (const s of this.sleeveItems) if (!s.removed) n++;
    for (const p of this.plaques) if (!p.removed) n++;
    return n;
  }

  _hideInstance(mesh, index) {
    this._dummy.position.set(0, -50, 0);
    this._dummy.scale.set(0, 0, 0);
    this._dummy.updateMatrix();
    mesh.setMatrixAt(index, this._dummy.matrix);
    mesh.instanceMatrix.needsUpdate = true;
  }

  spawnDustMotes(worldPos, count = 3) {
    for (let i = 0; i < count; i++) {
      const m = this.dustMotes[this._dustCursor++ % this.dustMotes.length];
      m.position.set(
        worldPos.x + (Math.random() - 0.5) * 0.35,
        worldPos.y + 0.08 + Math.random() * 0.12,
        worldPos.z + (Math.random() - 0.5) * 0.35
      );
      m.vx = (Math.random() - 0.5) * 0.8;
      m.vy = 0.6 + Math.random() * 0.7;
      m.vz = (Math.random() - 0.5) * 0.8;
      m.life = 0;
    }
  }

  spawnLooseDebris(worldPos, count = 1, colorHex = 0xf4ecd8, scale = 0.085) {
    for (let i = 0; i < count; i++) {
      const item = this.looseItems.length >= LOOSE_LIMIT ? this.looseItems.shift()
        : this._loosePool.pop() || { mesh: new THREE.Object3D(), color: new THREE.Color() };
      const m = item.mesh;
      const jitterX = (Math.random() - 0.5) * 0.55;
      const jitterZ = (Math.random() - 0.5) * 0.55;
      const sx = worldPos.x + jitterX;
      const sz = worldPos.z + jitterZ;
      m.position.set(sx, worldPos.y + 0.25 + Math.random() * 0.2, sz);
      m.scale.set(scale, 1, scale * (0.7 + Math.random() * 0.5));
      m.rotation.set(Math.random() * 2, Math.random() * 6, Math.random() * 2);

      const distPart = Math.abs(sx - partCenterX(sz));
      const restOffset = distPart > 0.85 ? 0.09 + Math.random() * 0.065 : 0.012;

      this.looseDirty = true;
      item.color.setHex(colorHex);
      item.vx = (Math.random() - 0.5) * 1.4;
      item.vy = 0.8 + Math.random() * 0.9;
      item.vz = (Math.random() - 0.5) * 1.4;
      item.restOffset = restOffset;
      item.settled = false;
      this.looseItems.push(item);
    }
  }

  updateLoose(dt) {
    let changed = this.looseDirty;
    for (let i = 0; i < this.looseItems.length; i++) {
      const d = this.looseItems[i];
      if (this.looseDirty) this.looseMesh.setColorAt(i, d.color);
      if (d.settled) {
        if (this.looseDirty) this.looseMesh.setMatrixAt(i, d.mesh.matrix);
        continue;
      }
      d.vy -= 7.5 * dt;
      d.mesh.position.x += d.vx * dt;
      d.mesh.position.y += d.vy * dt;
      d.mesh.position.z += d.vz * dt;
      d.mesh.rotation.x += 4.5 * dt;
      d.mesh.rotation.z += 3.2 * dt;

      const floorY = getScalpHeight(d.mesh.position.x, d.mesh.position.z) + d.restOffset;
      if (d.mesh.position.y <= floorY) {
        d.mesh.position.y = floorY;
        d.mesh.quaternion.setFromUnitVectors(this._up, getScalpNormal(d.mesh.position.x, d.mesh.position.z, this._axis));
        d.mesh.rotateY(Math.random() * Math.PI);
        d.settled = true;
      }
      d.mesh.updateMatrix();
      this.looseMesh.setMatrixAt(i, d.mesh.matrix);
      changed = true;
    }
    if (changed) {
      this.looseMesh.count = this.looseItems.length;
      this.looseMesh.visible = this.looseMesh.count > 0;
      this.looseMesh.instanceMatrix.needsUpdate = true;
      if (this.looseDirty && this.looseMesh.instanceColor) this.looseMesh.instanceColor.needsUpdate = true;
      this.looseDirty = false;
    }

    let count = 0;
    for (const m of this.dustMotes) {
      if (m.life >= 1) continue;
      m.life = Math.min(1, m.life + dt * 1.8);
      m.position.x += m.vx * dt;
      m.position.y += m.vy * dt;
      m.position.z += m.vz * dt;
      m.vy -= 1.1 * dt;
      this._dustPose.position.copy(m.position);
      this._dustPose.scale.setScalar(Math.sqrt(1 - m.life));
      this._dustPose.updateMatrix();
      this.dust.setMatrixAt(count++, this._dustPose.matrix);
    }
    this.dust.visible = count > 0;
    this.dust.count = count;
    if (count) this.dust.instanceMatrix.needsUpdate = true;
  }

  _disposePlaque(p) {
    if (!p || !p.mesh) return;
    this._hideInstance(p.batch, p.index);
  }

  scrapeArea(worldPos, radius, power, speed, softness, toolType, captureChance = 0.72, dragDir = null) {
    const r2 = radius * radius;
    const softFactor = 1.0 + softness * 0.85;
    const captured = [];
    const scattered = [];
    const removed = [];
    let shattered = 0;

    const processInstanced = (items, mesh, kind) => {
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        if (it.removed) continue;
        const dx = it.x - worldPos.x;
        const dz = it.z - worldPos.z;
        if (dx * dx + dz * dz > r2) continue;

        const ease = (power * softFactor) / Math.max(0.25, it.adhesion);
        if (ease > 0.72 || Math.random() < ease * 0.5) {
          it.removed = true;
          this._hideInstance(mesh, i);
          const col = kind === 'fine' ? 0xfbf8f0 : 0xf4e3bd;
          const entry = { kind, localX: dx / radius, sizeMm: kind === 'sleeve' ? 0.95 : it.scale * 10.4, colorHex: col };
          removed.push(entry);

          if (Math.random() > captureChance) {
            scattered.push(entry);
            this.spawnLooseDebris(it, 1, col, kind === 'fine' ? 0.065 : 0.095);
          } else {
            captured.push(entry);
          }
          if (kind !== 'fine' && Math.random() < 0.25) {
            this.scalp.cleanOilAt(it.x, it.z, 0.45, 0.22);
          }
        }
      }
    };

    processInstanced(this.fineItems, this.fineMesh, 'fine');
    processInstanced(this.clumpItems, this.clumpMesh, 'clump');
    if (power > 0.75) {
      processInstanced(this.sleeveItems, this.sleeveMesh, 'sleeve');
    }

    for (const p of this.plaques) {
      if (p.removed) continue;
      const dx = p.x - worldPos.x;
      const dz = p.z - worldPos.z;
      if (dx * dx + dz * dz > r2) continue;

      if (dragDir && dragDir.lengthSq() > 0.001) {
        const perp = this._axis.set(-dragDir.z, 0, dragDir.x).normalize();
        const inv = this._spin.copy(p.baseQuat).invert();
        p.hingeAxis.copy(perp).applyQuaternion(inv).normalize();
      }

      const liftStep = (power * softFactor * 0.34) / Math.max(0.35, p.hardness);
      p.attached -= liftStep;
      p.liftAngle = Math.min(1.05, (1.0 - Math.max(0, p.attached)) * 1.05);
      this._applyPlaqueTransform(p);

      if (p.attached <= 0) {
        p.removed = true;
        this._disposePlaque(p);
        this.scalp.clearPlaqueShadow(p.x, p.z, 0.12 + p.sizeScale * 0.24);
        this.scalp.addRednessSpot(p.x, p.z, 0.20 + p.sizeScale * 0.34, 0.38);
        this.spawnDustMotes(p, 4);

        const tooViolent = speed > 6.5 && softness < 0.35 && toolType === 'comb' && Math.random() < 0.35;
        if (tooViolent) {
          shattered++;
          removed.push({ kind: 'plaque', sizeMm: p.sizeMm, intact: false, isHero: !!p.isRare });
          this.spawnLooseDebris(p, 3, p.colorHex, 0.105);
        } else {
          const entry = { kind: 'plaque', localX: dx / radius, sizeMm: p.sizeMm, intact: true, isHero: !!p.isRare, colorHex: p.colorHex };
          captured.push(entry);
          removed.push(entry);
        }
      }
    }

    if (removed.length > 0 && Math.random() < 0.45) {
      this.spawnDustMotes(worldPos, 2);
    }

    return { captured, scattered, removed, shattered };
  }

  _applyPlaqueTransform(p) {
    const qLift = this._spin.setFromAxisAngle(p.hingeAxis, p.liftAngle);
    p.mesh.quaternion.copy(p.baseQuat).multiply(qLift);
    // Keep one edge planted while the opposite edge rises.
    const half = p.sizeScale * 0.42;
    const pull = this._axis.crossVectors(p.hingeAxis, this._up).applyQuaternion(p.baseQuat);
    p.mesh.position.set(p.x, p.y, p.z)
      .addScaledVector(p.normal, 0.008 + Math.sin(p.liftAngle) * half)
      .addScaledVector(pull, half * (Math.cos(p.liftAngle) - 1));
    p.mesh.updateMatrix();
    p.batch.setMatrixAt(p.index, p.mesh.matrix);
    p.batch.instanceMatrix.needsUpdate = true;
  }

  findNearestPlaque(worldPos, maxDist = 0.75) {
    let best = null;
    let bestD2 = maxDist * maxDist;
    for (const p of this.plaques) {
      if (p.removed) continue;
      const dx = p.x - worldPos.x;
      const dz = p.z - worldPos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2) {
        bestD2 = d2;
        best = p;
      }
    }
    return best;
  }

  peelPlaqueStep(plaque, pullDist, speed, softness, pullDir = null) {
    if (!plaque || plaque.removed) return null;
    if (pullDir && pullDir.lengthSq() > 0.001) {
      const perp = this._axis.set(-pullDir.z, 0, pullDir.x).normalize();
      const inv = this._spin.copy(plaque.baseQuat).invert();
      plaque.hingeAxis.copy(perp).applyQuaternion(inv).normalize();
    }
    const progress = THREE.MathUtils.clamp(pullDist / (0.65 + plaque.sizeScale * 0.55), 0, 1);
    plaque.attached = Math.max(0, 1 - progress);
    plaque.liftAngle = progress * 1.18;
    this._applyPlaqueTransform(plaque);

    const snapLimit = (4.8 + softness * 5.0) / Math.max(0.5, plaque.hardness);
    if (speed > snapLimit && progress > 0.18 && progress < 0.88) {
      plaque.removed = true;
      this._disposePlaque(plaque);
      this.scalp.clearPlaqueShadow(plaque.x, plaque.z, 0.2);
      this.scalp.addRednessSpot(plaque.x, plaque.z, 0.24, 0.4);
      this.spawnLooseDebris(plaque, 3, plaque.colorHex, 0.105);
      return { status: 'shattered', plaque };
    }

    if (progress >= 0.98) {
      plaque.removed = true;
      const snapshot = {
        sizeMm: plaque.sizeMm,
        colorHex: plaque.colorHex,
        geometry: plaque.batch.geometry,
        scale: plaque.mesh.scale.clone(),
        isHero: !!plaque.isRare,
      };
      this._disposePlaque(plaque);
      this.scalp.clearPlaqueShadow(plaque.x, plaque.z, 0.35);
      this.scalp.addRednessSpot(plaque.x, plaque.z, 0.42, 0.42);
      this.spawnDustMotes(plaque, 3);
      return { status: 'intact', plaque: snapshot };
    }

    return { status: 'peeling', progress };
  }

  vacuumArea(worldPos, radius, power, softness) {
    const r2 = radius * radius;
    const sucked = [];

    const pullInstanced = (items, mesh, kind) => {
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        if (it.removed) continue;
        const dx = it.x - worldPos.x;
        const dz = it.z - worldPos.z;
        if (dx * dx + dz * dz > r2) continue;
        const threshold = kind === 'fine' ? 0.35 : 0.72;
        if (power * (1 + softness * 0.6) > threshold * it.adhesion) {
          it.removed = true;
          this._hideInstance(mesh, i);
          sucked.push({
            x: it.x,
            y: it.y,
            z: it.z,
            kind,
            sizeMm: kind === 'fine' ? 1.0 : 1.7,
            colorHex: kind === 'fine' ? 0xffffff : 0xf4e3bd,
          });
        }
      }
    };

    pullInstanced(this.fineItems, this.fineMesh, 'fine');
    if (power > 0.65) pullInstanced(this.clumpItems, this.clumpMesh, 'clump');
    if (power > 0.95) pullInstanced(this.sleeveItems, this.sleeveMesh, 'sleeve');

    let looseCleared = 0;
    for (let i = this.looseItems.length - 1; i >= 0; i--) {
      const d = this.looseItems[i];
      const dx = d.mesh.position.x - worldPos.x;
      const dz = d.mesh.position.z - worldPos.z;
      if (dx * dx + dz * dz <= r2 * 1.4) {
        this.looseDirty = true;
        this._loosePool.push(this.looseItems[i]);
        this.looseItems.splice(i, 1);
        looseCleared++;
      }
    }

    return { sucked, looseCleared };
  }

  sweepLooseArea(worldPos, radius) {
    const r2 = radius * radius;
    let swept = 0;
    for (let i = this.looseItems.length - 1; i >= 0; i--) {
      const d = this.looseItems[i];
      const dx = d.mesh.position.x - worldPos.x;
      const dz = d.mesh.position.z - worldPos.z;
      if (dx * dx + dz * dz <= r2) {
        this.looseDirty = true;
        this._loosePool.push(this.looseItems[i]);
        this.looseItems.splice(i, 1);
        swept++;
      }
    }

    let fineSwept = 0;
    for (let i = 0; i < this.fineItems.length; i++) {
      const it = this.fineItems[i];
      if (it.removed) continue;
      const dx = it.x - worldPos.x;
      const dz = it.z - worldPos.z;
      if (dx * dx + dz * dz <= r2 * 0.92 && Math.random() < 0.42) {
        it.removed = true;
        this._hideInstance(this.fineMesh, i);
        fineSwept++;
      }
    }
    this.scalp.cleanOilAt(worldPos.x, worldPos.z, radius * 0.85, 0.16);
    if (swept + fineSwept > 0) this.spawnDustMotes(worldPos, 2);
    return { swept, fineSwept };
  }

  captureStripArea(centerZ, halfLenZ, halfWidthX, zMinToCapture, zMaxToCapture, softness) {
    const captured = [];
    const cxAt = (z) => partCenterX(z);
    const minZ = Math.max(centerZ - halfLenZ, zMinToCapture);
    const maxZ = Math.min(centerZ + halfLenZ, zMaxToCapture);

    const grabInstanced = (items, mesh, kind) => {
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        if (it.removed) continue;
        if (it.z < minZ || it.z > maxZ) continue;
        if (Math.abs(it.x - cxAt(it.z)) > halfWidthX) continue;
        if (kind === 'sleeve' && softness < 0.35 && Math.random() < 0.4) continue;
        it.removed = true;
        this._hideInstance(mesh, i);
        captured.push({
          localX: it.x - cxAt(it.z),
          localZ: it.z - centerZ,
          kind,
          sizeMm: kind === 'fine' ? 1.1 : 1.8,
          colorHex: kind === 'fine' ? 0xfaf7ef : 0xf2dfb5,
        });
      }
    };

    grabInstanced(this.fineItems, this.fineMesh, 'fine');
    grabInstanced(this.clumpItems, this.clumpMesh, 'clump');
    grabInstanced(this.sleeveItems, this.sleeveMesh, 'sleeve');

    for (const p of this.plaques) {
      if (p.removed) continue;
      if (p.z < minZ || p.z > maxZ) continue;
      if (Math.abs(p.x - cxAt(p.z)) > halfWidthX) continue;
      p.removed = true;
      this._disposePlaque(p);
      this.scalp.clearPlaqueShadow(p.x, p.z, 0.3);
      this.scalp.addRednessSpot(p.x, p.z, 0.35, 0.35);
      captured.push({
        localX: p.x - cxAt(p.z),
        localZ: p.z - centerZ,
        kind: 'plaque',
        intact: true,
        isHero: !!p.isRare,
        sizeMm: p.sizeMm,
        sizeScale: p.sizeScale,
        colorHex: p.colorHex,
      });
    }

    return captured;
  }
}
