import * as THREE from '../../vendor/three.module.min.js';
import { ResidueBatch, createKeratinPlugGeo, cloneTool } from '../plugs.js';

function createCottonTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#F7F4EE';
  ctx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 6) {
    ctx.fillStyle = y % 12 === 0 ? 'rgba(0,0,0,0.035)' : 'rgba(255,255,255,0.45)';
    ctx.fillRect(0, y, 256, 2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  return tex;
}

function softPad(width, height, depth) {
  const geo = new THREE.BoxGeometry(width, height, depth, 16, 4, 16);
  const pos = geo.attributes.position;
  const ext = new THREE.Vector3(width, height, depth).multiplyScalar(0.5).addScalar(-0.055);
  const min = ext.clone().negate();
  const v = new THREE.Vector3(), center = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    center.copy(v).clamp(min, ext);
    v.sub(center).setLength(0.055).add(center);
    pos.setXYZ(i, v.x, v.y + 0.008 * Math.sin(14 * v.z + 3 * v.x), v.z);
  }
  geo.computeVertexNormals();
  return geo;
}

export class TissueTool {
  constructor() {
    this.group = new THREE.Group();
    this.group.visible = false;
    this.model = new THREE.Group();
    this.group.add(this.model);

    const tex = createCottonTexture();
    const padMat = new THREE.MeshStandardMaterial({
      color: 0xf7f4ee,
      map: tex,
      bumpMap: tex,
      bumpScale: 0.025,
      roughness: 0.92,
      side: THREE.DoubleSide,
    });

    // Folded soft cotton tissue pad
    const pad = new THREE.Mesh(softPad(1.15, 0.14, 1.32), padMat);
    pad.position.set(0, 0.08, 0);
    pad.castShadow = true;
    this.model.add(pad);

    const fold = new THREE.Mesh(softPad(1.06, 0.12, 1.18), padMat);
    fold.position.set(0.04, 0.21, 0.06);
    fold.rotation.y = 0.08;
    fold.castShadow = true;
    this.model.add(fold);

    this.residue = new ResidueBatch(200, createKeratinPlugGeo(true),
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.56 }));
    this.model.add(this.residue.mesh);
    this.collected = 0;
    this.up = new THREE.Vector3(0, 1, 0);
  }

  addResidue(items) {
    this.collected += items.length;
    for (const it of items) {
      const m = this.residue.pose;
      m.position.set((Math.random() - 0.5) * 0.82, -0.008, (Math.random() - 0.5) * 0.92);
      m.rotation.set(Math.PI / 2, 0.9 + Math.random() * 1.25, 0, 'YXZ');
      const w = it.radiusScale || 1;
      m.scale.set(w, 0.8 * (it.lenScale || 1), w);
      this.residue.add(it.colorHex);
    }
  }

  getResidueCount() {
    return this.collected;
  }

  clearResidue() {
    this.residue.mesh.count = 0;
    this.collected = 0;
  }

  createInspectClone() {
    const clone = cloneTool(this.model);
    clone.rotation.x = -1.58;
    return clone;
  }

  setAt(pos, normal, pressed) {
    this.group.position.copy(pos).addScaledVector(normal, pressed ? 0.01 : 0.22);
    this.group.quaternion.setFromUnitVectors(this.up, normal);
    this.model.scale.y = pressed ? 0.70 : 1;
  }
}
