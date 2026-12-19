import bpy, math, sys, os
from mathutils import Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import studio
scene = bpy.context.scene
cam = bpy.data.objects['Camera']
studio.aim_camera(cam, 0, dist=1.05, height=1.69, target=(0, 0, 1.672), lens=85)
bpy.context.view_layer.update()
mw = cam.matrix_world
origin = mw.translation
# frame rays: compute direction from camera for NDC grid
from bpy_extras.object_utils import world_to_camera_view
dg = bpy.context.evaluated_depsgraph_get()
df = cam.data.view_frame(scene=scene)  # 4 corners in camera space
tr, br, bl, tl = df
for fy in (0.15, 0.5, 0.85):
    row = []
    for fx in (0.1, 0.3, 0.5, 0.7, 0.9):
        p_local = bl.lerp(br, fx).lerp(tl.lerp(tr, fx), fy)
        p_world = mw @ p_local
        d = (p_world - origin).normalized()
        hit, loc, nor, idx, ob, mat = scene.ray_cast(dg, origin, d)
        row.append((ob.name if hit else 'MISS') + '@%.2f' % ((loc - origin).length if hit else 0))
    print('RAY', ' '.join(row))
print('CAM', tuple(round(v,2) for v in origin), tuple(round(v,2) for v in cam.rotation_euler))
print('LIGHTS_VISCAM', [(o.name, getattr(o,'visible_camera',None)) for o in bpy.data.objects if o.type=='LIGHT'])
