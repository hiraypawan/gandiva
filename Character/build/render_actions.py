"""Eevee test stills for every action (front + side)."""
import bpy, sys, os, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import studio

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
outdir = os.path.join(HERE, 'renders', 'actions')
os.makedirs(outdir, exist_ok=True)

scene = bpy.context.scene
rig = bpy.data.objects['RIG_VampireNoble']
cam = bpy.data.objects['Camera']
scene.camera = cam
studio.set_engine('EEVEE', 24, (640, 900))

SHOTS = [
    ('IDLE', 24), ('WALK', 8), ('WALK', 22), ('RUN', 5), ('RUN', 14),
    ('CROUCH', 12), ('CROUCH', 44), ('JUMP', 6), ('JUMP', 20), ('JUMP', 33),
    ('FLY', 12), ('FLY', 36), ('COMBAT_ATTACK', 6), ('COMBAT_ATTACK', 14),
    ('HURT', 4), ('HURT', 14), ('DEATH', 10), ('DEATH', 40), ('DEATH', 60),
]

t0 = time.time()
for aname, fr in SHOTS:
    act = bpy.data.actions[aname]
    rig.animation_data.action = act
    try:
        rig.animation_data.action_slot = act.slots[0]
    except Exception:
        pass
    scene.frame_set(fr)
    big = aname in ('JUMP', 'FLY', 'COMBAT_ATTACK', 'DEATH')
    for label, ang in (('front', 0), ('side', 90)):
        studio.aim_camera(cam, ang, dist=6.4 if big else 5.5, height=1.35 if big else 1.0,
                          target=(0, 0, 1.22 if big else 0.93), lens=85)
        scene.render.filepath = os.path.join(outdir, f'{aname}_f{fr:02d}_{label}.png')
        bpy.ops.render.render(write_still=True)
        print('RENDERED', scene.render.filepath, '%.1fs' % (time.time() - t0))
rig.animation_data.action = None
print('DONE_ACTIONS %.1fs' % (time.time() - t0))
