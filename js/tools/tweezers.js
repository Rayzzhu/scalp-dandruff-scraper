import * as THREE from '../../vendor/three.module.min.js';
import { createKeratinPlugGeo, cloneTool } from '../plugs.js';
import { createShadowDiscTexture } from './extractor.js';

const SPRING_Y = 2.18;
const SPRING_R = 0.057;

// Loft rounded stainless cross sections from the oblique jaws to the spring.
// Each row gives height, offset from the centre, half width, half depth and tip rake.
function createArm() {
  const sections = [
    [0.010, 0.016, 0.010, 0.030, -0.54],
    [0.015, 0.017, 0.012, 0.035, -0.54],
    [0.040, 0.019, 0.013, 0.037, -0.49],
    [0.105, 0.031, 0.014, 0.043, -0.25],
    [0.225, 0.060, 0.016, 0.054, -0.08],
    [0.360, 0.076, 0.017, 0.065, 0],
    [0.610, 0.086, 0.019, 0.089, 0],
    [0.850, 0.087, 0.020, 0.104, 0],
    [1.720, 0.087, 0.020, 0.104, 0],
    [1.890, 0.078, 0.020, 0.101, 0],
    [2.060, 0.061, 0.020, 0.092, 0],
    [SPRING_Y, SPRING_R, 0.020, 0.084, 0],
  ];
  const positions = [], indices = [];
  const ring = 16;
  for (const [y, center, w, depth, rake] of sections) {
    const round = w * 0.60;
    for (let j = 0; j < ring; j++) {
      const corner = Math.floor(j / 4);
      const angle = (corner + (j % 4) / 3) * Math.PI / 2;
      const x = (corner === 0 || corner === 3 ? 1 : -1) * (w - round) + Math.cos(angle) * round;
      const z = (corner < 2 ? 1 : -1) * (depth - round) + Math.sin(angle) * round;
      positions.push(center + x - SPRING_R, y + z * rake - SPRING_Y, z);
    }
  }
  for (let i = 1; i < sections.length; i++) {
    for (let j = 0; j < ring; j++) {
      const a = (i - 1) * ring + j;
      const b = (i - 1) * ring + (j + 1) % ring;
      indices.push(a, a + ring, b, b, a + ring, b + ring);
    }
  }
  for (let j = 1; j < ring - 1; j++) indices.push(0, j, j + 1);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createSpring() {
  const arc = new THREE.Shape();
  const outer = SPRING_R + 0.015, inner = SPRING_R - 0.015;
  arc.moveTo(outer, -0.006);
  arc.lineTo(outer, 0);
  arc.absarc(0, 0, outer, 0, Math.PI, false);
  arc.lineTo(-outer, -0.006);
  arc.lineTo(-inner, -0.006);
  arc.absarc(0, 0, inner, Math.PI, 0, true);
  arc.lineTo(inner, -0.006);
  arc.closePath();
  const geo = new THREE.ExtrudeGeometry(arc, {
    depth: 0.154, bevelSize: 0.005, bevelThickness: 0.007, bevelSegments: 3, curveSegments: 18,
  });
  return geo.translate(0, SPRING_Y, -0.077);
}

function createGrip() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#696969';
  ctx.fillRect(0, 0, 64, 256);
  for (let x = -256; x < 320; x += 12) {
    for (const shift of [-1, 1]) {
      ctx.strokeStyle = shift > 0 ? '#c1c1c1' : '#343434';
      ctx.lineWidth = 1.65;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + shift * 256, 256);
      ctx.stroke();
    }
  }
  const knurl = new THREE.CanvasTexture(c);
  const shape = new THREE.Shape();
  shape.moveTo(-0.075, -0.310);
  shape.absarc(0, -0.31, 0.075, Math.PI, Math.PI * 2, false);
  shape.lineTo(0.075, 0.31);
  shape.absarc(0, 0.31, 0.075, 0, Math.PI, false);
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: 0.004, bevelSize: 0.003, bevelThickness: 0.003, bevelSegments: 2, curveSegments: 10,
  });
  const { uv, position } = geometry.attributes;
  for (let i = 0; i < position.count; i++) {
    uv.setXY(i, position.getX(i) / 0.16 + 0.5, position.getY(i) / 0.78 + 0.5);
  }
  geometry.rotateY(Math.PI / 2);
  const pad = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
    color: 0x939da4, metalness: 0.86, roughness: 0.43, bumpMap: knurl, bumpScale: 0.009,
  }));
  pad.position.set(0.106 - SPRING_R, 1.285 - SPRING_Y, 0);
  return pad;
}

