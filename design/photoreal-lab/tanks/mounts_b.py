"""Mount designs 6-10. Each returns (specs, kit)."""
import math
import random
from mathutils import Vector, Matrix, noise
import bubble_lib as bl
from parts_lib import Kit, GUNS, Tr, Rx, Ry, Rz, Sc, frame, I4
from mount_common import sph, base_specs, arc_points, ribbon, cap_shell, bolt, GW


def jitter(bm, amp, scale, seed=0.0):
    for v in bm.verts:
        p = v.co
        d = Vector(
            (
                noise.noise(p * scale + Vector((seed, 0, 0))),
                noise.noise(p * scale + Vector((0, seed + 7, 0))),
                noise.noise(p * scale + Vector((0, 0, seed + 13))),
            )
        )
        v.co = p + d * amp


def geodesic(a, b, n=16, R=1.0):
    return [slerp3(a, b, i / n) * R for i in range(n + 1)]


def slerp3(a, b, t):
    return bl.slerp(Vector(a), Vector(b), t)


# ------------------------------------------------------------------ 6 ----


def m6_suction():
    """Tripod with wet suction cups dimpling the film."""
    k = Kit("m6")
    feet = [(40, 35), (40, 145), (24, 270)]
    dimples = []
    for th, az in feet:
        d = sph(th, az, 1.0)
        dimples.append(bl.cup_deform(d, 0.26, 0.09))
    specs = base_specs(deform_main=bl.compose(*dimples))
    hub = Vector((0, 0.05, 1.5))
    for th, az in feet:
        n = sph(th, az, 1.0)
        base = n * (1.0 - 0.09)
        CF = frame(base, n, (0, 0, 1))
        # cup: a shallow dish with a thick lip and a neck
        # flared lip, a shallow cone, then the neck
        k.lathe("silicone", [(0.0, 0.0), (0.0, 0.27), (0.025, 0.285), (0.05, 0.27), (0.075, 0.215), (0.14, 0.15), (0.2, 0.09), (0.25, 0.06), (0.32, 0.05), (0.32, 0.0)], CF, 48)
        k.torus("glass", 0.275, 0.013, CF @ Tr(0, 0.0, 0), seg=48, tseg=8)  # wet meniscus ring
        top = base + n * 0.34
        knee = top + (hub - top) * 0.5 + n * 0.18
        k.sphere("steel", 0.07, Tr(*top))
        k.tube("steel", [top, knee], 0.048, seg=12)
        k.sphere("brass", 0.06, Tr(*knee))
        k.tube("steel", [knee, hub + (knee - hub).normalized() * 0.12], 0.044, seg=12)
    # hub platform
    k.cyl("steel", 0.34, 0.07, Tr(*hub) @ Rx(math.pi / 2) @ Tr(0, -0.035, 0), 40)
    k.torus("brass", 0.34, 0.02, Tr(*hub) @ Rx(math.pi / 2))
    for a in range(0, 360, 60):
        p = Vector((0.27 * math.cos(math.radians(a)), 0.27 * math.sin(math.radians(a)), 0.035)) + hub
        k.cyl("gunmetal", 0.025, 0.03, Tr(*p) @ Rx(math.pi / 2), 6)
    G = Tr(hub.x, hub.y + 0.0, hub.z + 0.035 + 0.17)
    GUNS["spread3"](k, G @ GW)
    return specs, k


# ------------------------------------------------------------------ 7 ----


def m7_cradle():
    """Thin tensioned steel cables and struts."""
    k = Kit("m7")
    az = (45, 135, 225, 315)
    th = 40
    dimples = [bl.cup_deform(sph(th, a, 1.0), 0.14, 0.04) for a in az]
    specs = base_specs(deform_main=bl.compose(*dimples))
    plate_z = 1.3
    corners = [Vector((sx * 0.25, sy * 0.4, plate_z)) for sx in (1, -1) for sy in (1, -1)]
    feet = {}
    for a in az:
        n = sph(th, a, 1.0)
        feet[a] = n * (1.0 - 0.04)
        FF = frame(feet[a], n, (0, 0, 1))
        k.torus("steel", 0.085, 0.022, FF @ Tr(0, 0.02, 0), seg=28, tseg=8)
        k.cyl("steel", 0.05, 0.03, FF @ Tr(0, 0.0, 0), 20)
    # struts: each corner to the foot on the same side
    for c in corners:
        a = 45 if (c.x > 0 and c.y > 0) else 135 if (c.x < 0 and c.y > 0) else 225 if (c.x < 0) else 315
        f = feet[a] + sph(th, a, 1.0) * 0.045
        k.tube("steel", [f, c], 0.026, seg=10)
        k.sphere("steel", 0.04, Tr(*c))
        k.sphere("steel", 0.035, Tr(*f))
    # tension cables hugging the film between the feet, and crossed cables up to the plate
    for i in range(4):
        a, b = az[i], az[(i + 1) % 4]
        pts = geodesic(sph(th, a, 1), sph(th, b, 1), 20, 1.0 - 0.04 + 0.015)
        k.tube("cable", pts, 0.013, seg=6)
    for c in corners:
        for a in az:
            f = feet[a] + sph(th, a, 1.0) * 0.045
            # cross-bracing only to the diagonal foot
            if (c.x > 0) == (math.cos(math.radians(a)) > 0) or (c.y > 0) == (math.sin(math.radians(a)) > 0):
                continue
            k.tube("cable", [c, f], 0.011, seg=6)
            mid = c + (f - c) * 0.5
            k.cyl("brass", 0.02, 0.08, frame(mid - (f - c).normalized() * 0.04, f - c), 10)
    # plate
    k.box("gunmetal", (0.5, 0.8, 0.05), Tr(0, 0, plate_z))
    k.box("steel", (0.4, 0.66, 0.02), Tr(0, 0, plate_z + 0.03))
    G = Tr(0, 0.08, plate_z + 0.04 + 0.1)
    GUNS["rail"](k, G)
    return specs, k


