import * as THREE from '../../vendor/three.module.min.js';
import { createKeratinPlugGeo } from '../plugs.js';

export class TweezersTool {
  constructor() {
    this.group = new THREE.Group();
    this.group.visible = false;
    this.model = new THREE.Group();
    this.group.add(this.model);

    const steelMat = new THREE.MeshStandardMaterial({
      color: 0xb2bec9,
      roughness: 0.23,
      metalness: 0.92,
    });
    const gripMat = new THREE.MeshStandardMaterial({
      color: 0x3b3530,
      roughness: 0.45,
      metalness: 0.4,
    });

    // Tapered surgical stainless arms with fine angled tips
    const armGeo = new THREE.BoxGeometry(0.048, 1.95, 0.12);
    const tipGeo = new THREE.BoxGeometry(0.032, 0.36, 0.085);

    this.armL = new THREE.Group();
    this.armR = new THREE.Group();

    const bodyL = new THREE.Mesh(armGeo, steelMat);
    bodyL.position.set(0, 1.24, 0);
    const tipL = new THREE.Mesh(tipGeo, steelMat);
    tipL.position.set(0.02, 0.17, -0.024);
    tipL.rotation.x = -0.14;
    this.armL.add(bodyL, tipL);

    const bodyR = new THREE.Mesh(armGeo, steelMat);
    bodyR.position.set(0, 1.24, 0);
    const tipR = new THREE.Mesh(tipGeo, steelMat);
    tipR.position.set(-0.02, 0.17, -0.024);
    tipR.rotation.x = -0.14;
    this.armR.add(bodyR, tipR);

    this.armL.position.set(-0.09, 0, 0);
    this.armR.position.set(0.09, 0, 0);
    this.model.add(this.armL, this.armR);

    // Subtle dark grip sleeve + end cap
    const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.45, 16), gripMat);
    sleeve.scale.set(1.2, 1, 0.85);
    sleeve.position.set(0, 1.55, 0);
    this.model.add(sleeve);

    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.28, 14), steelMat);
    cap.position.set(0, 2.25, 0);
    this.model.add(cap);

    this.heldMesh = null;
    this.up = new THREE.Vector3(0, 1, 0);
    this.model.rotation.set(-0.52, 0, 0.24);
  }

  setPinch(closed) {
    const spread = THREE.MathUtils.lerp(this.armR.position.x, closed ? 0.05 : 0.105, 0.44);
    this.armL.position.x = -spread;
    this.armR.position.x = spread;
    const angle = (spread - 0.022) / 2.25;
    this.armL.rotation.z = -angle;
    this.armR.rotation.z = angle;
  }

  holdPlaque(plaque) {
    this.releaseHeld();
    if (!plaque || !plaque.geometry) return;
    const mat = new THREE.MeshStandardMaterial({
      color: plaque.colorHex || 0xf4e8c6,
      roughness: 0.65,
      metalness: 0.02,
    });
    const m = new THREE.Mesh(plaque.geometry, mat);
    if (plaque.scale) m.scale.copy(plaque.scale);
    m.position.set(0, 0.03, 0);
    m.rotation.set(0.35, 0.2, 0.15);
    this.model.add(m);
    this.heldMesh = m;
  }

  holdPlug(plug) {
    this.releaseHeld();
    if (!plug) return;
    const geo = createKeratinPlugGeo(plug.kind === 'filament');
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.42,
      metalness: 0.0,
    });
    const m = new THREE.Mesh(geo, mat);
    const w = plug.radiusScale || 1;
    m.scale.set(w, 1.12 * (plug.lenScale || 1), w);
    m.userData.ownedGeo = true;
    m.position.set(0, 0.018, 0);
    m.rotation.set(-0.35, 0.12, 0.45);
    this.model.add(m);
    this.heldMesh = m;
  }

  releaseHeld() {
    if (this.heldMesh) {
      this.model.remove(this.heldMesh);
      if (this.heldMesh.userData?.ownedGeo) {
        this.heldMesh.geometry?.dispose();
      }
      this.heldMesh.material?.dispose();
      this.heldMesh = null;
    }
  }

  createInspectClone() {
    const clone = this.model.clone();
    clone.rotation.x = -0.25;
    return clone;
  }

  setAt(pos, normal, pinching, grabbedPlug = null) {
    // The gesture sets tension. The tips follow the actual deforming cap until it releases.
    const catchPoint = pinching && grabbedPlug && !grabbedPlug.removed ? grabbedPlug : null;
    const axis = catchPoint ? catchPoint.normal : normal;
    this.group.position.copy(catchPoint ? catchPoint.tip || catchPoint : pos)
      .addScaledVector(axis, this.heldMesh ? 0.39 : pinching ? 0.012 : 0.25);
    this.group.quaternion.setFromUnitVectors(this.up, axis);
    this.setPinch(pinching || !!this.heldMesh);
  }
}
