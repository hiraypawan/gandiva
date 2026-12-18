// Lazy-loaded online duel: never imported during offline play.
//
// The host owns both players' health. Each player's own client simulates their
// movement, dodge, parry, aim and astra casts, and reports the damage its astras
// deal to the opponent; the host applies it. Every cast is also sent to the
// opponent, who replays it as a visual (no damage) at the same place.
import * as THREE from 'three';
import { ASTRAS } from '../combat/astras.js';
import { terrainHeight } from '../world/env.js';
import { clamp } from '../core/math.js';

const PROTOCOL = 2;
const RATE = 1 / 15;
const MAX_HIT = 220; // one packet can never claim more than this
const MAX_POSE_JUMP = 16; // metres allowed between two poses inside one fresh sample
const RESYNC_GAP_MS = 500; // after this long without a pose, accept the next one as a resync
// Opposite delay/rate from the local Player so both sides of a duel heal alike.
const REGEN_DELAY = 4.0;
const REGEN_RATE = 4.5; // life per second after REGEN_DELAY quiet seconds

export const validPose = p => Array.isArray(p) && p.length === 7 && p.every(Number.isFinite)
  && Math.abs(p[0]) <= 44 && Math.abs(p[2]) <= 44 && p[1] >= 1 && p[1] <= 9
  && Math.abs(p[3]) < 1e6 && Math.abs(p[4]) <= 1.6 && p[5] >= 0 && p[5] <= 1
  && Number.isInteger(p[6]) && p[6] >= 0 && p[6] <= 3;

const r2 = n => Math.round(n * 100) / 100;
const toVec3 = a => (Array.isArray(a) && a.length === 3 && a.every(Number.isFinite))
  ? new THREE.Vector3(a[0], a[1], a[2]) : null;
const V = (x, y, z) => new THREE.Vector3(x, y, z);

export class OnlineDuel {
  constructor(arena, status) {
    this.a = arena; this.status = status; this.unsub = []; this.closed = false;
    this.role = 0; this.round = 0; this.tick = 0;
    this.started = false; this.starting = false;
    this.localPaused = false; this.remotePaused = false;
    this.rematchLocal = false; this.rematchRemote = false;
    this.hp = [100, 100]; this.healthKey = '';
    this.remoteHitAge = 99;
    this.pendingDamage = 0;
    this.lastSeen = performance.now(); this.lastPoseAt = 0;
    this.timers = new Set();
    this.remoteTarget = new THREE.Vector3(); this.remotePrevious = new THREE.Vector3();
    this.onClosed = null;
  }

  async connect(code, host) {
    this.role = host ? 0 : 1;
    this.status('Connecting to public signaling relays…');
    // Pinned ESM, fetched only after a deliberate online action. No accounts or keys.
    const { joinRoom } = await import(/* @vite-ignore */ 'https://esm.sh/trystero@0.27.0');
    if (this.closed) return;
    this.room = joinRoom({ appId: 'astra-yug-gandiva-duel-v1', identity: 'none', maxUsers: 2 }, code);
    this.pose = this.room.makeAction('pose'); this.event = this.room.makeAction('event');
    this.unsub.push(this.pose.onMessage((p, c) => this.receivePose(p, c.peerId)));
    this.unsub.push(this.event.onMessage((m, c) => this.receive(m, c.peerId)));
    this.unsub.push(this.room.onPeerJoin(({ peerId }) => {
      this.send({ t: 'hello', role: this.role }, peerId);
    }, { replay: true }));
    this.unsub.push(this.room.onPeerLeave(({ peerId }) => {
      if (peerId === this.peer) this.disconnect('Opponent left the field.');
    }));
    this.unsub.push(this.room.onError((err) => {
      const full = err?.code === 'room-full';
      this.status(full ? 'That room is already full. Host a new room or check the code.' : 'Relay/connection problem. Try another network or room.');
    }));
    this.heartbeat = setInterval(() => {
      if (this.closed) return;
      if (this.peer) {
        this.send({ t: 'ping' });
        if (performance.now() - this.lastSeen > 20000) this.disconnect('Opponent disconnected (timeout).');
      }
    }, 1000);
    await this.room.ready;
    if (!this.closed && !this.started) this.status(host ? 'Waiting for opponent… share the join link.' : 'Waiting for host…');
  }

  send(m, target = this.peer) {
    if (!target || this.closed) return;
    this.event.send({ ...m, v: PROTOCOL, r: this.round }, { target }).catch(() => {
      if (!this.closed) this.status('Connection interrupted…');
    });
  }

  /** Runs fn after ms unless the session was left in the meantime. */
  later(ms, fn) {
    const id = setTimeout(() => { this.timers.delete(id); if (!this.closed) fn(); }, ms);
    this.timers.add(id);
    return id;
  }

