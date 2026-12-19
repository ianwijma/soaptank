"""Photoreal test: bake one gun model per weapon part (decisions 252, 253) seen from above.

Run (from the repo root):
  blender -b -noaudio --python design/photoreal-lab/ingame/bake_guns.py -- public/photoreal [work_dir] [samples] [ids]
  ids: optional comma list of part IDs to render only those (no packing), for checking a family.

Every one of the 75 gun parts gets its own model. The 10 families (single cannon, heavy cannon,
machine gun, twin, spread, beam, burst, launcher, bay, utility) stay the base shape, so the kind
of weapon reads; on top each weapon gets its own body, barrel, muzzle and material from what it
does (parts.json). Stronger weapons in a family are heavier; enemy versions are rougher (cast
iron, rivets, crude straps), ally versions cleaner (white enamel, chrome). Built from the lab kit
(design/photoreal-lab/tanks/parts_lib.py), bright metal under a soft studio light, no black parts.

Frame of every gun: 1 unit = the part's radius. The barrel points along image +x; the pivot (the
part's centre) sits 1.0 unit from the left edge and 1.0 unit from the top; a frame spans
-1.0..1.8 units forward and -1.0..1.0 sideways. Rendered at RS px per unit (twice the atlas size,
at least 120 for the sheet), two renders per part:
  <id>.png         the whole gun, accents in a neutral light paint;
  <id>-accent.png  the accent paint alone (everything else held out): the layer a side colour tints.
meta.json holds per part its family, muzzles and atlas size. Then `pack_guns.py` packs.
"""

import json
import math
import os
import subprocess
import sys
import tempfile

import bpy
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.normpath(os.path.join(HERE, "..", "..", ".."))
sys.path.insert(0, os.path.join(HERE, "..", "tanks"))
import bubble_lib as bl  # noqa: E402
import parts_lib as pl  # noqa: E402
from parts_lib import Rx, Rz, Sc, Tr  # noqa: E402

MAIN = __name__ == "__main__"  # also imported as the model library (gun_proof.py)
args = sys.argv[sys.argv.index("--") + 1 :] if MAIN and "--" in sys.argv else []
OUT = args[0] if args else "public/photoreal"
WORK = args[1] if len(args) > 1 else None
SAMPLES = int(args[2]) if len(args) > 2 else 96
ONLY = [int(v) for v in args[3].split(",")] if len(args) > 3 else None

BACK, FRONT, SIDE = 1.0, 1.8, 1.0  # frame extent in units: behind, in front of and beside the pivot
# Atlas px per unit = part radius x scale x DEVICE: a phone draws 1 CSS px per stage px
# (DRAW_SIZE_PHONE) and has at most 3 device px per CSS px, so that is the largest a gun is shown.
DEVICE = 3
SCALE = {2014: 1.1, 3008: 1.15, 3017: 1.2}  # heavy cannons grow with their damage
RADIUS = json.load(open(os.path.join(REPO, "src", "game", "data", "part-radius.json")))


def atlas_r(pid):
    return math.ceil(RADIUS[str(pid)] * SCALE.get(pid, 1.0) * DEVICE)


# ---------------------------------------------------------------- materials ----
# Bright metal; enemy cast iron and ally enamel; a few coloured stuffs that say what a gun does.


# Every surface is built from the same layers, all of which bake into the textures:
#   base       the colour, varied in big soft patches (lo..hi);
#   grime      darker in crevices (ambient occlusion in the shader);
#   edge wear  worn edges brighter (bare metal under paint or oxide), from the bevel normal;
#   scratches  thin random lines: brighter, smoother, slightly cut in;
#   brushing   fine streaks along the part's axis (+Y) in the roughness and normal;
#   pitting    a rough cast surface (iron) in the normal.


def _mix(nt, fac, a, b):
    """Colour mix node: a -> b by fac (each a socket or a value)."""
    m = nt.nodes.new("ShaderNodeMix")
    m.data_type = "RGBA"
    for sock, v in ((m.inputs[0], fac), (m.inputs[6], a), (m.inputs[7], b)):
        if isinstance(v, (int, float)):
            sock.default_value = v if sock is m.inputs[0] else (v, v, v, 1)
        elif isinstance(v, tuple):
            sock.default_value = (*v, 1) if len(v) == 3 else v
        else:
            nt.links.new(v, sock)
    return m.outputs[2]


def _math(nt, op, a, b=None, clamp=False):
    n = nt.nodes.new("ShaderNodeMath")
    n.operation = op
    n.use_clamp = clamp
    for i, v in enumerate((a, b)):
        if v is None:
            continue
        if isinstance(v, (int, float)):
            n.inputs[i].default_value = v
        else:
            nt.links.new(v, n.inputs[i])
    return n.outputs[0]


def _noise(nt, vec, scale, detail=6.0, rough=0.55, stretch=None):
    src = vec
    if stretch:
        mp = nt.nodes.new("ShaderNodeMapping")
        mp.inputs["Scale"].default_value = stretch
        nt.links.new(vec, mp.inputs["Vector"])
        src = mp.outputs[0]
    nz = nt.nodes.new("ShaderNodeTexNoise")
    nz.noise_dimensions = "3D"
    nz.inputs["Scale"].default_value = scale
    nz.inputs["Detail"].default_value = detail
    nz.inputs["Roughness"].default_value = rough
    nt.links.new(src, nz.inputs["Vector"])
    return nz.outputs["Fac"]


def _ramp(nt, fac, e0, e1):
    """Smooth step of fac from e0 to e1 (0..1)."""
    mr = nt.nodes.new("ShaderNodeMapRange")
    mr.interpolation_type = "SMOOTHSTEP"
    mr.inputs["From Min"].default_value = e0
    mr.inputs["From Max"].default_value = e1
    nt.links.new(fac, mr.inputs["Value"])
    return mr.outputs["Result"]


def mat(key, base, metal, rough, lo=None, hi=None, grime=0.35, edge=0.0, edge_col=None, scratch=0.0, brushed=0.0, pitted=0.0, panels=0.0, oil=0.0, salt=0.0, **extra):
    @pl.maker(key)
    def _make():
        m, nt = bl.mat_new(key)
        out = nt.nodes.new("ShaderNodeOutputMaterial")
        p = nt.nodes.new("ShaderNodeBsdfPrincipled")
        for k, v in extra.items():
            k = k.replace("_", " ")
            if k in p.inputs:
                p.inputs[k].default_value = v
        p.inputs["Metallic"].default_value = metal
        nt.links.new(p.outputs[0], out.inputs["Surface"])
        vec = nt.nodes.new("ShaderNodeTexCoord").outputs["Object"]
        # base colour in big soft patches
        col = _mix(nt, _ramp(nt, _noise(nt, vec, 4.0, 5.0), 0.3, 0.75), lo or base, hi or base)
        # crevice grime
        if grime > 0:
            ao = nt.nodes.new("ShaderNodeAmbientOcclusion")
            ao.inputs["Distance"].default_value = 0.25
            ao.samples = 16
            dirt = _math(nt, "SUBTRACT", 1.0, ao.outputs["AO"])
            dirt = _math(nt, "MULTIPLY", _ramp(nt, dirt, 0.15, 0.7), grime)
            col = _mix(nt, dirt, col, tuple(c * 0.35 for c in (lo or base)))
        # worn edges: where the bevelled normal leaves the true one
        bev = nt.nodes.new("ShaderNodeBevel")
        bev.inputs["Radius"].default_value = 0.02
        bev.samples = 6
        if edge > 0:
            geo = nt.nodes.new("ShaderNodeNewGeometry")
            dot = nt.nodes.new("ShaderNodeVectorMath")
            dot.operation = "DOT_PRODUCT"
            nt.links.new(bev.outputs["Normal"], dot.inputs[0])
            nt.links.new(geo.outputs["Normal"], dot.inputs[1])
            e = _math(nt, "SUBTRACT", 1.0, dot.outputs["Value"])
            e = _ramp(nt, _math(nt, "MULTIPLY", e, _math(nt, "ADD", 0.6, _noise(nt, vec, 30.0, 3.0))), 0.01, 0.08)
            col = _mix(nt, _math(nt, "MULTIPLY", e, edge), col, edge_col or tuple(min(1.0, c * 1.25 + 0.08) for c in (hi or base)))
        rough_s = _math(nt, "ADD", rough, _math(nt, "MULTIPLY", _math(nt, "SUBTRACT", _noise(nt, vec, 7.0), 0.5), 0.16))
        height = None
        # scratches: thin random lines from cell edges, broken up by noise
        if scratch > 0:
            vor = nt.nodes.new("ShaderNodeTexVoronoi")
            vor.feature = "DISTANCE_TO_EDGE"
            vor.voronoi_dimensions = "3D"
            # long thin cells (squashed along Y) give mostly lengthwise scratches; a sparse
            # noise mask keeps only short pieces of them
            vor.inputs["Scale"].default_value = 5.0
            vor.inputs["Randomness"].default_value = 1.0
            mp = nt.nodes.new("ShaderNodeMapping")
            mp.inputs["Scale"].default_value = (5.0, 0.6, 5.0)
            mp.inputs["Rotation"].default_value = (0.0, 0.0, 0.35)
            nt.links.new(vec, mp.inputs["Vector"])
            nt.links.new(mp.outputs[0], vor.inputs["Vector"])
            line = _math(nt, "SUBTRACT", 1.0, _ramp(nt, vor.outputs["Distance"], 0.0, 0.05))
            line = _math(nt, "MULTIPLY", line, _ramp(nt, _noise(nt, vec, 9.0, 2.0), 0.56, 0.66))
            line = _math(nt, "MULTIPLY", line, scratch)
            col = _mix(nt, line, col, tuple(min(1.0, c * 1.2 + 0.1) for c in (hi or base)))
            rough_s = _math(nt, "SUBTRACT", rough_s, _math(nt, "MULTIPLY", line, 0.15))
            height = _math(nt, "MULTIPLY", line, -0.6)
        # brushed streaks along the part's axis
        if brushed > 0:
            st = _noise(nt, vec, 30.0, 8.0, 0.7, stretch=(40.0, 1.0, 40.0))
            rough_s = _math(nt, "ADD", rough_s, _math(nt, "MULTIPLY", _math(nt, "SUBTRACT", st, 0.5), 0.25 * brushed))
            bh = _math(nt, "MULTIPLY", st, 0.4 * brushed)
            height = bh if height is None else _math(nt, "ADD", height, bh)
        if pitted > 0:
            ph = _math(nt, "MULTIPLY", _noise(nt, vec, 60.0, 8.0, 0.7), pitted)
            height = ph if height is None else _math(nt, "ADD", height, ph)
        # panel lines: a few thin grooves across the part, broken up so not every ring shows
        if panels > 0:
            sep = nt.nodes.new("ShaderNodeSeparateXYZ")
            nt.links.new(vec, sep.inputs[0])
            yy = _math(nt, "ADD", _math(nt, "MULTIPLY", sep.outputs["Y"], 2.4), _math(nt, "MULTIPLY", _noise(nt, vec, 2.0, 1.0), 0.15))
            fr = _math(nt, "FRACT", yy)
            groove = _math(nt, "SUBTRACT", 1.0, _ramp(nt, _math(nt, "ABSOLUTE", _math(nt, "SUBTRACT", fr, 0.5)), 0.0, 0.025))
            groove = _math(nt, "MULTIPLY", groove, _ramp(nt, _noise(nt, vec, 1.5, 1.0), 0.45, 0.55))
            groove = _math(nt, "MULTIPLY", groove, panels)
            col = _mix(nt, groove, col, tuple(c * 0.3 for c in (lo or base)))
            gh = _math(nt, "MULTIPLY", groove, -1.0)
            height = gh if height is None else _math(nt, "ADD", height, gh)
        # oil: dark, glossy streaks running along the part
        if oil > 0:
            st = _ramp(nt, _noise(nt, vec, 3.0, 4.0, 0.6, stretch=(6.0, 0.8, 6.0)), 0.58, 0.72)
            st = _math(nt, "MULTIPLY", st, oil)
            col = _mix(nt, st, col, tuple(c * 0.45 for c in (lo or base)))
            rough_s = _mix(nt, st, rough_s, 0.12)
        # salt: pale crust where water dried, mostly in crevices
        if salt > 0:
            sp = _ramp(nt, _noise(nt, vec, 16.0, 6.0, 0.7), 0.56, 0.66)
            if grime > 0:
                sp = _math(nt, "MULTIPLY", sp, _math(nt, "ADD", 0.35, dirt), clamp=True)
            sp = _math(nt, "MULTIPLY", sp, salt)
            col = _mix(nt, sp, col, (0.86, 0.87, 0.83))
            rough_s = _mix(nt, sp, rough_s, 0.85)
            sh = _math(nt, "MULTIPLY", sp, 0.4)
            height = sh if height is None else _math(nt, "ADD", height, sh)
        nt.links.new(col, p.inputs["Base Color"])
        nt.links.new(_math(nt, "MAXIMUM", rough_s, 0.04), p.inputs["Roughness"])
        normal = bev.outputs["Normal"]
        if height is not None:
            bp = nt.nodes.new("ShaderNodeBump")
            bp.inputs["Strength"].default_value = 0.35
            bp.inputs["Distance"].default_value = 0.004
            nt.links.new(height, bp.inputs["Height"])
            nt.links.new(normal, bp.inputs["Normal"])
            normal = bp.outputs["Normal"]
        nt.links.new(normal, p.inputs["Normal"])
        return m


