"""Compose the three mock-up game screens (1650x1350 = 3x stage) and the before/after sheet.

    python3 make_screens.py                       # all scenes, default backgrounds, cached sprites
    python3 make_screens.py --S1 path/A-2.png     # other background for S1 (also --S2, --S3)
    python3 make_screens.py --only S2 --resprite  # re-render the sprites too (lit by the new background)
    python3 make_screens.py --regiant             # re-render the giant bubble film (Blender, ~10 min)

Framing is the real game's: 3 screen px per stage px, the arena (field disc) has the real radius
of 423.75 stage px = 1271 px and is larger than the screen, so only part of its edge shows. Tanks
are 4.5 px per game unit in the sprites and are shown at 3 px per game unit, like the real captures.
Backgrounds are read by path at run time; sprites are re-lit only with --resprite (or when the
background colour moved a lot). The giant bubble film is ONE Blender render (giant.py,
out/screens/giant/), reused by all scenes. The "current game" images and the HUD come from real
captures made by capture/capture.ts (see that file for the command); nothing is mocked.
"""
import argparse
import json
import math
import os
import subprocess

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
LAB = os.path.normpath(os.path.join(HERE, ".."))
OUT = os.path.join(LAB, "out", "screens")
BGDIR = os.path.join(LAB, "out", "backgrounds")
GIANT = os.path.join(OUT, "giant")
REAL = os.path.join(OUT, "real")
W, H = 1650, 1350
R = 423.75 * 3  # the real field radius, at 3x
TANK_SCALE = 3.0 / 4.5  # sprites are 4.5 px per game unit, the game shows 3
INSIDE_MARGIN = 20

# arena = centre of the giant bubble on screen; lift = extra brightness for the dark scene
SCENES = {
    # the real capture at light 1.0: player at the screen centre, the field centre is left and above it
    "S1": dict(bg="A-1.png", level=1.0, rim=0.0, real="L10.png", film=1.0, cold=0.0, lift=1.0, A=(375, 435), giant="round", glow=0.0, band=260, soft=0.95, halo=0.55, line=0.25),
    # a fight in the middle, the edge cutting across the lower right
    "S2": dict(bg="B-3.png", level=0.5, rim=0.0, real="L05.png", film=0.8, cold=0.2, lift=1.0, A=(480, 300), giant="round", glow=0.0, band=260, soft=0.6, halo=0.45, line=0.3),
    # the player pushes out through a near edge at the top: the wall bulges round the tank
    "S3": dict(bg="A-5.png", level=0.0, rim=1.0, real="L00.png", film=0.95, cold=0.6, lift=1.25, A=(900, 1560), giant="bulge", glow=1.0, band=130, alpha=0.3, soft=0.3, halo=0.6, line=0.7),
}
BULGE_DEG = 78.0
BULGE_AMP = 0.115

# (sprite, design id, screen position, aim degrees (math: 0 right, 90 up))
PLAYER, E54, E53, E50, E48 = "A10000055", "E10000054", "E10000053", "E10000050", "E10000048"
TANKS = {
    # the positions are the real capture's: player (825, 675), foes at 3x their offsets from it
    "S1": [("e3", E50, (1320, 930), 153), ("e1", E54, (375, 390), 328), ("e2", E53, (1245, 345), 218), ("e4", E48, (450, 990), 40), ("player", PLAYER, (825, 675), 38)],
    "S2": [("eD", E48, (1200, 520), 215), ("eC", E54, (700, 450), 300), ("eA", E50, (990, 700), 235), ("eB", E53, (1150, 930), 160), ("player", PLAYER, (640, 890), 48)],
    "S3": [("e1", E50, (560, 780), 30), ("e2", E54, (1240, 930), 110), ("player", PLAYER, (1185, 262), 78)],
}
# bullets: (kind 'bp'/'be', start, aim, travel distance from start, trail length)
SHOTS = {
    "S1": [("bp", (825, 675), 37, 150, 90), ("bp", (825, 675), 37, 279, 90), ("be", (375, 390), 328, 335, 50), ("be", (1320, 930), 152, 221, 50), ("be", (450, 990), 28, 221, 50)],
    "S2": [("bp", (640, 890), 48, 170, 90), ("bp", (640, 890), 48, 340, 90), ("be", (1150, 930), 160, 190, 50), ("be", (700, 450), 300, 190, 50)],
    "S3": [("bp", (1185, 262), 78, 190, 100), ("bp", (1185, 262), 78, 330, 100), ("be", (560, 780), 30, 200, 50), ("be", (1240, 930), 110, 210, 50), ("be", (1240, 930), 110, 360, 50)],
}
LOOSE_GUN = ("gun", (1010, 470), 300, 0.7)  # S2 only


