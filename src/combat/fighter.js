// AI combatant for team battles. A procedural humanoid archer that keeps its
// range, strafes, draws and looses arrows at the nearest foe, and falls with a
// short death animation. Built on the shared humanoid rig so every fighter in a
// 5v5 reads as a distinct warrior without external assets.

import * as THREE from 'three';
import { makeBlobShadow, makeBow } from '../world/humanoid.js';
import { CharacterInstance } from '../world/character.js';
import { clamp, angleWrap } from '../core/math.js';

export const TIERS = {
  recruit: { hp: 55,  dmgMin: 5,  dmgMax: 9,  speed: 3.4, fireMin: 3.2, fireMax: 5.0, accuracy: 0.46 },
  veteran: { hp: 80,  dmgMin: 7,  dmgMax: 13, speed: 4.0, fireMin: 2.8, fireMax: 4.4, accuracy: 0.62 },
  elite:   { hp: 130, dmgMin: 11, dmgMax: 17, speed: 4.5, fireMin: 2.2, fireMax: 3.6, accuracy: 0.76 },
};

export const TEAM_SKIN = {
  0: { skin: 0x9a6a44, cloth: 0xd9b25e, cloth2: 0x8f2f22, bar: '#e8b04a', ink: '#3a2408' },
  1: { skin: 0x8a6048, cloth: 0x6a2430, cloth2: 0x241426, bar: '#d0402a', ink: '#2a0c08' },
};

// Matches Arrow's gravity factor for non-astra arrows (GRAVITY * 0.6).
const GRAVITY_ARROW = 5.88;
const _charCol = new THREE.Color(0x14110e);
const _venomCol = new THREE.Color(0x2a5a1e);
let _scarGeo = null;
function scarGeo() {
  if (!_scarGeo) _scarGeo = new THREE.BoxGeometry(0.022, 0.2, 0.02);
  return _scarGeo;
}

const NAME_POOL = {
  0: ['Abhay', 'Dhanak', 'Vira', 'Suryan', 'Mitra', 'Arun', 'Ketak', 'Rohan', 'Ishan', 'Dev'],
  1: ['Kalas', 'Rudhir', 'Vajra', 'Nishad', 'Shakra', 'Bhairava', 'Tamas', 'Krodh', 'Vikar', 'Adri'],
};

export function pickName(team, i = 0) {
  const pool = NAME_POOL[team] || NAME_POOL[1];
  return pool[i % pool.length];
}

export class Fighter {
  constructor(scene, { team = 1, pos, yaw = 0, tier = 'veteran', name = null, index = 0 } = {}) {
    this.scene = scene;
    this.team = team;
    this.tierId = tier;
    this.tier = TIERS[tier] || TIERS.veteran;
    this.name = name || pickName(team, index);
    this.isPlayer = false;

    this.maxHp = this.tier.hp;
    this.hp = this.maxHp;
    this.dead = false;

    this.pos = pos ? pos.clone() : new THREE.Vector3(0, 0, 0);
    this.pos.y = 0;
    this.yaw = yaw;
    this.speed = this.tier.speed;
    this.radius = 38;

    this.state = 'idle';
    this.stateT = 0;
    this.fireTimer = this.tier.fireMin + Math.random() * (this.tier.fireMax - this.tier.fireMin);
    this.aimT = 0;
    this.aiming = false;
    this.strafeDir = Math.random() < 0.5 ? 1 : -1;
    this.strafeT = 1 + Math.random() * 2;
    this.walkPhase = Math.random() * 10;
    this.vel = new THREE.Vector3();
    this.hitFlash = 0;
    this.noDeath = false;
    // lasting battle damage: soot, scars, burning clothes and blast knockback
    this.soot = 0;
    this.burnT = 0;
    this.knock = new THREE.Vector3();
    this._smokeT = 0;
    this.scars = [];
    this.stunT = 0;
    this.venomT = 0;
    this.venomDps = 0;
    this.target = null;
    this.aimPose = 0;
    this.aimMaxT = 1;
    this.aimDraw = 0;
    this.lean = 0;
    this._leanTarget = 0;
    this._pitchLean = 0;
    this._t = Math.random() * 10;

    const skin = TEAM_SKIN[team] || TEAM_SKIN[1];
    // Vampire Noble character (rigged GLB exported from Character/out/vampire_noble_FINAL.blend):
    // the 1v1 elite opponent (and the online remote player) gets the full LOD0, allies and
    // the 5v5 crowd get the light LOD2 so a ten-fighter melee stays smooth.
    this.modelVariant = tier === 'elite' ? 'hero' : 'low';
    this.char = new CharacterInstance(this.modelVariant);
    this.root = new THREE.Group();
    this.root.rotation.order = 'YXZ'; // yaw first, then roll for hit flinches
    this.root.position.copy(this.pos);
    this.root.rotation.y = this.yaw;
    this.root.add(this.char.root);
    // soft contact shadow under the feet
    this.blob = makeBlobShadow();
    this.blob.position.y = 0.03;
    this.root.add(this.blob);
    // bow carried in the left hand (attached to the model's hand bone once it loads)
    const bow = makeBow({ color: 0x3b2d22, gold: 0xb9bcc9, cloth2: skin.cloth2 });
    this.bowProp = bow;
    this.rig = { bow: bow.group, arrow: bow.arrow, string: bow.string };
    this.char.attachProp('DEF-hand.L', bow.group, { offset: [0.0, -0.04, 0.05], rotation: [0.15, 0.0, 0.22], scale: 0.9 });
    scene.add(this.root);
    // battle damage: remember every cloned material so soot / burn scars stay per fighter
    this._markMats = [];
    this._bindMarkMats = () => {
      this._markMats = this.char.materials.map((m) => ({ mat: m, base: m.color.clone(), rough: m.roughness }));
    };
    this._bindMarkMats();
    this.char.onReady(() => { this._bindMarkMats(); if (this.dead) this._playDeathAnim(); });
    // animation state machine
    this.anim = { override: null, overrideT: 0, attackTs: 1 };
    this._wasAiming = false;

    this._buildBar();
    this._drawBar();
  }

