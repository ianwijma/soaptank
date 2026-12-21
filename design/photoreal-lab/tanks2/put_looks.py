"""Put a round-2 bubble look into the make_screens.py scenes, and make the round-2 deliverables.

    python3 put_looks.py scene <L1|L2|L3> <S1|S2|S3> [--bg path.png] [--resprite]
        renders a sprite per tank, where it stands in the scene (Blender, tank.py), and composes
        the scene like make_screens.py -> out/round2/bubbles/screens/<look>-<scene>.png
    python3 put_looks.py closeups [--resprite]     -> out/round2/bubbles/L1.png L2.png L3.png
    python3 put_looks.py sheet [--resprite]        -> out/round2/bubbles/sheet-bubbles.png

Sprites are rendered WITH the real ground below them (hidden from the camera, seen through and
in the bubbles), so each sprite belongs to one place: it is pasted back unrotated at the position
it was rendered for (the tank itself is turned in Blender). Sprites are cached in
out/round2/bubbles/sprites/<look>/<key>/; --resprite renders them again.
"""
import argparse
import math
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "screens"))
sys.path.insert(0, HERE)
import grounds  # noqa: E402
import make_screens as ms  # noqa: E402
import numpy as np  # noqa: E402
from make_screens import H, W, TANK_SCALE, blur, load_rgb, to_img  # noqa: E402
from PIL import Image, ImageDraw  # noqa: E402

LAB = ms.LAB
OUT = os.path.join(LAB, "out", "round2", "bubbles")
SPR = os.path.join(OUT, "sprites")
GRD = os.path.join(OUT, "grounds")
BEFORE = os.path.join(OUT, "before")
LOOKS = {"L1": "Soap film", "L2": "Air under water", "L3": "Blend"}
INFERNO, E54 = "A10000059", "E10000054"
SPRITE_PPU = 90.0  # 4.5 px per game unit, like the make_screens sprites
SPRITE_RES = 640
SAMPLES = 96
RESPRITE = False

# the two settings of the sheet: (background, soft, level) as make_screens S1 (light) and S3 (dark)
ENVS = {"light": ("A-1-colourful.png", 0.95, 1.0), "dark": ("A-5.png", 0.3, 0.0)}
# player and enemy, facing each other, at real game size (3 px per game unit)
PAIR = [("player", INFERNO, (640, 675), 0.0), ("enemy", E54, (965, 675), 180.0)]
PAIR_BOX = (455, 525, 1065, 825)  # 610 x 300 px of the 1650x1350 game canvas


def bg_slug(bgpath):
    """A short name for a background path (the soft reef copies share file names)."""
    d = os.path.basename(os.path.dirname(bgpath))
    return ("soft-" if d == "soft" else "") + os.path.splitext(os.path.basename(bgpath))[0]


def ground_png(bgpath, soft):
    if os.path.basename(os.path.dirname(bgpath)) == "soft":
        soft = 0.0  # the soft reef copies are softened already
    os.makedirs(GRD, exist_ok=True)
    p = os.path.join(GRD, "%s-%d.png" % (bg_slug(bgpath), round(soft * 100)))
    if not os.path.exists(p):
        to_img(grounds.ground(bgpath, soft)).save(p)
    return p


def bgdir():
    """The softened round-2 reef when it is there, else the round-2 reef, else the first one."""
    r2 = os.path.join(LAB, "out", "round2", "backgrounds")
    for d in (os.path.join(r2, "soft"), r2):
        if os.path.exists(os.path.join(d, "A-1.png")):
            return d
    return ms.BGDIR


def shot_lights(pos, shots, level, reach=300.0):
    """Lights for the shots flying within reach of a tank: 'dx,dy,r,g,b,watts;...'."""
    out = []
    for kind, start, aim, d, _trail in shots:
        p = ms.barrel_tip(start, aim, d)
        dx, dy = p[0] - pos[0], p[1] - pos[1]
        if math.hypot(dx, dy) < reach:
            col = (0.35, 0.8, 1.0) if kind == "bp" else (1.0, 0.35, 0.5)
            out.append("%.1f,%.1f,%.2f,%.2f,%.2f,%.1f" % (dx, dy, *col, 8.0 + 40.0 * (1.0 - level)))
    return ";".join(out)


