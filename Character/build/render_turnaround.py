"""Cycles 4K A-pose turnaround + OBJ export for the static preview."""
import bpy, sys, os, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import studio

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
outdir = os.path.join(HERE, 'renders', 'turnaround')
os.makedirs(outdir, exist_ok=True)
scene = bpy.context.scene
rig = bpy.data.objects['RIG_VampireNoble']
cam = bpy.data.objects['Camera']
scene.camera = cam
rig.animation_data.action = None
scene.frame_set(1)

# ---- OBJ export (A-pose, evaluated modifiers) -------------------------------
bpy.ops.object.select_all(action='DESELECT')
for cname in ('CHARACTER', 'HAIR', 'CLOTH'):
    col = bpy.data.collections.get(cname)
    if col:
        for ob in col.objects:
            if ob.type == 'MESH':
                ob.select_set(True)
obj_path = os.path.join(HERE, 'out', 'vampire_noble_apose.obj')
try:
    bpy.ops.wm.obj_export(filepath=obj_path, export_selected_objects=True, apply_modifiers=True,
                          export_materials=False, export_uv=True, export_normals=True)
    print('OBJ_EXPORTED', obj_path, os.path.getsize(obj_path))
except Exception as e:
    print('OBJ_EXPORT_ERR', e)
bpy.ops.object.select_all(action='DESELECT')

# ---- Cycles 4K turnaround ---------------------------------------------------
studio.set_engine('CYCLES', 64, (3840, 2160))
try:
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.03
    scene.cycles.max_bounces = 6
    scene.cycles.use_denoising = True
except Exception as e:
    print('cycles opt err', e)

t0 = time.time()
for ang in (0, 90, 180, 270):
    studio.aim_camera(cam, ang, dist=7.6, height=1.0, target=(0, 0, 0.93), lens=70)
    scene.render.filepath = os.path.join(outdir, f'turnaround_{ang:03d}.png')
    bpy.ops.render.render(write_still=True)
    print('TURNAROUND', scene.render.filepath, '%.1fs' % (time.time() - t0))
print('DONE_TURNAROUND %.1fs' % (time.time() - t0))
