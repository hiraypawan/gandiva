// Procedural AudioEngine: every sound is synthesised with Web Audio.
// Sound effects only: astra casts/impacts, weapons, movement, UI, conch/gong
// cues and short-lived field ambience. Background music was removed.

import { AttackAudio } from './attacks.js';

const NOTE = (semi) => 220 * Math.pow(2, semi / 12);

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.musicGain = null;
    this.sfxGain = null;
    this.intensity = 0;
    this._musicTimer = null;
    this._drone = null;
    this._amb = {};
    this._ambWant = {};
    this._ambState = {};
    this.enabled = true;
    this.volume = 0.8; this.muted = false;
    try { const v = Number(localStorage.getItem('astra_vol')); if (localStorage.getItem('astra_vol') !== null && Number.isFinite(v)) this.volume = Math.max(0, Math.min(1, v)); this.muted = localStorage.getItem('astra_muted') === 'true'; } catch {}
  }

  init() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : this.volume;
    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -18; comp.knee.value = 20; comp.ratio.value = 4;
    this.master.connect(comp).connect(this.ctx.destination);

    this.sfxGain = this.ctx.createGain(); this.sfxGain.gain.value = 0.9; this.sfxGain.connect(this.master);
    // Background music is deliberately removed: this gain exists only so legacy
    // routing stays harmless and is always kept silent.
    this.musicGain = this.ctx.createGain(); this.musicGain.gain.value = 0; this.musicGain.connect(this.master);

    // reverb (convolver with generated impulse: a temple courtyard)
    this.reverb = this.ctx.createConvolver();
    this.reverb.buffer = this.makeImpulse(2.8, 2.4);
    this.reverbGain = this.ctx.createGain(); this.reverbGain.gain.value = 0.32;
    this.reverb.connect(this.reverbGain).connect(this.master);

    this.attacks = new AttackAudio(this.ctx, this.sfxGain);
    // If the OS/browser suspends the context (call, app switch, heavy load),
    // any next tap or key wakes it again instead of leaving the game silent.
    const wake = () => {
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('pointerdown', wake, { passive: true });
      window.addEventListener('touchstart', wake, { passive: true });
      window.addEventListener('keydown', wake, { passive: true });
      document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });
    }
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
    o.onended = () => { o.disconnect(); g.disconnect(); };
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
    src.onended = () => { src.disconnect(); f.disconnect(); g.disconnect(); };
    src.start(t0); src.stop(t0 + dur + 0.05);
  }

  // ------------------------------------------------------------ ambience
  /** Background drone removed — kept as a no-op so callers stay valid. */
  startDrone() { /* background music removed */ }

  setIntensity(v) { this.intensity = Math.max(0, Math.min(1, v)); }

  /** There is no background music any more, so there is nothing to duck. */
  duck() { /* no music */ }

  _makeAmb(name) {
    const c = this.ctx;
    const src = c.createBufferSource(); src.buffer = this.attacks.noise; src.loop = true;
    const f = c.createBiquadFilter();
    const g = c.createGain(); g.gain.value = 0;
    if (name === 'fire') { f.type = 'lowpass'; f.frequency.value = 480; f.Q.value = 0.9; src.playbackRate.value = 0.7; }
    else if (name === 'water') { f.type = 'bandpass'; f.frequency.value = 1400; f.Q.value = 0.6; src.playbackRate.value = 1.35; }
    else { f.type = 'bandpass'; f.frequency.value = 430; f.Q.value = 3.0; src.playbackRate.value = 0.5; }
    src.connect(f).connect(g).connect(this.sfxGain);
    src.start();
    const lfo = c.createOscillator();
    lfo.frequency.value = name === 'fire' ? 8.5 : name === 'water' ? 0.55 : 0.85;
    const lg = c.createGain(); lg.gain.value = 0;
    lfo.connect(lg).connect(g.gain); lfo.start();
    return { src, f, g, lfo, lg };
  }

  /** Looping field ambience (fire roar, running water, wind howl). Level 0..1.
   *  Callers must keep calling it while the field is alive; a loop that is not
   *  refreshed for ~0.8 s fades itself out in updateListener (no stuck loops). */
  ambient(name, level, position) {
    try { this._ambient(name, level, position); } catch { /* audio must never break the fight loop */ }
  }

  _ambient(name, level, _position) {
    if (!this.ctx || this.ctx.state !== 'running' || !this.attacks) return;
    const v = this._amb[name] || (this._amb[name] = this._makeAmb(name));
    const t = this.now;
    const nowMs = performance.now();
    let lv = Math.max(0, Math.min(1, level));
    // hard 3 s cap: no field loop may drone longer than that (it rests 2 s before restarting)
    const st = this._ambState[name] || (this._ambState[name] = { start: 0, coolUntil: 0 });
    if (lv > 0.02) {
      if (nowMs < st.coolUntil) lv = 0;
      else {
        if (!st.start) st.start = nowMs;
        if (nowMs - st.start > 2800) { lv = 0; st.start = 0; st.coolUntil = nowMs + 2000; }
      }
    } else { st.start = 0; }
    const target = lv * (name === 'fire' ? 0.26 : name === 'water' ? 0.2 : 0.28);
    v.g.gain.setTargetAtTime(target, t, lv > 0.02 ? 0.25 : 0.12);
    v.lg.gain.setTargetAtTime(target * 0.35, t, lv > 0.02 ? 0.25 : 0.12);
    if (name === 'wind') v.f.frequency.setTargetAtTime(340 + 340 * lv, t, 0.4);
    if (lv > 0.02) this._ambWant[name] = { lv, t: nowMs };
    else { this._ambWant[name] = { lv: 0, t: -1e9 }; v.g.gain.setTargetAtTime(0.0001, t, 0.1); v.lg.gain.setTargetAtTime(0.0001, t, 0.1); }
  }

  /** Fade out any ambience whose owner stopped refreshing it (prevents loops). */
  tickAmbience(nowMs = performance.now()) {
    if (!this.ctx || this.ctx.state !== 'running' || !this.attacks) return;
    const t = this.now;
    for (const name in this._amb) {
      const want = this._ambWant[name];
      if (!want || want.lv <= 0.02) continue;
      if (nowMs - want.t > 450) {
        const v = this._amb[name];
        v.g.gain.setTargetAtTime(0.0001, t, 0.16);
        v.lg.gain.setTargetAtTime(0.0001, t, 0.16);
        want.lv = 0;
        want.t = -1e9;
      }
    }
  }

  stopMusic() {
    if (this._drone) { try { this._drone.lfo?.stop?.(this.now); } catch { /* ok */ } for (const o of this._drone.oscs) try { o.stop?.(this.now); } catch { /* ok */ } this._drone.drone?.disconnect?.(); } this._drone = null;
    this.musicGain?.gain?.setValueAtTime(0, this.now);
  }

  // Old attack/void/chant/element placeholder bank removed. Gameplay now emits
  // semantic, world-positioned attack events to the new layered soundscape.
  attack(event) {
    // wake a context the OS suspended (call, app switch, heavy load)
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    // Never let an audio scheduling error escape into the arena update loop.
    try { return this.attacks?.play(event); } catch (err) {
      if (!this._attackErr) { this._attackErr = true; console.warn('[audio] attack failed', err); }
      return null;
    }
  }
  updateListener(camera) { this.attacks?.listener(camera); this.tickAmbience(); }
  stopEffects() { this.attacks?.stop(); for (const k in this._amb) { try { this._amb[k].g.gain.setTargetAtTime(0, this.now, 0.05); } catch { /* ok */ } } }
  suspend() { this.stopEffects(); this.ctx?.suspend?.().catch(() => {}); }
  dispose() { this.attacks?.dispose(); this.stopMusic(); for (const k in this._amb) { try { this._amb[k].src.stop(); this._amb[k].lfo.stop(); } catch { /* ok */ } } this.ctx?.close?.().catch(() => {}); }
  setMuted(v) { this.muted = !!v; if (this.master) this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.now, 0.02); try { localStorage.setItem('astra_muted', String(this.muted)); } catch {} }

  // Non-attack UI, locomotion and music cues remain intentionally restrained.
  sfx(name, opts = {}) {
    if (!this.ctx || !this.enabled || this.ctx.state !== 'running') return;
    const gain = Math.min(1, opts.gain ?? 1);
    if (name === 'ui' || name === 'select') this.tone({ freq: name === 'ui' ? 660 : 880, d: 0.07, peak: 0.025 * gain });
    else if (name === 'step' || name === 'land' || name === 'jump' || name === 'dodge') this.noise({ dur: name === 'step' ? 0.08 : 0.18, peak: 0.09 * gain, filter: 'lowpass', freq: 700, sweepTo: 180 });
    else if (name === 'hurt' || name === 'parry' || name === 'parryReady') this.noise({ dur: 0.12, peak: 0.10 * gain, filter: 'bandpass', freq: name === 'hurt' ? 450 : 2400 });
    else if (name === 'ignite') { this.noise({ dur: 0.5, peak: 0.10 * gain, filter: 'lowpass', freq: 300, sweepTo: 1600 }); this.noise({ when: 0.05, dur: 0.14, peak: 0.06 * gain, filter: 'bandpass', freq: 2600, q: 3 }); }
    else if (name === 'splash') { this.noise({ dur: 0.35, peak: 0.11 * gain, filter: 'bandpass', freq: 1700, sweepTo: 500, q: 1.1 }); }
    else if (name === 'wind') { this.noise({ dur: 0.5, peak: 0.09 * gain, filter: 'bandpass', freq: 520, sweepTo: 1300, q: 3.4 }); }
    else if (name === 'victory' || name === 'defeat' || name === 'conch' || name === 'gong') {
      const notes = name === 'defeat' ? [7, 3, 0] : [0, 7, 12];
      notes.forEach((n, i) => this.tone({ freq: NOTE(n), d: 0.7, a: 0.04, peak: 0.13 * gain, when: i * 0.1 }));
      if (name === 'conch') this.noise({ dur: 0.9, a: 0.08, peak: 0.1 * gain, filter: 'bandpass', freq: 520, q: 1.6, sweepTo: 760 });
    }
  }

  // ------------------------------------------------------- combat music
  /** Background combat music removed: the old drum/melody sequencer is a no-op. */
  tickMusic() { /* background music removed */ }

  setVolume(v) {
    const vol = Math.max(0, Math.min(1, Number(v)));
    if (!Number.isFinite(vol)) return;
    this.volume = vol;
    if (this.master) this.master.gain.setTargetAtTime(this.muted ? 0 : vol, this.now, 0.02);
    try { window.localStorage?.setItem('astra_vol', String(vol)); } catch { /* ignore */ }
  }

  resume() { if (!this.ctx || this.ctx.state === 'closed') return; this.ctx.resume().catch(() => {}); }
}
