// Procedural attack soundscape. No samples, asset downloads or external audio.
// Each voice owns its nodes, envelope and HRTF panner; one shared noise buffer
// and generated stereo impulse keep mobile allocation bounded.
const SHAPES = {
  agni: [68, 2200, 180, 1.5, 7, 'lowpass'],
  varuna: [105, 420, 2400, 1.3, 2.4, 'bandpass'],
  vayu: [82, 240, 1700, 1.6, 0.7, 'bandpass'],
  naga: [135, 5600, 1800, 1.1, 11, 'highpass'],
  gandharva: [174, 1700, 530, 1.8, 4.3, 'bandpass'],
  sammohana: [220, 2700, 360, 2.1, 0.45, 'bandpass'],
  indra: [56, 5800, 90, 1.8, 16, 'lowpass'],
  brahma: [42, 720, 48, 3.2, 1.2, 'lowpass'],
  rudra: [61, 3500, 120, 2.2, 8.5, 'lowpass'],
  anjalika: [92, 700, 4600, 1.7, 6.5, 'bandpass'],
  pashupata: [73, 800, 6400, 2.0, 3.2, 'bandpass'],
  brahmashira: [32, 410, 36, 4.2, 0.6, 'lowpass'],
};
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export class AttackAudio {
  constructor(ctx, destination) {
    this.ctx = ctx; this.voices = new Set();
    this.bus = ctx.createGain(); this.bus.gain.value = 0.48;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 25;
    this.bus.connect(hp).connect(destination);
    this.hp = hp;
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    let pink = 0;
    for (let i = 0; i < data.length; i++) { pink = pink * 0.965 + (Math.random() * 2 - 1) * 0.25; data[i] = pink; }
    const ir = ctx.createBuffer(2, Math.floor(ctx.sampleRate * 2.2), ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3.1) * (i > ctx.sampleRate * 0.018 ? 0.45 : 0.08);
    }
    this.reverb = ctx.createConvolver(); this.reverb.buffer = ir;
    this.wet = ctx.createGain(); this.wet.gain.value = 0.16;
    this.reverb.connect(this.wet).connect(this.bus);
  }

  listener(camera) {
    const l = this.ctx.listener, p = camera.position;
    // Matrix columns avoid per-frame THREE allocations; forward is local -Z.
    camera.updateMatrixWorld(); const m = camera.matrixWorld.elements;
    const t = this.ctx.currentTime;
    if (l.positionX) {
      for (const [param, v] of [[l.positionX, p.x], [l.positionY, p.y], [l.positionZ, p.z],
        [l.forwardX, -m[8]], [l.forwardY, -m[9]], [l.forwardZ, -m[10]], [l.upX, m[4]], [l.upY, m[5]], [l.upZ, m[6]]]) param.setTargetAtTime(v, t, 0.015);
    } else { l.setPosition(p.x, p.y, p.z); l.setOrientation(-m[8], -m[9], -m[10], m[4], m[5], m[6]); }
  }

  _voice(position, lifetime = 2) {
    if (this.ctx.state !== 'running') return null;
    if (this.voices.size >= 24) this.voices.values().next().value.stop();
    const c = this.ctx;
    const input = c.createGain(), panner = c.createPanner();
    panner.panningModel = 'HRTF'; panner.distanceModel = 'inverse';
    panner.refDistance = 5; panner.maxDistance = 160; panner.rolloffFactor = 1.15;
    const send = c.createGain(); send.gain.value = 0.28;
    input.connect(panner); panner.connect(this.bus); panner.connect(send).connect(this.reverb);
    const nodes = [input, panner, send], sources = [];
    let stopped = false;
    const voice = {
      input, nodes, sources,
      move: (p) => {
        if (!p) return;
        const t = c.currentTime;
        if (panner.positionX) { panner.positionX.setTargetAtTime(p.x, t, 0.025); panner.positionY.setTargetAtTime(p.y, t, 0.025); panner.positionZ.setTargetAtTime(p.z, t, 0.025); }
        else panner.setPosition(p.x, p.y, p.z);
      },
      stop: () => {
        if (stopped) return; stopped = true;
        for (const s of sources) { try { s.stop(); } catch { /* already ended */ } }
        for (const n of nodes) n.disconnect();
        this.voices.delete(voice);
      },
    };
    // A silent scheduled source performs cleanup without JS timers, including
    // while the page is backgrounded. AudioContext.close() stops everything.
    const clock = c.createBufferSource(); clock.buffer = c.createBuffer(1, 1, c.sampleRate);
    const silent = c.createGain(); silent.gain.value = 0;
    clock.loop = true; clock.connect(silent).connect(this.bus);
    nodes.push(clock, silent); sources.push(clock);
    clock.onended = voice.stop; clock.start(); clock.stop(c.currentTime + lifetime + 0.08);
    voice.move(position); this.voices.add(voice);
    return voice;
  }

  _layer(v, { noise = false, freq = 70, to = freq, duration = 0.8, attack = 0.012, gain = 0.15, when = 0,
    filter = 'lowpass', cutoff = 1800, end = 100, q = 0.7, wave = 'sine', tremolo = 0 }) {
    const c = this.ctx, t = c.currentTime + when;
    const s = noise ? c.createBufferSource() : c.createOscillator();
    if (noise) { s.buffer = this.noise; s.loop = true; s.playbackRate.value = 0.7 + Math.random() * 0.4; }
    else { s.type = wave; s.frequency.setValueAtTime(freq, t); s.frequency.exponentialRampToValueAtTime(Math.max(28, to), t + duration); }
    const f = c.createBiquadFilter(); f.type = filter; f.Q.value = q;
    f.frequency.setValueAtTime(cutoff, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, end), t + duration);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(attack + 0.01, duration));
    const modulation = c.createGain(); modulation.gain.value = tremolo ? .82 : 1;
    s.connect(f).connect(g).connect(modulation).connect(v.input);
    v.nodes.push(modulation);
    v.nodes.push(s, f, g); v.sources.push(s);
    if (tremolo) {
      const lfo = c.createOscillator(), depth = c.createGain(); lfo.frequency.value = tremolo;
      depth.gain.value = .18; lfo.connect(depth).connect(modulation.gain);
      lfo.start(t); lfo.stop(t + duration); v.nodes.push(lfo, depth); v.sources.push(lfo);
    }
    s.start(t); s.stop(t + duration + 0.03);
    return { source: s, filter: f, gain: g };
  }

  play({ type = 'impact', astra = 'agni', position, power = 1, duration = 1 } = {}) {
    // Several visual layers can describe the same landing in one simulation tick.
    if (type === 'impact' && position) {
      const t = this.ctx.currentTime, key = astra + ':' + Math.round(position.x / 2) + ':' + Math.round(position.z / 2);
      this.impacts ||= new Map();
      if (t - (this.impacts.get(key) ?? -10) < .08) return null;
      this.impacts.set(key, t);
      if (this.impacts.size > 64) for (const [k, time] of this.impacts) if (t - time > 1) this.impacts.delete(k);
    }
    const shape = SHAPES[astra] || SHAPES.agni;
    const [sub, from, to, decay, rate, filter] = shape;
    const p = clamp(power, 0.15, 1.5);
    const life = type === 'vortex' ? clamp(duration, 0.3, 5) : type === 'flight' || type === 'charge' || type === 'draw' ? 5 : decay;
    const v = this._voice(position, life + 0.5); if (!v) return null;
    const layer = (x) => this._layer(v, x);
    if (type === 'vortex') {
      layer({ freq: sub * 2, to: 28, duration: life, gain: 0.30 * p, cutoff: 360, end: 80, tremolo: rate });
      layer({ freq: sub * 3.02, to: sub * 1.4, duration: life, gain: 0.10 * p, wave: 'triangle', cutoff: 280, end: 80 });
      layer({ noise: true, duration: life, gain: 0.35 * p, attack: 0.12, filter: 'lowpass', cutoff: 900, end: 55, tremolo: 1.8 });
      // The descending resonant rush gives the impression of matter approaching
      // and crossing the listener, without inaudible/infrasonic gain boosts.
      layer({ noise: true, duration: life, gain: 0.18 * p, attack: 0.2, filter: 'bandpass', cutoff: 1400, end: 110, q: 2.5 });
    } else if (type === 'draw' || type === 'charge') {
      const a = layer({ noise: true, duration: life, attack: 0.4, gain: 0.10, filter: 'bandpass', cutoff: 230, end: from, q: 5, tremolo: rate });
      const b = layer({ freq: type === 'draw' ? 76 : sub, to: sub * 3, duration: life, attack: 0.8, gain: 0.06, wave: 'triangle', cutoff: 950, end: 2200 });
      v.level = (k) => { if (b.source.frequency) b.source.frequency.setTargetAtTime(sub * (1 + clamp(k, 0, 1) * 2), this.ctx.currentTime, 0.06); a.filter.frequency.setTargetAtTime(240 + clamp(k, 0, 1) * from, this.ctx.currentTime, 0.06); };
    } else if (type === 'flight') {
      layer({ noise: true, duration: life, attack: 0.08, gain: 0.08 * p, filter: 'bandpass', cutoff: 3600, end: 900, q: 3.8 });
      layer({ freq: 1300, to: 380, duration: life, gain: 0.018, cutoff: 2100, end: 800 });
    } else if (type === 'release') {
      layer({ noise: true, duration: 0.06, gain: 0.35 * p, filter: 'highpass', cutoff: 1600, end: 4000 });
      for (const r of [1, 2.73, 4.1]) layer({ freq: 195 * r, to: 95 * r, duration: 0.24 / Math.sqrt(r), gain: 0.13 * p / r, wave: 'triangle', cutoff: 5200, end: 700 });
    } else {
      const impact = type === 'impact';
      layer({ noise: true, duration: impact ? 0.07 : 0.18, gain: 0.23 * p, filter: 'highpass', cutoff: from, end: to });
      layer({ freq: sub * (impact ? 2 : 1), to: sub * 0.6, duration: decay * 0.65, gain: 0.25 * p, cutoff: 420, end: 80 });
      layer({ noise: true, duration: decay, gain: 0.3 * p, filter, cutoff: from, end: to, tremolo: rate });
      // Inharmonic body resonances distinguish water/illusions/stun/serpent,
      // while low filtered layers keep fire/thunder/void physical rather than beeps.
      for (const [r, gain] of [[1.71, 0.06], [2.93, 0.035]]) layer({ freq: sub * r, to: sub * r * 0.73, duration: decay * 0.7, gain: gain * p, wave: 'triangle', cutoff: from, end: to });
      if (impact) for (let i = 0; i < 4; i++) layer({ noise: true, when: 0.08 + i * 0.07, duration: 0.045, gain: 0.10 * p / (i + 1), filter: 'bandpass', cutoff: 2200 - i * 310, end: 700, q: 2 });
      if (astra === 'agni' || astra === 'anjalika' || astra === 'brahmashira') layer({ noise: true, when: 0.1, duration: Math.min(3, decay), gain: 0.09, filter: 'highpass', cutoff: 1800, end: 900, tremolo: 13 });
    }
    return v;
  }

  stop() { for (const v of [...this.voices]) v.stop(); }
  dispose() { this.stop(); this.bus.disconnect(); this.hp.disconnect(); this.reverb.disconnect(); this.wet.disconnect(); }
}
