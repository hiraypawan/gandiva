// Anonymous arena rival with readable telegraphed attacks. Combat outcomes
// resolve through callbacks owned by the duel director.

import * as THREE from 'three';
import { clamp, damp, lerp, angleWrap } from '../core/math.js';
import { buildHumanoid } from '../world/humanoid.js';

const MOVES = {
  arcSweep:   { name: 'Arc Sweep',       tell: 0.8,  recover: 0.65, damage: 12, kind: 'melee',  radius: 7.2, phase: 1 },
  emberVolley:     { name: 'Ember Volley',    tell: 0.75, recover: 0.7,  damage: 11, kind: 'volley', phase: 1 },
  solarRing:  { name: 'Solar Ring',      tell: 1.15, recover: 0.8,  damage: 17, kind: 'aoe',    radius: 4.2, phase: 1 },
  aegisBurst:  { name: 'Aegis Burst',     tell: 1.0,  recover: 0.85, damage: 20, kind: 'aoe',    radius: 8.6, phase: 2 },
  rushAttack:{ name: 'Ramming Charge',  tell: 0.9,  recover: 1.0,  damage: 22, kind: 'charge', phase: 2 },
  sunfall: { name: 'Sunfall',         tell: 1.7,  recover: 1.25, damage: 46, kind: 'aoe',    radius: 6.5, phase: 3, ultimate: true },
  duskBarrage:     { name: 'Dusk Barrage',    tell: 1.3,  recover: 1.1,  damage: 18, kind: 'multi',  radius: 3.6, phase: 3 },
};

const PHASE_POOL = {
  1: ['arcSweep', 'emberVolley', 'solarRing', 'emberVolley'],
  2: ['emberVolley', 'solarRing', 'aegisBurst', 'rushAttack', 'arcSweep'],
  3: ['emberVolley', 'solarRing', 'sunfall', 'duskBarrage', 'aegisBurst'],
};

export class ArenaRival {
  constructor(scene, startPos, options = {}) {
    this.scene = scene;
    this.options = options;
    this.fx = options.fx;
    this.audio = options.audio;
    this.pos = startPos.clone();
    this.pos.y = 0;
    this.home = this.pos.clone();
    this.maxHp = 800;
    this.hp = this.maxHp;
    this.phase = 1;
    this.dead = false;
    this.state = 'idle';
    this.stateT = 0;
    this.idleTime = 1.6;
    this.move = null;
    this.moveDef = null;
    this.targetPoint = new THREE.Vector3();
    this._attackTargets = [];
    this._telegraphs = [];
    this._hitDone = false;
    this._chargeDir = new THREE.Vector3();
    this._chargeHit = false;
    this.yaw = 0;
    this.animT = 0;
    this.hitFlash = 0;
    this.aura = 0;
    this.brokenWheel = false;
    this.radius = 2.4;

    this.root = new THREE.Group();
    this.root.position.copy(this.pos);
    this.scene.add(this.root);
    this._buildModel();
    this._animate(0.016);
  }

  /** Lightweight idle-only pose for the menu camera; never advances combat AI. */
  updatePreview(dt) {
    this.animT += dt;
    this._animate(dt);
    this.root.rotation.y = Math.sin(this.animT * 0.24) * 0.035;
  }

