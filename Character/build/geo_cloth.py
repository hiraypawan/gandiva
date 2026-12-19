"""Trousers, boots, gloves, shirt, waistcoat + accessories."""
import bpy, math, random
from mathutils import Vector
from charlib import *
import dims as D


def V3(t):
    return Vector(t)


def torus(name, center, R, r, axis, coll, mat, segs=14, tube_segs=7):
    axis = Vector(axis).normalized()
    ref = Vector((0, 0, 1)) if abs(axis.z) < 0.9 else Vector((1, 0, 0))
    u = (ref - axis * ref.dot(axis)).normalized()
    v = axis.cross(u).normalized()
    c = Vector(center)
    rows = []
    for i in range(segs + 1):
        a = TAU * i / segs
        radial = u * math.cos(a) + v * math.sin(a)
        cc = c + radial * R
        ring = [cc + radial * (r * math.cos(b)) + axis * (r * math.sin(b))
                for b in [TAU * j / tube_segs for j in range(tube_segs)]]
        rows.append(ring)
    return obj_from_grid(name, rows, coll, closed_u=True, mat=mat, smooth=True, merge=1e-5)


def chain_links(name, pts, R, r, coll, mat, step=0.0095):
    """Chain of small torus links along a polyline."""
    objs = []
    # resample polyline
    path = [Vector(p) for p in pts]
    total = sum((path[i + 1] - path[i]).length for i in range(len(path) - 1))
    n = max(2, int(total / step))
    last = None
    for k in range(n + 1):
        d = total * k / n
        acc = 0.0
        for i in range(len(path) - 1):
            seg = (path[i + 1] - path[i]).length
            if acc + seg >= d:
                f = (d - acc) / seg
                p = path[i].lerp(path[i + 1], f)
                tangent = (path[i + 1] - path[i]).normalized()
                break
            acc += seg
        else:
            p = path[-1]; tangent = (path[-1] - path[-2]).normalized()
        # alternate link axis between tangent and perpendicular
        side = tangent.cross(Vector((0, 0, 1)))
        if side.length < 0.1:
            side = tangent.cross(Vector((1, 0, 0)))
        side.normalize()
        axis = tangent if k % 2 == 0 else side
        objs.append(torus(f'{name}_l{k}', p, R, r, axis, coll, mat, segs=10, tube_segs=5))
    return join(objs, name, coll)


# ==========================================================================
# TROUSERS
# ==========================================================================
def build_trousers(coll, M):
    objs = []
    # pelvis shell
    rows = []
    for z in (1.06, 1.02, 0.98, 0.94, 0.90):
        rx, ry, cy = D.torso_at(z)
        rows.append(ring_xy(z, rx + 0.010, ry + 0.010, 0, cy, n=28, p=2.5))
    pelvis = obj_from_grid('TrousersPelvis', rows, coll, closed_u=True, mat=M['trousers'])
    subsurf(pelvis, 1)
    objs.append(pelvis)

    hp = Vector(D.HIP_L); kn = Vector(D.KNEE_L); an = Vector(D.ANKLE_L)
    boot_top = kn.lerp(an, 0.16)
    pts = [hp + Vector((0, 0, 0.02)), hp, hp.lerp(kn, 0.40), hp.lerp(kn, 0.78), kn,
           kn.lerp(an, 0.25), boot_top]
    rad = [(0.086, 0.094), (0.092, 0.100), (0.080, 0.088), (0.068, 0.074), (0.058, 0.064),
           (0.054, 0.058), (0.050, 0.054)]
    leg = obj_from_grid('TrousersLeg.L', tube_rows(pts, rad, n=18, p=2.2), coll, closed_u=True,
                        cap_top=True, cap_bottom=True, mat=M['trousers'])
    subsurf(leg, 1)
    # subtle vertical crease ridge on the front of each leg
    crease_pts = [p + Vector((0, -r[1] * 0.985, 0)) for p, r in zip(pts[1:], rad[1:])]
    crease = obj_from_grid('TrouserCrease.L', tube_rows(crease_pts, [0.0045] * len(crease_pts), n=6,
                                                        up_hint=Vector((1, 0, 0))),
                           coll, closed_u=True, cap_top=True, cap_bottom=True, mat=M['trousers'])
    objs += [leg, crease, mirror_object(leg, 'TrousersLeg.R', coll), mirror_object(crease, 'TrouserCrease.R', coll)]
    return join(objs, 'Trousers', coll)


