# Astra Yug

A first-person shastra-astra arena fighter set in a mythic Treta/Dwapar yuga.
Built with Vite + Three.js r187. All geometry, textures, audio and VFX are procedural.

## Play

```bash
npm install
npm run dev      # dev server
npm run build    # production build -> dist/
npm run preview  # serve the production build
```

On Windows you can also double-click `start_arena.bat`.

## Modes

| Mode | Key | Description |
|---|---|---|
| 1v1 · Solo Duel | `1` | One champion against one. No allies. |
| 2v2 · Twin Battle | `2` | A partner at your shoulder. Two foes ahead. |
| 5v5 · Grand Melee | `3` | Five banners. One field. Last team standing. |

Press `T` in a fight to switch between practice mode (foes follow and aim but never shoot)
and a real fight.

## Controls (desktop)

| Action | Input |
|---|---|
| Move | `W A S D` |
| Look / aim | Mouse (click the canvas to capture the mouse if needed) |
| Pick a power for the stick | `1 2 3 4 5 6 7 8 9 0 - =` (same key again = plain stick, or `Q`) |
| Use power — click / combo / hold | `LMB` (hold to charge the big form, release to cast) |
| Run | `Shift` |
| Jump | `Space` |
| Focus (zoom, aim snap, guide ring) | `RMB` |
| Parry | `F` |
| Dodge | `C` |
| Practice / fight on | `T` |
| Pause | `Esc` |

**Pashupatastra (`-`)**: hold `LMB` and move the aim to paint a line in the air or on the
ground (time slows), release to cut everything along it — foes, arrows, serpents, buildings, earth.

## The twelve astras

Agneyastra (`1`), Varunastra (`2`), Vayavyastra (`3`), Nagastra (`4`), Gandharvastra (`5`),
Sammohanastra (`6`), Aindrastra (`7`), Brahmastra (`8`), Rudrastra (`9`), Anjalika (`0`),
Pashupatastra (`-`), Brahmashira (`=`).

## Touch controls (phones & tablets)

On touch devices (iPhone, iPad, Android) the game switches to the touch layout: the astra
hotbar moves to the top and every slot is tappable, the health/karma bars sit top-left, and
the bottom corners hold an on-screen stick (left) and the action pad (right): `POWER`
(cycles gada → twelve astras), `STRIKE` (tap to swing, hold to charge), `FOCUS`, `PARRY`,
`DODGE`, `JUMP`. Drag anywhere on the canvas to look around.

- Safe-area insets are respected on notched phones (portrait and landscape); landscape is
  recommended and a small rotate hint appears in portrait.
- iOS/Android auto-pick the low (mobile) quality tier on first load: a 1.4 MP Retina-capped
  pixel budget keeps output crisp, FXAA replaces MSAA, mirror/bloom/shadow cadence is
  halved, and half-float HDR falls back to 8-bit on GPUs without float colour buffers.
- Audio unlocks on the first tap (required by iOS), the fight auto-pauses and the audio
  context suspends when the tab is hidden, and a lost WebGL context is caught.
- `public/manifest.webmanifest` lets the game be installed to the home screen in fullscreen.

## Deploy (Vercel)

Import the repository at [vercel.com/new](https://vercel.com/new) — Vercel detects Vite
automatically (`npm run build`, output `dist/`). No environment variables are needed.
HTTPS from Vercel also enables pointer lock on desktop and Web Audio on mobile.

## Settings

Title screen → `SETTINGS`: master volume, look sensitivity and graphics quality
(low / medium / high) are saved between sessions. The renderer also adapts its internal
resolution dynamically to hold 60 fps, and `?quality=low|medium|high` in the URL overrides it.

## Project layout

- `src/main.js` — entry point, fixed-step game loop
- `src/arena/arena.js` — title/fight/pause/end state machine, teams, damage routing
- `src/combat/` — player rig, AI fighters, powers, astras data, arrows, snakes, clones
- `src/fx/` — FX director (particles, shader bursts, lightning, decals), nature shaders, black holes, Pashupatastra ribbon
- `src/world/` — procedural environment, living elements (fire/water/wind), destruction
- `src/core/` — renderer pipeline (HDR, bloom, cinematics, planar mirror, adaptive resolution), input, math, merge
- `src/audio/audio.js` — procedural Web Audio SFX + adaptive raga music
- `src/ui/hud.js` — HUD and screens

See `AGENTS.md` for agent/development conventions.
