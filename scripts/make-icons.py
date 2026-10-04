#!/usr/bin/env python3
"""Generates the native launcher icons from the PWA lamp icon (prakash-diya-512.png), adding a ring so the
native app is distinguishable from the web app. Release = teal ring, debug = amber ring.
Output: adaptive foreground PNGs (+ legacy square/round) for each density. Re-run to regenerate."""
import os
from PIL import Image, ImageDraw
root = os.path.join(os.path.dirname(__file__), '..')
res = os.path.join(root, 'android/app/src')
BG = (18, 22, 21, 255)                     # #121615, the app's background
lamp = Image.open(os.path.join(root, 'prakash-diya-512.png')).convert('RGBA')
# crop the lamp (flame + bowl) out of the dark square so it can sit inside a ring
lamp_c = lamp.crop((130, 120, 382, 372))
# fade the square tile into a soft circle so only the lamp and its glow remain over the ring
from PIL import ImageChops
_m = Image.new('L', lamp_c.size, 0); _d = ImageDraw.Draw(_m)
_R = lamp_c.size[0] / 2
for _i in range(int(_R), 0, -1):
    _a = 255 if _i <= _R * 0.62 else int(255 * max(0.0, (_R - _i) / (_R * 0.38)))
    _d.ellipse([_R - _i, _R - _i, _R + _i, _R + _i], fill=_a)
lamp_c.putalpha(ImageChops.multiply(lamp_c.getchannel('A'), _m))

def master(ring, size=1024, adaptive=True):
    """size px canvas; adaptive keeps content inside the central 66% safe zone."""
    im = Image.new('RGBA', (size, size), (0, 0, 0, 0) if adaptive else BG)
    d = ImageDraw.Draw(im)
    c = size / 2
    r = size * (0.27 if adaptive else 0.36)       # ring radius
    w = size * (0.028 if adaptive else 0.034)
    d.ellipse([c - r, c - r, c + r, c + r], outline=ring, width=int(w))
    s = int(r * 1.45)
    l = lamp_c.resize((s, s), Image.LANCZOS)
    im.alpha_composite(l, (int(c - s / 2), int(c - s / 2 + r * 0.02)))
    return im

def write(variant_dir, ring, bgcolor):
    fg_sizes = {'mdpi': 108, 'hdpi': 162, 'xhdpi': 216, 'xxhdpi': 324, 'xxxhdpi': 432}
    lg_sizes = {'mdpi': 48, 'hdpi': 72, 'xhdpi': 96, 'xxhdpi': 144, 'xxxhdpi': 192}
    fg, sq = master(ring, adaptive=True), master(ring, adaptive=False)
    for dens in fg_sizes:
        out = os.path.join(res, variant_dir, 'res', f'mipmap-{dens}'); os.makedirs(out, exist_ok=True)
        fg.resize((fg_sizes[dens],) * 2, Image.LANCZOS).save(os.path.join(out, 'ic_launcher_foreground.png'))
        s = lg_sizes[dens]; legacy = sq.resize((s, s), Image.LANCZOS)
        rounded = Image.new('RGBA', (s, s), (0, 0, 0, 0)); m = Image.new('L', (s, s), 0); ImageDraw.Draw(m).ellipse([0, 0, s - 1, s - 1], fill=255); rounded.paste(legacy, (0, 0), m)
        sqm = Image.new('L', (s, s), 0); ImageDraw.Draw(sqm).rounded_rectangle([0, 0, s - 1, s - 1], radius=int(s * 0.18), fill=255); sq2 = Image.new('RGBA', (s, s), (0, 0, 0, 0)); sq2.paste(legacy, (0, 0), sqm)
        sq2.save(os.path.join(out, 'ic_launcher.png')); rounded.save(os.path.join(out, 'ic_launcher_round.png'))
    vals = os.path.join(res, variant_dir, 'res', 'values'); os.makedirs(vals, exist_ok=True)
    open(os.path.join(vals, 'ic_launcher_background.xml'), 'w').write(f'<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">{bgcolor}</color>\n</resources>\n')

write('main', (115, 168, 154, 255), '#121615')        # release: teal ring (#73a89a, as in icon.svg)
write('debug', (240, 160, 40, 255), '#121615')        # debug: amber ring
# debug app name
os.makedirs(os.path.join(res, 'debug/res/values'), exist_ok=True)
open(os.path.join(res, 'debug/res/values/strings.xml'), 'w').write('<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <string name="app_name">Prakash Debug</string>\n    <string name="title_activity_main">Prakash Debug</string>\n</resources>\n')
print('icons written')
