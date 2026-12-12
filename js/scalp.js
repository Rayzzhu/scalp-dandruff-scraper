import * as THREE from '../vendor/three.module.min.js';
import { MeshBVH } from './bvh.js';

export const SCALP_SPAN_X = 11.4;
export const SCALP_SPAN_Z = 12.6;
const SEGMENTS = 120;
const ROW = SEGMENTS + 1;
let crown = null;

// Both the playable surface and all tool/strand contact points use this grid.
// Project only upper triangles once, avoiding a full mesh raycast per sample.
function rasterizeCrown(geometry) {
  const pos = geometry.attributes.position;
  const idx = geometry.index?.array;
  const heights = new Float32Array(ROW * ROW).fill(-Infinity);
  const sx = SEGMENTS / SCALP_SPAN_X;
  const sz = SEGMENTS / SCALP_SPAN_Z;
  for (let i = 0; i < (idx?.length ?? pos.count); i += 3) {
    const a = idx ? idx[i] : i;
    const b = idx ? idx[i + 1] : i + 1;
    const c = idx ? idx[i + 2] : i + 2;
    const ay = pos.getY(a), by = pos.getY(b), cy = pos.getY(c);
    if (Math.max(ay, by, cy) < -2.9) continue;
    const ax = pos.getX(a) * sx + SEGMENTS / 2;
    const az = pos.getZ(a) * sz + SEGMENTS / 2;
    const bx = pos.getX(b) * sx + SEGMENTS / 2;
    const bz = pos.getZ(b) * sz + SEGMENTS / 2;
    const cx = pos.getX(c) * sx + SEGMENTS / 2;
    const cz = pos.getZ(c) * sz + SEGMENTS / 2;
    const det = (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
    if (det > -1e-6) continue;
    const maxX = Math.min(SEGMENTS, Math.floor(Math.max(ax, bx, cx)));
    const maxZ = Math.min(SEGMENTS, Math.floor(Math.max(az, bz, cz)));
    for (let z = Math.max(0, Math.ceil(Math.min(az, bz, cz))); z <= maxZ; z++) {
      for (let x = Math.max(0, Math.ceil(Math.min(ax, bx, cx))); x <= maxX; x++) {
        const u = ((x - ax) * (cz - az) - (z - az) * (cx - ax)) / det;
        const v = ((z - az) * (bx - ax) - (x - ax) * (bz - az)) / det;
        if (u < -1e-6 || v < -1e-6 || u + v > 1.000001) continue;
        const k = z * ROW + x;
        const y = ay + (by - ay) * u + (cy - ay) * v;
        const wx = (x - SEGMENTS / 2) / sx;
        const wz = (z - SEGMENTS / 2) / sz;
        // Leave a tiny gap over the actual scan to prevent depth flicker.
        const lift = 0.024 + 0.018 * THREE.MathUtils.smoothstep(Math.abs(wx - partCenterX(wz)), 0.22, 1.35);
        heights[k] = Math.max(heights[k], y + lift);
      }
    }
  }
  return heights;
}

export function crownWeight(x, z) {
  const r = Math.hypot(x / 5.34, (z + 0.12) / 6.12);
  const edge = 0.989 + 0.009 * Math.sin(7 * x + z) + 0.006 * Math.cos(11 * z - x);
  return 1 - THREE.MathUtils.smoothstep(r, edge - 0.114, edge);
}

export function partCenterX(z) {
  return (
    0.22 * Math.sin(z * 0.42 + 0.35) +
    0.09 * Math.cos(z * 0.95 - 0.15) +
    0.045 * Math.sin(z * 2.1) + 0.025 * Math.cos(z * 4.5)
  );
}

export function partHalfWidth(z) {
  return (
    0.44 + 0.085 * Math.sin(z * 0.72 + 0.45) +
    0.055 * Math.cos(z * 1.65) + 0.032 * Math.sin(z * 4.4)
  );
}

export function getScalpHeight(x, z) {
  if (crown) {
    const gx = THREE.MathUtils.clamp((x / SCALP_SPAN_X + 0.5) * SEGMENTS, 0, SEGMENTS);
    const gz = THREE.MathUtils.clamp((z / SCALP_SPAN_Z + 0.5) * SEGMENTS, 0, SEGMENTS);
    const ix = Math.min(SEGMENTS - 1, Math.floor(gx));
    const iz = Math.min(SEGMENTS - 1, Math.floor(gz));
    const u = gx - ix, v = gz - iz;
    const k = iz * ROW + ix;
    const a = crown[k], b = crown[k + 1], c = crown[k + ROW], d = crown[k + ROW + 1];
    // Same diagonal as PlaneGeometry so even lifted scales touch at the center.
    if (Number.isFinite(a + b + c + d)) {
      return u + v <= 1 ? a + u * (b - a) + v * (c - a)
        : d + (1 - u) * (c - d) + (1 - v) * (b - d);
    }
  }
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
  for (let i = 0; i < 1200; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = 0.7 + Math.random() * 1.35;
    const g = ctx.createRadialGradient(x, y, 0.15, x, y, r * 2.3);
    g.addColorStop(0, 'rgba(34, 34, 34, 0.48)');
    g.addColorStop(0.55, 'rgba(195, 195, 195, 0.22)');
    g.addColorStop(1, 'rgba(128, 128, 128, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r * 2.3, 0, Math.PI * 2);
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

// The upper scan is not a height field at the temples or nape. Paint and
// grow the shorter undercut on the original triangles, down to the ears.
function shortHairDensity(x, y, z) {
  const side = Math.abs(x);
  const rear = THREE.MathUtils.smoothstep(-z, 1.2, 5.8);
  const temple = THREE.MathUtils.smoothstep(z, 2.5, 5.5);
  const front = THREE.MathUtils.smoothstep(z, 4.3, 6.25);
  const peak = Math.exp(-((x / 1.5) ** 2));
  const edge = -4.95 - 3.75 * rear + 3.45 * temple
    - 0.42 * peak * front + 0.14 * Math.sin(x * 2.8 + z) + 0.10 * Math.cos(z * 4 - x);
  const fade = 3.45 + 1.6 * rear - 1.98 * temple;
  const ears = 1 - THREE.MathUtils.smoothstep(side, 5.55, 5.91);
  const part = THREE.MathUtils.smoothstep(Math.abs(x - partCenterX(z)), 0.10, 0.74);
  const opening = THREE.MathUtils.smoothstep(z, 5.03, 6.42);
  const seam = THREE.MathUtils.smoothstep(-z, 5.05, 6.48);
  const fill = part + (1 - part) * Math.max(seam, opening * 0.82);
  return ears * fill * THREE.MathUtils.smoothstep(y, edge, edge + fade);
}

function createShortHair(geometry) {
  const pos = geometry.attributes.position;
  const indices = geometry.index.array;
  const baseColors = new Float32Array(pos.count * 4);
  const baseIndices = [];
  const points = [], colors = [], normals = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const root = new THREE.Vector3(), normal = new THREE.Vector3();
  const flow = new THREE.Vector3(), across = new THREE.Vector3();
  const tri = new THREE.Triangle(a, b, c);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    if (y < -9 || y > 1.22) continue;
    const density = shortHairDensity(x, y, z);
    const shade = 1.3 - density * 0.48;
    baseColors.set([0.036 * shade, 0.022 * shade, 0.017 * shade, 0.985 * density], i * 4);
  }

  for (let i = 0; i < indices.length; i += 3) {
    const ia = indices[i], ib = indices[i + 1], ic = indices[i + 2];
    if (baseColors[4 * ia + 3] + baseColors[4 * ib + 3] + baseColors[4 * ic + 3] < 0.01) continue;
    baseIndices.push(ia, ib, ic);
    a.fromBufferAttribute(pos, ia);
    b.fromBufferAttribute(pos, ib);
    c.fromBufferAttribute(pos, ic);
    tri.getNormal(normal);
    const n = Math.floor(tri.getArea() * 109 + Math.random());
    for (let j = 0; j < n; j++) {
      let u = Math.random(), v = Math.random();
      if (u + v > 1) { u = 1 - u; v = 1 - v; }
      root.copy(a).multiplyScalar(1 - u - v).addScaledVector(b, u).addScaledVector(c, v);
      const { x, y, z } = root;
      if (y > -0.05 && crownWeight(x, z) > 0.96) continue;
      const density = shortHairDensity(x, y, z);
      if (Math.random() > Math.sqrt(density) || density < 0.006) continue;
      // The direction winds away from the part and down around each ear.
      const side = x < 0 ? -1 : 1;
      const front = THREE.MathUtils.smoothstep(z, 2.8, 6);
      flow.set(side * (0.13 + 0.94 * front) + Math.random() * 0.36 - 0.18,
        -1 + front * 0.78, -0.62 + Math.random() * 0.42);
      flow.projectOnPlane(normal).normalize();
      across.crossVectors(flow, normal).normalize();
      const len = (0.08 + 0.54 * density ** 1.7) * (0.58 + 0.71 * Math.random());
      const w = (0.006 + 0.010 * Math.random()) * (0.77 + density * 0.23);
      const shade = 0.48 + Math.random() * 0.94;
      for (let step = 0; step < 3; step++) {
        const offset = (step === 0 ? -w : step === 1 ? w : 0);
        // One tapered stroke. Both base vertices lie on the same triangle.
        const d = step === 2 ? len : 0;
        const h = 0.007 + 0.024 * d;
        points.push(x + flow.x * d + normal.x * h + across.x * offset,
          y + flow.y * d + normal.y * h + across.y * offset,
          z + flow.z * d + normal.z * h + across.z * offset);
        normals.push(normal.x, normal.y, normal.z);
        colors.push(0.042 * shade, 0.025 * shade, 0.019 * shade,
          (step === 2 ? 0.39 : 0.87) * Math.sqrt(density));
      }
    }
  }

  const bed = new THREE.BufferGeometry();
  bed.setAttribute('position', pos);
  bed.setAttribute('normal', geometry.attributes.normal);
  bed.setAttribute('color', new THREE.BufferAttribute(baseColors, 4));
  bed.setIndex(baseIndices);
  const stubble = new THREE.BufferGeometry();
  stubble.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  stubble.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  stubble.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
  const group = new THREE.Group();
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true, transparent: true, roughness: 0.67, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  });
  const undercoat = new THREE.Mesh(bed, material);
  undercoat.renderOrder = -4;
  const tips = new THREE.Mesh(stubble, material);
  tips.renderOrder = -3;
  group.add(undercoat, tips);
  return group;
}

function makeSurface() {
  const geo = new THREE.PlaneGeometry(SCALP_SPAN_X, SCALP_SPAN_Z, SEGMENTS, SEGMENTS);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 4).fill(1);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const y = crown ? crown[i] : getScalpHeight(x, z);
    pos.setY(i, Number.isFinite(y) ? y : 0);
    colors[4 * i + 3] = y > -2.85 ? crownWeight(x, z) : 0;
  }
  const indices = [];
  const src = geo.index.array;
  for (let i = 0; i < src.length; i += 3) {
    const a = src[i], b = src[i + 1], c = src[i + 2];
    if (colors[4 * a + 3] && colors[4 * b + 3] && colors[4 * c + 3]) indices.push(a, b, c);
  }
  geo.setIndex(indices);
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 4));
  geo.computeVertexNormals();
  return geo;
}

