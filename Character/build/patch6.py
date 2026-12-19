import io

# ============================ matlib.py : new SKIN block ============================
p = 'matlib.py'
s = io.open(p, encoding='utf-8').read()
start = s.index("    # ---- SKIN: pale with cool undertone")
end = s.index("    M['skin'] = m", start) + len("    M['skin'] = m")
new_skin = '''    # ---- SKIN: CC0 4K face skin set (texturecan Skin 0001) tinted vampire-pale, Random-Walk SSS ----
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
        sub = nt.nodes.new('ShaderNodeVectorSubtract'); sub.location = loc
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
    uv = nt.nodes.new('ShaderNodeUVMap'); uv.location = (-2100, 760)
    uv.uv_map = 'UVMap'
    tex_col = nt.nodes.new('ShaderNodeTexImage'); tex_col.image = _img('skin_0001_color_4k.jpg'); tex_col.location = (-1860, 860)
    tex_ao = nt.nodes.new('ShaderNodeTexImage'); tex_ao.image = _img('skin_0001_ao_4k.jpg', True); tex_ao.location = (-1860, 560)
    tex_msk = nt.nodes.new('ShaderNodeTexImage'); tex_msk.image = _img('skin_0001_subsurface_4k.jpg', True); tex_msk.location = (-1860, 260)
    tex_rgh = nt.nodes.new('ShaderNodeTexImage'); tex_rgh.image = _img('skin_0001_roughness_4k.jpg', True); tex_rgh.location = (-1860, -40)
    tex_nrm = nt.nodes.new('ShaderNodeTexImage'); tex_nrm.image = _img('skin_0001_normal_opengl_4k.png', True); tex_nrm.location = (-1860, -340)
    for t in (tex_col, tex_ao, tex_msk, tex_rgh, tex_nrm):
        nt.links.new(uv.outputs['UV'], t.inputs['Vector'])
    # natural luminance variation from the color map, normalised around its mean
    bw = nt.nodes.new('ShaderNodeRGBToBW'); bw.location = (-1600, 880)
    nt.links.new(tex_col.outputs['Color'], bw.inputs['Color'])
    lmr = nt.nodes.new('ShaderNodeMapRange'); lmr.location = (-1420, 880); lmr.clamp = True
    lmr.inputs['From Min'].default_value = 0.42; lmr.inputs['From Max'].default_value = 0.86
    lmr.inputs['To Min'].default_value = 0.86; lmr.inputs['To Max'].default_value = 1.12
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
    lipu = _ell(nt, oc, (0.0, -0.0985, 1.6030), 0.0235, 0.0052, 0.62, 1.0, (-1720, -160))
    lipl = _ell(nt, oc, (0.0, -0.0975, 1.5918), 0.0230, 0.0064, 0.62, 1.0, (-1720, -320))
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
    nt.links.new(seam, mseam.inputs[0]); mseam.inputs[1].default_value = 0.72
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
    aomr.inputs['From Min'].default_value = 0.45; aomr.inputs['From Max'].default_value = 1.0
    aomr.inputs['To Min'].default_value = 0.74; aomr.inputs['To Max'].default_value = 1.0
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
    nm.inputs['Strength'].default_value = 0.55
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
    M['skin'] = m'''
s = s[:start] + new_skin + s[end:]

# iris emission bump & duplicate fix
s = s.replace("        _set(b, 'Emission Strength', 1.9)\n        _set(b, 'Roughness', 0.32)\n        _set(b, 'Specular IOR Level', 0.25)\n        _set(b, 'Specular IOR Level', 0.5)",
              "        _set(b, 'Emission Strength', 2.3)\n        _set(b, 'Roughness', 0.32)\n        _set(b, 'Specular IOR Level', 0.30)")
# scalp: matte root shadow
s = s.replace("    _set(b, 'Base Color', srgb('#1a1418'))", "    _set(b, 'Base Color', srgb('#15111a'))")
io.open(p, 'w', encoding='utf-8').write(s)
print('matlib patched (skin texture set)')

# ============================ build_geo.py ============================
p = 'build_geo.py'
s = io.open(p, encoding='utf-8').read()
s = s.replace("import charlib, matlib, dims, geo_body, geo_cloth, geo_coat, geo_hair, geo_face, geo_hair2",
              "import charlib, matlib, dims, geo_body, geo_cloth, geo_coat, geo_hair, geo_head, geo_hair2")
s = s.replace("for m in (charlib, matlib, dims, geo_body, geo_cloth, geo_coat, geo_hair, geo_face, geo_hair2):",
              "for m in (charlib, matlib, dims, geo_body, geo_cloth, geo_coat, geo_hair, geo_head, geo_hair2):")
s = s.replace("import geo_body as GB, geo_cloth as GC, geo_coat as GK, geo_hair as GH, geo_face as GF, geo_hair2 as GH2",
              "import geo_body as GB, geo_cloth as GC, geo_coat as GK, geo_hair as GH, geo_head as GF, geo_hair2 as GH2")
s = s.replace("head_objs = GF.build_face(C_CHAR, M)\nlimbs = GB.build_limbs_skin(C_CHAR, M)",
              "limbs = GB.build_limbs_skin(C_CHAR, M)\nhead_objs = GF.build_face(C_CHAR, M)")
