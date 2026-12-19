"""Before / after sheet of the beam lab (decision 241).

Run: python3 beam_lab_sheet.py <dir> <out png> [<game dir> <game label>]
<dir> holds `before-<water>-<zoom>x.png` and `after-<water>-<zoom>x.png` of capture_beam_lab.ts. Columns:
before | after; rows: shallow 3x, deep 3x (each holds the player, enemy and heal beam, each ending on a
mock bubble), then shallow 1x and deep 1x (phone scale) side by side. With a game dir the real-game
pictures (`beam-<label>-<n>.png` from capture_beam_colour.ts, before = gbefore-d0 / gbefore-d60,
after = gafter-d0 / gafter-d60) are added as two more rows, cropped round the beam end.
"""

import os
import sys

from PIL import Image, ImageDraw

src, out, *rest = sys.argv[1:]
GAP, TOP = 14, 30
rows = []  # (title, before image, after image)


def lab(water, zoom):
    pics = [Image.open(os.path.join(src, f"{k}-{water}-{zoom}x.png")).convert("RGB") for k in ("before", "after")]
    # The reef picture is shorter than the 3x stage: the last 26 px of it are the plain fallback colour.
    return [p.crop((0, 0, p.width, p.height - (26 if water == "shallow" and zoom == 3 else 0))) for p in pics]


for water in ("shallow", "deep"):
    b, a = lab(water, 3)
    rows.append((f"{water}, 3x: player, enemy, heal beam on a bubble", b, a))
for water in ("shallow", "deep"):
    b, a = lab(water, 1)
    rows.append((f"{water}, 1x (in-game size)", b, a))
if rest:
    gdir = rest[0]
    for depth, name in ((0, "shallow"), (60, "deep")):
        pics = []
        for k in ("gbefore", "gafter"):
            im = Image.open(os.path.join(gdir, f"beam-{k}-d{depth}-03.png")).convert("RGB")
            pics.append(im.crop((300, 0, 600, 300)).resize((600, 600), Image.LANCZOS))
        rows.append((f"in the game, {name}: player beam ending on an enemy tank (2x crop)", *pics))

width = max(r[1].width for r in rows) * 2 + GAP * 3
height = sum(r[1].height + TOP + GAP for r in rows) + GAP
sheet = Image.new("RGB", (width, height), (18, 22, 28))
d = ImageDraw.Draw(sheet)
y = GAP
for title, before, after in rows:
    d.text((GAP, y + 8), f"{title}      left: before    right: after", fill=(255, 255, 255))
    y += TOP
    cw = max(r[1].width for r in rows)
    sheet.paste(before, (GAP, y))
    sheet.paste(after, (GAP * 2 + cw, y))
    y += before.height + GAP
sheet.save(out)
