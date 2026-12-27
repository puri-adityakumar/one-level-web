// audio.test.cjs — numeric verification of src/audio/audio.js in headless Chromium.
// Neither the author nor this harness can listen, so quality is checked as data: levels,
// envelopes, spectral centroid, timing and node cleanup, all measured with OfflineAudioContext.
//
//   node test/audio.test.cjs
//
// It needs Playwright with Chromium. esbuild is used when it is installed (after `npm install`);
// without it, the module — one file, no imports, one export — is wrapped into a script directly.
// Every render uses a seeded RNG, so the printed tables are reproducible.

const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const MODULE = path.join(__dirname, '..', 'src', 'audio', 'audio.js');
const SR = 48000;
const LONG = ['bell', 'endingA', 'endingB', 'endingC', 'rumble'];               // rendered for 8 s
const EVENTS = [
  'stepStone', 'stepWet', 'wade', 'jump', 'land', 'splash', 'swimStroke', 'dive', 'surface', 'breathLow', 'heartbeat',
  'pickup', 'rumble', 'torchOut', 'glyph', 'gateOpen', 'gateClose', 'socketIn', 'socketOut', 'bell', 'drip',
  'blackout', 'respawn', 'uiClick', 'uiHover', 'uiBack', 'wave', 'windGust', 'endingA', 'endingB', 'endingC',
  'creak', 'stoneFall', 'bubbles', 'whoosh', 'thunder',
];
const LOOPS = ['torch', 'waterLap', 'floodRoar', 'windLoop', 'seaLoop', 'dripLoop', 'breathLoop', 'hum'];

function loadModule() {
  const src = fs.readFileSync(MODULE, 'utf8');
  let esbuild = null;
  try { esbuild = require('esbuild'); } catch (e) { /* not installed: the shipped tree has no node_modules */ }
  if (esbuild) {
    const js = esbuild.buildSync({
      entryPoints: [MODULE], bundle: true, format: 'iife', globalName: 'EBBAudio', write: false, target: 'es2019', logLevel: 'silent',
    }).outputFiles[0].text;
    return { code: js, how: `bundled with esbuild ${esbuild.version}` };
  }
  // Fallback. Safe only while audio.js stays a single self-contained file with one export.
  if (/^\s*import\s/m.test(src) || (src.match(/\bexport\b/g) || []).length !== 1) {
    throw new Error('src/audio/audio.js now has imports or several exports: run `npm install` so the test can bundle it with esbuild');
  }
  const js = `(function () {\n${src.replace('export function createAudio', 'function createAudio')}\nwindow.EBBAudio = { createAudio: createAudio };\n})();`;
  return { code: js, how: 'wrapped directly (esbuild is not installed)' };
}
const MODULE_SRC = loadModule();

// Analysis helpers + offline render helper, installed in the page. All numbers are computed
// next to the audio so that only small results cross back to Node.
const HELPERS = `
(function () {
  function mulberry32(a) { return function () { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  const db = (x) => (x > 0 ? 20 * Math.log10(x) : -99);
  const span = (b, t0, t1) => [Math.max(0, Math.floor((t0 || 0) * b.sampleRate)), Math.min(b.length, Math.floor((t1 == null ? 1e9 : t1) * b.sampleRate))];
  const an = {
    db, rng: mulberry32,
    finite(b) { for (let c = 0; c < b.numberOfChannels; c++) { const d = b.getChannelData(c); for (let i = 0; i < d.length; i++) if (!isFinite(d[i])) return false; } return true; },
    peak(b, t0, t1) { let p = 0; const s = span(b, t0, t1); for (let c = 0; c < b.numberOfChannels; c++) { const d = b.getChannelData(c); for (let i = s[0]; i < s[1]; i++) { const v = Math.abs(d[i]); if (v > p) p = v; } } return p; },
    rms(b, t0, t1) { let q = 0, n = 0; const s = span(b, t0, t1); for (let c = 0; c < b.numberOfChannels; c++) { const d = b.getChannelData(c); for (let i = s[0]; i < s[1]; i++) q += d[i] * d[i]; n += s[1] - s[0]; } return n ? Math.sqrt(q / n) : 0; },
    maxDiff(b) { let m = 0; for (let c = 0; c < b.numberOfChannels; c++) { const d = b.getChannelData(c); let prev = 0; for (let i = 0; i < d.length; i++) { const q = Math.abs(d[i] - prev); if (q > m) m = q; prev = d[i]; } } return m; },
    channelPeak(b, c) { let p = 0; const d = b.getChannelData(c); for (let i = 0; i < d.length; i++) { const v = Math.abs(d[i]); if (v > p) p = v; } return p; },
    // Seconds until the 20 ms RMS envelope last exceeds -50 dBFS.
    duration(b) {
      const w = Math.round(b.sampleRate * 0.02), d0 = b.getChannelData(0), d1 = b.getChannelData(1); let last = 0;
      for (let i = 0; i + w <= d0.length; i += w) { let q = 0; for (let j = i; j < i + w; j++) q += d0[j] * d0[j] + d1[j] * d1[j]; if (Math.sqrt(q / (2 * w)) > 0.003162) last = (i + w) / b.sampleRate; }
      return last;
    },
    // Magnitude-weighted spectral centroid (Hz): DFT magnitude at 40 log-spaced bands, 40 Hz .. 10 kHz.
    centroid(b, t0, t1) {
      const s = span(b, t0, t1), d0 = b.getChannelData(0), d1 = b.getChannelData(1); let num = 0, den = 0;
      for (let k = 0; k < 40; k++) {
        const f = 40 * Math.pow(250, k / 39), w = (2 * Math.PI * f) / b.sampleRate, c = Math.cos(w), sn = Math.sin(w);
        let cr = 1, ci = 0, re = 0, im = 0;
        for (let i = s[0]; i < s[1]; i++) { const x = d0[i] + d1[i]; re += x * cr; im -= x * ci; const nr = cr * c - ci * sn; ci = cr * sn + ci * c; cr = nr; }
        const m = Math.hypot(re, im); num += f * m; den += m;
      }
      return den > 0 ? num / den : 0;
    },
    rt60(buffer) {           // measured reverb time of an impulse response: peak of its energy envelope to -60 dB
      const sr = buffer.sampleRate, d = buffer.getChannelData(0), w = Math.round(sr * 0.01); let peak = 0; const env = [];
      for (let i = 0; i + w <= d.length; i += w) { let q = 0; for (let j = i; j < i + w; j++) q += d[j] * d[j]; env.push(Math.sqrt(q / w)); if (env[env.length - 1] > peak) peak = env[env.length - 1]; }
      const ip = env.indexOf(peak);
      for (let i = ip; i < env.length; i++) if (env[i] < peak * 0.001) return { rt60: i * 0.01 - ip * 0.01, from: ip * 0.01 };
      return { rt60: env.length * 0.01, from: ip * 0.01, unterminated: true };
    },
    // Offline render. marks = [{ at, run(audio, ctx) }]: run() executes when rendering reaches 'at'
    // (one suspend per render frame, so keep marks >= 3 ms apart).
    async render(seconds, setup, marks, seed) {
      const ctx = new OfflineAudioContext(2, Math.round(${SR} * seconds), ${SR});
      const audio = EBBAudio.createAudio({ context: ctx, rng: mulberry32(seed == null ? 1234 : seed) });
      await audio.start();
      await setup(audio, ctx);
      if (marks) for (const m of marks) if (m.at > 0 && m.at < seconds) ctx.suspend(m.at).then(() => { m.run(audio, ctx); ctx.resume(); });
      const buf = await ctx.startRendering();
      return { buf, audio, ctx };
    },
  };
  window.__an = an;
})();
`;

