"""Procedural metal / rope / organic parts and weapon models for the mount concepts.

Everything is built in world coordinates from primitives (lathe, sweep, box,
torus) merged per material. Weapon frames: forward +Y, up +Z, axis through the origin.
"""
import math
import bpy
import bmesh
from mathutils import Vector, Matrix, noise
import bubble_lib as bl
from bubble_lib import N, L, math_node, mat_new

I4 = Matrix.Identity(4)


def Tr(x=0, y=0, z=0):
    return Matrix.Translation((x, y, z))


def Rx(a):
    return Matrix.Rotation(a, 4, "X")


def Ry(a):
    return Matrix.Rotation(a, 4, "Y")


def Rz(a):
    return Matrix.Rotation(a, 4, "Z")


def Sc(x=1, y=1, z=1):
    return Matrix.Diagonal((x, y, z, 1))


def frame(origin, forward, up=(0, 0, 1)):
    """Matrix with columns right, forward, up at `origin`."""
    f = Vector(forward).normalized()
    u = Vector(up)
    r = f.cross(u)
    if r.length < 1e-4:
        r = f.cross(Vector((0, 1, 0)))
    r.normalize()
    u2 = r.cross(f).normalized()
    m = Matrix(((r.x, f.x, u2.x, origin[0]), (r.y, f.y, u2.y, origin[1]), (r.z, f.z, u2.z, origin[2]), (0, 0, 0, 1)))
    return m


# ------------------------------------------------------------ materials ----


def _principled(name, base, metal, rough, bevel=0.012, bump=0.0, bump_scale=60.0, **extra):
    m, nt = mat_new(name)
    out = N(nt, "ShaderNodeOutputMaterial")
    p = N(nt, "ShaderNodeBsdfPrincipled")
    p.inputs["Base Color"].default_value = (*base, 1)
    p.inputs["Metallic"].default_value = metal
    p.inputs["Roughness"].default_value = rough
    for k, v in extra.items():
        k = k.replace("_", " ")
        if k in p.inputs:
            p.inputs[k].default_value = v
    prev = None
    if bevel > 0:
        bv = N(nt, "ShaderNodeBevel")
        bv.inputs["Radius"].default_value = bevel
        bv.samples = 4
        prev = (bv, "Normal")
    if bump > 0:
        tc = N(nt, "ShaderNodeTexCoord")
        nz = N(nt, "ShaderNodeTexNoise", noise_dimensions="3D")
        nz.inputs["Scale"].default_value = bump_scale
        nz.inputs["Detail"].default_value = 6.0
        L(nt, tc, "Object", nz, "Vector")
        bp = N(nt, "ShaderNodeBump")
        bp.inputs["Strength"].default_value = bump
        bp.inputs["Distance"].default_value = 0.01
        L(nt, nz, "Fac", bp, "Height")
        if prev:
            L(nt, prev[0], prev[1], bp, "Normal")
        prev = (bp, "Normal")
    if prev:
        L(nt, prev[0], prev[1], p, "Normal")
    L(nt, p, 0, out, "Surface")
    return m, nt, p


def _noisy_rough(nt, p, base, amp=0.12, scale=35.0):
    tc = N(nt, "ShaderNodeTexCoord")
    nz = N(nt, "ShaderNodeTexNoise", noise_dimensions="3D")
    nz.inputs["Scale"].default_value = scale
    nz.inputs["Detail"].default_value = 5.0
    L(nt, tc, "Object", nz, "Vector")
    mr = math_node(nt, "SUBTRACT", (nz, "Fac"), 0.5)
    mr = math_node(nt, "MULTIPLY", (mr, 0), amp * 2)
    mr = math_node(nt, "ADD", (mr, 0), base, clamp=True)
    L(nt, mr, 0, p, "Roughness")


MAKERS = {}


def maker(key):
    def deco(f):
        MAKERS[key] = f
        return f

    return deco