export class TweezersTool {
  constructor() {
    this.group = new THREE.Group();
    this.group.visible = false;
    this.model = new THREE.Group();
    this.group.add(this.model);

    const steel = new THREE.MeshPhysicalMaterial({
      color: 0xdce3ea, roughness: 0.21, metalness: 0.94,
      clearcoat: 0.28, clearcoatRoughness: 0.17, envMapIntensity: 1.42,
    });
    const spring = new THREE.Mesh(createSpring(), steel);
    const arm = new THREE.Mesh(createArm(), steel);
    arm.castShadow = true;
    this.armR = new THREE.Group();
    this.armR.add(arm, createGrip());
    this.armL = this.armR.clone();
    this.armL.scale.x = -1;
    this.armL.position.set(-SPRING_R, SPRING_Y, 0);
    this.armR.position.set(SPRING_R, SPRING_Y, 0);
    this.model.add(this.armL, this.armR, spring);
    this.model.rotation.set(-0.50, 0.13, 0.10, 'YXZ');

    this.shadowMat = new THREE.MeshBasicMaterial({
      map: createShadowDiscTexture(), transparent: true, opacity: 0.06, depthWrite: false,
    });
    this.shadowDisc = new THREE.Mesh(new THREE.CircleGeometry(0.19, 24), this.shadowMat);
    this.shadowDisc.rotation.x = -Math.PI / 2;
    this.group.add(this.shadowDisc);
    this.heldMesh = null;
    this.up = new THREE.Vector3(0, 1, 0);
    this._inverse = new THREE.Quaternion();
    this.pinch = 0;
    this.setPinch(false);
  }

  setPinch(closed, dt = 1 / 60, radius = 0.006) {
    this.pinch = THREE.MathUtils.damp(this.pinch, closed ? 1 : 0, 32, dt);
    const gap = THREE.MathUtils.lerp(0.088, THREE.MathUtils.clamp(radius, 0.006, 0.042), this.pinch);
    const angle = Math.asin((gap - 0.006) / SPRING_Y);
    this.armL.rotation.z = -angle;
    this.armR.rotation.z = angle;
  }

  holdPlaque(plaque) {
    this.releaseHeld();
    if (!plaque?.geometry) return;
    const mat = new THREE.MeshStandardMaterial({
      color: plaque.colorHex || 0xf4e8c6, roughness: 0.65, side: THREE.DoubleSide,
      vertexColors: !!plaque.geometry.attributes.color, transparent: true, forceSinglePass: true,
    });
    const m = new THREE.Mesh(plaque.geometry, mat);
    if (plaque.scale) m.scale.copy(plaque.scale);
    m.position.set(0, 0.014, 0);
    m.rotation.set(0.66, 0.12, 0.12);
    this.model.add(m);
    this.heldMesh = m;
  }

  holdPlug(plug) {
    this.releaseHeld();
    if (!plug) return;
    const geo = createKeratinPlugGeo(plug.kind === 'filament');
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42 });
    const m = new THREE.Mesh(geo, mat);
    const w = plug.radiusScale || 1;
    m.scale.set(w, 1.12 * (plug.lenScale || 1), w);
    m.userData.ownedGeo = true;
    m.userData.radius = 0.022 * w;
    m.position.set(0, 0.019, 0);
    m.rotation.set(-0.30, 0.12, 0.18);
    this.model.add(m);
    this.heldMesh = m;
  }

  releaseHeld() {
    if (!this.heldMesh) return;
    this.model.remove(this.heldMesh);
    if (this.heldMesh.userData.ownedGeo) this.heldMesh.geometry.dispose();
    this.heldMesh.material.dispose();
    this.heldMesh = null;
  }

  createInspectClone() {
    const clone = cloneTool(this.model);
    clone.rotation.set(-0.30, -0.11, 0.15);
    return clone;
  }

  setAt(pos, normal, pinching, grabbed = null, dt = 1 / 60) {
    // The tips follow the rising cap or the moving centre of a lifted flake.
    // Ground the shadow at the original pore even when the tip is in the air.
    const target = pinching && grabbed && !grabbed.removed ? grabbed : null;
    const axis = target?.normal || normal;
    const point = target?.tip || target?.mesh?.position || target || pos;
    const lift = this.heldMesh ? 0.39 : pinching ? 0.005 : 0.25;
    this.group.position.copy(point).addScaledVector(axis, lift);
    this.group.quaternion.setFromUnitVectors(this.up, axis);
    const radius = target?.radiusScale ? 0.022 * target.radiusScale : this.heldMesh?.userData.radius;
    this.setPinch(pinching || !!this.heldMesh, dt, radius);
    this.shadowDisc.position.copy(target || pos).sub(this.group.position)
      .applyQuaternion(this._inverse.copy(this.group.quaternion).invert());
    this.shadowDisc.position.y += 0.005;
    const contact = THREE.MathUtils.clamp(1 + this.shadowDisc.position.y / 0.28, 0, 1);
    this.shadowDisc.scale.set(1.18 - 0.32 * this.pinch, 0.75, 1);
    this.shadowMat.opacity = 0.045 + 0.33 * contact;
  }
}
