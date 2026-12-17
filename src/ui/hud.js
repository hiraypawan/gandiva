// HUD & screens (DOM overlay): health bar, astra wheel hotbar, boss bar,
// combo counter, damage numbers, titles, pause, victory and defeat.

import { ASTRAS } from '../combat/astras.js';

const css = `
  :root {
    --gold: #d7a83b; --parch: #f3e4c2; --ink: #1b1108;
    --saffron: #ff8a1e; --blood: #9d2b1c; --indigo: #2a2a52; --jade: #5fa87a;
  }
  .hud { position: fixed; inset: 0; pointer-events: none; z-index: 10;
    font-family: 'Cormorant Garamond', Georgia, serif; color: var(--parch);
    text-shadow: 0 1px 3px rgba(0,0,0,.8); user-select: none; }
  .hud * { box-sizing: border-box; }
  .hud::before { content: ''; position: absolute; left: 0; right: 0; bottom: 0; height: 148px;
    background: linear-gradient(to top, rgba(8,5,2,.62) 0%, rgba(8,5,2,.32) 42%, rgba(8,5,2,0) 100%); }
  .hud .cinzel { font-family: 'Cinzel', Georgia, serif; letter-spacing: .06em; }

  /* player bars */
  .hud-bottom-left { position: absolute; left: 24px; bottom: 18px; width: min(252px, 22vw); }
  .hud-name { display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 5px; }
  .hud-name .n { font-size: 16px; letter-spacing: .14em; color: #f6e7c6; }
  .hud-name .t { font-size: 11px; color: #e8b565; }
  .bar { position: relative; height: 12px; border: 1px solid rgba(215,168,59,.65);
    background: linear-gradient(#2a1a0e, #1a1008); border-radius: 3px; overflow: hidden;
    box-shadow: 0 2px 10px rgba(0,0,0,.5), inset 0 0 8px rgba(0,0,0,.6); }
  .bar + .bar { margin-top: 4px; height: 7px; }
  .bar .fill { position: absolute; inset: 0; transform-origin: left; transition: transform .12s linear; }
  .bar .hp { background: linear-gradient(90deg, #7a1a10, #d0442c 60%, #ff7a4a); }
  .bar .hp.ghost { background: #f2d9a0; opacity: .5; transition: transform .9s ease-out; }
  .bar .prana { background: linear-gradient(90deg, #2c6a8a, #5fc1d6); }
  .bar .focus-energy { background: linear-gradient(90deg, #8a5a10, #f0c050, #fff2c0); }
  .bar .momentum { background: linear-gradient(90deg, #5a1a4a, #b0489a, #ffb0e6); }
  .bar .tick { position: absolute; inset: 0; background: repeating-linear-gradient(90deg, transparent 0 19px, rgba(0,0,0,.35) 19px 20px); }

  /* astra hotbar */
  .hud-hotbar { position: absolute; left: 50%; bottom: 14px; transform: translateX(-50%);
    display: flex; gap: 3px; align-items: flex-end; }
  .slot { width: 42px; height: 46px; border-radius: 6px; position: relative;
    border: 1px solid rgba(215,168,59,.55); background: radial-gradient(circle at 50% 30%, rgba(60,40,20,.85), rgba(20,12,6,.92));
    box-shadow: 0 3px 12px rgba(0,0,0,.55); display: flex; align-items: center; justify-content: center;
    transition: transform .12s ease, border-color .2s, box-shadow .2s; overflow: hidden; }
  .slot .key { position: absolute; top: 2px; left: 4px; font: 9px 'Cinzel', serif; color: #e9c27e; opacity: .9; }
  .slot .glyph { font-size: 18px; line-height: 1; margin-top: -5px; filter: drop-shadow(0 0 6px currentColor); }
  .slot .nm { position: absolute; bottom: 2px; width: 100%; text-align: center; font-size: 7px;
    letter-spacing: 0; color: #ecd9b0; opacity: .88; white-space: nowrap; }
  .slot .cd { position: absolute; inset: 0; background: rgba(5,3,2,.72); transform-origin: bottom; }
  .slot .cdtext { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center;
    font: 13px 'Cinzel', serif; color: #ffe6b0; }
  .slot.locked { opacity: .45; filter: saturate(.2); }
  .slot.ready { border-color: rgba(255,220,140,.9); box-shadow: 0 0 18px rgba(255,190,80,.35), 0 3px 12px rgba(0,0,0,.55); }
  .slot.fire { transform: translateY(-4px) scale(1.07); border-color: #ffd27a;
    box-shadow: 0 0 26px rgba(255,140,40,.6); }
  .slot.fire .cd { background: rgba(255,120,30,.25); }

  /* boss bar */
  .hud-boss { position: absolute; top: 22px; left: 50%; transform: translateX(-50%); width: min(640px, 62vw); opacity: 0; transition: opacity .5s; }
  .hud-boss.show { opacity: 1; }
  .boss-top { display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 5px; }
  .boss-name { font: 700 20px 'Cinzel', serif; letter-spacing: .22em; color: #f6e2b8; }
  .boss-title { font-size: 14px; font-style: italic; color: #e8a35a; }
  .boss-bar { position: relative; height: 13px; border: 1px solid rgba(215,168,59,.6);
    background: #160b06; border-radius: 2px; overflow: hidden; box-shadow: 0 2px 14px rgba(0,0,0,.6); }
  .boss-bar .fill { position: absolute; inset: 0; transform-origin: left;
    background: linear-gradient(90deg, #5a0e08, #b02a14 55%, #ff5a2a); transition: transform .25s ease-out; }
  .boss-bar .ghost { position: absolute; inset: 0; transform-origin: left; background: #ffd9a0; opacity: .45; transition: transform 1.2s ease-out; }
  .boss-phase { display: flex; gap: 8px; justify-content: center; margin-top: 6px; }
  .boss-phase i { width: 34px; height: 3px; background: rgba(255,255,255,.15); border-radius: 2px; }
  .boss-phase i.on { background: var(--gold); box-shadow: 0 0 8px var(--gold); }

  /* crosshair */
  .hud-cross { position: absolute; left: 50%; top: 50%; width: 34px; height: 34px; transform: translate(-50%, -50%);
    opacity: .9; transition: transform .1s; }
  .hud-cross .d { position: absolute; left: 50%; top: 50%; background: rgba(255,240,210,.85); }
  .hud-cross .d.h { width: 10px; height: 1.5px; margin-left: -5px; margin-top: -.75px; }
  .hud-cross .d.v { width: 1.5px; height: 10px; margin-left: -.75px; margin-top: -5px; }
  .hud-cross .dot { position: absolute; left: 50%; top: 50%; width: 3px; height: 3px; border-radius: 50%;
    background: #ffd27a; transform: translate(-50%,-50%); }
  .hud-cross .ring { position: absolute; inset: 0; border: 1px solid rgba(255,220,160,.35); border-radius: 50%;
    transform: scale(var(--ring-scale, 1)); transition: transform .15s; }
  .hud-cross.on-target .ring { border-color: rgba(255,90,60,.8); }
  .hud-cross.on-target .dot { background: #ff5a3c; }

  /* combo */
  .hud-combo { position: absolute; right: 30px; top: 26%; text-align: right; opacity: 0; transform: translateX(12px);
    transition: opacity .2s, transform .2s; }
  .hud-combo.show { opacity: 1; transform: none; }
  .hud-combo .n { font: 900 46px 'Cinzel', serif; color: #ffe2a0; line-height: 1; text-shadow: 0 0 22px rgba(255,150,40,.6); }
  .hud-combo .l { font-size: 15px; letter-spacing: .3em; color: #e8a35a; }
  .hud-combo .time { height: 3px; background: linear-gradient(90deg, transparent, #ffb04a); margin-top: 4px; transform-origin: right; }

  /* toasts / titles */
  .hud-toast { position: absolute; left: 50%; top: 30%; transform: translate(-50%, 8px); text-align: center;
    opacity: 0; transition: opacity .4s, transform .4s; }
  .hud-toast.show { opacity: 1; transform: translate(-50%, 0); }
  .hud-toast .big { font: 900 34px 'Cinzel', serif; letter-spacing: .18em; color: #ffe6b0;
    text-shadow: 0 0 30px rgba(255,160,60,.55), 0 3px 5px rgba(0,0,0,.9); }
  .hud-toast .sub { font-size: 17px; font-style: italic; color: #f0c890; margin-top: 2px; }

  .hud-keys { position: absolute; right: 18px; bottom: 18px; max-width: 214px; text-align: right; font-size: 10.5px; color: rgba(246,231,198,.7); line-height: 1.6; }
  .hud-keys b { color: #f0c890; font-family: 'Cinzel', serif; font-weight: 700; }
  @media (max-width: 1100px) {
    .hud-keys { display: none; }
  }
  @media (max-width: 1060px) {
    .hud-hotbar { transform: translateX(-50%) scale(.86); transform-origin: 50% 100%; }
    .hud-bottom-left { width: min(252px, 30vw); }
  }
  @media (max-width: 760px) {
    .hud-hotbar { transform: translateX(-50%) scale(.68); }
    .hud-bottom-left { width: 40vw; }
  }

  .hud-focus { position: absolute; left: 50%; top: calc(50% + 40px); width: 120px; height: 4px;
    transform: translateX(-50%); background: rgba(0,0,0,.4); border: 1px solid rgba(215,168,59,.4); opacity: 0; transition: opacity .3s; }
  .hud-focus.show { opacity: 1; }
  .hud-focus .f { height: 100%; background: linear-gradient(90deg, #2c6a8a, #8fd8ea); transform-origin: left; }

  .vignette-flash { position: fixed; inset: 0; pointer-events: none; z-index: 9; opacity: 0; }

  /* full screens */
  .screen { position: fixed; inset: 0; z-index: 20; display: flex; flex-direction: column;
    align-items: center; justify-content: center; text-align: center; color: var(--parch);
    font-family: 'Cormorant Garamond', Georgia, serif;
    background: radial-gradient(ellipse at 50% 38%, rgba(20,14,8,.58), rgba(6,4,2,.9) 82%);
    transition: opacity .6s; }
  .screen.hidden { opacity: 0; pointer-events: none; }
  .screen.title { align-items: flex-start; text-align: left;
    padding: 18px clamp(22px, 7vw, 112px); justify-content: center; overflow: hidden auto;
    background: linear-gradient(90deg, rgba(6,8,14,.94) 0%, rgba(7,9,15,.82) 31%, rgba(7,9,15,.42) 58%, rgba(7,9,15,.06) 82%), radial-gradient(ellipse at 70% 52%, rgba(29,103,111,.15), transparent 48%); }
  .screen.title::before { content:''; position:absolute; inset:0; pointer-events:none; opacity:.28;
    background: repeating-linear-gradient(0deg, transparent 0 79px, rgba(173,222,207,.075) 80px), repeating-linear-gradient(90deg, transparent 0 79px, rgba(173,222,207,.075) 80px);
    mask-image:linear-gradient(90deg,#000,transparent 86%); }
  .screen.title .fade-in { position:relative; z-index:2; max-width:720px; padding:clamp(20px,3.2vw,42px); border:1px solid rgba(156,224,212,.18);
    background:linear-gradient(125deg,rgba(9,17,22,.78),rgba(10,15,20,.48)); box-shadow:0 24px 90px rgba(0,0,0,.35),inset 0 1px rgba(255,255,255,.05); backdrop-filter:blur(12px); }
  .screen.title .title-kicker { display:flex; align-items:center; gap:12px; margin-bottom:18px; font:600 10px 'Cinzel',serif; letter-spacing:.32em; color:#8fd7ca; }
  .screen.title .title-kicker::before { content:''; width:30px; height:1px; background:#8fd7ca; box-shadow:0 0 12px #69d5c4; }
  .screen.title h2 { margin:0 0 12px; color:#9fd9cf; letter-spacing:.3em; font-size:clamp(11px,1vw,14px); }
  .screen.title h1 { font:900 clamp(48px,7.4vw,98px) 'Cinzel',serif; letter-spacing:.055em; line-height:.92; margin:0;
    color:#f5f2dc; background:linear-gradient(100deg,#fff9df 8%,#c9e7d7 48%,#e8b970 90%); -webkit-background-clip:text; background-clip:text; -webkit-text-fill-color:transparent;
    filter:drop-shadow(0 4px 20px rgba(62,208,191,.15)); }
  .screen.title .title-rule { width:min(360px,70%); height:1px; margin:20px 0 0; background:linear-gradient(90deg,#8fd7ca,rgba(143,215,202,0)); }
  .screen.title .lore { margin:18px 0 0; max-width:495px; font-size:clamp(15px,1.25vw,18px); line-height:1.55; color:#d8e2d6; text-shadow:0 2px 10px rgba(0,0,0,.8); }
  .screen.title .mode-grid { display:grid; grid-template-columns:1fr 1fr; gap:10px; margin-top:26px; max-width:590px; }
  .screen.title .mode-card { position:relative; display:flex; flex-direction:column; align-items:flex-start; min-height:94px; padding:14px 16px; text-align:left; border:1px solid rgba(173,222,207,.25); border-radius:3px;
    background:linear-gradient(135deg,rgba(33,63,65,.7),rgba(12,21,26,.88)); color:#edf2df; transition:transform .24s,border-color .24s,box-shadow .24s,background .24s; overflow:hidden; }
  .screen.title .mode-card::after { content:''; position:absolute; inset:auto -30% -60% 20%; height:90px; background:radial-gradient(ellipse,rgba(105,213,196,.2),transparent 68%); transition:transform .4s; }
  .screen.title .mode-card:hover,.screen.title .mode-card:focus-visible { transform:translateY(-3px); border-color:#9fe8d9; box-shadow:0 10px 32px rgba(40,176,164,.18); outline:none; }
  .screen.title .mode-card.primary { border-color:rgba(232,185,112,.64); background:linear-gradient(135deg,rgba(106,77,42,.66),rgba(24,24,22,.92)); }
  .screen.title .mode-card.primary:hover,.screen.title .mode-card.primary:focus-visible { border-color:#ffe0a1; box-shadow:0 10px 34px rgba(219,157,75,.22); }
  .screen.title .mode-name { z-index:1; font:700 14px 'Cinzel',serif; letter-spacing:.12em; }
  .screen.title .mode-meta { z-index:1; margin-top:8px; font:13px 'Cormorant Garamond',serif; letter-spacing:.035em; color:#b8cdc2; }
  .screen.title .title-actions { margin-top:12px; }
  .screen.title .title-actions button { padding:9px 2px; border:0; background:none; color:#9fd9cf; font-size:11px; letter-spacing:.17em; box-shadow:none; }
  .screen.title .title-actions button:hover { color:#fff1c2; transform:translateX(3px); }
  .screen.title .hintline { text-align:left; font-size:9px; letter-spacing:.16em; }
  .screen.title .title-sigil { position:absolute; z-index:1; width:min(44vw,510px); aspect-ratio:1; left:min(58vw,calc(100% - 540px)); top:50%; transform:translateY(-50%); pointer-events:none; opacity:.72; }
  .title-sigil .orbit { position:absolute; inset:9%; border:1px solid rgba(132,219,207,.26); border-radius:50%; box-shadow:0 0 32px rgba(82,197,185,.08),inset 0 0 32px rgba(82,197,185,.05); animation:sigilSpin 44s linear infinite; }
  .title-sigil .orbit::before,.title-sigil .orbit::after { content:''; position:absolute; border:1px solid rgba(220,184,121,.25); inset:13%; transform:rotate(45deg); }
  .title-sigil .orbit::after { transform:rotate(-45deg); border-color:rgba(132,219,207,.28); }
  .title-sigil .core { position:absolute; inset:35%; display:grid; place-items:center; border:1px solid rgba(229,190,123,.52); background:radial-gradient(circle,rgba(189,148,79,.28),rgba(28,62,63,.15) 55%,transparent 70%); clip-path:polygon(50% 0,94% 24%,100% 50%,76% 94%,50% 100%,6% 76%,0 50%,24% 6%); animation:corePulse 4s ease-in-out infinite; }
  .title-sigil .core::after { content:'✦'; color:#f1d69a; font:clamp(28px,5vw,56px) serif; text-shadow:0 0 28px rgba(255,221,151,.8); }
  .title-sigil .node { position:absolute; width:8px; height:8px; border-radius:50%; background:#b8f3df; box-shadow:0 0 18px 5px rgba(102,230,202,.55); }
  .title-sigil .node.n1 { top:11%; left:49%; }.title-sigil .node.n2 { right:11%; top:49%; background:#f2c77e; box-shadow:0 0 18px 5px rgba(242,199,126,.45); }
  .title-sigil .node.n3 { bottom:11%; left:49%; }.title-sigil .node.n4 { left:11%; top:49%; background:#f2c77e; box-shadow:0 0 18px 5px rgba(242,199,126,.45); }
  .screen.title button { padding:12px 20px; font-size:14px; letter-spacing:.16em; border-radius:2px; }
  .screen.title #btn-play { background:linear-gradient(120deg,#e5c27d,#b3864d); color:#111a18; border-color:#fff0c4; text-shadow:none; }
  .screen.title #btn-play:hover { background:linear-gradient(120deg,#ffe5a4,#cda164); }
  @keyframes sigilSpin { to { transform:rotate(360deg); } }
  @keyframes corePulse { 0%,100% { transform:scale(.94); filter:brightness(.85); } 50% { transform:scale(1.04); filter:brightness(1.3); } }
  @media (max-width:760px) { .screen.title { padding:16px; }.screen.title .fade-in { max-width:540px; padding:22px; }.screen.title .title-sigil { opacity:.22; width:80vw; left:40vw; }.screen.title .mode-grid { grid-template-columns:1fr; }.screen.title .mode-card { min-height:72px; } }
  @media (prefers-reduced-motion:reduce) { .title-sigil .orbit,.title-sigil .core { animation:none; } .screen.title .mode-card { transition:none; } }
  .screen h1 { font: 900 clamp(38px, 7vw, 86px) 'Cinzel', serif; letter-spacing: .22em; margin: 0;
    color: #f6e2b8; text-shadow: 0 0 50px rgba(255,150,50,.35), 0 6px 16px rgba(0,0,0,.8); }
  .screen h2 { font: 500 clamp(16px, 2vw, 22px) 'Cinzel', serif; letter-spacing: .4em; color: #e8a35a; margin: 10px 0 0; }
  .screen .lore { max-width: 560px; font-size: 18px; line-height: 1.6; color: #e9d6b2; font-style: italic; margin: 22px 0 0; }
  .screen .menuline { display: flex; gap: 26px; margin-top: 40px; flex-wrap: wrap; justify-content: center; }
  .screen button { pointer-events: auto; cursor: pointer; background: linear-gradient(#3a2412, #1e130a);
    color: #f6e2b8; border: 1px solid rgba(215,168,59,.65); padding: 12px 30px; border-radius: 3px;
    font: 700 15px 'Cinzel', serif; letter-spacing: .18em; transition: all .2s; }
  .screen button:hover { background: linear-gradient(#5a3a1c, #2e1c0e); border-color: #ffd27a;
    box-shadow: 0 0 22px rgba(255,180,80,.35); transform: translateY(-1px); }
  .screen .hintline { margin-top: 22px; font-size: 13px; letter-spacing: .14em; color: rgba(240,220,180,.55); font-family: 'Cinzel', serif; }
  .controls { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 8px 26px;
    max-width: 680px; margin-top: 30px; font-size: 15px; }
  .controls div { display: flex; justify-content: space-between; gap: 12px; border-bottom: 1px solid rgba(215,168,59,.18); padding-bottom: 3px; }
  .controls b { font-family: 'Cinzel', serif; color: #f0c890; font-weight: 700; }
  .screen .summary { margin-top: 18px; font-size: 15px; color: #c9a227; letter-spacing: .2em; font-family: 'Cinzel', serif; }
  .fade-in { animation: fadeIn .9s ease both; }
  @keyframes fadeIn { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
`;

