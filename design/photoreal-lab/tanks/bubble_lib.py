"""Shared soap-film bubble look, scene and cluster builder (Blender 5, Cycles CPU).

Concept art only. Run through render_one.py / lab_sets.py:
    blender --background --python render_one.py -- <mount 1..10> <full|cut|test>
"""
import bpy
import bmesh
import math
import os
import sys
import time
from mathutils import Vector, Matrix, noise

try:
    HERE = os.path.dirname(os.path.abspath(__file__))
except NameError:  # pragma: no cover
    HERE = os.getcwd()
OUT = os.path.normpath(os.path.join(HERE, "..", "out", "tanks"))
THREADS = 7

# ---------------------------------------------------------------- nodes ----


def N(nt, idname, loc=(0, 0), **props):
    n = nt.nodes.new(idname)
    n.location = loc
    for k, v in props.items():
        setattr(n, k, v)
    return n


def L(nt, a, ao, b, bi):
    nt.links.new(a.outputs[ao], b.inputs[bi])


def math_node(nt, op, a=None, b=None, clamp=False):
    """a / b: number, or (node, output) tuple."""
    m = N(nt, "ShaderNodeMath", operation=op, use_clamp=clamp)
    for i, v in enumerate((a, b)):
        if v is None:
            continue
        if isinstance(v, (int, float)):
            m.inputs[i].default_value = v
        else:
            nt.links.new(v[0].outputs[v[1]], m.inputs[i])
    return m


def mat_new(name):
    m = bpy.data.materials.new(name)
    try:
        m.use_nodes = True
    except Exception:
        pass
    nt = m.node_tree
    nt.nodes.clear()
    return m, nt


# ------------------------------------------------- thin-film colour ramp ----


def _g(lam, mu, s1, s2):
    s = s1 if lam < mu else s2
    return math.exp(-0.5 * ((lam - mu) / s) ** 2)


def _xyz(lam):
    x = 1.056 * _g(lam, 599.8, 37.9, 31.0) + 0.362 * _g(lam, 442.0, 16.0, 26.7) - 0.065 * _g(lam, 501.1, 20.4, 26.2)
    y = 0.821 * _g(lam, 568.8, 46.9, 40.5) + 0.286 * _g(lam, 530.9, 16.3, 31.1)
    z = 1.217 * _g(lam, 437.0, 11.8, 36.0) + 0.681 * _g(lam, 459.0, 26.0, 13.8)
    return x, y, z


def _rgb(refl):
    X = Y = Z = 0.0
    for lam in range(400, 701, 8):
        r = refl(lam)
        x, y, z = _xyz(lam)
        X += r * x
        Y += r * y
        Z += r * z
    R = 3.2406 * X - 1.5372 * Y - 0.4986 * Z
    G = -0.9689 * X + 1.8758 * Y + 0.0415 * Z
    B = 0.0557 * X - 0.2040 * Y + 1.0570 * Z
    return R, G, B


def film_ramp(n=32, dmax=880.0, ior=1.33):
    """Reflected colour of a soap film against thickness (two-beam interference)."""
    white = _rgb(lambda lam: 1.0)
    out = []
    for i in range(n):
        d = dmax * i / (n - 1)
        fade = math.exp(-d / 1100.0)  # coherence washes the high orders out

        def refl(lam, d=d, fade=fade):
            inten = 0.5 * (1 - math.cos(4 * math.pi * ior * d / lam))  # 0 at d=0: black film
            return 0.5 + (inten - 0.5) * fade

        rgb = _rgb(refl)
        rgb = [max(0.0, c / w) for c, w in zip(rgb, white)]
        # push the saturation a little: real films read stronger than the plain maths
        m = sum(rgb) / 3
        rgb = [max(0.0, m + (c - m) * 2.4) for c in rgb]
        out.append((i / (n - 1), (rgb[0], rgb[1], rgb[2], 1.0)))
    return out


_RAMP = None


