// Destructible arena buildings: watchtowers & other static arena buildings, huts, pavilions, storehouses,
// war tents and market stalls around the field. Astras blast them apart into
// physics debris, dust, fire and scorched earth.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { terrainHeight } from './env.js';
import { mulberry32 } from '../core/math.js';

const rng = mulberry32(0xd35720);
const R = (a = 0, b = 1) => a + (b - a) * rng();

const MAX_FRAG = 300;
const MAX_CRATER = 36;
const _col = new THREE.Color();
const _v1 = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const _zero = new THREE.Matrix4().makeScale(0, 0, 0);
const _cLip = new THREE.Color(0x5a4732);
const _cMid = new THREE.Color(0x0d0906);

// ---------------------------------------------------------------- procedural surface textures
// One 256² albedo + normal pair per material family, generated once at boot.
// Albedo is near-neutral (multiplied by the material colour), so the existing
// palettes survive while every surface gets real grain and relief.
const _surf = {};
function makeSurfaceTextures(kind) {
  const S = 256;
  const hash = (x, y, s) => {
    let n = (x * 374761393 + y * 668265263 + s * 982451653) | 0;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
  };
  const hfield = (x, y) => {
    x = ((x % S) + S) % S; y = ((y % S) + S) % S;
    if (kind === 'stone') {
      const row = Math.floor(y / 32);
      const bx = (x + (row % 2) * 32) % 64, by = y % 32;
      const edge = Math.min(bx, 64 - bx, by, 32 - by);
      const mortar = edge < 2.5 ? 0.15 : 1;
      return mortar * (0.72 + 0.28 * hash(x >> 2, y >> 2, 3)) + 0.1 * hash(x, y, 1);
    }
    if (kind === 'mud') {
      const n = 0.5 + 0.2 * Math.sin(x * 0.07 + Math.sin(y * 0.05) * 2) + 0.22 * hash(x >> 2, y >> 2, 5) + 0.14 * hash(x >> 1, y >> 1, 2);
      const crack = Math.abs(((x * 0.7 + y * 0.3) % 48) - 24) < 1.3 ? -0.35 : 0;
      return n + crack + 0.06 * hash(x, y, 8);
    }
    if (kind === 'wood') {
      const g = 0.5 + 0.5 * Math.sin(y * 0.55 + Math.sin(x * 0.09) * 2.4 + hash(x >> 3, 0, 7) * 2);
      return 0.55 + 0.32 * g + 0.2 * hash(x >> 1, y >> 1, 4);
    }
    if (kind === 'thatch') {
      const row = Math.floor(y / 22), ry = y - row * 22;
      const strand = 0.5 + 0.5 * Math.sin((x + (row % 2) * 6) * 1.9 + hash(x >> 2, row, 3) * 5);
      return 0.35 + strand * 0.42 + (ry / 22) * 0.3 + 0.1 * hash(x >> 1, y >> 1, 9);
    }
    const wx = (x >> 1) % 4 < 2 ? 1 : 0, wy = (y >> 1) % 4 < 2 ? 1 : 0;
    return ((x + y) % 8 < 4 ? wx : wy) * 0.6 + 0.4 * hash(x >> 2, y >> 2, 6);
  };
  const cast = { stone: [1, 0.985, 0.95], mud: [1, 0.95, 0.88], wood: [0.96, 0.9, 0.82], thatch: [1, 0.965, 0.85], cloth: [1, 0.93, 0.9] }[kind] || [1, 1, 1];
  const ac = document.createElement('canvas'); ac.width = ac.height = S;
  const ag = ac.getContext('2d'); const ai = ag.createImageData(S, S);
  const nc = document.createElement('canvas'); nc.width = nc.height = S;
  const ng = nc.getContext('2d'); const ni = ng.createImageData(S, S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const h = hfield(x, y);
    const dx = hfield(x + 1, y) - hfield(x - 1, y);
    const dy = hfield(x, y + 1) - hfield(x, y - 1);
    const nx = -dx * 2.8, ny = -dy * 2.8, nz = 1;
    const l = Math.hypot(nx, ny, nz);
    const i = (y * S + x) * 4;
    ni.data[i] = (nx / l * 0.5 + 0.5) * 255;
    ni.data[i + 1] = (ny / l * 0.5 + 0.5) * 255;
    ni.data[i + 2] = (nz / l * 0.5 + 0.5) * 255;
    ni.data[i + 3] = 255;
    const shade = 200 * (0.74 + 0.52 * (h - 0.5) + 0.14 * hash(x, y, 11));
    ai.data[i] = Math.max(0, Math.min(255, shade * cast[0]));
    ai.data[i + 1] = Math.max(0, Math.min(255, shade * cast[1]));
    ai.data[i + 2] = Math.max(0, Math.min(255, shade * cast[2]));
    ai.data[i + 3] = 255;
  }
  ag.putImageData(ai, 0, 0); ng.putImageData(ni, 0, 0);
  const rep = { stone: 1.6, mud: 2.2, wood: 1.2, thatch: 2.6, cloth: 2.2 }[kind] || 2;
  const map = new THREE.CanvasTexture(ac);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(rep, rep);
  map.anisotropy = 4;
  const nrm = new THREE.CanvasTexture(nc);
  nrm.wrapS = nrm.wrapT = THREE.RepeatWrapping;
  nrm.repeat.set(rep, rep);
  nrm.anisotropy = 4;
  return { map, nrm };
}
function surfTex(kind) {
  if (!_surf[kind]) _surf[kind] = makeSurfaceTextures(kind);
  return _surf[kind];
}

/** Ragged thatch cone: jittered rim + wavy layers so roofs never read as smooth cones. */
function raggedCone(r, h, seg = 14, layers = 3, jag = 0.12) {
  const g = new THREE.ConeGeometry(r, h, seg, layers, true);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const t = (y + h / 2) / h;
    const rim = 1 - Math.min(1, t * 2.2);
    const ang = Math.atan2(z, x);
    const n = Math.sin(ang * 9 + r * 3) * 0.5 + Math.sin(ang * 17 + 1.7) * 0.5;
    const k = 1 + rim * jag * n;
    pos.setX(i, x * k);
    pos.setZ(i, z * k);
    pos.setY(i, y - rim * h * 0.055 * (0.5 + 0.5 * Math.sin(ang * 5 + r)));
  }
  g.computeVertexNormals();
  return g;
}

