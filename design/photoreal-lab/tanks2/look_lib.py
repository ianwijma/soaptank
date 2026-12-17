"""Round 2 bubble looks: physically based soap-film bubbles over the real background.

Concept art only (Blender 5, Cycles CPU). Three looks:
  L1 "Soap film"       air|soap|air: a hair-thin film, interference colours, straight transmission
  L2 "Air under water" air bubble in water (relative IOR 0.752): total internal reflection rim,
                       the background seen through a diverging air lens, almost no colour
  L3 "Blend"           L2's air lens with a thin interference layer on its surface
Shared walls between two bubbles are always a soap film in air (L1 physics): in L2/L3 the
wall separates two air pockets.

The ground is the real background picture, an emitting plane below the tank, mapped so it
shows at the scale of the game screen (3 px per game unit) right under the tank. So the
bubbles refract and reflect the real background. Camera: top-down, long lens, slight DOF.
Light: one round soft key light (no window panes) and a Snell-window sky (water surface).
"""
import math
import os
import time

import bmesh
import bpy
from mathutils import Matrix, Vector, noise

HERE = os.path.dirname(os.path.abspath(__file__))
THREADS = 14
U = 0.05  # Blender units per game unit
SCREEN_PPGU = 3.0  # screen px per game unit (make_screens.py canvas, 1650x1350)
CAM_H = 40.0  # camera height above the tank plane
GROUND_D = 3.0  # depth of the ground below the tank plane
LOOKS = ("L1", "L2", "L3")
COOL = (0.80, 0.90, 1.0)  # player dye (cool blue)
WARM = (1.0, 0.82, 0.88)  # enemy dye (warm pink)


# ----------------------------------------------------------------- nodes ----


def N(nt, idname, loc=(0, 0), **props):
    n = nt.nodes.new(idname)
    n.location = loc
    for k, v in props.items():
        setattr(n, k, v)
    return n


def L(nt, a, ao, b, bi):
    nt.links.new(a.outputs[ao], b.inputs[bi])


def mnode(nt, op, a=None, b=None, clamp=False):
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


# ------------------------------------------------------- film thickness ----


def thickness(nt, seed, kind="bubble", drain=1.0):
    """Film thickness in nm from the object-local position (object origin = bubble centre,
    scaled so the radius is 1). Gravity is -Z: the film drains to a black top, thick bands
    swirl round it, marginal regeneration breaks the bands into cells near the rim."""
    tc = N(nt, "ShaderNodeTexCoord")
    sep = N(nt, "ShaderNodeSeparateXYZ")
    L(nt, tc, "Object", sep, 0)
    mp = N(nt, "ShaderNodeMapping")
    mp.inputs["Location"].default_value = (seed * 3.1, seed * 1.7, seed * 2.3)
    L(nt, tc, "Object", mp, "Vector")

    def nz(scale, detail, rough, dist):
        n = N(nt, "ShaderNodeTexNoise", noise_dimensions="3D")
        n.inputs["Scale"].default_value = scale
        n.inputs["Detail"].default_value = detail
        n.inputs["Roughness"].default_value = rough
        n.inputs["Distortion"].default_value = dist
        L(nt, mp, 0, n, "Vector")
        return n

    big = nz(0.9, 3.0, 0.5, 1.6)  # slow swirls
    mid = nz(2.6, 4.0, 0.55, 2.2)  # flowing bands
    fine = nz(11.0, 3.0, 0.6, 0.8)  # little cells
    w1 = mnode(nt, "SUBTRACT", (big, "Fac"), 0.5)
    w2 = mnode(nt, "SUBTRACT", (mid, "Fac"), 0.5)
    w3 = mnode(nt, "SUBTRACT", (fine, "Fac"), 0.5)
    # warped height: bands follow z but wander
    zw = mnode(nt, "ADD", (sep, "Z"), (mnode(nt, "MULTIPLY", (w1, 0), 0.55), 0))
    zw = mnode(nt, "ADD", (zw, 0), (mnode(nt, "MULTIPLY", (w2, 0), 0.22), 0))
    if kind == "wall":
        # a drained shared wall: thin, first-order greys and straw, few bands
        t = mnode(nt, "MULTIPLY", (zw, 0), -90.0)
        t = mnode(nt, "ADD", (t, 0), 150.0)
    else:
        # top (z=1): ~15 nm black film; equator ~ 520 nm; bottom thicker still
        dz = mnode(nt, "SUBTRACT", 1.0, (zw, 0))
        t = mnode(nt, "POWER", (mnode(nt, "MAXIMUM", (dz, 0), 0.0), 0), 0.9)
        t = mnode(nt, "MULTIPLY", (t, 0), 900.0 * drain)
        t = mnode(nt, "ADD", (t, 0), 12.0)
    t = mnode(nt, "ADD", (t, 0), (mnode(nt, "MULTIPLY", (w3, 0), 45.0), 0))
    t = mnode(nt, "MAXIMUM", (t, 0), 5.0)
    return t


