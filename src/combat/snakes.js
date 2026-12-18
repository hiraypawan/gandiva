// Nagastra: a swarm of venomous snakes. They hunt enemies, bite for 5 s,
// guard the caster when cast at your own feet, and vanish after 5 s if they
// find no target. Hard cap of 20 live snakes.

import * as THREE from 'three';
import { terrainHeight } from '../world/env.js';

const MAX_SNAKES = 20;
const LIFE = 5.0;
const SEG = 6;

export class SnakeSwarm {
  constructor(scene, { fx, audio, env, onHit } = {}) {
    this.scene = scene;
    this.fx = fx;
    this.audio = audio;
    this.env = env;
    this.onHit = onHit || (() => {});
    this.snakes = [];

    const bodyGeo = new THREE.SphereGeometry(0.16, 8, 6);
    const headGeo = new THREE.ConeGeometry(0.17, 0.5, 7);
    headGeo.rotateX(Math.PI / 2);
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0x2f9a4a, emissive: 0x1fae4a, emissiveIntensity: 1.5, roughness: 0.35, metalness: 0.2,
    });
    const hoodMat = new THREE.MeshStandardMaterial({
      color: 0xd8ff9a, emissive: 0x8aff5a, emissiveIntensity: 1.2, roughness: 0.4,
    });
    // cobra hood disc + forked tongue
    const hoodGeo = new THREE.SphereGeometry(0.2, 10, 8);
    const tongueGeo = new THREE.ConeGeometry(0.022, 0.24, 4);
    tongueGeo.rotateX(Math.PI / 2);
    const tongueMat = new THREE.MeshBasicMaterial({ color: 0xff4050 });
    this._bodyGeo = bodyGeo;
    this._headGeo = headGeo;
    this._hoodGeo = hoodGeo;
    this._tongueGeo = tongueGeo;
    this._bodyMat = bodyMat;
    this._hoodMat = hoodMat;
    this._tongueMat = tongueMat;
  }

  spawn(origin, aim, { count = 6, guard = false, passive = false } = {}) {
    const ox = origin.x, oz = origin.z;
    for (let k = 0; k < count; k++) {
      if (this.snakes.length >= MAX_SNAKES) this._remove(this.snakes[0]);
      const g = new THREE.Group();
      const segs = [];
      for (let i = 0; i < SEG; i++) {
        const s = new THREE.Mesh(this._bodyGeo, this._bodyMat);
        const sc = 1 - i * 0.09;
        s.scale.setScalar(Math.max(0.45, sc));
        g.add(s);
        segs.push(s);
      }
      const hood = new THREE.Mesh(this._hoodGeo, this._bodyMat);
      hood.scale.set(1.55, 1, 0.42);
      hood.position.set(0, 0.06, 0.14);
      g.add(hood);
      const head = new THREE.Mesh(this._headGeo, this._hoodMat);
      g.add(head);
      const tongue = new THREE.Mesh(this._tongueGeo, this._tongueMat);
      tongue.position.set(0, 0.02, 0.56);
      g.add(tongue);
      const a = Math.random() * Math.PI * 2, r = 0.4 + Math.random() * 1.0;
      const x = Math.max(-50, Math.min(50, ox + Math.cos(a) * r));
      const z = Math.max(-50, Math.min(50, oz + Math.sin(a) * r));
      const pos = new THREE.Vector3(x, terrainHeight(x, z) + 0.17, z);
      g.position.copy(pos);
      this.scene.add(g);
      const trail = [];
      for (let i = 0; i < SEG + 2; i++) trail.push(pos.clone());
      this.snakes.push({
        g, segs, head, hood, tongue, pos, trail,
        dir: new THREE.Vector3(Math.random() - 0.5, 0, Math.random() - 0.5).normalize(),
        speed: 4.1 + Math.random() * 1.5, // slower than a walking warrior: you can outrun them
        life: LIFE, guard: guard && k < Math.ceil(count / 2),
        orbit: Math.random() * Math.PI * 2,
        aim: new THREE.Vector3(aim.x, 0, aim.z),
        biteCd: 0, target: null, phase: Math.random() * 10, biteT: 0, passive,
      });
    }
    this.audio?.sfx?.('snakeHiss');
  }

  /** Cut a serpent down (Pashupatastra slash). */
  cut(s) {
    if (!s) return false;
    const i = this.snakes.indexOf(s);
    if (i < 0) return false;
    this.snakes.splice(i, 1);
    this.scene.remove(s.g);
    if (this.fx) {
      this.fx.sparkBurst(new THREE.Vector3(s.pos.x, s.pos.y + 0.25, s.pos.z), { count: 14, color: 0x8cff6a, speed: 5, size: 0.5, life: 0.6, gravity: 8 });
      this.fx.sparkBurst(new THREE.Vector3(s.pos.x, s.pos.y + 0.25, s.pos.z), { count: 8, color: 0xd7b3ff, speed: 4, size: 0.45, life: 0.45, gravity: 2 });
    }
    return true;
  }

  _remove(s) {
    const i = this.snakes.indexOf(s);
    if (i >= 0) this.snakes.splice(i, 1);
    this.scene.remove(s.g);
    // geometries and materials are shared across the swarm
  }

  clear() {
    for (const s of this.snakes) this.scene.remove(s.g);
    this.snakes.length = 0;
  }

  update(dt, time, { enemies = [], playerPos = null } = {}) {
    for (let i = this.snakes.length - 1; i >= 0; i--) {
      const s = this.snakes[i];
      s.life -= dt;
      s.biteCd -= dt;
      s.phase += dt;
      if (s.life <= 0) {
        if (this.fx) this.fx.sparkBurst(s.pos.clone().setY(s.pos.y + 0.2), { count: 6, color: 0x7aff9a, speed: 2, size: 0.4, life: 0.45, gravity: 2 });
        this._remove(s);
        continue;
      }

      // choose target: nearest living enemy (guard snakes stay near the player)
      let tgt = null, best = Infinity;
      for (const e of enemies) {
        if (!e || e.dead) continue;
        const d = Math.hypot(e.pos.x - s.pos.x, e.pos.z - s.pos.z);
        const lim = s.guard ? 9.5 : 60;
        if (d < lim && d < best) { best = d; tgt = e; }
      }
      s.target = tgt;

      let wantX, wantZ;
      if (tgt) {
        wantX = tgt.pos.x; wantZ = tgt.pos.z;
      } else if (s.guard && playerPos) {
        s.orbit += dt * 1.1;
        wantX = playerPos.x + Math.cos(s.orbit) * 2.1;
        wantZ = playerPos.z + Math.sin(s.orbit) * 2.1;
      } else {
        wantX = s.aim.x; wantZ = s.aim.z;
      }
      let dx = wantX - s.pos.x, dz = wantZ - s.pos.z;
      const d = Math.hypot(dx, dz) || 1;
      let sp = s.speed;
      if (tgt && d < 1.15 && !s.passive) {
        sp = 0;
        if (s.biteCd <= 0) {
          s.biteCd = 0.70;
          s.biteT = 0.2;
          this.onHit(tgt, 7, 'snake');
          if (this.fx) this.fx.sparkBurst(new THREE.Vector3(tgt.pos.x, 1.0, tgt.pos.z), { count: 8, color: 0x8cff6a, speed: 4, size: 0.45, life: 0.4, gravity: 6 });
          if (Math.random() < 0.4) this.audio?.sfx?.('snakeHiss', { gain: 0.6 });
        }
      } else {
        dx /= d; dz /= d;
        // deliberate snake turn
        s.dir.x += (dx - s.dir.x) * Math.min(1, dt * 3.4);
        s.dir.z += (dz - s.dir.z) * Math.min(1, dt * 3.4);
        const dl = Math.hypot(s.dir.x, s.dir.z) || 1;
        s.dir.x /= dl; s.dir.z /= dl;
      }
      s.pos.x += s.dir.x * sp * dt;
      s.pos.z += s.dir.z * sp * dt;
      s.pos.x = Math.max(-52, Math.min(52, s.pos.x));
      s.pos.z = Math.max(-52, Math.min(52, s.pos.z));
      s.pos.y = terrainHeight(s.pos.x, s.pos.z) + 0.17 + Math.abs(Math.sin(s.phase * 9)) * 0.05;

      s.trail.unshift(s.pos.clone());
      if (s.trail.length > SEG + 3) s.trail.pop();
      const yaw = Math.atan2(s.dir.x, s.dir.z);
      s.g.position.set(s.pos.x, s.pos.y, s.pos.z);
      s.g.rotation.y = yaw;
      s.biteT = Math.max(0, s.biteT - dt);
      const lunge = s.biteT > 0 ? 0.35 : 0;
      s.head.position.set(0, 0.05, 0.3 + lunge);
      s.head.rotation.x = s.biteT > 0 ? 0.5 : 0;
      s.hood.position.set(0, 0.06 + (s.biteT > 0 ? 0.04 : 0), 0.14 + lunge);
      s.hood.scale.set(1.55 + (s.biteT > 0 ? 0.35 : 0), 1, 0.42);
      // tongue flickers twice a second, thrusts forward on the bite
      const flick = s.biteT > 0 ? 1 : Math.max(0, Math.sin(s.phase * 11));
      s.tongue.position.set(0, 0.02, 0.52 + lunge + flick * 0.16);
      s.tongue.scale.set(1, 1, 0.35 + flick * 0.9);
      // slithering body along the trail
      for (let k = 0; k < SEG; k++) {
        const p = s.trail[Math.min(k + 1, s.trail.length - 1)];
        const side = Math.sin(s.phase * 14 - k * 0.9) * 0.17 * Math.min(1, k / 2);
        s.segs[k].position.set(
          (p.x - s.pos.x) + Math.cos(yaw) * side,
          0.02 + Math.max(0, 0.05 - k * 0.01),
          (p.z - s.pos.z) - Math.sin(yaw) * side,
        );
      }
    }
  }
}
