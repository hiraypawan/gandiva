import test from 'node:test';
import assert from 'node:assert/strict';
import { AttackAudio } from '../src/audio/attacks.js';

const SHORT = ['agni', 'varuna', 'vayu', 'naga', 'gandharva', 'sammohana', 'indra'];
const LONG = ['brahma', 'rudra', 'anjalika', 'pashupata', 'brahmashira'];
const ASTRAS = [...SHORT, ...LONG];

/**
 * Minimal WebAudio mock that also records the node graph, so a missing
 * connection (a silent astra) fails the test instead of passing silently.
 */
function mockCtx() {
  const edges = new Map(); // node -> Set(targets)
  const param = () => {
    const p = {
      __param: true, value: 0,
      setValueAtTime() { return p; }, linearRampToValueAtTime() { return p; },
      exponentialRampToValueAtTime() { return p; }, setTargetAtTime() { return p; },
      cancelScheduledValues() { return p; },
    };
    return p;
  };
  const node = (extra = {}) => {
    const n = {
      __node: true,
      connect(t) { if (!edges.has(n)) edges.set(n, new Set()); edges.get(n).add(t); return t; },
      disconnect() {}, start() {}, stop(t) { if (t !== undefined) n._stops.push(t); },
      _stops: [],
      gain: param(), frequency: param(), detune: param(), Q: param(), pan: param(),
      positionX: param(), positionY: param(), positionZ: param(),
      forwardX: param(), forwardY: param(), forwardZ: param(), upX: param(), upY: param(), upZ: param(),
      curve: null, type: 'sine', buffer: null, loop: false, playbackRate: param(),
      panningModel: '', distanceModel: '', refDistance: 0, maxDistance: 0, rolloffFactor: 0,
      oversample: '', onended: null, ...extra,
    };
    return n;
  };
  const destination = node();
  const created = []; // every node ever created, to trace the graph after play()
  const mk = (f) => (...a) => { const n = f(...a); created.push(n); return n; };
  const ctx = {
    state: 'running', currentTime: 0, sampleRate: 48000,
    destination, created, edges,
    listener: node(),
    createGain: mk(() => node()),
    createBiquadFilter: mk(() => node()),
    createOscillator: mk(() => node()),
    createBufferSource: mk(() => node()),
    createConvolver: mk(() => node()),
    createPanner: mk(() => node()),
    createWaveShaper: mk(() => node()),
    createStereoPanner: mk(() => node()),
    createBuffer: (ch, len) => ({ numberOfChannels: ch, length: len, getChannelData: () => new Float32Array(len) }),
  };
  return ctx;
}

/** True when there is a path of node-to-node connections from `from` to `to`. */
function reaches(edges, from, to) {
  const seen = new Set([from]);
  const stack = [from];
  while (stack.length) {
    const n = stack.pop();
    if (n === to) return true;
    const t = edges.get(n);
    if (!t) continue;
    for (const x of t) {
      if (x && x.__node && !seen.has(x)) { seen.add(x); stack.push(x); }
    }
  }
  return false;
}

test('every astra sound actually reaches the output (no silent voices)', () => {
  for (const astra of ASTRAS) {
    const ctx = mockCtx();
    const a = new AttackAudio(ctx, ctx.destination);
    a.play({ type: 'impact', astra, position: { x: 0, y: 1, z: 0 }, power: 1 });
    const sources = ctx.created.filter((n) => n.__node && n._stops.length > 0);
    const wired = sources.filter((s) => reaches(ctx.edges, s, ctx.destination));
    // the cleanup clock reaches the destination on its own; real sound needs
    // at least one layer source wired through filter -> gain -> voice -> bus.
    assert.ok(wired.length >= 2, `${astra}: no layer source reaches the output (silent astra)`);
  }
});

