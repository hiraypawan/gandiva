"""Particle hair: a shrink-wrapped copy of the scalp region is the emitter for 4 Blender hair
particle systems (main scalp, forehead fringe/bangs, centre strands between the eyes, nape flick).

Stage order:  build_hair()  runs in build_geo (emitter mesh + material + density vertex groups)
              setup_particles() runs in finalize (after the Armature modifier exists, so the
              particle systems sit at the END of the modifier stack and follow the head).
Dynamics: hair dynamics uses Blender's *defaults* (mass 1.0, damping 0.0, timestep 0.04);
any change to mass/damping destabilises the solver (strands explode)."""
import bpy, math, os
import numpy as np
import geo_head as GH

NF = 44                 # frames simulated / baked (render frame = NF)
EMIT_INSET = 0.0012     # emitter sits 1.2 mm inside the scalp -> roots are hidden in the head

# name, vgroup, count, length, children, clump, rough_end, rough_1, seed, dynamics, kwargs
SYSTEMS = [
    ('Hair_Main',   'EM_main',   7000, 0.098, 12, 0.40, 0.006, 0.012, 11, True,  dict(radius=0.00090, child_len=0.65)),
    ('Hair_Fringe', 'EM_fringe', 1600, 0.052, 14, 0.42, 0.004, 0.007, 23, True,  dict(radius=0.00085, child_len=0.55)),
    ('Hair_Center', 'EM_center',  240, 0.098, 10, 0.25, 0.003, 0.005, 37, True,  dict(radius=0.00085, child_len=0.85)),
    ('Hair_Nape',   'EM_nape',    420, 0.050,  8, 0.30, 0.005, 0.010, 41, False, dict(radius=0.00085, child_len=0.65,
                                                                                        kink='CURL', kink_amp=0.003, kink_freq=2.0)),
]


# ------------------------------------------------------------------ material
def make_hair_material():
    """Solid black matte hair: no sheen, no coat; cool blue-purple tint only in the specular
    (Principled 'Specular Tint') + a slight anisotropic highlight along the strands."""
    hm = bpy.data.materials.get('MAT_HairParticle')
    if hm:
        bpy.data.materials.remove(hm)
    hm = bpy.data.materials.new('MAT_HairParticle')
    hm.use_nodes = True
    nt = hm.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = nt.nodes.new('ShaderNodeOutputMaterial'); out.location = (300, 0)
    b = nt.nodes.new('ShaderNodeBsdfPrincipled'); b.location = (0, 0)
    nt.links.new(b.outputs['BSDF'], out.inputs['Surface'])

    def st(k, v):
        if k in b.inputs:
            b.inputs[k].default_value = v
    st('Base Color', (0.0045, 0.0045, 0.0060, 1.0))      # solid black root to tip
    st('Roughness', 0.55)                                 # matte, no plastic gloss
    st('Specular IOR Level', 0.35)
    st('Anisotropic', 0.45)                               # slight anisotropic highlight
    st('Specular Tint', (0.42, 0.40, 0.72, 1.0))          # cool blue-purple in the specular only
    st('Sheen Weight', 0.0); st('Coat Weight', 0.0); st('Metallic', 0.0)
    return hm


