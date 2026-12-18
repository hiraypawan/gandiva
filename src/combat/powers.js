// The player's stick powers: selects one of the 12 astras with keys 1..=,
// then LMB does the work — click, fast clicks (combo) and hold (charged).
// No bow is involved anywhere: every power leaves the gada.

import * as THREE from 'three';
import { ASTRAS, ASTRA_KEYS } from './astras.js';
import { terrainHeight } from '../world/env.js';
import { clamp } from '../core/math.js';

const HOLD_T = 0.28;      // seconds before a press becomes a charge
const CHARGE_T = 0.85;    // seconds to reach full charge
const COMBO_WINDOW = 0.8; // seconds between clicks to keep a combo
/** Per-astra recovery time (s). Hold casts cost 1.5x. Pashupatastra is one-use. */
export const ASTRA_COOLDOWN = {
  agni: 0.9, varuna: 1.2, vayu: 0.8, naga: 2.5, gandharva: 3.0, sammohana: 2.5,
  indra: 0.7, brahma: 3.0, rudra: 4.0, anjalika: 2.0, pashupata: 0, brahmashira: 8.0,
};

/** Short guide text shown in the HUD for the selected astra. */
export const POWER_INFO = {
  agni: { click: 'Fire bloom at the mark. It burns, spreads through grass and houses; burning foes keep taking damage.', combo: 'Faster clicks throw bigger blooms.', hold: 'Meteor: a fireball falls from the sky — watch the warning ring.' },
  varuna: { click: 'Water surge: a real wave that puts out fire, soaks the ground and slows soaked foes.', combo: 'More water, wider wave.', hold: 'Tidal wave flood: big stun, douses everything, leaves puddles.' },
  vayu: { click: 'Cyclone shoves foes along your aim and scatters their arrows. It feeds fire.', combo: 'Click 3 times quickly: a gale blows fire out, clears smoke and dries water.', hold: 'Held gale: big quench and dry.' },
  naga: { click: 'A serpent arrow flies to the mark and binds (roots) it, then the swarm hunts for 5 s.', combo: 'More serpents (up to 20 live).', hold: 'A big swarm; the bind lasts longer.' },
  sammohana: { click: 'Freezes every foe in the ring for 2 s (a heavy blow wakes them early).', combo: 'Wider ring, longer freeze.', hold: 'Huge ring, 2.6 s freeze.' },
  gandharva: { click: 'Illusion clones + phantom sounds run at foes and draw their arrows; foes aim badly and fire slower.', combo: 'More clones (up to 12 live).', hold: 'Many clones + a burst of speed.' },
  indra: { click: 'Cloud + thunder strikes the mark; arcs chain to nearby foes. Wet ground widens the chain and hits harder.', combo: 'Each click calls its own bolt.', hold: 'Black thunder cloud: one huge bolt, big chain.' },
  brahma: { click: 'A void opens in the sky, pulls foes inward, implodes and bursts on the mark.', combo: '—', hold: 'Bigger rift, longer pull, bigger blast.' },
  rudra: { click: 'Storm cloud + rain: 3 telegraphed strikes inside the aimed zone.', combo: '—', hold: 'Long storm: 7 strikes. A second cast feeds the running storm.' },
  anjalika: { click: 'A six-winged flaming arrow roars out; it singes the ground behind it and executes a spent foe.', combo: '—', hold: 'Giant arrow at full power.' },
  pashupata: { click: 'Hold LMB and drag the aim to paint a line: release sends a blade wave down it, cutting foes, arrows, serpents, buildings and your own light arrows. One use per battle.', combo: '—', hold: 'The line reaches 18 m. Time slows while you draw.' },
  brahmashira: { click: 'Sky darkens: 5 rifts pull foes, then burst in sequence and detonate on the mark.', combo: '—', hold: 'Stronger burst (it still costs life, never below 5).' },
};

function featherGeo(len = 1, wid = 0.3) {
  const g = new THREE.PlaneGeometry(wid, len, 1, 4);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    const t = (y / len + 0.5);
    p.setX(i, p.getX(i) * Math.sin(t * Math.PI) * 1.15);
    p.setZ(i, Math.sin(t * Math.PI) * 0.08);
  }
  g.computeVertexNormals();
  return g;
}

