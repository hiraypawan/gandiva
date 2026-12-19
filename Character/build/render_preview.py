"""Render preview stills from a .blend. Usage:
blender -b file.blend --python render_preview.py -- <outdir> <engine> <samples> <resx>x<resy> <angle,angle,...> [prefix]
"""
import bpy, sys, os, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import studio

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
outdir = argv[0] if len(argv) > 0 else 'renders'
engine = argv[1] if len(argv) > 1 else 'EEVEE'
samples = int(argv[2]) if len(argv) > 2 else 24
res = tuple(int(v) for v in (argv[3] if len(argv) > 3 else '700x1000').split('x'))
angles = [float(a) for a in (argv[4] if len(argv) > 4 else '0,35,90,180').split(',')]
prefix = argv[5] if len(argv) > 5 else 'view'
if not os.path.isabs(outdir):
    outdir = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), outdir)
os.makedirs(outdir, exist_ok=True)
clay = 'clay' in argv[6:] if len(argv) > 6 else False
if clay:
    cm = bpy.data.materials.new('MAT_Clay')
    cm.use_nodes = True
    b = cm.node_tree.nodes.get('Principled BSDF')
    b.inputs['Base Color'].default_value = (0.62, 0.62, 0.66, 1)
    b.inputs['Roughness'].default_value = 0.55
    for o in bpy.data.objects:
        if o.type == 'MESH' and not o.name.startswith('StudioFloor'):
            for i in range(len(o.data.materials)):
                o.data.materials[i] = cm
            if not o.data.materials:
                o.data.materials.append(cm)


coll = bpy.data.collections.get('SCENE')
if coll is None:
    coll = bpy.context.scene.collection
if bpy.data.objects.get('StudioFloor') is None:
    studio.setup_studio(coll)
cam = bpy.data.objects.get('Camera') or studio.make_camera(coll)
bpy.context.scene.camera = cam
studio.set_engine(engine, samples, res)

for a in angles:
    studio.aim_camera(cam, a, dist=5.4, height=1.0, target=(0, 0, 0.93), lens=85)
    bpy.context.scene.render.filepath = os.path.join(outdir, f'{prefix}_{int(a):03d}.png')
    bpy.ops.render.render(write_still=True)
    print('RENDERED', bpy.context.scene.render.filepath)
