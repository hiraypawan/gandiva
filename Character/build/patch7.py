import io

# ---- studio.py: 3/4 key light rig for face depth ----
p = 'studio.py'
s = io.open(p, encoding='utf-8').read()
reps = [
    ("_light('KeyLight', 'AREA', (-2.3, -3.0, 2.4), 520, (1.0, 0.96, 0.92), 1.6, (0, 0, 1.15), coll)",
     "_light('KeyLight', 'AREA', (-2.05, -2.05, 2.62), 520, (1.0, 0.96, 0.92), 1.1, (0, 0, 1.66), coll)"),
    ("_light('FillLight', 'AREA', (2.8, -2.2, 1.5), 180, (0.72, 0.78, 1.0), 2.2, (0, 0, 1.0), coll)",
     "_light('FillLight', 'AREA', (2.7, -1.9, 1.72), 180, (0.72, 0.78, 1.0), 2.4, (0, 0, 1.62), coll)"),
    ("_light('RimLight', 'AREA', (1.4, 3.2, 2.6), 620, (0.72, 0.70, 1.0), 1.2, (0, 0, 1.3), coll)",
     "_light('RimLight', 'AREA', (1.5, 2.9, 2.55), 620, (0.72, 0.70, 1.0), 1.0, (0, 0, 1.70), coll)"),
    ("_light('RimLight2', 'AREA', (-2.4, 2.6, 1.2), 320, (1.0, 0.45, 0.5), 1.4, (0, 0, 1.0), coll)",
     "_light('RimLight2', 'AREA', (-2.3, 2.3, 1.60), 320, (1.0, 0.45, 0.5), 1.3, (0, 0, 1.68), coll)"),
]
for a, b in reps:
    assert a in s, a
    s = s.replace(a, b)
io.open(p, 'w', encoding='utf-8').write(s)

# ---- finalize.py: energies + exposure for the 3/4 key ----
p = 'finalize.py'
s = io.open(p, encoding='utf-8').read()
for a, b in [("bpy.data.lights['KeyLight'].energy = 250", "bpy.data.lights['KeyLight'].energy = 340"),
             ("bpy.data.lights['FillLight'].energy = 85", "bpy.data.lights['FillLight'].energy = 24"),
             ("bpy.data.lights['RimLight'].energy = 330", "bpy.data.lights['RimLight'].energy = 420"),
             ("bpy.data.lights['RimLight2'].energy = 120", "bpy.data.lights['RimLight2'].energy = 190"),
             ("scene.view_settings.exposure = -0.75", "scene.view_settings.exposure = -0.55")]:
    assert a in s, a
    s = s.replace(a, b)
io.open(p, 'w', encoding='utf-8').write(s)

# ---- render_face.py: face centre + tighter eye macro ----
p = 'render_face.py'
s = io.open(p, encoding='utf-8').read()
s = s.replace("    for oname in ('Head', 'Nose', 'NoseBridge', 'Lips', 'Eyelids', 'Lashes', 'Brows', 'EyeBalls', 'Ears', 'Hair'):",
              "    for oname in ('Head', 'Lashes', 'Brows', 'EyeBalls', 'Hair'):")
s = s.replace("for label, ang, dist, tz in (('front', 0, 1.05, 1.672), ('side', 90, 1.05, 1.672), ('34', 35, 1.05, 1.672),\n"
              "                             ('eyes', 0, 0.42, 1.672), ('eyes34', 30, 0.42, 1.672)):",
              "for label, ang, dist, tz in (('front', 0, 1.00, 1.662), ('side', 90, 1.00, 1.662), ('34', 32, 1.00, 1.662),\n"
              "                             ('eyes', 0, 0.30, 1.673), ('eyes34', 26, 0.30, 1.673)):")
io.open(p, 'w', encoding='utf-8').write(s)

# ---- probe_face_rays.py: new landmarks ----
p = 'probe_face_rays.py'
s = io.open(p, encoding='utf-8').read()
start = s.index("pts = [")
end = s.index("for nm, x, z in pts:", start)
s = s[:start] + ("pts = [('eyeL', 0.0337, 1.6755), ('eyeR', -0.0337, 1.6755), ('browL', 0.030, 1.7010), ('browR', -0.030, 1.7010),\n"
                 "       ('foreheadC', 0.0, 1.740), ('foreheadL', 0.030, 1.740), ('noseTip', 0.0, 1.6389), ('nostrilL', 0.0126, 1.6295),\n"
                 "       ('mouth', 0.0, 1.5969), ('chin', 0.0, 1.5650), ('betweenEyes', 0.0, 1.676), ('cheekL', 0.050, 1.642),\n"
                 "       ('earL', 0.090, 1.680)]\n") + s[end:]
io.open(p, 'w', encoding='utf-8').write(s)
print('patch7 done')