  // ------------------------------------------------------------ nameplate
  _buildBar() {
    const c = document.createElement('canvas');
    c.width = 192; c.height = 40;
    this._barCanvas = c;
    this._barCtx = c.getContext('2d');
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    this._barTex = tex;
    const mat = new THREE.SpriteMaterial({
      map: tex, transparent: true, depthWrite: false, depthTest: false,
    });
    this.bar = new THREE.Sprite(mat);
    this.bar.scale.set(2.2, 0.46, 1);
    this.bar.position.y = 2.55;
    this.bar.renderOrder = 20;
    this.root.add(this.bar);
  }

  _drawBar() {
    const g = this._barCtx;
    if (!g) return;
    const w = 192, h = 40;
    const skin = TEAM_SKIN[this.team] || TEAM_SKIN[1];
    g.clearRect(0, 0, w, h);

    // name
    g.font = '700 19px "Cinzel", Georgia, serif';
    g.textAlign = 'center';
    g.textBaseline = 'top';
    g.fillStyle = 'rgba(0,0,0,0.72)';
    g.fillText(this.name, w / 2 + 1.5, 2.5);
    g.fillStyle = '#f4e3c0';
    g.fillText(this.name, w / 2, 1);

    // bar frame
    const bx = 22, by = 25, bw = w - 44, bh = 9;
    g.fillStyle = 'rgba(8,5,3,0.82)';
    g.fillRect(bx - 1.5, by - 1.5, bw + 3, bh + 3);
    g.strokeStyle = 'rgba(215,168,59,0.55)';
    g.lineWidth = 1;
    g.strokeRect(bx - 1.5, by - 1.5, bw + 3, bh + 3);

    const k = clamp(this.hp / this.maxHp, 0, 1);
    // brief white hit flash on the bar when freshly damaged
    const hot = this.hitFlash > 0.55;
    g.fillStyle = hot ? '#fff6dc' : skin.bar;
    g.fillRect(bx, by, bw * k, bh);
    g.fillStyle = 'rgba(255,255,255,0.22)';
    g.fillRect(bx, by, bw * k, bh * 0.4);
    // upload the redrawn canvas to the GPU
    if (this._barTex) this._barTex.needsUpdate = true;
  }

  setVisible(v) { this.root.visible = v; }

  /** Char the body: soot darkens cloth and skin, and the marks stay. */
  _applyMarks() {
    const s = Math.min(0.86, this.soot || 0);
    for (const m of this._markMats || []) {
      m.mat.color.copy(m.base).lerp(_charCol, s);
      if ((this.venomT || 0) > 0) m.mat.color.lerp(_venomCol, 0.32);
      m.mat.roughness = m.rough + s * 0.16;
    }
  }

