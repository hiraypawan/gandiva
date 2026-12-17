// Arrows: procedural high-detail arrow meshes with metallic broadheads,
// fletching, glowing astra cores, additive light trails, gravity ballistics
// and collision resolution for the boss, the player, the ground and the shrine.

import * as THREE from 'three';

const GRAVITY = 9.8;

let _glow = null;
function glowTex() {
  if (_glow) return _glow;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.3, 'rgba(255,255,255,0.6)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  _glow = new THREE.CanvasTexture(c);
  return _glow;
}

const _shaftMat = new THREE.MeshStandardMaterial({ color: 0xc99a58, roughness: 0.45, metalness: 0.3 });
const _headMat = new THREE.MeshStandardMaterial({ color: 0xdfe6ee, roughness: 0.2, metalness: 0.95 });
const _fletchMat = new THREE.MeshStandardMaterial({ color: 0xd8b46a, roughness: 0.7, side: THREE.DoubleSide });
const _fletchRed = new THREE.MeshStandardMaterial({ color: 0xb43a22, roughness: 0.7, side: THREE.DoubleSide });
const _nockMat = new THREE.MeshStandardMaterial({ color: 0xf0c060, roughness: 0.3, metalness: 0.85 });

const _geoCache = {};
function arrowGeos() {
  if (_geoCache.shaft) return _geoCache;
  const shaft = new THREE.CylinderGeometry(0.012, 0.014, 1.05, 8, 1);
  shaft.rotateX(Math.PI / 2);
  const head = new THREE.ConeGeometry(0.042, 0.2, 8);
  head.rotateX(Math.PI / 2);
  const collar = new THREE.CylinderGeometry(0.02, 0.02, 0.045, 8);
  collar.rotateX(Math.PI / 2);
  const nock = new THREE.CylinderGeometry(0.018, 0.018, 0.05, 8);
  nock.rotateX(Math.PI / 2);
  const vane = new THREE.PlaneGeometry(0.075, 0.26, 1, 3);
  const vp = vane.attributes.position;
  for (let i = 0; i < vp.count; i++) {
    const y = vp.getY(i);
    vp.setX(i, vp.getX(i) + (y + 0.13) / 0.26 * 0.03);
  }
  vane.computeVertexNormals();
  _geoCache.shaft = shaft; _geoCache.head = head; _geoCache.collar = collar;
  _geoCache.nock = nock; _geoCache.vane = vane;
  return _geoCache;
}

export class Arrow {
  constructor(scene, { origin, dir, speed = 40, power = 1, kind = 'normal', astra = null, damage = 10, fromBoss = false, homeTarget = null, teamId = null, fx = null }) {
    this.scene = scene;
    this.pos = origin.clone();
    this.prev = origin.clone();
    this.vel = dir.clone().normalize().multiplyScalar(speed);
    this.speed = speed;
    this.power = power;
    this.kind = kind;
    this.astra = astra;
    this.damage = damage;
    this.fromBoss = fromBoss;
    this.homeTarget = homeTarget;
    this.homing = !!homeTarget;
    this.teamId = teamId;
    this.fx = fx;
    this.life = 4.5;
    this.dead = false;
    this.heavy = !!astra;
    this.age = 0;
    this._sparkAcc = 0;

    const G = arrowGeos();
    const g = new THREE.Group();

    const color = astra ? new THREE.Color(astra.color) : null;
    const color2 = astra ? new THREE.Color(astra.color2 ?? 0xffffff) : null;

    const shaftMat = astra
      ? new THREE.MeshStandardMaterial({ color: 0x2a1a0a, emissive: color, emissiveIntensity: 1.6, roughness: 0.4, metalness: 0.4 })
      : (fromBoss ? new THREE.MeshStandardMaterial({ color: 0x6a3a1c, roughness: 0.5, metalness: 0.3, emissive: 0x220800, emissiveIntensity: 0.4 }) : _shaftMat);
    const shaft = new THREE.Mesh(G.shaft, shaftMat);
    shaft.position.z = -0.08;
    g.add(shaft);
    const head = new THREE.Mesh(G.head, astra ? new THREE.MeshStandardMaterial({ color: color2, emissive: color2, emissiveIntensity: 2.2, roughness: 0.25, metalness: 0.6 }) : _headMat);
    head.position.z = 0.52;
    head.castShadow = false;
    g.add(head);
    const collar = new THREE.Mesh(G.collar, _nockMat);
    collar.position.z = 0.4; g.add(collar);
    const nock = new THREE.Mesh(G.nock, _nockMat);
    nock.position.z = -0.58; g.add(nock);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + Math.PI / 2;
      const v = new THREE.Mesh(G.vane, astra ? new THREE.MeshBasicMaterial({ color: color2 }) : (fromBoss ? _fletchRed : _fletchMat));
      v.position.set(Math.cos(a) * 0.024, Math.sin(a) * 0.024, -0.43);
      v.rotation.z = a;
      g.add(v);
    }

