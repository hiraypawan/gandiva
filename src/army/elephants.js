// The war elephants of the horizon: one high-detail herd drawn with four
// instanced meshes (hide, ivory, gold, silk) whose walking gait, trunk sway,
// ear flap, cloth billow and pennant flutter are all driven in the vertex
// shader (per-instance phase), so the whole herd costs 4 draw calls.

import * as THREE from 'three';
import { mulberry32, rand, clamp } from '../core/math.js';
import { groundHeight } from '../world/env.js';
import { MeshMerger } from '../core/merge.js';
import { canvasTexture, rng32, silkTexture } from '../world/textures.js';

let _hide = null;
function elephantSkin() {
  if (_hide) return _hide;
  const rnd = rng32(5151);
  const map = canvasTexture(512, 512, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#6b6a68'); gr.addColorStop(0.5, '#5c5b5a'); gr.addColorStop(1, '#4d4c4e');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    // dusty mud patches (warm ochre)
    for (let i = 0; i < 90; i++) {
      const x = rnd() * w, y = rnd() * h, r = 12 + rnd() * 60;
      const lg = g.createRadialGradient(x, y, 0, x, y, r);
      lg.addColorStop(0, `rgba(${140 + rnd() * 30 | 0},${112 + rnd() * 22 | 0},${82 + rnd() * 18 | 0},${0.08 + rnd() * 0.14})`);
      lg.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = lg; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
    }
    // deep wrinkles: long wavy creases + cross-hatched folds
    for (let i = 0; i < 170; i++) {
      const x = rnd() * w, y = rnd() * h, len = 20 + rnd() * 90;
      const ang = (rnd() - 0.5) * 1.4 + (i % 3 === 0 ? Math.PI / 2 : 0);
      g.strokeStyle = `rgba(20,18,18,${0.12 + rnd() * 0.22})`;
      g.lineWidth = 0.8 + rnd() * 2.4;
      g.beginPath(); g.moveTo(x, y);
      const nx = x + Math.cos(ang) * len, ny = y + Math.sin(ang) * len;
      g.quadraticCurveTo((x + nx) / 2 + (rnd() - 0.5) * 16, (y + ny) / 2 + (rnd() - 0.5) * 16, nx, ny);
      g.stroke();
      g.strokeStyle = `rgba(190,188,180,${0.06 + rnd() * 0.1})`;
      g.lineWidth = 0.7;
      g.beginPath(); g.moveTo(x + 1.5, y + 1.5);
      g.quadraticCurveTo((x + nx) / 2 + 1.5, (y + ny) / 2 + 1.5, nx + 1.5, ny + 1.5);
      g.stroke();
    }
    // bristly hair flecks
    for (let i = 0; i < 900; i++) {
      g.fillStyle = `rgba(${rnd() < 0.5 ? '30,28,26' : '160,155,145'},${0.1 + rnd() * 0.15})`;
      g.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 1.6, 1 + rnd() * 1.2);
    }
  }, { repeat: [2, 2], aniso: 4 });
  const bump = canvasTexture(512, 512, (g, w, h) => {
    g.fillStyle = '#787878'; g.fillRect(0, 0, w, h);
    const rr = rng32(5152);
    for (let i = 0; i < 260; i++) {
      const x = rr() * w, y = rr() * h, len = 24 + rr() * 110;
      const ang = (rr() - 0.5) * 1.3 + (i % 2 ? Math.PI / 2 : 0);
      g.strokeStyle = rr() < 0.72 ? `rgba(0,0,0,${0.25 + rr() * 0.3})` : `rgba(255,255,255,${0.18 + rr() * 0.25})`;
      g.lineWidth = 1 + rr() * 3;
      g.beginPath(); g.moveTo(x, y);
      g.quadraticCurveTo(x + Math.cos(ang) * len * 0.5 + (rr() - 0.5) * 18, y + Math.sin(ang) * len * 0.5 + (rr() - 0.5) * 18, x + Math.cos(ang) * len, y + Math.sin(ang) * len);
      g.stroke();
    }
    for (let i = 0; i < 3000; i++) {
      g.fillStyle = rr() < 0.5 ? 'rgba(0,0,0,0.18)' : 'rgba(255,255,255,0.14)';
      g.fillRect(rr() * w, rr() * h, 1 + rr() * 2, 1 + rr() * 2);
    }
  }, { srgb: false, repeat: [2, 2], aniso: 4 });
  _hide = { map, bump };
  return _hide;
}

