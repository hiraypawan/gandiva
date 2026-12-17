// Procedural material and surface texture helpers for the arena world.
// Everything is painted onto canvases at boot: leaf atlases, bark, sandstone,
// wood, skin, silk, scale mail, footprints. No external image assets needed.

import * as THREE from 'three';

export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

export function canvasTexture(w, h, draw, { srgb = true, repeat = null, aniso = 8 } = {}) {
  const c = makeCanvas(w, h);
  const g = c.getContext('2d');
  draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat[0], repeat[1]);
  }
  return t;
}

/** deterministic small rng */
export function rng32(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hexToRgb(hex) {
  const c = new THREE.Color(hex);
  return [Math.round(c.r * 255), Math.round(c.g * 255), Math.round(c.b * 255)];
}

// ------------------------------------------------------------------ leaf atlas
let _leaf = null;
/** Dense cluster of individual leaves on a transparent card. */
export function leafClusterTexture() {
  if (_leaf) return _leaf;
  const rnd = rng32(90210);
  _leaf = canvasTexture(512, 512, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    const cx = w / 2, cy = h / 2;
    // a few twigs
    g.strokeStyle = 'rgba(58,40,22,0.85)';
    g.lineCap = 'round';
    for (let b = 0; b < 6; b++) {
      const a = (b / 6) * Math.PI * 2 + rnd() * 0.6;
      g.lineWidth = 5 + rnd() * 3;
      g.beginPath();
      g.moveTo(cx, cy);
      const ex = cx + Math.cos(a) * 190 * (0.7 + rnd() * 0.3);
      const ey = cy + Math.sin(a) * 190 * (0.7 + rnd() * 0.3);
      g.quadraticCurveTo(cx + Math.cos(a + 0.5) * 90, cy + Math.sin(a + 0.5) * 90, ex, ey);
      g.stroke();
    }
    const palettes = [
      [56, 92, 34], [68, 106, 38], [82, 122, 44], [98, 138, 52],
      [46, 80, 30], [116, 148, 60], [74, 102, 40], [42, 72, 28],
    ];
    const leafCount = 118;
    for (let i = 0; i < leafCount; i++) {
      // distribute in a round cluster, denser toward centre, ragged fringe
      const a = rnd() * Math.PI * 2;
      const rr = Math.pow(rnd(), 0.62) * 205;
      const lx = cx + Math.cos(a) * rr, ly = cy + Math.sin(a) * rr;
      const len = 38 + rnd() * 46;
      const wid = len * (0.36 + rnd() * 0.14);
      const rot = a + (rnd() - 0.5) * 2.0 + Math.PI / 2;
      const base = palettes[(rnd() * palettes.length) | 0];
      const shade = 0.62 + rnd() * 0.55;
      const [r, gr, b] = base;
      g.save();
      g.translate(lx, ly);
      g.rotate(rot);
      // leaf blade (teardrop / lanceolate)
      g.beginPath();
      g.moveTo(0, -len * 0.5);
      g.bezierCurveTo(wid * 0.95, -len * 0.28, wid * 0.92, len * 0.2, 0, len * 0.5);
      g.bezierCurveTo(-wid * 0.92, len * 0.2, -wid * 0.95, -len * 0.28, 0, -len * 0.5);
      g.closePath();
      const grad = g.createLinearGradient(-wid, -len * 0.5, wid, len * 0.5);
      grad.addColorStop(0, `rgb(${(r * shade * 1.12) | 0},${(gr * shade * 1.14) | 0},${(b * shade * 0.92) | 0})`);
      grad.addColorStop(0.55, `rgb(${(r * shade) | 0},${(gr * shade) | 0},${(b * shade) | 0})`);
      grad.addColorStop(1, `rgb(${(r * shade * 0.62) | 0},${(gr * shade * 0.68) | 0},${(b * shade * 0.62) | 0})`);
      g.fillStyle = grad;
      g.fill();
      // midrib + veins
      g.strokeStyle = `rgba(${Math.min(255, (r * shade + 70) | 0)},${Math.min(255, (gr * shade + 78) | 0)},${Math.min(255, (b * shade + 42) | 0)},0.72)`;
      g.lineWidth = 1.7;
      g.beginPath(); g.moveTo(0, -len * 0.46); g.lineTo(0, len * 0.48); g.stroke();
      g.lineWidth = 1.0;
      for (let v = -3; v <= 3; v++) {
        const yy = v * len * 0.12;
        g.beginPath();
        g.moveTo(0, yy);
        g.quadraticCurveTo(wid * 0.5, yy - len * 0.05, wid * 0.78, yy - len * 0.11);
        g.moveTo(0, yy);
        g.quadraticCurveTo(-wid * 0.5, yy - len * 0.05, -wid * 0.78, yy - len * 0.11);
        g.stroke();
      }
      g.restore();
    }
    // warm/sun-kissed leaves on the top-left rim
    for (let i = 0; i < 14; i++) {
      const a = rnd() * Math.PI * 2, rr = 80 + rnd() * 140;
      const lx = cx + Math.cos(a) * rr, ly = cy + Math.sin(a) * rr;
      const len = 34 + rnd() * 28, wid = len * 0.42;
      g.save(); g.translate(lx, ly); g.rotate(a + Math.PI / 2 + (rnd() - 0.5));
      g.beginPath(); g.moveTo(0, -len / 2);
      g.bezierCurveTo(wid, -len * 0.2, wid * 0.9, len * 0.2, 0, len / 2);
      g.bezierCurveTo(-wid * 0.9, len * 0.2, -wid, -len * 0.2, 0, -len / 2);
      g.fillStyle = `rgba(${150 + (rnd() * 40 | 0)},${168 + (rnd() * 32 | 0)},${70 + (rnd() * 30 | 0)},${0.75 + rnd() * 0.2})`;
      g.fill(); g.restore();
    }
  }, { aniso: 4 });
  return _leaf;
}

