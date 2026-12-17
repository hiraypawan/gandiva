// Lazy-loaded, host-authoritative bow duel. Never imported during offline play.
import * as THREE from 'three';
const PROTOCOL = 1;
const RATE = 1 / 15;
export const validPose = p => Array.isArray(p) && p.length === 7 && p.every(Number.isFinite)
  && Math.abs(p[0]) <= 44 && Math.abs(p[2]) <= 44 && p[1] >= 1 && p[1] <= 9
  && Math.abs(p[3]) < 1e6 && Math.abs(p[4]) <= 1.6 && p[5] >= 0 && p[5] <= 1
  && Number.isInteger(p[6]) && p[6] >= 0 && p[6] <= 3;
const vector = a => new THREE.Vector3(...a);
export class OnlineDuel {
  constructor(arena, status) {
    this.a = arena; this.status = status; this.unsub = []; this.closed = false;
    this.role = 0; this.round = 0; this.tick = 0; this.seq = 0; this.lastShot = [-10, -10];
    this.hp = [100, 100]; this.lastSeen = performance.now(); this.cooldown = 0;
    this.remoteTarget = new THREE.Vector3(); this.remotePrevious = new THREE.Vector3();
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
      if (peerId === this.peer) this.disconnect('Opponent left. Return to Main Menu to host or join again.');
    }));
    this.unsub.push(this.room.onError(() => this.status('Relay/connection problem. Try another network or room.')));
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
    if (m.t === 'start' && this.role === 1 && !this.started && m.r === 1) {
      this.round = 1; this.begin(); return;
    }
    if (!this.started || m.r !== this.round) return;
    if (m.t === 'ping') return;
    if (m.t === 'pause') {
      this.remotePaused = !!m.value;
      if (this.remotePaused) this.a.pause(true);
      this.status(this.remotePaused ? 'Opponent paused. Resume when both players are ready.' : 'Connected · bow duel');
    }
    if (m.t === 'shot' && this.role === 0 && Number.isFinite(m.q)) this.fire(1, m.q);
    if (m.t === 'spawn' && this.role === 1 && Number.isInteger(m.id) && validPose(m.p)
      && [0, 1].includes(m.s) && Number.isFinite(m.q) && m.id > (this.receivedId || 0)) {
      this.receivedId = m.id; this.spawn(m);
    }
    if (m.t === 'impact' && this.role === 1 && Number.isInteger(m.id)
      && Array.isArray(m.p) && m.p.length === 3 && m.p.every(n => Number.isFinite(n) && Math.abs(n) < 500)) {
      const arrow = this.a.arrows.arrows.find(x => x.netId === m.id && !x.dead);
      if (arrow) { arrow.kill(); const p = vector(m.p); this.a.fx.impact('ground', p);
        this.a.audio.attack({ type: 'impact', position: p, power: .45 }); }
    }
    if (m.t === 'health' && this.role === 1 && Array.isArray(m.hp) && m.hp.length === 2
      && m.hp.every(n => Number.isFinite(n) && n >= 0 && n <= 100)) {
      this.hp = m.hp; this.applyHealth();
    }
  }
  begin() {
    const a = this.a;
    this.starting = true; a.start('1v1'); this.starting = false;
    this.started = true; a.introT = 0; a.peaceful = false;
    this.remote = a.enemies[0]; this.remote.networkControlled = true;
    this.remote.noDeath = false; this.remote.maxHp = this.remote.hp = 100;
    this.remote.name = 'Online opponent'; a.player.hp = a.player.maxHp = 100;
    a.player.pos.set(0, 1.7, this.role === 0 ? 14 : -14);
    a.player.yaw = this.role === 0 ? 0 : Math.PI;
    a.player._prevYaw = a.player.yaw;
    const other = [0, 1.7, this.role === 0 ? -14 : 14, this.role === 0 ? Math.PI : 0, 0, 0, 0];
    this.targetPose = other; this.remote.pos.set(0, 0, other[2]);
    a.arrows.visualOnly = this.role === 1; a.arrows.online = true;
    a.arrows.onImpact = ({ arrow, position }) => {
      if (this.role === 0) this.send({ t: 'impact', id: arrow.netId, p: position.toArray() });
    };
    // Reuse the existing humanoid bow assets, not a parallel renderer.
    this.bow = this.remote.rig.bow.clone(true);
    this.bow.traverse(o => {
      if (o.isLine && o.geometry) { o.geometry = o.geometry.clone(); this.bowString = o.geometry; }
      o.castShadow = o.receiveShadow = false;
    });
    this.nockedArrow = this.bow.children.find(o => o.isGroup);
    this.bow.position.set(-.24, -.28, -.7); this.bow.rotation.set(0, Math.PI, 0);
    a.player.view.add(this.bow);
    a.hud.showHUD(true); a.hud.showRoster(true);
    a.hud.toast('ONLINE BOW DUEL', 'Hold STRIKE / left mouse to draw; release to shoot. Focus, move, dodge and parry. Astras remain in solo mode.', 4500);
    this.status('Connected · bow duel · 100 HP');
  }
  localPose() {
    const p = this.a.player;
    return [p.pos.x, p.pos.y, p.pos.z, p.yaw, p.pitch, Math.min(1, this.draw || 0),
      (p.parryTimer > 0 ? 1 : 0) | (p.invulnerable > 0 ? 2 : 0)];
  }
  receivePose(p, peer) {
    if (!this.started || peer !== this.peer || !validPose(p)) return;
    const now = performance.now();
    if (this.lastPoseAt && now - this.lastPoseAt < 25) return;
    const old = this.targetPose;
    const allowance = Math.min(4, Math.max(.25, (now - (this.lastPoseAt || now - 67)) / 1000) * 18 + .5);
    if (old && Math.hypot(p[0] - old[0], p[2] - old[2]) > allowance) return;
    this.lastPoseAt = now; this.lastSeen = now; this.targetPose = p;
  }
  fire(shooter, q) {
    if (this.role !== 0 || !this.started || this.a.state !== 'fight' || this.remotePaused) return;
    const now = performance.now() / 1000;
    if (now - this.lastShot[shooter] < .32 || this.hp[shooter] <= 0) return;
    this.lastShot[shooter] = now;
    const m = { t: 'spawn', id: ++this.seq, s: shooter, q: Math.max(0, Math.min(1, q)),
      p: shooter === 0 ? this.localPose() : this.targetPose };
    if (!validPose(m.p)) return;
    this.spawn(m); this.send(m);
  }
  spawn(m) {
    const p = m.p, q = Math.max(0, Math.min(1, m.q));
    const dir = new THREE.Vector3(-Math.sin(p[3]) * Math.cos(p[4]), Math.sin(p[4]), -Math.cos(p[3]) * Math.cos(p[4]));
    const origin = vector(p.slice(0, 3)).addScaledVector(dir, .7); origin.y -= .05;
    this.a.arrows.spawn({ origin, dir, speed: 38 + 20 * q, damage: 8 + 22 * q,
      power: .5 + q * .5, team: m.s === this.role ? 0 : 1, netId: m.id,
      silent: m.s === this.role, fromFighter: m.s === this.role ? null : this.remote });
  }
  hitRemote(arrow) {
    if (this.role !== 0) return;
    const flags = this.targetPose?.[6] || 0;
    if (!(flags & 3)) this.hp[1] = Math.max(0, this.hp[1] - arrow.damage);
    this.applyHealth();
  }
  applyHealth() {
    const a = this.a, local = this.hp[this.role], remote = this.hp[1 - this.role];
    const key = this.hp.join(',');
    if (this.role === 0 && key !== this.healthKey) { this.healthKey = key; this.send({ t: 'health', hp: this.hp }); }
    if (local < a.player.hp) a.fx.damageTaken();
    a.player.hp = local; a.player.dead = local <= 0;
    if (this.remote.hp !== remote) { this.remote.hp = remote; this.remote._drawBar?.(); }
    if (remote <= 0 && !this.remote.dead) this.remote.die();
    a.hud.updatePlayer(a.player); a._updateRoster();
    if (local <= 0 || remote <= 0) {
      if (a.state === 'pause') a.state = 'fight';
      a._finish(local > 0); this.drawSound?.stop();
    }
  }
  step(dt, input) {
    const a = this.a, p = a.player;
    if (this.closed) return;
    if (this.remotePaused) { this.cancelDraw(); return; }
    p.look(input.mouse.dx, input.mouse.dy); p.update(dt, input);
    p.gadaRoot.visible = false; p.offHand.visible = false;
    const held = !!input.mouse.left;
    this.cooldown = Math.max(0, this.cooldown - dt);
    if (held && !this.wasHeld && this.cooldown <= 0) {
      this.draw = .001; this.drawSound = a.audio.attack({ type: 'draw', position: p.muzzle() });
    }
    if (held && this.draw) {
      this.draw = Math.min(1, this.draw + dt / .9); this.drawSound?.level(this.draw); this.drawSound?.move(p.muzzle());
    }
    if (!held && this.wasHeld && this.draw) {
      const q = this.draw; this.cancelDraw(); this.cooldown = .32;
      a.audio.attack({ type: 'release', position: p.muzzle(), power: .5 + q * .5 });
      if (this.role === 0) this.fire(0, q); else this.send({ t: 'shot', q });
    }
    this.wasHeld = held;
    const draw = this.draw || 0;
    this.bow.position.z = -.7 + draw * .12;
    const string = this.bowString?.attributes.position;
    if (string) { string.setZ(1, .02 - draw * .34); string.needsUpdate = true; }
    if (this.nockedArrow) { this.nockedArrow.visible = draw > 0; this.nockedArrow.position.z = -draw * .42; }
    const target = this.targetPose;
    if (target) {
      this.remotePrevious.copy(this.remote.pos);
      this.remoteTarget.set(target[0], target[1] - 1.7, target[2]);
      this.remote.pos.lerp(this.remoteTarget, 1 - Math.exp(-18 * dt));
      this.remote.vel.copy(this.remote.pos).sub(this.remotePrevious).multiplyScalar(1 / Math.max(.001, dt));
      this.remote.yaw = target[3] + Math.PI;
      this.remote.aiming = target[5] > 0;
      this.remote.aimPose = this.remote.aiming ? 1 : 0; this.remote.aimDraw = target[5];
      this.remote.update(dt, {});
    }
    this.tick += dt;
    if (this.tick >= RATE) {
      this.tick %= RATE;
      this.pose.send(this.localPose(), { target: this.peer }).catch(() => {});
      if (this.role === 0) this.send({ t: 'health', hp: this.hp });
    }
    a.arrows.update(dt);
    if (this.role === 0) {
      this.hp[0] = p.hp; this.applyHealth();
    }
    a.hud.updatePlayer(p); a._updateRoster();
  }
  cancelDraw() { this.drawSound?.stop(); this.drawSound = null; this.draw = 0; this.wasHeld = false; }
  pause(value) { this.cancelDraw(); this.send({ t: 'pause', value }); }
  disconnect(message) {
    if (this.closed) return;
    this.a.pause(true); this.status(message); this.leave();
  }
  leave() {
    if (this.closed) return;
    this.closed = true; clearInterval(this.heartbeat); this.cancelDraw();
    for (const off of this.unsub) off?.(); this.unsub = [];
    this.room?.leave().catch(() => {});
    const a = this.a; a.arrows.onImpact = null; a.arrows.visualOnly = false; a.arrows.online = false;
    this.bow?.traverse(o => { if (o.isLine) o.geometry?.dispose(); });
    this.bow?.removeFromParent(); a.player.gadaRoot.visible = true; a.player.offHand.visible = true;
  }
}
