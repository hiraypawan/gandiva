"""Scalp query helpers on the imported head (ray casts against the 'Head' mesh).

Convention (kept compatible with secondary.py and geo_hair2.py):
  t      azimuth around the head: 0 = front (-Y), pi/2 = left (+X), pi = back (+Y)
  theta  normalised radial coordinate from the crown (0) to the hairline (1)
"""
import bpy, math
from mathutils import Vector
from charlib import TAU

C_TOP = Vector((0.0, 0.0120, 1.7000))
_CACHE = {}


def _bvh():
    ob = bpy.data.objects.get('Head')
    if ob is None:
        return None
    key = (ob.name, len(ob.data.vertices))
    t = _CACHE.get(key)
    if t is None:
        from mathutils.bvhtree import BVHTree
        me = ob.data
        t = BVHTree.FromPolygons([v.co.copy() for v in me.vertices], [list(p.vertices) for p in me.polygons])
        _CACHE[key] = t
    return t


def edge_theta(t):
    """Hairline parameter (1.0 == hairline)."""
    return 1.0


def _theta_max(t):
    tt = abs(((t + math.pi) % TAU) - math.pi)          # 0 front .. pi back
    return 1.20 + 1.05 * (tt / math.pi) ** 1.6


def _dir(t, theta):
    th = theta * _theta_max(t)
    return Vector((math.sin(th) * math.sin(t), -math.sin(th) * math.cos(t), math.cos(th)))


def _cast(t, theta):
    d = _dir(t, theta)
    bvh = _bvh()
    if bvh is not None:
        loc, n, i, dist = bvh.ray_cast(C_TOP + d * 0.6, -d)
        if loc is not None:
            return d, loc, n
    return d, C_TOP + d * 0.105, d


def scalp_pt(t, theta, inflate=0.0):
    d, loc, n = _cast(t, theta)
    return loc + d * inflate


def scalp_dir(t, theta):
    d, loc, n = _cast(t, theta)
    if n is not None:
        if n.dot(d) < 0:
            n = -n
        return n.normalized()
    return d.normalized()
