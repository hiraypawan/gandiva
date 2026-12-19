import bpy, addon_utils, sys
addon_utils.enable('rigify', default_set=True)
bpy.ops.object.select_all(action='SELECT'); bpy.ops.object.delete()
try:
    bpy.ops.object.armature_human_metarig_add()
    arm = bpy.context.object
    print("METARIG", arm.name, len(arm.data.bones))
    # metarig dimensions
    import mathutils
    zs = [(arm.matrix_world @ b.head_local).z for b in arm.data.bones] + [(arm.matrix_world @ b.tail_local).z for b in arm.data.bones]
    print("Z range", min(zs), max(zs))
    arm.select_set(True); bpy.context.view_layer.objects.active = arm
    res = bpy.ops.pose.rigify_generate()
    print("GEN", res)
    rig = bpy.context.object
    print("RIG", rig.name, len(rig.data.bones))
    print("BONENAMES", [b.name for b in rig.data.bones][:40])
except Exception as e:
    import traceback; traceback.print_exc()
