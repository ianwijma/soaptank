"""Soap Tank concept art, round 3: background A "Reef to abyss", one reef seen from above.

Run: blender -b -noaudio --python reef3.py -- <out_dir> <res_percent> <samples>
Env: R_GREY=1 renders everything in one grey (shape and light test), R_FSTOP, R_FOCUS.

A hierarchical reef: a few large rock mounds built into the ground, dozens of small colonies
growing over and against each other on them, rubble skirts round their feet, a few loose
outliers, then sand with dunes, ripples, algae patches and grit.
Renders ONE scene into a multilayer EXR of separately denoised light-group passes
(sunc, sunp, sky, fluo, bio), a coral mask and depth; post3.py mixes the five depths.
Units: metres. Camera at z=0 looking straight down; the sand is about 3.6 m below.
"""

import bpy
import bmesh
import sys
import os
import math
import random
import time
from mathutils import Vector, Matrix, noise

argv = sys.argv[sys.argv.index("--") + 1 :]
OUTDIR, PCT, SAMPLES = argv[0], int(argv[1]), int(argv[2])
GREY = os.environ.get("R_GREY") == "1"
# Piece mode (the game's reef pieces, round 6): env R_PIECE="radius,height,seed" renders ONE mound
# (or with a small radius, a loose group) on its own, with alpha: flat sand as a shadow catcher (so
# its contact shadow comes along), an orthographic camera straight down at PIECE_PX px per metre,
# A-1's light mixed into one combined pass, no caustics, no glow. Writes piece.npy (RGBA float16,
# linear, alpha premultiplied) for reef_pieces.py.
PIECE = [float(v) for v in os.environ["R_PIECE"].split(",")] if os.environ.get("R_PIECE") else None
PIECE_PX = float(os.environ.get("R_PIECE_PX", "232"))
SEED = int(PIECE[2]) if PIECE else 0
T0 = time.time()
FLOOR = -3.6


def N3(x, y, z):
    return noise.noise(Vector((x, y, z)))


def clamp(x, a=0.0, b=1.0):
    return max(a, min(b, x))


def smooth(t):
    t = clamp(t)
    return t * t * (3 - 2 * t)


# --------------------------------------------------------------------- scene
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = "CYCLES"
cy = scene.cycles
cy.device = "CPU"
cy.samples = SAMPLES
cy.use_adaptive_sampling = True
cy.adaptive_threshold = 0.015
cy.use_denoising = True
cy.max_bounces = 5
cy.diffuse_bounces = 4
cy.glossy_bounces = 1
cy.transmission_bounces = 2
cy.transparent_max_bounces = 8
cy.caustics_reflective = False
cy.caustics_refractive = False
scene.render.threads_mode = "FIXED"
scene.render.threads = int(os.environ.get("R_THREADS", "8"))
scene.render.resolution_x = 1650
scene.render.resolution_y = 1350
scene.render.resolution_percentage = PCT
scene.render.filepath = OUTDIR + "/combined.png"
scene.view_settings.view_transform = "Standard"

vl = scene.view_layers[0]
vl.cycles.denoising_store_passes = True
vl.use_pass_z = True
LGROUPS = ("sunc", "sunp", "sky", "fluo", "bio")
for g in LGROUPS:
    vl.lightgroups.add(name=g)
aov = vl.aovs.add()
aov.name = "coral"
aov.type = "VALUE"

C_MAIN = bpy.data.collections.new("main")
C_CAUS = bpy.data.collections.new("caustic")
scene.collection.children.link(C_MAIN)
scene.collection.children.link(C_CAUS)


def link(obj, coll=None):
    (coll or C_MAIN).objects.link(obj)
    return obj


# ------------------------------------------------------------------ node kit
class NT:
    def __init__(self, mat):
        self.m = mat
        self.t = mat.node_tree
        self.t.nodes.clear()

    def n(self, kind, **inputs):
        node = self.t.nodes.new(kind)
        for k, v in inputs.items():
            self.inp(node, k, v)
        return node

    def inp(self, node, key, v):
        s = node.inputs[key]
        if hasattr(v, "is_output") or hasattr(v, "links"):
            self.t.links.new(v, s)
        else:
            s.default_value = v

    def math(self, op, a, b=0.0, c=None, clamp_=False):
        node = self.t.nodes.new("ShaderNodeMath")
        node.operation = op
        node.use_clamp = clamp_
        for i, v in enumerate((a, b, c)):
            if v is not None:
                self.inp(node, i, v)
        return node.outputs[0]

    def mix(self, a, b, fac):
        node = self.t.nodes.new("ShaderNodeMix")
        node.data_type = "RGBA"
        self.inp(node, 0, fac)
        self.inp(node, 6, a if not isinstance(a, tuple) or len(a) == 4 else (*a, 1))
        self.inp(node, 7, b if not isinstance(b, tuple) or len(b) == 4 else (*b, 1))
        return node.outputs[2]

    def scale(self, col, f):
        vm = self.t.nodes.new("ShaderNodeVectorMath")
        vm.operation = "SCALE"
        self.inp(vm, 0, col)
        self.inp(vm, "Scale", f)
        return vm.outputs[0]

    def ramp(self, fac, stops):
        r = self.t.nodes.new("ShaderNodeValToRGB")
        el = r.color_ramp.elements
        while len(el) < len(stops):
            el.new(0.5)
        for e, (p, c) in zip(el, stops):
            e.position = p
            e.color = c if len(c) == 4 else (*c, 1)
        self.t.links.new(fac, r.inputs["Fac"])
        return r.outputs["Color"]

    def maprange(self, v, a, b, c=0.0, d=1.0):
        node = self.t.nodes.new("ShaderNodeMapRange")
        node.clamp = True
        self.inp(node, "Value", v)
        node.inputs["From Min"].default_value = a
        node.inputs["From Max"].default_value = b
        node.inputs["To Min"].default_value = c
        node.inputs["To Max"].default_value = d
        return node.outputs[0]

    def noise(self, vec, scale, detail=4.0, rough=0.55, dist=0.0):
        return self.n("ShaderNodeTexNoise", Vector=vec, Scale=scale, Detail=detail, Roughness=rough, Distortion=dist)

    def voronoi(self, vec, scale, feature="F1", rnd=1.0):
        v = self.t.nodes.new("ShaderNodeTexVoronoi")
        v.feature = feature
        self.inp(v, "Vector", vec)
        v.inputs["Scale"].default_value = scale
        v.inputs["Randomness"].default_value = rnd
        return v

    def attr(self, name, kind="GEOMETRY"):
        a = self.t.nodes.new("ShaderNodeAttribute")
        a.attribute_type = kind
        a.attribute_name = name
        return a.outputs["Fac"]

    def out(self, shader, coral=0.0):
        o = self.t.nodes.new("ShaderNodeOutputMaterial")
        self.t.links.new(shader, o.inputs["Surface"])
        a = self.t.nodes.new("ShaderNodeOutputAOV")
        a.aov_name = "coral"
        a.inputs["Value"].default_value = coral


def principled(nt, col, rough=0.7, sss=0.0, spec=0.2, normal=None):
    b = nt.n("ShaderNodeBsdfPrincipled")
    nt.inp(b, "Base Color", col)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Specular IOR Level"].default_value = spec
    if sss > 0:
        b.inputs["Subsurface Weight"].default_value = sss
        b.inputs["Subsurface Radius"].default_value = (0.9, 0.5, 0.35)
        b.inputs["Subsurface Scale"].default_value = 0.006
    if normal is not None:
        nt.inp(b, "Normal", normal)
    return b


def bump(nt, height, strength, dist=0.01, normal=None):
    b = nt.n("ShaderNodeBump", Strength=strength, Distance=dist, Height=height)
    if normal is not None:
        nt.inp(b, "Normal", normal)
    return b.outputs["Normal"]


def lin(c):
    return tuple(x**2.2 for x in c)


def new_mat(name):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    return m, NT(m)


# ------------------------------------------------------------------ materials
TURF = lin((0.36, 0.34, 0.20))  # algal turf on dead coral and rock


