import * as THREE from 'three';
import { Renderer } from './core/renderer.js';
import { Input } from './core/input.js';
import { Environment } from './world/env.js';
import { Player } from './combat/player.js';
import { ArrowSystem } from './combat/arrows.js';
import { FXDirector } from './fx/fx.js';
import { AudioEngine } from './audio/audio.js';
import { ElephantHerd } from './army/elephants.js';
import { HUD, Screens } from './ui/hud.js';
import { Arena, ARENA_STATE } from './arena/arena.js';
import { TitleVFX } from './arena/titlevfx.js';
import { Destruction } from './world/destruction.js';
import { NatureFX } from './fx/nature.js';
import { installNavigation } from './ui/navigation.js';
import { preloadCharacters } from './world/character.js';

// start downloading the Vampire Noble GLB variants right away so the first
// fight spawns instantly (hero = player + 1v1 opponent, low = allies / crowd)
preloadCharacters(['hero', 'low']);

const canvas = document.createElement('canvas');
canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;display:block;touch-action:none';
document.getElementById('app').appendChild(canvas);

// Quality is picked from the GPU and screen size ('auto'), then the dynamic
// resolution scaler adapts further while playing. If WebGL is unavailable
// (very old Android WebView / blocked GPU) show a readable message instead of
// a blank page.
let gfx;
try {
  gfx = new Renderer(canvas, { quality: 'auto' });
} catch (err) {
  document.getElementById('app').innerHTML = '<div style="position:fixed;inset:0;display:flex;align-items:center;'
    + 'justify-content:center;text-align:center;padding:24px;color:#f6e2b8;background:#070403;'
    + 'font:600 15px/1.6 Cinzel,Georgia,serif;letter-spacing:.08em">'
    + 'This device or browser cannot run WebGL 2.<br>Please open Astra Yug in Chrome, Safari 15+ or Edge '
    + 'with hardware acceleration enabled.</div>';
  throw err;
}
const scene = new THREE.Scene();
gfx.setScene(scene);

const input = new Input(canvas);
const audio = new AudioEngine();
// iOS/Android audio needs the context created/resumed inside a real user
// gesture (touch, click or key). Do it on the very first interaction.
let exited = false;
const unlockAudio = () => {
  if (exited) return;
  try {
    audio.init();
    audio.resume();
    if (input.touchMode) audio.ctx?.resume?.().catch(() => {});
  } catch { /* ignore */ }
};
window.addEventListener('touchstart', unlockAudio, { capture: true, passive: true });
window.addEventListener('touchend', unlockAudio, { capture: true, passive: true });
window.addEventListener('pointerdown', unlockAudio, { capture: true, passive: true });
window.addEventListener('keydown', unlockAudio, { capture: true });
// iOS Safari pinch-zoom / double-tap zoom inside the game surface
for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) {
  document.addEventListener(ev, (e) => e.preventDefault(), { passive: false });
}
const env = new Environment(scene, { renderer: gfx.renderer, camera: gfx.camera, gfx });

const fx = new FXDirector(scene, { renderer: gfx, camera: gfx.camera, audio });
// grass / flowers / petals are excluded from the GTAO depth+normal prepass
// (points & sprites are already skipped by the pass itself).
gfx.setAOExclude(env.aoExclude);
const player = new Player(scene, gfx.camera, {
  fx,
  audio,
  onEvent: (type, data) => {
    if (type === 'focusOn') audio.sfx('focusOn');
    if (type === 'dodge') audio.sfx('dodge');
    if (type === 'jump') audio.sfx('jump');
    if (type === 'land') {
      audio.sfx('land');
      // dust puff under the feet on landing
      const gy = 0.08;
      fx.dustBurst({ x: player.pos.x, y: gy + 0.1, z: player.pos.z }, { count: 8, color: 0xa08c6c, speed: 2.4, size: 1.4, life: 0.8, up: 0.25, spread: 0.7 });
      fx.pulseRing(new THREE.Vector3(player.pos.x, gy, player.pos.z), 1.7, 0xd9c08a, 0.32, gy);
    }
    if (type === 'step') {
      const run = !!data?.run;
      audio.sfx('step', { gain: run ? 0.95 : 0.55 });
      if (run) fx.dustBurst({ x: player.pos.x, y: 0.1 + player.feetY, z: player.pos.z }, { count: 2, color: 0x9a8768, speed: 1.2, size: 1.1, life: 0.55, up: 0.18, spread: 0.4 });
    }
    if (type === 'parry') audio.sfx('parryReady', { gain: 0.7 });
    if (type === 'viewToggle') {
      audio.sfx('focusOn', { gain: 0.5 });
      hud?.toast?.(data?.thirdPerson ? 'THIRD PERSON' : 'FIRST PERSON', data?.thirdPerson ? 'V switches back to first person' : 'V switches back to third person', 900);
    }
    if (type === 'playerHit') {
      audio.sfx('hurt');
      fx.damageTaken();
    }
  },
});

