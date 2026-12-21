"""Arena edge bulge with a big tank (decision 236): a step sheet from capture_edge_bulge_big.ts.

Run: python3 design/photoreal-lab/ingame/edge_bulge_big_sheet.py <dir> [out.png] [frames]
Reads <dir>/f####.png and <dir>/trace.json. One tile per frame (default 90,138,156,174,192,210,222,234),
the window cropped to the right part of the arena where the tank meets the wall, labelled with the
frame, the tank's centre and the gap between its body edge and the wall (negative: the body is over).
Needs Pillow.
"""

import json
import os
import sys

from PIL import Image, ImageDraw, ImageFont

DIR = sys.argv[1]
OUT = sys.argv[2] if len(sys.argv) > 2 else "design/photoreal-lab/out/ingame/edge-bulge-big.png"
FRAMES = [int(f) for f in (sys.argv[3] if len(sys.argv) > 3 else "90,138,156,174,192,210,222,234").split(",")]
BG, FG = (14, 19, 28), (236, 240, 245)
PAD = 12
COLS = 4
TILE = (440, 400)


def font(size):
    path = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
    return ImageFont.truetype(path, size) if os.path.exists(path) else ImageFont.load_default()


trace = {row["frame"]: row for row in json.load(open(f"{DIR}/trace.json"))}
rows = (len(FRAMES) + COLS - 1) // COLS
sheet = Image.new("RGB", (PAD + COLS * (TILE[0] + PAD), 44 + rows * (TILE[1] + 28 + PAD)), BG)
draw = ImageDraw.Draw(sheet)
draw.text((PAD, 10), "Arena edge bulge, big tank (The One Tank, radius %.0f), driving right" % trace[0]["radius"], font=font(20), fill=FG)
for i, frame in enumerate(FRAMES):
    shot = Image.open(f"{DIR}/f{frame:04d}.png").convert("RGB")
    w, h = shot.size
    # the tank is in the middle of the window; the wall is to the right of it
    box = (w // 2 - 120, h // 2 - TILE[1] // 2, w // 2 - 120 + TILE[0], h // 2 + TILE[1] // 2)
    tile = shot.crop(box)
    x = PAD + (i % COLS) * (TILE[0] + PAD)
    y = 44 + (i // COLS) * (TILE[1] + 28 + PAD)
    sheet.paste(tile, (x, y + 28))
    t = trace[frame]
    note = "centre to wall %.0f (field units)" % (t["wall"] - t["x"])
    draw.text((x, y + 2), f"f{frame}  {note}", font=font(14), fill=FG)
os.makedirs(os.path.dirname(OUT), exist_ok=True)
sheet.save(OUT)
print("wrote", OUT, sheet.size)
