"""One bubble per look, for tuning the film before building clusters.

blender -b -P single.py -- <L1|L2|L3> <out.png> [bg.png] [res] [samples] [pair]
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import look_lib as ll  # noqa: E402
from mathutils import Vector  # noqa: E402

a = sys.argv[sys.argv.index("--") + 1 :]
look, out = a[0], a[1]
LAB = os.path.normpath(os.path.join(ll.HERE, ".."))
bg = a[2] if len(a) > 2 and a[2] else os.path.join(LAB, "out", "backgrounds", "A-1.png")
res = int(a[3]) if len(a) > 3 else 600
samples = int(a[4]) if len(a) > 4 else 96
pair = len(a) > 5 and a[5] == "pair"
ll.reset()
ll.setup_scene(bg, 825, 675, 1650, 1350, res, res / 2.6, level=1.0, samples=samples)
if pair:
    specs = [dict(c=Vector((-0.35, 0.1, 0)), r=0.8, seed=1.0), dict(c=Vector((0.62, -0.2, 0)), r=0.5, seed=3.0)]
else:
    specs = [dict(c=Vector((0, 0, 0)), r=1.0, seed=1.0)]
ll.build_cluster(specs, look, "one")
ll.render(out, look)
