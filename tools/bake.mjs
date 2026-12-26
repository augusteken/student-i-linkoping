// Turns raw OpenStreetMap (Overpass "out body geom") + elevation tiles into dist/map-data.js
// usage: node tools/bake.mjs <osm.json> <dir with 15_x_y.ppm tiles>
// tiles: https://tiles.mapterhorn.com/15/x/y.webp (Lantmateriet 1 m ground model), unpacked with: dwebp -ppm in.webp -o out.ppm
import fs from 'node:fs'; import zlib from 'node:zlib'; import path from 'node:path';
const [osmFile, demDir] = process.argv.slice(2);
if (!osmFile || !demDir) { console.error('usage: node tools/bake.mjs osm.json demdir'); process.exit(1); }
const LAT0 = 58.405, LON0 = 15.590, R = 6378137;
const KX = Math.PI / 180 * R * Math.cos(LAT0 * Math.PI / 180) * 0.99885, KZ = 111360;
const BB = { s: 58.3895, w: 15.5420, n: 58.4200, e: 15.6400 };
const X = lon => (lon - LON0) * KX, Z = lat => -(lat - LAT0) * KZ;
const W = { x0: Math.round(X(BB.w)), x1: Math.round(X(BB.e)), z0: Math.round(Z(BB.n)), z1: Math.round(Z(BB.s)) };
console.log('world', W);
const els = JSON.parse(fs.readFileSync(osmFile)).elements;
const dm = v => Math.round(v * 10), lerp = (a, b, t) => a + (b - a) * t;
const P = g => [dm(X(g.lon)), dm(Z(g.lat))];
const pts = geom => { const o = []; let lx, ly; for (const g of geom) { if (!g) continue; const [a, b] = P(g); if (a === lx && b === ly) continue; o.push(a, b); lx = a; ly = b; } return o; };
const inW = p => { for (let i = 0; i < p.length; i += 2) if (p[i] >= W.x0 * 10 && p[i] <= W.x1 * 10 && p[i + 1] >= W.z0 * 10 && p[i + 1] <= W.z1 * 10) return true; return false; };
const closed = p => p.length >= 8 && p[0] === p[p.length - 2] && p[1] === p[p.length - 1];
const ring = p => closed(p) ? p.slice(0, -2) : p;

function relRings(r) { // assemble multipolygon rings
  const out = { outer: [], inner: [] };
  for (const role of ['outer', 'inner']) {
    let segs = r.members.filter(m => m.type === 'way' && m.geometry && (m.role === role || (role === 'outer' && !m.role))).map(m => pts(m.geometry)).filter(p => p.length >= 4);
    while (segs.length) {
      let cur = segs.shift();
      let guard = 0;
      while (!closed(cur) && guard++ < 500) {
        const ex = cur[cur.length - 2], ey = cur[cur.length - 1];
        const i = segs.findIndex(s => (s[0] === ex && s[1] === ey) || (s[s.length - 2] === ex && s[s.length - 1] === ey));
        if (i < 0) break;
        let s = segs.splice(i, 1)[0];
        if (!(s[0] === ex && s[1] === ey)) { const q = []; for (let k = s.length - 2; k >= 0; k -= 2) q.push(s[k], s[k + 1]); s = q; }
        cur = cur.concat(s.slice(2));
      }
      if (cur.length >= 8) out[role].push(ring(cur));
    }
  }
  return out;
}
const num = s => { const f = parseFloat(String(s ?? '').replace(',', '.')); return isFinite(f) ? f : 0; };
const css = { yellow: 'e0bd6a', red: '9c3b2e', grey: '9b9b98', gray: '9b9b98', white: 'ece9e2', lightyellow: 'ecdca4', beige: 'dccbaa', blue: '7f97ae', pink: 'dcaea4', lightgreen: 'b9c9a5', green: '8aa283', terracotta: 'c07850', brown: '7d5a42', orange: 'd2955a', turquoise: '8fb9b4', salmon: 'dba088', maroon: '7a332c', black: '33302e', 'Röd': '9c3b2e', cream: 'ece2c6', darkgrey: '6b6b6b', darkgray: '6b6b6b', lightgrey: 'c4c4c0', lightgray: 'c4c4c0', silver: 'b9bcc0' };
const col = c => { if (!c) return 0; c = c.split(';')[0].trim(); if (c[0] === '#') { let h = c.slice(1); if (h.length === 3) h = [...h].map(x => x + x).join(''); return parseInt(h, 16) || 0; } return css[c] ? parseInt(css[c], 16) : 0; };

