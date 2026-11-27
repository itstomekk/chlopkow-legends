"""Build the intro-falcon sprites for the boot splash.

Inputs
  gen/brand/intro-bird-source.png        GPT Image sheet, 4 flight frames (wings up/level/down/level), magenta key
  gen/brand/intro-bird-perch-source.png  GPT Image sheet, 3 perched frames (calm / head up / ruffle), magenta key
  docs/img/boot-logo.png                 the LEGENDS boot logo with its painted falcon (gen/brand/build_boot_logo.py)

Outputs (docs/img/)
  (boot-logo.png keeps its painted falcon: docs/js/intro-bird.js covers it with black when the flight starts)
  intro-bird-takeoff.png    the painted falcon itself, cut out pixel-exact, used as take-off/landing pose
  intro-bird-fly.png        4 flight frames in a row, aligned on the beak tip
  intro-bird-perch.png      3 perched frames in a row, aligned on the feet
  intro-bird.json           frame sizes, content boxes and anchors (docs/js/intro-bird.js mirrors these)

    python gen/brand/build_intro_bird.py
"""
import json
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = Path(__file__).resolve().parents[2]
BRAND = ROOT / 'gen' / 'brand'
IMG = ROOT / 'docs' / 'img'
COLOURS = 32


def key_magenta(rgb):
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    return ~(((r - g) > 55) & ((b - g) > 55))      # incl. anti-aliased magenta edge


def split_frames(fg, count):
    cols = fg.sum(0) > 3
    segs, start = [], None
    for x, on in enumerate(cols):
        if on and start is None:
            start = x
        if not on and start is not None:
            segs.append((start, x))
            start = None
    if start is not None:
        segs.append((start, len(cols)))
    segs = [s for s in segs if s[1] - s[0] > 60]
    assert len(segs) == count, segs
    return segs


def downscale(cell, scale):
    """Box-filter colour over opaque pixels only, hard alpha."""
    h, w = cell.shape[0] // scale, cell.shape[1] // scale
    a = np.array(Image.fromarray(cell[..., 3]).resize((w, h), Image.BOX)).astype(float)
    col = np.where(cell[..., 3:] > 0, cell[..., :3], 0).astype(np.uint8)
    small = np.array(Image.fromarray(col).resize((w, h), Image.BOX)).astype(float)
    small = np.clip(small / np.maximum(a[..., None] / 255, 1e-3), 0, 255)
    return np.dstack([small.astype(np.uint8), ((a > 110) * 255).astype(np.uint8)])


