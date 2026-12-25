import * as THREE from 'three';
import { clamp, lerp, smooth } from './util.js';
import { U } from './textures.js';
// CPU single-scattering atmosphere -> small LUT; gives consistent sun, ambient and fog colours
const BR = [5.8e-6, 13.5e-6, 33.1e-6], BO = [1.3e-6, 3.7e-6, .17e-6], BM = 21e-6, HR = 7994, HM = 1200, RE = 6.36e6, RA = 6.42e6;
const LW = 48, LH = 40;
const od = (y0, dy, L, n) => { let r = 0, m = 0; const ds = L / n; for (let i = 0; i < n; i++) { const t = (i + .5) * ds, h = Math.sqrt(y0 * y0 + t * t + 2 * y0 * t * dy) - RE; if (h < 0) return null; r += Math.exp(-h / HR) * ds; m += Math.exp(-h / HM) * ds; } return [r, m]; };
const exit = (r, mu) => { const d = r * r * (mu * mu - 1) + RA * RA; return -r * mu + Math.sqrt(Math.max(0, d)); };
function trans(r, mu, haze) { const o = od(r, mu, exit(r, mu), 8); if (!o) return [0, 0, 0]; return BR.map((b, k) => Math.exp(-((b + BO[k]) * o[0] + BM * haze * 1.1 * o[1]))); }
function scatter(dir, sun, haze) {
  const y = Math.max(dir[1], .002), mu = dir[0] * sun[0] + dir[1] * sun[1] + dir[2] * sun[2], r0 = RE + 60, L = exit(r0, y), n = 10; let rr = 0, mm = 0; const R = [0, 0, 0], M = [0, 0, 0]; let pt = 0;
  for (let i = 0; i < n; i++) { const t = L * ((i + 1) / n) ** 2.2, ds = t - pt, c = (t + pt) / 2; pt = t; const r = Math.sqrt(r0 * r0 + c * c + 2 * r0 * c * y), h = r - RE, hr = Math.exp(-h / HR) * ds, hm = Math.exp(-h / HM) * ds; rr += hr; mm += hm; const smu = (r0 * sun[1] + c * mu) / r; const o = od(r, smu, exit(r, smu), 5); if (!o) continue; for (let k = 0; k < 3; k++) { const T = Math.exp(-((BR[k] + BO[k]) * (rr + o[0]) + BM * haze * 1.1 * (mm + o[1]))); R[k] += T * hr; M[k] += T * hm; } }
  const g = .76, pr = 3 / (16 * Math.PI) * (1 + mu * mu), pm = 3 / (8 * Math.PI) * ((1 - g * g) * (1 + mu * mu)) / ((2 + g * g) * Math.pow(1 + g * g - 2 * g * mu, 1.5));
  return [0, 1, 2].map(k => 22 * (R[k] * BR[k] * pr * 1.25 + M[k] * BM * haze * pm));
}
export class Sky {
  constructor(scene, renderer) {
    this.scene = scene; this.r = renderer; this.data = new Float32Array(LW * LH * 4); this.lut = new THREE.DataTexture(this.data, LW, LH, THREE.RGBAFormat, THREE.FloatType); this.lut.wrapS = THREE.RepeatWrapping; this.lut.magFilter = this.lut.minFilter = THREE.LinearFilter;
    this.sunDir = new THREE.Vector3(); this.un = { tL: { value: this.lut }, tNo: U.noise, uSun: { value: this.sunDir }, uSunC: { value: new THREE.Color() }, uT: U.time, uNight: U.night, uCov: { value: .4 }, uAmb: { value: new THREE.Color() }, uEnv: { value: 0 }, uGnd: { value: new THREE.Color() }, uMoon: { value: new THREE.Vector3(.45, .55, .35).normalize() } };
    const mat = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, depthTest: true, uniforms: this.un, vertexShader: 'varying vec3 vD; void main(){ vD=position; vec4 p=projectionMatrix*mat4(mat3(modelViewMatrix))*vec4(position,1.); gl_Position=p.xyww; }',
      fragmentShader: `varying vec3 vD; uniform sampler2D tL,tNo; uniform vec3 uSun,uSunC,uAmb,uGnd,uMoon; uniform float uT,uNight,uCov,uEnv;
float h31(vec3 p){ return fract(sin(dot(p,vec3(12.99,78.23,37.72)))*43758.55); }
float cl(vec2 p){ float a=texture2D(tNo,p*.00011+uT*.00006).r*.6+texture2D(tNo,p*.00042+uT*.0001).r*.27+texture2D(tNo,p*.0016).g*.13; return smoothstep(.72-uCov*.5,.98-uCov*.42,a); }
void main(){ vec3 d=normalize(vD); float y=max(d.y,0.); vec2 uv=vec2(atan(d.z,d.x)/6.28318,(sqrt(y)*float(${LH - 1})+.5)/float(${LH})); vec3 c=texture2D(tL,uv).rgb; float mu=dot(d,uSun);
 vec3 night=mix(vec3(.014,.018,.032),vec3(.005,.008,.018),sqrt(y))+vec3(.036,.021,.01)*exp(-y*7.); c+=night*uNight;
 if(uEnv<.5){ vec3 sp=floor(d*190.); vec3 sf=fract(d*190.)-.5; float s=h31(sp); c+=step(.9975,s)*smoothstep(.32,.05,length(sf))*uNight*.5*(s-.9975)*400.*smoothstep(.02,.3,y); float m=dot(d,uMoon); c+=vec3(.9,.92,1.)*(smoothstep(.99985,.99992,m)*1.6+pow(max(m,0.),900.)*.05)*uNight; }
 float over=smoothstep(.62,.95,uCov);
 if(d.y>.015){ vec2 p=d.xz/(d.y+.045)*1500.; float a=cl(p); float a2=cl(p+uSun.xz/max(uSun.y+.25,.2)*260.); float lit=exp(-a2*2.1)*(.65+.35*(1.-a)); vec3 cc=uAmb*(.75+.25*(1.-a))*mix(1.15,.62,a)+uSunC*lit*(.10+.42*pow(max(mu,0.),6.)); cc+=vec3(.022,.016,.012)*uNight; a*=smoothstep(.015,.16,d.y)*mix(.92,1.,over); c=mix(c,cc,a); }
 c=mix(c,uAmb*.92,over*(1.-smoothstep(.0,.25,y))*.8);
 float disc=smoothstep(.99992,.99997,mu); if(uEnv<.5) c+=uSunC*disc*14.*(1.-over)*step(0.,d.y+.003); 
 if(d.y<0.){ c=mix(c,uGnd,smoothstep(0.,-.12,d.y)); }
 gl_FragColor=vec4(c,1.); }` });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(100, 48, 32), mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = -10; scene.add(this.mesh);
    this.envScene = new THREE.Scene(); this.envScene.add(new THREE.Mesh(this.mesh.geometry, mat)); this.pm = new THREE.PMREMGenerator(renderer);
    this.sun = new THREE.DirectionalLight(0xffffff, 3); this.sun.castShadow = true; const s = this.sun.shadow; s.mapSize.set(4096, 4096); s.camera.near = 10; s.camera.far = 900; s.bias = -.0004; s.normalBias = .06; scene.add(this.sun, this.sun.target);
    this.fog = { zen: new THREE.Color(), hor: new THREE.Color(), sun: new THREE.Color(), dens: .00016 }; this.last = -99; this.rain = 0; this.exposure = 1; this.row = 0;
  }
  setExtent(e) { const c = this.sun.shadow.camera; c.left = c.bottom = -e; c.right = c.top = e; c.updateProjectionMatrix(); this.ext = e; }
  sunAt(h) { // mid September, Linköping
    const la = 58.41 * Math.PI / 180, de = 2.5 * Math.PI / 180, H = (h - 13) * Math.PI / 12 + .02; const sy = Math.sin(la) * Math.sin(de) + Math.cos(la) * Math.cos(de) * Math.cos(H), e = -Math.cos(de) * Math.sin(H), n = Math.cos(la) * Math.sin(de) - Math.sin(la) * Math.cos(de) * Math.cos(H); return [e, sy, -n]; }
  sample(d) { const y = Math.max(d[1], 0), u = ((Math.atan2(d[2], d[0]) / (2 * Math.PI)) + 1) % 1, j = Math.min(LH - 1, Math.round(Math.sqrt(y) * (LH - 1))), i = Math.floor(u * LW) % LW, o = (j * LW + i) * 4; return [this.data[o], this.data[o + 1], this.data[o + 2]]; }
  update(hour, rain, cam, force) {
    const s = this.sunAt(hour); this.sunDir.set(...s); const cov = lerp(.42, .98, rain); this.un.uCov.value = cov; const haze = 1.2 + rain * 1.5;
    U.night.value = smooth(.06, -.13, s[1]); U.sun.value.copy(this.sunDir);
    if (force || Math.abs(hour - this.last) > .05 || Math.abs(rain - this.lr) > .08) { this.last = hour; this.lr = rain; this.s = s; this.haze = haze; this.row = 0; }
    if (this.row < LH) { const n = force ? LH : 5; for (let q = 0; q < n && this.row < LH; q++, this.row++) { const y = (this.row / (LH - 1)) ** 2, c = Math.sqrt(1 - y * y); for (let i = 0; i < LW; i++) { const a = (i + .5) / LW * Math.PI * 2, v = scatter([Math.cos(a) * c, y, Math.sin(a) * c], this.s, this.haze), o = (this.row * LW + i) * 4; for (let k = 0; k < 3; k++) this.data[o + k] = v[k]; this.data[o + 3] = 1; } }
      if (this.row >= LH) { this.lut.needsUpdate = true; this.derive(); this.env(); } }
    // key light: sun, handing over to a faint moon
    const night = s[1] < -.02, L = this.sun, dir = night ? this.un.uMoon.value : this.sunDir; const lx = dir.x, ly = Math.max(dir.y, .035), lz = dir.z, tex = this.ext * 2 / 4096;
    // snap to shadow texels to stop shimmering
    const d = new THREE.Vector3(lx, ly, lz).normalize(), r = new THREE.Vector3(0, 1, 0).cross(d).normalize(), u = d.clone().cross(r); const c = cam.clone(); const a = Math.round(c.dot(r) / tex) * tex, b = Math.round(c.dot(u) / tex) * tex, e = c.dot(d); c.set(0, 0, 0).addScaledVector(r, a).addScaledVector(u, b).addScaledVector(d, e); L.target.position.copy(c); L.position.copy(c).addScaledVector(d, 420); L.target.updateMatrixWorld();
    const k = 1 - rain * .93; if (night) { L.color.setRGB(.55, .68, 1); L.intensity = .1 * smooth(-.04, -.16, s[1]) * k; } else { L.color.copy(this.un.uSunC.value); const m = Math.max(L.color.r, L.color.g, L.color.b, 1e-4); L.color.multiplyScalar(1 / m); L.intensity = m * 3.3 * k * smooth(-.02, .05, s[1]); }
    this.exposure = lerp(lerp(1.05, 1.75, smooth(.3, .02, s[1])), 2.9, U.night.value) * lerp(1, 1.12, rain);
  }
  derive() {
    const s = this.s, t = trans(RE + 60, Math.max(s[1], .004), this.haze), f = smooth(-.03, .03, s[1]); this.un.uSunC.value.setRGB(t[0] * f, t[1] * f, t[2] * f); const amb = [0, 0, 0]; let w = 0; for (let i = 0; i < 8; i++) for (const y of [.12, .45, .85]) { const a = i / 8 * 6.283, c = Math.sqrt(1 - y * y), v = this.sample([Math.cos(a) * c, y, Math.sin(a) * c]); for (let k = 0; k < 3; k++) amb[k] += v[k] * y; w += y; }
    const n = U.night.value; const A = this.un.uAmb.value.setRGB(amb[0] / w, amb[1] / w, amb[2] / w); const over = this.lr, g = (A.r + A.g + A.b) / 3; A.lerp(new THREE.Color(g * .95, g, g * 1.06), over * .8).multiplyScalar(1 - over * .25); A.r += .014 * n; A.g += .014 * n; A.b += .019 * n; const G = this.un.uGnd.value; G.setRGB(A.r * .22 + t[0] * f * Math.max(s[1], 0) * .16, A.g * .22 + t[1] * f * Math.max(s[1], 0) * .16, A.b * .16 + t[2] * f * Math.max(s[1], 0) * .09);
    const az = Math.atan2(s[2], s[0]); const hs = this.sample([Math.cos(az), .012, Math.sin(az)]), ho = this.sample([Math.cos(az + 2.6), .012, Math.sin(az + 2.6)]); this.fog.hor.setRGB(...ho).lerp(A, over * .9); this.fog.sun.setRGB(...hs).lerp(A, over * .9); for (const c of [this.fog.hor, this.fog.sun]) { const m = Math.max(c.r, c.g, c.b); if (m > 1.6) c.multiplyScalar(1.6 / m); c.r += .02 * n; c.g += .015 * n; c.b += .014 * n; }
  }
  env() { this.un.uEnv.value = 1; const old = this.rt; this.rt = this.pm.fromScene(this.envScene, 0, .1, 200); this.un.uEnv.value = 0; this.scene.environment = this.rt.texture; old?.dispose(); }
}
