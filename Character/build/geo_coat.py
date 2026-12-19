"""Hero coat: shell with lining, collar, lapels, studs, rose brooch, shreds,
sleeves + turned cuffs, back yoke/filigree/vent/half-belt, necklace + cross."""
import bpy, bmesh, math, random
from mathutils import Vector, Matrix
from charlib import *
import dims as D
from geo_body import ellipsoid, dome_disc
from geo_cloth import torus, chain_links, ellipsoid_box

# ---------------------------------------------------------------- coat surface
U_W = 0.40            # fraction of rows used by the torso section
Z_TOP = 1.520
Z_WAIST = 1.100
GAP_TORSO = [(1.520, 0.52), (1.46, 0.42), (1.36, 0.31), (1.24, 0.18), (1.10, 0.095)]
GAP_SKIRT = [(0.0, 0.095), (0.30, 0.17), (0.62, 0.27), (1.0, 0.40)]
N_T = 64
N_U = 44


def pw(table, x):
    if x <= table[0][0]:
        return table[0][1]
    if x >= table[-1][0]:
        return table[-1][1]
    for i in range(len(table) - 1):
        a, va = table[i]; b, vb = table[i + 1]
        if a <= x <= b:
            t = (x - a) / (b - a)
            return va + (vb - va) * t
    return table[-1][1]


def gap_at(u):
    if u <= U_W:
        f = u / U_W
        return pw(GAP_TORSO, lerp(Z_TOP, Z_WAIST, f))
    return pw(GAP_SKIRT, (u - U_W) / (1 - U_W))


def col_t(u, j):
    g = gap_at(u)
    return g + (TAU - 2 * g) * j / N_T


def hem_jag(t):
    return (0.024 * math.sin(t * 17.0 + 0.7) + 0.016 * math.sin(t * 33.0 + 2.1)
            + 0.010 * math.sin(t * 59.0 + 4.4))


def hem_z(t):
    k = (1 + math.cos(t)) * 0.5          # 1 front .. 0 back
    return 0.08 + 0.24 * (k ** 1.6)


def coat_pt(u, j, extra=0.0, use_jag=True):
    t = col_t(u, j)
    if u <= U_W:
        f = u / U_W
        z = lerp(Z_TOP, Z_WAIST, f)
        rx, ry, cy = D.torso_at(z)
        off = lerp(0.020, 0.014, f)
        rx += off + extra; ry += off + extra
        p = 2.45
    else:
        s = (u - U_W) / (1 - U_W)
        t_end = col_t(1.0, j)
        hz = hem_z(t_end) + (hem_jag(t_end) if use_jag else 0.0)
        z = lerp(Z_WAIST, hz, s)
        e = s ** 1.15
        rx = lerp(0.146, 0.408, e); ry = lerp(0.109, 0.300, e); cy = lerp(0.011, 0.055, e)
        fold = 1.0 + 0.045 * math.sin(t * 8.0 + s * 4.5) * (s ** 1.5) + 0.022 * math.sin(t * 13.5 - s * 7.0) * (s ** 2.5)
        rx = rx * fold + extra; ry = ry * fold + extra
        p = lerp(2.45, 2.05, s)
    e2 = 2.0 / p
    return Vector((rx * se(math.sin(t), e2), cy - ry * se(math.cos(t), e2), z))


def coat_normal(u, j, d=0.01):
    pu = coat_pt(min(1.0, u + d), j) - coat_pt(max(0.0, u - d), j)
    j2 = j + 1 if j < N_T else j - 1
    pt_ = coat_pt(u, j2) - coat_pt(u, j)
    n = pu.cross(pt_)
    if n.length < 1e-9:
        n = Vector((0, -1, 0))
    n.normalize()
    c = coat_pt(u, j)
    out = Vector((c.x, c.y - 0.02, 0))
    if n.dot(out) < 0:
        n = -n
    return n


def j_from_t(u, t):
    g = gap_at(u)
    return max(0.0, min(float(N_T), (t - g) / (TAU - 2 * g) * N_T))