# ==========================================================================
# BOOTS
# ==========================================================================
def build_boots(coll, M):
    objs = []
    kn = Vector(D.KNEE_L); an = Vector(D.ANKLE_L)

    def shaft_y(z):
        t = (kn.z - z) / (kn.z - an.z)
        return kn.y + (an.y - kn.y) * t, kn.x

    top = kn.lerp(an, 0.14)
    pts = [top, kn.lerp(an, 0.40), kn.lerp(an, 0.70), an + Vector((0, 0, 0.01))]
    rad = [(0.060, 0.066), (0.055, 0.060), (0.050, 0.056), (0.047, 0.053)]
    shaft = obj_from_grid('BootShaft.L', tube_rows(pts, rad, n=18, p=2.2), coll, closed_u=True,
                          cap_top=True, cap_bottom=True, mat=M['boots'])
    subsurf(shaft, 1)

    # foot: loft along Y from heel to toe, cross-section in XZ
    x0 = an.x
    prof = [
        (0.058, 0.030, 0.046, 0.046),
        (0.020, 0.040, 0.046, 0.046),
        (-0.030, 0.042, 0.042, 0.042),
        (-0.080, 0.044, 0.036, 0.036),
        (-0.130, 0.043, 0.030, 0.030),
        (-0.170, 0.035, 0.024, 0.024),
        (-0.192, 0.020, 0.018, 0.016),
        (-0.200, 0.008, 0.012, 0.010),
    ]
    rows = []
    for (y, rx, zc, rz) in prof:
        ring = []
        for j in range(18):
            a = TAU * j / 18
            ring.append(Vector((x0 + rx * se(math.cos(a), 0.85), y, zc + rz * se(math.sin(a), 0.85))))
        rows.append(ring)
    foot = obj_from_grid('BootFoot.L', rows, coll, closed_u=True, cap_top=True, cap_bottom=True, mat=M['boots'])
    subsurf(foot, 1)

    # sole slab
    srows = []
    for (y, rx, zc, rz) in prof:
        hw = rx * 0.98
        srows.append([Vector((x0 + hw * math.cos(TAU * j / 12), y, 0.012 + 0.012 * math.sin(TAU * j / 12)))
                      for j in range(12)])
    sole = obj_from_grid('BootSole.L', srows, coll, closed_u=True, cap_top=True, cap_bottom=True, mat=M['sole'])
    # heel block
    hx = 0.030
    heel_v = []
    for dx in (-hx, hx):
        for dy in (-0.012, 0.046):
            for dz in (0.0, 0.030):
                heel_v.append(Vector((x0 + dx, dy, dz)))
    heel_f = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
    heel = obj_from_grid('BootHeel.L', [heel_v], coll, cap_top=False, mat=M['sole'], smooth=False, recalc=False)
    heel_f_ok = heel_f
    heel.data.clear_geometry()
    heel.data.from_pydata([tuple(v) for v in heel_v], [], heel_f_ok)
    heel.data.update()

    # buckled straps (two per shaft)
    extras = []
    for zs, tname in ((0.415, 'High'), (0.300, 'Low')):
        cy, cx = shaft_y(zs)
        t = (kn.z - zs) / (kn.z - an.z)
        rx_s = 0.060 + (0.050 - 0.060) * t + 0.005
        ry_s = 0.066 + (0.056 - 0.066) * t + 0.005
        rows_s = [ring_xy(zs + dz, rx_s, ry_s, cx, cy, n=18, p=2.2) for dz in (-0.014, 0.0, 0.014)]
        strap = obj_from_grid(f'BootStrap{tname}.L', rows_s, coll, closed_u=True, mat=M['boots'])
        buckle = ellipsoid_box((cx + rx_s + 0.004, cy, zs), (0.006, 0.016, 0.020), 'Buckle', coll, M['silver'])
        pin = ellipsoid_box((cx + rx_s + 0.009, cy, zs), (0.003, 0.003, 0.010), 'Pin', coll, M['silver'])
        extras += [strap, buckle, pin]
    # laces: criss-cross on the front of the shaft
    for k in range(7):
        z0 = 0.435 - k * 0.040
        z1 = z0 - 0.040
        for sgn in (1, -1):
            y0, cx = shaft_y(z0); y1, _ = shaft_y(z1)
            t0 = (kn.z - z0) / (kn.z - an.z); t1 = (kn.z - z1) / (kn.z - an.z)
            r0 = 0.066 + (0.056 - 0.066) * t0 + 0.003
            r1 = 0.066 + (0.056 - 0.066) * t1 + 0.003
            p0 = Vector((cx + sgn * 0.024, y0 - r0 + 0.004, z0))
            p1 = Vector((cx - sgn * 0.024, y1 - r1 + 0.004, z1))
            mid = p0.lerp(p1, 0.5) + Vector((0, -0.005, 0))
            lace = obj_from_grid(f'Lace{k}{sgn}.L', tube_rows([p0, mid, p1], [0.0028, 0.0030, 0.0028], n=6),
                                 coll, closed_u=True, cap_top=True, cap_bottom=True, mat=M['boots'])
            extras.append(lace)

    leg_parts = join([shaft, foot, sole, heel] + extras, 'Boot.L', coll)
    objs = [leg_parts, mirror_object(leg_parts, 'Boot.R', coll)]
    return join(objs, 'Boots', coll)