io.open(p, 'w', encoding='utf-8').write(s)
print('build_geo patched')

# ============================ face_rig.py ============================
p = 'face_rig.py'
s = io.open(p, encoding='utf-8').read()
s = s.replace("EZ = 1.6755          # eye centre z\nEY = -0.0692\nEX = 0.0315",
              "EZ = 1.6755          # eye centre z\nEY = -0.0692\nEX = 0.0337")
s = s.replace("        mk(f'BROW.{s}', (0.0065 * sx, -0.088, 1.6935), (0.056 * sx, -0.083, 1.7065))\n"
              "        mk(f'LIP_C.{s}', (0.0165 * sx, -0.080, 1.6085), (0.027 * sx, -0.074, 1.6085))\n"
              "    mk('JAW', (0.0, -0.004, 1.688), (0.0, -0.070, 1.586))",
              "        mk(f'BROW.{s}', (0.0090 * sx, -0.086, 1.6950), (0.060 * sx, -0.078, 1.7010))\n"
              "        mk(f'LIP_C.{s}', (0.0195 * sx, -0.088, 1.5955), (0.030 * sx, -0.078, 1.5950))\n"
              "    mk('JAW', (0.0, 0.012, 1.664), (0.0, -0.064, 1.556))")
# ---- weights: keep EyeBalls/Lashes/Brows blocks, replace old Eyelids/Lips handling with the imported Head ----
old_tail = "    # ---- lips \u2192 jaw / lip corners / head ----"
start = s.index(old_tail)
end = s.index("\n\n# ---------------------------------------------------------------- expressions", start)
new_tail = '''    # ---- imported Head: blink the sculpted eyelids + soft jaw / lip-corner skin ----
    ob = bpy.data.objects.get('Head')
    if ob:
        me = ob.data
        groups = {g.name: g for g in ob.vertex_groups}

        def _scale_existing(idx, factor):
            v = me.vertices[idx]
            for g in v.groups:
                nm = ob.vertex_groups[g.group].name
                if nm in ('LID_UP.L', 'LID_UP.R', 'LID_LOW.L', 'LID_LOW.R', 'BROW.L', 'BROW.R', 'JAW', 'LIP_C.L', 'LIP_C.R'):
                    continue
                if g.weight > 0.0:
                    groups[nm].add([idx], g.weight * factor, 'REPLACE')

        def _vg(name):
            if name not in groups:
                groups[name] = ob.vertex_groups.new(name=name)
            return groups[name]

        def _ss(a, b, x):
            t = max(0.0, min(1.0, (x - a) / (b - a)))
            return t * t * (3 - 2 * t)

        for v in me.vertices:
            x, y, z = v.co.x, v.co.y, v.co.z
            i = v.index
            side = 'L' if x > 0 else 'R'
            ax = abs(x)
            # --- eyelids ---
            if y < -0.030:
                dxe = (ax - EX) / 0.0165
                dze = (z - EZ) / 0.0135
                r2 = dxe * dxe + dze * dze
                if r2 < 1.0 and y < -0.045:
                    r = math.sqrt(r2)
                    w = _ss(1.0, 0.42, r) * 0.92
                    if w > 0.01:
                        bn = f'LID_UP.{side}' if z >= EZ else f'LID_LOW.{side}'
                        _scale_existing(i, 1.0 - w)
                        _vg(bn).add([i], w, 'REPLACE')
                        continue
                # --- lower lip / chin follows the jaw, lip corners follow LIP_C ---
                if ax < 0.044 and 1.520 < z < 1.625 and y < -0.030:
                    wx = _ss(0.040, 0.020, ax)
                    wz = _ss(1.6050, 1.5600, z) * _ss(1.5150, 1.5450, z)
                    wj = 0.0
                    if z < 1.5985:
                        wj = wx * _ss(1.5985, 1.5720, z) * 0.80
                    wl = 0.55 * math.exp(-0.5 * (((ax - 0.0260) / 0.0090) ** 2 + ((z - 1.5955) / 0.0060) ** 2))
                    wt = min(0.9, wj + wl)
                    if wt > 0.01:
                        _scale_existing(i, 1.0 - wt)
                        if wj > 0.005:
                            _vg('JAW').add([i], wj, 'REPLACE')
                        if wl > 0.005:
                            _vg(f'LIP_C.{side}').add([i], wl, 'REPLACE')
'''
s = s[:start] + new_tail + s[end:]
# blink amplitude: continuous skin can't swing like lid shells
s = s.replace("rot_world(rig, f'LID_UP.{s}', rx=blink_deg + squint_deg * 0.30, frame=f)",
              "rot_world(rig, f'LID_UP.{s}', rx=(blink_deg * 0.62) + squint_deg * 0.30, frame=f)")
s = s.replace("rot_world(rig, f'LID_LOW.{s}', rx=-squint_deg * 0.85, frame=f)",
              "rot_world(rig, f'LID_LOW.{s}', rx=-squint_deg * 0.55, frame=f)")
io.open(p, 'w', encoding='utf-8').write(s)
print('face_rig patched')
