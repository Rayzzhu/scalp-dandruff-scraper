import * as THREE from '../../vendor/three.module.min.js';
import { partCenterX, getScalpHeight } from '../scalp.js';

export class StripTool {
  constructor(flakeSystem) {
    this.flakes = flakeSystem;
    this.group = new THREE.Group();
    this.group.visible = false;

    this.sizeMode = 'regular';
    this.state = 'idle'; // idle | bonding | ready | peeling | done
    this.bondTimer = 0;
    this.bondDuration = 1.6;
    this.peelProgress = 0;
    this.lastCapturedZ = 999;

    this.cols = 12;
    this.rows = 36;
    this.halfW = 1.38;
    this.halfLen = 3.1;
    this.centerZ = 0.0;

    this.geo = new THREE.PlaneGeometry(this.halfW * 2, this.halfLen * 2, this.cols, this.rows);
    this.geo.rotateX(-Math.PI / 2);

    // Charcoal-slate pore strip so ivory & yellow dandruff pops dramatically!
    this.mat = new THREE.MeshPhysicalMaterial({
      color: 0x3a3531,
      roughness: 0.32,
      metalness: 0.04,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
    });

    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.castShadow = true;
    this.group.add(this.mesh);

    // Peel pull-tab handle + subtle chevron cue at front edge (+Z)
    this.tabMat = new THREE.MeshStandardMaterial({
      color: 0xb08b63,
      emissive: 0x8a6a52,
      emissiveIntensity: 0.3,
      roughness: 0.4,
      side: THREE.DoubleSide,
    });
    this.tabGroup = new THREE.Group();
    const tabPad = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.06, 0.45), this.tabMat);
    const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.32, 3), this.tabMat);
    arrow.rotation.x = -Math.PI / 2;
    arrow.scale.set(1.2, 0.3, 1.0);
    arrow.position.set(0, 0.05, -0.36);
    this.arrowMesh = arrow;
    this.tabGroup.add(tabPad, arrow);
    this.group.add(this.tabGroup);

    this.attachedGroup = new THREE.Group();
    this.group.add(this.attachedGroup);
    this.capturedItems = [];
    this._flakeGeo = new THREE.IcosahedronGeometry(0.028, 1);
    this._onComplete = null;
  }

  apply(sizeMode = 'regular', onComplete = null) {
    this.sizeMode = sizeMode;
    this._onComplete = onComplete;
    this.halfLen = sizeMode === 'large' ? 4.2 : 3.1;
    this.halfW = 1.38;
    this.state = 'bonding';
    this.bondTimer = 0;
    this.peelProgress = 0;
    this.lastCapturedZ = this.centerZ + this.halfLen + 0.1;

    this.clearCaptured();
    this.mat.roughness = 0.26;
    this.mat.opacity = 0.84;
    this.mat.color.setHex(0x47413c);
    this.arrowMesh.visible = false;
    this.group.visible = true;
    this._updateDeformedGeometry();
  }

  hide() {
    this.group.visible = false;
    this.state = 'idle';
    this._onComplete = null;
    this.clearCaptured();
  }

  isNearPullTab(worldPos) {
    if (!this.group.visible || !worldPos) return false;
    return worldPos.distanceTo(this.tabGroup.position) <= 1.85;
  }

  clearCaptured() {
    while (this.attachedGroup.children.length > 0) {
      const m = this.attachedGroup.children[0];
      this.attachedGroup.remove(m);
      m.material.dispose();
    }
    this.capturedItems = [];
  }

  update(dt) {
    if (!this.group.visible) return;
    if (this.state === 'bonding') {
      this.bondTimer += dt;
      const t = Math.min(1, this.bondTimer / this.bondDuration);
      this.mat.roughness = THREE.MathUtils.lerp(0.26, 0.86, t);
      this.mat.opacity = THREE.MathUtils.lerp(0.84, 0.96, t);
      this.mat.color.setHex(0x3a3531);
      if (t >= 1) {
        this.state = 'ready';
        this.arrowMesh.visible = true;
      }
      this._updateDeformedGeometry();
    } else if (this.state === 'ready') {
      const pulse = 0.4 + 0.4 * Math.sin(performance.now() * 0.006);
      this.tabMat.emissiveIntensity = pulse;
    }
  }

  peelStep(deltaRatio, softness, onFlakesCaptured) {
    if (this.state !== 'ready' && this.state !== 'peeling') return;
    this.state = 'peeling';
    this.peelProgress = THREE.MathUtils.clamp(this.peelProgress + deltaRatio, 0, 1);

    const peelZ = THREE.MathUtils.lerp(this.centerZ + this.halfLen, this.centerZ - this.halfLen, this.peelProgress);
    if (peelZ < this.lastCapturedZ) {
      const picked = this.flakes.captureStripArea(
        this.centerZ,
        this.halfLen,
        this.halfW * 0.98,
        peelZ,
        this.lastCapturedZ,
        softness
      );
      this.lastCapturedZ = peelZ;
      if (picked.length > 0) {
        this._attachCapturedMeshes(picked);
        if (onFlakesCaptured) onFlakesCaptured(picked);
      }
    }

    this._updateDeformedGeometry();

    if (this.peelProgress >= 0.995 && this.state !== 'done') {
      this.state = 'done';
      if (this._onComplete) {
        const cb = this._onComplete;
        this._onComplete = null;
        cb(this.capturedItems);
      }
    }
  }

  _attachCapturedMeshes(items) {
    for (const it of items) {
      this.capturedItems.push(it);
      if (this.attachedGroup.children.length >= 260) continue;
      const m = new THREE.Mesh(
        this._flakeGeo,
        new THREE.MeshStandardMaterial({ color: it.colorHex || 0xf4e8c6, roughness: 0.78 })
      );
      const s = it.kind === 'plaque' ? 1.75 : it.kind === 'clump' ? 1.15 : 0.75;
      m.scale.set(s, s * 0.3, s);
      m.userData = { localX: it.localX, localZ: it.localZ };
      this.attachedGroup.add(m);
    }
  }

  _evalStripPoint(localX, localZ) {
    // Contoured pore-strip waist pinch + rounded end taper
    const normZ = localZ / this.halfLen;
    const contour = 0.84 + 0.16 * Math.cos(normZ * Math.PI * 0.85) - 0.1 * Math.pow(normZ, 4);
    const shapedX = localX * contour;

    const worldZ = this.centerZ + localZ;
    const peelZ = THREE.MathUtils.lerp(this.halfLen, -this.halfLen, this.peelProgress);
    const baseX = partCenterX(worldZ) + shapedX;

    if (localZ <= peelZ) {
      const y = getScalpHeight(baseX, worldZ) + 0.038;
      return new THREE.Vector3(baseX, y, worldZ);
    }

    const distPeeled = localZ - peelZ;
    const anchorX = partCenterX(this.centerZ + peelZ) + shapedX;
    const anchorY = getScalpHeight(anchorX, this.centerZ + peelZ) + 0.04;
    const curlAngle = Math.min(Math.PI * 0.92, distPeeled * 0.55);
    const liftY = Math.sin(curlAngle) * distPeeled * 0.72 + distPeeled * 0.42;
    const backZ = this.centerZ + peelZ - (1 - Math.cos(curlAngle)) * distPeeled * 0.55 + Math.cos(curlAngle) * distPeeled * 0.35;
    return new THREE.Vector3(anchorX, anchorY + liftY, backZ);
  }

  _updateDeformedGeometry() {
    const pos = this.geo.attributes.position;
    let idx = 0;
    for (let r = 0; r <= this.rows; r++) {
      const v = r / this.rows;
      const localZ = -this.halfLen + v * (this.halfLen * 2);
      for (let c = 0; c <= this.cols; c++) {
        const u = c / this.cols;
        const localX = -this.halfW + u * (this.halfW * 2);
        const pt = this._evalStripPoint(localX, localZ);
        pos.setXYZ(idx, pt.x, pt.y, pt.z);
        idx++;
      }
    }
    pos.needsUpdate = true;
    this.geo.computeVertexNormals();

    const tabPt = this._evalStripPoint(0, this.halfLen + 0.15);
    this.tabGroup.position.copy(tabPt);
    this.tabGroup.position.y += 0.03;

    for (const m of this.attachedGroup.children) {
      const { localX, localZ } = m.userData;
      const p = this._evalStripPoint(localX, localZ);
      m.position.copy(p);
      m.position.y -= 0.02;
    }
  }

  createTrophyMesh() {
    // Contoured charcoal-slate strip showing all white/amber peeled flakes in high contrast!
    const g = new THREE.Group();
    const stripGeo = new THREE.PlaneGeometry(this.halfW * 2, this.halfLen * 2, 16, 28);
    stripGeo.rotateX(-Math.PI / 2);
    const pos = stripGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const normZ = z / this.halfLen;
      const contour = 0.84 + 0.16 * Math.cos(normZ * Math.PI * 0.85) - 0.1 * Math.pow(normZ, 4);
      pos.setX(i, x * contour);
      pos.setY(i, 0.24 * Math.cos((z / this.halfLen) * 1.1));
    }
    stripGeo.computeVertexNormals();

    const stripMat = new THREE.MeshStandardMaterial({ color: 0x2f2b28, roughness: 0.86, side: THREE.DoubleSide });
    const strip = new THREE.Mesh(stripGeo, stripMat);
    g.add(strip);

    const mats = [stripMat];
    for (const it of this.capturedItems.slice(0, 260)) {
      const fMat = new THREE.MeshStandardMaterial({ color: it.colorHex || 0xf4e8c6, roughness: 0.72 });
      mats.push(fMat);
      const m = new THREE.Mesh(this._flakeGeo, fMat);
      const s = it.kind === 'plaque' ? 1.8 : it.kind === 'clump' ? 1.18 : 0.75;
      const z = it.localZ;
      const normZ = z / this.halfLen;
      const contour = 0.84 + 0.16 * Math.cos(normZ * Math.PI * 0.85) - 0.1 * Math.pow(normZ, 4);
      const arch = 0.24 * Math.cos((z / this.halfLen) * 1.1);
      m.position.set(it.localX * contour, arch + 0.045, z);
      m.scale.set(s, s * 0.28, s);
      m.rotation.set(Math.random() * 2, Math.random() * 3, Math.random() * 2);
      g.add(m);
    }
    g.userData.dispose = () => {
      stripGeo.dispose();
      for (const mat of mats) mat.dispose();
    };
    return g;
  }
}
