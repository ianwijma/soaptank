#!/usr/bin/env python3
"""Makes the pinch-off journey's deliverables from capture_journey.ts's pictures.

  python3 journey_sheet.py <capture dir> <out dir>

<capture dir> holds what `capture_journey.ts` wrote:
  stills-d0/, stills-d40/   journey-<n>-<name>.png and today-<n>-<name>.png (dpr 3 phone shots)
  video-d0/, video-d60/     f0000.png ... one picture per rule step
<out dir> gets `journey.webp` (two blocks, depth 0 and depth 40; each a row of the six journey
moments and below it today's crossing at the same progress points) and `journey.mp4`
(H.264, one crossing at depth 0 and one at depth 60, real speed: 50 rule steps a second).
Needs Pillow and ffmpeg.
"""
import glob
import os
import subprocess
import sys

from PIL import Image, ImageDraw, ImageFont

FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
BOLD = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
TILE_W = 260
GAP = 10
MARGIN = 16
BG = (18, 28, 38)
INK = (230, 238, 244)
SOFT = (150, 168, 182)

MOMENTS = ["contact", "spring back", "press", "neck", "pinch off", "travel", "join", "ring on"]
LABELS = {
    "contact": "wall contact, no bubble",
    "spring back": "turned back: spring-back",
    "press": "press: journey takes over",
    "neck": "neck",
    "pinch off": "pinch off",
    "travel": "travel",
    "join": "join + wall pop",
    "ring on": "ring-on",
}


def load(path):
    image = Image.open(path).convert("RGB")
    height = round(image.height * TILE_W / image.width)
    return image.resize((TILE_W, height), Image.LANCZOS)


def load_crop(path):
    """The region round the tank (the view's centre) at twice the tile's scale: a tile wide, 260 high."""
    image = Image.open(path).convert("RGB")
    scale = image.width / 390
    cx, cy = image.width / 2, image.height / 2
    half_w = 65 * scale
    box = (round(cx - half_w), round(cy - half_w), round(cx + half_w), round(cy + half_w))
    return image.crop(box).resize((TILE_W, TILE_W), Image.LANCZOS)


def find(folder, prefix, name):
    hits = sorted(glob.glob(os.path.join(folder, f"{prefix}-*-{name}.png")))
    return hits[0] if hits else None


def block(folder, depth, draw_target, y, font, small, bold):
    """Draws one depth's two rows on `draw_target` (image, drawer); returns the y below it."""
    image, draw = draw_target
    draw.text((MARGIN, y), f"Depth {depth}", font=bold, fill=INK)
    y += 30
    today = "today's crossing (no ?photoreal)"
    if depth != 0:
        # The depth jump needs the switch, so without it the run stays at depth 0 water.
        today += " - depth 0 water: the depth jump needs the switch"
    rows = (
        ("journey", "photoreal journey", False),
        ("journey", "photoreal journey, the tank region at 2x", True),
        ("today", today, False),
    )
    for prefix, title, crop in rows:
        draw.text((MARGIN, y), title, font=font, fill=SOFT)
        y += 22
        tiles = [find(folder, prefix, m) for m in MOMENTS]
        height = 0
        for i, (name, path) in enumerate(zip(MOMENTS, tiles)):
            x = MARGIN + i * (TILE_W + GAP)
            if path:
                tile = load_crop(path) if crop else load(path)
                image.paste(tile, (x, y))
                height = max(height, tile.height)
            # No picture (today's film has no wall contact to show): the tile is left empty.
        for i, name in enumerate(MOMENTS):
            x = MARGIN + i * (TILE_W + GAP)
            if not tiles[i]:
                if prefix == "today" and any(tiles):
                    # Keeps the columns lined up with the rows above.
                    draw.text((x + 6, y + 6), "not in today's game", font=small, fill=SOFT)
                continue
            draw.text((x + 6, y + 6), LABELS[name], font=small, fill=(255, 255, 255), stroke_width=2, stroke_fill=(10, 20, 30))
        y += height + 18
    return y + 10