def build_strip(src, count, scale, anchor_kind):
    rgb = np.array(Image.open(src).convert('RGB')).astype(int)
    fg = key_magenta(rgb)
    segs = split_frames(fg, count)
    anchors, boxes = [], []
    for s, e in segs:
        ys, xs = np.nonzero(fg[:, s:e])
        boxes.append((s + xs.min(), ys.min(), s + xs.max(), ys.max()))
        if anchor_kind == 'beak':                      # right-most pixel = beak tip
            tip = xs.max()
            anchors.append((s + tip, int(np.median(ys[xs >= tip - 2]))))
        else:                                          # feet: lowest yellow (talon) pixels; the tail tip is as low
            sub = rgb[:, s:e]
            yellow = fg[:, s:e] & (sub[..., 0] > 170) & (sub[..., 1] > 110) & (sub[..., 2] < 110)
            fy, fx = np.nonzero(yellow)
            bottom = fy.max()
            anchors.append((s + int(np.median(fx[fy >= bottom - 6])), int(ys.max())))
    left = max(ax - b[0] for b, (ax, _) in zip(boxes, anchors))
    right = max(b[2] - ax for b, (ax, _) in zip(boxes, anchors))
    up = max(ay - b[1] for b, (_, ay) in zip(boxes, anchors))
    down = max(b[3] - ay for b, (_, ay) in zip(boxes, anchors))
    pad = scale * 2
    cw, ch = left + right + pad * 2, up + down + pad * 2
    cw += (-cw) % scale
    ch += (-ch) % scale
    cells = []
    for (s, e), (ax, ay) in zip(segs, anchors):
        own = np.zeros_like(fg)
        own[:, s:e] = fg[:, s:e]                       # only this frame's pixels
        rgba = np.dstack([rgb, own * 255]).astype(np.uint8)
        cell = np.zeros((ch, cw, 4), np.uint8)
        x0, y0 = ax - left - pad, ay - up - pad
        sx0, sy0 = max(0, x0), max(0, y0)
        sx1, sy1 = min(rgba.shape[1], x0 + cw), min(rgba.shape[0], y0 + ch)
        cell[sy0 - y0:sy1 - y0, sx0 - x0:sx1 - x0] = rgba[sy0:sy1, sx0:sx1]
        cells.append(downscale(cell, scale))
    fw, fh = int(cw // scale), int(ch // scale)
    sheet = np.zeros((fh, fw * count, 4), np.uint8)
    for i, c in enumerate(cells):
        sheet[:, i * fw:(i + 1) * fw] = c
    union = (sheet[..., 3] > 0).reshape(fh, count, fw).any(1)
    ys, xs = np.nonzero(union)
    meta = {'frames': count, 'w': fw, 'h': fh,
            'box': [int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1],
            'anchor': [int((left + pad) // scale), int((up + pad) // scale)]}
    return sheet, meta


def save_rgba(arr, path):
    img = Image.fromarray(arr, 'RGBA')
    q = img.convert('RGB').quantize(COLOURS, method=Image.Quantize.MEDIANCUT).convert('RGB')
    out = np.dstack([np.array(q), arr[..., 3]])
    out[out[..., 3] == 0, :3] = 0
    Image.fromarray(out, 'RGBA').save(path, optimize=True)


def split_logo():
    logo = Image.open(IMG / 'boot-logo.png')
    rgba = np.array(logo.convert('RGBA'))
    lab, n = ndimage.label(rgba[..., 3] > 0)
    sizes = ndimage.sum(np.ones_like(lab), lab, range(1, n + 1))
    main = int(np.argmax(sizes)) + 1                   # the island + plank
    falcon = np.zeros(lab.shape, bool)
    for i, sl in enumerate(ndimage.find_objects(lab), start=1):
        if i == main:
            continue
        if sl[0].stop <= 150 and sl[1].stop <= 160:    # the painted falcon and its stray pixels, top-left
            falcon |= lab == i
    ys, xs = np.nonzero(falcon)
    box = [int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1]
    assert box[2] < 170 and box[3] < 160 and falcon.sum() > 5000, box
    take = rgba[box[1]:box[3], box[0]:box[2]].copy()
    take[~falcon[box[1]:box[3], box[0]:box[2]]] = 0
    Image.fromarray(take, 'RGBA').save(IMG / 'intro-bird-takeoff.png', optimize=True)
    # The black cover over the painted falcon must not hide any other logo art.
    main_art = lab == main
    assert not main_art[:box[3] + 4, :box[2] + 4].any(), 'logo art inside the falcon cover'
    return {'logo': list(logo.size), 'box': box}


def main():
    fly, fly_meta = build_strip(BRAND / 'intro-bird-source.png', 4, 5, 'beak')
    perch, perch_meta = build_strip(BRAND / 'intro-bird-perch-source.png', 3, 6, 'feet')
    save_rgba(fly, IMG / 'intro-bird-fly.png')
    save_rgba(perch, IMG / 'intro-bird-perch.png')
    takeoff = split_logo()
    meta = {'fly': fly_meta, 'perch': perch_meta, 'takeoff': takeoff,
            'note': 'fly: wings up, level, down, level (beak-aligned); perch: calm, head up, ruffle (feet-aligned)'}
    (IMG / 'intro-bird.json').write_text(json.dumps(meta, indent=2) + '\n')
    print(json.dumps(meta))


if __name__ == '__main__':
    main()