def blender_tank(look, did, side, ground, pos, aim, ppu, res, samples, mode, out, level, shots=""):
    if os.path.exists(out) and not RESPRITE:
        return out
    os.makedirs(os.path.dirname(out), exist_ok=True)
    cmd = ["blender", "-b", "-P", os.path.join(HERE, "tank.py"), "--", look, did, side, ground, str(pos[0]), str(pos[1]), str(aim), str(ppu), str(res), str(samples), mode, out, str(level), shots]
    print("render", look, did, side, os.path.basename(out), flush=True)
    log = out + ".log"
    with open(log, "w") as f:
        subprocess.run(cmd, check=True, stdout=f, stderr=subprocess.STDOUT)
    os.remove(log)
    return out


def sprite(look, key, name, did, side, ground, pos, aim, level, shots=""):
    out = os.path.join(SPR, look, key, name + ".png")
    return blender_tank(look, did, side, ground, pos, aim, SPRITE_PPU, SPRITE_RES, SAMPLES, "sprite", out, level, shots)


def load_sprite(path, scale=TANK_SCALE):
    im = Image.open(path).convert("RGBA")
    sz = round(im.width * scale)
    a = np.asarray(im.resize((sz, sz), Image.LANCZOS), dtype=np.float32) / 255.0
    rgb = np.where(a[..., 3:4] > 1e-3, a[..., :3] / np.maximum(a[..., 3:4], 1e-3), 0)  # un-premultiply
    return np.clip(rgb, 0, 1), a[..., 3]


def paste_new(canvas, path, pos, level):
    """A round-2 sprite: no halo, no re-tint (the light is in the render), a faint soft shadow."""
    rgb, al = load_sprite(path)
    ms.paste(canvas, rgb, al, pos, shadow=(0.1 if level > 0.3 else 0.0))


# ------------------------------------------------------------- scenes -----


def arena_edge(canvas, dist, dxx, dyy, level):
    """The giant bubble's wall seen from inside: a translucent sphere surface, no even line.
    Brightness grows softly toward the edge (more film is seen edge-on there), is strongest
    toward the light (up and to the left) and nearly gone on the far side; pale interference
    bands run along it; just outside, a faint soft spill."""
    inside = np.clip(dist, 0, None)
    fall = np.exp(-np.power(inside / 70.0, 1.15)) * (dist > -2)
    spill = np.exp(-((np.clip(-dist, 0, None) / 10.0) ** 2)) * (dist <= -2) * 0.35
    ang = np.arctan2(-dyy, dxx)
    toward = np.clip(np.cos(ang - math.radians(128)), 0, 1) ** 1.6  # the key light's side
    vary = 0.18 + 0.82 * toward
    vary = vary * (0.85 + 0.15 * np.sin(ang * 7.0 + 1.3))  # the wall is never even
    k = (fall + spill) * vary * (0.30 + 0.25 * (1 - level))
    # pale bands: a thin-film ramp along the wall, from silver-white to pale gold and lilac
    t = inside / 26.0 + 0.6 * np.sin(ang * 3.0)
    band = np.stack([0.80 + 0.12 * np.sin(t), 0.84 + 0.10 * np.sin(t + 2.1), 0.92 + 0.08 * np.sin(t + 4.2)], -1)
    return canvas * (1 - 0.25 * k[..., None]) + band * k[..., None]


def side_of(name):
    return "player" if name == "player" else "enemy"