const ELE_VERT_HEAD = /* glsl */`
attribute vec3 aPart;
attribute float aPhase;
uniform float uTime;
uniform float uStartle;
`;
const ELE_VERT_DEFORM = /* glsl */`
if (aPart.x > 0.5) {
  float pid = floor(aPart.x + 0.5);
  float t = aPart.y;
  float ph = aPhase + aPart.z;
  if (pid < 1.5) {
    // trunk: lazy pendulum sway with a curling tip
    float sway = uTime * 1.1 + ph;
    float a1 = sin(sway) * 0.42 + sin(sway * 0.63 + 1.7) * 0.2;
    float a2 = sin(sway * 0.8 + 0.6) * 0.28;
    float k = t * t;
    transformed.x += a1 * 0.6 * k;
    transformed.z += a2 * 0.55 * k;
    transformed.y += abs(a1) * 0.16 * k;
    // startled: the trunk lifts and curls up
    transformed.y += uStartle * 1.5 * k;
    transformed.z += uStartle * 0.25 * k;
  } else if (pid < 3.5) {
    // ears: flap around the shoulder hinge
    float sgn = pid < 2.5 ? -1.0 : 1.0;
    float px = sgn * 0.85;
    float pz = 2.25;
    float w = clamp((abs(transformed.x) - 0.6) / 1.1, 0.0, 1.0);
    float ang = (sin(uTime * 1.35 + ph) * 0.3 + 0.12) * w * sgn + uStartle * 0.42 * w * sgn;
    float c = cos(ang), s = sin(ang);
    float dx = transformed.x - px, dz = transformed.z - pz;
    transformed.x = px + dx * c + dz * s;
    transformed.z = pz - dx * s + dz * c;
  } else if (pid < 7.5) {
    // legs: diagonal walk cycle around the hip
    float lz = pid < 5.5 ? 1.38 : -1.42;
    float legPh = (pid < 4.5 || pid > 6.5) ? 0.0 : 3.14159;
    float ang = sin(uTime * 1.55 + ph + legPh) * 0.2;
    float c = cos(ang), s = sin(ang);
    float dy = transformed.y - 1.55, dz = transformed.z - lz;
    transformed.y = 1.55 + dy * c - dz * s;
    transformed.z = lz + dy * s + dz * c;
  } else if (pid < 8.5) {
    // caparison silk + canopy valance
    float ph2 = uTime * 2.0 + ph + transformed.z * 1.1 + transformed.y * 0.6;
    float side = transformed.x >= 0.0 ? 1.0 : -1.0;
    transformed.x += side * sin(ph2) * 0.085 * t + sin(ph2 * 1.7) * 0.03 * t;
    transformed.y += sin(ph2 * 0.9 + 1.0) * 0.05 * t;
  } else {
    // pennant
    float p3 = uTime * 5.0 + ph + t * 5.0;
    transformed.z += sin(p3) * 0.16 * t;
    transformed.y += sin(p3 * 0.8 + 0.7) * 0.06 * t;
  }
}
`;