# ------------------------------------------------------------------ 8 ----


def m8_foam():
    """Gun held by surface tension in a ring of tiny bubbles."""
    k = Kit("m8")
    specs = base_specs()
    rnd = random.Random(8)
    rings = [(10, 0.14, 0.30, 0.0), (16, 0.10, 0.47, 5.0)]
    for n, r, rad, off in rings:
        d = math.sqrt(1.0 + r * r - r)
        th = math.degrees(math.asin(rad / d))
        for i in range(n):
            a = 360.0 * (i + off / 10) / n
            rr = r * (0.9 + 0.2 * rnd.random())
            specs.append(dict(c=sph(th, a, d), r=rr, seed=rnd.random() * 9))
    # third row climbs the stub
    for i in range(8):
        a = 360.0 * (i + 0.5) / 8
        c = Vector((0.2 * math.cos(math.radians(a)), 0.2 * math.sin(math.radians(a)), 1.06))
        specs.append(dict(c=c, r=0.085, seed=rnd.random() * 9))
    # the gun's stub: a narrow neck standing in the foam, gun above
    k.lathe("brass", [(0.9, 0.0), (0.9, 0.13), (1.05, 0.115), (1.22, 0.12), (1.3, 0.2), (1.3, 0.0)], Rx(math.pi / 2) @ Tr(0, 0, 0), 28)
    G = Tr(0, 0.05, 1.3 + 0.27)
    GUNS["rocket"](k, G @ GW)
    k.box("brass", (0.34, 0.5, 0.06), Tr(0, 0.0, 1.3 + 0.03))
    return specs, k


# ------------------------------------------------------------------ 9 ----


def _barnacle(k, p, n, r, h, rnd):
    F = frame(p, n, (0, 0, 1))
    prof = [(0.0, 0.0), (0.0, r * 1.05), (h * 0.4, r * 1.0), (h * 0.85, r * 0.72), (h, r * 0.62), (h * 0.9, r * 0.46), (h * 0.5, r * 0.4), (h * 0.5, 0.0)]
    k.lathe("barnacle", prof, F @ Rz(rnd.random() * 6), 14)


def _twig(k, p, d, length, r, depth, rnd):
    pts = [p]
    for i in range(8):
        d = (d + Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-1, 1))) * 0.28).normalized()
        p = p + d * length / 8
        pts.append(p)
    k.tube("coral", pts, r, seg=8, taper=lambda t: 1 - 0.55 * t)
    k.sphere("coral", r * 0.75, Tr(*pts[-1]))
    if depth > 0:
        for idx, sgn in ((4, 1), (7, -1)):
            side = d.cross(Vector((0, 0, 1))).normalized() * sgn
            _twig(k, pts[idx], (d + side * 0.9).normalized(), length * 0.6, r * 0.65, depth - 1, rnd)