def sheet(capture, out):
    folders = [
        (d, f)
        for d, f in ((0, os.path.join(capture, "stills-d0")), (40, os.path.join(capture, "stills-d40")))
        if glob.glob(os.path.join(f, "journey-*.png"))  # a depth without pictures gets no block
    ]
    font = ImageFont.truetype(FONT, 15)
    small = ImageFont.truetype(FONT, 14)
    bold = ImageFont.truetype(BOLD, 20)
    width = MARGIN * 2 + len(MOMENTS) * TILE_W + (len(MOMENTS) - 1) * GAP
    sample = next(
        (p for _, f in folders for p in glob.glob(os.path.join(f, "journey-*.png"))), None
    )
    if not sample:
        sys.exit("no journey stills found")
    tile_h = load(sample).height
    height = len(folders) * (30 + 2 * (22 + tile_h + 18) + (22 + TILE_W + 18) + 10) + MARGIN
    image = Image.new("RGB", (width, height), BG)
    draw = ImageDraw.Draw(image)
    y = MARGIN
    for depth, folder in folders:
        y = block(folder, depth, (image, draw), y, font, small, bold)
    image = image.crop((0, 0, width, min(height, y + 4)))
    image.save(os.path.join(out, "journey.webp"), quality=88, method=6)
    print("journey.webp", image.size)


def video(capture, out):
    segments = []
    # Every `stride`-th rule step was shot (capture_journey.ts, JOURNEY_STRIDE); a picture is shown
    # for `stride` steps, so the crossing plays at real speed (50 steps a second).
    # JOURNEY_STRIDE (the capture's) overrides the strides: 1 when every step was shot.
    forced = os.environ.get("JOURNEY_STRIDE")
    parts = [
        ("turnback-d0", int(forced or 3), "depth 0 - runs at the wall, turns back"),
        ("video-d0", int(forced or 3), "depth 0"),
        ("video-d60", int(forced or 2), "depth 60"),
    ]
    for name, stride, label in parts:
        folder = os.path.join(capture, name)
        if not glob.glob(os.path.join(folder, "f*.png")):
            print("no video frames in", name)
            continue
        segment = os.path.join(capture, f"segment-{name}.mp4")
        subprocess.run(
            [
                "ffmpeg", "-loglevel", "error", "-y", "-framerate", str(50 / stride),
                "-i", os.path.join(folder, "f%04d.png"),
                "-vf",
                f"scale=390:844:flags=lanczos,drawtext=fontfile={FONT}:text='{label}':x=14:y=h-30:fontsize=18:"
                "fontcolor=white:borderw=2:bordercolor=black,format=yuv420p",
                "-c:v", "libx264", "-crf", "20", "-preset", "slow", "-r", "50", segment,
            ],
            check=True,
        )
        segments.append(segment)
    if not segments:
        sys.exit("no video frames found")
    listing = os.path.join(capture, "segments.txt")
    with open(listing, "w") as handle:
        for segment in segments:
            handle.write(f"file '{segment}'\n")
    subprocess.run(
        [
            "ffmpeg", "-loglevel", "error", "-y", "-f", "concat", "-safe", "0", "-i", listing,
            "-c:v", "libx264", "-crf", "20", "-preset", "slow", "-pix_fmt", "yuv420p",
            "-movflags", "+faststart", os.path.join(out, "journey.mp4"),
        ],
        check=True,
    )
    print("journey.mp4 written")


if __name__ == "__main__":
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    capture, out = sys.argv[1], sys.argv[2]
    os.makedirs(out, exist_ok=True)
    what = sys.argv[3] if len(sys.argv) > 3 else "all"
    if what in ("all", "sheet"):
        sheet(capture, out)
    if what in ("all", "video"):
        video(capture, out)
