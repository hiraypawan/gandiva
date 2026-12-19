# Vampire Noble → game export & integration notes

Blender source of truth: `Character/out/vampire_noble_FINAL.blend`.
Game assets: `public/models/vampire_noble_hero.glb` (LOD0) and `public/models/vampire_noble_low.glb` (LOD2).

## Re-export

```
cd Character
blender --background out/vampire_noble_FINAL.blend --python build/export_game.py -- hero
blender --background out/vampire_noble_FINAL.blend --python build/export_game.py -- low
```
Each run (~3-4 min) is self-contained and never saves the .blend.

What `export_game.py` does:
1. Rebuilds the particle hair from scratch (`geo_hair2.setup_particles`) and simulates its
   44-frame dynamics in memory (disk cache untouched), then extracts parent strands and
   builds wide ribbon "hair card" geometry (~6 mm root tapering to ~2 mm; particle hair
   cannot be stored in glTF).
2. Merges every character mesh into ONE skinned mesh and collapses the 22 procedural
   materials into 5 GPU materials (albedo in a per-corner `COLOR_0` vertex colour, the
   transparent cornea shell dropped): `W_Body` (matte cloth/leather), `W_Leather` (skin,
   coat, boots, gloves), `W_Metal` (silver + gunmetal), `W_Eye` (iris texture + emission),
   `W_Hair` (double-sided). -> 5 draw calls per character instead of 22.
3. Builds a stripped armature from every bone that carries vertex weights (117 joints:
   the 160-bone DEF set trimmed to the weighted ones + the face/eye/lid/brow/coat control
   bones the Eyes, Brows, Lashes, Head skin and Coat are bound to; re-parented to nearest
   weighted ancestor, top bone `root`).
4. Samples the 9 original actions frame-by-frame on the full Rigify rig and bakes them
   onto that skeleton as LINEAR fcurves (loops get a closing key so the clip period is
   exact; one-shots span N-1 frames). Clips: IDLE 4.0s, WALK 1.17s, RUN 0.75s, CROUCH 2.67s,
   JUMP 1.79s, FLY 2.0s, COMBAT_ATTACK 1.63s, HURT 1.04s, DEATH 2.63s (all 24 fps source).
5. Exports GLB (animations as separate clips, constant channels optimised away).

Variants: `hero` = full meshes + 2,944 hair cards -> 135,228 tris, 8.8 MB, 117 joints,
9 clips, 5 primitives. `low` = LOD2 decimated meshes + 845 hair cards -> 25,101 tris,
3.2 MB. (`mid` = LOD1 58k tris is also supported by the script and not shipped.)

## Game integration

- `src/world/character.js` — `preloadCharacters()` (GLTFLoader, called at boot in main.js),
  `CharacterInstance`: SkeletonUtils clone + own AnimationMixer + cloned materials (battle
  soot stays per fighter), `play()` state helper, `attachProp()` bone attachment helper.
  Rest-pose model faces +Z (yaw 0 = game forward -Z after `rotation.y = yaw + PI`).
  Only the `hero` variant casts real shadows; the crowd LOD uses its blob shadow.
- `src/combat/fighter.js` — AI fighters use the character: IDLE/WALK/RUN by speed,
  COMBAT_ATTACK synced to the aim wind-up (one-shot), HURT on damage, DEATH clamped,
  stunned = slow IDLE; bow prop attached to `DEF-hand.L`. Elite tier (1v1 + online remote)
  gets `hero`, everyone else `low`. Battle soot/scars tint the cloned materials; the old
  buildHumanoid rig is no longer used by fighters (function kept in humanoid.js, plus new
  exports `makeBlobShadow` / `makeBow`).
- `src/combat/player.js` — third-person by default: the avatar follows `pos`/`yaw`,
  clips IDLE/WALK/RUN/JUMP (stretched over the 0.7 s airtime)/COMBAT_ATTACK (length matched
  to the swing gesture)/HURT/DEATH, gada attached to `DEF-hand.R`. `this.pos` stays the
  logical eye point (camera may sit 3 m behind it); `V` toggles first-person (view saved in
  localStorage `astra_view`); `muzzle()` fires from the character position. The arena hides
  only the FP rig when the player falls, the TP body stays on the field.
- `src/arena/arena.js` — `setViewActive()` / `onFallen()` instead of touching
  `player.view.visible`; melee strike origin uses `player.pos`.
- `src/net/duel.js` — unchanged: the online remote is a normal `Fighter` with
  `networkControlled = true`, so it inherits the character + clips from the synced pose
  (RUN/WALK from velocity, COMBAT_ATTACK on its aim flag, DEATH from health packets).

## Verified (headless Chrome, Intel Iris Xe, 1280x720)

- 1v1: player hero + elite enemy hero; all clips switch correctly for swing / jump / hurt /
  death / enemy aim / enemy death (DEATH clamped). Online remote path: RUN -> WALK ->
  COMBAT_ATTACK -> HURT -> DEATH from pose/damage events.
- 5v5: 9 low-LOD fighters + hero avatar all ready and animating; no console errors.
- Perf: characters add ~31-34 draw calls in 1v1 (2 heroes incl. shadows); frame cost on this
  iGPU: 1v1 within noise (GPU-bound scene), 5v5 about +9 ms at render scale 0.75 (dynamic
  scaler absorbs it). 22->5 materials and crowd shadows off were the main wins.
- `npm test` 18/18, `npm run build` ok, `vite preview` loads GLBs with no errors.

## Face paint / character lighting (in-game clarity pass)
- `merge_materials()` now paints the main facial colour cues into `COLOR_0` on the skin
  polygons (the 4K skin texture cannot ride on the flat web materials): wine lips around
  the mouth seam (z 1.5972, ellipse rx 24.5 mm / rz 7.6 mm, front-facing only), dark
  nostril undersides, and a slightly darker porcelain skin base (#b3a3ad, was #c2b4bd which
  clipped to flat white under the game sun).
- `src/world/env.js` adds a dynamic camera-relative character light rig: warm key
  (above-right of the view), cool fill (left), rim (behind the subject), re-aimed every
  frame in `_aimCharacterLights(camera)` from the camera's world matrix. They scale down
  with `setSky` dark/storm but never below ~0.6x, so faces stay modelled and readable when
  the sun is behind the character, in close-ups, storms and the black-hole night.
- `src/world/character.js` raises the cloned `W_Eye` iris emissiveIntensity to 1.35 so the
  crimson eyes carry at distance.
- Re-export both GLBs after touching `export_game.py`:
  `blender --background out/vampire_noble_FINAL.blend --python build/export_game.py -- hero|low`
  (~2 min each).