# ------------------------------------------------------------ materials ----


def film_material(name, look, seed, tint=None, kind="bubble", drain=1.0):
    """The surface of one bubble (kind 'bubble') or of a shared wall (kind 'wall')."""
    m, nt = mat_new(name)
    out = N(nt, "ShaderNodeOutputMaterial")
    t = thickness(nt, seed, kind, drain)
    col, spec = (1.0, 1.0, 1.0), (1.0, 1.0, 1.0)
    if tint is not None:
        # dye in the film (decision 177): it shows in what the film reflects - the rim and the
        # colour bands - and only a little as a cast on what is seen through it
        col = tuple(1.0 - (1.0 - c) * 0.35 for c in tint)
        spec = tuple(max(0.0, 1.0 - (1.0 - c) * 4.2) for c in tint)

    def principled(ior, film_ior, level, rough):
        p = N(nt, "ShaderNodeBsdfPrincipled")
        p.inputs["Roughness"].default_value = rough
        p.inputs["Transmission Weight"].default_value = 1.0
        p.inputs["Specular IOR Level"].default_value = level
        p.inputs["Base Color"].default_value = (*col, 1)
        p.inputs["Specular Tint"].default_value = (*spec, 1)
        p.inputs["IOR"].default_value = ior
        if film_ior:
            p.inputs["Thin Film IOR"].default_value = film_ior
            L(nt, t, 0, p, "Thin Film Thickness")
        return p

    # air | soap film | air: the exact two-beam film, light goes straight through
    # (reflectance lifted over the plain physics: photos of bubbles are taken against dark
    # grounds, the game's ground is mid-grey, the bands must still show)
    flat = principled(1.0, 1.33, 1.35, 0.0)

    def dyed_rim(sh):
        """Where the film is seen edge-on it is optically thickest, and the dye shows most:
        a tinted reflection that grows toward the rim (decision 177: colour in the rim)."""
        if tint is None or kind != "bubble":
            return sh
        lw = N(nt, "ShaderNodeLayerWeight")
        lw.inputs["Blend"].default_value = 0.5
        f = mnode(nt, "POWER", (lw, "Facing"), 1.8)
        f = mnode(nt, "MULTIPLY", (f, 0), 0.9, clamp=True)
        g = N(nt, "ShaderNodeBsdfGlossy")
        g.inputs["Roughness"].default_value = 0.12
        boost = 1.45 if tint[0] > tint[2] else 1.0  # warm pink reads darker than blue on the reef: lift it
        g.inputs["Color"].default_value = (*tuple(min(1.0, max(0.0, 1.0 - (1.0 - c) * 3.6)) * boost for c in tint), 1)
        mx_ = N(nt, "ShaderNodeMixShader")
        L(nt, f, 0, mx_, "Fac")
        L(nt, sh, 0, mx_, 1)
        L(nt, g, 0, mx_, 2)
        return mx_

    if look == "L1" or kind == "wall":
        L(nt, dyed_rim(flat), 0, out, "Surface")
        return m
    # L2: air pocket in water, relative IOR 1/1.33 (total internal reflection rim);
    # L3: the same with a surfactant-rich skin a little denser than the water (film colours).
    # A touch of roughness: the water's micro-turbulence keeps the critical-angle edge soft.
    lens = principled(1.0 / 1.33, 1.40 if look == "L3" else 0.0, 0.5, 0.06)
    # Reflection depth: only the first surface a ray meets acts as the air lens and mirror.
    # Behind it the film is let through flat. This keeps crowded junctions from turning into
    # a chrome blob, and removes the thin bright ring just inside the critical angle (rays that
    # creep round the inside of the surface).
    lp = N(nt, "ShaderNodeLightPath")
    dsum = mnode(nt, "ADD", (lp, "Transmission Depth"), (lp, "Glossy Depth"))
    deep = mnode(nt, "GREATER_THAN", (dsum, 0), 0.5)
    mx = N(nt, "ShaderNodeMixShader")
    L(nt, deep, 0, mx, "Fac")
    L(nt, lens, 0, mx, 1)
    L(nt, flat, 0, mx, 2)
    L(nt, dyed_rim(mx), 0, out, "Surface")
    return m


