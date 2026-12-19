"""Stage 4b: FACS facial rig, weights, corrective + preset shape keys, expression keys baked into every action."""
import bpy, sys, os, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import importlib, face_rig, anim
importlib.reload(face_rig); importlib.reload(anim)
import math
import numpy as np

t0 = time.time()
rig = bpy.data.objects['RIG_VampireNoble']
bpy.context.view_layer.objects.active = rig
face_rig.build_face_bones(rig)
n_face = len([b for b in rig.data.bones if b.name.startswith(face_rig.FACE_PREFIX)])
print('FACE bones', n_face, [b.name for b in rig.data.bones if b.name in face_rig.FACEGROUPS + face_rig.CONTROLS])
face_rig.bind_face_weights(rig)
print('face weights bound %.1fs' % (time.time() - t0))

keys = face_rig.build_correctives(rig)
print('CORRECTIVE keys', list(keys.keys()))
chk = face_rig.verify_correctives(rig)
for k, v in chk.items():
    print('CORCHK %-8s %s' % (k, v))

face_rig.build_presets(rig)
hd = bpy.data.objects['Head']
if hd.data.shape_keys:
    basis = np.empty((len(hd.data.vertices), 3)); hd.data.shape_keys.key_blocks['Basis'].data.foreach_get('co', basis.ravel())
    for kb in hd.data.shape_keys.key_blocks:
        if kb.name.startswith('EXPR_'):
            Q = np.empty_like(basis); kb.data.foreach_get('co', Q.ravel())
            d = np.linalg.norm(Q - basis, axis=1)
            print('PRESET %-10s maxdisp %.1f mm  moved verts %d' % (kb.name, d.max() * 1000.0, int((d > 0.0001).sum())))
print('SHAPEKEYS', [kb.name for kb in hd.data.shape_keys.key_blocks])
face_rig.build_preset_action(rig)
print('preset action built %.1fs' % (time.time() - t0))

acts = [(name, frames, loop) for (name, frames, fn, loop) in anim.ACTIONS]
face_rig.bake_expressions(rig, acts)
print('expressions baked %.1fs' % (time.time() - t0))

# ---- verification on key frames ----
scene = bpy.context.scene
for an, fr in (('IDLE', 42), ('WALK', 13), ('RUN', 9), ('JUMP', 4), ('JUMP', 20), ('JUMP', 32), ('FLY', 12),
               ('COMBAT_ATTACK', 18), ('HURT', 3), ('DEATH', 56)):
    act = bpy.data.actions[an]
    rig.animation_data.action = act
    try:
        rig.animation_data.action_slot = act.slots[0]
    except Exception:
        pass
    scene.frame_set(fr)
    bpy.context.view_layer.update()
    vals = []
    for bn, comp in (('LID_UP.L', 'rot'), ('LID_LOW.L', 'rot'), ('SNARL', 'rot'), ('JAW', 'rot'),
                     ('BROW_IN.L', 'loc'), ('LIP_C.L', 'rot'), ('EYE_LOOK', 'loc'), ('LID_FOLLOW_UP.L', 'rot')):
        pb = rig.pose.bones[bn]
        if comp == 'rot':
            e = pb.rotation_euler if pb.rotation_mode != 'QUATERNION' else pb.rotation_quaternion.to_euler('XYZ')
            v = math.degrees(pb.matrix_basis.to_euler('XYZ').x) if bn != 'LIP_C.L' else math.degrees(pb.matrix_basis.to_euler('XYZ').y)
            vals.append('%s=%.1fd' % (bn.split('.')[0] if bn.endswith('.L') else bn, v))
        else:
            vals.append('%s=%.1fmm' % (bn.split('.')[0] if bn.endswith('.L') else bn, pb.location.length * 1000.0))
    print('FACE %-14s f%-3d %s' % (an, fr, ' '.join(vals)))
rig.animation_data.action = None
from animlib import reset_pose, set_ik_fk
reset_pose(rig); set_ik_fk(rig, legs_ik=True, arms_ik=False)
out = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'out', 'facerig.blend')
bpy.ops.wm.save_as_mainfile(filepath=out)
print('SAVED', out, '%.1fs' % (time.time() - t0))