@maker("steel")
def _steel():
    m, nt, p = _principled("steel", (0.78, 0.80, 0.82), 1.0, 0.16, bump=0.03, bump_scale=140)
    _noisy_rough(nt, p, 0.2, 0.15, 7.0)
    return m


@maker("gunmetal")
def _gunmetal():
    m, nt, p = _principled("gunmetal", (0.26, 0.27, 0.30), 1.0, 0.26, bump=0.05, bump_scale=120)
    _noisy_rough(nt, p, 0.3, 0.15, 6.0)
    return m


@maker("brass")
def _brass():
    m, nt, p = _principled("brass", (0.86, 0.60, 0.22), 1.0, 0.24, bump=0.04, bump_scale=90)
    _noisy_rough(nt, p, 0.26, 0.12, 50.0)
    return m


@maker("copper")
def _copper():
    m, nt, p = _principled("copper", (0.88, 0.40, 0.26), 1.0, 0.22, bump=0.03, bump_scale=90)
    return m


@maker("rubber")
def _rubber():
    m, nt, p = _principled("rubber", (0.03, 0.03, 0.032), 0.0, 0.55, bump=0.02, bump_scale=200)
    return m


@maker("cable")
def _cable():
    m, nt, p = _principled("cable", (0.62, 0.64, 0.67), 1.0, 0.34, bevel=0.0, bump=0.25, bump_scale=420)
    return m


@maker("rope")
def _rope():
    m, nt, p = _principled("rope", (0.52, 0.38, 0.22), 0.0, 0.85, bevel=0.0, bump=0.6, bump_scale=260)
    # fibre colour variation
    tc = N(nt, "ShaderNodeTexCoord")
    nz = N(nt, "ShaderNodeTexNoise", noise_dimensions="3D")
    nz.inputs["Scale"].default_value = 55.0
    nz.inputs["Detail"].default_value = 4.0
    L(nt, tc, "Object", nz, "Vector")
    cr = N(nt, "ShaderNodeValToRGB")
    cr.color_ramp.elements[0].color = (0.30, 0.20, 0.10, 1)
    cr.color_ramp.elements[1].color = (0.70, 0.54, 0.32, 1)
    L(nt, nz, "Fac", cr, "Fac")
    L(nt, cr, "Color", p, "Base Color")
    return m


@maker("silicone")
def _silicone():
    m, nt, p = _principled("silicone", (0.95, 0.52, 0.18), 0.0, 0.10, bevel=0.0, Transmission_Weight=0.65, Coat_Weight=1.0, Coat_Roughness=0.03, IOR=1.45)
    return m


@maker("glass")
def _glass():
    m, nt = mat_new("glass")
    out = N(nt, "ShaderNodeOutputMaterial")
    g = N(nt, "ShaderNodeBsdfGlass")
    g.inputs["IOR"].default_value = 1.5
    g.inputs["Roughness"].default_value = 0.01
    g.inputs["Color"].default_value = (0.85, 0.95, 0.95, 1)
    L(nt, g, 0, out, "Surface")
    return m


@maker("green")
def _green():
    m, nt, p = _principled("green", (0.15, 0.9, 0.25), 0.0, 0.05, bevel=0.0, Transmission_Weight=1.0, IOR=1.4)
    return m


@maker("glow")
def _glow():
    m, nt = mat_new("glow")
    out = N(nt, "ShaderNodeOutputMaterial")
    e = N(nt, "ShaderNodeEmission")
    e.inputs["Color"].default_value = (0.25, 0.85, 1.0, 1)
    e.inputs["Strength"].default_value = 7.0
    L(nt, e, 0, out, "Surface")
    return m


@maker("glowhot")
def _glowhot():
    m, nt = mat_new("glowhot")
    out = N(nt, "ShaderNodeOutputMaterial")
    e = N(nt, "ShaderNodeEmission")
    e.inputs["Color"].default_value = (1.0, 0.12, 0.28, 1)
    e.inputs["Strength"].default_value = 2.5
    L(nt, e, 0, out, "Surface")
    return m


