"""Builds app icons from the MR Market logo.

Run from the repo root:  python3 -I scripts/make_logo_icons.py
Inputs:  design/mr-market-logo-cutout.png (transparent background)
Outputs: public/icons/*.png
"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "design" / "mr-market-logo-cutout.png"
OUT = ROOT / "public" / "icons"
OUT.mkdir(parents=True, exist_ok=True)

logo = Image.open(SRC).convert("RGBA")
bbox = logo.getbbox()
logo = logo.crop(bbox)  # trim empty margins


def fit(img: Image.Image, box: int) -> Image.Image:
    """Scales img to fit inside a box x box square, keeping proportions."""
    w, h = img.size
    s = box / max(w, h)
    return img.resize((max(1, round(w * s)), max(1, round(h * s))), Image.LANCZOS)


def centered(canvas: Image.Image, img: Image.Image, dy: int = 0) -> Image.Image:
    x = (canvas.width - img.width) // 2
    y = (canvas.height - img.height) // 2 + dy
    canvas.alpha_composite(img, (x, y))
    return canvas


def soft_background(size: int) -> Image.Image:
    """White with a faint cool glow at the top, so the 3D logo reads well."""
    bg = Image.new("RGBA", (size, size), (255, 255, 255, 255))
    glow = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(glow)
    d.ellipse((-size * 0.2, -size * 0.55, size * 1.2, size * 0.55), fill=(232, 239, 252, 255))
    glow = glow.filter(ImageFilter.GaussianBlur(size * 0.12))
    bg.alpha_composite(glow)
    return bg


# 1) "any" icons: transparent, small margin (desktop app icon, Chrome).
for size in (192, 256, 512):
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    centered(canvas, fit(logo, round(size * 0.94)))
    canvas.save(OUT / f"icon-{size}.png", optimize=True)

# 2) Android maskable: full-bleed background, logo inside the 80% safe circle.
for size in (192, 512):
    canvas = soft_background(size)
    centered(canvas, fit(logo, round(size * 0.70)))
    canvas.convert("RGB").save(OUT / f"maskable-{size}.png", optimize=True)

# 3) iPhone home screen: opaque square, iOS rounds the corners itself.
for size in (180, 167, 152, 120):
    canvas = soft_background(size)
    centered(canvas, fit(logo, round(size * 0.86)))
    canvas.convert("RGB").save(OUT / f"apple-touch-icon-{size}.png", optimize=True)
Image.open(OUT / "apple-touch-icon-180.png").save(OUT / "apple-touch-icon.png", optimize=True)

# 4) Large transparent logo used inside the app (login screen, splash, about).
fit(logo, 900).save(OUT / "logo-900.webp", quality=90, method=6)
fit(logo, 360).save(OUT / "logo-360.webp", quality=90, method=6)

# 5) Windows icons. Small sizes use the simple "MR" mark (rendered by
#    scripts/render-assets.mjs); large sizes use the full logo.
marks = {s: Image.open(OUT / f"mark-{s}.png").convert("RGBA") for s in (16, 24, 32, 48) if (OUT / f"mark-{s}.png").exists()}
if len(marks) == 4:
    big = {}
    for size in (64, 128, 256):
        canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
        big[size] = centered(canvas, fit(logo, size))
    frames = [marks[16], marks[24], marks[32], marks[48], big[64], big[128], big[256]]
    setup_dir = ROOT / "public" / "setup"
    setup_dir.mkdir(parents=True, exist_ok=True)
    frames[-1].save(setup_dir / "mrmarket.ico", format="ICO", sizes=[f.size for f in frames], append_images=frames[:-1])
    marks[48].save(ROOT / "public" / "favicon.ico", format="ICO", sizes=[(16, 16), (32, 32), (48, 48)], append_images=[marks[16], marks[32]])

print("logo icons written to", OUT)