const hud = new HUD();
hud.showHUD(false);
if (input.touchMode) hud.setTouchMode(true);
const screens = new Screens();

const destruction = new Destruction(scene, { env, fx, audio, camera: gfx.camera, gfx });
const nature = new NatureFX(scene, { fx, camera: gfx.camera });

const arrows = new ArrowSystem(scene, {
  env, fx, audio, destruction,
  onBossHit: () => {},
  onPlayerHit: (arrow) => arena?.onPlayerHit(arrow),
  onFighterHit: (arrow, target) => arena?.onFighterHit(arrow, target),
  onAstraGround: (point, astra) => arena?.onAstraGround(point, astra),
  getCombatants: () => arena?.combatants ?? [],
});

const titleVfx = new TitleVFX(scene, { center: new THREE.Vector3(10.5, 6.6, -14) });
titleVfx.setVisible(true);

const arena = new Arena({
  scene, player, fx, audio, hud, screens, env, camera: gfx.camera, arrows, input, titleVfx, destruction, nature,
});
arena.canvasLock = () => input.requestLock();

const elephants = new ElephantHerd(scene, { uTime: { value: 0 }, count: 7 });
arena.elephants = elephants; // big astras startle the herd

canvas.addEventListener('click', () => { if (arena.state === ARENA_STATE.FIGHT) input.requestLock(); });
document.addEventListener('pointerlockchange', () => {
  if (!input.locked && arena.state === ARENA_STATE.FIGHT && !input.touchMode) arena.pause();
});
// Pointer lock needs a real user gesture. Request it inside the key event so
// Enter-to-start and Esc-to-resume work without an extra click.
window.addEventListener('keydown', (e) => {
  if (e.code === 'Enter' && arena.state === ARENA_STATE.TITLE && screens.state === 'title' && !e.target?.closest?.('input,textarea,button')) input.requestLock();
  if (e.code === 'Escape' && arena.state === ARENA_STATE.PAUSE) input.requestLock();
});

// ---- mobile lifecycle: rotate hint, background pause, GL context loss -----
const rotHint = document.createElement('div');
rotHint.textContent = 'Rotate to landscape for the best view';
rotHint.style.cssText = 'position:fixed;left:50%;top:68%;transform:translateX(-50%);z-index:55;padding:8px 16px;border-radius:18px;background:rgba(10,7,4,.84);border:1px solid rgba(215,168,59,.6);color:#f6e2b8;font:600 12px Cinzel,Georgia,serif;letter-spacing:.12em;text-align:center;pointer-events:none;display:none;max-width:88vw';
document.body.appendChild(rotHint);
function updateRotHint() {
  const portrait = window.innerHeight > window.innerWidth * 1.08;
  const show = input.touchMode && portrait && (arena.state === ARENA_STATE.FIGHT || arena.state === ARENA_STATE.PAUSE);
  rotHint.style.display = show ? 'block' : 'none';
}
window.addEventListener('resize', updateRotHint);
let rotationTimer;
window.addEventListener('orientationchange', () => { clearTimeout(rotationTimer); if (!exited) rotationTimer = setTimeout(updateRotHint, 250); });

document.addEventListener('visibilitychange', () => {
  updateRotHint();
  if (document.hidden) {
    if (arena.state === ARENA_STATE.FIGHT) arena.pause();
    audio.ctx?.suspend?.();
  } else if (arena.state === ARENA_STATE.FIGHT) {
    audio.resume();
  }
});

const glLost = document.createElement('div');
glLost.textContent = 'Graphics context lost — restoring…';
glLost.style.cssText = 'position:fixed;inset:0;z-index:80;display:none;align-items:center;justify-content:center;background:#070403;color:#f6e2b8;font:700 16px Cinzel,Georgia,serif;letter-spacing:.14em;text-align:center;padding:20px';
document.body.appendChild(glLost);
window.addEventListener('webgl-lost', () => {
  glLost.style.display = 'flex';
  if (arena.state === ARENA_STATE.FIGHT) arena.pause();
});

window.__arena = { THREE, gfx, scene, env, arena, player, fx, arrows, audio, input, elephants, titleVfx, destruction, nature };

