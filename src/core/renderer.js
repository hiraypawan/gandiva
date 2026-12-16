// AAA-style WebGL2 renderer pipeline for Gandiva.
// WebGLRenderer (linear HDR scene) + EffectComposer:
//   RenderPass -> GTAOPass (low-res contact AO) -> UnrealBloomPass ->
//   CinematicPass (film grade, vignette, grain, CA, sharpen, damage/flash
//   pulses, ACES tone mapping + sRGB output).
// A shared low-resolution planar reflection (rendered from layer 2 objects:
// sky, mountains, canopies, temple, Karna, elephants, banners…) feeds the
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

const CinematicShader = {
  name: 'CinematicShader',
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uVignette: { value: 0.38 },
    uGrain: { value: 0.018 },
    uChroma: { value: 0.0009 },
    uDamage: { value: 0 },
    uFlashColor: { value: new THREE.Color(1, 1, 1) },
    uFlash: { value: 0 },
    uSlow: { value: 0 },
    uSat: { value: 0.94 },
    uContrast: { value: 1.07 },
    uWarm: { value: 0.20 },
    uExposure: { value: 1.0 },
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
    uniform float uTime, uVignette, uGrain, uChroma, uDamage, uFlash, uSlow, uSat, uContrast, uWarm, uExposure;
    uniform vec3 uFlashColor;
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

      // radial chromatic aberration (stronger in slow-mo / on damage)
      float ca = uChroma * (1.0 + uSlow * 5.0 + uDamage * 3.0) * (0.4 + r2 * 4.0);
      vec2 dir = c * ca;
      vec3 col;
      col.r = texture2D(tDiffuse, uv + dir).r;
      col.g = texture2D(tDiffuse, uv).g;
      col.b = texture2D(tDiffuse, uv - dir).b;

      // unsharp mask — restores fine leaf/fabric/stone micro detail after bloom
      vec3 blur = (sampleScene(uv + vec2(uTexel.x, 0.0)) + sampleScene(uv - vec2(uTexel.x, 0.0))
                 + sampleScene(uv + vec2(0.0, uTexel.y)) + sampleScene(uv - vec2(0.0, uTexel.y))) * 0.25;
      col += (col - blur) * 0.34;

      // filmic split toning: cool teal shadows, golden highlights
      float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      vec3 shadowTint = vec3(0.93, 0.98, 1.07);
      vec3 highTint = vec3(1.06, 1.005, 0.925);
      col *= mix(shadowTint, highTint, smoothstep(0.02, 0.62, lum));
      col = mix(vec3(lum), col, uSat);
      col = (col - 0.18) * uContrast + 0.18;
      col *= mix(vec3(1.0), vec3(1.035, 1.0, 0.955), uWarm);

      // gentle S-curve toe in shadows for depth
      col = max(col, 0.0);
      col = mix(col, col * col * (3.0 - 2.0 * col), 0.12);

      // slow-motion cool wash
      col = mix(col, vec3(dot(col, vec3(0.3, 0.59, 0.11))) * vec3(0.82, 0.95, 1.18), uSlow * 0.55);

      // vignette
      float v = smoothstep(0.82, 0.18, sqrt(r2));
      col *= mix(1.0 - uVignette, 1.0, v);

      // damage: red pulsing edge vignette
      float edge = smoothstep(0.1, 0.55, r2);
      col = mix(col, vec3(0.95, 0.06, 0.03) + col * 0.25, uDamage * edge * 0.85);
      col = mix(col, col * vec3(1.0, 0.82, 0.82), uDamage * 0.35);

      // full-screen flash
      col += uFlashColor * uFlash;

      // film grain
      float g = hash(uv * vec2(1920.0, 1080.0) + fract(uTime) * 100.0) - 0.5;
      col += g * uGrain * 0.5;

      // tone map (ACES filmic) + sRGB encode
      col = acesFilmic(max(col, 0.0));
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
    const quality = options.quality || 'high';

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      powerPreference: 'high-performance',
      stencil: false,
      alpha: false,
    });
    this.quality = quality;
    this.maxDpr = quality === 'low' ? 1 : (options.maxDpr ?? 1.25);
    this.dpr = Math.min(window.devicePixelRatio || 1, this.maxDpr);
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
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
    this._shakeEuler = new THREE.Euler();
    this._resize = () => this._onResize();

    // dynamic resolution state
    this.renderScale = 1;
    this.minRenderScale = quality === 'low' ? 0.7 : (options.minRenderScale ?? 0.6);
    this.dynamicResolution = options.dynamicResolution !== false && quality !== 'low';
    this._perfEma = 16.7;
    this._perfLast = 0;
    this._perfTimer = 0;
    this._scaleCooldown = 0;
    this._goodChecks = 0;
    this._scaleCeiling = 1;
    this._upscaleProbe = 0;
    this._qualityTier = 0;
    this._tierUpChecks = 0;
    this.perf = { ms: 16.7, fps: 60, scale: 1, tier: 0 };
    if (options.initialRenderScale) this.renderScale = options.initialRenderScale;

    this._aoExclude = [];
    this.gtaoScale = options.gtaoScale ?? 0.5;

    this._initMirror();
    this._initComposer();
    this.renderer.setSize(this.width, this.height, false);
    this._onResize();
    window.addEventListener('resize', this._resize);
  }

  // ------------------------------------------------------------ planar mirror
  _initMirror() {
    const rt = new THREE.WebGLRenderTarget(512, 320, {
      type: THREE.HalfFloatType,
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
      enabled: true,
      valid: false,
      textureMatrix: new THREE.Matrix4(),
      maxWidth: 720,
    };
  }

  _initComposer() {
    const rt = new THREE.WebGLRenderTarget(2, 2, {
      type: THREE.HalfFloatType,
      samples: this.options.samples ?? 2,
    });
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.setPixelRatio(this.dpr);
    this.renderPass = new RenderPass(new THREE.Scene(), this.camera);
    this.composer.addPass(this.renderPass);

    // --- contact ambient occlusion (low-resolution, grass/flowers excluded)
    this.useGTAO = this.options.gtao !== false;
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

    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(this.width, this.height), 0.24, 0.5, 1.08);
    this.composer.addPass(this.bloomPass);

    this.cinematicPass = new ShaderPass(CinematicShader);
    this.composer.addPass(this.cinematicPass);
    this.outputPass = this.cinematicPass; // backwards-compatible alias
  }

  setScene(scene) {
    this.scene = scene;
    this.renderPass.scene = scene;
    this.renderPass.camera = this.camera;
    if (this.gtaoPass) this.gtaoPass.scene = scene;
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
    if (!ok) { this.renderer.shadowMap.needsUpdate = true; return; }

    // lights must be visible from the mirror camera's layer
    scene.traverse((o) => {
      if (o.isLight && !o.layers.test(m.cam.layers)) o.layers.enable(MIRROR_LAYER);
    });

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
    const dpr = Math.min(window.devicePixelRatio || 1, this.maxDpr) * this.renderScale;
    this.dpr = dpr;
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(this.width, this.height, false);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(this.width, this.height);
    const u = this.cinematicPass.uniforms;
    u.uTexel.value.set(1 / Math.max(1, this.width * dpr), 1 / Math.max(1, this.height * dpr));
    // mirror render target (half resolution, capped)
    const rw = this.width * dpr, rh = this.height * dpr;
    const ms = this.mirror.scale ?? 0.55;
    const mw = Math.max(2, Math.min(this.mirror.maxWidth, Math.round(rw * ms)));
    const mh = Math.max(2, Math.round(mw * (rh / Math.max(1, rw))));
    if (this.mirror.rt.width !== mw || this.mirror.rt.height !== mh) this.mirror.rt.setSize(mw, mh);
  }

  _onResize() {
    this.width = Math.max(1, window.innerWidth);
    this.height = Math.max(1, window.innerHeight);
    this.camera.aspect = this.width / this.height;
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

  // ------------------------------------------------------------ adaptive resolution + quality tiers
  /** Step between quality tiers without changing the art direction:
   *  tier 0 = full (GTAO + full mirror), tier 1 = GTAO off + slightly lighter
   *  mirror, tier 2 = lighter mirror still. Bloom/cinematic/mirror always stay. */
  _setQualityTier(t) {
    t = Math.max(0, Math.min(2, t | 0));
    if (t === this._qualityTier) return;
    this._qualityTier = t;
    if (this.gtaoPass) this.gtaoPass.enabled = t === 0 && this.useGTAO;
    this.mirror.scale = t >= 2 ? 0.42 : (t === 1 ? 0.5 : 0.55);
    this.mirror.maxWidth = t >= 2 ? 512 : 720;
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
    if (this._perfTimer < 400 || this._scaleCooldown > 0) return;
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
    // average lands at or above 60.
    if (this._perfEma > 17.6) {
      if (this.renderScale > this.minRenderScale + 0.001) {
        // step internal resolution down first — least visible change
        const k = Math.min(0.18, 0.05 + (this._perfEma - 15.0) / 45);
        const next = Math.max(this.minRenderScale, Math.round((this.renderScale - k) * 25) / 25);
        if (next < this.renderScale) {
          this.setRenderScale(next);
          this._scaleCooldown = 320;
          this._goodChecks = 0;
          this._tierUpChecks = 0;
        }
      } else if (this._qualityTier < 2) {
        // already at minimum resolution — shed the next most expensive feature
        this._setQualityTier(this._qualityTier + 1);
        this._scaleCooldown = 900;
        this._goodChecks = 0;
        this._tierUpChecks = 0;
      }
    } else if (this._perfEma < 15.9) {
      // comfortable headroom (>63 fps EMA): claw quality back gradually
      if (this.renderScale < this._scaleCeiling - 0.001) {
        this._goodChecks++;
        if (this._goodChecks >= 3) {
          const next = Math.min(this._scaleCeiling, Math.round((this.renderScale + 0.04) * 25) / 25);
          this._upscaleProbe = now;
          this._goodChecks = 0;
          this.setRenderScale(next);
          this._scaleCooldown = 700;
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

  render(scene, camera, time, dt = 1 / 60) {
    if (scene && scene !== this.renderPass.scene) {
      this.renderPass.scene = scene;
      this.renderPass.camera = camera || this.camera;
      if (this.gtaoPass) this.gtaoPass.scene = scene;
    }
    const cam = camera || this.camera;

    // decay pulses
    this.trauma = Math.max(0, this.trauma - dt * 1.5);
    this.damage = Math.max(0, this.damage - dt * 1.25);
    this.flashAmt = Math.max(0, this.flashAmt - dt * 2.6);
    this.slow = Math.max(0, this.slow - dt * 1.2);

    // apply trauma-based camera rotation shake (restored after render)
    const s = this.trauma * this.trauma;
    const savedQuat = cam.quaternion.clone();
    if (s > 0.0001) {
      this._shakeEuler.set(
        s * 0.035 * (Math.sin(time * 67.0) + Math.sin(time * 41.3) * 0.6),
        s * 0.035 * (Math.cos(time * 59.0) + Math.sin(time * 47.7) * 0.5),
        s * 0.05 * Math.sin(time * 73.0 + 1.3)
      );
      const q = new THREE.Quaternion().setFromEuler(this._shakeEuler);
      cam.quaternion.multiply(q);
    }

    const u = this.cinematicPass.uniforms;
    u.uTime.value = time;
    u.uDamage.value = this.damage;
    u.uFlash.value = this.flashAmt;
    u.uFlashColor.value.copy(this.flashColor);
    u.uSlow.value = this.slow;
    u.uExposure.value = this.renderer.toneMappingExposure;

    // Shadow maps render once per frame, inside the mirror pass (before any
    // material samples them), so the composer's RenderPass reuses them.
    this.renderer.shadowMap.needsUpdate = true;

    // 1) shared planar reflection (half-res, only mirror-layer objects)
    this._renderMirror(scene || this.renderPass.scene, cam);

    // 2) beauty chain
    this.composer.render(dt);

    cam.quaternion.copy(savedQuat);
    this._updateAdaptiveResolution(dt);
  }

  dispose() {
    window.removeEventListener('resize', this._resize);
    this.composer?.dispose?.();
    this.mirror?.rt?.dispose?.();
    this.renderer?.dispose?.();
  }
}
