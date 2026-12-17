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


## Online bow duel (experimental)

Choose **Play Online**, then **Host a Room**. Share the generated link with one
opponent. Opening a link with `?room=CODE` prefills Join; tap **Join Room** to
connect. On desktop, click the field if pointer lock needs another gesture.
Hold left mouse / touch STRIKE to draw, release to shoot; move, focus, dodge
and parry using the existing controls. Both players have 100 HP. This first
online mode is a bow duel: the twelve complex astras and AI team battles remain
in the unchanged offline modes. Fight Again opens a new lobby, not an in-room
rematch. Main Menu leaves the room; Exit stops rendering/audio and shows a
Play Again screen (browsers generally cannot close their own tabs).

The online module lazy-loads pinned Trystero 0.27.0 from esm.sh, using public
Nostr signaling relays and STUN. Gameplay then travels over direct WebRTC.
No owner-operated server, account, API key or extra npm dependency is needed.
This is **not** literally zero third-party infrastructure: signaling, STUN
and the CDN are external, and strict NAT/CGNAT networks may require TURN.
There are no bundled TURN credentials, no guaranteed connectivity and no host
migration. Anyone possessing a room code can attempt to join; use it with a
trusted opponent. This is casual peer-hosted play, not cheat-resistant ranked
multiplayer. Backgrounding or pausing suspends play; both players resume.

### Validation and test checklist

`npm install`, `npm test`, `npm run build`, then `npm run dev -- --host`.
The added Node tests cover packet validation, shot bounds, host authority and
idempotent cleanup. Static JavaScript parsing was checked during authoring;
**the game, build, new tests, WebRTC and audio have not been executed or heard
in the authoring browser**. These checks must pass before merging.

1. Use two visible browser windows (not a background tab), host in one and
   join its link in the other. Test on two real devices over Wi-Fi as well.
   Camera/mouse pointer lock requires the focused window. Phone LAN access
   may need an HTTPS preview for secure browser APIs.
2. Verify movement/aim, charged shots, HP/results, parry/dodge, duplicate-click
   protection, leaving, timeout, pause/resume and creating another room.
3. Repeat on iPhone/iPad Safari and Android Chrome: simultaneous move + drag
   + STRIKE, rotation/URL-bar resizing, audio first tap, mute, menu and exit.
4. In solo, try all twelve astras and each charge/impact. On headphones check
   front/back/left/right/distance, avoid excessive volume and tune the bass mix
   by ear. Procedural sound quality and mobile CPU/GPU cost remain unmeasured.
5. Burn a patch, then cast Brahmastra/Brahmashira again: burnt/yellow/regrown
   patches must remain still, while fresh grass detaches as shrinking, rotating
   tufts. Start another battle and confirm grass/history reset.

See [implementation notes](docs/online-multiplayer.md) for architecture and
trade-offs. Do not merge until the device/build checks above are complete.
