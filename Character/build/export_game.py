"""Export game-ready GLB(s) of the vampire noble for the Astra Yug Three.js game.

Run:  blender --background out/vampire_noble_FINAL.blend --python build/export_game.py -- hero
      variants: hero (LOD0 meshes, ~112k tris) | mid (LOD1, ~50k) | low (LOD2, ~20k)

What it does (in memory only, the source .blend is never modified):
  1. extracts real hair strands from the evaluated particle systems at frame 44 and builds
     light ribbon "hair card" geometry (particle hair cannot be represented in glTF),
  2. merges the character meshes into ONE skinned mesh with flat PBR "web" materials,
  3. builds a stripped armature with only the 160 DEF deform bones (+ root), re-parented
     to their nearest DEF ancestor,
  4. bakes every action (IDLE, WALK, RUN, CROUCH, JUMP, FLY, COMBAT_ATTACK, HURT, DEATH)
     onto that skeleton frame by frame (loops get a closing key so the clip period is exact),
  5. exports <out>/vampire_noble_<variant>.glb with animations.
"""
import bpy, bmesh, sys, os, math, time
import numpy as np
from mathutils import Vector, Matrix, Quaternion

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))      # Character/
ROOT = os.path.dirname(HERE)                                            # project root
OUT_DIR = os.path.join(ROOT, 'public', 'models')

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
VARIANT = argv[0] if argv else 'hero'

VARIANTS = {
    'hero': dict(src='hero', hair={'Hair_Main': 4, 'Hair_Fringe': 3, 'Hair_Center': 1, 'Hair_Nape': 1}),
    'mid':  dict(src='LOD1', hair={'Hair_Main': 8, 'Hair_Fringe': 6, 'Hair_Center': 2, 'Hair_Nape': 2}),
    'low':  dict(src='LOD2', hair={'Hair_Main': 14, 'Hair_Fringe': 10, 'Hair_Center': 3, 'Hair_Nape': 4}),
}

ACTIONS = [  # name, frames, loops
    ('IDLE', 96, True), ('WALK', 28, True), ('RUN', 18, True), ('CROUCH', 64, True),
    ('JUMP', 44, False), ('FLY', 48, True), ('COMBAT_ATTACK', 40, False),
    ('HURT', 26, False), ('DEATH', 64, False),
]


def srgb(hexstr):
    h = hexstr.lstrip('#')
    r, g, b = (int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4))
    f = lambda c: c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return (f(r), f(g), f(b), 1.0)


# Flat PBR specs sampled from matlib.py (the Blender procedural node trees cannot be
# exported to glTF; these keep the same base colour / metal / rough / emission read).
WEB_MATS = {
    'MAT_Skin':          dict(base=srgb('#b3a3ad'), rough=0.44),   # was #c2b4bd: clipped to
    #                                                                flat white under the game sun
    'MAT_LashLine':      dict(base=(0.007, 0.003, 0.004, 1), rough=0.50),
    'MAT_Brow':          dict(base=(0.009, 0.006, 0.005, 1), rough=0.62),
    'MAT_BrowLash':      dict(base=(0.009, 0.006, 0.007, 1), rough=0.58),
    'MAT_EyeSclera':     dict(base=srgb('#f4f0f2'), rough=0.16),
    'MAT_EyeIris':       dict(base=(1, 1, 1, 1), rough=0.32, tex='IRIS_tex', tex_emis=True, emis_str=0.55),
    'MAT_EyePupil':      dict(base=(0.01, 0.008, 0.01, 1), rough=0.35),
    'MAT_EyeGlint':      dict(base=(1, 1, 1, 1), rough=0.1, emis=(1, 1, 1, 1), emis_str=1.4),
    'MAT_Cornea':        dict(base=(1, 1, 1, 1), rough=0.02, alpha=0.04),
    'MAT_HairParticle':  dict(base=(0.004, 0.004, 0.006, 1), rough=0.55, double=True),
    'MAT_Shirt':         dict(base=srgb('#d0cbd8'), rough=0.82),
    'MAT_Trousers':      dict(base=srgb('#0c0c11'), rough=0.70),
    'MAT_WaistcoatDamask': dict(base=srgb('#16141c'), rough=0.62),
    'MAT_CoatLeather':   dict(base=srgb('#22202b'), rough=0.44),
    'MAT_CoatLining':    dict(base=srgb('#6e102c'), rough=0.58),
    'MAT_BootLeather':   dict(base=srgb('#16141d'), rough=0.46),
    'MAT_BootSole':      dict(base=(0.002, 0.002, 0.002, 1), rough=0.80),
    'MAT_GloveLeather':  dict(base=(0.003, 0.003, 0.005, 1), rough=0.44),
    'MAT_Silver':        dict(base=(0.578, 0.604, 0.687, 1), rough=0.22, metal=1.0),
    'MAT_Gunmetal':      dict(base=(0.025, 0.026, 0.036, 1), rough=0.34, metal=1.0),
    'MAT_RedGem':        dict(base=(0.533, 0.006, 0.014, 1), rough=0.08, emis=(1.0, 0.013, 0.023, 1), emis_str=1.4),
    'MAT_Rose':          dict(base=srgb('#52091e'), rough=0.45),
}

