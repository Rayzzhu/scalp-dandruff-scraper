import * as THREE from '../../vendor/three.module.min.js';
import { ResidueBatch, createKeratinPlugGeo, cloneTool } from '../plugs.js';

export class ExtractorTool {
  constructor() {
    this.group = new THREE.Group();
    this.group.visible = false;
    this.model = new THREE.Group();
    this.group.add(this.model);

    const steelMat = new THREE.MeshStandardMaterial({
      color: 0xb6bfc8,
      roughness: 0.14,
      metalness: 0.94,
    });
    const knurlMat = new THREE.MeshStandardMaterial({
      color: 0x858f99,
      roughness: 0.42,
      metalness: 0.85,
    });

    // Surgical stainless oval comedone loop flush at contact tip
    const loop = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.022, 10, 28), steelMat);
    loop.rotation.x = Math.PI / 2;
    loop.scale.set(1.02, 1.25, 1.0);
    loop.position.set(0, 0.024, 0);
    loop.castShadow = true;
    this.model.add(loop);

    // Tapered swan neck angled upward from loop
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.026, 0.56, 12), steelMat);
    neck.position.set(0, 0.25, 0.33);
    neck.rotation.x = 0.58;
    neck.castShadow = true;
    this.model.add(neck);

    // Brushed surgical shaft + knurled grip sleeve
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.044, 1.55, 16), steelMat);
    shaft.position.set(0, 1.12, 0.78);
    shaft.rotation.x = 0.42;
    shaft.castShadow = true;
    this.model.add(shaft);

    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.72, 16), knurlMat);
    grip.position.set(0, 1.48, 0.94);
    grip.rotation.x = 0.42;
    this.model.add(grip);

    this.collected = [];
    this.residue = new ResidueBatch(128, createKeratinPlugGeo(true),
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.48 }));
    this.model.add(this.residue.mesh);
    this.model.rotation.y = 0.58;
    this.up = new THREE.Vector3(0, 1, 0);
    this.pressure = 0;
  }

  addResidue(items) {
    for (const it of items) {
      this.collected.push(it);
      if (this.residue.mesh.count >= 128) continue;
      // A tangential stack on the lip leaves the active pore visible through the centre.
      const m = this.residue.pose;
      const a = Math.random() * Math.PI * 2;
      const r = 0.108 + Math.random() * 0.036;
      const layer = 0.045 + Math.floor(this.residue.mesh.count / 19) * 0.024;
      m.position.set(Math.sin(a) * r, layer, Math.cos(a) * r * 1.22);
      m.rotation.set(0, a, 1.48 + Math.random() * 0.18, 'YXZ');
      const w = (it.radiusScale || 1) * 0.70;
      m.scale.set(w, (it.lenScale || 1) * 0.5, w);
      this.residue.add(it.colorHex);
    }
  }

  getResidueCount() {
    return this.collected.length;
  }

  clearResidue() {
    this.residue.mesh.count = 0;
    this.collected.length = 0;
  }

  createWipeTrophy() {
    const g = new THREE.Group();
    const clothGeo = new THREE.PlaneGeometry(3.6, 3.2, 38, 24);
    const pos = clothGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i);
      pos.setZ(i, 0.035 * Math.sin(6 * x + y) * (x * x + y * y) * 0.26);
    }
    clothGeo.computeVertexNormals();
    const clothMat = new THREE.MeshStandardMaterial({ color: 0x413934, roughness: 0.96, side: THREE.DoubleSide });
    const cloth = new THREE.Mesh(clothGeo, clothMat);
    cloth.rotation.x = -Math.PI / 2;
    g.add(cloth);

    const batch = new ResidueBatch(200, this.residue.mesh.geometry, this.residue.mesh.material);
    for (const it of this.collected.slice(0, 200)) {
      const m = batch.pose;
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * 1.12;
      m.position.set(Math.cos(a) * r, 0.036 + Math.random() * 0.024, Math.sin(a) * r * 0.65);
      m.rotation.set(Math.PI / 2, 1 + Math.random() * 1.7, 0, 'YXZ');
      const w = 1.25 * (it.radiusScale || 1);
      m.scale.set(w, 1.25 * (it.lenScale || 1), w);
      batch.add(it.colorHex);
    }
    g.add(batch.mesh);
    g.userData.dispose = () => {
      batch.mesh.dispose();
      clothGeo.dispose();
      clothMat.dispose();
    };
    return g;
  }

  createInspectClone() {
    const clone = cloneTool(this.model);
    clone.rotation.set(0.48, 0.16, -0.38);
    return clone;
  }

  setAt(pos, normal, pressed, depthMode = 'deep') {
    const target = pressed ? (depthMode === 'deep' ? 1 : 0.72) : 0;
    this.pressure += (target - this.pressure) * 0.35;
    this.group.position.copy(pos).addScaledVector(normal, 0.18 - this.pressure * 0.173);
    this.group.quaternion.setFromUnitVectors(this.up, normal);
    this.model.rotation.x = 0.07 - 0.17 * this.pressure;
  }
}
