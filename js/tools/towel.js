import * as THREE from '../../vendor/three.module.min.js';
import { getScalpHeight } from '../scalp.js';

// Relax a height field constrained by the scan. Fixed XY (or XZ) coordinates
// prevent triangles folding through one another around nostrils and eyelids.
export function drapeSheet(geometry, sample, passes, axis = 2) {
  const { position, uv } = geometry.attributes;
  const stride = geometry.parameters.widthSegments + 1;
  const floor = new Float32Array(position.count);
  for (let i = 0; i < position.count; i++) {
    floor[i] = sample(i, uv.getX(i), uv.getY(i));
  }
  let height = floor.slice(), next = new Float32Array(position.count);
  for (let k = 0; k < passes; k++) {
    for (let i = 0; i < position.count; i++) {
      const x = i % stride, h = height[i];
      const mean = (2 * h + (x ? height[i - 1] : h) + (x < stride - 1 ? height[i + 1] : h)
        + (height[i - stride] ?? h) + (height[i + stride] ?? h)) / 6;
      next[i] = Math.max(floor[i] - (k >= passes - 2 ? 0.035 : 0), mean);
    }
    [height, next] = [next, height];
  }
  for (let i = 0; i < position.count; i++) position.array[3 * i + axis] = height[i];
  geometry.computeVertexNormals();
  return position.array.slice();
}

function createTowelTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 768;
  const ctx = c.getContext('2d');
  const image = ctx.createImageData(c.width, c.height);
  // Offset neighbouring rows of looped yarn. Weave the trim into the
  // diffuse texture so the two borders stay at the hem as it curls.
  for (let y = 0; y < c.height; y++) {
    const edge = Math.min(y, c.height - 1 - y);
    const band = (edge >= 45 && edge < 57) || (edge >= 65 && edge < 69);
    const seam = edge < 4 || edge === 20 || edge === 21;
    for (let x = 0; x < c.width; x++) {
      const i = (y * c.width + x) * 4;
      const thread = Math.cos((x + 1.6 * Math.sin(0.85 * y)) * 1.5);
      const loop = 0.56 * thread + 0.44 * Math.sin(1.2 * y + 1.2 * thread);
      const speck = (Math.random() - 0.5) * 33;
      const shade = loop * (edge < 22 ? 6 : 16) + speck - (seam ? 23 : 0);
      image.data[i] = (band ? 139 : 235) + shade;
      image.data[i + 1] = (band ? 157 : 222) + shade;
      image.data[i + 2] = (band ? 147 : 203) + shade;
      image.data[i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 2;
  return tex;
}

function createSteamTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 96;
  const ctx = c.getContext('2d');
  for (let j = 0; j < 10; j++) {
    const x = 48 + 10 * Math.sin(0.65 * j);
    const y = 26 + j * 4.6;
    const glow = ctx.createRadialGradient(x, y, 0, x, y, 18 + 0.8 * j);
    glow.addColorStop(0, 'rgba(255,255,255,0.27)');
    glow.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, 96, 96);
  }
  return new THREE.CanvasTexture(c);
}

function makeTowel(face) {
  const geo = new THREE.PlaneGeometry(1, 1, 62, 54);
  const pos = geo.attributes.position;
  const rest = drapeSheet(geo, (i, u, v) => {
    const a = 2 * u - 1, b = 2 * v - 1;
    const x = a * (face ? 4.45 - 0.42 * b ** 8 : 5.2 - 1.55 * b ** 4);
    const hem = Math.min(u, v, 1 - u, 1 - v);
    const trim = 0.064 * Math.exp(-((hem - 0.023) ** 2) / 0.00028);
    const fold = 0.066 * Math.sin(x * 2.1 + b * 4) + 0.032 * Math.cos(3.2 * x - 10 * b);
    if (face) {
      const y = -8.08 + b * (3.43 - 0.31 * a ** 8) + 0.075 * Math.sin(x * 1.8 + b);
      pos.setXY(i, x, y);
      const surface = face.getFaceSurface(x, y);
      return (surface.valid ? surface.z : 4.2) + 0.39 + trim + fold;
    }
    const z = -b * (5.45 - 1.05 * a ** 4);
    pos.setXYZ(i, x, 0, z);
    return getScalpHeight(x, z) + 0.49 + trim + fold;
  }, face ? 54 : 26, face ? 2 : 1);
  geo.userData.rest = rest;
  return geo;
}

