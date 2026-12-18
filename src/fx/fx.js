// Visual effects director for the battle arena.
// GPU point-sprite particle pools (additive sparks + soft dust), cached
// composite astra detonations (cached shader materials, layered shockwave +
// mandala rings, noise-eroded pillar, rising embers, scorch decal, pooled
// flash light), ribbon lightning, surface impacts and screen feedback.
// Nothing is allocated per particle or per cast that can be reused.

import * as THREE from 'three';
import { clamp, lerp, mulberry32 } from '../core/math.js';

const rng = mulberry32(0x5eed);
const R = (a = 0, b = 1) => a + (b - a) * rng();

// ---------------------------------------------------------------- textures
const _tex = {};
function glowTexture() {
  if (_tex.glow) return _tex.glow;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.16, 'rgba(255,255,255,0.86)');
  gr.addColorStop(0.42, 'rgba(255,255,255,0.3)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  _tex.glow = t;
  return t;
}

/** Fine radial rays (god-ray flash sprite). */
function rayTexture() {
  if (_tex.rays) return _tex.rays;
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.translate(128, 128);
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2 + Math.sin(i * 7.1) * 0.1;
    const len = 58 + R(0, 62);
    const w = 0.018 + R(0, 0.045);
    const gr = g.createLinearGradient(Math.cos(a) * 16, Math.sin(a) * 16, Math.cos(a) * len, Math.sin(a) * len);
    gr.addColorStop(0, 'rgba(255,255,255,0.95)');
    gr.addColorStop(0.45, 'rgba(255,255,255,0.35)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.beginPath();
    g.moveTo(Math.cos(a - w) * 16, Math.sin(a - w) * 16);
    g.lineTo(Math.cos(a) * len, Math.sin(a) * len);
    g.lineTo(Math.cos(a + w) * 16, Math.sin(a + w) * 16);
    g.closePath();
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  _tex.rays = t;
  return t;
}

// 2×2 scorch decal atlas: 0 classic burn, 1 heavy cracked burn, 2 directional
// blast streaks, 3 soft ash blotch. 512² canvas, 256 per cell.
function scorchTexture() {
  if (_tex.scorch) return _tex.scorch;
  const S = 512, C = 256;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  const rr = mulberry32(904);
  const cracks = (n, r0, r1, wMul = 1) => {
    for (let i = 0; i < n; i++) {
      let a = rr() * Math.PI * 2, r = r0 + rr() * 14;
      let x = Math.cos(a) * r, y = Math.sin(a) * r;
      g.strokeStyle = `rgba(6,3,1,${0.35 + rr() * 0.42})`;
      g.lineWidth = (1 + rr() * 2.2) * wMul;
      g.beginPath(); g.moveTo(x, y);
      const steps = 3 + (rr() * 4 | 0);
      for (let s = 0; s < steps; s++) {
        a += (rr() - 0.5) * 0.7;
        x += Math.cos(a) * (6 + rr() * 13); y += Math.sin(a) * (6 + rr() * 13);
        if (Math.hypot(x, y) > r1) break;
        g.lineTo(x, y);
      }
      g.stroke();
    }
  };
  g.lineCap = 'round';
  for (let ci = 0; ci < 4; ci++) {
    g.save();
    g.translate((ci % 2) * C + 128, ((ci / 2) | 0) * C + 128);
    if (ci === 0) {
      const gr = g.createRadialGradient(0, 0, 6, 0, 0, 128);
      gr.addColorStop(0, 'rgba(0,0,0,0.92)');
      gr.addColorStop(0.35, 'rgba(14,8,4,0.68)');
      gr.addColorStop(0.7, 'rgba(20,12,6,0.28)');
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.fillRect(-128, -128, 256, 256);
      cracks(44, 6, 122);
    } else if (ci === 1) {
      const gr = g.createRadialGradient(0, 0, 10, 0, 0, 128);
      gr.addColorStop(0, 'rgba(0,0,0,0.97)');
      gr.addColorStop(0.45, 'rgba(10,6,3,0.8)');
      gr.addColorStop(0.82, 'rgba(16,10,6,0.3)');
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.fillRect(-128, -128, 256, 256);
      cracks(90, 4, 124, 1.25);
      // pale ash ring near the rim
      g.strokeStyle = 'rgba(190,180,165,0.16)'; g.lineWidth = 7;
      g.beginPath(); g.arc(0, 0, 88, 0, Math.PI * 2); g.stroke();
    } else if (ci === 2) {
      // directional blast streaks (stretched along local X)
      g.save(); g.scale(1.55, 0.62);
      const gr = g.createRadialGradient(0, 0, 4, 0, 0, 118);
      gr.addColorStop(0, 'rgba(0,0,0,0.9)');
      gr.addColorStop(0.5, 'rgba(12,7,4,0.55)');
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.fillRect(-128, -128, 256, 256);
      g.restore();
      cracks(30, 6, 100, 0.9);
    } else {
      // soft ash blotch with flecks
      const gr = g.createRadialGradient(0, 0, 8, 0, 0, 120);
      gr.addColorStop(0, 'rgba(30,26,22,0.6)');
      gr.addColorStop(0.55, 'rgba(40,34,28,0.32)');
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.fillRect(-128, -128, 256, 256);
      for (let i = 0; i < 60; i++) {
        const a = rr() * Math.PI * 2, r = rr() * 88;
        g.fillStyle = `rgba(10,8,6,${0.25 + rr() * 0.35})`;
        g.beginPath(); g.arc(Math.cos(a) * r, Math.sin(a) * r, 1 + rr() * 3, 0, Math.PI * 2); g.fill();
      }
    }
    g.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 4;
  _tex.scorch = t;
  return t;
}

/** Inner mandala line-work (lotus petals + spokes + dotted rings), white on transparent. */
function mandalaTexture() {
  if (_tex.mandala) return _tex.mandala;
  const S = 512;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  g.translate(S / 2, S / 2);
  g.strokeStyle = 'rgba(255,255,255,0.95)';
  const circ = (r, w, a = 1) => { g.globalAlpha = a; g.lineWidth = w; g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.stroke(); };
  circ(232, 3.5); circ(222, 1.2, 0.7); circ(176, 2.2, 0.85); circ(168, 1.0, 0.5);
  circ(120, 2.6, 0.9); circ(112, 1.0, 0.55); circ(62, 2.6, 0.9); circ(54, 1.0, 0.6); circ(20, 2.0, 0.8);
  g.globalAlpha = 1;
  // spokes between rings
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    g.lineWidth = i % 2 ? 1.2 : 2.2;
    g.beginPath();
    g.moveTo(Math.cos(a) * 62, Math.sin(a) * 62);
    g.lineTo(Math.cos(a) * 112, Math.sin(a) * 112);
    g.stroke();
    g.beginPath();
    g.moveTo(Math.cos(a) * 176, Math.sin(a) * 176);
    g.lineTo(Math.cos(a) * 222, Math.sin(a) * 222);
    g.stroke();
  }
  // outer lotus petals
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    g.save(); g.rotate(a);
    g.lineWidth = 2.2; g.globalAlpha = 0.9;
    g.beginPath();
    g.moveTo(122, 0);
    g.bezierCurveTo(150, -28, 190, -26, 228, 0);
    g.bezierCurveTo(190, 26, 150, 28, 122, 0);
    g.stroke();
    g.lineWidth = 1.1; g.globalAlpha = 0.6;
    g.beginPath(); g.moveTo(132, 0); g.lineTo(218, 0); g.stroke();
    g.restore();
  }
  // inner lotus
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.2;
    g.save(); g.rotate(a);
    g.lineWidth = 2.0; g.globalAlpha = 0.85;
    g.beginPath();
    g.moveTo(64, 0); g.bezierCurveTo(82, -16, 100, -14, 118, 0); g.bezierCurveTo(100, 14, 82, 16, 64, 0);
    g.stroke(); g.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 4;
  _tex.mandala = t;
  return t;
}

