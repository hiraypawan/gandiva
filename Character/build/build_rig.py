"""Stage 2: build rigify rig, bind meshes, save out/rigged.blend."""
import bpy, sys, os, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import importlib, charlib, dims, rig as RIGMOD
importlib.reload(charlib); importlib.reload(dims); importlib.reload(RIGMOD)

t0 = time.time()
c_coll = bpy.data.collections.get('RIG') or charlib.ensure_collection('RIG')
rig = RIGMOD.build_rig(c_coll)
print('rig built', time.time() - t0)
for n in ('upper_arm_parent.L', 'thigh_parent.L', 'upper_arm_parent.R', 'thigh_parent.R', 'torso'):
    pb = rig.pose.bones.get(n)
    if pb:
        print('PARENTPROPS', n, {k: pb[k] for k in pb.keys() if not k.startswith('_')})

rep = RIGMOD.bind_all(rig)
print('bound', time.time() - t0)
for k, v in rep.items():
    print('  BIND', k, v)

# IK defaults: legs IK (IK_FK=0), arms FK (IK_FK=1)
for n in ('thigh_parent.L', 'thigh_parent.R'):
    b = rig.pose.bones.get(n)
    if b and 'IK_FK' in b.keys():
        b['IK_FK'] = 0.0
for n in ('upper_arm_parent.L', 'upper_arm_parent.R'):
    b = rig.pose.bones.get(n)
    if b and 'IK_FK' in b.keys():
        b['IK_FK'] = 1.0

out = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'out', 'rigged.blend')
bpy.ops.wm.save_as_mainfile(filepath=out)
print('SAVED', out, 'time', time.time() - t0)