def ellipsoid_box(center, size, name, coll, mat):
    cx, cy, cz = center
    sx, sy, sz = size
    verts = [Vector((cx + dx * sx, cy + dy * sy, cz + dz * sz)) for dx in (-1, 1) for dy in (-1, 1) for dz in (-1, 1)]
    faces = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
    ob = obj_from_grid(name, [verts], coll, cap_top=False, mat=mat, smooth=False, recalc=False, merge=0)
    ob.data.clear_geometry()
    ob.data.from_pydata([tuple(v) for v in verts], [], faces)
    ob.data.update()
    recalc_normals(ob.data)
    return ob


# ==========================================================================
# GLOVES (clawed)
# ==========================================================================
def build_gloves(coll, M):
    wr = Vector(D.WRIST_L); he = Vector(D.HAND_END_L)
    d = (he - wr).normalized()
    up_hint = Vector((0, 1, 0))
    # palm width axis (front/back) and thickness normal (in toward thigh)
    width = (up_hint - d * up_hint.dot(d)).normalized()
    thick = d.cross(width).normalized()
    if thick.x > 0:
        thick = -thick           # inward (toward the thigh) = palm side
    inner = thick

    def ring_at(c, w, t, n=14):
        return [c + width * (w * math.cos(TAU * j / n)) + thick * (t * math.sin(TAU * j / n)) for j in range(n)]

    objs = []
    # forearm glove: from mid-forearm to wrist (under the cuff)
    el = Vector(D.ELBOW_L)
    g0 = el.lerp(wr, 0.62)
    rows = [ring_at(g0, 0.038, 0.038), ring_at(el.lerp(wr, 0.82), 0.034, 0.034), ring_at(wr, 0.031, 0.028)]
    objs.append(obj_from_grid('GloveSleeve.L', rows, coll, closed_u=True, cap_top=True, cap_bottom=True, mat=M['gloves']))
    # palm
    p1 = wr + d * 0.045; p2 = wr + d * 0.088
    rows = [ring_at(wr, 0.031, 0.028), ring_at(p1, 0.044, 0.024), ring_at(p2, 0.046, 0.021)]
    palm = obj_from_grid('GlovePalm.L', rows, coll, closed_u=True, cap_top=False, cap_bottom=True, mat=M['gloves'])
    subsurf(palm, 1)
    objs.append(palm)

    # 4 fingers with claw tips
    finger_specs = [(-0.035, 0.096, 0.0100), (-0.011, 0.104, 0.0105), (0.014, 0.096, 0.0100), (0.037, 0.080, 0.0088)]
    for k, (off, L, r0) in enumerate(finger_specs):
        base = p2 + width * off - d * 0.008
        ctrl = [base,
                base + d * (L * 0.34) + inner * (L * 0.05),
                base + d * (L * 0.68) + inner * (L * 0.16),
                base + d * (L * 0.94) + inner * (L * 0.30),
                base + d * (L * 1.00) + inner * (L * 0.42)]
        rad = [r0, r0 * 0.92, r0 * 0.78, r0 * 0.55, 0.0012]
        f = obj_from_grid(f'Finger{k}.L', tube_rows(ctrl, rad, n=10, p=2.0), coll, closed_u=True,
                          cap_top=True, cap_bottom=True, mat=M['gloves'])
        objs.append(f)
    # thumb
    tb = wr + d * 0.020 - width * 0.034
    tdir = (d * 0.55 - width * 0.55 + inner * 0.45).normalized()
    tctrl = [tb, tb + tdir * 0.028 + inner * 0.004, tb + tdir * 0.052 + inner * 0.014, tb + tdir * 0.066 + inner * 0.024]
    thumb = obj_from_grid('Thumb.L', tube_rows(tctrl, [0.0115, 0.0105, 0.0080, 0.0012], n=10),
                          coll, closed_u=True, cap_top=True, cap_bottom=True, mat=M['gloves'])
    objs.append(thumb)

    glove = join(objs, 'Glove.L', coll)
    return join([glove, mirror_object(glove, 'Glove.R', coll)], 'Gloves', coll)


