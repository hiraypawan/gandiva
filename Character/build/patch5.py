import io

p = 'matlib.py'
s = io.open(p, encoding='utf-8').read()
reps = [
    ("    base_col = srgb('#cdc0c3')\n    warm_col = srgb('#d6a8a2')\n    dark_col = srgb('#a98b92')",
     "    base_col = srgb('#c7babf')\n    warm_col = srgb('#d1a29b')\n    dark_col = srgb('#987b85')"),
    ("nt.links.new(warm, m_warm.inputs[0]); m_warm.inputs[1].default_value = 0.55",
     "nt.links.new(warm, m_warm.inputs[0]); m_warm.inputs[1].default_value = 0.62"),
    ("nt.links.new(dark, m_dark.inputs[0]); m_dark.inputs[1].default_value = 0.55",
     "nt.links.new(dark, m_dark.inputs[0]); m_dark.inputs[1].default_value = 0.62"),
    ("nt.links.new(motr.outputs['Result'], m_mot.inputs[0]); m_mot.inputs[1].default_value = 0.22",
     "nt.links.new(motr.outputs['Result'], m_mot.inputs[0]); m_mot.inputs[1].default_value = 0.30"),
    ("        _set(b, 'Emission Strength', 3.4)\n        _set(b, 'Roughness', 0.30)",
     "        _set(b, 'Emission Strength', 1.9)\n        _set(b, 'Roughness', 0.32)"),
    ("    deep = np.array([0.74, 0.018, 0.045], dtype=np.float32)\n    mid = np.array([0.94, 0.040, 0.070], dtype=np.float32)\n    hot = np.array([1.00, 0.34, 0.06], dtype=np.float32)\n    dark = np.array([0.030, 0.004, 0.008], dtype=np.float32)",
     "    deep = np.array([0.82, 0.012, 0.036], dtype=np.float32)\n    mid = np.array([1.00, 0.030, 0.052], dtype=np.float32)\n    hot = np.array([1.00, 0.32, 0.04], dtype=np.float32)\n    dark = np.array([0.030, 0.003, 0.006], dtype=np.float32)"),
]
for a, b in reps:
    if a not in s:
        print('WARN matlib pattern missing:', a[:60])
    s = s.replace(a, b)
io.open(p, 'w', encoding='utf-8').write(s)

p = 'finalize.py'
s = io.open(p, encoding='utf-8').read()
s = s.replace("bpy.data.lights['KeyLight'].energy = 460", "bpy.data.lights['KeyLight'].energy = 250")
s = s.replace("bpy.data.lights['FillLight'].energy = 170", "bpy.data.lights['FillLight'].energy = 85")
s = s.replace("bpy.data.lights['RimLight'].energy = 640", "bpy.data.lights['RimLight'].energy = 330")
s = s.replace("bpy.data.lights['RimLight2'].energy = 240", "bpy.data.lights['RimLight2'].energy = 120")
s = s.replace("studio.set_engine('EEVEE', 32, (800, 1200))", "studio.set_engine('EEVEE', 32, (800, 1200))\nscene.view_settings.exposure = -0.75")
io.open(p, 'w', encoding='utf-8').write(s)
print('patch5 done')