def coral_mat(name, base, tip, deep, rough=0.75, sss=0.25, polyp=180.0, pstr=0.5, tipk=1.5, dead=0.18, emit=None):
    """Living colony: pale growing tips, darker shaded base, mottling at two scales, dead
    algae-covered parts (more at the base), each colony a slightly different hue and value."""
    m, nt = new_mat(name)

    def mute(c, k):
        """Toward its own grey by k, and k darker: the 'candy' colours read as tissue."""
        g = sum(c) / 3
        return tuple((x + (g - x) * k) * (1 - k * 0.9) for x in c)

    k = CANDY.get(name.split("-")[1], 0.0)
    base = tuple(x * 0.5 for x in lin(mute(base, k)))
    tip = tuple(x * 0.7 for x in lin(mute(tip, k * 0.8)))
    deep = tuple(x * 0.5 for x in lin(mute(deep, k * 0.5)))
    gp = nt.n("ShaderNodeNewGeometry").outputs["Position"]
    rnd = nt.n("ShaderNodeObjectInfo").outputs["Random"]
    t = nt.attr("tip")
    col = nt.mix(deep, base, nt.maprange(t, 0.0, 0.5))
    col = nt.mix(col, tip, nt.math("POWER", t, tipk))
    n1 = nt.noise(gp, 9.0, 5, 0.6)
    n2 = nt.noise(gp, 35.0, 3, 0.5)
    col = nt.scale(col, nt.math("MULTIPLY_ADD", n1.outputs["Fac"], 0.6, 0.7))
    bl = nt.noise(gp, 6.0, 4, 0.6, 0.6)
    col = nt.mix(col, deep, nt.maprange(bl.outputs["Fac"], 0.55, 0.7, 0.0, 0.6))
    col = nt.mix(col, tip, nt.maprange(bl.outputs["Fac"], 0.38, 0.27, 0.0, 0.4))
    # dead, algae-covered parts: patchy, mostly low on the colony
    dn = nt.noise(gp, 4.0, 4, 0.6, 0.4)
    dmask = nt.maprange(nt.math("ADD", dn.outputs["Fac"], nt.math("MULTIPLY", t, -0.35)), 0.62 - dead, 0.68 - dead, 0.0, 1.0)
    col = nt.mix(col, TURF, nt.math("MULTIPLY", dmask, 0.85))
    # one side algae-covered (the side facing the prevailing current), patchy
    nw = nt.n("ShaderNodeNewGeometry").outputs["Normal"]
    dp = nt.n("ShaderNodeVectorMath")
    dp.operation = "DOT_PRODUCT"
    nt.inp(dp, 0, nw)
    dp.inputs[1].default_value = (0.75, -0.6, -0.1)
    an = nt.noise(gp, 7.0, 3, 0.6)
    side = nt.math("MULTIPLY", nt.maprange(dp.outputs["Value"], 0.05, 0.6), nt.maprange(an.outputs["Fac"], 0.35, 0.6, 0.3, 1.0))
    col = nt.mix(col, TURF, nt.math("MULTIPLY", side, 0.7))
    # polyp-scale mottling: lighter and darker flecks at about a centimetre
    pm = nt.voronoi(gp, 70.0, "F1", 1.0)
    pmc = nt.n("ShaderNodeSeparateColor", Color=pm.outputs["Color"]).outputs[0]
    col = nt.scale(col, nt.math("MULTIPLY_ADD", pmc, 0.45, 0.78))
    # per colony: neighbours in slightly different hues and values
    hue = nt.n("ShaderNodeHueSaturation", Color=col)
    nt.inp(hue, "Hue", nt.math("ADD", nt.math("MULTIPLY_ADD", rnd, 0.08, 0.46), nt.math("MULTIPLY", n2.outputs["Fac"], 0.03)))
    nt.inp(hue, "Value", nt.math("MULTIPLY_ADD", rnd, 0.35, 0.82))
    col = hue.outputs["Color"]
    v = nt.voronoi(gp, polyp, "F1", 0.9)
    pit = nt.maprange(v.outputs["Distance"], 0.0, 0.32)
    col = nt.mix(nt.scale(col, 0.6), col, pit)
    nrm = bump(nt, pit, pstr, 0.004)
    nrm = bump(nt, n2.outputs["Fac"], 0.3, 0.01, nrm)
    b = principled(nt, col, rough, sss, spec=0.15, normal=nrm)
    shader = b.outputs[0]
    if emit:
        ecol, escale = emit
        en = nt.noise(gp, escale, 3, 0.5)
        ef = nt.maprange(en.outputs["Fac"], 0.35, 0.65, 0.4, 1.0)
        ef = nt.math("MULTIPLY", ef, nt.math("MULTIPLY_ADD", t, 0.6, 0.4))
        e = nt.n("ShaderNodeEmission", Color=(*ecol, 1), Strength=ef)
        ad = nt.n("ShaderNodeAddShader")
        nt.t.links.new(shader, ad.inputs[0])
        nt.t.links.new(e.outputs[0], ad.inputs[1])
        shader = ad.outputs[0]
    nt.out(shader, 1.0)
    return m


def ground_mat():
    """Sand (dunes, grit, algae patches) blending into reef rock where 'rock' is set."""
    m, nt = new_mat("ground")
    gp = nt.n("ShaderNodeNewGeometry").outputs["Position"]
    rock = nt.attr("rock")
    skirt = nt.attr("skirt")
    # --- sand: mid-tone, warm; low-contrast grit; darker algae and detritus patches
    n1 = nt.noise(gp, 0.7, 6, 0.6)
    sand = nt.ramp(n1.outputs["Fac"], [(0.3, lin((0.76, 0.73, 0.66))), (0.7, lin((0.85, 0.82, 0.75)))])
    g = nt.voronoi(gp, 220.0, "F1", 1.0)
    grit = nt.ramp(g.outputs["Color"], [(0.0, lin((0.56, 0.54, 0.49))), (0.6, lin((0.76, 0.73, 0.66))), (1.0, lin((0.84, 0.81, 0.74)))])
    sand = nt.mix(sand, grit, 0.4)
    g2 = nt.voronoi(gp, 60.0, "F1", 1.0)  # shell grit: coarser, faint
    sand = nt.mix(sand, lin((0.80, 0.76, 0.66)), nt.maprange(g2.outputs["Color"], 0.93, 0.99, 0.0, 0.35))
    an = nt.noise(gp, 0.45, 5, 0.65, 0.8)
    an2 = nt.noise(gp, 2.5, 4, 0.6)
    patch = nt.math("MULTIPLY", nt.maprange(an.outputs["Fac"], 0.55, 0.68), nt.maprange(an2.outputs["Fac"], 0.3, 0.6, 0.55, 1.0))
    sand = nt.mix(sand, lin((0.50, 0.47, 0.32)), nt.math("MULTIPLY", patch, 0.45))
    sand = nt.mix(sand, lin((0.58, 0.54, 0.42)), nt.math("MULTIPLY", skirt, 0.45))  # detritus round the mounds
    # --- reef rock: dead coral framework under turf, coralline crust, dark holes
    r1 = nt.noise(gp, 3.0, 6, 0.65)
    r2 = nt.noise(gp, 1.4, 4, 0.55, 0.5)
    r3 = nt.noise(gp, 2.2, 4, 0.55, 0.3)
    stone = nt.ramp(r1.outputs["Fac"], [(0.3, lin((0.42, 0.39, 0.32))), (0.7, lin((0.60, 0.56, 0.48)))])
    turf = nt.ramp(r1.outputs["Fac"], [(0.3, lin((0.24, 0.24, 0.13))), (0.7, lin((0.40, 0.37, 0.22)))])
    rc = nt.mix(stone, turf, nt.maprange(r2.outputs["Fac"], 0.4, 0.56))
    rc = nt.mix(rc, lin((0.66, 0.44, 0.50)), nt.maprange(r3.outputs["Fac"], 0.58, 0.68, 0.0, 0.7))
    holes = nt.voronoi(gp, 9.0, "F1", 1.0)
    rc = nt.mix(nt.scale(rc, 0.25), rc, nt.maprange(holes.outputs["Distance"], 0.05, 0.2))
    col = nt.mix(sand, rc, rock)
    # ripples come from the mesh; small bump for grain and rock pits
    hb = nt.math("ADD", nt.math("MULTIPLY", g.outputs["Distance"], nt.math("SUBTRACT", 1.0, rock)), nt.math("MULTIPLY", r1.outputs["Fac"], rock))
    nrm = bump(nt, hb, 0.35, 0.006)
    nrm = bump(nt, holes.outputs["Distance"], 0.6, 0.03, nrm)
    b = principled(nt, col, 0.95, spec=0.08, normal=nrm)
    nt.out(b.outputs[0], 0.0)
    return m


