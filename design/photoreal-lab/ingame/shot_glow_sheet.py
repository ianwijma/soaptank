"""Shot glow (decision 226): the before | after picture.

The shots are drawn by the real shot layer (see capture_shot_glow.ts); this script only puts the
captures together. Rows: shallow (depth 0) and deep (depth 60), each at 1x and 3x.

Run: python3 shot_glow_sheet.py <before dir> <after dir> <out.png>
"""

import sys

from PIL import Image, ImageDraw, ImageFont

BEFORE, AFTER, OUT = sys.argv[1:4]
F = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
f_title, f_head = ImageFont.truetype(F, 26), ImageFont.truetype(F, 20)
NAMES = ["blue slug", "pink slug", "torpedo", "banded slug"]
CELL_W = 84

rows = [("shallow", 1), ("shallow", 3), ("deep", 1), ("deep", 3)]
gap, bar, head = 16, 44, 30
imgs = [(Image.open(f"{BEFORE}/{w}-{z}x.png").convert("RGB"), Image.open(f"{AFTER}/{w}-{z}x.png").convert("RGB")) for w, z in rows]
colw = max(b.width for b, _ in imgs)
W = 2 * colw + gap
H = bar + sum(head + b.height + gap for b, _ in imgs)
sheet = Image.new("RGB", (W, H), (14, 20, 28))
d = ImageDraw.Draw(sheet)
d.text((12, 8), "Shot glow (decision 226): before | after, depth 0 (shallow) and depth 60 (deep)", font=f_title, fill=(235, 240, 245))
y = bar
for (w, z), (b, a) in zip(rows, imgs):
    depth = 0 if w == "shallow" else 60
    d.text((12, y + 2), f"depth {depth}, {z}x       before  |  after (right)", font=f_head, fill=(200, 210, 222))
    y += head
    for x0, im in ((0, b), (colw + gap, a)):
        sheet.paste(im, (x0, y))
        dd = ImageDraw.Draw(sheet)
        font = ImageFont.truetype(F, 11 * z if z > 1 else 11)
        for i, name in enumerate(NAMES):
            cx = x0 + i * CELL_W * z + CELL_W * z // 2
            dd.text((cx, y + im.height - font.size - 4), name, font=font, fill=(255, 255, 255), anchor="mt", stroke_width=2 if z > 1 else 1, stroke_fill=(10, 16, 24))
    y += b.height + gap
sheet.save(OUT, "PNG")
print("WROTE", OUT, sheet.size)
