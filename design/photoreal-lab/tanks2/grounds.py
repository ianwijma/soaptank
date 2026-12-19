"""The grounds the tanks are rendered over: the game-screen ground of make_screens.py
(the background, softened and hazed inside the arena), 1650x1350 at 3 px per game unit.

python3 grounds.py <bg.png> <soft> <out.png>
"""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "screens"))
import make_screens as ms  # noqa: E402
import numpy as np  # noqa: E402
from PIL import Image  # noqa: E402


def ground(bg_path, soft):
    bg = ms.load_rgb(bg_path)
    if bg.shape[:2] != (ms.H, ms.W):
        bg = np.asarray(Image.fromarray((bg * 255).astype(np.uint8)).resize((ms.W, ms.H), Image.LANCZOS), dtype=np.float32) / 255.0
    g = ms.blur(bg, 5) * 0.84 + bg.reshape(-1, 3).mean(axis=0) * 0.1
    return bg * (1 - soft) + g * soft


if __name__ == "__main__":
    ms.to_img(ground(sys.argv[1], float(sys.argv[2]))).save(sys.argv[3])
