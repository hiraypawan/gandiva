import io

# ---------------- build_geo.py ----------------
p = 'build_geo.py'
s = io.open(p, encoding='utf-8').read()
s = s.replace("import charlib, matlib, dims, geo_body, geo_cloth, geo_coat, geo_hair",
              "import charlib, matlib, dims, geo_body, geo_cloth, geo_coat, geo_hair, geo_face, geo_hair2")
s = s.replace("for m in (charlib, matlib, dims, geo_body, geo_cloth, geo_coat, geo_hair):",
              "for m in (charlib, matlib, dims, geo_body, geo_cloth, geo_coat, geo_hair, geo_face, geo_hair2):")
s = s.replace("import geo_body as GB, geo_cloth as GC, geo_coat as GK, geo_hair as GH",
              "import geo_body as GB, geo_cloth as GC, geo_coat as GK, geo_hair as GH, geo_face as GF, geo_hair2 as GH2")
s = s.replace("head_objs = GB.build_head(C_CHAR, M)", "head_objs = GF.build_face(C_CHAR, M)")
s = s.replace("hair = GH.build_hair(C_HAIR, M)", "hair = GH2.build_hair(C_HAIR, M)")
io.open(p, 'w', encoding='utf-8').write(s)

# ---------------- rig.py ----------------
p = 'rig.py'
s = io.open(p, encoding='utf-8').read()
s = s.replace("    'Nose': HEAD + NECK[:1],\n    'NoseBridge': HEAD,",
              "    'Nose': HEAD + NECK[:1],\n    'NoseBridge': HEAD,\n    'Lips': HEAD,\n    'EyeBalls': HEAD,\n    'Eyelids': HEAD,\n    'Lashes': HEAD,\n    'Brows': HEAD,\n    'Jaw': HEAD,")
s = s.replace("""        if key in ('FaceDetails', 'Ears', 'Nose', 'NoseBridge'):""",
              """        if key in ('FaceDetails', 'Ears', 'Nose', 'NoseBridge', 'Lips', 'EyeBalls', 'Eyelids', 'Lashes', 'Brows'):""")
io.open(p, 'w', encoding='utf-8').write(s)

# ---------------- finalize.py ----------------
p = 'finalize.py'
s = io.open(p, encoding='utf-8').read()
s = s.replace("        if ob.type != 'MESH' or ob.name == 'FaceDetails':\n            continue",
              "        if ob.type != 'MESH':\n            continue")
lod_code = '''# ---- LODs (merged, decimated best-pose proxies) ------------------------------
import bmesh
c_lod = ensure_collection('LODS')
for ob in list(c_lod.objects):
    bpy.data.objects.remove(ob, do_unlink=True)
tri_hero = 0
for cname in ('CHARACTER', 'HAIR', 'CLOTH'):
    col = bpy.data.collections.get(cname)
    if col:
        for ob in col.objects:
            if ob.type == 'MESH':
                tri_hero += sum(len(p.vertices) - 2 for p in ob.data.polygons)
print('HERO_TRIS', tri_hero)
for lodname, ratio in (('LOD1', 0.45), ('LOD2', 0.18)):
    dups = []
    bpy.ops.object.select_all(action='DESELECT')
    for cname in ('CHARACTER', 'HAIR', 'CLOTH'):
        col = bpy.data.collections.get(cname)
        if col is None:
            continue
        for ob in list(col.objects):
            if ob.type != 'MESH':
                continue
            d = ob.copy()
            d.data = ob.data.copy()
            c_lod.objects.link(d)
            d.name = 'tmp_' + ob.name
            d.parent = None
            for m in list(d.modifiers):
                if m.type == 'ARMATURE':
                    d.modifiers.remove(m)
            dec = d.modifiers.new('Decimate', 'DECIMATE')
            dec.ratio = ratio
            bpy.context.view_layer.objects.active = d
            d.select_set(True)
            bpy.ops.object.modifier_apply(modifier='Decimate')
            d.select_set(False)
            dups.append(d)
    lod = join(dups, lodname, c_lod)
    tris = sum(len(p.vertices) - 2 for p in lod.data.polygons)
    print('LOD', lodname, 'tris', tris)

'''
s = s.replace("# ---- documentation text blocks ---------------------------------------------",
              lod_code + "# ---- documentation text blocks ---------------------------------------------")
s = s.replace("""rig.animation_data.action = None
# hard reset of the pose so the saved file opens in a clean A-pose""",
              """# LODs are built from the clean A-pose geometry (before any pose is applied)
rig.animation_data.action = None
# hard reset of the pose so the saved file opens in a clean A-pose""")
io.open(p, 'w', encoding='utf-8').write(s)

# ---------------- render_face.py ----------------
p = 'render_face.py'
s = io.open(p, encoding='utf-8').read()
s = s.replace("""    for oname in ('Head', 'Nose', 'NoseBridge', 'FaceDetails', 'Ears', 'Hair'):""",
              """    for oname in ('Head', 'Nose', 'NoseBridge', 'Lips', 'Eyelids', 'Lashes', 'Brows', 'EyeBalls', 'Ears', 'Hair'):""")
io.open(p, 'w', encoding='utf-8').write(s)
print('patched build_geo/rig/finalize/render_face')