@maker("pinkgloss")
def _pinkgloss():
    m, nt, p = _principled("pinkgloss", (0.95, 0.12, 0.38), 0.0, 0.06, bevel=0.0, Coat_Weight=1.0, Coat_Roughness=0.02, Transmission_Weight=0.25)
    return m


@maker("redpaint")
def _red():
    m, nt, p = _principled("redpaint", (0.62, 0.04, 0.03), 0.0, 0.35, Coat_Weight=0.8, Coat_Roughness=0.08)
    return m


@maker("coral")
def _coral():
    m, nt, p = _principled("coral", (0.92, 0.36, 0.26), 0.0, 0.45, bevel=0.0, bump=0.7, bump_scale=70)
    tc = N(nt, "ShaderNodeTexCoord")
    nz = N(nt, "ShaderNodeTexNoise", noise_dimensions="3D")
    nz.inputs["Scale"].default_value = 8.0
    nz.inputs["Detail"].default_value = 4.0
    L(nt, tc, "Object", nz, "Vector")
    cr = N(nt, "ShaderNodeValToRGB")
    cr.color_ramp.elements[0].color = (0.45, 0.05, 0.03, 1)
    cr.color_ramp.elements[1].color = (0.85, 0.22, 0.10, 1)
    L(nt, nz, "Fac", cr, "Fac")
    L(nt, cr, "Color", p, "Base Color")
    return m


@maker("barnacle")
def _barnacle():
    m, nt, p = _principled("barnacle", (0.78, 0.75, 0.68), 0.0, 0.8, bevel=0.0, bump=0.9, bump_scale=45)
    tc = N(nt, "ShaderNodeTexCoord")
    nz = N(nt, "ShaderNodeTexNoise", noise_dimensions="3D")
    nz.inputs["Scale"].default_value = 14.0
    nz.inputs["Detail"].default_value = 5.0
    L(nt, tc, "Object", nz, "Vector")
    cr = N(nt, "ShaderNodeValToRGB")
    cr.color_ramp.elements[0].color = (0.16, 0.14, 0.11, 1)
    cr.color_ramp.elements[1].color = (0.62, 0.58, 0.48, 1)
    L(nt, nz, "Fac", cr, "Fac")
    L(nt, cr, "Color", p, "Base Color")
    return m


@maker("algae")
def _algae():
    m, nt, p = _principled("algae", (0.10, 0.30, 0.08), 0.0, 0.4, bevel=0.0, Transmission_Weight=0.3, Subsurface_Weight=0.3)
    return m


_MATCACHE = {}


def get_mat(key):
    if key not in _MATCACHE:
        _MATCACHE[key] = MAKERS[key]()
    return _MATCACHE[key]


def reset_mats():
    _MATCACHE.clear()


# --------------------------------------------------------------- meshes ----


class MB:
    def __init__(self, name, mat):
        self.name = name
        self.mat = mat
        self.bm = bmesh.new()

    def _quad(self, *vs):
        u = []
        for v in vs:
            if v not in u:
                u.append(v)
        if len(u) >= 3:
            try:
                self.bm.faces.new(u)
            except ValueError:
                pass

    def sweep_rings(self, rings, closed=False, cap0=True, cap1=True):
        """rings: list of lists of Vector (same count). Builds a skin."""
        bm = self.bm
        vr = [[bm.verts.new(p) for p in ring] for ring in rings]
        n = len(vr[0])
        for i in range(len(vr) - 1):
            for k in range(n):
                self._quad(vr[i][k], vr[i][(k + 1) % n], vr[i + 1][(k + 1) % n], vr[i + 1][k])
        if closed:
            for k in range(n):
                self._quad(vr[-1][k], vr[-1][(k + 1) % n], vr[0][(k + 1) % n], vr[0][k])
        else:
            if cap0:
                self._quad(*reversed(vr[0]))
            if cap1:
                self._quad(*vr[-1])

    def build(self):
        bm = self.bm
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        lim = math.radians(38)
        for e in bm.edges:
            if len(e.link_faces) == 2 and e.calc_face_angle(0.0) > lim:
                e.smooth = False
        for f in bm.faces:
            f.smooth = True
        ob = bl.new_obj(self.name, bm, [self.mat])
        return ob


