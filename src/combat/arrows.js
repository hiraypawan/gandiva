// Arrows: procedural high-detail arrow meshes with metallic broadheads,
// fletching, glowing astra cores, additive light trails, gravity ballistics
// and collision resolution for the boss, the player, arena fighters, the ground and the shrine.

import * as THREE from 'three';

const GRAVITY = 9.8;

// Camera-facing ribbon trail shader (a 1px LineBasicMaterial is near-invisible)
const TRAIL_VERT = /* glsl */`
  attribute float aFade;
  varying float vFade;
  void main(){ vFade = aFade; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
const TRAIL_FRAG = /* glsl */`
  uniform vec3 uColor; uniform float uOpacity;
  varying float vFade;
  void main(){
    float a = pow(clamp(vFade, 0.0, 1.0), 1.6) * uOpacity;
    gl_FragColor = vec4(uColor * a * 1.8, a);
  }
`;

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
  constructor(scene, { origin, dir, speed = 40, power = 1, kind = 'normal', astra = null, damage = 10, fromBoss = false, fromFighter = null, team = null, homeTarget = null, fx = null, camera = null }) {
    this.scene = scene;
    this.camera = camera;
    this.pos = origin.clone();
    this.prev = origin.clone();
    this.vel = dir.clone().normalize().multiplyScalar(speed);
    this.speed = speed;
    this.power = power;
    this.kind = kind;
    this.astra = astra;
    this.damage = damage;
    this.fromBoss = fromBoss;
    this.fromFighter = fromFighter;
    this.team = team;
    this.homeTarget = homeTarget;
    this.homing = !!homeTarget;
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
      // No per-arrow PointLight: adding/removing a light changes the scene's
      // light count and forces three.js to recompile every material (the cast
      // lag spike). Astra arrows borrow one pooled flash at launch instead.
      if (astra && fx?._acquireLight) fx._acquireLight(c, 26, 10, origin.x, origin.y, origin.z, 0.5);
    }

    g.position.copy(this.pos);
    g.lookAt(this.pos.clone().add(this.vel));
    scene.add(g);
    this.mesh = g;

    // Camera-facing ribbon trail (2 verts per trail point, fading toward the tail)
    const maxTrail = 18;
    this.maxTrail = maxTrail;
    this.tailPos = new Float32Array(maxTrail * 2 * 3);
    this.tailFade = new Float32Array(maxTrail * 2);
    const tIdx = [];
    for (let i = 0; i < maxTrail - 1; i++) {
      const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
      tIdx.push(a, c, b, b, c, d);
    }
    const tGeo = new THREE.BufferGeometry();
    tGeo.setAttribute('position', new THREE.BufferAttribute(this.tailPos, 3).setUsage(THREE.DynamicDrawUsage));
    tGeo.setAttribute('aFade', new THREE.BufferAttribute(this.tailFade, 1).setUsage(THREE.DynamicDrawUsage));
    tGeo.setIndex(tIdx);
    tGeo.setDrawRange(0, 0);
    tGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
    this.trailGeo = tGeo;
    const trailColor = astra ? new THREE.Color(color) : (fromBoss ? new THREE.Color(0xff8a3a) : new THREE.Color(0xffe6b0));
    this.trailColor = trailColor;
    this.trailMat = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: trailColor }, uOpacity: { value: astra ? 1.0 : (fromBoss ? 0.7 : 0.42) } },
      vertexShader: TRAIL_VERT, fragmentShader: TRAIL_FRAG,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    this.trail = new THREE.Mesh(tGeo, this.trailMat);
    this.trail.frustumCulled = false;
    this.trail.renderOrder = 6;
    scene.add(this.trail);
    this.trailPts = [];
    this.trailWidth = astra ? 0.15 : (fromBoss ? 0.12 : 0.06);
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

    // ribbon trail: rebuild the camera-facing strip from the recent path
    this.trailPts.unshift(this.pos.clone());
    if (this.trailPts.length > this.maxTrail) this.trailPts.pop();
    const pts = this.trailPts;
    const n = pts.length;
    const camPos = this.camera ? this.camera.position : this.pos;
    const w0 = this.trailWidth;
    for (let i = 0; i < n; i++) {
      const p = pts[i];
      const pa = pts[Math.max(0, i - 1)], pb = pts[Math.min(n - 1, i + 1)];
      const tx = pb.x - pa.x, ty = pb.y - pa.y, tz = pb.z - pa.z;
      const vx = camPos.x - p.x, vy = camPos.y - p.y, vz = camPos.z - p.z;
      let sx = ty * vz - tz * vy, sy = tz * vx - tx * vz, sz = tx * vy - ty * vx;
      let sl = Math.hypot(sx, sy, sz);
      if (sl < 1e-5) { sx = 1; sy = 0; sz = 0; sl = 1; }
      const f = 1 - i / Math.max(1, n - 1);
      const w = w0 * (0.3 + 0.7 * f);
      const ox = sx / sl * w, oy = sy / sl * w, oz = sz / sl * w;
      const o = i * 6;
      this.tailPos[o] = p.x - ox; this.tailPos[o + 1] = p.y - oy; this.tailPos[o + 2] = p.z - oz;
      this.tailPos[o + 3] = p.x + ox; this.tailPos[o + 4] = p.y + oy; this.tailPos[o + 5] = p.z + oz;
      this.tailFade[i * 2] = f; this.tailFade[i * 2 + 1] = f;
    }
    this.trailGeo.setDrawRange(0, Math.max(0, n - 1) * 6);
    this.trailGeo.attributes.position.needsUpdate = true;
    this.trailGeo.attributes.aFade.needsUpdate = true;

    if (this.life <= 0 || this.pos.y < -3) this.kill();
  }

  kill() {
    if (this.dead) return;
    this.dead = true;
    this.flightSound?.stop();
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
  constructor(scene, { env, boss, player, fx, audio, onBossHit, onPlayerHit, onFighterHit, getCombatants, destruction, onAstraGround } = {}) {
    this.scene = scene; this.env = env; this.boss = boss; this.player = player;
    this.fx = fx; this.audio = audio;
    this.onBossHit = onBossHit ?? (() => {});
    this.onPlayerHit = onPlayerHit ?? (() => {});
    this.onFighterHit = onFighterHit ?? (() => {});
    this.getCombatants = getCombatants ?? (() => []);
    this.destruction = destruction ?? null;
    this.onAstraGround = onAstraGround ?? (() => {});
    this.arrows = [];
    this.bossArrows = [];
  }

  // body-centre height used for combatant hit tests
  _centreY(c) {
    return c.isPlayer ? c.pos.y - 0.25 : c.pos.y + 1.2;
  }

  _hitsCombatant(a, c) {
    if (!c || c.dead) return false;
    if (a.team !== null && c.team === a.team) return false;
    const r = c.isPlayer ? 1.0 : 1.05;
    const cy = this._centreY(c);
    const r2 = r * r;
    // swept test: arrows travel up to ~1m per sub-step, so test the whole
    // segment to avoid tunnelling through a body
    for (let i = 0; i <= 4; i++) {
      const k = i / 4;
      const px = a.prev.x + (a.pos.x - a.prev.x) * k;
      const py = a.prev.y + (a.pos.y - a.prev.y) * k;
      const pz = a.prev.z + (a.pos.z - a.prev.z) * k;
      const dx = px - c.pos.x, dy = py - cy, dz = pz - c.pos.z;
      if (dx * dx + dy * dy + dz * dz < r2) return true;
    }
    return false;
  }

  spawn(opts) {
    const a = new Arrow(this.scene, { fx: this.fx, camera: this.fx?.camera ?? null, ...opts });
    a.netId = opts.netId ?? null;
    if (!opts.silent) this.audio?.attack({ type: 'release', astra: opts.astra?.id, position: a.pos, power: opts.power ?? 1 });
    a.flightSound = this.audio?.attack({ type: 'flight', astra: opts.astra?.id, position: a.pos, power: 0.65 });
    (opts.fromBoss ? this.bossArrows : this.arrows).push(a);
    return a;
  }

  impact(a, kind, point = a.pos) {
    this.audio?.attack({ type: 'impact', astra: a.astra?.id ?? (kind === 'ground' ? 'vayu' : 'agni'), position: point, power: a.astra ? 1 : 0.45 });
    this.onImpact?.({ arrow: a, kind, position: point });
  }

  /** Swap-remove dead arrows in place (no per-frame array allocation). */
  _compact(list) {
    for (let i = list.length - 1; i >= 0; i--) {
      if (!list[i].dead) continue;
      list[i] = list[list.length - 1];
      list.pop();
    }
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
        a.flightSound?.move(a.pos);
        if (a.dead) continue;
        // Guests render host-created arrows but never decide damage or impacts.
        if (this.visualOnly) continue;

        // ground
        const gh = this._groundAt(a.pos.x, a.pos.z);
        if (a.pos.y <= gh + 0.06) {
          const p = a.pos.clone(); p.y = gh + 0.04;
          if (a.astra) {
            this.fx?.impact('fire', p, a, { scale: 1.6 });
            this.fx?.astraBurst(p, a.astra, { scale: 0.8 });
            this.onAstraGround(p, a.astra);
          } else {
            this.fx?.impact(isBossArrow ? 'fire' : 'ground', p, a);
          }
          this.impact(a, 'ground', p);
          a.kill();
          continue;
        }

        // destructible buildings around the field
        if (!this.online && this.destruction && a.pos.y < 12 && a.pos.y > -0.5) {
          const b = this.destruction.hitTest(a.pos);
          if (b) {
            const p = a.pos.clone();
            if (a.astra) {
              this.fx?.impact('fire', p, a, { scale: 1.4 });
              this.fx?.astraBurst(p, a.astra, { scale: 0.8 });
              this.onAstraGround(p, a.astra);
            } else {
              this.fx?.impact('stone', p, a);
            }
            this.impact(a, 'stone', p);
            this.destruction.damage(b, a.astra ? 999 : 22, p, a.astra, p);
            a.kill();
            continue;
          }
        }

        // team-battle: any fighter arrow vs. hostile combatants
        if (a.fromFighter || a.team !== null) {
          const foes = this.getCombatants();
          let struck = null;
          for (const c of foes) {
            if (this._hitsCombatant(a, c)) { struck = c; break; }
          }
          if (struck) {
            if (struck.isPlayer) {
              this.onPlayerHit(a);
            } else {
              this.fx?.impact('flesh', a.pos.clone(), a, { scale: 1 });
              this.onFighterHit(a, struck);
            }
            this.impact(a, 'flesh');
            a.kill();
            continue;
          }
        }

        // boss hit by player arrows
        if (!isBossArrow && !a.fromFighter && this.boss && !this.boss.dead) {
          const chestY = this.boss.phase === 3 ? 1.4 : 2.5;
          const dx = a.pos.x - this.boss.pos.x, dz = a.pos.z - this.boss.pos.z;
          const horiz = Math.hypot(dx, dz);
          const prevHoriz = Math.hypot(a.prev.x - this.boss.pos.x, a.prev.z - this.boss.pos.z);
          if (horiz < 1.35 && a.pos.y > chestY - 1.5 && a.pos.y < chestY + 1.7) {
            this.fx?.impact('armor', a.pos.clone(), a, { scale: a.astra ? 1.8 : 1 });
            if (a.astra) this.fx?.astraBurst(a.pos.clone(), a.astra, { scale: 0.85 });
            this.impact(a, 'armor');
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
            this.impact(a, 'flesh');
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
              this.impact(a, 'stone');
              a.kill();
              continue;
            }
          }
        }
      }
    }
    this._compact(this.arrows);
    this._compact(this.bossArrows);
  }

  clear() {
    for (const a of [...this.arrows, ...this.bossArrows]) a.kill();
    this.arrows = []; this.bossArrows = [];
  }
}