  /** Add a lasting cut / burn scar on the body (max 12). */
  addScar() {
    if (!this.char) return;
    if (!this.scarGroup) {
      this.scarGroup = new THREE.Group();
      // chest height on the character; +Z is the model's front
      this.scarGroup.position.set(0, 1.3, 0.13);
      this.char.root.add(this.scarGroup);
    }
    if (this.scars.length >= 12) return;
    const mat = new THREE.MeshStandardMaterial({ color: Math.random() < 0.5 ? 0x2a0f0a : 0x14100c, roughness: 0.95 });
    const m = new THREE.Mesh(scarGeo(), mat);
    m.position.set((Math.random() - 0.5) * 0.34, (Math.random() - 0.5) * 0.36 + 0.06, 0.02);
    m.rotation.set((Math.random() - 0.5) * 0.6, 0, (Math.random() - 0.5) * 2.4);
    m.scale.setScalar(0.7 + Math.random() * 0.8);
    this.scarGroup.add(m);
    this.scars.push(m);
  }

  _markHit(amount) {
    this.soot = Math.min(0.86, (this.soot || 0) + amount * 0.0035 + 0.05);
    if (amount >= 14) this.addScar();
    this._applyMarks();
  }

  // ------------------------------------------------------------ damage
  takeDamage(amount) {
    if (this.dead) return;
    // practice mode: foes can be scorched and stunned but never fall
    if (this.noDeath && this.hp - amount < 1) {
      this.hp = 1;
      this.hitFlash = 1;
      this._markHit(amount);
      this._drawBar();
      return;
    }
    this.hp = Math.max(0, this.hp - amount);
    this.hitFlash = 1;
    this._markHit(amount);
    this._drawBar();
    if (this.hp <= 0) { this.die(); return; }
    this._playHurt();
  }

  _playHurt() {
    if (this.dead || !this.char) return;
    this.anim.override = 'HURT';
    this.anim.overrideT = 0.46;
    if (this.char.ready) this.char.play('HURT', { loop: false, fade: 0.06, timeScale: 1.35, restart: true });
  }

  _startAttackAnim(dur) {
    const d = Math.max(0.25, dur || 0.55);
    const cd = (this.char && this.char.clipDur.COMBAT_ATTACK) || 1.6;
    this.anim.attackTs = cd / d;
    if (this.char && this.char.ready) {
      this.char.play('COMBAT_ATTACK', { loop: false, fade: 0.08, timeScale: this.anim.attackTs, restart: true });
    }
  }

  _playDeathAnim() {
    this.anim.override = null; this.anim.overrideT = 0;
    if (this.char && this.char.ready) this.char.play('DEATH', { loop: false, clamp: true, fade: 0.1, timeScale: 1, restart: true });
    if (this.bowProp?.arrow) this.bowProp.arrow.visible = false;
  }

  die() {
    if (this.dead) return;
    this.dead = true;
    this.state = 'dead';
    this.stateT = 0;
    this.hp = 0;
    this.bar.visible = false;
    this._drawBar();
    this._playDeathAnim();
  }

  dispose() {
    this.scene.remove(this.root);
    // bow + scar materials belong to this fighter; the character geometry/textures are
    // shared with every other fighter and stay loaded
    this.bowProp?.group?.traverse((o) => { if (o.isMesh) { o.geometry?.dispose?.(); o.material?.dispose?.(); } });
    for (const m of this.scars || []) m.material?.dispose?.();
    this.char?.dispose();
    this._barTex?.dispose?.();
    this.bar.material?.dispose?.();
  }

  reset(pos, yaw) {
    this.hp = this.maxHp;
    this.dead = false;
    this.state = 'idle';
    this.stateT = 0;
    this.hitFlash = 0;
    this.stunT = 0; this.venomT = 0; this.venomDps = 0;
    this.rootT = 0; this.wetT = 0; this.burnDps = 0;
    this.aimPose = 0; this.aimDraw = 0; this.lean = 0; this._leanTarget = 0; this._pitchLean = 0;
    this.soot = 0; this.burnT = 0; this._smokeT = 0;
    this.knock.set(0, 0, 0);
    for (const m of this.scars || []) { m.parent?.remove(m); m.material?.dispose?.(); }
    this.scars = [];
    this._applyMarks();
    this.vel.set(0, 0, 0);
    this.fireTimer = this.tier.fireMin + Math.random() * (this.tier.fireMax - this.tier.fireMin);
    this.pos.copy(pos);
    this.pos.y = 0;
    this.yaw = yaw;
    this.root.rotation.set(0, yaw, 0);
    this.root.position.copy(this.pos);
    this.root.visible = true;
    this.bar.visible = true;
    this._drawBar();
    this.anim.override = null; this.anim.overrideT = 0;
    this._wasAiming = false;
    this.char?.play('IDLE', { fade: 0, restart: true });
    if (this.bowProp?.arrow) this.bowProp.arrow.visible = false;
  }