def rubble_mat():
    m, nt = new_mat("rubble")
    gp = nt.n("ShaderNodeNewGeometry").outputs["Position"]
    rnd = nt.n("ShaderNodeObjectInfo").outputs["Random"]
    n1 = nt.noise(gp, 10.0, 4, 0.6)
    col = nt.ramp(n1.outputs["Fac"], [(0.3, lin((0.60, 0.57, 0.48))), (0.7, lin((0.74, 0.70, 0.60)))])
    col = nt.mix(col, TURF, nt.math("MULTIPLY", rnd, 0.4))
    b = principled(nt, col, 0.95, spec=0.08)
    nt.out(b.outputs[0], 0.0)
    return m


def grey_mat():
    m, nt = new_mat("grey")
    b = principled(nt, (0.35, 0.35, 0.35, 1), 0.9, spec=0.1)
    nt.out(b.outputs[0], 0.0)
    return m


def caustic_mat():
    """Broad, soft caustics: wide bright bands on a gently varying base, low contrast."""
    m, nt = new_mat("caustic")
    gp = nt.n("ShaderNodeNewGeometry").outputs["Position"]
    warp = nt.noise(gp, 0.6, 3, 0.55)
    vs = nt.n("ShaderNodeVectorMath")
    vs.operation = "MULTIPLY_ADD"
    nt.inp(vs, 0, warp.outputs["Color"])
    vs.inputs[1].default_value = (0.45, 0.45, 0.45)
    nt.inp(vs, 2, gp)
    v = nt.voronoi(vs.outputs[0], 2.4, "DISTANCE_TO_EDGE", 1.0)
    lines = nt.maprange(v.outputs["Distance"], 0.0, 0.16, 1.0, 0.0)
    lv = nt.noise(gp, 1.3, 2, 0.5)
    lines = nt.math("MULTIPLY", lines, nt.maprange(lv.outputs["Fac"], 0.35, 0.65, 0.2, 1.0))
    big = nt.noise(gp, 0.3, 2, 0.5)
    tr = nt.math("MULTIPLY_ADD", lines, 0.4, 0.5)
    tr = nt.math("MULTIPLY", tr, nt.maprange(big.outputs["Fac"], 0.3, 0.7, 0.8, 1.0), clamp_=True)
    t = nt.n("ShaderNodeBsdfTransparent")
    dk = nt.n("ShaderNodeBsdfDiffuse", Color=(0, 0, 0, 1))
    mx = nt.n("ShaderNodeMixShader", Fac=tr)
    nt.t.links.new(dk.outputs[0], mx.inputs[1])
    nt.t.links.new(t.outputs[0], mx.inputs[2])
    nt.out(mx.outputs[0], 0.0)
    return m


# ------------------------------------------------------------------ terrain
# Large rocky mounds (x, y, radius, height): near the edges, so the middle stays open.
MOUNDS = [(-2.05, 0.95, 1.05, 0.8), (1.85, 1.45, 0.8, 0.62), (1.35, -1.35, 1.0, 0.74), (-1.25, -1.85, 0.55, 0.4)]
# low outcrops between the mounds
MOUNDS += [(-0.35, 2.05, 0.32, 0.16), (2.75, 0.05, 0.3, 0.15), (-2.75, -0.85, 0.3, 0.14), (0.2, -2.4, 0.3, 0.13)]
if PIECE:
    # each seed its own place in the noise, so its own outline and lumps
    PC = (SEED * 3.7, SEED * 2.3)
    MOUNDS = [(PC[0], PC[1], PIECE[0], PIECE[1])]
    # a fourth number: lobes, lower mounds grown onto the main one along a ridge (long, bent or
    # three-lobed outlines rather than only round ones)
    LOBES = int(PIECE[3]) if len(PIECE) > 3 else 1
    _a = SEED * 2.39996
    for k in range(1, LOBES):
        _a += 1.1 * math.sin(SEED * 1.7 + k * 2.3)  # the ridge bends a little at each lobe
        _f = 0.55 + 0.25 * (0.5 + 0.5 * math.sin(SEED * 5.1 + k * 3.7))
        _d = PIECE[0] * (0.75 + 0.2 * k)
        MOUNDS.append((PC[0] + _d * math.cos(_a), PC[1] + _d * math.sin(_a), PIECE[0] * _f, PIECE[1] * (0.55 + 0.4 * _f)))
    # half the picture's side, m (the mounds' scatter reaches about 1.6 radii)
    PIECE_EXT = max(max(abs(mx - PC[0]), abs(my - PC[1])) + 1.6 * R for mx, my, R, H in MOUNDS) + 0.25


def rock_mask(x, y):
    """The rock that shows: sand has drifted onto the lower flanks, unevenly."""
    out = 0.0
    for i, (mx, my, R, H) in enumerate(MOUNDS):
        wx = x + 0.32 * R * N3(x * 0.9, y * 0.9, 10 + i) + 0.12 * R * N3(x * 3, y * 3, 30 + i)
        wy = y + 0.32 * R * N3(x * 0.9, y * 0.9, 20 + i) + 0.12 * R * N3(x * 3, y * 3, 50 + i)
        r = math.hypot(wx - mx, wy - my) / R
        if r > 1.3:
            continue
        p = clamp(1 - r * r) ** 0.85
        drift = clamp(0.5 + 1.2 * N3(x * 2.5, y * 2.5, 40 + i))
        out = max(out, smooth((1.08 - r) / 0.2) * smooth((p - 0.3 * drift) / 0.15))
    return out


def mound_at(x, y):
    """(rock mask 0..1, height in m, 0..1 profile) of the reef framework at x, y."""
    mm, hh, pp = 0.0, 0.0, 0.0
    for i, (mx, my, R, H) in enumerate(MOUNDS):
        wx = x + 0.32 * R * N3(x * 0.9, y * 0.9, 10 + i) + 0.12 * R * N3(x * 3, y * 3, 30 + i)
        wy = y + 0.32 * R * N3(x * 0.9, y * 0.9, 20 + i) + 0.12 * R * N3(x * 3, y * 3, 50 + i)
        r = math.hypot(wx - mx, wy - my) / R
        if r > 1.6:
            continue
        p = clamp(1 - r * r) ** 0.85
        lump = 0.7 + 0.3 * N3(x * 2.2, y * 2.2, 3 + i) + 0.15 * N3(x * 5, y * 5, 7 + i)
        h = H * p * lump
        if p > 0:
            h += 0.05 * N3(x * 7, y * 7, 11 + i) * p**0.3 + 0.02 * N3(x * 18, y * 18, 13 + i)
        hh = max(hh, h)
        mm = max(mm, smooth((1.08 - r) / 0.2))
        pp = max(pp, p)
    return mm, hh, pp


def skirt_at(x, y):
    s = 0.0
    for i, (mx, my, R, H) in enumerate(MOUNDS):
        r = math.hypot(x - mx, y - my) / R
        s = max(s, clamp(1 - abs(r - 1.15) / 0.5))
    return s


def ground_h(x, y):
    m, h, p = mound_at(x, y)
    if PIECE:  # flat sand: the game's live sand lies under the piece
        return h, m
    dunes = 0.16 * N3(x * 0.35, y * 0.35, 1.3) + 0.05 * N3(x * 1.0, y * 1.0, 4.1)
    u = x * math.cos(0.5) + y * math.sin(0.5)
    w = N3(x * 0.7, y * 0.7, 9.0)
    trough = clamp(0.5 - 4 * dunes)
    w2 = N3(x * 2.0, y * 2.0, 5.0)
    amp = 0.0035 * (0.3 + 0.7 * trough) * clamp(0.3 + 1.2 * N3(x * 0.6, y * 0.6, 2.0))
    rip = amp * math.sin(u * 2 * math.pi / (0.13 + 0.03 * w2) + 7.0 * w + 2.0 * w2)
    sand = dunes + rip * (1 - m)
    # scour moat round each mound's foot
    for i, (mx, my, R, H) in enumerate(MOUNDS):
        r = math.hypot(x - mx, y - my) / R
        sand -= 0.04 * math.exp(-(((r - 1.25) / 0.25) ** 2))
    return sand + h, m


