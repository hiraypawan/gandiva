// NatureFX: mesh-based, shader-driven elemental effects (not point sprites).
// Each element owns its own material language so no two astras read alike:
//   fire    : volumetric flame body + billboarded painted cards + smoke + meteors
//   water   : travelling wave surface (solid alpha body, foam crest) + crown + spray
//   air     : nested spinning cyclone shells with spiral bands + lifted debris vortex
//   storm   : cloud deck + rain veil + (lightning comes from fx.lightning)
//   plasma  : lightning-veined shock sphere (used sparingly, short flashes only)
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

// Generic shell vertex shader. `uTwist` here also warps the cross-section so a
// spinning shell is not a symmetry no-op (a circle rotated about its axis is
// identical), giving real visible swirl to air and water shells.
const VERT = /* glsl */`
  uniform float uTime, uTwist, uFunnel, uWarp;
  varying vec2 vUv; varying vec3 vN; varying vec3 vV; varying vec3 vPos;
  void main(){
    vUv = uv;
    vec3 p = position;
    float h = uv.y;
    float ang = atan(p.z, p.x);
    if (uTwist > 0.001) {
      float a = h * uTwist + uTime * 1.6;
      float c = cos(a), s = sin(a);
      p.xz = mat2(c, -s, s, c) * p.xz;
    }
    if (uWarp > 0.001) {
      // lobed cross-section (three arms) that turns with height and time
      float lobe = 1.0 + uWarp * sin(ang * 3.0 + h * 7.0 - uTime * 5.5);
      p.xz *= lobe;
    }
    if (uFunnel > 0.001) {
      float k = 1.0 - h * uFunnel;
      p.xz *= k;
    }
    p.x += sin(h * 11.0 - uTime * 8.0) * 0.05 * h;
    p.z += cos(h * 9.0 - uTime * 6.5) * 0.04 * h;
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
    vec3 q = vec3(cos(ang) * 1.8, sin(ang) * 1.8, h * 2.1 - uTime * 3.4);
    float n = fbm3(q) * 0.62 + fbm3(q * 2.3 + vec3(3.1, 1.7, -uTime * 1.5)) * 0.38;
    float ridge = 1.0 - abs(fbm3(q * 1.35 + vec3(0.0, -uTime * 2.8, 2.2)) * 2.0 - 1.0);
    float body = smoothstep(0.42, 0.76, n * 0.68 + ridge * 0.32 + (1.0 - h) * 0.26);
    float top = 1.0 - smoothstep(0.08, 0.70, h + n * 0.70);
    float base = smoothstep(0.0, 0.05, h);
    float fres = pow(clamp(1.0 - abs(dot(normalize(vN), normalize(vV))), 0.0, 1.0), 1.2);
    vec3 col = mix(uColorA, uColorB, clamp(body * (0.3 + h * 0.7), 0.0, 1.0));
    col = mix(col, uColorC, pow(clamp(body, 0.0, 1.0), 4.0) * (1.0 - h) * 0.95);
    col *= 1.16;
    float a = clamp(body * top * base * (0.55 + 0.45 * fres) * 1.2, 0.0, 1.0) * uAlpha;
    gl_FragColor = vec4(col, a);
  }
`;

// Solid-looking water: opaque-ish body, bright foam at the moving crest, dark depth.
const WAVE_FRAG = /* glsl */`
  uniform sampler2D uTex; uniform float uTime, uAlpha, uFront, uFoam; uniform vec3 uColorA, uColorB;
  varying vec2 vUv; varying vec3 vN; varying vec3 vV; varying float vCrest;
  ${NOISE}
  void main(){
    float ang = vUv.x * 6.2831853;
    float r = vUv.y;
    float crest = clamp(vCrest, 0.0, 1.0);
    // two scrolling samples of the painted churn texture give streaky foam
    float t1 = texture2D(uTex, vec2(vUv.x * 4.0, vUv.y * 3.0 - uTime * 0.35)).r;
    float t2 = texture2D(uTex, vec2(vUv.x * 7.0 + 0.31, vUv.y * 5.0 + uTime * 0.22)).r;
    float churn = clamp(t1 * 0.7 + t2 * 0.7, 0.0, 1.0);
    float bodyMask = smoothstep(0.05, 0.36, crest);
    // deep blue body: dark where the water is thick, lighter where foam streaks run
    vec3 deep = vec3(0.004, 0.028, 0.090);
    vec3 mid = vec3(0.014, 0.085, 0.220);
    vec3 col = mix(deep, mid, clamp(crest * 0.55 + churn * 0.5, 0.0, 1.0));
    // foam only where the crest is high AND the churn texture has foam
    float foam = smoothstep(0.52, 0.95, crest * 0.85 + churn * 0.45 + t2 * 0.25);
    col = mix(col, vec3(0.52, 0.70, 0.84), foam * 0.95);
    float a = clamp(bodyMask * (0.86 + 0.13 * foam), 0.0, 0.985) * uAlpha;
    gl_FragColor = vec4(col, a);
  }
`;

// A water column/crown: vertical body of water with foam cap.
const WATER_FRAG = /* glsl */`
  uniform sampler2D uTex; uniform float uTime, uAlpha; uniform vec3 uColorA, uColorB;
  varying vec2 vUv; varying vec3 vN; varying vec3 vV;
  ${NOISE}
  void main(){
    float ang = vUv.x * 6.2831853;
    float h = vUv.y;
    float t1 = texture2D(uTex, vec2(vUv.x * 5.0, vUv.y * 2.4 - uTime * 0.5)).r;
    float t2 = texture2D(uTex, vec2(vUv.x * 9.0 + 0.27, vUv.y * 3.6 + uTime * 0.3)).r;
    float churn = clamp(t1 * 0.75 + t2 * 0.65, 0.0, 1.0);
    float base = smoothstep(0.0, 0.06, h);
    float top = 1.0 - smoothstep(0.74, 1.0, h);
    float side = 0.45 + 0.55 * abs(dot(normalize(vN), normalize(vV)));
    vec3 col = mix(vec3(0.004, 0.030, 0.095), vec3(0.016, 0.090, 0.230), clamp(churn + h * 0.25, 0.0, 1.0));
    float foam = smoothstep(0.50, 0.95, churn * 0.8 + h * 0.45);
    col = mix(col, vec3(0.56, 0.72, 0.86), foam * 0.9);
    float a = (0.62 + 0.33 * foam) * base * top * side * uAlpha;
    gl_FragColor = vec4(col, clamp(a, 0.0, 0.96));
  }
`;

