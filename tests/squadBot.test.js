import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { chooseBotSteering, selectBotTarget } from '../src/army/squadBot.js';

test('bot steering preserves progress when clear and routes around cover', () => {
  const origin = new THREE.Vector3(0, 0, 0);
  const desired = new THREE.Vector3(1, 0, 0);
  const clear = chooseBotSteering(origin, desired, []);
  assert.ok(clear.dot(desired) > 0.99);

  const blockers = [{ x: 1.8, z: 0, halfX: 0.8, halfZ: 0.7, height: 1.5 }];
  const routed = chooseBotSteering(origin, desired, blockers);
  assert.ok(routed.dot(desired) < 0.9, 'steering should turn away from directly blocked probe');
  assert.ok(Math.abs(routed.length() - 1) < 1e-6);
});

test('bots prefer a clear target over a closer target screened by cover', () => {
  const position = new THREE.Vector3(0, 0, 0);
  const screened = { teamId: 'red', alive: true, position: new THREE.Vector3(0, 0, -4), centerY: 1.2 };
  const clear = { teamId: 'red', alive: true, position: new THREE.Vector3(5, 0, 0), centerY: 1.2 };
  const arena = {
    segmentBlocked(from, to) {
      return Math.abs(to.x) < 1 && to.z < -2;
    },
  };
  assert.equal(selectBotTarget(position, [screened, clear], 'blue', arena), clear);
});
