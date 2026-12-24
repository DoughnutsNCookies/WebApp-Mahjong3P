"""Turns the rendered layers into the web files: py art/menu/pack.py <render folder>
Trims each layer to what's in it, saves WebP into public/menu, and writes src/ui/menu-layers.json (where each piece
sits, as fractions of the picture, and the row of the picture where it stands on the felt)."""
import hashlib
import json
import sys
from pathlib import Path
from PIL import Image

SRC, ROOT = Path(sys.argv[1]), Path(__file__).parents[2]
OUT = ROOT / 'public' / 'menu'
OUT.mkdir(parents=True, exist_ok=True)
for old in OUT.glob('*.webp'):
    old.unlink()
ORDER = ['lights1', 'lights2', 'felt', 'wall', 'thrown', 'back', 'main', 'front']  # far to near
scenes, total = {}, {}
for shape in ('wide', 'tall'):
    info = json.loads((SRC / f'{shape}.json').read_text())
    W, H = info['width'], info['height']
    for mode in ('night', 'day'):
        for game in ('dots', 'chess'):
            key, layers = f'{shape}-{mode}-{game}', []
            for name in ORDER:
                f = SRC / f'{shape}-{mode}-{name}.png'
                if not f.exists():
                    f = SRC / f'{shape}-{mode}-{game}-{name}.png'
                img = Image.open(f)
                light = name.startswith('lights')
                if light:
                    # Only what shows above the horizon (plus a margin for movement); it is soft, so half size is plenty.
                    img = img.convert('RGB').crop((0, 0, W, round(H * min(1, info['horizon'] + 0.12))))
                    box, img = (0, 0, img.width, img.height), img.resize((img.width // 2, img.height // 2), Image.LANCZOS)
                else:
                    img = img.convert('RGBA')
                    box = img.getchannel('A').point(lambda a: 255 if a > 2 else 0).getbbox()
                    img = img.crop(box)
                tmp = OUT / 'tmp.webp'
                img.save(tmp, 'WEBP', quality=84, alpha_quality=92, method=6)
                file = f"{f.stem}-{hashlib.sha1(tmp.read_bytes()).hexdigest()[:8]}.webp"
                tmp.replace(OUT / file)
                total.setdefault(key, 0)
                total[key] += (OUT / file).stat().st_size
                l, t, r, b = box
                layers.append({'name': name, 'file': file, 'foot': round(info['layers'][name], 5),
                               'box': [round(v, 5) for v in (l / W, t / H, (r - l) / W, (b - t) / H)]})
            scenes[key] = layers
    scenes[shape] = {'aspect': W / H, 'horizon': round(info['horizon'], 5)}
data = {'shapes': {s: scenes.pop(s) for s in ('wide', 'tall')}, 'scenes': scenes}
(ROOT / 'src' / 'ui' / 'menu-layers.json').write_text(json.dumps(data, indent=1) + '\n')
for k, v in total.items():
    print(f'{k}: {v / 1024:.0f} KB')