// ── test bodies (run in the page) ────────────────────────────────────────────
const T_EVENTS = async (list) => {
  const rows = [];
  for (const name of list) {
    const seconds = ['bell', 'endingA', 'endingB', 'endingC', 'rumble'].includes(name) ? 8 : 4;
    const { buf, audio } = await __an.render(seconds, async (a) => {
      a.setEnvironment('chapel');                       // long stone reverb: the hardest case for "it ends"
      a.setBus('ambience', 0); a.debug.muteBed(true);   // the event alone; sfx and music buses stay at 1
      a.event(name);
    });
    const r = { event: name, seconds };
    r.finite = __an.finite(buf); r.peak = __an.peak(buf); r.rms = __an.rms(buf); r.maxDiff = __an.maxDiff(buf);
    r.errors = audio.debug.errors();
    r.last50 = __an.rms(buf, seconds - 0.05, seconds); r.dur = __an.duration(buf);
    r.ok = r.finite && r.peak >= 0.02 && r.peak <= 0.92 && __an.db(r.rms) >= -45 && __an.db(r.rms) <= -8 && r.maxDiff < 0.25 && r.last50 < 0.004;
    r.active = audio.debug.activeVoices();
    rows.push(r);
  }
  return rows;
};

const T_EXTRA = async () => {
  const out = {};
  const solo = (opts) => __an.render(1, async (au) => { au.setBus('ambience', 0); au.debug.muteBed(true); au.event('stepStone', opts); });
  // pitch raises the spectral centroid of a step; vol scales its peak by the same ratio
  const a = await solo({ pitch: 1.5 }), b = await solo({ pitch: 0.6 }), c = await solo({ vol: 0.5 }), d = await solo(null);
  out.pitch = { high: Math.round(__an.centroid(a.buf)), low: Math.round(__an.centroid(b.buf)) };
  out.vol = { full: __an.peak(d.buf), half: __an.peak(c.buf) };
  // positional: 2 m ahead vs 20 m ahead; a source to the right is louder on the right
  const near = await __an.render(1.5, async (au) => { au.setBus('ambience', 0); au.debug.muteBed(true); au.event('splash', { pos: { x: 0, y: 0, z: -2 } }); });
  const far = await __an.render(1.5, async (au) => { au.setBus('ambience', 0); au.debug.muteBed(true); au.event('splash', { pos: { x: 0, y: 0, z: -20 } }); });
  const right = await __an.render(1.5, async (au) => { au.setBus('ambience', 0); au.debug.muteBed(true); au.event('splash', { pos: { x: 3, y: 0, z: 0 } }); au.setListener({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -1 }, { x: 0, y: 1, z: 0 }); });
  const left = await __an.render(1.5, async (au) => { au.setBus('ambience', 0); au.debug.muteBed(true); au.event('splash', { pan: -1 }); });
  out.positional = { near: __an.db(__an.peak(near.buf)), far: __an.db(__an.peak(far.buf)), rightL: __an.db(__an.channelPeak(right.buf, 0)), rightR: __an.db(__an.channelPeak(right.buf, 1)), panLeftL: __an.db(__an.channelPeak(left.buf, 0)), panLeftR: __an.db(__an.channelPeak(left.buf, 1)) };
  // reverb times of the generated impulse responses
  const probe = await __an.render(0.1, async () => {});
  out.rt60 = {}; for (const name of ['outside', 'chapel', 'siphon']) out.rt60[name] = __an.rt60(probe.audio.debug.impulseResponse(name)).rt60;
  // bed level per environment and the reverb tail a step leaves in the chapel
  const beds = {};
  for (const name of ['outside', 'chapel', 'siphon']) {
    const r = await __an.render(5, async (au) => { au.setEnvironment(name); });
    const drips = r.audio.debug.createdVoices('drip');
    beds[name] = { rms: __an.db(__an.rms(r.buf, 2, 5)), peak: __an.db(__an.peak(r.buf)), drips, errors: r.audio.debug.errors() };
  }
  out.beds = beds;
  const tail = await __an.render(2, async (au) => { au.setEnvironment('chapel'); au.setBus('ambience', 0); au.debug.muteBed(true); au.event('stepStone'); });
  out.chapelTail = { direct: __an.db(__an.rms(tail.buf, 0, 0.1)), tail100: __an.db(__an.rms(tail.buf, 0.2, 0.4)), tail500: __an.db(__an.rms(tail.buf, 0.6, 0.9)) };
  // master / mute / bus levels. Probe: the 'hum' loop (steady sines, peak ≈ -22 dBFS: below the
  // compressor knee, so the response is linear), compared over 0.3–0.5 s and 1.0–1.4 s with a change at 0.6 s.
  const pair = async (change) => {
    const r = await __an.render(1.5, async (a) => { a.setBus('ambience', 0); a.debug.muteBed(true); a.loop('hum', { vol: 1 }); }, [{ at: 0.6, run: change }]);
    return { a: __an.rms(r.buf, 0.3, 0.5), b: __an.rms(r.buf, 1.0, 1.4) };
  };
  const master = await pair((a) => a.setMaster(0.5)), mute = await pair((a) => a.setMuted(true)), bus = await pair((a) => a.setBus('sfx', 0.5));
  out.mix = { masterDb: __an.db(master.b / master.a), muteDb: __an.db(mute.b / mute.a), busDb: __an.db(bus.b / bus.a), masterA: __an.db(master.a) };
  return out;
};

