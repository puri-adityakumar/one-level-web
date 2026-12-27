const SILENCE = 0.0001;
const LOOKAHEAD = 0.11;
const hz = (note) => 440 * 2 ** ((note - 69) / 12);

// Each phrase is eight bars. The entries in each melody bar are [sixteenth, MIDI note].
const DIVE_MELODY = [
  [
    [0, 69],
    [3, 72],
    [6, 74],
    [10, 76],
    [14, 72],
  ],
  [
    [2, 71],
    [5, 69],
    [8, 67],
    [13, 64],
  ],
  [
    [0, 65],
    [4, 69],
    [7, 72],
    [10, 76],
    [14, 77],
  ],
  [
    [2, 76],
    [6, 74],
    [10, 72],
    [13, 67],
  ],
  [
    [0, 69],
    [3, 72],
    [6, 74],
    [10, 76],
    [14, 81],
  ],
  [
    [2, 77],
    [5, 76],
    [8, 74],
    [13, 69],
  ],
  [
    [0, 70],
    [4, 69],
    [7, 67],
    [10, 74],
    [14, 77],
  ],
  [
    [2, 76],
    [6, 73],
    [10, 71],
    [14, 69],
  ],
];
const ESCAPE_MELODY = [
  [
    [0, 69],
    [3, 72],
    [6, 74],
    [8, 76],
    [11, 74],
    [14, 72],
  ],
  [
    [0, 77],
    [3, 74],
    [6, 72],
    [9, 70],
    [12, 69],
  ],
  [
    [0, 69],
    [3, 72],
    [6, 77],
    [8, 81],
    [11, 79],
    [14, 77],
  ],
  [
    [0, 76],
    [3, 74],
    [6, 72],
    [9, 79],
    [12, 76],
    [15, 72],
  ],
  [
    [0, 69],
    [3, 72],
    [6, 74],
    [8, 76],
    [11, 81],
    [14, 84],
  ],
  [
    [0, 82],
    [3, 81],
    [6, 77],
    [9, 74],
    [12, 70],
  ],
  [
    [0, 79],
    [3, 77],
    [6, 74],
    [8, 70],
    [11, 74],
    [14, 77],
  ],
  [
    [0, 76],
    [3, 73],
    [6, 71],
    [9, 73],
    [12, 76],
    [15, 81],
  ],
];
// Bass root, then a close upper voicing.
const DM = [38, 53, 57, 60, 64];
const G6 = [43, 55, 59, 62, 64];
const F = [41, 53, 57, 60, 64];
const C = [36, 55, 60, 62, 64];
const BB = [34, 53, 57, 58, 62];
const GM = [43, 53, 57, 58, 62];
const A = [33, 55, 57, 61, 64];
const DIVE_CHORDS = [DM, G6, F, C, DM, BB, GM, A];
const ESCAPE_CHORDS = [DM, BB, F, C, DM, BB, GM, A];
const TEMPOS = { title: 86, dive: 108, turn: 116, escape: 152, win: 112, loss: 86 };
const END_LENGTH = { win: 32, loss: 16 };
const STRUM = [2, 7, 11, 15];
const DRIVE = [0, 3, 6, 8, 10, 14];

const COOLDOWN = {
  start: 0.16,
  coin: 0.075,
  perfect: 0.14,
  hit: 0.24,
  boost: 0.28,
  pearl: 0.5,
  warning: 0.65,
  click: 0.08,
};
const clamp = (value) => Math.max(0, Math.min(1, Number(value) || 0));

export class Score {
  constructor() {
    this.context = null;
    this.scene = 'title';
    this.muted = false;
    this.paused = false;
    this.power = 0;
    this.danger = 0;
    this.step = 0;
    this.nextBeat = null;
    this.musicLane = null;
    this.effectsLane = null;
    this.effectTimes = new Map();
    this.pendingEffects = new Set();
    this.resumePending = false;
    this.duckUntil = 0;
    this.nextEngineUpdate = 0;
  }

