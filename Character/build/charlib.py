"""Shared geometry + material helpers for the gothic vampire noble build."""
import bpy, bmesh, math, random
from mathutils import Vector, Matrix, Quaternion

TAU = math.tau


# --------------------------------------------------------------------------
# collections / objects
# --------------------------------------------------------------------------
def ensure_collection(name, parent=None):
    c = bpy.data.collections.get(name)
    if c is None:
        c = bpy.data.collections.new(name)
        (parent or bpy.context.scene.collection).children.link(c)
    return c


def recalc_normals(me):
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    me.update()


def obj_from_grid(name, rows, coll, closed_u=False, cap_top=False, cap_bottom=False,
                  mat=None, smooth=True, recalc=True, merge=1e-5):
    """rows: list of rings (each a list of Vector/tuples, same length). Builds quads."""
    verts = []
    faces = []
    n = len(rows[0])
    for r in rows:
        verts.extend([tuple(p) for p in r])
    nv = len(rows)
    jmax = n if closed_u else n - 1
    for i in range(nv - 1):
        for j in range(jmax):
            a = i * n + j
            b = i * n + (j + 1) % n
            c = (i + 1) * n + (j + 1) % n
            d = (i + 1) * n + j
            faces.append((a, b, c, d))
    if cap_top:
        faces.append(tuple(range((nv - 1) * n, nv * n)))
    if cap_bottom:
        faces.append(tuple(reversed(range(0, n))))
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    if recalc:
        recalc_normals(me)
    if merge:
        bm = bmesh.new()
        bm.from_mesh(me)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=merge)
        bm.to_mesh(me)
        bm.free()
    me.update()
    ob = bpy.data.objects.new(name, me)
    coll.objects.link(ob)
    if mat is not None:
        me.materials.append(mat)
    if smooth:
        for p in me.polygons:
            p.use_smooth = True
    return ob


def obj_from_poly(name, verts, faces, coll, mat=None, smooth=False):
    return obj_from_grid(name, [verts], coll, closed_u=False, mat=mat, smooth=smooth) if False else _poly(name, verts, faces, coll, mat, smooth)


def _poly(name, verts, faces, coll, mat=None, smooth=False):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], faces)
    me.update()
    ob = bpy.data.objects.new(name, me)
    coll.objects.link(ob)
    if mat is not None:
        me.materials.append(mat)
    if smooth:
        for p in me.polygons:
            p.use_smooth = True
    return ob


def apply_modifiers(ob):
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.select_all(action='DESELECT')
    ob.select_set(True)
    for m in list(ob.modifiers):
        try:
            bpy.ops.object.modifier_apply(modifier=m.name)
        except Exception as e:
            print('apply fail', ob.name, m.name, e)


def join(objs, name, coll=None):
    """Join objects into the first one (applies modifiers first)."""
    objs = [o for o in objs if o is not None]
    if not objs:
        return None
    for o in objs:
        if o.modifiers:
            apply_modifiers(o)
    if coll is not None:
        for o in objs:
            if coll not in o.users_collection:
                move_to_collection(o, coll)
    if len(objs) == 1:
        objs[0].name = name
        objs[0].data.name = name
        return objs[0]
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    ob.name = name
    ob.data.name = name
    if len(ob.data.uv_layers) > 0:
        ob.data.uv_layers.active = ob.data.uv_layers[0]
        try:
            ob.data.uv_layers[0].active_render = True
        except Exception:
            pass
    return ob


def solidify(ob, thickness=0.006, offset=-1.0, mat_offset=0, rim_offset=0, mat_lining=None):
    m = ob.modifiers.new('Solidify', 'SOLIDIFY')
    m.thickness = thickness
    m.offset = offset
    m.use_even_offset = False
    m.use_rim = True
    m.material_offset = mat_offset
    m.material_offset_rim = rim_offset
    if mat_lining is not None:
        ob.data.materials.append(mat_lining)
    return m


def subsurf(ob, levels=1, render_levels=None):
    m = ob.modifiers.new('Subsurf', 'SUBSURF')
    m.levels = levels
    m.render_levels = levels if render_levels is None else render_levels
    return m


