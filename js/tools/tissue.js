import * as THREE from '../../vendor/three.module.min.js';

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
    const pad = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.14, 1.32), padMat);
    pad.position.set(0, 0.08, 0);
    pad.castShadow = true;
    this.model.add(pad);

    const fold = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.12, 1.18), padMat);
    fold.position.set(0.04, 0.21, 0.06);
    fold.rotation.y = 0.08;
    fold.castShadow = true;
    this.model.add(fold);

    this.residueGroup = new THREE.Group();
    this.model.add(this.residueGroup);
    this.collected = [];
    this._blobGeo = new THREE.CapsuleGeometry(0.02, 0.06, 4, 6);
    this._clothTex = tex;
  }

  addResidue(items) {
    for (const it of items) {
      if (this.collected.length >= 200) {
        this.collected.push({ ...it });
        continue;
      }
      const mat = new THREE.MeshStandardMaterial({
        color: it.colorHex || 0xf3e4b2,
        roughness: 0.45,
      });
      const m = new THREE.Mesh(this._blobGeo, mat);
      m.position.set((Math.random() - 0.5) * 0.85, 0.01, (Math.random() - 0.5) * 0.95);
      m.rotation.set(Math.PI / 2, Math.random() * 6, 0);
      const s = it.kind === 'pimple' ? 1.25 : 0.85;
      m.scale.setScalar(s);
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
      m.material?.dispose();
    }
    this.collected = [];
  }

  createInspectClone() {
    // Flip tissue pad slightly so the wiped underside facing camera showcases collected residue!
    const clone = this.model.clone();
    clone.rotation.x = Math.PI * 0.82;
    return clone;
  }

  setAt(pos, normal, pressed) {
    this.group.position.copy(pos).addScaledVector(normal, pressed ? 0.01 : 0.22);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), normal);
    this.group.quaternion.copy(q);
  }
}
