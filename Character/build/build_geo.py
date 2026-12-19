"""Stage 1: build all geometry + materials into the collections and save."""
import bpy, sys, os, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import importlib
import charlib, matlib, dims, geo_body, geo_cloth, geo_coat, geo_hair, geo_head, geo_hair2
from charlib import ensure_collection, join

t0 = time.time()
for m in (charlib, matlib, dims, geo_body, geo_cloth, geo_coat, geo_hair, geo_head, geo_hair2):
    importlib.reload(m)
from matlib import make_materials
import geo_body as GB, geo_cloth as GC, geo_coat as GK, geo_hair as GH, geo_head as GF, geo_hair2 as GH2

# --- clean scene -------------------------------------------------------------
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.unit_settings.system = 'METRIC'
scene.unit_settings.scale_length = 1.0
scene.render.fps = 24

C_CHAR = ensure_collection('CHARACTER')
C_HAIR = ensure_collection('HAIR')
C_CLOTH = ensure_collection('CLOTH')
C_RIG = ensure_collection('RIG')
C_ACT = ensure_collection('ACTIONS')
C_SCENE = ensure_collection('SCENE')

M = make_materials()

# --- body ---------------------------------------------------------------------
torso = GB.build_torso(C_CHAR, M)
limbs = GB.build_limbs_skin(C_CHAR, M)
head_objs = GF.build_face(C_CHAR, M)
print('body done', time.time() - t0)

# --- cloth ---------------------------------------------------------------------
trousers = GC.build_trousers(C_CHAR, M)
print('trousers', time.time() - t0)
boots = GC.build_boots(C_CHAR, M)
print('boots', time.time() - t0)
gloves = GC.build_gloves(C_CHAR, M)
print('gloves', time.time() - t0)
shirt = GC.build_shirt(C_CHAR, M)
print('shirt', time.time() - t0)
waistcoat = GC.build_waistcoat(C_CHAR, M)
print('waistcoat', time.time() - t0)

coat_parts = []
coat_parts.append(GK.build_coat_shell(C_CLOTH, M))
print('coat shell', time.time() - t0)
coat_parts += GK.build_collar(C_CLOTH, M)
coat_parts += GK.build_lapels(C_CLOTH, M)
coat_parts += GK.build_studs(C_CLOTH, M)
coat_parts += GK.build_rose(C_CLOTH, M)
coat_parts += GK.build_shreds(C_CLOTH, M)
print('coat details+shreds', time.time() - t0)
coat_parts += GK.build_sleeves(C_CLOTH, M)
coat_parts += GK.build_back_details(C_CLOTH, M)
print('coat back+sleeves', time.time() - t0)
necklace = join(GK.build_necklace(C_CHAR, M), 'Necklace', C_CHAR)

# keep coat trunk (shell/collar/lapels) and small hardware separate for sim
coat_shell = coat_parts[0]

hair = GH2.build_hair(C_HAIR, M)
print('hair', time.time() - t0)

out = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'out')
os.makedirs(out, exist_ok=True)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(out, 'geo_only.blend'))

stats = {}
for o in bpy.data.objects:
    if o.type == 'MESH':
        stats[o.name] = (len(o.data.vertices), len(o.data.polygons))
print('OBJECTS', len(stats))
for k, v in sorted(stats.items()):
    print('  ', k, v)
print('TOTAL verts', sum(v[0] for v in stats.values()), 'faces', sum(v[1] for v in stats.values()))
print('BUILD_TIME %.1fs' % (time.time() - t0))