// ------------------------------------------------------------------ bark
let _bark = null;
export function barkTextures() {
  if (_bark) return _bark;
  const rnd = rng32(4411);
  const map = canvasTexture(256, 512, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, w, 0);
    gr.addColorStop(0, '#4d3d2d'); gr.addColorStop(0.5, '#5d4936'); gr.addColorStop(1, '#3c2f23');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    // deep vertical fissures with branches
    for (let i = 0; i < 90; i++) {
      let x = rnd() * w;
      let y = rnd() * h;
      const dark = rnd() < 0.72;
      g.strokeStyle = dark ? `rgba(18,12,8,${0.25 + rnd() * 0.45})` : `rgba(150,128,98,${0.10 + rnd() * 0.16})`;
      g.lineWidth = 0.8 + rnd() * (dark ? 4.4 : 2.2);
      g.beginPath(); g.moveTo(x, y);
      const segs = 3 + (rnd() * 4 | 0);
      for (let s = 0; s < segs; s++) {
        x += (rnd() - 0.5) * 10; y += 18 + rnd() * 42;
        g.lineTo(x, y);
      }
      g.stroke();
    }
    // horizontal cracks
    for (let i = 0; i < 26; i++) {
      const x = rnd() * w, y = rnd() * h, l = 8 + rnd() * 26;
      g.strokeStyle = `rgba(15,10,6,${0.25 + rnd() * 0.3})`;
      g.lineWidth = 1 + rnd() * 1.6;
      g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + l * 0.5, y + (rnd() - 0.5) * 8, x + l, y + (rnd() - 0.5) * 4); g.stroke();
    }
    // lichen patches
    for (let i = 0; i < 16; i++) {
      const x = rnd() * w, y = rnd() * h, r = 6 + rnd() * 22;
      const lg = g.createRadialGradient(x, y, 0, x, y, r);
      lg.addColorStop(0, `rgba(128,140,96,${0.16 + rnd() * 0.14})`);
      lg.addColorStop(1, 'rgba(128,140,96,0)');
      g.fillStyle = lg; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
    }
    // moss toward one edge
    const mg = g.createLinearGradient(0, h * 0.6, 0, h);
    mg.addColorStop(0, 'rgba(52,72,34,0)'); mg.addColorStop(1, 'rgba(52,72,34,0.34)');
    g.fillStyle = mg; g.fillRect(0, 0, w, h);
  }, { repeat: [1, 2] });
  const bump = canvasTexture(256, 512, (g, w, h) => {
    g.fillStyle = '#888'; g.fillRect(0, 0, w, h);
    const rr = rng32(4412);
    for (let i = 0; i < 110; i++) {
      let x = rr() * w, y = rr() * h;
      const dark = rr() < 0.7;
      g.strokeStyle = dark ? `rgba(0,0,0,${0.35 + rr() * 0.45})` : `rgba(255,255,255,${0.14 + rr() * 0.2})`;
      g.lineWidth = 0.8 + rr() * 4.2;
      g.beginPath(); g.moveTo(x, y);
      for (let s = 0; s < 4; s++) { x += (rr() - 0.5) * 10; y += 20 + rr() * 40; g.lineTo(x, y); }
      g.stroke();
    }
  }, { srgb: false, repeat: [1, 2] });
  _bark = { map, bump };
  return _bark;
}

