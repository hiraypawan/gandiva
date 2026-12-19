"""Imported CC0 realistic male head (Blender Human Base Meshes bundle v1.4.1, CC0) adapted to the vampire noble.

The head geometry is the imported sculpt; it is only MODIFIED (regional gaussian displacements in modify_sculpt).
Nothing here rebuilds the face from primitives.  Eyes (lenses), brow strands and lash strands are added on top.
Run extract_base_head.py once (against the bundle .blend) to produce assets/base_head.blend first.
"""
import bpy, math, os, random
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from charlib import *
from geo_body import ellipsoid, dome_disc

EX, EY, EZ = 0.0337, -0.0692, 1.6755       # eye centre (character space)
R_EYE = 0.0126
R_IRIS = 0.0060
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BASE_BLEND = os.path.join(HERE, 'assets', 'base_head.blend')

# landmark positions (measured on the imported head after placement)
L_NOSE_TIP = Vector((0.0, -0.1149, 1.6389))
L_SUBNASALE = Vector((0.0, -0.0979, 1.6200))
L_NOSTRIL = Vector((0.0126, -0.0945, 1.6290))
L_MOUTH = Vector((0.0, -0.0982, 1.5969))
L_LIP_UP = Vector((0.0, -0.1022, 1.6035))
L_LIP_LO = Vector((0.0, -0.1000, 1.5915))
L_CHIN = Vector((0.0, -0.0900, 1.5620))
L_BROW = Vector((0.030, -0.0905, 1.7010))
L_CHEEK = Vector((0.050, -0.0680, 1.6420))
L_EAR = Vector((0.0875, 0.0170, 1.6800))
L_CROWN = Vector((0.0, 0.0120, 1.7942))


