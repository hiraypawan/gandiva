"""Realistic male head v2: stronger bone structure + shadows, asymmetric details,
shaped nostrils, realistic eyelids/waterline/fine lashes, card hair brows, modeled lips
with seam, saturated crimson iris."""
import bpy, math, random
from mathutils import Vector
from charlib import *
from geo_body import ellipsoid, dome_disc

TAU = math.tau
EYE_C = Vector((0.0315, -0.0692, 1.6755))     # left eyeball centre
R_BALL = 0.0124


def gauss(x, z, cx, cz, sx, sz):
    return math.exp(-(((x - cx) / sx) ** 2) - (((z - cz) / sz) ** 2))


def sculpt(x, z):
    """Facial sculpt displacement (dx, dy, dz) — stronger planes, soft natural asymmetry."""
    dx = dy = dz = 0.0
    sx = 1.0 if x >= 0 else -1.0
    ax = abs(x)
    # brow ridge: heavy low ridge; LEFT side sits a hair lower (natural asymmetry)
    cz_brow = 1.7095 - 0.0006 * sx
    w = gauss(ax, z, 0.031, cz_brow, 0.028, 0.0072)
    dy -= 0.0058 * w; dz += 0.0006 * w
    w = gauss(ax, z, 0.050, 1.7035 - 0.0004 * sx, 0.014, 0.0058)
    dy -= 0.0030 * w
    # glabella: only a hint of furrow (composed, not scowling)
    w = gauss(ax, z, 0.0, 1.7045, 0.0078, 0.0060)
    dy -= 0.0012 * w
    # recessed socket + shadowed hollow directly under the brow ridge
    w = gauss(ax, z, 0.0315, 1.6755, 0.0205, 0.0135)
    dy += 0.0100 * w
    w = gauss(ax, z, 0.0305, 1.7000, 0.0200, 0.0032)
    dy += 0.0034 * w
    # upper orbital rim / lid hood
    w = gauss(ax, z, 0.0315, 1.6938, 0.0210, 0.0040)
    dy -= 0.0040 * w
    # lower orbital rim / tear trough
    w = gauss(ax, z, 0.0315, 1.6580, 0.0195, 0.0048)
    dy -= 0.0024 * w
    # cheekbone (zygomatic): stronger projection
    w = gauss(ax, z, 0.0500, 1.6570, 0.0165, 0.0095)
    dx += 0.0064 * w * sx; dy -= 0.0048 * w
    # cheek hollow under the cheekbone
    w = gauss(ax, z, 0.0405, 1.6255, 0.0125, 0.0130)
    dy += 0.0054 * w; dx -= 0.0018 * w * sx
    # masseter / jaw plane
    w = gauss(ax, z, 0.0505, 1.6070, 0.0105, 0.0140)
    dy -= 0.0022 * w
    # jaw corner (gonial angle): sharper
    w = gauss(ax, z, 0.0605, 1.6215, 0.0120, 0.0110)
    dx += 0.0070 * w * sx; dy += 0.0020 * w
    # chin (forward, pointed) + mental tubercles + mentolabial sulcus (chin shadow)
    w = gauss(ax, z, 0.0, 1.5860, 0.0130, 0.0110)
    dy -= 0.0086 * w
    w = gauss(ax, z, 0.0115, 1.5890, 0.0062, 0.0062)
    dy -= 0.0050 * w
    w = gauss(ax, z, 0.0, 1.5972, 0.0115, 0.0046)
    dy += 0.0024 * w
    # philtrum groove and muzzle protrusion
    w = gauss(ax, z, 0.0, 1.6220, 0.0036, 0.0062)
    dy += 0.0020 * w
    w = gauss(ax, z, 0.0, 1.6090, 0.0190, 0.0075)
    dy -= 0.0024 * w
    # nose side recess (makes the nose read in 3D)
    w = gauss(ax, z, 0.0128, 1.6650, 0.0058, 0.0120)
    dy += 0.0028 * w
    # nasolabial fold
    w = gauss(ax, z, 0.0205, 1.6235, 0.0055, 0.0100)
    dy += 0.0022 * w
    # temple hollow (slightly deeper on the right)
    w = gauss(ax, z, 0.0620, 1.7220, 0.0130, 0.0160)
    dx -= (0.0036 + 0.0004 * sx) * w * sx
    # soft cheek-plate asymmetry
    dz += 0.0005 * sx * gauss(ax, z, 0.030, 1.648, 0.02, 0.02)
    return dx, dy, dz


