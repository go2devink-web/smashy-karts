/**
 * Smashy Karts - audio engine.
 *
 * Everything is synthesized with the Web Audio API; there are no sample
 * files. One master gain feeds the destination and the sfx / music buses
 * hang underneath it. The AudioContext is only created by init() (i.e. on
 * the first user gesture), never by the constructor.
 */

const MUTE_KEY = 'smashy-muted';

const MUSIC_BPM = 108;
const MUSIC_STEPS_PER_BAR = 16;
const MUSIC_BARS = 8;
const MUSIC_STEPS = MUSIC_STEPS_PER_BAR * MUSIC_BARS;
const MUSIC_STEP_DUR = 60 / MUSIC_BPM / 4;
const MUSIC_LOOKAHEAD = 0.14;
const MUSIC_TICK_MS = 40;
const MUSIC_LEVEL = 0.45;

const clamp = (value, lo, hi) => (value < lo ? lo : value > hi ? hi : value);
const num = (value, fallback) =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;
const midiToFreq = (midi) => 440 * Math.pow(2, (midi - 69) / 12);

function readMuted() {
  try {
    const stored = globalThis.localStorage && globalThis.localStorage.getItem(MUTE_KEY);
    return stored === '1' || stored === 'true';
  } catch (err) {
    return false;
  }
}

function writeMuted(muted) {
  try {
    if (globalThis.localStorage) {
      globalThis.localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
    }
  } catch (err) {
    /* storage can be unavailable (private mode / file://) - ignore */
  }
}

export class AudioEngine {
  constructor() {
    // No AudioContext here: browsers require a user gesture.
    this.ctx = null;
    this.master = null;
    this.sfxBus = null;
    this.musicBus = null;
    this.muted = readMuted();
    this._noiseBuffer = null;
    this.engine = null;
    this.music = null;
  }

  /* ------------------------------------------------------------------ */
  /* Lifecycle                                                          */
  /* ------------------------------------------------------------------ */

  init() {
    const existing = this.ctx;
    if (existing) {
      this._resume(existing);
      return existing;
    }

    try {
      const Ctor = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (typeof Ctor !== 'function') return null;

      const ctx = new Ctor();
      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 1;

      const sfxBus = ctx.createGain();
      sfxBus.gain.value = 0.85;

      const musicBus = ctx.createGain();
      musicBus.gain.value = 1;

      sfxBus.connect(master);
      musicBus.connect(master);
      master.connect(ctx.destination);

      this.ctx = ctx;
      this.master = master;
      this.sfxBus = sfxBus;
      this.musicBus = musicBus;
      this._noiseBuffer = this._makeNoiseBuffer(ctx);

      this._resume(ctx);
      return ctx;
    } catch (err) {
      this.ctx = null;
      this.master = null;
      this.sfxBus = null;
      this.musicBus = null;
      this._noiseBuffer = null;
      return null;
    }
  }

  _resume(ctx) {
    if (!ctx || ctx.state === 'running' || typeof ctx.resume !== 'function') return;
    try {
      const promise = ctx.resume();
      if (promise && typeof promise.catch === 'function') promise.catch(() => {});
    } catch (err) {
      /* resume can reject before a gesture - ignore quietly */
    }
  }

  /** Context for sounds that are starting right now (never doubles up
   *  events while the context is still suspended). */
  _playingCtx() {
    const ctx = this.ctx || this.init();
    if (!ctx || ctx.state === 'closed') return null;
    if (ctx.state !== 'running') {
      this._resume(ctx);
      if (ctx.state !== 'running') return null;
    }
    return ctx;
  }

  _makeNoiseBuffer(ctx) {
    try {
      const length = Math.max(1, Math.floor(ctx.sampleRate * 2));
      const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
      return buffer;
    } catch (err) {
      return null;
    }
  }

  setMuted(muted) {
    this.muted = !!muted;
    writeMuted(this.muted);

    const ctx = this.ctx;
    if (ctx && this.master) {
      const t = ctx.currentTime;
      const gain = this.master.gain;
      try {
        if (typeof gain.cancelAndHoldAtTime === 'function') {
          gain.cancelAndHoldAtTime(t);
        } else {
          gain.cancelScheduledValues(t);
        }
        gain.setTargetAtTime(this.muted ? 0 : 1, t, 0.035);
      } catch (err) {
        gain.value = this.muted ? 0 : 1;
      }
      if (!this.muted) this._resume(ctx);
    }
    return this.muted;
  }

