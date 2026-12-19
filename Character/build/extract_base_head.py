"""Extract the CC0 realistic male head from the Blender 'Human Base Meshes' bundle (v1.4.1, CC0)
and re-place it into the character's coordinate system -> assets/base_head.blend

Run:  blender --background <bundle>.blend --python build/extract_base_head.py
"""
import bpy, os
from mathutils import Vector

S = 1.05
CX_B, EY_B, EZ_B = 1.7859, -0.1251, 0.7659     # bundle head centre & eye centre
TY, TZ = -0.0692, 1.6755                        # target eye centre in character space

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(HERE, 'assets', 'base_head.blend')


def xf(p):
    return Vector(((p[0] - CX_B) * S, (p[1] - EY_B) * S + TY, (p[2] - EZ_B) * S + TZ))


dg = bpy.context.evaluated_depsgraph_get()
src = [('GEO-head_sculpting_realistic', 'BaseHead'),
       ('GEO-head_sculpting_realistic.sclera.L', 'BaseScleraL'),
       ('GEO-head_sculpting_realistic.sclera.R', 'BaseScleraR'),
       ('GEO-head_sculpting_realistic.iris.L', 'BaseIrisL'),
       ('GEO-head_sculpting_realistic.iris.R', 'BaseIrisR')]
data = []
for s, d in src:
    o = bpy.data.objects[s]
    ev = o.evaluated_get(dg)
    me = ev.to_mesh()
    M = ev.matrix_world
    verts = [tuple(xf(M @ v.co)) for v in me.vertices]
    faces = [tuple(p.vertices) for p in me.polygons]
    uvs = None
    if me.uv_layers:
        uvs = [tuple(d.uv) for d in me.uv_layers[0].data]
    data.append((d, verts, faces, uvs))
    print('EXTRACT %-14s verts %6d faces %6d uvs %s' % (d, len(verts), len(faces), len(uvs) if uvs else 0))
    ev.to_mesh_clear()

bpy.ops.wm.read_factory_settings(use_empty=True)
for d, verts, faces, uvs in data:
    me = bpy.data.meshes.new(d)
    me.from_pydata(verts, [], faces)
    me.update()
    if uvs:
        ul = me.uv_layers.new(name='UVMap')
        ul.data.foreach_set('uv', [c for uv in uvs for c in uv])
    me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    ob = bpy.data.objects.new(d, me)
    bpy.context.scene.collection.objects.link(ob)

bpy.ops.wm.save_as_mainfile(filepath=OUT)
print('SAVED', OUT)
h = bpy.data.objects['BaseHead']
import numpy as np
P = np.array([list(v.co) for v in h.data.vertices])
print('HEAD bbox x[%.4f,%.4f] y[%.4f,%.4f] z[%.4f,%.4f]' % (P[:, 0].min(), P[:, 0].max(), P[:, 1].min(), P[:, 1].max(), P[:, 2].min(), P[:, 2].max()))
