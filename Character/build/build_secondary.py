"""Stage 4: hair + coat spring-chain secondary motion, baked into each action."""
import bpy, sys, os, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import importlib, charlib, dims, geo_hair, geo_coat, secondary
for m in (charlib, dims, geo_hair, geo_coat, secondary):
    importlib.reload(m)
from secondary import build_chains, bind_hair_weights, bind_coat_weights, simulate_action, PARAMS
import anim

t0 = time.time()
rig = bpy.data.objects['RIG_VampireNoble']
chains = build_chains(rig)
print('chains', len(chains), 'bones', sum(c['nb'] for c in chains))

hair = bpy.data.objects['Hair']
if hair.get('is_particle_hair'):
    print('hair emitter is particle-based: kept rigid to DEF-spine.006 (no HR chain weights) %.1fs' % (time.time() - t0))
else:
    bind_hair_weights(hair, rig, chains)
    print('hair weights bound %.1fs' % (time.time() - t0))
for nm in ('Coat', 'CoatShreds', 'CoatStuds', 'CoatBackDetails'):
    bind_coat_weights(bpy.data.objects[nm], rig, chains)
print('coat weights bound %.1fs' % (time.time() - t0))

for name, frames, fn, loop in anim.ACTIONS:
    act = bpy.data.actions[name]
    simulate_action(rig, act, frames, chains, loop=loop, params=PARAMS.get(name))
    print('simulated', name, '%.1fs' % (time.time() - t0))

# re-finish actions (bezier + cyclic) after the new fcurves were added
from animlib import finish_action
for name, frames, fn, loop in anim.ACTIONS:
    act = bpy.data.actions[name]
    for tr in rig.animation_data.nla_tracks:
        if tr.name == name:
            for st in tr.strips:
                st.action_frame_start = 1
                st.action_frame_end = frames
                st.frame_start = 1
                st.frame_end = frames
    finish_action(rig, act, frames, loop)

# ---- verification: secondary motion really lags behind the head -------------
import secondary as S
scene = bpy.context.scene
for aname, fr in (('IDLE', 24), ('WALK', 9), ('RUN', 5), ('JUMP', 20), ('FLY', 12)):
    act = bpy.data.actions[aname]
    rig.animation_data.action = act
    try:
        rig.animation_data.action_slot = act.slots[0]
    except Exception:
        pass
    scene.frame_set(fr)
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    re = rig.evaluated_get(dg)
    headp = re.pose.bones['DEF-spine.006'].tail.copy()
    devs = []
    for bn in ('HR_bang0_2', 'HR_back1_2', 'CT_4_3', 'CT_1_3'):
        pb = re.pose.bones[bn]
        devs.append(round((pb.tail - pb.head).length, 4))
    # deviation from rest length: chain stretch/shortening
    out = []
    for bn in ('HR_bang0_2', 'CT_4_3'):
        b = rig.data.bones[bn]
        rest_len = (b.tail_local - b.head_local).length
        cur_len = (re.pose.bones[bn].tail - re.pose.bones[bn].head).length
        out.append(f'{bn}:{cur_len - rest_len:+.4f}')
    print('SEC', aname, fr, 'head', tuple(round(v, 3) for v in headp), ' '.join(out))
rig.animation_data.action = None
scene.frame_set(1)

out = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'out', 'secondary.blend')
bpy.ops.wm.save_as_mainfile(filepath=out)
print('SAVED', out, 'time %.1f' % (time.time() - t0))