    this.extraGlowMats = [];
    if (astra || fromBoss) {
      const c = astra ? color : new THREE.Color(0xff7a2a);
      const glowMat = new THREE.SpriteMaterial({
        map: glowTex(), color: astra ? color : new THREE.Color(0xffc070), transparent: true, opacity: astra ? 1.0 : 0.62,
        blending: THREE.AdditiveBlending, depthWrite: false,
      });
      const glow = new THREE.Sprite(glowMat);
      glow.scale.setScalar(astra ? 2.1 : 0.9);
      glow.position.z = 0.3;
      g.add(glow);
      this.glow = glow;
      if (astra) {
        const coreMat = new THREE.SpriteMaterial({
          map: glowTex(), color: color2, transparent: true, opacity: 0.95,
          blending: THREE.AdditiveBlending, depthWrite: false,
        });
        const core = new THREE.Sprite(coreMat);
        core.scale.setScalar(0.8);
        core.position.z = 0.42;
        g.add(core);
        this.core = core;
        this.extraGlowMats.push(coreMat);
      }
      this.extraGlowMats.push(glowMat);
      this.light = new THREE.PointLight(c, astra ? 34 : 7, astra ? 10 : 5, 2);
      this.light.position.z = 0.3;
      g.add(this.light);
    }

    g.position.copy(this.pos);
    g.lookAt(this.pos.clone().add(this.vel));
    scene.add(g);
    this.mesh = g;