  // ------------------------------------------------------------ update
  update(dt, ctx) {
    this._t += dt;
    if (this.dead) { this._updateDeath(dt); return; }
    // Network peers supply pose/aim. Never run AI movement or firing for them.
    if (this.networkControlled) {
      this.root.position.copy(this.pos); this.root.rotation.y = this.yaw;
      this._animate(dt, this.vel.length()); return;
    }

    this.hitFlash = Math.max(0, this.hitFlash - dt * 3);
    this.stateT += dt;

    // blast knockback: a shove that slides and slows down under friction
    if (this.knock.lengthSq() > 0.0004) {
      this.pos.x += this.knock.x * dt;
      this.pos.z += this.knock.z * dt;
      this.knock.multiplyScalar(Math.exp(-5 * dt));
      const kr = Math.hypot(this.pos.x, this.pos.z);
      if (kr > 42) { this.pos.x *= 42 / kr; this.pos.z *= 42 / kr; }
      this.root.position.set(this.pos.x, this.pos.y, this.pos.z);
    }

    if (this.wetT > 0) {
      this.wetT -= dt;
      if (this.wetT <= 0) this.wetT = 0;
    }

    // burning clothes: smoke, embers and spreading soot while the fire lasts
    if (this.burnT > 0) {
      this.burnT -= dt;
      this.soot = Math.min(0.86, this.soot + dt * 0.045);
      this._smokeT -= dt;
      if (this._smokeT <= 0) {
        this._smokeT = 0.11;
        this._applyMarks();
        ctx?.fx?.dustBurst?.({ x: this.pos.x + (Math.random() - 0.5) * 0.5, y: 1.1 + Math.random() * 0.6, z: this.pos.z + (Math.random() - 0.5) * 0.5 }, { count: 1, color: 0x2c2622, speed: 0.6, size: 1.3 + Math.random() * 0.7, life: 1.5, up: 1.2, gravity: -0.9 });
        if (Math.random() < 0.6) ctx?.fx?.sparkBurst?.({ x: this.pos.x, y: 1.2, z: this.pos.z }, { count: 1, color: 0xff8a2a, speed: 1.5, size: 0.45, life: 0.9, gravity: -2.2, up: 0.8 });
      }
    }

    // Sammohanastra freeze: the fighter stands still, droops, cannot aim or shoot
    if (this.stunT > 0) {
      this.stunT -= dt;
      this.vel.set(0, 0, 0);
      this.aiming = false;
      this.aimPose += (0 - this.aimPose) * Math.min(1, dt * 8);
      this.aimDraw += (0 - this.aimDraw) * Math.min(1, dt * 10);
      this._animate(dt, 0);
      return;
    }
    if (this.root.rotation.z !== 0) this.root.rotation.z = 0;

    const combatants = ctx.combatants || [];
    // retarget every frame to the closest living foe
    let best = null, bestD = Infinity;
    for (const c of combatants) {
      if (!c || c.dead || c.team === this.team) continue;
      const d = (c.pos.x - this.pos.x) ** 2 + (c.pos.z - this.pos.z) ** 2;
      if (d < bestD) { bestD = d; best = c; }
    }
    this.target = best;

    if (!best) {
      this._moveTowards(0, 0, dt);
      this._animate(dt, 0);
      return;
    }

    const dx = best.pos.x - this.pos.x;
    const dz = best.pos.z - this.pos.z;
    const dist = Math.hypot(dx, dz) || 1;
    const dirx = dx / dist, dirz = dz / dist;

    // face the target
    const wantYaw = Math.atan2(dirx, dirz);
    this.yaw += angleWrap(wantYaw - this.yaw) * Math.min(1, dt * 6.5);
    this.root.rotation.y = this.yaw;

    // range keeping: close in when far, back off when crowded
    let advance = 0;
    if (dist > 19) advance = 1;
    else if (dist < 9) advance = -0.85;
    // Nagastra bind: rooted in place (can still aim and shoot)
    if ((this.rootT || 0) > 0) { this.rootT -= dt; advance = 0; }
    // soaked ground slows the fighter's footing
    const wetSlow = (this.wetT || 0) > 0 ? 0.72 : 1;

    // strafe, flipping direction every few seconds
    this.strafeT -= dt;
    if (this.strafeT <= 0) { this.strafeT = 1.4 + Math.random() * 2.4; this.strafeDir *= -1; }
    let strafe = this.aiming ? 0.28 : 0.55;
    if ((this.rootT || 0) > 0) strafe = 0;

    let vx = (dirx * advance * this.speed + -dirz * this.strafeDir * this.speed * strafe) * wetSlow;
    let vz = (dirz * advance * this.speed + dirx * this.strafeDir * this.speed * strafe) * wetSlow;

    // fire scares them off: step out of burning ground toward cooler soil
    if (ctx.fireAt) {
      const f0 = ctx.fireAt(this.pos.x, this.pos.z);
      if (f0 > 0.35) {
        const gx = ctx.fireAt(this.pos.x + 1.6, this.pos.z) - ctx.fireAt(this.pos.x - 1.6, this.pos.z);
        const gz = ctx.fireAt(this.pos.x, this.pos.z + 1.6) - ctx.fireAt(this.pos.x, this.pos.z - 1.6);
        const gl = Math.hypot(gx, gz) || 1;
        vx -= (gx / gl) * this.speed * 1.6;
        vz -= (gz / gl) * this.speed * 1.6;
      }
      // a running storm makes them scatter away from the storm centre
      const st = ctx.storm;
      if (st) {
        const sx = this.pos.x - st.center.x, sz = this.pos.z - st.center.z;
        const sd = Math.hypot(sx, sz);
        if (sd < st.spread * 0.7 && sd > 0.5) {
          vx += (sx / sd) * this.speed * 1.2;
          vz += (sz / sd) * this.speed * 1.2;
        }
      }
    }

    // keep a little distance from team-mates so the line does not collapse
    for (const c of combatants) {
      if (!c || c === this || c.dead || c.team !== this.team) continue;
      const ox = this.pos.x - c.pos.x, oz = this.pos.z - c.pos.z;
      const od = Math.hypot(ox, oz);
      if (od > 0.001 && od < 2.4) {
        const push = (2.4 - od) / 2.4;
        vx += (ox / od) * this.speed * push * 1.3;
        vz += (oz / od) * this.speed * push * 1.3;
      }
    }

    // arena bounds
    const r = Math.hypot(this.pos.x, this.pos.z);
    if (r > this.radius) {
      vx -= (this.pos.x / r) * this.speed;
      vz -= (this.pos.z / r) * this.speed;
    }

    this.vel.x += (vx - this.vel.x) * Math.min(1, dt * 6);
    this.vel.z += (vz - this.vel.z) * Math.min(1, dt * 6);
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    this.root.position.set(this.pos.x, this.pos.y, this.pos.z);

    // local motion relative to the facing direction, for lean animation
    this._leanTarget = clamp((this.vel.x * -dirz + this.vel.z * dirx) / (this.speed + 0.001), -1, 1);
    this._pitchLean = clamp((this.vel.x * dirx + this.vel.z * dirz) / (this.speed + 0.001), -1, 1);

    // ---- firing cycle
    this.fireTimer -= dt;
    if (!this.aiming && this.fireTimer <= 0 && dist < 34) {
      this.aiming = true;
      this.aimT = 0.42 + (1 - this.tier.accuracy) * 0.5;
      this.aimMaxT = this.aimT;
      this.anim.override = null; this.anim.overrideT = 0;
      this._startAttackAnim(this.aimT);
    }
    if (this.aiming) {
      this.aimT -= dt;
      if (this.aimT <= 0) {
        if (ctx.peaceful) {
          // practice mode: the foe draws and aims like a real threat, then lowers the bow without shooting
          if (this.aimT < -0.7) {
            this.aiming = false;
            this.fireTimer = 0.3 + Math.random() * 0.5;
          }
        } else {
          this._shoot(ctx, best);
          this.aiming = false;
          const pace = ctx.fireScale ?? 1;
          this.fireTimer = (this.tier.fireMin + Math.random() * (this.tier.fireMax - this.tier.fireMin)) * pace;
        }
      }
    }
    this.aimPose += ((this.aiming ? 1 : 0) - this.aimPose) * Math.min(1, dt * 8);
    // bowstring draw tracks the aim wind-up (pulls back as aimT counts down)
    const drawTarget = this.aiming ? clamp(1 - Math.max(0, this.aimT) / Math.max(0.05, this.aimMaxT), 0, 1) : 0;
    this.aimDraw += (drawTarget - this.aimDraw) * Math.min(1, dt * 16);

    this._animate(dt, Math.hypot(this.vel.x, this.vel.z));
  }

