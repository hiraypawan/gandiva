// Living elements on the field: fire that spreads through grass and buildings,
// water that puts fire out and leaves wet ground, and wind that either feeds
// a fire or blows it out and dries the ground. One coarse grid (2.2 m cells)
// simulates at 10 Hz; pooled sprites and puddles draw the result.

import * as THREE from 'three';
import { terrainHeight } from './env.js';

const CELL = 2.2;
const N = 50;
const HALF = (N * CELL) / 2;
const MAX_FLAME = 110;
const MAX_PUDDLE = 20;

let _glow = null;
function glowTex() {
  if (_glow) return _glow;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.3, 'rgba(255,255,255,0.65)');
  gr.addColorStop(0.7, 'rgba(255,255,255,0.14)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  _glow = new THREE.CanvasTexture(c);
  return _glow;
}

// Teardrop flame tongue (white alpha shape; the sprite colour gives the hue).
let _flame = null;
function flameTex() {
  if (_flame) return _flame;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 46, 2, 32, 40, 30);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.3, 'rgba(255,255,255,0.88)');
  gr.addColorStop(0.65, 'rgba(255,255,255,0.42)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.beginPath();
  g.moveTo(33, 2);
  g.bezierCurveTo(46, 20, 56, 34, 49, 50);
  g.bezierCurveTo(44, 61, 20, 61, 15, 50);
  g.bezierCurveTo(8, 34, 22, 22, 33, 2);
  g.fill();
  _flame = new THREE.CanvasTexture(c);
  return _flame;
}

export class Elements {
  constructor(scene, { env, fx, audio, destruction, onBurn } = {}) {
    this.scene = scene;
    this.env = env;
    this.fx = fx;
    this.audio = audio;
    this.destruction = destruction;
    this.onBurn = onBurn || null;
    this.fire = new Float32Array(N * N);
    this.wet = new Float32Array(N * N);
    this.time = 0;
    this._acc = 0;
    this._soundT = 0;
    this._burnAcc = new Map();
    this._cellT = 0;
    this._list = [];
    this._wetList = [];

    // pooled flame sprites: big orange body + small hot core
    const mkPool = (color, opacity, size, ro) => {
      const mat = new THREE.SpriteMaterial({
        map: flameTex(), color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false,
      });
      const arr = [];
      for (let i = 0; i < MAX_FLAME; i++) {
        const s = new THREE.Sprite(mat);
        s.visible = false;
        s.renderOrder = ro;
        s.frustumCulled = false;
        scene.add(s);
        arr.push(s);
      }
      return { mat, arr, color };
    };
    this.flameOuter = mkPool(0xff5a14, 0.75, 1.6, 4);
    this.flameInner = mkPool(0xffd25a, 0.95, 0.9, 5);

    // pooled water puddles: planar-mirror reflection + animated ripple wobble
    const pGeo = new THREE.CircleGeometry(1, 28);
    pGeo.rotateX(-Math.PI / 2);
    const mirror = env?.gfx?.mirror;
    this.puddleMat = new THREE.MeshStandardMaterial({
      color: 0x2a5f8f, roughness: 0.06, metalness: 0.1, transparent: true, opacity: 0.86,
      emissive: 0x06182c, emissiveIntensity: 0.5, depthWrite: false,
    });
    const uTimeP = env?.uTime || { value: 0 };
    this.puddleMat.onBeforeCompile = (shader) => {
      shader.uniforms.uMirrorMap = { value: mirror ? mirror.rt.texture : null };
      shader.uniforms.uMirrorMatrix = { value: mirror ? mirror.textureMatrix : new THREE.Matrix4() };
      shader.uniforms.uTime = uTimeP;
      shader.vertexShader = 'varying vec3 vWPosP;\n' + shader.vertexShader.replace(
        '#include <worldpos_vertex>',
        '#include <worldpos_vertex>\n  vWPosP = (modelMatrix * vec4(transformed, 1.0)).xyz;'
      );
      let fs = 'varying vec3 vWPosP;\nuniform sampler2D uMirrorMap;\nuniform mat4 uMirrorMatrix;\nuniform float uTime;\n' +
        'float pHash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }\n' +
        'float pNoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(pHash(i), pHash(i + vec2(1.0, 0.0)), f.x), mix(pHash(i + vec2(0.0, 1.0)), pHash(i + vec2(1.0, 1.0)), f.x), f.y); }\n' +
        shader.fragmentShader;
      fs = fs.replace('#include <opaque_fragment>', /* glsl */`
        {
          vec4 mc = uMirrorMatrix * vec4(vWPosP, 1.0);
          vec2 ruv = mc.xy / max(mc.w, 0.0001);
          vec2 wob = vec2(
            pNoise(vWPosP.xz * 4.2 + vec2(uTime * 0.85, 0.0)) - 0.5,
            pNoise(vWPosP.zx * 4.2 - vec2(0.0, uTime * 0.7)) - 0.5);
          ruv += wob * 0.012;
          vec3 mr = texture2D(uMirrorMap, clamp(ruv, 0.002, 0.998)).rgb;
          float fres = pow(1.0 - clamp(dot(normalize(cameraPosition - vWPosP), vec3(0.0, 1.0, 0.0)), 0.0, 1.0), 2.0);
          outgoingLight = mix(outgoingLight, mr, clamp(0.45 + 0.5 * fres, 0.0, 0.92));
        }
        #include <opaque_fragment>
      `);
      shader.fragmentShader = fs;
    };
    this.puddleMat.customProgramCacheKey = () => 'puddle-mirror';
    this.puddles = [];
    for (let i = 0; i < MAX_PUDDLE; i++) {
      const m = new THREE.Mesh(pGeo, this.puddleMat);
      m.visible = false;
      m.renderOrder = 2;
      scene.add(m);
      this.puddles.push(m);
    }

    // pooled fire light
    this.light = new THREE.PointLight(0xff7a2a, 0, 22, 2);
    this.light.position.set(0, -80, 0);
    scene.add(this.light);
  }

