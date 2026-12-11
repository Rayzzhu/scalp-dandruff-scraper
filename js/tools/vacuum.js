import * as THREE from '../../vendor/three.module.min.js';

export class VacuumTool {
  constructor() {
    this.group = new THREE.Group();
    this.group.visible = false;
    this.model = new THREE.Group();
    this.group.add(this.model);

    const nozzleMat = new THREE.MeshPhysicalMaterial({
      color: 0xc9d2db,
      transparent: true,
      opacity: 0.36,
      roughness: 0.10,
      clearcoat: 0.9,
      side: THREE.DoubleSide,
    });
    const bodyMat = new THREE.MeshPhysicalMaterial({
      color: 0x3b3531,
      roughness: 0.42,
      metalness: 0.08,
      clearcoat: 0.3,
    });
    const bronzeMat = new THREE.MeshStandardMaterial({
      color: 0xb08b63,
      roughness: 0.26,
      metalness: 0.85,
    });

    // Smoked-glass curved suction tip
    const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.34, 0.72, 24, 1, true), nozzleMat);
    tip.position.set(0, 0.36, 0);
    this.model.add(tip);

    // Glowing suction ring
    this.ringMat = new THREE.MeshStandardMaterial({
      color: 0xb08b63,
      emissive: 0xd4a472,
      emissiveIntensity: 0.15,
      roughness: 0.3,
    });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.032, 10, 24), this.ringMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(0, 0.02, 0);
    this.model.add(ring);

    // Clear smoked dust cup + brushed warm-bronze collar
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.41, 0.36, 0.14, 24), bronzeMat);
    collar.position.set(0, 0.72, 0.04);
    collar.rotation.x = -0.15;
    this.model.add(collar);

    const chamber = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.38, 1.25, 24), nozzleMat);
    chamber.position.set(0, 1.35, 0.13);
    chamber.rotation.x = -0.15;
    this.model.add(chamber);

    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.75, 24), bodyMat);
    cap.position.set(0, 2.3, 0.27);
    cap.rotation.x = -0.15;
    this.model.add(cap);

    this.chamberResidue = new THREE.Group();
    this.chamberResidue.position.set(0, 0.88, 0.06);
    this.model.add(this.chamberResidue);

    this.flyingGroup = new THREE.Group();
    this.group.add(this.flyingGroup);
    this.flying = [];
    this.collected = [];
    this._flakeGeo = new THREE.IcosahedronGeometry(0.024, 0);
    this.model.rotation.x = -0.25;
  }

  spawnIntake(items) {
    for (const it of items) {
      if (this.collected.length < 240) {
        const m = new THREE.Mesh(
          this._flakeGeo,
          new THREE.MeshStandardMaterial({ color: it.colorHex || 0xffffff, roughness: 0.8 })
        );
        const r = Math.random() * 0.28;
        const a = Math.random() * Math.PI * 2;
        m.position.set(Math.cos(a) * r, 0.05 + Math.random() * 0.85, Math.sin(a) * r);
        const s = it.kind === 'clump' ? 1.2 : 0.78;
        m.scale.set(s, s * 0.5, s);
        this.chamberResidue.add(m);
        this.collected.push({ ...it, mesh: m });
      } else {
        this.collected.push({ ...it });
      }

      if (this.flying.length < 24) {
        const fm = new THREE.Mesh(
          this._flakeGeo,
          new THREE.MeshBasicMaterial({ color: it.colorHex || 0xffffff })
        );
        fm.position.set((Math.random() - 0.5) * 0.7, 0.02, (Math.random() - 0.5) * 0.7);
        this.flyingGroup.add(fm);
        this.flying.push({ mesh: fm, t: 0, angle: Math.random() * Math.PI * 2 });
      }
    }
  }

  getResidueCount() {
    return this.collected.length;
  }

  clearResidue() {
    while (this.chamberResidue.children.length > 0) {
      const m = this.chamberResidue.children[0];
      this.chamberResidue.remove(m);
      m.material.dispose();
    }
    this.collected = [];
  }

  createInspectClone() {
    return this.model.clone();
  }

  update(dt) {
    for (let i = this.flying.length - 1; i >= 0; i--) {
      const f = this.flying[i];
      f.t += dt * 4.5;
      f.angle += dt * 18;
      const rad = (1 - f.t) * 0.35;
      f.mesh.position.set(Math.cos(f.angle) * rad, f.t * 1.1, Math.sin(f.angle) * rad);
      if (f.t >= 1) {
        this.flyingGroup.remove(f.mesh);
        f.mesh.material.dispose();
        this.flying.splice(i, 1);
      }
    }
  }

  setAt(pos, normal, active) {
    this.group.position.copy(pos).addScaledVector(normal, active ? 0.08 : 0.32);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), normal);
    this.group.quaternion.copy(q);
    this.ringMat.emissiveIntensity = active ? 1.5 : 0.15;
  }
}