export class ScalpSystem {
  constructor() {
    this.group = new THREE.Group();

    this.texSize = 1;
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
    this.roughTex.generateMipmaps = false;
    this.roughTex.minFilter = THREE.LinearFilter;
    this.roughTex.anisotropy = 4;

    this.bumpTex = createMicroBumpTexture();

    this.material = new THREE.MeshPhysicalMaterial({
      map: this.diffTex,
      roughnessMap: this.roughTex,
      vertexColors: true,
      alphaTest: 0.015,
      transparent: true,
      bumpMap: this.bumpTex,
      bumpScale: 0.024,
      roughness: 1.0,
      metalness: 0.0,
      clearcoat: 0.28,
      clearcoatRoughness: 0.36,
      sheen: 0.16,
      sheenRoughness: 0.65,
    });

    this.mesh = new THREE.Mesh(makeSurface(), this.material);
    this.mesh.renderOrder = -2;
    this.mesh.raycast = function (raycaster, hits) {
      const first = hits.length;
      THREE.Mesh.prototype.raycast.call(this, raycaster, hits);
      for (let i = hits.length - 1; i >= first; i--) {
        const { x, z } = hits[i].point;
        if (crownWeight(x, z) < 0.12) hits.splice(i, 1);
      }
    };
    this.mesh.receiveShadow = true;
    this.mesh.name = 'scalp-mesh';
    this.group.add(this.mesh);

    this._preset = null;
    this._settings = null;
    this._dirtyDiff = false;
    this._dirtyRough = false;
    this._dirtyRect = null;
    this._lastUpload = 0;
    this.bvh = new MeshBVH(this.mesh.geometry);
  }