def build_scene(scene, look, bgpath):
    """make_screens.build_scene with the round-2 sprites (same giant bubble, shots, HUD)."""
    cfg = ms.SCENES[scene]
    A, level = cfg["A"], cfg["level"]
    bg = load_rgb(bgpath)
    if bg.shape[:2] != (H, W):
        bg = np.asarray(Image.fromarray((bg * 255).astype(np.uint8)).resize((W, H), Image.LANCZOS), dtype=np.float32) / 255.0
    gp = ground_png(bgpath, cfg["soft"])
    key = "%s-%s" % (scene, bg_slug(bgpath))
    paths = {}
    for name, tid, pos, aim in ms.TANKS[scene]:
        paths[name] = sprite(look, key, name, tid, side_of(name), gp, pos, aim, level, shot_lights(pos, ms.SHOTS[scene], level))
    tint_s = tuple(float(x) for x in bg.reshape(-1, 3).mean(axis=0))
    frgb, fal = ms.giant_layer(cfg["giant"], A)
    inside = blur((fal > 0.01).astype(np.float32), 5)
    frgb, fal = ms.film_grade(frgb, fal, cfg, tint_s)
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    dxx, dyy = xx - A[0], yy - A[1]
    redge = np.full((H, W), ms.R, dtype=np.float32)
    if cfg["giant"] == "bulge":
        dphi = np.angle(np.exp(1j * (np.arctan2(-dyy, dxx) - math.radians(ms.BULGE_DEG))))
        redge = ms.R * (1 + ms.BULGE_AMP * np.exp(-((dphi / 0.17) ** 2)))
    dist = redge - np.hypot(dxx, dyy)
    wgt = 0.1 + 0.9 * np.exp(-np.power(np.clip(dist, 0, None) / cfg["band"], 1.3))
    fal = fal * wgt * cfg.get("alpha", 1.0)
    if scene == "S3":
        name, tid, pos, aim = ms.TANKS["S3"][-1]
        _rgb, tal = load_sprite(paths[name])
        full = np.zeros((H, W), dtype=np.float32)
        th, tw_ = tal.shape
        x0, y0 = int(pos[0] - tw_ / 2), int(pos[1] - th / 2)
        full[max(0, y0) : min(H, y0 + th), max(0, x0) : min(W, x0 + tw_)] = tal[max(0, -y0) : min(th, H - y0), max(0, -x0) : min(tw_, W - x0)]
        fal = fal * (1 - 0.7 * blur(np.clip(full * 2, 0, 1), 14))
    far = blur(bg, 7) * (0.55 if level > 0.3 else 0.5)
    inner = load_rgb(gp)
    canvas = inner * inside[..., None] + far * (1 - inside[..., None])
    for name, tid, pos, aim in sorted(ms.TANKS[scene], key=lambda t: t[2][1]):
        paste_new(canvas, paths[name], pos, level)
    old = os.path.join(ms.OUT, "sprites", scene)  # bullets as before
    for kind, start, aim, d, trail in ms.SHOTS[scene]:
        ms.draw_shot(canvas, kind, ms.barrel_tip(start, aim, d), aim, trail, old, tint_s, level)
    canvas = canvas * (1 - fal[..., None]) + frgb * fal[..., None]
    canvas = arena_edge(canvas, dist, dxx, dyy, level)
    canvas = ms.bloom(canvas, level)
    canvas = canvas + (np.random.default_rng(3).normal(0, 0.006, canvas.shape)).astype(np.float32)
    hrgb, ha = ms.hud_layer()
    canvas = canvas * (1 - ha[..., None]) + hrgb * ha[..., None]
    return to_img(canvas)


# ------------------------------------------------------------ the sheet -----


def env_ground(env):
    bgname, soft, level = ENVS[env]
    return ground_png(os.path.join(bgdir(), bgname), soft), level


def pair_new(look, env):
    gp, level = env_ground(env)
    canvas = load_rgb(gp).copy()
    for name, did, pos, aim in PAIR:
        p = sprite(look, "pair-" + env, name, did, name, gp, pos, aim, level)
        paste_new(canvas, p, pos, level)
    canvas = ms.bloom(canvas, level)
    return to_img(canvas).crop(PAIR_BOX)