# ---------------------------------------------------------------- coat shell
def build_coat_shell(coll, M):
    rows = [[coat_pt(i / N_U, j) for j in range(N_T + 1)] for i in range(N_U + 1)]
    coat = obj_from_grid('Coat', rows, coll, closed_u=False, mat=M['coat'])

    # torn holes in the skirt (deleted faces -> rim + lining shows through)
    holes = [(0.58, 1.45, 0.060), (0.74, 2.35, 0.055), (0.64, 4.05, 0.060), (0.82, 5.05, 0.050)]
    anchors = [coat_pt(u, j_from_t(u, t)) for (u, t, r) in holes]
    bm = bmesh.new()
    bm.from_mesh(coat.data)
    kill = []
    for f in bm.faces:
        c = f.calc_center_median()
        for a, (u, t, r) in zip(anchors, holes):
            if (c - a).length < r:
                kill.append(f)
                break
    bmesh.ops.delete(bm, geom=kill, context='FACES')
    bm.to_mesh(coat.data)
    bm.free()
    coat.data.update()

    solidify(coat, 0.007, offset=-1.0, mat_offset=1, rim_offset=1, mat_lining=M['lining'])
    return coat


# ---------------------------------------------------------------- collar
def build_collar(coll, M):
    objs = []
    n = 46
    # (gap_base, gap_top, r0x, r0y, r1x, r1y, ztop_base, ztop_amp, notch)
    layers = [
        (0.44, 0.68, 0.090, 0.090, 0.112, 0.118, 1.618, 0.022, 0.028),
        (0.50, 0.72, 0.085, 0.085, 0.096, 0.102, 1.572, 0.012, 0.010),
    ]
    for layer, (gb, gt, r0x, r0y, r1x, r1y, ztop_base, ztop_amp, notch) in enumerate(layers):
        rows = []
        for i in range(6):
            u = i / 5
            gap = lerp(gb, gt, u)
            ring = []
            for j in range(n):
                t = gap + (TAU - 2 * gap) * j / (n - 1)
                ts = t if t <= math.pi else t - TAU
                g = math.exp(-((abs(ts) - 0.90) / 0.40) ** 2)
                ztop = ztop_base + ztop_amp * g
                if layer == 0:
                    ztop -= notch * math.exp(-((t - math.pi) / 0.22) ** 2)
                rx = lerp(r0x, r1x, u ** 1.25)
                ry = lerp(r0y, r1y, u ** 1.25)
                cy = 0.020 + 0.010 * u
                z = lerp(1.512, ztop, u)
                ring.append(Vector((rx * se(math.sin(t), 0.9), cy - ry * se(math.cos(t), 0.9), z)))
            rows.append(ring)
        c = obj_from_grid(f'CoatCollar{layer}', rows, coll, closed_u=False, mat=M['coat'])
        solidify(c, 0.005, offset=0.0, mat_offset=1, rim_offset=1, mat_lining=M['lining'])
        objs.append(c)
    return [join(objs, 'CoatCollar', coll)]


# ---------------------------------------------------------------- lapels
def coat_front_pt(x, z, extra=0.0):
    rx, ry, cy = D.torso_at(z)
    f = (Z_TOP - z) / (Z_TOP - Z_WAIST)
    off = lerp(0.020, 0.014, max(0.0, min(1.0, f))) + 0.008 + extra
    rx += off; ry += off
    k = max(-0.98, min(0.98, x / rx))
    return Vector((x, cy - ry * math.sqrt(max(0.0, 1 - k * k)), z))


def build_lapels(coll, M):
    # (u, inner_x, outer_x) control points: notched lapel profile
    ctrl = [(0.00, 0.042, 0.086), (0.18, 0.039, 0.108), (0.30, 0.037, 0.070),
            (0.42, 0.035, 0.112), (0.70, 0.033, 0.098), (1.00, 0.030, 0.038)]
    objs = []
    for sx in (1, -1):
        rows = []
        for k in range(10):
            u = k / 9
            inx = pw([(c[0], c[1]) for c in ctrl], u)
            outx = pw([(c[0], c[2]) for c in ctrl], u)
            z = 1.478 - 0.180 * u
            row = []
            for m in range(5):
                x = lerp(inx, outx, m / 4)
                row.append(coat_front_pt(x * sx, z, 0.004))
            rows.append(row)
        lap = obj_from_grid(f'Lapel{sx}', rows, coll, closed_u=False, mat=M['coat'])
        solidify(lap, 0.005, offset=-1.0, mat_offset=1, rim_offset=1, mat_lining=M['lining'])
        subsurf(lap, 1)
        objs.append(lap)
    return [join(objs, 'CoatLapels', coll)]


