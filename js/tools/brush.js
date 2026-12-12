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
    this.brushHead = new THREE.Group();
    this.model.add(this.brushHead);
    const coreBristles = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.52, 0.50, 20), bristleMat);
    coreBristles.position.set(0, 0.26, 0);
    coreBristles.scale.set(1.0, 1.0, 1.4);
    this.brushHead.add(coreBristles);

    const tuftGeo = new THREE.CylinderGeometry(0.045, 0.032, 0.48, 6);
    const tufts = new THREE.InstancedMesh(tuftGeo, bristleMat, 72);
    const tuft = new THREE.Object3D();
    for (let i = 0; i < tufts.count; i++) {
      const a = i * Math.PI * 2 / tufts.count;
      const x = Math.cos(a), z = Math.sin(a);
      tuft.position.set(x * 0.49, 0.255, z * 0.69);
      tuft.rotation.set(-z * 0.31, 0, x * 0.29);
      tuft.scale.y = 0.94 + Math.random() * 0.14;
      tuft.updateMatrix();
      tufts.setMatrixAt(i, tuft.matrix);
      tufts.setColorAt(i, new THREE.Color().setScalar(0.86 + Math.random() * 1.8));
    }
    this.brushHead.add(tufts);
    this.up = new THREE.Vector3(0, 1, 0);
    this.pressure = 0;
    this.model.rotation.set(-0.17, -0.54, 0.09);
  }

  setAt(pos, normal, pressed, dt) {
    this.pressure = THREE.MathUtils.damp(this.pressure, pressed ? 1 : 0, 18, dt);
    const spread = this.pressure * 0.1;
    this.brushHead.scale.set(1 + spread, 1 - spread, 1 + spread);
    this.brushHead.position.y = spread * 0.46;
    this.group.position.copy(pos).addScaledVector(normal, 0.24 - this.pressure * 0.20);
    this.group.quaternion.setFromUnitVectors(this.up, normal);
  }
}
