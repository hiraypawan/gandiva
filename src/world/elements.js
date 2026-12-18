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
  constructor(scene, { env, fx, audio, destruction, onBurn, nature } = {}) {
    this.scene = scene;
    this.env = env;
    this.fx = fx;
    this.audio = audio;
    this.destruction = destruction;
    this.onBurn = onBurn || null;
    this.nature = nature || null;
    this._wetDirty = true;
    this._flameAmbT = 0;
    this._waterAmbT = 0;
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

    // ---- water sheet: ONE terrain-following mesh driven by the wetness grid.
    // (Previously 20 stamped discs — capped, full of holes and looking like
    // bubble wrap. Now every wet cell shows, smooth and continuous.)
    this.wetData = new Uint8Array(N * N);
    this.wetTex = new THREE.DataTexture(this.wetData, N, N, THREE.RedFormat, THREE.UnsignedByteType);
    this.wetTex.minFilter = THREE.LinearFilter; this.wetTex.magFilter = THREE.LinearFilter;
    this.wetTex.wrapS = this.wetTex.wrapT = THREE.ClampToEdgeWrapping;
    this.wetTex.needsUpdate = true;
    const pGeo = new THREE.PlaneGeometry(N * CELL, N * CELL, N - 1, N - 1);
    pGeo.rotateX(-Math.PI / 2);
    {
      const pos = pGeo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), z = pos.getZ(i);
        pos.setY(i, terrainHeight(x, z) + 0.055);
      }
      pos.needsUpdate = true;
      pGeo.computeVertexNormals();
    }
    const mirror = env?.gfx?.mirror;
    const uTimeP = env?.uTime || { value: 0 };
    this.puddleMat = new THREE.ShaderMaterial({
      uniforms: {
        uWet: { value: this.wetTex },
        uMirrorMap: { value: mirror ? mirror.rt.texture : null },
        uMirrorMatrix: { value: mirror ? mirror.textureMatrix : new THREE.Matrix4() },
        uTime: uTimeP,
        uReflect: { value: mirror ? 1 : 0 },
      },
      vertexShader: /* glsl */`
        varying vec3 vWPosP; varying vec2 vUvW;
        void main(){
          vUvW = vec2(uv.x, 1.0 - uv.y); // plane uv.y runs opposite to world +z
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWPosP = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }`,
      fragmentShader: /* glsl */`
        uniform sampler2D uWet, uMirrorMap; uniform mat4 uMirrorMatrix; uniform float uTime, uReflect;
        varying vec3 vWPosP; varying vec2 vUvW;
        float pHash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        float pNoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(pHash(i), pHash(i + vec2(1.0, 0.0)), f.x), mix(pHash(i + vec2(0.0, 1.0)), pHash(i + vec2(1.0, 1.0)), f.x), f.y); }
        void main(){
          float w = texture2D(uWet, vUvW).r;
          float wl = texture2D(uWet, vUvW - vec2(0.02, 0.0)).r;
          float wr = texture2D(uWet, vUvW + vec2(0.02, 0.0)).r;
          float wd = texture2D(uWet, vUvW - vec2(0.0, 0.02)).r;
          float wu = texture2D(uWet, vUvW + vec2(0.0, 0.02)).r;
          float edge = clamp((abs(wr - wl) + abs(wu - wd)) * 6.0, 0.0, 1.0);
          float a = smoothstep(0.10, 0.62, w);
          if (a < 0.01) discard;
          float rip = pNoise(vWPosP.xz * 3.4 + vec2(uTime * 0.7, uTime * 0.35));
          float rip2 = pNoise(vWPosP.zx * 7.0 - vec2(uTime * 0.9, 0.0));
          float caust = pow(clamp(0.5 + 0.5 * sin(vWPosP.x * 2.3 + rip * 7.0 + uTime * 1.1) * sin(vWPosP.z * 2.1 - rip2 * 6.0 - uTime * 0.8), 0.0, 1.0), 3.0);
          vec3 deep = vec3(0.010, 0.055, 0.14);
          vec3 shallow = vec3(0.030, 0.15, 0.30);
          vec3 col = mix(deep, shallow, clamp(a * 0.55 + rip * 0.35, 0.0, 1.0));
          col += vec3(0.10, 0.26, 0.40) * caust * 0.6;
          col += vec3(0.14, 0.30, 0.44) * pow(rip2, 3.0) * 0.3;
          col = mix(col, vec3(0.34, 0.52, 0.66), edge * 0.7);
          if (uReflect > 0.5) {
            vec4 mc = uMirrorMatrix * vec4(vWPosP, 1.0);
            vec2 ruv = mc.xy / max(mc.w, 0.0001);
            ruv += (vec2(rip, rip2) - 0.5) * 0.016;
            vec3 mr = texture2D(uMirrorMap, clamp(ruv, 0.002, 0.998)).rgb;
            float fres = pow(1.0 - clamp(dot(normalize(cameraPosition - vWPosP), vec3(0.0, 1.0, 0.0)), 0.0, 1.0), 2.0);
            col = mix(col, mr * vec3(0.9, 0.96, 1.0), clamp(0.30 + 0.55 * fres, 0.0, 0.86) * a);
          }
          gl_FragColor = vec4(col, a * 0.90);
        }`,
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
    });
    this.puddleMat.customProgramCacheKey = () => 'puddle-sheet';
    this.puddle = new THREE.Mesh(pGeo, this.puddleMat);
    this.puddle.renderOrder = 2;
    this.puddle.frustumCulled = false;
    scene.add(this.puddle);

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

  cellX(i) { return ((i % N) + 0.5) * CELL - HALF; }
  cellZ(i) { return (((i / N) | 0) + 0.5) * CELL - HALF; }
  cellCenter(i) { return [this.cellX(i), this.cellZ(i)]; }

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
    if (lit && this.audio?.sfx) this.audio.sfx('ignite', { gain: 0.5 });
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
        if (this.wet[i] < 0.05) this.wet[i] = 0.05;
      }
    }
    this._wetDirty = true;
    this.env?.react?.(x, z, r, { wet: 0.9, scorch: 0, ember: 0 });
    // steam where water meets fire — the douse becomes a visible white cloud
    if (put > 0 && this.nature) {
      const puffs = Math.min(6, 1 + Math.floor(put / 4));
      for (let k = 0; k < puffs; k++) {
        const a = Math.random() * Math.PI * 2, rr = Math.random() * r * 0.6;
        const sx = x + Math.cos(a) * rr, sz = z + Math.sin(a) * rr;
        this.nature.steamPuff(new THREE.Vector3(sx, terrainHeight(sx, sz) + 0.2, sz), {
          radius: 1.4 + Math.random() * 1.6, height: 3.5 + Math.random() * 3, life: 1.5 + Math.random() * 0.8,
        });
      }
    }
    if (this.audio?.attack) this.audio.attack({ type: 'splash', astra: 'varuna', position: { x, y: terrainHeight(x, z) + 0.4, z }, power: Math.min(1.4, 0.5 + amount * 0.5) });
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
    this._wetDirty = true;
    for (const s of this.flameOuter.arr) s.visible = false;
    for (const s of this.flameInner.arr) s.visible = false;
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
              // grass fuel burns down (about 3.5 s of flame per cell)
              let nf = f - 0.28 * step;
              if (nf < 0.05) nf = 0;
              this.fire[i] = nf;
              // spread to dry neighbours only while the field is not already ablaze
              if (nf > 0.55 && this._list.length < 34 && Math.random() < spreadP * 0.22) {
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
            const nw = w - 0.22 * step;
            this.wet[i] = nw < 0.005 ? 0 : nw;
          }
        }
      }

      this._wetDirty = true;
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
      const cx = this.cellX(i), cz = this.cellZ(i);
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
        const cx = this.cellX(list[k]), cz = this.cellZ(list[k]);
        const d = (cx - cam.position.x) ** 2 + (cz - cam.position.z) ** 2;
        if (d < bd) { bd = d; bi = k; }
      }
      if (bi >= 0) {
        const cx = this.cellX(list[bi]), cz = this.cellZ(list[bi]);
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

    // ---- visuals: water sheet — upload the wetness grid only when it changed
    if (this._wetDirty) {
      this._wetDirty = false;
      for (let i = 0; i < N * N; i++) {
        this.wetData[i] = Math.min(255, Math.round(this.wet[i] * 170));
      }
      this.wetTex.needsUpdate = true;
    }
    this.puddle.visible = this._wetList.length > 0;

    // ---- ambience: fire roar while something burns, drying trickle while wet
    if (this.audio?.ambient) {
      this._flameAmbT -= dt;
      if (this._flameAmbT <= 0) {
        this._flameAmbT = 0.4;
        const near = this._list.length ? [this.cellX(this._list[0]), this.cellZ(this._list[0])] : null;
        const fireLv = this._list.length > 2 ? Math.min(1, this._list.length / 34) : 0;
        const waterLv = this._wetList.length > 10 ? Math.min(1, this._wetList.length / 70) : 0;
        this.audio.ambient('fire', fireLv, near ? { x: near[0], y: 1.2, z: near[1] } : null);
        this.audio.ambient('water', waterLv, null);
      }
    }
  }
}