def make_film(name, center=(0, 0, 0), radius=1.0, seed=0.0, drain=1.0, gain=3.0, pale=0.0, white=2.2, tint=None):
    """Hollow soap film: clear centre, Fresnel rim, drained interference bands."""
    global _RAMP
    if _RAMP is None:
        _RAMP = film_ramp()
    m, nt = mat_new(name)
    out = N(nt, "ShaderNodeOutputMaterial")
    tc = N(nt, "ShaderNodeTexCoord")
    # unit coordinates centred on the bubble (for gravity)
    mg = N(nt, "ShaderNodeMapping")
    mg.inputs["Scale"].default_value = (1 / radius,) * 3
    mg.inputs["Location"].default_value = tuple(-c / radius for c in center)
    L(nt, tc, "Object", mg, "Vector")
    sep = N(nt, "ShaderNodeSeparateXYZ")
    L(nt, mg, 0, sep, 0)
    # noise coordinates, offset by seed
    mn = N(nt, "ShaderNodeMapping")
    mn.inputs["Scale"].default_value = (1 / radius,) * 3
    mn.inputs["Location"].default_value = (seed * 3.1 - center[0] / radius, seed * 1.7 - center[1] / radius, seed * 2.3 - center[2] / radius)
    L(nt, tc, "Object", mn, "Vector")

    def noise_tex(scale, detail, rough, dist=0.0):
        nz = N(nt, "ShaderNodeTexNoise", noise_dimensions="3D")
        nz.inputs["Scale"].default_value = scale
        nz.inputs["Detail"].default_value = detail
        nz.inputs["Roughness"].default_value = rough
        nz.inputs["Distortion"].default_value = dist
        L(nt, mn, 0, nz, "Vector")
        return nz

    n1 = noise_tex(1.25, 4.0, 0.55, 0.6)  # big swirls
    n2 = noise_tex(3.2, 3.0, 0.5, 0.4)  # finer swirls
    n3 = noise_tex(9.0, 2.0, 0.5)  # film texture
    w1 = math_node(nt, "SUBTRACT", (n1, "Fac"), 0.5)
    w1 = math_node(nt, "MULTIPLY", (w1, 0), 1.25)
    w2 = math_node(nt, "SUBTRACT", (n2, "Fac"), 0.5)
    w2 = math_node(nt, "MULTIPLY", (w2, 0), 0.45)
    yw = math_node(nt, "ADD", (sep, "Y"), (w1, 0))
    yw = math_node(nt, "ADD", (yw, 0), (w2, 0))
    # thickness in nm: thin at the top, thick at the bottom, plus drained bands
    t = math_node(nt, "MULTIPLY", (yw, 0), -300.0 * drain)
    t = math_node(nt, "ADD", (t, 0), 345.0)
    band = math_node(nt, "MULTIPLY", (yw, 0), 9.0)
    band = math_node(nt, "SINE", (band, 0))
    band = math_node(nt, "MULTIPLY", (band, 0), 60.0)
    t = math_node(nt, "ADD", (t, 0), (band, 0))
    fine = math_node(nt, "SUBTRACT", (n3, "Fac"), 0.5)
    fine = math_node(nt, "MULTIPLY", (fine, 0), 70.0)
    t = math_node(nt, "ADD", (t, 0), (fine, 0))
    # viewing angle shortens the optical path
    geo = N(nt, "ShaderNodeNewGeometry")
    dot = N(nt, "ShaderNodeVectorMath", operation="DOT_PRODUCT")
    L(nt, geo, "Normal", dot, 0)
    L(nt, geo, "Incoming", dot, 1)
    cosv = math_node(nt, "ABSOLUTE", (dot, "Value"))
    ang = math_node(nt, "MULTIPLY", (cosv, 0), 0.4)
    ang = math_node(nt, "ADD", (ang, 0), 0.6)
    t = math_node(nt, "MULTIPLY", (t, 0), (ang, 0))
    pos = math_node(nt, "DIVIDE", (t, 0), 880.0, clamp=True)
    ramp = N(nt, "ShaderNodeValToRGB")
    cr = ramp.color_ramp
    while len(cr.elements) < len(_RAMP):
        cr.elements.new(0.5)
    for el, (p, c) in zip(cr.elements, _RAMP):
        el.position = p
        el.color = c
    L(nt, pos, 0, ramp, "Fac")
    # film ripple
    bump = N(nt, "ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.035
    bump.inputs["Distance"].default_value = 0.02
    nb = N(nt, "ShaderNodeTexNoise", noise_dimensions="3D")
    nb.inputs["Scale"].default_value = 5.0
    nb.inputs["Detail"].default_value = 3.0
    L(nt, mn, 0, nb, "Vector")
    L(nt, nb, "Fac", bump, "Height")
    fr = N(nt, "ShaderNodeFresnel")
    fr.inputs["IOR"].default_value = 1.33
    L(nt, bump, "Normal", fr, "Normal")
    fac = math_node(nt, "MULTIPLY", (fr, 0), gain, clamp=True)
    fac = math_node(nt, "ADD", (fac, 0), 0.035, clamp=True)
    # colour fades to white at grazing angles
    wmix = math_node(nt, "MULTIPLY", (fr, 0), white, clamp=True)
    mixc = N(nt, "ShaderNodeMix", data_type="RGBA")
    L(nt, wmix, 0, mixc, "Factor")
    src, srco = ramp, "Color"
    if tint is not None:
        # a tinted film: the interference colours are pulled most of the way to one colour
        tm = N(nt, "ShaderNodeMix", data_type="RGBA")
        tm.inputs["Factor"].default_value = 0.75
        L(nt, ramp, "Color", tm, "A")
        tm.inputs["B"].default_value = (*tint, 1)
        src, srco = tm, "Result"
    if pale > 0:
        pm = N(nt, "ShaderNodeMix", data_type="RGBA")
        pm.inputs["Factor"].default_value = pale
        L(nt, src, srco, pm, "A")
        pm.inputs["B"].default_value = (0.78, 0.8, 0.82, 1)
        L(nt, pm, "Result", mixc, "A")
    else:
        L(nt, src, srco, mixc, "A")
    mixc.inputs["B"].default_value = (1, 1, 1, 1)
    gl = N(nt, "ShaderNodeBsdfGlossy")
    gl.inputs["Roughness"].default_value = 0.004
    L(nt, mixc, "Result", gl, "Color")
    L(nt, bump, "Normal", gl, "Normal")
    tr = N(nt, "ShaderNodeBsdfTransparent")
    mx = N(nt, "ShaderNodeMixShader")
    L(nt, fac, 0, mx, "Fac")
    L(nt, tr, 0, mx, 1)
    L(nt, gl, 0, mx, 2)
    L(nt, mx, 0, out, "Surface")
    return m


def make_border(name="border"):
    """Liquid meniscus (Plateau border): a thin bead of water."""
    m, nt = mat_new(name)
    out = N(nt, "ShaderNodeOutputMaterial")
    g = N(nt, "ShaderNodeBsdfGlass", distribution="MULTI_GGX")
    g.inputs["IOR"].default_value = 1.33
    g.inputs["Roughness"].default_value = 0.02
    g.inputs["Color"].default_value = (0.92, 0.97, 1.0, 1)
    em = N(nt, "ShaderNodeEmission")
    em.inputs["Color"].default_value = (0.7, 0.85, 0.95, 1)
    em.inputs["Strength"].default_value = 0.12
    ad = N(nt, "ShaderNodeAddShader")
    L(nt, g, 0, ad, 0)
    L(nt, em, 0, ad, 1)
    L(nt, ad, 0, out, "Surface")
    return m


# --------------------------------------------------------------- scene ----


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    global _RAMP
    _RAMP = None


def _panel(name, center, size, face_to, strength, windows=(3, 2), tint=(1, 1, 1), grad=(0.55, 0.5)):
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new()
    w, h = size[0] / 2, size[1] / 2
    vs = [bm.verts.new(p) for p in ((-w, -h, 0), (w, -h, 0), (w, h, 0), (-w, h, 0))]
    f = bm.faces.new(vs)
    for lp, uvv in zip(f.loops, ((0, 0), (1, 0), (1, 1), (0, 1))):
        lp[uv].uv = uvv
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    ob.location = center
    d = (Vector(face_to) - Vector(center)).normalized()
    ob.rotation_mode = "QUATERNION"
    ob.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(d)
    ob.visible_camera = False
    ob.visible_shadow = False
    mat, nt = mat_new(name)
    out = N(nt, "ShaderNodeOutputMaterial")
    em = N(nt, "ShaderNodeEmission")
    tc = N(nt, "ShaderNodeTexCoord")
    sep = N(nt, "ShaderNodeSeparateXYZ")
    L(nt, tc, "UV", sep, 0)
    mask = None
    for ax, cnt in (("X", windows[0]), ("Y", windows[1])):
        s = math_node(nt, "MULTIPLY", (sep, ax), float(cnt))
        fr = math_node(nt, "FRACT", (s, 0))
        a = math_node(nt, "GREATER_THAN", (fr, 0), 0.07)
        b = math_node(nt, "LESS_THAN", (fr, 0), 0.93)
        ab = math_node(nt, "MULTIPLY", (a, 0), (b, 0))
        mask = ab if mask is None else math_node(nt, "MULTIPLY", (mask, 0), (ab, 0))
    sky = math_node(nt, "MULTIPLY", (sep, "Y"), grad[1])
    sky = math_node(nt, "ADD", (sky, 0), grad[0])
    val = math_node(nt, "MULTIPLY", (mask, 0), (sky, 0))
    val = math_node(nt, "MULTIPLY", (val, 0), strength)
    L(nt, val, 0, em, "Strength")
    em.inputs["Color"].default_value = (*tint, 1)
    L(nt, em, 0, out, "Surface")
    me.materials.append(mat)
    return ob


def backdrop(refl=(0.50, 0.68, 0.74)):
    bm = bmesh.new()
    s = 40
    vs = [bm.verts.new(p) for p in ((-s, -s, 0), (s, -s, 0), (s, s, 0), (-s, s, 0))]
    bm.faces.new(vs)
    me = bpy.data.meshes.new("backdrop")
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new("backdrop", me)
    bpy.context.scene.collection.objects.link(ob)
    mat, nt = mat_new("backdrop")
    out = N(nt, "ShaderNodeOutputMaterial")
    tc = N(nt, "ShaderNodeTexCoord")
    mp = N(nt, "ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (0.22, 0.22, 0.22)
    L(nt, tc, "Object", mp, "Vector")
    nz = N(nt, "ShaderNodeTexNoise", noise_dimensions="3D")
    nz.inputs["Scale"].default_value = 1.1
    nz.inputs["Detail"].default_value = 2.0
    nz.inputs["Distortion"].default_value = 0.5
    L(nt, mp, 0, nz, "Vector")
    vl = N(nt, "ShaderNodeVectorMath", operation="LENGTH")
    L(nt, tc, "Object", vl, 0)
    rad = math_node(nt, "DIVIDE", (vl, "Value"), 14.0)
    rad = math_node(nt, "SUBTRACT", 1.0, (rad, 0), clamp=True)
    rad = math_node(nt, "MULTIPLY", (rad, 0), 0.7)
    mixf = math_node(nt, "MULTIPLY", (nz, "Fac"), 0.6)
    mixf = math_node(nt, "ADD", (mixf, 0), (rad, 0))
    ramp = N(nt, "ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.15
    ramp.color_ramp.elements[0].color = (0.002, 0.008, 0.012, 1)
    ramp.color_ramp.elements[1].position = 1.0
    ramp.color_ramp.elements[1].color = (0.035, 0.085, 0.10, 1)
    L(nt, mixf, 0, ramp, "Fac")
    bs = N(nt, "ShaderNodeBsdfDiffuse")
    L(nt, ramp, "Color", bs, "Color")
    em = N(nt, "ShaderNodeEmission")
    L(nt, ramp, "Color", em, "Color")
    em.inputs["Strength"].default_value = 0.35
    ad = N(nt, "ShaderNodeAddShader")
    L(nt, bs, 0, ad, 0)
    L(nt, em, 0, ad, 1)
    # what the camera sees is a dark deep-water teal; what reflections see is a
    # brighter pool of light (so rims and metal pick up a lit environment)
    lp = N(nt, "ShaderNodeLightPath")
    bright = N(nt, "ShaderNodeEmission")
    bright.inputs["Color"].default_value = (*refl, 1)
    bright.inputs["Strength"].default_value = 0.9
    mxc = N(nt, "ShaderNodeMixShader")
    L(nt, lp, "Is Camera Ray", mxc, "Fac")
    L(nt, bright, 0, mxc, 1)
    L(nt, ad, 0, mxc, 2)
    L(nt, mxc, 0, out, "Surface")
    me.materials.append(mat)
    return ob


def _caustic_panel(name, center, size, face_to, strength, tint, seed=0.0):
    """Soft surface-light panel with a caustic network (replaces the window panes)."""
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new()
    w, h = size[0] / 2, size[1] / 2
    vs = [bm.verts.new(p) for p in ((-w, -h, 0), (w, -h, 0), (w, h, 0), (-w, h, 0))]
    f = bm.faces.new(vs)
    for lp, uvv in zip(f.loops, ((0, 0), (1, 0), (1, 1), (0, 1))):
        lp[uv].uv = uvv
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    ob.location = center
    d = (Vector(face_to) - Vector(center)).normalized()
    ob.rotation_mode = "QUATERNION"
    ob.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(d)
    ob.visible_camera = False
    ob.visible_shadow = False
    mat, nt = mat_new(name)
    out = N(nt, "ShaderNodeOutputMaterial")
    em = N(nt, "ShaderNodeEmission")
    tc = N(nt, "ShaderNodeTexCoord")
    mp = N(nt, "ShaderNodeMapping")
    mp.inputs["Location"].default_value = (seed, seed * 0.7, 0)
    L(nt, tc, "UV", mp, "Vector")
    vo = N(nt, "ShaderNodeTexVoronoi", feature="DISTANCE_TO_EDGE")
    vo.inputs["Scale"].default_value = 3.2
    L(nt, mp, 0, vo, "Vector")
    nz = N(nt, "ShaderNodeTexNoise", noise_dimensions="3D")
    nz.inputs["Scale"].default_value = 1.6
    L(nt, mp, 0, nz, "Vector")
    ln = math_node(nt, "DIVIDE", (vo, "Distance"), 0.16)
    ln = math_node(nt, "SUBTRACT", 1.0, (ln, 0), clamp=True)
    ln = math_node(nt, "POWER", (ln, 0), 2.0)
    base = math_node(nt, "MULTIPLY", (nz, "Fac"), 0.55)
    base = math_node(nt, "ADD", (base, 0), 0.12)
    val = math_node(nt, "ADD", (ln, 0), (base, 0))
    # Round soft fade to nothing at the edge, so no rectangle shows in a reflection.
    uvc = N(nt, "ShaderNodeVectorMath", operation="SUBTRACT")
    L(nt, tc, "UV", uvc, 0)
    uvc.inputs[1].default_value = (0.5, 0.5, 0)
    ul = N(nt, "ShaderNodeVectorMath", operation="LENGTH")
    L(nt, uvc, 0, ul, 0)
    fade = math_node(nt, "MULTIPLY", (ul, "Value"), 2.0)
    fade = math_node(nt, "SUBTRACT", 1.0, (fade, 0), clamp=True)
    fade = math_node(nt, "POWER", (fade, 0), 1.6)
    val = math_node(nt, "MULTIPLY", (val, 0), (fade, 0))
    val = math_node(nt, "MULTIPLY", (val, 0), strength)
    L(nt, val, 0, em, "Strength")
    em.inputs["Color"].default_value = (*tint, 1)
    # transparent where the light fades out: the panel's dark parts must not hide the sky
    # (they showed up as dark rectangles inside the bubbles)
    tr = N(nt, "ShaderNodeBsdfTransparent")
    pm = N(nt, "ShaderNodeMixShader")
    cover = math_node(nt, "MULTIPLY", (fade, 0), 3.0, clamp=True)
    L(nt, cover, 0, pm, "Fac")
    L(nt, tr, 0, pm, 1)
    L(nt, em, 0, pm, 2)
    L(nt, pm, 0, out, "Surface")
    me.materials.append(mat)
    return ob


def setup_scene(center=(0, 0, 0), res=900, samples=96, transparent=False, px_per_unit=140.0, env=None, tilt_deg=8.0):
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    cy = sc.cycles
    cy.device = "CPU"
    cy.samples = samples
    cy.use_adaptive_sampling = True
    cy.adaptive_threshold = 0.02
    cy.use_denoising = True
    cy.denoiser = "OPENIMAGEDENOISE"
    cy.max_bounces = 24
    cy.transparent_max_bounces = 48
    cy.glossy_bounces = 10
    cy.diffuse_bounces = 2
    cy.transmission_bounces = 8
    cy.caustics_reflective = False
    cy.caustics_refractive = False
    cy.sample_clamp_indirect = 20.0
    sc.render.threads_mode = "FIXED"
    sc.render.threads = THREADS
    sc.render.resolution_x = res
    sc.render.resolution_y = res
    sc.render.resolution_percentage = 100
    sc.render.film_transparent = transparent
    sc.render.image_settings.file_format = "PNG"
    sc.render.image_settings.color_mode = "RGBA" if transparent else "RGB"
    sc.render.image_settings.color_depth = "8"
    sc.view_settings.view_transform = "AgX"
    sc.view_settings.look = "AgX - Base Contrast"
    sc.view_settings.exposure = 0.0
    w = bpy.data.worlds.new("w")
    sc.world = w
    try:
        w.use_nodes = True
    except Exception:
        pass
    bgn = [n for n in w.node_tree.nodes if n.type == "BACKGROUND"][0]
    wn = w.node_tree
    wtc = N(wn, "ShaderNodeTexCoord")
    wsep = N(wn, "ShaderNodeSeparateXYZ")
    L(wn, wtc, "Generated", wsep, 0)
    wz = math_node(wn, "MULTIPLY", (wsep, "Z"), 0.5)
    wz = math_node(wn, "ADD", (wz, 0), 0.5, clamp=True)
    wr = N(wn, "ShaderNodeValToRGB")
    cre = wr.color_ramp
    cre.elements[0].position = 0.0
    cre.elements[0].color = (0.012, 0.025, 0.03, 1)  # below: dark water
    cre.elements[1].position = 1.0
    cre.elements[1].color = (0.10, 0.13, 0.16, 1)  # above: dim ceiling
    e2 = cre.elements.new(0.5)
    e2.color = (0.55, 0.66, 0.72, 1)  # horizon: bright
    e3 = cre.elements.new(0.62)
    e3.color = (0.32, 0.40, 0.46, 1)
    L(wn, wz, 0, wr, "Fac")
    L(wn, wr, "Color", bgn, "Color")
    bgn.inputs["Strength"].default_value = 1.0
    cx, cy_ = center[0], center[1]
    refl = (0.50, 0.68, 0.74)
    if env is None:
        # big emissive windows: seen in reflections, never by the camera
        _panel("key-window", (cx - 4.5, cy_ + 4.0, 11.0), (9.0, 6.0), (cx, cy_, 0), 14.0, (3, 2), (1.0, 0.97, 0.92))
        _panel("fill-box", (cx + 6.5, cy_ - 2.5, 9.0), (6.0, 4.0), (cx, cy_, 0), 3.2, (1, 1), (0.82, 0.92, 1.0))
        _panel("rim-strip", (cx + 1.0, cy_ + 8.0, 4.5), (8.0, 1.6), (cx, cy_, 0), 9.0, (1, 1), (1.0, 1.0, 1.0))
        _panel("top-soft", (cx - 1.0, cy_ - 1.5, 12.5), (9.0, 6.0), (cx, cy_, 0), 3.5, (1, 1), (0.9, 0.95, 1.0), grad=(0.02, 1.0))
    else:
        # under water: soft surface light + caustic network, tinted by the backdrop
        t = env["tint"]
        lv = env["level"]
        m = max(max(t), 1e-3)
        tn = tuple(0.45 + 0.55 * c / m for c in t)  # normalised, never grey
        scale = 0.06 + 0.94 * lv + 0.3 * env.get("rim", 0.0) * (1.0 - lv)  # a cold floor of light in the deep
        for el in cre.elements:
            c = el.color
            el.color = (c[0] * tn[0] * scale + 0.001, c[1] * tn[1] * scale + 0.001, c[2] * tn[2] * scale + 0.002, 1)
        refl = tuple(0.12 + 0.55 * c * (0.1 + 0.9 * lv) for c in tn)
        _caustic_panel("surface-light", (cx - 2.0, cy_ + 2.5, 11.0), (11.0, 8.0), (cx, cy_, 0), 20.0 * scale, tn)
        _caustic_panel("surface-fill", (cx + 5.0, cy_ - 3.0, 9.0), (7.0, 5.0), (cx, cy_, 0), 7.0 * scale, tn, seed=3.0)
        rim = env.get("rim", 0.0) * (1.0 - lv * 0.8)
        if rim > 0:
            # dim, cold, round soft lights (no rectangles, no neon colours)
            _caustic_panel("rim-left", (cx - 6.0, cy_ + 2.0, 4.0), (6.0, 6.0), (cx, cy_, 0.5), 34.0 * rim, (0.5, 0.68, 0.95), seed=5.0)
            _caustic_panel("rim-right", (cx + 6.0, cy_ - 2.0, 4.0), (6.0, 6.0), (cx, cy_, 0.5), 22.0 * rim, (0.55, 0.68, 0.92), seed=8.0)
            _caustic_panel("rim-top", (cx, cy_ + 6.5, 4.5), (8.0, 5.0), (cx, cy_, 0.5), 14.0 * rim, (0.6, 0.72, 0.95), seed=11.0)
    bd = backdrop(refl)
    bd.location = (cx, cy_, -6.0)
    bd.visible_camera = not transparent
    tilt = math.radians(tilt_deg)
    cam = bpy.data.cameras.new("cam")
    cam.lens = 120.0
    cam.sensor_width = 36.0
    cam.sensor_fit = "HORIZONTAL"
    visible = res / px_per_unit
    cam_dist = visible * cam.lens / cam.sensor_width
    co = bpy.data.objects.new("cam", cam)
    sc.collection.objects.link(co)
    co.location = (cx, cy_ - cam_dist * math.sin(tilt), cam_dist * math.cos(tilt))
    co.rotation_euler = (tilt, 0, 0)
    cam.dof.use_dof = True
    cam.dof.focus_distance = cam_dist
    cam.dof.aperture_fstop = 8.0
    sc.camera = co
    return sc


def render(path, label=""):
    sc = bpy.context.scene
    sc.render.filepath = path
    t0 = time.time()
    bpy.ops.render.render(write_still=True)
    dt = time.time() - t0
    print("RENDERED %s %s in %.1fs" % (label, path, dt))
    return dt


# ------------------------------------------------------------- geometry ----


def new_obj(name, bm, mats=()):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    for m in mats:
        me.materials.append(m)
    return ob


def ico(r, subdiv):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=r)
    return bm


def slerp(a, b, t):
    a = a.normalized()
    b = b.normalized()
    om = math.acos(max(-1.0, min(1.0, a.dot(b))))
    if om < 1e-6:
        return a
    return (a * math.sin((1 - t) * om) + b * math.sin(t * om)) / math.sin(om)


def touch(par, ang_deg, r, k=1.0):
    """Place a bubble of radius r against `par` = (centre, radius) at the 120-degree spacing."""
    pc, pr = par
    d = k * math.sqrt(pr * pr + r * r - pr * r)
    a = math.radians(ang_deg)
    return (Vector(pc) + Vector((math.cos(a), math.sin(a), 0)) * d, r)


def band_deform(normal, w, depth):
    n = Vector(normal).normalized()

    def f(p):
        d = p.dot(n)
        q = p - n * d
        return n * d + q * (1.0 - depth * math.exp(-((d / w) ** 2)))

    return f


def cup_deform(direction, radius, depth, rb=1.0):
    u = Vector(direction).normalized()

    def f(p):
        pn = p.normalized()
        phi = math.acos(max(-1.0, min(1.0, pn.dot(u))))
        g = math.exp(-((phi * rb / radius) ** 2))
        return p - pn * (depth * g)

    return f


def compose(*fs):
    def f(p):
        for g in fs:
            if g:
                p = g(p)
        return p

    return f


def build_cluster(specs, name="cl", seed=1.0, border_r=0.012):
    """specs: list of dict(c=Vector, r=float, deform=fn|None, holes=[(dir, ang_rad)], seed=float).

    Each bubble is a hollow sphere. Touching bubbles are cut by the plane of
    their circle of intersection and share one wall (flat for equal radii, bulged
    into the larger bubble otherwise) with a liquid border around it.
    """
    border = make_border()
    n = len(specs)
    for s in specs:
        s["c"] = Vector(s["c"])
    nb = {i: [] for i in range(n)}
    walls = []
    for i in range(n):
        for j in range(i + 1, n):
            ci, cj = specs[i]["c"], specs[j]["c"]
            ri, rj = specs[i]["r"], specs[j]["r"]
            d = (cj - ci).length
            if d < ri + rj - 1e-4 and d > abs(ri - rj) + 1e-4:
                u = (cj - ci) / d
                xi = (d * d + ri * ri - rj * rj) / (2 * d)
                a = math.sqrt(max(ri * ri - xi * xi, 1e-6))
                P = ci + u * xi
                nb[i].append((j, P, u, +1))
                nb[j].append((i, P, u, -1))
                walls.append((i, j, P, u, a))
    objs = []
    for i, s in enumerate(specs):
        r = s["r"]
        c = s["c"]
        bm = ico(r, 6 if r > 0.4 else (5 if r > 0.2 else 4))
        sd = s.get("seed", seed + i * 1.37)
        for v in bm.verts:
            p = v.co.copy()
            p *= 1.0 + 0.0065 * noise.noise(p * 1.1 / r + Vector((sd, sd * 0.7, sd * 1.3)))
            if s.get("deform"):
                p = s["deform"](p)
            v.co = p + c
        for (j, P, u, sign) in nb[i]:
            geom = list(bm.verts) + list(bm.edges) + list(bm.faces)
            if sign > 0:
                bmesh.ops.bisect_plane(bm, geom=geom, dist=1e-5, plane_co=P, plane_no=u, clear_outer=True)
            else:
                bmesh.ops.bisect_plane(bm, geom=geom, dist=1e-5, plane_co=P, plane_no=u, clear_inner=True)
        key = lambda v: (round(v.co.x, 4), round(v.co.y, 4), round(v.co.z, 4))
        before = {frozenset((key(e.verts[0]), key(e.verts[1]))) for e in bm.edges if e.is_boundary}
        hn = s.get("hole_noise", 0.0)
        for (hd, ang) in s.get("holes", []):
            hd = Vector(hd).normalized()
            kill = []
            for f in bm.faces:
                fc = f.calc_center_median()
                dirn = (fc - c).normalized()
                wob = hn * noise.noise(dirn * 3.0 + Vector((sd, 0, 0)))
                if dirn.dot(hd) > math.cos(ang + wob):
                    kill.append(f)
            bmesh.ops.delete(bm, geom=kill, context="FACES")
        loose = [v for v in bm.verts if not v.link_faces]
        bmesh.ops.delete(bm, geom=loose, context="VERTS")
        if s.get("rim_bead"):
            # retracting rim: a bead of liquid along the new boundary
            cu = bpy.data.curves.new("rim", "CURVE")
            cu.dimensions = "3D"
            cu.bevel_depth = s["rim_bead"]
            cu.bevel_resolution = 2
            cu.use_fill_caps = True
            for e in bm.edges:
                if e.is_boundary and frozenset((key(e.verts[0]), key(e.verts[1]))) not in before:
                    sp = cu.splines.new("POLY")
                    sp.points.add(1)
                    for kk, v in enumerate(e.verts):
                        sp.points[kk].co = (v.co.x, v.co.y, v.co.z, 1.0)
            cu.materials.append(border)
            ro = bpy.data.objects.new("%s-rim%d" % (name, i), cu)
            bpy.context.scene.collection.objects.link(ro)
            ro.visible_shadow = False
            objs.append(ro)
        for f in bm.faces:
            f.smooth = True
        fk = dict(gain=3.0)
        fk.update(s.get("film", {}))
        mat = make_film("film%d" % i, c, r, sd, **fk)
        ob = new_obj("%s-bubble%d" % (name, i), bm, [mat])
        ob.visible_shadow = False
        objs.append(ob)
    wobjs = []
    for (i, j, P, u, a) in walls:
        ri, rj = specs[i]["r"], specs[j]["r"]
        big, small = (i, j) if ri >= rj else (j, i)
        toward_big = (specs[big]["c"] - specs[small]["c"]).normalized()
        if abs(ri - rj) > 1e-3:
            Rw = ri * rj / abs(ri - rj)
            sag = Rw - math.sqrt(max(Rw * Rw - a * a, 0))
        else:
            sag = 0.0
        t1 = u.cross(Vector((0, 0, 1)))
        if t1.length < 1e-3:
            t1 = u.cross(Vector((0, 1, 0)))
        t1.normalize()
        t2 = u.cross(t1).normalized()
        bm = bmesh.new()
        rings, segs = 22, 96
        grid = []
        cv = bm.verts.new(P + toward_big * sag)
        for ri_ in range(1, rings + 1):
            rho = a * ri_ / rings
            row = []
            for sg in range(segs):
                th = 2 * math.pi * sg / segs
                off = toward_big * (sag * (1 - (rho / a) ** 2))
                row.append(bm.verts.new(P + t1 * (rho * math.cos(th)) + t2 * (rho * math.sin(th)) + off))
            grid.append(row)
        for sg in range(segs):
            bm.faces.new((cv, grid[0][sg], grid[0][(sg + 1) % segs]))
        for ri_ in range(rings - 1):
            for sg in range(segs):
                bm.faces.new((grid[ri_][sg], grid[ri_ + 1][sg], grid[ri_ + 1][(sg + 1) % segs], grid[ri_][(sg + 1) % segs]))
        kill = []
        for f in bm.faces:
            fc = f.calc_center_median()
            for k in range(n):
                if k in (i, j):
                    continue
                if (fc - specs[k]["c"]).length < specs[k]["r"] * 0.985:
                    kill.append(f)
                    break
        bmesh.ops.delete(bm, geom=kill, context="FACES")
        loose = [v for v in bm.verts if not v.link_faces]
        bmesh.ops.delete(bm, geom=loose, context="VERTS")
        for f in bm.faces:
            f.smooth = True
        mat = make_film("wall", P, ri, specs[i].get("seed", 0) + 5.0, drain=0.8, gain=2.4)
        ob = new_obj("%s-wall%d-%d" % (name, i, j), bm, [mat])
        ob.visible_shadow = False
        wobjs.append(ob)
        pts = []
        segs_list = []
        M = 160
        for sg in range(M + 1):
            th = 2 * math.pi * sg / M
            p = P + t1 * (a * math.cos(th)) + t2 * (a * math.sin(th))
            inside = any((p - specs[k]["c"]).length < specs[k]["r"] * 0.97 for k in range(n) if k not in (i, j))
            if inside:
                if len(pts) > 1:
                    segs_list.append(pts)
                pts = []
            else:
                pts.append(p)
        if len(pts) > 1:
            segs_list.append(pts)
        if segs_list:
            cu = bpy.data.curves.new("border", "CURVE")
            cu.dimensions = "3D"
            cu.bevel_depth = border_r
            cu.bevel_resolution = 3
            cu.use_fill_caps = True
            for sl in segs_list:
                sp = cu.splines.new("POLY")
                sp.points.add(len(sl) - 1)
                for k, p in enumerate(sl):
                    sp.points[k].co = (p.x, p.y, p.z, 1.0)
            cu.materials.append(border)
            bo = bpy.data.objects.new("%s-border%d-%d" % (name, i, j), cu)
            bpy.context.scene.collection.objects.link(bo)
            bo.visible_shadow = False
            wobjs.append(bo)
    return {"bubbles": objs, "walls": wobjs, "walldata": walls}


def film_disc(specs, center, normal, radius, inside=0, name="disc", seed=3.0, bead=0.012, rings=22, segs=96):
    """A flat film stretched across a frame (e.g. a wand ring), clipped to bubble `inside`'s
    interior and cut away where it would run into the other bubbles."""
    P = Vector(center)
    u = Vector(normal).normalized()
    t1 = u.cross(Vector((0, 0, 1)))
    if t1.length < 1e-3:
        t1 = u.cross(Vector((0, 1, 0)))
    t1.normalize()
    t2 = u.cross(t1).normalized()
    bm = bmesh.new()
    cv = bm.verts.new(P)
    grid = []
    for ri_ in range(1, rings + 1):
        rho = radius * ri_ / rings
        grid.append([bm.verts.new(P + t1 * (rho * math.cos(2 * math.pi * s / segs)) + t2 * (rho * math.sin(2 * math.pi * s / segs))) for s in range(segs)])
    for s in range(segs):
        bm.faces.new((cv, grid[0][s], grid[0][(s + 1) % segs]))
    for r_ in range(rings - 1):
        for s in range(segs):
            bm.faces.new((grid[r_][s], grid[r_ + 1][s], grid[r_ + 1][(s + 1) % segs], grid[r_][(s + 1) % segs]))
    kill = []
    for f in bm.faces:
        fc = f.calc_center_median()
        if any((fc - sp["c"]).length < sp["r"] * 0.985 for k, sp in enumerate(specs) if k != inside):
            kill.append(f)
    bmesh.ops.delete(bm, geom=kill, context="FACES")
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
    for f in bm.faces:
        f.smooth = True
    mat = make_film("disc", P, specs[inside]["r"], seed, drain=0.8, gain=2.4)
    ob = new_obj(name, bm, [mat])
    ob.visible_shadow = False
    return ob


def cluster_center(specs):
    xs = [(s["c"].x - s["r"], s["c"].x + s["r"]) for s in specs]
    ys = [(s["c"].y - s["r"], s["c"].y + s["r"]) for s in specs]
    return ((min(a for a, b in xs) + max(b for a, b in xs)) / 2, (min(a for a, b in ys) + max(b for a, b in ys)) / 2, 0)
