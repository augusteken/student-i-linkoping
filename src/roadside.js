import { MAP, Grid, segDist } from './util.js';
// Finds room beside the road for things the map only marks as a point, often on the road's centre line
const grid = new Grid(64), CORSO = r => r.nm === 'Corson', DRIVE = r => r.c < 14, KEEP = r => DRIVE(r) || r.cy || r.c === 15; // carriageways and bike paths must stay clear
for (const r of MAP.r) if (r.tu !== 1 && r.c < 20) grid.add([r.bb[0] - r.w, r.bb[1] - r.w, r.bb[2] + r.w, r.bb[3] + r.w], r);

// metres from a point to the nearest edge of a road or bike path (negative = on it); walk: footpaths and pavements count too
export function wayGap(x, z, R = 3, walk = false) { let g = R; grid.q(x - R, z - R, x + R, z + R, r => { if (r.dk || !walk && !KEEP(r)) return; const h = r.w / 2 + (walk && r.sw && DRIVE(r) ? 2.2 : 0); for (let k = 0; k + 3 < r.p.length; k += 2) g = Math.min(g, segDist(x, z, r.p[k], r.p[k + 1], r.p[k + 2], r.p[k + 3]).d - h); }); return g; }

function host(x, z) { // the street a point belongs to
  let b = null; grid.q(x - 25, z - 25, x + 25, z + 25, r => { if (!DRIVE(r) && !CORSO(r)) return; for (let k = 0; k + 3 < r.p.length; k += 2) { const s = segDist(x, z, r.p[k], r.p[k + 1], r.p[k + 2], r.p[k + 3]), e = Math.max(0, s.d - r.w / 2) + (r.c > 11 ? 3 : 0) + s.d * .01; if (e < 16 && (!b || e < b.e)) b = { e, r, k, s }; } }); return b;
}
function along(r, k, t, d) { // point and direction d metres further along a street, or null past its end
  const p = r.p; for (; ;) { const dx = p[k + 2] - p[k], dz = p[k + 3] - p[k + 1], L = Math.hypot(dx, dz) || 1e-6, at = t * L + d; if (at >= 0 && at <= L) return { x: p[k] + dx * at / L, z: p[k + 1] + dz * at / L, dx: dx / L, dz: dz / L }; if (at < 0) { if (!k) return null; k -= 2; t = 1; d = at; } else { if (k + 5 >= p.length) return null; k += 2; t = 0; d = at - L; } }
}
// Closest free spot beside the street for a w x d footprint whose front (+z) faces the traffic. u0..u1 along, v0..v1 across.
// free(x, z) rejects other obstacles. Returns { x, z, a, dx, dz, side } or null when nothing fits.
export function roadside(x, z, { u0, u1, v0, v1, pad = .4, reach = 24, deep = 6, walk = true }, free = () => true) {
  const h = host(x, z); if (!h) return null; const { r, k, s } = h, o = along(r, k, s.t, 0), lat = (x - o.x) * -o.dz + (z - o.z) * o.dx, base = r.w / 2 + (walk && r.sw ? 2.2 : 0) + pad + v1 + .05, want = Math.max(base, Math.abs(lat)); const C = [];
  for (let sh = -reach; sh <= reach; sh += 2) for (let q = 0; q <= deep; q += .6) for (const sd of [1, -1]) C.push([Math.abs(sh) + Math.abs(base + q - want) * 1.5 + (Math.abs(lat) > .6 ? (Math.sign(lat) === sd ? 0 : 30) : sd > 0 ? 0 : 3), sh, base + q, sd]);
  C.sort((a, b) => a[0] - b[0]); const n = Math.max(1, Math.ceil((u1 - u0) / .5)), m = Math.max(1, Math.ceil((v1 - v0) / .5));
  next: for (const [, sh, off, sd] of C) { const c = along(r, k, s.t, sh); if (!c) continue; const nx = -c.dz * sd, nz = c.dx * sd, X = c.x + nx * off, Z = c.z + nz * off, a = Math.atan2(-nx, -nz), co = Math.cos(a), si = Math.sin(a);
    for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) { const u = u0 + (u1 - u0) * i / n, v = v0 + (v1 - v0) * j / m, px = X + co * u + si * v, pz = Z - si * u + co * v; if (wayGap(px, pz, pad + .3, walk) < pad || !free(px, pz)) continue next; }
    return { x: X, z: Z, a, dx: c.dx, dz: c.dz, side: sd }; }
  return null;
}