def water_material(name="meniscus", tint=None):
    """Plateau border / meniscus: a thin bead of (dyed) soapy water."""
    m, nt = mat_new(name)
    out = N(nt, "ShaderNodeOutputMaterial")
    g = N(nt, "ShaderNodeBsdfGlass", distribution="MULTI_GGX")
    g.inputs["IOR"].default_value = 1.33
    g.inputs["Roughness"].default_value = 0.0
    col = (0.97, 0.99, 1.0) if tint is None else tuple(0.25 + 0.75 * c for c in tint)
    g.inputs["Color"].default_value = (*col, 1)
    L(nt, g, 0, out, "Surface")
    return m


def ground_material(img_path, cx, cy, img_w, img_h, k):
    """Emitting plane that shows the background picture at the screen scale (k = parallax)."""
    m, nt = mat_new("ground")
    out = N(nt, "ShaderNodeOutputMaterial")
    tc = N(nt, "ShaderNodeTexCoord")
    sep = N(nt, "ShaderNodeSeparateXYZ")
    L(nt, tc, "Object", sep, 0)
    px = U / SCREEN_PPGU * k  # world size of one picture pixel on the ground
    u = mnode(nt, "MULTIPLY", (sep, "X"), 1.0 / (img_w * px))
    u = mnode(nt, "ADD", (u, 0), cx / img_w)
    v = mnode(nt, "MULTIPLY", (sep, "Y"), 1.0 / (img_h * px))
    v = mnode(nt, "ADD", (v, 0), 1.0 - cy / img_h)
    cmb = N(nt, "ShaderNodeCombineXYZ")
    L(nt, u, 0, cmb, "X")
    L(nt, v, 0, cmb, "Y")
    im = N(nt, "ShaderNodeTexImage", extension="MIRROR", interpolation="Cubic")
    im.image = bpy.data.images.load(img_path, check_existing=True)
    L(nt, cmb, 0, im, "Vector")
    # far away the ground is lost in the water haze (what grazing reflections see)
    vl = N(nt, "ShaderNodeVectorMath", operation="LENGTH")
    L(nt, tc, "Object", vl, 0)
    f = mnode(nt, "SUBTRACT", (vl, "Value"), 9.0)
    f = mnode(nt, "DIVIDE", (f, 0), 25.0, clamp=True)
    # the haze is lit from the light's side: brighter that way, dim elsewhere (what the total
    # internal reflection rim sees near the critical angle, so the rim varies round the bubble)
    kd = Vector((-6.0, 7.0, 0.0)).normalized()
    nrm = N(nt, "ShaderNodeVectorMath", operation="NORMALIZE")
    L(nt, tc, "Object", nrm, 0)
    dt = N(nt, "ShaderNodeVectorMath", operation="DOT_PRODUCT")
    L(nt, nrm, 0, dt, 0)
    dt.inputs[1].default_value = (kd.x, kd.y, 0.0)
    az = mnode(nt, "MAXIMUM", (dt, "Value"), 0.0)
    az = mnode(nt, "POWER", (az, 0), 2.0)
    az = mnode(nt, "MULTIPLY", (az, 0), 1.2)
    az = mnode(nt, "ADD", (az, 0), 0.12)
    hz = N(nt, "ShaderNodeVectorMath", operation="SCALE")
    hz.inputs[0].default_value = HAZE[0]
    L(nt, az, 0, hz, "Scale")
    mix = N(nt, "ShaderNodeMix", data_type="RGBA")
    L(nt, f, 0, mix, "Factor")
    L(nt, im, "Color", mix, "A")
    L(nt, hz, 0, mix, "B")
    em = N(nt, "ShaderNodeEmission")
    em.inputs["Strength"].default_value = 1.0
    L(nt, mix, "Result", em, "Color")
    L(nt, em, 0, out, "Surface")
    return m


