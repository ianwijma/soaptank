"""Sheet for decision 232 from the crops of capture_shield_hit.ts.

  python3 shield_hit_sheet.py <before dir> <after dir> <out png>

Each dir holds shield-<label>-NNN.png crops and shield-<label>.json (one entry per frame with the
nearest enemy shot's distance). The frame where a shot is stopped by the shield is found from the
log: the first frame whose nearest shot was close the frame before and is gone now. The sheet shows
the five frames from two before to two after, before row on top, after row below.
"""

import json
import sys
from pathlib import Path

from PIL import Image, ImageDraw

before, after, out = Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3])
BG = (24, 32, 40)


def hit_frame(log):
    for f in range(1, len(log)):
        prev, now = log[f - 1], log[f]
        if prev["shield"] <= 0 or prev["nearest"] is None or prev["nearest"] > 60:
            continue
        if now["nearest"] is None or now["nearest"] > prev["nearest"] + 20:
            return f
    raise SystemExit("no hit found in the log")


def row(folder, label, title):
    log = json.loads((folder / f"shield-{label}.json").read_text())
    hit = hit_frame(log)
    cells = []
    for k, f in enumerate(range(hit - 2, hit + 3)):
        img = Image.open(folder / f"shield-{label}-{f:03d}.png").convert("RGB")
        ImageDraw.Draw(img).text((6, 6), f"{title} {'hit' if f == hit else f'{f - hit:+d}'}", fill=(255, 255, 255))
        cells.append(img)
    return cells


rows = [row(before, "before", "before"), row(after, "after", "after")]
w, h = rows[0][0].size
sheet = Image.new("RGB", (5 * w + 60, 2 * h + 30), BG)
for r, cells in enumerate(rows):
    for c, img in enumerate(cells):
        sheet.paste(img, (10 + c * (w + 10), 10 + r * (h + 10)))
sheet.save(out)
print("wrote", out)