# player metal: brushed steel and brass, a few scratches, clean edges
mat("g-steel", (0.72, 0.73, 0.74), 1.0, 0.3, lo=(0.44, 0.45, 0.47), hi=(0.82, 0.83, 0.84), scratch=1.0, brushed=1.0, edge=0.7, grime=0.7, panels=0.8, oil=0.6, salt=0.5)
mat("g-mid", (0.58, 0.6, 0.63), 1.0, 0.4, lo=(0.34, 0.36, 0.38), hi=(0.66, 0.68, 0.7), scratch=1.0, brushed=0.6, edge=0.8, grime=0.75, panels=0.6, oil=0.7, salt=0.6)
mat("g-gun", (0.22, 0.23, 0.25), 1.0, 0.55, lo=(0.12, 0.13, 0.14), hi=(0.32, 0.33, 0.35), scratch=1.0, brushed=0.6, edge=1.0, edge_col=(0.75, 0.76, 0.78), grime=0.8, panels=0.6, oil=0.5, salt=0.5)
mat("g-brass", (0.9, 0.68, 0.34), 1.0, 0.32, lo=(0.5, 0.33, 0.14), hi=(0.96, 0.77, 0.42), scratch=0.8, brushed=0.6, edge=0.8, grime=0.7, oil=0.4, salt=0.5)
mat("g-copper", (0.9, 0.5, 0.34), 1.0, 0.36, lo=(0.45, 0.42, 0.3), hi=(0.95, 0.6, 0.42), scratch=0.5, edge=0.8, grime=0.7, salt=0.6)
# enemy: cast iron, rough, rust-brown patches, bright worn edges, deep grime, much salt
mat("g-iron", (0.48, 0.45, 0.42), 1.0, 0.6, lo=(0.3, 0.24, 0.19), hi=(0.6, 0.58, 0.55), grime=0.8, edge=1.0, edge_col=(0.82, 0.8, 0.78), scratch=1.0, pitted=1.0, panels=0.6, oil=0.5, salt=0.9)
# ally: white paint on metal: soft patches, seams and grime, steel showing at worn edges
mat("g-white", (0.5, 0.51, 0.53), 0.0, 0.5, lo=(0.3, 0.31, 0.33), hi=(0.6, 0.61, 0.63), grime=0.9, edge=1.0, edge_col=(0.42, 0.43, 0.45), panels=1.0, scratch=0.6, oil=0.4, salt=0.3, Specular_IOR_Level=0.3)
mat("g-rubber", (0.2, 0.2, 0.21), 0.0, 0.7, lo=(0.15, 0.15, 0.16), hi=(0.25, 0.25, 0.26), grime=0.3, pitted=0.6, salt=0.5)
mat("g-amber", (0.95, 0.58, 0.1), 0.0, 0.06, lo=(0.8, 0.42, 0.06), hi=(1.0, 0.68, 0.18), grime=0.5, Coat_Weight=1.0, Emission_Color=(1.0, 0.55, 0.1, 1), Emission_Strength=0.2)
mat("g-green", (0.4, 0.72, 0.32), 0.0, 0.06, lo=(0.22, 0.48, 0.18), hi=(0.5, 0.82, 0.4), grime=0.5, Coat_Weight=1.0, Emission_Color=(0.3, 0.9, 0.3, 1), Emission_Strength=0.08)
mat("g-violet", (0.42, 0.26, 0.64), 0.0, 0.06, lo=(0.24, 0.12, 0.42), hi=(0.52, 0.34, 0.74), grime=0.5, Coat_Weight=1.0, Emission_Color=(0.45, 0.25, 0.9, 1), Emission_Strength=0.06)
mat("g-glass", (0.36, 0.68, 0.82), 0.0, 0.03, lo=(0.18, 0.46, 0.62), hi=(0.6, 0.88, 0.96), grime=0.5, Coat_Weight=1.0, Emission_Color=(0.4, 0.85, 1.0, 1), Emission_Strength=0.08)
mat("g-screen", (0.1, 0.2, 0.22), 0.0, 0.05, lo=(0.08, 0.16, 0.18), hi=(0.14, 0.26, 0.28), grime=0.3, scratch=0.3, Coat_Weight=1.0)
mat("g-red", (0.8, 0.2, 0.14), 0.0, 0.4, lo=(0.6, 0.13, 0.1), hi=(0.88, 0.26, 0.19), edge=0.9, edge_col=(0.7, 0.7, 0.7), scratch=0.6, grime=0.5, Coat_Weight=0.6)
mat("g-yellow", (0.94, 0.78, 0.22), 0.0, 0.26, lo=(0.78, 0.6, 0.14), hi=(0.97, 0.84, 0.3), edge=0.8, edge_col=(0.7, 0.7, 0.7), scratch=0.6, grime=0.5, panels=0.5, Coat_Weight=0.8)
mat("g-paint", (0.72, 0.72, 0.72), 0.0, 0.38, lo=(0.64, 0.64, 0.64), hi=(0.76, 0.76, 0.76), edge=0.8, edge_col=(0.5, 0.5, 0.52), scratch=0.5, grime=0.4, Coat_Weight=0.6, Coat_Roughness=0.12)
ACCENT = "g-paint"


# ------------------------------------------------------------------ helpers ----
# Frame: forward +Y, side +X (image down), up +Z (towards the camera). A model returns its
# muzzles as [(forward, side)] in units: where the shots leave.

UP = Rx(math.pi / 2)  # turns a lathe's axis (+Y) to point up (+Z)
I4 = pl.I4


def breech(k, key, r, y0, y1, P=I4, seg=40):
    """A breech with a smoothly rounded back (a quarter ellipse in 7 steps) and a chamfered front."""
    back = r * 0.7
    prof = [(y0, 0.0)]
    for i in range(1, 8):
        a = (math.pi / 2) * i / 7
        prof.append((y0 + back * (1 - math.cos(a)), r * math.sin(a)))
    prof += [(y1 - 0.06, r), (y1 - 0.02, r * 0.94), (y1, r * 0.8), (y1, 0.0)]
    k.lathe(key, prof, P, seg)


def barrel(k, key, r, y0, y1, ring=None, P=I4, seg=32, ring_key=None):
    ring = ring or r * 1.3
    k.lathe(key, [(y0, 0.0), (y0, r), (y1 - 0.14, r), (y1 - 0.13, ring), (y1, ring), (y1, r * 0.55), (y1 - 0.08, r * 0.55), (y1 - 0.08, 0.0)], P, seg)


def cone(k, key, r0, y0, y1, r1=0.0, P=I4, seg=32):
    k.lathe(key, [(y0, 0.0), (y0, r0), (y1, r1), (y1, 0.0)], P, seg)


def disc(k, key, r, z0, z1, P=I4, seg=48):
    """A flat round plate, axis up, from z0 to z1."""
    k.lathe(key, [(z0, 0.0), (z0, r), (z1, r * 0.97), (z1, 0.0)], P @ UP, seg)


def dome(k, key, r, z=0.0, squash=0.7, P=I4, seg=40):
    k.sphere(key, r, P @ Tr(0, 0, z) @ UP @ Sc(1, squash, 1), seg)


def rivets(k, pts, r=0.028, key="g-iron"):
    for x, y, z in pts:
        k.sphere(key, r, Tr(x, y, z), 10)


def ring_pts(n, rad, z, phase=0.0):
    return [(rad * math.sin(phase + 2 * math.pi * i / n), rad * math.cos(phase + 2 * math.pi * i / n), z) for i in range(n)]


def radial(a):
    """Frame turned by angle a (radians) from forward towards +side."""
    return Rz(-a)


def tip(a, d):
    return (d * math.cos(a), d * math.sin(a))


def fins(k, key, y, span, length, P=I4, thick=0.03):
    k.box(key, (span, length, thick), P @ Tr(0, y, 0))


def missile(k, body, nose, r, y0, y1, P=I4, fin=True):
    k.lathe(body, [(y0, 0.0), (y0, r * 0.8), (y0 + 0.04, r), (y1 - r * 2.2, r), (y1, 0.0)], P, 24)
    k.lathe(nose, [(y1 - r * 2.2, 0.0), (y1 - r * 2.2, r * 1.02), (y1 - r * 0.8, r * 0.7), (y1, 0.0)], P, 24)
    if fin:
        fins(k, body, y0 + 0.08, r * 4.2, 0.14, P)


def spikes(k, key, n, rad, length, r, z=0.0, phase=0.0):
    for i in range(n):
        a = phase + 2 * math.pi * i / n
        cone(k, key, r, rad, rad + length, 0.01, Tr(0, 0, z) @ radial(a), 12)


def hose(k, key, pts, r=0.04):
    k.tube(key, pts, r, seg=10)


def arc_pts(rad, a0, a1, n, z=0.0):
    return [(rad * math.sin(a0 + (a1 - a0) * i / (n - 1)), rad * math.cos(a0 + (a1 - a0) * i / (n - 1)), z) for i in range(n)]


def box_housing(k, key, w, l, h, y, top=ACCENT, bolts="g-brass"):
    k.box(key, (w, l, h), Tr(0, y, 0))
    k.box("g-mid", (w * 0.82, l * 0.84, 0.03), Tr(0, y, h / 2 + 0.01))
    if top:
        k.box(top, (w * 0.6, l * 0.24, 0.02), Tr(0, y - l * 0.18, h / 2 + 0.03))
    if bolts:
        for sx in (-1, 1):
            for sy in (-1, 1):
                k.cyl(bolts, 0.025, 0.03, Tr(sx * w * 0.42, y + sy * l * 0.42, h / 2), 10)


# ------------------------------------------------------- 1 single cannon ----


def p2001(k):  # Basic Cannon
    breech(k, "g-steel", 0.34, -0.5, 0.25)
    k.torus(ACCENT, 0.33, 0.05, Tr(0, -0.12, 0))
    barrel(k, "g-steel", 0.13, 0.15, 1.42, 0.18)
    k.torus("g-brass", 0.14, 0.03, Tr(0, 0.6, 0))
    for s in (-1, 1):
        k.cyl("g-brass", 0.08, 0.1, Tr(s * 0.32, 0.0, 0) @ Rz(-s * math.pi / 2), 24)
    return [(1.42, 0.0)]


def p2011(k):  # Leech Cannon: suction cup on the muzzle, a hose to a blood-green reservoir
    breech(k, "g-steel", 0.3, -0.5, 0.2)
    k.torus(ACCENT, 0.29, 0.05, Tr(0, -0.25, 0))
    barrel(k, "g-steel", 0.12, 0.1, 1.1, 0.15)
    k.lathe("g-rubber", [(1.0, 0.0), (1.0, 0.13), (1.3, 0.3), (1.38, 0.34), (1.4, 0.3), (1.2, 0.13), (1.2, 0.0)], I4, 40)
    k.torus("g-copper", 0.32, 0.035, Tr(0, 1.36, 0))
    # a glass reservoir in a brass cage, a ribbed hose from the cup back to it
    k.sphere("g-green", 0.27, Tr(-0.5, -0.15, 0.05), 32)
    k.torus("g-brass", 0.27, 0.035, Tr(-0.5, -0.15, 0.05) @ UP)
    for a in (0.0, math.pi / 2):
        k.torus("g-brass", 0.275, 0.02, Tr(-0.5, -0.15, 0.05) @ Rz(a), 32)
    k.cyl("g-brass", 0.08, 0.1, Tr(-0.5, -0.15, 0.3) @ UP, 16)
    pts = [(-0.5, 0.1, 0.12), (-0.48, 0.5, 0.16), (-0.32, 0.9, 0.14), (-0.12, 1.15, 0.08)]
    hose(k, "g-rubber", pts, 0.055)
    for p0, p1 in zip(pts[:-1], pts[1:]):
        k.sphere("g-copper", 0.07, Tr(*p1) if p1 != pts[-1] else Tr(*p0), 10)
    return [(1.4, 0.0)]


def p4001(k):  # Basic Cannon (enemy): octagonal cast-iron breech, riveted, side spikes
    breech(k, "g-iron", 0.36, -0.55, 0.22, seg=8)
    k.box(ACCENT, (0.3, 0.22, 0.03), Tr(0, -0.2, 0.36))
    barrel(k, "g-iron", 0.14, 0.12, 1.2, 0.17, seg=10)
    k.lathe("g-iron", [(1.1, 0.0), (1.1, 0.15), (1.36, 0.27), (1.4, 0.27), (1.4, 0.2), (1.18, 0.1), (1.18, 0.0)], I4, 10)  # flared mouth
    k.torus("g-iron", 0.16, 0.04, Tr(0, 0.55, 0), 10)
    # long swept side spikes and a ram spike at the back: a cross, not a round cannon
    for s in (-1, 1):
        cone(k, "g-iron", 0.1, 0.3, 0.85, 0.01, Tr(0, -0.15, 0) @ radial(s * 2.0), 10)
        cone(k, "g-iron", 0.06, 0.2, 0.45, 0.01, Tr(0, 0.7, 0) @ radial(s * 2.3), 8)
    cone(k, "g-iron", 0.1, 0.5, 0.95, 0.01, radial(math.pi), 10)
    rivets(k, ring_pts(8, 0.3, 0.2, 0.4))
    return [(1.4, 0.0)]


