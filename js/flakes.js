import * as THREE from '../vendor/three.module.min.js';
import { partCenterX, partHalfWidth, getScalpHeight, getScalpNormal } from './scalp.js';
import { AMOUNT_COUNTS } from './state.js';

function createCuppedFlakeGeo(seed = 1, thickness = 0.018, detail = 12, curl = 0.10) {
  const shape = new THREE.Shape();
  for (let i = 0; i < detail; i++) {
    const a = (i / detail) * Math.PI * 2;
    const wave = 0.11 * Math.sin(a * 2.0 + seed * 3.1) + 0.06 * Math.cos(a * 3.0 + seed * 1.9) + 0.03 * Math.sin(a * 5.0 + seed);
    const r = Math.max(0.28, 0.44 + wave);
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r * (0.72 + 0.22 * Math.sin(seed * 1.7));
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelSegments: 1,
    steps: 1,
    bevelSize: thickness * 0.42,
    bevelThickness: thickness * 0.38,
  });
  geo.rotateX(-Math.PI / 2);
  geo.center();

  // Gently cup/curl outer rim vertices upward so raking light catches flaky edges
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const r2 = x * x + z * z;
    pos.setY(i, y + r2 * curl);
  }
  geo.computeVertexNormals();
  return geo;
}

export class FlakeSystem {
  constructor(scalp) {
    this.scalp = scalp;
    this.group = new THREE.Group();
    this.plaquesGroup = new THREE.Group();
    this.looseGroup = new THREE.Group();
    this.dustGroup = new THREE.Group();
    this.group.add(this.plaquesGroup);
    this.group.add(this.looseGroup);
    this.group.add(this.dustGroup);

    this.fineGeo = createCuppedFlakeGeo(1.4, 0.005, 8, 0.05);
    this.clumpGeo = createCuppedFlakeGeo(3.5, 0.011, 9, 0.04);
    this.sleeveGeo = new THREE.CylinderGeometry(0.015, 0.022, 0.09, 7, 1, true);
    this.plaqueGeos = [
      createCuppedFlakeGeo(2.1, 0.010, 10, 0.09),
      createCuppedFlakeGeo(4.7, 0.012, 11, 0.11),
      createCuppedFlakeGeo(7.3, 0.009, 10, 0.08),
      createCuppedFlakeGeo(9.8, 0.011, 12, 0.10),
      createCuppedFlakeGeo(12.4, 0.010, 10, 0.09),
    ];

    this.fineMat = new THREE.MeshStandardMaterial({
      color: 0xf7f5f0,
      roughness: 0.92,
      metalness: 0.01,
      transparent: true,
      opacity: 0.84,
    });
    this.clumpMat = new THREE.MeshPhysicalMaterial({
      color: 0xf2e6cc,
      roughness: 0.44,
      metalness: 0.01,
      clearcoat: 0.22,
      transparent: true,
      opacity: 0.90,
    });
    this.sleeveMat = new THREE.MeshStandardMaterial({
      color: 0xf0e1c0,
      roughness: 0.62,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
    });

    this.fineMesh = null;
    this.clumpMesh = null;
    this.sleeveMesh = null;

    this.fineItems = [];
    this.clumpItems = [];
    this.sleeveItems = [];
    this.plaques = [];
    this.looseItems = [];
    this.dustMotes = [];

    this._dustGeo = new THREE.SphereGeometry(0.008, 5, 5);
    this._dummy = new THREE.Object3D();
    this._up = new THREE.Vector3(0, 1, 0);
    this._q = new THREE.Quaternion();
  }

  generate(preset, amountId, settings) {
    this.clear();

    const baseTotal = AMOUNT_COUNTS[amountId] || 780;
    const mult = settings.amountMultiplier * (settings.quality === 'light' ? 0.72 : 1.0);
    const total = Math.max(120, Math.round(baseTotal * mult));

    const fineCount = Math.round(total * preset.fineRatio);
    const clumpCount = Math.round(total * preset.clumpRatio);
    const plaqueTarget = Math.max(40, Math.min(150, Math.round(total * preset.plaqueRatio * (0.7 + settings.flakeSize * 0.5))));
    const sleeveCount = Math.max(12, Math.round(total * preset.sleeveRatio));

    this._buildInstancedLayer('fine', fineCount, preset, settings);
    this._buildInstancedLayer('clump', clumpCount, preset, settings);
    this._buildInstancedLayer('sleeve', sleeveCount, preset, settings);
    this._buildPlaques(plaqueTarget, preset, settings);

    return this.getRemainingCount();
  }