  receive(m, peer) {
    if (!m || typeof m !== 'object' || m.v !== PROTOCOL || this.closed) return;
    if (m.t === 'hello') {
      if (m.role !== 1 - this.role || (this.peer && this.peer !== peer)) return;
      const first = !this.peer; this.peer = peer; this.lastSeen = performance.now();
      if (first) this.send({ t: 'hello', role: this.role });
      if (this.role === 0 && !this.started) { this.round = 1; this.begin(); this.send({ t: 'start' }); }
      return;
    }
    if (peer !== this.peer) return;
    this.lastSeen = performance.now();
    if (m.t === 'start' && this.role === 1 && !this.started && m.r === 1) { this.round = 1; this.begin(); return; }
    if (m.t === 'rematch') { this.onRematch(); return; }
    if (!this.started) return;
    if (m.t === 'ping') return;
    if (m.t === 'pause') {
      this.remotePaused = !!m.value;
      if (this.remotePaused) {
        if (!this.localPaused) this.a.pause(true);
      } else if (this.a.state === 'pause' && !this.localPaused) {
        // The opponent resumed and we were only frozen because of their pause.
        this.a.resume(true);
      }
      this.status(this.remotePaused ? 'Opponent paused. Resume when both players are ready.' : 'Connected · astra duel');
      return;
    }
    if (m.t === 'health' && this.role === 1 && Array.isArray(m.hp) && m.hp.length === 2
      && m.hp.every(n => Number.isFinite(n) && n >= 0 && n <= 100)) {
      this.hp = m.hp; this.applyHealth();
      return;
    }
    if (m.t === 'hit' && this.role === 0) { this.hostTakeHit(m.d); return; }
    if (m.t === 'cast') { this.playRemoteCast(m); return; }
  }

  // ------------------------------------------------------------ match setup
  begin() {
    const a = this.a;
    this.starting = true; a.start('1v1'); this.starting = false;
    this.started = true;
    this.localPaused = this.remotePaused = false;
    this.rematchLocal = this.rematchRemote = false;
    this.hp = [100, 100]; this.healthKey = ''; this.pendingDamage = 0;
    this.remoteHitAge = 99;
    this.tick = 0;
    a.introT = 0; a.peaceful = false;
    const remote = a.enemies[0];
    this.remote = remote;
    remote.networkControlled = true; remote.noDeath = false;
    remote.maxHp = remote.hp = 100; remote.name = 'Online opponent';
    // Any damage the local astras deal to the opponent rig is routed through the
    // network instead of changing the fighter's own hp.
    remote._origTakeDamage = remote.takeDamage;
    remote.takeDamage = (dmg) => this.dealDamage(dmg);
    // Guest: self-inflicted astra damage (Brahmashira) is reported too, otherwise
    // the host's next health message would simply undo it.
    if (this.role === 1) {
      // The guest's health is owned by the host: no local regen, and any local
      // damage (Brahmashira's self-cost) is reported instead of applied.
      a.player.noRegen = true;
      const orig = a.player.takeDamage;
      this._restoreTake = () => { a.player.takeDamage = orig; a.player.noRegen = false; };
      a.player.takeDamage = (dmg) => {
        const d = Math.max(0, Math.min(MAX_HIT, Number(dmg) || 0));
        if (d > 0 && this.started && !this.closed) this.pendingDamage = Math.min(MAX_HIT, this.pendingDamage + d);
      };
    }
    // Face each other on the field's centre line.
    const side = this.role === 0 ? 1 : -1;
    a.player.hp = a.player.maxHp = 100;
    a.player.pos.set(0, 1.7, side * 14);
    a.player.yaw = this.role === 0 ? 0 : Math.PI;
    a.player._prevYaw = a.player.yaw;
    const other = [0, 1.7, -side * 14, this.role === 0 ? Math.PI : 0, 0, 0, 0];
    this.targetPose = other;
    this.lastPoseAt = performance.now();
    remote.pos.set(0, 0, other[2]);
    remote.vel.set(0, 0, 0);
    a.hud.showHUD(true); a.hud.showRoster(true);
    a.hud.toast('ONLINE ASTRA DUEL', 'Pick an astra (1–=) and cast with left mouse. Click, fast clicks or hold to charge. First warrior to fall loses.', 4600);
    this.status('Connected · astra duel · 100 HP');
  }

  localPose() {
    const p = this.a.player;
    return [r2(p.pos.x), r2(p.pos.y), r2(p.pos.z), r2(p.yaw), r2(p.pitch),
      Math.min(1, Math.max(0, p.charge || 0)),
      (p.parryTimer > 0 ? 1 : 0) | (p.invulnerable > 0 ? 2 : 0)];
  }

