"""Photoreal test, package 2: the reef pictures (docs/photoreal-test-spec.md, section 6).

Run: python3 design/photoreal-lab/ingame/export_reef.py [src_dir] [out_dir]
  src_dir: post3.py's output, A-1..A-5.png (default design/photoreal-lab/out/round3/backgrounds)
  out_dir: default public/photoreal
Writes, per depth step A-1..A-5 (world light 1, 0.75, 0.5, 0.25 and 0; our own coral render,
decision 184):
  reef-<i>.webp  1024 x 1024, the key picture as a seamless tile, with "reef strength" in alpha;
  sand-<i>.webp  512 x 512, a seamless tile of the clear sand between the mounds;
and prints the numbers render/photoreal/reef-colours.ts holds: per step the sand's mean, light
and dark colours, and for the whole tile how much of it is reef at each strength.

The game (render/photoreal/reef.ts) shows the key tile as it is outside the arenas (as full as
the key picture), and inside lets the reef thin out toward the middle: a pixel shows reef where
its strength is above a threshold that rises toward the arena's centre. Strength is high in the
mounds' cores and low at their ragged edges, so mounds shrink into their cores and break apart;
loose small corals and rubble on the open sand are strongest of all, so the middle keeps them.
Where the reef is gone the sand shows: large soft light and dark patches made in the shader
between the sand's light and dark colours, with this tile's caustics faint on top.

Fixes for the blocky look in game (round 2):
  - no lossy blocks: high WebP quality (the old q75 turned the soft picture into 16 px blocks);
  - no sensor grain: post3.py's grain is smoothed out before scaling down;
  - no seams: blurs run around the tile (FFT, periodic), after Moisan's periodic split.
Per step the vignette post3.py put on is taken out again (the game moves the picture, so a darker
corner would travel with it), and A-3 is made less saturated (it stood out too blue next to A-4).
"""

import os
import sys

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, "..", "out", "round3", "backgrounds")
OUT = sys.argv[2] if len(sys.argv) > 2 else "public/photoreal"
# How much colour each step keeps (1 = as rendered). A-3 was too saturated next to A-4.
SATURATION = [1.0, 1.0, 0.62, 1.0, 1.0]
# A-3 also leans a little toward A-4's teal: green gain in linear light.
GREEN = [1.0, 1.0, 1.08, 1.0, 1.0]
SIDE = 1024
# The sand tile: a square this big of the key picture (the clearest sand), as 512 x 512.
SAND_SIDE_SOURCE = 560
SAND_SIDE = 512
QUALITY = 92


def to_linear(c):
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def to_srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * np.power(c, 1 / 2.4) - 0.055)


def gauss(a, s, wrap=False):
    """Gaussian blur of a 2-D or 3-D array through the FFT: around the edges if `wrap`, else with
    mirrored edges."""
    if a.ndim == 3:
        return np.stack([gauss(a[..., c], s, wrap) for c in range(a.shape[2])], -1)
    h, w = a.shape
    p = 0 if wrap else int(3 * s) + 1
    b = np.pad(a, p, mode="reflect") if p else a
    fy = np.fft.fftfreq(b.shape[0])[:, None]
    fx = np.fft.fftfreq(b.shape[1])[None, :]
    k = np.exp(-2 * (np.pi * s) ** 2 * (fx * fx + fy * fy))
    out = np.real(np.fft.ifft2(np.fft.fft2(b) * k))
    return (out[p : p + h, p : p + w] if p else out).astype(np.float32)


