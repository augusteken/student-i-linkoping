import * as THREE from 'three';
import { tfbm, tnoise, hash, clamp, lerp, smooth, rng } from './util.js';
// 8 tileable ground layers: albedo+height, normal+roughness+ao
export const N = 512;
export function groundArrays() {
  const L = 8, A = new Uint8Array(N * N * 4 * L), B = new Uint8Array(N * N * 4 * L);
  const n1 = new Float32Array(N * N), n2 = new Float32Array(N * N), n3 = new Float32Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const i = y * N + x, u = x / N, v = y / N; n1[i] = tfbm(u, v, 4, 6, 1); n2[i] = tfbm(u, v, 32, 4, 9); n3[i] = hash(x, y + 777); }
  const cell = (u, v, k, s) => { // worley-ish: returns [d1,d2,id]
    const x = u * k, y = v * k, xi = Math.floor(x), yi = Math.floor(y); let d1 = 9, d2 = 9, id = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const cx = ((xi + i) % k + k) % k, cy = ((yi + j) % k + k) % k, px = xi + i + .15 + .7 * hash(cx, cy + s), py = yi + j + .15 + .7 * hash(cx + 91, cy + s); const d = Math.hypot(px - x, py - y); if (d < d1) { d2 = d1; d1 = d; id = hash(cx + 7, cy + s + 3); } else if (d < d2) d2 = d; }
    return [d1, d2, id];
  };
  const H = new Float32Array(N * N);
  const layer = (l, fn, bump, rough) => {
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const i = y * N + x, [r, g, b, h] = fn(x / N, y / N, i); H[i] = h; const o = (l * N * N + i) * 4;
      A[o] = clamp(r, 0, 1) * 255; A[o + 1] = clamp(g, 0, 1) * 255; A[o + 2] = clamp(b, 0, 1) * 255; A[o + 3] = clamp(h, 0, 1) * 255;
    }
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const i = y * N + x, o = (l * N * N + i) * 4, h = H[i], dx = H[y * N + (x + 1) % N] - H[y * N + (x + N - 1) % N], dy = H[((y + 1) % N) * N + x] - H[((y + N - 1) % N) * N + x];
      const nx = -dx * bump, ny = -dy * bump, q = 1 / Math.hypot(nx, ny, 1);
      B[o] = (nx * q * .5 + .5) * 255; B[o + 1] = (ny * q * .5 + .5) * 255; B[o + 2] = clamp(typeof rough === 'function' ? rough(h, i) : rough, 0, 1) * 255; B[o + 3] = (.45 + .55 * smooth(0, .5, h)) * 255;
    }
  };
  // 0 asphalt: aggregate speckle + cracks
  layer(0, (u, v, i) => { const c = cell(u, v, 110, 5), crack = Math.max(smooth(.0, .011, Math.abs(tfbm(u, v, 3, 5, 40) - .5)), smooth(.62, .5, tfbm(u, v, 4, 3, 66))); const s = (c[2] - .5) * .16 * (1 - smooth(.2, .6, c[0])); let g = .235 + (n1[i] - .5) * .1 + s + (n3[i] - .5) * .05; g *= lerp(.83, 1, crack); return [g * 1.01, g, g * .985, .45 + s * 1.6 + (crack - 1) * .16 + (n2[i] - .5) * .2]; }, 2.2, .86);
  // 1 paving slabs 35cm (8x8) with offset rows
  layer(1, (u, v, i) => { const k = 8, y = v * k, r = Math.floor(y), x = u * k + (r % 2) * .5, c = Math.floor(x) % k, fx = x - Math.floor(x), fy = y - r, e = Math.min(fx, 1 - fx, fy, 1 - fy), j = smooth(.012, .04, e), id = hash(c, r + 50); let g = .47 + (id - .5) * .1 + (n1[i] - .5) * .14 + (n3[i] - .5) * .05; g = lerp(.2, g, j); return [g * 1.02, g * .995, g * .95, j * (.75 + id * .08) + (n2[i] - .5) * .08]; }, 5, .8);
  // 2 gravel
  layer(2, (u, v, i) => { const c = cell(u, v, 56, 2), s = 1 - smooth(.15, .62, c[0]), t = .33 + .22 * c[2]; const g = lerp(.27, t, s) + (n1[i] - .5) * .12; return [g * 1.1, g * 1.0, g * .84, s * (.5 + .5 * c[2]) + n2[i] * .15]; }, 4.5, .95);
  // 3 sett (smågatsten) ~10cm stones, 16x16
  layer(3, (u, v, i) => { const k = 16, y = v * k + (tnoise(u * 8, v * 8, 8, 3) - .5) * .35, r = Math.floor(y), x = u * k + (((r % k) + k) % k % 2) * .5 + (tnoise(u * 8, v * 8, 8, 4) - .5) * .35, c = ((Math.floor(x) % k) + k) % k, rr = ((r % k) + k) % k, fx = x - Math.floor(x) - .5, fy = y - r - .5, d = Math.pow(Math.pow(Math.abs(fx) * 2, 4) + Math.pow(Math.abs(fy) * 2, 4), .25), j = 1 - smooth(.78, .98, d), id = hash(c, rr + 9), id2 = hash(c + 40, rr + 2); let g = .36 + (id - .5) * .2 + (n2[i] - .5) * .14; const w = lerp(1, .97 + id2 * .16, 1); return [lerp(.17, g * w, j), lerp(.155, g * .98, j), lerp(.13, g * .96, j), j * (.62 + .3 * (1 - d * d) + .1 * id) + n3[i] * .03]; }, 7, h => .62 + .3 * (1 - h));
  // 4 grass (lawn, seen from above)
  layer(4, (u, v, i) => { const a = tfbm(u, v, 48, 3, 20), st = tnoise(u * 170, v * 60, 170, 1, 60) * .5 + tnoise(u * 64, v * 190, 64, 2, 190) * .5, h = a * .5 + st * .5; const y = smooth(.55, .8, tfbm(u, v, 6, 4, 33)); return [lerp(.115, .29, h) + y * .06, lerp(.17, .345, h) + y * .03, lerp(.045, .11, h), h]; }, 3, .95);
  // 5 forest floor
  layer(5, (u, v, i) => { const c = cell(u, v, 34, 60), l = smooth(.5, .1, c[0]), m = smooth(.45, .65, tfbm(u, v, 5, 5, 71)); const k = .5 + .9 * c[2]; let r = lerp(.13, .3 * k, l), g = lerp(.1, .2 * k, l), b = lerp(.06, .085 * k, l); return [lerp(r, .1 + n2[i] * .1, m), lerp(g, .15 + n2[i] * .15, m), lerp(b, .035, m), l * .6 + n2[i] * .4]; }, 4, .97);
  // 6 sand
  layer(6, (u, v, i) => { const g = .62 + (n1[i] - .5) * .16 + (n3[i] - .5) * .09; return [g, g * .87, g * .67, n2[i]]; }, 2.5, .96);
  // 7 concrete / granite kerb
  layer(7, (u, v, i) => { const g = .56 + (n1[i] - .5) * .1 + (n3[i] - .5) * .13; return [g, g * .985, g * .965, .5 + (n3[i] - .5) * .2]; }, 1.2, .8);
  const mk = (d, srgb) => { const t = new THREE.DataArrayTexture(d, N, N, L); t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.colorSpace = THREE.NoColorSpace; t.needsUpdate = true; return t; };
  return { alb: mk(A), nrm: mk(B) };
}
export function noiseTex() { const n = 256, d = new Uint8Array(n * n * 4); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const o = (y * n + x) * 4; d[o] = tfbm(x / n, y / n, 4, 6, 3) * 255; d[o + 1] = tfbm(x / n, y / n, 8, 5, 15) * 255; d[o + 2] = tfbm(x / n, y / n, 32, 3, 27) * 255; d[o + 3] = hash(x, y) * 255; } const t = new THREE.DataTexture(d, n, n); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t; }
export function canvasTex(w, h, draw, srgb = true) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; }
export const U = { // shared uniforms
  time: { value: 0 }, night: { value: 0 }, wet: { value: 0 }, wind: { value: 1 }, noise: { value: null }, cam: { value: new THREE.Vector3() }, sun: { value: new THREE.Vector3(0, 1, 0) },
  near: { value: new THREE.Vector4(0, 0, 0, 0) },
};
