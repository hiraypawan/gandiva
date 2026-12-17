// NatureFX: mesh-based, shader-driven elemental effects (not point sprites).
//  - flameColumn : licking, noise-eroded pillar of fire
//  - waterCrown  : foaming water splash crown
//  - windFunnel  : twisting funnel of visible streak-lines
//  - shockDome   : lightning-veined plasma shock sphere
// Every effect uses a cached geometry + a cloned ShaderMaterial and frees itself.

import * as THREE from 'three';

const NOISE = /* glsl */`
  float h31(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float vn3(vec3 x){
    vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(h31(i), h31(i + vec3(1,0,0)), f.x), mix(h31(i + vec3(0,1,0)), h31(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(h31(i + vec3(0,0,1)), h31(i + vec3(1,0,1)), f.x), mix(h31(i + vec3(0,1,1)), h31(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
  float fbm3(vec3 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 3; i++){ s += a * vn3(p); p = p * 2.05 + 7.7; a *= 0.5; } return s; }
`;

const VERT = /* glsl */`
  uniform float uTime, uTwist, uFunnel;
  varying vec2 vUv; varying vec3 vN; varying vec3 vV; varying vec3 vPos;
  void main(){
    vUv = uv;
    vec3 p = position;
    float h = uv.y;
    if (uTwist > 0.001) {
      float a = h * uTwist + uTime * 1.6;
      float c = cos(a), s = sin(a);
      p.xz = mat2(c, -s, s, c) * p.xz;
    }
    if (uFunnel > 0.001) {
      float k = 1.0 - h * uFunnel;
      p.xz *= k;
    }
    p.x += sin(h * 11.0 - uTime * 8.0) * 0.06 * h;
    p.z += cos(h * 9.0 - uTime * 6.5) * 0.05 * h;
    vPos = p;
    vN = normalize(normalMatrix * normal);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    vV = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`;

const FLAME_FRAG = /* glsl */`
  uniform float uTime, uAlpha; uniform vec3 uColorA, uColorB, uColorC;
  varying vec2 vUv; varying vec3 vN; varying vec3 vV;
  ${NOISE}
  void main(){
    float ang = vUv.x * 6.2831853;
    float h = vUv.y;
    vec3 q = vec3(cos(ang) * 1.8, sin(ang) * 1.8, h * 2.1 - uTime * 3.2);
    float n = fbm3(q) * 0.62 + fbm3(q * 2.3 + vec3(3.1, 1.7, -uTime * 1.4)) * 0.38;
    float ridge = 1.0 - abs(fbm3(q * 1.35 + vec3(0.0, -uTime * 2.6, 2.2)) * 2.0 - 1.0);
    float body = smoothstep(0.46, 0.78, n * 0.68 + ridge * 0.32 + (1.0 - h) * 0.24);
    float top = 1.0 - smoothstep(0.10, 0.74, h + n * 0.62);
    float base = smoothstep(0.0, 0.05, h);
    float fres = pow(clamp(1.0 - abs(dot(vN, vV)), 0.0, 1.0), 1.2);
    vec3 col = mix(uColorA, uColorB, clamp(body * (0.3 + h * 0.7), 0.0, 1.0));
    col = mix(col, uColorC, pow(body, 5.0) * (1.0 - h) * 0.9);
    col *= 1.18;
    float a = clamp(body * top * base * (0.62 + 0.38 * fres) * 1.15, 0.0, 1.0) * uAlpha;
    gl_FragColor = vec4(col, a);
  }
`;