// ------------------------------------------------------------------ sandstone
let _stone = null;
export function sandstoneTextures() {
  if (_stone) return _stone;
  const rnd = rng32(7781);
  const map = canvasTexture(512, 512, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#c69a6c'); gr.addColorStop(0.5, '#b88a5e'); gr.addColorStop(1, '#a57650');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    // soft mottling
    for (let i = 0; i < 240; i++) {
      const x = rnd() * w, y = rnd() * h, r = 8 + rnd() * 42;
      const lg = g.createRadialGradient(x, y, 0, x, y, r);
      const c = rnd() < 0.5 ? '210,170,122' : '120,86,56';
      lg.addColorStop(0, `rgba(${c},${0.05 + rnd() * 0.09})`);
      lg.addColorStop(1, `rgba(${c},0)`);
      g.fillStyle = lg; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
    }
    // ashlar courses
    const courses = 4;
    for (let c = 0; c < courses; c++) {
      const y0 = (c / courses) * h;
      const y1 = ((c + 1) / courses) * h;
      // mortar line
      g.strokeStyle = 'rgba(58,40,26,0.55)'; g.lineWidth = 3;
      g.beginPath(); g.moveTo(0, y0); g.lineTo(w, y0); g.stroke();
      g.strokeStyle = 'rgba(236,206,166,0.25)'; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(0, y0 + 3); g.lineTo(w, y0 + 3); g.stroke();
      // vertical joints, offset per course
      const bw = w / 3;
      const off = (c % 2) * bw * 0.5 + rnd() * 12;
      for (let x = off; x < w; x += bw) {
        g.strokeStyle = 'rgba(58,40,26,0.5)'; g.lineWidth = 2.4;
        g.beginPath(); g.moveTo(x + (rnd() - 0.5) * 3, y0); g.lineTo(x + (rnd() - 0.5) * 3, y1); g.stroke();
      }
      // course tone variation and weather streaks
      g.fillStyle = `rgba(${rnd() < 0.5 ? '70,46,28' : '240,210,170'},${0.04 + rnd() * 0.08})`;
      g.fillRect(0, y0, w, y1 - y0);
      for (let s = 0; s < 5; s++) {
        const sx = rnd() * w, sw = 6 + rnd() * 26;
        const sg = g.createLinearGradient(0, y0, 0, y1);
        sg.addColorStop(0, 'rgba(52,36,22,0)');
        sg.addColorStop(0.4, `rgba(52,36,22,${0.08 + rnd() * 0.14})`);
        sg.addColorStop(1, 'rgba(52,36,22,0)');
        g.fillStyle = sg; g.fillRect(sx, y0, sw, y1 - y0);
      }
    }
    // chips and pits
    for (let i = 0; i < 500; i++) {
      const x = rnd() * w, y = rnd() * h, r = 0.6 + rnd() * 2.2;
      g.fillStyle = `rgba(${rnd() < 0.6 ? '48,32,20' : '242,214,174'},${0.1 + rnd() * 0.24})`;
      g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
    }
  }, { repeat: [1, 1] });
  const bump = canvasTexture(512, 512, (g, w, h) => {
    g.fillStyle = '#8a8a8a'; g.fillRect(0, 0, w, h);
    const rr = rng32(7782);
    for (let c = 0; c <= 4; c++) {
      const y = (c / 4) * h;
      g.strokeStyle = '#202020'; g.lineWidth = 5;
      g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke();
    }
    for (let i = 0; i < 2400; i++) {
      const x = rr() * w, y = rr() * h, r = 0.5 + rr() * 2;
      g.fillStyle = rr() < 0.5 ? 'rgba(30,30,30,0.25)' : 'rgba(230,230,230,0.22)';
      g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
    }
  }, { srgb: false, repeat: [1, 1] });
  _stone = { map, bump };
  return _stone;
}

// ------------------------------------------------------------------ wood
let _wood = null;
export function woodTextures(base = '#6b4426', dark = '#2e1a0e') {
  const key = base + dark;
  _wood = _wood || {};
  if (_wood[key]) return _wood[key];
  const rnd = rng32(5519);
  const map = canvasTexture(256, 512, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 130; i++) {
      g.strokeStyle = rnd() < 0.6 ? `rgba(26,14,6,${0.12 + rnd() * 0.35})` : `rgba(255,206,140,${0.05 + rnd() * 0.12})`;
      g.lineWidth = 0.6 + rnd() * 2.6;
      const x = rnd() * w;
      g.beginPath(); g.moveTo(x, 0);
      for (let y = 0; y <= h; y += 32) g.lineTo(x + Math.sin(y * 0.02 + i) * 7 + (rnd() - 0.5) * 4, y);
      g.stroke();
    }
    for (let i = 0; i < 5; i++) {
      const x = rnd() * w, y = rnd() * h;
      g.strokeStyle = 'rgba(24,12,6,0.4)'; g.lineWidth = 2;
      for (let k = 1; k < 4; k++) { g.beginPath(); g.ellipse(x, y, k * 5, k * 11, 0, 0, 7); g.stroke(); }
    }
  }, { repeat: [1, 1] });
  const bump = canvasTexture(256, 512, (g, w, h) => {
    g.fillStyle = '#808080'; g.fillRect(0, 0, w, h);
    const rr = rng32(5520);
    for (let i = 0; i < 130; i++) {
      g.strokeStyle = rr() < 0.5 ? 'rgba(0,0,0,0.28)' : 'rgba(255,255,255,0.2)';
      g.lineWidth = 0.6 + rr() * 2.2;
      const x = rr() * w;
      g.beginPath(); g.moveTo(x, 0); g.lineTo(x + (rr() - 0.5) * 10, h); g.stroke();
    }
  }, { srgb: false, repeat: [1, 1] });
  _wood[key] = { map, bump };
  return _wood[key];
}