def m9_reef():
    """Barnacle and coral grip the bubble and hold the gun."""
    k = Kit("m9")
    rnd = random.Random(9)
    dent = bl.cup_deform(Vector((0, 0, 1)), 0.5, 0.07)
    specs = base_specs(deform_main=dent)

    def surf(theta, az):
        d = sph(theta, az, 1.0)
        phi = math.radians(theta)
        g = math.exp(-((phi / 0.5) ** 2))
        return d * (1.0 - 0.07 * g), d

    # barnacle crust around the base
    for i in range(70):
        th = 3 + 25 * math.sqrt(rnd.random())
        az = rnd.random() * 360
        p, n = surf(th, az)
        r = 0.05 + 0.075 * rnd.random() * (1 - th / 40)
        _barnacle(k, p, n, r, r * (0.8 + rnd.random()), rnd)
    # collar the gun sits in (encrusted)
    k.lathe("barnacle", [(0.88, 0.0), (0.88, 0.3), (0.98, 0.34), (1.1, 0.3), (1.2, 0.27), (1.2, 0.0)], Rx(math.pi / 2), 36)
    jitter(k.mb("barnacle").bm, 0.012, 14.0, 3.0)
    # coral fingers grip the film, running out from the collar along the surface
    for ai, az in enumerate((15, 65, 115, 165, 205, 340)):
        th0 = 16
        th1 = 32 + rnd.random() * 12
        pts = []
        for i in range(21):
            t = i / 20
            th = th0 + (th1 - th0) * t
            az_t = az + 14 * math.sin(t * 5 + ai)
            p, _ = surf(th, az_t)
            lift = 0.05 * math.sin(math.pi * t) * 0 + 0.03
            pts.append(p + sph(th, az_t, 1.0) * lift + Vector((0, 0, 0.0)))
        k.tube("coral", pts, 0.075, seg=10, taper=lambda t: 1.0 - 0.5 * t)
        k.sphere("coral", 0.045, Tr(*pts[-1]))
        # branching twigs rise off each finger
        for idx, side in ((7, 1), (12, -1), (17, 1)):
            nrm = sph(th0 + (th1 - th0) * idx / 20, az, 1.0)
            tang = (pts[idx + 1] - pts[idx - 1]).normalized()
            side_v = nrm.cross(tang).normalized() * side
            _twig(k, pts[idx], (nrm * 0.8 + side_v * 0.55 + tang * 0.3).normalized(), 0.3, 0.04, 2, rnd)
        # a couple of small barnacles on each finger
        for j in (4, 8, 13):
            _barnacle(k, pts[j] + Vector((0, 0, 0.02)), Vector((0, 0, 1)) + (pts[j]).normalized(), 0.035, 0.04, rnd)
    # algae strands
    for i in range(7):
        az = rnd.random() * 360
        p, n = surf(26 + rnd.random() * 8, az)
        pts = [p + n * (0.03 * j) + Vector((math.sin(j * 1.1 + i) * 0.03, math.cos(j * 0.9 + i) * 0.03, 0)) for j in range(9)]
        k.tube("algae", pts, 0.012, seg=6, taper=lambda t: 1 - 0.7 * t)
    jitter(k.mb("coral").bm, 0.006, 25.0, 5.0)
    G = Tr(0, 0.0, 1.2 + 0.2)
    GUNS["leech"](k, G @ GW)
    return specs, k


# ----------------------------------------------------------------- 10 ----


def m10_clamp():
    """Metal clamp seated on the seam between two bubbles."""
    k = Kit("m10")
    r = 0.95
    A = (Vector((-r / 2, 0, 0)), r)
    Bb = (Vector((r / 2, 0, 0)), r)
    C = bl.touch(A, 262, 0.74)
    th = math.radians(16)
    dA = bl.cup_deform(Vector((math.sin(th), 0, math.cos(th))), 0.17, 0.05)
    dB = bl.cup_deform(Vector((-math.sin(th), 0, math.cos(th))), 0.17, 0.05)
    specs = [
        dict(c=A[0], r=r, deform=dA, seed=1.0),
        dict(c=Bb[0], r=r, deform=dB, seed=2.2),
        dict(c=C[0] + Vector((r * 0.45, 0, 0)), r=0.74, seed=3.3),
    ]
    zs = math.sqrt(r * r - (r / 2) ** 2)  # seam top (circle radius)
    # plates, one on each bubble's shoulder
    for sgn in (-1, 1):
        cen = Vector((sgn * r / 2, 0, 0))
        n = Vector((-sgn * math.sin(th), 0, math.cos(th)))
        q = cen + n * (r - 0.05)
        PF = frame(q, Vector((0, 1, 0)), n)
        k.box("steel", (0.34, 0.9, 0.035), PF @ Tr(0, 0, 0.018))
        k.box("rubber", (0.3, 0.84, 0.02), PF @ Tr(0, 0, -0.005))
        for yy in (-0.24, 0.24):
            k.cyl("brass", 0.03, 0.05, PF @ Tr(0, yy, 0.03) @ Rx(math.pi / 2), 8)
    # bridge across the seam with the tension bolt pressing into the groove
    top = zs + 0.17
    k.box("steel", (0.3, 0.5, 0.06), Tr(0, 0, top))
    for sx in (-0.13, 0.13):
        k.box("steel", (0.06, 0.5, 0.2), Tr(sx, 0, top - 0.1))
    k.cyl("steel", 0.035, 0.3, frame(Vector((0, 0.0, zs - 0.02)), (0, 0, 1)), 12)  # screw into the groove
    k.cyl("brass", 0.06, 0.04, Tr(0, 0, top + 0.03) @ Rx(math.pi / 2), 12)
    # cross bar through both jaws with wing nuts
    k.cyl("steel", 0.022, 0.84, Tr(-0.42, 0, top - 0.12) @ Rz(-math.pi / 2), 10)
    for sx in (-0.4, 0.4):
        k.box("brass", (0.06, 0.12, 0.2), Tr(sx, 0, top - 0.12))
        k.sphere("brass", 0.05, Tr(sx * 1.12, 0, top - 0.12))
    G = Tr(0, 0.5, top + 0.03 + 0.17)
    GUNS["twin"](k, G @ GW)
    k.box("steel", (0.5, 0.3, 0.05), Tr(0, 0.42, top + 0.03))  # saddle block forward of the clamp
    return specs, k