// ---- optional performance overlay (?stats=1 or F3) -------------------------
const statsEl = document.createElement('div');
statsEl.style.cssText = 'position:fixed;left:8px;top:8px;z-index:60;font:11px/1.45 ui-monospace,Consolas,monospace;color:#e8f0e0;background:rgba(8,10,8,0.68);padding:6px 9px;border-radius:4px;white-space:pre;pointer-events:none;display:none';
document.body.appendChild(statsEl);
let statsOn = false;
try { statsOn = new URLSearchParams(location.search).get('stats') === '1'; } catch { /* ignore */ }
statsEl.style.display = statsOn ? 'block' : 'none';
window.addEventListener('keydown', (e) => {
  if (e.code === 'F3') { statsOn = !statsOn; statsEl.style.display = statsOn ? 'block' : 'none'; e.preventDefault(); }
});
// Light/program-count invariants: the fixed point-light pool + shader warmup
// keep these constant during combat. Checked every 20th frame and logged once
// in dev so a regression shows up immediately.
const _inv = { lights: 0, programs: 0, ready: false, frame: 0, warned: 0, grew: 0 };
function checkInvariants() {
  if (arena.state !== ARENA_STATE.FIGHT) return;
  let lights = 0;
  scene.traverseVisible((o) => { if (o.isLight) lights++; });
  const programs = gfx.renderer.info.programs.length;
  if (!_inv.ready) { _inv.ready = true; _inv.lights = lights; _inv.programs = programs; return; }
  if (lights !== _inv.lights && !_inv.warned) {
    _inv.warned = 1;
    console.warn('[invariants] visible light count changed mid-fight:', _inv.lights, '->', lights);
  }
  if (programs > _inv.programs + 2) {
    // one-time first-use compiles are expected; re-baseline and only warn if it
    // keeps growing (the per-cast recompile bug this invariant guards against)
    _inv.programs = programs;
    _inv.grew++;
    if (_inv.grew > 4 && !_inv.warned) {
      _inv.warned = 1;
      console.warn('[invariants] shader programs keep growing during combat:', programs);
    }
  }
}

let _statT = 0;
function updateStats(rawDt) {
  if (!statsOn) return;
  _statT -= rawDt;
  if (_statT > 0) return;
  _statT = 0.25;
  const info = gfx.renderer.info;
  let lights = 0;
  scene.traverseVisible((o) => { if (o.isLight) lights++; });
  const p = gfx.perf;
  statsEl.textContent = [
    `fps ${p.fps.toFixed(0)}   ${p.ms.toFixed(1)} ms`,
    `scale ${p.scale.toFixed(2)}  tier ${p.tier}  dpr ${gfx.dpr.toFixed(2)}  ${gfx.quality}${gfx.autoQuality ? ' (auto)' : ''}`,
    `draw ${framesDrawn}/${_inv.frame}  raf ${rafEmaMs.toFixed(1)} ms`,
    `draws ${info.render.calls}  tris ${(info.render.triangles / 1000).toFixed(0)}k`,
    `programs ${info.programs.length}  lights ${lights}  aa ${gfx.aaSamples > 0 ? gfx.aaSamples + 'x' : 'fxaa'}`,
    `particles ${fx.sparks.count + fx.dust.count}`,
  ].join('\n');
}

// ------------------------------------------------------------------ loop
const timer = new THREE.Timer();
let raf = 0;
let acc = 0;
let gameTime = 0;
let warmed = false;
let warmGroup = null;
let warmFrames = 0;
const FIXED = 1 / 60;
// 120 Hz phone screens: the simulation runs at 60 Hz, so draw once per
// simulation step instead of twice — same smoothness, half the GPU work/heat.
let rafEmaMs = 16.7;
let framesDrawn = 0;
let _altDraw = false;