def p4011(k):  # Sticky Gun: a glue tank on the side and a dripping funnel muzzle
    breech(k, "g-iron", 0.36, -0.55, 0.2, seg=10)
    k.torus(ACCENT, 0.35, 0.05, Tr(0, -0.3, 0), 10)
    barrel(k, "g-iron", 0.15, 0.1, 1.0, 0.18, seg=12)
    k.lathe("g-iron", [(0.95, 0.0), (0.95, 0.16), (1.3, 0.3), (1.34, 0.3), (1.34, 0.22), (1.05, 0.12), (1.05, 0.0)], I4, 14)
    k.lathe("g-amber", [(-0.62, 0.0), (-0.62, 0.17), (-0.5, 0.21), (0.3, 0.21), (0.42, 0.17), (0.42, 0.0)], Tr(0.58, 0, 0), 32)
    for y in (-0.45, 0.25):
        k.torus("g-iron", 0.22, 0.035, Tr(0.58, y, 0), 16)
    hose(k, "g-iron", [(0.5, 0.35, 0.1), (0.4, 0.55, 0.12), (0.15, 0.6, 0.1)], 0.05)
    for x, y in ((0.18, 1.38), (-0.12, 1.42), (0.02, 1.47)):
        k.sphere("g-amber", 0.07, Tr(x, y, 0), 16)
    return [(1.34, 0.0)]


def p4018(k):  # Ink Gun: a big ink bulb behind, a squid nozzle with fins
    k.sphere("g-violet", 0.42, Tr(0, -0.42, 0), 40)
    for a in (-0.5, 0.0, 0.5):
        k.torus("g-iron", 0.42, 0.03, Tr(0, -0.42, 0) @ Rz(a) @ Rx(math.pi / 2) @ Rz(math.pi / 2), 32)
    barrel(k, "g-iron", 0.13, 0.0, 1.0, 0.16, seg=12)
    k.torus(ACCENT, 0.15, 0.045, Tr(0, 0.12, 0), 16)
    k.lathe("g-iron", [(0.9, 0.0), (0.9, 0.18), (1.12, 0.22), (1.32, 0.14), (1.36, 0.0)], I4, 16)
    for a in (-0.9, -0.45, 0.45, 0.9):
        k.box("g-violet", (0.06, 0.32, 0.05), Tr(0, 1.05, 0) @ radial(a) @ Tr(0, 0.2, 0))
    return [(1.36, 0.0)]


def p4025(k):  # Jamming Gun: transmitter box, coil and a two-prong fork
    k.box("g-iron", (0.62, 0.6, 0.3), Tr(0, -0.3, 0))
    k.box(ACCENT, (0.4, 0.2, 0.03), Tr(0, -0.4, 0.17))
    rivets(k, [(sx * 0.26, -0.3 + sy * 0.24, 0.16) for sx in (-1, 1) for sy in (-1, 1)])
    barrel(k, "g-iron", 0.12, 0.0, 0.75, 0.15, seg=12)
    for i in range(5):
        k.torus("g-copper", 0.16, 0.035, Tr(0, 0.15 + i * 0.1, 0))
    k.box("g-iron", (0.5, 0.08, 0.1), Tr(0, 0.72, 0))
    for s in (-1, 1):
        k.box("g-iron", (0.08, 0.7, 0.08), Tr(s * 0.21, 1.05, 0))
        k.sphere("g-glass", 0.09, Tr(s * 0.21, 1.42, 0), 16)
    return [(1.42, 0.0)]


def p5003(k):  # Auto Cannon: a square sensor turret, a short barrel with a slotted brake, an ammo belt
    disc(k, "g-mid", 0.52, -0.14, -0.06)
    box_housing(k, "g-steel", 0.6, 0.62, 0.3, -0.12, top=None)
    k.box(ACCENT, (0.12, 0.5, 0.02), Tr(0.16, -0.12, 0.18))
    # a sensor mast on the left with a big glass eye looking forward
    k.box("g-mid", (0.2, 0.3, 0.2), Tr(-0.42, 0.0, 0.08))
    k.cyl("g-mid", 0.13, 0.08, Tr(-0.42, 0.12, 0.1), 24)
    k.sphere("g-glass", 0.11, Tr(-0.42, 0.2, 0.1), 24)
    # an ammo belt feeding in from a box on the right
    k.box("g-brass", (0.22, 0.3, 0.22), Tr(0.46, -0.3, -0.02))
    for i in range(4):
        k.cyl("g-brass", 0.035, 0.12, Tr(0.36 - i * 0.06, -0.12 + i * 0.03, 0.12) @ UP, 10)
    barrel(k, "g-steel", 0.11, 0.18, 1.02, 0.13)
    k.lathe("g-mid", [(0.96, 0.0), (0.96, 0.17), (1.3, 0.17), (1.3, 0.0)], I4, 24)  # slotted brake
    for y in (1.04, 1.13, 1.22):
        k.box("g-rubber", (0.36, 0.04, 0.1), Tr(0, y, 0.0))
    return [(1.3, 0.0)]


def p7001(k):  # Ally Auto Cannon: smooth white teardrop, chrome barrel, eye on top
    k.lathe("g-white", [(-0.55, 0.0), (-0.53, 0.14), (-0.42, 0.27), (-0.15, 0.32), (0.2, 0.28), (0.45, 0.15), (0.5, 0.0)], I4, 48)
    k.torus(ACCENT, 0.3, 0.04, Tr(0, -0.05, 0))
    barrel(k, "g-steel", 0.11, 0.4, 1.38, 0.14)
    k.lathe("g-gun", [(0.36, 0.0), (0.36, 0.17), (0.56, 0.15), (0.56, 0.0)], I4, 32)  # steel collar
    k.torus("g-gun", 0.29, 0.025, Tr(0, 0.18, 0))  # seam between the shell halves
    k.cyl("g-gun", 0.13, 0.05, Tr(0, -0.25, 0.24) @ UP, 24)
    k.sphere("g-glass", 0.1, Tr(0, -0.25, 0.28), 24)
    for s in (-1, 1):
        k.box("g-white", (0.24, 0.16, 0.04), Tr(s * 0.34, -0.38, 0))
        k.box("g-gun", (0.05, 0.3, 0.06), Tr(s * 0.2, 0.0, 0.2))  # steel vent strips
        for i in range(3):
            k.box("g-rubber", (0.1, 0.025, 0.02), Tr(s * 0.12, -0.08 + i * 0.07, 0.27))
    rivets(k, [(s * 0.2, y, 0.24) for s in (-1, 1) for y in (-0.16, 0.16)], 0.02, "g-steel")
    return [(1.38, 0.0)]


# -------------------------------------------------------- 2 heavy cannon ----


def heavy_base(k, key="g-steel", r=0.46, seg=40, y0=-0.66):
    breech(k, key, r, y0, 0.32, seg=seg)
    k.torus(ACCENT, r - 0.01, 0.06, Tr(0, y0 + 0.38, 0), seg if seg < 40 else 48)


def brake(k, key, y, w=0.52, l=0.24, slots=2):
    k.box(key, (w, l, 0.3), Tr(0, y, 0))
    for i in range(slots):
        k.box("g-mid", (w + 0.04, 0.035, 0.2), Tr(0, y - l / 2 + 0.07 + i * 0.09, 0.02))


def p2002(k):  # Heavy Cannon
    heavy_base(k)
    barrel(k, "g-steel", 0.2, 0.32, 1.3, 0.24, seg=40)
    brake(k, "g-steel", 1.38)
    for y in (0.7, 0.95):
        k.torus("g-brass", 0.21, 0.035, Tr(0, y, 0))
    for s in (-1, 1):
        k.cyl("g-brass", 0.11, 0.1, Tr(s * 0.44, -0.1, 0) @ Rz(-s * math.pi / 2), 24)
    return [(1.5, 0.0)]


def p2009(k):  # Pierce Cannon: a long drill-cone muzzle with spiral bands
    heavy_base(k, r=0.42)
    barrel(k, "g-steel", 0.18, 0.3, 1.0, 0.2, seg=40)
    cone(k, "g-steel", 0.24, 0.95, 1.66, 0.05, I4, 40)
    for i in range(4):
        k.torus("g-brass", 0.21 - i * 0.045, 0.025, Tr(0, 1.05 + i * 0.14, 0) @ Rx(0.25))
    return [(1.66, 0.0)]


def p2010(k):  # Exploding Pierce Cannon: a red charge bulb before the drill cone
    heavy_base(k, r=0.42)
    barrel(k, "g-steel", 0.17, 0.3, 0.8, 0.19, seg=40)
    k.sphere("g-red", 0.3, Tr(0, 0.95, 0), 40)
    for y in (0.82, 1.08):
        k.torus("g-steel", 0.27, 0.035, Tr(0, y, 0))
    cone(k, "g-steel", 0.2, 1.12, 1.62, 0.05, I4, 40)
    return [(1.62, 0.0)]


def p2014(k):  # Mega Cannon: a square breech block, recoil cylinders along the barrel
    box_housing(k, "g-steel", 0.92, 0.72, 0.42, -0.4)
    barrel(k, "g-steel", 0.22, 0.0, 1.34, 0.26, seg=40)
    for s in (-1, 1):
        k.lathe("g-mid", [(-0.05, 0.0), (-0.05, 0.1), (0.85, 0.1), (0.85, 0.0)], Tr(s * 0.34, 0, 0.02), 24)
        k.lathe("g-steel", [(0.6, 0.0), (0.6, 0.075), (1.05, 0.075), (1.05, 0.0)], Tr(s * 0.34, 0, 0.02), 24)
    k.box("g-brass", (0.84, 0.1, 0.14), Tr(0, 1.0, 0))
    brake(k, "g-steel", 1.42, 0.6, 0.28)
    return [(1.56, 0.0)]


def p2016(k):  # Ricochet Gun: brass body, angled deflector wings at the muzzle
    heavy_base(k, key="g-brass", r=0.4)
    barrel(k, "g-steel", 0.17, 0.3, 1.3, 0.21, seg=40)
    # two deflector wings opening forward like a V, rubber bumpers on their tips
    for s in (-1, 1):
        k.box("g-steel", (0.07, 0.52, 0.2), Tr(s * 0.3, 1.28, 0) @ Rz(-s * 0.6))
        k.box("g-mid", (0.09, 0.1, 0.22), Tr(s * 0.16, 1.07, 0) @ Rz(-s * 0.6))
        k.cyl("g-rubber", 0.075, 0.22, Tr(s * 0.45, 1.5, -0.11) @ UP, 16)
    return [(1.3, 0.0)]


def p2023(k):  # Rail Driver: two long rails clamped by copper coil blocks, capacitors behind
    box_housing(k, "g-steel", 0.86, 0.5, 0.3, -0.5, top=None)
    for x in (-0.28, -0.1, 0.1, 0.28):
        k.cyl("g-mid", 0.08, 0.12, Tr(x, -0.56, 0.15) @ UP, 16)
    k.box(ACCENT, (0.7, 0.08, 0.02), Tr(0, -0.36, 0.17))
    for s in (-1, 1):
        k.box("g-steel", (0.12, 2.0, 0.18), Tr(s * 0.17, 0.78, 0))
        k.box("g-brass", (0.05, 1.86, 0.03), Tr(s * 0.17, 0.8, 0.1))
    for i in range(5):
        y = 0.0 + i * 0.32
        k.box("g-copper", (0.62, 0.14, 0.26), Tr(0, y, 0))
        k.box("g-mid", (0.66, 0.03, 0.27), Tr(0, y - 0.075, 0))
    k.box("g-glass", (0.14, 1.7, 0.06), Tr(0, 0.85, -0.02))
    return [(1.78, 0.0)]


def p3004(k):  # Area Burst Cannon: a fat mortar on a round base, red hazard band
    disc(k, "g-mid", 0.55, -0.16, -0.06)
    breech(k, "g-steel", 0.4, -0.5, 0.15)
    k.lathe("g-steel", [(0.05, 0.0), (0.05, 0.3), (0.85, 0.32), (0.88, 0.38), (1.02, 0.38), (1.02, 0.28), (0.85, 0.24), (0.85, 0.0)], I4, 48)
    k.torus("g-red", 0.33, 0.045, Tr(0, 0.5, 0))
    k.torus(ACCENT, 0.39, 0.05, Tr(0, -0.25, 0))
    return [(1.02, 0.0)]


