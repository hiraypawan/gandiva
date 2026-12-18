// The arena director: owns the title / fight / pause / result state machine for
// the 1v1, 2v2 and 5v5 shastra-astra team battles. The player's team (team 0)
// includes AI allies; the hostile team (team 1) are AI fighters. The last team
// with a warrior standing takes the field.

import * as THREE from 'three';
import { Fighter } from '../combat/fighter.js';
import { ASTRA_KEYS, ASTRAS } from '../combat/astras.js';
import { clamp } from '../core/math.js';
import { PLAYER_STATE } from '../combat/state.js';
import { Elements } from '../world/elements.js';
import { SnakeSwarm } from '../combat/snakes.js';
import { Illusions } from '../combat/clones.js';
import { BlackHoles } from '../fx/blackhole.js';
import { Pashupata } from '../fx/pashupata.js';
import { Powers } from '../combat/powers.js';

export const ARENA_STATE = {
  TITLE: 'title', FIGHT: 'fight', PAUSE: 'pause', VICTORY: 'victory', DEFEAT: 'defeat',
};

export const MODES = {
  '1v1': {
    label: 'SOLO DUEL', sub: 'One champion against one. No allies.',
    tally: 'ONE AGAINST ONE', allies: [], enemies: ['elite'],
  },
  '2v2': {
    label: 'TWIN BATTLE', sub: 'A partner at your shoulder. Two foes ahead.',
    tally: 'TWO AGAINST TWO', allies: ['veteran'], enemies: ['veteran', 'veteran'],
  },
  '5v5': {
    label: 'GRAND MELEE', sub: 'Five banners. One field. Last team standing.',
    tally: 'FIVE AGAINST FIVE',
    allies: ['veteran', 'veteran', 'recruit', 'recruit'],
    enemies: ['veteran', 'veteran', 'recruit', 'recruit', 'recruit'],
  },
};

const PLAYER_START = new THREE.Vector3(0, 1.7, 14.5);
const _tHint = new THREE.Vector3();
const _aimOrigin = new THREE.Vector3();
const _aimTarget = new THREE.Vector3();
const _aimTo = new THREE.Vector3();
const _aimClosest = new THREE.Vector3();

export class Arena {
  constructor({ scene, player, fx, audio, hud, screens, env, camera, arrows, input, titleVfx, destruction, nature }) {
    this.scene = scene; this.player = player; this.fx = fx; this.audio = audio;
    this.nature = nature || null;
    this.hud = hud; this.screens = screens; this.env = env; this.camera = camera;
    this.arrows = arrows; this.input = input; this.titleVfx = titleVfx;
    this.destruction = destruction;

    this.state = ARENA_STATE.TITLE;
    this.mode = '1v1';
    this.fighters = [];
    this.allies = [];
    this.enemies = [];
    // Practice (explore) mode is on at start: foes follow and aim but never shoot.
    // Press T to turn the real fight on or off at any time.
    this.peaceful = true;
    this.stats = { kills: 0, astras: 0, hits: 0, parries: 0 };
    this.time = 0;
    this.titleT = 0;
    this.introT = 0;
    this._endT = 0;
    this._shownEnd = false;
    this._onTarget = false;
    this._playerFallen = false;
    this.canvasLock = null;

    // The player exposed as a combatant so fighters and arrows can target it.
    const pl = this.player;
    this.playerAs = {
      isPlayer: true,
      team: 0,
      get pos() { return pl.pos; },
      get vel() { return pl.vel; },
      get hp() { return pl.hp; },
      get maxHp() { return pl.maxHp; },
      get dead() { return pl.dead; },
    };

    // ---- stick powers: elements, snakes, clones, black holes, line cut
    this.elements = new Elements(scene, {
      env, fx, audio, destruction, nature,
      onBurn: (e, dmg, kind) => this._burnEnemy(e, dmg, kind),
    });
    this.snakes = new SnakeSwarm(scene, {
      fx, audio, env,
      onHit: (e, dmg, kind) => this._hurtFighter(e, dmg, kind),
    });
    this.illusions = new Illusions(scene, {
      fx, audio,
      onHit: (e, dmg, kind) => this._hurtFighter(e, dmg, kind),
    });
    this.blackHoles = new BlackHoles(scene, { fx, audio, env, destruction });
    this.pashupataFx = new Pashupata(scene, { fx, audio });
    this.powers = new Powers({
      scene, camera, player, fx, audio, hud, env, destruction, arrows, nature,
      elements: this.elements, snakes: this.snakes, clones: this.illusions,
      blackHoles: this.blackHoles, pashupata: this.pashupataFx,
      getEnemies: () => this.enemies,
      getAim: () => this._aimPoint(),
      isSnapped: () => !!this._aimSnapped,
      aoe: (center, radius, dmg, opts) => this._aoeDamage(center, radius, dmg, opts),
      hurt: (f, dmg, kind) => this._hurtFighter(f, dmg, kind),
      melee: () => this._stickStrike(),
      onCast: (astra) => {
        this.stats.astras++;
        const i = ASTRAS.indexOf(astra);
        if (i >= 0) this.hud.fireSlot(i);
      },
      // Online: send the cast (and its aim point) to the opponent right after
      // onCast, before the astra resolves its damage.
      onCastSync: (astra, mode, combo, q, pts) => this.online?.castAstra?.(astra, mode, combo, q, pts),
      onBigBlast: () => {
        this.env?.scareBirds?.();
        this.elephants?.startle?.(1);
        this.audio?.duck?.(0.28, 1.6);
      },
    });
    // settings (volume / sensitivity / quality) shared with the menu screens
    screens.settings = {
      get: () => ({ volume: this.audio.volume ?? 0.8, sens: this.player.sens ?? 1, quality: this.fx.renderer?.quality ?? 'medium' }),
      apply: (key, value) => {
        if (key === 'volume') { this.audio.setVolume(value); }
        else if (key === 'sens') { this.player.setSensitivity(value); }
        else if (key === 'quality') { this.fx.renderer?.applyQualityPreset?.(value); }
      },
    };
    this._wiring();
    this._titleCamera(0);
    if (this.player.view) this.player.view.visible = false;
  }

