"""Hair verification renders from the rebuilt particle-hair scene (out/vampire_noble_FINAL.blend).

For each angle: render with hair, render with the hair system hidden, then compare the
projected eye boxes numerically (eyes must look identical + keep their red glow).
Writes renders/hair/*.png and prints CHECK lines.
"""
import bpy, sys, os, math
import numpy as np
from mathutils import Vector
from bpy_extras.object_utils import world_to_camera_view

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import studio

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(HERE, 'renders', 'hair')
os.makedirs(OUT, exist_ok=True)

scene = bpy.context.scene
rig = bpy.data.objects['RIG_VampireNoble']
rig.animation_data.action = None
NF = 44
scene.frame_set(NF)
bpy.context.view_layer.update()
emit = bpy.data.objects['Hair']
cam = bpy.data.objects['Camera']
scene.camera = cam
studio.set_engine('CYCLES', 24, (900, 1000))
try:
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.02
except Exception:
    pass

EX, EY, EZ = 0.0337, -0.0857, 1.6755   # iris disc centre (eyeball shifted EYE_FWD forward)


def load(path):
    img = bpy.data.images.load(path)
    w, h = img.size
    a = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(a)
    a = a.reshape(h, w, 4)[::-1, :, :3]
    bpy.data.images.remove(img)
    return a


def srgb(c):
    return np.where(c <= 0.0031308, 12.92 * c, 1.055 * np.power(np.clip(c, 0, 1), 1 / 2.4) - 0.055)


def check(tag, p_hair, p_no):
    A = load(p_hair); B = load(p_no)
    H, W = A.shape[:2]
    SA, SB = srgb(A), srgb(B)
    totH = totN = 0
    for side, sx in (('L', 1), ('R', -1)):
        co = world_to_camera_view(scene, cam, Vector((sx * EX, EY, EZ)))
        cx, cy = int(co.x * W), int((1 - co.y) * H)
        x0, x1, y0, y1 = max(0, cx - 32), min(W, cx + 32), max(0, cy - 32), min(H, cy + 32)
        a = SA[y0:y1, x0:x1]; b = SB[y0:y1, x0:x1]
        d = np.abs(a - b).sum(axis=2)
        chg = (d > 0.12).mean()
        darknew = (((0.30 * a[..., 0] + 0.60 * a[..., 1] + 0.10 * a[..., 2]) < 0.30) &
                   ((0.30 * b[..., 0] + 0.60 * b[..., 1] + 0.10 * b[..., 2]) > 0.45)).mean()
        rH = int(((a[..., 0] - a[..., 1] > 0.10) & (a[..., 0] > 0.35)).sum())
        rN = int(((b[..., 0] - b[..., 1] > 0.10) & (b[..., 0] > 0.35)).sum())
        totH += rH; totN += rN
        print('CHECK %s EYE %s box(%d,%d)-(%d,%d) diff=%.4f changed%%=%.1f hairDarkOverEye%%=%.1f redGlow hair=%d nohair=%d' % (
            tag, side, x0, y0, x1, y1, d.mean() / 3.0, chg * 100, darknew * 100, rH, rN), flush=True)
    print('CHECK %s EYES redGlow hair=%d nohair=%d keep=%.0f%%' % (tag, totH, totN, 100.0 * totH / max(1, totN)), flush=True)
    dall = np.abs(SA - SB).sum(axis=2)
    chg = dall > 0.12
    lumA = 0.30 * SA[..., 0] + 0.60 * SA[..., 1] + 0.10 * SA[..., 2]
    darkHair = chg & (lumA < 0.22)
    sat = darkHair & ((SA.max(axis=2) - SA.min(axis=2)) > 0.16)
    print('CHECK %s COVER changed%%=%.1f darkHair%%=%.1f colouredDarkHair=%d (%.1f%% of hair)' % (
        tag, chg.mean() * 100, darkHair.mean() * 100, sat.sum(), 100.0 * sat.sum() / max(1, darkHair.sum())), flush=True)


for ang, tag in ((0, 'front'), (32, '34'), (90, 'side'), (180, 'back')):
    studio.aim_camera(cam, ang, dist=1.06, height=1.675, target=(0, 0, 1.665), lens=85)
    bpy.context.view_layer.update()
    emit.hide_render = False
    ph = os.path.join(OUT, 'hair_%s.png' % tag)
    scene.render.filepath = ph
    bpy.ops.render.render(write_still=True)
    emit.hide_render = True
    pn = os.path.join(OUT, 'hair_%s_nohair.png' % tag)
    scene.render.filepath = pn
    bpy.ops.render.render(write_still=True)
    emit.hide_render = False
    check(tag, ph, pn)
print('RENDER_HAIR DONE', flush=True)