# ------------------------------------------------------------------ sculpt edit
def _sstep_np(a, b, x):
    t = np.clip((x - a) / (b - a), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def modify_sculpt(P):
    """Regional, smooth deformations of the imported sculpt (P: Nx3 float64, modified in place)."""
    x, y, z = P[:, 0].copy(), P[:, 1].copy(), P[:, 2].copy()
    ax = np.abs(x)
    sx = np.sign(x)
    fwd = np.clip((-0.012 - y) / 0.040, 0.0, 1.0)          # face half only (y negative = front)
    dx = np.zeros(len(P)); dy = np.zeros(len(P)); dz = np.zeros(len(P))

    # 1) slightly narrower face: lateral compression beyond |x| = 0.036 (keeps feature spacing intact)
    wz = _sstep_np(1.545, 1.585, z) * (1.0 - _sstep_np(1.725, 1.760, z))
    lat = np.maximum(0.0, ax - 0.036)
    dx += -sx * 0.075 * lat * wz * np.clip((0.030 - y) / 0.05, 0.0, 1.0)

    # 2) cheekbone prominence + subtle hollow underneath
    g = np.exp(-0.5 * (((ax - 0.054) / 0.020) ** 2 + ((y + 0.060) / 0.020) ** 2 + ((z - 1.6645) / 0.012) ** 2))
    dx += sx * 0.0034 * g; dy += -0.0026 * g
    g = np.exp(-0.5 * (((ax - 0.052) / 0.016) ** 2 + ((y + 0.052) / 0.020) ** 2 + ((z - 1.6285) / 0.015) ** 2))
    dx += -sx * 0.0036 * g; dy += 0.0024 * g

    # 3) jaw corner (gonion) definition
    g = np.exp(-0.5 * (((ax - 0.058) / 0.016) ** 2 + ((y + 0.018) / 0.022) ** 2 + ((z - 1.586) / 0.014) ** 2))
    dx += sx * 0.0044 * g; dy += 0.0012 * g

    # 4) narrow pointed chin: pinch + project + slight lengthen
    g = np.exp(-0.5 * (((y + 0.088) / 0.022) ** 2 + ((z - 1.5600) / 0.014) ** 2))
    dx += -x * 0.14 * g; dy += -0.0038 * g; dz += -0.0018 * g

    # 5) deepen the eye sockets around the orbit (lid margins within 10 mm of the eye centre stay put)
    r_eye = np.sqrt((ax - EX) ** 2 + (z - EZ) ** 2)
    keep = _sstep_np(0.0100, 0.0160, r_eye)
    g = np.exp(-0.5 * (((ax - EX) / 0.021) ** 2 + ((z - EZ) / 0.0150) ** 2)) * fwd
    dy += 0.0030 * g * keep
    # inner orbital (naso-orbital) valley
    g = np.exp(-0.5 * (((ax - 0.0155) / 0.0075) ** 2 + ((z - 1.6885) / 0.0080) ** 2)) * fwd
    dy += 0.0018 * g

    # 6) brow ridge: gently LIFTED (no forward/downward overhang that clipped the eyeballs)
    g = (np.exp(-0.5 * (((y + 0.080) / 0.030) ** 2 + ((z - 1.7025) / 0.0068) ** 2))
         * np.clip((ax - 0.005) / 0.012, 0.0, 1.0) * (1.0 - np.clip((ax - 0.058) / 0.018, 0.0, 1.0)))
    dy += 0.0012 * g; dz += 0.0022 * g

    # 7) narrow the bony nose bridge slightly (sides of the vault only)
    g = np.exp(-0.5 * (((ax - 0.0110) / 0.0075) ** 2 + ((z - 1.6760) / 0.0300) ** 2)) * fwd
    dx += -sx * 0.0018 * g

    # 8) lips: smooth naturally closed mouth - even upper-lip thinning (no centre notch),
    #    fuller lower lip, only a whisper of a philtrum groove (soft Cupid's bow)
    g = np.exp(-0.5 * ((x / 0.024) ** 2 + ((z - 1.6025) / 0.0035) ** 2)) * fwd
    dy += 0.0006 * g
    g = np.exp(-0.5 * ((x / 0.016) ** 2 + ((z - 1.5915) / 0.0045) ** 2)) * fwd
    dy += -0.0012 * g
    g = np.exp(-0.5 * ((x / 0.0060) ** 2 + ((z - 1.6130) / 0.0050) ** 2)) * fwd
    dy += 0.0002 * g

    # 9) mouth centre: the crease floor is 10.2 mm deep at x=0 vs 5.5 mm at the corners -
    #    a dark slit that reads as an open rectangular gap. Fill it so the lips meet in a
    #    shallow, clean mouth line (target: crease floor 5.8 mm behind the lip front).
    mzone = ((z > 1.5925) & (z < 1.6010) & (ax < 0.014) & (fwd > 0.3))
    mtarget = -0.0966
    dy_fill2 = np.minimum(0.0, mtarget - y)          # only verts deeper than the target move
    mz = (_sstep_np(1.5925, 1.5940, z) * (1.0 - _sstep_np(1.5995, 1.6010, z))
          * (1.0 - _sstep_np(0.008, 0.014, ax)))
    dy += dy_fill2 * mz * mzone

    # 9b) upper-lip centre: fill the square notch (measured dip to y=-0.0977 at x=-0.005 in the
    #    base sculpt) by translating the notch column forward onto the smooth arch envelope
    zone = ((z > 1.5995) & (z < 1.6075) & (ax < 0.0115) & (y < -0.093)).astype(float) * fwd
    env = -0.1014 + 0.0018 * np.power(np.clip(ax / 0.0075, 0.0, 1.6), 1.5)
    dy_fill = np.clip(env - y, -0.004, 0.0)
    wz = (_sstep_np(1.5995, 1.6015, z) * (1.0 - _sstep_np(1.6055, 1.6075, z))
          * (1.0 - _sstep_np(0.0085, 0.0115, ax)))
    dy += dy_fill * wz * zone

    P[:, 0] = x + dx; P[:, 1] = y + dy; P[:, 2] = z + dz
    return P


# ------------------------------------------------------------------ scalp region
def is_scalp(p):
    """True above the hairline (cranium region that gets the root-shadow scalp material)."""
    x, y, z = p[0], p[1], p[2]
    phi = math.atan2(abs(x), -(y - 0.012))
    if phi < 0.55:
        zh = 1.753
    elif phi < 1.05:
        zh = 1.753 - (phi - 0.55) / 0.50 * 0.022
    elif phi < 1.55:
        zh = 1.731 - (phi - 1.05) / 0.50 * 0.045
    elif phi < 2.10:
        zh = 1.686 - (phi - 1.55) / 0.55 * 0.078
    else:
        zh = 1.608 - (phi - 2.10) / (math.pi - 2.10) * 0.028
    return z > zh


# ------------------------------------------------------------------ bvh helper
_BVH = {}


def head_bvh(ob=None):
    ob = ob or bpy.data.objects.get('Head')
    if ob is None:
        return None
    key = (ob.name, len(ob.data.vertices))
    t = _BVH.get(key)
    if t is None:
        me = ob.data
        P = np.empty((len(me.vertices), 3)); me.vertices.foreach_get('co', P.reshape(-1))
        t = BVHTree.FromPolygons([Vector(p) for p in P], [list(p.vertices) for p in me.polygons])
        _BVH[key] = t
    return t


def surface(x, z, bvh=None, y_from=-0.6):
    """Front-facing surface hit on the head at (x, z): returns (point, outward normal) or (None, None)."""
    bvh = bvh or head_bvh()
    loc, n, i, d = bvh.ray_cast(Vector((x, y_from, z)), Vector((0, 1, 0)))
    if loc is None:
        return None, None
    if n.y > 0:
        n = -n
    return loc, n.normalized()


# ------------------------------------------------------------------ eye apertures
LIP_FACE_IDX = set()
RIM_FACE_IDX = set()


def build_eye_lids(me):
    """Carve a wide almond palpebral aperture into each orbital region, wrap the orbital skin
    around the eyeball onto a protective shell (the base skin sat BEHIND the ball volume and
    the ball poked straight through it), depress a smooth socket bowl outside the ball, and
    build thickened eyelid rims (waterline lip + hooded upper arc) spanning the skin edge to
    the eyeball surface. Sharp tapered canthi, positive canthal tilt, tear-duct swelling."""
    import bmesh
    lip_faces = set()
    bm = bmesh.new()
    bm.from_mesh(me)
    NA = 64
    A_W, A_H = 0.0138, 0.0062          # opening: 28.4 x 12.4 mm (2.3:1); iris 12 mm = 42%; tips
                                       # stay on the eyeball silhouette (no corner pockets)
                                       # of width -> sclera corners; horns stay 1.9 mm past the ball
                                       # iris (14 mm) = 42% of the width -> sclera shows in the
                                       # left and right corners on both sides
    A_CZ = -0.00050                    # aperture centre 0.5 mm below the eyeball centre:
                                       # upper rim covers the top ~12% of the iris (never the
                                       # pupil), lower rim touches the iris bottom edge
    TILT = 0.0019                      # outer canthus ~6.5 deg higher (positive canthal tilt)
    SHARP = 1.05                       # |sin u|^1.05 -> almond with open corners (floor 1.2 mm)
    R_IN = R_EYE + 0.00025             # innermost lid ring just outside the eyeball
    R_LIP = R_EYE + 0.00085            # waterline lip (hooded: +0.4 mm more on the upper lid)
    cy = EY - EYE_FWD

    def sstep(a, b, x):
        t = min(1.0, max(0.0, (x - a) / (b - a)))
        return t * t * (3.0 - 2.0 * t)

    def almond2d(sx, u):
        """Planar (x, z) aperture outline: sharp pointed canthi, slightly straighter upper arc."""
        sn = math.sin(u)
        b = max(A_H * (abs(sn) ** SHARP) * (0.94 if sn > 0 else 1.0), 0.0012)  # corner floor
        x = A_W * math.cos(u) * (1.0 + (0.06 if math.cos(u) * sx < 0 else 0.0))
        z = A_CZ + b * sn + TILT * sx * math.cos(u)
        return (sx * EX + x, EZ + z)

    def almond3d(sx, u, radius):
        """Aperture outline point projected radially onto a sphere around the eyeball centre."""
        x, z = almond2d(sx, u)
        d = Vector((x - sx * EX, 0.0, z - EZ))
        d.y = -math.sqrt(max(radius ** 2 - d.x ** 2 - d.z ** 2, 0.02 * radius ** 2))
        d.normalize()
        return Vector((sx * EX, cy, EZ)) + d * radius

    def point_in_poly(px, pz, poly):
        inside = False
        n = len(poly)
        for i in range(n):
            x1, z1 = poly[i]
            x2, z2 = poly[(i + 1) % n]
            if (z1 > pz) != (z2 > pz):
                xt = x1 + (pz - z1) * (x2 - x1) / (z2 - z1)
                if px < xt:
                    inside = not inside
        return inside

    # STEP 1: densify the skin around each eye so the aperture carve and the socket bowl
    # follow smooth curves instead of snapping to the coarse base grid
    C_L = Vector((EX, cy, EZ))
    C_R = Vector((-EX, cy, EZ))
    dens = []
    for e_ in bm.edges:
        a_, b_ = e_.verts
        if min((a_.co - C_L).length, (b_.co - C_L).length) < 0.026 or min((a_.co - C_R).length, (b_.co - C_R).length) < 0.026:
            dens.append(e_)
    bmesh.ops.subdivide_edges(bm, edges=dens, cuts=1, use_grid_fill=True)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    from mathutils.bvhtree import BVHTree as _BVHT

    def _membrane_check(tag):
        bm.normal_update()
        t_ = _BVHT.FromBMesh(bm)
        blocked = 0
        for sx_ in (1, -1):
            for dz_ in (-0.004, -0.002, 0.0, 0.002, 0.004):
                for dx_ in (-0.005, 0.0, 0.005):
                    o_ = Vector((sx_ * EX + dx_, -0.30, 1.6755 + dz_))
                    l_ = t_.ray_cast(o_, Vector((0, 1, 0)))[0]
                    if l_ and abs(l_.y - cy) < 0.03:
                        blocked += 1
        print('  MEMBRANE[%s]: %d/30 blocked' % (tag, blocked))

    print('SOCKET densify: subdivided %d edges' % len(dens))
    _membrane_check('densify')


    # STEP 2b: strip the base mesh's baked shut-lid fold layers that wrap the eyeballs -
    # they are the double skin shell covering the eye. Keep the deep socket walls behind
    # the ball so the aperture still shows a dark cavity, and keep front-facing lid skin.
    killed = 0
    kill2 = []
    for f in bm.faces:
        cm = f.calc_center_median()
        for sx in (1, -1):
            d = (cm - Vector((sx * EX, cy, EZ))).length
            if d < R_EYE + 0.0015 and (f.normal.y > -0.2 or d < R_EYE - 0.001):
                kill2.append(f)
                killed += 1
                break
    if kill2:
        bmesh.ops.delete(bm, geom=kill2, context='FACES_ONLY')
        loose = [v for v in bm.verts if not v.link_faces]
        if loose:
            bmesh.ops.delete(bm, geom=loose, context='VERTS')
    print('FOLD LAYERS stripped: %d faces (double skin shell removed)' % killed)
    # fill the small holes the fold deletion leaves, so the aperture carve below is the
    # ONLY hole in the orbital zone and its boundary loop walks clean
    bmesh.ops.holes_fill(bm, edges=list(bm.edges), sides=0)   # fill every fold hole (large
    #           boundary loops too) so the ONLY hole left in the orbit is the carved aperture
    _membrane_check('fold+fill')


    # STEP 2: carve the wide almond aperture (BEFORE any vertex motion, so the planar test
    # is exact and the radial wrap below can never close the opening)
    us = [2.0 * math.pi * k / NA for k in range(NA)]
    for sx in (1, -1):
        c = Vector((sx * EX, cy, EZ))
        poly = [almond2d(sx, u) for u in us]
        kill = []
        for f in bm.faces:
            hit = False
            for v in f.verts:
                if (v.co - c).length < 0.035 and point_in_poly(v.co.x, v.co.z, poly):
                    hit = True
                    break
            if not hit:
                cm = f.calc_center_median()
                if (cm - c).length < 0.035 and point_in_poly(cm.x, cm.z, poly):
                    hit = True
            if hit:
                kill.append(f)
        bmesh.ops.delete(bm, geom=kill, context='FACES_ONLY')
        loose = [v for v in bm.verts if not v.link_faces]
        if loose:
            bmesh.ops.delete(bm, geom=loose, context='VERTS')
    print('APERTURE carved: %.1f x %.1f mm almonds' % (A_W * 2000 * 1.03, A_H * 2000))
    _membrane_check('carve')


    # STEP 3: wrap the orbital skin around each eyeball - project skin inside the ball
    # silhouette radially onto a shell just outside the eyeball so the lids physically wrap
    # the ball. Weight fades with planar radius for a smooth blend into the face.
    SHELL = R_EYE + 0.0018
    # expanded aperture polygons: the wrap must never pull skin across the carved opening
    polys = {}
    for sx in (1, -1):
        polys[sx] = [(sx * EX + (px - sx * EX) * 1.08, EZ + (pz - EZ) * 1.30)
                     for px, pz in [almond2d(sx, u) for u in us]]
    wraps = 0
    for v in bm.verts:
        best = None
        for sx in (1, -1):
            dx_, dz_ = v.co.x - sx * EX, v.co.z - EZ
            r2 = dx_ * dx_ + dz_ * dz_
            if r2 < 0.0145 ** 2 and (best is None or r2 < best[0]):
                best = (r2, sx)
        if best is None:
            continue
        if v.normal.y > -0.2:            # front-facing lid skin only - the base mesh's
            continue                     # shut-lid folds / socket interior must NOT be wrapped
        if point_in_poly(v.co.x, v.co.z, polys[sx]):
            continue                     # never drag skin across the carved aperture
        r2, sx = best
        c = Vector((sx * EX, cy, EZ))
        d = v.co - c
        L = d.length
        if L < 1e-6:
            continue
        tgt = c + d * (SHELL / L)
        if point_in_poly(tgt.x, tgt.z, polys[sx]):
            continue                     # target would land inside the opening
        w = 1.0 - sstep(0.009, 0.0145, math.sqrt(r2))
        if w > 1e-4:
            v.co = v.co.lerp(tgt, w)
            wraps += 1
    print('ORBITAL wrap: %d verts projected onto the R+%.1f mm shell' % (wraps, (SHELL - R_EYE) * 1000))
    _membrane_check('wrap')

    # STEP 4: socket bowl - smoothly depress the skin ellipse around each eye along its own
    # normal (no face deletion, no tears). Ray-sphere clamped so no vertex can ever pass
    # inside the eyeball.
    RX, RZ, D0 = 0.021, 0.013, 0.0022
    RREQ = R_EYE + 0.0006
    dep = 0
    for v in bm.verts:
        best = None
        for sx in (1, -1):
            dx_, dz_ = v.co.x - sx * EX, v.co.z - EZ
            t = 1.0 - (dx_ / RX) ** 2 - (dz_ / RZ) ** 2
            if t > 0.0 and (best is None or t > best[0]):
                best = (t, sx)
        if best is None:
            continue
        if v.normal.y > -0.2:            # depress front-facing skin only
            continue
        t, sx = best
        lat = 0.55 + 0.45 * sstep(0.012, 0.020, abs(v.co.x))
        depth = D0 * (t * t * (3.0 - 2.0 * t)) * lat
        oc = v.co - Vector((sx * EX, cy, EZ))
        m = -v.normal
        bq = 2.0 * oc.dot(m)
        cq = oc.dot(oc) - RREQ ** 2
        disc = bq * bq - 4.0 * cq          # |m| == 1
        if disc > 0.0:
            tq = (-bq - math.sqrt(disc)) * 0.5
            if tq < depth:
                depth = max(0.0, tq)
        if depth > 1e-6:
            v.co += m * depth
            dep += 1
    print('SOCKET depression applied to %d verts (max %.1f mm)' % (dep, D0 * 1000))
    _membrane_check('depress')

    # STEP 4b: relax the orbital skin just outside the aperture so the wrapped lid skin is
    # smooth instead of crumpled (the fold-strip + wrap + bowl can leave sharp facets)
    _polys_out = {}
    for sx in (1, -1):
        _polys_out[sx] = [almond2d(sx, u_) for u_ in us]

    def _poly_scaled(sx, s):
        return [(sx * EX + (px - sx * EX) * s, EZ + (pz - EZ) * s) for px, pz in _polys_out[sx]]

    _smooth_sel = []
    for v in bm.verts:
        for sx in (1, -1):
            if abs(v.co.x - sx * EX) > 0.030 or abs(v.co.z - EZ) > 0.022:
                continue
            if point_in_poly(v.co.x, v.co.z, _poly_scaled(sx, 1.02)):
                continue
            if not point_in_poly(v.co.x, v.co.z, _poly_scaled(sx, 2.05)):
                continue
            if len(v.link_edges) < 3:
                continue
            _smooth_sel.append(v)
            break
    if _smooth_sel:
        for _it in range(3):
            bmesh.ops.smooth_vert(bm, verts=_smooth_sel, factor=0.45,
                                  use_axis_x=True, use_axis_y=True, use_axis_z=True)
        bm.normal_update()
    print('ORBITAL skin relaxed: %d verts x3' % len(_smooth_sel))

    # STEP 5: analytic eyelid rim / lashline ribbon.
    # The hole-boundary walk crumpled into shards, so build closed rings straight from the
    # almond outline, offset along the OUTWARD outline normal (constant band width, not
    # radial scaling), ray-cast onto the front-most visible surface (wrapped lid skin or
    # the eyeball shell) and smoothed both along and across the rings.
    # Dark lashline profile (mm, outward from the outline): -0.34 lip edge (0.10 proud),
    # -0.05 (0.30), +0.30 crest (0.36), +0.65 (0.28), +1.00 outer edge (0.18).
    # The carved skin hole is larger than the almond in places, so per angle we march
    # outward until the front skin is found and anchor a skin-material ramp ring 0.7 mm
    # beyond the hole edge, sunk 0.40 mm into the skin - no gap, no floating shim.
    from mathutils.bvhtree import BVHTree as _BVT_R
    bm.normal_update()
    _tree_rim = _BVT_R.FromBMesh(bm)
    R_COLL = R_EYE + 0.0009
    DARK = [(-0.00034, 0.00010), (-0.00005, 0.00030), (0.00030, 0.00036),
            (0.00065, 0.00028), (0.00100, 0.00018)]
    N_DARK = len(DARK) - 1           # dark strips: 4 per eye (rings 0..4)
    rim_faces = set()

    def _front_y(x_, z_):
        hit = _tree_rim.ray_cast(Vector((x_, -0.30, z_)), Vector((0, 1, 0)))
        if hit[0] is None or hit[0].y > -0.0580:     # miss or deep inner wall (-0.038..-0.050)
            return None
        return hit[0].y

    for sx in (1, -1):
        cx_ = sx * EX
        # the raw almond tips reach past the eyeball shell (r=13.8 > 13.5), where the lid has
        # nothing to wrap; pull the outline tips radially onto the ball silhouette so every
        # ring (inner lip, crest, outer edge) closes to a clean pointed canthus
        R_TIP = R_COLL - 0.00025
        P_out = []
        for k in range(NA):
            px_, pz_ = almond2d(sx, 2.0 * math.pi * k / NA)
            rr_ = math.hypot(px_ - cx_, pz_ - EZ)
            if rr_ > R_TIP:
                sc_ = R_TIP / rr_
                px_ = cx_ + (px_ - cx_) * sc_
                pz_ = EZ + (pz_ - EZ) * sc_
            P_out.append((px_, pz_))
        NRM = []
        for k in range(NA):
            p0 = P_out[(k - 1) % NA]; p1 = P_out[(k + 1) % NA]
            tx_, tz_ = p1[0] - p0[0], p1[1] - p0[1]
            l_ = math.hypot(tx_, tz_) or 1.0
            nx_, nz_ = tz_ / l_, -tx_ / l_
            if nx_ * (P_out[k][0] - cx_) + nz_ * (P_out[k][1] - EZ) < 0.0:
                nx_, nz_ = -nx_, -nz_
            NRM.append((nx_, nz_))
        # hole extent along the normal at each angle
        hole_k = []
        for k in range(NA):
            h_ = 0.0012
            o_ = 0.0006
            while o_ <= 0.0070:
                if _front_y(P_out[k][0] + NRM[k][0] * o_, P_out[k][1] + NRM[k][1] * o_) is not None:
                    h_ = o_
                    break
                o_ += 0.0002
            else:
                h_ = 0.0070
            hole_k.append(h_)
        # widen by 0.7 mm; take the local max over +-2 angles (bridge ragged notches),
        # then smooth; finally anchor = ramped 3-ring skin strip from +1.00 mm outward
        anchor = [min(0.0075, max(hole_k[(k + d) % NA] for d in (-2, -1, 0, 1, 2)) + 0.0007)
                  for k in range(NA)]
        anchor = [(anchor[(k - 1) % NA] + 2.0 * anchor[k] + anchor[(k + 1) % NA]) * 0.25
                  for k in range(NA)]
        print('RIM sx%+d anchor reach: min %.1f mean %.1f max %.1f mm'
              % (sx, min(anchor) * 1000, sum(anchor) / NA * 1000, max(anchor) * 1000))
        # per-angle ring offsets: 5 dark + 3 skin ramp
        offs = []
        prds = []
        for k in range(NA):
            col_offs = [d_[0] for d_ in DARK]
            col_prds = [d_[1] for d_ in DARK]
            # modest inner tuck near the tips only: overlaps the ball silhouette so the
            # canthus pocket never shows bare skin between sclera and lashline
            _ct = abs(math.cos(2.0 * math.pi * k / NA))
            _tw = sstep(0.90, 1.0, _ct)
            col_offs[0] -= 0.00080 * _tw
            col_offs[1] -= 0.00060 * _tw
            col_offs[2] -= 0.00020 * _tw
            a0 = max(0.00100, anchor[k])
            # the skin ramp dives under the skin early (only the first 35% is proud) so its
            # outer edge can never read as a raised pale flap / stepped seam
            for t_, pr_ in ((0.35, 0.00006), (0.70, -0.00010), (1.00, -0.00045)):
                col_offs.append(0.00100 + (a0 - 0.00100) * t_)
                col_prds.append(pr_)
            offs.append(col_offs)
            prds.append(col_prds)
        NR = len(offs[0])
        xzs = [[None] * NA for _ in range(NR)]
        ys = [[None] * NA for _ in range(NR)]
        for ri in range(NR):
            for k in range(NA):
                x_ = P_out[k][0] + NRM[k][0] * offs[k][ri]
                z_ = P_out[k][1] + NRM[k][1] * offs[k][ri]
                r_ = math.hypot(x_ - cx_, z_ - EZ)
                fy = _front_y(x_, z_)
                if r_ <= R_COLL:
                    y_eye = cy - math.sqrt(max(R_COLL * R_COLL - r_ * r_, 0.0))
                    y_ = min(fy, y_eye) if fy is not None else y_eye
                else:
                    y_ = fy                      # beyond the ball: skin or nothing (hole)
                xzs[ri][k] = (x_, z_)
                ys[ri][k] = y_
            # fill misses (hole beyond the ball silhouette) from the nearest valid
            # neighbours along the ring, so no vertex can dive into the socket
            if any(v_ is None for v_ in ys[ri]):
                if all(v_ is None for v_ in ys[ri]):
                    ys[ri] = [cy - 0.0085] * NA
                else:
                    for k in range(NA):
                        if ys[ri][k] is None:
                            d1 = 1
                            while ys[ri][(k - d1) % NA] is None:
                                d1 += 1
                            d2 = 1
                            while ys[ri][(k + d2) % NA] is None:
                                d2 += 1
                            y1_ = ys[ri][(k - d1) % NA]; y2_ = ys[ri][(k + d2) % NA]
                            ys[ri][k] = (y1_ * d2 + y2_ * d1) / float(d1 + d2)
        # 2D smoothing of the depth field: median-of-3 along the ring (kills ray spikes),
        # [1,2,1] along the ring, then two [1,2,1] passes across the rings
        for ri in range(NR):
            yr = [sorted((ys[ri][(k - 1) % NA], ys[ri][k], ys[ri][(k + 1) % NA]))[1] for k in range(NA)]
            ys[ri] = [(yr[(k - 1) % NA] + 2.0 * yr[k] + yr[(k + 1) % NA]) * 0.25 for k in range(NA)]
        for _it in range(2):
            for ri in range(NR):
                lo = ys[max(0, ri - 1)]
                hi = ys[min(NR - 1, ri + 1)]
                ys[ri] = [(lo[k] + 2.0 * ys[ri][k] + hi[k]) * 0.25 for k in range(NA)]
        rings = []
        for ri in range(NR):
            row = []
            for k in range(NA):
                x_, z_ = xzs[ri][k]
                y_ = ys[ri][k] - prds[k][ri]
                row.append(bm.verts.new(Vector((x_, y_, z_))))
            rings.append(row)
        for ri in range(NR - 1):
            r1, r2 = rings[ri], rings[ri + 1]
            for k in range(NA):
                try:
                    f = bm.faces.new((r1[k], r1[(k + 1) % NA], r2[(k + 1) % NA], r2[k]))
                except ValueError:
                    continue
                if ri < N_DARK:
                    rim_faces.add(f)
        # canthus backing: the almond tips reach past the eyeball silhouette, so rays through
        # the tapered corners would see through into the head interior (lit orange). Close
        # them with a recessed skin-coloured fan behind the ball: the ball itself hides it
        # everywhere inside the silhouette, only the dark corner pockets show it.
        cv_ = bm.verts.new(Vector((cx_, cy + 0.0060, EZ)))
        for k in range(NA):
            try:
                bm.faces.new((rings[0][k], rings[0][(k + 1) % NA], cv_))
            except ValueError:
                pass
    print('RIM ribbon built: %d dark faces' % len(rim_faces))
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    _membrane_check('rim')
    loose = [v for v in bm.verts if not v.link_faces]
    if loose:
        bmesh.ops.delete(bm, geom=loose, context='VERTS')
    LIP_FACE_IDX.clear()
    RIM_FACE_IDX.clear()
    for k, f in enumerate(bm.faces):
        if f in rim_faces:
            RIM_FACE_IDX.add(k)
    bm.to_mesh(me)
    bm.free()
    me.update()
    _mi = {}
    for i in RIM_FACE_IDX:
        if 0 <= i < len(me.polygons):
            me.polygons[i].material_index = 1
            _mi[1] = _mi.get(1, 0) + 1
    print('EYELIDS built, %d verts left, lashline faces %d' % (len(me.vertices), _mi.get(1, 0)))

def repair_head_mesh(me):
    """Merge duplicates, delete degenerate faces/edges, fill boundary holes EXCEPT the two
    eye apertures, recalculate normals outward - kills the non-manifold crack lines."""
    import bmesh
    bm = bmesh.new()
    bm.from_mesh(me)
    nm0 = sum(1 for e in bm.edges if len(e.link_faces) != 2)
    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=1e-5)
    deg = [f for f in bm.faces if f.calc_area() < 1e-9]
    if deg:
        bmesh.ops.delete(bm, geom=deg, context='FACES_ONLY')
    # boundary loops: fill every hole whose centroid is away from the eyes
    seen = set()
    filled = 0
    for e in list(bm.edges):
        if len(e.link_faces) != 1 or e.index in seen:
            continue
        loop = []
        cur = e
        prev_v = None
        while True:
            loop.append(cur)
            seen.add(cur.index)
            nxt = None
            for v in cur.verts:
                if v is prev_v:
                    continue
                for e2 in v.link_edges:
                    if len(e2.link_faces) == 1 and e2 is not cur and e2.index not in seen:
                        nxt = e2
                        prev_v = v
                        break
                if nxt:
                    break
            if not nxt or nxt is e:
                break
            cur = nxt
        if len(loop) < 3:
            continue
        cs = [tuple(v.co) for ed in loop for v in ed.verts]
        cx = sum(p[0] for p in cs) / len(cs)
        cy = sum(p[1] for p in cs) / len(cs)
        cz = sum(p[2] for p in cs) / len(cs)
        near_eye = any(((cx - sx * EX) ** 2 + (cy - (EY - EYE_FWD)) ** 2 + (cz - EZ) ** 2) < 0.02 ** 2 for sx in (1, -1))
        if not near_eye:
            verts = []
            for ed in loop:
                for v in ed.verts:
                    if v not in verts:
                        verts.append(v)
            try:
                f = bm.faces.new(verts)
                filled += 1
            except ValueError:
                pass
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    nm1 = sum(1 for e in bm.edges if len(e.link_faces) != 2)
    bm.to_mesh(me)
    bm.free()
    me.update()
    print('REPAIR nonmanifold %d -> %d, holes filled %d, verts %d' % (nm0, nm1, filled, len(me.vertices)))