  get combatants() { return [this.playerAs, ...this.fighters, ...(this.illusions?.clones ?? [])]; }

  _wiring() {
    // tap / click an astra slot in the hotbar to select it (touch devices)
    this.hud.onSelectAstra = (i) => { if (this.state !== ARENA_STATE.TITLE) this.powers?.select(i); };
    this.screens.onStart = (mode) => this.start(mode || this.mode);
    this.screens.onRestart = () => this.restart();
    this.screens.onResume = () => this.resume();
    this.screens.onMenu = () => this.toTitle();
    this.screens.onModeChange = (mode) => {
      if (MODES[mode]) this.mode = mode;
    };
    this.screens.onSetting = (key, value) => this.screens.settings?.apply?.(key, value);
  }

  // ------------------------------------------------------------ lifecycle
  _clearFighters() {
    for (const f of this.fighters) f.dispose();
    this.fighters = []; this.allies = []; this.enemies = [];
  }

  _spawnTeams(mode) {
    const cfg = MODES[mode];
    this._clearFighters();
    // Bigger fights get calmer fire cadences so a five-a-side melee stays
    // readable instead of turning into a wall of incoming arrows.
    this.fireScale = mode === '5v5' ? 1.35 : mode === '2v2' ? 1.12 : 1.0;

    const make = (team, tier, pos, index) => {
      const yaw = Math.atan2(PLAYER_START.x - pos.x, PLAYER_START.z - pos.z);
      const f = new Fighter(this.scene, { team, tier, pos, yaw, index });
      f.noDeath = this.peaceful;
      this.fighters.push(f);
      return f;
    };

    const n = cfg.enemies.length;
    cfg.enemies.forEach((tier, i) => {
      const spread = n === 1 ? 0 : i - (n - 1) / 2;
      const x = spread * (n > 2 ? 4.8 : 5.5);
      const z = -8.5 - (i % 2) * 2.6 - Math.abs(spread) * 0.4;
      this.enemies.push(make(1, tier, new THREE.Vector3(x, 0, z), i));
    });

    cfg.allies.forEach((tier, i) => {
      const side = i % 2 === 0 ? -1 : 1;
      const rank = Math.floor(i / 2);
      const x = side * (3.6 + rank * 2.8);
      const z = 16.2 - rank * 5.2;
      this.allies.push(make(0, tier, new THREE.Vector3(x, 0, z), i));
    });
  }

  _resetPlayer() {
    const p = this.player;
    p.hp = p.maxHp; p.karma = 0; p.comboTimer = 0;
    p.hitAge = 99; p.noRegen = false;
    p.dead = false; p.state = PLAYER_STATE.IDLE; p.stateT = 0;
    p.drawT = 0; p.drawHeld = false; p.drawTime = 0; p.focused = false; p.focusMeter = 0;
    p.pendingRelease = null; p.releaseKick = 0;
    p.dodgeT = 0; p.dodgeCooldown = 0; p.invulnerable = 0;
    p.parryTimer = 0; p.parryAge = 99; p.parryCooldown = 0; p.parryKick = 0;
    p.weapon = 'gada'; p.stickSwing = 0; p.stickHitDone = true; p.stickPulse = 0; p.pendingStickHit = false;
    p.charge = 0; p.castKick = 0; p.aimT = 0; p.speed = 5.2;
    p.feetY = 0; p.vy = 0; p.jumping = false; p.landDip = 0; p.running = false;
    this._playerFallen = false;
    p.vel.set(0, 0, 0);
    p.pos.copy(PLAYER_START);
    p.yaw = 0; p.pitch = 0.02;
    p.camShake = 0; p.fovPunch = 0; p.fov = 72;
    p.camera.rotation.set(p.pitch, p.yaw, 0);
    p.camera.fov = 72; p.camera.updateProjectionMatrix();
  }

