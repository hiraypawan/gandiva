"""Rigify humanoid rig + procedural skin weights (rigid/gradient by region)."""
import bpy, addon_utils, math
import numpy as np
from mathutils import Vector
import dims as D
from charlib import move_to_collection


def build_rig(coll):
    addon_utils.enable('rigify', default_set=True)
    bpy.ops.object.select_all(action='DESELECT')
    bpy.ops.object.armature_human_metarig_add()
    meta = bpy.context.object
    meta.name = 'Metarig'
    meta.scale = (D.S, D.S, D.S)
    bpy.context.view_layer.objects.active = meta
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    bpy.ops.object.select_all(action='DESELECT')
    meta.select_set(True)
    bpy.context.view_layer.objects.active = meta
    bpy.ops.pose.rigify_generate()
    rig = bpy.context.object
    rig.name = 'RIG_VampireNoble'
    rig.data.name = 'RIG_VampireNoble'
    move_to_collection(rig, coll)
    # remove the metarig
    bpy.data.objects.remove(meta, do_unlink=True)
    # nicer bone display
    rig.show_in_front = True
    rig.data.display_type = 'OCTAHEDRAL'
    return rig


# --------------------------------------------------------------------------
def _seg_dist(P, a, b):
    ab = b - a
    denom = float(ab @ ab)
    if denom < 1e-12:
        return np.linalg.norm(P - a, axis=1)
    t = np.clip(((P - a) @ ab) / denom, 0.0, 1.0)
    proj = a[None, :] + t[:, None] * ab[None, :]
    return np.linalg.norm(P - proj, axis=1)


def assign_weights(ob, rig, bone_names, power=5.0, max_inf=3, spread=2.0, smooth_iters=2, lam=0.45):
    me = ob.data
    n = len(me.vertices)
    if n == 0:
        return 0
    P = np.empty((n, 3), dtype=np.float64)
    me.vertices.foreach_get('co', P.reshape(-1))
    bones = []
    for bn in bone_names:
        b = rig.data.bones.get(bn)
        if b is None:
            continue
        bones.append((bn, np.array(b.head_local[:]), np.array(b.tail_local[:])))
    if not bones:
        return 0
    Dm = np.stack([_seg_dist(P, a, c) for (_, a, c) in bones], axis=1)
    W = 1.0 / np.power(Dm + 1e-4, power)
    dmin = Dm.min(axis=1, keepdims=True)
    W *= (Dm <= dmin * spread)
    if W.shape[1] > max_inf:
        idx = np.argsort(-W, axis=1)[:, max_inf:]
        rows = np.arange(n)[:, None]
        W[rows, idx] = 0.0
    s = W.sum(axis=1, keepdims=True)
    s[s == 0] = 1.0
    W /= s
    # Laplacian smoothing over mesh edges
    if smooth_iters and len(me.edges):
        E = np.empty((len(me.edges), 2), dtype=np.int32)
        me.edges.foreach_get('vertices', E.reshape(-1))
        deg = np.zeros(n)
        np.add.at(deg, E[:, 0], 1); np.add.at(deg, E[:, 1], 1)
        deg[deg == 0] = 1
        for _ in range(smooth_iters):
            acc = np.zeros_like(W)
            np.add.at(acc, E[:, 0], W[E[:, 1]])
            np.add.at(acc, E[:, 1], W[E[:, 0]])
            avg = acc / deg[:, None]
            W = (1 - lam) * W + lam * avg
            # prune tiny then renormalise
            W[W < 1e-4] = 0
            s = W.sum(axis=1, keepdims=True); s[s == 0] = 1.0
            W /= s
    # write vertex groups
    for g in list(ob.vertex_groups):
        ob.vertex_groups.remove(g)
    for bi, (bn, _, _) in enumerate(bones):
        col = W[:, bi]
        idxs = np.nonzero(col > 5e-4)[0]
        if len(idxs) == 0:
            continue
        vg = ob.vertex_groups.new(name=bn)
        # batch by rounded weight to cut API calls
        q = np.round(col[idxs], 3)
        for val in np.unique(q):
            sel = idxs[q == val]
            vg.add([int(i) for i in sel], float(val), 'REPLACE')
    return len(bones)


def rigid_bind(ob, rig, bone_name):
    for g in list(ob.vertex_groups):
        ob.vertex_groups.remove(g)
    vg = ob.vertex_groups.new(name=bone_name)
    vg.add(list(range(len(ob.data.vertices))), 1.0, 'REPLACE')


def bind_object(ob, rig):
    ob.parent = rig
    ob.matrix_parent_inverse = rig.matrix_world.inverted()
    for m in list(ob.modifiers):
        if m.type == 'ARMATURE':
            ob.modifiers.remove(m)
    am = ob.modifiers.new('Armature', 'ARMATURE')
    am.object = rig
    am.use_vertex_groups = True


