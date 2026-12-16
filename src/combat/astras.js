// The twelve astras of Gandiva, bound to 1..9, 0, -, =.
// Each astra is data + a spawn function that builds its visual effect and
// returns an object the combat system updates every frame.

import * as THREE from 'three';

export const ASTRA_KEYS = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0', 'Minus', 'Equal'];

export const ASTRAS = [
  {
    id: 'agni', name: 'Agneyastra', deva: 'Agni', color: 0xff6a1e, color2: 0xffd24a,
    cost: 22, cooldown: 2.5, damage: 34, radius: 7.5, duration: 2.2,
    lore: 'The fire weapon: a line of flame that answers the arrow.',
    kind: 'burst',
  },
  {
    id: 'varuna', name: 'Varunastra', deva: 'Varuna', color: 0x3fa7ff, color2: 0xbfe8ff,
    cost: 20, cooldown: 2.2, damage: 26, radius: 6.5, duration: 1.8,
    lore: 'The water weapon: it drowns fire and drives back what it touches.',
    kind: 'burst',
  },
  {
    id: 'vayu', name: 'Vayavyastra', deva: 'Vayu', color: 0xbfe6d9, color2: 0xffffff,
    cost: 16, cooldown: 1.8, damage: 18, radius: 9, duration: 2.5,
    lore: 'The wind weapon: it scatters arrows and casts dust in the eye.',
    kind: 'cone',
  },
  {
    id: 'naga', name: 'Nagastra', deva: 'Nagas', color: 0x54d16b, color2: 0xd8ffcf,
    cost: 24, cooldown: 3.0, damage: 30, radius: 3, duration: 3.5,
    lore: 'The serpent weapon: the arrow turns in the air and binds its mark.',
    kind: 'homing',
  },
  {
    id: 'gandharva', name: 'Gandharvastra', deva: 'Gandharvas', color: 0xc58bff, color2: 0xffe1ff,
    cost: 18, cooldown: 3.5, damage: 8, radius: 8, duration: 4,
    lore: 'The illusion weapon: false sights and false sounds.',
    kind: 'field',
  },
  {
    id: 'sammohana', name: 'Sammohanastra', deva: 'Sammohana', color: 0xffd0e6, color2: 0xfff6fb,
    cost: 26, cooldown: 5, damage: 6, radius: 8.5, duration: 2,
    lore: 'The stupefying weapon: it stills the mind it falls on.',
    kind: 'field',
  },
  {
    id: 'indra', name: 'Aindrastra', deva: 'Indra', color: 0x8fb4ff, color2: 0xffffff,
    cost: 30, cooldown: 4, damage: 40, radius: 6, duration: 1.4,
    lore: 'The thunderbolt: the sky comes down in arcs of light.',
    kind: 'chain',
  },
  {
    id: 'brahma', name: 'Brahmastra', deva: 'Brahma', color: 0xffe9b0, color2: 0xffffff,
    cost: 45, cooldown: 9, damage: 65, radius: 11, duration: 8,
    lore: 'The weapon of Brahma: its charge is long, and its light is not.',
    kind: 'nuke',
  },
  {
    id: 'rudra', name: 'Rudrastra', deva: 'Rudra', color: 0xff3b30, color2: 0xffb199,
    cost: 32, cooldown: 6, damage: 22, radius: 10, duration: 6,
    lore: 'The storm weapon: the field itself becomes his roar.',
    kind: 'storm',
  },
  {
    id: 'anjalika', name: 'Anjalika', deva: 'the finisher', color: 0xffc94a, color2: 0xfff4cf,
    cost: 0, cooldown: 6, damage: 90, radius: 4, duration: 3,
    lore: 'The arrow of the ending. Only when the enemy is spent.',
    kind: 'execute',
  },
  {
    id: 'pashupata', name: 'Pashupatastra', deva: 'Shiva', color: 0x9d6bff, color2: 0xffe9c9,
    cost: 60, cooldown: 14, damage: 120, radius: 14, duration: 5,
    lore: 'The ultimate weapon of Shiva: one use in a battle.',
    kind: 'ultimate',
  },
  {
    id: 'brahmashira', name: 'Brahmashira', deva: 'Brahma', color: 0xff8a5c, color2: 0xffffff,
    cost: 50, cooldown: 12, damage: 100, radius: 12, duration: 4,
    lore: 'The last resort: it takes from you as it takes from all.',
    kind: 'nuke',
  },
];

export const ASTRA_BY_ID = Object.fromEntries(ASTRAS.map((a) => [a.id, a]));

const texCache = new Map();
function glowTexture() {
  if (texCache.has('glow')) return texCache.get('glow');
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.25, 'rgba(255,255,255,0.65)');
  grad.addColorStop(0.6, 'rgba(255,255,255,0.15)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  texCache.set('glow', t);
  return t;
}

