"""Before/after video and still sheet for decision 245 from capture_wobble_moving.ts.

  python3 wobble_moving_sheet.py video <before dir> <after dir>
  python3 wobble_moving_sheet.py sheet <before dir> <after dir> <frame> [<frame> ...]

Each dir holds f###.png crops. Outputs go to design/photoreal-lab/out/ingame/:
  wobble-moving-before-after.mp4  side by side, "Before" left, "After" right, 30 fps (half speed)
  wobble-moving-before-after.png  "Before" row over "After" row, one column per given frame

Phases (frames): start 0-9 idle, 10-59 drive right, 60-99 stop, 100-139 turn (up),
140-189 reverse (left), 190-229 stop, 230-259 down+right.
"""

import subprocess
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

OUT = Path(__file__).resolve().parent.parent / "out" / "ingame"
BG = (24, 32, 40)
PHASES = [
    (0, "start"),
    (10, "drive right"),
    (60, "stop"),
    (100, "turn"),
    (140, "reverse"),
    (190, "stop"),
    (230, "drive down-right"),
]


def phase(frame):
    name = PHASES[0][1]
    for first, label in PHASES:
        if frame >= first:
            name = label
    return name


def font(size):
    for path in ("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",):
        if Path(path).exists():
            return ImageFont.truetype(path, size)
    return ImageFont.load_default()


def video(before, after):
    OUT.mkdir(parents=True, exist_ok=True)
    out = OUT / "wobble-moving-before-after.mp4"
    size = Image.open(before / "f000.png").size[0]
    scale = max(1, 480 // size) if size < 480 else 1
    side = size * scale
    title = "Wobble while moving, played at half speed (30 fps of 60)"
    text = lambda t: f"drawtext=text='{t}':fontcolor=white:fontsize=28:x=(w/4-text_w/2)"
    fonts = "fontfile=/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
    graph = (
        f"[0:v]scale={side}:{side}:flags=neighbor[b];[1:v]scale={side}:{side}:flags=neighbor[a];"
        f"[b][a]hstack,pad=iw:ih+80:0:80:color=0x182028,"
        f"drawtext={fonts}:text='Before':fontcolor=white:fontsize=30:x={side // 2}-text_w/2:y=44,"
        f"drawtext={fonts}:text='After':fontcolor=white:fontsize=30:x={side + side // 2}-text_w/2:y=44,"
        f"drawtext={fonts}:text='{title}':fontcolor=0xaabbcc:fontsize=18:x=10:y=10,"
        "format=yuv420p"
    )
    subprocess.run(
        [
            "ffmpeg", "-y", "-loglevel", "error",
            "-framerate", "30", "-i", str(before / "f%03d.png"),
            "-framerate", "30", "-i", str(after / "f%03d.png"),
            "-filter_complex", graph, "-c:v", "libx264", "-pix_fmt", "yuv420p", str(out),
        ],
        check=True,
    )
    print("wrote", out)


def sheet(before, after, frames):
    OUT.mkdir(parents=True, exist_ok=True)
    out = OUT / "wobble-moving-before-after.png"
    f = font(14)
    big = font(18)
    imgs = [[Image.open(d / f"f{n:03d}.png").convert("RGB") for n in frames] for d in (before, after)]
    w, h = imgs[0][0].size
    gap, left, top = 10, 90, 40
    sheet = Image.new("RGB", (left + len(frames) * (w + gap) + gap, top + 2 * (h + gap) + gap), BG)
    d = ImageDraw.Draw(sheet)
    for c, n in enumerate(frames):
        x = left + c * (w + gap)
        d.text((x, 6), f"frame {n}", fill=(255, 255, 255), font=f)
        d.text((x, 22), phase(n), fill=(170, 187, 204), font=f)
    for r, title in enumerate(("Before", "After")):
        y = top + r * (h + gap)
        d.text((10, y + h // 2 - 9), title, fill=(255, 255, 255), font=big)
        for c, img in enumerate(imgs[r]):
            sheet.paste(img, (left + c * (w + gap), y))
    sheet.save(out)
    print("wrote", out)


if __name__ == "__main__":
    mode = sys.argv[1] if len(sys.argv) > 1 else ""
    if mode == "video" and len(sys.argv) == 4:
        video(Path(sys.argv[2]), Path(sys.argv[3]))
    elif mode == "sheet" and len(sys.argv) >= 5:
        sheet(Path(sys.argv[2]), Path(sys.argv[3]), [int(n) for n in sys.argv[4:]])
    else:
        raise SystemExit(__doc__)