HAZE = [(0.1, 0.15, 0.15)]


def image_mean(path):
    """Linear mean colour of a picture."""
    import numpy as np

    im = bpy.data.images.load(path, check_existing=True)
    px = np.empty(len(im.pixels), dtype=np.float32)
    im.pixels.foreach_get(px)
    return tuple(float(x) for x in px.reshape(-1, 4)[:, :3].mean(axis=0))


# ----------------------------------------------------------------- scene ----


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def surface_light(name, pos, w, h, strength, color, seed, face_to=(0, 0, 0)):
    """An emitting plane with a soft, irregular blob of light (light through a rippled water
    surface). Only reflections and lighting see it, never the camera."""
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new()
    vs = [bm.verts.new(p) for p in ((-w / 2, -h / 2, 0), (w / 2, -h / 2, 0), (w / 2, h / 2, 0), (-w / 2, h / 2, 0))]
    f = bm.faces.new(vs)
    for lp, q in zip(f.loops, ((0, 0), (1, 0), (1, 1), (0, 1))):
        lp[uv].uv = q
    ob = new_obj(name, bm)
    ob.location = pos
    ob.rotation_mode = "QUATERNION"
    ob.rotation_quaternion = Vector((0, 0, 1)).rotation_difference((Vector(face_to) - Vector(pos)).normalized())
    ob.visible_camera = False
    m, nt = mat_new(name)
    out = N(nt, "ShaderNodeOutputMaterial")
    tc = N(nt, "ShaderNodeTexCoord")
    mp = N(nt, "ShaderNodeMapping")
    mp.inputs["Location"].default_value = (seed, seed * 0.37, seed * 0.11)
    L(nt, tc, "UV", mp, "Vector")
    nz = N(nt, "ShaderNodeTexNoise", noise_dimensions="3D")
    nz.inputs["Scale"].default_value = 2.2
    nz.inputs["Detail"].default_value = 3.0
    nz.inputs["Distortion"].default_value = 0.8
    L(nt, mp, 0, nz, "Vector")
    # uv warped by the noise, then a soft round falloff
    off = N(nt, "ShaderNodeVectorMath", operation="SUBTRACT")
    L(nt, nz, "Color", off, 0)
    off.inputs[1].default_value = (0.5, 0.5, 0.5)
    offs = N(nt, "ShaderNodeVectorMath", operation="SCALE")
    L(nt, off, 0, offs, 0)
    offs.inputs["Scale"].default_value = 0.45
    uvw = N(nt, "ShaderNodeVectorMath", operation="ADD")
    L(nt, tc, "UV", uvw, 0)
    L(nt, offs, 0, uvw, 1)
    c = N(nt, "ShaderNodeVectorMath", operation="SUBTRACT")
    L(nt, uvw, 0, c, 0)
    c.inputs[1].default_value = (0.5, 0.5, 0.0)
    sepc = N(nt, "ShaderNodeSeparateXYZ")
    L(nt, c, 0, sepc, 0)
    cmb = N(nt, "ShaderNodeCombineXYZ")
    L(nt, sepc, "X", cmb, "X")
    L(nt, sepc, "Y", cmb, "Y")
    ln = N(nt, "ShaderNodeVectorMath", operation="LENGTH")
    L(nt, cmb, 0, ln, 0)
    d = mnode(nt, "MULTIPLY", (ln, "Value"), 2.4)
    blob = mnode(nt, "SUBTRACT", 1.0, (d, 0), clamp=True)
    blob = mnode(nt, "POWER", (blob, 0), 0.8)
    # caustic ripple inside the shape
    vo = N(nt, "ShaderNodeTexVoronoi", feature="SMOOTH_F1")
    vo.inputs["Scale"].default_value = 5.0
    L(nt, mp, 0, vo, "Vector")
    rip = mnode(nt, "MULTIPLY", (vo, "Distance"), 0.9)
    rip = mnode(nt, "ADD", (rip, 0), 0.55)
    val = mnode(nt, "MULTIPLY", (blob, 0), (rip, 0))
    em = N(nt, "ShaderNodeEmission")
    em.inputs["Color"].default_value = (*color, 1)
    L(nt, mnode(nt, "MULTIPLY", (val, 0), strength), 0, em, "Strength")
    tr = N(nt, "ShaderNodeBsdfTransparent")
    mx = N(nt, "ShaderNodeMixShader")
    L(nt, mnode(nt, "MULTIPLY", (blob, 0), 8.0, clamp=True), 0, mx, "Fac")
    L(nt, tr, 0, mx, 1)
    L(nt, em, 0, mx, 2)
    L(nt, mx, 0, out, "Surface")
    ob.data.materials.append(m)
    return ob