/** Jagged ground-fissure network in unit radius: every crack is a dark slit with raised dusty lips. */
function makeCrackNetwork(rnd, { cracks = 10, reachMin = 1.2, reachMax = 1.8, w0 = 0.04, steps = 6, wobble = 0.3, startR = 0.86, branchChance = 0.75 } = {}) {
  const cp = [], cc = [], ci = [], segs = [];
  const addCrack = (baseA, r0, reach, w, st) => {
    let a = baseA, prevL = -1, prevM = -1, prevR = -1;
    let px = 0, pz = 0, hasPrev = false;
    for (let s = 0; s <= st; s++) {
      const t = s / st;
      const rr = r0 + t * (reach - r0);
      a += (rnd() - 0.5) * wobble;
      const ww = w * (1 - t * 0.88) + 0.006;
      const nx = -Math.sin(a), nz = Math.cos(a);
      const cx = Math.cos(a) * rr, cz = Math.sin(a) * rr;
      if (hasPrev) segs.push([px, pz, cx, cz, ww]);
      px = cx; pz = cz; hasPrev = true;
      const yL = 0.08 + t * 0.012, yM = 0.04 + t * 0.008;
      cp.push(cx + nx * ww * 1.9, yL, cz + nz * ww * 1.9, cx, yM, cz, cx - nx * ww * 1.9, yL, cz - nz * ww * 1.9);
      cc.push(_cLip.r, _cLip.g, _cLip.b, _cMid.r, _cMid.g, _cMid.b, _cLip.r, _cLip.g, _cLip.b);
      const l = cp.length / 3 - 3, m = l + 1, r2 = l + 2;
      if (s > 0) ci.push(prevL, l, prevM, prevM, l, m, prevM, m, prevR, prevR, m, r2);
      prevL = l; prevM = m; prevR = r2;
    }
  };
  for (let k = 0; k < cracks; k++) {
    const baseA = (k / cracks) * Math.PI * 2 + (rnd() - 0.5) * 0.6;
    const reach = reachMin + rnd() * (reachMax - reachMin);
    addCrack(baseA, startR, reach, w0, steps);
    if (rnd() < branchChance) {
      const fork = baseA + (rnd() - 0.5) * 1.1;
      addCrack(fork, startR + 0.08 + rnd() * 0.22, reach * (0.72 + rnd() * 0.35), w0 * 0.58, Math.max(3, steps - 2));
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(cp, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(cc, 3));
  geo.setIndex(ci);
  geo.computeVertexNormals();
  geo.userData.segs = segs;
  return geo;
}

// ---------------------------------------------------------------- builders
// Each builder adds geometry into material buckets (local space, y = 0 ground).
function buildHut(add) {
  const w = 4.6, d = 4.0, h = 2.6, y0 = 0.4;
  // stone plinth with irregular blocks
  add('stoneDark', new THREE.BoxGeometry(w + 0.7, 0.4, d + 0.7), 0, 0.2, 0);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    add('stoneDark', new THREE.BoxGeometry(1.4 + (i % 2) * 0.45, 0.46, 0.5), Math.cos(a) * (w * 0.5 + 0.14), 0.23, Math.sin(a) * (d * 0.5 + 0.14), 0, -a + Math.PI / 2, 0);
  }
  add('mud', new THREE.BoxGeometry(w, h, d), 0, y0 + h / 2, 0);
  // corner posts + door frame
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) add('wood', new THREE.BoxGeometry(0.2, h, 0.2), sx * (w / 2 - 0.06), y0 + h / 2, sz * (d / 2 - 0.06));
  add('wood', new THREE.BoxGeometry(1.35, 2.05, 0.14), 0, y0 + 1.02, d / 2 + 0.05);
  add('wood', new THREE.BoxGeometry(1.75, 0.16, 0.2), 0, y0 + 2.12, d / 2 + 0.06);
  for (const sx of [-1, 1]) add('wood', new THREE.BoxGeometry(0.12, 2.05, 0.18), sx * 0.7, y0 + 1.02, d / 2 + 0.07);
  // windows: dark recess + wooden frame + open shutter
  for (const sx of [-1, 1]) {
    add('wood', new THREE.BoxGeometry(0.98, 0.9, 0.12), sx * w * 0.3, y0 + h * 0.56, d / 2 + 0.04);
    add('stoneDark', new THREE.BoxGeometry(0.72, 0.64, 0.14), sx * w * 0.3, y0 + h * 0.56, d / 2 + 0.055);
    add('wood', new THREE.BoxGeometry(0.26, 0.64, 0.05), sx * (w * 0.3 + 0.52), y0 + h * 0.56, d / 2 + 0.13, 0, sx * -0.5, 0);
  }
  // three ragged thatch tiers + ridge cap
  add('thatch', raggedCone(w * 0.98, 1.9, 16, 3, 0.10), 0, y0 + h + 0.82, 0, 0, Math.PI / 16, 0);
  add('thatch', raggedCone(w * 0.72, 1.35, 16, 2, 0.12), 0, y0 + h + 1.55, 0, 0, Math.PI / 11, 0);
  add('thatch', raggedCone(w * 0.42, 0.95, 14, 2, 0.14), 0, y0 + h + 2.22, 0, 0, Math.PI / 7, 0);
  add('wood', new THREE.SphereGeometry(0.16, 10, 8), 0, y0 + h + 2.76, 0);
  // props by the door: clay pots + firewood bundle
  add('clay', new THREE.CylinderGeometry(0.22, 0.15, 0.42, 12), w * 0.36, y0 + 0.2, d / 2 + 0.42);
  add('clay', new THREE.SphereGeometry(0.21, 12, 9), -w * 0.34, y0 + 0.2, d / 2 + 0.38);
  for (let i = 0; i < 3; i++) add('wood', new THREE.CylinderGeometry(0.06, 0.07, 0.85, 7), -w * 0.5 - 0.2, y0 + 0.2 + i * 0.11, d / 2 + 0.3, Math.PI / 2, 0, 0.2 * i);
}

function buildWatchtower(add) {
  add('stone', new THREE.BoxGeometry(3.0, 1.4, 3.0), 0, 0.7, 0);
  add('stoneDark', new THREE.BoxGeometry(2.6, 0.4, 2.6), 0, 1.55, 0);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    add('wood', new THREE.BoxGeometry(0.26, 4.4, 0.26), sx * 1.0, 3.7, sz * 1.0);
    // diagonal braces
    add('wood', new THREE.BoxGeometry(0.12, 2.4, 0.12), sx * 1.0, 2.8, sz * 0.55, 0, 0, sx * 0.55);
  }
  add('stone', new THREE.BoxGeometry(2.7, 0.3, 2.7), 0, 5.9, 0);
  add('stoneDark', new THREE.BoxGeometry(2.9, 0.14, 2.9), 0, 6.12, 0);
  for (const s of [-1, 1]) {
    add('wood', new THREE.BoxGeometry(2.45, 0.12, 0.12), 0, 6.55, s * 1.22);
    add('wood', new THREE.BoxGeometry(0.12, 0.12, 2.45), s * 1.22, 6.55, 0);
    for (const p of [-0.9, -0.3, 0.3, 0.9]) {
      add('wood', new THREE.BoxGeometry(0.08, 0.9, 0.08), p, 6.2, s * 1.22);
      add('wood', new THREE.BoxGeometry(0.08, 0.9, 0.08), s * 1.22, 6.2, p);
    }
  }
  add('thatch', raggedCone(2.35, 1.75, 12, 2, 0.13), 0, 7.35, 0, 0, Math.PI / 12, 0);
  add('wood', new THREE.CylinderGeometry(0.07, 0.09, 1.4, 8), 0, 8.6, 0);
  add('cloth', new THREE.PlaneGeometry(1.3, 0.7), 0.62, 8.55, 0, 0, 0, 0);
  // hanging lantern
  add('gold', new THREE.SphereGeometry(0.16, 12, 9), 1.1, 6.05, 1.1);
  // ladder rungs up the side
  for (let i = 0; i < 5; i++) add('wood', new THREE.BoxGeometry(0.7, 0.08, 0.08), 0, 1.9 + i * 0.7, 1.42);
}

function buildPavilion(add) {
  // stepped plinth
  add('stone', new THREE.BoxGeometry(5.4, 0.32, 5.4), 0, 0.16, 0);
  add('stoneDark', new THREE.BoxGeometry(5.0, 0.34, 5.0), 0, 0.49, 0);
  add('stone', new THREE.BoxGeometry(4.3, 0.36, 4.3), 0, 0.84, 0);
  // fluted pillars with capitals and bases
  for (const sx of [-1.55, 1.55]) for (const sz of [-1.55, 1.55]) {
    add('stone', new THREE.CylinderGeometry(0.31, 0.38, 3.0, 16), sx, 2.52, sz);
    add('stoneDark', new THREE.BoxGeometry(0.85, 0.22, 0.85), sx, 1.12, sz);
    add('stoneDark', new THREE.BoxGeometry(0.92, 0.28, 0.92), sx, 4.1, sz);
    add('gold', new THREE.CylinderGeometry(0.36, 0.4, 0.1, 16), sx, 3.98, sz);
  }
  add('wood', new THREE.BoxGeometry(3.7, 0.24, 0.24), 0, 4.28, 1.55);
  add('wood', new THREE.BoxGeometry(3.7, 0.24, 0.24), 0, 4.28, -1.55);
  add('stoneDark', new THREE.BoxGeometry(4.7, 0.4, 4.7), 0, 4.5, 0);
  add('stone', new THREE.BoxGeometry(3.6, 0.34, 3.6), 0, 4.87, 0);
  add('stone', raggedCone(2.6, 1.55, 16, 2, 0.05), 0, 5.85, 0, 0, Math.PI / 16, 0);
  add('stoneDark', raggedCone(1.65, 1.0, 16, 2, 0.05), 0, 6.55, 0, 0, Math.PI / 11, 0);
  add('gold', new THREE.SphereGeometry(0.3, 14, 11), 0, 7.0, 0);
  add('gold', new THREE.ConeGeometry(0.1, 0.9, 10), 0, 7.55, 0);
  // offering jars at the steps
  add('clay', new THREE.CylinderGeometry(0.2, 0.14, 0.4, 12), 2.6, 0.42, 2.3);
  add('clay', new THREE.SphereGeometry(0.2, 12, 9), -2.5, 0.42, 2.2);
}

