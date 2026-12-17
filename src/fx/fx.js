// Visual effects director for the arena combat prototype.
// Owns: GPU point-sprite particle pools (additive sparks + soft dust),
// composite astra detonations (plasma core, shockwave/mandala rings, light
// pillar, embers, flash light), jagged lightning, surface impacts with
// decals, and camera/screen feedback routed through the Renderer.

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
  gr.addColorStop(0.18, 'rgba(255,255,255,0.85)');
  gr.addColorStop(0.45, 'rgba(255,255,255,0.32)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  _tex.glow = t;
  return t;
}

function scorchTexture() {
  if (_tex.scorch) return _tex.scorch;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 4, 64, 64, 64);
  gr.addColorStop(0, 'rgba(0,0,0,0.85)');
  gr.addColorStop(0.45, 'rgba(10,6,3,0.5)');
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  _tex.scorch = t;
  return t;
}

function colorOf(c, fallback = 0xffaa55) {
  return c instanceof THREE.Color ? c.clone() : new THREE.Color(c ?? fallback);
}

// ---------------------------------------------------------------- particles
const PARTICLE_VERT = /* glsl */`
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aAlpha;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vColor = aColor;
    vAlpha = aAlpha;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * (280.0 / max(0.15, -mv.z));
    gl_Position = projectionMatrix * mv;
  }
`;
const PARTICLE_FRAG = /* glsl */`
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec2 p = gl_PointCoord - 0.5;
    float d = length(p);
    if (d > 0.5) discard;
    float a = smoothstep(0.5, 0.05, d);
    a *= a;
    gl_FragColor = vec4(vColor * vAlpha * a, a * vAlpha);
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

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setDrawRange(0, 0);
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);

    this.material = new THREE.ShaderMaterial({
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

  spawn(x, y, z, vx, vy, vz, color, size, life, gravity = 0, drag = 0, grow = 0) {
    if (this.count >= this.max) return;
    const i = this.count++;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.col[i * 3] = color.r; this.col[i * 3 + 1] = color.g; this.col[i * 3 + 2] = color.b;
    this.baseSize[i] = size; this.size[i] = size;
    this.life[i] = life; this.age[i] = 0;
    this.alpha[i] = 0;
    this.grav[i] = gravity; this.drag[i] = drag; this.grow[i] = grow;
  }

  _move(from, to) {
    this.pos[to * 3] = this.pos[from * 3];
    this.pos[to * 3 + 1] = this.pos[from * 3 + 1];
    this.pos[to * 3 + 2] = this.pos[from * 3 + 2];
    this.vel[to * 3] = this.vel[from * 3];
    this.vel[to * 3 + 1] = this.vel[from * 3 + 1];
    this.vel[to * 3 + 2] = this.vel[from * 3 + 2];
    this.col[to * 3] = this.col[from * 3];
    this.col[to * 3 + 1] = this.col[from * 3 + 1];
    this.col[to * 3 + 2] = this.col[from * 3 + 2];
    this.baseSize[to] = this.baseSize[from];
    this.size[to] = this.size[from];
    this.life[to] = this.life[from];
    this.age[to] = this.age[from];
    this.alpha[to] = this.alpha[from];
    this.grav[to] = this.grav[from];
    this.drag[to] = this.drag[from];
    this.grow[to] = this.grow[from];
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
      this.alpha[i] = Math.min(1, t * 8) * Math.pow(1 - t, 1.4);
      this.size[i] = this.baseSize[i] * (1 + this.grow[i] * t * t);
      i++;
    }
    this.geo.setDrawRange(0, this.count);
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.aColor.needsUpdate = true;
    this.geo.attributes.aSize.needsUpdate = true;
    this.geo.attributes.aAlpha.needsUpdate = true;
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
  }

  // ------------------------------------------------------------ helpers
  get slowMo() { return this._slowTimer > 0 ? 1 : 0; }

  addEffect(effect) { this.effects.push(effect); return effect; }

  shake(amount) {
    this.renderer?.addShake?.(amount);
  }

  flash(color, amount = 0.3) {
    this.renderer?.pulseFlash?.(color, amount);
  }

  slowMoPulse(duration = 0.35, scale = 0.38) {
    this._slowTimer = Math.max(this._slowTimer, duration);
    this._slowScale = scale;
    this.renderer?.setSlow?.(1);
  }

  // ------------------------------------------------------------ particle helpers
  /** Emit glowing sparks radially from a point. */
  sparkBurst(pos, { count = 30, color = 0xffc266, speed = 8, up = 0.4, size = 0.5, life = 0.6, spread = 1, gravity = 12, drag = 1.6 } = {}) {
    const c = colorOf(color);
    for (let i = 0; i < count; i++) {
      const a = R(0, Math.PI * 2);
      const el = R(-0.25, 1) * Math.PI * 0.5;
      const sp = speed * (0.35 + R(0, 0.9)) * spread;
      const vx = Math.cos(a) * Math.cos(el) * sp;
      const vz = Math.sin(a) * Math.cos(el) * sp;
      const vy = (Math.sin(el) * sp + up * speed);
      const hot = c.clone().lerp(new THREE.Color(1, 1, 1), R(0.15, 0.6) * 0.4);
      this.sparks.spawn(
        pos.x + R(-0.12, 0.12), pos.y + R(-0.12, 0.12), pos.z + R(-0.12, 0.12),
        vx, vy, vz, hot, size * R(0.5, 1.5), life * R(0.55, 1.25), gravity, drag, -0.3
      );
    }
  }

  /** Emit soft dust/smoke that expands and fades. */
  dustBurst(pos, { count = 14, color = 0xb59470, speed = 3, size = 2.2, life = 1.3, up = 0.35, gravity = -0.4, spread = 1 } = {}) {
    const c = colorOf(color);
    for (let i = 0; i < count; i++) {
      const a = R(0, Math.PI * 2);
      const r = R(0, 0.5) * spread;
      const cc = c.clone().multiplyScalar(R(0.75, 1.15));
      this.dust.spawn(
        pos.x + Math.cos(a) * r, pos.y + R(0.05, 0.4), pos.z + Math.sin(a) * r,
        Math.cos(a) * speed * R(0.3, 1), R(0.4, 1.4) * speed * up, Math.sin(a) * speed * R(0.3, 1),
        cc, size * R(0.6, 1.5), life * R(0.65, 1.3), gravity, 1.4, 1.6
      );
    }
  }

  // ------------------------------------------------------------ composite astra blast
  astraBurst(position, astra, opts = {}) {
    const scale = opts.scale ?? 1;
    const mandala = opts.mandala ?? false;
    const c1 = colorOf(astra?.color, 0xff7a2a);
    const c2 = colorOf(astra?.color2, 0xffe0a0);
    const pos = position.clone ? position.clone() : new THREE.Vector3(position.x, position.y, position.z);
    const groundY = opts.groundY ?? 0.06;

    const fx = this;
    const group = new THREE.Group();
    this.scene.add(group);
    const gpos = pos.clone();
    const ringPos = new THREE.Vector3(pos.x, groundY, pos.z);

    let t = 0;
    const life = 1.35 + 0.25 * scale;

    // --- flash sprite
    const flashMat = new THREE.SpriteMaterial({
      map: glowTexture(), color: c2, transparent: true, opacity: 1,
      blending: THREE.AdditiveBlending, depthWrite: false, depthTest: true,
    });
    const flash = new THREE.Sprite(flashMat);
    flash.position.copy(gpos);
    flash.scale.setScalar(1);
    this.scene.add(flash);

    // --- plasma core (noise sphere)
    const coreMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uColorA: { value: c1 }, uColorB: { value: c2 }, uFade: { value: 1 } },
      vertexShader: /* glsl */`
        varying vec3 vPos; varying vec3 vN; varying vec3 vView;
        void main(){
          vPos = position;
          vN = normalize(normalMatrix * normal);
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vView = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */`
        uniform float uTime; uniform vec3 uColorA; uniform vec3 uColorB; uniform float uFade;
        varying vec3 vPos; varying vec3 vN; varying vec3 vView;
        float hash(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
        float noise(vec3 x){
          vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
                     mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
        }
        float fbm(vec3 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++){ s += a * noise(p); p = p * 2.02 + 11.3; a *= 0.5; } return s; }
        void main(){
          float n = fbm(vPos * 3.4 + vec3(0.0, uTime * 6.0, uTime * 2.5));
          float fres = pow(1.0 - abs(dot(vN, vView)), 1.8);
          vec3 col = mix(uColorA, uColorB, smoothstep(0.35, 0.8, n + fres * 0.5));
          float a = (0.35 + n * 0.9 + fres * 1.3) * uFade;
          gl_FragColor = vec4(col * a * 2.6, 1.0);
        }
      `,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.75, 3), coreMat);
    core.position.copy(gpos);
    this.scene.add(core);

    // --- ground shockwave rings
    const mkRing = (col, radius, spokes, thick) => {
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uProg: { value: 0 }, uColor: { value: col.clone() }, uAlpha: { value: 1 }, uSpokes: { value: spokes }, uThick: { value: thick },
        },
        vertexShader: /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: /* glsl */`
          uniform float uProg, uAlpha, uSpokes, uThick; uniform vec3 uColor; varying vec2 vUv;
          void main(){
            vec2 p = vUv * 2.0 - 1.0;
            float r = length(p);
            float ring = smoothstep(uThick, 0.0, abs(r - uProg));
            float trail = smoothstep(uProg, uProg - 0.28, r) * smoothstep(0.02, 0.15, r) * 0.35;
            float ang = atan(p.y, p.x);
            float spokes = pow(0.5 + 0.5 * sin(ang * uSpokes + r * 14.0 - uProg * 9.0), 4.0);
            float petal = smoothstep(uProg, uProg * 0.25, r) * spokes * 0.9;
            float edge = smoothstep(0.06, 0.0, r - uProg * 0.92) * 0.4;
            float m = clamp(ring * 1.6 + trail + petal + edge, 0.0, 3.0) * step(r, 1.0);
            gl_FragColor = vec4(uColor * m * uAlpha * 2.2, m);
          }
        `,
        transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
      });
      const geo = new THREE.PlaneGeometry(2, 2);
      geo.rotateX(-Math.PI / 2);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.copy(ringPos);
      mesh.position.y += 0.02;
      mesh.scale.setScalar(0.1);
      mesh.renderOrder = 5;
      this.scene.add(mesh);
      return { mesh, mat, radius };
    };
    const ringR = 3.4 * scale * (mandala ? 1.35 : 1);
    const ringA = mkRing(c2, ringR, 0, 0.035);
    const ringB = mkRing(c1, ringR * 0.8, mandala ? 16 : 8, 0.03);
    const rings = [ringA, ringB];

    // --- light pillar
    const pillarMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uColor: { value: c2.clone() }, uColor2: { value: c1.clone() }, uAlpha: { value: 1 } },
      vertexShader: /* glsl */`
        varying vec2 vUv; varying vec3 vN; varying vec3 vV;
        void main(){
          vUv = uv;
          vN = normalize(normalMatrix * normal);
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vV = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */`
        uniform float uTime, uAlpha; uniform vec3 uColor, uColor2; varying vec2 vUv; varying vec3 vN; varying vec3 vV;
        void main(){
          float fres = pow(1.0 - abs(dot(vN, vV)), 1.7);
          float grad = smoothstep(0.0, 0.06, vUv.y) * smoothstep(1.0, 0.3, vUv.y);
          float streak = 0.55 + 0.45 * sin(vUv.x * 62.8 + uTime * 26.0) * sin(vUv.x * 25.1 - uTime * 17.0);
          vec3 col = mix(uColor2, uColor, vUv.y);
          float a = fres * grad * (0.55 + streak * 0.75) * uAlpha;
          gl_FragColor = vec4(col * a * 3.4, a);
        }
      `,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    const pillarH = (7 + 5 * scale) * (mandala ? 1.4 : 1);
    const pillarGeo = new THREE.CylinderGeometry(0.35 * scale, 1.15 * scale, pillarH, 28, 1, true);
    pillarGeo.translate(0, pillarH / 2, 0);
    const pillar = new THREE.Mesh(pillarGeo, pillarMat);
    pillar.position.copy(ringPos);
    this.scene.add(pillar);

    // --- flash point light
    const light = new THREE.PointLight(c1.getHex(), 0, 34 * scale, 1.9);
    light.position.copy(gpos);
    light.position.y += 1;
    this.scene.add(light);

    // --- particles
    this.sparkBurst(gpos, { count: Math.round(70 * Math.min(2, scale)), color: c2, speed: 10 * scale, size: 0.7 * scale, life: 0.9, gravity: 9 });
    this.sparkBurst(gpos, { count: Math.round(40 * Math.min(2, scale)), color: c1, speed: 5 * scale, size: 1.1 * scale, life: 1.3, gravity: -1.2, drag: 1.1, up: 0.9 });
    this.dustBurst(ringPos, { count: 26, color: c1.clone().lerp(new THREE.Color(0xb09070), 0.55), speed: 7.5 * scale, size: 2.8 * scale, life: 1.6, up: 0.22, spread: 1.5 * scale });

    // --- screen feedback
    const cam = this.camera;
    const dist = cam ? cam.position.distanceTo(pos) : 10;
    const proximity = clamp(1 - dist / 40, 0.25, 1);
    this.addEffect({
      update: (dt) => {
        t += dt;
        const k = clamp(t / life, 0, 1);
        const kf = clamp(t / 0.42, 0, 1); // fast flash envelope
        const e = 1 - Math.pow(1 - kf, 3);

        flashMat.opacity = Math.max(0, (1 - kf) * (1 - kf)) * 1.15;
        flash.scale.setScalar((1.2 + e * 9.5) * scale);
        flash.position.copy(gpos);

        coreMat.uniforms.uTime.value = t;
        coreMat.uniforms.uFade.value = Math.max(0, 1 - kf) * 1.4 + 0.02 * (1 - k);
        core.scale.setScalar((0.55 + e * 2.4 + k * 1.4) * scale);
        core.position.copy(gpos);

        pillarMat.uniforms.uTime.value = t;
        const pk = clamp(t / 0.5, 0, 1);
        pillarMat.uniforms.uAlpha.value = Math.max(0, 1 - pk) * (0.55 + 0.45 * Math.sin(k * 40));
        pillar.scale.set(1 + e * 0.9, 0.4 + e * 1.25, 1 + e * 0.9);
        pillar.position.copy(ringPos);

        for (let ri = 0; ri < rings.length; ri++) {
          const rg = rings[ri];
          const rk = clamp(t / (0.75 + ri * 0.28), 0, 1);
          const re = 1 - Math.pow(1 - rk, 2.4);
          rg.mat.uniforms.uProg.value = 0.08 + re * 0.92;
          rg.mat.uniforms.uAlpha.value = Math.max(0, 1 - rk * rk);
          rg.mesh.scale.setScalar(rg.radius * (0.35 + re * 0.95));
          rg.mesh.visible = rg.mat.uniforms.uAlpha.value > 0.01;
        }

        light.intensity = Math.max(0, 1 - kf) * 260 * scale * scale;
        light.distance = 34 * scale;

        if (t >= life) {
          this.scene.remove(flash, core, pillar, light);
          for (const rg of rings) { this.scene.remove(rg.mesh); rg.mesh.geometry.dispose(); rg.mat.dispose(); }
          flashMat.dispose();
          coreMat.dispose(); core.geometry.dispose();
          pillarMat.dispose(); pillarGeo.dispose();
          return true;
        }
        return false;
      },
    });

    // camera / renderer feedback
    this.flash(c2, 0.22 * proximity * Math.min(1.6, scale));
    this.shake(0.18 * scale * proximity + 0.06 * scale);
    if (scale >= 1.15 || mandala) this.slowMoPulse(0.28 + 0.1 * scale, 0.4);
  }

  // ------------------------------------------------------------ lightning
  lightning(points, astra) {
    const c1 = colorOf(astra?.color2, 0xd8ecff);
    const c2 = colorOf(astra?.color, 0x7fa8ff);
    const bolts = [];
    const group = new THREE.Group();
    this.scene.add(group);
    const makeBolt = (a, b, disp, mat, segs = 16) => {
      const pts = [];
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const p = a.clone().lerp(b, t);
        const env = Math.sin(t * Math.PI);
        p.x += R(-1, 1) * disp * env;
        p.y += R(-1, 1) * disp * env;
        p.z += R(-1, 1) * disp * env;
        pts.push(p);
      }
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      const line = new THREE.Line(geo, mat);
      line.frustumCulled = false;
      group.add(line);
      bolts.push({ line, geo });
    };
    const matCore = new THREE.LineBasicMaterial({ color: c1, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false });
    const matGlow = new THREE.LineBasicMaterial({ color: c2, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false });
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i], b = points[i + 1];
      makeBolt(a, b, 0.55, matCore, 18);
      makeBolt(a, b, 0.95, matGlow, 14);
      makeBolt(a, b, 0.4, matCore, 16);
      this.sparkBurst(b, { count: 26, color: c1, speed: 9, size: 0.6, life: 0.55, gravity: 8 });
    }
    const light = new THREE.PointLight(c2.getHex(), 120, 26, 2);
    light.position.copy(points[points.length - 1]);
    group.add(light);

    let t = 0;
    this.addEffect({
      update: (dt) => {
        t += dt;
        const k = clamp(t / 0.38, 0, 1);
        const flick = (R() > 0.25 ? 1 : 0.25) * (1 - k);
        matCore.opacity = flick;
        matGlow.opacity = flick * 0.7;
        light.intensity = flick * 180;
        if (k >= 1) { this.scene.remove(group); matCore.dispose(); matGlow.dispose(); for (const b of bolts) b.geo.dispose(); return true; }
        return false;
      },
    });
    this.flash(c1, 0.16);
    this.shake(0.16);
    this.audio?.sfx?.('hitArmor');
  }

  // ------------------------------------------------------------ surface impacts
  impact(surfaceName, position, arrow = null, opts = {}) {
    const s = SURFACES[surfaceName] || SURFACES.ground;
    const pos = position.clone ? position.clone() : new THREE.Vector3(position.x, position.y, position.z);
    const scale = opts.scale ?? 1;
    this.sparkBurst(pos, { count: Math.round(s.sparks * scale), color: s.sparkColor, speed: 6.5 * scale, size: 0.48, life: 0.55, gravity: 10 });
    this.dustBurst(pos, { count: Math.round(s.dust * scale), color: s.dustColor, speed: 2.4 * scale, size: 1.5, life: 1.15, up: 0.3 });
    if (s.decal && surfaceName === 'ground') this.addDecal(pos, 1.1 * scale);
    this.shake(s.shake * scale * (arrow?.heavy ? 1.5 : 1));
  }

  addDecal(pos, size = 1) {
    if (this.decals.length > 24) {
      const old = this.decals.shift();
      this.scene.remove(old.mesh);
      old.mesh.geometry.dispose();
      old.mesh.material.dispose();
    }
    const geo = new THREE.PlaneGeometry(2, 2);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      map: scorchTexture(), transparent: true, opacity: 0.75, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, color: 0x2a1c10,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(pos.x, 0.035, pos.z);
    mesh.scale.setScalar(size * 0.7);
    mesh.renderOrder = 2;
    this.scene.add(mesh);
    this.decals.push({ mesh, t: 0, life: 9 });
  }

  // ------------------------------------------------------------ misc
  damageTaken() {
    this.renderer?.pulseDamage?.(0.85);
    this.shake(0.4);
  }

  /** A short forward spear/beam of light used by boss attacks. */
  beam(from, to, color = 0xffb060, width = 0.5) {
    const a = from.clone(), b = to.clone();
    const len = a.distanceTo(b);
    const dir = b.clone().sub(a).normalize();
    const geo = new THREE.CylinderGeometry(width, width * 0.6, len, 12, 1, true);
    geo.translate(0, len / 2, 0);
    geo.rotateX(Math.PI / 2); // align along +z
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(a);
    mesh.lookAt(b);
    this.scene.add(mesh);
    const glowMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.65, blending: THREE.AdditiveBlending, depthWrite: false });
    const glow = new THREE.Mesh(geo, glowMat);
    glow.scale.set(0.4, 0.4, 1);
    mesh.add(glow);
    let t = 0;
    this.addEffect({
      update: (dt) => {
        t += dt;
        const k = clamp(t / 0.45, 0, 1);
        mat.opacity = (1 - k) * 0.9;
        glowMat.opacity = (1 - k) * 0.7;
        mesh.scale.set(1 + k * 1.6, 1 + k * 1.6, 1);
        if (k >= 1) { this.scene.remove(mesh); geo.dispose(); mat.dispose(); glowMat.dispose(); return true; }
        return false;
      },
    });
    this.sparkBurst(b, { count: 34, color, speed: 9, size: 0.6, life: 0.7 });
    this.flash(color, 0.12);
    this.shake(0.16);
  }

  /** Telegraph indicator ring on the ground (damage zone preview). */
  groundTelegraph(pos, radius, color = 0xff5a2a, duration = 1.1) {
    const mat = new THREE.ShaderMaterial({
      uniforms: { uProg: { value: 0 }, uColor: { value: colorOf(color) } },
      vertexShader: /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */`
        uniform float uProg; uniform vec3 uColor; varying vec2 vUv;
        void main(){
          vec2 p = vUv * 2.0 - 1.0;
          float r = length(p);
          float aa = 0.035;
          float outer = smoothstep(1.0, 1.0 - aa * 2.0, r) * smoothstep(1.0 - aa * 4.0, 1.0 - aa, r);
          float fill = smoothstep(uProg + 0.02, uProg - 0.02, r) * step(r, 1.0) * 0.28;
          float inner = smoothstep(0.0, 0.04, r) * 0.14 + smoothstep(0.03, 0.0, abs(r - uProg)) * 0.85;
          float ang = atan(p.y, p.x);
          float rays = pow(0.5 + 0.5 * sin(ang * 12.0), 6.0) * smoothstep(1.0, 0.35, r) * smoothstep(0.15, 0.95, r) * 0.18;
          float m = outer * 0.9 + fill + inner + rays;
          gl_FragColor = vec4(uColor * m * 2.2, m);
        }
      `,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    const geo = new THREE.PlaneGeometry(2, 2);
    geo.rotateX(-Math.PI / 2);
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
        mat.uniforms.uProg.value = k * 1.05;
        const fade = t > duration ? Math.max(0, 1 - (t - duration) / 0.25) : 1;
        mat.uniforms.uProg.value = Math.min(1.05, mat.uniforms.uProg.value);
        mat.uniforms.uColor.value.multiplyScalar(1); // keep
        if (fade < 1) {
          mat.uniforms.uProg.value = 1.05;
          mesh.material.opacity = fade;
        }
        if (t > duration + 0.25) {
          done = true;
          this.scene.remove(mesh); geo.dispose(); mat.dispose();
          return true;
        }
        return false;
      },
    });
    return {
      finish: () => { done = true; },
      mesh,
    };
  }

  /** Expanding pure shockwave (no particles) for parries/dodges. */
  pulseRing(pos, radius = 3, color = 0xffe0a0, duration = 0.45, y = 0.07) {
    const mat = new THREE.ShaderMaterial({
      uniforms: { uProg: { value: 0 }, uAlpha: { value: 1 }, uColor: { value: colorOf(color) } },
      vertexShader: /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */`
        uniform float uProg, uAlpha; uniform vec3 uColor; varying vec2 vUv;
        void main(){
          vec2 p = vUv * 2.0 - 1.0; float r = length(p);
          float ring = smoothstep(0.05, 0.0, abs(r - uProg)) + smoothstep(uProg, 0.0, r) * 0.12;
          gl_FragColor = vec4(uColor * ring * uAlpha * 2.6, ring * uAlpha);
        }
      `,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    const geo = new THREE.PlaneGeometry(2, 2);
    geo.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(pos.x, y, pos.z);
    mesh.scale.setScalar(radius);
    this.scene.add(mesh);
    let t = 0;
    this.addEffect({
      update: (dt) => {
        t += dt;
        const k = clamp(t / duration, 0, 1);
        mat.uniforms.uProg.value = 0.05 + (1 - Math.pow(1 - k, 2.2)) * 0.95;
        mat.uniforms.uAlpha.value = 1 - k;
        if (k >= 1) { this.scene.remove(mesh); geo.dispose(); mat.dispose(); return true; }
        return false;
      },
    });
  }

  // ------------------------------------------------------------ update
  update(dt, time = 0) {
    // dt here is already scaled by fx.timeScale from main loop, realDt for timers
    this.time = time;
    this.hitStop = Math.max(0, this.hitStop - dt);
    this._slowTimer = Math.max(0, this._slowTimer - dt);
    const target = this._slowTimer > 0 ? this._slowScale : 1;
    this.timeScale = lerp(this.timeScale, target, Math.min(1, dt * 9));
    if (Math.abs(this.timeScale - 1) < 0.01) this.timeScale = 1;

    this.sparks.update(dt);
    this.dust.update(dt);

    for (let i = this.effects.length - 1; i >= 0; i--) {
      const e = this.effects[i];
      const done = e.update(dt);
      if (done) this.effects.splice(i, 1);
    }
    for (let i = this.decals.length - 1; i >= 0; i--) {
      const d = this.decals[i];
      d.t += dt;
      const k = d.t / d.life;
      d.mesh.material.opacity = 0.75 * (1 - k);
      if (k >= 1) {
        this.scene.remove(d.mesh);
        d.mesh.geometry.dispose();
        d.mesh.material.dispose();
        this.decals.splice(i, 1);
      }
    }
  }

  dispose() {
    this.sparks.dispose();
    this.dust.dispose();
  }
}
