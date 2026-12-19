"""Secondary motion: spring-chain bones for HAIR and COAT (verlet + stiffness +
damping + gravity + drag + wind + sphere/capsule collision), baked per action."""
import bpy, math
from mathutils import Vector, Matrix, Quaternion
import dims as D
import geo_hair as GH
import geo_coat as GK

FPS = 24.0


def V(x, y, z):
    return Vector((x, y, z))


# ---------------------------------------------------------------- chain defs
def hair_chains():
    ch = []
    # bangs (over the forehead / between the eyes)
    for k, t in enumerate([-0.72, -0.36, 0.0, 0.36, 0.72]):
        th = GH.edge_theta(t) * 0.86
        root = GH.scalp_pt(t, th, 0.004)
        d = V(math.sin(t) * 0.35, -0.35, -1.0).normalized()
        ch.append(dict(name=f'HR_bang{k}', root=root, dir=d, length=0.115, nb=3, parent='DEF-spine.006'))
    # sides
    for sx in (1, -1):
        t = sx * 1.15
        th = GH.edge_theta(t) * 0.86
        root = GH.scalp_pt(t, th, 0.004)
        d = V(sx * 0.55, 0.15, -0.85).normalized()
        ch.append(dict(name=f'HR_side{sx}', root=root, dir=d, length=0.125, nb=3, parent='DEF-spine.006'))
    # top layers sweeping back
    for sx in (1, -1):
        t = sx * 0.55
        root = GH.scalp_pt(t, GH.edge_theta(t) * 0.42, 0.006)
        d = V(sx * 0.3, 0.7, -0.45).normalized()
        ch.append(dict(name=f'HR_top{sx}', root=root, dir=d, length=0.13, nb=3, parent='DEF-spine.006'))
    # back layers
    for k, t in enumerate([math.pi - 0.6, math.pi, math.pi + 0.6]):
        root = GH.scalp_pt(t, GH.edge_theta(t) * 0.93, 0.004)
        d = V(math.sin(t) * 0.25, 0.5, -0.86).normalized()
        ch.append(dict(name=f'HR_back{k}', root=root, dir=d, length=0.135, nb=3, parent='DEF-spine.006'))
    # nape flicks
    for sx in (1, -1):
        t = math.pi + sx * 0.45
        root = GH.scalp_pt(t, GH.edge_theta(t) * 1.0, 0.004)
        d = V(sx * 0.35, 0.78, -0.45).normalized()
        ch.append(dict(name=f'HR_nape{sx}', root=root, dir=d, length=0.085, nb=2, parent='DEF-spine.006'))
    return ch


def coat_chains():
    ch = []
    fracs = [0.03, 0.15, 0.28, 0.41, 0.50, 0.59, 0.72, 0.85, 0.97]
    for k, f in enumerate(fracs):
        j = f * GK.N_T
        nb = 3 if (k == 0 or k == len(fracs) - 1) else 4
        joints = [GK.coat_pt(GK.U_W + (1.0 - GK.U_W) * (i / nb), j) for i in range(nb + 1)]
        ch.append(dict(name=f'CT_{k}', joints=joints, nb=nb, parent='DEF-spine', is_coat=True))
    return ch


# ---------------------------------------------------------------- build bones
def build_chains(rig):
    """Create the chain bones in the armature (edit mode). Returns list of chain dicts
    with bones, joints (world rest positions) and parent names."""
    chains = []
    for spec in hair_chains():
        joints = [spec['root'] + spec['dir'] * (spec['length'] * i / spec['nb']) for i in range(spec['nb'] + 1)]
        chains.append(dict(name=spec['name'], joints=joints, nb=spec['nb'], parent=spec['parent'], is_coat=False))
    for spec in coat_chains():
        chains.append(dict(name=spec['name'], joints=spec['joints'], nb=spec['nb'], parent=spec['parent'], is_coat=True))

    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='EDIT')
    eb = rig.data.edit_bones
    for b in list(eb):
        if b.name.startswith(('HR_', 'CT_')):
            eb.remove(b)
    for ch in chains:
        prev = eb[ch['parent']]
        ch['bones'] = []
        for i in range(ch['nb']):
            b = eb.new(f"{ch['name']}_{i}")
            b.head = ch['joints'][i]
            b.tail = ch['joints'][i + 1]
            b.parent = prev
            b.use_connect = False
            b.use_deform = True
            prev = b
            ch['bones'].append(b.name)
    bpy.ops.object.mode_set(mode='OBJECT')
    return chains


