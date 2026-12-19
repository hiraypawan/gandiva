import bpy, addon_utils, json
addon_utils.enable('rigify', default_set=True)
bpy.ops.object.select_all(action='SELECT'); bpy.ops.object.delete()
bpy.ops.object.armature_human_metarig_add()
arm = bpy.context.object
mw = arm.matrix_world
out = {}
for b in arm.data.bones:
    h = mw @ b.head_local; t = mw @ b.tail_local
    out[b.name] = dict(head=[round(v, 3) for v in h], tail=[round(v, 3) for v in t])
for k in ['spine', 'spine.001', 'spine.002', 'spine.003', 'spine.004', 'spine.005', 'spine.006',
          'shoulder.L', 'upper_arm.L', 'forearm.L', 'hand.L', 'thigh.L', 'shin.L', 'foot.L',
          'toe.L', 'heel.02.L', 'pelvis.L', 'breast.L', 'f_index.01.L', 'thumb.01.L', 'thumb.03.L']:
    if k in out:
        print("LM", k, out[k]['head'], out[k]['tail'])
print("ALLBONES", [b.name for b in arm.data.bones])
zs = [v['head'][2] for v in out.values()] + [v['tail'][2] for v in out.values()]
print("ZRANGE", min(zs), max(zs))