class Kit:
    def __init__(self, name):
        self.name = name
        self.mbs = {}

    def mb(self, key):
        if key not in self.mbs:
            self.mbs[key] = MB("%s-%s" % (self.name, key), get_mat(key))
        return self.mbs[key]

    def lathe(self, key, prof, P=I4, seg=40):
        """prof: [(y, r)] along local +Y."""
        rings = []
        for (y, r) in prof:
            if r < 1e-6:
                rings.append([P @ Vector((0, y, 0))] * 1)
            else:
                rings.append([P @ Vector((r * math.cos(2 * math.pi * k / seg), y, r * math.sin(2 * math.pi * k / seg))) for k in range(seg)])
        mb = self.mb(key)
        bm = mb.bm
        vr = []
        for ring in rings:
            vr.append([bm.verts.new(p) for p in ring])
        for i in range(len(vr) - 1):
            a, b = vr[i], vr[i + 1]
            for k in range(seg):
                va = a[k % len(a)], a[(k + 1) % len(a)]
                vb = b[k % len(b)], b[(k + 1) % len(b)]
                mb._quad(va[0], va[1], vb[1], vb[0])
        # end caps for open rings
        if len(vr[0]) > 1:
            mb._quad(*reversed(vr[0]))
        if len(vr[-1]) > 1:
            mb._quad(*vr[-1])

    def sphere(self, key, r, P=I4, seg=24):
        prof = [(-r * math.cos(math.pi * i / 12), r * math.sin(math.pi * i / 12)) for i in range(13)]
        self.lathe(key, prof, P, seg)

    def cyl(self, key, r, h, P=I4, seg=28, r2=None):
        r2 = r if r2 is None else r2
        self.lathe(key, [(0, 0.0), (0, r), (h, r2), (h, 0.0)], P, seg)

    def box(self, key, size, P=I4):
        sx, sy, sz = [s / 2 for s in size]
        mb = self.mb(key)
        vs = [mb.bm.verts.new(P @ Vector((x, y, z))) for x in (-sx, sx) for y in (-sy, sy) for z in (-sz, sz)]
        idx = lambda x, y, z: vs[x * 4 + y * 2 + z]
        for quad in (
            (idx(0, 0, 0), idx(0, 0, 1), idx(0, 1, 1), idx(0, 1, 0)),
            (idx(1, 0, 0), idx(1, 1, 0), idx(1, 1, 1), idx(1, 0, 1)),
            (idx(0, 0, 0), idx(1, 0, 0), idx(1, 0, 1), idx(0, 0, 1)),
            (idx(0, 1, 0), idx(0, 1, 1), idx(1, 1, 1), idx(1, 1, 0)),
            (idx(0, 0, 0), idx(0, 1, 0), idx(1, 1, 0), idx(1, 0, 0)),
            (idx(0, 0, 1), idx(1, 0, 1), idx(1, 1, 1), idx(0, 1, 1)),
        ):
            mb._quad(*quad)

    def torus(self, key, R, r, P=I4, seg=48, tseg=12):
        """Ring in the local XZ plane (axis +Y)."""
        rings = []
        for j in range(tseg):
            b = 2 * math.pi * j / tseg
            ring = []
            for k in range(seg):
                a = 2 * math.pi * k / seg
                rr = R + r * math.cos(b)
                ring.append(P @ Vector((rr * math.cos(a), r * math.sin(b), rr * math.sin(a))))
            rings.append(ring)
        self.mb(key).sweep_rings(rings, closed=True)

    def sweep(self, key, pts, prof, hint=None, closed=False, P=I4, caps=True, scale=None):
        """Sweep a 2D profile [(u,v)] along points. hint = fixed side vector (for ribbons)."""
        n = len(pts)
        pts = [P @ Vector(p) for p in pts]
        tans = []
        for i in range(n):
            if closed:
                t = pts[(i + 1) % n] - pts[i - 1]
            else:
                t = pts[min(i + 1, n - 1)] - pts[max(i - 1, 0)]
            tans.append(t.normalized())
        rings = []
        prev_u = None
        for i in range(n):
            t = tans[i]
            if hint is not None:
                side = (P.to_3x3() @ Vector(hint))
                side = (side - t * side.dot(t)).normalized()
                rad = t.cross(side).normalized()
                u, v = rad, side
            else:
                if prev_u is None:
                    a = Vector((0, 0, 1)) if abs(t.z) < 0.9 else Vector((1, 0, 0))
                    prev_u = (a - t * a.dot(t)).normalized()
                u = (prev_u - t * prev_u.dot(t)).normalized()
                v = t.cross(u).normalized()
                prev_u = u
            s = 1.0 if scale is None else scale(i / max(n - 1, 1))
            rings.append([pts[i] + u * (pu * s) + v * (pv * s) for (pu, pv) in prof])
        self.mb(key).sweep_rings(rings, closed=closed, cap0=caps, cap1=caps)

    def tube(self, key, pts, r, P=I4, seg=10, closed=False, taper=None):
        prof = [(math.cos(2 * math.pi * k / seg) * r, math.sin(2 * math.pi * k / seg) * r) for k in range(seg)]
        self.sweep(key, pts, prof, closed=closed, P=P, scale=taper)

    def rope(self, key, pts, r, P=I4, strands=3, twist=0.5, closed=False):
        """Twisted rope: strands wound round the path; r = rope radius."""
        n = len(pts)
        pp = [P @ Vector(p) for p in pts]
        # frames via transport
        prev_u = None
        fr = []
        for i in range(n):
            if closed:
                t = (pp[(i + 1) % n] - pp[i - 1]).normalized()
            else:
                t = (pp[min(i + 1, n - 1)] - pp[max(i - 1, 0)]).normalized()
            if prev_u is None:
                a = Vector((0, 0, 1)) if abs(t.z) < 0.9 else Vector((1, 0, 0))
                prev_u = a
            u = (prev_u - t * prev_u.dot(t)).normalized()
            v = t.cross(u).normalized()
            prev_u = u
            fr.append((u, v))
        # cumulative length for twist
        s = 0.0
        sl = [0.0]
        for i in range(1, n):
            s += (pp[i] - pp[i - 1]).length
            sl.append(s)
        rs = r * 0.55
        for k in range(strands):
            ph = 2 * math.pi * k / strands
            path = []
            for i in range(n):
                a = ph + sl[i] * 2 * math.pi / max(r * 2.2 / max(twist, 0.05), 1e-3)
                u, v = fr[i]
                path.append(pp[i] + (u * math.cos(a) + v * math.sin(a)) * (r * 0.5))
            self.tube(key, path, rs, seg=7, closed=closed)

    def build(self):
        obs = []
        for mb in self.mbs.values():
            obs.append(mb.build())
        return obs


