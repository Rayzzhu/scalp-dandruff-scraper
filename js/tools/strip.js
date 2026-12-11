import * as THREE from '../../vendor/three.module.min.js';
import { partCenterX, getScalpHeight } from '../scalp.js';
import { getFaceZ, getFaceNormal } from '../face.js';

export class StripTool {
  constructor(flakeSystem, plugSystem = null) {
    this.flakes = flakeSystem;
    this.plugs = plugSystem;
    this.group = new THREE.Group();
    this.group.visible = false;

    this.zone = 'scalp'; // 'scalp' | 'face'
    this.sizeMode = 'regular';
    this.state = 'idle'; // idle | bonding | ready | peeling | done
    this.bondTimer = 0;
    this.bondDuration = 1.4;
    this.peelProgress = 0;
    this.lastCapturedZ = 999;
    this.lastCapturedY = -999;

    // Scalp strip dims
    this.cols = 12;
    this.rows = 36;
    this.halfW = 1.38;
    this.halfLen = 3.1;
    this.centerZ = 0.0;

    this.geo = new THREE.PlaneGeometry(this.halfW * 2, this.halfLen * 2, this.cols, this.rows);
    this.geo.rotateX(-Math.PI / 2);

    // Nose strip dims (XY plane)
    this.noseCols = 28;
    this.noseRows = 22;
    this.noseCenterY = -3.08;
    this.noseHalfW = 2.15;
    this.noseHalfH = 1.08;
    this.noseGeo = new THREE.PlaneGeometry(this.noseHalfW * 2, this.noseHalfH * 2, this.noseCols, this.noseRows);

    // Charcoal-slate pore strip so white/yellow flakes & blackheads pop dramatically!
    this.mat = new THREE.MeshPhysicalMaterial({
      color: 0x3a3531,
      roughness: 0.32,
      metalness: 0.04,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
    });

    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.castShadow = true;
    this.group.add(this.mesh);

    this.noseMesh = new THREE.Mesh(this.noseGeo, this.mat);
    this.noseMesh.castShadow = true;
    this.noseMesh.visible = false;
    this.group.add(this.noseMesh);

    // Peel pull-tab handle + subtle chevron cue
    this.tabMat = new THREE.MeshStandardMaterial({
      color: 0xb08b63,
      emissive: 0x8a6a52,
      emissiveIntensity: 0.3,
      roughness: 0.4,
      side: THREE.DoubleSide,
    });
    this.tabGroup = new THREE.Group();
    const tabPad = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.06, 0.45), this.tabMat);
    const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.32, 3), this.tabMat);
    arrow.rotation.x = -Math.PI / 2;
    arrow.scale.set(1.2, 0.3, 1.0);
    arrow.position.set(0, 0.05, -0.36);
    this.arrowMesh = arrow;
    this.tabGroup.add(tabPad, arrow);
    this.group.add(this.tabGroup);

    this.attachedGroup = new THREE.Group();
    this.group.add(this.attachedGroup);
    this.capturedItems = [];
    this._flakeGeo = new THREE.IcosahedronGeometry(0.028, 1);
    this._plugGeo = new THREE.CylinderGeometry(0.015, 0.032, 0.17, 7);
    this._onComplete = null;
  }

  apply(sizeMode = 'regular', zone = 'scalp', onComplete = null) {
    this.sizeMode = sizeMode;
    this.zone = zone;
    this._onComplete = onComplete;
    this.state = 'bonding';
    this.bondTimer = 0;
    this.peelProgress = 0;

    this.clearCaptured();
    this.mat.roughness = 0.26;
    this.mat.opacity = 0.84;
    this.mat.color.setHex(0x47413c);
    this.arrowMesh.visible = false;
    this.group.visible = true;

    if (zone === 'face') {
      this.mesh.visible = false;
      this.noseMesh.visible = true;
      this.noseHalfW = sizeMode === 'large' ? 2.55 : 2.1;
      this.noseHalfH = sizeMode === 'large' ? 1.28 : 1.04;
      this.lastCapturedY = this.noseCenterY - this.noseHalfH - 0.1;
      this.tabGroup.rotation.set(Math.PI * 0.42, 0, 0);
      this.arrowMesh.rotation.set(-Math.PI / 2, 0, 0);
    } else {
      this.mesh.visible = true;
      this.noseMesh.visible = false;
      this.halfLen = sizeMode === 'large' ? 4.2 : 3.1;
      this.halfW = 1.38;
      this.lastCapturedZ = this.centerZ + this.halfLen + 0.1;
      this.tabGroup.rotation.set(0, 0, 0);
      this.arrowMesh.rotation.set(-Math.PI / 2, 0, 0);
    }

    this._updateDeformedGeometry();
  }

  hide() {
    this.group.visible = false;
    this.state = 'idle';
    this._onComplete = null;
    this.clearCaptured();
  }

  isNearPullTab(worldPos) {
    if (!this.group.visible || !worldPos) return false;
    return worldPos.distanceTo(this.tabGroup.position) <= 2.35;
  }

  clearCaptured() {
    while (this.attachedGroup.children.length > 0) {
      const m = this.attachedGroup.children[0];
      this.attachedGroup.remove(m);
      m.material?.dispose();
    }
    this.capturedItems = [];
  }

  update(dt) {
    if (!this.group.visible) return;
    if (this.state === 'bonding') {
      this.bondTimer += dt;
      const t = Math.min(1, this.bondTimer / this.bondDuration);
      this.mat.roughness = THREE.MathUtils.lerp(0.26, 0.86, t);
      this.mat.opacity = THREE.MathUtils.lerp(0.84, 0.96, t);
      this.mat.color.setHex(0x3a3531);
      if (t >= 1) {
        this.state = 'ready';
        this.arrowMesh.visible = true;
      }
      this._updateDeformedGeometry();
    } else if (this.state === 'ready') {
      const pulse = 0.4 + 0.4 * Math.sin(performance.now() * 0.006);
      this.tabMat.emissiveIntensity = pulse;
    }
  }

  peelStep(deltaRatio, softness, onItemsCaptured) {
    if (this.state !== 'ready' && this.state !== 'peeling') return;
    this.state = 'peeling';
    this.peelProgress = THREE.MathUtils.clamp(this.peelProgress + deltaRatio, 0, 1);

    if (this.zone === 'face') {
      const peelY = THREE.MathUtils.lerp(
        this.noseCenterY - this.noseHalfH,
        this.noseCenterY + this.noseHalfH,
        this.peelProgress
      );
      if (peelY > this.lastCapturedY && this.plugs) {
        const picked = this.plugs.captureNoseStripArea(
          -this.noseHalfW,
          this.noseHalfW,
          this.lastCapturedY,
          peelY,
          softness
        );
        this.lastCapturedY = peelY;
        if (picked.length > 0) {
          this._attachCapturedMeshes(picked);
          if (onItemsCaptured) onItemsCaptured(picked);
        }
      }
    } else {
      const peelZ = THREE.MathUtils.lerp(
        this.centerZ + this.halfLen,
        this.centerZ - this.halfLen,
        this.peelProgress
      );
      if (peelZ < this.lastCapturedZ) {
        const picked = this.flakes.captureStripArea(
          this.centerZ,
          this.halfLen,
          this.halfW * 0.98,
          peelZ,
          this.lastCapturedZ,
          softness
        );
        this.lastCapturedZ = peelZ;
        if (picked.length > 0) {
          this._attachCapturedMeshes(picked);
          if (onItemsCaptured) onItemsCaptured(picked);
        }
      }
    }

    this._updateDeformedGeometry();

    if (this.peelProgress >= 0.995 && this.state !== 'done') {
      this.state = 'done';
      if (this._onComplete) {
        const cb = this._onComplete;
        this._onComplete = null;
        cb(this.capturedItems);
      }
    }
  }

  _attachCapturedMeshes(items) {
    for (const it of items) {
      this.capturedItems.push(it);
      if (this.attachedGroup.children.length >= 260) continue;

      if (this.zone === 'face') {
        const m = new THREE.Mesh(
          this._plugGeo,
          new THREE.MeshStandardMaterial({ color: it.colorHex || 0xf3e2a6, roughness: 0.42 })
        );
        const ls = it.lenScale || 0.95;
        m.scale.set(ls, ls, ls);
        m.rotation.x = Math.PI / 2;
        m.userData = { localX: it.localX, localY: it.localY - this.noseCenterY };
        this.attachedGroup.add(m);
      } else {
        const m = new THREE.Mesh(
          this._flakeGeo,
          new THREE.MeshStandardMaterial({ color: it.colorHex || 0xf4e8c6, roughness: 0.78 })
        );
        const s = it.kind === 'plaque' ? 1.75 : it.kind === 'clump' ? 1.15 : 0.75;
        m.scale.set(s, s * 0.3, s);
        m.userData = { localX: it.localX, localZ: it.localZ };
        this.attachedGroup.add(m);
      }
    }
  }

  _evalStripPoint(localX, localZ) {
    const normZ = localZ / this.halfLen;
    const contour = 0.84 + 0.16 * Math.cos(normZ * Math.PI * 0.85) - 0.1 * Math.pow(normZ, 4);
    const shapedX = localX * contour;

    const worldZ = this.centerZ + localZ;
    const peelZ = THREE.MathUtils.lerp(this.halfLen, -this.halfLen, this.peelProgress);
    const baseX = partCenterX(worldZ) + shapedX;

    if (localZ <= peelZ) {
      const y = getScalpHeight(baseX, worldZ) + 0.038;
      return new THREE.Vector3(baseX, y, worldZ);
    }

    const distPeeled = localZ - peelZ;
    const anchorX = partCenterX(this.centerZ + peelZ) + shapedX;
    const anchorY = getScalpHeight(anchorX, this.centerZ + peelZ) + 0.04;
    const curlAngle = Math.min(Math.PI * 0.92, distPeeled * 0.55);
    const liftY = Math.sin(curlAngle) * distPeeled * 0.72 + distPeeled * 0.42;
    const backZ =
      this.centerZ +
      peelZ -
      (1 - Math.cos(curlAngle)) * distPeeled * 0.55 +
      Math.cos(curlAngle) * distPeeled * 0.35;
    return new THREE.Vector3(anchorX, anchorY + liftY, backZ);
  }

  _evalNoseShape(localX, localY) {
    // Classic contoured butterfly nose pore strip silhouette:
    // Upper notch narrows across nasal bridge; wings flare cleanly across nostrils
    const normY = THREE.MathUtils.clamp(localY / this.noseHalfH, -1, 1);
    const wingW = normY < 0.15 ? 1.0 - 0.12 * Math.pow((normY + 0.35) / 0.9, 2) : THREE.MathUtils.lerp(0.92, 0.48, (normY - 0.15) / 0.85);
    const shapedX = localX * wingW;
    // Slight soft bridge notch at top center
    const bridgeNotch = normY > 0.4 ? -0.18 * Math.exp(-shapedX * shapedX * 1.8) * ((normY - 0.4) / 0.6) : 0;
    const shapedY = localY + bridgeNotch;
    return { shapedX, shapedY };
  }

  _evalNosePoint(localX, localY, shapeAlready = false) {
    const { shapedX, shapedY } = shapeAlready
      ? { shapedX: localX, shapedY: localY }
      : this._evalNoseShape(localX, localY);

    const peelLocalY = THREE.MathUtils.lerp(-this.noseHalfH, this.noseHalfH, this.peelProgress);
    if (localY >= peelLocalY) {
      const worldY = this.noseCenterY + shapedY;
      const n = getFaceNormal(shapedX, worldY);
      return new THREE.Vector3(shapedX, worldY, getFaceZ(shapedX, worldY)).addScaledVector(n, 0.072);
    }

    const distPeeled = peelLocalY - localY;
    const anchorY = this.noseCenterY + peelLocalY;
    const anchorZ = getFaceZ(shapedX, anchorY) + 0.04;
    const curlAngle = Math.min(Math.PI * 0.88, distPeeled * 0.82);
    const liftZ = Math.sin(curlAngle) * distPeeled * 0.82 + distPeeled * 0.45;
    const upY =
      anchorY +
      (1 - Math.cos(curlAngle)) * distPeeled * 0.72 -
      Math.cos(curlAngle) * distPeeled * 0.25;
    return new THREE.Vector3(shapedX, upY, anchorZ + liftZ);
  }

  _updateDeformedGeometry() {
    if (this.zone === 'face') {
      const pos = this.noseGeo.attributes.position;
      let idx = 0;
      for (let r = 0; r <= this.noseRows; r++) {
        // PlaneGeometry rows go top (+Y) to bottom (-Y)
        const v = r / this.noseRows;
        const localY = this.noseHalfH - v * (this.noseHalfH * 2);
        for (let c = 0; c <= this.noseCols; c++) {
          const u = c / this.noseCols;
          const localX = -this.noseHalfW + u * (this.noseHalfW * 2);
          const pt = this._evalNosePoint(localX, localY, false);
          pos.setXYZ(idx, pt.x, pt.y, pt.z);
          idx++;
        }
      }
      pos.needsUpdate = true;
      this.noseGeo.computeVertexNormals();

      const tabPt = this._evalNosePoint(0, -this.noseHalfH - 0.12, true);
      this.tabGroup.position.copy(tabPt);
      this.tabGroup.position.z += 0.05;

      for (const m of this.attachedGroup.children) {
        const { localX, localY } = m.userData;
        const p = this._evalNosePoint(localX, localY, true);
        m.position.copy(p);
        m.position.z -= 0.025;
      }
      return;
    }

    const pos = this.geo.attributes.position;
    let idx = 0;
    for (let r = 0; r <= this.rows; r++) {
      const v = r / this.rows;
      const localZ = -this.halfLen + v * (this.halfLen * 2);
      for (let c = 0; c <= this.cols; c++) {
        const u = c / this.cols;
        const localX = -this.halfW + u * (this.halfW * 2);
        const pt = this._evalStripPoint(localX, localZ);
        pos.setXYZ(idx, pt.x, pt.y, pt.z);
        idx++;
      }
    }
    pos.needsUpdate = true;
    this.geo.computeVertexNormals();

    const tabPt = this._evalStripPoint(0, this.halfLen + 0.15);
    this.tabGroup.position.copy(tabPt);
    this.tabGroup.position.y += 0.03;

    for (const m of this.attachedGroup.children) {
      const { localX, localZ } = m.userData;
      const p = this._evalStripPoint(localX, localZ);
      m.position.copy(p);
      m.position.y -= 0.02;
    }
  }

  createTrophyMesh() {
    const g = new THREE.Group();

    if (this.zone === 'face') {
      // Sculpted charcoal butterfly nose pore strip covered in upright yellow-brown extracted blackheads!
      const stripGeo = new THREE.PlaneGeometry(this.noseHalfW * 2, this.noseHalfH * 2, 24, 18);
      stripGeo.rotateX(-Math.PI / 2);
      const pos = stripGeo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const lx = pos.getX(i);
        const ly = -pos.getZ(i); // Plane XZ after rotateX(-PI/2)
        const { shapedX, shapedY } = this._evalNoseShape(lx, ly);
        // Arch gently like the bridge of a peeled nose strip
        const arch = 0.52 * Math.cos((shapedX / this.noseHalfW) * 1.25);
        pos.setX(i, shapedX);
        pos.setY(i, arch);
        pos.setZ(i, -shapedY);
      }
      stripGeo.computeVertexNormals();

      const stripMat = new THREE.MeshStandardMaterial({ color: 0x2c2825, roughness: 0.86, side: THREE.DoubleSide });
      const strip = new THREE.Mesh(stripGeo, stripMat);
      g.add(strip);

      const mats = [stripMat];
      for (const it of this.capturedItems.slice(0, 260)) {
        const pMat = new THREE.MeshStandardMaterial({ color: it.colorHex || 0xf3e2a6, roughness: 0.42 });
        mats.push(pMat);
        const m = new THREE.Mesh(this._plugGeo, pMat);
        const lx = it.localX;
        const arch = 0.52 * Math.cos((lx / this.noseHalfW) * 1.25);
        const ls = it.lenScale || 0.95;
        m.position.set(lx, arch + 0.08 * ls, -(it.localY - this.noseCenterY));
        m.scale.set(ls, ls * 1.1, ls);
        m.rotation.set((Math.random() - 0.5) * 0.25, 0, -lx * 0.22);
        g.add(m);
      }

      g.userData.dispose = () => {
        stripGeo.dispose();
        for (const mat of mats) mat.dispose();
      };
      return g;
    }

    // Scalp charcoal pore strip trophy
    const stripGeo = new THREE.PlaneGeometry(this.halfW * 2, this.halfLen * 2, 16, 28);
    stripGeo.rotateX(-Math.PI / 2);
    const pos = stripGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const normZ = z / this.halfLen;
      const contour = 0.84 + 0.16 * Math.cos(normZ * Math.PI * 0.85) - 0.1 * Math.pow(normZ, 4);
      pos.setX(i, x * contour);
      pos.setY(i, 0.24 * Math.cos((z / this.halfLen) * 1.1));
    }
    stripGeo.computeVertexNormals();

    const stripMat = new THREE.MeshStandardMaterial({ color: 0x2f2b28, roughness: 0.86, side: THREE.DoubleSide });
    const strip = new THREE.Mesh(stripGeo, stripMat);
    g.add(strip);

    const mats = [stripMat];
    for (const it of this.capturedItems.slice(0, 260)) {
      const fMat = new THREE.MeshStandardMaterial({ color: it.colorHex || 0xf4e8c6, roughness: 0.72 });
      mats.push(fMat);
      const m = new THREE.Mesh(this._flakeGeo, fMat);
      const z = it.localZ;
      const normZ = z / this.halfLen;
      const contour = 0.84 + 0.16 * Math.cos(normZ * Math.PI * 0.85) - 0.1 * Math.pow(normZ, 4);
      const arch = 0.24 * Math.cos((z / this.halfLen) * 1.1);
      const s = it.kind === 'plaque' ? 1.8 : it.kind === 'clump' ? 1.18 : 0.75;
      m.position.set(it.localX * contour, arch + 0.045, z);
      m.scale.set(s, s * 0.28, s);
      m.rotation.set(Math.random() * 2, Math.random() * 3, Math.random() * 2);
      g.add(m);
    }
    g.userData.dispose = () => {
      stripGeo.dispose();
      for (const mat of mats) mat.dispose();
    };
    return g;
  }
}
