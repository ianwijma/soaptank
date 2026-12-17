"""Special shots "Steel and glass" (decisions 206 to 208): the labelled picture.

The shots are drawn by the real shot layer (see capture_special_shots.ts); this script only puts the
four captures together and writes the names. 1x is the game's own pixel size, 3x is a zoom.

Run: python3 special_shots_sheet.py <capture dir> <out.webp>
"""

import json
import sys

from PIL import Image, ImageDraw, ImageFont

CAP, OUT = sys.argv[1:3]
layout = json.load(open(f"{CAP}/layout.json"))
cols, cw, ch, names = layout["cols"], layout["cellW"], layout["cellH"], layout["names"]
F = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
f_title, f_head, f_name1, f_name3 = (ImageFont.truetype(F, s) for s in (30, 22, 11, 17))


def labelled(img, zoom, font):
    """Names under the cells, white with a dark edge so they read on either water."""
    img = img.convert("RGBA")
    d = ImageDraw.Draw(img)
    for i, name in enumerate(names):
        cx = (i % cols) * cw * zoom + cw * zoom // 2
        y = (i // cols) * ch * zoom + ch * zoom - (font.size + 4)
        d.text((cx, y), name, font=font, fill=(255, 255, 255, 255), anchor="mt", stroke_width=2 if zoom > 1 else 1, stroke_fill=(10, 16, 24, 255))
    return img.convert("RGB")


def panel(water, zoom):
    img = Image.open(f"{CAP}/{water}-{zoom}x.png").convert("RGB")
    return labelled(img, zoom, f_name3 if zoom > 1 else f_name1)


p1 = {w: panel(w, 1) for w in ("shallow", "deep")}
p3 = {w: panel(w, 3) for w in ("shallow", "deep")}
gap, bar = 16, 40
W = p3["shallow"].width
H = bar + 34 + p1["shallow"].height + gap + 2 * (34 + p3["shallow"].height + gap)
sheet = Image.new("RGB", (W, H), (14, 20, 28))
d = ImageDraw.Draw(sheet)
d.text((12, 6), "Special shots: Steel and glass (decisions 206 to 208), drawn by the real shot layer", font=f_head, fill=(235, 240, 245))
y = bar
d.text((12, y), "1x (game pixels): shallow water, deep water", font=f_head, fill=(200, 210, 222))
y += 34
sheet.paste(p1["shallow"], (0, y))
sheet.paste(p1["deep"], (p1["shallow"].width + gap, y))
y += p1["shallow"].height + gap
for water in ("shallow", "deep"):
    d.text((12, y), f"3x zoom: {water} water", font=f_head, fill=(200, 210, 222))
    y += 34
    sheet.paste(p3[water], (0, y))
    y += p3[water].height + gap
sheet.save(OUT, "WEBP", quality=90, method=6)
print("WROTE", OUT, sheet.size)
