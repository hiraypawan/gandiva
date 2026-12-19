"""Real Blender Cloth simulation test on the coat (pinned shoulders/front line, leather settings)."""
import bpy, sys, os, time, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

t0 = time.time()
rig = bpy.data.objects['RIG_VampireNoble']
coat = bpy.data.objects['Coat']
scene = bpy.context.scene

# pin group: everything above the waist stays with the body (shoulders/collar/upper front line)
vg = coat.vertex_groups.new(name='PIN_coat')
n_pin = 0
for v in coat.data.vertices:
    z = v.co.z
    w = 0.0
    if z > 1.20:
        w = 1.0
    elif z > 1.10:
        w = (z - 1.10) / 0.10
    if w > 0:
        vg.add([v.index], w, 'REPLACE')
        n_pin += 1
print('pinned verts', n_pin, 'of', len(coat.data.vertices))

# collision objects
for nm in ('Torso', 'Trousers', 'Boots', 'Waistcoat', 'LegsSkin'):
    ob = bpy.data.objects.get(nm)
    if ob and not any(m.type == 'COLLISION' for m in ob.modifiers):
        ob.modifiers.new('Collision', 'COLLISION')
        ob.collision.thickness_outer = 0.012
        ob.collision.thickness_inner = 0.02
        ob.collision.cloth_friction = 5.0

cm = coat.modifiers.new('Cloth', 'CLOTH')
s = cm.settings
s.quality = 5
s.mass = 0.85
s.air_damping = 1.2
s.tension_stiffness = 300.0
s.compression_stiffness = 220.0
s.shear_stiffness = 160.0
s.bending_stiffness = 2.5        # leather: stiffer than cotton
s.tension_damping = 12.0
s.compression_damping = 12.0
s.shear_damping = 10.0
s.bending_damping = 3.0
s.use_pressure = False
cs = cm.collision_settings
cs.use_collision = True
cs.distance_min = 0.008
cs.use_self_collision = False
cs.self_distance_min = 0.006
cs.self_friction = 5.0
cm.point_cache.frame_start = 1
cm.point_cache.frame_end = 28
try:
    s.vertex_group_mass = 'PIN_coat'
    s.pin_stiffness = 1.0
except Exception as e:
    print('pin group assign err', e)

act = bpy.data.actions['WALK']
rig.animation_data.action = act
try:
    rig.animation_data.action_slot = act.slots[0]
except Exception:
    pass

scene.frame_start = 1
scene.frame_end = 28
scene.frame_set(1)
bpy.context.view_layer.update()
ts = time.time()
for f in range(1, 29):
    scene.frame_set(f)
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    ev = coat.evaluated_get(dg)
    me = ev.to_mesh()
    zs = [v.co.z for v in me.vertices]
    ys = [v.co.y for v in me.vertices]
    xs = [v.co.x for v in me.vertices]
    ev.to_mesh_clear()
    print('CLOTHWALK f%02d z[%.3f,%.3f] x[%.3f,%.3f] y[%.3f,%.3f] %.2fs' % (
        f, min(zs), max(zs), min(xs), max(xs), min(ys), max(ys), time.time() - ts))