function liftHem(mesh, face, t) {
  const { position, uv } = mesh.geometry.attributes;
  const rest = mesh.geometry.userData.rest;
  if (!rest) return;
  // The pull starts at one corner. Lift before translating to keep the
  // underside clear of the scan even when an edge passes over the nose.
  for (let i = 0; i < position.count; i++) {
    const u = uv.getX(i), v = uv.getY(i);
    const delay = 0.31 * (face ? 1 - v : v) + 0.12 * u;
    const pull = THREE.MathUtils.smoothstep(t, delay, 1);
    const lift = 3.7 * pull + Math.sin(pull * Math.PI) * (face ? 2.6 : 0.95);
    const slide = 10.8 * pull * pull;
    const x = rest[3 * i], y = rest[3 * i + 1], z = rest[3 * i + 2];
    if (face) position.setXYZ(i, x - slide, y + 0.34 * slide + 0.55 * pull, z + lift);
    else position.setXYZ(i, x + slide, y + lift, z - 0.54 * slide);
  }
  position.needsUpdate = true;
  mesh.geometry.computeVertexNormals();
}

export class TowelTool {
  constructor(face = null) {
    this.face = face;
    this.group = new THREE.Group();
    this.group.visible = false;
    const tex = createTowelTexture();
    const mat = new THREE.MeshStandardMaterial({
      map: tex, bumpMap: tex, bumpScale: 0.105, roughness: 0.96, side: THREE.DoubleSide,
    });

    this.towelMesh = new THREE.Mesh(makeTowel(null), mat);
    this.faceTowelMesh = new THREE.Mesh(new THREE.PlaneGeometry(), mat);
    this.towelMesh.castShadow = this.faceTowelMesh.castShadow = true;
    this.group.add(this.towelMesh, this.faceTowelMesh);
    if (face?.ready) this.rebuildFaceTowel(face);

    const mist = createSteamTexture();
    this.steamParticles = [];
    for (let i = 0; i < 20; i++) {
      const mat = new THREE.SpriteMaterial({
        map: mist, color: 0xfff9f2, transparent: true, opacity: 0,
        depthWrite: false, toneMapped: false,
      });
      const mesh = new THREE.Sprite(mat);
      this.group.add(mesh);
      this.steamParticles.push({ mesh, mat, isFace: i >= 10, life: Math.random(), speed: 0.26 + Math.random() * 0.25 });
    }
    this.removing = false;
    this.removeT = 0;
    this._onRemoved = null;
  }

  rebuildFaceTowel(face) {
    this.face = face;
    if (!face?.ready) return;
    this.faceTowelMesh.geometry.dispose();
    this.towelMesh.geometry.dispose();
    this.faceTowelMesh.geometry = makeTowel(face);
    this.towelMesh.geometry = makeTowel(null);
  }

  show() {
    this.group.visible = true;
    this.removing = false;
    this.removeT = 0;
    liftHem(this.towelMesh, false, 0);
    liftHem(this.faceTowelMesh, true, 0);
    for (const p of this.steamParticles) this._placeSteam(p);
  }

  _placeSteam(p) {
    const mesh = p.isFace ? this.faceTowelMesh : this.towelMesh;
    const { position } = mesh.geometry.attributes;
    const index = Math.floor(position.count * (0.12 + 0.76 * Math.random()));
    p.x = position.getX(index) * 0.72;
    p.y = position.getY(index);
    p.z = position.getZ(index);
    p.mat.rotation = (Math.random() - 0.5) * 0.8;
  }

  startRemove(onDone) {
    if (this.removing) return;
    this.removing = true;
    this.removeT = 0;
    this._onRemoved = onDone;
  }

  update(dt) {
    if (!this.group.visible) return;
    for (const p of this.steamParticles) {
      p.life += dt * p.speed;
      if (p.life >= 1) {
        p.life -= 1;
        this._placeSteam(p);
      }
      const age = p.life;
      p.mesh.position.set(
        p.x + Math.sin(age * 4 + p.z) * 0.28,
        p.y + (p.isFace ? 1.9 : 2.6) * age + 0.13,
        p.z + (p.isFace ? 0.32 + age * 1.2 : 0.25 * Math.cos(age * 3))
      );
      p.mesh.scale.set(1.7 + age, 2.1 + age * 1.65, 1);
      p.mat.opacity = Math.sin(age * Math.PI) * 0.22 * (1 - this.removeT);
    }
    if (!this.removing) return;
    this.removeT = Math.min(1, this.removeT + dt * 1.55);
    liftHem(this.towelMesh, false, this.removeT);
    liftHem(this.faceTowelMesh, true, this.removeT);
    if (this.removeT >= 1) {
      this.group.visible = false;
      this.removing = false;
      const cb = this._onRemoved;
      this._onRemoved = null;
      if (cb) cb();
    }
  }
}