const out = { w: W, b: [], r: [], a: [], p: {}, l: [], rail: [], shops: [], stops: [], places: [] };
const pushP = (k, ...v) => (out.p[k] ??= []).push(...v);
// ---------- buildings
function building(t, outer, inner, id) {
  if (!inW(outer) || outer.length < 6) return;
  const part = t['building:part'] && t['building:part'] !== 'no' && t.height ? 1 : 0;
  out.b.push({
    id, k: t.building && t.building !== 'yes' ? t.building : (part ? 'part' : (t.amenity || t.shop ? 'retail' : 'yes')), p: outer, ...(inner.length ? { h: inner } : {}),
    l: num(String(t['building:levels'] ?? '').split(';')[0]), ...(num(t.height) ? { H: num(t.height) } : {}), ...(num(t.min_height) ? { m: num(t.min_height) } : {}),
    ...(t['roof:shape'] ? { rs: t['roof:shape'] } : {}), ...(num(t['roof:height']) ? { rh: num(t['roof:height']) } : {}), ...(num(t['roof:levels']) ? { rl: num(t['roof:levels']) } : {}),
    ...(col(t['building:colour']) ? { c: col(t['building:colour']) } : {}), ...(col(t['roof:colour']) ? { rc: col(t['roof:colour']) } : {}),
    ...(t['building:material'] ? { mt: t['building:material'] } : {}), ...(t['roof:material'] ? { rm: t['roof:material'] } : {}), ...(t.name ? { n: t.name } : {}), ...(part ? { part: 1 } : {}),
  });
}
const isB = t => (t.building && t.building !== 'no') || (t['building:part'] && t.height);
const relWays = new Set();
for (const e of els) if (e.type === 'relation' && e.tags?.building) for (const m of e.members) if (m.type === 'way') relWays.add(m.ref);
for (const e of els) {
  const t = e.tags || {};
  if (!isB(t)) continue;
  if (e.type === 'way' && e.geometry) { if (relWays.has(e.id) && !t['building:part']) continue; const p = pts(e.geometry); if (closed(p)) building(t, ring(p), [], e.id); }
  if (e.type === 'relation') { const r = relRings(e); r.outer.forEach((o, i) => building(t, o, i === 0 ? r.inner : [], e.id)); }
}
// ---------- highways
const nodeTags = new Map(); // "x,z" -> crossing
for (const e of els) if (e.type === 'node' && e.tags?.highway === 'crossing') { const [a, b] = P(e); nodeTags.set(a + ',' + b, e.tags); }
const HW = ['motorway', 'motorway_link', 'trunk', 'trunk_link', 'primary', 'primary_link', 'secondary', 'secondary_link', 'tertiary', 'tertiary_link', 'unclassified', 'residential', 'living_street', 'service', 'pedestrian', 'cycleway', 'footway', 'path', 'track', 'steps', 'platform'];
const crossings = [];
for (const e of els) {
  const t = e.tags || {};
  if (e.type !== 'way' || !t.highway || !e.geometry) continue;
  if (t.indoor === 'yes' || t.highway === 'corridor' || t.highway === 'construction') continue;
  const p = pts(e.geometry); if (p.length < 4 || !inW(p)) continue;
  const c = HW.indexOf(t.highway); if (c < 0) continue;
  if (t.area === 'yes' || (closed(p) && (t.highway === 'platform') && t.area !== 'no')) { out.a.push({ k: 'ped', s: t.surface || 'paved', o: [ring(p)] }); continue; }
  let lanes = num(t.lanes), w = num(t.width), ow = t.oneway === 'yes' || t.junction === 'roundabout' ? 1 : 0;
  const des = t.bicycle === 'designated'; let sh = 0; // paved shoulders outside town
  if (!w || w > 24) {
    if (c <= 1) w = c ? 5.5 : (lanes || 2) * 3.6 + 1.5;
    else if (c <= 9 && num(t.maxspeed) >= 60 && t.shoulder !== 'no' && (lanes || 2) <= 2) { sh = 1; w = (lanes || (ow ? 1 : 2)) * 3.5 + (ow ? 2.6 : 3.4); }
    else if (c <= 7) w = lanes ? lanes * 3.4 + .4 : ow ? 4.2 : 7.2;
    else if (c <= 9) w = lanes ? lanes * 3.2 + .3 : ow ? 4 : 6.6;
    else if (c <= 11) w = lanes ? Math.max(4, lanes * 3.25) : 6;
    else if (c === 12) w = 6; else if (c === 13) w = t.service === 'parking_aisle' ? 5.5 : t.service === 'driveway' ? 3 : 4;
    else if (c === 14) w = 7; else if (c === 15) w = 3; else if (c === 16) w = t.footway === 'sidewalk' ? 2 : des ? 3 : 2; else if (c === 17) w = des || t.surface === 'asphalt' ? 3 : 1.6; else if (c === 18) w = 2.8; else w = 2.4;
  }
  const sw = { both: 3, left: 1, right: 2 }[t.sidewalk] || 0;
  const o = { c, w: dm(w), p };
  if (t.surface) o.s = t.surface;
  if (ow) o.o = 1; if (lanes) o.n = lanes; if (sw) o.sw = sw; if (sh) o.sh = 1;
  if (t.bridge && t.bridge !== 'no') o.br = 1; if (t.tunnel) o.tu = t.tunnel === 'building_passage' ? 2 : 1;
  if (t.lit === 'yes') o.li = 1; if (des || c === 15) o.cy = 1; if (t.bicycle === 'no') o.nb = 1; if (t.name) o.nm = t.name; if (t.service) o.sv = t.service[0];
  if (t.footway === 'crossing' || t.path === 'crossing' || t.cycleway === 'crossing') o.x = 1;
  out.r.push(o);
  if (c <= 13) for (let i = 0; i < p.length; i += 2) {
    const n = nodeTags.get(p[i] + ',' + p[i + 1]); if (!n || n._d) continue; n._d = 1;
    const a = Math.max(0, i - 2), b = Math.min(p.length - 2, i + 2), dx = p[b] - p[a], dz = p[b + 1] - p[a + 1];
    crossings.push(p[i], p[i + 1], Math.round(Math.atan2(dz, dx) * 100), dm(w), n.crossing === 'unmarked' ? 2 : /zebra|marked|uncontrolled/.test((n.crossing || '') + (n['crossing:markings'] || '')) ? 1 : (n.crossing === 'traffic_signals' ? 1 : 0));
  }
}
out.cross = crossings;
// ---------- areas
const areaKind = t => {
  if (t.natural === 'water' || t.landuse === 'basin' || t.water) return 'water';
  if (t.natural === 'sand' || t.surface === 'sand' && t.leisure) return 'sand';
  if (t.leisure === 'playground') return 'play';
  if (t.leisure === 'pitch' || t.leisure === 'track') return /grass|^$/.test(t.surface || '') && t.leisure === 'pitch' && !/basket|tennis|padel|boules|skate/.test(t.sport || '') ? 'pitch' : 'court';
  if (t.amenity === 'parking' && !/multi|under|roof/.test(t.parking || '')) return 'park';
  if (t.natural === 'wood' || t.landuse === 'forest') return 'forest';
  if (t.natural === 'scrub' || t.natural === 'shrubbery') return 'scrub';
  if (t.landuse === 'farmland' ) return 'field';
  if (t.landuse === 'meadow' || t.natural === 'grassland' || t.natural === 'heath' || t.natural === 'wetland') return 'meadow';
  if (t.landuse === 'flowerbed') return 'flower';
  if (t.landuse === 'grass' || t.landuse === 'village_green' || t.landuse === 'recreation_ground' || t.leisure === 'garden' || t.landuse === 'cemetery') return 'grass';
  if (t.leisure === 'park') return 'parkland';
  if (t.landuse === 'construction' || t.landuse === 'brownfield') return 'dirt';
  if (t.landuse === 'industrial' || t.landuse === 'railway') return 'indus';
  if (t.landuse === 'commercial' || t.landuse === 'retail') return 'comm';
  if (t.landuse === 'allotments' || t.landuse === 'orchard') return 'allot';
  if (t.landuse === 'residential') return 'resid';
  if (t.place === 'square') return 'square';
  if (t['area:highway']) return 'ahw';
  if (t.natural === 'bare_rock') return 'rock';
  return null;
};
for (const e of els) {
  const t = e.tags || {}; if (e.type === 'node' || isB(t) || t.highway) continue;
  const k = areaKind(t); if (!k) continue;
  if (k === 'park' && /multi|under/.test(t.parking || '')) continue;
  let o, h = [];
  if (e.type === 'way') { const p = pts(e.geometry); if (!closed(p)) continue; o = [ring(p)]; } else { const r = relRings(e); o = r.outer; h = r.inner; }
  o = o.filter(inW); if (!o.length) continue;
  out.a.push({ k, o, ...(h.length ? { h } : {}), ...(k === 'park' && /^(par|dia)/.test(t.orientation || '') ? { or: t.orientation[0] } : {}), ...(t.surface ? { s: t.surface } : {}), ...(t.name ? { n: t.name } : {}), ...(t.leaf_type ? { lt: t.leaf_type } : {}), ...(t.sport ? { sp: t.sport } : {}) });
}
// ---------- lines
for (const e of els) {
  const t = e.tags || {}; if (e.type !== 'way' || !e.geometry) continue;
  const p = pts(e.geometry); if (p.length < 4 || !inW(p)) continue;
  if (t.barrier && ['fence', 'hedge', 'wall', 'retaining_wall', 'guard_rail', 'handrail'].includes(t.barrier)) out.l.push({ k: t.barrier, p, ...(num(t.height) ? { h: num(t.height) } : {}), ...(t.material || t.fence_type ? { m: t.material || t.fence_type } : {}) });
  if (t.natural === 'tree_row') out.l.push({ k: 'trees', p });
  if (['stream', 'ditch', 'river'].includes(t.waterway) && !t.tunnel) out.l.push({ k: 'stream', p });
  if ((t.railway === 'rail' || t.railway === 'museum') && !t.tunnel) out.rail.push({ p, ...(t.bridge ? { br: 1 } : {}) });
}
// ---------- points
for (const e of els) {
  const t = e.tags || {};
  let q;
  if (e.type === 'node') q = P(e); else if (e.type === 'way' && (t.amenity === 'bicycle_parking' || t.amenity === 'bench') && !t.building && e.bounds) { const b = e.bounds; q = [dm(X((b.minlon + b.maxlon) / 2)), dm(Z((b.minlat + b.maxlat) / 2))]; } else continue;
  if (!inW(q)) continue;
  if (t.natural === 'tree') pushP('tree', ...q, t.leaf_type === 'needleleaved' ? 1 : 0);
  if (t.highway === 'street_lamp') pushP('lamp', ...q);
  if (t.highway === 'traffic_signals') pushP('signal', ...q);
  if (t.highway === 'bus_stop') out.stops.push([...q, t.name || '']);
  if (t.amenity === 'bench') pushP('bench', ...q, Math.round(num(t.direction)));
  if (t.amenity === 'waste_basket') pushP('bin', ...q);
  if (t.amenity === 'bicycle_parking') pushP('bikes', ...q, Math.min(60, num(t.capacity) || 12));
  if (t.amenity === 'fountain') pushP('fountain', ...q);
  if (t.amenity === 'post_box') pushP('post', ...q);
  if (t.leisure === 'picnic_table') pushP('picnic', ...q);
  if (t.barrier === 'bollard') pushP('bollard', ...q);
  if (t.entrance) pushP('door', ...q, t.entrance === 'main' ? 1 : 0);
  if (t.historic === 'memorial' || t.historic === 'monument' || t.tourism === 'artwork') pushP('statue', ...q);
  if (t.name && (t.shop || /restaurant|fast_food|cafe|pub|bar|pharmacy|bank|cinema|nightclub|theatre|library|ice_cream/.test(t.amenity || '') || t.tourism === 'hotel')) out.shops.push([...q, t.name.slice(0, 26), t.shop ? 's' : t.amenity ? t.amenity[0] : 'h']);
  if (t.place) out.places.push([...q, t.name, t.place]);
}
// ---------- elevation: laser scanned ground model, 1.25 m tiles -> 2 m grid
const N15 = 2 ** 15, TS = 512, tiles = new Map(); for (const f of fs.readdirSync(demDir)) { const m = f.match(/^15_(\d+)_(\d+)\.ppm$/); if (!m) continue; const b = fs.readFileSync(path.join(demDir, f)), h = b.toString('latin1', 0, 24).match(/^P6\s(\d+)\s(\d+)\s\d+\s/); if (+h[1] !== TS) throw new Error('unexpected tile size ' + f); const o = h[0].length, a = new Float32Array(TS * TS); for (let i = 0; i < a.length; i++) a[i] = b[o + i * 3] * 256 + b[o + i * 3 + 1] + b[o + i * 3 + 2] / 256 - 32768; tiles.set(m[1] + '_' + m[2], a); }
if (!tiles.size) throw new Error('no 15_x_y.ppm tiles in ' + demDir);
const px = (x, y) => { const t = tiles.get(Math.floor(x / TS) + '_' + Math.floor(y / TS)); if (!t) throw new Error('missing elevation tile 15/' + Math.floor(x / TS) + '/' + Math.floor(y / TS)); return t[(y % TS) * TS + x % TS]; };
const lidar = (x, z) => { const lon = LON0 + x / KX, lat = LAT0 - z / KZ, fx = (lon + 180) / 360 * N15 * TS - .5, fy = (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * N15 * TS - .5, i = Math.floor(fx), j = Math.floor(fy), a = fx - i, b = fy - j; return (px(i, j) * (1 - a) + px(i + 1, j) * a) * (1 - b) + (px(i, j + 1) * (1 - a) + px(i + 1, j + 1) * a) * b; };
const S = 2, nx = Math.ceil((W.x1 - W.x0) / S) + 1, nz = Math.ceil((W.z1 - W.z0) / S) + 1, H = new Float32Array(nx * nz);
for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const x = W.x0 + i * S, z = W.z0 + j * S; H[j * nx + i] = (lidar(x, z) * 4 + (lidar(x + 1, z) + lidar(x - 1, z) + lidar(x, z + 1) + lidar(x, z - 1)) * 2 + lidar(x + 1, z + 1) + lidar(x - 1, z + 1) + lidar(x + 1, z - 1) + lidar(x - 1, z - 1)) / 16; }
// ---------- underpasses. The scan shows them as cuttings with the road above missing: keep the floor, then put the road back on top
const cross = (a, b, c, d, e, f, g, h) => { const r = (c - a) * (h - f) - (d - b) * (g - e); if (Math.abs(r) < 1e-9) return null; const t = ((e - a) * (h - f) - (f - b) * (g - e)) / r, u = ((e - a) * (d - b) - (f - b) * (c - a)) / r; return t > -.03 && t < 1.03 && u > -.01 && u < 1.01 ? [t, Math.abs(r) / Math.hypot(c - a, d - b) / Math.hypot(g - e, h - f)] : null; };
out.tun = []; const fills = [];
for (const r of out.r) if (r.tu === 1 && r.c !== 19) {
  const p = r.p.map(v => v / 10), L = [0]; for (let i = 2; i < p.length; i += 2) L.push(L.at(-1) + Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1])); const len = L.at(-1); if (len < 8) continue; let s0 = 0, s1 = len, hits = 0;
  const under = (q, w) => { for (let i = 0; i + 3 < p.length; i += 2) for (let j = 0; j + 3 < q.length; j += 2) { const t = cross(p[i], p[i + 1], p[i + 2], p[i + 3], q[j] / 10, q[j + 1] / 10, q[j + 2] / 10, q[j + 3] / 10); if (!t) continue; hits++; const at = L[i / 2] + t[0] * (L[i / 2 + 1] - L[i / 2]), e = Math.min(9, (w / 2 + .9) / Math.max(.4, t[1])); const x = r.c < 14 ? 1 : 7; s0 = Math.min(s0, Math.max(-x, at - e)); s1 = Math.max(s1, Math.min(len + x, at + e)); } };
  for (const q of out.r) if (q !== r && !q.tu && q.c <= 12) under(q.p, q.w / 10); for (const q of out.rail) under(q.p, 4); if (!hits) continue;
  const pt = (s, u) => { let k = 0; while (k < L.length - 2 && s > L[k + 1]) k++; const l = L[k + 1] - L[k], dx = (p[k * 2 + 2] - p[k * 2]) / l, dz = (p[k * 2 + 3] - p[k * 2 + 1]) / l, d = s - L[k]; return [p[k * 2] + dx * d - dz * u, p[k * 2 + 1] + dz * d + dx * u]; };
  const E = 6.2, hw = Math.max(1.9, r.w / 20 + .45), n = Math.ceil((s1 - s0) / 2), mid = [], lip = [[], []], fl = s => Math.min(...[-.7, 0, .7].map(u => lidar(...pt(s, u)))); let depth = 0;
  for (let i = 0; i <= n; i++) { const s = lerp(s0, s1, i / n), f = fl(s); mid.push(f); for (const [k, sd] of [[0, -1], [1, 1]]) { let got = null; for (let u = hw + 1.5; u < (r.c === 14 ? 46 : 17); u += .5) { const h = lidar(...pt(s, u * sd)); if (h - f > 1.7 && lidar(...pt(s, (u + 1.5) * sd)) - h < .14) { got = [u, h]; break; } } lip[k].push(got); if (got) depth = Math.max(depth, got[1] - f); } }
  const good = lip.map(l => l.filter(Boolean)); if (depth < 1.9 || good[0].length + good[1].length < 3) continue;
  const U = good.map(g => g.length ? g.map(q => q[0]).sort((a, b) => a - b)[Math.floor(g.length * .75)] : hw + 6); const near = (k, i) => { let b = null; lip[k].forEach((q, j) => { if (q && (!b || Math.abs(i - j) < b[0])) b = [Math.abs(i - j), q[1]]; }); return b?.[1]; };
  const T = [0, 1].map(k => { const a = []; for (let i = 0; i <= n; i++) a.push(near(k, i) ?? near(1 - k, i)); return a.map((v, i) => (v * 2 + (a[i - 1] ?? v) + (a[i + 1] ?? v)) / 4); });
  const topAt = (s, u) => { const f = Math.max(0, Math.min(n - .001, (s - s0) / (s1 - s0) * n)), i = Math.floor(f), g = k => lerp(T[k][i], T[k][i + 1], f - i); return lerp(g(0), g(1), Math.max(0, Math.min(1, (u + U[0]) / (U[0] + U[1])))); };
  fills.push({ pt, s0, s1, U, topAt, p }); const floor = []; const m = Math.ceil((s1 - s0 + 2 * E) / 1.5); for (let i = 0; i <= m; i++) { const s = lerp(s0 - E, s1 + E, i / m); const e0 = fl(s0), e1 = fl(s1); floor.push(s <= s0 ? fl(s) : s >= s1 ? fl(s) : Math.min(lerp(e0, e1, (s - s0) / (s1 - s0)), Math.min(topAt(s, -hw), topAt(s, hw)) - 2.8)); }
  for (let q = 0; q < 3; q++) for (let i = 1; i < m; i++) floor[i] = Math.min(floor[i], (floor[i - 1] + floor[i + 1]) / 2 + .02);
  r.tn = out.tun.length + 1; out.tun.push({ p: [s0 - E, s0, ...L.slice(1, -1).filter(s => s > s0 && s < s1), s1, s1 + E].flatMap(s => pt(s, 0).map(dm)), w: dm(hw * 2), e: E, f: floor.map(v => Math.round(v * 100)), c: r.c });
  console.log('tunnel', r.c, p.slice(0, 2).map(Math.round).join(), 'len', (s1 - s0).toFixed(0), 'clear', (Math.min(...Array.from({ length: n + 1 }, (_, i) => topAt(lerp(s0, s1, i / n), 0) - lerp(floor[0], floor[m], .5))) - .4).toFixed(1), 'lips', U.map(v => v.toFixed(0)).join('/'));
}
for (const f of fills) { const R = 20 + Math.max(...f.U) + f.s1 - f.s0, cx = f.pt((f.s0 + f.s1) / 2, 0); for (let j = Math.floor((cx[1] - R - W.z0) / S); j <= (cx[1] + R - W.z0) / S; j++) for (let i = Math.floor((cx[0] - R - W.x0) / S); i <= (cx[0] + R - W.x0) / S; i++) { if (i < 0 || j < 0 || i >= nx || j >= nz) continue; const x = W.x0 + i * S, z = W.z0 + j * S; // project on the axis
    const p = f.p; let b = null, acc = 0; for (let k = 0; k + 3 < p.length; k += 2) { const dx = p[k + 2] - p[k], dz = p[k + 3] - p[k + 1], l = Math.hypot(dx, dz); let t = ((x - p[k]) * dx + (z - p[k + 1]) * dz) / l; if (k) t = Math.max(0, t); if (k + 5 < p.length) t = Math.min(l, t); const u = (-(x - p[k]) * dz + (z - p[k + 1]) * dx) / l, d = Math.hypot(x - p[k] - dx / l * t, z - p[k + 1] - dz / l * t); if (!b || d < b.d) b = { d, s: acc + t, u }; acc += l; }
    if (b.s < f.s0 - 2.9 || b.s > f.s1 + 2.9 || b.u < -f.U[0] - .5 || b.u > f.U[1] + .5) continue; H[j * nx + i] = Math.max(H[j * nx + i], f.topAt(b.s, b.u)); } }
