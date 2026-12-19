import bpy
from mathutils import Vector
scene = bpy.context.scene
scene.frame_set(1); bpy.context.view_layer.update()
dg = bpy.context.evaluated_depsgraph_get()
pts = [('eyeL', 0.0337, 1.6755), ('eyeR', -0.0337, 1.6755), ('browL', 0.030, 1.7010), ('browR', -0.030, 1.7010),
       ('foreheadC', 0.0, 1.740), ('foreheadL', 0.030, 1.740), ('noseTip', 0.0, 1.6389), ('nostrilL', 0.0126, 1.6295),
       ('mouth', 0.0, 1.5969), ('chin', 0.0, 1.5650), ('betweenEyes', 0.0, 1.676), ('cheekL', 0.050, 1.642),
       ('earL', 0.090, 1.680)]
for nm, x, z in pts:
    o = Vector((x, -2.0, z)); d = Vector((0, 1, 0))
    hits = []
    for _ in range(4):
        hit, loc, nor, idx, ob, mat = scene.ray_cast(dg, o, d)
        if not hit: break
        hits.append(f'{ob.name}@y={loc.y:.3f}')
        o = loc + d * 0.001
    print('HIT %-12s %s' % (nm, ' -> '.join(hits)))
