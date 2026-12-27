// EBB — procedural audio engine. Web Audio API only: no audio files, no libraries.
//
//   import { createAudio } from './audio/audio.js';
//   const audio = createAudio();                     // never throws, even without Web Audio
//   await audio.start();                             // call from a user gesture
//   audio.event('stepStone', { pos, vol: 0.8 });     // one-shot
//   audio.setEnvironment('chapel');                  // reverb + ambience bed
//   audio.setFlood(0.4); audio.setMusic('explore');  // adaptive layers
//
// Signal flow: voices → buses (sfx | ambience | music) → dry gain + reverb send →
// sum → underwater low-pass → master gain → compressor → destination.
// Everything is scheduled against ctx.currentTime. Random textures (torch ticks,
// drips, bubbles, flood heartbeat, music bells) come from a look-ahead scheduler.

const LN60 = 6.907755;      // ln(1000): one e-fold of an exponential decay = 8.69 dB
const MAX_SHOTS = 28;       // simultaneous one-shot voices before stealing
const LOOKAHEAD = 0.45;     // seconds of scheduler look-ahead in live contexts
const TICK_MS = 120;        // scheduler timer period in live contexts
const SEND = { sfx: 0.18, ambience: 0.1, music: 0.5 };           // reverb send per bus
const RETURN = { outside: 1.4, chapel: 2.2, siphon: 2.0 };     // reverb return per environment
// rt60: reverb time (s); pre: pre-delay; build: tail build-up; k0→k1: one-pole coefficient (bright → dark)
const IRSPEC = {
  outside: { rt60: 0.54, pre: 0.004, build: 0.015, k0: 0.7, k1: 0.2, taps: 3, tapSpan: 0.03 },
  chapel: { rt60: 2.8, pre: 0.02, build: 0.12, k0: 0.5, k1: 0.06, taps: 10, tapSpan: 0.08 },
  siphon: { rt60: 0.98, pre: 0.006, build: 0.04, k0: 0.14, k1: 0.04, taps: 6, tapSpan: 0.04 },
};
const PRIORITY = {
  pickup: 3, rumble: 3, gateOpen: 3, bell: 3, blackout: 3,
  gateClose: 2, socketIn: 2, socketOut: 2, endingA: 2, endingB: 2, endingC: 2,
};
// "Mostly reverb" events: the direct sound is divided by this factor while the reverb send is
// unchanged (so 3 = a third of the direct level, i.e. predominantly reverberant).
const WET = { drip: 2.5, glyph: 3, pickup: 1.5, bell: 1.3, endingA: 1.5, endingB: 1.5, endingC: 1.5 };

