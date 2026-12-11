import * as THREE from '../../vendor/three.module.min.js';

export class ScraperTool {
  constructor() {
    this.group = new THREE.Group();
    this.group.visible = false;
    this.model = new THREE.Group();
    this.group.add(this.model);

    const steelMat = new THREE.MeshStandardMaterial({
      color: 0xe3e7ec,
      roughness: 0.14,
      metalness: 0.92,
    });
    const collarMat = new THREE.MeshStandardMaterial({
      color: 0xb7bcc2,
      roughness: 0.25,
      metalness: 0.82,
    });
    const bodyMat = new THREE.MeshPhysicalMaterial({
      color: 0x312c28,
      roughness: 0.42,
      metalness: 0.08,
      clearcoat: 0.35,
    });

    // Curved beveled mirror-steel spatula blade
    const blade = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.56, 0.045), steelMat);
    blade.position.set(0, 0.28, 0);
    blade.rotation.x = 0.24;
    blade.castShadow = true;
    this.model.add(blade);

    // Subtle beveled front edge strip
    const bevel = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.08, 0.025), steelMat);
    bevel.position.set(0, 0.03, 0.055);
    bevel.rotation.x = 0.38;
    this.model.add(bevel);

    // Brushed titanium neck & collar
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.27, 0.34, 20), collarMat);
    collar.position.set(0, 0.72, 0.08);
    collar.rotation.x = -0.18;
    this.model.add(collar);

    // Sculpted matte warm-charcoal oval handle
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.30, 1.95, 24), bodyMat);
    handle.scale.set(1.28, 1.0, 0.62);
    handle.position.set(0, 1.78, 0.31);
    handle.rotation.x = -0.22;
    handle.castShadow = true;
    this.model.add(handle);

    const endCap = new THREE.Mesh(new THREE.SphereGeometry(0.24, 18, 12), collarMat);
    endCap.scale.set(1.25, 0.55, 0.62);
    endCap.position.set(0, 2.73, 0.52);
    endCap.rotation.x = -0.22;
    this.model.add(endCap);

    // Recessed glowing cyan LED ring for ultrasonic Vibe mode
    this.ledMat = new THREE.MeshStandardMaterial({
      color: 0x45e3f2,
      emissive: 0x35d4e6,
      emissiveIntensity: 1.5,
      roughness: 0.2,
    });
    this.led = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.27, 0.07, 24), this.ledMat);
    this.led.scale.set(1.28, 1.0, 0.64);
    this.led.position.set(0, 1.08, 0.16);
    this.led.rotation.x = -0.22;
    this.model.add(this.led);

    // Fine sparkling mist spray particles for Vibe mode
    this.mistGroup = new THREE.Group();
    this.group.add(this.mistGroup);
    this.mists = [];
    const mistGeo = new THREE.SphereGeometry(0.022, 6, 6);
    for (let i = 0; i < 20; i++) {
      const mMat = new THREE.MeshBasicMaterial({
        color: 0xebfcff,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const m = new THREE.Mesh(mistGeo, mMat);
      this.mistGroup.add(m);
      this.mists.push({
        mesh: m,
        mat: mMat,
        t: Math.random(),
        vx: (Math.random() - 0.5) * 1.6,
        vy: 0.9 + Math.random() * 0.95,
        vz: (Math.random() - 0.5) * 1.6,
      });
    }

    // Mounded pale-yellow waxy sebum paste + curled flakes along the steel blade bevel
    this.residueGroup = new THREE.Group();
    this.model.add(this.residueGroup);
    this.collected = [];
    this._moundGeo = new THREE.IcosahedronGeometry(0.034, 1);
    this._vibePhase = 0;
  }

  addResidue(items) {
    for (const it of items) {
      if (this.collected.length >= 180) {
        this.collected.push({ ...it });
        continue;
      }
      const isWaxy = it.kind !== 'fine';
      const mat = new THREE.MeshPhysicalMaterial({
        color: it.colorHex || (isWaxy ? 0xf2dca4 : 0xf9f5ea),
        roughness: isWaxy ? 0.34 : 0.76,
        clearcoat: isWaxy ? 0.25 : 0,
      });
      const m = new THREE.Mesh(this._moundGeo, mat);
      const bx = (Math.random() - 0.5) * 1.3;
      const by = 0.06 + Math.random() * 0.24;
      const bz = 0.042 + Math.random() * 0.055;
      const s = it.kind === 'plaque' ? 1.65 : isWaxy ? 1.15 : 0.72;
      m.position.set(bx, by, bz);
      m.scale.set(s * 1.15, s * 0.42, s * 0.8);
      m.rotation.set(Math.random() * 2, Math.random() * 3, Math.random() * 2);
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

  createWipeTrophy() {
    const g = new THREE.Group();
    const tissueGeo = new THREE.PlaneGeometry(3.6, 3.2);
    const tissueMat = new THREE.MeshStandardMaterial({ color: 0x22201e, roughness: 0.92, side: THREE.DoubleSide });
    const tissue = new THREE.Mesh(tissueGeo, tissueMat);
    tissue.rotation.x = -Math.PI / 2;
    g.add(tissue);

    const mats = [tissueMat];
    const count = Math.min(200, this.collected.length);
    for (let i = 0; i < count; i++) {
      const src = this.collected[i];
      const col = src ? src.colorHex : 0xf2dca4;
      const fMat = new THREE.MeshStandardMaterial({ color: col, roughness: 0.48 });
      mats.push(fMat);
      const m = new THREE.Mesh(this._moundGeo, fMat);
      const spread = (Math.random() - 0.5) * 1.85;
      const lineY = (Math.random() - 0.5) * 0.48;
      const s = src && src.kind === 'plaque' ? 1.75 : 0.92;
      m.position.set(spread, 0.03 + Math.random() * 0.035, lineY);
      m.scale.set(s * 1.15, s * 0.34, s);
      g.add(m);
    }
    g.userData.dispose = () => {
      tissueGeo.dispose();
      for (const mat of mats) mat.dispose();
    };
    return g;
  }

  createInspectClone() {
    return this.model.clone();
  }

  setAt(pos, normal, pressed, vibeEnabled, dt = 0.016) {
    this.group.position.copy(pos).addScaledVector(normal, pressed ? 0.01 : 0.22);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), normal);
    this.group.quaternion.copy(q);

    this.ledMat.emissiveIntensity = vibeEnabled ? 1.8 : 0.0;
    this.ledMat.color.setHex(vibeEnabled ? 0x45e3f2 : 0x6f6b67);

    if (pressed && vibeEnabled) {
      this._vibePhase += dt * 75;
      this.model.position.x = Math.sin(this._vibePhase) * 0.015;
    } else {
      this.model.position.x = 0;
    }

    for (const p of this.mists) {
      if (pressed && vibeEnabled) {
        p.t += dt * 2.8;
        if (p.t > 1) p.t = 0;
        p.mesh.position.set(
          p.vx * p.t * 0.6,
          0.12 + p.vy * p.t * 0.6,
          p.vz * p.t * 0.6
        );
        p.mat.opacity = Math.sin(p.t * Math.PI) * 0.48;
      } else {
        p.mat.opacity = 0;
      }
    }
  }
}