function patchDeform(mat, uTime, uStartle) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uTime;
    shader.uniforms.uStartle = uStartle;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${ELE_VERT_HEAD}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${ELE_VERT_DEFORM}`);
  };
  mat.customProgramCacheKey = () => 'ele-deform';
  return mat;
}

/** Adds an aPart vec3 attribute: (partId, param t in 0..1, subPhase). */
function tag(geo, id, tFn = null) {
  const p = geo.attributes.position;
  const arr = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    arr[i * 3] = id;
    arr[i * 3 + 1] = tFn ? tFn(p.getX(i), p.getY(i), p.getZ(i)) : 0;
    arr[i * 3 + 2] = 0;
  }
  geo.setAttribute('aPart', new THREE.BufferAttribute(arr, 3));
  return geo;
}

function taperedTube(pts, radiusFn, tubular = 18, radial = 12, partId = 0) {
  const curve = new THREE.CatmullRomCurve3(pts);
  const frames = curve.computeFrenetFrames(tubular, false);
  const pos = [], norm = [], uv = [], idx = [], part = [];
  const P = new THREE.Vector3();
  for (let i = 0; i <= tubular; i++) {
    const t = i / tubular;
    curve.getPointAt(t, P);
    const r = radiusFn(t);
    const N = frames.normals[i], B = frames.binormals[i];
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      const cx = Math.cos(a), sy = Math.sin(a);
      const nx = N.x * cx + B.x * sy, ny = N.y * cx + B.y * sy, nz = N.z * cx + B.z * sy;
      pos.push(P.x + nx * r, P.y + ny * r, P.z + nz * r);
      norm.push(nx, ny, nz);
      uv.push(j / radial, t);
      part.push(partId, t, 0);
    }
  }
  for (let i = 0; i < tubular; i++) for (let j = 0; j < radial; j++) {
    const a = i * (radial + 1) + j, b = a + radial + 1;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aPart', new THREE.Float32BufferAttribute(part, 3));
  g.setIndex(idx);
  return g;
}

export class ElephantHerd {
  constructor(scene, { count = 7, uTime } = {}) {
    this.scene = scene;
    this.uTime = uTime ?? { value: 0 };
    this._uStartle = { value: 0 };
    this._startleT = 0;
    this._animT = 0;
    this._lastT = null;
    const rng = mulberry32(99);
    const hide = elephantSkin();
    const silk = silkTexture('#7c1418', '#e8b552', 'silk-motif', 17);

    const hideMat = patchDeform(new THREE.MeshStandardMaterial({
      map: hide.map, bumpMap: hide.bump, bumpScale: 1.3, roughness: 0.86, metalness: 0.02,
    }), this.uTime, this._uStartle);
    const ivoryMat = patchDeform(new THREE.MeshStandardMaterial({
      color: 0xf0e4c6, roughness: 0.34, metalness: 0.05, emissive: 0x1c1608, emissiveIntensity: 0.2,
    }), this.uTime, this._uStartle);
    const goldMat = patchDeform(new THREE.MeshStandardMaterial({
      color: 0xd9a43a, roughness: 0.3, metalness: 0.92, envMapIntensity: 1.3,
    }), this.uTime, this._uStartle);
    const clothMat = patchDeform(new THREE.MeshStandardMaterial({
      map: silk, roughness: 0.78, metalness: 0.04, side: THREE.DoubleSide,
    }), this.uTime, this._uStartle);

    const hideBag = new MeshMerger({ attrs: ['aPart'] });
    const ivoryBag = new MeshMerger({ attrs: ['aPart'] });
    const goldBag = new MeshMerger({ attrs: ['aPart'] });
    const clothBag = new MeshMerger({ attrs: ['aPart'] });
    const H = (geo, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => hideBag.add(hideMat, geo, x, y, z, rx, ry, rz, sx, sy, sz);

    // ---- Body mass
    H(new THREE.SphereGeometry(1, 36, 24), 0, 2.55, 0, 0, 0, 0, 2.05, 1.85, 2.75);
    H(new THREE.SphereGeometry(1, 24, 16), 0, 2.95, 1.15, 0, 0, 0, 1.35, 1.35, 1.45);   // shoulder hump
    H(new THREE.SphereGeometry(1, 20, 14), 0, 2.7, -1.6, 0, 0, 0, 1.55, 1.5, 1.3);      // rump
    // ---- Head
    H(new THREE.SphereGeometry(1, 28, 20), 0, 2.8, 2.55, 0, 0, 0, 1.22, 1.38, 1.28);
    H(new THREE.SphereGeometry(0.5, 14, 10), -0.42, 3.48, 2.68, 0, 0, 0, 1, 0.85, 1.05);  // temple domes
    H(new THREE.SphereGeometry(0.5, 14, 10), 0.42, 3.48, 2.68, 0, 0, 0, 1, 0.85, 1.05);
    H(new THREE.SphereGeometry(0.5, 14, 10), 0, 3.25, 3.1, 0, 0, 0, 0.95, 1.05, 0.8);     // forehead boss
    H(new THREE.SphereGeometry(0.5, 14, 10), -0.74, 2.48, 2.82, 0, 0, 0, 0.9, 1.0, 0.95); // cheeks
    H(new THREE.SphereGeometry(0.5, 14, 10), 0.74, 2.48, 2.82, 0, 0, 0, 0.9, 1.0, 0.95);
    H(new THREE.SphereGeometry(0.5, 14, 10), 0, 2.0, 3.0, 0, 0, 0, 1.05, 0.6, 1.25);      // jaw
    // trunk (ankusha-marked curl)
    const trunkPts = [
      new THREE.Vector3(0, 2.55, 3.15), new THREE.Vector3(0, 2.15, 3.45),
      new THREE.Vector3(0.02, 1.65, 3.68), new THREE.Vector3(0.06, 1.1, 3.86),
      new THREE.Vector3(0.1, 0.62, 4.06), new THREE.Vector3(0.06, 0.36, 4.32),
    ];
    hideBag.add(hideMat, tag(taperedTube(trunkPts, (t) => 0.44 - 0.3 * t + 0.03 * Math.sin(t * 18), 18, 12, 1), 1, (x, y, z) => {
      // approximate arc parameter from height
      return clamp((2.55 - y) / 2.2, 0, 1);
    }), 0, 0, 0);
    // ears: thick leathery fans (closed volumes, merge-friendly)
    for (const sx of [-1, 1]) {
      const ear = new THREE.SphereGeometry(1, 18, 12);
      tag(ear, sx > 0 ? 3 : 2, () => 0);
      hideBag.add(hideMat, ear, sx * 1.5, 2.78, 2.28, 0, sx * -0.5, sx * 0.06, 0.98, 1.32, 0.15);
    }
    // legs
    const legDefs = [[1.05, 1.38, 4], [-1.05, 1.38, 5], [1.02, -1.42, 6], [-1.02, -1.42, 7]];
    for (const [lx, lz, pid] of legDefs) {
      const leg = new THREE.CylinderGeometry(0.34, 0.45, 2.05, 14, 2);
      tag(leg, pid, (x, y) => clamp((0.95 - y) / 1.9, 0, 1));
      hideBag.add(hideMat, leg, lx, 1.03, lz);
      H(new THREE.SphereGeometry(0.44, 12, 8), lx, 0.16, lz, 0, 0, 0, 1, 0.42, 1.05);  // foot pad
    }
    // tail + tuft
    H(new THREE.CapsuleGeometry(0.085, 0.85, 4, 8), 0, 1.95, -2.82, 0.35, 0, 0);
    H(new THREE.SphereGeometry(0.16, 10, 8), 0, 1.3, -3.02, 0, 0, 0, 0.8, 1.4, 0.8);
    // mahout head
    H(new THREE.SphereGeometry(0.15, 10, 8), 0, 4.32, 1.82);

    // ---- Ivory: curved tusks
    for (const sx of [-1, 1]) {
      const tuskPts = [
        new THREE.Vector3(sx * 0.55, 2.22, 3.02), new THREE.Vector3(sx * 0.72, 2.02, 3.5),
        new THREE.Vector3(sx * 0.86, 2.0, 4.0), new THREE.Vector3(sx * 0.8, 2.24, 4.42),
      ];
      ivoryBag.add(ivoryMat, tag(taperedTube(tuskPts, (t) => 0.17 - 0.12 * t, 14, 10, 0), 0), 0, 0, 0);
    }

    // ---- Gold: royal howdah + head ornaments + chest band
    const G = (geo, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => goldBag.add(goldMat, geo, x, y, z, rx, ry, rz, sx, sy, sz);
    // howdah platform + rails
    G(new THREE.BoxGeometry(2.0, 0.16, 2.4), 0, 4.46, -0.25);
    G(new THREE.BoxGeometry(2.12, 0.08, 2.52), 0, 4.54, -0.25);
    for (const sx of [-1, 1]) {
      G(new THREE.BoxGeometry(0.08, 0.08, 2.3), sx * 0.96, 4.94, -0.25);
      G(new THREE.BoxGeometry(0.06, 0.06, 2.24), sx * 0.96, 4.68, -0.25);
      for (const sz of [-1.2, 0.7]) {
        G(new THREE.CylinderGeometry(0.055, 0.065, 0.94, 8), sx * 0.86, 4.98, sz - 0.25);
        G(new THREE.SphereGeometry(0.09, 8, 6), sx * 0.86, 5.46, sz - 0.25);
      }
      // side curtains rail
      for (let i = 0; i < 5; i++) {
        G(new THREE.SphereGeometry(0.045, 6, 5), sx * 0.96, 4.72, -1.2 + i * 0.47);
      }
    }
    for (const sz of [-1.45, 0.95]) {
      G(new THREE.BoxGeometry(1.86, 0.07, 0.07), 0, 4.94, sz);
      G(new THREE.CylinderGeometry(0.05, 0.06, 0.94, 8), -0.78, 4.98, sz);
      G(new THREE.CylinderGeometry(0.05, 0.06, 0.94, 8), 0.78, 4.98, sz);
    }
    // onion dome canopy (lathe)
    const domePts = [
      new THREE.Vector2(0.98, 0.0), new THREE.Vector2(0.95, 0.1), new THREE.Vector2(0.86, 0.24),
      new THREE.Vector2(0.7, 0.4), new THREE.Vector2(0.48, 0.56), new THREE.Vector2(0.24, 0.68),
      new THREE.Vector2(0.08, 0.74), new THREE.Vector2(0.0, 0.76),
    ];
    G(new THREE.LatheGeometry(domePts, 22), 0, 5.42, -0.25, 0, 0, 0, 1, 1, 1.28);
    G(new THREE.TorusGeometry(0.97, 0.055, 6, 24), 0, 5.42, -0.25, Math.PI / 2, 0, 0, 1, 1.28, 1);
    G(new THREE.SphereGeometry(0.12, 12, 8), 0, 6.2, -0.25);
    G(new THREE.ConeGeometry(0.055, 0.55, 10), 0, 6.5, -0.25);
    // forehead crown band + brow plate + ear rings
    G(new THREE.TorusGeometry(0.62, 0.075, 8, 22), 0, 3.02, 2.68, 1.15, 0, 0);
    G(new THREE.SphereGeometry(0.2, 12, 8), 0, 3.58, 3.24, 0, 0, 0, 1, 1.15, 0.55);
    G(new THREE.ConeGeometry(0.09, 0.3, 10), 0, 3.95, 3.2);
    for (const sx of [-1, 1]) {
      G(new THREE.TorusGeometry(0.3, 0.04, 6, 16), sx * 1.0, 2.86, 2.36, 0, Math.PI / 2, 0);
      G(new THREE.TorusGeometry(0.2, 0.03, 6, 14), sx * 0.62, 2.24, 3.05, 0.7, 0, sx * 0.4);
      G(new THREE.SphereGeometry(0.1, 8, 6), sx * 0.6, 2.2, 3.1);
    }
    // chest / belly ornamental band
    G(new THREE.TorusGeometry(1, 0.075, 8, 26), 0, 3.1, 0.05, Math.PI / 2, 0, 0, 2.1, 2.84, 1);
    G(new THREE.SphereGeometry(0.26, 10, 8), 0, 2.92, 2.38, 0, 0, 0, 1, 1.2, 0.5);
    // mahout goad
    G(new THREE.CylinderGeometry(0.025, 0.025, 0.9, 8), 0.34, 4.55, 1.98, 0.5, 0, -0.3);
    G(new THREE.ConeGeometry(0.05, 0.18, 8), 0.5, 4.95, 2.1, 0.5, 0, -0.3);

    // ---- Silk: caparison shell + canopy valance + pennant + mahout
    const C = (geo, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => clothBag.add(clothMat, geo, x, y, z, rx, ry, rz, sx, sy, sz);
    const th0 = Math.PI * 2 / 3, thLen = Math.PI * 0.56;
    const cape = new THREE.SphereGeometry(1, 34, 12, 0.75 * Math.PI, 1.5 * Math.PI, 0.1 * Math.PI, thLen);
    tag(cape, 8, (x, y) => clamp((Math.acos(clamp(y, -1, 1)) - 0.1 * Math.PI) / thLen, 0, 1));
    clothBag.add(clothMat, cape, 0, 2.56, 0, 0, 0, 0, 2.14, 1.98, 2.86);
    // canopy valance (fringed skirt below the dome rim)
    const val = new THREE.CylinderGeometry(0.99, 1.04, 0.3, 24, 2, true);
    tag(val, 8, (x, y) => clamp(0.5 - y / 0.3, 0, 1));
    clothBag.add(clothMat, val, 0, 5.27, -0.25, 0, 0, 0, 1, 1, 1.28);
    // pennant streaming from the finial
    const pen = new THREE.PlaneGeometry(0.95, 0.4, 12, 3);
    pen.translate(0.475, 0, 0);
    tag(pen, 9, (x) => clamp(x / 0.95, 0, 1));
    clothBag.add(clothMat, pen, 0, 6.38, -0.25);
    // mahout (seated on the neck): shawl + turban + arm
    C(new THREE.CapsuleGeometry(0.22, 0.34, 6, 12), 0, 3.98, 1.84, 0.1, 0, 0);
    C(new THREE.SphereGeometry(0.19, 14, 12), 0, 4.44, 1.82, 0, 0, 0, 1.05, 0.72, 1.05);
    C(new THREE.CapsuleGeometry(0.075, 0.34, 5, 8), 0.28, 4.12, 1.94, 0.5, 0, -0.5);
    C(new THREE.CapsuleGeometry(0.075, 0.3, 5, 8), -0.26, 4.0, 1.9, 0.3, 0, 0.5);

    // ---- instance list
    const tmp = new THREE.Group();
    const defs = [
      [hideBag, hideMat, true], [ivoryBag, ivoryMat, true],
      [goldBag, goldMat, true], [clothBag, clothMat, false],
    ];
    const herd = [];
    const phases = [];
    for (let i = 0; i < count; i++) {
      const a = rand(rng, 0, Math.PI * 2);
      const d = rand(rng, 120, 200);
      const item = {
        r: d, a0: a, omega: rand(rng, 0.008, 0.016) * (rng() < 0.5 ? 1 : -1),
        scale: rand(rng, 0.95, 1.4), phase: rand(rng, 0, Math.PI * 2),
        bob: rand(rng, 2.4, 3.4), sway: rand(rng, 1.1, 1.7),
      };
      herd.push(item);
      phases.push(item.phase);
    }
    this.meshes = [];
    for (const [bag, mat, shadow] of defs) {
      bag.build(tmp, { name: 'elephant-part' });
      const m = tmp.children[0];
      tmp.remove(m);
      if (!m) continue;
      const geo = m.geometry;
      geo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(new Float32Array(phases), 1));
      // per-instance phase is static; aPhase divisor defaults to 1 for InstancedBufferAttribute
      const inst = new THREE.InstancedMesh(geo, mat, count);
      inst.castShadow = shadow;
      inst.receiveShadow = true;
      inst.frustumCulled = false;
      inst.name = 'elephant-herd';
      inst.layers.enable(2);
      scene.add(inst);
      this.meshes.push(inst);
    }
    this.elephants = herd;
    this._dummy = new THREE.Object3D();
    this.update(0);
  }

  /** Big astra blast: the herd startles, trumpets (trunk up) and stamps faster. */
  startle(power = 1) {
    this._startleT = Math.max(this._startleT, 0.9 + 0.8 * Math.min(1, power));
  }

  update(t) {
    this.uTime.value = t;
    // real dt from the absolute clock so the startle timer works across pauses
    const dt = this._lastT === null ? 0 : Math.min(0.1, Math.max(0, t - this._lastT));
    this._lastT = t;
    this._startleT = Math.max(0, this._startleT - dt);
    const wantS = this._startleT > 0 ? 1 : 0;
    this._uStartle.value += (wantS - this._uStartle.value) * Math.min(1, dt * (wantS > this._uStartle.value ? 7 : 2.4));
    this._animT += dt * (1 + this._uStartle.value * 2.6);
    const at = this._animT;
    const d = this._dummy;
    for (let i = 0; i < this.elephants.length; i++) {
      const e = this.elephants[i];
      const a = e.a0 + at * e.omega;
      const x = Math.cos(a) * e.r, z = Math.sin(a) * e.r;
      const bobY = Math.sin(at * e.bob + e.phase) * (0.055 + this._uStartle.value * 0.09);
      d.position.set(x, groundHeight(x, z) + bobY, z);
      d.rotation.set(0, -a, Math.sin(at * e.sway + e.phase) * 0.018);
      d.scale.setScalar(e.scale);
      d.updateMatrix();
      for (const m of this.meshes) m.setMatrixAt(i, d.matrix);
    }
    for (const m of this.meshes) m.instanceMatrix.needsUpdate = true;
  }
}
