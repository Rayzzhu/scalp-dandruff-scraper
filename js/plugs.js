import * as THREE from '../vendor/three.module.min.js';
import { FACE_AMOUNT_COUNTS } from './state.js';

const UP = new THREE.Vector3(0, 1, 0);
const WHITE = new THREE.Color(0xffffff);
const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);
const { clamp, smoothstep, lerp } = THREE.MathUtils;

function profileGeometry(profile, segments = 10) {
  const points = profile.map(([radius, height]) => new THREE.Vector2(radius, height));
  const geo = new THREE.LatheGeometry(points, segments);
  const colors = profile.map(([, , rgb]) => new THREE.Color(rgb));
  const pos = geo.attributes.position;
  const channels = profile[0].length === 4 ? 4 : 3;
  const data = new THREE.BufferAttribute(new Float32Array(pos.count * channels), channels);
  for (let i = 0; i < pos.count; i++) {
    const c = colors[i % colors.length];
    const a = Math.atan2(pos.getZ(i), pos.getX(i));
    const asym = channels === 4 ? 0.085 * Math.sin(2 * a + 0.7) : 0;
    const r = 1 + 0.052 * Math.sin(3 * a) + 0.036 * Math.cos(5 * a) + asym;
    pos.setX(i, pos.getX(i) * r);
    pos.setZ(i, pos.getZ(i) * r * 0.89);
    data.setXYZ(i, c.r, c.g, c.b);
    if (channels === 4) data.setW(i, profile[i % colors.length][3]);
  }
  geo.setAttribute('color', data);
  geo.computeVertexNormals();
  return geo;
}

// Only the low, recessed waxy crown breaks the surface. The pale sebum neck emerges under pressure.
export function createKeratinPlugGeo(pale = false) {
  return profileGeometry([
    [0.000, -0.166, 0xfff6df],
    [0.023, -0.143, 0xffedc0],
    [0.035, -0.107, 0xf7d88d],
    [0.024, -0.063, 0xf6ce86],
    [0.020, -0.034, pale ? 0xffecb8 : 0xd0a05e],
    [0.026, -0.015, pale ? 0xdcb281 : 0xb5865e],
    [0.027, -0.005, pale ? 0xc89f79 : 0x946a49],
    [0.022,  0.000, pale ? 0xcfae89 : 0x865d40],
    [0.012,  0.0025, pale ? 0xdcc2a0 : 0x986d4c],
    [0.000,  0.0032, pale ? 0xe5ccaf : 0xa57956],
  ], 9);
}

function makeInstances(geo, material, capacity) {
  const mesh = new THREE.InstancedMesh(geo, material, capacity);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.count = 0;
  return mesh;
}

// Keep residue on a tool in a single draw call. Count all catches even if the display fills.
export class ResidueBatch {
  constructor(capacity, geometry, material) {
    this.mesh = makeInstances(geometry, material, capacity);
    this.pose = new THREE.Object3D();
    this.tint = new THREE.Color();
  }

  add(color) {
    const m = this.mesh;
    if (m.count >= m.instanceMatrix.count) return;
    this.pose.updateMatrix();
    m.setMatrixAt(m.count, this.pose.matrix);
    m.setColorAt(m.count++, this.tint.set(color));
    m.instanceMatrix.needsUpdate = m.instanceColor.needsUpdate = true;
    m.boundingBox = m.boundingSphere = null;
  }
}

export function cloneTool(model) {
  const clone = model.clone();
  // Clones share geometry/materials with the tool but own their instance buffers.
  clone.userData.dispose = () => clone.traverse((n) => {
    if (n.isInstancedMesh) n.dispose();
  });
  return clone;
}

function record(it) {
  return {
    kind: it.kind, sizeMm: it.sizeMm, intact: it.intact, isHero: !!it.isHero, colorHex: it.colorHex,
    lenScale: it.lenScale, radiusScale: it.radiusScale,
  };
}

