import bpy, sys, addon_utils
print("VERSION", bpy.app.version_string)
print("ENGINES", [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties['engine'].enum_items])
mods = [m.__name__ for m in addon_utils.modules()]
print("HAS_RIGIFY", 'rigify' in mods)
print("ADDONS_MATCH", [m for m in mods if 'rig' in m.lower() or 'hair' in m.lower() or 'cloth' in m.lower()])
print("DEVICES", bpy.context.preferences.addons.keys())
try:
    prefs = bpy.context.preferences.addons['cycles'].preferences
    prefs.refresh_devices()
    print("CYCLES_DEVICES", [(d.name, d.type) for d in prefs.devices])
except Exception as e:
    print("CYCLES_ERR", e)
print("GPU_BACKEND", bpy.context.preferences.system.gpu_backend if hasattr(bpy.context.preferences.system,'gpu_backend') else 'n/a')