function injectCSS() {
  const style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);
}

const KEY_LABEL = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '-', '='];
const GLYPH = {
  cinderfall: '🔥', galeweave: '〰', 'mirage-ward': '◇',
};

export class HUD {
  constructor() {
    injectCSS();
    this.root = document.createElement('div');
    this.root.className = 'hud';
    document.body.appendChild(this.root);
    this.root.innerHTML = `
      <div class="hud-boss">
        <div class="boss-top">
          <span class="boss-name">RIVAL</span>
          <span class="boss-title">Arena challenger</span>
        </div>
        <div class="boss-bar"><div class="ghost"></div><div class="fill"></div></div>
        <div class="boss-phase"><i class="on"></i><i></i><i></i></div>
      </div>

      <div class="hud-cross"><div class="ring"></div><div class="d h"></div><div class="d v"></div><div class="dot"></div></div>
      <div class="hud-focus"><div class="f"></div></div>

      <div class="hud-combo"><div class="n">0</div><div class="l">MOMENTUM</div><div class="time"></div></div>

      <div class="hud-toast"><div class="big"></div><div class="sub"></div></div>

      <div class="hud-bottom-left">
        <div class="hud-name"><span class="n cinzel">WAYFINDER</span><span class="t">Arena combatant</span></div>
        <div class="bar"><div class="fill hp ghost"></div><div class="fill hp"></div><div class="tick"></div></div>
        <div class="bar"><div class="fill prana"></div></div>
        <div class="bar"><div class="fill focus-energy"></div></div>
        <div class="bar"><div class="fill momentum"></div></div>
      </div>

      <div class="hud-hotbar"></div>

      <div class="hud-keys">
        <div><b>Mouse</b> aim · <b>LMB</b> draw &amp; loose · <b>RMB</b> parry</div>
        <div><b>Space</b> dodge · <b>Shift</b> focus · <b>1–3</b> techniques</div>
      </div>
    `;

    this.bossEl = this.root.querySelector('.hud-boss');
    this.bossFill = this.root.querySelector('.boss-bar .fill');
    this.bossGhost = this.root.querySelector('.boss-bar .ghost');
    this.phaseEls = [...this.root.querySelectorAll('.boss-phase i')];
    this.cross = this.root.querySelector('.hud-cross');
    this.focus = this.root.querySelector('.hud-focus');
    this.focusFill = this.root.querySelector('.hud-focus .f');
    this.comboEl = this.root.querySelector('.hud-combo');
    this.comboN = this.root.querySelector('.hud-combo .n');
    this.comboTime = this.root.querySelector('.hud-combo .time');
    this.toastEl = this.root.querySelector('.hud-toast');
    this.hpFill = this.root.querySelector('.hp:not(.ghost)');
    this.hpGhost = this.root.querySelector('.hp.ghost');
    this.pranaFill = this.root.querySelector('.prana');
    this.focusEnergyFill = this.root.querySelector('.focus-energy');
    this.momentumFill = this.root.querySelector('.momentum');
    this.hotbarEl = this.root.querySelector('.hud-hotbar');

    this._buildHotbar();
    this.toastTimer = null;
  }

