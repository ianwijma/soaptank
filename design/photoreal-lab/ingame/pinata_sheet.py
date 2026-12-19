"""Before / after sheet of the pinata (decisions 240 and 242), from capture_pinata.ts frames.

Columns: before | after. Rows: shallow (depth 0) and deep (depth 60), photoreal. A third row holds
the New look (no photoreal) after the change, if its frames exist.

Run: python3 pinata_sheet.py <before dir> <after dir> <out png>
Frames are `photoreal-d<depth>-1.png` (and `new-d<depth>-1.png`) of a 390x844 phone at pixel
ratio 2; each is cropped to the part of the field where the three tanks stand.
"""

import os
import sys

from PIL import Image, ImageDraw, ImageFont

before, after, out = sys.argv[1:4]
CROP = (200, 500, 780, 920)  # left, top, right, bottom in device pixels
ZOOM = 1.5
FONT = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 26)
PAD = 12
HEAD = 44


def cell(folder, prefix, depth):
    path = os.path.join(folder, f"{prefix}-d{depth}-1.png")
    if not os.path.exists(path):
        return None
    img = Image.open(path).convert("RGB").crop(CROP)
    return img.resize((int(img.width * ZOOM), int(img.height * ZOOM)), Image.LANCZOS)


rows = [
    ("Shallow (depth 0)", cell(before, "photoreal", 0), cell(after, "photoreal", 0)),
    ("Deep (depth 60)", cell(before, "photoreal", 60), cell(after, "photoreal", 60)),
]
new = [(f"New look, depth {d}", cell(after, "new", d)) for d in (0, 60)]
new = [n for n in new if n[1] is not None]

w = int(CROP[2] - CROP[0]) * ZOOM
h = int(CROP[3] - CROP[1]) * ZOOM
w, h = int(w), int(h)
width = PAD * 3 + w * 2
height = HEAD + (h + HEAD) * (len(rows) + (1 if new else 0)) + PAD
sheet = Image.new("RGB", (width, height), (24, 26, 32))
draw = ImageDraw.Draw(sheet)
draw.text((PAD + 4, 8), "Before (Decoy body, pink)", font=FONT, fill=(255, 190, 215))
draw.text((PAD * 2 + w + 4, 8), "After (Chunky pony, green glow)", font=FONT, fill=(190, 255, 150))
y = HEAD
for label, left, right in rows:
    draw.text((PAD + 4, y + 4), label, font=FONT, fill=(235, 235, 235))
    y += HEAD
    for x, img in ((PAD, left), (PAD * 2 + w, right)):
        if img is not None:
            sheet.paste(img, (x, y))
    y += h
if new:
    draw.text((PAD + 4, y + 4), "New look (no photoreal), after", font=FONT, fill=(235, 235, 235))
    y += HEAD
    for i, (label, img) in enumerate(new[:2]):
        sheet.paste(img, (PAD + i * (PAD + w), y))
        draw.text((PAD + i * (PAD + w) + 8, y + 6), label, font=FONT, fill=(255, 255, 255))
sheet.save(out)
print("wrote", out, sheet.size)
