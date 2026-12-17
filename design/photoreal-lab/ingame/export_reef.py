"""Photoreal test, package 2 (round 5): the reef pictures (docs/photoreal-test-spec.md, section 6).

Run: python3 design/photoreal-lab/ingame/export_reef.py <src_dir> [out_dir]
  src_dir: post3.py's output made with P_NATIVE=1 P_GRAIN=0 P_CAUS=0 (A-1..A-5.png, coral.npy,
           height.npy), from reef3.py rendered with R_SHARP=1 (see the round 5 notes below)
  out_dir: default public/photoreal
Writes, per depth step A-1..A-5 (world light 1, 0.75, 0.5, 0.25 and 0; our own coral render,
decision 184):
  reef-<i>.webp   1536 x 1536 RGB, the key picture as a seamless tile;
and once, shared by all steps (the coral is the same, only the light changes):
  reef-mask.webp  1536 x 1536 RGB: R reef strength, G height above the sand, B the sand's own
                  detail (ripples and grit, 0.5 = none);
and prints the numbers render/photoreal/reef-colours.ts holds: per step the sand's light and dark
colours and the key's mean, and for the whole tile how much of it is reef at each strength.

The game (render/photoreal/reef.ts) shows the key tile as it is outside the arenas (as full as the
key picture) and inside lets the reef thin out toward the middle: a texel shows reef where its
strength is above a threshold that rises toward the arena's centre. Where there is no reef the
sand shows, made in the shader: soft light and dark patches between the sand's two colours, this
tile's sand detail on top, and moving caustics drawn live. The height lifts the mounds toward the
camera (parallax) and lets the haze lie thicker on the sand than on the mound tops.

Round 5 (sharp, layered, live light):
  - sharp source: rendered at 160 % (2640 x 2160) with the focus on the mound tops (the sand is
    a little out of focus, a camera's blur), no extra lens blur, no grain; the tile is 1536
    texels, three per stage pixel, as many as a phone at pixel ratio 3 shows;
  - no baked caustics (the shader draws moving ones), so the sand tile files are gone: the sand's
    detail rides in the mask's blue channel, read in the same fetch as the strength;
  - strength per mound rather than per texel: each mound has one strength (with a slight rise
    toward its core), its edge follows the render's own coral and rock outline, so a mound fades
    out whole near the arena's middle instead of breaking into blobs with holes;
  - the dark specks are gone: the render has no dead branch sticks any more, and loose bits on
    the sand count only when they are coral (the render's coral pass) of some size.
"""

import os
import sys
from collections import deque

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, "..", "out", "round5", "backgrounds")
OUT = sys.argv[2] if len(sys.argv) > 2 else "public/photoreal"
# How much colour each step keeps (1 = as rendered). A-3 was too saturated next to A-4.
SATURATION = [1.0, 1.0, 0.62, 1.0, 1.0]
# A-3 also leans a little toward A-4's teal: green gain in linear light.
GREEN = [1.0, 1.0, 1.08, 1.0, 1.0]
SIDE = 1536
QUALITY = 90
MASK_QUALITY = 95
# Height in the mask: post3.py wrote metres / 1.2; the tile keeps metres / HEIGHT_RANGE.
HEIGHT_RANGE = 1.0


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
    if img.ndim == 2:
        return periodic(img[..., None])[..., 0]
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


def load(name, grey=False):
    if grey:
        return np.load(os.path.join(SRC, name)).astype(np.float32)
    return np.asarray(Image.open(os.path.join(SRC, name)).convert("RGB"), dtype=np.float32) / 255


def step(i):
    """Depth step i as sRGB 0..1, graded and without vignette."""
    lin = unvignette(to_linear(load(f"A-{i + 1}.png")))
    lin[..., 1] *= GREEN[i]
    lum = (lin * np.array([0.2126, 0.7152, 0.0722], np.float32)).sum(axis=2, keepdims=True)
    lin = lum + (lin - lum) * SATURATION[i]
    return to_srgb(lin)


def centre_tile(img, mode="RGB"):
    """The centre square of a picture as SIDE x SIDE (not yet seamless)."""
    h, w = img.shape[:2]
    s = min(h, w)
    y0, x0 = (h - s) // 2, (w - s) // 2
    crop = img[y0 : y0 + s, x0 : x0 + s]
    if mode == "RGB":
        pic = Image.fromarray((np.clip(crop, 0, 1) * 255 + 0.5).astype(np.uint8))
        return np.asarray(pic.resize((SIDE, SIDE), Image.LANCZOS), np.float32) / 255
    pic = Image.fromarray(np.ascontiguousarray(crop, dtype=np.float32), "F")
    return np.asarray(pic.resize((SIDE, SIDE), Image.LANCZOS), np.float32)