PROFILE = [
    (1.5745, 0.0105, 0.0185, -0.0445, 1.65),
    (1.5870, 0.0245, 0.0390, -0.0270, 1.90),
    (1.6020, 0.0410, 0.0570, -0.0140, 2.35),
    (1.6180, 0.0530, 0.0700, -0.0055, 2.95),
    (1.6400, 0.0630, 0.0800, 0.0000, 2.95),
    (1.6600, 0.0690, 0.0855, 0.0020, 2.70),
    (1.6800, 0.0735, 0.0895, 0.0040, 2.55),
    (1.7000, 0.0745, 0.0905, 0.0060, 2.45),
    (1.7200, 0.0715, 0.0885, 0.0090, 2.35),
    (1.7450, 0.0655, 0.0835, 0.0130, 2.25),
    (1.7700, 0.0515, 0.0695, 0.0160, 2.15),
    (1.7880, 0.0335, 0.0475, 0.0180, 2.05),
    (1.7985, 0.0135, 0.0195, 0.0180, 2.00),
]


def prof_at(z):
    P = PROFILE
    if z <= P[0][0]:
        return P[0][1:]
    if z >= P[-1][0]:
        return P[-1][1:]
    for i in range(len(P) - 1):
        if P[i][0] <= z <= P[i + 1][0]:
            t = (z - P[i][0]) / (P[i + 1][0] - P[i][0])
            return tuple(P[i][k] + (P[i + 1][k] - P[i][k]) * t for k in (1, 2, 3, 4))
    return P[-1][1:]


def front_y(x, z, extra=0.0):
    rx, ry, cy, p = prof_at(z)
    sxr = max(-0.999, min(0.999, abs(x) / rx)) ** p
    sy = (1.0 - sxr) ** (1.0 / p)
    xc = min(abs(x), rx * 0.999)
    _, dy, _ = sculpt(xc, z)
    return cy - ry * sy + dy - extra


def build_head(coll, M):
    n = 60
    zs = []
    z = 1.5745
    while z < 1.7985:
        zs.append(z)
        z += 0.0062
    zs.append(1.7985)
    rows = []
    for z in zs:
        rx, ry, cy, p = prof_at(z)
        ring = ring_xy(z, rx, ry, 0, cy, n=n, p=p)
        out = []
        for pt in ring:
            dx, dy, dz = sculpt(pt.x, z)
            out.append(Vector((pt.x + dx, pt.y + dy, pt.z + dz)))
        rows.append(out)
    head = obj_from_grid('Head', rows, coll, closed_u=True, cap_top=True, cap_bottom=True, mat=M['skin'])
    # dark root shadow only on the hair-bearing cranium (no dark temple patches)
    head.data.materials.append(M['scalp'])
    for poly in head.data.polygons:
        c = poly.center
        if c.z > 1.742 or (c.z > 1.695 and c.y > 0.035 and abs(c.x) < 0.060):
            poly.material_index = 1
    subsurf(head, 1)
    return head


def build_ears(coll, M):
    """Ear with helix rim, concha bowl (skin-toned warm inner), tragus — nothing worn on the ears."""
    parts = []
    for sx in (1, -1):
        cx = 0.0742 * sx
        shell = ellipsoid(f'EarShell{sx}', (cx, 0.012, 1.668), (0.0072, 0.0150, 0.0250), coll, M['skin'], segs=14, rings=10)
        bowl = ellipsoid(f'EarBowl{sx}', (cx + 0.0042 * sx, 0.008, 1.666), (0.0046, 0.0085, 0.0135), coll, M['earinner'], segs=12, rings=8)
        helix_pts = [Vector((cx + 0.0035 * sx, 0.016 + 0.006 * math.cos(a), 1.666 + 0.024 * math.sin(a)))
                     for a in [0.3 + i * (2.4 / 7) for i in range(8)]]
        helix = obj_from_grid(f'EarHelix{sx}', tube_rows(helix_pts, [0.0026] * 8, n=6, up_hint=Vector((1, 0, 0))),
                              coll, closed_u=True, cap_top=True, cap_bottom=True, mat=M['skin'])
        tragus = ellipsoid(f'EarTragus{sx}', (cx - 0.0018 * sx, -0.0025, 1.6645), (0.0030, 0.0030, 0.0050), coll, M['skin'], segs=10, rings=6)
        antihelix = ellipsoid(f'EarAnti{sx}', (cx + 0.0030 * sx, 0.0135, 1.668), (0.0038, 0.0045, 0.0150), coll, M['skin'], segs=10, rings=6)
        parts += [shell, bowl, helix, tragus, antihelix]
    return join(parts, 'Ears', coll)


