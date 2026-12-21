"""Put pictures side by side: python3 side.py out.png a.png b.png ..."""
import sys

from PIL import Image

ims = [Image.open(p).convert("RGB") for p in sys.argv[2:]]
h = max(i.height for i in ims)
c = Image.new("RGB", (sum(i.width for i in ims) + 6 * (len(ims) - 1), h), (0, 0, 0))
x = 0
for i in ims:
    c.paste(i, (x, 0))
    x += i.width + 6
c.save(sys.argv[1])
