"""Photoreal test, reef round 6: whole reef pieces with alpha, placed live on the sand.

Run: python3 design/photoreal-lab/ingame/reef_pieces.py <render_dir> <out_dir> [names]
  render_dir: one folder per piece (piece.npy from reef3.py in piece mode, env R_PIECE)
  out_dir:    where reef-piece-<name>.webp go (straight alpha, sRGB)
The render is A-1's light in one linear pass, alpha premultiplied, its contact shadow already in
the alpha (the sand is a shadow catcher). Here, as post3.py does for the whole reef: the view
through the water and its haze (which also tints the shadow blue-green), the camera's blur (in
linear light, premultiplied, so the edge blurs into the sand rather than being cut), the filmic
curve and the slight desaturation. The piece's edge is its own render's, nothing is masked.
"""

import json
import os
import sys

import numpy as np
from PIL import Image

SRC, OUT = sys.argv[1], sys.argv[2]
NAMES = sys.argv[3].split(",") if len(sys.argv) > 3 else sorted(os.listdir(SRC))
# post3.py's step A-1
VIEW = np.array([0.84, 0.92, 1.0], np.float32)
HAZE = np.array([0.0, 0.05, 0.1], np.float32)
EXP = 0.25
# post3.py desaturates to 0.95; the pieces get round 4's colour back (x 1.15)
NATURAL = float(os.environ.get("PIECE_SATURATION", "1.1"))
CONTRAST = float(os.environ.get("PIECE_CONTRAST", "1.08"))
HOLLOWS = float(os.environ.get("PIECE_HOLLOWS", "1.12"))
# reef3.py's R_PIECE_PX: the pieces' render scale (the game draws them at 116 stage px per metre)
PX_PER_METRE = float(os.environ.get("R_PIECE_PX", "232"))
# the camera's blur, px of the render (2 px per stage pixel): about 2.5 stage pixels
BLUR = float(os.environ.get("PIECE_BLUR", "3.75"))
# the shadow a little stronger and bluer than the render's catcher gives
SHADOW = 1.15
# the whole reef's light is a little warmer and brighter than one piece's (no bounce from the
# neighbours, no glow): matched to A-1's coral mean (0.252, 0.257, 0.232)
WARM = np.array([1.12, 1.05, 0.95], np.float32) * float(os.environ.get("PIECE_GAIN", "1.12"))


def gauss(a, s):
    """Gaussian blur through the FFT, per channel, with zero padding (alpha fades to nothing)."""
    p = int(3 * s) + 2
    b = np.pad(a, ((p, p), (p, p), (0, 0)))
    fy = np.fft.fftfreq(b.shape[0])[:, None]
    fx = np.fft.rfftfreq(b.shape[1])[None, :]
    k = np.exp(-2 * (np.pi * s) ** 2 * (fx * fx + fy * fy))
    out = np.stack([np.fft.irfft2(np.fft.rfft2(b[..., c]) * k, s=b.shape[:2]) for c in range(b.shape[2])], -1)
    return out[p:-p, p:-p].astype(np.float32)


def tonemap(x):
    x = np.maximum(x, 0)
    y = np.clip((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0, 1)
    return np.where(y <= 0.0031308, 12.92 * y, 1.055 * np.power(y, 1 / 2.4) - 0.055)


def piece(name):
    px = np.load(os.path.join(SRC, name, "piece.npy")).astype(np.float32)
    rgb, a = px[..., :3], np.clip(px[..., 3:4] * SHADOW, 0, 1)
    rgb = rgb * WARM * VIEW + HAZE * a  # premultiplied: the haze lies over the shadow too
    lin = gauss(np.concatenate([rgb, a], -1), BLUR)
    rgb, a = lin[..., :3], np.clip(lin[..., 3:4], 0, 1)
    straight = np.where(a > 1e-4, rgb / np.maximum(a, 1e-4), 0)
    srgb = tonemap(straight * EXP)
    # round 4's depth: the hollows darker, about 15 % more contrast and colour than the haze leaves
    srgb = np.power(np.clip(srgb, 0, 1), HOLLOWS)
    srgb = 0.5 + (srgb - 0.5) * CONTRAST
    lum = (srgb * np.array([0.2126, 0.7152, 0.0722], np.float32)).sum(-1, keepdims=True)
    srgb = np.clip(lum + (srgb - lum) * NATURAL, 0, 1)
    # trim the empty border (keep a margin for the blur's tail)
    on = a[..., 0] > 1 / 255
    ys, xs = np.nonzero(on)
    y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
    img = np.concatenate([srgb, a], -1)[y0:y1, x0:x1]
    out = os.path.join(OUT, f"reef-piece-{name}.webp")
    Image.fromarray((img * 255 + 0.5).astype(np.uint8), "RGBA").save(out, "WEBP", quality=88, method=6, alpha_quality=90)
    cx, cy = (px.shape[1] / 2 - x0), (px.shape[0] / 2 - y0)
    # the piece's own size: the side of its solid core (the reef, not its shadow)
    ys, xs = np.nonzero(px[..., 3] > 0.9)
    core = int(max(ys.max() - ys.min(), xs.max() - xs.min()) + 1) if len(ys) else 0
    print(name, img.shape[1], img.shape[0], "centre", round(cx), round(cy), "core", core, os.path.getsize(out), "bytes", flush=True)
    return {"name": name, "file": os.path.basename(out), "centre": [round(cx, 1), round(cy, 1)], "core": core}


os.makedirs(OUT, exist_ok=True)
pieces = [piece(n) for n in NAMES]
# the pieces in order of size, smallest first (the live reef draws the larger ones on top)
pieces.sort(key=lambda p: p["core"])
with open(os.path.join(OUT, "reef-pieces.json"), "w") as fh:
    json.dump({"pxPerMetre": PX_PER_METRE, "pieces": pieces}, fh, indent=1)
    fh.write("\n")
