"""Clay turnaround in A-pose (front / side / back) - Eevee."""
import bpy, sys, os, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import studio
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
outdir = os.path.join(HERE, 'renders', 'turnaround')
os.makedirs(outdir, exist_ok=True)
scene = bpy.context.scene
rig = bpy.data.objects['RIG_VampireNoble']
rig.animation_data.action = None
scene.frame_set(1)
cam = bpy.data.objects['Camera']
scene.camera = cam
studio.set_engine('EEVEE', 24, (800, 1200))
cm = bpy.data.materials.new('MAT_ClayAll')
cm.use_nodes = True
b = cm.node_tree.nodes.get('Principled BSDF')
b.inputs['Base Color'].default_value = (0.58, 0.58, 0.62, 1)
b.inputs['Roughness'].default_value = 0.5
for cname in ('CHARACTER', 'HAIR', 'CLOTH'):
    col = bpy.data.collections.get(cname)
    if col:
        for ob in col.objects:
            if ob.type == 'MESH':
                for i in range(len(ob.data.materials)):
                    ob.data.materials[i] = cm
for ang in (0, 90, 180):
    studio.aim_camera(cam, ang, dist=5.6, height=1.0, target=(0, 0, 0.93), lens=85)
    scene.render.filepath = os.path.join(outdir, f'clay_turnaround_{ang:03d}.png')
    bpy.ops.render.render(write_still=True)
    print('CLAYTURN', scene.render.filepath)