  _idx(x, z) {
    const ix = Math.floor((x + HALF) / CELL);
    const iz = Math.floor((z + HALF) / CELL);
    if (ix < 0 || iz < 0 || ix >= N || iz >= N) return -1;
    return iz * N + ix;
  }

  cellCenter(i) {
    const ix = i % N, iz = (i / N) | 0;
    return [(ix + 0.5) * CELL - HALF, (iz + 0.5) * CELL - HALF];
  }

  fireAt(x, z) {
    const i = this._idx(x, z);
    return i < 0 ? 0 : this.fire[i];
  }

  wetAt(x, z) {
    const i = this._idx(x, z);
    return i < 0 ? 0 : this.wet[i];
  }

  activeFires() {
    let n = 0;
    for (let i = 0; i < this.fire.length; i++) if (this.fire[i] > 0.06) n++;
    return n;
  }

  /** Light fire inside a radius. Water-soaked cells resist it. */
  ignite(x, z, radius, strength = 1) {
    const r = Math.max(0.8, radius);
    const x0 = Math.max(0, Math.floor((x - r + HALF) / CELL)), x1 = Math.min(N - 1, Math.floor((x + r + HALF) / CELL));
    const z0 = Math.max(0, Math.floor((z - r + HALF) / CELL)), z1 = Math.min(N - 1, Math.floor((z + r + HALF) / CELL));
    let lit = 0;
    for (let iz = z0; iz <= z1; iz++) {
      for (let ix = x0; ix <= x1; ix++) {
        const cx = (ix + 0.5) * CELL - HALF, cz = (iz + 0.5) * CELL - HALF;
        const d = Math.hypot(cx - x, cz - z);
        if (d > r) continue;
        const i = iz * N + ix;
        const k = (1 - d / r) * 0.85 + 0.25;
        const wet = this.wet[i];
        if (wet > 0.35) continue; // soaked ground will not catch
        const v = Math.min(1.6, strength * k);
        if (v > this.fire[i]) { this.fire[i] = v; lit++; }
      }
    }
    if (lit) this.env?.react?.(x, z, r, { scorch: 0.5, ember: 0.6, flatten: 0.2 });
    return lit;
  }

