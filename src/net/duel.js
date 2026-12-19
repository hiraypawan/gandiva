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
    // long-distance smoothing: snapshots are interpolated a little in the past
    this.poseBuf = [];
    this.interpDelay = 90;
    this.rtt = 0;
    this._poseJitter = 0;
    this._pingSeq = 0; this._pingAt = 0; this._pingShown = 0;
    this.remoteTarget = new THREE.Vector3(); this.remotePrevious = new THREE.Vector3();
    this.onClosed = null;
    this.helloTimer = 0; this.statusTimer = 0; this.waitStart = 0; this._onPageHide = null;
    this.code = ''; this.host = false;
  }

  /** Broadcast a hello (periodically until the match starts so a lost packet or a
   *  late-opening strategy channel can never leave both sides waiting forever). */
  sendHello() {
    if (this.closed || this.started) return;
    this.event?.send({ t: 'hello', role: this.role, v: PROTOCOL, r: this.round }).catch(() => {});
  }

  async connect(code, host) {
    this.role = host ? 0 : 1;
    this.host = !!host; this.code = code;
    this.status('Connecting to signaling relays…');
    // Bundled multi-strategy transport (Nostr + MQTT + BitTorrent trackers in
    // parallel). Trystero 0.27's default entry is Nostr-only, which left host/join
    // dead whenever those relays were slow or blocked.
    const { joinMultiRoom } = await import('./transport.js');
    if (this.closed) return;
    // Optional TURN relays for strict NAT / mobile carriers. Provide them with
    // window.ASTRA_TURN = [{ urls: 'turn:host:3478', username: 'u', credential: 'p' }].
    const turn = (typeof window !== 'undefined' && Array.isArray(window.ASTRA_TURN)) ? window.ASTRA_TURN : null;
    const relays = (typeof window !== 'undefined' && window.ASTRA_RELAYS) ? window.ASTRA_RELAYS : null;
    const roomCfg = {
      appId: 'astra-yug-gandiva-duel-v1', identity: 'none', maxUsers: 2,
      // extra STUN so direct P2P succeeds on more home routers / dual-stack mobile
      rtcConfig: { iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' },
        { urls: 'stun:stun.cloudflare.com:3478' },
        { urls: 'stun:stun.relay.metered.ca:80' },
      ] },
    };
    if (turn && turn.length) roomCfg.turnConfig = turn;
    this.room = joinMultiRoom(roomCfg, code, relays ? { relays } : undefined);
    this.pose = this.room.makeAction('pose'); this.event = this.room.makeAction('event');
    this.unsub.push(this.pose.onMessage((p, c) => this.receivePose(p, c.peerId)));
    this.unsub.push(this.event.onMessage((m, c) => this.receive(m, c.peerId)));
    this.unsub.push(this.room.onPeerJoin(({ peerId }) => {
      if (this.closed) return;
      if (this.peer && this.peer !== peerId) return;
      this.peer = peerId; this.lastSeen = performance.now();
      this.sendHello();
      if (!this.started) this.status('Opponent found — linking…');
    }, { replay: true }));
    this.unsub.push(this.room.onPeerLeave(({ peerId }) => {
      if (!this.closed && peerId === this.peer) this.disconnect('Opponent left the field.');
    }));
    this.unsub.push(this.room.onError((err) => {
      if (this.closed) return;
      const full = err?.code === 'room-full';
      this.status(full ? 'That room is already full. Host a new room or check the code.' : 'Relay problem on one channel — other relays are still trying…');
    }));
    this.heartbeat = setInterval(() => {
      if (this.closed) return;
      if (this.peer) {
        this._pingSeq++;
        this._pingAt = performance.now();
        this.send({ t: 'ping', k: this._pingSeq });
        if (this.lastSeen && performance.now() - this.lastSeen > 20000) this.disconnect('Opponent disconnected (timeout).');
      }
    }, 1000);
    // hello retries until the match starts (covers lost packets + late channels)
    this.helloTimer = setInterval(() => this.sendHello(), 900);
    this.waitStart = performance.now();
    // live waiting status: which relays are ready / how long the guest has waited
    this.statusTimer = setInterval(() => this._waitStatus(), 1500);
    // leaving / refreshing the tab must tell the opponent right away
    this._onPageHide = () => this.leave();
    window.addEventListener('pagehide', this._onPageHide);
    await this.room.ready;
    if (this.closed) return;
    if (this.room.getReadyStrategies && this.room.getReadyStrategies().length === 0) {
      throw new Error('signaling-unreachable');
    }
    this.sendHello();
    this._waitStatus();
  }

  _waitStatus() {
    if (this.closed || this.started) return;
    const ready = this.room?.getReadyStrategies?.() || [];
    const linked = this.room?.getConnectedStrategies?.() || [];
    const waited = performance.now() - this.waitStart;
    if (this.peer) {
      this.status('Opponent found — linking…');
      return;
    }
    const via = linked.length ? ` via ${linked.join(' + ')}` : '';
    if (this.host) {
      this.status(waited > 4000
        ? `Waiting for opponent… share the join link (relays: ${ready.join(' + ') || 'connecting'})`
        : 'Waiting for opponent… share the join link.');
    } else if (waited > 12000) {
      this.status(`No host answered yet — check the code ${this.code} and that the host tab is open. Still trying…${via}`);
    } else {
      this.status(`Looking for the host of ${this.code}…${via}`);
    }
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
      if (m.role !== 1 - this.role) return;
      if (this.peer && this.peer !== peer) return;
      const first = !this.peer; this.peer = peer; this.lastSeen = performance.now();
      // answer every hello until the match starts: a lost reply or a strategy
      // channel that opens later can never leave both sides waiting forever
      if (!this.started && (first || this.role === 1)) this.send({ t: 'hello', role: this.role });
      if (this.role === 0 && !this.started) { this.round = 1; this.send({ t: 'start' }); this.begin(); }
      return;
    }
    if (m.t === 'bye') { if (peer === this.peer) this.disconnect('Opponent left the field.'); return; }
    if (peer !== this.peer) return;
    this.lastSeen = performance.now();
    if (m.t === 'start' && this.role === 1 && !this.started && m.r === 1) { this.round = 1; this.begin(); return; }
    if (m.t === 'rematch') { this.onRematch(); return; }
    if (!this.started) return;
    if (m.t === 'ping') { if (Number.isFinite(m.k)) this.send({ t: 'pong', k: m.k }); return; }
    if (m.t === 'pong') {
      if (m.k === this._pingSeq && this._pingAt) {
        const r = Math.max(0, performance.now() - this._pingAt);
        this.rtt = this.rtt ? this.rtt * 0.7 + r * 0.3 : r;
      }
      return;
    }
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
    clearInterval(this.helloTimer); this.helloTimer = 0;
    clearInterval(this.statusTimer); this.statusTimer = 0;
    this.starting = true; a.start('1v1'); this.starting = false;
    this.started = true;
    this.localPaused = this.remotePaused = false;
    this.rematchLocal = this.rematchRemote = false;
    this.hp = [100, 100]; this.healthKey = ''; this.pendingDamage = 0;
    this.remoteHitAge = 99;
    this.poseBuf = []; this.targetPose = null; this.lastPoseAt = 0; this._healthKeep = 1.0;
    this.interpDelay = 90; this._poseJitter = 0;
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
    const hadLast = !!this.lastPoseAt;
    const gap = now - (this.lastPoseAt || now - 66.7);
    if (gap < 25) return;
    const old = this.targetPose;
    const moved = old ? Math.hypot(p[0] - old[0], p[2] - old[2]) : 0;
    // A long gap is a resync, not a teleport hack: take the pose as-is instead of
    // rejecting every later sample (which used to freeze the remote for good).
    // The per-sample allowance covers dodges and astra knockback (~30 m/s) so a
    // real dodge is never mistaken for a teleport and dropped.
    const allow = Math.min(MAX_POSE_JUMP, Math.max(3.5, gap / 1000 * 34 + 1.0));
    if (old && gap < RESYNC_GAP_MS && moved > allow) return;
    // arrival jitter estimate (ignore resync gaps)
    if (hadLast && gap < RESYNC_GAP_MS) {
      this._poseJitter = this._poseJitter * 0.85 + Math.abs(gap - 66.7) * 0.15;
    } else {
      this._poseJitter = 0;
    }
    this.lastPoseAt = now; this.lastSeen = now;
    this.targetPose = p;
    const buf = this.poseBuf || (this.poseBuf = []);
    buf.push({ t: now, p: p.slice() });
    if (buf.length > 26) buf.shift();
  }

  /** Interpolate the opponent slightly in the past (adaptive to RTT and packet
   *  jitter) so long-distance matches glide instead of stuttering packet by
   *  packet; on a brief gap the last velocity is extrapolated (capped). */
  _updateRemotePose(dt) {
    const buf = this.poseBuf;
    if (!buf || !buf.length) return;
    const remote = this.remote;
    if (!remote) return;
    const now = performance.now();
    // desired buffer: a fraction of RTT + jitter compensation, 60..260 ms
    const want = Math.min(260, Math.max(60, 45 + this.rtt * 0.25 + this._poseJitter * 1.6));
    this.interpDelay += (want - this.interpDelay) * Math.min(1, dt * 1.2);
    const rt = now - this.interpDelay;
    const n = buf.length;
    let a, b = null;
    if (n === 1 || rt <= buf[0].t) { a = buf[0]; b = n > 1 ? buf[1] : null; }
    else if (rt >= buf[n - 1].t) { a = buf[n - 1]; b = null; }
    else {
      a = buf[n - 2]; b = buf[n - 1];
      for (let i = n - 1; i > 0; i--) {
        if (buf[i - 1].t <= rt) { a = buf[i - 1]; b = buf[i]; break; }
      }
    }
    let x, y, z, yaw, aim, flags;
    if (b) {
      const span = Math.max(1, b.t - a.t);
      const k = Math.min(1, Math.max(0, (rt - a.t) / span));
      x = a.p[0] + (b.p[0] - a.p[0]) * k;
      y = a.p[1] + (b.p[1] - a.p[1]) * k;
      z = a.p[2] + (b.p[2] - a.p[2]) * k;
      let dy = b.p[3] - a.p[3];
      if (dy > Math.PI) dy -= Math.PI * 2; else if (dy < -Math.PI) dy += Math.PI * 2;
      yaw = a.p[3] + dy * k;
      aim = a.p[5] + (b.p[5] - a.p[5]) * k;
      flags = k < 0.5 ? a.p[6] : b.p[6];
    } else {
      // extrapolate the latest segment briefly (max 180 ms, speed clamped)
      const prev = n > 1 ? buf[n - 2] : a;
      const dtp = Math.max(1, a.t - prev.t) / 1000;
      const ex = Math.min(0.18, Math.max(0, (rt - a.t) / 1000));
      let vx = (a.p[0] - prev.p[0]) / dtp, vz = (a.p[2] - prev.p[2]) / dtp;
      const sp = Math.hypot(vx, vz);
      if (sp > 14) { const k = 14 / sp; vx *= k; vz *= k; }
      x = a.p[0] + (Number.isFinite(vx) ? vx * ex : 0);
      y = a.p[1];
      z = a.p[2] + (Number.isFinite(vz) ? vz * ex : 0);
      yaw = a.p[3]; aim = a.p[5]; flags = a.p[6];
    }
    x = clamp(x, -46, 46); z = clamp(z, -46, 46); y = clamp(y, 0.12, 40);
    this.remotePrevious.copy(remote.pos);
    this.remoteTarget.set(x, y - 1.7, z);
    remote.pos.copy(this.remoteTarget);
    remote.vel.copy(remote.pos).sub(this.remotePrevious).multiplyScalar(1 / Math.max(.001, dt));
    remote.yaw = yaw + Math.PI;
    remote.aiming = aim > 0;
    remote.aimPose = aim > 0 ? 1 : 0;
    remote.aimDraw = aim;
    remote.update?.(dt, {});
    // prune snapshots older than the interpolation window
    while (buf.length > 2 && buf[0].t < rt - 600) buf.shift();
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
    // The guest reports raw damage; clamp it to the ceiling a single astra can
    // legitimately deal (venom/snake ticks arrive as many small packets).
    const cap = Math.min(MAX_HIT, 260);
    const dmg = Math.max(0, Math.min(cap, Number(d) || 0));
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
    // element-true remote visuals (no shared plasma burst — same language as the caster)
    const burst = (pos, scale, kind = id) => {
      const y = terrainHeight(pos.x, pos.z);
      if (kind === 'varuna') { nature?.waterSurge(pos, { radius: 4.6 * scale, height: 2.4 * scale, life: 1.15, power: scale }); return; }
      if (kind === 'vayu') { nature?.cyclone(pos, { radius: 4.4 * scale, height: 10 * scale, life: 1.5, power: scale }); return; }
      if (kind === 'agni' || kind === 'anjalika' || kind === 'brahmashira') { nature?.fireBloom(pos, { radius: 3.2 * scale, height: 8 * scale, life: 1.4, power: scale }); return; }
      if (kind === 'indra' || kind === 'rudra') { nature?.shockDome({ x: pos.x, y: y + 0.9, z: pos.z }, { radius: 4.4 * scale, life: 0.45, colors: [0x7a9cff, 0xffffff] }); return; }
      if (kind === 'sammohana') { fx.pulseRing?.(V(pos.x, y + 0.09, pos.z), 7 * scale, 0xffc0e4, 0.9, y + 0.09); nature?.steamPuff(pos, { radius: 3 * scale, height: 4 * scale, life: 1.4, colors: [0xe6b8ff, 0xffffff] }); return; }
      nature?.dustWave(pos, { radius: 4.4 * scale, height: 2.4 * scale, life: 1.5, colors: [0x241c30, 0x584a66] });
      fx.pulseRing?.(V(pos.x, y + 0.09, pos.z), 6 * scale, 0x9a5cff, 0.6, y + 0.09);
    };

    switch (id) {
      case 'agni': {
        const r = hold ? 6.5 + q * 3 : 3.2 + combo * .6;
        if (hold) {
          fx.groundTelegraph?.(ground, r, astra.color, 1.0);
          nature?.meteorStrike(ground, { delay: 0.85, radius: 2.4 + q * 0.9, height: 36, colors: [0xd82600, 0xffe27a] });
          audio?.attack({ type: 'meteor', astra: 'agni', position: ground, power: 1.1 + q * 0.4 });
          this.later(850, () => {
            nature?.fireBloom(ground, { radius: r * 0.85, height: 12 + q * 4.5, life: 1.9, power: 1.3 + q * 0.4 });
            nature?.shockDome(V(p.x, gy + 1.0, p.z), { radius: 5 + q * 1.5, life: .55, colors: [0xff5a1a, 0xffe6a0] });
            fx.sparkBurst(V(p.x, gy + .3, p.z), { count: 80, color: 0xffb040, speed: 17, size: .9, life: 1.3, gravity: 5, up: .7, spread: 1.4 });
            fx.dustBurst({ x: p.x, y: gy + .3, z: p.z }, { count: 20, color: 0x2a1e18, speed: 8, size: 3.4, life: 2.4, up: .5, spread: 1.6 });
            a.elements?.ignite(p.x, p.z, r, 1.6 + q * .4);
            fx.groundGlow?.(p.x, gy + .07, p.z, r * 1.8, 0xff6a1e, 3.4);
            a.destruction?.blast({ x: p.x, y: gy, z: p.z }, r, astra, { scale: 1.1 + q * .3 });
          });
        } else {
          nature?.fireBloom(V(p.x, gy, p.z), { radius: r * 0.9, height: 5.4 + combo * 1.7, life: 1.2 + combo * 0.15, power: 0.55 + combo * 0.18 });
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
        nature?.waterSurge(V(p.x, gy, p.z), { radius: r * 1.05, height: hold ? 3.6 + q * 1.5 : 2.3 + combo * 0.6, life: hold ? 1.45 : 1.15, power: hold ? 1.2 + q * 0.3 : 0.6 + combo * 0.2 });
        nature?.waterCrown(V(p.x, gy, p.z), { radius: r * (hold ? 0.55 : 0.45), height: hold ? 6.2 + q * 2.2 : 2.6 + combo * 0.6, life: 1.2 });
        fx.pulseRing?.(V(p.x, gy + .09, p.z), r * (hold ? 1.25 : 1.15), 0x8fd8ff, .6, gy + .09);
        fx.groundGlow?.(p.x, gy + .07, p.z, r * 1.5, 0x3f8fd8, 1.4);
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
        nature?.cyclone(V(p.x, gy, p.z), { radius: quench ? r * 0.55 : 4.2 + combo * 0.5, height: quench ? 15 + q * 4 : 9 + combo * 1.6, life: quench ? 1.8 : 1.4, power: quench ? 1.2 + q * 0.4 : 0.7 + combo * 0.2 });
        fx.dustBurst({ x: p.x, y: gy + .5, z: p.z }, { count: quench ? 30 : 16, color: 0xdfeee6, speed: quench ? 13 : 8, size: 2.8, life: 1.5, up: .4, spread: 2 });
        fx.sparkBurst({ x: p.x, y: gy + .6, z: p.z }, { count: quench ? 44 : 22, color: 0xffffff, speed: quench ? 18 : 12, size: .55, life: .8, gravity: -1, up: .4 });
        fx.groundGlow?.(p.x, gy + .07, p.z, r * 1.2, 0xcfc0a6, 1.3);
        fx.pulseRing?.(V(p.x, gy + .08, p.z), quench ? r * 0.85 : 5.4, 0xd8cbb4, .45, gy + .08);
        fx.grade?.(0xcfc0a6, quench ? .2 : .12);
        audio?.attack({ type: 'cyclone', astra: 'vayu', position: ground, power: quench ? 1.2 + q * .3 : 0.7 + combo * .15 });
        if (quench) fx.flash(0xdff4ee, .12);
        break;
      }
      case 'naga': {
        const from = o || p;
        const count = hold ? Math.round(10 + q * 8) : 6 + (combo - 1) * 3;
        const target = p || o;
        const dist = from.distanceTo(target);
        const nSteps = 6;
        audio?.attack({ type: 'hiss', astra: 'naga', position: from, power: 0.9 });
        for (let i = 1; i <= nSteps; i++) {
          const k = i / nSteps;
          this.later(Math.round(300 * k), () => {
            const q1 = from.clone().lerp(target, k);
            fx.sparkBurst(q1, { count: 6, color: 0x7dff9a, speed: 2.5, size: .6, life: .5, gravity: 1, up: .2, spread: .4 });
            if (i < nSteps) return;
            const og = terrainHeight(target.x, target.z);
            a.snakes.spawn(V(target.x, og, target.z), V(target.x, og, target.z), { count, guard: dist < 5.2, passive: true });
            fx.sparkBurst({ x: target.x, y: og + .3, z: target.z }, { count: 26, color: 0x6aff8a, speed: 6, size: .6, life: .8, gravity: 8, up: .4, spread: 1.4 });
            fx.groundGlow?.(target.x, og + .07, target.z, 4.2, 0x54d16b, 1.2);
            fx.pulseRing?.(V(target.x, og + .08, target.z), 2.8, 0x54d16b, .45, og + .08);
            audio?.attack({ type: 'impact', astra: 'naga', position: { x: target.x, y: og + .3, z: target.z }, power: 0.9 });
          });
        }
        fx.grade?.(0x54d16b, .2);
        break;
      }
      case 'gandharva': {
        const origin = o || p;
        const count = hold ? 8 : 4 + (combo - 1) * 2;
        a.illusions.spawn(origin, count, [], true);
        fx.sparkBurst({ x: origin.x, y: 1.3, z: origin.z }, { count: 34, color: 0xc58bff, speed: 8, size: .7, life: .9, gravity: -1, up: .7 });
        nature?.steamPuff(V(origin.x, terrainHeight(origin.x, origin.z) + 0.2, origin.z), { radius: 2.4, height: 5, life: 1.1, colors: [0xb88cff, 0xffe6ff] });
        fx.grade?.(0xc58bff, .28);
        for (let k = 0; k < 3; k++) {
          const ang = Math.random() * Math.PI * 2, rr = 4 + Math.random() * 8;
          const px = origin.x + Math.cos(ang) * rr, pz = origin.z + Math.sin(ang) * rr;
          this.later(180 + k * 240, () => audio?.attack({ type: 'cast', astra: 'gandharva', position: { x: px, y: 1.4, z: pz }, power: 0.45 }));
        }
        break;
      }
      case 'sammohana': {
        const r = hold ? 10 + q * 3 : 7 + combo * 1.1;
        burst(V(p.x, gy + .35, p.z), 1.0 + combo * .1);
        fx.pulseRing?.(V(p.x, gy + .09, p.z), r, 0xffc0e4, .9, gy + .09);
        this.later(130, () => fx.pulseRing?.(V(p.x, gy + .09, p.z), r * 0.72, 0xffe0f0, .9, gy + .09));
        nature?.dustWave(V(p.x, gy, p.z), { radius: r * 0.8, height: 1.8, life: 1.6, colors: [0xd070ff, 0xffe6ff] });
        fx.groundGlow?.(p.x, gy + .07, p.z, r * 2.0, 0xffd0e6, hold ? 2.6 : 2.0);
        for (let k = 0; k < 8; k++) {
          const ang = (k / 8) * Math.PI * 2;
          fx.sparkBurst({ x: p.x + Math.cos(ang) * r * .7, y: gy + .5, z: p.z + Math.sin(ang) * r * .7 }, { count: 4, color: 0xffe6f2, speed: 2.5, size: .55, life: 1.4, gravity: -1, up: 1 });
        }
        fx.grade?.(0xffd0e6, .26);
        break;
      }
      case 'indra': {
        const r = hold ? 8.5 + q * 3 : 5.6 + combo * 0.5;
        const cloudR = r * (hold ? 2.4 : 1.8), cloudY = hold ? 24 : 26;
        nature?.cloudDeck(V(p.x, 0, p.z), { radius: cloudR, y: cloudY, life: hold ? 2.6 : 1.2, color: 0x1c2233 });
        nature?.rainVeil(V(p.x, 0, p.z), { radius: cloudR * 0.8, height: cloudY - 1, life: hold ? 2.2 : 1.1 });
        fx.lightning([V(p.x + (Math.random() - .5) * 1.8, cloudY - 1, p.z + (Math.random() - .5) * 1.8), V(p.x, 12 + Math.random() * 3, p.z), V(p.x, .4, p.z)], astra);
        if (hold) {
          fx.beam(V(p.x, 30, p.z), V(p.x, .2, p.z), astra.color2, 1.2 + q * 0.6);
          a.destruction?.blast({ x: p.x, y: gy, z: p.z }, r * 0.85, astra, { scale: 1.1 + q * .3 });
          fx.flash(0xdfeaff, .38); fx.grade?.(0xbfd4ff, .26, { ca: .3 });
        } else {
          a.destruction?.blast({ x: p.x, y: gy, z: p.z }, r * 0.85, astra, { scale: .7 });
          fx.flash(0xcfdfff, .22); fx.grade?.(0xbfd4ff, .15 + combo * .03, { ca: .22 });
        }
        nature?.shockDome(V(p.x, gy + .8, p.z), { radius: r * 0.7, life: .45, colors: [0x6a8cff, 0xffffff] });
        fx.pulseRing?.(V(p.x, gy + .08, p.z), r * 1.35, 0xbfd4ff, .6, gy + .08);
        audio?.attack({ type: 'impact', astra: 'indra', position: ground, power: hold ? 1.3 : 0.9 });
        audio?.attack({ type: 'thunder', astra: 'indra', position: ground, power: hold ? 1.2 : 0.8, delay: 0.22 });
        fx.sparkBurst(ground, { count: hold ? 80 : 34, color: 0xd8e8ff, speed: hold ? 20 : 13, size: .7, life: .8, gravity: 10, up: .6, spread: 1.5 });
        fx.dustBurst({ x: p.x, y: gy + .3, z: p.z }, { count: hold ? 24 : 10, color: 0x8a8474, speed: 8, size: 3.2, life: 1.8, up: .3, spread: 2 });
        break;
      }
      case 'brahma':
      case 'brahmashira': {
        const many = id === 'brahmashira';
        const scale = hold ? 1.2 + q * .35 : 1;
        const radius = many ? 13.5 : (hold ? 12 + q * 3 : 10);
        a.env?.setSky?.({ dark: many ? 0.75 : 0, storm: 1, tintAmt: many ? .85 : .7, tint: many ? 0x1a0a16 : 0x3a2a55 });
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
            astraId: id, quiet: many && k > 0, scale: scale * (many ? .95 + (k === 0 ? .35 : 0) : 1),
            life: many ? 1.55 + k * .16 + (hold ? q * .4 : 0) : (hold ? 1.4 + q * .3 : 1.15),
            color,
            onBurst: () => {
              left--;
              const off = many ? V((Math.random() - .5) * 4.5, 0, (Math.random() - .5) * 4.5) : V(0, 0, 0);
              const bp = V(clamp(p.x + off.x, -46, 46), terrainHeight(clamp(p.x + off.x, -46, 46), clamp(p.z + off.z, -46, 46)), clamp(p.z + off.z, -46, 46));
              burst(V(bp.x, bp.y + .5, bp.z), many ? 1.35 : 1.6 + scale * .4, id);
              fx.sparkBurst(bp, { count: many ? 50 : 70, color, speed: 17, size: .8, life: 1.0, gravity: 6, up: .6, spread: 1.4 });
              fx.dustBurst({ x: bp.x, y: bp.y + .3, z: bp.z }, { count: 18, color: 0x3a2a36, speed: 8, size: 3.4, life: 2.1, up: .4, spread: 2 });
              nature?.shockDome(V(bp.x, bp.y + 1.3, bp.z), { radius: many ? 8 : radius * .8, life: .8, colors: [0xc86bff, 0xffe0c8] });
              a.destruction?.blast({ x: bp.x, y: bp.y, z: bp.z }, many ? 8.5 : radius * .8, astra, { scale: .95 + scale * .25 });
              a.env?.react?.(bp.x, bp.z, radius * .7, { scorch: .75, flatten: .9, ember: .3 });
              if (left <= 0) {
                fx.beam(V(p.x, 42, p.z), V(p.x, .2, p.z), 0xfff2cc, many ? 1.8 : 1.2);
                burst(V(p.x, gy + .6, p.z), many ? 2.4 + (hold ? q * .5 : 0) : 1.6 + scale * .4, id);
                if (many) nature?.fireBloom(ground, { radius: 4.5, height: 15, life: 1.8, power: 1.4, colors: [0x5a2a8a] });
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
        a.env?.setSky?.({ storm: 1, tintAmt: .62, tint: 0x3a4a72 });
        fx.flash(0x8fa8d8, .12); fx.grade?.(0xff5a3a, .22);
        fx.groundTelegraph?.(ground, spread * .9, astra.color, dur);
        nature?.cloudDeck(V(p.x, 0, p.z), { radius: spread * 1.5, y: 24, life: dur + 1.0, color: 0x1c2233 });
        nature?.rainVeil(V(p.x, 0, p.z), { radius: spread * 1.2, height: 23, life: dur + 0.8 });
        audio?.attack({ type: 'thunder', astra: 'rudra', position: ground, power: 1.1, delay: 0.1 });
        for (let k = 0; k < n; k++) {
          this.later(120 + k * (dur / n) * 1000, () => {
            const x = clamp(p.x + (Math.random() - .5) * 2 * spread * 0.8, -46, 46);
            const z = clamp(p.z + (Math.random() - .5) * 2 * spread * 0.8, -46, 46);
            const y = terrainHeight(x, z);
            fx.groundTelegraph?.(V(x, y, z), radius * 0.6, 0xffb0a0, 0.3);
            this.later(280, () => {
            fx.lightning([V(x + (Math.random() - .5) * 5, 24, z + (Math.random() - .5) * 5), V(x, 0.4, z)], astra);
            nature?.shockDome(V(x, y + .9, z), { radius: 3.4, life: .45, colors: [0xff4a3a, 0xffd0b0] });
            fx.pulseRing?.(V(x, y + .08, z), radius * 1.1, 0xffb0a0, .4, y + .08);
            audio?.attack({ type: 'thunder', astra: 'rudra', position: V(x, y, z), delay: 0.2 });
            fx.sparkBurst(V(x, y, z), { count: 30, color: 0xffb199, speed: 13, size: .6, life: .8, gravity: 10, up: .6 });
            fx.dustBurst({ x, y: y + .3, z }, { count: 12, color: 0x7a6e64, speed: 6, size: 2.8, life: 1.6, up: .3 });
            fx.grade?.(0xff6a4a, .14, { ca: .18 });
            audio?.attack({ type: 'impact', astra: 'rudra', position: V(x, y, z) });
            if (k === n - 1) this.later(700, () => a.env?.setSky?.({ storm: 0, tintAmt: 0 }));
            });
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
          nature?.fireBloom(ground, { radius: 3.9, height: 9.5, life: 1.5, power: 1.1 });
          fx.beam(V(p.x, 40, p.z), V(p.x, .2, p.z), 0xfff2cc, 1.5);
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
    // snapshot interpolation (tolerates long-distance jitter and packet loss)
    if (this.targetPose) this._updateRemotePose(dt);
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
    // live latency readout (2 s throttle, only when it changed enough to matter)
    this._pingShown = (this._pingShown || 0) + dt;
    if (this._pingShown > 2 && this.rtt > 0) {
      this._pingShown = 0;
      const ms = Math.round(this.rtt);
      if (Math.abs(ms - (this._lastPingMs || 0)) > 12) {
        this._lastPingMs = ms;
        this.status(this.remotePaused ? 'Opponent paused. Resume when both players are ready.' : `Connected · astra duel · ${ms} ms`);
      }
    }
    this.tick += dt;
    if (this.tick >= RATE) {
      this.tick %= RATE;
      if (this.peer) this.pose.send(this.localPose(), { target: this.peer }).catch(() => {});
      if (this.role === 0) {
        // Only send health when it changed (hits / regen) plus a 1 s safety
        // resend — 15 Hz health packets were pure mobile-radio wake-up cost.
        const key = this.hp.join(',');
        this._healthKeep = (this._healthKeep ?? 1.0) - RATE;
        if (key !== this.healthKey || this._healthKeep <= 0) {
          this.healthKey = key; this._healthKeep = 1.0;
          this.send({ t: 'health', hp: this.roundHp() });
        }
      } else if (this.pendingDamage > 0) { this.send({ t: 'hit', d: r2(this.pendingDamage) }); this.pendingDamage = 0; }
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
    try {
      // tell the opponent immediately (tab close / refresh / menu exit)
      if (this.peer && this.room && !this.room.closed) {
        this.event?.send({ t: 'bye', v: PROTOCOL, r: this.round }).catch(() => {});
      }
    } catch { /* */ }
    this.closed = true;
    clearInterval(this.heartbeat);
    clearInterval(this.helloTimer); clearInterval(this.statusTimer);
    if (this._onPageHide) { window.removeEventListener('pagehide', this._onPageHide); this._onPageHide = null; }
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
