// HUD & screens (DOM overlay): health bar, astra hotbar, karma counter,
// toasts, pointer-lock hint, and the title / settings / pause / end screens.

import { ASTRAS } from '../combat/astras.js';
import { POWER_INFO } from '../combat/powers.js';

// HUD is also the touch HUD: on coarse-pointer devices the astra hotbar sits at
// the top (tap a slot to arm it), the bars move top-left and the stick / action
// pad from input.js own the bottom corners.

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
  .bar .fill { position: absolute; inset: 0; transform-origin: left; transition: transform .12s linear; }
  .bar .hp { background: linear-gradient(90deg, #7a1a10, #d0442c 60%, #ff7a4a); }
  .bar .hp.ghost { background: #f2d9a0; opacity: .5; transition: transform .9s ease-out; }
  .bar .karma { background: linear-gradient(90deg, #5a1a4a, #b0489a, #ffb0e6); }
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
  .slot.fire { transform: translateY(-4px) scale(1.07); border-color: #ffd27a;
    box-shadow: 0 0 26px rgba(255,140,40,.6), 0 0 10px rgba(255,200,120,.7); }
  .slot .cd { position: absolute; left: 0; right: 0; bottom: 0; height: calc(var(--cd, 0) * 100%); background: rgba(6,4,8,.68); border-radius: 0 0 6px 6px; pointer-events: none; }
  .slot.cool .glyph { opacity: .42; }
  .slot.cool .nm { opacity: .6; }
  .slot.sel { transform: translateY(-8px) scale(1.16); border-color: #fff0c8;
    box-shadow: 0 0 30px rgba(255,210,120,.75), 0 0 60px rgba(255,150,50,.35), 0 4px 14px rgba(0,0,0,.6); z-index: 2; }
  .slot.sel .nm { color: #fff3d6; }
  .slot.sel::after { content: ''; position: absolute; left: 50%; bottom: -7px; width: 7px; height: 7px;
    background: #ffe2a0; transform: translateX(-50%) rotate(45deg); box-shadow: 0 0 10px #ffcf70; }

  /* astra guide: what the selected power does on click / combo / hold */
  .hud-guide { position: absolute; left: 50%; bottom: 74px; transform: translateX(-50%) translateY(6px);
    width: min(560px, 74vw); text-align: center; opacity: 0; transition: opacity .22s, transform .22s;
    pointer-events: none; }
  .hud-guide.show { opacity: 1; transform: translateX(-50%) translateY(0); }
  .hud-guide .gname { font: 700 16px 'Cinzel', serif; letter-spacing: .2em; color: #ffe6b0;
    text-shadow: 0 0 16px rgba(255,160,60,.5), 0 2px 4px rgba(0,0,0,.9); }
  .hud-guide .gname .gkey { display: inline-block; margin-left: 8px; padding: 0 7px; font-size: 11px; color: #1b1006;
    background: linear-gradient(#e0a23a, #a86a1c); border-radius: 4px; border: 1px solid #ffe2a0; text-shadow: none; vertical-align: 2px; }
  .hud-guide .grow { display: flex; justify-content: center; gap: 14px; flex-wrap: wrap; margin-top: 4px; font-size: 13px; line-height: 1.35; }
  .hud-guide .grow div { max-width: 250px; color: #f2e0bc; text-shadow: 0 1px 4px rgba(0,0,0,.95); }
  .hud-guide .grow b { display: block; font: 700 9.5px 'Cinzel', serif; letter-spacing: .18em; color: #e8a35a; }
  .hud-guide .gbar { height: 4px; width: 180px; margin: 6px auto 0; background: rgba(0,0,0,.5);
    border: 1px solid rgba(215,168,59,.45); border-radius: 2px; overflow: hidden; }
  .hud-guide .gbar i { display: block; height: 100%; transform-origin: left; transform: scaleX(0);
    background: linear-gradient(90deg, #c08a2a, #ffe6a0); box-shadow: 0 0 10px #ffcf70; }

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

  .hud-focus { position: absolute; left: 50%; top: calc(50% + 40px); width: 160px; height: 5px;
    transform: translateX(-50%); background: rgba(0,0,0,.4); border: 1px solid rgba(215,168,59,.4); opacity: 0; transition: opacity .3s; }
  .hud-focus.show { opacity: 1; }
  .hud-focus .f { height: 100%; background: linear-gradient(90deg, #2c6a8a, #8fd8ea); transform-origin: left; }

  /* pointer-lock hint */
  .hud-lockhint { position: absolute; left: 50%; top: 62%; transform: translateX(-50%);
    padding: 7px 18px; border-radius: 20px; border: 1px solid rgba(215,168,59,.55);
    background: rgba(14,9,4,.72); color: #f6e2b8; font: 700 11px 'Cinzel', serif; letter-spacing: .18em;
    opacity: 0; transition: opacity .3s; pointer-events: none; }
  .hud-lockhint.show { opacity: 1; }

  /* team roster (arena modes) */
  .hud-roster { position: absolute; top: 16px; left: 20px; right: 20px; display: none; justify-content: space-between; align-items: flex-start; }
  .hud-roster.show { display: flex; }
  .team-col { display: flex; flex-direction: column; gap: 4px; width: min(208px, 22vw); }
  .team-col.right { align-items: flex-end; }
  .team-head { font: 700 10px 'Cinzel', serif; letter-spacing: .24em; color: #e8b565; margin-bottom: 1px; }
  .team-col.right .team-head { color: #e06a48; }
  .chip { width: 100%; display: flex; flex-direction: column; gap: 2px; padding: 3px 6px; border-radius: 3px;
    background: linear-gradient(90deg, rgba(22,13,6,.74), rgba(22,13,6,.3)); border: 1px solid rgba(215,168,59,.28);
    transition: opacity .3s; }
  .team-col.right .chip { background: linear-gradient(270deg, rgba(22,8,6,.74), rgba(22,8,6,.3)); }
  .chip .cn { display: flex; justify-content: space-between; align-items: baseline; font-size: 11px; letter-spacing: .08em; color: #f6e7c6; }
  .chip .cn em { font-style: normal; font-size: 9px; color: #e8a35a; letter-spacing: .14em; }
  .chip .cb { height: 4px; background: rgba(0,0,0,.55); border-radius: 2px; overflow: hidden; }
  .chip .cb i { display: block; height: 100%; transform-origin: left; transition: transform .12s linear;
    background: linear-gradient(90deg, #c08a2a, #f5c860); }
  .team-col.right .chip .cb i { background: linear-gradient(90deg, #8a1f12, #e2502a); }
  .hud-buffs { display: flex; gap: 4px; margin-top: 4px; min-height: 12px; flex-wrap: wrap; }
  .hud-buffs .bf { font: 9px 'Cinzel', serif; letter-spacing: .09em; padding: 1px 5px; border-radius: 3px;
    background: rgba(20,14,10,.72); border: 1px solid rgba(255,210,140,.35); color: #ffd9a0; }
  .hud-buffs .bf.bad { border-color: rgba(255,120,90,.5); color: #ffb0a0; }
  .hud-buffs .bf.good { border-color: rgba(150,240,180,.45); color: #baffd0; }
  .chip .cs { font-size: 9px; letter-spacing: .09em; color: #ffb37a; height: 10px; line-height: 10px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .chip.me { border-color: rgba(255,220,140,.6); }
  .chip.dead { opacity: .32; }
  .chip.dead .cn span:first-child { text-decoration: line-through; }
  @media (max-width: 760px) { .hud-roster { display: none !important; } }

  .vignette-flash { position: fixed; inset: 0; pointer-events: none; z-index: 9; opacity: 0; }

  /* ---- touch / mobile layout (phones & tablets) ---- */
  .slot { pointer-events: auto; cursor: pointer; touch-action: manipulation; }
  html.touch-ui .slot { min-width: 44px; min-height: 44px; }
  /* Touch layout keyed off the .hud.touch class (set from JS touch detection),
     so it also holds on Android tablets with a mouse attached. */
  .hud.touch .hud-hotbar { bottom: auto; top: calc(54px + env(safe-area-inset-top)); transform: translateX(-50%);
    display: grid; grid-template-columns: repeat(6, 46px); gap: 4px; justify-content: center;
    align-items: center; max-width: calc(100vw - 12px); overflow: visible; }
  .hud.touch .slot { width: 46px; height: 44px; min-width: 44px; min-height: 44px; }
  .hud.touch .slot .glyph { font-size: 18px; margin-top: -4px; }
  .hud.touch .slot .nm { font-size: 7px; }
  .hud.touch .slot .key { font-size: 8px; top: 1px; left: 3px; }
  .hud.touch .slot.sel { transform: translateY(-4px) scale(1.08); }
  .hud.touch .slot.sel::after { bottom: -4px; }
  .hud.touch .hud-guide { bottom: auto; top: calc(256px + env(safe-area-inset-top)); width: min(440px, 88vw); }
  .hud.touch .hud-guide .grow { gap: 8px; font-size: 11px; }
  .hud.touch .hud-guide .grow div { max-width: 190px; }
  .hud.touch .hud-bottom-left { left: calc(12px + env(safe-area-inset-left)); top: calc(166px + env(safe-area-inset-top));
    bottom: auto; width: min(200px, 46vw); }
  .hud.touch .hud-combo { right: calc(12px + env(safe-area-inset-right)); top: 30%; }
  .hud.touch .hud-combo .n { font-size: 34px; }
  .hud.touch .hud-toast { top: 58%; }
  .hud.touch .hud-toast .big { font-size: 24px; letter-spacing: .12em; }
  .hud.touch .hud-toast .sub { font-size: 13px; }
  .hud.touch .hud-keys { display: none; }
  .hud.touch .hud-roster { top: calc(248px + env(safe-area-inset-top)); }

  /* wide touch screens (landscape phones, tablets): one 12-slot row up top */
  @media (min-width: 900px) {
    .hud.touch .hud-hotbar { top: calc(8px + env(safe-area-inset-top)); grid-template-columns: repeat(12, 46px); }
    .hud.touch .hud-guide { top: calc(126px + env(safe-area-inset-top)); }
    .hud.touch .hud-bottom-left { top: calc(62px + env(safe-area-inset-top)); width: min(190px, 24vw); }
    .hud.touch .hud-roster { top: calc(112px + env(safe-area-inset-top)); }
  }
  @media (max-height: 460px) {
    .hud.touch .hud-hotbar { top: calc(6px + env(safe-area-inset-top)); grid-template-columns: repeat(12, 40px); gap: 3px; }
    .hud.touch .slot { width: 40px; height: 38px; min-width: 40px; min-height: 38px; }
    .hud.touch .slot .nm { display: none; }
    .hud.touch .slot .glyph { font-size: 16px; }
    .hud.touch .hud-guide { top: calc(56px + env(safe-area-inset-top)); }
    .hud.touch .hud-guide .grow { display: none; }
    .hud.touch .hud-bottom-left { left: calc(10px + env(safe-area-inset-left)); top: calc(54px + env(safe-area-inset-top)); width: min(168px, 22vw); }
    .hud.touch .hud-roster { top: calc(128px + env(safe-area-inset-top)); }
    .hud.touch .hud-roster .team-col { width: min(150px, 17vw); }
    .hud.touch .hud-combo { top: 26%; }
    .hud.touch .hud-toast { top: 52%; }
  }

  /* touch-friendly title / settings / pause / end screens */
  html.touch-ui .screen { overflow-y: auto; -webkit-overflow-scrolling: touch; justify-content: center;
    padding: calc(12px + env(safe-area-inset-top)) calc(12px + env(safe-area-inset-right))
             calc(12px + env(safe-area-inset-bottom)) calc(12px + env(safe-area-inset-left)); }
  html.touch-ui .screen.title { padding-left: calc(24px + env(safe-area-inset-left)); padding-right: calc(20px + env(safe-area-inset-right)); }
  html.touch-ui .screen.title h1 { font-size: clamp(40px, 12vw, 92px); }
  html.touch-ui .screen.title .lore { font-size: 14px; margin-top: 14px; }
  html.touch-ui .screen.title .modes { margin-top: 16px; gap: 10px; }
  html.touch-ui .mode-node { width: 104px; padding: 12px 8px 10px; }
  html.touch-ui .mode-node .cnt { font-size: 22px; }
  html.touch-ui .mode-node .keycap { display: none; }
  html.touch-ui .screen.title .menuline { margin-top: 16px; gap: 10px; flex-wrap: wrap; justify-content: flex-start; }
  html.touch-ui .screen button { padding: 12px 20px; min-height: 46px; font-size: 14px; }
  html.touch-ui .screen.title button { padding: 12px 22px; font-size: 13px; }
  html.touch-ui .set-row { min-height: 48px; }
  html.touch-ui .set-row input[type=range] { height: 34px; pointer-events: auto; }
  html.touch-ui .set-row label { min-width: 96px; }
  @media (max-height: 480px) {
    html.touch-ui .screen.title .lore { display: none; }
    html.touch-ui .screen.title h1 { font-size: clamp(34px, 9vh, 64px); }
    html.touch-ui .screen.title h2 { margin-bottom: 4px; }
    html.touch-ui .screen.title .modes { margin-top: 8px; }
    html.touch-ui .screen.title .menuline { margin-top: 10px; }
    html.touch-ui .screen.title button { padding: 9px 18px; min-height: 40px; }
    html.touch-ui .mode-node { padding: 8px 8px 6px; }
    html.touch-ui .mode-node .sub2 { display: none; }
    html.touch-ui .screen h1 { font-size: clamp(30px, 9vh, 56px); }
  }

  /* full screens */
  .screen { position: fixed; inset: 0; z-index: 20; display: flex; flex-direction: column;
    align-items: center; justify-content: center; text-align: center; color: var(--parch);
    font-family: 'Cormorant Garamond', Georgia, serif;
    background: radial-gradient(ellipse at 50% 38%, rgba(20,14,8,.58), rgba(6,4,2,.9) 82%);
    transition: opacity .6s; }
  .screen.hidden { opacity: 0; pointer-events: none; }
  .screen.title { align-items: flex-start; text-align: left;
    padding: 0 clamp(26px, 7vw, 112px); justify-content: center;
    background: linear-gradient(90deg, rgba(10,9,7,.84) 0%, rgba(10,9,7,.66) 26%, rgba(10,9,7,.34) 48%, rgba(10,9,7,.06) 68%, rgba(10,9,7,0) 84%); }
  .screen.title .fade-in { max-width: 640px; }
  .screen.title h2 { margin: 0 0 10px; color: #ffc76a; letter-spacing: .36em; font-size: clamp(12px, 1.2vw, 16px); }
  .screen.title h1 { font: 900 clamp(56px, 9.2vw, 132px) 'Cinzel', serif; letter-spacing: .08em; line-height: .95; margin: 0;
    color: #f9e9c4; text-shadow: 0 4px 26px rgba(0,0,0,.62), 0 0 70px rgba(255,168,70,.28); }
  .screen.title .lore { margin: 24px 0 0; max-width: 480px; font-size: clamp(15px, 1.35vw, 19px); line-height: 1.62; color: #efdcb8; text-shadow: 0 2px 10px rgba(0,0,0,.8); }
  .screen.title .menuline { justify-content: flex-start; margin-top: 34px; gap: 16px; }
  .screen.title .hintline { text-align: left; }
  .screen.title .modes { display: flex; gap: 14px; margin-top: 30px; flex-wrap: wrap; }
  .mode-node { pointer-events: auto; cursor: pointer; position: relative; width: 134px; padding: 17px 10px 13px; text-align: center;
    border-radius: 10px; border: 1px solid rgba(215,168,59,.4);
    background: linear-gradient(180deg, rgba(42,25,10,.78), rgba(15,9,5,.88));
    transition: transform .22s ease, border-color .22s, box-shadow .22s, background .22s; }
  .mode-node:hover { transform: translateY(-4px); border-color: #ffd27a; box-shadow: 0 10px 30px rgba(255,150,40,.28); }
  .mode-node.active { border-color: #ffe2a0; box-shadow: 0 0 28px rgba(255,170,70,.42), inset 0 0 20px rgba(255,150,50,.16); }
  .mode-node .cnt { font: 900 27px 'Cinzel', serif; color: #ffe2a0; letter-spacing: .04em; text-shadow: 0 0 18px rgba(255,150,40,.55); }
  .mode-node .lbl { font: 700 10.5px 'Cinzel', serif; letter-spacing: .2em; color: #e8a35a; margin-top: 6px; }
  .mode-node .sub2 { font-size: 12px; font-style: italic; color: rgba(240,220,184,.72); margin-top: 6px; line-height: 1.35; min-height: 32px; }
  .mode-node .keycap { position: absolute; top: -9px; left: 50%; transform: translateX(-50%); font: 700 10px 'Cinzel', serif;
    color: #1b1006; background: linear-gradient(#e0a23a, #a86a1c); padding: 1px 8px; border-radius: 9px; border: 1px solid #ffe2a0; }
  .screen.title .modes + .menuline { margin-top: 24px; }
  .screen .menuline button.alt { background: rgba(20,13,8,.55); }
  .screen.title button { padding: 14px 34px; font-size: 15px; letter-spacing: .2em; border-radius: 2px; }
  .screen.title #btn-play { background: linear-gradient(#e0a23a, #a86a1c); color: #1b1006; border-color: #ffe2a0;
    box-shadow: 0 6px 26px rgba(255,160,50,.35), inset 0 1px 0 rgba(255,255,255,.4); text-shadow: none; }
  .screen.title #btn-play:hover { background: linear-gradient(#f2b64c, #c07c24); box-shadow: 0 8px 34px rgba(255,180,70,.55), inset 0 1px 0 rgba(255,255,255,.5); }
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
  .screen .karma { margin-top: 18px; font-size: 15px; color: #c9a227; letter-spacing: .2em; font-family: 'Cinzel', serif; }
  .fade-in { animation: fadeIn .9s ease both; }
  @keyframes fadeIn { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }

  /* settings */
  .settings { width: min(520px, 86vw); margin-top: 26px; display: flex; flex-direction: column; gap: 18px; text-align: left; }
  .set-row { display: flex; align-items: center; justify-content: space-between; gap: 18px;
    border-bottom: 1px solid rgba(215,168,59,.18); padding-bottom: 8px; }
  .set-row label { font: 700 12px 'Cinzel', serif; letter-spacing: .18em; color: #e8a35a; min-width: 130px; }
  .set-row input[type=range] { pointer-events: auto; flex: 1; accent-color: #d7a83b; }
  .set-row .val { width: 46px; text-align: right; color: #f6e2b8; font: 13px 'Cinzel', serif; }
  .set-q { display: flex; gap: 8px; }
  .set-q button { padding: 8px 14px; font-size: 11px; }
  .set-q button.on { background: linear-gradient(#e0a23a, #a86a1c); color: #1b1006; border-color: #ffe2a0; }
`;

const CD_FULL = { agni: 0.9, varuna: 1.2, vayu: 0.8, naga: 2.5, gandharva: 3.0, sammohana: 2.5, indra: 0.7, brahma: 3.0, rudra: 4.0, anjalika: 2.0, pashupata: 0, brahmashira: 8.0 };

function injectCSS() {
  const style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);
}

const KEY_LABEL = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '-', '='];
const GLYPH = {
  agni: '🔥', varuna: '💧', vayu: '🌪', naga: '🐍', gandharva: '🎭', sammohana: '🌀',
  indra: '⚡', brahma: '☀️', rudra: '🌩', anjalika: '🏹', pashupata: '🔱', brahmashira: '💥',
};

export class HUD {
  constructor() {
    injectCSS();
    this.root = document.createElement('div');
    this.root.className = 'hud';
    document.body.appendChild(this.root);
    this.root.innerHTML = `
      <div class="hud-roster">
        <div class="team-col left"><div class="team-head">YOUR BANNER</div><div class="chips"></div></div>
        <div class="team-col right"><div class="team-head">ENEMY BANNER</div><div class="chips"></div></div>
      </div>

      <div class="hud-cross"><div class="ring"></div><div class="d h"></div><div class="d v"></div><div class="dot"></div></div>
      <div class="hud-focus"><div class="f"></div></div>
      <div class="hud-lockhint">CLICK TO CAPTURE MOUSE</div>

      <div class="hud-combo"><div class="n">0</div><div class="l">KARMA</div><div class="time"></div></div>

      <div class="hud-toast"><div class="big"></div><div class="sub"></div></div>

      <div class="hud-bottom-left">
        <div class="hud-name"><span class="n cinzel">WARRIOR</span><span class="t">The Oathbound</span></div>
        <div class="bar"><div class="fill hp ghost"></div><div class="fill hp"></div><div class="tick"></div></div>
        <div class="bar"><div class="fill karma"></div></div>
        <div class="hud-buffs"></div>
      </div>

      <div class="hud-guide">
        <div class="gname"></div>
        <div class="grow"></div>
        <div class="gbar"><i></i></div>
      </div>

      <div class="hud-hotbar"></div>

      <div class="hud-keys">
        <div><b>Mouse</b> aim · <b>LMB</b> click / combo / hold</div>
        <div><b>Shift</b> run · <b>Space</b> jump · <b>F</b> parry</div>
        <div><b>RMB</b> focus · <b>C</b> dodge</div>
        <div><b>1–=</b> pick a power for the stick · same key = plain stick</div>
        <div><b>T</b> practice mode (foes do not shoot) / fight on</div>
      </div>
    `;

    this.cross = this.root.querySelector('.hud-cross');
    this.focus = this.root.querySelector('.hud-focus');
    this.focusFill = this.root.querySelector('.hud-focus .f');
    this.lockHint = this.root.querySelector('.hud-lockhint');
    this.comboEl = this.root.querySelector('.hud-combo');
    this.comboN = this.root.querySelector('.hud-combo .n');
    this.comboTime = this.root.querySelector('.hud-combo .time');
    this.toastEl = this.root.querySelector('.hud-toast');
    this.hpFill = this.root.querySelector('.hp:not(.ghost)');
    this.hpGhost = this.root.querySelector('.hp.ghost');
    this.karmaFill = this.root.querySelector('.karma');
    this.hotbarEl = this.root.querySelector('.hud-hotbar');
    this.buffsEl = this.root.querySelector('.hud-buffs');
    this._buffSig = '';
    this.guideEl = this.root.querySelector('.hud-guide');
    this.guideName = this.root.querySelector('.hud-guide .gname');
    this.guideRow = this.root.querySelector('.hud-guide .grow');
    this.guideBar = this.root.querySelector('.hud-guide .gbar i');
    this.selected = -1;
    this.rosterEl = this.root.querySelector('.hud-roster');
    this.rosterLeft = this.root.querySelector('.team-col.left .chips');
    this.rosterRight = this.root.querySelector('.team-col.right .chips');
    this.rosterSig = '';
    this.rosterCols = { left: [], right: [] };

    this._buildHotbar();
    this.toastTimer = null;
  }

  // ------------------------------------------------------------ roster
  showRoster(v) { this.rosterEl.classList.toggle('show', !!v); }

  _buildRoster(col, list, side) {
    col.innerHTML = '';
    this.rosterCols[side] = list.map((m) => {
      const el = document.createElement('div');
      el.className = 'chip' + (m.isPlayer ? ' me' : '');
      el.innerHTML = '<div class="cn"><span></span><em></em></div><div class="cb"><i></i></div><div class="cs"></div>';
      el.querySelector('span').textContent = m.name;
      el.querySelector('em').textContent = '0%';
      col.appendChild(el);
      return { el, pct: el.querySelector('em'), fill: el.querySelector('.cb i'), cs: el.querySelector('.cs'), _k: -1, _pct: '', _dead: null, _st: null };
    });
  }

  updateRoster(data) {
    if (!data) return;
    const sig = data.mode + '|' + data.allies.map((m) => m.name).join(',') + '|' + data.enemies.map((m) => m.name).join(',');
    if (sig !== this.rosterSig) {
      this.rosterSig = sig;
      this._buildRoster(this.rosterLeft, data.allies, 'left');
      this._buildRoster(this.rosterRight, data.enemies, 'right');
    }
    const apply = (cols, list) => list.forEach((m, i) => {
      const c = cols[i];
      if (!c) return;
      const k = Math.max(0, Math.min(1, m.hp / m.maxHp));
      // dirty-checked DOM writes: unchanged chips cost nothing (mobile layout win)
      if (Math.abs(k - c._k) > 0.004) { c._k = k; c.fill.style.transform = `scaleX(${k})`; }
      const pct = m.dead ? 'DOWN' : Math.round(k * 100) + '%';
      if (pct !== c._pct) { c._pct = pct; c.pct.textContent = pct; }
      const dead = !!m.dead;
      if (dead !== c._dead) { c._dead = dead; c.el.classList.toggle('dead', dead); }
      const st = dead ? '' : (m.st || '');
      if (st !== c._st) { c._st = st; if (c.cs) c.cs.textContent = st; }
    });
    apply(this.rosterCols.left, data.allies);
    apply(this.rosterCols.right, data.enemies);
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
        <i class="cd"></i>
      `;
      // tap / click a slot to pick the astra (touch devices have no number keys)
      el.addEventListener('pointerdown', (ev) => { ev.preventDefault(); this.onSelectAstra?.(i); });
      this.hotbarEl.appendChild(el);
      return { el, key: KEY_LABEL[i] };
    });
  }

  /** Optional callback wired by the Arena: (index) => powers.select(index). */
  set onSelectAstra(fn) { this._onSelectAstra = fn; }
  get onSelectAstra() { return this._onSelectAstra; }

  /** Toggle touch layout class (phones/tablets report coarse pointers anyway). */
  setTouchMode(v) {
    this.root.classList.toggle('touch', !!v);
    document.documentElement.classList.toggle('touch-ui', !!v);
  }

  updatePlayer(p) {
    // Dirty-checked DOM writes. This runs every frame (and every fixed step),
    // so writing 8 styles unconditionally caused constant style recalc on mobile.
    const c = this._pc || (this._pc = {
      hp: -1, karma: -1, comboShow: null, combo: -1, comboT: -1,
      focusShow: null, focusV: -1, ring: '', charge: -1,
    });
    const hp = Math.max(0, Math.min(1, p.hp / p.maxHp));
    if (Math.abs(hp - c.hp) > 0.002) {
      c.hp = hp;
      this.hpFill.style.transform = `scaleX(${hp})`;
      this.hpGhost.style.transform = `scaleX(${hp})`;
    }
    const karma = Math.max(0, Math.min(1, p.karma / (p.maxKarma || 100)));
    if (Math.abs(karma - c.karma) > 0.004) { c.karma = karma; this.karmaFill.style.transform = `scaleX(${karma})`; }

    const combo = p.karma;
    const showCombo = combo > 1;
    if (showCombo !== c.comboShow) { c.comboShow = showCombo; this.comboEl.classList.toggle('show', showCombo); }
    if (showCombo) {
      const n = Math.round(combo);
      if (n !== c.combo) { c.combo = n; this.comboN.textContent = n; }
      const ct = Math.min(1, (p.comboTimer || 0) / 2.5);
      if (Math.abs(ct - c.comboT) > 0.01) { c.comboT = ct; this.comboTime.style.transform = `scaleX(${ct})`; }
    } else { c.combo = -1; c.comboT = -1; }

    const charge = Math.max(0, Math.min(1, p.charge || 0));
    const showFocus = !!(p.focused || charge > 0.02);
    if (showFocus !== c.focusShow) { c.focusShow = showFocus; this.focus.classList.toggle('show', showFocus); }
    const fv = Math.max(0, Math.min(1, Math.max((p.focusMeter || 0) / 100, charge)));
    if (Math.abs(fv - c.focusV) > 0.01) { c.focusV = fv; this.focusFill.style.transform = `scaleX(${fv})`; }
    const ring = (1 + charge * 0.6).toFixed(2);
    if (ring !== c.ring) { c.ring = ring; this.cross.style.setProperty('--ring-scale', ring); }
    if (Math.abs(charge - c.charge) > 0.01) { c.charge = charge; this.guideBar.style.transform = `scaleX(${charge})`; }
  }

  /** Slot recovery fill: map of astra id -> seconds remaining. */
  setCooldowns(map) {
    const cache = this._cdCache || (this._cdCache = {});
    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i];
      const a = ASTRAS[i];
      const rem = map[a.id] || 0;
      const c = cache[a.id] || (cache[a.id] = { cool: null, cd: '', spent: null });
      const cool = rem > 0.03;
      if (cool !== c.cool) { c.cool = cool; slot.el.classList.toggle('cool', cool); }
      const cd = Math.min(1, rem / (CD_FULL[a.id] || 1)).toFixed(2);
      if (cd !== c.cd) { c.cd = cd; slot.el.style.setProperty('--cd', cd); }
      if (a.id === 'pashupata') {
        const spent = !cool && this._pashupataSpent === true;
        if (spent !== c.spent) { c.spent = spent; slot.el.classList.toggle('spent', spent); }
      }
    }
  }

  /** Player buff/status chips under the health bars. */
  setBuffs(list) {
    if (!this.buffsEl) return;
    const sig = list.map((b) => b.k + ':' + b.t).join('|');
    if (sig === this._buffSig) return;
    this._buffSig = sig;
    this.buffsEl.innerHTML = list.map((b) => `<span class="bf ${b.cls || ''}">${b.t}</span>`).join('');
  }

  /** Highlight the chosen astra (index -1 = plain stick) and show its guide. */
  setSelected(i) {
    this.selected = i;
    this.slots.forEach((s, k) => s.el.classList.toggle('sel', k === i));
    const a = i >= 0 ? ASTRAS[i] : null;
    if (!a) {
      this.guideEl.classList.remove('show');
      return;
    }
    const info = POWER_INFO[a.id] || {};
    this.guideName.innerHTML = `${a.name}<span class="gkey">${KEY_LABEL[i]}</span>`;
    this.guideName.style.color = '#' + a.color.toString(16).padStart(6, '0');
    this.guideRow.innerHTML =
      `<div><b>CLICK</b>${info.click || ''}</div>` +
      (info.combo && info.combo !== '—' ? `<div><b>FAST CLICKS</b>${info.combo}</div>` : '') +
      (info.hold && info.hold !== '—' ? `<div><b>HOLD + RELEASE</b>${info.hold}</div>` : '');
    this.guideEl.classList.add('show');
  }

  setOnTarget(v) {
    v = !!v;
    if (v === this._onTargetShown) return;
    this._onTargetShown = v;
    this.cross.classList.toggle('on-target', v);
  }

  /** "Click to capture mouse" hint when pointer lock is missing during a fight. */
  setLockHint(v) {
    v = !!v;
    if (v === this._lockHintOn) return;
    this._lockHintOn = v;
    this.lockHint.classList.toggle('show', v);
  }

  dispose() { clearTimeout(this.toastTimer); for (const t of this._fireTimers || []) clearTimeout(t); this.root.remove(); }

  fireSlot(i) {
    const s = this.slots[i];
    if (!s) return;
    s.el.classList.add('fire');
    this._fireTimers ||= new Set();
    const timer = setTimeout(() => { s.el.classList.remove('fire'); this._fireTimers.delete(timer); }, 220);
    this._fireTimers.add(timer);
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
    this.onResume = null;
    this.onRestart = null;
    this.onMenu = null;
    this.onModeChange = null;
    this.onSetting = null;
    this.settings = null; // { get: () => ({volume, sens, quality}), apply: (key, value) => {} }
    this.mode = '1v1';
    this.state = 'title';
    this.renderTitle();
  }

  _screen(html, extraClass = '') {
    clearTimeout(this._hideTimer);
    this.container.innerHTML = `<div class="screen ${extraClass}">${html}</div>`;
    return this.container.querySelector('.screen');
  }

  hide() {
    const s = this.container.querySelector('.screen');
    if (s) { s.classList.add('hidden'); this._hideTimer = setTimeout(() => s.remove(), 650); }
    this.state = 'none';
  }

  renderTitle() {
    this.state = 'title';
    const s = this._screen(`
      <div class="fade-in">
        <h2>TRETA · DWAPAR — THE LAST WAR</h2>
        <h1>ASTRA YUG</h1>
        <p class="lore">In the age of fire and mantra, warriors of the old yugas gathered on the field of light.
        Twelve astras answer the gada — the heavy stick — always awake and never spent, and only one banner flies at dusk.</p>
        <div class="modes">
          <div class="mode-node" data-mode="1v1">
            <span class="keycap">1</span>
            <div class="cnt">1v1</div><div class="lbl">SOLO DUEL</div>
            <div class="sub2">One champion against one. No allies.</div>
          </div>
          <div class="mode-node" data-mode="2v2">
            <span class="keycap">2</span>
            <div class="cnt">2v2</div><div class="lbl">TWIN BATTLE</div>
            <div class="sub2">A partner at your shoulder. Two foes ahead.</div>
          </div>
          <div class="mode-node" data-mode="5v5">
            <span class="keycap">3</span>
            <div class="cnt">5v5</div><div class="lbl">GRAND MELEE</div>
            <div class="sub2">Five banners. One field. Last team standing.</div>
          </div>
        </div>
        <div class="menuline">
          <button id="btn-play">ENTER THE FIELD</button>
          <button id="btn-online" class="alt">PLAY ONLINE</button>
          <button id="btn-exit" class="alt">EXIT GAME</button>
          <button id="btn-how" class="alt">HOW TO FIGHT</button>
          <button id="btn-settings" class="alt">SETTINGS</button>
        </div>
        <p class="hintline">CHOOSE A FIELD NODE · PRESS ENTER TO BEGIN · HEADPHONES RECOMMENDED</p>
      </div>
    `, 'title');
    s.querySelectorAll('.mode-node').forEach((el) => {
      el.onclick = () => {
        const m = el.dataset.mode;
        this.setMode(m);
        this.onModeChange?.(m);
      };
      el.ondblclick = () => { this.setMode(el.dataset.mode); this.onStart?.(el.dataset.mode); };
    });
    s.querySelector('#btn-play').onclick = () => this.onStart?.(this.mode);
    s.querySelector('#btn-online').onclick = () => this.onOnline?.();
    s.querySelector('#btn-exit').onclick = () => this.onExit?.();
    s.querySelector('#btn-how').onclick = () => this.renderHowTo();
    s.querySelector('#btn-settings').onclick = () => this.renderSettings();
    this.setMode(this.mode);
  }

  setMode(mode) {
    if (!mode) return;
    this.mode = mode;
    this.container.querySelectorAll('.mode-node').forEach((el) => {
      el.classList.toggle('active', el.dataset.mode === mode);
    });
  }

  renderHowTo() {
    this.state = 'howto';
    const s = this._screen(`
      <div class="fade-in">
        <h1 style="font-size:clamp(30px,4.5vw,54px)">HOW TO FIGHT</h1>
        <h2>TWELVE ASTRAS · ONE STICK</h2>
        <div class="controls">
          <div><span>Move</span><b>W A S D</b></div>
          <div><span>Look / aim</span><b>MOUSE</b></div>
          <div><span>Pick power for stick</span><b>1 2 3 4 5 6 7 8 9 0 - =</b></div>
          <div><span>Use power: click / combo / hold</span><b>LMB</b></div>
          <div><span>Run fast (hold while moving)</span><b>SHIFT</b></div>
          <div><span>Jump</span><b>SPACE</b></div>
          <div><span>Focus (zoom, guide ring)</span><b>RMB</b></div>
          <div><span>Parry</span><b>F</b></div>
          <div><span>Dodge</span><b>C</b></div>
          <div><span>Back to plain stick</span><b>Q or same key</b></div>
          <div><span>Practice mode / fight on</span><b>T</b></div>
          <div><span>Pause</span><b>ESC</b></div>
        </div>
        <p class="lore">There is no bow. The stick (gada) is your only weapon, and the astras flow through it.
        Press a number key to pick a power, then <b>LMB</b>: one click casts it, fast clicks make a combo,
        and holding charges the big form (release to cast). Press the same key again for the plain stick smash.
        <b>-</b> Pashupatastra: hold LMB and move the aim to draw a line, release to cut all along it.
        On a touch screen, use the on-screen stick, drag to aim and the action buttons.
        The last banner standing takes the field.</p>
        <div class="menuline"><button id="btn-back">BACK</button></div>
      </div>
    `);
    s.querySelector('#btn-back').onclick = () => this.renderTitle();
  }

  renderSettings() {
    this.state = 'settings';
    const cur = this.settings?.get?.() ?? { volume: 0.8, sens: 1, quality: 'medium' };
    const s = this._screen(`
      <div class="fade-in">
        <h1 style="font-size:clamp(30px,4.5vw,54px)">SETTINGS</h1>
        <h2>SOUND · AIM · QUALITY</h2>
        <div class="settings">
          <div class="set-row">
            <label>MASTER VOLUME</label>
            <input id="set-vol" type="range" min="0" max="1" step="0.05" value="${cur.volume}">
            <span class="val" id="set-vol-v">${Math.round(cur.volume * 100)}%</span>
          </div>
          <div class="set-row">
            <label>LOOK SENSITIVITY</label>
            <input id="set-sens" type="range" min="0.3" max="2.5" step="0.05" value="${cur.sens}">
            <span class="val" id="set-sens-v">${(cur.sens).toFixed(2)}×</span>
          </div>
          <div class="set-row">
            <label>GRAPHICS QUALITY</label>
            <div class="set-q">
              <button data-q="low" class="alt">LOW</button>
              <button data-q="medium" class="alt">MEDIUM</button>
              <button data-q="high" class="alt">HIGH</button>
            </div>
          </div>
        </div>
        <div class="menuline"><button id="btn-back">BACK</button></div>
      </div>
    `);
    const qBtns = [...s.querySelectorAll('.set-q button')];
    const markQ = (q) => qBtns.forEach((b) => b.classList.toggle('on', b.dataset.q === q));
    markQ(cur.quality === 'low' || cur.quality === 'high' ? cur.quality : 'medium');
    const vol = s.querySelector('#set-vol');
    const volV = s.querySelector('#set-vol-v');
    vol.oninput = () => {
      const v = parseFloat(vol.value);
      volV.textContent = Math.round(v * 100) + '%';
      this.onSetting?.('volume', v);
    };
    const sens = s.querySelector('#set-sens');
    const sensV = s.querySelector('#set-sens-v');
    sens.oninput = () => {
      const v = parseFloat(sens.value);
      sensV.textContent = v.toFixed(2) + '×';
      this.onSetting?.('sens', v);
    };
    qBtns.forEach((b) => {
      b.onclick = () => {
        markQ(b.dataset.q);
        this.onSetting?.('quality', b.dataset.q);
      };
    });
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
          <button id="btn-field" class="alt">BACK TO MAIN MENU</button>
          <button id="btn-exit" class="alt">EXIT GAME</button>
        </div>
        <p class="hintline">ESC TO RESUME</p>
      </div>
    `);
    s.querySelector('#btn-resume').onclick = () => this.onResume?.();
    s.querySelector('#btn-restart').onclick = () => this.onRestart?.();
    s.querySelector('#btn-field').onclick = () => this.onMenu?.();
    s.querySelector('#btn-exit').onclick = () => this.onExit?.();
  }

  renderVictory(stats, mode = '') {
    this.state = 'victory';
    const field = mode ? ` · FIELD ${mode.toUpperCase()}` : '';
    const s = this._screen(`
      <div class="fade-in">
        <h2>THE FIELD IS YOURS${field}</h2>
        <h1 style="font-size:clamp(36px,6vw,74px)">VICTORY</h1>
        <p class="lore">“The last strike found its mark, and the enemy banner sank into the dust.
        The field fell quiet, and the old yuga remembered your name.”</p>
        <p class="karma">${stats}</p>
        <div class="menuline">
          <button id="btn-again">FIGHT AGAIN</button>
          <button id="btn-menu" class="alt">CHANGE FIELD</button>
        </div>
      </div>
    `);
    s.querySelector('#btn-again').onclick = () => this.onRestart?.();
    s.querySelector('#btn-menu').onclick = () => this.onMenu?.();
  }

  renderDefeat(stats, mode = '') {
    this.state = 'defeat';
    const field = mode ? ` · FIELD ${mode.toUpperCase()}` : '';
    const s = this._screen(`
      <div class="fade-in">
        <h2>THE DUST SETTLES${field}</h2>
        <h1 style="font-size:clamp(36px,6vw,74px)">DEFEAT</h1>
        <p class="lore">“The stick fell from your hand, and the enemy banner rose over the field.
        Gather your fire, warrior — the yuga is not yet done with you.”</p>
        <p class="karma">${stats}</p>
        <div class="menuline">
          <button id="btn-again">RISE AGAIN</button>
          <button id="btn-menu" class="alt">CHANGE FIELD</button>
        </div>
      </div>
    `);
    s.querySelector('#btn-again').onclick = () => this.onRestart?.();
    s.querySelector('#btn-menu').onclick = () => this.onMenu?.();
  }
}