    // Trail ribbon (triangle strip via BufferGeometry Line)
    const maxTrail = 26;
    this.maxTrail = maxTrail;
    this.trailArr = new Float32Array(maxTrail * 3);
    this.trailCount = 0;
    this.trailGeo = new THREE.BufferGeometry();
    this.trailGeo.setAttribute('position', new THREE.BufferAttribute(this.trailArr, 3).setUsage(THREE.DynamicDrawUsage));
    this.trailGeo.setDrawRange(0, 0);
    const trailColor = astra ? new THREE.Color(color) : (fromBoss ? new THREE.Color(0xff8a3a) : new THREE.Color(0xffe6b0));
    this.trailColor = trailColor;
    this.trailMat = new THREE.LineBasicMaterial({
      color: trailColor, transparent: true, opacity: astra ? 1.0 : (fromBoss ? 0.7 : 0.4),
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    this.trail = new THREE.Line(this.trailGeo, this.trailMat);
    this.trail.frustumCulled = false;
    scene.add(this.trail);
    this.trailPts = [];
  }

  update(dt) {
    if (this.dead) return;
    this.age += dt;
    if (this.homing && this.homeTarget) {
      // Nagastra: the serpent turns in flight and hunts its mark
      const dx = this.homeTarget.x - this.pos.x, dy = this.homeTarget.y - this.pos.y, dz = this.homeTarget.z - this.pos.z;
      const len = Math.hypot(dx, dy, dz) || 1;
      const turn = Math.min(1, dt * (2.8 + this.age * 1.6));
      const sp = this.vel.length() || this.speed;
      // gentle weaving so the flight reads as a living serpent
      const weave = Math.sin(this.age * 15) * 9 * Math.min(1, this.age * 2);
      const px = -dz / len, py = 0, pz = dx / len;
      const tx = (dx / len + px * 0.0) * sp, ty = (dy / len) * sp + weave * 0.4, tz = (dz / len) * sp;
      this.vel.x += (tx + px * weave - this.vel.x) * turn;
      this.vel.y += (ty - this.vel.y) * turn;
      this.vel.z += (tz + pz * weave - this.vel.z) * turn;
      this.vel.setLength(sp);
    } else {
      this.vel.y -= GRAVITY * (this.astra ? 0.25 : 0.6) * dt;
    }
    this.prev.copy(this.pos);
    this.pos.addScaledVector(this.vel, dt);
    this.life -= dt;
    this.mesh.position.copy(this.pos);
    this._tmp = this._tmp || new THREE.Vector3();
    this._tmp.copy(this.pos).add(this.vel);
    this.mesh.lookAt(this._tmp);

    // flight embers / motes
    if (this.fx && (this.astra || this.fromBoss)) {
      this._sparkAcc += dt;
      if (this._sparkAcc > 0.028) {
        this._sparkAcc = 0;
        if (!this._sparkCol) this._sparkCol = this.astra ? (this.astra.color2 ?? 0xffffff) : 0xffb060;
        this.fx.sparkBurst(this.pos, {
          count: this.astra ? 2 : 1, color: this._sparkCol, speed: 0.8,
          up: 0, size: this.astra ? 0.7 : 0.5, life: this.astra ? 0.6 : 0.4, gravity: -0.6,
          spread: 0.5, drag: 2,
        });
      }
    }

    // trail points
    this.trailPts.unshift(this.pos.clone());
    if (this.trailPts.length > this.maxTrail) this.trailPts.pop();
    for (let i = 0; i < this.trailPts.length; i++) {
      this.trailArr[i * 3] = this.trailPts[i].x;
      this.trailArr[i * 3 + 1] = this.trailPts[i].y;
      this.trailArr[i * 3 + 2] = this.trailPts[i].z;
    }
    this.trailGeo.setDrawRange(0, this.trailPts.length);
    this.trailGeo.attributes.position.needsUpdate = true;

    if (this.light) this.light.intensity = (this.astra ? 34 : 7) * Math.min(1, this.life * 2);
    if (this.life <= 0 || this.pos.y < -3) this.kill();
  }

  kill() {
    if (this.dead) return;
    this.dead = true;
    this.scene.remove(this.mesh, this.trail);
    this.mesh.traverse((o) => {
      if (o.isMesh && o.material && o.material !== _shaftMat && o.material !== _headMat && o.material !== _fletchMat && o.material !== _fletchRed && o.material !== _nockMat) {
        o.material.dispose?.();
      }
    });
    this.trailGeo.dispose();
    this.trailMat.dispose();
    if (this.extraGlowMats) for (const m of this.extraGlowMats) m.dispose();
  }
}

export class ArrowSystem {
  constructor(scene, { env, arena, boss, player, fx, audio, onBossHit, onPlayerHit } = {}) {
    this.scene = scene; this.env = env; this.arena = arena; this.boss = boss; this.player = player;
    this.fx = fx; this.audio = audio;
    this.onBossHit = onBossHit ?? (() => {});
    this.onPlayerHit = onPlayerHit ?? (() => {});
    this.targets = [];
    this.units = null;
    this.onUnitHit = () => {};
    this.onTargetHit = () => {};
    this.arrows = [];
    this.bossArrows = [];
  }

  spawn(opts) {
    const a = new Arrow(this.scene, { fx: this.fx, ...opts });
    (opts.fromBoss ? this.bossArrows : this.arrows).push(a);
    return a;
  }

  _groundAt(x, z) {
    return this.env?.heightAt ? this.env.heightAt(x, z) : 0;
  }

