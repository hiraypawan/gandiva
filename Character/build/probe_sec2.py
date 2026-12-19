import bpy, math, sys, os
rig = bpy.data.objects['RIG_VampireNoble']; scene = bpy.context.scene
bones = ['HR_bang0_0','HR_bang2_1','HR_back1_2','HR_nape1_1','CT_4_1','CT_4_3','CT_0_2','CT_2_3']
for an, nfr in (('IDLE',96),('WALK',28),('RUN',18),('CROUCH',64),('JUMP',44),('FLY',48)):
    act = bpy.data.actions[an]; rig.animation_data.action = act
    try: rig.animation_data.action_slot = act.slots[0]
    except Exception: pass
    mx = {b: 0.0 for b in bones}
    for f in range(1, nfr+1, 2):
        scene.frame_set(f); bpy.context.view_layer.update()
        dg = bpy.context.evaluated_depsgraph_get(); re = rig.evaluated_get(dg)
        for b in bones:
            pb = re.pose.bones[b]
            ang = math.degrees(pb.rotation_quaternion.angle)
            mx[b] = max(mx[b], ang)
    print('MAXANG', an, ' '.join(f'{b}={mx[b]:.0f}' for b in bones))
rig.animation_data.action = None
