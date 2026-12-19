import bpy, sys, os
from mathutils import Vector
import numpy as np

BUNDLE = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'assets',
                      'human-base-meshes-bundle-v1.4.1', 'human_base_meshes_bundle.blend')
names = ['GEO-head_sculpting_realistic', 'GEO-head_sculpting_realistic.iris.L', 'GEO-head_sculpting_realistic.iris.R',
         'GEO-head_sculpting_realistic.sclera.L', 'GEO-head_sculpting_realistic.sclera.R',
         'GEO-head_animation_realistic', 'GEO-head_animation_realistic.iris.L', 'GEO-head_animation_realistic.iris.R',
         'GEO-head_animation_realistic.sclera.L', 'GEO-head_animation_realistic.sclera.R',
         'GEO-body_male_realistic', 'GEO-body_male_realistic.eye.L', 'GEO-body_male_realistic.eye.R']
with bpy.data.libraries.load(BUNDLE, link=False) as (df, dt):
    print('HAVE', [n for n in names if n in df.objects])
    print('HEADLIKE', [n for n in df.objects if 'male_realistic' in n or 'head_sculpt' in n or 'head_anim' in n])
    dt.objects = [n for n in names if n in df.objects]

for o in dt.objects:
    if o is None:
        continue
    me = o.data
    P = np.empty((len(me.vertices), 3))
    me.vertices.foreach_get('co', P.reshape(-1))
    M = np.array(o.matrix_world)
    Pw = P @ M[:3, :3].T + M[:3, 3]
    print('OBJ %-42s v %5d  x[%.4f,%.4f] y[%.4f,%.4f] z[%.4f,%.4f] mods %s sk %s vg %d' % (
        o.name, len(Pw), Pw[:, 0].min(), Pw[:, 0].max(), Pw[:, 1].min(), Pw[:, 1].max(), Pw[:, 2].min(), Pw[:, 2].max(),
        [m.type for m in o.modifiers], bool(me.shape_keys), len(o.vertex_groups)))

# detailed landmark probe on the sculpting head
for hn in ('GEO-head_sculpting_realistic', 'GEO-head_animation_realistic'):
    o = bpy.data.objects.get(hn)
    if o is None:
        continue
    me = o.data
    P = np.empty((len(me.vertices), 3)); me.vertices.foreach_get('co', P.reshape(-1))
    M = np.array(o.matrix_world); Pw = P @ M[:3, :3].T + M[:3, 3]
    cx = (Pw[:, 0].min() + Pw[:, 0].max()) / 2
    Pw[:, 0] -= cx
    print('HEAD', hn, 'center_x', round(cx, 4))
    # front profile at |x|<4mm
    sel = np.abs(Pw[:, 0]) < 0.004
    zz = Pw[sel, 2]; yy = Pw[sel, 1]
    zmin, zmax = zz.min(), zz.max()
    prof = []
    for z in np.arange(zmin, zmax, 0.004):
        m = (zz >= z) & (zz < z + 0.004)
        if m.any():
            prof.append((z, yy[m].min()))
    # find nose tip = minimal y in the mid-face zone
    mid = [(z, y) for z, y in prof if 0.55 <= z <= 0.80]
    nose = min(mid, key=lambda t: t[1]) if mid else None
    print('  forehead/top z', round(zmax, 4), 'bottom z', round(zmin, 4))
    print('  nose tip', None if nose is None else (round(nose[0], 4), round(nose[1], 4)))
    for z, y in prof:
        if abs((z % 0.02)) < 0.0045:
            print('   prof z=%.3f frontY=%.4f' % (z, y))
    # ears: x extent around eye z
    for zn in (0.74, 0.76, 0.78):
        m = np.abs(Pw[:, 2] - zn) < 0.02
        if m.any():
            print('  width at z=%.2f: x[%.4f,%.4f]' % (zn, Pw[m, 0].min(), Pw[m, 0].max()))
    # eye objects
    for nm in (hn + '.iris.L', hn + '.iris.R', hn + '.sclera.L', hn + '.sclera.R'):
        e = bpy.data.objects.get(nm)
        if e:
            E = np.empty((len(e.data.vertices), 3)); e.data.vertices.foreach_get('co', E.reshape(-1))
            EM = np.array(e.matrix_world); Ew = E @ EM[:3, :3].T + EM[:3, 3]
            Ew[:, 0] -= cx
            print('  EYE %-44s c=(%.4f,%.4f,%.4f) size=(%.4f,%.4f,%.4f)' % (
                nm.split('.', 1)[1], Ew[:, 0].mean(), Ew[:, 1].mean(), Ew[:, 2].mean(),
                Ew[:, 0].max() - Ew[:, 0].min(), Ew[:, 1].max() - Ew[:, 1].min(), Ew[:, 2].max() - Ew[:, 2].min()))