# ==========================================================================
# SHIRT (collar, chest V panel, ruffled cuffs)
# ==========================================================================
def build_shirt(coll, M):
    objs = []
    # tall pointed collar, open at the throat
    n = 22
    t0 = 0.34  # rad half-gap at the throat
    rows = []
    for u, (z, rx, ry, cy, gap) in enumerate([
        (1.462, 0.076, 0.074, 0.020, 0.42),
        (1.500, 0.070, 0.068, 0.020, 0.36),
        (1.545, 0.082, 0.078, 0.020, 0.34),
        (1.560, 0.092, 0.086, 0.022, 0.42),
    ]):
        ring = []
        for j in range(n):
            t = gap + (TAU - 2 * gap) * j / (n - 1)
            ring.append(Vector((rx * se(math.sin(t), 0.9), cy - ry * se(math.cos(t), 0.9), z)))
        rows.append(ring)
    collar = obj_from_grid('ShirtCollar', rows, coll, closed_u=False, mat=M['shirt'])
    solidify(collar, 0.003, offset=0.0)
    subsurf(collar, 1)
    objs.append(collar)
    # collar points down to the chest
    for sx in (1, -1):
        pts = [Vector((0.024 * sx, -0.060, 1.478)), Vector((0.052 * sx, -0.068, 1.462)),
               Vector((0.058 * sx, -0.080, 1.430)), Vector((0.030 * sx, -0.086, 1.445))]
        rows = [ring_xy(pts[i].z, 0.028, 0.004, pts[i].x, pts[i].y + 0.028, n=6, p=2.0) for i in range(4)]
        # simple quad patch instead
        v = [pts[0], pts[1], pts[2], pts[3]]
        tip = obj_from_grid(f'CollarPoint{sx}', [v], coll, cap_top=False, mat=M['shirt'], smooth=True)
        objs.append(tip)
    # chest V panel (shirt front visible between lapels)
    rows = []
    for z, rx, ry, cy in [(1.465, 0.060, 0.086, 0.016), (1.42, 0.062, 0.100, 0.012), (1.38, 0.052, 0.108, 0.008),
                          (1.335, 0.030, 0.112, 0.006), (1.30, 0.008, 0.112, 0.006)]:
        rows.append(ring_xy(z, rx, ry, 0, cy, n=10, p=2.2, t0=-0.95, t1=0.95, closed=False))
    vpanel = obj_from_grid('ShirtFront', rows, coll, closed_u=False, mat=M['shirt'])
    solidify(vpanel, 0.004, offset=1.0)
    subsurf(vpanel, 1)
    objs.append(vpanel)

    # ruffled white cuffs peeking out of the coat cuffs
    wr = Vector(D.WRIST_L); el = Vector(D.ELBOW_L)
    d = (wr - el).normalized()
    for k in range(2):
        c = wr - d * (0.004 + 0.030 * k)
        rows = []
        for i, (dz, r) in enumerate([(0.0, 0.036), (0.016, 0.048), (0.030, 0.056)]):
            ring = []
            for j in range(24):
                a = TAU * j / 24
                rr = r + 0.006 * math.sin(a * 7 + k) * (i / 2.0)
                ring.append(c + d * dz + Vector((0.6 * rr * math.cos(a), rr * math.sin(a), 0.8 * rr * math.cos(a) * 0 - 0)) )
                # frame: perpendicular plane around d
            rows.append(ring)
        # rebuild rings with proper frame
        u = Vector((0, 1, 0)); u = (u - d * u.dot(d)).normalized(); w = d.cross(u).normalized()
        rows = []
        for i, (dz, r) in enumerate([(-0.002, 0.035), (0.014, 0.047), (0.028, 0.055)]):
            ring = []
            for j in range(24):
                a = TAU * j / 24
                rr = r + 0.005 * math.sin(a * 8 + k * 1.7) * (i / 2.0)
                ring.append(c + d * dz + u * (rr * math.cos(a)) + w * (rr * math.sin(a)))
            rows.append(ring)
        cuff = obj_from_grid(f'ShirtCuff{k}.L', rows, coll, closed_u=True, mat=M['shirt'])
        solidify(cuff, 0.0025, offset=0.0)
        objs.append(cuff)
    # mirror the cuff pieces
    mirrored = [mirror_object(o, o.name.replace('.L', '.R'), coll) for o in objs if o.name.endswith('.L')]
    objs += mirrored
    return join(objs, 'Shirt', coll)


