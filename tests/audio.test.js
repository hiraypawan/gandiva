import test from 'node:test';
import assert from 'node:assert/strict';
import { AttackAudio } from '../src/audio/attacks.js';

/** Minimal WebAudio mock: enough to build and schedule voices headlessly. */
function mockCtx() {
  const param = () => {
    const p = {
      value: 0,
      setValueAtTime() { return p; }, linearRampToValueAtTime() { return p; },
      exponentialRampToValueAtTime() { return p; }, setTargetAtTime() { return p; },
      cancelScheduledValues() { return p; },
    };
    return p;
  };
  const node = (extra = {}) => {
    const n = {
      connect(t) { return t; }, disconnect() {}, start() {}, stop(t) { if (t !== undefined) n._stops.push(t); },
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
  const ctx = {
    state: 'running', currentTime: 0, sampleRate: 48000,
    listener: node(),
    createGain: () => node(), createBiquadFilter: () => node(), createOscillator: () => node(),
    createBufferSource: () => node(), createConvolver: () => node(), createPanner: () => node(),
    createWaveShaper: () => node(), createStereoPanner: () => node(),
    createBuffer: (ch, len) => ({ numberOfChannels: ch, length: len, getChannelData: () => new Float32Array(len) }),
  };
  return ctx;
}

const ASTRAS = ['agni', 'varuna', 'vayu', 'naga', 'gandharva', 'sammohana', 'indra', 'brahma', 'rudra', 'anjalika', 'pashupata', 'brahmashira'];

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

test('every astra voice is scheduled to stop (no endless loop)', () => {
  const ctx = mockCtx();
  const a = new AttackAudio(ctx, nodeStub());
  for (const astra of ASTRAS) {
    // collect every scheduled stop time from clock sources created during the call
    const stops = [];
    const orig = ctx.createBufferSource;
    ctx.createBufferSource = () => { const n = orig(); const s = n.stop.bind(n); n.stop = (t) => { if (t !== undefined) stops.push(t); s(t); }; return n; };
    a.voices.clear();
    a.play({ type: 'cast', astra, position: { x: 0, y: 1, z: 0 }, power: 1 });
    a.play({ type: 'impact', astra, position: { x: 0, y: 1, z: 0 }, power: 1 });
    ctx.createBufferSource = orig;
    assert.ok(stops.length > 0, `${astra}: no stop scheduled`);
    assert.ok(Math.max(...stops) < 8, `${astra}: voice scheduled to run ${Math.max(...stops)}s`);
  }
});

test('brahmastra and brahmashira open with a vacuum voice and detonate with a void burst', () => {
  const ctx = mockCtx();
  const a = new AttackAudio(ctx, nodeStub());
  a.voices.clear();
  const v = a.play({ type: 'vacuum', astra: 'brahma', position: { x: 0, y: 16, z: 0 }, power: 0.95, duration: 1.5 });
  assert.ok(v, 'vacuum voice missing');
  const b = a.play({ type: 'voidBurst', astra: 'brahmashira', position: { x: 0, y: 16, z: 0 }, power: 1.3, duration: 3.8 });
  assert.ok(b, 'voidBurst voice missing');
});

function nodeStub() { return { connect() { return this; } }; }