def build_piece_ground():
    """The mound's rock alone (faces where it rises or shows rock), and flat sand under it that
    only catches shadows."""
    e, st = PIECE_EXT, 0.01
    n = int(2 * e / st) + 1
    verts, rockv, keep = [], [], []
    for i in range(n):
        for j in range(n):
            x, y = PC[0] - e + i * st, PC[1] - e + j * st
            h, m = ground_h(x, y)
            verts.append((x, y, FLOOR + h))
            rockv.append(rock_mask(x, y))
            keep.append(h > 0.004 or m > 0.05)
    faces = [
        (a, a + n, a + n + 1, a + 1)
        for i in range(n - 1)
        for j in range(n - 1)
        for a in [i * n + j]
        if keep[a] or keep[a + n] or keep[a + n + 1] or keep[a + 1]
    ]
    me = bpy.data.meshes.new("rock")
    me.from_pydata(verts, [], faces)
    me.validate()
    for nm, vals in (("rock", rockv), ("skirt", [0.0] * len(verts))):
        at = me.attributes.new(nm, "FLOAT", "POINT")
        at.data.foreach_set("value", vals)
    me.shade_smooth()
    me.materials.append(ground_mat())
    link(bpy.data.objects.new("rock", me))
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=e * 1.5)
    pm = bpy.data.meshes.new("catcher")
    bm.to_mesh(pm)
    bm.free()
    pm.materials.append(ground_mat())
    po = link(bpy.data.objects.new("catcher", pm))
    po.location = (PC[0], PC[1], FLOOR - 0.002)
    po.is_shadow_catcher = True


def build_ground():
    if PIECE:
        return build_piece_ground()
    x0, x1, y0, y1, st = -3.4, 3.4, -2.9, 2.9, 0.015
    nx, ny = int((x1 - x0) / st) + 1, int((y1 - y0) / st) + 1
    verts, rockv, skirtv = [], [], []
    for i in range(nx):
        for j in range(ny):
            x, y = x0 + i * st, y0 + j * st
            h, m = ground_h(x, y)
            verts.append((x, y, FLOOR + h))
            rockv.append(rock_mask(x, y))
            skirtv.append(skirt_at(x, y))
    faces = [(i * ny + j, (i + 1) * ny + j, (i + 1) * ny + j + 1, i * ny + j + 1) for i in range(nx - 1) for j in range(ny - 1)]
    me = bpy.data.meshes.new("ground")
    me.from_pydata(verts, [], faces)
    for nm, vals in (("rock", rockv), ("skirt", skirtv)):
        at = me.attributes.new(nm, "FLOAT", "POINT")
        at.data.foreach_set("value", vals)
    me.shade_smooth()
    me.materials.append(ground_mat())
    link(bpy.data.objects.new("ground", me))


def ground_normal(x, y):
    e = 0.03
    hx = ground_h(x + e, y)[0] - ground_h(x - e, y)[0]
    hy = ground_h(x, y + e)[0] - ground_h(x, y - e)[0]
    return Vector((-hx / (2 * e), -hy / (2 * e), 1)).normalized()


# -------------------------------------------------------------- mesh helpers
def finish_mesh(bm, name, smooth=True):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    if smooth:
        me.shade_smooth()
    return me


def tube(bm, tl, p0, p1, r0, r1, t0, t1, seg=8, cap=True):
    d = p1 - p0
    ln = d.length
    if ln < 1e-5:
        return
    mat = Matrix.Translation((p0 + p1) / 2) @ d.to_track_quat("Z", "Y").to_matrix().to_4x4()
    res = bmesh.ops.create_cone(bm, cap_ends=cap, cap_tris=False, segments=seg, radius1=r0, radius2=r1, depth=ln, matrix=mat)
    for v in res["verts"]:
        u = clamp((v.co - p0).dot(d) / (ln * ln))
        v[tl] = t0 + (t1 - t0) * u


def blob(bm, tl, c, r, tval, sub=2, squash=1.0):
    res = bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=r, matrix=Matrix.Translation(c) @ Matrix.Diagonal((1, 1, squash, 1)))
    for v in res["verts"]:
        v[tl] = tval


def new_bm():
    bm = bmesh.new()
    return bm, bm.verts.layers.float.new("tip")


# ------------------------------------------------------- species (unit size)
def m_staghorn(rng):
    """Acropora thicket, 0.5 m across: forked branches, pale tips, dark interior."""
    bm, tl = new_bm()

    def grow(p, d, ln, r, depth, t0):
        cur, dd = p, d
        for k in range(3):
            dd = (dd + Vector((rng.uniform(-0.25, 0.25), rng.uniform(-0.25, 0.25), rng.uniform(-0.05, 0.1)))).normalized()
            e = cur + dd * ln / 3
            tt = t0 + (1 - t0) * (k + 1) / 3 * (0.35 if depth > 0 else 1.0)
            tube(bm, tl, cur, e, r, r * 0.93, t0, tt, 7, False)
            blob(bm, tl, e, r * 0.93, tt, 1)
            cur, t0 = e, tt
        if depth > 0:
            for _ in range(rng.choice([2, 2, 3])):
                nd = (dd + Vector((rng.uniform(-1.1, 1.1), rng.uniform(-1.1, 1.1), rng.uniform(-0.2, 0.4)))).normalized()
                if nd.z < 0.15:
                    nd.z = 0.15
                    nd.normalize()
                grow(cur, nd, ln * rng.uniform(0.6, 0.85), r * 0.8, depth - 1, t0)

    for _ in range(rng.randint(16, 22)):
        a = rng.uniform(0, 6.283)
        rr = math.sqrt(rng.random()) * 0.11
        d = Vector((math.cos(a) * 0.9, math.sin(a) * 0.9, 1.0)).normalized()
        grow(Vector((math.cos(a) * rr, math.sin(a) * rr, -0.02)), d, 0.095, 0.014, 3, 0.0)
    return finish_mesh(bm, "stag")


def m_table(rng):
    """Tabular Acropora, 0.7 m: 1-3 tiers on a stalk, broken lobed edge, radial ridges,
    a stipple of upright branchlets on top."""
    bm, tl = new_bm()
    tiers = rng.choice([1, 2, 2, 3])
    h0, R = rng.uniform(0.14, 0.22), 0.35
    ox, oy = 0.0, 0.0
    for k in range(tiers):
        ph = rng.uniform(0, 9)
        notches = [(rng.uniform(0, 6.28), rng.uniform(0.15, 0.4), rng.uniform(0.2, 0.5)) for _ in range(rng.randint(2, 5))]

        def edge(a):
            e = 1 + 0.12 * math.sin(a * 4 + ph) + 0.07 * math.sin(a * 9 + 2 * ph) + 0.08 * N3(math.cos(a) * 3, math.sin(a) * 3, ph)
            for na, nw, nd in notches:  # broken bites out of the rim
                da = math.atan2(math.sin(a - na), math.cos(a - na))
                e -= nd * math.exp(-((da / nw) ** 2) * 4)
            return max(e, 0.35)

        nr, ns = 16, 96
        top, bot = [], []
        for i in range(nr + 1):
            r = i / nr
            rt, rb = [], []
            for j in range(ns):
                a = j / ns * 2 * math.pi
                rr = R * r * edge(a)
                x, y = ox + rr * math.cos(a), oy + rr * math.sin(a)
                z = h0 + 0.18 * R * r * r + 0.004 * N3(a * 8, r * 6, ph) * r + 0.015 * N3(x * 6, y * 6, ph)
                th = 0.03 * (1 - 0.5 * r)
                vt, vb = bm.verts.new((x, y, z + th / 2)), bm.verts.new((x, y, z - th / 2))
                vt[tl], vb[tl] = 0.4 + 0.6 * r**3, 0.0
                rt.append(vt)
                rb.append(vb)
            top.append(rt)
            bot.append(rb)
        for i in range(nr):
            for j in range(ns):
                j2 = (j + 1) % ns
                bm.faces.new((top[i][j], top[i][j2], top[i + 1][j2], top[i + 1][j]))
                bm.faces.new((bot[i][j], bot[i + 1][j], bot[i + 1][j2], bot[i][j2]))
        for j in range(ns):
            j2 = (j + 1) % ns
            bm.faces.new((top[nr][j], top[nr][j2], bot[nr][j2], bot[nr][j]))
        tube(bm, tl, Vector((ox * 0.5, oy * 0.5, -0.04)), Vector((ox, oy, h0)), 0.05, 0.035, 0.0, 0.2, 10)
        step = 0.03
        n = int(R / step) + 1
        for i in range(-n, n + 1):
            for j in range(-n, n + 1):
                x, y = (i + rng.uniform(-0.4, 0.4)) * step, (j + rng.uniform(-0.4, 0.4)) * step
                r = math.hypot(x, y) / R
                if r > 0.95 * edge(math.atan2(y, x)):
                    continue
                z = h0 + 0.18 * R * r * r + 0.012
                hg = rng.uniform(0.012, 0.03)
                tube(bm, tl, Vector((ox + x, oy + y, z - 0.01)), Vector((ox + x, oy + y, z + hg)), 0.006, 0.0045, 0.5, 1.0, 5, False)
        h0 += rng.uniform(0.08, 0.14)
        R *= rng.uniform(0.55, 0.75)
        ox += rng.uniform(-0.08, 0.08)
        oy += rng.uniform(-0.08, 0.08)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return finish_mesh(bm, "table")


