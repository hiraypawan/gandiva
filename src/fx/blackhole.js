// Void rifts in the sky (Brahmastra: one, Brahmashira: five).
// Each rift is a tall dark tear in the storm sky with twin polar jets,
// streaming debris and a pooled light. Deliberately NO disc, photon ring,
// accretion ring, vortex ring or halo sprite — those circular layers were both
// the round "disc" seen in the sky and the heaviest additive overdraw in the
// game. No per-hole PointLight either: adding lights changes the scene's light
// count and forces three.js to recompile every material's shader on cast.

import * as THREE from 'three';

const JET_VERT = /* glsl */`
  varying vec2 vUv;
  void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
const JET_FRAG = /* glsl */`
  uniform float uTime, uAlpha; uniform vec3 uColorA, uColorB;
  varying vec2 vUv;
  void main(){
    float h = clamp(vUv.y, 0.0, 1.0);
    float rim = clamp(1.0 - abs(vUv.x * 2.0 - 1.0), 0.0, 1.0);
    float core = pow(rim, 3.0);
    float pulse = 0.7 + 0.3 * sin(h * 22.0 - uTime * 18.0);
    vec3 col = mix(uColorA, uColorB, core) + vec3(1.0) * core * core;
    float a = core * pulse * pow(1.0 - h, 1.3) * smoothstep(0.0, 0.06, h) * uAlpha;
    gl_FragColor = vec4(col * a * 2.2, a);
  }
`;

const DISC_VERT = /* glsl */`
  varying vec2 vUv;
  void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
const DISC_FRAG = /* glsl */`
  uniform float uTime, uAlpha; uniform vec3 uColorA, uColorB;
  varying vec2 vUv;
  void main(){
    vec2 p = vUv - 0.5;
    float r = length(p) * 2.0;
    float ang = atan(p.y, p.x);
    float band = smoothstep(0.40, 0.52, r) * (1.0 - smoothstep(0.84, 1.0, r));
    float swirl = 0.62 + 0.38 * sin(ang * 4.0 + r * 11.0 - uTime * 5.2);
    float hot = 1.0 - smoothstep(0.50, 0.95, r);
    vec3 col = mix(uColorA, uColorB, clamp(hot * 0.85 + 0.18 * sin(ang * 7.0 - uTime * 3.1), 0.0, 1.0));
    float a = band * swirl * uAlpha;
    gl_FragColor = vec4(col * (0.85 + a), a * 1.15);
  }
`;

const _pv = new THREE.Vector3(); // scratch for streaming particles