# ==========================================================================
# WAISTCOAT
# ==========================================================================
def build_waistcoat(coll, M):
    objs = []
    import bmesh
    n = 30
    zs = [0.985, 1.03, 1.08, 1.13, 1.176, 1.23, 1.28, 1.33, 1.38, 1.42, 1.455]
    rows = []
    for k, z in enumerate(zs):
        rx, ry, cy = D.torso_at(z)
        ring = ring_xy(z, rx + 0.010, ry + 0.010, 0, cy, n=n, p=2.45)
        if k == 0:
            # pointed hem: dips at ~ +/-25 deg from front
            for j, p in enumerate(ring):
                t = TAU * j / n
                dt = min(abs(t - 0.45), abs(t - (TAU - 0.45)))
                dip = 0.085 * math.exp(-(dt / 0.30) ** 2)
                p.z = z - dip
        rows.append(ring)
    wc = obj_from_grid('Waistcoat', rows, coll, closed_u=True, mat=M['waistcoat'])
    # cut V-neck opening at front top
    bm = bmesh.new()
    bm.from_mesh(wc.data)
    kill = []
    for f in bm.faces:
        c = f.calc_center_median()
        if c.y < 0.0 and c.z > 1.30:
            halfw = (c.z - 1.295) * 0.42
            if abs(c.x) < halfw:
                kill.append(f)
    bmesh.ops.delete(bm, geom=kill, context='FACES')
    bm.to_mesh(wc.data)
    bm.free()
    wc.data.update()
    solidify(wc, 0.005, offset=0.6)
    subsurf(wc, 1)
    objs.append(wc)

    # column of gunmetal buttons with embossed emblems
    from geo_body import dome_disc, ellipsoid as _ell
    btn_z = [1.375, 1.315, 1.255, 1.195, 1.135, 1.075, 1.015]
    for k, z in enumerate(btn_z):
        rx, ry, cy = D.torso_at(z)
        y = cy - ry - 0.016
        disc = dome_disc(f'WCButton{k}', (0.0, y, z), 0.0105, 0.0105, 0.004, M['gunmetal'], coll, segs=18, rings=4)
        hub = _ell(f'WCButtonHub{k}', (0.0, y - 0.004, z), (0.0048, 0.0030, 0.0048), coll, M['gunmetal'], segs=12, rings=6)
        rim = torus(f'WCButtonRim{k}', (0.0, y - 0.002, z), 0.0105, 0.0018, Vector((0, 1, 0)), coll, M['gunmetal'], segs=16, tube_segs=6)
        objs += [disc, hub, rim]

    # pocket watch chain: center button -> right hip (-X), draping
    rx0, ry0, cy0 = D.torso_at(1.20)
    p0 = Vector((0.0, cy0 - ry0 - 0.020, 1.195))
    rx1, ry1, cy1 = D.torso_at(1.06)
    p1 = Vector((-0.150, 0.0, 1.075))
    p1 = Vector((-0.150, cy1 + 0.030, 1.065))
    mid = (p0 + p1) * 0.5 + Vector((-0.010, -0.052, -0.075))
    chain = chain_links('WatchChain', [p0, mid, p1], 0.0045, 0.0014, coll, M['silver'], step=0.0085)
    objs.append(chain)
    # small pocket clip/watch fob at the hip end
    fob = ellipsoid_box((-0.152, p1.y, 1.056), (0.008, 0.004, 0.014), 'WatchFob', coll, M['gunmetal'])
    objs.append(fob)

    return join(objs, 'Waistcoat', coll)