  raycastRay(ray) {
    return this.bvh ? this.bvh.raycast(ray, (x, _y, z) => crownWeight(x, z) >= 0.12) : null;
  }

  fitToHead(geometry) {
    crown = rasterizeCrown(geometry);
    this.mesh.geometry.dispose();
    this.mesh.geometry = makeSurface();
    this.bvh = new MeshBVH(this.mesh.geometry);
    this.group.add(createShortHair(geometry));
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
    this.baseCtx = this.baseCanvas.getContext('2d', { willReadFrequently: true });
    this.stateCtx = this.stateCanvas.getContext('2d');
    this.poreCtx = this.poreOverlayCanvas.getContext('2d');
    this.diffCtx = this.diffCanvas.getContext('2d');
    this.roughCtx = this.roughCanvas.getContext('2d');
  }

  _markDirtyRect(px, py, rad) {
    const s = this.texSize;
    const x0 = Math.max(0, Math.floor(px - rad - 2));
    const y0 = Math.max(0, Math.floor(py - rad - 2));
    const x1 = Math.min(s, Math.ceil(px + rad + 2));
    const y1 = Math.min(s, Math.ceil(py + rad + 2));
    if (x1 <= x0 || y1 <= y0) return;
    if (!this._dirtyRect) {
      this._dirtyRect = { x0, y0, x1, y1 };
    } else {
      if (x0 < this._dirtyRect.x0) this._dirtyRect.x0 = x0;
      if (y0 < this._dirtyRect.y0) this._dirtyRect.y0 = y0;
      if (x1 > this._dirtyRect.x1) this._dirtyRect.x1 = x1;
      if (y1 > this._dirtyRect.y1) this._dirtyRect.y1 = y1;
    }
  }

