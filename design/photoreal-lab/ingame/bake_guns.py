"""Photoreal test: bake the 10 shared gun models (decision 196) seen from above.

Run (from the repo root):
  blender -b -noaudio --python design/photoreal-lab/ingame/bake_guns.py -- public/photoreal [work_dir] [samples]

One model per gun family (pack_guns.py maps the 75 gun parts onto them), plus the variants a
family needs: barrel count for twin (2, 3, 5) and spread (3, 5), and a long barrel for the
Rail Driver. Built from the lab kit (design/photoreal-lab/tanks/parts_lib.py) in bright steel
and brass, under a soft, bright studio light: no black parts, no outlines, so a gun reads on
light sand and in dark water alike.

Frame of every gun: 1 unit = the gun part's radius (the bubble the gun sits in). The barrel
points along image +x; the pivot (the part's centre) sits 1.0 unit from the left edge and
1.0 unit from the top. A frame spans -1.0..1.8 units forward and -1.0..1.0 sideways.

Two renders per gun:
  <name>.png         the whole gun, accents in a neutral light paint;
  <name>-accent.png  the accent paint alone (everything else held out), the layer a weapon or
                     side colour tints; drawn over the gun it replaces the neutral paint.
Then `pack_guns.py` (system Python with Pillow) packs guns.webp + guns.json into the output.
"""

import math
import os
import subprocess
import sys
import tempfile

import bpy
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
LAB = os.path.join(HERE, "..", "tanks")
sys.path.insert(0, LAB)
import bubble_lib as bl  # noqa: E402
import parts_lib as pl  # noqa: E402
from parts_lib import Rx, Rz, Tr  # noqa: E402

args = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
OUT = args[0] if args else "public/photoreal"
WORK = args[1] if len(args) > 1 else tempfile.mkdtemp(prefix="guns-")
SAMPLES = int(args[2]) if len(args) > 2 else 96
ONLY = args[3].split(",") if len(args) > 3 else None

R = 100  # atlas px per unit (pack_guns.py)
SS = 2  # supersampling of the render
BACK, FRONT, SIDE = 1.0, 1.8, 1.0  # frame extent in units: behind, in front of and beside the pivot


# ---------------------------------------------------------------- materials ----
# Brighter than the lab's gunmetal: no part darker than mid steel.


@pl.maker("g-steel")
def _g_steel():
    m, nt, p = pl._principled("g-steel", (0.90, 0.91, 0.92), 1.0, 0.26, bump=0.02, bump_scale=140)
    pl._noisy_rough(nt, p, 0.27, 0.08, 7.0)
    return m


@pl.maker("g-mid")
def _g_mid():
    m, nt, p = pl._principled("g-mid", (0.66, 0.68, 0.71), 1.0, 0.34, bump=0.03, bump_scale=120)
    pl._noisy_rough(nt, p, 0.34, 0.08, 6.0)
    return m


@pl.maker("g-brass")
def _g_brass():
    m, nt, p = pl._principled("g-brass", (0.96, 0.76, 0.40), 1.0, 0.28, bump=0.03, bump_scale=90)
    pl._noisy_rough(nt, p, 0.3, 0.08, 50.0)
    return m


@pl.maker("g-paint")
def _g_paint():
    m, nt, p = pl._principled("g-paint", (0.7, 0.7, 0.7), 0.0, 0.38, Coat_Weight=0.6, Coat_Roughness=0.12)
    return m


ACCENT = "g-paint"


# ------------------------------------------------------------------- models ----
# Frame G: forward +Y, side +X (image down), up +Z (towards the camera). Each returns its
# muzzles as [(forward, side)] in units: where the shots leave.

UP = Rx(math.pi / 2)  # turns a lathe's axis (+Y) to point up (+Z)


def breech(k, key, r, y0, y1, P=pl.I4):
    """A rounded breech block: a fat lathe from y0 to y1 with radius r."""
    k.lathe(key, [(y0, 0.0), (y0 + 0.02, r * 0.55), (y0 + r * 0.35, r * 0.92), (y0 + r * 0.7, r), (y1 - 0.06, r), (y1, r * 0.8), (y1, 0.0)], P, 40)


