"""Stage 5: studio, compositor bloom, cloth preset, collections, docs -> final .blend."""
import bpy, sys, os, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import studio
from charlib import ensure_collection, join

t0 = time.time()
scene = bpy.context.scene
rig = bpy.data.objects['RIG_VampireNoble']
coat = bpy.data.objects['Coat']

# ---- collections -----------------------------------------------------------
for name in ('CHARACTER', 'HAIR', 'CLOTH', 'RIG', 'ACTIONS', 'SCENE'):
    ensure_collection(name)
c_scene = bpy.data.collections['SCENE']
c_act = bpy.data.collections['ACTIONS']

# ---- studio ----------------------------------------------------------------
# remove old studio objects (re-build with tuned / cooler lights)
for ob in list(c_scene.objects):
    bpy.data.objects.remove(ob, do_unlink=True)
studio.setup_studio(c_scene)
cam = studio.make_camera(c_scene, 'Camera')
scene.camera = cam
studio.aim_camera(cam, 0, dist=5.4, height=1.0, target=(0, 0, 0.93), lens=85)
# key light: neutral-cool so the lavender skin stays cool
bpy.data.lights['KeyLight'].color = (0.95, 0.97, 1.0)
bpy.data.lights['KeyLight'].energy = 120          # dim + soft so the crimson irises stay readable
bpy.data.lights['KeyLight'].size = 2.6            # (hot key light washed the -X iris to pink)
bpy.data.lights['FillLight'].energy = 85
bpy.data.lights['RimLight'].energy = 420
bpy.data.lights['RimLight2'].energy = 190
bpy.data.lights['RimLight2'].color = (0.85, 0.42, 0.55)

# ---- render + colour management -------------------------------------------
scene.render.fps = 24
studio.set_engine('EEVEE', 32, (800, 1200))
scene.view_settings.exposure = -0.55

# ---- compositor: subtle bloom on the emissive eyes -------------------------
scene.use_nodes = True
ng = bpy.data.node_groups.get('Comp_VampireNoble') or bpy.data.node_groups.new('Comp_VampireNoble', 'CompositorNodeTree')
for n in list(ng.nodes):
    ng.nodes.remove(n)
try:
    if not any(sock.name == 'Image' and sock.in_out == 'OUTPUT' for sock in ng.interface.items_tree):
        ng.interface.new_socket('Image', in_out='OUTPUT', socket_type='NodeSocketColor')
except Exception:
    pass
rl = ng.nodes.new('CompositorNodeRLayers'); rl.location = (-400, 0)
gl = ng.nodes.new('CompositorNodeGlare'); gl.location = (-100, 0)
try:
    gl.inputs['Type'].default_value = 'Bloom'
except Exception:
    try:
        gl.inputs['Type'].default_value = 'Fog Glow'
    except Exception:
        pass
for k, v in (('Threshold', 0.55), ('Strength', 0.26), ('Size', 0.45), ('Saturation', 1.0), ('Smoothness', 0.25)):
    if k in gl.inputs:
        try:
            gl.inputs[k].default_value = v
        except Exception:
            pass
try:
    gl.inputs['Quality'].default_value = 'High'
except Exception:
    pass
gout = ng.nodes.new('NodeGroupOutput'); gout.location = (220, 0)
ng.links.new(rl.outputs['Image'], gl.inputs['Image'])
ng.links.new(gl.outputs['Image'], gout.inputs[0])
try:
    scene.compositing_node_group = ng
except Exception as e:
    print('compositor assign err', e)

# ---- cloth preset on the coat (configured, disabled in the shipped bake) ----
if coat.vertex_groups.get('PIN_coat') is None:
    vg = coat.vertex_groups.new(name='PIN_coat')
    for v in coat.data.vertices:
        z = v.co.z
        w = 1.0 if z > 1.20 else max(0.0, (z - 1.10) / 0.10)
        if w > 0:
            vg.add([v.index], w, 'REPLACE')
