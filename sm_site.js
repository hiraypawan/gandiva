// Small Magic's first page. Three things move on it: the air (air.js), the book of spells, and the heat behind the
// hill. Everything else is words and pictures.
import './count.js';
import { $, clamp, playInView, still } from './air.js';
import { left, right, slug } from './leaf.js';
import { SPELLS, KEYS } from './spells.js';

// ---------- the meadow: its film comes in over its picture when it is ready ----------
{
  const v = $('#loop');
  if (v && !still && !(navigator.connection && navigator.connection.saveData)) {
    // a tall cut for a phone held upright; else the sharpest one this machine plays without effort
    const tall = matchMedia('(max-width: 900px) and (orientation: portrait)').matches, sharp = innerWidth * (devicePixelRatio || 1) > 1700;
    // the picture is the film's first frame (the circles gathered, a moment before the bolt): it holds while the page settles
    const start = (src) => setTimeout(() => { v.dataset.src = src; v.addEventListener('playing', () => v.classList.add('on'), { once: true }); playInView(v, $('#meadow')); }, 900);
    if (tall) start('/assets/clips/hero-tall.mp4');
    else if (sharp && navigator.mediaCapabilities) {
      navigator.mediaCapabilities.decodingInfo({ type: 'file', video: { contentType: 'video/mp4; codecs="av01.0.12M.08"', width: 2560, height: 1440, bitrate: 5e6, framerate: 30 } })
        .then((r) => start(r.supported && r.smooth && r.powerEfficient ? '/assets/clips/hero-1440.mp4' : '/assets/clips/hero-1080.mp4'), () => start('/assets/clips/hero-1080.mp4'));
    } else start('/assets/clips/hero-1080.mp4');
  } else if (v) v.parentElement.classList.add('alone');
  const s = $('#waySandbox'); if (s) { s.dataset.src = '/assets/clips/sandbox.mp4'; if (!still) playInView(s); }
  // Hyperion's film comes in over its own first frame, as the meadow's does
  const h = $('#titanFilm');
  if (h && !still && !(navigator.connection && navigator.connection.saveData)) { h.dataset.src = innerWidth * (devicePixelRatio || 1) > 1400 ? '/assets/clips/boss-1080.mp4' : '/assets/clips/boss-720.mp4'; h.addEventListener('playing', () => h.classList.add('on'), { once: true }); playInView(h, $('#hyperion')); }
}

// ---------- the book of spells ----------
{
  const row = $('#row'), L = $('#leafL'), R = $('#leafR'), spread = $('#spread'), own = $('#own');
  let at = -1, turning = 0;
  // the row is in the page already, as links to each spell's own page: here a click turns the book to it instead
  [...row.children].forEach((b, i) => b.addEventListener('click', (e) => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return; e.preventDefault(); take(i); }));
  let inView = false;
  const film = () => { const v = $('video', L); if (!v) return; if (inView && !still) { if (!v.src) v.src = v.dataset.src; v.play().catch(() => {}); } else v.pause(); };
  function show(i) { const s = SPELLS[i]; L.innerHTML = left(s); R.innerHTML = right(s); if (own) { own.href = `/spells/${slug(s)}/`; own.textContent = `${s.name} has a page of its own`; } film(); }
  function take(i, quiet = false) {
    i = (i + SPELLS.length) % SPELLS.length; if (i === at) return;
    at = i; const s = SPELLS[i];
    [...row.children].forEach((b, k) => b.setAttribute('aria-selected', k === i ? 'true' : 'false'));
    if (row.scrollWidth > row.clientWidth) { const b = row.children[i]; row.scrollTo({ left: b.offsetLeft - (row.clientWidth - b.offsetWidth) / 2, behavior: quiet ? 'auto' : 'smooth' }); }
    document.documentElement.style.setProperty('--spell', s.colour); dispatchEvent(new CustomEvent('spell', { detail: s }));
    clearTimeout(turning);
    if (quiet || still) { show(i); return; }
    L.classList.add('turn'); R.classList.add('turn');
    turning = setTimeout(() => { show(i); requestAnimationFrame(() => { L.classList.remove('turn'); R.classList.remove('turn'); }); }, 230);
  }
  new IntersectionObserver(([e]) => { inView = e.isIntersecting; film(); }, { threshold: 0.15 }).observe(spread);
  addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || /^(INPUT|TEXTAREA)$/.test(e.target.tagName)) return;
    const near = spread.getBoundingClientRect(); if (near.bottom < -200 || near.top > innerHeight + 200) return;
    if (e.key === 'ArrowRight') take(at + 1); else if (e.key === 'ArrowLeft') take(at - 1);
    else if (KEYS[e.key]) take(SPELLS.findIndex((s) => s.key === KEYS[e.key]));
  });
  take(SPELLS.findIndex((s) => s.key === 'zenith'), true);
}

