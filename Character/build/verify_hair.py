"""Numeric verification of the particle-hair rebuild on out/vampire_noble_FINAL.blend."""
import bpy, os, sys, math
import numpy as np
from mathutils import Vector

scene = bpy.context.scene
rig = bpy.data.objects['RIG_VampireNoble']
rig.animation_data.action = None
scene.frame_set(44)
bpy.context.view_layer.update()

emit = bpy.data.objects['Hair']
print('VH emitter vgroups', [g.name for g in emit.vertex_groups])
print('VH cache', [(p.name, p.point_cache.info.strip()) for p in emit.particle_systems])

# ---- hair strand stats from the evaluated systems --------------------------------
dg = bpy.context.evaluated_depsgraph_get()
ev = emit.evaluated_get(dg)
EX, EY, EZ = 0.0337, -0.0692, 1.6755
eye = 0
for pss in ev.particle_systems:
    col = pss.particles
    tz = []; ty = []; tx = []; roots_back = 0; n = 0
    for i in range(0, len(col), 5):
        ks = col[i].hair_keys
        if len(ks) < 2: continue
        r0 = ks[0].co; c = ks[-1].co
        tz.append(c.z); ty.append(c.y); tx.append(c.x); n += 1
        if pss.name == 'Hair_Nape' and r0.y > 0.03 and r0.z < 1.65: roots_back += 1
    if n:
        print('VH %-12s n=%d tips z %.3f..%.3f y %.3f..%.3f  |x|max %.3f  napeRootsBack %d' % (
            pss.name, n, min(tz), max(tz), min(ty), max(ty), max(abs(np.array(tx))), roots_back))
    # strands entering the eye boxes
    for i in range(0, len(col), 2):
        ks = col[i].hair_keys
        for k in ks:
            c = k.co
            if 0.017 < abs(c.x) < 0.050 and 1.658 < c.z < 1.694 and c.y < -0.088:
                eye += 1; break
print('VH EYEGUARD parent strands entering eye boxes:', eye)

# ---- mesh occlusion: cast rays from in front toward each eye, list first hit ------
def bvh(ob):
    import bmesh
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    mw = ob.matrix_world
    bm = bmesh.new(); bm.from_mesh(me)
    bm.transform(mw); bm.free()
    from mathutils.bvhtree import BVHTree
    return BVHTree.FromPolygons([v for f in me.polygons for v in f.vertices], [tuple(f.vertices) for f in me.polygons])
# use scene ray_cast on evaluated depsgraph instead (includes all mesh objects)
def cast(origin, direction, maxd=0.30):
    hit, loc, nrm, idx, ob, mw = scene.ray_cast(dg, origin, direction, distance=maxd)
    return (ob.name if hit else None), (round((loc - origin).length, 4) if hit else None)

targets = []
for sx in (1, -1):
    for dx in (-0.006, 0.0, 0.006):
        for dz in (-0.006, 0.0, 0.006):
            targets.append(Vector((sx * (EX + dx), EY, EZ + dz)))
counts = {}
for t in targets:
    for oy in (-0.26, -0.20, -0.14):
        o = Vector((t.x, t.y + oy, t.z))
        name, d = cast(o, Vector((0, 1, 0)))
        if name:
            counts[name] = counts.get(name, 0) + 1
print('VH RAYCAST front->eye first-hit objects:', counts)
# oblique rays (30 deg from each side, from above) toward eye centres
for sx in (1, -1):
    t = Vector((sx * EX, EY, EZ))
    for ang, ox, oz in ((30, -0.10, 0.06), (-30, 0.10, 0.06), (60, -0.18, 0.10)):
        a = math.radians(ang)
        o = t + Vector((ox * math.copysign(1, -sx) if False else ox, -0.16, oz))
        name, d = cast(o, (t - o).normalized())
        print('VH RAYCAST oblique %+d eye from(%+.2f,%+.2f,%+.2f) -> %s @%s' % (ang, o.x, o.y, o.z, name, d))
# emitter must be strictly inside the head: probe emitter verts vs head surface
h = bpy.data.objects['Head']
hb = bvh(h)
inside = 0; out = 0
for i in range(0, len(emit.data.vertices), 30):
    v = emit.matrix_world @ emit.data.vertices[i].co
    loc, nrm, idx = hb.find_nearest(v)
    d = (v - loc).length
    side = (v - loc).dot(nrm)
    if side < 0: inside += 1
    else: out += 1
print('VH emitter verts inside head %d / outside %d' % (inside, out))
