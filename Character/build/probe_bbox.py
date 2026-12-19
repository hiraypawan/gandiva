import bpy
scene = bpy.context.scene
rig = bpy.data.objects['RIG_VampireNoble']
print('ACTION', rig.animation_data.action, 'nla mute', [(t.name, t.mute) for t in rig.animation_data.nla_tracks])
scene.frame_set(1); bpy.context.view_layer.update()
dg = bpy.context.evaluated_depsgraph_get()
for nm in ('Head','Hair','Coat','CoatCollar','Torso','Boots'):
    ob = bpy.data.objects[nm].evaluated_get(dg)
    me = ob.to_mesh()
    xs=[v.co.x for v in me.vertices]; ys=[v.co.y for v in me.vertices]; zs=[v.co.z for v in me.vertices]
    print('BBOX', nm, 'x[%.2f,%.2f] y[%.2f,%.2f] z[%.2f,%.2f]' % (min(xs),max(xs),min(ys),max(ys),min(zs),max(zs)))
    ob.to_mesh_clear()
print('MWS', [(nm, tuple(round(v,2) for v in bpy.data.objects[nm].matrix_world.translation), tuple(round(v,2) for v in bpy.data.objects[nm].scale)) for nm in ('Head','Hair','Coat','RIG_VampireNoble')])