cm = coat.modifiers.get('Cloth_Leather') or coat.modifiers.new('Cloth_Leather', 'CLOTH')
s = cm.settings
s.quality = 5
s.mass = 0.85
s.air_damping = 1.2
s.tension_stiffness = 300.0
s.compression_stiffness = 220.0
s.shear_stiffness = 160.0
s.bending_stiffness = 2.5
s.tension_damping = 12.0
s.compression_damping = 12.0
s.shear_damping = 10.0
s.bending_damping = 3.0
s.vertex_group_mass = 'PIN_coat'
s.pin_stiffness = 1.0
cs = cm.collision_settings
cs.use_collision = True
cs.distance_min = 0.008
cs.use_self_collision = True
cs.self_distance_min = 0.006
cm.point_cache.frame_start = 1
cm.point_cache.frame_end = 96
cm.show_viewport = False
cm.show_render = False
for nm in ('Torso', 'Trousers', 'Boots', 'Waistcoat', 'LegsSkin'):
    ob = bpy.data.objects.get(nm)
    if ob and not any(m.type == 'COLLISION' for m in ob.modifiers):
        col = ob.modifiers.new('Collision', 'COLLISION')
        cs2 = col.settings
        cs2.thickness_outer = 0.012
        cs2.thickness_inner = 0.02
        cs2.cloth_friction = 5.0

# ---- UV: iris keeps its planar UVs; every other mesh gets an efficient smart unwrap ----
t_uv = time.time()
bpy.ops.object.select_all(action='DESELECT')
n_uv = 0
for cname in ('CHARACTER', 'HAIR', 'CLOTH'):
    col = bpy.data.collections.get(cname)
    if col is None:
        continue
    for ob in col.objects:
        if ob.type != 'MESH':
            continue
        if len(ob.data.uv_layers) > 0:
            continue
        bpy.context.view_layer.objects.active = ob
        ob.select_set(True)
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.mesh.select_all(action='SELECT')
        try:
            bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=0.002)
            n_uv += 1
        except Exception as e:
            print('uv fail', ob.name, e)
        bpy.ops.object.mode_set(mode='OBJECT')
        ob.select_set(False)
for ob in bpy.data.objects:
    if ob.type == 'MESH' and len(ob.data.uv_layers) > 0:
        ob.data.uv_layers.active = ob.data.uv_layers[0]
        try:
            ob.data.uv_layers[0].active_render = True
        except Exception:
            pass
print('UV unwrapped', n_uv, 'objects in %.1fs' % (time.time() - t_uv))

# ---- LODs (merged, decimated best-pose proxies) ------------------------------
import bmesh
c_lod = ensure_collection('LODS')
for ob in list(c_lod.objects):
    bpy.data.objects.remove(ob, do_unlink=True)
tri_hero = 0
for cname in ('CHARACTER', 'HAIR', 'CLOTH'):
    col = bpy.data.collections.get(cname)
    if col:
        for ob in col.objects:
            if ob.type == 'MESH':
                tri_hero += sum(len(p.vertices) - 2 for p in ob.data.polygons)
print('HERO_TRIS', tri_hero)
for lodname, ratio in (('LOD1', 0.45), ('LOD2', 0.18)):
    dups = []
    bpy.ops.object.select_all(action='DESELECT')
    for cname in ('CHARACTER', 'HAIR', 'CLOTH'):
        col = bpy.data.collections.get(cname)
        if col is None:
            continue
        for ob in list(col.objects):
            if ob.type != 'MESH':
                continue
            d = ob.copy()
            d.data = ob.data.copy()
            c_lod.objects.link(d)
            d.name = 'tmp_' + ob.name
            d.parent = None
            for m in list(d.modifiers):
                d.modifiers.remove(m)
            if d.data.shape_keys:
                d.shape_key_clear()
            dec = d.modifiers.new('Decimate', 'DECIMATE')
            dec.ratio = ratio
            bpy.context.view_layer.objects.active = d
            d.select_set(True)
            bpy.ops.object.modifier_apply(modifier='Decimate')
            d.select_set(False)
            dups.append(d)
    lod = join(dups, lodname, c_lod)
    tris = sum(len(p.vertices) - 2 for p in lod.data.polygons)
    print('LOD', lodname, 'tris', tris)
c_lod.hide_render = True
try:
    c_lod.hide_viewport = True
    for lc in bpy.context.view_layer.layer_collection.children:
        if lc.collection.name == 'LODS':
            lc.exclude = True