  _buildHotbar() {
    this.slots = ASTRAS.map((a, i) => {
      const el = document.createElement('div');
      el.className = 'slot';
      el.style.color = '#' + a.color.toString(16).padStart(6, '0');
      el.innerHTML = `
        <span class="key">${KEY_LABEL[i]}</span>
        <span class="glyph">${GLYPH[a.id] ?? '✦'}</span>
        <span class="nm">${a.name.replace('astra', '')}</span>
        <div class="cd"></div><div class="cdtext"></div>
      `;
      this.hotbarEl.appendChild(el);
      return {
        el, cd: el.querySelector('.cd'), cdtext: el.querySelector('.cdtext'),
        ready: true, key: KEY_LABEL[i],
      };
    });
  }

  showBoss(v) { this.bossEl.classList.toggle('show', v); }

  setObjective(text) {
    if (!this.objectiveEl) {
      this.objectiveEl = document.createElement('div');
      this.objectiveEl.style.cssText = 'position:fixed;top:24px;left:50%;transform:translateX(-50%);padding:10px 18px;border:1px solid rgba(255,205,120,.38);background:rgba(18,13,10,.72);color:#f6e4bd;font:600 12px/1.4 sans-serif;letter-spacing:.16em;text-align:center;z-index:20;pointer-events:none;text-shadow:0 1px 8px #000';
      this.root.appendChild(this.objectiveEl);
    }
    this.objectiveEl.textContent = text || '';
    this.objectiveEl.style.display = text ? 'block' : 'none';
  }

