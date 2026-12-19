"""Stage 3: create the six actions, verify deformation numerically, save animated.blend."""
import bpy, sys, os, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import importlib, animlib, anim
importlib.reload(animlib); importlib.reload(anim)

t0 = time.time()
rig = bpy.data.objects['RIG_VampireNoble']
bpy.context.view_layer.objects.active = rig
acts = anim.build_all_actions(rig)
print('actions built %.1fs' % (time.time() - t0))


def eval_bounds(obname):
    dg = bpy.context.evaluated_depsgraph_get()
    ob = bpy.data.objects[obname].evaluated_get(dg)
    me = ob.to_mesh()
    zs = [v.co.z for v in me.vertices]
    ys = [v.co.y for v in me.vertices]
    ob.to_mesh_clear()
    return min(zs), max(zs), min(ys), max(ys)


scene = bpy.context.scene
rig.animation_data.action = None


def set_action(name):
    act = bpy.data.actions[name]
    rig.animation_data.action = act
    try:
        rig.animation_data.action_slot = act.slots[0]
    except Exception as e:
        print('slot err', e)


for name, fr in (('IDLE', 1), ('JUMP', 5), ('JUMP', 18), ('JUMP', 36), ('CROUCH', 5), ('RUN', 5), ('FLY', 12), ('WALK', 8)):
    set_action(name)
    scene.frame_set(fr)
    bpy.context.view_layer.update()
    bmin, bmax, bymin, bymax = eval_bounds('Boots')
    hc = bpy.data.objects['Coat'].evaluated_get(bpy.context.evaluated_depsgraph_get())
    me = hc.to_mesh()
    cz = [v.co.z for v in me.vertices]
    cy = [v.co.y for v in me.vertices]
    hc.to_mesh_clear()
    print(f'CHECK {name}@{fr}: boots z[{bmin:.3f},{bmax:.3f}] coat z[{min(cz):.3f},{max(cz):.3f}] coat y[{min(cy):.3f},{max(cy):.3f}]')

rig.animation_data.action = None
scene.frame_set(1)

out = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'out', 'animated.blend')
bpy.ops.wm.save_as_mainfile(filepath=out)
print('SAVED', out, 'time %.1f' % (time.time() - t0))