  start(mode) {
    if (this.online && !this.online.starting) { this.online.leave(); this.online = null; }
    mode = MODES[mode] ? mode : this.mode;
    this.mode = mode;
    this.screens.mode = mode;
    this.arrows.clear();
    this.arrows.boss = null; // team battles do not use the duel boss
    this._spawnTeams(mode);
    this._resetPlayer();
    this.powers.reset();
    if (this.destruction) this.destruction.reset();
    else this.env?.clearReactions?.();
    this.stats = { kills: 0, astras: 0, hits: 0, parries: 0 };
    this.time = 0; this.introT = 1.3; this._endT = 0; this._shownEnd = false;
    this._onTarget = false;
    this.state = ARENA_STATE.FIGHT;
    this.input?.clearEdges?.();
    this.input?.setTouchVisible?.(true);

    this.screens.hide();
    this.hud.showHUD(true);
    this.hud.showRoster(true);
    this.hud.setOnTarget(false);
    this.titleVfx?.setVisible(false);
    if (this.player.view) this.player.view.visible = true;

    this.audio.init();
    this.audio.resume();
    this.audio.sfx('conch');
    const cfg = MODES[mode];
    this.hud.toast(cfg.tally, this.input?.touchMode
      ? 'Drag to look · stick to move · STRIKE tap / hold · tap an astra slot to arm it'
      : `${cfg.label} · last team standing wins · T: practice / fight`, 2400);
    if (this.peaceful && !this.online) this.hud.toast('PRACTICE MODE', 'Foes follow and aim, but they do not shoot. Press T to turn the fight on.', 2500);
    this._updateRoster(true);
    // An online match starts from a network callback, where browsers refuse
    // pointer lock; the canvas click grabs it instead.
    if (!this.online?.starting) this.canvasLock?.();
  }

  restart() {
    // Online: ask the opponent for a rematch on the same connection first.
    if (this.online && !this.online.closed && this.online.requestRematch?.()) return;
    if (this.online) { this.toTitle(); this.screens.onOnline?.(); return; }
    this.start(this.mode);
  }

  /** Online duel: local astras cast, remote casts replayed, damage routed. */
  onlineEnded(message) {
    this.online = null;
    if (this.screens.state === 'online') { this.screens.onOnline?.(message); return; }
    if (this.state !== ARENA_STATE.FIGHT && this.state !== ARENA_STATE.PAUSE) return;
    this.toTitle();
    this.screens.onOnline?.(message);
  }

  toTitle() {
    this.online?.leave(); this.online = null;
    this.audio.stopEffects(); this.audio.stopMusic(); this.audio.suspend();
    this.input?.reset?.();
    this.state = ARENA_STATE.TITLE;
    this._clearFighters();
    this.arrows.clear();
    this.powers?.reset();
    this.input?.clearEdges?.();
    this.input?.setTouchVisible?.(false);
    this.hud.showHUD(false);
    this.hud.showRoster(false);
    this.hud.setOnTarget(false);
    if (this.player.view) this.player.view.visible = false;
    this.player.dead = false;
    this.titleT = 0;
    this.titleVfx?.setVisible(true);
    this.screens.renderTitle();
    this.screens.setMode(this.mode);
    document.exitPointerLock?.();
  }

  pause(remote = false) {
    if (this.state !== ARENA_STATE.FIGHT) return;
    this.state = ARENA_STATE.PAUSE;
    if (!remote) this.online?.pause(true);
    this.input?.reset?.(); this.input?.setTouchVisible?.(false);
    this.audio.stopEffects(); this.audio.suspend();
    this.input?.clearEdges?.();
    this.screens.renderPause();
    document.exitPointerLock?.();
  }

  resume(remote = false) {
    if (this.state !== ARENA_STATE.PAUSE || this.online?.closed) return;
    if (!remote && this.online?.remotePaused) {
      this.hud.toast('WAITING', 'Your opponent is still paused. The field resumes when both are ready.', 1600);
      return;
    }
    if (!remote) this.online?.pause(false);
    this.input?.reset?.(); this.input?.setTouchVisible?.(true); this.audio.resume();
    this.state = ARENA_STATE.FIGHT;
    this.input?.clearEdges?.();
    this.screens.hide();
    if (!remote) this.canvasLock?.();
  }

  _finish(victory) {
    if (this.state !== ARENA_STATE.FIGHT) return;
    this.state = victory ? ARENA_STATE.VICTORY : ARENA_STATE.DEFEAT;
    // clear active powers, black-hole sky, blur and chains so the end camera is clean
    this.powers?.reset();
    this.input?.clearEdges?.();
    this.input?.setTouchVisible?.(false);
    this._endT = 0; this._shownEnd = false;
    this.hud.showHUD(false);
    this.hud.setOnTarget(false);
    if (this.player.view) this.player.view.visible = false;
    this.audio.sfx(victory ? 'victory' : 'defeat');
    if (victory) {
      this.audio.sfx('gong');
      this.fx?.slowMoPulse(1.2, 0.35);
    }
    document.exitPointerLock?.();
  }

