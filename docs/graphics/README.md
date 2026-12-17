# Astra Yug — Graphics Upgrade (PlanGraphics phases)

All phases of `PlanGraphics.md` are implemented in `src/`. This folder keeps
reference screenshots of the result; numbers below were measured in headless
Chrome (software GL, medium tier) via the in-game stats overlay.

## How to inspect
- Open the game with `?stats=1` or press **F3** to toggle the perf overlay:
  fps / ms, render scale, tier, dpr, draw calls, triangles, shader programs,
  visible lights, AA mode, live particles.
- Screenshots: `after-fight.png`, `after-fx.png`, `after-all-phases.png`.

## Phase summary

| Phase | What shipped | Where |
|---|---|---|
| 1 Clarity | Adaptive ladder spends features before resolution; floors 0.62/0.72/0.82; DPR up to 2.0 high / 1.25 medium capped by pixel budget (1.6/2.6/4.6 MP); MSAA 4×/2×/FXAA; post cleanup (grain 0.006, vignette 0.22, chroma 0.00012, sharpen 0.10) | `core/renderer.js` |
| 2 Lighting | PCF shadow map 1024/2048/3072, cadence 1/2/2, static texel-locked frustum; fog density 0.00115 for aerial depth; contact blob shadows under fighters | `core/renderer.js`, `world/env.js`, `world/humanoid.js`, `combat/fighter.js` |
| 3 Ground | Graded radial terrain (32.4k verts, 1/3/10 m rings, analytic normals); 512² detail albedo + normal + roughness map; `aPath` packed-earth path shading; mirror puddles with ripple wobble + slope tilt; 0.6 m arena floor grid; crater cracks painted into a 256² crack mask and rendered in-shader (slit + lit lip, no floating mesh); GPU earthquake ground wave (`uQuake`) | `world/env.js`, `world/elements.js`, `world/destruction.js` |
| 4 Houses | Procedural albedo+normal sets for stone/mud/wood/thatch/cloth + clay props; ragged multi-tier thatch, stone plinths, door/window frames, pavilion capitals, watchtower railing/ladder/lantern, layered storehouse roof, tent ribs, stall awning; UV texel density scaled per piece | `world/destruction.js` |
| 5 Vegetation | 3 near tuft variants (4/5/6 blades, up-blended normals + sheen), near-eye grass height boost, far fade into terrain albedo; leaf-cluster albedo atlas for canopies; bark albedo+normal for trunks | `world/env.js` |
| 6 Characters | Higher topology (head 22×18, torso 16, limbs 12), procedural fabric/skin/leather micro-normals, uttariya band + waist knot + elite gold trim, blob shadows | `world/humanoid.js` |
| 7 Particles | 2×2 sprite atlas (smoke/ash/droplet/ember) with per-particle cell + rotation, near-camera dust fade; 2×2 scorch decal atlas with per-decal cell | `fx/fx.js` |
| 8 Perf | Stats overlay, accumulated render stats across all passes, runtime invariant checks (light count, program count) | `main.js`, `core/renderer.js` |

## Measured (headless Chrome, medium tier, software GPU)
- Render scale held at the 0.72 floor during a 6-astra 5v5 burst (was 0.52).
- Draw calls ~594, triangles ~1.12 M (includes shadow/mirror passes), particles up to ~800.
- Visible point lights constant during casts; no new shader programs after warmup.
- Build: `npm run build` → 46 modules, ~1.16 MB (318 kB gzip).

## Notes / deliberate deviations from the draft plan
- three r187 removed `PCFSoftShadowMap`; `PCFShadowMap` is used instead.
- Terrain/building textures are 512²/256² (not 1024²) to keep boot-time
  procedural generation fast; same technique, cheaper load.
- Tree canopies stay instanced blobs with a leaf-cluster albedo atlas rather
  than alpha-cutout cards, preserving the single-instanced-mesh canopy and its
  wind/vortex shader.
- Shadow frustum is static over the arena (texel-locked by construction), so
  no cascade snapping is needed.
