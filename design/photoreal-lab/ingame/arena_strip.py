"""Photoreal test, package 2: the giant arena bubble's film strip (docs/photoreal-test-spec.md, 6).

Run: python3 design/photoreal-lab/ingame/arena_strip.py <work_dir> [out_dir]
  work_dir: bake_bubbles.py's work folder (it reads clear-film.png, the undyed bubble without
            the key lights); out_dir: default public/photoreal
Writes arena-film.webp, 1024 x 64 RGBA: x runs once round the circle (it wraps), y runs from the
wall (row 0) inward across the film band (row 63). The game lays it along the arena's wall
(render/photoreal/arena-film.ts), the band's width set there.

Colour: the bubble's own film colours, unwrapped from its outer ring, lifted to pale tints (the
giant bubble is seen from inside, against the light). Alpha is drawn by hand, not taken from
the render: the render's rim rises to a hard, almost opaque line at the silhouette, and the
arena edge must not have one. It is a soft rise over the first rows, a slow fall inward, and
a few faint pale bands (where the film is thicker) that drift round the circle.
"""

import os
import sys

import numpy as np
from PIL import Image, ImageFilter

WORK = sys.argv[1]
OUT = sys.argv[2] if len(sys.argv) > 2 else "public/photoreal"
W, H = 1024, 64

src = np.asarray(Image.open(os.path.join(WORK, "clear-film.png")).convert("RGBA"), dtype=np.float32) / 255
h, w = src.shape[:2]
cx, cy = (w - 1) / 2, (h - 1) / 2
R = min(cx, cy) - 8  # the bake's radius: the frame has 8 px round the bubble

# unwrap: x = angle, y = from rn 0.97 (near the silhouette) in to rn 0.55
ang = np.linspace(0, 2 * np.pi, W, endpoint=False)[None, :]
rn = np.linspace(0.97, 0.55, H)[:, None]
xs = cx + np.cos(ang) * rn * R
ys = cy + np.sin(ang) * rn * R
xi = np.clip(np.round(xs).astype(int), 0, w - 1)
yi = np.clip(np.round(ys).astype(int), 0, h - 1)
col = src[yi, xi, :3]
# along the circle the strip is stretched to the arena's size: smooth out the film's fine cells
img = Image.fromarray((col * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(3))
col = np.asarray(img, dtype=np.float32) / 255
# keep each pixel's hue, lift it to a pale tint
lum = (col * np.array([0.2126, 0.7152, 0.0722], np.float32)).sum(axis=2, keepdims=True)
tint = col / np.maximum(lum, 1e-3)
tint = 1 + (tint - 1) * 0.55  # half the colour, so the film reads pale, never painted
rgb = np.clip(0.86 * tint, 0, 1)

# alpha: rise over the first rows, slow fall inward, faint drifting bands
t = np.linspace(0, 1, H)[:, None]
rise = np.clip(t / 0.07, 0, 1)
rise = rise * rise * (3 - 2 * rise)
fall = np.exp(-t * 3.2) * (1 - t) ** 1.5
a = rise * fall
x = np.linspace(0, 1, W, endpoint=False)[None, :]
bands = 0.0
for k, (f, ph, amp) in enumerate(((3, 0.1, 0.35), (5, 0.6, 0.25), (8, 0.3, 0.15))):
    # pale bands parallel to the wall, swaying round the circle (x wraps: whole cycles only)
    centre = 0.18 + 0.12 * k + 0.05 * np.sin(2 * np.pi * (f * x + ph))
    bands = bands + amp * np.exp(-(((t - centre) / 0.035) ** 2)) * (0.6 + 0.4 * np.sin(2 * np.pi * (2 * x + ph)))
alpha = np.clip(0.42 * a + 0.16 * bands * (1 - t), 0, 1)

os.makedirs(OUT, exist_ok=True)
out = np.concatenate([rgb, alpha[..., None] * np.ones((H, W, 1))], axis=2)
path = os.path.join(OUT, "arena-film.webp")
Image.fromarray((out * 255 + 0.5).astype(np.uint8), "RGBA").save(path, "WEBP", quality=85, method=6, alpha_quality=100)
print("WROTE", path, os.path.getsize(path), "bytes")
