// Turns raw OpenStreetMap (Overpass "out body geom") + Terrarium elevation tiles into dist/map-data.js
// usage: node tools/bake.mjs <osm.json> <dir with 14_x_y.png tiles>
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
const dm = v => Math.round(v * 10);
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
// ---------- elevation
function png(file) {
  const b = fs.readFileSync(file); let o = 8, w, h, ct, idat = [];
  while (o < b.length) { const n = b.readUInt32BE(o), ty = b.toString('latin1', o + 4, o + 8), d = b.subarray(o + 8, o + 8 + n); if (ty === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); ct = d[9]; } if (ty === 'IDAT') idat.push(d); o += 12 + n; }
  const ch = ct === 6 ? 4 : 3, raw = zlib.inflateSync(Buffer.concat(idat)), st = w * ch, px = Buffer.alloc(st * h);
  for (let y = 0; y < h; y++) { const f = raw[y * (st + 1)]; for (let x = 0; x < st; x++) { const v = raw[y * (st + 1) + 1 + x], a = x >= ch ? px[y * st + x - ch] : 0, u = y ? px[(y - 1) * st + x] : 0, c = x >= ch && y ? px[(y - 1) * st + x - ch] : 0; let pr = 0; if (f === 1) pr = a; else if (f === 2) pr = u; else if (f === 3) pr = (a + u) >> 1; else if (f === 4) { const p0 = a + u - c, pa = Math.abs(p0 - a), pb = Math.abs(p0 - u), pc = Math.abs(p0 - c); pr = pa <= pb && pa <= pc ? a : pb <= pc ? u : c; } px[y * st + x] = (v + pr) & 255; } }
  return { w, h, at: (x, y) => { const i = y * st + x * ch; return px[i] * 256 + px[i + 1] + px[i + 2] / 256 - 32768; } };
}
const tiles = {}; for (const f of fs.readdirSync(demDir)) { const m = f.match(/^14_(\d+)_(\d+)\.png$/); if (m) tiles[m[1] + '_' + m[2]] = png(path.join(demDir, f)); }
const N14 = 2 ** 14;
const demRaw = (lat, lon) => { const fx = (lon + 180) / 360 * N14 * 256, fy = (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * N14 * 256; const g = (x, y) => { const t = tiles[(x >> 8) + '_' + (y >> 8)]; return t ? t.at(x & 255, y & 255) : 50; }; const x = Math.floor(fx), y = Math.floor(fy), a = fx - x, b = fy - y; return (g(x, y) * (1 - a) + g(x + 1, y) * a) * (1 - b) + (g(x, y + 1) * (1 - a) + g(x + 1, y + 1) * a) * b; };
const S = 16, nx = Math.ceil((W.x1 - W.x0) / S) + 1, nz = Math.ceil((W.z1 - W.z0) / S) + 1;
let H = new Float64Array(nx * nz);
for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) H[j * nx + i] = demRaw(LAT0 - (W.z0 + j * S) / KZ, LON0 + (W.x0 + i * S) / KX);
const cl = (v, a, b) => v < a ? a : v > b ? b : v;
const morph = (A, r, fn) => { let B = A; for (const ax of [0, 1]) { const C = new Float64Array(A.length); for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { let v = B[j * nx + i]; for (let d = -r; d <= r; d++) { const q = ax ? cl(j + d, 0, nz - 1) * nx + i : j * nx + cl(i + d, 0, nx - 1); v = fn(v, B[q]); } C[j * nx + i] = v; } B = C; } return B; };
const gauss = (A, s) => { const r = Math.ceil(s * 3), k = []; let t = 0; for (let d = -r; d <= r; d++) { const v = Math.exp(-d * d / 2 / s / s); k.push(v); t += v; } let B = A; for (const ax of [0, 1]) { const C = new Float64Array(A.length); for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { let v = 0; for (let d = -r; d <= r; d++) v += k[d + r] / t * (ax ? B[cl(j + d, 0, nz - 1) * nx + i] : B[j * nx + cl(i + d, 0, nx - 1)]); C[j * nx + i] = v; } B = C; } return B; };
H = gauss(H, 1.2); H = morph(H, 3, Math.min); H = morph(H, 3, Math.max); H = gauss(H, 3.2); // strip buildings/forest canopy from the surface model
let mn = 1e9, mx = -1e9; const cm = new Int16Array(H.length); H.forEach((v, i) => { mn = Math.min(mn, v); mx = Math.max(mx, v); cm[i] = Math.round(v * 100); });
console.log('elev', mn.toFixed(1), mx.toFixed(1), nx, nz);
out.dem = { s: S, nx, nz, d: Buffer.from(cm.buffer).toString('base64') };
const js = 'window.MAP=' + JSON.stringify(out) + ';\n';
fs.writeFileSync(new URL('../dist/map-data.js', import.meta.url), '// Map data (c) OpenStreetMap contributors, ODbL. Elevation: EU-DEM via AWS Terrain Tiles.\n' + js);
console.log('bytes', js.length, 'buildings', out.b.length, 'roads', out.r.length, 'areas', out.a.length, 'lines', out.l.length, 'shops', out.shops.length, Object.fromEntries(Object.entries(out.p).map(([k, v]) => [k, v.length])));
const at = (lat, lon) => H[Math.round((Z(lat) - W.z0) / S) * nx + Math.round((X(lon) - W.x0) / S)].toFixed(1);
console.log('campus', at(58.4006, 15.5785), 'HG', at(58.4099, 15.5634), 'KK', at(58.4118, 15.6194), 'river', at(58.41, 15.6335), at(58.4155, 15.632));
for (const [n, la, lo] of [['karallen', 58.40087, 15.57838], ['hg', 58.4099, 15.56336], ['kk', 58.4117958, 15.6193674], ['agb', 58.4115163, 15.6206168], ['dom', 58.41124, 15.6175]]) console.log(n, X(lo).toFixed(1), Z(la).toFixed(1));
