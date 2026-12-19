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
| Third-person / first-person view | `V` (default: third-person) |
| Pause | `Esc` |

**Vampire Noble character**: every warrior on the field is the rigged Vampire Noble from
`Character/out/vampire_noble_FINAL.blend`, exported to GLB (`public/models/vampire_noble_hero.glb`
for you and the 1v1 opponent, `vampire_noble_low.glb` for allies and the 5v5 crowd) with the
nine baked clips IDLE / WALK / RUN / CROUCH / JUMP / FLY / COMBAT_ATTACK / HURT / DEATH.
You play in third person by default (over-the-shoulder chase camera, the gada in the right
hand, the same swings as the first-person view); press `V` to switch back to first person
at any time. Online duels use the same models for both players — the remote warrior's
attacks, hurt and death play from the synced pose/health packets. Re-export after editing
the character with `blender --background Character/out/vampire_noble_FINAL.blend --python
Character/build/export_game.py -- hero` (or `-- low`).

**Pashupatastra (`-`)**: hold `LMB` and move the aim to paint a line in the air or on the
ground (time slows), release to cut everything along it — foes, arrows, serpents, buildings, earth.
A blade wave travels down the stroke as it cuts. **One use per battle** — the slot greys out
afterwards until the next match.

**Health regeneration**: after 4 seconds without taking damage your warrior recovers
4.5 life per second, up to 100. Any hit restarts the delay. Online, the host applies the
same rule to both players so neither side can out-heal the other.

**Menus**: every in-game control (Pause/Resume, Practice/Fight, Mute, Main Menu, Exit Game)
lives behind one **MENU** button in the top-right corner. Tap it to open the dropdown, then
tap an item; it closes on outside click or when the match leaves play.

## The twelve astras

Agneyastra (`1`), Varunastra (`2`), Vayavyastra (`3`), Nagastra (`4`), Gandharvastra (`5`),
Sammohanastra (`6`), Aindrastra (`7`), Brahmastra (`8`), Rudrastra (`9`), Anjalika (`0`),
Pashupatastra (`-`), Brahmashira (`=`).

Every element has its own material language now — no two astras share an effect:

| Astra | What you see | What it does |
|---|---|---|
| Agneyastra (`1`) | Billboarding flame columns, smoke, burning ground. Hold: a **meteor** falls with a warning ring. | Burns, spreads through grass and houses; burning foes keep taking damage (soaked foes cannot burn). |
| Varunastra (`2`) | A solid blue **surge** ring with a foam crest, a water crown, spray and a continuous wet sheet. | Puts fire out with steam, soaks the ground, slows soaked foes and stuns in a tidal wave. |
| Vayavyastra (`3`) | A **cyclone**: nested spinning shells, helical dust ribbons, lifted straw/dust points. | Shoves along your aim, scatters arrows, feeds fire or (3 clicks / hold) blows it out and dries the ground. |
| Nagastra (`4`) | A serpent arrow flies to the mark, then the swarm crawls out there. | Binds (roots) the mark, then serpents hunt with venom. |
| Gandharvastra (`5`) | Mirrored ghost clones + phantom cast sounds from empty ground. | Clones draw arrows, speed buff, foes fire slower. |
| Sammohanastra (`6`) | Concentric pacifying rings and drifting motes. | Freezes foes in place for 2 s (they wake early on a heavy blow). |
| Aindrastra (`7`) | Cloud deck, rain veil, branching bolt, **chain arcs** to nearby foes. | Wet ground widens the chain and adds damage; thunder rolls in after the flash. |
| Brahmastra (`8`) | A black sphere event horizon with a camera-facing photon ring, tilted swirling accretion disc and polar jets; the **whole sky** turns to night (sky dome, horizon and mountain ridges), stars open above. | The screen dim is capped so the fight stays readable. |
| Rudrastra (`9`) | Storm cloud, rain, telegraphed strikes inside the aimed zone. | 3 strikes (7 on hold), each with its own bolt and thunder. |
| Anjalika (`0`) | A six-winged flaming arrow with a trailing wake. | Single-hit pierce; **executes** a spent foe (×2.5 under 35 % life, ×4 under 15 %). |
| Pashupatastra (`-`) | A drawn line that a blade wave sweeps along, ash-blue sparks. | Cuts foes, arrows, serpents, buildings and earth — one use per battle. |
| Brahmashira (`=`) | Five of the same rifts pulling, bursting in sequence, then a final detonation; the night sky lifts afterwards. | Costs life on cast but can never drop you below 5. |

