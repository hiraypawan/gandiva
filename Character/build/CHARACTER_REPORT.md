# Astra Yug — Vampire Noble character: verified inventory

Source of truth: `Character/out/vampire_noble_FINAL.blend` (Blender 5.2.1 LTS), built by
`build_geo -> build_rig -> build_anim -> build_secondary -> build_face_rig -> finalize`.
All numbers below were read from the final blend and from live evaluation tests.

## Scene / collections
CHARACTER (skin + face + eyes), CLOTH (coat, lapels, collar, studs, shreds, sleeve sets, brooch),
HAIR (emitter + 4 particle systems), RIG (armature), LODS (LOD1, LOD2), ACTIONS, SCENE
(studio floor, 4 lights, camera), WGTS_Metarig (220 hidden rig widgets, non-rendering).
Hero bbox: 1.80 m tall (z 0..1.794), 0.72 m wide.

## Meshes (hero 112,696 tris, all skinned to RIG_VampireNoble)
| Object | tris | notes |
|---|---|---|
| Head | 39,178 | CC0 realistic male base (Human Base Meshes v1.4.1) adapted sculpt; 17 shape keys; Skin + MAT_LashLine |
| Waistcoat | 12,010 | damask + gunmetal + silver; Collision mod |
| CoatShreds | 9,240 | long coat tails |
| Coat | 5,520 | Solidify 7 mm, Cloth mod present but disabled (viewport+render False) |
| CoatBackDetails | 5,480 | |
| CoatStuds | 5,200 | silver studs |
| Necklace | 5,188 | silver + red gems |
| Boots | 4,848 | leather + sole + silver, Collision mod |
| EyeBalls | 3,760 | sclera, iris, pupil, cornea, glint |
| RoseBrooch | 2,996 | |
| Shirt | 2,944 | |
| Hair (emitter) | 2,860 | shrink-wrapped scalp inside skull, 4 particle systems, HairParticle |
| CoatCollar / CoatLapels | 2,200 / 1,568 | |
| Trousers | 2,216 | Collision mod |
| Gloves | 1,584 | full hands + fingers |
| SleeveSet.L / .R | 1,312 each | |
| LegsSkin / ArmsSkin / Torso | 892 / 640 / 836 | Torso has Subsurf |
| Brows / Lashes | 688 / 224 | 7 upper lashes per eye, 1.8-2.6 mm |

LODs: LOD1 50,893 tris, LOD2 20,646 tris — merged static A-pose copies, NO armature
(parent None, no modifiers).

## Materials (22) and textures
Skin (4K albedo/ao/rough/normal/subsurface from assets/skin_0001), LashLine, EyeSclera,
EyeIris (iris_striations.png), EyePupil, Cornea, EyeGlint, Brow, BrowLash, HairParticle,
Shirt, Trousers, WaistcoatDamask, CoatLeather, CoatLining, BootLeather, BootSole, GloveLeather,
Silver, Gunmetal, RedGem, Rose (+StudioFloor).
`out/hair_card_strands.png` exists but is not loaded by any material.

## Hair (particle system, Cycles only)
| System | parents | children | length | clump | dynamics |
|---|---|---|---|---|---|
| Hair_Main | 7,000 | 12 | 98 mm | 0.40 | yes (baked) |
| Hair_Fringe | 1,600 | 14 | 52 mm | 0.42 | yes (baked) |
| Hair_Center | 240 | 10 | 98 mm | 0.25 | yes (baked) |
| Hair_Nape | 420 | 8 | 50 mm | 0.30 | static |

~112k render strands. Disk cache: `out/blendcache_vampire_noble_FINAL/` = 44 frames x 3
dynamic systems (132 files, restored and re-baked 19 Dec). Hair_Nape is static so its
"0 frames, cache outdated" message is harmless.

## Rig — RIG_VampireNoble, 802 bones (Rigify human metarig + custom additions)
- 159 ORG, 167 MCH, 160 DEF deform, 220 control/widget bones, 40 HR hair, 34 CT coat, 22 face controls.
- Skeleton: root -> hips -> spine (6 DEF + tweak) -> chest/neck/head; clavicles; arms with
  IK + FK (hand_ik/hand_fk, upper_arm_parent IK/FK, pole targets, tweak bones); legs with
  IK + FK (foot_ik, foot_heel_ik, foot_spin_ik, toe_ik, thigh_ik_target, tweak bones).
- Fingers: 5 digits x 3 phalanges x L/R = 30 DEF finger bones + 8 palm bones + per-finger
  master curl controls (thumb.01_master, f_index/f_middle/f_ring/f_pinky .01_master).
  Live test: curling a master control moves 95-144 Gloves verts, 40-77 mm.
