"""Offline winter-zone generator for the user-drawn custom zone "zima".

Reads the raw selection gen/winter-zone/selection-original.json (a byte-exact copy of the
user's edits.json; copied once from the OneDrive original, never rewritten), then writes:

  gen/winter-zone/selection-smoothed.json   same schema, poly replaced by the rounded boundary
  docs/data/winter-zone.json                runtime contract (geometry, mask, assets, test points, metrics)
  docs/img/winter_zone_mask.png             grayscale quarter-size zone intensity (0 outside, 255 full winter)
  docs/img/map_ground_winter.png            optional alternate ground layer (RGB, same size as the source)
  docs/img/map_objects_winter.png           optional alternate objects layer (RGBA, alpha == source alpha)

Rules kept here (see docs/data/winter-zone.json "rules"):
  * source lat/lon are never normalised or clamped (the polygon legitimately leaves the map);
  * corners are rounded locally (tangent <= 60 px and <= 20 % of each incident edge), long
    straight edges stay exactly where the user drew them;
  * the soft feather lives INSIDE rounded-polygon AND original-polygon (60..100 px, irregular);
  * pixels outside the zone are byte-identical to the source layers; collisions, map.json,
    object positions and alpha are never touched;
  * everything is deterministic (integer hashes, no RNG state), chunked, numpy + Pillow (+ scipy EDT).

Usage: C:/Python314/python.exe gen/build_winter_zone.py [--out-root DIR] [--source FILE] [--geometry-only]
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import shutil
import time
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

Image.MAX_IMAGE_PIXELS = None

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_SOURCE = Path('C:/Users/Lenovo/OneDrive/---temporary---/edits.json')
ZONE_ID = 'zima'
VERSION = 1

RADIUS_PX = 60.0            # nominal corner tangent length
MAX_EDGE_FRACTION = 0.20    # a corner may consume at most 20 % of each incident edge
FEATHER_MIN_PX = 60.0
FEATHER_MAX_PX = 100.0
MASK_DIV = 4                # mask is ceil(w/4) x ceil(h/4)
PAD = 160                   # padding (art px) so the zone boundary outside the map is real, not the map edge
CHUNK = 256


# ------------------------------------------------------------------ geometry
class MapGeo:
    def __init__(self, map_json: dict):
        self.w, self.h, self.scale = int(map_json['w']), int(map_json['h']), float(map_json['scale'])
        self.bbox = list(map_json['bbox'])             # minlat, minlon, maxlat, maxlon
        self.mx = 111320 * math.cos(math.radians((self.bbox[0] + self.bbox[2]) / 2))
        self.my = 110574.0

    def to_px(self, lat, lon):
        return ((lon - self.bbox[1]) * self.mx * self.scale, (self.bbox[2] - lat) * self.my * self.scale)

    def to_latlon(self, x, y):
        return (self.bbox[2] - y / (self.my * self.scale), self.bbox[1] + x / (self.mx * self.scale))


def corner_plan(pts, radius=RADIUS_PX, frac=MAX_EDGE_FRACTION):
    n = len(pts)
    out = []
    for i in range(n):
        a, b, c = np.array(pts[i - 1]), np.array(pts[i]), np.array(pts[(i + 1) % n])
        l1, l2 = float(np.linalg.norm(b - a)), float(np.linalg.norm(c - b))
        v1, v2 = (b - a) / l1, (c - b) / l2
        turn = math.degrees(math.atan2(v1[0] * v2[1] - v1[1] * v2[0], float(v1 @ v2)))
        t = min(radius, frac * l1, frac * l2)
        out.append(dict(index=i, turn_deg=round(turn, 3), edge_in_px=round(l1, 2), edge_out_px=round(l2, 2),
                        tangent_px=round(t, 3), capped=bool(t < radius - 1e-9), reflex=None))
    return out


def round_polygon(pts, radius=RADIUS_PX, frac=MAX_EDGE_FRACTION):
    """Local corner rounding with a quadratic Bezier per vertex (control point = the vertex).

    Straight stretches between corners are kept as they are, so the footprint is the user's footprint.
    """
    n = len(pts)
    plan = corner_plan(pts, radius, frac)
    area = 0.5 * sum(pts[i][0] * pts[(i + 1) % n][1] - pts[(i + 1) % n][0] * pts[i][1] for i in range(n))
    out = []
    for i, c in enumerate(plan):
        b = np.array(pts[i])
        a, nx = np.array(pts[i - 1]), np.array(pts[(i + 1) % n])
        t = c['tangent_px']
        cross_sign = math.sin(math.radians(c['turn_deg']))
        c['reflex'] = bool(cross_sign * area > 0) if area else None
        p0 = b + (a - b) / np.linalg.norm(a - b) * t
        p2 = b + (nx - b) / np.linalg.norm(nx - b) * t
        k = max(6, int(math.ceil(t / 2.0)))
        for j in range(k + 1):
            u = j / k
            out.append(tuple(((1 - u) ** 2) * p0 + 2 * (1 - u) * u * b + (u * u) * p2))
    return out, plan


def polygon_area(pts):
    return 0.5 * abs(sum(pts[i][0] * pts[(i + 1) % len(pts)][1] - pts[(i + 1) % len(pts)][0] * pts[i][1]
                         for i in range(len(pts))))


def seg_dist(p, a, b):
    p, a, b = np.asarray(p, float), np.asarray(a, float), np.asarray(b, float)
    ab = b - a
    t = float(np.clip(((p - a) @ ab) / (ab @ ab), 0, 1))
    return float(np.linalg.norm(p - (a + t * ab)))


def dist_to_boundary(p, poly):
    return min(seg_dist(p, poly[i], poly[(i + 1) % len(poly)]) for i in range(len(poly)))


def _ccw(a, b, c):
    return (c[1] - a[1]) * (b[0] - a[0]) - (b[1] - a[1]) * (c[0] - a[0])


def segments_cross(p1, p2, p3, p4):
    d1, d2, d3, d4 = _ccw(p3, p4, p1), _ccw(p3, p4, p2), _ccw(p1, p2, p3), _ccw(p1, p2, p4)
    return d1 * d2 < 0 and d3 * d4 < 0


def self_intersections(poly):
    n = len(poly)
    hits = 0
    for i in range(n):
        for j in range(i + 2, n):
            if i == 0 and j == n - 1:
                continue
            if segments_cross(poly[i], poly[(i + 1) % n], poly[j], poly[(j + 1) % n]):
                hits += 1
    return hits


def point_in_polygon(x, y, poly):
    inside = False
    n = len(poly)
    for i in range(n):
        x1, y1 = poly[i]
        x2, y2 = poly[(i + 1) % n]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            inside = not inside
    return inside


# ------------------------------------------------------------------ deterministic noise
def _hash(ix, iy, seed):
    with np.errstate(over='ignore'):
        x = (np.asarray(ix).astype(np.int64) & 0xFFFFFFFF).astype(np.uint32) * np.uint32(374761393)
        x = x ^ ((np.asarray(iy).astype(np.int64) & 0xFFFFFFFF).astype(np.uint32) * np.uint32(668265263))
        x = x ^ np.uint32((seed * 2246822519 + 3266489917) & 0xFFFFFFFF)
        x = (x ^ (x >> np.uint32(13))) * np.uint32(1274126177)
        x = x ^ (x >> np.uint32(16))
        x = x * np.uint32(2654435761)
        x = x ^ (x >> np.uint32(15))
    return x


def hash01(ix, iy, seed):
    return (_hash(ix, iy, seed) >> np.uint32(8)).astype(np.float32) / np.float32(1 << 24)


def value_noise(xs, ys, scale, seed):
    """Smooth value noise in [0,1]; xs (1,W) / ys (H,1) in art px."""
    gx, gy = xs / scale, ys / scale
    ix, iy = np.floor(gx).astype(np.int64), np.floor(gy).astype(np.int64)
    fx, fy = (gx - ix).astype(np.float32), (gy - iy).astype(np.float32)
    fx, fy = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)
    a, b = hash01(ix, iy, seed), hash01(ix + 1, iy, seed)
    c, d = hash01(ix, iy + 1, seed), hash01(ix + 1, iy + 1, seed)
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy


BAYER4 = np.array([[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]], np.float32) / 16.0


def dither_threshold(xs, ys, block=2, seed=7):
    """Ordered dither mixed with a block hash: pixel-art friendly, deterministic, in [0, 0.999]."""
    bx, by = xs // block, ys // block
    t = 0.5 * BAYER4[by % 4, bx % 4] + 0.5 * hash01(bx, by, seed)
    return np.minimum(t, 0.999).astype(np.float32)


# ------------------------------------------------------------------ zone mask
def smoothstep(x):
    x = np.clip(x, 0, 1)
    return x * x * (3 - 2 * x)


def mask_dims(w, h):
    return math.ceil(w / MASK_DIV), math.ceil(h / MASK_DIV)


def _poly_canvas(poly, w, h, pad):
    cw = int(math.ceil((w + 2 * pad) / MASK_DIV) * MASK_DIV)
    ch = int(math.ceil((h + 2 * pad) / MASK_DIV) * MASK_DIV)
    im = Image.new('L', (cw, ch), 0)
    ImageDraw.Draw(im).polygon([(x + pad, y + pad) for x, y in poly], fill=255)
    return np.asarray(im) > 0


def build_mask(geo: MapGeo, orig_px, round_px):
    """Return (mask uint8 (mh,mw), region bool (H,W) = rounded AND original, stats)."""
    from scipy import ndimage
    w, h = geo.w, geo.h
    mw, mh = mask_dims(w, h)
    inside_round = _poly_canvas(round_px, w, h, PAD)
    inside_orig = _poly_canvas(orig_px, w, h, PAD)
    both = inside_round & inside_orig
    outside_original_px = int(np.count_nonzero(inside_round & ~inside_orig))   # rounding bulge at reflex corners (not painted)
    region = both[PAD:PAD + h, PAD:PAD + w].copy()
    # depth (art px) from the boundary of `both`, on 4 px cells of the padded canvas
    ch, cw = both.shape
    cells = both.reshape(ch // MASK_DIV, MASK_DIV, cw // MASK_DIV, MASK_DIV).mean(axis=(1, 3)) >= 0.5
    depth = np.maximum(ndimage.distance_transform_edt(cells) - 0.5, 0) * MASK_DIV
    # evaluate at mask cell centres (map coords = (i+0.5)*w/mw), +PAD, converted to cell units of the padded canvas
    mxs = (np.arange(mw) + 0.5) * w / mw
    mys = (np.arange(mh) + 0.5) * h / mh
    gy, gx = np.meshgrid((mys + PAD) / MASK_DIV - 0.5, (mxs + PAD) / MASK_DIV - 0.5, indexing='ij')
    d = ndimage.map_coordinates(depth, [gy, gx], order=1, mode='nearest').astype(np.float32)
    # irregular feather: width wanders 60..100 px, edge is patchy in between (0 at the edge, 1 at full depth)
    wn = 0.65 * value_noise(mxs[None, :], mys[:, None], 240.0, 11) + 0.35 * value_noise(mxs[None, :], mys[:, None], 90.0, 12)
    width = FEATHER_MIN_PX + (FEATHER_MAX_PX - FEATHER_MIN_PX) * np.clip(wn, 0, 1)
    pn = 0.6 * value_noise(mxs[None, :], mys[:, None], 22.0, 21) + 0.4 * value_noise(mxs[None, :], mys[:, None], 9.0, 22)
    t = np.clip(d / width, 0, 1)
    t = np.clip(t + 0.55 * (pn - 0.5) * np.sin(np.pi * t), 0, 1)
    inten = smoothstep(t)
    # coverage of the exact raster region on the mask grid (zero outside, soft only on boundary cells)
    cov = np.asarray(Image.fromarray(region.astype(np.uint8) * 255).resize((mw, mh), Image.BOX)).astype(np.float32) / 255
    inten = inten * np.clip(cov * 2.0, 0, 1)
    inten[d <= 0] = 0
    mask = np.rint(inten * 255).astype(np.uint8)
    mask[cov == 0] = 0
    return mask, region, dict(outside_original_bulge_px=outside_original_px, mask_w=mw, mask_h=mh)


def upsample_intensity(mask_f, y0, y1, x0, x1, w, h):
    """Bilinear mask -> art px for rows y0:y1, cols x0:x1 (pixel centres), shape (y1-y0, x1-x0)."""
    mh, mw = mask_f.shape
    fy = (np.arange(y0, y1) + 0.5) * mh / h - 0.5
    fx = (np.arange(x0, x1) + 0.5) * mw / w - 0.5
    iy0, ix0 = np.floor(fy).astype(int), np.floor(fx).astype(int)
    wy, wx = (fy - iy0).astype(np.float32)[:, None], (fx - ix0).astype(np.float32)[None, :]
    iy0c, iy1c = np.clip(iy0, 0, mh - 1), np.clip(iy0 + 1, 0, mh - 1)
    ix0c, ix1c = np.clip(ix0, 0, mw - 1), np.clip(ix0 + 1, 0, mw - 1)
    r0, r1 = mask_f[iy0c], mask_f[iy1c]
    top = r0[:, ix0c] * (1 - wx) + r0[:, ix1c] * wx
    bot = r1[:, ix0c] * (1 - wx) + r1[:, ix1c] * wx
    return top * (1 - wy) + bot * wy


# ------------------------------------------------------------------ colours
SNOW_BASE = np.array([224, 234, 245], np.float32)
SNOW_LIGHT = np.array([247, 250, 254], np.float32)
COLD = np.array([0.62, 0.80, 0.92], np.float32)

CLS_VEG, CLS_ROAD, CLS_WATER, CLS_TRACK, CLS_FLOOR, CLS_TREE = 0, 1, 2, 3, 4, 5


def classify_palette(pal):
    """Ground colour class from RGB: vegetation/soil (snow), grey road, water, warm track/fence line."""
    rgb = pal.astype(np.float32) / 255
    mx, mn = rgb.max(1), rgb.min(1)
    s = np.where(mx > 0, (mx - mn) / np.maximum(mx, 1e-6), 0)
    r, g, b = rgb[:, 0], rgb[:, 1], rgb[:, 2]
    cls = np.full(len(pal), CLS_VEG, np.uint8)
    cls[(s < 0.22)] = CLS_ROAD
    cls[(b > r + 0.12) & (b >= g - 0.02) & (s >= 0.22)] = CLS_WATER
    hue = np.degrees(np.arctan2(np.sqrt(3) * (g - b), 2 * r - g - b)) % 360
    cls[(hue >= 30) & (hue <= 45) & (s >= 0.30) & (s < 0.48) & (mx >= 0.70) & (r > g) & (g > b)] = CLS_TRACK  # tan dirt tracks
    # forests are baked into the ground layer: flat forest floor vs tree body/shadow (dark greens)
    hsv_h = np.degrees(np.arctan2(np.sqrt(3) * (g - b), 2 * r - g - b)) % 360
    green = (hsv_h >= 70) & (hsv_h <= 180) & (s > 0.35)
    floor = green & (np.abs(pal.astype(np.float32) - np.array([31, 79, 36], np.float32)).max(1) <= 14)
    cls[green & (mx < 0.62)] = CLS_TREE
    cls[floor] = CLS_FLOOR
    return cls


def classify_rgb(rgb):
    """Vectorised version of classify_palette for arbitrary RGB arrays (test helper), (...,3) uint8."""
    flat = rgb.reshape(-1, 3)
    return classify_palette(flat).reshape(rgb.shape[:-1])


def luma(rgb):
    return (rgb[..., 0] * 0.299 + rgb[..., 1] * 0.587 + rgb[..., 2] * 0.114) / 255.0


def snow_ground(rgb, cls, xs, ys):
    """Snow colours for ground pixels. rgb float32 (h,w,3); cls uint8 (h,w); returns float32 (h,w,3)."""
    L = luma(rgb)[..., None]
    n2 = hash01(xs // 2, ys // 2, 31)[..., None] * 2 - 1
    drift = (value_noise(xs.astype(np.float32), ys.astype(np.float32), 90.0, 41)[..., None] - 0.5) * 12
    chroma = rgb - (L * 255)                                           # faint source tint: fields stay distinguishable
    base = SNOW_BASE + (L - 0.55) * 120.0 * np.array([1.0, 1.0, 0.8], np.float32) + chroma * 0.16 + n2 * 3.0 + drift - np.maximum(0.45 - L, 0) * 260.0   # dark forest floor stays a darker mass
    sp = hash01(xs, ys, 51)[..., None]
    base = np.where(sp < 0.006, SNOW_LIGHT, base)                       # sparkles
    tuft = hash01(xs // 2, ys // 2, 61)[..., None]
    tuft_col = np.array([128, 138, 126], np.float32) + n2 * 10
    base = np.where((tuft < 0.005) & (cls[..., None] == CLS_VEG) & (L > 0.3), tuft_col, base)  # grass poking through
    road = rgb * 0.70 + np.array([150, 160, 176], np.float32) * 0.30 + n2 * 3  # slushy asphalt/gravel, still reads as a road
    water = rgb * 0.62 + np.array([172, 208, 238], np.float32) * 0.38           # ice: stays bluer and darker than snow
    track = rgb * 0.45 + np.array([150, 152, 160], np.float32) * 0.55 + n2 * 4   # trodden snow: darker than the meadow, route stays readable
    floor_col = np.array([158, 172, 192], np.float32) + n2 * 3 + drift * 0.5               # snowy forest floor, a darker mass than meadow
    cold = L * 255 * np.array([0.78, 0.95, 1.10], np.float32) + np.array([14, 22, 34], np.float32)
    capmix = np.clip((L - 0.36) * 5.0, 0, 1) * (hash01(xs // 2, ys // 2, 81)[..., None] > 0.25)
    tree_col = cold * (1 - capmix * 0.9) + (np.array([206, 218, 234], np.float32) + n2 * 4) * (capmix * 0.9)  # dark cold foliage, lit tops dusted
    out = np.where(cls[..., None] == CLS_ROAD, road, base)
    out = np.where(cls[..., None] == CLS_FLOOR, floor_col, out)
    out = np.where(cls[..., None] == CLS_TREE, tree_col, out)
    out = np.where(cls[..., None] == CLS_TRACK, track, out)
    out = np.where(cls[..., None] == CLS_WATER, water, out)
    return np.clip(np.rint(out / 3.0) * 3.0, 0, 255)                   # coarse steps: pixel-art look, smaller PNG


def tint_cool(rgb, k):
    cool = rgb * np.array([0.93, 0.98, 1.07], np.float32) + np.array([0, 2, 8], np.float32)
    return rgb * (1 - k) + cool * k


def snow_objects(rgb, role, relv, inten, xs, ys):
    """Recolour object pixels. rgb float32 (h,w,3) in [0,255]; role 1=tree 2=building/other; relv in [0,1] top->bottom.

    Foliage: lit/top pixels become snow, the rest turns cold dark teal (no green islands).
    Roofs (upper part of non-tree sprites, non-light pixels): patchy dusting that keeps tile shading.
    Walls, trunks, light surfaces: only a cool tint, so they stay readable.
    """
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    L = luma(rgb)
    mx, mn = rgb.max(-1), rgb.min(-1)
    sat = (mx - mn) / np.maximum(mx, 1)
    green = (g >= r - 2) & (g > b + 6)
    warm = (r > g + 6) & (g >= b) & (sat > 0.22)
    trunk = warm & (L < 0.45)
    foliage = np.where(role == 1, green | (warm & ~trunk & (L >= 0.45)), green)
    hn = hash01(xs // 2, ys // 2, 71)
    hn1 = hash01(xs, ys, 72)
    snow_col = SNOW_BASE - 16 + (L[..., None] - 0.5) * 140.0 * np.array([1.0, 1.0, 0.85], np.float32) + (hn1[..., None] - 0.5) * 8
    snow_col = np.clip(snow_col, 0, 255)
    # foliage
    cover = 0.45 * (1 - relv) + 0.30 * (L - 0.22) + 0.30 * (hn - 0.5)
    cover = np.where(role == 1, cover, 0.25 + 0.4 * (L - 0.3) + 0.3 * (hn - 0.5))
    is_snow = cover > 0.56
    cold_col = np.clip((L[..., None] * 255 * COLD * 0.70) + np.array([4, 10, 18], np.float32), 0, 255)
    fol = np.where(is_snow[..., None], snow_col, rgb * 0.15 + cold_col * 0.85)
    # roofs
    light = (L > 0.72) & (sat < 0.25)
    roof_zone = (role != 1) & (relv < 0.60) & ~light & ~green
    rcover = 0.62 * (1 - relv / 0.60) + 0.05 + 0.55 * (hn - 0.5)
    roof_snow = roof_zone & (rcover > 0.45) & (L > 0.20)            # darkest eave/outline pixels never get snow
    roof_col = np.clip(np.array([206, 218, 233], np.float32) + (L[..., None] - 0.5) * 150.0 + (hn1[..., None] - 0.5) * 8, 0, 255)
    roof = np.where(roof_snow[..., None], rgb * 0.15 + roof_col * 0.85, tint_cool(rgb, 0.22))
    other = np.where(trunk[..., None], tint_cool(rgb, 0.10), tint_cool(rgb, np.where(light, 0.14, 0.18)[..., None]))
    out = np.where(foliage[..., None], fol, np.where(roof_zone[..., None], roof, other))
    return np.clip(out, 0, 255)


# ------------------------------------------------------------------ asset builders
def _chunks(y0, y1):
    for a in range(y0, y1, CHUNK):
        yield a, min(a + CHUNK, y1)


def region_bbox(mask, geo):
    ys, xs = np.nonzero(mask)
    mw, mh = mask.shape[1], mask.shape[0]
    x0 = max(0, int(math.floor(xs.min() * geo.w / mw)) - 8)
    x1 = min(geo.w, int(math.ceil((xs.max() + 1) * geo.w / mw)) + 8)
    y0 = max(0, int(math.floor(ys.min() * geo.h / mh)) - 8)
    y1 = min(geo.h, int(math.ceil((ys.max() + 1) * geo.h / mh)) + 8)
    return x0, y0, x1, y1


def optimize_png(path: Path):
    """Lossless recompression with oxipng (importable, else via `uv run --with pyoxipng`); pixels verified, skipped if unavailable."""
    import subprocess
    import sys
    tmp = path.with_name(path.stem + '.opt.png')
    code = ('import oxipng,sys;oxipng.optimize(sys.argv[1],sys.argv[2],level=3,force=True)')
    for cmd in ([sys.executable, '-c', code, str(path), str(tmp)],
                ['uv', 'run', '--python', '3.11', '--with', 'pyoxipng', 'python', '-c', code, str(path), str(tmp)]):
        try:
            r = subprocess.run(cmd, capture_output=True, timeout=900)
        except (OSError, subprocess.TimeoutExpired):
            continue
        if r.returncode == 0 and tmp.exists():
            a, b = Image.open(path), Image.open(tmp)
            if a.mode == b.mode and a.size == b.size and np.array_equal(np.asarray(a), np.asarray(b)) and tmp.stat().st_size < path.stat().st_size:
                tmp.replace(path)
            else:
                tmp.unlink()
            return True
    if tmp.exists():
        tmp.unlink()
    return False


def build_ground(geo, mask, region, src_path, out_path):
    mask_f = mask.astype(np.float32) / 255
    src = Image.open(src_path)
    assert src.mode == 'P'
    pal = np.array(src.getpalette(), np.uint8).reshape(-1, 3)[:256]
    cls_lut = classify_palette(pal)
    idx = np.asarray(src)
    out = src.convert('RGB')
    x0, y0, x1, y1 = region_bbox(mask, geo)
    xs_all = np.arange(x0, x1)
    changed = 0
    for a, b in _chunks(y0, y1):
        inten = upsample_intensity(mask_f, a, b, x0, x1, geo.w, geo.h) * region[a:b, x0:x1]
        if not inten.any():
            continue
        ids = idx[a:b, x0:x1]
        rgb = pal[ids].astype(np.float32)
        cls = cls_lut[ids]
        xs = np.broadcast_to(xs_all[None, :], ids.shape)
        ys = np.broadcast_to(np.arange(a, b)[:, None], ids.shape)
        thr = dither_threshold(xs, ys)
        full = inten > thr
        frost = (~full) & (inten > 0) & (inten > thr - 0.18)
        snow = snow_ground(rgb, cls, xs, ys)
        res = rgb.copy()
        res[frost] = rgb[frost] * 0.55 + snow[frost] * 0.45
        res[full] = snow[full]
        res = np.rint(res).astype(np.uint8)
        touched = full | frost
        res[~touched] = pal[ids][~touched]
        changed += int(touched.sum())
        out.paste(Image.fromarray(res), (x0, a))
    out.save(out_path, optimize=True, compress_level=9)
    optimize_png(out_path)
    return dict(changed_pixels=changed, bbox=[x0, y0, x1, y1])


def build_objects(geo, mask, region, map_json, src_path, out_path):
    mask_f = mask.astype(np.float32) / 255
    src = Image.open(src_path).convert('RGBA')
    a = np.asarray(src)
    out = src.copy()
    x0, y0, x1, y1 = region_bbox(mask, geo)
    role = np.zeros((y1 - y0, x1 - x0), np.uint8)
    relv = np.full((y1 - y0, x1 - x0), 0.5, np.float32)
    for o in sorted(map_json['objects'], key=lambda o: o['base']):
        ox0, oy0 = max(o['x'], x0), max(o['y'], y0)
        ox1, oy1 = min(o['x'] + o['w'], x1), min(o['y'] + o['h'], y1)
        if ox0 >= ox1 or oy0 >= oy1:
            continue
        is_tree = o.get('kind') == 'tree' or 'species' in o
        sl = (slice(oy0 - y0, oy1 - y0), slice(ox0 - x0, ox1 - x0))
        role[sl] = 1 if is_tree else 2
        rv = ((np.arange(oy0, oy1) - o['y'] + 0.5) / max(o['h'], 1)).astype(np.float32)
        relv[sl] = np.clip(rv, 0, 1)[:, None]
    xs_all = np.arange(x0, x1)
    changed = 0
    for ca, cb in _chunks(y0, y1):
        al = a[ca:cb, x0:x1, 3]
        inten = upsample_intensity(mask_f, ca, cb, x0, x1, geo.w, geo.h) * region[ca:cb, x0:x1]
        xs = np.broadcast_to(xs_all[None, :], al.shape)
        ys = np.broadcast_to(np.arange(ca, cb)[:, None], al.shape)
        thr = hash01(xs, ys, 91) * 0.999
        touched = (al > 0) & (inten > thr)
        if not touched.any():
            continue
        rgb = a[ca:cb, x0:x1, :3].astype(np.float32)
        res = snow_objects(rgb, role[ca - y0:cb - y0], relv[ca - y0:cb - y0], inten, xs, ys)
        new = a[ca:cb, x0:x1].copy()
        new[..., :3] = np.where(touched[..., None], np.rint(res).astype(np.uint8), new[..., :3])
        changed += int(touched.sum())
        out.paste(Image.fromarray(new), (x0, ca))
    out.save(out_path, optimize=True, compress_level=9)
    return dict(changed_pixels=changed, bbox=[x0, y0, x1, y1])


# ------------------------------------------------------------------ test points
def pick_points(geo, mask, collide, spawn):
    """Walkable (collide==0 in a 9x9 window) points: inside (mask 255), outside (mask 0, >=150 px from zone), boundary (feather)."""
    from scipy import ndimage
    walk = ndimage.minimum_filter((collide == 0).astype(np.uint8), size=9)
    mw, mh = mask.shape[1], mask.shape[0]

    def candidates(sel, ref, count):
        ys, xs = np.nonzero(sel)
        # step through mask cells -> art px of the cell centre; keep those walkable at that pixel
        px = ((xs + 0.5) * geo.w / mw).astype(int)
        py = ((ys + 0.5) * geo.h / mh).astype(int)
        ok = (px < geo.w) & (py < geo.h) & (walk[np.clip(py, 0, geo.h - 1), np.clip(px, 0, geo.w - 1)] > 0)
        px, py = px[ok], py[ok]
        order = np.argsort((px - ref[0]) ** 2 + (py - ref[1]) ** 2)
        picked = []
        for i in order:
            if all((px[i] - p[0]) ** 2 + (py[i] - p[1]) ** 2 > 200 ** 2 for p in picked):
                picked.append((int(px[i]), int(py[i])))
            if len(picked) == count:
                break
        return picked

    full = mask == 255
    near = ndimage.binary_dilation(mask > 0, iterations=40)       # ~160 px
    inside = candidates(ndimage.binary_erosion(full, iterations=6), (3600, 4300), 5)
    outside = candidates(~near, (spawn['x'], spawn['y']), 5)
    boundary = candidates((mask > 77) & (mask < 178), (3400, 4600), 5)
    return inside, outside, boundary


# ------------------------------------------------------------------ main
def sha256(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


def build_geometry(source_json, geo):
    item = source_json['layers']['zones']['items']
    zone = next(i for i in item if i['id'] == ZONE_ID)
    ll = [tuple(p) for p in zone['poly']]
    orig_px = [geo.to_px(*p) for p in ll]
    round_px, plan = round_polygon(orig_px)
    return zone, ll, orig_px, round_px, plan


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument('--out-root', default=str(ROOT), help='root that receives docs/ and gen/winter-zone outputs (default: repo)')
    ap.add_argument('--source', default=str(DEFAULT_SOURCE))
    ap.add_argument('--geometry-only', action='store_true')
    args = ap.parse_args(argv)
    t0 = time.time()
    out_root = Path(args.out_root)
    wz = out_root / 'gen/winter-zone'
    wz.mkdir(parents=True, exist_ok=True)
    (out_root / 'docs/img').mkdir(parents=True, exist_ok=True)
    (out_root / 'docs/data').mkdir(parents=True, exist_ok=True)

    original = ROOT / 'gen/winter-zone/selection-original.json'   # raw input, never rewritten once present
    if not original.exists():
        shutil.copyfile(args.source, original)
    if out_root != ROOT:
        shutil.copyfile(original, wz / 'selection-original.json')

    map_json = json.loads((ROOT / 'docs/map.json').read_text(encoding='utf-8'))
    geo = MapGeo(map_json)
    source_json = json.loads(original.read_text(encoding='utf-8'))
    zone, ll, orig_px, round_px, plan = build_geometry(source_json, geo)
    assert self_intersections(round_px) == 0, 'rounded polygon self-intersects'
    smooth_ll = [tuple(round(v, 8) for v in geo.to_latlon(x, y)) for x, y in round_px]
    max_dev = max(dist_to_boundary(p, orig_px) for p in round_px)
    stats = dict(original_area_px2=round(polygon_area(orig_px), 1), smoothed_area_px2=round(polygon_area(round_px), 1),
                 max_deviation_px=round(max_dev, 3), smoothed_vertices=len(round_px), self_intersections=0)

    smoothed_doc = json.loads(json.dumps(source_json))
    smoothed_doc['meta'] = dict(source_meta=source_json.get('meta', {}), generator='gen/build_winter_zone.py',
                                note='poly = original selection with locally rounded corners (see docs/data/winter-zone.json)')
    for it in smoothed_doc['layers']['zones']['items']:
        if it['id'] == ZONE_ID:
            it['poly'] = [list(p) for p in smooth_ll]
    (wz / 'selection-smoothed.json').write_text(json.dumps(smoothed_doc, indent=1) + '\n', encoding='utf-8')

    mask, region, mstats = build_mask(geo, orig_px, round_px)
    mask_path = out_root / 'docs/img/winter_zone_mask.png'
    Image.fromarray(mask, 'L').save(mask_path, optimize=True)
    stats.update(mstats)
    stats['mask_nonzero_cells'] = int(np.count_nonzero(mask))
    stats['mask_full_cells'] = int(np.count_nonzero(mask == 255))

    assets = {}
    detail = {}
    if not args.geometry_only:
        g = build_ground(geo, mask, region, ROOT / 'docs/img/map_ground.png', out_root / 'docs/img/map_ground_winter.png')
        o = build_objects(geo, mask, region, map_json, ROOT / 'docs/img/map_objects.png', out_root / 'docs/img/map_objects_winter.png')
        detail = dict(ground=g, objects=o)
    assets = {'ground': 'img/map_ground_winter.png', 'objects': 'img/map_objects_winter.png', 'mask': 'img/winter_zone_mask.png'}

    collide = np.asarray(Image.open(ROOT / 'docs/img/map_collide.png'))
    ins, outs, bnd = pick_points(geo, mask, collide, map_json['spawn'])
    mw, mh = mask.shape[1], mask.shape[0]

    def describe(p):
        return dict(x=p[0], y=p[1], lat=round(geo.to_latlon(*p)[0], 7), lon=round(geo.to_latlon(*p)[1], 7),
                    intensity=round(float(mask[min(mh - 1, int(p[1] / geo.h * mh)), min(mw - 1, int(p[0] / geo.w * mw))]) / 255, 4),
                    walkable=True)

    meta = dict(
        version=VERSION, id=ZONE_ID, kind=zone.get('kind', 'custom'),
        generator='gen/build_winter_zone.py',
        map=dict(w=geo.w, h=geo.h, bbox=geo.bbox, scale=geo.scale),
        assets=assets,
        mask=dict(w=mw, h=mh, scale=MASK_DIV, encoding='L: 0 = outside, 255 = full winter; intensity = value/255',
                  sampling='index = floor(x / map.w * mask.w), floor(y / map.h * mask.h)'),
        testPoints=dict(inside=list(ins[0]), outside=list(outs[0]), boundary=list(bnd[0])),
        testPointsDetail=dict(inside=[describe(p) for p in ins], outside=[describe(p) for p in outs], boundary=[describe(p) for p in bnd]),
        source=dict(file='gen/winter-zone/selection-original.json', sha256=sha256(original), zone_id=ZONE_ID,
                    note='raw user selection, byte-identical to edits.json; lat/lon are not normalised or clamped'),
        original=dict(poly_latlon=[list(p) for p in ll], poly_px=[[round(x, 2), round(y, 2)] for x, y in orig_px]),
        smoothed=dict(poly_latlon=[list(p) for p in smooth_ll], poly_px=[[round(x, 3), round(y, 3)] for x, y in round_px],
                      closed='implicit (last vertex connects to first)', export='gen/winter-zone/selection-smoothed.json'),
        rounding=dict(radius_px=RADIUS_PX, max_edge_fraction=MAX_EDGE_FRACTION,
                      method='quadratic Bezier per vertex, tangent = min(radius, 20% of each incident edge)', corners=plan),
        transition=dict(width_px_min=FEATHER_MIN_PX, width_px_max=FEATHER_MAX_PX, placement='inside rounded AND original polygon only',
                        texture='ordered 2x2-block dither + hash, patchy irregular edge'),
        rules=['outside the zone every pixel of both winter layers equals the source layer',
               'object alpha identical; collisions, positions and map.json untouched',
               'the rounded corner bulge outside the original polygon at reflex vertices is never painted'],
        metrics=dict(stats, **{'assets': detail}),
    )
    if not args.geometry_only:
        meta['assetSha256'] = {k: sha256(out_root / 'docs' / v) for k, v in assets.items()}
        meta['sourceSha256'] = {k: sha256(ROOT / 'docs/img' / n) for k, n in
                                (('ground', 'map_ground.png'), ('objects', 'map_objects.png'))}
    meta['metrics']['runtime_s'] = round(time.time() - t0, 1)
    (out_root / 'docs/data/winter-zone.json').write_text(json.dumps(meta, indent=1) + '\n', encoding='utf-8')
    print(json.dumps(dict(metrics=meta['metrics'], testPoints=meta['testPoints']), indent=1))


if __name__ == '__main__':
    main()