# ---------------------------------------------------------------- weights
def bind_hair_weights(hair_ob, rig, chains):
    """Hair: keep the head rigid near the scalp and hand over to the chains outward."""
    import numpy as np
    hair_chains_ = [c for c in chains if not c['is_coat']]
    me = hair_ob.data
    n = len(me.vertices)
    P = np.empty((n, 3)); me.vertices.foreach_get('co', P.reshape(-1))
    # per-chain: list of (bone, seg index, a, b)
    segs = []
    for c in hair_chains_:
        for i in range(c['nb']):
            segs.append((c['bones'][i], c['name'], i, np.array(c['joints'][i][:]), np.array(c['joints'][i + 1][:])))
    # nearest chain (by root + segment distance)
    best = np.full(n, 1e9)
    best_chain = np.zeros(n, dtype=int)
    best_seg = np.zeros(n, dtype=int)
    for ci, c in enumerate(hair_chains_):
        r0 = np.array(c['joints'][0][:])
        d = np.array(c['joints'][1][:]) - r0
        d = d / np.linalg.norm(d)
        dtp = (P - r0) @ d                       # distance along chain dir from the root
        perp = np.linalg.norm((P - r0) - np.outer(dtp, d), axis=1)
        # distance metric: prefer chains whose axis points at the vertex
        clen = (c['joints'][-1] - c['joints'][0]).length
        dist = np.where(dtp < 0, np.linalg.norm(P - r0, axis=1), np.sqrt(perp ** 2 + np.maximum(0.0, dtp - clen) ** 2))
        upd = dist < best
        best[upd] = dist[upd]; best_chain[upd] = ci; best_seg[upd] = np.clip((dtp[upd] / 0.03).astype(int), 0, c['nb'] - 1)

    # factor along the chain: 0 near the root, 1 outward
    idx = np.arange(n)
    roots = np.array([c['joints'][0][:] for c in hair_chains_])
    dirs = np.array([(c['joints'][1] - c['joints'][0]).normalized()[:] for c in hair_chains_])
    dvec = dirs[best_chain]
    lon = np.sum((P - roots[best_chain]) * dvec, axis=1)
    fac = np.clip((lon - 0.012) / 0.055, 0.0, 1.0)
    fac = fac * fac * (3 - 2 * fac)

    # distribute among the bones of the chosen chain by nearest segment
    W = {}
    for ci, c in enumerate(hair_chains_):
        sel = np.nonzero(best_chain == ci)[0]
        if len(sel) == 0:
            continue
        for bi, bn in enumerate(c['bones']):
            a = np.array(c['joints'][bi][:]); b = np.array(c['joints'][bi + 1][:])
            ab = b - a
            t = np.clip(((P[sel] - a) @ ab) / (ab @ ab), 0, 1)
            dist = np.linalg.norm(P[sel] - (a + t[:, None] * ab), axis=1)
            w = 1.0 / (dist + 1e-3) ** 4
            W.setdefault(bn, np.zeros(n))
            W[bn][sel] = w * fac[sel]
    # normalise chain weights per vertex, then scale by fac
    tot = np.zeros(n)
    for bn, w in W.items():
        tot += w
    tot[tot == 0] = 1.0
    for g in list(hair_ob.vertex_groups):
        if g.name.startswith(('HR_', 'CT_')):
            hair_ob.vertex_groups.remove(g)
    hg = hair_ob.vertex_groups.get('DEF-spine.006') or hair_ob.vertex_groups.new(name='DEF-spine.006')
    hg.add([int(i) for i in np.nonzero(fac < 0.999)[0]], 1.0, 'REPLACE')
    # scale existing head weight: set to (1 - fac) in the same call above
    for i in np.nonzero(fac < 0.999)[0]:
        hg.add([int(i)], float(1.0 - fac[i]), 'REPLACE')
    for bn, w in W.items():
        vg = hair_ob.vertex_groups.new(name=bn)
        vals = w / tot
        idxs = np.nonzero(vals > 1e-3)[0]
        q = np.round(vals[idxs], 3)
        for v in np.unique(q):
            sel = idxs[q == v]
            vg.add([int(k) for k in sel], float(v), 'REPLACE')


