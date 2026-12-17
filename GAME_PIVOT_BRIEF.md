# Astrafall — working title and game pivot brief

> **Status:** Concept direction for prototyping, not a final title or legal clearance. "Astrafall" is a temporary working name; clear the final name and branding before public release.

## Product promise
A competitive first-person fantasy arena game where teams win through precise bow-and-blade combat, coordinated supernatural abilities, and smart use of space. Its world is an original mythic civilization with South Asian-inspired design influences—not a retelling or named era from a real-world epic or religious cosmology.

## Non-goals
- Do not present this as a Mahabharata adaptation or use its named characters, factions, events, sacred weapons, or places as game content.
- Do not call the prototype a battle royale, online multiplayer, 5v5, or AAA game until those systems exist and are tested.
- Do not copy Valorant's characters, maps, ability kits, visual identity, or round structure. Learn from the broad genre conventions, then make distinct mechanics and presentation.

## Core pillars
1. **Skill-first ranged combat:** deliberate bow draw/release, readable projectile travel, movement, dodge, and defensive timing.
2. **Team tactics through magic:** abilities create choices—reveal, deny, displace, protect, or control—not just larger damage numbers.
3. **Fair readability:** every high-impact attack has an understandable tell, response window, and counterplay.
4. **Original mythic identity:** invented cultures, names, symbols, histories, and weapon lore; research and consult cultural expertise as the art direction develops.
5. **Fast rematches:** concise rounds, clear outcomes, and immediate retry/rematch flow.

## Modes, in order
1. **Practice duel (offline):** one player vs a training opponent; validate aiming, movement, defense, and one ability loadout.
2. **2v2 local/offline prototype:** small map, two roles per side, short objective rounds. Validate team readability and interaction before networking.
3. **5v5 online tactical arena:** primary competitive target only after server-authoritative networking, replication, latency tests, matchmaking, and security design.
4. **Optional large-scale mode:** separate product milestone only after performance and content feasibility are demonstrated; not required to ship the core arena game.

## First playable milestone: original 1v1 combat slice
- Replace epic-specific presentation and lore with provisional original branding.
- Retain the existing duel as a mechanics sandbox while removing named historical/religious characters and factions from the player-facing experience.
- Define three prototype ability archetypes: **Cinderfall** (damage), **Galeweave** (displacement), **Mirage Ward** (projectile defense). Names and effects are placeholders for testing, not a final roster.
- Add a concise, self-explanatory briefing and round result; validate movement, projectile hit consistency, attack tells, ability resource/cooldown clarity, defeat, and retry.
- Keep the existing archer skirmish code only as legacy mechanics until replaced with original enemy naming and refreshed encounter presentation; do not treat it as the competitive mode.

### Implementation progress
- Provisional title-screen identity, animated orbit sigil, mode cards, reduced-motion handling, and idle-only 3D rival preview are implemented.
- Player spell input is now limited to three slots. Galeweave pushes the rival/nearby skirmish units to create space; Mirage Ward absorbs one incoming projectile during its active window; Cinderfall remains the damage projectile.
- Added an original arena landmark set-piece: octagonal inlay, eight floating beacon pylons, and four ground nodes, animated in the scene loop.
- Added four waist-high cover blocks and collision queries. Player movement and enemy approach resolve around blockers; projectile segments are stopped by cover. This is a small test arena, not a full production map/navmesh.
- Replaced the active rival's chariot/bespoke costume assembly with an anonymous humanoid rig and teal/indigo arena palette; removed the shrine, faction banners, and distant army props from active environment construction.
- Renamed the archer encounter and source-facing resources to original terminology; player-facing spiritual/epic naming has been removed from active JS screens and gameplay copy.
- Added an offline **2v2 Team Arena** mode: one human and one allied bot against two rival bots, with team-aware swept projectile hits, friendly-fire filtering, cover blocking, team elimination, and a round result screen.
- Added automated checks for spell slots, arena construction/collision, idle-only rival preview, balanced 2v2 setup/elimination, and team projectile collision.
- Still open: broader terrain/character art production, robust pathfinding and multi-agent tactics, gameplay-level browser QA, and balance with fresh players. This is not online multiplayer or production-complete.

### Exit criteria
- New players can understand the objective and core controls without outside explanation.
- Duel can be won/lost/restarted; projectiles and abilities give consistent feedback.
- No direct epic character, faction, named sacred weapon, or place references remain in player-facing copy for the new game identity.
- Build passes and mode claims accurately describe offline prototype scope.

## Production roadmap
### A — Rebrand and prototype contract (current)
Choose provisional title/voice; remove direct epic-specific screen copy; define reusable combat pillars and explicit non-goals. Get cultural/legal review before public release.

### B — Tighten the duel
Audit hit detection, damage fairness, parry/dodge tells, starting loadout, round pacing, and replay. Replace twelve key-bound abilities with a small, learnable kit and distinct counterplay. Test with fresh players.

### C — Original arena map slice
One compact authored map with sightlines, flank routes, cover/obstacles, spawn safety, clear silhouettes, and performance budgets. Bot navigation and debug visualization are required before increasing AI count.

### D — 2v2 proof
Add ally/enemy team identities, teammate targeting rules, revive or elimination choice, round objective, score, rematch, and basic bots. Test whether coordination creates meaningful play.

### E — Online technical spike
Prototype server-authoritative combat with two clients, latency simulation, disconnect recovery, and server-side hit/ability validation. Do not build ranked/matchmaking before this passes.

### F — 5v5 alpha
Scale to 5v5 with a small distinct roster, map, match rules, telemetry, moderation/privacy planning, accessibility, and measured minimum-device performance.

### G — Release-quality production
Commission cohesive character rigs/animations, map art, VFX/audio, onboarding, QA automation, localization, security review, and release operations. "AAA quality" is not a code change; it requires sustained content, production, playtesting, and budget.

## Decisions still open
- Final title and fictional-world naming system.
- First-person only vs optional third-person presentation.
- Primary mode objective (site capture, relic extraction, or another original format).
- Whether 1v1/2v2 are permanent modes or training/party variants around 5v5.
- Target platform, networking backend, budget, team size, and release expectations.
