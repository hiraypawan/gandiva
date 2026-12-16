// The duel director: owns the game state machine, wires input to player
// actions, spawns astra effects, applies damage, and drives the HUD/screens.

import * as THREE from 'three';
import { Player, PLAYER_STATE } from '../combat/player.js';
import { Boss } from '../combat/boss.js';
import { ASTRAS, astraForCode, SerpentArrow } from '../combat/astras.js';
import { clamp, rand } from '../core/math.js';

export const GAME = {
  TITLE: 'title', FIGHT: 'fight', PAUSE: 'pause', VICTORY: 'victory', DEFEAT: 'defeat',
};

export class Duel {
  constructor({ scene, player, boss, fx, audio, hud, screens, env, camera, arrows }) {
    this.scene = scene; this.player = player; this.boss = boss; this.fx = fx;
    this.audio = audio; this.hud = hud; this.screens = screens; this.env = env;
    this.camera = camera; this.arrows = arrows;
    this.state = GAME.TITLE;
    this.cooldowns = new Array(ASTRAS.length).fill(0);
    this.powerArrowCd = 0;
    this.time = 0;
    this.stats = { parries: 0, astras: 0, hits: 0 };
    this._wiring();
  }

  _wiring() {
    this.screens.onStart = () => this.start();
    this.screens.onRestart = () => this.restart();
    this.screens.onResume = () => this.resume();
  }

  start() {
    this.state = GAME.FIGHT;
    this.screens.hide();
    this.hud.showHUD(true);
    this.hud.showBoss(true);
    this.audio.init();
    this.audio.resume();
    this.audio.sfx('conch');
    this.hud.toast('THE DUEL BEGINS', 'Karna of Anga stands before you', 2400);
  }

