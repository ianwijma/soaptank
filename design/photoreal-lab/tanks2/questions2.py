"""Round-2 question pictures and the final before/after (out/round2/questions/).

    python3 questions2.py              # q1 q2 q3 final
    python3 questions2.py q2 final     # some
    python3 questions2.py --resprite   # render the tank sprites and close-ups again

All scenes are on the softened reef (out/round2/backgrounds/soft, see soft_reef.py), composed
by put_looks.build_scene (make_screens framing). Pictures are at most 1800 px wide.
"""
import os
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import put_looks as p  # noqa: E402
from PIL import Image, ImageDraw  # noqa: E402

ms = p.ms
QOUT = os.path.join(p.LAB, "out", "round2", "questions")
SOFT = os.path.join(p.LAB, "out", "round2", "backgrounds", "soft")
JOURNEYS = os.path.join(p.LAB, "out", "round2", "journeys")
INK, GOLD, PANEL = (235, 240, 245), (255, 205, 120), (16, 22, 30)
LIGHT_BG = "A-1-colourful.png"  # the shallow reef in the chosen colour
SCENE_BG = {"S1": LIGHT_BG, "S2": "A-3.png", "S3": "A-5.png"}  # light 1.0, 0.5, 0.0


def font(size, bold=True):
    return ms.font(size, bold)


def centred(d, x, y, w, text, size, fill=GOLD):
    f = font(size)
    d.text((x + (w - d.textlength(text, font=f)) / 2, y), text, font=f, fill=fill)


def card(w, h, title):
    im = Image.new("RGB", (w, h), PANEL)
    d = ImageDraw.Draw(im)
    d.text((24, 18), title, font=font(52), fill=INK)
    return im, d


_SCENES = {}


def scene(look, sc, bgname=None):
    """A game screen (1650x1350) with one look on the soft reef; also saved to bubbles/screens."""
    bgname = bgname or SCENE_BG[sc]
    key = (look, sc, bgname)
    if key not in _SCENES:
        im = p.build_scene(sc, look, os.path.join(SOFT, bgname))
        if bgname == SCENE_BG[sc]:
            os.makedirs(os.path.join(p.OUT, "screens"), exist_ok=True)
            im.save(os.path.join(p.OUT, "screens", "%s-%s.png" % (look, sc)))
        _SCENES[key] = im
    return _SCENES[key]


# --------------------------------------------------------------------- q1 ----


def q1():
    opts = [("L3", "Blend"), ("L1", "Soap film"), ("L2", "Air under water")]
    cw, gap, lm = 580, 15, 15
    sh = round(cw * 1350 / 1650)
    top = 110
    im, d = card(lm * 2 + 3 * cw + 2 * gap, top + 60 + cw + 2 * sh + 2 * gap + 20, "Question 1 of 5: bubble look")
    for j, (k, label) in enumerate(opts):
        x = lm + j * (cw + gap)
        centred(d, x, top, cw, label, 44)
        y = top + 60
        close = Image.open(p.closeup_new(k)).convert("RGB").resize((cw, cw), Image.LANCZOS)
        im.paste(close, (x, y))
        y += cw + gap
        for sc in ("S1", "S3"):
            im.paste(scene(k, sc).resize((cw, sh), Image.LANCZOS), (x, y))
            y += sh + gap
    return im


# --------------------------------------------------------------------- q2 ----


