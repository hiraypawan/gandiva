import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { OnlineDuel, validPose } from '../src/net/duel.js';

const pose = [0, 1.7, 14, 0, .02, 0, 0];

function fakeArena() {
  const a = {
    state: 'fight', introT: 0, peaceful: false, allies: [], fighters: [], time: 0,
    stats: { kills: 0, astras: 0, hits: 0, parries: 0 }, events: [],
  };
  a.player = {
    hp: 100, maxHp: 100, dead: false, charge: 0, parryTimer: 0, invulnerable: 0,
    pos: { x: 0, y: 1.7, z: 14, set(x, y, z) { this.x = x; this.y = y; this.z = z; } },
    yaw: 0, look() {}, update() {},
    takeDamage(d) {
      if (this.dead || this.invulnerable > 0) return;
      this.hp = Math.max(0, this.hp - d); if (!this.hp) this.dead = true;
      a.events.push(['hurt', d]);
    },
  };
  a.enemies = [{
    hp: 100, maxHp: 100, dead: false, team: 1, pos: { x: 0, y: 0, z: -14, set() {} },
    vel: { set() {} }, takeDamage(d) { this.hp = Math.max(0, this.hp - d); a.events.push(['remoteHurt', d]); },
    die() { this.dead = true; a.events.push(['remoteDie']); }, _drawBar() {},
  }];
  a.hud = { showHUD() {}, showRoster() {}, toast() {}, updatePlayer() {}, updateRoster() {} };
  a.fx = { damageTaken() { a.events.push(['damageTaken']); } };
  a.audio = { sfx(n) { a.events.push(['sfx', n]); } };
  a.arrows = { update() {} };
  a.start = (m) => { a.state = 'fight'; a.events.push(['start', m]); };
  a.pause = (remote) => { if (a.state === 'fight') a.state = 'pause'; a.events.push(['pause', !!remote]); };
  a.resume = (remote) => { if (a.state === 'pause') a.state = 'fight'; a.events.push(['resume', !!remote]); };
  a._finish = (v) => { a.state = v ? 'victory' : 'defeat'; a.events.push(['finish', v]); };
  a._updateRoster = () => {};
  a.onlineEnded = (m) => { a.ended = m; a.online = null; };
  return a;
}
function online(role) {
  const a = fakeArena();
  const duel = new OnlineDuel(a, () => {});
  duel.role = role; duel.round = 1; duel.started = true; duel.peer = 'p';
  a.online = duel;
  const sent = [];
  duel.send = (m) => sent.push(m);
  duel.sent = sent;
  return { a, duel };
}

test('pose boundary and malformed packet validation', () => {
  assert.equal(validPose(pose), true);
  for (const bad of [null, {}, [], [...pose, 1], [NaN, ...pose.slice(1)], [45, ...pose.slice(1)],
    [0, -1, ...pose.slice(2)], [...pose.slice(0, 6), 4], [...pose.slice(0, 6), .5]]) assert.equal(!!validPose(bad), false);
});

test('host applies astra damage to the opponent and forwards health', () => {
  const { a, duel } = online(0);
  duel.remote = a.enemies[0];
  duel.dealDamage(35);
  assert.deepEqual(duel.hp, [100, 65]);
  assert.equal(duel.remote.hp, 65);
  assert.ok(duel.sent.some(m => m.t === 'health' && m.hp[1] === 65));
  duel.dealDamage(500); // one packet cannot exceed the cap or drop below zero
  assert.equal(duel.hp[1], 0);
  assert.equal(a.state, 'victory');
});

test('guest never decides hp; damage is batched and sent as a hit', () => {
  const { a, duel } = online(1);
  duel.remote = a.enemies[0];
  duel.dealDamage(12);
  duel.dealDamage(8);
  assert.deepEqual(duel.hp, [100, 100]); // guest hp only changes from the host's health message
  assert.equal(duel.pendingDamage, 20);
  assert.equal(duel.sent.filter(m => m.t === 'hit').length, 0);
  duel.receive({ t: 'health', hp: [100, 40], v: 2, r: 1 }, 'p');
  assert.equal(a.player.hp, 40);
  assert.equal(duel.hp[1], 40);
});

test('host applies the guest\'s reported damage to its own player', () => {
  const { a, duel } = online(0);
  duel.remote = a.enemies[0];
  duel.hostTakeHit(30);
  assert.equal(a.player.hp, 70);
  assert.equal(duel.hp[0], 70);
  a.player.parryTimer = 0.3;
  duel.hostTakeHit(30);
  assert.equal(a.player.hp, 70); // parried
});

test('foreign peers and invalid poses do not alter remote state', () => {
  const { duel } = online(0);
  duel.receivePose(pose, 'stranger'); assert.equal(duel.targetPose, undefined);
  duel.receivePose([Infinity, ...pose.slice(1)], 'p'); assert.equal(duel.targetPose, undefined);
  duel.receivePose(pose, 'p'); assert.deepEqual(duel.targetPose, pose);
});

test('a long pose gap resyncs instead of freezing the remote for good', () => {
  const { duel } = online(0);
  duel.receivePose(pose, 'p');
  // One second of stall at running speed: the next sample is 7 m away and must be taken.
  duel.lastPoseAt = performance.now() - 900;
  duel.receivePose([0, 1.7, 7, 0, 0, 0, 0], 'p');
  assert.equal(duel.targetPose[2], 7);
  // A small step right after is still filtered by the anti-teleport allowance.
  duel.receivePose([30, 1.7, -30, 0, 0, 0, 0], 'p');
  assert.equal(duel.targetPose[2], 7);
});

