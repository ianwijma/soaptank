"""Steel tracers (decision 205): two in-game phone pictures side by side, shallow and deep.

Run: python3 tracers_sheet.py <shallow.png> <deep.png> <out.webp>
Pick the two frames from the folder `capture_tracers.ts` wrote.
"""

import sys

from PIL import Image, ImageDraw, ImageFont

SHALLOW, DEEP, OUT = sys.argv[1:4]
font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 28)

pics = [(Image.open(SHALLOW).convert("RGB"), "shallow (0)"), (Image.open(DEEP).convert("RGB"), "deep (60)")]
gap, bar = 16, 56
w, h = pics[0][0].size
sheet = Image.new("RGB", (2 * w + gap, h + bar), (14, 20, 28))
d = ImageDraw.Draw(sheet)
for i, (img, label) in enumerate(pics):
    x = i * (w + gap)
    sheet.paste(img, (x, bar))
    d.text((x + 16, 10), label, font=font, fill=(235, 240, 245))
sheet.save(OUT, "WEBP", quality=88, method=6)
print("WROTE", OUT, sheet.size)