  restart() {
    window.location.reload();
  }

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
    this.player.camera && this.camera && this.canvasLock?.();
  }

  win() {
    this.state = GAME.VICTORY;
    this.hud.showHUD(false);
    this.audio.sfx('victory');
    this.audio.sfx('gong');
    const pct = Math.round((this.player.hp / this.player.maxHp) * 100);
    const stats = `PARRIES ${this.stats.parries} · ASTRAS LOOSED ${this.stats.astras} · LIFE REMAINING ${pct}%`;
    setTimeout(() => this.screens.renderVictory(stats), 1300);
  }

  lose() {
    this.state = GAME.DEFEAT;
    this.hud.showHUD(false);
    this.audio.sfx('defeat');
    const pct = Math.round((1 - this.boss.hp / this.boss.maxHp) * 100);
    const stats = `KARNA WOUNDED ${pct}% · PARRIES ${this.stats.parries} · ASTRAS LOOSED ${this.stats.astras}`;
    setTimeout(() => this.screens.renderDefeat(stats), 1600);
  }

  // ------------------------------------------------------------ per frame
  update(dt, rawDt, input) {
    this.time += dt;
    if (this.state !== GAME.FIGHT) {
      if (this.state === GAME.TITLE && input.wasPressed('Enter')) this.start();
      if (this.state === GAME.PAUSE && input.wasPressed('Escape')) this.resume();
      return;
    }
    if (input.wasPressed('Escape')) { this.pause(); return; }

    this.player.look(input.mouse.dx, input.mouse.dy);
    this.player.update(dt, input);

    // astras
    for (let i = 0; i < ASTRAS.length; i++) this.cooldowns[i] = Math.max(0, this.cooldowns[i] - dt);
    const code = input.consumeAny(['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0', 'Minus', 'Equal']);
    if (code) this.castAstra(code);

    // player arrow spawn (from release event queued on player)
    if (this.player.pendingRelease) {
      const r = this.player.pendingRelease;
      this.player.pendingRelease = null;
      const speed = 26 + r.power * 34;
      const dmg = 6 + r.power * 14;
      this.arrows.spawn({
        origin: r.origin, dir: r.dir, speed, power: r.power, damage: dmg,
        kind: 'normal',
      });
      this.audio.sfx('bowRelease');
      this.audio.sfx('arrowWhoosh');
      this.player.fovPunch = -2;
    }

    this.boss.update(dt, this.player, Math.random);

    // on-target crosshair check
    const toBoss = this.boss.pos.clone().add(new THREE.Vector3(0, 1.1, 0)).sub(this.player.pos);
    const aimDot = toBoss.clone().normalize().dot(this.player.forward());
    this.hud.setOnTarget(aimDot > 0.985 && toBoss.length() < 45);

    this.arrows.update(dt);

    // HUD
    this.hud.updatePlayer(this.player);
    this.hud.updateBoss(this.boss.hp, this.boss.maxHp, this.boss.phase);
    this.hud.updateAstras(this.cooldowns, this.player.tejas);
    this.audio.tickMusic(dt, 0.3 + this.player.karma / 140 + (1 - this.boss.hp / this.boss.maxHp) * 0.4);

    // end conditions
    if (this.boss.dead && this.state === GAME.FIGHT) this.win();
    if (this.player.dead && this.state === GAME.FIGHT) this.lose();
  }

  castAstra(code) {
    const i = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0', 'Minus', 'Equal'].indexOf(code);
    const astra = astraForCode(code);
    if (!astra || i < 0) return;
    if (this.cooldowns[i] > 0) { this.audio.sfx('ui'); return; }
    if (astra.kind === 'execute' && (this.boss.hp > this.boss.maxHp * 0.15)) {
      this.hud.toast('NOT YET', 'Anjalika answers only a spent foe', 1200);
      this.audio.sfx('ui');
      return;
    }
    if (!this.player.spendTejas(astra.cost)) {
      this.hud.toast('TEJAS TOO LOW', 'Parry to gather fire', 1200);
      this.audio.sfx('ui');
      return;
    }
    this.cooldowns[i] = astra.cooldown;
    this.hud.fireSlot(i);
    this.stats.astras++;
    this.audio.sfx('astraCast');
    this.audio.sfx('montra');

    const origin = this.player.muzzle();
    const dir = this.player.forward();
    const impact = origin.clone().addScaledVector(dir, Math.min(18, this.player.pos.distanceTo(this.boss.pos) + 2));
    impact.y = Math.max(impact.y, 0.1);

    switch (astra.kind) {
      case 'homing': {
        this.fx.addEffect(new SerpentArrow(this.scene, origin, this.boss.pos.clone(), astra, (t) => {
          this.boss.takeDamage(astra.damage, { heavy: true });
          this.fx.astraBurst(this.boss.pos.clone().add(new THREE.Vector3(0, 1, 0)), astra, { scale: 0.9 });
          this.fx.impact('flesh', this.boss.pos.clone().add(new THREE.Vector3(0, 1.2, 0)), null);
          this.hud.toast(astra.name, 'the serpent finds its mark', 1100);
          this.audio.sfx('hitFlesh');
        }));
        break;
      }
      case 'chain': {
        const pts = [origin, this.boss.pos.clone().add(new THREE.Vector3(0, 1.6, 0)), this.boss.pos.clone().add(new THREE.Vector3(2.5, 0.2, 1.5))];
        this.fx.lightning(pts, astra);
        this.boss.takeDamage(astra.damage, { heavy: true });
        this.fx.astraBurst(this.boss.pos.clone().add(new THREE.Vector3(0, 1, 0)), astra, { scale: 0.8 });
        this.audio.sfx('hitArmor');
        break;
      }
      case 'execute':
      case 'ultimate':
      case 'nuke': {
        this.fx.astraBurst(impact, astra, { scale: astra.kind === 'ultimate' ? 1.6 : 1.2, mandala: true });
        this.boss.takeDamage(astra.damage, { heavy: true });
        this.player.camShake = 1.6;
        this.hud.toast(astra.name, astra.lore, 2000);
        if (astra.id === 'brahmashira') this.player.takeDamage(18);
        break;
      }
      case 'storm':
      case 'field': {
        this.fx.astraBurst(impact, astra, { scale: 1.1 });
        this.boss.takeDamage(astra.damage * 0.5, { heavy: true });
        this.hud.toast(astra.name, astra.lore, 1600);
        break;
      }
      case 'cone':
      case 'burst':
      default: {
        this.fx.astraBurst(impact, astra, { scale: 1 });
        const near = this.boss.pos.distanceTo(impact) < astra.radius + 1.5;
        if (near) {
          this.boss.takeDamage(astra.damage, { heavy: true });
          this.fx.impact(astra.id === 'varuna' ? 'water' : astra.id === 'agni' ? 'fire' : 'ground',
            this.boss.pos.clone().add(new THREE.Vector3(0, 1.1, 0)), null);
        }
        if (astra.id === 'agni') this.env?.pulseGust?.(this.boss.pos);
        this.hud.toast(astra.name, astra.lore, 1400);
        break;
      }
    }
    this.player.fovPunch = -4;
    this.player.camShake = Math.max(this.player.camShake, 0.7);
  }

  // Damage callbacks from boss moves
  onBossDamage(move) {
    this.player.takeDamage(move.damage);
    this.fx.damageTaken();
    this.audio.sfx('hurt');
    this.player.camShake = 1.0;
  }

  onBossHitArrow(arrow) {
    const dmg = arrow.damage * (1 + this.player.karma / 100);
    this.boss.takeDamage(dmg);
    this.stats.hits++;
    this.player.addKarma(4);
    this.player.tejas = Math.min(100, this.player.tejas + 3);
    this.fx.impact('armor', arrow.pos.clone(), arrow);
    this.player.camShake = Math.max(this.player.camShake, 0.25);
  }

  onBossEvent(type, data) {
    switch (type) {
      case 'bossTell': this.audio.sfx('bossTell'); break;
      case 'bossStrike': this.audio.sfx('bossSwing'); break;
      case 'phase2':
        this.hud.toast('KAVACHA & KUNDALA', 'His armour turns the astra aside', 2400);
        this.audio.sfx('gong');
        break;
      case 'phase3':
        this.hud.toast('RADHEYA, AT THE WHEEL', 'The sun sinks. He fights on foot.', 2600);
        this.audio.sfx('gong');
        break;
      case 'bossDead': break;
      default: break;
    }
  }

  onPerfectParry() {
    this.stats.parries++;
    this.audio.sfx('parry');
    this.hud.toast('PERFECT PARRY', '+16 Tejas', 900);
    this.player.tejas = Math.min(100, this.player.tejas + 16);
  }
}