def p3008(k):  # Massive Cannon: a wide armoured shoulder, a fat sleeved barrel, a huge round muzzle bell
    heavy_base(k, r=0.48, y0=-0.78)
    # sloped armour shoulders spreading sideways from the breech: a wide wedge from above
    for s in (-1, 1):
        k.box("g-mid", (0.5, 0.62, 0.3), Tr(s * 0.5, -0.3, 0) @ Rz(s * 0.35))
        k.box("g-steel", (0.44, 0.08, 0.32), Tr(s * 0.58, -0.02, 0) @ Rz(s * 0.35))
        rivets(k, [(s * (0.42 + j * 0.12), -0.46 + j * 0.05, 0.16) for j in range(4)], 0.026, "g-steel")
    k.lathe("g-mid", [(0.3, 0.0), (0.3, 0.32), (0.85, 0.32), (0.85, 0.0)], I4, 48)  # thermal sleeve
    for y in (0.4, 0.6, 0.8):
        k.torus("g-brass", 0.33, 0.035, Tr(0, y, 0))
    barrel(k, "g-steel", 0.24, 0.8, 1.3, 0.26, seg=48)
    # a fat round muzzle bell with dark slots
    k.lathe("g-steel", [(1.18, 0.0), (1.18, 0.3), (1.24, 0.4), (1.52, 0.4), (1.58, 0.33), (1.58, 0.0)], I4, 48)
    for y in (1.3, 1.42):
        k.torus("g-rubber", 0.405, 0.025, Tr(0, y, 0), 48)
    return [(1.58, 0.0)]


def p3017(k):  # Apocalypse Cannon: finned barrel with a glowing red core, crowned muzzle
    heavy_base(k, key="g-mid", r=0.5, y0=-0.74)
    k.torus("g-brass", 0.5, 0.05, Tr(0, 0.1, 0))
    barrel(k, "g-steel", 0.22, 0.3, 1.36, 0.27, seg=48)
    for s in (-1, 1):
        k.box("g-steel", (0.16, 0.9, 0.06), Tr(s * 0.32, 0.78, 0))
    for y in (0.5, 0.75, 1.0):
        k.torus("g-red", 0.23, 0.035, Tr(0, y, 0), 40)
    for i in range(6):
        a = 2 * math.pi * i / 6
        k.box("g-steel", (0.08, 0.18, 0.08), Tr(0.27 * math.sin(a), 1.45, 0.27 * math.cos(a)))
    return [(1.55, 0.0)]


def p3018(k):  # Cluster Barrage: a revolver drum of shells, a bundle of tubes
    k.lathe("g-steel", [(-0.18, 0.0), (-0.18, 0.44), (0.16, 0.44), (0.16, 0.0)], Tr(0, -0.3, 0) @ UP, 48)
    for x, y, _ in ring_pts(6, 0.27, 0.0):
        k.cyl("g-brass", 0.09, 0.03, Tr(x, -0.3 + y, 0.15), 20)
    k.cyl(ACCENT, 0.1, 0.03, Tr(0, -0.3, 0.15), 20)
    for x in (-0.15, 0.0, 0.15):
        barrel(k, "g-steel", 0.075, 0.1, 1.38, 0.09, Tr(x, 0, 0), 20)
    for y in (0.4, 0.9, 1.25):
        k.box("g-mid", (0.46, 0.07, 0.2), Tr(0, y, 0))
    return [(1.38, 0.0)]


def p4016(k):  # Heavy Cannon (enemy): cast iron, saw-toothed side plates, a jaw of spikes at the muzzle
    heavy_base(k, key="g-iron", seg=8)
    barrel(k, "g-iron", 0.2, 0.32, 1.3, 0.25, seg=12)
    # a jaw: four big spikes splayed out flat round the muzzle, seen clearly from above
    for a in (-1.0, -0.45, 0.45, 1.0):
        cone(k, "g-iron", 0.07, 0.1, 0.5, 0.01, Tr(0, 1.2, 0) @ radial(a), 8)
    # saw-toothed plates along both sides of the breech
    for s in (-1, 1):
        k.box("g-iron", (0.1, 0.8, 0.3), Tr(s * 0.5, -0.2, 0))
        for i in range(4):
            cone(k, "g-iron", 0.07, 0.04, 0.26, 0.01, Tr(s * 0.5, -0.5 + i * 0.2, 0) @ radial(s * math.pi / 2), 8)
        rivets(k, [(s * 0.5, -0.5 + i * 0.2, 0.16) for i in range(4)])
    for y in (0.6, 0.9):
        k.torus("g-iron", 0.22, 0.04, Tr(0, y, 0), 12)
    return [(1.3, 0.0)]


def p4019(k):  # Spin-Fire: a four-blade rotor at the muzzle
    heavy_base(k, key="g-iron", r=0.42, seg=10)
    barrel(k, "g-iron", 0.18, 0.3, 1.1, 0.2, seg=12)
    # a flat rotor at the muzzle: a hub and four curved vanes, a pinwheel seen from above
    disc(k, "g-mid", 0.24, -0.08, 0.1, Tr(0, 1.3, 0), 24)
    for i in range(4):
        a = math.pi / 4 + i * math.pi / 2
        # a vane from the hub outwards, swept back like a pinwheel arm
        k.box("g-iron", (0.13, 0.4, 0.09), Tr(0, 1.3, 0) @ radial(a) @ Rz(-0.35) @ Tr(0, 0.36, 0))
    k.cyl(ACCENT, 0.12, 0.03, Tr(0, 1.3, 0.1) @ UP, 16)
    rivets(k, [(x, 1.3 + y, z) for x, y, z in ring_pts(4, 0.17, 0.11)], 0.022)
    return [(1.3, 0.0)]


# --------------------------------------------------------- 3 machine gun ----


def p2003(k):  # Machine Gun
    pl.housing(k, "g-steel", (0.42, 0.7, 0.3), Tr(0, -0.2, 0), vents=0, bolts=False)
    k.box(ACCENT, (0.3, 0.42, 0.03), Tr(0, -0.22, 0.165))
    k.cyl("g-mid", 0.27, 0.26, Tr(0.36, -0.2, -0.14) @ UP, 40)
    k.torus("g-brass", 0.27, 0.03, Tr(0.36, -0.2, 0.11) @ UP, 48)
    k.lathe("g-steel", [(0.12, 0.0), (0.12, 0.17), (0.85, 0.17), (0.9, 0.13), (0.9, 0.0)], I4, 32)
    for i in range(5):
        k.torus("g-mid", 0.175, 0.024, Tr(0, 0.22 + i * 0.14, 0))
    barrel(k, "g-steel", 0.12, 0.85, 1.6, 0.16)
    return [(1.6, 0.0)]


def p2004(k):  # Super Machine Gun: a rotary cluster between two front plates, two drums
    pl.housing(k, "g-steel", (0.46, 0.62, 0.32), Tr(0, -0.3, 0), vents=0, bolts=False)
    k.box(ACCENT, (0.34, 0.3, 0.03), Tr(0, -0.32, 0.175))
    for s in (-1, 1):
        k.cyl("g-mid", 0.24, 0.24, Tr(s * 0.42, -0.3, -0.12) @ UP, 40)
        k.torus("g-brass", 0.24, 0.03, Tr(s * 0.42, -0.3, 0.12) @ UP, 48)
    for x in (-0.13, 0.0, 0.13):
        barrel(k, "g-steel", 0.075, 0.0, 1.55, 0.09, Tr(x, 0, 0.04 if x == 0 else 0), 20)
    for y in (0.15, 0.75, 1.3):
        k.lathe("g-mid", [(y, 0.0), (y, 0.26), (y + 0.06, 0.26), (y + 0.06, 0.0)], I4, 40)
    return [(1.55, 0.0)]


def p4017(k):  # Machine Gun (enemy): iron receiver, box magazine, belt, perforated jacket
    k.box("g-iron", (0.44, 0.74, 0.3), Tr(0, -0.22, 0))
    k.box(ACCENT, (0.3, 0.2, 0.03), Tr(0, -0.4, 0.165))
    rivets(k, [(sx * 0.18, -0.22 + sy * 0.3, 0.16) for sx in (-1, 1) for sy in (-1, 1)])
    k.box("g-iron", (0.36, 0.3, 0.26), Tr(0.4, -0.12, -0.02))
    hose(k, "g-brass", [(0.25, -0.02, 0.1), (0.3, 0.1, 0.12), (0.18, 0.18, 0.1)], 0.04)
    k.lathe("g-iron", [(0.12, 0.0), (0.12, 0.18), (0.95, 0.18), (0.95, 0.0)], I4, 12)
    for i in range(5):
        for s in (-1, 1):
            k.cyl("g-rubber", 0.04, 0.03, Tr(s * 0.07, 0.25 + i * 0.15, 0.17), 10)
    barrel(k, "g-iron", 0.12, 0.9, 1.45, 0.14, seg=10)
    cone(k, "g-iron", 0.12, 1.4, 1.6, 0.2, I4, 10)
    return [(1.6, 0.0)]


def p7002(k):  # Ally Machine Gun: white streamlined body, a round drum on top
    k.lathe("g-white", [(-0.55, 0.0), (-0.52, 0.16), (-0.3, 0.26), (0.25, 0.24), (0.5, 0.12), (0.55, 0.0)], I4, 48)
    k.cyl("g-white", 0.24, 0.12, Tr(0, -0.15, 0.18) @ UP, 48)
    k.cyl(ACCENT, 0.18, 0.02, Tr(0, -0.15, 0.3) @ UP, 40)
    k.torus("g-gun", 0.24, 0.025, Tr(0, -0.15, 0.3) @ UP, 40)  # steel drum rim
    k.cyl("g-steel", 0.05, 0.04, Tr(0, -0.15, 0.32) @ UP, 16)
    for y in (-0.38, 0.32):
        k.torus("g-gun", 0.25 if y < 0 else 0.2, 0.025, Tr(0, y, 0))  # steel body bands
    for s in (-1, 1):
        k.box("g-gun", (0.06, 0.4, 0.08), Tr(s * 0.25, -0.05, 0.02))  # side rails
    k.lathe("g-steel", [(0.45, 0.0), (0.45, 0.14), (1.05, 0.14), (1.05, 0.0)], I4, 32)
    for i in range(4):
        k.torus("g-mid", 0.145, 0.02, Tr(0, 0.55 + i * 0.13, 0))
    barrel(k, "g-steel", 0.1, 1.0, 1.55, 0.14)
    return [(1.55, 0.0)]


def p2015(k):  # Bubble Thrower: a brass pressure tank, hose-wrapped barrel, a wide bell
    k.lathe("g-brass", [(-0.2, 0.0), (-0.2, 0.36), (0.2, 0.38), (0.24, 0.3), (0.26, 0.0)], Tr(0, -0.45, 0) @ UP, 48)
    k.torus(ACCENT, 0.37, 0.05, Tr(0, -0.45, 0.05) @ UP, 48)
    k.cyl("g-steel", 0.08, 0.12, Tr(0, -0.45, 0.25) @ UP, 20)
    barrel(k, "g-steel", 0.13, -0.1, 1.0, 0.14)
    k.lathe("g-brass", [(0.9, 0.0), (0.9, 0.14), (1.2, 0.22), (1.4, 0.38), (1.44, 0.4), (1.44, 0.34), (1.25, 0.18), (1.0, 0.0)], I4, 48)
    hose(k, "g-rubber", [(0.15 * math.cos(t * 0.9), -0.05 + t * 0.07, 0.15 * math.sin(t * 0.9)) for t in range(14)], 0.035)
    for x, y, r in ((0.12, 1.55, 0.08), (-0.18, 1.6, 0.06), (0.0, 1.7, 0.07)):
        k.sphere("g-glass", r, Tr(x, y, 0), 16)
    return [(1.44, 0.0)]


# ---------------------------------------------------------------- 4 twin ----


def twin_bank(k, key, xs, rr, length, housing_key, rough=False, brass=True, lengths=None):
    width = (max(xs) - min(xs)) + 2 * rr + 0.18
    k.box(housing_key, (width, 0.62, 0.3), Tr(0, -0.22, 0))
    k.box("g-mid", (width * 0.82, 0.5, 0.03), Tr(0, -0.22, 0.16))
    k.box(ACCENT, (width * 0.7, 0.14, 0.02), Tr(0, -0.36, 0.185))
    if rough:
        rivets(k, [(sx * width * 0.42, -0.22 + sy * 0.25, 0.16) for sx in (-1, 1) for sy in (-1, 0, 1)])
    out = []
    for i, x in enumerate(xs):
        L = lengths[i] if lengths else length
        barrel(k, key, rr, 0.0, L, rr * 1.35, Tr(x, 0, 0), 12 if rough else 24)
        out.append((L, x))
    for y in (0.55, 0.95):
        k.box("g-iron" if rough else ("g-brass" if brass else "g-mid"), (width - 0.06, 0.06, 0.08), Tr(0, y, 0))
    return out


def p2005(k):  # Dual Large MG: two thick jacketed barrels, a box magazine on each side
    out = []
    k.box("g-steel", (0.6, 0.66, 0.32), Tr(0, -0.25, 0))
    k.box(ACCENT, (0.4, 0.2, 0.03), Tr(0, -0.4, 0.175))
    for s in (-1, 1):
        k.lathe("g-steel", [(0.05, 0.0), (0.05, 0.16), (1.0, 0.16), (1.0, 0.0)], Tr(s * 0.2, 0, 0), 32)
        for i in range(5):
            k.torus("g-mid", 0.165, 0.022, Tr(s * 0.2, 0.15 + i * 0.17, 0))
        barrel(k, "g-steel", 0.1, 0.95, 1.55, 0.15, Tr(s * 0.2, 0, 0), 24)
        k.box("g-brass", (0.26, 0.42, 0.26), Tr(s * 0.52, -0.25, -0.02))
        out.append((1.55, s * 0.2))
    return out


