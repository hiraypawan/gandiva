"""Body, head, face details, skin limbs."""
import bpy, math
from mathutils import Vector
from charlib import *
import dims as D


def ellipsoid(name, c, r, coll, mat, segs=18, rings=12, merge=1e-4):
    rows = []
    for i in range(rings + 1):
        th = math.pi * i / rings
        cz = math.cos(th); rr = math.sin(th)
        ring = [Vector((c[0] + r[0] * rr * math.cos(TAU * j / segs),
                        c[1] + r[1] * rr * math.sin(TAU * j / segs),
                        c[2] + r[2] * cz)) for j in range(segs)]
        rows.append(ring)
    return obj_from_grid(name, rows, coll, closed_u=True, mat=mat, smooth=True, merge=merge)


def dome_disc(name, center, rx, rz, y_bulge, mat, coll, segs=28, rings=6):
    """Disc in XZ plane (facing -Y) with slight forward bulge + planar UVs."""
    rows = []
    for k in range(rings + 1):
        f = 1.0 - k / rings
        rr = max(0.0004, f)
        y = center[1] - y_bulge * (1 - f * f)
        ring = [Vector((center[0] + rx * rr * math.cos(TAU * j / segs), y,
                        center[2] + rz * rr * math.sin(TAU * j / segs))) for j in range(segs)]
        rows.append(ring)
    ob = obj_from_grid(name, rows, coll, closed_u=True, mat=mat, smooth=True, merge=1e-4)
    me = ob.data
    uv = me.uv_layers.new(name='UVMap')
    for poly in me.polygons:
        for li in poly.loop_indices:
            co = me.vertices[me.loops[li].vertex_index].co
            uv.data[li].uv = ((co.x - center[0]) / (2.0 * rx) + 0.5, (co.z - center[2]) / (2.0 * rz) + 0.5)
    return ob


def build_torso(coll, M):
    rows = [ring_xy(z, rx, ry, 0, cy, n=28, p=2.5) for (z, rx, ry, cy) in D.TORSO_PROFILE]
    ob = obj_from_grid('Torso', rows, coll, closed_u=True, cap_top=True, cap_bottom=True, mat=M['skin'])
    subsurf(ob, 1)
    return ob


