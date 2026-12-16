// The duel director: owns the game state machine, wires input to player
// actions, spawns astra effects and arrows, resolves damage/parries, and
// drives the HUD, audio and screens.

import * as THREE from 'three';
import { ASTRA_KEYS, ASTRAS, ASTRA_BY_ID, astraForCode } from '../combat/astras.js';
import { clamp } from '../core/math.js';
import { KauravaEncounter } from '../army/kaurava.js';

export const GAME = {
  TITLE: 'title', FIGHT: 'fight', PAUSE: 'pause', VICTORY: 'victory', DEFEAT: 'defeat',
};

const TITLE_CAM_POS = new THREE.Vector3(0, 4.4, 30);
const TITLE_CAM_TARGET = new THREE.Vector3(0, 2.4, -9);
const CHEST_OFFSETS = { 1: 2.5, 2: 2.5, 3: 1.45 };

export class Duel {
  constructor({ scene, player, boss, fx, audio, hud, screens, env, camera, arrows, input }) {
    this.scene = scene; this.player = player; this.boss = boss; this.fx = fx;
    this.audio = audio; this.hud = hud; this.screens = screens; this.env = env;
    this.camera = camera; this.arrows = arrows; this.input = input || null;
    this.state = GAME.TITLE;
    this.cooldowns = new Array(ASTRAS.length).fill(0);
    this.time = 0;
    this.titleT = 0;
    this.stats = { parries: 0, astras: 0, hits: 0 };
    this._victoryTimer = 0;
    this._defeatTimer = 0;
    this._aiming = false;
    this._wasTitle = true;
    this._onTarget = false;
    this.canvasLock = null;
    this._wiring();
    this._titleCamera(0);
    if (this.player.view) this.player.view.visible = false;
  }

  _wiring() {
    this.screens.onStart = () => this.start('duel');
    this.screens.onSkirmish = () => this.start('skirmish');
    this.screens.onRestart = () => this.restart();
    this.screens.onResume = () => this.resume();
  }

  start(mode = 'duel') {
    if (this.state === GAME.FIGHT) return;
    this.mode = mode;
    this.state = GAME.FIGHT;
    this.screens.hide();
    this.hud.showHUD(true);
    this.hud.showBoss(true);
    this.audio.init();
    this.audio.resume();
    this.audio.sfx('conch');
    this.hud.toast('THE DUEL BEGINS', 'Karna of Anga stands before you', 2600);
    // reset player to the start mark
    this.player.pos.set(0, 1.7, 14.5);
    this.player.yaw = 0;
    this.player.pitch = 0.02;
    this.player.camera.rotation.set(this.player.pitch, this.player.yaw, 0);
    if (this.player.view) this.player.view.visible = true;
    this.skirmish?.dispose();
    this.skirmish = null;
    this.boss.root.visible = mode === 'duel';
    this.hud.showBoss(mode === 'duel');
    this.hud.setObjective('');
    if (mode === 'skirmish') {
      this.boss.dead = true; // prevents the hidden duel boss from receiving stray astra hits
      this.skirmish = new KauravaEncounter(this.scene, {
        arrows: this.arrows, player: this.player, fx: this.fx, audio: this.audio,
        onComplete: () => this._skirmishWin(),
      });
      this.arrows.onTargetHit = (enemy, arrow) => this.skirmish?.damage(enemy, arrow.damage * (1 + this.player.karma / 100), arrow);
      this.hud.setObjective('SKIRMISH · DEFEAT ALL ' + this.skirmish.remaining + ' KAURAVA ARCHERS');
      this.hud.toast('THE LINES ADVANCE', 'Watch for the red tell before each volley', 3000);
    } else {
      this.boss.dead = false;
      this.arrows.onTargetHit = () => {};
      this.hud.toast('THE DUEL BEGINS', 'Karna of Anga stands before you', 2600);
    }
    this.canvasLock?.();
  }

  restart() { window.location.reload(); }

  pause() {
    if (this.state !== GAME.FIGHT) return;
    this.state = GAME.PAUSE;
    this.screens.renderPause();
    document.exitPointerLock?.();
  }

