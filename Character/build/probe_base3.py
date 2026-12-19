import bpy, os
import numpy as np
BUNDLE = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'assets',
                      'human-base-meshes-bundle-v1.4.1', 'human_base_meshes_bundle.blend')
names = ['GEO-head_sculpting_realistic', 'GEO-head_sculpting_realistic.iris.L', 'GEO-head_sculpting_realistic.iris.R',
         'GEO-head_sculpting_realistic.sclera.L', 'GEO-head_sculpting_realistic.sclera.R',
         'GEO-body_male_realistic', 'GEO-body_male_realistic.eye.L', 'GEO-body_male_realistic.eye.R']
with bpy.data.libraries.load(BUNDLE, link=False) as (df, dt):
    dt.objects = [n for n in names if n in df.objects]
bpy.context.view_layer.update()
dg = bpy.context.evaluated_depsgraph_get()
def wverts(name):
    o = bpy.data.objects[name]
    ev = o.evaluated_get(dg); me = ev.to_mesh()
    P = np.empty((len(me.vertices), 3)); me.vertices.foreach_get('co', P.reshape(-1))
    M = np.array(ev.matrix_world); Pw = P @ M[:3, :3].T + M[:3, 3]
    ev.to_mesh_clear()
    return Pw
for nm in names:
    o = bpy.data.objects.get(nm)
    if not o: continue
    print('X %-40s mw_loc=(%.4f,%.4f,%.4f) ptype=%s pbone=%s pinv=%s' % (nm, *o.matrix_world.translation, o.parent_type, o.parent_bone, 'set' if o.matrix_parent_inverse != o.matrix_parent_inverse.__class__.Identity(4) else 'I'))
    Pw = wverts(nm)
    print('   W x[%.4f,%.4f] y[%.4f,%.4f] z[%.4f,%.4f] n=%d' % (Pw[:,0].min(),Pw[:,0].max(),Pw[:,1].min(),Pw[:,1].max(),Pw[:,2].min(),Pw[:,2].max(), len(Pw)))
