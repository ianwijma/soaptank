"""Photoreal test, package 2: the reef pictures (docs/photoreal-test-spec.md, section 6).

Run: python3 design/photoreal-lab/ingame/export_reef.py [src_dir] [out_dir]
  src_dir: post3.py's output, A-1..A-5.png (default design/photoreal-lab/out/round3/backgrounds)
  out_dir: default public/photoreal
Writes, per depth step A-1..A-5 (world light 1, 0.75, 0.5, 0.25 and 0; our own coral render,
decision 184):
  sand-<i>.webp  512 x 512, a seamless tile of the clear sand between the mounds;
  reef-<i>.webp  1024 x 1024 with alpha, the coral mounds cut out one by one.
and prints the mound table that render/photoreal/reef-patches.ts holds (the same for every step:
the five renders share one scene and camera).

The game (render/photoreal/reef.ts) lays the sand everywhere and drops the mounds one by one onto
it, each turned and sized at random and some left out, so corals stand apart on pale sand as in the
key picture (decision 181, "Natural"), instead of one dense repeated picture.

Round 2 fixes for the blocky look in game:
  - no lossy blocks: high WebP quality (the old q75 turned the soft picture into 16 px blocks);
  - no sensor grain: post3.py's grain is smoothed out before scaling down;
  - no seams: blurs run around the tile (FFT, periodic), after Moisan's periodic split;
  - the dark rubble speckle on the sand is filled in from the sand around it.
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
# The sand tile: a square this big of the key picture (the clearest sand), as 512 x 512.
SAND_SIDE_SOURCE = 560
SAND_SIDE = 512
# The mound atlas.
ATLAS = 1024
GUTTER = 8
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


def label(mask):
    """Connected parts (4-neighbours) of a boolean mask: (labels, count)."""
    lab = np.zeros(mask.shape, np.int32)
    n = 0
    for y, x in zip(*np.nonzero(mask)):
        if lab[y, x]:
            continue
        n += 1
        stack = [(y, x)]
        lab[y, x] = n
        while stack:
            cy, cx = stack.pop()
            for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                yy, xx = cy + dy, cx + dx
                if 0 <= yy < mask.shape[0] and 0 <= xx < mask.shape[1] and mask[yy, xx] and not lab[yy, xx]:
                    lab[yy, xx] = n
                    stack.append((yy, xx))
    return lab, n


def coral_mask(a1):
    """Where A-1 shows coral rather than sand: dark rock or strong colour, softened."""
    lum = a1 @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    mx, mn = a1.max(-1), a1.min(-1)
    sat = (mx - mn) / np.maximum(mx, 1e-3)
    return np.maximum(np.clip((0.42 - lum) / 0.14, 0, 1), np.clip((sat - 0.3) / 0.15, 0, 1))


def mounds(a1):
    """The mounds (and outcrops) of the key picture: per mound its box and its alpha in that box.
    A mound cut by the picture's edge fades out toward that edge."""
    coral = coral_mask(a1)
    body = gauss(coral, 18)
    q = 5  # label on a coarse grid
    lab, n = label(body[::q, ::q] > 0.3)
    soft = smooth(0.12, 0.42, gauss(coral, 8))
    h, w = coral.shape
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    edge = smooth(0, 70, np.minimum(np.minimum(xx, w - 1 - xx), np.minimum(yy, h - 1 - yy)))
    out = []
    for k in range(1, n + 1):
        ys, xs = np.nonzero(lab == k)
        if len(xs) * q * q < 15000:  # single coral heads: left to the mounds' own edges
            continue
        x0, y0 = max(0, xs.min() * q - 40), max(0, ys.min() * q - 40)
        x1, y1 = min(w, (xs.max() + 1) * q + 40), min(h, (ys.max() + 1) * q + 40)
        own = np.kron(lab == k, np.ones((q, q)))[:h, :w].astype(np.float32)
        own = np.clip(gauss(own, 14) * 4, 0, 1)
        box = (slice(y0, y1), slice(x0, x1))
        bh, bw = y1 - y0, x1 - x0
        by, bx = np.mgrid[0:bh, 0:bw].astype(np.float32)
        rim = smooth(0, 24, np.minimum(np.minimum(bx, bw - 1 - bx), np.minimum(by, bh - 1 - by)))
        # A mound cut by the picture's edge is rounded off: only the part within a circle round
        # its middle that stays clear of the cut is kept, so no straight edge shows in game.
        cx, cy = xs.mean() * q - x0, ys.mean() * q - y0
        cut = [d for d, touches in ((cx + x0, x0 == 0), (w - cx - x0, x1 == w), (cy + y0, y0 == 0), (h - cy - y0, y1 == h)) if touches]
        if cut:
            r = min(cut) + 40
            rim = rim * smooth(r, r - 110, np.hypot(bx - cx, by - cy))
        alpha = soft[box] * own[box] * edge[box] * rim
        if alpha.sum() < 8000:  # an outcrop that the rounding left almost nothing of
            continue
        # the box shrunk to what shows
        ys2, xs2 = np.nonzero(alpha > 0.004)
        ax0, ay0, ax1, ay1 = xs2.min(), ys2.min(), xs2.max() + 1, ys2.max() + 1
        out.append(((x0 + ax0, y0 + ay0, ax1 - ax0, ay1 - ay0), alpha[ay0:ay1, ax0:ax1]))
    return out