// ------------------------------------------------------------------ skin
const _skinCache = {};
export function skinTexture(tone = 0x8a5a3a) {
  const key = String(tone);
  if (_skinCache[key]) return _skinCache[key];
  const rnd = rng32(3131);
  const [r0, g0, b0] = hexToRgb(tone);
  const map = canvasTexture(256, 256, (g, w, h) => {
    g.fillStyle = `rgb(${r0},${g0},${b0})`; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 420; i++) {
      const x = rnd() * w, y = rnd() * h, r = 5 + rnd() * 26;
      const lg = g.createRadialGradient(x, y, 0, x, y, r);
      const light = rnd() < 0.5;
      lg.addColorStop(0, light ? `rgba(${r0 + 34},${g0 + 22},${b0 + 14},${0.05 + rnd() * 0.07})` : `rgba(${Math.max(0, r0 - 36)},${Math.max(0, g0 - 26)},${Math.max(0, b0 - 18)},${0.05 + rnd() * 0.08})`);
      lg.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = lg; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
    }
    // warm blood flush & pores
    for (let i = 0; i < 1400; i++) {
      g.fillStyle = `rgba(${Math.max(0, r0 - 42)},${Math.max(0, g0 - 36)},${Math.max(0, b0 - 28)},${0.06 + rnd() * 0.12})`;
      g.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 1.4, 1 + rnd() * 1.4);
    }
    for (let i = 0; i < 260; i++) {
      g.fillStyle = `rgba(${Math.min(255, r0 + 50)},${Math.min(255, g0 + 40)},${Math.min(255, b0 + 32)},${0.05 + rnd() * 0.08})`;
      g.fillRect(rnd() * w, rnd() * h, 1.2, 1.2);
    }
  }, { repeat: [2, 2], aniso: 4 });
  const bump = canvasTexture(256, 256, (g, w, h) => {
    g.fillStyle = '#808080'; g.fillRect(0, 0, w, h);
    const rr = rng32(3132);
    for (let i = 0; i < 3200; i++) {
      const x = rr() * w, y = rr() * h, r = 0.5 + rr() * 1.3;
      g.fillStyle = rr() < 0.55 ? `rgba(0,0,0,${0.12 + rr() * 0.2})` : `rgba(255,255,255,${0.1 + rr() * 0.18})`;
      g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
    }
    for (let i = 0; i < 40; i++) {
      const x = rr() * w, y = rr() * h;
      g.strokeStyle = `rgba(0,0,0,${0.08 + rr() * 0.1})`; g.lineWidth = 0.7;
      g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + 6, y + (rr() - 0.5) * 8, x + 12 + rr() * 10, y + (rr() - 0.5) * 4); g.stroke();
    }
  }, { srgb: false, repeat: [2, 2], aniso: 4 });
  _skinCache[key] = { map, bump };
  return _skinCache[key];
}

// ------------------------------------------------------------------ terrain detail (seamless-ish tile)
let _groundDetail = null;
export function groundDetailTextures() {
  if (_groundDetail) return _groundDetail;
  const S = 256;
  const rnd = rng32(9901);
  const map = canvasTexture(S, S, (g, w, h) => {
    const img = g.createImageData(w, h);
    const rr = rng32(9902);
    const hash = (x, y) => { x &= 63; y &= 63; let n = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ 991; n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967295; };
    const vn = (x, y) => { const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi; const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf); const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1); return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; };
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const fx = x / w * 16, fy = y / h * 16;
      const n = vn(fx, fy) * 0.5 + vn(fx * 2.03, fy * 2.03) * 0.28 + vn(fx * 4.1, fy * 4.1) * 0.14 + rr() * 0.08;
      // earthy grass-litter palette: dark olive -> dry gold
      const r = 118 + n * 78, g = 112 + n * 74, b = 74 + n * 40;
      const i = (y * w + x) * 4;
      img.data[i] = Math.min(255, r); img.data[i + 1] = Math.min(255, g); img.data[i + 2] = Math.min(255, b); img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    // flecks of dry straw / litter
    for (let i = 0; i < 260; i++) {
      const x = rnd() * w, y = rnd() * h, l = 3 + rnd() * 8, a = rnd() * Math.PI;
      g.strokeStyle = rnd() < 0.5 ? `rgba(210,190,130,${0.12 + rnd() * 0.16})` : `rgba(40,34,18,${0.12 + rnd() * 0.18})`;
      g.lineWidth = 0.7 + rnd();
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
    }
  }, { repeat: [100, 100], aniso: 8 });
  const bump = canvasTexture(256, 256, (g, w, h) => {
    const img = g.createImageData(w, h);
    const rr = rng32(9903);
    const hash = (x, y) => { x &= 63; y &= 63; let n = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ 557; n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967295; };
    const vn = (x, y) => { const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi; const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf); const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1); return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; };
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const fx = x / w * 16, fy = y / h * 16;
      const n = vn(fx, fy) * 0.55 + vn(fx * 2.1, fy * 2.1) * 0.3 + vn(fx * 5.0, fy * 5.0) * 0.15 + (rr() - 0.5) * 0.1;
      const val = Math.max(0, Math.min(255, n * 255));
      const i = (y * w + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = val; img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
  }, { srgb: false, repeat: [100, 100], aniso: 8 });
  _groundDetail = { map, bump };
  return _groundDetail;
}

