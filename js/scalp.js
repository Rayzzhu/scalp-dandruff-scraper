import * as THREE from '../vendor/three.module.min.js';

export const SCALP_SPAN_X = 11.4;
export const SCALP_SPAN_Z = 12.6;

export function partCenterX(z) {
  return (
    0.24 * Math.sin(z * 0.38 + 0.35) +
    0.10 * Math.cos(z * 0.88 - 0.2) +
    0.04 * Math.sin(z * 1.9)
  );
}

export function partHalfWidth(z) {
  return (
    0.98 +
    0.12 * Math.sin(z * 0.62 + 0.5) +
    0.07 * Math.cos(z * 1.45)
  );
}

export function getScalpHeight(x, z) {
  const rx = 6.0;
  const rz = 7.0;
  const nx = x / rx;
  const nz = z / rz;
  const r2 = nx * nx + nz * nz;
  const dome = 5.2 * Math.sqrt(Math.max(0.06, 1.0 - Math.min(0.95, r2 * 0.90))) - 3.22;
  const dx = x - partCenterX(z);
  const groove = -0.075 * Math.exp(-(dx * dx) / 0.42);
  return dome + groove;
}

export function getScalpNormal(x, z, out = new THREE.Vector3()) {
  const e = 0.05;
  const hL = getScalpHeight(x - e, z);
  const hR = getScalpHeight(x + e, z);
  const hD = getScalpHeight(x, z - e);
  const hU = getScalpHeight(x, z + e);
  out.set(hL - hR, 2 * e, hD - hU).normalize();
  return out;
}

export function projectToScalp(x, z, offset = 0, out = new THREE.Vector3()) {
  const y = getScalpHeight(x, z);
  const n = getScalpNormal(x, z);
  out.set(x, y, z).addScaledVector(n, offset);
  return out;
}

export function worldToUV(x, z) {
  return {
    u: THREE.MathUtils.clamp((x + SCALP_SPAN_X * 0.5) / SCALP_SPAN_X, 0, 1),
    v: THREE.MathUtils.clamp((z + SCALP_SPAN_Z * 0.5) / SCALP_SPAN_Z, 0, 1),
  };
}