  _showEndScreen() {
    const cfg = MODES[this.mode];
    const felled = this.enemies.filter((f) => f.dead).length;
    const standing = this.allies.filter((f) => !f.dead).length + (this.player.dead ? 0 : 1);
    const total = cfg.allies.length + 1;
    const stats = `FOES FELLED ${felled}/${this.enemies.length} · ASTRAS LOOSED ${this.stats.astras} · WARRIORS STANDING ${standing}/${total}`;
    if (this.state === ARENA_STATE.VICTORY) this.screens.renderVictory(stats, this.mode);
    else this.screens.renderDefeat(stats, this.mode);
  }

  // ------------------------------------------------------------ cameras
  _titleCamera(dt) {
    this.titleT += dt;
    const t = this.titleT;
    this.camera.position.set(
      Math.sin(t * 0.16) * 2.0,
      4.5 + Math.sin(t * 0.23) * 0.45,
      17.2 + Math.cos(t * 0.16) * 1.1,
    );
    this.camera.lookAt(2.6, 5.7 + Math.sin(t * 0.19) * 0.25, -13);
    this.camera.fov = 60;
    this.camera.updateProjectionMatrix();
  }

  _endCamera(dt) {
    this._endT += dt;
    const a = 0.6 + this._endT * 0.22;
    this.camera.position.set(Math.sin(a) * 15, 4.4 + Math.sin(this._endT * 0.3) * 0.4, Math.cos(a) * 15 + 2);
    this.camera.lookAt(0, 1.5, -2);
    this.camera.fov = 58;
    this.camera.updateProjectionMatrix();
  }

  // ------------------------------------------------------------ per frame
  update(dt, rawDt, input) {
    this.time += dt;

    if (this.state === ARENA_STATE.TITLE) {
      this._titleCamera(dt);
      if (input && this.screens.state === 'title') {
        const pick = input.wasPressed('Digit1') ? '1v1'
          : input.wasPressed('Digit2') ? '2v2'
          : input.wasPressed('Digit3') ? '5v5' : null;
        if (pick && pick !== this.mode) {
          this.mode = pick;
          this.screens.setMode(pick);
          this.audio.sfx('ui');
        }
        if (input.wasPressed('Enter')) this.start(this.mode);
      }
      return;
    }

    if (this.state === ARENA_STATE.PAUSE) {
      if (input?.wasPressed('Escape')) this.resume();
      return;
    }

    if (this.state === ARENA_STATE.VICTORY || this.state === ARENA_STATE.DEFEAT) {
      this._endCamera(rawDt);
      this.arrows.update(rawDt);
      // let the fallen finish their death animation under the end camera
      const ctx = { combatants: this.combatants, spawnArrow: () => {}, fx: this.fx, peaceful: true, fireScale: 1 };
      for (const f of this.fighters) f.update(rawDt, ctx);
      if (!this._shownEnd && this._endT > 1.7) { this._shownEnd = true; this._showEndScreen(); }
      return;
    }

    // ---- FIGHT
    if (input?.wasPressed('Escape')) { this.pause(); return; }
    if (!this.online && input?.wasPressed('KeyT')) this.setPeaceful(!this.peaceful);

    if (this.introT > 0) {
      this.introT -= dt;
      this.arrows.update(dt);
      this.hud.updatePlayer(this.player);
      return;
    }

    if (this.online?.started) this.online.step(dt, input);
    else this._fight(dt, input);
  }

