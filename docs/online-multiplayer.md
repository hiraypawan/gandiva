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
strategy). identity:none allows two windows in the same browser profile.
Host and guest handshake distinct roles, bind one peer and validate protocol,
round, finite numeric bounds, pose length/flags and cadence. A 15 Hz compact
seven-number pose contains position, yaw/pitch, draw and defensive flags.
Each player predicts their own movement; the existing remote rig interpolates.
Only release/spawn/impact and HP messages are reliable discrete game events;
HP also refreshes at 15 Hz. No full scene or per-frame render state is synced.
The host computes arrow trajectory, collisions, damage and the result. The
guest renders host-created arrows, never resolves damage. Online arrows do
not destroy buildings; this avoids unsynchronized random rubble/world state.
Local release audio is immediate; guest projectile appearance waits for the
host echo. There is no rollback, server anti-cheat or full lag compensation;
reported guest defence/position is only bounded, not independently trusted.

Room codes are eight cryptographically generated characters. Join links use
the current origin/path (including Vercel preview/local origins), with ?room=.
No secrets or credentials are embedded. Losing a peer pauses and clears the
session. No silent reconnect or migration: return to the lobby and rejoin.
An interval checks heartbeat/timeouts and is cleared on leave. Public relays
and STUN are third-party servers; direct connectivity can still require TURN.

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
UI, movement and music cues remain; legacy attack-name calls produce no old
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
reachability; missing authenticated anti-cheat/host migration; complete online
astra replication; deterministic cross-client destructible environments.
No speculative gameplay balancing or unrelated art changes were made.

## Validation status

Acorn parsed each changed JavaScript module during authoring. Added five Node
regression tests are intentionally dependency-light (node:test/assert).
No game, tests, Vite build or realtime session was run by the authoring tool.
Run npm test and npm run build, then follow the two-window/device and solo
regression checklist in README before merging. Audio remains untested by ear.
