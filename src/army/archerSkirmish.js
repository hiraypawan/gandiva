import * as THREE from 'three';
import { buildHumanoid } from '../world/humanoid.js';

const FORMATION = [
  [-8, -12], [-3, -18], [3, -18], [8, -12],
  [-13, -25], [-5, -29], [5, -29], [13, -25],
];

/** Small, readable offline encounter: eight anonymous arena archers with fair telegraphed volleys. */
export class ArcherSkirmish {
  constructor(scene, { arrows, player, arena, fx, audio, onDamagePlayer, onComplete } = {}) {
    this.scene = scene;
    this.arrows = arrows;
    this.player = player;
    this.arena = arena;
    this.fx = fx;
    this.audio = audio;
    this.onDamagePlayer = onDamagePlayer;
    this.onComplete = onComplete;
    this.enemies = [];
    this.done = false;
    this.elapsed = 0;
    this._build();
    arrows.targets = this.enemies;
  }

  _build() {
    for (let i = 0; i < FORMATION.length; i++) {
      const [x, z] = FORMATION[i];
      const rig = buildHumanoid({
        skin: 0x8b5d42, cloth: 0x477e79, cloth2: 0x243349,
        hair: 0x21160f, scale: 1.05, crown: false, quiver: true, bowColor: 0x69401f,
      });
      const root = rig.root;
      root.position.set(x, 0, z);
      root.rotation.y = Math.PI;
      this.scene.add(root);
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.67, 0.035, 6, 28),
        new THREE.MeshBasicMaterial({ color: 0xff6748, transparent: true, opacity: 0.88 }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.1;
      root.add(ring);
      ring.visible = false;
      const barBack = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.1), new THREE.MeshBasicMaterial({ color: 0x210e0a, transparent: true, opacity: 0.88, depthTest: false }));
      barBack.position.set(0, 2.72, 0);
      barBack.renderOrder = 20;
      root.add(barBack);
      const barFill = new THREE.Mesh(new THREE.PlaneGeometry(0.84, 0.055), new THREE.MeshBasicMaterial({ color: 0xc65338, depthTest: false }));
      barFill.position.set(0, 2.72, 0.01);
      barFill.renderOrder = 21;
      barBack.add(barFill);
      this.enemies.push({
        id: i, root, rig, ring, barFill, hp: 60, maxHp: 60,
        alive: true, state: 'aim', timer: 0.85 + i * 0.32,
        phase: i * 1.7,
        home: new THREE.Vector3(x, 0, z),
      });
    }
  }

  get remaining() { return this.enemies.reduce((n, e) => n + (e.alive ? 1 : 0), 0); }

  damage(enemy, amount, arrow) {
    if (!enemy?.alive) return;
    enemy.hp = Math.max(0, enemy.hp - amount);
    enemy.barFill.scale.x = Math.max(0.001, enemy.hp / enemy.maxHp);
    enemy.barFill.position.x = -0.42 * (1 - enemy.hp / enemy.maxHp);
    this.fx?.impact('armor', arrow.pos.clone(), arrow, { scale: arrow.astra ? 1.35 : 0.8 });
    if (arrow.astra) this.fx?.astraBurst(arrow.pos.clone(), arrow.astra, { scale: 0.6, mandala: false });
    if (enemy.hp <= 0) {
      enemy.alive = false;
      enemy.root.visible = false;
      this.fx?.sparkBurst(new THREE.Vector3(enemy.home.x, 1.1, enemy.home.z), {
        count: 18, color: 0xffc46a, speed: 4, size: 0.35, life: 0.55, gravity: 2,
      });
      this.audio?.sfx?.('hitArmor');
      if (!this.remaining && !this.done) {
        this.done = true;
        this.onComplete?.();
      }
    }
  }

  update(dt) {
    if (this.done) return;
    this.elapsed += dt;
    const target = this.player.pos;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const dx = target.x - e.root.position.x;
      const dz = target.z - e.root.position.z;
      const dist = Math.hypot(dx, dz) || 1;
      const yaw = Math.atan2(dx, dz);
      e.root.rotation.y += (yaw - e.root.rotation.y + Math.PI * 3) % (Math.PI * 2) - Math.PI;
      e.phase += dt * 5;
      e.rig.hips.rotation.x = Math.sin(e.phase) * 0.025;
      e.rig.chest.rotation.x = e.state === 'aim' ? -0.035 : Math.sin(e.phase) * 0.018;

      // Keep a loose firing line instead of rushing into the player's camera.
      const desired = 15 + (e.id % 3) * 2;
      if (dist > desired + 4) {
        e.root.position.x += (dx / dist) * Math.min(1, dt * 1.05);
        e.root.position.z += (dz / dist) * Math.min(1, dt * 1.05);
      } else if (dist < desired - 4) {
        e.root.position.x -= (dx / dist) * Math.min(1, dt * 0.7);
        e.root.position.z -= (dz / dist) * Math.min(1, dt * 0.7);
      }
      this.arena?.resolveXZ(e.root.position, 0.42);
      e.root.position.y = Math.max(0, this.scene.userData.heightAt?.(e.root.position.x, e.root.position.z) ?? 0);

      e.timer -= dt;
      if (e.state === 'aim') {
        e.ring.visible = true;
        e.ring.scale.setScalar(0.82 + 0.2 * Math.sin(this.elapsed * 8));
        if (e.timer <= 0) {
          e.state = 'recover';
          e.timer = 3.0;
          e.ring.visible = false;
          if (dist < 42) {
            const origin = new THREE.Vector3(e.root.position.x, 1.55, e.root.position.z);
            const aim = new THREE.Vector3(target.x, target.y - 0.2, target.z).sub(origin).normalize();
            this.arrows.spawn({ origin, dir: aim, speed: 23, damage: 5, power: 0.5, fromBoss: true, kind: 'normal' });
          }
        }
      } else if (e.timer <= 0) {
        e.state = 'aim';
        e.timer = 1.05 + (e.id % 4) * 0.12;
      }
    }
  }

  dispose() {
    this.arrows.targets = [];
    for (const e of this.enemies) {
      this.scene.remove(e.root);
      e.root.traverse((obj) => {
        if (obj.geometry && obj.geometry !== undefined) obj.geometry.dispose();
        if (obj.material) {
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const m of mats) m.dispose?.();
        }
      });
    }
    this.enemies.length = 0;
  }
}