  receivePose(p, peer) {
    if (!this.started || peer !== this.peer || !validPose(p)) return;
    const now = performance.now();
    const gap = now - (this.lastPoseAt || now - 67);
    if (gap < 25) return;
    const old = this.targetPose;
    const moved = old ? Math.hypot(p[0] - old[0], p[2] - old[2]) : 0;
    // A long gap is a resync, not a teleport hack: take the pose as-is instead of
    // rejecting every later sample (which used to freeze the remote for good).
    if (old && gap < RESYNC_GAP_MS && moved > Math.min(MAX_POSE_JUMP, gap / 1000 * 20 + .5)) return;
    this.lastPoseAt = now; this.lastSeen = now;
    this.targetPose = p;
  }

  // ------------------------------------------------------------ damage authority
  /** Local astras/stick hit the opponent rig → route the damage to the authority. */
  dealDamage(dmg) {
    const d = Math.max(0, Math.min(MAX_HIT, Number(dmg) || 0));
    if (!this.started || this.closed || d <= 0) return;
    const remote = this.remote;
    if (remote) { remote.hitFlash = Math.max(remote.hitFlash || 0, 0.7); remote._applyMarks?.(); }
    if (this.role === 0) {
      this.hp[1] = Math.max(0, this.hp[1] - d);
      this.remoteHitAge = 0;
      this.applyHealth();
    } else {
      // Batch: venom ticks and snake bites every frame must not flood the channel.
      this.pendingDamage = Math.min(MAX_HIT, this.pendingDamage + d);
    }
  }

  roundHp() { return [r2(this.hp[0]), r2(this.hp[1])]; }

  /** Host: apply the damage the guest's astras dealt to us. */
  hostTakeHit(d) {
    const a = this.a, p = a.player;
    const dmg = Math.max(0, Math.min(MAX_HIT, Number(d) || 0));
    if (!this.started || this.closed || p.dead || dmg <= 0) return;
    if (p.parryTimer > 0) { a.audio.sfx('parry'); a.stats.parries++; return; }
    p.takeDamage(dmg, { heavy: true });
    this.hp[0] = p.hp;
    this.applyHealth();
  }

  applyHealth(sendNow = true) {
    const a = this.a;
    const local = this.hp[this.role], remote = this.hp[1 - this.role];
    const key = this.hp.join(',');
    if (sendNow && this.role === 0 && key !== this.healthKey) { this.healthKey = key; this.send({ t: 'health', hp: this.roundHp() }); }
    if (local < a.player.hp) { a.fx.damageTaken(); a.audio.sfx('hurt'); }
    a.player.hp = local; a.player.dead = local <= 0;
    if (this.remote.hp !== remote) { this.remote.hp = remote; this.remote._drawBar?.(); }
    if (remote <= 0 && !this.remote.dead) this.remote.die();
    if (local <= 0 || remote <= 0) {
      if (a.state === 'pause') a.state = 'fight';
      a._finish(local > 0);
    }
  }

  // ------------------------------------------------------------ astra sync
  /** Called from Powers after the local player casts an astra (before damage lands). */
  castAstra(astra, mode, combo, q, pts) {
    if (this.closed || !this.started || !astra || !this.peer) return;
    const a = this.a, pw = a.powers;
    const m = { t: 'cast', a: astra.id, m: mode, c: combo | 0, q: Math.round(q * 100) / 100 };
    if (astra.id === 'pashupata' && pts && pts.length >= 2) {
      m.o = [r2(pts[0].x), r2(pts[0].y), r2(pts[0].z)];
      m.p = [r2(pts[pts.length - 1].x), r2(pts[pts.length - 1].y), r2(pts[pts.length - 1].z)];
    } else if (astra.id === 'naga' || astra.id === 'gandharva') {
      m.o = [r2(a.player.pos.x), r2(a.player.pos.y), r2(a.player.pos.z)];
      if (astra.id === 'naga') { const t = pw.targetPoint(); m.p = [r2(t.x), r2(t.y), r2(t.z)]; }
    } else if (astra.id === 'anjalika') {
      const o = a.player.muzzle(), t = a._aimPoint();
      m.o = [r2(o.x), r2(o.y), r2(o.z)]; m.p = [r2(t.x), r2(t.y), r2(t.z)];
    } else if (astra.id === 'indra') {
      const t = a._aimPoint(); m.p = [r2(t.x), r2(t.y), r2(t.z)];
    } else {
      const t = pw.targetPoint(); m.p = [r2(t.x), r2(t.y), r2(t.z)];
    }
    this.send(m);
  }

