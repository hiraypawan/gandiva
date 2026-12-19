"""Face all-angle close-up renders (front, 3/4, profiles, back 3/4, back) for the final character."""
import bpy, sys, os, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import studio

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
outdir = os.path.join(HERE, 'renders', 'face', 'angles')
os.makedirs(outdir, exist_ok=True)
scene = bpy.context.scene
rig = bpy.data.objects['RIG_VampireNoble']
rig.animation_data.action = None
scene.frame_set(1)
cam = bpy.data.objects['Camera']; scene.camera = cam
studio.set_engine('EEVEE', 64, (1000, 1100))
t0 = time.time()
angles = [(0, '000_front'), (30, '030_34L'), (-30, 'm030_34R'), (65, '065_34sideL'), (-65, 'm065_34sideR'),
          (90, '090_profileL'), (-90, 'm090_profileR'), (135, '135_back34L'), (-135, 'm135_back34R'), (180, '180_back')]
for ang, tag in angles:
    studio.aim_camera(cam, ang, dist=1.04, height=1.665 + 0.01, target=(0, 0, 1.665), lens=85)
    scene.render.filepath = os.path.join(outdir, 'face_%s.png' % tag)
    bpy.ops.render.render(write_still=True)
    print('ANGLE', tag, '%.1fs' % (time.time() - t0))
# eye macro at 3 angles
studio.set_engine('EEVEE', 64, (1000, 1100))
for ang, tag in ((0, 'eyes_000'), (25, 'eyes_025'), (-25, 'eyes_m025')):
    studio.aim_camera(cam, ang, dist=0.46, height=1.673 + 0.01, target=(0, 0, 1.673), lens=85)
    scene.render.filepath = os.path.join(outdir, 'face_%s.png' % tag)
    bpy.ops.render.render(write_still=True)
    print('ANGLE', tag, '%.1fs' % (time.time() - t0))