def bind_coat_weights(ob, rig, chains, z_blend_top=1.16, z_blend_bot=1.02):
    """Coat skirt / shreds / lower studs: fade existing DEF weights into skirt chains below the waist."""
    import numpy as np
    chain_ = [c for c in chains if c['is_coat']]
    me = ob.data
    n = len(me.vertices)
    if n == 0:
        return
    P = np.empty((n, 3)); me.vertices.foreach_get('co', P.reshape(-1))
    z = P[:, 2]
    fac = np.clip((z_blend_top - z) / (z_blend_top - z_blend_bot), 0.0, 1.0)
    fac = fac * fac * (3 - 2 * fac)
    sel_all = np.nonzero(fac > 0.01)[0]
    if len(sel_all) == 0:
        return
    for g in list(ob.vertex_groups):
        if g.name.startswith('CT_'):
            ob.vertex_groups.remove(g)
    # existing DEF groups: scale weights by (1 - fac)
    for g in ob.vertex_groups:
        if g.name.startswith(('HR_', 'CT_')):
            continue
        for i in sel_all:
            try:
                w = g.weight(int(i))
            except RuntimeError:
                continue
            if w > 0:
                nw = w * (1.0 - float(fac[i]))
                if nw < 1e-4:
                    g.remove([int(i)])
                else:
                    g.add([int(i)], nw, 'REPLACE')
    # nearest chain segment(s)
    W = {}
    for ci, c in enumerate(chain_):
        J = [np.array(p[:]) for p in c['joints']]
        for bi, bn in enumerate(c['bones']):
            a, b = J[bi], J[bi + 1]
            ab = b - a
            t = np.clip(((P[sel_all] - a) @ ab) / (ab @ ab), 0, 1)
            dist = np.linalg.norm(P[sel_all] - (a + t[:, None] * ab), axis=1)
            W.setdefault(bn, np.zeros(len(sel_all)))
            W[bn] = 1.0 / (dist + 0.01) ** 5
    tot = np.zeros(len(sel_all))
    for bn in W:
        tot += W[bn]
    tot[tot == 0] = 1
    for bn, w in W.items():
        vg = ob.vertex_groups.new(name=bn)
        vals = (w / tot) * fac[sel_all]
        idxs = np.nonzero(vals > 0.02)[0]
        if len(idxs) == 0:
            continue
        q = np.round(vals[idxs], 2)
        for v in np.unique(q):
            sel = idxs[q == v]
            vg.add([int(sel_all[k]) for k in sel], float(v), 'REPLACE')


# ---------------------------------------------------------------- simulation
def _seg_dist(p, a, b):
    ab = b - a
    L2 = ab.length_squared
    if L2 < 1e-12:
        return (p - a).length
    t = max(0.0, min(1.0, (p - a).dot(ab) / L2))
    return (p - (a + ab * t)).length


def project_sphere(p, c, r):
    d = p - c
    l = d.length
    if l < r and l > 1e-6:
        return c + d * (r / l)
    return p


def project_cylinder(p, cx, cy, r, z0, z1):
    if p.z < z0 or p.z > z1:
        return p
    d = Vector((p.x - cx, p.y - cy, 0.0))
    l = d.length
    if l < r and l > 1e-6:
        p = Vector((cx, cy, p.z)) + d * (r / l)
    return p


