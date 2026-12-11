import * as THREE from '../vendor/three.module.min.js';
import { FACE_AMOUNT_COUNTS } from './state.js';

function createKeratinPlugGeo() {
  // Micro keratin plug profile along Y: bulbous buried waxy root -> neck -> flush oxidized cap
  const pts = [
    new THREE.Vector2(0.002, -0.165),
    new THREE.Vector2(0.032, -0.135),
    new THREE.Vector2(0.038, -0.090),
    new THREE.Vector2(0.029, -0.045),
    new THREE.Vector2(0.022, -0.008),
    new THREE.Vector2(0.023, 0.007),
    new THREE.Vector2(0.015, 0.017),
    new THREE.Vector2(0.001, 0.020),
  ];
  const geo = new THREE.LatheGeometry(pts, 9);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    // Darker oxidized crown above pore (-0.004..+0.020), warm creamy-amber root below
    const tipT = THREE.MathUtils.clamp((y + 0.006) / 0.022, 0, 1);
    colors[i * 3] = THREE.MathUtils.lerp(0.98, 0.34, tipT);
    colors[i * 3 + 1] = THREE.MathUtils.lerp(0.89, 0.25, tipT);
    colors[i * 3 + 2] = THREE.MathUtils.lerp(0.62, 0.16, tipT);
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
      roughness: 0.44,
      metalness: 0.0,
      clearcoat: 0.2,
    });
    this.plugMesh = null;

    // Subtle low-profile dermatological papule/pustule geometries (no giant glossy balls!)
    this.domeGeo = new THREE.SphereGeometry(0.075, 12, 9, 0, Math.PI * 2, 0, Math.PI * 0.5);
    this.pusGeo = new THREE.SphereGeometry(0.026, 9, 7);
    this.looseGeo = new THREE.CapsuleGeometry(0.022, 0.072, 4, 7);
    this.burstGeo = new THREE.SphereGeometry(0.013, 6, 5);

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
  }

  _isForbiddenZone(x, y, normal) {
    // Skip eye sockets, nostrils underside, closed lips, eyebrows, outer jawline/edges
    if (Math.abs(x) > 0.85 && Math.abs(x) < 2.95 && y > -7.35 && y < -4.95) return true;
    if (Math.abs(x) < 1.85 && y > -12.65 && y < -10.45) return true;
    if (Math.abs(x) < 1.15 && y > -9.9 && y < -8.7 && normal && normal.y < -0.48) return true;
    if (y > -2.3 || y < -14.1 || Math.abs(x) > 3.65) return true;
    if (!normal || normal.z < 0.22) return true;
    return false;
  }

  _samplePlugPos(kind, existing) {
    if (!this.face.ready) return null;

    for (let tries = 0; tries < 32; tries++) {
      let x;
      let y;
      if (kind === 'blackhead' || kind === 'deepPlug') {
        const zone = Math.random();
        if (zone < 0.48) {
          // Dense hero nose tip & lower nasal bridge
          x = (Math.random() - 0.5) * 1.9 - 0.06;
          y = -9.18 + Math.random() * 1.75;
        } else if (zone < 0.78) {
          // Alar wings & alar creases (both left & right)
          const side = Math.random() < 0.5 ? -1 : 1;
          x = side * (0.85 + Math.random() * 0.92) - 0.06;
          y = -9.22 + Math.random() * 1.35;
        } else {
          // Upper nasal bridge / glabella
          x = (Math.random() - 0.5) * 1.3 - 0.06;
          y = -7.45 + Math.random() * 1.65;
        }
      } else if (kind === 'filament') {
        const zone = Math.random();
        if (zone < 0.54) {
          x = (Math.random() - 0.5) * 2.5 - 0.06;
          y = -9.2 + Math.random() * 2.5;
        } else if (zone < 0.84) {
          const side = Math.random() < 0.5 ? -1 : 1;
          x = side * (1.45 + Math.random() * 1.35) - 0.06;
          y = -9.5 + Math.random() * 1.95;
        } else {
          x = (Math.random() - 0.5) * 1.75 - 0.06;
          y = -13.9 + Math.random() * 1.1;
        }
      } else {
        // Pimples: inner cheeks, nasal-wing folds, forehead center & chin (keep nose clean for blackheads!)
        const zone = Math.random();
        if (zone < 0.48) {
          const side = Math.random() < 0.5 ? -1 : 1;
          x = side * (1.65 + Math.random() * 1.45) - 0.06;
          y = -9.9 + Math.random() * 2.25;
        } else if (zone < 0.74) {
          x = (Math.random() - 0.5) * 2.8 - 0.06;
          y = -4.65 + Math.random() * 1.45;
        } else if (zone < 0.9) {
          x = (Math.random() - 0.5) * 1.6 - 0.06;
          y = -13.85 + Math.random() * 1.05;
        } else {
          const side = Math.random() < 0.5 ? -1 : 1;
          x = side * (1.2 + Math.random() * 0.5) - 0.06;
          y = -9.15 + Math.random() * 0.95;
        }
      }

      const hit = this.face.sampleSurfacePoint(x, y);
      if (!hit || this._isForbiddenZone(hit.point.x, hit.point.y, hit.normal)) continue;
      if (kind === 'pimple' && hit.normal.z < 0.35) continue;

      const minD = kind === 'pimple' ? 0.58 : kind === 'deepPlug' ? 0.22 : 0.125;
      let clear = true;
      for (let i = existing.length - 1; i >= Math.max(0, existing.length - 54); i--) {
        const o = existing[i];
        if (Math.hypot(hit.point.x - o.x, hit.point.y - o.y) < minD) {
          clear = false;
          break;
        }
      }
      if (clear) return hit;
    }
    return null;
  }

  generate(preset, amountId, settings) {
    this.clear();
    if (!this.face.ready) return 0;

    const baseTotal = FACE_AMOUNT_COUNTS[amountId] || 320;
    const mult = settings.amountMultiplier * (settings.quality === 'light' ? 0.72 : 1.0);
    const total = Math.max(80, Math.round(baseTotal * mult));

    const pimpleTarget = Math.max(6, Math.min(22, Math.round(14 * (preset.pimpleRatio ?? 0.15) / 0.16 * settings.amountMultiplier)));
    const plugTarget = Math.max(64, total - pimpleTarget);
    const deepCount = Math.max(8, Math.round(plugTarget * (0.08 + (settings.flakeSize || 0.5) * 0.05)));
    const bhCount = Math.max(24, Math.round(plugTarget * (preset.blackheadRatio ?? 0.48)));
    const filamentCount = Math.max(16, plugTarget - deepCount - bhCount);

    const plugEntries = [];
    const pushPlug = (kind) => {
      const hit = this._samplePlugPos(kind, plugEntries);
      if (!hit) return;

      const isDeep = kind === 'deepPlug';
      const isBh = kind === 'blackhead';
      const radiusScale = isDeep
        ? 0.92 + Math.random() * 0.42
        : isBh
          ? 0.68 + Math.random() * 0.38
          : 0.48 + Math.random() * 0.28;
      const lenScale = isDeep
        ? 1.15 + Math.random() * 0.52
        : isBh
          ? 0.80 + Math.random() * 0.40
          : 0.60 + Math.random() * 0.26;

      // Natural hanakakusen palette: golden-yellow, mustard-tan, olive-brown, dark brown
      const darkness = preset.plugDarkness ?? 0.65;
      const col = new THREE.Color();
      const toneRoll = Math.random();
      if (toneRoll < 0.28 * darkness) {
        // Oxidized darker brown/olive plug
        col.setRGB(0.68 + Math.random() * 0.12, 0.56 + Math.random() * 0.10, 0.40 + Math.random() * 0.08);
      } else if (isBh || isDeep) {
        // Warm golden-amber / mustard-tan keratin plug
        col.setRGB(0.95 + Math.random() * 0.06, 0.84 + Math.random() * 0.09, 0.54 + Math.random() * 0.14);
      } else {
        // Pale creamy filament
        col.setRGB(0.99, 0.94, 0.76);
      }

      const sizeMm = Number((lenScale * (isDeep ? 2.45 : isBh ? 1.55 : 0.92)).toFixed(1));
      this.face.addPoreRimUV(hit.uv.x, hit.uv.y, 1.4 * radiusScale);

      plugEntries.push({
        index: plugEntries.length,
        kind,
        x: hit.point.x,
        y: hit.point.y,
        z: hit.point.z,
        u: hit.uv.x,
        v: hit.uv.y,
        normal: hit.normal,
        radiusScale,
        lenScale,
        extrude: 0,
        adhesion: isDeep ? 0.78 + settings.hardness * 0.32 : isBh ? 0.52 + settings.hardness * 0.25 : 0.34,
        requiredPull: 0.22 + lenScale * 0.14,
        sizeMm,
        colorHex: isBh || isDeep ? 0xead08c : 0xf4e8be,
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
      }
      this.plugMesh.instanceMatrix.needsUpdate = true;
      if (this.plugMesh.instanceColor) this.plugMesh.instanceColor.needsUpdate = true;
      this.group.add(this.plugMesh);
    }

    // Subtle skin-blended inflammatory pimples with tiny creamy whitehead tip
    const pimpleCoords = [];
    for (let i = 0; i < pimpleTarget; i++) {
      const hit = this._samplePlugPos('pimple', pimpleCoords);
      if (!hit) break;
      pimpleCoords.push({ x: hit.point.x, y: hit.point.y });

      const scale = 0.72 + Math.random() * 0.42;
      const ripe = Math.random() > 0.15;
      const sizeMm = Number((scale * 1.95).toFixed(1));

      const domeMat = new THREE.MeshPhysicalMaterial({
        color: ripe ? 0xbd7363 : 0xb87a6c,
        roughness: 0.62,
        clearcoat: 0.10,
      });
      const pusMat = new THREE.MeshPhysicalMaterial({
        color: 0xf4ecd0,
        roughness: 0.34,
        clearcoat: 0.25,
      });

      const root = new THREE.Group();
      root.position.copy(hit.point).addScaledVector(hit.normal, -0.018);
      this._q.setFromUnitVectors(this._up, hit.normal);
      root.quaternion.copy(this._q);
      root.scale.set(scale, scale * 0.36, scale);

      const dome = new THREE.Mesh(this.domeGeo, domeMat);
      dome.receiveShadow = true;

      const pus = new THREE.Mesh(this.pusGeo, pusMat);
      pus.position.set(0, 0.054, 0);
      pus.scale.set(ripe ? 1.0 : 0.65, ripe ? 0.85 : 0.5, ripe ? 1.0 : 0.65);

      root.add(dome, pus);
      root.userData.domeMat = domeMat;
      root.userData.pusMat = pusMat;
      this.pimplesGroup.add(root);
      this.face.addPimpleHaloUV(hit.uv.x, hit.uv.y, 0.015 * scale, 0.56);

      this.pimples.push({
        index: this.pimples.length,
        kind: 'pimple',
        x: hit.point.x,
        y: hit.point.y,
        z: hit.point.z,
        u: hit.uv.x,
        v: hit.uv.y,
        normal: hit.normal,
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
      return;
    }

    const slide = it.extrude * 0.185 * it.lenScale;
    this._q.setFromUnitVectors(this._up, it.normal);
    this._dummy.position.set(it.x, it.y, it.z).addScaledVector(it.normal, slide);
    this._dummy.quaternion.copy(this._q);
    this._dummy.scale.set(it.radiusScale, it.lenScale, it.radiusScale);
    this._dummy.updateMatrix();
    this.plugMesh.setMatrixAt(it.index, this._dummy.matrix);
    this.plugMesh.instanceMatrix.needsUpdate = true;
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
      .addScaledVector(it.normal, 0.04)
      .addScaledVector(tang, 0.045);
    m.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    const sc = it.kind === 'pimple' ? 1.05 : Math.max(0.58, (it.lenScale || 0.85) * 0.78);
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
        opacity: 0.85,
      });
      const m = new THREE.Mesh(this.burstGeo, mat);
      m.position.set(it.x, it.y, it.z).addScaledVector(it.normal, 0.045);
      const vel = it.normal.clone().multiplyScalar(0.85 + Math.random() * 0.85);
      vel.x += (Math.random() - 0.5) * 0.95;
      vel.y += (Math.random() - 0.5) * 0.95;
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
        this.face.addEmptyPoreUV(it.u, it.v, 2.1 * it.radiusScale);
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
        this.face.clearHaloUV(m.u, m.v, 0.017 * m.scale);
        this.face.addRednessAtUV(m.u, m.v, 0.012 * m.scale, 0.34);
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

    const snapSpeed = 3.2 + softness * 5.8 + (item.kind === 'deepPlug' ? 0.6 : 0);
    if (progress > 0.24 && progress < 0.88 && speed > snapSpeed) {
      item.removed = true;
      item.intact = false;
      item.snapped = true;
      this._updatePlugMatrix(item);
      this.face.addEmptyPoreUV(item.u, item.v, 3.2 * item.radiusScale);
      return { status: 'shattered', plug: item };
    }

    if (progress >= 0.88) {
      item.removed = true;
      item.intact = true;
      this._updatePlugMatrix(item);
      this.face.addEmptyPoreUV(item.u, item.v, 4.0 * item.radiusScale);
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
        this.face.addEmptyPoreUV(it.u, it.v, 3.6 * it.radiusScale);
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

    for (const it of this.plugs) {
      if (it.removed || it.extrude < 0.52) continue;
      if ((it.x - point.x) ** 2 + (it.y - point.y) ** 2 <= r2 * 0.72) {
        it.removed = true;
        this._updatePlugMatrix(it);
        this.face.addEmptyPoreUV(it.u, it.v, 2.1 * it.radiusScale);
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
      this.face.addEmptyPoreUV(it.u, it.v, 3.8 * it.radiusScale);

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
      b.mat.opacity = Math.max(0, 0.85 * (1 - b.age * 1.9));
      if (b.age >= 0.55) {
        this.burstGroup.remove(b.mesh);
        b.mat.dispose();
        this.burstParticles.splice(i, 1);
      }
    }
  }
}