  /** Replay the opponent's astra as visuals only — the caster already resolved its damage. */
  playRemoteCast(m) {
    const astra = ASTRAS.find((x) => x.id === m.a);
    if (!astra) return;
    const a = this.a, fx = a.fx, audio = a.audio, nature = a.nature;
    let p = toVec3(m.p), o = toVec3(m.o);
    p = p ? new THREE.Vector3(clamp(p.x, -46, 46), clamp(p.y, 0.1, 40), clamp(p.z, -46, 46)) : null;
    if (o) o = new THREE.Vector3(clamp(o.x, -46, 46), clamp(o.y, 0.2, 12), clamp(o.z, -46, 46));
    if (!p && !o) return;
    const hold = m.m === 'hold';
    const combo = clamp(Number.isInteger(m.c) ? m.c : 1, 1, 3);
    const q = clamp(+m.q || 0, 0, 1);
    const gy = p ? terrainHeight(p.x, p.z) : 0;
    const ground = p ? V(p.x, gy, p.z) : null;
    const id = astra.id;
    audio?.attack({ type: 'cast', astra: id, position: p || o, power: hold ? 1.2 : .8 });
    const burst = (pos, scale, mandala = false) => fx.astraBurst(pos, astra, { scale, mandala, groundY: terrainHeight(pos.x, pos.z) + 0.06 });

    switch (id) {
      case 'agni': {
        const r = hold ? 6.5 + q * 3 : 3.2 + combo * .6;
        if (hold) {
          fx.beam(V(p.x + 1.5, 36, p.z - 1), V(p.x, gy + .2, p.z), astra.color2, 1.6);
          nature?.flameColumn(V(p.x, gy, p.z), { radius: 2.4 + q, height: 13 + q * 4, life: 1.9 });
          nature?.flameColumn(V(p.x + 1.6, gy, p.z - 1.2), { radius: 1.3, height: 7, life: 1.4 });
          nature?.shockDome(V(p.x, gy + 1.2, p.z), { radius: 5 + q * 1.5, life: .65, colors: [0xff5a1a, 0xffe6a0] });
          burst(V(p.x, gy + .4, p.z), 1.3 + q * .5, true);
          a.destruction?.blast({ x: p.x, y: gy, z: p.z }, r, astra, { scale: 1.1 + q * .3 });
        } else {
          nature?.flameColumn(V(p.x, gy, p.z), { radius: r * .42, height: 4.2 + combo * 1.2, life: 1.25 });
          burst(V(p.x, gy + .4, p.z), .75 + combo * .1);
        }
        fx.sparkBurst(ground, { count: hold ? 70 : 22 + combo * 8, color: 0xffb040, speed: hold ? 16 : 9, size: .8, life: 1.0, gravity: 6, up: .6 });
        fx.dustBurst({ x: p.x, y: gy + .3, z: p.z }, { count: hold ? 18 : 12, color: 0x3a2a22, speed: 7, size: 3, life: 2, up: .5 });
        a.elements?.ignite(p.x, p.z, r, hold ? 1.5 + q * .4 : 1 + combo * .12);
        fx.groundGlow?.(p.x, gy + .07, p.z, r * 1.8, 0xff6a1e, hold ? 3.4 : 2.2);
        fx.pulseRing?.(V(p.x, gy + .08, p.z), r * 1.25, 0xffb347, .5, gy + .08);
        fx.flash(hold ? 0xffa040 : 0xffd27a, hold ? .25 : .1);
        break;
      }
      case 'varuna': {
        const r = hold ? 9 + q * 3 : 4.6 + combo * .8;
        a.elements?.water(p.x, p.z, r, hold ? 1.5 + q * .5 : 1 + combo * .15);
        nature?.waterCrown(V(p.x, gy, p.z), { radius: r * (hold ? 1.15 : .95), height: hold ? 6.5 + q * 2 : 3.6 + combo * .6, life: 1.3 });
        fx.pulseRing?.(V(p.x, gy + .07, p.z), r * (hold ? 1.4 : 1.15), 0x8fd8ff, .6, gy + .07);
        burst(V(p.x, gy + .3, p.z), hold ? 1.25 + q * .3 : .8);
        fx.sparkBurst({ x: p.x, y: gy + .5, z: p.z }, { count: hold ? 70 : 24 + combo * 8, color: 0x8fd8ff, speed: hold ? 16 : 9, size: .65, life: 1, gravity: 10, up: .8, spread: 1.4 });
        fx.dustBurst({ x: p.x, y: gy + .3, z: p.z }, { count: hold ? 26 : 12, color: 0xa8d8f0, speed: 6, size: 2.8, life: 1.6, up: .4 });
        fx.grade?.(0x5fb0ff, hold ? .28 : .18);
        if (hold) fx.flash(0x9fdcff, .2);
        break;
      }
      case 'vayu': {
        const quench = hold || combo >= 3;
        const r = quench ? 10 + q * 4 : 9;
        a.elements?.wind(p.x, p.z, r, quench ? 'quench' : 'stoke', quench ? 1.4 + q * .8 : 1 + combo * .3);
        nature?.windFunnel(V(p.x, gy, p.z), { radius: quench ? 6.5 + q * 2 : 4.2 + combo * .5, height: quench ? 15 + q * 4 : 8 + combo, life: quench ? 1.7 : 1.3, twist: 2.8, funnel: quench ? .55 : .4 });
        fx.dustBurst({ x: p.x, y: gy + .5, z: p.z }, { count: quench ? 30 : 16, color: 0xdfeee6, speed: quench ? 13 : 8, size: 2.8, life: 1.5, up: .4, spread: 2 });
        fx.sparkBurst({ x: p.x, y: gy + .6, z: p.z }, { count: quench ? 44 : 22, color: 0xffffff, speed: quench ? 18 : 12, size: .55, life: .8, gravity: -1, up: .4 });
        fx.groundGlow?.(p.x, gy + .07, p.z, r * 1.25, 0xbfe6d9, 1.3);
        fx.pulseRing?.(V(p.x, gy + .08, p.z), 5.4, 0xcfeede, .45, gy + .08);
        fx.grade?.(0xbfe6d9, quench ? .24 : .14);
        if (quench) fx.flash(0xdff4ee, .12);
        break;
      }
      case 'naga': {
        const origin = o || p;
        const count = hold ? Math.round(10 + q * 8) : 6 + (combo - 1) * 3;
        const target = p || o;
        a.snakes.spawn(origin, target, { count, guard: !!p && Math.hypot(p.x - origin.x, p.z - origin.z) < 5.2, passive: true });
        const og = terrainHeight(origin.x, origin.z);
        fx.sparkBurst({ x: origin.x, y: og + .3, z: origin.z }, { count: 26, color: 0x6aff8a, speed: 7, size: .6, life: .8, gravity: 8, up: .4, spread: 1.4 });
        fx.pulseRing?.(V(origin.x, og + .08, origin.z), 3.6, 0x54d16b, .45, og + .08);
        fx.grade?.(0x54d16b, .22);
        break;
      }
      case 'gandharva': {
        const origin = o || p;
        const count = hold ? 8 : 4 + (combo - 1) * 2;
        a.illusions.spawn(origin, count, [], true);
        fx.sparkBurst({ x: origin.x, y: 1.3, z: origin.z }, { count: 34, color: 0xc58bff, speed: 8, size: .7, life: .9, gravity: -1, up: .7 });
        fx.grade?.(0xc58bff, .3);
        break;
      }
      case 'sammohana': {
        const r = hold ? 10 + q * 3 : 7 + combo * 1.1;
        burst(V(p.x, gy + .35, p.z), 1.0 + combo * .1);
        nature?.shockDome(V(p.x, gy + .9, p.z), { radius: r * .72, life: .7, colors: [0xd070ff, 0xffe6ff] });
        fx.groundGlow?.(p.x, gy + .07, p.z, r * 2.1, 0xffd0e6, hold ? 2.6 : 2.0);
        for (let k = 0; k < 8; k++) {
          const ang = (k / 8) * Math.PI * 2;
          fx.sparkBurst({ x: p.x + Math.cos(ang) * r * .7, y: gy + .5, z: p.z + Math.sin(ang) * r * .7 }, { count: 4, color: 0xffe6f2, speed: 2.5, size: .55, life: 1.4, gravity: -1, up: 1 });
        }
        fx.grade?.(0xffd0e6, .26);
        break;
      }
      case 'indra': {
        if (hold) {
          const r = 8 + q * 3;
          fx.lightning([V(p.x - 5, 34, p.z - 3), V(p.x, 14, p.z), V(p.x, .4, p.z)], astra);
          fx.lightning([V(p.x + 6, 32, p.z + 2), V(p.x, .4, p.z)], astra);
          fx.beam(V(p.x, 36, p.z), V(p.x, .2, p.z), astra.color2, 1.8 + q);
          burst(V(p.x, gy + .5, p.z), 1.6 + q * .4, true);
          nature?.shockDome(V(p.x, gy + 1.2, p.z), { radius: r * .9, life: .8, colors: [0x6a8cff, 0xffffff] });
          fx.pulseRing?.(V(p.x, gy + .08, p.z), r * 1.4, 0xbfd4ff, .75, gy + .08);
          a.destruction?.blast({ x: p.x, y: gy, z: p.z }, r, astra, { scale: 1.2 + q * .3 });
          fx.flash(0xdfeaff, .7); fx.grade?.(0xbfd4ff, .32, { ca: .45 });
        } else {
          fx.lightning([V(p.x + (Math.random() - .5) * 4, 28, p.z + (Math.random() - .5) * 4), V(p.x, .4, p.z)], astra);
          burst(V(p.x, gy + .5, p.z), .85 + combo * .08);
          nature?.shockDome(V(p.x, gy + .8, p.z), { radius: 4.2 + combo * .4, life: .55, colors: [0x6a8cff, 0xffffff] });
          fx.pulseRing?.(V(p.x, gy + .08, p.z), 7 + combo, 0xbfd4ff, .6, gy + .08);
          fx.flash(0xcfdfff, .3); fx.grade?.(0xbfd4ff, .18 + combo * .04, { ca: .22 });
        }
        fx.sparkBurst(ground, { count: hold ? 80 : 34, color: 0xd8e8ff, speed: hold ? 20 : 13, size: .7, life: .8, gravity: 10, up: .6, spread: 1.5 });
        fx.dustBurst({ x: p.x, y: gy + .3, z: p.z }, { count: hold ? 24 : 10, color: 0x8a8474, speed: 8, size: 3.2, life: 1.8, up: .3, spread: 2 });
        break;
      }
      case 'brahma':
      case 'brahmashira': {
        const many = id === 'brahmashira';
        const scale = hold ? 1.2 + q * .35 : 1;
        const radius = many ? 13.5 : (hold ? 12 + q * 3 : 10);
        a.env?.setSky?.({ dark: many ? 1 : 0, storm: 1, tintAmt: .85, tint: many ? 0x1a0a16 : 0x3a2a55 });
        if (many) a.env?.setStars?.(1);
        fx.flash(many ? 0x3a1a4a : 0x6a4a9a, .22);
        fx.grade?.(many ? 0xc86bff : 0xbfa8ff, .3);
        fx.groundTelegraph?.(ground, radius, astra.color, many ? 1.9 : 1.15);
        const count = many ? 5 : 1;
        let left = count;
        const done = () => {
          a.env?.setSky?.({ dark: 0, storm: 0, tintAmt: 0 });
          if (many) a.env?.setStars?.(0);
        };
        for (let k = 0; k < count; k++) {
          const ang = (k / count) * Math.PI * 2 + .4;
          const sky = many
            ? V(clamp(p.x + Math.cos(ang) * 7.5, -60, 60), 15 + (k % 2) * 4.5, clamp(p.z + Math.sin(ang) * 7.5, -60, 60))
            : V(p.x + (Math.random() - .5) * 3, 16 + Math.random() * 3, p.z + (Math.random() - .5) * 3);
          const color = many ? (k % 2 ? 0xff8a5c : 0xc86bff) : 0xffe9b0;
          a.blackHoles.open(sky, {
            astraId: id, scale: scale * (many ? .95 + (k === 0 ? .35 : 0) : 1),
            life: many ? 1.55 + k * .16 + (hold ? q * .4 : 0) : (hold ? 1.4 + q * .3 : 1.15),
            color,
            onBurst: () => {
              left--;
              const off = many ? V((Math.random() - .5) * 4.5, 0, (Math.random() - .5) * 4.5) : V(0, 0, 0);
              const bp = V(clamp(p.x + off.x, -46, 46), terrainHeight(clamp(p.x + off.x, -46, 46), clamp(p.z + off.z, -46, 46)), clamp(p.z + off.z, -46, 46));
              burst(V(bp.x, bp.y + .5, bp.z), many ? 1.35 : 1.6 + scale * .4, true);
              fx.sparkBurst(bp, { count: many ? 50 : 70, color, speed: 17, size: .8, life: 1.0, gravity: 6, up: .6, spread: 1.4 });
              fx.dustBurst({ x: bp.x, y: bp.y + .3, z: bp.z }, { count: 18, color: 0x3a2a36, speed: 8, size: 3.4, life: 2.1, up: .4, spread: 2 });
              nature?.shockDome(V(bp.x, bp.y + 1.3, bp.z), { radius: many ? 8 : radius * .8, life: .8, colors: [0xc86bff, 0xffe0c8] });
              a.destruction?.blast({ x: bp.x, y: bp.y, z: bp.z }, many ? 8.5 : radius * .8, astra, { scale: .95 + scale * .25 });
              a.env?.react?.(bp.x, bp.z, radius * .7, { scorch: .75, flatten: .9, ember: .3 });
              if (left <= 0) {
                fx.beam(V(p.x, 42, p.z), V(p.x, .2, p.z), 0xfff2cc, many ? 2.6 : 1.8);
                burst(V(p.x, gy + .6, p.z), many ? 2.4 + (hold ? q * .5 : 0) : 1.6 + scale * .4, true);
                fx.sparkBurst(ground, { count: many ? 110 : 70, color: 0xffd0b0, speed: 22, size: .9, life: 1.2, gravity: 8, up: .7, spread: 1.6 });
                nature?.shockDome(V(p.x, gy + 1.5, p.z), { radius: many ? 11 : radius * .85, life: .9, colors: [0xc86bff, 0xffe0c8] });
                if (many) nature?.flameColumn(V(p.x, gy, p.z), { radius: 3.2, height: 16, life: 1.8, colors: [0xff3a2a, 0xffb060, 0xfff0d0] });
                a.destruction?.blast({ x: p.x, y: gy, z: p.z }, many ? 13 : radius, astra, { scale: many ? 1.4 : 1.2 + scale * .3 });
                fx.flash(0xfff0c8, .5);
                done();
              }
            },
          });
        }
        for (let k = 0; k < 4; k++) {
          this.later(250 + k * 300, () => {
            const ang = Math.random() * Math.PI * 2;
            const sx = p.x + Math.cos(ang) * 7.5, sz = p.z + Math.sin(ang) * 7.5;
            fx.lightning([V(sx, 16 + Math.random() * 4, sz), V(p.x + (Math.random() - .5) * 3, gy + .4, p.z + (Math.random() - .5) * 3)], astra);
          });
        }
        break;
      }
      case 'rudra': {
        const n = hold ? 7 : 3;
        const dur = hold ? 2.8 : 1.7;
        const radius = hold ? 5.2 : 4.2;
        const spread = hold ? 11 : 8;
        a.env?.setSky?.({ storm: 1, tintAmt: .75, tint: 0x3a4a72 });
        fx.flash(0x8fa8d8, .15); fx.grade?.(0xff5a3a, .26);
        fx.groundTelegraph?.(ground, spread * .85, astra.color, dur);
        for (let k = 0; k < n; k++) {
          this.later(120 + k * (dur / n) * 1000, () => {
            const x = clamp(p.x + (Math.random() - .5) * 2 * spread, -46, 46);
            const z = clamp(p.z + (Math.random() - .5) * 2 * spread, -46, 46);
            const y = terrainHeight(x, z);
            fx.lightning([V(x + (Math.random() - .5) * 6, 30, z + (Math.random() - .5) * 6), V(x, .4, z)], astra);
            fx.astraBurst(V(x, y, z), astra, { scale: .8, groundY: y + .06 });
            nature?.shockDome(V(x, y + .9, z), { radius: 3.6, life: .5, colors: [0xff4a3a, 0xffd0b0] });
            fx.sparkBurst(V(x, y, z), { count: 30, color: 0xffb199, speed: 13, size: .6, life: .8, gravity: 10, up: .6 });
            fx.dustBurst({ x, y: y + .3, z }, { count: 12, color: 0x7a6e64, speed: 6, size: 2.8, life: 1.6, up: .3 });
            fx.grade?.(0xff6a4a, .16, { ca: .18 });
            audio?.attack({ type: 'impact', astra: 'rudra', position: V(x, y, z) });
            if (k === n - 1) this.later(700, () => a.env?.setSky?.({ storm: 0, tintAmt: 0 }));
          });
        }
        break;
      }
      case 'anjalika': {
        const origin = o || V(p.x, gy + 1.6, p.z + 6);
        const dist = Math.max(1, origin.distanceTo(ground));
        fx.pulseRing?.(V(origin.x, terrainHeight(origin.x, origin.z) + .09, origin.z), 5.5, astra.color, .42, terrainHeight(origin.x, origin.z) + .09);
        fx.beam(origin, V(p.x, gy + .6, p.z), 0xffb040, .8);
        fx.flash(0xffe0a0, .22);
        this.later(Math.max(60, dist / 92 * 1000), () => {
          burst(V(p.x, gy + .6, p.z), 1.7, true);
          fx.beam(V(p.x, 40, p.z), V(p.x, .2, p.z), 0xfff2cc, 2.2);
          fx.sparkBurst(ground, { count: 90, color: 0xffd070, speed: 22, size: .85, life: 1.2, gravity: 9, up: .7, spread: 1.5 });
          fx.dustBurst({ x: p.x, y: gy + .4, z: p.z }, { count: 26, color: 0x6a5a48, speed: 11, size: 4, life: 2.4, up: .35, spread: 2.2 });
          nature?.shockDome(V(p.x, gy + 1.4, p.z), { radius: 4.6, life: .8, colors: [0xffb040, 0xfff6d8] });
          nature?.flameColumn(V(p.x, gy, p.z), { radius: 1.9, height: 10, life: 1.5 });
          a.destruction?.blast({ x: p.x, y: gy, z: p.z }, 5.3, astra, { scale: 1.2 });
          fx.flash(0xffe8b0, .5); fx.grade?.(0xffc060, .3, { haze: .5 });
        });
        break;
      }
      case 'pashupata': {
        const line = a.powers?.pashupata;
        if (!line || !o || !p) break;
        line.begin();
        const dist = o.distanceTo(p);
        const steps = Math.max(1, Math.ceil(dist / 3));
        for (let i = 0; i <= steps; i++) line.addPoint(o.clone().lerp(p, i / steps));
        const pts = line.end();
        if (pts) {
          for (let i = 0; i < pts.length; i += 2) {
            const v = V(pts[i].x, pts[i].y + .12, pts[i].z);
            fx.sparkBurst(v, { count: 6, color: 0xe6d0ff, speed: 5, size: .55, life: .75, gravity: 2, up: .3 });
          }
          for (const end of [o, p]) {
            const ey = Math.max(.1, terrainHeight(end.x, end.z) + .08);
            fx.pulseRing(V(end.x, ey, end.z), 3.4, 0xd7b3ff, .6, ey);
          }
          const mid = o.clone().lerp(p, .5);
          const my = Math.max(.1, terrainHeight(mid.x, mid.z) + .09);
          fx.pulseRing(V(mid.x, my, mid.z), 6.2, 0xbf94ff, .7, my);
          audio?.attack({ type: 'impact', astra: 'pashupata', position: mid });
        }
        fx.flash(0xfff4e2, .5); fx.grade?.(0x9d6bff, .34, { ca: .4 });
        break;
      }
      default:
        burst(V(p.x, gy + .5, p.z), 1.0);
        break;
    }
  }

