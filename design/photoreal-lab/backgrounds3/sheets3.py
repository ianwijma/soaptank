"""Round-3 sheets: the descent (round 2 row and new row) and the reef with tanks.

usage: python3 sheets3.py <work_dir>
Reads out/round2/backgrounds (round 2) and out/round3/backgrounds (new A-1..A-5) and
writes sheet-descent.png and reef-fight.png into out/round3/backgrounds.
reef-fight: the game scenes S1, S2, S3 (light 1.0, 0.5, 0.0) of tanks2/put_looks.py in the
"Soap film" look (L1) over the new A-1, A-3, A-5. Its sprite and ground caches are pointed
at <work_dir>, so the round-2 caches are neither used nor touched.
"""

import os
import shutil
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
LAB = os.path.join(HERE, "..")
sys.path.insert(0, os.path.join(LAB, "tanks2"))
import put_looks as p  # noqa: E402
from PIL import Image, ImageDraw, ImageFont  # noqa: E402

WORK = os.path.abspath(sys.argv[1])
R2 = os.path.join(LAB, "out", "round2", "backgrounds")
R3 = os.path.join(LAB, "out", "round3", "backgrounds")
BG, FG, SUB, CAP = (14, 20, 30), (230, 240, 248), (160, 205, 225), (200, 215, 225)


def font(size):
    for f in ("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", "/usr/share/fonts/dejavu/DejaVuSans.ttf"):
        if os.path.exists(f):
            return ImageFont.truetype(f, size)
    return ImageFont.load_default(size)


def tile(path, w, h):
    return Image.open(path).convert("RGB").resize((w, h), Image.LANCZOS)


# ---- descent: round 2 (Colourful, as delivered) and round 3 (Natural)
tw, th, pad, top, lab = 420, 344, 20, 96, 46
names = ["A-1  shallow", "A-2", "A-3", "A-4", "A-5  abyss"]
sheet = Image.new("RGB", (pad + 5 * (tw + pad), top + 2 * (th + lab + 40)), BG)
dr = ImageDraw.Draw(sheet)
dr.text((pad, 28), "Reef to abyss: round 2 and round 3", font=font(38), fill=FG)
for r, (row, d) in enumerate((("Round 2", R2), ("Round 3 (Natural)", R3))):
    y = top + r * (th + lab + 40)
    dr.text((pad, y), row, font=font(24), fill=SUB)
    for c in range(5):
        x = pad + c * (tw + pad)
        sheet.paste(tile(os.path.join(d, f"A-{c + 1}.png"), tw, th), (x, y + 34))
        dr.text((x, y + 34 + th + 6), names[c], font=font(18), fill=CAP)
sheet.save(os.path.join(R3, "sheet-descent.png"))
print("wrote sheet-descent.png", flush=True)

# ---- reef with tanks, Soap film look
p.OUT = os.path.join(WORK, "bubbles")
p.SPR = os.path.join(p.OUT, "sprites")
p.GRD = os.path.join(p.OUT, "grounds")
soft = os.path.join(WORK, "soft")  # 'soft' folder: put_looks then leaves the ground as it is
os.makedirs(soft, exist_ok=True)
scenes = [("S1", "A-1.png", "A-1  light 1.0"), ("S2", "A-3.png", "A-3  light 0.5"), ("S3", "A-5.png", "A-5  light 0.0")]
sw, sh, gap = 760, 622, 20
im = Image.new("RGB", (gap + 3 * (sw + gap), 110 + sh + 60), BG)
dr = ImageDraw.Draw(im)
dr.text((gap, 28), "Round 3 reef with tanks (Soap film)", font=font(38), fill=FG)
for i, (sc, bg, label) in enumerate(scenes):
    shutil.copy(os.path.join(R3, bg), os.path.join(soft, bg))
    shot = p.build_scene(sc, "L1", os.path.join(soft, bg))
    x = gap + i * (sw + gap)
    im.paste(shot.resize((sw, sh), Image.LANCZOS), (x, 100))
    dr.text((x, 100 + sh + 10), label, font=font(22), fill=CAP)
im.save(os.path.join(R3, "reef-fight.png"))
print("wrote reef-fight.png", flush=True)
