import * as THREE from '../vendor/three.module.min.js';

const LEAF_SIZE = 8;
const MAX_DEPTH = 28;

// Supply one per independent ray consumer. Omitting the output argument gives
// callers a durable result, including its vectors, even across later raycasts.
export function createRayHit() {
  return { distance: Infinity, point: new THREE.Vector3(), normal: new THREE.Vector3(), uv: new THREE.Vector2() };
}

// Lightweight flat-array binary AABB BVH with zero-allocation ray traversal.
export class MeshBVH {
  constructor(geometry) {
    const posAttr = geometry.attributes.position;
    this.pos = posAttr.array;
    this.norm = geometry.attributes.normal ? geometry.attributes.normal.array : null;
    this.uv = geometry.attributes.uv ? geometry.attributes.uv.array : null;

    const idxAttr = geometry.index;
    const triCount = idxAttr ? (idxAttr.count / 3) | 0 : (posAttr.count / 3) | 0;
    this.triCount = triCount;
    // Static meshes already have packed index buffers. Share these like the positions.
    const indices = idxAttr && !idxAttr.isInterleavedBufferAttribute && idxAttr.itemSize === 1 ? idxAttr.array : null;
    this.triVerts = indices || new Uint32Array(triCount * 3);
    this.triOrder = new Uint32Array(triCount);

    const triMin = new Float32Array(triCount * 3);
    const triMax = new Float32Array(triCount * 3);
    const centroids = new Float32Array(triCount * 3);
    const pos = this.pos;

    for (let t = 0; t < triCount; t++) {
      this.triOrder[t] = t;
      const t3 = t * 3;
      const a = idxAttr ? idxAttr.getX(t3) : t3;
      const b = idxAttr ? idxAttr.getX(t3 + 1) : t3 + 1;
      const c = idxAttr ? idxAttr.getX(t3 + 2) : t3 + 2;
      if (!indices) {
        this.triVerts[t3] = a;
        this.triVerts[t3 + 1] = b;
        this.triVerts[t3 + 2] = c;
      }

      const ax = pos[a * 3], ay = pos[a * 3 + 1], az = pos[a * 3 + 2];
      const bx = pos[b * 3], by = pos[b * 3 + 1], bz = pos[b * 3 + 2];
      const cx = pos[c * 3], cy = pos[c * 3 + 1], cz = pos[c * 3 + 2];

      triMin[t3] = Math.min(ax, bx, cx);
      triMin[t3 + 1] = Math.min(ay, by, cy);
      triMin[t3 + 2] = Math.min(az, bz, cz);
      triMax[t3] = Math.max(ax, bx, cx);
      triMax[t3 + 1] = Math.max(ay, by, cy);
      triMax[t3 + 2] = Math.max(az, bz, cz);

      centroids[t3] = (ax + bx + cx) / 3;
      centroids[t3 + 1] = (ay + by + cy) / 3;
      centroids[t3 + 2] = (az + bz + cz) / 3;
    }

    const maxNodes = Math.max(16, triCount * 2 + 2);
    this.bounds = new Float32Array(maxNodes * 6);
    this.first = new Int32Array(maxNodes);
    this.count = new Int32Array(maxNodes);
    this.left = new Int32Array(maxNodes);
    this.right = new Int32Array(maxNodes);
    this._nodeCount = 0;

    if (triCount > 0) {
      this._buildNode(0, triCount, 0, triMin, triMax, centroids);
      // Release the worst-case construction capacity. A subarray would retain it.
      this.bounds = this.bounds.slice(0, this._nodeCount * 6);
      this.first = this.first.slice(0, this._nodeCount);
      this.count = this.count.slice(0, this._nodeCount);
      this.left = this.left.slice(0, this._nodeCount);
      this.right = this.right.slice(0, this._nodeCount);
    }

    this._stack = new Int32Array(64);
    this._stackDist = new Float32Array(64);
  }