  // ------------------------------------------------------------ per fixed step
  step(dt, input) {
    const a = this.a, p = a.player;
    if (this.closed) return;
    if (this.remotePaused) { a.hud.updatePlayer(p); return; }
    // The click that captures the pointer also emits mousedown; don't let it cast
    // until the mouse is actually captured (unless pointer lock is unavailable).
    const view = (input.touchMode || input.locked || input.lockBlocked || !input.noFireView)
      ? input : input.noFireView();
    p.look(view.mouse.dx, view.mouse.dy);
    p.update(dt, view);
    if (p.pendingStickHit) { p.pendingStickHit = false; a._stickStrike(); }
    a.elements.update(dt, a.time, a.enemies);
    a.blackHoles.update(dt, a.time);
    a.powers.update(dt, view, a.time);
    a.powers.tickVenom(dt);
    a._updateHoming();
    const target = this.targetPose;
    if (target) {
      this.remotePrevious.copy(this.remote.pos);
      this.remoteTarget.set(target[0], target[1] - 1.7, target[2]);
      this.remote.pos.lerp(this.remoteTarget, 1 - Math.exp(-18 * dt));
      this.remote.vel.copy(this.remote.pos).sub(this.remotePrevious).multiplyScalar(1 / Math.max(.001, dt));
      this.remote.yaw = target[3] + Math.PI;
      this.remote.aiming = target[5] > 0;
      this.remote.aimPose = this.remote.aiming ? 1 : 0;
      this.remote.aimDraw = target[5];
      this.remote.update(dt, {});
    }
    a.arrows.update(dt);
    a._updateTargetHint?.();
    if (this.role === 0) {
      // The host also regenerates the guest's health (its own is healed by Player).
      this.remoteHitAge += dt;
      if (this.hp[1] < 100 && !this.remote.dead && this.remoteHitAge > REGEN_DELAY) {
        this.hp[1] = Math.min(100, this.hp[1] + REGEN_RATE * dt);
        this.remote.hp = this.hp[1]; this.remote._drawBar?.();
      }
      this.hp[0] = p.hp;
      // No immediate packet here: regeneration would otherwise send 60×/s. The
      // 15 Hz health tick below carries both totals; real hits still send at once.
      this.applyHealth(false);
    }
    a.hud.updatePlayer(p);
    a._updateRoster();
    this.tick += dt;
    if (this.tick >= RATE) {
      this.tick %= RATE;
      if (this.peer) this.pose.send(this.localPose(), { target: this.peer }).catch(() => {});
      if (this.role === 0) { this.healthKey = this.hp.join(','); this.send({ t: 'health', hp: this.roundHp() }); }
      else if (this.pendingDamage > 0) { this.send({ t: 'hit', d: r2(this.pendingDamage) }); this.pendingDamage = 0; }
    }
  }

