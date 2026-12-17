"""Mix the round-3 reef light passes into the five depth steps ("Natural" colour).

Run: blender -b -noaudio --python post3.py -- <passes.exr> <out_dir> [a1]
Writes A-1..A-5.png at 1650x1350 (A-1 only with "a1").
Linear-light maths: sunlight and fill are filtered by the water above each point, and the
view ray by the water between it and the camera, both per pixel from the depth pass, so
the tops of the mounds are warmer and clearer than the sand. Then a disc (lens) blur,
a filmic curve, a vignette and sensor grain.
"""

import sys
import os
import numpy as np
import OpenImageIO as oiio

argv = sys.argv[sys.argv.index("--") + 1 :]
EXR, OUT = argv[0], argv[1]
ONLY_A1 = len(argv) > 2 and argv[2] == "a1"
os.makedirs(OUT, exist_ok=True)
W, H = 1650, 1350
SAND_D = 3.6  # camera to sand, m

inp = oiio.ImageInput.open(EXR)
# Round 5 (sharp reef): env P_NATIVE=1 keeps the render's own size (no scaling to 1650 wide) and
# also writes coral.png and height.png (16 bit) for the game's layers; P_GRAIN=0 drops the grain.
NATIVE = os.environ.get("P_NATIVE") == "1"
GRAIN = float(os.environ.get("P_GRAIN", "1"))
if NATIVE:
    W, H = inp.spec().width, inp.spec().height
L = {}
k = 0
while inp.seek_subimage(k, 0):
    L[inp.spec().channelnames[0].split(".")[0]] = inp.read_image(k, 0, 0, 3, "float").astype(np.float32)
    k += 1
inp.close()
P = {g: L[g] for g in ("sunc", "sunp", "sky", "fluo", "bio")}
CORAL = np.clip(L["coral"][:, :, 0], 0, 1)
P["sunc"] *= P["sunp"].mean() / max(P["sunc"].mean(), 1e-6)


def blur(a, px_):
    buf = oiio.ImageBuf(np.ascontiguousarray(a, dtype=np.float32))
    kk = oiio.ImageBufAlgo.make_kernel("gaussian", px_, px_)
    return oiio.ImageBufAlgo.convolve(buf, kk).get_pixels(oiio.FLOAT)


def disc_blur(a, r):
    """Flat disc kernel (out-of-focus lens), through the FFT with mirrored edges."""
    h, w = a.shape[:2]
    p = int(np.ceil(r)) + 2
    a = np.pad(a, ((p, p), (p, p), (0, 0)), mode="reflect")
    hh, ww = a.shape[:2]
    yy, xx = np.mgrid[-p : p + 1, -p : p + 1]
    kk = np.clip(r + 0.5 - np.hypot(xx, yy), 0, 1)
    kk /= kk.sum()
    K = np.zeros((hh, ww))
    K[: kk.shape[0], : kk.shape[1]] = kk
    K = np.roll(K, (-p, -p), axis=(0, 1))
    FK = np.fft.rfft2(K)
    out = np.stack([np.fft.irfft2(np.fft.rfft2(a[..., c]) * FK, s=(hh, ww)) for c in range(a.shape[2])], axis=-1)
    return out[p : p + h, p : p + w].astype(np.float32)