  clear() {
    for (const key of ['fineMesh', 'clumpMesh', 'sleeveMesh']) {
      if (this[key]) {
        this.group.remove(this[key]);
        this[key].dispose();
        this[key] = null;
      }
    }
    while (this.plaquesGroup.children.length > 0) {
      const m = this.plaquesGroup.children[0];
      this.plaquesGroup.remove(m);
      m.material?.dispose();
    }
    while (this.looseGroup.children.length > 0) {
      const m = this.looseGroup.children[0];
      this.looseGroup.remove(m);
      m.material?.dispose();
    }
    while (this.dustGroup.children.length > 0) {
      const m = this.dustGroup.children[0];
      this.dustGroup.remove(m);
      m.material?.dispose();
    }
    this.fineItems = [];
    this.clumpItems = [];
    this.sleeveItems = [];
    this.plaques = [];
    this.looseItems = [];
    this.dustMotes = [];
  }

  _samplePartPosition(spread = 1.4, onHairShoulders = false) {
    const z = (Math.random() - 0.5) * 10.6;
    const cx = partCenterX(z);
    let x;
    let offset = 0.014;
    if (onHairShoulders) {
      const side = Math.random() > 0.5 ? 1 : -1;
      const dist = 1.05 + Math.pow(Math.random(), 0.85) * 2.55;
      x = cx + side * dist;
      offset = 0.09 + Math.random() * 0.10;
    } else {
      const bias = (Math.random() - 0.5) * 2;
      x = cx + Math.sign(bias) * Math.pow(Math.abs(bias), 0.78) * spread;
    }
    const y = getScalpHeight(x, z);
    const normal = getScalpNormal(x, z);
    return { x, y, z, normal, offset };
  }

  _flakeColor(yellowBias, kind) {
    const c = new THREE.Color();
    const y = THREE.MathUtils.clamp(yellowBias + (Math.random() - 0.5) * 0.22, 0, 1);
    if (kind === 'fine') {
      c.setRGB(0.97, 0.96 - y * 0.04, 0.94 - y * 0.12);
    } else if (kind === 'clump') {
      c.setRGB(0.95, 0.89 - y * 0.09, 0.75 - y * 0.24);
    } else if (kind === 'sleeve') {
      c.setRGB(0.95, 0.90 - y * 0.08, 0.78 - y * 0.20);
    } else {
      // Slightly warmer, translucent ivory-amber so overlapping plaques read cleanly
      c.setRGB(0.94 - y * 0.04, 0.89 - y * 0.10, 0.79 - y * 0.24);
    }
    return c;
  }

