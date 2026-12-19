import io

# ============================ matlib.py ============================
p = 'matlib.py'
s = io.open(p, encoding='utf-8').read()

# ---- new SKIN + LIPS blocks ----
start = s.index("    # ---- SKIN: fair pale with cool undertone")
end = s.index("    # ---- FACE: brows, lashes, mouth")
new_skin = '''    # ---- SKIN: pale with cool undertone, Random-Walk SSS, tonal masks, pores ----
    def _mask(nt, coord, center, r_in, r_out, loc):
        vm = nt.nodes.new('ShaderNodeVectorMath'); vm.operation = 'DISTANCE'; vm.location = loc
        nt.links.new(coord, vm.inputs[0]); vm.inputs[1].default_value = center
        mr = nt.nodes.new('ShaderNodeMapRange'); mr.location = (loc[0] + 180, loc[1])
        mr.clamp = True
        mr.inputs['From Min'].default_value = r_in; mr.inputs['From Max'].default_value = r_out
        mr.inputs['To Min'].default_value = 1.0; mr.inputs['To Max'].default_value = 0.0
        nt.links.new(vm.outputs['Value'], mr.inputs['Value'])
        return mr.outputs['Result']

    def _maxs(nt, socks, loc):
        cur = socks[0]
        for i, sk in enumerate(socks[1:]):
            m = nt.nodes.new('ShaderNodeMath'); m.operation = 'MAXIMUM'
            m.location = (loc[0] + i * 150, loc[1])
            nt.links.new(cur, m.inputs[0]); nt.links.new(sk, m.inputs[1])
            cur = m.outputs[0]
        return cur

    m, nt, b = new_mat('MAT_Skin')
    tc = _texcoord(nt, (-1500, 200))
    oc = tc.outputs['Object']
    # warm zones: cheeks, nose, ears, chin
    warm = _maxs(nt, [
        _mask(nt, oc, (0.047, -0.072, 1.652), 0.014, 0.040, (-1200, 620)),
        _mask(nt, oc, (-0.047, -0.072, 1.652), 0.014, 0.040, (-1200, 540)),
        _mask(nt, oc, (0.0, -0.090, 1.644), 0.008, 0.026, (-1200, 460)),
        _mask(nt, oc, (0.078, 0.012, 1.668), 0.008, 0.030, (-1200, 380)),
        _mask(nt, oc, (-0.078, 0.012, 1.668), 0.008, 0.030, (-1200, 300)),
        _mask(nt, oc, (0.0, -0.068, 1.590), 0.008, 0.028, (-1200, 220)),
    ], (-860, 420))
    # darker/redder zones: under the eyes, temples
    dark = _maxs(nt, [
        _mask(nt, oc, (0.033, -0.080, 1.6505), 0.005, 0.022, (-1200, 120)),
        _mask(nt, oc, (-0.033, -0.080, 1.6505), 0.005, 0.022, (-1200, 40)),
        _mask(nt, oc, (0.061, -0.008, 1.722), 0.008, 0.034, (-1200, -40)),
        _mask(nt, oc, (-0.061, -0.008, 1.722), 0.008, 0.034, (-1200, -120)),
    ], (-860, -40))
    base_col = srgb('#cdc0c3')
    warm_col = srgb('#d6a8a2')
    dark_col = srgb('#a98b92')
    m_warm = nt.nodes.new('ShaderNodeMath'); m_warm.operation = 'MULTIPLY'; m_warm.location = (-560, 380)
    nt.links.new(warm, m_warm.inputs[0]); m_warm.inputs[1].default_value = 0.55
    mix1 = nt.nodes.new('ShaderNodeMix'); mix1.data_type = 'RGBA'; mix1.location = (-360, 360)
    mix1.inputs['A'].default_value = base_col
    mix1.inputs['B'].default_value = warm_col
    nt.links.new(m_warm.outputs[0], mix1.inputs['Factor'])
    m_dark = nt.nodes.new('ShaderNodeMath'); m_dark.operation = 'MULTIPLY'; m_dark.location = (-560, 40)
    nt.links.new(dark, m_dark.inputs[0]); m_dark.inputs[1].default_value = 0.55
    mix2 = nt.nodes.new('ShaderNodeMix'); mix2.data_type = 'RGBA'; mix2.location = (-140, 300)
    mix2.inputs['B'].default_value = dark_col
    nt.links.new(mix1.outputs['Result'], mix2.inputs['A'])
    nt.links.new(m_dark.outputs[0], mix2.inputs['Factor'])
    # subtle mottled tonal variation (low contrast)
    mot = nt.nodes.new('ShaderNodeTexNoise'); mot.location = (-560, 620)
    mot.inputs['Scale'].default_value = 11.0; mot.inputs['Detail'].default_value = 4.0
    nt.links.new(oc, mot.inputs['Vector'])
    motr = nt.nodes.new('ShaderNodeMapRange'); motr.location = (-380, 620); motr.clamp = True
    motr.inputs['From Min'].default_value = 0.34; motr.inputs['From Max'].default_value = 0.66
    nt.links.new(mot.outputs['Fac'], motr.inputs['Value'])
    m_mot = nt.nodes.new('ShaderNodeMath'); m_mot.operation = 'MULTIPLY'; m_mot.location = (-200, 620)
    nt.links.new(motr.outputs['Result'], m_mot.inputs[0]); m_mot.inputs[1].default_value = 0.22
    mix3 = nt.nodes.new('ShaderNodeMix'); mix3.data_type = 'RGBA'; mix3.location = (60, 340)
    mix3.inputs['B'].default_value = srgb('#b3a5ab')
    nt.links.new(mix2.outputs['Result'], mix3.inputs['A'])
    nt.links.new(m_mot.outputs[0], mix3.inputs['Factor'])
    nt.links.new(mix3.outputs['Result'], b.inputs['Base Color'])
    # Principled settings + Random-Walk SSS
    _set(b, 'Roughness', 0.48)
    _set(b, 'Specular IOR Level', 0.30)
    _set(b, 'Subsurface Weight', 0.40)
    _set(b, 'Subsurface Radius', (1.0, 0.30, 0.15))
    _set(b, 'Subsurface Scale', 0.014)
    try:
        b.subsurface_method = 'RANDOM_WALK'
    except Exception as e:
        try:
            b.subsurface_method = 'RANDOM_WALK_SKIN'
        except Exception as e2:
            print('sss method err', e, e2)
    _set(b, 'Coat Weight', 0.0)
    try:
        m.use_sss_translucency = False
    except Exception:
        pass
    # micro pores: very fine voronoi + noise, low strength (no wrinkled-paper look)
    pv = nt.nodes.new('ShaderNodeTexVoronoi'); pv.location = (-660, -320)
    pv.feature = 'F1'; pv.inputs['Scale'].default_value = 2600.0
    nt.links.new(oc, pv.inputs['Vector'])
    pn = nt.nodes.new('ShaderNodeTexNoise'); pn.location = (-660, -520)
    pn.inputs['Scale'].default_value = 1500.0; pn.inputs['Detail'].default_value = 2.0
    nt.links.new(oc, pn.inputs['Vector'])
    pmix = nt.nodes.new('ShaderNodeMath'); pmix.operation = 'ADD'; pmix.location = (-440, -400)
    nt.links.new(pv.outputs['Distance'], pmix.inputs[0]); nt.links.new(pn.outputs['Fac'], pmix.inputs[1])
    _bump(nt, b, pmix.outputs[0], 0.07, 0.0004)
    # roughness variation 0.42..0.54
    rn = nt.nodes.new('ShaderNodeTexNoise'); rn.location = (-660, -720)
    rn.inputs['Scale'].default_value = 26.0; rn.inputs['Detail'].default_value = 3.0
    nt.links.new(oc, rn.inputs['Vector'])
    rr = nt.nodes.new('ShaderNodeMapRange'); rr.location = (-440, -720); rr.clamp = True
    rr.inputs['From Min'].default_value = 0.36; rr.inputs['From Max'].default_value = 0.64
    rr.inputs['To Min'].default_value = 0.42; rr.inputs['To Max'].default_value = 0.54
    nt.links.new(rn.outputs['Fac'], rr.inputs['Value'])
    nt.links.new(rr.outputs['Result'], b.inputs['Roughness'])
    M['skin'] = m

    # ---- LIPS: desaturated, only slightly pinker than skin, vertical texture ----
    m, nt, b = new_mat('MAT_Lips')
    tc = _texcoord(nt, (-900, 0))
    oc = tc.outputs['Object']
    lm = nt.nodes.new('ShaderNodeMapping'); lm.location = (-700, 140)
    lm.inputs['Scale'].default_value = (1500.0, 70.0, 120.0)
    nt.links.new(oc, lm.inputs['Vector'])
    ln = nt.nodes.new('ShaderNodeTexNoise'); ln.location = (-480, 140)
    ln.inputs['Scale'].default_value = 1.0; ln.inputs['Detail'].default_value = 2.0
    nt.links.new(lm.outputs['Vector'], ln.inputs['Vector'])
    # darker toward the seam (object-space z near 1.6088)
    sep = nt.nodes.new('ShaderNodeSeparateXYZ'); sep.location = (-700, -160)
    nt.links.new(oc, sep.inputs['Vector'])
    dz = nt.nodes.new('ShaderNodeMath'); dz.operation = 'SUBTRACT'; dz.location = (-520, -160)
    nt.links.new(sep.outputs['Z'], dz.inputs[0]); dz.inputs[1].default_value = 1.6088
    ab = nt.nodes.new('ShaderNodeMath'); ab.operation = 'ABSOLUTE'; ab.location = (-360, -160)
    nt.links.new(dz.outputs[0], ab.inputs[0])
    seamr = nt.nodes.new('ShaderNodeMapRange'); seamr.location = (-200, -160); seamr.clamp = True
    seamr.inputs['From Min'].default_value = 0.0006; seamr.inputs['From Max'].default_value = 0.0030
    seamr.inputs['To Min'].default_value = 1.0; seamr.inputs['To Max'].default_value = 0.0
    nt.links.new(ab.outputs[0], seamr.inputs['Value'])
    lmix = nt.nodes.new('ShaderNodeMix'); lmix.data_type = 'RGBA'; lmix.location = (40, 120)
    lmix.inputs['A'].default_value = srgb('#c09a9c')
    lmix.inputs['B'].default_value = srgb('#9c7478')
    nt.links.new(seamr.outputs['Result'], lmix.inputs['Factor'])
    nt.links.new(lmix.outputs['Result'], b.inputs['Base Color'])
    _set(b, 'Roughness', 0.44)
    _set(b, 'Specular IOR Level', 0.34)
    _set(b, 'Subsurface Weight', 0.42)
    _set(b, 'Subsurface Radius', (1.0, 0.26, 0.16))
    _set(b, 'Subsurface Scale', 0.008)
    try:
        b.subsurface_method = 'RANDOM_WALK'
    except Exception:
        pass
    _bump(nt, b, ln.outputs['Fac'], 0.32, 0.0005)
    M['lips'] = m

'''
s = s[:start] + new_skin + s[end:]

