"""Studio: world, 3-point lights, cameras, floor."""
import bpy, math
from mathutils import Vector


def _light(name, kind, loc, energy, color, size=1.0, target=(0, 0, 1.0), coll=None):
    ld = bpy.data.lights.new(name, kind)
    ld.energy = energy
    ld.color = color
    if kind == 'AREA':
        ld.size = size
    ob = bpy.data.objects.new(name, ld)
    (coll or bpy.context.scene.collection).objects.link(ob)
    ob.location = loc
    d = (Vector(target) - Vector(loc))
    ob.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    for attr in ('visible_camera', 'visible_glossy'):
        try:
            setattr(ob, attr, attr != 'visible_camera')
        except Exception:
            pass
    return ob


def setup_studio(coll, floor=True):
    scene = bpy.context.scene
    # --- world: dark blue-violet studio with a soft overhead gradient ------
    w = bpy.data.worlds.get('StudioWorld') or bpy.data.worlds.new('StudioWorld')
    scene.world = w
    w.use_nodes = True
    nt = w.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = nt.nodes.new('ShaderNodeOutputWorld'); out.location = (400, 0)
    bg = nt.nodes.new('ShaderNodeBackground'); bg.location = (200, 0)
    tc = nt.nodes.new('ShaderNodeTexCoord'); tc.location = (-600, 0)
    sep = nt.nodes.new('ShaderNodeSeparateXYZ'); sep.location = (-420, 0)
    ramp = nt.nodes.new('ShaderNodeValToRGB'); ramp.location = (-200, 0)
    el = ramp.color_ramp.elements
    el[0].position = 0.35
    el[0].color = (0.012, 0.012, 0.022, 1)
    el[1].position = 0.95
    el[1].color = (0.10, 0.11, 0.20, 1)
    mid = el.new(0.62)
    mid.color = (0.035, 0.035, 0.07, 1)
    nt.links.new(tc.outputs['Generated'], sep.inputs['Vector'])
    mapr = nt.nodes.new('ShaderNodeMapRange'); mapr.location = (-380, -160)
    mapr.inputs['From Min'].default_value = -1.0
    mapr.inputs['From Max'].default_value = 1.0
    nt.links.new(sep.outputs['Z'], mapr.inputs['Value'])
    nt.links.new(mapr.outputs['Result'], ramp.inputs['Fac'])
    nt.links.new(ramp.outputs['Color'], bg.inputs['Color'])
    bg.inputs['Strength'].default_value = 1.0
    nt.links.new(bg.outputs['Background'], out.inputs['Surface'])

    # --- 3-point lighting ---------------------------------------------------
    _light('KeyLight', 'AREA', (-2.05, -2.05, 2.62), 520, (1.0, 0.96, 0.92), 1.1, (0, 0, 1.66), coll)
    _light('FillLight', 'AREA', (2.7, -1.9, 1.72), 180, (0.72, 0.78, 1.0), 2.4, (0, 0, 1.62), coll)
    _light('RimLight', 'AREA', (1.5, 2.9, 2.55), 620, (0.72, 0.70, 1.0), 1.0, (0, 0, 1.70), coll)
    _light('RimLight2', 'AREA', (-2.3, 2.3, 1.60), 320, (1.0, 0.45, 0.5), 1.3, (0, 0, 1.68), coll)

    if floor:
        me = bpy.data.meshes.new('StudioFloor')
        r = 9.0
        me.from_pydata([(-r, -r, 0), (r, -r, 0), (r, r, 0), (-r, r, 0)], [], [(0, 1, 2, 3)])
        me.update()
        fo = bpy.data.objects.new('StudioFloor', me)
        coll.objects.link(fo)
        mat = bpy.data.materials.new('MAT_StudioFloor')
        mat.use_nodes = True
        b = mat.node_tree.nodes.get('Principled BSDF')
        b.inputs['Base Color'].default_value = (0.035, 0.035, 0.05, 1)
        b.inputs['Roughness'].default_value = 0.35
        me.materials.append(mat)
    return coll


def make_camera(coll, name='Camera'):
    cd = bpy.data.cameras.new(name)
    cd.lens = 85
    cd.sensor_width = 36
    cam = bpy.data.objects.new(name, cd)
    coll.objects.link(cam)
    return cam


def aim_camera(cam, angle_deg, dist=5.6, height=0.98, target=(0, 0, 0.95), lens=85):
    a = math.radians(angle_deg)
    loc = Vector((math.sin(a) * dist, -math.cos(a) * dist, height))
    cam.location = loc
    cam.data.lens = lens
    d = Vector(target) - loc
    cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()


def set_engine(engine='EEVEE', samples=32, res=(800, 1200)):
    scene = bpy.context.scene
    if engine == 'CYCLES':
        scene.render.engine = 'CYCLES'
        scene.cycles.samples = samples
        scene.cycles.use_denoising = True
        try:
            prefs = bpy.context.preferences.addons['cycles'].preferences
            prefs.compute_device_type = 'OPTIX'
            prefs.refresh_devices()
            for d in prefs.devices:
                d.use = (d.type != 'CPU')
            scene.cycles.device = 'GPU'
        except Exception as e:
            print('cycles gpu setup failed', e)
    else:
        scene.render.engine = 'BLENDER_EEVEE'
        # EEVEE cannot render particle hair (black frame) - hide the hair emitter for EEVEE renders
        for ob in bpy.data.objects:
            if ob.get('is_particle_hair'):
                ob.hide_render = True
        try:
            scene.eevee.taa_render_samples = samples
        except Exception:
            pass
        for attr, val in (('use_raytracing', True), ('use_shadows', True)):
            try:
                setattr(scene.eevee, attr, val)
            except Exception:
                pass
    scene.render.resolution_x, scene.render.resolution_y = res
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = False
    scene.view_settings.view_transform = 'AgX'
    try:
        scene.view_settings.look = 'AgX - Medium High Contrast'
    except Exception:
        pass
    scene.render.image_settings.file_format = 'PNG'