# ---------------------------------------------------------------- studs
def build_studs(coll, M):
    objs = []
    us = []
    us += [0.06 + (U_W - 0.08) * k / 7 for k in range(8)]
    us += [U_W + (0.985 - U_W) * k / 17 for k in range(18)]
    for j in (0, N_T):
        for u in us:
            p = coat_pt(u, j)
            n = coat_normal(u, j)
            # place slightly outside the front edge
            edge = coat_pt(u, 1 if j == 0 else N_T - 1) - p
            pos = p + n * 0.004 + edge.normalized() * 0.006 if edge.length > 1e-6 else p + n * 0.005
            objs.append(ellipsoid('Stud', pos, (0.0058, 0.0058, 0.0058), coll, M['silver'], segs=10, rings=6))
    return [join(objs, 'CoatStuds', coll)]


# ---------------------------------------------------------------- rose brooch
def build_rose(coll, M):
    objs = []
    def oriented_ellipsoid(name, center, radii, axis_dir, mat, segs=12, rings=8):
        ob = ellipsoid(name, (0, 0, 0), radii, coll, mat, segs=segs, rings=rings)
        Mx = Vector((0, 0, 1)).rotation_difference(Vector(axis_dir).normalized()).to_matrix().to_4x4()
        Mx.translation = Vector(center)
        ob.data.transform(Mx)
        ob.data.update()
        return ob

    c = coat_front_pt(0.090, 1.398, 0.020)
    base = Vector((0.10, 0.0, 0.0))
    # leaves
    for k in range(4):
        a = TAU * k / 4 + 0.5
        d = Vector((math.sin(a) * 0.8, -0.15, math.cos(a) * 0.8)).normalized()
        objs.append(oriented_ellipsoid(f'RoseLeaf{k}', c + d * 0.028, (0.008, 0.0025, 0.022), d, M['rose']))
    # outer petals
    for k in range(7):
        a = TAU * k / 7
        d = Vector((math.sin(a) * 0.75, -0.55, math.cos(a) * 0.75)).normalized()
        objs.append(oriented_ellipsoid(f'RoseOuter{k}', c + d * 0.016 + Vector((0, -0.002, 0)), (0.010, 0.004, 0.019), d, M['rose']))
    # mid petals
    for k in range(5):
        a = TAU * k / 5 + 0.6
        d = Vector((math.sin(a) * 0.45, -0.85, math.cos(a) * 0.45)).normalized()
        objs.append(oriented_ellipsoid(f'RoseMid{k}', c + d * 0.007 + Vector((0, -0.007, 0)), (0.007, 0.003, 0.013), d, M['rose']))
    # centre
    objs.append(oriented_ellipsoid('RoseCore', c + Vector((0, -0.011, 0)), (0.006, 0.004, 0.006), (0, -1, 0), M['rose']))
    objs.append(ellipsoid('RosePin', c + Vector((0, -0.002, 0)), (0.022, 0.006, 0.022), coll, M['silver'], segs=14, rings=6))
    return [join(objs, 'RoseBrooch', coll)]


# ---------------------------------------------------------------- shreds
def ribbon(name, root, direction, width_dir, length, w0, curl, coll, mat, mat_inner, seed=0.0, rows=5, cols=5):
    d = direction.normalized()
    w = width_dir.normalized()
    n = w.cross(d).normalized()
    rnd = random.Random(seed)
    grid = []
    for i in range(rows + 1):
        f = i / rows
        c = root + d * (length * f) + n * (curl * math.sin(f * 2.4 + seed) * length * 0.35)
        c += w * (math.sin(seed * 3.1 + f * 3.0) * length * 0.12 * f)
        taper = (1.0 - f) ** 0.75
        if f > 0.9:
            taper = 0.06
        ww = w0 * 0.5 * taper * (1.0 + 0.25 * math.sin(seed + f * 9.0))
        row = []
        for m in range(cols + 1):
            g = m / cols - 0.5
            row.append(c + w * (g * 2 * ww) + n * (0.012 * math.sin(g * 4 + f * 5 + seed) * f))
        grid.append(row)
    ob = obj_from_grid(name, grid, coll, closed_u=False, mat=mat)
    solidify(ob, 0.0026, offset=0.0, mat_offset=1, rim_offset=1, mat_lining=mat_inner)
    return ob