_web_cache = {}

# After the join, the 22 per-material web materials are collapsed into 5 GPU materials:
# albedo moves to a per-corner vertex colour attribute (COLOR_0), so one draw call covers
# every matte cloth/leather piece instead of 22 separate primitives per fighter.
MAT_GROUPS = {
    'W_Body':    dict(rough=0.80, metal=0.0, members=(
        'BootSole', 'Shirt', 'Trousers', 'WaistcoatDamask', 'CoatLining', 'Rose', 'RedGem',
        'EyePupil', 'EyeSclera', 'EyeGlint', 'Brow', 'BrowLash', 'LashLine')),
    'W_Leather': dict(rough=0.46, metal=0.0, members=(
        'Skin', 'CoatLeather', 'BootLeather', 'GloveLeather')),
    'W_Metal':   dict(rough=0.28, metal=1.0, members=('Silver', 'Gunmetal')),
    'W_Eye':     dict(rough=0.32, metal=0.0, members=('EyeIris',)),
    'W_Hair':    dict(rough=0.55, metal=0.0, double=True, members=('HairParticle',)),
}


def merge_materials(body):
    """Collapse the per-material web slots into 5 vertex-coloured materials."""
    me = body.data
    names = [m.name if m else '' for m in me.materials]   # e.g. 'W_Skin'
    # the transparent cornea shell (alpha 0.04, 616 tris) adds a draw call for nothing -> drop it
    cornea_slots = [i for i, n in enumerate(names) if n == 'W_Cornea']
    if cornea_slots:
        bm = bmesh.new()
        bm.from_mesh(me)
        dead = [f for f in bm.faces if f.material_index in cornea_slots]
        bmesh.ops.delete(bm, geom=dead, context='FACES')
        bm.to_mesh(me)
        bm.free()
        me.update()
    order = list(MAT_GROUPS.keys())
    slot_target = {}
    for i, n in enumerate(names):
        key = n[2:] if n.startswith('W_') else n.replace('MAT_', '')
        g = None
        for gname, gd in MAT_GROUPS.items():
            if key in gd['members']:
                g = gname
                break
        if g is None:
            g = 'W_Body'
        col = WEB_MATS.get('MAT_' + key, dict(base=(0.5, 0.5, 0.5, 1)))['base']
        slot_target[i] = (order.index(g), col, key)
    cols = me.color_attributes.new(name='Col', type='FLOAT_COLOR', domain='CORNER')

    def _mixc(a, b, t):
        return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, 1.0)

    # Face paint: the 4K skin texture (wine lips, dark nostrils, socket shading) cannot ride
    # on the flat vertex-colour web materials, so the main facial colour cues are painted
    # into COLOR_0 per corner from the face centroid / normal in model space.
    LIP = srgb('#7c3945')
    NOSTRIL = srgb('#5a4d55')
    mw = body.matrix_world
    nrm_m = mw.to_3x3()
    for poly in me.polygons:
        gi, col, key = slot_target.get(poly.material_index, (0, (0.5, 0.5, 0.5, 1), ''))
        poly.material_index = gi
        col3 = col
        if key == 'Skin':
            cw = mw @ poly.center
            if cw.y < -0.082 and abs(cw.x) < 0.040 and 1.582 < cw.z < 1.640:
                nw = nrm_m @ poly.normal
                nw.normalize()
                # lips: front-facing band around the mouth seam (z = 1.5972)
                if nw.y < -0.25 and abs(cw.x) < 0.032 and 1.586 < cw.z < 1.610:
                    dx = cw.x / 0.0245
                    dz = (cw.z - 1.5972) / 0.0076
                    d = dx * dx + dz * dz
                    if d < 1.0:
                        k = min(1.0, (1.0 - d) * 2.6)
                        col3 = _mixc(col3, LIP, 0.72 * k)
                # nostrils: the dark underside of the nose
                elif nw.z < -0.18 and 0.0018 < abs(cw.x) < 0.0135 and 1.619 < cw.z < 1.634 and -0.112 < cw.y < -0.096:
                    col3 = _mixc(col3, NOSTRIL, 0.72)
        for li in poly.loop_indices:
            cols.data[li].color = col3
    try:
        me.color_attributes.active_color = cols
        me.color_attributes.render_color_index = 0
    except Exception:
        pass
    newmats = []
    for gname in order:
        gd = MAT_GROUPS[gname]
        m = bpy.data.materials.new(gname)
        m.use_nodes = True
        b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
        b.inputs['Base Color'].default_value = (1, 1, 1, 1)
        b.inputs['Metallic'].default_value = gd.get('metal', 0.0)
        b.inputs['Roughness'].default_value = gd.get('rough', 0.6)
        if gname == 'W_Eye':
            img = bpy.data.images.get('IRIS_tex')
            if img is not None:
                nt = m.node_tree
                tex = nt.nodes.new('ShaderNodeTexImage')
                tex.image = img
                tex.location = (-420, 160)
                nt.links.new(tex.outputs['Color'], b.inputs['Base Color'])
                nt.links.new(tex.outputs['Color'], b.inputs['Emission Color'])
                b.inputs['Emission Strength'].default_value = 0.55
        m.use_backface_culling = not gd.get('double', False)
        newmats.append(m)
    # keep the slots in place (me.materials.clear() would reset every polygon to slot 0)
    for i, m in enumerate(newmats):
        me.materials[i] = m
    while len(me.materials) > len(newmats):
        me.materials.pop(index=len(me.materials) - 1)
    print('MERGED materials ->', [m.name for m in me.materials], 'color attr Col', len(me.color_attributes), flush=True)



