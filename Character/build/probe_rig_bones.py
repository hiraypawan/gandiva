import bpy, addon_utils
addon_utils.enable('rigify', default_set=True)
bpy.ops.object.select_all(action='SELECT'); bpy.ops.object.delete()
bpy.ops.object.armature_human_metarig_add()
arm = bpy.context.object
arm.select_set(True); bpy.context.view_layer.objects.active = arm
bpy.ops.pose.rigify_generate()
rig = bpy.context.object
print("RIGNAME", rig.name)
deform = [b.name for b in rig.data.bones if b.name.startswith('DEF-')]
print("DEFCOUNT", len(deform))
print("DEF", deform)
ctrl = [b.name for b in rig.data.bones if not b.name.startswith(('DEF-', 'ORG-', 'MCH-', 'VIS_'))]
print("CTRL", ctrl)
for n in ['foot_ik.L', 'hand_ik.L', 'torso', 'hips', 'chest', 'head', 'neck', 'root', 'upper_arm_fk.L', 'thigh_fk.L', 'f_index.01.L', 'upper_arm_ik.L', 'hand_ik.L', 'foot_fk.L', 'thigh.L', 'upper_arm.L']:
    b = rig.pose.bones.get(n)
    if b:
        props = {k: b[k] for k in b.keys() if not k.startswith('_')}
        print("BONE", n, "rotmode", b.rotation_mode, "props", props)
    else:
        print("MISSING", n)