def build_nose(coll, M):
    np_ = [Vector((0, -0.0842, 1.6980)), Vector((0, -0.0880, 1.6820)), Vector((0, -0.0932, 1.6600)),
           Vector((0, -0.0985, 1.6440)), Vector((0, -0.0885, 1.6320))]
    nose = obj_from_grid('Nose', tube_rows(np_, [(0.0034, 0.0040), (0.0044, 0.0048), (0.0058, 0.0056),
                                                  (0.0086, 0.0068), (0.0074, 0.0048)],
                                           n=14, up_hint=Vector((1, 0, 0))),
                         coll, closed_u=True, cap_top=True, cap_bottom=True, mat=M['skin'])
    subsurf(nose, 1)
    parts = [nose]
    ridge_pts = [Vector((0, -0.0854, 1.6990)), Vector((0, -0.0892, 1.6850)), Vector((0, -0.0928, 1.6690)),
                 Vector((0, -0.0958, 1.6550))]
    parts.append(obj_from_grid('NoseBridge', tube_rows(ridge_pts, [0.0016, 0.0024, 0.0024, 0.0012], n=8,
                                                       up_hint=Vector((1, 0, 0))),
                               coll, closed_u=True, cap_top=True, cap_bottom=True, mat=M['skin']))
    # alar wings + realistic nostril openings (skin rim + recessed dark cavity) + columella
    from geo_cloth import torus
    from mathutils import Matrix
    for sx in (1, -1):
        parts.append(ellipsoid(f'Alar{sx}', (0.0102 * sx, -0.0894, 1.6378), (0.0060, 0.0076, 0.0058), coll, M['skin'], segs=14, rings=10))
        parts.append(ellipsoid(f'AlarBack{sx}', (0.0122 * sx, -0.0836, 1.6392), (0.0044, 0.0054, 0.0052), coll, M['skin'], segs=10, rings=8))
        c = Vector((0.0068 * sx, -0.0890, 1.6312))
        axis = Vector((0.22 * sx, -0.42, -0.88)).normalized()            # opening faces down/forward
        long_ax = Vector((-0.42 * sx, -0.90, 0.08))
        long_ax = (long_ax - axis * long_ax.dot(axis)).normalized()      # back-outer -> front-inner
        short_ax = axis.cross(long_ax).normalized()
        B = Matrix((long_ax, short_ax, axis)).transposed().to_4x4()
        S = Matrix.Diagonal((1.38, 0.80, 1.0, 1.0))
        Mx = Matrix.Translation(c) @ B @ S @ B.inverted() @ Matrix.Translation(-c)
        rim = torus(f'NostrilRim{sx}', c, 0.0029, 0.00105, axis, coll, M['skin'], segs=20, tube_segs=6)
        rim.data.transform(Mx); rim.data.update()
        parts.append(rim)
        cc = c + axis * 0.0012
        cav = ellipsoid(f'NostrilCav{sx}', cc, (0.0027, 0.0018, 0.0016), coll, M['nostril'], segs=12, rings=8)
        Mc = Matrix.Translation(cc) @ B @ S @ B.inverted() @ Matrix.Translation(-cc)
        cav.data.transform(Mc); cav.data.update()
        parts.append(cav)
    parts.append(ellipsoid('Columella', (0.0, -0.0898, 1.6342), (0.0026, 0.0046, 0.0042), coll, M['skin'], segs=10, rings=8))
    return join(parts, 'Nose', coll)