  resume() {
    if (this.state !== GAME.PAUSE) return;
    this.state = GAME.FIGHT;
    this.screens.hide();
    this.canvasLock?.();
  }

  _skirmishWin() {
    if (this.state !== GAME.FIGHT) return;
    this.state = GAME.VICTORY;
    this.hud.showHUD(false);
    this.hud.setObjective('');
    this.audio.sfx('victory');
    this.audio.sfx('gong');
    const stats = `KAURAVA ARCHERS DEFEATED · PARRIES ${this.stats.parries} · ASTRAS LOOSED ${this.stats.astras}`;
    setTimeout(() => this.screens.renderSkirmishVictory(stats), 900);
  }

  win() {
    if (this.state !== GAME.FIGHT) return;
    this.state = GAME.VICTORY;
    this.hud.showHUD(false);
    this.audio.sfx('victory');
    this.audio.sfx('gong');
    this.fx?.slowMoPulse(1.2, 0.35);
    const pct = Math.round((this.player.hp / this.player.maxHp) * 100);
    const stats = `PARRIES ${this.stats.parries} · ASTRAS LOOSED ${this.stats.astras} · LIFE REMAINING ${pct}%`;
    setTimeout(() => this.screens.renderVictory(stats), 1800);
  }

  lose() {
    if (this.state !== GAME.FIGHT) return;
    this.state = GAME.DEFEAT;
    this.hud.showHUD(false);
    this.audio.sfx('defeat');
    const stats = this.mode === 'skirmish'
      ? `ARCHERS REMAINING ${this.skirmish?.remaining ?? 0} · PARRIES ${this.stats.parries} · ASTRAS LOOSED ${this.stats.astras}`
      : `KARNA WOUNDED ${Math.round((1 - this.boss.hp / this.boss.maxHp) * 100)}% · PARRIES ${this.stats.parries} · ASTRAS LOOSED ${this.stats.astras}`;
    this.hud.setObjective('');
    setTimeout(() => this.mode === 'skirmish'
      ? this.screens.renderSkirmishDefeat(stats)
      : this.screens.renderDefeat(stats), 1200);
  }

  // ------------------------------------------------------------ title camera
  _titleCamera(dt) {
    this.titleT += dt;
    const a = -0.18 + Math.sin(this.titleT * 0.12) * 0.22;
    const r = 27;
    this.camera.position.set(Math.sin(a) * r * 0.55, 3.6 + Math.sin(this.titleT * 0.21) * 0.55, 12 + Math.cos(a) * r);
    this.camera.lookAt(TITLE_CAM_TARGET);
    this.camera.fov = 62;
    this.camera.updateProjectionMatrix();
  }

