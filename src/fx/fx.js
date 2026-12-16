// Director of all visual effects: astra bursts, lightning, particle systems,
// screen-space post-processing effects, hit-stop, slow-motion, damage pulses,
// and screen flash colors. Drives the renderer uniforms for cinematic quality.

import * as THREE from 'three';
import { mulberry32, rand, lerp, clamp } from '../core/math.js';

// Surface definitions for impact FX
const SURFACES = {
  ground: {
    name: 'ground',
    color: 0x8b5a2b,
    particles: 'dust',
    sparkCount: 8,
    sparkColor: 0xf0e68c,
    sound: 'hitGround',
    decal: null,
  },
  armor: {
    name: 'armor',
    color: 0xb5a642,
    particles: 'sparks',
    sparkCount: 20,
    sparkColor: 0xffd700,
    sound: 'hitArmor',
    decal: 'impact',
  },
  flesh: {
    name: 'flesh',
    color: 0x8b3a3a,
    particles: 'blood',
    sparkCount: 15,
    sparkColor: 0xff0000,
    sound: 'hitFlesh',
    decal: 'blood',
  },
  stone: {
    name: 'stone',
    color: 0x808080,
    particles: 'dust',
    sparkCount: 10,
    sparkColor: 0xe0e0e0,
    sound: 'hitGround',
    decal: 'scorch',
  },
  cloth: {
    name: 'cloth',
    color: 0xd2691e,
    particles: 'sparks',
    sparkCount: 12,
    sparkColor: 0xff8c00,
    sound: 'hitArmor',
    decal: null,
  },
  water: {
    name: 'water',
    color: 0x4a90e2,
    particles: 'bubbles',
    sparkCount: 5,
    sparkColor: 0x7fb3ff,
    sound: 'hitGround',
    decal: 'ripple',
  },
  fire: {
    name: 'fire',
    color: 0xff4500,
    particles: 'ember',
    sparkCount: 25,
    sparkColor: 0xffd700,
    sound: 'hitGround',
    decal: 'scorch',
  },
};

// GPU particle pool (1400 particles)
class ParticlePool {
  constructor(count = 1400) {
    this.count = count;
    this.positions = new Float32Array(count * 3);
    this.colors = new Float32Array(count * 3);
    this.sizes = new Float32Array(count * 1);
    this.lifetimes = new Float32Array(count * 1);
    this.active = new Uint8Array(count);
    this.age = new Float32Array(count);
    
    // Initialize geometry
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(this.colors, 3));
    geometry.setAttribute('size', new THREE.BufferAttribute(this.sizes, 1));
    geometry.setAttribute('lifetime', new THREE.BufferAttribute(this.lifetimes, 1));
    
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uCameraPos: { value: new THREE.Vector3() },
        uGravity: { value: 50 },
        uWind: { value: new THREE.Vector2(0, 0) },
        uGlobalColor: { value: new THREE.Color(0xffffff) },
        uFade: { value: 1 },
      },
      vertexShader: /* glsl */`
        attribute float size;
        attribute float lifetime;
        varying vec3 vColor;
        uniform float uTime;
        uniform vec3 uCameraPos;
        uniform float uGravity;
        uniform vec2 uWind;
        uniform float uFade;
        
        void main() {
          vColor = color;
          
          // Position update over lifetime
          float t = age / lifetime;
          vec3 pos = position + vec3(uWind.x * t * 0.1, uGravity * t * t * 0.5, uWind.y * t * 0.1);
          
          // Fade out near end
          float fade = smoothstep(0.8, 1.0, t) * uFade;
          
          gl_PointSize = size * (300.0 / (-pos.z - uCameraPos.z)) * fade;
          
          // Clipper for perspective
          gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
        }
      `,
      fragmentShader: /* glsl */`
        varying vec3 vColor;
        void main() {
          float dist = length(gl_PointCoord - vec2(0.5));
          if (dist > 0.5) discard;
          
          // Alpha based on distance
          float alpha = smoothstep(0.5, 0.0, dist);
          
          gl_FragColor = vec4(vColor, alpha * 0.4);
        }
      `,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    
    this.points = new THREE.Points(geometry, this.material);
    this.scene = null; // set later
  }
  
  setScene(scene) {
    this.scene = scene;
    if (this.points) this.scene.add(this.points);
  }
  
  update(time, gravity = 50, wind = { x: 0, y: 0 }) {
    this.material.uniforms.uTime.value = time;
    this.material.uniforms.uGravity.value = gravity;
    this.material.uniforms.uWind.value = wind;
    this.material.uniforms.uFade.value = 1;
  }
  
  explode(position, { count = 100, color = 0xff6b35, gravity = 50, wind = { x: 0, y: 0 }, ttl = 1.5 } = {}) {
    // Fire the pool at given position
    const now = this.material.uniforms.uTime.value;
    
    for (let i = 0; i < this.count; i++) {
      const baseIdx = i * 3;
      
      // Only use inactive particles
      if (this.active[i]) continue;
      this.active[i] = 1;
      
      // Spread around origin
      const spread = rand(0, Math.PI * 2) * (rand(1, 5) / 10);
      const speed = rand(20, 60) / 100;
      
      this.positions[baseIdx] = position.x + Math.cos(spread) * speed;
      this.positions[baseIdx + 1] = position.y;
      this.positions[baseIdx + 2] = position.z + Math.sin(spread) * speed;
      
      // Color
      const c = new THREE.Color(color);
      this.colors[baseIdx] = c.r;
      this.colors[baseIdx + 1] = c.g;
      this.colors[baseIdx + 2] = c.b;
      
      // Size
      this.sizes[i] = 2 + rand(0, 3);
      
      // Lifetime
      this.lifetimes[i] = ttl;
      this.age[i] = 0;
    }
    
    // Update the active count
    const activeCount = Array.from(this.active).filter(v => v === 1).length;
    this.material.uniforms.uFade.value = activeCount > 0 ? 1 : 0;
  }
}

