// Pashupatastra: hold LMB and drag the aim to paint a free 3D line — in the air
// or on the ground (up to 64 points / ~18 m). Release cuts everything along it:
// foes, flying arrows and boulders, serpents, buildings and the earth itself.

import * as THREE from 'three';

const MAX_POINTS = 64;
const MAX_LEN = 18;

const RIBBON_VERT = /* glsl */`
  attribute float aU;
  varying float vAlong;
  varying float vAcross;
  void main() {
    vAlong = aU;
    vAcross = uv.y;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const RIBBON_FRAG = /* glsl */`
  uniform float uTime;
  uniform float uOpacity;
  uniform float uWipe;
  uniform vec3 uColorA;
  uniform vec3 uColorB;
  uniform float uCore;
  varying float vAlong;
  varying float vAcross;
  float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  void main() {
    float edge = clamp(1.0 - abs(vAcross * 2.0 - 1.0), 0.0, 1.0);
    float streak = 0.62 + 0.38 * sin(vAlong * 30.0 - uTime * 26.0 + vnoise(vec2(vAlong * 9.0, uTime * 2.2)) * 8.0);
    float crack = vnoise(vec2(vAlong * 22.0 - uTime * 12.0, vAcross * 3.0 + uTime * 1.5));
    // wipe-cut: on release the stroke is sliced away from tail to tip by a
    // white-hot edge racing along it (uWipe is distance along the stroke in metres)
    float wiping = step(0.001, uWipe);
    float alive = mix(1.0, smoothstep(uWipe - 0.34, uWipe + 0.02, vAlong), wiping);
    float hot = (1.0 - smoothstep(0.0, 0.7, abs(vAlong - uWipe))) * wiping;
    float a;
    vec3 col;
    if (uCore > 0.5) {
      a = pow(edge, 2.6) * (0.85 + 0.15 * crack);
      col = mix(uColorB, vec3(1.0), 0.35) * 1.7;
    } else {
      a = pow(edge, 1.5) * (0.45 + 0.55 * crack) * (0.6 + 0.4 * streak);
      col = mix(uColorA, uColorB, pow(edge, 3.5)) * 1.25;
    }
    a *= alive;
    col += vec3(1.0, 0.94, 0.82) * hot * (2.6 + uCore * 1.4);
    gl_FragColor = vec4(col * a * uOpacity, clamp(a * uOpacity, 0.0, 1.0));
  }
