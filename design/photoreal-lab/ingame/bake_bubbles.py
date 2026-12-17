"""Photoreal test, package 2: bake the Soap film bubble atlas (docs/photoreal-test-spec.md, 6).

Run (from the repo root):
  blender -b -noaudio --python design/photoreal-lab/ingame/bake_bubbles.py -- public/photoreal [work_dir] [samples]

Renders with look L1 ("Soap film", tanks2/look_lib.py) on a transparent background: the film's
straight transmission becomes alpha (transparent glass), so nothing is seen through a bubble and
there is no lensing. The ground is hidden from the camera, from transmission and from
reflections, so no reef is baked into a bubble. Frames, all rendered at the largest size class
and scaled down for the smaller ones:
  - one bubble per side (cool blue player, warm pink enemy), in two passes: lights off (the
    film's bands and dyed rim lit by the water only) and lights on (plus the key highlights);
    and one undyed bubble, the source of the arena film strip (arena_strip.py);
  - a Core gun collar (a wet sealed ring where the barrel leaves the bubble, pointing +x);
  - 6 tiny bubbles (untinted) and 4 droplets.
Then `pack_atlas.py` (system Python with Pillow) splits the layers and packs
bubbles.webp + bubbles.json into the output folder, and `arena_strip.py` cuts arena-film.webp.
The reef keys come from `export_reef.py` (no Blender needed).
"""

import math
import os
import subprocess
import sys
import tempfile

import bmesh
import bpy
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
LAB = os.path.normpath(os.path.join(HERE, ".."))
sys.path.insert(0, os.path.join(LAB, "tanks2"))
import look_lib as ll  # noqa: E402

argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
OUT = os.path.abspath(argv[0] if argv else "public/photoreal")
WORK = os.path.abspath(argv[1]) if len(argv) > 1 and argv[1] else tempfile.mkdtemp(prefix="bubbles-")
SAMPLES = int(argv[2]) if len(argv) > 2 else 96
os.makedirs(WORK, exist_ok=True)
GROUND = os.path.join(LAB, "out", "round3", "backgrounds", "A-1.png")

R = 192  # px of the largest size class's radius
PAD = 8


def scene(res, ppu):
    ll.reset()
    sc = ll.setup_scene(GROUND, 825, 675, 1650, 1350, res, ppu, level=1.0, samples=SAMPLES, transparent=True, fstop=64.0)
    sc.cycles.film_transparent_glass = True
    sc.cycles.film_transparent_roughness = 0.1
    g = bpy.data.objects["ground"]
    g.visible_transmission = False
    g.visible_glossy = False
    g.visible_diffuse = False
    return sc


def lights(on):
    for name in ("key", "fill"):
        bpy.data.objects[name].hide_render = not on


def bubble(tint, seed, name):
    res = 2 * (R + PAD)
    scene(res, R)  # one Blender unit is the bubble radius
    ll.build_cluster([dict(c=Vector((0, 0, 0)), r=1.0, seed=seed)], "L1", name, tint=tint)
    lights(False)
    ll.render(os.path.join(WORK, name + "-film.png"), name)
    lights(True)
    ll.render(os.path.join(WORK, name + "-full.png"), name)


def collar():
    """A wet ring round the barrel's exit on the rim of a unit bubble, seen from above."""
    res = 2 * (R + PAD)
    scene(res, R)
    rows, segs, major, minor = 24, 48, 0.17, 0.045
    bm = bmesh.new()
    grid = []
    for i in range(segs):
        a = 2 * math.pi * i / segs
        ring = []
        for j in range(rows):
            b = 2 * math.pi * j / rows
            # torus round the x axis
            x = minor * math.sin(b)
            rr = major + minor * math.cos(b)
            ring.append(bm.verts.new((x, rr * math.cos(a), rr * math.sin(a))))
        grid.append(ring)
    for i in range(segs):
        for j in range(rows):
            f = bm.faces.new((grid[i][j], grid[(i + 1) % segs][j], grid[(i + 1) % segs][(j + 1) % rows], grid[i][(j + 1) % rows]))
            f.smooth = True
    ll.new_obj("collar", bm, [ll.water_material("collar-water")], (0.985, 0, 0))
    lights(True)
    ll.render(os.path.join(WORK, "collar.png"), "collar")


def tiny(i):
    r = 40
    res = 2 * (r + PAD)
    scene(res, r)
    ll.build_cluster([dict(c=Vector((0, 0, 0)), r=1.0, seed=11.0 + i * 2.3, drain=0.5 + 0.12 * i)], "L1", "tiny%d" % i, satellites=False)
    lights(True)
    ll.render(os.path.join(WORK, "tiny-%d.png" % i), "tiny")


def droplet(i):
    r = 40
    res = 2 * (r + PAD)
    scene(res, r)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=4, radius=1.0)
    for v in bm.verts:
        v.co = ll.wobble(v.co.copy(), 1.0, 3.0 + i) * 1.0
        v.co.z *= 0.55  # a drop is flattened
        v.co.x *= 1.0 + 0.12 * i  # and a little stretched, more for the later frames
    for f in bm.faces:
        f.smooth = True
    ll.new_obj("drop", bm, [ll.water_material("drop-water")], (0, 0, 0))
    lights(True)
    ll.render(os.path.join(WORK, "drop-%d.png" % i), "drop")


if __name__ == "__main__":
    bubble(ll.COOL, 1.0, "blue")
    bubble(ll.WARM, 2.0, "pink")
    bubble(None, 5.0, "clear")  # undyed: the arena film strip is cut from it (arena_strip.py)
    collar()
    for i in range(6):
        tiny(i)
    for i in range(4):
        droplet(i)
    subprocess.run(["python3", "-I", os.path.join(HERE, "pack_atlas.py"), WORK, OUT, str(R)], check=True)
    subprocess.run(["python3", "-I", os.path.join(HERE, "arena_strip.py"), WORK, OUT], check=True)