// Cyclone shell: non-symmetric spiral bands so the spin is clearly visible.
const CYCLONE_FRAG = /* glsl */`
  uniform float uTime, uAlpha, uBands, uSpin; uniform vec3 uColorA, uColorB;
  varying vec2 vUv; varying vec3 vN; varying vec3 vV;
  ${NOISE}
  void main(){
    float ang = vUv.x * 6.2831853;
    float h = vUv.y;
    // high-contrast spiral bands: the only way a spinning shell reads as a vortex
    float s1 = sin(ang * uBands + h * 7.5 - uTime * uSpin);
    float s2 = sin(ang * (uBands * 2.0) + h * 12.0 - uTime * uSpin * 1.63 + 1.1);
    float band1 = pow(clamp(0.5 + 0.5 * s1, 0.0, 1.0), 4.0);
    float band2 = pow(clamp(0.5 + 0.5 * s2, 0.0, 1.0), 7.0);
    float streak = band1 * 0.85 + band2 * 0.55;
    float n = fbm3(vec3(cos(ang) * 2.2, h * 3.6 - uTime * 2.0, sin(ang) * 2.2));
    float band = smoothstep(0.0, 0.07, h) * (1.0 - smoothstep(0.62, 1.0, h));
    float fres = pow(clamp(1.0 - abs(dot(normalize(vN), normalize(vV))), 0.0, 1.0), 1.5);
    vec3 col = mix(uColorA * 0.55, uColorB, clamp(streak * 0.95 + n * 0.25, 0.0, 1.0));
    float a = clamp(0.14 + streak * 0.92 + n * 0.18, 0.0, 1.0) * band * (0.55 + 0.55 * fres) * uAlpha;
    gl_FragColor = vec4(col, clamp(a, 0.0, 0.88));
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
    col += vec3(1.0) * veins * 0.9 + vec3(0.9, 0.95, 1.0) * pow(clamp(veins, 0.0, 1.0), 3.0) * 1.0;
    float a = (fres * 0.55 + body * 0.22 + veins * 0.6) * uAlpha;
    gl_FragColor = vec4(col * a * 1.15, clamp(a, 0.0, 1.0) * 0.9);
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
    float fres = pow(clamp(1.0 - abs(dot(normalize(vN), normalize(vV))), 0.0, 1.0), 1.1);
    vec3 col = mix(uColorA, uColorB, clamp(n, 0.0, 1.0));
    float a = body * base * (0.35 + 0.4 * fres) * uAlpha;
    gl_FragColor = vec4(col, clamp(a, 0.0, 0.85));
  }
`;

const SMOKE_FRAG = /* glsl */`
  uniform float uTime, uAlpha; uniform vec3 uColorA, uColorB;
  varying vec2 vUv; varying vec3 vN; varying vec3 vV;
  ${NOISE}
  void main(){
    float ang = vUv.x * 6.2831853;
    float h = vUv.y;
    vec3 q = vec3(cos(ang) * 1.9, sin(ang) * 1.9, h * 2.4 - uTime * 1.1);
    float n = fbm3(q) * 0.6 + fbm3(q * 2.2 + vec3(4.1, 0.7, -uTime * 0.8)) * 0.4;
    float body = smoothstep(0.34, 0.80, n + (1.0 - h) * 0.15);
    float base = smoothstep(0.0, 0.12, h) * (1.0 - smoothstep(0.55, 1.0, h));
    vec3 col = mix(uColorA, uColorB, clamp(h * 0.7 + n * 0.4, 0.0, 1.0));
    float a = body * base * uAlpha * 0.72;
    gl_FragColor = vec4(col, clamp(a, 0.0, 0.8));
  }
`;

