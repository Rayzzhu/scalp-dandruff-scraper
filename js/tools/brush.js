import * as THREE from '../../vendor/three.module.min.js';

export class BrushTool {
  constructor() {
    this.group = new THREE.Group();
    this.group.visible = false;
    this.model = new THREE.Group();
    this.group.add(this.model);

    const walnutMat = new THREE.MeshPhysicalMaterial({
      color: 0x4b3123,
      roughness: 0.34,
      metalness: 0.06,
      clearcoat: 0.45,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xb08b63,
      roughness: 0.28,
      metalness: 0.85,
    });
    const bristleMat = new THREE.MeshStandardMaterial({
      color: 0x241d1a,
      roughness: 0.86,
    });

    // Sculpted dark-walnut brush head
    const head = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.58, 0.24, 24), walnutMat);
    head.position.set(0, 0.60, 0);
    head.scale.set(1.0, 1.0, 1.45);
    head.castShadow = true;
    this.model.add(head);

    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.20, 0.52, 16), brassMat);
    neck.position.set(0, 0.68, 0.74);
    neck.rotation.x = 1.02;
    this.model.add(neck);

    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.17, 1.9, 16), walnutMat);
    handle.position.set(0, 1.24, 1.42);
    handle.rotation.x = 0.68;
    handle.castShadow = true;
    this.model.add(handle);

    // Multi-ring fanned dark bristles
    const coreBristles = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.52, 0.50, 20), bristleMat);
    coreBristles.position.set(0, 0.26, 0);
    coreBristles.scale.set(1.0, 1.0, 1.4);
    this.model.add(coreBristles);

    const tuftGeo = new THREE.ConeGeometry(0.055, 0.46, 7);
    tuftGeo.rotateX(Math.PI);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const tuft = new THREE.Mesh(tuftGeo, bristleMat);
      tuft.position.set(Math.cos(a) * 0.42, 0.25, Math.sin(a) * 0.62);
      tuft.rotation.z = -Math.cos(a) * 0.12;
      tuft.rotation.x = Math.sin(a) * 0.12;
      this.model.add(tuft);
    }

    this.model.rotation.x = -0.22;
  }

  setAt(pos, normal, pressed) {
    this.group.position.copy(pos).addScaledVector(normal, pressed ? 0.03 : 0.26);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), normal);
    this.group.quaternion.copy(q);
  }
}