def p2006(k):  # 2 Parallel: two round cannons set wide apart, joined by a yoke
    out = []
    for s in (-1, 1):
        x = s * 0.3
        breech(k, "g-steel", 0.24, -0.55, 0.05, Tr(x, 0, 0), 32)
        k.torus(ACCENT, 0.235, 0.04, Tr(x, -0.3, 0), 32)
        barrel(k, "g-steel", 0.1, 0.0, 1.4, 0.14, Tr(x, 0, 0), 24)
        k.torus("g-brass", 0.11, 0.025, Tr(x, 0.7, 0), 24)
        out.append((1.4, x))
    k.box("g-mid", (0.6, 0.22, 0.16), Tr(0, -0.15, 0))  # the yoke between them
    k.cyl("g-brass", 0.1, 0.06, Tr(0, -0.15, 0.06) @ UP, 24)  # pivot
    k.box("g-mid", (0.68, 0.06, 0.1), Tr(0, 0.9, 0))  # front tie bar
    return out


def p2022(k):  # 3 Parallel: three barrels inside one long vented jacket, a brass muzzle plate
    out = twin_bank(k, "g-steel", [-0.22, 0.0, 0.22], 0.09, 1.42, "g-steel", brass=False)
    k.box("g-steel", (0.74, 0.86, 0.26), Tr(0, 0.62, 0))  # the jacket: a long flat block
    for i in range(5):
        k.box("g-rubber", (0.5, 0.05, 0.02), Tr(0, 0.32 + i * 0.15, 0.13))  # vent slots
    k.box("g-brass", (0.78, 0.1, 0.3), Tr(0, 1.08, 0))
    rivets(k, [(sx * 0.32, 0.25 + sy * 0.38 + 0.37, 0.13) for sx in (-1, 1) for sy in (-1, 1)], 0.026, "g-brass")
    return out


def p4005(k):  # 3 Parallel (enemy): iron, uneven barrels, crude straps, saw teeth behind
    out = twin_bank(k, "g-iron", [-0.27, 0.0, 0.27], 0.11, 1.4, "g-iron", rough=True, lengths=[1.25, 1.42, 1.32])
    for i in range(5):
        cone(k, "g-iron", 0.07, -0.5, -0.72, 0.01, Tr(-0.28 + i * 0.14, 0, 0), 8)
    return out


def p4006(k):  # 5 Parallel: five little basic cannons glued side by side, strapped
    out = []
    for i in range(5):
        x = (i - 2) * 0.2
        k.sphere("g-iron", 0.12, Tr(x, -0.32, 0), 16)
        barrel(k, "g-iron", 0.075, -0.3, 1.3, 0.1, Tr(x, 0, 0), 12)
        out.append((1.3, x))
    for y in (-0.15, 0.35):
        k.box("g-iron", (1.04, 0.09, 0.2), Tr(0, y, 0))
        rivets(k, [(-0.5 + j * 0.25, y, 0.1) for j in range(5)])
    k.box(ACCENT, (0.9, 0.06, 0.03), Tr(0, 0.35, 0.115))
    k.box("g-yellow", (0.3, 0.12, 0.02), Tr(0.25, -0.15, 0.11))
    return out


# -------------------------------------------------------------- 5 spread ----


def spread_fan(k, angles, rr, length, housing_key, barrel_key, rough=False, flare=False, round_hub=False, lengths=None):
    w = 0.6 if len(angles) == 3 else 0.74
    if round_hub:
        # enemy: a fat round iron drum instead of a box, a ram spike at its back
        k.lathe(housing_key, [(-0.16, 0.0), (-0.16, 0.42), (0.12, 0.4), (0.14, 0.0)], Tr(0, -0.12, 0) @ UP, 10)
        k.cyl(ACCENT, 0.2, 0.03, Tr(0, -0.12, 0.13) @ UP, 10)
        rivets(k, ring_pts(8, 0.34, 0.13, 0.2), 0.03)
        cone(k, housing_key, 0.12, 0.3, 0.82, 0.01, Tr(0, -0.12, 0) @ radial(math.pi), 8)
    else:
        k.box(housing_key, (w, 0.56, 0.3), Tr(0, -0.26, 0))
        k.box("g-mid", (w * 0.8, 0.44, 0.03), Tr(0, -0.26, 0.16))
        k.box(ACCENT, (w * 0.62, 0.14, 0.02), Tr(0, -0.4, 0.18))
        disc(k, "g-mid", 0.3, -0.1, 0.12, Tr(0, 0.02, 0))
    out = []
    for i, a in enumerate(angles):
        t = math.radians(a)
        length = lengths[i] if lengths else length
        P = Tr(0, 0.02, 0) @ radial(t)
        barrel(k, barrel_key, rr, 0.0, length, rr * 1.35, P, 12 if rough else 24)
        if flare:
            k.lathe(barrel_key, [(length - 0.2, 0.0), (length - 0.2, rr), (length, rr * 1.9), (length, 0.0)], P, 12)
        k.torus("g-iron" if rough else "g-brass", rr * 1.1, 0.024, P @ Tr(0, 0.45, 0), 24)
        f, s = tip(t, length)
        out.append((round(0.02 + f, 3), round(s, 3)))
    return out


def p2007(k):  # 3 Spread
    return spread_fan(k, (-20, 0, 20), 0.125, 1.18, "g-steel", "g-steel")


def p2008(k):  # 5 Spread: thicker barrels over a big brass fan plate
    k.lathe("g-brass", [(-0.04, 0.0), (-0.04, 0.72), (0.02, 0.7), (0.02, 0.0)], Tr(0, 0.1, -0.12) @ UP, 64)
    return spread_fan(k, (-32, -16, 0, 16, 32), 0.12, 1.22, "g-steel", "g-steel")


def p4004(k):  # 3 Spread (enemy): iron, splayed wide, flared trumpet ends
    # a round drum with a back spike, three short barrels splayed wide, big trumpet ends
    return spread_fan(k, (-42, 0, 42), 0.12, 1.0, "g-iron", "g-iron", rough=True, flare=True, round_hub=True)


def p4007(k):  # 5 Spread (enemy): a round drum, five uneven barrels splayed very wide, spikes between
    out = spread_fan(k, (-55, -27, 0, 27, 55), 0.1, 1.08, "g-iron", "g-iron", rough=True, round_hub=True, lengths=(0.8, 1.05, 1.2, 0.95, 0.85))
    for a in (-41, -13, 13, 41):
        cone(k, "g-iron", 0.06, 0.4, 0.72, 0.01, Tr(0, 0.02, 0) @ radial(math.radians(a)), 8)
    return out


# ---------------------------------------------------------------- 6 beam ----


def p2017(k):  # Beam Cannon: a coil core between two long rails that end in a fork holding a glass lens
    breech(k, "g-steel", 0.3, -0.55, 0.15)
    k.lathe("g-mid", [(0.1, 0.0), (0.1, 0.15), (0.95, 0.15), (1.0, 0.1), (1.0, 0.0)], I4, 32)
    for i in range(4):
        k.torus("g-brass", 0.19, 0.04, Tr(0, 0.25 + i * 0.18, 0))
    # two rails running past the core and splaying into an open fork, no horn
    for s in (-1, 1):
        k.box("g-steel", (0.08, 1.0, 0.12), Tr(s * 0.26, 0.6, 0))
        k.box("g-steel", (0.08, 0.5, 0.12), Tr(s * 0.26, 1.1, 0) @ Rz(-s * 0.28) @ Tr(0, 0.2, 0))
        k.sphere("g-glass", 0.06, Tr(s * 0.38, 1.52, 0.02), 12)  # emitter tips
        k.box("g-mid", (0.2, 0.06, 0.08), Tr(s * 0.15, 1.15, 0))  # lens clamps
    k.sphere("g-glass", 0.15, Tr(0, 1.18, 0.02), 32)
    k.torus("g-brass", 0.16, 0.03, Tr(0, 1.18, 0.02), 32)
    k.torus(ACCENT, 0.3, 0.04, Tr(0, -0.2, 0))
    return [(1.5, 0.0)]


def p2024(k):  # Prism Beam: a big glass prism splits the beam in three
    breech(k, "g-steel", 0.34, -0.6, 0.15)
    k.torus(ACCENT, 0.33, 0.045, Tr(0, -0.3, 0))
    k.lathe("g-mid", [(0.1, 0.0), (0.1, 0.15), (0.65, 0.15), (0.65, 0.0)], I4, 32)
    for i in range(3):
        k.torus("g-brass", 0.19, 0.04, Tr(0, 0.22 + i * 0.16, 0))
    P = Tr(0, 0.98, 0) @ UP
    # a cut prism: faceted top (a low pyramid) in a steel frame with corner clamps
    k.lathe("g-glass", [(-0.14, 0.0), (-0.14, 0.42), (0.1, 0.42), (0.2, 0.2), (0.22, 0.0)], P, 3)
    k.lathe("g-steel", [(-0.17, 0.0), (-0.17, 0.46), (-0.12, 0.46), (-0.12, 0.0)], P, 3)
    corners = [P @ Vector((0.44 * math.cos(2 * math.pi * i / 3), 0.11, 0.44 * math.sin(2 * math.pi * i / 3))) for i in range(3)]
    k.tube("g-steel", [tuple(c) for c in corners], 0.03, seg=8, closed=True)
    for c in corners:
        k.sphere("g-brass", 0.06, Tr(*c), 12)
    out = []
    for a in (-35, 0, 35):
        t = math.radians(a)
        cone(k, "g-steel", 0.08, 0.3, 0.52, 0.05, Tr(0, 0.98, 0) @ radial(t), 16)
        f, s = tip(t, 0.52)
        out.append((round(0.98 + f, 3), round(s, 3)))
    return out


# ------------------------------------------------------- 7 burst / area ----


def ports(k, key, n, r0, r1, rr, phase=0.0, seg=20, rough=False):
    out = []
    for i in range(n):
        a = phase + 2 * math.pi * i / n
        barrel(k, key, rr, r0, r1, rr * 1.4, radial(a), 10 if rough else seg)
        out.append(tuple(round(v, 3) for v in tip(a, r1)))
    return out


def p3001(k):  # Sticky Burst: an amber goo dome, nozzles each holding a goo blob
    disc(k, "g-steel", 0.6, -0.15, 0.06)
    k.torus("g-brass", 0.52, 0.04, Tr(0, 0, 0.06) @ UP, 64)
    dome(k, "g-amber", 0.36, 0.06)
    k.torus(ACCENT, 0.38, 0.04, Tr(0, 0, 0.05) @ UP, 48)
    out = ports(k, "g-steel", 8, 0.5, 0.78, 0.09)
    for f, s in out:
        k.sphere("g-amber", 0.1, Tr(s * 1.08, f * 1.08, 0), 16)
    return out


def p3002(k):  # Stun Burst: a copper coil tower, four arms with glass electrodes
    disc(k, "g-steel", 0.42, -0.15, 0.04)
    for i in range(4):
        k.torus("g-copper", 0.2, 0.04, Tr(0, 0, 0.06 + i * 0.07) @ UP, 32)
    k.sphere(ACCENT, 0.13, Tr(0, 0, 0.34), 24)
    out = []
    for i in range(4):
        a = math.pi / 4 + i * math.pi / 2
        k.box("g-steel", (0.08, 0.5, 0.08), radial(a) @ Tr(0, 0.45, 0.05))
        f, s = tip(a, 0.75)
        k.sphere("g-glass", 0.14, Tr(s, f, 0.05), 24)
        out.append((round(f, 3), round(s, 3)))
    return out


def p3003(k):  # Area Burst: a toothed shock disc round a red dome
    disc(k, "g-steel", 0.66, -0.12, 0.08, seg=64)
    for i in range(12):
        a = 2 * math.pi * i / 12
        k.box("g-steel", (0.14, 0.2, 0.16), radial(a) @ Tr(0, 0.72, -0.02))
    k.torus("g-brass", 0.56, 0.035, Tr(0, 0, 0.08) @ UP, 64)
    dome(k, "g-red", 0.34, 0.08)
    k.torus(ACCENT, 0.36, 0.04, Tr(0, 0, 0.08) @ UP, 48)
    return [tuple(round(v, 3) for v in tip(2 * math.pi * i / 12, 0.82)) for i in range(12)]


def p3005(k):  # Star Burst: a five-point star with a gem in the middle
    for i in range(5):
        a = 2 * math.pi * i / 5
        k.lathe("g-brass", [(0.0, 0.0), (0.0, 0.26), (0.86, 0.02), (0.88, 0.0)], radial(a) @ Sc(1, 1, 0.5), 4)
        # a raised gunmetal ridge along each point, a dark vent near its root
        k.box("g-gun", (0.04, 0.5, 0.03), radial(a) @ Tr(0, 0.5, 0.1) @ Rx(-0.2))
        k.box("g-rubber", (0.12, 0.05, 0.02), radial(a) @ Tr(0, 0.36, 0.11))
    rivets(k, ring_pts(5, 0.4, 0.07, math.pi / 5), 0.025, "g-steel")
    disc(k, "g-gun", 0.32, -0.08, 0.06)
    k.sphere("g-glass", 0.2, Tr(0, 0, 0.1), 6)
    k.torus(ACCENT, 0.3, 0.035, Tr(0, 0, 0.07) @ UP, 48)
    return [tuple(round(v, 3) for v in tip(2 * math.pi * i / 5, 0.88)) for i in range(5)]