  _fight(dt, input) {
    const { player, hud, audio, fx, arrows } = this;

    // --- player
    player.look(input.mouse.dx, input.mouse.dy);
    player.update(dt, input);
    if (player.pendingStickHit) {
      player.pendingStickHit = false;
      this._stickStrike();
    }

    // --- stick powers: selection, click / combo / hold gestures, elements
    this.elements.update(dt, this.time, this.enemies);
    this.blackHoles.update(dt, this.time);
    this.powers.update(dt, input, this.time);
    this.powers.tickVenom(dt);

    // --- fighters (illusions confuse them: slower shots) — reuse one ctx object
    const ctx = this._fightCtx || (this._fightCtx = {
      combatants: this.combatants,
      spawnArrow: (opts) => arrows.spawn(opts),
      fx,
      peaceful: false, fireScale: 1, aimError: 0, fireAt: (x, z) => this.elements.fireAt(x, z),
    });
    ctx.peaceful = this.peaceful;
    ctx.fireScale = (this.fireScale ?? 1) * (this.powers.confuseT > 0 ? 1.75 : 1);
    ctx.aimError = this.powers.confuseT > 0 ? 0.45 : 0;
    // fire burns the player too in a real fight (practice mode stays safe)
    if (!this.peaceful && !player.dead) {
      const fire = this.elements.fireAt(player.pos.x, player.pos.z);
      this._fireHurtT = (this._fireHurtT ?? 0) - dt;
      if (fire > 0.45 && this._fireHurtT <= 0) {
        this._fireHurtT = 0.45;
        player.takeDamage(3.5 * fire);
        audio.sfx('hurt', { gain: 0.5 });
      }
    }
    // player buff / status chips (speed, confusion, cooldowns) — 10 Hz
    this._buffT = (this._buffT || 0) - dt;
    if (this._buffT <= 0) {
      this._buffT = 0.1;
      const buffs = [];
      if (this.powers.speedT > 0) buffs.push({ k: 'spd', t: `HASTE ${this.powers.speedT.toFixed(1)}s`, cls: 'good' });
      if (this.powers.confuseT > 0) buffs.push({ k: 'cnf', t: `ILLUSION ${this.powers.confuseT.toFixed(1)}s`, cls: 'good' });
      if (this.powers.cooldowns) {
        const ids = Object.keys(this.powers.cooldowns);
        for (let i = 0; i < ids.length && i < 3; i++) buffs.push({ k: ids[i], t: `${ids[i].toUpperCase()} ${this.powers.cooldowns[ids[i]].toFixed(1)}s`, cls: 'bad' });
      }
      this.hud.setBuffs?.(buffs);
    }
    for (const f of this.fighters) f.update(dt, ctx);

    this._updateHoming();
    arrows.update(dt);
    this._checkDeaths();
    this._updateTargetHint();

    // --- HUD
    hud.updatePlayer(player);
    this._updateRoster();

    // --- fallen player: the banner stands while an ally still fights
    if (this.player.dead && !this._playerFallen) {
      this._playerFallen = true;
      if (this.player.view) this.player.view.visible = false;
      if (this.allies.some((f) => !f.dead)) this.hud.toast('YOU HAVE FALLEN', 'Your allies fight on', 1700);
    }

    // --- end conditions: last team standing
    const alliesStand = !this.player.dead || this.allies.some((f) => !f.dead);
    if (!alliesStand) this._finish(false);
    else if (this.enemies.length && this.enemies.every((f) => f.dead)) this._finish(true);
  }

  _updateHoming() {
    for (const a of this.arrows.arrows) {
      if (a.dead || !a.homing || !a.astra || a.team !== 0) continue;
      let best = null, bestD = Infinity;
      for (const f of this.enemies) {
        if (f.dead) continue;
        const d = (f.pos.x - a.pos.x) ** 2 + (f.pos.z - a.pos.z) ** 2;
        if (d < bestD) { bestD = d; best = f; }
      }
      if (best) a.homeTarget.set(best.pos.x, 1.35, best.pos.z);
    }
  }

  _checkDeaths() {
    for (const f of this.fighters) {
      if (!f.dead || f._notified) continue;
      f._notified = true;
      const p = new THREE.Vector3(f.pos.x, 1.3, f.pos.z);
      this.fx.sparkBurst(p, { count: 26, color: 0xffd27a, speed: 6, size: 0.5, life: 0.7, gravity: 6 });
      this.fx.pulseRing(new THREE.Vector3(p.x, 0.08, p.z), 2.6, f.team === 1 ? 0xffb060 : 0xffe8b0, 0.5, 0.08);
      if (f.team === 1) { this.stats.kills++; this.hud.toast('FOE FELLED', `${f.name} is down`, 950); }
      else this.hud.toast('ALLY FALLS', `${f.name} is down`, 950);
      this.audio.sfx('hitArmor');
    }
  }

  _updateTargetHint() {
    let onTarget = false;
    const fwd = this.player.forward();
    const cam = this.camera.position;
    for (const f of this.enemies) {
      if (f.dead) continue;
      const to = _tHint.set(f.pos.x, 1.3, f.pos.z).sub(cam);
      const dist = to.length();
      if (dist < 50 && to.normalize().dot(fwd) > 0.985) { onTarget = true; break; }
    }
    if (onTarget !== this._onTarget) {
      this._onTarget = onTarget;
      this.hud.setOnTarget(onTarget);
    }
  }

  _updateRoster(force = false) {
    // Throttle roster rebuilds: 60 Hz DOM updates were a major mobile cost.
    const now = performance.now();
    if (!force && now - (this._rosterAt || 0) < 90) return;
    this._rosterAt = now;
    const pf = this.playerAs;
    const data = {
      mode: `${this.mode} · ${MODES[this.mode].label}`,
      allies: [
        { name: 'You', hp: pf.hp, maxHp: pf.maxHp, dead: pf.dead, isPlayer: true },
        ...this.allies.map((f) => ({ name: f.name, hp: f.hp, maxHp: f.maxHp, dead: f.dead })),
      ],
      enemies: this.enemies.map((f) => ({
        name: f.name, hp: f.hp, maxHp: f.maxHp, dead: f.dead, st: this._statusLine(f),
      })),
    };
    this.hud.updateRoster(data);
  }