def components(binary):
    """Labels of the 4-connected parts of `binary`, wrapping round the edges (the tile repeats)."""
    h, w = binary.shape
    lab = np.zeros((h, w), np.int32)
    n = 0
    for y0, x0 in zip(*np.nonzero(binary)):
        if lab[y0, x0]:
            continue
        n += 1
        lab[y0, x0] = n
        todo = deque([(y0, x0)])
        while todo:
            y, x = todo.popleft()
            for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                yy, xx = (y + dy) % h, (x + dx) % w
                if binary[yy, xx] and not lab[yy, xx]:
                    lab[yy, xx] = n
                    todo.append((yy, xx))
    return lab, n


def above_sand(height):
    """Height above the local sand (the dunes taken out): the sand level is the height blurred
    wide where nothing stands on it, found in three rounds."""
    free = np.ones_like(height)
    for _ in range(3):
        base = gauss(height * free, 60, wrap=True) / np.maximum(gauss(free, 60, wrap=True), 1e-4)
        free = (height - base < 0.03).astype(np.float32)
    return np.clip(height - base, 0, 1)


def strength(coral, height, a1):
    """Reef strength 0..1 per texel (shared by all steps), from the render's coral pass, its
    height above the sand and A-1's colours.

    Mounds (the large connected parts): one strength each, 0.25 to 0.8 at random with a slight
    rise toward the core, so a rising threshold takes whole mounds away, smallest strengths
    first. The edge follows the render's own outline (coral or rock above the sand), softened by
    a texel. Loose bits on the sand: coral only (no pebbles, no shadows), of some size, near the
    mounds: 0.9, so they stay longest. Open sand: 0."""
    # what stands on the sand: coral, or anything more than a few cm above it
    solid = np.maximum(coral, smooth(0.03, 0.08, above_sand(height) * HEIGHT_RANGE))
    solid = np.clip(gauss(solid, 0.8, wrap=True), 0, 1)
    # parts, found on a coarser grid (4 texels per cell), with the mounds' gaps closed
    q = 4
    coarse = gauss(solid, 3, wrap=True)[::q, ::q] > 0.35
    lab, n = components(coarse)
    areas = np.bincount(lab.ravel(), minlength=n + 1)
    rng = np.random.default_rng(11)
    big_area = (90 / q) ** 2  # a mound is wider than about 90 texels
    value = np.zeros(n + 1, np.float32)
    kind = np.zeros(n + 1, np.int8)  # 1 mound, 2 loose
    coral_coarse = gauss(coral, 2, wrap=True)[::q, ::q]
    lum = (a1 @ np.array([0.2126, 0.7152, 0.0722], np.float32))[::q, ::q]
    for c in range(1, n + 1):
        if areas[c] >= big_area:
            value[c], kind[c] = rng.uniform(0.25, 0.8), 1
        elif areas[c] >= 3:
            part = lab == c
            # loose: mostly coral, and not a dark speck
            if coral_coarse[part].mean() > 0.35 and lum[part].mean() > 0.18:
                value[c], kind[c] = 0.9, 2
    up = lambda a: np.kron(a, np.ones((q, q), np.float32))[: coral.shape[0], : coral.shape[1]]
    per = up(value[lab])
    is_mound = up((kind[lab] == 1).astype(np.float32))
    is_loose = up((kind[lab] == 2).astype(np.float32))

    def widen(a, s=3):
        """Values carried a few texels past their part, so the fine outline lies inside it."""
        on = (a > 0).astype(np.float32)
        num, den = gauss(a, s, wrap=True), gauss(on, s, wrap=True)
        return np.where(on > 0, a, np.where(den > 0.03, num / np.maximum(den, 1e-6), 0)).astype(np.float32)

    per, is_mound, is_loose = widen(per), widen(is_mound), widen(is_loose)
    # a slight rise toward a mound's core
    core = gauss(is_mound, 30, wrap=True)
    core = core / max(core.max(), 1e-6)
    per = per * np.where(is_mound > 0.5, 0.85 + 0.15 * core, 1.0)
    # loose bits only near the mounds (the open middle stays clear)
    near = gauss(is_mound, 45, wrap=True)
    near = smooth(0.06, 0.3, near / max(near.max(), 1e-6))
    per = np.where(is_loose > 0.5, per * near, per)
    # a mound has no holes: patches of sand shut in by it (not joined to the open sand) count as
    # part of it; its outer edge stays the render's own outline
    open_lab, m = components(~coarse)
    open_areas = np.bincount(open_lab.ravel(), minlength=m + 1)
    hole = up(((open_areas[open_lab] < (480 / q) ** 2) & (open_lab > 0)).astype(np.float32))
    hole = np.clip(gauss(hole, 2, wrap=True) * 2, 0, 1)
    solid = np.maximum(solid, hole)
    per = np.where(hole > 0, np.maximum(per, widen(per * (hole == 0), 24)), per)
    return np.clip(solid * per, 0, 1), solid