  // Call inside pointer/key gestures, including when resuming gameplay.
  unlock() {
    if (!this.context) {
      const Context = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!Context) return Promise.resolve(false);
      try {
        this.buildGraph(new Context());
      } catch {
        this.context?.close().catch(() => {});
        this.context = null;
        return Promise.resolve(false);
      }
    }
    const context = this.context;
    if (context.state === 'running') {
      this.pump();
      return Promise.resolve(true);
    }
    this.resumePending = true;
    return context.resume().then(
      () => {
        this.resumePending = false;
        this.pump();
        for (const name of this.pendingEffects) this.fx(name);
        this.pendingEffects.clear();
        return context.state === 'running';
      },
      () => {
        this.resumePending = false;
        this.pendingEffects.clear();
        return false;
      },
    );
  }

  mute(value) {
    this.muted = Boolean(value);
    if (this.context) this.setLevel(this.master.gain, this.muted ? 0 : 0.82, 0.022);
  }

  phase(name) {
    if (!Object.hasOwn(TEMPOS, name) || this.scene === name) return;
    this.scene = name;
    this.power = 0;
    this.danger = 0;
    this.step = 0;
    this.nextBeat = null;
    if (!this.context) return;
    this.retire(this.musicLane);
    this.musicLane = null;
    if (name === 'title' || name === 'dive') {
      this.retire(this.effectsLane);
      this.effectsLane = null;
      this.effectTimes.clear();
      this.pendingEffects.clear();
      this.duckUntil = 0;
      this.setLevel(this.music.gain, 0.72, 0.04);
    }
    this.nextEngineUpdate = 0;
    this.driveEngine();
    this.pump();
  }

  pause(value) {
    const paused = Boolean(value);
    if (this.paused === paused) return;
    this.paused = paused;
    if (!this.context) return;
    if (paused) {
      const now = this.context.currentTime;
      const interval = this.stepLength();
      // Restore steps queued inside the lookahead that have yet to sound.
      while (this.step > 0 && this.nextBeat !== null && this.nextBeat - interval > now) {
        this.step--;
        this.nextBeat -= interval;
      }
      this.nextBeat = null;
      this.retire(this.musicLane);
      this.retire(this.effectsLane);
      this.musicLane = null;
      this.effectsLane = null;
      this.pendingEffects.clear();
      this.setLevel(this.gameOutput.gain, 0, 0.015);
    } else {
      this.setLevel(this.gameOutput.gain, 1, 0.026);
      this.pump();
    }
    this.nextEngineUpdate = 0;
    this.driveEngine();
  }

  update(dt, power, danger) {
    const blend = 1 - Math.exp(-Math.min(0.25, Math.max(0, Number(dt) || 0)) * 7);
    this.power += (clamp(power) - this.power) * blend;
    this.danger += (clamp(danger) - this.danger) * blend;
    if (!this.context || this.paused || this.context.state !== 'running') return;
    this.driveEngine();
    this.pump();
  }

  fx(name) {
    const context = this.context;
    if (!Object.hasOwn(COOLDOWN, name) || !context || this.paused) return;
    if (context.state !== 'running') {
      if (this.resumePending) this.pendingEffects.add(name);
      return;
    }
    const now = context.currentTime;
    if (now - (this.effectTimes.get(name) ?? -Infinity) < COOLDOWN[name]) return;
    this.effectTimes.set(name, now);
    this.effectsLane ??= this.makeLane(this.effects);
    const lane = this.effectsLane;
    const at = now + 0.008;

    switch (name) {
      case 'start':
        this.bell(lane, at, 62, 0.25, 0.105, -0.17);
        this.bell(lane, at + 0.075, 69, 0.25, 0.1, 0.05);
        this.bell(lane, at + 0.15, 74, 0.38, 0.12, 0.19);
        break;
      case 'coin':
        this.bell(lane, at, 81, 0.16, 0.1, -0.12);
        this.bell(lane, at + 0.052, 86, 0.21, 0.095, 0.14);
        break;
      case 'perfect':
        this.duck(0.5, 0.22);
        [74, 81, 86, 88].forEach((note, i) => {
          this.bell(lane, at + i * 0.045, note, 0.27, 0.11, (i - 1.5) * 0.17);
        });
        break;
      case 'hit':
        this.duck(0.42, 0.28);
        this.tone(lane, at, 126, 0.23, 0.24, 'triangle', 0.004, 37);
        this.noiseBurst(lane, at, 580, 0.15, 0.18, 'lowpass');
        break;
      case 'boost':
        this.tone(lane, at, 95, 0.3, 0.11, 'triangle', 0.037, 270);
        this.noiseBurst(lane, at, 1050, 0.32, 0.11, 'bandpass');
        this.bell(lane, at + 0.12, 76, 0.18, 0.055, 0.2);
        break;
      case 'pearl':
        this.duck(0.22, 0.85);
        this.tone(lane, at, 83, 0.66, 0.19, 'sine', 0.009, 39);
        this.noiseBurst(lane, at + 0.11, 510, 0.65, 0.16, 'lowpass', 0, 0.07);
        [62, 69, 76, 81, 86].forEach((note, i) => {
          this.bell(lane, at + i * 0.088, note, 0.76 - i * 0.062, 0.14, (i - 2) * 0.16);
        });
        break;
      case 'warning':
        this.duck(0.52, 0.24);
        this.tone(lane, at, hz(81), 0.13, 0.093, 'sine', 0.012, hz(78), -0.14);
        this.tone(lane, at + 0.145, hz(81), 0.15, 0.093, 'sine', 0.012, hz(78), 0.14);
        break;
      case 'click':
        this.tone(lane, at, 520, 0.066, 0.07, 'sine', 0.004, 380);
        break;
    }
  }

  buildGraph(context) {
    this.context = context;
    const compressor = context.createDynamicsCompressor();
    compressor.threshold.value = -16;
    compressor.knee.value = 14;
    compressor.ratio.value = 4;
    compressor.attack.value = 0.008;
    compressor.release.value = 0.18;
    this.master = context.createGain();
    this.master.gain.value = this.muted ? 0 : 0.82;
    this.master.connect(context.destination);
    compressor.connect(this.master);

    this.gameOutput = context.createGain();
    this.gameOutput.gain.value = this.paused ? 0 : 1;
    this.gameOutput.connect(compressor);
    this.music = context.createGain();
    this.music.gain.value = 0.72;
    this.effects = context.createGain();
    this.effects.gain.value = 0.76;
    this.music.connect(this.gameOutput);
    this.effects.connect(this.gameOutput);

    // A short, dark stereo tail leaves room for the direct cues.
    let seed = 8675;
    const white = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 2147483648 - 1;
    };
    const rate = context.sampleRate;
    const impulse = context.createBuffer(2, Math.ceil(rate * 0.72), rate);
    for (let channel = 0; channel < 2; channel++) {
      const data = impulse.getChannelData(channel);
      let soft = 0;
      for (let i = 0; i < data.length; i++) {
        soft += (white() - soft) * 0.18;
        const time = i / rate;
        const onset = channel ? 0.021 : 0.014;
        if (time > onset) data[i] = soft * Math.exp(-7.4 * time) * Math.min(1, (time - onset) * 75);
      }
    }
    const convolver = context.createConvolver();
    convolver.buffer = impulse;
    const musicSend = context.createGain();
    musicSend.gain.value = 0.26;
    const effectsSend = context.createGain();
    effectsSend.gain.value = 0.16;
    this.music.connect(musicSend).connect(convolver);
    this.effects.connect(effectsSend).connect(convolver);
    convolver.connect(this.gameOutput);

    this.noise = context.createBuffer(1, Math.ceil(rate * 0.85), rate);
    const samples = this.noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = white();

    this.engine = context.createGain();
    this.engine.gain.value = 0;
    this.engine.connect(this.gameOutput);
    this.engineFilter = context.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 130;
    this.engineFilter.Q.value = 0.5;
    this.engineFilter.connect(this.engine);
    this.propeller = context.createOscillator();
    this.propeller.type = 'triangle';
    this.propeller.frequency.value = 43;
    this.propeller.connect(this.engineFilter);
    this.propeller.start();
    const current = context.createBufferSource();
    current.buffer = this.noise;
    current.loop = true;
    const currentLevel = context.createGain();
    currentLevel.gain.value = 0.32;
    current.connect(currentLevel).connect(this.engineFilter);
    current.start();
    this.driveEngine();
  }

  setLevel(param, value, speed) {
    const now = this.context.currentTime;
    if (param.cancelAndHoldAtTime) param.cancelAndHoldAtTime(now);
    else param.cancelScheduledValues(now);
    param.setTargetAtTime(value, now, speed);
  }

  driveEngine() {
    const now = this.context.currentTime;
    if (now < this.nextEngineUpdate) return;
    this.nextEngineUpdate = now + 0.04;
    const diving = this.scene === 'dive';
    const returning = this.scene === 'escape' || this.scene === 'turn';
    const active = !this.paused && (diving || returning);
    const volume = active ? 0.012 + this.power * 0.044 + (returning ? 0.013 + this.danger * 0.026 : 0) : 0;
    this.engine.gain.setTargetAtTime(volume, now, 0.09);
    this.engineFilter.frequency.setTargetAtTime(
      112 + this.power * 185 + (returning ? this.danger * 110 : 0),
      now,
      0.11,
    );
    this.propeller.frequency.setTargetAtTime(
      41 + this.power * 25 + (returning ? this.danger * 7 : 0),
      now,
      0.1,
    );
  }

  makeLane(bus) {
    const output = this.context.createGain();
    output.connect(bus);
    return { output, voices: new Set(), retired: false };
  }

  retire(lane) {
    if (!lane) return;
    lane.retired = true;
    const now = this.context.currentTime;
    lane.output.gain.setTargetAtTime(0, now, 0.009);
    for (const node of lane.voices) node.stop(now + 0.037);
    if (!lane.voices.size) lane.output.disconnect();
  }

  playVoice(lane, node, input, at, duration, volume, attack, pan) {
    const context = this.context;
    const envelope = context.createGain();
    envelope.gain.setValueAtTime(SILENCE, at);
    envelope.gain.exponentialRampToValueAtTime(Math.max(SILENCE, volume), at + attack);
    envelope.gain.exponentialRampToValueAtTime(SILENCE, at + duration);
    input.connect(envelope);
    const panner = pan && context.createStereoPanner ? context.createStereoPanner() : null;
    if (panner) {
      panner.pan.value = pan;
      envelope.connect(panner).connect(lane.output);
    } else {
      envelope.connect(lane.output);
    }
    lane.voices.add(node);
    node.onended = () => {
      lane.voices.delete(node);
      node.disconnect();
      if (input !== node) input.disconnect();
      envelope.disconnect();
      if (panner) panner.disconnect();
      if (lane.retired && !lane.voices.size) lane.output.disconnect();
    };
    node.start(at);
    node.stop(at + duration + 0.005);
  }

  tone(lane, at, frequency, duration, volume, shape = 'sine', attack = 0.008, end = null, pan = 0) {
    const node = this.context.createOscillator();
    node.type = shape;
    node.frequency.setValueAtTime(frequency, at);
    if (end) node.frequency.exponentialRampToValueAtTime(end, at + duration * 0.76);
    this.playVoice(lane, node, node, at, duration, volume, attack, pan);
  }

  noiseBurst(lane, at, frequency, duration, volume, type, pan = 0, attack = 0.004) {
    const source = this.context.createBufferSource();
    source.buffer = this.noise;
    const filter = this.context.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = 0.7;
    source.connect(filter);
    this.playVoice(lane, source, filter, at, duration, volume, attack, pan);
  }

  mallet(lane, at, note, volume, pan, duration = 0.26) {
    const frequency = hz(note);
    this.tone(lane, at, frequency, duration, volume, 'sine', 0.004, null, pan);
    this.tone(lane, at, frequency * 4.01, 0.058, volume * 0.31, 'sine', 0.002, null, pan);
    this.tone(lane, at, frequency * 9.13, 0.023, volume * 0.08, 'sine', 0.002, null, pan);
  }

  bell(lane, at, note, duration, volume, pan) {
    const frequency = hz(note);
    this.tone(lane, at, frequency, duration, volume, 'sine', 0.007, null, pan);
    this.tone(lane, at, frequency * 2.76, duration * 0.51, volume * 0.22, 'sine', 0.004, null, pan);
  }

  kick(lane, at, volume) {
    this.tone(lane, at, 122, 0.17, volume, 'sine', 0.003, 43);
  }

  duck(volume, duration) {
    const now = this.context.currentTime;
    const end = now + duration;
    if (now < this.duckUntil && volume > this.duckVolume) return;
    this.duckUntil = Math.max(this.duckUntil, end);
    this.duckVolume = volume;
    this.setLevel(this.music.gain, volume, 0.014);
    this.music.gain.setTargetAtTime(0.72, this.duckUntil, 0.12);
  }

  stepLength() {
    return 15 / TEMPOS[this.scene];
  }

  pump() {
    const context = this.context;
    if (!context || this.paused || context.state !== 'running') return;
    const now = context.currentTime;
    const interval = this.stepLength();
    const limit = END_LENGTH[this.scene] ?? Infinity;
    if (this.step >= limit) return;
    this.nextBeat ??= now + 0.025;
    // Skip missed beats after a stalled or backgrounded frame.
    if (this.nextBeat < now - 0.035) {
      const skipped = Math.ceil((now - this.nextBeat) / interval);
      this.step = Math.min(limit, this.step + skipped);
      this.nextBeat += skipped * interval;
    }
    while (this.nextBeat <= now + LOOKAHEAD && this.step < limit) {
      this.musicLane ??= this.makeLane(this.music);
      this.writeStep(this.musicLane, this.step, Math.max(now + 0.006, this.nextBeat), interval);
      this.step++;
      this.nextBeat += interval;
    }
  }

  writeStep(lane, step, at, interval) {
    const bar = Math.floor(step / 16) % 8;
    const beat = step % 16;
    if (this.scene === 'turn' || this.scene === 'win' || this.scene === 'loss') {
      this.writeCue(lane, step, at, interval);
      return;
    }
    const escape = this.scene === 'escape';
    const title = this.scene === 'title';
    const chord = (escape ? ESCAPE_CHORDS : DIVE_CHORDS)[bar];
    const melody = (escape ? ESCAPE_MELODY : DIVE_MELODY)[bar];
    const mood = this.danger;
    const swing = beat % 2 ? interval * (escape ? 0.055 : 0.14) : 0;
    const time = at + swing;

    if (beat === 0 || (escape && beat === 8)) {
      const length = (escape ? 8.7 : 16.6) * interval;
      const level = title ? 0.035 : escape ? 0.038 + mood * 0.009 : 0.041;
      chord.slice(1).forEach((note, i) => {
        const pan = (i - 1.5) * 0.28;
        this.tone(
          lane,
          at,
          hz(note) * (i % 2 ? 1.0015 : 0.9985),
          length,
          level,
          'sine',
          Math.min(0.21, length * 0.26),
          null,
          pan,
        );
      });
    }
    const lead = melody.find(([offset]) => offset === beat);
    if (lead && (!title || (bar % 2 === 0 && beat < 10))) {
      const emphasis = beat === 0 || beat === 10 ? 1.1 : 0.94;
      const volume = title ? 0.085 : escape ? 0.135 : 0.148;
      this.mallet(lane, time, lead[1], volume * emphasis, -0.14, escape ? 0.22 : 0.34);
      if (escape && mood > 0.38 && beat % 2 === 0) {
        this.bell(lane, time + 0.012, lead[1] + 12, 0.21, (mood - 0.32) * 0.066, 0.31);
      } else if (!escape && !title && (beat === 10 || beat === 13)) {
        this.bell(lane, time + interval * 1.45, lead[1] + 12, 0.36, 0.034, 0.42);
      }
    }

    if (title) {
      if (beat === 0) this.tone(lane, at, hz(chord[0]), interval * 11, 0.1, 'sine', 0.13);
      return;
    }
    if (escape ? DRIVE.includes(beat) : beat === 0 || beat === 7 || beat === 10) {
      const note = chord[0] + (beat === 10 ? 7 : beat === 14 ? 12 : 0);
      const length = interval * (escape ? 2.25 : 4);
      this.tone(lane, time, hz(note), length, escape ? 0.17 : 0.141, 'triangle', 0.012);
      if (escape && (beat === 0 || beat === 8)) {
        this.tone(lane, time, hz(note - 12), length, 0.09, 'sine', 0.015);
      }
    }
    const comp = STRUM.indexOf(beat);
    if (comp >= 0) {
      this.mallet(lane, time, chord[comp + 1], escape ? 0.072 : 0.088, 0.33, 0.2);
    }
    if (escape) {
      if (beat === 0 || beat === 6 || beat === 8 || beat === 11) this.kick(lane, time, 0.22);
      if (beat === 4 || beat === 12 || (beat === 15 && bar % 2)) {
        this.noiseBurst(lane, time, 1420, 0.093, 0.19 + mood * 0.05, 'bandpass', -0.13);
        this.tone(lane, time, 167, 0.077, 0.062, 'triangle', 0.003, 125);
      }
      if (beat % 2 === 0 || mood > 0.5) {
        this.noiseBurst(
          lane,
          time,
          4100,
          0.052,
          (beat % 4 === 2 ? 0.105 : 0.064) + mood * 0.033,
          'highpass',
          beat % 4 === 2 ? 0.34 : -0.24,
        );
      }
    } else {
      if (beat === 0 || beat === 10) this.kick(lane, time, 0.145);
      if (beat === 4 || beat === 12) {
        this.noiseBurst(lane, time, 1280, 0.083, 0.12, 'bandpass', -0.25);
      }
      if (beat === 2 || beat === 6 || beat === 9 || beat === 14) {
        this.noiseBurst(lane, time, 3400, 0.07, beat === 6 ? 0.097 : 0.066, 'highpass', 0.3);
      }
      if (beat === 15 && bar % 2) this.tone(lane, time, 720, 0.12, 0.05, 'sine', 0.008, 1120, -0.43);
    }
  }

  writeCue(lane, step, at, interval) {
    if (this.scene === 'turn') {
      const beat = step % 16;
      if (beat === 4 || beat === 10) this.kick(lane, at, 0.2);
      if (beat === 12) {
        this.tone(lane, at, hz(45), 0.53, 0.13, 'triangle', 0.04, hz(50));
        this.noiseBurst(lane, at, 790, 0.52, 0.1, 'bandpass', 0, 0.19);
      }
      return;
    }
    const win = this.scene === 'win';
    const notes = win
      ? [
          [0, 69],
          [2, 72],
          [4, 74],
          [7, 78],
          [10, 81],
          [14, 86],
          [20, 81],
          [24, 78],
        ]
      : [
          [0, 76],
          [3, 74],
          [7, 69],
          [11, 62],
        ];
    const lead = notes.find(([offset]) => offset === step);
    if (lead) {
      this.mallet(lane, at, lead[1], win ? 0.16 : 0.12, -0.15, 0.46);
      this.bell(lane, at + 0.018, lead[1] + 12, 0.53, win ? 0.055 : 0.026, 0.3);
    }
    if (step === 0 || (win && step === 14)) {
      const chord = win ? (step === 0 ? [38, 57, 62, 66] : [38, 57, 64, 69]) : [38, 53, 57, 60];
      chord.forEach((note, i) => {
        this.tone(
          lane,
          at,
          hz(note),
          interval * (win ? 15 : 13),
          i ? 0.071 : 0.14,
          'sine',
          0.055,
          null,
          (i - 1.5) * 0.21,
        );
      });
    }
    if (win && (step === 0 || step === 14)) this.kick(lane, at, 0.16);
  }
}