  update(dt) {
    const all = [this.arrows, this.bossArrows];
    for (const list of all) {
      const isBossArrow = list === this.bossArrows;
      for (const a of list) {
        if (a.dead) continue;
        // homing arrows chase the living boss
        if (a.homing && this.boss && !this.boss.dead) {
          const cy = this.boss.phase === 3 ? 1.4 : 2.5;
          a.homeTarget.set(this.boss.pos.x, cy, this.boss.pos.z);
        }
        a.update(dt);
        if (a.dead) continue;
        if (this.arena?.segmentBlocked(a.prev, a.pos)) {
          this.fx?.impact('stone', a.pos.clone(), a, { scale: a.astra ? 1.2 : 0.7 });
          this.audio?.sfx?.('hitGround');
          a.kill();
          continue;
        }

        // ground
        const gh = this._groundAt(a.pos.x, a.pos.z);
        if (a.pos.y <= gh + 0.06) {
          const p = a.pos.clone(); p.y = gh + 0.04;
          if (a.astra) {
            this.fx?.impact('fire', p, a, { scale: 1.6 });
            this.fx?.astraBurst(p, a.astra, { scale: 0.8 });
          } else {
            this.fx?.impact(isBossArrow ? 'fire' : 'ground', p, a);
          }
          this.audio?.sfx?.('hitGround');
          a.kill();
          continue;
        }

        // Team mode: swept projectile collision against any opposing unit.
        if (this.units && a.teamId) {
          let hitUnit = null;
          for (const unit of this.units) {
            if (!unit.alive || unit.teamId === a.teamId || !unit.position) continue;
            const sx = a.prev.x, sy = a.prev.y, sz = a.prev.z;
            const vx = a.pos.x - sx, vy = a.pos.y - sy, vz = a.pos.z - sz;
            const centerY = unit.centerY ?? 1.25;
            const wx = unit.position.x - sx, wy = centerY - sy, wz = unit.position.z - sz;
            const denom = vx * vx + vy * vy + vz * vz || 1;
            const t = Math.max(0, Math.min(1, (wx * vx + wy * vy + wz * vz) / denom));
            const dx = sx + vx * t - unit.position.x;
            const dy = sy + vy * t - centerY;
            const dz = sz + vz * t - unit.position.z;
            const radius = unit.radius ?? 0.62;
            if (dx * dx + dz * dz < radius * radius && Math.abs(dy) < 1.05) { hitUnit = unit; break; }
          }
          if (hitUnit) {
            this.onUnitHit(hitUnit, a);
            a.kill();
            continue;
          }
        }

        // Generic combat targets (used by the offline archer sandbox).
        if (!isBossArrow && this.targets?.length) {
          let hitTarget = null;
          for (const target of this.targets) {
            if (!target.alive) continue;
            const sx = a.prev.x, sy = a.prev.y, sz = a.prev.z;
            const vx = a.pos.x - sx, vy = a.pos.y - sy, vz = a.pos.z - sz;
            const wx = target.root.position.x - sx, wy = 1.25 - sy, wz = target.root.position.z - sz;
            const denom = vx * vx + vy * vy + vz * vz || 1;
            const t = Math.max(0, Math.min(1, (wx * vx + wy * vy + wz * vz) / denom));
            const dx = sx + vx * t - target.root.position.x;
            const dy = sy + vy * t - 1.25;
            const dz = sz + vz * t - target.root.position.z;
            if (dx * dx + dz * dz < 0.85 * 0.85 && Math.abs(dy) < 1.1) { hitTarget = target; break; }
          }
          if (hitTarget) {
            this.onTargetHit(hitTarget, a);
            a.kill();
            continue;
          }
        }

        // boss hit by player arrows
        if (!isBossArrow && this.boss && !this.boss.dead) {
          const chestY = this.boss.phase === 3 ? 1.4 : 2.5;
          const dx = a.pos.x - this.boss.pos.x, dz = a.pos.z - this.boss.pos.z;
          const horiz = Math.hypot(dx, dz);
          const prevHoriz = Math.hypot(a.prev.x - this.boss.pos.x, a.prev.z - this.boss.pos.z);
          if (horiz < 1.35 && a.pos.y > chestY - 1.5 && a.pos.y < chestY + 1.7) {
            this.fx?.impact('armor', a.pos.clone(), a, { scale: a.astra ? 1.8 : 1 });
            if (a.astra) this.fx?.astraBurst(a.pos.clone(), a.astra, { scale: 0.85 });
            this.audio?.sfx?.('hitArmor');
            this.onBossHit(a);
            a.kill();
            continue;
          }
        }

        // player hit by boss arrows (flame arrows from the boss list)
        if (isBossArrow && this.player && !this.player.dead) {
          const px = a.pos.x - this.player.pos.x;
          const py = a.pos.y - (this.player.pos.y - 0.25);
          const pz = a.pos.z - this.player.pos.z;
          if (px * px + py * py + pz * pz < 0.85 * 0.85) {
            this.onPlayerHit(a);
            a.kill();
            continue;
          }
        }

        // shrine
        if (this.env?.shrinePos) {
          const sp = this.env.shrinePos;
          if (Math.hypot(a.pos.x - sp.x, a.pos.z - sp.z) < 4.2 && a.pos.y < 7 && a.pos.z < sp.z + 5.5) {
            if (Math.hypot(a.prev.x - sp.x, a.prev.z - sp.z) >= 4.2 || a.prev.z >= sp.z + 5.2) {
              this.fx?.impact('stone', a.pos.clone(), a);
              this.audio?.sfx?.('hitGround');
              a.kill();
              continue;
            }
          }
        }
      }
    }
    this.arrows = this.arrows.filter((a) => !a.dead);
    this.bossArrows = this.bossArrows.filter((a) => !a.dead);
  }

  clear() {
    for (const a of [...this.arrows, ...this.bossArrows]) a.kill();
    this.arrows = []; this.bossArrows = [];
  }
}
