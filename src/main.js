import * as THREE from 'three';
import { Renderer } from './core/renderer.js';
import { Input } from './core/input.js';
import { Environment } from './world/env.js';
import { ArenaLandmarks } from './world/arena.js';
import { Player } from './combat/player.js';
import { ArenaRival } from './combat/rival.js';
import { ArrowSystem } from './combat/arrows.js';
import { FXDirector } from './fx/fx.js';
import { AudioEngine } from './audio/audio.js';
import { ElephantHerd } from './army/elephants.js';
import { HUD, Screens } from './ui/hud.js';
import { Duel, GAME } from './core/duel.js';
import { clamp } from './core/math.js';

const canvas = document.createElement('canvas');
canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;display:block;touch-action:none';
document.getElementById('app').appendChild(canvas);

const gfx = new Renderer(canvas, { quality: 'high' });
const scene = new THREE.Scene();
gfx.setScene(scene);

const input = new Input(canvas);
const audio = new AudioEngine();
const env = new Environment(scene, { renderer: gfx.renderer, camera: gfx.camera, gfx });
const arena = new ArenaLandmarks(scene);

const fx = new FXDirector(scene, { renderer: gfx, camera: gfx.camera, audio });
// grass / flowers / petals are excluded from the GTAO depth+normal prepass
// (points & sprites are already skipped by the pass itself).
gfx.setAOExclude(env.aoExclude);
const player = new Player(scene, gfx.camera, {
  fx,
  arena,
  audio,
  onEvent: (type) => {
    if (type === 'bowDraw') audio.sfx('bowDraw');
    if (type === 'dodge') audio.sfx('dodge');
  },
});

const hud = new HUD();
hud.showHUD(false);
const screens = new Screens();

const boss = new ArenaRival(scene, new THREE.Vector3(0, 0, -9), {
  fx,
  arena,
  audio,
  gfx,
  onHitPlayer: (move) => duel?.onBossDamage(move),
  onEvent: (type, data) => duel?.onBossEvent(type, data),
  onFireArrow: (opts) => arrows.spawn({
    origin: opts.origin, dir: opts.dir, speed: opts.speed, power: opts.power,
    damage: opts.damage, fromBoss: true, kind: 'normal', astra: null,
  }),
});

const arrows = new ArrowSystem(scene, {
  env, arena, boss, player, fx, audio,
  onBossHit: (arrow) => duel?.onBossHitArrow(arrow),
  onPlayerHit: (arrow) => duel?.onBossArrowHit(arrow),
});

const duel = new Duel({
  scene, player, boss, fx, audio, hud, screens, env, arena, camera: gfx.camera, arrows,
});
duel.canvasLock = () => input.requestLock();

const elephants = new ElephantHerd(scene, { uTime: { value: 0 }, count: 7 });

canvas.addEventListener('click', () => { if (duel.state === GAME.FIGHT) input.requestLock(); });
hud.root.addEventListener('click', () => {});
document.addEventListener('pointerlockchange', () => {
  if (!input.locked && duel.state === GAME.FIGHT) duel.pause();
});

window.__astrafall = { gfx, scene, env, arena, duel, player, boss, fx, arrows, input, elephants };

// ------------------------------------------------------------------ loop
const timer = new THREE.Timer();
let acc = 0;
const FIXED = 1 / 60;

function frame(now) {
  requestAnimationFrame(frame);
  timer.update(now);
  const rawDt = Math.min(0.05, timer.getDelta());
  const time = timer.getElapsed();

  const ts = duel.state === GAME.FIGHT ? fx.timeScale : 1;
  const dt = rawDt * ts;
  acc += dt;
  while (acc >= FIXED) {
    duel.update(FIXED * ts, FIXED, input);
    acc -= FIXED;
  }
  // fx keeps running at scaled speed so impacts slow down too
  fx.update(rawDt * Math.max(ts, 0.25), time);
  env.update(time, rawDt, gfx.camera);
  arena.update(rawDt, time);
  elephants.update(time);
  input.endFrame();
  gfx.render(scene, gfx.camera, time, rawDt);
}
frame();