  /** Compact status readout for the roster chip (burning / wet / bound / stunned / poisoned). */
  _statusLine(f) {
    const out = [];
    if ((f.stunT || 0) > 0) out.push('STILL');
    if ((f.rootT || 0) > 0) out.push('BOUND');
    if ((f.venomT || 0) > 0) out.push('VENOM');
    if ((f.burnT || 0) > 0 && (f.wetT || 0) <= 0) out.push('BURNING');
    if ((f.wetT || 0) > 0) out.push('SOAKED');
    return out.join(' · ');
  }

  // ------------------------------------------------------------ astra casting
  _nearestEnemy(point) {
    let best = null, bestD = Infinity;
    for (const f of this.enemies) {
      if (f.dead) continue;
      const d = (f.pos.x - point.x) ** 2 + (f.pos.z - point.z) ** 2;
      if (d < bestD) { bestD = d; best = f; }
    }
    return best;
  }

  _aimPoint() {
    const origin = _aimOrigin.copy(this.camera.position);
    const fwd = this.player.forward();
    let best = null, bestMiss = 1.7;
    for (const f of this.enemies) {
      if (f.dead) continue;
      _aimTarget.set(f.pos.x, 1.3, f.pos.z);
      _aimTo.copy(_aimTarget).sub(origin);
      const t = _aimTo.dot(fwd);
      if (t < 1) continue;
      _aimClosest.copy(origin).addScaledVector(fwd, t);
      const miss = _aimClosest.distanceTo(_aimTarget);
      if (miss < bestMiss && !this._sightBlocked(origin, _aimTarget)) { bestMiss = miss; best = f; }
    }
    if (best) {
      this._aimSnapped = true;
      return new THREE.Vector3(best.pos.x, 1.3, best.pos.z);
    }
    this._aimSnapped = false;
    const point = origin.clone().addScaledVector(fwd, 20);
    point.y = Math.max(point.y, 0.25);
    return point;
  }

  /**
   * Area damage with an elemental knock profile.
   * knock: 'blast' | 'fire' | 'water' | 'wind' | 'lightning' | 'void' | 'light'
   * dir: optional unit XZ direction (wind shoves along the gust, not radially)
   */
  /** True when a standing building blocks the line between two points. */
  _sightBlocked(a, b) {
    const buildings = this.destruction?.buildings;
    if (!buildings) return false;
    const dx = b.x - a.x, dz = b.z - a.z;
    const l2 = dx * dx + dz * dz || 1;
    for (const bl of buildings) {
      if (bl.destroyed) continue;
      const t = clamp(((bl.x - a.x) * dx + (bl.z - a.z) * dz) / l2, 0, 1);
      if (t < 0.08 || t > 0.92) continue;
      const px = a.x + dx * t, pz = a.z + dz * t;
      if (Math.hypot(px - bl.x, pz - bl.z) < bl.radius * 0.8) return true;
    }
    return false;
  }

  _aoeDamage(center, radius, dmg, { byPlayer = true, field = 0, knock = 'blast', dir = null, knockMul = 1, wet = 0, stagger = 0 } = {}) {
    const KNOCK = { blast: 1, fire: 0.8, water: 0.6, wind: 1.7, lightning: 0.5, void: 1.15, light: 0.9 };
    const km = (KNOCK[knock] ?? 1) * knockMul;
    let hits = 0;
    for (const f of this.enemies) {
      if (f.dead) continue;
      // vertical range: an effect far above or below the fighter does not reach it
      const dy = Math.abs((f.pos.y ?? 0) - (center.y ?? 0));
      if (dy > radius * 0.9 + 2.2) continue;
      const d = Math.hypot(f.pos.x - center.x, f.pos.z - center.z);
      if (d > radius) continue;
      // wet foes take more from lightning and cannot burn
      let dmgK = 1 - 0.35 * clamp(d / radius, 0, 1);
      if (knock === 'lightning' && (f.wetT || 0) > 0) dmgK *= 1.3;
      f.takeDamage(dmg * dmgK);
      // statuses from the element
      if (wet > 0) f.wetT = Math.max(f.wetT || 0, wet);
      if (knock === 'fire' && (f.wetT || 0) <= 0) {
        f.burnT = Math.max(f.burnT || 0, 3.2);
        f.burnDps = Math.max(f.burnDps || 0, 4.5);
        f._applyMarks?.();
      }
      // element-specific shove
      if (f.knock) {
        const dx = f.pos.x - center.x, dz = f.pos.z - center.z;
        const dl = Math.hypot(dx, dz) || 1;
        const push = ((1 - clamp(d / radius, 0, 1)) * 15 + 4) * km;
        const ux = dir ? dir.x : dx / dl, uz = dir ? dir.z : dz / dl;
        f.knock.x += ux * push; f.knock.z += uz * push;
      }
      if (field > 0) f.fireTimer = Math.max(f.fireTimer, field);
      if (stagger > 0) {
        f.stunT = Math.max(f.stunT || 0, stagger);
        f.aiming = false; f.aimT = 0;
      }
      if (byPlayer) {
        this.player.addKarma(2);
        this.fx.impact('flesh', new THREE.Vector3(f.pos.x, 1.3, f.pos.z), null, { scale: 0.8 });
      }
      hits++;
    }
    if (hits > 0 && byPlayer) {
      this.stats.hits += hits;
      this.fx.flash(0xffd27a, 0.12);
    }
    return hits;
  }