// Lightning system
class Lightning {
  constructor() {
    this.lines = [];
    this.active = false;
  }
  
  strike(points, color = 0xff6b35, width = 0.1) {
    // Clean up old
    this.lines.forEach(l => {
      if (l && l.parent) l.parent.remove(l);
    });
    this.lines = [];
    
    // Create line geometry from points
    const lineGeo = new THREE.BufferGeometry();
    const positions = new Float32Array((points.length - 1) * 2 * 3);
    for (let i = 0; i < points.length - 1; i++) {
      const p1 = points[i];
      const p2 = points[i + 1];
      positions[i * 6 + 0] = p1.x;
      positions[i * 6 + 1] = p1.y;
      positions[i * 6 + 2] = p1.z;
      positions[i * 6 + 3] = p2.x;
      positions[i * 6 + 4] = p2.y;
      positions[i * 6 + 5] = p2.z;
    }
    lineGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    
    const lineMat = new THREE.LineBasicMaterial({
      color: color,
      linewidth: width,
      transparent: true,
      opacity: 0.8,
    });
    
    const line = new THREE.Line(lineGeo, lineMat);
    // Add slight animation offset
    line.userData = { startTime: performance.now() / 1000 };
    this.lines.push(line);
    
    // Add to scene
    if (this.scene) this.scene.add(line);
    
    this.active = true;
    return line;
  }
  
  update(dt) {
    if (!this.active || this.lines.length === 0) return;
    
    const now = performance.now() / 1000;
    
    this.lines.forEach((line, i) => {
      // Fade out after 0.3s
      const age = now - (line.userData?.startTime || now);
      const alpha = Math.max(0, 1 - age * 3);
      line.material.opacity = alpha;
      
      if (alpha <= 0) {
        if (line.parent) line.parent.remove(line);
        this.lines.splice(i, 1);
      }
    });
  }
  
  dispose() {
    this.lines.forEach(l => {
      if (l && l.parent) l.parent.remove(l);
    });
    this.lines = [];
  }
}