def p3014(k):  # Bubble Whip: a hub with a long beaded whip coiled round it
    disc(k, "g-steel", 0.3, -0.1, 0.08)
    dome(k, ACCENT, 0.2, 0.08)
    pts = []
    n = 40
    for i in range(n):
        t = i / (n - 1)
        a = -0.3 + t * 2 * math.pi * 1.35
        rad = 0.3 + 0.55 * t
        pts.append((rad * math.sin(a), rad * math.cos(a), 0.0))
    k.tube("g-rubber", pts, 0.06, seg=12, taper=lambda t: 1.0 - 0.35 * t)
    for i in range(3, n, 5):
        x, y, _ = pts[i]
        k.sphere("g-glass", 0.07, Tr(x, y, 0.03), 12)
    x, y, _ = pts[-1]
    k.sphere("g-brass", 0.08, Tr(x, y, 0), 16)
    return [(round(y, 3), round(x, 3))]


def p4008(k):  # 360 Spread (enemy): an iron ring with twelve short barrels, riveted
    k.lathe("g-iron", [(-0.15, 0.0), (-0.15, 0.6), (0.1, 0.58), (0.1, 0.0)], UP, 12)
    rivets(k, ring_pts(12, 0.5, 0.11, math.pi / 12))
    dome(k, "g-iron", 0.3, 0.1)
    k.torus(ACCENT, 0.32, 0.04, Tr(0, 0, 0.1) @ UP, 12)
    return ports(k, "g-iron", 12, 0.5, 0.88, 0.075, rough=True)


def p4015(k):  # Rotating Machine Gun (enemy): four MG barrels set as a pinwheel, box magazines
    k.lathe("g-iron", [(-0.15, 0.0), (-0.15, 0.36), (0.12, 0.34), (0.12, 0.0)], UP, 10)
    k.cyl(ACCENT, 0.18, 0.03, Tr(0, 0, 0.12) @ UP, 20)
    out = []
    for i in range(4):
        a = i * math.pi / 2
        P = radial(a) @ Tr(0.16, 0, 0)
        k.lathe("g-iron", [(0.2, 0.0), (0.2, 0.11), (0.62, 0.11), (0.62, 0.0)], P, 10)
        barrel(k, "g-iron", 0.07, 0.6, 0.9, 0.09, P, 10)
        k.box("g-iron", (0.2, 0.22, 0.18), P @ Tr(-0.17, 0.4, 0))
        fx, fy = 0.9 * math.cos(a) - 0.16 * math.sin(a), 0.9 * math.sin(a) + 0.16 * math.cos(a)
        out.append((round(fx, 3), round(fy, 3)))
    return out


# ------------------------------------------------------------ 8 launcher ----


def p3009(k):  # Seekers: two finned seeker missiles on a launch rail
    k.box("g-steel", (0.52, 0.5, 0.2), Tr(0, -0.4, -0.04))
    k.box(ACCENT, (0.34, 0.16, 0.02), Tr(0, -0.5, 0.075))
    out = []
    for x in (-0.17, 0.17):
        k.box("g-mid", (0.06, 1.0, 0.06), Tr(x, 0.2, -0.09))
        missile(k, "g-steel", "g-red", 0.1, -0.3, 1.05, Tr(x, 0, 0))
        out.append((1.05, x))
    return out


def p3013(k):  # Doomsday Infector: a green vial in a brass cage, a syringe nose
    k.lathe("g-green", [(-0.55, 0.0), (-0.55, 0.18), (-0.45, 0.3), (0.3, 0.3), (0.42, 0.18), (0.42, 0.0)], I4, 40)
    for y in (-0.42, -0.05, 0.3):
        k.torus("g-brass", 0.31, 0.035, Tr(0, y, 0))
    for s in (-1, 1):
        k.box("g-brass", (0.05, 0.9, 0.05), Tr(s * 0.31, -0.08, 0))
    k.torus(ACCENT, 0.31, 0.04, Tr(0, 0.12, 0))
    cone(k, "g-steel", 0.16, 0.4, 0.62, 0.1, I4, 24)
    cone(k, "g-steel", 0.07, 0.6, 1.15, 0.03, I4, 16)
    return [(1.15, 0.0)]


def p3015(k):  # Rocket Launcher: a wide pod, five rocket noses in a row
    k.box("g-steel", (1.1, 1.0, 0.3), Tr(0, 0.15, 0))
    k.box(ACCENT, (0.9, 0.22, 0.03), Tr(0, -0.22, 0.165))
    out = []
    for i in range(5):
        x = (i - 2) * 0.21
        k.lathe("g-steel", [(-0.25, 0.0), (-0.25, 0.09), (0.66, 0.09), (0.66, 0.0)], Tr(x, 0, 0.1), 24)
        k.lathe("g-mid", [(0.63, 0.0), (0.63, 0.1), (0.68, 0.1), (0.68, 0.0)], Tr(x, 0, 0), 24)
        k.lathe("g-red", [(0.64, 0.0), (0.64, 0.085), (0.76, 0.075), (0.86, 0.04), (0.9, 0.0)], Tr(x, 0, 0), 20)
        out.append((0.9, x))
    for y in (0.0, 0.4):
        k.box("g-brass", (1.14, 0.05, 0.26), Tr(0, y, 0.04))
    return out


def p4002(k):  # Seekers (enemy): a crude iron rack with three seeker drones
    k.box("g-iron", (0.9, 0.36, 0.24), Tr(0, -0.55, 0))
    k.box(ACCENT, (0.6, 0.12, 0.02), Tr(0, -0.6, 0.13))
    for s in (-1, 1):
        k.box("g-iron", (0.07, 1.4, 0.08), Tr(s * 0.42, 0.25, 0))
    out = []
    for i, (x, y) in enumerate(((-0.22, 0.05), (0.22, 0.05), (0.0, 0.62))):
        dome(k, "g-iron", 0.17, 0.0, 0.8, Tr(x, y, 0))
        k.box("g-iron", (0.5, 0.06, 0.04), Tr(x, y - 0.05, 0))
        k.sphere("g-red", 0.06, Tr(x, y + 0.14, 0.04), 12)
        out.append((y + 0.2, x))
    for y in (-0.25, 0.4, 1.0):
        k.box("g-iron", (0.9, 0.06, 0.06), Tr(0, y, 0))
    rivets(k, [(s * 0.42, y, 0.05) for s in (-1, 1) for y in (-0.25, 0.4, 1.0)])
    return out


def orbit(k, ring_key, seek_body, seek_nose, n, rad, hub_key, rough=False):
    k.lathe(hub_key, [(-0.12, 0.0), (-0.12, 0.3), (0.1, 0.28), (0.1, 0.0)], UP, 10 if rough else 40)
    k.cyl(ACCENT, 0.16, 0.03, Tr(0, 0, 0.1) @ UP, 24)
    k.torus(ring_key, rad, 0.035, UP, 12 * n if not rough else 6 * n)
    out = []
    for i in range(n):
        a = 2 * math.pi * i / n
        k.box(ring_key, (0.05, rad - 0.25, 0.04), radial(a) @ Tr(0, 0.25 + (rad - 0.25) / 2, 0))
        P = radial(a) @ Tr(0, rad, 0.06) @ Rz(-math.pi / 2) @ Tr(0, -0.22, 0)
        missile(k, seek_body, seek_nose, 0.075, 0.0, 0.44, P, fin=True)
        f, s = tip(a, rad)
        out.append((round(f, 3), round(s, 3)))
    return out


def p4010(k):  # Orbital Seeker (enemy): no ring: a spiked iron hub, three hooked arms each gripping a seeker
    k.lathe("g-iron", [(-0.12, 0.0), (-0.12, 0.34), (0.12, 0.3), (0.14, 0.0)], UP, 8)
    k.cyl(ACCENT, 0.16, 0.03, Tr(0, 0, 0.13) @ UP, 8)
    rivets(k, ring_pts(6, 0.25, 0.13), 0.028)
    out = []
    for i in range(3):
        a = 2 * math.pi * i / 3
        # a thick arm with an elbow, swept round like a claw
        k.box("g-iron", (0.12, 0.42, 0.1), radial(a) @ Tr(0, 0.48, 0.02))
        k.box("g-iron", (0.1, 0.3, 0.08), radial(a) @ Tr(0, 0.66, 0.02) @ Rz(-0.9) @ Tr(0, 0.15, 0))
        k.sphere("g-iron", 0.07, radial(a) @ Tr(0, 0.68, 0.04), 10)
        # the seeker, held across the arm's end, nose pointing round the orbit
        P = radial(a) @ Tr(0, 0.66, 0.1) @ Rz(-math.pi / 2) @ Tr(0, -0.24, 0)
        missile(k, "g-iron", "g-red", 0.085, 0.0, 0.5, P, fin=True)
        cone(k, "g-iron", 0.06, 0.34, 0.6, 0.01, radial(a + math.pi / 3), 8)  # spike between arms
        f, s = tip(a, 0.66)
        out.append((round(f, 3), round(s, 3)))
    return out


def p5006(k):  # Orbital Seekers: brass ring with four clean seekers
    return orbit(k, "g-brass", "g-steel", ACCENT, 4, 0.7, "g-steel")


def p4012(k):  # Sapper Drone: a quadrotor docked on a pad, a syringe at its nose
    disc(k, "g-iron", 0.5, -0.16, -0.06, seg=8)
    k.box("g-iron", (0.3, 0.4, 0.12), Tr(0, 0.0, 0.02))
    k.box(ACCENT, (0.18, 0.2, 0.02), Tr(0, -0.04, 0.09))
    for i in range(4):
        a = math.pi / 4 + i * math.pi / 2
        k.box("g-iron", (0.06, 0.6, 0.05), radial(a) @ Tr(0, 0.3, 0.04))
        f, s = tip(a, 0.58)
        k.torus("g-mid", 0.17, 0.03, Tr(s, f, 0.06) @ UP, 24)
        k.box("g-iron", (0.04, 0.3, 0.02), Tr(s, f, 0.07) @ Rz(i))
    cone(k, "g-copper", 0.05, 0.2, 0.92, 0.02, I4, 12)
    return [(0.92, 0.0)]


def p4013(k):  # Seeker Carrier: a hexagonal steel carrier, six open launch hatches with seekers
    k.lathe("g-mid", [(-0.16, 0.0), (-0.16, 0.76), (0.1, 0.72), (0.16, 0.5), (0.18, 0.0)], UP, 6)
    k.lathe("g-iron", [(-0.18, 0.0), (-0.18, 0.8), (-0.1, 0.8), (-0.1, 0.0)], UP, 6)  # iron skirt
    out = []
    for i in range(6):
        a = 2 * math.pi * i / 6 + math.pi / 6
        f, s = tip(a, 0.5)
        P = Tr(s, f, 0.16) @ radial(a)
        # a dark square launch well, its hatch lid swung open outwards, a seeker nose inside
        k.box("g-rubber", (0.24, 0.24, 0.06), P)
        k.box("g-iron", (0.28, 0.04, 0.08), P @ Tr(0, -0.14, 0.02))
        k.box("g-iron", (0.26, 0.05, 0.2), P @ Tr(0, 0.16, 0.08) @ Rx(-0.5))  # open lid
        k.cyl("g-iron", 0.025, 0.28, P @ Tr(0.14, 0.13, 0.04) @ Rz(math.pi / 2), 8)  # hinge
        k.sphere("g-red", 0.075, P @ Tr(0, 0.0, 0.05), 14)
        k.box("g-iron", (0.03, 0.62, 0.025), Tr(0, 0, 0.18) @ radial(a + math.pi / 6) @ Tr(0, 0.38, 0))  # seam
        out.append((round(f, 3), round(s, 3)))
    k.cyl("g-iron", 0.24, 0.1, Tr(0, 0, 0.17) @ UP, 6)
    k.cyl(ACCENT, 0.17, 0.03, Tr(0, 0, 0.27) @ UP, 24)
    rivets(k, ring_pts(6, 0.21, 0.27, math.pi / 6), 0.025)
    return out