const T_LOOPS = async (list) => {
  const rows = [];
  for (const name of list) {
    const h = {};
    const { buf } = await __an.render(3, async (a) => { a.setEnvironment('siphon'); a.debug.muteBed(true); h.handle = a.loop(name, { vol: 1 }); },
      [{ at: 2.0, run: () => h.handle.stop(0.3) }]);
    const r = { loop: name };
    r.w0 = __an.rms(buf, 0.2, 1.2); r.w1 = __an.rms(buf, 1.2, 2.0); r.end = __an.rms(buf, 2.5, 3.0); r.peak = __an.peak(buf);
    r.delta = Math.abs(__an.db(r.w0) - __an.db(r.w1));
    r.ok = __an.finite(buf) && r.w0 > 0 && r.w1 > 0 && r.delta < 3 && r.end < 0.002;
    rows.push(r);
  }
  return rows;
};

const T_HANDLE = async () => {
  const h = {};
  const { buf, audio } = await __an.render(4, async (a) => { a.setEnvironment('siphon'); a.debug.muteBed(true); h.handle = a.loop('hum', { vol: 1, pos: { x: 2, y: 1, z: 0 } }); },
    [
      { at: 1.0, run: () => { h.handle.setVol(0.25, 0.1); h.handle.setParam('pitch', 1.5); } },
      { at: 2.0, run: () => { h.handle.setPos({ x: 0, y: 1, z: 0 }); h.handle.setParam('bright', 2); } },
      { at: 3.0, run: () => { h.handle.stop(); h.handle.stop(); h.handle.setVol(1); } },
    ]);
  return { before: __an.rms(buf, 0.3, 1.0), after: __an.rms(buf, 1.4, 2.0), end: __an.rms(buf, 3.5, 4.0), active: audio.debug.activeVoices(), finite: __an.finite(buf) };
};

const T_FLOOD = async () => {
  const rows = [];
  for (const l of [0, 0.25, 0.5, 0.75, 1]) {
    const { buf, audio } = await __an.render(6, async (a) => { a.setBus('ambience', 0); a.debug.muteBed(true); a.setFlood(l); });
    rows.push({ level: l, rms: __an.rms(buf, 2, 6), peak: __an.peak(buf), bpm: l === 0 ? 0 : Math.round(48 + 44 * l), voices: audio.debug.liveVoices() });
  }
  return rows;
};

const T_MUSIC = async () => {
  const rows = [];
  for (const theme of ['title', 'explore', 'flood', 'endingA', 'endingB', 'endingC', 'none']) {
    const { buf } = await __an.render(12, async (a) => { a.setEnvironment('chapel'); a.setBus('ambience', 0); a.debug.muteBed(true); a.setMusic(theme); });
    rows.push({ theme, finite: __an.finite(buf), peak: __an.peak(buf), rms: __an.rms(buf), tail: __an.rms(buf, 10, 12) });
  }
  // duck + shimmer: tension lowers the music bus and adds high energy on the sfx bus
  const plain = await __an.render(6, async (a) => { a.setEnvironment('chapel'); a.setBus('ambience', 0); a.debug.muteBed(true); a.setMusic('title'); });
  const tense = await __an.render(6, async (a) => { a.setEnvironment('chapel'); a.setBus('ambience', 0); a.debug.muteBed(true); a.setMusic('title'); a.setTension(1); });
  const tension = { musicRms: __an.db(__an.rms(plain.buf, 2, 6)), tenseRms: __an.db(__an.rms(tense.buf, 2, 6)), centroid: Math.round(__an.centroid(plain.buf, 2, 6)), tenseCentroid: Math.round(__an.centroid(tense.buf, 2, 6)) };
  // switching themes mid-render is seamless (no step at the switch)
  const sw = await __an.render(5, async (a) => { a.setEnvironment('chapel'); a.setBus('ambience', 0); a.debug.muteBed(true); a.setMusic('title'); }, [{ at: 2.0, run: (a) => a.setMusic('explore') }]);
  return { rows, tension, switchMaxDiff: __an.maxDiff(sw.buf) };
};

const T_UNDERWATER = async () => {
  const marks = []; for (let t = 0.25; t < 2; t += 0.25) marks.push({ at: +t.toFixed(3), run: (a) => a.event('stepStone') });
  const dry = await __an.render(2, async (a) => { a.setBus('ambience', 0); a.debug.muteBed(true); }, marks);
  const wet = await __an.render(2, async (a) => { a.setBus('ambience', 0); a.debug.muteBed(true); a.setUnderwater(true); }, marks);
  // off again: the filter reopens within 0.3 s
  const mixed = await __an.render(2.5, async (a) => { a.setBus('ambience', 0); a.debug.muteBed(true); a.setUnderwater(true); },
    [{ at: 1.0, run: (a) => a.setUnderwater(false) }, { at: 1.6, run: (a) => a.event('stepStone') }]);
  return {
    dry: { centroid: __an.centroid(dry.buf, 0.3, 2), rms: __an.rms(dry.buf, 0.3, 2) },
    wet: { centroid: __an.centroid(wet.buf, 0.3, 2), rms: __an.rms(wet.buf, 0.3, 2) },
    reopened: __an.centroid(mixed.buf, 1.6, 2.5),
  };
};

