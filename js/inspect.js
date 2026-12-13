import * as THREE from '../vendor/three.module.min.js';

// Pivot on the working edge and turn the collected side towards the camera.
// Local Y/Z, pitch, yaw, roll. The two adhesives have different aspect ratios.
const FOCUS = {
  extractor: [0.04, 0, 2.05, -0.07, 2.84],
  tweezers:  [-0.04, 0, -0.79, -0.44, 0.35],
  comb:      [0.26, 0.04, 0.12, 0.36, 1.08],
  scraper:   [0.20, 0.08, -0.46, -0.09, 0.16],
  vacuum:    [1.12, 0.11, -0.26, 0.08, -0.23],
  tissue:    [0, 0, -1.27, 0.08, -0.12],
  noseStrip: [0.22, 0, 0.92, -0.15, 0.08],
  strip:     [0.14, 0, 1.05, 0.09, -0.19],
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
    this._fitPoint = new THREE.Vector3();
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
    this.rotX = focus ? 0 : rotX;
    this.rotY = focus ? 0 : rotY;
    if (focus) {
      const [y, z, pitch, yaw, roll] = focus;
      object3D.rotation.set(pitch, yaw, roll, 'ZXY');
      object3D.position.set(0, -y, -z).multiply(object3D.scale).applyQuaternion(object3D.quaternion);
    } else {
      object3D.updateMatrixWorld(true);
      object3D.position.sub(new THREE.Box3().setFromObject(object3D).getCenter(new THREE.Vector3()));
    }

    // Cache actual bounds once per inspection, including all instanced teeth
    // and attached material. Avoid a single large, rotated world-axis box.
    this._corners.length = 0;
    object3D.updateMatrixWorld(true);
    object3D.traverseVisible((mesh) => {
      if (!mesh.geometry || mesh.count === 0) return;
      const owner = mesh.isInstancedMesh ? mesh : mesh.geometry;
      if (!owner.boundingBox || mesh.isInstancedMesh) owner.computeBoundingBox();
      const { min, max } = owner.boundingBox;
      for (let i = 0; i < 8; i++) {
        this._corners.push(new THREE.Vector3(i & 1 ? max.x : min.x,
          i & 2 ? max.y : min.y, i & 4 ? max.z : min.z).applyMatrix4(mesh.matrixWorld));
      }
    });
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
  }

  _fit(camera, square) {
    // Intersect the perspective frustum constraints for every corner.
    // Reserve space above and below the live view for HUD controls.
    const half = Math.tan(camera.fov * Math.PI / 360);
    const kx = half * camera.aspect * 0.90;
    const ky = half * (square ? 0.90 : camera.aspect > 1 ? 0.52 : 0.72);
    let left = Infinity, right = -Infinity, bottom = Infinity, top = -Infinity;
    let distance = 0.25;
    for (const corner of this._corners) {
      const p = this._fitPoint.copy(corner).applyQuaternion(this.pivot.quaternion);
      left = Math.min(left, p.x - kx * p.z);
      right = Math.max(right, p.x + kx * p.z);
      bottom = Math.min(bottom, p.y - ky * p.z);
      top = Math.max(top, p.y + ky * p.z);
      distance = Math.max(distance, p.z + 0.16);
    }
    distance = Math.max(distance, (right - left) / (2 * kx), (top - bottom) / (2 * ky));
    // Zoom towards the catch instead of the centre of the handle.
    const weight = 0.5 * (1 - THREE.MathUtils.smoothstep(camera.zoom, 1, 1.95));
    camera.position.set(weight * (left + right), weight * (bottom + top), distance);
    camera.updateMatrixWorld();
  }

  resize() {
    if (this.active) this._fit(this.camera, false);
  }

  zoomBy(factor) {
    if (!this.active || !Number.isFinite(factor)) return;
    this.zoom = THREE.MathUtils.clamp(this.zoom * factor, 0.5, 3.5);
    this.camera.zoom = this.zoom;
    this.camera.updateProjectionMatrix();
    this.resize();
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
    camera.clearViewOffset();
    camera.updateProjectionMatrix();
    this._fit(camera, true);
    return this.captureJpeg(camera, size, size);
  }

  captureJpeg(camera, width, height) {
    const renderer = this.renderer;
    if (renderer.getContext().isContextLost()) return null;
    // A shared display buffer, independent of the phone's aspect and pixel ratio.
    // r170 treats ordinary render targets as linear intermediates. Select its
    // display-output path for the same ACES curve and sRGB encoding as the canvas.
    const w = Math.max(width, 640), h = Math.max(height, 512);
    if (!this._target || this._target.width < w || this._target.height < h) {
      this.releaseCapture();
      this._target = new THREE.WebGLRenderTarget(w, h, {
        colorSpace: THREE.SRGBColorSpace, internalFormat: 'RGBA8',
        generateMipmaps: false, samples: renderer.capabilities.maxSamples >= 4 ? 2 : 0,
      });
      this._target.isXRRenderTarget = true;
      this._pixels = new Uint8Array(w * h * 4);
      this._canvas = document.createElement('canvas');
    }
    const previous = renderer.getRenderTarget();
    try {
      this._target.viewport.set(0, 0, width, height);
      renderer.setRenderTarget(this._target);
      renderer.render(this.scene, camera);
      renderer.readRenderTargetPixels(this._target, 0, 0, width, height, this._pixels);
    } finally {
      renderer.setRenderTarget(previous);
    }
    const c = this._canvas;
    const ctx = c.getContext('2d');
    if (!this._image || c.width !== width || c.height !== height) {
      c.width = width;
      c.height = height;
      this._image = ctx.createImageData(width, height);
      // Cache flipped row views until the export dimensions change.
      const stride = width * 4;
      this._rows = Array.from({ length: height }, (_, y) =>
        this._pixels.subarray((height - y - 1) * stride, (height - y) * stride));
    }
    for (let y = 0; y < height; y++) this._image.data.set(this._rows[y], y * width * 4);
    ctx.putImageData(this._image, 0, 0);
    return c.toDataURL('image/jpeg', 0.92);
  }

  releaseCapture() {
    this._target?.dispose();
    this._target = this._canvas = this._pixels = this._image = this._rows = null;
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
    this.camera.updateMatrixWorld();
    this.camera.updateProjectionMatrix();
    this.scene.background = this._savedBackground;
    const cb = this._onClose;
    this._onClose = null;
    if (cb) cb();
  }
}
