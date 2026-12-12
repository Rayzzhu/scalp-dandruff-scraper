import * as THREE from '../vendor/three.module.min.js';

// Crop the handle on purpose. These regions surround the working end in model space.
const FOCUS = {
  extractor: [0.20, -0.06, 0.14, -0.23, 0.24, -1.04],
  tweezers: [0.34, -0.22, 0.54, -0.24, 0.15, 0.30],
  comb: [1.23, -0.06, 0.74, -0.12, 0.12, 0.24],
  scraper: [0.76, -0.06, 0.65, -0.15, 0.16, 0.20],
  vacuum: [0.46, 0.65, 2.04, -0.36, 0.60, 0.24],
};

function studioBackground() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d');
  const light = ctx.createRadialGradient(105, 107, 10, 132, 123, 183);
  light.addColorStop(0, '#fff8ee');
  light.addColorStop(0.6, '#e7d9cc');
  light.addColorStop(1, '#baa69a');
  ctx.fillStyle = light;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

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
    this._savedOrientation = new THREE.Quaternion();
    this._studio = studioBackground();
    this._corners = [];
    this._zoomIn = document.getElementById('inspect-zoom-in');
    this._zoomOut = document.getElementById('inspect-zoom-out');
    this._zoomValue = document.getElementById('inspect-zoom-value');
    this._zoomIn.addEventListener('click', () => this.zoomBy(1.25));
    this._zoomOut.addEventListener('click', () => this.zoomBy(0.8));
    this._onClose = null;
  }

  open(object3D, { rotX = 0.55, rotY = 0.35, count = 0, tool = '', onClose = null } = {}) {
    this.clearPivot();
    this.active = true;
    this._onClose = onClose;
    document.getElementById('inspect-count').textContent = count > 0 ? '× ' + count : '';
    const focus = FOCUS[tool];
    this.rotX = focus ? focus[5] : rotX;
    this.rotY = focus ? rotY * 0.55 : rotY;
    if (tool === 'tissue') {
      // Its residue sits on the contact (negative Y) face.
      object3D.rotation.set(-1.25, 0, 0);
      this.rotX = 0.08;
      this.rotY = 0.12;
    }
    const box = new THREE.Box3();
    if (focus) {
      const [w, bottom, top, rear, front] = focus;
      box.min.set(-w, bottom, rear);
      box.max.set(w, top, front);
    } else {
      // Geometry of the trophy is independent of the rotation used on the tool.
      object3D.updateMatrixWorld(true);
      box.setFromObject(object3D);
    }
    const center = box.getCenter(new THREE.Vector3());
    object3D.updateMatrix();
    this._corners.length = 0;
    for (const x of [box.min.x, box.max.x]) {
      for (const y of [box.min.y, box.max.y]) {
        for (const z of [box.min.z, box.max.z]) {
          const corner = new THREE.Vector3(x, y, z).sub(center);
          if (focus) corner.applyQuaternion(object3D.quaternion);
          this._corners.push(corner);
        }
      }
    }
    if (focus) center.applyMatrix4(object3D.matrix);
    object3D.position.sub(center);
    this.pivot.add(object3D);
    this.pivot.rotation.set(this.rotX, this.rotY, 0);
    this.group.visible = true;

    this._savedCamPos.copy(this.camera.position);
    this._savedOrientation.copy(this.camera.quaternion);
    this._savedZoom = this.camera.zoom;
    this._savedBackground = this.scene.background;
    this.scene.background = this._studio;
    this.camera.quaternion.identity();
    this.zoom = 1;
    this.zoomBy(1);
    this.resize();
  }

  _fitDistance(aspect) {
    const halfHeight = Math.tan(this.camera.fov * Math.PI / 360);
    const heightMargin = aspect === 1 ? 0.88 : aspect > 1 ? 0.62 : 0.75;
    let distance = 0.25;
    const p = new THREE.Vector3();
    for (const corner of this._corners) {
      p.copy(corner).applyQuaternion(this.pivot.quaternion);
      const extent = Math.max(Math.abs(p.x) / (aspect * 0.90), Math.abs(p.y) / heightMargin);
      distance = Math.max(distance, p.z + Math.max(0.2, extent / halfHeight));
    }
    return distance;
  }

  resize() {
    if (!this.active) return;
    this.camera.position.set(0, 0, this._fitDistance(this.camera.aspect));
  }

  zoomBy(factor) {
    if (!this.active || !Number.isFinite(factor)) return;
    this.zoom = THREE.MathUtils.clamp(this.zoom * factor, 0.5, 3.5);
    this.camera.zoom = this.zoom;
    this.camera.updateProjectionMatrix();
    this._zoomValue.textContent = Math.round(this.zoom * 100) + '%';
    this._zoomIn.disabled = this.zoom >= 3.5;
    this._zoomOut.disabled = this.zoom <= 0.5;
  }

  rotateBy(dx, dy) {
    if (!this.active) return;
    this.rotY += dx * 0.01;
    this.rotX = THREE.MathUtils.clamp(this.rotX + dy * 0.01, -1.35, 1.35);
    this.pivot.rotation.set(this.rotX, this.rotY, 0);
    this.resize();
  }

  captureSquareJpeg(size = 512) {
    const camera = this.camera.clone();
    camera.aspect = 1;
    camera.zoom = 1;
    camera.position.z = this._fitDistance(1);
    camera.updateProjectionMatrix();
    this.renderer.render(this.scene, camera);
    const src = this.renderer.domElement;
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
    this.camera.quaternion.copy(this._savedOrientation);
    this.camera.zoom = this._savedZoom;
    this.camera.updateProjectionMatrix();
    this.scene.background = this._savedBackground;
    const cb = this._onClose;
    this._onClose = null;
    if (cb) cb();
  }
}
