import * as THREE from '../vendor/three.module.min.js';

export class InspectController {
  constructor(scene, camera, renderer) {
    this.scene = scene;
    this.camera = camera;
    this.renderer = renderer;

    this.group = new THREE.Group();
    this.group.visible = false;
    this.scene.add(this.group);

    this.pivot = new THREE.Group();
    this.group.add(this.pivot);

    this.active = false;
    this.rotX = 0.55;
    this.rotY = 0.35;
    this.zoom = 1.0;
    this._savedCamPos = new THREE.Vector3();
    this._savedCamTarget = new THREE.Vector3();
    this._onClose = null;
  }

  open(object3D, { rotX = 0.55, rotY = 0.35, distance = null, onClose = null } = {}) {
    this.clearPivot();
    this.active = true;
    this.rotX = rotX;
    this.rotY = rotY;
    this._onClose = onClose;

    // Center object bounding box at origin and auto-fit distance so nothing clips the HUD header
    const box = new THREE.Box3().setFromObject(object3D);
    const center = new THREE.Vector3();
    const size = new THREE.Vector3();
    box.getCenter(center);
    box.getSize(size);
    object3D.position.sub(center);

    const maxDim = Math.max(size.x, size.y, size.z, 1.2);
    const autoDist = Math.max(4.2, maxDim * 1.98);
    this._squareDistance = distance ? Math.max(distance, autoDist) : autoDist;
    const portraitBoost = this.camera.aspect < 0.9 ? 1.0 / Math.max(0.58, this.camera.aspect * 1.32) : 1.0;
    this._distance = this._squareDistance * portraitBoost;

    this.pivot.add(object3D);
    this.pivot.rotation.set(this.rotX, this.rotY, 0);
    this.pivot.position.set(0, -0.38, 0);
    this.group.visible = true;

    this._savedCamPos.copy(this.camera.position);
    this.camera.position.set(0, 0.0, this._distance);
    this.camera.lookAt(0, 0, 0);
  }

  rotateBy(dx, dy) {
    if (!this.active) return;
    this.rotY += dx * 0.01;
    this.rotX = THREE.MathUtils.clamp(this.rotX + dy * 0.01, -1.35, 1.35);
    this.pivot.rotation.set(this.rotX, this.rotY, 0);
  }

  captureSquareJpeg(size = 512) {
    const prevAspect = this.camera.aspect;
    const prevZ = this.camera.position.z;
    if (Math.abs(prevAspect - 1) > 0.01) {
      this.camera.aspect = 1;
      this.camera.position.z = this._squareDistance || prevZ;
      this.camera.updateProjectionMatrix();
    }
    this.renderer.render(this.scene, this.camera);
    const src = this.renderer.domElement;
    if (Math.abs(prevAspect - 1) > 0.01) {
      this.camera.aspect = prevAspect;
      this.camera.position.z = prevZ;
      this.camera.updateProjectionMatrix();
    }
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d');

    ctx.drawImage(src, 0, 0, src.width, src.height, 0, 0, size, size);
    return c.toDataURL('image/jpeg', 0.88);
  }

  clearPivot() {
    while (this.pivot.children.length > 0) {
      const child = this.pivot.children[0];
      if (typeof child.userData?.dispose === 'function') {
        child.userData.dispose();
      }
      this.pivot.remove(child);
    }
  }

  close() {
    if (!this.active) return;
    this.active = false;
    this.group.visible = false;
    this.clearPivot();
    this.camera.position.copy(this._savedCamPos);
    const cb = this._onClose;
    this._onClose = null;
    if (cb) cb();
  }
}
