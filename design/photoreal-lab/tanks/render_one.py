"""Render one mount concept.
blender -b -P render_one.py -- <n 1..10> <full|cut|test> [res] [samples] [outpath]
"""
import sys
import os
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bubble_lib as bl  # noqa: E402
import parts_lib as pl  # noqa: E402
import mounts_a  # noqa: E402
import mounts_b  # noqa: E402
from mathutils import Vector  # noqa: E402

NAMES = {1: "strap", 2: "net", 3: "wand", 4: "core", 5: "diver", 6: "suction", 7: "cradle", 8: "foam", 9: "reef", 10: "clamp"}
BUILD = {
    1: mounts_a.m1_strap,
    2: mounts_a.m2_net,
    3: mounts_a.m3_wand,
    4: mounts_a.m4_core,
    5: mounts_a.m5_diver,
    6: mounts_b.m6_suction,
    7: mounts_b.m7_cradle,
    8: mounts_b.m8_foam,
    9: mounts_b.m9_reef,
    10: mounts_b.m10_clamp,
}
# one fixed camera for every design so they compare fairly and the sprites share an origin
CENTER = (-0.1, 0.12, 0)
SPAN = 5.0  # world units across the frame

args = sys.argv[sys.argv.index("--") + 1 :]
n = int(args[0])
mode = args[1] if len(args) > 1 else "full"
res = int(args[2]) if len(args) > 2 else 900
samples = int(args[3]) if len(args) > 3 else 96
if len(args) > 4:
    path = args[4]
elif mode == "cut":
    path = os.path.join(bl.OUT, "cut", "%02d-%s.png" % (n, NAMES[n]))
else:
    path = os.path.join(bl.OUT, "%02d-%s.png" % (n, NAMES[n]))

t0 = time.time()
bl.reset()
pl.reset_mats()
specs, kit = BUILD[n]()
bl.setup_scene(CENTER, res, samples, transparent=(mode == "cut"), px_per_unit=res / SPAN)
kit.build()
bl.build_cluster(specs, "m%d" % n)
if n == 3:
    bl.film_disc(specs, (0, 0, 0), (0, 0, 1), 0.995, inside=0, name="ring-film")
tb = time.time() - t0
dt = bl.render(path, "mount %d %s" % (n, mode))
print("BUILD %.1fs RENDER %.1fs" % (tb, dt))
