"""Photoreal test, package 4: one labelled before/after sheet from capture_ingame.ts's folders.

Run: python3 design/photoreal-lab/ingame/reef_edge_sheet.py <before_dir> <after_dir> [out.webp]
Default out: design/photoreal-lab/out/ingame/reef-edge.webp. Each pair: today's look (left,
switch off look) and the photoreal test (right): phone upright at depth 0, 20, 40, 60, then
the desktop size at depth 0 and 60.
"""

import os
import sys

from PIL import Image, ImageDraw, ImageFont

BEFORE, AFTER = sys.argv[1], sys.argv[2]
OUT = sys.argv[3] if len(sys.argv) > 3 else "design/photoreal-lab/out/ingame/reef-edge.webp"
BG, FG, DIM = (14, 19, 28), (236, 240, 245), (150, 170, 190)
GAP, PAD = 10, 24


def font(size, bold=False):
    for name in ("DejaVuSans-Bold.ttf" if bold else "DejaVuSans.ttf",):
        for root in ("/usr/share/fonts/truetype/dejavu", "/usr/share/fonts/TTF"):
            path = os.path.join(root, name)
            if os.path.exists(path):
                return ImageFont.truetype(path, size)
    return ImageFont.load_default()


def panel(path, width):
    im = Image.open(path).convert("RGB")
    return im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)


phones = [0, 20, 40, 60]
desks = [0, 60]
PW = 360  # phone panel width
DW = 740  # desktop panel width
title, label, small = font(40, True), font(24, True), font(20)

phone_pairs = [(panel(f"{BEFORE}/phone-d{d}.png", PW), panel(f"{AFTER}/phone-d{d}.png", PW)) for d in phones]
desk_pairs = [(panel(f"{BEFORE}/desktop-d{d}.png", DW), panel(f"{AFTER}/desktop-d{d}.png", DW)) for d in desks]
pair_w = 2 * PW + GAP
width = max(PAD * 2 + 4 * pair_w + 3 * 3 * GAP, PAD * 2 + 4 * DW + 3 * GAP + 2 * GAP)
ph = phone_pairs[0][0].height
dh = desk_pairs[0][0].height
height = PAD + 56 + 70 + ph + 50 + 70 + dh + 30 + PAD
sheet = Image.new("RGB", (width, height), BG)
d = ImageDraw.Draw(sheet)
d.text((PAD, PAD), "Photoreal test in the real game: reef background and giant arena edge", font=title, fill=FG)
y = PAD + 56
d.text((PAD, y + 6), "Phone, upright (390 x 844)   ·   left: today's look (switch off)   ·   right: ?photoreal=1", font=small, fill=DIM)
y += 40
x = PAD
for depth, (a, b) in zip(phones, phone_pairs):
    d.text((x, y), f"depth {depth}", font=label, fill=FG)
    sheet.paste(a, (x, y + 30))
    sheet.paste(b, (x + PW + GAP, y + 30))
    x += pair_w + 3 * GAP
y += 30 + ph + 50
d.text((PAD, y), "Desktop (1440 x 900), depth 0 and 60   ·   each pair: today's look, then ?photoreal=1", font=label, fill=FG)
y += 40
x = PAD
for depth, (a, b) in zip(desks, desk_pairs):
    sheet.paste(a, (x, y))
    sheet.paste(b, (x + DW + GAP, y))
    x += 2 * DW + 3 * GAP
os.makedirs(os.path.dirname(OUT) or ".", exist_ok=True)
sheet.save(OUT, "WEBP", quality=82, method=6)
print("WROTE", OUT, sheet.size, os.path.getsize(OUT), "bytes")
