// Kurukshetra at golden hour — high-fidelity procedural environment.
// Sky dome + PMREM IBL, shadowed sun rig, sculpted terrain, GPU grass & wild
// flowers, high-poly trees, hazy mountain rings, distant palace skyline,
// waving clan banners, ruined shrine with living flame, two distant armies,
// golden dust motes, ground mist and circling kites.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32, rand } from '../core/math.js';

/** Compatibility alias used by army/bird placement. */
export const groundHeight = terrainHeight;

/** Kept for callers that used the old module-level updater. */
export function updateEnvironment() { /* environment is a class now; use env.update() */ }

export const ARENA_RADIUS = 46;
/** Late-afternoon sun: warm key light from the left/behind the player's start. */
export const SUN_DIR = new THREE.Vector3(-0.62, 0.40, 0.34).normalize();

const rng = mulberry32(20261216);
const R = (a = 0, b = 1) => rand(rng, a, b);
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

function hash2(x, y) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi), c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, y, oct = 4) {
  let s = 0, amp = 0.5, f = 1, n = 0;
  for (let i = 0; i < oct; i++) { s += amp * vnoise(x * f, y * f); n += amp; amp *= 0.5; f *= 2.03; }
  return s / n;
}

/** Analytic terrain height — perfectly flat arena, rolling meadows, outer hills. */
export function terrainHeight(x, z) {
  const r = Math.hypot(x, z);
  const m = smooth(47, 140, r);
  let h = 0;
  if (m > 0) {
    const n1 = fbm(x * 0.007 + 11.3, z * 0.007 + 7.7, 4) - 0.44;
    const n2 = fbm(x * 0.022 + 3.1, z * 0.022 + 9.4, 3) - 0.5;
    // mostly rising meadow swells so the horizon stays green, never a void
    h += m * (3.6 + n1 * 30 + n2 * 5);
    if (h < 0) h *= 0.12;
  }
  const far = smooth(190, 500, r);
  if (far > 0) h += far * (fbm(x * 0.0026 + 1.7, z * 0.0026 + 5.2, 4) - 0.24) * 105;
  return h;
}

/** Centre line of the worn earth path crossing the duelling ground. */
export function pathCenterX(z) { return Math.sin((z - 3) * 0.17) * 1.6 + 0.4; }

/** 0..1 mask of the packed-earth path. */
export function pathMask(x, z) {
  if (z < -9 || z > 36) return 0;
  const w = smooth(3.1, 1.15, Math.abs(x - pathCenterX(z)));
  return w * smooth(-9, -5, z) * smooth(36, 25, z);
}

// ---------------------------------------------------------------- textures
function canvasTex(w, h, draw, { srgb = true, repeat = null } = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  return t;
}

function makeDetailTexture() {
  return canvasTex(256, 256, (g, w, h) => {
    const img = g.createImageData(w, h);
    const r = mulberry32(77);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const n = 0.72 + 0.28 * fbm(x * 0.045, y * 0.045, 4) + (r() - 0.5) * 0.14;
      const v = Math.max(0, Math.min(255, n * 255));
      const i = (y * w + x) * 4;
      img.data[i] = v; img.data[i + 1] = v * 0.98; img.data[i + 2] = v * 0.92; img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
  }, { repeat: [90, 90] });
}

function makeClothTexture(base, trim, emblem) {
  return canvasTex(256, 512, (g, w, h) => {
    const grad = g.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, base); grad.addColorStop(1, '#00000033');
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    g.fillStyle = grad; g.fillRect(0, 0, w, h);
    // weave
    g.globalAlpha = 0.07; g.fillStyle = '#000';
    for (let y = 0; y < h; y += 4) g.fillRect(0, y, w, 1.5);
    g.globalAlpha = 1;
    // gold border
    g.strokeStyle = trim; g.lineWidth = 10; g.strokeRect(9, 9, w - 18, h - 18);
    g.strokeStyle = trim; g.lineWidth = 2; g.strokeRect(22, 22, w - 44, h - 44);
    // emblem
    g.save(); g.translate(w / 2, h * 0.4);
    g.strokeStyle = trim; g.fillStyle = trim; g.lineWidth = 5;
    if (emblem === 'sun') {
      g.beginPath(); g.arc(0, 0, 38, 0, Math.PI * 2); g.stroke();
      g.beginPath(); g.arc(0, 0, 22, 0, Math.PI * 2); g.fill();
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        g.beginPath(); g.moveTo(Math.cos(a) * 48, Math.sin(a) * 48);
        g.lineTo(Math.cos(a) * (i % 2 ? 68 : 80), Math.sin(a) * (i % 2 ? 68 : 80)); g.stroke();
      }
    } else if (emblem === 'bow') {
      g.beginPath(); g.arc(0, 0, 64, -Math.PI * 0.62, Math.PI * 0.62); g.lineWidth = 8; g.stroke();
      g.beginPath(); g.moveTo(Math.cos(-Math.PI * 0.62) * 64, Math.sin(-Math.PI * 0.62) * 64);
      g.lineTo(Math.cos(Math.PI * 0.62) * 64, Math.sin(Math.PI * 0.62) * 64); g.lineWidth = 3; g.stroke();
      g.beginPath(); g.moveTo(-52, 0); g.lineTo(58, 0); g.lineWidth = 5; g.stroke();
      g.beginPath(); g.moveTo(58, 0); g.lineTo(40, -11); g.lineTo(40, 11); g.closePath(); g.fill();
    } else {
      g.beginPath(); g.arc(0, 0, 44, 0, Math.PI * 2); g.lineWidth = 8; g.stroke();
      g.beginPath(); g.arc(0, 0, 18, 0, Math.PI * 2); g.fill();
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        g.beginPath(); g.arc(Math.cos(a) * 58, Math.sin(a) * 58, 6, 0, Math.PI * 2); g.fill();
      }
    }
    g.restore();
    // hanging tassels
    g.fillStyle = trim;
    for (let i = 0; i < 9; i++) g.fillRect(18 + i * 27, h - 44, 8, 26);
  });
}