  _moveTowards(vx, vz, dt) {
    this.vel.x += (vx - this.vel.x) * Math.min(1, dt * 6);
    this.vel.z += (vz - this.vel.z) * Math.min(1, dt * 6);
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    this.root.position.set(this.pos.x, this.pos.y, this.pos.z);
  }

  _shoot(ctx, target) {
    const origin = new THREE.Vector3(this.pos.x, this.pos.y + 1.62, this.pos.z);
    const speed = 38 + this.tier.accuracy * 16;
    let ty = target.isPlayer ? 1.3 : target.pos.y + 1.25;
    let tx = target.pos.x, tz = target.pos.z;

    // lead a moving mark a little
    if (target.vel) {
      tx += target.vel.x * 0.18;
      tz += target.vel.z * 0.18;
    }

    // ballistic compensation: arrows fall under gravity, so aim high by the
    // drop that will have accumulated over the flight time
    const dist = Math.hypot(tx - origin.x, tz - origin.z);
    const flight = dist / speed;
    ty += 0.5 * GRAVITY_ARROW * flight * flight;

    const dir = new THREE.Vector3(tx - origin.x, ty - origin.y, tz - origin.z).normalize();
    const spread = (1 - this.tier.accuracy) * 0.11 + (ctx.aimError ?? 0) * 0.24;
    dir.x += (Math.random() - 0.5) * spread;
    dir.y += (Math.random() - 0.5) * spread * 0.5;
    dir.z += (Math.random() - 0.5) * spread;
    dir.normalize();

    const damage = this.tier.dmgMin + Math.random() * (this.tier.dmgMax - this.tier.dmgMin);
    ctx.spawnArrow?.({
      origin, dir,
      speed,
      damage,
      team: this.team,
      fromFighter: this,
    });
    ctx.fx?.sparkBurst?.(origin, { count: 6, color: 0xffd27a, speed: 3, size: 0.3, life: 0.3, gravity: 2 });
  }