def m_brain(rng):
    """Brain coral, 0.4 m: irregular low dome, meandering grooves, dents, a flared skirt."""
    bm, tl = new_bm()
    bmesh.ops.create_icosphere(bm, subdivisions=6, radius=0.2)
    o = rng.uniform(0, 50)
    sx, sy = rng.uniform(0.8, 1.2), rng.uniform(0.8, 1.2)
    for v in bm.verts:
        p = v.co.copy()
        g = abs(math.sin(N3(p.x * 7 + o, p.y * 7, p.z * 7) * 6.0))
        ridge = 1 - min(1.0, g * 2.2)
        q = p / 0.4
        lump = N3(q.x * 2.0 + o, q.y * 2.0, q.z * 2.0) + 0.5 * N3(q.x * 5 + o, q.y * 5, q.z * 5)
        dent = -0.12 * max(0, N3(q.x * 3 + o, q.y * 3, 5) - 0.25)
        v.co = p * (1 + 0.16 * lump + dent - 0.07 * ridge * ridge)
        v.co.x *= sx
        v.co.y *= sy
        z = v.co.z
        if z < 0.02:  # flare out at the foot, like a colony grown onto rock
            v.co.x *= 1 + 0.25 * clamp((0.02 - z) / 0.08)
            v.co.y *= 1 + 0.25 * clamp((0.02 - z) / 0.08)
        v.co.z = max(z, -0.03) * 0.55
        v[tl] = clamp(0.15 + 0.85 * (1 - ridge) * clamp(v.co.z / 0.1 + 0.4))
    return finish_mesh(bm, "brain")


def m_boulder(rng):
    """Massive Porites-like colony, 0.5 m: merged knobbly lobes."""
    bm, tl = new_bm()
    o = rng.uniform(0, 50)
    for k in range(rng.randint(3, 6)):
        a = rng.uniform(0, 6.28)
        d = rng.uniform(0.0, 0.15) if k else 0.0
        r = rng.uniform(0.11, 0.18)
        c = Vector((math.cos(a) * d, math.sin(a) * d, 0))
        res = bmesh.ops.create_icosphere(bm, subdivisions=4, radius=r, matrix=Matrix.Translation(c))
        zs = rng.uniform(0.55, 0.85)
        for v in res["verts"]:
            p = v.co * 2
            rr = 1 + 0.18 * N3(p.x * 4 + o, p.y * 4, p.z * 4) + 0.07 * N3(p.x * 12 + o, p.y * 12, p.z * 12)
            w = v.co * 22.0
            knob = 0.012 * N3(w.x + o, w.y, w.z) + 0.006 * N3(w.x * 2.3, w.y * 2.3 + o, w.z * 2.3)
            v.co = c + (v.co - c) * rr + (v.co - c).normalized() * knob
            v.co.z = max(v.co.z, -0.02) * zs
            v[tl] = clamp(v.co.z / 0.11)
    return finish_mesh(bm, "boulder")


def m_fan(rng):
    """Gorgonian sea fan, 0.5 m tall: an upright net; from above a thin line with a shadow."""
    bm, tl = new_bm()
    segs = []

    def grow(p, a, ln, r, depth):
        cur = p
        for k in range(3):
            a += rng.uniform(-0.2, 0.2)
            e = cur + Vector((math.sin(a), 0, math.cos(a))) * ln / 3
            e.y = 0.025 * N3(e.x * 6, e.z * 6, 3)
            tube(bm, tl, cur, e, r, r * 0.95, clamp(cur.z / 0.5), clamp(e.z / 0.5), 5, False)
            segs.append(e)
            cur = e
        if depth > 0:
            for s in (-1, 1):
                grow(cur, a + s * rng.uniform(0.25, 0.55), ln * 0.78, r * 0.78, depth - 1)

    for a0 in (-0.5, 0.0, 0.5):
        grow(Vector((0, 0, -0.02)), a0, 0.1, 0.01, 5)
    for _ in range(len(segs) * 2):
        a = rng.choice(segs)
        b = min((p for p in rng.sample(segs, 60) if p is not a), key=lambda p: (p - a).length)
        if (b - a).length < 0.05:
            tube(bm, tl, a, b, 0.004, 0.004, clamp(a.z / 0.5), clamp(b.z / 0.5), 4, False)
    return finish_mesh(bm, "fan")


def m_tubes(rng):
    """Tube sponge cluster, 0.4 m: leaning thick-walled tubes, dark insides."""
    bm, tl = new_bm()
    for _ in range(rng.randint(3, 6)):
        a = rng.uniform(0, 6.283)
        rr = math.sqrt(rng.random()) * 0.1
        h = rng.uniform(0.12, 0.25)
        R = rng.uniform(0.035, 0.05)
        lean = Vector((rng.uniform(-0.3, 0.3) * h, rng.uniform(-0.3, 0.3) * h, h))
        base = Vector((math.cos(a) * rr, math.sin(a) * rr, -0.03))
        seg, rings = 12, 7
        axis = lean.normalized()
        side = axis.cross(Vector((0, 0, 1)))
        side = side.normalized() if side.length > 1e-3 else Vector((1, 0, 0))
        up = side.cross(axis)
        outer, inner = [], []
        for k in range(rings + 1):
            u = k / rings
            c = base + lean * u
            rad = R * (0.85 + 0.3 * u) * (1 + 0.08 * math.sin(u * 7 + a))
            ro, ri = [], []
            for j in range(seg):
                th = j / seg * 2 * math.pi
                dv = side * math.cos(th) + up * math.sin(th)
                vo = bm.verts.new(c + dv * rad)
                vo[tl] = 0.2 + 0.8 * u
                vi = bm.verts.new(c + dv * rad * 0.62)
                vi[tl] = 0.05
                ro.append(vo)
                ri.append(vi)
            outer.append(ro)
            inner.append(ri)
        for k in range(rings):
            for j in range(seg):
                j2 = (j + 1) % seg
                bm.faces.new((outer[k][j], outer[k][j2], outer[k + 1][j2], outer[k + 1][j]))
                bm.faces.new((inner[k][j], inner[k + 1][j], inner[k + 1][j2], inner[k][j2]))
        for j in range(seg):
            j2 = (j + 1) % seg
            bm.faces.new((outer[rings][j], outer[rings][j2], inner[rings][j2], inner[rings][j]))
        bm.faces.new([inner[1][j] for j in range(seg)][::-1])
    return finish_mesh(bm, "tubes")


def m_anemone(rng):
    """Sea anemone, 0.35 m: many soft tentacles bending outward."""
    bm, tl = new_bm()
    R = 0.175
    blob(bm, tl, Vector((0, 0, 0)), R * 0.55, 0.1, 3, 0.35)
    n = 220
    gold = math.pi * (3 - math.sqrt(5))
    for i in range(n):
        u = math.sqrt((i + 0.5) / n)
        a = i * gold
        base = Vector((math.cos(a) * R * 0.75 * u, math.sin(a) * R * 0.75 * u, 0.015 * (1 - u * u)))
        out = Vector((math.cos(a), math.sin(a), 0))
        ln = R * rng.uniform(0.35, 0.55)
        wob = Vector((rng.uniform(-0.3, 0.3), rng.uniform(-0.3, 0.3), 0))
        mid = base + (out * (0.3 + 0.6 * u) + wob) * ln * 0.5 + Vector((0, 0, ln * 0.45 * (1 - 0.6 * u)))
        end = mid + (out * (0.4 + 0.6 * u) + wob) * ln * 0.5 + Vector((0, 0, ln * 0.15 * (1 - u)))
        tube(bm, tl, base, mid, 0.008, 0.0072, 0.1, 0.55, 6, False)
        tube(bm, tl, mid, end, 0.0072, 0.006, 0.55, 1.0, 6, False)
        blob(bm, tl, end, 0.006, 1.0, 1)
    return finish_mesh(bm, "anemone")


