import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { TeamBattle } from '../src/army/teamBattle.js';

test('offline team arena spawns balanced 2v2 teams and ends on elimination', () => {
  const scene = new THREE.Scene();
  const player = { pos: new THREE.Vector3(0, 1.7, 14), dead: false };
  const arrows = { units: null, onUnitHit: null, onTargetHit: null, spawn() {} };
  let result = null;
  const battle = new TeamBattle(scene, {
    player, arrows, arena: null, camera: new THREE.PerspectiveCamera(),
    onFinish: (winner, score) => { result = { winner, score }; },
  });
  assert.equal(battle.aliveBlue, 2);
  assert.equal(battle.aliveRed, 2);
  assert.equal(arrows.units.length, 4);
  battle.damage(battle.rivals[0], 100);
  assert.equal(battle.aliveRed, 1);
  battle.damage(battle.rivals[1], 100);
  assert.deepEqual(result, { winner: 'blue', score: { blue: 2, red: 0 } });
  battle.dispose();
  assert.equal(arrows.units, null);
});