  // ------------------------------------------------------------ per frame
  update(dt, rawDt, input) {
    this.time += dt;

    if (this.state === GAME.TITLE) {
      this._titleCamera(dt);
      if (input.wasPressed('Enter')) this.start();
      return;
    }
    if (this.state === GAME.PAUSE) {
      if (input.wasPressed('Escape')) this.resume();
      return;
    }
    if (this.state === GAME.VICTORY) {
      this._victoryTimer += rawDt;
      // slow hero orbit of the fallen Karna
      const a = this.player.yaw + Math.PI * 0.5 + this._victoryTimer * 0.12;
      const target = this.boss.pos;
      const px = target.x + Math.sin(a) * 8.5;
      const pz = target.z + Math.cos(a) * 8.5;
      this.camera.position.x += (px - this.camera.position.x) * Math.min(1, rawDt * 1.4);
      this.camera.position.z += (pz - this.camera.position.z) * Math.min(1, rawDt * 1.4);
      this.camera.position.y += (3.0 - this.camera.position.y) * Math.min(1, rawDt * 1.4);
      this.camera.lookAt(target.x, 1.4, target.z);
      this.arrows.update(rawDt);
      this.boss.update(rawDt, this.player);
      return;
    }
    if (this.state === GAME.DEFEAT) {
      this._defeatTimer += rawDt;
      // camera sinks to the ground
      this.camera.position.y += (0.35 - this.camera.position.y) * Math.min(1, rawDt * 2.2);
      this.camera.rotation.z += (0.55 - this.camera.rotation.z) * Math.min(1, rawDt * 2);
      this.arrows.update(rawDt);
      this.boss.update(rawDt, this.player);
      return;
    }

    if (input.wasPressed('Escape')) { this.pause(); return; }

    // --- player
    const sens = input.locked ? 1 : 1; // mouse deltas only accumulate when locked
    this.player.look(input.mouse.dx * sens, input.mouse.dy * sens);
    this.player.update(dt, input);

    if (this.mode === 'skirmish') {
      for (let i = 0; i < ASTRAS.length; i++) this.cooldowns[i] = Math.max(0, this.cooldowns[i] - dt);
      const skirmishCode = input.consumeAny(ASTRA_KEYS);
      if (skirmishCode) this.castAstra(skirmishCode);
      if (this.player.pendingRelease) {
        const r = this.player.pendingRelease;
        this.player.pendingRelease = null;
        this.arrows.spawn({ origin: r.origin, dir: r.dir, speed: 34 + r.power * 46, power: r.power, damage: 16 + r.power * 24, kind: 'normal' });
        this.audio.sfx('bowRelease');
        this.audio.sfx('arrowWhoosh');
      }
      this.skirmish?.update(dt);
      this.arrows.update(dt);
      this.hud.setObjective(`SKIRMISH · ${this.skirmish?.remaining ?? 0} KAURAVA ARCHERS REMAIN`);
      this.hud.updatePlayer(this.player);
      this.hud.updateAstras(this.cooldowns, this.player.tejas);
      if (this.player.dead && this.state === GAME.FIGHT) this.lose();
      return;
    }

    // --- astras
    for (let i = 0; i < ASTRAS.length; i++) this.cooldowns[i] = Math.max(0, this.cooldowns[i] - dt);
    const code = input.consumeAny(ASTRA_KEYS);
    if (code) this.castAstra(code);

    // --- player arrow release
    if (this.player.pendingRelease) {
      const r = this.player.pendingRelease;
      this.player.pendingRelease = null;
      const speed = 34 + r.power * 46;
      const dmg = 9 + r.power * 17;
      this.arrows.spawn({
        origin: r.origin, dir: r.dir, speed, power: r.power, damage: dmg, kind: 'normal',
      });
      this.audio.sfx('bowRelease');
      this.audio.sfx('arrowWhoosh');
    }

    // --- boss & arrows
    this.boss.update(dt, this.player);
    this.arrows.update(dt);

    // --- on-target crosshair hint
    const chest = new THREE.Vector3(this.boss.pos.x, this.boss.pos.y + (CHEST_OFFSETS[this.boss.phase] || 2.5), this.boss.pos.z);
    const to = chest.clone().sub(this.camera.position);
    const dist = to.length();
    const dot = to.normalize().dot(this.player.forward());
    const onTarget = !this.boss.dead && dist < 48 && dot > 0.995;
    if (onTarget !== this._onTarget) { this._onTarget = onTarget; this.hud.setOnTarget(onTarget); }

    // --- HUD & audio
    this.hud.updatePlayer(this.player);
    this.hud.updateBoss(this.boss.hp, this.boss.maxHp, this.boss.phase);
    this.hud.updateAstras(this.cooldowns, this.player.tejas);

    // --- end conditions
    if (this.boss.dead && this.state === GAME.FIGHT) this.win();
    if (this.player.dead && this.state === GAME.FIGHT) this.lose();
  }

  // ------------------------------------------------------------ astra casting
  _aimPoint() {
    // Ray from the camera; if it passes close to Karna, land there, else 22m out.
    const origin = this.camera.position.clone();
    const dir = this.player.forward();
    const chestY = CHEST_OFFSETS[this.boss.phase] || 2.5;
    const target = new THREE.Vector3(this.boss.pos.x, chestY, this.boss.pos.z);
    const to = target.clone().sub(origin);
    const t = to.dot(dir);
    let point;
    if (t > 1) {
      const closest = origin.clone().addScaledVector(dir, t);
      const miss = closest.distanceTo(target);
      if (miss < 4.0) point = target.clone();
      else point = origin.clone().addScaledVector(dir, Math.min(22, t + 4));
    } else {
      point = origin.clone().addScaledVector(dir, 18);
    }
    point.y = Math.max(point.y, 0.2);
    return point;
  }

