import * as THREE from '../../vendor/three.module.min.js';
import { ResidueLayer } from '../flakes.js';

function createClothRibTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#1E1D1C';
  ctx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 4) {
    ctx.fillStyle = y % 8 === 0 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.16)';
    ctx.fillRect(0, y, 256, 2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  return tex;
}

function createTortoiseTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#2a160c';
  ctx.fillRect(0, 0, 256, 128);
  for (let i = 0; i < 65; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 128;
    const r = 10 + Math.random() * 28;
    const g = ctx.createRadialGradient(x, y, 2, x, y, r);
    const amber = i % 3 !== 0;
    g.addColorStop(0, amber ? 'rgba(148, 84, 34, 0.58)' : 'rgba(18, 8, 4, 0.72)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1.8, 1.8);
  return tex;
}

export class CombTool {
  constructor() {
    this.group = new THREE.Group();
    this.group.visible = false;
    this.model = new THREE.Group();
    this.group.add(this.model);

    const tortoiseTex = createTortoiseTexture();
    const shellMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      map: tortoiseTex,
      roughness: 0.18,
      metalness: 0.04,
      clearcoat: 0.85,
      clearcoatRoughness: 0.14,
    });
    const toothMat = new THREE.MeshStandardMaterial({
      color: 0x4c2d1b,
      roughness: 0.28,
      metalness: 0.08,
    });
    const brassRingMat = new THREE.MeshStandardMaterial({
      color: 0xc29e68,
      roughness: 0.24,
      metalness: 0.86,
    });

    // Arched salon tortoiseshell spine flowing into a sleek horizontal side handle
    const bodyShape = new THREE.Shape();
    bodyShape.moveTo(-1.22, 0.49);
    bodyShape.quadraticCurveTo(0, 0.505, 1.24, 0.515);
    bodyShape.quadraticCurveTo(2.30, 0.58, 3.32, 0.75);
    bodyShape.quadraticCurveTo(3.40, 0.79, 3.33, 0.845);
    bodyShape.quadraticCurveTo(2.28, 0.71, 1.24, 0.635);
    bodyShape.quadraticCurveTo(0, 0.74, -1.22, 0.61);
    bodyShape.quadraticCurveTo(-1.26, 0.55, -1.22, 0.49);

    const bodyGeo = new THREE.ExtrudeGeometry(bodyShape, {
      depth: 0.08,
      bevelEnabled: true,
      bevelThickness: 0.025,
      bevelSize: 0.022,
      bevelSegments: 4,
    });
    bodyGeo.translate(0, 0, -0.04);
    const spine = new THREE.Mesh(bodyGeo, shellMat);
    spine.castShadow = true;
    this.model.add(spine);

    const collar = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.165, 0.135), brassRingMat);
    collar.position.set(1.28, 0.58, 0);
    collar.rotation.z = 0.08;
    this.model.add(collar);

    // 38 fine tapered beveled teeth aligned under the spine
    const toothGeo = new THREE.CylinderGeometry(0.011, 0.018, 0.50, 8);
    this.teethCount = 38;
    const teeth = new THREE.InstancedMesh(toothGeo, toothMat, this.teethCount);
    const matrix = new THREE.Matrix4();
    for (let i = 0; i < this.teethCount; i++) {
      const tx = -1.12 + (i / (this.teethCount - 1)) * 2.24;
      teeth.setMatrixAt(i, matrix.makeTranslation(tx, 0.25, 0));
    }
    teeth.castShadow = true;
    this.model.add(teeth);

    // Accumulated flakes stuck between teeth
    this.residue = new ResidueLayer(true);
    this.model.add(this.residue.mesh);
    this._clothTex = createClothRibTexture();
    this._tilt = new THREE.Euler(-0.62, 0.06, -0.04);
    this.model.rotation.copy(this._tilt);
  }

  addResidue(items) {
    this.residue.add(items);
  }

  getResidueCount() {
    return this.residue.count;
  }

  clearResidue() {
    this.residue.clear();
  }

  createClothTrophy() {
    const g = new THREE.Group();
    const clothGeo = new THREE.PlaneGeometry(4.2, 3.6, 24, 24);
    clothGeo.rotateX(-Math.PI / 2);
    const pos = clothGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      pos.setY(i, 0.032 * Math.sin(x * 1.9) * Math.cos(z * 1.5));
    }
    clothGeo.computeVertexNormals();
    const clothMat = new THREE.MeshStandardMaterial({
      map: this._clothTex,
      bumpMap: this._clothTex,
      bumpScale: 0.02,
      roughness: 0.92,
    });
    const cloth = new THREE.Mesh(clothGeo, clothMat);
    g.add(cloth);

    const batch = this.residue.scatterOnCloth(g);
    g.userData.dispose = () => {
      clothGeo.dispose();
      clothMat.dispose();
      batch?.dispose();
    };
    return g;
  }

  createInspectClone() {
    const clone = this.residue.cloneTool(this.model);
    clone.position.x = -0.62;
    clone.rotation.set(0.22, -0.18, 0.08);
    return clone;
  }

  setAt(pos, normal, pressed, depthMode) {
    this.group.position.copy(pos).addScaledVector(normal, pressed ? 0.015 : 0.24);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), normal);
    this.group.quaternion.copy(q);
    this.model.rotation.x = pressed ? (depthMode === 'deep' ? -0.90 : -0.74) : -0.58;
    this.residue.update();
  }
}