def build_head(coll, M):
    objs = {}
    # (z, rx, ry, cy, superellipse power) - slim oval, sharp jaw angle, pointed chin
    prof = [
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
    rows = [ring_xy(z, rx, ry, 0, cy, n=32, p=pp) for (z, rx, ry, cy, pp) in prof]
    head = obj_from_grid('Head', rows, coll, closed_u=True, cap_top=True, cap_bottom=True, mat=M['skin'])
    subsurf(head, 1)
    objs['head'] = head

    # straight narrow nose with a defined bridge
    nose_pts = [Vector((0, -0.0842, 1.6970)), Vector((0, -0.0880, 1.6800)), Vector((0, -0.0930, 1.6580)),
                Vector((0, -0.0975, 1.6420)), Vector((0, -0.0880, 1.6325))]
    nose = obj_from_grid('Nose', tube_rows(nose_pts, [(0.0036, 0.0040), (0.0046, 0.0046), (0.0062, 0.0054),
                                                     (0.0086, 0.0068), (0.0066, 0.0046)],
                                           n=12, up_hint=Vector((1, 0, 0))),
                         coll, closed_u=True, cap_top=True, cap_bottom=True, mat=M['skin'])
    subsurf(nose, 1)
    objs['nose'] = nose
    # bridge ridge line (catches the light, defines the bridge)
    ridge_pts = [Vector((0, -0.0856, 1.6980)), Vector((0, -0.0892, 1.6840)), Vector((0, -0.0924, 1.6680)),
                 Vector((0, -0.0950, 1.6540))]
    ridge = obj_from_grid('NoseBridge', tube_rows(ridge_pts, [0.0018, 0.0026, 0.0026, 0.0014], n=8,
                                                  up_hint=Vector((1, 0, 0))),
                          coll, closed_u=True, cap_top=True, cap_bottom=True, mat=M['skin'])

    # ears (mostly hidden by the side locks)
    ear = ellipsoid('Ear.L', (0.0745, 0.012, 1.668), (0.0072, 0.0150, 0.0250), coll, M['skin'], segs=12, rings=8)
    ear_r = mirror_object(ear, 'Ear.R', coll)
    objs['ears'] = join([ear, ear_r], 'Ears', coll)

    # ---- eyes: narrow, sharp almond; dark lash line + upper lid crease ----
    face_parts = []
    for side, sx in (('L', 1), ('R', -1)):
        ec = (0.0325 * sx, -0.0700, 1.6745)
        ball = ellipsoid(f'EyeBall.{side}', ec, (0.0168, 0.0102, 0.0106), coll, M['sclera'], segs=18, rings=10)
        iris = dome_disc(f'Iris.{side}', (0.0325 * sx, -0.0812, 1.6745), 0.0104, 0.0104, 0.0022, M['iris'], coll)
        glint = ellipsoid(f'EyeGlint.{side}', (0.0325 * sx - 0.0040, -0.0838, 1.6786), (0.0019, 0.0011, 0.0019),
                          coll, M['glint'], segs=10, rings=6)
        # upper lash line with an outer wing
        lash_pts = [Vector((0.0108 * sx, -0.0838, 1.6678)), Vector((0.0200 * sx, -0.0862, 1.6790)),
                    Vector((0.0325 * sx, -0.0864, 1.6842)), Vector((0.0455 * sx, -0.0842, 1.6825)),
                    Vector((0.0572 * sx, -0.0782, 1.6908))]
        lash = obj_from_grid(f'Lash.{side}', tube_rows(lash_pts, [0.0018, 0.0034, 0.0038, 0.0030, 0.0009],
                                                       n=8, up_hint=Vector((0, 1, 0))),
                             coll, closed_u=True, cap_top=True, cap_bottom=True, mat=M['line'])
        # upper lid crease
        crease_pts = [Vector((0.0135 * sx, -0.0832, 1.6866)), Vector((0.0325 * sx, -0.0860, 1.6928)),
                      Vector((0.0505 * sx, -0.0818, 1.6902))]
        crease = obj_from_grid(f'LidCrease.{side}', tube_rows(crease_pts, [0.0009, 0.0014, 0.0008], n=6,
                                                              up_hint=Vector((0, 1, 0))),
                               coll, closed_u=True, cap_top=True, cap_bottom=True, mat=M['crease'])
        # lower lash (thin)
        low_pts = [Vector((0.0135 * sx, -0.0836, 1.6660)), Vector((0.0325 * sx, -0.0856, 1.6632)),
                   Vector((0.0480 * sx, -0.0824, 1.6682))]
        lowlash = obj_from_grid(f'LashLow.{side}', tube_rows(low_pts, [0.0011, 0.0014, 0.0009], n=6,
                                                             up_hint=Vector((0, 1, 0))),
                                coll, closed_u=True, cap_top=True, cap_bottom=True, mat=M['line'])
        # thick dark brow, set low, furrowed (inner end lower)
        brow_pts = [Vector((0.0070 * sx, -0.0848, 1.6888)), Vector((0.0225 * sx, -0.0880, 1.6936)),
                    Vector((0.0420 * sx, -0.0866, 1.7005)), Vector((0.0600 * sx, -0.0802, 1.7042))]
        brow = obj_from_grid(f'Brow.{side}', tube_rows(brow_pts, [0.0050, 0.0046, 0.0034, 0.0010], n=8,
                                                       up_hint=Vector((0, 1, 0))),
                             coll, closed_u=True, cap_top=True, cap_bottom=True, mat=M['line'])
        # soft shadow under the eye
        shade = ellipsoid(f'UnderEye.{side}', (0.0325 * sx, -0.0798, 1.6492), (0.0130, 0.0017, 0.0042),
                          coll, M['undereye'], segs=14, rings=6)
        face_parts += [ball, iris, glint, lash, crease, lowlash, brow, shade]

    # mouth: thin, closed, slight tension (corners just barely down)
    mouth_pts = [Vector((-0.0165, -0.0800, 1.6090)), Vector((-0.0065, -0.0830, 1.6100)),
                 Vector((0.0065, -0.0830, 1.6100)), Vector((0.0165, -0.0800, 1.6090))]
    mouth = obj_from_grid('Mouth', tube_rows(mouth_pts, [0.0011, 0.0018, 0.0018, 0.0011], n=8,
                                             up_hint=Vector((0, 1, 0))),
                          coll, closed_u=True, cap_top=True, cap_bottom=True, mat=M['line'])
    face_parts.append(mouth)
    fd = join(face_parts, 'FaceDetails', coll)
    objs['face_details'] = fd
    objs['nose_bridge'] = ridge
    return objs


def build_limbs_skin(coll, M):
    # LEFT arm (skin, mostly hidden under sleeves + gloves)
    sh = Vector(D.SHOULDER_L); el = Vector(D.ELBOW_L); wr = Vector(D.WRIST_L)
    pts = [sh, sh.lerp(el, 0.5), el, el.lerp(wr, 0.5), wr]
    arm = obj_from_grid('ArmSkin.L', tube_rows(pts, [(0.052, 0.055), (0.045, 0.048), (0.037, 0.039),
                                                     (0.039, 0.039), (0.028, 0.030)], n=14),
                        coll, closed_u=True, cap_top=True, cap_bottom=True, mat=M['skin'])
    subsurf(arm, 1)
    arm_r = mirror_object(arm, 'ArmSkin.R', coll)

    # LEFT leg (skin)
    hp = Vector(D.HIP_L); kn = Vector(D.KNEE_L); an = Vector(D.ANKLE_L)
    pts_l = [hp + Vector((0, 0, 0.02)), hp, hp.lerp(kn, 0.45), kn, kn.lerp(an, 0.45), an]
    leg = obj_from_grid('LegSkin.L', tube_rows(pts_l, [(0.080, 0.088), (0.082, 0.090), (0.068, 0.074),
                                                       (0.052, 0.058), (0.056, 0.060), (0.035, 0.038)], n=16),
                        coll, closed_u=True, cap_top=True, cap_bottom=True, mat=M['skin'])
    subsurf(leg, 1)
    leg_r = mirror_object(leg, 'LegSkin.R', coll)
    return {'arms': join([arm, arm_r], 'ArmsSkin', coll), 'legs': join([leg, leg_r], 'LegsSkin', coll)}