  _compositeDiffuse(full = false) {
    const s = this.texSize;
    if (full || !this._dirtyRect) {
      this.diffCtx.clearRect(0, 0, s, s);
      this.diffCtx.drawImage(this.baseCanvas, 0, 0);
      this.diffCtx.drawImage(this.stateCanvas, 0, 0);
      this.diffCtx.drawImage(this.poreOverlayCanvas, 0, 0);
      this._dirtyRect = null;
      return;
    }
    const { x0, y0, x1, y1 } = this._dirtyRect;
    const w = x1 - x0;
    const h = y1 - y0;
    if (w > 0 && h > 0) {
      this.diffCtx.clearRect(x0, y0, w, h);
      this.diffCtx.drawImage(this.baseCanvas, x0, y0, w, h, x0, y0, w, h);
      this.diffCtx.drawImage(this.stateCanvas, x0, y0, w, h, x0, y0, w, h);
      this.diffCtx.drawImage(this.poreOverlayCanvas, x0, y0, w, h, x0, y0, w, h);
    }
    this._dirtyRect = null;
  }

  reset(preset, settings) {
    this._preset = preset;
    this._settings = settings;
    const isMobile = typeof window !== 'undefined' && (window.innerWidth < 768 || (navigator.maxTouchPoints || 0) > 0);
    const targetSize = settings.quality === 'light' ? 768 : isMobile ? 1024 : 1536;
    if (this.texSize !== targetSize) {
      this.diffTex.dispose();
      this.roughTex.dispose();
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
    bctx.fillStyle = 'rgba(206, 152, 128, 0.24)';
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
        if (absDx > hw * 0.38) {
          const t = THREE.MathUtils.clamp((absDx - hw * 0.38) / (hw * 0.88), 0, 1);
          const smooth = t * t * (3 - 2 * t);
          const ao = 1.0 - smooth * 0.92;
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

    // A low-contrast underlayer breaks up gaps between the ribbons, even
    // when the device pixel ratio is reduced and a strand becomes subpixel.
    bctx.save();
    bctx.translate(s / 2, s / 2);
    bctx.scale(s / SCALP_SPAN_X, s / SCALP_SPAN_Z);
    for (let i = 0; i < 2800; i++) {
      const z = (Math.random() - 0.5) * 11.6;
      const side = i % 2 ? 1 : -1;
      const x = partCenterX(z) + side * partHalfWidth(z) * (0.56 + Math.random() * 0.72);
      bctx.strokeStyle = i % 3 ? 'rgba(23,14,11,0.34)' : 'rgba(101,68,50,0.22)';
      bctx.lineWidth = 0.009 + Math.random() * 0.021;
      bctx.beginPath();
      bctx.moveTo(x, z);
      bctx.quadraticCurveTo(x + side * 1.85, z + Math.sin(z * 1.24) * 0.24, x + side * 4.6, z * 0.70 - Math.random() * 0.9);
      bctx.stroke();
    }
    bctx.restore();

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

      if (distPart < hw * 0.92) {
        // Fine translucent scalp pores + subtle adjacent skin highlight
        const rad = (0.85 + Math.random() * 1.05) * poreScale;
        pctx.fillStyle = 'rgba(116, 74, 58, 0.26)';
        pctx.beginPath();
        pctx.arc(px, py, rad, 0, Math.PI * 2);
        pctx.fill();
        pctx.fillStyle = 'rgba(255, 236, 224, 0.14)';
        pctx.beginPath();
        pctx.arc(px + rad * 0.75, py - rad * 0.65, rad * 0.55, 0, Math.PI * 2);
        pctx.fill();
      } else {
        // Denser follicle openings with delicate emerging root ticks
        const rad = (1.45 + Math.random() * 1.45) * poreScale;
        pctx.fillStyle = 'rgba(42, 28, 22, 0.44)';
        pctx.beginPath();
        pctx.arc(px, py, rad, 0, Math.PI * 2);
        pctx.fill();
        if (distPart < hw * 1.35) {
          const sideSign = worldX >= partCenterX(worldZ) ? 1 : -1;
          pctx.strokeStyle = 'rgba(34, 21, 16, 0.36)';
          pctx.lineWidth = Math.max(0.7, 1.05 * poreScale);
          pctx.beginPath();
          pctx.moveTo(px, py);
          pctx.lineTo(px + sideSign * (2.6 + Math.random() * 3.2) * poreScale, py + (Math.random() - 0.5) * 2.2 * poreScale);
          pctx.stroke();
        }
      }
    }

    // 4. Roughness map: oily sebum sheen concentrated along parting & hair roots
    const oil = settings.oilSheen;
    const baseRough = Math.round(THREE.MathUtils.lerp(218, 99, oil));
    const oilBand = rctx.createLinearGradient(0, 0, s, 0);
    const center = `rgb(${baseRough},${baseRough},${baseRough})`;
    oilBand.addColorStop(0.32, '#c5c5c5');
    oilBand.addColorStop(0.44, center);
    oilBand.addColorStop(0.56, center);
    oilBand.addColorStop(0.68, '#c5c5c5');
    rctx.fillStyle = oilBand;
    rctx.fillRect(0, 0, s, s);

    for (let i = 0; i < 120; i++) {
      const wz = (Math.random() - 0.5) * 12.6;
      const wx = partCenterX(wz) + (Math.random() - 0.5) * 1.58;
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

    this._compositeDiffuse(true);
    this.applyVisualSettings(settings);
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
    this._markDirtyRect(px, py, rad);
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
    this._markDirtyRect(px, py, rad);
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
    this._markDirtyRect(px, py, rad);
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

    this._markDirtyRect(px, py, rad);
    this._dirtyDiff = true;
    this._dirtyRough = true;
  }

  applyVisualSettings(settings) {
    this._settings = settings;
    this.material.clearcoat = 0.045 + settings.oilSheen * 0.13;
    this.material.clearcoatRoughness = 0.56 - settings.oilSheen * 0.18;
  }

  flush(nowMs, force = false) {
    if (!force && nowMs - this._lastUpload < 100) return;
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