# ------------------------------------------------------------------ builders
def build_head(coll, M):
    with bpy.data.libraries.load(BASE_BLEND, link=False) as (df, dt):
        dt.objects = [n for n in ('BaseHead',) if n in df.objects]
    ob = dt.objects[0]
    for c in list(ob.users_collection):
        c.objects.unlink(ob)
    coll.objects.link(ob)
    ob.name = 'Head'; ob.data.name = 'Head'
    me = ob.data
    # material slots BEFORE the eye-lid pass: build_eye_lids assigns slot 1 (lashline)
    # to the rim faces directly, and repair_head_mesh preserves per-face material_index
    me.materials.clear()
    me.materials.append(M['skin'])
    me.materials.append(M['lashline'])
    P = np.empty((len(me.vertices), 3), dtype=np.float64); me.vertices.foreach_get('co', P.reshape(-1))
    modify_sculpt(P)
    me.vertices.foreach_set('co', P.ravel())
    me.update()
    build_eye_lids(me)
    repair_head_mesh(me)
    _mi = {}
    for p_ in me.polygons:
        _mi[p_.material_index] = _mi.get(p_.material_index, 0) + 1
    print('HEADFACEMATS', _mi)
    me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    _BVH.clear()
    return ob
    return ob


EYE_FWD = 0.0026   # eyeball sits ~7 mm behind the brow ridge: deep-set but close
                   # enough to the lids that the sclera shows in the corners


