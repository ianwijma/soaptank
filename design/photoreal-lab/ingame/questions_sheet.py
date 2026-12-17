"""Option pictures for the open photoreal questions 1 to 3 (steel tracers, decision 205).

Mock-ups drawn with numpy and PIL, not the live game. Every sprite is drawn at 12 px per game pixel,
then shrunk to 1x (in-game size) and 3x (zoom), and shown on a shallow reef and a deep background.

Run: python3 questions_sheet.py <background A-1.png> <out dir>
"""

import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFont

BG_PATH, OUT_DIR = sys.argv[1:3]
U = 12
BLUE, PINK = 0x3D9BFF, 0xFF5FB0
STEEL = (0.66, 0.71, 0.77)


def rgb(h):
    return np.array([(h >> 16) & 255, (h >> 8) & 255, h & 255], float) / 255


def sm(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


class Layer:
    def __init__(self, w, h, dim=1.0):
        self.w, self.h, self.dim = w, h, dim
        ys, xs = np.mgrid[0 : h * U, 0 : w * U]
        self.X, self.Y = (xs + 0.5) / U, (ys + 0.5) / U
        self.P = np.zeros((h * U, w * U, 3))
        self.A = np.zeros((h * U, w * U))

    def over(self, c, a):
        c = np.asarray(c, float)
        if c.ndim == 1:
            c = c[None, None, :]
        a = np.clip(a, 0, 1)[..., None]
        self.P = c * a + self.P * (1 - a)
        self.A = a[..., 0] + self.A * (1 - a[..., 0])

    def image(self):
        c = self.P / np.maximum(self.A, 1e-6)[..., None]
        out = np.dstack([np.clip(c, 0, 1) * 255, np.clip(self.A, 0, 1) * 255]).astype(np.uint8)
        return Image.fromarray(out, "RGBA")

    # shapes: signed distances in game pixels
    def cov(self, sd):
        return np.clip(0.5 - sd * U, 0, 1)

    def circle(self, cx, cy, r):
        return np.hypot(self.X - cx, self.Y - cy) - r

    def capsule(self, x0, y0, x1, y1, r):
        px, py = self.X - x0, self.Y - y0
        dx, dy = x1 - x0, y1 - y0
        t = np.clip((px * dx + py * dy) / (dx * dx + dy * dy), 0, 1)
        return np.hypot(px - t * dx, py - t * dy) - r

    def poly(self, pts):
        m = Image.new("L", (self.w * U, self.h * U), 0)
        ImageDraw.Draw(m).polygon([(x * U, y * U) for x, y in pts], fill=255)
        return np.asarray(m, float) / 255

    def glow(self, cx, cy, r, c, a):
        d = np.hypot(self.X - cx, self.Y - cy) / r
        self.over(c, a * np.exp(-2.4 * d * d))

    def streak(self, x0, x1, y, w0, w1, c, a0, power=1.5):
        """A soft streak along x, strong at x0, gone at x1, width w0 to w1."""
        t = np.clip((self.X - x0) / (x1 - x0), 0, 1)
        w = w0 + (w1 - w0) * t
        inside = ((self.X - x0) / (x1 - x0) >= 0) & ((self.X - x0) / (x1 - x0) <= 1)
        a = a0 * (1 - t) ** power * np.exp(-2.4 * ((self.Y - y) / w) ** 2) * inside
        self.over(c, a)

    # looks
    def metal_sphere(self, cx, cy, r, base=STEEL, seams=False):
        nx, ny = (self.X - cx) / r, (self.Y - cy) / r
        rr = nx * nx + ny * ny
        nz = np.sqrt(np.maximum(1 - rr, 0))
        env = np.interp(ny, [-1, 0.15, 1], [0.95, 0.2, 0.6])
        diff = np.clip(-0.5 * nx - 0.55 * ny + 0.65 * nz, 0, 1)
        h = np.array([-0.3, -0.35, 0.89])
        spec = np.clip(nx * h[0] + ny * h[1] + nz * h[2], 0, 1) ** 45
        v = (0.2 + 0.45 * env + 0.4 * diff) * (0.75 + 0.25 * nz)
        if seams:
            v = v * (1 - 0.55 * np.maximum(sm(0.1, 0.0, np.abs(ny)), sm(0.1, 0.0, np.abs(nx))))
        col = np.array(base)[None, None, :] * (v * self.dim)[..., None] + (0.9 * spec * self.dim)[..., None]
        self.over(col, self.cov(self.circle(cx, cy, r)))

    def metal_capsule(self, x0, x1, y, r, base=STEEL, bands=(), outline=None):
        sd = self.capsule(x0, y, x1, y, r)
        v_ = np.clip((self.Y - y) / r, -1, 1)
        prof = (
            0.32
            + 0.62 * np.exp(-(((v_ + 0.45) / 0.28) ** 2))
            + 0.22 * np.exp(-(((v_ - 0.82) / 0.15) ** 2))
            - 0.2 * np.exp(-(((v_ - 0.2) / 0.3) ** 2))
        )
        prof = prof * (1 - 0.35 * v_**4)
        along = np.clip((self.X - x0) / max(x1 - x0, 1e-6), 0, 1)
        prof = prof * (0.82 + 0.18 * along)
        col = np.array(base)[None, None, :] * (prof * self.dim)[..., None]
        col = col + (0.35 * np.exp(-(((v_ + 0.5) / 0.1) ** 2)) * self.dim)[..., None]
        for bx0, bx1, bc in bands:
            m = sm(bx0 - 0.15, bx0 + 0.15, self.X) * sm(bx1 + 0.15, bx1 - 0.15, self.X)
            bcol = np.array(rgb(bc))[None, None, :] * (0.55 + 0.6 * np.clip(prof, 0, 1))[..., None]
            col = col * (1 - m[..., None]) + bcol * m[..., None]
        self.over(col, self.cov(sd))
        if outline is not None:
            ring = self.cov(sd) * sm(-0.8, -0.4, sd)
            self.over(rgb(outline), ring * 0.95)

    def metal_poly(self, pts, base=STEEL, shade=0.6):
        m = self.poly(pts)
        ys = [p[1] for p in pts]
        t = np.clip((self.Y - min(ys)) / (max(ys) - min(ys)), 0, 1)
        col = np.array(base)[None, None, :] * ((shade + 0.4 * (1 - t)) * self.dim)[..., None]
        self.over(col, m)

    def glass_sphere(self, cx, cy, r, tint=(0.82, 0.95, 1.0)):
        nx, ny = (self.X - cx) / r, (self.Y - cy) / r
        nz = np.sqrt(np.maximum(1 - nx * nx - ny * ny, 0))
        a = (0.07 + 0.7 * (1 - nz) ** 2.6) * self.cov(self.circle(cx, cy, r))
        self.over(tint, a)
        hl = np.exp(-(((nx + 0.38) / 0.2) ** 2 + ((ny + 0.45) / 0.12) ** 2)) * 0.95
        ca = np.exp(-(((nx - 0.3) / 0.35) ** 2 + ((ny - 0.62) / 0.1) ** 2)) * 0.55
        m = self.cov(self.circle(cx, cy, r * 0.97))
        self.over((1, 1, 1), np.clip(hl + ca, 0, 1) * m)

    def soap_sphere(self, cx, cy, r, tint=None, strength=1.0):
        nx, ny = (self.X - cx) / r, (self.Y - cy) / r
        nz = np.sqrt(np.maximum(1 - nx * nx - ny * ny, 0))
        m = self.cov(self.circle(cx, cy, r))
        ph = 2 * np.pi * (ny * 0.55 + nx * 0.3 + 0.2)
        irid = 0.55 + 0.45 * np.stack([np.cos(ph), np.cos(ph + 2.1), np.cos(ph + 4.2)], -1)
        if tint is not None:
            irid = irid * 0.55 + np.array(rgb(tint))[None, None, :] * 0.45
        a = (0.05 + 0.6 * (1 - nz) ** 3) * m * strength
        self.over(irid, a)
        hl = np.exp(-(((nx + 0.42) / 0.16) ** 2 + ((ny + 0.5) / 0.1) ** 2)) * 0.95
        self.over((1, 1, 1), hl * m * strength)
        self.over((1, 1, 1), 0.25 * np.exp(-(((nx - 0.4) / 0.3) ** 2 + ((ny - 0.55) / 0.08) ** 2)) * m)

    def ring(self, cx, cy, rx, ry, w, c, a):
        d = (np.hypot((self.X - cx) / rx, (self.Y - cy) / ry) - 1) * min(rx, ry)
        self.over(c, a * self.cov(np.abs(d) - w / 2))


# ---------------- Question 1: the special shots ----------------
W1, H1 = 32, 32
C = 16


def q1_a(kind, dim):  # Steel and glass
    L = Layer(W1, H1, dim)
    if kind == "mine":
        for i in range(8):
            a = i * np.pi / 4 + 0.2
            tx, ty = C + 7.4 * np.cos(a), C + 7.4 * np.sin(a)
            L.over(STEEL * np.array(0.35 * dim), L.cov(L.capsule(C, C, tx, ty, 0.8)))
            L.metal_sphere(tx, ty, 1.3)
        L.metal_sphere(C, C, 6.2)
        L.glow(C - 0.5, C - 0.5, 4, rgb(BLUE), 0.35)
        L.over(rgb(BLUE), L.cov(L.circle(C, C, 1.0)))
        L.over((1, 1, 1), 0.7 * L.cov(L.circle(C, C, 0.45)))
    elif kind in ("beam", "healBeam"):
        c = rgb(0xC9FAFF) if kind == "beam" else rgb(0x7DFFAD)
        L.streak(7, 31.5, C, 3.6, 2.6, c, 0.55, 0.6)
        L.streak(7, 31.5, C, 1.5, 1.0, c, 0.95, 0.6)
        L.streak(7, 31.5, C, 0.55, 0.45, (1, 1, 1), 1.0, 0.6)
        L.glow(8, C, 3.5, c, 0.8)
        L.metal_capsule(1.5, 7.5, C, 3.2)
        L.over(STEEL * np.array(0.25 * dim), L.cov(L.capsule(7.4, C - 2.2, 7.4, C + 2.2, 0.55)))
        L.glow(7.8, C, 1.6, (1, 1, 1), 0.9)
    elif kind == "flak":
        L.metal_sphere(C, C, 7.2, base=(0.5, 0.54, 0.6), seams=True)
        L.glow(C + 5.2, C - 5.2, 3.2, rgb(0xFFA040), 0.8)
        L.over(rgb(0xFFE6B0), L.cov(L.circle(C + 5.2, C - 5.2, 0.9)))
    elif kind == "turret":
        L.metal_sphere(C, C + 2, 8.6, base=(0.5, 0.55, 0.62))
        L.metal_capsule(C + 2, 30, C + 1, 2.1)
        L.over(rgb(0x0A1020), 0.5 * L.cov(L.circle(C, C, 4.6)))
        L.glow(C, C, 4.2, rgb(BLUE), 0.55)
        L.glass_sphere(C, C, 4.6)
    elif kind == "singularity":
        L.over((0.02, 0.0, 0.06), L.cov(L.circle(C, C, 4.2)))
        L.glow(C, C, 6.5, rgb(0x9B5CFF), 0.55)
        L.ring(C, C, 6.4, 2.2, 0.9, rgb(0xD9BFFF), 0.9)
        L.over((0.02, 0.0, 0.06), L.cov(L.circle(C, C, 2.8)))
        L.glass_sphere(C, C, 9.6)
    return L


def q1_b(kind, dim):  # Soap and light
    L = Layer(W1, H1, dim)
    if kind == "mine":
        L.glow(C, C, 5.5, rgb(0xC7A5DF), 0.6)
        L.soap_sphere(C, C, 6.4, tint=0xC7A5DF)
        L.glow(C, C, 2.4, (1, 0.9, 1), 0.95)
        L.over((1, 1, 1), 0.9 * L.cov(L.circle(C, C, 1.0)))
    elif kind in ("beam", "healBeam"):
        c = rgb(0xC9FAFF) if kind == "beam" else rgb(0x7DFFAD)
        fr = (rgb(0xFF9AD8), rgb(0x9AD8FF)) if kind == "beam" else (rgb(0xFFF29A), rgb(0x9AD8FF))
        L.streak(4, 31.5, C, 4.8, 3.2, c, 0.4, 0.5)
        L.streak(4, 31.5, C - 2.1, 0.7, 0.5, fr[0], 0.7, 0.5)
        L.streak(4, 31.5, C + 2.1, 0.7, 0.5, fr[1], 0.7, 0.5)
        L.streak(4, 31.5, C, 1.5, 1.0, c, 0.95, 0.5)
        L.streak(4, 31.5, C, 0.5, 0.4, (1, 1, 1), 1.0, 0.5)
        L.soap_sphere(5, C, 2.6, tint=0xC9FAFF if kind == "beam" else 0x7DFFAD)
        L.glow(5, C, 2.4, c, 0.8)
        for x, r in ((15, 1.0), (22, 0.8), (27, 0.6)):
            L.soap_sphere(x, C + (2.9 if r > 0.7 else -2.9), r)
    elif kind == "flak":
        L.glow(C, C, 6, rgb(0xFFA040), 0.35)
        L.soap_sphere(C, C, 7.4)
        L.glow(C, C, 2.6, rgb(0xFFB060), 0.8)
        for x, y, r in ((12, 12.4, 1.7), (19.5, 11.5, 1.4), (11.5, 19, 1.3), (19.8, 19.6, 1.9), (16, 21.2, 1.0)):
            L.soap_sphere(x, y, r, strength=1.3)
    elif kind == "turret":
        L.glow(C, C, 8, rgb(0xA9B4EE), 0.45)
        L.ring(C, C, 10.3, 10.3, 0.5, rgb(0xE1DBFF), 0.45)
        L.soap_sphere(C, C, 8.2, tint=0xA9B4EE)
        L.glow(C, C, 3.4, rgb(0xE1DBFF), 0.95)
        L.over((1, 1, 1), 0.9 * L.cov(L.circle(C, C, 1.2)))
        L.over(rgb(BLUE), 0.9 * L.cov(L.circle(C, C - 5.2, 0.55)))
    elif kind == "singularity":
        L.glow(C, C, 11, rgb(0x9B5CFF), 0.5)
        L.soap_sphere(C, C, 9.6, tint=0x9B5CFF)
        L.over((0.02, 0.0, 0.06), 0.95 * L.cov(L.circle(C, C, 3.4)))
        L.ring(C, C, 5.0, 5.0, 0.7, rgb(0xE6D2FF), 0.95)
        L.ring(C, C, 7.2, 2.6, 0.5, rgb(0xB78CFF), 0.6)
    return L


def q1_c(kind, dim):  # Keep today's look (drawn as the game draws it now)
    L = Layer(W1, H1, dim)
    k = 1.5
    if kind == "mine":
        L.over(rgb(0xC7A5DF), 0.8 * L.cov(L.circle(C, C, 4 * k)))
        L.over((1, 1, 1), 0.6 * L.cov(np.abs(L.circle(C, C, 4 * k)) - 0.4))
    elif kind in ("beam", "healBeam"):
        c = rgb(0xC9FAFF) if kind == "beam" else rgb(0x7DFFAD)
        L.over(c, 0.85 * L.cov(L.capsule(2, C, 30, C, 1.5)))
    elif kind == "flak":
        L.glow(C, C, 8.5, rgb(0xFF7A20), 0.5)
        L.over(rgb(0x3A1A10), L.cov(L.circle(C, C, 5.6)))
        L.over(rgb(0xFF8A2A), L.cov(L.circle(C, C, 4.9)))
        L.glow(C - 1, C - 1, 3.2, rgb(0xFFE0A0), 0.9)
    elif kind == "turret":
        L.over(rgb(0xA9B4EE), 0.3 * L.cov(L.circle(C, C, 8 * k * 0.8)))
        L.over(rgb(0xF5EBFF), 0.95 * L.cov(np.abs(L.circle(C, C, 8 * k * 0.8)) - 0.35))
        L.over(rgb(0xE1DBFF), 0.6 * L.cov(L.circle(C, C, 1.9)))
    elif kind == "singularity":
        L.glow(C, C, 11, rgb(0x7A3FC8), 0.4)
        L.over(rgb(0x2A1450), L.cov(L.circle(C, C, 8.4)))
        L.over(rgb(0x7A3FC8), L.cov(L.circle(C, C, 7.5)))
        L.glow(C - 1, C - 1, 4.5, rgb(0xD9BFFF), 0.8)
    return L


# ---------------- Questions 2 and 3: torpedoes and slugs ----------------
def wake(L, x0, x1, y, n=14, seed=1, a=0.55):
    rng = np.random.default_rng(seed)
    for i in range(n):
        t = (i + rng.random()) / n
        x = x1 - t * (x1 - x0)
        yy = y + rng.normal(0, 0.5 + 1.1 * t)
        r = 0.45 * (1 - 0.5 * t) + 0.1
        L.over((0.9, 0.96, 1.0), a * (1 - t) * L.cov(L.circle(x, yy, r)))


def torpedo(side, dim):
    L = Layer(38, 20, dim)
    y = 10
    c = rgb(side)
    wake(L, 0.5, 8, y, seed=3)
    L.streak(9, 1, y, 1.1, 0.3, c, 0.35)
    # fins first, so the body sits over them
    L.metal_poly([(14.8, y - 2.5), (10.2, y - 7.4), (10.0, y - 2.5)], shade=0.45)
    L.metal_poly([(14.8, y + 2.5), (10.2, y + 7.4), (10.0, y + 2.5)], shade=0.45)
    L.metal_poly([(12.5, y - 1.2), (9.2, y - 1.2), (9.2, y + 1.2), (12.5, y + 1.2)], shade=0.4)
    L.metal_capsule(10.5, 31.5, y, 3.1, bands=[(17.0, 18.8, side)])
    L.over(rgb(0x2A3340) * dim, L.cov(L.capsule(24.5, y - 2.6, 24.5, y + 2.6, 0.18)))
    L.glow(9.4, y, 3.2, c, 0.75)
    L.over((1, 1, 1), 0.8 * L.cov(L.circle(9.6, y, 0.8)))
    return L


def today_ball(side, dim):
    L = Layer(38, 20, dim)
    y = 10
    for i, x in enumerate((9, 14, 19, 24)):
        L.over(rgb(0xFF8A2A), (0.15 + 0.1 * i) * L.cov(L.circle(x, y, 2.0 + 0.3 * i)))
    L.glow(30, y, 6, rgb(0xFF7A20), 0.5)
    L.over(rgb(0x3A1A10), L.cov(L.circle(30, y, 4.4)))
    L.over(rgb(0xFF8A2A), L.cov(L.circle(30, y, 3.7)))
    L.glow(29.3, y - 0.8, 2.4, rgb(0xFFE0A0), 0.9)
    return L


def slug(side, eff, mode, dim):
    L = Layer(40, 16, dim)
    y = 8
    sc, ec = rgb(side), rgb(eff)
    tr = ec if mode == "B" else sc
    wake(L, 0.5, 12, y, n=10, seed=5, a=0.5)
    L.streak(24.5, 4, y, 2.6, 0.4, tr, 0.55, 1.2)
    L.streak(24.5, 4, y, 1.0, 0.2, tr, 0.95, 1.2)
    L.glow(24, y, 3, tr, 0.6)
    bands = [(28.0, 30.8, eff)] if mode == "A" else []
    L.metal_capsule(24.2, 34.6, y, 2.9, bands=bands, outline=side if mode == "B" else None)
    if mode == "C":
        L.glow(36.6, y, 4.2, ec, 0.9)
        L.over(ec, L.cov(L.circle(36.4, y, 1.7)))
        L.over((1, 1, 1), 0.7 * L.cov(L.circle(36.0, y - 0.4, 0.7)))
    return L


# ---------------- sheet ----------------
FD = "/usr/share/fonts/truetype/dejavu/DejaVuSans"
f_title = ImageFont.truetype(FD + "-Bold.ttf", 54)
f_opt = ImageFont.truetype(FD + "-Bold.ttf", 46)
f_sub = ImageFont.truetype(FD + ".ttf", 26)
S = 1.6  # game pixels to picture pixels: a phone screen at about 1.6 device pixels per game pixel
f_name = ImageFont.truetype(FD + "-Bold.ttf", 26)
f_tag = ImageFont.truetype(FD + "-Bold.ttf", 24)
f_zoom = ImageFont.truetype(FD + ".ttf", 22)
INK = (235, 240, 245)
SHEET_BG = (14, 20, 28)
SW = 660

REEF = Image.open(BG_PATH).convert("RGB")


def background(deep, size, ix):
    w, h = size
    if deep:
        ys = np.linspace(0, 1, h)[:, None, None]
        top, bot = np.array([14, 24, 38]), np.array([8, 14, 24])
        a = (top * (1 - ys) + bot * ys) * np.ones((1, w, 1))
        rng = np.random.default_rng(7 + ix)
        for _ in range(26):
            cx, cy, r = rng.integers(0, w), rng.integers(0, h), rng.integers(6, 22)
            yy, xx = np.ogrid[:h, :w]
            a = a + 9 * np.exp(-(((xx - cx) ** 2 + (yy - cy) ** 2) / (r * r)))[..., None]
        return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8), "RGB")
    x0, y0 = 480 + (ix % 3) * 60, 300 + (ix % 2) * 120
    return REEF.crop((x0, y0, x0 + w, y0 + h))