// ------------------------------------------------------------------ mud path (u across path width, v along length; draws wheel ruts, footprints, cracks, pebbles)
let _mudPath = null;
export function mudPathTextures() {
  if (_mudPath) return _mudPath;
  const W = 512, H = 1024;
  const rnd = rng32(6103);
  const map = canvasTexture(W, H, (g, w, h) => {
    // seamless-ish base mud gradient across width
    const gr = g.createLinearGradient(0, 0, w, 0);
    gr.addColorStop(0, '#6d5a42'); gr.addColorStop(0.14, '#8a6f4f');
    gr.addColorStop(0.28, '#7c6346'); gr.addColorStop(0.5, '#967a57');
    gr.addColorStop(0.72, '#7c6346'); gr.addColorStop(0.86, '#8a6f4f'); gr.addColorStop(1, '#6d5a42');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    // mottled dampness
    for (let i = 0; i < 900; i++) {
      const x = rnd() * w, y = rnd() * h, r = 8 + rnd() * 46;
      const lg = g.createRadialGradient(x, y, 0, x, y, r);
      const dark = rnd() < 0.55;
      lg.addColorStop(0, dark ? `rgba(46,34,22,${0.06 + rnd() * 0.11})` : `rgba(214,186,142,${0.05 + rnd() * 0.09})`);
      lg.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = lg; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
    }
    // wheel ruts (two pairs) — damp dark troughs with raised lighter edges
    for (const rx of [0.30, 0.70]) {
      const cx = rx * w;
      for (let y = 0; y < h; y += 4) {
        const wob = Math.sin(y * 0.011 + rx * 30) * 6 + Math.sin(y * 0.031 + rx * 10) * 2.2;
        const width = 30 + Math.sin(y * 0.017 + rx * 17) * 4;
        const lg = g.createLinearGradient(cx - width + wob, 0, cx + width + wob, 0);
        lg.addColorStop(0, 'rgba(226,198,152,0)');
        lg.addColorStop(0.2, 'rgba(70,54,36,0.34)');
        lg.addColorStop(0.5, 'rgba(38,28,18,0.62)');
        lg.addColorStop(0.8, 'rgba(70,54,36,0.34)');
        lg.addColorStop(1, 'rgba(226,198,152,0)');
        g.fillStyle = lg; g.fillRect(cx - width + wob, y, width * 2, 5);
      }
      // dry highlight lip
      g.strokeStyle = 'rgba(226,202,162,0.2)'; g.lineWidth = 3;
      g.beginPath();
      for (let y = 0; y <= h; y += 8) {
        const wob = Math.sin(y * 0.011 + rx * 30) * 6 + Math.sin(y * 0.031 + rx * 10) * 2.2;
        if (y === 0) g.moveTo(cx - 32 + wob, y); else g.lineTo(cx - 32 + wob, y);
      }
      g.stroke();
    }
    // footprints alternating along the path centre (walking into the arena)
    for (let i = 0; i < 16; i++) {
      const fy = 40 + i * 62 + (rnd() - 0.5) * 14;
      const side = i % 2 ? 1 : -1;
      const fx = w * 0.5 + side * (26 + rnd() * 14);
      g.save(); g.translate(fx, fy); g.rotate((rnd() - 0.5) * 0.24 + Math.PI);
      g.fillStyle = 'rgba(38,28,18,0.5)';
      g.beginPath(); g.ellipse(0, 0, 13, 30, 0, 0, 7); g.fill();
      g.beginPath(); g.ellipse(0, 30, 11, 15, 0, 0, 7); g.fill();
      g.fillStyle = 'rgba(210,182,138,0.16)';
      g.beginPath(); g.ellipse(-3, -4, 8, 17, 0, 0, 7); g.fill();
      g.restore();
    }
    // cracks
    for (let i = 0; i < 70; i++) {
      let x = rnd() * w, y = rnd() * h;
      g.strokeStyle = `rgba(30,22,14,${0.24 + rnd() * 0.24})`; g.lineWidth = 0.8 + rnd() * 1.6;
      g.beginPath(); g.moveTo(x, y);
      const segs = 3 + (rnd() * 4 | 0);
      for (let s = 0; s < segs; s++) { x += (rnd() - 0.5) * 36; y += 10 + rnd() * 26; g.lineTo(x, y); }
      g.stroke();
    }
    // embedded pebbles
    for (let i = 0; i < 260; i++) {
      const x = rnd() * w, y = rnd() * h, r = 1.4 + rnd() * 5;
      const gx = g.createRadialGradient(x - r * 0.3, y - r * 0.3, 0.4, x, y, r);
      gx.addColorStop(0, `rgba(${170 + (rnd() * 40 | 0)},${152 + (rnd() * 34 | 0)},${120 + (rnd() * 26 | 0)},0.8)`);
      gx.addColorStop(1, 'rgba(64,50,36,0.85)');
      g.fillStyle = gx; g.beginPath(); g.ellipse(x, y, r, r * (0.6 + rnd() * 0.4), rnd() * 3, 0, 7); g.fill();
      g.fillStyle = 'rgba(24,16,10,0.45)'; g.beginPath(); g.ellipse(x + r * 0.3, y + r * 0.45, r * 0.9, r * 0.4, 0, 0, 7); g.fill();
    }
    // edge grass-stain transition
    const eg = g.createLinearGradient(0, 0, w, 0);
    eg.addColorStop(0, 'rgba(54,66,32,0.55)'); eg.addColorStop(0.12, 'rgba(54,66,32,0)');
    eg.addColorStop(0.88, 'rgba(54,66,32,0)'); eg.addColorStop(1, 'rgba(54,66,32,0.55)');
    g.fillStyle = eg; g.fillRect(0, 0, w, h);
  }, { repeat: [1, 1], aniso: 8 });
  const bump = canvasTexture(256, 512, (g, w, h) => {
    g.fillStyle = '#808080'; g.fillRect(0, 0, w, h);
    const rr = rng32(6104);
    // ruts pressed down
    for (const rx of [0.30, 0.70]) {
      const cx = rx * w;
      const gr = g.createLinearGradient(cx - 34, 0, cx + 34, 0);
      gr.addColorStop(0, 'rgba(128,128,128,0)'); gr.addColorStop(0.25, '#3a3a3a'); gr.addColorStop(0.5, '#1c1c1c');
      gr.addColorStop(0.75, '#3a3a3a'); gr.addColorStop(1, 'rgba(128,128,128,0)');
      g.fillStyle = gr; g.fillRect(cx - 34, 0, 68, h);
      g.fillStyle = 'rgba(235,235,235,0.4)'; g.fillRect(cx - 38, 0, 4, h); g.fillRect(cx + 34, 0, 4, h);
    }
    for (let i = 0; i < 46; i++) {
      const y = rr() * h, side = i % 2 ? 1 : -1, x = w * 0.5 + side * (26 + rr() * 12);
      g.fillStyle = 'rgba(10,10,10,0.65)'; g.beginPath(); g.ellipse(x, y, 13, 30, 0, 0, 7); g.fill();
    }
    for (let i = 0; i < 2800; i++) {
      g.fillStyle = rr() < 0.5 ? `rgba(0,0,0,${0.08 + rr() * 0.2})` : `rgba(255,255,255,${0.08 + rr() * 0.18})`;
      const x = rr() * w, y = rr() * h, r = 0.6 + rr() * 2.4;
      g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
    }
    for (let i = 0; i < 160; i++) {
      const x = rr() * w, y = rr() * h, r = 2 + rr() * 5;
      g.fillStyle = 'rgba(240,240,240,0.5)'; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
    }
  }, { srgb: false, repeat: [1, 1], aniso: 8 });
  _mudPath = { map, bump, wetness: 0 };
  return _mudPath;
}