- Face rig: Rigify face bones (brows, lids, lips, cheeks, chin, jaw, nose, ears, forehead,
  temple, tongue, teeth) plus custom controls: EYE.L/R, EYE_LOOK, LID_UP/LOW.L/R,
  LID_FOLLOW_UP/LOW.L/R, BROW_IN/OUT.L/R, CHEEK.L/R, LIP_C.L/R, LIP_PRESS, JAW, SNARL.
- 118 rig drivers (lid follow, IK/FK switches) + 10 shape-key drivers on Head.
- 17 shape keys on Head: 10 corrective `Cor_*` (Blink, Squint, LipPull, JawOpen, Snarl,
  LipPress, Cheek) and 7 preset `EXPR_*` (NEUTRAL, FOCUS, INTENSE, EXERTION, WINCE, FIERCE, DEATH).
- Secondary bones: 40 HR_ hair bones (16 strands, 2-3 bones each, parented to DEF-spine.006)
  and 34 CT_ coat bones (9 chains) — all keyed in every body action.
- 8 IK constraints, 168 COPY_TRANSFORMS, 144 STRETCH_TO, 82 COPY_LOCATION, 45 COPY_SCALE,
  37 COPY_ROTATION, 36 DAMPED_TRACK, 9 ARMATURE, 6 LIMIT_ROTATION, 4 LIMIT_DISTANCE.
- Rest pose deformation of Head = 0.00000 m.

## Animations — 10 actions at 24 fps (each keys ~107 bones: body + face + hair + coat)
| Action | Frames | Seconds | Kind | Notes |
|---|---|---|---|---|
| IDLE | 96 | 4.00 | loop | slow blink, eye darts, micro brow; seam seamless |
| WALK | 28 | 1.17 | loop | seam within per-frame step range |
| RUN | 18 | 0.75 | loop | seam within per-frame step range |
| JUMP | 44 | 1.83 | one-shot | take-off/air/land |
| FLY | 48 | 2.00 | loop | seam within per-frame step range |
| CROUCH | 64 | 2.67 | one-shot | |
| COMBAT_ATTACK | 40 | 1.67 | one-shot | hand.R travels 1.59 m; snarl 0.69 |
| HURT | 26 | 1.08 | one-shot | returns exactly to start pose |
| DEATH | 64 | 2.67 | one-shot | full collapse; blink 1.0 |
| EXPR_PRESETS | 7 | 0.29 | poses | NEUTRAL..DEATH face pose-to-pose |

Per-action motion was verified by probing DEF-hand/foot, hips, head, chest, finger, hair and
coat bones on every frame (e.g. COMBAT_ATTACK hand.R 1.59 m, DEATH head 1.76 m, JUMP hand
1.03 m / coat 0.88 m, RUN foot 0.72 m, IDLE head 0.03 m).
Face: EYE_LOOK gaze drives the lids in every action (e.g. HURT LID_UP 0..68.7 deg, DEATH
0..66.7 deg, IDLE 0.5..23.5 deg); Cor_* correctives are driven during playback.
IK/FK switch state is static per file (legs IK, arms FK — set in finalize.py).
NOT animated: finger curl bones (actions key only hand_fk; fingers remain poseable by hand).

## Verified defects / caveats
1. Hair needs Cycles. `Hair.hide_render` is True in the saved blend (finalize calls
   `studio.set_engine('EEVEE')` which hides the emitter and never re-enables it on CYCLES).
   The 6 acceptance PNGs in `renders/acceptance/` therefore show the character WITHOUT hair.
   To render hair: set `Hair.hide_render = False` + Cycles (see `build/render_hair.py`).
2. Hair dynamics cache: scrubbing/jumping frames in Blender overwrites the disk cache and a
   large timeline jump (e.g. frame 1 -> 40 with an action assigned) crashed Blender 5.2 with a
   15 GB "collision array" malloc. Sequential stepping works. Cache was re-baked after
   verification; treat the timeline as read-only or disable hair dynamics before scrubbing.
3. LOD1/LOD2 are not rigged (static merged meshes) — only LOD0 is animated.
4. Not exported to the game yet: no glTF/FBX exporter in build/, `src/` does not reference
   Character/, and `out/vampire_noble_apose.obj` (12:05) predates the final eye/lid rebuild (22:41).
5. Older renders are stale relative to the final build: `renders/actions/*` (12:02),
   turnaround (12:08), face/angles (13:56-17:18), hair (16:22). Up-to-date: the 6 acceptance PNGs
   (hairless) and hair/face verification numbers in HANDOFF_hair_eyes.md.