def build_eyes(coll, M):
    """Straight-ahead symmetric eyeballs: sclera (edge-shadowed), emissive crimson iris with
    radial striations + sharp black pupil, glossy transparent cornea (IOR 1.4) and a subtle
    catchlight glint."""
    parts = []
    for side, sx in (('L', 1), ('R', -1)):
        cx, cy, cz = EX * sx, EY - EYE_FWD, EZ
        ball = ellipsoid(f'Sclera.{side}', (cx, cy, cz), (R_EYE, R_EYE, R_EYE), coll, M['sclera'], segs=28, rings=18)
        y_rim = cy - math.sqrt(R_EYE ** 2 - R_IRIS ** 2) - 0.0005      # iris rim 0.5 mm proud of the sclera
        iris = dome_disc(f'Iris.{side}', (cx, y_rim, cz), R_IRIS, R_IRIS, 0.0026, M['iris'], coll, segs=32, rings=7)
        pupil = dome_disc(f'Pupil.{side}', (cx, y_rim - 0.0020, cz), 0.0027, 0.0027, 0.0008,
                          M['pupil'], coll, segs=20, rings=4)
        # cornea: strictly recessed behind the lid rims - slim dome (apex 0.2 mm ahead of the
        # pupil, edge 7.6 mm stays under the wrapping lid surface)
        cornea = dome_disc(f'Cornea.{side}', (cx, y_rim - 0.0002, cz), R_IRIS + 0.0004, R_IRIS + 0.0004, 0.0030,
                           M['cornea'], coll, segs=28, rings=6)
        glint = ellipsoid(f'Glint.{side}', (cx - 0.0024, y_rim - 0.0019, cz + 0.0026),
                          (0.0005, 0.0004, 0.0005), coll, M['glint'], segs=8, rings=5)
        parts += [ball, iris, pupil, cornea, glint]
    return join(parts, 'EyeBalls', coll)