  updateBoss(hp, maxHp, phase) {
    this.bossFill.style.transform = `scaleX(${Math.max(0, hp / maxHp)})`;
    this.bossGhost.style.transform = `scaleX(${Math.max(0, hp / maxHp)})`;
    this.phaseEls.forEach((e, i) => e.classList.toggle('on', i < phase));
  }

  updatePlayer(p) {
    const hp = p.hp / p.maxHp;
    this.hpFill.style.transform = `scaleX(${hp})`;
    this.hpGhost.style.transform = `scaleX(${hp})`;
    this.pranaFill.style.transform = `scaleX(${p.prana / p.maxPrana})`;
    this.focusEnergyFill.style.transform = `scaleX(${p.focusEnergy / 100})`;
    this.momentumFill.style.transform = `scaleX(${p.momentum / 100})`;

    const combo = p.momentum;
    if (combo > 1) {
      this.comboEl.classList.add('show');
      this.comboN.textContent = Math.round(combo);
      this.comboTime.style.transform = `scaleX(${Math.min(1, p.comboTimer / 2.5)})`;
    } else {
      this.comboEl.classList.remove('show');
    }

    this.focus.classList.toggle('show', p.drawHeld || p.focused);
    this.focusFill.style.transform = `scaleX(${p.focusMeter / 100})`;
    this.cross.style.setProperty('--ring-scale', (1 + p.drawT * 0.5).toFixed(2));
  }

