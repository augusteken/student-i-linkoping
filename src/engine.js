import { clamp, lerp, rng } from './util.js';
// Five-cylinder turbo, built from individual exhaust pulses. Firing order 1-2-4-5-3, one pulse every 144 degrees of crank.
// Unequal manifold runners make every cylinder sound a little different, and that is where the off-beat warble comes from.
const CYL = [[1, 0], [.78, .022], [.96, -.014], [.71, .032], [.88, -.02]]; // loudness and timing error (share of a firing gap) in firing order
export const LAYERS = [850, 1700, 3000, 4600, 6300];
export function exhaustLoop(rpm, load, sr, seed = 1) { // seamless loop of whole engine cycles
  const cycles = Math.max(6, Math.round(rpm / 120 * .9)), cyc = 120 / rpm, n = Math.round(cycles * cyc * sr), y = new Float32Array(n), r = rng(seed), gap = cyc / 5;
  const modes = load ? [[82, 1, 17], [164, .85, 26], [251, .62, 38], [418, .46, 60], [690, .30, 95], [1180, .20, 150], [2100, .10, 260]] : [[78, 1, 20], [156, .55, 34], [240, .32, 52], [430, .14, 90], [900, .06, 160]]; const len = Math.min(n, Math.round(sr * (load ? .16 : .12)));
  const pulse = new Float32Array(len), hiss = load ? .16 : .05; for (let i = 0; i < len; i++) { const t = i / sr; let v = 0; for (const [f, g, d] of modes) v += g * Math.exp(-t * d) * Math.sin(6.2832 * f * t); pulse[i] = v * Math.min(1, t * 2400); }
  const hn = Math.min(len, Math.round(sr * .035)), he = new Float32Array(hn); for (let i = 0; i < hn; i++) he[i] = hiss * Math.exp(-i / sr * 130) * Math.min(1, i / sr * 2400);
  for (let c = 0; c < cycles; c++) for (let k = 0; k < 5; k++) { const [a, o] = CYL[k], j = (r() - .5) * (load ? .012 : .035), i0 = Math.round((c * 5 + k + o + j) * gap * sr) + n, amp = a * (1 + (r() - .5) * (load ? .10 : .30)); let nz = 0, q = i0 % n; for (let i = 0; i < len; i++) { let v = pulse[i]; if (i < hn) { nz = nz * .55 + (r() * 2 - 1) * .45; v += nz * he[i]; } y[q] += v * amp; if (++q === n) q = 0; } }
  let e = 0; for (const v of y) e += v * v; const g = (load ? .30 : .24) / Math.sqrt(e / n), drive = load ? 1.9 : 1.1; for (let i = 0; i < n; i++) y[i] = Math.tanh(y[i] * g * drive) / Math.tanh(drive) * .8; return y;
}
export class Engine {
  constructor(c, out) {
    this.c = c; const G = v => { const g = c.createGain(); g.gain.value = v; return g; }, B = (t, f, q, g) => { const b = c.createBiquadFilter(); b.type = t; b.frequency.value = f; if (q) b.Q.value = q; if (g) b.gain.value = g; return b; }; this.out = G(0); this.out.connect(out);
    this.lp = B('lowpass', 900, .6); const body = B('peaking', 145, 1.1, 5), bark = B('peaking', 520, 1.2, 4); this.lp.connect(body); body.connect(bark); bark.connect(this.out); this.L = [];
    for (const [i, rpm] of LAYERS.entries()) for (const load of [0, 1]) { const y = exhaustLoop(rpm, load, c.sampleRate, i * 2 + load + 3), b = c.createBuffer(1, y.length, c.sampleRate); b.copyToChannel(y, 0); const s = c.createBufferSource(), g = G(0); s.buffer = b; s.loop = true; s.connect(g); g.connect(this.lp); s.start(); this.L.push({ s, g, rpm, load, i }); }
    const osc = (type, f) => { const o = c.createOscillator(); o.type = type; o.frequency.value = f; o.start(); return o; }; const nb = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = nb.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; this.nb = nb; const nz = () => { const s = c.createBufferSource(); s.buffer = nb; s.loop = true; s.start(); return s; };
    this.in = osc('sawtooth', 40); this.inF = B('bandpass', 420, 1.4); this.inG = G(0); this.in.connect(this.inF); this.inF.connect(this.inG); this.inG.connect(this.out); // intake growl on the 2.5 order
    this.tu = osc('sine', 4000); this.tuG = G(0); this.tu.connect(this.tuG); this.tuG.connect(this.out); this.tn = nz(); this.tnF = B('bandpass', 5000, 7); this.tnG = G(0); this.tn.connect(this.tnF); this.tnF.connect(this.tnG); this.tnG.connect(this.out); // turbo whistle and rush
    this.st = osc('sawtooth', 95); this.stG = G(0); const sf = B('bandpass', 700, 1.5); this.st.connect(sf); sf.connect(this.stG); this.stG.connect(this.out); this.blow = 0; this.pop = 0;
  }
  burst(t, d, v, f0, f1, q) { const c = this.c, s = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.nb; b.type = 'bandpass'; b.Q.value = q; b.frequency.setValueAtTime(f0, t); b.frequency.exponentialRampToValueAtTime(f1, t + d); g.gain.setValueAtTime(.0001, t); g.gain.linearRampToValueAtTime(v, t + .012); g.gain.exponentialRampToValueAtTime(.0006, t + d); s.connect(b); b.connect(g); g.connect(this.out); s.start(t, Math.random()); s.stop(t + d + .05); }
  update(e, on, dt) { // e: rpm, thr, boost, crank, blow
    const c = this.c, t = c.currentTime, set = (p, v, k = .035) => p.setTargetAtTime(v, t, k); set(this.out.gain, on ? .62 : 0, on ? .04 : .12); if (!on) { this.blow = e.blow; return; }
    const run = e.crank > .25 ? 0 : 1, rpm = Math.max(500, e.rpm), x = Math.log(rpm), ld = clamp(e.thr * 1.5 - .12); for (const q of this.L) { const lo = Math.log(LAYERS[q.i - 1] ?? 300), mid = Math.log(q.rpm), hi = Math.log(LAYERS[q.i + 1] ?? 12000); const w = x < mid ? clamp((x - lo) / (mid - lo)) : clamp((hi - x) / (hi - mid)); set(q.g.gain, run * Math.sin(w * Math.PI / 2) * (q.load ? Math.sin(ld * Math.PI / 2) : Math.cos(ld * Math.PI / 2) * .62)); set(q.s.playbackRate, rpm / q.rpm, .02); }
    set(this.lp.frequency, 520 + rpm * .22 + ld * 2600); set(this.in.frequency, rpm / 24, .02); set(this.inF.frequency, 300 + rpm * .11); set(this.inG.gain, run * ld * lerp(.05, .20, clamp(rpm / 6000)));
    const sp = e.boost; set(this.tu.frequency, 2600 + sp * 6200 + rpm * .25, .06); set(this.tuG.gain, sp * sp * .020, .06); set(this.tnF.frequency, 2400 + sp * 4800, .06); set(this.tnG.gain, sp * .075, .06); set(this.stG.gain, e.crank > .25 ? .35 : 0, .015); set(this.st.frequency, 92 + Math.sin(t * 34) * 16, .01);
    if (e.blow !== this.blow) { this.blow = e.blow; this.burst(t, .34, .30, 5200, 1500, 1.1); for (let i = 0; i < 4; i++) this.burst(t + .05 + i * .055, .05, .13 - i * .025, 2100, 1300, 2); }
    if (ld < .1 && rpm > 3000 && (this.pop -= dt) < 0) { this.pop = .07 + Math.random() * .35; this.burst(t, .06, .10 + Math.random() * .14, 420, 160, 1.6); } // crackle on the overrun
  }
}