# ---- sclera slightly less bright ----
s = s.replace("    _set(b, 'Base Color', srgb('#e8e2df'))\n    _set(b, 'Roughness', 0.06)", "    _set(b, 'Base Color', srgb('#ddd5d1'))\n    _set(b, 'Roughness', 0.06)")

# ---- iris emission / gloss ----
s = s.replace("        _set(b, 'Emission Strength', 2.6)\n        _set(b, 'Roughness', 0.20)", "        _set(b, 'Emission Strength', 3.4)\n        _set(b, 'Roughness', 0.30)\n        _set(b, 'Specular IOR Level', 0.25)")

# ---- iris texture colours: saturated crimson ----
s = s.replace("    deep = np.array([0.42, 0.012, 0.045], dtype=np.float32)\n    mid = np.array([0.62, 0.025, 0.060], dtype=np.float32)\n    hot = np.array([1.00, 0.30, 0.07], dtype=np.float32)\n    dark = np.array([0.035, 0.006, 0.012], dtype=np.float32)",
              "    deep = np.array([0.74, 0.018, 0.045], dtype=np.float32)\n    mid = np.array([0.94, 0.040, 0.070], dtype=np.float32)\n    hot = np.array([1.00, 0.34, 0.06], dtype=np.float32)\n    dark = np.array([0.030, 0.004, 0.008], dtype=np.float32)")