function distanceSq(a, b) {
  return (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2;
}

export class PlugSystem {
  constructor(face) {
    this.face = face;
    this.group = new THREE.Group();
    this.darkGeo = createKeratinPlugGeo();
    this.paleGeo = createKeratinPlugGeo(true);
    this.plugMat = new THREE.MeshPhysicalMaterial({
      vertexColors: true,
      roughness: 0.52,
      clearcoat: 0.28,
      clearcoatRoughness: 0.34,
    });
    this.domeGeo = profileGeometry([
      [0.128, -0.004, 0xe3a790, 0], [0.100, 0.005, 0xd7937e, 0.14],
      [0.072, 0.015, 0xd47d6b, 0.48], [0.050, 0.026, 0xcd7766, 0.80],
      [0.028, 0.034, 0xe1aa88, 0.94], [0.022, 0.040, 0xf2d9b4, 0.98],
      [0.010, 0.043, 0xf5e2c0, 1], [0.000, 0.044, 0xf5e2c0, 1],
    ], 14);
    this.domeMat = new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.57, transparent: true, depthWrite: false,
    });
    // The lip recedes into the tiny, persistent pore painted into the skin texture.
    this.rimGeo = profileGeometry([
      [0.060, -0.005, 0xd69677], [0.049, 0.006, 0xe3a182],
      [0.036, 0.010, 0xf9c5a0], [0.030, 0.009, 0x995946],
      [0.020, 0.005, 0x603327], [0.000, 0.004, 0x42221b],
    ]);
    this.strandGeo = new THREE.CylinderGeometry(0.008, 0.015, 1, 6);
    this.strandMat = new THREE.MeshStandardMaterial({ color: 0xffdfa1, roughness: 0.34 });
    this.plugs = [];
    this.pimples = [];
    this.looseItems = [];
    this.active = new Set();
    this._dummy = new THREE.Object3D();
    this._dir = new THREE.Vector3();
  }

  clear() {
    for (const m of this.group.children) m.dispose();
    this.group.clear();
    this.plugs.length = this.pimples.length = this.looseItems.length = 0;
    this.active.clear();
  }

  _isForbiddenZone(x, y, normal) {
    // Skip eye sockets, nostrils underside, closed lips, eyebrows, outer jawline/edges
    if (Math.abs(x) > 0.85 && Math.abs(x) < 2.95 && y > -7.35 && y < -4.95) return true;
    if (Math.abs(x) < 1.85 && y > -12.65 && y < -10.45) return true;
    if (Math.abs(x + 0.06) < 1.12 && y > -9.5 && y < -8.78) return true;
    if (y > -2.3 || y < -14.1 || Math.abs(x) > 3.65) return true;
    if (!normal || normal.z < 0.22) return true;
    return false;
  }

  _samplePlugPos(kind, existing) {
    if (!this.face.ready) return null;

    for (let tries = 0; tries < 40; tries++) {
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

      // Compare the entire local neighbourhood, including targets of other kinds.
      const minD = kind === 'pimple' ? 0.51
        : this.spacing * (kind === 'deepPlug' ? 0.19 : kind === 'filament' ? 0.098 : 0.134);
      let clear = true;
      for (let i = existing.length - 1; i >= 0; i--) {
        const o = existing[i];
        const gap = o.kind === 'pimple' && kind !== 'pimple' ? 0.17 : minD;
        if (Math.abs(o.x - x) < gap && distanceSq(hit.point, o) < gap * gap) {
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
    const mult = settings.amountMultiplier * (settings.quality === 'light' ? 0.72 : 1);
    const total = Math.max(80, Math.round((FACE_AMOUNT_COUNTS[amountId] || 320) * mult));
    this.spacing = clamp(Math.sqrt(420 / total), 0.73, 1);
    const pimples = clamp(Math.round(14 * (preset.pimpleRatio ?? 0.15) / 0.16 * settings.amountMultiplier), 6, 22);
    const plugs = total - pimples;
    const deep = Math.max(8, Math.round(plugs * (0.08 + settings.flakeSize * 0.05)));
    const dark = deep + Math.round(plugs * (preset.blackheadRatio ?? 0.48));
    this.plugMesh = makeInstances(this.darkGeo, this.plugMat, dark);
    this.paleMesh = makeInstances(this.paleGeo, this.plugMat, total - dark);
    this.domes = makeInstances(this.domeGeo, this.domeMat, pimples);
    this.rims = makeInstances(this.rimGeo, this.plugMat, total);
    this.strands = makeInstances(this.strandGeo, this.strandMat, total);
    this.group.add(this.plugMesh, this.paleMesh, this.domes, this.rims, this.strands);
    const placed = [];
    const heroCap = Math.min(4, Math.max(3, Math.floor(deep * 0.14)));
    for (let i = 0; i < total; i++) {
      const n = i - pimples;
      const kind = n < 0 ? 'pimple' : n < deep ? 'deepPlug' : n < dark ? 'blackhead' : 'filament';
      const hit = this._samplePlugPos(kind, placed);
      if (!hit) continue;

      const inflamed = kind === 'pimple';
      const isDeep = kind === 'deepPlug';
      const isHero = isDeep && n < heroCap;
      const pale = kind === 'filament';
      const radius = inflamed ? 0.8 + Math.random() * 0.45
        : isHero ? 1.24 + Math.random() * 0.18
        : isDeep ? 1.02 + Math.random() * 0.36
        : pale ? 0.55 + Math.random() * 0.25 : 0.72 + Math.random() * 0.38;
      const length = inflamed ? radius : isHero ? 1.85 + Math.random() * 0.55
        : isDeep ? 1.15 + Math.random() * 0.52
        : pale ? 0.60 + Math.random() * 0.26 : 0.8 + Math.random() * 0.4;
      const a = Math.random() * Math.PI * 2;
      const tangent = new THREE.Vector3(Math.cos(a), Math.sin(a), 0).projectOnPlane(hit.normal).normalize();
      const mesh = pale || inflamed ? this.paleMesh : this.plugMesh;
      const it = {
        ...hit.point, normal: hit.normal, tangent, u: hit.uv.x, v: hit.uv.y,
        kind, isHero, radiusScale: radius, lenScale: length, extrude: 0, shown: 0,
        adhesion: isHero ? 0.90 + settings.hardness * 0.32
          : isDeep ? 0.78 + settings.hardness * 0.32
          : pale ? 0.34 : 0.52 + settings.hardness * 0.25,
        requiredPull: 0.30 + length * 0.17,
        sizeMm: Number((length * (inflamed ? 1.95 : isHero ? 2.55 : isDeep ? 2.45 : pale ? 0.92 : 1.55)).toFixed(1)),
        colorHex: inflamed ? 0xffefd2 : pale ? 0xffedc2 : isDeep ? 0xeac17a : 0xf6d690,
        removed: false, intact: true, snapped: false,
        mesh, slot: mesh.count++,
      };
      placed.push(it);
      const shade = pale || inflamed ? 0.83 + Math.random() * 0.17
        : isHero ? 0.38 + Math.random() * 0.14
        : isDeep ? 0.46 + Math.random() * 0.22
        : 1 - (preset.plugDarkness ?? 0.65) * (0.06 + 0.34 * Math.random());
      mesh.setColorAt(it.slot, new THREE.Color().setScalar(shade));
      if (inflamed) {
        it.index = this.domes.count++;
        this.pimples.push(it);
        this._drawDome(it, 1);
        this.face.addPimpleHaloUV(it.u, it.v, 0.010 * radius, 0.74);
        mesh.setMatrixAt(it.slot, HIDDEN);
      } else {
        it.index = this.plugs.length;
        this.plugs.push(it);
        this.face.addPoreRimUV(it.u, it.v, 1.5 * radius);
        this._drawPlug(it, 0);
      }
    }
    return placed.length;
  }

  _place(mesh, index, direction, width, height) {
    const obj = this._dummy;
    obj.quaternion.setFromUnitVectors(UP, direction);
    obj.scale.set(width, height, width);
    obj.updateMatrix();
    mesh.setMatrixAt(index, obj.matrix);
    mesh.instanceMatrix.needsUpdate = true;
  }

  _drawDome(it, height) {
    const r = it.radiusScale;
    this._dummy.position.copy(it);
    this._place(this.domes, it.index, it.normal, r * (1 + 0.13 * it.shown), r * height);
  }

  _drawPlug(it, amount) {
    const axis = this._dir.copy(it.normal).addScaledVector(it.tangent, 0.52 * amount).normalize();
    const stretch = 1 + 0.38 * amount;
    this._dummy.position.copy(it).addScaledVector(axis, 0.162 * amount * stretch * it.lenScale);
    if (amount > 0) {
      it.tip ??= new THREE.Vector3();
      it.tip.copy(this._dummy.position);
    }
    this._place(it.mesh, it.slot, axis, it.radiusScale / Math.sqrt(stretch), it.lenScale * stretch);
  }

  getRemainingCount() {
    let count = 0;
    for (const it of this.plugs) if (!it.removed) count++;
    for (const it of this.pimples) if (!it.removed) count++;
    return count;
  }

  _release(it, mode, loose = false) {
    it.removed = true;
    it.age = 0;
    it.mode = mode;
    it.loose = loose;
    it.mesh.setColorAt(it.slot, WHITE);
    it.mesh.instanceColor.needsUpdate = true;
    if (loose) this.looseItems.push(it);
    if (it.kind === 'pimple') {
      it.popped = true;
      this.face.clearHaloUV(it.u, it.v, 0.012 * it.radiusScale);
      this.face.addRednessAtUV(it.u, it.v, 0.009 * it.radiusScale, 0.32);
    }
    this.face.addEmptyPoreUV(it.u, it.v, 2.1 * it.radiusScale);
    this.active.add(it);
  }

  squeezeArea(point, radius, power, softness, mode = 'extractor', captureChance = 0.65) {
    const removed = [];
    const captured = [];
    let poppedPimples = 0;
    // At 55 ms per press, most cores emerge over 4–7 pulses. A scraper shears a wider swath.
    const gain = mode === 'scraper' ? 0.28 + 0.26 * power : 0.144 + 0.16 * power;
    const force = gain * (0.87 + 0.39 * softness);
    const squeeze = (it) => {
      if (it.removed) return;
      const dist = distanceSq(it, point);
      if (dist > radius * radius) return;
      const step = force * (1 - 0.33 * Math.sqrt(dist) / radius) * (1.15 - 0.32 * it.adhesion);
      it.extrude = Math.min(1, it.extrude + step);
      this.active.add(it);
      if (it.extrude < 1) return;
      const keep = Math.random() < captureChance;
      this._release(it, mode, !keep);
      if (it.kind === 'pimple') poppedPimples++;
      const rec = record(it);
      removed.push(rec);
      if (keep) captured.push(rec);
    };
    for (const it of this.plugs) squeeze(it);
    for (const it of this.pimples) squeeze(it);
    return { removed, captured, poppedPimples, brokeOff: 0 };
  }

  findNearestTarget(point, maxRadius = 0.20) {
    let best = this.findNearestPullable(point, maxRadius);
    let bestScore = best ? distanceSq(point, best) : maxRadius ** 2;
    for (const it of this.pimples) {
      if (it.removed) continue;
      const d2 = distanceSq(point, it);
      if (d2 < bestScore) {
        best = it;
        bestScore = d2;
      }
    }
    return best;
  }

  findNearestPullable(point, maxRadius = 0.24) {
    let best = null;
    let bestScore = Infinity;
    for (const it of this.plugs) {
      if (it.removed) continue;
      const d2 = distanceSq(point, it);
      if (d2 > maxRadius * maxRadius) continue;
      const score = d2 * (it.extrude > 0.2 ? 0.65 : it.kind === 'deepPlug' ? 0.86 : 1);
      if (score < bestScore) {
        best = it;
        bestScore = score;
      }
    }
    return best;
  }

  pullPlugStep(item, pullDist, speed, softness, pullDir) {
    if (!item || item.removed) return null;
    const progress = clamp(pullDist / item.requiredPull, 0, 1);
    if (pullDir && pullDir.lengthSq() > 0.0001) {
      this._dir.copy(pullDir).projectOnPlane(item.normal);
      if (this._dir.lengthSq() > 0.0001) item.tangent.copy(this._dir).normalize();
    }
    item.extrude = Math.max(item.extrude, progress);
    this.active.add(item);
    const snapSpeed = 5.8 + softness * 4.8 - item.adhesion;
    if (progress > 0.25 && speed > snapSpeed) {
      item.intact = false;
      item.snapped = true;
      this._release(item, 'tweezers', true);
      return { status: 'shattered', plug: item };
    }
    if (progress >= 0.96) {
      this._release(item, 'tweezers');
      return { status: 'intact', plug: item };
    }
    return { status: 'pulling', progress };
  }

  _collectLoose(point, r2, captured) {
    let count = 0;
    for (let i = this.looseItems.length - 1; i >= 0; i--) {
      const it = this.looseItems[i];
      if (distanceSq(it, point) > r2) continue;
      if (captured) captured.push(record(it));
      it.loose = false;
      it.mesh.setMatrixAt(it.slot, HIDDEN);
      it.mesh.instanceMatrix.needsUpdate = true;
      this.looseItems.splice(i, 1);
      count++;
    }
    return count;
  }

  vacuumArea(point, radius, power, softness) {
    const r2 = radius * radius;
    const sucked = [];
    for (const it of this.plugs) {
      if (it.removed) continue;
      const d2 = distanceSq(it, point);
      if (d2 > r2) continue;
      const pullGain = (0.14 + power * 0.26) * (0.65 + softness * 0.72) / it.adhesion;
      it.extrude = Math.min(1, it.extrude + pullGain * (1 - d2 / r2 * 0.46));
      this.active.add(it);
      if (it.extrude >= 1) {
        this._release(it, 'vacuum');
        sucked.push(record(it));
      }
    }
    const looseCleared = this._collectLoose(point, r2 * 1.3);
    return { sucked, looseCleared };
  }

  wipeLooseArea(point, radius) {
    const r2 = radius * radius;
    const captured = [];
    const removed = [];
    this._collectLoose(point, r2, captured);
    for (const it of this.plugs) {
      if (it.removed || it.extrude < 0.52 || distanceSq(it, point) > r2 * 0.72) continue;
      this._release(it, 'tissue');
      const rec = record(it);
      removed.push(rec);
      captured.push(rec);
    }
    return { captured, removed };
  }

  // The adhesive presses partially raised targets back against the surface.
  pressUnderSheet(inside) {
    for (const it of this.plugs) {
      if (it.removed || !it.extrude || !inside(it.x, it.y)) continue;
      it.extrude = it.shown = 0;
      this.active.delete(it);
      this._drawPlug(it, 0);
    }
  }

  captureNoseStripArea(xMin, xMax, yCutMin, yCutMax, softness, insideContour) {
    const picked = [];
    const chance = Math.min(0.95, 0.62 + softness * 0.3);
    for (const it of this.plugs) {
      if (it.removed || it.x < xMin || it.x > xMax || it.y < yCutMin || it.y > yCutMax) continue;
      if (insideContour && !insideContour(it.x, it.y)) continue;
      if (it.kind === 'deepPlug' && Math.random() > chance * 0.62) continue;
      if (Math.random() > chance) continue;
      this._release(it, 'strip');
      picked.push({ ...record(it), localX: it.x, localY: it.y });
    }
    return picked;
  }

  _animateRelease(it) {
    // The base trails the cap for a moment, necks down, then lets go.
    const duration = it.mode === 'strip' || it.mode === 'vacuum' ? 0.14 : 0.25;
    const t = Math.min(1, it.age / duration);
    const recoil = Math.sin(t * Math.PI);
    const settle = smoothstep(t, 0.40, 1);
    const isPimple = it.kind === 'pimple';
    if (isPimple) {
      if (t < 0.90) this._drawDome(it, (1 - smoothstep(t, 0, 0.9)) * 1.18);
      else {
        this.domes.setMatrixAt(it.index, HIDDEN);
        this.domes.instanceMatrix.needsUpdate = true;
      }
    }
    const axis = this._dir.copy(it.normal)
      .multiplyScalar(it.loose ? 1 - settle : 1)
      .addScaledVector(it.tangent, 0.48 + 0.8 * recoil + settle)
      .normalize();
    const shrink = it.loose ? 1 : 1 - settle;
    const length = it.lenScale * (it.snapped ? 0.46 : 1) * shrink;
    const width = it.radiusScale * (isPimple ? 1.25 : 1) * shrink;
    const lift = (it.mode === 'vacuum' ? 0.32 : 0.16) * recoil;
    const start = Math.max(it.shown, 0.16);
    const exposed = lerp(start, 1, smoothstep(t, 0, 0.32));
    const stretch = 1 + 0.48 * Math.sin(Math.min(1, t * 1.8) * Math.PI);
    const base = lift + 0.012 * exposed + (it.loose ? 0.032 * settle : 0);
    this._dummy.position.copy(it).addScaledVector(it.normal, base)
      .addScaledVector(axis, 0.161 * exposed * length * stretch);
    this._place(it.mesh, it.slot, axis, width / Math.sqrt(stretch), length * stretch);

    if (t < 0.52) {
      const radius = (isPimple ? 1.9 : 1.2) * it.radiusScale * (1 - smoothstep(t, 0.09, 0.52));
      this._dummy.position.copy(it).addScaledVector(it.normal, base * 0.5);
      this._place(this.strands, this.strands.count++, it.normal, radius, base + 0.008);
    }
  }

  update(dt) {
    this.strands.count = this.rims.count = 0;
    for (const it of this.active) {
      if (!it.removed) {
        it.shown = lerp(it.shown, it.extrude, 1 - Math.exp(-32 * dt));
        const done = it.extrude - it.shown < 0.004;
        if (done) it.shown = it.extrude;
        if (it.kind === 'pimple') this._drawDome(it, 1 + 0.39 * it.shown);
        else this._drawPlug(it, it.shown);
        if (done) this.active.delete(it);
        continue;
      }
      const prevAge = it.age;
      it.age += dt;
      if (prevAge < 0.25) this._animateRelease(it);
      if (it.age >= 0.62) {
        this.active.delete(it);
        continue;
      }
      const width = it.radiusScale * (1 - smoothstep(it.age, 0.055, 0.62));
      this._dummy.position.copy(it);
      this._place(this.rims, this.rims.count++, it.normal, width, width);
    }
  }
}