  /** Water falls: it puts fire out and soaks the ground into puddles. */
  water(x, z, radius, amount = 1) {
    const r = Math.max(1, radius);
    const x0 = Math.max(0, Math.floor((x - r + HALF) / CELL)), x1 = Math.min(N - 1, Math.floor((x + r + HALF) / CELL));
    const z0 = Math.max(0, Math.floor((z - r + HALF) / CELL)), z1 = Math.min(N - 1, Math.floor((z + r + HALF) / CELL));
    let put = 0;
    for (let iz = z0; iz <= z1; iz++) {
      for (let ix = x0; ix <= x1; ix++) {
        const cx = (ix + 0.5) * CELL - HALF, cz = (iz + 0.5) * CELL - HALF;
        const d = Math.hypot(cx - x, cz - z);
        if (d > r) continue;
        const i = iz * N + ix;
        const k = (1 - d / r) * 0.9 + 0.2;
        if (this.fire[i] > 0.05) { this.fire[i] *= Math.max(0, 1 - k * 2.2 * amount); put++; if (this.fire[i] < 0.05) this.fire[i] = 0; }
        this.wet[i] = Math.min(2.2, this.wet[i] + amount * k * 1.15);
      }
    }
    this.env?.react?.(x, z, r, { wet: 0.9, scorch: 0, ember: 0 });
    return put;
  }

  /**
   * Wind. mode 'stoke' feeds fire and dries nothing; 'quench' blows fires out
   * and dries the wet ground. Returns { fire, wet } = how many cells changed.
   */
  wind(x, z, radius, mode = 'stoke', power = 1) {
    const r = Math.max(2, radius);
    const x0 = Math.max(0, Math.floor((x - r + HALF) / CELL)), x1 = Math.min(N - 1, Math.floor((x + r + HALF) / CELL));
    const z0 = Math.max(0, Math.floor((z - r + HALF) / CELL)), z1 = Math.min(N - 1, Math.floor((z + r + HALF) / CELL));
    let fCount = 0, wCount = 0;
    for (let iz = z0; iz <= z1; iz++) {
      for (let ix = x0; ix <= x1; ix++) {
        const cx = (ix + 0.5) * CELL - HALF, cz = (iz + 0.5) * CELL - HALF;
        const d = Math.hypot(cx - x, cz - z);
        if (d > r) continue;
        const i = iz * N + ix;
        const k = 1 - d / r;
        if (mode === 'stoke') {
          if (this.wet[i] > 0.3) continue;
          if (this.fire[i] > 0.02) {
            // oxygen feeds the flame: bigger, and it leaps to dry neighbours
            this.fire[i] = Math.min(1.8, this.fire[i] + 0.5 * power * k + 0.12);
            fCount++;
            const nx = ix + ((Math.random() * 3) | 0) - 1, nz = iz + ((Math.random() * 3) | 0) - 1;
            if (nx >= 0 && nz >= 0 && nx < N && nz < N) {
              const ni = nz * N + nx;
              if (this.fire[ni] < 0.1 && this.wet[ni] < 0.35) { this.fire[ni] = 0.45 * power; }
            }
          }
        } else {
          if (this.fire[i] > 0.02) {
            this.fire[i] *= Math.max(0, 1 - power * k * 1.1);
            if (this.fire[i] < 0.05) this.fire[i] = 0;
            fCount++;
          }
          if (this.wet[i] > 0.02) {
            this.wet[i] = Math.max(0, this.wet[i] - power * k * 0.75);
            wCount++;
          }
        }
      }
    }
    return { fire: fCount, wet: wCount };
  }

