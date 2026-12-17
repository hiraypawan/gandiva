import * as THREE from 'three';
import { buildHumanoid } from '../world/humanoid.js';

/** Prefer reachable opponents; fall back to the nearest if all are screened. */
export function selectBotTarget(position, units, teamId, arena) {
  return units
    .filter((unit) => unit.alive && unit.teamId !== teamId)
    .sort((a, b) => {
      const score = (unit) => {
        const from = position.clone().add(new THREE.Vector3(0, 1.2, 0));
        const to = unit.position.clone().add(new THREE.Vector3(0, unit.centerY ?? 1.2, 0));
        const blocked = arena?.segmentBlocked(from, to) ?? false;
        return position.distanceToSquared(unit.position) + (blocked ? 150 : 0);
      };
      return score(a) - score(b);
    })[0] ?? null;
}

/** Pick a local steering direction that favors progress while clearing arena blockers. */
export function chooseBotSteering(position, desired, blockers = [], radius = 0.42) {
  if (desired.lengthSq() < 1e-6) return new THREE.Vector3();
  const forward = desired.clone().setY(0).normalize();
  const candidates = [0, 0.45, -0.45, 0.9, -0.9, 1.35, -1.35, Math.PI, 2.1, -2.1]
    .map((angle) => forward.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), angle));
  let best = forward, bestScore = -Infinity;
  for (const direction of candidates) {
    const probe = position.clone().addScaledVector(direction, 1.8);
    let penalty = 0;
    for (const b of blockers) {
      const dx = Math.max(Math.abs(probe.x - b.x) - b.halfX, 0);
      const dz = Math.max(Math.abs(probe.z - b.z) - b.halfZ, 0);
      const clearance = Math.hypot(dx, dz);
      if (clearance < radius + 0.75) penalty += (radius + 0.75 - clearance) * 2.2;
    }
    // Keep agents inside the playable stage and gently prefer forward progress.
    const edge = Math.max(Math.abs(probe.x), Math.abs(probe.z));
    if (edge > 18) penalty += (edge - 18) * 2.5;
    const score = direction.dot(forward) - penalty;
    if (score > bestScore) { bestScore = score; best = direction; }
  }
  return best.clone();
}

/** Lightweight offline teammate/opponent agent for the 2v2 mode proof. */
export class SquadBot {
  constructor(scene, { id, team, position, targetUnits, arrows, arena, camera, onDeath } = {}) {
    this.id = id;
    this.team = team;
    this.teamId = team;
    this.scene = scene;
    this.targetUnits = targetUnits;
    this.arrows = arrows;
    this.arena = arena;
    this.camera = camera;
    this.onDeath = onDeath;
    this.hp = 100;
    this.maxHp = 100;
    this.alive = true;
    this.state = 'seek';
    this.phase = id * 1.37;
    this.shotTimer = 0.7 + id * 0.31;
    this.tellTimer = 0;
    this.recoverTimer = 0;
    this.pos = new THREE.Vector3(...position);
    this.position = this.pos;

    this.rig = buildHumanoid({
      skin: team === 'blue' ? 0x8b6d55 : 0x735847,
      cloth: team === 'blue' ? 0x4f9a91 : 0x984d57,
      cloth2: team === 'blue' ? 0x243b53 : 0x38233e,
      hair: 0x11191b,
      scale: 0.98,
      crown: false,
      quiver: true,
      bowColor: team === 'blue' ? 0x64b9ad : 0xc67883,
    });
    this.root = this.rig.root;
    this.root.position.copy(this.pos);
    this.scene.add(this.root);

    const color = team === 'blue' ? 0x68d8c4 : 0xff6f73;
    this.ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.58, 0.045, 6, 28),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.86 }),
    );
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = 0.09;
    this.root.add(this.ring);
    this.tell = new THREE.Mesh(
      new THREE.TorusGeometry(0.84, 0.035, 6, 32),
      new THREE.MeshBasicMaterial({ color: 0xffd987, transparent: true, opacity: 0.9 }),
    );
    this.tell.rotation.x = -Math.PI / 2;
    this.tell.position.y = 0.13;
    this.tell.visible = false;
    this.root.add(this.tell);
  }

  get target() {
    return selectBotTarget(this.pos, this.targetUnits, this.teamId, this.arena);
  }

  takeDamage(amount) {
    if (!this.alive) return;
    this.hp = Math.max(0, this.hp - amount);
    if (this.hp === 0) {
      this.alive = false;
      this.state = 'down';
      this.root.visible = false;
      this.onDeath?.(this);
    }
  }

  update(dt, now) {
    if (!this.alive) return;
    const target = this.target;
    if (!target) return;
    const delta = target.position.clone().sub(this.pos).setY(0);
    const distance = delta.length() || 1;
    const direction = delta.clone().normalize();
    const desiredRange = this.teamId === 'blue' ? 12 : 13;
    const desired = new THREE.Vector3();
    if (distance > desiredRange + 2.5) desired.addScaledVector(direction, 1);
    else if (distance < desiredRange - 3.5) desired.addScaledVector(direction, -0.68);
    const side = new THREE.Vector3(-direction.z, 0, direction.x);
    desired.addScaledVector(side, Math.sin(now * 1.1 + this.phase) * 0.2);
    const velocity = chooseBotSteering(this.pos, desired, this.arena?.blockers);
    if (velocity.lengthSq() > 0) {
      velocity.multiplyScalar(2.8);
      this.pos.addScaledVector(velocity, dt);
      this.arena?.resolveXZ(this.pos, 0.42);
      this.root.position.copy(this.pos);
    }

    const face = Math.atan2(direction.x, direction.z);
    this.root.rotation.y += Math.atan2(Math.sin(face - this.root.rotation.y), Math.cos(face - this.root.rotation.y)) * Math.min(1, dt * 5);
    this.phase += dt * (velocity.length() > 0.2 ? 5.5 : 1.2);
    this.rig.hips.rotation.x = Math.sin(this.phase) * 0.06;
    this.rig.chest.rotation.x = this.state === 'aim' ? -0.06 : 0;

    this.shotTimer -= dt;
    this.tellTimer = Math.max(0, this.tellTimer - dt);
    this.recoverTimer = Math.max(0, this.recoverTimer - dt);
    this.tell.visible = this.tellTimer > 0;
    if (this.tell.visible) this.tell.scale.setScalar(0.92 + 0.1 * Math.sin(now * 9));

    if (this.state === 'aim' && this.tellTimer <= 0) {
      const origin = this.pos.clone().add(new THREE.Vector3(0, 1.52, 0));
      const aimPoint = target.position.clone().add(new THREE.Vector3(0, 1.15, 0));
      const dir = aimPoint.sub(origin).normalize();
      this.arrows.spawn({
        origin, dir, speed: 27, damage: 9, power: 0.65,
        fromBoss: this.teamId === 'red', teamId: this.teamId,
      });
      this.state = 'recover';
      this.recoverTimer = this.teamId === 'red' ? 1.45 : 1.65;
      this.shotTimer = this.recoverTimer;
    } else if (this.state === 'recover' && this.shotTimer <= 0) {
      this.state = 'aim';
      this.tellTimer = this.teamId === 'red' ? 0.72 : 0.86;
      this.tell.visible = true;
    } else if (this.state === 'seek' && this.shotTimer <= 0) {
      this.state = 'aim';
      this.tellTimer = 0.72;
    }
  }
}