// Helical dust wisp: a ribbon wound around the cyclone axis, so the spin reads.
const WISP_VERT = /* glsl */`
  varying vec2 vUv;
  void main(){
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const WISP_FRAG = /* glsl */`
  uniform float uTime, uAlpha; uniform vec3 uColorA, uColorB;
  varying vec2 vUv;
  void main(){
    float edge = smoothstep(0.0, 0.30, vUv.y) * (1.0 - smoothstep(0.70, 1.0, vUv.y));
    float flow = 0.45 + 0.55 * pow(clamp(0.5 + 0.5 * sin(vUv.x * 26.0 - uTime * 7.0), 0.0, 1.0), 1.6);
    float ends = smoothstep(0.0, 0.08, vUv.x) * (1.0 - smoothstep(0.86, 1.0, vUv.x));
    float a = edge * flow * ends * uAlpha * 0.8;
    vec3 col = mix(uColorA, uColorB, clamp(vUv.x * 0.55 + 0.25 + 0.25 * sin(vUv.x * 14.0), 0.0, 1.0));
    gl_FragColor = vec4(col, a);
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

// Soft round particle for the debris / rain / spray point clouds.
const POINTS_VERT = /* glsl */`
  attribute vec4 aSeed;
  uniform float uTime, uSize, uRadius, uHeight, uMode, uRise, uSpin;
  varying float vFade;
  void main(){
    float h = fract(aSeed.z + uTime * uRise * (0.55 + 0.9 * aSeed.w));
    float ang = aSeed.x + uTime * uSpin * (0.6 + aSeed.w) + h * 3.2;
    float rad = uRadius * (0.10 + 0.90 * h) * (0.55 + 0.45 * aSeed.y);
    vec3 p;
    if (uMode < 0.5) {
      // cyclone vortex: spiral lift
      p = vec3(cos(ang) * rad, h * uHeight, sin(ang) * rad);
    } else {
      // rain: fall straight down from the cloud deck, slight drift
      float rr = uRadius * (0.15 + 0.85 * aSeed.y);
      float ax = cos(aSeed.x) * rr, az = sin(aSeed.x) * rr;
      p = vec3(ax + sin(uTime * 1.5 + aSeed.x * 5.0) * 0.4, uHeight * (1.0 - h), az);
    }
    vFade = smoothstep(0.0, 0.12, h) * (1.0 - smoothstep(0.82, 1.0, h));
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_PointSize = uSize * (260.0 / max(1.0, -mv.z));
    gl_Position = projectionMatrix * mv;
  }
`;
const POINTS_FRAG = /* glsl */`
  uniform float uAlpha; uniform vec3 uColorA, uColorB;
  varying float vFade;
  void main(){
    vec2 d = gl_PointCoord - 0.5;
    float r = length(d);
    if (r > 0.5) discard;
    float a = smoothstep(0.5, 0.12, r) * uAlpha * vFade;
    vec3 col = mix(uColorA, uColorB, smoothstep(0.2, 0.5, r));
    gl_FragColor = vec4(col, a);
  }
`;

let _waterTex = null;
/** Painted churn/foam texture: bright foam streaks on a dark water base. */
function waterTexture() {
  if (_waterTex) return _waterTex;
  const W = 256;
  const c = document.createElement('canvas');
  c.width = c.height = W;
  const g = c.getContext('2d');
  g.fillStyle = '#0a2440';
  g.fillRect(0, 0, W, W);
  // layered foam streaks that tile horizontally
  for (let k = 0; k < 90; k++) {
    const x0 = Math.random() * W, y0 = Math.random() * W;
    const len = 18 + Math.random() * 70;
    const wid = 1 + Math.random() * 4;
    const a = 0.06 + Math.random() * 0.34;
    g.strokeStyle = `rgba(225,244,255,${a.toFixed(3)})`;
    g.lineWidth = wid;
    g.beginPath();
    for (let i = 0; i <= 10; i++) {
      const tt = i / 10;
      const x = x0 + Math.sin(tt * 6.0 + k) * 7 + (Math.random() - 0.5) * 2;
      const y = y0 + tt * len;
      if (i === 0) g.moveTo(x % W, y % W); else g.lineTo(x % W, y % W);
    }
    g.stroke();
  }
  // soft foam blobs
  for (let k = 0; k < 46; k++) {
    const x = Math.random() * W, y = Math.random() * W, r = 4 + Math.random() * 14;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, `rgba(240,250,255,${(0.12 + Math.random() * 0.3).toFixed(2)})`);
    gr.addColorStop(1, 'rgba(240,250,255,0)');
    g.fillStyle = gr;
    g.beginPath(); g.arc(x, y, r, 0, 6.283); g.fill();
  }
  _waterTex = new THREE.CanvasTexture(c);
  _waterTex.wrapS = _waterTex.wrapT = THREE.RepeatWrapping;
  return _waterTex;
}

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
  const outer = [[0, 'rgba(225,55,0,0.96)'], [0.45, 'rgba(255,95,8,0.9)'], [0.82, 'rgba(255,120,10,0.45)'], [1, 'rgba(255,90,0,0)']];
  tongue(W * 0.34, W * 0.19, H * 0.66, -0.28, outer);
  tongue(W * 0.68, W * 0.21, H * 0.74, 0.24, outer);
  tongue(W * 0.5, W * 0.30, H * 0.95, 0.02, outer);
  const mid = [[0, 'rgba(255,150,20,0.98)'], [0.5, 'rgba(255,180,40,0.85)'], [0.85, 'rgba(255,160,30,0.35)'], [1, 'rgba(255,140,0,0)']];
  tongue(W * 0.42, W * 0.15, H * 0.62, -0.16, mid);
  tongue(W * 0.6, W * 0.16, H * 0.68, 0.15, mid);
  tongue(W * 0.5, W * 0.21, H * 0.82, 0.0, mid);
  const core = [[0, 'rgba(255,248,200,1)'], [0.55, 'rgba(255,232,140,0.9)'], [0.88, 'rgba(255,210,90,0.3)'], [1, 'rgba(255,200,60,0)']];
  tongue(W * 0.5, W * 0.13, H * 0.55, 0.0, core);
  _flameTex = new THREE.CanvasTexture(c);
  return _flameTex;
}

const COLORS = {
  fire: [0xd82600, 0xff7e12, 0xffe27a],
  smoke: [0x1c1614, 0x4a403a],
  water: [0x0b3f7e, 0x9fdcff],
  dust: [0x8a775c, 0xc4b08c],
  wind: [0x9a8c78, 0xf0e6d4],
  plasma: [0x7a8cff, 0xffffff],
};

