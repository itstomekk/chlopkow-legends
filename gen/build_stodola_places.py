"""Surroundings of the eight BITWA O STODOLE fields: real pieces of the village map, so each stage is played where its name says.
Reads docs/map.json, map_ground.png and map_objects.png; writes docs/img/stodola_places/<stage id>.webp (960x540, the board size).
The named landmark stands in the free lower right part of the screen, next to the field.      python gen/build_stodola_places.py"""
import json, os
from PIL import Image, ImageEnhance
Image.MAX_IMAGE_PIXELS = None
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); IMG = os.path.join(ROOT, 'docs', 'img'); OUT = os.path.join(IMG, 'stodola_places'); os.makedirs(OUT, exist_ok=True)
M = json.load(open(os.path.join(ROOT, 'docs', 'map.json'), encoding='utf-8')); L = {q['key']: (q['x'], q['y']) for q in M['landmarks']}; P = {}
for q in M['pois']: P.setdefault(q['key'], (q['x'], q['y']))
# stage id -> the landmark's place on the map (world px) and where it lands on the board
SPOT = (806, 428)
PLACES = {'zastodola': (L['jazz'], SPOT), 'staw': ((4500, 4000), SPOT), 'melioranka': (P['river'], SPOT), 'sad': ((3810, 4960), SPOT), 'ulica': (P['shop'], SPOT), 'cmentarz': (P['cemetery'], SPOT), 'boisko': (L['football_pitch'], SPOT), 'wapnica': (L['wapnica'], SPOT)}
if __name__ == '__main__':
    g, o = (Image.open(os.path.join(IMG, f)).convert('RGBA') for f in ('map_ground.png', 'map_objects.png')); total = 0
    for n, ((x, y), (bx, by)) in PLACES.items():
        x0, y0 = max(0, min(M['w'] - 960, x - bx)), max(0, min(M['h'] - 540, y - by)); box = (x0, y0, x0 + 960, y0 + 540); im = g.crop(box); im.alpha_composite(o.crop(box)); im = im.convert('RGB')
        im = ImageEnhance.Brightness(im).enhance(.86); p = os.path.join(OUT, n + '.webp'); im.save(p, quality=84, method=6); total += os.path.getsize(p)
    print(len(PLACES), 'places', total // 1024, 'KB')
