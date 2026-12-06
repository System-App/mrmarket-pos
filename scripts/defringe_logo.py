"""Removes the thin white matte line left around the logo by the background
cut-out (visible on the navy login screen). Run once, after clean_logo_shadow.py:
    python3 -I scripts/defringe_logo.py
Rewrites design/mr-market-logo-cutout.png. Only light, grey-ish pixels that touch
the transparent background are removed, up to six pixels deep.
"""
from pathlib import Path
from PIL import Image

SRC = Path(__file__).resolve().parent.parent / "design" / "mr-market-logo-cutout.png"
im = Image.open(SRC).convert("RGBA")
w, h = im.size
px = im.load()


def light(p):
    r, g, b, a = p
    return a > 0 and min(r, g, b) > 185 and max(r, g, b) - min(r, g, b) < 45


for _ in range(6):
    clear = []
    for y in range(h):
        for x in range(w):
            p = px[x, y]
            if not light(p):
                continue
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                nx, ny = x + dx, y + dy
                if nx < 0 or ny < 0 or nx >= w or ny >= h or px[nx, ny][3] == 0:
                    clear.append((x, y))
                    break
    for x, y in clear:
        r, g, b, _a = px[x, y]
        px[x, y] = (r, g, b, 0)
    print("removed", len(clear))

im.save(SRC, optimize=True)