  setOnTarget(v) { this.cross.classList.toggle('on-target', v); }

  updateAstras(cooldowns, focusEnergy) {
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i];
      const cd = cooldowns[i] ?? 0;
      const cdMax = ASTRAS[i].cooldown;
      if (cd > 0) {
        s.cd.style.transform = `scaleY(${Math.min(1, cd / cdMax)})`;
        s.cdtext.textContent = cd.toFixed(1);
        s.el.classList.remove('ready');
      } else {
        s.cd.style.transform = 'scaleY(0)';
        s.cdtext.textContent = '';
        s.el.classList.add('ready');
      }
      const locked = ASTRAS[i].cost > focusEnergy;
      s.el.classList.toggle('locked', locked);
    }
  }

  fireSlot(i) {
    const s = this.slots[i];
    if (!s) return;
    s.el.classList.add('fire');
    setTimeout(() => s.el.classList.remove('fire'), 220);
  }

  toast(big, sub = '', ms = 1800) {
    this.toastEl.querySelector('.big').textContent = big;
    this.toastEl.querySelector('.sub').textContent = sub;
    this.toastEl.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.toastEl.classList.remove('show'), ms);
  }

  showHUD(v) { this.root.style.display = v ? '' : 'none'; }
}

// ------------------------------------------------------------------ screens