def q2():
    opts = [("A-1-natural.png", "Natural"), ("A-1-colourful.png", "Colourful"), ("A-1-very-colourful.png", "Very colourful")]
    cw, gap, lm = 580, 15, 15
    sh = round(cw * 1350 / 1650)
    tw = 290
    th = round(tw * 1350 / 1650)
    top = 110
    im, d = card(lm * 2 + 3 * cw + 2 * gap, top + 60 + sh + gap + th + 20, "Question 2 of 5: reef colour")
    for j, (bg, label) in enumerate(opts):
        x = lm + j * (cw + gap)
        centred(d, x, top, cw, label, 44)
        y = top + 60
        im.paste(scene("L3", "S1", bg).resize((cw, sh), Image.LANCZOS), (x, y))
        thumb = Image.open(os.path.join(SOFT, bg)).convert("RGB").resize((tw, th), Image.LANCZOS)
        im.paste(thumb, (x + (cw - tw) // 2, y + sh + gap))
    return im


# --------------------------------------------------------------------- q3 ----

# still times in the journey videos (from live/journeys/journeys.js 'stills')
STILLS = {
    "J1": {"leave": 2.42, "just out": 2.9, "travel": 3.7, "join": 6.0},
    "J2": {"leave": 1.68, "just out": 1.95, "travel": 2.6, "join": 4.75},
    "J3": {"leave": 2.75, "just out": 3.3, "travel": 4.3, "join": 6.05},
}
CROP = (0, 64, 826, 612)  # cuts off the small captions (top left) and the clock (bottom right)


def frame(j, t, tmp):
    out = os.path.join(tmp, "%s-%.2f.png" % (j, t))
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", str(t), "-i", os.path.join(JOURNEYS, j + ".mp4"), "-frames:v", "1", out], check=True)
    return Image.open(out).convert("RGB").crop(CROP)


def q3():
    moments = ["leave", "just out", "travel", "join"]
    opts = [
        ("Pinch off + floating bubbles", ["J1", "J1", "J3", "J3"]),
        ("Pinch off", ["J1"] * 4),
        ("Budding", ["J3"] * 4),
        ("Slip through", ["J2"] * 4),
    ]
    cw, gap, lm = 432, 12, 15
    chh = round(cw * (CROP[3] - CROP[1]) / (CROP[2] - CROP[0]))
    top = 100
    rowh = 58 + chh + 22
    im, d = card(lm * 2 + 4 * cw + 3 * gap, top + 50 + 4 * rowh, "Question 3 of 5: arena journey")
    for c, m in enumerate(moments):
        centred(d, lm + c * (cw + gap), top, cw, m, 30, (170, 185, 200))
    with tempfile.TemporaryDirectory(dir=QOUT) as tmp:  # removed again when done
        for r, (label, src) in enumerate(opts):
            y = top + 50 + r * rowh
            d.text((lm, y), label, font=font(40), fill=GOLD)
            for c, (j, m) in enumerate(zip(src, moments)):
                im.paste(frame(j, STILLS[j][m], tmp).resize((cw, chh), Image.LANCZOS), (lm + c * (cw + gap), y + 54))
    return im


# ------------------------------------------------------------------ final ----


def final():
    tw, th, gap, lm, top = 800, 655, 20, 200, 150
    im, d = card(lm + 2 * tw + gap + 20, top + 3 * (th + gap) + 10, "Soap Tank: today and new")
    centred(d, lm, top - 50, tw, "today (real capture)", 34)
    centred(d, lm + tw + gap, top - 50, tw, "new: Blend, Colourful, soft reef", 34)
    for i, (sc, lab) in enumerate((("S1", "light 1.0"), ("S2", "light 0.5"), ("S3", "light 0.0"))):
        y = top + i * (th + gap)
        d.text((20, y + th / 2 - 20), lab, font=font(34), fill=INK)
        real = Image.open(os.path.join(ms.REAL, ms.SCENES[sc]["real"])).convert("RGB")
        im.paste(real.resize((tw, th), Image.LANCZOS), (lm, y))
        im.paste(scene("L3", sc).resize((tw, th), Image.LANCZOS), (lm + tw + gap, y))
    return im


def main():
    p.RESPRITE = "--resprite" in sys.argv
    os.makedirs(QOUT, exist_ok=True)
    which = [a for a in sys.argv[1:] if not a.startswith("--")] or ["q1", "q2", "q3", "final"]
    for q in which:
        im = {"q1": q1, "q2": q2, "q3": q3, "final": final}[q]()
        if q != "final":
            assert im.width <= 1800, im.width
        name = "final-before-after.png" if q == "final" else q + ".png"
        im.save(os.path.join(QOUT, name))
        print("wrote", os.path.join(QOUT, name), im.size, flush=True)
        p.RESPRITE = False  # sprites shared between pictures are rendered once


if __name__ == "__main__":
    main()