function frame(now) {
  if (exited) return;
  raf = requestAnimationFrame(frame);
  timer.update(now);
  navigation.update();
  if (document.hidden) { acc = 0; input.reset(); return; }
  // Timer can report a negative first delta (rAF timestamp predates the timer
  // start). Clamp both ends so shake/slow-mo and the fixed step never go wild.
  const rawDt = Math.max(0, Math.min(0.05, timer.getDelta()));
  // independent rAF cadence estimate (used only on touch devices)
  if (input.touchMode) rafEmaMs = rafEmaMs * 0.94 + Math.min(50, rawDt * 1000) * 0.06;
  const fighting = arena.state === ARENA_STATE.FIGHT;
  let consumedInput = !fighting;
  let simStepRan = false;

  // Hit-stop freezes the fight for a few frames while screen shake/flash run on.
  const ts = arena.state === ARENA_STATE.PAUSE ? 0 : fighting && !arena.online ? (fx.hitStop > 0 ? 0 : fx.timeScale) : 1;
  // Scaled simulation dt + accumulated game time: particles, shaders, wind,
  // grass and destruction all slow together in slow-motion.
  const simDt = rawDt * ts;
  gameTime += simDt;

  if (fighting) {
    acc = Math.min(acc + simDt, FIXED * 3); // cap catch-up: 5 steps caused spiral hitches on phones
    // Edge-triggered input (T / Escape / Q / number keys) must be seen only
    // once per frame even when several fixed sub-steps run.
    let firstStep = true;
    while (acc >= FIXED) {
      arena.update(FIXED, FIXED, firstStep ? input : input.repeatView());
      firstStep = false; consumedInput = true; simStepRan = true;
      acc -= FIXED;
      if (arena.state !== ARENA_STATE.FIGHT) break;
    }
    // background music has been removed (tickMusic is a no-op)
  } else {
    acc = 0;
    arena.update(rawDt, rawDt, input);
  }

  // fx timers run on real time, its particles/shaders on scaled game time
  fx.update(rawDt, simDt, gameTime);
  nature.update(simDt, gameTime);
  destruction.update(simDt);
  env.update(gameTime, simDt, gfx.camera);
  audio.updateListener(gfx.camera);
  elephants.update(gameTime);
  if (titleVfx.group.visible) titleVfx.update(rawDt, gameTime);
  hud.setLockHint(arena.state === ARENA_STATE.FIGHT && !input.locked && !input.touchMode);
  if (consumedInput) input.endFrame();
  // On a 100 Hz+ touch display only draw when the 60 Hz simulation advanced
  // (or outside a fight), so each rendered frame carries a new sim state.
  const highHz = input.touchMode && rafEmaMs < 10.2;
  let doDraw;
  if (!highHz) doDraw = true;
  else if (fighting) doDraw = simStepRan;
  else { _altDraw = !_altDraw; doDraw = _altDraw; }
  if (doDraw) { gfx.render(scene, gfx.camera, gameTime, rawDt); framesDrawn++; }
  updateStats(rawDt);
  // Scene-wide light/program traversal is a debug aid only: running it every
  // 20 frames caused periodic hitches on phones for no gameplay benefit.
  _inv.frame++;
  if (statsOn && (_inv.frame % 20) === 0) checkInvariants();
  if ((_inv.frame % 60) === 1) updateRotHint();

  // One-time shader warmup: a hidden group holding every lazily built effect
  // material is really rendered for two frames a few frames in (shadow maps
  // and lights are initialised by then), then removed. The first cast of every
  // astra reuses the compiled shader programs instead of stalling the frame.
  if (!warmed && gfx._frame >= 3) {
    warmed = true;
    try {
      const extra = [arena.blackHoles?._jetTemplate, ...Object.values(nature._tmpl || {})];
      const anj = arena.powers?._anjAssets?.();
      if (anj) extra.push(anj.gold, anj.flame, anj.flame2, anj.dark);
      // first-use ground/impact materials so casting never compiles a shader mid-fight
      if (destruction.craters?.[0]) extra.push(destruction.craters[0].bowl.material, destruction.craters[0].crack.material);
      if (destruction.fissures?.[0]) extra.push(destruction.fissures[0].mesh.material);
      if (arena.elements?.puddleMat) extra.push(arena.elements.puddleMat);
      warmGroup = fx.prewarm(scene, extra);
    } catch { /* warmup is best-effort */ }
  }
  if (warmGroup && ++warmFrames >= 2) {
    scene.remove(warmGroup);
    warmGroup.userData.geo?.dispose?.();
    warmGroup = null;
  }
}
function exitGame() {
  if (exited) return;
  exited = true; cancelAnimationFrame(raf); clearTimeout(rotationTimer);
  arena.toTitle(); arena.state = 'exit';
  clearTimeout(screens._hideTimer); clearTimeout(hud.toastTimer); hud.dispose?.();
  navigation.dispose(); input.reset(); input.dispose(); audio.dispose();
  window.removeEventListener('touchstart', unlockAudio, true);
  window.removeEventListener('pointerdown', unlockAudio, true);
  window.removeEventListener('keydown', unlockAudio, true);
  const geometries = new Set(), materials = new Set(), textures = new Set();
  scene.traverse(o => {
    if (o.geometry) geometries.add(o.geometry);
    for (const m of Array.isArray(o.material) ? o.material : o.material ? [o.material] : []) {
      materials.add(m); for (const v of Object.values(m)) if (v?.isTexture) textures.add(v);
    }
  });
  for (const g of geometries) g.dispose(); for (const m of materials) m.dispose(); for (const x of textures) x.dispose();
  gfx.dispose(); scene.clear(); timer.dispose?.(); canvas.remove();
  rotHint.remove(); statsEl.remove(); glLost.remove();
  screens.state = 'exit';
  const screen = screens._screen('<section><h1 style="font-size:40px">FIELD AT REST</h1><p>The game, audio and online connection have stopped. This tab can now be closed.</p><button id="play-again">PLAY AGAIN</button></section>');
  screen.querySelector('#play-again').onclick = () => location.reload();
}
const navigation = installNavigation({ arena, screens, input, audio, exit: exitGame });
frame();