def barrel(k, key, r, y0, y1, ring=None, P=pl.I4, seg=32):
    """A barrel with a muzzle collar; ring = collar radius."""
    ring = ring or r * 1.3
    k.lathe(key, [(y0, 0.0), (y0, r), (y1 - 0.14, r), (y1 - 0.13, ring), (y1, ring), (y1, r * 0.55), (y1 - 0.08, r * 0.55), (y1 - 0.08, 0.0)], P, seg)


def single(k):
    breech(k, "g-steel", 0.34, -0.5, 0.25)
    k.torus(ACCENT, 0.33, 0.05, Tr(0, -0.12, 0))
    barrel(k, "g-steel", 0.13, 0.15, 1.42, 0.18)
    k.torus("g-brass", 0.14, 0.03, Tr(0, 0.6, 0))
    for s in (-1, 1):
        k.cyl("g-brass", 0.08, 0.1, Tr(s * 0.32, 0.0, 0) @ Rz(-s * math.pi / 2), 24)
    return [(1.42, 0.0)]


def heavy(k, long=False):
    tip = 1.78 if long else 1.5
    breech(k, "g-steel", 0.46, -0.66, 0.32)
    k.torus(ACCENT, 0.45, 0.06, Tr(0, -0.28, 0))
    k.lathe("g-mid", [(0.25, 0.0), (0.25, 0.3), (0.42, 0.24), (0.42, 0.0)], pl.I4, 40)
    barrel(k, "g-steel", 0.2, 0.35, tip - 0.2, 0.24, seg=40)
    # muzzle brake: a block with side slots
    k.box("g-steel", (0.52, 0.24, 0.3), Tr(0, tip - 0.12, 0))
    for i in range(2):
        k.box("g-mid", (0.56, 0.035, 0.2), Tr(0, tip - 0.17 + i * 0.09, 0.02))
    k.torus("g-brass", 0.21, 0.035, Tr(0, 0.7, 0))
    if long:
        for s in (-1, 1):
            k.box("g-brass", (0.06, 1.0, 0.1), Tr(s * 0.25, 0.95, 0))
        k.torus("g-brass", 0.21, 0.035, Tr(0, 1.15, 0))
    else:
        k.torus("g-brass", 0.21, 0.035, Tr(0, 0.95, 0))
    for s in (-1, 1):
        k.cyl("g-brass", 0.11, 0.1, Tr(s * 0.44, -0.1, 0) @ Rz(-s * math.pi / 2), 24)
    return [(tip, 0.0)]


def mg(k):
    pl.housing(k, "g-steel", (0.42, 0.7, 0.3), Tr(0, -0.2, 0), vents=0, bolts=False)
    k.box(ACCENT, (0.3, 0.42, 0.03), Tr(0, -0.22, 0.165))
    # drum magazine on the side
    k.cyl("g-mid", 0.27, 0.26, Tr(0.36, -0.2, -0.14) @ UP, 40)
    k.lathe("g-mid", [(0.11, 0.0), (0.11, 0.2), (0.14, 0.2), (0.14, 0.0)], Tr(0.36, -0.2, 0) @ UP, 40)
    k.torus("g-brass", 0.27, 0.03, Tr(0.36, -0.2, 0.11) @ UP, 48)
    # cooling jacket with ribs, then the barrel
    k.lathe("g-steel", [(0.12, 0.0), (0.12, 0.17), (0.85, 0.17), (0.9, 0.13), (0.9, 0.0)], pl.I4, 32)
    for i in range(5):
        k.torus("g-mid", 0.175, 0.024, Tr(0, 0.22 + i * 0.14, 0))
    barrel(k, "g-steel", 0.12, 0.85, 1.6, 0.16)
    return [(1.6, 0.0)]


