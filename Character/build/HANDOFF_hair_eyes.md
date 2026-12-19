Astra Yug vampire noble - hair rebuild + eye aperture fix (session handoff)

HAIR (particle system, replaced all card hair):
- 'Hair' object in HAIR collection = shrink-wrapped copy of the scalp (1430 faces, 1.2 mm
  inside the skull) used as the particle emitter; rigid-bound to DEF-spine.006.
- 4 Blender hair particle systems (build/geo_hair2.py SYSTEMS): Hair_Main 7000x12 children,
  Hair_Fringe 1600x14 (bangs above the eyes), Hair_Center 240x10 (between the eyes),
  Hair_Nape 420x8 static spiky flick. Interpolated children, clump 0.4, roughness variation,
  child-length variation, dynamics simulated 44 frames, disk cache in out/blendcache_vampire_noble_FINAL.
- MAT_HairParticle: near-black base, roughness 0.55, anisotropic 0.45, blue-purple Specular Tint,
  no sheen/coat. Renders with hair REQUIRE CYCLES (EEVEE renders particle hair black; studio.set_engine
  now auto-hides the hair emitter for EEVEE).
- Do NOT change particle dynamics mass/damping/timestep from defaults - any change explodes the sim.

EYES (user: "the red eyes should be there"):
- The CC0 base head ships with shut lids: eyeballs were fully entombed (zero sight lines, skin
  5-8 mm in front of the cornea). Fixed by (1) carve_eye_apertures() in geo_head.py (palpebral
  aperture ellipsoid 32x20 mm + sight-corridor clearing pass) and (2) EYE_FWD=0.0055 in
  geo_head.build_eyes (eyeballs brought forward so the iris sits flush with the lid rim).
- Eye geometry shape and ALL eye materials untouched; lashes/brows untouched.
- Verified: front/3-4/side red glow kept 101%/100%/95% vs hair-hidden, 0% hair over eyes,
  EYEGUARD 0 strands in eye boxes, outside rays now hit EyeBalls directly.

Verification renders: Character/renders/hair/hair_{front,34,side,back}.png + _nohair.png (Cycles 900x1000).
Pipeline order unchanged: build_geo -> build_rig -> build_anim -> build_secondary -> build_face_rig -> finalize.

================================================================================
EYE REGION REBUILD (replaces the old carve + wrap + hole-walk lid bands)
================================================================================
Geometry (build/geo_head.py :: build_eye_lids):
- Aperture: almond A_W=0.0138, A_H=0.0062 (28.4 x 12.4 mm, ~2.3:1), A_CZ=-0.0005,
  TILT=0.0019 (outer canthus ~6.5 deg higher), SHARP=1.05, iris 12 mm = 42% of width.
  Carved at STEP 2, orbital skin wrapped onto SHELL=R_EYE+1.8 mm (STEP 3), socket bowl
  (STEP 4), orbital skin relaxed with 3x smooth_vert over the 1.02..2.05x outline ring
  (STEP 4b).
- Eyelid rim / lashline (STEP 5): fully analytic. Eight closed rings per eye built from
  the almond outline offset along the OUTWARD outline normal:
    dark MAT_LashLine band  -0.34 / -0.05 / +0.30 (crest, 0.36 mm proud) / +0.65 / +1.00 mm
    skin MAT_Skin ramp      +1.10..+anchor, last ring sunk 0.40 mm INTO the skin
  Each ring is ray-cast onto the front-most visible surface (wrapped skin or the R+0.9 mm
  eyeball shell), misses beyond the ball silhouette are interpolated along the ring, and
  the depth field is median-3 + [1,2,1] smoothed along and across rings. The anchor ring
  marches outward to find the ragged carved-hole edge + 0.7 mm, so there is never a gap.
  Near the canthi the inner rings tuck inward (-1.3 mm) to overlap the ball silhouette.
  A recessed skin fan (centre at cy+6 mm) closes the canthus pockets behind the ball:
  rays through the opening tips hit dark socket skin instead of the head interior.
- Material slot 1 (MAT_LashLine) is assigned per polygon inside build_eye_lids BEFORE
  repair_head_mesh (repair preserves material_index); the old connected-component
  heuristic is gone.
- The old boundary-walk lid bands (ring_at/strip, STEP 6 membrane cleanup) are removed.

Rig fixes (build/face_rig.py):
- FAC_LidFollow COPY_ROTATION constraints: target_space/owner_space switched WORLD -> LOCAL
  (WORLD + ADD doubled the bones' rest orientation and shut the lids even at rest pose:
  28.8 mm rest deformation).
- LID_FOLLOW_* driver variable transform_space switched TRANSFORM_SPACE -> WORLD_SPACE
  (TRANSFORM_SPACE returned the bone-local offset, a constant ~30 deg lid rotation).
