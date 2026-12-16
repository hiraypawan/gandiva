# Gandiva — honest development roadmap

## Product target
A browser-playable, Mahabharata-inspired squad battle royale with readable, tactical astra combat. The current product is a single-player Arjuna-vs-Karna duel prototype. Do not label it multiplayer, battle royale, 5v100, or AAA until those systems exist and have been tested.

## Milestone 0 — Make the demo reproducible (now)
- Install from the lockfile and verify a production build.
- Record current scope and avoid presenting ambient elephants or scripted boss behavior as army AI.
- Keep the current duel playable while future work is developed behind an explicit mode boundary.

**Exit checks:** `npm ci` and `npm run build` succeed from a clean checkout; duel still starts and has win/lose/restart flows.

## Milestone 1 — Combat vertical slice: Arjuna plus a small battlefield squad

**Progress in this branch:** Added a selectable offline Kaurava skirmish with eight enemy archers, telegraphed volleys, player damage/death, enemy health/death, astra area damage, and a kill-all win condition. This is an initial playable slice—not the planned allied squad, cover/navigation AI, or full encounter balance. Those remain open before Milestone 1 can be called complete.
- Add a compact encounter (e.g. 5 allied fighters vs 10 Kaurava troops) as a separate skirmish mode, not a disguised expansion of the boss duel.
- Implement reusable troop data, faction/team identity, health/death, and clear attack telegraphs.
- Start with a simple finite-state AI: guard/hold → perceive nearby threat → approach or seek cover → attack → recover; add reaction delay and last-known target position so bots are fair.
- Make player arrows and selected astras damage troops; make troop attacks damage Arjuna and allies. Ensure friendly fire rules are explicit.
- Show a clear objective, alive counts, damage feedback, and a short after-action result.
- Use low-cost shared geometry/materials or instancing where possible; profile before increasing unit counts.

**Exit checks:** encounter can be completed or lost; bots can be killed, attack, and move without getting stuck; no free damage through walls; stable frame pacing with 15 actors on target browsers.

## Milestone 2 — Map and encounter design
- Build one authored, bounded Kurukshetra slice with recognizable landmarks, readable lanes, cover, elevation, and 3-4 distinct combat spaces.
- Add nav/obstacle representation for bots and debug overlays for paths, perception, and state.
- Add deliberate spawn points, safe out-of-bounds behavior, and an encounter director that spaces enemy pressure.

**Exit checks:** players can navigate by landmarks; all bot routes are reachable; multiple tactical approaches work; collision and visibility are tested across the slice.

## Milestone 3 — Battle-royale rules, offline first
- Add match phases: lobby/briefing → deployment → looting/loadout → combat → shrinking danger zone → elimination → victory/results.
- Define squad size, revive/elimination rules, loot economy, resource caps, and match duration before content scale.
- Validate with bots in a 5v20 simulation; tune visibility and readability before considering 100 agents.

**Exit checks:** complete match loop, no softlocks, meaningful choices, stable target-device performance with 20 simulated combatants.

## Milestone 4 — Multiplayer foundation
- Select server-authoritative networking architecture and define ownership, replication, reconciliation, matchmaking, and disconnect recovery.
- Add a small private 2-5 player test before adding public queues or competitive promises.
- Add security/anti-cheat, telemetry, moderation, and operational plans before public release.

**Exit checks:** repeatable multiplayer sessions with latency simulation, reconnect tests, server validation, and no client-authoritative combat outcomes.

## Milestone 5 — Content and production quality
- Commission/author consistent character rigs, animation sets, VFX/audio identity, environments, UI, and accessibility options.
- Build astra roles around counterplay and clear tells; balance each ability with cooldown/resource constraints and team interactions.
- Add automated checks, performance budgets, browser/device QA, save/settings behavior, and release packaging.

**Exit checks:** content-complete vertical slice at target quality, benchmarked on minimum hardware, and playtested by people outside the development team.

## Priority order and guardrails
1. Reproducible build and playable duel (Milestone 0).
2. Interactive small squad encounter (Milestone 1) — the next actual game-development milestone.
3. Authored playable map (Milestone 2).
4. Offline match rules and scale proof (Milestone 3).
5. Networking and production content (Milestones 4-5).

Do not jump directly to 100 bots or networking. First prove that a small encounter is fun, readable, fair, and performant. The 5v100 target is a long-term scale goal, not a reasonable first implementation target for the current browser prototype.