def fill_in(img, keep):
    """Fills where `keep` is low from the kept picture around it, from fine to coarse (wrapping)."""
    out = np.zeros_like(img)
    have = np.zeros(keep.shape, np.float32)
    for s in (6, 14, 30, 60, 120):
        wgt = gauss(keep, s, wrap=True)
        part = gauss(img * keep, s, wrap=True) / np.maximum(wgt, 1e-4)
        take = (np.clip(wgt * 3, 0, 1) if s < 120 else 1.0) * (1 - have)
        out += part * take
        have += take
    return out + img * (1 - have)


def sand_detail(tile, solid):
    """The sand's own small detail (ripples, grit) as 0.5 +- relative brightness, filled in under
    the reef from the sand around it."""
    lum = tile @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    rel = lum / np.maximum(gauss(lum, 24, wrap=True), 1e-3) - 1
    # pebbles and the shade round the mounds are not sand detail: a wide ring round anything
    # standing is filled in, and dark dots are clipped (they read as specks)
    keep = 1 - np.clip(gauss(solid, 16, wrap=True) * 5, 0, 1)
    rel = fill_in(np.clip(rel, -0.05, 0.12), keep)
    return np.clip(0.5 + rel * 2.5, 0, 1)


def sand_colours(tile, solid):
    """The open sand's light and dark colours: the mean of its brightest tenth and darkest fifth,
    taken broadly (blurred), so they are the sand's big patches rather than its ripples."""
    sand = gauss(solid, 6, wrap=True) < 0.02
    broad = gauss(tile, 20, wrap=True)
    lum = broad @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    lo, hi = np.percentile(lum[sand], [20, 90])
    return broad[sand & (lum <= lo)].mean(0), broad[sand & (lum >= hi)].mean(0), broad[sand].mean(0)


def save(arr, path, quality=QUALITY):
    img = Image.fromarray((np.clip(arr, 0, 1) * 255 + 0.5).astype(np.uint8), "RGB")
    img.save(path, "WEBP", quality=quality, method=6)
    return os.path.getsize(path)


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    steps = [step(i) for i in range(5)]
    tiles = [np.clip(periodic(centre_tile(img)), 0, 1) for img in steps]
    coral = np.clip(periodic(centre_tile(load("coral.npy", True), "F")), 0, 1)
    height = np.clip(periodic(centre_tile(load("height.npy", True) * 1.2 / HEIGHT_RANGE, "F")), 0, 1)
    reef, solid = strength(coral, height, tiles[0])
    detail = sand_detail(tiles[0], solid)
    lift = gauss(above_sand(height), 2, wrap=True)  # parallax wants it smooth
    total = save(np.stack([reef, lift, detail], -1), os.path.join(OUT, "reef-mask.webp"), MASK_QUALITY)
    for i, tile in enumerate(tiles):
        total += save(tile, os.path.join(OUT, f"reef-{i}.webp"))
        dark, light, mean = sand_colours(tile, solid)
        f = lambda c: "[" + ", ".join(f"{v:.4f}" for v in c) + "]"
        print(f"step {i}: sand mean {f(mean)} dark {f(dark)} light {f(light)} key {f(tile.reshape(-1, 3).mean(0))}")
    print("reef total", total, "bytes")
    print("share of the tile shown as reef at threshold t (a texel shows where strength > t):")
    for t in (0.0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 0.95):
        print(f"  [{t}, {(reef > t).mean():.3f}],")