function sparkTexture() {
  if (texCache.has('spark')) return texCache.get('spark');
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.4, 'rgba(255,255,255,0.5)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.beginPath(); g.arc(32, 32, 32, 0, Math.PI * 2); g.fill();
  const t = new THREE.CanvasTexture(c);
  texCache.set('spark', t);
  return t;
}

// ------------------------------------------------------------------ effects

/** A short-lived additive glow sprite + light + ring shockwave. */
export class AstraBurst {
  constructor(scene, pos, astra, { scale = 1, onDone } = {}) {
    this.scene = scene; this.pos = pos.clone(); this.astra = astra;
    this.scale = scale; this.onDone = onDone;
    this.t = 0; this.life = 0.9 + astra.duration * 0.15;
    this.done = false;

    const group = new THREE.Group();
    group.position.copy(pos);

    const glowMat = new THREE.SpriteMaterial({
      map: glowTexture(), color: new THREE.Color(astra.color),
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    this.glow = new THREE.Sprite(glowMat);
    this.glow.scale.setScalar(1.5 * scale);
    group.add(this.glow);

    const coreMat = new THREE.SpriteMaterial({
      map: glowTexture(), color: new THREE.Color(astra.color2),
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    this.core = new THREE.Sprite(coreMat);
    this.core.scale.setScalar(0.8 * scale);
    group.add(this.core);

    // expanding ground ring
    const ringGeo = new THREE.RingGeometry(0.8, 1.0, 48);
    ringGeo.rotateX(-Math.PI / 2);
    this.ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({
      color: astra.color, transparent: true, opacity: 0.85, side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    this.ring.position.y = -pos.y + 0.06;
    group.add(this.ring);

    // vertical pillar of light
    const pillarGeo = new THREE.CylinderGeometry(0.5, 1.0, 12, 12, 1, true);
    this.pillar = new THREE.Mesh(pillarGeo, new THREE.MeshBasicMaterial({
      color: astra.color2, transparent: true, opacity: 0.5, side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    this.pillar.position.y = 5.5;
    group.add(this.pillar);

    this.light = new THREE.PointLight(astra.color, 40 * scale, 20 * scale, 2);
    this.light.position.y = 1;
    group.add(this.light);

    // sparks
    const N = 60;
    const pg = new THREE.BufferGeometry();
    const pp = new Float32Array(N * 3);
    this.vel = [];
    for (let i = 0; i < N; i++) {
      pp[i * 3] = 0; pp[i * 3 + 1] = 0.5; pp[i * 3 + 2] = 0;
      const dir = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.9, Math.random() - 0.5).normalize();
      this.vel.push(dir.multiplyScalar(3 + Math.random() * 9 * scale));
    }
    pg.setAttribute('position', new THREE.BufferAttribute(pp, 3));
    this.sparks = new THREE.Points(pg, new THREE.PointsMaterial({
      size: 0.22 * scale, map: sparkTexture(), color: astra.color2,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    group.add(this.sparks);

    scene.add(group);
    this.group = group;
  }

  update(dt) {
    if (this.done) return;
    this.t += dt;
    const k = Math.min(1, this.t / this.life);
    const e = 1 - Math.pow(1 - k, 3);
    this.glow.scale.setScalar((1.5 + e * 9) * this.scale);
    this.glow.material.opacity = (1 - k) * 0.95;
    this.core.scale.setScalar((0.8 + e * 3.2) * this.scale);
    this.core.material.opacity = (1 - k) * 1.0;
    this.ring.scale.setScalar(1 + e * this.astra.radius * 1.4);
    this.ring.material.opacity = (1 - k) * 0.8;
    this.pillar.scale.set(0.4 + e, 1 + e * 1.3, 0.4 + e);
    this.pillar.material.opacity = (1 - k) * 0.55;
    this.light.intensity = (1 - k) * 45 * this.scale;
    const pos = this.sparks.geometry.attributes.position;
    for (let i = 0; i < this.vel.length; i++) {
      const v = this.vel[i];
      v.y -= 9.8 * dt;
      pos.setXYZ(i, pos.getX(i) + v.x * dt, pos.getY(i) + v.y * dt, pos.getZ(i) + v.z * dt);
    }
    pos.needsUpdate = true;
    this.sparks.material.opacity = 1 - k;
    if (k >= 1) {
      this.done = true;
      this.scene.remove(this.group);
      this.group.traverse((o) => { o.geometry?.dispose?.(); o.material?.dispose?.(); });
      this.onDone?.();
    }
  }
}

/** A serpent arrow that homes toward a target and coils around it. */
export class SerpentArrow {
  constructor(scene, from, target, astra, onHit) {
    this.scene = scene; this.pos = from.clone(); this.target = target;
    this.astra = astra; this.t = 0; this.onHit = onHit; this.done = false;
    this.vel = target.clone().sub(from).normalize().multiplyScalar(12);
    const g = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({
      color: astra.color, emissive: astra.color, emissiveIntensity: 1.6, roughness: 0.4,
    });
    this.segs = [];
    for (let i = 0; i < 12; i++) {
      const s = new THREE.Mesh(new THREE.SphereGeometry(0.12 - i * 0.007, 8, 8), bodyMat);
      this.segs.push(s);
      g.add(s);
    }
    this.head = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.36, 8), bodyMat);
    g.add(this.head);
    this.light = new THREE.PointLight(astra.color, 12, 8, 2);
    g.add(this.light);
    scene.add(g);
    this.group = g;
    this.trail = [this.pos.clone()];
  }

  update(dt) {
    if (this.done) return;
    this.t += dt;
    const goal = this.target.clone();
    goal.y += 1.1;
    const dir = goal.sub(this.pos).normalize();
    this.vel.lerp(dir.multiplyScalar(16), Math.min(1, dt * 3.5));
    this.pos.addScaledVector(this.vel, dt);
    this.trail.unshift(this.pos.clone());
    if (this.trail.length > 22) this.trail.pop();
    this.group.position.copy(this.pos);
    this.head.position.copy(this.pos).sub(this.pos).set(0, 0, 0);
    for (let i = 0; i < this.segs.length; i++) {
      const p = this.trail[Math.min(i + 1, this.trail.length - 1)] ?? this.pos;
      this.segs[i].position.copy(p).sub(this.pos);
    }
    if (Math.random() < 0.6) {
      // no-op placeholder for future trail sparks
    }
    if (this.pos.distanceTo(this.target) < 1.4 || this.t > 3.2) {
      this.done = true;
      this.scene.remove(this.group);
      this.group.traverse((o) => { o.geometry?.dispose?.(); o.material?.dispose?.(); });
      this.onHit?.(this.target, this.astra);
    }
  }
}

/** Lightning chain between points. */
export class LightningChain {
  constructor(scene, points, astra) {
    this.scene = scene; this.t = 0; this.life = 0.5; this.done = false;
    this.bolts = [];
    const mat = new THREE.LineBasicMaterial({
      color: astra.color2, transparent: true, blending: THREE.AdditiveBlending,
    });
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i], b = points[i + 1];
      const pts = [];
      const N = 14;
      for (let j = 0; j <= N; j++) {
        const t = j / N;
        const p = a.clone().lerp(b, t);
        if (j > 0 && j < N) {
          p.x += (Math.random() - 0.5) * 1.1;
          p.y += (Math.random() - 0.5) * 1.1;
          p.z += (Math.random() - 0.5) * 1.1;
        }
        pts.push(p);
      }
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      const line = new THREE.Line(geo, mat);
      scene.add(line);
      this.bolts.push(line);
    }
    this.mat = mat;
  }
  update(dt) {
    this.t += dt;
    this.mat.opacity = Math.max(0, 1 - this.t / this.life);
    if (this.t > this.life) {
      this.done = true;
      for (const b of this.bolts) { this.scene.remove(b); b.geometry.dispose(); }
      this.mat.dispose();
    }
  }
}

/** The slow-motion "instant" freeze-frame overlay for big astra hits. */
export class MandalaOverlay {
  constructor(scene, pos, astra) {
    this.scene = scene; this.t = 0; this.life = 0.7; this.done = false;
    const mat = new THREE.SpriteMaterial({
      map: glowTexture(), color: new THREE.Color(astra.color2),
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    this.sprite = new THREE.Sprite(mat);
    this.sprite.position.copy(pos).add(new THREE.Vector3(0, 1.4, 0));
    this.sprite.scale.setScalar(0.5);
    scene.add(this.sprite);
    this.geo = new THREE.RingGeometry(1.6, 1.75, 64);
    this.ring = new THREE.Mesh(this.geo, new THREE.MeshBasicMaterial({
      color: astra.color, transparent: true, side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    this.ring.position.copy(this.sprite.position);
    scene.add(this.ring);
  }
  update(dt) {
    this.t += dt;
    const k = this.t / this.life;
    this.sprite.material.opacity = Math.max(0, 1 - k);
    this.sprite.material.rotation += dt * 1.5;
    this.sprite.scale.setScalar(0.5 + k * 6);
    this.ring.rotation.z += dt * 2.4;
    this.ring.scale.setScalar(0.4 + k * 1.4);
    this.ring.material.opacity = Math.max(0, 1 - k);
    if (k >= 1) {
      this.done = true;
      this.scene.remove(this.sprite, this.ring);
      this.sprite.material.dispose(); this.ring.material.dispose(); this.geo.dispose();
    }
  }
}

export function astraForCode(code) {
  const i = ASTRA_KEYS.indexOf(code);
  return i >= 0 ? ASTRAS[i] : null;
}