def p4020(k):  # Rocket Launcher (enemy): one fat round iron drum of rockets, a flared exhaust bell behind
    # the drum: a thick round tube, rockets poking out of its front at uneven lengths
    k.lathe("g-iron", [(-0.35, 0.0), (-0.35, 0.36), (0.7, 0.36), (0.74, 0.32), (0.74, 0.0)], I4, 12)
    k.lathe("g-iron", [(-0.82, 0.0), (-0.82, 0.3), (-0.6, 0.2), (-0.35, 0.22), (-0.35, 0.0)], I4, 12)  # exhaust bell
    k.lathe("g-rubber", [(-0.83, 0.0), (-0.83, 0.24), (-0.8, 0.24), (-0.8, 0.0)], I4, 12)
    for y in (-0.2, 0.25, 0.6):
        k.torus("g-iron", 0.37, 0.045, Tr(0, y, 0), 12)
        rivets(k, [(s * 0.37, y, 0.0) for s in (-1, 1)] + [(0.0, y, 0.37)])
    k.box(ACCENT, (0.3, 0.3, 0.02), Tr(0, 0.02, 0.37))
    out = []
    for (x, z), L in zip(((-0.18, 0.12), (0.18, 0.12), (0.0, 0.2), (-0.2, -0.1), (0.2, -0.1), (0.0, -0.05)), (0.95, 1.05, 1.12, 0.88, 0.92, 1.0)):
        k.lathe("g-iron", [(0.6, 0.0), (0.6, 0.085), (L - 0.12, 0.085), (L - 0.12, 0.0)], Tr(x, 0, z), 10)
        k.lathe("g-red", [(L - 0.15, 0.0), (L - 0.15, 0.08), (L - 0.02, 0.055), (L + 0.06, 0.0)], Tr(x, 0, z), 12)
        out.append((round(L + 0.06, 3), round(x, 3)))
    return out


def p3020(k):  # Singularity: a violet orb held in a three-finger claw
    breech(k, "g-steel", 0.32, -0.6, 0.05)
    k.torus(ACCENT, 0.31, 0.045, Tr(0, -0.3, 0))
    k.sphere("g-violet", 0.4, Tr(0, 0.55, 0), 48)
    for i in range(3):
        a = 2 * math.pi * i / 3 + math.pi / 2
        pts = [(0.48 * math.sin(t) * math.cos(a), 0.05 + 0.5 * (1 - math.cos(t)) + 0.4 * math.sin(t) * 0.0 + 0.48 * t / 2.4, 0.48 * math.sin(t) * math.sin(a)) for t in [j * 0.22 for j in range(11)]]
        k.tube("g-brass", pts, 0.05, seg=10)
    k.torus("g-brass", 0.3, 0.04, Tr(0, 0.12, 0))
    return [(0.98, 0.0)]


def p7003(k):  # Ally Seekers: one big white seeker on a clean pylon
    k.lathe("g-white", [(-0.45, 0.0), (-0.45, 0.2), (0.1, 0.2), (0.3, 0.0)], Tr(0, 0, -0.1), 32)
    for s in (-1, 1):
        k.box("g-gun", (0.06, 0.9, 0.06), Tr(s * 0.17, 0.0, -0.06))  # steel launch rails
    missile(k, "g-white", ACCENT, 0.16, -0.5, 1.2, Tr(0, 0, 0.05))
    fins(k, "g-gun", -0.38, 0.72, 0.16, Tr(0, 0, 0.06), 0.04)  # steel tail fins over the white ones
    k.box("g-gun", (0.06, 0.9, 0.03), Tr(0, 0.15, 0.21))  # a steel spine along the top
    for y in (-0.2, 0.25):
        k.torus("g-gun", 0.165, 0.022, Tr(0, y, 0.05))  # steel clamps round the body
    k.lathe("g-gun", [(-0.58, 0.0), (-0.58, 0.1), (-0.5, 0.13), (-0.5, 0.0)], Tr(0, 0, 0.05), 24)  # exhaust
    k.box("g-white", (0.6, 0.12, 0.03), Tr(0, -0.35, 0.05))
    k.box("g-gun", (0.62, 0.03, 0.035), Tr(0, -0.29, 0.05))
    return [(1.2, 0.0)]


# --------------------------------------------------------- 9 bay / spawner ----


def chute(k, key, y0=0.38, y1=0.9, r=0.2, seg=32):
    k.lathe(key, [(y0, 0.0), (y0, r), (y1 - 0.12, r), (y1 - 0.1, r * 1.2), (y1, r * 1.2), (y1, 0.0)], I4, seg)


def p3007(k):  # Ally Bay: Swarm: a white hexagonal hangar with six round hatches
    k.lathe("g-white", [(-0.16, 0.0), (-0.16, 0.6), (0.14, 0.56), (0.16, 0.0)], Tr(0, -0.1, 0) @ UP, 6)
    k.torus("g-gun", 0.6, 0.03, Tr(0, -0.1, 0.12) @ UP @ Rz(0), 6)  # steel rim round the deck
    for i in range(6):  # seams from the centre to each corner
        k.box("g-gun", (0.03, 0.5, 0.02), Tr(0, -0.1, 0.15) @ radial(i * math.pi / 3) @ Tr(0, 0.28, 0))
    for x, y, _ in ring_pts(6, 0.34, 0.0, math.pi / 6):
        k.torus("g-steel", 0.1, 0.022, Tr(x, -0.1 + y, 0.16) @ UP, 20)
        k.cyl(ACCENT, 0.1, 0.03, Tr(x, -0.1 + y, 0.15), 20)
    k.cyl("g-glass", 0.1, 0.03, Tr(0, -0.1, 0.15), 20)
    chute(k, "g-steel", 0.4, 0.88)
    return [(0.88, 0.0)]


def p3016(k):  # Ally Bay: Mine Layer: a white hangar with a rack of three mines
    k.box("g-white", (0.92, 0.9, 0.3), Tr(0, -0.1, 0))
    k.box("g-gun", (0.76, 0.5, 0.03), Tr(0, -0.05, 0.155))  # steel mine tray
    for s in (-1, 1):
        k.box("g-gun", (0.04, 0.92, 0.32), Tr(s * 0.47, -0.1, 0))  # steel side frames
        k.box("g-gun", (0.94, 0.03, 0.31), Tr(0, -0.1 + s * 0.3, 0))  # seams
    rivets(k, [(sx * 0.4, -0.1 + sy * 0.4, 0.16) for sx in (-1, 1) for sy in (-1, 1)], 0.025, "g-steel")
    k.box(ACCENT, (0.8, 0.14, 0.02), Tr(0, -0.46, 0.16))
    for x in (-0.28, 0.0, 0.28):
        k.sphere("g-mid", 0.13, Tr(x, -0.05, 0.18), 20)
        spikes(k, "g-mid", 6, 0.12, 0.08, 0.035, 0.18)
        k.sphere("g-red", 0.04, Tr(x, -0.05, 0.31), 10)
    chute(k, "g-steel", 0.3, 0.86, 0.17)
    return [(0.86, 0.0)]


def p3019(k):  # Gunship Bay: a long deck with a little gunship parked on it
    k.box("g-steel", (0.64, 1.6, 0.18), Tr(0, 0.12, 0))
    k.box("g-mid", (0.5, 1.5, 0.02), Tr(0, 0.12, 0.1))
    for i in range(6):
        k.box("g-yellow", (0.06, 0.12, 0.01), Tr(0, -0.45 + i * 0.22, 0.115))
    P = Tr(0, 0.05, 0.16)
    k.lathe("g-white", [(-0.4, 0.0), (-0.4, 0.06), (0.2, 0.1), (0.38, 0.0)], P, 24)
    k.box("g-white", (0.84, 0.16, 0.03), P @ Tr(0, 0.02, 0))
    k.box(ACCENT, (0.34, 0.1, 0.03), P @ Tr(0, -0.36, 0.02))
    return [(0.92, 0.0)]


def p4003(k):  # Enemy Spawner: an iron hive dome, ribbed, four red portholes
    dome(k, "g-iron", 0.74, -0.05, 0.62, seg=16)
    for r_ in (0.36, 0.58):  # ribs lying on the dome
        z = -0.05 + 0.74 * 0.62 * math.sqrt(max(0.0, 1 - (r_ / 0.74) ** 2))
        k.torus("g-iron", r_, 0.035, Tr(0, 0, z) @ UP, 16)
    for i in range(8):
        k.box("g-iron", (0.04, 0.32, 0.05), radial(i * math.pi / 4) @ Tr(0, 0.55, 0.22) @ Rx(-0.55))
    for i in range(4):
        a = math.pi / 4 + i * math.pi / 2
        f, s = tip(a, 0.52)
        k.cyl("g-red", 0.1, 0.04, Tr(s, f, 0.26) @ UP, 16)
    k.cyl(ACCENT, 0.16, 0.04, Tr(0, 0, 0.42) @ UP, 16)
    chute(k, "g-iron", 0.55, 1.0, 0.18, 10)
    return [(1.0, 0.0)]


def p4009(k):  # Mine Dropper: a square iron hopper full of spiked mines
    k.lathe("g-iron", [(-0.16, 0.0), (-0.16, 0.46), (0.18, 0.62), (0.18, 0.0)], Tr(0, -0.1, 0) @ UP @ Rz(0) @ pl.Ry(math.pi / 4), 4)
    for x, y in ((-0.16, -0.24), (0.16, -0.24), (-0.16, 0.06), (0.16, 0.06)):
        k.sphere("g-iron", 0.13, Tr(x, y, 0.12), 16)
        for j in range(4):
            cone(k, "g-iron", 0.035, 0.11, 0.2, 0.0, Tr(x, y, 0.12) @ radial(j * math.pi / 2 + 0.4), 6)
    k.box(ACCENT, (0.6, 0.08, 0.02), Tr(0, -0.46, 0.19))
    chute(k, "g-iron", 0.3, 0.86, 0.18, 8)
    return [(0.86, 0.0)]


def p4021(k):  # Seeker Mine Dropper: an octagonal hopper, finned mines with red eyes
    k.lathe("g-iron", [(-0.16, 0.0), (-0.16, 0.52), (0.16, 0.6), (0.16, 0.0)], Tr(0, -0.1, 0) @ UP, 8)
    for x, y in ((-0.2, -0.2), (0.2, -0.2), (0.0, 0.12)):
        dome(k, "g-mid", 0.14, 0.14, 0.8, Tr(x, y, 0))
        k.box("g-mid", (0.38, 0.05, 0.03), Tr(x, y, 0.15))
        k.sphere("g-red", 0.045, Tr(x, y + 0.1, 0.22), 10)
    k.box(ACCENT, (0.5, 0.08, 0.02), Tr(0, -0.5, 0.17))
    chute(k, "g-iron", 0.4, 0.92, 0.17, 8)
    return [(0.92, 0.0)]


def p4022(k):  # Seeker Mine Pod: a sealed iron sphere studded with mines round its waist
    k.sphere("g-iron", 0.5, I4, 16)
    k.torus(ACCENT, 0.5, 0.045, UP, 16)
    for x, y, _ in ring_pts(8, 0.62, 0.0, math.pi / 8):
        k.sphere("g-mid", 0.13, Tr(x, y, 0), 16)
        k.sphere("g-red", 0.04, Tr(x, y, 0.12), 10)
    return [(0.75, 0.0)]


# ------------------------------------------------------- 10 utility device ----


def p3010(k):  # Shield: a curved shield plate in front of an emitter dome
    disc(k, "g-steel", 0.34, -0.12, 0.06)
    dome(k, ACCENT, 0.24, 0.06)
    k.sweep("g-steel", arc_pts(0.72, -1.0, 1.0, 24), [(-0.04, -0.17), (0.04, -0.17), (0.04, 0.17), (-0.04, 0.17)], hint=None)
    k.sweep("g-brass", arc_pts(0.77, -1.0, 1.0, 24, 0.0), [(-0.015, -0.06), (0.015, -0.06), (0.015, 0.06), (-0.015, 0.06)])
    for a in (-0.6, 0.0, 0.6):
        k.box("g-mid", (0.05, 0.42, 0.05), radial(a) @ Tr(0, 0.48, 0))
    return [(0.8, 0.0)]


def p5005(k):  # Forcefield: a dome with a thin outer ring on three struts
    disc(k, "g-steel", 0.5, -0.15, 0.03)
    dome(k, ACCENT, 0.33, 0.02)
    k.torus("g-brass", 0.8, 0.045, UP, 96)
    for i in range(3):
        a = 2 * math.pi * (i + 0.5) / 3
        k.box("g-mid", (0.06, 0.34, 0.05), radial(a) @ Tr(0, 0.62, 0))
    barrel(k, "g-steel", 0.1, 0.4, 0.95, 0.16)
    return [(0.95, 0.0)]


def portal(k, ring_key, glass_key, chev_y, chev_dir):
    k.torus(ring_key, 0.55, 0.09, UP, 64)
    disc(k, glass_key, 0.5, -0.06, 0.0)
    pts = [(0.4 * math.sin(t) * (1 - t / 14), 0.4 * math.cos(t) * (1 - t / 14), 0.03) for t in [j * 0.35 for j in range(30)]]
    k.tube("g-mid", pts, 0.025, seg=8)
    for s in (-1, 1):
        k.box(ACCENT, (0.1, 0.4, 0.08), Tr(s * 0.13, chev_y, 0.04) @ Rz(s * 0.8 * chev_dir))


def p3011(k):  # Teleport Before: a portal ring, a chevron pointing forward at its front
    portal(k, "g-steel", "g-glass", 0.78, 1)
    return [(0.95, 0.0)]


def p3012(k):  # Teleport After: a violet portal ring, a chevron at its back, two pylons
    portal(k, "g-brass", "g-violet", -0.78, -1)
    for s in (-1, 1):
        k.cyl("g-steel", 0.09, 0.2, Tr(s * 0.62, 0.3, -0.05) @ UP, 16)
    return [(0.65, 0.0)]