export function createAudio({ context = null, rng = Math.random } = {}) {
  const R = typeof rng === 'function' ? rng : Math.random;
  const rnd = (a, b) => a + (b - a) * R();
  const pick = (list) => list[Math.min(list.length - 1, Math.floor(R() * list.length))];
  const num = (x, d) => (typeof x === 'number' && isFinite(x) ? x : d);
  const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

  let AC = null;
  try { AC = (typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext)) || null; } catch (e) { AC = null; }

  let ctx = context || null;
  let graph = false, offline = false;
  let paused = false, pauseTimer = 0;
  let masterV = 1, muted = false;
  let env = 'outside';
  let uw = false, uwLoop = null;
  let floodLv = 0, floodVoice = null;
  let tensionLv = 0, shimmer = null;
  let musicTheme = 'none', musicVoice = null;
  let listenerPos = { x: 0, y: 0, z: 0 };
  let ticker = 0;
  const busV = { sfx: 1, ambience: 1, music: 1 };
  const voices = new Set(), shots = new Set(), repeaters = new Set(), planned = [];
  const stats = { created: 0, stopped: 0, ended: 0, stopErrors: 0, errors: 0 };
  const made = new Map();                                       // voices ever created, by name
  const beds = {};
  let bedMuted = false;
  let N = null, bufs = null, irs = null, revIdx = 0, revEnv = '';

  const now = () => ctx.currentTime;
  const running = () => graph && !paused && (offline || ctx.state === 'running');

  // ── shared buffers ─────────────────────────────────────────────────────────
  function makeNoise() {
    const sr = ctx.sampleRate, n = Math.round(sr * 2), out = {};
    const mk = (name, fill) => { const b = ctx.createBuffer(1, n, sr); fill(b.getChannelData(0)); out[name] = b; };
    mk('white', (d) => { for (let i = 0; i < n; i++) d[i] = R() * 2 - 1; });
    mk('pink', (d) => {
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < n; i++) {
        const w = R() * 2 - 1;
        b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
        b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
        d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11; b6 = w * 0.115926;
      }
    });
    mk('brown', (d) => { let y = 0; for (let i = 0; i < n; i++) { y = (y + 0.02 * (R() * 2 - 1)) / 1.02; d[i] = y * 3.5; } });
    return out;
  }

  // Impulse response: decaying noise, progressively low-passed, with pre-delay, a
  // build-up and a few early reflections. Normalised to unit energy per channel.
  function makeIR(name) {
    const sp = IRSPEC[name], sr = ctx.sampleRate;
    const n = Math.round((sp.rt60 + sp.build + 0.06) * sr), pre = Math.round(sp.pre * sr);
    const buf = ctx.createBuffer(2, n, sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let lp = 0, e = 0;
      for (let i = pre; i < n; i++) {
        const t = (i - pre) / sr, tt = Math.max(0, t - sp.build);
        const a = Math.exp(-LN60 * tt / sp.rt60) * Math.min(1, t / sp.build);
        const k = sp.k0 + (sp.k1 - sp.k0) * Math.min(1, tt / sp.rt60);
        lp += k * ((R() * 2 - 1) * a - lp);
        d[i] = lp;
      }
      for (let j = 0; j < sp.taps; j++) {
        const i = pre + Math.floor(R() * sp.tapSpan * sr);
        d[i] += (R() < 0.5 ? -1 : 1) * rnd(0.1, 0.3) * (1 - (0.6 * j) / sp.taps);
      }
      for (let i = 0; i < n; i++) e += d[i] * d[i];
      const g = 1 / Math.sqrt(e || 1);
      for (let i = 0; i < n; i++) d[i] *= g;
    }
    return buf;
  }

  // ── graph ──────────────────────────────────────────────────────────────────
  function build() {
    const c = ctx;
    offline = typeof c.startRendering === 'function';
    const g = (v) => { const n = c.createGain(); n.gain.value = v; return n; };
    const bq = (type, f, q) => { const n = c.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = q; return n; };
    N = {};
    N.sum = g(1); N.lp = bq('lowpass', 20000, 0.7); N.master = g(0); N.comp = c.createDynamicsCompressor();
    try {
      N.comp.threshold.value = -12; N.comp.knee.value = 20; N.comp.ratio.value = 3;
      N.comp.attack.value = 0.01; N.comp.release.value = 0.25;
    } catch (e) { /* defaults are fine */ }
    N.sum.connect(N.lp); N.lp.connect(N.master); N.master.connect(N.comp); N.comp.connect(c.destination);
    N.revOut = g(1); N.revOut.connect(N.sum);
    N.conv = [c.createConvolver(), c.createConvolver()]; N.convG = [g(0), g(0)];
    for (let i = 0; i < 2; i++) {
      N.conv[i].normalize = false; N.conv[i].connect(N.convG[i]); N.convG[i].connect(N.revOut);
    }
    N.bus = {};
    for (const name of ['sfx', 'ambience', 'music']) {
      const b = { node: g(busV[name]), duck: g(1), dry: g(1), send: g(SEND[name]) };
      b.node.connect(b.duck); b.duck.connect(b.dry); b.dry.connect(N.sum);
      b.duck.connect(b.send); b.send.connect(N.conv[0]); b.send.connect(N.conv[1]);
      N.bus[name] = b;
    }
    bufs = makeNoise();
    irs = { outside: makeIR('outside'), chapel: makeIR('chapel'), siphon: makeIR('siphon') };
    revIdx = 0; revEnv = env; N.conv[0].buffer = irs[env]; N.convG[0].gain.value = RETURN[env];
    graph = true;
    startBed(env, now(), 0.6);
    applyMaster(0.05);
  }

  function applyMaster(dur, at) {
    if (!graph) return;
    rampTo(N.master.gain, muted ? 0 : masterV, at == null ? now() : at, dur);
  }

  // ── parameter helpers ──────────────────────────────────────────────────────
  function track(v, n) { v.nodes.push(n); return n; }
  function mkGain(v, val) { const n = ctx.createGain(); n.gain.value = val; return track(v, n); }
  function mkFilter(v, type, f, q) { const n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = q; return track(v, n); }
  // Freeze a parameter's automation at its current value, so a new ramp starts without a jump.
  // AudioParam.value lags behind scheduled events (and is never updated before an offline
  // render starts), so every ramp that may later be re-scheduled keeps its own record of the
  // last automation segment. hold() then continues exactly from the value the curve has at t.
  const sched = new WeakMap();
  function valueAt(p, t) {
    const r = sched.get(p);
    if (!r) return p.value;
    if (t <= r.t0) return r.v0;
    if (r.mode === 'lin') return r.v0 + (r.v1 - r.v0) * Math.min(1, (t - r.t0) / (r.t1 - r.t0));
    if (r.mode === 'target') return r.v1 + (r.v0 - r.v1) * Math.exp(-(t - r.t0) / r.tau);
    return r.v1;
  }
  function hold(p, t) {
    const v = valueAt(p, t);
    p.cancelScheduledValues(t); p.setValueAtTime(v, t);
    sched.set(p, { mode: 'set', t0: t, t1: t, v0: v, v1: v });
  }
  function lin(p, v, t1) {
    const r = sched.get(p), t0 = r ? r.t1 : t1, v0 = r ? r.v1 : p.value;
    p.linearRampToValueAtTime(v, t1);
    sched.set(p, { mode: 'lin', t0, t1, v0, v1: v });
  }
  function rampTo(p, v, t, dur) { hold(p, t); lin(p, v, t + Math.max(0.005, dur)); }
  function fadeIn(p, v, t, dur) { p.setValueAtTime(0, t); sched.set(p, { mode: 'set', t0: t, t1: t, v0: 0, v1: 0 }); lin(p, v, t + Math.max(0.005, dur)); }
  function setValueNow(p, v, t) { hold(p, t); p.setValueAtTime(v, t); }
  function setParamSmooth(p, v, t, tau) {
    const tt = Math.max(0.005, tau), v0 = valueAt(p, t);
    p.setTargetAtTime(v, t, tt);
    sched.set(p, { mode: 'target', t0: t, t1: t, v0, v1: v, tau: tt });
  }

  function setPannerPos(p, pos) {
    try {
      if (p.positionX) { p.positionX.value = num(pos.x, 0); p.positionY.value = num(pos.y, 0); p.positionZ.value = num(pos.z, 0); }
      else p.setPosition(num(pos.x, 0), num(pos.y, 0), num(pos.z, 0));
    } catch (e) { /* ignore */ }
  }
  function makePanner(pos) {
    const p = ctx.createPanner();
    try {
      p.panningModel = 'HRTF'; p.distanceModel = 'inverse'; p.refDistance = 1.5; p.maxDistance = 60; p.rolloffFactor = 1.1;
    } catch (e) { /* ignore */ }
    setPannerPos(p, pos);
    return p;
  }

  // ── voices ─────────────────────────────────────────────────────────────────
  function newVoice(kind, name, o) {
    const opt = o || {};
    const v = {
      kind, name, priority: opt.priority || 0, vol: num(opt.vol, 1), nodes: [], sources: [], pending: 0,
      dead: false, stopped: false, children: [], repeaters: [], params: null,
    };
    v.mix = mkGain(v, 1);
    v.out = mkGain(v, v.vol); v.mix.connect(v.out);
    let tail = v.out;
    if (opt.pos && isFinite(num(opt.pos.x, NaN)) && isFinite(num(opt.pos.z, NaN))) {
      v.panner = track(v, makePanner(opt.pos)); tail.connect(v.panner); tail = v.panner;
    } else if (typeof opt.pan === 'number' && ctx.createStereoPanner) {
      v.pan = track(v, ctx.createStereoPanner()); v.pan.pan.value = clamp(opt.pan, -1, 1); tail.connect(v.pan); tail = v.pan;
    }
    // `wet` (≥ 1 = "mostly reverb") keeps the reverb and attenuates the direct sound instead.
    const wet = Math.max(1, num(opt.wet, 1));
    const sendTo = (dest) => {
      if (wet !== 1) { v.dry = mkGain(v, 1 / wet); tail.connect(v.dry); v.dry.connect(dest); } else tail.connect(dest);
    };
    if (opt.dest) {                                    // a bed's scheduled drips: muted with the bed
      sendTo(opt.dest);
      if (opt.owner) { opt.owner.children.push(v); if (opt.owner.kind === 'bed') v.bedChild = true; }
    } else if (opt.parent) { tail.connect(opt.parent.mix); opt.parent.children.push(v); }
    else {
      // Every voice feeds the bus input only (user gain → duck → dry + reverb send), so bus
      // volume, mute and ducking act on the direct sound and its reverb alike.
      sendTo((N.bus[opt.bus] || N.bus.sfx).node);
      if (opt.owner) opt.owner.children.push(v);       // scheduled by a loop / layer; stops with it
    }
    made.set(name, (made.get(name) || 0) + 1);
    voices.add(v);
    if (kind === 'shot') shots.add(v);
    return v;
  }

  // Register a source node: start it (starter), then give it a stop time. Chromium rejects
  // stop() before start() — and never fires onended — so the order here is mandatory.
  function addSource(v, s, start, end, starter) {
    stats.created++; s.__ebStop = false; s.__ebStart = start;
    v.sources.push(s); v.nodes.push(s); v.pending++;
    s.onended = () => { stats.ended++; if (!s.__ebCounted && --v.pending <= 0) dispose(v); };
    starter(s);
    // Ends within the next second are scheduled at once; distant ones just in time, so a
    // stop / steal can still end them early. An offline render has no timer: there, every end
    // inside the render is scheduled now and anything later stays open for stopAll.
    if (end != null && end <= (offline ? ctx.length / ctx.sampleRate - 0.02 : now() + 1)) stopSrc(s, end);
    else if (end != null) { planned.push({ s, t: end }); ensureTicker(); }
    return s;
  }
  function stopSrc(s, t) {
    if (s.__ebStop) return;
    s.__ebStop = true; stats.stopped++;
    try { s.stop(Math.max(t, (s.__ebStart || 0) + 0.002)); } catch (e) { stats.stopErrors++; }   // never happens: start() precedes stop()
  }
  // End a source on behalf of a stopped voice. One that has not started yet can only ever be
  // silent, so it is detached at once and counted as ended instead of waiting for its start time.
  function endSource(v, s, t) {
    if (s.__ebStop) return;
    stopSrc(s, t);
    if (s.__ebStart > now() + 0.05) {
      try { s.disconnect(); } catch (e) { /* ignore */ }
      s.__ebCounted = true;
      if (--v.pending <= 0) dispose(v);
    }
  }
  function dispose(v) {
    if (v.dead) return;
    v.dead = true; v.stopped = true;
    voices.delete(v); shots.delete(v);
    for (const n of v.nodes) { try { n.disconnect(); } catch (e) { /* ignore */ } }
    v.nodes.length = 0; v.sources.length = 0;
  }

  // Fade a voice (with its repeaters and child voices) to silence, then stop its sources.
  function fadeOutVoice(v, t, fade) {
    if (!v || v.stopped || v.dead) return;
    v.stopped = true;
    if (v.kind === 'shot') shots.delete(v);
    const f = Math.max(0.005, fade);
    rampTo(v.out.gain, 0, t, f);
    const end = t + f + 0.03;
    for (const s of v.sources) if (!s.__ebStop) endSource(v, s, end);
    for (const r of v.repeaters) { r.dead = true; repeaters.delete(r); }
    v.repeaters.length = 0;
    for (const c of v.children) if (!c.dead && !c.stopped) {
      c.stopped = true; if (c.kind === 'shot') shots.delete(c);
      const cf = Math.min(f, 0.05);
      rampTo(c.out.gain, 0, t, cf);
      const ce = t + cf + 0.03;
      for (const s of c.sources) if (!s.__ebStop) endSource(c, s, ce);
    }
    v.children.length = 0;
    if (!v.pending) dispose(v);
    stopTicker();
  }

  // Voice cap: steal the lowest-priority, quietest one-shot — unless the new voice is it.
  function makeRoom(pri, vol) {
    let worst = null, worstScore = Infinity;
    for (const s of shots) {
      if (s.stopped) continue;
      const sc = s.priority * 100 + s.vol;
      if (sc < worstScore) { worstScore = sc; worst = s; }
    }
    if (!worst || worstScore >= pri * 100 + vol) return false;
    fadeOutVoice(worst, now(), 0.015);
    return true;
  }

  // ── look-ahead scheduler ───────────────────────────────────────────────────
  function ensureTicker() { if (!ticker && !offline && graph) ticker = setInterval(tick, TICK_MS); }
  function stopTicker() { if (ticker && !repeaters.size && !planned.length) { clearInterval(ticker); ticker = 0; } }
  function tick() {
    if (!graph || paused) return;
    const h = now() + LOOKAHEAD;
    for (let i = planned.length - 1; i >= 0; i--) {
      const e = planned[i];
      if (e.s.__ebStop || e.t <= h) { stopSrc(e.s, e.t); planned[i] = planned[planned.length - 1]; planned.pop(); }
    }
    for (const r of Array.from(repeaters)) pump(r);
    stopTicker();
  }
  function pump(r) {
    if (r.dead || !graph) return;
    // In an offline render nothing is scheduled into its last second, so every sound can end.
    const horizon = offline ? Math.max(now(), ctx.length / ctx.sampleRate - 1) : now() + LOOKAHEAD;
    let guard = 0;
    while (!r.dead && r.next < horizon && guard++ < 20000) {
      const when = Math.max(r.next, now() + 0.003);
      try { r.fire(when); } catch (e) { stats.errors++; break; }   // counted: a broken recipe must not pass unnoticed
      r.next += Math.max(0.02, r.interval());
    }
  }
  function addRepeater(v, first, interval, fire) {
    const r = { next: now() + Math.max(0.01, first), interval, fire, dead: false };
    v.repeaters.push(r); repeaters.add(r); pump(r); ensureTicker();
    return r;
  }

  // ── sound primitives ───────────────────────────────────────────────────────
  // Envelope: 0 → peak (linear or soft exponential attack, ≥ 5 ms) → hold → exponential release.
  function envelope(v, t0, peak, attack, tau, hold, soft) {
    const g = mkGain(v, 0), p = g.gain, a = Math.max(0.005, attack), tt = Math.max(0.004, tau || 0.01);
    p.setValueAtTime(0, t0);
    if (soft) p.setTargetAtTime(peak, t0, a / 3); else p.linearRampToValueAtTime(peak, t0 + a);
    const rel = t0 + a + (hold || 0);
    if (hold > 0 && !soft) p.setValueAtTime(peak, rel);
    p.setTargetAtTime(0, rel, tt);
    return { g, end: rel + tt * LN60, rel };
  }
  function applyFilters(v, tail, o, t0) {
    const out = [];
    for (const f of [o.f1, o.f2]) {
      if (!f) continue;
      const bq = mkFilter(v, f.type || 'bandpass', f.f, num(f.q, 1));
      bq.frequency.setValueAtTime(f.f, t0);
      if (f.to) bq.frequency.exponentialRampToValueAtTime(Math.max(10, f.to), t0 + num(f.ramp, 0.1));
      if (f.path) for (const st of f.path) bq.frequency.exponentialRampToValueAtTime(Math.max(10, st[0]), t0 + st[1]);
      tail.connect(bq); tail = bq; out.push(bq);
    }
    return { tail, filters: out };
  }
  // Filtered noise burst. o: t0, type, peak, attack, tau, hold, soft, f1, f2, loop, dest
  function burst(v, o) {
    const e = envelope(v, o.t0, o.peak, num(o.attack, 0.005), o.tau, o.hold || 0, !!o.soft);
    const s = ctx.createBufferSource(); s.buffer = bufs[o.type || 'white']; s.loop = true;
    addSource(v, s, o.t0, o.loop ? null : e.end + 0.05, (src) => src.start(o.t0, R() * 1.5));
    let r = { tail: s, filters: [] };
    if (o.f1 || o.f2) r = applyFilters(v, s, o, o.t0);
    r.tail.connect(e.g); e.g.connect(o.dest || v.mix);
    e.filters = r.filters;
    return e;
  }
  // Oscillator tone. o: t0, wave, f, fEnd, glide, peak, attack, tau, hold, soft, filt, loop, dest
  function tone(v, o) {
    const e = envelope(v, o.t0, o.peak, num(o.attack, 0.005), o.tau, o.hold || 0, !!o.soft);
    const s = ctx.createOscillator(); s.type = o.wave || 'sine';
    s.frequency.setValueAtTime(o.f, o.t0);
    if (o.fEnd) s.frequency.exponentialRampToValueAtTime(Math.max(10, o.fEnd), o.t0 + num(o.glide, 0.1));
    addSource(v, s, o.t0, o.loop ? null : e.end + 0.05, (src) => src.start(o.t0));
    let tail = s;
    if (o.filt) {
      const bq = mkFilter(v, o.filt.type || 'lowpass', o.filt.f, num(o.filt.q, 1));
      bq.frequency.setValueAtTime(o.filt.f, o.t0);
      if (o.filt.to) bq.frequency.exponentialRampToValueAtTime(Math.max(10, o.filt.to), o.t0 + num(o.filt.ramp, 0.1));
      tail.connect(bq); tail = bq;
    }
    tail.connect(e.g); e.g.connect(o.dest || v.mix);
    return e;
  }
  // Persistent filtered noise (loops, beds). o: t0, type, f1, f2, level, dest
  function steady(v, o) {
    const s = ctx.createBufferSource(); s.buffer = bufs[o.type || 'pink']; s.loop = true;
    addSource(v, s, o.t0, null, (src) => src.start(o.t0, R() * 1.5));
    let r = { tail: s, filters: [] };
    if (o.f1 || o.f2) r = applyFilters(v, s, o, o.t0);
    const g = mkGain(v, num(o.level, 1));
    r.tail.connect(g); g.connect(o.dest || v.mix);
    return { src: s, gain: g, filters: r.filters };
  }
  // Persistent oscillator. o: t0, wave, f, detune, level, dest
  function osc(v, o) {
    const s = ctx.createOscillator(); s.type = o.wave || 'sine'; s.frequency.value = o.f; s.detune.value = o.detune || 0;
    addSource(v, s, o.t0, null, (src) => src.start(o.t0));
    const g = mkGain(v, num(o.level, 1));
    s.connect(g); g.connect(o.dest || v.mix);
    return { src: s, gain: g };
  }
  // LFO → gain(depth) → AudioParam. `end` = when it may stop (null = with the voice).
  function lfo(v, rate, depth, param, t0, wave, end) {
    const s = ctx.createOscillator(); s.type = wave || 'sine'; s.frequency.value = rate;
    const g = mkGain(v, depth);
    addSource(v, s, t0, end || null, (src) => src.start(t0)); s.connect(g); g.connect(param);
    return { src: s, gain: g };
  }
  const tk = (x, k) => x / k;   // time constants scale inversely with pitch

  // ── shared recipe pieces ───────────────────────────────────────────────────
  function thump(v, t, k, peak) {
    tone(v, { t0: t, wave: 'sine', f: 120 * k, fEnd: 62 * k, glide: tk(0.06, k), peak, attack: 0.005, tau: tk(0.022, k) });
  }
  function heartbeatAt(v, t, k) {
    tone(v, { t0: t, wave: 'sine', f: 62 * k, fEnd: 44 * k, glide: tk(0.09, k), peak: 0.36, attack: 0.008, tau: tk(0.045, k) });
    tone(v, { t0: t + tk(0.11, k), wave: 'sine', f: 58 * k, fEnd: 40 * k, glide: tk(0.08, k), peak: 0.24, attack: 0.008, tau: tk(0.04, k) });
    burst(v, { t0: t, type: 'pink', peak: 0.07, attack: 0.008, tau: tk(0.04, k), f1: { type: 'lowpass', f: 200 * k, q: 0.7 } });
  }
  function bellTone(v, t, f, peak, tau) {
    tone(v, { t0: t, wave: 'sine', f, peak, attack: 0.005, tau });
    tone(v, { t0: t, wave: 'sine', f: f * 2.76, peak: peak * 0.3, attack: 0.005, tau: tau / 2.5 });
    tone(v, { t0: t, wave: 'triangle', f, peak: peak * 0.3, attack: 0.005, tau: tau / 1.6 });
  }
  function chord(v, t, freqs, peak, attack, tau, wave) {
    for (let i = 0; i < freqs.length; i++) {
      tone(v, { t0: t + i * 0.04, wave: wave || 'sine', f: freqs[i], peak, attack, tau, soft: true });
    }
  }
  function dripAt(v, t, k) {
    const f = rnd(0.7, 1.3) * 900 * k;
    tone(v, { t0: t, wave: 'sine', f, fEnd: f * 1.67, glide: tk(0.04, k), peak: 0.75, attack: 0.005, tau: tk(0.035, k) });
  }
  // Amplitude jitter applied after an envelope, so the sound still ends when the envelope does.
  function jitterStage(v, rate, depth, t, end, wave) {
    const j = mkGain(v, 1);
    j.connect(v.mix);
    lfo(v, rate, Math.min(0.7, depth), j.gain, t, wave || 'sine', end);
    return j;
  }
  function bubbleAt(v, t, k, peak) {
    const f = rnd(350, 900) * k;
    tone(v, { t0: t, wave: 'sine', f, fEnd: f * rnd(1.3, 1.6), glide: 0.03, peak, attack: 0.005, tau: 0.025 });
  }

  // ── one-shot recipes: (voice, start time, pitch multiplier) ────────────────
  const EVENTS = {
    // Dry stone footstep: band-passed noise burst + a tiny low thump. Pitch randomised ±15 %.
    stepStone(v, t, k) {
      const kk = k * rnd(0.85, 1.15);
      burst(v, { t0: t, type: 'white', peak: 0.62, attack: 0.005, tau: tk(0.013, kk), f1: { type: 'bandpass', f: rnd(1200, 2400) * kk, q: 1.1 } });
      thump(v, t, kk, 0.46);
    },
    stepWet(v, t, k) {
      const kk = k * rnd(0.85, 1.15);
      burst(v, { t0: t, type: 'white', peak: 0.58, attack: 0.005, tau: tk(0.014, kk), f1: { type: 'bandpass', f: rnd(900, 1600) * kk, q: 1 } });
      burst(v, { t0: t, type: 'white', peak: 0.38, attack: 0.012, tau: tk(0.045, kk), f1: { type: 'lowpass', f: 3000 * kk, q: 0.7 } });
      thump(v, t, kk, 0.38);
    },
    // Shallow-water slosh: low-passed noise with a wobbling band-pass.
    wade(v, t, k) {
      burst(v, { t0: t, type: 'pink', peak: 0.38, attack: 0.03, hold: 0.05, tau: 0.045, f1: { type: 'lowpass', f: 900 * k, q: 0.7 } });
      const wob = burst(v, { t0: t, type: 'white', peak: 0.07, attack: 0.02, hold: 0.05, tau: 0.05, f1: { type: 'bandpass', f: 1200 * k, q: 2.5 } });
      lfo(v, 18 * k, 220 * k, wob.filters[0].frequency, t, 'sine', wob.end);
    },
    jump(v, t, k) {
      burst(v, { t0: t, type: 'white', peak: 0.9, attack: 0.012, tau: tk(0.04, k), f1: { type: 'lowpass', f: 1500 * k, q: 0.7 } });
    },
    land(v, t, k) {
      tone(v, { t0: t, wave: 'sine', f: 70 * k, fEnd: 45 * k, glide: tk(0.12, k), peak: 0.55, attack: 0.005, tau: tk(0.065, k) });
      burst(v, { t0: t, type: 'white', peak: 0.28, attack: 0.005, tau: tk(0.02, k), f1: { type: 'bandpass', f: 800 * k, q: 0.8 } });
    },
    // Body entering water: wide sweeping noise burst + descending 'plips'.
    splash(v, t, k) {
      burst(v, { t0: t, type: 'white', peak: 0.42, attack: 0.01, tau: tk(0.13, k), f1: { type: 'bandpass', f: 2500 * k, q: 1, to: 500 * k, ramp: tk(0.3, k) } });
      const n = 4 + Math.floor(R() * 3);
      for (let i = 0; i < n; i++) {
        const f = rnd(600, 1000) * k;
        tone(v, { t0: t + rnd(0.04, 0.36) / k, wave: 'sine', f, fEnd: f * 0.45, glide: rnd(0.05, 0.08) / k, peak: 0.11, attack: 0.005, tau: 0.03 / k });
      }
    },
    swimStroke(v, t, k) {
      burst(v, { t0: t, type: 'pink', peak: 0.36, attack: 0.05, hold: 0.04, tau: 0.05, soft: true, f1: { type: 'lowpass', f: 700 * k, q: 0.7 } });
      burst(v, { t0: t, type: 'white', peak: 0.12, attack: 0.04, hold: 0.02, tau: 0.05, soft: true, f1: { type: 'bandpass', f: 1200 * k, q: 1.2 } });
    },
    dive(v, t, k) {
      tone(v, { t0: t, wave: 'sine', f: 500 * k, fEnd: 150 * k, glide: tk(0.18, k), peak: 0.38, attack: 0.005, tau: tk(0.06, k) });
      burst(v, { t0: t, type: 'pink', peak: 0.2, attack: 0.01, tau: tk(0.05, k), f1: { type: 'lowpass', f: 500 * k, q: 0.7 } });
    },
    // Gasp: two soft band-passed noise bursts. Kept subtle.
    surface(v, t, k) {
      burst(v, { t0: t, type: 'white', peak: 0.34, attack: 0.02, tau: 0.03, soft: true, f1: { type: 'bandpass', f: 2400 * k, q: 0.7 } });
      burst(v, { t0: t + 0.14, type: 'white', peak: 0.3, attack: 0.03, tau: 0.045, soft: true, f1: { type: 'bandpass', f: 1600 * k, q: 0.8 } });
    },
    breathLow(v, t, k) {
      burst(v, { t0: t, type: 'pink', peak: 0.3, attack: 0.06, tau: 0.08, soft: true, f1: { type: 'bandpass', f: 600 * k, q: 2 } });
      tone(v, { t0: t, wave: 'sine', f: 200 * k, peak: 0.09, attack: 0.06, tau: 0.08, soft: true });
    },
    heartbeat(v, t, k) { heartbeatAt(v, t, k); },
    // Taking the pearl: rising glassy arpeggio (880 / 1320 / 1760 Hz, staggered 60 ms) + shimmer swell.
    pickup(v, t, k) {
      const f = [880, 1320, 1760], p = [0.3, 0.22, 0.16];
      for (let i = 0; i < 3; i++) {
        tone(v, { t0: t + i * 0.06, wave: 'sine', f: f[i] * k, peak: p[i], attack: 0.005, tau: tk(0.18, k) });
        tone(v, { t0: t + i * 0.06, wave: 'triangle', f: f[i] * 2 * k, peak: p[i] * 0.15, attack: 0.005, tau: tk(0.1, k) });
      }
      burst(v, { t0: t, type: 'white', peak: 0.05, attack: 0.3, tau: 0.3, soft: true, f1: { type: 'highpass', f: 6000 * k, q: 0.7 } });
    },
    // The theft: deep rumble swelling up over 0.8 s + a sub drop.
    rumble(v, t, k) {
      burst(v, { t0: t, type: 'brown', peak: 0.22, attack: 0.8, hold: 1.2, tau: 0.9, soft: true, f1: { type: 'lowpass', f: 80 * k, q: 1 } });
      burst(v, { t0: t, type: 'brown', peak: 0.07, attack: 0.5, hold: 1.2, tau: 0.9, soft: true, f1: { type: 'lowpass', f: 220 * k, q: 0.7 } });
      tone(v, { t0: t, wave: 'sine', f: 55 * k, fEnd: 30 * k, glide: 2.5, peak: 0.16, attack: 0.8, hold: 1, tau: 0.9, soft: true });
    },
    torchOut(v, t, k) {
      burst(v, { t0: t, type: 'white', peak: 0.3, attack: 0.008, tau: tk(0.09, k), f1: { type: 'highpass', f: 2500 * k, q: 0.7 }, f2: { type: 'lowpass', f: 8000 * k, q: 0.7 } });
      burst(v, { t0: t + 0.03, type: 'white', peak: 0.14, attack: 0.01, tau: tk(0.025, k), f1: { type: 'bandpass', f: 4000 * k, q: 1.2 } });
    },
    glyph(v, t, k) {
      const f = 523.25 * k;
      tone(v, { t0: t, wave: 'sine', f, peak: 0.22, attack: 0.005, tau: tk(0.28, k) });
      tone(v, { t0: t, wave: 'sine', f: f * 2.76, peak: 0.066, attack: 0.005, tau: tk(0.18, k) });
    },
    // Stone door grinding on a pivot: resonant band-pass that wobbles, ending in a deep boom.
    gateOpen(v, t, k) {
      const gr = burst(v, { t0: t, type: 'pink', peak: 0.7, attack: 0.3, hold: 1.5, tau: 0.32, f1: { type: 'bandpass', f: 180 * k, q: 6 }, f2: { type: 'lowpass', f: 1200 * k, q: 0.7 } });
      lfo(v, 0.4, 25 * k, gr.filters[0].frequency, t, 'sine', gr.end);
      lfo(v, 1.7, 6 * k, gr.filters[0].frequency, t, 'sine', gr.end);
      burst(v, { t0: t, type: 'white', peak: 0.09, attack: 0.3, hold: 1.5, tau: 0.3, f1: { type: 'bandpass', f: 900 * k, q: 2 }, dest: jitterStage(v, 7, 0.6, t, t + 2.4) });
      tone(v, { t0: t + 2.0, wave: 'sine', f: 60 * k, fEnd: 35 * k, glide: 0.4, peak: 0.32, attack: 0.01, tau: 0.26 });
    },
    gateClose(v, t, k) {
      const gr = burst(v, { t0: t, type: 'pink', peak: 0.6, attack: 0.25, hold: 1, tau: 0.3, f1: { type: 'bandpass', f: 150 * k, q: 6 }, f2: { type: 'lowpass', f: 1200 * k, q: 0.7 } });
      lfo(v, 0.6, 20 * k, gr.filters[0].frequency, t, 'sine', gr.end);
      lfo(v, 1.7, 6 * k, gr.filters[0].frequency, t, 'sine', gr.end);
      tone(v, { t0: t + 1.5, wave: 'sine', f: 80 * k, fEnd: 40 * k, glide: 0.12, peak: 0.3, attack: 0.005, tau: 0.08 });
      burst(v, { t0: t + 1.5, type: 'white', peak: 0.18, attack: 0.005, tau: 0.015, f1: { type: 'bandpass', f: 1200 * k, q: 2 } });
    },
    // Pearl into a socket: resonant clink, then a warm chord swell.
    socketIn(v, t, k) {
      tone(v, { t0: t, wave: 'sine', f: 1200 * k, peak: 0.16, attack: 0.005, tau: tk(0.06, k) });
      tone(v, { t0: t, wave: 'sine', f: 1900 * k, peak: 0.1, attack: 0.005, tau: tk(0.05, k) });
      for (const f of [293.665, 440, 587.33]) {
        tone(v, { t0: t + 0.15, wave: 'triangle', f: f * k, peak: 0.06, attack: 0.3, tau: 0.7, soft: true });
        tone(v, { t0: t + 0.15, wave: 'sine', f: f * k, peak: 0.045, attack: 0.3, tau: 0.7, soft: true });
      }
    },
    socketOut(v, t, k) {
      burst(v, { t0: t, type: 'white', peak: 0.2, attack: 0.005, tau: 0.02, f1: { type: 'bandpass', f: 2000 * k, q: 1.5 } });
      tone(v, { t0: t, wave: 'sine', f: 400 * k, fEnd: 250 * k, glide: 0.04, peak: 0.12, attack: 0.005, tau: 0.03 });
      tone(v, { t0: t + 0.08, wave: 'sine', f: 600 * k, fEnd: 220 * k, glide: 0.45, peak: 0.2, attack: 0.01, tau: 0.22 });
    },
    // Bronze bell: additive partials with beating pairs; hum decays over 6 s, top partials over 0.8 s.
    bell(v, t, k) {
      const f0 = 220 * k, base = 0.28;
      const ratio = [0.5, 1, 1.2, 2.0, 2.76, 3.0, 5.4], gain = [1, 0.6, 0.4, 0.3, 0.25, 0.15, 0.08], t60 = [6, 5.2, 4.6, 3.8, 3, 2.4, 0.8];
      for (let i = 0; i < ratio.length; i++) {
        const f = f0 * ratio[i], tau = tk(t60[i] / LN60, k), pk = base * gain[i], d = rnd(0.15, 0.5) * k;
        tone(v, { t0: t, wave: 'sine', f: f + d, peak: pk * 0.55, attack: 0.005, tau });
        tone(v, { t0: t, wave: 'sine', f: f - d, peak: pk * 0.45, attack: 0.005, tau });
      }
      burst(v, { t0: t, type: 'white', peak: 0.16, attack: 0.005, tau: tk(0.012, k), f1: { type: 'bandpass', f: 3000 * k, q: 1 } });
    },
    drip(v, t, k) { dripAt(v, t, k); },
    // Dark sweep: a low-pass closing on a low tone, plus a deep boom.
    blackout(v, t, k) {
      tone(v, { t0: t, wave: 'sawtooth', f: 110 * k, peak: 0.12, attack: 0.1, hold: 0.9, tau: 0.25, filt: { type: 'lowpass', f: 2000 * k, q: 0.9, to: 80 * k, ramp: 1.5 } });
      tone(v, { t0: t + 0.5, wave: 'sine', f: 50 * k, fEnd: 28 * k, glide: 0.8, peak: 0.22, attack: 0.01, tau: 0.4 });
    },
    respawn(v, t, k) {
      tone(v, { t0: t, wave: 'sine', f: 220 * k, fEnd: 440 * k, glide: 1.2, peak: 0.15, attack: 0.3, tau: 0.4, soft: true });
      burst(v, { t0: t, type: 'pink', peak: 0.11, attack: 0.2, tau: 0.3, soft: true, f1: { type: 'bandpass', f: 1000 * k, q: 0.8 } });
    },
    uiClick(v, t, k) {
      burst(v, { t0: t, type: 'white', peak: 0.72, attack: 0.005, tau: tk(0.014, k), f1: { type: 'bandpass', f: 2500 * k, q: 2.5 } });
      tone(v, { t0: t, wave: 'sine', f: 1000 * k, peak: 0.48, attack: 0.005, tau: tk(0.024, k) });
    },
    uiHover(v, t, k) {
      burst(v, { t0: t, type: 'white', peak: 0.72, attack: 0.005, tau: tk(0.012, k), f1: { type: 'bandpass', f: 3000 * k, q: 3 } });
      tone(v, { t0: t, wave: 'sine', f: 1500 * k, peak: 0.46, attack: 0.005, tau: tk(0.024, k) });
    },
    uiBack(v, t, k) {
      tone(v, { t0: t, wave: 'sine', f: 660 * k, fEnd: 440 * k, glide: tk(0.06, k), peak: 0.42, attack: 0.005, tau: tk(0.05, k) });
    },
    // Shore wave: noise swell with a low-pass sweep 1.5 kHz → 400 Hz.
    wave(v, t, k) {
      const dur = rnd(2.5, 3.2);
      burst(v, { t0: t, type: 'pink', peak: 0.32, attack: dur * 0.35, hold: dur * 0.2, tau: dur * 0.18, soft: true, f1: { type: 'lowpass', f: 1500 * k, q: 0.7, to: 400 * k, ramp: dur } });
      burst(v, { t0: t, type: 'white', peak: 0.06, attack: dur * 0.25, hold: dur * 0.1, tau: dur * 0.14, soft: true, f1: { type: 'bandpass', f: 3000 * k, q: 0.7 } });
    },
    windGust(v, t, k) {
      burst(v, { t0: t, type: 'white', peak: 0.26, attack: 0.9, tau: 0.42, soft: true, f1: { type: 'bandpass', f: 400 * k, q: 0.8, path: [[900 * k, 1.5], [500 * k, 3]] } });
    },
    // Stingers matching the three music cadences.
    endingA(v, t, k) {
      tone(v, { t0: t, wave: 'sine', f: 73.416 * k, peak: 0.1, attack: 0.2, tau: 0.9, soft: true });
      tone(v, { t0: t, wave: 'sine', f: 110 * k, peak: 0.06, attack: 0.2, tau: 0.9, soft: true });
      chord(v, t + 0.05, [293.665, 440, 587.33].map((f) => f * k), 0.07, 0.15, 0.5, 'triangle');
      chord(v, t + 0.05, [293.665, 440, 587.33].map((f) => f * k), 0.055, 0.15, 0.5, 'sine');
      bellTone(v, t + 1.2, 391.995 * k, 0.12, 0.45);
    },
    endingB(v, t, k) {
      const arp = [293.665, 369.994, 440, 587.33, 739.989].map((f) => f * k);
      for (let i = 0; i < arp.length; i++) bellTone(v, t + i * 0.12, arp[i], 0.13 - i * 0.012, 0.45);
      chord(v, t + 0.8, [293.665, 369.994, 440, 587.33].map((f) => f * k), 0.06, 0.4, 0.5, 'triangle');
      tone(v, { t0: t, wave: 'sine', f: 73.416 * k, peak: 0.08, attack: 0.3, tau: 0.8, soft: true });
    },
    endingC(v, t, k) {
      const phrase = [293.665, 220, 349.228, 293.665].map((f) => f * k);
      for (let i = 0; i < phrase.length; i++) {
        tone(v, { t0: t + i * 0.3, wave: 'triangle', f: phrase[i], peak: 0.1, attack: 0.05, tau: 0.5, soft: true });
        tone(v, { t0: t + i * 0.3, wave: 'sine', f: phrase[i], peak: 0.075, attack: 0.05, tau: 0.5, soft: true });
      }
      tone(v, { t0: t, wave: 'sine', f: 146.832 * k, peak: 0.06, attack: 0.4, tau: 0.7, soft: true });
    },
    creak(v, t, k) {
      const j1 = jitterStage(v, 13, 0.6, t, t + 0.8), j2 = jitterStage(v, 17, 0.6, t, t + 0.8);
      tone(v, { t0: t, wave: 'sawtooth', f: 90 * k, fEnd: 140 * k, glide: 0.5, peak: 0.18, attack: 0.02, hold: 0.3, tau: 0.1, filt: { type: 'lowpass', f: 400 * k, q: 2 }, dest: j1 });
      burst(v, { t0: t, type: 'white', peak: 0.1, attack: 0.02, hold: 0.3, tau: 0.1, f1: { type: 'bandpass', f: 700 * k, q: 6 }, dest: j2 });
    },
    stoneFall(v, t, k) {
      burst(v, { t0: t, type: 'white', peak: 0.2, attack: 0.005, tau: tk(0.015, k), f1: { type: 'bandpass', f: 1500 * k, q: 2 } });
      const n = 3 + Math.floor(R() * 3);
      for (let i = 0; i < n; i++) {
        const at = t + rnd(0.06, 0.3), f = rnd(500, 800) * k;
        tone(v, { t0: at, wave: 'sine', f, fEnd: f * 0.4, glide: 0.08, peak: 0.15, attack: 0.005, tau: 0.035 });
        burst(v, { t0: at, type: 'white', peak: 0.06, attack: 0.005, tau: 0.02, f1: { type: 'bandpass', f: 2000 * k, q: 1 } });
      }
    },
    // Cluster of blips whose pitch rises over 0.8 s.
    bubbles(v, t, k) {
      const n = 8 + Math.floor(R() * 8);
      for (let i = 0; i < n; i++) {
        const f = (350 + 600 * (i / n)) * k * rnd(0.85, 1.2);
        tone(v, { t0: t + (i / n) * 0.8 * rnd(0.9, 1.1), wave: 'sine', f, fEnd: f * 1.5, glide: 0.03, peak: rnd(0.06, 0.11), attack: 0.005, tau: 0.025 });
      }
    },
    whoosh(v, t, k) {
      burst(v, { t0: t, type: 'white', peak: 0.36, attack: 0.25, tau: 0.3, soft: true, f1: { type: 'bandpass', f: 300 * k, q: 1, path: [[1800 * k, 0.4], [400 * k, 0.8]] }, f2: { type: 'lowpass', f: 3000 * k, q: 0.7 } });
    },
    thunder(v, t, k) {
      burst(v, { t0: t + 0.03, type: 'white', peak: 0.3, attack: 0.005, tau: tk(0.025, k), f1: { type: 'bandpass', f: 1200 * k, q: 0.8 } });
      burst(v, { t0: t, type: 'brown', peak: 0.42, attack: 0.15, hold: 0.3, tau: 0.42, soft: true, f1: { type: 'lowpass', f: 150 * k, q: 0.8 } });
      burst(v, { t0: t + 0.1, type: 'pink', peak: 0.12, attack: 0.1, tau: 0.4, soft: true, f1: { type: 'bandpass', f: 300 * k, q: 1 } });
    },
  };

  // ── sustained layers ───────────────────────────────────────────────────────
  // Water roar: low-passed brown noise + a band-passed surge. level 0..1 → cutoff 300→900 Hz and gain.
  function roar(v, t) {
    const lp = mkFilter(v, 'lowpass', 300, 0.8), gLow = mkGain(v, 0), hp = mkFilter(v, 'highpass', 45, 0.7);
    lp.connect(gLow); gLow.connect(v.mix);
    hp.connect(lp);                       // brown noise minus its slow wander …
    for (let i = 0; i < 2; i++) {
      const s = ctx.createBufferSource(); s.buffer = bufs.brown; s.loop = true;
      addSource(v, s, t, null, (src) => src.start(t, R() * 1.5)); s.connect(hp);
    }
    const gPink = mkGain(v, 0.3);         // … plus steadier pink noise for the body
    gPink.connect(lp);
    for (let i = 0; i < 2; i++) {
      const s = ctx.createBufferSource(); s.buffer = bufs.pink; s.loop = true;
      addSource(v, s, t, null, (src) => src.start(t, R() * 1.5)); s.connect(gPink);
    }
    const surge = steady(v, { t0: t, type: 'pink', f1: { type: 'bandpass', f: 700, q: 1 }, level: 0 });
    const surgeLfo = lfo(v, 0.21, 0, surge.gain.gain, t, 'sine');
    return {
      apply(l, at, immediate) {
        const l2 = l * l, set = immediate ? setValueNow : setParamSmooth;   // smooth while the level drifts, instant at start
        set(lp.frequency, 300 + 600 * l, at, 0.4);
        set(gLow.gain, 0.2 * l2, at, 0.4);
        set(surge.gain.gain, 0.07 * l2, at, 0.4);
        set(surgeLfo.gain.gain, 0.02 * l2, at, 0.4);
      },
    };
  }
  function dripRepeater(v, interval) {
    addRepeater(v, 0.2, interval, (when) => {
      const a = R() * 6.2832, r = rnd(3, 9);
      const c = newVoice('sub', 'drip', {
        owner: v, bus: 'ambience', wet: 6, dest: v.childBus || null,
        pos: { x: listenerPos.x + Math.cos(a) * r, y: listenerPos.y + rnd(0.5, 5), z: listenerPos.z + Math.sin(a) * r },
      });
      dripAt(c, when, 1);
    });
  }

  const LOOPS = {
    // Torch crackle: sparse noise ticks over a low hiss (positional).
    torch: {
      bus: 'sfx',
      build(v, t) {
        steady(v, { t0: t, type: 'white', f1: { type: 'bandpass', f: 3200, q: 0.7 }, level: 0.022 });
        const body = steady(v, { t0: t, type: 'brown', f1: { type: 'lowpass', f: 160, q: 0.7 }, level: 0.13 });
        lfo(v, 3.3, 0.05, body.gain.gain, t); lfo(v, 7.1, 0.025, body.gain.gain, t);
        let density = 1;
        addRepeater(v, 0.05, () => rnd(0.04, 0.22) / density, (when) => {
          const c = newVoice('sub', 'tick', { parent: v, vol: R() < 0.08 ? 2.2 : rnd(0.3, 1) });
          burst(c, { t0: when, type: 'white', peak: 0.3, attack: 0.005, tau: rnd(0.004, 0.01), f1: { type: 'bandpass', f: rnd(1800, 5200), q: 2 } });
        });
        return { crackle: (x) => { density = clamp(num(x, 1), 0, 2) || 0.05; } };
      },
    },
    waterLap: {
      bus: 'sfx',
      build(v, t) {
        const a = steady(v, { t0: t, type: 'pink', f1: { type: 'lowpass', f: 650, q: 0.7 }, level: 0.15 });
        const b = steady(v, { t0: t, type: 'pink', f1: { type: 'bandpass', f: 1100, q: 2 }, level: 0.035 });
        const l1 = lfo(v, 0.31, 0.05, a.gain.gain, t), l2 = lfo(v, 0.53, 0.035, a.gain.gain, t);
        lfo(v, 0.37, 0.018, b.gain.gain, t); lfo(v, 0.61, 0.012, b.gain.gain, t);
        let rate = 1;
        addRepeater(v, 0.3, () => rnd(0.5, 1.6) / rate, (when) => {
          const c = newVoice('sub', 'lap', { parent: v, vol: 1 });
          burst(c, { t0: when, type: 'pink', peak: 0.08, attack: 0.02, tau: 0.04, soft: true, f1: { type: 'bandpass', f: rnd(600, 1300), q: 1.5 } });
        });
        return {
          rate: (x) => {
            rate = clamp(num(x, 1), 0.1, 4);
            l1.src.frequency.setTargetAtTime(0.31 * rate, now(), 0.1);
            l2.src.frequency.setTargetAtTime(0.53 * rate, now(), 0.1);
          },
        };
      },
    },
    floodRoar: {
      bus: 'ambience',
      build(v, t) {
        const r = roar(v, t);
        r.apply(0.5, t, true);
        return { level: (x) => r.apply(clamp(num(x, 0.5), 0, 1), now()) };
      },
    },
    windLoop: {
      bus: 'ambience',
      build(v, t) {
        const w = steady(v, { t0: t, type: 'white', f1: { type: 'bandpass', f: 600, q: 0.9 }, level: 0.16 });
        lfo(v, 0.07, 260, w.filters[0].frequency, t); lfo(v, 0.19, 110, w.filters[0].frequency, t);
        lfo(v, 0.11, 0.025, w.gain.gain, t); lfo(v, 0.23, 0.015, w.gain.gain, t);
        const wh = steady(v, { t0: t, type: 'white', f1: { type: 'bandpass', f: 900, q: 8 }, level: 0.02 });
        lfo(v, 0.09, 120, wh.filters[0].frequency, t); lfo(v, 0.05, 0.012, wh.gain.gain, t);
        return { gust: (x) => setParamSmooth(w.gain.gain, 0.16 * clamp(num(x, 1), 0, 2), now(), 0.5) };
      },
    },
    seaLoop: {
      bus: 'ambience',
      build(v, t) {
        const s = steady(v, { t0: t, type: 'pink', f1: { type: 'lowpass', f: 900, q: 0.7 }, level: 0.17 });
        lfo(v, 0.08, 330, s.filters[0].frequency, t);
        const sw = lfo(v, 0.08, 0.06, s.gain.gain, t);
        const spray = steady(v, { t0: t, type: 'white', f1: { type: 'highpass', f: 2000, q: 0.7 }, level: 0.008 });
        lfo(v, 0.08, 0.004, spray.gain.gain, t);
        return { swell: (x) => setParamSmooth(sw.gain.gain, 0.06 * clamp(num(x, 1), 0, 2), now(), 0.3) };
      },
    },
    // Ambient drips around the listener (the chapel bed uses the same generator).
    dripLoop: {
      bus: 'ambience',
      build(v, t) {
        steady(v, { t0: t, type: 'brown', f1: { type: 'lowpass', f: 150, q: 0.7 }, level: 0.15 });
        steady(v, { t0: t, type: 'white', f1: { type: 'bandpass', f: 1500, q: 3 }, level: 0.01 });
        let rate = 1;
        dripRepeater(v, () => rnd(0.7, 2.2) / rate);
        return { rate: (x) => { rate = clamp(num(x, 1), 0.1, 4); } };
      },
    },
    breathLoop: {
      bus: 'ambience',
      build(v, t) {
        const br = steady(v, { t0: t, type: 'pink', f1: { type: 'bandpass', f: 700, q: 1 }, level: 0.16 });
        lfo(v, 0.22, 0.025, br.gain.gain, t);
        steady(v, { t0: t, type: 'brown', f1: { type: 'lowpass', f: 200, q: 0.7 }, level: 0.2 });
        let rate = 1;
        addRepeater(v, 0.3, () => rnd(0.35, 1.4) / rate, (when) => {
          const c = newVoice('sub', 'bubble', { parent: v, vol: 1 });
          bubbleAt(c, when, 1, 0.08);
        });
        return { rate: (x) => { rate = clamp(num(x, 1), 0.1, 4); } };
      },
    },
    // Faint magical hum near the pearl (positional).
    hum: {
      bus: 'sfx',
      build(v, t) {
        const bus = mkGain(v, 1); bus.connect(v.mix);
        const parts = [];
        for (const o of [['sine', 220, 0.025], ['sine', 220.15, 0.007], ['triangle', 330.3, 0.014], ['sine', 1760, 0.003]]) {
          const d = osc(v, { t0: t, wave: o[0], f: o[1], level: o[2], dest: bus });
          parts.push({ src: d.src, gain: d.gain, f: o[1], level: o[2] });
        }
        lfo(v, 0.4, 0.08, bus.gain, t);
        return {
          pitch: (x) => { const m = clamp(num(x, 1), 0.25, 4); for (const p of parts) p.src.frequency.setTargetAtTime(p.f * m, now(), 0.05); },
          bright: (x) => { const m = clamp(num(x, 1), 0, 4); setParamSmooth(parts[3].gain.gain, 0.003 * m, now(), 0.05); },
        };
      },
    },
  };

  // Ambience bed per environment (all on the ambience bus, cross-faded by setEnvironment).
  const BEDS = {
    outside(v, t) {
      const s = steady(v, { t0: t, type: 'pink', f1: { type: 'lowpass', f: 900, q: 0.7 }, level: 0.1 });
      lfo(v, 0.08, 330, s.filters[0].frequency, t); lfo(v, 0.08, 0.017, s.gain.gain, t);
      const w = steady(v, { t0: t, type: 'white', f1: { type: 'bandpass', f: 600, q: 0.9 }, level: 0.025 });
      lfo(v, 0.07, 260, w.filters[0].frequency, t); lfo(v, 0.19, 110, w.filters[0].frequency, t); lfo(v, 0.11, 0.004, w.gain.gain, t);
    },
    chapel(v, t) {
      steady(v, { t0: t, type: 'brown', f1: { type: 'lowpass', f: 120, q: 0.7 }, level: 0.1 });
      const sea = steady(v, { t0: t, type: 'pink', f1: { type: 'lowpass', f: 220, q: 0.7 }, level: 0.1 });
      lfo(v, 0.09, 0.02, sea.gain.gain, t); lfo(v, 0.21, 0.01, sea.gain.gain, t);
      const moan = steady(v, { t0: t, type: 'brown', f1: { type: 'bandpass', f: 320, q: 5 }, level: 0.045 });
      lfo(v, 0.09, 70, moan.filters[0].frequency, t); lfo(v, 0.05, 0.015, moan.gain.gain, t);
      dripRepeater(v, () => rnd(1.2, 4));
    },
    siphon(v, t) {
      const r = steady(v, { t0: t, type: 'pink', f1: { type: 'bandpass', f: 450, q: 0.9 }, f2: { type: 'lowpass', f: 2000, q: 0.7 }, level: 0.12 });
      lfo(v, 0.13, 120, r.filters[0].frequency, t); lfo(v, 0.3, 0.018, r.gain.gain, t);
      steady(v, { t0: t, type: 'brown', f1: { type: 'lowpass', f: 100, q: 0.8 }, level: 0.1 });
    },
  };
  function startBed(name, t, fade) {
    const v = newVoice('bed', 'bed:' + name, { bus: 'ambience', vol: 1 });
    v.childBus = mkGain(v, bedMuted ? 0 : 1); v.childBus.connect(N.bus.ambience.node);   // its scheduled drips
    fadeIn(v.out.gain, bedMuted ? 0 : 1, t, Math.max(0.01, fade));
    BEDS[name](v, t);
    beds[name] = v;
  }
  function stopBed(name, t, fade) {
    const v = beds[name];
    beds[name] = null;
    if (v) fadeOutVoice(v, t, fade);
  }

  function startFlood(t) {
    const v = newVoice('layer', 'flood', { bus: 'sfx', vol: 1 });
    fadeIn(v.out.gain, 1, t, 1);
    v.roar = roar(v, t);
    // Heartbeat-like pulse, 48 → 92 BPM with level, scheduled against audio time.
    addRepeater(v, 0.6, () => 60 / (48 + 44 * floodLv), (when) => {
      const c = newVoice('sub', 'heartbeat', { owner: v, bus: 'sfx', vol: 0.3 + 0.45 * floodLv });
      heartbeatAt(c, when, 1);
    });
    return v;
  }
  function startShimmer(t) {
    const v = newVoice('layer', 'shimmer', { bus: 'sfx', vol: 0 });
    steady(v, { t0: t, type: 'white', f1: { type: 'highpass', f: 6000, q: 0.7 }, level: 0.5 });
    const bus = mkGain(v, 1); bus.connect(v.mix);
    for (const f of [2637, 2641.5, 3520]) osc(v, { t0: t, wave: 'sine', f, level: 0.3, dest: bus });
    return v;
  }

  // ── music ──────────────────────────────────────────────────────────────────
  function droneLayer(v, t, oscs, lpF, lpDepth, level) {
    const lp = mkFilter(v, 'lowpass', lpF, 0.9), g = mkGain(v, level);
    lp.connect(g); g.connect(v.mix);
    for (const o of oscs) {
      const s = ctx.createOscillator(); s.type = o[0]; s.frequency.value = o[1];
      addSource(v, s, t, null, (src) => src.start(t)); s.connect(lp);
    }
    if (lpDepth) lfo(v, 0.05, lpDepth, lp.frequency, t);
    return g;
  }
  // Sparse bell tones at random intervals, routed mostly to reverb.
  function musicBells(v, first, gap, notes, peak, tau) {
    addRepeater(v, first, gap, (when) => {
      const c = newVoice('sub', 'bell', { owner: v, bus: 'music', wet: 2.5, vol: 1 });
      bellTone(c, when, pick(notes), peak, tau);
    });
  }
  const THEMES = {
    title(v, t) {
      droneLayer(v, t, [['sine', 73.416], ['triangle', 73.416 * 1.004], ['sine', 110], ['triangle', 110 * 0.997]], 320, 120, 0.03);
      musicBells(v, rnd(2, 5), () => rnd(6, 12), [293.665, 349.228, 391.995, 440, 523.251, 587.33], 0.09, 0.7);
    },
    explore(v, t) {
      droneLayer(v, t, [['sine', 73.416], ['triangle', 73.416 * 0.996], ['sine', 110], ['sine', 174.614 * 1.003]], 240, 60, 0.03);
      musicBells(v, rnd(3, 6), () => rnd(8, 14), [293.665, 349.228, 440, 523.251, 174.614], 0.07, 0.9);
    },
    flood(v, t) {
      droneLayer(v, t, [['sine', 73.416], ['triangle', 73.416 * 1.005], ['sine', 110], ['sine', 110 * 0.996]], 280, 100, 0.03);
      // Pulsing low element: 55 Hz triangle through a low-pass swept by a sawtooth LFO.
      const pl = ctx.createOscillator(); pl.type = 'triangle'; pl.frequency.value = 55;
      addSource(v, pl, t, null, (src) => src.start(t));
      const lp = mkFilter(v, 'lowpass', 250, 5), pg = mkGain(v, 0.03);
      pl.connect(lp); lp.connect(pg); pg.connect(v.mix);
      lfo(v, 1.1, 200, lp.frequency, t, 'sawtooth');
      lfo(v, 1.1, 0.022, pg.gain, t, 'sine');
      // Rising cluster: detuned sines that swell and climb a semitone over 40 s.
      const cg = mkGain(v, 0); cg.gain.setValueAtTime(0, t); cg.gain.linearRampToValueAtTime(0.012, t + 40); cg.connect(v.mix);
      for (const f of [587.33, 698.456 * 1.003, 880 * 0.997]) {
        const s = ctx.createOscillator(); s.type = 'sine';
        s.frequency.setValueAtTime(f, t); s.frequency.exponentialRampToValueAtTime(f * 1.0595, t + 40);
        addSource(v, s, t, null, (src) => src.start(t)); s.connect(cg);
      }
    },
  };
  // One-shot cadences. A: hollow, calm, slightly unresolved. B: bright, resolved. C: warm and simple.
  const CADENCES = {
    endingA(v, t) {
      tone(v, { t0: t, wave: 'sine', f: 73.416, peak: 0.1, attack: 1, tau: 1.3, soft: true });
      tone(v, { t0: t, wave: 'sine', f: 110, peak: 0.06, attack: 1, tau: 1.3, soft: true });
      chord(v, t + 0.3, [293.665, 440, 587.33], 0.055, 0.6, 1.0, 'triangle');
      chord(v, t + 0.3, [293.665, 440, 587.33], 0.04, 0.6, 1.0, 'sine');
      bellTone(v, t + 2.6, 391.995, 0.1, 0.9);
      bellTone(v, t + 2.6, 587.33, 0.07, 0.8);
      bellTone(v, t + 4.2, 391.995, 0.09, 0.6);
      bellTone(v, t + 4.2, 587.33, 0.06, 0.55);
    },
    endingB(v, t) {
      const arp = [293.665, 369.994, 440, 587.33, 739.989, 880];
      for (let i = 0; i < arp.length; i++) bellTone(v, t + i * 0.22, arp[i], 0.11 - i * 0.01, 0.8);
      chord(v, t + 1.4, [293.665, 369.994, 440, 587.33], 0.05, 0.5, 1.0, 'triangle');
      chord(v, t + 1.4, [293.665, 369.994, 440, 587.33], 0.04, 0.5, 1.0, 'sine');
      tone(v, { t0: t, wave: 'sine', f: 73.416, peak: 0.09, attack: 0.8, tau: 1.2, soft: true });
      tone(v, { t0: t, wave: 'sine', f: 110, peak: 0.05, attack: 0.8, tau: 1.2, soft: true });
      bellTone(v, t + 3.6, 587.33, 0.1, 0.7); bellTone(v, t + 3.6, 739.989, 0.07, 0.6);
    },
    endingC(v, t) {
      const phrase = [293.665, 220, 349.228, 293.665];
      for (let i = 0; i < phrase.length; i++) {
        tone(v, { t0: t + i * 0.9, wave: 'triangle', f: phrase[i], peak: 0.09, attack: 0.05, tau: 0.7, soft: true });
        tone(v, { t0: t + i * 0.9, wave: 'sine', f: phrase[i], peak: 0.07, attack: 0.05, tau: 0.7, soft: true });
      }
      tone(v, { t0: t, wave: 'sine', f: 146.832, peak: 0.07, attack: 1, tau: 1.1, soft: true });
      tone(v, { t0: t, wave: 'sine', f: 110, peak: 0.05, attack: 1, tau: 1.1, soft: true });
      bellTone(v, t + 3.8, 293.665, 0.09, 0.6); bellTone(v, t + 3.8, 220, 0.06, 0.55);
    },
  };
  function playCadence(name, t) {
    const v = newVoice('layer', 'cadence:' + name, { bus: 'music', wet: 1.3 });
    CADENCES[name](v, t);
  }

  // ── public API ─────────────────────────────────────────────────────────────
  async function start() {
    try {
      if (!ctx) {
        if (!AC) return;
        ctx = new AC({ latencyHint: 'interactive' });
      }
      if (!graph) build();
      if (!offline && ctx.state !== 'running') await resumeCtx();   // a context created without a gesture starts suspended
      if (!paused) applyMaster(0.05);
    } catch (e) {
      // Web Audio unavailable or blocked: the game continues silently.
    }
  }
  // resume() the context; resolves when it has settled — or after 1.5 s if the browser keeps it
  // suspended — so callers never hang. `back` runs once the context is (or may be) running.
  function resumeCtx(back) {
    return new Promise((resolve) => {
      let done = false;
      const fin = () => { if (!done) { done = true; resolve(); if (back) back(); } };
      try {
        const p = ctx.resume();
        if (p && typeof p.then === 'function') p.then(fin, fin); else fin();
      } catch (e) { fin(); }
      setTimeout(fin, 1500);
    });
  }
  function pause() {
    if (!graph || paused) return;
    paused = true;
    rampTo(N.master.gain, 0, now(), 0.1);
    clearTimeout(pauseTimer);
    if (!offline) {
      pauseTimer = setTimeout(() => {
        try { const p = ctx.suspend(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* ignore */ }
      }, 130);
    }
  }
  function resume() {
    if (!graph || !paused) return Promise.resolve();
    paused = false;
    clearTimeout(pauseTimer);
    if (offline) { applyMaster(0.2); return Promise.resolve(); }
    // resolves once the context is actually running again, so callers can create loops after it
    return resumeCtx(() => applyMaster(0.2));
  }
  function setMaster(x) {
    masterV = clamp(num(x, 1), 0, 1);
    if (graph && !paused) applyMaster(0.05);
  }
  function setMuted(on) {
    muted = !!on;
    if (graph && !paused) applyMaster(0.03);
  }
  function setBus(name, x) {
    if (!graph || !N.bus[name]) return;
    busV[name] = clamp(num(x, 1), 0, 1);
    rampTo(N.bus[name].node.gain, busV[name], now(), 0.05);
  }
  // World units are metres in three.js axes (Y up). forward = view direction, up = up vector.
  function setListener(pos, fwd, up) {
    if (!pos) return;
    listenerPos = { x: num(pos.x, 0), y: num(pos.y, 0), z: num(pos.z, 0) };
    if (!graph) return;
    const l = ctx.listener;
    try {
      if (l.positionX) {
        l.positionX.value = listenerPos.x; l.positionY.value = listenerPos.y; l.positionZ.value = listenerPos.z;
        if (fwd) { l.forwardX.value = num(fwd.x, 0); l.forwardY.value = num(fwd.y, 0); l.forwardZ.value = num(fwd.z, -1); }
        if (up) { l.upX.value = num(up.x, 0); l.upY.value = num(up.y, 1); l.upZ.value = num(up.z, 0); }
      } else {
        l.setPosition(listenerPos.x, listenerPos.y, listenerPos.z);
        l.setOrientation(num(fwd && fwd.x, 0), num(fwd && fwd.y, 0), num(fwd && fwd.z, -1),
          num(up && up.x, 0), num(up && up.y, 1), num(up && up.z, 0));
      }
    } catch (e) { /* ignore */ }
  }
  function setEnvironment(name) {
    if (!graph || !BEDS[name] || name === env) return;
    const prev = env, t = now();
    env = name;
    stopBed(prev, t, 1.5);
    startBed(name, t, 1.5);
    crossfadeReverb(name, t, 1.5);
  }
  // Equal-power crossfade between the two convolvers; the idle one receives the new impulse response.
  function crossfadeReverb(name, t, fade) {
    const inc = 1 - revIdx, out = revIdx;
    N.conv[inc].buffer = irs[name];
    const og = N.convG[out].gain, ig = N.convG[inc].gain, o0 = RETURN[revEnv], i1 = RETURN[name], steps = 8;
    hold(og, t); hold(ig, t);
    for (let i = 1; i <= steps; i++) {
      const th = (i / steps) * Math.PI / 2, at = t + (fade * i) / steps;
      lin(og, o0 * Math.cos(th), at);
      lin(ig, i1 * Math.sin(th), at);
    }
    revIdx = inc; revEnv = name;
  }
  function setUnderwater(on) {
    if (!graph) return;
    on = !!on;
    if (on === uw) return;
    uw = on;
    const t = now(), dur = on ? 0.15 : 0.3;
    rampTo(N.lp.frequency, on ? 420 : 20000, t, dur);
    rampTo(N.bus.ambience.duck.gain, on ? 0.45 : 1, t, dur);
    if (on) { if (uwLoop) uwLoop.stop(0.1); uwLoop = startLoop('breathLoop', { vol: 0.6 }); }
    else if (uwLoop) { uwLoop.stop(0.4); uwLoop = null; }
  }
  function setFlood(level) {
    if (!graph) return;
    const l = clamp(num(level, 0), 0, 1), t = now();
    floodLv = l;
    if (l > 0) {
      if (!floodVoice) floodVoice = startFlood(t);
      floodVoice.roar.apply(l, t);
    } else if (floodVoice) { fadeOutVoice(floodVoice, t, 2); floodVoice = null; }
  }
  function setTension(t01) {
    if (!graph) return;
    const l = clamp(num(t01, 0), 0, 1), t = now();
    tensionLv = l;
    rampTo(N.bus.music.duck.gain, 1 - 0.6 * l, t, 0.5);
    if (l > 0) {
      if (!shimmer) shimmer = startShimmer(t);
      rampTo(shimmer.out.gain, l * 0.06, t, 0.6);
    } else if (shimmer) { fadeOutVoice(shimmer, t, 0.6); shimmer = null; }
  }
  function setMusic(theme) {
    if (!graph) return;
    if (!(theme in THEMES) && !(theme in CADENCES)) theme = 'none';
    if (theme === musicTheme) return;
    musicTheme = theme;
    const t = now();
    if (musicVoice) { fadeOutVoice(musicVoice, t, 1.5); musicVoice = null; }
    if (theme === 'none') return;
    if (theme in CADENCES) { playCadence(theme, t + 0.05); return; }
    musicVoice = newVoice('layer', 'music:' + theme, { bus: 'music', vol: 1 });
    fadeIn(musicVoice.out.gain, 1, t, 1.2);
    THEMES[theme](musicVoice, t);
  }
  // Stops loops, one-shots, music and all adaptive layers (the ambience bed resumes). Used on restart.
  function stopAll(fade) {
    if (!graph) return;
    const f = Math.max(0.02, num(fade, 0.5)), t = now();
    for (const v of Array.from(voices)) if (v.kind !== 'bed') fadeOutVoice(v, t, f);
    for (const name of Object.keys(BEDS)) stopBed(name, t, f);
    uw = false; uwLoop = null;
    rampTo(N.lp.frequency, 20000, t, Math.min(0.3, f));
    rampTo(N.bus.ambience.duck.gain, 1, t, f);
    rampTo(N.bus.music.duck.gain, 1, t, f);
    floodVoice = null; floodLv = 0; tensionLv = 0; shimmer = null;
    musicVoice = null; musicTheme = 'none';
    startBed(env, t + f + 0.03, 0.6);
  }
  function event(name, o) {
    const fn = EVENTS[name], opt = o || {};
    if (!graph || !fn || !running()) return false;
    const vol = clamp(num(opt.vol, 1), 0, 4);
    if (vol <= 0) return true;
    const pitch = num(opt.pitch, 1) > 0 ? num(opt.pitch, 1) : 1, pri = PRIORITY[name] || 1;
    if (shots.size >= MAX_SHOTS && !makeRoom(pri, vol)) return false;
    const v = newVoice('shot', name, { pos: opt.pos, pan: opt.pan, vol, wet: WET[name] || 1, bus: 'sfx', priority: pri });
    try { fn(v, now(), pitch); } catch (e) { stats.errors++; fadeOutVoice(v, now(), 0.01); return false; }
    return true;
  }
  function startLoop(name, opt) {
    const def = LOOPS[name], vol = clamp(num(opt.vol, 1), 0, 4), t = now();
    const v = newVoice('loop', name, { pos: opt.pos, vol, bus: def.bus, wet: 1 });
    fadeIn(v.out.gain, vol, t, 0.12);
    v.params = def.build(v, t) || {};
    return {
      setPos(pos) { if (!v.dead && !v.stopped && v.panner && pos) setPannerPos(v.panner, pos); },
      setVol(x, seconds) { if (!v.dead && !v.stopped) setParamSmooth(v.out.gain, clamp(num(x, 1), 0, 4), now(), num(seconds, 0.05) / 3); },
      setParam(key, x) { if (!v.dead && !v.stopped && typeof v.params[key] === 'function') v.params[key](x); },
      stop(fade) { fadeOutVoice(v, now(), num(fade, 0.3)); },
    };
  }
  const dummyHandle = () => ({ setPos() {}, setVol() {}, setParam() {}, stop() {} });
  function loop(name, o) {
    if (!graph || !LOOPS[name] || !running()) return dummyHandle();
    return startLoop(name, o || {});
  }

  const debug = {
    // Voices that can still sound (one-shots, loops, layers; stopped and ambience-bed voices excluded).
    activeVoices: () => { let n = 0; for (const v of voices) if (v.kind !== 'bed' && !v.bedChild && !v.stopped && !v.dead) n++; return n; },
    liveVoices: () => { let n = 0; for (const v of voices) if (v.kind !== 'bed' && !v.bedChild) n++; return n; },
    // Not-yet-disposed voices grouped by kind and name (for debugging cleanup).
    voiceReport: () => { const m = {}; for (const v of voices) { if (v.dead) continue; const k = v.kind + ':' + v.name + (v.bedChild ? ':bedChild' : '') + (v.stopped ? ':stopped' : ''); m[k] = (m[k] || 0) + 1; } return m; },
    // Source nodes not yet given a stop time (running loops and layers; the ambience bed excluded).
    pendingStops: () => { let n = 0; for (const v of voices) if (v.kind !== 'bed' && !v.bedChild) for (const s of v.sources) if (!s.__ebStop) n++; return n; },
    // Source nodes owned by running ambience beds (the only ones that legitimately never stop).
    bedSources: () => { let n = 0; for (const v of voices) if (v.kind === 'bed' || v.bedChild) n += v.sources.length; return n; },
    sourcesCreated: () => stats.created,
    sourcesStopped: () => stats.stopped,
    sourcesEnded: () => stats.ended,
    sourcesStopErrors: () => stats.stopErrors,       // stop() rejected by the browser; must stay 0
    errors: () => stats.errors,                       // exceptions inside recipes; must stay 0
    createdVoices: (name) => (name ? made.get(name) || 0 : stats.created),
    masterGain: () => (graph ? N.master.gain.value : 0),   // live contexts: as computed by the audio thread
    impulseResponse: (name) => (irs && irs[name]) || null,
    // Test hook: silence the ambience bed so sounds on the ambience bus can be measured alone.
    muteBed: (on) => {
      bedMuted = !!on;
      if (!graph) return;
      for (const name of Object.keys(beds)) if (beds[name]) {
        rampTo(beds[name].out.gain, on ? 0 : 1, now(), 0.02);
        rampTo(beds[name].childBus.gain, on ? 0 : 1, now(), 0.02);
      }
    },
  };

  return {
    get ctx() { return ctx; },
    get ready() { return graph; },
    start, pause, resume, setMaster, setMuted, setBus, setListener, setEnvironment, setUnderwater,
    event, loop, setFlood, setTension, setMusic, stopAll, debug,
  };
}