def build_shreds(coll, M):
    objs = []
    rnd = random.Random(7)
    # hem streamers around the whole hem
    n_strips = 54
    for k in range(n_strips):
        j = 1 + (N_T - 2) * (k + 0.5) / n_strips
        t = col_t(1.0, j)
        # more / longer at the back tails
        backness = (1 - math.cos(t)) * 0.5
        length = 0.05 + 0.15 * (rnd.random() ** 1.5) * (0.55 + 0.75 * backness)
        p = coat_pt(1.0, j, extra=0.002)
        nrm = coat_normal(1.0, j)
        # direction: outward-down, with curl toward the back
        dir = (nrm * 0.35 + Vector((0, 0.10 * backness, -1.0)) + Vector((rnd.uniform(-0.25, 0.25), rnd.uniform(-0.1, 0.25), 0))).normalized()
        wdir = Vector((-dir.y, dir.x, 0.15)).normalized() if abs(dir.z) < 0.95 else Vector((1, 0.2, 0))
        wdir = dir.cross(nrm)
        if wdir.length < 0.1:
            wdir = Vector((1, 0, 0))
        objs.append(ribbon(f'HemShred{k}', p - dir * 0.02, dir, wdir, length, rnd.uniform(0.022, 0.042),
                           rnd.uniform(-0.6, 0.6), coll, M['coat'], M['lining'], seed=rnd.uniform(0, 10)))
    # shoulder shreds (claw-like fabric jutting outwards)
    for sx, j_base in ((1, 13), (-1, N_T - 13)):
        for k in range(6):
            u = 0.02 + 0.055 * k / 5
            j = max(0.3, min(N_T - 0.3, j_base + rnd.uniform(-3.5, 3.5)))
            p = coat_pt(u, j, extra=0.003)
            nrm = coat_normal(u, j)
            dir = (nrm * 0.75 + Vector((sx * 0.28, 0.42, 0.62)) + Vector((rnd.uniform(-0.2, 0.2), rnd.uniform(-0.15, 0.25), rnd.uniform(-0.25, 0.25)))).normalized()
            wdir = dir.cross(Vector((0, 1, 0)))
            if wdir.length < 0.1:
                wdir = Vector((1, 0, 0))
            objs.append(ribbon(f'ShoulderShred_{sx}_{k}', p, dir, wdir, rnd.uniform(0.06, 0.135),
                               rnd.uniform(0.026, 0.044), rnd.uniform(-0.7, 0.7), coll, M['coat'], M['lining'],
                               seed=rnd.uniform(0, 10)))
    return [join(objs, 'CoatShreds', coll)]