/** Polar water-wave surface: uv.y = radial 0..1 from the centre. */
function waveGeometry(rings = 42, segs = 96) {
  const pos = [], uv = [], idx = [];
  for (let j = 0; j <= rings; j++) {
    const r = j / rings;
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      pos.push(Math.cos(a) * r, 0, Math.sin(a) * r);
      uv.push(i / segs, r);
    }
  }
  for (let j = 0; j < rings; j++) {
    for (let i = 0; i < segs; i++) {
      const a = j * (segs + 1) + i, b = a + 1, c = a + segs + 1, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Helical ribbon: a dust wisp wound around the funnel axis (uv.x along, uv.y across). */
function helixGeometry(turns = 2.6, segs = 64, rBase = 1, rTop = 0.42, width = 0.42) {
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const ang = t * turns * Math.PI * 2;
    const r = rBase + (rTop - rBase) * t;
    const y = t;
    const cx = Math.cos(ang) * r, cz = Math.sin(ang) * r;
    // ribbon lies flat (radially wide) so it catches the eye from any angle
    const ox = Math.cos(ang) * width * (0.55 + 0.45 * (1 - t));
    const oz = Math.sin(ang) * width * (0.55 + 0.45 * (1 - t));
    pos.push(cx - ox, y, cz - oz, cx + ox, y, cz + oz);
    uv.push(t, 0, t, 1);
    if (i < segs) {
      const a = i * 2;
      idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

const WAVE_VERT = /* glsl */`
  uniform float uTime, uFront, uHeight, uLife; uniform sampler2D uTerr; uniform float uTerrOn, uTerrSize;
  varying vec2 vUv; varying vec3 vN; varying vec3 vV; varying float vCrest;
  ${NOISE}
  float crestAt(float r){
    float d = (r - uFront) / 0.17;
    float ad = abs(d);
    float c = exp(-ad * ad * 0.85);
    // broad trailing swell behind the crest, like water pushed up by the front
    float tail = smoothstep(uFront - 0.80, uFront - 0.08, r) * (1.0 - smoothstep(uFront - 0.06, uFront + 0.015, r));
    return c + tail * 0.42;
  }
  void main(){
    vUv = uv;
    vec3 p = position;
    float r = uv.y;
    float c = crestAt(r);
    vCrest = c;
    float wob = (fbm3(vec3(p.x * 3.2, p.z * 3.2, uTime * 1.6)) - 0.5) * 0.26 * (0.3 + c);
    float angVar = 0.80 + 0.20 * sin(atan(p.z, p.x) * 3.0 + uTime * 1.6);
    p.y = c * uHeight * angVar * (0.55 + 0.45 * c) + wob * uHeight * 0.22;
    // approximate normal from the crest slope
    float e = 0.02;
    float slope = (crestAt(r + e) - crestAt(r - e)) / (2.0 * e) * uHeight;
    vec3 rad = normalize(vec3(p.x, 0.0001, p.z));
    vN = normalize(normalMatrix * normalize(vec3(-rad.x * slope, 1.0, -rad.z * slope)));
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    vV = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`;

export class NatureFX {
  constructor(scene, { fx, camera } = {}) {
    this.scene = scene;
    this.fx = fx;
    this.camera = camera;
    this.items = [];
    this.time = 0;

    const col = new THREE.CylinderGeometry(0.82, 1.0, 1, 36, 14, true);
    col.translate(0, 0.5, 0);
    this.geoColumn = col;
    const crown = new THREE.CylinderGeometry(1.0, 0.34, 1, 40, 12, true);
    crown.translate(0, 0.5, 0);
    this.geoCrown = crown;
    const funnel = new THREE.CylinderGeometry(0.30, 1.0, 1, 40, 18, true);
    funnel.translate(0, 0.5, 0);
    this.geoFunnel = funnel;
    this.geoDome = new THREE.IcosahedronGeometry(1, 3);
    const card = new THREE.PlaneGeometry(1, 1, 6, 12);
    card.translate(0, 0.5, 0);
    this.geoCard = card;
    this.geoWave = waveGeometry();
    this.geoHelix = helixGeometry();
    // shallow cloud slab: a flattened sphere cap
    const cloud = new THREE.SphereGeometry(1, 28, 12, 0, Math.PI * 2, 0, Math.PI * 0.5);
    cloud.scale(1, 0.42, 1);
    this.geoCloud = cloud;

    // shared point-cloud seed buffer (reused by every vortex / rain veil)
    const N = 200;
    const seeds = new Float32Array(N * 4);
    for (let i = 0; i < N; i++) {
      seeds[i * 4] = Math.random() * Math.PI * 2;
      seeds[i * 4 + 1] = Math.random();
      seeds[i * 4 + 2] = Math.random();
      seeds[i * 4 + 3] = Math.random();
    }
    this.geoPoints = new THREE.BufferGeometry();
    this.geoPoints.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(N * 3), 3));
    this.geoPoints.setAttribute('aSeed', new THREE.Float32BufferAttribute(seeds, 4));
    this.geoPoints.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);

    // every material gets its OWN uniform objects — sharing them would make one
    // effect's spin/twist leak into every other effect at once
    const shell = (frag, colors, extra = {}) => new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 }, uAlpha: { value: 1 }, uTwist: { value: 0 }, uFunnel: { value: 0 }, uWarp: { value: 0 },
        uBands: { value: 3 }, uSpin: { value: 9 },
        uColorA: { value: new THREE.Color(colors[0]) }, uColorB: { value: new THREE.Color(colors[1]) },
        ...Object.fromEntries(Object.entries(extra).map(([k, v]) => [k, typeof v === 'object' && v !== null && 'value' in v ? { value: v.value } : v])),
      },
      vertexShader: VERT, fragmentShader: frag,
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
    });

    this._tmpl = {
      flame: new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 }, uAlpha: { value: 1 }, uAmp: { value: 0.16 }, uTex: { value: flameTexture() },
          uTint: { value: new THREE.Color(0xffffff) },
        },
        vertexShader: FLAME_CARD_VERT, fragmentShader: FLAME_CARD_FRAG,
        transparent: true, depthWrite: false, side: THREE.DoubleSide,
      }),
      flameBody: new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 }, uAlpha: { value: 1 }, uTwist: { value: 0 }, uFunnel: { value: 0.25 }, uWarp: { value: 0.12 },
          uBands: { value: 3 }, uSpin: { value: 9 },
          uColorA: { value: new THREE.Color(COLORS.fire[0]) }, uColorB: { value: new THREE.Color(COLORS.fire[1]) },
          uColorC: { value: new THREE.Color(COLORS.fire[2]) },
        },
        vertexShader: VERT, fragmentShader: FLAME_FRAG,
        transparent: true, depthWrite: false, side: THREE.DoubleSide,
      }),
      water: (() => { const m = shell(WATER_FRAG, COLORS.water, { uFunnel: { value: 0.1 } }); m.uniforms.uTex = { value: waterTexture() }; return m; })(),
      waterWave: new THREE.ShaderMaterial({
        uniforms: {
          uTex: { value: waterTexture() },
          uTime: { value: 0 }, uAlpha: { value: 1 }, uFront: { value: 0.1 }, uFoam: { value: 1 }, uHeight: { value: 2.6 }, uLife: { value: 1 },
          uColorA: { value: new THREE.Color(COLORS.water[0]) }, uColorB: { value: new THREE.Color(COLORS.water[1]) },
        },
        vertexShader: WAVE_VERT, fragmentShader: WAVE_FRAG,
        transparent: true, depthWrite: false, side: THREE.DoubleSide,
      }),
      wind: shell(CYCLONE_FRAG, COLORS.wind, { uBands: { value: 3 }, uSpin: { value: 9 }, uFunnel: { value: 0.55 }, uWarp: { value: 0.14 } }),
      dust: shell(DUST_FRAG, COLORS.dust, { uFunnel: { value: 0.1 } }),
      smoke: shell(SMOKE_FRAG, COLORS.smoke, { uFunnel: { value: 0.15 } }),
      plasma: shell(PLASMA_FRAG, COLORS.plasma, { uFunnel: { value: 0 } }),
      wisp: new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 }, uAlpha: { value: 1 },
          uColorA: { value: new THREE.Color(0x6b5c48) }, uColorB: { value: new THREE.Color(0xf0e4c8) },
        },
        vertexShader: WISP_VERT, fragmentShader: WISP_FRAG,
        transparent: true, depthWrite: false, side: THREE.DoubleSide,
      }),
      points: new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 }, uAlpha: { value: 1 }, uSize: { value: 7 }, uRadius: { value: 3 }, uHeight: { value: 9 },
          uMode: { value: 0 }, uRise: { value: 0.32 }, uSpin: { value: 2.4 },
          uColorA: { value: new THREE.Color(0x6b5a44) }, uColorB: { value: new THREE.Color(0xd9c9a8) },
        },
        vertexShader: POINTS_VERT, fragmentShader: POINTS_FRAG,
        transparent: true, depthWrite: false, blending: THREE.NormalBlending,
      }),
    };
    this._tmpl.plasma.blending = THREE.AdditiveBlending;
    this._tmpl.plasma.needsUpdate = true;
  }

  _push(it) {
    this.items.push(it);
    if (this.items.length > 46) {
      const old = this.items.shift();
      this._dispose(old);
    }
    return it;
  }

  _dispose(it) {
    this.scene.remove(it.mesh);
    if (it.mats) for (const m of it.mats) m.dispose();
    else if (it.mat) it.mat.dispose();
    if (it.geos) for (const g of it.geos) g.dispose();
  }

  _applyColors(mat, colors) {
    if (!colors) return;
    const u = mat.uniforms;
    if (colors[0] !== undefined && u.uColorA) u.uColorA.value.set(colors[0]);
    if (colors[1] !== undefined && u.uColorB) u.uColorB.value.set(colors[1]);
    if (colors[2] !== undefined && u.uColorC) u.uColorC.value.set(colors[2]);
  }

  _spawn(kind, geo, pos, { life = 1, scale = [1, 1, 1], colors = null, grow = 0.25, fadePow = 1.2, rotY = 0, renderOrder = 6, tilt = 0, uniforms = null } = {}) {
    const mat = this._tmpl[kind].clone();
    this._applyColors(mat, colors);
    if (uniforms) for (const k in uniforms) if (mat.uniforms[k]) mat.uniforms[k].value = uniforms[k];
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(pos);
    mesh.scale.set(scale[0], scale[1], scale[2]);
    mesh.rotation.y = rotY;
    mesh.rotation.z = tilt;
    mesh.renderOrder = renderOrder;
    mesh.frustumCulled = false;
    this.scene.add(mesh);
    return this._push({ mesh, mat, mats: [mat], t: 0, life, base: [scale[0], scale[1], scale[2]], grow, fadePow });
  }

  // ---------------------------------------------------------------- fire
  /** Volumetric flame column: a shader body + billboarded painted cards + smoke. */
  flameColumn(pos, { radius = 1.6, height = 6, life = 1.3, colors = null, rotY = Math.random() * 6.28, smoke = true } = {}) {
    const g = new THREE.Group();
    g.position.copy(pos);
    const mats = [];
    // inner shader body (gives the flame volume from every angle)
    const bodyMat = this._tmpl.flameBody.clone();
    if (colors && colors[0] !== undefined) bodyMat.uniforms.uColorC.value.set(colors[0]);
    const body = new THREE.Mesh(this.geoColumn, bodyMat);
    body.scale.set(radius * 0.72, height * 0.96, radius * 0.72);
    body.renderOrder = 6; body.frustumCulled = false;
    g.add(body); mats.push(bodyMat);
    // billboarded painted cards (oriented to camera in update)
    const cardMat = this._tmpl.flame.clone();
    if (colors && colors[0] !== undefined) cardMat.uniforms.uTint.value.set(colors[0]);
    mats.push(cardMat);
    const cards = [];
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(this.geoCard, cardMat);
      m.renderOrder = 7; m.frustumCulled = false;
      m.userData.off = (i - 1) * 0.85;
      g.add(m);
      cards.push(m);
    }
    const sx = radius * 2.0;
    this.scene.add(g);
    const it = this._push({
      mesh: g, mat: bodyMat, mats, t: 0, life, base: [1, 1, 1], grow: 0.1, fadePow: 1.1,
      billboard: true, cards, cardScale: [sx, height], body, bodyRadius: radius, bodyHeight: height,
    });
    if (smoke) {
      // smoke rises out of the flame body (starts low, billows wider and darker)
      this.smokeColumn(new THREE.Vector3(pos.x, pos.y + height * 0.16, pos.z), {
        radius: radius * 1.25, height: height * 1.7, life: life * 1.7, color: 0x3a3430,
      });
    }
    return it;
  }

  /** Multi-column fire bloom: what a fire astra should actually look like. */
  fireBloom(pos, { radius = 3, height = 7, life = 1.4, power = 1 } = {}) {
    const n = Math.min(7, 3 + Math.round(power * 2.2));
    const out = [];
    out.push(this.flameColumn(new THREE.Vector3(pos.x, pos.y, pos.z), {
      radius: radius * 0.30, height: height * (0.9 + 0.25 * power), life, smoke: true,
    }));
    for (let i = 1; i < n; i++) {
      const a = (i / (n - 1)) * Math.PI * 2 + Math.random() * 0.6;
      const r = radius * (0.32 + Math.random() * 0.34);
      out.push(this.flameColumn(new THREE.Vector3(pos.x + Math.cos(a) * r, pos.y, pos.z + Math.sin(a) * r), {
        radius: radius * (0.16 + Math.random() * 0.12),
        height: height * (0.42 + Math.random() * 0.32 + 0.14 * power),
        life: life * (0.72 + Math.random() * 0.4),
        smoke: i < 3,
      }));
    }
    return out;
  }

  /** Rising black smoke column above a fire. */
  smokeColumn(pos, { radius = 2, height = 8, life = 2.2, color = null } = {}) {
    const cols = color ? [0x0e0d0c, color] : [0x0e0d0c, 0x3a3632];
    const it = this._spawn('smoke', this.geoColumn, pos, {
      life, scale: [radius, height, radius], colors: cols, grow: 0.75, fadePow: 1.25, renderOrder: 4,
    });
    if (it) it.isSmoke = true;
    return it;
  }

  /** Falling fireball: flies from the sky to the target over `delay`, then fires onImpact. */
  meteorStrike(target, { delay = 0.9, radius = 3, height = 34, colors = [0xff6a1e, 0xffe27a], onImpact = null } = {}) {
    const g = new THREE.Group();
    const mats = [];
    const coreMat = new THREE.MeshBasicMaterial({ color: colors[1], transparent: true, opacity: 0.95 });
    const core = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), coreMat);
    core.scale.setScalar(radius * 0.42);
    g.add(core); mats.push(coreMat);
    const shellMat = this._tmpl.flameBody.clone();
    shellMat.uniforms.uColorA.value.set(colors[0]);
    shellMat.uniforms.uColorB.value.set(colors[1]);
    shellMat.uniforms.uColorC.value.set(0xfff2c0);
    shellMat.uniforms.uFunnel.value = -0.5; // widens upward into a comet tail
    const shell = new THREE.Mesh(this.geoColumn, shellMat);
    shell.scale.set(radius * 0.5, radius * 1.5, radius * 0.5);
    shell.position.y = radius * 0.2;
    shell.renderOrder = 8; shell.frustumCulled = false;
    g.add(shell); mats.push(shellMat);
    const start = new THREE.Vector3(target.x + 3.2, height, target.z - 2.4);
    g.position.copy(start);
    g.lookAt(new THREE.Vector3(target.x, target.y + 0.2, target.z));
    this.scene.add(g);
    return this._push({
      kind: 'meteor', mesh: g, mat: shellMat, mats, t: 0, life: delay, grow: 0,
      from: start, to: new THREE.Vector3(target.x, target.y + 0.3, target.z), onImpact, radius, colors,
    });
  }

  // ---------------------------------------------------------------- water
  /** Travelling water surge: a real crest wave that swells outward and collapses. */
  waterSurge(pos, { radius = 6, height = 2.6, life = 1.25, power = 1, colors = null } = {}) {
    const mat = this._tmpl.waterWave.clone();
    if (colors) this._applyColors(mat, colors);
    mat.uniforms.uHeight.value = height * (0.75 + 0.5 * power);
    mat.uniforms.uLife.value = life;
    const mesh = new THREE.Mesh(this.geoWave, mat);
    mesh.position.set(pos.x, pos.y + 0.08, pos.z);
    mesh.scale.set(radius, 1, radius);
    mesh.renderOrder = 6;
    mesh.frustumCulled = false;
    this.scene.add(mesh);
    return this._push({ kind: 'wave', mesh, mat, mats: [mat], t: 0, life, grow: 0, fadePow: 0.9 });
  }

  /** Foaming crown of water bursting up from the ground. */
  waterCrown(pos, { radius = 4, height = 3.2, life = 1.15, colors = null, rotY = Math.random() * 6.28 } = {}) {
    const m = this._spawn('water', this.geoCrown, pos, {
      life, scale: [radius * 0.62, height, radius * 0.62], colors, grow: 0.55, rotY, renderOrder: 5,
    });
    // foam collar at the base so the body sits on the ground
    this._spawn('water', this.geoCrown, pos, {
      life: life * 0.9, scale: [radius * 1.05, height * 0.28, radius * 1.05], colors: [0x9fdcff, 0xffffff], grow: 0.9, rotY: rotY + 1.1, renderOrder: 5,
    });
    return m;
  }

  /** White steam burst where water meets fire. */
  steamPuff(pos, { radius = 2, height = 5, life = 1.7, colors = null } = {}) {
    return this._spawn('smoke', this.geoColumn, pos, {
      life, scale: [radius, height, radius], colors: colors || [0xdfe8ee, 0xffffff], grow: 0.9, fadePow: 1.4, renderOrder: 5,
    });
  }

  // ---------------------------------------------------------------- air
  /** Full cyclone: nested spiral shells, ground dust skirt and a lifted debris vortex. */
  cyclone(pos, { radius = 4, height = 10, life = 1.5, power = 1, colors = null } = {}) {
    const g = new THREE.Group();
    g.position.copy(pos);
    const mats = [];
    const shells = [];
    const layers = [
      { r: 1.0, h: 1.0, bands: 3, spin: 9, warp: 0.18, funnel: 0.60, c: [0x6b5c48, 0xe6d8bc], a: 0.72 },
      { r: 0.68, h: 0.92, bands: 2, spin: 14, warp: 0.24, funnel: 0.62, c: [0x55483a, 0xd8c8a8], a: 0.55 },
      { r: 0.38, h: 0.84, bands: 4, spin: 20, warp: 0.30, funnel: 0.70, c: [0x3a3228, 0xb8a888], a: 0.4 },
    ];
    for (const L of layers) {
      const m = this._tmpl.wind.clone();
      m.uniforms.uBands.value = L.bands;
      m.uniforms.uSpin.value = L.spin;
      m.uniforms.uWarp.value = L.warp;
      m.uniforms.uFunnel.value = L.funnel;
      m.uniforms.uColorA.value.set(colors ? colors[0] : L.c[0]);
      m.uniforms.uColorB.value.set(colors ? colors[1] : L.c[1]);
      const mesh = new THREE.Mesh(this.geoFunnel, m);
      mesh.scale.set(radius * L.r, height * L.h, radius * L.r);
      mesh.renderOrder = 6;
      mesh.frustumCulled = false;
      mesh.userData.alpha = L.a;
      const baseScale = mesh.scale.clone();
      g.add(mesh); mats.push(m);
      shells.push({ mesh, mat: m, alpha: L.a, baseScale });
    }
    // visible helical wisps: these make the rotation unmistakable
    const wisps = [];
    for (let w = 0; w < 3; w++) {
      const wm = this._tmpl.wisp.clone();
      wm.uniforms.uColorA.value.set(w === 1 ? 0x8a7a60 : 0x6b5c48);
      wm.uniforms.uColorB.value.set(0xf2e6cc);
      const wmesh = new THREE.Mesh(this.geoHelix, wm);
      const sc = radius * (1.02 - w * 0.22);
      wmesh.scale.set(sc, height * (0.95 - w * 0.08), sc);
      wmesh.rotation.y = (w / 3) * Math.PI * 2;
      wmesh.renderOrder = 7;
      wmesh.frustumCulled = false;
      g.add(wmesh); mats.push(wm);
      wisps.push({ mesh: wmesh, mat: wm, spin: 3.4 + w * 1.7, baseY: height * (0.95 - w * 0.08) });
    }
    this.scene.add(g);
    const it = this._push({ kind: 'cyclone', mesh: g, mat: mats[0], mats, t: 0, life, grow: 0.12, fadePow: 1.1, shells, wisps, alphaScale: 1 });
    // ground dust skirt
    this._spawn('dust', this.geoColumn, new THREE.Vector3(pos.x, pos.y, pos.z), {
      life: life * 1.05, scale: [radius * 1.25, height * 0.28, radius * 1.25], colors: [0x8a7a62, 0xd8cbb0],
      grow: 0.85, fadePow: 1.3, renderOrder: 4,
    });
    // lifted debris / straw vortex (GPU points spiralling up)
    const pm = this._tmpl.points.clone();
    pm.uniforms.uRadius.value = radius * 1.15;
    pm.uniforms.uHeight.value = height * 0.95;
    pm.uniforms.uSize.value = 3.4;
    pm.uniforms.uSpin.value = 3.2 * (0.8 + power * 0.4);
    pm.uniforms.uRise.value = 0.36;
    pm.uniforms.uColorA.value.set(0x8a6f44);
    pm.uniforms.uColorB.value.set(0xf0e2c0);
    const pts = new THREE.Points(this.geoPoints, pm);
    pts.position.set(pos.x, pos.y + 0.15, pos.z);
    pts.frustumCulled = false;
    pts.renderOrder = 7;
    this.scene.add(pts);
    this._push({ kind: 'points', mesh: pts, mat: pm, mats: [pm], t: 0, life: life * 1.15, grow: 0.2, fadePow: 1.2, isVortex: true });
    // second, higher ring of lighter dust
    const pm2 = pm.clone();
    pm2.uniforms.uRadius.value = radius * 1.5;
    pm2.uniforms.uHeight.value = height * 1.15;
    pm2.uniforms.uSize.value = 5;
    pm2.uniforms.uAlpha.value = 0.5;
    pm2.uniforms.uColorA.value.set(0xa8926e);
    pm2.uniforms.uColorB.value.set(0xf6ecd8);
    const pts2 = new THREE.Points(this.geoPoints, pm2);
    pts2.position.copy(pts.position);
    pts2.frustumCulled = false; pts2.renderOrder = 6;
    this.scene.add(pts2);
    this._push({ kind: 'points', mesh: pts2, mat: pm2, mats: [pm2], t: 0, life: life * 1.1, grow: 0.25, fadePow: 1.2, isVortex: true });
    return it;
  }

  /** Twisting visible wind funnel (kept as the single-shell entry point). */
  windFunnel(pos, { radius = 3, height = 9, life = 1.35, colors = null, twist = 2.6, funnel = 0.45 } = {}) {
    return this.cyclone(pos, { radius, height, life, power: 1, colors });
  }

  // ---------------------------------------------------------------- storm
  /** Dark cloud deck that hangs over an area. */
  cloudDeck(pos, { radius = 18, y = 26, life = 3, color = 0x2a3142 } = {}) {
    return this._spawn('smoke', this.geoCloud, new THREE.Vector3(pos.x, y, pos.z), {
      life, scale: [radius, radius * 0.55, radius], colors: [color, 0x59617a], grow: 0.25, fadePow: 0.8, renderOrder: 3,
    });
  }

  /** Rain veil under a storm cloud. */
  rainVeil(pos, { radius = 10, height = 26, life = 2, count = 1 } = {}) {
    const pm = this._tmpl.points.clone();
    pm.uniforms.uMode.value = 1;
    pm.uniforms.uRadius.value = radius;
    pm.uniforms.uHeight.value = height;
    pm.uniforms.uSize.value = 5;
    pm.uniforms.uRise.value = 1.1;
    pm.uniforms.uSpin.value = 0.3;
    pm.uniforms.uColorA.value.set(0x9fb4d8);
    pm.uniforms.uColorB.value.set(0xe8f1ff);
    const pts = new THREE.Points(this.geoPoints, pm);
    pts.position.set(pos.x, pos.y, pos.z);
    pts.frustumCulled = false;
    pts.renderOrder = 5;
    this.scene.add(pts);
    return this._push({ kind: 'points', mesh: pts, mat: pm, mats: [pm], t: 0, life, grow: 0.05, fadePow: 0.7, isRain: true });
  }

  /** Low rolling wall of dust pushed out ahead of a ground shockwave. */
  dustWave(pos, { radius = 5, height = 2.2, life = 1.45, colors = null } = {}) {
    return this._spawn('dust', this.geoColumn, pos, {
      life, scale: [radius, height, radius], colors, grow: 0.5, fadePow: 1.3, renderOrder: 4,
    });
  }

  /** Lightning-veined shock sphere (short, low-alpha flash only). */
  shockDome(pos, { radius = 5, life = 0.6, colors = null } = {}) {
    return this._spawn('plasma', this.geoDome, pos, {
      life, scale: [radius, radius, radius], colors, grow: 1.35, fadePow: 2.2, renderOrder: 7,
    });
  }

  /** Rising vajra sigil: a glowing diamond + ring that marks a thunder strike. */
  vajraMark(pos, { size = 3, color = 0xcfdfff, life = 0.6 } = {}) {
    const g = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const octa = new THREE.Mesh(new THREE.OctahedronGeometry(0.5, 0), mat);
    octa.scale.set(size * 0.34, size * 0.9, size * 0.34);
    g.add(octa);
    const ringMat = mat.clone();
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.8, 28), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.scale.setScalar(size);
    g.add(ring);
    g.position.copy(pos);
    g.position.y += 0.3;
    this.scene.add(g);
    return this._push({ kind: 'glyph', mesh: g, mat, mats: [mat, ringMat], geos: [octa.geometry, ring.geometry], t: 0, life, grow: 0.25, fadePow: 1.2, spin: 2.4, rise: size * 0.5 });
  }

  /** Trident sigil for the Pashupatastra cut ends: three ash-blue prongs on a ring. */
  tridentMark(pos, { size = 3, color = 0xcfe0ff, life = 0.8 } = {}) {
    const g = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const mats = [mat];
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, size * 1.1, 6), mat);
    shaft.position.y = size * 0.55;
    g.add(shaft);
    for (const x of [-0.34, 0, 0.34]) {
      const prong = new THREE.Mesh(new THREE.ConeGeometry(0.075, x === 0 ? size * 0.8 : size * 0.55, 6), mat);
      prong.position.set(x * size * 0.5 * 2, size * (x === 0 ? 1.25 : 0.95), 0);
      g.add(prong);
    }
    const ringMat = mat.clone();
    mats.push(ringMat);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.6, 0.72, 26), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.scale.setScalar(size * 0.8);
    g.add(ring);
    g.position.copy(pos);
    g.position.y += 0.15;
    this.scene.add(g);
    return this._push({ kind: 'glyph', mesh: g, mat, mats, geos: [shaft.geometry, ...g.children.filter((c) => c.geometry && c !== shaft).map((c) => c.geometry)], t: 0, life, grow: 0.15, fadePow: 1.1, spin: 0.9, rise: size * 0.55 });
  }

  /** Blow smoke columns away (a gale clears the smoke of a fire). */
  clearSmoke(pos, radius = 8) {
    let n = 0;
    for (const it of this.items) {
      if (!it.isSmoke) continue;
      if (it.mesh.position.distanceTo(pos) < radius) { it.t = Math.max(it.t, it.life * 0.82); n++; }
    }
    return n;
  }

  update(dt, time) {
    this.time = time;
    const cam = this.camera;
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.t += dt;
      const k = Math.min(1, it.t / it.life);
      const mats = it.mats || [it.mat];

      if (it.kind === 'meteor') {
        const p = it.mesh.position;
        p.lerpVectors(it.from, it.to, k * k * 0.6 + k * 0.4);
        for (const m of mats) { if (m.uniforms && m.uniforms.uTime) m.uniforms.uTime.value = time; }
        if (Math.random() < dt * 40 && this.fx) {
          this.fx.sparkBurst({ x: p.x, y: p.y, z: p.z }, { count: 2, color: it.colors[1], speed: 2, size: 1.3, life: 0.5, gravity: -4, up: 0.2, spread: 0.5 });
        }
        if (k >= 1) {
          this._dispose(it);
          this.items.splice(i, 1);
          it.onImpact?.();
        }
        continue;
      }

      if (it.kind === 'wave') {
        const u = it.mat.uniforms;
        u.uTime.value = time;
        // front expands from 0.08 to 1.08 while the body thins out
        u.uFront.value = 0.06 + k * 1.02;
        // stay solid while the wave is physical, then thin out at the end
        const kk = Math.min(1, Math.max(0, (k - 0.55) / 0.45));
        u.uAlpha.value = Math.min(1, it.t / 0.05) * (1 - kk * kk * (3 - 2 * kk));
        u.uFoam.value = 1;
        if (k >= 1) { this._dispose(it); this.items.splice(i, 1); }
        continue;
      }

      if (it.kind === 'cyclone') {
        const env = Math.min(1, it.t / 0.10 + 0.2) * Math.pow(Math.max(0, 1 - k), it.fadePow);
        const grew = 1 + k * it.grow;
        for (const s of it.shells) {
          s.mat.uniforms.uTime.value = time;
          s.mat.uniforms.uAlpha.value = env * s.alpha;
          s.mesh.scale.set(s.baseScale.x * grew, s.baseScale.y * (0.7 + 0.3 * (1 - Math.pow(1 - k, 2))), s.baseScale.z * grew);
          s.mesh.rotation.y -= dt * (2.0 + s.mat.uniforms.uBands.value);
        }
        for (const wp of it.wisps) {
          wp.mat.uniforms.uTime.value = time;
          wp.mat.uniforms.uAlpha.value = env;
          wp.mesh.rotation.y += dt * wp.spin;
          wp.mesh.scale.y = wp.baseY * (0.75 + 0.25 * (1 - Math.pow(1 - k, 2)));
        }
        if (k >= 1) { this._dispose(it); this.items.splice(i, 1); }
        continue;
      }

      if (it.kind === 'points') {
        const env = Math.min(1, it.t / 0.12 + 0.15) * Math.pow(Math.max(0, 1 - k), it.fadePow);
        for (const m of mats) { if (!m.uniforms) continue; m.uniforms.uTime.value = time; m.uniforms.uAlpha.value = env; }
        if (k >= 1) { this._dispose(it); this.items.splice(i, 1); }
        continue;
      }

      if (it.kind === 'glyph') {
        const k = Math.min(1, it.t / it.life);
        const rise = 1 - Math.pow(1 - k, 2);
        it.mesh.position.y += dt * it.rise * (1 - k * 0.6);
        it.mesh.rotation.y += dt * it.spin;
        const sc = 0.6 + 0.5 * rise;
        it.mesh.scale.setScalar(sc);
        for (const m of mats) m.opacity = (1 - k) * 0.9;
        if (k >= 1) { this._dispose(it); this.items.splice(i, 1); }
        continue;
      }

      // ---- mesh / group items
      const env = Math.pow(Math.max(0, 1 - k), it.fadePow) * Math.min(1, it.t / 0.07 + 0.25);
      const g = 1 + k * it.grow;
      if (it.billboard && cam) {
        const camYaw = Math.atan2(cam.position.x - it.mesh.position.x, cam.position.z - it.mesh.position.z);
        for (let c = 0; c < it.cards.length; c++) {
          const card = it.cards[c];
          card.rotation.y = camYaw - it.mesh.rotation.y + card.userData.off;
          const h = it.cardScale[1] * (0.55 + 0.6 * (1 - Math.pow(1 - k, 2)));
          card.scale.set(it.cardScale[0] * g, h, 1);
        }
        const bodyK = 0.9 + 0.25 * (1 - Math.pow(1 - k, 2));
        if (it.body) it.body.scale.set(it.bodyRadius * 0.72 * (1 + k * 0.5), it.bodyHeight * 0.96 * bodyK * (1 + k * 0.12), it.bodyRadius * 0.72 * (1 + k * 0.5));
      } else {
        it.mesh.scale.set(
          it.base[0] * g,
          it.base[1] * (0.55 + 0.6 * (1 - Math.pow(1 - k, 2))),
          it.base[2] * g,
        );
      }
      for (const m of mats) {
        if (!m.uniforms) continue;
        m.uniforms.uTime.value = time;
        if (m.uniforms.uAlpha) m.uniforms.uAlpha.value = env;
      }
      if (k >= 1) { this._dispose(it); this.items.splice(i, 1); }
    }
  }

  clear() {
    for (const it of this.items) this._dispose(it);
    this.items.length = 0;
  }
}
