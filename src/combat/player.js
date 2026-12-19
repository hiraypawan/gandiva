// First-person warrior with the gada (heavy stick) — the only weapon.
// There is no bow: every astra is cast through the stick.
// RMB = focus, Shift = run, Space = jump, F = parry, C = dodge,
// LMB = the arena's gesture system (click / combo / hold) which drives the
// stick swing and charge pose. Each astra asks for its own swing gesture.

import * as THREE from 'three';
import { terrainHeight } from '../world/env.js';
import { PLAYER_STATE } from './state.js';
import { clamp, damp, smoothstep } from '../core/math.js';
import { MeshMerger } from '../core/merge.js';
import { CharacterInstance } from '../world/character.js';

const BASE_FOV = 72;

export class Player {
  constructor(scene, camera, options = {}) {
    this.scene = scene;
    this.camera = camera;
    this.options = options;
    this.hud = options.hud;
    this.fx = options.fx;
    this.audio = options.audio;
    this.onEvent = options.onEvent || (() => {});

    // Stats
    this.hp = 100; this.maxHp = 100;
    this.karma = 0; this.maxKarma = 100;
    this.comboTimer = 0;
    this.dead = false;
    // Out-of-combat regeneration: after regenDelay seconds without taking damage
    // the warrior recovers regenRate life per second, up to maxHp.
    this.hitAge = 99;
    this.regenDelay = 4.0;
    this.regenRate = 4.5;
    this.noRegen = false; // online guest: the host owns its health

    // State
    this.state = PLAYER_STATE.IDLE;
    this.stateT = 0;
    this.focused = false;
    this.focusMeter = 0;
    this.charge = 0;        // 0..1 hold-charge pose, set by the powers system
    this.castKick = 0;      // short recoil after a cast
    this.aimT = 0;          // 0..1 aim guide visibility

    // Look sensitivity (multiplier, saved between sessions)
    let savedSens = 1;
    try { savedSens = parseFloat(window.localStorage?.getItem('astra_sens')); } catch { /* ignore */ }
    this.sens = options.sensitivity ?? (Number.isFinite(savedSens) ? savedSens : 1);

    // Camera — this.pos is the warrior's logical eye point (the camera may sit behind
    // it in third person, so it must be its own vector, not camera.position)
    this.pos = new THREE.Vector3(0, 1.7, 14);
    this.yaw = 0;            // facing -Z (toward the enemy)
    this.pitch = 0;
    this.camShake = 0;
    this.fovPunch = 0;
    this.fov = BASE_FOV;
    this.bobPhase = 0;
    this.bobAmt = 0;
    this.dodgeRoll = 0;
    this.swayX = 0;
    this.swayY = 0;
    this._prevYaw = 0;
    this._prevPitch = 0;
    this._stepIdx = 0;

    // Movement
    this.vel = new THREE.Vector3();
    this.speed = 5.2;
    this.focusSpeed = 2.6;
    this.runMul = 1.78;       // Shift sprint multiplier
    this.running = false;
    this.radius = 43;
    // Jump (Space): feet height above the ground, vertical speed
    this.feetY = 0;
    this.vy = 0;
    this.jumping = false;
    this.landDip = 0;

    // ---- third-person avatar: the same Vampire Noble the foes use.
    // Default view is third-person (over the shoulder); V toggles back to first-person.
    this.thirdPerson = true;
    try { this.thirdPerson = (window.localStorage?.getItem('astra_view') ?? 'tp') !== 'fp'; } catch { /* ignore */ }
    this.viewActive = false;   // set by the arena when a fight is on
    this._fallen = false;
    this.avatar = new CharacterInstance('hero');
    this.avatar.root.visible = false;
    scene.add(this.avatar.root);
    this._av = { jumpT: 0, jumpTs: 1, hurtT: 0, swingT: 0, swingTs: 1, wasDead: false };

    // Dodge / parry
    this.dodgeT = 0;
    this.dodgeCooldown = 0;
    this.dodgeDir = new THREE.Vector3();
    this.invulnerable = 0;
    this.parryTimer = 0;
    this.parryAge = 99;
    this.parryCooldown = 0;
    this.parryKick = 0;

    // Stick. `weapon` is kept for old call sites; it is always the stick now.
    this.weapon = 'gada';
    this.stickSwing = 0;
    this.stickDur = 0.46;
    this.swingKind = 'swing';
    this.stickHitDone = true;
    this.stickPulse = 0;
    this.pendingStickHit = false;

    this.camera.rotation.order = 'YXZ';
    this.camera.fov = BASE_FOV;
    this.camera.updateProjectionMatrix();
    if (!this.camera.parent) scene.add(this.camera);

    this._buildViewRig();
    this._applyCamera();
  }