def add_point(name, loc, color, power, radius=0.06):
    ld = bpy.data.lights.new(name, "POINT")
    ld.energy = power
    ld.color = color
    ld.shadow_soft_size = radius
    lo = bpy.data.objects.new(name, ld)
    bpy.context.scene.collection.objects.link(lo)
    lo.location = loc
    return lo


def dark_extras(k, seed=7):
    """Deep water: a dim, cold light from far above, and a faint bioluminescent scatter low
    down (broad soft glows, not points: points showed as white specks round the rims)."""
    surface_light("cold-top", Vector((0.5, 1.0, 14.0)), 14.0, 12.0, 9.0 * k, (0.45, 0.66, 1.0), 9.0)
    for i, (p, s) in enumerate((((-7.0, -3.0, -1.5), 6.0), ((6.5, 4.0, -1.0), 5.0), ((2.0, -8.0, -2.0), 6.5))):
        surface_light("biolum%d" % i, Vector(p), s, s, 0.45 * k, (0.2, 0.85, 0.75), 20.0 + 7 * i)


def setup_scene(ground_img, cx, cy, img_w, img_h, res, ppu, level=1.0, sky=(0.6, 0.8, 0.9), deep=(0.02, 0.06, 0.07), samples=128, transparent=False, fstop=5.6, res_y=None):
    """ppu = render px per Blender unit at the tank plane; (cx, cy) = screen px of the tank centre."""
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    cy_ = sc.cycles
    cy_.device = "CPU"
    cy_.samples = samples
    cy_.use_adaptive_sampling = True
    cy_.adaptive_threshold = 0.015
    cy_.use_denoising = True
    cy_.denoiser = "OPENIMAGEDENOISE"
    cy_.max_bounces = 32
    cy_.transparent_max_bounces = 32
    cy_.glossy_bounces = 16
    cy_.transmission_bounces = 24
    cy_.diffuse_bounces = 2
    cy_.caustics_reflective = False
    cy_.caustics_refractive = False
    cy_.sample_clamp_indirect = 12.0
    sc.render.threads_mode = "FIXED"
    sc.render.threads = THREADS
    sc.render.resolution_x = res
    sc.render.resolution_y = res_y or res
    sc.render.resolution_percentage = 100
    sc.render.film_transparent = transparent
    sc.render.image_settings.file_format = "PNG"
    sc.render.image_settings.color_mode = "RGBA" if transparent else "RGB"
    sc.render.image_settings.color_depth = "8"
    # Standard view: the emitting ground then shows the background picture unchanged
    sc.view_settings.view_transform = "Standard"
    sc.view_settings.look = "None"
    # world: under water the sky is a bright Snell window overhead, dark water all round
    w = bpy.data.worlds.new("w")
    sc.world = w
    try:
        w.use_nodes = True
    except Exception:
        pass
    wn = w.node_tree
    bg = [n for n in wn.nodes if n.type == "BACKGROUND"][0]
    tc = N(wn, "ShaderNodeTexCoord")
    sep = N(wn, "ShaderNodeSeparateXYZ")
    L(wn, tc, "Generated", sep, 0)
    ramp = N(wn, "ShaderNodeValToRGB")
    cr = ramp.color_ramp
    lv = 0.3 + 0.7 * level  # deep water still has a lamp of light from above
    mean = image_mean(ground_img)
    mx = max(mean) + 1e-4
    hue = tuple(0.35 + 0.65 * c / mx for c in mean)  # the water's colour, normalised
    haze = tuple(c * (1.0 + 0.6 * level) * 1.4 for c in mean)
    HAZE[0] = haze
    cr.interpolation = "B_SPLINE"
    cr.elements[0].position = 0.0
    cr.elements[0].color = (*(c * 0.5 for c in haze), 1)
    cr.elements[1].position = 1.0
    cr.elements[1].color = (*(c * 1.25 * lv for c in sky), 1)
    # monotonic: dim at the horizon, brighter up to the Snell window and the zenith. So a total
    # internal reflection rim (which sees ever higher sky toward the edge) fades in softly from
    # the edge instead of showing a bright ring at the critical angle.
    e = cr.elements.new(0.5)
    e.color = (*(c * 0.4 for c in haze), 1)
    e = cr.elements.new(0.72)
    e.color = (*(c * 0.28 * lv for c in sky), 1)
    zz = mnode(wn, "MULTIPLY", (sep, "Z"), 0.5)
    zz = mnode(wn, "ADD", (zz, 0), 0.5)
    L(wn, zz, 0, ramp, "Fac")
    # the water is brighter toward the light: rims glow on that side and fade on the other
    kd = Vector((-6.0, 7.0, 0.0)).normalized()
    dt = N(wn, "ShaderNodeVectorMath", operation="DOT_PRODUCT")
    L(wn, tc, "Generated", dt, 0)
    dt.inputs[1].default_value = (kd.x, kd.y, 0.0)
    az = mnode(wn, "MAXIMUM", (dt, "Value"), 0.0)
    az = mnode(wn, "POWER", (az, 0), 1.5)
    az = mnode(wn, "MULTIPLY", (az, 0), 1.1)
    az = mnode(wn, "ADD", (az, 0), 0.22)
    up = mnode(wn, "MAXIMUM", (sep, "Z"), 0.0)
    up = mnode(wn, "POWER", (up, 0), 2.0)  # near the zenith all directions are alike
    inv = mnode(wn, "SUBTRACT", 1.0, (up, 0))
    fac = mnode(wn, "MULTIPLY", (az, 0), (inv, 0))
    fac = mnode(wn, "ADD", (fac, 0), (up, 0))
    cm = N(wn, "ShaderNodeVectorMath", operation="SCALE")
    L(wn, ramp, "Color", cm, 0)
    L(wn, fac, 0, cm, "Scale")
    L(wn, cm, 0, bg, "Color")
    bg.inputs["Strength"].default_value = 1.0
    # key: sunlight through the rippled surface, a soft, slightly distorted shape (no disc,
    # no window panes), up and to the left - the same light in every look
    surface_light("key", Vector((-6.0, 7.0, 16.0)), 4.2, 3.0, 420.0 * lv, (1.0, 0.97, 0.92), 1.0)
    # a weak, wide fill from the other side (water scatters light round)
    surface_light("fill", Vector((9.0, -6.0, 9.0)), 8.0, 5.5, 26.0 * lv, sky, 4.0)
    if level < 0.5:
        dark_extras(1.0 - level * 2.0)
    # camera: straight down, long lens
    cam = bpy.data.cameras.new("cam")
    cam.sensor_fit = "HORIZONTAL"
    cam.sensor_width = 36.0
    visible = res / ppu
    cam.lens = CAM_H * cam.sensor_width / visible
    co = bpy.data.objects.new("cam", cam)
    sc.collection.objects.link(co)
    co.location = (0, 0, CAM_H)
    sc.camera = co
    cam.dof.use_dof = True
    cam.dof.focus_distance = CAM_H - 0.4
    cam.dof.aperture_fstop = fstop
    cam.clip_end = 500
    # ground
    k = (CAM_H + GROUND_D) / CAM_H
    bm = bmesh.new()
    s = 120.0
    bm.faces.new([bm.verts.new(p) for p in ((-s, -s, 0), (s, -s, 0), (s, s, 0), (-s, s, 0))])
    me = bpy.data.meshes.new("ground")
    bm.to_mesh(me)
    bm.free()
    g = bpy.data.objects.new("ground", me)
    sc.collection.objects.link(g)
    g.location = (0, 0, -GROUND_D)
    me.materials.append(ground_material(ground_img, cx, cy, img_w, img_h, k))
    g.visible_camera = not transparent
    g.visible_shadow = False
    return sc