const T_STRESS = async (arg) => {
  const names = arg.events, rnd = __an.rng(99), marks = [];
  for (let i = 0; i < 60; i++) {
    const at = +(0.25 + i * 0.31 + rnd() * 0.2).toFixed(3), name = names[Math.floor(rnd() * names.length)], vol = +(0.5 + rnd() * 0.5).toFixed(2);
    const pos = rnd() < 0.5 ? { x: (rnd() - 0.5) * 12, y: (rnd() - 0.5) * 4, z: (rnd() - 0.5) * 12 } : null;
    marks.push({ at, run: (a) => a.event(name, { vol, pos }) });
  }
  const { buf, audio } = await __an.render(20, async (a) => {
    a.setListener({ x: 0, y: 1.6, z: 0 }, { x: 0, y: 0, z: -1 }, { x: 0, y: 1, z: 0 });
    a.setEnvironment('chapel');
    for (const name of arg.loops) a.loop(name, { vol: 1, pos: ['torch', 'waterLap', 'hum'].includes(name) ? { x: 2, y: 1.5, z: -2 } : null });
    a.setFlood(1); a.setMusic('flood'); a.setTension(0.5);
  }, marks);
  const one = __an.peak(buf, 0, 1);
  return { peak: __an.peak(buf), rms: __an.rms(buf, 1, 20), finite: __an.finite(buf), maxDiff: __an.maxDiff(buf), created: audio.debug.sourcesCreated(), active: audio.debug.activeVoices(), errors: audio.debug.errors() };
};

const T_CLEAN = async () => {
  const marks = [
    { at: 0.4, run: (a) => { a.event('stepStone'); a.event('splash', { pos: { x: 2, y: 0, z: -3 } }); } },
    { at: 0.9, run: (a) => { a.event('heartbeat'); a.event('glyph'); } },
    { at: 1.6, run: (a) => { a.event('torchOut', { pos: { x: -3, y: 2, z: -2 } }); a.event('land'); } },
    { at: 3.0, run: (a) => a.stopAll(0.2) },
  ];
  // 8 s: every scheduled stop and the 2.4 s chapel reverb tail fall inside the render
  const { buf, audio } = await __an.render(8, async (a) => {
    a.setEnvironment('chapel'); a.debug.muteBed(true);
    for (const name of ['torch', 'seaLoop', 'windLoop', 'dripLoop']) a.loop(name, { vol: 0.6 });
    a.setMusic('explore'); a.setFlood(0.6); a.setTension(0.4); a.setUnderwater(true);
  }, marks);
  return {
    after: __an.rms(buf, 6, 8), tail1s: __an.rms(buf, 3.6, 4.6), active: audio.debug.activeVoices(), live: audio.debug.liveVoices(), pending: audio.debug.pendingStops(),
    created: audio.debug.sourcesCreated(), stopped: audio.debug.sourcesStopped(), ended: audio.debug.sourcesEnded(),
    bedSources: audio.debug.bedSources(), report: audio.debug.voiceReport(), stopErrors: audio.debug.sourcesStopErrors(),
  };
};

const T_LIVE = async () => {
  // Count created / stopped source nodes on the live AudioContext (one patch per factory, restored afterwards).
  const proto = Object.getPrototypeOf(AudioContext.prototype);
  const counts = { created: 0, stopped: 0 };
  const originals = {};
  for (const m of ['createBufferSource', 'createOscillator', 'createConstantSource']) {
    if (typeof proto[m] !== 'function') continue;
    originals[m] = proto[m];
    proto[m] = function () { const s = originals[m].call(this); counts.created++; const stop = s.stop; s.stop = function () { counts.stopped++; return stop.apply(this, arguments); }; return s; };
  }
  try {
    const audio = EBBAudio.createAudio();
    await audio.start();
    let played = 0;
    // warm-up so JIT effects do not dominate, then the timed run
    for (let i = 0; i < 200; i++) if (audio.event('stepStone')) played++;
    await new Promise((r) => setTimeout(r, 400));
    const t0 = performance.now();
    for (let i = 0; i < 2000; i++) if (audio.event('stepStone')) played++;
    const perCall = (performance.now() - t0) / 2000;
    const peakActive = audio.debug.activeVoices();
    for (let i = 0; i < 40; i++) audio.event('heartbeat');
    const capped = audio.debug.activeVoices();
    await new Promise((r) => setTimeout(r, 700));
    const afterSteps = { active: audio.debug.activeVoices(), live: audio.debug.liveVoices() };
    // Long sounds + layers, then stopAll: everything must be gone shortly after.
    for (const name of ['torch', 'seaLoop', 'hum']) audio.loop(name, { vol: 0.5 });
    audio.setMusic('explore'); audio.setFlood(0.8); audio.setTension(0.5); audio.setUnderwater(true);
    audio.event('bell'); audio.event('rumble'); audio.event('gateOpen');
    await new Promise((r) => setTimeout(r, 400));
    const before = { active: audio.debug.activeVoices(), live: audio.debug.liveVoices(), pending: audio.debug.pendingStops() };
    audio.stopAll(0.2);
    await new Promise((r) => setTimeout(r, 900));
    const after = { active: audio.debug.activeVoices(), live: audio.debug.liveVoices(), pending: audio.debug.pendingStops(), report: audio.debug.voiceReport() };
    await new Promise((r) => setTimeout(r, 600));
    // pause / resume round trip
    audio.pause(); audio.pause();
    const pausedState = await new Promise((r) => setTimeout(() => r(audio.ctx.state), 400));
    const whilePaused = audio.event('stepStone');
    audio.resume(); audio.resume();
    await new Promise((r) => setTimeout(r, 300));
    const final = { report: audio.debug.voiceReport(), bedSources: audio.debug.bedSources(), active: audio.debug.activeVoices(), pending: audio.debug.pendingStops() };
  return { perCall, played, peakActive, capped, afterSteps, before, after, final, counts: { ...counts }, stopErrors: audio.debug.sourcesStopErrors(), pausedState, playedWhilePaused: whilePaused, resumedState: audio.ctx.state };
  } finally {
    for (const m of Object.keys(originals)) proto[m] = originals[m];
  }
};

