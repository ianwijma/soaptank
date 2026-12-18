"""Arena rim (decision 230): one before | after sheet from capture_arena_edge.ts's pictures.

Run: python3 design/photoreal-lab/ingame/arena_edge_sheet.py <before_dir> <after_dir> [out.png]
Reads <before_dir>/edge-before-d<depth>.png and <after_dir>/edge-after-d<depth>.png (the labels the
capture was run with). Default out: design/photoreal-lab/out/ingame/arena-edge-before-after.png.
Rows are depth 0, 20, 40, 60; two columns, before and after. Needs Pillow.
"""

import os
import sys

from PIL import Image, ImageDraw, ImageFont

BEFORE, AFTER = sys.argv[1], sys.argv[2]
OUT = sys.argv[3] if len(sys.argv) > 3 else "design/photoreal-lab/out/ingame/arena-edge-before-after.png"
DEPTHS = [0, 20, 40, 60]
BG, FG, DIM = (14, 19, 28), (236, 240, 245), (150, 170, 190)
GAP, PAD, PW = 12, 24, 330  # picture width in the sheet


def font(size, bold=False):
    name = "DejaVuSans-Bold.ttf" if bold else "DejaVuSans.ttf"
    for root in ("/usr/share/fonts/truetype/dejavu", "/usr/share/fonts/TTF"):
        path = os.path.join(root, name)
        if os.path.exists(path):
            return ImageFont.truetype(path, size)
    return ImageFont.load_default()


def panel(path):
    im = Image.open(path).convert("RGB")
    return im.resize((PW, round(im.height * PW / im.width)), Image.LANCZOS)


title, label, small = font(30, True), font(24, True), font(18)
rows = [
    (depth, panel(f"{BEFORE}/edge-before-d{depth}.png"), panel(f"{AFTER}/edge-after-d{depth}.png"))
    for depth in DEPTHS
]
LABEL_W = 150
width = PAD * 2 + LABEL_W + 2 * PW + GAP
header = PAD + 44 + 40
ph = rows[0][1].height
height = header + len(rows) * (ph + GAP) + PAD
sheet = Image.new("RGB", (width, height), BG)
d = ImageDraw.Draw(sheet)
d.text((PAD, PAD), "Arena rim, real game, photoreal, phone", font=title, fill=FG)
x0 = PAD + LABEL_W
d.text((x0, PAD + 44), "before", font=label, fill=FG)
d.text((x0 + PW + GAP, PAD + 44), "after", font=label, fill=FG)
y = header
for depth, before, after in rows:
    d.text((PAD, y + ph // 2 - 14), f"depth {depth}", font=label, fill=DIM)
    sheet.paste(before, (x0, y))
    sheet.paste(after, (x0 + PW + GAP, y))
    y += ph + GAP
os.makedirs(os.path.dirname(OUT) or ".", exist_ok=True)
sheet.save(OUT)
print("WROTE", OUT, sheet.size, os.path.getsize(OUT), "bytes")
