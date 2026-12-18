# Online, world effects and lifecycle notes

## Existing architecture and integration plan

The application is a static Vite ES-module build. src/main.js composes the
Three.js scene, renderer, input, audio, environment, destruction, UI and Arena.
Arena owns title/fight/pause/result transitions and fixed combat updates.
Player owns local camera/movement/defence; Fighter owns humanoid/archer rigs
and AI; ArrowSystem owns ballistic arrows, swept hits and collision callbacks.
Powers/Elements/BlackHoles and world systems separately own the twelve astras.
State is distributed through class instances and Three.js objects, not one
serializable scene snapshot. Rendering state must not be sent over the wire.

Plan: reuse Player, one network-controlled Fighter, ArrowSystem and existing
Arena/HUD transitions; add an isolated online controller and a DOM navigation
module, with lazy P2P import. Preserve all offline powers rather than attempt
to replicate their random world destruction or create a second game engine.
Add rigid pooled grass debris and permanent battle-history gating, replace
the placeholder attack bank, and integrate lifecycle/mobile fixes centrally.

## Transport and authority

src/net/duel.js uses Trystero 0.27.0 (single lazy CDN entry, default public Nostr
strategy). identity:none allows two windows in the same browser profile. Host and
guest handshake distinct roles, bind one peer and validate protocol, round,
finite numeric bounds, pose length/flags and cadence. A 15 Hz compact seven-number
pose carries position, yaw/pitch, charge and defensive flags. Each player predicts
their own movement; the existing remote rig interpolates. A pose that is far from
the last one is rejected only for fresh samples: after a 500 ms gap the next pose
is accepted as a resync instead of freezing the remote forever.

The host owns both players' health. Damage is routed through game logic rather
than arrows: the remote fighter's takeDamage is replaced so every local astra,
gada hit, snake bite and venom tick is accumulated instead of applied. The host
subtracts that from the guest's HP directly; the guest batches the same amount
and sends one `hit` packet per 67 ms tick, which the host applies to its own
player through player.takeDamage (so dodge/parry still apply). HP then refreshes
at 15 Hz; the host's own player is read straight from player.hp every fixed step.
Guest self-damage (Brahmashira's 14 life) is reported the same way so the next
health packet cannot undo it.

Health regenerates after four seconds without damage at 4.5 life per second, up to
100. The guest's Player has local regeneration disabled (player.noRegen) so the host
is the only source of its health; the host applies the same delay and rate to the
guest's total and lets the 15 Hz health tick carry it, while real hits still send a
packet immediately.

Every astra cast is sent once as a compact `cast` event: astra id, gesture mode,
combo, charge, the resolved aim point and, for the ground-centred astras, the
caster origin (or the slash endpoints for Pashupatastra). The caster resolves its
own damage and visuals locally. The host also clamps every guest damage packet to the largest
burst a single astra can deal, so a modified client cannot claim an impossible hit. Strict
NAT / mobile carriers can be served by supplying TURN relays in `window.ASTRA_TURN` (an array
of RTCIceServer entries) before the duel starts; without them only STUN is used.
 The opponent replays the cast with a dedicated
visual-only routine that now runs the same element language as the caster
(fire bloom and meteor, water surge and crown, cyclone, cloud deck and rain,
chain lightning, void rifts, serpent arrow, pacifying rings, blade wave, light
arrow, illusion burst), plus the field status visuals it can derive from the
packet. The old shared plasma burst is no longer the default for any astra.

columns, telegraphs, fire/water/wind fields, terrain scorch, shared destruction
and the spatial impact audio) at the same point, never applying damage. Snakes
and illusion clones are spawned as passive visuals so they cannot bite on the
receiving side. A cast is rejected if its astra id is unknown or no point is
finite/bounded. No full scene, particle state or per-frame render state is synced.
PvP world destruction (buildings, craters, grass history) is simulated on each
client from the same cast points, so small rubble differences between the two
fields are expected and purely visual.

