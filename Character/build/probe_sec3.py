import bpy, math
rig = bpy.data.objects['RIG_VampireNoble']; scene = bpy.context.scene
act = bpy.data.actions['JUMP']; rig.animation_data.action = act
try: rig.animation_data.action_slot = act.slots[0]
except Exception: pass
for f in range(1,45,3):
    scene.frame_set(f); bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get(); re = rig.evaluated_get(dg)
    vals=[]
    for bn in ('HR_back1_0','HR_back1_1','HR_back1_2','HR_bang0_0','CT_4_1','CT_4_3'):
        vals.append(f'{bn}={math.degrees(re.pose.bones[bn].rotation_quaternion.angle):.0f}')
    print('JUMPF', f, ' '.join(vals))
rig.animation_data.action=None
