"""Draws the tile faces for the Blender menu scenes: a colour image (transparent where bare) and a height image
(white = surface, dark = engraved) per tile. Usage: py art/menu/faces.py <output folder>"""
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter, ImageFont

OUT = Path(sys.argv[1])
OUT.mkdir(parents=True, exist_ok=True)
S = 2                      # drawn at twice the size, then reduced, for clean edges
W, H = 520 * S, 700 * S
RED, GREEN, BLUE, BLACK, ORANGE = (158, 22, 26), (18, 92, 52), (24, 52, 118), (24, 24, 26), (190, 74, 14)
KAI = 'C:/Windows/Fonts/simkai.ttf'


def save(name, img):
    a = img.getchannel('A')
    # Engraved with a slightly rounded edge, like a cutter leaves.
    h = Image.eval(a, lambda v: 255 - v).filter(ImageFilter.GaussianBlur(3.2 * S))
    img.resize((W // S, H // S), Image.LANCZOS).save(OUT / f'{name}.png')
    h.resize((W // S, H // S), Image.LANCZOS).save(OUT / f'{name}_h.png')


def blank():
    img = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    return img, ImageDraw.Draw(img)


def text(d, s, colour, size, cy, heavy=7):
    f = ImageFont.truetype(KAI, size * S)
    d.text((W / 2, cy * S), s, font=f, fill=colour, anchor='mm', stroke_width=heavy * S, stroke_fill=colour)


def dot(d, x, y, r, colour, centre=None):
    x, y, r = x * S, y * S, r * S
    ring = lambda k, c: d.ellipse((x - r * k, y - r * k, x + r * k, y + r * k), fill=c)
    ring(1, colour)
    ring(0.76, (0, 0, 0, 0))
    ring(0.60, colour)
    ring(0.36, (0, 0, 0, 0))
    ring(0.20, centre or colour)


DOTS = {
    2: (92, [(260, 190, GREEN), (260, 510, BLUE)]),
    3: (84, [(130, 140, BLUE), (260, 350, RED), (390, 560, GREEN)]),
    4: (84, [(150, 190, BLUE), (370, 190, GREEN), (150, 510, GREEN), (370, 510, BLUE)]),
    5: (78, [(130, 150, BLUE), (390, 150, GREEN), (260, 350, RED), (130, 550, GREEN), (390, 550, BLUE)]),
    6: (74, [(160, 130, GREEN), (360, 130, GREEN), (160, 390, RED), (360, 390, RED), (160, 570, RED), (360, 570, RED)]),
    7: (66, [(110, 100, GREEN), (260, 165, GREEN), (410, 230, GREEN), (160, 420, RED), (360, 420, RED), (160, 580, RED), (360, 580, RED)]),
    8: (66, [(x, y, BLUE) for y in (105, 268, 431, 594) for x in (165, 355)]),
    9: (66, [(x, y, c) for y, c in ((130, GREEN), (350, RED), (570, BLUE)) for x in (100, 260, 420)]),
}
for n, (r, pips) in DOTS.items():
    img, d = blank()
    for x, y, c in pips:
        dot(d, x, y, r, c)
    save(f'd{n}', img)

img, d = blank()
dot(d, 260, 350, 190, GREEN, RED)
import math
for i in range(12):
    a = i * math.pi / 6
    x, y = (260 + 92 * math.cos(a)) * S, (350 + 92 * math.sin(a)) * S
    d.ellipse((x - 13 * S, y - 13 * S, x + 13 * S, y + 13 * S), fill=(0, 0, 0, 0))
save('d1', img)

for name, ch, colour in (('E', '東', BLACK), ('S', '南', BLACK), ('W', '西', BLACK), ('N', '北', BLACK),
                         ('Rd', '中', RED), ('Gd', '發', GREEN), ('J', '飛', ORANGE)):
    img, d = blank()
    text(d, ch, colour, 440, 350)
    save(name, img)

img, d = blank()  # the white dragon: a blue frame
d.rounded_rectangle((70 * S, 80 * S, 450 * S, 620 * S), 40 * S, outline=BLUE, width=26 * S)
d.rounded_rectangle((116 * S, 126 * S, 404 * S, 574 * S), 24 * S, outline=BLUE, width=9 * S)
save('Wd', img)
# Chess Mahjong: the character inside a ring, like a real chess piece, in the set's four colours (white is inked black).
GOLD = (176, 118, 8)
for name, ch, colour in (('cG', '將', RED), ('cA', '士', GOLD), ('cE', '象', GOLD), ('cC', '車', GREEN), ('cH', '馬', BLACK),
                         ('cP', '包', RED), ('cS', '卒', GREEN)):
    img, d = blank()
    d.ellipse((30 * S, 120 * S, 490 * S, 580 * S), outline=colour, width=20 * S)
    d.ellipse((62 * S, 152 * S, 458 * S, 548 * S), outline=colour, width=6 * S)
    text(d, ch, colour, 290, 350, 6)
    save(name, img)
print('faces:', len(list(OUT.glob('*_h.png'))))