def m_leather(rng):
    """Sarcophyton leather coral, 0.45 m: stalk, folded wavy cap."""
    bm, tl = new_bm()
    R = 0.225
    h = rng.uniform(0.07, 0.11)
    nr, ns = 14, 110
    ph = rng.uniform(0, 9)
    folds = rng.randint(6, 9)
    top, bot = [], []
    for i in range(nr + 1):
        r = i / nr
        rt, rb = [], []
        for j in range(ns):
            a = j / ns * 2 * math.pi
            rr = R * r * (1 + 0.1 * math.sin(a * 3 + ph) + 0.06 * N3(math.cos(a) * 2, math.sin(a) * 2, ph))
            x, y = rr * math.cos(a), rr * math.sin(a)
            z = h + 0.16 * R * (r**2) * math.sin(a * folds + ph) + 0.05 * R * r - 0.08 * R * r**4
            vt, vb = bm.verts.new((x, y, z + 0.01)), bm.verts.new((x, y, z - 0.01))
            vt[tl], vb[tl] = 0.55 + 0.45 * r**2, 0.1
            rt.append(vt)
            rb.append(vb)
        top.append(rt)
        bot.append(rb)
    for i in range(nr):
        for j in range(ns):
            j2 = (j + 1) % ns
            bm.faces.new((top[i][j], top[i][j2], top[i + 1][j2], top[i + 1][j]))
            bm.faces.new((bot[i][j], bot[i + 1][j], bot[i + 1][j2], bot[i][j2]))
    for j in range(ns):
        j2 = (j + 1) % ns
        bm.faces.new((top[nr][j], top[nr][j2], bot[nr][j2], bot[nr][j]))
    tube(bm, tl, Vector((0, 0, -0.04)), Vector((0, 0, h)), R * 0.35, R * 0.3, 0.0, 0.3, 14)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return finish_mesh(bm, "leather")


def m_softtree(rng):
    """Soft tree coral, 0.4 m: clumps of lobes on short stems."""
    bm, tl = new_bm()
    for _ in range(rng.randint(8, 12)):
        a = rng.uniform(0, 6.283)
        rr = math.sqrt(rng.random()) * 0.14
        base = Vector((math.cos(a) * rr * 0.5, math.sin(a) * rr * 0.5, -0.02))
        top = Vector((math.cos(a) * rr, math.sin(a) * rr, rng.uniform(0.06, 0.12)))
        tube(bm, tl, base, top, 0.018, 0.012, 0.1, 0.4, 7)
        for _ in range(rng.randint(12, 18)):
            off = Vector((rng.gauss(0, 1), rng.gauss(0, 1), rng.gauss(0.2, 0.5))).normalized() * rng.uniform(0.01, 0.045)
            blob(bm, tl, top + off, rng.uniform(0.014, 0.024), 0.7 + 0.3 * rng.random(), 2, 0.85)
    return finish_mesh(bm, "softtree")


def m_rubble(rng, kind):
    bm, tl = new_bm()
    if kind == 0:  # dead branch pieces
        for _ in range(rng.randint(1, 3)):
            c = Vector((rng.uniform(-0.04, 0.04), rng.uniform(-0.04, 0.04), 0.004))
            a = rng.uniform(0, 6.283)
            d = Vector((math.cos(a), math.sin(a), rng.uniform(-0.05, 0.15))).normalized()
            tube(bm, tl, c, c + d * rng.uniform(0.05, 0.12), 0.009, 0.007, 0.5, 0.5, 6)
    else:  # lumpy pebbles
        bmesh.ops.create_icosphere(bm, subdivisions=2, radius=0.03)
        o = rng.uniform(0, 9)
        for v in bm.verts:
            v.co *= 1 + 0.35 * N3(v.co.x * 40 + o, v.co.y * 40, v.co.z * 40)
            v.co.z *= 0.55
    return finish_mesh(bm, "rubble")


