import io

p = 'matlib.py'
s = io.open(p, encoding='utf-8').read()

# ---- skin: realistic SSS, pores, subtle veins ----
start = s.index("    # ---- SKIN: very pale lavender-gray")
end = s.index("    # ---- FACE: brows, lashes, mouth")
new_skin = '''    # ---- SKIN: fair pale with cool undertone, SSS, pores, subtle veins ----
    m, nt, b = new_mat('MAT_Skin')
    _set(b, 'Base Color', srgb('#d6c6c4'))
    _set(b, 'Roughness', 0.46)
    _set(b, 'Specular IOR Level', 0.36)
    _set(b, 'Subsurface Weight', 0.22)
    _set(b, 'Subsurface Radius', (1.0, 0.28, 0.14))
    _set(b, 'Subsurface Scale', 0.012)
    _set(b, 'Coat Weight', 0.0)
    tc = _texcoord(nt)
    pn = nt.nodes.new('ShaderNodeTexNoise'); pn.location = (-660, -200)
    pn.inputs['Scale'].default_value = 950.0; pn.inputs['Detail'].default_value = 3.0
    nt.links.new(tc.outputs['Object'], pn.inputs['Vector'])
    pv = nt.nodes.new('ShaderNodeTexVoronoi'); pv.location = (-660, -420)
    pv.feature = 'F1'; pv.inputs['Scale'].default_value = 1500.0
    nt.links.new(tc.outputs['Object'], pv.inputs['Vector'])
    pmix = nt.nodes.new('ShaderNodeMath'); pmix.operation = 'ADD'; pmix.location = (-440, -300)
    nt.links.new(pn.outputs['Fac'], pmix.inputs[0]); nt.links.new(pv.outputs['Distance'], pmix.inputs[1])
    _bump(nt, b, pmix.outputs[0], 0.16, 0.0012)
    vn = nt.nodes.new('ShaderNodeTexNoise'); vn.location = (-660, 420)
    vn.inputs['Scale'].default_value = 55.0; vn.inputs['Detail'].default_value = 5.0
    vn.inputs['Distortion'].default_value = 2.2
    mpv = nt.nodes.new('ShaderNodeMapping'); mpv.location = (-860, 480)
    mpv.inputs['Scale'].default_value = (1.0, 1.0, 3.4)
    nt.links.new(tc.outputs['Object'], mpv.inputs['Vector'])
    nt.links.new(mpv.outputs['Vector'], vn.inputs['Vector'])
    vr = _ramp(nt, [(0.42, (0, 0, 0, 1)), (0.60, (0.55, 0.55, 0.55, 1)), (0.72, (0, 0, 0, 1))], (-440, 420))
    nt.links.new(vn.outputs['Fac'], vr.inputs['Fac'])
    mx = nt.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.location = (-160, 300)
    mx.inputs['A'].default_value = srgb('#d6c6c4')
    mx.inputs['B'].default_value = srgb('#9b93b4')
    nt.links.new(vr.outputs['Color'], mx.inputs['Factor'])
    nt.links.new(mx.outputs['Result'], b.inputs['Base Color'])
    M['skin'] = m

    # ---- LIPS: pale natural, slightly cool rose, SSS, matte-satin ----------
    m, nt, b = new_mat('MAT_Lips')
    _set(b, 'Base Color', srgb('#b98a8c'))
    _set(b, 'Roughness', 0.36)
    _set(b, 'Specular IOR Level', 0.42)
    _set(b, 'Subsurface Weight', 0.30)
    _set(b, 'Subsurface Radius', (1.0, 0.25, 0.18))
    _set(b, 'Subsurface Scale', 0.010)
    tc = _texcoord(nt)
    ln = nt.nodes.new('ShaderNodeTexNoise'); ln.location = (-620, -200)
    ln.inputs['Scale'].default_value = 1800.0; ln.inputs['Detail'].default_value = 2.0
    nt.links.new(tc.outputs['Object'], ln.inputs['Vector'])
    _bump(nt, b, ln.outputs['Fac'], 0.22, 0.0008)
    M['lips'] = m

'''
s = s[:start] + new_skin + s[end:]

# ---- sclera + cornea ----
old_sclera = s[s.index("    # ---- eye sclera (cool white)"):s.index("    # ---- IRIS: emissive")]
new_sclera = '''    # ---- eye sclera: wet, slightly warm white --------------------------------
    m, nt, b = new_mat('MAT_EyeSclera')
    _set(b, 'Base Color', srgb('#e8e2df'))
    _set(b, 'Roughness', 0.06)
    _set(b, 'Specular IOR Level', 0.6)
    _set(b, 'Coat Weight', 0.6)
    _set(b, 'Coat Roughness', 0.02)
    M['sclera'] = m

    # ---- cornea: transparent wet dome over the iris --------------------------
    m, nt, b = new_mat('MAT_Cornea')
    _set(b, 'Base Color', (1, 1, 1, 1))
    _set(b, 'Roughness', 0.02)
    _set(b, 'IOR', 1.376)
    _set(b, 'Alpha', 0.12)
    try:
        m.surface_render_method = 'BLENDED'
    except Exception:
        pass
    M['cornea'] = m

'''
s = s.replace(old_sclera, new_sclera)
s = s.replace("        _set(b, 'Emission Strength', 4.2)\n        _set(b, 'Roughness', 0.18)",
              "        _set(b, 'Emission Strength', 2.6)\n        _set(b, 'Roughness', 0.20)")