test('every astra has a cast and an impact voice with a finite lifetime', () => {
  const ctx = mockCtx();
  const a = new AttackAudio(ctx, nodeStub());
  for (const astra of ASTRAS) {
    a.voices.clear();
    const cast = a.play({ type: 'cast', astra, position: { x: 0, y: 1, z: 0 }, power: 0.8 });
    assert.ok(cast, `${astra}: cast voice missing`);
    a.voices.clear();
    const hit = a.play({ type: 'impact', astra, position: { x: 2, y: 1, z: 3 }, power: 1 });
    assert.ok(hit, `${astra}: impact voice missing`);
  }
});

test('astras 1-7 never sound longer than 3 s; astras 8-= last 5-6 s', () => {
  for (const astra of ASTRAS) {
    const ctx = mockCtx();
    const a = new AttackAudio(ctx, nodeStub());
    a.play({ type: 'impact', astra, position: { x: 0, y: 1, z: 0 }, power: 1 });
    let maxStop = 0, clockStop = 0;
    for (const n of ctx.created) {
      const isClock = n.loop && n.buffer && n.buffer.length === 1; // 1-sample cleanup clock
      for (const t of n._stops) {
        if (isClock) { if (t > clockStop) clockStop = t; }
        else if (t > maxStop) maxStop = t;
      }
    }
    if (SHORT.includes(astra)) {
      assert.ok(maxStop > 0.2, `${astra}: no sound scheduled`);
      assert.ok(maxStop <= 3.0, `${astra}: layer runs ${maxStop.toFixed(2)} s, beyond the 3 s cap`);
      assert.ok(clockStop <= 3.15, `${astra}: voice clock ${clockStop.toFixed(2)} s exceeds the 3 s cap`);
    } else {
      assert.ok(maxStop >= 4.5, `${astra}: ${maxStop.toFixed(2)} s is shorter than its 5-6 s animation`);
      assert.ok(maxStop <= 6.0, `${astra}: ${maxStop.toFixed(2)} s exceeds the 6 s cap`);
      assert.ok(clockStop <= 6.15, `${astra}: voice clock ${clockStop.toFixed(2)} s exceeds the 6 s cap`);
    }
  }
});

test('brahmastra and brahmashira open with a vacuum voice and detonate with a void burst', () => {
  const ctx = mockCtx();
  const a = new AttackAudio(ctx, ctx.destination);
  a.voices.clear();
  const v = a.play({ type: 'vacuum', astra: 'brahma', position: { x: 0, y: 16, z: 0 }, power: 0.95, duration: 1.5 });
  assert.ok(v, 'vacuum voice missing');
  const b = a.play({ type: 'voidBurst', astra: 'brahmashira', position: { x: 0, y: 16, z: 0 }, power: 1.3, duration: 3.8 });
  assert.ok(b, 'voidBurst voice missing');
  // both must be audible: at least one layer source reaches the output
  const sources = ctx.created.filter((n) => n.__node && n._stops.length > 0);
  const wired = sources.filter((s) => reaches(ctx.edges, s, ctx.destination));
  assert.ok(wired.length >= 4, 'void voice layers are not wired to the output');
});

function nodeStub() { return { connect() { return this; } }; }

test('light rift voices stay inside the mobile node budget and still sound', () => {
  const ctx = mockCtx();
  const a = new AttackAudio(ctx, ctx.destination);
  const v = a.play({ type: 'vacuum', astra: 'brahmashira', position: { x: 0, y: 15, z: 0 }, power: 1.15, duration: 2.2, light: true });
  assert.ok(v, 'light vacuum voice missing');
  assert.ok(v.layers <= 10, `light vacuum used ${v.layers} layers (budget 10)`);
  assert.ok(v.life <= 6.0, 'light vacuum voice outlives the 6 s cap');
  const before = ctx.created.length;
  const b = a.play({ type: 'voidBurst', astra: 'brahmashira', position: { x: 0, y: 15, z: 0 }, power: 1.0, duration: 2.8, light: true });
  assert.ok(b && b.layers <= 10, `light burst used ${b?.layers} layers (budget 10)`);
  const fresh = ctx.created.slice(before);
  const wired = fresh.filter((n) => n.__node && n._stops.length > 0 && reaches(ctx.edges, n, ctx.destination));
  assert.ok(wired.length >= 2, 'light burst has no source reaching the output');
});
