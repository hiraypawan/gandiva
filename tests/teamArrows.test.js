import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { ArrowSystem } from '../src/combat/arrows.js';

test('team arrows sweep-test enemy units and ignore friendlies', () => {
  const scene = new THREE.Scene();
  const friendly = { teamId: 'blue', alive: true, position: new THREE.Vector3(0, 1.2, -0.8), centerY: 1.2, radius: 0.5 };
  const enemy = { teamId: 'red', alive: true, position: new THREE.Vector3(0, 1.2, -1.5), centerY: 1.2, radius: 0.5 };
  const hits = [];
  const arrows = new ArrowSystem(scene, {});
  arrows.units = [friendly, enemy];
  arrows.onUnitHit = (unit) => hits.push(unit.teamId);
  arrows.spawn({ origin: new THREE.Vector3(0, 1.2, 0), dir: new THREE.Vector3(0, 0, -1), speed: 22, teamId: 'blue' });
  arrows.update(0.1);
  assert.deepEqual(hits, ['red']);
  assert.equal(arrows.arrows.length, 0);
  arrows.clear();
});
