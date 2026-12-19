"""Arena cleared (decision 231): a six-frame sheet from capture_arena_cleared.ts's frames.

Run: python3 design/photoreal-lab/ingame/arena_cleared_sheet.py <frames dir> <out.png>
<frames dir> holds f0000.jpg ... and marks.json (fps, the frame the others die, the frame the last
one dies). Default out: design/photoreal-lab/out/ingame/arena-cleared-sheet.png. Needs Pillow.
"""

import json
import os
import sys

from PIL import Image, ImageDraw, ImageFont

FRAMES = sys.argv[1]
OUT = sys.argv[2] if len(sys.argv) > 2 else "design/photoreal-lab/out/ingame/arena-cleared-sheet.png"
marks = json.load(open(f"{FRAMES}/marks.json"))
fps, last, n = marks["fps"], marks["killLast"], marks["frames"]
# before the last kill, the kill, and four moments after it (the XP flight is over after about 1 s)
picks = [(last - 5, "before the last kill")]
picks += [(last + round(fps * t), label) for t, label in
          [(0.0, "last enemy dies"), (0.2, "+0.2 s"), (0.45, "+0.45 s"), (0.8, "+0.8 s"), (2.5, "+2.5 s")]]
picks = [(min(max(i, 0), n - 1), label) for i, label in picks]
BG, FG, DIM = (14, 19, 28), (236, 240, 245), (150, 170, 190)
GAP, PAD, PW = 10, 20, 280


def font(size, bold=False):
    name = "DejaVuSans-Bold.ttf" if bold else "DejaVuSans.ttf"
    for root in ("/usr/share/fonts/truetype/dejavu", "/usr/share/fonts/TTF"):
        path = os.path.join(root, name)
        if os.path.exists(path):
            return ImageFont.truetype(path, size)
    return ImageFont.load_default()


title, label = font(26, True), font(18, True)
tiles = []
for i, text in picks:
    im = Image.open(f"{FRAMES}/f{i:04d}.jpg").convert("RGB")
    tiles.append((text, i, im.resize((PW, round(im.height * PW / im.width)), Image.LANCZOS)))
th = tiles[0][2].height
width = PAD * 2 + len(tiles) * PW + (len(tiles) - 1) * GAP
height = PAD + 40 + 50 + th + PAD
sheet = Image.new("RGB", (width, height), BG)
d = ImageDraw.Draw(sheet)
d.text((PAD, PAD), "Arena cleared in the real game, photoreal, phone 390 x 844", font=title, fill=FG)
x = PAD
for text, i, tile in tiles:
    d.text((x, PAD + 40), text, font=label, fill=FG)
    d.text((x, PAD + 40 + 24), f"frame {i} ({i / fps:.2f} s)", font=font(14), fill=DIM)
    sheet.paste(tile, (x, PAD + 40 + 50))
    x += PW + GAP
os.makedirs(os.path.dirname(OUT) or ".", exist_ok=True)
sheet.save(OUT)
print("WROTE", OUT, sheet.size, os.path.getsize(OUT), "bytes")