export class Powers {
  constructor({
    scene, camera, player, fx, audio, hud, env, destruction, arrows, nature,
    elements, snakes, clones, blackHoles, pashupata,
    getEnemies, getAim, isSnapped, aoe, hurt, melee, onCast, onCastSync, onBigBlast,
  }) {
    this.scene = scene; this.camera = camera; this.player = player; this.fx = fx;
    this.audio = audio; this.hud = hud; this.env = env; this.destruction = destruction;
    this.arrows = arrows; this.nature = nature || null;
    this.elements = elements; this.snakes = snakes; this.clones = clones;
    this.blackHoles = blackHoles; this.pashupata = pashupata;
    this.getEnemies = getEnemies; this.getAim = getAim; this.isSnapped = isSnapped;
    this.aoe = aoe; this.hurt = hurt; this.melee = melee;
    this.onCast = onCast || null;
    this.onCastSync = onCastSync || null;
    this.onBigBlast = onBigBlast || null;

    this.selected = -1;
    this.holding = false;
    this.holdT = 0;
    this.charging = false;
    this.chargeVal = 0;
    this.combo = 0;
    this.comboAge = 9;
    this._meleePending = 0;
    this.drawing = false;
    this.drawPts = 0;

    this.speedT = 0;
    this.confuseT = 0;
    this.storm = null;
    this.stormT = 0;
    this.pashupataUsed = false;
    this.cooldowns = {};
    this._hudCdT = 0;
    this.windVortex = null;
    this.flying = [];
    this.pending = []; // [{t, fn}]
    this._enemyScratch = []; // reused each update — no per-frame array allocation
    this.warnT = 0;

    // aim guide ring on the ground
    const rg = new THREE.RingGeometry(0.9, 1.0, 48);
    rg.rotateX(-Math.PI / 2);
    this.guideMat = new THREE.MeshBasicMaterial({
      color: 0xffcc66, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending,
      depthWrite: false, side: THREE.DoubleSide,
    });
    this.guide = new THREE.Mesh(rg, this.guideMat);
    this.guide.visible = false;
    this.guide.renderOrder = 4;
    scene.add(this.guide);
    const dg = new THREE.CircleGeometry(0.11, 16);
    dg.rotateX(-Math.PI / 2);
    this.dotMat = new THREE.MeshBasicMaterial({ color: 0xfff0c8, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
    this.dot = new THREE.Mesh(dg, this.dotMat);
    this.dot.visible = false;
    this.dot.renderOrder = 5;
    scene.add(this.dot);

    // shared feather geometry for Anjalika
    this._featherGeo = featherGeo(1.5, 0.36);
    this._featherGeo2 = featherGeo(1.15, 0.3);
  }

  reset() {
    this._chargeSound?.stop(); this._chargeSound = null;
    for (const f of this.flying) f.sound?.stop();
    this.selected = -1;
    this.holding = false; this.charging = false; this.chargeVal = 0;
    this.player.charge = 0;
    this.combo = 0; this.comboAge = 9;
    this.drawing = false;
    this.speedT = 0; this.confuseT = 0;
    this.storm = null; this.stormT = 0;
    this.pashupataUsed = false;
    this.cooldowns = {};
    this.windVortex = null;
    this.hud?.setCooldowns?.(this.cooldowns);
    for (const f of this.flying) this.scene.remove(f.group);
    this.flying.length = 0;
    this.pending.length = 0;
    this.pashupata.clear();
    this.nature?.clear?.();
    this.snakes.clear();
    this.clones.clear();
    this.blackHoles.clear();
    this.elements.clear();
    this.env?.setSky?.({ dark: 0, storm: 0, tintAmt: 0, tint: 0xbfd6ee });
    this.env?.setStars?.(0);
    for (const e of this.getEnemies()) {
      e.stunT = 0; e.venomT = 0; e.venomDps = 0; e.burnT = 0; e.burnDps = 0;
      e.wetT = 0; e.rootT = 0; e.stunWake = 0;
    }
    this.player.setGadaColor(0xffb347);
    this.player.speed = 5.2;
    this.hud?.setSelected?.(-1);
    this.guide.visible = false; this.dot.visible = false;
    this.fx?.renderer?.setVision?.(0, 0);
  }

  // ---------------------------------------------------------------- selection
  select(i) {
    if (i === this.selected) i = -1;
    this.selected = i;
    const a = i >= 0 ? ASTRAS[i] : null;
    this.player.setGadaColor(a ? a.color : 0xffb347);
    this.hud?.setSelected?.(i);
    if (a) {
      this.audio?.sfx?.('select');
      this.hud?.toast?.(`${a.name}`, POWER_INFO[a.id]?.click ?? a.lore, 1500);
    } else {
      this.audio?.sfx?.('ui');
      this.hud?.toast?.('GADA', 'Plain stick: LMB to smash. F to parry. RMB to focus.', 1100);
    }
    this._cancelGesture();
    this.pashupata.clear();
    this.guideMat.color.set(a ? a.color : 0xffcc66);
    this.fx?.renderer?.setVision?.(0, this.blackHoles._dark * 0.85);
  }

  _cancelGesture() {
    this._chargeSound?.stop(); this._chargeSound = null;
    this.holding = false; this.charging = false; this.chargeVal = 0;
    this.player.charge = 0;
    this.drawing = false;
  }

  // ---------------------------------------------------------------- aim helpers
  /** Point on the ground under the crosshair (does not snap to enemies). */
  groundPoint() {
    const cam = this.camera.position.clone();
    const f = this.player.forward();
    let t = 18;
    if (f.y < -0.03) t = (cam.y - 0.2) / -f.y;
    t = clamp(t, 2.2, 30);
    const x = cam.x + f.x * t, z = cam.z + f.z * t;
    const r = Math.hypot(x, z);
    const k = r > 44 ? 44 / r : 1;
    const px = x * k, pz = z * k;
    return new THREE.Vector3(px, terrainHeight(px, pz) + 0.12, pz);
  }

  /** Free 3D aim point for Pashupatastra: ground point when looking at the land, air point when looking up. */
  freePoint() {
    const cam = this.camera.position;
    const f = this.player.forward();
    let x, y, z;
    if (f.y < -0.02) {
      const t = (cam.y - 0.15) / -f.y;
      if (t >= 1.2 && t <= 30) {
        x = cam.x + f.x * t; z = cam.z + f.z * t;
        const r = Math.hypot(x, z);
        if (r > 45) { x *= 45 / r; z *= 45 / r; }
        return new THREE.Vector3(x, terrainHeight(x, z) + 0.12, z);
      }
    }
    // sky / air: 14 m out along the crosshair
    x = cam.x + f.x * 14; z = cam.z + f.z * 14; y = cam.y + f.y * 14;
    const r = Math.hypot(x, z);
    if (r > 42) { x *= 42 / r; z *= 42 / r; }
    y = clamp(y, 0.45, 22);
    return new THREE.Vector3(x, y, z);
  }

  /** Ground target: snaps to a foe under the aim line when the arena sees one. */
  targetPoint() {
    const g = this.groundPoint();
    if (this.isSnapped?.()) {
      const a = this.getAim();
      g.x = a.x; g.z = a.z; g.y = terrainHeight(g.x, g.z) + 0.12;
    }
    return g;
  }

  // ---------------------------------------------------------------- per frame
  update(dt, input, time) {
    this.time = time;
    const player = this.player;
    const allEnemies = this.getEnemies();
    const enemies = this._enemyScratch;
    enemies.length = 0;
    for (let i = 0; i < allEnemies.length; i++) { const e = allEnemies[i]; if (e && !e.dead) enemies.push(e); }

    // ---- select astra with 1..=; Q (or pressing the same key) returns to the plain stick
    const code = input?.consumeAny?.(ASTRA_KEYS);
    if (code) this.select(ASTRA_KEYS.indexOf(code));
    else if (input?.wasPressed?.('KeyQ') && this.selected >= 0) this.select(this.selected);

    // ---- timers
    this.comboAge += dt;
    if (this.comboAge > COMBO_WINDOW) this.combo = 0;
    if (this._meleePending > 0) {
      this._meleePending -= dt;
      if (this._meleePending <= 0) { this._meleePending = 0; this.melee(); }
    }
    if (this.speedT > 0) {
      this.speedT -= dt;
      player.speed = this.speedT > 0 ? 5.2 * 1.38 : 5.2;
    }
    if (this.confuseT > 0) this.confuseT -= dt;

    // ---- a live cyclone bends the grass and lifts tufts (env vortex, same system the void uses)
    if (this.windVortex) {
      const wv = this.windVortex;
      wv.t -= dt;
      if (wv.t > 0) {
        this.env?.setVortex?.(wv.x, wv.y, wv.z, wv.r, wv.s);
        this.audio?.ambient?.('wind', Math.min(1, 0.3 + wv.s * 0.55));
      } else {
        this.windVortex = null;
        this.audio?.ambient?.('wind', 0);
      }
    }

    // ---- per-astra recovery timers (HUD slot lock)
    let cdChanged = false;
    for (const id in this.cooldowns) {
      const v = this.cooldowns[id] - dt;
      if (v <= 0) { delete this.cooldowns[id]; cdChanged = true; }
      else { this.cooldowns[id] = v; }
    }
    if (this.hud?.setCooldowns && (cdChanged || time - this._hudCdT > 0.08)) {
      this._hudCdT = time;
      this.hud.setCooldowns(this.cooldowns);
    }

    // ---- LMB gesture
    const mL = !!input?.mouse?.left;
    const pressed = !!input?.mousePressed?.left;
    const astra = this.selected >= 0 ? ASTRAS[this.selected] : null;
    if (pressed && !this.holding && !player.dead) this._press(astra);
    if (this.holding) {
      if (!mL) {
        this._release(astra);
      } else {
        this.holdT += dt;
        if (astra && astra.id !== 'pashupata' && this.holdT >= HOLD_T) {
          if (!this.charging) {
            this.charging = true;
            this._chargeSound = this.audio?.attack({ type: 'charge', astra: astra.id, position: player.muzzle() });
          }
          this.chargeVal = clamp((this.holdT - HOLD_T) / CHARGE_T, 0, 1);
          player.charge = 0.35 + this.chargeVal * 0.65;
          this._chargeSound?.move(player.pos); this._chargeSound?.level?.(this.chargeVal);
          if (!this._chargeTick || time - this._chargeTick > 0.25) {
            this._chargeTick = time;
            const tp = player.muzzle();
            this.fx?.sparkBurst(tp, { count: 3, color: astra.color, speed: 2.2, size: 0.45, life: 0.45, gravity: 0, up: 0.2, spread: 0.6 });
          }
        }
      }
    }

    // ---- Pashupata drawing (free 3D line in air or on land; time slows, edges blur)
    if (this.drawing) {
      this._chargeSound?.move(player.pos); this._chargeSound?.level?.(player.charge);
      const fp = this.freePoint();
      if (this.pashupata.addPoint(fp)) {
        this.drawPts = this.pashupata.points.length;
      }
      player.charge = clamp(0.35 + this.pashupata.len / 18 * 0.65, 0, 1);
      this.fx?.slowMoPulse?.(0.2, 0.55);
      if (!this._drawTick || time - this._drawTick > 0.38) {
        this._drawTick = time;
      }
    }

    // ---- delayed actions (storm strikes, brahmashira bursts)
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const p = this.pending[i];
      p.t -= dt;
      if (p.t <= 0) { this.pending.splice(i, 1); p.fn(); }
    }

    // ---- storm
    if (this.storm) this._updateStorm(dt, enemies);

    // ---- flying Anjalika arrows
    this._updateFlying(dt, enemies);

    // ---- world systems driven here so they share the player's clock
    this.snakes.update(dt, time, { enemies, playerPos: player.pos });
    this.clones.update(dt, time, { enemies });
    this.pashupata.update(dt, time);

    // ---- vision: blur while drawing, a *capped* dim while a black hole is open
    // (full-strength dark used to black out the whole frame — cap it so the
    //  player can always see the sky and the fight)
    const dark = clamp(this.blackHoles._dark * 0.42, 0, 0.5);
    const blur = this.drawing ? 0.3 : (this.charging ? 0.06 * this.chargeVal : 0);
    this.fx?.renderer?.setVision?.(blur, dark + (this.drawing ? 0.06 : 0));

    // ---- guide ring on the ground under the crosshair
    const showGuide = !player.dead && (this.selected >= 0 || player.focused);
    const spent = astra && astra.id === 'pashupata' && this.pashupataUsed;
    if (showGuide) {
      const gp = this.drawing ? this.pashupata.points[this.pashupata.points.length - 1] || this.freePoint() : this.targetPoint();
      this.guide.visible = true; this.dot.visible = true;
      const gy = gp.y < 1.2 ? terrainHeight(gp.x, gp.z) + 0.09 : gp.y;
      this.guide.position.set(gp.x, gy, gp.z);
      this.dot.position.set(gp.x, gy + 0.03, gp.z);
      const baseR = this.drawing ? 0.75 : (astra && !this.drawing ? Math.min(6.5, 1.6 + (astra.radius ?? 4) * 0.34) : 1.3);
      const ch = this.charging ? 0.85 + this.chargeVal * 0.4 : 1;
      this.guide.scale.setScalar(baseR * ch * (1 + 0.04 * Math.sin(time * 6)));
      this.guideMat.opacity = spent ? 0.14 : (this.charging ? 0.55 + 0.3 * this.chargeVal : 0.42 + 0.14 * Math.sin(time * 5));
      this.guideMat.color.set(spent ? 0x555566 : (astra ? astra.color : 0xffcc66));
      this.dot.scale.setScalar(this.charging ? 1 + this.chargeVal * 0.8 : 1);
    } else if (this.guide.visible) {
      this.guide.visible = false; this.dot.visible = false;
    }
  }

  // ---------------------------------------------------------------- gesture
  _press(astra) {
    const p = this.player;
    // recovery lock: the slot must finish cooling down before it can be pressed again
    if (astra && this.cooldowns[astra.id] > 0) {
      this.audio?.sfx?.('ui');
      this.hud?.toast?.(astra.name, `Recovering… ${this.cooldowns[astra.id].toFixed(1)} s`, 700);
      return;
    }
    if (astra && astra.id === 'pashupata' && this.pashupataUsed) {
      this.hud?.toast?.('PASHUPATASTRA', 'Spent — one use per battle.', 1300);
      this.audio?.sfx?.('ui');
      return;
    }
    this.holding = true; this.holdT = 0; this.charging = false; this.chargeVal = 0; p.charge = 0;
    if (astra && astra.id === 'pashupata') {
      this.drawing = true;
      this._chargeSound = this.audio?.attack({ type: 'charge', astra: 'pashupata', position: p.pos });
      this.pashupata.begin();
      const first = this.freePoint();
      this.pashupata.addPoint(first);
      this.drawPts = 1;
      p.startSwing(0.6, 'slash');
      // mark where the stroke begins with a brief purple ring
      const fy = Math.max(0.1, terrainHeight(first.x, first.z) + 0.09);
      this.fx?.pulseRing?.(new THREE.Vector3(first.x, fy, first.z), 2.6, 0x9d6bff, 0.45, fy);
      this.hud?.toast?.('PASHUPATASTRA', 'Move the aim to draw in the air or on the land. Release to cut.', 1700);
      return;
    }
    if (!astra) {
      this.audio?.attack({ type: 'release', position: p.muzzle(), power: 0.55 });
      // plain stick: the heavy swing hits 0.15 s in, like before
      this._meleePending = 0.15;
      p.startSwing(0.46, 'swing');
      return;
    }
    this.combo = this.comboAge < COMBO_WINDOW ? Math.min(3, this.combo + 1) : 1;
    this.comboAge = 0;
    p.startSwing(0.34, this._gesture(astra));
    p.castKick = 1;
    this._cast(astra, 'click', this.combo, 0);
    if (this.combo >= 3) this.comboAge = 9; // next press starts a fresh combo
  }

  _release(astra) {
    this._chargeSound?.stop(); this._chargeSound = null;
    this.holding = false;
    const wasHold = this.charging; const cv = this.chargeVal;
    this.charging = false; this.chargeVal = 0; this.player.charge = 0;
    if (this.drawing) { this._endDraw(); return; }
    if (!astra) return;
    if (wasHold) {
      this.combo = 0; this.comboAge = 9;
      this.player.startSwing(0.5, this._gesture(astra));
      this.player.castKick = 1;
      this._cast(astra, 'hold', 1, cv);
    }
  }

  /** Stick gesture style for each astra (drives the first-person rig). */
  _gesture(astra) {
    switch (astra?.id) {
      case 'agni': return 'slam';
      case 'varuna': return 'sweep';
      case 'vayu': return 'sweep';
      case 'naga': return 'thrust';
      case 'gandharva': return 'sweep';
      case 'sammohana': return 'raise';
      case 'indra': return 'thrust';
      case 'brahma': return 'raise';
      case 'rudra': return 'raise';
      case 'anjalika': return 'draw';
      case 'brahmashira': return 'raise';
      case 'pashupata': return 'slash';
      default: return 'swing';
    }
  }

  /** Test/scripted Pashupatastra: draw a straight line along the aim and cut. */
  scriptedSlash() {
    this.pashupata.begin();
    const a = this.freePoint();
    this.pashupata.addPoint(a);
    const f = this.player.forward();
    for (let k = 1; k <= 6; k++) {
      this.pashupata.addPoint(new THREE.Vector3(a.x + f.x * k * 2.4, Math.max(0.15, a.y + f.y * k * 2.4), a.z + f.z * k * 2.4));
    }
    const pts = this.pashupata.end();
    this.player.startSwing(0.6, 'slash');
    if (pts && pts.length >= 2) { this.pashupataUsed = true; this.onCast?.(ASTRAS.find((x) => x.id === 'pashupata')); this._cutLine(pts); }
    else this.pashupata.clear();
  }

  // ---------------------------------------------------------------- casting
  _cast(astra, mode, combo, q) {
    const p = this.player;
    const cd = (ASTRA_COOLDOWN[astra.id] ?? 0.8) * (mode === 'hold' ? 1.5 : 1);
    if (cd > 0) this.cooldowns[astra.id] = cd;
    p.pulseGada?.(mode === 'hold' ? 1.4 : 1);
    this.onCast?.(astra);
    this.onCastSync?.(astra, mode, combo, q);
    this.audio?.attack({ type: 'cast', astra: astra.id, position: p.muzzle(), power: mode === 'hold' ? 1.3 : 0.8 });
    // cast flash at the gada head so every astra reads instantly from the stick
    const muz = p.muzzle();
    this.fx?.sparkBurst?.(muz, { count: 12, color: astra.color, speed: 7, size: 0.55, life: 0.42, gravity: 1, up: 0.25, spread: 0.8 });
    this.fx?.sparkBurst?.(muz, { count: 4, color: astra.color2 ?? 0xffffff, speed: 11, size: 0.4, life: 0.3, gravity: 0 });
    switch (astra.id) {
      case 'agni': this._agni(astra, mode, combo, q); break;
      case 'varuna': this._varuna(astra, mode, combo, q); break;
      case 'vayu': this._vayu(astra, mode, combo, q); break;
      case 'naga': this._naga(astra, mode, combo, q); break;
      case 'gandharva': this._gandharva(astra, mode, combo, q); break;
      case 'sammohana': this._sammohana(astra, mode, combo, q); break;
      case 'indra': this._indra(astra, mode, combo, q); break;
      case 'brahma': this._brahma(astra, mode, combo, q); break;
      case 'rudra': this._rudra(astra, mode, combo, q); break;
      case 'anjalika': this._anjalika(astra, mode, combo, q); break;
      case 'brahmashira': this._brahmashira(astra, mode, combo, q); break;
      default: break;
    }
    const shake = mode === 'hold' ? 0.95 : 0.5;
    p.camShake = Math.max(p.camShake, shake);
    p.fovPunch = Math.min(p.fovPunch, -3);
  }

  _burst(pos, astra, scale = 1, mandala = false) {
    this.audio?.attack({ type: 'impact', astra: astra.id, position: pos, power: scale });
    const gy = terrainHeight(pos.x, pos.z);
    this.fx?.astraBurst(pos, astra, {
      scale, mandala, groundY: gy + 0.06,
    });
    // rolling dust shockwave hugging the ground, pushed out ahead of the blast
    this.nature?.dustWave?.(new THREE.Vector3(pos.x, gy + 0.02, pos.z), {
      radius: 5.2 * scale, height: 1.7 + scale * 0.8, life: 1.45,
    });
  }

  _fireDouseNotice(doused, astra) {
    if (doused > 0) {
      this.hud?.toast?.(astra.name, `${doused} patches of fire put out`, 1300);
    }
  }
  // ---- shared helpers -------------------------------------------------
  /** Unit XZ direction from the caster to a ground point (wind pushes along it). */
  _aimDir(gp) {
    const p = this.player.pos;
    const dx = gp.x - p.x, dz = gp.z - p.z;
    const d = Math.hypot(dx, dz) || 1;
    return { x: dx / d, z: dz / d };
  }

  /** Knock enemy arrows out of the air inside a radius (wind scatter / astra counter). */
  _scatterArrows(x, z, radius) {
    if (!this.arrows) return 0;
    let n = 0;
    const lists = [this.arrows.arrows || [], this.arrows.bossArrows || []];
    for (const list of lists) {
      for (const a of list) {
        if (!a || a.dead) continue;
        if (Math.hypot(a.pos.x - x, a.pos.z - z) < radius) {
          a.dead = true;
          if (a.kill) a.kill();
          this.fx?.sparkBurst(new THREE.Vector3(a.pos.x, a.pos.y, a.pos.z), { count: 8, color: 0xf2e8d6, speed: 6, size: 0.5, life: 0.5, gravity: 6 });
          n++;
        }
      }
    }
    return n;
  }

  _wetFoe(f, dur = 6) { f.wetT = Math.max(f.wetT || 0, dur); }

  /** Short-lived pooled light so elements actually light the field. */
  _light(color, intensity, dist, pos, ttl = 0.9) {
    this.fx?._acquireLight?.(color, intensity, dist, pos.x, pos.y, pos.z, ttl);
  }

  /** Freeze a foe: interrupt its draw, block the next shot until it wakes. */
  _stunFoe(f, dur) {
    f.stunT = Math.max(f.stunT || 0, dur);
    f.aiming = false;
    f.aimT = 0;
    f.aimDraw = 0;
    f.fireTimer = Math.max(f.fireTimer || 0, dur + 0.25);
  }

  /** Nearest living foe to a point (used for execute + bind). */
  _nearestFoe(x, z, maxDist = 3.2) {
    let best = null, bd = maxDist;
    for (const e of this.getEnemies()) {
      if (!e || e.dead) continue;
      const d = Math.hypot(e.pos.x - x, e.pos.z - z);
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }

  // ---- 1 Agneyastra: real fire that spreads through grass and houses
  _agni(astra, mode, combo, q) {
    const gp = this.targetPoint();
    const gy = terrainHeight(gp.x, gp.z);
    const x = gp.x, z = gp.z;
    const base = new THREE.Vector3(x, gy, z);
    if (mode === 'hold') {
      // Meteor: telegraph first, then a burning fireball falls from the sky
      const r = 8 + q * 3;
      const delay = 0.85;
      this.fx?.groundTelegraph?.(gp, r, astra.color, delay + 0.15);
      this.nature?.meteorStrike(new THREE.Vector3(x, gy, z), {
        delay, radius: 2.4 + q * 0.9, height: 36, colors: [0xd82600, 0xffe27a],
      });
      this.audio?.attack({ type: 'meteor', astra: 'agni', position: base, power: 1.1 + q * 0.4 });
      this.fx?.grade?.(0xff8a3a, 0.18 + q * 0.08, { haze: 0.5 });
      this.hud?.toast?.(astra.name, 'Meteor — take cover', 1400);
      this.pending.push({
        t: delay,
        fn: () => {
          this.fx?._acquireLight?.(0xff7a2a, 46 + q * 14, 24, x, gy + 2.2, z, 2.0);
          this.nature?.fireBloom(base, { radius: r * 0.85, height: 12 + q * 4.5, life: 1.9 + q * 0.3, power: 1.3 + q * 0.4 });
          this.nature?.shockDome(new THREE.Vector3(x, gy + 1.0, z), { radius: 5 + q * 1.5, life: 0.55, colors: [0xff5a1a, 0xffe6a0] });
          this.fx?.sparkBurst({ x, y: gy + 0.3, z }, { count: 80, color: 0xffb040, speed: 17, size: 0.9, life: 1.3, gravity: 5, up: 0.7, spread: 1.4 });
          this.fx?.dustBurst({ x, y: gy + 0.3, z }, { count: 20, color: 0x2a1e18, speed: 8, size: 3.4, life: 2.4, up: 0.5, spread: 1.6 });
          this.elements.ignite(x, z, r, 1.6 + q * 0.4);
          // a ring of flame blooms around the crater
          for (let k = 0; k < 6; k++) {
            const a = (k / 6) * Math.PI * 2 + 0.3;
            const fx2 = x + Math.cos(a) * r * 0.65, fz2 = z + Math.sin(a) * r * 0.65;
            const fy2 = terrainHeight(fx2, fz2);
            this.nature?.flameColumn(new THREE.Vector3(fx2, fy2, fz2), { radius: 1.4 + Math.random() * 0.8, height: 4.5 + Math.random() * 3, life: 1.4 + Math.random() * 0.6 });
          }
          this.fx?.groundGlow?.(x, gy + 0.07, z, r * 1.8, 0xff6a1e, 3.6);
          this.fx?.pulseRing?.(new THREE.Vector3(x, gy + 0.08, z), r * 1.5, 0xffb347, 0.6, gy + 0.08);
          this.audio?.attack({ type: 'impact', astra: 'agni', position: base, power: 1.35 + q * 0.3 });
          this.aoe(gp, r, 56 + q * 26, { knock: 'fire' });
          this.destruction?.blast({ x, y: gy, z }, r, astra, { scale: 1.15 + q * 0.3 });
          this.fx?.flash(0xffa040, 0.22);
          this.fx?.hitStopPulse?.(0.06);
          this.fx?.slowMoPulse?.(0.2, 0.45);
          this.player.camShake = Math.max(this.player.camShake, 1.3);
        },
      });
      return;
    }
    const r = 4.2 + combo * 0.8;
    this.fx?._acquireLight?.(0xff7a2a, 26 + combo * 8, 16, x, gy + 1.4, z, 1.2);
    this.nature?.fireBloom(base, { radius: r * 0.9, height: 5.4 + combo * 1.7, life: 1.2 + combo * 0.15, power: 0.55 + combo * 0.18 });
    this.nature?.dustWave(new THREE.Vector3(x, gy + 0.02, z), { radius: 3.6 + combo * 0.5, height: 1.2, life: 1.2, colors: [0x2a1e18, 0x6a4e38] });
    this.fx?.sparkBurst({ x, y: gy + 0.5, z }, { count: 24 + combo * 9, color: 0xffa030, speed: 7, size: 0.7, life: 1.1, gravity: -2.5, up: 0.9 });
    this.fx?.sparkBurst({ x, y: gy + 0.8, z }, { count: 12 + combo * 4, color: 0xffe27a, speed: 11, size: 0.45, life: 0.8, gravity: 3 });
    this.elements.ignite(x, z, r, 1.0 + combo * 0.14);
    this.audio?.attack({ type: 'impact', astra: 'agni', position: base, power: 0.8 + combo * 0.12 });
    this.aoe(gp, r, 24 + combo * 8, { knock: 'fire' });
    this.destruction?.blast({ x, y: gy, z }, r, astra, { scale: 0.65 + combo * 0.1 });
    this.fx?.groundGlow?.(x, gy + 0.07, z, r * 1.6, 0xff6a1e, 2.4);
    this.fx?.grade?.(0xff8a3a, 0.16 + combo * 0.05, { haze: 0.34 + combo * 0.1 });
    this.hud?.toast?.(astra.name, combo > 1 ? `Fire wave ×${combo} — it spreads through the grass` : 'Fire catches the grass and spreads', 1200);
  }

  // ---- 2 Varunastra: solid water, real waves, puddles, steam, stun
  _varuna(astra, mode, combo, q) {
    const gp = this.targetPoint();
    const gy = terrainHeight(gp.x, gp.z);
    const base = new THREE.Vector3(gp.x, gy, gp.z);
    if (mode === 'hold') {
      const r = 10 + q * 3.5;
      const doused = this.elements.water(gp.x, gp.z, r, 1.6 + q * 0.5);
      this.nature?.waterSurge(base, { radius: r * 1.05, height: 3.6 + q * 1.5, life: 1.45, power: 1.2 + q * 0.3 });
      this.pending.push({ t: 0.18, fn: () => this.nature?.waterSurge(base, { radius: r * 0.75, height: 3.0 + q, life: 1.1, power: 1.0 }) });
      this.nature?.waterCrown(base, { radius: r * 0.55, height: 6.2 + q * 2.2, life: 1.3 });
      this.fx?.sparkBurst({ x: gp.x, y: gy + 0.8, z: gp.z }, { count: 80, color: 0xbfe8ff, speed: 15, size: 0.75, life: 1.2, gravity: 12, up: 0.9, spread: 1.6 });
      this.fx?.dustBurst({ x: gp.x, y: gy + 0.4, z: gp.z }, { count: 26, color: 0xa8d8f0, speed: 9, size: 3.2, life: 2.0, up: 0.5, spread: 2.0 });
      this.fx?.pulseRing?.(new THREE.Vector3(gp.x, gy + 0.09, gp.z), r * 1.25, 0x8fd8ff, 0.7, gy + 0.09);
      this.fx?.groundGlow?.(gp.x, gy + 0.07, gp.z, r * 1.6, 0x3f8fd8, 1.6);
      this.audio?.attack({ type: 'impact', astra: 'varuna', position: base, power: 1.2 });
      this._light(0x4fa8ff, 26, 18, { x: gp.x, y: gy + 1.6, z: gp.z }, 1.4);
      this._aoeStun(gp, r * 0.95, 30 + q * 16, 1.0 + q * 0.5);
      this._fireDouseNotice(doused, astra);
      this.fx?.flash(0x9fdcff, 0.16);
      this.fx?.grade?.(0x3f9fff, 0.24);
      this.fx?.hitStopPulse?.(0.05);
      this.fx?.slowMoPulse?.(0.18, 0.5);
      this.player.camShake = Math.max(this.player.camShake, 0.9);
      this.hud?.toast?.(astra.name, 'Tidal wave — fire drowned, ground soaked', 1500);
      return;
    }
    const r = 5.2 + combo * 0.9;
    const doused = this.elements.water(gp.x, gp.z, r, 1.0 + combo * 0.18);
    this.nature?.waterSurge(base, { radius: r * 1.05, height: 2.3 + combo * 0.6, life: 1.15, power: 0.6 + combo * 0.2 });
    this.nature?.waterCrown(base, { radius: r * 0.45, height: 2.6 + combo * 0.6, life: 0.95 });
    this.fx?.sparkBurst({ x: gp.x, y: gy + 0.5, z: gp.z }, { count: 28 + combo * 9, color: 0xbfe8ff, speed: 8, size: 0.65, life: 1.0, gravity: 12, up: 0.9, spread: 1.2 });
    this.fx?.dustBurst({ x: gp.x, y: gy + 0.3, z: gp.z }, { count: 10, color: 0xa8d8f0, speed: 4.5, size: 2.4, life: 1.5, up: 0.35 });
    this.fx?.pulseRing?.(new THREE.Vector3(gp.x, gy + 0.09, gp.z), r * 1.2, 0x8fd8ff, 0.6, gy + 0.09);
    this.fx?.groundGlow?.(gp.x, gy + 0.07, gp.z, r * 1.5, 0x3f8fd8, 1.4);
    this.audio?.attack({ type: 'impact', astra: 'varuna', position: base, power: 0.85 + combo * 0.1 });
    this._light(0x4fa8ff, 16, 14, { x: gp.x, y: gy + 1.2, z: gp.z }, 1.0);
    this.aoe(gp, r, 20 + combo * 6, { knock: 'water', wet: 6 });
    this.fx?.grade?.(0x3f9fff, 0.15 + combo * 0.04);
    this._fireDouseNotice(doused, astra);
    if (!doused) this.hud?.toast?.(astra.name, 'Water splashes: wet ground, fire cannot catch here', 1200);
  }

  _aoeStun(center, radius, dmg, stun) {
    for (const f of this.getEnemies()) {
      if (!f || f.dead) continue;
      const d = Math.hypot(f.pos.x - center.x, f.pos.z - center.z);
      if (d > radius) continue;
      this.hurt(f, dmg * (1 - 0.3 * d / radius), 'water');
      this._stunFoe(f, stun * (1 - 0.35 * d / radius));
      this._wetFoe(f, 7);
      if (f.knock) {
        const dx = f.pos.x - center.x, dz = f.pos.z - center.z;
        const dl = Math.hypot(dx, dz) || 1;
        const push = (1 - d / radius) * 6 + 1.5;
        f.knock.x += (dx / dl) * push; f.knock.z += (dz / dl) * push;
      }
      this.fx?.impact?.('flesh', new THREE.Vector3(f.pos.x, 1.2, f.pos.z), null, { scale: 0.7 });
    }
  }

  // ---- 3 Vayavyastra: a real cyclone that lifts, shoves and scatters arrows
  _vayu(astra, mode, combo, q) {
    const gp = this.targetPoint();
    const gy = terrainHeight(gp.x, gp.z);
    const base = new THREE.Vector3(gp.x, gy, gp.z);
    const dir = this._aimDir(gp);
    const quench = mode === 'hold' || combo >= 3;
    if (!quench) {
      const r = 7 + combo * 0.6;
      const res = this.elements.wind(gp.x, gp.z, r, 'stoke', 1 + combo * 0.3);
      this.nature?.cyclone(base, { radius: r * 0.55, height: 9 + combo * 1.6, life: 1.4, power: 0.7 + combo * 0.2 });
      this.windVortex = { x: gp.x, y: gy + 4, z: gp.z, r: r * 0.9, s: 0.6 + combo * 0.1, t: 1.4 };
      this.fx?.sparkBurst({ x: gp.x, y: gy + 0.6, z: gp.z }, { count: 24, color: 0xf0e6d4, speed: 10, size: 0.55, life: 0.9, gravity: -2, up: 0.5 });
      this.fx?.dustBurst({ x: gp.x, y: gy + 0.4, z: gp.z }, { count: 18, color: 0xc4b08c, speed: 7, size: 2.6, life: 1.4, up: 0.3, spread: 1.8 });
      this.audio?.attack({ type: 'cyclone', astra: 'vayu', position: base, power: 0.7 + combo * 0.15 });
      this.audio?.attack({ type: 'impact', astra: 'vayu', position: base, power: 0.85 + combo * 0.15 });
      const cut = this._scatterArrows(gp.x, gp.z, r);
      this.aoe(gp, r, 13 + combo * 4, { knock: 'wind', dir, knockMul: 1.5 + combo * 0.3 });
      this.fx?.groundGlow?.(gp.x, gy + 0.07, gp.z, r * 1.2, 0xcfc0a6, 1.2);
      this.fx?.pulseRing?.(new THREE.Vector3(gp.x, gy + 0.08, gp.z), r * 0.85, 0xd8cbb4, 0.5, gy + 0.08);
      this.fx?.grade?.(0xcfc0a6, 0.12 + combo * 0.03);
      this.hud?.toast?.(astra.name, res.fire ? `Wind feeds the fire (${combo}/3) — click again` : (cut ? `Wind scatters ${cut} arrow${cut > 1 ? 's' : ''} (${combo}/3)` : `Wind gathers (${combo}/3) — click 3 times to blow fire out`), 1300);
      return;
    }
    const r = 11 + q * 4;
    const res = this.elements.wind(gp.x, gp.z, r, 'quench', 1.4 + q * 0.8);
    this.nature?.cyclone(base, { radius: r * 0.55, height: 15 + q * 4, life: 1.8, power: 1.2 + q * 0.4 });
    this.windVortex = { x: gp.x, y: gy + 5, z: gp.z, r: r * 0.95, s: 1.0 + q * 0.25, t: 1.9 };
    this.fx?.dustBurst({ x: gp.x, y: gy + 0.5, z: gp.z }, { count: 34, color: 0xd8cbb4, speed: 12, size: 3.2, life: 1.8, up: 0.4, spread: 2.6 });
    this.fx?.dustBurst({ x: gp.x, y: gy + 0.4, z: gp.z }, { count: 12, color: 0x4a4238, speed: 6, size: 2.6, life: 1.8, up: 0.9 });
    this.fx?.sparkBurst({ x: gp.x, y: gy + 0.6, z: gp.z }, { count: 46, color: 0xf2e8d6, speed: 17, size: 0.55, life: 0.8, gravity: -2, up: 0.4 });
    this.audio?.attack({ type: 'cyclone', astra: 'vayu', position: base, power: 1.2 + q * 0.3 });
    this.audio?.attack({ type: 'impact', astra: 'vayu', position: base, power: 1.3 + q * 0.3 });
    const cut = this._scatterArrows(gp.x, gp.z, r);
    this.nature?.clearSmoke(base, r * 1.25);
    this.aoe(gp, r * 0.9, 22 + q * 10, { knock: 'wind', dir, knockMul: 2.3 + q * 0.6 });
    this.fx?.groundGlow?.(gp.x, gy + 0.07, gp.z, r * 1.25, 0xcfc0a6, 1.3);
    this.fx?.pulseRing?.(new THREE.Vector3(gp.x, gy + 0.08, gp.z), r * 0.9, 0xe4d8c0, 0.6, gy + 0.08);
    this.fx?.grade?.(0xcfc0a6, 0.2);
    this.fx?.hitStopPulse?.(0.04);
    this.hud?.toast?.(astra.name, res.fire ? `Gale blows out ${res.fire} fires` : (cut ? `Gale scatters ${cut} arrow${cut > 1 ? 's' : ''}` : res.wet ? 'Wind dries the wet ground' : 'Gale sweeps the field'), 1400);
  }

  // ---- 4 Nagastra: a serpent arrow flies to the mark, binds it, then the swarm crawls out there
  _naga(astra, mode, combo, q) {
    const aim = this.targetPoint();
    const p = this.player;
    const muzzle = p.muzzle();
    const nearSelf = Math.hypot(aim.x - p.pos.x, aim.z - p.pos.z) < 5.2;
    const count = mode === 'hold' ? Math.round(10 + q * 8) : 6 + (combo - 1) * 3;
    const gyA = terrainHeight(aim.x, aim.z);
    const to = nearSelf ? new THREE.Vector3(p.pos.x, p.pos.y + 0.2, p.pos.z) : new THREE.Vector3(aim.x, gyA + 0.3, aim.z);
    const from = muzzle.clone();
    const steps = 6, dur = 0.3;
    this.audio?.attack({ type: 'hiss', astra: 'naga', position: from, power: 0.9 });
    this.fx?.grade?.(0x54d16b, 0.2);
    for (let i = 1; i <= steps; i++) {
      const k = i / steps;
      this.pending.push({
        t: dur * k,
        fn: () => {
          const q1 = new THREE.Vector3().lerpVectors(from, to, k);
          this.fx?.sparkBurst(q1, { count: 7, color: 0x7dff9a, speed: 2.5, size: 0.6, life: 0.5, gravity: 1, up: 0.2, spread: 0.4 });
          if (i < steps) return;
          const gy = terrainHeight(to.x, to.z);
          this.snakes.spawn(new THREE.Vector3(to.x, gy, to.z), new THREE.Vector3(to.x, gy, to.z), { count, guard: nearSelf });
          this.fx?.sparkBurst({ x: to.x, y: gy + 0.3, z: to.z }, { count: 26, color: 0x6aff8a, speed: 6, size: 0.6, life: 0.8, gravity: 8, up: 0.4, spread: 1.4 });
          this.fx?.dustBurst({ x: to.x, y: gy + 0.25, z: to.z }, { count: 10, color: 0x4a3a2a, speed: 4, size: 2.2, life: 1.2, up: 0.2 });
          this.fx?.groundGlow?.(to.x, gy + 0.07, to.z, 4.2, 0x54d16b, 1.2);
          this.fx?.pulseRing?.(new THREE.Vector3(to.x, gy + 0.08, to.z), 2.8, 0x54d16b, 0.45, gy + 0.08);
          this.audio?.attack({ type: 'impact', astra: 'naga', position: { x: to.x, y: gy + 0.3, z: to.z }, power: 0.9 });
          const bound = nearSelf ? null : this._nearestFoe(to.x, to.z, 3.4);
          if (bound) {
            bound.rootT = Math.max(bound.rootT || 0, 1.2 + (mode === 'hold' ? q * 0.6 : 0));
            this.fx?.sparkBurst({ x: bound.pos.x, y: 0.6, z: bound.pos.z }, { count: 16, color: 0x7dff9a, speed: 3, size: 0.5, life: 1.0, gravity: -1, up: 1.2 });
            this.audio?.attack({ type: 'hiss', astra: 'naga', position: { x: bound.pos.x, y: 0.8, z: bound.pos.z }, power: 0.6 });
            this.hud?.toast?.(astra.name, `${count} serpents — the mark is bound`, 1500);
          } else {
            this.hud?.toast?.(astra.name, nearSelf ? `${count} serpents guard you for 5 s` : `${count} serpents hunt for 5 s`, 1500);
          }
        },
      });
    }
  }

  // ---- 5 Gandharvastra: illusion clones, phantom sounds, speed, confused aim
  _gandharva(astra, mode, combo, q) {
    const p = this.player;
    const count = mode === 'hold' ? 8 : 4 + (combo - 1) * 2;
    this.clones.spawn(p.pos, count, this.getEnemies());
    this.speedT = 3.5 + (mode === 'hold' ? q * 1.5 : 0);
    this.confuseT = 4.5;
    p.fovPunch = 6;
    this.fx.sparkBurst({ x: p.pos.x, y: 1.3, z: p.pos.z }, { count: 34, color: 0xc58bff, speed: 8, size: 0.7, life: 0.9, gravity: -1, up: 0.7 });
    this.nature?.steamPuff(new THREE.Vector3(p.pos.x, 0.2, p.pos.z), { radius: 2.4, height: 5, life: 1.1, colors: [0xb88cff, 0xffe6ff] });
    this.fx.grade?.(0xc58bff, 0.28);
    this.audio?.attack({ type: 'impact', astra: 'gandharva', position: { x: p.pos.x, y: 1.4, z: p.pos.z }, power: 0.8 + (mode === 'hold' ? 0.4 : 0) });
    // false sounds: phantom casts echo from empty ground around the field
    for (let k = 0; k < 3; k++) {
      const a = Math.random() * Math.PI * 2, rr = 4 + Math.random() * 8;
      const px = p.pos.x + Math.cos(a) * rr, pz = p.pos.z + Math.sin(a) * rr;
      this.pending.push({ t: 0.18 + k * 0.24, fn: () => this.audio?.attack({ type: 'cast', astra: 'gandharva', position: { x: px, y: 1.4, z: pz }, power: 0.45 }) });
    }
    this.hud?.toast?.(astra.name, `${count} illusion clones — foes see many of you`, 1500);
  }

  // ---- 6 Sammohanastra: a pacifying ring that stills foes (wakes on heavy blows)
  _sammohana(astra, mode, combo, q) {
    const gp = this.targetPoint();
    const gy = terrainHeight(gp.x, gp.z);
    const base = new THREE.Vector3(gp.x, gy, gp.z);
    const r = mode === 'hold' ? 10 + q * 3 : 7 + combo * 1.1;
    const dur = mode === 'hold' ? 2.6 : 2.0;
    let n = 0;
    for (const f of this.getEnemies()) {
      if (!f || f.dead) continue;
      const d = Math.hypot(f.pos.x - gp.x, f.pos.z - gp.z);
      if (d > r) continue;
      this._stunFoe(f, dur);
      f.stunWake = 30;
      this.hurt(f, 7, 'stun');
      this.fx.sparkBurst({ x: f.pos.x, y: 1.4, z: f.pos.z }, { count: 14, color: 0xffd0e6, speed: 4, size: 0.6, life: 1.1, gravity: -1.4, up: 0.9 });
      this.fx.groundGlow?.(f.pos.x, 1.6, f.pos.z, 3.2, 0xffd0e6, dur);
      n++;
    }
    // concentric lotus rings rolling outwards
    this.fx?.pulseRing?.(new THREE.Vector3(gp.x, gy + 0.09, gp.z), r, 0xffc0e4, 0.9, gy + 0.09);
    this.pending.push({ t: 0.13, fn: () => this.fx?.pulseRing?.(new THREE.Vector3(gp.x, gy + 0.09, gp.z), r * 0.72, 0xffe0f0, 0.9, gy + 0.09) });
    this.pending.push({ t: 0.27, fn: () => this.fx?.pulseRing?.(new THREE.Vector3(gp.x, gy + 0.09, gp.z), r * 0.45, 0xffffff, 0.8, gy + 0.09) });
    this.nature?.dustWave(base, { radius: r * 0.8, height: 1.8, life: 1.6, colors: [0xd070ff, 0xffe6ff] });
    this.nature?.steamPuff(base, { radius: r * 0.4, height: 3.2, life: 1.4, colors: [0xe6b8ff, 0xffffff] });
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2 + this.time;
      this.fx.sparkBurst({ x: gp.x + Math.cos(a) * r * 0.7, y: gy + 0.5, z: gp.z + Math.sin(a) * r * 0.7 }, { count: 4, color: 0xffe6f2, speed: 2.2, size: 0.55, life: 1.6, gravity: -1.1, up: 1 });
    }
    this.fx.groundGlow?.(gp.x, gy + 0.07, gp.z, r * 2.0, 0xffd0e6, dur);
    this.audio?.attack({ type: 'impact', astra: 'sammohana', position: base, power: 0.85 });
    this.fx.grade?.(0xffd0e6, 0.24);
    this.hud?.toast?.(astra.name, n ? `${n} foe${n > 1 ? 's' : ''} frozen for ${dur.toFixed(1)} s` : `Freezing ring: ${dur.toFixed(1)} s`, 1500);
  }

  // ---- 7 Aindrastra: cloud, branching bolt, chain arcs, wet ground spreads it
  _indra(astra, mode, combo, q) {
    const aim = this.getAim();
    const gy = terrainHeight(aim.x, aim.z);
    const ground = new THREE.Vector3(aim.x, gy, aim.z);
    const hold = mode === 'hold';
    const wet = this.elements?.wetAt?.(aim.x, aim.z) > 0.45;
    const r = hold ? 8.5 + q * 3 : 5.6 + combo * 0.5;
    const dmg = (hold ? 62 + q * 16 : 32 + combo * 4) * (wet ? 1.35 : 1);
    const cloudR = r * (hold ? 2.4 : 1.8);
    const cloudY = hold ? 24 : 26;
    this.nature?.cloudDeck(new THREE.Vector3(aim.x, 0, aim.z), { radius: cloudR, y: cloudY, life: hold ? 2.6 : 1.2, color: 0x1c2233 });
    this.nature?.rainVeil(new THREE.Vector3(aim.x, 0, aim.z), { radius: cloudR * 0.8, height: cloudY - 1, life: hold ? 2.2 : 1.1 });
    // bolt drops from the cloud base (no random scatter on the aimed bolt)
    const bx = aim.x + (Math.random() - 0.5) * 1.8, bz = aim.z + (Math.random() - 0.5) * 1.8;
    this.fx.lightning([
      new THREE.Vector3(bx, cloudY - 1, bz),
      new THREE.Vector3(aim.x, 12 + Math.random() * 3, aim.z),
      new THREE.Vector3(aim.x, 0.4, aim.z),
    ], astra);
    if (hold) this.fx.beam(new THREE.Vector3(aim.x, 30, aim.z), new THREE.Vector3(aim.x, 0.2, aim.z), astra.color2, 1.2 + q * 0.6);
    // chain arcs to nearby foes — wet ground widens the chain
    let chained = 0;
    const chainR = wet ? 7.8 : 4.8;
    const foes = this.getEnemies().filter((e) => e && !e.dead);
    const near = foes
      .filter((e) => { const d = Math.hypot(e.pos.x - aim.x, e.pos.z - aim.z); return d > 0.4 && d < chainR; })
      .sort((a, b) => Math.hypot(a.pos.x - aim.x, a.pos.z - aim.z) - Math.hypot(b.pos.x - aim.x, b.pos.z - aim.z));
    const maxChain = wet ? 4 : 2;
    for (let i = 0; i < Math.min(maxChain, near.length); i++) {
      const e = near[i];
      this.fx.lightning([new THREE.Vector3(aim.x, 0.6, aim.z), new THREE.Vector3(e.pos.x, 1.2, e.pos.z)], astra);
      this.hurt(e, dmg * (0.55 - i * 0.08), 'lightning');
      e.hitFlash = 1;
      this.fx.sparkBurst(new THREE.Vector3(e.pos.x, 1.2, e.pos.z), { count: 14, color: 0xd8e8ff, speed: 9, size: 0.5, life: 0.5, gravity: 8 });
      chained++;
    }
    this.nature?.shockDome(new THREE.Vector3(aim.x, gy + 0.8, aim.z), { radius: r * 0.7, life: 0.45, colors: [0x6a8cff, 0xffffff] });
    this.nature?.vajraMark(new THREE.Vector3(aim.x, gy, aim.z), { size: hold ? 4.2 + q : 2.6 + combo * 0.2, color: 0xcfdfff, life: hold ? 0.7 : 0.5 });
    this._light(0xbfd4ff, hold ? 60 : 32, hold ? 24 : 16, { x: aim.x, y: gy + 2.2, z: aim.z }, hold ? 0.9 : 0.5);
    this.fx.pulseRing?.(new THREE.Vector3(aim.x, gy + 0.08, aim.z), r * 1.35, 0xbfd4ff, 0.6, gy + 0.08);
    this.fx.groundGlow?.(aim.x, gy + 0.07, aim.z, r * 1.6, 0x8fb4ff, 1.0);
    this.fx.sparkBurst(ground, { count: hold ? 70 : 34, color: 0xd8e8ff, speed: hold ? 19 : 14, size: 0.6, life: 0.8, gravity: 10, up: 0.6 });
    this.fx.dustBurst({ x: aim.x, y: gy + 0.3, z: aim.z }, { count: hold ? 22 : 12, color: 0x4a4a52, speed: 8, size: 3.0, life: 1.8, up: 0.3, spread: 1.6 });
    this.aoe(ground, r, dmg, { knock: 'lightning', stagger: 0.22 + (wet ? 0.15 : 0) });
    this.destruction?.blast({ x: aim.x, y: gy, z: aim.z }, r * 0.85, astra, { scale: hold ? 1.1 + q * 0.3 : 0.7 });
    // thunder arrives a beat after the flash
    this.audio?.attack({ type: 'impact', astra: 'indra', position: ground, power: hold ? 1.3 : 0.9 });
    this.audio?.attack({ type: 'thunder', astra: 'indra', position: ground, power: hold ? 1.2 : 0.8, delay: 0.22 });
    if (hold) {
      this.env?.setSky?.({ storm: 1, tintAmt: 0.6, tint: 0x28324e });
      this.pending.push({
        t: 0.9,
        fn: () => { if (!this.blackHoles.holes.length && !this.storm) this.env?.setSky?.({ storm: 0, tintAmt: 0 }); },
      });
      this.fx.flash(0xdfeaff, 0.38);
      this.fx.slowMoPulse?.(0.22, 0.5);
      this.fx.hitStopPulse?.(0.06);
      this.onBigBlast?.();
      this.hud?.toast?.(astra.name, chained ? `MAHA THUNDER · chained ×${chained + 1}` : 'MAHA THUNDER', 1500);
    } else {
      this.fx.flash(0xcfdfff, 0.22);
      this.hud?.toast?.(astra.name, chained ? `Thunder chains to ${chained} more` : (wet ? 'Thunder on wet ground — it spreads!' : 'Thunder falls where you look'), 950);
    }
    this.fx.grade?.(0xbfd4ff, hold ? 0.26 : 0.15 + combo * 0.03, { ca: 0.3 });
    this.player.camShake = Math.max(this.player.camShake, hold ? 1.4 : 0.7);
  }

  // ---- 8 Brahmastra: void pulls, implodes, then bursts on the mark
  _brahma(astra, mode, combo, q) {
    const gp = this.targetPoint();
    const gy = terrainHeight(gp.x, gp.z);
    const scale = mode === 'hold' ? 1.2 + q * 0.35 : 1;
    const life = mode === 'hold' ? 1.5 + q * 0.3 : 1.2;
    const radius = mode === 'hold' ? 12 + q * 3 : 10;
    const dmg = mode === 'hold' ? 82 + q * 18 : 64;
    const ground = new THREE.Vector3(gp.x, gy, gp.z);
    const sky = new THREE.Vector3(gp.x + (Math.random() - 0.5) * 3, 16 + Math.random() * 3, gp.z + (Math.random() - 0.5) * 3);
    this.env?.setSky?.({ storm: 1, tintAmt: 0.7, tint: 0x3a2a55 });
    this.fx?.groundTelegraph?.(gp, radius, astra.color, life);
    this.fx.grade?.(0xbfa8ff, 0.24);
    this.blackHoles.open(sky, {
      astraId: 'brahma', scale, life, color: 0xffe9b0,
      onBurst: () => {
        // implosion: pull foes inward, rings collapse, then the shockwave
        for (const e of this.getEnemies()) {
          if (!e || e.dead || !e.knock) continue;
          const dx = gp.x - e.pos.x, dz = gp.z - e.pos.z;
          const d = Math.hypot(dx, dz);
          if (d > 0.6 && d < radius * 1.5) {
            const push = (1 - Math.min(1, d / (radius * 1.5))) * 8 + 2;
            e.knock.x += (dx / d) * push; e.knock.z += (dz / d) * push;
          }
        }
        this.fx?.pulseRing?.(new THREE.Vector3(gp.x, gy + 0.09, gp.z), radius * 1.5, 0x9a5cff, 0.7, gy + 0.09);
        this.pending.push({
          t: 0.1,
          fn: () => {
            this.nature?.shockDome(new THREE.Vector3(gp.x, gy + 1.4, gp.z), { radius: radius * 0.8, life: 0.8, colors: [0x9a5cff, 0xfff0ff] });
            this.nature?.dustWave(new THREE.Vector3(gp.x, gy + 0.02, gp.z), { radius: radius * 1.15, height: 3.4, life: 1.9, colors: [0x241c30, 0x4a3a55] });
            this.fx.beam(new THREE.Vector3(gp.x, 36, gp.z), new THREE.Vector3(gp.x, 0.2, gp.z), 0xfff2cc, 1.1);
            this.fx.sparkBurst(ground, { count: 70, color: 0xffe9b0, speed: 19, size: 0.8, life: 1.1, gravity: 8, up: 0.6, spread: 1.4 });
            this.fx.pulseRing?.(new THREE.Vector3(gp.x, gy + 0.09, gp.z), radius * 1.15, 0xe6c8ff, 0.6, gy + 0.09);
            this.aoe(ground, radius, dmg, { knock: 'void' });
            this.destruction?.blast({ x: gp.x, y: gy, z: gp.z }, radius, astra, { scale: 1.2 + scale * 0.3 });
            this.destruction?.debrisRain?.(gp.x, gy, gp.z, 22 + (this._bhEaten || 0), { power: 1.0 + scale * 0.35, radius: radius * 0.4 });
            this.env?.react?.(gp.x, gp.z, radius * 0.85, { scorch: 0.75, flatten: 0.9, ember: 0.3 });
            this.fx.flash(0xfff0c8, 0.32);
            this._light(0x9a5cff, 44, 22, { x: gp.x, y: gy + 2.0, z: gp.z }, 1.1);
            this.player.camShake = Math.max(this.player.camShake, 1.2);
            this.fx.hitStopPulse?.(0.07);
            this.onBigBlast?.();
          },
        });
      },
    });
    this.fx.flash(0x6a4a9a, 0.14);
    this.hud?.toast?.(astra.name, 'A black hole opens in the sky…', 1400);
  }

  // ---- 9 Rudrastra: a real storm — cloud deck, rain, telegraphed strikes
  _rudra(astra, mode, combo, q) {
    const gp = this.targetPoint();
    const n = mode === 'hold' ? 7 : 3;
    const dur = mode === 'hold' ? 2.8 : 1.7;
    const radius = mode === 'hold' ? 5.2 : 4.2;
    const dmg = mode === 'hold' ? 24 + q * 8 : 22;
    const spread = mode === 'hold' ? 10 : 7;
    if (this.storm) {
      // a second storm feeds the running one instead of cutting it short
      this.storm.left += n;
      this.storm.strikes += n;
      this.storm.dmg = Math.max(this.storm.dmg, dmg);
      this.storm.spread = Math.max(this.storm.spread, spread);
      this.stormT = Math.max(this.stormT, dur + 0.9);
      this.hud?.toast?.(astra.name, `The storm swells: +${n} strikes`, 1300);
      return;
    }
    this.storm = { astra, center: gp.clone(), strikes: n, left: n, gap: dur / n, next: 0.12, radius, spread, dmg };
    this.stormT = dur + 0.9;
    this.env?.setSky?.({ storm: 1, tintAmt: 0.62, tint: 0x3a4a72 });
    this.audio?.attack({ type: 'thunder', astra: 'rudra', position: gp, power: 1.1, delay: 0.1 });
    this.audio?.ambient?.('wind', 0.8);
    this.fx.flash(0x8fa8d8, 0.12);
    this.fx.grade?.(0xff5a3a, 0.22);
    this.nature?.cloudDeck(new THREE.Vector3(gp.x, 0, gp.z), { radius: spread * 1.5, y: 24, life: dur + 1.0, color: 0x1c2233 });
    this.nature?.rainVeil(new THREE.Vector3(gp.x, 0, gp.z), { radius: spread * 1.2, height: 23, life: dur + 0.8 });
    this.fx?.groundTelegraph?.(gp, spread * 0.9, astra.color, dur);
    this.hud?.toast?.(astra.name, mode === 'hold' ? 'Great storm: 7 strikes' : 'Storm rises: 3 strikes', 1500);
  }

  _updateStorm(dt, enemies) {
    const s = this.storm;
    if (s) this.audio?.ambient?.('wind', 0.55 + 0.25 * Math.min(1, (s.left || 0) / 3));
    if (!s) return;
    this.stormT -= dt;
    this.env?.setSky?.({ storm: 1, tintAmt: 0.62, tint: 0x3a4a72 });
    s.next -= dt;
    if (s.left > 0 && s.next <= 0) {
      s.next = s.gap * (0.75 + Math.random() * 0.5);
      s.left--;
      // pick a spot inside the storm circle, biased toward a living foe
      let px = s.center.x + (Math.random() - 0.5) * 2 * s.spread * 0.8;
      let pz = s.center.z + (Math.random() - 0.5) * 2 * s.spread * 0.8;
      const near = enemies.filter((e) => !e.dead && Math.hypot(e.pos.x - s.center.x, e.pos.z - s.center.z) < 16);
      if (near.length && Math.random() < 0.75) {
        const e = near[(Math.random() * near.length) | 0];
        px = e.pos.x + (Math.random() - 0.5) * 2.4; pz = e.pos.z + (Math.random() - 0.5) * 2.4;
      }
      const x = clamp(px, -46, 46), z = clamp(pz, -46, 46);
      const gy = terrainHeight(x, z);
      const ground = new THREE.Vector3(x, gy, z);
      // telegraph: a warning ring appears for a beat before the strike lands
      this.fx?.groundTelegraph?.(ground, s.radius * 0.7, 0xffb0a0, 0.3);
      this.pending.push({
        t: 0.28,
        fn: () => {
          this.fx.lightning([new THREE.Vector3(x + (Math.random() - 0.5) * 5, 24, z + (Math.random() - 0.5) * 5), new THREE.Vector3(x, 10 + Math.random() * 4, z), new THREE.Vector3(x, 0.4, z)], s.astra);
          this.audio?.attack({ type: 'impact', astra: 'rudra', position: ground });
          this.audio?.attack({ type: 'thunder', astra: 'rudra', position: ground, delay: 0.2 });
          this.nature?.shockDome(new THREE.Vector3(x, gy + 0.9, z), { radius: 3.4, life: 0.45, colors: [0xff4a3a, 0xffd0b0] });
          this.fx.sparkBurst(ground, { count: 30, color: 0xffb199, speed: 13, size: 0.6, life: 0.8, gravity: 10, up: 0.6 });
          this.fx.dustBurst({ x, y: gy + 0.3, z }, { count: 12, color: 0x4a4238, speed: 6, size: 2.8, life: 1.6, up: 0.3 });
          this.fx.pulseRing?.(new THREE.Vector3(x, gy + 0.08, z), s.radius * 1.1, 0xffb0a0, 0.4, gy + 0.08);
          this.nature?.vajraMark(new THREE.Vector3(x, gy, z), { size: 2.0, color: 0xffd0c0, life: 0.35 });
          this._light(0xffb0a0, 22, 14, { x, y: gy + 1.6, z }, 0.55);
          this.aoe(ground, s.radius, s.dmg, { knock: 'lightning', stagger: 0.14 });
          this.destruction?.blast({ x, y: gy, z }, s.radius * 0.9, s.astra, { scale: 0.7 });
          this.fx.grade?.(0xff6a4a, 0.14, { ca: 0.18 });
          this.fx.hitStopPulse?.(0.03);
          this.player.camShake = Math.max(this.player.camShake, 0.55);
        },
      });
    }
    if (this.stormT <= 0 && s.left <= 0) {
      this.storm = null;
      this.pending.push({ t: 0.2, fn: () => { if (!this.blackHoles.holes.length) this.env?.setSky?.({ storm: 0, tintAmt: 0 }); this.audio?.ambient?.('wind', 0); } });
    }
  }

  /** Shared geometry + materials for the Anjalika arrow (built once, reused). */
  _anjAssets() {
    if (this._anj) return this._anj;
    this._anj = {
      gold: new THREE.MeshStandardMaterial({ color: 0xffc94a, emissive: 0xff9a2a, emissiveIntensity: 2.2, roughness: 0.3, metalness: 0.7 }),
      flame: new THREE.MeshStandardMaterial({ color: 0xff6a1e, emissive: 0xff7a2a, emissiveIntensity: 2.6, roughness: 0.5, side: THREE.DoubleSide }),
      flame2: new THREE.MeshStandardMaterial({ color: 0xffe6a0, emissive: 0xffd070, emissiveIntensity: 2.4, roughness: 0.5, side: THREE.DoubleSide }),
      dark: new THREE.MeshStandardMaterial({ color: 0x3a1e0c, emissive: 0x8a3a0a, emissiveIntensity: 0.8, roughness: 0.5 }),
      shaftGeo: new THREE.CylinderGeometry(0.075, 0.075, 3.4, 10),
      headGeo: new THREE.ConeGeometry(0.26, 1.25, 6),
      collarGeo: new THREE.TorusGeometry(0.2, 0.06, 8, 16),
    };
    return this._anj;
  }

  // ---- 0 Anjalika: giant six-winged flaming arrow, executes the spent
  _anjalika(astra, mode, combo, q) {
    const target = this.getAim().clone();
    const origin = this.player.muzzle();
    const dir = target.clone().sub(origin).normalize();
    const scale = mode === 'hold' ? 1.25 + q * 0.35 : 1;
    const g = new THREE.Group();
    const { gold, flame, flame2, dark, shaftGeo, headGeo, collarGeo } = this._anjAssets();
    const shaft = new THREE.Mesh(shaftGeo, dark);
    shaft.rotation.x = Math.PI / 2; shaft.position.z = 0.4; g.add(shaft);
    const head = new THREE.Mesh(headGeo, gold);
    head.rotation.x = Math.PI / 2; head.position.z = 2.65; g.add(head);
    const collar = new THREE.Mesh(collarGeo, gold);
    collar.position.z = 2.0; g.add(collar);
    for (let side = -1; side <= 1; side += 2) {
      for (let k = 0; k < 3; k++) {
        const w = new THREE.Mesh(k < 2 ? this._featherGeo : this._featherGeo2, k === 1 ? flame : flame2);
        w.rotation.order = 'YXZ';
        w.position.set(side * (0.18 + k * 0.14), 0.1 + k * 0.1, 0.3 - k * 0.55);
        w.rotation.y = side * (Math.PI / 2);
        w.rotation.z = side * (-0.35 - k * 0.42);
        w.rotation.x = -0.5 - k * 0.2;
        w.scale.setScalar(1.45 - k * 0.12);
        g.add(w);
        const w2 = w.clone();
        w2.position.y = -w.position.y;
        w2.rotation.x = -w.rotation.x - 0.1;
        g.add(w2);
      }
    }
    g.scale.setScalar(scale);
    g.position.copy(origin);
    g.lookAt(target);
    this.scene.add(g);
    this.fx?._acquireLight?.(0xffb040, 34 * scale, 16 * scale, origin.x, origin.y + 0.4, origin.z, 0.85);
    const flightSound = this.audio?.attack({ type: 'flight', astra: 'anjalika', position: origin });
    // execute rule: the arrow finishes a spent foe
    const mark = this._nearestFoe(target.x, target.z, 3.2);
    this.flying.push({
      sound: flightSound,
      group: g, pos: origin.clone(), dir, speed: 92, travelled: 0,
      range: origin.distanceTo(target) + 7, // enough to catch a moving mark
      target: target.clone(), astra, scale,
      dmg: 90 * scale + (mode === 'hold' ? 20 : 0), radius: 4.6 * scale,
      trailT: 0, lightT: 0, hitSet: new Set(), mark,
    });
    this.player.camShake = Math.max(this.player.camShake, 0.9);
    this.player.fovPunch = -7;
    this.fx.flash(0xffe0a0, 0.22);
    this.fx.grade?.(0xffd27a, 0.3, { ca: 0.22 });
    this.audio?.attack({ type: 'blade', astra: 'anjalika', position: origin, power: 0.9 });
    const gy0 = terrainHeight(origin.x, origin.z);
    this.fx.pulseRing?.(new THREE.Vector3(origin.x, gy0 + 0.09, origin.z), 5.5 * scale, astra.color, 0.42, gy0 + 0.09);
    this.hud?.toast?.(astra.name, mark && (mark.hp / mark.maxHp) <= 0.35 ? 'The spent foe is marked — Anjalika flies!' : 'The six-winged arrow roars out!', 1400);
  }

  /** Damage multiplier for Anjalika's execute (spent foes die). */
  _executeScale(e) {
    if (!e || e.dead) return 1;
    const frac = (e.hp ?? 1) / Math.max(1, e.maxHp ?? 1);
    if (frac <= 0.15) return 4;
    if (frac <= 0.35) return 2.5;
    return 1;
  }

  _updateFlying(dt, enemies) {
    for (let i = this.flying.length - 1; i >= 0; i--) {
      const a = this.flying[i];
      const step = a.speed * dt;
      a.pos.addScaledVector(a.dir, step);
      a.travelled += step;
      a.group.position.copy(a.pos);
      a.sound?.move(a.pos);
      a.group.rotation.z += dt * 6;
      a.lightT -= dt;
      if (a.lightT <= 0) {
        a.lightT = 0.09;
        this.fx?._acquireLight?.(0xffb040, 22 * a.scale, 13 * a.scale, a.pos.x, a.pos.y, a.pos.z, 0.18);
      }
      a.scorchT = (a.scorchT ?? 0) - dt;
      if (a.scorchT <= 0 && a.pos.y < 7) {
        a.scorchT = 0.045;
        this.fx?.groundScorch?.(a.pos.x, a.pos.z, 1.5 * a.scale, 9);
      }
      a.trailT -= dt;
      if (a.trailT <= 0) {
        a.trailT = 0.018;
        this.fx?.sparkBurst(a.pos, { count: 3, color: 0xffb040, speed: 3, size: 1.4 * a.scale, life: 0.6, gravity: -2, up: 0.3, spread: 0.4 });
        this.fx?.sparkBurst(a.pos, { count: 2, color: 0xfff0c0, speed: 5, size: 0.5, life: 0.4, gravity: 0 });
      }
      // pierce: one hit per foe, no per-frame stacking
      for (const e of enemies) {
        if (!e || e.dead || a.hitSet.has(e)) continue;
        if (Math.hypot(e.pos.x - a.pos.x, e.pos.z - a.pos.z) < 1.7 * a.scale) {
          a.hitSet.add(e);
          const mult = this._executeScale(e);
          this.hurt(e, 28 * a.scale * mult, 'anjalika');
          e.hitFlash = 1;
          this.fx?.sparkBurst(new THREE.Vector3(e.pos.x, 1.2, e.pos.z), { count: 16, color: 0xffd070, speed: 9, size: 0.6, life: 0.6, gravity: 6 });
          if (mult > 1) this.hud?.toast?.('ANJALIKA', mult >= 4 ? 'The spent foe is ended!' : 'Execute — the foe was spent', 1200);
        }
      }
      let hit = a.travelled >= a.range;
      if (!hit) {
        for (const e of enemies) {
          if (e && !e.dead && Math.hypot(e.pos.x - a.pos.x, e.pos.z - a.pos.z) < 1.5 * a.scale) hit = true;
        }
      }
      if (hit) {
        const gy = terrainHeight(a.target.x, a.target.z);
        const ground = new THREE.Vector3(a.target.x, gy, a.target.z);
        const astra = a.astra;
        const big = a.scale > 1.05;
        this.nature?.fireBloom(ground, { radius: a.radius * 0.85, height: big ? 11 : 8.5, life: 1.5, power: 1.1 });
        this.fx.beam(new THREE.Vector3(a.target.x, 40, a.target.z), new THREE.Vector3(a.target.x, 0.2, a.target.z), 0xfff2cc, big ? 1.8 : 1.3);
        this.fx.sparkBurst(ground, { count: 90, color: 0xffd070, speed: 22, size: 0.85, life: 1.2, gravity: 9, up: 0.7, spread: 1.5 });
        this.fx.dustBurst({ x: a.target.x, y: gy + 0.4, z: a.target.z }, { count: 26, color: 0x6a5a48, speed: 11, size: 4, life: 2.4, up: 0.35, spread: 2.2 });
        this.nature?.shockDome(new THREE.Vector3(a.target.x, gy + 1.4, a.target.z), { radius: a.radius * 1.0, life: 0.7, colors: [0xffb040, 0xfff6d8] });
        this.nature?.flameColumn(new THREE.Vector3(a.target.x, gy, a.target.z), { radius: a.radius * 0.42, height: 10, life: 1.5 });
        this.fx.pulseRing?.(new THREE.Vector3(a.target.x, gy + 0.09, a.target.z), a.radius * 1.4, 0xffd070, 0.6, gy + 0.09);
        this.audio?.attack({ type: 'impact', astra: 'anjalika', position: ground, power: big ? 1.3 : 1.0 });
        this.aoe(ground, a.radius, a.dmg, { knock: 'light' });
        this.destruction?.blast({ x: a.target.x, y: gy, z: a.target.z }, a.radius * 1.15, astra, { scale: big ? 1.5 : 1.2 });
        this.fx.flash(0xffe8b0, 0.42);
        this.fx.slowMoPulse?.(0.35, 0.4);
        this.player.camShake = Math.max(this.player.camShake, 1.4);
        this.fx.grade?.(0xffc060, 0.28, { haze: 0.5 });
        this.fx.hitStopPulse?.(0.075);
        this.onBigBlast?.();
        a.sound?.stop();
        this.scene.remove(a.group);
        this.flying.splice(i, 1);
      }
    }
  }

  // ---- - Pashupatastra: draw a line, release to cut (one use per battle)
  _startDraw() {
    this.drawing = true;
    this.pashupata.begin();
    this.pashupata.addPoint(this.groundPoint());
    this.player.startSwing(1.4);
  }

  _endDraw() {
    this.drawing = false;
    this.player.charge = 0;
    const pts = this.pashupata.end();
    if (!pts || pts.length < 2) {
      this.pashupata.clear();
      return;
    }
    this.pashupataUsed = true;
    const astra = ASTRAS.find((a) => a.id === 'pashupata');
    this.onCast?.(astra);
    this.onCastSync?.(astra, 'draw', 1, 0, pts);
    this._cutLine(pts);
  }

  /** Shortest 3D distance from point p to segment a-b. */
  _segDist3(p, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
    const l2 = dx * dx + dy * dy + dz * dz || 1e-6;
    let t = ((p.x - a.x) * dx + (p.y - a.y) * dy + (p.z - a.z) * dz) / l2;
    t = clamp(t, 0, 1);
    const cx = a.x + dx * t, cy = a.y + dy * t, cz = a.z + dz * t;
    return Math.hypot(p.x - cx, p.y - cy, p.z - cz);
  }

  _cutLine(pts) {
    const astra = ASTRAS.find((a) => a.id === 'pashupata');
    const len = this.pashupata.len;
    const power = clamp(0.8 + len / 30, 0.8, 1.4);
    const enemies = this.getEnemies().filter((e) => e && !e.dead);
    const _p = new THREE.Vector3();
    // arc length at each point, so the damage wave travels along the cut
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + pts[i].distanceTo(pts[i - 1]));
    const WAVE_SPEED = 55; // m/s
    const timeAt = (idx) => cum[idx] / WAVE_SPEED;
    const nearestIdx = (x, y, z) => {
      _p.set(x, y, z);
      let m = 1e9, mi = 0;
      for (let i = 0; i < pts.length - 1; i++) {
        const d = this._segDist3(_p, pts[i], pts[i + 1]);
        if (d < m) { m = d; mi = i; }
      }
      return [m, mi];
    };
    let cutFoes = 0, cutArrows = 0, cutSnakes = 0, cutBuildings = 0, cutGround = 0;
    const hitRadius = 1.7;

    // 1) foes: body in 3D (chest height), wave-delayed
    for (const e of enemies) {
      const [dmin, mi] = nearestIdx(e.pos.x, 1.15, e.pos.z);
      if (dmin < hitRadius) {
        cutFoes++;
        this.pending.push({
          t: timeAt(mi),
          fn: () => {
            if (!e || e.dead) return;
            this.hurt(e, 120 * power * (1 - 0.25 * dmin / hitRadius), 'pashupata');
            e.hitFlash = 1;
            e.stunT = Math.max(e.stunT, 0.6);
            const bp = new THREE.Vector3(e.pos.x, 1.3, e.pos.z);
            this.fx.sparkBurst(bp, { count: 26, color: 0xcfe0ff, speed: 10, size: 0.65, life: 0.8, gravity: 4, up: 0.6 });
            this.fx.sparkBurst(bp, { count: 12, color: 0xfff0d8, speed: 14, size: 0.5, life: 0.5, gravity: 6 });
            this.fx.impact?.('flesh', bp, null, { scale: 1.1 });
            this.fx.slowMoPulse?.(0.18, 0.5);
          },
        });
      }
    }

    // 2) flying projectiles are slashed out of the air
    if (this.arrows) {
      const lists = [this.arrows.arrows || [], this.arrows.bossArrows || []];
      for (const list of lists) {
        for (const a of list) {
          if (!a || a.dead) continue;
          if (nearestIdx(a.pos.x, a.pos.y, a.pos.z)[0] < 2.0) {
            if (a.kill) a.kill(); else a.dead = true;
            this.fx.sparkBurst(new THREE.Vector3(a.pos.x, a.pos.y, a.pos.z), { count: 16, color: 0xffe0a0, speed: 8, size: 0.6, life: 0.6, gravity: 8 });
            this.fx.sparkBurst(new THREE.Vector3(a.pos.x, a.pos.y, a.pos.z), { count: 10, color: 0xcfe0ff, speed: 6, size: 0.55, life: 0.5, gravity: 3 });
            cutArrows++;
          }
        }
      }
    }

    // 3) serpents on the path are cut down
    for (const s of [...this.snakes.snakes]) {
      if (nearestIdx(s.pos.x, s.pos.y + 0.15, s.pos.z)[0] < 1.5) {
        if (this.snakes.cut(s)) cutSnakes++;
      }
    }

    // 3b) your own flying arrows of light are cut down mid-flight too
    for (let i = this.flying.length - 1; i >= 0; i--) {
      const fl = this.flying[i];
      if (nearestIdx(fl.pos.x, fl.pos.y, fl.pos.z)[0] < 2.6) {
        fl.sound?.stop();
        this.scene.remove(fl.group);
        this.fx.sparkBurst(fl.pos, { count: 20, color: 0xffe0a0, speed: 9, size: 0.6, life: 0.7, gravity: 3 });
        this.fx.sparkBurst(fl.pos, { count: 12, color: 0xcfe0ff, speed: 7, size: 0.55, life: 0.6, gravity: 2 });
        this.flying.splice(i, 1);
        cutArrows++;
      }
    }

    // 4) loose rubble and debris caught in the stroke are blasted away
    if (this.destruction?.frags) {
      for (const f of this.destruction.frags) {
        if (!f.active) continue;
        if (nearestIdx(f.pos.x, f.pos.y, f.pos.z)[0] < 2.0) {
          f.sleeping = false;
          f.vel.y += 6; f.vel.x += (Math.random() - 0.5) * 8; f.vel.z += (Math.random() - 0.5) * 8;
        }
      }
    }

    // 5) buildings on the stroke are cut apart as the blade wave reaches them
    if (this.destruction) {
      for (const b of this.destruction.buildings) {
        if (b.destroyed) continue;
        const [d, mi] = nearestIdx(b.x, b.gy + b.height * 0.45, b.z);
        if (d < b.radius + 1.6) {
          cutBuildings++;
          this.pending.push({
            t: timeAt(mi),
            fn: () => this.destruction.blast({ x: b.x, y: b.gy, z: b.z }, b.radius + 1.4, astra, { scale: 1.1 * power }),
          });
        }
      }
      // 6) the ground under the stroke is torn into craters as the wave passes
      let acc = 0, n = 0;
      for (let i = 1; i < pts.length && n < 9; i++) {
        const prev = pts[i - 1], p = pts[i];
        const segLen = p.distanceTo(prev);
        if (Math.min(prev.y, p.y) >= 2.4) continue;
        acc += segLen;
        if (acc >= 2.2) {
          acc = 0; n++; cutGround++;
          const gy = terrainHeight(p.x, p.z);
          const tx = p.x, tz = p.z, tt = timeAt(i);
          this.pending.push({
            t: tt,
            fn: () => this.destruction.blast({ x: tx, y: gy, z: tz }, 3.4 * power, astra, { scale: 0.55 }),
          });
        }
      }
    }

    // --- wave vignette: ash-blue sparks running along the stroke with the wave
    for (let i = 0; i < pts.length; i += 2) {
      const p = pts[i];
      const v = new THREE.Vector3(p.x, p.y + 0.12, p.z);
      this.pending.push({
        t: timeAt(i),
        fn: () => {
          this.fx.sparkBurst(v, { count: 6, color: 0xcfe0ff, speed: 5, size: 0.55, life: 0.75, gravity: 2, up: 0.3 });
          this.fx.sparkBurst(v, { count: 3, color: 0xfff6e6, speed: 9, size: 0.4, life: 0.35, gravity: 0 });
        },
      });
    }
    let glowAcc = 0;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      glowAcc += a.distanceTo(b);
      if (glowAcc < 2.0) continue;
      glowAcc = 0;
      if (Math.min(a.y, b.y) < 2.6) {
        const gy2 = terrainHeight(b.x, b.z);
        const gx = b.x, gz = b.z;
        this.pending.push({ t: timeAt(i), fn: () => this.fx.groundGlow?.(gx, gy2 + 0.07, gz, 3.0 * power, 0x8fa8ff, 1.7) });
      }
    }
    for (const end of [pts[0], pts[pts.length - 1]]) {
      const ey = Math.max(0.1, terrainHeight(end.x, end.z) + 0.08);
      this.fx.pulseRing(new THREE.Vector3(end.x, ey, end.z), 3.4 * power, 0xcfe0ff, 0.6, ey);
      this.nature?.tridentMark(new THREE.Vector3(end.x, ey, end.z), { size: 2.4 * power, color: 0xcfe0ff, life: 0.8 });
    }
    const mid = pts[(pts.length / 2) | 0];
    this.audio?.attack({ type: 'blade', astra: 'pashupata', position: mid, power });
    this.audio?.attack({ type: 'impact', astra: 'pashupata', position: mid, power });
    const my = Math.max(0.1, terrainHeight(mid.x, mid.z) + 0.09);
    this.pending.push({ t: timeAt((pts.length / 2) | 0), fn: () => this.fx.pulseRing(new THREE.Vector3(mid.x, my, mid.z), 6.2 * power, 0x9fb4ff, 0.7, my) });