# ---- extra face materials, inserted before the BROW / LASH block ----
extra = '''    # ---- EAR INNER (warm, darker skin tone with strong SSS) -----------------
    m, nt, b = new_mat('MAT_EarInner')
    _set(b, 'Base Color', srgb('#b9898c'))
    _set(b, 'Roughness', 0.5)
    _set(b, 'Subsurface Weight', 0.45)
    _set(b, 'Subsurface Radius', (1.0, 0.30, 0.16))
    _set(b, 'Subsurface Scale', 0.008)
    try:
        b.subsurface_method = 'RANDOM_WALK'
    except Exception:
        pass
    M['earinner'] = m

    # ---- NOSTRIL INTERIOR ------------------------------------------------------
    m, nt, b = new_mat('MAT_Nostril')
    _set(b, 'Base Color', srgb('#2e1216'))
    _set(b, 'Roughness', 0.6)
    _set(b, 'Subsurface Weight', 0.15)
    _set(b, 'Subsurface Radius', (1.0, 0.25, 0.15))
    _set(b, 'Subsurface Scale', 0.004)
    M['nostril'] = m

    # ---- LIP SEAM (darker line where the lips meet) ---------------------------
    m, nt, b = new_mat('MAT_LipSeam')
    _set(b, 'Base Color', srgb('#6f4c52'))
    _set(b, 'Roughness', 0.5)
    _set(b, 'Subsurface Weight', 0.2)
    _set(b, 'Subsurface Scale', 0.005)
    M['lipseam'] = m

    # ---- BROW CARD: hair-card brows with a soft strand texture ----------------
    m, nt, b = new_mat('MAT_BrowCard')
    _set(b, 'Base Color', srgb('#130f12'))
    _set(b, 'Roughness', 0.55)
    _set(b, 'Specular IOR Level', 0.25)
    try:
        b2 = make_hair_alpha_texture(128, 256)
    except Exception:
        b2 = None
    if b2 is not None:
        tex = nt.nodes.new('ShaderNodeTexImage'); tex.location = (-420, 80)
        tex.image = b2
        uv = nt.nodes.new('ShaderNodeUVMap'); uv.location = (-640, 80)
        nt.links.new(uv.outputs['UV'], tex.inputs['Vector'])
        nt.links.new(tex.outputs['Color'], b.inputs['Alpha'])
        try:
            m.surface_render_method = 'BLENDED'
        except Exception:
            pass
        try:
            m.use_backface_culling = False
        except Exception:
            pass
    M['browcard'] = m

'''
s = s.replace("    # ---- BROW / LASH strands: soft matte black-brown --------------------------", extra + "    # ---- BROW / LASH strands: soft matte black-brown --------------------------")
# browlash slightly softer
s = s.replace("    m, nt, b = new_mat('MAT_BrowLash')\n    _set(b, 'Base Color', srgb('#0d0a0c'))\n    _set(b, 'Roughness', 0.5)",
              "    m, nt, b = new_mat('MAT_BrowLash')\n    _set(b, 'Base Color', srgb('#171214'))\n    _set(b, 'Roughness', 0.58)")