Field statuses (burning, soaked, bound, still, venom) show on the enemy roster chips; your own
haste/illusion/cooldown chips sit under the health bars. Looping field ambience follows fire,
wet ground and wind, and any loop that stops being refreshed fades itself out within ~0.8 s
so nothing can drone on. Ground fires burn out in about 8 s and wet ground dries in about
5 s, so fire/water ambience fades within seconds of a cast. There is **no background music**
(drone and drum/melody sequencer are disabled); only astra, impact, movement and UI SFX play.
Every astra has both a cast and an impact voice; the two void astras tear the sky open with a
loud vacuum voice (mid moan, reversed inhale, howl, gongs, eerie whistles, heartbeat, sub) and
detonate with a tearing shockwave burst. Sound budgets are enforced in the voice layer:
astras `1`–`7` never sound longer than **3 s**, astras `8`–`=` (Brahmastra, Rudrastra,
Anjalika, Pashupatastra, Brahmashira) ring for **5–6 s** with a long rumble tail to match
their animation, and field ambience loops are capped at 3 s. Every voice has a hard layer
budget: Brahmashira's first rift plays the full vacuum/burst voice and the other four play
light 6-layer rifts, so a hold cast creates ~770 audio nodes instead of ~3100 (the old load
could kill audio on mobile). Audio scheduling errors are caught, and a suspended AudioContext
is resumed on the next tap/key. Online duels use the same path for your own casts and the
same light-rift replay for the opponent's Brahmashira. Audio also adds water
surge/splash, cyclone howl, meteor whistle, delayed thunder and blade cuts.

**Recovery**: every astra has a short recovery after it is cast (0.7 s for thunder up to 8 s for
Brahmashira; holding costs 1.5×). The slot fills dark while it recovers — the next press is
refused until it clears. Pashupatastra stays spent for the rest of the battle.

**The field fights back**: a cyclone bends the grass and lifts tufts like the void does, fire
burns you too in a real fight (not in practice), fire and storm scatter enemy fighters, wet
ground slows them and carries lightning, and a heavy blow wakes a stunned foe.

## Touch controls (phones & tablets)

On touch devices (iPhone, iPad, Android) the game switches to the touch layout: the astra
hotbar moves to the top, every slot is tappable, and the only persistent button beside it is
the **MENU** dropdown (no row of buttons covering the astras). The health/karma bars sit
top-left, and the bottom corners hold an on-screen stick (left) and the action pad (right): `POWER`
(cycles gada → twelve astras), `STRIKE` (tap to swing, hold to charge), `FOCUS`, `PARRY`,
`DODGE`, `JUMP`. Drag anywhere on the canvas to look around.

- **Layout**: the touch layout is driven by a JS `touch-ui` class (not only
  `(pointer: coarse)`), so it still holds when an Android tablet has a Bluetooth mouse
  attached. Portrait phones get a centred 6×2 astra grid with 44 px targets; wide/landscape
  phones and tablets get one 12-slot row, with the health panel, roster, guide, toast and
  rotate hint placed in separate bands — verified with device emulation (412×923 portrait and
  915×412 landscape) with zero overlapping HUD rects and no horizontal overflow.
- Safe-area insets are respected on notched phones (portrait and landscape); landscape is
  recommended and the rotate hint sits clear of the HUD.
- **Quality**: phones start on the low tier (1.4 MP pixel budget, FXAA instead of MSAA,
  half-float HDR falls back to 8-bit without float buffers). In `auto` mode the renderer now
  **promotes the preset** (`low → medium → high`) after 5 s of sustained headroom (above
  ~68 fps at full scale/tier) and **demotes** it after ~2.5 s at the floor (below ~37 fps),
  keeping the current render scale so the picture does not pop. Adaptive resolution drops
  shadows/mirror/bloom steps before touching resolution, and the heaviest tier drops the
  bloom chain entirely. 120 Hz phone screens are paced to 60 fps (one draw per 60 Hz
  simulation step) to cut GPU load and heat.
- **Resize**: mobile URL-bar slides and soft-keyboard resizes are debounced and small
  height-only changes are ignored so render targets are not reallocated mid-gesture.
