"""Procedural materials for the gothic vampire noble (no external textures)."""
import bpy


def _set(node, name, value):
    if name in node.inputs:
        node.inputs[name].default_value = value


def new_mat(name):
    m = bpy.data.materials.get(name)
    if m:
        bpy.data.materials.remove(m)
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    out.location = (600, 0)
    bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled')
    bsdf.location = (260, 0)
    nt.links.new(bsdf.outputs['BSDF'], out.inputs['Surface'])
    return m, nt, bsdf


def srgb(hexstr):
    h = hexstr.lstrip('#')
    r, g, b = (int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4))
    # convert sRGB -> linear
    f = lambda c: c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return (f(r), f(g), f(b), 1.0)


def _math(nt, op, a=None, b=None, loc=(0, 0)):
    n = nt.nodes.new('ShaderNodeMath')
    n.operation = op
    n.location = loc
    if a is not None:
        if isinstance(a, (int, float)):
            n.inputs[0].default_value = a
        else:
            nt.links.new(a, n.inputs[0])
    if b is not None:
        if isinstance(b, (int, float)):
            n.inputs[1].default_value = b
        else:
            nt.links.new(b, n.inputs[1])
    return n


def _ramp(nt, stops, loc=(0, 0)):
    r = nt.nodes.new('ShaderNodeValToRGB')
    r.location = loc
    el = r.color_ramp.elements
    el[0].position = stops[0][0]
    el[0].color = stops[0][1]
    el[1].position = stops[-1][0]
    el[1].color = stops[-1][1]
    for pos, col in stops[1:-1]:
        e = el.new(pos)
        e.color = col
    return r


def _bump(nt, bsdf, height_socket, strength=0.25, distance=0.02, loc=(0, -260)):
    b = nt.nodes.new('ShaderNodeBump')
    b.location = loc
    b.inputs['Strength'].default_value = strength
    b.inputs['Distance'].default_value = distance
    nt.links.new(height_socket, b.inputs['Height'])
    nt.links.new(b.outputs['Normal'], bsdf.inputs['Normal'])
    return b


def _texcoord(nt, loc=(-900, 0)):
    n = nt.nodes.new('ShaderNodeTexCoord')
    n.location = loc
    return n



def make_iris_texture(size=512):
    """Procedural iris: deep crimson with radiating striations, bright orange-red
    peripupillary ring and a dark limbal ring. Saves a PNG and returns its path."""
    import numpy as np, os, math
    out_dir = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'out')
    os.makedirs(out_dir, exist_ok=True)
    path = os.path.join(out_dir, 'iris_striations.png')
    n = size
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    u = (xx + 0.5) / n * 2 - 1
    v = (yy + 0.5) / n * 2 - 1
    r = np.sqrt(u * u + v * v)
    th = np.arctan2(v, u)
    rng = np.random.default_rng(7)
    # radiating striations: sum of angular harmonics with radial drift
    stri = np.zeros_like(r)
    for k in range(14):
        freq = rng.integers(18, 64)
        phase = rng.uniform(0, math.tau)
        amp = rng.uniform(0.4, 1.0) / (1 + k * 0.25)
        drift = rng.uniform(-2.2, 2.2)
        stri += amp * np.sin(freq * th + phase + drift * r)
    stri = stri / np.abs(stri).max()
    fine = 0.5 + 0.5 * np.sin(140 * th + 3.0 * r + 2.0 * np.sin(9 * th))
    # radial colour stops: pupil -> orange-red ring -> crimson -> dark rim
    def smooth(a, b, x):
        t = np.clip((x - a) / (b - a), 0, 1)
        return t * t * (3 - 2 * t)
    pupil = 1 - smooth(0.26, 0.34, r)
    ring = smooth(0.26, 0.34, r) * (1 - smooth(0.42, 0.56, r))
    body = smooth(0.36, 0.52, r) * (1 - smooth(0.84, 0.98, r))
    limb = smooth(0.84, 0.99, r)
    # base deep crimson
    col = np.zeros((n, n, 3), dtype=np.float32)
    deep = np.array([0.58, 0.010, 0.024], dtype=np.float32)
    mid = np.array([0.82, 0.020, 0.032], dtype=np.float32)
    hot = np.array([0.98, 0.20, 0.030], dtype=np.float32)
    dark = np.array([0.018, 0.002, 0.004], dtype=np.float32)
    col += deep[None, None, :] * (1 - pupil[:, :, None])
    col = col * (1 - 0.55 * stri[:, :, None] * (0.4 + 0.6 * fine[:, :, None]))
    col = np.where(body[:, :, None] > 0.5, col, col)
    col = col * (1 - body[:, :, None]) + (col * 0.85 + mid[None, None, :] * 0.9 * (0.35 + 0.65 * (stri[:, :, None] * 0.5 + 0.5))) * body[:, :, None]
    col = col * (1 - ring[:, :, None] * 0.85) + hot[None, None, :] * ring[:, :, None] * 0.85 * (0.75 + 0.25 * (stri[:, :, None] * 0.5 + 0.5))
    col = col * (1 - pupil[:, :, None]) + dark[None, None, :] * pupil[:, :, None]
    col = col * (1 - limb[:, :, None] * 0.92) + dark[None, None, :] * limb[:, :, None] * 0.92
    # soft outer edge (disc outside r>1 is masked by geometry)
    col = np.clip(col, 0, 1)
    img = bpy.data.images.new('IRIS_tex', n, n, alpha=False)
    px = np.ones((n, n, 4), dtype=np.float32)
    px[:, :, 0:3] = col[::-1, :, :]      # image rows are bottom-up
    img.pixels.foreach_set(px.ravel())
    img.filepath_raw = path
    img.file_format = 'PNG'
    img.save()
    try:
        img.pack()
    except Exception:
        pass
    return path, img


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
    alpha *= (np.clip(v / 0.10, 0, 1) ** 1.2) * np.clip((0.99 - v) / 0.10, 0, 1)
    edge = (np.clip(u / 0.16, 0, 1) * np.clip((1 - u) / 0.16, 0, 1)) ** 1.5
    alpha = np.clip(alpha * edge * 1.4, 0, 1)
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