def strand_card(name, root, d0, length, normal, width, coll, mat, rows=4, bend=None, lift=0.0006,
                taper=0.8, root_w=0.5, curl_up=0.0):
    """Curved 3-vert-wide hair strand card with UVs (u across, v root->tip)."""
    d0 = d0.normalized()
    n = normal.normalized()
    side = d0.cross(n)
    if side.length < 1e-6:
        side = d0.cross(Vector((0, 0, 1)))
    side.normalize()
    bend = bend if bend is not None else Vector((0, 0, 0))
    rows_v = []
    verts = []
    for i in range(rows + 1):
        f = i / rows
        p = root + d0 * (length * f) + bend * (f * f) + Vector((0, 0, 1)) * (curl_up * f * f)
        w = width * (root_w + (1.0 - root_w) * min(1.0, f / 0.22)) * (1.0 - taper * f ** 1.6)
        w = max(w, 0.00004)
        lf = p - side * (w * 0.5)
        rt = p + side * (w * 0.5)
        cp = p + n * (lift * (0.25 + 0.75 * f))
        rows_v.append((lf, cp, rt, f))
    for (lf, cp, rt, f) in rows_v:
        verts += [tuple(lf), tuple(cp), tuple(rt)]
    faces = []
    for i in range(rows):
        a = i * 3
        faces += [(a, a + 1, a + 4, a + 3), (a + 1, a + 2, a + 5, a + 4)]
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    uvl = me.uv_layers.new(name='UVMap')
    for poly in me.polygons:
        for li in poly.loop_indices:
            vi = me.loops[li].vertex_index
            row = vi // 3
            col = vi % 3
            uvl.data[li].uv = (col * 0.5, rows_v[row][3])
    me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    ob = bpy.data.objects.new(name, me)
    coll.objects.link(ob)
    me.materials.append(mat)
    return ob


