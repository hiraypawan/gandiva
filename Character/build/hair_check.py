"""Numeric verification of the particle-hair renders: eye visibility (hair on vs hidden), hair coverage, colours.
Usage: blender -b <blend> --python build/hair_check.py -- <angle_tag> <hair.png> <nohair.png>
"""
import bpy, sys, os, math
import numpy as np
from mathutils import Vector
from bpy_extras.object_utils import world_to_camera_view

argv = sys.argv[sys.argv.index('--') + 1:]
tag = argv[0]
p_hair, p_no = argv[1], argv[2]
scene = bpy.context.scene
cam = bpy.data.objects['Camera']
res_x, res_y = 700, 780
W = 700.0 / 780.0 * 36.0 / 85.0  # not used

def load(path):
    img = bpy.data.images.load(path)
    w, h = img.size
    a = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(a)
    a = a.reshape(h, w, 4)[::-1, :, :3]      # row 0 = top
    bpy.data.images.remove(img)
    return a

A = load(p_hair); B = load(p_no)
H, Wd = A.shape[:2]

def proj(p):
    co = world_to_camera_view(scene, cam, Vector(p))
    return co.x * Wd, (1.0 - co.y) * H

red = lambda C: (C[..., 0] - C[..., 1] > 0.14) & (C[..., 0] > 0.30) & (C[..., 0] - C[..., 2] > 0.06)
lum = lambda C: 0.30 * C[..., 0] + 0.60 * C[..., 1] + 0.10 * C[..., 2]

print('CHECK %s  res %dx%d' % (tag, Wd, H))
tot_redH = tot_redN = 0
for side, sx in (('L', 1), ('R', -1)):
    cx, cy = proj((sx * 0.0337, -0.0700, 1.6755))
    r = 30
    x0, x1 = int(cx - r), int(cx + r); y0, y1 = int(cy - r), int(cy + r)
    a = A[y0:y1, x0:x1]; b = B[y0:y1, x0:x1]
    d = np.abs(a - b).sum(axis=2)
    chg = (d > 0.10).mean()
    darknew = ((lum(a) < 0.20) & (lum(b) > 0.32)).mean()
    rH = int(red(a).sum()); rN = int(red(b).sum())
    tot_redH += rH; tot_redN += rN
    print('  EYE %s box(%d,%d)-(%d,%d) diff=%.4f changed%%=%.1f hairOverEye%%=%.1f  red hair=%d nohair=%d (%.0f%% kept)' % (
        side, x0, y0, x1, y1, d.mean() / 3.0, chg * 100, darknew * 100, rH, rN, 100.0 * rH / max(1, rN)))
print('  EYES total red hair=%d nohair=%d  keep=%.1f%%' % (tot_redH, tot_redN, 100.0 * tot_redH / max(1, tot_redN)))

# hair coverage: pixels changed vs nohair, split into dark hair vs other
dall = np.abs(A - B).sum(axis=2)
chg = dall > 0.10
darkHair = chg & (lum(A) < 0.22)
satHair = darkHair & ((A.max(axis=2) - A.min(axis=2)) > 0.16)
print('  COVER changed%%=%.1f darkHair%%=%.1f (%.0f%% of changed)  lit/coloured dark-hair px=%d (%.1f%% of hair)' % (
    chg.mean() * 100, darkHair.mean() * 100, 100.0 * darkHair.sum() / max(1, chg.sum()), satHair.sum(), 100.0 * satHair.sum() / max(1, darkHair.sum())))
# purple/pink lit strands: pixels that are NEW (from hair) and clearly coloured & bright
new = chg & (lum(A) > 0.25) & ((A.max(axis=2) - A.min(axis=2)) > 0.22)
if new.sum() > 0:
    mean = A[new].mean(axis=0)
    print('  NEWCOLOUR bright saturated px=%d (%.2f%%) mean rgb=(%.2f,%.2f,%.2f)' % (new.sum(), 100.0 * new.sum() / max(1, chg.sum()), mean[0], mean[1], mean[2]))
else:
    print('  NEWCOLOUR bright saturated px=0')

# vertical profile of hair coverage: for each 24-row band, fraction of frame changed
rows = []
for i in range(0, H, 24):
    rows.append('%d:%d' % (i, int(round(chg[i:i + 24].mean() * 100))))
print('  PROFILE(rows:changed%) ' + ' '.join(rows))
