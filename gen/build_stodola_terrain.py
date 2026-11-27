"""BITWA O STODOŁĘ terrain and object sprites -> docs/img/stodola_tiles.png + docs/img/stodola_objects.png (+ .json).
Sources (GPT Image, gpt-image-2 via PPQ, 2026-10-18, drawn with the vehicle sheet as style reference):
  gen/stodola/terrain_src.png  seven square tiles in a row: straw bale, field stone, water, water (frame 2), wheat, ice, soil
  gen/stodola/objects_src.png  row 1: barn, ruined barn, potato, explosion; row 2: wheat star, helmet, alarm clock, shovel,
                               dynamite, small combine (power-ups)
Outputs:
  stodola_tiles.png    16 px cells, one row: bale, stone, water0, water1, wheat, ice, soil, potato. A cell is one 8 logical px
                       tile; a damaged straw tile draws only the quarters of the bale that are still standing (the ROM
                       brick quadrant mask), so bales crumble like the original bricks.
  stodola_objects.png  32 px cells (16 logical px), one row: barn, barn_dead, explosion, star, helmet, clock, shovel,
                       grenade, life.
Usage: python gen/build_stodola_terrain.py [terrain_src objects_src]"""
import json, os, sys
import numpy as np
from PIL import Image
from scipy import ndimage

HERE = os.path.dirname(os.path.abspath(__file__))
IMG = os.path.join(HERE, '..', 'docs', 'img')
TERRAIN = ['bale', 'stone', 'water0', 'water1', 'wheat', 'ice', 'soil']
TILE_ROW = TERRAIN + ['potato']
OBJ_ROW = ['barn', 'barn_dead', 'explosion', 'star', 'helmet', 'clock', 'shovel', 'grenade', 'life']


def key_out(path):
    a = np.array(Image.open(path).convert('RGBA')).astype(int)
    r, g, b = a[:, :, 0], a[:, :, 1], a[:, :, 2]
    mag = (r > 150) & (b > 150) & (g < 120) & (np.abs(r - b) < 80)
    a[mag] = [0, 0, 0, 0]
    return a


def blobs(a, merge=6, min_area=400):
    """Connected objects (dilated so debris and smoke stay with their object), sorted in reading order."""
    fg = a[:, :, 3] > 0
    lab, n = ndimage.label(ndimage.binary_dilation(fg, iterations=merge))
    # loose debris (explosion chunks, smoke puffs) joins the nearest large object
    sizes = ndimage.sum(fg, lab, range(1, n + 1))
    big = [i + 1 for i, s in enumerate(sizes) if s >= max(min_area, 0.12 * np.median(sorted(sizes)[-10:]))]
    if len(big) < n:
        cent = {i: np.array(ndimage.center_of_mass(fg, lab, i)) for i in range(1, n + 1)}
        for i in range(1, n + 1):
            if i not in big and sizes[i - 1] > 0:
                j = min(big, key=lambda b: np.linalg.norm(cent[b] - cent[i]))
                lab[lab == i] = j
    out = []
    for i, sl in enumerate(ndimage.find_objects(lab), 1):
        if sl is None:
            continue
        m = (lab[sl] == i) & fg[sl]
        if m.sum() < min_area:
            continue
        sub = a[sl].copy()
        sub[~m] = [0, 0, 0, 0]
        out.append((sl[0].start, sl[1].start, sub))
    rows_y = sorted(out, key=lambda o: o[0])
    # group into rows by vertical centre, then left to right
    groups, cur = [], []
    for o in rows_y:
        if cur and o[0] > cur[0][0] + cur[0][2].shape[0] * 0.6:
            groups.append(cur); cur = []
        cur.append(o)
    if cur:
        groups.append(cur)
    return [Image.fromarray(o[2].astype('uint8'), 'RGBA') for g in groups for o in sorted(g, key=lambda o: o[1])]