def twin(k, n):
    gap = {2: 0.36, 3: 0.27, 5: 0.2}[n]
    rr = {2: 0.12, 3: 0.105, 5: 0.088}[n]
    xs = [(i - (n - 1) / 2) * gap for i in range(n)]
    width = (n - 1) * gap + 2 * rr + 0.16
    pl.housing(k, "g-steel", (width, 0.62, 0.3), Tr(0, -0.22, 0), vents=0, bolts=True)
    k.box(ACCENT, (width * 0.75, 0.14, 0.03), Tr(0, -0.36, 0.165))
    tip = 1.4
    for x in xs:
        barrel(k, "g-steel", rr, 0.0, tip, rr * 1.35, Tr(x, 0, 0), 24)
        k.torus("g-mid", rr * 1.08, 0.022, Tr(x, 0.35, 0))
    # two clamps tie the barrels together
    for y in (0.55, 0.95):
        k.box("g-brass", (width - 0.08, 0.06, 0.08), Tr(0, y, 0))
    return [(tip, x) for x in xs]


def spread(k, n):
    angles = {3: (-20, 0, 20), 5: (-30, -15, 0, 15, 30)}[n]
    pl.housing(k, "g-steel", (0.6 if n == 3 else 0.72, 0.56, 0.3), Tr(0, -0.24, 0), vents=0, bolts=True)
    k.box(ACCENT, (0.4, 0.14, 0.03), Tr(0, -0.38, 0.165))
    k.lathe("g-mid", [(-0.1, 0.0), (-0.1, 0.3), (0.12, 0.3), (0.12, 0.0)], UP, 40)
    rr = 0.125 if n == 3 else 0.11
    length = 1.18
    out = []
    for a in angles:
        t = math.radians(a)
        P = Tr(0, 0.02, 0) @ Rz(-t)
        barrel(k, "g-steel", rr, 0.0, length, rr * 1.35, P, 24)
        k.torus("g-brass", rr * 1.1, 0.024, P @ Tr(0, 0.45, 0))
        out.append((0.02 + length * math.cos(t), length * math.sin(t)))
    return out


def beam(k):
    breech(k, "g-steel", 0.3, -0.55, 0.15)
    # coil rings on a core, two rails, a lens at the front
    k.lathe("g-mid", [(0.1, 0.0), (0.1, 0.15), (1.15, 0.15), (1.15, 0.0)], pl.I4, 32)
    for i in range(4):
        k.torus("g-brass", 0.19, 0.04, Tr(0, 0.25 + i * 0.18, 0))
    for s in (-1, 1):
        k.box("g-steel", (0.08, 1.15, 0.12), Tr(s * 0.26, 0.7, 0))
        k.box("g-steel", (0.16, 0.08, 0.1), Tr(s * 0.2, 1.18, 0))
    # a flared emitter horn round a round lens
    k.lathe("g-steel", [(1.0, 0.0), (1.0, 0.16), (1.3, 0.36), (1.36, 0.36), (1.36, 0.3), (1.1, 0.12), (1.1, 0.0)], pl.I4, 48)
    k.sphere(ACCENT, 0.17, Tr(0, 1.2, 0.02), 32)
    k.torus(ACCENT, 0.3, 0.04, Tr(0, -0.2, 0))
    return [(1.36, 0.0)]


def burst(k):
    """A ring of ports round a dome; the whole ring turns."""
    up = UP
    k.lathe("g-steel", [(-0.15, 0.0), (-0.15, 0.62), (-0.05, 0.66), (0.06, 0.62), (0.08, 0.0)], up, 64)
    k.torus("g-brass", 0.5, 0.04, up @ Tr(0, 0.08, 0))
    k.lathe(ACCENT, [(0.06, 0.0), (0.06, 0.32), (0.16, 0.28), (0.24, 0.16), (0.27, 0.0)], up, 48)
    out = []
    for i in range(8):
        a = 2 * math.pi * i / 8
        P = Rz(-a)
        barrel(k, "g-steel", 0.1, 0.5, 0.88, 0.14, P, 20)
        out.append((0.88 * math.cos(a), 0.88 * math.sin(a)))
    return out