    this.fx.flash(0xf4f2ea, 0.5);
    this.fx.grade?.(0x8fa8ff, 0.36, { ca: 0.36 });
    this.fx.hitStopPulse?.(0.1);
    this.fx.slowMoPulse?.(0.4, 0.3);
    this.fx.shake?.(1.1);
    this.player.camShake = Math.max(this.player.camShake, 1.5);
    this.player.fovPunch = -6;
    this.player.addKarma?.(8);
    const parts = [];
    if (cutFoes) parts.push(`${cutFoes} foe${cutFoes > 1 ? 's' : ''} cut`);
    if (cutArrows) parts.push(`${cutArrows} shot${cutArrows > 1 ? 's' : ''} slashed`);
    if (cutSnakes) parts.push(`${cutSnakes} serpent${cutSnakes > 1 ? 's' : ''} cut`);
    if (cutBuildings) parts.push(`${cutBuildings} building${cutBuildings > 1 ? 's' : ''} split`);
    if (cutGround) parts.push('earth torn');
    this.hud?.toast?.('PASHUPATASTRA', parts.length ? `${len.toFixed(1)} m slash · ${parts.join(' · ')} · spent for this battle` : `The line cuts the air (${len.toFixed(1)} m) · spent for this battle`, 1900);
  }

  // ---- = Brahmashira: 5 voids, black sky that fades back, all burst on the mark
  _brahmashira(astra, mode, combo, q) {
    const gp = this.targetPoint();
    const gy = terrainHeight(gp.x, gp.z);
    const target = new THREE.Vector3(gp.x, gy, gp.z);
    const power = mode === 'hold' ? 0.5 + q * 0.5 : 0;
    this.env?.setSky?.({ dark: 0.75, storm: 1, tintAmt: 0.85, tint: 0x1a0a16 });
    this.env?.setStars?.(1);
    this.fx.flash(0x3a1a4a, 0.2);
    this.fx.grade?.(0xc86bff, 0.36);
    this.fx?.groundTelegraph?.(gp, 13.5, astra.color, 2.0);
    let left = 5;
    const fadeSky = () => {
      this.env?.setSky?.({ dark: 0.4, storm: 1, tintAmt: 0.5, tint: 0x2a1a2e });
      this.pending.push({ t: 0.45, fn: () => { this.env?.setSky?.({ dark: 0.15, storm: 0.6, tintAmt: 0.25, tint: 0x3a3a4e }); this.env?.setStars?.(0); } });
      this.pending.push({ t: 1.0, fn: () => { this.env?.setSky?.({ dark: 0, storm: 0, tintAmt: 0 }); } });
    };
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2 + 0.4;
      const r = 7.5;
      const pos = new THREE.Vector3(
        clamp(gp.x + Math.cos(a) * r, -60, 60),
        15 + (k % 2) * 4.5,
        clamp(gp.z + Math.sin(a) * r, -60, 60),
      );
      const color = k % 2 ? 0xff8a5c : 0xc86bff;
      this.blackHoles.open(pos, {
        astraId: 'brahmashira', quiet: k > 0,
        scale: 0.95 + (k === 0 ? 0.35 : 0) + power * 0.25,
        life: 1.55 + k * 0.16 + power * 0.4,
        color,
        onBurst: (h) => {
          left--;
          const off = new THREE.Vector3((Math.random() - 0.5) * 4.5, 0, (Math.random() - 0.5) * 4.5);
          const p = new THREE.Vector3(target.x + off.x, gy, target.z + off.z);
          const px = p.x, pz = p.z;
          // pull foes toward the mark with every collapsing rift
          for (const e of this.getEnemies()) {
            if (!e || e.dead || !e.knock) continue;
            const dx = target.x - e.pos.x, dz = target.z - e.pos.z;
            const d = Math.hypot(dx, dz);
            if (d > 0.6 && d < 20) { const push = 3 + k * 0.8; e.knock.x += (dx / d) * push; e.knock.z += (dz / d) * push; }
          }
          this.nature?.dustWave(new THREE.Vector3(px, gy + 0.02, pz), { radius: 6.5, height: 2.4, life: 1.5, colors: [0x241c30, 0x4a3a55] });
          this.fx.sparkBurst({ x: px, y: gy + 0.5, z: pz }, { count: 48, color, speed: 17, size: 0.8, life: 1.0, gravity: 6, up: 0.6, spread: 1.4 });
          this.fx.dustBurst({ x: px, y: gy + 0.3, z: pz }, { count: 18, color: 0x3a2a36, speed: 9, size: 3.6, life: 2.2, up: 0.4, spread: 2 });
          this.fx.pulseRing?.(new THREE.Vector3(px, gy + 0.09, pz), 7.5, color, 0.5, gy + 0.09);
          this.audio?.attack({ type: 'impact', astra: 'brahmashira', position: { x: px, y: gy + 0.4, z: pz }, power: 0.85, light: left > 0 });
          this.aoe(target, 10.5, 21 + power * 8, { knock: 'void' });
          this.destruction?.blast({ x: px, y: gy, z: pz }, 8.5, astra, { scale: 0.95 + power * 0.25 });
          this.destruction?.debrisRain?.(px, gy, pz, 8 + (h.eaten || 0), { power: 0.85, radius: 5 });
          this.player.camShake = Math.max(this.player.camShake, 1.1);
          if (left <= 0) {
            // final detonation on the mark
            this.fx.beam(new THREE.Vector3(target.x, 44, target.z), new THREE.Vector3(target.x, 0.2, target.z), 0xffd0b0, 1.8);
            this.nature?.shockDome(new THREE.Vector3(target.x, gy + 1.6, target.z), { radius: 11 + power * 2, life: 0.9, colors: [0xc86bff, 0xffe0c8] });
            this.nature?.dustWave(new THREE.Vector3(target.x, gy + 0.02, target.z), { radius: 16 + power * 3, height: 4.2, life: 2.4, colors: [0x241c30, 0x584a66] });
            this.nature?.fireBloom(target, { radius: 4.5, height: 15, life: 1.8, power: 1.4, colors: [0x5a2a8a] });
            this.fx.sparkBurst(target, { count: 110, color: 0xffb080, speed: 24, size: 0.9, life: 1.3, gravity: 8, up: 0.7, spread: 1.6 });
            this.fx.pulseRing?.(new THREE.Vector3(target.x, gy + 0.09, target.z), 18, 0xe0c8ff, 0.8, gy + 0.09);
            this.audio?.attack({ type: 'impact', astra: 'brahmashira', position: target, power: 1.5 });
            this.aoe(target, 13.5, 44 + power * 22, { knock: 'void' });
            this.destruction?.blast({ x: target.x, y: gy, z: target.z }, 13 + power * 3, astra, { scale: 1.4 + power * 0.3 });
            this.destruction?.debrisRain?.(target.x, gy, target.z, 34, { power: 1.35 + power * 0.3, radius: 7 });
            this.env?.react?.(target.x, target.z, 13, { scorch: 0.85, flatten: 1, ember: 0.4 });
            this.fx.flash(0xffd8c0, 0.4);
            this.fx.slowMoPulse?.(0.45, 0.35);
            fadeSky();
            this.fx.hitStopPulse?.(0.1);
            this.onBigBlast?.();
            this.player.camShake = Math.max(this.player.camShake, 1.7);
            // the recoil costs life but can never kill the caster
            const cost = Math.min(14, Math.max(0, (this.player.hp ?? 0) - 5));
            if (cost > 0) this.player.takeDamage(cost);
          }
        },
      });
    }
    // storm arcs from the void ring down onto the mark while it charges
    for (let k = 0; k < 4; k++) {
      this.pending.push({
        t: 0.25 + k * 0.3,
        fn: () => {
          const a = Math.random() * Math.PI * 2;
          const sx = target.x + Math.cos(a) * 7.5, sz = target.z + Math.sin(a) * 7.5;
          this.fx.lightning([
            new THREE.Vector3(sx, 16 + Math.random() * 4, sz),
            new THREE.Vector3(target.x + (Math.random() - 0.5) * 3, gy + 0.4, target.z + (Math.random() - 0.5) * 3),
          ], astra);
        },
      });
    }
    this.player.camShake = Math.max(this.player.camShake, 1.0);
    this.hud?.toast?.(astra.name, 'The sky turns black — five voids open', 1800);
  }

  /** Status ticks: venom, lingering burn, wet timer, root timer. */
  tickVenom(dt) {
    for (const f of this.getEnemies()) {
      if (!f || f.dead) continue;
      if (f.venomT > 0) {
        f.venomT -= dt;
        this.hurt(f, (f.venomDps || 0) * dt, 'venom');
        if (Math.random() < dt * 5 && this.fx) {
          this.fx.sparkBurst({ x: f.pos.x, y: 1.2, z: f.pos.z }, { count: 2, color: 0x8cff6a, speed: 1.5, size: 0.4, life: 0.7, gravity: -1.5, up: 0.8 });
        }
      }
      if (f.burnT > 0 && (f.burnDps || 0) > 0) {
        f.burnT -= dt;
        if ((f.wetT || 0) <= 0) {
          this.hurt(f, f.burnDps * dt, 'burn');
          if (Math.random() < dt * 6 && this.fx) {
            this.fx.sparkBurst({ x: f.pos.x, y: 1.1, z: f.pos.z }, { count: 2, color: 0xff8a2a, speed: 1.4, size: 0.45, life: 0.6, gravity: -2.5, up: 0.9 });
          }
        }
      }
      if (f.wetT > 0) f.wetT -= dt;
    }
  }
}