# height above the sand from the depth pass (smoothed: depth is not lens-blurred)
D = L["depth"][:, :, :1]
D = np.where(D > 50, SAND_D, D)
HGT = np.clip(SAND_D - blur(D, max(3, D.shape[1] // 160) | 1), -0.3, 1.2)

# Depth steps. sun/sky: light reaching the sand; view: water between sand and camera;
# haze: light scattered by that water; absorb: extra absorption per metre (R, G, B),
# applied to both paths, so higher parts keep more red.
STEPS = [
    dict(sun=(1.0, 0.86, 0.7), caus=0.7, sky=(0.0, 0.36, 0.62), view=(0.84, 0.92, 1.0), haze=(0.0, 0.05, 0.1), absorb=(0.3, 0.05, 0.04), fluo=0.0, bio=0.0, veil=0.04, exp=0.25, tone=([(0.2, (0.13, 0.24, 0.26)), (0.4, (0.36, 0.55, 0.56)), (0.55, (0.68, 0.69, 0.60)), (0.7, (0.86, 0.81, 0.70))], 0.6)),
    dict(sun=(0.42, 0.7, 0.8), caus=0.55, sky=(0.0, 0.16, 0.32), view=(0.5, 0.84, 0.94), haze=(0.0, 0.04, 0.06), absorb=(0.7, 0.09, 0.04), fluo=0.0, bio=0.0, veil=0.08, exp=0.32),
    dict(sun=(0.03, 0.16, 0.34), caus=0.25, sky=(0.004, 0.06, 0.18), view=(0.28, 0.6, 0.82), haze=(0.0, 0.012, 0.040), absorb=(0.6, 0.1, 0.05), fluo=0.7, bio=0.0, veil=0.1, exp=0.4),
    dict(sun=(0.014, 0.05, 0.09), caus=0.0, sky=(0.01, 0.04, 0.075), view=(0.45, 0.65, 0.75), haze=(0.0, 0.007, 0.014), absorb=(0.6, 0.1, 0.05), fluo=0.0, bio=0.14, veil=0.16, exp=0.55),
    dict(sun=(0.007, 0.03, 0.06), caus=0.0, sky=(0.005, 0.022, 0.05), view=(0.4, 0.6, 0.72), haze=(0.0, 0.004, 0.009), absorb=(0.6, 0.1, 0.05), fluo=0.0, bio=0.1, veil=0.16, exp=0.6),
]
NATURAL = 0.95
DISC = float(os.environ.get("P_DISC", "6.0"))  # extra lens blur, px at 1650 wide


def mix_step(s):
    ab = np.array(s["absorb"], np.float32)
    up = np.exp(ab[None, None, :] * 2.0 * HGT)  # shorter water path down and back up
    # P_CAUS scales the baked caustics; round 5 bakes none (0): the game draws moving ones live
    caus = s["caus"] * float(os.environ.get("P_CAUS", "1"))
    sun = P["sunc"] * caus + P["sunp"] * (1 - caus)
    img = sun * np.array(s["sun"], np.float32) + P["sky"] * np.array(s["sky"], np.float32)
    img = img * np.minimum(up, 3.0)
    img += P["fluo"] * s["fluo"] + P["bio"] * s["bio"]
    img = img * np.array(s["view"], np.float32) + np.array(s["haze"], np.float32)
    img = img * float(os.environ.get("P_EXP", "1.0")) * s["exp"]
    h, w = img.shape[:2]
    rr = DISC * w / 1650
    if rr >= 0.75:
        img = disc_blur(img, rr)
    v = s["veil"]
    img = img * (1 - v) + blur(img, max(3, int(w * 0.03)) | 1) * v
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    nx, ny = (xx / w - 0.5) * 2, (yy / h - 0.5) * 2
    vig = 1 - 0.25 * np.clip((nx * nx + ny * ny) / 2, 0, 1) ** 1.2
    return img * vig[:, :, None]


def tonemap(x):
    x = np.maximum(x, 0)
    y = np.clip((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0, 1)
    return np.where(y <= 0.0031308, 12.92 * y, 1.055 * np.power(y, 1 / 2.4) - 0.055)


def saturate(rgb, amount, mask):
    lum = (rgb * np.array([0.2126, 0.7152, 0.0722], np.float32)).sum(axis=2, keepdims=True)
    s = 1 + (amount - 1) * mask[:, :, None]
    return np.clip(lum + (rgb - lum) * s, 0, 1)


rng = np.random.default_rng(3)


def save(rgb, path):
    if rgb.shape[1] != W:
        buf = oiio.ImageBuf(np.ascontiguousarray(rgb, dtype=np.float32))
        rgb = oiio.ImageBufAlgo.resize(buf, roi=oiio.ROI(0, W, 0, H, 0, 1, 0, 3)).get_pixels(oiio.FLOAT)
    lum = rgb.mean(axis=2, keepdims=True)
    sigma = (1.0 + 2.0 * (1 - np.clip(lum * 4, 0, 1))) / 255.0  # sensor grain, more in the dark
    rgb = np.clip(rgb + (rng.normal(0, 1, rgb.shape[:2] + (1,)) * sigma + rng.normal(0, 0.5 / 255, rgb.shape)) * GRAIN, 0, 1)
    o = oiio.ImageOutput.create(path)
    o.open(path, oiio.ImageSpec(W, H, 3, oiio.UINT8))
    o.write_image((rgb * 255 + 0.5).astype(np.uint8))
    o.close()
    print("WROTE", path, flush=True)


def split_tone(rgb, s, mask):
    """Sand only: warm highlights, turquoise shadows, a little more colour (no grey cast)."""
    if "tone" not in s:
        return rgb
    keys, k = s["tone"]  # gradient map: (lum, sRGB colour) keys, blend strength
    lum = (rgb * np.array([0.2126, 0.7152, 0.0722], np.float32)).sum(axis=2, keepdims=True)
    xs = [p for p, _ in keys]
    grad = np.stack([np.interp(lum[:, :, 0], xs, [c[i] for _, c in keys]) for i in range(3)], axis=-1)
    sand = (1 - mask)[:, :, None] * np.clip((lum - 0.15) / 0.25, 0, 1) * k  # not on dark rock
    return np.clip(rgb * (1 - sand) + grad.astype(np.float32) * sand, 0, 1)


def save_grey(a, path):
    """A 0..1 map as a float16 NumPy array (rows top first)."""
    np.save(path, np.clip(a, 0, 1).astype(np.float16))
    print("WROTE", path, flush=True)


if NATIVE:
    # where coral is (the render's AOV) and the height above the sand in metres / 1.2
    save_grey(CORAL, f"{OUT}/coral.npy")
    save_grey(HGT[:, :, 0] / 1.2, f"{OUT}/height.npy")
mask = blur(CORAL[:, :, None], 5)[:, :, 0]
for i, s in enumerate(STEPS[:1] if ONLY_A1 else STEPS):
    save(split_tone(saturate(tonemap(mix_step(s)), NATURAL, mask), s, mask), f"{OUT}/A-{i + 1}.png")
