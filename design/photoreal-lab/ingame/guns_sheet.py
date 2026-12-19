"""Photoreal test: the gun sheet (decision 252), drawn from the packed atlas, so it shows what the
game gets.

Run: python3 guns_sheet.py <guns_dir> <sand.png> <water.png> <out.webp>
  guns_dir   the folder holding guns.webp + guns.json
  sand.png   a phone shot (or crop) of clear sand at depth 0
  water.png  a phone shot (or crop) of dark water at depth 60

Rows: the 10 families (variants side by side). Columns: a close-up on sand (player blue
accent) and in dark water (enemy pink accent), then phone size on both: a phone shows about
1 device px per art px, so a gun is drawn with 1 unit = the family's typical part radius.
"""

import json
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFont

GUNS, SAND, WATER, OUT = sys.argv[1:5]
meta = json.load(open(os.path.join(GUNS, "guns.json")))
atlas = Image.open(os.path.join(GUNS, meta["image"])).convert("RGBA")
radius = json.load(open(os.path.join(os.path.dirname(__file__), "..", "..", "..", "src", "game", "data", "part-radius.json")))

FAMILIES = [
    ("1 Single cannon", ["single"]),
    ("2 Heavy cannon", ["heavy", "heavy-long"]),
    ("3 Machine gun", ["mg"]),
    ("4 Twin / parallel", ["twin-2", "twin-3", "twin-5"]),
    ("5 Spread", ["spread-3", "spread-5"]),
    ("6 Beam", ["beam"]),
    ("7 Burst / area", ["burst"]),
    ("8 Launcher", ["launcher"]),
    ("9 Bay / spawner", ["bay"]),
    ("10 Utility device", ["utility"]),
]
PLAYER, ENEMY = (0.36, 0.70, 1.0), (1.0, 0.44, 0.66)
CLOSE = 60  # px per unit in the close-up


def frame(name):
    f = meta["frames"][name]
    return atlas.crop((f["x"], f["y"], f["x"] + f["w"], f["y"] + f["h"])), f


def gun_image(name, unit, tint):
    """The gun at `unit` px per unit, accent tinted; returns (image, pivot)."""
    img, f = frame(name)
    acc, fa = frame(name + "-accent")
    k = unit / f["r"]
    size = (max(1, round(f["w"] * k)), max(1, round(f["h"] * k)))
    base = np.asarray(img.resize(size, Image.LANCZOS), dtype=np.float32) / 255.0
    a2 = np.asarray(acc.resize(size, Image.LANCZOS), dtype=np.float32) / 255.0
    out = base.copy()
    # accent over the gun: the paint's grey shading times the tint
    col = a2[..., :3] * np.array(tint, np.float32) * 1.25
    al = a2[..., 3:4]
    out[..., :3] = base[..., :3] * (1 - al) + np.clip(col, 0, 1) * al
    out = Image.fromarray((np.clip(out, 0, 1) * 255 + 0.5).astype(np.uint8), "RGBA")
    return out, (f["pivot"][0] * k, f["pivot"][1] * k)


def typical_radius(names):
    rs = sorted(radius[p] for p, v in meta["parts"].items() if v["gun"] in names)
    return rs[len(rs) // 2]


def background(src, w, h):
    tile = Image.open(src).convert("RGB")
    bg = Image.new("RGB", (w, h))
    for y in range(0, h, tile.size[1]):
        for x in range(0, w, tile.size[0]):
            bg.paste(tile, (x, y))
    return bg.convert("RGBA")


font_path = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
font = ImageFont.truetype(font_path, 22)
small = ImageFont.truetype(font_path, 15)
big = ImageFont.truetype(font_path, 30)

cell_h = round(2 * CLOSE + 20)
close_w = round(2.8 * CLOSE + 12)
name_w = 230
close_cell = close_w * 3
phone_cell = 210
W = name_w + 2 * close_cell + 2 * phone_cell + 60
H = 110 + len(FAMILIES) * (cell_h + 8)
sheet = Image.new("RGBA", (W, H), (14, 20, 28, 255))
d = ImageDraw.Draw(sheet)
d.text((20, 14), "Photoreal test: the 10 shared gun models (decision 252)", font=big, fill=(240, 240, 240))
d.text((20, 54), "accent tinted: player blue on sand, enemy pink in dark water  -  phone size: 1 unit = the family's typical part radius in device px", font=small, fill=(170, 180, 190))
heads = ["close-up on sand", "close-up in dark water", "phone, sand", "phone, water"]
xs = [name_w, name_w + close_cell + 20, name_w + 2 * close_cell + 40, name_w + 2 * close_cell + 40 + phone_cell + 10]
for x, t in zip(xs, heads):
    d.text((x, 80), t, font=small, fill=(150, 200, 230))
y = 104
for label, names in FAMILIES:
    d.text((20, y + cell_h // 2 - 26), label, font=font, fill=(235, 235, 235))
    rr = typical_radius(names)
    d.text((20, y + cell_h // 2 + 4), "phone: r %.0f px" % rr, font=small, fill=(150, 160, 170))
    for ci, (src, tint) in enumerate(((SAND, PLAYER), (WATER, ENEMY))):
        bg = background(src, close_cell, cell_h)
        for vi, n in enumerate(names):
            g, piv = gun_image(n, CLOSE, tint)
            bg.alpha_composite(g, (6 + vi * close_w, (cell_h - g.size[1]) // 2))
        sheet.alpha_composite(bg, (xs[ci], y))
    for ci, (src, tint) in enumerate(((SAND, PLAYER), (WATER, ENEMY))):
        bg = background(src, phone_cell, cell_h)
        for vi, n in enumerate(names):
            g, piv = gun_image(n, rr, tint)
            bg.alpha_composite(g, (6 + vi * round(2.85 * rr), (cell_h - g.size[1]) // 2))
        sheet.alpha_composite(bg, (xs[2 + ci], y))
    y += cell_h + 8
sheet.convert("RGB").save(OUT, "WEBP", quality=90, method=6)
print("WROTE", OUT, sheet.size)