def build_lips(coll, M):
    """Modeled thin masculine lips, natural asymmetry, darker meeting seam, subtle groove texture."""
    objs = []
    HW = 0.0168
    NX = 17
    for upper in (True, False):
        rows = []
        for i in range(NX):
            s = -1.0 + 2.0 * i / (NX - 1)
            x = s * HW
            fade = max(0.0, 1.0 - abs(s) ** 2.2) ** 0.55
            ys = front_y(x, 1.6115, 0.0012)
            # natural asymmetry: left corner (s>0) sits a touch higher, right slightly off-centre
            asym = 0.0005 * s + 0.0003 * math.exp(-((s + 0.35) / 0.25) ** 2)
            if upper:
                bow = 1.0 - 0.45 * math.exp(-((x - 0.0006) / 0.0042) ** 2) + 0.35 * math.exp(-((abs(x) - 0.0075) / 0.0038) ** 2)
                zc = 1.6128 - 0.0042 * (abs(s) ** 2.4) - 0.0018 * (1.0 - bow) + asym
                hz = 0.0030 * fade * (0.80 + 0.20 * bow)
                ty = 0.0026 * fade
            else:
                zc = 1.6046 + 0.0038 * (abs(s) ** 2.2) + asym
                hz = 0.0040 * fade
                ty = 0.0033 * fade
            ring = []
            for j in range(12):
                a = TAU * j / 12
                cy_ = math.cos(a)
                sz_ = math.sin(a)
                y = ys - ty * (0.55 + 0.45 * cy_) if cy_ > 0 else ys - ty * 0.55 * (1.0 + 0.25 * cy_)
                ring.append(Vector((x, y, zc + hz * sz_)))
            rows.append(ring)
        lip = obj_from_grid(f"Lip{'Upper' if upper else 'Lower'}", rows, coll, closed_u=True,
                            cap_top=True, cap_bottom=True, mat=M['lips'])
        subsurf(lip, 1)
        objs.append(lip)
    # meeting seam: thin darker line where the lips press together
    seam_pts = []
    for i in range(13):
        s = -0.94 + 1.88 * i / 12
        x = s * HW
        z = 1.6086 + 0.0004 * s
        y = front_y(x, 1.609, 0.0031)
        seam_pts.append(Vector((x, y, z)))
    seam = obj_from_grid('LipSeam', tube_rows(seam_pts, [0.0007 + 0.0004 * (1 - abs(-0.94 + 1.88 * i / 12)) for i in range(13)], n=6),
                         coll, closed_u=True, cap_top=True, cap_bottom=True, mat=M['lipseam'])
    objs.append(seam)
    return join(objs, 'Lips', coll)


def build_eyes(coll, M):
    parts = []
    for side, sx in (('L', 1), ('R', -1)):
        cx, cy, cz = EYE_C.x * sx, EYE_C.y, EYE_C.z
        ball = ellipsoid(f'Sclera.{side}', (cx, cy, cz), (R_BALL, R_BALL, R_BALL), coll, M['sclera'], segs=24, rings=16)
        # larger iris (less white showing), saturated crimson
        iris = dome_disc(f'Iris.{side}', (cx, cy - R_BALL + 0.0011, cz), 0.0067, 0.0067, 0.0016, M['iris'], coll, segs=30, rings=6)
        cornea = dome_disc(f'Cornea.{side}', (cx, cy - R_BALL + 0.0001, cz), 0.0074, 0.0074, 0.0030, M['cornea'], coll, segs=26, rings=6)
        glint = ellipsoid(f'Glint.{side}', (cx - 0.0022, cy - R_BALL - 0.0004, cz + 0.0024), (0.0009, 0.0006, 0.0009),
                          coll, M['glint'], segs=8, rings=5)
        parts += [ball, iris, cornea, glint]
    return join(parts, 'EyeBalls', coll)


def _lid_rows(cx, cy, cz, sx, upper, R, z_from, z_to, amp, phi_range=(-72.0, 66.0), rows_n=6):
    rows = []
    n_s = 17
    for i in range(rows_n):
        f = i / (rows_n - 1)
        ring = []
        for k in range(n_s):
            s = k / (n_s - 1)
            phi = math.radians(phi_range[0] + (phi_range[1] - phi_range[0]) * s)
            dz_m = (z_from + (z_to - z_from) * s) + (amp if upper else -amp) * (math.sin(math.pi * s) ** 0.85)
            dz_m = max(-R * 0.92, min(R * 0.92, dz_m))
            eps_m = math.asin(dz_m / R)
            eps_top = 1.30 if upper else -1.25
            eps = eps_m + (eps_top - eps_m) * f
            if i == 0:
                r = R + 0.0003
            elif i == 1:
                r = R + 0.0022
            else:
                r = R + 0.0017 + 0.0009 * math.sin(f * math.pi)
            ring.append(Vector((cx + sx * r * math.cos(eps) * math.sin(phi),
                                cy - r * math.cos(eps) * math.cos(phi),
                                cz + r * math.sin(eps))))
        rows.append(ring)
    return rows


