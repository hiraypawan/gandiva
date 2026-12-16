// Arrow projectiles with gravity, trail ribbons and impact resolution.
// Impact FX differ by what was hit: armour, flesh, ground, banner, tree, shrine.

import * as THREE from 'three';

const GRAVITY = 9.8;

export class Arrow {
  constructor(scene, { origin, dir, speed, power, kind = 'normal', astra = null, damage = 10 }) {
    this.scene = scene;
    this.pos = origin.clone();
    this.vel = dir.clone().normalize().multiplyScalar(speed);
    this.power = power;
    this.kind = kind;
    this.astra = astra;
    this.damage = damage;
    this.life = 4;
    this.dead = false;
    this.prev = this.pos.clone();

    const g = new THREE.Group();
    const shaft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.012, 0.012, 1.0, 5),
      new THREE.MeshStandardMaterial({ color: kind === 'normal' ? 0xcaa46a : astra?.color ?? 0xffffff, emissive: astra ? new THREE.Color(astra.color) : 0x000000, emissiveIntensity: astra ? 1.2 : 0 }),
    );
    shaft.rotation.x = Math.PI / 2;
    g.add(shaft);
    const head = new THREE.Mesh(
      new THREE.ConeGeometry(0.035, 0.13, 6),
      new THREE.MeshStandardMaterial({ color: 0xffe7a8, metalness: 0.85, roughness: 0.25, emissive: astra ? new THREE.Color(astra.color2) : 0x000000, emissiveIntensity: astra ? 1.5 : 0 }),
    );
    head.rotation.x = -Math.PI / 2;
    head.position.z = -0.56;
    g.add(head);
    const fletch = new THREE.Mesh(new THREE.PlaneGeometry(0.09, 0.16),
      new THREE.MeshStandardMaterial({ color: 0xd9b25e, side: THREE.DoubleSide }));
    fletch.position.z = 0.42;
    g.add(fletch);
    if (astra) {
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({
        color: new THREE.Color(astra.color), transparent: true, opacity: 0.8,
        blending: THREE.AdditiveBlending, depthWrite: false,
      }));
      glow.scale.setScalar(0.9);
      g.add(glow);
      this.light = new THREE.PointLight(astra.color, 8, 6, 2);
      g.add(this.light);
    }
    g.position.copy(this.pos);
    g.lookAt(this.pos.clone().add(this.vel));
    scene.add(g);
    this.mesh = g;

    // trail ribbon
    this.trailPts = [];
    this.trailGeo = new THREE.BufferGeometry();
    this.trailPos = new Float32Array(20 * 3);
    this.trailGeo.setAttribute('position', new THREE.BufferAttribute(this.trailPos, 3));
    this.trail = new THREE.Line(this.trailGeo, new THREE.LineBasicMaterial({
      color: astra?.color ?? 0xffe0a0, transparent: true, opacity: astra ? 0.9 : 0.4,
      blending: THREE.AdditiveBlending,
    }));
    this.trail.frustumCulled = false;
    scene.add(this.trail);
  }

  update(dt) {
    if (this.dead) return;
    this.prev.copy(this.pos);
    this.vel.y -= GRAVITY * 0.55 * dt;
    this.pos.addScaledVector(this.vel, dt);
    this.life -= dt;
    this.mesh.position.copy(this.pos);
    this.mesh.lookAt(this.pos.clone().add(this.vel));

    this.trailPts.unshift(this.pos.clone());
    if (this.trailPts.length > 20) this.trailPts.pop();
    for (let i = 0; i < 20; i++) {
      const p = this.trailPts[Math.min(i, this.trailPts.length - 1)];
      if (!p) break;
      const fade = 1 - i / 20;
      this.trailPos[i * 3] = p.x + (Math.random() - 0.5) * 0.02 * fade;
      this.trailPos[i * 3 + 1] = p.y + (Math.random() - 0.5) * 0.02 * fade;
      this.trailPos[i * 3 + 2] = p.z + (Math.random() - 0.5) * 0.02 * fade;
    }
    this.trailGeo.attributes.position.needsUpdate = true;
    if (this.light) this.light.intensity = 8 * Math.min(1, this.life);

    if (this.life <= 0 || this.pos.y < -2) this.kill();
  }

  kill() {
    if (this.dead) return;
    this.dead = true;
    this.scene.remove(this.mesh, this.trail);
    this.mesh.traverse((o) => { o.geometry?.dispose?.(); o.material?.dispose?.(); });
    this.trail.geometry.dispose(); this.trail.material.dispose();
  }
}

/** Manage the arrow pool: creation, updates, collision against targets + world. */
export class ArrowSystem {
  constructor(scene, { env, boss, player, fx, audio, onBossHit, onPlayerHit } = {}) {
    this.scene = scene; this.env = env; this.boss = boss; this.player = player;
    this.fx = fx; this.audio = audio;
    this.onBossHit = onBossHit ?? (() => {});
    this.onPlayerHit = onPlayerHit ?? (() => {});
    this.arrows = [];
    this.bossArrows = [];
  }

  spawn(opts) {
    const a = new Arrow(this.scene, opts);
    (opts.fromBoss ? this.bossArrows : this.arrows).push(a);
    return a;
  }

  update(dt) {
    for (const list of [this.arrows, this.bossArrows]) {
      for (const a of list) {
        a.update(dt);
        if (a.dead) continue;
        // collision with ground
        const gh = this.env ? groundY(this.env, a.pos.x, a.pos.z) : 0;
        if (a.pos.y <= gh + 0.05) {
          this.fx?.impact('ground', a.pos.clone(), a);
          this.audio?.sfx('hitGround');
          a.kill();
          continue;
        }
        // boss hit by player's arrows
        if (list === this.arrows && this.boss && !this.boss.dead) {
          const bp = this.boss.pos.clone().add(new THREE.Vector3(0, 1.1, 0));
          if (a.pos.distanceTo(bp) < 1.0) {
            this.fx?.impact('armor', a.pos.clone(), a);
            this.audio?.sfx('hitArmor');
            this.onBossHit(a);
            a.kill();
            continue;
          }
        }
        // player hit by boss arrows
        if (list === this.bossArrows && this.player && !this.player.dead) {
          const pp = this.player.pos.clone().add(new THREE.Vector3(0, 1.4, 0));
          if (a.pos.distanceTo(pp) < 0.6) {
            this.audio?.sfx('hitFlesh');
            this.onPlayerHit(a);
            a.kill();
            continue;
          }
        }
        // trees / shrine / banners: treat as obstacles at some distance
        if (this.env) {
          const sp = this.env.shrinePos;
          if (sp && a.pos.distanceTo(sp.clone().add(new THREE.Vector3(0, 2, 0))) < 4.5) {
            this.fx?.impact('stone', a.pos.clone(), a);
            this.audio?.sfx('hitGround');
            a.kill();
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

function groundY(env, x, z) {
  return env.ground ? sampleGround(env, x, z) : 0;
}

function sampleGround(env, x, z) {
  // approximate height by raycasting downward against terrain mesh is costly;
  // instead reuse the analytic height function exported by the environment.
  return env.heightAt ? env.heightAt(x, z) : 0;
}