def housing(k, key, size, P=I4, vents=3, bolts=True):
    """Receiver box with a raised top plate, corner bolts and vent slots (reads well from above)."""
    sx, sy, sz = size
    k.box(key, size, P)
    k.box("steel", (sx * 0.8, sy * 0.86, 0.022), P @ Tr(0, 0, sz / 2 + 0.011))
    if bolts:
        for ix in (-1, 1):
            for iy in (-1, 1):
                k.cyl("brass", 0.017, 0.022, P @ Tr(ix * sx * 0.42, iy * sy * 0.43, sz / 2 + 0.022) @ Rx(math.pi / 2), 8)
    for i in range(vents):
        y = (i - (vents - 1) / 2) * sy * 0.16
        k.box("rubber", (sx * 0.5, 0.022, 0.012), P @ Tr(0, y, sz / 2 + 0.024))


# ------------------------------------------------------------- weapons ----
# Each takes (kit, G) with G the gun frame (forward +Y, up +Z, axis at origin).
# Returns dict with 'low' (lowest z below axis) and 'tip' (muzzle y).


def gun_basic(k, G):  # 2001 Basic Cannon
    k.lathe("gunmetal", [(-0.40, 0.0), (-0.39, 0.10), (-0.33, 0.165), (-0.15, 0.195), (0.10, 0.185), (0.22, 0.14), (0.32, 0.10), (0.34, 0.095), (1.15, 0.08), (1.2, 0.10), (1.33, 0.115), (1.35, 0.115), (1.35, 0.068), (1.2, 0.068), (1.2, 0.0)], G)
    for y in (0.55, 0.92):
        k.torus("steel", 0.085, 0.017, G @ Tr(0, y, 0))
    k.torus("brass", 0.19, 0.022, G @ Tr(0, -0.02, 0))
    k.box("steel", (0.56, 0.1, 0.1), G @ Tr(0, 0.02, 0))
    k.cyl("brass", 0.05, 0.04, G @ Tr(0.27, 0.02, 0) @ Rz(-math.pi / 2), 20)
    k.cyl("brass", 0.05, 0.04, G @ Tr(-0.27, 0.02, 0) @ Rz(math.pi / 2), 20)
    return dict(low=-0.2, tip=1.35)


