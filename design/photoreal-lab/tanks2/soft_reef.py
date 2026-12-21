"""Softened copies of the round-2 reef backgrounds (the originals are kept).

    python3 soft_reef.py            # every A-*.png in out/round2/backgrounds -> .../soft/

Per picture: lens-style blur (a disc kernel, like an out-of-focus lens, not a Gaussian),
a slight water haze, less milky sand (bright, pale areas pulled down), slightly richer reds.
A-3 to A-5: the bright star-shaped plate is toned down so it is not taken for an object in play.
"""
import glob
import os

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "..", "out", "round2", "backgrounds")
DST = os.path.join(SRC, "soft")
DISC_R = 9.0  # px at 1650x1350: about 2-3x the softness the reef renders already have
HAZE = 0.12
# the bright star plate (centre in px, radius) in the deeper pictures
STAR = {"A-3": ((410, 1165), 160), "A-4": ((410, 905), 160), "A-5": ((410, 900), 160)}


def disc_blur(a, r):
    """Convolve each channel with a flat disc (bokeh) through the FFT, edges mirrored."""
    h, w = a.shape[:2]
    p = int(np.ceil(r)) + 2
    a = np.pad(a, ((p, p), (p, p), (0, 0)), mode="reflect")
    H, W = a.shape[:2]
    yy, xx = np.mgrid[-p : p + 1, -p : p + 1]
    k = np.clip(r + 0.5 - np.hypot(xx, yy), 0, 1)  # anti-aliased disc
    k /= k.sum()
    K = np.zeros((H, W))
    K[: k.shape[0], : k.shape[1]] = k
    K = np.roll(K, (-p, -p), axis=(0, 1))
    FK = np.fft.rfft2(K)
    out = np.stack([np.fft.irfft2(np.fft.rfft2(a[..., c]) * FK, s=(H, W)) for c in range(3)], axis=-1)
    return out[p : p + h, p : p + w]


def rgb_to_hsv(a):
    mx, mn = a.max(-1), a.min(-1)
    d = mx - mn
    s = np.where(mx > 1e-6, d / np.maximum(mx, 1e-6), 0)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    h = np.where(mx == r, ((g - b) / np.maximum(d, 1e-6)) % 6, np.where(mx == g, (b - r) / np.maximum(d, 1e-6) + 2, (r - g) / np.maximum(d, 1e-6) + 4)) / 6.0
    h = np.where(d < 1e-6, 0, h)
    return h, s, mx


def soften(path, name):
    a = np.asarray(Image.open(path).convert("RGB"), dtype=np.float64) / 255.0
    a = disc_blur(a, DISC_R)
    h, s, v = rgb_to_hsv(a)
    # richer reds: more saturation for hues near red
    red = np.clip(1 - np.minimum(h, 1 - h) / 0.07, 0, 1) * np.clip(s * 3, 0, 1)
    grey = a.mean(-1, keepdims=True)
    a = grey + (a - grey) * (1 + 0.35 * red[..., None])
    a[..., 0] = a[..., 0] * (1 + 0.06 * red)
    # less milky sand: bright and pale -> pulled down a little
    sand = np.clip((v - 0.62) / 0.3, 0, 1) * np.clip(1 - s / 0.35, 0, 1)
    a = a * (1 - 0.17 * sand[..., None])
    if name in STAR:
        (cx, cy), rad = STAR[name]
        hh, ww = a.shape[:2]
        yy, xx = np.mgrid[0:hh, 0:ww]
        m = np.clip(1 - (np.hypot(xx - cx, yy - cy) - rad * 1.0) / (rad * 0.4), 0, 1) ** 1.5
        # pull it most of the way toward the ground round it: a faint shape, no bright object
        dd = np.hypot(xx - cx, yy - cy)
        ring = (dd > rad * 1.45) & (dd < rad * 2.0)
        target = np.median(a[ring], axis=0)
        k = 0.78 * m
        a = a * (1 - k[..., None]) + target * k[..., None]
    # slight water haze toward the picture's own mean colour
    mean = a.reshape(-1, 3).mean(0)
    a = a * (1 - HAZE) + mean * HAZE
    return Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8))


def main():
    os.makedirs(DST, exist_ok=True)
    for p in sorted(glob.glob(os.path.join(SRC, "A-*.png"))):
        name = os.path.splitext(os.path.basename(p))[0]
        soften(p, name).save(os.path.join(DST, name + ".png"))
        print("wrote", os.path.join(DST, name + ".png"))


if __name__ == "__main__":
    main()