BROW_CTRL = [(0.0090, 1.6948, 0.0020), (0.0150, 1.6976, 0.0031), (0.0235, 1.7010, 0.0040),
             (0.0335, 1.7037, 0.0042), (0.0445, 1.7034, 0.0036), (0.0540, 1.7004, 0.0028),
             (0.0625, 1.6952, 0.0014)]


def _brow_sample(u):
    """Point (x, z, half-thickness) along the brow path for u in [0, 1] (inner -> tail)."""
    n = len(BROW_CTRL) - 1
    f = min(max(u, 0.0), 1.0) * n
    i = min(int(f), n - 1)
    t = f - i
    a, b = BROW_CTRL[i], BROW_CTRL[i + 1]
    return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t)


def build_brows(coll, M):
    """Clean, softly tapered, naturally arched brows: a solid ribbon per side following the brow
    ridge path (BROW_CTRL), lying flat on the skin with real thickness - no streaky dash cards."""
    bvh = head_bvh()
    parts = []
    for sx, side in ((1, 'L'), (-1, 'R')):
        stations = []
        for i in range(45):
            u = i / 44.0
            xp, zp, hw = _brow_sample(u)
            loc, nrm = surface(sx * xp, zp, bvh)
            if loc is None or loc.y > -0.055:
                continue
            x2, z2, _ = _brow_sample(min(1.0, u + 0.03))
            tang = Vector((sx * (x2 - xp), 0.0, (z2 - zp))).normalized()
            # width profile: soft taper at both ends, fullest around u = 0.45
            w = 2.0 * hw * (0.35 + 0.65 * math.sin(math.pi * min(1.0, u / 0.92) ** 0.8)) * (1.0 - 0.55 * u ** 1.6)
            stations.append((loc, nrm, tang, max(w, 0.0012), u))
        if len(stations) < 6:
            continue
        top, bot = [], []
        for (loc, nrm, tang, w, u) in stations:
            side_v = tang.cross(nrm)
            if side_v.length < 1e-6:
                side_v = tang.cross(Vector((0, 0, 1)))
            side_v.normalize()
            # slight arch: lift a touch more toward the mid-brow
            lift = 0.00035 + 0.00025 * math.sin(math.pi * min(1.0, u / 0.9))
            c_top = loc + nrm * lift
            c_bot = loc - nrm * 0.00055
            top.append((c_top - side_v * (w * 0.5), c_top + side_v * (w * 0.5)))
            bot.append((c_bot - side_v * (w * 0.42), c_bot + side_v * (w * 0.42)))
        verts = []
        for (a, b) in top:
            verts += [tuple(a), tuple(b)]
        for (a, b) in bot:
            verts += [tuple(a), tuple(b)]
        faces = []
        n = len(stations)
        for i in range(n - 1):
            t0, t1 = 2 * i, 2 * i + 2
            b0, b1 = 2 * n + 2 * i, 2 * n + 2 * i + 2
            faces.append((t0, t1, t1 + 1, t0 + 1))           # top face
            faces.append((b0, b0 + 1, b1 + 1, b1))           # bottom face
            faces.append((t0, t0 + 1, b0 + 1, b0))           # inner edge wall
            faces.append((t1, t1 + 1, b1 + 1, b1))           # outer edge wall
        me = bpy.data.meshes.new('Brow.%s' % side)
        me.from_pydata(verts, [], faces)
        me.update()
        me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
        me.materials.append(M['brow'])
        ob = bpy.data.objects.new('Brow.%s' % side, me)
        coll.objects.link(ob)
        parts.append(ob)
    return join(parts, 'Brows', coll)