  clear() {
    this.fire.fill(0);
    this.wet.fill(0);
    this._burnAcc.clear();
    for (const s of this.flameOuter.arr) s.visible = false;
    for (const s of this.flameInner.arr) s.visible = false;
    for (const p of this.puddles) p.visible = false;
    this.light.intensity = 0;
  }

  update(dt, time, enemies = []) {
    this.time = time;
    this._acc += dt;
    this._cellT += dt;
    this._soundT -= dt;

    // ---- 10 Hz simulation
    if (this._acc >= 0.1) {
      const step = this._acc;
      this._acc = 0;
      const spreadP = 0.03;
      for (let iz = 0; iz < N; iz++) {
        for (let ix = 0; ix < N; ix++) {
          const i = iz * N + ix;
          const f = this.fire[i];
          const w = this.wet[i];
          if (f > 0.02) {
            if (w > 0.25) {
              // rain-soaked ground smothers fire
              this.fire[i] = Math.max(0, f - (0.9 + w) * step);
            } else {
              // grass fuel burns down slowly
              let nf = f - 0.055 * step;
              if (nf < 0.05) nf = 0;
              this.fire[i] = nf;
              // spread to dry neighbours
              if (nf > 0.35 && Math.random() < spreadP) {
                const dir = (Math.random() * 4) | 0;
                const nx = ix + (dir === 0 ? 1 : dir === 1 ? -1 : 0);
                const nz = iz + (dir === 2 ? 1 : dir === 3 ? -1 : 0);
                if (nx >= 0 && nz >= 0 && nx < N && nz < N) {
                  const ni = nz * N + nx;
                  if (this.fire[ni] < 0.08 && this.wet[ni] < 0.2) this.fire[ni] = 0.45;
                }
              }
            }
          }
          if (w > 0.001) {
            const nw = w - 0.011 * step;
            this.wet[i] = nw < 0.005 ? 0 : nw;
          }
        }
      }

      // collect active cells once per step
      this._list.length = 0;
      this._wetList.length = 0;
      for (let i = 0; i < this.fire.length; i++) {
        if (this.fire[i] > 0.07) this._list.push(i);
        if (this.wet[i] > 0.32) this._wetList.push(i);
      }

      // fire burns enemies standing in it
      if (enemies.length && this._list.length) {
        for (const e of enemies) {
          if (!e || e.dead) continue;
          const f = this.fireAt(e.pos.x, e.pos.z);
          if (f > 0.35) {
            this.onBurn?.(e, 6 * Math.min(1.5, f) * step, 'fire');
            if (this.fx && Math.random() < 0.5) {
              this.fx.sparkBurst({ x: e.pos.x, y: 1.0, z: e.pos.z }, { count: 3, color: 0xff8a2a, speed: 3, size: 0.5, life: 0.5, gravity: -3, up: 0.8 });
            }
          }
        }
      }

      // fire eats buildings it touches
      if (this.destruction && this._list.length) {
        for (const b of this.destruction.buildings) {
          if (b.destroyed) continue;
          let hot = 0;
          for (let k = 0; k < 5; k++) {
            const a = (k / 5) * Math.PI * 2;
            hot = Math.max(hot, this.fireAt(b.x + Math.cos(a) * b.radius * 0.6, b.z + Math.sin(a) * b.radius * 0.6));
            if (hot > 0.3) break;
          }
          if (hot > 0.3) {
            let acc = (this._burnAcc.get(b) || 0) + 11 * hot * step * 3;
            if (acc > 14) {
              acc = 0;
              this.destruction.damage(b, 14, null, { id: 'agni', color: 0xff6a1e, color2: 0xffd24a, kind: 'burst', radius: 4 }, null);
              if (this.fx) this.fx.sparkBurst({ x: b.x, y: b.gy + 1.5, z: b.z }, { count: 8, color: 0xff7a2a, speed: 4, size: 0.7, life: 0.8, gravity: -3, up: 1 });
            }
            this._burnAcc.set(b, acc);
          }
        }
      }
    }

    // ---- visuals: flames
    const list = this._list;
    const cam = this.fx?.camera;
    const maxDraw = Math.min(MAX_FLAME, list.length);
    const outer = this.flameOuter.arr, inner = this.flameInner.arr;
    let lit = 0;
    for (let k = 0; k < maxDraw; k++) {
      const i = list[k];
      const [cx, cz] = this.cellCenter(i);
      const f = Math.min(1.6, this.fire[i]);
      const gy = terrainHeight(cx, cz);
      const fl = 0.82 + 0.18 * Math.sin(time * 13 + cx * 3.1 + cz * 2.3);
      const sz = (0.75 + f * 0.95) * fl;
      const o = outer[k], n = inner[k];
      o.visible = true;
      o.position.set(cx + Math.sin(time * 5 + i) * 0.25, gy + 0.55 + sz * 0.42, cz + Math.cos(time * 4.3 + i) * 0.25);
      o.scale.set(sz * 1.25, sz * 1.75, 1);
      n.visible = true;
      n.position.set(o.position.x, gy + 0.45 + sz * 0.3, o.position.z);
      n.scale.set(sz * 0.62, sz * 0.9, 1);
      lit++;
    }
    for (let k = lit; k < MAX_FLAME; k++) {
      if (outer[k].visible) { outer[k].visible = false; inner[k].visible = false; }
    }
    // one pooled light follows the biggest cluster near the camera / player
    if (lit && cam) {
      let bi = -1, bd = 1e9;
      for (let k = 0; k < maxDraw; k++) {
        const [cx, cz] = this.cellCenter(list[k]);
        const d = (cx - cam.position.x) ** 2 + (cz - cam.position.z) ** 2;
        if (d < bd) { bd = d; bi = k; }
      }
      if (bi >= 0) {
        const [cx, cz] = this.cellCenter(list[bi]);
        this.light.position.set(cx, terrainHeight(cx, cz) + 1.6, cz);
        this.light.intensity = (18 + 26 * Math.min(1.5, this.fire[list[bi]])) * (0.85 + 0.15 * Math.sin(time * 17));
      }
      if (this._soundT <= 0) {
        this._soundT = 0.5 + Math.random() * 0.4;
        this.audio?.sfx?.('fireLoop', { gain: 0.6 });
      }
    } else {
      this.light.intensity = 0;
    }

    // ---- visuals: puddles
    const wl = this._wetList;
    let pn = 0;
    for (let k = 0; k < wl.length && pn < MAX_PUDDLE; k++) {
      const i = wl[k];
      const w = this.wet[i];
      // draw only when this cell is a local high point, to avoid a wall of discs
      if (w < 0.5 && this.wet[i + 1] > w && this.wet[i + N] > w) continue;
      const [cx, cz] = this.cellCenter(i);
      const m = this.puddles[pn++];
      m.visible = true;
      m.position.set(cx, terrainHeight(cx, cz) + 0.05, cz);
      const s = CELL * (0.55 + 0.5 * Math.min(1, w / 1.4));
      m.scale.set(s, 1, s);
      // tilt the disc to follow the terrain slope so puddles sit in the ground
      const eS = 0.6;
      const slX = (terrainHeight(cx + eS, cz) - terrainHeight(cx - eS, cz)) / (2 * eS);
      const slZ = (terrainHeight(cx, cz + eS) - terrainHeight(cx, cz - eS)) / (2 * eS);
      m.rotation.set(-slZ, (i % 7) * 0.4, slX, 'YXZ');
    }
    for (let k = pn; k < MAX_PUDDLE; k++) if (this.puddles[k].visible) this.puddles[k].visible = false;
  }
}