def m_encrust(cx, cy, R, rng):
    """Encrusting colony: a lumpy sheet moulded onto the rock, its edge melting into it."""
    bm, tl = new_bm()
    nr, ns = 10, 48
    ph = rng.uniform(0, 9)
    def vert(r, a):
        rr = R * r * (1 + 0.25 * N3(math.cos(a) * 1.5, math.sin(a) * 1.5, ph))
        x, y = cx + rr * math.cos(a), cy + rr * math.sin(a)
        hgt = 0.035 * (1 - r**2) + 0.008 * N3(x * 30, y * 30, ph)
        v = bm.verts.new((x, y, FLOOR + ground_h(x, y)[0] + hgt - 0.006))
        v[tl] = 0.75 - 0.4 * r
        return v

    centre = vert(0.0, 0.0)
    rings = [[vert((i + 1) / nr, j / ns * 2 * math.pi) for j in range(ns)] for i in range(nr)]
    for j in range(ns):
        bm.faces.new((centre, rings[0][j], rings[0][(j + 1) % ns]))
    for i in range(nr - 1):
        for j in range(ns):
            j2 = (j + 1) % ns
            bm.faces.new((rings[i][j], rings[i + 1][j], rings[i + 1][j2], rings[i][j2]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return finish_mesh(bm, "encrust")


SPECIES = {
    "stag": (m_staghorn, 0.5, 3),
    "table": (m_table, 0.7, 3),
    "brain": (m_brain, 0.4, 3),
    "boulder": (m_boulder, 0.5, 3),
    "fan": (m_fan, 0.5, 2),
    "tubes": (m_tubes, 0.4, 3),
    "anemone": (m_anemone, 0.35, 2),
    "leather": (m_leather, 0.45, 2),
    "softtree": (m_softtree, 0.4, 3),
}
SP_MAT = {
    "stag": dict(rough=0.7, sss=0.2, polyp=220, pstr=0.5, tipk=2.5, dead=0.22),
    "table": dict(rough=0.8, sss=0.15, polyp=260, pstr=0.5, tipk=3.0, dead=0.2),
    "brain": dict(rough=0.75, sss=0.25, polyp=120, pstr=0.35, tipk=1.0, dead=0.15),
    "boulder": dict(rough=0.85, sss=0.15, polyp=200, pstr=0.6, tipk=1.5, dead=0.2),
    "fan": dict(rough=0.8, sss=0.3, polyp=300, pstr=0.3, tipk=1.0, dead=0.05),
    "tubes": dict(rough=0.9, sss=0.2, polyp=90, pstr=0.5, tipk=1.0, dead=0.08),
    "anemone": dict(rough=0.55, sss=0.5, polyp=400, pstr=0.1, tipk=2.0, dead=0.0),
    "leather": dict(rough=0.8, sss=0.35, polyp=140, pstr=0.4, tipk=1.0, dead=0.1),
    "softtree": dict(rough=0.6, sss=0.5, polyp=260, pstr=0.2, tipk=1.0, dead=0.05),
    "encrust": dict(rough=0.85, sss=0.2, polyp=160, pstr=0.5, tipk=1.0, dead=0.15),
}
CANDY = {"lime": 0.17, "yellow": 0.15, "orange": 0.1, "violet": 0.3, "green": 0.08, "magenta": 0.1}
PAL = {  # authored sRGB: base, tip, deep
    "magenta": ((0.74, 0.22, 0.52), (0.95, 0.60, 0.82), (0.36, 0.16, 0.20)),
    "violet": ((0.50, 0.34, 0.74), (0.84, 0.76, 0.95), (0.30, 0.22, 0.26)),
    "orange": ((0.90, 0.46, 0.14), (1.00, 0.74, 0.42), (0.42, 0.22, 0.10)),
    "yellow": ((0.88, 0.76, 0.22), (1.00, 0.94, 0.62), (0.46, 0.36, 0.14)),
    "red": ((0.78, 0.16, 0.16), (0.98, 0.46, 0.40), (0.36, 0.10, 0.10)),
    "turq": ((0.24, 0.62, 0.58), (0.66, 0.90, 0.84), (0.24, 0.26, 0.20)),
    "lime": ((0.58, 0.76, 0.22), (0.88, 0.96, 0.58), (0.34, 0.32, 0.14)),
    "brownpurple": ((0.52, 0.40, 0.32), (0.78, 0.58, 0.88), (0.28, 0.20, 0.14)),
    "tan": ((0.70, 0.60, 0.42), (0.90, 0.84, 0.68), (0.36, 0.28, 0.17)),
    "green": ((0.36, 0.44, 0.24), (0.60, 0.66, 0.44), (0.24, 0.22, 0.12)),
    "olive": ((0.46, 0.43, 0.24), (0.68, 0.66, 0.46), (0.26, 0.22, 0.11)),
    "cream": ((0.68, 0.62, 0.48), (0.82, 0.78, 0.66), (0.38, 0.30, 0.20)),
}
COLOURS = {
    "stag": ["yellow", "brownpurple", "violet", "tan", "turq", "orange", "olive"],
    "table": ["tan", "brownpurple", "olive", "cream"],
    "brain": ["green", "tan", "olive", "brownpurple", "yellow", "lime"],
    "boulder": ["tan", "cream", "brownpurple", "olive", "yellow"],
    "fan": ["magenta", "orange", "red", "violet", "yellow"],
    "tubes": ["yellow", "violet", "orange", "red"],
    "anemone": ["green", "magenta", "tan"],
    "leather": ["tan", "cream", "olive"],
    "softtree": ["red", "orange", "magenta", "violet", "yellow"],
    "encrust": ["orange", "red", "violet", "olive", "green", "brownpurple", "magenta", "yellow"],
}
NATURALS = {sp: ["tan", "olive", "cream", "brownpurple", "green"] for sp in COLOURS}
NATURALS["fan"] = ["brownpurple", "olive", "tan"]
WEIGHT_ON = {"encrust": 2.2, "stag": 1.6, "brain": 1.4, "boulder": 1.4, "table": 0.8, "softtree": 1.4, "tubes": 0.8, "anemone": 0.5, "leather": 0.7, "fan": 0.6}
FLUO = {"lime": (0.35, 1.0, 0.25), "green": (0.3, 1.0, 0.35), "yellow": (0.7, 1.0, 0.2), "turq": (0.2, 1.0, 0.7), "olive": (0.5, 1.0, 0.3)}
BIO = (0.15, 0.7, 0.85)


def make_layout():
    """Colonies as (species, x, y, size, colour, glow)."""
    rng = random.Random(33 + SEED)
    cols = []
    kinds = list(WEIGHT_ON)
    for mx, my, R, H in MOUNDS:
        here = []
        target = int(R * R * 70)
        tries = 0
        while len(here) < target and tries < target * 40:
            tries += 1
            x, y = mx + rng.uniform(-1.3, 1.3) * R, my + rng.uniform(-1.3, 1.3) * R
            m, h, p = mound_at(x, y)
            if m < 0.4:
                continue
            sp = rng.choices(kinds, [WEIGHT_ON[k] for k in kinds])[0]
            if sp == "table" and p > 0.8:
                continue
            if sp == "fan" and p > 0.6:
                continue
            large = sp in ("stag", "table", "boulder", "brain", "encrust") and rng.random() < 0.3
            s = (rng.uniform(0.32, 0.6) if large else rng.uniform(0.1, 0.28)) * (0.75 + 0.5 * p)
            if sp == "table":
                s *= 1.5
            if any(math.hypot(x - c[1], y - c[2]) < 0.3 * (s + c[3]) for c in here):
                continue
            # most of a reef is brown, olive and cream; colour comes as accents
            colour = rng.choice(COLOURS[sp]) if rng.random() < 0.45 else rng.choice(NATURALS[sp])
            here.append([sp, x, y, s, colour, None])
        big = sorted([c for c in here if c[0] in ("stag", "boulder", "brain", "leather", "table", "softtree")], key=lambda c: -c[3])
        for c in big[1:5:2]:
            c[5] = "bio"
        fl = [c for c in here if c[5] is None and c[0] in ("brain", "stag", "boulder", "encrust") and c[4] in FLUO]
        rng.shuffle(fl)
        for c in fl[:2]:
            c[5] = "fluo"
        cols += here
    # loose outliers near the mound feet, muted, never alone in the open middle
    for i, (mx, my, R, H) in enumerate(MOUNDS):
        for _ in range(rng.randint(2, 4)):
            a = rng.uniform(0, 6.28)
            d = R * rng.uniform(1.15, 1.5)
            x, y = mx + math.cos(a) * d, my + math.sin(a) * d
            sp = rng.choice(["stag", "brain", "boulder", "softtree", "anemone"])
            cols.append([sp, x, y, rng.uniform(0.12, 0.24), rng.choice(["tan", "olive", "cream", "green"]), None])
    return refine([tuple(c) for c in cols])


def refine(cols):
    """Polish pass on the layout, with its own random numbers so the layout stays put:
    no leather corals (they read as flowers), the largest colonies split into 2-4 grown
    together, fluorescence only on small colonies, and small colonies creeping into the sand."""
    rng = random.Random(77 + SEED)
    out = []
    for sp, x, y, s, colour, glow in cols:
        if sp == "leather":
            sp = "boulder"
        if glow == "fluo" and s > 0.22:
            glow = None
        if s > 0.4 and sp in ("boulder", "brain", "encrust"):
            n = rng.randint(2, 4)
            a0 = rng.uniform(0, 6.28)
            for k in range(n):
                a = a0 + k * 6.28 / n + rng.uniform(-0.4, 0.4)
                d = s * rng.uniform(0.18, 0.3)
                sub = s * rng.uniform(0.5, 0.68)
                c = colour if k == 0 else rng.choice(NATURALS[sp] + [colour])
                out.append((sp, x + math.cos(a) * d, y + math.sin(a) * d, sub, c, glow if k == 0 else None))
            continue
        out.append((sp, x, y, s, colour, glow))
    for mx, my, R, H in MOUNDS[:4]:
        for _ in range(rng.randint(4, 7)):
            a = rng.uniform(0, 6.28)
            d = R * rng.uniform(1.02, 1.45)
            sp = rng.choice(["stag", "brain", "boulder", "softtree", "encrust", "encrust"])
            out.append((sp, mx + math.cos(a) * d, my + math.sin(a) * d, rng.uniform(0.08, 0.18), rng.choice(["tan", "olive", "brownpurple", "green", "orange", "red"]), None))
    return recolour(out)


def recolour(cols):
    """Colour pass, no random numbers (layout stays put): many small and medium colonies
    take reef hues, violet gives way to pink, orange and red, big colonies stay natural,
    and a few small ones fluoresce green or orange."""
    warm = ["orange", "yellow", "red", "magenta", "orange", "turq", "yellow", "green"]
    out = []
    for sp, x, y, s, colour, glow in cols:
        h = (math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1.0
        if colour == "violet" and h < 0.6:
            colour = ["magenta", "orange", "red"][int(h / 0.2)]
        elif colour in ("tan", "olive", "cream", "brownpurple") and s < 0.35 and h < 0.5:
            colour = warm[int(h / 0.5 * len(warm))]
        if glow is None and s < 0.16 and h > 0.975:
            glow, colour = "fluo", ("green" if h > 0.9875 else "orange")
        out.append((sp, x, y, s, colour, glow))
    print("glows: fluo", sum(c[5] == "fluo" for c in out), "bio", sum(c[5] == "bio" for c in out), flush=True)
    return out


def build_reef():
    rng = random.Random(7 + SEED)
    variants = {sp: [fn(random.Random(100 * i + k)) for k in range(nv)] for i, (sp, (fn, ref, nv)) in enumerate(SPECIES.items())}
    mats = {}
    count = 0
    for sp, x, y, s, colour, glow in make_layout():
        if PIECE:  # A-1 has no glow
            glow = None
        key = (sp, colour, glow)
        if key not in mats:
            base, tip, deep = PAL[colour]
            emit = None
            if glow == "fluo":
                emit = (FLUO.get(colour, (1.0, 0.45, 0.12)), 20.0)
            elif glow == "bio":
                emit = (BIO, 5.0)
            mats[key] = coral_mat(f"{sp}-{colour}-{glow}", base, tip, deep, emit=emit, **SP_MAT[sp])
        h, m = ground_h(x, y)
        z = FLOOR + h
        if sp == "encrust":
            me = m_encrust(x, y, s * 0.6, rng)
            me.materials.append(mats[key])
            ob = link(bpy.data.objects.new("encrust", me))
        else:
            fn, ref, nv = SPECIES[sp]
            me = rng.choice(variants[sp])
            ob = link(bpy.data.objects.new(sp, me))
            if not me.materials:
                me.materials.append(mats[key])
            ob.material_slots[0].link = "OBJECT"
            ob.material_slots[0].material = mats[key]
            k = s / ref
            nrm = ground_normal(x, y)
            up = Vector((0, 0, 1)).lerp(nrm, 0.6 if sp != "fan" else 0.2).normalized()
            rot = up.to_track_quat("Z", "Y").to_matrix().to_4x4() @ Matrix.Rotation(rng.uniform(0, 6.28), 4, "Z")
            if sp == "fan":
                rot = rot @ Matrix.Rotation(math.radians(rng.uniform(-12, 12)), 4, "X")
            ob.matrix_world = Matrix.Translation((x, y, z - 0.025 * k)) @ rot @ Matrix.Diagonal((k, k, k * rng.uniform(0.85, 1.15), 1))
        if glow:
            ob.lightgroup = glow
        count += 1
    # rubble skirts: dense at the mound feet, thinning outward
    rmat = rubble_mat()
    # round 5 (sharp render): pebbles only, fewer; the dead branch sticks read as dark specks
    sharp = os.environ.get("R_SHARP") == "1"
    rub = [m_rubble(random.Random(500 + k), 1 if sharp else k % 2) for k in range(8)]
    for r in rub:
        r.materials.append(rmat)
    nrub = 0
    for mx, my, R, H in MOUNDS:
        for _ in range(int((160 if sharp else 420) * R)):
            a = rng.uniform(0, 6.28)
            d = R * (0.9 + abs(rng.gauss(0, 0.28)))
            x, y = mx + math.cos(a) * d, my + math.sin(a) * d
            ob = link(bpy.data.objects.new("rubble", rng.choice(rub)))
            sc = rng.uniform(0.6, 1.5)
            ob.location = (x, y, FLOOR + ground_h(x, y)[0] - 0.006)
            ob.rotation_euler = (rng.uniform(-0.3, 0.3), rng.uniform(-0.3, 0.3), rng.uniform(0, 6.28))
            ob.scale = (sc, sc, sc)
            nrub += 1
    print(f"colonies {count} rubble {nrub}", flush=True)


def build_piece_lights():
    """A-1's light in one pass (post3.py's step 1 colours): the sun, warm, and the blue sky."""
    ld = bpy.data.lights.new("sun", "SUN")
    ld.energy = 5.0
    ld.angle = math.radians(2.0)
    ld.color = (1.0, 0.86, 0.7)
    ob = link(bpy.data.objects.new("sun", ld))
    ob.rotation_euler = (math.radians(30), math.radians(-14), 0)
    sky = bpy.data.lights.new("sky", "AREA")
    sky.shape = "SQUARE"
    sky.size = 30
    sky.energy = 900 * 1.5
    sky.color = (0.02, 0.36, 0.62)
    ko = link(bpy.data.objects.new("sky", sky))
    ko.location = (PC[0], PC[1], 1.0)
    ko.visible_camera = False
    w = bpy.data.worlds.new("w")
    w.use_nodes = True
    w.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.0
    scene.world = w


def build_lights():
    if PIECE:
        return build_piece_lights()
    sun_rot = (math.radians(30), math.radians(-14), 0)
    for name, block in (("sunc", None), ("sunp", C_MAIN)):
        ld = bpy.data.lights.new(name, "SUN")
        ld.energy = 5.0
        ld.angle = math.radians(2.0)
        ob = link(bpy.data.objects.new(name, ld))
        ob.rotation_euler = sun_rot
        ob.lightgroup = name
        if block:
            ob.light_linking.blocker_collection = block
    sky = bpy.data.lights.new("sky", "AREA")
    sky.shape = "SQUARE"
    sky.size = 30
    sky.energy = 900 * 1.5
    ko = link(bpy.data.objects.new("sky", sky))
    ko.location = (0, 0, 1.0)
    ko.visible_camera = False
    ko.lightgroup = "sky"
    ko.light_linking.blocker_collection = C_MAIN
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=12)
    me = bpy.data.meshes.new("caustic")
    bm.to_mesh(me)
    bm.free()
    me.materials.append(caustic_mat())
    co = link(bpy.data.objects.new("caustic", me), C_CAUS)
    co.location = (0, 0, FLOOR + 1.6)
    for attr in ("visible_camera", "visible_diffuse", "visible_glossy", "visible_transmission", "visible_volume_scatter"):
        setattr(co, attr, False)
    w = bpy.data.worlds.new("w")
    w.use_nodes = True
    w.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.0
    scene.world = w


def build_camera():
    cd = bpy.data.cameras.new("cam")
    cd.lens = 24
    cd.sensor_width = 36
    cd.sensor_fit = "HORIZONTAL"
    cd.clip_end = 100
    cd.dof.use_dof = True
    cd.dof.focus_distance = float(os.environ.get("R_FOCUS", "1.6"))
    cd.dof.aperture_fstop = float(os.environ.get("R_FSTOP", "0.45"))
    cd.dof.aperture_blades = 0
    co = link(bpy.data.objects.new("cam", cd))
    co.location = (0, 0, 0)
    scene.camera = co
    if PIECE:  # straight down over the piece, no lens blur (reef_pieces.py blurs)
        cd.type = "ORTHO"
        cd.ortho_scale = 2 * PIECE_EXT
        cd.dof.use_dof = False
        co.location = (PC[0], PC[1], 0)
        side = int(round(2 * PIECE_EXT * PIECE_PX))
        scene.render.resolution_x = scene.render.resolution_y = side
        scene.render.resolution_percentage = 100
        scene.render.film_transparent = True


def build_compositor():
    ng = bpy.data.node_groups.new("comp", "CompositorNodeTree")
    scene.compositing_node_group = ng
    rl = ng.nodes.new("CompositorNodeRLayers")
    fo = ng.nodes.new("CompositorNodeOutputFile")
    fo.directory = OUTDIR
    fo.file_name = "passes"
    fo.format.file_format = "OPEN_EXR_MULTILAYER"
    fo.format.color_depth = "32"
    for g in LGROUPS:
        fo.file_output_items.new("RGBA", g)
        dn = ng.nodes.new("CompositorNodeDenoise")
        ng.links.new(rl.outputs["Combined_" + g], dn.inputs["Image"])
        ng.links.new(rl.outputs["Denoising Albedo"], dn.inputs["Albedo"])
        ng.links.new(rl.outputs["Denoising Normal"], dn.inputs["Normal"])
        ng.links.new(dn.outputs[0], fo.inputs[g])
    for nm, src in (("coral", "coral"), ("depth", "Depth")):
        fo.file_output_items.new("RGBA", nm)
        ng.links.new(rl.outputs[src], fo.inputs[nm])


build_ground()
build_reef()
build_lights()
build_camera()
if GREY:
    vl.material_override = grey_mat()
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.exposure = -1.5
elif not PIECE:
    build_compositor()
print(f"BUILD done in {time.time() - T0:.1f}s", flush=True)
if PIECE:
    import numpy as np

    scene.render.image_settings.file_format = "OPEN_EXR"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.filepath = OUTDIR + "/piece.exr"
    bpy.ops.render.render(write_still=True)
    img = bpy.data.images.load(OUTDIR + "/piece.exr")
    px = np.empty(img.size[0] * img.size[1] * 4, np.float32)
    img.pixels.foreach_get(px)
    np.save(OUTDIR + "/piece.npy", px.reshape(img.size[1], img.size[0], 4)[::-1].astype(np.float16))
else:
    bpy.ops.render.render(write_still=True)
print(f"DONE in {time.time() - T0:.1f}s", flush=True)