# scalp material less black (reads as roots, not a patch)
s = s.replace("    m, nt, b = new_mat('MAT_Scalp')\n    _set(b, 'Base Color', srgb('#0b0810'))", "    m, nt, b = new_mat('MAT_Scalp')\n    _set(b, 'Base Color', srgb('#1a1418'))")

# ---- hair alpha texture: root/tip/edge fades ----
s = s.replace("""    edge = np.clip(u / 0.06, 0, 1) * np.clip((1 - u) / 0.06, 0, 1)
    alpha = np.clip(alpha * edge * 1.15, 0, 1)""",
"""    alpha *= (np.clip(v / 0.10, 0, 1) ** 1.2) * np.clip((0.99 - v) / 0.10, 0, 1)
    edge = (np.clip(u / 0.16, 0, 1) * np.clip((1 - u) / 0.16, 0, 1)) ** 1.5
    alpha = np.clip(alpha * edge * 1.4, 0, 1)""")
io.open(p, 'w', encoding='utf-8').write(s)
print('matlib patched')

# ============================ geo_face.py (nostrils) ============================
p = 'geo_face.py'
s = io.open(p, encoding='utf-8').read()
start = s.index("    # alar wings, columella, and shaped nostril openings")
end = s.index("    return join(parts, 'Nose', coll)")
new_nose = '''    # alar wings + realistic nostril openings (skin rim + recessed dark cavity) + columella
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
'''
s = s[:start] + new_nose + s[end:]
io.open(p, 'w', encoding='utf-8').write(s)
print('geo_face nostrils patched')

