import * as THREE from '../vendor/three.module.min.js';
import { partCenterX, partHalfWidth, getScalpHeight, getScalpNormal } from './scalp.js';

function createSilkyStrandGeometry() {
  const segs = 9;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const len = t * 4.85;
    // Graceful root lift then hugging cranial curvature
    const archY = Math.sin(t * Math.PI * 0.72) * 0.14 - t * t * 0.62;
    const curveZ = Math.sin(t * 2.4) * 0.12;
    const halfW = THREE.MathUtils.lerp(0.025, 0.004, Math.pow(t, 0.75));

    positions.push(len, archY, curveZ - halfW);
    positions.push(len, archY, curveZ + halfW);
    uvs.push(0, t, 1, t);

    if (i < segs) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export class HairSystem {
  constructor() {
    this.group = new THREE.Group();
    this.strandGeo = createSilkyStrandGeometry();
    this.material = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.44,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });
    this.mesh = null;
    this.strands = [];
    this._dummy = new THREE.Object3D();
    this._up = new THREE.Vector3(0, 1, 0);
    this._deflectPos = new THREE.Vector3();
    this._deflectActive = false;
    this._deflectStrength = 0;
  }

  build(quality = 'regular') {
    if (this.mesh) {
      this.group.remove(this.mesh);
      this.mesh.dispose();
      this.mesh = null;
    }

    const total = quality === 'light' ? 1600 : 3200;
    const babyCount = quality === 'light' ? 110 : 210;
    const mainCount = total - babyCount;
    this.strands = [];
    this.mesh = new THREE.InstancedMesh(this.strandGeo, this.material, total);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;

    const color = new THREE.Color();
    let idx = 0;

    // Dense overlapping silky hair locks across both sides of the parting
    while (idx < mainCount) {
      const clumpSize = Math.min(mainCount - idx, 5 + Math.floor(Math.random() * 4));
      const side = (idx % 2 === 0) ? 1 : -1;
      const clumpZ = (Math.random() - 0.5) * 10.6;
      const hw = partHalfWidth(clumpZ);
      const borderJitter = (Math.random() - 0.38) * 0.24;
      const clumpDist = hw * 0.85 + borderJitter + Math.pow(Math.random(), 1.65) * 3.55;
      const clumpYawBias = (Math.random() - 0.5) * 0.24 - (clumpZ < -2.2 ? side * 0.32 : side * 0.06);
      const clumpTint = 0.78 + Math.random() * 0.38;

      for (let k = 0; k < clumpSize; k++) {
        const z = clumpZ + (Math.random() - 0.5) * 0.22;
        const distFromPart = Math.max(0.72, clumpDist + (Math.random() - 0.5) * 0.18);
        const x = partCenterX(z) + side * distFromPart;
        const y = getScalpHeight(x, z);
        const normal = getScalpNormal(x, z);

        const baseYaw = (side > 0 ? 0 : Math.PI) + clumpYawBias + (Math.random() - 0.5) * 0.10;
        const scaleLen = 0.72 + Math.random() * 0.44;
        const scaleThick = 0.92 + Math.random() * 0.42;

        this.strands.push({
          x,
          y,
          z,
          normal: normal.clone(),
          side,
          baseYaw,
          pitch: -0.04 + (Math.random() - 0.5) * 0.08,
          scaleLen,
          scaleThick,
          bendYaw: 0,
          bendPitch: 0,
        });

        const shade = clumpTint * (0.9 + Math.random() * 0.2);
        color.setRGB(0.058 * shade, 0.042 * shade, 0.034 * shade);
        this.mesh.setColorAt(idx, color);
        idx++;
      }
    }

    // Fine baby/root hairs along the ragged parting edge
    for (let b = 0; b < babyCount; b++) {
      const side = b % 2 === 0 ? 1 : -1;
      const z = (Math.random() - 0.5) * 10.4;
      const hw = partHalfWidth(z);
      const distFromPart = hw * (0.60 + Math.random() * 0.40);
      const x = partCenterX(z) + side * distFromPart;
      const y = getScalpHeight(x, z);
      const normal = getScalpNormal(x, z);
      const baseYaw = (side > 0 ? 0 : Math.PI) + (Math.random() - 0.5) * 0.5;

      this.strands.push({
        x,
        y,
        z,
        normal: normal.clone(),
        side,
        baseYaw,
        pitch: -0.02 + (Math.random() - 0.5) * 0.1,
        scaleLen: 0.24 + Math.random() * 0.24,
        scaleThick: 0.65 + Math.random() * 0.25,
        bendYaw: 0,
        bendPitch: 0,
      });

      const shade = 0.82 + Math.random() * 0.35;
      color.setRGB(0.065 * shade, 0.048 * shade, 0.038 * shade);
      this.mesh.setColorAt(idx, color);
      idx++;
    }

    if (this.mesh.instanceColor) {
      this.mesh.instanceColor.needsUpdate = true;
    }
    this._syncMatrices(true);
    this.group.add(this.mesh);
  }

  setDeflection(worldPos, active, strength = 1.0) {
    if (active && worldPos) {
      this._deflectPos.copy(worldPos);
      this._deflectActive = true;
      this._deflectStrength = strength;
    } else {
      this._deflectActive = false;
    }
  }

  update(dt) {
    if (!this.mesh) return;
    let needsSync = false;
    const spring = Math.min(1, dt * 11);

    for (let i = 0; i < this.strands.length; i++) {
      const s = this.strands[i];
      let targetYaw = 0;
      let targetPitch = 0;

      if (this._deflectActive) {
        const dx = s.x - this._deflectPos.x;
        const dz = s.z - this._deflectPos.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < 3.2) {
          const w = (1 - d2 / 3.2) * this._deflectStrength;
          const pushDir = Math.atan2(dz, dx);
          targetYaw = Math.sin(pushDir - s.baseYaw) * 0.48 * w;
          targetPitch = 0.24 * w;
        }
      }

      const dy = targetYaw - s.bendYaw;
      const dp = targetPitch - s.bendPitch;
      if (Math.abs(dy) > 0.002 || Math.abs(dp) > 0.002) {
        s.bendYaw += dy * spring;
        s.bendPitch += dp * spring;
        if (Math.abs(s.bendYaw) < 0.002 && Math.abs(targetYaw) < 0.001) s.bendYaw = 0;
        if (Math.abs(s.bendPitch) < 0.002 && Math.abs(targetPitch) < 0.001) s.bendPitch = 0;
        s._dirty = true;
        needsSync = true;
      } else if (s.bendYaw !== 0 || s.bendPitch !== 0) {
        s.bendYaw = 0;
        s.bendPitch = 0;
        s._dirty = true;
        needsSync = true;
      }
    }

    if (needsSync) {
      this._syncMatrices(false);
    }
  }

  _syncMatrices(all) {
    const qNorm = new THREE.Quaternion();
    const qYaw = new THREE.Quaternion();
    const qPitch = new THREE.Quaternion();
    const axisY = new THREE.Vector3(0, 1, 0);
    const axisZ = new THREE.Vector3(0, 0, 1);

    for (let i = 0; i < this.strands.length; i++) {
      const s = this.strands[i];
      if (!all && !s._dirty) continue;
      s._dirty = false;

      qNorm.setFromUnitVectors(this._up, s.normal);
      qYaw.setFromAxisAngle(axisY, s.baseYaw + s.bendYaw);
      qPitch.setFromAxisAngle(axisZ, s.pitch + s.bendPitch);

      this._dummy.position.set(s.x, s.y + 0.01, s.z);
      this._dummy.quaternion.copy(qNorm).multiply(qYaw).multiply(qPitch);
      this._dummy.scale.set(s.scaleLen, s.scaleThick, s.scaleThick);
      this._dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this._dummy.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
