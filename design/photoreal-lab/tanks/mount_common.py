"""Helpers shared by the ten mount designs."""
import math
from mathutils import Vector, Matrix
import bubble_lib as bl
from parts_lib import Tr, Rx, Ry, Rz, frame, I4


GW = Matrix.Diagonal((1.3, 1.0, 1.3, 1.0))  # make the guns chunkier so they read top-down


def sph(theta_deg, phi_deg, R=1.0, c=(0, 0, 0)):
    """Point on a sphere: polar angle from +Z, azimuth from +X."""
    t, p = math.radians(theta_deg), math.radians(phi_deg)
    return Vector(c) + Vector((R * math.sin(t) * math.cos(p), R * math.sin(t) * math.sin(p), R * math.cos(t)))


def base_specs(deform_main=None, holes_main=None, extra_main=None):
    """The shared tank body: big front bubble M plus a rear bubble and two small ones."""
    M = (Vector((0, 0, 0)), 1.0)
    B = bl.touch(M, 270, 0.82)
    C = bl.touch(B, 205, 0.55)
    D = bl.touch(B, 335, 0.5)
    specs = [
        dict(c=M[0], r=1.0, deform=deform_main, holes=holes_main or [], seed=1.0),
        dict(c=B[0], r=B[1], seed=2.7),
        dict(c=C[0], r=C[1], seed=4.1),
        dict(c=D[0], r=D[1], seed=5.9),
    ]
    return specs


def arc_points(R, a_dir_deg, t0, t1, n=48, center=(0, 0, 0)):
    """Points on a circle in the vertical plane through azimuth a_dir (angle t from the horizontal)."""
    a = math.radians(a_dir_deg)
    d = Vector((math.cos(a), math.sin(a), 0))
    z = Vector((0, 0, 1))
    pts = []
    for i in range(n + 1):
        t = math.radians(t0 + (t1 - t0) * i / n)
        pts.append(Vector(center) + (d * math.cos(t) + z * math.sin(t)) * R)
    return pts, Vector((-math.sin(a), math.cos(a), 0))


def ribbon(kit, key, pts, side, width, thick, closed=False):
    prof = [(-thick / 2, -width / 2), (thick / 2, -width / 2), (thick / 2, width / 2), (-thick / 2, width / 2)]
    kit.sweep(key, pts, prof, hint=side, closed=closed)


def cap_shell(kit, key, R_in, R_out, theta_deg, P=I4, seg=48):
    """Spherical cap shell about the local +Z axis (dome plate)."""
    prof = []
    steps = 10
    for i in range(steps + 1):
        th = math.radians(theta_deg * i / steps)
        prof.append((R_out * math.cos(th), R_out * math.sin(th)))
    for i in range(steps, -1, -1):
        th = math.radians(theta_deg * i / steps)
        prof.append((R_in * math.cos(th), R_in * math.sin(th)))
    # lathe axis is local +Y; rotate so it points +Z
    kit.lathe(key, prof, P @ Rx(math.pi / 2), seg)


def bolt(kit, key, pos, normal, r=0.03, h=0.03):
    """Hex-ish bolt head standing on a surface at pos along normal."""
    P = frame(pos, normal, (0, 0, 1) if abs(Vector(normal).normalized().z) < 0.9 else (0, 1, 0))
    kit.cyl(key, r, h, P, seg=6)
    kit.cyl(key, r * 0.5, h * 1.3, P, seg=8)
