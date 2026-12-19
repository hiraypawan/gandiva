import bpy, os
import numpy as np
BUNDLE = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'assets',
                      'human-base-meshes-bundle-v1.4.1', 'human_base_meshes_bundle.blend')
names = ['GEO-head_sculpting_realistic', 'GEO-head_sculpting_realistic.iris.L', 'GEO-head_sculpting_realistic.iris.R',
         'GEO-head_sculpting_realistic.sclera.L', 'GEO-head_sculpting_realistic.sclera.R',
         'GEO-body_male_realistic', 'GEO-body_male_realistic.eye.L', 'GEO-body_male_realistic.eye.R']
with bpy.data.libraries.load(BUNDLE, link=False) as (df, dt):
    dt.objects = [n for n in names if n in df.objects]
for o in dt.objects:
    if o is None: continue
    print('T %-40s parent=%-30s loc=(%.4f,%.4f,%.4f) scale=(%.3f,%.3f,%.3f) mods=%s' % (
        o.name, o.parent.name if o.parent else '-', *o.matrix_world.translation, *o.matrix_world.to_scale(),
        [(m.type, getattr(m, 'levels', None), getattr(m, 'total_levels', None)) for m in o.modifiers]))
dg = bpy.context.evaluated_depsgraph_get()
h = bpy.data.objects['GEO-head_sculpting_realistic']
ev = h.evaluated_get(dg); me = ev.to_mesh()
P = np.empty((len(me.vertices), 3)); me.vertices.foreach_get('co', P.reshape(-1))
M = np.array(ev.matrix_world); Pw = P @ M[:3, :3].T + M[:3, 3]
print('EVAL head verts', len(Pw), 'x[%.4f,%.4f] y[%.4f,%.4f] z[%.4f,%.4f]' % (Pw[:,0].min(),Pw[:,0].max(),Pw[:,1].min(),Pw[:,1].max(),Pw[:,2].min(),Pw[:,2].max()))
cx = (Pw[:,0].min()+Pw[:,0].max())/2; Pw[:,0] -= cx
for zn in np.arange(0.10, 0.42, 0.02):
    m = np.abs(Pw[:,0]) < 0.005
    m &= (Pw[:,2] >= zn) & (Pw[:,2] < zn+0.02)
    if m.any():
        ma = (Pw[:,2] >= zn) & (Pw[:,2] < zn+0.02)
        print('  prof z=%.2f  frontY=%+.4f  halfwidth=%.4f  backY=%+.4f' % (zn+0.01, Pw[m,1].min(), np.abs(Pw[ma,0]).max(), Pw[ma,1].max()))
ev.to_mesh_clear()
