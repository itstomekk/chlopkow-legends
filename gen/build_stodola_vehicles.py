"""BITWA O STODOŁĘ vehicle sprites -> docs/img/stodola_vehicles.png (+ .json).
Source: gen/stodola/vehicles_src.png, GPT Image (gpt-image-2 via PPQ, 2026-10-18), Tomek picked variant 2 ("game style"),
redrawn once for equal footprints and a readable sprayer. Six top-down machines facing up on flat magenta:
player combine yellow, player combine green, Ursus tractor (basic), mower (fast), sprayer (power), armoured combine (armor).
Output: 32x32 cells, columns = frame * 4 + direction in STODOLA_CORE.DIR order (UP, LEFT, DOWN, RIGHT; 90-degree
rotations are lossless); frame 1 has the tread pixels rolled (tread_frame) so tracks and tyres animate,
rows = vehicles. Drawn at 16 logical px in game, so the art has twice the resolution of the NES tanks.
Usage: python gen/build_stodola_vehicles.py"""
import json, os
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, 'stodola', 'vehicles_src.png')
OUT = os.path.join(HERE, '..', 'docs', 'img', 'stodola_vehicles.png')
ROWS = ['p0', 'p1', 'basic', 'fast', 'power', 'armor']
N = 32


def cut(path):
    a = np.array(Image.open(path).convert('RGBA')).astype(int)
    mag = (a[:, :, 0] > 170) & (a[:, :, 1] < 110) & (a[:, :, 2] > 170) & (np.abs(a[:, :, 0] - a[:, :, 2]) < 70)
    a[mag] = [0, 0, 0, 0]
    cols = list((a[:, :, 3] > 0).sum(0) > 2) + [False]
    runs, s = [], None
    for x, v in enumerate(cols):
        if v and s is None:
            s = x
        if not v and s is not None:
            if x - s > 30:
                runs.append((s, x))
            s = None
    out = []
    for s, e in runs:
        sub = a[:, s:e]
        rows = np.where((sub[:, :, 3] > 0).sum(1) > 2)[0]
        out.append(Image.fromarray(sub[rows[0]:rows[-1] + 1].astype('uint8'), 'RGBA'))
    return out


def shrink(im):
    w, h = im.size
    k = (N - 2) / max(w, h)
    t = im.resize((max(1, round(w * k)), max(1, round(h * k))), Image.BOX)
    arr = np.array(t)
    arr[:, :, 3] = np.where(arr[:, :, 3] >= 110, 255, 0)
    t = Image.fromarray(arr, 'RGBA')
    cell = Image.new('RGBA', (N, N), (0, 0, 0, 0))
    cell.paste(t, ((N - t.width) // 2, (N - t.height) // 2), t)
    q = np.array(cell.convert('RGB').quantize(colors=24, method=Image.Quantize.MEDIANCUT).convert('RGBA'))
    q[:, :, 3] = np.array(cell)[:, :, 3]
    return Image.fromarray(q, 'RGBA')


def tread_frame(s, band=8, step=2):
    """Second animation frame: in the outer side bands (where tracks and wheels sit on an up-facing machine), roll the
    colours of each vertical run of dark, unsaturated tread pixels by `step`. The outline and body stay put, so
    alternating the two frames reads as rolling tracks/tyres."""
    a = np.array(s).copy()
    rgb = a[:, :, :3].astype(int)
    lum = rgb.sum(2) / 3
    sat = rgb.max(2) - rgb.min(2)
    tread = (a[:, :, 3] > 0) & (lum < 110) & (sat < 60)
    for x in list(range(band)) + list(range(N - band, N)):
        y = 0
        while y < N:
            if not tread[y, x]:
                y += 1
                continue
            y1 = y
            while y1 < N and tread[y1, x]:
                y1 += 1
            if y1 - y >= 4:
                a[y:y1, x] = np.roll(a[y:y1, x], step, axis=0)
            y = y1
    return Image.fromarray(a, 'RGBA')


def main():
    sp = cut(SRC)
    assert len(sp) == len(ROWS), f'expected {len(ROWS)} vehicles in the source, found {len(sp)}'
    sheet = Image.new('RGBA', (N * 8, N * len(ROWS)), (0, 0, 0, 0))
    for r, im in enumerate(sp):
        s = shrink(im)
        for fr, img in enumerate((s, tread_frame(s))):
            for d in range(4):   # PIL rotates counter-clockwise: UP, LEFT, DOWN, RIGHT
                sheet.paste(img.rotate(90 * d), ((fr * 4 + d) * N, r * N))
    sheet.save(OUT, optimize=True)
    meta = {'cell': N, 'dirs': ['up', 'left', 'down', 'right'], 'frames': 2, 'columns': 'frame * 4 + dir', 'rows': ROWS,
            'source': 'gen/stodola/vehicles_src.png (GPT Image, 2026-10-18)'}
    with open(OUT[:-4] + '.json', 'w', encoding='utf-8') as f:
        json.dump(meta, f, indent=1)
    print('wrote', os.path.normpath(OUT), sheet.size)


if __name__ == '__main__':
    main()
