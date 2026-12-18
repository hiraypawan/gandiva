import test from 'node:test';
import assert from 'node:assert/strict';
import { OnlineDuel, validPose } from '../src/net/duel.js';
const pose = [0, 1.7, 14, 0, .02, .5, 0];
test('pose boundary and malformed packet validation', () => {
  assert.equal(validPose(pose), true);
  for (const bad of [null, {}, [], [...pose, 1], [NaN, ...pose.slice(1)], [45, ...pose.slice(1)],
    [0, -1, ...pose.slice(2)], [...pose.slice(0, 6), 4], [...pose.slice(0, 6), .5]]) assert.equal(!!validPose(bad), false);
});
test('shots use validated pose, normalized aim and bounded charge', () => {
  let captured;
  const duel = new OnlineDuel({ arrows: { spawn: x => { captured = x; } } }, () => {});
  duel.remote = {}; duel.role = 0;
  duel.spawn({ id: 7, p: pose, q: 99, s: 1 });
  assert.equal(captured.damage, 30); assert.equal(captured.speed, 58);
  assert.equal(captured.team, 1); assert.equal(captured.netId, 7);
  assert.ok(Math.abs(captured.dir.length() - 1) < 1e-10);
});
test('guest cannot decide shots or damage', () => {
  const duel = new OnlineDuel({}, () => {}); duel.role = 1; duel.started = true;
  duel.fire(0, 1); duel.hitRemote({ damage: 100 });
  assert.deepEqual(duel.hp, [100, 100]);
});
test('foreign peers and invalid poses do not alter remote state', () => {
  const duel = new OnlineDuel({}, () => {}); duel.started = true; duel.peer = 'opponent';
  duel.receivePose(pose, 'stranger'); assert.equal(duel.targetPose, undefined);
  duel.receivePose([Infinity, ...pose.slice(1)], 'opponent'); assert.equal(duel.targetPose, undefined);
  duel.receivePose(pose, 'opponent'); assert.deepEqual(duel.targetPose, pose);
});
test('leaving is idempotent, clears room hooks and returns arrows to solo', async () => {
  let left = 0, unsubscribed = 0;
  const duel = new OnlineDuel({ arrows: {}, player: { gadaRoot: {}, offHand: {} } }, () => {});
  duel.room = { leave: async () => { left++; } }; duel.unsub.push(() => { unsubscribed++; });
  duel.leave(); duel.leave();
  assert.equal(left, 1); assert.equal(unsubscribed, 1); assert.equal(duel.a.arrows.visualOnly, false);
});