  // ================================================================ FP rig
  /** Fold the whole gada (shaft, grip wrap, flanged head, glow + FP hand) into gb. */
  _addGada(gb, skin, leather, leather2, wood, woodDark, gold, steel) {
    gb.add(wood, new THREE.CylinderGeometry(0.052, 0.075, 1.85, 16, 4), 0, 0.42, 0);
    gb.add(woodDark, new THREE.CylinderGeometry(0.076, 0.082, 0.5, 16), 0, -0.28, 0);
    for (let i = 0; i < 9; i++) {
      gb.add(i % 2 ? leather : leather2, new THREE.TorusGeometry(0.08, 0.013, 6, 18), 0, -0.38 + i * 0.055, 0, Math.PI / 2, 0, 0.15);
    }
    for (const y of [-0.62, 0.14, 0.86, 1.24]) {
      gb.add(gold, new THREE.TorusGeometry(0.074 - Math.max(0, y) * 0.012, 0.019, 8, 20), 0, y, 0, Math.PI / 2, 0, 0);
    }
    gb.add(gold, new THREE.SphereGeometry(0.085, 12, 10), 0, -0.66, 0);
    gb.add(steel, new THREE.ConeGeometry(0.055, 0.2, 10), 0, -0.82, 0, Math.PI, 0, 0);
    // socket + heavy flanged head
    gb.add(steel, new THREE.CylinderGeometry(0.12, 0.16, 0.24, 12), 0, 1.4, 0);
    gb.add(gold, new THREE.SphereGeometry(0.27, 18, 14), 0, 1.68, 0);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      gb.add(steel, new THREE.BoxGeometry(0.11, 0.5, 0.17), Math.cos(a) * 0.27, 1.68, Math.sin(a) * 0.27, 0, -a, 0);
      gb.add(gold, new THREE.SphereGeometry(0.05, 8, 8), Math.cos(a) * 0.37, 1.68, Math.sin(a) * 0.37);
    }
    gb.add(gold, new THREE.TorusGeometry(0.3, 0.035, 10, 26), 0, 1.42, 0, Math.PI / 2, 0, 0);
    gb.add(steel, new THREE.ConeGeometry(0.13, 0.46, 12), 0, 2.2, 0);
    gb.add(gold, new THREE.SphereGeometry(0.06, 10, 8), 0, 2.45, 0);
    // first-person right hand wrapped around the grip (hidden in third person with the rig)
    gb.add(skin, new THREE.SphereGeometry(0.11, 16, 12), 0.01, -0.05, 0.05, 0, 0, 0, 0.92, 1.15, 0.85);
    for (let i = 0; i < 4; i++) {
      const y = 0.03 - i * 0.052;
      gb.add(skin, new THREE.CapsuleGeometry(0.03, 0.11, 6, 10), -0.065, y, 0.005, 0, 0.2, Math.PI / 2 - 0.25);
      gb.add(skin, new THREE.CapsuleGeometry(0.028, 0.045, 6, 10), -0.125, y - 0.005, -0.025, 0.6, 0, 0.3);
    }
    gb.add(skin, new THREE.CapsuleGeometry(0.032, 0.09, 6, 10), 0.06, 0.05, 0.04, 0.4, 0, -0.5);
    gb.add(skin, new THREE.CylinderGeometry(0.07, 0.1, 0.62, 18), 0.16, -0.5, 0.3, 0.45, 0.2, 0.32);
    // glow on the head (shared material between the FP and third-person gada)
    gb.add(this.gadaGlowMat, new THREE.TorusGeometry(0.33, 0.045, 8, 28), 0, 1.68, 0, Math.PI / 2, 0, 0);
    gb.add(this.gadaGlowMat, new THREE.ConeGeometry(0.075, 0.34, 10), 0, 2.22, 0);
    gb.add(this.gadaGlowMat, new THREE.SphereGeometry(0.2, 12, 10), 0, 1.68, 0, 0, 0, 0, 1, 0.5, 1);
  }

  _buildViewRig() {
    const M = (color, opts = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0, ...opts });
    const skin = M(0x8a5a3a, { roughness: 0.58 });
    const leather = M(0x36231a, { roughness: 0.72 });
    const leather2 = M(0x4a2c1a, { roughness: 0.65 });
    const wood = M(0x7c3d18, { roughness: 0.42, metalness: 0.12 });
    const woodDark = M(0x3d1f0f, { roughness: 0.5, metalness: 0.1 });
    const gold = M(0xe2b04a, { roughness: 0.28, metalness: 0.92 });
    const steel = M(0xb9c2cc, { roughness: 0.22, metalness: 0.95 });

    this.view = new THREE.Group();
    this.view.name = 'fp-rig';
    this.camera.add(this.view);

    // ---- Gada (heavy stick): ironwood shaft, flanged head, hand grip.
    // Local +Y runs along the stick from pommel to head; grip is at the origin.
    const gadaRoot = new THREE.Group();
    gadaRoot.name = 'gada';
    gadaRoot.scale.setScalar(0.44);
    this.gadaRoot = gadaRoot;
    this.view.add(gadaRoot);
    // waking glow on the head (colours with the selected astra, brightens on cast)
    this.gadaGlowMat = new THREE.MeshBasicMaterial({
      color: 0xffb347, transparent: true, opacity: 0.25, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const gb = new MeshMerger();
    this._addGada(gb, skin, leather, leather2, wood, woodDark, gold, steel);
    gb.build(gadaRoot, { name: 'gada', castShadow: false, receiveShadow: false });
    this._gadaRestPos = new THREE.Vector3(0.5, -0.6, -0.8);
    this._gadaRestRot = new THREE.Euler(-0.22, -0.42, 0.38);
    gadaRoot.position.copy(this._gadaRestPos);
    gadaRoot.rotation.copy(this._gadaRestRot);
    gadaRoot.visible = true;

    // ---- third-person avatar gada: same weapon held in the GLB character's right hand
    this.gadaInHand = new THREE.Group();
    this.gadaInHand.name = 'gada-hand';
    const gb2 = new MeshMerger();
    this._addGada(gb2, skin, leather, leather2, wood, woodDark, gold, steel);
    gb2.build(this.gadaInHand, { name: 'gada-in-hand', castShadow: true, receiveShadow: false });
    this.avatar.attachProp('DEF-hand.R', this.gadaInHand, {
      offset: [0.0, -0.02, 0.05], rotation: [0.42, 0.0, 0.16], scale: 0.4,
    });

    // ---- off-hand forearm: braces the parry guard and supports the hold-charge
    const offSkin = new THREE.MeshStandardMaterial({ color: 0x8a5a3a, roughness: 0.58 });
    const offGold = new THREE.MeshStandardMaterial({
      color: 0xe2b04a, roughness: 0.3, metalness: 0.9, emissive: 0xffb040, emissiveIntensity: 0.08,
    });
    this.offHand = new THREE.Group();
    this.offHand.name = 'fp-offhand';
    const offFore = new THREE.Mesh(new THREE.CapsuleGeometry(0.048, 0.36, 6, 10), offSkin);
    offFore.position.y = 0.18;
    this.offHand.add(offFore);
    const offBracer = new THREE.Mesh(new THREE.TorusGeometry(0.062, 0.018, 8, 16), offGold);
    offBracer.rotation.x = Math.PI / 2;
    offBracer.position.y = 0.31;
    this.offHand.add(offBracer);
    const offPalm = new THREE.Mesh(new THREE.SphereGeometry(0.062, 12, 10), offGold);
    offPalm.position.y = 0.38;
    this.offHand.add(offPalm);
    this.offHandPalm = offPalm;
    this.offHand.position.set(-0.42, -0.52, -0.62);
    this.offHand.rotation.set(-0.2, 0.25, 0.5);
    this.view.add(this.offHand);

    // gentle fill light for the first-person rig only
    this.viewLight = new THREE.PointLight(0xffe4bc, 0.14, 2.2, 2);
    this.viewLight.position.set(0.14, 0.22, 0.08);
    this.view.add(this.viewLight);

    // ---- Parry focus glow arc (short-lived shield flash in front of camera)
    const arcGeo = new THREE.RingGeometry(0.45, 0.56, 40, 1, Math.PI * 0.15, Math.PI * 0.7);
    const arcMat = new THREE.MeshBasicMaterial({
      color: 0xffd27a, transparent: true, opacity: 0, side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false,
    });
    this.parryArc = new THREE.Mesh(arcGeo, arcMat);
    this.parryArc.position.set(0, 0.0, -0.62);
    this.parryArc.rotation.z = Math.PI * 0.575;
    this.parryArc.renderOrder = 30;
    this.view.add(this.parryArc);
  }

  // ================================================================ camera
  _applyCamera() {
    // world shake is kept at 5% amplitude so heavy astras stay stable on screen
    const sh = this.camShake * 0.05;
    const jx = sh > 0.001 ? (Math.sin(this._t * 71.3) + Math.sin(this._t * 41.7) * 0.6) * sh * 0.012 : 0;
    const jy = sh > 0.001 ? (Math.cos(this._t * 63.1) + Math.sin(this._t * 47.3) * 0.5) * sh * 0.012 : 0;
    const roll = (sh > 0.001 ? Math.sin(this._t * 53.7) * sh * 0.014 : 0) + (this.dodgeRoll || 0);
    this.camera.rotation.set(this.pitch + jx, this.yaw + jy, roll);
    if (this.thirdPerson && this.viewActive) {
      // over-the-shoulder chase camera: this.pos stays the warrior's logical eye point,
      // the camera sits behind and to the right so the avatar is in view
      const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
      const rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
      const boom = 3.05, shoulder = 0.62, lift = 0.32;
      const cx = this.pos.x - fx * boom + rx * shoulder;
      const cz = this.pos.z - fz * boom + rz * shoulder;
      let cy = this.pos.y + lift;
      const ground = terrainHeight(cx, cz) + 0.32;
      if (cy < ground) cy = ground;
      this.camera.position.set(cx, cy, cz);
    } else {
      this.camera.position.copy(this.pos);
    }
  }

  // ---------------------------------------------------------------- view mode
  /** Arena calls this when a fight starts (true) / ends (false). */
  setViewActive(on) {
    this.viewActive = !!on;
    if (on) {
      this._fallen = false;
      // snap the avatar to the spawn point right away so the 1.3 s intro fly-in
      // already sees the warrior standing on the field (player.update is paused then)
      if (this.avatar) {
        this.avatar.root.position.set(this.pos.x, this.pos.y - 1.7, this.pos.z);
        this.avatar.root.rotation.y = this.yaw + Math.PI;
      }
    }
    this._syncViewVisibility();
  }

  /** Player fell: hide only the first-person rig, the third-person body stays on the field. */
  onFallen() {
    this._fallen = true;
    this._syncViewVisibility();
  }

  _syncViewVisibility() {
    // first-person rig hides when you fall; the third-person body stays on the field
    if (this.view) this.view.visible = this.viewActive && !this.thirdPerson && !this._fallen;
    if (this.avatar) this.avatar.root.visible = this.viewActive && this.thirdPerson;
  }

  /** V key: switch between third-person (default) and first-person. */
  toggleView() {
    this.thirdPerson = !this.thirdPerson;
    try { window.localStorage?.setItem('astra_view', this.thirdPerson ? 'tp' : 'fp'); } catch { /* ignore */ }
    this._syncViewVisibility();
    this.onEvent('viewToggle', { thirdPerson: this.thirdPerson });
    return this.thirdPerson;
  }

  setSensitivity(v) {
    const s = clamp(Number(v) || 1, 0.3, 2.5);
    this.sens = s;
    try { window.localStorage?.setItem('astra_sens', String(s)); } catch { /* ignore */ }
    return s;
  }

  look(dx, dy) {
    const sens = 0.0022 * (this.sens ?? 1) * (this.focused ? 0.55 : 1);
    this.yaw -= dx * sens;
    this.pitch -= dy * sens;
    this.pitch = clamp(this.pitch, -1.35, 1.35);
  }

  forward() {
    const cp = Math.cos(this.pitch);
    return new THREE.Vector3(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);
  }

  /** Stick tip in world space (where powers leave the weapon). */
  muzzle() {
    const f = this.forward();
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const origin = this.pos.clone().addScaledVector(f, 0.65).addScaledVector(right, 0.16);
    origin.y -= 0.05;
    return origin;
  }

  // ================================================================ actions
  addKarma(amount) {
    this.karma = Math.min(this.maxKarma, this.karma + amount);
    this.comboTimer = 3.0;
  }

  /** Flash the gada head glow when a power is cast. */
  pulseGada(power = 1) {
    this.stickPulse = Math.max(this.stickPulse, power);
  }

  /** Tint the gada's glow to the selected astra (or gold for the plain stick). */
  setGadaColor(color) {
    this.gadaGlowMat.color.set(color ?? 0xffb347);
  }

  /** Start a one-handed stick gesture (visual only; hit logic is in the arena).
   *  kind: swing | slam | sweep | thrust | raise | draw | slash */
  startSwing(dur = 0.36, kind = 'swing') {
    this.stickSwing = 0.0001;
    this.stickDur = dur;
    this.swingKind = kind || 'swing';
    this.stickHitDone = true;
    this.stickPulse = Math.max(this.stickPulse, 0.6);
    this.camShake = Math.max(this.camShake, 0.08);
    // the third-person avatar swings the gada with the baked COMBAT_ATTACK clip,
    // played so its length matches this gesture's duration
    if (this.avatar) {
      const cd = this.avatar.clipDur.COMBAT_ATTACK || 1.6;
      this._av.swingT = Math.max(0.2, dur);
      this._av.swingTs = cd / Math.max(0.22, dur);
      this.avatar.play('COMBAT_ATTACK', { loop: false, fade: 0.06, timeScale: this._av.swingTs, restart: true });
    }
  }

  takeDamage(amount, opts = {}) {
    if (this.dead) return;
    if (this.invulnerable > 0) return;
    this.hp = Math.max(0, this.hp - amount);
    this.hitAge = 0; // any damage restarts the regeneration delay
    this.camShake = Math.max(this.camShake, opts.heavy ? 1.1 : 0.9);
    this.fovPunch = -3;
    this.dodgeCooldown = Math.max(this.dodgeCooldown, 0.1);
    this.onEvent('playerHit', { amount });
    if (this.hp <= 0) {
      this.dead = true;
      this.state = PLAYER_STATE.DEAD;
      this._av.hurtT = 0;
      this.avatar?.play('DEATH', { loop: false, clamp: true, fade: 0.1, restart: true, timeScale: 1 });
    } else {
      this._av.hurtT = 0.34;
      this.avatar?.play('HURT', { loop: false, fade: 0.06, timeScale: 1.3, restart: true });
    }
  }

  // ================================================================ update
  update(dt, input) {
    this._t = (this._t || 0) + dt;
    this.stateT += dt;
    const pressed = (c) => input?.wasPressed?.(c);
    const down = (c) => input?.isDown?.(c);
    const mR = input?.mouse?.right;
    // V: third-person <-> first-person
    if (pressed('KeyV')) this.toggleView();

    // ---- timers
    this.dodgeCooldown = Math.max(0, this.dodgeCooldown - dt);
    this.parryCooldown = Math.max(0, this.parryCooldown - dt);
    if (this.parryTimer > 0) { this.parryTimer = Math.max(0, this.parryTimer - dt); this.parryAge += dt; }
    this.invulnerable = Math.max(0, this.invulnerable - dt);
    this.comboTimer = Math.max(0, this.comboTimer - dt);
    if (this.comboTimer <= 0) this.karma = Math.max(0, this.karma - dt * 14);
    this.parryKick = Math.max(0, this.parryKick - dt * 3.5);
    this.castKick = Math.max(0, this.castKick - dt * 4.5);
    this.camShake = Math.max(0, this.camShake - dt * 2.6);
    if (this.stickPulse > 0) this.stickPulse = Math.max(0, this.stickPulse - dt * 2.4);
    // ---- health regeneration: quiet for regenDelay seconds → life climbs back
    this.hitAge += dt;
    if (!this.noRegen && !this.dead && this.hp < this.maxHp && this.hitAge > this.regenDelay) {
      this.hp = Math.min(this.maxHp, this.hp + this.regenRate * dt);
    }

    // ---- focus (RMB hold): zoom + calm aim
    const wantFocus = !!mR && !this.dead;
    if (wantFocus && !this.focused) this.onEvent('focusOn');
    this.focused = wantFocus;
    this.focusMeter = damp(this.focusMeter, this.focused ? 100 : 0, 8, dt);

    // ---- weapon inertia: lag behind fast turns
    const dyaw = this.yaw - this._prevYaw;
    const dpitch = this.pitch - this._prevPitch;
    this._prevYaw = this.yaw; this._prevPitch = this.pitch;
    this.swayX = damp(this.swayX, clamp(dyaw * 34, -1.4, 1.4), 10, dt);
    this.swayY = damp(this.swayY, clamp(dpitch * 34, -1.2, 1.2), 10, dt);

    // ---- stick swing timer (visual)
    if (this.stickSwing > 0) {
      this.stickSwing += dt;
      if (this.stickSwing >= this.stickDur) this.stickSwing = 0;
    }

    // ---- parry (F)
    if (pressed('KeyF') && this.parryCooldown <= 0 && !this.dead) {
      this.parryCooldown = 0.55;
      this.parryTimer = 0.34;
      this.parryAge = 0;
      this.parryKick = 1;
      this.onEvent('parry', {});
    }

    // ---- movement input
    let ix = 0, iz = 0;
    if (!this.dead) {
      if (down('KeyW') || down('ArrowUp')) iz += 1;
      if (down('KeyS') || down('ArrowDown')) iz -= 1;
      if (down('KeyD') || down('ArrowRight')) ix += 1;
      if (down('KeyA') || down('ArrowLeft')) ix -= 1;
    }
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    const rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
    let wx = fx * iz + rx * ix;
    let wz = fz * iz + rz * ix;
    const wl = Math.hypot(wx, wz);
    if (wl > 0.001) { wx /= wl; wz /= wl; }

    // jump (Space): real arc with gravity; you can jump while moving or running
    if (pressed('Space') && !this.dead && !this.jumping) {
      this.vy = 8.4;
      this.jumping = true;
      this.onEvent('jump');
      // JUMP clip (take-off + air + landing) stretched over the real 0.7 s airtime
      const cd = this.avatar.clipDur.JUMP || 1.79;
      this._av.jumpT = 0.7; this._av.jumpTs = cd / 0.7;
      this.avatar.play('JUMP', { loop: false, fade: 0.06, timeScale: this._av.jumpTs, restart: true });
    }
    if (this.jumping) {
      this.vy -= 24 * dt;
      this.feetY += this.vy * dt;
      if (this.feetY <= 0) {
        const impact = -this.vy;
        this.feetY = 0; this.vy = 0; this.jumping = false;
        this._av.jumpT = 0;
        this.landDip = Math.min(0.26, impact * 0.024);
        this.camShake = Math.max(this.camShake, Math.min(0.32, impact * 0.034));
        this.onEvent('land', { impact });
      }
    }
    this.landDip = damp(this.landDip || 0, 0, 11, dt);

    // dodge (C)
    if (pressed('KeyC') && this.dodgeCooldown <= 0 && !this.dead) {
      this.dodgeCooldown = 0.85;
      this.dodgeT = 0.26;
      this.invulnerable = Math.max(this.invulnerable, 0.32);
      if (wl > 0.001) this.dodgeDir.set(wx, 0, wz);
      else this.dodgeDir.set(-fx, 0, -fz);
      this.onEvent('dodge');
      this.fovPunch = 5;
    }

    // Shift = run fast (forward or strafing). Focus slows you down.
    const wantRun = (down('ShiftLeft') || down('ShiftRight')) && wl > 0.001 && this.dodgeT <= 0 && !this.dead;
    this.running = wantRun && !this.focused && !this.jumping;
    const moveSpeed = (this.focused ? this.focusSpeed : this.speed) * (this.running ? this.runMul : 1);
    let targetVx = wx * moveSpeed, targetVz = wz * moveSpeed;
    if (this.dodgeT > 0) {
      this.dodgeT -= dt;
      const k = clamp(this.dodgeT / 0.26, 0, 1);
      const ds = 14 * (0.35 + k * 0.65);
      targetVx = this.dodgeDir.x * ds;
      targetVz = this.dodgeDir.z * ds;
    }
    const accel = this.dodgeT > 0 ? 22 : (this.jumping ? 5.5 : 10);
    this.vel.x = damp(this.vel.x, targetVx, accel, dt);
    this.vel.z = damp(this.vel.z, targetVz, accel, dt);

    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;

    // arena bounds
    const r = Math.hypot(this.pos.x, this.pos.z);
    if (r > this.radius) {
      this.pos.x *= this.radius / r;
      this.pos.z *= this.radius / r;
    }

    // footstep bob (stronger while running; frozen mid-air during a jump)
    const spd = Math.hypot(this.vel.x, this.vel.z);
    this.bobAmt = damp(this.bobAmt, this.jumping ? 0 : clamp(spd / this.speed, 0, 1.25), 9, dt);
    this.bobPhase += dt * (5.2 + spd * 0.95);
    const bobY = Math.sin(this.bobPhase * 2) * 0.035 * this.bobAmt;
    this.pos.y = terrainHeight(this.pos.x, this.pos.z) + 1.7 + this.feetY + bobY - this.landDip;

    // footsteps: one event per half bob cycle while on the ground and moving
    const stepIdx = Math.floor(this.bobPhase / Math.PI);
    if (stepIdx !== this._stepIdx) {
      this._stepIdx = stepIdx;
      if (!this.jumping && this.bobAmt > 0.18 && !this.dead) this.onEvent('step', { run: this.running });
    }

    // dodge camera roll: tilt into the slide, ease back to level
    let rollTarget = 0;
    if (this.dodgeT > 0) {
      const side = this.dodgeDir.x * rx + this.dodgeDir.z * rz; // +1 = dodge to the right
      rollTarget = -side * 0.12 * clamp(this.dodgeT / 0.26, 0, 1);
    }
    this.dodgeRoll = damp(this.dodgeRoll, rollTarget, 15, dt);

    // ---- camera fov
    const zoom = this.focused ? -14 : (this.running ? 3.5 : 0);
    this.fov = damp(this.fov, BASE_FOV + zoom, 8, dt);
    this.fovPunch = damp(this.fovPunch, 0, 7, dt);
    const newFov = this.fov + this.fovPunch;
    if (Math.abs(newFov - this.camera.fov) > 0.01) {
      this.camera.fov = newFov;
      this.camera.updateProjectionMatrix();
    }

    this._applyCamera();
    this._updateRig(dt, spd);
    this._updateAvatar(dt, spd);
  }

  /** Drive the third-person Vampire Noble: transform + baked clip state machine. */
  _updateAvatar(dt, spd) {
    const av = this.avatar;
    if (!av) return;
    const avd = this._av;
    if (avd.swingT > 0) avd.swingT = Math.max(0, avd.swingT - dt);
    if (avd.jumpT > 0) avd.jumpT = Math.max(0, avd.jumpT - dt);
    if (avd.hurtT > 0) avd.hurtT = Math.max(0, avd.hurtT - dt);
    if (!this.thirdPerson || !this.viewActive) return;

    // character root sits on the ground under the logical eye point (pos.y - 1.7)
    av.root.position.set(this.pos.x, this.pos.y - 1.7, this.pos.z);
    // the model faces +Z; the game's yaw 0 looks down -Z
    av.root.rotation.y = this.yaw + Math.PI;

    if (this.dead || this.hp <= 0) {
      if (avd.wasDead !== true) {
        avd.wasDead = true;
        av.play('DEATH', { loop: false, clamp: true, fade: 0.1, restart: true, timeScale: 1 });
      }
      av.update(dt);
      return;
    }
    avd.wasDead = false;

    let name = 'IDLE', ts = 1, loop = true, fade = 0.2;
    if (avd.hurtT > 0) {
      name = 'HURT'; ts = 1.3; loop = false; fade = 0.06;
    } else if (avd.swingT > 0) {
      name = 'COMBAT_ATTACK'; ts = avd.swingTs; loop = false; fade = 0.06;
    } else if (this.jumping || avd.jumpT > 0) {
      name = 'JUMP'; ts = avd.jumpTs; loop = false; fade = 0.06;
    } else if (spd > 2.75) {
      name = 'RUN'; ts = clamp(spd / 4.2, 0.85, 1.75); fade = 0.14;
    } else if (spd > 0.25) {
      name = 'WALK'; ts = clamp(spd / 1.6, 0.6, 1.7); fade = 0.16;
    }
    av.play(name, { loop, timeScale: ts, clamp: !loop, fade });
    av.update(dt);
  }

  _updateRig(dt, spd) {
    const tt = this._t || 0;
    const gadaRoot = this.gadaRoot;
    const parryK = smoothstep(0, 0.35, this.parryKick);

    // swing arc: wind up, strike, settle (same timing; weights change per gesture)
    const p = this.stickSwing > 0 ? clamp(this.stickSwing / this.stickDur, 0, 1) : 0;
    let windup = 0, strike = 0;
    if (p > 0) {
      if (p < 0.24) windup = p / 0.24;
      else if (p < 0.56) {
        const q = (p - 0.24) / 0.32;
        windup = 1 - q;
        strike = Math.pow(q, 0.72);
      } else {
        strike = Math.max(0, 1 - (p - 0.56) / 0.44);
        strike = strike * strike * (3 - 2 * strike);
      }
    }
    const kind = this.swingKind || 'swing';
    // per-gesture weights: sx/sy/sz = strike displacement, arc = rotation amount
    let sx = 1, sy = 1, sz = 1, arc = 1, sweepMul = 1;
    let raise = 0, thrust = 0, sweep = 0;
    if (kind === 'slam') { sx = 0.35; sy = 1.35; sz = 1.1; arc = 1.25; }
    else if (kind === 'sweep') { sx = 1.55; sy = 0.55; sz = 0.7; arc = 0.9; sweep = strike; sweepMul = 1.8; }
    else if (kind === 'thrust') { sx = 0.15; sy = 0.35; sz = 1.7; arc = 0.5; thrust = strike; }
    else if (kind === 'raise') { sx = 0.2; sy = 1.25; sz = 0.4; arc = 2.1; raise = strike; }
    else if (kind === 'draw') { sx = 0.1; sy = 0.6; sz = 1.1; arc = 0.7; }
    else if (kind === 'slash') { sx = 1.3; sy = 0.5; sz = 0.9; arc = 1.35; sweep = strike; sweepMul = 1.5; }

    // hold-charge: the stick rises overhead and trembles
    const ch = this.charge;
    const tremble = ch * 0.012 * Math.sin(tt * 26);
    const dodgeK = this.dodgeT > 0 ? clamp(this.dodgeT / 0.26, 0, 1) : 0;
    const focusK = this.focused ? 1 : 0;

    // weapon inertia sway from fast turns (tucks slightly toward the turn)
    const swx = clamp(-(this.swayX || 0) * 0.028, -0.07, 0.07);
    const swy = clamp((this.swayY || 0) * 0.022, -0.05, 0.05);

    const gx = this._gadaRestPos.x + windup * 0.07 - strike * 0.46 * sx + ch * 0.05
      - dodgeK * 0.2 - focusK * 0.05 + swx
      + Math.cos(this.bobPhase) * 0.012 * this.bobAmt + tremble;
    const gy = this._gadaRestPos.y + windup * 0.16 - strike * 0.08 * sy + ch * 0.3
      + Math.sin(this.bobPhase * 2) * 0.012 * this.bobAmt + Math.sin(tt * 1.5) * 0.006
      + this.castKick * 0.05 + raise * 0.34 + thrust * 0.06 - dodgeK * 0.24 + (this.landDip || 0) * 0.55 + swy;
    const gz = this._gadaRestPos.z - strike * 0.34 * sz - ch * 0.06 + this.castKick * 0.08
      - thrust * 0.5 - dodgeK * 0.14 - focusK * 0.05;

    gadaRoot.position.set(gx, gy, gz);
    gadaRoot.rotation.set(
      this._gadaRestRot.x + windup * 0.38 - strike * 0.82 * arc - ch * 0.5 + this.castKick * 0.25 + raise * 0.5,
      this._gadaRestRot.y - strike * 0.5 * sweepMul - sweep * 0.6 + Math.sin(tt * 0.7) * 0.02 + ch * 0.18,
      this._gadaRestRot.z + windup * 0.6 - strike * 1.5 - parryK * 0.5 + tremble * 6 + sweep * 0.9 - dodgeK * 0.5,
    );
    this.gadaGlowMat.opacity = Math.min(1, 0.22 + this.stickPulse * 0.75 + ch * 0.55 + Math.sin(tt * 4.2) * 0.06);

    // off-hand guard: rises for the parry and braces the stick during a hold-charge
    if (this.offHand) {
      const guard = Math.max(parryK, ch * 0.85) * (1 - dodgeK * 0.7);
      this.offHand.position.set(
        -0.42 + guard * 0.22 - dodgeK * 0.1,
        -0.52 + guard * 0.43 + Math.sin(tt * 1.3) * 0.008 - dodgeK * 0.16,
        -0.62 - guard * 0.14,
      );
      this.offHand.rotation.set(-0.2 - guard * 0.9, 0.25, 0.5 - guard * 0.28);
      if (this.offHandPalm?.material) this.offHandPalm.material.emissiveIntensity = 0.08 + guard * 1.6;
    }

    // parry shield flash
    if (this.parryTimer > 0) {
      const k = 1 - this.parryTimer / 0.34;
      this.parryArc.material.opacity = Math.sin(clamp(k, 0, 1) * Math.PI) * 0.9;
      this.parryArc.scale.setScalar(0.85 + k * 0.55);
      this.parryArc.rotation.z = Math.PI * 0.575 - k * 0.6;
    } else {
      this.parryArc.material.opacity = 0;
    }
  }
}
