"""Bake the short expression test action (blink + neutral->snarl + FOCUS) and render front / 3-4 close-ups."""
import bpy, sys, os, time, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import studio, face_rig as FR
from animlib import new_action, reset_pose, set_ik_fk

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
outdir = os.path.join(HERE, 'renders', 'face')
os.makedirs(outdir, exist_ok=True)
scene = bpy.context.scene
rig = bpy.data.objects['RIG_VampireNoble']
cam = bpy.data.objects['Camera']; scene.camera = cam
t0 = time.time()

# ---------------- test action: 1-28 blink, 29-60 neutral -> snarl -> neutral, 61-84 FOCUS ----------------
NF = 84
act = new_action(rig, 'FACE_TEST', NF, loop=False)


def pulse_f(f, f0, hw):
    d = abs(f - f0)
    if d >= hw:
        return 0.0
    return 0.5 * (1.0 + math.cos(math.pi * d / hw))


for f in range(1, NF + 1):
    p = dict(FR.NEUTRAL)
    if f <= 28:                                   # blink
        b = max(pulse_f(f, 13, 4.0), pulse_f(f, 19, 3.5) * 0.85)
        p['blink_L'] = p['blink_R'] = b
        p['gaze_yaw'] = 3.0 * FR.ss(4, 9, f) * (1.0 - FR.ss(21, 26, f))
    elif f <= 60:                                 # neutral -> snarl -> neutral
        w = FR.plateau(f, 32.0, 42.0, 47.0, 58.0)
        p['snarl'] = 0.95 * w
        p['squint'] = p['squint'] + 0.38 * w
        p['furrow'] = p['furrow'] + 0.42 * w
        p['press'] = p['press'] + 0.30 * w
        p['stretch'] = p['stretch'] + 0.34 * w
        p['cheek'] = p['cheek'] + 0.25 * w
        p['jaw'] = p['jaw'] + 0.05 * w
        p['gaze_pitch'] = -2.0 * w
    else:                                         # FOCUS (walk expression)
        p = dict(FR.FOCUS)
        p['furrow'] = p['furrow'] + 0.05 * math.sin((f - 61) / 24.0 * math.tau)
    FR.apply_facs(rig, p, frame=f)

# key check: read the baked blink/snarl/focus curve values on key frames
for f in (13, 46, 72):
    scene.frame_set(f)
    bpy.context.view_layer.update()
    pb = rig.pose.bones['LID_UP.L']
    pb2 = rig.pose.bones['SNARL']
    print('TESTBAKE f%-3d LID_UP.L=%.1fd SNARL=%.1fd' % (
        f, math.degrees(pb.matrix_basis.to_euler('XYZ').x), math.degrees(pb2.matrix_basis.to_euler('XYZ').x)))

# ---------------- render ----------------
studio.set_engine('EEVEE', 48, (900, 1000))


def render(name, ang):
    studio.aim_camera(cam, ang, dist=1.06, height=1.665 + 0.01, target=(0, 0, 1.665), lens=85)
    scene.render.filepath = os.path.join(outdir, name)
    bpy.ops.render.render(write_still=True)
    print('FTEST', name, '%.1fs' % (time.time() - t0))


rig.animation_data.action = act
try:
    rig.animation_data.action_slot = act.slots[0]
except Exception:
    pass
for f, tag in ((13, 'blink'), (46, 'snarl'), (72, 'focus')):
    scene.frame_set(f)
    render('test_%s_front.png' % tag, 0)
    render('test_%s_34.png' % tag, 32)

# walk cycle with the FOCUS expression (WALK action already carries the baked FOCUS face)
walk = bpy.data.actions.get('WALK')
if walk:
    rig.animation_data.action = walk
    try:
        rig.animation_data.action_slot = walk.slots[0]
    except Exception:
        pass
    scene.frame_set(8)
    render('test_walk_focus_front.png', 0)
    render('test_walk_focus_34.png', 32)

# leave the file clean: A-pose, no action
rig.animation_data.action = None
reset_pose(rig); set_ik_fk(rig, legs_ik=True, arms_ik=False)
FR.reset_face_pose(rig)
scene.frame_set(1)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, 'out', 'vampire_noble_FINAL.blend'))
print('FTEST done %.1fs' % (time.time() - t0))