  castAstra(code) {
    const i = ASTRA_KEYS.indexOf(code);
    const astra = astraForCode(code);
    if (!astra || i < 0) return;
    if (this.cooldowns[i] > 0) { this.audio.sfx('ui'); return; }
    if (this.mode !== 'skirmish' && astra.kind === 'execute' && this.boss.hp > this.boss.maxHp * 0.15) {
      this.hud.toast('NOT YET', 'Anjalika answers only a spent foe', 1300);
      this.audio.sfx('ui');
      return;
    }
    if (!this.player.spendTejas(astra.cost)) {
      this.hud.toast('TEJAS TOO LOW', 'Parry his strikes to gather fire', 1300);
      this.audio.sfx('ui');
      return;
    }
    this.cooldowns[i] = astra.cooldown;
    this.hud.fireSlot(i);
    if (this.mode === 'skirmish') {
      this.stats.astras++;
      this.audio.sfx('astraCast');
      this.audio.sfx('montra');
      const origin = this.camera.position.clone();
      const forward = this.player.forward();
      let impact = origin.clone().addScaledVector(forward, 24);
      let best = Infinity;
      for (const enemy of this.skirmish?.enemies ?? []) {
        if (!enemy.alive) continue;
        const center = enemy.root.position.clone().add(new THREE.Vector3(0, 1.2, 0));
        const along = center.clone().sub(origin).dot(forward);
        if (along < 0 || along > 48) continue;
        const miss = center.distanceTo(origin.clone().addScaledVector(forward, along));
        if (miss < Math.max(2, astra.radius) && along < best) { best = along; impact = center; }
      }
      const radius = Math.max(4, astra.radius);
      this.fx.astraBurst(impact, astra, { scale: 0.9 + radius * 0.06, mandala: astra.kind === 'ultimate' || astra.kind === 'execute' });
      this.fx.beam(new THREE.Vector3(impact.x, impact.y + 18, impact.z), new THREE.Vector3(impact.x, 0.2, impact.z), astra.color2 ?? 0xffe0a0, 0.55);
      for (const enemy of this.skirmish?.enemies ?? []) {
        if (enemy.alive && enemy.root.position.distanceTo(impact) <= radius) {
          this.skirmish.damage(enemy, astra.damage, { pos: impact.clone(), astra });
        }
      }
      this.player.camShake = Math.max(this.player.camShake, 0.55);
      this.hud.toast(astra.name, 'Astra strikes the Kaurava line', 1500);
      return;
    }

    this.stats.astras++;
    this.audio.sfx('astraCast');
    this.audio.sfx('montra');

    const origin = this.player.muzzle();
    const fwd = this.player.forward();
    const aim = this._aimPoint();
    const dir = aim.clone().sub(origin).normalize();
    const toBossXZ = Math.hypot(aim.x - this.boss.pos.x, aim.z - this.boss.pos.z);
    const aimedAtBoss = toBossXZ < Math.max(astra.radius, 4.5);

    switch (astra.kind) {
      case 'homing': {
        // Nagastra: a living serpent-arrow that hunts Karna down.
        this.arrows.spawn({
          origin, dir, speed: 42, power: 1, damage: astra.damage, kind: 'astra', astra,
          homeTarget: new THREE.Vector3(this.boss.pos.x, CHEST_OFFSETS[this.boss.phase] || 2.5, this.boss.pos.z),
        });
        this.hud.toast(astra.name, 'the serpent turns in the air for its mark', 1500);
        break;
      }
      case 'chain': {
        // Aindrastra: thunderbolt chain.
        const pts = [origin.clone(), origin.clone().addScaledVector(fwd, 4).add(new THREE.Vector3(0, 1.5, 0))];
        if (aimedAtBoss) {
          pts.push(new THREE.Vector3(this.boss.pos.x, 3.2, this.boss.pos.z));
          pts.push(new THREE.Vector3(this.boss.pos.x + 2.2, 1.6, this.boss.pos.z + 1.2));
        } else {
          pts.push(aim.clone().add(new THREE.Vector3(0, 2.0, 0)));
        }
        this.fx.lightning(pts, astra);
        this.fx.astraBurst(aim, astra, { scale: 1.0 });
        if (aimedAtBoss || toBossXZ < 12) {
          this.boss.takeDamage(astra.damage, { heavy: true });
          this.fx.impact('armor', new THREE.Vector3(this.boss.pos.x, 2.5, this.boss.pos.z), null, { scale: 1.6 });
        }
        this.hud.toast(astra.name, astra.lore, 1600);
        break;
      }
      case 'execute':
      case 'ultimate':
      case 'nuke': {
        const big = astra.kind === 'ultimate' || astra.kind === 'execute';
        const pos = (aimedAtBoss ? new THREE.Vector3(this.boss.pos.x, 1.3, this.boss.pos.z) : aim.clone());
        this.fx.astraBurst(pos, astra, { scale: big ? 1.9 : 1.45, mandala: true, groundY: 0.06 });
        this.fx.beam(new THREE.Vector3(pos.x, 32, pos.z), new THREE.Vector3(pos.x, 0.2, pos.z), astra.color2 ?? 0xffe0a0, big ? 1.5 : 1.0);
        this.player.camShake = Math.max(this.player.camShake, big ? 1.5 : 1.0);
        this.player.fovPunch = -5;
        if (aimedAtBoss) {
          this.boss.takeDamage(astra.damage, { heavy: true });
          this.fx.impact('armor', new THREE.Vector3(this.boss.pos.x, 2.5, this.boss.pos.z), null, { scale: 2 });
        }
        if (astra.id === 'brahmashira') this.player.takeDamage(14);
        this.hud.toast(astra.name, astra.lore, 2300);
        if (big) this.stats.astras++;
        break;
      }
      case 'storm':
      case 'field': {
        const pos = aimedAtBoss ? new THREE.Vector3(this.boss.pos.x, 1.3, this.boss.pos.z) : aim.clone();
        this.fx.astraBurst(pos, astra, { scale: 1.25, mandala: astra.id === 'rudra' });
        if (astra.id === 'rudra') {
          for (let k = 0; k < 3; k++) {
            const a = k / 3 * Math.PI * 2 + 0.4;
            const p = new THREE.Vector3(pos.x + Math.cos(a) * 5, 1, pos.z + Math.sin(a) * 5);
            this.fx.lightning([new THREE.Vector3(p.x + Math.cos(a) * 2, 20, p.z + Math.sin(a) * 2), p], { color: astra.color2, color: astra.color });
          }
        }
        if (aimedAtBoss || toBossXZ < astra.radius + 2) {
          this.boss.takeDamage(astra.damage * (astra.id === 'rudra' ? 1.15 : 0.9), { heavy: true });
        }
        this.hud.toast(astra.name, astra.lore, 1800);
        break;
      }
      case 'cone':
      case 'burst':
      default: {
        // Elemental arrows: Agni, Varuna, Vayu — fast glowing projectiles.
        this.arrows.spawn({
          origin, dir, speed: 64, power: 1, damage: astra.damage, kind: 'astra', astra,
        });
        this.hud.toast(astra.name, astra.lore, 1500);
        break;
      }
    }
    this.player.fovPunch = Math.min(this.player.fovPunch, -4);
    this.player.camShake = Math.max(this.player.camShake, 0.55);
  }