- Audio unlocks on the first tap (required by iOS) and resumes on any later tap/key if the
  OS suspends it, the fight auto-pauses and audio suspends when the tab is hidden, a lost
  WebGL context is caught, and a friendly message replaces a blank page if WebGL 2 is
  unavailable.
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
- `src/audio/audio.js` — procedural Web Audio SFX (no background music) + field ambience
- `src/ui/hud.js` — HUD and screens

See `AGENTS.md` for agent/development conventions.


## Online astra duel (experimental)

Choose **Play Online**, then **Host a Room**. Share the generated link with one
opponent. Opening a link with `?room=CODE` fills the room code and joins on its
own; the code can also be typed and joined with **Join Room**. On desktop, click
the field once to capture the mouse (the click that captures it does not cast).

The online duel is the same fight as solo: pick one of the twelve astras with
`1`–`=`, cast with left mouse (click, fast clicks, hold to charge), `Q` for the
plain gada, `F` parry, `C` dodge, `RMB` focus, `Shift` run, `Space` jump. Both
players have 100 HP and the first warrior to fall loses. **Fight Again** asks the
opponent for a rematch on the same connection; **Main Menu** leaves the room. If
the opponent leaves or times out you are returned to the online lobby. Exit
stops rendering/audio and shows a Play Again screen (browsers generally cannot
close their own tabs).

The online module is a lazy-loaded chunk (never part of the offline boot) built
on bundled Trystero 0.27 strategy packages (`@trystero-p2p/nostr`, `-mqtt`,
`-torrent`). Both players join the same room code over **all three signaling
networks at once** — Nostr relays, MQTT brokers and BitTorrent trackers — and
`src/net/transport.js` merges them into one virtual peer: the first channel that
finds the opponent starts the match, every message is sent over all connected
channels (duplicates dropped by sequence number) and a channel drop is hidden
while another survives. A strategy whose relays are blocked is skipped; only
when none of the three can be reached does the lobby report a signaling failure.
Hello packets are retried until the match starts, `bye` + `pagehide` notify the
opponent on tab close, and several public STUN servers are offered for NAT
traversal. Gameplay travels over direct WebRTC; no owner-operated server,
account or API key is needed.
This is **not** literally zero third-party infrastructure: the public signaling
relays and STUN servers are external, and strict NAT/CGNAT networks may still
require TURN (`window.ASTRA_TURN = [{urls, username, credential}]`; relay lists
can be overridden with `window.ASTRA_RELAYS = {nostr:[], mqtt:[], torrent:[]}`).
There are no bundled TURN credentials, no guaranteed connectivity and no host
migration. Anyone possessing a room code can attempt to join; use it with a
trusted opponent. This is casual peer-hosted play, not cheat-resistant ranked
multiplayer: the host owns both health totals, but each client resolves the
astras it casts and reports their damage, so a modified client could lie.
Backgrounding or pausing suspends play for both players; the field resumes when
both are ready.

### Validation and test checklist

`npm install`, `npm test`, `npm run build`, then `npm run dev -- --host`.
The Node tests cover packet validation, host/guest damage authority, pose
resync, remote pause/resume and idempotent cleanup, and the online module was
exercised with two simulated peers (handshake, astra casts, damage, rematch,
pause). **Real-browser WebRTC, device performance and audio have not been
verified.** These checks must pass before merging.

1. Use two visible browser windows (not a background tab), host in one and
   join its link in the other. Test on two real devices over Wi-Fi as well.
   Camera/mouse pointer lock requires the focused window. Phone LAN access
   may need an HTTPS preview for secure browser APIs.
2. Verify movement/aim, astra selection and cast (click/combo/hold) for several
   astras, that the opponent sees each cast, HP/results, parry/dodge, leaving,
   timeout, pause/resume, rematch and creating another room.
3. Repeat on iPhone/iPad Safari and Android Chrome: simultaneous move + drag
   + astra buttons, rotation/URL-bar resizing, audio first tap, mute, menu and exit.
4. In solo, try all twelve astras and each charge/impact. On headphones check
   front/back/left/right/distance, avoid excessive volume and tune the bass mix
   by ear. Procedural sound quality and mobile CPU/GPU cost remain unmeasured.
5. Burn a patch, then cast Brahmastra/Brahmashira again: burnt/yellow/regrown
   patches must remain still, while fresh grass detaches as shrinking, rotating
   tufts. Start another battle and confirm grass/history reset.

See [implementation notes](docs/online-multiplayer.md) for architecture and
trade-offs. Do not merge until the device/build checks above are complete.