export class BlackHoles {
  constructor(scene, { fx, audio, env, destruction } = {}) {
    this.scene = scene;
    this.fx = fx;
    this.audio = audio;
    this.env = env;
    this.destruction = destruction;
    this.holes = [];
    this._dark = 0;
    this._storm = 0;

    // shared geometries / materials (no per-cast allocation)
    // event horizon: a true sphere (perfectly black, opaque)
    this._coreGeo = new THREE.SphereGeometry(1, 26, 18);
    this._coreMat = new THREE.MeshBasicMaterial({ color: 0x000000 });
    // photon ring: razor-thin bright ring that always faces the camera
    this._ringGeo = new THREE.RingGeometry(0.60, 0.70, 52, 1);
    this._ringMat = new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending,
      depthWrite: false, side: THREE.DoubleSide,
    });
    // accretion disc: swirling glowing matter around the horizon
    this._discGeo = new THREE.RingGeometry(1.0, 2.2, 64, 1);
    this._discTemplate = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 }, uAlpha: { value: 1 },
        uColorA: { value: new THREE.Color(0xffb060) }, uColorB: { value: new THREE.Color(0xfff2e0) },
      },
      vertexShader: DISC_VERT, fragmentShader: DISC_FRAG,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    this._jetGeo = new THREE.CylinderGeometry(0.03, 0.28, 5.6, 10, 1, true);
    this._jetGeo.translate(0, 2.8, 0); // grows upward from the rift, flipped for the twin
    this._jetTemplate = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 }, uAlpha: { value: 1 },
        uColorA: { value: new THREE.Color(0x8a5cff) }, uColorB: { value: new THREE.Color(0xfff0ff) },
      },
      vertexShader: JET_VERT, fragmentShader: JET_FRAG,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
  }

  /**
   * Open a rift. opts: { scale, life (hover time before burst), color,
   * onBurst(hole) }. The rift auto-bursts when life reaches 0 unless keepOpen.
   */
  open(pos, { scale = 1, life = 1.1, color = 0xffb060, onBurst = null, keepOpen = false, astraId = 'brahma', quiet = false } = {}) {
    if (this.holes.length >= 8) this.burst(this.holes[0]);
    const g = new THREE.Group();
    const mats = [];
    const addMat = (m) => { mats.push(m); return m; };

    // event horizon: a perfect black sphere that swallows everything behind it
    const core = new THREE.Mesh(this._coreGeo, this._coreMat);
    core.scale.setScalar(0.62);
    core.renderOrder = 3;
    g.add(core);
    // tight dark halo: just enough to kill the bright rim right behind the horizon
    const shroudMat = addMat(new THREE.MeshBasicMaterial({ color: 0x04020a, transparent: true, opacity: 0.5, depthWrite: false }));
    const shroud = new THREE.Mesh(this._coreGeo, shroudMat);
    shroud.scale.setScalar(0.86);
    shroud.renderOrder = 2;
    g.add(shroud);
    // photon ring: thin bright ring of orbiting light, billboarded to the camera
    const ringMat = addMat(this._ringMat.clone());
    ringMat.color.set(color).lerp(new THREE.Color(0xffffff), 0.55);
    const ring = new THREE.Mesh(this._ringGeo, ringMat);
    ring.renderOrder = 4;
    g.add(ring);

    // twin polar jets
    const jetUpMat = addMat(this._jetTemplate.clone());
    jetUpMat.uniforms.uColorA.value.set(color);
    const jetUp = new THREE.Mesh(this._jetGeo, jetUpMat);
    jetUp.rotation.z = 0.16;
    g.add(jetUp);
    const jetDnMat = addMat(this._jetTemplate.clone());
    jetDnMat.uniforms.uColorA.value.set(color);
    const jetDn = new THREE.Mesh(this._jetGeo, jetDnMat);
    jetDn.rotation.x = Math.PI;
    jetDn.rotation.z = 0.16;
    g.add(jetDn);

    // accretion disc: tilted swirling ring of glowing matter
    const discMat = addMat(this._discTemplate.clone());
    discMat.uniforms.uColorA.value.set(color);
    discMat.uniforms.uColorB.value.set(0xfff2e0);
    const disc = new THREE.Mesh(this._discGeo, discMat);
    disc.rotation.x = Math.PI * 0.44;
    disc.rotation.z = 0.2;
    disc.renderOrder = 2;
    g.add(disc);

    // light is borrowed from the fixed FX pool (never adds a new light to the scene)
    this.fx?._acquireLight?.(color, 80 * scale, 44 * scale, pos.x, pos.y, pos.z, life + 0.5);

    g.position.copy(pos);
    g.scale.setScalar(0.01);
    this.scene.add(g);
    const h = {
      g, core, shroud, ring, jetUp, jetDn, disc, mats, astraId, quiet,
      pos: pos.clone(), scale, life, maxLife: life, t: 0,
      color: new THREE.Color(color),
      onBurst, keepOpen, burst: false, seed: Math.random() * 10, eaten: 0,
    };
    // the sky is night for as long as any rift is open
    this.env?.setStars?.(1);
    // horrifying vacuum voice: infrasonic sub, reversed inhale, groans, whispers
    h.sound = this.audio?.attack({
      type: 'vacuum', astra: astraId, position: h.pos, light: !!quiet,
      duration: Math.min(6, life + 0.35), power: astraId === 'brahmashira' ? 1.15 : 0.95,
    });
    this.holes.push(h);
    return h;
  }

  /** Burst one rift in place: big blast FX, then collapse. */
  burst(h) {
    if (!h || h.burst) return;
    h.sound?.stop();
    this.audio?.attack({
      type: 'voidBurst', astra: h.astraId || 'brahma', position: h.pos, light: !!h.quiet,
      power: h.astraId === 'brahmashira' ? 1.3 : 1.0,
      duration: h.astraId === 'brahmashira' ? 3.8 : 2.8,
    });
    h.burst = true;
    h.burstT = 0;
    const p = h.pos;
    const fx = this.fx;
    if (fx) {
      fx.sparkBurst(p, { count: 64, color: h.color.getHex(), speed: 20, size: 1.0, life: 1.2, gravity: 2, spread: 1.3 });
      fx.sparkBurst(p, { count: 30, color: 0xffffff, speed: 28, size: 0.55, life: 0.7, gravity: 0 });
      fx.sparkBurst(p, { count: 24, color: 0x9a5cff, speed: 9, size: 1.2, life: 1.5, gravity: -1, up: 0.4 });
      fx.pulseRing(new THREE.Vector3(p.x, 0.12, p.z), 11 * h.scale, h.color.getHex(), 0.75, 0.1);
      fx.flash(0xffffff, 0.5);
      fx.flash(h.color.getHex(), 0.35);
      fx.shake(1.1 * Math.min(1.6, h.scale));
      fx.slowMoPulse(0.4, 0.32);
    }
    try { h.onBurst?.(h); } catch { /* listener error must not break FX */ }
  }

  update(dt, time) {
    let dark = 0, storm = 0;
    let vr = 0, vx = 0, vy = 16, vz = 0, vs = 0;
    const nHoles = Math.max(1, this.holes.length);
    for (let i = this.holes.length - 1; i >= 0; i--) {
      const h = this.holes[i];
      h.t += dt;
      h.sound?.move(h.pos);
      let s, fade = 1;
      if (!h.burst) {
        // grow in with a violent wobble, hover, then auto burst
        const k = Math.min(1, h.t / 0.55);
        const e = 1 - Math.pow(1 - k, 3);
        s = (0.15 + 0.85 * e) * h.scale * (1 + 0.035 * Math.sin(time * 23 + h.seed));
        if (h.t >= h.life && !h.keepOpen) this.burst(h);
        dark = Math.max(dark, Math.min(1, h.t / 0.4) * (0.78 + 0.22 * h.scale));
        storm = Math.max(storm, Math.min(1, h.t / 0.45));
        // vacuum pull: vegetation bends in, dust and rocks lift off, time drags
        const pk = Math.min(1, h.t / 0.35) * (0.85 + 0.15 * Math.sin(time * 9 + h.seed));
        const pr = 30 * h.scale;
        if (pk * h.scale > vs) { vs = pk * h.scale; vx = h.pos.x; vy = h.pos.y; vz = h.pos.z; vr = pr; }
        // No slow-motion while a rift hovers: refreshing slow-mo every frame
        // stretched the whole cast to 5+ seconds and made the game feel like it
        // was lagging. Only the burst itself gets a brief slow beat (in burst()).
        // debris and torn matter spiral in (only while the rift is open)
        const d = this.destruction;
        if (d?.suck && !h.burst) {
          h.eaten += d.suck(h.pos.x, h.pos.y, h.pos.z, pr, dt, h.scale);
        }
        // dust, leaves and grass lift off the field and stream upward into the rift
        if (Math.random() < dt * 30 / nHoles) {
          const a = Math.random() * Math.PI * 2, rr = Math.sqrt(Math.random()) * pr * 0.85;
          const green = Math.random() < 0.45;
          _pv.set(h.pos.x + Math.cos(a) * rr, 0.35 + Math.random() * 0.9, h.pos.z + Math.sin(a) * rr);
          if (this.env?.isFreshGround?.(_pv.x, _pv.z)) this.fx?.dustBurst?.(_pv, {
            count: 1, color: green ? (Math.random() < 0.5 ? 0x4e9a34 : 0x77b24a) : 0x8a7a5c,
            speed: 1.1, size: green ? 0.55 : 0.95, life: 1.5, up: 4.6, gravity: -3.4, spread: 0.7,
          });
        }
      } else {
        h.burstT += dt;
        // the grip lets go at the burst: swallowed matter drops back and rains down
        const bstr = Math.max(0, 1 - h.burstT / 0.12) * 0.35 * h.scale;
        if (bstr > vs) { vs = bstr; vx = h.pos.x; vy = h.pos.y; vz = h.pos.z; vr = 26 * h.scale; }
        // crush to a point, with one white-hot swell just before it vanishes
        const k = Math.min(1, h.burstT / 0.38);
        s = h.scale * (1 - k) * (1 + 0.8 * Math.sin(k * Math.PI));
        fade = Math.max(0, 1 - k);
        dark = Math.max(dark, Math.max(0, 1 - h.burstT / 0.9) * 0.72);
        if (k >= 1) {
          this.scene.remove(h.g);
          for (const m of h.mats) m.dispose();
          this.holes.splice(i, 1);
          continue;
        }
      }
      if (h.follow) h.pos.lerp(h.follow, Math.min(1, dt * 6));
      h.g.position.copy(h.pos);
      h.g.scale.setScalar(Math.max(0.01, s));
      // the horizon breathes, the photon ring flickers, the disc spins
      h.core.scale.setScalar(0.62 * (1 + 0.018 * Math.sin(time * 17 + h.seed)));
      h.shroud.scale.setScalar(0.88 * (1 + 0.03 * Math.sin(time * 11 + h.seed)));
      h.shroud.material.opacity = 0.5 * fade;
      if (h.ring) {
        const cam = this.fx?.camera;
        if (cam) h.ring.quaternion.copy(cam.quaternion);
        h.ring.scale.setScalar(1 + 0.05 * Math.sin(time * 13 + h.seed));
        h.ring.material.opacity = (0.5 + 0.25 * Math.sin(time * 17 + h.seed) + 0.15 * Math.sin(time * 31 + h.seed)) * fade;
      }
      if (h.disc) {
        h.disc.rotation.z += dt * 2.4;
        h.disc.rotation.x = Math.PI * 0.44 + 0.10 * Math.sin(h.t * 2.2 + h.seed);
        h.disc.material.uniforms.uTime.value = time;
        h.disc.material.uniforms.uAlpha.value = fade * (1.0 + 0.15 * Math.sin(time * 7 + h.seed));
      }
      const ja = (0.72 + 0.28 * Math.sin(time * 21 + h.seed)) * fade;
      h.jetUp.material.uniforms.uAlpha.value = ja;
      h.jetDn.material.uniforms.uAlpha.value = ja;
      h.jetUp.material.uniforms.uTime.value = time;
      h.jetDn.material.uniforms.uTime.value = time;
      const js = 1 + 0.22 * Math.sin(time * 9 + h.seed);
      h.jetUp.scale.set(js, 1, js);
      h.jetDn.scale.set(1 + 0.22 * Math.sin(time * 9 + h.seed + 1), 1, 1 + 0.22 * Math.sin(time * 9 + h.seed + 1));
      // matter spiralling in: sparks orbit and get dragged toward the maw
      if (!h.burst && Math.random() < dt * 22 / nHoles) {
        const a = Math.random() * Math.PI * 2;
        const r = (3.2 + Math.random() * 2.0) * h.scale;
        _pv.set(
          h.pos.x + Math.cos(a) * r,
          h.pos.y + (Math.random() - 0.5) * 1.4 * h.scale,
          h.pos.z + Math.sin(a) * r,
        );
        this.fx?.sparkBurst(_pv, { count: 2, color: Math.random() < 0.5 ? h.color.getHex() : 0xc9a0ff, speed: 1.4, size: 0.65, life: 1.1, gravity: 0, up: 0 });
      }
    }
    this._dark = dark;
    this._storm = storm;
    // No rift is open: do NOT touch the sky every frame (other powers own it).
    // Reset the sky exactly once when the last rift has closed.
    if (!this.holes.length) {
      if (this._wasOpen) {
        this._wasOpen = false;
        if (this.env) {
          this.env.setVortex?.(0, 16, 0, 1, 0);
          this.env.setSky?.({ dark: 0, storm: 0, tintAmt: 0, tint: 0xbfd6ee });
          this.env.setStars?.(0);
        }
        this.fx?.renderer?.setVision?.(0, 0);
      }
      return;
    }
    this._wasOpen = true;
    // heavy-FX window: shadows and the planar mirror step down in cadence
    this.fx?.renderer?.pulseHeavy?.(0.5);
    if (this.env) {
      if (vs > 0.01) this.env.setVortex?.(vx, vy, vz, vr, Math.min(1.25, vs));
      else this.env.setVortex?.(0, 16, 0, 1, 0);
      // drive the sky while any rift is open: night falls, purple storm swirls
      if (this.env.setSky) this.env.setSky({
        dark: Math.min(1, dark),
        storm: Math.min(1, Math.max(storm, dark * 0.6)),
        tintAmt: dark > 0.02 ? 0.92 : 0,
        tint: dark > 0.02 ? 0x241038 : 0xbfd6ee,
      });
    }
    const gfx = this.fx?.renderer;
    if (gfx?.setVision) gfx.setVision(0, Math.min(1, dark * 0.78));
  }

  clear() {
    for (const h of this.holes) {
      h.sound?.stop();
      this.scene.remove(h.g);
      for (const m of h.mats) m.dispose();
    }
    this.holes.length = 0;
    this._dark = 0;
    this._wasOpen = false;
    if (this.env) {
      this.env.setSky({ dark: 0, storm: 0, tintAmt: 0, tint: 0xbfd6ee });
      this.env.setStars?.(0);
      if (this.env.setVortex) this.env.setVortex(0, 16, 0, 1, 0);
    }
  }
}