# ---------------------------------------------------------------- sleeves + cuffs
def build_sleeves(coll, M):
    sh = Vector(D.SHOULDER_L); el = Vector(D.ELBOW_L); wr = Vector(D.WRIST_L)
    d = (wr - el).normalized()
    pts = [sh + Vector((-0.03, 0.0, 0.018)), sh, sh.lerp(el, 0.45), el, el.lerp(wr, 0.45), wr - d * 0.02]
    rad = [(0.070, 0.076), (0.074, 0.078), (0.062, 0.066), (0.055, 0.058), (0.051, 0.054), (0.046, 0.048)]
    sleeve = obj_from_grid('Sleeve.L', tube_rows(pts, rad, n=18, p=2.0), coll, closed_u=True,
                           cap_top=True, cap_bottom=True, mat=M['coat'])
    subsurf(sleeve, 1)
    # turned-back cuff (open tube, real thickness)
    c0 = el.lerp(wr, 0.66); c1 = el.lerp(wr, 0.84); c2 = wr - d * 0.004
    rows = tube_rows([c0, c1, c2], [(0.054, 0.056), (0.060, 0.062), (0.067, 0.069)], n=18)
    cuff = obj_from_grid('Cuff.L', rows, coll, closed_u=True, mat=M['coat'])
    solidify(cuff, 0.005, offset=-1.0, mat_offset=1, rim_offset=1, mat_lining=M['lining'])
    # strap + buckle + studs
    strap_rows = tube_rows([c1 - d * 0.011, c1 + d * 0.011], [(0.063, 0.065), (0.063, 0.065)], n=18)
    strap = obj_from_grid('CuffStrap.L', strap_rows, coll, closed_u=True, mat=M['boots'])
    out = Vector((0.62, -0.1, 0.62))
    out = (out - d * out.dot(d)).normalized()
    buckle = ellipsoid_box(c1 + out * 0.070, (0.010, 0.016, 0.008), 'CuffBuckle.L', coll, M['silver'])
    studs = []
    for k in range(4):
        a = TAU * k / 4 + 0.6
        side = d.cross(out).normalized()
        dirv = out * math.cos(a) + side * math.sin(a)
        studs.append(ellipsoid('CuffStud', c2 - d * 0.018 + dirv * 0.068, (0.005, 0.005, 0.005), coll, M['silver'], segs=8, rings=5))
    parts = [sleeve, cuff, strap, buckle] + studs
    left = join(parts, 'SleeveSet.L', coll)
    right = mirror_object(left, 'SleeveSet.R', coll)
    return [left, right]


# ---------------------------------------------------------------- back details
def back_pt(dx, z, extra=0.0):
    rx, ry, cy = D.torso_at(z)
    f = (Z_TOP - z) / (Z_TOP - Z_WAIST)
    off = lerp(0.020, 0.014, max(0.0, min(1.0, f))) + extra
    rx += off; ry += off
    # dx: horizontal angle offset from back centre (+ = character's right / -X)
    return Vector((-rx * math.sin(dx), cy + ry * math.cos(dx), z))


def skirt_back_pt(dx, z, extra=0.0):
    """Point on the coat skirt at the back for a given height z."""
    # find s by inverting z along back centre (t=pi)
    best = 0.0
    for k in range(1, 200):
        s = k / 200.0
        zz = lerp(Z_WAIST, hem_z(math.pi), s)
        if abs(zz - z) < abs(lerp(Z_WAIST, hem_z(math.pi), best) - z):
            best = s
    s = best
    e = s ** 1.15
    rx = lerp(0.146, 0.408, e) + extra; ry = lerp(0.109, 0.300, e) + extra; cy = lerp(0.011, 0.055, e)
    t = math.pi - dx
    return Vector((rx * se(math.sin(t), 2.0), cy - ry * se(math.cos(t), 2.0), z))


