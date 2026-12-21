"""Photoreal test, package 2: pack the bubble frames rendered by bake_bubbles.py into one atlas.

Run: python3 pack_atlas.py <work_dir> <out_dir> <render_radius>
(bake_bubbles.py runs it at the end.) Writes <out_dir>/bubbles.webp and bubbles.json.

Layers per side and size class (docs/photoreal-test-spec.md, section 6):
  film-<side>-<r>  the film body: the lights-off pass, with its outer rim faded out
  rim-<side>-<r>   rim + highlight: what the lights-on pass adds to that (rim zone and key
                   highlights), so film over rim gives the full bubble back
Also collar-<r> per size class, tiny-0..5 and drop-0..3. Every layer is made in
premultiplied colour (also for the scaling), and stored as straight-alpha WebP.
Frame map: {"image", "size": [w, h], "classes": [...], "frames": {name: {x, y, w, h, r}}}
with r the bubble's radius in atlas pixels, centred in its frame.
"""

import json
import os
import sys

import numpy as np
from PIL import Image

WORK, OUT, RR = sys.argv[1], sys.argv[2], int(sys.argv[3])
CLASSES = [12, 24, 48, 96, 192]  # radius in art px, as Dewdrop (docs/photoreal-test-spec.md)
TINY_R, DROP_R = 16, 12
WIDTH = 2048


def load(name):
    a = np.asarray(Image.open(os.path.join(WORK, name + ".png")).convert("RGBA"), dtype=np.float32) / 255.0
    a[..., :3] *= a[..., 3:4]  # premultiplied
    return a


def smooth(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def layers(side):
    film, full = load(side + "-film"), load(side + "-full")
    h, w = film.shape[:2]
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    rn = np.hypot(xx - (w - 1) / 2, yy - (h - 1) / 2) / RR
    keep = (1 - smooth(0.8, 0.96, rn))[..., None]
    body = film * keep
    rim = np.clip(full - body, 0, 1)
    rim[..., 3] = np.maximum(rim[..., 3], rim[..., :3].max(axis=2))  # premultiplied stays valid
    return body, rim


def scaled(premul, src_r, r, pad):
    """The frame of a bubble of radius `src_r` (centred) at radius `r`, `pad` px round it."""
    h, w = premul.shape[:2]
    k = r / src_r
    side = 2 * (r + pad)
    img = Image.fromarray(np.ascontiguousarray((premul * 255 + 0.5).clip(0, 255).astype(np.uint8)), "RGBA")
    # resize the premultiplied channels separately (Pillow would premultiply RGBA again)
    chans = [c.resize((max(1, round(w * k)), max(1, round(h * k))), Image.LANCZOS) for c in img.split()]
    small = np.stack([np.asarray(c, dtype=np.float32) / 255.0 for c in chans], axis=-1)
    out = np.zeros((side, side, 4), np.float32)
    sh, sw = small.shape[:2]
    oy, ox = (side - sh) // 2, (side - sw) // 2
    y0, x0 = max(0, -oy), max(0, -ox)
    y1, x1 = min(sh, side - oy), min(sw, side - ox)
    out[oy + y0 : oy + y1, ox + x0 : ox + x1] = small[y0:y1, x0:x1]
    return out


def straight(premul):
    a = premul[..., 3:4]
    rgb = np.where(a > 1e-4, premul[..., :3] / np.maximum(a, 1e-4), 0)
    return np.concatenate([np.clip(rgb, 0, 1), a], axis=-1)


frames = []  # (name, r, premultiplied array)
for side in ("blue", "pink"):
    body, rim = layers(side)
    for r in CLASSES:
        pad = max(2, r // 24)
        frames.append((f"film-{side}-{r}", r, scaled(body, RR, r, pad)))
        frames.append((f"rim-{side}-{r}", r, scaled(rim, RR, r, pad)))
collar = load("collar")
for r in CLASSES:
    frames.append((f"collar-{r}", r, scaled(collar, RR, r, max(2, r // 24))))
for i in range(6):
    frames.append((f"tiny-{i}", TINY_R, scaled(load(f"tiny-{i}"), 40, TINY_R, 2)))
for i in range(4):
    frames.append((f"drop-{i}", DROP_R, scaled(load(f"drop-{i}"), 40, DROP_R, 3)))

# shelf packing, tallest first, 2 px gutters
GUT = 2
order = sorted(frames, key=lambda f: -f[2].shape[0])
x = y = shelf = 0
place = {}
for name, r, arr in order:
    h, w = arr.shape[:2]
    if x + w > WIDTH:
        x, y, shelf = 0, y + shelf + GUT, 0
    place[name] = (x, y, w, h, r)
    x += w + GUT
    shelf = max(shelf, h)
height = 1
while height < y + shelf:
    height *= 2
atlas = np.zeros((height, WIDTH, 4), np.float32)
for name, r, arr in frames:
    x, y, w, h, _ = place[name]
    atlas[y : y + h, x : x + w] = arr

os.makedirs(OUT, exist_ok=True)
img = Image.fromarray((straight(atlas) * 255 + 0.5).astype(np.uint8), "RGBA")
img.save(os.path.join(OUT, "bubbles.webp"), "WEBP", quality=80, method=6, alpha_quality=90)
meta = {
    "image": "bubbles.webp",
    "size": [WIDTH, height],
    "classes": CLASSES,
    "frames": {n: dict(x=p[0], y=p[1], w=p[2], h=p[3], r=p[4]) for n, p in sorted(place.items())},
}
with open(os.path.join(OUT, "bubbles.json"), "w") as f:
    json.dump(meta, f, indent=1)
    f.write("\n")
print("WROTE", os.path.join(OUT, "bubbles.webp"), WIDTH, "x", height, os.path.getsize(os.path.join(OUT, "bubbles.webp")), "bytes")
