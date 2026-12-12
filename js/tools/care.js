import * as THREE from '../../vendor/three.module.min.js';
import { getScalpHeight, getScalpNormal } from '../scalp.js';
import { drapeSheet } from './towel.js';

export class CareTools {
  constructor() {
    this.group = new THREE.Group();
    this.group.visible = false;

    // 1. Amber apothecary glass serum dropper with visible golden serum column
    this.dropper = new THREE.Group();
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0x9c5a24,
      transparent: true,
      opacity: 0.68,
      roughness: 0.10,
      clearcoat: 0.9,
    });
    const serumMat = new THREE.MeshPhysicalMaterial({
      color: 0xf4cf78,
      emissive: 0x7a5418,
      emissiveIntensity: 0.22,
      transparent: true,
      opacity: 0.82,
      roughness: 0.12,
    });
    const rubberMat = new THREE.MeshStandardMaterial({ color: 0x26211e, roughness: 0.78 });
    const collarMat = new THREE.MeshStandardMaterial({ color: 0xb08b63, roughness: 0.28, metalness: 0.8 });

    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.071, 1.5, 20), glassMat);
    tube.position.set(0, 0.78, 0);
    const serumCol = new THREE.Mesh(new THREE.CylinderGeometry(0.108, 0.047, 1.1, 16), serumMat);
    serumCol.position.set(0, 0.65, 0);
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.26, 20), collarMat);
    collar.position.set(0, 1.65, 0);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.24, 18, 18), rubberMat);
    bulb.scale.set(1, 1.55, 1);
    bulb.position.set(0, 2.05, 0);
    this.bulb = bulb;
    this.dropper.add(tube, serumCol, collar, bulb);
    this.dropper.rotation.x = -0.28;
    this.group.add(this.dropper);

    // 2. Frosted-stone scalloped silicone scalp massager
    this.massager = new THREE.Group();
    this.massager.visible = false;
    const silMat = new THREE.MeshPhysicalMaterial({
      color: 0x9b8e80,
      roughness: 0.44,
      clearcoat: 0.25,
    });
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.84, 0.42, 28), silMat);
    base.position.set(0, 0.55, 0);
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.86, 16), silMat);
    grip.rotation.z = Math.PI / 2;
    grip.scale.set(0.65, 1, 1.4);
    grip.position.set(0, 0.92, 0);
    this.massager.add(base, grip);

    const nubGeo = new THREE.ConeGeometry(0.085, 0.36, 12);
    nubGeo.rotateX(Math.PI);
    for (let ring = 0; ring < 2; ring++) {
      const count = ring === 0 ? 5 : 10;
      const rad = ring === 0 ? 0.28 : 0.56;
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2;
        const nub = new THREE.Mesh(nubGeo, silMat);
        nub.position.set(Math.cos(a) * rad, 0.18, Math.sin(a) * rad);
        this.massager.add(nub);
      }
    }
    this.group.add(this.massager);

    // 3. Translucent frosted hydrogel facial nose & cheek soothing sheet mask
    this.faceMaskMat = new THREE.MeshPhysicalMaterial({
      color: 0xe0f6ec,
      vertexColors: true,
      transparent: true,
      opacity: 0.56,
      roughness: 0.29,
      clearcoat: 0.55,
      clearcoatRoughness: 0.24,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      side: THREE.FrontSide,
    });
    this.faceMaskMesh = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 3.5, 30, 18), this.faceMaskMat);
    this.faceMaskMesh.visible = false;
    this.maskAge = 0;
    this.pressure = 0;
    this.pressPoint = new THREE.Vector3();
    this.maskRest = null;
    this._tilt = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -0.43);
    this.group.add(this.faceMaskMesh);

    this.dropletsGroup = new THREE.Group();
    this.group.add(this.dropletsGroup);
    this.droplets = [];
    this._dropGeo = new THREE.SphereGeometry(0.11, 14, 14);
    this._dropMat = new THREE.MeshPhysicalMaterial({
      color: 0xfbf2d8,
      transparent: true,
      opacity: 0.8,
      depthWrite: false,
      roughness: 0.06,
      clearcoat: 1.0,
    });
    this._up = new THREE.Vector3(0, 1, 0);
    this._normal = new THREE.Vector3();
  }

  rebuildFaceMask(face) {
    if (!face || !face.ready) return;
    this.face = face;
    const maskGeo = new THREE.PlaneGeometry(1, 1, 64, 34);
    const mPos = maskGeo.attributes.position;
    const colors = new Float32Array(mPos.count * 4);
    this.maskRest = drapeSheet(maskGeo, (i, u, v) => {
      const a = u * 2 - 1, b = v * 2 - 1;
      const x = a * (3.31 - 0.34 * b ** 4) - 0.06;
      const bridge = 0.84 * Math.exp(-x * x * 0.88) * v;
      const notch = 0.43 * Math.exp(-x * x * 2.25) * (1 - v);
      const y = -8.41 + b * (1.13 - 0.29 * a ** 4) + bridge + notch;
      mPos.setXY(i, x, y);
      const edge = Math.min(u, v, 1 - u, 1 - v);
      const rim = 1 - THREE.MathUtils.smoothstep(edge, 0, 0.045);
      colors.set([0.95, 1, 0.98, 0.66 + 0.34 * rim], i * 4);
      return face.getFaceSurface(x, y).z + 0.185 + 0.038 * rim;
    }, 19);
    maskGeo.setAttribute('color', new THREE.BufferAttribute(colors, 4));
    mPos.setUsage(THREE.DynamicDrawUsage);
    if (this.faceMaskMesh.geometry) this.faceMaskMesh.geometry.dispose();
    this.faceMaskMesh.geometry = maskGeo;
  }

  _pressMask(pos, pressed, hydration) {
    if (!this.maskRest) return;
    const geo = this.faceMaskMesh.geometry;
    const { position, color, uv } = geo.attributes;
    if (pressed) this.pressPoint.copy(pos);
    const settle = THREE.MathUtils.smoothstep(this.maskAge, 0, 0.58);
    this.faceMaskMat.opacity = (0.85 - hydration * 0.002) * Math.min(1, settle * 4);
    if (settle === 1 && this.pressure === 0 && !this._maskDirty) return;
    for (let i = 0; i < position.count; i++) {
      const x = this.maskRest[i * 3], y = this.maskRest[i * 3 + 1];
      const dx = x - this.pressPoint.x, dy = y - this.pressPoint.y;
      const r2 = dx * dx + dy * dy;
      const pressure = this.pressure * Math.exp(-r2 * 2.45);
      const ring = this.pressure * Math.exp(-((r2 - 0.52) ** 2) * 9);
      const wing = Math.abs(uv.getX(i) - 0.5) * 2;
      const curl = (1 - settle) * (0.08 + 0.65 * wing * wing);
      position.setZ(i, this.maskRest[i * 3 + 2] + curl + 0.042 * ring - 0.058 * pressure);
      color.setXYZ(i, 0.95 - pressure * 0.38, 1 - pressure * 0.12, 0.98 + ring * 0.24);
    }
    color.needsUpdate = position.needsUpdate = true;
    geo.computeVertexNormals();
    this._maskDirty = this.pressure > 0 || settle < 1;
  }

  setStep(step, zone = 'scalp') {
    this.maskAge = 0;
    this.pressure = 0;
    this._pressed = false;
    this._maskDirty = true;
    this.group.visible = true;
    this.dropper.visible = step === 'dropper';
    this.massager.visible = step === 'massager' && zone === 'scalp';
    this.faceMaskMesh.visible = step === 'massager' && zone === 'face';
  }

  hide() {
    this.group.visible = false;
    this.faceMaskMesh.visible = false;
    this.clearDroplets();
  }

  clearDroplets() {
    for (const d of this.droplets) d.mesh.material.dispose();
    this.dropletsGroup.clear();
    this.droplets = [];
  }

  spawnDroplet(worldPos, normal = this._up) {
    if (this.droplets.length > 28) {
      const old = this.droplets.shift();
      this.dropletsGroup.remove(old.mesh);
      old.mesh.material.dispose();
    }
    const m = new THREE.Mesh(this._dropGeo, this._dropMat.clone());
    m.position.copy(worldPos).addScaledVector(normal, 0.04);
    m.quaternion.setFromUnitVectors(this._up, normal);
    m.scale.set(0.8, 0.45, 0.8);
    this.dropletsGroup.add(m);
    // Only the gravity component tangent to the surface drives the drop.
    const slide = normal.clone().multiplyScalar(normal.y).sub(this._up).multiplyScalar(0.24);
    this.droplets.push({ mesh: m, age: 0, origin: worldPos.clone(), normal: normal.clone(), slide });
  }

  update(dt) {
    this.maskAge += dt;
    this.pressure = THREE.MathUtils.damp(this.pressure, this._pressed ? 1 : 0, 17, dt);
    if (this.pressure < 0.002) this.pressure = 0;
    for (let i = this.droplets.length - 1; i >= 0; i--) {
      const d = this.droplets[i];
      d.age += dt;
      const progress = THREE.MathUtils.smoothstep(d.age, 0.08, 1.8);
      const p = d.mesh.position.copy(d.origin).addScaledVector(d.slide, progress);
      const n = this._normal.copy(d.normal);
      if (p.y < -3 && n.z > 0.3 && this.face) {
        const hit = this.face.getFaceSurface(p.x, p.y);
        if (hit.valid && Math.abs(hit.z - p.z) < 0.26) {
          p.z = hit.z;
          n.copy(hit.normal);
        }
      } else if (p.y >= -3 && Math.abs(getScalpHeight(p.x, p.z) - p.y) < 0.18) {
        p.y = getScalpHeight(p.x, p.z);
        getScalpNormal(p.x, p.z, n);
      }
      p.addScaledVector(n, 0.018 + 0.055 * (1 - progress));
      d.mesh.quaternion.setFromUnitVectors(this._up, n);
      const spread = 0.72 + progress * 1.58;
      d.mesh.scale.set(spread, 0.82 - progress * 0.74, spread);
      d.mesh.material.opacity = 0.8 * (1 - progress);
      if (d.age > 1.8) {
        this.dropletsGroup.remove(d.mesh);
        d.mesh.material.dispose();
        this.droplets.splice(i, 1);
      }
    }
  }

  setAt(step, pos, normal, pressed, zone = 'scalp', hydration = 0) {
    this._pressed = pressed;
    if (step === 'dropper') {
      this.dropper.visible = true;
      this.massager.visible = false;
      this.faceMaskMesh.visible = false;
      this.dropper.position.copy(pos).addScaledVector(normal, pressed ? 0.04 : 0.28);
      this.dropper.quaternion.setFromUnitVectors(this._up, normal).multiply(this._tilt);
      this.bulb.scale.set(1 + this.pressure * 0.09, 1.55 - this.pressure * 0.22, 1);
      return;
    }

    this.dropper.visible = false;
    if (zone === 'face') {
      this.massager.visible = false;
      this.faceMaskMesh.visible = true;
      this._pressMask(pos, pressed, hydration);
    } else {
      this.faceMaskMesh.visible = false;
      this.massager.visible = true;
      this.massager.position.copy(pos).addScaledVector(normal, pressed ? 0.04 : 0.28);
      this.massager.quaternion.setFromUnitVectors(this._up, normal);
      this.massager.scale.y = 1 - this.pressure * 0.14;
      this.massager.rotateY(Math.sin(performance.now() * 0.011) * this.pressure * 0.36);
    }
  }
}