def build_eyelids(coll, M):
    objs = []
    for side, sx in (('L', 1), ('R', -1)):
        cx, cy, cz = EYE_C.x * sx, EYE_C.y, EYE_C.z
        # narrow sharp opening: upper peak +3.4mm, lower -2.6mm -> iris nearly fills it
        rows_u = _lid_rows(cx, cy, cz, sx, True, R_BALL, -0.0008, 0.0020, 0.0035)
        up = obj_from_grid(f'LidUpper.{side}', rows_u, coll, closed_u=False, mat=M['skin'])
        solidify(up, 0.0014, offset=-1.0)
        objs.append(up)
        rows_l = _lid_rows(cx, cy, cz, sx, False, R_BALL, -0.0009, 0.0016, 0.0026)
        lo = obj_from_grid(f'LidLower.{side}', rows_l, coll, closed_u=False, mat=M['skin'])
        solidify(lo, 0.0012, offset=-1.0)
        objs.append(lo)
        # wet lower waterline strip along the lid margin
        wl = []
        for k in range(11):
            s = 0.06 + 0.88 * k / 10
            phi = math.radians(-72 + 138 * s)
            dz = (-0.0009 + 0.0025 * s) - 0.0026 * (math.sin(math.pi * s) ** 0.85)
            eps = math.asin(max(-0.9, min(0.9, dz / R_BALL)))
            r = R_BALL + 0.0013
            wl.append(Vector((cx + sx * r * math.cos(eps) * math.sin(phi), cy - r * math.cos(eps) * math.cos(phi), cz + r * math.sin(eps))))
        objs.append(obj_from_grid(f'Waterline.{side}', tube_rows(wl, [0.00055] * len(wl), n=6,
                                                                up_hint=Vector((0, 0, 1))),
                                  coll, closed_u=True, cap_top=True, cap_bottom=True, mat=M['tear']))
        # tear duct at the inner corner
        tear = ellipsoid(f'TearDuct.{side}', (cx - sx * 0.0110, cy - 0.0032, cz - 0.0008), (0.0022, 0.0019, 0.0016),
                         coll, M['tear'], segs=10, rings=6)
        objs.append(tear)
    return join(objs, 'Eyelids', coll)


def build_lashes(coll, M):
    rnd = random.Random(5)
    parts = []
    for side, sx in (('L', 1), ('R', -1)):
        cx, cy, cz = EYE_C.x * sx, EYE_C.y, EYE_C.z
        # upper lashes: fine, numerous
        for k in range(38):
            s = 0.05 + 0.90 * (k + rnd.uniform(0.1, 0.9)) / 38
            phi = math.radians(-72 + 138 * s)
            dz = (-0.0008 + 0.0028 * s) + 0.0035 * (math.sin(math.pi * s) ** 0.85)
            eps = math.asin(max(-0.9, min(0.9, dz / R_BALL)))
            r = R_BALL + 0.0020
            root = Vector((cx + sx * r * math.cos(eps) * math.sin(phi), cy - r * math.cos(eps) * math.cos(phi), cz + r * math.sin(eps)))
            radial = Vector((sx * math.sin(phi), -math.cos(phi), math.sin(eps))).normalized()
            L = 0.0048 + 0.0022 * math.sin(math.pi * s) + rnd.uniform(-0.0007, 0.0007)
            d = (radial * 0.62 + Vector((sx * 0.26 * (s - 0.35), -0.28, 0.80 - 0.30 * s))).normalized()
            p1 = root + d * (L * 0.5)
            p2 = root + (d + Vector((sx * 0.14, 0.05, 0.32))).normalized() * L
            parts.append(obj_from_grid(f'LashU{k}.{side}',
                                       tube_rows([root, p1, p2], [0.00028, 0.00019, 0.00005], n=4, up_hint=Vector((0, 0, 1))),
                                       coll, closed_u=True, cap_top=True, cap_bottom=True, mat=M['browlash']))
        # lower lashes
        for k in range(18):
            s = 0.08 + 0.84 * (k + rnd.uniform(0.1, 0.9)) / 18
            phi = math.radians(-72 + 138 * s)
            dz = (-0.0009 + 0.0024 * s) - 0.0026 * (math.sin(math.pi * s) ** 0.85)
            eps = math.asin(max(-0.9, min(0.9, dz / R_BALL)))
            r = R_BALL + 0.0020
            root = Vector((cx + sx * r * math.cos(eps) * math.sin(phi), cy - r * math.cos(eps) * math.cos(phi), cz + r * math.sin(eps)))
            radial = Vector((sx * math.sin(phi), -math.cos(phi), math.sin(eps))).normalized()
            L = 0.0024 + rnd.uniform(-0.0004, 0.0005)
            d = (radial * 0.5 + Vector((sx * 0.12, -0.28, -0.82))).normalized()
            parts.append(obj_from_grid(f'LashL{k}.{side}',
                                       tube_rows([root, root + d * L], [0.00020, 0.00005], n=4, up_hint=Vector((0, 0, 1))),
                                       coll, closed_u=True, cap_top=True, cap_bottom=True, mat=M['browlash']))
    return join(parts, 'Lashes', coll)


