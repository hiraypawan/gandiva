import bpy
rig = bpy.data.objects['RIG_VampireNoble']
scene = bpy.context.scene


def boots_z(name='Boots'):
    dg = bpy.context.evaluated_depsgraph_get()
    ob = bpy.data.objects[name].evaluated_get(dg)
    me = ob.to_mesh()
    z = min(v.co.z for v in me.vertices)
    ob.to_mesh_clear()
    return z


act = bpy.data.actions['IDLE']
rig.animation_data.action = act
try:
    rig.animation_data.action_slot = act.slots[0]
except Exception as e:
    print('slot', e)
for f in (1, 2, 13, 25, 49):
    scene.frame_set(f)
    bpy.context.view_layer.update()
    pbf = rig.pose.bones['DEF-foot.L']
    pbi = rig.pose.bones['foot_ik.L']
    print('IDLE f%d boots minz %.4f  DEF-foot.L head %s  foot_ik.L loc %s' % (
        f, boots_z(), tuple(round(v, 3) for v in (rig.matrix_world @ pbf.head)),
        tuple(round(v, 3) for v in pbi.location)))
rig.animation_data.action = None
for f in (1,):
    scene.frame_set(f)
    bpy.context.view_layer.update()
    print('no action rest boots minz', round(boots_z(), 4))