except Exception as e:
    print('lod exclude note', e)

# ---- documentation text blocks ---------------------------------------------
doc = bpy.data.texts.get('README_AstraYug_VampireNoble') or bpy.data.texts.new('README_AstraYug_VampireNoble')
doc.clear()
doc.write('''ASTRA YUG - Gothic Vampire Noble (Blender 5.2)

Collections
  CHARACTER  body + head/face + shirt + waistcoat + trousers + boots + gloves + necklace
  HAIR       particle hair: 'Hair' is a shrink-wrapped scalp copy (emitter, hidden inside the head)
             with 4 Blender hair particle systems: Hair_Main (crown/temples/back, 7000 parents x12
             interpolated children, clump 0.4, dynamics) Hair_Fringe (bangs, 1600 x14, dynamics)
             Hair_Center (a few strands between the eyes, 240 x10, dynamics) Hair_Nape (static
             spiky flick, 420 x8, kink). Dynamics are baked to the disk cache for frames 1..44 and
             the hair is solved at frame 44 (scene frame_end = 44). Rendered with CYCLES (EEVEE does
             not render particle hair). Material MAT_HairParticle: matte black, blue-purple specular tint.
  CLOTH      hero leather coat: shell (solidified, crimson->purple lining), collar (2 layers),
             notched lapels, 52 silver studs, rose brooch, 54 hem shreds + 12 shoulder shreds,
             sleeves + turned-back cuffs with straps/buckles/studs, back yoke + filigree + cross emblem
             + seams + half-belt with 2 buttons + vent panel
  RIG        RIG_VampireNoble (Rigify human). IK/FK: legs IK (IK_FK=0), arms FK (IK_FK=1).
             Extra deform chains: 14 hair chains (HR_*) + 9 coat-skirt chains (CT_*).
  ACTIONS    marker collection for the action set (actions live in bpy.data.actions):
             IDLE(96f) WALK(28f) RUN(18f) CROUCH(64f) JUMP(44f) FLY(48f), each also on an NLA
             track of the same name, in-place (root stays at origin), loops close on themselves.
  SCENE      3-point studio lights, world gradient, floor, camera, compositor bloom.

Secondary motion
  Hair + coat-skirt chains are simulated per action (verlet + stiffness + damping + gravity +
  drag + wind + sphere/capsule collision) and baked into each action's fcurves.
  The Coat also carries a preconfigured (disabled) Blender Cloth modifier 'Cloth_Leather'
  (pin group PIN_coat, leather stiffness, self-collision, collisions with Torso/Trousers/Boots)
  for artists who want to re-simulate and bake cloth caches.
''')
for tr in rig.animation_data.nla_tracks:
    tr.mute = True
# LODs are built from the clean A-pose geometry (before any pose is applied)
rig.animation_data.action = None
# hard reset of the pose so the saved file opens in a clean A-pose
from animlib import reset_pose, set_ik_fk
reset_pose(rig)
set_ik_fk(rig, legs_ik=True, arms_ik=False)
bpy.context.view_layer.update()
scene.frame_set(1)
scene.frame_start = 1
scene.frame_end = 96

# ---- particle hair: systems after the Armature modifier, then simulate + bake to disk cache ----
import geo_hair2 as GH2
hair_emit = bpy.data.objects.get('Hair')
if hair_emit is not None and hair_emit.get('is_particle_hair'):
    GH2.setup_particles(hair_emit)
    scene.frame_start = 1
    scene.frame_end = GH2.NF
    scene.frame_set(GH2.NF)

out = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'out', 'vampire_noble_FINAL.blend')
bpy.ops.wm.save_as_mainfile(filepath=out)
print('SAVED', out, '%.1fs' % (time.time() - t0))

if hair_emit is not None and hair_emit.get('is_particle_hair'):
    t_h = time.time()
    GH2.simulate_and_bake(hair_emit, scene)
    scene.frame_set(GH2.NF)
    bpy.context.view_layer.update()
    try:
        bpy.ops.wm.save_mainfile()
        print('HAIR baked + saved %.1fs' % (time.time() - t_h))
    except Exception as e:
        print('HAIR re-save failed', e)