def paste(base, spr, cx, cy):
    base.alpha_composite(spr, (int(round(cx - spr.width / 2)), int(round(cy - spr.height / 2))))


def cell(deep, items, cols, box, ix, tag):
    """items: [(name, builder(dim) -> Layer)]. box: (w, h) of a sprite in game pixels."""
    slot_w = SW // cols
    rows = (len(items) + cols - 1) // cols
    z_h = int(3 * S * box[1])
    row1 = int(S * box[1]) + 14
    slot_h = 40 + row1 + z_h + 18 + 40
    h = 36 + rows * slot_h
    bg = background(deep, (SW, h), ix).convert("RGBA")
    dim = 0.85 if deep else 1.0
    for i, (name, build) in enumerate(items):
        col, row = i % cols, i // cols
        x0, y0 = col * slot_w, 36 + row * slot_h
        big = build(dim).image()
        small = big.resize((int(S * box[0]), int(S * box[1])), Image.LANCZOS)
        zoom = big.resize((int(3 * S * box[0]), int(3 * S * box[1])), Image.LANCZOS)
        cx = x0 + slot_w // 2
        paste(bg, small, cx, y0 + 40 + row1 // 2 - 4)
        paste(bg, zoom, cx, y0 + 40 + row1 + z_h // 2 + 6)
        d = ImageDraw.Draw(bg)
        label = name
        shadow = (0, 0, 0, 170) if not deep else (0, 0, 0, 0)
        tw = d.textlength(label, font=f_name)
        ty = y0 + slot_h - 40
        d.text((cx - tw / 2 + 1, ty + 1), label, font=f_name, fill=shadow)
        d.text((cx - tw / 2, ty), label, font=f_name, fill=(255, 255, 255, 255) if deep else (14, 20, 28, 255))
        if col == 0:
            d.text((x0 + 8, y0 + 40 + 6), "1x", font=f_zoom, fill=(150, 160, 175, 255) if deep else (40, 50, 60, 255))
            d.text((x0 + 8, y0 + 40 + row1 + 6), "3x", font=f_zoom, fill=(150, 160, 175, 255) if deep else (40, 50, 60, 255))
    pill = Image.new("RGBA", (SW, h), (0, 0, 0, 0))
    pd = ImageDraw.Draw(pill)
    tw = pd.textlength(tag, font=f_tag)
    pd.rounded_rectangle((8, 5, 8 + tw + 24, 33), 14, fill=(10, 16, 24, 215))
    pd.text((20, 5), tag, font=f_tag, fill=INK)
    bg.alpha_composite(pill)
    return bg.convert("RGB")


def sheet(title, options, cols, box, path, note=None):
    blocks = []
    for oi, (label, sub, items) in enumerate(options):
        shallow = cell(False, items, cols, box, oi * 2, "shallow")
        deep = cell(True, items, cols, box, oi * 2 + 1, "deep")
        blocks.append((label, sub, shallow, deep))
    H = 100 + sum(84 + b[2].height + 6 + b[3].height + 20 for b in blocks)
    img = Image.new("RGB", (SW, H), SHEET_BG)
    d = ImageDraw.Draw(img)
    d.text((24, 22), title, font=f_title, fill=INK)
    y = 100
    for label, sub, shallow, deep in blocks:
        d.text((24, y), label, font=f_opt, fill=INK)
        d.text((24, y + 52), sub, font=f_sub, fill=(170, 182, 196))
        y += 84
        img.paste(shallow, (0, y))
        y += shallow.height + 6
        img.paste(deep, (0, y))
        y += deep.height + 20
    os.makedirs(OUT_DIR, exist_ok=True)
    img.save(path)
    print("WROTE", path, img.size)


KINDS = ["mine", "beam", "healBeam", "flak", "turret", "singularity"]
sheet(
    "Question 1 of 4",
    [
        ("A  Steel and glass", "metal and glass, light beams", [(k, lambda dm, k=k: q1_a(k, dm)) for k in KINDS]),
        ("B  Soap and light", "soap film and glowing light", [(k, lambda dm, k=k: q1_b(k, dm)) for k in KINDS]),
        ("C  Keep today's look", "as the game draws them now", [(k, lambda dm, k=k: q1_c(k, dm)) for k in KINDS]),
    ],
    3,
    (W1, H1),
    os.path.join(OUT_DIR, "q1-special-shots.png"),
)

RI = [("rocket", BLUE), ("infect", BLUE), ("rocket", PINK), ("infect", PINK)]
sheet(
    "Question 2 of 4",
    [
        (
            "A  Torpedo look",
            "finned steel torpedo",
            [(n + ("  blue" if s == BLUE else "  pink"), lambda dm, s=s: torpedo(s, dm)) for n, s in RI],
        ),
        (
            "B  Keep today's look",
            "orange ball and trail",
            [(n + ("  blue" if s == BLUE else "  pink"), lambda dm, s=s: today_ball(s, dm)) for n, s in RI],
        ),
    ],
    2,
    (38, 20),
    os.path.join(OUT_DIR, "q2-rockets.png"),
)

EFF = [("sticky", 0x8FD84A), ("ink", 0x7A3FC8), ("jam", 0xFFE033)]
SIDES = [(BLUE, "blue"), (PINK, "pink")]


def eff_items(mode):
    return [
        (n + "  " + sn, lambda dm, s=s, e=e: slug(s, e, mode, dm))
        for s, sn in SIDES
        for n, e in EFF
    ]


sheet(
    "Question 3 of 4",
    [
        ("A  Coloured band", "tracer: side. band: effect", eff_items("A")),
        ("B  Coloured tracer", "tracer: effect. outline: side", eff_items("B")),
        ("C  Small icon glow", "tracer: side. nose glow: effect", eff_items("C")),
    ],
    3,
    (40, 16),
    os.path.join(OUT_DIR, "q3-effects.png"),
)
