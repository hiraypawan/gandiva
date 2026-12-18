// Procedural astra soundscape. No samples, no downloads, no asset pipeline.
//
// Every astra owns a physical voice: a transient crack, a tuned body, a sub-bass
// boom, inharmonic resonances and a long convolution tail — plus a signature
// texture chosen to match the weapon's name (Agneyastra burns and crackles,
// Varunastra crashes like surf, Aindrastra cracks like thunder, Nagastra hisses,
// Gandharvastra rings like bells, Pashupatastra sings like a drawn blade,
// Brahmastra/Brahmashira open into a cold void).
//
// One shared noise buffer and one generated impulse keep allocation bounded.
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rand = (a, b) => a + Math.random() * (b - a);

// sub: lowest boom (Hz) · body: mid resonance · air: noise band centre ·
// long: tail seconds · texture: signature layer · gain: overall weight.
const ASTRA = {
  agni: { sub: 58, body: 184, air: 2400, long: 2.2, texture: 'fire', gain: 1.05 },
  varuna: { sub: 84, body: 320, air: 1300, long: 2.4, texture: 'water', gain: 1.0 },
  vayu: { sub: 72, body: 420, air: 2900, long: 2.0, texture: 'wind', gain: 0.92 },
  naga: { sub: 96, body: 520, air: 5200, long: 1.8, texture: 'hiss', gain: 0.95 },
  gandharva: { sub: 110, body: 700, air: 2500, long: 2.6, texture: 'chime', gain: 0.82 },
  sammohana: { sub: 120, body: 480, air: 3000, long: 2.7, texture: 'hush', gain: 0.78 },
  indra: { sub: 44, body: 260, air: 6000, long: 2.9, texture: 'thunder', gain: 1.3 },
  brahma: { sub: 34, body: 150, air: 700, long: 3.7, texture: 'void', gain: 1.0 },
  rudra: { sub: 48, body: 300, air: 3600, long: 3.1, texture: 'storm', gain: 1.25 },
  anjalika: { sub: 52, body: 240, air: 5200, long: 2.6, texture: 'arrow', gain: 1.2 },
  pashupata: { sub: 46, body: 220, air: 6800, long: 2.9, texture: 'slash', gain: 1.2 },
  brahmashira: { sub: 28, body: 120, air: 480, long: 4.5, texture: 'abyss', gain: 1.05 },
};

export class AttackAudio {
  constructor(ctx, destination) {
    this.ctx = ctx; this.voices = new Set();
    this.bus = ctx.createGain(); this.bus.gain.value = 0.5;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 24;
    this.bus.connect(hp).connect(destination);
    this.hp = hp;

    // Pink-ish noise bed reused by every noise layer (3 s loop, no per-cast alloc).
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    let pink = 0;
    for (let i = 0; i < data.length; i++) { pink = pink * 0.965 + (Math.random() * 2 - 1) * 0.25; data[i] = pink; }

    // Stereo impulse: 18 ms pre-delay, decaying diffuse tail — a big open field.
    const ir = ctx.createBuffer(2, Math.floor(ctx.sampleRate * 2.6), ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      const pre = Math.floor(ctx.sampleRate * 0.018);
      for (let i = 0; i < d.length; i++) {
        const k = i / d.length;
        d[i] = (Math.random() * 2 - 1) * Math.pow(1 - k, 2.7) * (i > pre ? 0.5 : 0.06);
      }
    }
    this.reverb = ctx.createConvolver(); this.reverb.buffer = ir;
    this.wet = ctx.createGain(); this.wet.gain.value = 0.2;
    this.reverb.connect(this.wet).connect(this.bus);

    // One tanh curve shared by every distortion insert.
    const n = 1024; this._curve = new Float32Array(n);
    for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; this._curve[i] = Math.tanh(x * 3.2); }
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