  isMuted() {
    return !!this.muted;
  }

  /* ------------------------------------------------------------------ */
  /* Low level synth helpers                                            */
  /* ------------------------------------------------------------------ */

  _env(param, t, peak, attack, dur) {
    const d = Math.max(0.02, dur);
    const a = clamp(attack, 0.001, d * 0.7);
    param.cancelScheduledValues(t);
    param.setValueAtTime(0.0001, t);
    param.linearRampToValueAtTime(Math.max(0.0002, peak), t + a);
    param.exponentialRampToValueAtTime(0.0001, t + d);
  }

  _route(ctx, gain, pan, destination) {
    let out = gain;
    if (pan && typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      panner.pan.value = clamp(pan, -1, 1);
      out.connect(panner);
      out = panner;
    }
    out.connect(destination || this.sfxBus);
  }

  _tone(opts = {}) {
    const {
      type = 'sine',
      freq = 440,
      to = null,
      dur = 0.2,
      attack = 0.005,
      peak = 0.2,
      when = 0,
      at = null,
      rate = 1,
      detune = 0,
      pan = 0,
      destination = null,
      filter = null,
    } = opts;

    const ctx = this._playingCtx();
    if (!ctx) return;

    const t = (at != null ? at : ctx.currentTime) + when;
    const length = Math.max(0.03, dur);
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(1, freq * rate), t);
    if (to != null) {
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(1, to * rate),
        t + length
      );
    }
    if (detune) osc.detune.setValueAtTime(detune, t);

    let node = osc;
    if (filter) {
      const filterNode = ctx.createBiquadFilter();
      filterNode.type = filter.type || 'lowpass';
      filterNode.frequency.setValueAtTime(clamp(num(filter.freq, 2000), 20, 18000), t);
      if (filter.to != null) {
        filterNode.frequency.exponentialRampToValueAtTime(
          clamp(filter.to, 20, 18000),
          t + Math.max(0.01, num(filter.dur, length))
        );
      }
      if (filter.Q != null) filterNode.Q.setValueAtTime(Math.max(0.0001, filter.Q), t);
      node.connect(filterNode);
      node = filterNode;
    }

    const gain = ctx.createGain();
    this._env(gain.gain, t, peak, attack, length);
    node.connect(gain);
    this._route(ctx, gain, pan, destination);

    osc.start(t);
    osc.stop(t + length + 0.05);
  }

  _noise(opts = {}) {
    const {
      dur = 0.2,
      attack = 0.004,
      peak = 0.3,
      when = 0,
      at = null,
      rate = 1,
      type = 'lowpass',
      freq = 1200,
      to = null,
      Q = 0.9,
      pan = 0,
      destination = null,
    } = opts;

    const ctx = this._playingCtx();
    if (!ctx) return;
    if (!this._noiseBuffer) this._noiseBuffer = this._makeNoiseBuffer(ctx);
    if (!this._noiseBuffer) return;

    const t = (at != null ? at : ctx.currentTime) + when;
    const length = Math.max(0.03, dur);
    const source = ctx.createBufferSource();
    source.buffer = this._noiseBuffer;
    source.loop = true;
    source.playbackRate.setValueAtTime(clamp(rate, 0.25, 4), t);

    const filterNode = ctx.createBiquadFilter();
    filterNode.type = type;
    filterNode.frequency.setValueAtTime(clamp(freq, 20, 18000), t);
    if (to != null) {
      filterNode.frequency.exponentialRampToValueAtTime(
        clamp(to, 20, 18000),
        t + length
      );
    }
    filterNode.Q.setValueAtTime(Math.max(0.0001, Q), t);

    const gain = ctx.createGain();
    this._env(gain.gain, t, peak, attack, length);

    source.connect(filterNode);
    filterNode.connect(gain);
    this._route(ctx, gain, pan, destination);

    const offset = Math.random() * Math.max(0.01, this._noiseBuffer.duration - 0.05);
    source.start(t, offset);
    source.stop(t + length + 0.03);
  }

  /* ------------------------------------------------------------------ */
  /* One-shot sound effects                                             */
  /* ------------------------------------------------------------------ */

  sfx(name, opts = {}) {
    if (this.muted) return;

    const ctx = this._playingCtx();
    if (!ctx) return;

    const key = name === 'hitmarker' ? 'hit' : name;
    const vol = clamp(num(opts.volume, 1), 0, 2);
    const rate = clamp(num(opts.pitch, num(opts.rate, 1)), 0.25, 4);
    const pan = clamp(num(opts.pan, 0), -1, 1);
    const t0 = ctx.currentTime + clamp(num(opts.delay, 0), 0, 2);

    switch (key) {
      case 'shoot': {
        this._tone({
          type: 'square', freq: 1100, to: 190, dur: 0.12, attack: 0.002,
          peak: 0.14 * vol, at: t0, rate, pan,
          filter: { type: 'lowpass', freq: 4200 },
        });
        this._tone({
          type: 'sawtooth', freq: 1600, to: 320, dur: 0.1, attack: 0.002,
          peak: 0.05 * vol, at: t0, rate, pan,
        });
        this._noise({
          dur: 0.045, peak: 0.09 * vol, type: 'highpass', freq: 3000,
          at: t0, rate, pan,
        });
        break;
      }

      case 'shotgun': {
        this._noise({
          dur: 0.34, peak: 0.4 * vol, attack: 0.002, type: 'lowpass',
          freq: 2400, to: 260, Q: 1.1, at: t0, rate, pan,
        });
        this._noise({
          dur: 0.18, peak: 0.16 * vol, type: 'bandpass', freq: 900, Q: 0.7,
          when: 0.03, at: t0, rate, pan,
        });
        this._tone({
          type: 'sine', freq: 150, to: 42, dur: 0.26, attack: 0.002,
          peak: 0.32 * vol, at: t0, rate, pan,
        });
        this._noise({
          dur: 0.04, peak: 0.1 * vol, type: 'highpass', freq: 3500,
          at: t0, rate, pan,
        });
        break;
      }

      case 'rocket': {
        this._noise({
          dur: 0.55, peak: 0.22 * vol, attack: 0.005, type: 'bandpass',
          freq: 320, to: 2600, Q: 1.2, at: t0, rate, pan,
        });
        this._tone({
          type: 'sawtooth', freq: 210, to: 68, dur: 0.5, peak: 0.08 * vol,
          at: t0, rate, pan,
          filter: { type: 'lowpass', freq: 1400, to: 360 },
        });
        this._tone({
          type: 'sine', freq: 95, to: 48, dur: 0.42, peak: 0.14 * vol,
          at: t0, rate, pan,
        });
        this._noise({
          dur: 0.12, peak: 0.05 * vol, type: 'highpass', freq: 3200,
          when: 0.12, at: t0, rate, pan,
        });
        break;
      }

      case 'explosion': {
        this._noise({
          dur: 0.85, peak: 0.5 * vol, attack: 0.002, type: 'lowpass',
          freq: 2000, to: 90, Q: 0.8, at: t0, rate, pan,
        });
        this._tone({
          type: 'sine', freq: 110, to: 28, dur: 0.72, attack: 0.002,
          peak: 0.38 * vol, at: t0, rate, pan,
        });
        this._tone({
          type: 'triangle', freq: 78, to: 34, dur: 0.5, peak: 0.16 * vol,
          at: t0, rate, pan,
        });
        this._noise({
          dur: 0.55, peak: 0.1 * vol, type: 'lowpass', freq: 500, to: 60,
          when: 0.12, at: t0, rate, pan,
        });
        this._noise({
          dur: 0.1, peak: 0.08 * vol, type: 'highpass', freq: 2400,
          when: 0.02, at: t0, rate, pan,
        });
        break;
      }

      case 'hit': {
        // Subtle, bright hitmarker blip.
        this._tone({
          type: 'triangle', freq: 1500, to: 2100, dur: 0.07, attack: 0.002,
          peak: 0.1 * vol, at: t0, rate, pan,
        });
        this._tone({
          type: 'sine', freq: 2100, to: 2400, dur: 0.06, peak: 0.05 * vol,
          when: 0.05, at: t0, rate, pan,
        });
        this._noise({
          dur: 0.025, peak: 0.04 * vol, type: 'highpass', freq: 4200,
          at: t0, rate, pan,
        });
        break;
      }

      case 'pickup': {
        const notes = [1046.5, 1318.5, 1568, 2093];
        notes.forEach((f, i) => {
          this._tone({
            type: 'triangle', freq: f, dur: 0.12, attack: 0.003,
            peak: 0.085 * vol, when: i * 0.055, at: t0, rate, pan,
          });
          this._tone({
            type: 'square', freq: f * 2, dur: 0.06, attack: 0.002,
            peak: 0.02 * vol, when: i * 0.055, at: t0, rate, pan,
          });
        });
        this._noise({
          dur: 0.18, peak: 0.04 * vol, type: 'highpass', freq: 5000,
          when: 0.05, at: t0, rate, pan,
        });
        break;
      }

      case 'boost': {
        this._noise({
          dur: 0.42, peak: 0.24 * vol, attack: 0.01, type: 'bandpass',
          freq: 380, to: 3200, Q: 1.1, at: t0, rate, pan,
        });
        this._tone({
          type: 'sawtooth', freq: 170, to: 520, dur: 0.35, peak: 0.07 * vol,
          at: t0, rate, pan,
          filter: { type: 'lowpass', freq: 900, to: 2600 },
        });
        this._tone({
          type: 'sine', freq: 300, to: 980, dur: 0.3, peak: 0.09 * vol,
          at: t0, rate, pan,
        });
        break;
      }

      case 'death': {
        this._tone({
          type: 'sawtooth', freq: 420, to: 90, dur: 0.65, peak: 0.16 * vol,
          at: t0, rate, pan,
          filter: { type: 'lowpass', freq: 2200, to: 260, Q: 3 },
        });
        this._tone({
          type: 'square', freq: 220, to: 50, dur: 0.55, peak: 0.08 * vol,
          when: 0.03, at: t0, rate, pan,
        });
        this._tone({
          type: 'sine', freq: 130, to: 30, dur: 0.7, peak: 0.18 * vol,
          at: t0, rate, pan,
        });
        this._noise({
          dur: 0.6, peak: 0.14 * vol, type: 'lowpass', freq: 900, to: 90,
          at: t0, rate, pan,
        });
        break;
      }

      case 'ui': {
        this._tone({
          type: 'sine', freq: 620, to: 880, dur: 0.075, attack: 0.003,
          peak: 0.11 * vol, at: t0, rate, pan,
        });
        this._tone({
          type: 'triangle', freq: 1240, to: 1760, dur: 0.05, attack: 0.003,
          peak: 0.03 * vol, when: 0.01, at: t0, rate, pan,
        });
        break;
      }

      case 'mine': {
        this._tone({
          type: 'square', freq: 1500, to: 1120, dur: 0.09, attack: 0.002,
          peak: 0.07 * vol, at: t0, rate, pan,
          filter: { type: 'bandpass', freq: 1500, Q: 2 },
        });
        this._tone({
          type: 'triangle', freq: 1050, to: 780, dur: 0.13, peak: 0.09 * vol,
          when: 0.15, at: t0, rate, pan,
        });
        this._noise({
          dur: 0.04, peak: 0.05 * vol, type: 'highpass', freq: 3500,
          at: t0, rate, pan,
        });
        this._tone({
          type: 'sine', freq: 90, to: 45, dur: 0.18, peak: 0.08 * vol,
          when: 0.28, at: t0, rate, pan,
        });
        break;
      }

      case 'respawn': {
        const notes = [523.25, 659.25, 783.99, 1046.5];
        notes.forEach((f, i) => {
          this._tone({
            type: 'triangle', freq: f, dur: 0.14, attack: 0.003,
            peak: 0.08 * vol, when: i * 0.06, at: t0, rate, pan,
          });
          this._tone({
            type: 'sine', freq: f * 2, dur: 0.08, attack: 0.003,
            peak: 0.025 * vol, when: i * 0.06, at: t0, rate, pan,
          });
        });
        this._noise({
          dur: 0.4, peak: 0.06 * vol, type: 'bandpass', freq: 700, to: 4200,
          Q: 1, at: t0, rate, pan,
        });
        break;
      }

      case 'countdown': {
        // One beep per call; pass opts.index (0, 1, 2 ...) to raise the pitch.
        const index = clamp(Math.floor(num(opts.index, 0)), 0, 8);
        const freq = 640 * Math.pow(2, index / 6);
        this._tone({
          type: 'square', freq, dur: 0.13, attack: 0.003,
          peak: 0.09 * vol, at: t0, rate, pan,
          filter: { type: 'lowpass', freq: 3000 },
        });
        this._tone({
          type: 'sine', freq: freq * 2, dur: 0.1, peak: 0.035 * vol,
          at: t0, rate, pan,
        });
        this._noise({
          dur: 0.015, peak: 0.04 * vol, type: 'highpass', freq: 4000,
          at: t0, rate, pan,
        });
        break;
      }

      case 'win': {
        const melody = [
          [523.25, 0, 0.18],
          [659.25, 0.14, 0.18],
          [783.99, 0.28, 0.18],
          [1046.5, 0.42, 0.6],
        ];
        for (let i = 0; i < melody.length; i++) {
          const [f, when, dur] = melody[i];
          this._tone({
            type: 'triangle', freq: f, dur, attack: 0.004,
            peak: 0.12 * vol, when, at: t0, rate, pan,
          });
          this._tone({
            type: 'square', freq: f, dur: dur * 0.8, attack: 0.004,
            peak: 0.03 * vol, when, at: t0, rate, pan,
          });
        }
        [523.25, 659.25, 783.99].forEach((f) => {
          this._tone({
            type: 'sine', freq: f, dur: 0.8, attack: 0.02,
            peak: 0.045 * vol, when: 0.42, at: t0, rate, pan,
          });
        });
        this._tone({
          type: 'sine', freq: 130.81, dur: 0.7, attack: 0.01,
          peak: 0.1 * vol, when: 0.42, at: t0, rate, pan,
        });
        this._noise({
          dur: 0.5, peak: 0.035 * vol, type: 'highpass', freq: 6000,
          when: 0.42, at: t0, rate, pan,
        });
        break;
      }

      default:
        // Unknown effect names are ignored silently.
        break;
    }
  }

  /* ------------------------------------------------------------------ */
  /* Kart engine                                                        */
  /* ------------------------------------------------------------------ */

  startEngine() {
    const ctx = this.ctx || this.init();
    if (!ctx || ctx.state === 'closed') return;
    if (this.engine) return;

    try {
      const now = ctx.currentTime;

      const gain = ctx.createGain();
      gain.gain.value = 0.0001;

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 380;
      filter.Q.value = 5;

      const osc1 = ctx.createOscillator();
      osc1.type = 'sawtooth';
      osc1.frequency.value = 55;
      osc1.detune.value = -7;

      const osc2 = ctx.createOscillator();
      osc2.type = 'sawtooth';
      osc2.frequency.value = 56;
      osc2.detune.value = 8;

      const lfo = ctx.createOscillator();
      lfo.type = 'triangle';
      lfo.frequency.value = 5;

      const lfoGain = ctx.createGain();
      lfoGain.gain.value = 5;

      osc1.connect(filter);
      osc2.connect(filter);
      filter.connect(gain);
      gain.connect(this.sfxBus);

      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);

      osc1.start(now);
      osc2.start(now);
      lfo.start(now);
      gain.gain.setTargetAtTime(0.04, now, 0.12);

      this.engine = { gain, filter, osc1, osc2, lfo, lfoGain, speed: 0, boosting: false };
    } catch (err) {
      this.engine = null;
    }
  }

  updateEngine(speed, boosting) {
    const engine = this.engine;
    const ctx = this.ctx;
    if (!engine || !ctx) return;

    const s = clamp(num(speed, 0), 0, 1);
    const boost = !!boosting;
    const t = ctx.currentTime;
    const pitch = 55 + s * 160;
    const boostPitch = boost ? 1.28 : 1;

    try {
      engine.osc1.frequency.setTargetAtTime(pitch * boostPitch, t, 0.08);
      engine.osc2.frequency.setTargetAtTime(pitch * boostPitch * 1.007, t, 0.08);
      engine.osc2.detune.setTargetAtTime(6 + s * 12 + (boost ? 6 : 0), t, 0.1);
      engine.filter.frequency.setTargetAtTime(
        360 + s * 1100 + (boost ? 1000 : 0),
        t,
        0.09
      );
      engine.gain.gain.setTargetAtTime(
        0.035 + s * 0.085 + (boost ? 0.035 : 0),
        t,
        0.1
      );
      engine.lfo.frequency.setTargetAtTime(4 + s * 9 + (boost ? 3 : 0), t, 0.1);
      engine.lfoGain.gain.setTargetAtTime(4 + s * 10, t, 0.1);

      engine.speed = s;
      engine.boosting = boost;
    } catch (err) {
      /* node was stopped from underneath us - drop it */
      this.stopEngine();
    }
  }

  stopEngine() {
    const engine = this.engine;
    if (!engine) return;
    this.engine = null;

    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    try {
      engine.gain.gain.cancelScheduledValues(t);
      engine.gain.gain.setTargetAtTime(0.0001, t, 0.05);
      const stopAt = t + 0.25;
      engine.osc1.stop(stopAt);
      engine.osc2.stop(stopAt);
      engine.lfo.stop(stopAt);
    } catch (err) {
      /* already stopped */
    }
  }

  /* ------------------------------------------------------------------ */
  /* Chiptune music                                                     */
  /* ------------------------------------------------------------------ */

  startMusic(enabled = true) {
    if (enabled === false) {
      this.stopMusic();
      return;
    }

    const ctx = this.ctx;
    if (!ctx || ctx.state === 'closed') return;
    if (this.music) return;

    try {
      const now = ctx.currentTime;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(MUSIC_LEVEL, now + 0.5);
      gain.connect(this.musicBus);

      const music = {
        gain,
        timer: 0,
        step: 0,
        nextTime: now + 0.12,
        stepDur: MUSIC_STEP_DUR,
      };
      this.music = music;
      music.timer = globalThis.setInterval(() => this._musicTick(), MUSIC_TICK_MS);
      this._musicTick();
    } catch (err) {
      this.music = null;
    }
  }

  stopMusic() {
    const music = this.music;
    if (!music) return;
    this.music = null;

    if (music.timer) {
      globalThis.clearInterval(music.timer);
      music.timer = 0;
    }

    const ctx = this.ctx;
    if (!ctx) return;
    try {
      const t = ctx.currentTime;
      music.gain.gain.cancelScheduledValues(t);
      music.gain.gain.setTargetAtTime(0.0001, t, 0.07);
    } catch (err) {
      /* nothing to ramp */
    }
  }

  _musicTick() {
    const music = this.music;
    const ctx = this.ctx;
    if (!music || !ctx) return;

    if (ctx.state !== 'running') {
      music.nextTime = ctx.currentTime + 0.1;
      return;
    }

    const now = ctx.currentTime;
    if (music.nextTime < now - 0.25) music.nextTime = now + 0.06;

    const horizon = now + MUSIC_LOOKAHEAD;
    let guard = 0;
    while (music.nextTime < horizon && guard < 24) {
      this._musicStep(music.step, music.nextTime);
      music.step = (music.step + 1) % MUSIC_STEPS;
      music.nextTime += music.stepDur;
      guard++;
    }
  }

  _musicStep(step, t) {
    const music = this.music;
    if (!music) return;

    const dest = music.gain;
    const bar = Math.floor(step / MUSIC_STEPS_PER_BAR) % MUSIC_BARS;
    const inBar = step % MUSIC_STEPS_PER_BAR;
    const section = bar % 4;

    // C - G - Am - F, twice for eight bars.
    const roots = [48, 55, 57, 53];
    const chords = [
      [60, 64, 67, 72],
      [59, 62, 67, 71],
      [57, 60, 64, 69],
      [53, 57, 60, 65],
    ];
    const root = roots[section];
    const chord = chords[section];

    if (inBar === 0 || inBar === 8 || inBar === 14) {
      this._tone({
        type: 'sine', freq: 150, to: 42, dur: 0.17, attack: 0.002,
        peak: inBar === 14 ? 0.2 : 0.45, at: t, destination: dest,
      });
    }

    if (inBar === 4 || inBar === 12) {
      this._noise({
        dur: 0.08, peak: 0.13, type: 'bandpass', freq: 1900, Q: 0.8,
        at: t, destination: dest,
      });
      this._tone({
        type: 'triangle', freq: 240, to: 160, dur: 0.06, peak: 0.055,
        at: t, destination: dest,
      });
    }

    if (inBar % 2 === 1) {
      this._noise({
        dur: 0.025, peak: 0.032, type: 'highpass', freq: 7200,
        at: t, destination: dest,
      });
    }

    if (inBar % 4 === 0) {
      this._tone({
        type: 'triangle', freq: midiToFreq(root - 12), dur: 0.15,
        peak: 0.22, at: t, destination: dest,
        filter: { type: 'lowpass', freq: 950 },
      });
    } else if (inBar === 7 || inBar === 15) {
      this._tone({
        type: 'triangle', freq: midiToFreq(root), dur: 0.08,
        peak: 0.09, at: t, destination: dest,
        filter: { type: 'lowpass', freq: 1200 },
      });
    }

    if (inBar % 2 === 0) {
      const note = chord[Math.floor(step / 2) % chord.length] + 12;
      this._tone({
        type: 'square', freq: midiToFreq(note), dur: 0.08, attack: 0.002,
        peak: inBar === 0 ? 0.05 : 0.035, at: t, destination: dest,
        filter: { type: 'lowpass', freq: 3400 },
      });
    }
  }
}