  _buildInstancedLayer(kind, count, preset, settings) {
    const geo = kind === 'fine' ? this.fineGeo : kind === 'clump' ? this.clumpGeo : this.sleeveGeo;
    const mat = kind === 'fine' ? this.fineMat : kind === 'clump' ? this.clumpMat : this.sleeveMat;
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    mesh.castShadow = true;
    const items = [];

    for (let i = 0; i < count; i++) {
      // Scatter 26% of fine dry scales visibly along the dark parted hair shoulders
      const onHair = kind === 'fine' && Math.random() < 0.26;
      const spread = kind === 'sleeve' ? 1.45 : kind === 'clump' ? 1.18 : 1.12;
      const p = this._samplePartPosition(spread, onHair);

      const scale = kind === 'fine'
        ? (0.045 + Math.random() * 0.082) * (onHair ? 1.05 : 1.0)
        : kind === 'clump'
          ? (0.075 + Math.random() * 0.11)
          : (0.62 + Math.random() * 0.42);

      const item = {
        id: `${kind}_${i}`,
        kind,
        x: p.x,
        y: p.y,
        z: p.z,
        normal: p.normal.clone(),
        rotY: Math.random() * Math.PI * 2,
        scale,
        adhesion: kind === 'fine'
          ? (onHair ? 0.14 : 0.22) + settings.hardness * 0.25
          : kind === 'clump'
            ? 0.44 + settings.hardness * 0.44
            : 0.72 + settings.hardness * 0.48,
        removed: false,
      };
      items.push(item);

      const surfaceOffset = kind === 'sleeve' ? 0.028 : kind === 'clump' ? 0.011 : p.offset;
      this._q.setFromUnitVectors(this._up, item.normal);
      this._dummy.position.set(item.x, item.y, item.z).addScaledVector(item.normal, surfaceOffset);
      this._dummy.quaternion.copy(this._q).multiply(new THREE.Quaternion().setFromAxisAngle(this._up, item.rotY));
      if (kind === 'fine') {
        this._dummy.scale.set(scale, 0.85, scale * (0.68 + Math.random() * 0.52));
      } else if (kind === 'clump') {
        this._dummy.scale.set(scale, 0.6 + Math.random() * 0.4, scale * (0.72 + Math.random() * 0.46));
      } else {
        this._dummy.scale.setScalar(scale);
      }
      this._dummy.updateMatrix();
      mesh.setMatrixAt(i, this._dummy.matrix);
      mesh.setColorAt(i, this._flakeColor(settings.flakeColor, kind));
    }

    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.instanceMatrix.needsUpdate = true;
    this.group.add(mesh);

    if (kind === 'fine') {
      this.fineMesh = mesh;
      this.fineItems = items;
    } else if (kind === 'clump') {
      this.clumpMesh = mesh;
      this.clumpItems = items;
    } else {
      this.sleeveMesh = mesh;
      this.sleeveItems = items;
    }
  }

