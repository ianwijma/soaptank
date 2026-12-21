"""Step 1: shared bubble look. blender -b -P lab_sets.py -- <single|pair|seven> [res] [samples]"""
import sys
import os

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bubble_lib as bl  # noqa: E402
from mathutils import Vector  # noqa: E402

args = sys.argv[sys.argv.index("--") + 1 :]
which = args[0]
res = int(args[1]) if len(args) > 1 else 900
samples = int(args[2]) if len(args) > 2 else 96
out_path = args[3] if len(args) > 3 else os.path.join(bl.OUT, "lab-%s.png" % which)

bl.reset()
M = (Vector((0, 0, 0)), 1.0)
if which == "single":
    specs = [dict(c=M[0], r=1.0)]
elif which == "pair":
    b = bl.touch(M, 0, 0.78)
    specs = [dict(c=M[0], r=1.0), dict(c=b[0], r=0.78)]
else:
    b1 = bl.touch(M, 90, 0.72)
    b2 = bl.touch(M, 215, 0.62)
    b3 = bl.touch(M, -25, 0.55)
    b4 = bl.touch(M, -90, 0.5, 1.02)
    b5 = bl.touch(b1, 30, 0.4)
    b6 = bl.touch(b2, 170, 0.36)
    specs = [dict(c=M[0], r=1.0)] + [dict(c=b[0], r=b[1]) for b in (b1, b2, b3, b4, b5, b6)]
ctr = bl.cluster_center(specs)
span = {"single": 2.9, "pair": 4.2, "seven": 5.1}[which]
bl.setup_scene(ctr, res, samples, px_per_unit=res / span)
bl.build_cluster(specs, which)
bl.render(out_path, which)