def web_material(name):
    if name in _web_cache:
        return _web_cache[name]
    spec = WEB_MATS.get(name)
    if spec is None:
        spec = dict(base=(0.5, 0.5, 0.5, 1), rough=0.6)
        print('WARN no web spec for', name)
    m = bpy.data.materials.new('W_' + name.replace('MAT_', ''))
    m.use_nodes = True
    nt = m.node_tree
    b = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = spec['base']
    b.inputs['Metallic'].default_value = spec.get('metal', 0.0)
    b.inputs['Roughness'].default_value = spec.get('rough', 0.6)
    if spec.get('emis'):
        b.inputs['Emission Color'].default_value = spec['emis']
        b.inputs['Emission Strength'].default_value = spec.get('emis_str', 1.0)
    if spec.get('alpha') is not None:
        b.inputs['Alpha'].default_value = spec['alpha']
        try:
            m.blend_method = 'BLEND'
        except Exception:
            pass
        try:
            m.surface_render_method = 'BLENDED'
        except Exception:
            pass
    if spec.get('tex'):
        img = bpy.data.images.get(spec['tex'])
        if img is not None:
            tex = nt.nodes.new('ShaderNodeTexImage')
            tex.image = img
            tex.location = (-420, 160)
            nt.links.new(tex.outputs['Color'], b.inputs['Base Color'])
            if spec.get('tex_emis'):
                nt.links.new(tex.outputs['Color'], b.inputs['Emission Color'])
                b.inputs['Emission Strength'].default_value = spec.get('emis_str', 0.8)
        else:
            b.inputs['Base Color'].default_value = (0.5, 0.02, 0.02, 1)
    m.use_backface_culling = not spec.get('double', False)
    _web_cache[name] = m
    return m