  _buildPlaques(targetCount, preset, settings) {
    let attempts = 0;
    let count = 0;
    const maxAttempts = targetCount * 14;

    while (count < targetCount && attempts < maxAttempts) {
      attempts++;
      const z = (Math.random() - 0.5) * 10.2;
      const hw = partHalfWidth(z);
      const p = this._samplePartPosition(hw * 0.92, false);

      const isRare = count < Math.max(4, Math.floor(targetCount * 0.15));
      const sizeScale = isRare
        ? 0.22 + Math.random() * 0.17
        : 0.11 + Math.random() * (0.10 + settings.flakeSize * 0.09);
      const minSpacing = 0.14 + sizeScale * 0.36;

      // Minimum-distance Poisson spacing so every plaque has a crisp readable silhouette
      let tooClose = false;
      for (const existing of this.plaques) {
        const dx = existing.x - p.x;
        const dz = existing.z - p.z;
        const need = Math.max(minSpacing, 0.14 + existing.sizeScale * 0.36);
        if (dx * dx + dz * dz < need * need) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;

      const sizeMm = Number((sizeScale * 10.4).toFixed(1));
      const geo = this.plaqueGeos[count % this.plaqueGeos.length];
      const mat = new THREE.MeshStandardMaterial({
        color: this._flakeColor(settings.flakeColor + (isRare ? 0.16 : 0.02), 'plaque'),
        roughness: isRare ? 0.56 : 0.80,
        metalness: 0.01,
        transparent: true,
        opacity: isRare ? 0.93 : 0.87,
      });

      const mesh = new THREE.Mesh(geo, mat);
      const qNorm = new THREE.Quaternion().setFromUnitVectors(this._up, p.normal);
      const qYaw = new THREE.Quaternion().setFromAxisAngle(this._up, Math.random() * Math.PI * 2);
      const baseQuat = qNorm.clone().multiply(qYaw);

      mesh.position.set(p.x, p.y, p.z).addScaledVector(p.normal, 0.008);
      mesh.quaternion.copy(baseQuat);
      mesh.scale.set(sizeScale, isRare ? 1.25 : 0.95, sizeScale * (0.78 + Math.random() * 0.35));
      mesh.castShadow = true;
      mesh.receiveShadow = true;

      this.scalp.addPlaqueShadow(p.x, p.z, 0.09 + sizeScale * 0.24);

      this.plaquesGroup.add(mesh);
      this.plaques.push({
        id: `plaque_${count}`,
        mesh,
        x: p.x,
        y: p.y,
        z: p.z,
        normal: p.normal.clone(),
        baseQuat,
        hingeAxis: new THREE.Vector3(1, 0, 0),
        sizeScale,
        sizeMm,
        isRare,
        attached: 1.0,
        liftAngle: 0,
        hardness: (isRare ? 0.92 : 0.62) * (0.5 + settings.hardness * 0.7),
        removed: false,
        colorHex: mat.color.getHex(),
      });
      count++;
    }
  }

  getRemainingCount() {
    let n = 0;
    for (const f of this.fineItems) if (!f.removed) n++;
    for (const c of this.clumpItems) if (!c.removed) n++;
    for (const s of this.sleeveItems) if (!s.removed) n++;
    for (const p of this.plaques) if (!p.removed) n++;
    return n;
  }

  _hideInstance(mesh, index) {
    this._dummy.position.set(0, -50, 0);
    this._dummy.scale.set(0, 0, 0);
    this._dummy.updateMatrix();
    mesh.setMatrixAt(index, this._dummy.matrix);
    mesh.instanceMatrix.needsUpdate = true;
  }

  spawnDustMotes(worldPos, count = 3) {
    for (let i = 0; i < count; i++) {
      if (this.dustMotes.length > 50) {
        const old = this.dustMotes.shift();
        this.dustGroup.remove(old.mesh);
        old.mesh.material.dispose();
      }
      const mat = new THREE.MeshBasicMaterial({
        color: 0xfaf7ef,
        transparent: true,
        opacity: 0.75,
        depthWrite: false,
      });
      const m = new THREE.Mesh(this._dustGeo, mat);
      m.position.set(
        worldPos.x + (Math.random() - 0.5) * 0.35,
        worldPos.y + 0.08 + Math.random() * 0.12,
        worldPos.z + (Math.random() - 0.5) * 0.35
      );
      this.dustGroup.add(m);
      this.dustMotes.push({
        mesh: m,
        mat,
        vx: (Math.random() - 0.5) * 0.8,
        vy: 0.6 + Math.random() * 0.7,
        vz: (Math.random() - 0.5) * 0.8,
        life: 0,
      });
    }
  }

  spawnLooseDebris(worldPos, count = 1, colorHex = 0xf4ecd8, scale = 0.085) {
    for (let i = 0; i < count; i++) {
      if (this.looseItems.length > 150) {
        const old = this.looseItems.shift();
        this.looseGroup.remove(old.mesh);
        old.mesh.material.dispose();
      }
      const m = new THREE.Mesh(
        this.fineGeo,
        new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.85 })
      );
      const jitterX = (Math.random() - 0.5) * 0.55;
      const jitterZ = (Math.random() - 0.5) * 0.55;
      const sx = worldPos.x + jitterX;
      const sz = worldPos.z + jitterZ;
      m.position.set(sx, worldPos.y + 0.25 + Math.random() * 0.2, sz);
      m.scale.set(scale, 1, scale * (0.7 + Math.random() * 0.5));
      m.rotation.set(Math.random() * 2, Math.random() * 6, Math.random() * 2);

      const distPart = Math.abs(sx - partCenterX(sz));
      const restOffset = distPart > 0.85 ? 0.16 + Math.random() * 0.14 : 0.032;

      this.looseGroup.add(m);
      this.looseItems.push({
        mesh: m,
        vx: (Math.random() - 0.5) * 1.4,
        vy: 0.8 + Math.random() * 0.9,
        vz: (Math.random() - 0.5) * 1.4,
        restOffset,
        settled: false,
      });
    }
  }

  updateLoose(dt) {
    for (const d of this.looseItems) {
      if (d.settled) continue;
      d.vy -= 7.5 * dt;
      d.mesh.position.x += d.vx * dt;
      d.mesh.position.y += d.vy * dt;
      d.mesh.position.z += d.vz * dt;
      d.mesh.rotation.x += 4.5 * dt;
      d.mesh.rotation.z += 3.2 * dt;

      const floorY = getScalpHeight(d.mesh.position.x, d.mesh.position.z) + d.restOffset;
      if (d.mesh.position.y <= floorY) {
        d.mesh.position.y = floorY;
        d.settled = true;
      }
    }

    for (let i = this.dustMotes.length - 1; i >= 0; i--) {
      const m = this.dustMotes[i];
      m.life += dt * 1.8;
      m.mesh.position.x += m.vx * dt;
      m.mesh.position.y += m.vy * dt;
      m.mesh.position.z += m.vz * dt;
      m.vy -= 1.1 * dt;
      m.mat.opacity = Math.max(0, 0.75 * (1 - m.life));
      if (m.life >= 1) {
        this.dustGroup.remove(m.mesh);
        m.mat.dispose();
        this.dustMotes.splice(i, 1);
      }
    }
  }

  _disposePlaque(p) {
    if (!p || !p.mesh) return;
    this.plaquesGroup.remove(p.mesh);
    p.mesh.material?.dispose();
  }

  scrapeArea(worldPos, radius, power, speed, softness, toolType, captureChance = 0.72, dragDir = null) {
    const r2 = radius * radius;
    const softFactor = 1.0 + softness * 0.85;
    const captured = [];
    const scattered = [];
    const removed = [];
    let shattered = 0;

    const processInstanced = (items, mesh, kind) => {
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        if (it.removed) continue;
        const dx = it.x - worldPos.x;
        const dz = it.z - worldPos.z;
        if (dx * dx + dz * dz > r2) continue;

        const ease = (power * softFactor) / Math.max(0.25, it.adhesion);
        if (ease > 0.72 || Math.random() < ease * 0.5) {
          it.removed = true;
          this._hideInstance(mesh, i);
          const col = kind === 'fine' ? 0xfbf8f0 : 0xf4e3bd;
          const entry = { kind, sizeMm: kind === 'fine' ? 1.1 : 1.9, colorHex: col };
          removed.push(entry);

          if (Math.random() > captureChance) {
            scattered.push(entry);
            this.spawnLooseDebris(new THREE.Vector3(it.x, it.y, it.z), 1, col, kind === 'fine' ? 0.065 : 0.095);
          } else {
            captured.push(entry);
          }
          if (kind !== 'fine' && Math.random() < 0.25) {
            this.scalp.cleanOilAt(it.x, it.z, 0.45, 0.22);
          }
        }
      }
    };

    processInstanced(this.fineItems, this.fineMesh, 'fine');
    processInstanced(this.clumpItems, this.clumpMesh, 'clump');
    if (power > 0.75) {
      processInstanced(this.sleeveItems, this.sleeveMesh, 'sleeve');
    }

    for (const p of this.plaques) {
      if (p.removed) continue;
      const dx = p.x - worldPos.x;
      const dz = p.z - worldPos.z;
      if (dx * dx + dz * dz > r2) continue;

      if (dragDir && dragDir.lengthSq() > 0.001) {
        const perp = new THREE.Vector3(-dragDir.z, 0, dragDir.x).normalize();
        const inv = p.baseQuat.clone().invert();
        p.hingeAxis.copy(perp).applyQuaternion(inv).normalize();
      }

      const liftStep = (power * softFactor * 0.34) / Math.max(0.35, p.hardness);
      p.attached -= liftStep;
      p.liftAngle = Math.min(1.05, (1.0 - Math.max(0, p.attached)) * 1.05);
      this._applyPlaqueTransform(p);

      if (p.attached <= 0) {
        p.removed = true;
        this._disposePlaque(p);
        this.scalp.clearPlaqueShadow(p.x, p.z, 0.12 + p.sizeScale * 0.24);
        this.scalp.addRednessSpot(p.x, p.z, 0.20 + p.sizeScale * 0.34, 0.38);
        this.spawnDustMotes(new THREE.Vector3(p.x, p.y, p.z), 4);

        const tooViolent = speed > 6.5 && softness < 0.35 && toolType === 'comb' && Math.random() < 0.35;
        if (tooViolent) {
          shattered++;
          this.spawnLooseDebris(new THREE.Vector3(p.x, p.y, p.z), 3, p.colorHex, 0.105);
        } else {
          const entry = { kind: 'plaque', sizeMm: p.sizeMm, intact: true, colorHex: p.colorHex };
          captured.push(entry);
          removed.push(entry);
        }
      }
    }

    if (removed.length > 0 && Math.random() < 0.45) {
      this.spawnDustMotes(worldPos, 2);
    }

    return { captured, scattered, removed, shattered };
  }

  _applyPlaqueTransform(p) {
    const qLift = new THREE.Quaternion().setFromAxisAngle(p.hingeAxis, p.liftAngle);
    p.mesh.quaternion.copy(p.baseQuat).multiply(qLift);
    p.mesh.position.set(p.x, p.y, p.z).addScaledVector(p.normal, 0.016 + p.liftAngle * 0.13);
  }

  findNearestPlaque(worldPos, maxDist = 0.75) {
    let best = null;
    let bestD2 = maxDist * maxDist;
    for (const p of this.plaques) {
      if (p.removed) continue;
      const dx = p.x - worldPos.x;
      const dz = p.z - worldPos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2) {
        bestD2 = d2;
        best = p;
      }
    }
    return best;
  }

  peelPlaqueStep(plaque, pullDist, speed, softness, pullDir = null) {
    if (!plaque || plaque.removed) return null;
    if (pullDir && pullDir.lengthSq() > 0.001) {
      const perp = new THREE.Vector3(-pullDir.z, 0, pullDir.x).normalize();
      const inv = plaque.baseQuat.clone().invert();
      plaque.hingeAxis.copy(perp).applyQuaternion(inv).normalize();
    }
    const progress = THREE.MathUtils.clamp(pullDist / (0.65 + plaque.sizeScale * 0.55), 0, 1);
    plaque.attached = Math.max(0, 1 - progress);
    plaque.liftAngle = progress * 1.18;
    this._applyPlaqueTransform(plaque);

    const snapLimit = (4.8 + softness * 5.0) / Math.max(0.5, plaque.hardness);
    if (speed > snapLimit && progress > 0.18 && progress < 0.88) {
      plaque.removed = true;
      this._disposePlaque(plaque);
      this.scalp.clearPlaqueShadow(plaque.x, plaque.z, 0.2);
      this.scalp.addRednessSpot(plaque.x, plaque.z, 0.24, 0.4);
      this.spawnLooseDebris(new THREE.Vector3(plaque.x, plaque.y, plaque.z), 3, plaque.colorHex, 0.105);
      return { status: 'shattered', plaque };
    }

    if (progress >= 0.98) {
      plaque.removed = true;
      const snapshot = {
        sizeMm: plaque.sizeMm,
        colorHex: plaque.colorHex,
        geometry: plaque.mesh.geometry,
        scale: plaque.mesh.scale.clone(),
      };
      this._disposePlaque(plaque);
      this.scalp.clearPlaqueShadow(plaque.x, plaque.z, 0.35);
      this.scalp.addRednessSpot(plaque.x, plaque.z, 0.42, 0.42);
      this.spawnDustMotes(new THREE.Vector3(plaque.x, plaque.y, plaque.z), 3);
      return { status: 'intact', plaque: snapshot };
    }

    return { status: 'peeling', progress };
  }

  vacuumArea(worldPos, radius, power, softness) {
    const r2 = radius * radius;
    const sucked = [];

    const pullInstanced = (items, mesh, kind) => {
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        if (it.removed) continue;
        const dx = it.x - worldPos.x;
        const dz = it.z - worldPos.z;
        if (dx * dx + dz * dz > r2) continue;
        const threshold = kind === 'fine' ? 0.35 : 0.72;
        if (power * (1 + softness * 0.6) > threshold * it.adhesion) {
          it.removed = true;
          this._hideInstance(mesh, i);
          sucked.push({
            x: it.x,
            y: it.y,
            z: it.z,
            kind,
            sizeMm: kind === 'fine' ? 1.0 : 1.7,
            colorHex: kind === 'fine' ? 0xffffff : 0xf4e3bd,
          });
        }
      }
    };

    pullInstanced(this.fineItems, this.fineMesh, 'fine');
    if (power > 0.65) pullInstanced(this.clumpItems, this.clumpMesh, 'clump');
    if (power > 0.95) pullInstanced(this.sleeveItems, this.sleeveMesh, 'sleeve');

    let looseCleared = 0;
    for (let i = this.looseItems.length - 1; i >= 0; i--) {
      const d = this.looseItems[i];
      const dx = d.mesh.position.x - worldPos.x;
      const dz = d.mesh.position.z - worldPos.z;
      if (dx * dx + dz * dz <= r2 * 1.4) {
        this.looseGroup.remove(d.mesh);
        d.mesh.material.dispose();
        this.looseItems.splice(i, 1);
        looseCleared++;
      }
    }

    return { sucked, looseCleared };
  }

  sweepLooseArea(worldPos, radius) {
    const r2 = radius * radius;
    let swept = 0;
    for (let i = this.looseItems.length - 1; i >= 0; i--) {
      const d = this.looseItems[i];
      const dx = d.mesh.position.x - worldPos.x;
      const dz = d.mesh.position.z - worldPos.z;
      if (dx * dx + dz * dz <= r2) {
        this.looseGroup.remove(d.mesh);
        d.mesh.material.dispose();
        this.looseItems.splice(i, 1);
        swept++;
      }
    }

    let fineSwept = 0;
    for (let i = 0; i < this.fineItems.length; i++) {
      const it = this.fineItems[i];
      if (it.removed) continue;
      const dx = it.x - worldPos.x;
      const dz = it.z - worldPos.z;
      if (dx * dx + dz * dz <= r2 * 0.92 && Math.random() < 0.42) {
        it.removed = true;
        this._hideInstance(this.fineMesh, i);
        fineSwept++;
      }
    }
    this.scalp.cleanOilAt(worldPos.x, worldPos.z, radius * 0.85, 0.16);
    if (swept + fineSwept > 0) this.spawnDustMotes(worldPos, 2);
    return { swept, fineSwept };
  }

  captureStripArea(centerZ, halfLenZ, halfWidthX, zMinToCapture, zMaxToCapture, softness) {
    const captured = [];
    const cxAt = (z) => partCenterX(z);
    const minZ = Math.max(centerZ - halfLenZ, zMinToCapture);
    const maxZ = Math.min(centerZ + halfLenZ, zMaxToCapture);

    const grabInstanced = (items, mesh, kind) => {
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        if (it.removed) continue;
        if (it.z < minZ || it.z > maxZ) continue;
        if (Math.abs(it.x - cxAt(it.z)) > halfWidthX) continue;
        if (kind === 'sleeve' && softness < 0.35 && Math.random() < 0.4) continue;
        it.removed = true;
        this._hideInstance(mesh, i);
        captured.push({
          localX: it.x - cxAt(it.z),
          localZ: it.z - centerZ,
          kind,
          sizeMm: kind === 'fine' ? 1.1 : 1.8,
          colorHex: kind === 'fine' ? 0xfaf7ef : 0xf2dfb5,
        });
      }
    };

    grabInstanced(this.fineItems, this.fineMesh, 'fine');
    grabInstanced(this.clumpItems, this.clumpMesh, 'clump');
    grabInstanced(this.sleeveItems, this.sleeveMesh, 'sleeve');

    for (const p of this.plaques) {
      if (p.removed) continue;
      if (p.z < minZ || p.z > maxZ) continue;
      if (Math.abs(p.x - cxAt(p.z)) > halfWidthX) continue;
      p.removed = true;
      this._disposePlaque(p);
      this.scalp.clearPlaqueShadow(p.x, p.z, 0.3);
      this.scalp.addRednessSpot(p.x, p.z, 0.35, 0.35);
      captured.push({
        localX: p.x - cxAt(p.z),
        localZ: p.z - centerZ,
        kind: 'plaque',
        intact: true,
        sizeMm: p.sizeMm,
        sizeScale: p.sizeScale,
        colorHex: p.colorHex,
      });
    }

    return captured;
  }
}
