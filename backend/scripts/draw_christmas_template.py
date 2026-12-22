"""Draws the Festival Greeting tool's Christmas template.

    python backend/scripts/draw_christmas_template.py

Writes backend/api/static/festival_templates/christmas.jpg (1024x1024).
The greeting is drawn over the top or bottom of the picture in gold on a
dark band, so those areas stay deep-coloured rather than pale.
"""

import math
import random
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

SIZE = 1024
SCALE = 2  # drawn at 2x and scaled down, for smooth edges
W = H = SIZE * SCALE
OUT = Path(__file__).resolve().parent.parent / "api" / "static" / "festival_templates" / "christmas.jpg"

rng = random.Random(25)


def s(v: float) -> int:
    """Scale a 1024-space coordinate to the drawing canvas."""
    return int(round(v * SCALE))


def lerp(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))


def gradient(stops):
    """Vertical gradient from (position, colour) stops."""
    img = Image.new("RGB", (W, H))
    draw = ImageDraw.Draw(img)
    for y in range(H):
        p = y / (H - 1)
        for (p0, c0), (p1, c1) in zip(stops, stops[1:]):
            if p0 <= p <= p1:
                draw.line([(0, y), (W, y)], fill=lerp(c0, c1, (p - p0) / (p1 - p0)))
                break
    return img


