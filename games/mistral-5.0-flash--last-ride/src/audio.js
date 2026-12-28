// LAST RIDE — procedural audio. Every sound is synthesized with WebAudio;
// no audio files are loaded. init() must be called from a user gesture.

export class GameAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
    this.melodyOn = false;
    this._melodyTimer = null;
    this._nextNoteTime = 0;
    this._step = 0;
    this._rumbleGain = null;
    this._windGain = null;
    this._creakAccum = 0;
  }

  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC();
      const c = this.ctx;
      this.master = c.createGain();
      this.master.gain.value = 0.55;
      const comp = c.createDynamicsCompressor();
      comp.threshold.value = -18; comp.knee.value = 20; comp.ratio.value = 5;
      this.master.connect(comp); comp.connect(c.destination);

      // shared noise buffer (2s of pink-ish noise)
      const len = c.sampleRate * 2;
      this.noiseBuf = c.createBuffer(1, len, c.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.99765 * b0 + w * 0.0990460;
        b1 = 0.96300 * b1 + w * 0.2965164;
        b2 = 0.57000 * b2 + w * 1.0526913;
        d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.22;
      }
      this._startWind();
      this._startRumble();
    } catch (e) {
      console.warn('audio unavailable:', e.message);
      this.ctx = null;
    }
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.55, this.ctx.currentTime, 0.05);
  }

  _noiseSource() {
    const s = this.ctx.createBufferSource();
    s.buffer = this.noiseBuf; s.loop = true;
    return s;
  }

  _startWind() {
    const c = this.ctx;
    const src = this._noiseSource();
    const filt = c.createBiquadFilter();
    filt.type = 'lowpass'; filt.frequency.value = 420; filt.Q.value = 0.6;
    const g = c.createGain(); g.gain.value = 0.05;
    // slow LFO on the filter for gusts
    const lfo = c.createOscillator(); lfo.frequency.value = 0.07;
    const lfoGain = c.createGain(); lfoGain.gain.value = 190;
    lfo.connect(lfoGain); lfoGain.connect(filt.frequency);
    src.connect(filt); filt.connect(g); g.connect(this.master);
    src.start(); lfo.start();
    this._windGain = g;
  }

  _startRumble() {
    const c = this.ctx;
    const src = this._noiseSource();
    const filt = c.createBiquadFilter();
    filt.type = 'lowpass'; filt.frequency.value = 85; filt.Q.value = 1.2;
    const g = c.createGain(); g.gain.value = 0.0;
    src.connect(filt); filt.connect(g); g.connect(this.master);
    src.start();
    this._rumbleGain = g;
  }

  // wheel speed 0..~0.5 rad/s drives rumble loudness
  setWheelSpeed(w) {
    if (!this.ctx || !this._rumbleGain) return;
    const t = this.ctx.currentTime;
    this._rumbleGain.gain.setTargetAtTime(0.015 + 0.16 * Math.min(w / 0.45, 1), t, 0.3);
  }

  // called every frame with the wheel's angular delta; creaks once per gondola spacing
  creakTick(absDeltaAngle, speed) {
    if (!this.ctx || speed < 0.02) return;
    this._creakAccum += absDeltaAngle;
    const spacing = (Math.PI * 2) / 10;
    if (this._creakAccum >= spacing) {
      this._creakAccum = 0;
      this._creak(0.05 + 0.09 * Math.min(speed / 0.45, 1));
    }
  }

  _creak(vol) {
    const c = this.ctx, t = c.currentTime;
    const src = this._noiseSource();
    const filt = c.createBiquadFilter();
    filt.type = 'bandpass'; filt.Q.value = 7;
    filt.frequency.setValueAtTime(380 + Math.random() * 120, t);
    filt.frequency.exponentialRampToValueAtTime(110, t + 0.22);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
    src.connect(filt); filt.connect(g); g.connect(this.master);
    src.start(t); src.stop(t + 0.3);
  }

  _blip(freq, dur, vol, type = 'square', slideTo = null, when = 0) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime + when;
    const o = c.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.master);
    o.start(t); o.stop(t + dur + 0.02);
  }

  _thud(vol, when = 0) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime + when;
    const src = this._noiseSource();
    const filt = c.createBiquadFilter();
    filt.type = 'lowpass'; filt.frequency.setValueAtTime(240, t);
    filt.frequency.exponentialRampToValueAtTime(60, t + 0.18);
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
    src.connect(filt); filt.connect(g); g.connect(this.master);
    src.start(t); src.stop(t + 0.25);
  }

  jump() { this._blip(190, 0.09, 0.035, 'square', 90); }
  land(impact) { this._thud(Math.min(0.05 + impact * 0.012, 0.16)); }
  step() { this._thud(0.018); }
  uiClick() { this._blip(660, 0.06, 0.05, 'square', 440); }
  ding() {
    this._blip(880, 0.5, 0.05, 'sine');
    this._blip(1318.5, 0.6, 0.035, 'sine', null, 0.09);
  }

  pickup() {
    if (!this.ctx) return;
    // rising chime arpeggio
    const notes = [440, 554.37, 659.25, 880];
    notes.forEach((f, i) => this._blip(f, 0.5, 0.07, 'sine', null, i * 0.09));
    this._thud(0.12, 0.02);
  }

  collapse() {
    if (!this.ctx) return;
    this._thud(0.3);
    for (let i = 0; i < 5; i++) this._thud(0.10 + Math.random() * 0.08, 0.12 + i * 0.11 + Math.random() * 0.05);
    this._blip(70, 0.5, 0.10, 'sawtooth', 40, 0.05);
  }

  chainDrop() {
    this._blip(1200, 0.07, 0.05, 'square', 500);
    this._thud(0.09, 0.05);
    this._blip(900, 0.05, 0.04, 'square', 300, 0.12);
  }

  wipeout() {
    this._thud(0.35);
    this._blip(120, 0.7, 0.07, 'sine', 55, 0.03);
  }

  win() {
    if (!this.ctx) return;
    const seq = [523.25, 659.25, 783.99, 1046.5, 783.99, 1046.5];
    seq.forEach((f, i) => this._blip(f, 0.32, 0.08, 'triangle', null, i * 0.13));
    [523.25, 659.25, 783.99].forEach(f => this._blip(f, 1.6, 0.045, 'sine', null, 0.85));
  }

  // ---------------- melody (the music box / calliope) ----------------
  // A minor waltz, slightly detuned. 3/4 at 132bpm.
  startMelody() {
    if (!this.ctx || this.melodyOn) return;
    this.melodyOn = true;
    this._step = 0;
    this._nextNoteTime = this.ctx.currentTime + 0.08;
    this._melodyTimer = setInterval(() => this._scheduleMelody(), 90);
  }

  stopMelody() {
    this.melodyOn = false;
    if (this._melodyTimer) { clearInterval(this._melodyTimer); this._melodyTimer = null; }
  }

  _scheduleMelody() {
    if (!this.ctx || !this.melodyOn) return;
    const c = this.ctx;
    const spb = 60 / 132;           // seconds per beat
    const stepDur = spb / 2;        // eighth notes
    while (this._nextNoteTime < c.currentTime + 0.35) {
      this._playStep(this._step, this._nextNoteTime, stepDur);
      this._nextNoteTime += stepDur;
      this._step = (this._step + 1) % 96; // 32 bars of 3/4 in eighths = 96 steps... 16 bars = 48; use 48
    }
  }

  _playStep(step, t, dur) {
    const c = this.ctx;
    // 16-bar loop, 6 eighths per bar -> 96 steps
    const s = step % 96;
    const bar = Math.floor(s / 6);
    const beat = s % 6;
    // chord roots per bar (A minor waltz): Am Am F F C C G G | Am Am F F E E Am Am
    const roots = [57, 57, 53, 53, 48, 48, 55, 55, 57, 57, 53, 53, 52, 52, 57, 57];
    const root = roots[bar % 16];
    const midi = (m) => 440 * Math.pow(2, (m - 69) / 12);
    const detune = -14; // cents, slightly sour

    const voice = (freq, vol, type, when, length, dest) => {
      const o = c.createOscillator(); o.type = type;
      o.frequency.value = freq; o.detune.value = detune;
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, when);
      g.gain.exponentialRampToValueAtTime(vol, when + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, when + length);
      o.connect(g); g.connect(dest || this.master);
      o.start(when); o.stop(when + length + 0.05);
    };

    // bass on beat 1 of each bar
    if (beat === 0) voice(midi(root - 12), 0.10, 'triangle', t, dur * 1.8);
    // soft chord stabs on beats 2 and 3 (oom-pah-pah)
    if (beat === 2 || beat === 4) {
      voice(midi(root), 0.028, 'triangle', t, dur * 0.9);
      voice(midi(root + 7), 0.022, 'triangle', t, dur * 0.9);
    }
    // melody: a simple haunting line, eighth notes
    const mel = MELODY[bar % 16];
    const m = mel[beat];
    if (m !== null && m !== undefined) {
      voice(midi(m), 0.075, 'triangle', t, dur * 1.6);
      voice(midi(m + 12), 0.022, 'sine', t, dur * 1.2); // music-box sparkle octave up
    }
  }
}

// 16 bars x 6 eighth-notes. null = rest. MIDI note numbers.
const MELODY = [
  [69, null, 72, 71, 69, null],   // Am
  [76, null, 74, 72, 71, null],   // Am
  [69, null, 72, 74, 77, null],   // F
  [76, 74, 72, null, 69, null],   // F
  [67, null, 72, 76, 79, null],   // C
  [76, null, 74, 72, 67, null],   // C
  [71, null, 74, 79, 77, null],   // G
  [74, 71, 67, null, 71, null],   // G
  [69, null, 72, 71, 69, null],   // Am
  [81, null, 79, 76, 74, null],   // Am
  [77, null, 74, 72, 69, null],   // F
  [72, 74, 77, null, 81, null],   // F
  [76, null, 71, 68, 64, null],   // E
  [71, null, 68, 64, 59, null],   // E
  [69, 72, 76, 81, 79, 76],       // Am
  [74, 71, 69, null, null, null], // Am
];
