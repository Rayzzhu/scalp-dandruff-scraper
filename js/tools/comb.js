import * as THREE from '../../vendor/three.module.min.js';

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

export class CombTool {
  constructor() {
    this.group = new THREE.Group();
    this.group.visible = false;
    this.model = new THREE.Group();
    this.group.add(this.model);

    const shellMat = new THREE.MeshPhysicalMaterial({
      color: 0x3b2316,
      roughness: 0.24,
      metalness: 0.08,
      clearcoat: 0.75,
      clearcoatRoughness: 0.18,
    });
    const toothMat = new THREE.MeshStandardMaterial({
      color: 0x563523,
      roughness: 0.30,
      metalness: 0.1,
    });
    const brassRingMat = new THREE.MeshStandardMaterial({
      color: 0xc29e68,
      roughness: 0.25,
      metalness: 0.85,
    });

    // Sculpted tortoiseshell-amber comb spine
    const spine = new THREE.Mesh(new THREE.BoxGeometry(2.42, 0.24, 0.14), shellMat);
    spine.position.set(0, 0.56, 0);
    spine.castShadow = true;
    this.model.add(spine);

    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.09, 16), brassRingMat);
    collar.position.set(0, 0.72, 0.06);
    collar.rotation.x = -0.32;
    this.model.add(collar);

    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.145, 2.25, 16), shellMat);
    handle.position.set(0, 1.62, 0.36);
    handle.rotation.x = -0.32;
    handle.castShadow = true;
    this.model.add(handle);

    // 34 fine beveled teeth
    const toothGeo = new THREE.BoxGeometry(0.028, 0.54, 0.075);
    this.teethCount = 34;
    for (let i = 0; i < this.teethCount; i++) {
      const tx = -1.12 + (i / (this.teethCount - 1)) * 2.24;
      const tooth = new THREE.Mesh(toothGeo, toothMat);
      tooth.position.set(tx, 0.26, 0);
      tooth.castShadow = true;
      this.model.add(tooth);
    }

    // Accumulated flakes stuck between teeth
    this.residueGroup = new THREE.Group();
    this.model.add(this.residueGroup);
    this.collected = [];

    this._flakeGeo = new THREE.IcosahedronGeometry(0.026, 0);
    this._clothTex = createClothRibTexture();
    this._tilt = new THREE.Euler(-0.42, 0, 0.12);
    this.model.rotation.copy(this._tilt);
  }

  addResidue(items) {
    for (const it of items) {
      if (this.collected.length >= 240) {
        this.collected.push({ ...it });
        continue;
      }
      const mat = new THREE.MeshStandardMaterial({
        color: it.colorHex || 0xf5ecd6,
        roughness: 0.82,
      });
      const m = new THREE.Mesh(this._flakeGeo, mat);
      const tx = (Math.random() - 0.5) * 2.15;
      const ty = 0.05 + Math.random() * 0.36;
      const tz = (Math.random() - 0.5) * 0.085;
      const s = it.kind === 'plaque' ? 1.55 : it.kind === 'clump' ? 1.1 : 0.72;
      m.position.set(tx, ty, tz);
      m.scale.set(s, s * 0.35, s * 0.85);
      m.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
      this.residueGroup.add(m);
      this.collected.push({ ...it, mesh: m });
    }
  }

  getResidueCount() {
    return this.collected.length;
  }

  clearResidue() {
    while (this.residueGroup.children.length > 0) {
      const m = this.residueGroup.children[0];
      this.residueGroup.remove(m);
      m.material.dispose();
    }
    this.collected = [];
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

    const extraMats = [clothMat];
    const count = Math.min(260, this.collected.length);
    for (let i = 0; i < count; i++) {
      const src = this.collected[i];
      const col = src ? src.colorHex : 0xf6eedb;
      const kind = src ? src.kind : 'fine';
      const s = kind === 'plaque' ? 1.95 : kind === 'clump' ? 1.25 : 0.82;
      const fMat = new THREE.MeshStandardMaterial({ color: col, roughness: 0.84 });
      extraMats.push(fMat);
      const m = new THREE.Mesh(this._flakeGeo, fMat);
      const ang = Math.random() * Math.PI * 2;
      const r = Math.pow(Math.random(), 0.65) * 1.35;
      m.position.set(Math.cos(ang) * r, 0.04 + Math.random() * 0.03, Math.sin(ang) * r * 0.85);
      m.scale.set(s * (0.8 + Math.random() * 0.5), s * 0.28, s * (0.8 + Math.random() * 0.5));
      m.rotation.set(Math.random() * 2, Math.random() * 6, Math.random() * 2);
      g.add(m);
    }
    g.userData.dispose = () => {
      clothGeo.dispose();
      for (const mat of extraMats) mat.dispose();
    };
    return g;
  }

  createInspectClone() {
    return this.model.clone();
  }

  setAt(pos, normal, pressed, depthMode) {
    this.group.position.copy(pos).addScaledVector(normal, pressed ? 0.015 : 0.24);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), normal);
    this.group.quaternion.copy(q);
    this.model.rotation.x = pressed ? (depthMode === 'deep' ? -0.58 : -0.38) : -0.25;
  }
}
