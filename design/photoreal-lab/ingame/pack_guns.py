"""Photoreal test: pack the gun renders of bake_guns.py into guns.webp + guns.json, the sprite
fallback of the live guns: one frame per weapon part (decisions 197, 201).

Run: python3 pack_guns.py <work_dir> [out_dir] [cap]
  work_dir: bake_guns.py's renders (<id>.png, <id>-accent.png at meta.json's rs px per unit)
  out_dir:  default public/photoreal
  cap:      the most atlas px per unit (default: none, every gun at its full size)

Frames, in the form of bubbles.json ({x, y, w, h, r} with r = atlas px per unit, 1 unit = the
gun part's radius), plus per frame:
  pivot    [px, py] inside the frame: the part's centre, the point the gun turns round;
  muzzles  [[forward, side], ...] in units from the pivot: forward = image +x (where the barrel
           points), side = image +y.
Per weapon part two frames, named by its ID: <id> (the whole gun, with a soft baked shadow, accents
in neutral paint) at r = part radius x scale x 3 (a phone at pixel ratio 3 shows no more), and
<id>-accent (half resolution, same frame in units): the paint alone, grey shading in RGB; drawn
over the gun multiplied by the tint, it colours the accent.
`guns` lists the frames' names; `parts` maps every gun part ID (75) to {gun, scale, tint}: draw
the frame with 1 unit = part radius x scale; tint "side" = the side's colour (player, enemy,
ally), else a fixed colour. `none` lists the gun-range parts that get no gun (behaviour marks).
"""

import json
import os
import sys

import numpy as np
from PIL import Image, ImageFilter

WORK = sys.argv[1]
OUT = sys.argv[2] if len(sys.argv) > 2 else "public/photoreal"
CAP = int(sys.argv[3]) if len(sys.argv) > 3 else 10**6
BACK, FRONT, SIDE = 1.0, 1.8, 1.0  # as bake_guns.py
WIDTH = 2048
GUT = 2
NONE = [6001, 6002, 6003, 6004, 6005]
SCALE = {2014: 1.1, 3008: 1.15, 3017: 1.2}  # heavy cannons grow with their damage
TINT = {2015: "#9be3ff", 2024: "#efe4ff", 4018: "#54478c"}  # bubbly muzzle, prism, ink


def load(name, r):
    """A render as premultiplied RGBA, resized to r px per unit."""
    img = Image.open(os.path.join(WORK, name + ".png")).convert("RGBA")
    a = np.asarray(img, dtype=np.float32) / 255.0
    a[..., :3] *= a[..., 3:4]
    w, h = round((BACK + FRONT) * r), round(2 * SIDE * r)
    chans = [Image.fromarray(a[..., c], "F").resize((w, h), Image.LANCZOS) for c in range(4)]
    return np.clip(np.stack([np.asarray(c) for c in chans], -1), 0, 1)


def blur(a, sigma):
    img = Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8), "L")
    return np.asarray(img.filter(ImageFilter.GaussianBlur(sigma)), dtype=np.float32) / 255.0


def with_shadow(gun, r):
    """A soft shadow down-right of the gun (light from the top left), under the gun."""
    a = gun[..., 3]
    dx, dy = max(1, round(0.05 * r)), max(1, round(0.07 * r))
    sh = np.zeros_like(a)
    sh[dy:, dx:] = a[:-dy, :-dx]
    sh = blur(sh, 0.06 * r) * 0.38
    col = np.array([0.02, 0.06, 0.07], np.float32)
    under = np.concatenate([col * sh[..., None], sh[..., None]], axis=-1)
    return gun + under * (1 - a[..., None])


def straight(premul):
    a = premul[..., 3:4]
    rgb = np.where(a > 1e-4, premul[..., :3] / np.maximum(a, 1e-4), 0)
    return np.concatenate([np.clip(rgb, 0, 1), a], axis=-1)


meta = json.load(open(os.path.join(WORK, "meta.json")))
frames = []  # (name, r, premultiplied, muzzles)
for pid in sorted(meta, key=int):
    m = meta[pid]
    r = min(m["r"], CAP)
    gun = with_shadow(load(pid, r), r)
    accent = load(pid + "-accent", r // 2)
    lum = (accent[..., :3] @ np.array([0.2126, 0.7152, 0.0722], np.float32))[..., None]
    accent = np.concatenate([np.repeat(lum, 3, axis=-1), accent[..., 3:4]], axis=-1)
    mz = [[round(f, 3), round(s, 3)] for f, s in m["muzzles"]]
    frames.append((pid, r, gun, mz))
    frames.append((pid + "-accent", r // 2, accent, mz))

x = y = shelf = 0
place = {}
for name, r, arr, _ in sorted(frames, key=lambda f: -f[2].shape[0]):
    h, w = arr.shape[:2]
    if x + w > WIDTH:
        x, y, shelf = 0, y + shelf + GUT, 0
    place[name] = (x, y, w, h)
    x += w + GUT
    shelf = max(shelf, h)
height = y + shelf
height += -height % 4
atlas = np.zeros((height, WIDTH, 4), np.float32)
meta_frames = {}
for name, r, arr, mz in frames:
    x, y, w, h = place[name]
    atlas[y : y + h, x : x + w] = arr
    meta_frames[name] = dict(x=x, y=y, w=w, h=h, r=r, pivot=[round(BACK * r), round(SIDE * r)], muzzles=mz)

parts = {pid: dict(gun=pid, scale=SCALE.get(int(pid), 1.0), tint=TINT.get(int(pid), "side")) for pid in meta}
assert len(parts) == 75, len(parts)

os.makedirs(OUT, exist_ok=True)
img = Image.fromarray((straight(atlas) * 255 + 0.5).astype(np.uint8), "RGBA")
path = os.path.join(OUT, "guns.webp")
img.save(path, "WEBP", quality=86, method=6, alpha_quality=90)
table = {
    "image": "guns.webp",
    "size": [WIDTH, height],
    "extent": dict(back=BACK, front=FRONT, side=SIDE),
    "guns": sorted(parts, key=int),
    "frames": dict(sorted(meta_frames.items())),
    "parts": dict(sorted(parts.items())),
    "none": NONE,
}
with open(os.path.join(OUT, "guns.json"), "w") as f:
    json.dump(table, f, indent=1)
    f.write("\n")
print("WROTE", path, WIDTH, "x", height, os.path.getsize(path), "bytes")
