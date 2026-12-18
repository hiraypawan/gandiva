// Gandharvastra: illusion clones of the player. They run at the enemy, draw
// its arrows and break apart into purple mist when struck. Cap 12 clones.
// Each clone is a lightweight ghost warrior (torso, head, swinging limbs,
// ghost gada) sharing geometries and additive materials with the whole swarm.

import * as THREE from 'three';
import { terrainHeight } from '../world/env.js';

const MAX_CLONES = 12;

export class Illusions {
  constructor(scene, { fx, audio, onHit } = {}) {
    this.scene = scene;
    this.fx = fx;
    this.audio = audio;
    this.onHit = onHit || (() => {});
    this.clones = [];

    this.mat = new THREE.MeshBasicMaterial({
      color: 0xc58bff, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending,
      depthWrite: false, side: THREE.DoubleSide,
    });
    this.matCore = new THREE.MeshBasicMaterial({
      color: 0xffe1ff, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    this._torsoGeo = new THREE.CapsuleGeometry(0.22, 0.5, 4, 10);
    this._headGeo = new THREE.SphereGeometry(0.2, 12, 10);
    this._armGeo = new THREE.CapsuleGeometry(0.075, 0.52, 3, 8);
    this._legGeo = new THREE.CapsuleGeometry(0.09, 0.54, 3, 8);
    this._gadaGeo = new THREE.CylinderGeometry(0.035, 0.055, 1.15, 6);
    this._headTopGeo = new THREE.ConeGeometry(0.12, 0.18, 6);
    this._ringGeo = new THREE.RingGeometry(0.7, 0.95, 24);
    this._ringGeo.rotateX(-Math.PI / 2);
  }

  _limb(geo, mat, x, y, drop) {
    const pivot = new THREE.Group();
    pivot.position.set(x, y, 0);
    const m = new THREE.Mesh(geo, mat);
    m.position.y = -drop;
    pivot.add(m);
    return pivot;
  }

  spawn(playerPos, count = 4, enemies = [], passive = false) {
    const team = 0;
    for (let k = 0; k < count; k++) {
      if (this.clones.length >= MAX_CLONES) this._pop(this.clones[0], false);
      const g = new THREE.Group();
      const torso = new THREE.Mesh(this._torsoGeo, this.mat);
      torso.position.y = 1.18;
      g.add(torso);
      const head = new THREE.Mesh(this._headGeo, this.matCore);
      head.position.y = 1.74;
      g.add(head);
      const crest = new THREE.Mesh(this._headTopGeo, this.matCore);
      crest.position.y = 1.95;
      g.add(crest);
      const armL = this._limb(this._armGeo, this.mat, 0.3, 1.42, 0.34);
      const armR = this._limb(this._armGeo, this.mat, -0.3, 1.42, 0.34);
      const legL = this._limb(this._legGeo, this.mat, 0.12, 0.86, 0.36);
      const legR = this._limb(this._legGeo, this.mat, -0.12, 0.86, 0.36);
      g.add(armL, armR, legL, legR);
      // ghost gada in the right hand
      const gada = new THREE.Mesh(this._gadaGeo, this.matCore);
      gada.position.set(0, -0.5, 0.16);
      gada.rotation.x = 0.5;
      armR.add(gada);

      const ring = new THREE.Mesh(this._ringGeo, this.mat);
      ring.position.y = 0.08;
      g.add(ring);

      const a = (k / count) * Math.PI * 2 + Math.random() * 0.5;
      const r = 1.6 + Math.random() * 1.8;
      const x = playerPos.x + Math.cos(a) * r, z = playerPos.z + Math.sin(a) * r;
      g.position.set(x, terrainHeight(x, z), z);
      g.scale.setScalar(0.05);
      this.scene.add(g);
      const c = {
        g, ring, torso, head, armL, armR, legL, legR,
        pos: new THREE.Vector3(x, 0, z),
        vel: new THREE.Vector3(),
        team,
        isClone: true,
        dead: false,
        get hp() { return 1; },
        get maxHp() { return 1; },
        life: 7.5,
        age: 0,
        phase: Math.random() * 6,
        spawnK: 0,
        orbit: Math.random() * Math.PI * 2,
        orbitDir: Math.random() < 0.5 ? 1 : -1,
        run: 12 + Math.random() * 3,
        hit: 0,
        passive,
      };
      this.clones.push(c);
    }
    if (this.fx) {
      const p = new THREE.Vector3(playerPos.x, 1.2, playerPos.z);
      this.fx.sparkBurst(p, { count: 30, color: 0xc58bff, speed: 7, size: 0.7, life: 0.8, gravity: -1, up: 0.6 });
      this.fx.pulseRing(new THREE.Vector3(playerPos.x, 0.1, playerPos.z), 5.5, 0xc58bff, 0.5, 0.1);
    }
    this.audio?.sfx?.('cloneCast');
  }

  _pop(c, fxOn = true) {
    const i = this.clones.indexOf(c);
    if (i >= 0) this.clones.splice(i, 1);
    c.dead = true;
    this.scene.remove(c.g);
    if (fxOn && this.fx) {
      this.fx.sparkBurst(new THREE.Vector3(c.pos.x, 1.2, c.pos.z), { count: 14, color: 0xe1b8ff, speed: 5, size: 0.6, life: 0.55, gravity: -0.5, up: 0.4 });
      this.fx.pulseRing(new THREE.Vector3(c.pos.x, 0.1, c.pos.z), 1.6, 0xc58bff, 0.4, 0.1);
    }
    if (!fxOn || c.hit >= 0) this.audio?.sfx?.('cloneCast', { gain: 0.35 });
  }

  /** Called by the arena when an arrow hits a clone. */
  popClone(c) { this._pop(c, true); }

  clear() {
    for (const c of this.clones) { c.dead = true; this.scene.remove(c.g); }
    this.clones.length = 0;
  }

  update(dt, time, { enemies = [] } = {}) {
    for (let i = this.clones.length - 1; i >= 0; i--) {
      const c = this.clones[i];
      c.age += dt;
      c.life -= dt;
      if (c.life <= 0) { this._pop(c, true); continue; }

      // pick a living enemy to harry
      let tgt = null, best = Infinity;
      for (const e of enemies) {
        if (!e || e.dead) continue;
        const d = Math.hypot(e.pos.x - c.pos.x, e.pos.z - c.pos.z);
        if (d < best) { best = d; tgt = e; }
      }

      let wx, wz;
      if (tgt) {
        // spiral around the target then dart in
        c.orbit += dt * 2.6 * c.orbitDir;
        const want = best > 7 ? 0 : 3.4 + 1.2 * Math.sin(c.orbit * 0.7);
        wx = tgt.pos.x + Math.cos(c.orbit) * want;
        wz = tgt.pos.z + Math.sin(c.orbit) * want;
        if (best < 1.8) {
          // clone burst on contact (replayed remote clones never deal damage)
          if (!c.passive) this.onHit(tgt, 7, 'clone');
          this._pop(c, true);
          continue;
        }
      } else {
        wx = c.pos.x + Math.cos(c.orbit + time * 0.6) * 3;
        wz = c.pos.z + Math.sin(c.orbit + time * 0.6) * 3;
      }
      const dx = wx - c.pos.x, dz = wz - c.pos.z;
      const dl = Math.hypot(dx, dz) || 1;
      const sp = c.run * (dl > 1 ? 1 : 0.4);
      c.vel.x += ((dx / dl) * sp - c.vel.x) * Math.min(1, dt * 7);
      c.vel.z += ((dz / dl) * sp - c.vel.z) * Math.min(1, dt * 7);
      c.pos.x += c.vel.x * dt;
      c.pos.z += c.vel.z * dt;
      c.pos.x = Math.max(-50, Math.min(50, c.pos.x));
      c.pos.z = Math.max(-50, Math.min(50, c.pos.z));
      const y = terrainHeight(c.pos.x, c.pos.z);
      const vsp = Math.hypot(c.vel.x, c.vel.z);
      const gait = Math.min(1, vsp / 8);
      c.phase += dt * (5 + vsp * 0.9);
      const swing = Math.sin(c.phase) * 0.72 * gait;
      c.legL.rotation.x = swing;
      c.legR.rotation.x = -swing;
      c.armL.rotation.x = -swing * 0.7 - 0.15;
      c.armR.rotation.x = swing * 0.45 - 0.35;
      const bob = Math.abs(Math.sin(c.phase)) * 0.05 * gait;
      c.g.position.set(c.pos.x, y + bob, c.pos.z);
      c.g.rotation.y = Math.atan2(c.vel.x, c.vel.z);
      c.ring.rotation.y += dt * 3;
      c.ring.scale.setScalar(1 + Math.sin(time * 8 + c.orbit) * 0.12);
      c.torso.rotation.x = 0.08 * gait;
      // spawn grow-in + fade-out near the end of life
      c.spawnK = Math.min(1, c.spawnK + dt * 5);
      const k = Math.min(1, c.life / 1.2);
      const sc = Math.max(0.05, c.spawnK * k);
      c.g.scale.setScalar(sc);
      this.mat.opacity = 0.42 + 0.14 * Math.sin(time * 18 + c.orbit);
    }
  }
}
