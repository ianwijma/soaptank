"""Photoreal test, package 2: the reef key images (docs/photoreal-test-spec.md, section 6).

Run: python3 design/photoreal-lab/ingame/export_reef.py [src_dir] [out_dir]
  src_dir: post3.py's output, A-1..A-5.png (default design/photoreal-lab/out/round3/backgrounds)
  out_dir: default public/photoreal
Writes reef-0.webp .. reef-4.webp, the five depth steps A-1..A-5 at world light 1, 0.75,
0.5, 0.25 and 0 (our own coral render, decision 184).

Per key: the vignette post3.py put on it is taken out again (the game moves the picture, so a
darker corner would travel with it), A-3 is made less saturated (it stood out too blue next to
A-4), the centre square is cut, scaled to 1024 x 1024, made periodic (Moisan's periodic plus
smooth split: the smooth part, which holds the jumps at the edges, is dropped) so the game can
repeat it without a seam, and blurred a little more. The game breaks the repetition itself
(render/photoreal/reef.ts), so no tile is ever seen twice in a row.
"""

import os
import sys

import numpy as np
from PIL import Image, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, "..", "out", "round3", "backgrounds")
OUT = sys.argv[2] if len(sys.argv) > 2 else "public/photoreal"
SIDE = 1024
# How much colour each key keeps (1 = as rendered). A-3 was too saturated next to A-4.
SATURATION = [1.0, 1.0, 0.62, 1.0, 1.0]
# A-3 also leans a little toward A-4's teal: green gain in linear light.
GREEN = [1.0, 1.0, 1.08, 1.0, 1.0]
# Extra blur (px at 1024): the game shows a texel at about half a stage pixel and more on a phone.
BLUR = 2.4


def to_linear(c):
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def to_srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * np.power(c, 1 / 2.4) - 0.055)


def unvignette(lin):
    """post3.py's vignette, divided out (it was applied in linear light before the tone curve,
    which is close to linear in these mostly dark pictures)."""
    h, w = lin.shape[:2]
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    nx, ny = (xx / w - 0.5) * 2, (yy / h - 0.5) * 2
    vig = 1 - 0.25 * np.clip((nx * nx + ny * ny) / 2, 0, 1) ** 1.2
    return lin / vig[:, :, None]


def periodic(img):
    """Moisan 2011: the periodic component of an image (per channel), seamless when tiled."""
    h, w = img.shape[:2]
    out = np.empty_like(img)
    for c in range(img.shape[2]):
        u = img[..., c].astype(np.float64)
        v = np.zeros_like(u)
        v[0, :] += u[-1, :] - u[0, :]
        v[-1, :] += u[0, :] - u[-1, :]
        v[:, 0] += u[:, -1] - u[:, 0]
        v[:, -1] += u[:, 0] - u[:, -1]
        q = np.arange(h).reshape(-1, 1)
        r = np.arange(w).reshape(1, -1)
        den = 2 * np.cos(2 * np.pi * q / h) + 2 * np.cos(2 * np.pi * r / w) - 4
        den[0, 0] = 1
        s = np.fft.fft2(v) / den
        s[0, 0] = 0
        out[..., c] = (u - np.real(np.fft.ifft2(s))).astype(np.float32)
    return out


def key(i):
    src = np.asarray(Image.open(os.path.join(SRC, f"A-{i + 1}.png")).convert("RGB"), dtype=np.float32) / 255
    lin = unvignette(to_linear(src))
    lin[..., 1] *= GREEN[i]
    lum = (lin * np.array([0.2126, 0.7152, 0.0722], np.float32)).sum(axis=2, keepdims=True)
    lin = lum + (lin - lum) * SATURATION[i]
    h, w = lin.shape[:2]
    s = min(h, w)
    y0, x0 = (h - s) // 2, (w - s) // 2
    crop = to_srgb(lin[y0 : y0 + s, x0 : x0 + s])
    img = Image.fromarray((crop * 255 + 0.5).astype(np.uint8)).resize((SIDE, SIDE), Image.LANCZOS)
    arr = periodic(np.asarray(img, dtype=np.float32) / 255)
    img = Image.fromarray((np.clip(arr, 0, 1) * 255 + 0.5).astype(np.uint8))
    return img.filter(ImageFilter.GaussianBlur(BLUR))


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    keys = [key(i) for i in range(5)]
    total = 0
    for i, img in enumerate(keys):
        path = os.path.join(OUT, f"reef-{i}.webp")
        img.save(path, "WEBP", quality=75, method=6)
        total += os.path.getsize(path)
        print("WROTE", path, os.path.getsize(path), "bytes")
    print("reef total", total, "bytes")
