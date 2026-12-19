"""Before/after sheet for decision 237 (photoreal tank pictures in the tank choosers).

Joins the pictures capture_choosers.ts took: <before dir> and <after dir> each hold cards-desktop.png,
list-desktop.png, cards-phone.png and list-phone.png. One row per picture, before on the left and
after on the right, each labelled.

Run: python3 choosers_sheet.py <before dir> <after dir> <out png>
"""

import os
import sys

from PIL import Image, ImageDraw, ImageFont

FONTS = "/usr/share/fonts/truetype/dejavu/DejaVuSans"
f_row = ImageFont.truetype(FONTS + "-Bold.ttf", 26)
f_col = ImageFont.truetype(FONTS + "-Bold.ttf", 22)

ROWS = [
    ("cards-desktop", "Upgrade Your Tank cards, desktop 1280x800", (760, 520)),
    ("list-desktop", "All tanks list, desktop 1280x800", (760, 520)),
    ("cards-phone", "Upgrade Your Tank cards, phone 390x844 (DPR 2)", (380, 760)),
    ("list-phone", "All tanks list, phone 390x844 (DPR 2)", (380, 760)),
]
GAP, PAD, BG = 24, 24, (24, 30, 40)


def fit(img, box):
    scale = min(box[0] / img.width, box[1] / img.height, 1.0)
    return img.resize((max(1, round(img.width * scale)), max(1, round(img.height * scale))), Image.LANCZOS)


def main(before, after, out):
    rows = []
    for name, title, box in ROWS:
        pair = []
        for folder in (before, after):
            path = os.path.join(folder, name + ".png")
            pair.append(fit(Image.open(path).convert("RGB"), box) if os.path.exists(path) else None)
        rows.append((title, box, pair))
    cell_w = max(box[0] for _, box, _ in rows)
    width = PAD * 2 + cell_w * 2 + GAP
    height = PAD
    for _, box, pair in rows:
        height += 44 + 34 + max((p.height for p in pair if p), default=40) + GAP
    sheet = Image.new("RGB", (width, height), BG)
    draw = ImageDraw.Draw(sheet)
    y = PAD
    for title, box, pair in rows:
        draw.text((PAD, y), title, font=f_row, fill=(255, 255, 255))
        y += 44
        for i, (label, img) in enumerate((("before", pair[0]), ("after", pair[1]))):
            x = PAD + i * (cell_w + GAP)
            draw.text((x, y), label, font=f_col, fill=(160, 210, 255))
            if img:
                sheet.paste(img, (x, y + 34))
        y += 34 + max((p.height for p in pair if p), default=40) + GAP
    # A zoom row, after only: the pictures of two cards and of three list rows, 3x.
    zooms = [
        ("cards-desktop", (120, 220, 360, 350), "zoom 3x: card picture (72 px), after"),
        ("cards-desktop", (430, 220, 570, 350), "zoom 3x: another card"),
        ("list-desktop", (440, 228, 540, 300), "zoom 3x: list row (36 px), after"),
    ]
    crops = []
    for name, box, title in zooms:
        img = Image.open(os.path.join(after, name + ".png")).convert("RGB").crop(box)
        crops.append((title, img.resize((img.width * 3, img.height * 3), Image.LANCZOS)))
    zoom_h = 34 + max(c.height for _, c in crops) + 44
    full = Image.new("RGB", (width, height + zoom_h), BG)
    full.paste(sheet, (0, 0))
    draw = ImageDraw.Draw(full)
    x = PAD
    for title, crop in crops:
        draw.text((x, height), title, font=f_col, fill=(160, 210, 255))
        full.paste(crop, (x, height + 34))
        x += crop.width + GAP
    sheet = full
    sheet.save(out)
    print(out, sheet.size)


if __name__ == "__main__":
    main(*sys.argv[1:4])
