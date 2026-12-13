import * as THREE from '../../vendor/three.module.min.js';
import { ResidueBatch, createKeratinPlugGeo, cloneTool } from '../plugs.js';
import { createShadowDiscTexture } from './extractor.js';

export class VacuumTool {
  constructor() {
    this.group = new THREE.Group();
    this.group.visible = false;
    this.model = new THREE.Group();
    this.group.add(this.model);
    this.model.rotation.set(-0.55, 0, -0.24);
    const flat = this.model.quaternion.clone().invert();

    const nozzleMat = new THREE.MeshPhysicalMaterial({
      color: 0xc9d2db,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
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

    // The collection cup leans away from the target, but the entire rim
    // stays flush with the skin. Blend the bend into the nozzle wall.
    const glass = new THREE.LatheGeometry([
      [0.322, 0.033], [0.326, 0.070], [0.322, 0.105], [0.303, 0.170],
      [0.265, 0.245], [0.236, 0.33], [0.217, 0.418], [0.216, 0.49],
      [0.222, 0.555], [0.238, 0.61], [0.273, 0.68], [0.295, 0.716],
    ].map(([r, h]) => new THREE.Vector2(r, h)), 32);
    const bend = new THREE.Quaternion();
    const v = new THREE.Vector3();
    const vertices = glass.attributes.position;
    for (let i = 0; i < vertices.count; i++) {
      v.fromBufferAttribute(vertices, i);
      bend.identity().slerp(flat, 1 - THREE.MathUtils.smoothstep(v.y, 0.08, 0.68));
      v.applyQuaternion(bend);
      vertices.setXYZ(i, v.x, v.y, v.z);
    }
    glass.computeVertexNormals();
    const tip = new THREE.Mesh(glass, nozzleMat);
    this.model.add(tip);

    // Glowing suction ring
    this.ringMat = new THREE.MeshStandardMaterial({
      color: 0xb08b63,
      emissive: 0xd4a472,
      emissiveIntensity: 0.15,
      roughness: 0.3,
    });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.325, 0.032, 10, 24), this.ringMat);
    ring.quaternion.copy(flat);
    ring.rotateX(Math.PI / 2);
    ring.position.set(0, 0.032, 0).applyQuaternion(flat);
    this.model.add(ring);
    this.shadowMat = new THREE.MeshBasicMaterial({
      map: createShadowDiscTexture(), transparent: true, opacity: 0.04, depthWrite: false,
    });
    this.shadowDisc = new THREE.Mesh(new THREE.CircleGeometry(0.52, 32), this.shadowMat);
    this.shadowDisc.rotation.x = -Math.PI / 2;
    this.group.add(this.shadowDisc);

    // Clear smoked dust cup + brushed warm-bronze collar
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.41, 0.36, 0.14, 24), bronzeMat);
    collar.position.set(0, 0.72, 0.04);
    collar.rotation.x = 0.15;
    this.model.add(collar);

    const chamber = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.38, 1.25, 24), nozzleMat);
    chamber.position.set(0, 1.35, 0.13);
    chamber.rotation.x = 0.15;
    this.model.add(chamber);

    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.75, 24), bodyMat);
    cap.position.set(0, 2.3, 0.27);
    cap.rotation.x = 0.15;
    this.model.add(cap);

    const chips = new THREE.IcosahedronGeometry(0.04, 0);
    this.flakes = new ResidueBatch(200, chips, new THREE.MeshStandardMaterial({ roughness: 0.75 }));
    this.cores = new ResidueBatch(160, createKeratinPlugGeo(true),
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.49 }));
    this.flight = new ResidueBatch(32, chips, new THREE.MeshStandardMaterial({ roughness: 0.54 }));
    chamber.add(this.flakes.mesh, this.cores.mesh);
    this.model.add(this.flight.mesh);
    this.flying = [];
    this.collected = 0;
    this.up = new THREE.Vector3(0, 1, 0);
    this.pressure = 0;
    this._flat = flat;
    this._bend = bend;
  }

  spawnIntake(items) {
    for (const it of items) {
      this.collected++;
      const core = it.kind === 'blackhead' || it.kind === 'deepPlug' || it.kind === 'filament';
      const batch = core ? this.cores : this.flakes;
      const m = batch.pose;
      const r = Math.sqrt(Math.random()) * 0.30;
      const a = Math.random() * Math.PI * 2;
      const depth = Math.min(0.88, 0.055 + this.collected * 0.004);
      m.position.set(Math.cos(a) * r, -0.51 + Math.random() * depth, Math.sin(a) * r);
      m.rotation.set(Math.PI / 2 + Math.random() * 0.22, 1.57 - a, 0, 'YXZ');
      if (core) {
        const w = it.radiusScale || 1;
        m.scale.set(w, 0.68 * (it.lenScale || 1), w);
      } else {
        const s = it.kind === 'plaque' ? 1.6 : it.kind === 'clump' ? 1.1 : 0.7;
        m.scale.set(s, s * 0.28, s * 0.86);
      }
      batch.add(it.colorHex || 0xfff2cc);
      if (this.flying.length < 32) {
        this.flying.push({ t: 0, angle: a, color: it.colorHex || 0xfff2cc, core });
      }
    }
  }

  getResidueCount() {
    return this.collected;
  }

  clearResidue() {
    this.flakes.mesh.count = this.cores.mesh.count = this.flight.mesh.count = 0;
    this.collected = this.flying.length = 0;
  }

  createInspectClone() {
    const clone = cloneTool(this.model);
    clone.rotation.x = -0.17;
    return clone;
  }

  update(dt) {
    this.flight.mesh.count = 0;
    for (let i = this.flying.length - 1; i >= 0; i--) {
      const f = this.flying[i];
      f.t += dt * 3.75;
      if (f.t >= 1) {
        this.flying.splice(i, 1);
        continue;
      }
      f.angle += dt * 17;
      const rad = (1 - f.t) * 0.27;
      const m = this.flight.pose;
      m.position.set(Math.cos(f.angle) * rad, f.t * 1.08, Math.sin(f.angle) * rad + 0.05 * f.t);
      m.position.applyQuaternion(this._bend.identity().slerp(this._flat,
        1 - THREE.MathUtils.smoothstep(m.position.y, 0.08, 0.68)));
      m.rotation.set(0.25, f.angle, 0.25);
      if (f.core) m.scale.set(0.55, 1.45, 0.55);
      else m.scale.set(0.89, 0.27, 0.79);
      this.flight.add(f.color);
    }
  }

  setAt(pos, normal, active, dt = 1 / 60) {
    this.pressure = THREE.MathUtils.damp(this.pressure, active ? 1 : 0, 34, dt);
    const lift = 0.32 - this.pressure * 0.315;
    this.group.position.copy(pos).addScaledVector(normal, lift);
    this.group.quaternion.setFromUnitVectors(this.up, normal);
    this.shadowDisc.position.y = 0.005 - lift;
    this.shadowDisc.scale.setScalar(1.12 - 0.08 * this.pressure);
    this.shadowMat.opacity = 0.04 + 0.31 * this.pressure;
    this.ringMat.emissiveIntensity = active ? 0.86 + 0.18 * Math.sin(performance.now() * 0.035) : 0.15;
  }
}
