"""Mount designs 1-5. Each returns (specs, kit)."""
import math
from mathutils import Vector, Matrix
import bubble_lib as bl
from parts_lib import Kit, GUNS, Tr, Rx, Ry, Rz, Sc, frame, I4
from mount_common import sph, base_specs, arc_points, ribbon, cap_shell, bolt, GW


def band_profile(width, thick):
    """Slightly crowned strap cross-section (radial, side)."""
    n = 6
    out = []
    for i in range(n + 1):
        s = -width / 2 + width * i / n
        crown = thick / 2 + thick * 0.35 * (1 - (2 * s / width) ** 2)
        out.append((crown, s))
    for i in range(n, -1, -1):
        s = -width / 2 + width * i / n
        out.append((-thick / 2, s))
    return out


def m1_strap():
    """Polished metal bands round the bubble, gun on a saddle plate; bands dent the film."""
    k = Kit("m1")
    a1, a2 = 30.0, -30.0
    n = lambda a: Vector((-math.sin(math.radians(a)), math.cos(math.radians(a)), 0))
    d1, d2, d3 = 0.10, 0.068, 0.085
    dM = bl.compose(
        bl.band_deform(n(a1), 0.085, d1),
        bl.band_deform(n(a2), 0.085, d2),
        bl.band_deform((0, 0, 1), 0.085, d3),
    )
    specs = base_specs(deform_main=dM)
    th = 0.03
    wid = 0.2
    prof = band_profile(wid, th)
    for a, R in ((a1, (1 - d1) + th / 2), (a2, (1 - d1) + th / 2 + th)):
        pts, side = arc_points(R, a, -12, 192, 72)
        k.sweep("steel", pts, prof, hint=side)
        rv, _ = arc_points(R + th, a, 0, 180, 6)
        for q in rv:
            k.sphere("steel", 0.024, Tr(*q))
    # belly belt, a partial ring on the front side
    R3 = (1 - d3) + th / 2
    pts = []
    for i in range(61):
        t = math.radians(-36 + 252 * i / 60)
        pts.append(Vector((R3 * math.cos(t), R3 * math.sin(t), 0)))
    k.sweep("steel", pts, band_profile(wid * 0.95, th), hint=Vector((0, 0, 1)))
    # ratchet buckle at the belt end (right)
    ang = math.radians(-33)
    dirv = Vector((math.cos(ang), math.sin(ang), 0))
    BF = frame(dirv * (R3 + th), dirv, (0, 0, 1))
    k.box("gunmetal", (0.17, 0.06, 0.25), BF @ Tr(0, 0.015, 0))
    k.box("steel", (0.12, 0.03, 0.19), BF @ Tr(0, 0.05, 0))
    k.cyl("steel", 0.04, 0.2, BF @ Tr(-0.1, 0.045, 0) @ Rx(math.pi / 2) @ Rz(0), 20)
    k.cyl("brass", 0.035, 0.06, BF @ Tr(0, 0.06, 0) @ Rx(-math.pi / 2) @ Rx(math.pi), 12)
    # saddle plate: a dome patch where the bands cross
    cap_shell(k, "steel", 1.0, 1.04, 23, seg=56)
    for aa in range(0, 360, 60):
        p = sph(23 * 0.8, aa + 30, 1.04)
        bolt(k, "steel", p, p, 0.03, 0.03)
    G = Tr(0, 0.02, 1.04 + 0.17)
    GUNS["mg"](k, G @ GW)
    for yy in (-0.25, 0.15):
        k.box("steel", (0.46, 0.05, 0.07), G @ Tr(0, yy, -0.14))
    return specs, k


def m2_net():
    """Knotted rope net like a glass fishing float; gun lashed on."""
    k = Kit("m2")
    specs = base_specs()
    R = 1.03
    # a diamond mesh laid flat, then wrapped on the sphere (azimuthal equidistant), so the
    # mesh is even over the cap instead of crowding at the pole
    s = 0.36
    rho_max = math.radians(74)  # net reaches 74 degrees from the top

    def wrap(u, v, s_=1.0):
        rho = math.hypot(u, v)
        th = rho
        az = math.atan2(v, u)
        return sph(math.degrees(th), math.degrees(az), R)

    c45, s45 = math.cos(math.pi / 4), math.sin(math.pi / 4)
    pos = {}
    rng = 6
    for i in range(-rng, rng + 1):
        for j in range(-rng, rng + 1):
            x, y = i * s, j * s
            u, v = x * c45 - y * s45, x * s45 + y * c45
            pos[(i, j)] = (u, v)
    inside = {key: math.hypot(*uv) <= rho_max and wrap(*uv).y > -0.5 for key, uv in pos.items()}
    for (i, j), (u, v) in pos.items():
        if not inside[(i, j)]:
            continue
        for di, dj in ((1, 0), (0, 1)):
            q = (i + di, j + dj)
            if q not in pos or not inside[q]:
                continue
            u2, v2 = pos[q]
            pts = [wrap(u + (u2 - u) * t / 6, v + (v2 - v) * t / 6) for t in range(7)]
            k.rope("rope", pts, 0.03, strands=3, twist=0.6)
        k.sphere("rope", 0.05, Tr(*wrap(u, v)))
    hem = [p for p in (sph(math.degrees(rho_max) + 4, a, R) for a in range(-50, 231, 5)) if p.y > -0.5]
    k.rope("rope", hem, 0.04, strands=3)
    G = Tr(0, 0.0, 1.03 + 0.24)
    Gs = G @ GW
    GUNS["thrower"](k, Gs)
    for y in (-0.2, -0.1, 0.0, 0.1, 0.2):
        pts = [Gs @ Vector((0.215 * math.cos(2 * math.pi * s / 40), y, 0.215 * math.sin(2 * math.pi * s / 40))) for s in range(41)]
        k.rope("rope", pts, 0.026, strands=3)
    for ax in (-0.2, 0.2):
        for yy in (-0.12, 0.12):
            k.rope("rope", [Gs @ Vector((ax, yy, -0.2)), Gs @ Vector((ax * 1.3, yy, -0.26)), Vector((ax * 1.9, yy, 1.02))], 0.026, strands=3)
    return specs, k