# ------------------------------------------------------------------ hair cards
def extract_strands(strides):
    sc = bpy.context.scene
    sc.frame_set(44)
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    o = bpy.data.objects['Hair']
    oe = o.evaluated_get(dg)
    out = []
    for pe in oe.particle_systems:
        stride = max(1, int(strides.get(pe.name, 1)))
        n = len(pe.particles)
        if not n:
            continue
        for i in range(0, n, stride):
            pt = pe.particles[i]
            keys = pt.hair_keys
            nk = len(keys)
            if nk < 4:
                continue
            idx = [0, nk // 3, (2 * nk) // 3, nk - 1]
            out.append((pe.name, [Vector(keys[j].co) for j in idx]))
    return out


def build_hair_object(strands):
    verts = []
    faces = []
    head_c = Vector((0.0, 0.02, 1.68))
    # ribbon width: particle strands are sub-pixel thin at gameplay distance, so the web
    # cards are wide overlapping strips (~6 mm root, tapering to ~2 mm) that read as a
    # solid dark hair mass like the Cycles render
    width = {'Hair_Main': 0.0062, 'Hair_Fringe': 0.0052, 'Hair_Center': 0.0060, 'Hair_Nape': 0.0052}
    for sysname, pts in strands:
        n = len(pts)
        w0 = width.get(sysname, 0.0009)
        idxs = []
        for k, p in enumerate(pts):
            t = pts[min(k + 1, n - 1)] - pts[max(k - 1, 0)]
            if t.length < 1e-7:
                t = Vector((0, 0, 1))
            t.normalize()
            r = p - head_c
            if r.length < 1e-6:
                r = Vector((0, 0, 1))
            r.normalize()
            side = t.cross(r)
            if side.length < 1e-4:
                side = t.cross(Vector((1, 0, 0)))
            side.normalize()
            w = w0 * (1.0 - 0.66 * (k / (n - 1)))
            verts.append(tuple(p - side * w))
            verts.append(tuple(p + side * w))
            idxs.append((len(verts) - 2, len(verts) - 1))
        for k in range(n - 1):
            a0, b0 = idxs[k]
            a1, b1 = idxs[k + 1]
            faces.append((a0, b0, b1))
            faces.append((a0, b1, a1))
    me = bpy.data.meshes.new('HairCards')
    me.from_pydata(verts, [], faces)
    me.update()
    for p in me.polygons:
        p.use_smooth = True
    me.materials.append(web_material('MAT_HairParticle'))
    ob = bpy.data.objects.new('HairCards', me)
    ob.vertex_groups.new(name='DEF-spine.006')
    # every vertex is weighted 1.0 to the head deform bone
    ob.vertex_groups['DEF-spine.006'].add(list(range(len(verts))), 1.0, 'REPLACE')
    return ob


# ------------------------------------------------------------------ meshes
def source_meshes(variant):
    cfg = VARIANTS[variant]
    if cfg['src'] == 'hero':
        rig = bpy.data.objects['RIG_VampireNoble']
        return [o for o in bpy.data.objects
                if o.type == 'MESH' and o.parent == rig
                and any(m.type == 'ARMATURE' for m in o.modifiers) and o.name != 'Hair']
    return [bpy.data.objects[cfg['src']]]


def baked_mesh_copy(obj, coll, dg, strip_lod_hair=False):
    ev = obj.evaluated_get(dg)
    me = bpy.data.meshes.new_from_object(ev, preserve_all_data_layers=True, depsgraph=dg)
    new = bpy.data.objects.new('P_' + obj.name, me)
    coll.objects.link(new)
    for vg in obj.vertex_groups:
        new.vertex_groups.new(name=vg.name)
    new.matrix_world = obj.matrix_world.copy()
    if strip_lod_hair:
        # the merged LOD proxy still contains the (invisible) particle hair emitter
        mats = [m.name for m in me.materials]
        hi = [i for i, n in enumerate(mats) if n == 'MAT_HairParticle']
        if hi:
            bm = bmesh.new()
            bm.from_mesh(me)
            dead = [f for f in bm.faces if f.material_index in hi]
            bmesh.ops.delete(bm, geom=dead, context='FACES')
            bm.to_mesh(me)
            bm.free()
            me.update()
    # swap in the flat web materials
    for i, m in enumerate(list(me.materials)):
        if m is not None:
            me.materials[i] = web_material(m.name)
    for m in list(new.modifiers):
        new.modifiers.remove(m)
    return new


def limit_weights(ob, limit=4):
    """Trim each vertex to its 4 heaviest bone influences and renormalise (glTF / three.js skinning)."""
    me = ob.data
    names = [vg.name for vg in ob.vertex_groups]
    gdata = {vg.index: vg for vg in ob.vertex_groups}
    for v in me.vertices:
        gs = sorted(((g.group, g.weight) for g in v.groups), key=lambda t: -t[1])
        keep = gs[:limit]
        tot = sum(w for _, w in keep)
        if tot <= 0:
            continue
        keepmap = {gi: w / tot for gi, w in keep}
        for g in list(v.groups):
            if g.group not in keepmap:
                gdata[g.group].remove([v.index])
        for gi, w in keepmap.items():
            gdata[gi].add([v.index], w, 'REPLACE')


# ------------------------------------------------------------------ armature
def build_stripped_armature(src_rig, coll, bone_names):
    src = src_rig.data
    # every bone that carries weights on the exported mesh: the DEF deform skeleton plus
    # the face/eye/lid/brow control bones the eyes, brows, lashes and face skin are bound to
    def is_def(b):
        return b.name in bone_names
    defs = [b for b in src.bones if is_def(b)]
    par = {}
    for b in defs:
        p = b.parent
        while p is not None and not is_def(p):
            p = p.parent
        par[b.name] = p.name if p is not None else 'root'

    def depth(b):
        d = 0
        p = b.parent
        while p is not None:
            d += 1
            p = p.parent
        return d

    order = sorted([b.name for b in defs], key=lambda n: depth(src.bones[n]))
    arm = bpy.data.armatures.new('VampireSkeleton')
    ob = bpy.data.objects.new('Armature', arm)
    coll.objects.link(ob)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.mode_set(mode='EDIT')
    rs = src.bones.get('root')
    eb = arm.edit_bones.new('root')
    eb.head = rs.head_local if rs else Vector((0, 0, 0))
    eb.tail = rs.tail_local if rs else Vector((0, 0, 0.2))
    if rs is not None:
        eb.align_roll(rs.matrix_local.to_3x3() @ Vector((0, 0, 1)))
    eb.use_deform = False
    for n in order:
        b = src.bones[n]
        e = arm.edit_bones.new(n)
        e.head = b.head_local.copy()
        e.tail = b.tail_local.copy()
        e.align_roll(b.matrix_local.to_3x3() @ Vector((0, 0, 1)))
        e.parent = arm.edit_bones[par[n]]
        e.use_connect = False
        e.use_deform = True
    bpy.ops.object.mode_set(mode='OBJECT')
    order_full = ['root'] + order
    par['root'] = None
    return ob, order_full, par


# ------------------------------------------------------------------ bake actions
def sample_actions(src_rig, names, order_full):
    sc = bpy.context.scene
    # the armature pose is all we read: switch off every mesh modifier (particle hair
    # dynamics + collisions made a frame change take ~1 s)
    frozen = []
    for o in bpy.data.objects:
        if o.type == 'MESH':
            for m in o.modifiers:
                frozen.append((m, m.show_viewport))
                m.show_viewport = False
    if src_rig.animation_data is None:
        src_rig.animation_data_create()
    out = {}
    for name, N, loop in ACTIONS:
        if names is not None and name not in names:
            continue
        act = bpy.data.actions[name]
        src_rig.animation_data.action = act
        try:
            if act.slots:
                src_rig.animation_data.action_slot = act.slots[0]
        except Exception:
            pass
        t0 = time.time()
        track = {n: [] for n in order_full}
        for f in range(1, N + 1):
            sc.frame_set(f)
            bpy.context.view_layer.update()
            for n in order_full:
                track[n].append(src_rig.pose.bones[n].matrix.copy())
        out[name] = dict(frames=N, loop=loop, track=track)
        print('SAMPLED %-14s %d frames %.1fs' % (name, N, time.time() - t0), flush=True)
    src_rig.animation_data.action = None
    for m, v in frozen:
        m.show_viewport = v
    return out


def build_baked_action(dst_rig, name, data, order_full, par):
    N = data['frames']
    loop = data['loop']
    dst = dst_rig.data
    R = {n: dst.bones[n].matrix_local.copy() for n in order_full}
    Rinv = {n: R[n].inverted() for n in order_full}
    # frames written: 0..N-1 (source 1..N), plus a closing key at N = frame 1 for loops
    nkeys = N + (1 if loop else 0)
    vals = {n: dict(loc=[[0.0] * 3 for _ in range(nkeys)],
                    quat=[[0.0] * 4 for _ in range(nkeys)],
                    scl=[[0.0] * 3 for _ in range(nkeys)]) for n in order_full}
    prev_q = {}
    for ki in range(nkeys):
        src_i = ki if ki < N else 0
        track = data['track']
        for n in order_full:
            if n == 'root':
                continue
            p = par[n]
            Mp = track[p][src_i] if p != 'root' else R['root']
            local_rest = Rinv[p] @ R[n]
            basis = (Mp @ local_rest).inverted() @ track[n][src_i]
            loc, rot, scl = basis.decompose()
            pq = prev_q.get(n)
            if pq is not None and rot.dot(pq) < 0:
                rot.negate()
            prev_q[n] = rot
            v = vals[n]
            v['loc'][ki] = [loc.x, loc.y, loc.z]
            v['quat'][ki] = [rot.w, rot.x, rot.y, rot.z]
            v['scl'][ki] = [scl.x, scl.y, scl.z]
    act = bpy.data.actions.new(name)
    act.use_fake_user = True
    slot = act.slots.new(id_type='OBJECT', name=dst_rig.name)
    layer = act.layers.new('Layer')
    strip = layer.strips.new(type='KEYFRAME')
    cb = strip.channelbags.new(slot)
    frames = list(range(nkeys))
    interp = [1] * nkeys  # LINEAR

    def add_fc(path, index, series, group):
        if max(series) - min(series) < 1e-7:
            return  # constant channel: leave it at rest
        fc = cb.fcurves.new(data_path=path, index=index, group_name=group)
        fc.keyframe_points.add(nkeys)
        co = [0.0] * (2 * nkeys)
        co[0::2] = frames
        co[1::2] = series
        fc.keyframe_points.foreach_set('co', co)
        fc.keyframe_points.foreach_set('interpolation', interp)
        fc.update()

    for n in order_full:
        if n == 'root':
            continue
        v = vals[n]
        base = 'pose.bones["%s"].' % n
        for i in range(3):
            add_fc(base + 'location', i, [k[i] for k in v['loc']], n)
        for i in range(4):
            add_fc(base + 'rotation_quaternion', i, [k[i] for k in v['quat']], n)
        for i in range(3):
            add_fc(base + 'scale', i, [k[i] for k in v['scl']], n)
    act.use_frame_range = True
    act.frame_start = 0
    act.frame_end = (N - 1) if not loop else N
    act.use_cyclic = loop
    return act


# ------------------------------------------------------------------ main
def main():
    t_start = time.time()
    os.makedirs(OUT_DIR, exist_ok=True)
    cfg = VARIANTS[VARIANT]
    sc = bpy.context.scene
    rig = bpy.data.objects['RIG_VampireNoble']

    # rest pose, neutral frame
    if rig.animation_data:
        rig.animation_data.action = None
    for pb in rig.pose.bones:
        pb.matrix_basis = Matrix.Identity(4)
    sc.frame_set(44)
    bpy.context.view_layer.update()

    # 1) rebuild the particle hair from scratch and simulate its 44-frame dynamics in
    # memory (no disk cache touched), so the extracted strands are always the pristine
    # combed state on the scalp regardless of what happened to the .blend's cache
    import geo_hair2 as GH2
    hair_emit = bpy.data.objects['Hair']
    GH2.setup_particles(hair_emit)
    for _ps in hair_emit.particle_systems:
        _ps.point_cache.use_disk_cache = False
    sc.frame_start = 1
    sc.frame_end = GH2.NF
    for _f in range(1, GH2.NF + 1):
        sc.frame_set(_f)
    bpy.context.view_layer.update()
    print('HAIR re-simulated to frame', sc.frame_current, flush=True)

    # hair strands from the evaluated particle systems (before touching anything)
    strands = extract_strands(cfg['hair'])
    print('HAIR strands', len(strands), {k: sum(1 for s in strands if s[0] == k) for k in cfg['hair']}, flush=True)

    # temp collection for everything we export
    coll = bpy.data.collections.new('EXPORT_TMP')
    sc.collection.children.link(coll)

    # 2) merged skinned body mesh
    dg = bpy.context.evaluated_depsgraph_get()
    srcs = source_meshes(VARIANT)
    parts = []
    for o in srcs:
        parts.append(baked_mesh_copy(o, coll, dg, strip_lod_hair=(cfg['src'] != 'hero')))
    hair_ob = build_hair_object(strands)
    coll.objects.link(hair_ob)
    parts.append(hair_ob)
    _hb = [v.co for v in hair_ob.data.vertices]
    print('HAIR bounds', [round(min(c[i] for c in _hb), 3) for i in range(3)],
          [round(max(c[i] for c in _hb), 3) for i in range(3)],
          'first part', parts[0].name, 'm0', [round(v, 3) for v in parts[0].matrix_world.translation],
          'scale0', [round(v, 3) for v in parts[0].matrix_world.to_scale()], flush=True)
    # join everything into one mesh
    bpy.ops.object.select_all(action='DESELECT')
    for p in parts:
        p.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    body = bpy.context.view_layer.objects.active
    body.name = 'Body'
    body.data.name = 'VampireNoble_' + VARIANT
    merge_materials(body)
    # every vertex group that matches a rig bone becomes a joint (DEF-* deform bones plus
    # the face/eye/lid/brow controls that the Eyes, Brows, Lashes and Head skin are
    # weighted to); helper groups (EM_*, PIN_coat, vanished bones) are dropped
    rig_bones = set(b.name for b in rig.data.bones)
    skeleton_names = set(vg.name for vg in body.vertex_groups if vg.name in rig_bones)
    for vg in list(body.vertex_groups):
        if vg.name not in skeleton_names:
            body.vertex_groups.remove(vg)
    print('JOINTS weighted bones', len(skeleton_names), sorted(n for n in skeleton_names if not n.startswith('DEF-')), flush=True)
    _hi = [i for i, m in enumerate(body.data.materials) if m and 'HairParticle' in m.name]
    _hv = [body.data.vertices[v].co for p in body.data.polygons if p.material_index in _hi for v in p.vertices]
    if _hv:
        print('JOINED hair bounds', [round(min(c[i] for c in _hv), 3) for i in range(3)],
              [round(max(c[i] for c in _hv), 3) for i in range(3)],
              'body mw', [round(v, 3) for v in body.matrix_world.translation], flush=True)
    limit_weights(body, 4)
    print('UNWEIGHTED verts after trim', sum(1 for v in body.data.vertices if not v.groups), flush=True)
    try:
        if body.data.validate(verbose=False):
            print('MESH validate fixed issues', flush=True)
    except Exception as e:
        print('validate failed', e)
    tris = sum(max(1, len(p.vertices) - 2) for p in body.data.polygons)
    print('BODY verts=%d faces=%d tris=%d mats=%d' % (len(body.data.vertices), len(body.data.polygons), tris, len(body.data.materials)), flush=True)

    # 3) stripped DEF-only armature
    arm = None
    arm, order_full, par = build_stripped_armature(rig, coll, skeleton_names)
    print('SKELETON bones', len(order_full), 'weighted', len(skeleton_names), flush=True)

    # 4) sample + bake the actions
    sampled = sample_actions(rig, None, order_full)
    # remove every original action (control-rig actions incl. EXPR_PRESETS) so only the
    # baked clips with clean names are exported with this skeleton
    for old in list(bpy.data.actions):
        bpy.data.actions.remove(old)
    if arm.animation_data is None:
        arm.animation_data_create()
    for pb in arm.pose.bones:
        pb.rotation_mode = 'QUATERNION'
        pb.matrix_basis = Matrix.Identity(4)
    for name, N, loop in ACTIONS:
        t0 = time.time()
        act = build_baked_action(arm, name, sampled[name], order_full, par)
        print('BAKED %-14s %d frames -> %d fcurves %.1fs' % (name, N, len(act.layers[0].strips[0].channelbags[0].fcurves), time.time() - t0), flush=True)
    arm.animation_data.action = None
    for pb in arm.pose.bones:
        pb.matrix_basis = Matrix.Identity(4)

    # parent body -> armature
    body.parent = arm
    mod = body.modifiers.new('Armature', 'ARMATURE')
    mod.object = arm

    # 5) export
    out = os.path.join(OUT_DIR, 'vampire_noble_%s.glb' % VARIANT)
    bpy.ops.object.select_all(action='DESELECT')
    arm.select_set(True)
    body.select_set(True)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.export_scene.gltf(
        filepath=out,
        export_format='GLB',
        use_selection=True,
        export_animations=True,
        export_animation_mode='ACTIONS',
        export_force_sampling=True,
        export_frame_step=1,
        export_optimize_animation_size=True,
        export_anim_slide_to_zero=True,
        export_negative_frame='SLIDE',
        export_bake_animation=False,
        export_anim_single_armature=True,
        export_reset_pose_bones=True,
        export_skins=True,
        export_morph=False,
        export_apply=False,
        export_yup=True,
        export_texcoords=True,
        export_normals=True,
        export_vertex_color='ACTIVE',
        export_materials='EXPORT',
        export_image_format='AUTO',
        export_cameras=False,
        export_lights=False,
        export_extras=False,
    )
    print('EXPORTED', out, '%.2f MB' % (os.path.getsize(out) / 1048576.0), 'in %.0fs' % (time.time() - t_start), flush=True)


main()
