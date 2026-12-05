"""Draws the Magic Vault app icon and writes every size the site serves.

The icon is the Magic Vault logo (a pixel "M" inside a neon ring) redrawn
crisp in the Open Late look: night-purple background, magenta tube ring,
an "M" lit white to cyan, faint scanlines. Full bleed, no transparency, and
the art sits inside the middle 80%, so one drawing works as the iPhone
Home Screen icon, the Android maskable icon and the plain manifest icon.

Run from the repo root (needs Pillow):

    python3 scripts/app-icons/generate.py

Writes to public/icons/ and public/apple-touch-icon.png.
"""

from __future__ import annotations

import os
import sys

from PIL import Image, ImageDraw, ImageFilter

# Open Late tokens (vendor/ Late Shift package, tokens/open-late.json).
BG = (11, 8, 32)  # bg #0b0820
SURFACE = (21, 15, 46)  # surface #150f2e
MAGENTA = (255, 43, 179)  # primary #ff2bb3
MAGENTA_SOFT = (255, 133, 216)  # primarySoft #ff85d8
MAGENTA_PALE = (255, 214, 243)  # primary-100 #ffd6f3
CYAN = (45, 208, 230)  # secondary #2dd0e6
CYAN_SOFT = (151, 238, 247)  # secondarySoft #97eef7
WHITE = (255, 255, 255)

SIZE = 1024  # master, scaled down for every output

# The "M", one character per pixel block.
M = [
    "XX.......XX",
    "XXX.....XXX",
    "XXXX...XXXX",
    "XX.XX.XX.XX",
    "XX..XXX..XX",
    "XX...X...XX",
    "XX.......XX",
    "XX.......XX",
    "XX.......XX",
]


def lerp(a: tuple[int, ...], b: tuple[int, ...], t: float) -> tuple[int, ...]:
    return tuple(round(x + (y - x) * t) for x, y in zip(a, b))


def radial_glow(color: tuple[int, int, int], center: tuple[int, int], radius: int, alpha: int) -> Image.Image:
    layer = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    cx, cy = center
    d.ellipse((cx - radius, cy - radius, cx + radius, cy + radius), fill=color + (alpha,))
    return layer.filter(ImageFilter.GaussianBlur(radius * 0.55))


def glow(mask: Image.Image, color: tuple[int, int, int], blur: float, strength: float) -> Image.Image:
    """A colored glow shaped like mask (an L image)."""
    blurred = mask.filter(ImageFilter.GaussianBlur(blur))
    if strength != 1:
        blurred = blurred.point(lambda v: min(255, round(v * strength)))
    layer = Image.new("RGBA", (SIZE, SIZE), color + (0,))
    layer.putalpha(blurred)
    return layer