def pack(sizes, scale):
    """Shelf packing of boxes (w, h) scaled by `scale` into the atlas: their places, or None."""
    order = sorted(range(len(sizes)), key=lambda k: -sizes[k][1])
    places = [None] * len(sizes)
    x = y = shelf = 0
    for k in order:
        w, h = (int(np.ceil(s * scale)) for s in sizes[k])
        if x + w > ATLAS:
            x, y, shelf = 0, y + shelf + GUTTER, 0
        if y + h > ATLAS or w > ATLAS:
            return None
        places[k] = (x, y, w, h)
        x += w + GUTTER
        shelf = max(shelf, h)
    return places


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
    # Even out the broad light and dark across the tile (keeping the caustic ripples): the game
    # gives each lattice cell its own part of the tile, and broad patches would show the cells.
    arr = arr - gauss(arr, 45, wrap=True) + arr.reshape(-1, 3).mean(0)
    return np.clip(gauss(arr, 0.8, wrap=True), 0, 1)


def save(arr, path, mode="RGB"):
    img = Image.fromarray((np.clip(arr, 0, 1) * 255 + 0.5).astype(np.uint8), mode)
    img.save(path, "WEBP", quality=QUALITY, method=6, exact=True)
    return os.path.getsize(path)


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    steps = [step(i) for i in range(5)]
    coral = coral_mask(steps[0])
    box = sand_box(coral)
    print("sand box", box)
    found = mounds(steps[0])
    sizes = [(b[2], b[3]) for b, _ in found]
    scale = 1.0
    while pack(sizes, scale) is None:
        scale -= 0.01
    places = pack(sizes, scale)
    total = 0
    for i, img in enumerate(steps):
        sand = sand_tile(img, coral, box)
        path = os.path.join(OUT, f"sand-{i}.webp")
        total += save(sand, path)
        mean = sand.reshape(-1, 3).mean(0)
        print(f"sand-{i} mean [{mean[0]:.4f}, {mean[1]:.4f}, {mean[2]:.4f}]")
        atlas = np.zeros((ATLAS, ATLAS, 4), np.float32)
        # under alpha 0 the atlas holds the sand's mean colour, so filtering adds no dark rim
        atlas[..., :3] = mean
        for ((x0, y0, bw, bh), alpha), (px, py, pw, ph) in zip(found, places):
            rgba = np.concatenate([img[y0 : y0 + bh, x0 : x0 + bw], alpha[..., None]], -1)
            part = Image.fromarray((np.clip(rgba, 0, 1) * 255 + 0.5).astype(np.uint8), "RGBA").resize((pw, ph), Image.LANCZOS)
            atlas[py : py + ph, px : px + pw] = np.asarray(part, np.float32) / 255
        path = os.path.join(OUT, f"reef-{i}.webp")
        total += save(atlas, path, "RGBA")
    print("reef total", total, "bytes; atlas scale", round(scale, 3))
    print("mounds (atlas x, y, w, h; key picture w, h):")
    for ((x0, y0, bw, bh), _), (px, py, pw, ph) in zip(found, places):
        print(f"  [{px}, {py}, {pw}, {ph}, {bw}, {bh}],  // from {x0},{y0}")
