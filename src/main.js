import * as THREE from 'three';
import { Renderer } from './core/renderer.js';
import { Input } from './core/input.js';
import { Environment, updateEnvironment, groundHeight } from './world/env.js';
import { Player } from './combat/player.js';
import { Boss } from './combat/boss.js';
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
const env = new Environment(scene);
env.heightAt = groundHeight;

const fx = new FXDirector(scene, { renderer: gfx, audio });
const player = new Player(scene, gfx.camera, {
  onEvent: (type, data) => {
    if (type === 'bowDraw') audio.sfx('bowDraw');
    if (type === 'bowRelease') player.pendingRelease = data;
    if (type === 'dodge') audio.sfx('dodge');
    if (type === 'perfectParry') duel?.onPerfectParry();
    if (type === 'playerHit') fx.damageTaken();
  },
});

const hud = new HUD();
hud.showHUD(false);
const screens = new Screens();

const boss = new Boss(scene, new THREE.Vector3(0, 0, -9), {
  onHitPlayer: (move) => duel?.onBossDamage(move),
  onEvent: (type, data) => duel?.onBossEvent(type, data),
});

const arrows = new ArrowSystem(scene, {
  env, boss, player, fx, audio,
  onBossHit: (arrow) => duel?.onBossHitArrow(arrow),
  onPlayerHit: (arrow) => { player.takeDamage(arrow.damage); audio.sfx('hurt'); fx.damageTaken(); },
});

const duel = new Duel({
  scene, player, boss, fx, audio, hud, screens, env, camera: gfx.camera, arrows,
});
duel.canvasLock = () => input.requestLock();

const elephants = new ElephantHerd(scene, { uTime: { value: 0 }, count: 7 });

canvas.addEventListener('click', () => { if (duel.state === GAME.FIGHT) input.requestLock(); });
hud.root.addEventListener('click', () => {});
document.addEventListener('pointerlockchange', () => {
  if (!input.locked && duel.state === GAME.FIGHT) duel.pause();
});

// ------------------------------------------------------------------ loop
const clock = new THREE.Clock();
let acc = 0;
const FIXED = 1 / 60;

function frame() {
  requestAnimationFrame(frame);
  const rawDt = Math.min(0.05, clock.getDelta());
  const time = clock.elapsedTime;

  const ts = duel.state === GAME.FIGHT ? fx.timeScale : 1;
  const dt = rawDt * ts;
  acc += dt;
  while (acc >= FIXED) {
    duel.update(FIXED * ts, FIXED, input);
    acc -= FIXED;
  }
  // fx keeps running at scaled speed so impacts slow down too
  fx.update(rawDt * Math.max(ts, 0.25));
  updateEnvironment(time, 0.4 + Math.sin(time * 0.3) * 0.3);
  env.update(time, rawDt);
  elephants.update(time);
  input.endFrame();
  gfx.render(time);
}
frame();