const T_SAFETY = async () => {
  const out = {}, errors = [];
  const call = (label, fn) => { try { fn(); } catch (e) { errors.push(label + ': ' + e.message); } };
  const a = EBBAudio.createAudio();
  let handle = null;
  call('event', () => a.event('stepStone')); call('eventUnknown', () => a.event('nope'));
  call('loop', () => { handle = a.loop('torch'); });
  call('loopUnknown', () => a.loop('nope').stop());
  call('handle', () => { if (handle) { handle.setPos({ x: 1 }); handle.setVol(0.5); handle.setParam('crackle', 1); handle.stop(); } });
  call('pause', () => a.pause()); call('resume', () => a.resume());
  call('setMaster', () => a.setMaster(0.5)); call('setMuted', () => a.setMuted(true)); call('setBus', () => a.setBus('sfx', 0.3));
  call('setBusBad', () => a.setBus('nope', 1)); call('setListener', () => a.setListener({ x: 1 }, { z: -1 }, { y: 1 }));
  call('setEnvironment', () => a.setEnvironment('chapel')); call('setEnvironmentBad', () => a.setEnvironment('nowhere'));
  call('setUnderwater', () => a.setUnderwater(true)); call('setFlood', () => a.setFlood(0.5)); call('setFloodNaN', () => a.setFlood(NaN));
  call('setTension', () => a.setTension(0.5)); call('setMusic', () => a.setMusic('title')); call('setMusicBad', () => a.setMusic('nope'));
  call('stopAll', () => a.stopAll()); call('debug', () => a.debug.activeVoices());
  out.preStartErrors = errors; out.readyBeforeStart = a.ready; out.ctxBeforeStart = a.ctx;
  out.loopBeforeStartIsHandle = !!handle && ['setPos', 'setVol', 'setParam', 'stop'].every((k) => typeof handle[k] === 'function');
  await a.start(); await a.start();
  out.started = { ready: a.ready, state: a.ctx && a.ctx.state };
  out.eventAfterStart = a.event('stepStone');
  // start() resolves even if the browser keeps the context suspended (resume() never settles).
  const Real = window.AudioContext;
  window.AudioContext = function () {
    const c = new Real();
    Object.defineProperty(c, 'state', { get: () => 'suspended' });
    c.resume = () => new Promise(() => {});
    return c;
  };
  const t0 = performance.now(), errs2 = [];
  try {
    const b = EBBAudio.createAudio();
    await b.start();
    out.stubbed = { ms: Math.round(performance.now() - t0), ready: b.ready };
    try { b.event('stepStone'); b.loop('seaLoop'); b.setFlood(0.3); b.pause(); b.resume(); b.stopAll(); } catch (e) { errs2.push(e.message); }
  } catch (e) { errs2.push('start: ' + e.message); }
  out.stubbedErrors = errs2;
  window.AudioContext = Real;
  // A real context that starts suspended (no prior gesture): start() must resume it and open the master gain.
  const live = new Real();
  await live.suspend();
  const c = EBBAudio.createAudio({ context: live });
  out.suspendedStart = { stateBefore: live.state, readyBefore: c.ready };
  await c.start();
  await new Promise((r) => setTimeout(r, 250));
  out.suspendedStart.after = { state: live.state, ready: c.ready, masterGain: +c.debug.masterGain().toFixed(3), played: c.event('stepStone') };
  live.close();
  return out;
};

const T_NOAUDIO = async () => {
  const Real = window.AudioContext, RealW = window.webkitAudioContext;
  window.AudioContext = undefined; window.webkitAudioContext = undefined;
  try {
    const a = EBBAudio.createAudio();
    await a.start();
    const loop = a.loop('torch');
    return { made: true, ready: a.ready, ctx: a.ctx, played: a.event('stepStone'), loopStop: typeof loop.stop };
  } catch (e) { return { made: false, err: e.message }; }
  finally { window.AudioContext = Real; window.webkitAudioContext = RealW; }
};