// ------------------------------------------------------------------ leaf atlas (2x2 palette variants baked as one crisp cluster)
let _leafAtlas = null;
export function leafAtlasTexture() {
  if (_leafAtlas) return _leafAtlas;
  _leafAtlas = leafClusterTexture();
  return _leafAtlas;
}

// ------------------------------------------------------------------ silk / cloth
const _clothCache = {};
export function silkTexture(base = '#7c1418', trim = '#e8b552', style = 'plain', seed = 17) {
  const key = `${base}|${trim}|${style}`;
  if (_clothCache[key]) return _clothCache[key];
  const rnd = rng32(seed);
  const map = canvasTexture(256, 512, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    // woven vertical sheen
    for (let x = 0; x < w; x += 2) {
      g.fillStyle = `rgba(${rnd() < 0.5 ? '255,240,210' : '0,0,0'},${0.02 + rnd() * 0.045})`;
      g.fillRect(x, 0, 1, h);
    }
    // fine slub texture
    for (let i = 0; i < 420; i++) {
      g.strokeStyle = `rgba(${rnd() < 0.5 ? '255,230,190' : '10,4,2'},${0.03 + rnd() * 0.06})`;
      g.lineWidth = 0.6 + rnd();
      const y = rnd() * h; const x = rnd() * w;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + 8 + rnd() * 26, y + (rnd() - 0.5) * 2); g.stroke();
    }
    // zari border stripes
    const border = (x0, x1) => {
      g.fillStyle = trim; g.fillRect(x0, 0, x1 - x0, h);
      g.fillStyle = 'rgba(60,30,6,0.55)';
      for (let y = 0; y < h; y += 22) {
        g.beginPath();
        g.moveTo(x0 + 3, y + 11 + 5); g.lineTo((x0 + x1) / 2, y - 6); g.lineTo(x1 - 3, y + 11 + 5);
        g.lineWidth = 2.4; g.strokeStyle = 'rgba(72,34,8,0.5)'; g.stroke();
      }
      g.fillStyle = 'rgba(255,246,214,0.4)';
      for (let y = 4; y < h; y += 11) g.fillRect(x0 + 4, y, x1 - x0 - 8, 2);
    };
    if (style === 'silk-border') { border(0, 22); border(w - 22, w); }
    if (style === 'silk-motif') {
      g.strokeStyle = trim; g.lineWidth = 3;
      for (let y = 40; y < h; y += 86) {
        g.save(); g.translate(w / 2, y);
        g.beginPath(); g.arc(0, 0, 16, 0, 7); g.stroke();
        for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2; g.beginPath(); g.moveTo(Math.cos(a) * 20, Math.sin(a) * 20); g.lineTo(Math.cos(a) * 32, Math.sin(a) * 32); g.stroke(); }
        g.restore();
      }
    }
    // vertical fold shading baked softly
    const sh = g.createLinearGradient(0, 0, w, 0);
    for (let k = 0; k <= 8; k++) {
      const t = k / 8;
      sh.addColorStop(t, `rgba(0,0,0,${0.10 + 0.12 * Math.sin(t * 19 + seed)})`);
    }
    g.fillStyle = sh; g.fillRect(0, 0, w, h);
  }, { repeat: [1, 1] });
  _clothCache[key] = map;
  return map;
}