  _buildNode(start, end, depth, triMin, triMax, centroids) {
    const nodeIdx = this._nodeCount++;
    const bOff = nodeIdx * 6;
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    let cMinX = Infinity, cMinY = Infinity, cMinZ = Infinity;
    let cMaxX = -Infinity, cMaxY = -Infinity, cMaxZ = -Infinity;

    for (let i = start; i < end; i++) {
      const t3 = this.triOrder[i] * 3;
      if (triMin[t3] < minX) minX = triMin[t3];
      if (triMin[t3 + 1] < minY) minY = triMin[t3 + 1];
      if (triMin[t3 + 2] < minZ) minZ = triMin[t3 + 2];
      if (triMax[t3] > maxX) maxX = triMax[t3];
      if (triMax[t3 + 1] > maxY) maxY = triMax[t3 + 1];
      if (triMax[t3 + 2] > maxZ) maxZ = triMax[t3 + 2];

      const cx = centroids[t3], cy = centroids[t3 + 1], cz = centroids[t3 + 2];
      if (cx < cMinX) cMinX = cx;
      if (cy < cMinY) cMinY = cy;
      if (cz < cMinZ) cMinZ = cz;
      if (cx > cMaxX) cMaxX = cx;
      if (cy > cMaxY) cMaxY = cy;
      if (cz > cMaxZ) cMaxZ = cz;
    }

    this.bounds[bOff] = minX;
    this.bounds[bOff + 1] = minY;
    this.bounds[bOff + 2] = minZ;
    this.bounds[bOff + 3] = maxX;
    this.bounds[bOff + 4] = maxY;
    this.bounds[bOff + 5] = maxZ;

    const n = end - start;
    if (n <= LEAF_SIZE || depth >= MAX_DEPTH) {
      this.first[nodeIdx] = start;
      this.count[nodeIdx] = n;
      return nodeIdx;
    }

    const dx = cMaxX - cMinX;
    const dy = cMaxY - cMinY;
    const dz = cMaxZ - cMinZ;
    const axis = dx >= dy && dx >= dz ? 0 : dy >= dz ? 1 : 2;
    const cMin = axis === 0 ? cMinX : axis === 1 ? cMinY : cMinZ;
    const cMax = axis === 0 ? cMaxX : axis === 1 ? cMaxY : cMaxZ;

    if (cMax - cMin < 1e-6) {
      this.first[nodeIdx] = start;
      this.count[nodeIdx] = n;
      return nodeIdx;
    }

    const split = 0.5 * (cMin + cMax);
    let i = start;
    let j = end - 1;
    while (i <= j) {
      if (centroids[this.triOrder[i] * 3 + axis] < split) {
        i++;
      } else {
        const tmp = this.triOrder[i];
        this.triOrder[i] = this.triOrder[j];
        this.triOrder[j] = tmp;
        j--;
      }
    }

    const mid = i > start && i < end ? i : start + (n >> 1);
    this.count[nodeIdx] = 0;
    this.left[nodeIdx] = this._buildNode(start, mid, depth + 1, triMin, triMax, centroids);
    this.right[nodeIdx] = this._buildNode(mid, end, depth + 1, triMin, triMax, centroids);
    return nodeIdx;
  }

  _hitBox(nodeIdx, ox, oy, oz, invX, invY, invZ, maxDist) {
    const b = nodeIdx * 6;
    const tx1 = (this.bounds[b] - ox) * invX;
    const tx2 = (this.bounds[b + 3] - ox) * invX;
    let tmin = Math.min(tx1, tx2);
    let tmax = Math.max(tx1, tx2);

    const ty1 = (this.bounds[b + 1] - oy) * invY;
    const ty2 = (this.bounds[b + 4] - oy) * invY;
    tmin = Math.max(tmin, Math.min(ty1, ty2));
    tmax = Math.min(tmax, Math.max(ty1, ty2));

    const tz1 = (this.bounds[b + 2] - oz) * invZ;
    const tz2 = (this.bounds[b + 5] - oz) * invZ;
    tmin = Math.max(tmin, Math.min(tz1, tz2));
    tmax = Math.min(tmax, Math.max(tz1, tz2));

    return tmax >= Math.max(0, tmin) && tmin < maxDist ? tmin : Infinity;
  }

