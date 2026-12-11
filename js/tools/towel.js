import * as THREE from '../../vendor/three.module.min.js';
import { getScalpHeight } from '../scalp.js';
import { getFaceZ, FACE_CENTER_Y } from '../face.js';

function createTowelTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#F5F2EC';
  ctx.fillRect(0, 0, 512, 512);

  // Terrycloth waffle weave
  for (let y = 0; y < 512; y += 8) {
    for (let x = 0; x < 512; x += 8) {
      const shade = 232 + Math.floor(Math.random() * 18);
      ctx.fillStyle = `rgb(${shade},${shade - 3},${shade - 8})`;
      ctx.fillRect(x, y, 6, 6);
    }
  }
  // Subtle spa border stripe
  ctx.fillStyle = 'rgba(138, 106, 82, 0.22)';
  ctx.fillRect(0, 46, 512, 12);
  ctx.fillRect(0, 454, 512, 12);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  return tex;
}

export class TowelTool {
  constructor() {
    this.group = new THREE.Group();
    this.group.visible = false;

    const geo = new THREE.PlaneGeometry(11.6, 12.6, 48, 48);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const fold = 0.08 * Math.sin(x * 1.4 + z * 0.7);
      pos.setY(i, getScalpHeight(x, z) + 0.34 + fold);
    }
    geo.computeVertexNormals();

    const tex = createTowelTexture();
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      bumpMap: tex,
      bumpScale: 0.04,
      roughness: 0.92,
      side: THREE.DoubleSide,
    });

    this.towelMesh = new THREE.Mesh(geo, mat);
    this.towelMesh.castShadow = true;
    this.group.add(this.towelMesh);

    // Facial steamed towel draped cleanly over nose, cheeks, pimples & forehead
    const fGeo = new THREE.PlaneGeometry(9.6, 7.0, 40, 32);
    const fPos = fGeo.attributes.position;
    for (let i = 0; i < fPos.count; i++) {
      const x = fPos.getX(i);
      const y = fPos.getY(i) + FACE_CENTER_Y;
      const fold = 0.06 * Math.sin(x * 1.5 + y * 0.9);
      fPos.setY(i, y);
      fPos.setZ(i, getFaceZ(x, y) + 0.46 + fold);
    }
    fGeo.computeVertexNormals();
    this.faceTowelMesh = new THREE.Mesh(fGeo, mat);
    this.faceTowelMesh.castShadow = true;
    this.group.add(this.faceTowelMesh);

    // Rising translucent steam wisps (both crown & face)
    this.steamParticles = [];
    const puffGeo = new THREE.SphereGeometry(0.42, 10, 10);
    for (let i = 0; i < 32; i++) {
      const pMat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.0,
        depthWrite: false,
      });
      const m = new THREE.Mesh(puffGeo, pMat);
      this.group.add(m);
      const isFace = i >= 18;
      this.steamParticles.push({
        mesh: m,
        mat: pMat,
        isFace,
        life: Math.random(),
        x: (Math.random() - 0.5) * (isFace ? 5.5 : 7.5),
        y: -4.2 + Math.random() * 3.8,
        z: (Math.random() - 0.5) * 8.5,
        speed: 0.25 + Math.random() * 0.25,
      });
    }

    this.removing = false;
    this.removeT = 0;
    this._onRemoved = null;
  }

  show() {
    this.group.visible = true;
    this.removing = false;
    this.removeT = 0;
    this.towelMesh.position.set(0, 0, 0);
    this.towelMesh.rotation.set(0, 0, 0);
    this.towelMesh.scale.set(1, 1, 1);
    this.faceTowelMesh.position.set(0, 0, 0);
    this.faceTowelMesh.rotation.set(0, 0, 0);
    this.faceTowelMesh.scale.set(1, 1, 1);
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
      if (p.life > 1) {
        p.life = 0;
        p.x = (Math.random() - 0.5) * (p.isFace ? 5.5 : 7.5);
        p.y = -4.2 + Math.random() * 3.8;
        p.z = (Math.random() - 0.5) * 8.5;
      }
      if (p.isFace) {
        const baseZ = getFaceZ(p.x, p.y) + 0.55;
        p.mesh.position.set(
          p.x + Math.sin(p.life * 4) * 0.18,
          p.y + p.life * 1.6,
          baseZ + p.life * 1.9
        );
      } else {
        const baseY = getScalpHeight(p.x, p.z) + 0.55;
        p.mesh.position.set(
          p.x + Math.sin(p.life * 4) * 0.22,
          baseY + p.life * 2.5,
          p.z + Math.cos(p.life * 3) * 0.2
        );
      }
      const sc = 0.6 + p.life * 1.45;
      p.mesh.scale.set(sc, sc * 0.7, sc);
      p.mat.opacity = this.removing ? 0 : Math.sin(p.life * Math.PI) * 0.24;
    }

    if (this.removing) {
      this.removeT += dt * 1.85;
      const t = Math.min(1, this.removeT);
      const ease = t * t * (3 - 2 * t);
      this.towelMesh.position.set(ease * 5.2, ease * 6.5, -ease * 2.5);
      this.towelMesh.rotation.z = -ease * 0.45;
      this.towelMesh.scale.setScalar(1 - ease * 0.25);

      this.faceTowelMesh.position.set(-ease * 4.8, -ease * 3.2, ease * 5.2);
      this.faceTowelMesh.rotation.y = -ease * 0.48;
      this.faceTowelMesh.scale.setScalar(1 - ease * 0.25);

      if (t >= 1) {
        this.group.visible = false;
        this.removing = false;
        const cb = this._onRemoved;
        this._onRemoved = null;
        if (cb) cb();
      }
    }
  }
}
