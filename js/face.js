import * as THREE from '../vendor/three.module.min.js';
import { MeshBVH, createRayHit } from './bvh.js';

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
  // The scan already contains continuous normals across UV seams.
  const normals = parseGlbAccessor(json, bin, prim.attributes.NORMAL);
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  shadeCreases(geo);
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

// Estimate local occlusion from the one-ring curvature, once per scan.
// Concave folds retain a little warm bounce, even in the key light's shadow.
function shadeCreases(geo) {
  const { position, normal } = geo.attributes;
  const idx = geo.index.array;
  const curvature = new Float32Array(position.count);
  const weights = new Float32Array(position.count);
  const a = new THREE.Vector3(), n = new THREE.Vector3(), d = new THREE.Vector3();
  for (let k = 0; k < idx.length; k += 3) {
    for (let j = 0; j < 3; j++) {
      const i = idx[k + j];
      a.fromBufferAttribute(position, i);
      n.fromBufferAttribute(normal, i);
      d.fromBufferAttribute(position, idx[k + (j + 1) % 3]).sub(a);
      curvature[i] += n.dot(d.normalize());
      weights[i]++;
    }
  }
  const colors = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i++) {
    const fold = THREE.MathUtils.smoothstep(curvature[i] / (weights[i] || 1), 0.012, 0.26);
    const underNose = Math.exp(-((position.getX(i) / 1.1) ** 2 + ((position.getY(i) + 9.04) / 0.42) ** 2));
    // The alar cavities in this scan are shallow. Restrict the additional
    // occlusion to their inner walls, behind the projecting rim.
    const x = Math.abs(position.getX(i) + 0.06);
    const y = position.getY(i), z = position.getZ(i);
    const wall = 1 - THREE.MathUtils.smoothstep(z, 7.91, 8.20);
    const nasal = Math.exp(-(((x - 0.55) / 0.37) ** 2 + ((y + 8.86) / 0.25) ** 2));
    const cavity = wall * THREE.MathUtils.smoothstep(z, 7.32, 7.69) * THREE.MathUtils.smoothstep(nasal, 0.075, 0.72);
    const occlusion = Math.min(0.74, 0.44 * fold + 0.4 * underNose * Math.max(0, -normal.getY(i)));
    const shade = (1 - occlusion) * (1 - cavity * 0.97);
    colors.set([shade * (1 + 0.16 * occlusion), shade, shade], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
}

// A tile of shallow, irregular pits. RG stores tangent slopes, B diffuse
// variation and A roughness. Mips filter the detail as the head turns.
function skinDetail() {
  const size = 256, mask = size - 1;
  const height = new Float32Array(size * size);
  const data = new Uint8Array(size * size * 4);
  const at = (x, y) => (y & mask) * size + (x & mask);
  for (let i = 0; i < height.length; i++) height[i] = (Math.random() - 0.5) * 0.3;
  for (let i = 0; i < 970; i++) {
    const x = Math.random() * size, y = Math.random() * size;
    const r = 0.65 + Math.random() * 1.35;
    for (let j = -4; j <= 4; j++) for (let k = -4; k <= 4; k++) {
      const dx = Math.floor(x) + j, dy = Math.floor(y) + k;
      const t = ((dx - x) ** 2 + (dy - y) ** 2 * 0.75) / (r * r);
      height[at(dx, dy)] += 0.25 * Math.exp(-t * 0.3) - 1.1 * Math.exp(-t);
    }
  }
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = at(x, y);
    data[4 * i] = 128 + THREE.MathUtils.clamp((height[at(x - 1, y)] - height[at(x + 1, y)]) * 88, -127, 127);
    data[4 * i + 1] = 128 + THREE.MathUtils.clamp((height[at(x, y - 1)] - height[at(x, y + 1)]) * 88, -127, 127);
    data[4 * i + 2] = THREE.MathUtils.clamp(134 + 107 * height[i], 0, 255);
    data[4 * i + 3] = Math.random() * 255;
  }
  const tex = new THREE.DataTexture(data, size, size);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function addSkinLighting(material, pressUniforms) {
  const detail = skinDetail();
  material.addEventListener('dispose', () => detail.dispose());
  material.onBeforeCompile = (shader) => {
    shader.uniforms.skinDetail = { value: detail };
    shader.uniforms.pressPoint = pressUniforms.pressPoint;
    shader.uniforms.pressNormal = pressUniforms.pressNormal;
    shader.uniforms.pressRadius = pressUniforms.pressRadius;
    shader.uniforms.pressDepth = pressUniforms.pressDepth;
    // Wrap diffuse only. Keep the specular lobe tied to the true surface normal.
    const lighting = THREE.ShaderChunk.lights_physical_pars_fragment.replace(
      'reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );',
      `vec3 wrap = vec3(0.28, 0.15, 0.10);
       vec3 scattered = saturate((dot(geometryNormal, directLight.direction) + wrap) / (1.0 + wrap));
       reflectedLight.directDiffuse += mix(irradiance, directLight.color * scattered, 0.52) * BRDF_Lambert(material.diffuseColor);`
    );
    shader.vertexShader = `uniform vec3 pressPoint;
uniform vec3 pressNormal;
uniform float pressRadius;
uniform float pressDepth;
varying float vPressIndent;
varying float vPressRing;
` + shader.vertexShader.replace('#include <begin_vertex>', `
        #include <begin_vertex>
        vPressIndent = 0.0;
        vPressRing = 0.0;
        if (pressDepth > 0.0) {
          float rn = length(transformed - pressPoint) / max(0.05, pressRadius);
          float indent = exp(-rn * rn * 1.85);
          float ridge = exp(-3.2 * (rn - 1.15) * (rn - 1.15)) * 0.24;
          float ringEdge = exp(-5.0 * (rn - 0.82) * (rn - 0.82));
          transformed += pressNormal * (pressDepth * (ridge - indent));
          float pFactor = clamp(pressDepth / 0.085, 0.0, 1.0);
          vPressIndent = indent * pFactor;
          vPressRing = ringEdge * pFactor;
        }`);
    shader.fragmentShader = `uniform sampler2D skinDetail;
varying float vPressIndent;
varying float vPressRing;
` + shader.fragmentShader
      .replace('#include <lights_physical_pars_fragment>', lighting)
      .replace('#include <normal_fragment_maps>', `
        vec4 detail = texture2D(skinDetail, vNormalMapUv * 21.0);
        vec3 scan = texture2D(normalMap, vNormalMapUv).xyz * 2.0 - 1.0;
        scan.xy = scan.xy * normalScale + (detail.rg - 0.5) * 0.34;
        normal = normalize(tbn * scan);
        diffuseColor.rgb *= 0.84 + detail.b * 0.31;
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.07, 1.03, 1.02), vPressRing * 0.42);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.04, 0.94, 0.92), vPressIndent * 0.24);
        roughnessFactor = clamp(roughnessFactor + (detail.a - 0.5) * 0.13, 0.29, 0.93);`)
      .replace('#include <aomap_fragment>', `
        #include <aomap_fragment>
        float cavity = smoothstep(0.0, 0.62, vColor.g);
        reflectedLight.directSpecular *= cavity;
        reflectedLight.indirectSpecular *= cavity;`);
  };
  material.customProgramCacheKey = () => 'skin-wrap-press-r170';
}

// The full-size canvas remains authoritative for export and WebGL context recovery.
// Dynamic paint needs only linear filtering. Static scan normals, microdetail and
// scalp bump retain trilinear mipmaps for minified and oblique views.
export class SkinTexture extends THREE.CanvasTexture {
  constructor(canvas, renderer, base = null, state = null) {
    super(canvas);
    this.generateMipmaps = false;
    this.minFilter = THREE.LinearFilter;
    this.colorSpace = base ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    this._renderer = renderer;
    this._base = base;
    this._state = state;
    this._ctx = base ? canvas.getContext('2d') : null;
    this._dest = new THREE.Vector2();
    this._stage = null;
    this.pending = false;
    this._uploaded = -1;
    this.onUpdate = () => { this._uploaded = this.version; };
  }

  mark(px, py, radius) {
    const s = this.image.width;
    const left = Math.max(0, Math.floor(px - radius - 2));
    const top = Math.max(0, Math.floor(py - radius - 2));
    const right = Math.min(s, Math.ceil(px + radius + 2));
    const bottom = Math.min(s, Math.ceil(py + radius + 2));
    if (left >= right || top >= bottom) return;
    this.x0 = this.pending ? Math.min(left, this.x0) : left;
    this.y0 = this.pending ? Math.min(top, this.y0) : top;
    this.x1 = this.pending ? Math.max(right, this.x1) : right;
    this.y1 = this.pending ? Math.max(bottom, this.y1) : bottom;
    this.pending = true;
  }

  reset() {
    this.pending = false;
    const size = this.image.width;
    this.mark(0, 0, size);
    this.flush();
  }

  flush() {
    if (!this.pending) return;
    this.pending = false;
    const { x0, y0, x1, y1 } = this;
    const w = x1 - x0, h = y1 - y0;
    if (this._ctx) {
      this._ctx.drawImage(this._base, x0, y0, w, h, x0, y0, w, h);
      this._ctx.drawImage(this._state, x0, y0, w, h, x0, y0, w, h);
    }
    const size = this.image.width;
    const renderer = this._renderer;
    if (this._uploaded !== this.version || !renderer?.copyTextureToTexture ||
        w * h >= size * size * 0.40 || renderer.getContext().isContextLost()) {
      this.needsUpdate = true;
      return;
    }
    // Stage an opaque crop through Three's public API. Flip the destination
    // once, without combining source-row offsets with UNPACK_FLIP_Y_WEBGL.
    if (!this._stage) this._stage = new THREE.Texture(document.createElement('canvas'));
    const patch = this._stage.image;
    const pw = Math.min(size, Math.ceil(w / 32) * 32);
    const ph = Math.min(size, Math.ceil(h / 32) * 32);
    if (patch.width !== pw) patch.width = pw;
    if (patch.height !== ph) patch.height = ph;
    const x = Math.min(x0, size - pw), y = Math.min(y0, size - ph);
    patch.getContext('2d').drawImage(this.image, x, y, pw, ph, 0, 0, pw, ph);
    this._dest.set(x, size - y - ph);
    renderer.copyTextureToTexture(this._stage, this, null, this._dest);
  }

  dispose() {
    super.dispose();
    this._stage?.dispose();
    this._stage = null;
    this._uploaded = -1;
  }
}

export class FaceSystem {
  constructor(renderer = null) {
    this.group = new THREE.Group();
    this.ready = false;
    this._loadPromise = null;

    this.texSize = 1;
    this.baseCanvas = document.createElement('canvas');
    this.stateCanvas = document.createElement('canvas');
    this.diffCanvas = document.createElement('canvas');
    this.roughCanvas = document.createElement('canvas');
    this._setCanvasSizes(this.texSize);

    this.diffTex = new SkinTexture(this.diffCanvas, renderer, this.baseCanvas, this.stateCanvas);
    this.roughTex = new SkinTexture(this.roughCanvas, renderer);

    this.normalTex = null;
    this.colImg = null;

    this.pressUniforms = {
      pressPoint: { value: new THREE.Vector3(0, -8.3, 8.8) },
      pressNormal: { value: new THREE.Vector3(0, 0, 1) },
      pressRadius: { value: 0.32 },
      pressDepth: { value: 0.0 },
    };
    this._pressTargetPoint = new THREE.Vector3(0, -8.3, 8.8);
    this._pressTargetNormal = new THREE.Vector3(0, 0, 1);
    this._pressTargetRadius = 0.32;
    this._pressTargetDepth = 0;
    this._pressActive = false;

    this.material = new THREE.MeshPhysicalMaterial({
      map: this.diffTex,
      roughnessMap: this.roughTex,
      vertexColors: true,
      normalScale: new THREE.Vector2(0.88, 0.88),
      envMapIntensity: 0.31,
      roughness: 1,
      metalness: 0,
      specularIntensity: 0.62,
    });
    addSkinLighting(this.material, this.pressUniforms);

    // Placeholder micro-sphere while GLB resolves (replaced cleanly once loaded)
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 8), this.material);
    this.mesh.visible = false;
    this.mesh.name = 'face-mesh';
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = true;
    this.group.add(this.mesh);

    this._grid = null;
    this._paintHit = createRayHit();
    this._preset = null;
    this._settings = null;
    this._lastUpload = 0;
    this.bvh = null;
    this._softCanvas = document.createElement('canvas');
    this._patchCanvas = document.createElement('canvas');
  }

  setPress(worldPos, normal, active, depth = 0.085, radius = 0.30) {
    if (active && worldPos) {
      if (!this._pressActive && this.pressUniforms.pressDepth.value < 0.001) {
        this.pressUniforms.pressPoint.value.copy(worldPos);
        if (normal) this.pressUniforms.pressNormal.value.copy(normal);
      }
      this._pressTargetPoint.copy(worldPos);
      if (normal) this._pressTargetNormal.copy(normal);
      this._pressTargetRadius = radius;
      this._pressTargetDepth = depth;
      this._pressActive = true;
    } else {
      this._pressTargetDepth = 0;
      this._pressActive = false;
    }
  }

  update(dt) {
    const curDepth = this.pressUniforms.pressDepth.value;
    if (!this._pressActive && curDepth < 0.0005 && this._pressTargetDepth === 0) return;
    const spring = 1 - Math.exp(-dt * 24);
    this.pressUniforms.pressPoint.value.lerp(this._pressTargetPoint, spring);
    this.pressUniforms.pressNormal.value.lerp(this._pressTargetNormal, spring).normalize();
    this.pressUniforms.pressRadius.value = THREE.MathUtils.lerp(this.pressUniforms.pressRadius.value, this._pressTargetRadius, spring);
    const nextDepth = THREE.MathUtils.lerp(curDepth, this._pressTargetDepth, spring);
    this.pressUniforms.pressDepth.value = nextDepth < 0.0005 && !this._pressActive ? 0 : nextDepth;
  }

  async load(onProgress = null) {
    if (this._loadPromise) return this._loadPromise;
    this._loadPromise = (async () => {
      onProgress?.(0.15);
      const [geo, colImg, normImg] = await Promise.all([
        loadGlbGeometry('./vendor/models/LeePerrySmith.glb'),
        loadImage('./vendor/models/Map-COL.jpg'),
        loadImage('./vendor/models/Infinite-Level_02_Tangent_SmoothUV.jpg'),
      ]);
      onProgress?.(0.55);

      this.colImg = colImg;
      this.normalTex = new THREE.Texture(normImg);
      this.normalTex.anisotropy = 8;
      this.normalTex.needsUpdate = true;
      this.material.normalMap = this.normalTex;
      this.material.needsUpdate = true;

      if (this.mesh.geometry) this.mesh.geometry.dispose();
      this.mesh.geometry = geo;
      this.bvh = new MeshBVH(geo);
      this.mesh.visible = true;
      this.mesh.updateMatrixWorld(true);

      this._buildSurfaceGrid();
      onProgress?.(0.85);
      this._addLashes();
      this.ready = true;
      onProgress?.(1.0);
    })();
    return this._loadPromise;
  }

  raycastRay(ray, out = null) {
    return this.bvh ? this.bvh.raycast(ray, null, out) : null;
  }

  // Bin front-facing triangles by projected XY bounds. Each lookup only
  // tests the triangles crossing one cell, without quantizing positions.
  _cellX(x) {
    return THREE.MathUtils.clamp(Math.floor((x - GRID_MIN_X) * GRID_N / (GRID_MAX_X - GRID_MIN_X)), 0, GRID_N - 1);
  }

  _cellY(y) {
    return THREE.MathUtils.clamp(Math.floor((y - GRID_MIN_Y) * GRID_N / (GRID_MAX_Y - GRID_MIN_Y)), 0, GRID_N - 1);
  }

  _buildSurfaceGrid() {
    const geo = this.mesh.geometry;
    const idx = geo.index.array;
    const p = geo.attributes.position;
    const grid = Array.from({ length: GRID_N * GRID_N }, () => []);
    for (let i = 0; i < idx.length; i += 3) {
      const a = idx[i], b = idx[i + 1], c = idx[i + 2];
      const ax = p.getX(a), ay = p.getY(a);
      const bx = p.getX(b), by = p.getY(b);
      const cx = p.getX(c), cy = p.getY(c);
      const det = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
      if (det <= 1e-9 || Math.max(p.getZ(a), p.getZ(b), p.getZ(c)) < 0) continue;
      const left = Math.min(ax, bx, cx), right = Math.max(ax, bx, cx);
      const top = Math.max(ay, by, cy), bottom = Math.min(ay, by, cy);
      if (right < GRID_MIN_X || left > GRID_MAX_X || top < GRID_MIN_Y || bottom > GRID_MAX_Y) continue;
      const tri = { a, b, c, ax, ay, bx: (bx-ax)/det, by: (by-ay)/det, cx: (cx-ax)/det, cy: (cy-ay)/det };
      const x1 = this._cellX(right), y1 = this._cellY(top);
      for (let y = this._cellY(bottom); y <= y1; y++) {
        for (let x = this._cellX(left); x <= x1; x++) grid[y * GRID_N + x].push(tri);
      }
    }
    this._grid = grid;
  }

  sampleSurfacePoint(x, y, out = null) {
    if (!this._grid || x < GRID_MIN_X || x > GRID_MAX_X || y < GRID_MIN_Y || y > GRID_MAX_Y) return null;
    const cell = this._grid[this._cellY(y) * GRID_N + this._cellX(x)];
    const { position, normal, uv } = this.mesh.geometry.attributes;
    let z = -Infinity, tri, u, v;
    for (const t of cell) {
      const dx = x - t.ax, dy = y - t.ay;
      const s = dx * t.cy - dy * t.cx, r = dy * t.bx - dx * t.by;
      if (s < -1e-6 || r < -1e-6 || s + r > 1.000001) continue;
      const depth = (1 - s - r) * position.getZ(t.a) + s * position.getZ(t.b) + r * position.getZ(t.c);
      if (depth > z) { z = depth; tri = t; u = s; v = r; }
    }
    if (!tri) return null;
    const { a, b, c } = tri;
    const hit = out || createRayHit();
    const w = 1 - u - v;
    hit.point.set(x, y, z);
    hit.normal.set(
      w * normal.getX(a) + u * normal.getX(b) + v * normal.getX(c),
      w * normal.getY(a) + u * normal.getY(b) + v * normal.getY(c),
      w * normal.getZ(a) + u * normal.getZ(b) + v * normal.getZ(c),
    ).normalize();
    hit.uv.set(
      w * uv.getX(a) + u * uv.getX(b) + v * uv.getX(c),
      w * uv.getY(a) + u * uv.getY(b) + v * uv.getY(c),
    );
    return hit;
  }

  getFaceSurface(x, y) {
    const hit = this.sampleSurfacePoint(x, y);
    if (hit) return { x, y, z: hit.point.z, normal: hit.normal, uv: hit.uv, valid: true };
    return { x, y, z: 6.8, normal: new THREE.Vector3(0, 0, 1), uv: new THREE.Vector2(0.5, 0.5), valid: false };
  }

  projectToFace(x, y, offset = 0, out = new THREE.Vector3()) {
    const s = this.getFaceSurface(x, y);
    out.set(x, y, s.z).addScaledVector(s.normal, offset);
    return out;
  }

  _addLashes() {
    // Follow the actual fold in the scanned closed lids. One tapered ribbon
    // per lash, batched for both eyes, including the sparse inner corners.
    const positions = [], colors = [], indices = [];
    const upperHit = createRayHit(), lowerHit = createRayHit(), base = new THREE.Vector3();
    for (const side of [-1, 1]) {
      const start = side < 0 ? 1.32 : 1.13;
      for (let i = 0; i < 98; i++) {
        const u = (i + Math.random() * 0.8) / 98;
        const x = side * (start + u * 1.86);
        let slope = -Infinity;
        for (let j = 0; j <= 24; j++) {
          const y = -6.25 - j * 0.02;
          const upper = this.sampleSurfacePoint(x, y, upperHit);
          const lower = this.sampleSurfacePoint(x, y - 0.065, lowerHit);
          if (!upper || !lower) continue;
          const dz = upper.point.z - lower.point.z;
          if (dz > slope) { slope = dz; base.copy(upper.point); }
        }
        if (slope < 0.04) continue;
        const size = Math.sin(Math.PI * u) ** 0.5;
        const length = (0.095 + 0.20 * size) * (0.72 + Math.random() * 0.45);
        const lean = 0.28 + 0.42 * u + Math.sin(i * 0.92) * 0.17;
        const dark = 0.026 + 0.046 * Math.random();
        const width = 0.005 + Math.random() * 0.007;
        for (let k = 0; k <= 4; k++) {
          const t = k / 4, p = positions.length / 3;
          const cx = x + side * length * lean * t;
          const cy = base.y - length * t * (1.10 - t * 0.46);
          const cz = base.z + length * (0.62 * t + 0.38 * t * t) - 0.012;
          for (const edge of [-1, 1]) {
            positions.push(cx + edge * width * (1 - 0.92 * t), cy, cz);
            colors.push(dark, dark * 0.58, dark * 0.43, (0.80 - 0.48 * t) * (0.65 + 0.35 * size));
          }
          if (k) indices.push(p - 2, p, p - 1, p, p + 1, p - 1);
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setIndex(indices);
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
    const mat = new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, depthWrite: false,
      side: THREE.DoubleSide, forceSinglePass: true,
    });
    this.group.add(new THREE.Mesh(geo, mat));
  }

  _setCanvasSizes(size) {
    this.texSize = size;
    for (const c of [
      this.baseCanvas,
      this.stateCanvas,
      this.diffCanvas,
      this.roughCanvas,
    ]) {
      c.width = size;
      c.height = size;
    }
    this.baseCtx = this.baseCanvas.getContext('2d');
    this.stateCtx = this.stateCanvas.getContext('2d');
    this.roughCtx = this.roughCanvas.getContext('2d');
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
      this.diffTex.dispose();
      this.roughTex.dispose();
      this._setCanvasSizes(targetSize);
    }

    const s = this.texSize;
    this.setPress(null, null, false);
    this.pressUniforms.pressDepth.value = 0;
    if (this._baseTint !== preset.skinTint || this._baseSize !== s || this._baseImage !== this.colImg) {
      this._paintBase(preset);
      this._baseTint = preset.skinTint;
      this._baseSize = s;
      this._baseImage = this.colImg;
    }
    this.stateCtx.clearRect(0, 0, s, s);
    this._paintOil(settings);
    this.applyVisualSettings(settings);
    this.diffTex.reset();
    this.roughTex.reset();
    this._lastUpload = 0;
  }

  _paintBase(preset) {
    const s = this.texSize;
    const bctx = this.baseCtx;

    bctx.fillStyle = preset.skinTint;
    bctx.fillRect(0, 0, s, s);
    if (this.colImg) {
      bctx.save();
      bctx.globalAlpha = 0.92;
      bctx.drawImage(this.colImg, 0, 0, s, s);
      bctx.restore();

      // Cross-browser safe beard-stubble softening on lower jaw, chin & upper lip only
      const softSize = Math.max(48, Math.round(s / 14));
      if (this._softCanvas.width !== softSize) {
        this._softCanvas.width = softSize;
        this._softCanvas.height = softSize;
      }
      const softCtx = this._softCanvas.getContext('2d');
      softCtx.imageSmoothingEnabled = true;
      softCtx.imageSmoothingQuality = 'high';
      softCtx.clearRect(0, 0, softSize, softSize);
      softCtx.drawImage(this.baseCanvas, 0, 0, softSize, softSize);

      const pctx = this._patchCanvas.getContext('2d');
      pctx.imageSmoothingEnabled = true;
      pctx.imageSmoothingQuality = 'high';
      const stubbleZones = [
        [0, -10.25, 0.055, 0.56],
        [-1.05, -10.35, 0.052, 0.52],
        [1.05, -10.35, 0.052, 0.52],
        [0, -12.65, 0.082, 0.60],
        [-1.35, -12.35, 0.075, 0.55],
        [1.35, -12.35, 0.075, 0.55],
        [-2.65, -10.8, 0.085, 0.45],
        [2.65, -10.8, 0.085, 0.45],
      ];
      for (const [x, y, tr, weight] of stubbleZones) {
        const hit = this.sampleSurfacePoint(x, y);
        if (!hit) continue;
        const { px, py } = this._uvToPx(hit.uv.x, hit.uv.y);
        const rad = tr * s;
        const patchSize = Math.max(4, Math.ceil(rad * 2));
        if (this._patchCanvas.width !== patchSize) {
          this._patchCanvas.width = patchSize;
          this._patchCanvas.height = patchSize;
        }
        pctx.globalCompositeOperation = 'source-over';
        pctx.clearRect(0, 0, patchSize, patchSize);
        pctx.drawImage(this._softCanvas, -(px - rad), -(py - rad), s, s);
        pctx.globalCompositeOperation = 'destination-in';
        const g = pctx.createRadialGradient(patchSize * 0.5, patchSize * 0.5, 0, patchSize * 0.5, patchSize * 0.5, patchSize * 0.5);
        g.addColorStop(0, 'rgba(0,0,0,1)');
        g.addColorStop(0.55, 'rgba(0,0,0,0.65)');
        g.addColorStop(1, 'rgba(0,0,0,0)');
        pctx.fillStyle = g;
        pctx.fillRect(0, 0, patchSize, patchSize);

        bctx.save();
        bctx.globalAlpha = weight;
        bctx.drawImage(this._patchCanvas, px - rad, py - rad, patchSize, patchSize);
        bctx.restore();
      }
    }

    // Subtle warm peach complexion lift
    bctx.fillStyle = 'rgba(255, 238, 226, 0.075)';
    bctx.fillRect(0, 0, s, s);

    // Charcoal spa gown/shoulders at bottom UV margin (v < 0.10 => py > 0.90 * s)
    const gownGrad = bctx.createLinearGradient(0, s * 0.88, 0, s);
    gownGrad.addColorStop(0.0, 'rgba(26, 23, 21, 0.0)');
    gownGrad.addColorStop(0.35, 'rgba(26, 23, 21, 0.85)');
    gownGrad.addColorStop(1.0, 'rgba(20, 18, 16, 0.98)');
    bctx.fillStyle = gownGrad;
    bctx.fillRect(0, s * 0.88, s, s * 0.12);

  }

  _paintOil(settings) {
    const s = this.texSize;
    const rctx = this.roughCtx;
    const sc = s / 1024;
    // Project the oil mask from anatomical locations through the same UVs
    // used when a tool wipes, hydrates or clears a pore.
    const oil = settings.oilSheen;
    const baseRough = Math.round(194 - 32 * oil);
    rctx.fillStyle = `rgb(${baseRough},${baseRough},${baseRough})`;
    rctx.fillRect(0, 0, s, s);
    const zones = [
      [0, -8.4, 0.045, 1], [0, -7.4, 0.039, 0.86], [0, -6.5, 0.03, 0.6],
      [-1, -8.75, 0.029, 0.85], [1, -8.75, 0.029, 0.85],
      [0, -4.4, 0.078, 0.53], [-1.65, -8, 0.032, 0.32], [1.65, -8, 0.032, 0.32],
    ];
    for (const [x, y, tr, weight] of zones) {
      const hit = this.sampleSurfacePoint(x, y);
      if (!hit) continue;
      const { px, py } = this._uvToPx(hit.uv.x, hit.uv.y);
      const rad = tr * s;
      const glossy = Math.round(139 - oil * 85);
      const g = rctx.createRadialGradient(px, py, 2 * sc, px, py, rad);
      g.addColorStop(0, `rgba(${glossy},${glossy},${glossy}, ${weight})`);
      g.addColorStop(1, `rgba(${glossy},${glossy},${glossy}, 0)`);
      rctx.fillStyle = g;
      rctx.fillRect(px - rad, py - rad, rad * 2, rad * 2);
    }

  }

  addPoreRimUV(u, v, radiusPx = 1.6) {
    const { px, py } = this._uvToPx(u, v);
    const sc = this.texSize / 1024;
    const rad = Math.max(0.95, radiusPx * sc);
    const g = this.stateCtx.createRadialGradient(px, py, rad * 0.14, px, py, rad);
    g.addColorStop(0, 'rgba(68, 34, 21, 0.36)');
    g.addColorStop(0.58, 'rgba(92, 49, 30, 0.14)');
    g.addColorStop(0.76, 'rgba(255, 232, 214, 0.14)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    this.stateCtx.fillStyle = g;
    this.stateCtx.beginPath();
    this.stateCtx.arc(px, py, rad, 0, Math.PI * 2);
    this.stateCtx.fill();
    this.diffTex.mark(px, py, rad);
  }

  addEmptyPoreUV(u, v, radiusPx = 2.2) {
    const { px, py } = this._uvToPx(u, v);
    const sc = this.texSize / 1024;
    // Clear only the occupied rim. The animated opening settles into a
    // smaller, low-contrast pit without permanently darkening the skin.
    const wipe = Math.max(1, Math.min(2.1, radiusPx * 0.75) * sc);
    this.stateCtx.save();
    this.stateCtx.globalCompositeOperation = 'destination-out';
    this.stateCtx.beginPath();
    this.stateCtx.arc(px, py, wipe, 0, Math.PI * 2);
    this.stateCtx.fillStyle = '#000';
    this.stateCtx.fill();
    this.stateCtx.restore();
    const rad = Math.max(0.70, Math.min(1.35, radiusPx * 0.46) * sc);
    const g = this.stateCtx.createRadialGradient(px, py, 0, px, py, rad);
    g.addColorStop(0, 'rgba(94, 50, 36, 0.21)');
    g.addColorStop(0.45, 'rgba(134, 76, 55, 0.10)');
    g.addColorStop(0.72, 'rgba(255, 218, 192, 0.095)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    this.stateCtx.fillStyle = g;
    this.stateCtx.beginPath();
    this.stateCtx.arc(px, py, rad, 0, Math.PI * 2);
    this.stateCtx.fill();
    this.diffTex.mark(px, py, Math.max(wipe, rad));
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
    this.diffTex.mark(px, py, rad);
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
    this.diffTex.mark(px, py, rad);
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
    this.diffTex.mark(px, py, rad);
  }

  cleanOilAtUV(u, v, radiusUV = 0.045, amount = 0.34) {
    const { px, py } = this._uvToPx(u, v);
    const rad = radiusUV * this.texSize;
    const g = this.roughCtx.createRadialGradient(px, py, 2, px, py, rad);
    g.addColorStop(0, `rgba(208, 208, 208, ${amount})`);
    g.addColorStop(1, 'rgba(208, 208, 208, 0)');
    this.roughCtx.fillStyle = g;
    this.roughCtx.fillRect(px - rad, py - rad, rad * 2, rad * 2);
    this.roughTex.mark(px, py, rad);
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

    this.diffTex.mark(px, py, rad);
    this.roughTex.mark(px, py, rad);
  }

  cleanOilAt(worldX, worldY, radiusWorld = 0.8, amount = 0.32) {
    const hit = this.sampleSurfacePoint(worldX, worldY, this._paintHit);
    if (hit) this.cleanOilAtUV(hit.uv.x, hit.uv.y, radiusWorld * 0.055, amount);
  }

  hydrateAt(worldX, worldY, radiusWorld = 1.05, amount = 0.34) {
    const hit = this.sampleSurfacePoint(worldX, worldY, this._paintHit);
    if (hit) this.hydrateAtUV(hit.uv.x, hit.uv.y, radiusWorld * 0.058, amount);
  }

  applyVisualSettings(settings) {
    this._settings = settings;
    this.material.roughness = 1.08 - settings.oilSheen * 0.13;
    this.material.specularIntensity = 0.42 + settings.oilSheen * 0.63;
  }

  flush(nowMs, force = false) {
    if (!this.diffTex.pending && !this.roughTex.pending) return;
    if (!force && nowMs - this._lastUpload < 64) return;
    this.diffTex.flush();
    this.roughTex.flush();
    this._lastUpload = Number.isFinite(nowMs) ? nowMs : performance.now();
  }
}