function buildStorehouse(add) {
  const w = 5.4, d = 4.2, h = 3.0, y0 = 0.4;
  add('stoneDark', new THREE.BoxGeometry(w + 0.7, 0.4, d + 0.7), 0, 0.2, 0);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    add('stoneDark', new THREE.BoxGeometry(1.5 + (i % 2) * 0.5, 0.46, 0.5), Math.cos(a) * (w * 0.5 + 0.16), 0.23, Math.sin(a) * (d * 0.5 + 0.16), 0, -a + Math.PI / 2, 0);
  }
  add('mud', new THREE.BoxGeometry(w, h, d), 0, y0 + h / 2, 0);
  // timber frame: sill beam, posts, roof beams
  add('wood', new THREE.BoxGeometry(w + 0.3, 0.22, 0.22), 0, y0 + h * 0.55, d / 2 + 0.06);
  for (const sx of [-1, 1]) {
    add('wood', new THREE.BoxGeometry(0.22, h, 0.22), sx * (w / 2 - 0.12), y0 + h / 2, d / 2 + 0.05);
    for (let k = 0; k < 5; k++) add('wood', new THREE.BoxGeometry(0.16, 0.2, d + 0.8), sx * (w / 2 + 0.1), y0 + h + 0.05, -d / 2 - 0.1 + k * (d + 0.2) / 4, 0.42 * (sx > 0 ? 1 : -1), 0, 0);
  }
  add('wood', new THREE.BoxGeometry(1.35, 2.0, 0.16), 0, y0 + 1.0, d / 2 + 0.04);
  add('wood', new THREE.BoxGeometry(1.6, 0.16, 0.2), 0, y0 + 2.08, d / 2 + 0.06);
  // layered gabled thatch (two ragged slabs)
  add('thatch', raggedCone(4.0, 1.5, 4, 2, 0.08), 0, y0 + h + 0.72, 0, 0, Math.PI / 4, 0, 1, 1, d / w * 1.5);
  add('thatch', raggedCone(2.8, 1.2, 4, 2, 0.10), 0, y0 + h + 1.45, 0, 0, Math.PI / 4, 0, 1, 1, d / w * 1.45);
  add('wood', new THREE.SphereGeometry(0.15, 10, 8), 0, y0 + h + 2.05, 0);
  // clay storage jars by the door
  add('clay', new THREE.CylinderGeometry(0.32, 0.24, 0.55, 14), 1.6, 0.68, d / 2 + 0.55);
  add('clay', new THREE.CylinderGeometry(0.26, 0.2, 0.45, 14), -1.85, 0.62, d / 2 + 0.5);
  add('clay', new THREE.SphereGeometry(0.3, 14, 10), 2.1, 0.62, d / 2 + 0.25);
  add('clay', new THREE.SphereGeometry(0.24, 12, 9), -1.2, 0.58, d / 2 + 0.75);
}

function buildTent(add) {
  add('stoneDark', new THREE.CylinderGeometry(2.9, 3.0, 0.22, 16), 0, 0.11, 0);
  add('wood', new THREE.CylinderGeometry(0.09, 0.11, 3.8, 8), 0, 1.9, 0);
  add('cloth', raggedCone(2.75, 3.0, 16, 2, 0.045), 0, 1.8, 0);
  add('cloth', raggedCone(1.7, 0.5, 16, 1, 0.02), 0, 2.35, 0, 0, 0.2, 0);
  add('gold', new THREE.ConeGeometry(0.09, 0.7, 8), 0, 4.05, 0);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.4;
    add('wood', new THREE.CylinderGeometry(0.05, 0.06, 1.4, 6), Math.cos(a) * 2.7, 0.7, Math.sin(a) * 2.7);
    add('wood', new THREE.BoxGeometry(0.04, 2.6, 0.04), Math.cos(a) * 2.65, 1.55, Math.sin(a) * 2.65, Math.sin(a) * 0.22, 0, -Math.cos(a) * 0.22);
  }
  add('clay', new THREE.CylinderGeometry(0.2, 0.14, 0.4, 12), 0.8, 0.35, 2.4);
}

function buildStall(add) {
  for (const sx of [-1.5, 1.5]) for (const sz of [-0.9, 0.9]) {
    add('wood', new THREE.CylinderGeometry(0.08, 0.1, 2.4, 10), sx, 1.2, sz);
  }
  // sagging awning (two angled cloth panels) + front valance
  add('cloth', new THREE.BoxGeometry(1.95, 0.07, 2.4), -0.95, 2.42, 0, 0.08, 0, 0.11);
  add('cloth', new THREE.BoxGeometry(1.95, 0.07, 2.4), 0.95, 2.42, 0, 0.08, 0, -0.11);
  add('cloth', new THREE.BoxGeometry(3.9, 0.34, 0.04), 0, 2.2, 1.2);
  add('wood', new THREE.BoxGeometry(3.2, 0.15, 0.8), 0, 0.95, 0.75);
  add('wood', new THREE.BoxGeometry(0.14, 0.9, 0.14), -1.4, 0.5, 0.75);
  add('wood', new THREE.BoxGeometry(0.14, 0.9, 0.14), 1.4, 0.5, 0.75);
  add('clay', new THREE.CylinderGeometry(0.42, 0.3, 0.45, 14), -0.9, 1.25, -0.1);
  add('clay', new THREE.CylinderGeometry(0.36, 0.26, 0.4, 14), 0.3, 1.24, 0.15);
  add('clay', new THREE.CylinderGeometry(0.4, 0.3, 0.42, 14), 1.15, 1.25, -0.2);
  // spice bowls + crate on the counter
  for (let i = 0; i < 3; i++) add('thatch', new THREE.SphereGeometry(0.13, 10, 7), -1.1 + i * 0.4, 1.24, 0.72);
  add('wood', new THREE.BoxGeometry(0.55, 0.4, 0.45), 1.1, 0.72, 0.4, 0, 0.3, 0);
}

const PALETTES = {
  hut: [0xb07a4a, 0xa8823e, 0x8a6440, 0x5a3a22, 0x7a5a3a],
  watchtower: [0xc09062, 0x8a6440, 0x5a3a22, 0xa8823e, 0xb8321f],
  pavilion: [0xc09062, 0x8a6440, 0x9a7448, 0xe0b04a, 0x8a6440],
  storehouse: [0xb07a4a, 0xa8823e, 0x8a6440, 0x5a3a22, 0x9a6e42],
  tent: [0xb8321f, 0x9a2a18, 0x5a3a22, 0xe0b04a, 0xc04a2a],
  stall: [0x5a3a22, 0xb8321f, 0xa8823e, 0xb07a4a, 0x8a6440],
};

class Destruction {
  constructor(scene, { env, fx, audio, camera, gfx } = {}) {
    this.scene = scene;
    this.env = env;
    this.fx = fx;
    this.audio = audio;
    this.camera = camera;
    this.buildings = [];
    this.burning = [];
    this.time = 0;

    this._initMaterials();
    this._initFragments();
    this._initCraters();
    this._initFissures();
    this._buildBuildings();

    if (gfx) {
      for (const b of this.buildings) gfx.markMirror?.(b.group);
      gfx.markMirror?.(this.fragMesh);
    }
  }

  _initMaterials() {
    const mk = (kind, color, roughness, ns = 0.7, extra = {}) => {
      const t = surfTex(kind);
      return new THREE.MeshStandardMaterial({
        color, map: t.map, normalMap: t.nrm,
        normalScale: new THREE.Vector2(ns, ns), roughness, metalness: 0.02, ...extra,
      });
    };
    this.mats = {
      stone: mk('stone', 0xc09062, 0.86, 0.8),
      stoneDark: mk('stone', 0x8a6440, 0.9, 0.8),
      mud: mk('mud', 0xb07a4a, 0.94, 0.85),
      wood: mk('wood', 0x5a3a22, 0.8, 0.65),
      thatch: mk('thatch', 0xa8823e, 1.0, 0.95),
      cloth: mk('cloth', 0xc23a24, 0.88, 0.6, { side: THREE.DoubleSide }),
      gold: new THREE.MeshStandardMaterial({ color: 0xe0b04a, roughness: 0.3, metalness: 0.85 }),
      clay: mk('mud', 0xc4703c, 0.68, 0.5),
    };
  }