test('remote pause freezes the field and remote resume clears it', () => {
  const { a, duel } = online(1);
  duel.receive({ t: 'pause', value: true, v: 2, r: 1 }, 'p');
  assert.equal(a.state, 'pause');
  assert.equal(duel.remotePaused, true);
  duel.receive({ t: 'pause', value: false, v: 2, r: 1 }, 'p');
  assert.equal(duel.remotePaused, false);
  assert.equal(a.state, 'fight');
  assert.ok(a.events.some(e => e[0] === 'resume' && e[1] === true));
});

test('begin routes damage through the network and leave restores offline damage', () => {
  const { a, duel } = online(1);
  const origPlayer = a.player.takeDamage;
  const origRemote = a.enemies[0].takeDamage;
  duel.begin();
  assert.notEqual(a.player.takeDamage, origPlayer);
  assert.notEqual(a.enemies[0].takeDamage, origRemote);
  assert.equal(a.player.noRegen, true); // the host owns the guest's health, including regen
  duel.leave();
  assert.equal(a.player.takeDamage, origPlayer);
  assert.equal(a.enemies[0].takeDamage, origRemote);
  assert.equal(a.player.noRegen, false);
});

test('disconnect closes the session once and ends it cleanly', () => {
  const { a, duel } = online(0);
  let closed = 0; duel.onClosed = () => closed++;
  duel.leave(); duel.leave();
  assert.equal(closed, 1);
  assert.equal(duel.closed, true);
  const { duel: d2 } = online(0);
  d2.disconnect('Opponent left the field.');
  assert.equal(d2.closed, true);
});

test('remote Brahmashira hold replays 1 full + 4 light rifts with sound', () => {
  const { a, duel } = online(1);
  const calls = [];
  const opened = [];
  const noop = () => {};
  const proxy = () => new Proxy({}, { get: () => noop });
  a.fx = proxy(); a.nature = proxy(); a.destruction = { blast: noop, debrisRain: noop };
  a.env = { setSky: noop, setStars: noop, react: noop };
  a.player = { ...a.player, camShake: 0 };
  a.audio = { attack: (e) => { calls.push(e); return {}; }, sfx: noop };
  a.blackHoles = { open: (pos, opts) => { opened.push(opts); return {}; } };
  a.powers = { astra: null };
  duel.later = noop; // visual timers are not under test
  duel.playRemoteCast({ t: 'cast', a: 'brahmashira', m: 'hold', c: 0, q: 0.8, p: [0, 1.7, -10], o: [0, 1.7, 14] });
  assert.equal(opened.length, 5, 'five rifts must open');
  assert.equal(opened[0].quiet, false, 'first rift is the full voice');
  assert.ok(opened.slice(1).every((o) => o.quiet === true), 'rifts 2-5 are light voices');
  assert.ok(opened.every((o) => o.astraId === 'brahmashira'));
  const cast = calls.find((c) => c.type === 'cast');
  assert.ok(cast && cast.astra === 'brahmashira' && cast.power === 1.2, 'remote hold cast sound is sent');
});

test('knockback and dodge steps are not mistaken for teleports', () => {
  const { duel } = online(0);
  duel.receivePose(pose, 'p');
  duel.lastPoseAt = performance.now() - 70;
  duel.receivePose([2.2, 1.7, 14, 0, .02, 0, 0], 'p'); // 2.2 m in 70 ms (dodge / knockback)
  assert.equal(duel.targetPose[0], 2.2);
  duel.receivePose([30, 1.7, -30, 0, 0, 0, 0], 'p');
  assert.equal(duel.targetPose[0], 2.2); // a real teleport is still rejected
});

test('remote pose interpolation smooths jitter and extrapolates briefly', () => {
  const { duel } = online(0);
  duel.remote = { pos: new THREE.Vector3(), vel: new THREE.Vector3(), yaw: 0, aiming: false, aimPose: 0, aimDraw: 0, update() {} };
  const now = performance.now();
  duel.interpDelay = 50;
  duel.poseBuf = [
    { t: now - 150, p: [0, 1.7, 0, 0, 0, 0, 0] },
    { t: now + 50, p: [10, 1.7, 0, 0.5, 0, 1, 0] },
  ];
  duel._updateRemotePose(1 / 60);
  assert.ok(Math.abs(duel.remote.pos.x - 5) < 0.8, `midpoint interpolation (got ${duel.remote.pos.x})`);
  assert.ok(Math.abs(duel.remote.aimDraw - 0.5) < 0.15, 'aim/charge is interpolated too');
  // extrapolation from two recent snapshots (capped to 180 ms)
  duel.poseBuf = [
    { t: now - 220, p: [0, 1.7, 0, 0, 0, 0, 0] },
    { t: now - 120, p: [1, 1.7, 0, 0, 0, 0, 0] },
  ];
  duel.interpDelay = 10;
  duel._updateRemotePose(1 / 60);
  assert.ok(duel.remote.pos.x > 1.2 && duel.remote.pos.x < 3.5, `brief extrapolation (got ${duel.remote.pos.x})`);
});

test('ping/pong updates the round trip estimate', () => {
  const { duel } = online(0);
  duel._pingSeq = 4; duel._pingAt = performance.now() - 90;
  duel.receive({ t: 'pong', v: 2, r: 1, k: 4 }, 'p');
  assert.ok(duel.rtt > 60 && duel.rtt < 200, `rtt ${duel.rtt}`);
});