def draw_master() -> Image.Image:
    img = Image.new("RGBA", (SIZE, SIZE), BG + (255,))

    # Shell light: magenta from the top left, cyan from the bottom right.
    img.alpha_composite(radial_glow(MAGENTA, (120, 120), 520, 70))
    img.alpha_composite(radial_glow(CYAN, (900, 900), 480, 60))

    center = SIZE // 2

    # A darker disc behind the ring, like the back panel of a sign.
    disc = Image.new("L", (SIZE, SIZE), 0)
    r_disc = 352
    ImageDraw.Draw(disc).ellipse((center - r_disc, center - r_disc, center + r_disc, center + r_disc), fill=255)
    panel = Image.new("RGBA", (SIZE, SIZE), SURFACE + (0,))
    panel.putalpha(disc.point(lambda v: round(v * 0.85)))
    img.alpha_composite(panel)

    # Neon ring: wide magenta haze, the tube, then a pale hot core.
    ring = Image.new("L", (SIZE, SIZE), 0)
    r_ring, tube = 370, 34
    ImageDraw.Draw(ring).ellipse(
        (center - r_ring, center - r_ring, center + r_ring, center + r_ring), outline=255, width=tube
    )
    img.alpha_composite(glow(ring, MAGENTA, 34, 1.4))
    img.alpha_composite(glow(ring, MAGENTA, 12, 1.2))
    tube_layer = Image.new("RGBA", (SIZE, SIZE), MAGENTA + (0,))
    tube_layer.putalpha(ring)
    img.alpha_composite(tube_layer)
    core = Image.new("L", (SIZE, SIZE), 0)
    ImageDraw.Draw(core).ellipse(
        (center - r_ring + 11, center - r_ring + 11, center + r_ring - 11, center + r_ring - 11),
        outline=255,
        width=12,
    )
    core_layer = Image.new("RGBA", (SIZE, SIZE), MAGENTA_PALE + (0,))
    core_layer.putalpha(core.filter(ImageFilter.GaussianBlur(2)))
    img.alpha_composite(core_layer)

    # The pixel "M".
    rows, cols = len(M), len(M[0])
    block = 44
    width, height = cols * block, rows * block
    left = center - width // 2
    top = center - height // 2 + 6
    m_mask = Image.new("L", (SIZE, SIZE), 0)
    md = ImageDraw.Draw(m_mask)
    for r, line in enumerate(M):
        for c, ch in enumerate(line):
            if ch == "X":
                x, y = left + c * block, top + r * block
                md.rectangle((x, y, x + block - 1, y + block - 1), fill=255)

    # Magenta glow around the letter, then a drop block in magenta so the
    # letter reads as a lit sign with an edge.
    img.alpha_composite(glow(m_mask, MAGENTA, 26, 1.6))
    shadow = Image.new("RGBA", (SIZE, SIZE), MAGENTA + (0,))
    shadow.putalpha(m_mask)
    step = block // 4
    img.alpha_composite(shadow.crop((0, 0, SIZE - step, SIZE - step)), (step, step))

    # Fill: white at the top fading to cyan at the bottom, one color per row
    # of blocks so it stays pixel-art.
    fill = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    fd = ImageDraw.Draw(fill)
    stops = [WHITE, MAGENTA_PALE, CYAN_SOFT, CYAN]
    for r in range(rows):
        t = r / (rows - 1) * (len(stops) - 1)
        i = min(int(t), len(stops) - 2)
        color = lerp(stops[i], stops[i + 1], t - i)
        y = top + r * block
        fd.rectangle((0, y, SIZE, y + block - 1), fill=color + (255,))
    fill.putalpha(m_mask)
    img.alpha_composite(fill)

    # Faint scanlines over everything.
    lines = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    ld = ImageDraw.Draw(lines)
    for y in range(0, SIZE, 8):
        ld.rectangle((0, y, SIZE, y + 1), fill=(255, 255, 255, 7))
    img.alpha_composite(lines)

    # A couple of sparkles, like the logo's.
    sparks = Image.new("L", (SIZE, SIZE), 0)
    sd = ImageDraw.Draw(sparks)
    for sx, sy, s in ((512, 238, 12), (372, 792, 10), (660, 800, 8)):
        sd.rectangle((sx - s // 2, sy - s * 2, sx + s // 2, sy + s * 2), fill=255)
        sd.rectangle((sx - s * 2, sy - s // 2, sx + s * 2, sy + s // 2), fill=255)
    img.alpha_composite(glow(sparks, CYAN, 6, 1.5))
    spark_layer = Image.new("RGBA", (SIZE, SIZE), WHITE + (0,))
    spark_layer.putalpha(sparks)
    img.alpha_composite(spark_layer)

    return img.convert("RGB")  # no transparency anywhere


def main() -> int:
    root = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
    out_dir = os.path.join(root, "public", "icons")
    os.makedirs(out_dir, exist_ok=True)
    master = draw_master()

    def save(img: Image.Image, path: str) -> None:
        img.save(path, "PNG", optimize=True)
        print(os.path.relpath(path, root), img.size)

    for size in (192, 512):
        resized = master.resize((size, size), Image.LANCZOS)
        save(resized, os.path.join(out_dir, f"icon-{size}.png"))
        # Same art: it already sits inside the maskable safe zone.
        save(resized, os.path.join(out_dir, f"icon-maskable-{size}.png"))
    save(master.resize((180, 180), Image.LANCZOS), os.path.join(root, "public", "apple-touch-icon.png"))
    if "--master" in sys.argv:
        save(master, os.path.join(out_dir, "icon-1024.png"))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