  // ------------------------------------------------------------ callbacks
  onBossDamage(move) {
    this.player.takeDamage(move.damage, { heavy: move.damage >= 20 });
    this.fx.damageTaken();
    this.audio.sfx('hurt');
  }

  onBossArrowHit(arrow) {
    // Player intercepted by a boss arrow.
    if (this.player.parryTimer > 0) {
      const perfect = this.player.parryAge < 0.18;
      this._parryReward(perfect, arrow.pos.clone());
      this.fx.impact('armor', arrow.pos.clone());
      return;
    }
    if (this.player.invulnerable > 0) { return; }
    this.player.takeDamage(arrow.damage, { heavy: true });
    this.fx.impact('flesh', arrow.pos.clone(), arrow);
    this.fx.damageTaken();
    this.audio.sfx('hurt');
  }

  onBossHitArrow(arrow) {
    const dmg = arrow.damage * (1 + this.player.karma / 100);
    this.boss.takeDamage(dmg, { heavy: !!arrow.astra });
    this.stats.hits++;
    this.player.addKarma(3);
    this.player.addTejas(arrow.astra ? 4 : 2.5);
    const hitPos = arrow.pos.clone();
    if (arrow.astra) {
      this.fx.astraBurst(hitPos, arrow.astra, { scale: 1.1, mandala: false });
      this.hud.toast(arrow.astra.name, arrow.astra.lore, 1800);
      this.audio.sfx('gong');
      this.player.camShake = Math.max(this.player.camShake, 0.8);
    } else {
      this.fx.impact('armor', hitPos, arrow);
      this.audio.sfx('hitArmor');
      this.player.camShake = Math.max(this.player.camShake, 0.2);
    }
  }

