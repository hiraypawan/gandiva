// AAA-style WebGL2 renderer pipeline for the battle arena.
// WebGLRenderer (linear HDR scene) + EffectComposer:
//   RenderPass -> GTAOPass (low-res contact AO) -> UnrealBloomPass ->
//   CinematicPass (film grade, vignette, grain, CA, sharpen, damage/flash
//   pulses, ACES tone mapping + sRGB output).
// A shared low-resolution planar reflection (rendered from layer 2 objects:
// sky, mountains, canopies, temple, boss, elephants, banners…) feeds the
// puddles/wet-mud materials without the cost of full-scene SSR.
// Dynamic resolution keeps the frame rate smooth on integrated GPUs without
// permanently lowering visual fidelity.

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

export const MIRROR_LAYER = 2;
const MIRROR_PLANE_Y = 0.035;

// Device-scaled presets. Every step keeps the same art direction; only the
// cost changes. GTAO is opt-in on strong discrete GPUs, MSAA off on large
// screens, reflection target capped, shadow map refreshed at 30 Hz on mid
// hardware.
const QUALITY_PRESETS = {
  low: {
    // phones/tablets: crisp output via the pixel budget below (maxDpr 2.0 +
    // 1.4 MP cap), FXAA instead of MSAA, leaner mirror/bloom/shadow cadence
    maxDpr: 2.0, samples: 0, gtao: false,
    mirror: true, mirrorScale: 0.28, mirrorMaxW: 360, mirrorEvery: 3,
    shadowEvery: 2, bloomScale: 0.42, initialScale: 0.9, minScale: 0.55,
  },
  medium: {
    maxDpr: 1.25, samples: 2, gtao: false,
    mirror: true, mirrorScale: 0.34, mirrorMaxW: 420, mirrorEvery: 2,
    shadowEvery: 2, bloomScale: 0.5, initialScale: 0.92, minScale: 0.72,
  },
  high: {
    maxDpr: 2.0, samples: 4, gtao: true,
    mirror: true, mirrorScale: 0.42, mirrorMaxW: 512, mirrorEvery: 1,
    shadowEvery: 1, bloomScale: 0.5, initialScale: 1.0, minScale: 0.82,
  },
};

