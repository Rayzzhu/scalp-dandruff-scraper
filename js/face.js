import * as THREE from '../vendor/three.module.min.js';

const HEAD_SCALE = 3.55;
const HEAD_OFFSET_X = 0.24;
const HEAD_OFFSET_Y = -12.35;
const HEAD_OFFSET_Z = -0.10;

// Front-projection lookup grid bounds covering face front (forehead -> chin, cheek -> cheek)
const GRID_MIN_X = -5.4;
const GRID_MAX_X = 5.4;
const GRID_MIN_Y = -14.6;
const GRID_MAX_Y = 0.2;
const GRID_N = 96;

function parseGlbAccessor(json, bin, accIdx) {
  const acc = json.accessors[accIdx];
  const bv = json.bufferViews[acc.bufferView];
  const compSizes = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
  const typeCounts = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
  const compSize = compSizes[acc.componentType];
  const comps = typeCounts[acc.type];
  const stride = bv.byteStride || compSize * comps;
  const baseOffset = (bv.byteOffset || 0) + (acc.byteOffset || 0);
  const view = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);

  if (acc.componentType === 5123) {
    const out = new Uint16Array(acc.count * comps);
    for (let i = 0; i < acc.count; i++) {
      const o = baseOffset + i * stride;
      for (let c = 0; c < comps; c++) out[i * comps + c] = view.getUint16(o + c * 2, true);
    }
    return out;
  }
  if (acc.componentType === 5125) {
    const out = new Uint32Array(acc.count * comps);
    for (let i = 0; i < acc.count; i++) {
      const o = baseOffset + i * stride;
      for (let c = 0; c < comps; c++) out[i * comps + c] = view.getUint32(o + c * 4, true);
    }
    return out;
  }
  const out = new Float32Array(acc.count * comps);
  for (let i = 0; i < acc.count; i++) {
    const o = baseOffset + i * stride;
    for (let c = 0; c < comps; c++) out[i * comps + c] = view.getFloat32(o + c * 4, true);
  }
  return out;
}

