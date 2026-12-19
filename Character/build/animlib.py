"""Animation helpers: world-space keys on Rigify controls, actions, NLA."""
import bpy, math
from mathutils import Vector, Euler, Matrix, Quaternion


def pb(rig, name):
    b = rig.pose.bones.get(name)
    if b is None:
        raise KeyError('no pose bone ' + name)
    return b


def rest_axes(rig, name):
    return rig.data.bones[name].matrix_local.to_3x3()


def rot_world(rig, name, rx=0.0, ry=0.0, rz=0.0, frame=None, order='XYZ', additive=False):
    """Key a rotation given in world-axis degrees (X right, Y back, Z up)."""
    b = pb(rig, name)
    M = rest_axes(rig, name)
    R = Euler((math.radians(rx), math.radians(ry), math.radians(rz)), order).to_matrix()
    L = M.inverted() @ R @ M
    q = L.to_quaternion()
    if additive:
        q = b.rotation_quaternion.copy() @ q
    if b.rotation_mode == 'QUATERNION':
        b.rotation_quaternion = q
    else:
        b.rotation_euler = q.to_euler(b.rotation_mode)
    if frame is not None:
        b.keyframe_insert('rotation_quaternion' if b.rotation_mode == 'QUATERNION' else 'rotation_euler', frame=frame)
    return q


def move_world(rig, name, dx=0.0, dy=0.0, dz=0.0, frame=None, additive=False):
    b = pb(rig, name)
    M = rest_axes(rig, name)
    v = M.inverted() @ Vector((dx, dy, dz))
    if additive:
        v = b.location + v
    b.location = v
    if frame is not None:
        b.keyframe_insert('location', frame=frame)
    return v


def reset_pose(rig):
    for b in rig.pose.bones:
        b.location = (0, 0, 0)
        b.rotation_quaternion = (1, 0, 0, 0)
        b.rotation_euler = (0, 0, 0)
        b.scale = (1, 1, 1)


def new_action(rig, name, frame_end, loop=True):
    ed = bpy.context.preferences.edit
    try:
        ed.keyframe_new_interpolation_type = 'BEZIER'
        ed.keyframe_new_handle_type = 'AUTO_CLAMPED'
    except Exception:
        pass
    if rig.animation_data is None:
        rig.animation_data_create()
    act = bpy.data.actions.get(name)
    if act:
        bpy.data.actions.remove(act)
    act = bpy.data.actions.new(name)
    act.use_fake_user = True
    rig.animation_data.action = act
    try:
        slot = act.slots.new(id_type='OBJECT', name=rig.name)
        rig.animation_data.action_slot = slot
    except Exception:
        pass
    return act


def action_fcurves(act):
    out = []
    try:
        for layer in act.layers:
            for strip in layer.strips:
                try:
                    bags = strip.channelbags
                except Exception:
                    bags = []
                for cb in bags:
                    out.extend(cb.fcurves)
    except Exception:
        pass
    if not out:
        try:
            out = list(act.fcurves)
        except Exception:
            pass
    return out


def finish_action(rig, act, frame_end, loop=True):
    try:
        act.use_frame_range = True
        act.frame_start = 1
        act.frame_end = frame_end
        act.use_cyclic = loop
    except Exception:
        pass
    for fc in action_fcurves(act):
        for kp in fc.keyframe_points:
            kp.interpolation = 'BEZIER'
            kp.handle_left_type = 'AUTO_CLAMPED'
            kp.handle_right_type = 'AUTO_CLAMPED'
    rig.animation_data.action = None


def set_ik_fk(rig, legs_ik=True, arms_ik=False):
    """Rigify convention: IK_FK 0 = IK, 1 = FK."""
    for side in ('L', 'R'):
        for parent, is_ik, want_ik in ((f'thigh_parent.{side}', True, legs_ik),
                                       (f'upper_arm_parent.{side}', False, arms_ik)):
            b = rig.pose.bones.get(parent)
            if b is not None and 'IK_FK' in b.keys():
                b['IK_FK'] = 0.0 if want_ik else 1.0


def sample_head_motion(rig, act_name, frames):
    """Return the world-space location of the head bone (DEF-spine.006 tail) per frame."""
    scene = bpy.context.scene
    act = bpy.data.actions[act_name]
    rig.animation_data.action = act
    try:
        rig.animation_data.action_slot = act.slots[0]
    except Exception:
        pass
    out = []
    for f in frames:
        scene.frame_set(f)
        bpy.context.view_layer.update()
        pbn = rig.pose.bones['DEF-spine.006']
        out.append((rig.matrix_world @ pbn.tail).copy())
    rig.animation_data.action = None
    return out