def p5001(k):  # Radar: a big dish turned to the side on a mast, a rotating arm
    disc(k, "g-mid", 0.36, -0.14, 0.02)
    k.cyl("g-steel", 0.1, 0.2, Tr(0, 0, 0.0) @ UP, 16)
    # a big parabolic dish tipped forward: an ellipse from above, a feed on three struts
    P = Tr(0, 0.1, 0.22) @ Rx(0.93)  # the dish's axis: up, leaning forward
    prof = [(0.32 * (t / 6) ** 2, 0.7 * t / 6) for t in range(7)]
    prof += [(prof[-1][0] + 0.03, 0.7)] + [(y + 0.03, r) for y, r in reversed(prof[1:])] + [(0.03, 0.0)]
    k.lathe("g-steel", prof, P, 64)
    k.torus("g-brass", 0.7, 0.025, P @ Tr(0, 0.32, 0), 64)
    for i in range(3):
        a = 2 * math.pi * i / 3
        k.tube("g-mid", [tuple(P @ Vector((0.55 * math.cos(a), 0.22, 0.55 * math.sin(a)))), tuple(P @ Vector((0.0, 0.55, 0.0)))], 0.02, seg=6)
    k.sphere(ACCENT, 0.08, P @ Tr(0, 0.57, 0), 16)
    return [(0.55, 0.0)]


def p5002(k):  # Health Readout: a big monitor, three health bars and a red cross on a dark screen
    k.box("g-steel", (1.1, 0.92, 0.2), Tr(0, 0.1, 0))
    k.box("g-mid", (0.98, 0.8, 0.03), Tr(0, 0.1, 0.1))
    k.box("g-screen", (0.88, 0.7, 0.02), Tr(0, 0.1, 0.12))
    for i, (col, w) in enumerate((("g-red", 0.5), ("g-yellow", 0.34), ("g-green", 0.6))):
        k.box(col, (0.08, w, 0.02), Tr(-0.24 + i * 0.16, 0.1 - (0.6 - w) / 2, 0.14))
    k.box("g-red", (0.05, 0.18, 0.02), Tr(0.26, 0.1, 0.14))
    k.box("g-red", (0.18, 0.05, 0.02), Tr(0.26, 0.1, 0.14))
    k.box(ACCENT, (1.1, 0.1, 0.05), Tr(0, -0.4, 0))
    for sx in (-1, 1):
        for sy in (-1, 1):
            k.cyl("g-brass", 0.03, 0.03, Tr(sx * 0.5, 0.1 + sy * 0.42, 0.1), 10)
    k.box("g-mid", (0.05, 0.4, 0.05), Tr(0.45, 0.75, 0.05))
    k.sphere("g-glass", 0.06, Tr(0.45, 0.96, 0.05), 12)
    return [(0.96, 0.45)]


def p5004(k):  # Seeker Flak: a small dome turret with two stubby flak barrels and a sensor
    dome(k, "g-steel", 0.34, 0.0, 0.7)
    k.torus(ACCENT, 0.33, 0.04, UP, 48)
    out = []
    for s in (-1, 1):
        barrel(k, "g-steel", 0.1, 0.1, 0.92, 0.15, Tr(s * 0.14, 0, 0.05), 24)
        out.append((0.92, s * 0.14))
    k.cyl("g-mid", 0.13, 0.08, Tr(-0.2, -0.3, 0.12) @ UP, 24)
    k.sphere("g-glass", 0.08, Tr(-0.2, -0.3, 0.22), 16)
    return out


def p4023(k):  # Neutralizer (enemy): an iron canister with a wide perforated diffuser
    k.lathe("g-iron", [(-0.62, 0.0), (-0.62, 0.22), (-0.55, 0.3), (0.3, 0.3), (0.36, 0.22), (0.36, 0.0)], I4, 12)
    k.torus(ACCENT, 0.3, 0.045, Tr(0, -0.2, 0), 12)
    k.lathe("g-iron", [(0.35, 0.0), (0.35, 0.12), (0.5, 0.12), (0.5, 0.0)], I4, 12)
    k.lathe("g-iron", [(0.5, 0.0), (0.5, 0.48), (0.62, 0.48), (0.62, 0.0)], I4, 16)
    for z in (-0.3, -0.15, 0.0, 0.15, 0.3):
        k.box("g-rubber", (0.06, 0.13, 0.05), Tr(z, 0.56, 0.47 * math.sqrt(1 - (z / 0.48) ** 2)))
    rivets(k, [(s * 0.3, y, 0.0) for s in (-1, 1) for y in (-0.5, 0.2)])
    return [(0.62, 0.0)]


def p4024(k):  # Ripple Generator (enemy): three concentric iron rings on spokes
    disc(k, "g-iron", 0.22, -0.1, 0.08, seg=12)
    k.cyl(ACCENT, 0.12, 0.03, Tr(0, 0, 0.08) @ UP, 16)
    for r_ in (0.4, 0.6, 0.8):
        k.torus("g-iron", r_, 0.04, UP, 48)
    for i in range(4):
        k.box("g-iron", (0.05, 0.62, 0.04), radial(i * math.pi / 2 + 0.4) @ Tr(0, 0.5, 0))
    rivets(k, ring_pts(4, 0.6, 0.04, 0.4))
    return [(0.8, 0.0)]


def p4032(k):  # Shield Turrets (enemy): a crane arm swinging a hex shield pylon
    disc(k, "g-iron", 0.32, -0.12, 0.04, seg=10)
    k.box("g-iron", (0.12, 0.8, 0.1), Tr(-0.15, 0.35, 0.06) @ Rz(0.35))
    k.box("g-iron", (0.5, 0.1, 0.08), Tr(0.05, 0.75, 0.06))
    k.lathe("g-iron", [(-0.1, 0.0), (-0.1, 0.24), (0.1, 0.24), (0.1, 0.0)], Tr(0.3, 0.78, 0.0) @ UP, 6)
    k.lathe("g-glass", [(0.1, 0.0), (0.1, 0.18), (0.16, 0.12), (0.18, 0.0)], Tr(0.3, 0.78, 0.0) @ UP, 6)
    k.cyl(ACCENT, 0.15, 0.03, Tr(0, 0, 0.05) @ UP, 16)
    rivets(k, ring_pts(5, 0.25, 0.05))
    return [(0.78, 0.3)]


def p2012(k):  # Bullet Buster: a wide sticky catcher dish facing forward
    breech(k, "g-steel", 0.28, -0.55, 0.05)
    k.torus(ACCENT, 0.27, 0.045, Tr(0, -0.3, 0))
    barrel(k, "g-steel", 0.1, 0.0, 0.45, 0.12)
    k.lathe("g-steel", [(0.35, 0.0), (0.35, 0.12), (0.55, 0.45), (0.66, 0.72), (0.7, 0.74), (0.62, 0.7), (0.5, 0.42), (0.42, 0.1), (0.42, 0.0)], I4, 64)
    k.torus("g-brass", 0.73, 0.035, Tr(0, 0.68, 0), 64)
    for x, z in ((-0.35, 0.2), (0.3, -0.25), (0.0, 0.42), (0.2, 0.35), (-0.25, -0.3)):
        k.sphere("g-amber", 0.07, Tr(x, 0.58, z), 12)
    return [(0.7, 0.0)]


def p2018(k):  # Repulsor Cannon: a wide horn with copper coils
    breech(k, "g-steel", 0.32, -0.55, 0.1)
    k.torus(ACCENT, 0.31, 0.045, Tr(0, -0.3, 0))
    k.lathe("g-steel", [(0.0, 0.0), (0.0, 0.14), (0.6, 0.16), (0.95, 0.26), (1.2, 0.46), (1.26, 0.5), (1.26, 0.44), (1.0, 0.22), (0.7, 0.0)], I4, 48)
    for y, r_ in ((0.2, 0.17), (0.4, 0.17), (0.6, 0.18), (0.8, 0.21)):
        k.torus("g-copper", r_, 0.035, Tr(0, y, 0))
    return [(1.26, 0.0)]


def p3006(k):  # Drone Converter: a fishbone antenna forward, a dish behind
    disc(k, "g-steel", 0.3, -0.12, 0.04)
    dome(k, ACCENT, 0.2, 0.04)
    k.box("g-steel", (0.07, 1.3, 0.07), Tr(0, 0.65, 0.06))
    for i, w in enumerate((0.9, 0.72, 0.56, 0.42)):
        k.box("g-brass", (w, 0.05, 0.05), Tr(0, 0.45 + i * 0.25, 0.08))
    k.lathe("g-steel", [(0.0, 0.0), (0.02, 0.2), (0.08, 0.32), (0.06, 0.32), (0.0, 0.2)], Tr(0, -0.45, 0.1) @ Rx(0.4) @ Rz(math.pi), 40)
    return [(1.3, 0.0)]


def p4026(k):  # Spike (enemy): a big iron ram spike forward, small spikes round the base
    disc(k, "g-iron", 0.45, -0.12, 0.06, seg=10)
    k.cyl(ACCENT, 0.18, 0.03, Tr(0, 0, 0.06) @ UP, 16)
    cone(k, "g-iron", 0.36, 0.1, 1.5, 0.03, I4, 12)
    spikes(k, "g-iron", 7, 0.4, 0.3, 0.07, 0.0, 2 * math.pi / 8)
    rivets(k, ring_pts(6, 0.32, 0.06))
    return [(1.5, 0.0)]


FAMILIES = {
    "single": [2001, 2011, 4001, 4011, 4018, 4025, 5003, 7001],
    "heavy": [2002, 2009, 2010, 2014, 2016, 2023, 3004, 3008, 3017, 3018, 4016, 4019],
    "mg": [2003, 2004, 4017, 7002, 2015],
    "twin": [2005, 2006, 2022, 4005, 4006],
    "spread": [2007, 2008, 4004, 4007],
    "beam": [2017, 2024],
    "burst": [3001, 3002, 3003, 3005, 3014, 4008, 4015],
    "launcher": [3009, 3013, 3015, 4002, 4010, 4012, 4013, 4020, 5006, 3020, 7003],
    "bay": [3007, 3016, 3019, 4003, 4009, 4021, 4022],
    "utility": [3010, 5005, 3011, 3012, 5001, 5002, 5004, 4023, 4024, 4032, 2012, 2018, 3006, 4026],
}
MODELS = {pid: globals()["p%d" % pid] for ids in FAMILIES.values() for pid in ids}


# -------------------------------------------------------------------- scene ----


def studio(rs):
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
    sc.render.resolution_x = round((BACK + FRONT) * rs)
    sc.render.resolution_y = round(2 * SIDE * rs)
    sc.render.resolution_percentage = 100
    # world: a soft bright sky above, a teal-grey horizon, a mid floor (never black)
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
    # two long strip lights low at the sides: bright bands along round metal, as in a studio
    for name, loc, energy in (("strip-a", (-2.2, 0.4, 1.2), 60), ("strip-b", (2.4, 0.4, 1.6), 35)):
        bpy.ops.object.light_add(type="AREA", location=loc)
        s = bpy.context.object
        s.name = name
        s.data.shape = "RECTANGLE"
        s.data.size, s.data.size_y = 0.25, 6.0
        s.data.energy = energy
        d = (Vector((0, 0.4, 0)) - s.location).normalized()
        s.rotation_mode = "QUATERNION"
        s.rotation_quaternion = Vector((0, 0, -1)).rotation_difference(d)
        s.visible_camera = False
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


def bake(pid):
    r = atlas_r(pid)
    rs = max(2 * r, 120)
    bl.reset()
    pl.reset_mats()
    studio(rs)
    kit = pl.Kit("gun")
    muzzles = MODELS[pid](kit)
    assert ACCENT in kit.mbs, "part %d has no accent" % pid
    obs = kit.build()
    sc = bpy.context.scene
    sc.render.filepath = os.path.join(WORK, "%d.png" % pid)
    bpy.ops.render.render(write_still=True)
    holdout_all_but_accent(obs)
    sc.render.filepath = os.path.join(WORK, "%d-accent.png" % pid)
    bpy.ops.render.render(write_still=True)
    print("BAKED", pid, r, rs, muzzles)
    return dict(r=r, rs=rs, muzzles=[[round(float(f), 3), round(float(s), 3)] for f, s in muzzles])


def main():
    global WORK
    WORK = WORK or tempfile.mkdtemp(prefix="guns-")
    os.makedirs(WORK, exist_ok=True)
    meta_path = os.path.join(WORK, "meta.json")
    meta = json.load(open(meta_path)) if os.path.exists(meta_path) else {}
    for family, ids in FAMILIES.items():
        for pid in ids:
            if ONLY and pid not in ONLY:
                continue
            meta[str(pid)] = dict(family=family, scale=SCALE.get(pid, 1.0), **bake(pid))
            with open(meta_path, "w") as f:
                json.dump(meta, f, indent=1)
    if not ONLY:
        subprocess.run(["python3", "-I", os.path.join(HERE, "pack_guns.py"), WORK, OUT], check=True)


if MAIN:
    main()
