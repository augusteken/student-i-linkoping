import * as THREE from 'three';
// Streams static instances around the player. items: flat array stride 7: x,y,z,rotY,scale,tint(0..1),variant
const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), P = new THREE.Vector3(), S = new THREE.Vector3(), CO = new THREE.Color();
export class Stream {
  constructor(scene, parts, items, radius, cap, opt = {}) {
    this.items = items; this.r = radius; this.cap = cap; this.opt = opt; this.lx = 1e9; this.C = 48; this.cells = new Map(); this.moved = false;
    for (let i = 0; i < items.length; i += 7) { const k = Math.floor(items[i] / this.C) + ',' + Math.floor(items[i + 2] / this.C); let a = this.cells.get(k); if (!a) this.cells.set(k, a = []); a.push(i); }
    this.meshes = parts.map(p => { const m = new THREE.InstancedMesh(p.geo, p.mat, cap); m.count = 0; m.castShadow = !!p.shadow; m.receiveShadow = p.recv !== false; m.frustumCulled = false; if (p.depth) m.customDepthMaterial = p.depth; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(m); return m; });
    for (const m of this.meshes.slice(1)) m.instanceMatrix = this.meshes[0].instanceMatrix;
    if (opt.color) { const c = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3); for (const m of this.meshes) m.instanceColor = c; }
  }
  update(x, z, force) {
    if (!force && Math.hypot(x - this.lx, z - this.lz) < (this.opt.step || 10)) return; this.lx = x; this.lz = z; const { items: I, C, r } = this, m0 = this.meshes[0]; let n = 0;
    for (let i = Math.floor((x - r) / C); i <= Math.floor((x + r) / C); i++) for (let j = Math.floor((z - r) / C); j <= Math.floor((z + r) / C); j++) { const a = this.cells.get(i + ',' + j); if (!a) continue; for (const o of a) { if (n >= this.cap) break; const dx = I[o] - x, dz = I[o + 2] - z; if (dx * dx + dz * dz > r * r || I[o + 4] === 0) continue; const s = I[o + 4]; P.set(I[o], I[o + 1], I[o + 2]); Q.setFromEuler(E.set(0, I[o + 3], 0)); S.setScalar(s); if (this.opt.vary) S.y *= .88 + .24 * I[o + 5]; M.compose(P, Q, S).toArray(m0.instanceMatrix.array, n * 16); if (this.opt.color) { this.opt.color(CO, I[o + 5], I[o + 6]); m0.instanceColor.setXYZ(n, CO.r, CO.g, CO.b); } n++; } }
    for (const m of this.meshes) m.count = n; m0.instanceMatrix.needsUpdate = true; if (this.opt.color) m0.instanceColor.needsUpdate = true;
  }
}