// ---------- what is coming: night over the hill, and noon behind it ----------
{
  const sec = $('#boss'), c = $('#heat'), scrap = $('#scrap');
  const gl = c.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'low-power' });
  let heat = 0, thud = 0, on = false, raf = 0, nextThud = 2.5, t0 = performance.now(), prog = null, U = {};
  if (gl) {
    const vs = 'attribute vec2 p; void main(){ gl_Position = vec4(p, 0.0, 1.0); }';
    const fs = `precision highp float;
      uniform vec2 uRes; uniform float uT, uHeat, uThud;
      float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
      float fbm(vec2 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * noise(p); p = p * 2.03 + 7.1; a *= 0.5; } return s; }
      float ridge(float x){ return 0.27 + 0.085 * fbm(vec2(x * 1.25 + 3.0, 1.0)) + 0.03 * fbm(vec2(x * 4.7, 9.0)) + 0.07 * exp(-pow((x - 0.34) * 1.7, 2.0)); }
      void main(){
        vec2 uv = gl_FragCoord.xy / uRes; float asp = uRes.x / uRes.y; vec2 q = vec2((uv.x - 0.5) * asp, uv.y); vec2 q0 = q;
        float wide = clamp(asp, 0.6, 2.2);
        // where the noon is: behind the hill, a little right of the middle, never over the top of it
        float sx = min(0.19 * wide, 0.27 * asp) + 0.014 * sin(uT * 0.19); vec2 sun = vec2(sx, ridge(sx) - 0.075 + 0.045 * uHeat + 0.012 * uThud);
        float near = exp(-length((q - sun) * vec2(0.8, 1.5)) * 2.6);
        // the air over it boils: everything seen through it wavers
        float boil = (0.35 + 0.65 * uHeat) * near;
        q.x += (noise(vec2(q.x * 26.0, q.y * 40.0 - uT * 1.9)) - 0.5) * 0.018 * boil;
        q.y += (noise(vec2(q.x * 30.0 + 9.0, q.y * 34.0 - uT * 2.4)) - 0.5) * 0.012 * boil;
        float h = ridge(q.x);
        float d = length(q - sun), up = q.y - h;
        // the night
        vec3 col = mix(vec3(0.085, 0.045, 0.12), vec3(0.018, 0.012, 0.035), smoothstep(0.2, 1.0, uv.y));
        vec2 sg = gl_FragCoord.xy / 15.0, si = floor(sg); float st = hash(si + 0.37);
        vec2 sp = fract(sg) - 0.5 - (vec2(hash(si + 3.1), hash(si + 8.7)) - 0.5) * 0.7;
        float star = step(0.95, st) * smoothstep(0.07 + 0.11 * fract(st * 31.0), 0.0, length(sp));
        col += vec3(1.0, 0.92, 0.8) * star * (0.45 + 0.55 * sin(uT * (0.8 + st * 2.0) + st * 40.0)) * smoothstep(0.34, 0.75, uv.y) * clamp(1.0 - near * 1.6, 0.0, 1.0);
        // the noon behind the hill: its light in the air, and long shafts of it thrown up past the ridge
        float pow_ = 0.5 + 0.5 * uHeat + 0.35 * uThud;
        float ang = atan(q.y - sun.y, q.x - sun.x);
        float shafts = pow(0.5 + 0.5 * sin(ang * 23.0 + sin(ang * 7.0 + uT * 0.21) * 2.2), 3.0) * (0.55 + 0.45 * noise(vec2(ang * 9.0, uT * 0.3)));
        vec3 hot = mix(vec3(1.0, 0.36, 0.07), vec3(1.0, 0.86, 0.55), exp(-d * 5.5));
        col += hot * pow_ * (exp(-d * 3.4) * 1.05 + exp(-d * 9.0) * 1.3 + shafts * exp(-d * 2.3) * 0.5);
        col += vec3(0.7, 0.12, 0.03) * pow_ * exp(-max(up, 0.0) * 5.5) * exp(-abs(q.x - sun.x) * 0.9) * 0.55;
        // sparks going up from behind it
        for (int i = 0; i < 2; i++) {
          vec2 g = vec2(q.x * (17.0 + float(i) * 9.0), q.y * 9.0 - uT * (0.5 + float(i) * 0.3)); vec2 id = floor(g), f = fract(g) - 0.5; float r = hash(id + float(i) * 7.0);
          f.x += sin(uT * 2.0 + r * 30.0) * 0.25; col += vec3(1.0, 0.55, 0.15) * step(0.86, r) * smoothstep(0.09, 0.0, length(f)) * near * 2.2 * (0.4 + 0.6 * uHeat) * step(0.0, up);
        }
        // the hill, black against it, its edge alight
        float hill = smoothstep(0.0025, -0.0025, up);
        vec2 qa = q; q = mix(q0, q, 0.22);
        float tx = sun.x - min(0.165 + 0.02 * wide, 0.36 * asp), th = ridge(tx) - 0.004, ax = abs(q.x - tx), ty = q.y - th;
        float tower = step(ax, 0.0085) * step(ty, 0.074) + step(ax, 0.0112) * step(0.074, ty) * step(ty, 0.081) + step(ax, 0.0112) * step(0.081, ty) * step(ty, 0.0865) * step(0.5, fract((q.x - tx) * 178.0 + 0.25));
        tower += step(abs(q.x - tx - 0.0045), 0.0045) * step(abs(ty - 0.098), 0.0035) + step(abs(q.x - tx), 0.0007) * step(0.081, ty) * step(ty, 0.102);
        float trees = 0.0;
        for (int i = 0; i < 7; i++) {
          float fi = float(i), x0 = sun.x + (hash(vec2(fi, 2.0)) - 0.62) * 0.95 * wide, r0 = 0.012 + 0.012 * hash(vec2(fi, 5.0));
          if (abs(x0 - tx) < 0.035) continue;
          vec2 c0 = vec2(x0, ridge(x0) + r0 * 1.25); vec2 dv = q - c0;
          trees = max(trees, smoothstep(0.002, -0.002, length(dv * vec2(1.0, 0.82)) - r0 * (0.86 + 0.28 * noise(vec2(atan(dv.y, dv.x) * 2.6 + fi * 9.0, fi)))));
          trees = max(trees, step(abs(q.x - x0), 0.0016) * step(q.y, c0.y) * step(ridge(x0) - 0.01, q.y));
        }
        hill = max(hill, max(clamp(tower, 0.0, 1.0), trees)); q = qa;
        vec3 ground = vec3(0.018, 0.01, 0.022) + vec3(0.2, 0.05, 0.01) * exp(min(up, 0.0) * 34.0) * pow_ * exp(-abs(q.x - sun.x) * 1.6);
        col = mix(col, ground, hill);
        col += vec3(1.0, 0.6, 0.25) * exp(-abs(up) * 260.0) * exp(-abs(q.x - sun.x) * 2.6) * pow_ * 0.9;
        // down into the dark at the foot of the page
        col = mix(col, vec3(0.027, 0.016, 0.035), smoothstep(0.16, 0.0, uv.y));
        col += (hash(gl_FragCoord.xy + uT) - 0.5) * 0.012;
        gl_FragColor = vec4(col, 1.0);
      }`;
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.warn(gl.getShaderInfoLog(s)); return s; };
    prog = gl.createProgram(); gl.attachShader(prog, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(prog);
    if (gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      gl.useProgram(prog); const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      const loc = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      for (const n of ['uRes', 'uT', 'uHeat', 'uThud']) U[n] = gl.getUniformLocation(prog, n);
    } else prog = null;
  }
  if (!prog) sec.style.background = 'radial-gradient(60% 40% at 62% 74%, #ff9a3c 0%, #a3300c 26%, #2a0b10 55%, #070409 100%)';
  const size = () => { const D = Math.min(devicePixelRatio || 1, 1.25), w = Math.round(c.clientWidth * D), h = Math.round(c.clientHeight * D); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } };
  let last = performance.now();
  const frame = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000), t = (now - t0) / 1000; last = now;
    const r = sec.getBoundingClientRect(); heat += (clamp((innerHeight - r.top) / (r.height + innerHeight * 0.2)) - heat) * Math.min(1, dt * 3);
    thud = Math.max(0, thud - dt * 1.6);
    if (!still && r.top < innerHeight * 0.55 && r.bottom > innerHeight * 0.5) {
      nextThud -= dt;
      if (nextThud <= 0) { nextThud = 4.6 - 1.9 * heat; thud = 1; sec.classList.remove('thud'); scrap.classList.remove('thud'); void sec.offsetWidth; sec.classList.add('thud'); scrap.classList.add('thud'); }
    }
    if (prog) { size(); gl.viewport(0, 0, c.width, c.height); gl.uniform2f(U.uRes, c.width, c.height); gl.uniform1f(U.uT, still ? 3 : t); gl.uniform1f(U.uHeat, still ? 0.7 : heat); gl.uniform1f(U.uThud, thud); gl.drawArrays(gl.TRIANGLES, 0, 3); }
    if (on && !document.hidden && !still) raf = requestAnimationFrame(frame);
  };
  new IntersectionObserver(([e]) => { const was = on; on = e.isIntersecting; if (on && !was) { last = performance.now(); cancelAnimationFrame(raf); raf = requestAnimationFrame(frame); } }, { threshold: 0 }).observe(sec);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && on) { last = performance.now(); raf = requestAnimationFrame(frame); } });
  addEventListener('resize', () => { if (still) requestAnimationFrame(frame); });
}
