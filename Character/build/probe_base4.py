import bpy, os
import numpy as np
BUNDLE = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'assets',
                      'human-base-meshes-bundle-v1.4.1', 'human_base_meshes_bundle.blend')
names = ['GEO-head_sculpting_realistic', 'GEO-head_sculpting_realistic.iris.L', 'GEO-head_sculpting_realistic.sclera.L',
         'GEO-head_sculpting_realistic.sclera.R', 'GEO-head_sculpting_realistic.iris.R']
with bpy.data.libraries.load(BUNDLE, link=False) as (df, dt):
    dt.objects = [n for n in names if n in df.objects]
for o in dt.objects:
    if o is None or 'sclera.L' in o.name or 'iris.L' in o.name:
        print('LOC', o.name, 'loc', tuple(round(v,4) for v in o.location), 'delta', tuple(round(v,4) for v in o.delta_location),
              'basis_t', tuple(round(v,4) for v in o.matrix_basis.translation),
              'pinv_t', tuple(round(v,4) for v in o.matrix_parent_inverse.translation),
              'constraints', [c.type for c in o.constraints])
h = bpy.data.objects['GEO-head_sculpting_realistic']
me = h.data
print('HEAD verts', len(me.vertices), 'polys', len(me.polygons))
# boundary edges
import collections
ec = collections.Counter()
for p in me.polygons:
    vs = list(p.vertices)
    for i in range(len(vs)):
        a, b = vs[i], vs[(i+1) % len(vs)]
        ec[(min(a,b), max(a,b))] += 1
bnd = [e for e, c in ec.items() if c == 1]
print('BOUNDARY edges', len(bnd))
# group loops
adj = collections.defaultdict(list)
for a, b in bnd:
    adj[a].append(b); adj[b].append(a)
seen = set(); loops = []
for v in adj:
    if v in seen: continue
    stack = [v]; comp = []
    while stack:
        x = stack.pop()
        if x in seen: continue
        seen.add(x); comp.append(x); stack.extend(adj[x])
    loops.append(comp)
P = np.array([list(v.co) for v in me.vertices])
for lp in loops:
    if len(lp) < 4: continue
    Q = P[lp]
    print('LOOP n=%3d  c=(%.4f,%.4f,%.4f)  x[%.4f,%.4f] y[%.4f,%.4f] z[%.4f,%.4f]' % (
        len(lp), Q[:,0].mean(), Q[:,1].mean(), Q[:,2].mean(), Q[:,0].min(), Q[:,0].max(), Q[:,1].min(), Q[:,1].max(), Q[:,2].min(), Q[:,2].max()))