def fit(im, n, margin=0, colors=24, alpha_cut=110):
    w, h = im.size
    k = (n - 2 * margin) / max(w, h)
    t = im.resize((max(1, round(w * k)), max(1, round(h * k))), Image.BOX)
    arr = np.array(t)
    arr[:, :, 3] = np.where(arr[:, :, 3] >= alpha_cut, 255, 0)
    t = Image.fromarray(arr, 'RGBA')
    cell = Image.new('RGBA', (n, n), (0, 0, 0, 0))
    cell.paste(t, ((n - t.width) // 2, (n - t.height) // 2), t)
    q = np.array(cell.convert('RGB').quantize(colors=colors, method=Image.Quantize.MEDIANCUT).convert('RGBA'))
    q[:, :, 3] = np.array(cell)[:, :, 3]
    return Image.fromarray(q, 'RGBA')


def make_seamless(a):
    """Classic offset blend: mix the tile with itself shifted by half, weighted towards the shifted copy near the edges.
    The shifted copy is continuous across tile borders, so repeated tiles show no seams."""
    h, w = a.shape[:2]
    sh = np.roll(np.roll(a, h // 2, 0), w // 2, 1)
    yy = 1 - np.abs(np.linspace(-1, 1, h))[:, None]
    xx = 1 - np.abs(np.linspace(-1, 1, w))[None, :]
    m = np.clip(np.minimum(yy, xx) * 2.2, 0, 1)[:, :, None]
    return a * m + sh * (1 - m)


def soften(c, keep):
    """Pull every pixel towards the tile's mean colour (keep = fraction of the original contrast)."""
    arr = np.array(c).astype(float); mean = arr[:, :, :3].reshape(-1, 3).mean(0)
    arr[:, :, :3] = (mean + (arr[:, :, :3] - mean) * keep).clip(0, 255)
    return Image.fromarray(arr.astype('uint8'), 'RGBA')


def bale_edges(c):
    """Give the straw bale a 1 px dark rim (bottom/right) and a light rim (top/left) so neighbouring bales read apart."""
    a = np.array(c).astype(int)
    dark, light = np.array([46, 38, 70]), np.array([255, 236, 150])
    a[-1, :, :3] = dark; a[:, -1, :3] = dark
    a[0, :-1, :3] = (a[0, :-1, :3] + light) // 2; a[:-1, 0, :3] = (a[:-1, 0, :3] + light) // 2
    a[-2, 1:-1, :3] = a[-2, 1:-1, :3] * 3 // 4; a[1:-1, -2, :3] = a[1:-1, -2, :3] * 3 // 4
    return Image.fromarray(a.clip(0, 255).astype('uint8'), 'RGBA')


def texture(im, n=16, colors=12, extra=0.03, seamless=False):
    """Seamless texture tile: strip the painted frame (dark edge rows/cols), crop a centred square, fill the cell edge to edge."""
    a = np.array(im).astype(int)
    a = a[(a[:, :, 3] > 0).any(1)][:, (a[:, :, 3] > 0).any(0)]
    lum = a[:, :, :3].sum(2) * (a[:, :, 3] > 0)
    ref = np.median(lum[lum > 0])
    t, b, l, r = 0, lum.shape[0], 0, lum.shape[1]
    while b - t > 8 and lum[t, l:r].mean() < 0.75 * ref: t += 1
    while b - t > 8 and lum[b - 1, l:r].mean() < 0.75 * ref: b -= 1
    while r - l > 8 and lum[t:b, l].mean() < 0.75 * ref: l += 1
    while r - l > 8 and lum[t:b, r - 1].mean() < 0.75 * ref: r -= 1
    side = min(b - t, r - l); cut = round(side * extra); side -= 2 * cut
    y0, x0 = t + (b - t - side) // 2, l + (r - l - side) // 2
    sq = a[y0:y0 + side, x0:x0 + side, :3].astype(float)
    if seamless:
        sq = make_seamless(sq)
    sq = Image.fromarray(sq.clip(0, 255).astype('uint8'), 'RGB').resize((n, n), Image.BOX)
    return sq.quantize(colors=colors, method=Image.Quantize.MEDIANCUT).convert('RGBA')


def build(terrain_src, objects_src, out_dir=IMG):
    tiles = blobs(key_out(terrain_src), merge=2, min_area=5000)
    assert len(tiles) == len(TERRAIN), f'terrain: expected {len(TERRAIN)} tiles, found {len(tiles)}'
    objs = blobs(key_out(objects_src))
    assert len(objs) == 10, f'objects: expected 10, found {len(objs)} {[o.size for o in objs]}'
    barn, barn_dead, potato, boom, *pu = objs
    cells = []
    for name, im in zip(TERRAIN, tiles):
        if name == 'bale':     # one bale per tile with its own rim, so a wall reads as stacked bales
            cells.append(bale_edges(texture(im, colors=24, extra=0)))
        elif name == 'stone':
            cells.append(texture(im, colors=24, extra=0))
        else:
            c = texture(im, seamless=True)
            if name == 'ice':      # cracks were tile-sized plates: keep a hint of them only
                c = soften(c, 0.45)
            if name == 'wheat':   # darkest ground between the stalks becomes a gap, so a hidden machine shows through a little
                arr = np.array(c); lum = arr[:, :, :3].astype(int).sum(2)
                arr[:, :, 3] = np.where(lum < np.percentile(lum, 18), 0, 255); c = Image.fromarray(arr, 'RGBA')
            if name == 'soil':    # arena floor: flatten the furrows to a quiet dark ground so machines and bales stand out
                arr = np.array(soften(c, 0.3)).astype(float); arr[:, :, :3] *= 0.8; c = Image.fromarray(arr.astype('uint8'), 'RGBA')
            cells.append(c)
    cells.append(fit(potato, 16, margin=4, colors=8))
    sheet = Image.new('RGBA', (16 * len(cells), 16), (0, 0, 0, 0))
    for i, c in enumerate(cells):
        sheet.paste(c, (i * 16, 0))
    sheet.save(os.path.join(out_dir, 'stodola_tiles.png'), optimize=True)
    ocells = [fit(barn, 32), fit(barn_dead, 32), fit(boom, 32)] + [fit(p, 32, margin=2) for p in pu]
    osheet = Image.new('RGBA', (32 * len(ocells), 32), (0, 0, 0, 0))
    for i, c in enumerate(ocells):
        osheet.paste(c, (i * 32, 0))
    osheet.save(os.path.join(out_dir, 'stodola_objects.png'), optimize=True)
    with open(os.path.join(out_dir, 'stodola_tiles.json'), 'w', encoding='utf-8') as f:
        json.dump({'tiles': {'cell': 16, 'row': TILE_ROW}, 'objects': {'cell': 32, 'row': OBJ_ROW},
                   'source': 'gen/stodola/terrain_src.png + objects_src.png (GPT Image, 2026-10-18)'}, f, indent=1)
    return sheet, osheet


if __name__ == '__main__':
    src = sys.argv[1:3] if len(sys.argv) >= 3 else [os.path.join(HERE, 'stodola', 'terrain_src.png'), os.path.join(HERE, 'stodola', 'objects_src.png')]
    out = sys.argv[3] if len(sys.argv) > 3 else IMG
    s, o = build(*src, out_dir=out)
    print('wrote', os.path.normpath(out), s.size, o.size)
