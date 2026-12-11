import * as THREE from '../vendor/three.module.min.js';

export const FACE_SPAN_X = 11.2;
export const FACE_SPAN_Y = 8.4;
export const FACE_CENTER_Y = -2.9;
export const FACE_MIN_Y = FACE_CENTER_Y - FACE_SPAN_Y * 0.5; // -7.1
export const FACE_MAX_Y = FACE_CENTER_Y + FACE_SPAN_Y * 0.5; // +1.3

function gauss2(dx, dy, sx, sy) {
  const tx = dx / sx;
  const ty = dy / sy;
  return Math.exp(-(tx * tx + ty * ty));
}

export function getFaceZ(x, y) {
  // Narrow lower jaw gracefully into soft chin contour
  const jawT = THREE.MathUtils.clamp((-y - 3.6) / 3.5, 0, 1);
  const rx = THREE.MathUtils.lerp(6.45, 4.95, jawT * jawT);
  const nx = x / rx;
  const ny = (y + 2.75) / 5.75;
  const r2 = nx * nx + ny * ny * 0.62;
  let z = 7.35 * Math.sqrt(Math.max(0.05, 1.0 - Math.min(0.94, r2 * 0.78)));

  // Soft brow ridge arch
  const browBand = Math.exp(-Math.pow((y + 0.62 + 0.045 * x * x) / 0.42, 2));
  const browMask = Math.exp(-Math.pow(x / 3.4, 2));
  z += 0.24 * browBand * browMask;

  // Recessed orbital eye sockets with gently domed closed eyelids
  for (const sx of [-1, 1]) {
    const ex = x - sx * 1.98;
    const ey = y + 1.52;
    const socket = gauss2(ex, ey, 1.05, 0.62);
    const lidDome = gauss2(ex, ey - 0.04, 0.72, 0.34);
    z -= 0.46 * socket;
    z += 0.22 * lidDome;
  }

  // Hero 3D Macro Nose: glabella -> bridge -> protruding rounded tip -> flaring alae
  const bridge =
    Math.exp(-Math.pow(x / 0.68, 2)) *
    Math.exp(-Math.pow((y + 2.35) / 1.38, 2)) *
    (0.75 + 0.45 * THREE.MathUtils.clamp((-y - 1.1) / 2.4, 0, 1));
  const noseTip = gauss2(x, y + 3.42, 0.76, 0.62);
  const wingL = gauss2(x + 1.04, y + 3.56, 0.56, 0.48);
  const wingR = gauss2(x - 1.04, y + 3.56, 0.56, 0.48);
  const alarCreaseL = gauss2(x + 1.56, y + 3.42, 0.24, 0.68);
  const alarCreaseR = gauss2(x - 1.56, y + 3.42, 0.24, 0.68);
  const nostrilL = gauss2(x + 0.54, y + 3.96, 0.27, 0.19);
  const nostrilR = gauss2(x - 0.54, y + 3.96, 0.27, 0.19);

  z += 1.02 * bridge + 1.48 * noseTip + 0.68 * (wingL + wingR);
  z -= 0.24 * (alarCreaseL + alarCreaseR) + 0.34 * (nostrilL + nostrilR);

  // Sculpted cheeks, subtle philtrum, serene closed lips, and chin
  z += 0.42 * (gauss2(x + 2.58, y + 3.05, 1.45, 1.25) + gauss2(x - 2.58, y + 3.05, 1.45, 1.25));
  z -= 0.12 * gauss2(x, y + 4.35, 0.22, 0.32); // philtrum dimple
  const upperLip = gauss2(x, y + 4.86, 0.92, 0.22);
  const lowerLip = gauss2(x, y + 5.22, 0.86, 0.24);
  const lipSeam = gauss2(x, y + 5.04, 1.02, 0.08);
  z += 0.26 * upperLip + 0.24 * lowerLip - 0.18 * lipSeam;
  z += 0.28 * gauss2(x, y + 6.18, 1.05, 0.75); // chin

  // Gently tuck extreme forehead edge back so it meets scalp hairline without protruding
  const topTuck = THREE.MathUtils.clamp((y - 0.75) / 0.55, 0, 1);
  z -= topTuck * topTuck * 0.28;

  return z;
}