SPINE = ['DEF-spine', 'DEF-spine.001', 'DEF-spine.002', 'DEF-spine.003']
NECK = ['DEF-spine.004', 'DEF-spine.005']
HEAD = ['DEF-spine.006']
ARMS = lambda s: [f'DEF-shoulder.{s}', f'DEF-upper_arm.{s}', f'DEF-upper_arm.{s}.001',
                  f'DEF-forearm.{s}', f'DEF-forearm.{s}.001', f'DEF-hand.{s}']
FINGERS = lambda s: [f'DEF-hand.{s}'] + [f'DEF-{f}.{i}.{s}' for f in ('f_index', 'f_middle', 'f_ring', 'f_pinky', 'thumb', 'palm')
                                         for i in ('01', '02', '03') if not (f == 'palm' and i != '01')]
LEGS = lambda s: [f'DEF-pelvis.{s}', f'DEF-thigh.{s}', f'DEF-thigh.{s}.001', f'DEF-shin.{s}', f'DEF-shin.{s}.001',
                  f'DEF-foot.{s}', f'DEF-toe.{s}']
ALL_SIDES = lambda f: f('L') + f('R')

BONE_MAP = {
    'Torso': ALL_SIDES(ARMS) + SPINE + NECK + ALL_SIDES(LEGS) + ['DEF-spine.005'],
    'ArmsSkin': ALL_SIDES(ARMS) + SPINE[2:] + FINGERS('L') + FINGERS('R'),
    'LegsSkin': ALL_SIDES(LEGS) + ['DEF-spine'],
    'Head': SPINE[2:] + NECK + HEAD,
    'Nose': HEAD + NECK[:1],
    'NoseBridge': HEAD,
    'Lips': HEAD,
    'EyeBalls': HEAD,
    'Eyelids': HEAD,
    'Lashes': HEAD,
    'Brows': HEAD,
    'Jaw': HEAD,
    'Ears': HEAD,
    'FaceDetails': HEAD,
    'Hair': HEAD,
    'Gloves': FINGERS('L') + FINGERS('R') + ['DEF-forearm.L', 'DEF-forearm.R'],
    'Shirt': SPINE + NECK + ['DEF-shoulder.L', 'DEF-shoulder.R', 'DEF-spine.006'],
    'Waistcoat': SPINE + ['DEF-spine.004', 'DEF-pelvis.L', 'DEF-pelvis.R'],
    'Trousers': ['DEF-spine'] + ALL_SIDES(LEGS),
    'Boots': ALL_SIDES(LEGS),
    'Coat': SPINE + ['DEF-spine.004', 'DEF-spine.005'] + ALL_SIDES(ARMS)[:2] + ALL_SIDES(LEGS),
    'CoatCollar': SPINE[1:] + NECK + HEAD,
    'CoatLapels': SPINE[1:] + NECK + ['DEF-spine.003'],
    'CoatStuds': SPINE + ALL_SIDES(LEGS),
    'CoatShreds': ['DEF-spine'] + ALL_SIDES(LEGS),
    'CoatBackDetails': SPINE + ALL_SIDES(LEGS),
    'RoseBrooch': ['DEF-spine.002', 'DEF-spine.003'],
    'Necklace': ['DEF-spine.003', 'DEF-spine.004', 'DEF-spine.005', 'DEF-spine.002'],
    'SleeveSet.L': ARMS('L'),
    'SleeveSet.R': ARMS('R'),
}


def bind_all(rig):
    report = {}
    for ob in list(bpy.data.objects):
        if ob.type != 'MESH' or ob.name.startswith(('Studio', 'WGT-')):
            continue
        ob.data.transform(ob.matrix_world)
        ob.matrix_world.identity()
        key = ob.name if ob.name in BONE_MAP else ob.name.split('.')[0]
        bones = BONE_MAP.get(key)
        if bones is None:
            print('NO BONE MAP FOR', ob.name)
            continue
        # filter to existing bones
        bones = [b for b in bones if rig.data.bones.get(b)]
        if key in ('FaceDetails', 'Ears', 'Nose', 'NoseBridge', 'Lips', 'EyeBalls', 'Eyelids', 'Lashes', 'Brows'):
            rigid_bind(ob, rig, 'DEF-spine.006')
            report[ob.name] = 'rigid:head'
        elif key == 'Hair' and ob.get('is_particle_hair'):
            # particle-hair emitter: keep its EM_* density groups, add a full-weight head group
            g = ob.vertex_groups.get('DEF-spine.006') or ob.vertex_groups.new(name='DEF-spine.006')
            g.add(list(range(len(ob.data.vertices))), 1.0, 'REPLACE')
            report[ob.name] = 'rigid:head (particle emitter)'
        elif key == 'RoseBrooch':
            rigid_bind(ob, rig, 'DEF-spine.002')
            report[ob.name] = 'rigid:chest'
        elif key == 'Necklace':
            rigid_bind(ob, rig, 'DEF-spine.004')
            report[ob.name] = 'rigid:neck'
        else:
            n = assign_weights(ob, rig, bones)
            report[ob.name] = n
        bind_object(ob, rig)
    return report