// ---------------------------------------------------------------- particles
// 2×2 procedural sprite atlas: 0 smoke puff, 1 ash flake, 2 droplet, 3 ember streak.
let _pAtlas = null;
function particleAtlas() {
  if (_pAtlas) return _pAtlas;
  const S = 256, C = 128;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  g.fillStyle = '#000';
  g.fillRect(0, 0, S, S);
  const cell = (i) => { g.save(); g.translate((i % 2) * C + C / 2, Math.floor(i / 2) * C + C / 2); };
  const done = () => g.restore();
  // 0: soft smoke puff — layered blobs
  cell(0);
  for (let k = 0; k < 7; k++) {
    const a = k * 0.9, rr = 10 + (k % 3) * 9;
    const gr = g.createRadialGradient(Math.cos(a) * rr * 0.45, Math.sin(a) * rr * 0.45, 1, 0, 0, 52);
    gr.addColorStop(0, 'rgba(255,255,255,0.36)');
    gr.addColorStop(0.6, 'rgba(255,255,255,0.14)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.beginPath(); g.arc(0, 0, 54, 0, Math.PI * 2); g.fill();
  }
  done();
  // 1: ash flake — angular speck
  cell(1);
  g.fillStyle = 'rgba(255,255,255,0.92)';
  g.beginPath();
  for (let k = 0; k < 7; k++) {
    const a = k / 7 * Math.PI * 2, rr = k % 2 ? 26 : 40;
    const x = Math.cos(a) * rr, y = Math.sin(a) * rr;
    if (k === 0) g.moveTo(x, y); else g.lineTo(x, y);
  }
  g.closePath(); g.fill();
  done();
  // 2: droplet — bright core + halo ring
  cell(2);
  const dg = g.createRadialGradient(0, 0, 2, 0, 0, 44);
  dg.addColorStop(0, 'rgba(255,255,255,1)');
  dg.addColorStop(0.35, 'rgba(255,255,255,0.75)');
  dg.addColorStop(0.7, 'rgba(255,255,255,0.22)');
  dg.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = dg;
  g.beginPath(); g.arc(0, 0, 44, 0, Math.PI * 2); g.fill();
  done();
  // 3: ember streak — hot core with vertical tail
  cell(3);
  const eg = g.createLinearGradient(0, -56, 0, 56);
  eg.addColorStop(0, 'rgba(255,255,255,0)');
  eg.addColorStop(0.45, 'rgba(255,255,255,0.5)');
  eg.addColorStop(0.62, 'rgba(255,255,255,1)');
  eg.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = eg;
  g.beginPath(); g.ellipse(0, 4, 13, 46, 0, 0, Math.PI * 2); g.fill();
  done();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  _pAtlas = t;
  return t;
}

const PARTICLE_VERT = /* glsl */`
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aAlpha;
  attribute float aCell;
  attribute float aRot;
  varying vec3 vColor;
  varying float vAlpha;
  varying vec2 vCellUv;
  varying float vRot;
  varying float vDepth;
  void main() {
    vColor = aColor;
    vAlpha = aAlpha;
    vRot = aRot;
    float cx = mod(aCell, 2.0), cy = floor(aCell * 0.5);
    vCellUv = vec2(cx, 1.0 - cy) * 0.5; // 2×2 atlas (GL uv origin bottom-left)
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vDepth = -mv.z;
    gl_PointSize = min(aSize * (300.0 / max(0.15, -mv.z)), 128.0);
    gl_Position = projectionMatrix * mv;
  }
`;
const PARTICLE_FRAG = /* glsl */`
  uniform sampler2D uAtlas;
  varying vec3 vColor;
  varying float vAlpha;
  varying vec2 vCellUv;
  varying float vRot;
  varying float vDepth;
  void main() {
    vec2 p = gl_PointCoord - 0.5;
    float c = cos(vRot), s = sin(vRot);
    p = vec2(c * p.x - s * p.y, s * p.x + c * p.y);
    float d = length(p);
    if (d > 0.5) discard;
    vec2 uv = vCellUv + (p + 0.5) * 0.5;
    float shape = texture2D(uAtlas, uv).r;
    float soft = 1.0 - smoothstep(0.05, 0.5, d);
    float a = shape * soft * soft;
    float nearFade = smoothstep(0.35, 1.7, vDepth);
    gl_FragColor = vec4(vColor * vAlpha * a * 2.3 * nearFade, a * vAlpha * nearFade);
  }
`;

class ParticlePool {
  constructor(scene, { max = 2200, additive = true } = {}) {
    this.max = max;
    this.count = 0;
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.size = new Float32Array(max);
    this.alpha = new Float32Array(max);
    this.age = new Float32Array(max);
    this.life = new Float32Array(max);
    this.baseSize = new Float32Array(max);
    this.grav = new Float32Array(max);
    this.drag = new Float32Array(max);
    this.grow = new Float32Array(max);
    this.cell = new Float32Array(max);
    this.rot = new Float32Array(max);

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aCell', new THREE.BufferAttribute(this.cell, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aRot', new THREE.BufferAttribute(this.rot, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setDrawRange(0, 0);
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);

    this.material = new THREE.ShaderMaterial({
      uniforms: { uAtlas: { value: particleAtlas() } },
      vertexShader: PARTICLE_VERT,
      fragmentShader: PARTICLE_FRAG,
      transparent: true,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      depthWrite: false,
    });
    this.points = new THREE.Points(geo, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 8 : 6;
    scene.add(this.points);
    this.geo = geo;
  }

  spawn(x, y, z, vx, vy, vz, r, g, b, size, life, gravity = 0, drag = 0, grow = 0, cell = 0, rot = 0) {
    if (this.count >= this.max) return;
    const i = this.count++;
    const i3 = i * 3;
    this.pos[i3] = x; this.pos[i3 + 1] = y; this.pos[i3 + 2] = z;
    this.vel[i3] = vx; this.vel[i3 + 1] = vy; this.vel[i3 + 2] = vz;
    this.col[i3] = r; this.col[i3 + 1] = g; this.col[i3 + 2] = b;
    this.baseSize[i] = size; this.size[i] = size;
    this.life[i] = life; this.age[i] = 0;
    this.alpha[i] = 0;
    this.grav[i] = gravity; this.drag[i] = drag; this.grow[i] = grow;
    this.cell[i] = cell; this.rot[i] = rot;
  }

  _move(from, to) {
    const f3 = from * 3, t3 = to * 3;
    this.pos[t3] = this.pos[f3]; this.pos[t3 + 1] = this.pos[f3 + 1]; this.pos[t3 + 2] = this.pos[f3 + 2];
    this.vel[t3] = this.vel[f3]; this.vel[t3 + 1] = this.vel[f3 + 1]; this.vel[t3 + 2] = this.vel[f3 + 2];
    this.col[t3] = this.col[f3]; this.col[t3 + 1] = this.col[f3 + 1]; this.col[t3 + 2] = this.col[f3 + 2];
    this.baseSize[to] = this.baseSize[from];
    this.size[to] = this.size[from];
    this.life[to] = this.life[from];
    this.age[to] = this.age[from];
    this.alpha[to] = this.alpha[from];
    this.grav[to] = this.grav[from];
    this.drag[to] = this.drag[from];
    this.grow[to] = this.grow[from];
    this.cell[to] = this.cell[from];
    this.rot[to] = this.rot[from];
  }

  update(dt) {
    let i = 0;
    while (i < this.count) {
      this.age[i] += dt;
      if (this.age[i] >= this.life[i]) {
        this.count--;
        if (i !== this.count) this._move(this.count, i);
        continue;
      }
      const i3 = i * 3;
      const damp = Math.max(0, 1 - this.drag[i] * dt);
      this.vel[i3] *= damp;
      this.vel[i3 + 1] = this.vel[i3 + 1] * damp - this.grav[i] * dt;
      this.vel[i3 + 2] *= damp;
      this.pos[i3] += this.vel[i3] * dt;
      this.pos[i3 + 1] += this.vel[i3 + 1] * dt;
      this.pos[i3 + 2] += this.vel[i3 + 2] * dt;
      if (this.pos[i3 + 1] < 0.02) { this.pos[i3 + 1] = 0.02; this.vel[i3 + 1] *= -0.3; }
      const t = this.age[i] / this.life[i];
      this.alpha[i] = Math.min(1, t * 9) * Math.pow(1 - t, 1.5);
      this.size[i] = this.baseSize[i] * (1 + this.grow[i] * t * t);
      i++;
    }
    this.geo.setDrawRange(0, this.count);
    // upload only the live particle range instead of the whole pool
    const span = this.count;
    const up = (attr, n) => {
      if (attr.clearUpdateRanges) {
        attr.clearUpdateRanges();
        if (span > 0) attr.addUpdateRange(0, n);
      }
      attr.needsUpdate = true;
    };
    up(this.geo.attributes.position, span * 3);
    up(this.geo.attributes.aColor, span * 3);
    up(this.geo.attributes.aSize, span);
    up(this.geo.attributes.aAlpha, span);
    up(this.geo.attributes.aCell, span);
    up(this.geo.attributes.aRot, span);
  }

  dispose() {
    this.geo.dispose();
    this.material.dispose();
    this.points.removeFromParent();
  }
}

// ---------------------------------------------------------------- surfaces
const SURFACES = {
  ground: { sparks: 10, sparkColor: 0xffcf7a, dust: 14, dustColor: 0xb59470, decal: true, shake: 0.05 },
  armor: { sparks: 34, sparkColor: 0xffd66b, dust: 6, dustColor: 0x8b7b55, decal: false, shake: 0.14 },
  flesh: { sparks: 22, sparkColor: 0xff5a3c, dust: 10, dustColor: 0x7c2c22, decal: false, shake: 0.12 },
  stone: { sparks: 18, sparkColor: 0xffe4b0, dust: 18, dustColor: 0xb8a68e, decal: true, shake: 0.1 },
  cloth: { sparks: 14, sparkColor: 0xffb060, dust: 10, dustColor: 0xc06a2c, decal: false, shake: 0.05 },
  water: { sparks: 20, sparkColor: 0x7fd0ff, dust: 16, dustColor: 0x9fc7e8, decal: false, shake: 0.06 },
  fire: { sparks: 40, sparkColor: 0xffa22e, dust: 10, dustColor: 0x4a3324, decal: true, shake: 0.16 },
  wood: { sparks: 12, sparkColor: 0xffc070, dust: 14, dustColor: 0x9c7a50, decal: false, shake: 0.06 },
};

// ---------------------------------------------------------------- astra burst look
// Per-astra character: base layer palette spins up a mandala on the ground,
// secondary sparks, rising embers and the core shader's "feel".
const ASTRA_LOOK = {
  agni:       { sparks: 0xffb347, embers: 1.0, ground: 0xff8a2a, core: 0.9 },
  varuna:     { sparks: 0x9fe4ff, embers: 0.35, ground: 0x3fa7ff, core: 1.0 },
  vayu:       { sparks: 0xf2fff4, embers: 0.25, ground: 0xd8fff0, core: 0.8 },
  naga:       { sparks: 0x9bff9c, embers: 0.5, ground: 0x3fc45a, core: 0.95 },
  gandharva:  { sparks: 0xf2c8ff, embers: 0.6, ground: 0xc58bff, core: 1.0 },
  sammohana:  { sparks: 0xffd6ee, embers: 0.4, ground: 0xff8ad0, core: 1.0 },
  indra:      { sparks: 0xd6e6ff, embers: 0.4, ground: 0x8fb4ff, core: 1.1 },
  brahma:     { sparks: 0xfff2cc, embers: 0.8, ground: 0xffe0a0, core: 1.15 },
  rudra:      { sparks: 0xff8a6a, embers: 0.9, ground: 0xff3b30, core: 1.1 },
  anjalika:   { sparks: 0xffe7a0, embers: 0.7, ground: 0xffc94a, core: 1.05 },
  pashupata:  { sparks: 0xd4b8ff, embers: 1.0, ground: 0x9d6bff, core: 1.2 },
  brahmashira:{ sparks: 0xffd0b0, embers: 0.9, ground: 0xff7a4a, core: 1.2 },
};

// Pre-compiled shader sources (single program shared by every burst).
const CORE_FRAG = /* glsl */`
  uniform float uTime, uFade, uFeel; uniform vec3 uColorA, uColorB;
  varying vec3 vPos; varying vec3 vN; varying vec3 vView;
  float hash(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float noise(vec3 x){
    vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
  float fbm(vec3 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 3; i++){ s += a * noise(p); p = p * 2.03 + 11.3; a *= 0.5; } return s; }
  void main(){
    // turbulent plasma shell: rolling hot pockets behind a thin fresnel rim
    vec3 p = vPos * 3.4;
    float n = fbm(p + vec3(0.0, uTime * 3.6, uTime * 1.7));
    float n2 = fbm(p * 2.35 - vec3(uTime * 2.4, 0.0, uTime * 3.0));
    float fres = pow(clamp(1.0 - abs(dot(vN, vView)), 0.0, 1.0), 1.7);
    float heat = smoothstep(0.24, 0.78, n + fres * 0.42) * (0.58 + 0.42 * n2);
    vec3 col = mix(uColorA, uColorB, clamp(heat * 0.95 * uFeel, 0.0, 1.0));
    col += vec3(1.0, 0.5, 0.12) * pow(heat, 3.5) * 0.45 * uFeel;
    float a = clamp(0.42 + heat * 0.58 + fres * 0.35, 0.0, 1.0) * uFade;
    gl_FragColor = vec4(col * a * 1.15, a);
  }
`;
const RING_FRAG = /* glsl */`
  uniform float uProg, uAlpha, uSpokes, uThick, uSeed; uniform vec3 uColor, uColor2;
  varying vec2 vUv;
  void main(){
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    float ang = atan(p.y, p.x);
    // crisp bright front, soft trailing wake
    float front = (1.0 - smoothstep(0.0, max(uThick, 0.001), abs(r - uProg))) * 2.2;
    float inside = step(r, uProg);
    float trail = inside * smoothstep(uProg - 0.34, uProg - 0.02, r) * smoothstep(0.04, 0.18, r) * 0.32;
    // lotus / spoke pattern riding the wave
    float spokes = pow(clamp(0.5 + 0.5 * cos(ang * uSpokes + uSeed * 6.2831 + r * 9.0), 0.0, 1.0), 5.0);
    float petals = inside * (1.0 - smoothstep(uProg * 0.15, uProg, r)) * spokes * 1.0;
    // thin inner echoes
    float echo = (1.0 - smoothstep(0.0, 0.02, abs(r - uProg * 0.72))) * 0.5 + (1.0 - smoothstep(0.0, 0.014, abs(r - uProg * 0.46))) * 0.3;
    // outer rim containment
    float rim = 1.0 - smoothstep(0.965, 1.0, r);
    float m = (front + trail + petals + echo) * rim;
    vec3 col = mix(uColor, uColor2, clamp(front * 0.6 + petals * 0.5, 0.0, 1.0));
    gl_FragColor = vec4(col * m * uAlpha * 1.6, clamp(m, 0.0, 2.0) * uAlpha);
  }
`;
const PILLAR_FRAG = /* glsl */`
  uniform float uTime, uAlpha; uniform vec3 uColor, uColor2; varying vec2 vUv; varying vec3 vN; varying vec3 vV;
  float hash(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float noise(vec3 x){
    vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
  void main(){
    // seamless column of light: noise sampled on a cylinder (cos/sin) so no UV seam
    float ang = vUv.x * 6.2831853;
    float y = vUv.y;
    vec3 q = vec3(cos(ang) * 2.2, sin(ang) * 2.2, y * 5.5 - uTime * 3.4);
    float n = noise(q) * 0.65 + noise(q * 2.17 + 4.3) * 0.35;
    float fres = pow(clamp(1.0 - abs(dot(vN, vV)), 0.0, 1.0), 1.35);
    float grad = smoothstep(0.0, 0.05, y) * (1.0 - smoothstep(0.32, 1.0, y));
    float body = smoothstep(0.30, 0.72, n * 0.8 + fres * 0.34);
    vec3 col = mix(uColor, uColor2, smoothstep(0.3, 0.95, body + y * 0.25));
    float a = body * grad * (0.35 + fres * 0.9) * uAlpha;
    gl_FragColor = vec4(col * a * 1.05, a);
  }
`;
const SHELL_FRAG = /* glsl */`
  uniform float uFade; uniform vec3 uColorA, uColorB;
  varying vec3 vN; varying vec3 vView;
  void main(){
    // thin expanding shock bubble: bright rim, hollow centre
    float rim = pow(clamp(1.0 - abs(dot(vN, vView)), 0.0, 1.0), 4.2);
    float band = smoothstep(0.45, 0.98, rim);
    vec3 col = mix(uColorA, uColorB, band);
    float a = band * uFade;
    gl_FragColor = vec4(col * a * 0.7, a);
  }
`;
const BOLT_VERT = /* glsl */`
  attribute float aSide; attribute float aAlong;
  varying float vSide; varying float vAlong;
  void main(){ vSide = aSide; vAlong = aAlong; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
const BOLT_FRAG = /* glsl */`
  uniform float uOpacity, uTime, uSeed; uniform vec3 uColor, uColor2;
  varying float vSide; varying float vAlong;
  float hash(float n){ return fract(sin(n) * 43758.5453); }
  float noise(float x){ float i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(hash(i), hash(i + 1.0), f); }
  void main(){
    float s = abs(vSide);
    float core = pow(max(0.0, 1.0 - s), 6.0);
    float halo = pow(max(0.0, 1.0 - s), 1.9) * 0.38;
    // fast flicker running along the bolt, different per fork
    float flick = 0.72 + 0.28 * noise(vAlong * 26.0 - uTime * 42.0 + uSeed * 17.0);
    flick *= 0.80 + 0.20 * noise(vAlong * 7.0 + uTime * 13.0 + uSeed * 5.0);
    vec3 col = mix(uColor, uColor2, core) + vec3(1.0) * core * core;
    float a = (core + halo) * uOpacity * flick;
    gl_FragColor = vec4(col * a * 2.6, a);
  }
`;
const BEAM_FRAG = /* glsl */`
  uniform float uTime, uAlpha; uniform vec3 uColor, uColor2; varying vec2 vUv;
  void main(){
    // Clamp the falloff: interpolated uv can overshoot 1.0 by a few ulps, and
    // pow(negative, n) is undefined (NaN) in GLSL — one NaN pixel spread through
    // the bloom chain and blacked out the whole screen for the beam's lifetime.
    float rim = clamp(1.0 - abs(vUv.x * 2.0 - 1.0), 0.0, 1.0);
    float core = pow(rim, 5.0);
    float halo = pow(rim, 1.4) * 0.4;
    float pulse = 0.75 + 0.25 * sin(vUv.y * 46.0 - uTime * 34.0);
    float cap = smoothstep(0.0, 0.02, vUv.y) * (1.0 - smoothstep(0.98, 1.0, vUv.y));
    vec3 col = mix(uColor, uColor2, core) + vec3(1.0) * core * core;
    float a = (core + halo) * pulse * cap * uAlpha;
    gl_FragColor = vec4(col * a * 2.2, a);
  }
`;

const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _c = new THREE.Color();
const _cA = new THREE.Color();
const _cB = new THREE.Color();
const _c2 = new THREE.Color();

// ================================================================ FXDirector
export class FXDirector {
  constructor(scene, options = {}) {
    this.scene = scene;
    this.renderer = options.renderer || null;
    this.audio = options.audio || null;
    this.camera = options.camera || options.renderer?.camera || null;

    this.sparks = new ParticlePool(scene, { max: 2600, additive: true });
    this.dust = new ParticlePool(scene, { max: 1400, additive: false });

    this.effects = [];
    this.decals = [];
    this.beams = [];

    this.timeScale = 1;
    this._slowTimer = 0;
    this._slowScale = 0.4;
    this.hitStop = 0;
    this.flashAmt = 0;
    this.time = 0;

    this._tmp = new THREE.Vector3();
    this._c1 = new THREE.Color();
    this._c2 = new THREE.Color();

    this._initResources();
  }

  // ------------------------------------------------------------ cached resources
  _initResources() {
    // FIXED point-light pool: the lights stay visible forever and idle at
    // intensity 0. Toggling light visibility (or adding/removing a light, as the
    // arrows and black holes used to do) changes the light count in three.js,
    // which is part of every material's shader cache key — it forced the whole
    // scene to recompile its shaders on every cast (the big lag spike).
    const q = this.renderer?.quality;
    const maxLights = q === 'high' ? 4 : q === 'medium' ? 3 : 2;
    this.lights = [];
    for (let i = 0; i < maxLights; i++) {
      const l = new THREE.PointLight(0xffffff, 0, 12, 2);
      l.position.set(0, -50, 0);
      l.visible = true;
      l.userData.busy = false;
      l.userData.t = 0;
      l.userData.life = 1;
      l.userData.max = 0;
      this.scene.add(l);
      this.lights.push(l);
    }

    // Burst geometry (unit sizes; meshes are scaled)
    this._geoCore = new THREE.IcosahedronGeometry(0.75, 2);
    this._geoShell = new THREE.IcosahedronGeometry(1, 3);
    this._geoRing = new THREE.PlaneGeometry(2, 2);
    this._geoRing.rotateX(-Math.PI / 2);
    this._geoPillar = new THREE.CylinderGeometry(0.35, 1.15, 1, 28, 1, true);
    this._geoPillar.translate(0, 0.5, 0);
    this._geoMandala = new THREE.PlaneGeometry(2, 2);
    this._geoMandala.rotateX(-Math.PI / 2);
    this._geoGeoRay = new THREE.PlaneGeometry(1, 1);
    this._geoBeam = new THREE.CylinderGeometry(0.5, 0.34, 1, 12, 1, true);
    this._geoBeam.translate(0, 0.5, 0);
    this._geoBeam.rotateX(Math.PI / 2);
    this._geoDecal = new THREE.PlaneGeometry(2, 2);
    this._geoDecal.rotateX(-Math.PI / 2);
    this._geoBolt = new THREE.PlaneGeometry(1, 1);

    // Shared burst materials (uniform-driven, reused by every cast)
    this._coreMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uFade: { value: 1 }, uFeel: { value: 1 }, uColorA: { value: new THREE.Color(0xff7a2a) }, uColorB: { value: new THREE.Color(0xffe0a0) } },
      vertexShader: /* glsl */`
        varying vec3 vPos; varying vec3 vN; varying vec3 vView;
        void main(){
          vPos = position;
          vN = normalize(normalMatrix * normal);
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vView = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: CORE_FRAG,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    this._ringMatA = new THREE.ShaderMaterial({
      uniforms: {
        uProg: { value: 0 }, uAlpha: { value: 1 }, uSpokes: { value: 0 }, uThick: { value: 0.035 }, uSeed: { value: 0.5 },
        uColor: { value: new THREE.Color(0xffe0a0) }, uColor2: { value: new THREE.Color(0xffffff) },
      },
      vertexShader: /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: RING_FRAG,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    this._ringMatB = this._ringMatA.clone();
    this._ringMatB.uniforms.uSeed.value = 0.27;
    this._pillarMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uAlpha: { value: 1 }, uColor: { value: new THREE.Color(0xff7a2a) }, uColor2: { value: new THREE.Color(0xffe0a0) } },
      vertexShader: /* glsl */`
        varying vec2 vUv; varying vec3 vN; varying vec3 vV;
        void main(){
          vUv = uv;
          vN = normalize(normalMatrix * normal);
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vV = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: PILLAR_FRAG,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    this._beamMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uAlpha: { value: 1 }, uColor: { value: new THREE.Color(0xffb060) }, uColor2: { value: new THREE.Color(0xffffff) } },
      vertexShader: /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: BEAM_FRAG,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    this._mandalaMat = new THREE.MeshBasicMaterial({
      map: mandalaTexture(), transparent: true, opacity: 0.9, depthWrite: false,
      blending: THREE.AdditiveBlending, side: THREE.DoubleSide, color: 0xffe0a0,
    });
    // Flash / god-ray sprite templates. Each live sprite gets its own material
    // (pooled below) so overlapping bursts never fight over one opacity.
    this._flashMat = new THREE.SpriteMaterial({
      map: glowTexture(), color: 0xffe0a0, transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    this._raysMat = new THREE.SpriteMaterial({
      map: rayTexture(), color: 0xffe0a0, transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    this._shellMat = new THREE.ShaderMaterial({
      uniforms: { uFade: { value: 1 }, uColorA: { value: new THREE.Color(0xffb060) }, uColorB: { value: new THREE.Color(0xffffff) } },
      vertexShader: /* glsl */`
        varying vec3 vN; varying vec3 vView;
        void main(){
          vN = normalize(normalMatrix * normal);
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vView = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: SHELL_FRAG,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    this._boltMat = new THREE.ShaderMaterial({
      uniforms: {
        uOpacity: { value: 1 }, uTime: { value: 0 }, uSeed: { value: 0 },
        uColor: { value: new THREE.Color(0x8fb4ff) }, uColor2: { value: new THREE.Color(0xffffff) },
      },
      vertexShader: BOLT_VERT,
      fragmentShader: BOLT_FRAG,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });

    // Per-burst effect slots (lazy). Each slot owns its shader materials so
    // several astras can detonate at once with independent animation.
    this._burstSlots = [];
    this._flashes = [];
    this._raysPool = [];
    this._glowDecals = [];
    this._flashRR = 0;
    this._raysRR = 0;
    this._glowRR = 0;

    // Decal materials
    this._decalMat = new THREE.MeshBasicMaterial({
      map: scorchTexture(), transparent: true, opacity: 0.8, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, color: 0xffffff,
    });
    this._decalGlowMat = new THREE.MeshBasicMaterial({
      map: glowTexture(), transparent: true, opacity: 0.5, depthWrite: false,
      blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, color: 0xffa040,
    });

    // Lightning ribbons: prebuilt pool of camera-facing quads (instanced-like via one geometry rebuild)
    this._lightTime = 0;
  }

  // ------------------------------------------------------------ helpers
  get slowMo() { return this._slowTimer > 0 ? 1 : 0; }

  addEffect(effect) { this.effects.push(effect); return effect; }

  shake(amount) { this.renderer?.addShake?.(amount); }

  flash(color, amount = 0.3) {
    this.renderer?.pulseFlash?.(color, amount);
    if (amount >= 0.3) this.renderer?.pulseHeavy?.(0.9);
  }

  /** Scale particle counts down on weaker quality tiers (keeps frame time flat). */
  fxScale() {
    const q = this.renderer?.quality;
    return q === 'low' ? 0.55 : q === 'medium' ? 0.78 : 1;
  }

  /** Freeze gameplay for a few frames (seconds): the classic hit-stop punch. */
  hitStopPulse(seconds = 0.05) {
    this.hitStop = Math.max(this.hitStop, seconds);
  }

  /** Per-astra colour grade / heat haze / chromatic spike on the cinematic pass. */
  grade(tint, amount = 0.25, { haze = 0, ca = 0 } = {}) {
    this.renderer?.pulseGrade?.(tint, amount, haze, ca);
  }

  slowMoPulse(duration = 0.35, scale = 0.38) {
    this._slowTimer = Math.max(this._slowTimer, duration);
    this._slowScale = scale;
    this.renderer?.setSlow?.(1);
  }

  // ------------------------------------------------------------ particle helpers
  /** Emit glowing sparks radially from a point (zero per-particle allocation). */
  sparkBurst(pos, { count = 30, color = 0xffc266, speed = 8, up = 0.4, size = 0.5, life = 0.6, spread = 1, gravity = 12, drag = 1.6 } = {}) {
    count = Math.max(1, Math.round(count * this.fxScale()));
    _c.set(color);
    const cr = _c.r, cg = _c.g, cb = _c.b;
    for (let i = 0; i < count; i++) {
      const a = R(0, Math.PI * 2);
      const el = R(-0.25, 1) * Math.PI * 0.5;
      const sp = speed * (0.35 + R(0, 0.9)) * spread;
      const vx = Math.cos(a) * Math.cos(el) * sp;
      const vz = Math.sin(a) * Math.cos(el) * sp;
      const vy = (Math.sin(el) * sp + up * speed);
      const hot = R(0.15, 0.6) * 0.4;
      const r = cr + (1 - cr) * hot, g = cg + (1 - cg) * hot, b = cb + (1 - cb) * hot;
      const cell = Math.random() < 0.22 ? 1 : (Math.random() < 0.2 ? 2 : 3);
      this.sparks.spawn(
        pos.x + R(-0.12, 0.12), pos.y + R(-0.12, 0.12), pos.z + R(-0.12, 0.12),
        vx, vy, vz, r, g, b, size * R(0.5, 1.5), life * R(0.55, 1.25), gravity, drag, -0.3, cell, R(0, 6.28)
      );
    }
  }

  /** Emit soft dust/smoke that expands and fades. */
  dustBurst(pos, { count = 14, color = 0xb59470, speed = 3, size = 2.2, life = 1.3, up = 0.35, gravity = -0.4, spread = 1 } = {}) {
    count = Math.max(1, Math.round(count * this.fxScale()));
    _c.set(color);
    const cr = _c.r, cg = _c.g, cb = _c.b;
    for (let i = 0; i < count; i++) {
      const a = R(0, Math.PI * 2);
      const r = R(0, 0.5) * spread;
      const shade = R(0.75, 1.15);
      this.dust.spawn(
        pos.x + Math.cos(a) * r, pos.y + R(0.05, 0.4), pos.z + Math.sin(a) * r,
        Math.cos(a) * speed * R(0.3, 1), R(0.4, 1.4) * speed * up, Math.sin(a) * speed * R(0.3, 1),
        cr * shade, cg * shade, cb * shade, size * R(0.6, 1.5), life * R(0.65, 1.3), gravity, 1.4, 1.6, 0, R(0, 6.28)
      );
    }
  }

  // ------------------------------------------------------------ pooled lights
  _acquireLight(color, intensity, distance, x, y, z, ttl = 0.45) {
    let l = null;
    for (const p of this.lights) if (!p.userData.busy) { l = p; break; }
    if (!l) {
      // steal the light with the least remaining life
      l = this.lights[0];
      for (const p of this.lights) if (p.userData.life < l.userData.life) l = p;
    }
    l.color.set(color);
    l.intensity = intensity;
    l.distance = distance;
    l.decay = 1.7;
    l.position.set(x, y, z);
    l.userData.busy = true;
    l.userData.t = 0;
    l.userData.life = ttl;
    l.userData.max = intensity;
    l.userData.dist = distance;
    return l;
  }

  // ------------------------------------------------------------ pooled burst parts
  _makeBurstSlot() {
    const mats = {
      core: this._coreMat.clone(),
      shell: this._shellMat.clone(),
      pillar: this._pillarMat.clone(),
      ringA: this._ringMatA.clone(),
      ringB: this._ringMatB.clone(),
      mandala: this._mandalaMat.clone(),
    };
    const mk = (geo, mat, ro) => {
      const m = new THREE.Mesh(geo, mat);
      m.visible = false; m.frustumCulled = false; m.renderOrder = ro;
      this.scene.add(m);
      return m;
    };
    return {
      busy: false, gen: 0, born: 0, t: 0,
      core: mk(this._geoCore, mats.core, 8),
      shell: mk(this._geoShell, mats.shell, 8),
      pillar: mk(this._geoPillar, mats.pillar, 7),
      ringA: mk(this._geoRing, mats.ringA, 5),
      ringB: mk(this._geoRing, mats.ringB, 5),
      mandala: mk(this._geoMandala, mats.mandala, 6),
      mats,
    };
  }

  _acquireBurstSlot(now) {
    let free = null, oldest = null;
    for (const s of this._burstSlots) {
      if (!s.busy) { free = s; break; }
      if (!oldest || s.born < oldest.born) oldest = s;
    }
    if (!free) {
      if (this._burstSlots.length < 10) { free = this._makeBurstSlot(); this._burstSlots.push(free); }
      else free = oldest;
    }
    free.gen++;
    free.busy = true;
    free.born = now;
    return free;
  }

  _hideBurstSlot(slot) {
    slot.busy = false;
    slot.core.visible = false; slot.shell.visible = false; slot.pillar.visible = false;
    slot.ringA.visible = false; slot.ringB.visible = false; slot.mandala.visible = false;
  }

  _acquireFlash(pool, max, rrKey, template, renderOrder) {
    let s = null;
    for (const f of pool) if (!f.active) { s = f; break; }
    if (!s) {
      if (pool.length < max) {
        const mat = template.clone();
        const sp = new THREE.Sprite(mat);
        sp.visible = false; sp.renderOrder = renderOrder;
        this.scene.add(sp);
        s = { sprite: sp, mat, active: false, t: 0, life: 0.3, s0: 1, s1: 6, rot: 0 };
        pool.push(s);
      } else {
        this[rrKey] = ((this[rrKey] || 0) + 1) % pool.length;
        s = pool[this[rrKey]];
      }
    }
    s.active = true; s.t = 0;
    return s;
  }

  // ------------------------------------------------------------ composite astra blast
  astraBurst(position, astra, opts = {}) {
    const scale = opts.scale ?? 1;
    const mandala = opts.mandala ?? false;
    const look = ASTRA_LOOK[astra?.id] ?? ASTRA_LOOK.agni;
    _cA.set(astra?.color ?? 0xff7a2a);
    _cB.set(astra?.color2 ?? 0xffe0a0);
    const pos = position;
    const gx = pos.x, gy = pos.y, gz = pos.z;
    const groundY = opts.groundY ?? 0.06;

    const fx = this;
    const life = 1.7 + 0.3 * scale;
    const ringR = 4.9 * scale * (mandala ? 1.35 : 1);
    // mark the heavy-FX window so shadows/mirror drop cadence while it plays
    this.renderer?.pulseHeavy?.(Math.min(2.4, life + 0.4));

    // each burst owns a slot with private materials: overlapping casts stay independent
    const slot = this._acquireBurstSlot(this.time);
    const gen = slot.gen;
    const { core, shell, pillar, ringA, ringB, mandala: mandalaMesh, mats } = slot;

    core.position.set(gx, gy, gz);
    shell.position.set(gx, gy, gz);
    pillar.position.set(gx, groundY, gz);
    ringA.position.set(gx, groundY + 0.03, gz);
    ringB.position.set(gx, groundY + 0.05, gz);
    ringB.rotation.y = R(0, 1.2);
    for (const m of [core, shell, pillar, ringA, ringB]) m.visible = true;

    mats.core.uniforms.uColorA.value.copy(_cA);
    mats.core.uniforms.uColorB.value.copy(_cB);
    mats.core.uniforms.uFeel.value = look.core;
    mats.core.uniforms.uFade.value = 1.3;
    mats.core.uniforms.uTime.value = 0;
    mats.shell.uniforms.uColorA.value.copy(_cA);
    mats.shell.uniforms.uColorB.value.copy(_cB);
    mats.shell.uniforms.uFade.value = 1.1;
    mats.pillar.uniforms.uTime.value = 0;
    mats.pillar.uniforms.uColor.value.copy(_cA);
    mats.pillar.uniforms.uColor2.value.copy(_cB);
    mats.ringA.uniforms.uColor.value.copy(_cB);
    mats.ringA.uniforms.uColor2.value.setRGB(1, 1, 1);
    mats.ringA.uniforms.uSpokes.value = 0;
    mats.ringB.uniforms.uColor.value.copy(_cA);
    mats.ringB.uniforms.uColor2.value.copy(_cB);
    mats.ringB.uniforms.uSpokes.value = mandala ? 16 : 10;
    if (mandala) {
      mandalaMesh.position.set(gx, groundY + 0.07, gz);
      mandalaMesh.rotation.y = R(0, 6.28);
      mandalaMesh.visible = true;
      mats.mandala.color.copy(_cB);
      mats.mandala.opacity = 0.95;
    } else {
      mandalaMesh.visible = false;
    }

    // pooled flash + god-ray sprites
    const flash = this._acquireFlash(this._flashes, 5, '_flashRR', this._flashMat, 9);
    flash.mat.color.copy(_cB);
    flash.sprite.position.set(gx, gy, gz);
    flash.sprite.visible = true;
    flash.life = 0.38 + 0.07 * scale;
    flash.s0 = 1.0 * scale;
    flash.s1 = (4.2 + 2.6 * scale) * scale;

    const rays = this._acquireFlash(this._raysPool, 4, '_raysRR', this._raysMat, 9);
    rays.mat.color.copy(_cB);
    rays.sprite.position.set(gx, gy, gz);
    rays.sprite.visible = true;
    rays.life = 0.40;
    rays.s0 = 1.8 * scale;
    rays.s1 = (5.5 + 3.4 * scale) * scale;

    // ground scorch + pooled glow
    this._spawnDecal(gx, groundY, gz, ringR * 0.8, look.ground, scale, 12);
    this._spawnGlowDecal(gx, groundY, gz, ringR * 1.35, look.ground, 2.2);

    // pooled point light (real brightness so the blast lights ground and fighters)
    const light = this._acquireLight(_cA, 35 * Math.min(1.6, scale), 20 * Math.min(1.5, scale), gx, gy + 1, gz, Math.min(life, 1.1));

    // particles: hot sparks, slow rising embers, rolling ground dust
    const sparkCol = look.sparks;
    const sc = Math.min(1.8, scale);
    this.sparkBurst(pos, { count: Math.round(72 * sc), color: sparkCol, speed: 15 * scale, size: 0.7 * scale, life: 1.0, gravity: 11, drag: 1.2 });
    this.sparkBurst(pos, { count: Math.round(26 * sc), color: 0xfff3d6, speed: 21 * scale, size: 0.38 * scale, life: 0.55, gravity: 6 });
    this.sparkBurst(pos, { count: Math.round(40 * sc), color: astra?.color ?? 0xff7a2a, speed: 6 * scale, size: 1.15 * scale, life: 1.7, gravity: -1.6, drag: 1.1, up: 0.9 });
    this.sparkBurst(pos, { count: Math.round(34 * look.embers * sc), color: sparkCol, speed: 4.0 * scale, size: 0.55 * scale, life: 2.6, gravity: -2.2, drag: 0.9, up: 1.3, spread: 1.25 });
    this.dustBurst({ x: gx, y: groundY + 0.2, z: gz }, { count: 26, color: look.ground, speed: 7.5 * scale, size: 3.0 * scale, life: 1.7, up: 0.2, spread: 1.7 * scale });
    this.dustBurst({ x: gx, y: groundY + 0.15, z: gz }, { count: 22, color: 0x5c4e42, speed: 9.5 * scale, size: 3.8 * scale, life: 2.4, up: 0.06, spread: 2.2 * scale });

    const cam = this.camera;
    const dist = cam ? cam.position.distanceTo(pos) : 10;
    const proximity = clamp(1 - dist / 42, 0.25, 1);

    this.addEffect({
      update: (dt) => {
        if (slot.gen !== gen) return true;
        slot.t += dt;
        const t = slot.t;
        const k = clamp(t / life, 0, 1);
        const kf = clamp(t / (0.62 + 0.16 * scale), 0, 1);
        const e = 1 - Math.pow(1 - kf, 3);

        // plasma core
        mats.core.uniforms.uTime.value = t;
        mats.core.uniforms.uFade.value = Math.pow(Math.max(0, 1 - kf), 1.25) * 1.35 + 0.06 * (1 - k);
        core.scale.setScalar((0.55 + e * 2.3 + k * 1.1) * scale);
        core.rotation.y += dt * 1.8;
        core.visible = t < 0.8 + 0.25 * scale;

        // expanding shock shell
        const ks = clamp(t / 0.64, 0, 1);
        const es = 1 - Math.pow(1 - ks, 3);
        mats.shell.uniforms.uFade.value = Math.max(0, 1 - ks) * 1.0;
        shell.scale.setScalar((0.5 + es * (2.5 + 1.0 * scale)) * scale);
        shell.visible = ks < 1;

        // noise-eroded pillar of light
        mats.pillar.uniforms.uTime.value = t;
        const kp = clamp(t / (0.72 + 0.22 * scale), 0, 1);
        mats.pillar.uniforms.uAlpha.value = Math.max(0, 1 - kp * kp) * (0.45 + 0.12 * Math.sin(t * 41));
        const pillarH = (10 + 6 * scale) * (mandala ? 1.45 : 1);
        const pw = 0.85 + e * 1.15;
        pillar.scale.set(scale * pw, pillarH * (0.35 + e * 1.3), scale * pw);
        pillar.visible = t < 0.8 + 0.25 * scale;

        // fast shock ring + slower rune ring
        const rkA = clamp(t / 0.85, 0, 1);
        const reA = 1 - Math.pow(1 - rkA, 2.4);
        mats.ringA.uniforms.uProg.value = 0.08 + reA * 0.92;
        mats.ringA.uniforms.uAlpha.value = Math.max(0, 1 - rkA * rkA);
        ringA.scale.setScalar(ringR * (0.3 + reA * 0.95));
        ringA.visible = mats.ringA.uniforms.uAlpha.value > 0.01;

        const rkB = clamp(t / 1.3, 0, 1);
        const reB = 1 - Math.pow(1 - rkB, 2.4);
        mats.ringB.uniforms.uProg.value = 0.08 + reB * 0.92;
        mats.ringB.uniforms.uAlpha.value = Math.max(0, 1 - rkB * rkB) * 0.9;
        ringB.scale.setScalar(ringR * 0.8 * (0.3 + reB * 0.95));
        ringB.rotation.y += dt * 0.5;
        ringB.visible = mats.ringB.uniforms.uAlpha.value > 0.01;

        if (mandala) {
          const mk = clamp(t / 1.35, 0, 1);
          mats.mandala.opacity = Math.max(0, 1 - mk) * 0.95;
          mandalaMesh.rotation.y += dt * (0.8 + (1 - mk) * 2.0);
          mandalaMesh.scale.setScalar(ringR * (0.25 + (1 - Math.pow(1 - mk, 2)) * 1.05));
          mandalaMesh.visible = mk < 1;
        }

        if (t >= life) {
          fx._hideBurstSlot(slot);
          light.userData.busy = false; light.intensity = 0; light.position.y = -50;
          return true;
        }
        return false;
      },
    });

    this.flash(_cB, 0.10 * proximity * Math.min(1.5, scale));
    this.shake(0.22 * scale * proximity + 0.05 * scale);
    if (scale >= 1.15 || mandala) this.slowMoPulse(0.22 + 0.07 * scale, 0.42);
  }

  /** Ground scorch decal with glowing embers; pooled material + shared geometry. */
  _spawnDecal(x, y, z, size, color, scale = 1, life = 10) {
    // cap decals: reuse the oldest mesh when the pool is full
    const MAX = 24;
    if (this.decals.length >= MAX) {
      const d = this.decals.shift();
      d.mesh.visible = false;
      this.decals.push(d);
    }
    let slot = this.decals.find((d) => !d.active);
    if (!slot) {
      const mat = this._decalMat.clone();
      // own map instance per slot so each decal picks a cell of the 2×2 atlas
      mat.map = this._decalMat.map.clone();
      mat.map.repeat.set(0.5, 0.5);
      const mesh = new THREE.Mesh(this._geoDecal, mat);
      mesh.rotation.y = R(0, 6.28);
      mesh.renderOrder = 2;
      this.scene.add(mesh);
      slot = { mesh, active: false, t: 0, life };
      this.decals.push(slot);
    }
    slot.active = true;
    slot.t = 0;
    // scorch scars stay on the land until the arena resets (oldest recycled when pool is full)
    slot.life = Math.max(life, 240);
    slot.mesh.visible = true;
    slot.mesh.position.set(x, y + 0.035, z);
    slot.mesh.scale.setScalar(size);
    const mat = slot.mesh.material;
    const ci = (Math.random() * 4) | 0;
    if (mat.map) mat.map.offset.set((ci % 2) * 0.5, ((ci / 2) | 0) * 0.5);
    mat.color.set(0x2a1c10);
    mat.opacity = 0.82 * Math.min(1, scale * 0.85 + 0.2);
    slot.mesh.rotation.y = R(0, 6.28);
    return slot;
  }

  _spawnGlowDecal(x, y, z, size, color, life = 1.4) {
    let s = this._glowDecals.find((g) => !g.active);
    if (!s) {
      if (this._glowDecals.length < 6) {
        const mat = this._decalGlowMat.clone();
        const mesh = new THREE.Mesh(this._geoDecal, mat);
        mesh.renderOrder = 3;
        mesh.visible = false;
        this.scene.add(mesh);
        s = { mesh, mat, active: false, t: 0, life };
        this._glowDecals.push(s);
      } else {
        this._glowRR = ((this._glowRR || 0) + 1) % this._glowDecals.length;
        s = this._glowDecals[this._glowRR];
      }
    }
    s.active = true; s.t = 0; s.life = life;
    s.mesh.visible = true;
    s.mesh.position.set(x, y + 0.045, z);
    s.mesh.scale.setScalar(size);
    s.mat.color.set(color);
    s.mat.opacity = 0.55;
    return s.mesh;
  }

  // ------------------------------------------------------------ lightning
  /** Camera-facing ribbon lightning with branches, hot core shader and impact flashes. */
  lightning(points, astra) {
    _cA.set(astra?.color2 ?? 0xd8ecff);
    _cB.set(astra?.color ?? 0x7fa8ff);
    const cols = points.length;
    if (cols < 2) return;
    const camPos = this.camera ? this.camera.position : _v.set(0, 3, 12);

    const allPos = [];
    const allSide = [];
    const allAlong = [];
    const allIdx = [];
    let quadBase = 0;
    const segsMain = 16;

    const addBolt = (ax, ay, az, bx, by, bz, disp, width, seed) => {
      const r = mulberry32(seed);
      const P = [];
      for (let i = 0; i <= segsMain; i++) {
        const t = i / segsMain;
        const env = Math.sin(t * Math.PI);
        P.push([
          ax + (bx - ax) * t + (r() - 0.5) * 2 * disp * env,
          ay + (by - ay) * t + (r() - 0.5) * 2 * disp * env,
          az + (bz - az) * t + (r() - 0.5) * 2 * disp * env,
        ]);
      }
      const rows = [];
      for (let i = 0; i <= segsMain; i++) {
        const p = P[i];
        const pa = P[Math.max(0, i - 1)], pb = P[Math.min(segsMain, i + 1)];
        const tx = pb[0] - pa[0], ty = pb[1] - pa[1], tz = pb[2] - pa[2];
        const vx = camPos.x - p[0], vy = camPos.y - p[1], vz = camPos.z - p[2];
        // ribbon side = cross(tangent, view) so the bolt always faces the camera
        let sx = ty * vz - tz * vy, sy = tz * vx - tx * vz, sz = tx * vy - ty * vx;
        let sl = Math.hypot(sx, sy, sz);
        if (sl < 1e-4) { sx = 1; sy = 0; sz = 0; sl = 1; }
        const w = width * (0.55 + 0.6 * Math.sin((i / segsMain) * Math.PI));
        sx = sx / sl * w; sy = sy / sl * w; sz = sz / sl * w;
        rows.push([p[0] - sx, p[1] - sy, p[2] - sz, p[0] + sx, p[1] + sy, p[2] + sz, i / segsMain]);
      }
      for (let i = 0; i < segsMain; i++) {
        const a = rows[i], b = rows[i + 1];
        allPos.push(
          a[0], a[1], a[2], a[3], a[4], a[5],
          b[0], b[1], b[2], b[3], b[4], b[5],
        );
        allSide.push(-1, 1, -1, 1);
        allAlong.push(a[6], a[6], b[6], b[6]);
        allIdx.push(quadBase, quadBase + 1, quadBase + 2, quadBase + 1, quadBase + 3, quadBase + 2);
        quadBase += 4;
      }
    };

    let seed = 13 + ((this._lightTime * 100) | 0) % 997;
    for (let i = 0; i < cols - 1; i++) {
      const a = points[i], b = points[i + 1];
      const len = a.distanceTo(b);
      const disp = 0.4 + len * 0.03;
      const width = 0.14 + Math.min(0.2, len * 0.005);
      addBolt(a.x, a.y, a.z, b.x, b.y, b.z, disp, width, seed++);
      const forks = 2 + ((seed + i) % 2);
      for (let f = 0; f < forks; f++) {
        const r2 = mulberry32(seed * 7 + f * 31);
        const t0 = 0.22 + r2() * 0.5;
        const fx0 = a.x + (b.x - a.x) * t0, fy0 = a.y + (b.y - a.y) * t0, fz0 = a.z + (b.z - a.z) * t0;
        const ex = fx0 + (r2() - 0.5) * 2.0, ey = fy0 - 0.6 - r2() * 1.8, ez = fz0 + (r2() - 0.5) * 2.0;
        addBolt(fx0, fy0, fz0, ex, ey, ez, 0.22, width * 0.5, seed * 13 + f);
      }
      this.sparkBurst(b, { count: 26, color: (astra?.color2 ?? 0xffffff), speed: 9, size: 0.5, life: 0.5, gravity: 9 });
      this.sparkBurst(b, { count: 10, color: (astra?.color ?? 0x7fa8ff), speed: 3.5, size: 0.85, life: 0.8, gravity: -1.5, up: 0.6 });
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(allPos), 3));
    geo.setAttribute('aSide', new THREE.BufferAttribute(new Float32Array(allSide), 1));
    geo.setAttribute('aAlong', new THREE.BufferAttribute(new Float32Array(allAlong), 1));
    geo.setIndex(allIdx);
    geo.computeBoundingSphere();
    const mat = this._boltMat.clone();
    mat.uniforms.uColor.value.copy(_cB);
    mat.uniforms.uColor2.value.copy(_cA);
    mat.uniforms.uSeed.value = (seed % 97) / 97;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 7;
    this.scene.add(mesh);

    const end = points[cols - 1];
    this._spawnGlowDecal(end.x, Math.max(0.07, Math.min(end.y, 1.2)), end.z, 4.0, astra?.color ?? 0x8fb4ff, 0.9);
    const light = this._acquireLight(astra?.color ?? 0x8fb4ff, 110, 26, end.x, end.y, end.z, 0.42);

    let t = 0;
    this.addEffect({
      update: (dt) => {
        t += dt;
        const k = clamp(t / 0.42, 0, 1);
        const flick = (R() > 0.24 ? 1 : 0.4) * (1 - k) * (1 - k * 0.3);
        mat.uniforms.uTime.value = t;
        mat.uniforms.uOpacity.value = Math.max(0, flick);
        light.intensity = Math.max(0, flick) * 160;
        if (k >= 1) {
          this.scene.remove(mesh);
          geo.dispose(); mat.dispose();
          light.userData.busy = false; light.intensity = 0; light.position.y = -50;
          return true;
        }
        return false;
      },
    });
    this.flash(astra?.color2 ?? 0xd8ecff, 0.12);
    this.shake(0.15);
    this.audio?.sfx?.('hitArmor');
  }

  // ------------------------------------------------------------ surface impacts
  impact(surfaceName, position, arrow = null, opts = {}) {
    const s = SURFACES[surfaceName] || SURFACES.ground;
    const scale = opts.scale ?? 1;
    this.sparkBurst(position, { count: Math.round(s.sparks * scale), color: s.sparkColor, speed: 6.5 * scale, size: 0.48, life: 0.55, gravity: 10 });
    this.dustBurst(position, { count: Math.round(s.dust * scale), color: s.dustColor, speed: 2.4 * scale, size: 1.5, life: 1.15, up: 0.3 });
    // scorch mark: ground hits always, other scorching surfaces when they sit low
    if (s.decal && (surfaceName === 'ground' || position.y < 0.6)) {
      this._spawnDecal(position.x, Math.max(0.03, position.y - 0.02), position.z, 0.8 * scale, 0x2a1c10, scale, 9);
    }
    this.shake(s.shake * scale * (arrow?.heavy ? 1.5 : 1));
  }

  addDecal(pos, size = 1) {
    this._spawnDecal(pos.x, 0.03, pos.z, size * 0.7, 0x2a1c10, 1, 9);
  }

  /** Persistent scorch scar on the ground. */
  groundScorch(x, z, size = 2, life = 14) {
    return this._spawnDecal(x, 0.04, z, size, 0x2a1c10, 1, life);
  }

  /** Ground fire glow patch (additive decal). */
  groundGlow(x, y, z, size = 4, color = 0xff7a2a, life = 2.4) {
    return this._spawnGlowDecal(x, y, z, size, color, life);
  }

  /** Build a hidden warmup group holding one mesh per lazily created effect
   *  material. Keep it in the scene for a frame or two of REAL rendering (the
   *  only thing that reliably compiles shaders — renderer.compile() produces
   *  different cache keys than the actual render path), then remove it. The
   *  first cast of every astra then reuses an already-compiled program. */
  prewarm(scene, extra = []) {
    if (!scene) return null;
    const geo = new THREE.PlaneGeometry(0.04, 0.04);
    const group = new THREE.Group();
    group.position.set(0, -400, 0);
    const mats = [
      this._coreMat, this._shellMat, this._pillarMat, this._ringMatA, this._ringMatB,
      this._beamMat, this._boltMat, this._mandalaMat, this._decalMat, this._decalGlowMat,
      this._teleMaterial(), ...extra,
    ].filter(Boolean);
    for (const m of mats) {
      const mesh = new THREE.Mesh(geo, m);
      mesh.frustumCulled = false;
      group.add(mesh);
    }
    for (const sm of [this._flashMat, this._raysMat]) {
      if (!sm) continue;
      const sp = new THREE.Sprite(sm);
      sp.frustumCulled = false;
      group.add(sp);
    }
    group.userData.geo = geo;
    scene.add(group);
    return group;
  }

  // ------------------------------------------------------------ misc
  damageTaken() {
    this.renderer?.pulseDamage?.(0.85);
    this.shake(0.4);
  }

  /** A tall spear/beam of light (private shader clone per call, shared geometry). */
  beam(from, to, color = 0xffb060, width = 0.5) {
    const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
    const len = Math.hypot(dx, dy, dz) || 1;
    const mat = this._beamMat.clone();
    mat.uniforms.uColor.value.set(color);
    mat.uniforms.uColor2.value.setRGB(1, 1, 1);
    const mesh = new THREE.Mesh(this._geoBeam, mat);
    mesh.position.copy(from);
    _v.set(to.x, to.y, to.z);
    mesh.lookAt(_v);
    mesh.scale.set(width * 2.2, width * 2.2, len);
    mesh.renderOrder = 7;
    this.scene.add(mesh);
    const light = this._acquireLight(color, 80, 24, (from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2, 0.35);
    const t0 = this.time;
    let t = 0;
    this.addEffect({
      update: (dt) => {
        t += dt;
        const k = clamp(t / 0.42, 0, 1);
        mat.uniforms.uTime.value = t0 + t;
        mat.uniforms.uAlpha.value = (1 - k) * (1 - k) * 1.15;
        const w = (1 + k * 0.8);
        mesh.scale.x = width * 2.2 * w;
        mesh.scale.y = width * 2.2 * w;
        light.intensity = (1 - k) * 55;
        if (k >= 1) { this.scene.remove(mesh); mat.dispose(); light.userData.busy = false; light.intensity = 0; light.position.y = -50; return true; }
        return false;
      },
    });
    this.sparkBurst(to, { count: 34, color, speed: 9, size: 0.6, life: 0.7 });
    this.flash(color, 0.12);
    this.shake(0.16);
  }

  /** Telegraph indicator ring on the ground (pooled material clone per active ring). */
  _teleMaterial() {
    if (!this._teleMat) {
      this._teleMat = new THREE.ShaderMaterial({
        uniforms: { uProg: { value: 0 }, uAlpha: { value: 1 }, uColor: { value: new THREE.Color(0xff5a2a) } },
        vertexShader: /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: /* glsl */`
          uniform float uProg, uAlpha; uniform vec3 uColor; varying vec2 vUv;
          void main(){
            vec2 p = vUv * 2.0 - 1.0;
            float r = length(p);
            float aa = 0.03;
            float outer = (1.0 - smoothstep(0.94, 1.0, r)) * smoothstep(0.85, 0.97, r);
            float fill = (1.0 - smoothstep(uProg - 0.02, uProg + 0.02, r)) * 0.26;
            float inner = smoothstep(0.0, 0.05, r) * 0.1 + (1.0 - smoothstep(0.0, 0.04, abs(r - uProg))) * 0.9;
            float ang = atan(p.y, p.x);
            float rays = pow(clamp(0.5 + 0.5 * sin(ang * 16.0), 0.0, 1.0), 7.0) * (1.0 - smoothstep(0.4, 1.0, r)) * smoothstep(0.12, 0.95, r) * 0.34;
            float runes = pow(clamp(0.5 + 0.5 * sin(ang * 48.0 + r * 12.0), 0.0, 1.0), 6.0) * (1.0 - smoothstep(0.96, 1.0, r)) * 0.5;
            float m = outer * 0.95 + fill + inner + rays + runes;
            gl_FragColor = vec4(uColor * m * uAlpha * 2.1, clamp(m, 0.0, 2.0) * uAlpha);
          }
        `,
        transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
      });
    }
    return this._teleMat;
  }

  groundTelegraph(pos, radius, color = 0xff5a2a, duration = 1.1) {
    const mat = this._teleMaterial().clone();
    mat.uniforms.uColor.value.set(color);
    const geo = this._geoRing;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(pos.x, 0.05, pos.z);
    mesh.scale.setScalar(radius);
    mesh.renderOrder = 4;
    this.scene.add(mesh);
    let t = 0;
    let done = false;
    this.addEffect({
      update: (dt) => {
        if (done) return true;
        t += dt;
        const k = clamp(t / duration, 0, 1);
        mat.uniforms.uProg.value = Math.min(1.05, k * 1.05);
        if (t > duration) {
          const fade = Math.max(0, 1 - (t - duration) / 0.22);
          mat.uniforms.uAlpha.value = fade;
          mat.uniforms.uProg.value = 1.05;
          if (fade <= 0) {
            done = true;
            this.scene.remove(mesh);
            mat.dispose();
            return true;
          }
        }
        return false;
      },
    });
    return { finish: () => { done = true; }, mesh, dispose: () => { this.scene.remove(mesh); mat.dispose(); } };
  }

  /** Expanding pure shockwave (no particles) for parries/dodges (shared material). */
  pulseRing(pos, radius = 3, color = 0xffe0a0, duration = 0.45, y = 0.07) {
    if (!this._pulseMat) {
      this._pulseMat = new THREE.ShaderMaterial({
        uniforms: { uProg: { value: 0 }, uAlpha: { value: 1 }, uSpokes: { value: 0 }, uThick: { value: 0.03 }, uSeed: { value: 0.5 }, uColor: { value: new THREE.Color(0xffe0a0) }, uColor2: { value: new THREE.Color(0xffffff) } },
        vertexShader: /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: /* glsl */`
          uniform float uProg, uAlpha; uniform vec3 uColor, uColor2; varying vec2 vUv;
          void main(){
            vec2 p = vUv * 2.0 - 1.0; float r = length(p);
            float ring = (1.0 - smoothstep(0.0, 0.045, abs(r - uProg))) * 1.9 + step(r, uProg) * smoothstep(uProg - 0.28, uProg - 0.02, r) * smoothstep(0.04, 0.16, r) * 0.26;
            float inner = (1.0 - smoothstep(0.0, 0.018, abs(r - uProg * 0.65))) * 0.4;
            float m = (ring + inner) * (1.0 - smoothstep(0.965, 1.0, r));
            vec3 col = mix(uColor, uColor2, smoothstep(0.4, 1.0, m));
            gl_FragColor = vec4(col * m * uAlpha * 2.2, m * uAlpha);
          }
        `,
        transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
      });
    }
    const mat = this._pulseMat.clone();
    mat.uniforms.uColor.value.set(color);
    mat.uniforms.uColor2.value.setRGB(1, 1, 1);
    const mesh = new THREE.Mesh(this._geoRing, mat);
    mesh.position.set(pos.x, y, pos.z);
    mesh.scale.setScalar(radius * 0.35);
    mesh.renderOrder = 5;
    this.scene.add(mesh);
    let t = 0;
    this.addEffect({
      update: (dt) => {
        t += dt;
        const k = clamp(t / duration, 0, 1);
        const e = 1 - Math.pow(1 - k, 2.4);
        mat.uniforms.uProg.value = 0.06 + e * 0.94;
        mat.uniforms.uAlpha.value = Math.max(0, 1 - k * k);
        mesh.scale.setScalar(radius * (0.35 + e * 0.95));
        if (k >= 1) { this.scene.remove(mesh); mat.dispose(); return true; }
        return false;
      },
    });
  }

  // ------------------------------------------------------------ update
  /** realDt drives timers & slow-motion easing; simDt drives particles/effects
   *  (so slow-motion slows the world without prolonging itself). */
  update(realDt, simDt = realDt, time = 0) {
    this.time = time;
    this._lightTime = time;
    this.hitStop = Math.max(0, this.hitStop - realDt);
    this._slowTimer = Math.max(0, this._slowTimer - realDt);
    const target = this._slowTimer > 0 ? this._slowScale : 1;
    this.timeScale = lerp(this.timeScale, target, Math.min(1, realDt * 9));
    if (Math.abs(this.timeScale - 1) < 0.01) this.timeScale = 1;

    const dt = simDt;
    this.sparks.update(dt);
    this.dust.update(dt);

    for (let i = this.effects.length - 1; i >= 0; i--) {
      const e = this.effects[i];
      const done = e.update(dt);
      if (done) this.effects.splice(i, 1);
    }
    for (let i = this.decals.length - 1; i >= 0; i--) {
      const d = this.decals[i];
      if (!d.active) continue;
      d.t += dt;
      const k = d.t / d.life;
      d.mesh.material.opacity = 0.82 * (1 - k);
      if (k >= 1) {
        d.active = false;
        d.mesh.visible = false;
      }
    }
    // pooled flash + god-ray sprites
    for (const f of this._flashes) {
      if (!f.active) continue;
      f.t += dt;
      const k = f.t / f.life;
      if (k >= 1) { f.active = false; f.sprite.visible = false; continue; }
      const e = 1 - Math.pow(1 - k, 3);
      f.mat.opacity = (1 - k) * (1 - k) * 0.46;
      f.sprite.scale.setScalar(f.s0 + (f.s1 - f.s0) * e);
    }
    for (const f of this._raysPool) {
      if (!f.active) continue;
      f.t += dt;
      const k = f.t / f.life;
      if (k >= 1) { f.active = false; f.sprite.visible = false; continue; }
      const e = 1 - Math.pow(1 - k, 3);
      f.mat.opacity = (1 - k) * 0.46;
      f.mat.rotation = f.t * 1.3;
      f.sprite.scale.setScalar(f.s0 + (f.s1 - f.s0) * e);
    }
    // pooled ground glow decals
    for (const g of this._glowDecals) {
      if (!g.active) continue;
      g.t += dt;
      const k = g.t / g.life;
      g.mat.opacity = (1 - k) * (1 - k) * 0.55;
      if (k >= 1) { g.active = false; g.mesh.visible = false; }
    }
    // pooled lights
    for (const l of this.lights) {
      if (!l.userData.busy) continue;
      l.userData.t += dt;
      const k = l.userData.t / l.userData.life;
      if (k >= 1) { l.userData.busy = false; l.intensity = 0; l.position.y = -50; }
      else if (l.intensity > 0) {
        const fade = Math.max(0, 1 - k) * (1 - k);
        l.intensity = fade * l.userData.max;
      }
    }
  }

  dispose() {
    this.sparks.dispose();
    this.dust.dispose();
  }
}