export function getFaceNormal(x, y, out = new THREE.Vector3()) {
  const e = 0.045;
  const zL = getFaceZ(x - e, y);
  const zR = getFaceZ(x + e, y);
  const zD = getFaceZ(x, y - e);
  const zU = getFaceZ(x, y + e);
  out.set(zL - zR, zD - zU, 2 * e).normalize();
  return out;
}

export function projectToFace(x, y, offset = 0, out = new THREE.Vector3()) {
  const z = getFaceZ(x, y);
  const n = getFaceNormal(x, y);
  out.set(x, y, z).addScaledVector(n, offset);
  return out;
}

export function faceWorldToUV(x, y) {
  return {
    u: THREE.MathUtils.clamp((x + FACE_SPAN_X * 0.5) / FACE_SPAN_X, 0, 1),
    v: THREE.MathUtils.clamp((y - FACE_MIN_Y) / FACE_SPAN_Y, 0, 1),
  };
}

function createFaceMicroBumpTexture() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = 124 + Math.floor((Math.random() - 0.5) * 30);
    d[i] = n;
    d[i + 1] = n;
    d[i + 2] = n;
    d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);

  for (let i = 0; i < 820; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = 0.75 + Math.random() * 1.45;
    const g = ctx.createRadialGradient(x, y, 0.2, x, y, r * 2.1);
    g.addColorStop(0, 'rgba(38, 38, 38, 0.44)');
    g.addColorStop(0.6, 'rgba(182, 182, 182, 0.16)');
    g.addColorStop(1, 'rgba(128, 128, 128, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r * 2.1, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 4);
  return tex;
}

function createVellusHairGeometry() {
  const geo = new THREE.ConeGeometry(0.011, 0.18, 4, 1);
  geo.translate(0, 0.09, 0);
  geo.rotateX(Math.PI * 0.42);
  return geo;
}

export class FaceSystem {
  constructor() {
    this.group = new THREE.Group();

    const segX = 112;
    const segZ = 112;
    const geo = new THREE.PlaneGeometry(FACE_SPAN_X, FACE_SPAN_Y, segX, segZ);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i) + FACE_CENTER_Y;
      pos.setY(i, y);
      pos.setZ(i, getFaceZ(x, y));
    }
    geo.computeVertexNormals();

    this.texSize = 1536;
    this.baseCanvas = document.createElement('canvas');
    this.stateCanvas = document.createElement('canvas');
    this.poreOverlayCanvas = document.createElement('canvas');
    this.diffCanvas = document.createElement('canvas');
    this.roughCanvas = document.createElement('canvas');

    this._setCanvasSizes(this.texSize);

    this.diffTex = new THREE.CanvasTexture(this.diffCanvas);
    this.diffTex.colorSpace = THREE.SRGBColorSpace;
    this.diffTex.anisotropy = 8;

    this.roughTex = new THREE.CanvasTexture(this.roughCanvas);
    this.roughTex.anisotropy = 8;

    this.bumpTex = createFaceMicroBumpTexture();

    this.material = new THREE.MeshPhysicalMaterial({
      map: this.diffTex,
      roughnessMap: this.roughTex,
      bumpMap: this.bumpTex,
      bumpScale: 0.022,
      roughness: 1.0,
      metalness: 0.0,
      clearcoat: 0.26,
      clearcoatRoughness: 0.34,
      sheen: 0.18,
      sheenRoughness: 0.62,
    });

    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.receiveShadow = true;
    this.mesh.name = 'face-mesh';
    this.group.add(this.mesh);

    // Unified sculptural head, cranium, ears, neck & posterior hair bust
    this.bustMat = new THREE.MeshStandardMaterial({
      color: 0xdfc5b1,
      roughness: 0.78,
    });
    this.backHairMat = new THREE.MeshStandardMaterial({
      color: 0x16110e,
      roughness: 0.56,
      metalness: 0.03,
    });

    // Inner cranium form tucked strictly underneath ScalpSystem (+1.60 max) and behind FaceMesh
    const craniumGeo = new THREE.SphereGeometry(1.0, 48, 36);
    craniumGeo.scale(6.05, 4.95, 6.75);
    const cranium = new THREE.Mesh(craniumGeo, this.bustMat);
    cranium.position.set(0, -3.35, -0.45);
    cranium.receiveShadow = true;
    this.group.add(cranium);

    // Tapered sculptural spa neck
    const neckGeo = new THREE.CylinderGeometry(2.85, 3.35, 4.8, 32);
    const neck = new THREE.Mesh(neckGeo, this.bustMat);
    neck.position.set(0, -8.85, -1.25);
    neck.rotation.x = 0.06;
    this.group.add(neck);

    // Soft sculpted ears
    const earGeo = new THREE.SphereGeometry(0.95, 18, 16);
    earGeo.scale(0.45, 1.35, 0.85);
    for (const sx of [-1, 1]) {
      const ear = new THREE.Mesh(earGeo, this.bustMat);
      ear.position.set(sx * 5.95, -3.1, -0.75);
      ear.rotation.z = sx * -0.14;
      ear.rotation.y = sx * 0.22;
      this.group.add(ear);
    }

    // Posterior & temporal hair cap so 360° head orbit feels cohesive
    const backHairGeo = new THREE.SphereGeometry(1.0, 44, 32, 0, Math.PI * 2, 0, Math.PI * 0.72);
    backHairGeo.scale(6.22, 5.12, 6.95);
    const backHair = new THREE.Mesh(backHairGeo, this.backHairMat);
    backHair.position.set(0, -3.45, -1.15);
    backHair.rotation.x = -0.35;
    this.group.add(backHair);

    // Subtle fine peach-fuzz vellus hairs around nose tip & alae
    this.vellusGeo = createVellusHairGeometry();
    this.vellusMat = new THREE.MeshStandardMaterial({
      color: 0xcbb69e,
      roughness: 0.65,
      transparent: true,
      opacity: 0.45,
    });
    this.vellusMesh = null;

    this._preset = null;
    this._settings = null;
    this._dirtyDiff = false;
    this._dirtyRough = false;
    this._lastUpload = 0;
  }

  _setCanvasSizes(size) {
    this.texSize = size;
    for (const c of [
      this.baseCanvas,
      this.stateCanvas,
      this.poreOverlayCanvas,
      this.diffCanvas,
      this.roughCanvas,
    ]) {
      c.width = size;
      c.height = size;
    }
    this.baseCtx = this.baseCanvas.getContext('2d');
    this.stateCtx = this.stateCanvas.getContext('2d');
    this.poreCtx = this.poreOverlayCanvas.getContext('2d');
    this.diffCtx = this.diffCanvas.getContext('2d');
    this.roughCtx = this.roughCanvas.getContext('2d');
  }

  _compositeDiffuse() {
    const s = this.texSize;
    this.diffCtx.clearRect(0, 0, s, s);
    this.diffCtx.drawImage(this.baseCanvas, 0, 0);
    this.diffCtx.drawImage(this.stateCanvas, 0, 0);
    this.diffCtx.drawImage(this.poreOverlayCanvas, 0, 0);
  }

  _toPx(worldX, worldY) {
    const { u, v } = faceWorldToUV(worldX, worldY);
    return {
      px: u * this.texSize,
      py: (1 - v) * this.texSize,
    };
  }

  _buildVellusHairs(quality = 'regular') {
    if (this.vellusMesh) {
      this.group.remove(this.vellusMesh);
      this.vellusMesh.dispose();
      this.vellusMesh = null;
    }
    const count = quality === 'light' ? 75 : 170;
    const mesh = new THREE.InstancedMesh(this.vellusGeo, this.vellusMat, count);
    const dummy = new THREE.Object3D();
    const up = new THREE.Vector3(0, 1, 0);
    const n = new THREE.Vector3();
    const p = new THREE.Vector3();
    const q = new THREE.Quaternion();

    for (let i = 0; i < count; i++) {
      const x = (Math.random() - 0.5) * 2.5;
      const y = -3.95 + Math.random() * 2.1;
      getFaceNormal(x, y, n);
      projectToFace(x, y, 0.004, p);
      q.setFromUnitVectors(up, n);
      dummy.position.copy(p);
      dummy.quaternion.copy(q);
      dummy.rotateY((Math.random() - 0.5) * 1.4);
      dummy.scale.setScalar(0.65 + Math.random() * 0.55);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    this.vellusMesh = mesh;
    this.group.add(mesh);
  }

  reset(preset, settings) {
    this._preset = preset;
    this._settings = settings;
    this.bustMat.color.set(preset.skinTint);

    const isMobile = typeof window !== 'undefined' && (window.innerWidth < 768 || (navigator.maxTouchPoints || 0) > 0);
    const targetSize = settings.quality === 'light' ? 768 : isMobile ? 1024 : 1536;
    if (this.texSize !== targetSize) {
      this._setCanvasSizes(targetSize);
    }

    const s = this.texSize;
    const bctx = this.baseCtx;
    const sctx = this.stateCtx;
    const pctx = this.poreCtx;
    const rctx = this.roughCtx;
    const sc = s / 1024;

    // 1. Base dermal tone + mottled capillary variation
    bctx.fillStyle = preset.skinTint;
    bctx.fillRect(0, 0, s, s);

    for (let i = 0; i < 240; i++) {
      const x = Math.random() * s;
      const y = Math.random() * s;
      const rad = (22 + Math.random() * 78) * sc;
      const g = bctx.createRadialGradient(x, y, 2, x, y, rad);
      const warm = Math.random() > 0.45;
      g.addColorStop(0, warm ? 'rgba(186, 118, 96, 0.085)' : 'rgba(255, 240, 228, 0.08)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      bctx.fillStyle = g;
      bctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }

    // Soft rosy cheek warmth & nose bridge/tip natural blush
    for (const cx of [-2.45, 2.45]) {
      const { px, py } = this._toPx(cx, -3.1);
      const rad = 145 * sc;
      const g = bctx.createRadialGradient(px, py, 8 * sc, px, py, rad);
      g.addColorStop(0, 'rgba(206, 118, 108, 0.14)');
      g.addColorStop(1, 'rgba(206, 118, 108, 0)');
      bctx.fillStyle = g;
      bctx.fillRect(px - rad, py - rad, rad * 2, rad * 2);
    }

    // Soft natural eyebrows & serene closed eyelashes
    bctx.save();
    for (const sx of [-1, 1]) {
      // Natural feathered brow arch
      for (let i = 0; i < 72; i++) {
        const t = i / 71;
        const bx = sx * THREE.MathUtils.lerp(0.85, 3.15, t);
        const by = -0.62 + 0.18 * Math.sin(t * Math.PI) - t * 0.14;
        const { px, py } = this._toPx(bx, by);
        bctx.strokeStyle = 'rgba(42, 32, 26, 0.28)';
        bctx.lineWidth = (1.6 + (1 - t) * 0.9) * sc;
        bctx.beginPath();
        bctx.moveTo(px, py + 7 * sc);
        bctx.lineTo(px + sx * 10 * sc, py - 9 * sc);
        bctx.stroke();
      }

      // Serene closed curved eyelid crease & lash line
      bctx.strokeStyle = 'rgba(48, 34, 28, 0.62)';
      bctx.lineWidth = 3.2 * sc;
      bctx.lineCap = 'round';
      bctx.beginPath();
      const p0 = this._toPx(sx * 1.18, -1.56);
      const pm = this._toPx(sx * 1.98, -1.78);
      const p1 = this._toPx(sx * 2.78, -1.54);
      bctx.moveTo(p0.px, p0.py);
      bctx.quadraticCurveTo(pm.px, pm.py, p1.px, p1.py);
      bctx.stroke();

      bctx.strokeStyle = 'rgba(130, 88, 72, 0.24)';
      bctx.lineWidth = 2.0 * sc;
      bctx.beginPath();
      const c0 = this._toPx(sx * 1.25, -1.32);
      const cm = this._toPx(sx * 1.98, -1.18);
      const c1 = this._toPx(sx * 2.68, -1.34);
      bctx.moveTo(c0.px, c0.py);
      bctx.quadraticCurveTo(cm.px, cm.py, c1.px, c1.py);
      bctx.stroke();
    }

    // Subtle recessed nostrils shading
    for (const nx of [-0.55, 0.55]) {
      const { px, py } = this._toPx(nx, -3.98);
      const rx = 24 * sc;
      const ry = 14 * sc;
      const g = bctx.createRadialGradient(px, py, 2 * sc, px, py, rx);
      g.addColorStop(0, 'rgba(56, 30, 26, 0.72)');
      g.addColorStop(0.65, 'rgba(98, 56, 48, 0.25)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      bctx.fillStyle = g;
      bctx.beginPath();
      bctx.ellipse(px, py, rx, ry, nx < 0 ? 0.25 : -0.25, 0, Math.PI * 2);
      bctx.fill();
    }

    // Muted warm rose-taupe closed lips
    {
      const lipLeft = this._toPx(-1.18, -5.06);
      const lipRight = this._toPx(1.18, -5.06);
      const lipTop = this._toPx(0, -4.78);
      const lipBot = this._toPx(0, -5.36);
      const cx = (lipLeft.px + lipRight.px) * 0.5;
      const cy = (lipTop.py + lipBot.py) * 0.5;
      const lg = bctx.createRadialGradient(cx, cy, 8 * sc, cx, cy, (lipRight.px - lipLeft.px) * 0.58);
      lg.addColorStop(0, 'rgba(176, 108, 102, 0.42)');
      lg.addColorStop(0.7, 'rgba(168, 102, 96, 0.24)');
      lg.addColorStop(1, 'rgba(168, 102, 96, 0)');
      bctx.fillStyle = lg;
      bctx.fillRect(lipLeft.px - 30 * sc, lipTop.py - 20 * sc, lipRight.px - lipLeft.px + 60 * sc, lipBot.py - lipTop.py + 40 * sc);

      bctx.strokeStyle = 'rgba(112, 62, 58, 0.45)';
      bctx.lineWidth = 2.6 * sc;
      bctx.beginPath();
      bctx.moveTo(lipLeft.px, lipLeft.py);
      bctx.quadraticCurveTo(cx, cy + 4 * sc, lipRight.px, lipRight.py);
      bctx.stroke();
    }

    // Soft forehead top hairline transition so scalp meets face cleanly
    const hairTop = bctx.createLinearGradient(0, 0, 0, 120 * sc);
    hairTop.addColorStop(0, 'rgba(26, 18, 14, 0.72)');
    hairTop.addColorStop(0.45, 'rgba(34, 24, 19, 0.22)');
    hairTop.addColorStop(1, 'rgba(0,0,0,0)');
    bctx.fillStyle = hairTop;
    bctx.fillRect(0, 0, s, 120 * sc);
    bctx.restore();

    // 2. Clear dynamic state layer (empty pores + pimple halos + redness)
    sctx.clearRect(0, 0, s, s);

    // 3. Persistent crisp facial micro-pores concentrated on nose tip, bridge, alae, cheeks & chin
    pctx.clearRect(0, 0, s, s);
    for (let i = 0; i < 2600; i++) {
      let wx;
      let wy;
      const roll = Math.random();
      if (roll < 0.56) {
        // Nose tip, bridge & alar wings
        wx = (Math.random() - 0.5) * 3.1;
        wy = -4.0 + Math.random() * 2.7;
      } else if (roll < 0.80) {
        // Inner cheeks
        const side = Math.random() < 0.5 ? -1 : 1;
        wx = side * (1.5 + Math.random() * 2.2);
        wy = -4.3 + Math.random() * 2.1;
      } else {
        // Forehead & chin
        wx = (Math.random() - 0.5) * 4.8;
        wy = Math.random() < 0.5 ? -0.5 + Math.random() * 1.1 : -6.4 + Math.random() * 0.9;
      }
      // Skip eye lids & lips
      if (Math.abs(wx) > 1.0 && Math.abs(wx) < 3.0 && wy > -2.0 && wy < -1.1) continue;
      if (Math.abs(wx) < 1.3 && wy > -5.45 && wy < -4.65) continue;

      const { px, py } = this._toPx(wx, wy);
      const isNose = Math.abs(wx) < 1.65 && wy > -4.05 && wy < -1.4;
      const rad = (isNose ? 1.15 + Math.random() * 1.35 : 0.85 + Math.random() * 1.05) * sc;
      pctx.fillStyle = isNose ? 'rgba(96, 62, 48, 0.28)' : 'rgba(112, 74, 58, 0.19)';
      pctx.beginPath();
      pctx.arc(px, py, rad, 0, Math.PI * 2);
      pctx.fill();
    }

    // 4. Roughness map: oily T-zone sheen on nose tip, wings, bridge & forehead
    const oil = settings.oilSheen;
    const baseRough = Math.round(THREE.MathUtils.lerp(222, 92, oil));
    rctx.fillStyle = `rgb(${baseRough},${baseRough},${baseRough})`;
    rctx.fillRect(0, 0, s, s);

    const tZoneSpots = [
      [0, -3.4, 1.35],
      [-0.95, -3.55, 0.85],
      [0.95, -3.55, 0.85],
      [0, -2.2, 1.05],
      [0, -0.1, 2.1],
      [-2.15, -3.2, 1.1],
      [2.15, -3.2, 1.1],
      [0, -6.05, 1.05],
    ];
    for (const [tx, ty, tr] of tZoneSpots) {
      const { px, py } = this._toPx(tx, ty);
      const rad = (tr / FACE_SPAN_X) * s;
      const glossy = Math.max(36, Math.round(baseRough - 64 * oil));
      const g = rctx.createRadialGradient(px, py, 2 * sc, px, py, rad);
      g.addColorStop(0, `rgba(${glossy},${glossy},${glossy}, 0.72)`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      rctx.fillStyle = g;
      rctx.fillRect(px - rad, py - rad, rad * 2, rad * 2);
    }

    this._buildVellusHairs(settings.quality);
    this._compositeDiffuse();
    this.applyVisualSettings(settings);
    this.diffTex.needsUpdate = true;
    this.roughTex.needsUpdate = true;
  }

  addEmptyPore(worldX, worldY, radiusWorld = 0.085) {
    const { px, py } = this._toPx(worldX, worldY);
    const s = this.texSize;
    const rad = Math.max(2.2, (radiusWorld / FACE_SPAN_X) * s);
    const g = this.stateCtx.createRadialGradient(px, py, rad * 0.15, px, py, rad);
    g.addColorStop(0, 'rgba(42, 24, 18, 0.62)');
    g.addColorStop(0.55, 'rgba(72, 42, 34, 0.34)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    this.stateCtx.fillStyle = g;
    this.stateCtx.fillRect(px - rad, py - rad, rad * 2, rad * 2);
    this._dirtyDiff = true;
  }

  addPimpleHalo(worldX, worldY, radiusWorld = 0.34, strength = 0.55) {
    const redMult = this._settings ? 0.45 + this._settings.redness * 0.85 : 0.75;
    const { px, py } = this._toPx(worldX, worldY);
    const s = this.texSize;
    const rad = (radiusWorld / FACE_SPAN_X) * s;
    const g = this.stateCtx.createRadialGradient(px, py, rad * 0.1, px, py, rad);
    g.addColorStop(0, `rgba(216, 86, 82, ${Math.min(0.55, 0.44 * strength * redMult)})`);
    g.addColorStop(0.65, `rgba(208, 108, 98, ${Math.min(0.28, 0.2 * strength * redMult)})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    this.stateCtx.fillStyle = g;
    this.stateCtx.fillRect(px - rad, py - rad, rad * 2, rad * 2);
    this._dirtyDiff = true;
  }

  clearHaloAt(worldX, worldY, radiusWorld = 0.38) {
    const { px, py } = this._toPx(worldX, worldY);
    const s = this.texSize;
    const rad = (radiusWorld / FACE_SPAN_X) * s;
    this.stateCtx.save();
    this.stateCtx.globalCompositeOperation = 'destination-out';
    const g = this.stateCtx.createRadialGradient(px, py, 1, px, py, rad);
    g.addColorStop(0, 'rgba(0,0,0,0.65)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    this.stateCtx.fillStyle = g;
    this.stateCtx.fillRect(px - rad, py - rad, rad * 2, rad * 2);
    this.stateCtx.restore();
    this._dirtyDiff = true;
  }

  addRednessSpot(worldX, worldY, radiusWorld = 0.48, strength = 0.35) {
    const redMult = this._settings ? 0.35 + this._settings.redness * 0.95 : 0.7;
    const { px, py } = this._toPx(worldX, worldY);
    const s = this.texSize;
    const rad = (radiusWorld / FACE_SPAN_X) * s;
    const g = this.stateCtx.createRadialGradient(px, py, rad * 0.08, px, py, rad);
    g.addColorStop(0, `rgba(212, 98, 92, ${Math.min(0.45, 0.3 * strength * redMult)})`);
    g.addColorStop(0.65, `rgba(202, 112, 102, ${Math.min(0.22, 0.14 * strength * redMult)})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    this.stateCtx.fillStyle = g;
    this.stateCtx.fillRect(px - rad, py - rad, rad * 2, rad * 2);
    this._dirtyDiff = true;
  }

  cleanOilAt(worldX, worldY, radiusWorld = 0.8, amount = 0.32) {
    const { px, py } = this._toPx(worldX, worldY);
    const s = this.texSize;
    const rad = (radiusWorld / FACE_SPAN_X) * s;
    const g = this.roughCtx.createRadialGradient(px, py, 2, px, py, rad);
    g.addColorStop(0, `rgba(206, 206, 206, ${amount})`);
    g.addColorStop(1, 'rgba(206, 206, 206, 0)');
    this.roughCtx.fillStyle = g;
    this.roughCtx.fillRect(px - rad, py - rad, rad * 2, rad * 2);
    this._dirtyRough = true;
  }

  hydrateAt(worldX, worldY, radiusWorld = 1.05, amount = 0.34) {
    const { px, py } = this._toPx(worldX, worldY);
    const s = this.texSize;
    const rad = (radiusWorld / FACE_SPAN_X) * s;

    this.stateCtx.save();
    this.stateCtx.globalCompositeOperation = 'destination-out';
    const dg = this.stateCtx.createRadialGradient(px, py, 2, px, py, rad);
    dg.addColorStop(0, `rgba(0, 0, 0, ${Math.min(0.85, amount * 1.1)})`);
    dg.addColorStop(1, 'rgba(0, 0, 0, 0)');
    this.stateCtx.fillStyle = dg;
    this.stateCtx.fillRect(px - rad, py - rad, rad * 2, rad * 2);
    this.stateCtx.restore();

    const rg = this.roughCtx.createRadialGradient(px, py, 2, px, py, rad);
    rg.addColorStop(0, `rgba(92, 92, 92, ${amount * 0.72})`);
    rg.addColorStop(1, 'rgba(92, 92, 92, 0)');
    this.roughCtx.fillStyle = rg;
    this.roughCtx.fillRect(px - rad, py - rad, rad * 2, rad * 2);

    this._dirtyDiff = true;
    this._dirtyRough = true;
  }

  applyVisualSettings(settings) {
    this._settings = settings;
    this.material.clearcoat = 0.14 + settings.oilSheen * 0.46;
    this.material.clearcoatRoughness = Math.max(0.15, 0.52 - settings.oilSheen * 0.3);
  }

  flush(nowMs, force = false) {
    if (!force && nowMs - this._lastUpload < 45) return;
    if (this._dirtyDiff) {
      this._compositeDiffuse();
      this.diffTex.needsUpdate = true;
      this._dirtyDiff = false;
    }
    if (this._dirtyRough) {
      this.roughTex.needsUpdate = true;
      this._dirtyRough = false;
    }
    this._lastUpload = nowMs;
  }
}