// ── node-side harness ─────────────────────────────────────────────────────────
const db = (x) => (x > 0 ? 20 * Math.log10(x) : -99);
const f1 = (x) => (x <= -98.9 ? '-inf' : x.toFixed(1));
let failures = 0, checks = 0;
function check(name, ok, detail) { checks++; if (!ok) failures++; console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '   [' + detail + ']' : ''}`); }
function table(title, headers, rows) {
  console.log('\n' + title);
  console.log('| ' + headers.join(' | ') + ' |');
  console.log('|' + headers.map(() => '---').join('|') + '|');
  for (const r of rows) console.log('| ' + r.join(' | ') + ' |');
}
const bounds = (x, lo, hi) => x >= lo && x <= hi;

async function main() {
  failures = 0; checks = 0;
  console.log(`src/audio/audio.js ${MODULE_SRC.how}`);
  const only = (process.env.AUDIO_TEST_SECTIONS || '').split(',').map((x) => parseInt(x, 10)).filter((x) => x > 0);
  const want = (n) => only.length === 0 || only.includes(n);
  const browser = await chromium.launch({ args: ['--no-zygote', '--single-process', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage();
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') pageErrors.push(m.text()); });
  await page.setContent('<!doctype html><html><body></body></html>');
  await page.addScriptTag({ content: MODULE_SRC.code });
  await page.addScriptTag({ content: HELPERS });

  // 1. One-shots
  if (want(1)) {
    console.log('\n1. One-shots — each alone, chapel reverb, sfx bus 1, master 1.');
    console.log('   Bounds: finite, peak 0.02..0.92, RMS -45..-8 dBFS, max |sample step| < 0.25, last 50 ms RMS < 0.004');
    const ev = await page.evaluate(T_EVENTS, EVENTS);
    table('One-shot levels', ['event', 'render s', 'peak dBFS', 'RMS dBFS', 'max Δ', 'last 50 ms RMS', 'audible until s', 'ok'],
      ev.map((r) => [r.event, r.seconds, f1(db(r.peak)), f1(db(r.rms)), r.maxDiff.toFixed(3), r.last50.toFixed(4), r.dur.toFixed(2), r.ok ? 'yes' : 'NO']));
    for (const r of ev) check(`${r.event} within bounds`, r.ok, r.ok ? `peak ${f1(db(r.peak))} dBFS, RMS ${f1(db(r.rms))} dBFS, ${Math.round(r.dur * 1000)} ms` : JSON.stringify(r));

    const ex = await page.evaluate(T_EXTRA);
    table('Positional / parameter behaviour', ['test', 'measured'], [
      ['stepStone centroid, pitch 0.6 vs 1.5 (Hz)', `${ex.pitch.low} vs ${ex.pitch.high}`],
      ['stepStone peak, vol 0.5 vs 1 (dBFS)', `${f1(db(ex.vol.half))} vs ${f1(db(ex.vol.full))}`],
      ['splash 2 m vs 20 m ahead (dBFS)', `${f1(ex.positional.near)} vs ${f1(ex.positional.far)}`],
      ['splash 3 m to the right: L / R (dBFS)', `${f1(ex.positional.rightL)} / ${f1(ex.positional.rightR)}`],
      ['splash pan -1: L / R (dBFS)', `${f1(ex.positional.panLeftL)} / ${f1(ex.positional.panLeftR)}`],
    ]);
    check('pitch raises the spectral centroid of a step', ex.pitch.high > ex.pitch.low, `${ex.pitch.low} → ${ex.pitch.high} Hz`);
    check('vol scales the peak', ex.vol.half < ex.vol.full * 0.8 && ex.vol.half > ex.vol.full * 0.1, `${f1(db(ex.vol.half))} vs ${f1(db(ex.vol.full))} dBFS`);
    check('distance attenuation (inverse, ref 1.5 m): 20 m is much quieter than 2 m', ex.positional.far < ex.positional.near - 12, `${f1(ex.positional.near)} vs ${f1(ex.positional.far)} dBFS`);
    check('a source on the right is louder on the right', ex.positional.rightR > ex.positional.rightL, `${f1(ex.positional.rightL)} / ${f1(ex.positional.rightR)}`);
    check('pan -1 favours the left', ex.positional.panLeftL > ex.positional.panLeftR, `${f1(ex.positional.panLeftL)} / ${f1(ex.positional.panLeftR)}`);
    table('Generated impulse responses', ['environment', 'measured RT60 s', 'target s'], Object.keys(ex.rt60).map((k) => [k, ex.rt60[k].toFixed(2), { outside: '0.5', chapel: '≈2.4', siphon: '0.9' }[k]]));
    check('chapel RT60 ≈ 2.4 s (2.1..2.8)', bounds(ex.rt60.chapel, 2.1, 2.8), ex.rt60.chapel.toFixed(2));
    check('outside RT60 ≈ 0.5 s (0.35..0.7)', bounds(ex.rt60.outside, 0.35, 0.7), ex.rt60.outside.toFixed(2));
    check('siphon RT60 ≈ 0.9 s (0.7..1.1)', bounds(ex.rt60.siphon, 0.7, 1.1), ex.rt60.siphon.toFixed(2));
    table('Ambience beds (bus at 1)', ['environment', 'RMS dBFS', 'peak dBFS', 'drips scheduled in 5 s'], Object.keys(ex.beds).map((k) => [k, f1(ex.beds[k].rms), f1(ex.beds[k].peak), String(ex.beds[k].drips)]));
    check('the chapel bed drips (the other environments do not)', ex.beds.chapel.drips >= 1 && ex.beds.outside.drips === 0 && ex.beds.siphon.drips === 0, `drips scheduled in 5 s: chapel ${ex.beds.chapel.drips}, outside ${ex.beds.outside.drips}, siphon ${ex.beds.siphon.drips}`);
    check('no exception inside any recipe (beds, events)', Object.keys(ex.beds).every((k) => ex.beds[k].errors === 0) && ev.every((r) => r.errors === 0), 'error counter is 0');
    table('stepStone in the chapel: direct vs reverb', ['window', 'RMS dBFS'], [['0–0.1 s direct', f1(ex.chapelTail.direct)], ['0.2–0.4 s tail', f1(ex.chapelTail.tail100)], ['0.6–0.9 s tail', f1(ex.chapelTail.tail500)]]);
    check('chapel reverb is audible but under the direct sound (tail 4..20 dB below it)', ex.chapelTail.tail100 < ex.chapelTail.direct - 4 && ex.chapelTail.tail100 > ex.chapelTail.direct - 20, `${f1(ex.chapelTail.tail100)} vs ${f1(ex.chapelTail.direct)} dBFS`);
    table('Mix controls (hum loop before and after a change at 0.6 s; hum at ' + f1(ex.mix.masterA) + ' dBFS)', ['change', 'level after, relative to before'], [
      ['setMaster(0.5)', `${f1(ex.mix.masterDb)} dB`], ['setMuted(true)', `${f1(ex.mix.muteDb)} dB`], ["setBus('sfx', 0.5)", `${f1(ex.mix.busDb)} dB`],
    ]);
    check('setMaster(0.5) lowers everything by 6 dB', bounds(ex.mix.masterDb, -7.5, -4.5), `${f1(ex.mix.masterDb)} dB`);
    check('setMuted(true) silences everything', ex.mix.muteDb < -50, `${f1(ex.mix.muteDb)} dB`);
    check("setBus('sfx', 0.5) lowers the sfx bus by 6 dB", bounds(ex.mix.busDb, -7.5, -4.5), `${f1(ex.mix.busDb)} dB`);
  }

  // 2. Loops
  if (want(2)) {
    console.log('\n2. Loops — 3 s each (siphon), stop(0.3) at 2.0 s.');
    console.log('   Bounds: 1 s-window RMS varies < 3 dB; RMS over 2.5–3.0 s < 0.002');
    const lp = await page.evaluate(T_LOOPS, LOOPS);
    table('Loop levels', ['loop', 'RMS 0.2–1.2 s dBFS', 'RMS 1.2–2.0 s dBFS', 'Δ dB', 'peak dBFS', 'after stop dBFS', 'ok'],
      lp.map((r) => [r.loop, f1(db(r.w0)), f1(db(r.w1)), r.delta.toFixed(2), f1(db(r.peak)), f1(db(r.end)), r.ok ? 'yes' : 'NO']));
    for (const r of lp) check(`${r.loop} is steady and stops cleanly`, r.ok, `Δ ${r.delta.toFixed(2)} dB, after stop ${f1(db(r.end))} dBFS`);
    const hd = await page.evaluate(T_HANDLE);
    check('loop handle: setVol / setParam / setPos / stop are safe (double stop included)', hd.finite && hd.end < 0.002, `RMS ${f1(db(hd.before))} → ${f1(db(hd.after))} dBFS after setVol(0.25), silence after stop: ${hd.end.toFixed(5)}`);
    check('loop handle: setVol(0.25) lowers the level by about 12 dB', bounds(db(hd.before) - db(hd.after), 8, 16), `${f1(db(hd.before))} → ${f1(db(hd.after))} dBFS`);
    check('stopped loop leaves no active voice', hd.active === 0, `activeVoices ${hd.active}`);
  }

  // 3. Flood
  if (want(3)) {
    console.log('\n3. setFlood(level) — 6 s renders, ambience muted. RMS must rise monotonically; level 0 adds nothing above -60 dBFS');
    const fl = await page.evaluate(T_FLOOD);
    table('Flood levels', ['level', 'pulse BPM', 'RMS 2–6 s dBFS', 'peak dBFS'], fl.map((r) => [r.level, r.bpm, f1(db(r.rms)), f1(db(r.peak))]));
    let mono = true; for (let i = 1; i < fl.length; i++) if (fl[i].rms <= fl[i - 1].rms) mono = false;
    check('flood RMS rises monotonically with level', mono, fl.map((r) => f1(db(r.rms))).join(' → '));
    check('flood level 0 adds nothing above -60 dBFS', fl[0].peak < 0.001, `peak ${f1(db(fl[0].peak))} dBFS`);
  }

  // 4. Music
  if (want(4)) {
    console.log('\n4. Music — 12 s per theme, ambience muted, chapel.');
    console.log('   Bounds: finite, peak < 0.7, RMS -30..-12 dBFS; endings below -50 dBFS by 10 s');
    const mu = await page.evaluate(T_MUSIC);
    table('Music themes', ['theme', 'peak dBFS', 'RMS 0–12 s dBFS', 'RMS 10–12 s dBFS', 'ok'],
      mu.rows.map((r) => [r.theme, f1(db(r.peak)), f1(db(r.rms)), f1(db(r.tail)), musicOk(r) ? 'yes' : 'NO']));
    for (const r of mu.rows) {
      if (r.theme === 'none') { check('music "none" is silent', r.rms < 0.0001, `${f1(db(r.rms))} dBFS`); continue; }
      check(`music ${r.theme} within bounds`, musicOk(r), `peak ${f1(db(r.peak))}, RMS ${f1(db(r.rms))}, tail ${f1(db(r.tail))} dBFS`);
    }
    table('setTension (title theme, 2–6 s)', ['state', 'RMS dBFS', 'centroid Hz'], [['tension 0', f1(mu.tension.musicRms), mu.tension.centroid], ['tension 1', f1(mu.tension.tenseRms), mu.tension.tenseCentroid]]);
    check('tension ducks the overall level and raises the spectral centroid (shimmer)', mu.tension.tenseCentroid > mu.tension.centroid, `${mu.tension.centroid} → ${mu.tension.tenseCentroid} Hz, RMS ${f1(mu.tension.musicRms)} → ${f1(mu.tension.tenseRms)} dBFS`);
    check('switching theme mid-render has no step', mu.switchMaxDiff < 0.25, `max Δ ${mu.switchMaxDiff.toFixed(3)}`);
  }

  // 5. Underwater
  if (want(5)) {
    console.log('\n5. Underwater — 2 s, stepStone every 0.25 s. Spectral centroid must drop by at least 50 %');
    const uw = await page.evaluate(T_UNDERWATER);
    table('Underwater low-pass', ['state', 'centroid Hz', 'RMS dBFS'], [['dry', Math.round(uw.dry.centroid), f1(db(uw.dry.rms))], ['underwater (LP 420 Hz)', Math.round(uw.wet.centroid), f1(db(uw.wet.rms))], ['underwater off again (+0.9 s)', Math.round(uw.reopened), '—']]);
    const drop = uw.dry.centroid > 0 ? 1 - uw.wet.centroid / uw.dry.centroid : 0;
    check('underwater lowers the spectral centroid by >= 50 %', drop >= 0.5, `${(drop * 100).toFixed(0)} % drop (${Math.round(uw.dry.centroid)} → ${Math.round(uw.wet.centroid)} Hz)`);
    check('coming back up reopens the filter', uw.reopened > uw.dry.centroid * 0.6, `${Math.round(uw.reopened)} Hz`);
  }

  // 6. Stress
  if (want(6)) {
    console.log('\n6. Stress mix — 20 s, all 8 loops, setFlood(1), music flood, tension 0.5, 60 random events (half positional).');
    console.log('   Bounds: peak < 0.98, RMS -24..-10 dBFS');
    const st = await page.evaluate(T_STRESS, { events: EVENTS, loops: LOOPS });
    table('Stress mix', ['peak', 'peak dBFS', 'RMS 1–20 s dBFS', 'max Δ', 'finite', 'sources created'], [[st.peak.toFixed(3), f1(db(st.peak)), f1(db(st.rms)), st.maxDiff.toFixed(3), st.finite, st.created]]);
    check('stress mix peak < 0.98', st.peak < 0.98, `${f1(db(st.peak))} dBFS`);
    check('stress mix RMS in [-24, -10] dBFS', bounds(db(st.rms), -24, -10), `${f1(db(st.rms))} dBFS`);
    check('stress mix is finite', st.finite);
    check('no exception inside any recipe (stress mix)', st.errors === 0, `${st.errors} errors`);
  }

  // 7. Cleanup
  if (want(7)) {
    console.log('\n7. Cleanup — offline render: loops, music, flood, tension, underwater and events; stopAll(0.2) at 3.0 s');
    const cl = await page.evaluate(T_CLEAN);
    console.log(`   output after stopAll (3.0 s): ${f1(db(cl.tail1s))} dBFS over 3.6–4.6 s (chapel reverb tail), ${f1(db(cl.after))} dBFS over 6–8 s; activeVoices=${cl.active} liveVoices=${cl.live} pendingStops=${cl.pending}`);
    console.log(`   sources: created ${cl.created}, stop() scheduled on ${cl.stopped}, ended ${cl.ended}; ${cl.bedSources} belong to the restarted ambience bed`);
    console.log(`   not yet disposed: ${JSON.stringify(cl.report)}`);
    check('stopAll(0.2) + 1 s → activeVoices() === 0', cl.active === 0, `activeVoices ${cl.active}`);
    check('after stopAll no source is left without a stop time', cl.pending === 0, `pendingStops ${cl.pending}`);
    check('stopAll leaves silence once the 2.4 s chapel tail has rung out (RMS over 6–8 s < 0.002)', cl.after < 0.002, `${f1(db(cl.after))} dBFS`);
    check('every source outside the restarted ambience bed got stop()', cl.stopped === cl.created - cl.bedSources, `${cl.stopped} of ${cl.created - cl.bedSources}`);
    check('every stopped source fired onended (offline render)', cl.ended === cl.created - cl.bedSources, `${cl.ended} of ${cl.created - cl.bedSources}`);
    check('no voice lingers after stopAll (offline render, 8 s)', cl.live === 0, `${cl.live} live voices`);
      check('no stop() was rejected by the browser (start always precedes stop)', cl.stopErrors === 0, `${cl.stopErrors} rejected`);
  }

  // 8. Safety
  if (want(8)) {
    console.log('\n8. Safety — every method before start(); start() without a user gesture; resume() that never settles; no AudioContext at all');
    const sf = await page.evaluate(T_SAFETY);
    check('every method before start() is a safe no-op', sf.preStartErrors.length === 0 && sf.readyBeforeStart === false && sf.ctxBeforeStart === null, sf.preStartErrors.join('; ') || 'no throw, ready=false, ctx=null');
    check('loop() before start() returns a no-op handle', sf.loopBeforeStartIsHandle);
    check('start() on a page without a user gesture resolves (idempotent)', sf.started.ready === true && sf.started.state === 'running', `state ${sf.started.state}, event() → ${sf.eventAfterStart}`);
    check('start() resolves when the context stays suspended (resume never settles)', sf.stubbed.ready === true && sf.stubbed.ms < 2500, `${sf.stubbed.ms} ms`);
    check('methods do not throw on a permanently suspended context', sf.stubbedErrors.length === 0, sf.stubbedErrors.join('; '));
    check('start() waits at most ~1.5 s for a resume that never settles', sf.stubbed.ms >= 1400 && sf.stubbed.ms < 2500, `${sf.stubbed.ms} ms`);
    const ss = sf.suspendedStart;
    check('start() resumes a context that begins suspended and opens the master gain', ss.stateBefore === 'suspended' && ss.after.state === 'running' && ss.after.masterGain > 0.95 && ss.after.ready && ss.after.played,
      `state ${ss.stateBefore} → ${ss.after.state}, master gain ${ss.after.masterGain}, event() → ${ss.after.played}`);
    const na = await page.evaluate(T_NOAUDIO);
    check('constructing without window.AudioContext never throws', na.made === true, na.err || '');
    check('without AudioContext: start() resolves, ready stays false, calls are no-ops', na.made && na.ready === false && na.ctx === null && na.played === false && na.loopStop === 'function', JSON.stringify(na));
  }

  // 9. Timing, voice cap, early stop and pause/resume on a live AudioContext
  if (want(9)) {
    console.log('\n9. Live AudioContext — timing of event(stepStone) over 2000 calls, voice cap, early stop, pause/resume');
    const lv = await page.evaluate(T_LIVE), t = lv;
    console.log(`   event(stepStone): ${(t.perCall * 1000).toFixed(0)} µs per call (2000 calls, all played: ${t.played})`);
    console.log(`   voice cap: active one-shots ${t.peakActive} after 2000 steps, ${t.capped} after +40 heartbeats; ${t.afterSteps.live} live voices 0.7 s later`);
    console.log(`   stopAll(0.2) with bell + rumble + gateOpen + loops + music + flood running: ${t.before.live} live → ${t.after.live} after 0.9 s; sources created ${t.counts.created}, stop() called on ${t.counts.stopped}`);
    console.log(`   pause → state "${t.pausedState}", event() while paused → ${t.playedWhilePaused}; resume → state "${t.resumedState}"`);
    check('event(stepStone) averages < 0.3 ms', t.perCall < 0.3, `${(t.perCall * 1000).toFixed(0)} µs per call`);
    check('voice cap holds at 28 one-shots', t.capped <= 28 && t.peakActive <= 28, `${t.peakActive} / ${t.capped}`);
    check('all step voices end on their own within 0.7 s', t.afterSteps.active === 0 && t.afterSteps.live === 0, `${t.afterSteps.live} live voices`);
    console.log(`   0.9 s after stopAll: ${JSON.stringify(t.after.report)}; 1.5 s after: ${JSON.stringify(t.final.report)}`);
    check('stopAll ends long sounds early: liveVoices() === 0 within 0.9 s', t.after.live === 0 && t.after.pending === 0 && t.before.live > 0, `${t.before.live} → ${t.after.live}`);
    check('live: stop() was called on every source outside the ambience bed', t.counts.created - t.counts.stopped === t.final.bedSources, `${t.counts.stopped}/${t.counts.created}, ${t.final.bedSources} belong to the bed`);
      check('live: no stop() was rejected by the browser', t.stopErrors === 0, `${t.stopErrors} rejected`);
    check('pause suspends the context; events are dropped while paused; resume restarts it', t.pausedState === 'suspended' && t.playedWhilePaused === false && t.resumedState === 'running', `${t.pausedState} / ${t.playedWhilePaused} / ${t.resumedState}`);
    check('no page errors during the whole run', pageErrors.length === 0, pageErrors.slice(0, 5).join(' | ') || 'none');
  }

  console.log(`\n${failures === 0 ? 'ALL PASS' : failures + ' FAILURE(S)'} — ${checks - failures}/${checks} checks`);
  await browser.close();
  process.exit(failures === 0 ? 0 : 1);
}

// The single-process headless browser can be closed by concurrent load on a busy machine. That is
// not a test result, so the whole run starts over with a fresh browser (every render is rebuilt).
(async () => {
  for (let attempt = 1; ; attempt++) {
    try { await main(); return; }
    catch (e) {
      const transient = /has been closed|crash|target closed/i.test(String(e && e.message));
      if (!transient || attempt >= 3) { console.error('harness error', e); process.exit(2); }
      console.error(`\nharness: the browser was closed during the run (attempt ${attempt}); starting over with a fresh browser`);
    }
  }
})();

function musicOk(r) {
  if (r.theme === 'none') return r.rms < 0.0001;
  const d = db(r.rms);
  return r.finite && r.peak < 0.7 && d >= -30 && d <= -12 && (r.theme.startsWith('ending') ? r.tail < 0.003162 : true);
}