export class Screens {
  constructor() {
    this.container = document.createElement('div');
    document.body.appendChild(this.container);
    this.onStart = null;
    this.onTeams = null;
    this.onSkirmish = null;
    this.onResume = null;
    this.onRestart = null;
    this.onMenu = null;
    this.state = 'title';
    this.renderTitle();
  }

  _screen(html, extraClass = '') {
    this.container.innerHTML = `<div class="screen ${extraClass}">${html}</div>`;
    return this.container.querySelector('.screen');
  }

  hide() {
    const s = this.container.querySelector('.screen');
    if (s) { s.classList.add('hidden'); setTimeout(() => s.remove(), 650); }
    this.state = 'none';
  }

  renderTitle() {
    this.state = 'title';
    const s = this._screen(`
      <div class="title-sigil" aria-hidden="true"><div class="orbit"><i class="node n1"></i><i class="node n2"></i><i class="node n3"></i><i class="node n4"></i></div><div class="core"></div></div>
      <div class="fade-in">
        <div class="title-kicker">AN ORIGINAL MYTHIC ARENA · WORKING TITLE</div>
        <h1>ASTRAFALL</h1>
        <div class="title-rule"></div>
        <p class="lore">Draw the bow. Read the tell. Turn the clash with elemental craft.
        Shape a legend in a world still being forged.</p>
        <div class="mode-grid" role="group" aria-label="Choose a prototype mode">
          <button class="mode-card primary" id="btn-play"><span class="mode-name">PRACTICE DUEL</span><span class="mode-meta">Offline · one-on-one combat test</span></button>
          <button class="mode-card" id="btn-teams"><span class="mode-name">TEAM ARENA · 2V2</span><span class="mode-meta">Offline bots · 1 player + 1 ally vs 2 rivals</span></button>
          <button class="mode-card" id="btn-skirmish"><span class="mode-name">ARCHER SKIRMISH</span><span class="mode-meta">Offline legacy encounter · eight opponents</span></button>
        </div>
        <div class="title-actions"><button id="btn-how">VIEW CONTROLS <span aria-hidden="true">↗</span></button></div>
        <p class="hintline">OFFLINE 2V2 BOT PROTOTYPE · ONLINE PLAY AND 5V5 NOT IMPLEMENTED</p>
      </div>
    `, 'title');
    s.querySelector('#btn-play').onclick = () => this.onStart?.();
    s.querySelector('#btn-teams').onclick = () => this.onTeams?.();
    s.querySelector('#btn-skirmish').onclick = () => this.onSkirmish?.();
    s.querySelector('#btn-how').onclick = () => this.renderHowTo();
  }