  _initFragments() {
    const geo = new THREE.DodecahedronGeometry(0.5, 0);
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0.02 });
    const mesh = new THREE.InstancedMesh(geo, mat, MAX_FRAG);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    const white = new THREE.Color(1, 1, 1);
    for (let i = 0; i < MAX_FRAG; i++) {
      mesh.setMatrixAt(i, _zero);
      mesh.setColorAt(i, white);
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor.needsUpdate = true;
    this.scene.add(mesh);
    this.fragMesh = mesh;
    this.frags = [];
    for (let i = 0; i < MAX_FRAG; i++) {
      this.frags.push({
        active: false, sleeping: false,
        pos: new THREE.Vector3(), vel: new THREE.Vector3(),
        quat: new THREE.Quaternion(), ang: new THREE.Vector3(),
        scale: new THREE.Vector3(1, 1, 1), bound: 0.3, age: 0,
      });
    }
    this._fragNext = 0;
  }

  /** Pooled crater meshes: a jagged dark bowl plus radiating ground cracks. */
  _initCraters() {
    // bowl: unit radius, depth 0.34 below ground, raised rim
    const SEG = 24;
    const ringDef = [[0.0, -1.0], [0.26, -0.86], [0.52, -0.6], [0.76, -0.28], [0.93, -0.02], [1.04, 0.24], [1.16, 0.03]];
    const bp = [], bi = [];
    const rnd = mulberry32(4411);
    for (let r = 0; r < ringDef.length; r++) {
      const [rr, yy] = ringDef[r];
      for (let s = 0; s < SEG; s++) {
        const a = (s / SEG) * Math.PI * 2;
        const jitR = r === 0 ? 0 : 1 + (rnd() - 0.5) * (r >= 4 ? 0.14 : 0.09);
        const jitY = r === 0 ? 0 : (rnd() - 0.5) * (r >= 4 ? 0.14 : 0.05);
        bp.push(Math.cos(a) * rr * jitR, yy + jitY, Math.sin(a) * rr * jitR);
      }
    }
    for (let r = 0; r < ringDef.length - 1; r++) {
      for (let s = 0; s < SEG; s++) {
        const s2 = (s + 1) % SEG;
        const a = r * SEG + s, b = r * SEG + s2, c = (r + 1) * SEG + s, d = (r + 1) * SEG + s2;
        bi.push(a, c, b, b, c, d);
      }
    }
    const bowlGeo = new THREE.BufferGeometry();
    bowlGeo.setAttribute('position', new THREE.Float32BufferAttribute(bp, 3));
    bowlGeo.setIndex(bi);
    bowlGeo.computeVertexNormals();
    const bowlTex = surfTex('mud');
    const bowlMat = new THREE.MeshStandardMaterial({
      color: 0x5e4834, map: bowlTex.map, normalMap: bowlTex.nrm, normalScale: new THREE.Vector2(0.9, 0.9),
      roughness: 0.97, metalness: 0.0, side: THREE.DoubleSide,
      emissive: 0x150b05, emissiveIntensity: 0.3,
    });

    // cracks: the segment network is painted into the terrain crack mask so the
    // ground shader renders real fissures (thin dark slit + lit lip, no floating mesh).
    const crackGeo = makeCrackNetwork(rnd, { cracks: 10, reachMin: 1.24, reachMax: 1.88, w0: 0.034, steps: 6, wobble: 0.3, startR: 0.86, branchChance: 0.8 });
    this._craterSegs = crackGeo.userData.segs || [];
    const crackMat = new THREE.MeshStandardMaterial({
      vertexColors: true, color: 0xffffff, roughness: 1.0, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });

    this.craters = [];
    this._craterNext = 0;
    for (let i = 0; i < MAX_CRATER; i++) {
      const g = new THREE.Group();
      const bowl = new THREE.Mesh(bowlGeo, bowlMat);
      bowl.receiveShadow = true;
      const crack = new THREE.Mesh(crackGeo, crackMat);
      crack.receiveShadow = true;
      crack.visible = false; // rendered in the terrain shader via the crack mask
      g.add(bowl, crack);
      g.visible = false;
      g.position.y = -50;
      this.scene.add(g);
      this.craters.push({ g, bowl, crack, x: 0, z: 0, gy: 0, r: 1, age: 0, smokeT: 0 });
    }
  }

  /** Long branching earthquake fissures (pooled): dark slits with raised dusty lips. */
  _initFissures() {
    this.fissures = [];
    this.quakes = [];
    this._fissNext = 0;
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true, color: 0xffffff, roughness: 1.0, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    });
    const rnd = mulberry32(9031);
    for (let i = 0; i < 8; i++) {
      const geo = makeCrackNetwork(rnd, { cracks: 7, reachMin: 1.1, reachMax: 1.46, w0: 0.0095, steps: 10, wobble: 0.24, startR: 0.1, branchChance: 0.9 });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false;
      mesh.position.y = -50;
      this.scene.add(mesh);
      this.fissures.push({ mesh, x: 0, z: 0, gy: 0, r: 1 });
    }
  }

  makeFissure(x, z, radius, astra = null) {
    if (!this.fissures?.length) return null;
    const f = this.fissures[this._fissNext];
    this._fissNext = (this._fissNext + 1) % this.fissures.length;
    const gy = terrainHeight(x, z);
    f.x = x; f.z = z; f.gy = gy; f.r = Math.max(2, radius);
    f.mesh.visible = true;
    f.mesh.position.set(x, gy + 0.015, z);
    f.mesh.rotation.y = R(0, Math.PI * 2);
    // flat on the ground: only X/Z stretch, height stays a thin layer above the soil
    f.mesh.scale.set(f.r, 1, f.r);
    return f;
  }

  /** Earthquake: opens branching fissures, rolls the ground, throws dust and pebbles up along the cracks. */
  quake(x, z, radius = 10, strength = 1, astra = null) {
    const s = Math.max(0.3, Math.min(2, strength));
    const R0 = Math.max(4, radius);
    this.makeFissure(x, z, R0 * 0.72, astra);
    if (s > 0.7) {
      const extra = s > 1.15 ? 2 : 1;
      for (let k = 0; k < extra; k++) {
        const a = R(0, Math.PI * 2), d = R0 * R(0.32, 0.62);
        this.makeFissure(x + Math.cos(a) * d, z + Math.sin(a) * d, R0 * R(0.42, 0.66), astra);
      }
    }
    this.quakes.push({ x, z, r: R0, s, t: 0, life: 1.15 + s * 0.75, dustT: 0, peb: 0.08, astra });
    while (this.quakes.length > 4) this.quakes.shift();
    const fire = astra && (astra.id === 'agni' || astra.id === 'brahma' || astra.id === 'brahmashira' || astra.id === 'rudra' || astra.id === 'indra' || astra.id === 'anjalika' || astra.id === 'pashupata');
    this.env?.shock?.(x, z, R0 * 0.22, 0.9 * s);
    // GPU ground roll: terrain + arena floor displace in a travelling ring
    this.env?.setQuake?.(x, z, R0, 0.055 * s + 0.012, 1.15 + s * 0.75);
    this.env?.react?.(x, z, R0 * 0.75, { flatten: 0.55, scorch: 0.22, ember: fire ? 0.15 : 0 });
    this.fx?.shake?.(0.5 * s + 0.22);
    this.audio?.sfx?.('quake', { gain: Math.min(1.15, 0.55 + 0.45 * s) });
    this.audio?.sfx?.('crumble', { gain: 0.4 + 0.28 * s });
  }

  /** Carve a crater into the ground: real dent in the floor + bowl mesh + cracks. */
  makeCrater(x, z, radius, depth, astra = null) {
    const id = astra?.id ?? '';
    if (id === 'varuna' || id === 'vayu') return null;
    const r = Math.max(1.0, Math.min(4.6, radius));
    const dp = Math.max(0.26, Math.min(1.15, depth));
    const gy = terrainHeight(x, z);
    this.env?.dent?.(x, z, r * 1.18, dp);
    const c = this.craters[this._craterNext];
    this._craterNext = (this._craterNext + 1) % MAX_CRATER;
    c.x = x; c.z = z; c.gy = gy; c.r = r;
    c.age = 0; c.smokeT = 0.2 + Math.random() * 0.3;
    c.g.visible = true;
    c.g.position.set(x, gy, z);
    const rot = R(0, Math.PI * 2);
    c.g.rotation.y = rot;
    c.bowl.scale.set(r, dp, r);
    // the bowl sits at the pre-dent ground level; lift a hair so it never sinks under the floor
    c.bowl.position.y = 0.02;
    // paint this crater's crack network into the terrain crack mask
    if (this._craterSegs) this.env?.paintCracks?.(this._craterSegs, x, z, r, rot, 1);
    // scorched halo around the pit + glowing embers for fire / thunder astras
    this.fx?.groundScorch?.(x, z, r * 2.6, 240);
    if (id === 'agni' || id === 'indra' || id === 'rudra' || id === 'brahma' || id === 'brahmashira' || id === 'anjalika') {
      this.fx?.groundGlow?.(x, gy - dp * 0.35 + 0.12, z, r * 1.5, astra?.color ?? 0xff7a2a, 2.6);
    }
    return c;
  }

  /** Earth and rock rubble thrown up by a ground strike; settles as real physics chunks. */
  _spawnRubble(x, z, radius, astra, count = 10) {
    const gy = terrainHeight(x, z);
    const rocky = astra?.id === 'indra' || astra?.id === 'brahma' || astra?.id === 'rudra' || astra?.id === 'brahmashira' || astra?.id === 'anjalika' || astra?.id === 'pashupata';
    const cols = rocky ? [0x6f6558, 0x8a7c68, 0x5a4f44, 0x9a8c74, 0x4a4038] : [0x6a543c, 0x7d6446, 0x55432f, 0x8a7350];
    for (let k = 0; k < count; k++) {
      const idx = this._fragNext;
      this._fragNext = (this._fragNext + 1) % MAX_FRAG;
      const f = this.frags[idx];
      const a = R(0, Math.PI * 2), rr = R(0.15, 0.75) * radius;
      f.active = true; f.sleeping = false; f.age = 0;
      f.pos.set(x + Math.cos(a) * rr, gy + R(0.1, 0.5), z + Math.sin(a) * rr);
      const sp = R(3.5, 9.5) + radius * 0.6;
      f.vel.set(Math.cos(a) * sp, R(5, 12) + radius * 0.4, Math.sin(a) * sp);
      f.quat.setFromEuler(new THREE.Euler(R(0, 6.28), R(0, 6.28), R(0, 6.28)));
      f.ang.set(R(-6, 6), R(-6, 6), R(-6, 6));
      const s = R(0.22, 0.62) * (0.75 + radius * 0.12);
      f.scale.set(s * R(0.8, 1.3), s * R(0.6, 1.0), s * R(0.8, 1.3));
      f.bound = 0.35 * Math.min(f.scale.x, f.scale.y, f.scale.z) + 0.08;
      _col.set(cols[(rng() * cols.length) | 0]).multiplyScalar(R(0.7, 1.1));
      this.fragMesh.setColorAt(idx, _col);
    }
    this.fragMesh.instanceColor.needsUpdate = true;
  }

    _makeBuilding(spec) {
    const buckets = {};
    const add = (key, geo, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => {
      // scale UVs by the piece size so texel density is uniform on big walls and small props alike
      if (geo.attributes.uv && geo.attributes.position) {
        geo.computeBoundingBox();
        const bb = geo.boundingBox;
        if (bb) {
          const dx = bb.max.x - bb.min.x, dy = bb.max.y - bb.min.y, dz = bb.max.z - bb.min.z;
          const sUv = Math.max(0.35, Math.min(2.4, (Math.max(dx, dz) + dy) * 0.22));
          const uv = geo.attributes.uv;
          for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * sUv, uv.getY(i) * sUv);
          uv.needsUpdate = true;
        }
      }
      const m = new THREE.Matrix4().compose(
        new THREE.Vector3(x, y, z),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
        new THREE.Vector3(sx, sy, sz));
      geo.applyMatrix4(m);
      (buckets[key] || (buckets[key] = [])).push(geo);
    };
    spec.build(add);
    const g = new THREE.Group();
    const pieces = new Map();
    for (const key of Object.keys(buckets)) {
      const merged = mergeGeometries(buckets[key], false);
      buckets[key].forEach((bg) => bg.dispose());
      const mesh = new THREE.Mesh(merged, this.mats[key]);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      g.add(mesh);
      const cnt = merged.attributes.position.count;
      const localCenter = new THREE.Vector3();
      const pos = merged.attributes.position;
      for (let i = 0; i < cnt; i++) localCenter.add(new THREE.Vector3().fromArray(pos.array, i * 3));
      localCenter.multiplyScalar(1 / cnt);
      const col = new THREE.Color().copy(this.mats[key].color);
      pieces.set(key, {
        key,
        meshes: [mesh],
        color: col,
        localPosition: localCenter,
        visible: true,
      });
    }
    const gy = terrainHeight(spec.x, spec.z);
    g.position.set(spec.x, gy, spec.z);
    g.rotation.y = spec.rot ?? 0;
    this.scene.add(g);
    const b = {
      group: g, x: spec.x, z: spec.z, gy,
      radius: spec.radius, height: spec.height,
      hp: spec.hp, maxHp: spec.hp, destroyed: false, type: spec.type, palette: spec.palette,
      pieces, touched: new Set(), killed: 0, alive: pieces.size,
      widthN: spec.radius * 1.4, depthN: spec.radius * 0.8, bRadius: spec.radius, bHeight: spec.height,
      _bldgMap: pieces
    };
    this.buildings.push(b);
    return b;
  }

  _buildBuildings() {
    const specs = [
      { type: 'hut', x: -24, z: 5, rot: 0.5, radius: 3.3, height: 5.4, hp: 70, build: buildHut },
      { type: 'watchtower', x: -27, z: -8, rot: -0.3, radius: 2.2, height: 8.8, hp: 85, build: buildWatchtower },
      { type: 'pavilion', x: -22, z: -20, rot: 0.22, radius: 3.0, height: 7.2, hp: 90, build: buildPavilion },
      { type: 'storehouse', x: -30, z: 16, rot: 1.2, radius: 3.6, height: 5.6, hp: 80, build: buildStorehouse },
      { type: 'hut', x: 24, z: 5, rot: -0.6, radius: 3.3, height: 5.4, hp: 70, build: buildHut },
      { type: 'watchtower', x: 27, z: -8, rot: 0.25, radius: 2.2, height: 8.8, hp: 85, build: buildWatchtower },
      { type: 'pavilion', x: 22, z: -20, rot: -0.3, radius: 3.0, height: 7.2, hp: 90, build: buildPavilion },
      { type: 'storehouse', x: 30, z: 16, rot: -1.0, radius: 3.6, height: 5.6, hp: 80, build: buildStorehouse },
      { type: 'tent', x: -14, z: -24, rot: 0.4, radius: 2.9, height: 4.2, hp: 55, build: buildTent },
      { type: 'stall', x: 14, z: -24.5, rot: -0.5, radius: 2.1, height: 2.7, hp: 45, build: buildStall },
      { type: 'tent', x: 33, z: 3, rot: 1.1, radius: 2.9, height: 4.2, hp: 55, build: buildTent },
      // second ring: a denser village and war camp around the field
      { type: 'hut', x: -37, z: 13, rot: 0.9, radius: 3.3, height: 5.4, hp: 70, build: buildHut },
      { type: 'hut', x: 38, z: 14, rot: -0.8, radius: 3.3, height: 5.4, hp: 70, build: buildHut },
      { type: 'storehouse', x: -36, z: -15, rot: 0.3, radius: 3.6, height: 5.6, hp: 80, build: buildStorehouse },
      { type: 'storehouse', x: 35, z: -16, rot: -0.4, radius: 3.6, height: 5.6, hp: 80, build: buildStorehouse },
      { type: 'tent', x: -22, z: 26, rot: 0.2, radius: 2.9, height: 4.2, hp: 55, build: buildTent },
      { type: 'tent', x: 22, z: 27, rot: -0.3, radius: 2.9, height: 4.2, hp: 55, build: buildTent },
      { type: 'tent', x: -36, z: 24, rot: 0.7, radius: 2.9, height: 4.2, hp: 55, build: buildTent },
      { type: 'tent', x: 36, z: 25, rot: -0.9, radius: 2.9, height: 4.2, hp: 55, build: buildTent },
      { type: 'stall', x: -7, z: 29, rot: 0.15, radius: 2.1, height: 2.7, hp: 45, build: buildStall },
      { type: 'stall', x: 7, z: 29.5, rot: -0.2, radius: 2.1, height: 2.7, hp: 45, build: buildStall },
      { type: 'hut', x: -11, z: 35, rot: 0.1, radius: 3.3, height: 5.4, hp: 70, build: buildHut },
      { type: 'hut', x: 11, z: 35, rot: -0.1, radius: 3.3, height: 5.4, hp: 70, build: buildHut },
      { type: 'watchtower', x: -10, z: -32, rot: 0.2, radius: 2.2, height: 8.8, hp: 85, build: buildWatchtower },
      { type: 'watchtower', x: 10, z: -32, rot: -0.2, radius: 2.2, height: 8.8, hp: 85, build: buildWatchtower },
      { type: 'pavilion', x: -42, z: -4, rot: 0.5, radius: 3.0, height: 7.2, hp: 90, build: buildPavilion },
      { type: 'pavilion', x: 42, z: -4, rot: -0.5, radius: 3.0, height: 7.2, hp: 90, build: buildPavilion },
      { type: 'stall', x: -31, z: 28, rot: 0.4, radius: 2.1, height: 2.7, hp: 45, build: buildStall },
      { type: 'stall', x: 31, z: 28, rot: -0.4, radius: 2.1, height: 2.7, hp: 45, build: buildStall },
    ];
    for (const s of specs) {
      s.palette = PALETTES[s.type];
      this._makeBuilding(s);
    }
  }

  /** Black hole pull: drag every active debris chunk toward (x, y, z); chunks at the maw vanish.
   *  Returns the number swallowed. */
  suck(x, y, z, radius, dt, pull = 1) {
    let eaten = 0;
    for (let i = 0; i < MAX_FRAG; i++) {
      const f = this.frags[i];
      if (!f.active) continue;
      const dx = x - f.pos.x, dy = y - f.pos.y, dz = z - f.pos.z;
      const dist = Math.hypot(dx, dy, dz) || 1;
      if (dist > radius) continue;
      const k = 1 - dist / radius;
      // pull weakens far out, drag caps the inward speed so chunks spiral in instead of rocketing past
      const acc = ((124 + 42 * k) * pull) / (1 + dist * 0.05);
      f.sleeping = false;
      f.age = Math.min(f.age, 2);
      f.vel.x += ((dx / dist) * acc + (-dz / dist) * 42 * k) * dt;
      f.vel.y += ((dy / dist) * acc + 2.5) * dt;
      f.vel.z += ((dz / dist) * acc + (dx / dist) * 42 * k) * dt;
      f.vel.multiplyScalar(Math.max(0, 1 - 1.5 * dt));
      if (f.vel.lengthSq() > 1600) f.vel.setLength(40);
      f.ang.set(5, 4, 3);
      if (dist < 2.4) {
        f.active = false; f.sleeping = false; f.vel.set(0, 0, 0);
        this.fragMesh.setMatrixAt(i, _zero);
        this.fragMesh.instanceMatrix.needsUpdate = true;
        eaten++;
      }
    }
    return eaten;
  }

  /** Black-hole burst on the ground: rubble, roots and torn leaves rain down and stay where they land. */
  debrisRain(x, gy, z, count = 24, { power = 1, radius = 5 } = {}) {
    const palette = [0x5a4632, 0x6e5a40, 0x3f6b2a, 0x4f7d33, 0x8a775c, 0x2e241a, 0x7a5a3a, 0x9a8a6a];
    for (let n = 0; n < count; n++) {
      const idx = this._fragNext; this._fragNext = (this._fragNext + 1) % MAX_FRAG;
      const f = this.frags[idx];
      const a = R(0, Math.PI * 2), rr = radius * Math.sqrt(R(0, 1));
      f.pos.set(x + Math.cos(a) * rr, gy + R(1.5, 8.5) * (0.7 + 0.4 * power), z + Math.sin(a) * rr);
      const out = R(2.5, 8.5) * power;
      f.vel.set(Math.cos(a) * out - Math.sin(a) * R(0, 4), R(2.5, 10) * power, Math.sin(a) * out + Math.cos(a) * R(0, 4));
      f.quat.setFromEuler(new THREE.Euler(R(0, 3.1), R(0, 3.1), R(0, 3.1)));
      f.ang.set(R(-5, 5), R(-5, 5), R(-5, 5));
      const s = R(0.16, 0.52) * (0.7 + 0.5 * power);
      f.scale.set(s * R(0.7, 1.3), s * R(0.5, 1.0), s * R(0.7, 1.3));
      f.bound = 0.35 * Math.min(f.scale.x, f.scale.y, f.scale.z) + 0.1;
      f.active = true; f.sleeping = false; f.age = 0;
      _col.set(palette[(R(0, palette.length)) | 0]).multiplyScalar(R(0.7, 1.12));
      this.fragMesh.setColorAt(idx, _col);
    }
    if (this.fragMesh.instanceColor) this.fragMesh.instanceColor.needsUpdate = true;
  }

  reset() {
    for (const b of this.buildings) {
      b.destroyed = false;
      b.hp = b.maxHp;
      b.group.visible = true;
      for (const hit of b.pieces.values()) {
        hit.visible = true;
        for (const m of hit.meshes) m.visible = true;
      }
      b.touched.clear();
      b.killed = 0;
      b.alive = b.pieces.size;
    }
    this.burning.length = 0;
    this.quakes.length = 0;
    for (const f of this.fissures || []) { f.mesh.visible = false; f.mesh.position.y = -50; }
    this._fissNext = 0;
    for (let i = 0; i < MAX_FRAG; i++) {
      const f = this.frags[i];
      f.active = false; f.sleeping = false; f.vel.set(0, 0, 0);
      this.fragMesh.setMatrixAt(i, _zero);
    }
    this.fragMesh.instanceMatrix.needsUpdate = true;
    this._fragNext = 0;
    for (const c of this.craters || []) { c.g.visible = false; c.g.position.y = -50; c.age = 0; }
    this._craterNext = 0;
    this.env?.clearReactions?.();
  }

  /** First standing building hit by a point (arrows, debris tests). */
  hitTest(pos) {
    for (const b of this.buildings) {
      if (b.destroyed) continue;
      if (pos.y > b.gy + b.height + 0.4) continue;
      const dx = pos.x - b.x, dz = pos.z - b.z;
      const r = b.radius * 0.82;
      if (dx * dx + dz * dz < r * r) return b;
    }
    return null;
  }

  damage(b, amount, center = null, astra = null, point = null) {
    if (!b || b.destroyed) return;
    if (this.fx && point) {
      const surf = b.type === 'tent' ? 'cloth' : b.type === 'stall' ? 'wood' : 'stone';
      this.fx.impact(surf, point, null, { scale: 1.0 });
    }
    b.hp -= amount;
    if (b.hp <= 0) this._destroyBuilding(b, center || { x: b.x, z: b.z }, astra);
  }

  /** Astra detonation: ground impact, land damage, building destruction. */
  blast(center, radius = 6, astra = null, opts = {}) {
    const scale = opts.scale ?? 1;
    const id = astra?.id ?? 'agni';
    const react = { scorch: 0.85, flatten: 0.6, ember: 0.6 };
    if (id === 'varuna') { react.scorch = 0.1; react.wet = 1; react.flatten = 0.35; react.ember = 0; }
    else if (id === 'vayu') { react.scorch = 0.25; react.flatten = 1; react.ember = 0.1; }
    else if (id === 'agni' || id === 'brahma' || id === 'brahmashira' || id === 'rudra' || id === 'pashupata') {
      react.scorch = 1; react.ember = 0.95; react.flatten = 0.85;
    } else if (id === 'naga' || id === 'gandharva' || id === 'sammohana') {
      react.scorch = 0.5; react.ember = 0.35; react.flatten = 0.8;
    } else if (id === 'indra') { react.scorch = 0.8; react.ember = 0.5; react.flatten = 0.9; }

    this.env?.react?.(center.x, center.z, radius * 1.15 * scale, react);
    this.env?.shock?.(center.x, center.z, Math.max(0.8, radius * 0.16), 0.85 * scale);
    this._kickDebris(center, radius * 1.5, 7 * scale);

    // real ground damage: carved crater, cracks and thrown-up earth
    const craterR = Math.max(0.7, radius * 0.42 * scale);
    const craterD = Math.min(1.15, 0.3 + craterR * 0.2);
    const madeCrater = this.makeCrater(center.x, center.z, craterR, craterD, astra);
    // heavy impacts roll the ground: cracks, fissures, dust and pebbles
    const heavy = radius * scale;
    if (heavy >= 2.8) this.quake(center.x, center.z, Math.min(24, heavy * 1.05 + 2), 0.5 + Math.min(1.2, heavy * 0.055), astra);
    if (madeCrater) {
      this._spawnRubble(center.x, center.z, craterR, astra, Math.max(5, Math.min(18, Math.round(5 + craterR * 2.2))));
      this.audio?.sfx?.('crater', { gain: Math.min(1.2, 0.55 + scale * 0.45) });
      if (scale > 0.8) this.audio?.sfx?.('rockFall', { gain: Math.min(1, 0.5 + scale * 0.35) });
    }

    // ground impact: dust ring, sparks, scorch scar
    const gy = terrainHeight(center.x, center.z);
    const fx = this.fx;
    if (fx) {
      const P = _v1.set(center.x, gy + 0.02, center.z);
      fx.dustBurst({ x: P.x, y: gy + 0.25, z: P.z }, {
        count: Math.max(4, Math.round(20 * scale)), color: 0x9a8468,
        speed: 8.5 * Math.sqrt(scale), size: 2.6 * scale, life: 2.0, up: 0.12, spread: 2.0 * scale,
      });
      fx.dustBurst({ x: P.x, y: gy + 0.15, z: P.z }, {
        count: Math.max(3, Math.round(14 * scale)), color: 0x5c4e42,
        speed: 11 * Math.sqrt(scale), size: 3.2 * scale, life: 2.6, up: 0.08, spread: 2.4 * scale,
      });
      fx.sparkBurst(P, {
        count: Math.max(5, Math.round(26 * scale)), color: astra?.color2 ?? 0xffd27a,
        speed: 11 * Math.sqrt(scale), size: 0.6, life: 0.8, gravity: 12, up: 0.5,
      });
      if (radius >= 5) fx.pulseRing(P, radius * 0.75, astra?.color ?? 0xffb060, 0.55, gy + 0.07);
      fx.groundScorch?.(P.x, P.z, Math.max(1.4, radius * 0.55), 600);
    }

    // buildings in the blast radius explode; near misses take structural damage
    for (const b of this.buildings) {
      if (b.destroyed) continue;
      const d = Math.hypot(b.x - center.x, b.z - center.z) - b.radius * 0.55;
      if (d <= radius) this._destroyBuilding(b, center, astra);
      else if (d <= radius + 2.5) this.damage(b, 40 * scale, center, null, null);
      // the side of the building facing the blast gets struck: only that side tears off
      const d2 = Math.hypot(b.x - center.x, b.z - center.z);
      if (d2 <= radius + 8.0) {
        const facing = Math.atan2(b.z - center.z, b.x - center.x) - b.group.rotation.y;
        const strikeR = b.radius * 0.78;
        const phx = b.x + Math.cos(facing) * strikeR, phz = b.z + Math.sin(facing) * strikeR;
        const ph = new THREE.Vector3(phx, b.gy + (0.22 + 0.28 * Math.random()) * (b.gy > 6 ? b.height : b.height * 0.6), phz);
        this.cut(b, ph, 12 + Math.min(40, 16 * scale), center, astra);
      }
    }
  }

  _kickDebris(center, radius, power) {
    for (const f of this.frags) {
      if (!f.active) continue;
      const dx = f.pos.x - center.x, dz = f.pos.z - center.z;
      const d = Math.hypot(dx, dz);
      if (d > radius) continue;
      const k = 1 - d / radius;
      const dl = d || 1;
      f.sleeping = false;
      f.vel.x += (dx / dl) * power * k;
      f.vel.z += (dz / dl) * power * k;
      f.vel.y += power * 0.7 * k;
      f.ang.set(R(-4, 4), R(-4, 4), R(-4, 4));
    }
  }

  _destroyBuilding(b, center, astra) {
    if (b.destroyed) return;
    b.destroyed = true;
    b.group.visible = false;
    const gy = b.gy;
    const bigKind = astra && (astra.kind === 'ultimate' || astra.kind === 'nuke' || astra.kind === 'execute');
    const scale = Math.min(1.85, 0.72 + b.radius * 0.17 + (bigKind ? 0.35 : 0));
    const pos = new THREE.Vector3(b.x, gy + 1.5, b.z);
    const a = astra && astra.id ? astra : { id: 'agni', color: 0xff8a3a, color2: 0xffe0a0, radius: b.radius };
    const fx = this.fx;
    if (fx) {
      fx.astraBurst(pos, a, { scale, groundY: gy + 0.05 });
      fx.impact('stone', pos, null, { scale: 1.5 });
      fx.dustBurst({ x: b.x, y: gy + 0.4, z: b.z }, { count: 26, color: 0xb8a68e, speed: 7.5, size: 3.8, life: 2.6, up: 0.35, spread: 2.4 });
      fx.dustBurst({ x: b.x, y: gy + 0.5, z: b.z }, { count: 16, color: 0x4a3a2c, speed: 4.0, size: 4.4, life: 3.0, up: 0.9, spread: 2.0 });
      fx.sparkBurst(pos, { count: 44, color: 0xffb050, speed: 14, size: 0.65, life: 1.0, gravity: 10 });
      fx.groundScorch?.(b.x, b.z, b.radius * 1.5, 600);
      fx.groundGlow?.(b.x, gy + 0.06, b.z, b.radius * 2.2, 0xff7a2a, 5.5);
      fx.shake(0.5 * Math.min(1.4, b.height / 5));
      fx.flash(0xffc070, 0.08);
    }

    // pile the per-material pieces as debris so the whole building scatters as real rubble
    for (const hit of b.pieces.values()) {
      if (hit.key === '_bldg') continue;
      const n = Math.max(2, Math.round(5 + hit.meshes.length * 1.2));
      const cx = b.x, cz = b.z;
      const boost = astra?.id === 'pashupata' || astra?.kind === 'nuke' ? 5 : 0;
      for (let k = 0; k < n; k++) {
        const idx = this._fragNext;
        this._fragNext = (this._fragNext + 1) % MAX_FRAG;
        const f = this.frags[idx];
        const ang = R(0, Math.PI * 2), rr = R(0.1, 0.8) * b.radius;
        f.active = true; f.sleeping = false; f.age = 0;
        f.pos.set(b.x + Math.cos(ang) * rr, b.gy + R(0.3, Math.max(1.2, b.height * 0.8)), b.z + Math.sin(ang) * rr);
        let dx = f.pos.x - cx, dz = f.pos.z - cz;
        const dl = Math.hypot(dx, dz) || 1;
        dx /= dl; dz /= dl;
        const sp = R(5, 15) + boost;
        f.vel.set(dx * sp + R(-3, 3), R(5, 13), dz * sp + R(-3, 3));
        f.quat.setFromEuler(new THREE.Euler(R(0, 6.28), R(0, 6.28), R(0, 6.28)));
        f.ang.set(R(-5, 5), R(-5, 5), R(-5, 5));
        const s = R(0.4, 1.15) * Math.min(1.3, 0.7 + b.radius * 0.14);
        f.scale.set(s * R(0.7, 1.25), s * R(0.55, 1.1), s * R(0.7, 1.25));
        f.bound = 0.35 * Math.min(f.scale.x, f.scale.y, f.scale.z) + 0.1;
        _col.set(hit.color).multiplyScalar(R(0.65, 1.12));
        this.fragMesh.setColorAt(idx, _col);
      }
    }

    this.fragMesh.instanceColor.needsUpdate = true;

    // scatter outer pieces as debris too
    const outerN = Math.round(12 + b.radius * 3.2);
    this.audio?.sfx?.('hitGround');
    this.audio?.sfx?.('gong');
    if (b.type === 'tent' || b.type === 'stall') this.audio?.sfx?.('woodBreak');
    else if (b.type === 'hut' || b.type === 'storehouse') this.audio?.sfx?.('woodBreak', { gain: 0.8 });
    this.audio?.sfx?.('crumble');
    this.env?.react?.(b.x, b.z, b.radius * 1.9, { scorch: 1, flatten: 1, ember: 0.95 });
    this.env?.shock?.(b.x, b.z, 1.4, 0.95);
    this.burning.push({ x: b.x, y: gy, z: b.z, t: 0, life: 42, r: b.radius, emitT: 0 });
    fx?.groundGlow?.(b.x, gy + 0.08, b.z, b.radius * 2.6, 0xff6a20, 34);
    // the ruin smolders for a long time and leaves a persistent ember glow on the scarred earth
    this.burning.push({ x: b.x, y: gy, z: b.z, t: 0, life: 42, r: b.radius, emitT: 0 });
    fx?.groundGlow?.(b.x, gy + 0.08, b.z, b.radius * 2.6, 0xff6a20, 34);
  }

  /** Break the piece of the building that was actually struck; the rest stays standing and keeps taking damage. */
  cut(b, point, amount, center = null, astra = null) {
    if (!b || b.destroyed) return;
    const pointLocal = point ? point.clone().sub(b.group.position) : null;
    let hit = null, best = Infinity;
    for (const hitPiece of b.pieces.values()) {
      const dP = hitPiece.localPosition;
      const d2 = pointLocal ? (pointLocal.x - (dP.x ?? 0)) ** 2 + (pointLocal.y - (dP.y ?? 0)) ** 2 + (pointLocal.z - (dP.z ?? 0)) ** 2 : Infinity;
      if (d2 < best) { best = d2; hit = hitPiece; }
    }
    if (hit) {
      const fromGroup = hit.meshes[0]?.position.clone();
      hit.visible = false;
      for (const m of hit.meshes) m.visible = false;
      b.touched.add(hit.key);
      b.alive = Math.max(0, b.alive - 1);
      const spawnAt = fromGroup ? fromGroup.add(b.group.position) : b.group.position.clone();
      this._spawnPiece(hit.mesh, b, spawnAt);
    } else if (point) {
      // strike without a clean piece: chip the facing face instead of destroying the whole block
      const face = Math.atan2(pointLocal.x - 0, pointLocal.z - 0);
      const struckTh = 1 - Math.abs(Math.sin(face));
      this.damage(b, Math.max(6, amount * (0.55 + 0.35 * struckTh)), center || { x: b.x, z: b.z }, astra, point);
    }
  }

  _spawnPiece(hit, b, point) {
    const n = Math.max(2, Math.round(5 + hit.meshes.length * 1.2));
    const cx = point ? point.x : (b.x + b.widthN * R(0.2, 1)), cz = point ? point.z : (b.z + b.depthN * R(0.2, 1));
    const boost = point ? 6 : 0;
    for (let k = 0; k < n; k++) {
      const idx = this._fragNext; this._fragNext = (this._fragNext + 1) % MAX_FRAG;
      const f = this.frags[idx];
      const a = R(0, Math.PI * 2), rr = R(0.1, 0.9) * b.radius;
      f.active = true; f.sleeping = false; f.age = 0;
      const cy = b.gy + R(0.3, 1.2 + (point ? point.y * 0.9 : b.height * 0.9));
      f.pos.set(hit.meshes[0]?.position.x + cx - b.x + Math.cos(a) * rr, cy, hit.meshes[0]?.position.z + cz - b.z + Math.sin(a) * rr);
      let dx = f.pos.x - cx, dz = f.pos.z - cz;
      const dl = Math.hypot(dx, dz) || 1;
      dx /= dl; dz /= dl;
      const sp = R(5, 13) + boost;
      f.vel.set(dx * sp + R(-3, 3), R(4, 12), dz * sp + R(-3, 3));
      f.quat.setFromEuler(new THREE.Euler(R(0, 6.28), R(0, 6.28), R(0, 6.28)));
      f.ang.set(R(-5, 5), R(-5, 5), R(-5, 5));
      const s = R(0.4, 1.15) * Math.min(1.3, 0.7 + b.radius * 0.14);
      f.scale.set(s * R(0.7, 1.25), s * R(0.55, 1.1), s * R(0.7, 1.25));
      f.bound = 0.35 * Math.min(f.scale.x, f.scale.y, f.scale.z) + 0.1;
      _col.set(hit.color).multiplyScalar(R(0.65, 1.12));
      this.fragMesh.setColorAt(idx, _col);
    }
    if (this._matColor) this._matColor.needsUpdate = true;
  }

  /** Scatter the pieces of a broken building onto the ground as debris. */
  _spawnDebris(b, astra) {
    const n = Math.round(12 + b.radius * 3.2);
    const cx = b.x, cz = b.z;
    const boost = astra?.id === 'pashupata' || astra?.kind === 'nuke' ? 5 : 0;
    for (let k = 0; k < n; k++) {
      const idx = this._fragNext;
      this._fragNext = (this._fragNext + 1) % MAX_FRAG;
      const f = this.frags[idx];
      const ang = R(0, Math.PI * 2), rr = R(0.1, 0.8) * b.radius;
      f.active = true; f.sleeping = false; f.age = 0;
      f.pos.set(b.x + Math.cos(ang) * rr, b.gy + R(0.3, Math.max(1.2, b.height * 0.8)), b.z + Math.sin(ang) * rr);
      let dx = f.pos.x - cx, dz = f.pos.z - cz;
      const dl = Math.hypot(dx, dz) || 1;
      dx /= dl; dz /= dl;
      const sp = R(5, 15) + boost;
      f.vel.set(dx * sp + R(-3, 3), R(5, 13), dz * sp + R(-3, 3));
      f.quat.setFromEuler(new THREE.Euler(R(0, 6.28), R(0, 6.28), R(0, 6.28)));
      f.ang.set(R(-5, 5), R(-5, 5), R(-5, 5));
      const s = R(0.4, 1.15) * Math.min(1.3, 0.7 + b.radius * 0.14);
      f.scale.set(s * R(0.7, 1.25), s * R(0.55, 1.1), s * R(0.7, 1.25));
      f.bound = 0.35 * Math.min(f.scale.x, f.scale.y, f.scale.z) + 0.1;
      const hex = b.palette[(rng() * b.palette.length) | 0];
      _col.set(hex).multiplyScalar(R(0.65, 1.1));
      this.fragMesh.setColorAt(idx, _col);
    }
    this.fragMesh.instanceColor.needsUpdate = true;
  }

  update(dt) {
    this.time += dt;
    const fxUpd = this.fx;

    // crater scars keep smoldering: thin smoke plumes and the odd ember lift off the pit
    if (fxUpd) {
      for (const c of this.craters) {
        if (!c.g.visible) continue;
        c.age += dt;
        if (c.age > 40) continue;
        c.smokeT -= dt;
        if (c.smokeT > 0) continue;
        const left = 1 - c.age / 40;
        c.smokeT = 0.22 + Math.random() * 0.35;
        const ox = (Math.random() - 0.5) * c.r * 0.9, oz = (Math.random() - 0.5) * c.r * 0.9;
        fxUpd.dustBurst({ x: c.x + ox, y: c.gy - 0.15 * (1 - left) + 0.25, z: c.z + oz }, {
          count: 1, color: c.age < 8 ? 0x3a322c : 0x5a5248, speed: 0.5, size: (1.1 + c.r * 0.28) * (0.7 + 0.5 * left), life: 2.2 + Math.random() * 0.9, up: 1.5 * left + 0.35, gravity: -0.75, spread: 0.4,
        });
        if (Math.random() < 0.45 * left + 0.08) {
          fxUpd.sparkBurst({ x: c.x + ox, y: c.gy + 0.2, z: c.z + oz }, { count: 1, color: 0xff7a24, speed: 1.1, size: 0.4, life: 1.5, gravity: -2.2, up: 0.9 });
        }
      }
    }

    // earthquakes: tremor, dust jets along the cracks and pebbles popping out of the ground
    for (let i = this.quakes.length - 1; i >= 0; i--) {
      const q = this.quakes[i];
      q.t += dt;
      if (q.t >= q.life) { this.quakes.splice(i, 1); continue; }
      const u = q.t / q.life;
      const k = Math.pow(1 - u, 0.8);
      if (fxUpd) {
        fxUpd.shake?.(0.85 * q.s * k * dt);
        q.dustT -= dt;
        if (q.dustT <= 0) {
          q.dustT = 0.026 + Math.random() * 0.022;
          const n = Math.random() < 0.5 ? 2 : 1;
          for (let j = 0; j < n; j++) {
            const a = Math.random() * Math.PI * 2;
            const d = q.r * Math.sqrt(Math.random()) * 0.95;
            const px = q.x + Math.cos(a) * d, pz = q.z + Math.sin(a) * d;
            const gy = terrainHeight(px, pz);
            fxUpd.dustBurst({ x: px, y: gy + 0.12, z: pz }, {
              count: 1, color: Math.random() < 0.5 ? 0x8d7a62 : 0x655545,
              speed: 1.6 + Math.random() * 2.4 * k, size: (0.7 + Math.random() * 1.15) * (0.55 + 0.55 * q.s),
              life: 1.1 + Math.random() * 1.2, up: 1.7 + 2.7 * k * q.s, gravity: -0.9, spread: 0.9,
            });
            if (Math.random() < 0.24 * k) {
              fxUpd.sparkBurst({ x: px, y: gy + 0.15, z: pz }, {
                count: 1, color: q.astra?.color2 ?? 0xc9a37a, speed: 2 + Math.random() * 3.2, size: 0.38, life: 0.75, gravity: 11, up: 0.95,
              });
            }
          }
        }
      }
      q.peb -= dt;
      if (q.peb <= 0 && q.t < q.life * 0.72) {
        q.peb = 0.15 + Math.random() * 0.15;
        const a = Math.random() * Math.PI * 2, d = q.r * Math.sqrt(Math.random()) * 0.82;
        this._spawnRubble(q.x + Math.cos(a) * d, q.z + Math.sin(a) * d, 0.7 + Math.random() * 0.7, q.astra, 1 + (Math.random() < 0.35 ? 1 : 0));
      }
    }

  
    // debris physics: fly, bounce, tumble, then settle as rubble
    let dirty = false;
    for (let i = 0; i < MAX_FRAG; i++) {
      const f = this.frags[i];
      if (!f.active || f.sleeping) continue;
      dirty = true;
      f.age += dt;
      f.vel.y -= 24 * dt;
      f.pos.addScaledVector(f.vel, dt);
      const gy = terrainHeight(f.pos.x, f.pos.z) + f.bound * 0.55;
      if (f.pos.y < gy) {
        f.pos.y = gy;
        if (f.vel.y < 0) f.vel.y *= -0.32;
        f.vel.x *= 0.62; f.vel.z *= 0.62;
        f.ang.multiplyScalar(0.55);
        if (f.vel.lengthSq() < 0.35) {
          f.sleeping = true;
          f.vel.set(0, 0, 0);
          f.ang.set(0, 0, 0);
        }
      }
      if (f.ang.lengthSq() > 0.001) {
        const a = f.ang, len = a.length();
        _q.setFromAxisAngle(_v1.copy(a).multiplyScalar(1 / len), len * dt);
        f.quat.premultiply(_q).normalize();
      }
      _m.compose(f.pos, f.quat, f.scale);
      this.fragMesh.setMatrixAt(i, _m);
    }
    if (dirty) this.fragMesh.instanceMatrix.needsUpdate = true;

    // burning ruins: rising smoke and drifting embers
    const fx = this.fx;
    for (let i = this.burning.length - 1; i >= 0; i--) {
      const s = this.burning[i];
      s.t += dt; s.emitT += dt;
      if (s.emitT > 0.12) {
        s.emitT = 0;
        if (fx) {
          const ox = R(-s.r * 0.5, s.r * 0.5), oz = R(-s.r * 0.5, s.r * 0.5);
          fx.dustBurst({ x: s.x + ox, y: s.y + 0.7, z: s.z + oz }, {
            count: 2, color: 0x3c342e, speed: 1.2, size: 2.4, life: 2.2, up: 1.7, gravity: -1.0,
          });
          fx.sparkBurst({ x: s.x + ox, y: s.y + 0.5, z: s.z + oz }, {
            count: 3, color: 0xffa040, speed: 3.5, size: 0.55, life: 1.1, gravity: -2.5, up: 1.4,
          });
        }
      }
      if (s.t >= s.life) this.burning.splice(i, 1);
    }
  }
}
export { Destruction };
