"""Prototype: particle-hair rebuild of the vampire's hair (runs on out/vampire_noble_FINAL.blend, does NOT save)."""
import bpy, sys, os, math, time
import numpy as np
from mathutils import Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import studio, geo_head as GH

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
t0 = time.time()
scene = bpy.context.scene
rig = bpy.data.objects['RIG_VampireNoble']; rig.animation_data.action = None
scene.frame_set(1)
head = bpy.data.objects['Head']
cam = bpy.data.objects['Camera']; scene.camera = cam

# ---------------- remove old card hair + scalp material -----------------
old = bpy.data.objects.get('Hair')
if old:
    bpy.data.objects.remove(old, do_unlink=True)
me = head.data
if len(me.materials) > 1:                       # drop the dark scalp material slot -> skin everywhere
    me.materials.pop(index=1)
    for p in me.polygons:
        p.material_index = 0

# ---------------- emitter: scalp copy, pushed 1.2 mm into the skull -----------------
P = np.empty((len(me.vertices), 3), dtype=np.float64); me.vertices.foreach_get('co', P.reshape(-1))
Nn = np.empty((len(me.vertices), 3), dtype=np.float64); me.vertices.foreach_get('normal', Nn.reshape(-1))
scalp_faces = [p.index for p in me.polygons if GH.is_scalp(p.center)]
used = sorted({v for fi in scalp_faces for v in me.polygons[fi].vertices})
remap = {v: i for i, v in enumerate(used)}
V = np.array([P[v] - Nn[v] * 0.0012 for v in used])
F = [tuple(remap[v] for v in me.polygons[fi].vertices) for fi in scalp_faces]
em = bpy.data.meshes.new('HairScalp')
em.from_pydata([tuple(p) for p in V], [], F)
em.update()
em.polygons.foreach_set('use_smooth', [True] * len(em.polygons))
emit = bpy.data.objects.new('HairScalp', em)
bpy.data.collections['HAIR'].objects.link(emit)
rig = bpy.data.objects['RIG_VampireNoble']
print('RIG scale', tuple(round(v, 4) for v in rig.matrix_world.to_scale()), flush=True)
g0 = emit.vertex_groups.new(name='DEF-spine.006'); g0.add(list(range(len(V))), 1.0, 'REPLACE')
amod = emit.modifiers.new('Armature', 'ARMATURE'); amod.object = rig
print('EMITTER verts', len(V), 'faces', len(F), '%.1fs' % (time.time() - t0))

# ---------------- hair material: matte black, cool blue-purple specular tint ---------
hm = bpy.data.materials.get('MAT_HairParticle')
if hm:
    bpy.data.materials.remove(hm)
hm = bpy.data.materials.new('MAT_HairParticle'); hm.use_nodes = True
nt = hm.node_tree
for n in list(nt.nodes): nt.nodes.remove(n)
out = nt.nodes.new('ShaderNodeOutputMaterial'); out.location = (300, 0)
b = nt.nodes.new('ShaderNodeBsdfPrincipled'); b.location = (0, 0)
nt.links.new(b.outputs['BSDF'], out.inputs['Surface'])
def st(k, v):
    if k in b.inputs: b.inputs[k].default_value = v
st('Base Color', (0.0045, 0.0045, 0.0060, 1.0))
st('Roughness', 0.55)
st('Specular IOR Level', 0.35)
st('Anisotropic', 0.45)
st('Specular Tint', (0.42, 0.40, 0.72, 1.0))
st('Sheen Weight', 0.0); st('Coat Weight', 0.0); st('Metallic', 0.0)
em.materials.append(hm)

# ---------------- region vertex groups ---------------------------------------------
x = V[:, 0]; y = V[:, 1]; z = V[:, 2]
t = np.arctan2(x, -(y - 0.012))                     # azimuth: 0 front, +-pi back
at = np.abs(t)
def ss(a, b, v):
    tt = np.clip((v - a) / (b - a), 0.0, 1.0)
    return tt * tt * (3 - 2 * tt)