# --------------------------------------------------------------------------
# cross-sections
# --------------------------------------------------------------------------
def se(v, e):
    return math.copysign(abs(v) ** e, v)


def ring_xy(z, rx, ry, cx=0.0, cy=0.0, n=24, p=2.3, t0=0.0, t1=TAU, closed=True):
    """Horizontal ring around Z. t=0 is FRONT (-Y), t=+pi/2 is character LEFT (+X)."""
    e = 2.0 / p
    pts = []
    count = n if closed else n
    for j in range(n):
        f = j / (n if closed else (n - 1))
        t = t0 + (t1 - t0) * f
        sx = se(math.sin(t), e)
        sy = se(math.cos(t), e)
        pts.append(Vector((cx + rx * sx, cy - ry * sy, z)))
    return pts


def smoothstep(a, b, x):
    if a == b:
        return 0.0 if x < a else 1.0
    t = max(0.0, min(1.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def lerp(a, b, t):
    return a + (b - a) * t


def catmull(points, u):
    """Evaluate a Catmull-Rom spline through points at u in [0,1]."""
    n = len(points) - 1
    if n <= 0:
        return Vector(points[0])
    x = max(0.0, min(1.0, u)) * n
    i = int(min(n - 1, math.floor(x)))
    t = x - i
    p0 = Vector(points[max(0, i - 1)])
    p1 = Vector(points[i])
    p2 = Vector(points[min(n, i + 1)])
    p3 = Vector(points[min(n, i + 2)])
    t2, t3 = t * t, t * t * t
    return 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3)


def tube_rows(points, radii, n=12, up_hint=Vector((0, 0, 1)), p=2.0, flatten=None):
    """Build rings along a polyline with parallel-transport frames.
    radii: list of (rx, ry) or scalars per point."""
    pts = [Vector(q) for q in points]
    tangents = []
    for i in range(len(pts)):
        if i == 0:
            t = pts[1] - pts[0]
        elif i == len(pts) - 1:
            t = pts[-1] - pts[-2]
        else:
            t = pts[i + 1] - pts[i - 1]
        tangents.append(t.normalized())
    # initial frame
    t0 = tangents[0]
    ref = up_hint if abs(up_hint.dot(t0)) < 0.9 else Vector((0, 1, 0))
    x = (ref - t0 * ref.dot(t0)).normalized()
    y = t0.cross(x).normalized()
    rows = []
    for i, (c, t) in enumerate(zip(pts, tangents)):
        if i > 0:
            # rotate previous frame onto new tangent
            axis = tangents[i - 1].cross(t)
            if axis.length > 1e-8:
                ang = tangents[i - 1].angle(t)
                q = Quaternion(axis.normalized(), ang)
                x = (q @ x).normalized()
                y = (q @ y).normalized()
        r = radii[i]
        if isinstance(r, (int, float)):
            rx = ry = float(r)
        else:
            rx, ry = r
        ring = []
        e = 2.0 / p
        for j in range(n):
            a = TAU * j / n
            ring.append(c + x * (rx * se(math.cos(a), e)) + y * (ry * se(math.sin(a), e)))
        rows.append(ring)
    return rows


def mirror_object(ob, new_name=None, coll=None):
    """Duplicate an object mirrored across X=0 (left -> right)."""
    me = ob.data.copy()
    bm = bmesh.new()
    bm.from_mesh(me)
    for v in bm.verts:
        v.co.x = -v.co.x
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    me.name = new_name or (ob.name.replace('.L', '.R') if '.L' in ob.name else ob.name + '.R')
    ob2 = bpy.data.objects.new(new_name or (ob.name.replace('.L', '.R') if '.L' in ob.name else ob.name + '.R'), me)
    (coll or ob.users_collection[0]).objects.link(ob2)
    ob2.matrix_world = ob.matrix_world.copy()
    return ob2


def move_to_collection(ob, coll):
    for c in list(ob.users_collection):
        c.objects.unlink(ob)
    coll.objects.link(ob)


def set_origin(ob, loc):
    ob.data.transform(Matrix.Translation(-Vector(loc)))
    ob.location = Vector(loc)