// Main FX Director class
export class FXDirector {
  constructor(options = {}) {
    this.scene = options.scene;
    this.renderer = options.renderer;
    this.camera = options.camera;
    this.audio = options.audio;
    
    // Particle pool
    this.pool = new ParticlePool(1400);
    this.pool.setScene(this.scene);
    
    // Lightning
    this.lightning = new Lightning();
    this.lightning.scene = this.scene;
    
    // Screen effects
    this.hitStop = 0;
    this.slowMo = 0;
    this.damagePulse = 0;
    this.flashIntensity = 0;
    
    // Screen flash uniform buffer
    this._initScreenFX();
    
    // Active astra effects tracking
    this.activeEffects = [];
    
    console.log('FXDirector initialized');
  }
  
  _initScreenFX() {
    // Create a full-screen quad for post-processing
    const quadGeo = new THREE.PlaneGeometry(2, 2);
    
    // Grade/color grading pass uniforms
    this.gradeUniforms = {
      uTemperature: { value: 0 },
      uTint: { value: new THREE.Color(0xffffff) },
      uContrast: { value: 1.2 },
      uSaturation: { value: 1.1 },
      uGain: { value: 0.95 },
      uLift: { value: new THREE.Color(0x000000) },
      uGamma: { value: new THREE.Color(1, 1, 1) },
      uShadowGain: { value: 1.0 },
      uShadowOffset: { value: -0.02 },
      uHighlightGain: { value: 1.0 },
      uHighlightOffset: { value: 0.0 },
    };
    
    // Simple shader material for screen effects
    this.screenMaterial = new THREE.ShaderMaterial({
      uniforms: {
        ...this.gradeUniforms,
        uHitStop: { value: 0 },
        uSlowMo: { value: 1 },
        uDamagePulse: { value: 0 },
        uFlash: { value: new THREE.Color(0xffffff) },
        uVignette: { value: 0.3 },
      },
      vertexShader: /* glsl */`
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */`
        uniform float uHitStop;
        uniform float uSlowMo;
        uniform float uDamagePulse;
        uniform vec3 uLift;
        uniform vec3 uGamma;
        uniform float uShadowGain;
        uniform float uShadowOffset;
        uniform float uHighlightGain;
        uniform float uHighlightOffset;
        uniform vec3 uFlash;
        uniform float uVignette;
        varying vec2 vUv;
        
        void main() {
          vec2 uv = vUv;
          
          // Vignette
          float vignette = 1.0 - uVignette * length(uv - 0.5) * length(uv - 0.5);
          
          // Base screen pass (would normally sample render target)
          // For now, create procedural color grading effect
          vec3 color = vec3(0.4, 0.35, 0.3); // base tone
          
          // Lift/gamma/gain
          color = mix(uLift, color, uGain);
          color = pow(color, uGamma);
          color = color * uShadowGain + uShadowOffset;
          color = pow(color, vec3(uHighlightGain));
          color = mix(color, vec3(uHighlightOffset), 0.1);
          
          // Temperature tint (warm/cool)
          color = mix(vec3(0.95, 0.98, 1.0), color, uTemperature * 0.02);
          
          // Tint
          color *= uTint;
          
          // Contrast
          float lum = dot(color, vec3(0.2126, 0.7152, 0.0722));
          color = mix(color, vec3(lum), 1.0 - uContrast);
          
          // Saturation
          color = mix(color, vec3(dot(color, vec3(0.3309, 0.6861, 0.1687))), 1.0 - uSaturation);
          
          // Hit stop - freeze frame slightly
          float hitFactor = smoothstep(0.0, 0.1, uHitStop);
          color = mix(color, vec3(0.5), hitFactor * 0.1);
          
          // Slow motion blur effect (simulated by desaturation)
          float slow = 1.0 - uSlowMo * 0.3;
          color = mix(color, vec3(dot(color, vec3(0.3309, 0.6861, 0.1687))), 1.0 - slow);
          
          // Damage pulse - red flash
          float pulse = uDamagePulse;
          color = mix(color, vec3(1, 0.2, 0.2), pulse * 0.5);
          
          // Flash (hit color overlay)
          color = mix(color, uFlash, min(uFlash.r, uFlash.g, uFlash.b) * 0.3);
          
          // Apply vignette
          gl_FragColor = vec4(color * vignette, 1.0);
        }
      `,
    });
    
    this.screenMesh = new THREE.Mesh(quadGeo, this.screenMaterial);
    this.screenMesh.position.z = -1;
    if (this.scene) this.scene.add(this.screenMesh);
  }
  
  // --- Astra burst effect ---
  
  astraBurst(position, astra, opts = {}) {
    const scale = opts.scale || 1;
    const mandala = opts.mandala || false;
    const color = new THREE.Color(astra.color ? `#${astra.color.toString(16).padStart(6, '0')}` : 0xff6b35);
    
    // Core glow
    const coreGeo = new THREE.SphereGeometry(0.5 * scale, 32, 32);
    const coreMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: color },
        uScale: { value: scale },
        uPulse: { value: 1 },
      },
      vertexShader: `
        uniform float uTime;
        uniform vec3 uColor;
        uniform float uScale;
        uniform float uPulse;
        varying vec3 vColor;
        void main() {
          vColor = uColor;
          float pulse = sin(uTime * 4.0) * 0.3 + 0.7;
          float s = uScale * pulse;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position * s, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        varying vec3 vColor;
        void main() {
          float alpha = smoothstep(0.0, 1.0, length(gl_FragCoord.xy / 400.0));
          gl_FragColor = vec4(uColor, alpha * 0.8);
        }
      `,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    
    const core = new THREE.Mesh(coreGeo, coreMat);
    core.position.copy(position);
    this.scene.add(core);
    
    // Mandala overlay if requested
    if (mandala) {
      const mandalaGeo = new THREE.RingGeometry(1 * scale, 2.5 * scale, 32);
      mandalaGeo.rotateX(-Math.PI / 2);
      const mandalaMat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uColor: { value: color },
          uInner: { value: 1.0 },
          uOuter: { value: 0.2 },
        },
        vertexShader: `
          uniform float uTime;
          uniform float uInner;
          uniform float uOuter;
          varying vec3 vColor;
          void main() {
            vColor = uColor;
            float r = length(gl_PointCoord - vec2(0.5));
            float alpha = smoothstep(uOuter, uInner, r) * 0.5;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            gl_FragColor = vec4(vColor, alpha);
          }
        `,
        fragmentShader: `
          uniform vec3 uColor;
          uniform float uInner;
          uniform float uOuter;
          varying vec3 vColor;
          void main() {
            float r = length(gl_PointCoord - vec2(0.5));
            float alpha = smoothstep(uOuter, uInner, r);
            gl_FragColor = vec4(uColor, alpha * 0.6);
          }
        `,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      
      const mandala = new THREE.Mesh(mandalaGeo, mandalaMat);
      mandala.position.copy(position);
      this.scene.add(mandala);
      
      // Animate and clean up
      const start = performance.now() / 1000;
      const animate = () => {
        const now = performance.now() / 1000;
        const age = now - start;
        const t = Math.min(1, age / 1.2);
        
        // Pulse scale
        coreMat.uniforms.uPulse.value = 1 + t * 0.5;
        core.position.scale.set(1 + t * 0.5, 1 + t * 0.5, 1 + t * 0.5);
        
        // Mandala fade
        mandalaMat.uniforms.uInner.value = 1.0 - t;
        mandalaMat.uniforms.uOuter.value = 0.2 + t * 0.8;
        
        if (t < 1) {
          requestAnimationFrame(animate);
        } else {
          this.scene.remove(core);
          this.scene.remove(mandala);
        }
      };
      animate();
    } else {
      // Just core burst - pulse out and fade
      const start = performance.now() / 1000;
      const animate = () => {
        const now = performance.now() / 1000;
        const age = now - start;
        const t = Math.min(1, age / 1.0);
        
        coreMat.uniforms.uPulse.value = 1 + t * 1.5;
        core.position.scale.set(1 + t * 1.5, 1 + t * 1.5, 1 + t * 1.5);
        coreMat.uniforms.uColor.value = new THREE.Color(0xff6b35 * (1 - t));
        
        if (t < 1) {
          requestAnimationFrame(animate);
        } else {
          this.scene.remove(core);
        }
      };
      animate();
    }
    