`;

class Ribbon {
  constructor(scene, width, halo, colorA, colorB, timeU, renderOrder) {
    this.width = width;
    this.pos = new Float32Array(MAX_POINTS * 2 * 3);
    this.uv = new Float32Array(MAX_POINTS * 2 * 2);
    this.aU = new Float32Array(MAX_POINTS * 2);
    const idx = [];
    for (let i = 0; i < MAX_POINTS - 1; i++) {
      const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
      idx.push(a, c, b, b, c, d);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(this.uv, 2));
    geo.setAttribute('aU', new THREE.BufferAttribute(this.aU, 1));
    geo.setIndex(idx);
    geo.setDrawRange(0, 0);
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e4);
    this.geo = geo;
    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: timeU, uOpacity: { value: 0 }, uWipe: { value: 0 }, uCore: { value: halo ? 0 : 1 },
        uColorA: { value: new THREE.Color(colorA) }, uColorB: { value: new THREE.Color(colorB) },
      },
      vertexShader: RIBBON_VERT, fragmentShader: RIBBON_FRAG,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    this.meshH = new THREE.Mesh(geo, this.mat);
    this.meshH.frustumCulled = false;
    this.meshH.renderOrder = renderOrder;
    scene.add(this.meshH);
    // second pass shares the same geometry, drawn in a near-vertical plane so it reads as a 3D blade in the air
    this.vertsB = new Float32Array(MAX_POINTS * 2 * 3);
    const geoB = new THREE.BufferGeometry();
    geoB.setAttribute('position', new THREE.BufferAttribute(this.vertsB, 3));
    geoB.setAttribute('uv', new THREE.BufferAttribute(this.uv, 2));
    geoB.setAttribute('aU', new THREE.BufferAttribute(this.aU, 1));
    geoB.setIndex(idx);
    geoB.setDrawRange(0, 0);
    geoB.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e4);
    this.geoB = geoB;
    this.meshV = new THREE.Mesh(geoB, this.mat);
    this.meshV.frustumCulled = false;
    this.meshV.renderOrder = renderOrder + 1;
    scene.add(this.meshV);
  }
}

const _t = new THREE.Vector3(), _h = new THREE.Vector3(), _v = new THREE.Vector3();

export class Pashupata {
  constructor(scene, { fx, audio, timeU } = {}) {
    this.scene = scene;
    this.fx = fx;
    this.audio = audio;
    this.timeU = timeU || { value: 0 };
    this.active = false;
    this.points = [];
    this.len = 0;
    this.t = 0;
    this.fadeT = 0;
    this.fadeLife = 1.0;
    this.cut = false;

    this.halo = new Ribbon(scene, 0.62, true, 0x7a3cff, 0xd7b3ff, this.timeU, 8);
    this.core = new Ribbon(scene, 0.15, false, 0xbf94ff, 0xfff6e6, this.timeU, 10);

    this.tip = new THREE.Mesh(
      new THREE.SphereGeometry(0.24, 14, 10),
      new THREE.MeshBasicMaterial({ color: 0xfff0d8, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    this.tip.visible = false;
    this.tip.renderOrder = 12;
    scene.add(this.tip);
    this.tipLight = new THREE.PointLight(0xa070ff, 0, 16, 2);
    scene.add(this.tipLight);
    // ring marker at the start of the stroke
    const rg = new THREE.RingGeometry(0.35, 0.46, 32);
    rg.rotateX(-Math.PI / 2);
    this.startMark = new THREE.Mesh(rg, new THREE.MeshBasicMaterial({ color: 0xd7b3ff, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    this.startMark.visible = false;
    this.startMark.renderOrder = 9;
    scene.add(this.startMark);
    // jittering lightning arcs along the stroke (stretched spikes, not dots)
    this.teeth = [];
    const toothGeo = new THREE.ConeGeometry(0.06, 0.6, 4);
    toothGeo.rotateX(Math.PI / 2); // cone axis -> +Z so lookAt aims it along the stroke
    const toothMat = new THREE.MeshBasicMaterial({ color: 0xe6d0ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
    for (let i = 0; i < 26; i++) {
      const m = new THREE.Mesh(toothGeo, toothMat.clone());
      m.visible = false;
      m.renderOrder = 11;
      scene.add(m);
      this.teeth.push(m);
    }
  }

  begin() {
    this.clear();
    this.active = true;
    this.cut = false;
    this.fadeT = 0;
    this.t = 0;
    this._setOpacity(1);
  }

  /** Add a world-space aim point (air or ground). Returns true when the stroke grew. */
  addPoint(p) {
    if (!this.active) return false;
    const last = this.points[this.points.length - 1];
    if (!last) {
      this.points.push(new THREE.Vector3(p.x, Math.max(0.12, p.y), p.z));
      this._rebuild();
      return true;
    }
    // subdivide big jumps so the stroke stays a smooth curve even on fast flicks
    let dx = p.x - last.x, dy = p.y - last.y, dz = p.z - last.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist < 0.35) return false;
    const steps = Math.min(6, Math.max(1, Math.ceil(dist / 0.7)));
    let grew = false;
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const nx = last.x + dx * t, ny = Math.max(0.1, last.y + dy * t), nz = last.z + dz * t;
      const prev = this.points[this.points.length - 1];
      const d = Math.hypot(nx - prev.x, ny - prev.y, nz - prev.z);
      if (d < 0.3) continue;
      if (this.len + d > MAX_LEN + 0.6) break;
      if (this.points.length >= MAX_POINTS) break;
      this.len += d;
      this.points.push(new THREE.Vector3(nx, ny, nz));
      grew = true;
    }
    if (grew) {
      this._rebuild();
      if (this.fx) {
        this.fx.sparkBurst({ x: p.x, y: Math.max(0.15, p.y), z: p.z }, { count: 3, color: 0xd7b3ff, speed: 2.2, size: 0.5, life: 0.5, gravity: -2, up: 0.6 });
        this.fx.sparkBurst({ x: p.x, y: Math.max(0.15, p.y), z: p.z }, { count: 1, color: 0xffe9c9, speed: 1.4, size: 0.7, life: 0.4, gravity: -1 });
      }
    }
    return grew;
  }

  _rebuild() {
    const pts = this.points, n = pts.length;
    if (!n) { this._setOpacity(0); return; }
    const put = (arr, H, wAt, i, sign) => {
      const p = pts[i];
      const o = i * 6;
      arr[o] = p.x + H.x * wAt * sign; arr[o + 1] = p.y + H.y * wAt * sign; arr[o + 2] = p.z + H.z * wAt * sign;
    };
    let acc = 0;
    for (let i = 0; i < n; i++) {
      const p = pts[i];
      const prev = pts[Math.max(0, i - 1)], next = pts[Math.min(n - 1, i + 1)];
      _t.set(next.x - prev.x, next.y - prev.y, next.z - prev.z);
      if (_t.lengthSq() < 1e-8) _t.set(0, 0, 1);
      _t.normalize();
      _h.set(-_t.z, 0, _t.x);
      if (_h.lengthSq() < 1e-6) _h.set(1, 0, 0);
      _h.normalize();
      _v.crossVectors(_t, _h).normalize();
      if (_v.lengthSq() < 1e-6) _v.set(0, 1, 0);
      // taper both ends a little
      const endT = Math.min(i, n - 1 - i);
      const taper = 0.42 + 0.58 * Math.min(1, endT / 3);
      if (i > 0) acc += pts[i].distanceTo(pts[i - 1]);
      const o2 = i * 4;
      for (const rb of [this.halo, this.core]) {
        rb.uv[o2] = acc; rb.uv[o2 + 1] = 0;
        rb.uv[o2 + 2] = acc; rb.uv[o2 + 3] = 1;
        rb.aU[i * 2] = acc; rb.aU[i * 2 + 1] = acc;
        const w = rb.width * taper;
        put(rb.pos, _h, w, i, 1);
        put(rb.pos, _h, w, i, -1);
        put(rb.vertsB, _v, w, i, 1);
        put(rb.vertsB, _v, w, i, -1);
      }
    }
    const segs = Math.max(0, n - 1);
    for (const rb of [this.halo, this.core]) {
      rb.geo.setDrawRange(0, segs * 6);
      rb.geoB.setDrawRange(0, segs * 6);
      rb.geo.attributes.position.needsUpdate = true;
      rb.geo.attributes.uv.needsUpdate = true;
      rb.geo.attributes.aU.needsUpdate = true;
      rb.geoB.attributes.position.needsUpdate = true;
      rb.geoB.attributes.uv.needsUpdate = true;
      rb.geoB.attributes.aU.needsUpdate = true;
    }
    const last = pts[n - 1], first = pts[0];
    this.tip.visible = true;
    this.tip.position.copy(last);
    this.tipLight.position.copy(last);
    this.tipLight.intensity = 26;
    this.startMark.visible = true;
    this.startMark.position.set(first.x, first.y + 0.06, first.z);
    this._setOpacity(1);
  }

  _setOpacity(v) {
    this.halo.mat.uniforms.uOpacity.value = v * 0.95;
    this.core.mat.uniforms.uOpacity.value = v;
  }

  _setWipe(v) {
    this.halo.mat.uniforms.uWipe.value = v;
    this.core.mat.uniforms.uWipe.value = v;
  }

  /** Release: returns the stroke points and starts the cut fade. */
  end() {
    if (!this.active) return null;
    this.active = false;
    this.tip.visible = false;
    this.tipLight.intensity = 0;
    this.startMark.visible = false;
    for (const t of this.teeth) t.visible = false;
    const pts = this.points.map((p) => p.clone());
    if (pts.length < 2) { this.clear(); return null; }
    this.cut = true;
    this.fadeT = 0;
    this.fadeLife = 1.05;
    this.halo.mat.uniforms.uColorA.value.set(0xffb86a);
    this.halo.mat.uniforms.uColorB.value.set(0xfff6e0);
    this.core.mat.uniforms.uColorB.value.set(0xffffff);
    return pts;
  }

  update(dt, time) {
    this.timeU.value = time;
    if (this.active) {
      this.t += dt;
      const n = this.points.length;
      // lightning teeth dance along the live stroke
      const cam = this.fx?.camera;
      for (let k = 0; k < this.teeth.length; k++) {
        const m = this.teeth[k];
        if (n < 2 || k >= n * 2 - 2) { if (m.visible) m.visible = false; continue; }
        const fi = (k / 2) % (n - 1);
        const i0 = fi | 0;
        const a = this.points[i0], b = this.points[Math.min(n - 1, i0 + 1)];
        const f = fi - i0;
        const jx = Math.sin(time * 43 + k * 7.1) * 0.55, jy = Math.cos(time * 37 + k * 3.7) * 0.5, jz = Math.sin(time * 51 + k * 5.3) * 0.55;
        m.visible = true;
        m.position.set(a.x + (b.x - a.x) * f + jx, a.y + (b.y - a.y) * f + 0.12 + jy, a.z + (b.z - a.z) * f + jz);
        // aim the spike along the stroke, then roll it into a jittering zigzag
        m.lookAt(b.x + jx * 0.4, b.y + 0.12 + jy * 0.4, b.z + jz * 0.4);
        m.rotateZ(Math.sin(time * 23 + k * 5.1) * 0.85);
        const s = 0.55 + 0.45 * Math.sin(time * 30 + k);
        m.scale.set(Math.max(0.05, s), Math.max(0.05, s), 0.7 + 0.7 * Math.abs(Math.sin(time * 19 + k)));
        m.material.opacity = 0.7 + 0.3 * Math.sin(time * 27 + k * 2);
      }
      this.tip.scale.setScalar(1 + 0.35 * Math.sin(time * 22));
      this.tipLight.intensity = 22 + 8 * Math.sin(time * 18);
      this.startMark.scale.setScalar(1 + 0.2 * Math.sin(time * 10));
      void cam;
      return;
    }
    if (this.cut) {
      this.fadeT += dt;
      const k = Math.min(1, this.fadeT / this.fadeLife);
      // the cut stroke is sliced away tail-to-tip by a white-hot edge
      const wipe = k * (this.len + 0.9);
      this._setWipe(wipe);
      this._setOpacity(k < 0.78 ? 1 : Math.max(0, 1 - (k - 0.78) / 0.22));
      // sparks shed from the burning edge as it sweeps along the stroke
      if (this.fx && this.points.length > 1) {
        let acc = 0, p = null;
        for (let i = 1; i < this.points.length; i++) {
          const a = this.points[i - 1], b = this.points[i];
          const d = a.distanceTo(b);
          if (wipe <= acc + d) {
            const f = d > 0 ? (wipe - acc) / d : 0;
            p = { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f };
            break;
          }
          acc += d;
        }
        if (p) {
          this.fx.sparkBurst(p, { count: 3, color: 0xe6d0ff, speed: 3.4, size: 0.55, life: 0.5, gravity: 2, up: 0.4 });
          this.fx.sparkBurst(p, { count: 2, color: 0xfff6e6, speed: 5.5, size: 0.42, life: 0.3, gravity: 0 });
        }
      }
      // the blade burns away upward
      const lift = k * 0.6;
      for (const rb of [this.halo, this.core]) { rb.meshH.position.y = lift; rb.meshV.position.y = lift; }
      if (k >= 1) this.clear();
    }
  }

  clear() {
    this.active = false;
    this.cut = false;
    this._setWipe(0);
    this.points.length = 0;
    this.len = 0;
    this.tip.visible = false;
    this.tipLight.intensity = 0;
    this.startMark.visible = false;
    for (const t of this.teeth) t.visible = false;
    for (const rb of [this.halo, this.core]) {
      rb.geo.setDrawRange(0, 0);
      rb.geoB.setDrawRange(0, 0);
      rb.meshH.position.y = 0; rb.meshV.position.y = 0;
    }
    this._setOpacity(0);
    this.halo.mat.uniforms.uColorA.value.set(0x7a3cff);
    this.halo.mat.uniforms.uColorB.value.set(0xd7b3ff);
    this.core.mat.uniforms.uColorB.value.set(0xfff6e6);
  }
}
