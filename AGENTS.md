# Astra Yug — Agent Guide

For any game-development task, load the `router` skill first and follow the skill it points to.

- Project: **Astra Yug**, a shastra-astra arena fighter (1v1, 2v2, 5v5) set in a mythic Treta/Dwapar yuga war.
- Stack: Vite + Three.js r187 (`three/addons/*`), plain ES modules in `src/`, DOM HUD in `src/ui/hud.js`.
- Entry: `src/main.js`. Arena director: `src/arena/arena.js`. Rendering pipeline: `src/core/renderer.js`. World: `src/world/env.js`.
- Skills live in `.agents/skills/` (installed from `gamedev-skills/awesome-gamedev-agent-skills`).
- Dev: `npm run dev` · Build: `npm run build` · Preview: `npm run preview`.
- No external models/textures are required: all geometry, textures, audio and VFX are procedural.
