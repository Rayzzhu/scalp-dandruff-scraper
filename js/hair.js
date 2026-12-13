import * as THREE from '../vendor/three.module.min.js';
import { partCenterX, partHalfWidth, getScalpHeight, getScalpNormal, crownWeight } from './scalp.js';

export class HairSystem {
  constructor() {
    this.group = new THREE.Group();
    this.strands = [];
    this.mesh = null;
    this.contact = new THREE.Vector3();
    this.target = new THREE.Vector3();
    this.force = { value: 0 };
    this.sheet = new THREE.Vector3();
    this.targetForce = 0;
    this.material = new THREE.MeshPhysicalMaterial({
      vertexColors: true,
      roughness: 0.38,
      metalness: 0.04,
      sheen: 0.55,
      sheenRoughness: 0.42,
      sheenColor: new THREE.Color(0x5c4234),
      side: THREE.DoubleSide,
    });

    // UV stores the free length of each fibre and the side of the part.
    // A single moving contact bends the free ends without uploading matrices.
    this.material.onBeforeCompile = (shader) => {
      shader.uniforms.hairContact = { value: this.contact };
      shader.uniforms.hairForce = this.force;
      shader.uniforms.sheet = { value: this.sheet };
      shader.vertexShader = 'uniform vec3 hairContact, sheet;\nuniform float hairForce;\nattribute vec2 rootProfile;\n' + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `
        #include <begin_vertex>
        vec2 gap = position.xz - hairContact.xz;
        float bend = hairForce * uv.x * (1.0 - smoothstep(0.0, 2.5, dot(gap, gap)));
        transformed += vec3(uv.y * 0.11, 0.20, gap.y * 0.22) * bend;
        // Flatten only the raised part under the adhesive. Release from +Z to -Z.
        if (sheet.x > 0.0) {
          float side = rootProfile.x - sheet.x;
          float end = max(sheet.y - position.z, position.z - sheet.z);
          float contact = 1.0 - smoothstep(0.0, 0.35, max(side, end));
          transformed.y -= contact * (0.87 * rootProfile.y + 0.20 * bend);
        }
      `);
    };
  }

  build(quality = 'regular', isMobile = false) {
    if (this.mesh) {
      this.group.remove(this.mesh);
      this.mesh.geometry.dispose();
    }

    // Merge ribbons in one draw. Baked surface samples let each lock follow
    // the scan independently, including the steep sides and receding temples.
    const light = quality === 'light';
    const count = isMobile ? (light ? 1900 : 2800) : (light ? 2500 : 4800);
    const steps = isMobile ? (light ? 6 : 8) : (light ? 7 : 11);
    const vertexCount = count * (steps + 1) * 2;
    const positions = new Float32Array(vertexCount * 3);
    const normals = new Float32Array(vertexCount * 3);
    const colors = new Float32Array(vertexCount * 3);
    const uvs = new Float32Array(vertexCount * 2);
    const rootProfile = new Float32Array(vertexCount * 2);
    const indices = new (vertexCount > 65535 ? Uint32Array : Uint16Array)(count * steps * 6);
    const normal = new THREE.Vector3();
    const tangent = new THREE.Vector3();
    const across = new THREE.Vector3();
    const shadeNormal = new THREE.Vector3();
    this.strands = [];
    let vi = 0, ii = 0, number = 0;

    while (number < count) {
      const side = Math.random() > 0.5 ? 1 : -1;
      const wispy = Math.random() < 0.14;
      const baby = !wispy && Math.random() < 0.16;
      const z0 = (Math.random() - 0.5) * 11.36 - 0.12;
      const width = partHalfWidth(z0);
      const reach = Math.sqrt(Math.max(0, 1 - ((z0 + 0.12) / 5.72) ** 2)) * 4.92;
      const near = width * (wispy ? 0.48 : baby ? 0.58 : 0.78) + Math.random() * 0.14;
      const depth = baby ? 0.44 : wispy ? 0.65 : Math.max(0.06, reach - near);
      const dist = near + Math.pow(Math.random(), 2.1) * depth;
      const clump = wispy ? 2 : baby ? 2 : Math.floor(3 + Math.random() * 5);
      const tint = 0.56 + Math.random() * 0.84;
      const sweep = wispy
        ? (0.55 + Math.random() * 0.45) * (Math.random() < 0.5 ? -1 : 1)
        : 0.14 * Math.sin(1.24 * z0) - 0.43 + 0.54 * Math.random();
      const curl = (Math.random() - 0.52) * (baby ? 0.09 : 0.30);

      for (let j = 0; j < clump && number < count; j++, number++) {
        const z = z0 + (Math.random() - 0.5) * 0.28;
        const x = partCenterX(z) + side * (dist + (Math.random() - 0.5) * 0.18);
        const rootWeight = crownWeight(x, z);
        if (rootWeight < 0.10) continue;
        const y = getScalpHeight(x, z);
        const thin = (wispy ? 0.0052 : baby ? 0.0058 : 0.0115) * (0.78 + 0.52 * Math.random()) * (light ? 1.24 : 1);
        const length = (wispy ? 0.9 + 1.4 * Math.random() : baby ? 0.28 + 1.05 * Math.random() : 2.5 + 2.6 * Math.random()) * (0.5 + 0.5 * rootWeight);
        const rise = (baby || wispy ? 0.09 : 0.22) * (0.5 + 0.85 * Math.random());
        const slope = sweep + (Math.random() - 0.5) * (baby ? 0.55 : 0.20);
        const bend = curl + 0.065 * Math.random();
        const shade = tint * (0.78 + 0.52 * Math.random());
        const red = 0.052 * shade;
        const green = 0.032 * shade;
        const blue = 0.023 * shade;
        let prevX = x, prevY = y, prevZ = z;
        for (let k = 0; k <= steps; k++) {
          const t = Math.pow(k / steps, 1.35);
          const run = t * length;
          const arch = Math.sin(Math.min(1, t * 2.4) * Math.PI * 0.5);
          const sweepRun = wispy ? run * (0.42 + 0.58 * arch) : run;
          const px = x + side * sweepRun;
          const pz = z + run * slope + bend * Math.sin(t * 4.3) - run * run * z * 0.015;
          const fade = crownWeight(px, pz);
          if (fade < 0.04) break;
          const free = Math.min(1, run * 1.8);
          const edge = Math.min(1, fade * 3.5);
          const rootTaper = Math.min(1, 0.30 + t * 4.8);
          const lift = (0.002 + rise * Math.sin(t * Math.PI * 0.89) + 0.024 * free) * fade;
          const py = getScalpHeight(px, pz) + lift;
          getScalpNormal(px, pz, normal);
          if (k === 0) tangent.set(side, 0, slope);
          else tangent.set(px - prevX, py - prevY, pz - prevZ);
          tangent.normalize();
          across.crossVectors(tangent, normal).normalize();
          const halfW = thin * rootTaper * (1.0 - t * t * 0.96) * edge * (0.38 + 0.62 * fade);
          const value = (0.36 + free * 0.64) * (1 + 0.19 * Math.sin(t * 8 + z));
          const fromPart = Math.abs(px - partCenterX(pz));
          for (let s = -1; s <= 1; s += 2) {
            const offset = vi * 3;
            positions[offset] = px + across.x * s * halfW;
            positions[offset + 1] = py + across.y * s * halfW;
            positions[offset + 2] = pz + across.z * s * halfW;
            shadeNormal.copy(normal).addScaledVector(across, s * 0.39 + bend).normalize().toArray(normals, offset);
            colors[offset] = red * value;
            colors[offset + 1] = green * value;
            colors[offset + 2] = blue * value;
            uvs[vi * 2] = free;
            uvs[vi * 2 + 1] = side;
            rootProfile[vi * 2] = fromPart;
            rootProfile[vi * 2 + 1] = lift;
            vi++;
          }
          if (k > 0) {
            indices[ii++] = vi - 4;
            indices[ii++] = vi - 3;
            indices[ii++] = vi - 2;
            indices[ii++] = vi - 3;
            indices[ii++] = vi - 1;
            indices[ii++] = vi - 2;
          }
          if (k === 1 && !baby && Math.abs(x) < 2.8 && rootWeight > 0.82 && Math.abs(z) < 5.05) {
            // Retain roots for the flake layer, including the actual shaft angle.
            this.strands.push({ x, y, z, tangent: tangent.clone(), anchor: new THREE.Vector3(px, py, pz) });
          }
          prevX = px;
          prevY = py;
          prevZ = pz;
        }
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions.subarray(0, vi * 3), 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(normals.subarray(0, vi * 3), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors.subarray(0, vi * 3), 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs.subarray(0, vi * 2), 2));
    geo.setAttribute('rootProfile', new THREE.BufferAttribute(rootProfile.subarray(0, vi * 2), 2));
    geo.setIndex(new THREE.BufferAttribute(indices.subarray(0, ii), 1));
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.receiveShadow = true;
    this.group.add(this.mesh);
    this.targetForce = this.force.value = 0;
  }

  setSheet(strip) {
    if (strip?.group.visible && !strip.isNose) {
      this.sheet.set(strip.halfW, strip.centerZ - strip.halfLen,
        strip.centerZ + (1 - 2 * strip.peelProgress) * strip.halfLen);
    } else this.sheet.x = 0;
  }

  setDeflection(worldPos, active, strength = 1) {
    if (active && worldPos) {
      if (this.force.value < 0.001) this.contact.copy(worldPos);
      this.target.copy(worldPos);
      this.targetForce = strength;
    } else {
      this.targetForce = 0;
    }
  }

  update(dt) {
    if (!this.targetForce && !this.force.value) return;
    const spring = 1 - Math.exp(-dt * 16);
    this.contact.lerp(this.target, spring);
    this.force.value += (this.targetForce - this.force.value) * spring;
    if (Math.abs(this.targetForce - this.force.value) < 0.001) this.force.value = this.targetForce;
  }
}