function makeSoftTexture() {
  return canvasTex(128, 128, (g) => {
    const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(0.35, 'rgba(255,255,255,0.55)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  });
}

// ---------------------------------------------------------------- sky shader
const SKY_VERT = /* glsl */`
  varying vec3 vDir;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vDir = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;
const SKY_FRAG = /* glsl */`
  uniform vec3 uSunDir;
  uniform float uTime;
  uniform float uStorm;
  uniform vec3 uTint;
  uniform float uTintAmt;
  varying vec3 vDir;

  float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
  }
  float fbm(vec2 p) {
    float s = 0.0, a = 0.5;
    mat2 R = mat2(0.8, -0.6, 0.6, 0.8);
    for (int i = 0; i < 5; i++) { s += a * noise(p); p = R * p * 2.02 + vec2(17.3, 9.1); a *= 0.5; }
    return s;
  }
  float cloudDens(vec2 p) {
    float warp = fbm(p * 0.55 + 2.7) - 0.5;
    vec2 pw = p + vec2(warp, -warp) * 0.6;
    float base = fbm(pw * 0.82 + vec2(5.2, 1.3));
    float detail = fbm(pw * 2.5 + vec2(1.7, 8.4));
    return base * 0.76 + detail * 0.24;
  }

  void main() {
    vec3 d = normalize(vDir);
    float h = d.y;
    float sd = max(dot(d, uSunDir), 0.0);

    // clear summer sky: pale warm horizon -> azure -> deeper zenith
    vec3 zenith = vec3(0.075, 0.26, 0.66);
    vec3 mid = vec3(0.21, 0.47, 0.86);
    vec3 horizon = vec3(0.64, 0.80, 0.94);
    vec3 col = mix(horizon, mid, smoothstep(0.0, 0.20, h));
    col = mix(col, zenith, smoothstep(0.18, 0.88, h));

    // gentle solar warmth (kept low so bloom stays subtle)
    col += vec3(1.0, 0.60, 0.28) * pow(sd, 6.0) * 0.13;
    col += vec3(1.0, 0.78, 0.50) * pow(sd, 56.0) * 0.34;

    if (h > -0.02) {
      float hh = max(h, 0.0);
      vec2 p = d.xz / (hh + 0.30) * 2.45 + vec2(uTime * 0.006, 0.0);
      float dens = cloudDens(p);
      float thr = 0.505;
      float mask = smoothstep(thr, thr + 0.095, dens);

      // self-shadowing: density sampled toward the sun
      vec2 sunUv = normalize(uSunDir.xz + vec2(1e-4, 0.0)) * 0.075;
      float densS = cloudDens(p + sunUv);
      float lit = clamp(0.50 + (dens - densS) * 8.0 + (dens - 0.58) * 1.6 + pow(sd, 2.0) * 0.20, 0.0, 1.0);

      vec3 cShade = vec3(0.50, 0.61, 0.84);
      vec3 cMidC = vec3(0.80, 0.85, 0.95);
      vec3 cLit = vec3(1.06, 1.03, 0.99);
      vec3 cCol = mix(cShade, cMidC, smoothstep(0.05, 0.52, lit));
      cCol = mix(cCol, cLit, smoothstep(0.46, 0.92, lit));
      // warm silver lining near the sun
      float rim = mask * (1.0 - smoothstep(thr + 0.015, thr + 0.15, dens));
      cCol += vec3(1.0, 0.78, 0.52) * rim * (0.08 + 0.38 * pow(sd, 3.0));

      // haze out cloud bases toward the horizon
      float hz = 1.0 - smoothstep(0.008, 0.17, h);
      cCol = mix(cCol, horizon * 1.02, hz * 0.5);
      float fade = smoothstep(0.004, 0.06, h);
      col = mix(col, cCol, mask * fade * 0.97);

      // thin high cirrus wisps
      vec2 q = d.xz / (hh + 0.38);
      float cir = fbm(vec2(q.x * 2.6, q.y * 9.0) + vec2(3.1, 1.4) + vec2(uTime * 0.004, 0.0));
      float cirM = smoothstep(0.56, 0.80, cir) * smoothstep(0.14, 0.42, h) * 0.18;
      col = mix(col, vec3(0.92, 0.95, 1.0), cirM);
    }

    // HDR sun disc — low enough to glow without whiting out the sky
    float disc = smoothstep(0.99945, 0.99980, dot(d, uSunDir));
    col += vec3(4.6, 3.7, 2.4) * disc * (1.0 - uStorm * 0.8);

    if (h < 0.0) col = mix(col, vec3(0.40, 0.33, 0.26), clamp(-h * 12.0, 0.0, 1.0));
    // element-driven atmosphere: overcast storm dimming + coloured divine tint
    col = mix(col, vec3(0.075, 0.08, 0.115) + col * 0.30, uStorm * 0.82);
    col = mix(col, col * uTint + uTint * 0.22, clamp(uTintAmt, 0.0, 1.0));
    gl_FragColor = vec4(col, 1.0);
  }
`;

// ---------------------------------------------------------------- grass shader
const GRASS_VERT = /* glsl */`
  uniform float uTime;
  uniform float uWind;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uAmbient;
  uniform vec3 uCamPos;
  uniform float uFogDensity;
  uniform sampler2D uMask;
  uniform vec4 uMaskRect;
  uniform vec4 uShock[4];
  varying vec3 vColor;
  varying float vFog;
  varying float vTrans;
  varying vec4 vMask;
  varying vec3 vViewDir;
  varying vec3 vWPos;

  void main() {
    vec3 root = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
    float t = clamp(uv.y, 0.0, 1.0);
    vec3 p = position;

    // world reactivity mask: R scorch, G wetness, B flattened, A embers
    vec2 muv = (root.xz - uMaskRect.xy) * uMaskRect.zw + 0.5;
    vec4 mask = vec4(0.0);
    if (muv.x > 0.001 && muv.x < 0.999 && muv.y > 0.001 && muv.y < 0.999) {
      mask = texture2D(uMask, muv);
    }
    vMask = mask;

    float ph = root.x * 0.26 + root.z * 0.19;
    // travelling wind gusts across the meadow
    float gust = 0.5 + 0.5 * sin(uTime * 0.55 - root.x * 0.09 - root.z * 0.07);
    float w1 = sin(uTime * 2.1 + ph) * 0.5 + 0.5;
    float w2 = sin(uTime * 3.4 + ph * 1.7 + 1.3);
    float lean = (0.08 + gust * gust * 0.34 + w1 * 0.13 + w2 * 0.045) * uWind;
    float bend = lean * t * t;
    p.x += bend * 0.62;
    p.z += bend * 0.30;
    p.y -= bend * bend * 0.42;
    // twist the blade slightly about its own axis
    p.x += position.z * t * 0.8;

    // battle shockwaves: radial flattening blast front rolling through the meadow
    vec2 shockOff = vec2(0.0);
    float shockAmt = 0.0;
    for (int i = 0; i < 4; i++) {
      vec4 s = uShock[i];
      if (s.w > 0.001) {
        vec2 dv = root.xz - s.xy;
        float dist = length(dv) + 1e-4;
        float band = exp(-pow((dist - s.z) / (2.2 + s.z * 0.16), 2.0)) * s.w;
        shockAmt += band;
        shockOff += (dv / dist) * band;
      }
    }
    shockAmt = clamp(shockAmt, 0.0, 1.8);
    p.xz += shockOff * t * t * 1.9;
    p.y *= 1.0 - min(0.82, shockAmt * 0.62) * smoothstep(0.0, 0.45, t);

    // burnt / flattened grass collapses; wet grass stays low and lush
    float crush = clamp(mask.b * 0.9 + mask.r * 0.95, 0.0, 1.0);
    p.y *= 1.0 - crush * 0.74 * smoothstep(0.0, 0.55, t);
    p.xz += vec2(p.x, p.z) * crush * 0.35 * t;

    vec4 wp = instanceMatrix * vec4(p, 1.0);
    vec3 base = instanceColor;
    // deep shaded roots -> sunlit tips
    vColor = base * mix(0.30, 1.22, smoothstep(0.0, 1.0, t));

    vec3 toCam = uCamPos - wp.xyz;
    float dist = length(toCam);
    vec3 viewDir = toCam / max(dist, 0.001);
    float back = pow(max(dot(-viewDir, uSunDir), 0.0), 2.4);
    vTrans = back * t * t;
    vViewDir = viewDir;
    vWPos = wp.xyz;

    float ndl = 0.60 + 0.40 * max(uSunDir.y + 0.2, 0.0) + 0.10 * t;
    vColor *= (uAmbient + uSunColor * ndl);

    vFog = 1.0 - exp(-pow(dist * uFogDensity, 2.0));
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;
const GRASS_FRAG = /* glsl */`
  uniform vec3 uFogColor;
  uniform vec3 uSunDir;
  uniform float uTime;
  varying vec3 vColor;
  varying float vFog;
  varying float vTrans;
  varying vec4 vMask;
  varying vec3 vViewDir;
  varying vec3 vWPos;
  void main() {
    vec3 col = vColor;
    // wet grass: deeper, glossy and slightly translucent
    col = mix(col, col * vec3(0.55, 0.68, 0.52) + vec3(0.015, 0.03, 0.02), vMask.g * 0.6);
    // flash-dried flattened blades
    col = mix(col, col * vec3(0.78, 0.72, 0.56), vMask.b * 0.35);
    // scorched grass: charred stems with smouldering ember cores
    col = mix(col, vec3(0.045, 0.036, 0.030) + vec3(0.08, 0.032, 0.012) * vMask.a, vMask.r * 0.94);
    col += vec3(1.0, 0.42, 0.10) * vMask.a * 0.75 * (0.55 + 0.45 * sin(uTime * 5.0 + vWPos.x * 1.7 + vWPos.z * 1.3));
    col += vec3(0.90, 0.72, 0.30) * vTrans * 0.42;
    // wet sheen
    vec3 hDir = normalize(uSunDir + vViewDir);
    float spec = pow(max(hDir.y, 0.0), 26.0) * vMask.g;
    col += vec3(0.85, 0.92, 1.0) * spec * 0.85;
    col = mix(col, uFogColor, clamp(vFog, 0.0, 1.0));
    gl_FragColor = vec4(col, 1.0);
  }
`;

// ---------------------------------------------------------------- cloth shader
// Wind-animated banners: all 12 cloths are merged into one draw call.
// Per-vertex attributes: aPhase (per banner), aTile (0..2 atlas tile).
const CLOTH_VERT = /* glsl */`
  uniform float uTime;
  attribute float aPhase;
  attribute float aTile;
  varying vec2 vUv;
  varying float vTile;
  varying float vWave;
  varying float vFogDepth;
  void main() {
    vUv = uv;
    vTile = aTile;
    vec3 p = position;
    float hang = 1.0 - uv.y; // 0 at the hanging bar, 1 at the free edge
    float t = uTime;
    float w = sin(t * 2.1 + aPhase + hang * 4.6) * 0.34
            + sin(t * 3.7 + aPhase * 1.7 + hang * 8.0 + uv.x * 2.4) * 0.13;
    // cloth streams sideways (world +x along the bar) and ripples in z
    p.x += w * hang * (0.35 + uv.x * 0.55);
    p.z += (w * 0.9 + sin(t * 1.35 + aPhase + hang * 3.0 + uv.x * 3.2) * 0.16) * hang;
    p.y += sin(t * 1.6 + aPhase + uv.x * 5.0) * 0.10 * hang * uv.x;
    vWave = 0.55 + 0.45 * cos(t * 2.1 + aPhase + hang * 4.6 - 0.4);
    vec4 mv = viewMatrix * modelMatrix * vec4(p, 1.0);
    vFogDepth = -mv.z;
    gl_Position = projectionMatrix * mv;
  }
`;
const CLOTH_FRAG = /* glsl */`
  uniform sampler2D map;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  varying vec2 vUv;
  varying float vTile;
  varying float vWave;
  varying float vFogDepth;
  void main() {
    vec3 tex = texture2D(map, vec2((vUv.x + vTile) / 3.0, vUv.y)).rgb;
    // backlit silk: warm translucency in the folds + cool sky fill
    vec3 col = tex * (vec3(0.30, 0.31, 0.40) + uSunColor * (0.42 + vWave * 0.50));
    col += tex * vec3(1.0, 0.45, 0.18) * pow(vWave, 3.0) * 0.35;
    float fog = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
    col = mix(col, uFogColor, clamp(fog, 0.0, 1.0));
    gl_FragColor = vec4(col, 1.0);
  }
`;

// =================================================================== Environment
export class Environment {
  constructor(scene, options = {}) {
    this.scene = scene;
    this.renderer = options.renderer || null;
    this.gfx = options.gfx || null;
    this.quality = options.quality || 'high';
    this.aoExclude = [];
    this.heightAt = terrainHeight;
    this.uTime = { value: 0 };
    // world reaction mask (scorch / wet / flatten / ember) shared by grass & terrain
    this.maskUniforms = {
      uMask: { value: null },
      uMaskRect: { value: new THREE.Vector4(0, 0, 1 / 144, 1 / 144) },
    };
    this.shockArr = [0, 1, 2, 3].map(() => new THREE.Vector4(0, 0, 0, 0));
    this.windUniform = { value: 1 };
    {
      const blank = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1);
      blank.needsUpdate = true;
      this.maskUniforms.uMask.value = blank;
    }
    this.shrinePos = new THREE.Vector3(0, 0, -41);
    this.sunDir = SUN_DIR.clone();
    this._tmp = new THREE.Vector3();

    scene.fog = new THREE.FogExp2(0xbfd6ee, 0.00085);
    this.fogColor = new THREE.Color(0xbfd6ee);
    this.fogDensity = 0.00085;

    this._initSky();
    this._initLights();
    this._initTerrain();
    this._initGrass();
    this._initFlowers();
    this._initTrees();
    this._initMountains();
    this._initSkyline();
    this._initShrine();
    this._initBanners();
    this._initArmies();
    this._initMotes();
    this._initMist();
    this._initBirds();

    // starting camera position for shaders
    this._camPos = { value: new THREE.Vector3(0, 2, 20) };
    if (this.grassMat) this.grassMat.uniforms.uCamPos = this._camPos;
  }

  // ---------------------------------------------------------------- helpers
  _mirror(obj) {
    if (this.gfx) this.gfx.markMirror(obj);
    return obj;
  }

  // ---------------------------------------------------------------- sky + IBL
  _initSky() {
    const skyMat = new THREE.ShaderMaterial({
      uniforms: {
        uSunDir: { value: SUN_DIR.clone() }, uTime: this.uTime,
        uStorm: { value: 0 }, uTint: { value: new THREE.Color(1, 1, 1) }, uTintAmt: { value: 0 },
      },
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: false,
      fog: false,
    });
    this.skyMat = skyMat;
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(1000, 48, 24), skyMat);
    this.sky.renderOrder = -100;
    this.sky.frustumCulled = false;
    this.scene.add(this.sky);
    this._mirror(this.sky);

    if (this.renderer) {
      const envScene = new THREE.Scene();
      const envSky = new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), skyMat);
      envScene.add(envSky);
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      this.envRT = pmrem.fromScene(envScene, 0.04, 0.1, 400);
      this.scene.environment = this.envRT.texture;
      this.scene.environmentIntensity = 0.78;
      pmrem.dispose();
    }
  }

  _initLights() {
    this.sun = new THREE.DirectionalLight(0xfff0d2, 3.25);
    this.sun.position.copy(SUN_DIR).multiplyScalar(95);
    this.sun.target.position.set(0, 0, 0);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.layers.enableAll();
    sc.left = -52; sc.right = 52; sc.top = 52; sc.bottom = -52; sc.near = 20; sc.far = 220;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.06;
    this.scene.add(this.sun, this.sun.target);

    this.hemi = new THREE.HemisphereLight(0xa8c8ff, 0x66763f, 1.12);
    this.scene.add(this.hemi);

    this.fill = new THREE.DirectionalLight(0x9cc0ff, 0.36);
    this.fill.position.set(50, 28, 60);
    this.scene.add(this.fill);
  }

  // ---------------------------------------------------------------- terrain
  _initTerrain() {
    const size = 1220, seg = 220;
    const geo = new THREE.PlaneGeometry(size, size, seg, seg);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const cLush = new THREE.Color(0x4a8a2e), cMead = new THREE.Color(0x6aa63c), cDry = new THREE.Color(0x92a04a);
    const cRock = new THREE.Color(0x8d8068), cEarth = new THREE.Color(0xb08a58), cPath = new THREE.Color(0xdcaa6e);
    const tmp = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      const y = terrainHeight(x, z);
      pos.setY(i, y);
      const r = Math.hypot(x, z);
      const n = fbm(x * 0.028 + 5, z * 0.028 + 2, 3);
      const n2 = fbm(x * 0.007 + 9, z * 0.007 + 4, 3);
      tmp.copy(cLush).lerp(cMead, smooth(0.35, 0.72, n));
      tmp.lerp(cDry, smooth(0.58, 0.82, n2) * 0.4);
      tmp.lerp(cRock, smooth(40, 90, y) * 0.5);
      // duelling ground: sun-warmed turf with only a faint dusty heart
      const arena = smooth(30, 10, r);
      tmp.lerp(cEarth, arena * 0.22);
      // worn earth path
      const pm = pathMask(x, z);
      if (pm > 0) tmp.lerp(cPath, pm * 0.95);
      colors[i * 3] = tmp.r * 1.06; colors[i * 3 + 1] = tmp.g * 1.06; colors[i * 3 + 2] = tmp.b * 1.06;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    const detail = makeDetailTexture();
    detail.repeat.set(70, 70);
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: detail,
      roughness: 0.96,
      metalness: 0.0,
      envMapIntensity: 0.28,
    });
    // --- world reactivity + planar mirror puddles -------------------------
    // Reuses the renderer's planar mirror RT (scene rendered from the mirrored
    // camera): wet/scorched ground reacts to every astra and puddles reflect
    // the sky, trees, banner and fighters for real.
    const maskU = this.maskUniforms;
    const mirror = this.gfx && this.gfx.mirror;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uMask = maskU.uMask;
      shader.uniforms.uMaskRect = maskU.uMaskRect;
      shader.uniforms.uTime = this.uTime;
      shader.uniforms.uMirrorMap = { value: mirror ? mirror.rt.texture : null };
      shader.uniforms.uMirrorMatrix = { value: mirror ? mirror.textureMatrix : new THREE.Matrix4() };
      shader.vertexShader = 'varying vec3 vWPos;\n' + shader.vertexShader.replace(
        '#include <worldpos_vertex>',
        '#include <worldpos_vertex>\n  vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;'
      );
      let fs = shader.fragmentShader;
      fs = `varying vec3 vWPos;
        uniform sampler2D uMask;
        uniform vec4 uMaskRect;
        uniform sampler2D uMirrorMap;
        uniform mat4 uMirrorMatrix;
        uniform float uTime;
        float tHash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        float tNoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(tHash(i), tHash(i + vec2(1.0, 0.0)), f.x), mix(tHash(i + vec2(0.0, 1.0)), tHash(i + vec2(1.0, 1.0)), f.x), f.y); }
      ` + fs;
      fs = fs.replace('#include <color_fragment>', /* glsl */`
        #include <color_fragment>
        vec2 gMuv = (vWPos.xz - uMaskRect.xy) * uMaskRect.zw + 0.5;
        vec4 gMask = vec4(0.0);
        if (gMuv.x > 0.0 && gMuv.x < 1.0 && gMuv.y > 0.0 && gMuv.y < 1.0) gMask = texture2D(uMask, gMuv);
        float tPuddleN = tNoise(vWPos.xz * 0.16) * 0.68 + tNoise(vWPos.xz * 0.55 + 11.0) * 0.32;
        float tPuddle = smoothstep(0.50, 0.74, tPuddleN + gMask.g * 0.65 - 0.10) * smoothstep(0.04, 0.3, gMask.g + 0.3 * smoothstep(0.60, 0.78, tPuddleN));
        float terrainWet = clamp(gMask.g * 0.55 + tPuddle, 0.0, 1.0);
        // wet earth: darker & slightly cooler
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.46, 0.52, 0.58), gMask.g * 0.62);
        // scorched earth: charcoal with glowing ember flecks
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.026, 0.021, 0.017) + diffuseColor.rgb * 0.09, gMask.r * 0.94);
        diffuseColor.rgb += vec3(0.85, 0.26, 0.05) * gMask.a * (0.6 + 0.4 * tNoise(vWPos.xz * 2.3 + uTime * 0.4));
        // flash-dried flattened earth
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.82, 0.76, 0.62), gMask.b * 0.28);
      `);
      fs = fs.replace('#include <roughnessmap_fragment>', /* glsl */`
        #include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.13, clamp(terrainWet, 0.0, 1.0) * 0.93);
        roughnessFactor = mix(roughnessFactor, 0.97, gMask.r * 0.85);
      `);
      fs = fs.replace('#include <opaque_fragment>', /* glsl */`
        if (terrainWet > 0.01) {
          vec4 mc = uMirrorMatrix * vec4(vWPos + vec3(0.0, 0.02, 0.0), 1.0);
          vec2 ruv = mc.xy / max(mc.w, 0.0001);
          vec2 wob = vec2(tNoise(vWPos.xz * 3.4 + vec2(uTime * 0.55, 0.0)) - 0.5, tNoise(vWPos.zx * 3.4 - vec2(0.0, uTime * 0.45)) - 0.5);
          ruv += wob * 0.007 * (0.35 + 0.65 * tPuddle);
          vec3 mr = texture2D(uMirrorMap, clamp(ruv, 0.002, 0.998)).rgb;
          float fres = pow(1.0 - clamp(dot(normalize(cameraPosition - vWPos), vec3(0.0, 1.0, 0.0)), 0.0, 1.0), 2.2);
          float rAmt = terrainWet * (0.14 + 0.74 * fres) * (0.55 + 0.45 * tPuddle);
          outgoingLight = mix(outgoingLight, mr * 0.92 + outgoingLight * 0.08, clamp(rAmt, 0.0, 0.82));
          outgoingLight += vec3(0.05, 0.08, 0.11) * terrainWet * fres * 0.35;
        }
        #include <opaque_fragment>
      `);
      shader.fragmentShader = fs;
    };
    mat.customProgramCacheKey = () => 'terrain-reactions';
    this.terrainMat = mat;
    this.terrain = new THREE.Mesh(geo, mat);
    this.terrain.receiveShadow = true;
    this.scene.add(this.terrain);
  }

  // ---------------------------------------------------------------- grass
  _makeTuftGeometry() {
    const positions = [], uvs = [], indices = [];
    const blades = 3;
    for (let b = 0; b < blades; b++) {
      const ang = (b / blades) * Math.PI + 0.35 * b;
      const ca = Math.cos(ang), sa = Math.sin(ang);
      const w0 = 0.05, w1 = 0.032, w2 = 0.016;
      const rows = [[-w0, 0.0, 0.0], [w0, 0.0, 0.0], [-w1, 0.38, 0.05], [w1, 0.38, 0.05], [-w2, 0.72, 0.16], [w2, 0.72, 0.16], [0, 1.0, 0.34]];
      const base = positions.length / 3;
      for (let r = 0; r < rows.length; r++) {
        const [x, y, z] = rows[r];
        // rotate around Y by ang
        positions.push(x * ca - z * sa, y, x * sa + z * ca);
        uvs.push(x > 0 ? 1 : 0, y);
      }
      for (let r = 0; r < 3; r++) {
        const i0 = base + r * 2;
        indices.push(i0, i0 + 1, i0 + 2, i0 + 1, i0 + 3, i0 + 2);
      }
      indices.push(base + 6, base + 7 + 0, base + 0); // tip triangle handled below
    }
    // simpler: rebuild cleanly per blade (3 quads + tip)
    positions.length = 0; uvs.length = 0; indices.length = 0;
    for (let b = 0; b < blades; b++) {
      const ang = (b / blades) * Math.PI + 0.3 * b;
      const ca = Math.cos(ang), sa = Math.sin(ang);
      const base = positions.length / 3;
      const rows = [[-0.05, 0.0, 0.0], [0.05, 0.0, 0.0], [-0.036, 0.36, 0.04], [0.036, 0.36, 0.04], [-0.02, 0.7, 0.14], [0.02, 0.7, 0.14]];
      for (const [x, y, z] of rows) { positions.push(x * ca - z * sa, y, x * sa + z * ca); uvs.push(x > 0 ? 1 : 0, y); }
      // tip
      positions.push(0.0, 0.53, 0.16); uvs.push(0.5, 0.53); // placeholder (unused)
      positions.pop(); positions.pop(); positions.pop(); uvs.pop(); uvs.pop();
      for (let r = 0; r < 2; r++) {
        const i0 = base + r * 2;
        indices.push(i0, i0 + 1, i0 + 2, i0 + 1, i0 + 3, i0 + 2);
      }
      // top quad -> tip triangle
      indices.push(base + 4, base + 5, base + 2, base + 5, base + 3, base + 2);
      const tipIndex = positions.length / 3;
      positions.push(0.0, 1.0, 0.3 * 1.0);
      uvs.push(0.5, 1.0);
      indices.push(base + 4, base + 5, tipIndex);
      // rotate tip properly (tip should sit along same plane)
      const tx = positions[tipIndex * 3], ty = positions[tipIndex * 3 + 1], tz = positions[tipIndex * 3 + 2];
      positions[tipIndex * 3] = 0 * ca - tz * sa; positions[tipIndex * 3 + 1] = ty; positions[tipIndex * 3 + 2] = 0 * sa + tz * ca;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    return geo;
  }

  _initGrass() {
    const count = this.quality === 'low' ? 32000 : 84000;
    // Tuft builder: blades × 3 tris (base pair + tip vertex per blade).
    const makeTuft = (blades, widthMul, leanMul) => {
      const positions = [], uvs = [], indices = [];
      for (let b = 0; b < blades; b++) {
        const ang = (b / blades) * Math.PI * 2 + 0.35 + b * 0.21;
        const ca = Math.cos(ang), sa = Math.sin(ang);
        const lean = (0.14 + 0.085 * b) * leanMul;
        const base = positions.length / 3;
        const rows = [[-0.036 * widthMul, 0.0], [-0.026 * widthMul, 0.5]];
        for (let r = 0; r < rows.length; r++) {
          const [xr, y] = rows[r];
          const out = lean * y * y;
          positions.push(-sa * -xr + ca * out, y, ca * -xr + sa * out);
          uvs.push(0, y);
          positions.push(-sa * xr + ca * out, y, ca * xr + sa * out);
          uvs.push(1, y);
        }
        positions.push(ca * (lean + 0.035), 1.0, sa * (lean + 0.035));
        uvs.push(0.5, 1.0);
        indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
        indices.push(base + 2, base + 3, base + 4);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.setIndex(indices);
      return geo;
    };
    // near: 5-blade tufts (15 tris) around the duelling ground;
    // far: 3 wider blades (9 tris) for the outer meadow — 40% fewer tris.
    const geoNear = makeTuft(5, 1.0, 1.0);
    const geoFar = makeTuft(3, 1.42, 0.85);

    const sunCol = new THREE.Color(0xfff0cf).multiplyScalar(0.86);
    this.grassMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: this.uTime,
        uWind: this.windUniform,
        uSunDir: { value: SUN_DIR.clone() },
        uSunColor: { value: sunCol },
        uAmbient: { value: new THREE.Color(0.24, 0.36, 0.46) },
        uFogColor: { value: this.fogColor.clone() },
        uFogDensity: { value: this.fogDensity },
        uCamPos: { value: new THREE.Vector3(0, 2, 20) },
        uMask: this.maskUniforms.uMask,
        uMaskRect: this.maskUniforms.uMaskRect,
        uShock: { value: this.shockArr },
      },
      vertexShader: GRASS_VERT,
      fragmentShader: GRASS_FRAG,
      side: THREE.DoubleSide,
    });
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), e = new THREE.Euler();
    const col = new THREE.Color();
    const palette = [
      new THREE.Color(0x367a25), new THREE.Color(0x3f8729), new THREE.Color(0x4a942e),
      new THREE.Color(0x559f33), new THREE.Color(0x61aa38), new THREE.Color(0x43902c),
      new THREE.Color(0x52a035), new THREE.Color(0x70b640),
    ];
    const dry = new THREE.Color(0xa8a84e);
    const sunPatch = new THREE.Color(0x86bf46);
    const arenaTint = new THREE.Color(0x4f9a32);
    const xfN = [], cfN = [], xfF = [], cfF = [];
    const pushM = (arr, el) => { for (let k = 0; k < 16; k++) arr.push(el[k]); };
    for (let i = 0; i < count; i++) {
      let x, z, d;
      if (i % 8 === 0) {
        // outer meadow rim
        const a = R(0, Math.PI * 2); d = R(58, 136);
        x = Math.cos(a) * d; z = Math.sin(a) * d;
      } else {
        // dense coverage across and around the duelling ground
        const a = R(0, Math.PI * 2);
        d = 2 + 58 * Math.pow(R(), 0.72);
        x = Math.cos(a) * d; z = Math.sin(a) * d;
      }
      // keep the shrine plinth and packed-earth path clear
      if (Math.hypot(x, z + 41) < 8.8) continue;
      const pm = pathMask(x, z);
      if (pm > 0.1 && R() < 0.97) continue;
      if (Math.hypot(x, z - 14.5) < 0.55) continue;
      const inArena = d < 44;
      const near = d < 34 && i %8 !== 0;
      p.set(x, terrainHeight(x, z) - 0.03, z);
      e.set(R(-0.10, 0.10), R(0, Math.PI * 2), R(-0.10, 0.10), 'YXZ');
      q.setFromEuler(e);
      const h = (inArena ? R(0.30, 0.60) : R(0.46, 0.95)) * (d > 80 ? 1.2 : 1);
      const w = R(0.9, 1.35) * (d > 62 ? 1.2 : 1) * (near ? 1 : 1.15);
      s.set(w, h, w);
      m.compose(p, q, s);
      col.copy(palette[(R(0, palette.length)) | 0]);
      if (R() < 0.05) col.lerp(dry, R(0.25, 0.5));
      // sunlit drifts across the meadow
      const patch = fbm(x * 0.045 + 3.1, z * 0.045 + 8.3, 3);
      col.lerp(sunPatch, smooth(0.52, 0.72, patch) * 0.45);
      if (inArena) col.lerp(arenaTint, 0.12);
      col.multiplyScalar(R(0.86, 1.12));
      if (near) { pushM(xfN, m.elements); cfN.push(col.r, col.g, col.b); }
      else { pushM(xfF, m.elements); cfF.push(col.r, col.g, col.b); }
    }
    const build = (geo, xf, cf) => {
      const nOcc = cf.length / 3;
      const im = new THREE.InstancedMesh(geo, this.grassMat, nOcc);
      const mm = new THREE.Matrix4(), cc = new THREE.Color();
      for (let i = 0; i < nOcc; i++) {
        mm.fromArray(xf, i * 16);
        cc.setRGB(cf[i * 3], cf[i * 3 + 1], cf[i * 3 + 2]);
        im.setMatrixAt(i, mm);
        im.setColorAt(i, cc);
      }
      im.count = nOcc;
      im.instanceMatrix.needsUpdate = true;
      im.instanceColor.needsUpdate = true;
      im.frustumCulled = false;
      im.castShadow = false; im.receiveShadow = false;
      this.aoExclude.push(im);
      this.scene.add(im);
      return im;
    };
    this.grass = build(geoNear, xfN, cfN);
    this.grassFar = build(geoFar, xfF, cfF);
    this.grassMeshes = [this.grass, this.grassFar];
  }

  // ---------------------------------------------------------------- flowers
  _initFlowers() {
    const petal = new THREE.BufferGeometry();
    const P = [], I = [];
    let vi = 0;
    // slender stem (two crossed quads)
    for (const a of [0, Math.PI / 2]) {
      const ca = Math.cos(a) * 0.006, sa = Math.sin(a) * 0.006;
      const b = vi;
      P.push(-ca, 0, -sa, ca, 0, sa, -ca, 0.34, -sa, ca, 0.34, sa);
      I.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); vi += 4;
    }
    // 5 broad rounded poppy petals (3 tris each: base quad + tip triangle)
    const petalDefs = [[0.016, 0.012, 0.338], [0.066, 0.030, 0.356]];
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2 + 0.2;
      const ca = Math.cos(a), sa = Math.sin(a), px = -sa, pz = ca;
      const base = vi;
      for (const [rr, ww, yy] of petalDefs) {
        P.push(px * -ww + ca * rr, yy, pz * -ww + sa * rr,
          px * ww + ca * rr, yy, pz * ww + sa * rr);
      }
      P.push(ca * 0.084, 0.344, sa * 0.084);
      vi += 5;
      I.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
      I.push(base + 2, base + 3, base + 4);
    }
    petal.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    petal.setIndex(I);
    petal.computeVertexNormals();

    // flower head: 8-triangle octahedron instead of an 80-triangle sphere
    // (8075 instances × 72 saved tris = ~580k triangles/frame saved)
    const center = new THREE.OctahedronGeometry(0.026, 0);
    center.scale(1.0, 0.85, 1.0);
    center.translate(0, 0.342, 0);

    const count = this.quality === 'low' ? 3000 : 8600;
    const petalMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.66, side: THREE.DoubleSide, emissive: 0x2a0c02, emissiveIntensity: 0.45 });
    const centerMat = new THREE.MeshStandardMaterial({ color: 0xffc21a, roughness: 0.6, emissive: 0xff8a00, emissiveIntensity: 0.6 });
    // wind sway for flower heads & stems (vertex shader — no CPU cost)
    const addFlowerSway = (mat, amp) => {
      mat.onBeforeCompile = (shader) => {
        shader.uniforms.uTime = this.uTime;
        shader.vertexShader = 'uniform float uTime;\n' + shader.vertexShader.replace('#include <begin_vertex>', /* glsl */`
          #include <begin_vertex>
          #ifdef USE_INSTANCING
            vec3 fw = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
            float fh = smoothstep(0.02, 0.36, position.y);
            float fs = sin(uTime * 2.05 + fw.x * 0.9 + fw.z * 0.7) * 0.7 + sin(uTime * 3.3 + fw.z * 1.6 + fw.x * 0.4) * 0.3;
            float fa = ${amp.toFixed(3)} * fh;
            transformed.x += fs * fa;
            transformed.z += fs * fa * 0.55;
            transformed.y += abs(fs) * fa * 0.12;
          #endif
        `);
      };
      return mat;
    };
    addFlowerSway(petalMat, 0.075);
    addFlowerSway(centerMat, 0.075);
    const pMesh = new THREE.InstancedMesh(petal, petalMat, count);
    const cMesh = new THREE.InstancedMesh(center, centerMat, count);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), e = new THREE.Euler();
    const colors = [0xff3b1e, 0xff4a26, 0xff5c2a, 0xff2f2f, 0xffb428, 0xffd84a, 0xf5f2ff, 0x3f6bff, 0x7a6bff, 0xb07aff, 0xff5a8a];
    const weights = [0.24, 0.17, 0.11, 0.08, 0.06, 0.05, 0.05, 0.07, 0.05, 0.05, 0.07];
    const pickColor = () => {
      let r = R(0, 1);
      for (let i = 0; i < colors.length; i++) { r -= weights[i]; if (r <= 0) return colors[i]; }
      return colors[0];
    };
    const col = new THREE.Color();
    let idx = 0;
    // painterly drifts of wildflowers; poppies dominate around the duelling ground
    for (let c = 0; c < 430 && idx < count; c++) {
      const a = R(0, Math.PI * 2), d = 4 + 54 * Math.pow(R(), 0.82);
      const cx = Math.cos(a) * d, cz = Math.sin(a) * d;
      const n = 10 + (R(0, 20) | 0);
      const baseCol = new THREE.Color(pickColor());
      for (let k = 0; k < n && idx < count; k++) {
        const x = cx + R(-2.6, 2.6), z = cz + R(-2.6, 2.6);
        if (Math.hypot(x, z) > 62 || Math.hypot(x, z + 41) < 9.0) continue;
        if (pathMask(x, z) > 0.1) continue;
        if (Math.hypot(x, z - 14.5) < 0.9) continue;
        const hgt = R(0.98, 1.42);
        const gs = R(0.95, 1.4);
        p.set(x, terrainHeight(x, z) - 0.01, z);
        e.set(R(-0.20, 0.20), R(0, Math.PI * 2), R(-0.20, 0.20), 'YXZ');
        q.setFromEuler(e); s.set(gs, hgt, gs);
        m.compose(p, q, s);
        pMesh.setMatrixAt(idx, m); cMesh.setMatrixAt(idx, m);
        col.copy(baseCol).offsetHSL(R(-0.02, 0.02), R(-0.05, 0.08), R(-0.05, 0.07));
        pMesh.setColorAt(idx, col);
        idx++;
      }
    }
    pMesh.count = idx; cMesh.count = idx;
    pMesh.instanceMatrix.needsUpdate = true; cMesh.instanceMatrix.needsUpdate = true;
    if (pMesh.instanceColor) pMesh.instanceColor.needsUpdate = true;
    cMesh.instanceMatrix.needsUpdate = true;
    this.aoExclude.push(pMesh, cMesh);
    this.flowers = [pMesh, cMesh];
    this.scene.add(pMesh, cMesh);
  }

  // ---------------------------------------------------------------- trees
  _initTrees() {
    const barkMat = new THREE.MeshStandardMaterial({ color: 0x4f3a2b, roughness: 0.95, metalness: 0 });
    // organic lumpy canopy blob with SMOOTH radial normals — reads as rounded foliage, not faceted rock
    const makeLeafGeo = (detail) => {
      const g = new THREE.IcosahedronGeometry(1, detail);
      const lp = g.attributes.position;
      const nr = new Float32Array(lp.count * 3);
      for (let i = 0; i < lp.count; i++) {
        const x = lp.getX(i), y = lp.getY(i), z = lp.getZ(i);
        const l = Math.hypot(x, y, z) || 1;
        const nx = x / l, ny = y / l, nz = z / l;
        const d = 1 + 0.15 * Math.sin(nx * 4.3 + ny * 3.1) * Math.cos(nz * 3.9 + ny * 2.3) + 0.07 * Math.sin(nx * 8.1 + nz * 6.7 + ny * 4.0);
        lp.setXYZ(i, nx * d, ny * d, nz * d);
        nr[i * 3] = nx; nr[i * 3 + 1] = ny; nr[i * 3 + 2] = nz;
      }
      g.setAttribute('normal', new THREE.BufferAttribute(nr, 3));
      return g;
    };
    const leafGeo = makeLeafGeo(2);       // near hero canopies
    const leafGeoFar = makeLeafGeo(1);    // distant groves + shadow proxy
    const leafMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.87, metalness: 0, envMapIntensity: 0.2 });
    leafMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.uTime;
      shader.vertexShader = 'uniform float uTime;\nvarying vec3 vLeafP;\n' + shader.vertexShader.replace('#include <begin_vertex>', /* glsl */`
        #include <begin_vertex>
        vLeafP = position;
        #ifdef USE_INSTANCING
          vec3 iw = (instanceMatrix * vec4(0.0, 1.0, 0.0, 1.0)).xyz;
          float sway = sin(uTime * 1.1 + iw.x * 0.21 + iw.z * 0.17);
          transformed.x += sway * 0.10 * smoothstep(-0.6, 1.0, transformed.y);
          transformed.z += cos(uTime * 0.85 + iw.x * 0.13 + iw.y) * 0.07 * smoothstep(-0.6, 1.0, transformed.y);
        #endif
      `);
      // dappled leaf-cluster texture so canopies read as foliage, not smooth blobs
      shader.fragmentShader = /* glsl */`
        varying vec3 vLeafP;
        float leafHash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float leafNoise(vec2 p){
          vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(leafHash(i), leafHash(i + vec2(1.0, 0.0)), f.x),
                     mix(leafHash(i + vec2(0.0, 1.0)), leafHash(i + vec2(1.0, 1.0)), f.x), f.y);
        }
      ` + shader.fragmentShader.replace('#include <color_fragment>', /* glsl */`
        #include <color_fragment>
        float ln = leafNoise(vLeafP.xy * 12.0 + vLeafP.z * 5.0) * 0.6 + leafNoise(vLeafP.yz * 26.0 + 3.7) * 0.4;
        diffuseColor.rgb *= 0.74 + ln * 0.50;
      `);
    };
    const blobs = []; // {matrix, color}
    const trunkGeos = [];
    const _tq = new THREE.Quaternion(), _ts = new THREE.Vector3(1, 1, 1), _tp = new THREE.Vector3(), _tm = new THREE.Matrix4();
    const GREEN = [0x2c6424, 0x33712a, 0x3b7b2d, 0x458a32, 0x529837, 0x5ea53b];
    const GOLD = [0x4d7924, 0x5d8c2a, 0x6d9b30, 0x7eaa37, 0x90b93f, 0xa4c549];
    const LIGHT = new THREE.Color(0x9cc850);
    const tmpC = new THREE.Color();

    const seedTree = (x, z, scale, variant = 0, nBlobs = 25, withLimbs = true) => {
      const y = terrainHeight(x, z) - 0.25;
      const trunkH = (4.2 + R(-0.25, 0.45)) * scale;
      const leanX = R(-0.5, 0.5) * scale, leanZ = R(-0.35, 0.35) * scale;
      const tg = new THREE.CylinderGeometry(0.19 * scale, 0.46 * scale, trunkH, 12, 9);
      tg.translate(0, trunkH / 2, 0);
      const tp = tg.attributes.position;
      for (let i = 0; i < tp.count; i++) {
        const yy = Math.min(1, Math.max(0, tp.getY(i) / trunkH));
        const flare = 1 + Math.pow(1 - yy, 3.2) * 0.55;
        tp.setX(i, tp.getX(i) * flare + leanX * yy * yy + Math.sin(yy * 5.0 + x * 0.1) * 0.07 * scale * yy);
        tp.setZ(i, tp.getZ(i) * flare + leanZ * yy * yy + Math.cos(yy * 4.0 + z * 0.1) * 0.06 * scale * yy);
      }
      tg.computeVertexNormals();
      _tp.set(x, y, z); _tq.identity();
      tg.applyMatrix4(_tm.compose(_tp, _tq, _ts));
      trunkGeos.push(tg);

      const topX = x + leanX, topZ = z + leanZ;
      if (withLimbs) {
        for (let b = 0; b < 5; b++) {
          const ba = (b / 5) * Math.PI * 2 + R(-0.35, 0.35) + variant * 0.6;
          const tilt = R(0.55, 1.0), bl = R(1.7, 2.8) * scale;
          const bg = new THREE.CylinderGeometry(0.045 * scale, 0.125 * scale, bl, 7, 3);
          bg.translate(0, bl / 2, 0);
          const hy = R(0.56, 0.88);
          _tp.set(x + leanX * hy, y + trunkH * hy, z + leanZ * hy);
          _tq.setFromEuler(new THREE.Euler(tilt, ba, 0, 'YXZ'));
          bg.applyMatrix4(_tm.compose(_tp, _tq, _ts));
          trunkGeos.push(bg);
        }
      }

      // canopy: ellipsoid crown built from overlapping rounded clumps
      const cx = topX, cz = topZ;
      const cy = y + trunkH + 0.85 * scale;
      const hw = 2.85 * scale, hh = 1.9 * scale;
      const n = Math.max(12, nBlobs | 0);
      const pal = variant ? GOLD : GREEN;
      for (let b = 0; b < n; b++) {
        const u = R(-1, 1), sr = Math.sqrt(1 - u * u);
        let th = R(0, Math.PI * 2);
        let ux = sr * Math.cos(th), uy = u, uz = sr * Math.sin(th);
        let rad, rr;
        if (b < n * 0.52) { rad = 0.6 * Math.cbrt(R()); rr = R(1.05, 1.55) * scale; }
        else if (b < n * 0.84) { rad = R(0.78, 0.98); rr = R(0.78, 1.18) * scale; }
        else { // drooping side skirts
          uy = R(-0.82, -0.42); th = R(0, Math.PI * 2); const k = Math.sqrt(1 - uy * uy);
          ux = Math.cos(th) * k; uz = Math.sin(th) * k;
          rad = R(0.86, 1.0); rr = R(0.8, 1.15) * scale;
        }
        const bx = cx + ux * hw * rad;
        const by = cy + uy * hh * rad;
        const bz = cz + uz * hw * rad;
        const cm = new THREE.Matrix4().compose(
          new THREE.Vector3(bx, by, bz),
          new THREE.Quaternion().setFromEuler(new THREE.Euler(R(0, 3.14), R(0, 3.14), R(0, 3.14))),
          new THREE.Vector3(rr, rr * R(0.78, 0.96), rr)
        );
        // vertical shading: shaded underside -> sun-kissed crown
        const up = clamp((by - (cy - hh)) / (2 * hh + rr * 0.5), 0, 1);
        tmpC.copy(new THREE.Color(pal[(R(0, pal.length)) | 0]));
        if (R() < 0.22) tmpC.lerp(LIGHT, R(0.15, 0.4));
        tmpC.multiplyScalar((0.62 + up * 0.52) * R(0.92, 1.06));
        blobs.push({ m: cm, c: tmpC.clone(), near: Math.hypot(bx, bz) < 62 });
      }
    };

    // hand-placed hero trees framing the duelling ground (clear of the duel lane)
    const heroTrees = [
      [-16.5, -10.0, 1.12, 0], [18.2, -12.5, 1.16, 1],
      [-24.0, 4.0, 1.06, 0], [25.5, 6.5, 1.12, 0],
      [-21.0, -27.5, 1.16, 0], [22.5, -28.5, 1.2, 1],
      [-35.0, -11.0, 1.28, 0], [36.0, -14.0, 1.26, 0],
      [-29.0, 20.0, 1.2, 0], [30.5, 21.0, 1.16, 1],
      [-15.0, -45.0, 1.05, 0], [15.5, -46.0, 1.08, 0],
    ];
    const treePos = heroTrees.map((t) => [t[0], t[1]]);
    for (const [x, z, sc, v] of heroTrees) seedTree(x, z, sc, v, 26);

    // meadow groves ringing the arena
    const treeCount = 34;
    let placed = 0, guard = 0;
    while (placed < treeCount && guard++ < 800) {
      const a = R(0, Math.PI * 2), d = R(54, 150);
      const x = Math.cos(a) * d, z = Math.sin(a) * d;
      if (treePos.some(t => Math.hypot(t[0] - x, t[1] - z) < 11.5)) continue;
      treePos.push([x, z]);
      seedTree(x, z, R(0.95, 1.5), R() < 0.35 ? 1 : 0, 17, false);
      placed++;
    }

    // low shrubs: clustered leafy mounds at tree bases and along the meadow rim
    const addBush = (x, z, r) => {
      const y = terrainHeight(x, z);
      const n = 2 + (R(0, 2) | 0);
      for (let k = 0; k < n; k++) {
        const rr = r * R(0.65, 1.05);
        const cm = new THREE.Matrix4().compose(
          new THREE.Vector3(x + R(-r, r) * 0.55, y + rr * 0.42, z + R(-r, r) * 0.55),
          new THREE.Quaternion().setFromEuler(new THREE.Euler(0, R(0, 6), 0)),
          new THREE.Vector3(rr * 1.35, rr * 0.82, rr * 1.35)
        );
        tmpC.copy(new THREE.Color(GREEN[(R(0, GREEN.length)) | 0])).multiplyScalar(R(0.78, 1.05));
        blobs.push({ m: cm, c: tmpC.clone(), near: Math.hypot(x, z) < 62 });
      }
    };
    for (let i = 0; i < 30; i++) {
      const a = R(0, Math.PI * 2), d = R(47, 110);
      addBush(Math.cos(a) * d, Math.sin(a) * d, R(0.7, 1.5));
    }
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 + 0.3;
      if (Math.abs(Math.cos(a)) < 0.25 && Math.sin(a) < 0.25) continue; // keep shrine axis open
      addBush(Math.cos(a) * R(46, 50), Math.sin(a) * R(46, 50), R(0.55, 0.95));
    }

    // Near hero canopies: full detail, reflected in the wet ground, with a
    // low-detail shadow-only proxy (layer 4) so the shadow pass stays cheap.
    const nearBlobs = blobs.filter((b) => b.near);
    const farBlobs = blobs.filter((b) => !b.near);
    const leaves = new THREE.InstancedMesh(leafGeo, leafMat, nearBlobs.length);
    nearBlobs.forEach((b, i) => { leaves.setMatrixAt(i, b.m); leaves.setColorAt(i, b.c); });
    leaves.instanceMatrix.needsUpdate = true; leaves.instanceColor.needsUpdate = true;
    leaves.castShadow = false; leaves.receiveShadow = true;
    leaves.frustumCulled = false;
    this.scene.add(leaves);
    this._mirror(leaves);
    const leafShadow = new THREE.InstancedMesh(leafGeoFar, leafMat, nearBlobs.length);
    nearBlobs.forEach((b, i) => { leafShadow.setMatrixAt(i, b.m); leafShadow.setColorAt(i, b.c); });
    leafShadow.instanceMatrix.needsUpdate = true; leafShadow.instanceColor.needsUpdate = true;
    leafShadow.castShadow = true; leafShadow.receiveShadow = false;
    leafShadow.frustumCulled = false;
    leafShadow.layers.set(4); // shadow-map only (shadow camera enables all layers)
    this.scene.add(leafShadow);
    // Distant meadow groves: lighter geometry, no shadow / mirror cost.
    const leavesFar = new THREE.InstancedMesh(leafGeoFar, leafMat, farBlobs.length);
    farBlobs.forEach((b, i) => { leavesFar.setMatrixAt(i, b.m); leavesFar.setColorAt(i, b.c); });
    leavesFar.instanceMatrix.needsUpdate = true; leavesFar.instanceColor.needsUpdate = true;
    leavesFar.castShadow = false; leavesFar.receiveShadow = true;
    leavesFar.frustumCulled = false;
    this.scene.add(leavesFar);
    this.aoExclude.push(leaves, leavesFar);

    // all trunks & limbs merged into a single draw call
    const trunks = new THREE.Mesh(mergeGeometries(trunkGeos, false), barkMat);
    trunks.castShadow = true; trunks.receiveShadow = true;
    trunks.frustumCulled = false;
    this.scene.add(trunks);
    this._mirror(trunks);
    this.treeTrunks = [trunks];
    this.leafMat = leafMat;
  }

  // ---------------------------------------------------------------- mountains
  _ridge(radius, baseH, amp, cLow, cHigh, haze, seed) {
    const N = 200, pos = [], frac = [], idx = [];
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * Math.PI * 2;
      const n = fbm(Math.cos(a) * 2.2 + seed, Math.sin(a) * 2.2 + seed * 0.7, 4);
      const n2 = fbm(Math.cos(a) * 6.0 + seed, Math.sin(a) * 6.0, 3);
      const h = baseH + amp * (n * 0.8 + n2 * 0.2);
      const x = Math.cos(a) * radius, z = Math.sin(a) * radius;
      pos.push(x, -30, z, x, h, z); frac.push(0, 1);
      if (i < N) { const k = i * 2; idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('aFrac', new THREE.Float32BufferAttribute(frac, 1));
    geo.setIndex(idx);
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uLow: { value: new THREE.Color(cLow) }, uHigh: { value: new THREE.Color(cHigh) },
        uHaze: { value: haze }, uSunAz: { value: new THREE.Vector2(SUN_DIR.x, SUN_DIR.z).normalize() },
        uHazeCol: { value: this.fogColor.clone() },
      },
      vertexShader: /* glsl */`
        attribute float aFrac; varying float vFrac; varying vec3 vW;
        void main(){ vFrac = aFrac; vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }
      `,
      fragmentShader: /* glsl */`
        uniform vec3 uLow, uHigh, uHazeCol; uniform float uHaze; uniform vec2 uSunAz;
        varying float vFrac; varying vec3 vW;
        void main(){
          vec2 dir = normalize(vW.xz);
          float sunF = max(dot(dir, uSunAz), 0.0);
          vec3 col = mix(uLow, uHigh, vFrac);
          col += vec3(1.0, 0.60, 0.30) * pow(sunF, 4.0) * vFrac * 0.26;
          col = mix(col, uHazeCol, uHaze * (1.0 - vFrac * 0.30));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    this.scene.add(mesh);
    this._mirror(mesh);
  }

  _initMountains() {
    this._ridge(900, 96, 300, 0x54789f, 0xa3b9d2, 0.42, 3.7);
    this._ridge(600, 28, 140, 0x4b7c66, 0x86aa94, 0.26, 9.1);
  }

  // ---------------------------------------------------------------- distant palace
  _initSkyline() {
    const g = new THREE.Group();
    const buckets = {
      stone: [], stone2: [], gold: [], glow: [],
    };
    const addGeo = (key, geo, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => {
      const m = new THREE.Matrix4().compose(
        new THREE.Vector3(x, y, z),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
        new THREE.Vector3(sx, sy, sz));
      geo.applyMatrix4(m);
      buckets[key].push(geo);
    };
    const baseY = 2;
    // fort plinth + rampart + battlement teeth
    addGeo('stone2', new THREE.BoxGeometry(176, 9, 26), 0, baseY + 1, -205);
    addGeo('stone', new THREE.BoxGeometry(178, 1.6, 28), 0, baseY + 5.8, -205);
    for (let x = -84; x <= 84; x += 6) {
      addGeo('stone', new THREE.BoxGeometry(3.2, 2.0, 2.2), x, baseY + 7.4, -191.2);
    }
    // tiered tower builder
    const tower = (x, h, w) => {
      const z = -205 + R(-5, 5);
      const y0 = baseY + 5;
      addGeo('stone', new THREE.CylinderGeometry(w * 0.36, w * 0.52, h, 12), x, y0 + h / 2, z);
      addGeo('stone2', new THREE.CylinderGeometry(w * 0.44, w * 0.44, 1.2, 12), x, y0 + 4, z);
      addGeo('stone2', new THREE.BoxGeometry(w * 0.88, 1.5, w * 0.88), x, y0 + h * 0.66, z);
      // chhatri balcony
      addGeo('stone', new THREE.CylinderGeometry(w * 0.46, w * 0.4, 1.3, 10), x, y0 + h + 0.6, z);
      addGeo('gold', new THREE.SphereGeometry(w * 0.4, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2), x, y0 + h + 1.3, z);
      addGeo('gold', new THREE.CylinderGeometry(w * 0.06, w * 0.11, w * 0.8, 8), x, y0 + h + 2.4 + w * 0.4, z);
      addGeo('gold', new THREE.SphereGeometry(w * 0.1, 10, 8), x, y0 + h + 3.0 + w * 0.42, z);
      return { x, top: y0 + h + 4.2 + w * 0.5, z };
    };
    const towers = [[-64, 26, 11], [-44, 36, 13], [-24, 24, 10], [-4, 48, 15], [18, 30, 12], [40, 38, 13], [62, 22, 10], [-80, 18, 8], [80, 19, 9]];
    const flagSpots = [];
    for (const [x, h, w] of towers) flagSpots.push(tower(x, h, w));
    // two grand gate towers + central stairway + gopuram
    for (const sx of [-1, 1]) {
      const gx = sx * 17;
      addGeo('stone', new THREE.BoxGeometry(13, 30, 13), gx, baseY + 17, -192);
      addGeo('stone2', new THREE.BoxGeometry(14.5, 1.6, 14.5), gx, baseY + 26, -192);
      addGeo('stone2', new THREE.BoxGeometry(14.5, 1.6, 14.5), gx, baseY + 8, -192);
      addGeo('gold', new THREE.ConeGeometry(8.6, 10, 4), gx, baseY + 37.5, -192, 0, Math.PI / 4, 0);
      addGeo('gold', new THREE.SphereGeometry(1.1, 10, 8), gx, baseY + 43, -192);
      // torana arch between the gates
      addGeo('gold', new THREE.TorusGeometry(7.2, 0.55, 8, 20, Math.PI), 0, baseY + 16, -198);
    }
    addGeo('stone2', new THREE.BoxGeometry(22, 7, 14), 0, baseY + 3.5, -186);
    addGeo('stone', new THREE.BoxGeometry(18, 2.0, 10), 0, baseY + 8, -188);
    // central stepped gopuram behind the gates
    for (let i = 0; i < 5; i++) {
      const ww = 26 - i * 4.2, hh = 6.5 - i * 0.7;
      addGeo(i % 2 ? 'stone2' : 'stone', new THREE.BoxGeometry(ww, hh, 14 - i * 1.8), 0, baseY + 11 + i * 5.6, -214 - i * 0.5);
    }
    addGeo('gold', new THREE.SphereGeometry(3.4, 14, 10), 0, baseY + 42.5, -216);
    addGeo('gold', new THREE.ConeGeometry(0.9, 7, 8), 0, baseY + 48, -216);
    // warm glowing windows + doorways
    for (let i = 0; i < 56; i++) {
      addGeo('glow', new THREE.PlaneGeometry(R(0.7, 1.3), R(1.3, 2.2)), R(-74, 74), baseY + R(7.5, 25), -191.8 + R(-0.2, 0.2));
    }
    for (const sx of [-1, 1]) {
      addGeo('glow', new THREE.PlaneGeometry(2.6, 5.2), sx * 17, baseY + 8, -185.4);
    }
    addGeo('glow', new THREE.PlaneGeometry(7.5, 5.0), 0, baseY + 12.5, -206.6);

    const mats = {
      stone: new THREE.MeshStandardMaterial({ color: 0xd9a066, roughness: 0.82, metalness: 0.02 }),
      stone2: new THREE.MeshStandardMaterial({ color: 0xc48a54, roughness: 0.85 }),
      gold: new THREE.MeshStandardMaterial({ color: 0xffc65a, roughness: 0.28, metalness: 0.9, emissive: 0x3a2405, emissiveIntensity: 0.35 }),
      glow: new THREE.MeshBasicMaterial({ color: 0xffc46b }),
    };
    for (const key of Object.keys(buckets)) {
      if (!buckets[key].length) continue;
      const merged = mergeGeometries(buckets[key], false);
      buckets[key].forEach((bg) => bg.dispose());
      const mesh = new THREE.Mesh(merged, mats[key]);
      mesh.frustumCulled = false;
      g.add(mesh);
    }
    // palace flags (one draw call, wind-animated in the vertex shader)
    const flagPos = [], flagUv = [], flagWave = [], flagPhase = [], flagIdx = [];
    flagSpots.forEach((s, fi) => {
      const base = flagPos.length / 3;
      const W = 4.6, H = 2.3, segs = 6;
      const dir = s.x < 0 ? 1 : -1;
      for (let iy = 0; iy <= 1; iy++) for (let ix = 0; ix <= segs; ix++) {
        const u = ix / segs;
        flagPos.push(s.x + dir * (0.5 + u * W), s.top - 1.2 - iy * H * (1 - u * 0.18), s.z);
        flagUv.push(u, iy);
        flagWave.push(u);
        flagPhase.push(fi * 1.7);
      }
      for (let ix = 0; ix < segs; ix++) {
        const a = base + ix, b = a + 1, c = a + segs + 1, d = c + 1;
        flagIdx.push(a, c, b, b, c, d);
      }
    });
    const fgeo = new THREE.BufferGeometry();
    fgeo.setAttribute('position', new THREE.Float32BufferAttribute(flagPos, 3));
    fgeo.setAttribute('uv', new THREE.Float32BufferAttribute(flagUv, 2));
    fgeo.setAttribute('aWave', new THREE.Float32BufferAttribute(flagWave, 1));
    fgeo.setAttribute('aPhase', new THREE.Float32BufferAttribute(flagPhase, 1));
    fgeo.setIndex(flagIdx);
    const flagMat = new THREE.ShaderMaterial({
      uniforms: { uTime: this.uTime, uFog: { value: this.fogColor.clone() } },
      vertexShader: /* glsl */`
        uniform float uTime; attribute float aWave; attribute float aPhase; varying float vW; varying float vShade;
        void main(){
          vec3 p = position;
          float w = sin(uTime * 2.3 + aPhase + aWave * 5.5) * 0.95 + sin(uTime * 3.6 + aPhase * 1.7 + aWave * 9.0) * 0.28;
          p.z += w * aWave;
          p.y += sin(uTime * 1.9 + aPhase + aWave * 4.0) * 0.32 * aWave;
          vW = aWave; vShade = cos(uTime * 2.3 + aPhase + aWave * 5.5);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */`
        uniform vec3 uFog; varying float vW; varying float vShade;
        void main(){
          vec3 col = mix(vec3(0.95, 0.30, 0.10), vec3(1.35, 0.72, 0.22), 0.5 + 0.5 * vShade);
          col = mix(col, uFog, 0.22 + vW * 0.1);
          gl_FragColor = vec4(col, 1.0);
        }`,
      side: THREE.DoubleSide,
    });
    const flags = new THREE.Mesh(fgeo, flagMat);
    flags.frustumCulled = false;
    g.add(flags);
    g.traverse(o => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; } });
    this.scene.add(g);
    this._mirror(g);
    this.skyline = g;
  }

  // ---------------------------------------------------------------- shrine
  _initShrine() {
    const g = new THREE.Group();
    const buckets = { stone: [], dark: [], gold: [], goldDS: [] };
    const add = (key, geo, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => {
      const m = new THREE.Matrix4().compose(
        new THREE.Vector3(x, y, z),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
        new THREE.Vector3(sx, sy, sz));
      geo.applyMatrix4(m);
      buckets[key].push(geo);
    };
    // stepped plinth
    const steps = [[13, 0.4, 10, 0.2], [11.4, 0.4, 8.6, 0.6], [9.8, 0.45, 7.2, 1.02]];
    for (const [w, h, d, y] of steps) add('stone', new THREE.BoxGeometry(w, h, d), 0, y, 0);
    // pillar builder
    const makePillar = (x, z, h = 5.2) => {
      const py = 1.25;
      add('dark', new THREE.BoxGeometry(1.15, 0.5, 1.15), x, py + 0.25, z);
      add('stone', new THREE.CylinderGeometry(0.42, 0.5, h, 16, 6), x, py + 0.5 + h / 2, z);
      for (const yy of [0.85, 0.5 + h - 0.5]) {
        add('gold', new THREE.TorusGeometry(0.47, 0.09, 8, 20), x, py + yy, z, Math.PI / 2, 0, 0);
      }
      add('dark', new THREE.BoxGeometry(1.2, 0.45, 1.2), x, py + 0.5 + h + 0.2, z);
      add('stone', new THREE.BoxGeometry(1.5, 0.25, 1.5), x, py + 0.5 + h + 0.55, z);
    };
    for (const x of [-3.6, 3.6]) for (const z of [-2.4, 2.4]) makePillar(x, z);
    for (const x of [-1.3, 1.3]) makePillar(x, -2.4, 5.2);
    // lintels + roof slab
    add('dark', new THREE.BoxGeometry(9.4, 0.75, 1.1), 0, 7.2, 2.4);
    add('dark', new THREE.BoxGeometry(9.4, 0.75, 1.1), 0, 7.2, -2.4);
    add('stone', new THREE.BoxGeometry(9.8, 0.5, 5.8), 0, 7.75, 0);
    // broken shikhara tower (lathe)
    const pts = [];
    for (let i = 0; i <= 12; i++) {
      const t = i / 12;
      pts.push(new THREE.Vector2(3.4 * Math.pow(1 - t * 0.82, 0.75) * (0.85 + 0.15 * Math.sin(t * Math.PI)), 2.2 * t));
    }
    add('stone', new THREE.LatheGeometry(pts, 20), 0, 8.0, -0.2);
    add('dark', new THREE.TorusGeometry(1.15, 0.38, 10, 24), 0, 10.2, -0.2, Math.PI / 2, 0, 0);
    add('gold', new THREE.SphereGeometry(0.62, 16, 12), 0, 11.1, -0.2);
    add('gold', new THREE.ConeGeometry(0.22, 1.5, 8), 0, 12.1, -0.2);
    // carved relief arches between front pillars
    add('dark', new THREE.TorusGeometry(2.3, 0.22, 10, 28, Math.PI), 0, 5.0, 2.4);
    // fire altar + bowl
    add('dark', new THREE.CylinderGeometry(0.9, 1.15, 0.8, 12), 0, 1.66, 3.4);
    add('goldDS', new THREE.CylinderGeometry(0.75, 0.45, 0.45, 16, 1, true), 0, 2.28, 3.4);
    const mats = {
      stone: new THREE.MeshStandardMaterial({ color: 0xc09062, roughness: 0.86, metalness: 0.02 }),
      dark: new THREE.MeshStandardMaterial({ color: 0x8a6440, roughness: 0.9 }),
      gold: new THREE.MeshStandardMaterial({ color: 0xffc65a, roughness: 0.3, metalness: 0.9 }),
      goldDS: new THREE.MeshStandardMaterial({ color: 0xffc65a, roughness: 0.3, metalness: 0.9, side: THREE.DoubleSide }),
    };
    this.shrineMats = mats;
    for (const key of Object.keys(buckets)) {
      const merged = mergeGeometries(buckets[key], false);
      buckets[key].forEach((bg) => bg.dispose());
      const mesh = new THREE.Mesh(merged, mats[key]);
      mesh.name = 'shrinePart';
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      g.add(mesh);
    }
    // flame shader planes (merged into a single draw call)
    this.flameMat = new THREE.ShaderMaterial({
      uniforms: { uTime: this.uTime },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: /* glsl */`
        uniform float uTime; varying vec2 vUv;
        float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
          return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
        void main(){
          vec2 uv = vUv;
          float t = uTime;
          float n = noise(vec2(uv.x * 5.0 + t * 1.7, uv.y * 4.0 - t * 3.2)) * 0.6
                  + noise(vec2(uv.x * 11.0 - t * 2.1, uv.y * 8.0 - t * 4.6)) * 0.4;
          float width = mix(0.34, 0.03, smoothstep(0.0, 1.0, uv.y));
          float body = smoothstep(width, width * 0.25, abs(uv.x - 0.5 + sin(uv.y * 6.0 + t * 3.0) * 0.06 * uv.y));
          float flame = body * smoothstep(0.0, 0.12, uv.y) * (0.55 + n * 0.75) * smoothstep(1.0, 0.55, uv.y + n * 0.28);
          vec3 col = mix(vec3(1.0, 0.25, 0.03), vec3(1.0, 0.82, 0.35), smoothstep(0.15, 0.75, flame));
          col += vec3(1.0, 0.45, 0.1) * flame * 2.2;
          gl_FragColor = vec4(col * flame * 2.4, 1.0);
        }
      `,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    {
      const flameParts = [];
      for (let i = 0; i < 3; i++) {
        const fg = new THREE.PlaneGeometry(1.5, 2.8);
        fg.applyMatrix4(new THREE.Matrix4().compose(
          new THREE.Vector3(0, 3.85, 3.4),
          new THREE.Quaternion().setFromEuler(new THREE.Euler(0, (i / 3) * Math.PI, 0)),
          new THREE.Vector3(1, 1, 1)));
        flameParts.push(fg);
      }
      const flames = new THREE.Mesh(mergeGeometries(flameParts, false), this.flameMat);
      flames.renderOrder = 4;
      g.add(flames);
    }
    this.fireLight = new THREE.PointLight(0xff8a3a, 55, 34, 1.8);
    this.fireLight.position.set(0, 4.2, 3.4); g.add(this.fireLight);
    // embers points
    const E = 60, ep = new Float32Array(E * 3), phased = [];
    for (let i = 0; i < E; i++) { phased.push({ x: R(-0.5, 0.5), z: 3.4 + R(-0.5, 0.5), off: R(0, 1), sp: R(0.35, 0.8), sw: R(0, 6) }); }
    const egeo = new THREE.BufferGeometry();
    egeo.setAttribute('position', new THREE.BufferAttribute(ep, 3));
    egeo.setAttribute('aAlpha', new THREE.BufferAttribute(new Float32Array(E), 1));
    this._embers = { phased, ep, geo: egeo, n: E };
    const emat = new THREE.ShaderMaterial({
      uniforms: {},
      vertexShader: `attribute float aAlpha; varying float vA; void main(){ vA = aAlpha; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = 22.0 / -mv.z * 6.0; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying float vA; void main(){ float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.05, d); gl_FragColor = vec4(vec3(3.0, 1.4, 0.35) * a * vA, 1.0); }`,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const emberPts = new THREE.Points(egeo, emat); emberPts.frustumCulled = false; g.add(emberPts);

    g.position.copy(this.shrinePos);
    this.scene.add(g);
    this._mirror(g);
    this.shrine = g;
  }

  // ---------------------------------------------------------------- banners
  _initBanners() {
    // 3 clan banners baked into a single atlas (768×512 = 3 × 256×512 tiles)
    const tA = makeClothTexture('#d96a1c', '#ffd76a', 'sun');
    const tB = makeClothTexture('#8e1f1f', '#ffcf6a', 'bow');
    const tC = makeClothTexture('#1f3f6e', '#ffd76a', 'chakra');
    const atlas = document.createElement('canvas');
    atlas.width = 768; atlas.height = 512;
    const actx = atlas.getContext('2d');
    actx.drawImage(tA.image, 0, 0);
    actx.drawImage(tB.image, 256, 0);
    actx.drawImage(tC.image, 512, 0);
    tA.dispose(); tB.dispose(); tC.dispose();
    const atlasTex = new THREE.CanvasTexture(atlas);
    atlasTex.colorSpace = THREE.SRGBColorSpace;
    atlasTex.anisotropy = 8;
    atlasTex.wrapS = atlasTex.wrapT = THREE.ClampToEdgeWrapping;
    this.bannerAtlas = atlasTex;

    const clothMat = new THREE.ShaderMaterial({
      uniforms: {
        map: { value: atlasTex }, uTime: this.uTime,
        uSunDir: { value: SUN_DIR.clone() }, uSunColor: { value: new THREE.Color(0xffb262) },
        uFogColor: { value: this.fogColor.clone() }, uFogDensity: { value: this.fogDensity },
      },
      vertexShader: CLOTH_VERT, fragmentShader: CLOTH_FRAG,
      side: THREE.DoubleSide,
    });
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x4a3423, roughness: 0.8 });
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xe0b04a, roughness: 0.35, metalness: 0.8 });
    const woodGeos = [], goldGeos = [], clothGeos = [];
    const baseCloth = new THREE.PlaneGeometry(2.1, 3.9, 8, 14);
    baseCloth.translate(0, -1.95, 0); // top edge at y=0
    const N = 12;
    const M = new THREE.Matrix4(), L = new THREE.Matrix4();
    const E = new THREE.Euler();
    let bannerIdx = 0;
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2 + 0.26;
      if (Math.abs(Math.sin(a)) < 0.2 && Math.cos(a) < 0) continue; // keep shrine axis clear
      const r = 43.5 + R(-0.8, 0.8);
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      const gy = terrainHeight(x, z);
      M.compose(new THREE.Vector3(x, gy, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -a + Math.PI / 2, 0)), new THREE.Vector3(1, 1, 1));
      // wood: pole + bar
      let geo = new THREE.CylinderGeometry(0.09, 0.13, 9.4, 10, 1);
      geo.translate(0, 4.7, 0); geo.applyMatrix4(M); woodGeos.push(geo);
      geo = new THREE.CylinderGeometry(0.055, 0.055, 2.5, 8, 1);
      geo.rotateZ(Math.PI / 2); geo.translate(0.9, 8.75, 0); geo.applyMatrix4(M); woodGeos.push(geo);
      // gold: finial + orb
      geo = new THREE.ConeGeometry(0.16, 0.6, 10);
      geo.translate(0, 9.6, 0); geo.applyMatrix4(M); goldGeos.push(geo);
      geo = new THREE.SphereGeometry(0.14, 12, 10);
      geo.translate(0, 9.25, 0); geo.applyMatrix4(M); goldGeos.push(geo);
      // cloth plane in world space + per-vertex attributes
      L.compose(new THREE.Vector3(0.92, 8.72, 0), new THREE.Quaternion().setFromEuler(E.set(0, 0.25, 0)), new THREE.Vector3(1, 1, 1));
      const cg = baseCloth.clone();
      cg.applyMatrix4(L); cg.applyMatrix4(M);
      const n = cg.attributes.position.count;
      const phase = new Float32Array(n), tile = new Float32Array(n);
      const ph = R(0, 9), tl = bannerIdx % 3;
      phase.fill(ph); tile.fill(tl);
      cg.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
      cg.setAttribute('aTile', new THREE.BufferAttribute(tile, 1));
      clothGeos.push(cg);
      bannerIdx++;
    }
    baseCloth.dispose();
    const wood = new THREE.Mesh(mergeGeometries(woodGeos, false), woodMat);
    wood.castShadow = true; wood.frustumCulled = false;
    const gold = new THREE.Mesh(mergeGeometries(goldGeos, false), goldMat);
    gold.frustumCulled = false;
    const cloth = new THREE.Mesh(mergeGeometries(clothGeos, false), clothMat);
    cloth.frustumCulled = false;
    woodGeos.forEach(g => g.dispose()); goldGeos.forEach(g => g.dispose()); clothGeos.forEach(g => g.dispose());
    this.bannerGroup = new THREE.Group();
    this.bannerGroup.add(wood, gold, cloth);
    this.scene.add(this.bannerGroup);
    this._mirror(this.bannerGroup);
  }

  // ---------------------------------------------------------------- armies
  _initArmies() {
    const mk = (side) => {
      const rows = 9, cols = 12, n = rows * cols;
      const g = new THREE.Group();
      const torsoGeo = new THREE.CapsuleGeometry(0.24, 0.55, 4, 10);
      const headGeo = new THREE.SphereGeometry(0.17, 12, 10);
      const helmGeo = new THREE.ConeGeometry(0.19, 0.32, 12);
      const spearGeo = new THREE.CylinderGeometry(0.028, 0.028, 2.9, 6);
      const shieldGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.07, 18);
      const torsoMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.75 });
      const headMat = new THREE.MeshStandardMaterial({ color: 0x9a6a44, roughness: 0.75 });
      const metalMat = new THREE.MeshStandardMaterial({ color: side === 'a' ? 0xffcf6a : 0xe0a050, roughness: 0.3, metalness: 0.85 });
      const spearMat = new THREE.MeshStandardMaterial({ color: 0x6b4a2e, roughness: 0.7 });
      const torso = new THREE.InstancedMesh(torsoGeo, torsoMat, n);
      const heads = new THREE.InstancedMesh(headGeo, headMat, n);
      const helms = new THREE.InstancedMesh(helmGeo, metalMat, n);
      const spears = new THREE.InstancedMesh(spearGeo, spearMat, n);
      const shields = new THREE.InstancedMesh(shieldGeo, metalMat, n);
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
      const col = new THREE.Color();
      const baseColors = side === 'a' ? [0x1f6f8a, 0x2d7fa0, 0x3d8f66, 0xc28a2a] : [0x8a1f24, 0x9c2a2a, 0x6e1a4a, 0xb0501e];
      let i = 0;
      const ox = side === 'a' ? -66 : 66, oz = -8;
      // army front faces the centre: side a (+x facing), side b (-x facing)
      const face = side === 'a' ? Math.PI / 2 : -Math.PI / 2;
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        const jitter = R(-0.3, 0.3);
        const px = ox + (side === 'a' ? R(-0.3, 0.3) : R(-0.3, 0.3)) - (side === 'a' ? r * 1.55 : -r * 1.55);
        const pz = oz + (c - cols / 2) * 1.65 + R(-0.25, 0.25) + r * 0.25 * (side === 'a' ? -1 : 1);
        const gy = terrainHeight(px, pz);
        // torso
        p.set(px, gy + 1.02, pz); e.set(0, face, 0); q.setFromEuler(e); s.set(1, 1, 1);
        m.compose(p, q, s); torso.setMatrixAt(i, m);
        col.setHex(baseColors[(i + (side === 'a' ? 0 : 2)) % baseColors.length]).multiplyScalar(R(0.85, 1.12));
        torso.setColorAt(i, col);
        // head + helm
        p.set(px, gy + 1.62, pz); m.compose(p, q, s); heads.setMatrixAt(i, m);
        p.set(px, gy + 1.86, pz); m.compose(p, q, s); helms.setMatrixAt(i, m);
        // spear
        p.set(px + Math.cos(face) * 0.34, gy + 1.45, pz - Math.sin(face) * 0.34);
        e.set(R(-0.06, 0.06), face, R(-0.05, 0.05)); q.setFromEuler(e);
        m.compose(p, q, s); spears.setMatrixAt(i, m);
        // shield
        p.set(px + Math.cos(face) * 0.3, gy + 1.08, pz); e.set(Math.PI / 2, 0, face + Math.PI / 2, 'YXZ'); q.setFromEuler(e);
        m.compose(p, q, s); shields.setMatrixAt(i, m);
        e.set(0, face, 0);
        i++;
      }
      for (const im of [torso, heads, helms, spears, shields]) { im.instanceMatrix.needsUpdate = true; im.frustumCulled = false; this.aoExclude.push(im); }
      if (torso.instanceColor) torso.instanceColor.needsUpdate = true;
      g.add(torso, heads, helms, spears, shields);
      // standards
      const poleMat = new THREE.MeshStandardMaterial({ color: 0x3d2a1c, roughness: 0.7 });
      for (let f = 0; f < 3; f++) {
        const fx = ox + (side === 'a' ? 1.5 : -1.5) * (f + 1), fz = oz + (f - 1) * 9;
        const gy = terrainHeight(fx, fz);
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 7.5, 6), poleMat);
        pole.position.set(fx, gy + 3.75, fz); g.add(pole);
        const flagMat = new THREE.MeshBasicMaterial({ color: side === 'a' ? 0xffb23a : 0xd9382a, side: THREE.DoubleSide });
        const flag = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 1.8, 6, 3), flagMat);
        const fp = flag.geometry.attributes.position;
        for (let k = 0; k < fp.count; k++) { const xx = fp.getX(k); fp.setZ(k, Math.sin(xx * 1.6 + f) * 0.35); }
        flag.position.set(fx + Math.cos(face) * 1.6, gy + 6.3, fz); flag.rotation.y = -face;
        g.add(flag);
      }
      this.scene.add(g);
    };
    mk('a'); mk('b');
  }

  // ---------------------------------------------------------------- motes + mist + birds
  _initMotes() {
    const N = this.quality === 'low' ? 350 : 800;
    const pos = new Float32Array(N * 3), seed = new Float32Array(N), size = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      pos[i * 3] = R(-34, 34); pos[i * 3 + 1] = R(0.3, 3.4); pos[i * 3 + 2] = R(-34, 34);
      seed[i] = R(0, 100); size[i] = R(0.5, 1.7);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    this.motesMat = new THREE.ShaderMaterial({
      uniforms: { uTime: this.uTime, uCam: { value: new THREE.Vector3() }, uSunColor: { value: new THREE.Color(1.0, 0.72, 0.4) } },
      vertexShader: /* glsl */`
        uniform float uTime; uniform vec3 uCam; attribute float aSeed; attribute float aSize; varying float vA;
        void main(){
          vec3 p = position;
          p.x += sin(uTime * 0.25 + aSeed * 6.0) * 2.2 + uTime * 0.25;
          p.y += sin(uTime * 0.5 + aSeed * 3.0) * 0.6 + uTime * 0.05;
          p.z += cos(uTime * 0.21 + aSeed * 5.0) * 2.2 + uTime * 0.12;
          // wrap around the camera
          p.xz = mod(p.xz - uCam.xz + 34.0, 68.0) - 34.0 + uCam.xz;
          vec4 mv = viewMatrix * vec4(p, 1.0);
          gl_PointSize = clamp(aSize * 30.0 / -mv.z, 1.0, 5.5);
          vA = (0.35 + 0.65 * sin(uTime * 1.3 + aSeed * 9.0) * 0.5 + 0.325) * smoothstep(60.0, 15.0, -mv.z);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */`
        uniform vec3 uSunColor; varying float vA;
        void main(){ float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.0, d); gl_FragColor = vec4(uSunColor * a * vA * 0.9, 1.0); }
      `,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    this.motes = new THREE.Points(geo, this.motesMat);
    this.motes.frustumCulled = false;
    this.scene.add(this.motes);
  }

  _initMist() {
    const tex = makeSoftTexture();
    const mat = new THREE.SpriteMaterial({ map: tex, color: 0xffc68f, transparent: true, opacity: 0.10, blending: THREE.AdditiveBlending, depthWrite: false });
    this.mists = [];
    for (let i = 0; i < 12; i++) {
      const s = new THREE.Sprite(mat);
      const a = R(0, Math.PI * 2), d = R(14, 40);
      const x = Math.cos(a) * d, z = Math.sin(a) * d;
      s.position.set(x, terrainHeight(x, z) + R(0.6, 1.6), z);
      s.scale.set(R(12, 24), R(2.5, 5), 1);
      s.userData = { x, z, ph: R(0, 10), sp: R(0.05, 0.15) };
      this.scene.add(s); this.mists.push(s);
    }
  }

  _initBirds() {
    this.birds = [];
    const mat = new THREE.MeshBasicMaterial({ color: 0x4a3a2e, side: THREE.DoubleSide });
    // gull-wing silhouette in the horizontal plane (left wing, +X = tip)
    const wingGeo = new THREE.BufferGeometry();
    wingGeo.setAttribute('position', new THREE.Float32BufferAttribute([
      0, 0, 0.16, 0.55, 0.05, 0.0, 0.0, 0, -0.22,
      0.55, 0.05, 0.0, 1.15, 0.16, -0.34, 0.42, 0.02, -0.16,
    ], 3));
    wingGeo.computeVertexNormals();
    for (let i = 0; i < 6; i++) {
      const g = new THREE.Group();
      const wl = new THREE.Mesh(wingGeo, mat); wl.scale.x = -1; g.add(wl);
      const wr = new THREE.Mesh(wingGeo, mat); g.add(wr);
      const r = R(36, 72), h = R(25, 42), sp = R(0.05, 0.1) * (i % 2 ? 1 : -1), ph = R(0, 6);
      g.scale.setScalar(R(0.85, 1.4));
      g.userData = { r, h, sp, ph, wl, wr, flap: R(5, 8) };
      this.scene.add(g); this.birds.push(g);
    }
  }

  // ---------------------------------------------------------------- update
  update(time, dt, camera) {
    this.uTime.value = time;
    if (camera) {
      this._camPos.value.copy(camera.position);
      this.motesMat.uniforms.uCam.value.copy(camera.position);
    }
    if (this.fireLight) this.fireLight.intensity = 50 + Math.sin(time * 11) * 9 + Math.sin(time * 23.7) * 5;
    // embers
    const em = this._embers;
    if (em) {
      const a = em.geo.attributes.position, al = em.geo.attributes.aAlpha;
      for (let i = 0; i < em.n; i++) {
        const e = em.phased[i];
        const t = (time * e.sp + e.off) % 1;
        a.setXYZ(i, e.x + Math.sin(time * 1.7 + e.sw + t * 4) * 0.5 + t * 0.9, 3.1 + t * 5.5, e.z + Math.cos(time * 1.3 + e.sw) * 0.4 + t * 0.4);
        al.setX(i, Math.sin(t * Math.PI) * (1 - t * 0.4));
      }
      a.needsUpdate = true; al.needsUpdate = true;
    }
    // birds
    for (const b of this.birds) {
      const u = b.userData; const a = u.ph + time * u.sp;
      b.position.set(Math.cos(a) * u.r, u.h + Math.sin(time * 0.7 + u.ph) * 1.5, Math.sin(a) * u.r);
      b.rotation.y = -a + (u.sp > 0 ? Math.PI : 0);
      const flap = Math.sin(time * u.flap + u.ph) * 0.55;
      u.wl.rotation.z = -flap; u.wr.rotation.z = flap;
    }
    // ground mist drift
    if (this.mists) for (const m of this.mists) {
      const u = m.userData;
      m.position.x = u.x + Math.sin(time * u.sp + u.ph) * 6;
      m.position.z = u.z + Math.cos(time * u.sp * 0.8 + u.ph) * 6;
    }
  }
}