# ---- extra materials ----
extra_mats = '''    # ---- BROW / LASH strands: soft matte black-brown --------------------------
    m, nt, b = new_mat('MAT_BrowLash')
    _set(b, 'Base Color', srgb('#0d0a0c'))
    _set(b, 'Roughness', 0.5)
    _set(b, 'Specular IOR Level', 0.3)
    M['browlash'] = m

    # ---- HAIR CARD: alpha strand texture, matte with subtle violet sheen ----
    m, nt, b = new_mat('MAT_HairCard')
    hair_img = None
    try:
        hair_img = make_hair_alpha_texture(256, 512)
    except Exception as e:
        print('hair texture failed', e)
    if hair_img is not None:
        tex = nt.nodes.new('ShaderNodeTexImage'); tex.location = (-420, 80)
        tex.image = hair_img
        uv = nt.nodes.new('ShaderNodeUVMap'); uv.location = (-640, 80)
        nt.links.new(uv.outputs['UV'], tex.inputs['Vector'])
        lw = nt.nodes.new('ShaderNodeLayerWeight'); lw.location = (-620, 300)
        lw.inputs['Blend'].default_value = 0.30
        ramp = _ramp(nt, [(0.0, srgb('#07060b')), (0.65, srgb('#0c0a16')), (1.0, srgb('#241c44'))], (-420, 300))
        nt.links.new(lw.outputs['Facing'], ramp.inputs['Fac'])
        nt.links.new(ramp.outputs['Color'], b.inputs['Base Color'])
        nt.links.new(tex.outputs['Color'], b.inputs['Alpha'])
        _set(b, 'Roughness', 0.5)
        _set(b, 'Specular IOR Level', 0.32)
        _set(b, 'Sheen Weight', 0.3)
        _set(b, 'Sheen Tint', srgb('#4a3fc0'))
        try:
            m.surface_render_method = 'BLENDED'
        except Exception:
            pass
        try:
            m.use_backface_culling = False
        except Exception:
            pass
    M['haircard'] = m

    # ---- SCALP / ROOT SHADOW: dark matte under the hair ------------------------
    m, nt, b = new_mat('MAT_Scalp')
    _set(b, 'Base Color', srgb('#0b0810'))
    _set(b, 'Roughness', 0.65)
    M['scalp'] = m

    # ---- TEAR DUCT / WATERLINE ------------------------------------------------
    m, nt, b = new_mat('MAT_Tear')
    _set(b, 'Base Color', srgb('#b77e83'))
    _set(b, 'Roughness', 0.15)
    _set(b, 'Coat Weight', 0.5)
    M['tear'] = m

'''
s = s.replace("    m, nt, b = new_mat('MAT_CreaseShadow')", extra_mats + "    m, nt, b = new_mat('MAT_CreaseShadow')")

gen = '''

def make_hair_alpha_texture(w=256, h=512):
    """Strand alpha card: vertical strands (u across, v along, row 0 = tip .. row h-1 = root)."""
    import numpy as np, os, math
    out_dir = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'out')
    os.makedirs(out_dir, exist_ok=True)
    path = os.path.join(out_dir, 'hair_card_strands.png')
    rng = np.random.default_rng(11)
    u = (np.arange(w)[None, :] + 0.5) / w
    v = (np.arange(h)[:, None] + 0.5) / h
    alpha = np.zeros((h, w), dtype=np.float32)
    for k in range(90):
        u0 = rng.uniform(0.02, 0.98)
        width = rng.uniform(0.004, 0.012)
        drift = rng.uniform(-0.08, 0.08)
        v0 = rng.uniform(0.0, 0.25)
        v1 = rng.uniform(0.70, 1.0)
        shade = rng.uniform(0.45, 1.0)
        uc = u0 + drift * (v - 0.5)
        line = np.exp(-0.5 * ((u - uc) / width) ** 2) * shade
        ramp_v = np.clip((v - v0) / 0.08, 0, 1) * np.clip((v1 - v) / 0.18, 0, 1)
        alpha = np.maximum(alpha, line * ramp_v)
    edge = np.clip(u / 0.06, 0, 1) * np.clip((1 - u) / 0.06, 0, 1)
    alpha = np.clip(alpha * edge * 1.15, 0, 1)
    img = bpy.data.images.new('HAIRCARD_tex', w, h, alpha=False)
    px = np.ones((h, w, 4), dtype=np.float32)
    px[:, :, 0:3] = 1.0
    px[:, :, 3] = alpha
    img.pixels.foreach_set(px.ravel())
    img.filepath_raw = path
    img.file_format = 'PNG'
    img.save()
    try:
        img.pack()
    except Exception:
        pass
    return img
'''
s = s.replace("\n\n# --------------------------------------------------------------------------\ndef make_materials():",
              gen + "\n\n# --------------------------------------------------------------------------\ndef make_materials():")
io.open(p, 'w', encoding='utf-8').write(s)
print('matlib patched')
