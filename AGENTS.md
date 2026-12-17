# Astrafall — Agent Guide

For any game-development task, load the `router` skill first and follow the skill it points to.

- Project: **Astrafall** (working title), an original mythic-fantasy first-person arena-combat prototype pivoting away from direct epic adaptation. Read `GAME_PIVOT_BRIEF.md` before adding lore, characters, names, or modes.
- Stack: Vite + Three.js r187 (`three/addons/*`), plain ES modules in `src/`, DOM HUD in `src/ui/hud.js`.
- Entry: `src/main.js`. Rendering pipeline: `src/core/renderer.js`. World: `src/world/env.js`.
- Skills live in `.agents/skills/` (installed from `gamedev-skills/awesome-gamedev-agent-skills`).
- Dev: `npm run dev` · Build: `npm run build` · Preview: `npm run preview`.
- No external models/textures are required: all geometry, textures, audio and VFX are procedural.
