"""FACS facial rig for the imported head (geometry untouched).

 * deform bones: LID_UP/LID_LOW, BROW_IN/BROW_OUT, CHEEK, SNARL, JAW, LIP_C, LIP_PRESS
 * controls:      EYE.L/R (damped-track the EYE_LOOK target), EYE_LOOK (gaze point),
 *                LID_FOLLOW_UP/LOW (driver-driven lazy eye-lid follow, added on top of the deform bones)
 * weights on the Head mesh: smooth neck blend + region weights
 * corrective shape keys (driven from the bone rotations) + named EXPR_* preset shape keys
"""
import bpy, math, json
import numpy as np
from mathutils import Vector
from animlib import rot_world, move_world, reset_pose, finish_action, set_ik_fk, action_fcurves

EZ, EY, EX = 1.6755, -0.0692, 0.0337
LOOK_D = 1.12                                  # look-at target distance in front of the eye plane
LOOK_Y = EY - 0.0085 - LOOK_D

FACEGROUPS = ['LID_UP.L', 'LID_UP.R', 'LID_LOW.L', 'LID_LOW.R', 'BROW_IN.L', 'BROW_IN.R', 'BROW_OUT.L',
              'BROW_OUT.R', 'CHEEK.L', 'CHEEK.R', 'SNARL', 'JAW', 'LIP_C.L', 'LIP_C.R', 'LIP_PRESS']
CONTROLS = ['EYE.L', 'EYE.R', 'EYE_LOOK', 'LID_FOLLOW_UP.L', 'LID_FOLLOW_UP.R', 'LID_FOLLOW_LOW.L', 'LID_FOLLOW_LOW.R']
FACE_PREFIX = ('EYE.', 'EYE_LOOK', 'LID_', 'BROW_', 'CHEEK.', 'SNARL', 'JAW', 'LIP_')


def cl(v, a=0.0, b=1.5):
    return max(a, min(b, float(v)))


