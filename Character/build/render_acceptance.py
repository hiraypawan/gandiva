"""Acceptance renders from out/vampire_noble_FINAL.blend: front / 3-4 / side full-face + eye macro L/R.
Then each PNG is scanned for compact crimson-iris clusters."""
import bpy, sys, os
import numpy as np
from mathutils import Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import studio

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(HERE, 'renders', 'acceptance')
os.makedirs(OUT, exist_ok=True)
scene = bpy.context.scene
print('RENDER FILE:', bpy.data.filepath, flush=True)
print('RENDER OBJS:', sorted(o.name for o in bpy.data.objects if o.type == 'MESH' and not o.name.startswith(('Studio', 'WGT-', 'tmp_', 'LOD'))), flush=True)
print('Head verts', len(bpy.data.objects['Head'].data.vertices), flush=True)
rig = bpy.data.objects['RIG_VampireNoble']
rig.animation_data.action = None
scene.frame_set(44)
# clearing the action leaves the pose bones at whatever frame the file was saved on
# (stale expression / lid values); reset them so the acceptance shots show the true
# neutral rest pose
from mathutils import Matrix
for _pb in rig.pose.bones:
    _pb.matrix_basis = Matrix.Identity(4)
scene.frame_set(44)
bpy.context.view_layer.update()
try:
    _dg = bpy.context.evaluated_depsgraph_get()
    _h = bpy.data.objects['Head']
    _ev = _h.evaluated_get(_dg)
    _me = _ev.to_mesh()
    _dev = max((_me.vertices[i].co - _h.data.vertices[i].co).length for i in range(len(_h.data.vertices))) if len(_me.vertices) == len(_h.data.vertices) else -1.0
    _ev.to_mesh_clear()
    print('NEUTRAL pose deform max %.5f m' % _dev, flush=True)
except Exception as _e:
    print('NEUTRAL check failed', _e, flush=True)
cam = bpy.data.objects['Camera']; scene.camera = cam
studio.set_engine('CYCLES', 32, (900, 1000))
try:
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.02
except Exception:
    pass

def load(p):
    img = bpy.data.images.load(p); W, H = img.size
    a = np.empty(W * H * 4, dtype=np.float32); img.pixels.foreach_get(a)
    a = a.reshape(H, W, 4)[::-1, :, :3]; bpy.data.images.remove(img); return a

def srgb(c):
    return np.where(c <= 0.0031308, 12.92 * c, 1.055 * np.power(np.clip(c, 0, 1), 1 / 2.4) - 0.055)

def scan(p, tag):
    A = srgb(load(p)); H, W = A.shape[:2]
    rd = A[..., 0] - A[..., 1]
    m = (rd > 0.22) & (A[..., 0] > 0.45)
    ys, xs = np.nonzero(m)
    print('ACCEPT %s strict-crimson px=%d' % (tag, len(xs)), flush=True)
    if not len(xs):
        return
    # connected-ish clustering by grid buckets
    from collections import defaultdict
    buck = defaultdict(int)
    for x, y in zip(xs, ys):
        buck[(x // 40, y // 40)] += 1
    top = sorted(buck.items(), key=lambda kv: -kv[1])[:4]
    for (bx, by), n in top:
        sel = (xs // 40 == bx) & (ys // 40 == by)
        print('   cluster ~(%d,%d)px n=%d bbox x %d..%d y %d..%d' % (
            bx * 40 + 20, by * 40 + 20, n, xs[sel].min(), xs[sel].max(), ys[sel].min(), ys[sel].max()), flush=True)

shots = [
    ('front', dict(ang=0, dist=1.06, height=1.675, tz=1.665, lens=85)),
    ('34', dict(ang=32, dist=1.06, height=1.675, tz=1.665, lens=85)),
    ('side', dict(ang=90, dist=1.06, height=1.675, tz=1.665, lens=85)),
    ('eyes_macro', dict(ang=0, dist=0.46, height=1.683, tz=1.673, lens=85)),
    ('eye_macro_L', dict(ang=0, dist=0.24, height=1.6755, tz=None, tgt=(0.0337, -0.078, 1.6755), lens=85)),
    ('eye_macro_R', dict(ang=0, dist=0.24, height=1.6755, tz=None, tgt=(-0.0337, -0.078, 1.6755), lens=85)),
]
for tag, c in shots:
    if c.get('tgt'):
        studio.aim_camera(cam, c['ang'], dist=c['dist'], height=c['height'], target=c['tgt'], lens=c['lens'])
    else:
        studio.aim_camera(cam, c['ang'], dist=c['dist'], height=c['height'], target=(0, 0, c['tz']), lens=c['lens'])
    bpy.context.view_layer.update()
    p = os.path.join(OUT, 'accept_%s.png' % tag)
    scene.render.filepath = p
    bpy.ops.render.render(write_still=True)
    print('ACCEPT wrote', p, flush=True)
    scan(p, tag)
print('ACCEPTANCE DONE', flush=True)