  // ================================================================ model
  _buildModel() {
    const rig = buildHumanoid({
      skin: 0x8a674e, cloth: 0x263f4b, cloth2: 0x162531, hair: 0x111a1b,
      scale: 1.12, crown: false, quiver: true, bowColor: 0x4b9a91,
    });
    this.root.add(rig.root);
    this.body = rig.body;
    this.bodyBaseY = 0;
    this.torso = rig.spine;
    this.skirt = rig.hips;
    this.head = rig.head;
    this.armL = rig.arms.L;
    this.armR = rig.arms.R;
    this.bow = rig.bow;
    this.bowString = null;
    this.flag = null;
    this.wheels = [];
    this.chariot = new THREE.Group();
    this.chariot.visible = false;
    this.horseRig = new THREE.Group();
    this.horseRig.visible = false;
    this.root.add(this.chariot, this.horseRig);
    this.mats = {
      gold: new THREE.MeshStandardMaterial({ color: 0x64c2b3, metalness: 0.72, roughness: 0.28, emissive: 0x123f42, emissiveIntensity: 0.35 }),
      armor: new THREE.MeshStandardMaterial({ color: 0x75948e, metalness: 0.62, roughness: 0.38, emissive: 0x143b3a, emissiveIntensity: 0.25 }),
      glow: new THREE.MeshBasicMaterial({ color: 0x72efd8, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false }),
    };
    this.emblemMat = new THREE.MeshStandardMaterial({ color: 0x93ffe5, emissive: 0x42dfc2, emissiveIntensity: 1.2, metalness: 0.25, roughness: 0.24 });
    this.emblemMesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.105, 0), this.emblemMat);
    this.emblemMesh.position.set(0, 0.16, 0.23);
    rig.chest.add(this.emblemMesh);
    this.auraLight = new THREE.PointLight(0x73ead6, 0, 12, 2);
    this.auraLight.position.set(0, 2.2, 0.35);
    this.root.add(this.auraLight);
    rig.root.traverse((obj) => { if (obj.isMesh) { obj.castShadow = true; obj.receiveShadow = true; } });
  }

  // ================================================================ helpers
  _event(type, data) { this.options.onEvent?.(type, data); }

  _clearTelegraphs() {
    for (const tg of this._telegraphs) tg.finish?.();
    this._telegraphs = [];
  }

  _startMove(moveName) {
    this.move = moveName;
    this.moveDef = MOVES[moveName];
    this.state = 'tell';
    this.stateT = 0;
    this._hitDone = false;
    this._chargeHit = false;
    this._clearTelegraphs();
    const def = this.moveDef;

    switch (def.kind) {
      case 'melee':
        this._telegraphs.push(this.fx?.groundTelegraph(this.pos, def.radius, 0xff8a3a, def.tell));
        break;
      case 'aoe':
        this.targetPoint.set(this._player.pos.x, 0, this._player.pos.z);
        this._telegraphs.push(this.fx?.groundTelegraph(this.targetPoint, def.radius, def.ultimate ? 0xffe08a : 0xff6a2a, def.tell));
        if (def.ultimate) {
          // secondary inner countdown ring
          this._telegraphs.push(this.fx?.groundTelegraph(this.targetPoint, def.radius * 0.55, 0xffffff, def.tell));
        }
        break;
      case 'multi':
        this._attackTargets = [];
        for (let i = 0; i < 3; i++) {
          const a = this._player.pos.clone();
          const ang = Math.random() * Math.PI * 2 + i * 2.1;
          if (i > 0) { a.x += Math.cos(ang) * 4.2; a.z += Math.sin(ang) * 4.2; }
          a.y = 0;
          this._attackTargets.push(a);
          this._telegraphs.push(this.fx?.groundTelegraph(a, def.radius, 0xffa64a, def.tell));
        }
        break;
      case 'charge':
        this._chargeDir.set(this._player.pos.x - this.pos.x, 0, this._player.pos.z - this.pos.z);
        if (this._chargeDir.lengthSq() < 0.01) this._chargeDir.set(0, 0, 1);
        this._chargeDir.normalize();
        // telegraph a line of rings along the dash
        for (let i = 1; i <= 5; i++) {
          const p = this.pos.clone().addScaledVector(this._chargeDir, i * 3.0);
          this._telegraphs.push(this.fx?.groundTelegraph(p, 2.4, 0xff7a2a, def.tell));
        }
        break;
      default:
        break;
    }
    this._event('bossTell', { move: moveName });
    if (def.kind === 'volley' || def.kind === 'aoe' || def.kind === 'multi') {
      // gather light at the bow / hand
      if (this.fx) {
        this.fx.sparkBurst(new THREE.Vector3(this.pos.x, 3.0, this.pos.z + 0.5), { count: 14, color: 0xffc45a, speed: 4, size: 0.45, life: 0.6, gravity: -1 });
      }
    }
  }

  _resolveStrike() {
    const def = this.moveDef;
    if (!def || this._hitDone) return;
    this._hitDone = true;
    const player = this._player;
    const fx = this.fx;

    const tryHit = (radius, center = null, damage = def.damage) => {
      const c = center || this.pos;
      const d = Math.hypot(player.pos.x - c.x, player.pos.z - c.z);
      if (d > radius) return false;
      if (player.parryTimer > 0) {
        this._event('parrySuccess', { move: this.move, perfect: player.parryAge < 0.17, point: c.clone() });
        if (fx) { fx.sparkBurst(new THREE.Vector3(player.pos.x, 1.4, player.pos.z), { count: 30, color: 0xffe6a8, speed: 9, size: 0.55, life: 0.5 }); }
        return true;
      }
      if (player.invulnerable > 0) {
        this._event('dodged', { move: this.move });
        return true;
      }
      this.options.onHitPlayer?.({ move: this.move, name: def.name, damage, kind: def.kind });
      return true;
    };

    switch (this.move) {
      case 'arcSweep': {
        if (fx) {
          fx.pulseRing(this.pos, def.radius, 0xffb060, 0.5);
          fx.sparkBurst(new THREE.Vector3(this.pos.x, 2.0, this.pos.z + 1.4), { count: 36, color: 0xffc070, speed: 10, size: 0.5, life: 0.5 });
          fx.shake(0.25);
        }
        tryHit(def.radius);
        break;
      }
      case 'emberVolley': {
        const origin = new THREE.Vector3(this.pos.x, 3.1, this.pos.z).addScaledVector(this._forwardTo(player.pos), 0.6);
        const target = player.pos.clone(); target.y = 1.35;
        for (let i = -1; i <= 1; i++) {
          const dir = target.clone().sub(origin).normalize();
          // spread fan
          dir.x += i * 0.055; dir.y += (i === 0 ? 0.02 : 0); dir.z += 0;
          dir.normalize();
          this.options.onFireArrow?.({ origin: origin.clone(), dir, speed: 24 + i * 0.5, power: 0.75, damage: def.damage, fromBoss: true, bossArrow: true });
        }
        if (fx) {
          fx.sparkBurst(origin, { count: 20, color: 0xffcf6a, speed: 7, size: 0.5, life: 0.5 });
          fx.flash(0xffb050, 0.08);
        }
        this._event('bossStrike', { move: this.move });
        break;
      }
      case 'solarRing': {
        const c = this.targetPoint.clone();
        const astra = { color: 0xff8a2a, color2: 0xffe6a0, radius: def.radius };
        fx?.astraBurst(new THREE.Vector3(c.x, 1.2, c.z), astra, { scale: 1.0, groundY: 0.06 });
        // pillar of sunfire from the sky
        if (fx) {
          fx.beam(new THREE.Vector3(c.x, 26, c.z), new THREE.Vector3(c.x, 0.2, c.z), 0xffd27a, 1.0);
          fx.dustBurst(c, { count: 22, color: 0x8f6a4a, speed: 8, size: 2.6, life: 1.6, spread: 2 });
        }
        tryHit(def.radius, c);
        break;
      }
      case 'aegisBurst': {
        const center = this.pos.clone();
        const astra = { color: 0xffb52a, color2: 0xfff0b0, radius: def.radius };
        fx?.astraBurst(new THREE.Vector3(center.x, 1.4, center.z), astra, { scale: 1.35, groundY: 0.06, mandala: true });
        fx?.pulseRing(center, def.radius, 0xffd27a, 0.55);
        tryHit(def.radius, center);
        break;
      }
      case 'rushAttack': {
        this.state = 'strike';
        this.stateT = 0;
        return;
      }
      case 'sunfall': {
        const c = this.targetPoint.clone();
        const astra = { color: 0xffcf6a, color2: 0xffffff, radius: def.radius };
        fx?.astraBurst(new THREE.Vector3(c.x, 1.4, c.z), astra, { scale: 1.95, groundY: 0.06, mandala: true });
        if (fx) {
          fx.beam(new THREE.Vector3(c.x, 34, c.z), new THREE.Vector3(c.x, 0.2, c.z), 0xfff0c0, 1.6);
          fx.sparkBurst(new THREE.Vector3(c.x, 1.5, c.z), { count: 90, color: 0xffe0a0, speed: 18, size: 0.8, life: 1.2 });
          fx.slowMoPulse(0.5, 0.35);
        }
        tryHit(def.radius, c);
        break;
      }
      case 'duskBarrage': {
        for (const c of this._attackTargets) {
          fx?.astraBurst(new THREE.Vector3(c.x, 1.2, c.z), { color: 0xff7a2a, color2: 0xffe0a0, radius: def.radius }, { scale: 0.85, groundY: 0.06 });
          fx?.beam(new THREE.Vector3(c.x, 24, c.z), new THREE.Vector3(c.x, 0.2, c.z), 0xffcf7a, 0.7);
          tryHit(def.radius, c);
        }
        break;
      }
    }
    this._event('bossStrike', { move: this.move });
  }

  _forwardTo(target) {
    const v = new THREE.Vector3(target.x - this.pos.x, 0, target.z - this.pos.z);
    if (v.lengthSq() < 0.0001) v.set(0, 0, 1);
    return v.normalize();
  }

  // ================================================================ damage
  takeDamage(amount, opts = {}) {
    if (this.dead) return;
    let dmg = amount;
    if (this.phase >= 2) dmg *= 0.9;
    this.hp = Math.max(0, this.hp - dmg);
    this.hitFlash = 1;
    if (opts.heavy) this.animT = 0;

    const pct = this.hp / this.maxHp;
    if (this.hp <= 0) {
      this.hp = 0;
      this.dead = true;
      this.state = 'dead';
      this.stateT = 0;
      this._clearTelegraphs();
      this._event('bossDead', {});
      return;
    }
    if (this.phase === 1 && pct <= 0.66) {
      this.phase = 2;
      this._event('phase2', {});
      this._enterPhase();
    } else if (this.phase === 2 && pct <= 0.33) {
      this.phase = 3;
      this._event('phase3', {});
      this._enterPhase();
    }
  }

  _enterPhase() {
    this._clearTelegraphs();
    this.state = 'recover';
    this.stateT = 0;
    this.move = null;
    this.moveDef = null;
    this.idleTime = 0.9;
    const fx = this.fx;
    if (fx) {
      const astra = this.phase === 2 ? { color: 0xffb52a, color2: 0xfff0c0, radius: 9 } : { color: 0xff5a1a, color2: 0xffd27a, radius: 11 };
      fx.astraBurst(new THREE.Vector3(this.pos.x, 1.5, this.pos.z), astra, { scale: 1.4, groundY: 0.06, mandala: true });
      fx.shake(0.6);
    }
    if (this.phase === 3) {
      // chariot is shattered — Rival fights on foot, the rival at the wheel
      this.brokenWheel = true;
      this.bodyBaseY = 0.0;
      this.chariot.visible = false;
      if (fx) {
        fx.dustBurst(this.pos, { count: 34, color: 0x9a7a5a, speed: 6, size: 3.0, life: 2.0, spread: 3 });
        fx.sparkBurst(new THREE.Vector3(this.pos.x, 1.0, this.pos.z), { count: 60, color: 0xffa040, speed: 10, size: 0.6, life: 1.0 });
      }
    }
  }

  // ================================================================ update
  update(dt, player) {
    this._player = player;
    this.animT += dt;
    this.hitFlash = Math.max(0, this.hitFlash - dt * 3.5);
    this.stateT += dt;

    // face the player
    const dx = player.pos.x - this.pos.x, dz = player.pos.z - this.pos.z;
    const wantYaw = Math.atan2(dx, dz);
    this.yaw += angleWrap(wantYaw - this.yaw) * Math.min(1, dt * 4.5);
    this.root.rotation.y = this.yaw;

    if (this.dead) {
      this._updateDeath(dt);
      this.root.position.copy(this.pos);
      return;
    }

    // phases & aura
    const wantAura = this.phase === 1 ? 0 : this.phase === 2 ? 0.45 : 0.9;
    this.aura = damp(this.aura, wantAura, 3, dt);
    this.auraLight.intensity = this.aura * (22 + Math.sin(this.animT * 5) * 5);
    this.mats.gold.emissiveIntensity = 0.35 + this.aura * 1.5 + this.hitFlash * 1.5;
    this.mats.armor.emissiveIntensity = 0.25 + this.aura * 0.9 + this.hitFlash * 2.2;
    this.mats.glow.opacity = (this.phase >= 2 ? 0.85 : 0.25) + Math.sin(this.animT * 6) * 0.1;
    this.emblemMat.emissiveIntensity = 1.2 + this.aura * 3 + Math.sin(this.animT * 4) * 0.3;

    // AI state machine
    switch (this.state) {
      case 'idle': {
        if (this.stateT >= this.idleTime) {
          const pool = PHASE_POOL[this.phase];
          let pick = pool[(Math.random() * pool.length) | 0];
          // avoid chariot charge if too close, avoid repeating aoe twice
          if (pick === 'rushAttack' && Math.hypot(dx, dz) < 7) pick = 'emberVolley';
          if (pick === this.move) pick = pool[(pool.indexOf(pick) + 1) % pool.length];
          this._startMove(pick);
        }
        break;
      }
      case 'tell': {
        const def = this.moveDef;
        if (this.stateT >= def.tell) {
          this.state = 'strike';
          this.stateT = 0;
          if (def.kind !== 'charge') {
            this._resolveStrike();
            this._clearTelegraphs();
          }
        }
        break;
      }
      case 'strike': {
        if (this.move === 'rushAttack') {
          this._updateCharge(dt);
          if (this.stateT > 0.55 || this._chargeDist <= 0) {
            this._clearTelegraphs();
            this.state = 'recover';
            this.stateT = 0;
          }
        } else if (this.stateT > 0.3) {
          this.state = 'recover';
          this.stateT = 0;
        }
        break;
      }
      case 'recover': {
        if (this.stateT >= (this.moveDef?.recover ?? 0.8)) {
          this.state = 'idle';
          this.stateT = 0;
          this.move = null;
          this.moveDef = null;
          this.idleTime = (this.phase === 1 ? 1.5 : this.phase === 2 ? 1.15 : 0.85) + Math.random() * 0.5;
        }
        break;
      }
    }

    // separation: keep boss roughly in place unless charging
    this.root.position.copy(this.pos);
    this._animate(dt);
  }

  _updateCharge(dt) {
    const player = this._player;
    if (this._chargeDist === undefined || this.stateT < 0.02) this._chargeDist = 15;
    const speed = 28;
    const step = Math.min(this._chargeDist, speed * dt);
    this._chargeDist -= step;
    const nx = this.pos.x + this._chargeDir.x * step;
    const nz = this.pos.z + this._chargeDir.z * step;
    const r = Math.hypot(nx, nz);
    if (r > 40) {
      this.pos.x = nx / r * 40; this.pos.z = nz / r * 40;
      this._chargeDist = 0;
    } else {
      this.pos.x = nx; this.pos.z = nz;
    }
    this.options.arena?.resolveXZ(this.pos, this.radius * 0.65);
    this._chargeDist = this._chargeDist ?? 15;
    // dust + sparks
    if (this.fx && Math.random() < 0.7) {
      this.fx.dustBurst(new THREE.Vector3(this.pos.x, 0.15, this.pos.z), { count: 4, color: 0xb08a62, speed: 2.5, size: 2.2, life: 1.0, up: 0.4, spread: 1.2 });
    }
    this.wheels.forEach((w) => { w.rotation.x += dt * 18; });
    const d = Math.hypot(player.pos.x - this.pos.x, player.pos.z - this.pos.z);
    if (!this._chargeHit && d < 3.0) {
      this._chargeHit = true;
      if (player.invulnerable > 0) {
        this._event('dodged', { move: this.move });
      } else if (player.parryTimer > 0) {
        this._event('parrySuccess', { move: this.move, perfect: player.parryAge < 0.17, point: this.pos.clone() });
      } else {
        this.options.onHitPlayer?.({ move: this.move, name: this.moveDef.name, damage: this.moveDef.damage, kind: 'charge' });
      }
    }
  }

  _animate(dt) {
    const t = this.animT;
    const m = this.move;
    const st = this.state;
    const tellK = st === 'tell' && this.moveDef ? clamp(this.stateT / this.moveDef.tell, 0, 1) : 0;

    // body idle motion
    const breathe = Math.sin(t * 1.7) * 0.012;
    this.torso.position.y = 1.0 + breathe + (this.phase === 3 ? 0 : 0);
    this.torso.rotation.x = 0.03 + Math.sin(t * 0.9) * 0.015;
    this.head.rotation.y = Math.sin(t * 0.6) * 0.12;
    this.head.rotation.x = -0.05;
    this.body.position.y = this.phase === 3 ? 0.0 : this.bodyBaseY;
    this.body.position.z = -0.05;

    // skirt sway
    this.skirt.rotation.x = Math.sin(t * 1.3) * 0.03;
    this.skirt.rotation.z = Math.sin(t * 1.1) * 0.025;

    // flag flutter
    if (this.flag && this.chariot.visible) {
      const base = this.flag.userData.base;
      const pos = this.flag.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const x = base[i * 3];
        pos.setZ(i, Math.sin(x * 3.6 - t * 3.2) * 0.2 * (x / 1.25) + Math.sin(x * 5.2 + t * 2.1) * 0.06);
      }
      pos.needsUpdate = true;
    }

    // ---- arms & body pose targets
    let LshX = 0.25, LshZ = 0.35, LelX = -0.35;   // left arm holds bow forward-left
    let RshX = 0.1, RshZ = -0.3, RelX = -0.2;
    let LshY = 0;
    // default: bow held diagonally across front
    LshX = 0.95; LshZ = 0.25; LelX = -0.55;
    RshX = 0.35; RshZ = -0.35; RelX = -0.9;

    if (m === 'emberVolley' && (st === 'tell' || st === 'strike')) {
      // draw Vijaya
      const k = st === 'tell' ? tellK : 1;
      LshX = 1.45; LshZ = 0.12; LelX = -0.12;
      RshX = 1.35; RshZ = -0.55 - k * 0.1; RelX = -1.15 - k * 1.1;
      this.torso.rotation.y = -0.35;
      this.head.rotation.y = 0.35;
    } else if (m === 'solarRing' && (st === 'tell' || st === 'strike')) {
      const k = st === 'tell' ? tellK : 1;
      LshX = 0.3; LshZ = 0.4; LelX = -0.4;
      RshX = 0.2 - k * 0.4; RshZ = -2.55; RelX = -0.1;
      this.torso.rotation.x = -0.08 * k;
    } else if (m === 'aegisBurst' && (st === 'tell' || st === 'strike')) {
      const k = st === 'tell' ? tellK : 1;
      LshX = 0.1; LshZ = 1.15 + k * 0.4; LelX = -0.2;
      RshX = 0.1; RshZ = -1.15 - k * 0.4; RelX = -0.2;
      this.torso.rotation.x = -0.12 * k;
      this.body.position.y = this.bodyBaseY + (st === 'tell' ? k * 0.25 : 0);
    } else if (m === 'sunfall' && (st === 'tell' || st === 'strike')) {
      const k = st === 'tell' ? tellK : 1;
      LshX = 2.7 * k; LshZ = 0.25; LelX = -0.3;
      RshX = 2.7 * k; RshZ = -0.25; RelX = -0.3;
      this.torso.rotation.x = -0.2 * k;
      this.body.position.y = this.bodyBaseY + Math.sin(k * Math.PI) * 0.35;
    } else if (m === 'duskBarrage' && (st === 'tell' || st === 'strike')) {
      LshX = 0.1; LshZ = 1.0; LelX = -0.2;
      RshX = 0.1; RshZ = -1.0; RelX = -0.2;
      this.body.position.y = this.bodyBaseY + tellK * 0.35;
    } else if (m === 'arcSweep' && (st === 'tell' || st === 'strike')) {
      const k = st === 'tell' ? tellK : 1;
      RshZ = -1.6 - k * 0.8; RshX = 0.4; RelX = -0.4;
      LshX = 0.5; LshZ = 0.5;
      this.torso.rotation.y = 0.5 * k;
    } else {
      this.torso.rotation.y = damp(this.torso.rotation.y, 0, 6, dt);
    }

    const sm = Math.min(1, dt * 10);
    this.armL.shoulder.rotation.x = lerp(this.armL.shoulder.rotation.x, LshX, sm);
    this.armL.shoulder.rotation.z = lerp(this.armL.shoulder.rotation.z, LshZ, sm);
    this.armL.elbow.rotation.x = lerp(this.armL.elbow.rotation.x, LelX, sm);
    this.armR.shoulder.rotation.x = lerp(this.armR.shoulder.rotation.x, RshX, sm);
    this.armR.shoulder.rotation.z = lerp(this.armR.shoulder.rotation.z, RshZ, sm);
    this.armR.elbow.rotation.x = lerp(this.armR.elbow.rotation.x, RelX, sm);

    // bow orientation in left hand: keep roughly vertical facing forward
    this.bow.rotation.set(Math.PI / 2, 0, Math.PI / 2);

    // wheels idle rotation
    if (this.chariot.visible && this.state !== 'strike') {
      this.wheels.forEach((w, i) => { w.rotation.x += dt * (i % 2 ? 0.25 : -0.25); });
    }

    // war horses: fly-gallop bob + swinging legs
    if (this.chariot.visible) {
      const charging = this.state === 'strike' && this.move === 'rushAttack';
      const g = t * (charging ? 15 : 7.5);
      this.horseRig.position.y = Math.sin(g) * 0.05;
      this.horseRig.rotation.x = Math.sin(g + 0.8) * 0.028;
      const dm = this._dm || (this._dm = new THREE.Object3D());
      const lb = this._legBases;
      for (let i = 0; i < 2; i++) {
        const ph = this._horses[i].phase;
        for (let l = 0; l < 4; l++) {
          const idx = i * 4 + l;
          const b = lb[idx];
          dm.position.set(b[0], b[1], b[2]);
          const legPhase = l === 0 ? 0 : l === 1 ? Math.PI : l === 2 ? Math.PI * 0.55 : Math.PI * 1.55;
          dm.rotation.x = Math.sin(g + ph + legPhase) * (l < 2 ? 0.6 : 0.48);
          dm.rotation.z = 0;
          dm.updateMatrix();
          this.horseLegs.setMatrixAt(idx, dm.matrix);
          this.horseHooves.setMatrixAt(idx, dm.matrix);
        }
      }
      this.horseLegs.instanceMatrix.needsUpdate = true;
      this.horseHooves.instanceMatrix.needsUpdate = true;
    }

    // hit flinch
    if (this.hitFlash > 0.01) {
      this.torso.rotation.z = Math.sin(t * 60) * 0.05 * this.hitFlash;
    } else {
      this.torso.rotation.z = 0;
    }
  }

  _updateDeath(dt) {
    const k = clamp(this.stateT / 1.8, 0, 1);
    // sink to knees and fall
    this.body.rotation.x = -k * 1.15;
    this.body.position.y = this.bodyBaseY * (1 - k) - k * 0.6;
    this.body.position.z = -0.05 + k * 0.4;
    this.mats.gold.emissiveIntensity = 0.35 * (1 - k) + Math.sin(this.stateT * 32) * 0.15 * (1 - k);
    this.auraLight.intensity = Math.max(0, 1 - k) * 20;
    this.root.rotation.z = Math.sin(this.stateT * 3) * 0.04 * (1 - k);
  }
}
