"""Gun and shot sizes (decision 227): New look | photoreal before | photoreal after.

The guns and shots are drawn by the real photoreal layers (see capture_gun_sizes.ts); the New look
column is the part's own bubbles and its shot as a drop of the New look's `shotRadius`. This script
puts the three captures together and writes the weapon names.

Run: python3 gun_sizes_sheet.py <capture dir> <out.png>
"""

import json
import os
import sys

from PIL import Image, ImageDraw, ImageFont

CAP, OUT = sys.argv[1:3]
HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.normpath(os.path.join(HERE, "..", "..", ".."))
layout = json.load(open(f"{CAP}/layout.json"))
cw, ch, ids = layout["cellW"], layout["cellH"], layout["ids"]
names = {p["id"]: p["name"] for p in json.load(open(os.path.join(REPO, "src", "game", "data", "parts.json")))}
F = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
f_title, f_head, f_name = (ImageFont.truetype(F, s) for s in (22, 18, 15))

cols = [
    ("New look", "after-new"),
    ("photoreal now (6bbea474)", "before-photo"),
    ("photoreal exact (New look outlines)", "after-exact"),
]
pics = [Image.open(f"{CAP}/{name}.png").convert("RGB") for _, name in cols]
gap, bar, left = 12, 64, 0
W = len(cols) * cw + (len(cols) - 1) * gap
H = bar + len(ids) * ch
sheet = Image.new("RGB", (int(W), int(H)), (14, 20, 28))
d = ImageDraw.Draw(sheet)
d.text((10, 6), "Gun and shot sizes (decision 228), same scale in every cell", font=f_title, fill=(235, 240, 245))
for i, ((label, _), img) in enumerate(zip(cols, pics)):
    x = int(i * (cw + gap))
    sheet.paste(img, (x, bar))
    d.text((x + 10, 38), label, font=f_head, fill=(200, 210, 222))
    for r, pid in enumerate(ids):
        d.text((x + 8, bar + r * ch + 6), f"{pid} {names.get(pid, '')}", font=f_name, fill=(255, 255, 255), stroke_width=2, stroke_fill=(10, 16, 24))
sheet.save(OUT, "PNG")
print("WROTE", OUT, sheet.size)
