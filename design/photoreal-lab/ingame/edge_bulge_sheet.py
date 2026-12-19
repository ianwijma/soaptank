"""Arena edge bulge (decision 236): one before | after picture from capture_arena_edge.ts.

Run: python3 design/photoreal-lab/ingame/edge_bulge_sheet.py <dir> [out.png]
Reads <dir>/edge-before-d0.png and <dir>/edge-after-d0.png (EDGE_DESKTOP=1 captures, 1280x800).
Top row: the whole window; bottom row: a 3x crop round the tank. Needs Pillow.
"""

import os
import sys

from PIL import Image, ImageDraw, ImageFont

DIR = sys.argv[1]
OUT = sys.argv[2] if len(sys.argv) > 2 else "design/photoreal-lab/out/ingame/edge-bulge-before-after.png"
BG, FG = (14, 19, 28), (236, 240, 245)
CROP = (540, 300, 780, 500)  # left, top, right, bottom round the tank
PAD = 16


def font(size):
    path = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
    return ImageFont.truetype(path, size) if os.path.exists(path) else ImageFont.load_default()


shots = [Image.open(f"{DIR}/edge-{label}-d0.png").convert("RGB") for label in ("before", "after")]
wide = [im.resize((640, 400), Image.LANCZOS) for im in shots]
zoom = [im.crop(CROP).resize((640, round(640 * 200 / 240)), Image.LANCZOS) for im in shots]
height = 40 + wide[0].height + PAD + zoom[0].height + PAD
sheet = Image.new("RGB", (PAD * 3 + 1280, height), BG)
draw = ImageDraw.Draw(sheet)
for i, name in enumerate(("BEFORE", "AFTER")):
    x = PAD + i * (640 + PAD)
    draw.text((x, 8), name, fill=FG, font=font(24))
    sheet.paste(wide[i], (x, 40))
    sheet.paste(zoom[i], (x, 40 + wide[0].height + PAD))
sheet.save(OUT)
print("wrote", OUT)