def simulate_action(rig, act, frames, chains, loop=True, params=None):
    """Spring-chain secondary simulation for one action; keys the chain bones."""
    scene = bpy.context.scene
    P = dict(gravity=-9.8, stiff_hair=0.16, stiff_coat=0.22, damp_hair=0.94, damp_coat=0.88,
             drag=0.35, wind=(0.0, 0.0, 0.0), wind_osc=0.0,
             max_lag_hair=0.009, max_lag_coat=0.048)
    if params:
        P.update(params)

    rig.animation_data.action = act
    try:
        rig.animation_data.action_slot = act.slots[0]
    except Exception:
        pass

    rest_mat = {b.name: b.matrix_local.copy() for b in rig.data.bones}
    state = {c['name']: [Vector(j) for j in c['joints']] for c in chains}
    last = {c['name']: [Vector(j) for j in c['joints']] for c in chains}
    prev_parent_pos = {}
    dt = 1.0 / FPS

    total = frames * 2 + 1 if loop else frames
    history = []
    hist_parents = []
    for step in range(total):
        f = 1 + (step % frames if loop else step)
        scene.frame_set(f)
        bpy.context.view_layer.update()
        dg = bpy.context.evaluated_depsgraph_get()
        rig_eval = rig.evaluated_get(dg)
        parent_pose = {}
        parent_rot = {}
        body_vel = {}
        for c in chains:
            pn = c['parent']
            if pn not in parent_pose:
                pm = rig_eval.pose.bones[pn].matrix.copy()
                delta = pm @ rest_mat[pn].inverted()
                parent_pose[pn] = delta
                parent_rot[pn] = pm.to_3x3()
                body_vel[pn] = delta.translation - prev_parent_pos.get(pn, delta.translation.copy())
                prev_parent_pos[pn] = delta.translation.copy()

        for c in chains:
            nm = c['name']
            pn = c['parent']
            delta = parent_pose[pn]
            nb = c['nb']
            J = c['joints']
            Ls = [(J[i + 1] - J[i]).length for i in range(nb)]
            rigid = [delta @ J[i] for i in range(nb + 1)]
            stiff = P['stiff_coat'] if c['is_coat'] else P['stiff_hair']
            damp = P['damp_coat'] if c['is_coat'] else P['damp_hair']
            bvel = body_vel[pn]
            cur_s = state[nm]
            last_s = last[nm]
            cur = [rigid[0]]
            wind = Vector(P['wind'])
            if P['wind_osc']:
                wind = wind + Vector((0.4 * math.sin(step * 0.55), 0.1 * math.sin(step * 0.31),
                                      0.9 * math.sin(step * 0.47 + 1.0))) * P['wind_osc']
            acc = Vector((0.0, 0.0, P['gravity'] * dt * dt)) + wind * (dt * dt) * 55.0
            for i in range(1, nb + 1):
                v = (cur_s[i] - last_s[i]) * damp
                v = v + (bvel - v) * (P['drag'] * 0.25)
                pred = cur_s[i] + v + acc
                target = pred.lerp(rigid[i], stiff)
                d = target - cur[i - 1]
                if d.length < 1e-8:
                    d = rigid[i] - rigid[i - 1]
                d.normalize()
                p_new = cur[i - 1] + d * Ls[i - 1]
                if not c['is_coat']:
                    p_new = project_sphere(p_new, Vector((0.0, 0.008, 1.700)), 0.100)   # skull
                    p_new = project_sphere(p_new, Vector((0.0, 0.050, 1.565)), 0.078)   # collar back
                else:
                    for sx in (1, -1):
                        p_new = project_cylinder(p_new, sx * D.HIP_L[0], 0.0, 0.095, 0.10, 0.94)
                    p_new = project_cylinder(p_new, 0.0, 0.02, 0.20, 0.80, 1.16)
                # lag limit: keeps the chain inside a believable envelope around the rigid pose
                lag = p_new - rigid[i]
                mlim = (P['max_lag_coat'] if c['is_coat'] else P['max_lag_hair']) * i
                if lag.length > mlim and lag.length > 1e-9:
                    p_new = rigid[i] + lag * (mlim / lag.length)
                    dd = p_new - cur[i - 1]
                    if dd.length > 1e-9:
                        p_new = cur[i - 1] + dd.normalized() * Ls[i - 1]
                cur.append(p_new)
            last[nm] = [p.copy() for p in cur_s]
            state[nm] = cur
        history.append({nm: [p.copy() for p in state[nm]] for nm in state})
        hist_parents.append(dict(parent_rot))

    start = frames if loop else 0
    nkeys = frames + (1 if loop else 0)
    for k in range(nkeys):
        f = 1 + k
        idx = min(start + k, len(history) - 1)
        parents_rot = hist_parents[idx]
        for c in chains:
            nm = c['name']
            pn = c['parent']
            pts = history[idx][nm]
            prev_rot = None
            for i, bn in enumerate(c['bones']):
                b = rig.data.bones[bn]
                r_rest_world = b.matrix_local.to_3x3()
                if i == 0:
                    parent_rest_rot = rig.data.bones[pn].matrix_local.to_3x3()
                    parent_pose_rot = parents_rot[pn]
                else:
                    parent_rest_rot = rig.data.bones[c['bones'][i - 1]].matrix_local.to_3x3()
                    parent_pose_rot = prev_rot
                rest_dir = (Vector(c['joints'][i + 1]) - Vector(c['joints'][i])).normalized()
                cur_dir = pts[i + 1] - pts[i]
                if cur_dir.length < 1e-6:
                    cur_dir = rest_dir.copy()
                cur_dir.normalize()
                qd = rest_dir.rotation_difference(cur_dir)
                R_des = qd.to_matrix() @ r_rest_world
                R_rest_local = parent_rest_rot.inverted() @ r_rest_world
                R_rigid = parent_pose_rot @ R_rest_local
                Dq = (R_rigid.transposed() @ R_des).to_quaternion()
                # hard angle clamp per bone keeps the chains stable (no flips)
                max_ang = math.radians(11.0 if c['is_coat'] else 20.0)
                if Dq.angle > max_ang:
                    axis, _ = Dq.to_axis_angle()
                    if axis.length < 1e-6:
                        Dq = Quaternion((1, 0, 0, 0))
                    else:
                        Dq = Quaternion(axis, max_ang)
                L = Dq
                pb = rig.pose.bones[bn]
                q = L
                if pb.rotation_mode == 'QUATERNION':
                    pb.rotation_quaternion = q
                    pb.keyframe_insert('rotation_quaternion', frame=f)
                else:
                    pb.rotation_euler = q.to_euler(pb.rotation_mode)
                    pb.keyframe_insert('rotation_euler', frame=f)
                prev_rot = R_des
    rig.animation_data.action = None


PARAMS = {
    'IDLE': dict(gravity=-9.8),
    'WALK': dict(gravity=-9.8, wind=(0.0, -0.10, 0.0), drag=0.35),
    'RUN': dict(gravity=-9.8, wind=(0.0, -0.45, 0.05), drag=0.45, stiff_coat=0.17, damp_coat=0.87),
    'CROUCH': dict(gravity=-9.8, stiff_coat=0.30, damp_coat=0.92, wind=(0.0, -0.06, 0.0)),
    'JUMP': dict(gravity=-9.8, wind=(0.0, -0.10, 0.18), wind_osc=0.45, stiff_coat=0.17, stiff_hair=0.19,
                 damp_coat=0.88, damp_hair=0.90, max_lag_hair=0.011),
    'FLY': dict(gravity=-9.8, wind=(0.0, 2.2, 0.45), wind_osc=0.8, drag=0.25, stiff_coat=0.10, stiff_hair=0.11,
                damp_coat=0.90, damp_hair=0.94, max_lag_coat=0.065, max_lag_hair=0.014),
}