    // Emit particles from the burst position
    this.pool.explode(position, {
      count: 200 * scale | 0,
      color: color.getHex(),
      gravity: 80 * scale,
      wind: { x: (Math.random() - 0.5) * 20, y: (Math.random() - 0.5) * 10 },
      ttl: 1.2,
    });
    
    // Sound
    this.audio?.sfx?.('astraCast');
    
    // Screen flash
    this.flashIntensity = Math.max(this.flashIntensity, 0.5 * scale);
  }
  
  // --- Lightning ---
  
  lightning(points, astra) {
    this.lightning.strike(points, astra.color ? astra.color : 0xff6b35);
    this.audio?.sfx?.('hitArmor');
  }
  
  // --- Surface impact FX ---
  
  impact(surfaceName, position, arrow = null) {
    const surface = SURFACES[surfaceName] || SURFACES.ground;
    
    // Emit particles
    this.pool.explode(position, {
      count: 60 + Math.random() * 40 | 0,
      color: surface.color,
      gravity: 60 + Math.random() * 30,
      wind: { x: (Math.random() - 0.5) * 10, y: (Math.random() - 0.5) * 10 },
      ttl: 1 + Math.random() * 0.5,
    });
    
    // Sound
    this.audio?.sfx?.(surface.sound);
    
    // Screen shake
    this.camera?.position?.add(new THREE.Vector3(
      (Math.random() - 0.5) * 0.3,
      (Math.random() - 0.5) * 0.3,
      0
    ));
    
    // Hit stop for 50ms
    this.hitStop = Math.max(this.hitStop, 0.05);
  }
  
  // --- Damage taken flash ---
  
  damageTaken() {
    this.damagePulse = Math.max(this.damagePulse, 0.3);
    this.flashIntensity = Math.max(this.flashIntensity, 0.8);
  }
  
  // --- Slow motion ---
  
  setSlowMo(value) {
    this.slowMo = Math.max(this.slowMo, value);
  }
  
  // --- Update per frame ---
  
  update(time) {
    // Update particle pool
    this.pool.update(time);
    
    // Update lightning
    this.lightning.update();
    
    // Update screen material uniforms
    if (this.screenMaterial) {
      // Apply hit stop decay
      if (this.screenMaterial.uniforms.uHitStop.value > 0) {
        this.screenMaterial.uniforms.uHitStop.value = Math.max(
          0, this.screenMaterial.uniforms.uHitStop.value - 0.016
        );
      }
      
      // Slow mo
      this.screenMaterial.uniforms.uSlowMo.value = this.slowMo;
      
      // Damage pulse decay
      if (this.screenMaterial.uniforms.uDamagePulse.value > 0) {
        this.screenMaterial.uniforms.uDamagePulse.value = Math.max(
          0, this.screenMaterial.uniforms.uDamagePulse.value - 0.016
        );
      }
      
      // Flash intensity decay
      if (this.screenMaterial.uniforms.uFlash.value.length > 0) {
        const flash = this.screenMaterial.uniforms.uFlash.value;
        const fade = Math.max(0, 1 - 0.016);
        flash.multiplyScalar(fade);
      }
    }
    
    // Decay hit stop
    this.hitStop = Math.max(0, this.hitStop - 0.016);
    
    // Decay damage pulse
    this.damagePulse = Math.max(0, this.damagePulse - 0.016);
    
    // Decay slow mo
    this.slowMo = Math.max(0, this.slowMo - 0.016);
  }
  
  dispose() {
    this.pool.dispose();
    this.lightning.dispose();
    if (this.screenMesh && this.screenMesh.parent) this.scene.remove(this.screenMesh);
  }
}