  _parryReward(perfect, point) {
    this.stats.parries++;
    this.player.addTejas(perfect ? 16 : 8);
    this.player.addKarma(perfect ? 5 : 2);
    this.audio.sfx('parry');
    this.hud.toast(perfect ? 'PERFECT PARRY' : 'PARRY', perfect ? '+16 Tejas' : '+8 Tejas', 950);
    const c = this.camera.position.clone().addScaledVector(this.player.forward(), 1.4);
    c.y -= 0.1;
    this.fx.pulseRing(new THREE.Vector3(c.x, c.y - 0.8, c.z), 3.2, 0xffe2a0, 0.4, 0.08);
    this.fx.sparkBurst(c, { count: perfect ? 46 : 24, color: 0xffe2a0, speed: perfect ? 12 : 8, size: 0.55, life: 0.5, gravity: 4 });
    this.fx.flash(0xffd27a, perfect ? 0.28 : 0.14);
    this.player.camShake = Math.max(this.player.camShake, perfect ? 0.8 : 0.45);
    if (perfect) this.fx.slowMoPulse(0.16, 0.45);
    // a perfect parry burns Karna back
    if (perfect && !this.boss.dead) {
      this.boss.takeDamage(16);
      this.fx.impact('armor', new THREE.Vector3(this.boss.pos.x, 2.4, this.boss.pos.z), null, { scale: 1.2 });
    }
    return point;
  }

  onParrySuccess(data) {
    // Called when Karna's melee / AoE / charge strike connects into a parry.
    const perfect = !!data.perfect;
    this._parryReward(perfect, data.point);
  }

  onDodged() {
    // i-frame dodge: visual streak
    this.fx.sparkBurst(new THREE.Vector3(this.player.pos.x, 1.2, this.player.pos.z), { count: 16, color: 0xaad8ff, speed: 4, size: 0.45, life: 0.45, gravity: 0 });
  }

  onBossEvent(type, data = {}) {
    switch (type) {
      case 'bossTell': {
        this.audio.sfx('bossTell');
        if (data.move === 'vasaviShakti') this.hud.toast('VASAVI SHAKTI', 'Leave the golden ring — now!', 1500);
        else if (data.move === 'kavacaBurst') this.hud.toast('He gathers the kavaca', 'Get clear of him', 1100);
        break;
      }
      case 'bossStrike': this.audio.sfx('bossSwing'); break;
      case 'parrySuccess': this.onParrySuccess(data); break;
      case 'dodged': this.onDodged(); break;
      case 'phase2':
        this.hud.toast('KAVACA & KUNDALA', 'His golden armour wakes. Strike true.', 2500);
        this.audio.sfx('gong');
        break;
      case 'phase3':
        this.hud.toast('RADHEYA, AT THE WHEEL', 'The chariot breaks. He fights on foot.', 2700);
        this.audio.sfx('gong');
        break;
      case 'bossDead': {
        const p = new THREE.Vector3(this.boss.pos.x, 1.6, this.boss.pos.z);
        this.fx.astraBurst(p, { color: 0xffc45a, color2: 0xfff2cc, radius: 9 }, { scale: 1.6, mandala: true });
        this.audio.sfx('gong');
        this.hud.toast('KARNA FALLS', 'The sun sets on Radheya', 2400);
        break;
      }
      default: break;
    }
  }
}