def smooth(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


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


def step(i):
    """Depth step i as sRGB 0..1, graded and without vignette or grain."""
    src = np.asarray(Image.open(os.path.join(SRC, f"A-{i + 1}.png")).convert("RGB"), dtype=np.float32) / 255
    lin = unvignette(to_linear(src))
    lin[..., 1] *= GREEN[i]
    lum = (lin * np.array([0.2126, 0.7152, 0.0722], np.float32)).sum(axis=2, keepdims=True)
    lin = lum + (lin - lum) * SATURATION[i]
    # post3.py's sensor grain is 1-3 levels per pixel; the picture under it is lens-blurred by
    # 6 px, so 1.2 px of blur takes the grain and leaves the picture.
    return gauss(to_srgb(lin), 1.2)


def coral_mask(img):
    """Where A-1 shows coral, rock or rubble rather than sand: dark or strongly coloured."""
    lum = img @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    mx, mn = img.max(-1), img.min(-1)
    sat = (mx - mn) / np.maximum(mx, 1e-3)
    return np.maximum(np.clip((0.42 - lum) / 0.14, 0, 1), np.clip((sat - 0.3) / 0.15, 0, 1))


def key_tile(img):
    """The centre square of a step, 1024 x 1024 and seamless."""
    h, w = img.shape[:2]
    s = min(h, w)
    y0, x0 = (h - s) // 2, (w - s) // 2
    crop = Image.fromarray((np.clip(img[y0 : y0 + s, x0 : x0 + s], 0, 1) * 255 + 0.5).astype(np.uint8))
    arr = periodic(np.asarray(crop.resize((SIDE, SIDE), Image.LANCZOS), np.float32) / 255)
    return np.clip(gauss(arr, 0.6, wrap=True), 0, 1)


def strength(tile):
    """Reef strength 0..1 per texel of A-1's tile (shared by all steps).

    Mounds: 0.15 at their ragged edge up to 0.8 in their cores, so a rising threshold shrinks
    them into their cores, which break into separate reefs. Loose bits on the open sand (small
    corals, stones, rubble): up to 1, so they stay longest. Open sand: 0."""
    coral = coral_mask(tile)
    body = gauss(coral, 12, wrap=True)
    mound = smooth(0.22, 0.4, body)
    # how deep inside a mound: the mound region blurred wide (high in big mounds' middles)
    core = gauss(mound, 40, wrap=True)
    core = core / core.max()
    # ragged: the cores' shape broken up by noise at a few sizes
    rng = np.random.default_rng(5)
    noise = sum(gauss(rng.normal(0, 1, coral.shape).astype(np.float32), s, wrap=True) * s for s in (4, 10, 24))
    noise = noise / np.abs(noise).max()
    inner = np.clip((core - 0.2) / 0.75 + 0.3 * noise, 0, 1)
    mounds = mound * (0.1 + 0.6 * inner)
    # loose bits: the clearer ones only, grouped near the mounds (fading out in open sand), and
    # soft and round like the blurred reef rather than hard chips
    near = gauss(mound, 45, wrap=True)
    near = smooth(0.08, 0.35, near / near.max())
    loose = smooth(0.2, 0.45, gauss(coral, 3.5, wrap=True)) * (1 - mound) * near
    loose = np.clip(gauss(loose, 4, wrap=True) * 1.25, 0, 1)
    return np.maximum(mounds, loose)


def sand_box(coral):
    """The square of the key picture with the least coral in it."""
    s = SAND_SIDE_SOURCE
    best = None
    for y in range(0, coral.shape[0] - s, 20):
        for x in range(0, coral.shape[1] - s, 20):
            v = coral[y : y + s : 4, x : x + s : 4].mean()
            if best is None or v < best[0]:
                best = (v, x, y)
    return best[1], best[2]


def fill_in(img, keep):
    """Fills where `keep` is low from the kept picture around it, from fine to coarse."""
    out = np.zeros_like(img)
    have = np.zeros(keep.shape, np.float32)
    for s in (6, 14, 30, 60):
        wgt = gauss(keep, s)
        part = gauss(img * keep[..., None], s) / np.maximum(wgt, 1e-4)[..., None]
        take = np.clip(wgt * 3, 0, 1) * (1 - have)
        out += part * take[..., None]
        have += take
    return out + img * (1 - have)[..., None]


def sand_tile(img, coral, box):
    x0, y0 = box
    s = SAND_SIDE_SOURCE
    crop = img[y0 : y0 + s, x0 : x0 + s]
    # fill in coral heads and dark rubble (with their rims) from the sand around them
    lum = crop @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    around = gauss(lum, 40)
    gone = np.maximum(smooth(0.025, 0.06, around - lum), smooth(0.08, 0.3, coral[y0 : y0 + s, x0 : x0 + s]))
    keep = 1 - np.clip(gauss(gone, 7) * 5, 0, 1)
    fill = fill_in(crop, keep)
    crop = crop * keep[..., None] + fill * (1 - keep[..., None])
    tile = Image.fromarray((np.clip(crop, 0, 1) * 255 + 0.5).astype(np.uint8)).resize((SAND_SIDE, SAND_SIDE), Image.LANCZOS)
    arr = periodic(np.asarray(tile, np.float32) / 255)
    # only the caustics are wanted from it (the game makes the broad light and dark itself)
    arr = arr - gauss(arr, 30, wrap=True) + arr.reshape(-1, 3).mean(0)
    return np.clip(gauss(arr, 0.8, wrap=True), 0, 1)


def sand_colours(tile, coral):
    """The open sand's light and dark colours: the mean of its brightest tenth and darkest
    fifth, taken broadly (blurred), so they are the sand's big patches rather than its ripples."""
    sand = coral < 0.02
    broad = gauss(tile, 20, wrap=True)
    lum = broad @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    lo, hi = np.percentile(lum[sand], [10, 90])
    return broad[sand & (lum <= lo)].mean(0), broad[sand & (lum >= hi)].mean(0)


def save(arr, path, mode="RGB"):
    img = Image.fromarray((np.clip(arr, 0, 1) * 255 + 0.5).astype(np.uint8), mode)
    img.save(path, "WEBP", quality=QUALITY, method=6, exact=True)
    return os.path.getsize(path)


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    steps = [step(i) for i in range(5)]
    tiles = [key_tile(img) for img in steps]
    reef = strength(tiles[0])
    tile_coral = coral_mask(tiles[0])
    coral = coral_mask(steps[0])
    box = sand_box(coral)
    total = 0
    print("sand box", box)
    for i, img in enumerate(steps):
        path = os.path.join(OUT, f"reef-{i}.webp")
        total += save(np.concatenate([tiles[i], reef[..., None]], -1), path, "RGBA")
        sand = sand_tile(img, coral, box)
        total += save(sand, os.path.join(OUT, f"sand-{i}.webp"))
        dark, light = sand_colours(tiles[i], tile_coral)
        mean = sand.reshape(-1, 3).mean(0)
        f = lambda c: "[" + ", ".join(f"{v:.4f}" for v in c) + "]"
        print(f"step {i}: mean {f(mean)} dark {f(dark)} light {f(light)} key {f(tiles[i].reshape(-1, 3).mean(0))}")
    print("reef total", total, "bytes")
    print("share of the tile shown as reef at threshold t (a texel shows where strength > t):")
    for t in (0.0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 0.95):
        print(f"  t {t:.2f}: {(reef > t).mean():.3f}")
    print("A-1 itself, coral share:", round(float((tile_coral > 0.3).mean()), 3))