# ============================ face_rig.py (softer expression) ============================
p = 'face_rig.py'
s = io.open(p, encoding='utf-8').read()
s = s.replace("rot_world(rig, f'LID_UP.{s}', rx=blink_deg + squint_deg * 0.9, frame=f)",
              "rot_world(rig, f'LID_UP.{s}', rx=blink_deg + squint_deg * 0.30, frame=f)")
s = s.replace("rot_world(rig, f'LID_LOW.{s}', rx=-squint_deg * 0.7, frame=f)",
              "rot_world(rig, f'LID_LOW.{s}', rx=-squint_deg * 0.85, frame=f)")
reps = [
    ("        e['furrow'] = 0.30 + 0.08 * math.sin(t * math.tau * 2)\n        e['squint'] = 0.06",
     "        e['furrow'] = 0.10 + 0.04 * math.sin(t * math.tau * 2)\n        e['squint'] = 0.16"),
    ("        e['furrow'] = 0.42\n        e['squint'] = 0.10", "        e['furrow'] = 0.16\n        e['squint'] = 0.15"),
    ("        e['furrow'] = 0.80\n        e['squint'] = 0.45\n        e['snarl'] = 0.28\n        e['jaw'] = 0.20",
     "        e['furrow'] = 0.42\n        e['squint'] = 0.30\n        e['snarl'] = 0.18\n        e['jaw'] = 0.16"),
    ("        e['furrow'] = 0.52\n        e['squint'] = 0.16", "        e['furrow'] = 0.20\n        e['squint'] = 0.15"),
    ("        e['furrow'] = 0.55 + 0.35 * launch + 0.25 * apex - 0.35 * land", "        e['furrow'] = 0.30 + 0.25 * launch + 0.20 * apex - 0.25 * land"),
    ("        e['snarl'] = 0.25 * launch", "        e['snarl'] = 0.16 * launch"),
    ("        e['furrow'] = 0.88\n        e['squint'] = 0.45 + 0.06 * math.sin(t * math.tau * 2)\n        e['snarl'] = 0.32\n        e['jaw'] = 0.22",
     "        e['furrow'] = 0.52\n        e['squint'] = 0.32 + 0.05 * math.sin(t * math.tau * 2)\n        e['snarl'] = 0.20\n        e['jaw'] = 0.18"),
    ("        e['furrow'] = 0.55 + 0.35 * wind + 0.45 * strike\n        e['snarl'] = 0.35 * wind + 0.95 * strike",
     "        e['furrow'] = 0.42 + 0.25 * wind + 0.35 * strike\n        e['snarl'] = 0.30 * wind + 0.85 * strike"),
]
for a, b2 in reps:
    if a not in s:
        print('WARN expr pattern not found:', a[:50])
    s = s.replace(a, b2)
io.open(p, 'w', encoding='utf-8').write(s)
print('face_rig patched')