def pair_before(env):
    """The current look, composed as make_screens.py does (S1 settings on light, S3 on dark)."""
    gp, level = env_ground(env)
    bgname = ENVS[env][0]
    cfg = ms.SCENES["S1" if env == "light" else "S3"]
    bg = load_rgb(os.path.join(bgdir(), bgname))
    tint_s = tuple(float(x) for x in bg.reshape(-1, 3).mean(axis=0))
    canvas = load_rgb(gp).copy()
    halo = ((0.72, 0.9, 1.0), cfg["halo"])
    shadow = 0.34 if level > 0.3 else 0.0
    pl_sprite = os.path.join(BEFORE, env, "core.png")  # Q1 group render: 7.5 px per game unit
    en_sprite = os.path.join(ms.OUT, "sprites", "S1" if env == "light" else "S3", "e1.png" if env == "light" else "e2.png")
    for (name, did, pos, aim), path, scale in zip(PAIR, (pl_sprite, en_sprite), (3.0 / 7.5, TANK_SCALE)):
        rgb, al = ms.prep(path, scale, ms.aim_rot(aim), tint_s, cfg["lift"])
        ms.paste(canvas, rgb, al, pos, shadow=shadow, halo=halo)
    canvas = ms.bloom(canvas, level)
    return to_img(canvas).crop(PAIR_BOX)


CLOSE_PPU = 180.0  # 1200 px = 6.67 Blender units, the framing of the question-1 close-ups
CLOSE_RES = 1200


def closeup_new(look):
    gp, level = env_ground("light")
    out = os.path.join(OUT, look + ".png")
    return blender_tank(look, INFERNO, "player", gp, (825, 675), 90.0, CLOSE_PPU, CLOSE_RES, 384, "full", out, level)


def closeup_before():
    gp, _level = env_ground("light")
    g = Image.open(gp).convert("RGB")
    half = CLOSE_RES / CLOSE_PPU / 2 / 0.05 * 3  # half the view in ground px (0.05 BU per game unit, 3 px per unit)
    box = (round(825 - half), round(675 - half), round(825 + half), round(675 + half))
    panel = g.crop(box).resize((CLOSE_RES, CLOSE_RES), Image.LANCZOS)
    sp = Image.open(os.path.join(BEFORE, "light", "core.png")).convert("RGBA").resize((CLOSE_RES, CLOSE_RES), Image.LANCZOS)
    al = np.asarray(sp, dtype=np.float32)[..., 3] / 255.0
    a = np.asarray(panel, dtype=np.float32) / 255.0
    ring = (np.clip(blur(al, 3) * 1.7, 0, 1) * (1 - al))[..., None] * np.array([0.72, 0.9, 1.0], dtype=np.float32) * 0.5
    panel = Image.fromarray((np.clip(a + ring, 0, 1) * 255).astype(np.uint8))
    panel.paste(sp, (0, 0), sp)
    return panel


_PAIRS = {}


def pair_cell(look, env):
    if (look, env) not in _PAIRS:
        _PAIRS[(look, env)] = pair_before(env) if look is None else pair_new(look, env)
    return _PAIRS[(look, env)]


