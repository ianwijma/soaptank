"""Photoreal test: pack the gun renders of bake_guns.py into guns.webp + guns.json (decision 196).

Run: python3 pack_guns.py <work_dir> <out_dir> <r> <supersampling>
(bake_guns.py runs it at the end.)

Frames, in the form of bubbles.json ({x, y, w, h, r} with r = atlas px per unit, 1 unit = the
gun part's radius), plus per frame:
  pivot    [px, py] inside the frame: the part's centre, the point the gun turns round;
  muzzles  [[forward, side], ...] in units from the pivot: forward = image +x (where the barrel
           points), side = image +y.
Per model two frames: <gun> (the whole gun, with a soft baked shadow, accents in neutral paint)
and <gun>-accent (half resolution, same frame in units): the paint alone, grey shading in RGB;
drawn over the gun multiplied by the tint, it colours the accent.
`parts` maps every gun part ID (75) to {gun, scale, tint}: draw the frame with 1 unit = part
radius x scale; tint "side" = the side's colour (player, enemy, ally), else a fixed colour.
`none` lists the gun-range parts that get no gun (behaviour marks).
"""

import json
import os
import sys

import numpy as np
from PIL import Image, ImageFilter

WORK, OUT, R, SS = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4])
BACK, FRONT, SIDE = 1.0, 1.8, 1.0  # as bake_guns.py
WIDTH = 2048
GUT = 2

# family -> parts (the gun families list, decision 196); variants split a family by barrels
PARTS = {
    "single": [2001, 2011, 4001, 4011, 4018, 4025, 5003, 7001],
    "heavy": [2002, 2009, 2010, 2014, 2016, 3004, 3008, 3017, 3018, 4016, 4019],
    "heavy-long": [2023],
    "mg": [2003, 2004, 4017, 7002, 2015],
    "twin-2": [2005, 2006],
    "twin-3": [2022, 4005],
    "twin-5": [4006],
    "spread-3": [2007, 4004],
    "spread-5": [2008, 4007],
    "beam": [2017, 2024],
    "burst": [3001, 3002, 3003, 3005, 3014, 4008, 4015],
    "launcher": [3009, 3013, 3015, 4002, 4010, 4012, 4013, 4020, 5006, 3020, 7003],
    "bay": [3007, 3016, 3019, 4003, 4009, 4021, 4022],
    "utility": [3010, 5005, 3011, 3012, 5001, 5002, 5004, 4023, 4024, 4032, 2012, 2018, 3006, 4026],
}
NONE = [6001, 6002, 6003, 6004, 6005]
SCALE = {2014: 1.1, 3008: 1.15, 3017: 1.2}  # heavy cannons grow with their damage
TINT = {2015: "#9be3ff", 2024: "#efe4ff", 4018: "#54478c"}  # bubbly muzzle, prism, ink


def load(name):
    a = np.asarray(Image.open(os.path.join(WORK, name + ".png")).convert("RGBA"), dtype=np.float32) / 255.0
    a[..., :3] *= a[..., 3:4]
    return a


def down(premul, k):
    """Box-filter downscale by k (premultiplied)."""
    h, w = premul.shape[:2]
    return premul[: h - h % k, : w - w % k].reshape(h // k, k, w // k, k, 4).mean(axis=(1, 3))


def blur(a, sigma):
    img = Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8), "L")
    return np.asarray(img.filter(ImageFilter.GaussianBlur(sigma)), dtype=np.float32) / 255.0


def with_shadow(gun):
    """A soft shadow down-right of the gun (light from the top left), under the gun."""
    a = gun[..., 3]
    dx, dy = round(0.05 * R), round(0.07 * R)
    sh = np.zeros_like(a)
    sh[dy:, dx:] = a[:-dy, :-dx]
    sh = blur(sh, 0.06 * R) * 0.38
    col = np.array([0.02, 0.06, 0.07], np.float32)
    under = np.concatenate([col * sh[..., None], sh[..., None]], axis=-1)
    return gun + under * (1 - a[..., None])


def straight(premul):
    a = premul[..., 3:4]
    rgb = np.where(a > 1e-4, premul[..., :3] / np.maximum(a, 1e-4), 0)
    return np.concatenate([np.clip(rgb, 0, 1), a], axis=-1)


muzzles = {}
for line in open(os.path.join(WORK, "muzzles.txt")):
    name, *pts = line.split()
    muzzles[name] = [[round(float(v), 3) for v in p.split(",")] for p in pts]

frames = []  # (name, r, premultiplied, muzzles)
for name in PARTS:
    gun = with_shadow(down(load(name), SS))
    accent = load(name + "-accent")
    lum = (accent[..., :3] @ np.array([0.2126, 0.7152, 0.0722], np.float32))[..., None]
    accent = np.concatenate([np.repeat(lum, 3, axis=-1), accent[..., 3:4]], axis=-1)
    frames.append((name, R, gun, muzzles[name]))
    frames.append((name + "-accent", R // 2, down(accent, SS * 2), muzzles[name]))

x = y = shelf = 0
place = {}
for name, r, arr, _ in sorted(frames, key=lambda f: -f[2].shape[0]):
    h, w = arr.shape[:2]
    if x + w > WIDTH:
        x, y, shelf = 0, y + shelf + GUT, 0
    place[name] = (x, y, w, h)
    x += w + GUT
    shelf = max(shelf, h)
height = 1
while height < y + shelf:
    height *= 2
atlas = np.zeros((height, WIDTH, 4), np.float32)
meta_frames = {}
for name, r, arr, mz in frames:
    x, y, w, h = place[name]
    atlas[y : y + h, x : x + w] = arr
    meta_frames[name] = dict(x=x, y=y, w=w, h=h, r=r, pivot=[round(BACK * r), round(SIDE * r)], muzzles=mz)

parts = {}
for gun, ids in PARTS.items():
    for pid in ids:
        parts[str(pid)] = dict(gun=gun, scale=SCALE.get(pid, 1.0), tint=TINT.get(pid, "side"))
assert len(parts) == 75, len(parts)

os.makedirs(OUT, exist_ok=True)
img = Image.fromarray((straight(atlas) * 255 + 0.5).astype(np.uint8), "RGBA")
img.save(os.path.join(OUT, "guns.webp"), "WEBP", quality=88, method=6, alpha_quality=90)
meta = {
    "image": "guns.webp",
    "size": [WIDTH, height],
    "extent": dict(back=BACK, front=FRONT, side=SIDE),
    "guns": list(PARTS),
    "frames": dict(sorted(meta_frames.items())),
    "parts": dict(sorted(parts.items())),
    "none": NONE,
}
with open(os.path.join(OUT, "guns.json"), "w") as f:
    json.dump(meta, f, indent=1)
    f.write("\n")
print("WROTE", os.path.join(OUT, "guns.webp"), WIDTH, "x", height, os.path.getsize(os.path.join(OUT, "guns.webp")), "bytes")