function createMicroBumpTexture() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = 122 + Math.floor((Math.random() - 0.5) * 38);
    d[i] = n;
    d[i + 1] = n;
    d[i + 2] = n;
    d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);

  // Fine dermal micro-pores & tension lines
  for (let i = 0; i < 650; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = 0.8 + Math.random() * 1.5;
    const g = ctx.createRadialGradient(x, y, 0.2, x, y, r * 2.2);
    g.addColorStop(0, 'rgba(42, 42, 42, 0.42)');
    g.addColorStop(0.6, 'rgba(185, 185, 185, 0.18)');
    g.addColorStop(1, 'rgba(128, 128, 128, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r * 2.2, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.strokeStyle = 'rgba(72, 72, 72, 0.2)';
  ctx.lineWidth = 0.9;
  for (let i = 0; i < 520; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const a = Math.random() * Math.PI;
    const len = 3 + Math.random() * 9;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(5, 5);
  return tex;
}

function createCrownAlphaTexture() {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, size, size);

  const g = ctx.createRadialGradient(size * 0.5, size * 0.5, size * 0.31, size * 0.5, size * 0.5, size * 0.49);
  g.addColorStop(0.0, '#fff');
  g.addColorStop(0.75, '#e8e8e8');
  g.addColorStop(1.0, '#000');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(c);
  return tex;
}

export class ScalpSystem {
  constructor() {
    this.group = new THREE.Group();

    const segX = 104;
    const segZ = 104;
    const geo = new THREE.PlaneGeometry(SCALP_SPAN_X, SCALP_SPAN_Z, segX, segZ);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      pos.setY(i, getScalpHeight(x, z));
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

    this.bumpTex = createMicroBumpTexture();
    this.alphaTex = createCrownAlphaTexture();

    this.material = new THREE.MeshPhysicalMaterial({
      map: this.diffTex,
      roughnessMap: this.roughTex,
      alphaMap: this.alphaTex,
      alphaTest: 0.04,
      transparent: true,
      bumpMap: this.bumpTex,
      bumpScale: 0.026,
      roughness: 1.0,
      metalness: 0.0,
      clearcoat: 0.28,
      clearcoatRoughness: 0.36,
      sheen: 0.16,
      sheenRoughness: 0.65,
    });

    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.receiveShadow = true;
    this.mesh.name = 'scalp-mesh';
    this.group.add(this.mesh);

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

  reset(preset, settings) {
    this._preset = preset;
    this._settings = settings;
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

    // 1. Base dermal tone + mottled capillary/warmth variation
    bctx.fillStyle = preset.skinTint;
    bctx.fillRect(0, 0, s, s);

    for (let i = 0; i < 220; i++) {
      const x = Math.random() * s;
      const y = Math.random() * s;
      const rad = (24 + Math.random() * 80) * (s / 1024);
      const g = bctx.createRadialGradient(x, y, 2, x, y, rad);
      const warm = Math.random() > 0.45;
      g.addColorStop(0, warm ? 'rgba(182, 122, 102, 0.085)' : 'rgba(255, 241, 230, 0.085)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      bctx.fillStyle = g;
      bctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }

    // Subtle organic parting-line valley shadow + dark hair-root ambient occlusion flanking the part
    const img = bctx.getImageData(0, 0, s, s);
    const data = img.data;
    for (let py = 0; py < s; py++) {
      const v = py / (s - 1);
      const worldZ = (v - 0.5) * SCALP_SPAN_Z;
      const cx = partCenterX(worldZ);
      const hw = partHalfWidth(worldZ);
      for (let px = 0; px < s; px++) {
        const u = px / (s - 1);
        const worldX = (u - 0.5) * SCALP_SPAN_X;
        const absDx = Math.abs(worldX - cx);
        const idx = (py * s + px) * 4;

        // Soft ambient darkening under hair roots flanking the parting corridor
        if (absDx > hw * 0.72) {
          const t = THREE.MathUtils.clamp((absDx - hw * 0.72) / (hw * 1.15), 0, 1);
          const smooth = t * t * (3 - 2 * t);
          const ao = 1.0 - smooth * 0.78;
          data[idx] = Math.round(data[idx] * ao + 28 * (1 - ao));
          data[idx + 1] = Math.round(data[idx + 1] * ao + 19 * (1 - ao));
          data[idx + 2] = Math.round(data[idx + 2] * ao + 15 * (1 - ao));
        } else {
          // Subtle warm dermal depth along center crease
          const centerShade = 1.0 - 0.055 * Math.exp(-(absDx * absDx) / 0.16);
          data[idx] = Math.round(data[idx] * centerShade);
          data[idx + 1] = Math.round(data[idx + 1] * centerShade * 0.99);
          data[idx + 2] = Math.round(data[idx + 2] * centerShade * 0.98);
        }
      }
    }
    bctx.putImageData(img, 0, 0);

    // 2. Clear dynamic state layer (redness + plaque shadows)
    sctx.clearRect(0, 0, s, s);

    // 3. Sharp persistent dermal pores & follicle openings
    pctx.clearRect(0, 0, s, s);
    const poreScale = s / 1024;
    for (let i = 0; i < 2400; i++) {
      const worldX = (Math.random() - 0.5) * SCALP_SPAN_X * 0.95;
      const worldZ = (Math.random() - 0.5) * SCALP_SPAN_Z * 0.95;
      const distPart = Math.abs(worldX - partCenterX(worldZ));
      const hw = partHalfWidth(worldZ);
      const { u, v } = worldToUV(worldX, worldZ);
      const px = u * s;
      const py = v * s;

      if (distPart < hw * 0.85) {
        // Fine translucent scalp pores in the exposed parting
        const rad = (0.9 + Math.random() * 1.1) * poreScale;
        pctx.fillStyle = 'rgba(118, 78, 62, 0.22)';
        pctx.beginPath();
        pctx.arc(px, py, rad, 0, Math.PI * 2);
        pctx.fill();
      } else {
        // Denser follicle openings with tiny root stubble dots
        const rad = (1.6 + Math.random() * 1.6) * poreScale;
        pctx.fillStyle = 'rgba(42, 28, 22, 0.45)';
        pctx.beginPath();
        pctx.arc(px, py, rad, 0, Math.PI * 2);
        pctx.fill();
      }
    }

    // 4. Roughness map: oily sebum sheen concentrated along parting & hair roots
    const oil = settings.oilSheen;
    const baseRough = Math.round(THREE.MathUtils.lerp(222, 74, oil));
    rctx.fillStyle = `rgb(${baseRough},${baseRough},${baseRough})`;
    rctx.fillRect(0, 0, s, s);

    for (let i = 0; i < 120; i++) {
      const wz = (Math.random() - 0.5) * 12.6;
      const wx = partCenterX(wz) + (Math.random() - 0.5) * 3.2;
      const { u, v } = worldToUV(wx, wz);
      const px = u * s;
      const py = v * s;
      const rad = (18 + Math.random() * 44) * poreScale;
      const g = rctx.createRadialGradient(px, py, 2, px, py, rad);
      const glossy = Math.max(32, Math.round(baseRough - 58 * oil));
      g.addColorStop(0, `rgba(${glossy},${glossy},${glossy}, 0.6)`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      rctx.fillStyle = g;
      rctx.fillRect(px - rad, py - rad, rad * 2, rad * 2);
    }

    this._compositeDiffuse();
    this.material.clearcoat = 0.14 + oil * 0.46;
    this.material.clearcoatRoughness = Math.max(0.16, 0.52 - oil * 0.28);
    this.diffTex.needsUpdate = true;
    this.roughTex.needsUpdate = true;
  }

  addPlaqueShadow(worldX, worldZ, radiusWorld = 0.35) {
    const { u, v } = worldToUV(worldX, worldZ);
    const s = this.texSize;
    const px = u * s;
    const py = v * s;
    const rad = (radiusWorld / SCALP_SPAN_X) * s;
    const g = this.stateCtx.createRadialGradient(px, py, rad * 0.1, px, py, rad);
    g.addColorStop(0, 'rgba(72, 46, 34, 0.22)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    this.stateCtx.fillStyle = g;
    this.stateCtx.fillRect(px - rad, py - rad, rad * 2, rad * 2);
    this._dirtyDiff = true;
  }

  clearPlaqueShadow(worldX, worldZ, radiusWorld = 0.42) {
    const { u, v } = worldToUV(worldX, worldZ);
    const s = this.texSize;
    const px = u * s;
    const py = v * s;
    const rad = (radiusWorld / SCALP_SPAN_X) * s;
    this.stateCtx.save();
    this.stateCtx.globalCompositeOperation = 'destination-out';
    const g = this.stateCtx.createRadialGradient(px, py, 1, px, py, rad);
    g.addColorStop(0, 'rgba(0,0,0,0.9)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    this.stateCtx.fillStyle = g;
    this.stateCtx.fillRect(px - rad, py - rad, rad * 2, rad * 2);
    this.stateCtx.restore();
    this._dirtyDiff = true;
  }

  addRednessSpot(worldX, worldZ, radiusWorld = 0.55, strength = 0.4) {
    const redMult = this._settings ? 0.35 + this._settings.redness * 0.95 : 0.7;
    const { u, v } = worldToUV(worldX, worldZ);
    const s = this.texSize;
    const px = u * s;
    const py = v * s;
    const rad = (radiusWorld / SCALP_SPAN_X) * s;
    const ctx = this.stateCtx;
    const g = ctx.createRadialGradient(px, py, rad * 0.08, px, py, rad);
    g.addColorStop(0, `rgba(212, 98, 92, ${Math.min(0.45, 0.32 * strength * redMult)})`);
    g.addColorStop(0.65, `rgba(202, 112, 102, ${Math.min(0.24, 0.14 * strength * redMult)})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(px - rad, py - rad, rad * 2, rad * 2);
    this._dirtyDiff = true;
  }

  cleanOilAt(worldX, worldZ, radiusWorld = 0.85, amount = 0.35) {
    const { u, v } = worldToUV(worldX, worldZ);
    const s = this.texSize;
    const px = u * s;
    const py = v * s;
    const rad = (radiusWorld / SCALP_SPAN_X) * s;
    const g = this.roughCtx.createRadialGradient(px, py, 2, px, py, rad);
    g.addColorStop(0, `rgba(206, 206, 206, ${amount})`);
    g.addColorStop(1, 'rgba(206, 206, 206, 0)');
    this.roughCtx.fillStyle = g;
    this.roughCtx.fillRect(px - rad, py - rad, rad * 2, rad * 2);
    this._dirtyRough = true;
  }

  hydrateAt(worldX, worldZ, radiusWorld = 1.1, amount = 0.32) {
    const { u, v } = worldToUV(worldX, worldZ);
    const s = this.texSize;
    const px = u * s;
    const py = v * s;
    const rad = (radiusWorld / SCALP_SPAN_X) * s;

    // Fade redness cleanly on stateCanvas WITHOUT blurring pores or skin base!
    this.stateCtx.save();
    this.stateCtx.globalCompositeOperation = 'destination-out';
    const dg = this.stateCtx.createRadialGradient(px, py, 2, px, py, rad);
    dg.addColorStop(0, `rgba(0, 0, 0, ${Math.min(0.85, amount * 1.15)})`);
    dg.addColorStop(1, 'rgba(0, 0, 0, 0)');
    this.stateCtx.fillStyle = dg;
    this.stateCtx.fillRect(px - rad, py - rad, rad * 2, rad * 2);
    this.stateCtx.restore();

    // Healthy hydrated satin-dewy glow in roughness
    const rg = this.roughCtx.createRadialGradient(px, py, 2, px, py, rad);
    rg.addColorStop(0, `rgba(98, 98, 98, ${amount * 0.72})`);
    rg.addColorStop(1, 'rgba(98, 98, 98, 0)');
    this.roughCtx.fillStyle = rg;
    this.roughCtx.fillRect(px - rad, py - rad, rad * 2, rad * 2);

    this._dirtyDiff = true;
    this._dirtyRough = true;
  }

  applyVisualSettings(settings) {
    this._settings = settings;
    this.material.clearcoat = 0.12 + settings.oilSheen * 0.48;
    this.material.clearcoatRoughness = Math.max(0.15, 0.54 - settings.oilSheen * 0.32);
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
