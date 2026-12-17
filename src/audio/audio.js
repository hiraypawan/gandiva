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
    // volume persists between sessions (settings screen + setVolume)
    let savedVol = 0.8;
    try { savedVol = parseFloat(window.localStorage?.getItem('astra_vol')); } catch { /* ignore */ }
    this.volume = Number.isFinite(savedVol) ? Math.max(0, Math.min(1, savedVol)) : 0.8;
    this.master.gain.value = this.volume;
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

  stopMusic() {
    if (this._drone) { try { this._drone.lfo?.stop?.(this.now); } catch { /* ok */ } for (const o of this._drone.oscs) try { o.stop?.(this.now); } catch { /* ok */ } this._drone.drone?.disconnect?.(); } this._drone = null;
    this.musicGain?.gain?.setValueAtTime(0.0001, this.now);
  }

  // ------------------------------------------------------------ SFX bank
  sfx(name, opts = {}) {
    if (!this.ctx || !this.enabled) return;
    // iOS suspends the context when the tab is backgrounded or after a call;
    // resume inside the same tap/key that triggered the sound.
    if (this.ctx.state === 'suspended') this.ctx.resume?.();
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
      case 'montra': {
        // a low chant-like swell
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
      case 'select': {
        this.tone({ freq: NOTE(12), type: 'triangle', a: 0.002, d: 0.12, peak: 0.08 * gain });
        this.tone({ freq: NOTE(19), type: 'sine', a: 0.002, d: 0.18, peak: 0.05 * gain, when: 0.04 });
        break;
      }
      case 'jump': {
        this.noise({ dur: 0.16, peak: 0.14 * gain, filter: 'bandpass', freq: 500, q: 1.2, sweepTo: 1100 });
        this.tone({ freq: 140, type: 'triangle', a: 0.005, d: 0.14, peak: 0.1 * gain, slide: 190 });
        break;
      }
      case 'land': {
        const heavy = opts.impact ? Math.min(1.4, opts.impact / 9) : 0.8;
        this.tone({ freq: 95, type: 'sine', a: 0.004, d: 0.22, peak: 0.32 * gain * heavy, slide: 42 });
        this.noise({ dur: 0.18, peak: 0.2 * gain * heavy, filter: 'lowpass', freq: 520, sweepTo: 120 });
        break;
      }
      case 'focusOn': {
        this.tone({ freq: NOTE(0), type: 'sine', a: 0.08, d: 0.3, peak: 0.07 * gain, slide: NOTE(7) });
        break;
      }
      case 'step': {
        // soft footfall on packed earth: low thud + short scuff
        this.tone({ freq: 78 + Math.random() * 16, type: 'sine', a: 0.003, d: 0.11, peak: 0.16 * gain, slide: 44 });
        this.noise({ dur: 0.09, peak: 0.085 * gain, filter: 'lowpass', freq: 760 + Math.random() * 260, sweepTo: 220, q: 0.8 });
        break;
      }
      case 'parryReady': {
        // short metallic klink as the guard comes up
        this.tone({ freq: 1240, type: 'triangle', a: 0.002, d: 0.16, peak: 0.05 * gain, slide: 1620 });
        this.noise({ dur: 0.12, peak: 0.06 * gain, filter: 'highpass', freq: 2400, q: 1.2 });
        break;
      }
      case 'charge': {
        this.tone({ freq: NOTE(7), type: 'sawtooth', a: 0.05, d: 0.25, peak: 0.05 * gain, slide: NOTE(14) });
        break;
      }
      case 'fireCast': {
        this.noise({ dur: 0.7, peak: 0.32 * gain, filter: 'lowpass', freq: 1800, sweepTo: 180, q: 0.7 });
        this.tone({ freq: 110, type: 'sawtooth', a: 0.01, d: 0.5, peak: 0.16 * gain, slide: 45 });
        break;
      }
      case 'fireLoop': {
        this.noise({ dur: 0.35, peak: 0.12 * gain, filter: 'bandpass', freq: 520, q: 0.6, sweepTo: 240 });
        break;
      }
      case 'waterCast': {
        this.noise({ dur: 0.9, peak: 0.34 * gain, filter: 'bandpass', freq: 900, q: 0.8, sweepTo: 2600 });
        this.tone({ freq: 160, type: 'sine', a: 0.01, d: 0.6, peak: 0.14 * gain, slide: 60 });
        break;
      }
      case 'sizzle': {
        this.noise({ dur: 1.1, peak: 0.22 * gain, filter: 'highpass', freq: 2600, sweepTo: 900 });
        break;
      }
      case 'windCast': {
        this.noise({ dur: 0.8, peak: 0.26 * gain, filter: 'bandpass', freq: 320, q: 1.1, sweepTo: 1500 });
        break;
      }
      case 'gale': {
        this.noise({ dur: 1.3, peak: 0.34 * gain, filter: 'bandpass', freq: 240, q: 0.9, sweepTo: 900 });
        break;
      }
      case 'snakeHiss': {
        this.noise({ dur: 0.45, peak: 0.16 * gain, filter: 'highpass', freq: 3800, sweepTo: 2200 });
        this.tone({ freq: 520, type: 'sawtooth', a: 0.02, d: 0.3, peak: 0.03 * gain, slide: 260 });
        break;
      }
      case 'cloneCast': {
        this.tone({ freq: NOTE(12), type: 'sine', a: 0.05, d: 0.5, peak: 0.1 * gain, slide: NOTE(19) });
        this.tone({ freq: NOTE(16), type: 'triangle', a: 0.05, d: 0.6, peak: 0.08 * gain, slide: NOTE(24) });
        this.noise({ dur: 0.5, peak: 0.08 * gain, filter: 'bandpass', freq: 2400, q: 3, sweepTo: 1200 });
        break;
      }
      case 'stunCast': {
        this.tone({ freq: NOTE(14), type: 'sine', a: 0.01, d: 0.9, peak: 0.14 * gain, slide: NOTE(2) });
        this.tone({ freq: NOTE(21), type: 'triangle', a: 0.02, d: 0.7, peak: 0.07 * gain, slide: NOTE(9) });
        break;
      }
      case 'thunder': {
        this.noise({ dur: 0.14, peak: 0.5 * gain, filter: 'highpass', freq: 1800 });
        this.noise({ dur: 1.4, peak: 0.5 * gain, filter: 'lowpass', freq: 420, sweepTo: 60, q: 0.6, when: 0.03 });
        this.tone({ freq: 62, type: 'sawtooth', a: 0.01, d: 1.0, peak: 0.3 * gain, slide: 28, when: 0.03 });
        break;
      }
      case 'bigThunder': {
        this.noise({ dur: 0.2, peak: 0.6 * gain, filter: 'highpass', freq: 1400 });
        this.tone({ freq: 48, type: 'sawtooth', a: 0.01, d: 1.8, peak: 0.42 * gain, slide: 20 });
        this.noise({ dur: 2.2, peak: 0.55 * gain, filter: 'lowpass', freq: 500, sweepTo: 40, q: 0.5, when: 0.02 });
        break;
      }
      case 'blackhole': {
        // deep vacuum drone + reverse swell
        const t0 = this.now;
        const o = this.ctx.createOscillator(); o.type = 'sine';
        o.frequency.setValueAtTime(70, t0);
        o.frequency.exponentialRampToValueAtTime(26, t0 + 1.6);
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(0.35 * gain, t0 + 0.09);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + 2.0);
        o.connect(g).connect(this.sfxGain).connect(this.reverb);
        o.start(t0); o.stop(t0 + 2.1);
        this.noise({ dur: 1.8, peak: 0.2 * gain, filter: 'bandpass', freq: 120, q: 1.5, sweepTo: 900 });
        break;
      }
      case 'brahmastra': {
        [NOTE(0), NOTE(5), NOTE(12)].forEach((f, i) => this.tone({ freq: f, type: 'sawtooth', a: 0.4, d: 1.6, peak: 0.09 * gain, detune: (i - 1) * 9 }));
        this.tone({ freq: NOTE(24), type: 'sine', a: 0.6, d: 1.2, peak: 0.08 * gain, slide: NOTE(12) });
        break;
      }
      case 'stormLoop': {
        this.noise({ dur: 2.4, peak: 0.24 * gain, filter: 'lowpass', freq: 520, q: 0.5, sweepTo: 180 });
        this.noise({ dur: 2.0, peak: 0.12 * gain, filter: 'bandpass', freq: 1500, q: 0.6, sweepTo: 600, when: 0.3 });
        break;
      }
      case 'anjalika': {
        // roaring war cry: detuned saws + noise + high shine
        [NOTE(0), NOTE(7), NOTE(12), NOTE(19)].forEach((f, i) => this.tone({ freq: f, type: 'sawtooth', a: 0.08, d: 1.4, peak: 0.1 * gain, detune: (i - 1) * 11, slide: f * 0.9 }));
        this.noise({ dur: 1.2, peak: 0.34 * gain, filter: 'bandpass', freq: 700, q: 1.2, sweepTo: 2400 });
        this.tone({ freq: NOTE(31), type: 'sine', a: 0.01, d: 0.8, peak: 0.1 * gain, slide: NOTE(24) });
        break;
      }
      case 'pashupataDraw': {
        this.tone({ freq: NOTE(0), type: 'sine', a: 0.3, d: 1.2, peak: 0.12 * gain, slide: NOTE(12) });
        this.noise({ dur: 1.6, peak: 0.12 * gain, filter: 'bandpass', freq: 300, q: 2, sweepTo: 1400 });
        break;
      }
      case 'pashupataCut': {
        this.noise({ dur: 1.4, peak: 0.55 * gain, filter: 'highpass', freq: 900, sweepTo: 5200 });
        this.tone({ freq: 70, type: 'sawtooth', a: 0.01, d: 1.8, peak: 0.4 * gain, slide: 24 });
        [NOTE(12), NOTE(19), NOTE(24)].forEach((f) => this.tone({ freq: f, type: 'triangle', a: 0.01, d: 1.2, peak: 0.09 * gain }));
        break;
      }
      case 'crater': {
        // heavy ground tear: sub-bass thump, dirt thud, gritty rip
        this.tone({ freq: 58, type: 'sine', a: 0.004, d: 0.9, peak: 0.55 * gain, slide: 24 });
        this.noise({ dur: 0.85, peak: 0.42 * gain, filter: 'lowpass', freq: 640, sweepTo: 70, q: 0.5 });
        this.noise({ dur: 0.26, peak: 0.26 * gain, filter: 'bandpass', freq: 1500, q: 0.8, sweepTo: 280 });
        this.tone({ freq: 150, type: 'triangle', a: 0.002, d: 0.22, peak: 0.2 * gain, slide: 55 });
        break;
      }
      case 'rockFall': {
        // clatter of rubble landing and rolling
        for (let i = 0; i < 6; i++) {
          this.noise({ when: 0.05 + i * 0.075 + Math.random() * 0.04, dur: 0.09, peak: (0.17 - i * 0.018) * gain, filter: 'bandpass', freq: 700 + Math.random() * 1500, q: 2.4 });
        }
        this.noise({ dur: 0.75, peak: 0.18 * gain, filter: 'lowpass', freq: 480, sweepTo: 110 });
        break;
      }
      case 'crumble': {
        // masonry and timber collapse
        this.noise({ dur: 0.55, peak: 0.42 * gain, filter: 'lowpass', freq: 950, sweepTo: 140 });
        this.tone({ freq: 70, type: 'sawtooth', a: 0.01, d: 0.75, peak: 0.22 * gain, slide: 28 });
        for (let i = 0; i < 5; i++) {
          this.noise({ when: 0.07 + i * 0.09, dur: 0.08, peak: 0.2 * gain, filter: 'bandpass', freq: 500 + Math.random() * 1900, q: 2.6 });
        }
        break;
      }
      case 'woodBreak': {
        for (let i = 0; i < 3; i++) this.noise({ when: i * 0.045, dur: 0.06, peak: 0.36 * gain, filter: 'bandpass', freq: 1150 - i * 230, q: 3 });
        this.noise({ dur: 0.36, peak: 0.2 * gain, filter: 'lowpass', freq: 720, sweepTo: 180 });
        break;
      }
      case 'boulderBreak': {
        this.noise({ dur: 0.12, peak: 0.5 * gain, filter: 'highpass', freq: 2200 });
        this.noise({ dur: 0.5, peak: 0.36 * gain, filter: 'bandpass', freq: 900, q: 1, sweepTo: 240 });
        this.tone({ freq: 120, type: 'triangle', a: 0.002, d: 0.3, peak: 0.3 * gain, slide: 45 });
        break;
      }
      case 'slash': {
        this.noise({ dur: 0.22, peak: 0.3 * gain, filter: 'bandpass', freq: 4200, q: 2.2, sweepTo: 700 });
        [NOTE(24), NOTE(31)].forEach((f, i) => this.tone({ freq: f, type: 'triangle', a: 0.001, d: 0.25 - i * 0.08, peak: 0.09 * gain, slide: f * 0.6 }));
        break;
      }
      case 'pashupataHum': {
        this.tone({ freq: 62, type: 'sawtooth', a: 0.08, d: 0.42, peak: 0.15 * gain, slide: 95 });
        this.tone({ freq: NOTE(19), type: 'sine', a: 0.05, d: 0.36, peak: 0.05 * gain, slide: NOTE(24) });
        this.noise({ dur: 0.4, peak: 0.1 * gain, filter: 'bandpass', freq: 1800, q: 4, sweepTo: 3200 });
        break;
      }
      case 'brahmashira': {
        this.tone({ freq: 34, type: 'sawtooth', a: 0.05, d: 3.0, peak: 0.42 * gain, slide: 16 });
        this.noise({ dur: 3.0, peak: 0.34 * gain, filter: 'lowpass', freq: 260, q: 0.8, sweepTo: 40 });
        this.tone({ freq: NOTE(6), type: 'sine', a: 1.0, d: 2.4, peak: 0.12 * gain, slide: NOTE(0), detune: -14 });
        break;
      }
      case 'voidGaze': {
        // the sky opens its eyes: sub drone, dissonant choir of dread, cold rising air
        [NOTE(-12), NOTE(-11), NOTE(-6), NOTE(1)].forEach((f, i) => {
          this.tone({ freq: f, type: i < 2 ? 'sawtooth' : 'triangle', a: 0.6, d: 3.4, peak: (i < 2 ? 0.16 : 0.07) * gain, detune: (i - 1.5) * 13, slide: f * (i % 2 ? 1.03 : 0.97) });
          this.tone({ freq: f * 2, type: 'sine', a: 0.9, d: 3.0, peak: 0.04 * gain, detune: 21, dest: this.reverb });
        });
        this.tone({ freq: 41, type: 'sine', a: 0.05, d: 3.6, peak: 0.34 * gain, slide: 22, when: 0.2 });
        this.noise({ dur: 3.4, peak: 0.2 * gain, filter: 'bandpass', freq: 180, q: 2.2, sweepTo: 1400, when: 0.1 });
        this.noise({ dur: 2.6, peak: 0.12 * gain, filter: 'highpass', freq: 3200, sweepTo: 7000, when: 0.5 });
        [NOTE(25), NOTE(26), NOTE(31)].forEach((f, i) => this.tone({ freq: f, type: 'sine', a: 1.2, d: 2.4, peak: 0.035 * gain, slide: f * 0.94, detune: i * 17, when: 0.4 + i * 0.25, dest: this.reverb }));
        break;
      }
      case 'abyssRoar': {
        // a void opens its maw: growl from below with a rushing suck of air
        this.tone({ freq: 74, type: 'sawtooth', a: 0.02, d: 1.3, peak: 0.34 * gain, slide: 30 });
        this.tone({ freq: 37, type: 'square', a: 0.03, d: 1.5, peak: 0.2 * gain, slide: 20, detune: -9 });
        this.noise({ dur: 1.1, peak: 0.34 * gain, filter: 'bandpass', freq: 140, q: 1.6, sweepTo: 1100 });
        this.noise({ dur: 0.9, peak: 0.2 * gain, filter: 'lowpass', freq: 700, sweepTo: 80, when: 0.15 });
        break;
      }
      case 'quake': {
        // earthquake: rolling sub-bass rumble with cracking rock all around
        const t0 = this.now;
        const o = this.ctx.createOscillator(); o.type = 'sine';
        o.frequency.setValueAtTime(48, t0);
        o.frequency.exponentialRampToValueAtTime(25, t0 + 2.1);
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(0.5 * gain, t0 + 0.07);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + 2.6);
        o.connect(g).connect(this.sfxGain); o.start(t0); o.stop(t0 + 2.7);
        this.noise({ dur: 2.4, peak: 0.34 * gain, filter: 'lowpass', freq: 170, q: 0.7, sweepTo: 46, when: 0.02 });
        this.noise({ dur: 1.8, peak: 0.2 * gain, filter: 'bandpass', freq: 900, q: 0.8, sweepTo: 210, when: 0.05 });
        for (let i = 0; i < 9; i++) {
          this.noise({ when: 0.04 + i * 0.19 + Math.random() * 0.08, dur: 0.06 + Math.random() * 0.06, peak: (0.16 + Math.random() * 0.14) * gain, filter: 'bandpass', freq: 600 + Math.random() * 1600, q: 3 });
        }
        this.noise({ dur: 1.1, peak: 0.28 * gain, filter: 'lowpass', freq: 420, sweepTo: 90, when: 0.25, dest: this.reverb });
        break;
      }
      case 'voidScream': {
        // the end of the world: twisting scream, titanic sub drop, dissonant bells in the reverb
        [NOTE(18), NOTE(19), NOTE(24), NOTE(25), NOTE(30)].forEach((f, i) => {
          this.tone({ freq: f * 2, type: 'sawtooth', a: 0.04, d: 2.4, peak: 0.07 * gain, slide: f * 0.55, detune: (i - 2) * 19, when: i * 0.02, dest: this.reverb });
        });
        this.tone({ freq: 120, type: 'sawtooth', a: 0.01, d: 3.2, peak: 0.42 * gain, slide: 19 });
        this.tone({ freq: 44, type: 'sine', a: 0.01, d: 3.6, peak: 0.6 * gain, slide: 14 });
        this.noise({ dur: 0.35, peak: 0.55 * gain, filter: 'highpass', freq: 2600, sweepTo: 5200 });
        this.noise({ dur: 3.2, peak: 0.5 * gain, filter: 'lowpass', freq: 900, sweepTo: 35, q: 0.6, when: 0.02 });
        this.noise({ dur: 2.8, peak: 0.22 * gain, filter: 'bandpass', freq: 2000, q: 1.2, sweepTo: 300, when: 0.1, dest: this.reverb });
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

  setVolume(v) {
    const vol = Math.max(0, Math.min(1, Number(v)));
    if (!Number.isFinite(vol)) return;
    this.volume = vol;
    if (this.master) this.master.gain.value = vol;
    try { window.localStorage?.setItem('astra_vol', String(vol)); } catch { /* ignore */ }
  }

  resume() { this.ctx?.resume?.(); }
}
