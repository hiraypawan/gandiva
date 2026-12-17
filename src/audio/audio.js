// Procedural AudioEngine: every sound is synthesised with Web Audio.
// Indian-sounding scale (Bhairavi / Purvi flavour), mridangam-like battle
// drums, conch, tanpura drone, bow twangs, astra elements, and an adaptive
// combat music bed whose intensity follows the fight.

const NOTE = (semi) => 220 * Math.pow(2, semi / 12);

// Bhairavi-ish raga degrees (semitones from Sa)
const RAGA = [0, 1, 3, 5, 7, 8, 10];

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.musicGain = null;
    this.sfxGain = null;
    this.intensity = 0;
    this._musicTimer = null;
    this._drone = null;
    this.enabled = true;
  }

  init() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.8;
    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -18; comp.knee.value = 20; comp.ratio.value = 4;
    this.master.connect(comp).connect(this.ctx.destination);

    this.sfxGain = this.ctx.createGain(); this.sfxGain.gain.value = 0.9; this.sfxGain.connect(this.master);
    this.musicGain = this.ctx.createGain(); this.musicGain.gain.value = 0.32; this.musicGain.connect(this.master);

    // reverb (convolver with generated impulse: a temple courtyard)
    this.reverb = this.ctx.createConvolver();
    this.reverb.buffer = this.makeImpulse(2.8, 2.4);
    this.reverbGain = this.ctx.createGain(); this.reverbGain.gain.value = 0.32;
    this.reverb.connect(this.reverbGain).connect(this.master);

    this.startDrone();
  }

  get now() { return this.ctx.currentTime; }

  makeImpulse(seconds, decay) {
    const rate = this.ctx.sampleRate;
    const len = Math.floor(rate * seconds);
    const buf = this.ctx.createBuffer(2, len, rate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
      }
    }
    return buf;
  }

  // ------------------------------------------------------------- helpers
  env(gain, t0, a, d, peak = 1, sus = 0) {
    const g = gain.gain;
    g.cancelScheduledValues(t0);
    g.setValueAtTime(0.0001, t0);
    g.exponentialRampToValueAtTime(Math.max(0.0002, peak), t0 + a);
    g.exponentialRampToValueAtTime(Math.max(0.0001, sus || 0.0001), t0 + a + d);
  }

  tone({ freq, type = 'sine', a = 0.005, d = 0.3, peak = 0.4, when = 0, dest, detune = 0, slide }) {
    const t0 = this.now + when;
    const o = this.ctx.createOscillator();
    o.type = type; o.frequency.setValueAtTime(freq, t0);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, slide), t0 + a + d);
    o.detune.value = detune;
    const g = this.ctx.createGain();
    this.env(g, t0, a, d, peak);
    o.connect(g).connect(dest ?? this.sfxGain);
    o.start(t0); o.stop(t0 + a + d + 0.05);
    return o;
  }

  noise({ when = 0, dur = 0.3, peak = 0.3, filter = 'bandpass', freq = 1200, q = 0.8, dest, sweepTo }) {
    const t0 = this.now + when;
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const src = this.ctx.createBufferSource(); src.buffer = buf;
    const f = this.ctx.createBiquadFilter(); f.type = filter;
    f.frequency.setValueAtTime(freq, t0);
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t0 + dur);
    f.Q.value = q;
    const g = this.ctx.createGain();
    this.env(g, t0, 0.004, dur, peak);
    src.connect(f).connect(g).connect(dest ?? this.sfxGain);
    src.start(t0); src.stop(t0 + dur + 0.05);
  }

  // ------------------------------------------------------------ ambience
  startDrone() {
    if (this._drone) return;
    const t0 = this.now;
    const drone = this.ctx.createGain(); drone.gain.value = 0.05; drone.connect(this.musicGain);
    const freqs = [NOTE(0) / 2, NOTE(7), NOTE(12), NOTE(19) * 1.003];
    const oscs = freqs.map((f, i) => {
      const o = this.ctx.createOscillator();
      o.type = i % 2 ? 'triangle' : 'sawtooth';
      o.frequency.value = f;
      const g = this.ctx.createGain(); g.gain.value = 0.05 / (i + 1);
      const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 600;
      o.connect(g).connect(lp).connect(drone);
      o.start(t0);
      return o;
    });
    // slow breathing of the drone
    const lfo = this.ctx.createOscillator(); lfo.frequency.value = 0.07;
    const lfoGain = this.ctx.createGain(); lfoGain.gain.value = 0.02;
    lfo.connect(lfoGain).connect(drone.gain); lfo.start(t0);
    this._drone = { drone, oscs, lfo };
  }

  setIntensity(v) { this.intensity = Math.max(0, Math.min(1, v)); }

  // ------------------------------------------------------------ SFX bank
  sfx(name, opts = {}) {
    if (!this.ctx || !this.enabled) return;
    const { pan = 0, gain = 1 } = opts;
    switch (name) {
      case 'bowDraw': {
        this.noise({ dur: 0.55, peak: 0.1 * gain, filter: 'bandpass', freq: 380, q: 1.4, sweepTo: 900 });
        this.tone({ freq: 90, type: 'triangle', a: 0.2, d: 0.5, peak: 0.05 * gain });
        break;
      }
      case 'bowRelease': {
        this.tone({ freq: NOTE(19) * 2, type: 'triangle', a: 0.002, d: 0.28, peak: 0.22 * gain, slide: NOTE(12) });
        this.tone({ freq: NOTE(7) * 2, type: 'sine', a: 0.002, d: 0.18, peak: 0.12 * gain });
        this.noise({ dur: 0.18, peak: 0.13 * gain, filter: 'highpass', freq: 1800, sweepTo: 600 });
        break;
      }
      case 'arrowWhoosh': {
        this.noise({ dur: 0.45, peak: 0.12 * gain, filter: 'bandpass', freq: 3000, q: 2.5, sweepTo: 500 });
        break;
      }
      case 'hitFlesh': {
        this.noise({ dur: 0.16, peak: 0.4 * gain, filter: 'lowpass', freq: 1400, sweepTo: 250 });
        this.tone({ freq: 130, type: 'sine', a: 0.002, d: 0.2, peak: 0.45 * gain, slide: 50 });
        break;
      }
      case 'hitArmor': {
        this.noise({ dur: 0.2, peak: 0.25 * gain, filter: 'bandpass', freq: 4200, q: 3 });
        [523, 784, 1174].forEach((f, i) => this.tone({ freq: f, type: 'sine', a: 0.001, d: 0.4 - i * 0.1, peak: 0.1 * gain }));
        break;
      }
      case 'hitGround': {
        this.tone({ freq: 90, type: 'sine', a: 0.003, d: 0.5, peak: 0.5 * gain, slide: 30 });
        this.noise({ dur: 0.35, peak: 0.3 * gain, filter: 'lowpass', freq: 800, sweepTo: 100 });
        break;
      }
      case 'parry': {
        [1046, 1568, 2093].forEach((f, i) => this.tone({ freq: f, type: 'triangle', a: 0.001, d: 0.35 - i * 0.08, peak: 0.15 * gain }));
        this.noise({ dur: 0.08, peak: 0.18 * gain, filter: 'highpass', freq: 5000 });
        break;
      }
      case 'dodge': {
        this.noise({ dur: 0.22, peak: 0.14 * gain, filter: 'bandpass', freq: 900, q: 1.2, sweepTo: 250 });
        break;
      }
      case 'hurt': {
        this.tone({ freq: 220, type: 'sawtooth', a: 0.002, d: 0.28, peak: 0.18 * gain, slide: 110 });
        this.noise({ dur: 0.2, peak: 0.2 * gain, filter: 'lowpass', freq: 1200, sweepTo: 300 });
        break;
      }
      case 'astraCast': {
        this.tone({ freq: NOTE(0), type: 'sine', a: 0.01, d: 0.6, peak: 0.2 * gain, slide: NOTE(12) });
        this.tone({ freq: NOTE(7), type: 'triangle', a: 0.02, d: 0.7, peak: 0.12 * gain, slide: NOTE(19) });
        break;
      }
      case 'resonance': {
        // a low harmonic swell
        [NOTE(0), NOTE(3), NOTE(7)].forEach((f, i) => this.tone({ freq: f, type: 'sawtooth', a: 0.25, d: 0.9, peak: 0.05 * gain, detune: (i - 1) * 7 }));
        break;
      }
      case 'conch': {
        const t0 = this.now;
        const o = this.ctx.createOscillator(); o.type = 'sawtooth';
        o.frequency.setValueAtTime(NOTE(7), t0);
        o.frequency.linearRampToValueAtTime(NOTE(8), t0 + 0.4);
        o.frequency.linearRampToValueAtTime(NOTE(7), t0 + 1.4);
        const bp = this.ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 700; bp.Q.value = 6;
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(0.16 * gain, t0 + 0.25);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.8);
        o.connect(bp).connect(g).connect(this.sfxGain).connect(this.reverb);
        o.start(t0); o.stop(t0 + 1.9);
        break;
      }
      case 'drum': {
        const heavy = opts.heavy ?? 1;
        this.tone({ freq: 110 * heavy, type: 'sine', a: 0.002, d: 0.35, peak: 0.4 * gain, slide: 55 * heavy });
        this.noise({ dur: 0.08, peak: 0.18 * gain, filter: 'lowpass', freq: 2000 });
        break;
      }
      case 'gong': {
        [NOTE(0), NOTE(7), NOTE(12) * 1.01, NOTE(19)].forEach((f, i) =>
          this.tone({ freq: f, type: 'sine', a: 0.01, d: 3.4 - i * 0.5, peak: 0.12 * gain }));
        break;
      }
      case 'bossTell': {
        this.tone({ freq: NOTE(3), type: 'sawtooth', a: 0.05, d: 0.5, peak: 0.1 * gain, slide: NOTE(1) });
        this.tone({ freq: NOTE(10), type: 'triangle', a: 0.05, d: 0.4, peak: 0.06 * gain });
        break;
      }
      case 'bossSwing': {
        this.noise({ dur: 0.3, peak: 0.22 * gain, filter: 'lowpass', freq: 900, sweepTo: 180 });
        break;
      }
      case 'victory': {
        [0, 4, 7, 12, 16].forEach((s, i) => this.tone({
          freq: NOTE(s + 12), type: 'triangle', a: 0.01, d: 0.7, peak: 0.12 * gain, when: i * 0.12,
        }));
        break;
      }
      case 'defeat': {
        [12, 8, 3, 0].forEach((s, i) => this.tone({
          freq: NOTE(s), type: 'sawtooth', a: 0.02, d: 1.2, peak: 0.08 * gain, when: i * 0.28,
        }));
        break;
      }
      case 'ui': {
        this.tone({ freq: 880, type: 'sine', a: 0.002, d: 0.1, peak: 0.06 * gain });
        break;
      }
      default: break;
    }
  }

  // ------------------------------------------------------- combat music
  /** Called every beat by the game loop; picks a drum/tala pattern. */
  tickMusic(dt, intensity) {
    if (!this.ctx) return;
    this._musicT = (this._musicT ?? 0) + dt;
    this.setIntensity(intensity);
    const beat = 0.36 - intensity * 0.06; // speeds up with intensity
    if (this._musicT < beat) return;
    this._musicT = 0;
    this._beat = (this._beat ?? 0) + 1;
    const b = this._beat;
    // mridangam-ish pattern (aditala flavour)
    const pattern = intensity > 0.66 ? [1, 1, 1, 1, 1, 1, 1, 1]
      : intensity > 0.33 ? [1, 0, 1, 0, 1, 1, 0, 1]
        : [1, 0, 0, 0, 1, 0, 0, 0];
    if (pattern[b % 8]) this.sfx('drum', { gain: 0.5 + intensity * 0.5, heavy: b % 2 ? 1 : 0.7 });
    // melody motif from the raga, sparse at low intensity
    if (b % 4 === 0 || (intensity > 0.5 && Math.random() < 0.5)) {
      const deg = RAGA[Math.floor(Math.random() * RAGA.length)];
      const oct = Math.random() < 0.4 ? 12 : 0;
      const t0 = this.now;
      const o = this.ctx.createOscillator(); o.type = 'triangle';
      o.frequency.value = NOTE(deg + oct + 12);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.03 + intensity * 0.03, t0 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.5);
      const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2200;
      o.connect(g).connect(lp).connect(this.musicGain).connect(this.reverb);
      o.start(t0); o.stop(t0 + 0.55);
    }
  }

  setVolume(v) { if (this.master) this.master.gain.value = v; }

  resume() { this.ctx?.resume?.(); }
}