def ss(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


# ============================================================ bones & constraints
def build_face_bones(rig):
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='EDIT')
    eb = rig.data.edit_bones
    for b in list(eb):
        if b.name.startswith(FACE_PREFIX):
            eb.remove(b)
    head = eb['DEF-spine.006']

    def mk(name, h, t, parent=head, deform=True):
        b = eb.new(name)
        b.head = Vector(h)
        b.tail = Vector(t)
        b.parent = parent
        b.use_connect = False
        b.use_deform = deform
        return b

    for sx, s in ((1, 'L'), (-1, 'R')):
        mk(f'EYE.{s}', (EX * sx, EY, EZ), (EX * sx, EY - 0.020, EZ), deform=False)
        mk(f'LID_UP.{s}', (EX * sx, EY, EZ), (EX * sx, EY + 0.001, EZ + 0.014))
        mk(f'LID_LOW.{s}', (EX * sx, EY, EZ), (EX * sx, EY + 0.001, EZ - 0.012))
        mk(f'LID_FOLLOW_UP.{s}', (EX * sx, EY, EZ), (EX * sx, EY + 0.001, EZ + 0.014), deform=False)
        mk(f'LID_FOLLOW_LOW.{s}', (EX * sx, EY, EZ), (EX * sx, EY + 0.001, EZ - 0.012), deform=False)
        mk(f'BROW_IN.{s}', (0.0100 * sx, -0.0860, 1.6955), (0.0210 * sx, -0.0875, 1.7010))
        mk(f'BROW_OUT.{s}', (0.0400 * sx, -0.0810, 1.7025), (0.0600 * sx, -0.0760, 1.6960))
        mk(f'CHEEK.{s}', (0.0360 * sx, -0.0800, 1.6480), (0.0480 * sx, -0.0750, 1.6650))
        mk(f'LIP_C.{s}', (0.0160 * sx, -0.0900, 1.5960), (0.0280 * sx, -0.0840, 1.5960))
    mk('SNARL', (0.0, -0.0850, 1.6200), (0.0, -0.0980, 1.6070))
    mk('JAW', (0.0, 0.0120, 1.6640), (0.0, -0.0640, 1.5560))
    mk('LIP_PRESS', (0.0, -0.0960, 1.5970), (0.0, -0.1100, 1.5970), deform=False)
    mk('EYE_LOOK', (0.0, LOOK_Y, EZ), (0.0, LOOK_Y - 0.06, EZ), deform=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    # helper bones must be in euler mode so the drivers write rotation_euler[0]
    for nm in ('LID_FOLLOW_UP.L', 'LID_FOLLOW_UP.R', 'LID_FOLLOW_LOW.L', 'LID_FOLLOW_LOW.R'):
        rig.pose.bones[nm].rotation_mode = 'XYZ'
    _build_face_constraints(rig)


def _build_face_constraints(rig):
    for pbn in rig.pose.bones:
        for c in list(pbn.constraints):
            if c.name.startswith('FAC_'):
                pbn.constraints.remove(c)
    # eyes damped-track the look-at point
    for s in ('L', 'R'):
        pb = rig.pose.bones[f'EYE.{s}']
        c = pb.constraints.new('DAMPED_TRACK')
        c.name = 'FAC_LookAt'
        c.target = rig
        c.subtarget = 'EYE_LOOK'
        c.track_axis = 'TRACK_Y'
        c.influence = 1.0
    # lazy lid follow: deform lid bones ADD a world-X rotation computed by the driven helper bones
    for s in ('L', 'R'):
        for lid, helper in ((f'LID_UP.{s}', f'LID_FOLLOW_UP.{s}'), (f'LID_LOW.{s}', f'LID_FOLLOW_LOW.{s}')):
            pb = rig.pose.bones[lid]
            c = pb.constraints.new('COPY_ROTATION')
            c.name = 'FAC_LidFollow'
            c.target = rig
            c.subtarget = helper
            # LOCAL spaces: the helper's driver value is its rest-relative rotation, so
            # ADD stacks a clean delta on top of the lid's own blink animation.
            # WORLD space ADD would double the bones' rest orientation and shut the lids
            # even at rest pose.
            c.target_space = 'LOCAL'
            c.owner_space = 'LOCAL'
            c.mix_mode = 'ADD'
            c.use_x = True; c.use_y = False; c.use_z = False
            c.influence = 1.0
    # driver bones: gaze pitch (EYE_LOOK world z) -> lid follow rotations (radians)
    for s in ('L', 'R'):
        for helper, coef in ((f'LID_FOLLOW_UP.{s}', -0.35 / LOOK_D), (f'LID_FOLLOW_LOW.{s}', -0.22 / LOOK_D)):
            pb = rig.pose.bones[helper]
            pb.driver_remove('rotation_euler', 0)
            fc = pb.driver_add('rotation_euler', 0)
            d = fc.driver
            d.type = 'SCRIPTED'
            v = d.variables.new()
            v.name = 'lz'
            v.type = 'TRANSFORMS'
            tg = v.targets[0]
            tg.id = rig
            tg.bone_target = 'EYE_LOOK'
            tg.transform_type = 'LOC_Z'
            tg.transform_space = 'WORLD_SPACE'   # world Z of the look target; TRANSFORM_SPACE
                                                # returned the bone-local offset (constant ~30 deg)
                                                # and sealed the lids in every action
            d.expression = '%.5f * (lz - %.4f)' % (coef, EZ)


# ============================================================ weights
def _arr(P):
    x = P[:, 0]; y = P[:, 1]; z = P[:, 2]
    return x, y, z, np.abs(x), np.sign(x)


def bind_face_weights(rig):
    """Head: explicit smooth neck blend + FACS region weights. Eyeballs/Brows/Lashes: rigid to their controls."""
    ob = bpy.data.objects.get('Head')
    if ob:
        me = ob.data
        n = len(me.vertices)
        P = np.empty((n, 3), dtype=np.float64); me.vertices.foreach_get('co', P.reshape(-1))
        x, y, z, ax, sx = _arr(P)

        def sp(v, a, b):
            t = np.clip((v - a) / (b - a), 0.0, 1.0)
            return t * t * (3 - 2 * t)

        # ---- neck / head base blend (explicit, smooth) ----
        zb = 1.520 + 0.040 * np.clip((y - 0.000) / 0.060, 0.0, 1.0)
        hb = sp(z, zb - 0.030, zb + 0.030)
        u = sp(z, 1.400, 1.500)
        W = {'DEF-spine.006': hb, 'DEF-spine.005': (1 - hb) * u, 'DEF-spine.004': (1 - hb) * (1 - u)}

        # ---- FACS regions (front of the face only) ----
        front = (y < -0.042).astype(np.float64)
        Yf = (y < -0.045).astype(np.float64)

        def g2(cx, cz, sxx, szz):
            return np.exp(-0.5 * (((ax - cx) / sxx) ** 2 + ((z - cz) / szz) ** 2))

        dxe = (ax - EX) / 0.0165; dze = (z - EZ) / 0.0135
        re = np.sqrt(dxe * dxe + dze * dze)
        lid = sp(1.0, 0.42, re) * 0.92 * Yf

        def sided(base, arr):
            W[base + '.L'] = np.where(x > 0, arr, 0.0)
            W[base + '.R'] = np.where(x <= 0, arr, 0.0)

        W['LID_UP.L'] = np.where(x > 0, np.where(z >= EZ, lid, 0.0), 0.0)
        W['LID_UP.R'] = np.where(x <= 0, np.where(z >= EZ, lid, 0.0), 0.0)
        W['LID_LOW.L'] = np.where(x > 0, np.where(z < EZ, lid * 0.95, 0.0), 0.0)
        W['LID_LOW.R'] = np.where(x <= 0, np.where(z < EZ, lid * 0.95, 0.0), 0.0)
        sided('BROW_IN', g2(0.0155, 1.6972, 0.0085, 0.0072) * front * 0.88)
        sided('BROW_OUT', g2(0.0500, 1.7020, 0.0160, 0.0070) * front * 0.86)
        sided('CHEEK', g2(0.0400, 1.6510, 0.0140, 0.0085) * front * 0.82)
        W['SNARL'] = np.maximum(g2(0.0, 1.6085, 0.016, 0.0055), g2(0.0170, 1.6265, 0.0060, 0.0055) * 0.9) * front * 0.86
        rl = np.sqrt((x / 0.021) ** 2 + ((z - 1.5970) / 0.0115) ** 2)
        W['LIP_PRESS'] = sp(1.0, 0.35, rl) * front * 0.62
        sided('LIP_C', np.exp(-0.5 * (((ax - 0.0260) / 0.0090) ** 2 + ((z - 1.5955) / 0.0065) ** 2)) * front * 0.62)
        wx = sp(ax, 0.050, 0.020)                       # 1 inside 0.020 -> 0 at 0.050
        wz = sp(z, 1.5985, 1.5660)                      # 1 at/below 1.566 -> 0 at 1.5985
        W['JAW'] = wx * wz * 0.84 * (y < -0.030)

        # normalise the facial weights (keep some head weight so skin stays anchored)
        facs = [k for k in W if k in FACEGROUPS]
        tot = np.zeros(n)
        for k in facs:
            tot += W[k]
        sc = np.minimum(1.0, 0.93 / np.maximum(tot, 1e-6))
        for k in facs:
            W[k] = W[k] * sc
        tot = tot * sc
        # neck/head share the remaining weight
        for k in ('DEF-spine.006', 'DEF-spine.005', 'DEF-spine.004'):
            W[k] = W[k] * (1.0 - tot)

        for g in list(ob.vertex_groups):
            ob.vertex_groups.remove(g)
        for bone, arr in W.items():
            if bone == 'DEF-spine.004':
                idx = np.nonzero(arr > 0.004)[0]
            else:
                idx = np.nonzero(arr > 0.004)[0]
            if len(idx) == 0:
                continue
            vg = ob.vertex_groups.new(name=bone)
            q = np.round(arr[idx], 3)
            for val in np.unique(q):
                sel = idx[q == val]
                vg.add([int(i) for i in sel], float(val), 'REPLACE')

    # ---- eyeballs -> EYE bones by side ----
    ob = bpy.data.objects.get('EyeBalls')
    if ob:
        for g in list(ob.vertex_groups):
            ob.vertex_groups.remove(g)
        L = [v.index for v in ob.data.vertices if v.co.x > 0]
        R = [v.index for v in ob.data.vertices if v.co.x <= 0]
        ob.vertex_groups.new(name='EYE.L').add(L, 1.0, 'REPLACE')
        ob.vertex_groups.new(name='EYE.R').add(R, 1.0, 'REPLACE')
    # ---- brow hair cards -> BROW_IN / BROW_OUT by x ----
    ob = bpy.data.objects.get('Brows')
    if ob:
        for g in list(ob.vertex_groups):
            ob.vertex_groups.remove(g)
        grp = {k: ob.vertex_groups.new(name=k) for k in ('BROW_IN.L', 'BROW_IN.R', 'BROW_OUT.L', 'BROW_OUT.R')}
        for v in ob.data.vertices:
            s = 'L' if v.co.x > 0 else 'R'
            grp['BROW_IN.' + s if abs(v.co.x) < 0.030 else 'BROW_OUT.' + s].add([v.index], 1.0, 'REPLACE')
    # ---- lashes -> LID_UP ----
    ob = bpy.data.objects.get('Lashes')
    if ob:
        for g in list(ob.vertex_groups):
            ob.vertex_groups.remove(g)
        L = [v.index for v in ob.data.vertices if v.co.x > 0]
        R = [v.index for v in ob.data.vertices if v.co.x <= 0]
        ob.vertex_groups.new(name='LID_UP.L').add(L, 1.0, 'REPLACE')
        ob.vertex_groups.new(name='LID_UP.R').add(R, 1.0, 'REPLACE')


# ============================================================ FACS pose application
DEFAULT = dict(blink_L=0.0, blink_R=0.0, squint=0.0, brow_in_up=0.0, brow_out_up=0.0, furrow=0.0, cheek=0.0,
               snarl=0.0, jaw=0.0, pull_L=0.0, pull_R=0.0, smirk=0.0, press=0.0, stretch=0.0, gaze_yaw=0.0, gaze_pitch=0.0)

LID_UP_MAX = 38.0      # deg : full blink
LID_LOW_MAX = 14.0     # deg : full lower-lid raise
BROW_IN_UP = 0.0040
BROW_OUT_UP = 0.0036
FURROW_IN = 0.0022
FURROW_DN = 0.0016
CHEEK_UP = 0.0024
SNARL_MAX = 20.0       # deg
JAW_MAX = 12.0         # deg
LIP_PULL_MAX = 10.0    # deg
LIP_STRETCH_MAX = 8.0  # deg
LIP_PRESS = 0.0022


def reset_face_pose(rig):
    for b in rig.pose.bones:
        if b.name in FACEGROUPS or b.name in CONTROLS:
            b.location = (0, 0, 0)
            b.rotation_quaternion = (1, 0, 0, 0)
            b.rotation_euler = (0, 0, 0)


def apply_facs(rig, p, frame=None):
    g = lambda k: float(p.get(k, DEFAULT[k]))
    sq = cl(g('squint'))
    for sx, s in ((1, 'L'), (-1, 'R')):
        bl = cl(g('blink_' + s))
        rot_world(rig, f'LID_UP.{s}', rx=LID_UP_MAX * bl, frame=frame)
        rot_world(rig, f'LID_LOW.{s}', rx=-LID_LOW_MAX * sq, frame=frame)
        fu = g('furrow')
        move_world(rig, f'BROW_IN.{s}', dx=-sx * FURROW_IN * fu + sx * 0.0003 * g('brow_in_up'),
                   dy=-0.0009 * fu, dz=BROW_IN_UP * g('brow_in_up') - FURROW_DN * fu, frame=frame)
        move_world(rig, f'BROW_OUT.{s}', dx=sx * 0.0004 * g('brow_out_up'), dy=0.0,
                   dz=BROW_OUT_UP * g('brow_out_up') - 0.0006 * fu, frame=frame)
        ch = g('cheek')
        move_world(rig, f'CHEEK.{s}', dx=-sx * 0.0005 * ch, dy=-0.0006 * ch, dz=CHEEK_UP * ch, frame=frame)
        pull = g('pull_' + s)
        sm = g('smirk')                      # asymmetric corner pull: left corner up, right corner slightly down
        pull += (0.80 * sm if s == 'L' else -0.25 * sm)
        rot_world(rig, f'LIP_C.{s}', ry=-sx * LIP_PULL_MAX * pull, rz=sx * LIP_STRETCH_MAX * g('stretch'), frame=frame)
    rot_world(rig, 'SNARL', rx=-SNARL_MAX * g('snarl'), frame=frame)
    rot_world(rig, 'JAW', rx=JAW_MAX * g('jaw'), frame=frame)
    move_world(rig, 'LIP_PRESS', dy=LIP_PRESS * g('press'), frame=frame)
    move_world(rig, 'EYE_LOOK', dx=math.tan(math.radians(g('gaze_yaw'))) * LOOK_D, dy=0.0,
               dz=math.tan(math.radians(g('gaze_pitch'))) * LOOK_D, frame=frame)


# ============================================================ corrective shape keys
def _eval_key(ob, name):
    dg = bpy.context.evaluated_depsgraph_get()
    ev = ob.evaluated_get(dg)
    try:
        return float(ev.data.shape_keys.key_blocks[name].value)
    except Exception:
        return float(ob.data.shape_keys.key_blocks[name].value)


def build_correctives(rig):
    ob = bpy.data.objects.get('Head')
    if ob is None:
        return {}
    if ob.data.shape_keys:
        ob.shape_key_clear()
    n = len(ob.data.vertices)
    P = np.empty((n, 3), dtype=np.float64); ob.data.vertices.foreach_get('co', P.reshape(-1))
    x, y, z, ax, sx = _arr(P)
    front = (y < -0.040).astype(np.float64) * 1.0
    bpy.context.view_layer.objects.active = ob
    ob.shape_key_add(name='Basis')
    keys = {}

    def add(name, dx, dy, dz):
        kb = ob.shape_key_add(name=name)
        co = P.copy(); co[:, 0] += dx; co[:, 1] += dy; co[:, 2] += dz
        kb.data.foreach_set('co', co.ravel())
        kb.value = 0.0
        keys[name] = kb
        return kb

    for s, sv in (('L', 1), ('R', -1)):
        dxe = x - sv * EX; dze = z - EZ
        bulge = np.exp(-0.5 * ((dxe / 0.0080) ** 2 + ((z - (EZ + 0.0048)) / 0.0058) ** 2)) * (y < -0.045)
        g_in = np.exp(-0.5 * (((x - sv * (EX - 0.0100)) / 0.0045) ** 2 + ((z - (EZ - 0.0004)) / 0.0034) ** 2))
        g_out = np.exp(-0.5 * (((x - sv * (EX + 0.0116)) / 0.0046) ** 2 + ((z - (EZ + 0.0008)) / 0.0034) ** 2))
        add(f'Cor_Blink.{s}', -sv * 0.00055 * g_in + sv * 0.00040 * g_out, -0.0012 * bulge + 0.00045 * g_in + 0.00045 * g_out,
            np.zeros(n))
        gl = np.exp(-0.5 * ((dxe / 0.0095) ** 2 + ((z - (EZ - 0.0078)) / 0.0036) ** 2)) * (y < -0.045)
        gc = np.exp(-0.5 * ((dxe / 0.0115) ** 2 + ((z - (EZ - 0.0132)) / 0.0042) ** 2)) * (y < -0.045)
        add(f'Cor_Squint.{s}', np.zeros(n), -0.0007 * gl + 0.0006 * gc, 0.0005 * gl)
        side = ((x > 0) if sv > 0 else (x <= 0)).astype(np.float64)
        gcor = np.exp(-0.5 * (((ax - 0.0260) / 0.0090) ** 2 + ((z - 1.5955) / 0.0065) ** 2)) * side
        add(f'Cor_LipPull.{s}', sv * 0.0006 * gcor, -0.0004 * gcor, 0.0007 * gcor)
    g = np.exp(-0.5 * ((z - 1.5835) / 0.0080) ** 2) * np.exp(-0.5 * (x / 0.019) ** 2) * (y < -0.040)
    add('Cor_JawOpen', np.zeros(n), -0.0006 * g, 0.0015 * g)
    g1 = np.exp(-0.5 * (((ax - 0.0185) / 0.0058) ** 2 + ((z - 1.6175) / 0.0078) ** 2)) * front
    g2 = np.exp(-0.5 * ((x / 0.0062) ** 2 + ((z - 1.6125) / 0.0040) ** 2)) * front
    add('Cor_Snarl', sx * 0.0007 * g1, -0.0005 * g1 - 0.0004 * g2, 0.0004 * g1 + 0.0005 * g2)
    ge = np.exp(-0.5 * ((x / 0.024) ** 2 + ((z - 1.5970) / 0.0125) ** 2)) * front
    gm = np.exp(-0.5 * ((x / 0.020) ** 2 + ((z - 1.5970) / 0.0034) ** 2)) * front
    add('Cor_LipPress', np.sign(x) * 0.0006 * (ax / 0.024) * ge, -0.0005 * gm, np.zeros(n))
    gch = np.exp(-0.5 * (((ax - 0.040) / 0.013) ** 2 + ((z - 1.6510) / 0.0085) ** 2)) * front
    add('Cor_Cheek', -sx * 0.0004 * gch, np.zeros(n), 0.0006 * gch)

    # ---- drivers (local ROT_* channels of the deform bones) ----
    def drive_rot(key, bone, expr):
        fc = keys[key].driver_add('value')
        d = fc.driver; d.type = 'SCRIPTED'
        v = d.variables.new(); v.name = 'rx'; v.type = 'TRANSFORMS'
        t = v.targets[0]; t.id = rig; t.bone_target = bone
        t.transform_type = 'ROT_X'; t.transform_space = 'TRANSFORM_SPACE'; t.rotation_mode = 'AUTO'
        d.expression = expr

    drive_rot('Cor_Blink.L', 'LID_UP.L', 'min(1.0, max(0.0, rx / 0.663))')
    drive_rot('Cor_Blink.R', 'LID_UP.R', 'min(1.0, max(0.0, rx / 0.663))')
    drive_rot('Cor_Squint.L', 'LID_LOW.L', 'min(1.0, max(0.0, -rx / 0.244))')
    drive_rot('Cor_Squint.R', 'LID_LOW.R', 'min(1.0, max(0.0, -rx / 0.244))')
    drive_rot('Cor_JawOpen', 'JAW', 'min(1.0, max(0.0, rx / 0.209))')
    drive_rot('Cor_Snarl', 'SNARL', 'min(1.0, max(0.0, -rx / 0.349))')
    drive_rot('Cor_Cheek', 'LID_LOW.L', 'min(1.0, max(0.0, -rx / 0.244)) * 0.85')
    # lip press: world-Z rotation of the two lip-corner bones (local Z == world Z for those bones)
    for key, expr, pairs in (
            ('Cor_LipPress', 'min(1.0, max(0.0, (a - b) / 0.267))', [('a', 'LIP_C.L'), ('b', 'LIP_C.R')]),
            ('Cor_LipPull.L', 'min(1.0, max(0.0, rx / 0.16))', [('rx', 'LIP_C.L')]),
            ('Cor_LipPull.R', 'min(1.0, max(0.0, rx / 0.16))', [('rx', 'LIP_C.R')])):
        fc = keys[key].driver_add('value')
        d = fc.driver; d.type = 'SCRIPTED'
        for vn, bn in pairs:
            v = d.variables.new(); v.name = vn; v.type = 'TRANSFORMS'
            t = v.targets[0]; t.id = rig; t.bone_target = bn
            t.transform_type = 'ROT_Z' if key == 'Cor_LipPress' else 'ROT_X'
            t.transform_space = 'TRANSFORM_SPACE'; t.rotation_mode = 'AUTO'
        d.expression = expr
    return keys


def verify_correctives(rig):
    """Numeric check: extreme poses -> corrective values should be ~1 (and 0 at rest)."""
    ob = bpy.data.objects.get('Head')
    out = {}
    reset_pose(rig)
    reset_face_pose(rig)
    bpy.context.view_layer.update()

    def read():
        return {k: round(_eval_key(ob, k), 2) for k in ('Cor_Blink.L', 'Cor_Squint.L', 'Cor_Cheek', 'Cor_JawOpen',
                                                         'Cor_Snarl', 'Cor_LipPress', 'Cor_LipPull.L')}
    out['rest'] = read()
    for nm, pose in (('blink', dict(blink_L=1, blink_R=1)), ('squint', dict(squint=1)), ('jaw', dict(jaw=1)),
                     ('snarl', dict(snarl=1)), ('stretch', dict(stretch=1)), ('pull', dict(pull_L=1, pull_R=1))):
        reset_face_pose(rig)
        apply_facs(rig, pose)
        bpy.context.view_layer.update()
        out[nm] = read()
    reset_face_pose(rig)
    bpy.context.view_layer.update()
    return out


# ============================================================ expression presets (FACS combinations)
NEUTRAL = dict(DEFAULT, squint=0.10, cheek=0.02, press=0.10)                                   # composed, cold; lower-lid tension
FOCUS = dict(DEFAULT, furrow=0.26, brow_in_up=-0.06, squint=0.14, jaw=0.02, press=0.38,
             stretch=0.10, cheek=0.06)                                                       # brows furrowed, jaw set
INTENSE = dict(DEFAULT, furrow=0.60, brow_out_up=-0.10, squint=0.42, snarl=0.24, jaw=0.07,
               press=0.34, stretch=0.16, cheek=0.30)                                        # deeper furrow, snarl, narrowed
EXERTION = dict(DEFAULT, furrow=0.55, brow_out_up=-0.16, squint=0.50, snarl=0.18, cheek=0.45,
                jaw=0.10, press=0.80, stretch=0.40, brow_in_up=0.05)                          # gritted, brows down
WINCE = dict(DEFAULT, blink_L=0.62, blink_R=0.62, squint=0.70, furrow=0.50, brow_in_up=0.22,
             cheek=0.55, snarl=0.30, press=0.55, stretch=0.25, jaw=0.05, pull_L=-0.10, pull_R=-0.10)
FIERCE = dict(DEFAULT, squint=0.55, furrow=0.44, brow_out_up=-0.06, snarl=0.42, jaw=0.12,
              press=0.22, cheek=0.30, stretch=0.08, pull_L=-0.06, pull_R=-0.06)              # sharp squint, snarl
DEATH = dict(DEFAULT, blink_L=1.0, blink_R=1.0, squint=0.25, brow_in_up=-0.05, cheek=0.05,
             jaw=0.32, press=-0.30)                                                          # lids closed, jaw loose

PRESETS = [('NEUTRAL', NEUTRAL), ('FOCUS', FOCUS), ('INTENSE', INTENSE), ('EXERTION', EXERTION),
           ('WINCE', WINCE), ('FIERCE', FIERCE), ('DEATH', DEATH)]


def pulse(t, t0, dur):
    d = abs(((t - t0 + 0.5) % 1.0) - 0.5)
    if d >= dur:
        return 0.0
    return 0.5 * (1.0 + math.cos(math.pi * d / dur))


def plateau(t, a, b, c, d):
    return ss(a, b, t) * (1.0 - ss(c, d, t))


def blend(*pairs):
    out = dict(DEFAULT)
    for w, p in pairs:
        if w <= 0.0:
            continue
        for k, v in p.items():
            out[k] = out.get(k, 0.0) + w * v
    return out


def expr_for(action, t):
    """FACS parameter vector at normalised time t for the given action (smooth, loop-safe)."""
    if action == 'IDLE':                                   # 4 s cycle: one slow blink (+ echo), eye darts, micro brow
        e = dict(NEUTRAL)
        e['blink_L'] = e['blink_R'] = max(pulse(t, 0.42, 0.020), pulse(t, 0.475, 0.018) * 0.85)
        e['gaze_yaw'] = 4.2 * (ss(0.26, 0.32, t) - ss(0.60, 0.66, t)) - 2.6 * (ss(0.76, 0.81, t) - ss(0.90, 0.95, t))
        e['gaze_pitch'] = -0.8 + 0.7 * math.sin(t * math.tau)
        e['brow_in_up'] += 0.035 * math.sin(t * math.tau * 2 + 0.7)
        e['furrow'] += 0.04 * (0.5 - 0.5 * math.cos(t * math.tau))
        e['press'] += 0.025 * math.sin(t * math.tau)
        e['smirk'] = 0.035 + 0.02 * math.sin(t * math.tau + 1.1)
        return e
    if action == 'WALK':
        e = dict(FOCUS)
        e['blink_L'] = e['blink_R'] = pulse(t, 0.45, 0.030)
        e['furrow'] += 0.05 * math.sin(t * math.tau)
        e['gaze_yaw'] = 1.6 * math.sin(t * math.tau)
        e['gaze_pitch'] = -2.0 + 0.8 * math.sin(t * math.tau * 2)
        return e
    if action == 'RUN':
        e = dict(INTENSE)
        e['squint'] += 0.14 + 0.05 * math.sin(t * math.tau * 2)
        e['blink_L'] = e['blink_R'] = pulse(t, 0.62, 0.028)
        e['jaw'] += 0.04 + 0.02 * math.sin(t * math.tau)
        e['gaze_pitch'] = -2.5
        e['gaze_yaw'] = 1.2 * math.sin(t * math.tau)
        return e
    if action == 'CROUCH':
        e = dict(FOCUS)
        e['furrow'] += 0.06
        e['blink_L'] = e['blink_R'] = pulse(t, 0.52, 0.030)
        e['gaze_yaw'] = 3.0 * (ss(0.20, 0.32, t) - ss(0.68, 0.80, t))
        e['gaze_pitch'] = -1.5
        return e
    if action == 'JUMP':
        w1 = 1.0 - ss(0.15, 0.26, t)                              # EXERTION : launch
        w3 = ss(0.58, 0.68, t) * (1.0 - ss(0.82, 0.96, t))        # WINCE    : landing
        w2 = max(0.0, 1.0 - w1 - w3)                              # FIERCE   : apex
        w4 = ss(0.82, 0.96, t)                                    # recover
        e = blend((w1, EXERTION), (w2, FIERCE), (w3, WINCE), (w4, NEUTRAL))
        e['gaze_pitch'] = 4.0 * w2 - 3.0 * w3
        return e
    if action == 'FLY':
        e = dict(FIERCE)
        e['squint'] += 0.10 + 0.05 * math.sin(t * math.tau * 2)
        e['jaw'] += 0.03 * math.sin(t * math.tau)
        e['gaze_yaw'] = 2.2 * math.sin(t * math.tau)
        e['gaze_pitch'] = -1.0
        e['blink_L'] = e['blink_R'] = 0.10 + 0.05 * math.sin(t * math.tau)
        return e
    if action == 'COMBAT_ATTACK':
        e = dict(INTENSE)
        st = plateau(t, 0.30, 0.40, 0.52, 0.68)
        e['snarl'] += 0.45 * st
        e['furrow'] += 0.14 * st
        e['jaw'] += 0.06 * st
        e['stretch'] += 0.10 * st
        e['gaze_pitch'] = -3.0 * st
        return e
    if action == 'HURT':
        w = 1.0 - ss(0.45, 0.92, t)
        e = blend((w, WINCE), (1.0 - w, NEUTRAL))
        e['blink_L'] = e['blink_R'] = 0.62 * w
        return e
    if action == 'DEATH':
        s = ss(0.08, 0.88, t)
        e = blend((1.0 - s, NEUTRAL), (s, DEATH))
        e['blink_L'] = e['blink_R'] = min(1.0, ss(0.05, 0.58, t))
        e['squint'] = DEATH['squint'] * ss(0.05, 0.58, t)
        e['jaw'] = DEATH['jaw'] * ss(0.22, 0.92, t)
        return e
    return dict(NEUTRAL)


# ============================================================ preset shape keys + preset action
def build_presets(rig):
    """Bake each expression preset into a named shape key on Head (EXPR_<NAME>), capturing bone deform + correctives."""
    ob = bpy.data.objects.get('Head')
    if ob is None:
        return
    # drop previous preset keys
    if ob.data.shape_keys:
        for kb in list(ob.data.shape_keys.key_blocks):
            if kb.name.startswith('EXPR_'):
                ob.shape_key_remove(kb)
    reset_pose(rig)
    reset_face_pose(rig)
    bpy.context.view_layer.update()

    def eval_head():
        dg = bpy.context.evaluated_depsgraph_get()
        ev = ob.evaluated_get(dg)
        me = ev.to_mesh()
        Q = np.empty((len(me.vertices), 3), dtype=np.float64); me.vertices.foreach_get('co', Q.reshape(-1))
        ev.to_mesh_clear()
        return Q

    Q0 = eval_head()
    nv = len(ob.data.vertices)
    B = np.empty((nv, 3), dtype=np.float64); ob.data.shape_keys.key_blocks['Basis'].data.foreach_get('co', B.ravel())
    for name, p in PRESETS:
        reset_face_pose(rig)
        apply_facs(rig, p)
        bpy.context.view_layer.update()
        Q = B + (eval_head() - Q0)
        kb = ob.shape_key_add(name='EXPR_' + name)
        kb.data.foreach_set('co', Q.ravel())
        kb.value = 0.0
    reset_face_pose(rig)
    bpy.context.view_layer.update()


def build_preset_action(rig):
    """Action 'EXPR_PRESETS': frames 1..7 = NEUTRAL..DEATH bone poses (copy/scrub for pose-to-pose animation)."""
    from animlib import new_action
    act = new_action(rig, 'EXPR_PRESETS', len(PRESETS), loop=False)
    for i, (name, p) in enumerate(PRESETS):
        apply_facs(rig, p, frame=1 + i)
    rig.animation_data.action = None
    reset_face_pose(rig)
    # documentation stored inside the .blend
    doc = bpy.data.texts.get('FACS_presets.json') or bpy.data.texts.new('FACS_presets.json')
    doc.clear()
    doc.write(json.dumps({
        'presets': {n: {k: round(float(v), 3) for k, v in p.items() if abs(v) > 1e-6} for n, p in PRESETS},
        'bones': FACEGROUPS,
        'controls': CONTROLS,
        'limits': dict(LID_UP_MAX=LID_UP_MAX, LID_LOW_MAX=LID_LOW_MAX, JAW_MAX=JAW_MAX, SNARL_MAX=SNARL_MAX,
                       LIP_PULL_MAX=LIP_PULL_MAX, LIP_STRETCH_MAX=LIP_STRETCH_MAX, LIP_PRESS=LIP_PRESS),
        'look_at': dict(target_bone='EYE_LOOK', rest=(0.0, round(LOOK_Y, 4), EZ), distance=LOOK_D,
                        note='translate EYE_LOOK (x = yaw, z = pitch, y = convergence); eyelids follow via LID_FOLLOW_* drivers'),
        'shape_keys_note': 'EXPR_* keys are preset faces (keep at 0 while bones are animated); Cor_* keys are driven automatically',
    }, indent=1))
    return act


# ============================================================ bake into actions
def bake_expressions(rig, actions):
    """actions: list of (name, frames, loop). Keys the FACS controls on every frame."""
    for name, frames, loop in actions:
        act = bpy.data.actions.get(name)
        if act is None:
            continue
        rig.animation_data.action = act
        try:
            rig.animation_data.action_slot = act.slots[0]
        except Exception:
            pass
        n_keys = frames + (1 if loop else 0)
        for k in range(n_keys):
            f = 1 + k
            if loop:
                t = ((f - 1) / float(frames)) % 1.0
            else:
                t = min(1.0, (f - 1) / float(max(1, frames - 1)))
            apply_facs(rig, expr_for(name, t), frame=f)
    rig.animation_data.action = None
    reset_face_pose(rig)