# ------------------------------------------------------------------ utils ----


def load_rgb(p):
    return np.asarray(Image.open(p).convert("RGB"), dtype=np.float32) / 255.0


def to_img(a):
    return Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8))


def blur(a, r):
    if a.ndim == 2:
        return np.asarray(Image.fromarray((np.clip(a, 0, 1) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(r)), dtype=np.float32) / 255.0
    return np.asarray(to_img(a).filter(ImageFilter.GaussianBlur(r)), dtype=np.float32) / 255.0


# ------------------------------------------------------ the giant bubble ------


def ensure_giant(regiant):
    for kind in ("round", "bulge"):
        p = os.path.join(GIANT, "giant-%s.png" % kind)
        if regiant or not os.path.exists(p):
            os.makedirs(GIANT, exist_ok=True)
            print("rendering giant bubble:", kind)
            subprocess.run(["blender", "-b", "-P", os.path.join(HERE, "giant.py"), "--", kind, p, "2600", "72"], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def giant_layer(kind, A):
    """The one Blender-rendered giant bubble, scaled so its radius is R and centred on A.
    Returns straight rgb (H,W,3) and alpha (H,W) on a full canvas."""
    p = os.path.join(GIANT, "giant-%s.png" % kind)
    meta = json.load(open(p + ".json"))
    im = Image.open(p).convert("RGBA")
    f = R / meta["ppu"]
    sz = round(im.width * f)
    im = im.resize((sz, sz), Image.LANCZOS)
    a = np.asarray(im, dtype=np.float32) / 255.0
    rgb = np.zeros((H, W, 3), dtype=np.float32)
    al = np.zeros((H, W), dtype=np.float32)
    x0, y0 = int(round(A[0] - sz / 2)), int(round(A[1] - sz / 2))
    X0, Y0, X1, Y1 = max(0, x0), max(0, y0), min(W, x0 + sz), min(H, y0 + sz)
    rgb[Y0:Y1, X0:X1] = a[Y0 - y0 : Y1 - y0, X0 - x0 : X1 - x0, :3]
    al[Y0:Y1, X0:X1] = a[Y0 - y0 : Y1 - y0, X0 - x0 : X1 - x0, 3]
    return rgb, al


def film_grade(rgb, al, cfg, tint):
    """Adapt the film's reflections to the scene: weaker in deeper water, tinted by the background,
    colder (blue-grey) in the dark."""
    tn = np.array(tint, dtype=np.float32)
    tn = 0.75 + 0.25 * tn / max(float(tn.max()), 1e-3)
    cold = np.array([0.78, 0.95, 1.18], dtype=np.float32)
    k = cfg["film"]
    rgb = rgb * tn * (1 - cfg["cold"] + cfg["cold"] * cold) * k
    return np.clip(rgb, 0, 1), np.clip(al * (0.55 + 0.45 * min(k, 1.0)), 0, 1)


# --------------------------------------------------------------- sprites -----


def ensure_sprites(scene, tint, level, rim, resprite, outdir):
    d = os.path.join(outdir, scene)
    os.makedirs(d, exist_ok=True)
    tfile = os.path.join(d, "tint.txt")
    old = None
    if os.path.exists(tfile):
        old = [float(x) for x in open(tfile).read().split()]
    moved = old is None or max(abs(a - b) for a, b in zip(old, tint)) > 0.08
    missing = not os.path.exists(os.path.join(d, "player.png"))
    if resprite or missing or moved:
        cmd = ["blender", "-b", "-P", os.path.join(HERE, "sprites.py"), "--", scene, *[str(round(x, 4)) for x in tint], str(level), str(rim), d]
        print("rendering sprites:", scene)
        subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        open(tfile, "w").write(" ".join(str(x) for x in tint))


def prep(sprite_path, scale, rot_deg, tint, lift=1.0):
    im = Image.open(sprite_path).convert("RGBA")
    sz = max(8, round(im.width * scale))
    im = im.resize((sz, sz), Image.LANCZOS)
    if abs(rot_deg) > 0.01:
        im = im.rotate(rot_deg, resample=Image.BICUBIC)
    a = np.asarray(im, dtype=np.float32) / 255.0
    rgb, al = a[..., :3], a[..., 3]
    # tint the reflections toward the background so the sprite sits in the water
    tn = np.array(tint, dtype=np.float32)
    tn = tn / max(float(tn.mean()), 1e-3)
    rgb = rgb * (0.78 + 0.22 * tn)
    if lift != 1.0:  # the dark scene: lift the shadows so the tanks can be played against
        rgb = np.power(np.clip(rgb, 0, 1), 0.8) * lift
    return np.clip(rgb, 0, 1), al


def paste(canvas, rgb, al, centre, shadow=0.0, halo=None):
    h, w = al.shape
    x0, y0 = int(round(centre[0] - w / 2)), int(round(centre[1] - h / 2))
    X0, Y0, X1, Y1 = max(0, x0), max(0, y0), min(W, x0 + w), min(H, y0 + h)
    if X1 <= X0 or Y1 <= Y0:
        return
    sl = (slice(Y0 - y0, Y1 - y0), slice(X0 - x0, X1 - x0))
    dst = (slice(Y0, Y1), slice(X0, X1))
    a = al[sl]
    if shadow > 0:
        sh = blur(al, 9 * (w / 300 + 0.5))
        sh = np.roll(np.roll(sh, 10, 0), 6, 1)[sl]
        canvas[dst] *= (1 - shadow * sh)[..., None]
    if halo:
        # a soft rim of light round the tank, so it parts from a busy ground
        col, k = halo
        ring = (np.clip(blur(al, 4) * 1.7, 0, 1) * (1 - al))[sl]
        canvas[dst] += ring[..., None] * np.array(col, dtype=np.float32) * k
    canvas[dst] = canvas[dst] * (1 - a[..., None]) + rgb[sl] * a[..., None]


def aim_rot(aim):
    return aim - 90.0


def barrel_tip(centre, aim, dist):
    a = math.radians(aim)
    return (centre[0] + dist * math.cos(a), centre[1] - dist * math.sin(a))


def check_inside(scene, spd, tint, A):
    """Warn when a tank (S1, S2) reaches past the inside of the arena."""
    if scene == "S3":
        return
    for name, _id, pos, aim in TANKS[scene]:
        rgb, al = prep(os.path.join(spd, name + ".png"), TANK_SCALE, aim_rot(aim), tint)
        ys, xs = np.nonzero(al > 0.15)
        cx, cy = pos[0] - al.shape[1] / 2, pos[1] - al.shape[0] / 2
        far = np.hypot(xs + cx - A[0], ys + cy - A[1]).max()
        if far > R - INSIDE_MARGIN:
            print("WARNING %s %s reaches %.0f px from the arena centre (limit %d)" % (scene, name, far, R - INSIDE_MARGIN))


def weapon_points(tid, pos, aim):
    """Screen positions of the gold weapon symbols of a tank placed at pos facing aim."""
    tanks = json.load(open(os.path.join(REAL, "tanks.json")))
    d = [t for t in tanks if t["id"] == tid][0]
    a = math.radians(aim)
    fx, fy = math.cos(a), -math.sin(a)
    rx, ry = math.sin(a), math.cos(a)
    out = []
    for p in d["parts"]:
        if p["weapon"] and p["type"] < 6000:
            out.append((pos[0] + 3 * (p["x"] * fx + p["y"] * rx), pos[1] + 3 * (p["x"] * fy + p["y"] * ry), p["r"] * 3))
    return out


def glow(canvas, p, col, rad, k):
    h, w, _ = canvas.shape
    x0, y0 = int(max(0, p[0] - rad * 3)), int(max(0, p[1] - rad * 3))
    x1, y1 = int(min(w, p[0] + rad * 3)), int(min(h, p[1] + rad * 3))
    if x1 <= x0 or y1 <= y0:
        return
    yy, xx = np.mgrid[y0:y1, x0:x1].astype(np.float32)
    d2 = ((xx - p[0]) ** 2 + (yy - p[1]) ** 2) / (rad * rad)
    g = np.exp(-d2 * 1.2) * k
    canvas[y0:y1, x0:x1] += g[..., None] * np.array(col, dtype=np.float32)


def draw_shot(canvas, kind, p, aim, trail, sdir, tint, level):
    """A bullet: glossy bubble or water jet sprite plus a soft glow and a trail."""
    h, w, _ = canvas.shape
    lay = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    dr = ImageDraw.Draw(lay)
    a = math.radians(aim)
    ux, uy = math.cos(a), -math.sin(a)
    if kind == "bp":
        col = (170, 240, 255)
        wd = 6
    else:
        col = (255, 110, 150)
        wd = 9
    n = 30
    for i in range(n):
        t = i / n
        q = (p[0] - ux * trail * t, p[1] - uy * trail * t)
        rr = wd * (1 - 0.75 * t)
        al = int(210 * (1 - t) ** 1.6)
        dr.ellipse((q[0] - rr, q[1] - rr, q[0] + rr, q[1] + rr), fill=col + (al,))
    lay = lay.filter(ImageFilter.GaussianBlur(2.0))
    la = np.asarray(lay, dtype=np.float32) / 255.0
    canvas += la[..., :3] * la[..., 3:4] * (0.9 if level > 0.3 else 1.4)
    canvas[:] = np.clip(canvas, 0, 1.4)
    glow_im = Image.new("RGB", (w, h), (0, 0, 0))
    ImageDraw.Draw(glow_im).ellipse((p[0] - 18, p[1] - 18, p[0] + 18, p[1] + 18), fill=tuple(int(c * 0.55) for c in col))
    g = np.asarray(glow_im.filter(ImageFilter.GaussianBlur(10)), dtype=np.float32) / 255.0
    canvas += g * (0.7 + 0.8 * (1 - level))
    sp = os.path.join(sdir, kind + ".png")
    if os.path.exists(sp):
        rgb, al = prep(sp, 0.21 if kind == "bp" else 0.17, aim_rot(aim), tint)
        paste(canvas, rgb, al, p)


# ------------------------------------------------------------------ HUD -----


def hud_layer():
    """The real game's HUD (the minimap), lifted unchanged from the real captures: the HUD layer
    alone was drawn on black and on white, so colour and alpha are solved per pixel."""
    b = load_rgb(os.path.join(REAL, "hud-black.png"))
    w = load_rgb(os.path.join(REAL, "hud-white.png"))
    a = np.clip(1 - (w - b).mean(axis=2), 0, 1)
    rgb = np.where(a[..., None] > 0.01, b / np.maximum(a[..., None], 1e-3), 0)
    return np.clip(rgb, 0, 1), a


# ------------------------------------------------------------- the scenes ----


def bloom(canvas, level):
    lum = canvas.mean(axis=2)
    m = np.clip((lum - 0.78) / 0.4, 0, 1)[..., None] * canvas
    b = blur(np.clip(m, 0, 1), 10)
    return canvas + b * (0.35 + 0.5 * (1 - level))


def build_scene(scene, bgpath, resprite):
    cfg = SCENES[scene]
    A = cfg["A"]
    bg = load_rgb(bgpath)
    if bg.shape[:2] != (H, W):
        bg = np.asarray(Image.fromarray((bg * 255).astype(np.uint8)).resize((W, H), Image.LANCZOS), dtype=np.float32) / 255.0
    tint = tuple(float(x) for x in bg.reshape(-1, 3).mean(axis=0) ** 2.2)  # roughly linear mean colour
    level = cfg["level"]
    sdir = os.path.join(OUT, "sprites")
    ensure_sprites(scene, tint, level, cfg["rim"], resprite, sdir)
    spd = os.path.join(sdir, scene)
    tint_s = tuple(float(x) for x in bg.reshape(-1, 3).mean(axis=0))
    check_inside(scene, spd, tint_s, A)

    # the giant bubble: S3 uses the render where the wall bulges out round the pushing tank
    frgb, fal = giant_layer(cfg["giant"], A)
    inside = blur((fal > 0.01).astype(np.float32), 5)  # before the band is thinned: the whole bubble
    frgb, fal = film_grade(frgb, fal, cfg, tint_s)
    # mostly clear: the film shows as a band along the edge that thins out toward the inside
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    dxx, dyy = xx - A[0], yy - A[1]
    redge = np.full((H, W), R, dtype=np.float32)
    if cfg["giant"] == "bulge":
        dphi = np.angle(np.exp(1j * (np.arctan2(-dyy, dxx) - math.radians(BULGE_DEG))))
        redge = R * (1 + BULGE_AMP * np.exp(-((dphi / 0.17) ** 2)))
    dist = redge - np.hypot(dxx, dyy)
    wgt = 0.1 + 0.9 * np.exp(-np.power(np.clip(dist, 0, None) / cfg["band"], 1.3))
    fal = fal * wgt * cfg.get("alpha", 1.0)
    if scene == "S3":
        # over the tank that pushes the wall out, the film is lighter so the tank stays readable
        name, tid, pos, aim = TANKS["S3"][-1]
        _rgb, tal = prep(os.path.join(spd, name + ".png"), TANK_SCALE, aim_rot(aim), tint_s)
        full = np.zeros((H, W), dtype=np.float32)
        th, tw_ = tal.shape
        x0, y0 = int(pos[0] - tw_ / 2), int(pos[1] - th / 2)
        full[max(0, y0) : min(H, y0 + th), max(0, x0) : min(W, x0 + tw_)] = tal[max(0, -y0) : min(th, H - y0), max(0, -x0) : min(tw_, W - x0)]
        fal = fal * (1 - 0.7 * blur(np.clip(full * 2, 0, 1), 14))
    # outside the giant bubble the world is darker and out of focus
    far = blur(bg, 7) * (0.55 if level > 0.3 else 0.5)
    # inside the arena the ground is softened, hazed and a little darker, so clear bubbles show
    soft = cfg["soft"]
    ground = blur(bg, 5) * 0.84 + bg.reshape(-1, 3).mean(axis=0) * 0.1
    inner = bg * (1 - soft) + ground * soft
    canvas = inner * inside[..., None] + far * (1 - inside[..., None])
    shadow = 0.34 if level > 0.3 else 0.0
    items = sorted(((pos[1], name, pos, aim) for name, _id, pos, aim in TANKS[scene]), key=lambda x: x[0])
    halo = ((0.72, 0.9, 1.0), cfg["halo"])
    for _, name, pos, aim in items:
        rgb, al = prep(os.path.join(spd, name + ".png"), TANK_SCALE, aim_rot(aim), tint_s, cfg["lift"])
        paste(canvas, rgb, al, pos, shadow=shadow, halo=halo)
    if scene == "S2":
        name, pos, aim, sc = LOOSE_GUN
        rgb, al = prep(os.path.join(spd, name + ".png"), sc, aim_rot(aim), tint_s)
        # motion streak behind the falling gun
        lay = Image.new("L", (W, H), 0)
        ImageDraw.Draw(lay).line((pos[0] + 60, pos[1] - 100, pos[0], pos[1]), fill=70, width=22)
        st = blur(np.asarray(lay, dtype=np.float32) / 255.0, 9)
        canvas = canvas * (1 - st[..., None] * 0.5) + st[..., None] * 0.5 * np.array([0.8, 0.95, 1.0], dtype=np.float32)
        paste(canvas, rgb, al, pos, shadow=shadow)
    if cfg["glow"] > 0:
        # a little weapon glow where the weapons are: cyan for the player, pink for the enemies
        for name, tid, pos, aim in TANKS[scene]:
            col = (0.35, 0.8, 1.0) if name == "player" else (1.0, 0.45, 0.6)
            for wx, wy, wr in weapon_points(tid, pos, aim):
                glow(canvas, (wx, wy), col, max(18, wr * 1.1), 0.28 * cfg["glow"])
    for kind, start, aim, dist, trail in SHOTS[scene]:
        p = barrel_tip(start, aim, dist)
        draw_shot(canvas, kind, p, aim, trail, spd, tint_s, level)
    # the film goes over everything inside: its clear middle lets the tanks show, its rim and
    # bands (and in S3 the lobe round the pushing tank) lie over them as one continuous wall
    canvas = canvas * (1 - fal[..., None]) + frgb * fal[..., None]
    # a thin bright line of film right at the wall, so the wall reads as film and not as a slab
    line = np.exp(-((dist / 7.0) ** 2))
    canvas += line[..., None] * np.array([0.62, 0.8, 1.0], dtype=np.float32) * cfg["line"]
    canvas = bloom(canvas, level)
    # film grain, so the render and the water share noise
    canvas = canvas + (np.random.default_rng(3).normal(0, 0.006, canvas.shape)).astype(np.float32)
    hrgb, ha = hud_layer()
    canvas = canvas * (1 - ha[..., None]) + hrgb * ha[..., None]
    return to_img(canvas)


# ------------------------------------------------------------------ main ----


def font(size, bold=False):
    return ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans%s.ttf" % ("-Bold" if bold else ""), size)


def main():
    ap = argparse.ArgumentParser()
    for s in SCENES:
        ap.add_argument("--" + s, default=os.path.join(BGDIR, SCENES[s]["bg"]), help="background for %s" % s)
    ap.add_argument("--only", default="")
    ap.add_argument("--resprite", action="store_true")
    ap.add_argument("--regiant", action="store_true")
    ap.add_argument("--no-sheet", action="store_true")
    a = ap.parse_args()
    os.makedirs(OUT, exist_ok=True)
    ensure_giant(a.regiant)
    scenes = [s for s in SCENES if not a.only or s in a.only.split(",")]
    news = {}
    for s in scenes:
        im = build_scene(s, getattr(a, s), a.resprite)
        im.save(os.path.join(OUT, s + ".png"))
        news[s] = im
        print("wrote", os.path.join(OUT, s + ".png"))
    if not a.no_sheet and len(scenes) == 3:
        tw, th = 800, 654
        pad = 20
        head = 80
        sh = Image.new("RGB", (2 * tw + 3 * pad, head + 3 * (th + 56) + pad), (16, 22, 30))
        d = ImageDraw.Draw(sh)
        d.text((pad, 20), "Soap Tank: current game (left, real capture) vs photoreal bubble look (right)", font=font(30, True), fill=(235, 240, 244))
        labels = {"S1": "Light 1.0 (shallow)", "S2": "Light 0.5 (mid)", "S3": "Light 0.0 (deep)"}
        for i, s in enumerate(["S1", "S2", "S3"]):
            y = head + i * (th + 56)
            rp = os.path.join(REAL, SCENES[s]["real"])
            if os.path.exists(rp):
                sh.paste(Image.open(rp).convert("RGB").resize((tw, th), Image.LANCZOS), (pad, y + 40))
                d.text((pad, y + 6), "%s  -  current game (real capture)" % labels[s], font=font(20, True), fill=(255, 205, 120))
            else:
                d.rectangle((pad, y + 40, pad + tw, y + 40 + th), outline=(90, 100, 110))
                d.text((pad + 20, y + 60), "no real capture available", font=font(20), fill=(160, 170, 180))
                d.text((pad, y + 6), "%s  -  current game" % labels[s], font=font(20, True), fill=(255, 205, 120))
            sh.paste(news[s].resize((tw, th), Image.LANCZOS), (2 * pad + tw, y + 40))
            d.text((2 * pad + tw, y + 6), "%s  -  new look" % labels[s], font=font(20, True), fill=(255, 205, 120))
        sh.save(os.path.join(OUT, "sheet-before-after.png"))
        print("wrote sheet-before-after.png")


if __name__ == "__main__":
    main()