// ------------------------------------------------------------------ scale mail / armor
let _armor = null;
export function armorTextures() {
  if (_armor) return _armor;
  const rnd = rng32(8801);
  const map = canvasTexture(512, 512, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#b8873a'); gr.addColorStop(0.5, '#9c6f2c'); gr.addColorStop(1, '#7c5520');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    // overlapping scale-like armor pattern
    const rows = 12, cols = 12, sw = w / cols, sh = h / rows;
    for (let r = 0; r <= rows; r++) {
      for (let c = 0; c <= cols; c++) {
        const x = c * sw + (r % 2) * sw * 0.5, y = r * sh;
        const rad = sw * 0.58;
        const grd = g.createRadialGradient(x - rad * 0.25, y - rad * 0.35, 2, x, y, rad);
        grd.addColorStop(0, '#ffe7a8');
        grd.addColorStop(0.35, '#e0b25b');
        grd.addColorStop(0.75, '#9c6d28');
        grd.addColorStop(1, '#4e3210');
        g.fillStyle = grd;
        g.beginPath(); g.arc(x, y, rad, 0, Math.PI); g.closePath(); g.fill();
        g.strokeStyle = 'rgba(48,28,8,0.75)'; g.lineWidth = 2.4; g.stroke();
        g.strokeStyle = 'rgba(255,238,188,0.5)'; g.lineWidth = 1.2;
        g.beginPath(); g.arc(x, y, rad * 0.82, 0.25, Math.PI - 0.25); g.stroke();
      }
    }
    // ornament bands
    for (const yy of [h * 0.08, h * 0.92]) {
      g.fillStyle = '#6f4a1a'; g.fillRect(0, yy - 20, w, 40);
      g.fillStyle = '#e7bd68'; g.fillRect(0, yy - 15, w, 6); g.fillRect(0, yy + 9, w, 6);
      for (let x = 16; x < w; x += 32) {
        g.fillStyle = '#b3251c'; g.beginPath(); g.arc(x, yy, 7, 0, 7); g.fill();
        g.fillStyle = 'rgba(255,238,190,0.7)'; g.beginPath(); g.arc(x - 2, yy - 2, 2.2, 0, 7); g.fill();
      }
    }
    // soot and glints
    for (let i = 0; i < 80; i++) {
      g.fillStyle = `rgba(${rnd() < 0.5 ? '255,240,200' : '40,24,8'},${0.04 + rnd() * 0.08})`;
      g.beginPath(); g.arc(rnd() * w, rnd() * h, 2 + rnd() * 12, 0, 7); g.fill();
    }
  }, { repeat: [2, 2] });
  const bump = canvasTexture(512, 512, (g, w, h) => {
    g.fillStyle = '#555'; g.fillRect(0, 0, w, h);
    const rows = 12, cols = 12, sw = w / cols, sh = h / rows;
    for (let r = 0; r <= rows; r++) for (let c = 0; c <= cols; c++) {
      const x = c * sw + (r % 2) * sw * 0.5, y = r * sh;
      const grd = g.createRadialGradient(x, y, 2, x, y, sw * 0.58);
      grd.addColorStop(0, '#ffffff'); grd.addColorStop(0.8, '#909090'); grd.addColorStop(1, '#101010');
      g.fillStyle = grd; g.beginPath(); g.arc(x, y, sw * 0.58, 0, Math.PI); g.fill();
    }
  }, { srgb: false, repeat: [2, 2] });
  _armor = { map, bump };
  return _armor;
}

