// Fully procedural WebAudio: ambience, adaptive music and every sound effect.
// No audio files are shipped; everything is synthesised at runtime.

const NOTE = {
  D1: 36.71, A1: 55.0, Bb1: 58.27, C2: 65.41, D2: 73.42, E2: 82.41, F2: 87.31, G2: 98.0, A2: 110.0, Bb2: 116.54,
  C3: 130.81, D3: 146.83, E3: 164.81, F3: 174.61, G3: 196.0, A3: 220.0, Bb3: 233.08, C4: 261.63, D4: 293.66, E4: 329.63,
  F4: 349.23, G4: 392.0, A4: 440.0, Bb4: 466.16, C5: 523.25, D5: 587.33, E5: 659.25, F5: 698.46, G5: 783.99, A5: 880.0,
  B5: 987.77, C6: 1046.5, D6: 1174.66, E6: 1318.5, Fs6: 1479.98, G6: 1568.0, A6: 1760.0, B6: 1975.5, D7: 2349.3,
};

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.ready = false;
    this.muted = false;
    this.mode = 'calm';
    this.step = 0;
    this.nextStepTime = 0;
    this.progress = 0;
    this.paused = false;
    this.submerged = false;
    this.calmVoices = null;
    this.lastHeartbeat = 0;
    this.windGain = 0;
  }

  init() {
    if (this.ready) { this.ctx.resume().catch(() => {}); return; }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = new AC();
      this.ctx = ctx;

      // Master chain: buses -> masterFilter -> compressor -> master gain -> out
      this.master = ctx.createGain(); this.master.gain.value = 0.86;
      this.masterFilter = ctx.createBiquadFilter(); this.masterFilter.type = 'lowpass'; this.masterFilter.frequency.value = 18000; this.masterFilter.Q.value = 0.5;
      this.comp = ctx.createDynamicsCompressor(); this.comp.threshold.value = -14; this.comp.knee.value = 18; this.comp.ratio.value = 5; this.comp.attack.value = 0.005; this.comp.release.value = 0.22;
      this.masterFilter.connect(this.comp); this.comp.connect(this.master); this.master.connect(ctx.destination);

      this.sfxBus = ctx.createGain(); this.sfxBus.gain.value = 0.9; this.sfxBus.connect(this.masterFilter);
      this.musicBus = ctx.createGain(); this.musicBus.gain.value = 0.62; this.musicBus.connect(this.masterFilter);
      this.ambBus = ctx.createGain(); this.ambBus.gain.value = 0.75; this.ambBus.connect(this.masterFilter);

      // Reverb send.
      this.revIn = ctx.createGain(); this.revIn.gain.value = 0.5;
      const conv = ctx.createConvolver(); conv.buffer = this._impulse(2.8, 2.4);
      this.revOut = ctx.createGain(); this.revOut.gain.value = 0.55;
      this.revIn.connect(conv); conv.connect(this.revOut); this.revOut.connect(this.masterFilter);

      // Noise buffer (2s stereo).
      const len = ctx.sampleRate * 3;
      this.noiseBuf = ctx.createBuffer(2, len, ctx.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const d = this.noiseBuf.getChannelData(ch);
        let b0 = 0, b1 = 0, b2 = 0;
        for (let i = 0; i < len; i++) {
          const w = Math.random() * 2 - 1;
          // slightly pink-ish noise
          b0 = 0.99765 * b0 + w * 0.099; b1 = 0.963 * b1 + w * 0.2965; b2 = 0.57 * b2 + w * 1.0526;
          d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.22;
        }
      }
      this._setupLoops();
      this.ready = true;
      this.nextStepTime = ctx.currentTime + 0.1;
      ctx.resume().catch(() => {});
    } catch (e) {
      console.warn('Audio init failed', e);
      this.ready = false;
    }
  }

  _impulse(dur, decay) {
    const ctx = this.ctx, rate = ctx.sampleRate, len = Math.floor(rate * dur);
    const buf = ctx.createBuffer(2, len, rate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let last = 0;
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const env = Math.pow(1 - t, decay);
        const w = (Math.random() * 2 - 1) * env;
        last = last * 0.72 + w * 0.28;   // darken
        d[i] = last * (i < 400 ? i / 400 : 1);
      }
    }
    return buf;
  }

  _noiseSource() {
    const s = this.ctx.createBufferSource();
    s.buffer = this.noiseBuf; s.loop = true;
    return s;
  }

  _setupLoops() {
    const ctx = this.ctx;
    // --- Ocean surf bed: two layers crossfaded by phase. ---
    const mkLoop = (type, freq, q, gain) => {
      const src = this._noiseSource();
      const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
      const g = ctx.createGain(); g.gain.value = gain;
      src.connect(f); f.connect(g); g.connect(this.ambBus);
      src.start();
      return { src, f, g };
    };
    this.surfCalm = mkLoop('lowpass', 520, 0.5, 0.0);
    this.surfHigh = mkLoop('lowpass', 420, 0.4, 0.0);
    this.surfRush = mkLoop('bandpass', 700, 0.35, 0.0);
    this.rumble = mkLoop('lowpass', 72, 0.7, 0.0);
    this.uwLayer = mkLoop('lowpass', 180, 0.8, 0.0);
    // Slow swell LFOs on the surf layers.
    const lfo = (freq, depth, targetGainParam, src) => {
      const o = ctx.createOscillator(); o.frequency.value = freq;
      const g = ctx.createGain(); g.gain.value = depth;
      o.connect(g); g.connect(targetGainParam); o.start();
    };
    this.surfCalm.g.gain.value = 0.24; lfo(0.11, 0.1, this.surfCalm.g.gain, this.surfCalm.src);
    this.surfHigh.g.gain.value = 0.14; lfo(0.07, 0.09, this.surfHigh.g.gain, this.surfHigh.src);
    this.surfRush.g.gain.value = 0.0; lfo(0.23, 0.14, this.surfRush.g.gain, this.surfRush.src);
    this.rumble.g.gain.value = 0.0;
    this.uwLayer.g.gain.value = 0.0;
    // Wind layer (terrace/outdoor)
    const wSrc = this._noiseSource();
    const wf = ctx.createBiquadFilter(); wf.type = 'bandpass'; wf.frequency.value = 380; wf.Q.value = 1.6;
    const wg = ctx.createGain(); wg.gain.value = 0.0;
    wSrc.connect(wf); wf.connect(wg); wg.connect(this.ambBus); wSrc.start();
    lfo(0.17, 90, wf.frequency, wSrc);
    this.windG = wg; this.windF = wf;

    this.setMode('calm', true);
  }

  _applyAmbient(immediate = false) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    const set = (param, v) => { param.cancelScheduledValues(t); param.setTargetAtTime(v, t, immediate ? 0.02 : 0.8); };
    const escape = this.mode === 'escape' || this.mode === 'victory';
    set(this.surfCalm.g.gain, escape ? 0.0 : 0.24);
    set(this.surfHigh.g.gain, escape ? 0.0 : 0.14);
    set(this.surfRush.g.gain, escape ? (this.mode === 'victory' ? 0.12 : 0.2 + this.progress * 0.22) : 0.0);
    set(this.rumble.g.gain, escape ? (this.mode === 'victory' ? 0.25 : 0.32 + this.progress * 0.22) : 0.0);
    set(this.windG.gain, this.windTarget ?? 0.0);
    set(this.uwLayer.g.gain, this.submerged ? 0.5 : 0.0);
    const fc = this.submerged ? 620 : 18000;
    this.masterFilter.frequency.cancelScheduledValues(t);
    this.masterFilter.frequency.setTargetAtTime(fc, t, immediate ? 0.02 : 0.12);
    if (this.submerged) {
      this.masterFilter.frequency.setTargetAtTime(520, t + 0.1, 0.5);
    }
    set(this.master.gain, this.muted ? 0.0 : (this.paused ? 0.22 : 0.86));
  }

  setMode(mode, immediate = false) {
    if (this.mode === mode && !immediate) { this._applyAmbient(); return; }
    this.mode = mode;
    this.step = 0;
    if (this.ready) this.nextStepTime = Math.max(this.nextStepTime, this.ctx.currentTime + 0.08);
    this._applyAmbient(immediate);
  }
  setProgress(p) { this.progress = Math.max(0, Math.min(1, p)); if (this.mode === 'escape') this._applyAmbient(); }
  setPaused(p) { this.paused = p; this._applyAmbient(); }
  setSubmerged(s) { if (s !== this.submerged) { this.submerged = s; this._applyAmbient(); } }
  setWind(v) { this.windTarget = v; if (this.ready) this.windG.gain.setTargetAtTime(v, this.ctx.currentTime, 0.5); }
  setMuted(m) { this.muted = m; this._applyAmbient(); }

  // ---------------------------------------------------------------- synthesis helpers
  _env(g, t, attack, peak, decay, sustain = 0, hold = 0, release = 0.2) {
    g.gain.cancelScheduledValues(t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + attack);
    if (decay > 0) g.gain.exponentialRampToValueAtTime(Math.max(0.0001, sustain || peak * 0.01), t + attack + decay);
    if (hold > 0) g.gain.setValueAtTime(Math.max(0.0001, sustain || peak * 0.01), t + attack + decay + hold);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay + hold + release);
  }

  tone({ freq, freqEnd = null, t = null, dur = 0.4, type = 'sine', gain = 0.2, attack = 0.008, decay = 0, release = 0.15, hold = 0, bus = null, rev = 0, detune = 0, filterFreq = null, filterQ = 0.8, filterEnd = null, pan = 0 }) {
    if (!this.ready || !isFinite(freq) || freq <= 0) return;
    const ctx = this.ctx; t = t ?? ctx.currentTime;
    const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t); o.detune.value = detune;
    if (freqEnd) o.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t + (decay || dur || 0.3));
    const g = ctx.createGain();
    const total = attack + (decay || 0) + hold + release;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    if (decay > 0) g.gain.exponentialRampToValueAtTime(Math.max(0.0001, 0.0001 + gain * 0.05), t + attack + decay);
    if (hold > 0) g.gain.setValueAtTime(Math.max(0.0001, 0.0001 + gain * 0.05), t + attack + decay + hold);
    g.gain.exponentialRampToValueAtTime(0.0001, t + total);
    let node = o;
    if (filterFreq) {
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(filterFreq, t); f.Q.value = filterQ;
      if (filterEnd) f.frequency.exponentialRampToValueAtTime(filterEnd, t + total);
      o.connect(f); node = f;
    }
    node.connect(g);
    let out = g;
    if (bus) { g.connect(bus); if (rev > 0) { const r = ctx.createGain(); r.gain.value = rev; g.connect(r); r.connect(this.revIn); } }
    else { g.connect(this.sfxBus); if (rev > 0) { const r = ctx.createGain(); r.gain.value = rev; g.connect(r); r.connect(this.revIn); } }
    o.start(t); o.stop(t + total + 0.05);
    return g;
  }

  noise({ t = null, dur = 0.25, gain = 0.2, type = 'bandpass', freq = 1000, freqEnd = null, q = 0.8, attack = 0.005, release = null, bus = null, rev = 0 }) {
    if (!this.ready) return;
    const ctx = this.ctx; t = t ?? ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
    if (freqEnd) f.frequency.exponentialRampToValueAtTime(Math.max(30, freqEnd), t + dur);
    const g = ctx.createGain();
    const rel = release ?? dur * 0.7;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(dur, attack + rel));
    src.connect(f); f.connect(g); g.connect(bus || this.sfxBus);
    if (rev > 0) { const r = ctx.createGain(); r.gain.value = rev; g.connect(r); r.connect(this.revIn); }
    src.start(t, Math.random() * 2); src.stop(t + dur + 0.1);
  }

  // ---------------------------------------------------------------- one-shot SFX
  footstep(depth = 0, sprint = false) {
    if (!this.ready) return;
    const wet = depth > 0.12;
    const t = this.ctx.currentTime;
    if (wet) {
      this.noise({ t, dur: 0.16, gain: 0.07 + Math.random() * 0.03, type: 'bandpass', freq: 900 + Math.random() * 700, freqEnd: 400, q: 0.7 });
      this.tone({ freq: 90 + Math.random() * 20, freqEnd: 55, dur: 0.09, gain: 0.05, attack: 0.004, release: 0.07 });
    } else {
      this.noise({ t, dur: 0.08, gain: 0.09 + Math.random() * 0.03, type: 'lowpass', freq: 700 + Math.random() * 350, q: 0.9 });
      this.tone({ freq: 110 + Math.random() * 25, freqEnd: 62, dur: 0.07, gain: 0.06, attack: 0.003, release: 0.06 });
    }
    if (sprint) this.noise({ t: t + 0.03, dur: 0.06, gain: 0.03, type: 'highpass', freq: 2400 });
  }
  jump(water = false) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    this.noise({ t, dur: 0.16, gain: 0.06, type: 'bandpass', freq: 420, freqEnd: 1100, q: 0.9 });
    this.tone({ freq: 150, freqEnd: 220, dur: 0.12, gain: 0.04, type: 'triangle' });
    if (water) this.sfxSplash(t, 0.5);
  }
  land(speed = 5) {
    if (!this.ready) return;
    const t = this.ctx.currentTime, k = Math.min(1, speed / 12);
    this.tone({ freq: 96, freqEnd: 44, dur: 0.14, gain: 0.16 * k + 0.04, attack: 0.003, release: 0.15 });
    this.noise({ t, dur: 0.12, gain: 0.1 * k + 0.03, type: 'lowpass', freq: 520, q: 0.7 });
  }
  sfxSplash(t, k = 1) {
    const g = 0.2 * k;
    this.noise({ t, dur: 0.45 * k + 0.2, gain: g, type: 'bandpass', freq: 700, freqEnd: 1900, q: 0.6, attack: 0.008 });
    this.noise({ t: t + 0.02, dur: 0.5 * k + 0.2, gain: g * 0.6, type: 'lowpass', freq: 500, freqEnd: 180, q: 0.5 });
    for (let i = 0; i < 3; i++) this.tone({ freq: 300 + Math.random() * 400, freqEnd: 600 + Math.random() * 300, t: t + 0.04 + i * 0.05, dur: 0.09, gain: 0.025 * k, type: 'sine' });
  }
  splash(big = false) { if (!this.ready) return; this.sfxSplash(this.ctx.currentTime, big ? 1.25 : 0.65); }
  swim() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    this.noise({ t, dur: 0.34, gain: 0.075, type: 'bandpass', freq: 260 + Math.random() * 120, freqEnd: 720, q: 0.8, attack: 0.07, release: 0.3 });
    for (let i = 0; i < 2; i++) this.tone({ freq: 280 + Math.random() * 160, freqEnd: 520 + Math.random() * 200, t: t + 0.05 + i * 0.08, dur: 0.1, gain: 0.025, type: 'sine' });
  }
  heartbeat(strength = 1) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    this.tone({ freq: 62, freqEnd: 40, t, dur: 0.14, gain: 0.22 * strength, attack: 0.01, release: 0.14 });
    this.tone({ freq: 55, freqEnd: 36, t: t + 0.17, dur: 0.16, gain: 0.15 * strength, attack: 0.01, release: 0.16 });
  }
  pickupPearl() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    // Bright rising motif + deep impact.
    const seq = [NOTE.D5, NOTE.A5, NOTE.D6, NOTE.Fs6, NOTE.A6];
    seq.forEach((f, i) => {
      this.tone({ freq: f, t: t + i * 0.085, dur: 0.7, gain: 0.12, type: 'triangle', attack: 0.01, decay: 0.5, release: 0.5, rev: 0.8, bus: this.musicBus });
      this.tone({ freq: f * 2, t: t + i * 0.085, dur: 0.4, gain: 0.035, type: 'sine', attack: 0.01, decay: 0.35, release: 0.3, rev: 0.6, bus: this.musicBus });
    });
    this.tone({ freq: 120, freqEnd: 38, t, dur: 1.2, gain: 0.4, type: 'sine', attack: 0.01, decay: 1.1, release: 0.6 });
    this.noise({ t, dur: 2.2, gain: 0.16, type: 'bandpass', freq: 300, freqEnd: 2400, q: 0.5, attack: 0.4, release: 1.8, rev: 0.8 });
    this.tone({ freq: 55, freqEnd: 33, t: t + 0.25, dur: 2.8, gain: 0.32, type: 'sine', attack: 0.3, release: 1.2, bus: this.ambBus });
  }
  startTide() {
    if (!this.ready) return;
    const t = this.ctx.currentTime + 0.15;
    this.noise({ t, dur: 3.4, gain: 0.34, type: 'lowpass', freq: 140, freqEnd: 620, q: 0.6, attack: 0.5, release: 2.6, rev: 0.5 });
    this.noise({ t: t + 0.8, dur: 4.0, gain: 0.2, type: 'bandpass', freq: 1400, freqEnd: 600, q: 0.5, attack: 1.2, release: 2.4, rev: 0.6 });
    // Distant leviathan moan.
    this.tone({ freq: 196, freqEnd: 110, t: t + 1.0, dur: 0.6, gain: 0.07, type: 'sine', attack: 0.5, hold: 0.8, release: 1.4, rev: 1.0, bus: this.ambBus });
    this.tone({ freq: 294, freqEnd: 165, t: t + 1.05, dur: 0.6, gain: 0.035, type: 'triangle', attack: 0.5, hold: 0.8, release: 1.4, rev: 1.0, bus: this.ambBus });
  }
  rockfall() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    this.tone({ freq: 70, freqEnd: 28, t, dur: 0.9, gain: 0.42, attack: 0.01, release: 0.9 });
    this.noise({ t, dur: 2.0, gain: 0.34, type: 'lowpass', freq: 420, freqEnd: 90, q: 0.7, attack: 0.03, release: 1.7, rev: 0.5 });
    for (let i = 0; i < 14; i++) {
      const tt = t + 0.1 + Math.random() * 1.4;
      this.noise({ t: tt, dur: 0.11, gain: 0.07 + Math.random() * 0.09, type: 'bandpass', freq: 500 + Math.random() * 1400, q: 1.4 });
      if (i % 3 === 0) this.tone({ freq: 90 + Math.random() * 60, freqEnd: 40, t: tt, dur: 0.18, gain: 0.14, type: 'sine', release: 0.2 });
    }
  }
  shard() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    [NOTE.E6, NOTE.B6, NOTE.G6].forEach((f, i) => this.tone({ freq: f, t: t + i * 0.06, dur: 0.25, gain: 0.1, type: 'sine', attack: 0.005, decay: 0.5, release: 0.5, rev: 0.9, bus: this.musicBus }));
    this.noise({ t, dur: 0.4, gain: 0.05, type: 'highpass', freq: 4200, rev: 0.6 });
  }
  checkpoint() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    this.tone({ freq: NOTE.A4, t, dur: 0.5, gain: 0.07, type: 'sine', attack: 0.02, decay: 0.7, release: 0.7, rev: 0.9, bus: this.musicBus });
    this.tone({ freq: NOTE.E5, t: t + 0.12, dur: 0.5, gain: 0.06, type: 'sine', attack: 0.02, decay: 0.8, release: 0.8, rev: 0.9, bus: this.musicBus });
  }
  drown() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    this.tone({ freq: 240, freqEnd: 60, t, dur: 0.9, gain: 0.22, type: 'sine', release: 0.8 });
    this.noise({ t, dur: 1.2, gain: 0.26, type: 'lowpass', freq: 800, freqEnd: 150, q: 1.0, attack: 0.05, release: 1.0 });
  }
  respawn() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    this.noise({ t, dur: 0.7, gain: 0.13, type: 'bandpass', freq: 300, freqEnd: 1500, q: 0.6, attack: 0.25, release: 0.4 });
    this.tone({ freq: NOTE.D4, freqEnd: NOTE.A4, t, dur: 0.55, gain: 0.08, type: 'sine', attack: 0.2, release: 0.4, rev: 0.6 });
  }
  surge() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    this.noise({ t, dur: 1.7, gain: 0.26, type: 'bandpass', freq: 260, freqEnd: 1100, q: 0.5, attack: 0.3, release: 1.2, rev: 0.5 });
    this.tone({ freq: 60, freqEnd: 92, t, dur: 0.8, gain: 0.22, type: 'sine', attack: 0.2, release: 0.7 });
  }
  igniteBeacon() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    // Fire whoosh.
    this.noise({ t, dur: 2.6, gain: 0.4, type: 'bandpass', freq: 300, freqEnd: 2400, q: 0.5, attack: 0.25, release: 2.0, rev: 0.4 });
    this.noise({ t: t + 0.1, dur: 2.2, gain: 0.24, type: 'lowpass', freq: 500, freqEnd: 140, q: 0.6, attack: 0.15, release: 1.8 });
    this.tone({ freq: 90, freqEnd: 36, t, dur: 1.1, gain: 0.4, type: 'sine', attack: 0.02, release: 1.0 });
    // Triumphant swell (D major add9).
    const chord = [NOTE.D3, NOTE.A3, NOTE.D4, NOTE.Fs4, NOTE.A4, NOTE.E5, NOTE.A5];
    chord.forEach((f, i) => {
      this.tone({ freq: f, t: t + 0.2 + i * 0.05, dur: 3.6, gain: 0.075, type: i < 2 ? 'sawtooth' : 'triangle', attack: 0.5, hold: 1.2, release: 2.6, filterFreq: 1400, filterEnd: 2600, rev: 0.9, bus: this.musicBus });
    });
    [NOTE.D6, NOTE.A6, NOTE.Fs6, NOTE.D7].forEach((f, i) => this.tone({ freq: f, t: t + 1.0 + i * 0.16, dur: 1.2, gain: 0.09, type: 'sine', attack: 0.01, decay: 1.2, release: 1.5, rev: 1.0, bus: this.musicBus }));
  }
  uiClick() { if (!this.ready) return; this.tone({ freq: 660, freqEnd: 880, dur: 0.08, gain: 0.08, type: 'triangle', attack: 0.004, release: 0.08, rev: 0.3 }); }
  uiHover() { if (!this.ready) return; this.tone({ freq: 520, dur: 0.05, gain: 0.03, type: 'sine', release: 0.05 }); }
  denied() { if (!this.ready) return; this.tone({ freq: 190, freqEnd: 140, dur: 0.14, gain: 0.09, type: 'triangle', release: 0.12 }); }

  // ---------------------------------------------------------------- adaptive music scheduler
  update(dt, time) {
    if (!this.ready) return;
    if (this.ctx.state !== 'running') { this.ctx.resume().catch(() => {}); return; }
    if (!this.ready) return;
    if (this.mode === 'off') return;
    const now = this.ctx.currentTime;
    if (this.nextStepTime < now) this.nextStepTime = now + 0.05;
    const bpm = this.mode === 'calm' ? 58 : this.mode === 'escape' ? 104 : 66;
    const stepDur = 60 / bpm / 2; // 8th notes
    let guard = 0;
    while (this.nextStepTime < now + 0.16 && guard++ < 8) {
      this._scheduleStep(this.step, this.nextStepTime);
      this.step++;
      this.nextStepTime += stepDur;
    }
    // Heartbeat when low on air is driven by main calling heartbeat().
  }

  _scheduleStep(step, t) {
    const s16 = step % 16;
    if (this.mode === 'calm') {
      // Sparse bells over a slow pad.
      if (s16 === 0) {
        const chords = [
          [NOTE.D2, NOTE.A2, NOTE.E3, NOTE.F3],
          [NOTE.Bb1, NOTE.F2, NOTE.C3, NOTE.D3],
          [NOTE.F2, NOTE.C3, NOTE.G3, NOTE.A3],
          [NOTE.A1, NOTE.E2, NOTE.B2, NOTE.C3],
        ];
        const ch = chords[(step / 16 | 0) % chords.length];
        ch.forEach((f, i) => this.tone({ freq: f, t, dur: 0.8, gain: i === 0 ? 0.11 : 0.055, type: i === 0 ? 'sine' : 'triangle', attack: 1.4, hold: 2.2, release: 2.8, filterFreq: 520, bus: this.musicBus, rev: 0.5 }));
      }
      if (Math.random() < 0.2 && s16 % 2 === 0) {
        const scale = [NOTE.D4, NOTE.F4, NOTE.G4, NOTE.A4, NOTE.C5, NOTE.D5, NOTE.A5];
        const f = scale[Math.floor(Math.random() * scale.length)];
        this.tone({ freq: f, t, dur: 1.2, gain: 0.05, type: 'sine', attack: 0.01, decay: 1.4, release: 1.8, rev: 1.0, bus: this.musicBus });
        this.tone({ freq: f * 2.01, t, dur: 0.4, gain: 0.014, type: 'sine', attack: 0.01, decay: 0.5, release: 1.0, rev: 1.0, bus: this.musicBus });
      }
    } else if (this.mode === 'escape') {
      const p = this.progress;
      // Bass ostinato (D minor).
      const bassPat = [NOTE.D2, 0, NOTE.D2, NOTE.D2, 0, NOTE.D2, NOTE.F2, 0, NOTE.D2, 0, NOTE.D2, NOTE.C2, 0, NOTE.D2, NOTE.A2, NOTE.G2];
      const bf = bassPat[s16];
      if (bf) {
        this.tone({ freq: bf, t, dur: 0.22, gain: s16 % 4 === 0 ? 0.2 : 0.13, type: 'sawtooth', attack: 0.006, decay: 0.16, release: 0.16, filterFreq: 520 + p * 500, filterQ: 2.2, bus: this.musicBus });
        this.tone({ freq: bf, t, dur: 0.2, gain: 0.1, type: 'square', attack: 0.01, decay: 0.12, release: 0.12, filterFreq: 220, bus: this.musicBus });
      }
      // Percussion.
      if (s16 % 4 === 0) {
        this.tone({ freq: 118, freqEnd: 42, t, dur: 0.18, gain: 0.34, type: 'sine', attack: 0.004, decay: 0.2, release: 0.12, bus: this.musicBus });
        this.noise({ t, dur: 0.09, gain: 0.1, type: 'lowpass', freq: 220, bus: this.musicBus });
      }
      if (s16 % 4 === 2) this.noise({ t, dur: 0.045, gain: 0.035 + p * 0.03, type: 'highpass', freq: 5200, bus: this.musicBus });
      if (s16 === 7 || s16 === 14) this.noise({ t, dur: 0.12, gain: 0.09 + p * 0.05, type: 'bandpass', freq: 1700, q: 0.7, bus: this.musicBus, rev: 0.3 });
      // Arpeggio layer as the tide climbs.
      if (p > 0.28) {
        const arp = [NOTE.D4, NOTE.A4, NOTE.F4, NOTE.D5, NOTE.A4, NOTE.F4, NOTE.C5, NOTE.A4, NOTE.D4, NOTE.A4, NOTE.F4, NOTE.D5, NOTE.E5, NOTE.C5, NOTE.A4, NOTE.F4];
        const f = arp[s16] * 2;
        this.tone({ freq: f, t, dur: 0.14, gain: 0.035 + p * 0.04, type: 'triangle', attack: 0.004, decay: 0.18, release: 0.16, filterFreq: 3200, bus: this.musicBus, rev: 0.35 });
      }
      // Pad chords once per bar.
      if (s16 === 0) {
        const bar = (step / 16) | 0;
        const prog = [
          [NOTE.D3, NOTE.A3, NOTE.D4, NOTE.F4],
          [NOTE.Bb2, NOTE.F3, NOTE.Bb3, NOTE.D4],
          [NOTE.C3, NOTE.G3, NOTE.C4, NOTE.E4],
          [NOTE.A2, NOTE.E3, NOTE.A3, NOTE.C4],
          [NOTE.D3, NOTE.A3, NOTE.D4, NOTE.F4],
          [NOTE.F2, NOTE.C3, NOTE.F3, NOTE.A3],
          [NOTE.G2, NOTE.D3, NOTE.G3, NOTE.Bb3],
          [NOTE.A2, NOTE.E3, NOTE.A3, NOTE.C4],
        ];
        const ch = prog[bar % prog.length];
        ch.forEach((f, i) => this.tone({ freq: f, t, dur: 2.2, gain: 0.03 + p * 0.02, type: 'sawtooth', attack: 0.35, hold: 0.9, release: 1.2, filterFreq: 620 + p * 500, filterQ: 0.8, bus: this.musicBus, rev: 0.5 }));
      }
    } else if (this.mode === 'victory') {
      if (s16 === 0) {
        const ch = [NOTE.D2, NOTE.A2, NOTE.D3, NOTE.Fs3, NOTE.A3, NOTE.D4, NOTE.E4, NOTE.A4];
        ch.forEach((f, i) => this.tone({ freq: f, t, dur: 0.8, gain: 0.085 - i * 0.005, type: i < 3 ? 'triangle' : 'sine', attack: 0.6, hold: 1.8, release: 2.6, filterFreq: 1500, bus: this.musicBus, rev: 0.8 }));
      }
      if (Math.random() < 0.16) {
        const scale = [NOTE.D5, NOTE.Fs6 / 2, NOTE.A5, NOTE.D6, NOTE.E6, NOTE.A6];
        const f = scale[Math.floor(Math.random() * scale.length)];
        this.tone({ freq: f, t, dur: 0.8, gain: 0.055, type: 'sine', attack: 0.01, decay: 1.0, release: 1.6, rev: 1.0, bus: this.musicBus });
      }
    }
  }
}