  renderHowTo() {
    this.state = 'howto';
    const s = this._screen(`
      <div class="fade-in">
        <h1 style="font-size:clamp(30px,4.5vw,54px)">HOW TO FIGHT</h1>
        <h2>ARCANE TECHNIQUES · ONE BOW</h2>
        <div class="controls">
          <div><span>Move</span><b>W A S D</b></div>
          <div><span>Look</span><b>MOUSE</b></div>
          <div><span>Draw &amp; loose</span><b>LMB</b></div>
          <div><span>Parry</span><b>RMB</b></div>
          <div><span>Dodge</span><b>SPACE</b></div>
          <div><span>Focus (slow aim)</span><b>SHIFT</b></div>
          <div><span>Techniques</span><b>1 CINDER · 2 GALE · 3 WARD</b></div>
          <div><span>Pause</span><b>ESC</b></div>
        </div>
        <p class="lore">A perfect parry builds <b>Focus</b>, the energy used to cast techniques.
        Your rival telegraphs attacks: read the tell, then answer it. This is an offline prototype.</p>
        <div class="menuline"><button id="btn-back">BACK</button></div>
      </div>
    `);
    s.querySelector('#btn-back').onclick = () => this.renderTitle();
  }

  renderPause() {
    this.state = 'pause';
    const s = this._screen(`
      <div class="fade-in">
        <h2>THE FIELD WAITS</h2>
        <h1 style="font-size:clamp(30px,5vw,62px)">PAUSED</h1>
        <div class="menuline">
          <button id="btn-resume">RETURN TO THE FIELD</button>
          <button id="btn-restart">BEGIN AGAIN</button>
        </div>
        <p class="hintline">ESC TO RESUME</p>
      </div>
    `);
    s.querySelector('#btn-resume').onclick = () => this.onResume?.();
    s.querySelector('#btn-restart').onclick = () => this.onRestart?.();
  }