def gun_mg(k, G):  # 2003 Machine Gun
    housing(k, "gunmetal", (0.26, 0.62, 0.24), G @ Tr(0, -0.05, 0), vents=4)
    prof = [(0.26, 0.0), (0.26, 0.13), (0.3, 0.14)]
    y = 0.3
    for i in range(6):
        prof += [(y + 0.02, 0.14), (y + 0.03, 0.115), (y + 0.09, 0.115), (y + 0.10, 0.14)]
        y += 0.11
    prof += [(y, 0.14), (y, 0.06), (1.62, 0.05), (1.7, 0.05), (1.72, 0.085), (1.82, 0.085), (1.82, 0.04), (1.72, 0.04), (1.72, 0.0)]
    k.lathe("steel", prof, G, 32)
    # ammo box with belt on the side
    k.box("steel", (0.22, 0.34, 0.24), G @ Tr(0.26, 0.02, -0.02))
    k.tube("brass", [G @ Vector((0.18, 0.1 + 0.02 * i, -0.02 + 0.012 * i * i * 0.1)) for i in range(8)], 0.022, seg=8)
    # carry handle
    k.tube("steel", [Vector((-0.1 * math.sin(math.pi * t / 8 * 0 + 0), 0, 0)) + Vector((0, 0.1 + 0.2 * t / 8, 0.12 + 0.13 * math.sin(math.pi * t / 8))) for t in range(9)], 0.018, G, seg=8)
    return dict(low=-0.14, tip=1.8)


def gun_heavy(k, G):  # 2002 Heavy Cannon
    prof = [(-0.4, 0), (-0.38, 0.14), (-0.3, 0.23), (0.05, 0.25), (0.2, 0.2), (0.3, 0.16), (0.7, 0.14), (0.95, 0.12), (1.0, 0.16), (1.15, 0.16), (1.2, 0.12), (1.45, 0.115), (1.5, 0.17), (1.62, 0.17), (1.62, 0.09), (1.4, 0.09), (1.4, 0)]
    k.lathe("gunmetal", prof, G, 44)
    k.torus("brass", 0.15, 0.024, G @ Tr(0, 0.62, 0))
    k.torus("brass", 0.15, 0.024, G @ Tr(0, 0.82, 0))
    k.box("steel", (0.62, 0.14, 0.14), G @ Tr(0, 0.0, 0))
    for sgn in (-1, 1):
        k.cyl("brass", 0.07, 0.05, G @ Tr(sgn * 0.31, 0.0, 0) @ Rz(-sgn * math.pi / 2), 24)
    # muzzle brake slots
    for i in range(3):
        k.box("steel", (0.38, 0.03, 0.02), G @ Tr(0, 1.52 + i * 0.045, 0.17))
    return dict(low=-0.25, tip=1.62)