async function loadGlbGeometry(url) {
  const buf = await fetch(url).then((r) => {
    if (!r.ok) throw new Error(`Failed loading ${url} (${r.status})`);
    return r.arrayBuffer();
  });
  const dv = new DataView(buf);
  const magic = dv.getUint32(0, true);
  if (magic !== 0x46546c67) throw new Error('Invalid GLB magic');

  const jsonLen = dv.getUint32(12, true);
  const jsonText = new TextDecoder().decode(new Uint8Array(buf, 20, jsonLen));
  const json = JSON.parse(jsonText);
  const binChunkStart = 20 + jsonLen;
  const binLen = dv.getUint32(binChunkStart, true);
  const bin = new Uint8Array(buf, binChunkStart + 8, binLen);

  const prim = json.meshes[0].primitives[0];
  const rawPos = parseGlbAccessor(json, bin, prim.attributes.POSITION);
  const rawUv = parseGlbAccessor(json, bin, prim.attributes.TEXCOORD_0);
  const indices = prim.indices !== undefined ? parseGlbAccessor(json, bin, prim.indices) : null;

  const pos = new Float32Array(rawPos.length);
  for (let i = 0; i < rawPos.length; i += 3) {
    pos[i] = rawPos[i] * HEAD_SCALE + HEAD_OFFSET_X;
    pos[i + 1] = rawPos[i + 1] * HEAD_SCALE + HEAD_OFFSET_Y;
    pos[i + 2] = rawPos[i + 2] * HEAD_SCALE + HEAD_OFFSET_Z;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(rawUv, 2));
  if (indices) {
    geo.setIndex(new THREE.BufferAttribute(indices, 1));
  }
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed loading image ${url}`));
    img.src = url;
  });
}

export class FaceSystem {
  constructor() {
    this.group = new THREE.Group();
    this.ready = false;
    this._loadPromise = null;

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

    this.normalTex = null;
    this.colImg = null;

    this.material = new THREE.MeshPhysicalMaterial({
      map: this.diffTex,
      roughnessMap: this.roughTex,
      normalScale: new THREE.Vector2(1.48, 1.48),
      envMapIntensity: 0.45,
      roughness: 1.0,
      metalness: 0.0,
      clearcoat: 0.22,
      clearcoatRoughness: 0.24,
      sheen: 0.14,
      sheenRoughness: 0.58,
      sheenColor: new THREE.Color(0xffdfca),
    });

    // Placeholder micro-sphere while GLB resolves (replaced cleanly once loaded)
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 8), this.material);
    this.mesh.name = 'face-mesh';
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = true;
    this.group.add(this.mesh);

    this._grid = null;
    this._ray = new THREE.Raycaster();
    this._rayOrigin = new THREE.Vector3();
    this._rayDir = new THREE.Vector3(0, 0, -1);

    this._preset = null;
    this._settings = null;
    this._dirtyDiff = false;
    this._dirtyRough = false;
    this._lastUpload = 0;
  }

  async load() {
    if (this._loadPromise) return this._loadPromise;
    this._loadPromise = (async () => {
      const [geo, colImg, normImg] = await Promise.all([
        loadGlbGeometry('./vendor/models/LeePerrySmith.glb'),
        loadImage('./vendor/models/Map-COL.jpg'),
        loadImage('./vendor/models/Infinite-Level_02_Tangent_SmoothUV.jpg'),
      ]);

      this.colImg = colImg;
      this.normalTex = new THREE.Texture(normImg);
      this.normalTex.anisotropy = 8;
      this.normalTex.needsUpdate = true;
      this.material.normalMap = this.normalTex;
      this.material.needsUpdate = true;

      if (this.mesh.geometry) this.mesh.geometry.dispose();
      this.mesh.geometry = geo;
      this.mesh.updateMatrixWorld(true);

      this._buildSurfaceGrid();
      this.ready = true;
    })();
    return this._loadPromise;
  }

  _buildSurfaceGrid() {
    const count = GRID_N * GRID_N;
    const grid = new Array(count);
    const prevSide = this.material.side;
    this.material.side = THREE.DoubleSide;

    for (let j = 0; j < GRID_N; j++) {
      const fy = j / (GRID_N - 1);
      const y = THREE.MathUtils.lerp(GRID_MIN_Y, GRID_MAX_Y, fy);
      for (let i = 0; i < GRID_N; i++) {
        const fx = i / (GRID_N - 1);
        const x = THREE.MathUtils.lerp(GRID_MIN_X, GRID_MAX_X, fx);
        const hit = this.sampleSurfacePoint(x, y);
        grid[j * GRID_N + i] = hit || null;
      }
    }
    this.material.side = prevSide;
    this._grid = grid;
  }

  sampleSurfacePoint(x, y) {
    if (!this.mesh || !this.mesh.geometry) return null;
    this._rayOrigin.set(x, y, 16);
    this._ray.set(this._rayOrigin, this._rayDir);
    const hits = this._ray.intersectObject(this.mesh, false);
    if (hits.length === 0) return null;
    const h = hits[0];
    const normal = h.face ? h.face.normal.clone() : new THREE.Vector3(0, 0, 1);
    normal.normalize();
    // Skip grazing undercuts/back-faces
    if (normal.z < 0.08) return null;
    return {
      point: h.point.clone(),
      normal,
      uv: h.uv ? h.uv.clone() : new THREE.Vector2(0.5, 0.5),
    };
  }

  getFaceSurface(x, y) {
    if (!this._grid) {
      return {
        x,
        y,
        z: 6.8,
        normal: new THREE.Vector3(0, 0, 1),
        uv: new THREE.Vector2(0.5, 0.5),
        valid: false,
      };
    }
    const u = THREE.MathUtils.clamp((x - GRID_MIN_X) / (GRID_MAX_X - GRID_MIN_X), 0, 1) * (GRID_N - 1);
    const v = THREE.MathUtils.clamp((y - GRID_MIN_Y) / (GRID_MAX_Y - GRID_MIN_Y), 0, 1) * (GRID_N - 1);
    const ix = Math.min(GRID_N - 2, Math.floor(u));
    const iy = Math.min(GRID_N - 2, Math.floor(v));
    const tx = u - ix;
    const ty = v - iy;

    const c00 = this._grid[iy * GRID_N + ix];
    const c10 = this._grid[iy * GRID_N + ix + 1];
    const c01 = this._grid[(iy + 1) * GRID_N + ix];
    const c11 = this._grid[(iy + 1) * GRID_N + ix + 1];
    const samples = [
      [c00, (1 - tx) * (1 - ty)],
      [c10, tx * (1 - ty)],
      [c01, (1 - tx) * ty],
      [c11, tx * ty],
    ].filter(([c]) => c !== null);

    if (samples.length === 0) {
      return {
        x,
        y,
        z: 5.5,
        normal: new THREE.Vector3(0, 0, 1),
        uv: new THREE.Vector2(0.5, 0.5),
        valid: false,
      };
    }

    let z = 0;
    let wSum = 0;
    const n = new THREE.Vector3();
    const uv = new THREE.Vector2();
    for (const [c, w] of samples) {
      const ww = Math.max(0.001, w);
      z += c.point.z * ww;
      n.addScaledVector(c.normal, ww);
      uv.addScaledVector(c.uv, ww);
      wSum += ww;
    }
    z /= wSum;
    n.normalize();
    uv.multiplyScalar(1 / wSum);
    return { x, y, z, normal: n, uv, valid: true };
  }

  projectToFace(x, y, offset = 0, out = new THREE.Vector3()) {
    const s = this.getFaceSurface(x, y);
    out.set(x, y, s.z).addScaledVector(s.normal, offset);
    return out;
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

  _uvToPx(u, v) {
    return {
      px: THREE.MathUtils.clamp(u, 0, 1) * this.texSize,
      py: (1 - THREE.MathUtils.clamp(v, 0, 1)) * this.texSize,
    };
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

    // 1. Real photogrammetry skin texture with rich hanakakusen warmth + subtle preset tint
    if (this.colImg) {
      bctx.save();
      bctx.filter = 'brightness(0.91) contrast(1.06) saturate(1.10)';
      bctx.drawImage(this.colImg, 0, 0, s, s);
      bctx.filter = 'none';
      bctx.globalCompositeOperation = 'soft-light';
      bctx.globalAlpha = 0.18;
      bctx.fillStyle = preset.skinTint;
      bctx.fillRect(0, 0, s, s);
      bctx.restore();
    } else {
      bctx.fillStyle = preset.skinTint;
      bctx.fillRect(0, 0, s, s);
    }

    // Dark natural hair roots STRICTLY on posterior/upper crown UVs (v >= 0.89 => py <= 0.11 * s)
    // Leaves forehead skin & natural wrinkle detail untouched down to the real hairline!
    const hairGrad = bctx.createLinearGradient(0, 0, 0, s * 0.125);
    hairGrad.addColorStop(0.0, 'rgba(18, 13, 10, 0.96)');
    hairGrad.addColorStop(0.55, 'rgba(22, 16, 12, 0.72)');
    hairGrad.addColorStop(1.0, 'rgba(28, 20, 16, 0.0)');
    bctx.fillStyle = hairGrad;
    bctx.fillRect(0, 0, s, s * 0.125);

    // Charcoal spa gown/shoulders at bottom UV margin (v < 0.10 => py > 0.90 * s)
    const gownGrad = bctx.createLinearGradient(0, s * 0.88, 0, s);
    gownGrad.addColorStop(0.0, 'rgba(26, 23, 21, 0.0)');
    gownGrad.addColorStop(0.35, 'rgba(26, 23, 21, 0.85)');
    gownGrad.addColorStop(1.0, 'rgba(20, 18, 16, 0.98)');
    bctx.fillStyle = gownGrad;
    bctx.fillRect(0, s * 0.88, s, s * 0.12);

    // 2. Clear dynamic pore/acne state layer
    sctx.clearRect(0, 0, s, s);

    // 3. Subtle crisp dermal micro-pores & fine nasal tip blush (UV centered ~ 0.5, 0.56..0.68)
    pctx.clearRect(0, 0, s, s);
    const sc = s / 1024;
    for (let i = 0; i < 2400; i++) {
      const u = 0.5 + (Math.random() - 0.5) * 0.20;
      const v = 0.55 + Math.random() * 0.16;
      const { px, py } = this._uvToPx(u, v);
      const rad = (0.52 + Math.random() * 0.72) * sc;
      pctx.fillStyle = 'rgba(58, 30, 20, 0.20)';
      pctx.beginPath();
      pctx.arc(px, py, rad, 0, Math.PI * 2);
      pctx.fill();
    }

    // 4. Roughness map: oily T-zone gloss over nose tip, bridge, forehead & cheeks; matte hair/shoulders
    const oil = settings.oilSheen;
    const baseRough = Math.round(THREE.MathUtils.lerp(220, 108, oil));
    rctx.fillStyle = `rgb(${baseRough},${baseRough},${baseRough})`;
    rctx.fillRect(0, 0, s, s);

    const tZoneUVs = [
      [0.50, 0.61, 0.065], // nose tip
      [0.50, 0.66, 0.055], // nose bridge
      [0.44, 0.60, 0.045], // left nostril wing
      [0.56, 0.60, 0.045], // right nostril wing
      [0.50, 0.77, 0.095], // forehead
      [0.41, 0.57, 0.055], // inner cheek L
      [0.59, 0.57, 0.055], // inner cheek R
    ];
    for (const [tu, tv, tr] of tZoneUVs) {
      const { px, py } = this._uvToPx(tu, tv);
      const rad = tr * s;
      const glossy = Math.max(42, Math.round(baseRough - 68 * oil));
      const g = rctx.createRadialGradient(px, py, 2 * sc, px, py, rad);
      g.addColorStop(0, `rgba(${glossy},${glossy},${glossy}, 0.78)`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      rctx.fillStyle = g;
      rctx.fillRect(px - rad, py - rad, rad * 2, rad * 2);
    }

    this._compositeDiffuse();
    this.applyVisualSettings(settings);
    this.diffTex.needsUpdate = true;
    this.roughTex.needsUpdate = true;
  }

  _resolveUV(uOrX, vOrY, isWorld = false) {
    if (!isWorld) return { u: uOrX, v: vOrY };
    const s = this.getFaceSurface(uOrX, vOrY);
    return { u: s.uv.x, v: s.uv.y };
  }

  addPoreRimUV(u, v, radiusPx = 1.6) {
    const { px, py } = this._uvToPx(u, v);
    const sc = this.texSize / 1024;
    const rad = Math.max(0.9, radiusPx * sc);
    const g = this.stateCtx.createRadialGradient(px, py, rad * 0.2, px, py, rad);
    g.addColorStop(0, 'rgba(42, 22, 14, 0.56)');
    g.addColorStop(0.7, 'rgba(64, 34, 22, 0.18)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    this.stateCtx.fillStyle = g;
    this.stateCtx.beginPath();
    this.stateCtx.arc(px, py, rad, 0, Math.PI * 2);
    this.stateCtx.fill();
    this._dirtyDiff = true;
  }

  addEmptyPoreUV(u, v, radiusPx = 2.2) {
    const { px, py } = this._uvToPx(u, v);
    const sc = this.texSize / 1024;
    const rad = Math.max(1.2, radiusPx * sc);
    const g = this.stateCtx.createRadialGradient(px, py, rad * 0.15, px, py, rad);
    g.addColorStop(0, 'rgba(22, 10, 6, 0.82)');
    g.addColorStop(0.58, 'rgba(58, 28, 18, 0.34)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    this.stateCtx.fillStyle = g;
    this.stateCtx.beginPath();
    this.stateCtx.arc(px, py, rad, 0, Math.PI * 2);
    this.stateCtx.fill();
    this._dirtyDiff = true;
  }

  addPimpleHaloUV(u, v, radiusUV = 0.016, strength = 0.55) {
    const redMult = this._settings ? 0.45 + this._settings.redness * 0.85 : 0.75;
    const { px, py } = this._uvToPx(u, v);
    const rad = radiusUV * this.texSize;
    const g = this.stateCtx.createRadialGradient(px, py, rad * 0.1, px, py, rad);
    g.addColorStop(0, `rgba(194, 78, 72, ${Math.min(0.46, 0.36 * strength * redMult)})`);
    g.addColorStop(0.62, `rgba(182, 92, 84, ${Math.min(0.24, 0.16 * strength * redMult)})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    this.stateCtx.fillStyle = g;
    this.stateCtx.fillRect(px - rad, py - rad, rad * 2, rad * 2);
    this._dirtyDiff = true;
  }

  clearHaloUV(u, v, radiusUV = 0.018) {
    const { px, py } = this._uvToPx(u, v);
    const rad = radiusUV * this.texSize;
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

  addRednessAtUV(u, v, radiusUV = 0.018, strength = 0.35) {
    const redMult = this._settings ? 0.35 + this._settings.redness * 0.95 : 0.7;
    const { px, py } = this._uvToPx(u, v);
    const rad = radiusUV * this.texSize;
    const g = this.stateCtx.createRadialGradient(px, py, rad * 0.08, px, py, rad);
    g.addColorStop(0, `rgba(202, 88, 82, ${Math.min(0.4, 0.28 * strength * redMult)})`);
    g.addColorStop(0.65, `rgba(190, 98, 88, ${Math.min(0.2, 0.12 * strength * redMult)})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    this.stateCtx.fillStyle = g;
    this.stateCtx.fillRect(px - rad, py - rad, rad * 2, rad * 2);
    this._dirtyDiff = true;
  }

  cleanOilAtUV(u, v, radiusUV = 0.045, amount = 0.34) {
    const { px, py } = this._uvToPx(u, v);
    const rad = radiusUV * this.texSize;
    const g = this.roughCtx.createRadialGradient(px, py, 2, px, py, rad);
    g.addColorStop(0, `rgba(208, 208, 208, ${amount})`);
    g.addColorStop(1, 'rgba(208, 208, 208, 0)');
    this.roughCtx.fillStyle = g;
    this.roughCtx.fillRect(px - rad, py - rad, rad * 2, rad * 2);
    this._dirtyRough = true;
  }

  hydrateAtUV(u, v, radiusUV = 0.06, amount = 0.36) {
    const { px, py } = this._uvToPx(u, v);
    const rad = radiusUV * this.texSize;

    this.stateCtx.save();
    this.stateCtx.globalCompositeOperation = 'destination-out';
    const dg = this.stateCtx.createRadialGradient(px, py, 2, px, py, rad);
    dg.addColorStop(0, `rgba(0, 0, 0, ${Math.min(0.85, amount * 1.1)})`);
    dg.addColorStop(1, 'rgba(0, 0, 0, 0)');
    this.stateCtx.fillStyle = dg;
    this.stateCtx.fillRect(px - rad, py - rad, rad * 2, rad * 2);
    this.stateCtx.restore();

    const rg = this.roughCtx.createRadialGradient(px, py, 2, px, py, rad);
    rg.addColorStop(0, `rgba(88, 88, 88, ${amount * 0.72})`);
    rg.addColorStop(1, 'rgba(88, 88, 88, 0)');
    this.roughCtx.fillStyle = rg;
    this.roughCtx.fillRect(px - rad, py - rad, rad * 2, rad * 2);

    this._dirtyDiff = true;
    this._dirtyRough = true;
  }

  cleanOilAt(worldX, worldY, radiusWorld = 0.8, amount = 0.32) {
    const { u, v } = this._resolveUV(worldX, worldY, true);
    this.cleanOilAtUV(u, v, radiusWorld * 0.055, amount);
  }

  hydrateAt(worldX, worldY, radiusWorld = 1.05, amount = 0.34) {
    const { u, v } = this._resolveUV(worldX, worldY, true);
    this.hydrateAtUV(u, v, radiusWorld * 0.058, amount);
  }

  applyVisualSettings(settings) {
    this._settings = settings;
    this.material.clearcoat = 0.10 + settings.oilSheen * 0.34;
    this.material.clearcoatRoughness = Math.max(0.16, 0.48 - settings.oilSheen * 0.26);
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