Room codes are eight cryptographically generated characters. Join links use
the current origin/path (including Vercel preview/local origins), with ?room=.
No secrets or credentials are embedded. Losing a peer closes the session and
returns the player to the online lobby with the reason; there is no silent
reconnect or migration. An interval checks heartbeat/timeouts and is cleared on
leave. Public relays and STUN are third-party servers; direct connectivity can
still require TURN. Pausing is symmetric: the paused player's field freezes for
the other side too, resuming locally while the opponent is still paused is
refused with a message, and the opponent's resume releases the frozen side
automatically. Rematch is negotiated in-room (`rematch`) and restarts both
clients through the normal match setup.

## Alternatives reviewed (18 December 2026)

- Trystero: no accounts/owner service, redundant public signaling, room IDs,
  direct WebRTC. Best fit for a static site and modest two-player state.
  https://github.com/dmotz/trystero
  https://github.com/dmotz/trystero/blob/main/docs/api.md
  https://github.com/dmotz/trystero/blob/main/docs/troubleshooting.md
- PeerJS: straightforward peer IDs and free public cloud signaling. Still a
  third-party broker, with the same NAT/TURN caveat; not needed as a second
  dependency/fallback runtime. https://peerjs.com/
- Manual SDP/ICE copy/paste: no signaling provider, but STUN/TURN may still be
  required across networks. Fully offline signaling alone does not guarantee
  internet reachability; awkward invitation/ICE UX. Not selected.
- Supabase Realtime Free: 200 peak connections, 2 million messages/month,
  256 KB max message, 2 active projects; inactivity pause after one week.
  https://supabase.com/pricing
- Ably Free: current pricing lists up to 500 monthly active users, $0/month;
  no assumption of older message/connection quotas. Requires account/service
  setup and reviewing current detailed limits. https://ably.com/pricing
- Pusher Channels Sandbox: 100 concurrent connections, 200k messages/day.
  https://pusher.com/channels/pricing/
- PartyKit is NOT a current free hosted fallback: its docs banner states
  deploys stopped 16 October and hosted platform shut down 23 October 2026.
  A migration/new provider is necessary. https://docs.partykit.io/

Hosted services are third-party servers, not the requested direct-P2P design.
Link-based join is feasible on static Vercel; no WebSocket endpoint belongs
in a Vercel static asset. Scope is a medium refactor for a focused bow duel;
fully synchronized twelve-astra destruction would be a large follow-up.

## Fresh versus previously attacked vegetation

Environment.react marks a monotonic 128x128 history for scorch/flatten/ember,
separate from decaying visible reaction channels. Water/drying/regrowth cannot
make a damaged patch fresh again within the battle. isFreshGround checks a
conservative neighbouring-texel footprint. GrassPull only samples eligible
source instances; original roots are hidden, and bounded pooled copies move
and rotate toward the vortex while shrinking from the original instance
scale. The old rooted tip-only vortex deformation is deleted. No scale-up.
At most 768 candidates/four detachments per frame, 96 airborne tufts and 384
removed roots; no scan/allocation proportional to all grass each frame.
Burnt/yellow/history-blocked grass is untouched. Flower/canopy vortex shaders
also sample history; ground dust and resting debris cannot rise from blocked
land. Reset restores source instances and clears history for a new battle.
The terrain itself is never translated by the pull. Device visuals untested.

## Procedural spatial attack audio

The old attack/element/void/chant SFX switch bank has been removed. Restrained
UI, movement and cue sounds remain (background music is disabled); legacy attack-name calls produce no old
placeholder sounds. New semantic cast/charge/release/flight/impact/vortex
events use src/audio/attacks.js, also used by online ArrowSystem events.
Profiles: Agni crackling bass/fire; Varuna rising filtered water rush; Vayu
airy bandpassed wind; Naga high hiss/rattle; Gandharva inharmonic shimmering
resonances; Sammohana slow, softer resonant tension; Indra sharp broadband
thunder/sub; Brahma descending vacuum/low bass; Rudra rough low rumble;
Anjalika bright piercing rise; Pashupata high cutting sweep; Brahmashira
longer/deeper vacuum and decay. These are synthesized identities, not samples.

