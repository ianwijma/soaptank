"""Photoreal test: all 75 gun models on one sheet (decision 197), grouped per family, with names,
plus a strip at real phone size.

Run: python3 guns_all_sheet.py <work_dir> <sand.png> <water.png> <out.webp>
  work_dir   the renders of bake_guns.py (<id>.png and meta.json)
  sand.png   a shot of clear sand at depth 0; water.png a shot of dark water at depth 60

Close-ups at 90 px per unit (1 unit = the part's radius) on sand. The phone strip draws each gun
at its size on a phone: 1 CSS px per stage px (DRAW_SIZE_PHONE), so 1 px per unit of radius.
"""

import json
import os
import sys

from PIL import Image, ImageDraw, ImageFont

WORK, SAND, WATER, OUT = sys.argv[1:5]
HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.normpath(os.path.join(HERE, "..", "..", ".."))
meta = json.load(open(os.path.join(WORK, "meta.json")))
parts = {p["id"]: p["name"] for p in json.load(open(os.path.join(REPO, "src", "game", "data", "parts.json")))}
radius = json.load(open(os.path.join(REPO, "src", "game", "data", "part-radius.json")))

FAMILIES = ["single", "heavy", "mg", "twin", "spread", "beam", "burst", "launcher", "bay", "utility"]
TITLES = dict(single="1 Single cannon", heavy="2 Heavy cannon", mg="3 Machine gun", twin="4 Twin / parallel", spread="5 Spread", beam="6 Beam", burst="7 Burst / area", launcher="8 Launcher", bay="9 Bay / spawner", utility="10 Utility device")
UNIT = 90
CW, CH = round(2.8 * UNIT) + 8, 2 * UNIT + 26
COLS = 7
font_path = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
big = ImageFont.truetype(font_path, 30)
mid = ImageFont.truetype(font_path, 20)
small = ImageFont.truetype(font_path.replace("-Bold", ""), 14)


def tile(src, w, h):
    t = Image.open(src).convert("RGB")
    bg = Image.new("RGB", (w, h))
    for y in range(0, h, t.size[1]):
        for x in range(0, w, t.size[0]):
            bg.paste(t, (x, y))
    return bg.convert("RGBA")


def gun(pid, unit):
    img = Image.open(os.path.join(WORK, "%s.png" % pid)).convert("RGBA")
    k = unit / meta[str(pid)]["rs"]
    return img.resize((max(1, round(img.size[0] * k)), max(1, round(img.size[1] * k))), Image.LANCZOS)


groups = {f: [int(p) for p, v in meta.items() if v["family"] == f] for f in FAMILIES}
rows = sum((len(groups[f]) + COLS - 1) // COLS for f in FAMILIES)
W = 20 + COLS * CW + 20
H_TOP = 80
H_GRID = rows * CH + len(FAMILIES) * 36
H_PHONE = 300
sheet = Image.new("RGBA", (W, H_TOP + H_GRID + H_PHONE), (14, 20, 28, 255))
d = ImageDraw.Draw(sheet)
d.text((20, 14), "Photoreal test: all 75 gun models, one per weapon (decision 197)", font=big, fill=(240, 240, 240))
d.text((20, 52), "close-ups at 90 px per unit of part radius on sand; at the bottom every gun at phone size", font=small, fill=(170, 180, 190))
y = H_TOP
for f in FAMILIES:
    d.text((20, y + 6), TITLES[f], font=mid, fill=(150, 200, 230))
    y += 36
    for i, pid in enumerate(groups[f]):
        x0, y0 = 20 + (i % COLS) * CW, y + (i // COLS) * CH
        cell = tile(SAND, CW - 6, CH - 6)
        g = gun(pid, UNIT)
        cell.alpha_composite(g, ((cell.size[0] - g.size[0]) // 2, 18 + (cell.size[1] - 18 - g.size[1]) // 2))
        ImageDraw.Draw(cell).text((5, 2), "%d %s" % (pid, parts[pid]), font=small, fill=(25, 25, 25))
        sheet.alpha_composite(cell, (x0, y0))
    y += ((len(groups[f]) + COLS - 1) // COLS) * CH

# the phone strip: every gun at 1 px per unit of radius, on sand and in dark water
d.text((20, y + 8), "Phone size (1 CSS px per stage px): sand above, dark water below, in the same order", font=mid, fill=(150, 200, 230))
y += 40
band = (H_PHONE - 50) // 2
order = [pid for f in FAMILIES for pid in groups[f]]
for bi, src in enumerate((SAND, WATER)):
    strip = tile(src, W - 40, band - 6)
    x = 6
    line = 0
    for pid in order:
        g = gun(pid, radius[str(pid)] * meta[str(pid)]["scale"])
        if x + g.size[0] > strip.size[0] - 6:
            x, line = 6, line + 1
        strip.alpha_composite(g, (x, 6 + line * 62 + (56 - g.size[1]) // 2))
        x += g.size[0] + 2
    sheet.alpha_composite(strip, (20, y + bi * band))
sheet.convert("RGB").save(OUT, "WEBP", quality=90, method=6)
print("WROTE", OUT, sheet.size)