def render(path, label=""):
    sc = bpy.context.scene
    sc.render.filepath = path
    t0 = time.time()
    bpy.ops.render.render(write_still=True)
    print("RENDERED %s %s in %.1fs" % (label, path, time.time() - t0), flush=True)


# -------------------------------------------------------------- geometry ----


def new_obj(name, bm, mats=(), loc=(0, 0, 0)):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    ob.location = loc
    for m in mats:
        me.materials.append(m)
    ob.visible_shadow = False
    return ob


def wobble(p, r, sd):
    """Tiny irregularities: a bubble is never a perfect sphere."""
    q = p / r
    a = 1.0 + 0.010 * noise.noise(q * 0.9 + Vector((sd, sd * 0.7, sd * 1.3))) + 0.003 * noise.noise(q * 3.0 + Vector((sd * 2, 0, sd)))
    return p * a


def build_cluster(specs, look, name="cl", tint=None, border_r=0.0035, satellites=True, seed=1.0):
    """specs: list of dict(c=Vector, r=float, seed=float). Bubbles are cut by the plane of
    their circle of intersection and share one film wall (bulged into the bigger bubble);
    a thin wet meniscus runs round each wall in the soap-film look."""
    import random

    rnd = random.Random(int(seed * 1000))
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
            if abs(ri - rj) + 1e-4 < d < ri + rj - 1e-4:
                u = (cj - ci) / d
                xi = (d * d + ri * ri - rj * rj) / (2 * d)
                a = math.sqrt(max(ri * ri - xi * xi, 1e-8))
                P = ci + u * xi
                nb[i].append((j, P, u, +1))
                nb[j].append((i, P, u, -1))
                walls.append((i, j, P, u, a))
    wet = water_material("meniscus", tint)
    objs = []
    for i, s in enumerate(specs):
        r, c = s["r"], s["c"]
        sd = s.get("seed", seed + i * 1.37)
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=6 if r > 0.3 else 5, radius=r)
        for v in bm.verts:
            v.co = wobble(v.co.copy(), r, sd)
        for (j, P, u, sign) in nb[i]:
            geom = list(bm.verts) + list(bm.edges) + list(bm.faces)
            Pl = P - c
            if sign > 0:
                bmesh.ops.bisect_plane(bm, geom=geom, dist=1e-6, plane_co=Pl, plane_no=u, clear_outer=True)
            else:
                bmesh.ops.bisect_plane(bm, geom=geom, dist=1e-6, plane_co=Pl, plane_no=u, clear_inner=True)
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
        for f in bm.faces:
            f.smooth = True
        # object scaled so the shader sees a unit bubble: mesh in units of r
        for v in bm.verts:
            v.co = v.co / r
        mat = film_material("film-%s-%d" % (name, i), look, sd, tint, "bubble", s.get("drain", 1.0))
        ob = new_obj("%s-b%d" % (name, i), bm, [mat], c)
        ob.scale = (r, r, r)
        objs.append(ob)
    for (i, j, P, u, a) in walls:
        ri, rj = specs[i]["r"], specs[j]["r"]
        big, small = (i, j) if ri >= rj else (j, i)
        toward_big = (specs[big]["c"] - specs[small]["c"]).normalized()
        if abs(ri - rj) > 1e-4:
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
        rings, segs = 24, 96
        cv = bm.verts.new(toward_big * sag)
        grid = []
        for k_ in range(1, rings + 1):
            rho = a * k_ / rings
            off = toward_big * (sag * (1 - (rho / a) ** 2))
            grid.append([bm.verts.new(t1 * (rho * math.cos(2 * math.pi * q / segs)) + t2 * (rho * math.sin(2 * math.pi * q / segs)) + off) for q in range(segs)])
        for q in range(segs):
            bm.faces.new((cv, grid[0][q], grid[0][(q + 1) % segs]))
        for k_ in range(rings - 1):
            for q in range(segs):
                bm.faces.new((grid[k_][q], grid[k_ + 1][q], grid[k_ + 1][(q + 1) % segs], grid[k_][(q + 1) % segs]))
        kill = [f for f in bm.faces if any(((f.calc_center_median() + P) - specs[k]["c"]).length < specs[k]["r"] * 0.99 for k in range(n) if k not in (i, j))]
        bmesh.ops.delete(bm, geom=kill, context="FACES")
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
        for f in bm.faces:
            f.smooth = True
        sc_ = max(a, 1e-3)
        for v in bm.verts:
            v.co = v.co / sc_
        wm = film_material("wall-%s-%d-%d" % (name, i, j), look, specs[i].get("seed", 0) + 5.0 + j, tint, "wall")
        wo = new_obj("%s-w%d-%d" % (name, i, j), bm, [wm], P)
        wo.scale = (sc_, sc_, sc_)
        objs.append(wo)
        # the meniscus round the wall (only where the wall meets open film)
        if border_r > 0:
            br = border_r * (0.6 + 0.4 * min(1.0, a / 0.6))
            pts, runs = [], []
            M = 180
            for q in range(M + 1):
                th = 2 * math.pi * q / M
                pp = P + t1 * (a * math.cos(th)) + t2 * (a * math.sin(th))
                if any((pp - specs[k]["c"]).length < specs[k]["r"] * 0.995 for k in range(n) if k not in (i, j)):
                    if len(pts) > 1:
                        runs.append(pts)
                    pts = []
                else:
                    pts.append(pp)
            if len(pts) > 1:
                runs.append(pts)
            if runs:
                cu = bpy.data.curves.new("men", "CURVE")
                cu.dimensions = "3D"
                cu.bevel_depth = br
                cu.bevel_resolution = 3
                cu.use_fill_caps = True
                for run in runs:
                    sp = cu.splines.new("POLY")
                    sp.points.add(len(run) - 1)
                    for k_, pp in enumerate(run):
                        sp.points[k_].co = (pp.x, pp.y, pp.z, 1.0)
                cu.materials.append(wet)
                mo = bpy.data.objects.new("%s-m%d-%d" % (name, i, j), cu)
                bpy.context.scene.collection.objects.link(mo)
                mo.visible_shadow = False
                objs.append(mo)
                # small satellite bubbles caught in the meniscus, on the upper side
                if satellites and rnd.random() < 0.8:
                    for _ in range(rnd.choice((1, 1, 2, 3))):
                        run = rnd.choice(runs)
                        pp = run[rnd.randrange(len(run))]
                        if pp.z < specs[i]["c"].z + 0.05 * a:
                            continue
                        rr = rnd.uniform(0.018, 0.05) * max(0.5, min(1.5, a / 0.5))
                        out_dir = (pp - (specs[i]["c"] + specs[j]["c"]) / 2)
                        out_dir.z = max(out_dir.z, 0)
                        cc = pp + out_dir.normalized() * rr * 0.55
                        bm = bmesh.new()
                        bmesh.ops.create_icosphere(bm, subdivisions=3, radius=1.0)
                        for f in bm.faces:
                            f.smooth = True
                        sm = film_material("sat-%s-%d-%d" % (name, i, j), look, rnd.uniform(0, 50), tint, "bubble", 0.6)
                        so = new_obj("%s-s%d-%d" % (name, i, j), bm, [sm], cc)
                        so.scale = (rr, rr, rr)
                        objs.append(so)
    return objs


def bubble_specs_from_design(d, skip_weapons=False):
    """Bubble specs (Blender units, forward = +Y) from a game design (tanks.json / designs.json)."""
    specs, weapons = [], []
    for i, p in enumerate(d["parts"]):
        if p["weapon"] and skip_weapons:
            continue
        r = p["r"] * U
        c = Vector((p["y"] * U, p["x"] * U, 0.0))
        if any((s["c"] - c).length < 1e-3 and abs(s["r"] - r) < 1e-3 for s in specs):
            continue
        spec = dict(c=c, r=r, seed=1.0 + i * 1.73)
        t = p["type"]
        if 1100 <= t < 1200:
            spec["drain"] = 1.25  # the "dark" bubbles: a thicker, more coloured film
        elif 1200 <= t < 1300:
            spec["drain"] = 0.7  # the "light" bubbles: drained, paler
        specs.append(spec)
        if p["weapon"]:
            weapons.append((p, c, r))
    return specs, weapons