const CinematicShader = {
  name: 'CinematicShader',
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uVignette: { value: 0.22 },
    uGrain: { value: 0.006 },
    uChroma: { value: 0.00012 },
    uDamage: { value: 0 },
    uFlashColor: { value: new THREE.Color(1, 1, 1) },
    uFlash: { value: 0 },
    uSlow: { value: 0 },
    uBlur: { value: 0 },
    uDark: { value: 0 },
    uHaze: { value: 0 },
    uCA: { value: 0 },
    uTint: { value: new THREE.Color(1, 1, 1) },
    uTintAmt: { value: 0 },
    uSat: { value: 0.95 },
    uContrast: { value: 1.05 },
    uWarm: { value: 0.10 },
    uExposure: { value: 1.0 },
    uSharpen: { value: 0.10 },
    uAA: { value: 0 },
    uTexel: { value: new THREE.Vector2(1 / 1280, 1 / 720) },
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform float uTime, uVignette, uGrain, uChroma, uDamage, uFlash, uSlow, uSat, uContrast, uWarm, uExposure, uSharpen, uAA, uBlur, uDark, uHaze, uCA, uTintAmt;
    uniform vec3 uFlashColor, uTint;
    uniform vec2 uTexel;
    varying vec2 vUv;

    float hash(vec2 p) {
      p = fract(p * vec2(123.34, 456.21));
      p += dot(p, p + 45.32);
      return fract(p.x * p.y);
    }

    vec3 sampleScene(vec2 uv) {
      return texture2D(tDiffuse, uv).rgb;
    }

    float lumaOf(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }

    // --- three.js ACES Filmic + sRGB OETF (folded in from OutputPass) ---
    vec3 rrtOdtFit(vec3 v) {
      vec3 a = v * (v + 0.0245786) - 0.000090537;
      vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081;
      return a / b;
    }
    vec3 acesFilmic(vec3 color) {
      const mat3 inMat = mat3(
        vec3(0.59719, 0.07600, 0.02840),
        vec3(0.35458, 0.90834, 0.13383),
        vec3(0.04823, 0.01566, 0.83777));
      const mat3 outMat = mat3(
        vec3( 1.60475, -0.10208, -0.00327),
        vec3(-0.53108,  1.10813, -0.07276),
        vec3(-0.07367, -0.00605,  1.07602));
      color *= uExposure / 0.6;
      color = inMat * color;
      color = rrtOdtFit(color);
      color = outMat * color;
      return clamp(color, 0.0, 1.0);
    }
    vec3 srgbOetf(vec3 c) {
      return mix(pow(c, vec3(0.41666)) * 1.055 - 0.055, c * 12.92, vec3(lessThanEqual(c, vec3(0.0031308))));
    }

    void main() {
      vec2 uv = vUv;
      vec2 c = uv - 0.5;
      float r2 = dot(c, c);

      // heat-haze wobble (Agneyastra / flame columns): ripples the upper half
      if (uHaze > 0.001) {
        float hw = sin(uv.y * 52.0 + uTime * 9.0) + 0.6 * sin(uv.y * 21.0 - uTime * 6.3 + uv.x * 12.0);
        uv.x += hw * 0.0024 * uHaze * (0.35 + r2 * 3.0);
        uv.y += sin(uv.x * 37.0 + uTime * 7.4) * 0.0012 * uHaze * (0.35 + r2 * 3.0);
      }

      // radial chromatic aberration (stronger in slow-mo / on damage / per-astra spikes)
      float ca = uChroma * (1.0 + uSlow * 2.0 + uDamage * 2.5 + uCA * 9.0) * (0.4 + r2 * 4.0);
      vec2 dir = c * ca;
      vec3 col;
      col.r = texture2D(tDiffuse, uv + dir).r;
      col.g = texture2D(tDiffuse, uv).g;
      col.b = texture2D(tDiffuse, uv - dir).b;

      // light unsharp mask — keeps leaf/fabric/stone detail without halos
      vec3 blur = (sampleScene(uv + vec2(uTexel.x, 0.0)) + sampleScene(uv - vec2(uTexel.x, 0.0))
                 + sampleScene(uv + vec2(0.0, uTexel.y)) + sampleScene(uv - vec2(0.0, uTexel.y))) * 0.25;
      col += clamp(col - blur, vec3(-0.25), vec3(0.25)) * uSharpen;

      // Pashupatastra draw: soft radial blur around the edges of the view
      if (uBlur > 0.001) {
        vec3 acc = col; float wsum = 1.0;
        float rr = uBlur * (0.35 + r2 * 5.0);
        for (int i = 0; i < 8; i++) {
          float a = float(i) * 0.7853982;
          vec2 o = vec2(cos(a), sin(a)) * rr;
          acc += sampleScene(uv + o) * 0.5 + sampleScene(uv + o * 1.7) * 0.35;
          wsum += 0.85;
        }
        col = mix(col, acc / wsum, clamp(uBlur * 9.0, 0.0, 0.85));
      }
      // heavy sky darkness (sky black hole): dims everything evenly
      col *= 1.0 - uDark * 0.72;

      // gentle colour grade: neutral shadows, slightly warm highlights
      float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      vec3 shadowTint = vec3(0.965, 0.985, 1.035);
      vec3 highTint = vec3(1.025, 1.005, 0.965);
      col *= mix(shadowTint, highTint, smoothstep(0.02, 0.58, lum));
      col = mix(vec3(lum), col, uSat);
      col = (col - 0.18) * uContrast + 0.18;
      col *= mix(vec3(1.0), vec3(1.018, 1.0, 0.978), uWarm);

      // per-astra colour grade pulse (fire orange, water blue, void purple…)
      if (uTintAmt > 0.001) col = mix(col, col * uTint + uTint * 0.035 * uTintAmt, clamp(uTintAmt, 0.0, 0.75));

      // slow-motion: light cool tint only, keep colour and contrast
      col = mix(col, vec3(dot(col, vec3(0.3, 0.59, 0.11))) * vec3(0.94, 0.98, 1.06), uSlow * 0.20);

      // vignette
      float v = smoothstep(0.82, 0.18, sqrt(r2));
      col *= mix(1.0 - uVignette, 1.0, v);

      // damage: red pulsing edge vignette
      float edge = smoothstep(0.1, 0.55, r2);
      col = mix(col, vec3(0.95, 0.06, 0.03) + col * 0.25, uDamage * edge * 0.85);
      col = mix(col, col * vec3(1.0, 0.82, 0.82), uDamage * 0.35);

      // full-screen flash
      col += uFlashColor * uFlash;

      // FXAA (used when MSAA is off): luma-driven edge smoothing on the linear image
      if (uAA > 0.001) {
        vec3 sN = sampleScene(uv + vec2(0.0, uTexel.y));
        vec3 sS = sampleScene(uv - vec2(0.0, uTexel.y));
        vec3 sE = sampleScene(uv + vec2(uTexel.x, 0.0));
        vec3 sW = sampleScene(uv - vec2(uTexel.x, 0.0));
        float lM = lumaOf(col), lN = lumaOf(sN), lS = lumaOf(sS), lE = lumaOf(sE), lW = lumaOf(sW);
        float lMin = min(lM, min(min(lN, lS), min(lE, lW)));
        float lMax = max(lM, max(max(lN, lS), max(lE, lW)));
        if (lMax - lMin > 0.06 * lMax + 0.015) {
          vec2 dir = vec2(-((lN + lS) - 2.0 * lM), ((lE + lW) - 2.0 * lM));
          float dirReduce = max((lN + lS + lE + lW) * 0.03125, 0.00625);
          float rcp = 1.0 / (min(abs(dir.x), abs(dir.y)) + dirReduce);
          dir = clamp(dir * rcp, vec2(-6.0), vec2(6.0)) * uTexel;
          vec3 rgbA = 0.5 * (sampleScene(uv + dir * (1.0 / 3.0 - 0.5)) + sampleScene(uv + dir * (2.0 / 3.0 - 0.5)));
          vec3 rgbB = rgbA * 0.5 + 0.25 * (sampleScene(uv + dir * -0.5) + sampleScene(uv + dir * 0.5));
          float lB = lumaOf(rgbB);
          col = (lB < lMin || lB > lMax) ? rgbA : rgbB;
        }
      }

      // film grain
      float g = hash(uv * vec2(1920.0, 1080.0) + fract(uTime) * 100.0) - 0.5;
      col += g * uGrain * 0.5;

      // tone map (ACES filmic) + sRGB encode
      col = acesFilmic(max(col, 0.0));
      // subtle S-curve for depth — must stay in [0,1] (never on HDR values,
      // which would drive bright pixels negative and clamp them to black)
      col = mix(col, col * col * (3.0 - 2.0 * col), 0.06);
      col = srgbOetf(col);

      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

const _mirrorCamPos = new THREE.Vector3();
const _mirrorRot = new THREE.Matrix4();
const _mirrorLook = new THREE.Vector3();
const _mirrorTarget = new THREE.Vector3();
const _mirrorUp = new THREE.Vector3();
const _mirrorView = new THREE.Vector3();
const _mirrorPlane = new THREE.Plane();
const _mirrorClip = new THREE.Vector4();
const _mirrorQ = new THREE.Vector4();
const _mirrorNormal = new THREE.Vector3(0, 1, 0);
const _mirrorPoint = new THREE.Vector3();
const _mirrorBias = new THREE.Matrix4().set(
  0.5, 0.0, 0.0, 0.5,
  0.0, 0.5, 0.0, 0.5,
  0.0, 0.0, 0.5, 0.5,
  0.0, 0.0, 0.0, 1.0
);

export class Renderer {
  constructor(canvas, options = {}) {
    this.canvas = canvas;
    this.options = options;
    let quality = options.quality || 'auto';
    let manualQuality = false;
    // manual override: ?quality=low|medium|high in the URL, or a saved choice
    try {
      const qs = new URLSearchParams(window.location.search).get('quality');
      const saved = qs || window.localStorage?.getItem('astra_quality');
      if (saved && saved !== 'auto') { quality = saved; manualQuality = true; }
    } catch { /* private mode: ignore */ }
    this.autoQuality = (options.quality ?? 'auto') === 'auto' && !manualQuality;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      powerPreference: 'high-performance',
      stencil: false,
      alpha: false,
    });
    if (quality === 'auto') quality = this._detectQuality();
    if (!QUALITY_PRESETS[quality]) quality = 'medium';
    this.quality = quality;
    const preset = QUALITY_PRESETS[quality];
    this.preset = preset;
    // Pixel budget: HiDPI up to the tier's DPR, capped so 4K screens stay fast.
    // Sharpness is kept at native scale thanks to this cap + the resolution floor.
    this.pixelBudget = quality === 'low' ? 1.4e6 : quality === 'medium' ? 2.6e6 : 4.6e6;
    this.maxDpr = Math.min(options.maxDpr ?? preset.maxDpr, preset.maxDpr);
    // HDR half-float targets where supported; safe 8-bit fallback on GPUs
    // without float colour buffers (older Android devices)
    this.rtType = this._hdrSupported() ? THREE.HalfFloatType : THREE.UnsignedByteType;
    // iOS / Android can kill the GL context when the app is backgrounded
    this.contextLost = false;
    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.contextLost = true;
      window.dispatchEvent(new CustomEvent('webgl-lost'));
    });
    this.canvas.addEventListener('webglcontextrestored', () => {
      this.contextLost = false;
      window.location.reload();
    });
    this.dpr = Math.min(window.devicePixelRatio || 1, this.maxDpr, Math.max(0.5, this._dprCap()));
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.shadowMap.enabled = true;
    // r187 removed PCFSoftShadowMap; PCFShadowMap is the supported soft-ish filter
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    // accumulate draw stats across every pass of a frame (HUD stats overlay)
    this.renderer.info.autoReset = false;
    // Shadow maps are refreshed once per frame by the beauty pass; auxiliary
    // passes (planar mirror, GTAO normal/depth) reuse them instead of
    // re-rasterising every caster two more times.
    this.renderer.shadowMap.autoUpdate = false;
    // Tone mapping + sRGB encoding happen inside CinematicPass (single fullscreen pass).
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setClearColor(0x0a0806, 1);

    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.camera = new THREE.PerspectiveCamera(70, this.width / this.height, 0.06, 1700);
    this.camera.layers.enable(MIRROR_LAYER);

    // screen-shake / pulse state
    this.trauma = 0;
    this.damage = 0;
    this.flashAmt = 0;
    this.flashColor = new THREE.Color(1, 1, 1);
    this.slow = 0;
    this.blur = 0;
    this.dark = 0;
    this.gradeAmt = 0;
    this.gradeHaze = 0;
    this.gradeCA = 0;
    this.gradeTint = new THREE.Color(1, 1, 1);
    this._shakeEuler = new THREE.Euler();
    this._resize = () => this._requestResize();
    this._touchDevice = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
    this._resizeTimer = 0;
    this._resizeRaf = 0;

    // dynamic resolution state
    this.renderScale = options.initialRenderScale ?? preset.initialScale;
    this.minRenderScale = options.minRenderScale ?? preset.minScale;
    this.dynamicResolution = options.dynamicResolution !== false;
    this.shadowEvery = options.shadowEvery ?? preset.shadowEvery;
    this._frame = 0;
    this._lightsCached = false;
    this._mirrorLights = [];
    this.bloomScale = options.bloomScale ?? preset.bloomScale;
    this._savedQuat = new THREE.Quaternion();
    this._shakeQuat = new THREE.Quaternion();
    this._perfEma = 16.7;
    this._perfLast = 0;
    this._perfTimer = 0;
    this._scaleCooldown = 0;
    this._heavyT = 0;
    this._goodChecks = 0;
    this._scaleCeiling = 1;
    this._upscaleProbe = 0;
    this._qualityTier = 0;
    this._tierUpChecks = 0;
    this._promoteT = 0;
    this._demoteT = 0;
    this.perf = { ms: 16.7, fps: 60, scale: 1, tier: 0 };
    if (options.initialRenderScale) this.renderScale = options.initialRenderScale;

    this._aoExclude = [];
    this.gtaoScale = options.gtaoScale ?? 0.5;

    this._initMirror();
    this._initComposer();
    this.renderer.setSize(this.width, this.height, false);
    this._onResize();
    window.addEventListener('resize', this._resize, { passive: true });
    window.addEventListener('orientationchange', this._resize, { passive: true });
    // mobile Safari / Chrome: the visual viewport changes when the URL bar slides
    window.visualViewport?.addEventListener('resize', this._resize, { passive: true });
  }

  /** Does this GPU support rendering to half-float color targets? */
  _hdrSupported() {
    try {
      const ext = this.renderer.extensions;
      return !!(ext.has('EXT_color_buffer_half_float') || ext.has('EXT_color_buffer_float'));
    } catch { return false; }
  }

  /** HiDPI factor allowed by the tier's pixel budget (native sharpness without 4K blowups). */
  _dprCap() {
    const px = Math.max(1, window.innerWidth * window.innerHeight);
    return Math.sqrt(this.pixelBudget / px);
  }

  /** Pick a starting quality from the GPU string and screen size. */
  _detectQuality() {
    // iOS (iPhone/iPad): Safari reports a generic "Apple GPU" string, so detect
    // the platform directly. The low tier + pixel budget keeps Retina crisp
    // while staying smooth.
    try {
      const ua = navigator.userAgent || '';
      const iOS = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && (navigator.maxTouchPoints || 0) > 1);
      if (iOS) return 'low';
    } catch { /* ignore */ }
    let name = '';
    try {
      const gl = this.renderer.getContext();
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      name = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER) || '');
    } catch { /* ignore */ }
    this.gpuName = name;
    const s = name.toLowerCase();
    if (/swiftshader|llvmpipe|software|basic render|microsoft basic/.test(s)) return 'low';
    if (/mali|adreno|powervr|videocore/.test(s)) return 'low';
    // weak or phone-class CPUs and small memory budgets start low and climb if they can
    const cores = navigator.hardwareConcurrency || 8;
    const mem = navigator.deviceMemory ?? 8; // GB, only reported by Chromium
    const touchFirst = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
    if (touchFirst || cores <= 2 || mem <= 2) return 'low';
    if (/intel/.test(s)) {
      // older UHD/HD parts: low; Iris / Arc can hold medium
      return /(uhd|hd)\s*graphics/.test(s) && !/iris|arc/.test(s) ? 'low' : (cores <= 4 || mem <= 4 ? 'low' : 'medium');
    }
    if (cores <= 4 || mem <= 4) return 'medium';
    return 'high';
  }

  // ------------------------------------------------------------ planar mirror
  _initMirror() {
    const rt = new THREE.WebGLRenderTarget(448, 280, {
      type: this.rtType || THREE.HalfFloatType,
      depthBuffer: true,
      stencilBuffer: false,
      samples: 0,
    });
    rt.texture.minFilter = THREE.LinearFilter;
    rt.texture.magFilter = THREE.LinearFilter;
    rt.texture.generateMipmaps = false;
    const cam = new THREE.PerspectiveCamera();
    cam.layers.set(MIRROR_LAYER);
    this.mirror = {
      rt,
      cam,
      planeY: MIRROR_PLANE_Y,
      enabled: this.preset.mirror,
      valid: false,
      textureMatrix: new THREE.Matrix4(),
      scale: this.preset.mirrorScale,
      maxWidth: this.preset.mirrorMaxW,
      every: this.preset.mirrorEvery,
    };
  }

  _initComposer() {
    // MSAA on the composer target (WebGL2 multisampled half-float):
    // high = 4x under 2.8 MP, 2x up to 4.2 MP, none above;
    // medium = 2x under 2.1 MP; low = none. Anything without MSAA gets FXAA
    // in the final pass (uniform uAA), so edges are always antialiased.
    const dpr = Math.min(window.devicePixelRatio || 1, this.maxDpr, Math.max(0.5, this._dprCap()));
    const px = window.innerWidth * window.innerHeight * dpr * dpr;
    let samples = this.options.samples ?? this.preset.samples;
    if (px > 4.2e6) samples = 0;
    else if (this.quality === 'high' && px > 2.8e6) samples = Math.min(2, samples);
    else if (this.quality === 'medium' && px > 2.1e6) samples = 0;
    this.aaSamples = samples;
    const rt = new THREE.WebGLRenderTarget(2, 2, {
      type: this.rtType || THREE.HalfFloatType,
      samples,
    });
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.setPixelRatio(this.dpr);
    this.renderPass = new RenderPass(new THREE.Scene(), this.camera);
    this.composer.addPass(this.renderPass);

    // --- contact ambient occlusion (opt-in on strong GPUs; it redraws the
    // whole scene depth+normal, so it is the first feature to drop)
    this.useGTAO = (this.options.gtao ?? this.preset.gtao) === true && this.options.gtao !== false;
    if (this.useGTAO) {
      try {
        this.gtaoPass = new GTAOPass(this.renderPass.scene, this.camera, this.width, this.height);
        this.gtaoPass.output = GTAOPass.OUTPUT.Default;
        this.gtaoPass.blendIntensity = 0.85;
        this.gtaoPass.updateGtaoMaterial({
          radius: 0.48, distanceExponent: 1.55, thickness: 1.4, scale: 1.0,
          samples: 6, distanceFallOff: 1.0, screenSpaceRadius: false,
        });
        this.gtaoPass.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 4, radiusExponent: 1, rings: 1, samples: 6 });

        // Render the AO buffers at a fraction of the beauty resolution — AO is
        // low frequency, so this is visually indistinguishable and much cheaper.
        const gtao = this.gtaoPass;
        const origSetSize = gtao.setSize.bind(gtao);
        gtao.setSize = (w, h) => {
          const sw = Math.max(2, Math.round(w * this.gtaoScale));
          const sh = Math.max(2, Math.round(h * this.gtaoScale));
          origSetSize(sw, sh);
        };
        this._origGtaoVisibility = gtao._overrideVisibility.bind(gtao);
        gtao._overrideVisibility = () => {
          this._origGtaoVisibility();
          const cache = gtao._visibilityCache;
          for (let i = 0; i < this._aoExclude.length; i++) {
            const o = this._aoExclude[i];
            if (o && o.visible) { o.visible = false; cache.push(o); }
          }
        };
        this.composer.addPass(this.gtaoPass);
      } catch (e) {
        console.warn('GTAO unavailable', e);
        this.useGTAO = false;
      }
    }

    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(this.width, this.height), 0.17, 0.50, 1.30);
    // Bloom is low-frequency glow: run its mip chain at half resolution.
    const bloomSetSize = this.bloomPass.setSize.bind(this.bloomPass);
    this.bloomPass.setSize = (w, h) => {
      bloomSetSize(Math.max(2, Math.round(w * this.bloomScale)), Math.max(2, Math.round(h * this.bloomScale)));
      if (this.bloomPass.resolution) this.bloomPass.resolution.set(Math.max(2, Math.round(w * this.bloomScale)), Math.max(2, Math.round(h * this.bloomScale)));
    };
    this.composer.addPass(this.bloomPass);

    this.cinematicPass = new ShaderPass(CinematicShader);
    this.cinematicPass.uniforms.uAA.value = samples > 0 ? 0 : 1;
    this.composer.addPass(this.cinematicPass);
    this.outputPass = this.cinematicPass; // backwards-compatible alias
  }

  setScene(scene) {
    this.scene = scene;
    this.renderPass.scene = scene;
    this.renderPass.camera = this.camera;
    if (this.gtaoPass) this.gtaoPass.scene = scene;
    this._lightsCached = false;
  }

  /** Heavy objects (grass, flowers, particles) excluded from the GTAO normal/depth pass. */
  setAOExclude(list = []) {
    this._aoExclude = list.filter(Boolean);
  }

  /** Kept for API compatibility — reflections are handled by the shared planar mirror. */
  setReflective() {}

  /** Mark an object (and its subtree) as visible in the planar reflection. */
  markMirror(object) {
    if (!object) return object;
    object.traverse?.((o) => o.layers.enable(MIRROR_LAYER));
    return object;
  }

  _reflectCamera(camera) {
    const m = this.mirror;
    const reflCam = m.cam;
    const planeY = m.planeY;
    _mirrorPoint.set(0, planeY, 0);
    camera.updateMatrixWorld();
    _mirrorCamPos.setFromMatrixPosition(camera.matrixWorld);
    if (_mirrorCamPos.y <= planeY + 0.02) return false;

    // mirrored camera position
    _mirrorView.copy(_mirrorPoint).sub(_mirrorCamPos);
    _mirrorView.reflect(_mirrorNormal).negate().add(_mirrorPoint);

    // mirrored look-at target
    _mirrorRot.extractRotation(camera.matrixWorld);
    _mirrorLook.set(0, 0, -1).applyMatrix4(_mirrorRot).add(_mirrorCamPos);
    _mirrorTarget.copy(_mirrorPoint).sub(_mirrorLook);
    _mirrorTarget.reflect(_mirrorNormal).negate().add(_mirrorPoint);

    // mirrored up vector
    _mirrorUp.set(0, 1, 0).applyMatrix4(_mirrorRot).reflect(_mirrorNormal);

    reflCam.position.copy(_mirrorView);
    reflCam.up.copy(_mirrorUp);
    reflCam.lookAt(_mirrorTarget);
    reflCam.near = camera.near;
    reflCam.far = camera.far;
    reflCam.updateMatrixWorld();
    reflCam.matrixWorldInverse.copy(reflCam.matrixWorld).invert();
    reflCam.projectionMatrix.copy(camera.projectionMatrix);
    // mirror the horizontal projection offset
    reflCam.projectionMatrix.elements[8] *= -1;
    reflCam.projectionMatrix.elements[12] *= -1;

    // texture matrix: world position -> reflection UV
    m.textureMatrix.copy(_mirrorBias);
    m.textureMatrix.multiply(reflCam.projectionMatrix);
    m.textureMatrix.multiply(reflCam.matrixWorldInverse);

    // oblique near-plane clipping at the mirror plane
    _mirrorPlane.setFromNormalAndCoplanarPoint(_mirrorNormal, _mirrorPoint);
    _mirrorPlane.applyMatrix4(reflCam.matrixWorldInverse);
    _mirrorClip.set(_mirrorPlane.normal.x, _mirrorPlane.normal.y, _mirrorPlane.normal.z, _mirrorPlane.constant);
    const pm = reflCam.projectionMatrix;
    _mirrorQ.x = (Math.sign(_mirrorClip.x) + pm.elements[8]) / pm.elements[0];
    _mirrorQ.y = (Math.sign(_mirrorClip.y) + pm.elements[9]) / pm.elements[5];
    _mirrorQ.z = -1.0;
    _mirrorQ.w = (1.0 + pm.elements[10]) / pm.elements[14];
    _mirrorClip.multiplyScalar(2.0 / _mirrorClip.dot(_mirrorQ));
    pm.elements[2] = _mirrorClip.x;
    pm.elements[6] = _mirrorClip.y;
    pm.elements[10] = _mirrorClip.z + 1.0 - 0.003;
    pm.elements[14] = _mirrorClip.w;
    reflCam.projectionMatrixInverse.copy(pm).invert();
    return true;
  }

  _renderMirror(scene, camera) {
    const m = this.mirror;
    if (!m || !m.enabled) { if (m) m.valid = false; return; }
    const ok = this._reflectCamera(camera);
    m.valid = ok;
    if (!ok) return;

    // lights must be visible from the mirror camera's layer. Cache the list
    // once instead of walking the whole scene graph every frame.
    if (!this._lightsCached || this._frame % 300 === 0) {
      this._mirrorLights.length = 0;
      scene.traverse((o) => {
        if (!o.isLight) return;
        if (!o.layers.test(m.cam.layers)) o.layers.enable(MIRROR_LAYER);
        this._mirrorLights.push(o);
      });
      this._lightsCached = true;
    }

    const r = this.renderer;
    const prevRT = r.getRenderTarget();
    const prevShadowAuto = r.shadowMap.autoUpdate;
    const prevXr = r.xr.enabled;
    r.xr.enabled = false;
    r.shadowMap.autoUpdate = false;
    r.setRenderTarget(m.rt);
    r.state.buffers.depth.setMask(true);
    if (r.autoClear === false) r.clear();
    r.render(scene, m.cam);
    r.xr.enabled = prevXr;
    r.shadowMap.autoUpdate = prevShadowAuto;
    r.setRenderTarget(prevRT);
  }

  // ------------------------------------------------------------ sizing
  _applySize() {
    const dpr = Math.min(window.devicePixelRatio || 1, this.maxDpr, Math.max(0.5, this._dprCap())) * this.renderScale;
    this.dpr = dpr;
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(this.width, this.height, false);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(this.width, this.height);
    const u = this.cinematicPass.uniforms;
    u.uTexel.value.set(1 / Math.max(1, this.width * dpr), 1 / Math.max(1, this.height * dpr));
    // mirror render target (fraction of beauty resolution, capped)
    const rw = this.width * dpr, rh = this.height * dpr;
    const ms = this.mirror.scale ?? 0.35;
    const mw = Math.max(2, Math.min(this.mirror.maxWidth, Math.round(rw * ms)));
    const mh = Math.max(2, Math.round(mw * (rh / Math.max(1, rw))));
    if (this.mirror.rt.width !== mw || this.mirror.rt.height !== mh) this.mirror.rt.setSize(mw, mh);
  }

  /** Coalesce resize events: mobile URL-bar slides fire dozens of resizes and
   *  reallocating every render target each time causes hitches. Desktop resizes
   *  on the next animation frame; phones debounce and ignore small height-only
   *  jitter until it settles. */
  _requestResize() {
    if (this._touchDevice) {
      if (this._resizeTimer) return;
      this._resizeTimer = setTimeout(() => { this._resizeTimer = 0; this._onResize(); }, 110);
      return;
    }
    if (this._resizeRaf) return;
    this._resizeRaf = requestAnimationFrame(() => { this._resizeRaf = 0; this._onResize(); });
  }

  _onResize() {
    const w = Math.max(1, Math.round(window.visualViewport?.width || window.innerWidth));
    const h = Math.max(1, Math.round(window.visualViewport?.height || window.innerHeight));
    // ignore no-op resizes (address bar bounce, keyboard closed with same size)
    if (w === this.width && h === this.height) return;
    const dw = Math.abs(w - this.width), dh = Math.abs(h - this.height);
    // height-only change on a phone (URL bar / soft keyboard): ignore; the CSS
    // canvas fills the viewport and resizing the GL buffers here causes hitches
    if (this._touchDevice && dw === 0 && dh < 140) return;
    this.width = w;
    this.height = h;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this._applySize();
  }

  /** Manually set the internal resolution scale (0.4 .. 1.0). */
  setRenderScale(scale) {
    const s = Math.min(1, Math.max(0.4, scale));
    if (Math.abs(s - this.renderScale) < 0.005) return;
    this.renderScale = s;
    this._applySize();
  }

  // ------------------------------------------------------------ impulses
  addShake(amount) { this.trauma = Math.min(1.4, this.trauma + amount); }
  pulseDamage(v = 1) { this.damage = Math.min(1.2, this.damage + v); }
  pulseFlash(color, amount = 0.4) {
    this.flashColor.set(color);
    this.flashAmt = Math.min(1.2, this.flashAmt + amount);
  }
  setSlow(v) { this.slow = Math.max(this.slow, v); }
  /** Screen-space vision state: blur 0..1 (draw aim), dark 0..1 (black hole sky). */
  setVision(blur = 0, dark = 0) { this.blur = blur; this.dark = dark; }

  /** Mark a heavy-FX window (big astra bursts, open black holes): shadows and
   *  the planar mirror drop to a slower cadence so the frame budget holds. */
  pulseHeavy(seconds = 1.0) { this._heavyT = Math.max(this._heavyT, seconds); }

  /** Per-astra colour grade pulse: tinted grade, heat haze and CA spike, all decaying. */
  pulseGrade(tint, amount = 0.25, haze = 0, ca = 0) {
    this.gradeTint.set(tint);
    this.gradeAmt = Math.min(0.65, this.gradeAmt + amount);
    this.gradeHaze = Math.min(1, this.gradeHaze + haze);
    this.gradeCA = Math.min(1, this.gradeCA + ca);
  }

  /** Switch quality preset at runtime (low | medium | high). Manual choices
   *  are remembered; automatic promotions/demotions keep the live scale. */
  applyQualityPreset(name, remember = true) {
    const key = QUALITY_PRESETS[name] ? name : 'medium';
    const preset = QUALITY_PRESETS[key];
    const prevScale = this.renderScale;
    this.quality = key;
    this.preset = preset;
    this.pixelBudget = key === 'low' ? 1.4e6 : key === 'medium' ? 2.6e6 : 4.6e6;
    this.maxDpr = preset.maxDpr;
    this.minRenderScale = preset.minScale;
    this.bloomScale = preset.bloomScale;
    this.shadowEvery = preset.shadowEvery;
    this.mirror.enabled = preset.mirror;
    this.mirror.scale = preset.mirrorScale;
    this.mirror.maxWidth = preset.mirrorMaxW;
    this.mirror.every = preset.mirrorEvery;
    this.useGTAO = !!preset.gtao && !!this.gtaoPass;
    this._qualityTier = -1;
    this._setQualityTier(0);
    if (remember) this.autoQuality = false;
    // auto steps keep the current resolution so the picture does not pop
    const targetScale = remember ? preset.initialScale : Math.max(preset.minScale, Math.min(1, prevScale));
    this.renderScale = Math.max(0.4, Math.min(1, targetScale));
    this._applySize();
    this._scaleCeiling = 1;
    this._goodChecks = 0;
    this._upscaleProbe = 0;
    this._promoteT = 0;
    this._demoteT = 0;
    this._scaleCooldown = 1200;
    if (remember) {
      try { window.localStorage?.setItem('astra_quality', key); } catch { /* ignore */ }
    }
    return key;
  }

  // ------------------------------------------------------------ adaptive resolution + quality tiers
  /** Step between quality tiers without changing the art direction:
   *  0 = full, 1 = GTAO off + lighter mirror, 2 = mirror at 30 Hz/384px,
   *  3 = mirror off + lighter shadows. Bloom and the cinematic grade stay. */
  _setQualityTier(t) {
    t = Math.max(0, Math.min(3, t | 0));
    if (t === this._qualityTier) return;
    this._qualityTier = t;
    if (this.gtaoPass) this.gtaoPass.enabled = t === 0 && this.useGTAO;
    const base = this.preset.mirrorScale, baseMax = this.preset.mirrorMaxW;
    this.mirror.enabled = this.preset.mirror && t < 3;
    if (t === 0) { this.mirror.scale = base; this.mirror.maxWidth = baseMax; this.mirror.every = this.preset.mirrorEvery; }
    else if (t === 1) { this.mirror.scale = base * 0.8; this.mirror.maxWidth = Math.min(baseMax, 400); this.mirror.every = Math.max(2, this.preset.mirrorEvery); }
    else { this.mirror.scale = base * 0.7; this.mirror.maxWidth = 384; this.mirror.every = 3; }
    this.shadowEvery = t >= 3 ? Math.max(4, this.preset.shadowEvery) : t >= 2 ? Math.max(3, this.preset.shadowEvery) : this.preset.shadowEvery;
    // bloom is the most expensive fullscreen pass: shrink its buffer as the PC struggles
    const bloomBase = this.options.bloomScale ?? this.preset.bloomScale;
    this.bloomScale = t >= 3 ? bloomBase * 0.55 : t >= 2 ? bloomBase * 0.75 : bloomBase;
    // at the heaviest tier drop the bloom chain entirely (5 blur passes saved)
    if (this.bloomPass) this.bloomPass.enabled = t < 3;
    this.perf.tier = t;
    this._applySize();
    this.options.onQualityTier?.(t);
  }

  _updateAdaptiveResolution(rawMs) {
    if (!this.dynamicResolution) {
      this._perfLast = performance.now();
      return;
    }
    const now = performance.now();
    const frameMs = this._perfLast ? Math.min(150, now - this._perfLast) : rawMs * 1000;
    this._perfLast = now;
    // ignore huge hitches (tab throttling / GC) so they don't poison the average
    const sample = frameMs > 90 ? 90 : frameMs;
    this._perfEma = this._perfEma * 0.9 + sample * 0.1;
    this._perfTimer += frameMs;
    this._scaleCooldown -= frameMs;
    this.perf.ms = this._perfEma;
    this.perf.fps = 1000 / Math.max(0.01, this._perfEma);
    this.perf.scale = this.renderScale;
    this.perf.tier = this._qualityTier;
    if (this.autoQuality) this._autoQualityStep(frameMs);
    if (this._perfTimer < 220 || this._scaleCooldown > 0) return;
    this._perfTimer = 0;

    if (this._upscaleProbe > 0 && now - this._upscaleProbe < 1400) {
      if (this._perfEma > 18.8) {
        // that resolution step was too ambitious — cap just below it
        this._scaleCeiling = Math.max(this.minRenderScale, this.renderScale - 0.04);
        this._upscaleProbe = 0;
        this._goodChecks = 0;
        this.setRenderScale(this._scaleCeiling);
        this._scaleCooldown = 700;
      }
      return;
    }
    this._upscaleProbe = 0;

    // Frame budget: 16.6ms = 60fps. Keep headroom (~17.0ms trigger) so the
    // average lands at or above 60. If the PC is far off the budget (below
    // ~40 fps), cut harder and skip the cool-down so the next second is smooth.
    const rough = this._perfEma > 25.0;
    const severe = this._perfEma > 36.0; // under ~28 fps: act immediately
    if (this._perfEma > 18.0) {
      // Clarity first: shed features (GTAO, mirror rate, bloom size, shadow
      // rate) before touching the render resolution. Resolution only steps
      // down once the tier is at its cheapest and never below the tier floor.
      if (this._qualityTier < 3) {
        this._setQualityTier(Math.min(3, this._qualityTier + (severe ? 2 : 1)));
        this._scaleCooldown = severe ? 100 : rough ? 180 : 900;
        this._goodChecks = 0;
        this._tierUpChecks = 0;
      } else if (this.renderScale > this.minRenderScale + 0.001) {
        const k = severe ? 0.15 : rough ? Math.min(0.1, 0.05 + (this._perfEma - 16.0) / 90) : Math.min(0.08, 0.03 + (this._perfEma - 16.0) / 120);
        const next = Math.max(this.minRenderScale, Math.round((this.renderScale - k) * 25) / 25);
        if (next < this.renderScale) {
          this.setRenderScale(next);
          this._scaleCooldown = severe ? 60 : rough ? 90 : 300;
          this._goodChecks = 0;
          this._tierUpChecks = 0;
        }
      }
    } else if (this._perfEma < 15.2) {
      // comfortable headroom (>63 fps EMA): claw quality back gradually;
      // on a very fast PC (>83 fps) the climb is quicker so full detail returns sooner
      const easy = this._perfEma < 12.0;
      if (this.renderScale < this._scaleCeiling - 0.001) {
        this._goodChecks++;
        if (this._goodChecks >= (easy ? 2 : 3)) {
          const next = Math.min(this._scaleCeiling, Math.round((this.renderScale + (easy ? 0.07 : 0.04)) * 25) / 25);
          this._upscaleProbe = now;
          this._goodChecks = 0;
          this.setRenderScale(next);
          this._scaleCooldown = easy ? 520 : 700;
        }
      } else if (this._qualityTier > 0) {
        this._goodChecks++;
        if (this._goodChecks >= 5) {
          this._setQualityTier(this._qualityTier - 1);
          this._goodChecks = 0;
          this._scaleCooldown = 900;
        }
      } else {
        this._goodChecks = 0;
      }
    } else {
      this._goodChecks = 0;
    }
  }

  /** In auto quality, move the preset itself when the device clearly has
   *  headroom (a flagship phone climbs low -> medium -> high) or is clearly
   *  struggling (drops back a step). Big hysteresis so it never thrashes. */
  _autoQualityStep(frameMs) {
    const order = ['low', 'medium', 'high'];
    const idx = order.indexOf(this.quality);
    if (idx < 0) return;
    const atTop = this._qualityTier === 0 && this.renderScale >= this._scaleCeiling - 0.011;
    const atBottom = this._qualityTier === 3 && this.renderScale <= this.minRenderScale + 0.011;
    if (this._perfEma < 14.6 && atTop && idx < order.length - 1 && this._scaleCooldown <= 0) {
      this._promoteT += frameMs / 1000;
      if (this._promoteT >= 5.0) {
        this._promoteT = 0; this._demoteT = 0;
        this.applyQualityPreset(order[idx + 1], false);
      }
    } else {
      this._promoteT = Math.max(0, this._promoteT - frameMs / 2500);
    }
    if (this._perfEma > 27.0 && atBottom && idx > 0) {
      this._demoteT += frameMs / 1000;
      if (this._demoteT >= 2.5) {
        this._demoteT = 0; this._promoteT = 0;
        this.applyQualityPreset(order[idx - 1], false);
      }
    } else {
      this._demoteT = Math.max(0, this._demoteT - frameMs / 2500);
    }
  }

  render(scene, camera, time, dt = 1 / 60) {
    if (this.contextLost) return;
    this.renderer.info.reset();
    if (scene && scene !== this.renderPass.scene) {
      this.renderPass.scene = scene;
      this.renderPass.camera = camera || this.camera;
      if (this.gtaoPass) this.gtaoPass.scene = scene;
    }
    const cam = camera || this.camera;

    // Adaptive resolution runs BEFORE drawing: changing the scale resizes the
    // canvas, which clears it, so it must never happen after the frame is drawn.
    this._updateAdaptiveResolution(dt);

    // decay pulses
    this.trauma = Math.max(0, this.trauma - dt * 1.5);
    this._heavyT = Math.max(0, this._heavyT - dt);
    this.damage = Math.max(0, this.damage - dt * 1.25);
    this.flashAmt = Math.max(0, this.flashAmt - dt * 2.6);
    this.slow = Math.max(0, this.slow - dt * 1.2);

    // apply trauma-based camera rotation shake (restored after render)
    // amplitude is cut to 5% of the original for a stable, non-nauseating frame
    this._frame++;
    const s = this.trauma * this.trauma * 0.05;
    this._savedQuat.copy(cam.quaternion);
    if (s > 0.0001) {
      this._shakeEuler.set(
        s * 0.035 * (Math.sin(time * 67.0) + Math.sin(time * 41.3) * 0.6),
        s * 0.035 * (Math.cos(time * 59.0) + Math.sin(time * 47.7) * 0.5),
        s * 0.05 * Math.sin(time * 73.0 + 1.3)
      );
      this._shakeQuat.setFromEuler(this._shakeEuler);
      cam.quaternion.multiply(this._shakeQuat);
    }

    const u = this.cinematicPass.uniforms;
    u.uTime.value = time;
    u.uDamage.value = this.damage;
    u.uFlash.value = this.flashAmt;
    u.uFlashColor.value.copy(this.flashColor);
    // decay the per-astra grade pulse on real dt
    const gk = Math.exp(-dt * 3.4);
    this.gradeAmt *= gk; this.gradeHaze *= gk; this.gradeCA *= gk;
    if (this.gradeAmt < 0.002) this.gradeAmt = 0;
    if (this.gradeHaze < 0.002) this.gradeHaze = 0;
    if (this.gradeCA < 0.002) this.gradeCA = 0;
    u.uSlow.value = this.slow;
    u.uBlur.value = this.blur;
    u.uDark.value = this.dark;
    u.uHaze.value = this.gradeHaze;
    u.uCA.value = this.gradeCA;
    u.uTint.value.copy(this.gradeTint);
    u.uTintAmt.value = this.gradeAmt;
    u.uExposure.value = this.renderer.toneMappingExposure;

    // Shadow maps refresh at a fixed cadence (every frame on high, every 2nd
    // or 3rd frame on mid/low hardware) and are reused by all passes.
    // during a heavy-FX window, shadows and the mirror update less often
    const heavy = this._heavyT > 0;
    const shadowEvery = heavy ? Math.max(2, this.shadowEvery) : this.shadowEvery;
    this.renderer.shadowMap.needsUpdate = this._frame <= 2 || (this._frame % shadowEvery) === 0;

    // 1) shared planar reflection (low-res, only mirror-layer objects)
    const m = this.mirror;
    const mirrorEvery = heavy ? Math.max(2, m ? m.every : 2) : (m ? m.every : 1);
    if (m && m.enabled && (mirrorEvery <= 1 || this._frame % mirrorEvery === 0)) {
      this._renderMirror(scene || this.renderPass.scene, cam);
    }

    // 2) beauty chain
    this.composer.render(dt);

    cam.quaternion.copy(this._savedQuat);
  }

  dispose() {
    window.removeEventListener('resize', this._resize);
    window.removeEventListener('orientationchange', this._resize);
    window.visualViewport?.removeEventListener('resize', this._resize);
    clearTimeout(this._resizeTimer);
    if (this._resizeRaf) cancelAnimationFrame(this._resizeRaf);
    this.composer?.dispose?.();
    this.mirror?.rt?.dispose?.();
    this.renderer?.dispose?.();
  }
}
