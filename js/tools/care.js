import * as THREE from '../../vendor/three.module.min.js';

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

    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.16, 1.5, 20), glassMat);
    tube.position.set(0, 0.78, 0);
    const serumCol = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.12, 1.1, 16), serumMat);
    serumCol.position.set(0, 0.65, 0);
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.26, 20), collarMat);
    collar.position.set(0, 1.65, 0);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.24, 18, 18), rubberMat);
    bulb.scale.set(1, 1.55, 1);
    bulb.position.set(0, 2.05, 0);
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
      color: 0xfbfaf7,
      transparent: true,
      opacity: 0.72,
      roughness: 0.16,
      clearcoat: 0.9,
      clearcoatRoughness: 0.12,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      side: THREE.DoubleSide,
    });
    this.faceMaskMesh = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 3.5, 30, 18), this.faceMaskMat);
    this.faceMaskMesh.visible = false;
    this.group.add(this.faceMaskMesh);

    this.dropletsGroup = new THREE.Group();
    this.group.add(this.dropletsGroup);
    this.droplets = [];
    this._dropGeo = new THREE.SphereGeometry(0.11, 14, 14);
    this._dropMat = new THREE.MeshPhysicalMaterial({
      color: 0xfbf2d8,
      transparent: true,
      opacity: 0.8,
      roughness: 0.06,
      clearcoat: 1.0,
    });
    this._up = new THREE.Vector3(0, 1, 0);
  }

  rebuildFaceMask(face) {
    if (!face || !face.ready) return;
    const maskGeo = new THREE.PlaneGeometry(6.2, 3.4, 30, 18);
    const mPos = maskGeo.attributes.position;
    const tmp = new THREE.Vector3();
    for (let i = 0; i < mPos.count; i++) {
      const lx = mPos.getX(i) - 0.06;
      const ly = mPos.getY(i) - 8.15;
      face.projectToFace(lx, ly, 0.088, tmp);
      mPos.setXYZ(i, tmp.x, tmp.y, tmp.z);
    }
    maskGeo.computeVertexNormals();
    if (this.faceMaskMesh.geometry) this.faceMaskMesh.geometry.dispose();
    this.faceMaskMesh.geometry = maskGeo;
  }

  setStep(step, zone = 'scalp') {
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
    while (this.dropletsGroup.children.length > 0) {
      const m = this.dropletsGroup.children[0];
      this.dropletsGroup.remove(m);
    }
    this.droplets = [];
  }

  spawnDroplet(worldPos, normal = this._up) {
    if (this.droplets.length > 28) {
      const old = this.droplets.shift();
      this.dropletsGroup.remove(old.mesh);
    }
    const m = new THREE.Mesh(this._dropGeo, this._dropMat);
    m.position.copy(worldPos).addScaledVector(normal, 0.04);
    m.quaternion.setFromUnitVectors(this._up, normal);
    m.scale.set(0.8, 0.45, 0.8);
    this.dropletsGroup.add(m);
    this.droplets.push({ mesh: m, age: 0 });
  }

  update(dt) {
    for (let i = this.droplets.length - 1; i >= 0; i--) {
      const d = this.droplets[i];
      d.age += dt;
      const spread = 0.8 + d.age * 1.4;
      const flat = Math.max(0.12, 0.48 - d.age * 0.25);
      d.mesh.scale.set(spread, flat, spread);
      if (d.age > 1.8) {
        this.dropletsGroup.remove(d.mesh);
        this.droplets.splice(i, 1);
      }
    }
  }

  setAt(step, pos, normal, pressed, zone = 'scalp', hydration = 0) {
    if (step === 'dropper') {
      this.dropper.visible = true;
      this.massager.visible = false;
      this.faceMaskMesh.visible = false;
      this.dropper.position.copy(pos).addScaledVector(normal, pressed ? 0.04 : 0.28);
      const q = new THREE.Quaternion().setFromUnitVectors(this._up, normal);
      this.dropper.quaternion.copy(q);
      return;
    }

    this.dropper.visible = false;
    if (zone === 'face') {
      this.massager.visible = false;
      this.faceMaskMesh.visible = true;
      const glow = 0.56 + (hydration / 100) * 0.24 + (pressed ? 0.08 : 0);
      this.faceMaskMat.opacity = Math.min(0.86, glow);
    } else {
      this.faceMaskMesh.visible = false;
      this.massager.visible = true;
      this.massager.position.copy(pos).addScaledVector(normal, pressed ? 0.04 : 0.28);
      const q = new THREE.Quaternion().setFromUnitVectors(this._up, normal);
      this.massager.quaternion.copy(q);
      if (pressed) {
        this.massager.rotateY(performance.now() * 0.005);
      }
    }
  }
}