def vg(name, w):
    g = emit.vertex_groups.new(name=name)
    idx = np.nonzero(w > 0.02)[0]
    q = np.round(w[idx], 2)
    for val in np.unique(q):
        sel = idx[q == val]
        g.add([int(i) for i in sel], float(val), 'REPLACE')
    return g

fr_band = ss(1.690, 1.730, z)
fringe = np.clip(fr_band * (1.0 - ss(0.95, 1.20, at)), 0, 1)
center = np.clip(fr_band * (1.0 - ss(0.06, 0.13, at)), 0, 1)
nape = np.clip((1.0 - ss(1.590, 1.635, z)) * ss(2.15, 2.45, at), 0, 1)
main = np.clip(1.0 - np.clip(fringe + nape, 0, 1), 0, 1) * ss(1.560, 1.600, z + np.where(at > 2.1, 0.0, 0.5))
vg('EM_fringe', fringe); vg('EM_center', center); vg('EM_nape', nape); vg('EM_main', main)
print('REGIONS fringe %.0f center %.0f nape %.0f main %.0f verts' % (
    (fringe > 0.3).sum(), (center > 0.3).sum(), (nape > 0.3).sum(), (main > 0.3).sum()))

# ---------------- particle systems ---------------------------------------------------
def add_psys(name, vgroup, count, length, children, clump, rough_end, rough1, seed, dyn, kink=None, kink_amp=0.0, kink_freq=2.0, radius=0.0009, child_len=0.65, brownian=0.0, steps=5):
    emit.modifiers.new(name, 'PARTICLE_SYSTEM')
    psys = emit.particle_systems[-1]
    psys.name = name
    ps = psys.settings
    ps.type = 'HAIR'
    ps.count = count
    ps.hair_length = length
    ps.use_advanced_hair = True
    ps.emit_from = 'FACE'
    ps.use_emit_random = True
    ps.use_modifier_stack = False
    ps.collision_collection = None      # no external colliders (avoids the 29 GB collision-array crash)
    ps.material = 1
    ps.radius_scale = radius
    ps.root_radius = 1.0
    ps.tip_radius = 0.15
    ps.use_hair_bspline = True
    ps.render_step = 4
    ps.display_step = 2
    ps.hair_step = steps
    ps.child_type = 'INTERPOLATED'
    ps.child_percent = 3
    ps.rendered_child_count = children
    ps.child_length = child_len
    ps.child_length_threshold = 0.5
    ps.clump_factor = clump
    ps.clump_shape = 0.15
    ps.roughness_endpoint = rough_end
    ps.roughness_1 = rough1
    ps.roughness_1_size = 1.0
    ps.roughness_2 = rough1 * 0.6
    ps.roughness_2_size = 1.0
    ps.roughness_2_threshold = 0.5
    ps.brownian_factor = brownian
    ps.child_parting_factor = 0.0
    if kink:
        ps.kink = kink
        ps.kink_amplitude = kink_amp
        ps.kink_frequency = kink_freq
        ps.kink_shape = 0.0
    psys.vertex_group_density = vgroup
    psys.seed = seed
    psys.use_hair_dynamics = dyn
    # hair dynamics uses defaults (mass 1.0, damping 0.0, timestep 0.04) - any change explodes
    return psys

main_ps = add_psys('Hair_Main', 'EM_main', 7000, 0.098, 12, 0.40, 0.006, 0.012, 11, True, radius=0.0009)
fringe_ps = add_psys('Hair_Fringe', 'EM_fringe', 1600, 0.052, 14, 0.42, 0.004, 0.007, 23, True, radius=0.00085, child_len=0.55)
center_ps = add_psys('Hair_Center', 'EM_center', 240, 0.098, 10, 0.25, 0.003, 0.005, 37, True, radius=0.00085, child_len=0.85)
nape_ps = add_psys('Hair_Nape', 'EM_nape', 420, 0.050, 8, 0.30, 0.005, 0.010, 41, False, kink='CURL', kink_amp=0.003, kink_freq=2.0, radius=0.00085)
print('PSYS built %.1fs' % (time.time() - t0), flush=True)

