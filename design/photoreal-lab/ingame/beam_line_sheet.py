"""Before / after sheet for the black line by the beam (decision 235 leftover).

Run: python3 beam_line_sheet.py <before prefix> <after prefix> <out png> <index> [<index> ...]
Each index is a picture `<prefix>-NN.png` of capture_beam_line.ts (the whole page, 1280x800). The sheet
has one row per index: before on the left, after on the right, cropped round the tank.
"""

import sys

from PIL import Image, ImageDraw

before, after, out, *idx = sys.argv[1:]
CROP = (0, 0, 800, 560)
W, H = CROP[2] - CROP[0], CROP[3] - CROP[1]
sheet = Image.new("RGB", (W * 2 + 30, (H + 40) * len(idx) + 10), (20, 24, 30))
d = ImageDraw.Draw(sheet)
for r, i in enumerate(idx):
    y = r * (H + 40) + 40
    for c, (prefix, label) in enumerate(((before, "before"), (after, "after"))):
        im = Image.open(f"{prefix}-{int(i):02d}.png").convert("RGB").crop(CROP)
        sheet.paste(im, (10 + c * (W + 10), y))
        d.text((14 + c * (W + 10), y - 28), f"{label}, aim step {i}", fill=(255, 255, 255))
sheet.save(out)