def launcher(k):
    """A wide, short pod: one block holding three tubes, painted rocket noses sticking out."""
    k.box("g-steel", (0.9, 1.2, 0.3), Tr(0, 0.2, 0))
    k.box("g-mid", (0.78, 0.36, 0.04), Tr(0, -0.2, 0.16))
    out = []
    for x in (-0.27, 0.0, 0.27):
        # the tube's top shows as a rounded ridge on the block
        k.lathe("g-steel", [(-0.1, 0.0), (-0.1, 0.11), (0.82, 0.11), (0.82, 0.0)], Tr(x, 0, 0.1), 32)
        k.lathe("g-mid", [(0.79, 0.0), (0.79, 0.125), (0.86, 0.125), (0.86, 0.0)], Tr(x, 0, 0.0), 32)
        k.lathe(ACCENT, [(0.8, 0.0), (0.8, 0.11), (0.92, 0.1), (1.02, 0.07), (1.1, 0.0)], Tr(x, 0, 0), 24)
        out.append((1.1, x))
    for y in (0.15, 0.55):
        k.box("g-brass", (0.94, 0.06, 0.26), Tr(0, y, 0.04))
    return out


def bay(k):
    """A hangar: a square housing, a two-leaf hatch on top and a chute out the front."""
    k.box("g-steel", (0.94, 0.94, 0.32), Tr(0, -0.05, 0))
    k.box("g-mid", (0.8, 0.8, 0.04), Tr(0, -0.05, 0.17))
    for s in (-1, 1):
        k.box("g-steel", (0.36, 0.74, 0.04), Tr(s * 0.2, -0.05, 0.2))
        k.box(ACCENT, (0.3, 0.12, 0.02), Tr(s * 0.2, 0.18, 0.225))
        for i in range(2):
            k.box("g-mid", (0.3, 0.05, 0.02), Tr(s * 0.2, -0.33 + i * 0.2, 0.225))
    for sx in (-1, 1):
        for sy in (-1, 1):
            k.cyl("g-brass", 0.05, 0.03, Tr(sx * 0.41, -0.05 + sy * 0.41, 0.17), 16)
    k.lathe("g-steel", [(0.38, 0.0), (0.38, 0.2), (0.78, 0.2), (0.8, 0.24), (0.9, 0.24), (0.9, 0.0)], pl.I4, 32)
    return [(0.9, 0.0)]


def utility(k):
    """A dome on a base with a thin outer ring on three struts, and a short emitter forward."""
    up = UP
    k.lathe("g-steel", [(-0.15, 0.0), (-0.15, 0.48), (-0.05, 0.5), (0.03, 0.45), (0.03, 0.0)], up, 64)
    k.sphere(ACCENT, 0.33, up @ Tr(0, 0.02, 0) @ pl.Sc(1, 0.7, 1), 40)
    k.torus("g-brass", 0.78, 0.045, up, 96)
    for i in range(3):
        a = 2 * math.pi * (i + 0.5) / 3
        k.box("g-mid", (0.06, 0.34, 0.05), Rz(-a) @ Tr(0, 0.62, 0))
    barrel(k, "g-steel", 0.1, 0.4, 0.95, 0.16)
    return [(0.95, 0.0)]


MODELS = {
    "single": single,
    "heavy": lambda k: heavy(k),
    "heavy-long": lambda k: heavy(k, long=True),
    "mg": mg,
    "twin-2": lambda k: twin(k, 2),
    "twin-3": lambda k: twin(k, 3),
    "twin-5": lambda k: twin(k, 5),
    "spread-3": lambda k: spread(k, 3),
    "spread-5": lambda k: spread(k, 5),
    "beam": beam,
    "burst": burst,
    "launcher": launcher,
    "bay": bay,
    "utility": utility,
}


# -------------------------------------------------------------------- scene ----


