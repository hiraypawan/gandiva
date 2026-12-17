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

/** Short guide text shown in the HUD for the selected astra. */
export const POWER_INFO = {
  agni: { click: 'Fire burst at the mark. It spreads through grass and houses.', combo: 'Faster clicks throw bigger waves of flame.', hold: 'Meteor: a pillar of fire that burns a wide ring.' },
  varuna: { click: 'Water burst: puts out fire and leaves wet ground.', combo: 'More water, wider puddle.', hold: 'Tidal wave: floods a big ring and stuns foes.' },
  vayu: { click: 'Wind feeds fire: more oxygen, fire leaps and grows.', combo: 'Click 3 times quickly: gale blows fire out and dries water.', hold: 'Held gust: big quench and dry.' },
  naga: { click: 'Serpents swarm and hunt foes for 5 s. Cast at your feet to guard you.', combo: 'More snakes (up to 20 live).', hold: 'A big swarm of snakes.' },
  gandharva: { click: 'Illusion clones run at foes and draw their arrows.', combo: 'More clones (up to 12 live).', hold: 'Many clones + a burst of speed.' },
  sammohana: { click: 'Freezes every foe in the ring for 2 s.', combo: 'Wider ring, longer freeze.', hold: 'Huge ring, 2.6 s freeze.' },
  indra: { click: 'Sky thunder strikes the mark on every click.', combo: 'Each click calls its own bolt.', hold: 'Black thunder cloud: one huge bolt at the crosshair.' },
  brahma: { click: 'A black hole opens in the sky, then bursts on the mark.', combo: '—', hold: 'Bigger hole, longer charge, bigger blast.' },
  rudra: { click: 'Storm rises: 3 lightning strikes on the field.', combo: '—', hold: 'Long storm: 7 strikes over a wide field.' },
  anjalika: { click: 'A giant six-winged flaming arrow roars out at blazing speed.', combo: '—', hold: 'Giant arrow at full power.' },
  pashupata: { click: 'Hold LMB and drag the aim to paint a line in the air or on the ground. Release slashes all along it: foes, arrows, serpents, buildings, land.', combo: '—', hold: 'The line reaches 18 m. Time slows while you draw. Look up to draw in the air.' },
  brahmashira: { click: 'Sky turns black. 5 black holes open, then all burst on the mark.', combo: '—', hold: 'Stronger burst (it still costs you 14 life).' },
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
    getEnemies, getAim, isSnapped, aoe, hurt, melee, onCast, onBigBlast,
  }) {
    this.scene = scene; this.camera = camera; this.player = player; this.fx = fx;
    this.audio = audio; this.hud = hud; this.env = env; this.destruction = destruction;
    this.arrows = arrows; this.nature = nature || null;
    this.elements = elements; this.snakes = snakes; this.clones = clones;
    this.blackHoles = blackHoles; this.pashupata = pashupata;
    this.getEnemies = getEnemies; this.getAim = getAim; this.isSnapped = isSnapped;
    this.aoe = aoe; this.hurt = hurt; this.melee = melee;
    this.onCast = onCast || null;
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
    this.selected = -1;
    this.holding = false; this.charging = false; this.chargeVal = 0;
    this.player.charge = 0;
    this.combo = 0; this.comboAge = 9;
    this.drawing = false;
    this.speedT = 0; this.confuseT = 0;
    this.storm = null; this.stormT = 0;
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
    for (const e of this.getEnemies()) { e.stunT = 0; e.venomT = 0; e.venomDps = 0; }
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
            this.audio?.sfx?.('charge');
          }
          this.chargeVal = clamp((this.holdT - HOLD_T) / CHARGE_T, 0, 1);
          player.charge = 0.35 + this.chargeVal * 0.65;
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
      const fp = this.freePoint();
      if (this.pashupata.addPoint(fp)) {
        this.drawPts = this.pashupata.points.length;
        if (Math.random() < 0.6) this.audio?.sfx?.('slash', { gain: 0.16 });
      }
      player.charge = clamp(0.35 + this.pashupata.len / 18 * 0.65, 0, 1);
      this.fx?.slowMoPulse?.(0.2, 0.55);
      if (!this._drawTick || time - this._drawTick > 0.38) {
        this._drawTick = time;
        this.audio?.sfx?.('pashupataHum', { gain: 0.55 });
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

    // ---- vision: blur while drawing, dark while a black hole is open
    const dark = clamp(this.blackHoles._dark * 0.85, 0, 1);
    const blur = this.drawing ? 0.3 : (this.charging ? 0.06 * this.chargeVal : 0);
    this.fx?.renderer?.setVision?.(blur, dark + (this.drawing ? 0.08 : 0));

    // ---- guide ring on the ground under the crosshair
    const showGuide = !player.dead && (this.selected >= 0 || player.focused);
    if (showGuide) {
      const gp = this.drawing ? this.pashupata.points[this.pashupata.points.length - 1] || this.freePoint() : this.targetPoint();
      this.guide.visible = true; this.dot.visible = true;
      const gy = gp.y < 1.2 ? terrainHeight(gp.x, gp.z) + 0.09 : gp.y;
      this.guide.position.set(gp.x, gy, gp.z);
      this.dot.position.set(gp.x, gy + 0.03, gp.z);
      const baseR = this.drawing ? 0.75 : (astra && !this.drawing ? Math.min(6.5, 1.6 + (astra.radius ?? 4) * 0.34) : 1.3);
      const ch = this.charging ? 0.85 + this.chargeVal * 0.4 : 1;
      this.guide.scale.setScalar(baseR * ch * (1 + 0.04 * Math.sin(time * 6)));
      this.guideMat.opacity = this.charging ? 0.55 + 0.3 * this.chargeVal : 0.42 + 0.14 * Math.sin(time * 5);
      this.guideMat.color.set(astra ? astra.color : 0xffcc66);
      this.dot.scale.setScalar(this.charging ? 1 + this.chargeVal * 0.8 : 1);
    } else if (this.guide.visible) {
      this.guide.visible = false; this.dot.visible = false;
    }
  }

  // ---------------------------------------------------------------- gesture
  _press(astra) {
    const p = this.player;
    this.holding = true; this.holdT = 0; this.charging = false; this.chargeVal = 0; p.charge = 0;
    if (astra && astra.id === 'pashupata') {
      this.drawing = true;
      this.pashupata.begin();
      const first = this.freePoint();
      this.pashupata.addPoint(first);
      this.drawPts = 1;
      p.startSwing(0.6, 'slash');
      // mark where the stroke begins with a brief purple ring
      const fy = Math.max(0.1, terrainHeight(first.x, first.z) + 0.09);
      this.fx?.pulseRing?.(new THREE.Vector3(first.x, fy, first.z), 2.6, 0x9d6bff, 0.45, fy);
      this.audio?.sfx?.('pashupataDraw');
      this.hud?.toast?.('PASHUPATASTRA', 'Move the aim to draw in the air or on the land. Release to cut.', 1700);
      return;
    }
    if (!astra) {
      // plain stick: the heavy swing hits 0.15 s in, like before
      this._meleePending = 0.15;
      p.startSwing(0.46, 'swing');
      this.audio?.sfx?.('arrowWhoosh');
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
    if (pts && pts.length >= 2) { this.onCast?.(ASTRAS.find((x) => x.id === 'pashupata')); this._cutLine(pts); }
    else this.pashupata.clear();
  }

  // ---------------------------------------------------------------- casting
  _cast(astra, mode, combo, q) {
    const p = this.player;
    p.pulseGada?.(mode === 'hold' ? 1.4 : 1);
    this.audio?.sfx?.('astraCast', { gain: 0.7 });
    this.audio?.sfx?.('montra', { gain: 0.6 });
    this.onCast?.(astra);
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
      this.audio?.sfx?.('sizzle');
      this.hud?.toast?.(astra.name, `${doused} patches of fire put out`, 1300);
    }
  }

  // ---- 1 Agneyastra: fire that spreads through grass and houses
  _agni(astra, mode, combo, q) {
    const gp = this.targetPoint();
    const gy = terrainHeight(gp.x, gp.z);
    const x = gp.x, z = gp.z;
    if (mode === 'hold') {
      const scale = 1.3 + q * 0.5;
      const pos = new THREE.Vector3(x, gy + 0.4, z);
      this.fx.beam(new THREE.Vector3(x + 1.5, 36, z - 1), new THREE.Vector3(x, gy + 0.2, z), astra.color2, 1.6);
      this.nature?.flameColumn(new THREE.Vector3(x, gy, z), { radius: 2.4 + q, height: 13 + q * 4, life: 1.9 });
      this.nature?.flameColumn(new THREE.Vector3(x + 1.6, gy, z - 1.2), { radius: 1.3, height: 7, life: 1.4 });
      this.nature?.flameColumn(new THREE.Vector3(x - 1.4, gy, z + 1.3), { radius: 1.2, height: 6, life: 1.3 });
      this.nature?.shockDome(new THREE.Vector3(x, gy + 1.2, z), { radius: 5 + q * 1.5, life: 0.65, colors: [0xff5a1a, 0xffe6a0] });
      this._burst(pos, astra, scale, true);
      this.fx.sparkBurst(pos, { count: 70, color: 0xffb040, speed: 16, size: 0.9, life: 1.2, gravity: 6, up: 0.6 });
      this.fx.dustBurst({ x, y: gy + 0.3, z }, { count: 18, color: 0x3a2a22, speed: 7, size: 3.2, life: 2.2, up: 0.5 });
      const r = 6.5 + q * 3;
      this.elements.ignite(x, z, r, 1.5 + q * 0.4);
      this.aoe(gp, r, 52 + q * 24);
      this.destruction?.blast({ x, y: gy, z }, r, astra, { scale: 1.1 + q * 0.3 });
      this.fx.groundGlow?.(x, gy + 0.07, z, r * 1.8, 0xff6a1e, 3.8);
      this.audio?.sfx?.('fireCast');
      this.audio?.sfx?.('hitGround');
      this.fx.flash(0xffa040, 0.25);
      this.fx.grade?.(0xff8a3a, 0.34, { haze: 0.9 });
      this.fx.hitStopPulse?.(0.06);
      this.hud?.toast?.(astra.name, 'Meteor strike — the field is burning', 1600);
      return;
    }
    const r = 3.2 + combo * 0.6;
    this.nature?.flameColumn(new THREE.Vector3(x, gy, z), { radius: r * 0.42, height: 4.2 + combo * 1.2, life: 1.25 });
    this._burst(new THREE.Vector3(x, gy + 0.4, z), astra, 0.75 + combo * 0.1);
    this.fx.sparkBurst({ x, y: gy + 0.5, z }, { count: 22 + combo * 8, color: 0xffa030, speed: 9, size: 0.7, life: 0.9, gravity: 5, up: 0.5 });
    const lit = this.elements.ignite(x, z, r, 1.0 + combo * 0.12);
    this.aoe(gp, r, 24 + combo * 8);
    this.destruction?.blast({ x, y: gy, z }, r, astra, { scale: 0.6 + combo * 0.1 });
    this.fx.groundGlow?.(x, gy + 0.07, z, r * 1.7, 0xff6a1e, 2.2);
    this.fx.pulseRing?.(new THREE.Vector3(x, gy + 0.08, z), r * 1.25, 0xffb347, 0.5, gy + 0.08);
    this.audio?.sfx?.('fireCast');
    this.fx.grade?.(0xff8a3a, 0.18 + combo * 0.05, { haze: 0.32 + combo * 0.1 });
    this.hud?.toast?.(astra.name, combo > 1 ? `Fire wave ×${combo} — it spreads through the grass` : 'Fire catches the grass and spreads', 1200);
  }

  // ---- 2 Varunastra: water puts fire out, wet ground, dried by wind
  _varuna(astra, mode, combo, q) {
    const gp = this.targetPoint();
    const gy = terrainHeight(gp.x, gp.z);
    if (mode === 'hold') {
      const r = 9 + q * 3;
      const doused = this.elements.water(gp.x, gp.z, r, 1.5 + q * 0.5);
      this.nature?.waterCrown(new THREE.Vector3(gp.x, gy, gp.z), { radius: r * 1.15, height: 6.5 + q * 2, life: 1.5 });
      this.nature?.waterCrown(new THREE.Vector3(gp.x, gy, gp.z), { radius: r * 0.55, height: 9 + q * 2, life: 1.2, rotY: 1.3 });
      this.fx.pulseRing?.(new THREE.Vector3(gp.x, gy + 0.07, gp.z), r * 1.5, 0x8fd8ff, 0.65, gy + 0.07);
      this._burst(new THREE.Vector3(gp.x, gy + 0.3, gp.z), astra, 1.25 + q * 0.3);
      this.fx.sparkBurst({ x: gp.x, y: gy + 0.6, z: gp.z }, { count: 70, color: 0x8fd8ff, speed: 16, size: 0.8, life: 1.2, gravity: 9, up: 0.8, spread: 1.6 });
      this.fx.dustBurst({ x: gp.x, y: gy + 0.4, z: gp.z }, { count: 26, color: 0x9fd0e8, speed: 9, size: 3.4, life: 2.0, up: 0.5, spread: 2.2 });
      // wave ring: sparks thrown outward in a circle
      for (let k = 0; k < 10; k++) {
        const a = (k / 10) * Math.PI * 2;
        this.fx.sparkBurst({ x: gp.x + Math.cos(a) * r * 0.55, y: gy + 0.4, z: gp.z + Math.sin(a) * r * 0.55 }, { count: 5, color: 0xbfe8ff, speed: 5, size: 0.6, life: 1.0, gravity: 4, up: 0.8 });
      }
      this._aoeStun(gp, r * 0.92, 30 + q * 16, 0.8 + q * 0.4);
      this.audio?.sfx?.('waterCast');
      this._fireDouseNotice(doused, astra);
      this.fx.flash(0x9fdcff, 0.2);
      this.fx.grade?.(0x5fb0ff, 0.28);
      this.hud?.toast?.(astra.name, 'Tidal wave — fire drowned, ground soaked', 1500);
      return;
    }
    const r = 4.6 + combo * 0.8;
    const doused = this.elements.water(gp.x, gp.z, r, 1.0 + combo * 0.15);
    this.nature?.waterCrown(new THREE.Vector3(gp.x, gy, gp.z), { radius: r * 0.95, height: 3.6 + combo * 0.6, life: 1.1 });
    this.fx.pulseRing?.(new THREE.Vector3(gp.x, gy + 0.07, gp.z), r * 1.15, 0x8fd8ff, 0.55, gy + 0.07);
    this._burst(new THREE.Vector3(gp.x, gy + 0.3, gp.z), astra, 0.8);
    this.fx.sparkBurst({ x: gp.x, y: gy + 0.5, z: gp.z }, { count: 24 + combo * 8, color: 0x8fd8ff, speed: 9, size: 0.65, life: 0.9, gravity: 10, up: 0.8, spread: 1.2 });
    this.fx.dustBurst({ x: gp.x, y: gy + 0.3, z: gp.z }, { count: 12, color: 0xa8d8f0, speed: 5, size: 2.6, life: 1.4, up: 0.4 });
    this.aoe(gp, r * 0.85, 18 + combo * 5);
    this.audio?.sfx?.('waterCast');
    this.fx.grade?.(0x5fb0ff, 0.18 + combo * 0.04);
    this._fireDouseNotice(doused, astra);
    if (!doused) this.hud?.toast?.(astra.name, 'Water splashes: wet ground, fire cannot catch here', 1200);
  }

  _aoeStun(center, radius, dmg, stun) {
    for (const f of this.getEnemies()) {
      if (!f || f.dead) continue;
      const d = Math.hypot(f.pos.x - center.x, f.pos.z - center.z);
      if (d > radius) continue;
      this.hurt(f, dmg * (1 - 0.3 * d / radius), 'water');
      f.stunT = Math.max(f.stunT, stun);
      this.fx?.impact?.('flesh', new THREE.Vector3(f.pos.x, 1.2, f.pos.z), null, { scale: 0.7 });
    }
  }

  // ---- 3 Vayavyastra: wind feeds fire, or blows it out and dries water
  _vayu(astra, mode, combo, q) {
    const gp = this.targetPoint();
    const gy = terrainHeight(gp.x, gp.z);
    const quench = mode === 'hold' || combo >= 3;
    if (!quench) {
      const r = 9;
      const res = this.elements.wind(gp.x, gp.z, r, 'stoke', 1 + combo * 0.3);
      this.nature?.windFunnel(new THREE.Vector3(gp.x, gy, gp.z), { radius: 4.2 + combo * 0.5, height: 8 + combo, life: 1.3, colors: [0xffc48a, 0xfff6e0], twist: 2.4, funnel: 0.4 });
      this.fx.dustBurst({ x: gp.x, y: gy + 0.4, z: gp.z }, { count: 16, color: 0xdfeee6, speed: 8, size: 2.4, life: 1.3, up: 0.3, spread: 1.8 });
      this.fx.sparkBurst({ x: gp.x, y: gy + 0.6, z: gp.z }, { count: 22, color: 0xe8fff4, speed: 12, size: 0.5, life: 0.7, gravity: -1, up: 0.4 });
      this.fx.groundGlow?.(gp.x, gy + 0.07, gp.z, r * 1.2, 0xbfe6d9, 1.2);
      this.fx.pulseRing?.(new THREE.Vector3(gp.x, gy + 0.08, gp.z), 5.4, 0xcfeede, 0.45, gy + 0.08);
      this.aoe(gp, 6.5, 14 + combo * 4);
      this.audio?.sfx?.('windCast');
      this.fx.grade?.(0xbfe6d9, 0.14 + combo * 0.03);
      this.hud?.toast?.(astra.name, res.fire ? `Wind feeds the fire (${combo}/3) — click again` : `Wind gathers (${combo}/3) — click 3 times to blow fire out`, 1300);
      return;
    }
    const r = 10 + q * 4;
    const res = this.elements.wind(gp.x, gp.z, r, 'quench', 1.4 + q * 0.8);
    this.nature?.windFunnel(new THREE.Vector3(gp.x, gy, gp.z), { radius: 6.5 + q * 2, height: 15 + q * 4, life: 1.7, twist: 3.2, funnel: 0.55 });
    this.nature?.windFunnel(new THREE.Vector3(gp.x, gy, gp.z), { radius: 4.5, height: 11, life: 1.4, twist: -3.4, funnel: 0.5, colors: [0xbfe6d9, 0xffffff] });
    this.fx.dustBurst({ x: gp.x, y: gy + 0.5, z: gp.z }, { count: 30, color: 0xdfeee6, speed: 13, size: 3.2, life: 1.7, up: 0.4, spread: 2.6 });
    this.fx.dustBurst({ x: gp.x, y: gy + 0.4, z: gp.z }, { count: 14, color: 0x4a4a4a, speed: 6, size: 2.6, life: 1.8, up: 0.9 });
    this.fx.sparkBurst({ x: gp.x, y: gy + 0.6, z: gp.z }, { count: 44, color: 0xffffff, speed: 18, size: 0.55, life: 0.8, gravity: -1, up: 0.4 });
    this.fx.groundGlow?.(gp.x, gy + 0.07, gp.z, r * 1.3, 0xcfeede, 1.4);
    this.aoe(gp, r * 0.85, 22 + q * 10);
    this.audio?.sfx?.('gale');
    this.fx.flash(0xdff4ee, 0.12);
    this.fx.grade?.(0xbfe6d9, 0.24);
    this.fx.hitStopPulse?.(0.04);
    this.hud?.toast?.(astra.name, res.fire ? `Gale blows out ${res.fire} fires` : res.wet ? 'Wind dries the wet ground' : 'Gale sweeps the field', 1400);
  }

  // ---- 4 Nagastra: snake swarm hunts, or guards if cast near you
  _naga(astra, mode, combo, q) {
    const aim = this.targetPoint();
    const p = this.player;
    const nearSelf = Math.hypot(aim.x - p.pos.x, aim.z - p.pos.z) < 5.2;
    const count = mode === 'hold' ? Math.round(10 + q * 8) : 6 + (combo - 1) * 3;
    this.snakes.spawn(p.pos, aim, { count, guard: nearSelf });
    const gy = terrainHeight(p.pos.x, p.pos.z);
    this.fx.sparkBurst({ x: p.pos.x, y: gy + 0.3, z: p.pos.z }, { count: 26, color: 0x6aff8a, speed: 7, size: 0.6, life: 0.8, gravity: 8, up: 0.4, spread: 1.4 });
    this.fx.dustBurst({ x: p.pos.x, y: gy + 0.25, z: p.pos.z }, { count: 10, color: 0x4a3a2a, speed: 4, size: 2.2, life: 1.2, up: 0.2 });
    this.fx.groundGlow?.(p.pos.x, gy + 0.07, p.pos.z, 5, 0x54d16b, 1.2);
    this.fx.pulseRing?.(new THREE.Vector3(p.pos.x, gy + 0.08, p.pos.z), 3.6, 0x54d16b, 0.45, gy + 0.08);
    this.fx.grade?.(0x54d16b, 0.22);
    this.hud?.toast?.(astra.name, nearSelf ? `${count} serpents guard you for 5 s` : `${count} serpents hunt for 5 s`, 1500);
  }

  // ---- 5 Gandharvastra: illusion clones, speed, confusion
  _gandharva(astra, mode, combo, q) {
    const p = this.player;
    const count = mode === 'hold' ? 8 : 4 + (combo - 1) * 2;
    this.clones.spawn(p.pos, count, this.getEnemies());
    this.speedT = 3.5 + (mode === 'hold' ? q * 1.5 : 0);
    this.confuseT = 4.5;
    p.fovPunch = 6;
    this.fx.sparkBurst({ x: p.pos.x, y: 1.3, z: p.pos.z }, { count: 34, color: 0xc58bff, speed: 8, size: 0.7, life: 0.9, gravity: -1, up: 0.7 });
    this.fx.grade?.(0xc58bff, 0.3);
    this.hud?.toast?.(astra.name, `${count} illusion clones — foes see many of you`, 1500);
  }

  // ---- 6 Sammohanastra: 2 s freeze
  _sammohana(astra, mode, combo, q) {
    const gp = this.targetPoint();
    const gy = terrainHeight(gp.x, gp.z);
    const r = mode === 'hold' ? 10 + q * 3 : 7 + combo * 1.1;
    const dur = mode === 'hold' ? 2.6 : 2.0;
    let n = 0;
    for (const f of this.getEnemies()) {
      if (!f || f.dead) continue;
      const d = Math.hypot(f.pos.x - gp.x, f.pos.z - gp.z);
      if (d > r) continue;
      f.stunT = Math.max(f.stunT, dur);
      f.aiming = false;
      this.hurt(f, 7, 'stun');
      this.fx.sparkBurst({ x: f.pos.x, y: 1.4, z: f.pos.z }, { count: 14, color: 0xffd0e6, speed: 4, size: 0.6, life: 1.1, gravity: -1.4, up: 0.9 });
      this.fx.groundGlow?.(f.pos.x, 1.6, f.pos.z, 3.2, 0xffd0e6, dur);
      n++;
    }
    this._burst(new THREE.Vector3(gp.x, gy + 0.35, gp.z), astra, 1.0 + combo * 0.1);
    this.nature?.shockDome(new THREE.Vector3(gp.x, gy + 0.9, gp.z), { radius: r * 0.72, life: 0.7, colors: [0xd070ff, 0xffe6ff] });
    this.fx.groundGlow?.(gp.x, gy + 0.07, gp.z, r * 2.1, 0xffd0e6, dur);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2 + this.time;
      this.fx.sparkBurst({ x: gp.x + Math.cos(a) * r * 0.7, y: gy + 0.5, z: gp.z + Math.sin(a) * r * 0.7 }, { count: 4, color: 0xffe6f2, speed: 2.5, size: 0.55, life: 1.4, gravity: -1, up: 1 });
    }
    this.audio?.sfx?.('stunCast');
    this.fx.grade?.(0xffd0e6, 0.26);
    this.hud?.toast?.(astra.name, n ? `${n} foe${n > 1 ? 's' : ''} frozen for ${dur.toFixed(1)} s` : `Freezing ring: ${dur.toFixed(1)} s`, 1500);
  }

  // ---- 7 Aindrastra: thunder per click, hold = big thunder at crosshair
  _indra(astra, mode, combo, q) {
    const aim = this.getAim();
    const gy = terrainHeight(aim.x, aim.z);
    const ground = new THREE.Vector3(aim.x, gy, aim.z);
    if (mode === 'hold') {
      const r = 8 + q * 3;
      this.fx.lightning([
        new THREE.Vector3(aim.x - 5, 34, aim.z - 3), new THREE.Vector3(aim.x, 14, aim.z),
        new THREE.Vector3(aim.x, 0.4, aim.z),
      ], astra);
      this.fx.lightning([new THREE.Vector3(aim.x + 6, 32, aim.z + 2), new THREE.Vector3(aim.x, 0.4, aim.z)], astra);
      this.fx.beam(new THREE.Vector3(aim.x, 36, aim.z), new THREE.Vector3(aim.x, 0.2, aim.z), astra.color2, 1.8 + q);
      this._burst(new THREE.Vector3(aim.x, gy + 0.5, aim.z), astra, 1.6 + q * 0.4, true);
      this.fx.sparkBurst(ground, { count: 80, color: 0xd8e8ff, speed: 20, size: 0.7, life: 1.0, gravity: 10, up: 0.7, spread: 1.5 });
      this.fx.dustBurst({ x: aim.x, y: gy + 0.3, z: aim.z }, { count: 24, color: 0x8a8474, speed: 9, size: 3.4, life: 2.0, up: 0.3, spread: 2 });
      this.nature?.shockDome(new THREE.Vector3(aim.x, gy + 1.2, aim.z), { radius: r * 0.9, life: 0.8, colors: [0x6a8cff, 0xffffff] });
      this.fx.pulseRing?.(new THREE.Vector3(aim.x, gy + 0.08, aim.z), r * 1.4, 0xbfd4ff, 0.75, gy + 0.08);
      this.aoe(ground, r, 66 + q * 16);
      this.destruction?.blast({ x: aim.x, y: gy, z: aim.z }, r, astra, { scale: 1.2 + q * 0.3 });
      this.env?.setSky?.({ storm: 1, tintAmt: 0.8, tint: 0x28324e });
      this.pending.push({ t: 0.55, fn: () => { if (!this.blackHoles.holes.length && !this.storm) this.env?.setSky?.({ storm: 0, tintAmt: 0 }); } });
      this.fx.flash(0xdfeaff, 0.7);
      this.fx.slowMoPulse?.(0.25, 0.45);
      this.fx.grade?.(0xbfd4ff, 0.32, { ca: 0.45 });
      this.fx.hitStopPulse?.(0.07);
      this.onBigBlast?.();
      this.audio?.sfx?.('bigThunder');
      this.hud?.toast?.(astra.name, 'MAHA THUNDER', 1500);
      return;
    }
    const ox = (Math.random() - 0.5) * 4, oz = (Math.random() - 0.5) * 4;
    this.fx.lightning([new THREE.Vector3(aim.x + ox, 28, aim.z + oz), new THREE.Vector3(aim.x, 0.4, aim.z)], astra);
    this._burst(new THREE.Vector3(aim.x, gy + 0.5, aim.z), astra, 0.85 + combo * 0.08);
    this.nature?.shockDome(new THREE.Vector3(aim.x, gy + 0.8, aim.z), { radius: 4.2 + combo * 0.4, life: 0.55, colors: [0x6a8cff, 0xffffff] });
    this.fx.pulseRing?.(new THREE.Vector3(aim.x, gy + 0.08, aim.z), 7 + combo, 0xbfd4ff, 0.6, gy + 0.08);
    this.fx.groundGlow?.(aim.x, gy + 0.07, aim.z, 4.5, 0x8fb4ff, 0.9);
    this.fx.sparkBurst(ground, { count: 34, color: 0xd8e8ff, speed: 13, size: 0.6, life: 0.7, gravity: 10, up: 0.6 });
    this.aoe(ground, 5.5, 34 + combo * 4);
    this.destruction?.blast({ x: aim.x, y: gy, z: aim.z }, 4.2, astra, { scale: 0.75 });
    this.fx.flash(0xcfdfff, 0.3);
    this.fx.grade?.(0xbfd4ff, 0.18 + combo * 0.04, { ca: 0.22 });
    this.audio?.sfx?.('thunder');
    this.hud?.toast?.(astra.name, combo > 1 ? `Thunder ×${combo}` : 'Thunder falls where you look', 900);
  }

  // ---- 8 Brahmastra: black hole in the sky, then burst on the mark
  _brahma(astra, mode, combo, q) {
    const gp = this.targetPoint();
    const gy = terrainHeight(gp.x, gp.z);
    const scale = mode === 'hold' ? 1.2 + q * 0.35 : 1;
    const life = mode === 'hold' ? 1.4 + q * 0.3 : 1.15;
    const radius = mode === 'hold' ? 12 + q * 3 : 10;
    const dmg = mode === 'hold' ? 82 + q * 18 : 64;
    const ground = new THREE.Vector3(gp.x, gy, gp.z);
    const sky = new THREE.Vector3(gp.x + (Math.random() - 0.5) * 3, 16 + Math.random() * 3, gp.z + (Math.random() - 0.5) * 3);
    this.env?.setSky?.({ storm: 1, tintAmt: 0.85, tint: 0x3a2a55 });
    // telegraph the blast area while the void charges
    this.fx?.groundTelegraph?.(gp, radius, astra.color, life);
    this.fx.grade?.(0xbfa8ff, 0.3);
    this.blackHoles.open(sky, {
      scale, life, color: 0xffe9b0,
      onBurst: (h) => {
        this._burst(new THREE.Vector3(gp.x, gy + 0.5, gp.z), astra, 1.6 + scale * 0.4, true);
        this.fx.beam(new THREE.Vector3(gp.x, 36, gp.z), new THREE.Vector3(gp.x, 0.2, gp.z), 0xfff2cc, 1.8);
        this.fx.sparkBurst(ground, { count: 70, color: 0xffe9b0, speed: 19, size: 0.8, life: 1.1, gravity: 8, up: 0.6, spread: 1.4 });
        this.nature?.shockDome(new THREE.Vector3(gp.x, gy + 1.4, gp.z), { radius: radius * 0.85, life: 0.85, colors: [0x9a5cff, 0xffffff] });
        this.aoe(ground, radius, dmg);
        this.destruction?.blast({ x: gp.x, y: gy, z: gp.z }, radius, astra, { scale: 1.2 + scale * 0.3 });
        // everything the void swallowed is spat back out and rains onto the ground
        this.destruction?.debrisRain?.(gp.x, gy, gp.z, 22 + (h.eaten || 0), { power: 1.0 + scale * 0.35, radius: radius * 0.4 });
        this.env?.react?.(gp.x, gp.z, radius * 0.85, { scorch: 0.75, flatten: 0.9, ember: 0.3 });
        this.fx.flash(0xfff0c8, 0.45);
        this.audio?.sfx?.('gong');
        this.audio?.sfx?.('bigThunder', { gain: 0.7 });
        this.player.camShake = Math.max(this.player.camShake, 1.2);
        this.fx.hitStopPulse?.(0.07);
        this.onBigBlast?.();
      },
    });
    this.audio?.sfx?.('brahmastra');
    this.audio?.sfx?.('blackhole');
    this.fx.flash(0x6a4a9a, 0.18);
    this.hud?.toast?.(astra.name, 'A black hole opens in the sky…', 1400);
  }

  // ---- 9 Rudrastra: storm with lightning strikes
  _rudra(astra, mode, combo, q) {
    const gp = this.targetPoint();
    const n = mode === 'hold' ? 7 : 3;
    const dur = mode === 'hold' ? 2.8 : 1.7;
    const radius = mode === 'hold' ? 5.2 : 4.2;
    const dmg = mode === 'hold' ? 24 + q * 8 : 22;
    this.storm = { astra, center: gp.clone(), strikes: n, left: n, gap: dur / n, next: 0.12, radius, spread: mode === 'hold' ? 11 : 8, dmg };
    this.stormT = dur + 0.9;
    this.env?.setSky?.({ storm: 1, tintAmt: 0.75, tint: 0x3a4a72 });
    this.audio?.sfx?.('stormLoop');
    this.audio?.sfx?.('thunder');
    this.fx.flash(0x8fa8d8, 0.15);
    this.fx.grade?.(0xff5a3a, 0.26);
    // storm footprint telegraph (strikes land inside this ring)
    this.fx?.groundTelegraph?.(gp, this.storm.spread * 0.85, astra.color, dur);
    this.hud?.toast?.(astra.name, mode === 'hold' ? 'Great storm: 7 strikes' : 'Storm rises: 3 strikes', 1500);
  }

  _updateStorm(dt, enemies) {
    const s = this.storm;
    if (!s) return;
    this.stormT -= dt;
    this.env?.setSky?.({ storm: 1, tintAmt: 0.75, tint: 0x3a4a72 });
    // wind-driven rain streaks across the storm footprint
    if (Math.random() < dt * 30) {
      const a = Math.random() * Math.PI * 2, rr = Math.random() * s.spread * 1.5;
      this.fx.dustBurst({ x: s.center.x + Math.cos(a) * rr, y: 7 + Math.random() * 3, z: s.center.z + Math.sin(a) * rr }, { count: 2, color: 0x9fb4d8, speed: 0.3, size: 0.42, life: 0.55, up: 0.1, gravity: 46, spread: 0.2 });
    }
    s.next -= dt;
    if (s.left > 0 && s.next <= 0) {
      s.next = s.gap * (0.75 + Math.random() * 0.5);
      s.left--;
      // prefer a living foe near the storm centre, else a random spot
      let px = s.center.x + (Math.random() - 0.5) * 2 * s.spread;
      let pz = s.center.z + (Math.random() - 0.5) * 2 * s.spread;
      const near = enemies.filter((e) => !e.dead && Math.hypot(e.pos.x - s.center.x, e.pos.z - s.center.z) < 16);
      if (near.length && Math.random() < 0.7) {
        const e = near[(Math.random() * near.length) | 0];
        px = e.pos.x + (Math.random() - 0.5) * 2.4; pz = e.pos.z + (Math.random() - 0.5) * 2.4;
      }
      const x = clamp(px, -46, 46), z = clamp(pz, -46, 46);
      const gy = terrainHeight(x, z);
      const ground = new THREE.Vector3(x, gy, z);
      this.fx.lightning([new THREE.Vector3(x + (Math.random() - 0.5) * 6, 30, z + (Math.random() - 0.5) * 6), new THREE.Vector3(x, 0.4, z)], s.astra);
      this.fx.astraBurst(ground, s.astra, { scale: 0.8, groundY: gy + 0.06 });
      this.nature?.shockDome(new THREE.Vector3(x, gy + 0.9, z), { radius: 3.6, life: 0.5, colors: [0xff4a3a, 0xffd0b0] });
      this.fx.sparkBurst(ground, { count: 30, color: 0xffb199, speed: 13, size: 0.6, life: 0.8, gravity: 10, up: 0.6 });
      this.fx.dustBurst({ x, y: gy + 0.3, z }, { count: 12, color: 0x7a6e64, speed: 6, size: 2.8, life: 1.6, up: 0.3 });
      this.aoe(ground, s.radius, s.dmg);
      this.destruction?.blast({ x, y: gy, z }, s.radius * 0.9, s.astra, { scale: 0.7 });
      this.audio?.sfx?.('thunder', { gain: 0.85 });
      this.fx.grade?.(0xff6a4a, 0.16, { ca: 0.18 });
      this.fx.hitStopPulse?.(0.03);
      this.player.camShake = Math.max(this.player.camShake, 0.55);
    }
    if (this.stormT <= 0 && s.left <= 0) {
      this.storm = null;
      this.env?.setSky?.({ storm: 0, tintAmt: 0 });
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

  // ---- 0 Anjalika: giant six-winged flaming arrow
  _anjalika(astra, mode, combo, q) {
    const target = this.getAim().clone();
    const origin = this.player.muzzle();
    const dir = target.clone().sub(origin).normalize();
    const scale = mode === 'hold' ? 1.25 + q * 0.35 : 1;
    const g = new THREE.Group();
    const { gold, flame, flame2, dark, shaftGeo, headGeo, collarGeo } = this._anjAssets();
    // shaft along +Z (flight direction)
    const shaft = new THREE.Mesh(shaftGeo, dark);
    shaft.rotation.x = Math.PI / 2; shaft.position.z = 0.4; g.add(shaft);
    const head = new THREE.Mesh(headGeo, gold);
    head.rotation.x = Math.PI / 2; head.position.z = 2.65; g.add(head);
    const collar = new THREE.Mesh(collarGeo, gold);
    collar.position.z = 2.0; g.add(collar);
    // 6 wings: 3 per side, swept back and fanned out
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
        // mirror pair below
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
    // pooled light only — a new PointLight here would change the scene's light
    // count and recompile every material's shader on each cast
    this.fx?._acquireLight?.(0xffb040, 34 * scale, 16 * scale, origin.x, origin.y + 0.4, origin.z, 0.85);
    this.flying.push({
      group: g, pos: origin.clone(), dir, speed: 92, travelled: 0, range: origin.distanceTo(target) + 3,
      target: target.clone(), astra, scale, dmg: 90 * scale + (mode === 'hold' ? 20 : 0), radius: 4.6 * scale, trailT: 0, lightT: 0,
    });
    this.audio?.sfx?.('anjalika');
    this.player.camShake = Math.max(this.player.camShake, 0.9);
    this.player.fovPunch = -7;
    this.fx.flash(0xffe0a0, 0.25);
    this.fx.grade?.(0xffd27a, 0.34, { ca: 0.24 });
    // supersonic launch ring at the muzzle
    const gy0 = terrainHeight(origin.x, origin.z);
    this.fx.pulseRing?.(new THREE.Vector3(origin.x, gy0 + 0.09, origin.z), 5.5 * scale, astra.color, 0.42, gy0 + 0.09);
    this.hud?.toast?.(astra.name, 'The six-winged arrow roars out!', 1400);
  }

  _updateFlying(dt, enemies) {
    for (let i = this.flying.length - 1; i >= 0; i--) {
      const a = this.flying[i];
      const step = a.speed * dt;
      a.pos.addScaledVector(a.dir, step);
      a.travelled += step;
      a.group.position.copy(a.pos);
      a.group.rotation.z += dt * 6;
      // pooled light rides with the arrow (refreshed cheaply, never re-created)
      a.lightT -= dt;
      if (a.lightT <= 0) {
        a.lightT = 0.09;
        this.fx?._acquireLight?.(0xffb040, 22 * a.scale, 13 * a.scale, a.pos.x, a.pos.y, a.pos.z, 0.18);
      }
      a.trailT -= dt;
      if (a.trailT <= 0) {
        a.trailT = 0.018;
        this.fx?.sparkBurst(a.pos, { count: 3, color: 0xffb040, speed: 3, size: 1.4 * a.scale, life: 0.6, gravity: -2, up: 0.3, spread: 0.4 });
        this.fx?.sparkBurst(a.pos, { count: 2, color: 0xfff0c0, speed: 5, size: 0.5, life: 0.4, gravity: 0 });
      }
      // pierce foes along the flight path
      for (const e of enemies) {
        if (!e || e.dead) continue;
        const d = Math.hypot(e.pos.x - a.pos.x, e.pos.z - a.pos.z);
        if (d < 1.6 * a.scale) {
          this.hurt(e, 28 * a.scale, 'anjalika');
          e.hitFlash = 1;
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
        this._burst(new THREE.Vector3(a.target.x, gy + 0.6, a.target.z), astra, 1.7 + (big ? 0.5 : 0), true);
        this.fx.beam(new THREE.Vector3(a.target.x, 40, a.target.z), new THREE.Vector3(a.target.x, 0.2, a.target.z), 0xfff2cc, big ? 2.4 : 1.8);
        this.fx.sparkBurst(ground, { count: 90, color: 0xffd070, speed: 22, size: 0.85, life: 1.2, gravity: 9, up: 0.7, spread: 1.5 });
        this.fx.dustBurst({ x: a.target.x, y: gy + 0.4, z: a.target.z }, { count: 26, color: 0x6a5a48, speed: 11, size: 4, life: 2.4, up: 0.35, spread: 2.2 });
        this.nature?.shockDome(new THREE.Vector3(a.target.x, gy + 1.4, a.target.z), { radius: a.radius * 1.0, life: 0.8, colors: [0xffb040, 0xfff6d8] });
        this.nature?.flameColumn(new THREE.Vector3(a.target.x, gy, a.target.z), { radius: a.radius * 0.42, height: 10, life: 1.5 });
        this.aoe(ground, a.radius, a.dmg);
        this.destruction?.blast({ x: a.target.x, y: gy, z: a.target.z }, a.radius * 1.15, astra, { scale: big ? 1.5 : 1.2 });
        this.fx.flash(0xffe8b0, 0.5);
        this.fx.slowMoPulse?.(0.35, 0.4);
        this.audio?.sfx?.('bigThunder', { gain: 0.75 });
        this.audio?.sfx?.('gong');
        this.player.camShake = Math.max(this.player.camShake, 1.4);
        this.fx.grade?.(0xffc060, 0.3, { haze: 0.5 });
        this.fx.hitStopPulse?.(0.075);
        this.onBigBlast?.();
        this.scene.remove(a.group); // geometry + materials are shared via _anjAssets()
        this.flying.splice(i, 1);
      }
    }
  }

  // ---- - Pashupatastra: draw a line, release to cut
  _startDraw() {
    this.drawing = true;
    this.pashupata.begin();
    this.pashupata.addPoint(this.groundPoint());
    this.player.startSwing(1.4);
    this.audio?.sfx?.('pashupataDraw');
  }

  _endDraw() {
    this.drawing = false;
    this.player.charge = 0;
    const pts = this.pashupata.end();
    if (!pts || pts.length < 2) {
      this.pashupata.clear();
      return;
    }
    this.onCast?.(ASTRAS.find((a) => a.id === 'pashupata'));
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
    const lineDist = (x, y, z) => {
      _p.set(x, y, z);
      let m = 1e9;
      for (let i = 0; i < pts.length - 1; i++) {
        const d = this._segDist3(_p, pts[i], pts[i + 1]);
        if (d < m) m = d;
      }
      return m;
    };
    let cutFoes = 0, cutArrows = 0, cutSnakes = 0, cutBuildings = 0, cutGround = 0;

    // 1) foes: body in 3D (chest height), once each
    for (const e of enemies) {
      const dmin = lineDist(e.pos.x, 1.15, e.pos.z);
      if (dmin < 2.7) {
        this.hurt(e, 120 * power * (1 - 0.25 * dmin / 2.7), 'pashupata');
        e.hitFlash = 1;
        e.stunT = Math.max(e.stunT, 0.6);
        const bp = new THREE.Vector3(e.pos.x, 1.3, e.pos.z);
        this.fx.sparkBurst(bp, { count: 26, color: 0xd7b3ff, speed: 10, size: 0.65, life: 0.8, gravity: 4, up: 0.6 });
        this.fx.sparkBurst(bp, { count: 12, color: 0xfff0d8, speed: 14, size: 0.5, life: 0.5, gravity: 6 });
        this.fx.impact?.('flesh', bp, null, { scale: 1.1 });
        cutFoes++;
      }
    }

    // 2) flying projectiles (arrows, fire arrows, any thrown rock) are slashed out of the air
    if (this.arrows) {
      const lists = [this.arrows.arrows || [], this.arrows.bossArrows || []];
      for (const list of lists) {
        for (const a of list) {
          if (!a || a.dead) continue;
          if (lineDist(a.pos.x, a.pos.y, a.pos.z) < 2.3) {
            if (a.kill) a.kill(); else a.dead = true;
            this.fx.sparkBurst(new THREE.Vector3(a.pos.x, a.pos.y, a.pos.z), { count: 16, color: 0xffe0a0, speed: 8, size: 0.6, life: 0.6, gravity: 8 });
            this.fx.sparkBurst(new THREE.Vector3(a.pos.x, a.pos.y, a.pos.z), { count: 10, color: 0xd7b3ff, speed: 6, size: 0.55, life: 0.5, gravity: 3 });
            cutArrows++;
          }
        }
      }
    }

    // 3) serpents on the path are cut down
    for (const s of [...this.snakes.snakes]) {
      if (lineDist(s.pos.x, s.pos.y + 0.15, s.pos.z) < 1.7) {
        if (this.snakes.cut(s)) cutSnakes++;
      }
    }

    // 4) loose rubble and debris caught in the stroke are blasted away
    if (this.destruction?.frags) {
      for (const f of this.destruction.frags) {
        if (!f.active) continue;
        if (lineDist(f.pos.x, f.pos.y, f.pos.z) < 2.2) {
          f.sleeping = false;
          f.vel.y += 6; f.vel.x += (Math.random() - 0.5) * 8; f.vel.z += (Math.random() - 0.5) * 8;
        }
      }
    }

    // 5) buildings on the stroke are cut apart (their blast also carves the ground)
    if (this.destruction) {
      for (const b of this.destruction.buildings) {
        if (b.destroyed) continue;
        if (lineDist(b.x, b.gy + b.height * 0.45, b.z) < b.radius + 1.8) {
          this.destruction.blast({ x: b.x, y: b.gy, z: b.z }, b.radius + 1.6, astra, { scale: 1.1 * power });
          cutBuildings++;
        }
      }
      // 6) the ground under the stroke is torn into craters and cracks
      let acc = 0, n = 0;
      for (let i = 1; i < pts.length && n < 9; i++) {
        const prev = pts[i - 1], p = pts[i];
        const segLen = p.distanceTo(prev);
        const groundSeg = Math.min(prev.y, p.y) < 2.4;
        if (!groundSeg) continue;
        acc += segLen;
        if (acc >= 2.2) {
          acc = 0; n++;
          const gy = terrainHeight(p.x, p.z);
          this.destruction.blast({ x: p.x, y: gy, z: p.z }, 3.4 * power, astra, { scale: 0.55 });
          cutGround++;
        }
      }
    }

    // --- cut VFX: a bright shower all along the stroke, violet ground seams
    // and shock rings on both ends plus the middle of the cut
    for (let i = 0; i < pts.length; i += 2) {
      const p = pts[i];
      const v = new THREE.Vector3(p.x, p.y + 0.12, p.z);
      this.fx.sparkBurst(v, { count: 6, color: 0xe6d0ff, speed: 5, size: 0.55, life: 0.75, gravity: 2, up: 0.3 });
      this.fx.sparkBurst(v, { count: 3, color: 0xfff6e6, speed: 9, size: 0.4, life: 0.35, gravity: 0 });
    }
    // glowing seam where the cut passed over ground level
    let glowAcc = 0;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      glowAcc += a.distanceTo(b);
      if (glowAcc < 2.0) continue;
      glowAcc = 0;
      if (Math.min(a.y, b.y) < 2.6) {
        const gy2 = terrainHeight(b.x, b.z);
        this.fx.groundGlow?.(b.x, gy2 + 0.07, b.z, 3.0 * power, 0xa070ff, 1.7);
      }
    }
    for (const end of [pts[0], pts[pts.length - 1]]) {
      const ey = Math.max(0.1, terrainHeight(end.x, end.z) + 0.08);
      this.fx.pulseRing(new THREE.Vector3(end.x, ey, end.z), 3.4 * power, 0xd7b3ff, 0.6, ey);
    }
    const mid = pts[(pts.length / 2) | 0];
    const my = Math.max(0.1, terrainHeight(mid.x, mid.z) + 0.09);
    this.fx.pulseRing(new THREE.Vector3(mid.x, my, mid.z), 6.2 * power, 0xbf94ff, 0.7, my);

    this.audio?.sfx?.('pashupataCut');
    if (cutFoes || cutArrows || cutSnakes) this.audio?.sfx?.('slash', { gain: 1 });
    if (cutArrows || cutBuildings) this.audio?.sfx?.('boulderBreak', { gain: 0.8 });
    this.fx.flash(0xfff4e2, 0.68);
    this.fx.grade?.(0x9d6bff, 0.42, { ca: 0.4 });
    this.fx.hitStopPulse?.(0.11);
    this.fx.slowMoPulse?.(0.42, 0.3);
    this.fx.shake?.(1.2);
    this.player.camShake = Math.max(this.player.camShake, 1.6);
    this.player.fovPunch = -6;
    this.player.addKarma?.(8);
    const parts = [];
    if (cutFoes) parts.push(`${cutFoes} foe${cutFoes > 1 ? 's' : ''} cut`);
    if (cutArrows) parts.push(`${cutArrows} shot${cutArrows > 1 ? 's' : ''} slashed`);
    if (cutSnakes) parts.push(`${cutSnakes} serpent${cutSnakes > 1 ? 's' : ''} cut`);
    if (cutBuildings) parts.push(`${cutBuildings} building${cutBuildings > 1 ? 's' : ''} split`);
    if (cutGround) parts.push('earth torn');
    this.hud?.toast?.('PASHUPATASTRA', parts.length ? `${len.toFixed(1)} m slash · ${parts.join(' · ')}` : `The line cuts the air (${len.toFixed(1)} m)`, 1900);
  }

  // ---- = Brahmashira: 5 black holes, black sky, all burst on the target
  _brahmashira(astra, mode, combo, q) {
    const gp = this.targetPoint();
    const gy = terrainHeight(gp.x, gp.z);
    const target = new THREE.Vector3(gp.x, gy, gp.z);
    const power = mode === 'hold' ? 0.5 + q * 0.5 : 0;
    this.env?.setSky?.({ dark: 1, storm: 1, tintAmt: 0.95, tint: 0x1a0a16 });
    this.env?.setStars?.(1);
    this.audio?.sfx?.('brahmashira');
    this.audio?.sfx?.('voidGaze');
    this.audio?.sfx?.('stormLoop');
    this.fx.flash(0x3a1a4a, 0.25);
    this.fx.grade?.(0xc86bff, 0.42);
    this.fx?.groundTelegraph?.(gp, 13.5, astra.color, 1.9);
    let left = 5;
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
        scale: 0.95 + (k === 0 ? 0.35 : 0) + power * 0.25,
        life: 1.55 + k * 0.16 + power * 0.4,
        color,
        onBurst: (h) => {
          left--;
          this.audio?.sfx?.('abyssRoar', { gain: 0.8 });
          const off = new THREE.Vector3((Math.random() - 0.5) * 4.5, 0, (Math.random() - 0.5) * 4.5);
          const p = new THREE.Vector3(target.x + off.x, gy, target.z + off.z);
          this._burst(new THREE.Vector3(p.x, gy + 0.5, p.z), astra, 1.35 + power * 0.3, true);
          this.fx.sparkBurst(p, { count: 50, color, speed: 17, size: 0.8, life: 1.0, gravity: 6, up: 0.6, spread: 1.4 });
          this.fx.dustBurst({ x: p.x, y: gy + 0.3, z: p.z }, { count: 18, color: 0x3a2a36, speed: 9, size: 3.6, life: 2.2, up: 0.4, spread: 2 });
          this.aoe(target, 10.5, 21 + power * 8);
          this.destruction?.blast({ x: p.x, y: gy, z: p.z }, 8.5, astra, { scale: 0.95 + power * 0.25 });
          this.destruction?.debrisRain?.(p.x, gy, p.z, 8 + (h.eaten || 0), { power: 0.85, radius: 5 });
          this.audio?.sfx?.('bigThunder', { gain: 0.65 });
          this.player.camShake = Math.max(this.player.camShake, 1.1);
          if (left <= 0) {
            // final blast on the mark
            this.fx.beam(new THREE.Vector3(target.x, 44, target.z), new THREE.Vector3(target.x, 0.2, target.z), 0xffd0b0, 2.6);
            this._burst(new THREE.Vector3(target.x, gy + 0.6, target.z), astra, 2.4 + power * 0.5, true);
            this.fx.sparkBurst(target, { count: 110, color: 0xffb080, speed: 24, size: 0.9, life: 1.3, gravity: 8, up: 0.7, spread: 1.6 });
            this.nature?.shockDome(new THREE.Vector3(target.x, gy + 1.6, target.z), { radius: 11 + power * 2, life: 0.95, colors: [0xc86bff, 0xffe0c8] });
            this.nature?.flameColumn(new THREE.Vector3(target.x, gy, target.z), { radius: 3.2, height: 16, life: 1.8, colors: [0xff3a2a, 0xffb060, 0xfff0d0] });
            this.aoe(target, 13.5, 44 + power * 22);
            this.destruction?.blast({ x: target.x, y: gy, z: target.z }, 13 + power * 3, astra, { scale: 1.4 + power * 0.3 });
            this.destruction?.debrisRain?.(target.x, gy, target.z, 34, { power: 1.35 + power * 0.3, radius: 7 });
            this.env?.react?.(target.x, target.z, 13, { scorch: 0.85, flatten: 1, ember: 0.4 });
            this.fx.flash(0xffd8c0, 0.6);
            this.fx.slowMoPulse?.(0.45, 0.35);
            this.audio?.sfx?.('voidScream');
            this.audio?.sfx?.('gong');
            this.audio?.sfx?.('bigThunder');
            this.env?.setStars?.(0);
            this.fx.hitStopPulse?.(0.1);
            this.onBigBlast?.();
            this.player.camShake = Math.max(this.player.camShake, 1.7);
            this.player.takeDamage(14);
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

  /** Called every frame to tick venom on poisoned foes. */
  tickVenom(dt) {
    for (const f of this.getEnemies()) {
      if (!f || f.dead) continue;
      if (f.venomT > 0) {
        f.venomT -= dt;
        this.hurt(f, f.venomDps * dt, 'venom');
        if (Math.random() < dt * 5 && this.fx) {
          this.fx.sparkBurst({ x: f.pos.x, y: 1.2, z: f.pos.z }, { count: 2, color: 0x8cff6a, speed: 1.5, size: 0.4, life: 0.7, gravity: -1.5, up: 0.8 });
        }
      }
    }
  }
}
