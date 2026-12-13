import * as THREE from '../../vendor/three.module.min.js';
import { ResidueLayer } from '../flakes.js';
import { createShadowDiscTexture } from './extractor.js';

// The lip bows with the scalp. The face curves up toward the ferrule, with
// a rolled leading edge and a shallow trough to retain the collected film.
function bladeY(x, h) {
  return h - 0.044 * x * x * (1 - THREE.MathUtils.smoothstep(h, 0.1, 0.58));
}
function bladeZ(x, h) {
  return 0.07 * h + 0.23 * h * h + 0.052 * x * x + 0.012 * Math.exp(-h * 15);
}

function createSpatula() {
  // Height, half span and half thickness. The first four sections form
  // the ground bevel. The last five bring both shoulders into the neck.
  const rows = [
    [0, 0.673, 0.002], [0.004, 0.693, 0.010], [0.012, 0.710, 0.018],
    [0.024, 0.723, 0.022], [0.043, 0.734, 0.022], [0.066, 0.74, 0.022],
    [0.12, 0.74, 0.022], [0.20, 0.732, 0.022], [0.30, 0.713, 0.022],
    [0.39, 0.680, 0.023], [0.46, 0.632, 0.024], [0.51, 0.572, 0.026],
    [0.56, 0.466, 0.029], [0.605, 0.340, 0.035], [0.65, 0.256, 0.040],
    [0.69, 0.226, 0.043], [0.75, 0.209, 0.055],
  ];
  const positions = [], colors = [], indices = [];
  const span = 32, round = 6, ring = 2 * (span + round);
  for (const [h, w, d] of rows) {
    const vertex = (x, z, brightness) => {
      positions.push(x, bladeY(x, h), bladeZ(x, h) + z);
      colors.push(brightness * 0.92, brightness * 0.965, brightness);
    };
    for (const sign of [1, -1]) {
      for (let i = 0; i <= span; i++) {
        const x = (w - d) * (2 * i / span - 1) * sign;
        vertex(x, d * sign, h <= 0.012 ? 1 : 0.89);
      }
      for (let j = 1; j < round; j++) {
        const a = j * Math.PI / round;
        vertex((w - d + d * Math.sin(a)) * sign, d * Math.cos(a) * sign, 0.99);
      }
    }
  }
  for (let i = 1; i < rows.length; i++) {
    for (let j = 0; j < ring; j++) {
      const a = (i - 1) * ring + j;
      const b = (i - 1) * ring + (j + 1) % ring;
      indices.push(a, b, a + ring, b, b + ring, a + ring);
    }
  }
  // Bridge the thin, curved lip without a flat fan cutting across its arc.
  for (let i = 0; i < span; i++) {
    const back = 2 * span + round - i;
    indices.push(i, back, i + 1, i + 1, back, back - 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function casing(parent, profile, material) {
  const points = profile.map(([r, y]) => new THREE.Vector2(r, y));
  const mesh = new THREE.Mesh(new THREE.LatheGeometry(points, 32), material);
  mesh.scale.set(1.23, 1, 0.69);
  parent.add(mesh);
  return mesh;
}

export class ScraperTool {
  constructor() {
    this.group = new THREE.Group();
    this.group.visible = false;
    this.model = new THREE.Group();
    this.model.rotation.set(-0.55, -0.22, 0, 'YXZ');
    this.group.add(this.model);

    const steel = new THREE.MeshPhysicalMaterial({
      vertexColors: true, roughness: 0.18, metalness: 0.94,
      envMapIntensity: 1.46, clearcoat: 0.34, clearcoatRoughness: 0.16,
    });
    const titanium = new THREE.MeshStandardMaterial({
      color: 0xcac4bd, roughness: 0.27, metalness: 0.87, envMapIntensity: 1.34,
    });
    const graphite = new THREE.MeshPhysicalMaterial({
      color: 0x393637, roughness: 0.36, metalness: 0.12, clearcoat: 0.24,
    });
    const blade = new THREE.Mesh(createSpatula(), steel);
    blade.castShadow = true;
    this.model.add(blade);

    const body = new THREE.Group();
    body.position.set(0, 0.677, bladeZ(0, 0.677));
    body.rotation.x = 0.29;
    this.model.add(body);
    casing(body, [
      [0, 0], [0.191, 0], [0.212, 0.006], [0.221, 0.018],
      [0.223, 0.049], [0.232, 0.076], [0.254, 0.11], [0.265, 0.157], [0.265, 0.18],
    ], titanium);
    const shell = casing(body, [
      [0.262, 0.17], [0.272, 0.18], [0.281, 0.198], [0.285, 0.224],
      [0.286, 0.298], [0.277, 0.305], [0.276, 0.357], [0.287, 0.366],
      [0.298, 0.52], [0.3, 0.72], [0.29, 1.04], [0.26, 1.53],
      [0.251, 1.86], [0.25, 1.925], [0.244, 1.96], [0.228, 1.99],
    ], graphite);
    shell.castShadow = true;
    casing(body, [
      [0.231, 1.98], [0.224, 1.995], [0.20, 2.008], [0.16, 2.015], [0, 2.018],
    ], titanium);
    this.ledMat = new THREE.MeshStandardMaterial({
      color: 0x72e8ea, emissive: 0x4fc9dc, emissiveIntensity: 0.9, roughness: 0.27,
    });
    this.led = casing(body, [
      [0.276, 0.302], [0.281, 0.31], [0.281, 0.351], [0.276, 0.359],
    ], this.ledMat);
    const bezel = new THREE.Mesh(new THREE.TorusGeometry(0.088, 0.009, 8, 24), titanium);
    bezel.position.set(0, 0.715, 0.206);
    body.add(bezel);
    const button = new THREE.Mesh(new THREE.SphereGeometry(0.082, 20, 10), graphite);
    button.scale.z = 0.20;
    button.position.copy(bezel.position);
    body.add(button);

    this.shadowMat = new THREE.MeshBasicMaterial({
      map: createShadowDiscTexture(), transparent: true, opacity: 0.05, depthWrite: false,
    });
    this.shadowDisc = new THREE.Mesh(new THREE.CircleGeometry(1, 24), this.shadowMat);
    this.shadowDisc.rotation.set(-Math.PI / 2, this.model.rotation.y, 0, 'YXZ');
    this.shadowDisc.scale.set(1, 0.19, 1);
    this.group.add(this.shadowDisc);

    // Animated spray lives outside the inspection model and needs only one draw.
    this.mists = Array.from({ length: 24 }, () => ({
      x: (Math.random() - 0.5) * 1.28,
      t: Math.random(), speed: 2.35 + Math.random() * 1.55,
      drift: (Math.random() - 0.5) * 0.26, rise: 0.18 + Math.random() * 0.26,
    }));
    this.mist = new THREE.InstancedMesh(
      new THREE.SphereGeometry(1, 6, 5),
      new THREE.MeshBasicMaterial({ color: 0xebfcff, transparent: true, opacity: 0.53, depthWrite: false }),
      this.mists.length
    );
    this.mist.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mist.frustumCulled = false;
    this.mist.visible = false;
    this.mistPose = new THREE.Object3D();
    this.group.add(this.mist);

    this.residue = new ResidueLayer(false, (piece, fraction) => {
      piece.x = (fraction - 0.5) * 1.33;
      piece.startZ = bladeZ(piece.x, 0) + 0.014;
      piece.z = bladeZ(piece.x, piece.y) + 0.025 + 0.06 * piece.size;
      piece.y = bladeY(piece.x, piece.y);
    });
    this.model.add(this.residue.mesh);
    this._vibePhase = 0;
    this.pressure = 0;
    this._up = new THREE.Vector3(0, 1, 0);
  }

  addResidue(items) {
    this.residue.add(items);
  }

  getResidueCount() {
    return this.residue.count;
  }

  clearResidue() {
    this.residue.clear();
  }

  createWipeTrophy() {
    const g = new THREE.Group();
    const tissueGeo = new THREE.PlaneGeometry(3.6, 3.2);
    const tissueMat = new THREE.MeshStandardMaterial({ color: 0x22201e, roughness: 0.92, side: THREE.DoubleSide });
    const tissue = new THREE.Mesh(tissueGeo, tissueMat);
    tissue.rotation.x = -Math.PI / 2;
    g.add(tissue);

    const batch = this.residue.scatterOnCloth(g);
    g.userData.dispose = () => {
      tissueGeo.dispose();
      tissueMat.dispose();
      batch?.dispose();
    };
    return g;
  }

  createInspectClone() {
    const clone = this.residue.cloneTool(this.model);
    clone.rotation.set(-0.10, -0.15, 0.08);
    clone.position.x = 0;
    return clone;
  }

  setAt(pos, normal, pressed, vibeEnabled, dt = 1 / 60) {
    this.pressure = THREE.MathUtils.damp(this.pressure, pressed ? 1 : 0, 32, dt);
    const lift = 0.22 - 0.209 * this.pressure;
    this.group.position.copy(pos).addScaledVector(normal, lift);
    this.group.quaternion.setFromUnitVectors(this._up, normal);
    this.shadowDisc.position.y = 0.005 - lift;
    this.shadowMat.opacity = 0.05 + this.pressure * 0.34;
    this.model.rotation.x = -0.55 - this.pressure * 0.21;
    this.ledMat.emissiveIntensity = vibeEnabled ? 0.82 + 0.54 * this.pressure : 0;
    this.ledMat.color.setHex(vibeEnabled ? 0x72e8ea : 0x635e5b);
    this.residue.update();
    this.mist.visible = pressed && vibeEnabled;
    if (!this.mist.visible) {
      this.model.position.x = 0;
      return;
    }
    this._vibePhase += dt * 75;
    this.model.position.x = Math.sin(this._vibePhase) * 0.012;
    this.mist.position.copy(this.model.position);
    this.mist.quaternion.copy(this.model.quaternion);
    for (let i = 0; i < this.mists.length; i++) {
      const p = this.mists[i];
      p.t = (p.t + dt * p.speed) % 1;
      const pose = this.mistPose;
      pose.position.set(
        p.x + p.drift * p.t, bladeY(p.x, 0.035) + p.t * p.rise,
        bladeZ(p.x, 0.035) + 0.034 + p.t * 0.31
      );
      pose.scale.setScalar(Math.sin(p.t * Math.PI) * 0.014);
      pose.updateMatrix();
      this.mist.setMatrixAt(i, pose.matrix);
    }
    this.mist.instanceMatrix.needsUpdate = true;
  }
}
