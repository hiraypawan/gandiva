import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { ArenaLandmarks } from '../src/world/arena.js';

test('arena landmark set builds a readable ring of eight floating beacons', () => {
  const scene = new THREE.Scene();
  const arena = new ArenaLandmarks(scene);
  assert.equal(arena.nodes.length, 12); // eight tall beacons + four small edge markers
  assert.equal(arena.root.name, 'astrafall-arena-landmarks');
  assert.ok(arena.blockers.length >= 12);
  const cover = arena.blockers[0];
  assert.equal(arena.segmentBlocked(
    new THREE.Vector3(cover.x - 3, 1.0, cover.z),
    new THREE.Vector3(cover.x + 3, 1.0, cover.z),
  ), true);
  assert.equal(arena.segmentBlocked(
    new THREE.Vector3(cover.x - 3, 2.0, cover.z),
    new THREE.Vector3(cover.x + 3, 2.0, cover.z),
  ), false);
  const actor = new THREE.Vector3(cover.x, 1.7, cover.z);
  arena.resolveXZ(actor, 0.5);
  assert.ok(Math.abs(actor.x - cover.x) > cover.halfX || Math.abs(actor.z - cover.z) > cover.halfZ);
  arena.update(1 / 60, 1.25);
  for (const node of arena.nodes) {
    assert.ok(Number.isFinite(node.shard.position.y));
    assert.ok(Number.isFinite(node.shard.rotation.y));
  }
});
