import bpy
rig = bpy.data.objects['RIG_VampireNoble']
scene = bpy.context.scene
rig.animation_data.action = None
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from animlib import reset_pose, move_world


def boots_z():
    dg = bpy.context.evaluated_depsgraph_get()
    ob = bpy.data.objects['Boots'].evaluated_get(dg)
    me = ob.to_mesh()
    z = min(v.co.z for v in me.vertices)
    ob.to_mesh_clear()
    return z


for ik_val in (0.0, 1.0):
    reset_pose(rig)
    for s in ('L', 'R'):
        rig.pose.bones[f'thigh_parent.{s}']['IK_FK'] = ik_val
        rig.pose.bones[f'upper_arm_parent.{s}']['IK_FK'] = ik_val
    bpy.context.view_layer.update()
    print('IK_FK', ik_val, 'rest boots min z', round(boots_z(), 4))
    move_world(rig, 'foot_ik.L', 0, 0, 0.25)
    bpy.context.view_layer.update()
    print('IK_FK', ik_val, 'foot_ik.L +0.25z -> boots min z', round(boots_z(), 4))
    reset_pose(rig)
    for s in ('L', 'R'):
        rig.pose.bones[f'thigh_parent.{s}']['IK_FK'] = ik_val
    move_world(rig, 'torso', 0, 0, -0.25)
    bpy.context.view_layer.update()
    print('IK_FK', ik_val, 'torso -0.25z -> boots min z', round(boots_z(), 4))
    print('   parents: foot_ik.L parent =', rig.pose.bones['foot_ik.L'].parent.name if rig.pose.bones['foot_ik.L'].parent else None,
          ' torso parent =', rig.pose.bones['torso'].parent.name if rig.pose.bones['torso'].parent else None,
          ' hips parent =', rig.pose.bones['hips'].parent.name if rig.pose.bones['hips'].parent else None)