def gun_thrower(k, G):  # 2015 Bubble Thrower
    prof = [(-0.35, 0), (-0.33, 0.12), (-0.2, 0.19), (0.2, 0.19), (0.35, 0.14), (0.55, 0.11), (0.95, 0.11), (1.05, 0.16), (1.2, 0.26), (1.3, 0.31), (1.32, 0.31), (1.32, 0.27), (1.2, 0.22), (1.05, 0.12), (1.0, 0.0)]
    k.lathe("brass", prof, G, 44)
    k.torus("copper", 0.2, 0.03, G @ Tr(0, -0.2, 0))
    k.torus("steel", 0.115, 0.016, G @ Tr(0, 0.62, 0))
    k.torus("steel", 0.115, 0.016, G @ Tr(0, 0.85, 0))
    k.tube("steel", [G @ Vector((0.0, 0.2 + 0.03 * i, 0.19 + 0.06 * math.sin(math.pi * i / 8))) for i in range(9)], 0.012, seg=6)
    return dict(low=-0.19, tip=1.32)


def gun_beam(k, G):  # 2017 Beam Cannon
    prof = [(-0.4, 0), (-0.39, 0.12), (-0.3, 0.17), (0.1, 0.17), (0.2, 0.14), (1.0, 0.14), (1.02, 0.2), (1.08, 0.2), (1.1, 0.17), (1.22, 0.17), (1.22, 0.0)]
    k.lathe("steel", prof, G, 44)
    for i in range(5):
        k.torus("gunmetal", 0.15, 0.03, G @ Tr(0, 0.25 + i * 0.14, 0))
    k.lathe("glow", [(1.19, 0.0), (1.19, 0.14), (1.2, 0.14), (1.2, 0.0)], G, 40)
    k.torus("brass", 0.15, 0.018, G @ Tr(0, 1.21, 0))
    housing(k, "gunmetal", (0.34, 0.3, 0.1), G @ Tr(0, -0.2, 0.2), vents=2)
    return dict(low=-0.17, tip=1.22)


def gun_spread3(k, G):  # 2007 3 Spread
    housing(k, "gunmetal", (0.42, 0.5, 0.26), G @ Tr(0, -0.1, 0), vents=4)
    k.box("steel", (0.34, 0.1, 0.07), G @ Tr(0, 0.2, 0.05))
    for a in (-17, 0, 17):
        R = Rz(math.radians(-a))
        prof = [(0.0, 0.0), (0.0, 0.07), (0.05, 0.08), (0.95, 0.065), (1.0, 0.085), (1.12, 0.085), (1.12, 0.05), (1.0, 0.05), (1.0, 0.0)]
        k.lathe("gunmetal", prof, G @ Tr(0, -0.05, 0) @ R, 24)
        k.torus("steel", 0.07, 0.014, G @ Tr(0, -0.05, 0) @ R @ Tr(0, 0.5, 0))
    return dict(low=-0.13, tip=1.1)