# --------------------------------------------------------------------------
def make_materials():
    M = {}

    # ---- SKIN: CC0 4K face skin set (texturecan Skin 0001) tinted vampire-pale, Random-Walk SSS ----
    import os as _os
    _texdir = _os.path.join(_os.path.dirname(_os.path.dirname(_os.path.abspath(__file__))), 'assets', 'skin_0001')

    def _img(fname, noncolor=False):
        im = bpy.data.images.load(_os.path.join(_texdir, fname), check_existing=True)
        if noncolor:
            try:
                im.colorspace_settings.name = 'Non-Color'
            except Exception:
                pass
        return im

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
            mm = nt.nodes.new('ShaderNodeMath'); mm.operation = 'MAXIMUM'
            mm.location = (loc[0] + i * 150, loc[1])
            nt.links.new(cur, mm.inputs[0]); nt.links.new(sk, mm.inputs[1])
            cur = mm.outputs[0]
        return cur

    def _ell(nt, coord, c, rx, rz, r_in, r_out, loc):
        """Elliptical mask in XZ around c (smooth 1 inside r_in .. 0 beyond r_out)."""
        sub = nt.nodes.new('ShaderNodeVectorMath'); sub.operation = 'SUBTRACT'; sub.location = loc
        nt.links.new(coord, sub.inputs[0]); sub.inputs[1].default_value = (c[0], c[1], c[2])
        dv = nt.nodes.new('ShaderNodeVectorMath'); dv.operation = 'DIVIDE'; dv.location = (loc[0] + 160, loc[1])
        nt.links.new(sub.outputs[0], dv.inputs[0]); dv.inputs[1].default_value = (rx, 0.035, rz)
        ln = nt.nodes.new('ShaderNodeVectorMath'); ln.operation = 'LENGTH'; ln.location = (loc[0] + 320, loc[1])
        nt.links.new(dv.outputs[0], ln.inputs[0])
        mr = nt.nodes.new('ShaderNodeMapRange'); mr.location = (loc[0] + 480, loc[1]); mr.clamp = True
        mr.inputs['From Min'].default_value = r_in; mr.inputs['From Max'].default_value = r_out
        mr.inputs['To Min'].default_value = 1.0; mr.inputs['To Max'].default_value = 0.0
        nt.links.new(ln.outputs['Value'], mr.inputs['Value'])
        return mr.outputs['Result']

    def _mix(nt, blend, loc):
        n = nt.nodes.new('ShaderNodeMix'); n.data_type = 'RGBA'; n.blend_type = blend; n.location = loc
        return n, n.inputs[0], n.inputs[6], n.inputs[7], n.outputs[2]

    m, nt, b = new_mat('MAT_Skin')
    tc = _texcoord(nt, (-2100, 400))
    oc = tc.outputs['Object']
    # Generated (bounding-box) coordinates: the 4K texturecan maps do not match the imported
    # head's UV atlas, and every UV-island border stepped through the AO map's dark padding
    # pixels as a stair-stepped black crack line. Generated coords flow continuously - no seams.
    gen = tc.outputs['Generated']
    tex_col = nt.nodes.new('ShaderNodeTexImage'); tex_col.image = _img('skin_0001_color_4k.jpg'); tex_col.location = (-1860, 860)
    tex_ao = nt.nodes.new('ShaderNodeTexImage'); tex_ao.image = _img('skin_0001_ao_4k.jpg', True); tex_ao.location = (-1860, 560)
    tex_msk = nt.nodes.new('ShaderNodeTexImage'); tex_msk.image = _img('skin_0001_subsurface_4k.jpg', True); tex_msk.location = (-1860, 260)
    tex_rgh = nt.nodes.new('ShaderNodeTexImage'); tex_rgh.image = _img('skin_0001_roughness_4k.jpg', True); tex_rgh.location = (-1860, -40)
    tex_nrm = nt.nodes.new('ShaderNodeTexImage'); tex_nrm.image = _img('skin_0001_normal_opengl_4k.png', True); tex_nrm.location = (-1860, -340)
    for t in (tex_col, tex_ao, tex_msk, tex_rgh, tex_nrm):
        nt.links.new(gen, t.inputs['Vector'])
    # natural luminance variation from the color map, normalised around its mean
    bw = nt.nodes.new('ShaderNodeRGBToBW'); bw.location = (-1600, 880)
    nt.links.new(tex_col.outputs['Color'], bw.inputs['Color'])
    lmr = nt.nodes.new('ShaderNodeMapRange'); lmr.location = (-1420, 880); lmr.clamp = True
    lmr.inputs['From Min'].default_value = 0.60; lmr.inputs['From Max'].default_value = 0.86
    lmr.inputs['To Min'].default_value = 0.955; lmr.inputs['To Max'].default_value = 1.045
    nt.links.new(bw.outputs['Val'], lmr.inputs['Value'])
    mul, f, a, bcol, res = _mix(nt, 'MULTIPLY', (-1180, 720))
    f.default_value = 1.0
    a.default_value = srgb('#c6b9c2')
    nt.links.new(lmr.outputs['Result'], bcol)
    # subtle warm zones (cheeks, nose, ears, chin, around the mouth)
    warm = _maxs(nt, [
        _mask(nt, oc, (0.048, -0.066, 1.641), 0.012, 0.040, (-1720, 1380)),
        _mask(nt, oc, (-0.048, -0.066, 1.641), 0.012, 0.040, (-1720, 1300)),
        _mask(nt, oc, (0.0, -0.106, 1.634), 0.007, 0.024, (-1720, 1220)),
        _mask(nt, oc, (0.088, 0.017, 1.680), 0.008, 0.034, (-1720, 1140)),
        _mask(nt, oc, (-0.088, 0.017, 1.680), 0.008, 0.034, (-1720, 1060)),
        _mask(nt, oc, (0.0, -0.086, 1.566), 0.006, 0.026, (-1720, 980)),
        _mask(nt, oc, (0.0, -0.098, 1.601), 0.006, 0.020, (-1720, 900)),
    ], (-1400, 1140))
    mw = nt.nodes.new('ShaderNodeMath'); mw.operation = 'MULTIPLY'; mw.location = (-1080, 1140)
    nt.links.new(warm, mw.inputs[0]); mw.inputs[1].default_value = 0.50
    mix1, f1, a1, b1, r1 = _mix(nt, 'MIX', (-900, 760))
    b1.default_value = srgb('#d4a7a2')
    nt.links.new(res, a1)
    nt.links.new(mw.outputs[0], f1)
    # faint darker shade: under the eyes, temples, nasolabial
    dark = _maxs(nt, [
        _ell(nt, oc, (0.036, -0.080, 1.6610), 0.015, 0.0056, 0.30, 1.0, (-1720, 620)),
        _ell(nt, oc, (-0.036, -0.080, 1.6610), 0.015, 0.0056, 0.30, 1.0, (-1720, 500)),
        _mask(nt, oc, (0.070, -0.006, 1.727), 0.006, 0.030, (-1720, 380)),
        _mask(nt, oc, (-0.070, -0.006, 1.727), 0.006, 0.030, (-1720, 260)),
        _mask(nt, oc, (0.024, -0.086, 1.616), 0.003, 0.017, (-1720, 140)),
        _mask(nt, oc, (-0.024, -0.086, 1.616), 0.003, 0.017, (-1720, 20)),
    ], (-1400, 380))
    md = nt.nodes.new('ShaderNodeMath'); md.operation = 'MULTIPLY'; md.location = (-1080, 380)
    nt.links.new(dark, md.inputs[0]); md.inputs[1].default_value = 0.40
    mix2, f2, a2, b2, r2 = _mix(nt, 'MIX', (-660, 700))
    b2.default_value = srgb('#9b8290')
    nt.links.new(r1, a2)
    nt.links.new(md.outputs[0], f2)
    # lips: desaturated cool pink-gray
    lipu = _ell(nt, oc, (0.0, -0.0985, 1.6030), 0.0235, 0.0052, 0.30, 1.0, (-1720, -160))
    lipl = _ell(nt, oc, (0.0, -0.0975, 1.5918), 0.0230, 0.0064, 0.30, 1.0, (-1720, -320))
    lip = _maxs(nt, [lipu, lipl], (-1340, -240))
    mlip = nt.nodes.new('ShaderNodeMath'); mlip.operation = 'MULTIPLY'; mlip.location = (-1040, -240)
    nt.links.new(lip, mlip.inputs[0]); mlip.inputs[1].default_value = 0.88
    mix3, f3, a3, b3, r3 = _mix(nt, 'MIX', (-420, 640))
    b3.default_value = srgb('#b18d95')
    nt.links.new(r2, a3)
    nt.links.new(mlip.outputs[0], f3)
    # darker lip meeting line
    seam = _ell(nt, oc, (0.0, -0.0985, 1.5969), 0.0225, 0.0017, 0.35, 1.0, (-1720, -500))
    mseam = nt.nodes.new('ShaderNodeMath'); mseam.operation = 'MULTIPLY'; mseam.location = (-1040, -500)
    nt.links.new(seam, mseam.inputs[0]); mseam.inputs[1].default_value = 0.12
    mix4, f4, a4, b4, r4 = _mix(nt, 'MIX', (-180, 600))
    b4.default_value = srgb('#6c4c56')
    nt.links.new(r3, a4)
    nt.links.new(mseam.outputs[0], f4)
    # nostril interiors (dark red-brown)
    n1 = _ell(nt, oc, (0.0126, -0.0945, 1.6295), 0.0072, 0.0046, 0.22, 1.0, (-1720, -680))
    n2 = _ell(nt, oc, (-0.0126, -0.0945, 1.6295), 0.0072, 0.0046, 0.22, 1.0, (-1720, -840))
    nos = _maxs(nt, [n1, n2], (-1340, -760))
    mix5, f5, a5, b5, r5 = _mix(nt, 'MIX', (60, 560))
    b5.default_value = srgb('#341a1e')
    nt.links.new(r4, a5)
    nt.links.new(nos, f5)
    # AO multiply
    aomr = nt.nodes.new('ShaderNodeMapRange'); aomr.location = (-1420, 560); aomr.clamp = True
    aomr.inputs['From Min'].default_value = 0.55; aomr.inputs['From Max'].default_value = 1.0
    aomr.inputs['To Min'].default_value = 0.93; aomr.inputs['To Max'].default_value = 1.0
    nt.links.new(tex_ao.outputs['Color'], aomr.inputs['Value'])
    mix6, f6, a6, b6, r6 = _mix(nt, 'MULTIPLY', (260, 480))
    f6.default_value = 1.0
    nt.links.new(r5, a6)
    nt.links.new(aomr.outputs['Result'], b6)
    nt.links.new(r6, b.inputs['Base Color'])
    # roughness: matte, texture-driven
    rmr = nt.nodes.new('ShaderNodeMapRange'); rmr.location = (-1420, -40); rmr.clamp = True
    rmr.inputs['From Min'].default_value = 0.28; rmr.inputs['From Max'].default_value = 0.52
    rmr.inputs['To Min'].default_value = 0.44; rmr.inputs['To Max'].default_value = 0.60
    nt.links.new(tex_rgh.outputs['Color'], rmr.inputs['Value'])
    nt.links.new(rmr.outputs['Result'], b.inputs['Roughness'])
    # normal: OpenGL normal map
    nm = nt.nodes.new('ShaderNodeNormalMap'); nm.location = (-1000, -340)
    nm.space = 'TANGENT'; nm.uv_map = 'UVMap'
    nm.inputs['Strength'].default_value = 0.15
    nt.links.new(tex_nrm.outputs['Color'], nm.inputs['Color'])
    nt.links.new(nm.outputs['Normal'], b.inputs['Normal'])
    # SSS: subsurface map drives Random-Walk weight; warm areas bleed more
    smr = nt.nodes.new('ShaderNodeMapRange'); smr.location = (-1420, 260); smr.clamp = True
    smr.inputs['From Min'].default_value = 0.42; smr.inputs['From Max'].default_value = 0.86
    smr.inputs['To Min'].default_value = 0.32; smr.inputs['To Max'].default_value = 0.56
    nt.links.new(tex_msk.outputs['Color'], smr.inputs['Value'])
    sadd = nt.nodes.new('ShaderNodeMath'); sadd.operation = 'MULTIPLY_ADD'; sadd.location = (80, 220)
    nt.links.new(warm, sadd.inputs[0]); sadd.inputs[1].default_value = 0.28
    nt.links.new(smr.outputs['Result'], sadd.inputs[2])
    nt.links.new(sadd.outputs[0], b.inputs['Subsurface Weight'])
    _set(b, 'Subsurface Radius', (1.0, 0.30, 0.14))
    _set(b, 'Subsurface Scale', 0.013)
    try:
        b.subsurface_method = 'RANDOM_WALK'
    except Exception:
        pass
    _set(b, 'Specular IOR Level', 0.32)
    _set(b, 'Coat Weight', 0.0)
    _set(b, 'Sheen Weight', 0.0)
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

    # ---- FACE: brows, lashes, mouth (near black violet) ---------------------
    m, nt, b = new_mat('MAT_DarkLine')
    _set(b, 'Base Color', srgb('#141018'))
    _set(b, 'Roughness', 0.55)
    M['line'] = m

    # ---- eye sclera: wet white, shadowed toward the iris edge / socket edges ----
    m, nt, b = new_mat('MAT_EyeSclera')
    _set(b, 'Base Color', srgb('#f4f0f2'))
    _set(b, 'Roughness', 0.16)          # 0.06 mirrored the rectangular area lights as sharp
    _set(b, 'Specular IOR Level', 0.5)   # white quads across the sclera
    _set(b, 'Coat Weight', 0.22)
    _set(b, 'Coat Roughness', 0.09)
    geo = nt.nodes.new('ShaderNodeNewGeometry'); geo.location = (-900, -260)
    masks = []
    for k, sx in enumerate((1, -1)):
        sub = nt.nodes.new('ShaderNodeVectorMath'); sub.operation = 'SUBTRACT'
        sub.location = (-720, -260 - k * 160)
        nt.links.new(geo.outputs['Position'], sub.inputs[0])
        sub.inputs[1].default_value = (sx * 0.0337, -0.0732, 1.6755)
        ln = nt.nodes.new('ShaderNodeVectorMath'); ln.operation = 'LENGTH'
        ln.location = (-560, -260 - k * 160)
        nt.links.new(sub.outputs[0], ln.inputs[0])
        mr = nt.nodes.new('ShaderNodeMapRange'); mr.clamp = True
        mr.location = (-400, -260 - k * 160)
        mr.inputs['From Min'].default_value = 0.0108
        mr.inputs['From Max'].default_value = 0.0126
        nt.links.new(ln.outputs['Value'], mr.inputs['Value'])
        masks.append(mr.outputs['Result'])
    mx = nt.nodes.new('ShaderNodeMath'); mx.operation = 'MAXIMUM'; mx.location = (-240, -300)
    nt.links.new(masks[0], mx.inputs[0]); nt.links.new(masks[1], mx.inputs[1])
    sh = nt.nodes.new('ShaderNodeMath'); sh.operation = 'MULTIPLY'; sh.location = (-100, -300)
    nt.links.new(mx.outputs[0], sh.inputs[0]); sh.inputs[1].default_value = 0.55
    smix = nt.nodes.new('ShaderNodeMix'); smix.data_type = 'RGBA'; smix.blend_type = 'MIX'
    smix.location = (60, -180)
    smix.inputs[6].default_value = srgb('#f4f0f2')
    smix.inputs[7].default_value = srgb('#c4b1b6')
    nt.links.new(sh.outputs[0], smix.inputs[0])
    nt.links.new(smix.outputs[2], b.inputs['Base Color'])
    M['sclera'] = m

    # ---- cornea: clear wet film over the iris. A single-surface transmission dome renders
    # as a milky gray veil in Cycles (the ray enters and exits the same thin shell), so use a
    # semi-transparent glossy film instead: iris shows through crisply, wet highlight on top.
    m, nt, b = new_mat('MAT_Cornea')
    _set(b, 'Base Color', (1.0, 1.0, 1.0, 1.0))
    _set(b, 'Roughness', 0.02)
    _set(b, 'IOR', 1.45)
    _set(b, 'Transmission Weight', 0.0)
    _set(b, 'Alpha', 0.10)
    try:
        m.surface_render_method = 'BLENDED'
    except Exception:
        pass
    M['cornea'] = m

    # ---- IRIS: emissive deep crimson, striations + orange-red ring (image) ----
    try:
        iris_path, iris_img = make_iris_texture(512)
    except Exception as e:
        print('iris texture failed', e)
        iris_img = None
    m, nt, b = new_mat('MAT_EyeIris')
    if iris_img is not None:
        tex = nt.nodes.new('ShaderNodeTexImage'); tex.location = (-260, 40)
        tex.image = iris_img
        tex.interpolation = 'Cubic'
        uv = nt.nodes.new('ShaderNodeUVMap'); uv.location = (-480, 40)
        nt.links.new(uv.outputs['UV'], tex.inputs['Vector'])
        nt.links.new(tex.outputs['Color'], b.inputs['Base Color'])
        nt.links.new(tex.outputs['Color'], b.inputs['Emission Color'])
        _set(b, 'Emission Strength', 0.80)   # was 1.35: bled orange bounce light onto the
        #                                     sclera and lids, reading as orange slivers
        _set(b, 'Roughness', 0.32)
        _set(b, 'Specular IOR Level', 0.30)
    M['iris'] = m

    # ---- HAIR: black with subtle blue-purple sheen (no wet gloss) ----------
    m, nt, b = new_mat('MAT_Hair')
    _set(b, 'Roughness', 0.46)
    _set(b, 'Specular IOR Level', 0.35)
    _set(b, 'Anisotropic', 0.3)
    _set(b, 'Sheen Weight', 0.35)
    _set(b, 'Sheen Roughness', 0.35)
    _set(b, 'Sheen Tint', srgb('#5f52e0'))
    _set(b, 'Coat Weight', 0.04)
    lw = nt.nodes.new('ShaderNodeLayerWeight'); lw.location = (-620, 160)
    lw.inputs['Blend'].default_value = 0.28
    ramp = _ramp(nt, [(0.0, srgb('#06050b')), (0.60, srgb('#0b0917')), (1.0, srgb('#221a4a'))], (-360, 160))
    nt.links.new(lw.outputs['Facing'], ramp.inputs['Fac'])
    nt.links.new(ramp.outputs['Color'], b.inputs['Base Color'])
    tc = _texcoord(nt)
    st = nt.nodes.new('ShaderNodeMapping'); st.location = (-700, -220)
    st.inputs['Scale'].default_value = (60, 60, 4)
    nt.links.new(tc.outputs['Object'], st.inputs['Vector'])
    nz = nt.nodes.new('ShaderNodeTexNoise'); nz.location = (-480, -220)
    nz.inputs['Scale'].default_value = 6.0; nz.inputs['Detail'].default_value = 4.0
    nt.links.new(st.outputs['Vector'], nz.inputs['Vector'])
    _bump(nt, b, nz.outputs['Fac'], 0.18, 0.005)
    M['hair'] = m

    # ---- SHIRT: white cotton with faint subsurface --------------------------
    m, nt, b = new_mat('MAT_Shirt')
    _set(b, 'Base Color', srgb('#e9e7ef'))
    _set(b, 'Roughness', 0.82)
    _set(b, 'Subsurface Weight', 0.08)
    _set(b, 'Subsurface Radius', (0.8, 0.8, 0.8))
    _set(b, 'Subsurface Scale', 0.02)
    tc = _texcoord(nt)
    n = nt.nodes.new('ShaderNodeTexNoise'); n.location = (-620, -180)
    n.inputs['Scale'].default_value = 900.0; n.inputs['Detail'].default_value = 2.0
    nt.links.new(tc.outputs['Object'], n.inputs['Vector'])
    _bump(nt, b, n.outputs['Fac'], 0.12, 0.003)
    M['shirt'] = m

    # ---- WAISTCOAT: black tone-on-tone damask ------------------------------
    m, nt, b = new_mat('MAT_WaistcoatDamask')
    tc = _texcoord(nt)
    mp = nt.nodes.new('ShaderNodeMapping'); mp.location = (-760, 0)
    mp.inputs['Scale'].default_value = (14.0, 14.0, 14.0)
    mp.inputs['Rotation'].default_value = (0, 0, 0.7854)
    nt.links.new(tc.outputs['Object'], mp.inputs['Vector'])
    v1 = nt.nodes.new('ShaderNodeTexVoronoi'); v1.location = (-540, 140)
    v1.feature = 'F1'; v1.inputs['Scale'].default_value = 1.0
    nt.links.new(mp.outputs['Vector'], v1.inputs['Vector'])
    v2 = nt.nodes.new('ShaderNodeTexVoronoi'); v2.location = (-540, -120)
    v2.feature = 'F1'; v2.inputs['Scale'].default_value = 0.55
    nt.links.new(mp.outputs['Vector'], v2.inputs['Vector'])
    r1 = _ramp(nt, [(0.0, (1, 1, 1, 1)), (0.22, (0.15, 0.15, 0.15, 1)), (0.42, (0.0, 0.0, 0.0, 1))], (-360, 140))
    nt.links.new(v1.outputs['Distance'], r1.inputs['Fac'])
    r2 = _ramp(nt, [(0.0, (1, 1, 1, 1)), (0.30, (0.1, 0.1, 0.1, 1)), (0.55, (0.0, 0.0, 0.0, 1))], (-360, -120))
    nt.links.new(v2.outputs['Distance'], r2.inputs['Fac'])
    add = _math(nt, 'MAXIMUM', r1.outputs['Color'], r2.outputs['Color'], (-140, 0))
    cr = _ramp(nt, [(0.0, srgb('#0b0a0e')), (0.55, srgb('#16141c')), (1.0, srgb('#2a2733'))], (60, 120))
    nt.links.new(add.outputs[0], cr.inputs['Fac'])
    nt.links.new(cr.outputs['Color'], b.inputs['Base Color'])
    _set(b, 'Roughness', 0.62)
    _set(b, 'Sheen Weight', 0.25)
    _set(b, 'Sheen Tint', srgb('#5a5470'))
    _bump(nt, b, add.outputs[0], 0.35, 0.004)
    M['waistcoat'] = m

    # ---- GUNMETAL buttons ---------------------------------------------------
    m, nt, b = new_mat('MAT_Gunmetal')
    _set(b, 'Base Color', srgb('#2c2d35'))
    _set(b, 'Metallic', 1.0)
    _set(b, 'Roughness', 0.34)
    M['gunmetal'] = m

    # ---- SILVER (studs, chain, buckles, cross) -----------------------------
    m, nt, b = new_mat('MAT_Silver')
    _set(b, 'Base Color', srgb('#c8ccd8'))
    _set(b, 'Metallic', 1.0)
    _set(b, 'Roughness', 0.22)
    M['silver'] = m

    # ---- CRIMSON ROSE / gem stone ------------------------------------------
    m, nt, b = new_mat('MAT_Rose')
    _set(b, 'Base Color', srgb('#8e0b1e'))
    _set(b, 'Roughness', 0.45)
    _set(b, 'Coat Weight', 0.4)
    _set(b, 'Subsurface Weight', 0.1)
    M['rose'] = m

    m, nt, b = new_mat('MAT_RedGem')
    _set(b, 'Base Color', srgb('#c1121f'))
    _set(b, 'Roughness', 0.08)
    _set(b, 'Coat Weight', 0.8)
    _set(b, 'Emission Color', srgb('#ff1e2a'))
    _set(b, 'Emission Strength', 1.4)
    M['gem'] = m

    # ---- COAT: black leather-look with worn edge highlights ----------------
    m, nt, b = new_mat('MAT_CoatLeather')
    tc = _texcoord(nt)
    geo = nt.nodes.new('ShaderNodeNewGeometry'); geo.location = (-900, 220)
    # pointiness -> edge wear
    pr = _ramp(nt, [(0.44, (0, 0, 0, 1)), (0.52, (0.25, 0.25, 0.25, 1)), (0.62, (1, 1, 1, 1))], (-640, 220))
    nt.links.new(geo.outputs['Pointiness'], pr.inputs['Fac'])
    # grain
    n1 = nt.nodes.new('ShaderNodeTexNoise'); n1.location = (-640, -120)
    n1.inputs['Scale'].default_value = 180.0; n1.inputs['Detail'].default_value = 3.0
    nt.links.new(tc.outputs['Object'], n1.inputs['Vector'])
    v = nt.nodes.new('ShaderNodeTexVoronoi'); v.location = (-640, -400)
    v.feature = 'F1'; v.inputs['Scale'].default_value = 260.0
    nt.links.new(tc.outputs['Object'], v.inputs['Vector'])
    grain = _math(nt, 'ADD', n1.outputs['Fac'], v.outputs['Distance'], (-440, -260))
    mixc = nt.nodes.new('ShaderNodeMix'); mixc.data_type = 'RGBA'; mixc.location = (-220, 180)
    mixc.inputs['A'].default_value = srgb('#0a0a0f')
    mixc.inputs['B'].default_value = srgb('#4a4658')
    nt.links.new(pr.outputs['Color'], mixc.inputs['Factor'])
    nt.links.new(mixc.outputs['Result'], b.inputs['Base Color'])
    # roughness variation
    rr = _ramp(nt, [(0.0, (0.30, 0.30, 0.30, 1)), (1.0, (0.55, 0.55, 0.55, 1))], (-220, -120))
    nt.links.new(grain.outputs[0], rr.inputs['Fac'])
    nt.links.new(rr.outputs['Color'], b.inputs['Roughness'])
    _set(b, 'Coat Weight', 0.22)
    _set(b, 'Sheen Weight', 0.2)
    _set(b, 'Sheen Tint', srgb('#3a3646'))
    _bump(nt, b, grain.outputs[0], 0.35, 0.006)
    M['coat'] = m

    # ---- COAT LINING: crimson fading to dark purple -------------------------
    m, nt, b = new_mat('MAT_CoatLining')
    tc = _texcoord(nt)
    sep = nt.nodes.new('ShaderNodeSeparateXYZ'); sep.location = (-700, 0)
    nt.links.new(tc.outputs['Generated'], sep.inputs['Vector'])
    rr = _ramp(nt, [(0.0, srgb('#2a0b33')), (0.45, srgb('#5c0f2e')), (0.85, srgb('#a3122a')), (1.0, srgb('#7a0e26'))], (-440, 0))
    nt.links.new(sep.outputs['Z'], rr.inputs['Fac'])
    nt.links.new(rr.outputs['Color'], b.inputs['Base Color'])
    _set(b, 'Roughness', 0.58)
    _set(b, 'Sheen Weight', 0.35)
    _set(b, 'Sheen Tint', srgb('#ff5c6a'))
    M['lining'] = m

    # ---- TROUSERS ------------------------------------------------------------
    m, nt, b = new_mat('MAT_Trousers')
    _set(b, 'Base Color', srgb('#0c0c11'))
    _set(b, 'Roughness', 0.7)
    _set(b, 'Sheen Weight', 0.25)
    _set(b, 'Sheen Tint', srgb('#4d4a60'))
    tc = _texcoord(nt)
    mp = nt.nodes.new('ShaderNodeMapping'); mp.location = (-700, -160)
    mp.inputs['Scale'].default_value = (260, 260, 30)
    nt.links.new(tc.outputs['Object'], mp.inputs['Vector'])
    n = nt.nodes.new('ShaderNodeTexNoise'); n.location = (-480, -160)
    n.inputs['Scale'].default_value = 3.0
    nt.links.new(mp.outputs['Vector'], n.inputs['Vector'])
    _bump(nt, b, n.outputs['Fac'], 0.2, 0.004)
    M['trousers'] = m

    # ---- GLOVES: pebbled black leather --------------------------------------
    m, nt, b = new_mat('MAT_GloveLeather')
    _set(b, 'Base Color', srgb('#0b0b10'))
    _set(b, 'Roughness', 0.44)
    _set(b, 'Coat Weight', 0.15)
    tc = _texcoord(nt)
    v = nt.nodes.new('ShaderNodeTexVoronoi'); v.location = (-620, -160)
    v.feature = 'F1'; v.inputs['Scale'].default_value = 420.0
    nt.links.new(tc.outputs['Object'], v.inputs['Vector'])
    _bump(nt, b, v.outputs['Distance'], 0.55, 0.003)
    M['gloves'] = m

    # ---- BOOTS: worn dark leather -------------------------------------------
    m, nt, b = new_mat('MAT_BootLeather')
    _set(b, 'Base Color', srgb('#100f15'))
    _set(b, 'Roughness', 0.46)
    _set(b, 'Coat Weight', 0.2)
    tc = _texcoord(nt)
    n = nt.nodes.new('ShaderNodeTexNoise'); n.location = (-620, -160)
    n.inputs['Scale'].default_value = 90.0; n.inputs['Detail'].default_value = 5.0
    nt.links.new(tc.outputs['Object'], n.inputs['Vector'])
    lot = _ramp(nt, [(0.25, srgb('#0a090e')), (0.75, srgb('#2a2732'))], (-380, 60))
    nt.links.new(n.outputs['Fac'], lot.inputs['Fac'])
    nt.links.new(lot.outputs['Color'], b.inputs['Base Color'])
    _bump(nt, b, n.outputs['Fac'], 0.3, 0.005)
    M['boots'] = m

    m, nt, b = new_mat('MAT_BootSole')
    _set(b, 'Base Color', srgb('#050507'))
    _set(b, 'Roughness', 0.8)
    M['sole'] = m

    # ---- EAR INNER (warm, darker skin tone with strong SSS) -----------------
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

    # ---- BROW / LASH strands: soft matte black-brown --------------------------
    m, nt, b = new_mat('MAT_BrowLash')
    _set(b, 'Base Color', srgb('#171214'))
    _set(b, 'Roughness', 0.58)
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
    _set(b, 'Base Color', srgb('#15111a'))
    _set(b, 'Roughness', 0.65)
    M['scalp'] = m

    # ---- TEAR DUCT / WATERLINE ------------------------------------------------
    m, nt, b = new_mat('MAT_Tear')
    _set(b, 'Base Color', srgb('#b77e83'))
    _set(b, 'Roughness', 0.15)
    _set(b, 'Coat Weight', 0.5)
    M['tear'] = m

    m, nt, b = new_mat('MAT_CreaseShadow')
    _set(b, 'Base Color', srgb('#5c5177'))
    _set(b, 'Roughness', 0.7)
    M['crease'] = m

    # ---- UNDER-EYE SOFT SHADOW (lavender) -----------------------------------
    m, nt, b = new_mat('MAT_UnderEye')
    _set(b, 'Base Color', srgb('#7e7398'))
    _set(b, 'Roughness', 0.65)
    _set(b, 'Alpha', 0.42)
    try:
        m.surface_render_method = 'BLENDED'
    except Exception:
        pass
    M['undereye'] = m

    m, nt, b = new_mat('MAT_EyeGlint')
    _set(b, 'Base Color', (1, 1, 1, 1))
    _set(b, 'Emission Color', (1, 1, 1, 1))
    _set(b, 'Emission Strength', 1.4)
    _set(b, 'Roughness', 0.1)
    M['glint'] = m

    # ---- pupil: sharp black core ------------------------------------------------
    m, nt, b = new_mat('MAT_EyePupil')
    _set(b, 'Base Color', (0.010, 0.008, 0.010, 1.0))
    _set(b, 'Roughness', 0.35)
    _set(b, 'Specular IOR Level', 0.4)
    M['pupil'] = m

    # ---- lash line: dark band along the lid margins -----------------------------
    m, nt, b = new_mat('MAT_LashLine')
    _set(b, 'Base Color', srgb('#150a0c'))
    _set(b, 'Roughness', 0.50)
    _set(b, 'Specular IOR Level', 0.35)
    _set(b, 'Sheen Weight', 0.0)
    M['lashline'] = m

    # ---- brow: solid softly-glossy dark brown-black -----------------------------
    m, nt, b = new_mat('MAT_Brow')
    _set(b, 'Base Color', srgb('#17110f'))
    _set(b, 'Roughness', 0.62)
    _set(b, 'Specular IOR Level', 0.30)
    M['brow'] = m

    return M