def m3_wand():
    """Gun sits on a metal ring that the film is stretched across, like a bubble wand."""
    k = Kit("m3")
    specs = base_specs()
    Rr = 1.0
    pts = [Vector((Rr * math.cos(t), Rr * math.sin(t), 0)) for t in [2 * math.pi * i / 96 for i in range(96)]]
    k.tube("brass", pts, 0.085, seg=16, closed=True)
    for sgn in (-1, 1):
        k.tube("steel", [Vector(((Rr + 0.0) * math.cos(t), (Rr + 0.0) * math.sin(t), sgn * 0.07)) for t in [2 * math.pi * i / 96 for i in range(96)]], 0.02, seg=8, closed=True)
    # saddle: a cradle plate bridging the ring at the front, with two posts
    # the gun sits on a platform that cantilevers out over the ring, wholly outside the film
    zc = 0.15
    k.box("brass", (0.8, 0.62, 0.06), Tr(0, 1.22, zc))
    k.box("brass", (0.7, 0.1, 0.1), Tr(0, 0.98, zc - 0.05))
    for sx in (-0.3, 0.3):
        k.box("brass", (0.08, 0.1, 0.16), Tr(sx, 1.0, 0.06))  # lugs clamping the ring
        k.cyl("steel", 0.03, 0.06, Tr(sx, 1.0, zc + 0.02) @ Rx(math.pi / 2), 8)
    G = Tr(0, 1.42, zc + 0.03 + 0.22)
    GUNS["beam"](k, G @ Sc(1.3, 0.5, 1.3))
    for y in (0.3, 0.55):
        k.torus("brass", 0.215, 0.018, G @ Tr(0, y * 0.5, 0))
    return specs, k


def m4_core():
    """Gun hangs inside the bubble; only the barrel comes out through a sealed collar."""
    k = Kit("m4")
    specs = base_specs(holes_main=[(Vector((0, 1, 0)), math.radians(12))])
    G = Tr(0, -0.1, 0.0)
    GUNS["heavy"](k, G @ GW)
    CF = frame(Vector((0, 1.0, 0)), (0, 1, 0), (0, 0, 1))
    k.lathe("brass", [(-0.12, 0.26), (-0.1, 0.26), (-0.1, 0.2), (0.0, 0.19), (0.1, 0.18), (0.12, 0.23), (0.17, 0.23), (0.17, 0.17), (0.12, 0.17), (0.0, 0.17), (-0.12, 0.17)], CF, 48)
    for i in range(8):
        a = 2 * math.pi * i / 8
        p = CF @ Vector((0.245 * math.cos(a), 0.17, 0.245 * math.sin(a)))
        k.cyl("steel", 0.02, 0.025, frame(p, (0, 1, 0)), seg=6)
    # gimbal ring holding the breech
    k.torus("brass", 0.4, 0.02, G @ Tr(0, 0.0, 0) @ Rx(0))
    k.cyl("brass", 0.05, 0.12, Tr(0.52, -0.1, 0) @ Rz(math.pi / 2), 16)
    return specs, k


def m5_diver():
    """Brass diving-helmet ribs, bolts and portholes."""
    k = Kit("m5")
    specs = base_specs()
    cap_shell(k, "brass", 1.0, 1.05, 36, seg=64)
    # two side portholes on the flange
    for az in (0, 180):
        PC = sph(25, az, 1.05)
        PF = frame(PC, PC, (0, 0, 1))
        k.torus("brass", 0.15, 0.04, PF @ Tr(0, 0.035, 0), seg=40)
        k.torus("brass", 0.2, 0.016, PF @ Tr(0, 0.05, 0), seg=40)
        k.lathe("glass", [(0.0, 0.0), (0.0, 0.14), (0.03, 0.13), (0.05, 0.0)], PF @ Tr(0, 0.01, 0), 36)
        for i in range(10):
            a = 2 * math.pi * i / 10
            p = PF @ Vector((0.2 * math.cos(a), 0.06, 0.2 * math.sin(a)))
            k.sphere("brass", 0.02, Tr(*p))
    for a in range(15, 360, 30):
        p = sph(32, a, 1.05)
        bolt(k, "brass", p, p, 0.028, 0.028)
    # ribs from the flange to the equator, bolted
    for a in (45, 135, 225, 315):
        pts = [sph(36 + (88 - 36) * i / 24, a, 1.02) for i in range(25)]
        k.sweep("brass", pts, [(-0.016, -0.05), (0.02, -0.045), (0.032, 0.0), (0.02, 0.045), (-0.016, 0.05)])
        for i in range(2, 24, 4):
            p = pts[i]
            bolt(k, "brass", p * 1.02, p, 0.024, 0.02)
    G = Tr(0, -0.02, 1.05 + 0.3)
    GUNS["basic"](k, G @ GW)
    for sx in (-0.2, 0.2):
        k.box("brass", (0.06, 0.4, 0.3), Tr(sx, -0.02, 1.06 + 0.07))
    k.box("brass", (0.46, 0.06, 0.06), G @ Tr(0, -0.2, -0.1))
    return specs, k
