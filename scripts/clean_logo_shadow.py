"""Removes the grey floor shadow that the background cut-out left under the
logo's platform, so the logo sits cleanly on dark backgrounds too.

Run once from the repo root:  python3 -I scripts/clean_logo_shadow.py
Reads and rewrites design/mr-market-logo-cutout.png (idempotent).
"""
from pathlib import Path
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "design" / "mr-market-logo-cutout.png"

im = Image.open(SRC).convert("RGBA")
w, h = im.size
px = im.load()


def is_orange(r, g, b, a):
    return a > 160 and r > 170 and 50 < g < 175 and b < 100 and r - b > 120


start = int(h * 0.80)  # the platform lives in the bottom fifth
cut = [h] * w  # first row to clear, per column
for x in range(w):
    last = -1
    for y in range(start, h):
        if is_orange(*px[x, y]):
            last = y
    if last >= 0:
        cut[x] = last + 1
    else:
        # Columns beside the platform: clear soft grey shadow pixels only.
        for y in range(int(h * 0.90), h):
            r, g, b, a = px[x, y]
            if a and max(r, g, b) - min(r, g, b) < 60:
                cut[x] = min(cut[x], y)

# Smooth the cut line a little so the edge has no stair steps.
smooth = cut[:]
for x in range(w):
    window = [cut[i] for i in range(max(0, x - 2), min(w, x + 3)) if cut[i] < h]
    if window and cut[x] < h:
        smooth[x] = round(sum(window) / len(window))

mask = Image.new("L", (w, h), 255)
mp = mask.load()
for x in range(w):
    for y in range(smooth[x], h):
        mp[x, y] = 0
mask = mask.filter(ImageFilter.GaussianBlur(0.8))

alpha = im.getchannel("A")
alpha = Image.composite(alpha, Image.new("L", (w, h), 0), mask)
im.putalpha(alpha)
im.save(SRC, optimize=True)
print("cleaned", SRC)
