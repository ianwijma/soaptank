"""Compose the labelled sheets from the rendered PNGs. python3 make_sheets.py"""
import os
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.normpath(os.path.join(HERE, "..", "out", "tanks"))
NAMES = {1: "Strap harness", 2: "Net float", 3: "Wand ring", 4: "Core gun", 5: "Diver frame", 6: "Suction feet", 7: "Wire cradle", 8: "Foam collar", 9: "Reef growth", 10: "Clamp joint"}
SLUG = {1: "strap", 2: "net", 3: "wand", 4: "core", 5: "diver", 6: "suction", 7: "cradle", 8: "foam", 9: "reef", 10: "clamp"}
WEAPON = {1: "2003 Machine Gun", 2: "2015 Bubble Thrower", 3: "2017 Beam Cannon", 4: "2002 Heavy Cannon", 5: "2001 Basic Cannon", 6: "2007 3 Spread", 7: "2023 Rail Driver", 8: "3015 Rocket Launcher", 9: "2011 Leech Cannon", 10: "2006 2 Parallel"}
NOTE = {
    1: "bands dent the film; saddle plate where they cross",
    2: "knotted net over the cap; gun lashed with rope turns",
    3: "film stretched across the ring; gun on a cantilever plate",
    4: "gun hangs inside; barrel leaves through a sealed collar",
    5: "brass helmet flange, ribs, bolts and portholes",
    6: "tripod; wet suction cups dimple the film",
    7: "struts and tensioned cables; feet dimple the film",
    8: "gun stub held in a ring of tiny bubbles",
    9: "barnacle crust and coral fingers grip the film",
    10: "clamp bridges the seam between two bubbles",
}
BG = (18, 28, 36)
FG = (235, 240, 244)
DIM = (150, 166, 178)


def font(size, bold=False):
    p = "/usr/share/fonts/truetype/dejavu/DejaVuSans%s.ttf" % ("-Bold" if bold else "")
    return ImageFont.truetype(p, size)


def img(n):
    return Image.open(os.path.join(OUT, "%02d-%s.png" % (n, SLUG[n]))).convert("RGB")


def sheet(ids, title, path, extra_title):
    tile = 600
    cols, rows = 3, 2
    pad = 24
    head = 96
    cap = 78
    W = cols * tile + (cols + 1) * pad
    H = head + rows * (tile + cap) + (rows + 1) * pad
    s = Image.new("RGB", (W, H), BG)
    d = ImageDraw.Draw(s)
    d.text((pad, 22), title, font=font(34, True), fill=FG)
    d.text((pad, 62), extra_title, font=font(18), fill=DIM)
    for i, n in enumerate(ids):
        cx = pad + (i % cols) * (tile + pad)
        cy = head + pad + (i // cols) * (tile + cap + pad)
        s.paste(img(n).resize((tile, tile), Image.LANCZOS), (cx, cy))
        d.text((cx + 6, cy + tile + 8), "%d  %s" % (n, NAMES[n]), font=font(26, True), fill=FG)
        d.text((cx + 6, cy + tile + 40), WEAPON[n], font=font(18), fill=(255, 205, 120))
        d.text((cx + 6, cy + tile + 60), NOTE[n], font=font(15), fill=DIM)
    # legend in the free 6th cell
    if len(ids) < cols * rows:
        i = len(ids)
        cx = pad + (i % cols) * (tile + pad)
        cy = head + pad + (i // cols) * (tile + cap + pad)
        d.text((cx, cy + 10), "Same body, light and camera for every design.", font=font(20, True), fill=FG)
        lines = [
            "Top-down, 8 degree tilt, barrel points up.",
            "Weapons are real game parts (IDs shown).",
            "Film: thin hollow shell, Fresnel rim,",
            "thin-film colours drained by gravity,",
            "shared flat walls with a liquid border.",
            "Concept art only. No game files touched.",
        ]
        for k, t in enumerate(lines):
            d.text((cx, cy + 50 + k * 28), t, font=font(18), fill=DIM)
    s.save(path)
    print("wrote", path, s.size)


def game_sheet(path):
    # union bounding box of all sprites so one crop keeps the shared origin
    boxes = []
    sprites = {}
    for n in range(1, 11):
        im = Image.open(os.path.join(OUT, "cut", "%02d-%s.png" % (n, SLUG[n]))).convert("RGBA")
        sprites[n] = im
        a = im.split()[3].point(lambda v: 255 if v > 12 else 0)
        boxes.append(a.getbbox())
    x0 = min(b[0] for b in boxes)
    y0 = min(b[1] for b in boxes)
    x1 = max(b[2] for b in boxes)
    y1 = max(b[3] for b in boxes)
    # main bubble: 2 world units across; 900 px / 5.0 units
    bubble_px = 2.0 * 900 / 5.0
    sc1 = 65.0 / bubble_px
    cell1 = (round((x1 - x0) * sc1), round((y1 - y0) * sc1))
    cell2 = (cell1[0] * 2, cell1[1] * 2)
    pad = 22
    cols1 = 10
    cols2 = 5
    W = max(cols1 * (cell1[0] + pad) + pad, cols2 * (cell2[0] + pad) + pad)
    head = 150
    lab = 24
    H = head + (cell1[1] + lab + pad) + 40 + 2 * (cell2[1] + lab + pad) + 30
    s = Image.new("RGB", (W, H), (22, 36, 52))
    d = ImageDraw.Draw(s)
    d.text((pad, 20), "Game size check: all ten mounts, main bubble about 65 px across", font=font(28, True), fill=FG)
    d.text((pad, 62), "Top row: 1x (real in-game pixels). Below: 2x (high-DPI). Sprites cropped to one shared frame.", font=font(17), fill=DIM)
    d.text((pad, 92), "1x", font=font(22, True), fill=(255, 205, 120))

    def place(n, scale, x, y, cell):
        im = sprites[n].crop((x0, y0, x1, y1)).resize(cell, Image.LANCZOS)
        s.paste(im, (x, y), im)
        d.text((x, y + cell[1] + 2), "%d %s" % (n, NAMES[n]), font=font(13 if scale == 1 else 18), fill=DIM)

    for i, n in enumerate(range(1, 11)):
        place(n, 1, pad + i * (cell1[0] + pad), head - 40 + 30, cell1)
    y2 = head - 40 + 30 + cell1[1] + lab + pad + 10
    d.text((pad, y2 - 4), "2x", font=font(22, True), fill=(255, 205, 120))
    for i, n in enumerate(range(1, 11)):
        r, c = divmod(i, cols2)
        place(n, 2, pad + c * (cell2[0] + pad), y2 + 28 + r * (cell2[1] + lab + pad), cell2)
    s.save(path)
    print("wrote", path, s.size, "scale1x", round(sc1, 3))


if __name__ == "__main__":
    sheet([1, 2, 3, 4, 5], "Soap Tank photoreal mounts A (1-5)", os.path.join(OUT, "sheet-mounts-a.png"), "Ten ways to hold a weapon on a soap-bubble tank. Same body, light and camera.")
    sheet([6, 7, 8, 9, 10], "Soap Tank photoreal mounts B (6-10)", os.path.join(OUT, "sheet-mounts-b.png"), "Ten ways to hold a weapon on a soap-bubble tank. Same body, light and camera.")
    game_sheet(os.path.join(OUT, "sheet-game-size.png"))