def build_back_details(coll, M):
    objs = []
    # ---- pointed yoke panel ------------------------------------------------
    rows = []
    n = 22
    for i in range(8):
        u = i / 7
        row = []
        for j in range(n):
            dx = lerp(-0.78, 0.78, j / (n - 1))
            zb = 1.385 - 0.085 * (1 - abs(dx) / 0.78)   # pointed bottom at centre back
            z = lerp(1.500, zb, u)
            row.append(back_pt(dx, z, 0.006))
        rows.append(row)
    yoke = obj_from_grid('CoatYoke', rows, coll, closed_u=False, mat=M['coat'])
    solidify(yoke, 0.003, offset=-1.0, mat_offset=1, rim_offset=1, mat_lining=M['lining'])
    subsurf(yoke, 1)
    objs.append(yoke)

    # ---- tooled filigree swirls on the yoke --------------------------------
    for sx in (1, -1):
        for k in range(2):
            pts = []
            steps = 22
            for i in range(steps + 1):
                f = i / steps
                ang = f * TAU * 1.35
                rad = 0.13 * (1 - 0.80 * f)
                dx = sx * (0.30 + k * 0.20 + rad * math.cos(ang) * 0.95)
                z = 1.415 + k * 0.005 + rad * math.sin(ang) * 0.115
                pts.append(back_pt(dx, z, 0.008))
            objs.append(obj_from_grid(f'Filigree{sx}_{k}', tube_rows(pts, [0.0026] * len(pts), n=6),
                                      coll, closed_u=True, cap_top=True, cap_bottom=True, mat=M['coat']))
    # ---- thin vertical cross-like emblem between shoulder blades -----------
    cross_pts = [back_pt(0.0, z, 0.008) for z in (1.300, 1.34, 1.38, 1.42, 1.462)]
    objs.append(obj_from_grid('CoatCrossV', tube_rows(cross_pts, [0.0032] * len(cross_pts), n=6),
                              coll, closed_u=True, cap_top=True, cap_bottom=True, mat=M['coat']))
    bar_pts = [back_pt(dx, 1.425, 0.008) for dx in (-0.14, -0.07, 0.0, 0.07, 0.14)]
    objs.append(obj_from_grid('CoatCrossH', tube_rows(bar_pts, [0.0032] * len(bar_pts), n=6),
                              coll, closed_u=True, cap_top=True, cap_bottom=True, mat=M['coat']))
    # curved seams down to the waist
    for sx in (1, -1):
        seam = [back_pt(sx * (0.30 + 0.16 * f), lerp(1.40, 1.11, f), 0.005) for f in [0, 0.25, 0.5, 0.75, 1.0]]
        objs.append(obj_from_grid(f'BackSeam{sx}', tube_rows(seam, [0.0024] * len(seam), n=6),
                                  coll, closed_u=True, cap_top=True, cap_bottom=True, mat=M['coat']))
    # ---- horizontal half-belt with two round metal buttons -----------------
    rows = []
    for z in (1.104, 1.118, 1.132, 1.144):
        row = [back_pt(lerp(-0.62, 0.62, j / 18), z, 0.008) for j in range(19)]
        rows.append(row)
    belt = obj_from_grid('HalfBelt', rows, coll, closed_u=False, mat=M['coat'])
    solidify(belt, 0.004, offset=-1.0, mat_offset=1, rim_offset=1, mat_lining=M['lining'])
    objs.append(belt)
    for dx in (-0.40, 0.40):
        c = back_pt(dx, 1.124, 0.016)
        objs.append(ellipsoid('BeltButton', c, (0.017, 0.006, 0.017), coll, M['gunmetal'], segs=16, rings=8))
        objs.append(torus('BeltButtonRing', c + Vector((0, 0.004, 0)), 0.013, 0.0022, Vector((0, 1, 0)), coll, M['gunmetal'], segs=16, tube_segs=6))
    # ---- centre vent: overlapping tail panel -------------------------------
    rows = []
    for i in range(12):
        z = lerp(1.10, 0.34, i / 11)
        row = []
        for j in range(5):
            dx = lerp(-0.055, 0.055, j / 4) * (1.0 + 0.6 * i / 11)
            row.append(skirt_back_pt(dx, z, 0.008))
        rows.append(row)
    vent = obj_from_grid('CoatVent', rows, coll, closed_u=False, mat=M['coat'])
    solidify(vent, 0.004, offset=-1.0, mat_offset=1, rim_offset=1, mat_lining=M['lining'])
    objs.append(vent)
    return [join(objs, 'CoatBackDetails', coll)]


# ---------------------------------------------------------------- necklace
def build_necklace(coll, M):
    objs = []
    pts = []
    for i in range(13):
        phi = lerp(-2.55, 2.55, i / 12)
        pts.append(Vector((0.054 * math.sin(phi), 0.016 - 0.058 * math.cos(phi), 1.492 - 0.040 * math.cos(phi))))
    objs.append(chain_links('NeckChain', pts, 0.0038, 0.0012, coll, M['silver'], step=0.0068))
    # cross pendant
    cx, cy, cz = 0.0, -0.088, 1.432
    objs.append(ellipsoid_box((cx, cy, cz), (0.0055, 0.0030, 0.0255), 'CrossV', coll, M['silver']))
    objs.append(ellipsoid_box((cx, cy, cz + 0.011), (0.0175, 0.0030, 0.0055), 'CrossH', coll, M['silver']))
    objs.append(ellipsoid('CrossGem', (cx, cy - 0.0035, cz), (0.0055, 0.0040, 0.0055), coll, M['gem'], segs=14, rings=8))
    objs.append(torus('CrossRing', (cx, 0.0, cz + 0.030), 0.007, 0.0018, Vector((1, 0, 0)), coll, M['silver'], segs=14, tube_segs=6))
    return objs