  _voice(position, lifetime = 2, maxLayers = 28) {
    if (this.ctx.state !== 'running') return null;
    if (this.voices.size >= 16) this.voices.values().next().value.stop();
    const c = this.ctx;
    const input = c.createGain(), panner = c.createPanner();
    // equalpower is much cheaper than HRTF and never glitches on mobile Safari
    panner.panningModel = 'equalpower'; panner.distanceModel = 'inverse';
    panner.refDistance = 9; panner.maxDistance = 190; panner.rolloffFactor = 0.85;
    const send = c.createGain(); send.gain.value = 0.3;
    input.connect(panner); panner.connect(this.bus); panner.connect(send).connect(this.reverb);
    const nodes = [input, panner, send], sources = [];
    let stopped = false;
    const voice = {
      input, nodes, sources,
      life: lifetime, maxDur: Math.max(0.1, lifetime - 0.1),
      maxLayers, layers: 0,
      move: (p) => {
        if (!p) return;
        const t = c.currentTime;
        if (panner.positionX) { panner.positionX.setTargetAtTime(p.x, t, 0.025); panner.positionY.setTargetAtTime(p.y, t, 0.025); panner.positionZ.setTargetAtTime(p.z, t, 0.025); }
        else panner.setPosition(p.x, p.y, p.z);
      },
      stop: () => {
        if (stopped) return; stopped = true;
        for (const s of sources) { try { s.stop(); } catch { /* already ended */ } }
        for (const n of nodes) { try { n.disconnect(); } catch { /* disconnected */ } }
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

  /** One oscillator or noise layer with its own filter, envelope and optional
   *  tremolo / drive. Every voice has a hard layer budget so a cast can never
   *  flood the Web Audio graph (brahmashira used to create ~3000 nodes at once,
   *  which kills audio on mobile). */
  _layer(v, { noise = false, freq = 70, to = freq, duration = 0.8, attack = 0.01, gain = 0.15, when = 0,
    filter = 'lowpass', cutoff = 1800, end = cutoff, q = 0.7, wave = 'sine', tremolo = 0, drive = 0, detune = 0, rate = 1 } = {}) {
    if ((v.layers || 0) >= (v.maxLayers ?? 28)) return null;
    v.layers = (v.layers || 0) + 1;
    const c = this.ctx;
    const maxD = v.maxDur ?? 99;
    when = Math.min(Math.max(0, when), Math.max(0, maxD - 0.05));
    duration = Math.max(0.02, Math.min(duration, maxD - when));
    attack = Math.min(attack, Math.max(0.004, duration * 0.6));
    const t = c.currentTime + when;
    const s = noise ? c.createBufferSource() : c.createOscillator();
    if (noise) { s.buffer = this.noise; s.loop = true; s.playbackRate.value = rate * (0.75 + Math.random() * 0.5); }
    else {
      s.type = wave; s.detune.value = detune;
      s.frequency.setValueAtTime(Math.max(12, freq), t);
      s.frequency.exponentialRampToValueAtTime(Math.max(12, to), t + duration);
    }
    const f = c.createBiquadFilter(); f.type = filter; f.Q.value = q;
    f.frequency.setValueAtTime(Math.max(30, cutoff), t);
    f.frequency.exponentialRampToValueAtTime(Math.max(30, end), t + duration);
    const g = c.createGain();
    const peak = Math.max(0.0002, gain);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + Math.max(0.004, attack));
    g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(attack + 0.02, duration));

    s.connect(f); f.connect(g);
    v.nodes.push(s, f, g);
    if (!noise) v.sources.push(s);
    let out = g;
    if (drive > 0) {
      const ws = c.createWaveShaper(); ws.curve = this._curve; ws.oversample = '2x';
      const pre = c.createGain(); pre.gain.value = drive;
      out.connect(pre).connect(ws);
      v.nodes.push(pre, ws);
      out = ws;
    }
    if (tremolo) {
      const modulation = c.createGain(); modulation.gain.value = 0.8;
      out.connect(modulation);
      const lfo = c.createOscillator(), depth = c.createGain();
      lfo.frequency.value = tremolo; depth.gain.value = 0.22;
      lfo.connect(depth).connect(modulation.gain);
      lfo.start(t); lfo.stop(t + duration + 0.05);
      v.nodes.push(modulation, lfo, depth); v.sources.push(lfo);
      out = modulation;
    }
    out.connect(v.input);
    s.start(t); s.stop(t + duration + 0.04);
    return { source: s, filter: f, gain: g };
  }

  /** Several inharmonic partials ringing together — bells, blades, metal. */
  _bell(v, { base = 660, dur = 1.4, gain = 0.1, when = 0, partials = [1, 2.76, 5.4, 8.9], spread = 1.004 } = {}) {
    for (let i = 0; i < partials.length; i++) {
      const r = partials[i] * (i ? spread : 1);
      const g = gain / (1 + i * 1.7);
      const d = dur / (1 + i * 0.55);
      this._layer(v, { freq: base * r, to: base * r * 0.995, duration: d, attack: 0.004, gain: g, wave: 'sine', cutoff: base * r * 3, end: base * r * 1.2, when });
    }
  }

  /** Long rumbling tail for astras 8-= (brahma, rudra, anjalika, pashupata,
   *  brahmashira): keeps the voice audible for the 5-6 s of its animation.
   *  The voice lifetime cuts everything at 6 s. */
  _tail(v, L, { p = 1, sub = 50, when = 1.6, dur = 4.3, w = 1 } = {}) {
    L({ noise: true, when, duration: dur, attack: 0.9, gain: 0.26 * p * w, filter: 'lowpass', cutoff: 340, end: 46, tremolo: 2.1 });
    L({ freq: Math.max(44, sub * 1.5), to: 23, when: Math.max(0.1, when - 0.2), duration: dur + 0.3, attack: 0.7, gain: 0.24 * p * w, cutoff: 260, end: 38, drive: 1.3 });
    L({ noise: true, when: when + 0.9, duration: Math.max(0.8, dur - 0.9), attack: 0.7, gain: 0.15 * p * w, filter: 'bandpass', cutoff: 760, end: 190, q: 2.2, tremolo: 0.6 });
    L({ noise: true, when: when + 1.8, duration: Math.max(0.6, dur - 1.7), attack: 0.6, gain: 0.12 * p * w, filter: 'lowpass', cutoff: 220, end: 60, tremolo: 1.4 });
    this._bell(v, { base: Math.max(230, sub * 7), dur: Math.min(3.2, dur), when, gain: 0.06 * p * w, partials: [1, 1.37] });
  }

  /** Staggered fast noise pops — burning embers, snapping wood, debris. */
  _crackle(v, { count = 9, span = 0.9, start = 0.05, min = 1400, max = 4200, gain = 0.06, q = 3 } = {}) {
    for (let i = 0; i < count; i++) {
      const f = rand(min, max);
      this._layer(v, { noise: true, when: start + Math.random() * span, duration: rand(0.015, 0.05), attack: 0.002,
        gain: gain * rand(0.6, 1.2), filter: 'bandpass', cutoff: f, end: f * 0.5, q });
    }
  }

  play({ type = 'impact', astra = 'agni', position, power = 1, duration = 1, delay = 0, light = false } = {}) {
    // Several visual layers can describe the same landing in one simulation tick.
    if (type === 'impact' && position) {
      const t = this.ctx.currentTime, key = astra + ':' + Math.round(position.x / 2) + ':' + Math.round(position.z / 2);
      this.impacts ||= new Map();
      if (t - (this.impacts.get(key) ?? -10) < 0.08) return null;
      this.impacts.set(key, t);
      if (this.impacts.size > 64) for (const [k, time] of this.impacts) if (t - time > 1) this.impacts.delete(k);
    }
    const d = ASTRA[astra] || ASTRA.agni;
    // d.gain is the astra's overall weight; sky events fire far away from the
    // listener, so the panner would otherwise swallow them.
    const p = clamp(power, 0.15, 1.6) * (d.gain ?? 1)
      * ((type === 'vacuum' || type === 'voidBurst') ? 1.15 : type === 'cast' ? 1.6 : type === 'cyclone' ? 1.3 : 1);
    const pitch = rand(0.96, 1.05); // small per-cast variation so repeats never machine-gun
    const sub = d.sub * pitch, body = d.body * pitch;
    // Duration budgets: Astras 1-7 (agni..indra) never sound longer than 3 s.
    // Astras 8-= (brahma, rudra, anjalika, pashupata, brahmashira) ring for the
    // 5-6 s their animations last.
    const LONG = astra === 'brahma' || astra === 'rudra' || astra === 'anjalika' || astra === 'pashupata' || astra === 'brahmashira';
    const maxLife = LONG ? 6.0 : 3.0;
    let decay;
    if (type === 'vortex' || type === 'vacuum') decay = clamp(duration, 0.4, maxLife - 0.6);
    else if (type === 'voidBurst') decay = clamp(LONG ? Math.max(duration, 5.2) : duration, 1, maxLife - 0.6);
    else if (type === 'flight' || type === 'charge' || type === 'draw') decay = LONG ? 5.0 : Math.min(2.25, d.long * 0.9);
    else decay = d.long * (0.55 + 0.45 * p);
    if (LONG) decay = clamp(Math.max(decay, 5.2), 5.2, maxLife - 0.6);
    else decay = clamp(decay, 0.4, maxLife - 0.6);
    const life = Math.min(maxLife - 0.45, decay + 0.4);
    // Light voices are the extra rifts of Brahmashira: same character, a
    // fraction of the graph (keeps the whole cast inside mobile node budgets).
    const v = this._voice(position, Math.min(maxLife, life + 0.5), light ? 10 : 30);
    if (!v) return null;
    const L = (x) => this._layer(v, x);

    if (type === 'vortex' || type === 'vacuum') {
      // Horror of a black hole opening — built to be heard on phone and laptop
      // speakers too, not only as sub-bass: an audible rip as the sky tears, a
      // moaning mid growl, a reversed inhale, a wheezing vacuum howl, groaning
      // gong partials, eerie whistles and a slow heartbeat.
      const dur = Math.max(0.9, life);
      const abyss = astra === 'brahmashira';
      const w = p * (abyss ? 1.15 : 1.0);
      if (light) {
        // secondary rifts of Brahmashira: same voice, 6 layers
        L({ noise: true, duration: 0.35, attack: 0.004, gain: 0.4 * w, filter: 'bandpass', cutoff: 900, end: 3600, q: 1.6 });
        L({ freq: Math.max(120, sub * 3.6), to: Math.max(78, sub * 2.1), duration: dur, attack: 0.22, gain: 0.36 * w, wave: 'sawtooth', cutoff: 900, end: 260, drive: 2.6, detune: 9 });
        L({ noise: true, duration: dur * 0.9, attack: 0.3, gain: 0.32 * w, filter: 'bandpass', cutoff: 260, end: 1500, q: 2.2, tremolo: 0.7 });
        L({ noise: true, duration: dur, attack: 0.35, gain: 0.22 * w, filter: 'bandpass', cutoff: 520, end: 940, q: 7, tremolo: 0.45 });
        L({ freq: 84, to: 46, when: 0.1, duration: 0.42, attack: 0.006, gain: 0.22 * w, cutoff: 320, end: 70, drive: 1.4 });
        L({ noise: true, when: 1.0, duration: 2.3, attack: 0.6, gain: 0.18 * w, filter: 'lowpass', cutoff: 320, end: 50, tremolo: 1.8 });
        return v;
      }
      // 0) the sky tearing open: bright rip + soft thump so it is instantly heard
      L({ noise: true, duration: 0.42, attack: 0.004, gain: 0.34 * w, filter: 'bandpass', cutoff: 900, end: 4200, q: 1.6 });
      L({ noise: true, duration: 0.28, attack: 0.002, gain: 0.26 * w, filter: 'highpass', cutoff: 2600, end: 5200 });
      L({ freq: 150, to: 62, duration: 0.5, attack: 0.004, gain: 0.3 * w, cutoff: 520, end: 90, drive: 1.5 });
      // 1) audible vacuum moan (120–260 Hz saw pair) + deep sub weight that sinks
      L({ freq: Math.max(120, sub * 3.6), to: Math.max(78, sub * 2.1), duration: dur, attack: 0.22, gain: 0.32 * w, wave: 'sawtooth', cutoff: 900, end: 260, drive: 2.6, detune: 9 });
      L({ freq: Math.max(112, sub * 3.4), to: Math.max(72, sub * 2.0), duration: dur, attack: 0.3, gain: 0.24 * w, wave: 'sawtooth', cutoff: 760, end: 220, drive: 2.4, detune: -13 });
      L({ freq: sub * 2.6, to: 22, duration: dur, attack: 0.16, gain: 0.42 * w, cutoff: 320, end: 44, drive: 1.5 });
      // 2) reversed inhale: air and matter being sucked in (mid band, very audible)
      L({ noise: true, duration: dur * 0.95, attack: 0.35, gain: 0.36 * w, filter: 'bandpass', cutoff: 220, end: 1700, q: 2.2, tremolo: 0.7 });
      L({ noise: true, duration: dur, attack: 0.25, gain: 0.22 * w, filter: 'highpass', cutoff: 420, end: 3600 });
      // 3) vacuum howl: narrow whistling band sweeping up
      L({ noise: true, duration: dur, attack: 0.3, gain: 0.24 * w, filter: 'bandpass', cutoff: 520, end: 940, q: 7, tremolo: 0.45 });
      // 4) dissonant gongs — the temple bell stretched into space, mid register
      this._bell(v, { base: Math.max(240, sub * 8), dur: dur * 0.9, gain: 0.12 * w, partials: [1, 1.37, 2.09], spread: 1.012 });
      this._bell(v, { base: Math.max(240, sub * 8) * 1.03, dur: dur * 0.8, gain: 0.08 * w, partials: [1, 1.41], spread: 1.006, when: 0.22 });
      // 5) eerie whistles / distant cries falling in pitch
      for (let i = 0; i < 4; i++) {
        L({ noise: true, when: rand(0.08, dur * 0.75), duration: rand(0.28, 0.7), attack: 0.1, gain: 0.09 * w,
          filter: 'bandpass', cutoff: rand(1700, 4200), end: rand(320, 900), q: 9, tremolo: rand(3, 8) });
      }
      // 6) slow heartbeat pulse (four beats max: small speakers still hear it)
      const beats = Math.min(4, Math.max(1, Math.floor(dur / 0.5)));
      for (let i = 0; i < beats; i++) {
        L({ freq: 84, to: 46, when: i * 0.55, duration: 0.42, attack: 0.006, gain: 0.24 * w, cutoff: 320, end: 70, drive: 1.4 });
      }
      if (abyss) {
        // groans ahead of the detonation
        for (let i = 0; i < 3; i++) L({ freq: rand(105, 165), to: rand(62, 88), when: rand(0.1, dur * 0.6), duration: rand(0.9, 1.7), attack: 0.18, gain: 0.16 * w, wave: 'triangle', cutoff: 700, end: 180, drive: 2.2, detune: rand(-20, 20) });
        for (let i = 0; i < 2; i++) L({ freq: rand(120, 190), to: rand(58, 84), when: rand(2.0, 3.2), duration: rand(1.1, 1.8), attack: 0.3, gain: 0.14 * w, wave: 'triangle', cutoff: 620, end: 170, drive: 2.0, detune: rand(-22, 22) });
      }
      this._tail(v, L, { p: p * 0.75, sub, when: 1.7, dur: 4.2 });
      return v;
    }

    if (type === 'voidBurst') {
      // Detonation of a rift: audible air slam, tearing shockwave, sub collapse
      // and glassy shimmer — a horror blast, not a rumble you cannot hear.
      const dur = Math.max(1.6, life);
      const abyss = astra === 'brahmashira';
      const w = p * (abyss ? 1.25 : 1.0);
      if (light) {
        // secondary rift burst: 6 layers
        L({ noise: true, duration: 0.4, attack: 0.002, gain: 0.45 * w, filter: 'highpass', cutoff: 4800, end: 1000 });
        L({ noise: true, duration: 0.5, attack: 0.004, gain: 0.38 * w, filter: 'bandpass', cutoff: 1400, end: 400, q: 1.2 });
        L({ freq: Math.max(150, sub * 4.2), to: 28, duration: dur * 0.9, attack: 0.005, gain: 0.42 * w, cutoff: 420, end: 36, drive: 2.4 });
        L({ noise: true, duration: dur, attack: 0.02, gain: 0.3 * w, filter: 'lowpass', cutoff: 1600, end: 120, tremolo: 2.4 });
        this._bell(v, { base: Math.max(280, sub * 9), dur: 1.6, gain: 0.1 * w, partials: [1, 1.5, 2.66], spread: 1.009 });
        L({ noise: true, when: 1.1, duration: 2.2, attack: 0.5, gain: 0.16 * w, filter: 'lowpass', cutoff: 240, end: 55, tremolo: 1.5 });
        return v;
      }
      // 0) the snap: air slams back in (bright crack + mid slam)
      L({ noise: true, duration: 0.4, attack: 0.002, gain: 0.5 * w, filter: 'highpass', cutoff: 5200, end: 1100 });
      L({ noise: true, duration: 0.55, attack: 0.003, gain: 0.46 * w, filter: 'bandpass', cutoff: 1500, end: 420, q: 1.2 });
      L({ noise: true, duration: 0.95, attack: 0.1, gain: 0.3 * w, filter: 'highpass', cutoff: 420, end: 3200 });
      // 1) colossal sub drop that collapses to near silence
      L({ freq: Math.max(150, sub * 4.2), to: 26, duration: dur * 0.9, attack: 0.005, gain: 0.46 * w, cutoff: 420, end: 36, drive: 2.6 });
      L({ freq: Math.max(120, sub * 3.2), to: 40, duration: dur, attack: 0.02, gain: 0.28 * w, wave: 'sawtooth', cutoff: 340, end: 46, drive: 3.0, detune: 12 });
      // 2) tearing shockwave with rolling tail (broadband, audible)
      L({ noise: true, duration: dur, attack: 0.012, gain: 0.4 * w, filter: 'lowpass', cutoff: 2200, end: 140, tremolo: 2.6 });
      L({ noise: true, when: 0.1, duration: dur * 0.85, attack: 0.16, gain: 0.28 * w, filter: 'bandpass', cutoff: 420, end: 90, q: 1.2 });
      // 3) torn-metal gong and descending glassy partials
      this._bell(v, { base: Math.max(280, sub * 9), dur: dur * 0.85, gain: 0.13 * w, partials: [1, 1.5, 2.66], when: 0.03, spread: 1.009 });
      for (let i = 0; i < 4; i++) L({ freq: rand(4200, 8600), to: rand(220, 520), when: 0.02 + i * 0.08, duration: rand(0.7, 1.6), gain: 0.065 * w, wave: 'sine', cutoff: 8000, end: 700 });
      // 4) debris crackle + long collapsing tail
      this._crackle(v, { count: 8, span: dur * 0.6, start: 0.35, gain: 0.08 * w, min: 900, max: 4200 });
      this._tail(v, L, { p: p * 0.9, sub, when: 1.6, dur: 4.3 });
      return v;
    }

    if (type === 'draw' || type === 'charge') {
      // Tension: rising air + a tonal scoop that climbs with the charge level.
      const air = L({ noise: true, duration: life, attack: 0.35, gain: 0.1 * p, filter: 'bandpass', cutoff: 240, end: d.air * 0.5, q: 5, tremolo: 7 });
      const tone = L({ freq: sub, to: sub * 3.2, duration: life, attack: 0.7, gain: 0.07 * p, wave: 'triangle', cutoff: 900, end: 2600, tremolo: d.air > 2500 ? 9 : 0 });
      const ring = L({ freq: body, to: body * 1.6, duration: life, attack: 0.5, gain: 0.025 * p, wave: 'sawtooth', cutoff: 1600, end: 3200, drive: 1.2 });
      v.level = (k) => {
        const t = this.ctx.currentTime, c = clamp(k, 0, 1);
        tone.source.frequency.setTargetAtTime(sub * (1 + c * 2.6), t, 0.06);
        ring.source.frequency.setTargetAtTime(body * (1 + c * 1.1), t, 0.08);
        air.filter.frequency.setTargetAtTime(220 + c * d.air * 0.55, t, 0.06);
        air.gain.gain.setTargetAtTime((0.06 + c * 0.14) * p, t, 0.08);
      };
      return v;
    }

    if (type === 'flight') {
      // Doppler pass: bright air rushing past, with an astra-tinted whistle.
      L({ noise: true, duration: life, attack: 0.05, gain: 0.24 * p, filter: 'bandpass', cutoff: Math.min(6000, d.air), end: 800, q: 3.2 });
      L({ noise: true, when: life * 0.3, duration: life * 0.7, attack: 0.4, gain: 0.19 * p, filter: 'bandpass', cutoff: 1700, end: 900, q: 2.6, tremolo: 2.2 });
      L({ freq: 1500 * pitch, to: 380, duration: life, gain: 0.07 * p, cutoff: 2800, end: 700 });
      if (astra === 'anjalika') {
        L({ freq: 2600, to: 1100, duration: Math.min(0.9, life), gain: 0.12 * p, wave: 'sawtooth', cutoff: 5600, end: 1400, drive: 1.4 });
        L({ noise: true, when: life * 0.45, duration: life * 0.55, attack: 0.5, gain: 0.12 * p, filter: 'highpass', cutoff: 1800, end: 3600, tremolo: 9 });
      }
      return v;
    }

    if (type === 'splash') {
      // water crashing into ground: broadband surge, foam hiss, falling droplets
      const dur = clamp(0.9 + p * 0.7, 0.6, 2.2);
      L({ noise: true, duration: dur, attack: 0.05, gain: 0.34 * p, filter: 'bandpass', cutoff: 1500, end: 260, q: 0.9, tremolo: 1.6 });
      L({ noise: true, duration: 0.28, attack: 0.004, gain: 0.26 * p, filter: 'highpass', cutoff: 1800, end: 4200 });
      L({ noise: true, duration: dur * 1.2, attack: 0.12, gain: 0.16 * p, filter: 'bandpass', cutoff: 3200, end: 1400, q: 1.4 });
      L({ freq: 120, to: 62, duration: dur * 0.7, attack: 0.02, gain: 0.2 * p, cutoff: 300, end: 70 });
      for (let i = 0; i < 9; i++) {
        const f = rand(260, 780);
        L({ freq: f, to: f * rand(1.5, 2.4), duration: rand(0.06, 0.14), when: rand(0.05, dur * 0.7), gain: 0.03 * p, wave: 'sine', cutoff: 1800, end: 900 });
      }
      return v;
    }

    if (type === 'cyclone') {
      // howling vortex: rising air band + low moan + debris rattle
      const dur = clamp(1.2 + p * 1.1, 0.9, 3.2);
      L({ noise: true, duration: dur, attack: 0.18, gain: 0.3 * p, filter: 'bandpass', cutoff: 380, end: 950, q: 4.5, tremolo: 0.85 });
      L({ noise: true, duration: dur, attack: 0.3, gain: 0.16 * p, filter: 'bandpass', cutoff: 900, end: 2200, q: 6, tremolo: 2.2 });
      L({ freq: 180, to: 340, duration: dur * 0.9, attack: 0.25, gain: 0.1 * p, wave: 'sine', cutoff: 1200, end: 400, tremolo: 4.5 });
      L({ freq: 90, to: 62, duration: dur, attack: 0.2, gain: 0.16 * p, cutoff: 260, end: 90 });
      this._crackle(v, { count: 10, span: dur * 0.8, gain: 0.045 * p, min: 700, max: 2400, q: 2.2 });
      return v;
    }

    if (type === 'meteor') {
      // descending whistle into a burning slam
      L({ freq: 1500, to: 180, duration: 0.85, attack: 0.05, gain: 0.09 * p, wave: 'sawtooth', cutoff: 3000, end: 500, drive: 1.4, when: 0 });
      L({ noise: true, duration: 0.9, attack: 0.1, gain: 0.28 * p, filter: 'bandpass', cutoff: 2200, end: 500, q: 2.2 });
      L({ noise: true, when: 0.82, duration: 0.12, attack: 0.002, gain: 0.4 * p, filter: 'highpass', cutoff: 5200, end: 1200 });
      L({ freq: sub * 2.2, to: sub * 0.5, when: 0.82, duration: 1.6, attack: 0.006, gain: 0.34 * p, cutoff: 420, end: 60, drive: 1.6 });
      L({ noise: true, when: 0.82, duration: 1.7, attack: 0.04, gain: 0.26 * p, filter: 'lowpass', cutoff: 900, end: 140, tremolo: 7 });
      this._crackle(v, { count: 10, span: 1.3, start: 0.85, gain: 0.06 * p });
      return v;
    }

    if (type === 'thunder') {
      // delayed rolling thunder: crack, then the low rumble arriving late
      const lag = clamp(delay, 0, 2.5);
      for (let i = 0; i < 3; i++) L({ noise: true, when: lag + i * 0.02, duration: 0.05 + i * 0.02, attack: 0.001, gain: 0.4 * p / (i + 1), filter: 'highpass', cutoff: 5600 - i * 900, end: 1400 });
      L({ noise: true, when: lag + 0.03, duration: 1.8 + p, attack: 0.07, gain: 0.32 * p, filter: 'lowpass', cutoff: 420, end: 50, tremolo: 3.6 });
      L({ noise: true, when: lag + 0.22, duration: 1.6, attack: 0.14, gain: 0.2 * p, filter: 'lowpass', cutoff: 200, end: 42 });
      L({ freq: sub * 1.6, to: sub * 0.45, when: lag, duration: 1.5, attack: 0.004, gain: 0.2 * p, cutoff: 260, end: 50 });
      if (LONG) this._tail(v, L, { p: p * 0.75, sub, when: 1.5, dur: 4.4 });
      return v;
    }

    if (type === 'hiss' || type === 'snake') {
      L({ noise: true, duration: 0.55, attack: 0.01, gain: 0.2 * p, filter: 'highpass', cutoff: 4200, end: 6200, tremolo: 15 });
      L({ freq: 1500, to: 950, duration: 0.4, attack: 0.02, gain: 0.04 * p, wave: 'sawtooth', cutoff: 2400, end: 900, tremolo: 24 });
      return v;
    }

    if (type === 'blade') {
      // a travelling cut: bright air split + delayed metal ring
      L({ noise: true, duration: 0.22, attack: 0.003, gain: 0.36 * p, filter: 'bandpass', cutoff: 6800, end: 800, q: 7 });
      L({ freq: 2800, to: 900, duration: 0.3, attack: 0.004, gain: 0.09 * p, wave: 'sawtooth', cutoff: 5200, end: 1400, drive: 1.6 });
      this._bell(v, { base: body * 4.4, dur: 1.1, gain: 0.05 * p, when: 0.05 });
      return v;
    }

    if (type === 'cast') {
      // Release: an astra-specific short signature (the impact comes later).
      L({ noise: true, duration: 0.09, attack: 0.004, gain: 0.3 * p, filter: 'highpass', cutoff: 1400, end: 5200 });
      L({ freq: sub * 2.4, to: sub * 0.9, duration: 0.4, gain: 0.2 * p, cutoff: 700, end: 120 });
      switch (d.texture) {
        case 'fire': L({ noise: true, duration: 0.5, gain: 0.2 * p, attack: 0.02, filter: 'bandpass', cutoff: 700, end: 2400, q: 1.4, tremolo: 12 }); this._crackle(v, { count: 5, span: 0.4, gain: 0.05 }); break;
        case 'water': L({ noise: true, duration: 0.55, gain: 0.22 * p, attack: 0.03, filter: 'bandpass', cutoff: 1500, end: 500, q: 1.2 }); break;
        case 'wind': L({ noise: true, duration: 0.6, gain: 0.2 * p, attack: 0.05, filter: 'bandpass', cutoff: 500, end: 2200, q: 4, tremolo: 3 }); break;
        case 'hiss': L({ noise: true, duration: 0.5, gain: 0.2 * p, attack: 0.01, filter: 'highpass', cutoff: 3600, end: 5600, tremolo: 14 }); break;
        case 'chime': this._bell(v, { base: body, dur: 1.3, gain: 0.26 * p, partials: [1, 2.0, 3.01, 4.2] }); L({ freq: body, to: body * 1.5, duration: 0.5, attack: 0.01, gain: 0.12 * p, wave: 'triangle', cutoff: 3000, end: 900 }); break;
        case 'hush': L({ freq: body, to: body * 0.6, duration: 0.9, attack: 0.06, gain: 0.22 * p, wave: 'triangle', cutoff: 1600, end: 500, tremolo: 0.6 }); this._bell(v, { base: body * 3, dur: 0.9, gain: 0.14 * p, partials: [1, 2.01] }); break;
        case 'thunder': L({ noise: true, duration: 0.4, gain: 0.24 * p, attack: 0.003, filter: 'bandpass', cutoff: 4800, end: 1200, q: 1.6 }); break;
        case 'void': case 'abyss': L({ freq: sub, to: sub * 0.55, duration: 1.4, attack: 0.15, gain: 0.22 * p, cutoff: 220, end: 60, drive: 1.5 }); break;
        case 'storm': L({ noise: true, duration: 0.7, gain: 0.2 * p, attack: 0.08, filter: 'bandpass', cutoff: 420, end: 1500, q: 3, tremolo: 1.2 }); break;
        case 'arrow': L({ freq: 2100, to: 700, duration: 0.3, gain: 0.1 * p, wave: 'sawtooth', cutoff: 5200, end: 1800, drive: 1.6 }); break;
        case 'slash': L({ noise: true, duration: 0.24, gain: 0.22 * p, attack: 0.004, filter: 'bandpass', cutoff: 6200, end: 900, q: 7 }); this._bell(v, { base: body * 4.2, dur: 0.7, gain: 0.06 * p }); break;
        default: break;
      }
      return v;
    }

    if (type === 'release') {
      L({ noise: true, duration: 0.05, attack: 0.002, gain: 0.32 * p, filter: 'highpass', cutoff: 1600, end: 4400 });
      for (const r of [1, 2.73, 4.1]) L({ freq: 195 * r * pitch, to: 95 * r, duration: 0.24 / Math.sqrt(r), gain: 0.12 * p / r, wave: 'triangle', cutoff: 5200, end: 700 });
      return v;
    }

    // ---------- impact: the main voice ----------
    L({ noise: true, duration: 0.06, attack: 0.001, gain: 0.3 * p, filter: 'highpass', cutoff: Math.min(7000, d.air), end: 600 });
    L({ freq: sub * 2, to: sub * 0.52, duration: decay * 0.7, attack: 0.004, gain: 0.3 * p, cutoff: 420, end: 70,
      drive: d.texture === 'void' || d.texture === 'abyss' ? 1.2 : 0 });
    L({ freq: sub * 1.5, to: sub * 0.8, duration: decay * 0.4, attack: 0.01, gain: 0.13 * p, wave: 'triangle', cutoff: 300, end: 90 });
    L({ noise: true, duration: decay, attack: 0.008, gain: 0.26 * p, filter: 'lowpass', cutoff: d.air, end: Math.max(60, d.air * 0.06), tremolo: d.texture === 'thunder' || d.texture === 'storm' ? 5.5 : 0 });
    // Inharmonic body: makes every astra metallic/organic instead of a pure tone.
    for (const [r, g] of [[1.71, 0.06], [2.93, 0.035]]) L({ freq: body * r, to: body * r * 0.72, duration: decay * 0.7, gain: g * p, wave: 'triangle', cutoff: d.air, end: 300 });

    switch (d.texture) {
      case 'fire':
        L({ noise: true, duration: decay * 0.9, attack: 0.03, gain: 0.22 * p, filter: 'lowpass', cutoff: 800, end: 180, tremolo: 8.5 });
        L({ noise: true, duration: decay * 0.5, attack: 0.02, gain: 0.12 * p, filter: 'bandpass', cutoff: 320, end: 1100, q: 1.4 });
        this._crackle(v, { count: 8, span: decay * 0.8, gain: 0.06 * p });
        break;
      case 'water':
        L({ noise: true, duration: decay * 0.85, attack: 0.07, gain: 0.3 * p, filter: 'bandpass', cutoff: 1100, end: 260, q: 1.1 });
        L({ noise: true, duration: 0.3, attack: 0.004, gain: 0.2 * p, filter: 'highpass', cutoff: 1800, end: 3400 });
        for (let i = 0; i < 6; i++) L({ freq: rand(180, 340), to: rand(420, 720), duration: rand(0.06, 0.12), when: rand(0.08, decay * 0.6), gain: 0.035 * p, wave: 'sine', cutoff: 1400, end: 600 });
        break;
      case 'wind':
        L({ noise: true, duration: decay * 1.15, attack: 0.12, gain: 0.24 * p, filter: 'bandpass', cutoff: 420, end: 1500, q: 4.5, tremolo: 0.9 });
        L({ freq: 520, to: 240, duration: decay, attack: 0.1, gain: 0.05 * p, wave: 'sine', cutoff: 1200, end: 500, tremolo: 4 });
        break;
      case 'hiss':
        L({ noise: true, duration: decay * 0.9, attack: 0.015, gain: 0.22 * p, filter: 'highpass', cutoff: 4200, end: 6000, tremolo: 13 });
        for (let i = 0; i < 9; i++) L({ noise: true, when: 0.05 + i * (decay * 0.08), duration: 0.03, attack: 0.002, gain: 0.09 * p, filter: 'bandpass', cutoff: rand(2200, 5200), end: 1200, q: 6 });
        L({ freq: 880, to: 620, duration: decay * 0.5, attack: 0.02, gain: 0.05 * p, wave: 'sawtooth', cutoff: 1800, end: 700, tremolo: 26 });
        break;
      case 'chime':
        for (let i = 0; i < 4; i++) this._bell(v, { base: body * (1 + i * 0.498), dur: decay * (0.95 - i * 0.1), gain: 0.17 * p, when: i * 0.06 });
        L({ noise: true, duration: decay * 0.5, attack: 0.02, gain: 0.16 * p, filter: 'bandpass', cutoff: 1200, end: 3600, q: 3 });
        break;
      case 'hush':
        L({ freq: sub, to: sub * 0.7, duration: decay * 1.2, attack: 0.16, gain: 0.24 * p, cutoff: 700, end: 220, tremolo: 0.45 });
        L({ freq: sub * 1.5, to: sub * 1.1, duration: decay * 1.1, attack: 0.2, gain: 0.14 * p, wave: 'triangle', cutoff: 1100, end: 420, tremolo: 0.35 });
        L({ noise: true, duration: decay * 0.9, attack: 0.2, gain: 0.14 * p, filter: 'bandpass', cutoff: 900, end: 2400, q: 2.5, tremolo: 0.5 });
        this._bell(v, { base: 1568, dur: decay * 0.85, gain: 0.11 * p, partials: [1, 2.01, 3.02] });
        break;
      case 'thunder':
        for (let i = 0; i < 3; i++) L({ noise: true, when: i * 0.022, duration: 0.05 + i * 0.02, attack: 0.001, gain: 0.42 * p / (i + 1), filter: 'highpass', cutoff: 5200 - i * 900, end: 1500 });
        L({ noise: true, duration: decay * 1.1, attack: 0.05, gain: 0.3 * p, filter: 'lowpass', cutoff: 420, end: 55, tremolo: 4.2 });
        L({ noise: true, when: 0.14, duration: decay * 0.8, attack: 0.1, gain: 0.16 * p, filter: 'lowpass', cutoff: 190, end: 45 });
        this._crackle(v, { count: 6, span: decay * 0.45, gain: 0.05 * p, min: 1800, max: 5200 });
        break;
      case 'void':
        L({ noise: true, duration: decay * 0.5, attack: 0.3, gain: 0.2 * p, filter: 'bandpass', cutoff: 220, end: 1100, q: 3 });
        L({ freq: sub * 1.5, to: sub * 0.42, duration: decay * 1.35, attack: 0.12, gain: 0.26 * p, wave: 'sawtooth', cutoff: 240, end: 50, drive: 1.8 });
        L({ freq: sub * 1.48, to: sub * 0.42, duration: decay * 1.35, attack: 0.16, gain: 0.18 * p, wave: 'sawtooth', cutoff: 200, end: 45, drive: 1.8, detune: 11 });
        this._bell(v, { base: sub * 4.02, dur: decay, gain: 0.06 * p, partials: [1, 1.5, 2.0, 3.0] });
        break;
      case 'storm':
        L({ noise: true, duration: decay * 1.1, attack: 0.1, gain: 0.24 * p, filter: 'bandpass', cutoff: 360, end: 1400, q: 3.6, tremolo: 1.1 });
        for (let i = 0; i < 3; i++) {
          L({ noise: true, when: i * 0.26, duration: 0.07, attack: 0.001, gain: 0.32 * p / (i + 1), filter: 'highpass', cutoff: 4600, end: 1200 });
          L({ noise: true, when: i * 0.26 + 0.02, duration: decay * 0.6, attack: 0.04, gain: 0.16 * p, filter: 'lowpass', cutoff: 380, end: 60, tremolo: 3.4 });
        }
        break;
      case 'arrow':
        L({ freq: 2500, to: 520, duration: 0.34, attack: 0.003, gain: 0.16 * p, wave: 'sawtooth', cutoff: 5600, end: 1200, drive: 2.2 });
        L({ noise: true, duration: 0.12, attack: 0.001, gain: 0.36 * p, filter: 'highpass', cutoff: 6000, end: 2400 });
        L({ noise: true, when: 0.06, duration: decay * 0.9, gain: 0.12 * p, filter: 'highpass', cutoff: 2200, end: 900, tremolo: 14 });
        L({ noise: true, duration: decay * 1.05, attack: 0.04, gain: 0.24 * p, filter: 'lowpass', cutoff: 520, end: 60, tremolo: 6 });
        break;
      case 'slash':
        L({ noise: true, duration: 0.18, attack: 0.002, gain: 0.34 * p, filter: 'bandpass', cutoff: 7000, end: 700, q: 8 });
        this._bell(v, { base: body * 5.2, dur: decay * 0.7, gain: 0.06 * p, partials: [1, 1.58, 2.36, 3.4] });
        L({ noise: true, duration: decay * 0.9, attack: 0.05, gain: 0.16 * p, filter: 'bandpass', cutoff: 900, end: 180, q: 1.4 });
        break;
      case 'abyss':
        for (let i = 0; i < 3; i++) {
          L({ freq: sub * (1.8 - i * 0.3), to: sub * 0.4, duration: decay * (0.9 - i * 0.15), when: i * 0.22, attack: 0.02, gain: 0.3 * p, cutoff: 200, end: 40, drive: 2.4 });
          L({ noise: true, when: i * 0.22, duration: 0.1, attack: 0.001, gain: 0.3 * p, filter: 'highpass', cutoff: 3800, end: 900 });
        }
        L({ noise: true, duration: decay * 1.25, attack: 0.1, gain: 0.3 * p, filter: 'lowpass', cutoff: 520, end: 42, tremolo: 2.6 });
        L({ freq: sub * 1.5, to: sub * 0.5, duration: decay * 1.3, attack: 0.2, gain: 0.16 * p, wave: 'sawtooth', cutoff: 180, end: 40, drive: 2 });
        this._crackle(v, { count: 8, span: decay * 0.6, gain: 0.045 * p, min: 900, max: 3600 });
        break;
      default: break;
    }
    // Debris settling after the blast: a handful of quiet falling clatter.
    if (type === 'impact') {
      for (let i = 0; i < 4; i++) L({ noise: true, when: 0.1 + i * 0.085, duration: 0.05, gain: 0.07 * p / (i + 1), filter: 'bandpass', cutoff: 2200 - i * 320, end: 700, q: 2.4 });
    }
    // Astras 8-= keep rumbling through their 5-6 s animation
    if (LONG && type === 'impact' && !light) this._tail(v, L, { p: p * 0.85, sub, when: 1.6, dur: 4.3 });
    return v;
  }

  stop() { for (const v of [...this.voices]) v.stop(); }
  dispose() { this.stop(); this.bus.disconnect(); this.hp.disconnect(); this.reverb.disconnect(); this.wet.disconnect(); }
}