  renderVictory(stats) {
    this.state = 'victory';
    const s = this._screen(`
      <div class="fade-in">
        <h2>THE RIVAL IS DEFEATED</h2>
        <h1 style="font-size:clamp(36px,6vw,74px)">VICTORY</h1>
        <p class="lore">The final shot lands. The arena falls quiet—for now.</p>
        <p class="summary">${stats}</p>
        <div class="menuline"><button id="btn-again">FIGHT AGAIN</button></div>
      </div>
    `);
    s.querySelector('#btn-again').onclick = () => this.onRestart?.();
  }

  renderTeamResult(winner, stats) {
    this.state = winner === 'blue' ? 'victory' : 'defeat';
    const victory = winner === 'blue';
    const s = this._screen(`
      <div class="fade-in">
        <h2>${victory ? 'YOUR TEAM HOLDS THE ARENA' : 'YOUR TEAM IS ELIMINATED'}</h2>
        <h1 style="font-size:clamp(36px,6vw,74px)">${victory ? 'ROUND WON' : 'ROUND LOST'}</h1>
        <p class="lore">${victory ? 'Good spacing, clear calls, clean shots. Queue another offline round.' : 'Regroup, watch the wind-up, and protect your teammate next round.'}</p>
        <p class="summary">${stats}</p>
        <div class="menuline"><button id="btn-again">PLAY AGAIN</button><button id="btn-menu">RETURN TO TITLE</button></div>
      </div>
    `);
    s.querySelector('#btn-again').onclick = () => this.onRestart?.();
    s.querySelector('#btn-menu').onclick = () => { window.location.reload(); };
  }

  renderSkirmishVictory(stats) {
    this.state = 'victory';
    const s = this._screen(`
      <div class="fade-in">
        <h2>THE ARENA LINE HOLDS</h2>
        <h1 style="font-size:clamp(36px,6vw,74px)">VICTORY</h1>
        <p class="lore">The final volley breaks. The field is yours—for this encounter.</p>
        <p class="summary">${stats}</p>
        <div class="menuline"><button id="btn-again">FIGHT AGAIN</button><button id="btn-menu">RETURN TO TITLE</button></div>
      </div>
    `);
    s.querySelector('#btn-again').onclick = () => this.onRestart?.();
    s.querySelector('#btn-menu').onclick = () => { window.location.reload(); };
  }

  renderSkirmishDefeat(stats) {
    this.state = 'defeat';
    const s = this._screen(`
      <div class="fade-in">
        <h2>THE LINE HAS FALLEN</h2>
        <h1 style="font-size:clamp(36px,6vw,74px)">DEFEAT</h1>
        <p class="lore">The opposing line holds. Regroup and try again.</p>
        <p class="summary">${stats}</p>
        <div class="menuline"><button id="btn-again">RETRY SKIRMISH</button></div>
      </div>
    `);
    s.querySelector('#btn-again').onclick = () => this.onRestart?.();
  }

  renderDefeat(stats) {
    this.state = 'defeat';
    const s = this._screen(`
      <div class="fade-in">
        <h2>THE SUN STILL BURNS</h2>
        <h1 style="font-size:clamp(36px,6vw,74px)">DEFEAT</h1>
        <p class="lore">Your rival takes the round. Study the tells and try again.</p>
        <p class="summary">${stats}</p>
        <div class="menuline"><button id="btn-again">RISE AGAIN</button></div>
      </div>
    `);
    s.querySelector('#btn-again').onclick = () => this.onRestart?.();
  }
}