  /** Practice mode on = foes follow and aim but never shoot and never fall. */
  setPeaceful(v) {
    this.peaceful = !!v;
    for (const f of this.fighters) {
      f.noDeath = this.peaceful;
      if (!this.peaceful) { f.hp = f.maxHp; f.dead = false; f._drawBar?.(); }
    }
    if (this.peaceful) { this.arrows.clear(); for (const f of this.fighters) { f.aiming = false; } }
    this.audio?.sfx?.('ui');
    if (this.peaceful) this.hud?.toast?.('PRACTICE MODE', 'Foes follow and aim, but they do not shoot. Press T to turn the fight on.', 2100);
    else { this.hud?.toast?.('FIGHT ON', 'Foes now shoot for real. Press T for practice mode again.', 1900); this.audio?.sfx?.('conch'); }
    this._updateRoster?.();
  }

  /** Stick cast entry point (also used by tests): cast one astra at once. */
  castAstra(code) {
    const i = ASTRA_KEYS.indexOf(code);
    if (i < 0 || !this.powers) return;
    this.powers.selected = i;
    if (ASTRAS[i].id === 'pashupata') { this.powers.scriptedSlash(); return; }
    this.powers._cast(ASTRAS[i], 'click', 1, 0);
  }

  _hurtFighter(f, dmg, kind) {
    if (!f || f.dead) return;
    f.takeDamage(dmg);
    // a heavy blow wakes a stunned foe early (unless it is a drowning stun)
    if (dmg >= 26 && (f.stunT || 0) > 0.4 && kind !== 'water') f.stunT = Math.min(f.stunT, 0.2);
    if (kind === 'snake') {
      f.venomT = Math.max(f.venomT || 0, 3.5);
      f.venomDps = Math.max(f.venomDps || 0, 4.5);
      f._applyMarks?.();
    }
    if (kind === 'pashupata' && f.knock) {
      const dx = f.pos.x - this.player.pos.x, dz = f.pos.z - this.player.pos.z;
      const dl = Math.hypot(dx, dz) || 1;
      f.knock.x += (dx / dl) * 9; f.knock.z += (dz / dl) * 9;
    }
    if (kind === 'clone') {
      f.hitFlash = Math.max(f.hitFlash || 0, 0.6);
      this.fx.impact('flesh', new THREE.Vector3(f.pos.x, 1.2, f.pos.z), null, { scale: 0.5 });
    }
    this.stats.hits++;
    this.player.addKarma(1);
  }

  _burnEnemy(f, dmg, kind) {
    if (!f || f.dead) return;
    f.takeDamage(dmg);
    f.burnT = Math.max(f.burnT || 0, 4.2);
  }

  /** Heavy gada (stick) swing: smashes nearby foes, buildings and the ground. */
  _stickStrike() {
    const { player, fx, audio } = this;
    const fwd = player.forward();
    const hit = this.camera.position.clone().addScaledVector(fwd, 2.2);
    hit.y = Math.max(0.8, Math.min(hit.y, 2.2));
    let hits = 0;
    for (const f of this.enemies) {
      if (f.dead) continue;
      const dx = f.pos.x - player.pos.x, dz = f.pos.z - player.pos.z;
      const d = Math.hypot(dx, dz);
      if (d > 3.6) continue;
      if (d > 0.4) {
        const dot = (dx / d) * fwd.x + (dz / d) * fwd.z;
        if (dot < 0.25) continue;
      }
      f.takeDamage(58);
      f.hitFlash = 1;
      const p = new THREE.Vector3(f.pos.x, 1.35, f.pos.z);
      fx.impact('armor', p, null, { scale: 1.5 });
      fx.sparkBurst(p, { count: 24, color: 0xffd27a, speed: 10, size: 0.55, life: 0.6, gravity: 10 });
      player.addKarma(3);
      this.stats.hits++;
      hits++;
    }
    // the gada is an astra vessel: a swing breaks buildings it connects with,
    // but empty ground only gets a shock ring and dust — no crater every click.
    const gada = { id: 'vayu', color: 0xffc45a, color2: 0xfff0c8, radius: 3.0 };
    const b = this.destruction?.hitTest(hit);
    if (b) {
      this.destruction.damage(b, 70, hit, gada, hit);
      this.destruction.blast(hit, 1.8, gada, { scale: 0.55 });
    } else if (!hits) {
      fx.impact('ground', new THREE.Vector3(hit.x, 0.06, hit.z), null, { scale: 0.6 });
    }
    fx.pulseRing(new THREE.Vector3(hit.x, 0.08, hit.z), 3.2, 0xffd27a, 0.4, 0.08);
    player.camShake = Math.max(player.camShake, hits ? 0.95 : 0.55);
    player.fovPunch = -3;
    audio.attack({ type: 'impact', astra: 'vayu', position: hit, power: hits ? .8 : .4 });
    if (hits) {
      audio.sfx('gong');
      fx.hitStopPulse(0.05);
    }
  }