def _eye_margin(bvh, sx):
    """Upper lid margin samples (x, y, z) across the eye opening (inner -> outer)."""
    pts = []
    prev = None
    for k in range(26):
        xi = -0.0105 + 0.0235 * k / 25.0           # local coordinate along +sx from eye centre
        x = sx * (EX + xi)
        z = 1.6855
        settled = None
        while z > 1.6700:
            loc = None
            hit = bvh.ray_cast(Vector((x, -0.6, z)), Vector((0, 1, 0)))
            loc = hit[0]
            if loc is None or loc.y > -0.070:        # fell into the socket opening (front lid
                break                                # skin is never shallower than -0.075)
            settled = (z, loc.y if loc is not None else -0.075, xi)
            z -= 0.0004
        if settled is not None and -0.0100 <= settled[2] <= 0.0120:
            pts.append(settled)
    return pts


def _eye_margin_low(bvh, sx):
    """Lower lid margin samples (z, y, local-x): scan upward from below the eye."""
    pts = []
    for k in range(26):
        xi = -0.0105 + 0.0235 * k / 25.0
        x = sx * (EX + xi)
        z = 1.6620
        settled = None
        while z < 1.6740:
            hit = bvh.ray_cast(Vector((x, -0.6, z)), Vector((0, 1, 0)))
            loc = hit[0]
            if loc is None or loc.y > -0.070:        # ray fell into the aperture opening
                break
            settled = (z, loc.y, xi)
            z += 0.0004
        if settled is not None and -0.0100 <= settled[2] <= 0.0120:
            pts.append(settled)
    return pts


