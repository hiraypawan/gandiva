"""Face close-up verification renders (front, side, 3/4) - Eevee, plus clay geometry checks."""
import bpy, sys, os, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import studio

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
outdir = os.path.join(HERE, 'renders', 'face')
os.makedirs(outdir, exist_ok=True)
scene = bpy.context.scene
rig = bpy.data.objects['RIG_VampireNoble']
rec = rig.animation_data
rec.action = None
scene.frame_set(1)
cam = bpy.data.objects['Camera']
scene.camera = cam
studio.set_engine('EEVEE', 48, (900, 1000))
t0 = time.time()

CLAY = 'clay' in sys.argv
if CLAY:
    cm = bpy.data.materials.new('MAT_ClayFace')
    cm.use_nodes = True
    b = cm.node_tree.nodes.get('Principled BSDF')
    b.inputs['Base Color'].default_value = (0.60, 0.60, 0.64, 1)
    b.inputs['Roughness'].default_value = 0.5
    for oname in ('Head', 'Lashes', 'Brows', 'EyeBalls', 'Hair'):
        ob = bpy.data.objects.get(oname)
        if ob:
            for i in range(len(ob.data.materials)):
                ob.data.materials[i] = cm
            if not ob.data.materials:
                ob.data.materials.append(cm)

for label, ang, dist, tz in (('front', 0, 1.06, 1.665), ('side', 90, 1.06, 1.665), ('34', 32, 1.06, 1.665),
                             ('eyes', 0, 0.46, 1.673), ('eyes34', 26, 0.46, 1.673)):
    studio.aim_camera(cam, ang, dist=dist, height=tz + 0.01, target=(0, 0, tz), lens=85)
    suffix = '_clay' if CLAY else ''
    scene.render.filepath = os.path.join(outdir, f'face_{label}{suffix}.png')
    bpy.ops.render.render(write_still=True)
    print('FACE', scene.render.filepath, '%.1fs' % (time.time() - t0))