  /** Called when an astra arrow strikes the ground or a building. */
  onAstraGround(point, astra) {
    if (!astra) return;
    this.destruction?.blast(point, Math.max(3.5, astra.radius * 0.85), astra, { scale: 0.85 });
  }

  // ------------------------------------------------------------ arrow callbacks
  onPlayerHit(arrow) {
    const p = this.player;
    if (p.dead) return;
    if (p.parryTimer > 0) {
      if (this.online) { this.audio.sfx('parry'); this.stats.parries++; return; }
      const perfect = p.parryAge < 0.18;
      this._parryReward(perfect, arrow.pos.clone());
      this.fx.impact('armor', arrow.pos.clone());
      return;
    }
    if (p.invulnerable > 0) return;
    // hurt SFX + red flash are raised by player.takeDamage -> onEvent('playerHit')
    p.takeDamage(arrow.damage, { heavy: true });
    this.fx.impact('flesh', arrow.pos.clone(), arrow);
  }

  onFighterHit(arrow, target) {
    if (this.online?.started) return; // online damage is resolved by the caster, not by arrows
    if (!target || target.isPlayer) return;
    if (target.isClone) { this.illusions.popClone(target); return; }
    const byPlayer = arrow.team === 0 && !arrow.fromFighter;
    const heavy = !!arrow.astra;
    const dmg = arrow.damage;
    const hitPos = new THREE.Vector3(target.pos.x, 1.3, target.pos.z);

    target.takeDamage(dmg);
    if (heavy) target.hitFlash = 1;

    if (byPlayer) {
      this.stats.hits++;
      this.player.addKarma(3);
      if (heavy) {
        this.fx.astraBurst(hitPos.clone(), arrow.astra, { scale: 1.1, mandala: false });
        this.destruction?.blast(hitPos, Math.min(arrow.astra.radius, 7), arrow.astra, { scale: 0.8 });
        this.hud.toast(arrow.astra.name, arrow.astra.lore, 1800);
        this.audio.sfx('gong');
        this.fx.hitStopPulse(0.07);
        this.player.camShake = Math.max(this.player.camShake, 0.8);
        // splash: nearby foes take a share of the blast
        const r = Math.min(arrow.astra.radius * 0.5, 6);
        for (const f of this.enemies) {
          if (f === target || f.dead) continue;
          if (Math.hypot(f.pos.x - target.pos.x, f.pos.z - target.pos.z) <= r) f.takeDamage(dmg * 0.4);
        }
        if ((arrow.astra.kind === 'field' || arrow.astra.id === 'gandharva') && !target.dead) {
          target.fireTimer = Math.max(target.fireTimer, arrow.astra.duration);
        }
      } else {
        this.player.camShake = Math.max(this.player.camShake, 0.2);
      }
    }
  }

  _parryReward(perfect, point) {
    this.stats.parries++;
    this.player.addKarma(perfect ? 5 : 2);
    this.audio.sfx('parry');
    this.fx.hitStopPulse(perfect ? 0.09 : 0.045);
    this.fx.grade(0xffe2a0, perfect ? 0.22 : 0.12);
    this.hud.toast(perfect ? 'PERFECT PARRY' : 'PARRY', perfect ? '+5 karma' : '+2 karma', 950);
    const c = this.camera.position.clone().addScaledVector(this.player.forward(), 1.4);
    c.y -= 0.1;
    this.fx.pulseRing(new THREE.Vector3(c.x, c.y - 0.8, c.z), 3.2, 0xffe2a0, 0.4, 0.08);
    this.fx.sparkBurst(c, { count: perfect ? 46 : 24, color: 0xffe2a0, speed: perfect ? 12 : 8, size: 0.55, life: 0.5, gravity: 4 });
    this.fx.flash(0xffd27a, perfect ? 0.28 : 0.14);
    this.player.camShake = Math.max(this.player.camShake, perfect ? 0.8 : 0.45);
    if (perfect) {
      this.fx.slowMoPulse(0.16, 0.45);
      // a perfect parry burns a foe back
      let best = null, bestD = Infinity;
      for (const f of this.enemies) {
        if (f.dead) continue;
        const d = Math.hypot(f.pos.x - this.player.pos.x, f.pos.z - this.player.pos.z);
        if (d < bestD) { bestD = d; best = f; }
      }
      if (best && bestD < 22) {
        best.takeDamage(16);
        this.fx.impact('armor', new THREE.Vector3(best.pos.x, 1.4, best.pos.z), null, { scale: 1.2 });
      }
    }
    return point;
  }
}