  raycast(ray, filterFn = null, out = null) {
    if (this._nodeCount === 0) return null;
    const ox = ray.origin.x, oy = ray.origin.y, oz = ray.origin.z;
    const dx = ray.direction.x, dy = ray.direction.y, dz = ray.direction.z;
    const invX = dx !== 0 ? 1 / dx : 1e30;
    const invY = dy !== 0 ? 1 / dy : 1e30;
    const invZ = dz !== 0 ? 1 / dz : 1e30;

    const rootDist = this._hitBox(0, ox, oy, oz, invX, invY, invZ, Infinity);
    if (rootDist === Infinity) return null;

    const stack = this._stack;
    const stackDist = this._stackDist;
    let sp = 1;
    stack[0] = 0;
    stackDist[0] = rootDist;

    let bestDist = Infinity;
    let bestTri = -1;
    let bestU = 0;
    let bestV = 0;

    const pos = this.pos;
    const triVerts = this.triVerts;
    const triOrder = this.triOrder;

    while (sp > 0) {
      sp--;
      if (stackDist[sp] >= bestDist) continue;
      const nodeIdx = stack[sp];
      const cnt = this.count[nodeIdx];

      if (cnt > 0) {
        const start = this.first[nodeIdx];
        const end = start + cnt;
        for (let k = start; k < end; k++) {
          const tri = triOrder[k];
          const t3 = tri * 3;
          const a = triVerts[t3] * 3;
          const b = triVerts[t3 + 1] * 3;
          const c = triVerts[t3 + 2] * 3;

          const v0x = pos[a], v0y = pos[a + 1], v0z = pos[a + 2];
          const e1x = pos[b] - v0x, e1y = pos[b + 1] - v0y, e1z = pos[b + 2] - v0z;
          const e2x = pos[c] - v0x, e2y = pos[c + 1] - v0y, e2z = pos[c + 2] - v0z;

          const px = dy * e2z - dz * e2y;
          const py = dz * e2x - dx * e2z;
          const pz = dx * e2y - dy * e2x;
          const det = e1x * px + e1y * py + e1z * pz;
          if (det <= 1e-9) continue;

          const invDet = 1 / det;
          const tx = ox - v0x, ty = oy - v0y, tz = oz - v0z;
          const u = (tx * px + ty * py + tz * pz) * invDet;
          if (u < -1e-6 || u > 1.000001) continue;

          const qx = ty * e1z - tz * e1y;
          const qy = tz * e1x - tx * e1z;
          const qz = tx * e1y - ty * e1x;
          const v = (dx * qx + dy * qy + dz * qz) * invDet;
          if (v < -1e-6 || u + v > 1.000001) continue;

          const t = (e2x * qx + e2y * qy + e2z * qz) * invDet;
          if (t <= 0 || t >= bestDist) continue;

          if (filterFn && !filterFn(ox + dx * t, oy + dy * t, oz + dz * t)) continue;
          bestDist = t;
          bestTri = tri;
          bestU = u;
          bestV = v;
        }
      } else {
        const lIdx = this.left[nodeIdx];
        const rIdx = this.right[nodeIdx];
        const dL = this._hitBox(lIdx, ox, oy, oz, invX, invY, invZ, bestDist);
        const dR = this._hitBox(rIdx, ox, oy, oz, invX, invY, invZ, bestDist);
        if (dL < bestDist && dR < bestDist) {
          // Push farther node first so nearer node pops first
          if (dL <= dR) {
            stack[sp] = rIdx; stackDist[sp++] = dR;
            stack[sp] = lIdx; stackDist[sp++] = dL;
          } else {
            stack[sp] = lIdx; stackDist[sp++] = dL;
            stack[sp] = rIdx; stackDist[sp++] = dR;
          }
        } else if (dL < bestDist) {
          stack[sp] = lIdx; stackDist[sp++] = dL;
        } else if (dR < bestDist) {
          stack[sp] = rIdx; stackDist[sp++] = dR;
        }
      }
    }

    if (bestTri < 0) return null;

    const u = Math.max(0, Math.min(1, bestU));
    const v = Math.max(0, Math.min(1, bestV));
    const w = Math.max(0, 1 - u - v);
    const t3 = bestTri * 3;
    const ia = triVerts[t3], ib = triVerts[t3 + 1], ic = triVerts[t3 + 2];

    const hit = out || createRayHit();
    hit.distance = bestDist;
    hit.point.set(ox + dx * bestDist, oy + dy * bestDist, oz + dz * bestDist);
    if (this.norm) {
      const a3 = ia * 3, b3 = ib * 3, c3 = ic * 3;
      hit.normal.set(
        w * this.norm[a3] + u * this.norm[b3] + v * this.norm[c3],
        w * this.norm[a3 + 1] + u * this.norm[b3 + 1] + v * this.norm[c3 + 1],
        w * this.norm[a3 + 2] + u * this.norm[b3 + 2] + v * this.norm[c3 + 2]
      ).normalize();
    } else {
      hit.normal.set(0, 1, 0);
    }

    if (this.uv) {
      const a2 = ia * 2, b2 = ib * 2, c2 = ic * 2;
      if (!hit.uv) hit.uv = new THREE.Vector2();
      hit.uv.set(
        w * this.uv[a2] + u * this.uv[b2] + v * this.uv[c2],
        w * this.uv[a2 + 1] + u * this.uv[b2 + 1] + v * this.uv[c2 + 1]
      );
    } else {
      hit.uv = null;
    }
    return hit;
  }
}
