// Campus Valla, modelled after photos of each building (Akademiska Hus, Wikipedia). Keyed on OSM id.
import * as THREE from 'three';
import { MAP, clamp, lerp, rng, segDist } from './util.js';
import { heightAt, isFree, land, landAt } from './terrain.js';
import { Kit } from './geo.js'; import { canvasTex, U } from './textures.js';
// st: 10 crimson ribbed metal, 11 ivy on concrete, 12 punched cassettes, 13 rainbow panels, 14 campus brick, 15 Key-huset, 16 Fysikhuset, 17 glass pavilion with black timber, 18 tall steel curtain wall
export const CAMPUS = {
  1750706: { st: 10, fl: 2, fh: 4.1, shape: 'flat', col: '#8a1c2f', rc: '#3c3e42', L: 'A' },
  1748510: { st: 10, fl: 2, fh: 4.4, shape: 'flat', col: '#8a1c2f', rc: '#3c3e42', L: 'B', bay: 1 },
  1897886: { st: 11, fl: 2, fh: 4.9, shape: 'flat', col: '#97928a', rc: '#4a4c4d', L: 'C' },
  392687: { st: 14, fl: 3, fh: 3.7, shape: 'flat', col: '#a8583a', rc: '#3f5650', L: 'D' },
  23524764: { st: 14, fl: 2, fh: 3.7, shape: 'flat', col: '#b9653f', rc: '#4a4c4d', L: 'E' },
  93630808: { st: 14, fl: 3, fh: 3.2, shape: 'hipped', col: '#a5553c', rc: '#5d3730', L: 'T' },
  39439117: { st: 15, fl: 3, fh: 4, shape: 'flat', col: '#8d3b2d', rc: '#55585a', L: 'Key', cornice: 1 },
  392686: { st: 2, fl: 2, fh: 3, shape: 'hipped', col: '#8a3527', rc: '#55524f', L: 'I' },
  1330515: { st: 16, fl: 3, fh: 3.8, shape: 'flat', col: '#a25540', rc: '#6a5b52', L: 'F' },
  39225035: { st: 18, fl: 5, fh: 2, shape: 'flat', col: '#2a2d30', rc: '#3b3e41', L: 'Zenit', canopy: 1 },
  39439115: { st: 12, fl: 8, fh: 3.9, shape: 'flat', col: '#842523', rc: '#3c3e42', L: '', cube: 1 },
  41873972: { st: 17, fl: 1, fh: 4.6, shape: 'flat', col: '#26262a', rc: '#6f7376', L: '' },
  6520163: { st: 13, fl: 3, fh: 3.6, shape: 'flat', col: '#9a9d9e', rc: '#4a4c4d', L: '' },
  259267135: { st: 1, fl: 2, fh: 3, shape: 'gabled', col: '#51332b', rc: '#a5623c', rs: 20, L: '' },
  206016613: { st: 6, fl: 1, fh: 7, shape: 'gabled', col: '#b4b7ba', rc: '#8f9497', L: 'L' },
  3478642: { st: 6, fl: 1, fh: 4.3, shape: 'flat', col: '#cbc8bd', rc: '#b9b8b2', L: '' },
  25534514: { st: 10, fl: 2, fh: 4.6, shape: 'flat', col: '#858b90', rc: '#5c6266', L: 'Campushallen' },
  178358483: { st: 19, fl: 3, fh: 2.95, shape: 'flat', col: '#6b5a50', rc: '#3a3a3b', L: '' }, // not campus: the Flamman student flats
};
const CX = -716; // Corson, the campus main walk, runs straight along this x
export function campusExtras(scene, infos) {
  const std = o => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .55, metalness: .1, ...o }); const K = new Kit(), S = new Kit(), GL = new Kit(), LM = new Kit(); const letters = []; const r = rng(8);
  for (const id in CAMPUS) { const c = CAMPUS[id], I = infos.get(+id); if (!I) continue; const E = I.edges.filter(e => e.len > 5);
    const near = E.map(e => ({ e, d: Math.abs((e.ax + e.bx) / 2 - CX) + (Math.abs(e.nx) > .8 && Math.sign(CX - (e.ax + e.bx) / 2) === Math.sign(e.nx) ? 0 : 40) - Math.min(e.len, 40) * .3 })).sort((a, b) => a.d - b.d)[0]?.e;
    if (c.L && near) { const e = near, big = c.L.length === 1, h = big ? 2.1 : 1.5, w = c.L.length * h * .62; const t = clamp(1 - (w / 2 + 1.6) / e.len, .5, 1); letters.push({ t: c.L, x: lerp(e.bx, e.ax, 1 - t) + e.nx * .12, z: lerp(e.bz, e.az, 1 - t) + e.nz * .12, y: I.y1 - h * .5 - (c.st === 15 ? 1.6 : .6), nx: e.nx, nz: e.nz, h, w });
      // blue information pylon out front
      const px = (e.ax + e.bx) / 2 + e.nx * 5, pz = (e.az + e.bz) / 2 + e.nz * 5; const o = landAt(px, pz); if (land[o + 2] < 60) { const y = heightAt(px, pz), a = Math.atan2(e.nx, e.nz) + Math.PI / 2; K.box(1.0, 3.3, .28, px, y + 1.65, pz, '#14509a', a); K.box(1.02, .75, .3, px, y + 1.5, pz, '#d9dde0', a); K.box(1.06, .12, .34, px, y + .06, pz, '#5b5f62', a); for (const s of [1, -1]) letters.push({ t: c.L, x: px + Math.sin(a) * .16 * s, z: pz + Math.cos(a) * .16 * s, y: y + 2.7, nx: Math.sin(a) * s, nz: Math.cos(a) * s, h: big ? .62 : .32, w: .9 }); } }
    if (c.canopy) { // Zenit: huge thin roof on V-shaped struts
      for (const e of E) { const n = Math.max(1, Math.round(e.len / 8)); if (e.len < 12) continue; for (let i = 0; i <= n; i++) { const x = lerp(e.ax, e.bx, i / n) + e.nx * .7, z = lerp(e.az, e.bz, i / n) + e.nz * .7, g = heightAt(x, z), tx = -e.nz, tz = e.nx; S.cyl(.17, .17, I.y1 - g - 2, x, (g + I.y1 - 2) / 2, z, '#2b2e31', 0, 0, 12); for (const q of [-1.7, 1.7]) for (const o of [0, 1.9]) S.tube([x, I.y1 - 2.1, z], [x + tx * q + e.nx * o, I.y1 + .1, z + tz * q + e.nz * o], .06, '#2b2e31', 7); } } }
    if (c.bay) for (const e of E) if (e.nx > .9 && Math.abs(e.ax - CX) < 40 && e.len > 20) for (let i = 1; i < Math.floor(e.len / 26); i++) { const z = lerp(e.az, e.bz, i * 26 / e.len), x = lerp(e.ax, e.bx, i * 26 / e.len); K.box(2.4, 5.2, 4.2, x + 1.1, I.y1 - 2.2, z, '#8d6a70'); GL.box(2.44, 2.3, 3.3, x + 1.12, I.y1 - 2.7, z, '#ffffff'); GL.box(1.7, 2.3, 4.24, x + 1.2, I.y1 - 2.7, z, '#ffffff'); } // mauve bay windows on B-huset
    if (c.st === 10 && c.L.length === 1) { const n = 14; for (let i = 0; i < n; i++) { const x = lerp(I.bb[0], I.bb[2], .1 + r() * .8), z = lerp(I.bb[1], I.bb[3], .06 + i / n * .88); const b = I.b.p, inP = (X, Z) => { let q = false; for (let k = 0, j = b.length - 2; k < b.length; j = k, k += 2) if ((b[k + 1] > Z) !== (b[j + 1] > Z) && X < (b[j] - b[k]) * (Z - b[k + 1]) / (b[j + 1] - b[k + 1]) + b[k]) q = !q; for (const h of I.b.h || []) { let w = false; for (let k = 0, j = h.length - 2; k < h.length; j = k, k += 2) if ((h[k + 1] > Z) !== (h[j + 1] > Z) && X < (h[j] - h[k]) * (Z - h[k + 1]) / (h[j + 1] - h[k + 1]) + h[k]) w = !w; if (w) return false; } return q; }; if ([[-6, -5], [6, -5], [6, 5], [-6, 5], [0, 0]].every(([q, w]) => inP(x + q, z + w))) K.box(10, 3, 8, x, I.y1 + 1.5, z, '#7d1c30'); } }
    if (+id === 25534514) for (let i = 0; i < 3; i++) { const x = lerp(I.bb[0], I.bb[2], .5), z = lerp(I.bb[1], I.bb[3], .25 + i * .22); K.box(16, 2.6, 11, x, I.y1 + 1.3, z, '#8fa39b'); }
    if (+id === 1330515) for (const e of E) if (e.len > 13 && e.len < 24) { const m = [(e.ax + e.bx) / 2, (e.az + e.bz) / 2], w = e.len * .5, sh = new THREE.Shape([new THREE.Vector2(-w, 0), new THREE.Vector2(w, 0), new THREE.Vector2(w * .22, 2.2), new THREE.Vector2(w * .22, 2.9), new THREE.Vector2(-w * .22, 2.9), new THREE.Vector2(-w * .22, 2.2)]); const g = new THREE.ExtrudeGeometry(sh, { depth: .5, bevelEnabled: false }); K.add(g, '#d8c9a2', new THREE.Matrix4().makeTranslation(m[0] - e.nx * .4, I.y1, m[1] - e.nz * .4).multiply(new THREE.Matrix4().makeRotationY(Math.atan2(e.nx, e.nz)))); } // stepped gables
  }
  // Corson: the brown timber gantries with white bell lamps
  const bells = []; for (let z = 512; z < 1100; z += 46) { const x = CX + ((z / 46 | 0) % 2 ? 4.2 : -4.2); if (land[landAt(x, z) + 2] > 60 || land[landAt(x + 1.6, z) + 2] > 60) continue; const y = heightAt(x, z); for (const q of [-.75, .75]) { K.box(.24, 4.3, .24, x + q, y + 2.15, z, '#3d2a22'); K.box(.4, .3, .4, x + q, y + .15, z, '#6d6a66'); } K.box(3.6, .22, .22, x, y + 4.05, z, '#3d2a22'); for (const q of [-1.65, -1.15, 1.15, 1.65]) { S.cyl(.012, .012, .3, x + q, y + 3.8, z, '#bbb'); K.cyl(.26, .08, .3, x + q, y + 3.52, z, '#eceae4', 0, 0, 16); LM.sph(.09, x + q, y + 3.4, z, '#ffffff'); } bells.push({ x, y: y + 3.3, z, t: 0 }); }
  const add = (k, m) => { if (!k.g.length) return; const e = new THREE.Mesh(k.build(), m); e.castShadow = e.receiveShadow = true; scene.add(e); return e; }; add(K, std()); add(S, std({ metalness: .6, roughness: .35 })); add(GL, new THREE.MeshStandardMaterial({ color: 0x1a2024, roughness: .05, metalness: .7 })); const lm = new THREE.MeshStandardMaterial({ color: 0x999999, emissive: 0xffd9a8, emissiveIntensity: 0 }); add(LM, lm);
  // white building letters
  const N = letters.length, C = 256, cols = 8, rows = Math.ceil(N / cols); const tex = canvasTex(cols * C, rows * C, g => { g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff'; letters.forEach((l, i) => { const x = i % cols * C + C / 2, y = Math.floor(i / cols) * C + C / 2; g.font = l.t.length === 1 ? '700 230px Helvetica,Arial' : '700 ' + Math.min(200, 420 / l.t.length) + 'px Helvetica,Arial'; g.fillText(l.t, x, y + 8, C - 6); }); }); const p = [], u = [], n = []; letters.forEach((l, i) => { const s = l.t.length === 1 ? l.h / 2 : l.w / 2, tx = l.nz, tz = -l.nx, U0 = i % cols / cols, V1 = 1 - Math.floor(i / cols) / rows; const q = (a, b) => { p.push(l.x + tx * a * s, l.y + b * s, l.z + tz * a * s); u.push(U0 + (a + 1) / 2 / cols, V1 - (1 - b) / 2 / rows); n.push(l.nx, 0, l.nz); }; for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) q(a, b); });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); scene.add(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: tex, transparent: true, depthWrite: false, roughness: .5, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: .06 })));
  return { bells, tick: () => { lm.emissiveIntensity = 7 * U.night.value; } };
}
