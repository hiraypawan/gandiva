# Astrafall — prototype roadmap

This file supersedes the original Gandiva/Mahabharata-specific roadmap. The pivot brief is the product source of truth: [`GAME_PIVOT_BRIEF.md`](./GAME_PIVOT_BRIEF.md).

## Current implemented state
- Three.js browser prototype with a first-person bow duel and an offline archer skirmish.
- Original placeholder UI identity: **Astrafall**; title, labels, opponent attack text, and spell names are now provisionally rebranded.
- The active duel rival now uses an original humanoid arena rig; a teal/indigo octagonal arena with cover and projectile/actor collision is active. The shrine, faction banners, and distant army props are no longer instantiated.
- Broader terrain/character art, full pathfinding, and battle content are still prototype-level and need further original art direction.
- The offline 2v2 mode is a bot-based prototype only. There is no online multiplayer, 1v1 matchmaking, human-vs-human team play, 5v5, or battle-royale mode.

## Next execution priorities
1. Continue replacing inherited character/world visuals and dormant identifiers; seek cultural and legal review before public release.
2. Three prototype spell archetypes are implemented (damage, displacement, one-projectile ward); validate fairness and tune with players.
3. Validate hit detection, attack tells, resource feedback, retry flow, and fresh-player comprehension in browser playtests.
4. Expand the original arena slice with more legible routes, obstacle debug views, and bot navigation. **First pass:** octagonal inlay, animated beacons, four waist-high covers, actor resolution, and projectile blocking. It is not a complete production map.
5. **Offline 2v2 proof implemented:** human + ally bot vs two rival bots, with team elimination and round result. Next validate bot movement/cover routing and match balance with browser playtests before considering online networking.
6. Prototype server-authoritative networking with two clients and simulated latency before expanding toward 5v5.

## Scope guardrails
The current project is not a finished game, AAA release, online competitive title, or 5v5 match. Keep all external descriptions accurate. See [`GAME_PIVOT_BRIEF.md`](./GAME_PIVOT_BRIEF.md) for milestones and exit criteria.