  _animate(dt, spd) {
    const c = this.char;
    if (!c) return;
    const stunned = this.stunT > 0;
    const an = this.anim;

    // one-shot override (hurt flinch) countdown
    if (an.overrideT > 0) {
      an.overrideT -= dt;
      if (an.overrideT <= 0) an.override = null;
    }
    // the network remote (and anyone set aiming from outside) starts the attack clip
    // on the rising edge of its aim flag
    if (this.aiming && !this._wasAiming && !(an.override === 'HURT')) {
      const dur = this.aimMaxT > 0 && this.aimT > 0 ? Math.min(Math.max(this.aimT, 0.25), this.aimMaxT) : 0.55;
      this._startAttackAnim(dur);
    }
    this._wasAiming = this.aiming;

    // choose the clip for this frame
    let name = 'IDLE', ts = 1, loop = true, fade = 0.18;
    if (stunned) {
      name = 'IDLE'; ts = 0.15;
    } else if (an.override) {
      name = an.override; ts = 1.35; loop = false; fade = 0.06;
    } else if (this.aiming) {
      name = 'COMBAT_ATTACK'; ts = an.attackTs; loop = false; fade = 0.08;
    } else if (spd > 2.3) {
      name = 'RUN'; ts = clamp(spd / 3.7, 0.7, 1.7); fade = 0.14;
    } else if (spd > 0.22) {
      name = 'WALK'; ts = clamp(spd / 1.25, 0.5, 1.7); fade = 0.16;
    }
    c.play(name, { loop, timeScale: ts, clamp: !loop, fade });
    if (this.rig?.arrow) this.rig.arrow.visible = this.aiming && !this.dead;
    c.update(dt);

    // brief body flinch on hit (kept as a tiny root roll so the clips stay clean)
    if (this.hitFlash > 0.01) {
      const f = this.hitFlash;
      this.root.rotation.z = (Math.random() - 0.5) * 0.035 * f;
    } else if (this.root.rotation.z !== 0) {
      this.root.rotation.z = 0;
    }
  }

  _updateDeath(dt) {
    this.stateT += dt;
    // the baked DEATH clip collapses the warrior; the body stays where it fell
    if (this.anim) { this.anim.override = null; this.anim.overrideT = 0; }
    this.char?.update(dt);
    if (this.bowProp?.arrow) this.bowProp.arrow.visible = false;
    if (this.root.rotation.x !== 0) this.root.rotation.x = 0;
  }
}
