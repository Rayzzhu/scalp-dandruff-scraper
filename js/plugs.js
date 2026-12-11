import * as THREE from '../vendor/three.module.min.js';
import { getFaceZ, getFaceNormal } from './face.js';
import { FACE_AMOUNT_COUNTS } from './state.js';

function createKeratinPlugGeo() {
  // Lathe profile along Y: buried bulbous base (-0.18) -> narrow pore neck (-0.01) -> oxidized tip (+0.024)
  const pts = [
    new THREE.Vector2(0.002, -0.185),
    new THREE.Vector2(0.036, -0.155),
    new THREE.Vector2(0.044, -0.105),
    new THREE.Vector2(0.034, -0.055),
    new THREE.Vector2(0.025, -0.012),
    new THREE.Vector2(0.027, 0.008),
    new THREE.Vector2(0.018, 0.023),
    new THREE.Vector2(0.001, 0.026),
  ];
  const geo = new THREE.LatheGeometry(pts, 9);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    // Dark oxidized head above skin (-0.004..+0.026), creamy yellow-ivory root below
    const tipT = THREE.MathUtils.clamp((y + 0.008) / 0.026, 0, 1);
    const r = THREE.MathUtils.lerp(0.98, 0.24, tipT);
    const g = THREE.MathUtils.lerp(0.90, 0.17, tipT);
    const b = THREE.MathUtils.lerp(0.68, 0.13, tipT);
    colors[i * 3] = r;
    colors[i * 3 + 1] = g;
    colors[i * 3 + 2] = b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

export class PlugSystem {
  constructor(face) {
    this.face = face;
    this.group = new THREE.Group();
    this.pimplesGroup = new THREE.Group();
    this.looseGroup = new THREE.Group();
    this.burstGroup = new THREE.Group();
    this.group.add(this.pimplesGroup, this.looseGroup, this.burstGroup);

    this.plugGeo = createKeratinPlugGeo();
    this.plugMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.42,
      metalness: 0.0,
      clearcoat: 0.18,
    });
    this.plugMesh = null;

    this.hairGeo = new THREE.CylinderGeometry(0.004, 0.008, 0.11, 4);
    this.hairGeo.translate(0, 0.055, 0);
    this.hairMat = new THREE.MeshStandardMaterial({ color: 0x1b1410, roughness: 0.55 });
    this.plugHairMesh = null;
    this.hairPlugIndices = [];

    this.domeGeo = new THREE.SphereGeometry(0.145, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55);
    this.pusGeo = new THREE.SphereGeometry(0.062, 10, 8);
    this.looseGeo = new THREE.CapsuleGeometry(0.026, 0.085, 4, 7);
    this.burstGeo = new THREE.SphereGeometry(0.016, 6, 5);

    this.plugs = [];
    this.pimples = [];
    this.looseItems = [];
    this.burstParticles = [];

    this._dummy = new THREE.Object3D();
    this._up = new THREE.Vector3(0, 1, 0);
    this._q = new THREE.Quaternion();
  }

  clear() {
    if (this.plugMesh) {
      this.group.remove(this.plugMesh);
      this.plugMesh.dispose();
      this.plugMesh = null;
    }
    if (this.plugHairMesh) {
      this.group.remove(this.plugHairMesh);
      this.plugHairMesh.dispose();
      this.plugHairMesh = null;
    }
    while (this.pimplesGroup.children.length > 0) {
      const m = this.pimplesGroup.children[0];
      this.pimplesGroup.remove(m);
      if (m.userData.domeMat) m.userData.domeMat.dispose();
      if (m.userData.pusMat) m.userData.pusMat.dispose();
    }
    while (this.looseGroup.children.length > 0) {
      const m = this.looseGroup.children[0];
      this.looseGroup.remove(m);
      m.material?.dispose();
    }
    while (this.burstGroup.children.length > 0) {
      const m = this.burstGroup.children[0];
      this.burstGroup.remove(m);
      m.material?.dispose();
    }

    this.plugs = [];
    this.pimples = [];
    this.looseItems = [];
    this.burstParticles = [];
    this.hairPlugIndices = [];
  }

  _isForbiddenZone(x, y) {
    // Skip closed eyelids, nostrils, lips, and outer hairline
    if (Math.abs(x) > 0.95 && Math.abs(x) < 3.05 && y > -2.02 && y < -1.08) return true;
    if (Math.abs(x) < 1.38 && y > -5.52 && y < -4.62) return true;
    if (Math.abs(x) > 0.28 && Math.abs(x) < 0.85 && y > -4.25 && y < -3.78) return true;
    if (y > 0.72 || y < -6.65 || Math.abs(x) > 4.65) return true;
    return false;
  }

  _samplePlugPos(kind, existing) {
    for (let tries = 0; tries < 28; tries++) {
      let x;
      let y;
      if (kind === 'blackhead' || kind === 'deepPlug') {
        const zone = Math.random();
        if (zone < 0.48) {
          // Nose tip & lower dorsum
          x = (Math.random() - 0.5) * 1.95;
          y = -3.86 + Math.random() * 1.32;
        } else if (zone < 0.76) {
          // Nose wings / alar creases
          const side = Math.random() < 0.5 ? -1 : 1;
          x = side * (0.72 + Math.random() * 0.96);
          y = -3.88 + Math.random() * 1.05;
        } else {
          // Upper bridge / glabella
          x = (Math.random() - 0.5) * 1.35;
          y = -2.65 + Math.random() * 1.45;
        }
      } else if (kind === 'filament') {
        const zone = Math.random();
        if (zone < 0.52) {
          x = (Math.random() - 0.5) * 2.75;
          y = -3.9 + Math.random() * 2.25;
        } else if (zone < 0.8) {
          const side = Math.random() < 0.5 ? -1 : 1;
          x = side * (1.45 + Math.random() * 1.55);
          y = -3.95 + Math.random() * 1.65;
        } else {
          x = (Math.random() - 0.5) * 1.85;
          y = -6.38 + Math.random() * 0.78;
        }
      } else {
        // Pimple zones: inner cheeks, nasal wing margins, central forehead, chin (visible in mobile portrait too!)
        const zone = Math.random();
        if (zone < 0.44) {
          const side = Math.random() < 0.5 ? -1 : 1;
          x = side * (1.25 + Math.random() * 1.45);
          y = -4.25 + Math.random() * 1.85;
        } else if (zone < 0.72) {
          x = (Math.random() - 0.5) * 3.1;
          y = -0.5 + Math.random() * 0.95;
        } else if (zone < 0.88) {
          x = (Math.random() - 0.5) * 1.7;
          y = -6.25 + Math.random() * 0.72;
        } else {
          const side = Math.random() < 0.5 ? -1 : 1;
          x = side * (0.98 + Math.random() * 0.48);
          y = -3.75 + Math.random() * 0.85;
        }
      }

      if (this._isForbiddenZone(x, y)) continue;
      const minD = kind === 'pimple' ? 0.52 : kind === 'deepPlug' ? 0.24 : 0.14;
      let clear = true;
      for (let i = existing.length - 1; i >= Math.max(0, existing.length - 48); i--) {
        const o = existing[i];
        if (Math.hypot(x - o.x, y - o.y) < minD) {
          clear = false;
          break;
        }
      }
      if (clear) return { x, y };
    }
    return null;
  }

  generate(preset, amountId, settings) {
    this.clear();

    const baseTotal = FACE_AMOUNT_COUNTS[amountId] || 220;
    const mult = settings.amountMultiplier * (settings.quality === 'light' ? 0.72 : 1.0);
    const total = Math.max(60, Math.round(baseTotal * mult));

    const pimpleRatio = preset.pimpleRatio ?? 0.14;
    const deepRatio = 0.08 + (preset.flakeSize || 0.5) * 0.06;
    const bhRatio = preset.blackheadRatio ?? 0.46;

    const pimpleTarget = Math.max(8, Math.min(34, Math.round(total * pimpleRatio)));
    const plugTarget = Math.max(48, total - pimpleTarget);
    const deepCount = Math.max(6, Math.round(plugTarget * deepRatio));
    const bhCount = Math.max(18, Math.round(plugTarget * bhRatio));
    const filamentCount = Math.max(12, plugTarget - deepCount - bhCount);

    const plugEntries = [];
    const pushPlug = (kind) => {
      const p = this._samplePlugPos(kind, plugEntries);
      if (!p) return;
      const z = getFaceZ(p.x, p.y);
      const normal = getFaceNormal(p.x, p.y);

      const isDeep = kind === 'deepPlug';
      const isBh = kind === 'blackhead';
      const radiusScale = isDeep
        ? 1.1 + Math.random() * 0.45
        : isBh
          ? 0.78 + Math.random() * 0.42
          : 0.55 + Math.random() * 0.32;
      const lenScale = isDeep
        ? 1.25 + Math.random() * 0.55
        : isBh
          ? 0.88 + Math.random() * 0.42
          : 0.65 + Math.random() * 0.3;

      const darkness = preset.plugDarkness ?? 0.65;
      const col = new THREE.Color();
      if (isBh || isDeep) {
        col.setRGB(
          THREE.MathUtils.lerp(1.0, 0.84, darkness * 0.45) + (Math.random() - 0.5) * 0.06,
          THREE.MathUtils.lerp(0.95, 0.78, darkness * 0.45) + (Math.random() - 0.5) * 0.05,
          THREE.MathUtils.lerp(0.84, 0.62, darkness * 0.45) + (Math.random() - 0.5) * 0.05
        );
      } else {
        col.setRGB(1.02, 0.96, 0.82);
      }

      const sizeMm = Number((lenScale * (isDeep ? 2.4 : isBh ? 1.55 : 0.95)).toFixed(1));
      const hasHair = isDeep && Math.random() < 0.32;

      plugEntries.push({
        index: plugEntries.length,
        kind,
        x: p.x,
        y: p.y,
        z,
        normal,
        radiusScale,
        lenScale,
        extrude: 0,
        adhesion: isDeep ? 0.78 + settings.hardness * 0.32 : isBh ? 0.52 + settings.hardness * 0.25 : 0.34,
        requiredPull: 0.22 + lenScale * 0.14,
        sizeMm,
        hasHair,
        colorHex: isBh || isDeep ? 0xecd28e : 0xf4e8be,
        instanceColor: col,
        removed: false,
        intact: true,
        snapped: false,
      });
    };

    for (let i = 0; i < deepCount; i++) pushPlug('deepPlug');
    for (let i = 0; i < bhCount; i++) pushPlug('blackhead');
    for (let i = 0; i < filamentCount; i++) pushPlug('filament');

    this.plugs = plugEntries;
    if (plugEntries.length > 0) {
      this.plugMesh = new THREE.InstancedMesh(this.plugGeo, this.plugMat, plugEntries.length);
      this.plugMesh.castShadow = false;
      this.plugMesh.receiveShadow = true;

      for (let i = 0; i < plugEntries.length; i++) {
        const it = plugEntries[i];
        this._updatePlugMatrix(it);
        this.plugMesh.setColorAt(i, it.instanceColor);
        if (it.hasHair) {
          this.hairPlugIndices.push(i);
        }
      }
      this.plugMesh.instanceMatrix.needsUpdate = true;
      if (this.plugMesh.instanceColor) this.plugMesh.instanceColor.needsUpdate = true;
      this.group.add(this.plugMesh);

      if (this.hairPlugIndices.length > 0) {
        this.plugHairMesh = new THREE.InstancedMesh(this.hairGeo, this.hairMat, this.hairPlugIndices.length);
        for (let hi = 0; hi < this.hairPlugIndices.length; hi++) {
          const it = this.plugs[this.hairPlugIndices[hi]];
          it.hairSlot = hi;
          this._updatePlugHairMatrix(it);
        }
        this.plugHairMesh.instanceMatrix.needsUpdate = true;
        this.group.add(this.plugHairMesh);
      }
    }

    // Raised 3D whitehead pimples with painted inflammatory halos
    const pimpleCoords = [];
    for (let i = 0; i < pimpleTarget; i++) {
      const p = this._samplePlugPos('pimple', pimpleCoords);
      if (!p) break;
      pimpleCoords.push(p);
      const z = getFaceZ(p.x, p.y);
      const normal = getFaceNormal(p.x, p.y);

      const scale = 0.72 + Math.random() * 0.55;
      const ripe = Math.random() > 0.18;
      const sizeMm = Number((scale * 2.2).toFixed(1));

      const domeMat = new THREE.MeshPhysicalMaterial({
        color: ripe ? 0xde827b : 0xd99087,
        roughness: 0.38,
        clearcoat: 0.35,
      });
      const pusMat = new THREE.MeshPhysicalMaterial({
        color: 0xf7efd2,
        emissive: 0x3a321a,
        emissiveIntensity: 0.12,
        roughness: 0.25,
        clearcoat: 0.45,
      });

      const root = new THREE.Group();
      root.position.set(p.x, p.y, z).addScaledVector(normal, -0.015);
      this._q.setFromUnitVectors(this._up, normal);
      root.quaternion.copy(this._q);
      root.scale.set(scale, scale * 0.75, scale);

      const dome = new THREE.Mesh(this.domeGeo, domeMat);
      dome.scale.set(1.0, 0.85, 1.0);
      dome.castShadow = false;
      dome.receiveShadow = true;

      const pus = new THREE.Mesh(this.pusGeo, pusMat);
      pus.position.set(0, 0.068, 0);
      pus.scale.set(ripe ? 1.0 : 0.65, ripe ? 0.85 : 0.5, ripe ? 1.0 : 0.65);

      root.add(dome, pus);
      root.userData.domeMat = domeMat;
      root.userData.pusMat = pusMat;
      this.pimplesGroup.add(root);
      this.face.addPimpleHalo(p.x, p.y, 0.32 * scale, 0.62);

      this.pimples.push({
        index: this.pimples.length,
        kind: 'pimple',
        x: p.x,
        y: p.y,
        z,
        normal,
        scale,
        sizeMm,
        ripe,
        pressure: 0,
        popped: false,
        deflating: false,
        deflateT: 0,
        group: root,
        dome,
        pus,
        posVec: new THREE.Vector3(p.x, p.y, z),
      });
    }

    return this.getRemainingCount();
  }

  _updatePlugMatrix(it) {
    if (!this.plugMesh) return;
    if (it.removed) {
      this._dummy.position.set(0, 0, -50);
      this._dummy.scale.set(0, 0, 0);
      this._dummy.updateMatrix();
      this.plugMesh.setMatrixAt(it.index, this._dummy.matrix);
      this.plugMesh.instanceMatrix.needsUpdate = true;
      if (it.hairSlot !== undefined && this.plugHairMesh) {
        this.plugHairMesh.setMatrixAt(it.hairSlot, this._dummy.matrix);
        this.plugHairMesh.instanceMatrix.needsUpdate = true;
      }
      return;
    }

    const slide = it.extrude * 0.21 * it.lenScale;
    this._q.setFromUnitVectors(this._up, it.normal);
    this._dummy.position.set(it.x, it.y, it.z).addScaledVector(it.normal, slide);
    this._dummy.quaternion.copy(this._q);
    this._dummy.scale.set(it.radiusScale, it.lenScale, it.radiusScale);
    this._dummy.updateMatrix();
    this.plugMesh.setMatrixAt(it.index, this._dummy.matrix);
    this.plugMesh.instanceMatrix.needsUpdate = true;

    if (it.hairSlot !== undefined && this.plugHairMesh) {
      this._updatePlugHairMatrix(it);
    }
  }

  _updatePlugHairMatrix(it) {
    if (!this.plugHairMesh || it.hairSlot === undefined) return;
    if (it.removed) {
      this._dummy.position.set(0, 0, -50);
      this._dummy.scale.set(0, 0, 0);
      this._dummy.updateMatrix();
      this.plugHairMesh.setMatrixAt(it.hairSlot, this._dummy.matrix);
      this.plugHairMesh.instanceMatrix.needsUpdate = true;
      return;
    }
    const slide = (it.extrude * 0.21 + 0.022) * it.lenScale;
    this._q.setFromUnitVectors(this._up, it.normal);
    this._dummy.position.set(it.x, it.y, it.z).addScaledVector(it.normal, slide);
    this._dummy.quaternion.copy(this._q);
    this._dummy.rotateX(0.18);
    this._dummy.scale.setScalar(1.0);
    this._dummy.updateMatrix();
    this.plugHairMesh.setMatrixAt(it.hairSlot, this._dummy.matrix);
    this.plugHairMesh.instanceMatrix.needsUpdate = true;
  }

  getRemainingCount() {
    let count = 0;
    for (const p of this.plugs) if (!p.removed) count++;
    for (const m of this.pimples) if (!m.popped) count++;
    return count;
  }

  spawnLoosePlug(it) {
    if (this.looseItems.length > 90) {
      const old = this.looseItems.shift();
      this.looseGroup.remove(old.mesh);
      old.mesh.material?.dispose();
    }
    const mat = new THREE.MeshStandardMaterial({
      color: it.colorHex || 0xf3e4b2,
      roughness: 0.42,
    });
    const m = new THREE.Mesh(this.looseGeo, mat);
    const tang = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, 0).normalize();
    m.position.set(it.x, it.y, it.z)
      .addScaledVector(it.normal, 0.045)
      .addScaledVector(tang, 0.05);
    m.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    const sc = it.kind === 'pimple' ? 1.15 : Math.max(0.6, (it.lenScale || 0.9) * 0.8);
    m.scale.setScalar(sc);
    this.looseGroup.add(m);
    this.looseItems.push({
      mesh: m,
      x: it.x,
      y: it.y,
      kind: it.kind,
      sizeMm: it.sizeMm || 1.2,
      colorHex: it.colorHex || 0xf3e4b2,
      removed: false,
    });
  }

  _spawnBurst(it) {
    for (let i = 0; i < 6; i++) {
      if (this.burstParticles.length > 48) {
        const old = this.burstParticles.shift();
        this.burstGroup.remove(old.mesh);
        old.mesh.material?.dispose();
      }
      const mat = new THREE.MeshBasicMaterial({
        color: 0xfbf4dc,
        transparent: true,
        opacity: 0.88,
      });
      const m = new THREE.Mesh(this.burstGeo, mat);
      m.position.set(it.x, it.y, it.z).addScaledVector(it.normal, 0.06);
      const vel = it.normal.clone().multiplyScalar(0.9 + Math.random() * 0.9);
      vel.x += (Math.random() - 0.5) * 1.1;
      vel.y += (Math.random() - 0.5) * 1.1;
      this.burstGroup.add(m);
      this.burstParticles.push({ mesh: m, mat, vel, age: 0 });
    }
  }

  squeezeArea(point, radius, power, softness, mode = 'extractor', captureChance = 0.65) {
    const r2 = radius * radius;
    const removed = [];
    const captured = [];
    let poppedPimples = 0;
    const softBonus = 0.58 + softness * 0.82;

    for (const it of this.plugs) {
      if (it.removed) continue;
      const dx = it.x - point.x;
      const dy = it.y - point.y;
      const d2 = dx * dx + dy * dy;
      if (d2 > r2) continue;

      const distFactor = 1.0 - Math.sqrt(d2) / radius;
      const step = (0.36 + power * 0.42) * softBonus * (0.45 + 0.55 * distFactor) * (1.28 - it.adhesion * 0.45);
      it.extrude = Math.min(1.05, it.extrude + step);
      this._updatePlugMatrix(it);

      if (it.extrude >= 0.92) {
        it.removed = true;
        this._updatePlugMatrix(it);
        this.face.addEmptyPore(it.x, it.y, 0.068 * it.radiusScale);
        const rec = {
          kind: it.kind,
          sizeMm: it.sizeMm,
          intact: true,
          colorHex: it.colorHex,
        };
        removed.push(rec);
        if (Math.random() < captureChance) {
          captured.push(rec);
        } else {
          this.spawnLoosePlug(it);
        }
      }
    }

    for (const m of this.pimples) {
      if (m.popped) continue;
      const dx = m.x - point.x;
      const dy = m.y - point.y;
      const d2 = dx * dx + dy * dy;
      if (d2 > r2 * 1.15) continue;

      const step = (0.42 + power * 0.46) * (0.65 + softness * 0.55);
      m.pressure = Math.min(1.05, m.pressure + step);
      m.pus.scale.setScalar((m.ripe ? 1.0 : 0.68) * (1.0 + m.pressure * 0.34));

      if (m.pressure >= 1.0) {
        m.popped = true;
        m.deflating = true;
        m.deflateT = 0;
        m.pus.visible = false;
        this.face.clearHaloAt(m.x, m.y, 0.36 * m.scale);
        this.face.addRednessSpot(m.x, m.y, 0.24 * m.scale, 0.38);
        this._spawnBurst(m);

        const rec = {
          kind: 'pimple',
          sizeMm: m.sizeMm,
          intact: true,
          colorHex: 0xf7efd2,
        };
        removed.push(rec);
        poppedPimples += 1;
        if (Math.random() < captureChance) {
          captured.push(rec);
        } else {
          this.spawnLoosePlug({
            x: m.x,
            y: m.y,
            z: m.z,
            normal: m.normal,
            kind: 'pimple',
            sizeMm: m.sizeMm,
            colorHex: 0xf7efd2,
          });
        }
      }
    }

    return { removed, captured, poppedPimples, brokeOff: 0 };
  }

  findNearestPullable(point, maxRadius = 0.72) {
    let best = null;
    let bestScore = Infinity;
    for (const it of this.plugs) {
      if (it.removed) continue;
      const d = Math.hypot(it.x - point.x, it.y - point.y, it.z - point.z);
      if (d > maxRadius) continue;
      // Prioritize deep plugs and already protruding blackheads
      const bias = it.extrude > 0.2 ? -0.18 : it.kind === 'deepPlug' ? -0.12 : 0;
      if (d + bias < bestScore) {
        bestScore = d + bias;
        best = it;
      }
    }
    return best;
  }

  pullPlugStep(item, pullDist, speed, softness) {
    if (!item || item.removed) return null;

    const progress = THREE.MathUtils.clamp(pullDist / item.requiredPull, 0, 1);
    item.extrude = Math.max(item.extrude, progress);
    this._updatePlugMatrix(item);

    // Pulling too fast before unsoftened plug clears pore causes snap!
    const snapSpeed = 3.2 + softness * 5.8 + (item.kind === 'deepPlug' ? 0.6 : 0);
    if (progress > 0.24 && progress < 0.88 && speed > snapSpeed) {
      item.removed = true;
      item.intact = false;
      item.snapped = true;
      this._updatePlugMatrix(item);
      this.face.addEmptyPore(item.x, item.y, 0.055 * item.radiusScale);
      return { status: 'shattered', plug: item };
    }

    if (progress >= 0.88) {
      item.removed = true;
      item.intact = true;
      this._updatePlugMatrix(item);
      this.face.addEmptyPore(item.x, item.y, 0.072 * item.radiusScale);
      return { status: 'intact', plug: item };
    }

    return { status: 'pulling', progress };
  }

  vacuumArea(point, radius, power, softness) {
    const r2 = radius * radius;
    const sucked = [];
    let looseCleared = 0;

    for (const it of this.plugs) {
      if (it.removed) continue;
      const d2 = (it.x - point.x) ** 2 + (it.y - point.y) ** 2;
      if (d2 > r2) continue;

      const resist = it.kind === 'filament' ? 0.32 : it.kind === 'blackhead' ? 0.55 : 0.85;
      const pullGain = (0.14 + power * 0.26) * (0.65 + softness * 0.72) / resist;
      it.extrude = Math.min(1.05, it.extrude + pullGain);
      this._updatePlugMatrix(it);

      if (it.extrude >= 0.94) {
        it.removed = true;
        this._updatePlugMatrix(it);
        this.face.addEmptyPore(it.x, it.y, 0.062 * it.radiusScale);
        sucked.push({
          kind: it.kind,
          sizeMm: it.sizeMm,
          intact: true,
          colorHex: it.colorHex,
        });
      }
    }

    for (let i = this.looseItems.length - 1; i >= 0; i--) {
      const l = this.looseItems[i];
      if ((l.x - point.x) ** 2 + (l.y - point.y) ** 2 <= r2 * 1.3) {
        this.looseGroup.remove(l.mesh);
        l.mesh.material?.dispose();
        this.looseItems.splice(i, 1);
        looseCleared++;
      }
    }

    return { sucked, looseCleared };
  }

  wipeLooseArea(point, radius) {
    const r2 = radius * radius;
    const captured = [];
    const removed = [];

    for (let i = this.looseItems.length - 1; i >= 0; i--) {
      const l = this.looseItems[i];
      if ((l.x - point.x) ** 2 + (l.y - point.y) ** 2 <= r2) {
        captured.push({ kind: l.kind, sizeMm: l.sizeMm, colorHex: l.colorHex });
        this.looseGroup.remove(l.mesh);
        l.mesh.material?.dispose();
        this.looseItems.splice(i, 1);
      }
    }

    // Protruding blackheads >52% emerged get cleanly wiped off with the wet tissue
    for (const it of this.plugs) {
      if (it.removed || it.extrude < 0.52) continue;
      if ((it.x - point.x) ** 2 + (it.y - point.y) ** 2 <= r2 * 0.72) {
        it.removed = true;
        this._updatePlugMatrix(it);
        this.face.addEmptyPore(it.x, it.y, 0.068 * it.radiusScale);
        const rec = { kind: it.kind, sizeMm: it.sizeMm, intact: true, colorHex: it.colorHex };
        removed.push(rec);
        captured.push(rec);
      }
    }

    return { captured, removed };
  }

  captureNoseStripArea(xMin, xMax, yCutMin, yCutMax, softness) {
    const picked = [];
    const chance = Math.min(0.95, 0.62 + softness * 0.3);
    for (const it of this.plugs) {
      if (it.removed) continue;
      if (it.x < xMin || it.x > xMax || it.y < yCutMin || it.y > yCutMax) continue;
      if (it.kind === 'deepPlug' && Math.random() > chance * 0.62) continue;
      if (Math.random() > chance) continue;

      it.removed = true;
      this._updatePlugMatrix(it);
      this.face.addEmptyPore(it.x, it.y, 0.065 * it.radiusScale);

      picked.push({
        kind: it.kind,
        sizeMm: it.sizeMm,
        intact: true,
        colorHex: it.colorHex,
        localX: it.x,
        localY: it.y,
        lenScale: it.lenScale,
      });
    }
    return picked;
  }

  update(dt) {
    for (const m of this.pimples) {
      if (!m.deflating) continue;
      m.deflateT = Math.min(1, m.deflateT + dt * 2.2);
      const sy = THREE.MathUtils.lerp(0.85, 0.14, m.deflateT);
      m.dome.scale.set(1.0 + m.deflateT * 0.15, sy, 1.0 + m.deflateT * 0.15);
      if (m.deflateT >= 1) m.deflating = false;
    }

    for (let i = this.burstParticles.length - 1; i >= 0; i--) {
      const b = this.burstParticles[i];
      b.age += dt;
      b.vel.y -= dt * 2.4;
      b.mesh.position.addScaledVector(b.vel, dt);
      b.mat.opacity = Math.max(0, 0.88 * (1 - b.age * 1.9));
      if (b.age >= 0.55) {
        this.burstGroup.remove(b.mesh);
        b.mat.dispose();
        this.burstParticles.splice(i, 1);
      }
    }
  }
}