// ------------------------------------------------------------------ footprint
let _foot = null;
export function footprintTexture() {
  if (_foot) return _foot;
  _foot = canvasTexture(128, 256, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    // sole pad
    g.fillStyle = 'rgba(22,14,8,0.9)';
    g.beginPath(); g.ellipse(w / 2, h * 0.62, w * 0.26, h * 0.28, 0, 0, 7); g.fill();
    g.beginPath(); g.ellipse(w / 2, h * 0.24, w * 0.2, h * 0.17, 0, 0, 7); g.fill();
    // tread lugs
    g.globalCompositeOperation = 'destination-out';
    for (let y = h * 0.14; y < h * 0.88; y += 18) {
      g.fillStyle = 'rgba(0,0,0,0.55)';
      g.fillRect(w * 0.28, y, w * 0.44, 5);
    }
    g.globalCompositeOperation = 'source-over';
  });
  return _foot;
}

// ------------------------------------------------------------------ mud / water normal-ish noise
let _noiseTex = null;
export function noiseTexture(size = 256, seed = 99) {
  if (_noiseTex) return _noiseTex;
  const rnd = rng32(seed);
  const grid = new Float32Array(size * size);
  for (let i = 0; i < grid.length; i++) grid[i] = rnd();
  const sample = (x, y, s) => {
    const xi = Math.floor(x * s), yi = Math.floor(y * s);
    return grid[((yi & (size - 1)) * size + (xi & (size - 1)))];
  };
  _noiseTex = new THREE.DataTexture(new Uint8Array(size * size * 4), size, size, THREE.RGBAFormat);
  // simple bilinear value noise packed in channels at 4 frequencies
  const data = _noiseTex.image.data;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 4;
    const v1 = sample(x / size, y / size, 8) * 0.6 + sample(x / size, y / size, 16) * 0.3 + sample(x / size, y / size, 32) * 0.1;
    const v2 = sample((x + 37) / size, (y + 11) / size, 32);
    const v3 = sample((x + 71) / size, (y + 53) / size, 64);
    data[i] = v1 * 255; data[i + 1] = v2 * 255; data[i + 2] = v3 * 255; data[i + 3] = 255;
  }
  _noiseTex.wrapS = _noiseTex.wrapT = THREE.RepeatWrapping;
  _noiseTex.magFilter = THREE.LinearFilter;
  _noiseTex.minFilter = THREE.LinearMipmapLinearFilter;
  _noiseTex.needsUpdate = true;
  return _noiseTex;
}

// ------------------------------------------------------------------ thatch
let _thatch = null;
export function thatchTexture() {
  if (_thatch) return _thatch;
  const rnd = rng32(6120);
  _thatch = canvasTexture(256, 256, (g, w, h) => {
    g.fillStyle = '#8a6a36'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 620; i++) {
      const x = rnd() * w, y = rnd() * h, l = 18 + rnd() * 38;
      g.strokeStyle = `rgba(${150 + (rnd() * 70 | 0)},${112 + (rnd() * 50 | 0)},${46 + (rnd() * 30 | 0)},${0.4 + rnd() * 0.5})`;
      g.lineWidth = 0.8 + rnd() * 1.8;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + (rnd() - 0.5) * 8, y + l); g.stroke();
    }
    for (let y = 0; y < h; y += 26) {
      g.fillStyle = 'rgba(30,18,8,0.35)'; g.fillRect(0, y, w, 4);
    }
  }, { repeat: [3, 2] });
  return _thatch;
}

// ------------------------------------------------------------------ mud plaster
let _mud = null;
export function mudPlasterTexture() {
  if (_mud) return _mud;
  const rnd = rng32(2299);
  _mud = canvasTexture(256, 256, (g, w, h) => {
    g.fillStyle = '#9c7c54'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 260; i++) {
      const x = rnd() * w, y = rnd() * h, r = 6 + rnd() * 34;
      const lg = g.createRadialGradient(x, y, 0, x, y, r);
      const light = rnd() < 0.5;
      lg.addColorStop(0, light ? 'rgba(214,180,128,0.14)' : 'rgba(74,52,32,0.16)');
      lg.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = lg; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
    }
    for (let i = 0; i < 14; i++) {
      const x = rnd() * w, y = rnd() * h;
      g.strokeStyle = 'rgba(60,42,26,0.3)'; g.lineWidth = 0.8 + rnd();
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + (rnd() - 0.5) * 40, y + 12 + rnd() * 30); g.stroke();
    }
  }, { repeat: [2, 1] });
  return _mud;
}