const WATER_FRAG = /* glsl */`
  uniform float uTime, uAlpha; uniform vec3 uColorA, uColorB;
  varying vec2 vUv; varying vec3 vN; varying vec3 vV;
  ${NOISE}
  void main(){
    float ang = vUv.x * 6.2831853;
    float h = vUv.y;
    vec3 q = vec3(cos(ang) * 2.0, sin(ang) * 2.0, h * 2.2 - uTime * 2.4);
    float n = fbm3(q) * 0.6 + fbm3(q * 2.4 + 4.0) * 0.4;
    float foam = smoothstep(0.54, 0.84, n + (1.0 - h) * 0.16);
    float streak = pow(clamp(0.5 + 0.5 * sin(ang * 9.0 + h * 5.0 - uTime * 5.0 + n * 4.0), 0.0, 1.0), 7.0);
    float base = smoothstep(0.0, 0.07, h);
    float top = 1.0 - smoothstep(0.70, 1.0, h);
    float side = 0.50 + 0.50 * abs(dot(normalize(vN), normalize(vV)));
    vec3 col = mix(uColorA, uColorB, clamp(foam * 0.85 + streak * 0.3, 0.0, 1.0));
    col += vec3(0.75, 0.90, 1.0) * streak * 0.22;
    float a = (0.20 + 0.52 * foam + streak * 0.22) * base * top * side * uAlpha;
    gl_FragColor = vec4(col, clamp(a, 0.0, 0.9));
  }
`;

const WIND_FRAG = /* glsl */`
  uniform float uTime, uAlpha; uniform vec3 uColorA, uColorB;
  varying vec2 vUv; varying vec3 vN; varying vec3 vV;
  ${NOISE}
  void main(){
    float ang = vUv.x * 6.2831853;
    float h = vUv.y;
    float s1 = sin(ang * 3.0 + h * 8.0 - uTime * 8.0);
    float s2 = sin(ang * 5.0 - h * 5.0 - uTime * 11.0 + 1.7);
    float s3 = sin(ang * 2.0 + h * 3.0 - uTime * 5.0 + 0.6);
    float streaks = pow(0.5 + 0.5 * s1, 7.0) + 0.6 * pow(0.5 + 0.5 * s2, 9.0) + 0.35 * pow(0.5 + 0.5 * s3, 4.0);
    float n = vn3(vec3(cos(ang) * 2.0 + uTime * 0.6, h * 4.0 - uTime * 2.0, sin(ang) * 2.0));
    float band = smoothstep(0.0, 0.1, h) * (1.0 - smoothstep(0.62, 1.0, h));
    float fres = pow(clamp(1.0 - abs(dot(vN, vV)), 0.0, 1.0), 1.4);
    vec3 col = mix(uColorA, uColorB, clamp(streaks, 0.0, 1.0));
    float a = clamp(streaks * (0.5 + 0.5 * n), 0.0, 1.4) * band * (0.35 + 0.75 * fres) * uAlpha;
    gl_FragColor = vec4(col * a * 1.5, a);
  }
`;

const PLASMA_FRAG = /* glsl */`
  uniform float uTime, uAlpha; uniform vec3 uColorA, uColorB;
  varying vec2 vUv; varying vec3 vN; varying vec3 vV; varying vec3 vPos;
  ${NOISE}
  void main(){
    float fres = pow(clamp(1.0 - abs(dot(vN, vV)), 0.0, 1.0), 2.1);
    vec3 q = vPos * 4.2;
    float n1 = fbm3(q + vec3(uTime * 3.0, uTime * 2.2, -uTime * 2.6));
    float n2 = fbm3(q * 1.9 + vec3(-uTime * 4.0, 1.3, uTime * 3.1));
    float veins = pow(clamp(1.0 - abs(n1 * 2.0 - 1.0), 0.0, 1.0), 9.0) + 0.6 * pow(clamp(1.0 - abs(n2 * 2.0 - 1.0), 0.0, 1.0), 11.0);
    float body = smoothstep(0.35, 0.8, n1 + fres * 0.4);
    vec3 col = mix(uColorA, uColorB, clamp(fres * 0.7 + veins, 0.0, 1.0));
    col += vec3(1.0) * veins * 1.3 + vec3(0.9, 0.95, 1.0) * pow(veins, 3.0) * 1.4;
    float a = (fres * 0.75 + body * 0.32 + veins * 0.8) * uAlpha;
    gl_FragColor = vec4(col * a * 1.35, clamp(a, 0.0, 1.0) * 1.2);
  }
`;