def gun_rail(k, G):  # 2023 Rail Driver
    for sx in (-1, 1):
        k.box("steel", (0.045, 1.9, 0.06), G @ Tr(sx * 0.09, 0.55, 0))
    for i in range(6):
        k.box("gunmetal", (0.32, 0.07, 0.16), G @ Tr(0, -0.25 + i * 0.32, 0))
    k.box("glow", (0.04, 1.5, 0.018), G @ Tr(0, 0.55, 0.03))
    for i in range(3):
        k.torus("copper", 0.12, 0.024, G @ Tr(0, 0.1 + i * 0.3, 0))
    housing(k, "gunmetal", (0.3, 0.4, 0.2), G @ Tr(0, -0.35, 0.03), vents=3)
    k.box("redpaint", (0.12, 0.2, 0.08), G @ Tr(0, -0.35, 0.16))
    return dict(low=-0.1, tip=1.5)


def gun_rocket(k, G):  # 3015 Rocket Launcher
    k.lathe("gunmetal", [(-0.45, 0.2), (-0.45, 0.23), (-0.3, 0.2), (1.1, 0.2), (1.2, 0.24), (1.2, 0.2), (1.1, 0.19), (-0.3, 0.19)], G, 44)
    for y in (-0.2, 0.2, 0.6, 1.0):
        k.torus("steel", 0.2, 0.02, G @ Tr(0, y, 0))
    # rocket nose in the muzzle
    k.lathe("redpaint", [(0.9, 0.0), (1.0, 0.09), (1.1, 0.16), (1.15, 0.16), (1.15, 0.0)], G, 32)
    k.box("rubber", (0.12, 0.5, 0.08), G @ Tr(0, 0.35, 0.21))
    return dict(low=-0.23, tip=1.2)


def gun_leech(k, G):  # 2011 Leech Cannon
    k.lathe("gunmetal", [(-0.35, 0), (-0.33, 0.11), (-0.1, 0.16), (0.3, 0.13), (0.45, 0.075), (1.1, 0.06), (1.2, 0.08), (1.25, 0.0)], G, 32)
    k.lathe("steel", [(1.2, 0.03), (1.6, 0.012), (1.75, 0.0)], G, 12)  # needle
    k.sphere("green", 0.17, G @ Tr(0, 0.12, 0.21))
    k.torus("brass", 0.12, 0.018, G @ Tr(0, 0.12, 0.2) @ Rx(math.pi / 2))
    k.tube("rubber", [G @ Vector((0.0, 0.15 + 0.4 * t, 0.3 - 0.35 * t + 0.1 * math.sin(math.pi * t))) for t in [i / 10 for i in range(11)]], 0.018, seg=8)
    k.tube("rubber", [G @ Vector((0.0, -0.3 + 0.1 * t, 0.1 + 0.2 * t)) for t in [i / 6 for i in range(7)]], 0.02, seg=8)
    return dict(low=-0.16, tip=1.75)


def gun_twin(k, G):  # 2006 2 Parallel
    housing(k, "gunmetal", (0.46, 0.55, 0.26), G @ Tr(0, -0.12, 0), vents=4)
    k.box("steel", (0.4, 0.12, 0.07), G @ Tr(0, 0.2, 0.05))
    for sx in (-1, 1):
        prof = [(0.0, 0.0), (0.0, 0.09), (0.1, 0.085), (1.2, 0.07), (1.28, 0.1), (1.4, 0.1), (1.4, 0.06), (1.28, 0.06), (1.28, 0.0)]
        k.lathe("gunmetal", prof, G @ Tr(sx * 0.17, -0.05, 0), 28)
        for y in (0.4, 0.8):
            k.torus("steel", 0.08, 0.015, G @ Tr(sx * 0.17, y, 0))
    k.box("steel", (0.28, 0.05, 0.05), G @ Tr(0, 0.75, 0))
    k.box("steel", (0.28, 0.05, 0.05), G @ Tr(0, 1.15, 0))
    return dict(low=-0.14, tip=1.4)


GUNS = dict(basic=gun_basic, mg=gun_mg, heavy=gun_heavy, thrower=gun_thrower, beam=gun_beam, spread3=gun_spread3, rail=gun_rail, rocket=gun_rocket, leech=gun_leech, twin=gun_twin)