# ------------------------------------------------------------------ emitter
def _ss(a, b, v):
    t = np.clip((v - a) / (b - a), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def build_hair(coll, M=None):
    head = bpy.data.objects['Head']
    me = head.data
    P = np.empty((len(me.vertices), 3), dtype=np.float64); me.vertices.foreach_get('co', P.reshape(-1))
    Nn = np.empty((len(me.vertices), 3), dtype=np.float64); me.vertices.foreach_get('normal', Nn.reshape(-1))
    scalp_faces = [p.index for p in me.polygons if GH.is_scalp(p.center)]
    used = sorted({v for fi in scalp_faces for v in me.polygons[fi].vertices})
    remap = {v: i for i, v in enumerate(used)}
    V = np.array([P[v] - Nn[v] * EMIT_INSET for v in used])
    F = [tuple(remap[v] for v in me.polygons[fi].vertices) for fi in scalp_faces]
    em = bpy.data.meshes.new('Hair')
    em.from_pydata([tuple(p) for p in V], [], F)
    em.update()
    em.polygons.foreach_set('use_smooth', [True] * len(em.polygons))
    hm = make_hair_material()
    em.materials.append(hm)
    emit = bpy.data.objects.new('Hair', em)
    coll.objects.link(emit)
    emit['is_particle_hair'] = 1

    reg = region_groups(emit)
    print('HAIR emitter verts %d faces %d  regions fringe %d center %d nape %d main %d' % (
        len(V), len(F), (reg['EM_fringe'] > 0.3).sum(), (reg['EM_center'] > 0.3).sum(),
        (reg['EM_nape'] > 0.3).sum(), (reg['EM_main'] > 0.3).sum()))
    return emit


def region_groups(emit):
    """(Re)create the EM_* density vertex groups from vertex positions (azimuth t: 0 = front, +-pi = back).
    Recomputed in setup_particles because rig.assign_weights() wipes every vertex group."""
    me = emit.data
    n = len(me.vertices)
    V = np.empty(n * 3, dtype=np.float64); me.vertices.foreach_get('co', V)
    V = V.reshape(-1, 3)
    x = V[:, 0]; y = V[:, 1]; z = V[:, 2]
    t = np.arctan2(x, -(y - 0.012))
    at = np.abs(t)
    fr_band = _ss(1.690, 1.730, z)
    fringe = np.clip(fr_band * (1.0 - _ss(0.95, 1.20, at)), 0, 1)
    center = np.clip(fr_band * (1.0 - _ss(0.06, 0.13, at)), 0, 1)
    nape = np.clip((1.0 - _ss(1.590, 1.635, z)) * _ss(2.15, 2.45, at), 0, 1)
    main = np.clip(1.0 - np.clip(fringe + nape, 0, 1), 0, 1) * _ss(1.560, 1.600, z + np.where(at > 2.1, 0.0, 0.5))
    out = {}
    for name, w in (('EM_fringe', fringe), ('EM_center', center), ('EM_nape', nape), ('EM_main', main)):
        g = emit.vertex_groups.get(name) or emit.vertex_groups.new(name=name)
        g.remove(list(range(n)))
        idx = np.nonzero(w > 0.02)[0]
        q = np.round(w[idx], 2)
        for val in np.unique(q):
            g.add([int(i) for i in idx[q == val]], float(val), 'REPLACE')
        out[name] = w
    return out


# ------------------------------------------------------------------ particle systems (finalize stage)
def setup_particles(emit):
    for m in list(emit.modifiers):
        if m.type == 'PARTICLE_SYSTEM':
            emit.modifiers.remove(m)
    region_groups(emit)          # rig.assign_weights wiped them -> rebuild before assigning densities
    for (name, vgroup, count, length, children, clump, rough_end, rough1, seed, dyn, kw) in SYSTEMS:
        mod = emit.modifiers.new(name, 'PARTICLE_SYSTEM')
        psys = emit.particle_systems[-1]
        psys.name = name
        ps = psys.settings
        ps.name = name
        ps.type = 'HAIR'
        ps.count = count
        ps.hair_length = length
        ps.use_advanced_hair = True
        ps.emit_from = 'FACE'
        ps.use_emit_random = True
        ps.use_modifier_stack = False
        ps.collision_collection = None       # no external colliders (avoids a 29 GB collision-array crash)
        ps.material = 1
        ps.radius_scale = kw.get('radius', 0.0009)
        ps.root_radius = 1.0
        ps.tip_radius = 0.15
        ps.use_hair_bspline = True
        ps.render_step = 4
        ps.display_step = 2
        ps.hair_step = 5
        ps.child_type = 'INTERPOLATED'
        ps.child_percent = 3
        ps.rendered_child_count = children
        ps.child_length = kw.get('child_len', 0.65)
        ps.child_length_threshold = 0.5
        ps.clump_factor = clump
        ps.clump_shape = 0.15
        ps.roughness_endpoint = rough_end
        ps.roughness_1 = rough1
        ps.roughness_1_size = 1.0
        ps.roughness_2 = rough1 * 0.6
        ps.roughness_2_size = 1.0
        ps.roughness_2_threshold = 0.5
        ps.brownian_factor = 0.0
        ps.child_parting_factor = 0.0
        if kw.get('kink'):
            ps.kink = kw['kink']
            ps.kink_amplitude = kw.get('kink_amp', 0.003)
            ps.kink_frequency = kw.get('kink_freq', 2.0)
            ps.kink_shape = 0.0
        psys.vertex_group_density = vgroup
        psys.seed = seed
        psys.use_hair_dynamics = dyn
        pc = psys.point_cache
        pc.frame_start = 1
        pc.frame_end = NF
        pc.use_disk_cache = True
    print('HAIR particle systems', [p.name for p in emit.particle_systems])


def simulate_and_bake(emit, scene):
    """Bake the hair dynamics to a disk cache (blendcache_<file>/*.bphys) for frames 1..NF.
    Any stale cache (memory or disk) is freed first so the simulation really runs."""
    import shutil
    scene.frame_start = 1
    scene.frame_end = NF
    for psys in emit.particle_systems:
        pc = psys.point_cache
        pc.use_disk_cache = True
        pc.frame_start = 1
        pc.frame_end = NF
    try:
        bpy.ops.ptcache.free_bake_all()
    except Exception as e:
        print('HAIR free_bake_all:', e)
    bf = bpy.data.filepath
    if bf:
        d = os.path.join(os.path.dirname(bf), 'blendcache_' + os.path.splitext(os.path.basename(bf))[0])
        if os.path.isdir(d):
            shutil.rmtree(d, ignore_errors=True)
            print('HAIR removed stale cache', d)
    import time as _t
    t1 = _t.time()
    scene.frame_set(1)
    bpy.context.view_layer.objects.active = emit
    emit.select_set(True)
    try:
        bpy.ops.ptcache.bake(bake=True)
        ok = True
    except Exception as e:
        print('HAIR ptcache.bake failed (%s) - stepping frames instead' % e)
        ok = False
    if not ok or not all(p.point_cache.is_baked for p in emit.particle_systems):
        for f in range(1, NF + 1):
            scene.frame_set(f)
    for p in emit.particle_systems:
        print('HAIR cache %-12s baked=%s info=%s' % (p.name, p.point_cache.is_baked, p.point_cache.info.strip()), flush=True)
    print('HAIR bake finished in %.1fs' % (_t.time() - t1))
    scene.frame_set(NF)