const DUST_FRAG = /* glsl */`
  uniform float uTime, uAlpha; uniform vec3 uColorA, uColorB;
  varying vec2 vUv; varying vec3 vN; varying vec3 vV;
  ${NOISE}
  void main(){
    float ang = vUv.x * 6.2831853;
    float h = vUv.y;
    vec3 q = vec3(cos(ang) * 2.2, sin(ang) * 2.2, h * 1.8 - uTime * 1.2);
    float n = fbm3(q) * 0.65 + fbm3(q * 2.4 + 2.0) * 0.35;
    float body = smoothstep(0.30, 0.74, n + h * 0.12);
    float base = smoothstep(0.0, 0.10, h) * (1.0 - smoothstep(0.45, 1.0, h));
    float fres = pow(clamp(1.0 - abs(dot(vN, vV)), 0.0, 1.0), 1.1);
    vec3 col = mix(uColorA, uColorB, clamp(n, 0.0, 1.0));
    float a = body * base * (0.35 + 0.4 * fres) * uAlpha;
    gl_FragColor = vec4(col, clamp(a, 0.0, 0.85));
  }
`;

const FLAME_CARD_VERT = /* glsl */`
  uniform float uTime, uAmp;
  varying vec2 vUv;
  void main(){
    vUv = uv;
    vec3 p = position;
    float y = uv.y;
    p.x += (sin(y * 6.0 - uTime * 6.0) * 0.14 + sin(y * 11.0 - uTime * 9.5) * 0.06) * uAmp * y * y;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;
const FLAME_CARD_FRAG = /* glsl */`
  uniform sampler2D uTex; uniform float uTime, uAlpha; uniform vec3 uTint;
  varying vec2 vUv;
  void main(){
    vec2 uv = vUv;
    uv.x += sin(uv.y * 5.0 - uTime * 5.5) * 0.05 * uv.y;
    uv.y = clamp(uv.y + sin(uTime * 8.0 + uv.x * 9.0) * 0.012, 0.0, 1.0);
    vec4 c = texture2D(uTex, uv);
    float flick = 0.80 + 0.20 * sin(uTime * 13.0 + uv.y * 6.0 + uv.x * 3.0);
    gl_FragColor = vec4(c.rgb * uTint * 1.2, c.a * uAlpha * flick);
  }