let mn = 1e9, mx = -1e9; for (const v of H) { mn = Math.min(mn, v); mx = Math.max(mx, v); } const Q = .03, q = Int32Array.from(H, v => Math.round((v - mn) / Q)), lo = Buffer.alloc(q.length), hi = Buffer.alloc(q.length);
for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const o = j * nx + i, a = i ? q[o - 1] : 0, b = j ? q[o - nx] : 0, c = i && j ? q[o - nx - 1] : 0, d = q[o] - (!i ? b : !j ? a : a + b - c), z = d < 0 ? -2 * d - 1 : 2 * d; lo[o] = z & 255; hi[o] = z >> 8; }
console.log('elev', mn.toFixed(1), mx.toFixed(1), nx, nz, 'tunnels', out.tun.length); out.dem = { s: S, nx, nz, q: Q, min: +mn.toFixed(3), d: zlib.deflateRawSync(Buffer.concat([lo, hi]), { level: 9 }).toString('base64') };
const js = 'window.MAP=' + JSON.stringify(out) + ';\n';
fs.writeFileSync(new URL('../dist/map-data.js', import.meta.url), '// Map data (c) OpenStreetMap contributors, ODbL. Elevation: (c) Lantmateriet, Markhojdmodell Nedladdning (CC BY 4.0), via Mapterhorn.\n' + js);
console.log('bytes', js.length, 'buildings', out.b.length, 'roads', out.r.length, 'areas', out.a.length, 'lines', out.l.length, 'shops', out.shops.length, Object.fromEntries(Object.entries(out.p).map(([k, v]) => [k, v.length])));
const at = (lat, lon) => H[Math.round((Z(lat) - W.z0) / S) * nx + Math.round((X(lon) - W.x0) / S)].toFixed(1);
console.log('campus', at(58.4006, 15.5785), 'HG', at(58.4099, 15.5634), 'KK', at(58.4118, 15.6194), 'river', at(58.41, 15.6335), at(58.4155, 15.632));
for (const [n, la, lo] of [['karallen', 58.40087, 15.57838], ['hg', 58.4099, 15.56336], ['kk', 58.4117958, 15.6193674], ['agb', 58.4115163, 15.6206168], ['dom', 58.41124, 15.6175]]) console.log(n, X(lo).toFixed(1), Z(la).toFixed(1));
