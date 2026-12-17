"""Render ONE huge soap bubble seen from above (transparent RGBA), reused by all mock-up scenes.

blender -b -P giant.py -- <round|bulge> <outpath> [res] [samples]

round: the plain bubble. bulge: the same bubble with a lobe pushed out toward BULGE_DEG (degrees,
counter-clockwise from screen right) where a tank pushes through; the film is one continuous
surface (the bubble's own wall stretches over the lobe and necks in behind it).
The sphere has radius 1 unit and fills the frame (diameter = 2 units = res * 2 / SPAN pixels).
Outputs: <outpath> (RGBA) and <outpath>.json with the pixel scale.
"""
import sys
import os
import math
import json

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "tanks"))
import bpy  # noqa: E402
import bmesh  # noqa: E402
import bubble_lib as bl  # noqa: E402
from mathutils import Vector  # noqa: E402

BULGE_DEG = 78.0  # up and a little right on screen
BULGE_AMP = 0.115  # the arena is huge next to a tank: the lobe only has to hold one tank
BULGE_SIGMA = 0.17  # radians
SPAN = 2.9  # units across the frame (sphere is 2)


def main():
    args = sys.argv[sys.argv.index("--") + 1:]
    kind, out = args[0], args[1]
    res = int(args[2]) if len(args) > 2 else 1700
    samples = int(args[3]) if len(args) > 3 else 160
    bl.reset()
    ppu = res / SPAN
    # neutral light (tinted per scene in the composite); two soft lights left and right so the film
    # reflections are strongest at the two sides, a dim cool sky above.
    sc = bl.setup_scene((0, 0, 0), res=res, samples=samples, transparent=True, px_per_unit=ppu,
                        env=dict(tint=(0.9, 0.96, 1.0), level=0.75, rim=0.0), tilt_deg=0.0)
    for ob in list(bpy.data.objects):
        if ob.name.startswith("surface-"):
            bpy.data.objects.remove(ob)
    # no dark floor, no backdrop plane: a soft even sky, so no hard reflection shapes
    if "backdrop" in bpy.data.objects:
        bpy.data.objects.remove(bpy.data.objects["backdrop"])
    ramp = [n for n in sc.world.node_tree.nodes if n.type == "VALTORGB"][0].color_ramp
    for el, col in zip(ramp.elements, [(0.45, 0.52, 0.60, 1), (0.22, 0.27, 0.32, 1), (0.14, 0.18, 0.22, 1), (0.08, 0.10, 0.13, 1)]):
        el.color = col
    # big soft lights low at the two sides: they reflect in the film near the two edges only
    bl._caustic_panel("side-left", (-7.0, 1.0, 2.0), (14.0, 12.0), (0, 0, 0), 26.0, (0.85, 0.95, 1.0), seed=1.0)
    bl._caustic_panel("side-right", (7.0, -1.5, 2.0), (14.0, 12.0), (0, 0, 0), 20.0, (1.0, 0.95, 0.92), seed=4.0)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=7, radius=1.0)
    amp, sig = BULGE_AMP, BULGE_SIGMA
    if kind == "sac":  # a taller, narrower lobe: the film wrapped round a tank that is passing through
        amp, sig = 0.17, 0.105
    if kind in ("bulge", "sac"):
        d =Vector((math.cos(math.radians(BULGE_DEG)), math.sin(math.radians(BULGE_DEG)), 0.0))
        for v in bm.verts:
            p = v.co.normalized()
            a = math.acos(max(-1.0, min(1.0, p.dot(d))))
            push = amp * math.exp(-((a / sig) ** 2))
            v.co = p * (1.0 + push)
    # seen from above only the near wall matters; dropping the far wall keeps the middle clear
    bm.faces.ensure_lookup_table()
    gone = [f for f in bm.faces if f.calc_center_median().z < -0.04]
    bmesh.ops.delete(bm, geom=gone, context="FACES")
    film = bl.make_film("giant", (0, 0, 0), 1.0, seed=2.0, drain=1.9, gain=7.0, pale=0.45, white=1.0)
    ob = bl.new_obj("giant", bm, [film])
    for p in ob.data.polygons:
        p.use_smooth = True
    bl.render(out, "giant " + kind)
    json.dump({"ppu": ppu, "res": res, "span": SPAN, "bulge_deg": BULGE_DEG, "bulge_amp": amp}, open(out + ".json", "w"))


main()