`;

let _flameTex = null;
/** Painted flame tongue texture: layered teardrops (deep orange -> yellow -> white core). */
function flameTexture() {
  if (_flameTex) return _flameTex;
  const W = 128, H = 256;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  const tongue = (cx, w, h, tilt, stops) => {
    g.save();
    g.translate(cx, H);
    g.rotate(tilt);
    const gr = g.createLinearGradient(0, 0, 0, -h);
    for (const [p, col] of stops) gr.addColorStop(p, col);
    g.fillStyle = gr;
    g.beginPath();
    g.moveTo(0, 0);
    g.bezierCurveTo(-w * 1.05, -h * 0.12, -w * 0.85, -h * 0.55, 0, -h);
    g.bezierCurveTo(w * 0.85, -h * 0.55, w * 1.05, -h * 0.12, 0, 0);
    g.fill();
    g.restore();
  };
  // outer red-orange body
  const outer = [[0, 'rgba(225,55,0,0.96)'], [0.45, 'rgba(255,95,8,0.9)'], [0.82, 'rgba(255,120,10,0.45)'], [1, 'rgba(255,90,0,0)']];
  tongue(W * 0.34, W * 0.19, H * 0.66, -0.28, outer);
  tongue(W * 0.68, W * 0.21, H * 0.74, 0.24, outer);
  tongue(W * 0.5, W * 0.30, H * 0.95, 0.02, outer);
  // mid orange-gold
  const mid = [[0, 'rgba(255,150,20,0.98)'], [0.5, 'rgba(255,180,40,0.85)'], [0.85, 'rgba(255,160,30,0.35)'], [1, 'rgba(255,140,0,0)']];
  tongue(W * 0.42, W * 0.15, H * 0.62, -0.16, mid);
  tongue(W * 0.6, W * 0.16, H * 0.68, 0.15, mid);
  tongue(W * 0.5, W * 0.21, H * 0.82, 0.0, mid);
  // hot pale core
  const core = [[0, 'rgba(255,248,200,1)'], [0.55, 'rgba(255,232,140,0.9)'], [0.88, 'rgba(255,210,90,0.3)'], [1, 'rgba(255,200,60,0)']];
  tongue(W * 0.5, W * 0.13, H * 0.55, 0.0, core);
  _flameTex = new THREE.CanvasTexture(c);
  return _flameTex;
}

const COLORS = {
  fire: [0xd82600, 0xff7e12, 0xffe27a],
  water: [0x0f4f96, 0x8fd4ff],
  dust: [0x8a775c, 0xc4b08c],
  wind: [0x9fc9b6, 0xf4fff8],
  plasma: [0x7a8cff, 0xffffff],
};

export class NatureFX {
  constructor(scene, { fx, camera } = {}) {
    this.scene = scene;
    this.fx = fx;
    this.camera = camera;
    this.items = [];

    const col = new THREE.CylinderGeometry(0.82, 1.0, 1, 36, 14, true);
    col.translate(0, 0.5, 0);
    this.geoColumn = col;
    const crown = new THREE.CylinderGeometry(1.0, 0.32, 1, 40, 10, true);
    crown.translate(0, 0.5, 0);
    this.geoCrown = crown;
    const funnel = new THREE.CylinderGeometry(0.28, 1.0, 1, 40, 16, true);
    funnel.translate(0, 0.5, 0);
    this.geoFunnel = funnel;
    this.geoDome = new THREE.IcosahedronGeometry(1, 3);
    const card = new THREE.PlaneGeometry(1, 1, 6, 12);
    card.translate(0, 0.5, 0);
    this.geoCard = card;

    this._tmpl = {
      flame: new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 }, uAlpha: { value: 1 }, uAmp: { value: 0.16 }, uTex: { value: flameTexture() },
          uTint: { value: new THREE.Color(0xffffff) },
        },
        vertexShader: FLAME_CARD_VERT, fragmentShader: FLAME_CARD_FRAG,
        transparent: true, depthWrite: false, side: THREE.DoubleSide,
      }),
      water: new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 }, uAlpha: { value: 1 }, uTwist: { value: 0 }, uFunnel: { value: 0 },
          uColorA: { value: new THREE.Color(COLORS.water[0]) }, uColorB: { value: new THREE.Color(COLORS.water[1]) },
        },
        vertexShader: VERT, fragmentShader: WATER_FRAG,
        transparent: true, depthWrite: false, side: THREE.DoubleSide,
      }),
      wind: new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 }, uAlpha: { value: 1 }, uTwist: { value: 2.4 }, uFunnel: { value: 0.45 },
          uColorA: { value: new THREE.Color(COLORS.wind[0]) }, uColorB: { value: new THREE.Color(COLORS.wind[1]) },
        },
        vertexShader: VERT, fragmentShader: WIND_FRAG,
        transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
      }),
      dust: new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 }, uAlpha: { value: 1 }, uTwist: { value: 0 }, uFunnel: { value: 0.1 },
          uColorA: { value: new THREE.Color(COLORS.dust[0]) }, uColorB: { value: new THREE.Color(COLORS.dust[1]) },
        },
        vertexShader: VERT, fragmentShader: DUST_FRAG,
        transparent: true, depthWrite: false, side: THREE.DoubleSide,
      }),
      plasma: new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 }, uAlpha: { value: 1 }, uTwist: { value: 0 }, uFunnel: { value: 0 },
          uColorA: { value: new THREE.Color(COLORS.plasma[0]) }, uColorB: { value: new THREE.Color(COLORS.plasma[1]) },
        },
        vertexShader: VERT, fragmentShader: PLASMA_FRAG,
        transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
      }),
    };
  }

  _spawn(kind, geo, pos, { life = 1, scale = [1, 1, 1], colors = null, grow = 0.25, fadePow = 1.2, rotY = 0, renderOrder = 6, tilt = 0 } = {}) {
    if (this.items.length > 40) return null;
    const mat = this._tmpl[kind].clone();
    if (colors) {
      if (colors[0] !== undefined && mat.uniforms.uColorA) mat.uniforms.uColorA.value.set(colors[0]);
      if (colors[1] !== undefined && mat.uniforms.uColorB) mat.uniforms.uColorB.value.set(colors[1]);
      if (colors[2] !== undefined && mat.uniforms.uColorC) mat.uniforms.uColorC.value.set(colors[2]);
    }
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(pos);
    mesh.scale.set(scale[0], scale[1], scale[2]);
    mesh.rotation.y = rotY;
    mesh.rotation.z = tilt;
    mesh.renderOrder = renderOrder;
    mesh.frustumCulled = false;
    this.scene.add(mesh);
    const it = { mesh, mat, t: 0, life, base: [scale[0], scale[1], scale[2]], grow, fadePow };
    this.items.push(it);
    return it;
  }

  /** Real pillar of fire: three crossed painted flame cards that sway and flicker. */
  flameColumn(pos, { radius = 1.6, height = 6, life = 1.3, colors = null, rotY = Math.random() * 6.28 } = {}) {
    if (this.items.length > 40) return null;
    const mat = this._tmpl.flame.clone();
    if (colors && colors[0] !== undefined) mat.uniforms.uTint.value.set(colors[0]);
    const g = new THREE.Group();
    g.position.copy(pos);
    g.rotation.y = rotY;
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(this.geoCard, mat);
      m.rotation.y = (i * Math.PI) / 3;
      m.renderOrder = 6;
      m.frustumCulled = false;
      g.add(m);
    }
    const sx = radius * 2.1, sy = height;
    g.scale.set(sx, sy, sx);
    this.scene.add(g);
    const it = { mesh: g, mat, t: 0, life, base: [sx, sy, sx], grow: 0.14, fadePow: 1.15 };
    this.items.push(it);
    return it;
  }

  /** Foaming crown of water bursting up from the ground. */
  waterCrown(pos, { radius = 4, height = 3.2, life = 1.15, colors = null, rotY = Math.random() * 6.28 } = {}) {
    return this._spawn('water', this.geoCrown, pos, {
      life, scale: [radius * 0.62, height, radius * 0.62], colors, grow: 0.55, rotY, renderOrder: 5,
    });
  }

  /** Twisting visible wind funnel. */
  windFunnel(pos, { radius = 3, height = 9, life = 1.35, colors = null, twist = 2.6, funnel = 0.45 } = {}) {
    const it = this._spawn('wind', this.geoFunnel, pos, {
      life, scale: [radius, height, radius], colors, grow: 0.22, rotY: Math.random() * 6.28,
    });
    if (it) {
      it.mat.uniforms.uTwist.value = twist;
      it.mat.uniforms.uFunnel.value = funnel;
    }
    return it;
  }

  /** Low rolling wall of dust pushed out ahead of a ground shockwave. */
  dustWave(pos, { radius = 5, height = 2.2, life = 1.45 } = {}) {
    return this._spawn('dust', this.geoColumn, pos, {
      life, scale: [radius, height, radius], grow: 0.5, fadePow: 1.3, renderOrder: 4,
    });
  }

  /** Lightning-veined plasma shock sphere. */
  shockDome(pos, { radius = 5, life = 0.75, colors = null } = {}) {
    return this._spawn('plasma', this.geoDome, pos, {
      life, scale: [radius, radius, radius], colors, grow: 1.5, fadePow: 1.6, renderOrder: 7,
    });
  }

  update(dt, time) {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.t += dt;
      const k = Math.min(1, it.t / it.life);
      const u = it.mat.uniforms;
      u.uTime.value = time;
      // fast rise, then fade
      u.uAlpha.value = Math.pow(Math.max(0, 1 - k), it.fadePow) * Math.min(1, it.t / 0.07 + 0.25);
      const g = 1 + k * it.grow;
      it.mesh.scale.set(it.base[0] * g, it.base[1] * (0.55 + 0.6 * (1 - Math.pow(1 - k, 2))), it.base[2] * g);
      if (k >= 1) {
        this.scene.remove(it.mesh);
        it.mat.dispose();
        this.items.splice(i, 1);
      }
    }
  }

  clear() {
    for (const it of this.items) { this.scene.remove(it.mesh); it.mat.dispose(); }
    this.items.length = 0;
  }
}