def build_brows(coll, M):
    """Eyebrow cards: fine hair cards rooted in the brow ridge, medium thickness,
    following the ridge with only a slight furrow; left brow a hair lower."""
    rnd = random.Random(9)
    parts = []

    def path(sx, s):
        x = sx * lerp(0.0064, 0.0580, s)
        # slight furrow only (inner end slightly low), flatter sweep than before
        z = 1.6926 + 0.0108 * (s ** 0.9) - (0.0005 if sx > 0 else 0.0)
        return x, z

    def brow_card(root, d, length, width):
        tip = root + d * length
        mid = root + d * (length * 0.5) + Vector((0, -0.0007, 0.0002))
        side = d.cross(Vector((0, 0, 1)))
        if side.length < 1e-5:
            side = Vector((1, 0, 0))
        side.normalize()
        wid = side.cross(d).normalized() * 0.0 + side
        nrm = d.cross(side).normalized()
        w0 = width * 0.55
        verts = [root - side * w0, root + side * w0,
                 mid - side * w0 * 0.8 + nrm * 0.0005, mid + side * w0 * 0.8 + nrm * 0.0005,
                 tip]
        faces = [(0, 1, 3, 2), (2, 3, 4)]
        me = bpy.data.meshes.new('BrowCard')
        me.from_pydata([tuple(v) for v in verts], [], faces)
        me.update()
        uv = me.uv_layers.new(name='UVMap')
        comb = [(0, 0), (1, 0), (0, 0.5), (1, 0.5), (0.5, 1)]
        for poly in me.polygons:
            for li in poly.loop_indices:
                vi = me.loops[li].vertex_index
                uv.data[li].uv = comb[vi]
        ob = bpy.data.objects.new('BrowCard', me)
        coll.objects.link(ob)
        me.materials.append(M['browcard'])
        for p in me.polygons:
            p.use_smooth = True
        return ob

    for sx in (1, -1):
        n = 130
        for k in range(n):
            s = (k + rnd.random()) / n
            x, z = path(sx, s)
            half = 0.0028 * (1.0 - 0.58 * s)
            c = rnd.uniform(-1.0, 1.0) * half
            zz = z + c
            y = front_y(x, zz, 0.0007)
            root = Vector((x, y + rnd.uniform(0.0, 0.0006), zz))
            ang_up = 0.72 - 1.30 * s + 0.35 * (c / max(half, 1e-4))
            d = Vector((sx * (0.55 + 0.35 * s), -0.26, ang_up)).normalized()
            L = (0.0072 + 0.0032 * rnd.random()) * (1.0 - 0.30 * s)
            parts.append(brow_card(root, d, L, 0.0009 + 0.0004 * rnd.random()))
    return join(parts, 'Brows', coll)


def build_face(coll, M):
    objs = {}
    objs['head'] = build_head(coll, M)
    objs['ears'] = build_ears(coll, M)
    objs['nose'] = build_nose(coll, M)
    objs['lips'] = build_lips(coll, M)
    objs['eyes'] = build_eyes(coll, M)
    objs['eyelids'] = build_eyelids(coll, M)
    objs['lashes'] = build_lashes(coll, M)
    objs['brows'] = build_brows(coll, M)
    return objs