# ---------------- simulate dynamics ---------------------------------------------------
NF = 44
ncol = 0
for ob in bpy.data.objects:
    for m in ob.modifiers:
        if m.type == 'COLLISION':
            m.show_viewport = False; ncol += 1
print('COLLIDERS disabled', ncol, flush=True)
scene.frame_start = 1; scene.frame_end = NF
for f in range(1, NF + 1):
    scene.frame_set(f)
    bpy.context.view_layer.update()
print('SIM done %.1fs' % (time.time() - t0), flush=True)
eyst = 0
for nm in ('Hair_Fringe', 'Hair_Center', 'Hair_Main'):
    pss = emit.particle_systems[nm]
    for p in pss.particles:
        ks = p.hair_keys
        for k in ks:
            c = k.co
            if 0.017 < abs(c.x) < 0.050 and 1.658 < c.z < 1.694 and c.y < -0.088:
                eyst += 1; break
print('EYEGUARD strands entering eye boxes:', eyst, flush=True)
lowtips = []
for nm in ('Hair_Main', 'Hair_Fringe', 'Hair_Center'):
    for p in emit.particle_systems[nm].particles:
        c = p.hair_keys[-1].co
        if c.z < 1.58:
            rxy = (c.x ** 2 + (c.y - 0.006) ** 2) ** 0.5
            lowtips.append((c.z, rxy, c.y, nm))
lowtips.sort()
print('LOWTIPS n=%d lowest:' % len(lowtips), [(round(t[0], 3), round(t[1], 3), round(t[2], 3)) for t in lowtips[:6]], flush=True)
print('LOWTIPS inside-or-touching collar (r<0.095 & z<1.56):', sum(1 for t in lowtips if t[1] < 0.095 and t[0] < 1.56), flush=True)
cntr = []
for p in emit.particle_systems['Hair_Center'].particles:
    c = p.hair_keys[-1].co
    if c.z < 1.72 and c.y < -0.09: cntr.append((round(c.x, 3), round(c.z, 3), round(c.y, 3)))
print('CENTRE between-eye candidates:', len(cntr), cntr[:8], flush=True)
dg = bpy.context.evaluated_depsgraph_get(); ev = emit.evaluated_get(dg)
for pss in ev.particle_systems:
    P = []
    col = pss.particles
    for i in range(0, len(col), max(1, len(col) // 600)):
        ks = col[i].hair_keys
        if len(ks) > 1:
            a0 = ks[0].co; b0 = ks[-1].co
            P.append((a0.x, a0.y, a0.z, b0.x, b0.y, b0.z))
    A = np.array(P)
    R = np.sqrt(A[:, 3] ** 2 + (A[:, 4] - 0.012) ** 2 + (A[:, 5] - 1.70) ** 2)
    print('SIMSTAT %-12s tips z %.3f..%.3f  y %.3f..%.3f  maxR %.3f  rootZ %.3f..%.3f' % (
        pss.name, A[:, 5].min(), A[:, 5].max(), A[:, 4].min(), A[:, 4].max(), R.max(), A[:, 2].min(), A[:, 2].max()), flush=True)

# ---------------- renders -------------------------------------------------------------
out = os.path.join(HERE, 'renders', 'face')
studio.set_engine('CYCLES', 24, (700, 780))
try:
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.02
    scene.cycles.use_denoising = True
except Exception as e:
    print('cyc opt err', e)
scene.frame_set(NF)
for ang, tag in ((0, 'front'), (32, '34'), (90, 'side'), (180, 'back')):
    studio.aim_camera(cam, ang, dist=1.06, height=1.665 + 0.01, target=(0, 0, 1.665), lens=85)
    scene.render.filepath = os.path.join(out, '_hp_%s_hair.png' % tag)
    bpy.ops.render.render(write_still=True)
    emit.hide_render = True
    scene.render.filepath = os.path.join(out, '_hp_%s_nohair.png' % tag)
    bpy.ops.render.render(write_still=True)
    emit.hide_render = False
    print('HP_RENDER', tag, '%.1fs' % (time.time() - t0), flush=True)