  cancelGesture() { this.a.powers?._cancelGesture?.(); }

  pause(value) {
    this.localPaused = !!value;
    if (value) this.cancelGesture();
    this.send({ t: 'pause', value: !!value });
  }

  // ------------------------------------------------------------ rematch / exit
  requestRematch() {
    if (this.closed || !this.peer) return false;
    this.rematchLocal = true;
    this.send({ t: 'rematch' });
    if (this.rematchRemote) this.startRematch();
    else this.status('Rematch offered — waiting for your opponent…');
    return true;
  }

  onRematch() {
    if (this.closed) return;
    this.rematchRemote = true;
    if (this.rematchLocal) this.startRematch();
    else this.status('Your opponent wants a rematch — press FIGHT AGAIN.');
  }

  startRematch() {
    this.rematchLocal = this.rematchRemote = false;
    this.started = false;
    this.begin();
  }

  disconnect(message) {
    if (this.closed) return;
    this.status(message);
    this.leave();
    this.a.onlineEnded?.(message);
  }

  leave() {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.heartbeat);
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
    for (const off of this.unsub) off?.();
    this.unsub = [];
    this.room?.leave().catch(() => {});
    const a = this.a;
    a.arrows.onImpact = null; a.arrows.visualOnly = false; a.arrows.online = false;
    // Put the real damage functions back so offline play is unaffected.
    this._restoreTake?.(); this._restoreTake = null;
    if (this.remote?._origTakeDamage) { this.remote.takeDamage = this.remote._origTakeDamage; this.remote._origTakeDamage = null; }
    this.onClosed?.();
  }
}
