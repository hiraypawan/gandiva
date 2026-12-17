import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { ArenaRival } from '../src/combat/rival.js';

test('arena rival builds the original humanoid rig without advancing combat on menu preview', () => {
  const scene = new THREE.Scene();
  const rival = new ArenaRival(scene, new THREE.Vector3(0, 0, -9));
  const startHp = rival.hp;
  const startState = rival.state;
  rival.updatePreview(1 / 60);
  assert.equal(rival.hp, startHp);
  assert.equal(rival.state, startState);
  assert.equal(rival.chariot.visible, false);
  assert.ok(rival.root.children.some((child) => child.isGroup && child.children.length > 0));
});
