import * as THREE from '../../vendor/three.module.min.js';

export class ExtractorTool {
  constructor() {
    this.group = new THREE.Group();
    this.group.visible = false;
    this.model = new THREE.Group();
    this.group.add(this.model);

    const steelMat = new THREE.MeshStandardMaterial({
      color: 0xe8ecf0,
      roughness: 0.14,
      metalness: 0.94,
    });
    const knurlMat = new THREE.MeshStandardMaterial({
      color: 0xa2a7ad,
      roughness: 0.42,
      metalness: 0.85,
    });

    // Surgical stainless oval comedone loop flush at contact tip
    const loop = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.022, 10, 28), steelMat);
    loop.rotation.x = Math.PI / 2;
    loop.scale.set(0.86, 1.25, 1.0);
    loop.position.set(0, 0.024, 0);
    loop.castShadow = true;
    this.model.add(loop);

    // Tapered swan neck angled upward from loop
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.026, 0.56, 12), steelMat);
    neck.position.set(0, 0.25, 0.22);
    neck.rotation.x = 0.58;
    neck.castShadow = true;
    this.model.add(neck);

    // Brushed surgical shaft + knurled grip sleeve
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.044, 1.55, 16), steelMat);
    shaft.position.set(0, 1.12, 0.62);
    shaft.rotation.x = 0.42;
    shaft.castShadow = true;
    this.model.add(shaft);

    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.72, 16), knurlMat);
    grip.position.set(0, 1.48, 0.78);
    grip.rotation.x = 0.42;
    this.model.add(grip);

    // Expressed sebum & whitehead core collected inside/on loop rim
    this.residueGroup = new THREE.Group();
    this.model.add(this.residueGroup);
    this.collected = [];
    this._blobGeo = new THREE.CapsuleGeometry(0.018, 0.055, 4, 6);
  }

  addResidue(items) {
    for (const it of items) {
      if (this.collected.length >= 220) {
        this.collected.push({ ...it });
        continue;
      }
      const mat = new THREE.MeshPhysicalMaterial({
        color: it.colorHex || 0xf3e4b2,
        roughness: 0.36,
        clearcoat: 0.22,
      });
      const m = new THREE.Mesh(this._blobGeo, mat);
      const ang = Math.random() * Math.PI * 2;
      const rad = Math.random() * 0.13;
      m.position.set(Math.cos(ang) * rad * 0.85, 0.032 + Math.random() * 0.02, Math.sin(ang) * rad * 1.15);
      m.rotation.set(Math.random() * 2, Math.random() * 3, Math.random() * 2);
      const s = it.kind === 'pimple' ? 1.35 : it.kind === 'deepPlug' ? 1.25 : 0.85;
      m.scale.setScalar(s);
      this.residueGroup.add(m);
      this.collected.push({ ...it, mesh: m });
    }
  }

  getResidueCount() {
    return this.collected.length;
  }

  clearResidue() {
    while (this.residueGroup.children.length > 0) {
      const m = this.residueGroup.children[0];
      this.residueGroup.remove(m);
      m.material?.dispose();
    }
    this.collected = [];
  }

  createWipeTrophy() {
    const g = new THREE.Group();
    const clothGeo = new THREE.PlaneGeometry(3.6, 3.2);
    const clothMat = new THREE.MeshStandardMaterial({ color: 0x22201e, roughness: 0.92, side: THREE.DoubleSide });
    const cloth = new THREE.Mesh(clothGeo, clothMat);
    cloth.rotation.x = -Math.PI / 2;
    g.add(cloth);

    const mats = [clothMat];
    const count = Math.min(200, this.collected.length);
    for (let i = 0; i < count; i++) {
      const src = this.collected[i];
      const fMat = new THREE.MeshStandardMaterial({ color: src?.colorHex || 0xf3e4b2, roughness: 0.42 });
      mats.push(fMat);
      const m = new THREE.Mesh(this._blobGeo, fMat);
      const a = Math.random() * Math.PI * 2;
      const r = Math.pow(Math.random(), 0.7) * 1.15;
      const s = src?.kind === 'pimple' ? 1.5 : 1.05;
      m.position.set(Math.cos(a) * r, 0.03 + Math.random() * 0.025, Math.sin(a) * r * 0.9);
      m.rotation.set(Math.PI / 2 + (Math.random() - 0.5) * 0.5, Math.random() * 6, Math.random());
      m.scale.setScalar(s);
      g.add(m);
    }

    g.userData.dispose = () => {
      clothGeo.dispose();
      for (const mat of mats) mat.dispose();
    };
    return g;
  }

  createInspectClone() {
    return this.model.clone();
  }

  setAt(pos, normal, pressed, depthMode = 'deep') {
    this.group.position.copy(pos).addScaledVector(normal, pressed ? 0.008 : 0.22);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), normal);
    this.group.quaternion.copy(q);
    this.model.rotation.x = pressed ? (depthMode === 'deep' ? -0.18 : -0.06) : 0.08;
  }
}