- Verified: rest pose deform = 0.00000 m; gaze-follow now +-10 deg across actions.

Materials (build/matlib.py):
- MAT_EyeSclera roughness 0.06 -> 0.16, coat 0.6 -> 0.22 (no rectangular softbox
  reflections across the sclera); edge-shadow ramp unchanged.
- MAT_EyeIris emission 1.35 -> 0.80 (orange bounce bleeding onto sclera/lids).

Lashes: lower lashes removed; upper cut to 7/eye, 1.8-2.6 mm, central local x -4.0..+3.0 mm
so nothing scribbles over the lower band, sclera or canthi (the dark rim IS the lashline).

Rendering: build/render_acceptance.py now resets pose bones to rest after clearing the
action (clearing the action alone left stale expression/lid pose bones in the render).

Verification (all run on the final build):
- out/geo_only.blend: gapchk (/tmp/gapchk.py) = 0 see-through rays per eye over
  44 x 28 mm; frontmap2 shows dark rim continuous, sclera both sides, iris/pupil clear.
- out/vampire_noble_FINAL.blend: 0 orange (see-through) pixels in all 6 acceptance PNGs;
  macro L/R show pointed dark-rimmed almond, sclera L+R, pupil 100% visible, lid over top
  ~10-15% of iris. Facial rig shape keys (Cor_Blink etc.) still driven and verified.
- Pipeline unchanged: build_geo -> build_rig -> build_anim -> build_secondary ->
  build_face_rig -> finalize -> render_acceptance (each stage: blender --background
  out/<prev>.blend --python build/<stage>.py).

================================================================================
SESSION RESUME (19 Dec): acceptance pass re-run + final verification
================================================================================
The last session was cut off mid render_acceptance.py (only accept_front.png was
written at 22:42; the other 5 renders predated the 22:39 rim rewrite in geo_head.py).
Re-ran `blender --background out/vampire_noble_FINAL.blend --python build/render_acceptance.py`
-> all 6 PNGs regenerated (accept_{front,34,side,eyes_macro,eye_macro_L,eye_macro_R}.png, 900x1000 Cycles).

Verified on out/geo_only.blend + out/vampire_noble_FINAL.blend:
- gapchk (/tmp/gapchk.py): sx+1 and sx-1 = 0 deep hits, 0 empty over 44 x 28 mm.
- Orange/see-through pixel scan on all 6 acceptance PNGs: 0 px each.
- REST pose deform max = 0.00000 m (verts > 1 mm = 0).
- LID_UP/LID_LOW follow active in every baked action (e.g. IDLE LID_UP 0.5..23.5 deg,
  HURT 0..68.7 deg, DEATH 0..66.7 deg; L/R identical).
- Cor_* correctives driven during actions (DEATH Cor_Blink 1.0, FLY Cor_Squint 0.70, etc.).
- frontmap2: dark rim continuous around both almonds, sclera both sides, iris/pupil in
  the cornea-covered centre, no eyeball-skin hole.

KNOWN COSMETIC ITEM (not a see-through gap, macro only):
- At the outer canthus the sclera silhouette (R_EYE = 12.6 mm) stops ~0.75-1.0 mm short
  of the dark rim inner edge on the tip line (tipscan: Sclera -> 0.75 mm skin -> 2.5 mm
  LashLine). That visible strip is the recessed socket fan (MAT_Skin, lit pale), so at 4x
  macro zoom the corner reads as a pale wedge between two converging dark tails.
  If sealing is wanted: extend the canthus inner-ring tuck (-1.3 mm today) or darken the
  socket fan; requires geo rebuild + full pipeline.

Final corner / seam polish (after review of 3x zoom crops):
- The ribbon outline is computed from almond2d but its tips are clamped radially to
  R_COLL-0.25 mm (13.25 mm) so the inner lip, crest and outer edge all close on the ball
  silhouette: both canthi now taper to a pointed corner (no bulbous knot, no deep V).
- A small inner tuck (-0.8/-0.6/-0.2 mm on rings 0..2 for |cos u| > 0.90) overlaps the ball
  silhouette at the tips so the canthus pocket cannot show bare skin between sclera and
  lashline; the recessed canthus fan still backs anything that remains.
- Skin ramp rings now dive under the skin from the second ring on (+0.06, -0.10, -0.45 mm)
  so their outer edge can never read as a raised pale flap / stepped seam.
- Verified: gapchk = 0 see-through rays/eye; 0 orange px in all 6 acceptance PNGs;
  VIS iris 97% / pupil 100% / sclera 79-89% both corners; rest-pose deform 0.00000 m.
