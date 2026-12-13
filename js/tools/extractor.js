import * as THREE from '../../vendor/three.module.min.js';
import { ResidueBatch, createKeratinPlugGeo, cloneTool } from '../plugs.js';

function createKnurlTexture() {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = '#d8d8d8';
  ctx.lineWidth = 1.6;
  for (let i = -size; i < size * 2; i += 8) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + size, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(i, size);
    ctx.lineTo(i + size, 0);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 5);
  return tex;
}

export function createShadowDiscTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 3, 32, 32, 30);
  g.addColorStop(0, 'rgba(38, 18, 12, 0.72)');
  g.addColorStop(0.6, 'rgba(38, 18, 12, 0.25)');
  g.addColorStop(1, 'rgba(38, 18, 12, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

export class ExtractorTool {
  constructor() {
    this.group = new THREE.Group();
    this.group.visible = false;
    this.model = new THREE.Group();
    this.group.add(this.model);

    const knurlTex = createKnurlTexture();
    const steelMat = new THREE.MeshPhysicalMaterial({
      color: 0xd8dfe6,
      roughness: 0.16,
      metalness: 0.96,
      clearcoat: 0.5,
      clearcoatRoughness: 0.14,
      envMapIntensity: 1.5,
    });
    const ferruleMat = new THREE.MeshStandardMaterial({
      color: 0xc8c0b4,
      roughness: 0.24,
      metalness: 0.9,
      envMapIntensity: 1.35,
    });
    const knurlMat = new THREE.MeshStandardMaterial({
      color: 0x9aa3ad,
      roughness: 0.38,
      metalness: 0.88,
      bumpMap: knurlTex,
      bumpScale: 0.014,
    });

    // Flattened beveled surgical stainless comedone loop flush at contact tip
    const loop = new THREE.Mesh(new THREE.TorusGeometry(0.155, 0.017, 14, 36), steelMat);
    loop.rotation.x = Math.PI / 2;
    loop.scale.set(1.0, 1.22, 0.68);
    loop.position.set(0, 0.022, 0);
    loop.castShadow = true;
    this.model.add(loop);

    // Graceful S-curved swan neck flowing seamlessly from the loop rim
    const neckCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.022, 0.186),
      new THREE.Vector3(0, 0.14, 0.31),
      new THREE.Vector3(0, 0.33, 0.39),
      new THREE.Vector3(0, 0.52, 0.44),
    ]);
    const neck = new THREE.Mesh(new THREE.TubeGeometry(neckCurve, 20, 0.020, 12, false), steelMat);
    neck.castShadow = true;
    this.model.add(neck);

    // Champagne-titanium beveled ferrule collar + tapered shaft
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.024, 0.09, 16), ferruleMat);
    collar.position.set(0, 0.555, 0.456);
    collar.rotation.x = 0.42;
    this.model.add(collar);

    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.032, 0.88, 18), steelMat);
    shaft.position.set(0, 0.96, 0.64);
    shaft.rotation.x = 0.42;
    shaft.castShadow = true;
    this.model.add(shaft);

    const ringBand = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.058, 0.055, 18), ferruleMat);
    ringBand.position.set(0, 1.36, 0.82);
    ringBand.rotation.x = 0.42;
    this.model.add(ringBand);

    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.066, 0.060, 0.72, 18), knurlMat);
    grip.position.set(0, 1.69, 0.97);
    grip.rotation.x = 0.42;
    grip.castShadow = true;
    this.model.add(grip);

    const pommel = new THREE.Mesh(new THREE.SphereGeometry(0.066, 16, 12), ferruleMat);
    pommel.scale.set(1, 0.85, 1);
    pommel.position.set(0, 2.02, 1.12);
    this.model.add(pommel);

    // Dynamic soft skin-contact shadow disc (kept outside model so inspect clone stays clean)
    this.shadowMat = new THREE.MeshBasicMaterial({
      map: createShadowDiscTexture(),
      transparent: true,
      opacity: 0.06,
      depthWrite: false,
    });
    this.shadowDisc = new THREE.Mesh(new THREE.CircleGeometry(0.24, 24), this.shadowMat);
    this.shadowDisc.rotation.x = -Math.PI / 2;
    this.shadowDisc.position.set(0, 0.004, 0);
    this.group.add(this.shadowDisc);

    this.collected = [];
    this.residue = new ResidueBatch(128, createKeratinPlugGeo(true),
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.48 }));
    this.model.add(this.residue.mesh);
    this.model.rotation.y = 0.58;
    this.up = new THREE.Vector3(0, 1, 0);
    this.pressure = 0;
  }

  addResidue(items) {
    for (const it of items) {
      this.collected.push(it);
      if (this.residue.mesh.count >= 128) continue;
      // A tangential stack on the lip leaves the active pore visible through the centre.
      const m = this.residue.pose;
      const a = Math.random() * Math.PI * 2;
      const r = 0.108 + Math.random() * 0.036;
      const layer = 0.045 + Math.floor(this.residue.mesh.count / 19) * 0.024;
      m.position.set(Math.sin(a) * r, layer, Math.cos(a) * r * 1.22);
      m.rotation.set(0, a, 1.48 + Math.random() * 0.18, 'YXZ');
      const w = (it.radiusScale || 1) * 0.70;
      m.scale.set(w, (it.lenScale || 1) * 0.5, w);
      this.residue.add(it.colorHex);
    }
  }

  getResidueCount() {
    return this.collected.length;
  }

  clearResidue() {
    this.residue.mesh.count = 0;
    this.collected.length = 0;
  }

  createWipeTrophy() {
    const g = new THREE.Group();
    const clothGeo = new THREE.PlaneGeometry(3.6, 3.2, 38, 24);
    const pos = clothGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i);
      pos.setZ(i, 0.035 * Math.sin(6 * x + y) * (x * x + y * y) * 0.26);
    }
    clothGeo.computeVertexNormals();
    const clothMat = new THREE.MeshStandardMaterial({ color: 0x413934, roughness: 0.96, side: THREE.DoubleSide });
    const cloth = new THREE.Mesh(clothGeo, clothMat);
    cloth.rotation.x = -Math.PI / 2;
    g.add(cloth);

    const batch = new ResidueBatch(200, this.residue.mesh.geometry, this.residue.mesh.material);
    for (const it of this.collected.slice(0, 200)) {
      const m = batch.pose;
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * 1.12;
      m.position.set(Math.cos(a) * r, 0.036 + Math.random() * 0.024, Math.sin(a) * r * 0.65);
      m.rotation.set(Math.PI / 2, 1 + Math.random() * 1.7, 0, 'YXZ');
      const w = 1.25 * (it.radiusScale || 1);
      m.scale.set(w, 1.25 * (it.lenScale || 1), w);
      batch.add(it.colorHex);
    }
    g.add(batch.mesh);
    g.userData.dispose = () => {
      batch.mesh.dispose();
      clothGeo.dispose();
      clothMat.dispose();
    };
    return g;
  }

  createInspectClone() {
    const clone = cloneTool(this.model);
    clone.rotation.set(0.48, 0.16, -0.38);
    return clone;
  }

  setAt(pos, normal, pressed, depthMode = 'deep', dt = 0.016) {
    const target = pressed ? (depthMode === 'deep' ? 1 : 0.72) : 0;
    this.pressure = THREE.MathUtils.damp(this.pressure, target, 26, dt);
    const hoverLift = 0.18 - this.pressure * 0.173;
    this.group.position.copy(pos).addScaledVector(normal, hoverLift);
    this.group.quaternion.setFromUnitVectors(this.up, normal);
    this.model.rotation.x = 0.07 - 0.17 * this.pressure;
    this.shadowDisc.position.y = -hoverLift + 0.004;
    this.shadowDisc.scale.setScalar(0.88 + 0.24 * this.pressure);
    this.shadowMat.opacity = 0.06 + 0.26 * this.pressure;
  }
}