Layered oscillators/noise/filter sweeps/envelopes and bounded LFOs feed HRTF
PannerNodes. Camera matrix position/forward/up updates the AudioListener;
attack world positions update panners (inverse distance, refDistance 5,
rolloff 1.15). Shared noise/impulse buffers, 24-voice cap, duplicate-impact
suppression and scheduled node cleanup constrain cost. A compressor and
25 Hz high-pass limit uncontrolled/infrasonic energy; bass still depends on
speakers and safe volume. Audio is created/resumed in a real gesture, with
persisted mute/master controls. No claim of quality without auditioning.

## Mobile, navigation and concrete fixes

- Input: suppress repeated mouse deltas in catch-up steps; retain pending
  input on render frames without a physics step; ignore text/button editing;
  leave Tab available for keyboard navigation; ignore UI/emulated mouse fire.
- Touch: independent button touch IDs; reset held keys, button owners,
  look/stick IDs and edges on pause/blur/menu; real action buttons.
- Main loop: remove double-applied slow-motion; keep online time unscaled;
  skip hidden rendering; freeze simulation in pause; update spatial listener.
- Renderer: use visualViewport dimensions on resize. Existing mobile DPR,
  reduced grass/shadows/AO, context-loss handling and reload recovery retained.
- UI: 44 px touch targets, safe-area persistent menu/pause/mute/exit, scrollable
  hotbar/screens; touch-accessible practice toggle; Enter cannot start solo
  behind settings/online forms. Hide timers cannot remove newer screens.
- Exit: cancel RAF/timers; clear input and powers/arrows/fighters; leave room;
  stop effects/music and close AudioContext; dispose render targets/renderer
  and reachable scene geometry/materials/textures; remove canvas and show
  Play Again. Menu keeps only its animated title scene, not combat updates.

Flagged, not fixed: real-device performance/audio balance; all-network NAT
reachability; missing authenticated anti-cheat/host migration; deterministic
cross-client destructible environments (rubble and grass history are simulated
per client from the same cast points and may differ slightly). No speculative
gameplay balancing or unrelated art changes were made.

## Long-distance lag pass

- **Remote pose interpolation**: snapshots are buffered and the opponent is
  rendered slightly in the past. The delay adapts to measured RTT and arrival
  jitter (60-260 ms) instead of lerping straight to the newest packet, which
  removed the stutter/jitter of a long-distance link. On a gap of under ~180 ms
  the last velocity is extrapolated (speed clamped) rather than freezing.
- **Pose anti-teleport relaxed**: the per-sample allowance now scales with the
  packet gap (max 3.5 m, ~34 m/s), so a dodge or astra knockback is no longer
  mistaken for a teleport and dropped. True jumps are still rejected and a
  >500 ms gap still resyncs.
- **RTT readout**: the existing 1 s heartbeat now carries a sequence number and
  is answered, giving a smoothed round-trip estimate; the status bar shows
  `Connected · astra duel · N ms` (throttled, only when it changes by >12 ms).
- **Fewer packets**: the host sends health only when it changed plus a 1 s
  safety resend instead of 15 Hz, cutting mobile-radio wake-ups while keeping
  hits and regen responsive.
- **Front-end cost**: HUD player bars, cooldown fills, lock hint, target hint
  and roster chips are all dirty-checked before touching the DOM; roster
  updates are throttled to ~11 Hz and buff chips to 10 Hz; the arena reuses one
  fighter-context object; the debug invariant traversal only runs with `?stats=1`.
- **Frame pacing**: fixed-step catch-up is capped at 3 steps, and the adaptive
  quality controller drops two tiers at once and sheds resolution faster when
  the smoothed frame time is below ~28 fps. Nothing about the visual presets
  themselves was reduced.

## Validation status

`npm test` (18 dependency-light node:test assertions, including snapshot
interpolation, knockback acceptance, ping/pong RTT and the Brahmashira hold
replay) and `npm run build` pass.
The online module was additionally exercised with two simulated peers over a
fake transport: handshake, pose exchange, all twelve astra replays (click and
hold), host/guest damage authority, health sync, match end, rematch, pause and
disconnect. Headless Chrome runs verified the HUD/roster
dirty-check savings (hud.player 1.1 -> 0.4 ms/s, arena+hud roster 1.8 -> 0.15 ms/s)
and the desktop/mobile layouts; no real WebRTC session between two devices or
physical phone has been measured, and audio remains untested by ear. Follow the two-window/device and solo
regression checklist in README before relying on it.