def strip_1x2x(cell3):
    """The 3x crop shown at true 1x and 2x size, side by side (203 + 407 = 610 px wide)."""
    w, h = cell3.size
    one = cell3.resize((round(w / 3), round(h / 3)), Image.LANCZOS)
    two = cell3.resize((round(w * 2 / 3), round(h * 2 / 3)), Image.LANCZOS)
    out = Image.new("RGB", (w, two.height), (16, 22, 30))
    out.paste(one, (0, (two.height - one.height) // 2))
    out.paste(two, (w - two.width, 0))
    return out


def sheet():
    cw, gh = PAIR_BOX[2] - PAIR_BOX[0], PAIR_BOX[3] - PAIR_BOX[1]
    sh = round(gh * 2 / 3)
    lm, top, gap = 210, 150, 14
    cols = [("Before", None)] + [(LOOKS[k], k) for k in ("L1", "L2", "L3")]
    rows = [("Close-up", cw, None, None), ("Game size, 3x\nlight", gh, "light", 3), ("1x  |  2x\nlight", sh, "light", 1), ("Game size, 3x\ndark", gh, "dark", 3), ("1x  |  2x\ndark", sh, "dark", 1)]
    wid = lm + 4 * cw + 3 * gap + 20
    hei = top + sum(r[1] for r in rows) + (len(rows) - 1) * gap + 50
    im = Image.new("RGB", (wid, hei), (16, 22, 30))
    d = ImageDraw.Draw(im)
    d.text((20, 18), "Bubble look", font=ms.font(48, True), fill=(235, 240, 245))
    d.text((20, 78), "same tank, camera and light; 3x = the make_screens canvas (3 px per game unit), 1x = true in-game size", font=ms.font(22), fill=(150, 165, 180))
    for j, (label, _k) in enumerate(cols):
        x = lm + j * (cw + gap)
        f = ms.font(32, True)
        d.text((x + (cw - d.textlength(label, font=f)) / 2, top - 44), label, font=f, fill=(255, 205, 120))
    y = top
    for i, (label, h, env, mag) in enumerate(rows):
        for li, line in enumerate(label.split("\n")):
            d.text((18, y + h / 2 - 30 + li * 32), line, font=ms.font(24, True), fill=(235, 240, 245))
        for j, (_label, k) in enumerate(cols):
            x = lm + j * (cw + gap)
            if env is None:
                src = closeup_before() if k is None else Image.open(closeup_new(k)).convert("RGB")
                cell = src.resize((cw, cw), Image.LANCZOS)
            elif mag == 3:
                cell = pair_cell(k, env)
            else:
                cell = strip_1x2x(pair_cell(k, env))
            im.paste(cell, (x, y))
        y += h + gap
    d.text((lm, y + 6), "player: cool blue film (left)   enemy: warm pink film (right)", font=ms.font(22), fill=(150, 165, 180))
    return im


def scenes_sheet():
    """The three looks in the game screens S1 (light) and S3 (dark)."""
    tw, th, gap, lm, top = 800, 655, 16, 120, 140
    im = Image.new("RGB", (lm + 3 * tw + 2 * gap + 20, top + 2 * th + gap + 20), (16, 22, 30))
    d = ImageDraw.Draw(im)
    d.text((20, 18), "Bubble look in the game", font=ms.font(48, True), fill=(235, 240, 245))
    for j, k in enumerate(("L1", "L2", "L3")):
        x = lm + j * (tw + gap)
        f = ms.font(32, True)
        d.text((x + (tw - d.textlength(LOOKS[k], font=f)) / 2, top - 46), LOOKS[k], font=f, fill=(255, 205, 120))
        for i, sc in enumerate(("S1", "S3")):
            p = os.path.join(OUT, "screens", "%s-%s.png" % (k, sc))
            im.paste(Image.open(p).convert("RGB").resize((tw, th), Image.LANCZOS), (x, top + i * (th + gap)))
    for i, lab in enumerate(("light", "dark")):
        d.text((24, top + i * (th + gap) + th / 2 - 16), lab, font=ms.font(30, True), fill=(235, 240, 245))
    return im


def main():
    global RESPRITE
    ap = argparse.ArgumentParser()
    ap.add_argument("what", choices=["scene", "closeups", "sheet", "scenes-sheet"])
    ap.add_argument("look", nargs="?")
    ap.add_argument("scene", nargs="?")
    ap.add_argument("--bg", default=None)
    ap.add_argument("--resprite", action="store_true")
    a = ap.parse_args()
    RESPRITE = a.resprite
    os.makedirs(OUT, exist_ok=True)
    if a.what == "scene":
        bgp = a.bg or os.path.join(bgdir(), ms.SCENES[a.scene]["bg"])
        im = build_scene(a.scene, a.look, bgp)
        os.makedirs(os.path.join(OUT, "screens"), exist_ok=True)
        p = os.path.join(OUT, "screens", "%s-%s.png" % (a.look, a.scene))
        im.save(p)
        print("wrote", p)
    elif a.what == "closeups":
        for k in ("L1", "L2", "L3"):
            print("wrote", closeup_new(k))
    elif a.what == "scenes-sheet":
        p = os.path.join(OUT, "sheet-scenes.png")
        scenes_sheet().save(p)
        print("wrote", p)
    else:
        p = os.path.join(OUT, "sheet-bubbles.png")
        sheet().save(p)
        print("wrote", p)


if __name__ == "__main__":
    main()
