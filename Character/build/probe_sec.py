import bpy, math, sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from animlib import action_fcurves
rig = bpy.data.objects['RIG_VampireNoble']
scene = bpy.context.scene
for an in ('WALK','RUN','JUMP','FLY','CROUCH','IDLE'):
    act = bpy.data.actions[an]
    fcs = action_fcurves(act)
    hair_fc = [f for f in fcs if 'HR_' in f.data_path or 'CT_' in f.data_path]
    print('ACT', an, 'total fcurves', len(fcs), 'secondary fcurves', len(hair_fc))
for an, frames in (('WALK',(1,7,14,21)), ('FLY',(1,12,24,36)), ('JUMP',(10,20,30))):
    act = bpy.data.actions[an]
    rig.animation_data.action = act
    try: rig.animation_data.action_slot = act.slots[0]
    except Exception as e: pass
    for f in frames:
        scene.frame_set(f); bpy.context.view_layer.update()
        dg = bpy.context.evaluated_depsgraph_get(); re = rig.evaluated_get(dg)
        vals=[]
        for bn in ('HR_bang0_0','HR_bang0_2','HR_back1_2','CT_4_1','CT_4_3','CT_0_2'):
            pb = re.pose.bones[bn]
            ang = pb.rotation_quaternion.angle if pb.rotation_mode=='QUATERNION' else 0.0
            vals.append(f'{bn}={math.degrees(ang):.1f}')
        print('POSE', an, f, ' '.join(vals))
rig.animation_data.action=None