def build_lashes(coll, M):
    """Fine dark lashes: sparse short male lashes along the upper margin plus subtle shorter
    lower lashes on the lower lid margin."""
    rnd = random.Random(31)
    bvh = head_bvh()
    parts = []
    for sx, side in ((1, 'L'), (-1, 'R')):
        margin = _eye_margin(bvh, sx)
        if margin:
            for j in range(7):
                xi = -0.0040 + 0.0070 * (j + rnd.random() * 0.6) / 7.0
                m = min(margin, key=lambda s: abs(s[2] - xi))
                xi_m = m[2]
                outb = max(0.0, min(1.0, (xi_m + 0.008) / 0.019))
                root = Vector((sx * (EX + xi_m), m[1] - 0.0003, m[0] + 0.00025))
                d0 = Vector((sx * (0.10 + 0.34 * outb), -0.86, -0.40 + 0.10 * rnd.random())).normalized()
                L = 0.0018 + 0.0008 * rnd.random() + 0.0006 * outb
                bend = Vector((sx * outb * 0.0006, -0.0003, 0.0015))
                parts.append(strand_card(f'Lash.{side}', root, d0, L, Vector((0, -0.25, 0.97)), 0.00024, coll,
                                         M['browlash'], rows=4, bend=bend, lift=0.00010, taper=0.90, root_w=0.85))
        # lower lashes removed: with the new rim ribbon they projected as scribbly broken
        # strokes across the lower lid band and sclera (the upper lashes ride the dark band)
    return join(parts, 'Lashes', coll)


def build_face(coll, M):
    objs = {}
    objs['head'] = build_head(coll, M)
    objs['eyes'] = build_eyes(coll, M)
    objs['brows'] = build_brows(coll, M)
    objs['lashes'] = build_lashes(coll, M)
    return objs