def glow(base, centre, radius, colour, strength=255, blur=None):
    layer = Image.new("RGBA", base.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    x, y = centre
    d.ellipse([x - radius, y - radius, x + radius, y + radius], fill=colour + (strength,))
    layer = layer.filter(ImageFilter.GaussianBlur(blur or radius * 0.6))
    return Image.alpha_composite(base, layer)


def star_points(cx, cy, r_out, r_in, n=5, rot=-math.pi / 2):
    pts = []
    for i in range(n * 2):
        r = r_out if i % 2 == 0 else r_in
        a = rot + i * math.pi / n
        pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return pts


# ── sky: violet at the top (behind top text), magenta, then warm rose ──
img = gradient([
    (0.00, (34, 8, 78)),
    (0.30, (78, 18, 120)),
    (0.55, (150, 30, 120)),
    (0.78, (214, 60, 110)),
    (1.00, (250, 120, 110)),
]).convert("RGBA")

# Soft aurora ribbons in teal and pink, below the top text area.
aurora = Image.new("RGBA", img.size, (0, 0, 0, 0))
ad = ImageDraw.Draw(aurora)
for colour, y0, amp, alpha in [((40, 220, 200), 300, 40, 90), ((255, 90, 200), 360, 55, 80), ((120, 140, 255), 250, 30, 70)]:
    pts = []
    for x in range(-20, SIZE + 40, 20):
        pts.append((s(x), s(y0 + amp * math.sin(x / 140 + y0))))
    ad.line(pts, fill=colour + (alpha,), width=s(70), joint="curve")
img = Image.alpha_composite(img, aurora.filter(ImageFilter.GaussianBlur(s(40))))

# ── bright bokeh orbs in many colours ──
bokeh = Image.new("RGBA", img.size, (0, 0, 0, 0))
bd = ImageDraw.Draw(bokeh)
palette = [(255, 90, 170), (70, 220, 255), (255, 210, 70), (120, 255, 150), (190, 120, 255), (255, 140, 70)]
for _ in range(70):
    x = rng.uniform(0, SIZE)
    y = rng.uniform(180, 900)
    r = rng.uniform(14, 52)
    c = rng.choice(palette)
    a = rng.randint(70, 150)
    bd.ellipse([s(x - r), s(y - r), s(x + r), s(y + r)], fill=c + (a,), outline=c + (min(255, a + 60),), width=s(2))
img = Image.alpha_composite(img, bokeh.filter(ImageFilter.GaussianBlur(s(3))))

# Warm glow behind the tree.
img = glow(img, (s(512), s(600)), s(330), (255, 170, 90), 150, blur=s(160))

# ── snowy ground with coloured reflections ──
ground = Image.new("RGBA", img.size, (0, 0, 0, 0))
gd = ImageDraw.Draw(ground)
gd.ellipse([s(-300), s(860), s(1324), s(1500)], fill=(244, 238, 255, 255))
gd.ellipse([s(-200), s(880), s(1224), s(1450)], fill=(255, 248, 252, 255))
img = Image.alpha_composite(img, ground.filter(ImageFilter.GaussianBlur(s(2))))
for _ in range(14):
    img = glow(img, (s(rng.uniform(80, 940)), s(rng.uniform(915, 1000))), s(rng.uniform(25, 50)), rng.choice(palette), 70)

# ── the tree ──
tree = Image.new("RGBA", img.size, (0, 0, 0, 0))
td = ImageDraw.Draw(tree)
td.rectangle([s(488), s(840), s(536), s(920)], fill=(120, 60, 30, 255))
tiers = [  # (top y, bottom y, half width at bottom)
    (330, 520, 150),
    (420, 650, 210),
    (530, 780, 270),
    (650, 900, 330),
]
for i, (top, bottom, half) in enumerate(tiers):
    dark = (14, 120 + i * 6, 60)
    light = (40, 190 + i * 6, 90)
    td.polygon([(s(512), s(top)), (s(512 - half), s(bottom)), (s(512 + half), s(bottom))], fill=dark + (255,))
    # Lit right half for a bit of depth.
    td.polygon([(s(512), s(top)), (s(512), s(bottom)), (s(512 + half), s(bottom))], fill=light + (255,))
    # Scalloped lower edge.
    for k in range(-half + 20, half - 10, 40):
        td.ellipse([s(512 + k - 22), s(bottom - 16), s(512 + k + 22), s(bottom + 12)], fill=(light if k > 0 else dark) + (255,))
img = Image.alpha_composite(img, tree)


def tree_half_width(y):
    """Half width of the tree's outline at height y, for placing lights."""
    best = 0
    for top, bottom, half in tiers:
        if top <= y <= bottom:
            best = max(best, half * (y - top) / (bottom - top))
    return best


# Gold tinsel swoops.
tinsel = Image.new("RGBA", img.size, (0, 0, 0, 0))
tdraw = ImageDraw.Draw(tinsel)
for y0, y1 in [(450, 500), (560, 620), (680, 740), (790, 860)]:
    hw0, hw1 = tree_half_width(y0) * 0.92, tree_half_width(y1) * 0.92
    pts = []
    for k in range(0, 41):
        t = k / 40
        x = (512 - hw0) + ((512 + hw1) - (512 - hw0)) * t
        y = y0 + (y1 - y0) * t + 22 * math.sin(math.pi * t)
        pts.append((s(x), s(y)))
    tdraw.line(pts, fill=(255, 214, 90, 255), width=s(7), joint="curve")
img = Image.alpha_composite(img, tinsel)
img = Image.alpha_composite(img, tinsel.filter(ImageFilter.GaussianBlur(s(6))))

# Multicoloured fairy lights and baubles.
light_colours = [(255, 70, 90), (255, 220, 60), (70, 200, 255), (255, 110, 220), (120, 255, 140), (255, 150, 50)]
glows = Image.new("RGBA", img.size, (0, 0, 0, 0))
gl = ImageDraw.Draw(glows)
bulbs = Image.new("RGBA", img.size, (0, 0, 0, 0))
bl = ImageDraw.Draw(bulbs)
for _ in range(110):
    y = rng.uniform(380, 880)
    hw = tree_half_width(y)
    if hw < 20:
        continue
    x = 512 + rng.uniform(-hw + 14, hw - 14)
    c = rng.choice(light_colours)
    gl.ellipse([s(x - 14), s(y - 14), s(x + 14), s(y + 14)], fill=c + (200,))
    bl.ellipse([s(x - 5), s(y - 5), s(x + 5), s(y + 5)], fill=c + (255,))
    bl.ellipse([s(x - 2), s(y - 3), s(x + 1), s(y)], fill=(255, 255, 255, 220))
img = Image.alpha_composite(img, glows.filter(ImageFilter.GaussianBlur(s(8))))
img = Image.alpha_composite(img, bulbs)

baubles = Image.new("RGBA", img.size, (0, 0, 0, 0))
bb = ImageDraw.Draw(baubles)
for _ in range(26):
    y = rng.uniform(440, 870)
    hw = tree_half_width(y)
    if hw < 40:
        continue
    x = 512 + rng.uniform(-hw + 30, hw - 30)
    r = rng.uniform(13, 20)
    c = rng.choice([(230, 30, 70), (40, 120, 255), (255, 190, 30), (170, 60, 230), (255, 90, 160), (30, 200, 190)])
    bb.ellipse([s(x - r), s(y - r), s(x + r), s(y + r)], fill=c + (255,))
    bb.ellipse([s(x - r * 0.55), s(y - r * 0.6), s(x - r * 0.1), s(y - r * 0.15)], fill=(255, 255, 255, 150))
    bb.rectangle([s(x - 4), s(y - r - 6), s(x + 4), s(y - r + 1)], fill=(230, 200, 120, 255))
img = Image.alpha_composite(img, baubles)

# Star on top with a bright halo.
img = glow(img, (s(512), s(318)), s(70), (255, 230, 120), 220)
star = Image.new("RGBA", img.size, (0, 0, 0, 0))
sd = ImageDraw.Draw(star)
sd.polygon([(s(x), s(y)) for x, y in star_points(512, 318, 44, 19)], fill=(255, 214, 60, 255))
sd.polygon([(s(x), s(y)) for x, y in star_points(512, 318, 26, 11)], fill=(255, 248, 200, 255))
img = Image.alpha_composite(img, star)

# ── presents in many colours, and candy canes ──
gifts = Image.new("RGBA", img.size, (0, 0, 0, 0))
gd = ImageDraw.Draw(gifts)
presents = [  # x, width, height, box colour, ribbon colour
    (170, 120, 95, (230, 40, 80), (255, 215, 80)),
    (300, 95, 70, (40, 190, 200), (255, 255, 255)),
    (405, 80, 110, (160, 70, 230), (255, 200, 60)),
    (560, 130, 85, (255, 150, 40), (220, 30, 90)),
    (700, 100, 120, (40, 110, 240), (255, 220, 90)),
    (810, 90, 75, (255, 90, 170), (255, 255, 255)),
]
for x, w, h, box, ribbon in presents:
    bottom = 975
    top = bottom - h
    gd.rectangle([s(x), s(top), s(x + w), s(bottom)], fill=box + (255,))
    gd.rectangle([s(x), s(top), s(x + w), s(top + 14)], fill=tuple(min(255, c + 30) for c in box) + (255,))
    gd.rectangle([s(x + w / 2 - 7), s(top), s(x + w / 2 + 7), s(bottom)], fill=ribbon + (255,))
    gd.rectangle([s(x), s(top + h / 2 - 6), s(x + w), s(top + h / 2 + 6)], fill=ribbon + (255,))
    for side in (-1, 1):
        cx = x + w / 2 + side * 16
        gd.ellipse([s(cx - 16), s(top - 22), s(cx + 16), s(top + 4)], outline=ribbon + (255,), width=s(6))
for cx, flip in [(110, 1), (930, -1)]:
    # A straight stick with a hook at the top, curving inwards (flip).
    hook_cx = cx + flip * 20
    gd.line([(s(cx), s(975)), (s(cx), s(860))], fill=(255, 255, 255, 255), width=s(16))
    gd.arc([s(hook_cx - 20), s(840), s(hook_cx + 20), s(880)], start=180, end=360,
           fill=(255, 255, 255, 255), width=s(16))
    gd.line([(s(hook_cx + flip * 20), s(860)), (s(hook_cx + flip * 20), s(878))],
            fill=(255, 255, 255, 255), width=s(16))
    for y in range(870, 975, 20):
        gd.line([(s(cx - 8), s(y + 7)), (s(cx + 8), s(y - 5))], fill=(225, 30, 60, 255), width=s(7))
    for a in (200, 250, 300, 340):
        r = math.radians(a)
        px, py = hook_cx + 20 * math.cos(r), 860 + 20 * math.sin(r)
        gd.ellipse([s(px - 5), s(py - 5), s(px + 5), s(py + 5)], fill=(225, 30, 60, 255))
img = Image.alpha_composite(img, gifts)

# ── falling snow, mostly white with a few pastel flakes ──
snow = Image.new("RGBA", img.size, (0, 0, 0, 0))
sn = ImageDraw.Draw(snow)
for _ in range(260):
    x, y = rng.uniform(0, SIZE), rng.uniform(0, 940)
    r = rng.choice([1.5, 2, 2.5, 3, 4])
    c = (255, 255, 255) if rng.random() < 0.8 else rng.choice([(255, 200, 240), (200, 240, 255), (255, 245, 190)])
    sn.ellipse([s(x - r), s(y - r), s(x + r), s(y + r)], fill=c + (rng.randint(170, 255),))
img = Image.alpha_composite(img, snow)

final = img.convert("RGB").resize((SIZE, SIZE), Image.LANCZOS)
final.save(OUT, "JPEG", quality=88, optimize=True, progressive=True)
print(f"wrote {OUT} ({OUT.stat().st_size // 1024} KB)")