def studio():
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = SAMPLES
    sc.cycles.use_denoising = True
    sc.render.film_transparent = True
    sc.render.image_settings.file_format = "PNG"
    sc.render.image_settings.color_mode = "RGBA"
    sc.render.image_settings.color_depth = "16"
    sc.view_settings.view_transform = "Standard"
    sc.render.resolution_x = round((BACK + FRONT) * R * SS)
    sc.render.resolution_y = round(2 * SIDE * R * SS)
    sc.render.resolution_percentage = 100
    # world: a soft bright sky above, a light teal-grey horizon, a mid floor (never black)
    w = bpy.data.worlds.new("w")
    sc.world = w
    w.use_nodes = True
    nt = w.node_tree
    bg = [n for n in nt.nodes if n.type == "BACKGROUND"][0]
    tc = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(tc.outputs["Generated"], sep.inputs[0])
    mp = nt.nodes.new("ShaderNodeMapRange")
    mp.inputs["From Min"].default_value = -1.0
    mp.inputs["From Max"].default_value = 1.0
    nt.links.new(sep.outputs["Z"], mp.inputs["Value"])
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    el = ramp.color_ramp.elements
    el[0].position, el[0].color = 0.0, (0.12, 0.14, 0.15, 1)
    el[1].position, el[1].color = 1.0, (0.55, 0.58, 0.62, 1)
    e = el.new(0.5)
    e.color = (0.22, 0.26, 0.28, 1)
    e = el.new(0.8)
    e.color = (0.95, 0.95, 0.95, 1)
    nt.links.new(mp.outputs["Result"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bg.inputs["Color"])
    bg.inputs["Strength"].default_value = 1.0
    # one big soft key from the image's top left (world -X is image up, -Y image left)
    bpy.ops.object.light_add(type="AREA", location=(-2.5, -2.0, 4.0))
    key = bpy.context.object
    key.data.size = 3.5
    key.data.energy = 120
    d = (Vector((0, 0.4, 0)) - key.location).normalized()
    key.rotation_mode = "QUATERNION"
    key.rotation_quaternion = Vector((0, 0, -1)).rotation_difference(d)
    key.visible_camera = False
    # camera straight down, image right = forward (+Y), centred on the frame
    bpy.ops.object.camera_add(location=(0, (FRONT - BACK) / 2, 6))
    cam = bpy.context.object
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = BACK + FRONT
    cam.rotation_euler = (0, 0, math.pi / 2)
    sc.camera = cam


def holdout_all_but_accent(obs):
    hold = bpy.data.materials.new("holdout")
    hold.use_nodes = True
    nt = hold.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    h = nt.nodes.new("ShaderNodeHoldout")
    nt.links.new(h.outputs[0], out.inputs["Surface"])
    for ob in obs:
        if not ob.name.endswith(ACCENT):
            ob.data.materials[0] = hold


def bake(name):
    bl.reset()
    pl.reset_mats()
    studio()
    kit = pl.Kit("gun")
    muzzles = MODELS[name](kit)
    obs = kit.build()
    sc = bpy.context.scene
    sc.render.filepath = os.path.join(WORK, name + ".png")
    bpy.ops.render.render(write_still=True)
    holdout_all_but_accent(obs)
    sc.render.filepath = os.path.join(WORK, name + "-accent.png")
    bpy.ops.render.render(write_still=True)
    print("BAKED", name, muzzles)
    return muzzles


os.makedirs(WORK, exist_ok=True)
muzzle_lines = []
for name in MODELS:
    if ONLY and name not in ONLY:
        continue
    m = bake(name)
    muzzle_lines.append(name + " " + " ".join("%.4f,%.4f" % p for p in m))
with open(os.path.join(WORK, "muzzles.txt"), "w") as f:
    f.write("\n".join(muzzle_lines) + "\n")
if not ONLY:
    subprocess.run(["python3", "-I", os.path.join(HERE, "pack_guns.py"), WORK, OUT, str(R), str(SS)], check=True)
