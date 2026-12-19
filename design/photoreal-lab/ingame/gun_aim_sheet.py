"""Sheets for decisions 234 and 235 from the crops of capture_gun_aim.ts.

  python3 gun_aim_sheet.py <crop dir> <out dir>

Reads <crop dir>/<Tank>-before-aim.png and -after-aim.png (and the same with -idle-0..5) and writes
<out dir>/gun-aim-before-after.png (tanks in rows, before | after) and <out dir>/idle-still.png
(The One and Destroyer, a before row and an after row of six frames each).
"""

import sys
from pathlib import Path

from PIL import Image, ImageDraw

crops, out = Path(sys.argv[1]), Path(sys.argv[2])
out.mkdir(parents=True, exist_ok=True)
TANKS_AIM = [("Hellbug", "Hellbug"), ("Punisher", "Punisher (5 Spread)"), ("The_One_Tank", "The One")]
TANKS_IDLE = [("The_One_Tank", "The One"), ("Destroyer", "Destroyer")]
BG = (24, 32, 40)


def label(img, text):
    ImageDraw.Draw(img).text((8, 6), text, fill=(255, 255, 255))


# Aim sheet: one row per tank, before | after.
rows = []
for slug, title in TANKS_AIM:
    pair = []
    for when in ("before", "after"):
        img = Image.open(crops / f"{slug}-{when}-aim.png").convert("RGB")
        label(img, f"{title}: {when}")
        pair.append(img)
    rows.append(pair)
w, h = rows[0][0].size
sheet = Image.new("RGB", (2 * w + 30, len(rows) * (h + 10) + 10), BG)
for r, pair in enumerate(rows):
    for c, img in enumerate(pair):
        sheet.paste(img, (10 + c * (w + 10), 10 + r * (h + 10)))
sheet.save(out / "gun-aim-before-after.png")

# Idle sheet: for each tank a before row and an after row of six frames, 0.2 s apart.
SMALL = 0.5
cells = []
for slug, title in TANKS_IDLE:
    for when in ("before", "after"):
        frames = []
        for i in range(6):
            img = Image.open(crops / f"{slug}-{when}-idle-{i}.png").convert("RGB")
            img = img.resize((int(img.width * SMALL), int(img.height * SMALL)))
            label(img, f"{title} {when} #{i}")
            frames.append(img)
        cells.append(frames)
w, h = cells[0][0].size
sheet = Image.new("RGB", (6 * (w + 6) + 6, len(cells) * (h + 6) + 6), BG)
for r, frames in enumerate(cells):
    for c, img in enumerate(frames):
        sheet.paste(img, (6 + c * (w + 6), 6 + r * (h + 6)))
sheet.save(out / "idle-still.png")
print("wrote", out)
