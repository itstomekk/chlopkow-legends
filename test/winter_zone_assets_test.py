"""Winter-zone contract: geometry, mask, metadata and asset invariants.

Run: C:/Python314/python.exe test/winter_zone_assets_test.py
(WINTER_FULL=1 additionally regenerates both PNGs into a scratch dir and compares pixels: ~3 min.)
Stage 1 (RED first) covered files/metadata/mask; the rest guards smoothing, feather, pixel identity and colour rules.
"""
import hashlib
import importlib.util
import json
import math
import os
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image

Image.MAX_IMAGE_PIXELS = None
ROOT = Path(__file__).resolve().parents[1]
META = ROOT / 'docs/data/winter-zone.json'
MASK = ROOT / 'docs/img/winter_zone_mask.png'
GROUND_W = ROOT / 'docs/img/map_ground_winter.png'
OBJECTS_W = ROOT / 'docs/img/map_objects_winter.png'
GROUND = ROOT / 'docs/img/map_ground.png'
OBJECTS = ROOT / 'docs/img/map_objects.png'
COLLIDE = ROOT / 'docs/img/map_collide.png'
ORIGINAL = ROOT / 'gen/winter-zone/selection-original.json'
SMOOTHED = ROOT / 'gen/winter-zone/selection-smoothed.json'
SOURCE_SHA256 = 'cb153fbbc8d0c8374e4d87603b7113b218eb16a6659274ff01b1034356ad9941'

spec = importlib.util.spec_from_file_location('build_winter_zone', ROOT / 'gen/build_winter_zone.py')
gen = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gen)

_cache = {}


def load_meta():
    assert META.exists(), 'docs/data/winter-zone.json missing: run gen/build_winter_zone.py'
    if 'meta' not in _cache:
        _cache['meta'] = json.loads(META.read_text(encoding='utf-8'))
    return _cache['meta']


def sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


def mask_array():
    if 'mask' not in _cache:
        _cache['mask'] = np.asarray(Image.open(MASK))
    return _cache['mask']


def mask_at(x, y):
    """Runtime sampling rule: floor(x / map.w * mask.width)."""
    meta = load_meta()
    a = mask_array()
    mw, mh = a.shape[1], a.shape[0]
    return a[min(mh - 1, int(y / meta['map']['h'] * mh)), min(mw - 1, int(x / meta['map']['w'] * mw))] / 255.0


def geometry():
    if 'geo' not in _cache:
        mj = json.loads((ROOT / 'docs/map.json').read_text(encoding='utf-8'))
        geo = gen.MapGeo(mj)
        src = json.loads(ORIGINAL.read_text(encoding='utf-8'))
        _, ll, orig_px, round_px, plan = gen.build_geometry(src, geo)
        _cache['geo'] = (mj, geo, ll, orig_px, round_px, plan)
    return _cache['geo']


def _bands(img, step=512):
    for y in range(0, img.size[1], step):
        yield y, min(y + step, img.size[1])


# ---------------------------------------------------------------- stage 1: contract
def test_original_selection_is_preserved_byte_for_byte():
    assert ORIGINAL.exists(), 'raw user selection must be stored unchanged'
    assert sha(ORIGINAL) == SOURCE_SHA256
    supplied = Path('C:/Users/Lenovo/OneDrive/---temporary---/edits.json')
    if supplied.exists():
        assert sha(supplied) == SOURCE_SHA256, 'user file was modified'
    assert load_meta()['source']['sha256'] == SOURCE_SHA256


def test_metadata_schema_and_mask_dimensions():
    meta = load_meta()
    assert meta['version'] == 1 and meta['id'] == 'zima'
    m = meta['map']
    src = json.loads((ROOT / 'docs/map.json').read_text(encoding='utf-8'))
    assert (m['w'], m['h'], m['scale']) == (src['w'], src['h'], src['scale']) and m['bbox'] == src['bbox']
    assert meta['assets'] == {'ground': 'img/map_ground_winter.png', 'objects': 'img/map_objects_winter.png',
                              'mask': 'img/winter_zone_mask.png'}
    with Image.open(MASK) as im:
        assert im.mode == 'L'
        mk = meta['mask']
        assert im.size == (mk['w'], mk['h']) and mk['w'] == math.ceil(m['w'] / 4) and mk['h'] == math.ceil(m['h'] / 4)
    for key in ('original', 'smoothed'):
        assert len(meta[key]['poly_latlon']) >= 3 and len(meta[key]['poly_px']) >= 3


def test_mask_matches_recommended_points():
    pts = load_meta()['testPoints']
    for k in ('inside', 'outside', 'boundary'):
        assert len(pts[k]) == 2 and all(isinstance(v, (int, float)) for v in pts[k]), k
    assert mask_at(*pts['inside']) == 1.0
    assert mask_at(*pts['outside']) == 0.0
    assert 0.0 < mask_at(*pts['boundary']) < 1.0


# ---------------------------------------------------------------- geometry
def test_latlon_roundtrip_and_validity():
    meta = load_meta()
    mj, geo, ll, orig_px, round_px, plan = geometry()
    src = json.loads(ORIGINAL.read_text(encoding='utf-8'))
    raw = src['layers']['zones']['items'][0]['poly']
    assert meta['original']['poly_latlon'] == raw, 'source lat/lon must be exported untouched'
    for lat, lon in meta['smoothed']['poly_latlon'] + meta['original']['poly_latlon']:
        assert math.isfinite(lat) and math.isfinite(lon) and -90 <= lat <= 90 and -180 <= lon <= 180
    assert any(geo.to_px(*p)[0] > geo.w or geo.to_px(*p)[1] < 0 for p in raw), 'source polygon legitimately leaves the map: do not clamp'
    for (lat, lon), (x, y) in zip(meta['smoothed']['poly_latlon'], meta['smoothed']['poly_px']):
        px, py = geo.to_px(lat, lon)
        assert abs(px - x) < 0.02 and abs(py - y) < 0.02
    smoothed_doc = json.loads(SMOOTHED.read_text(encoding='utf-8'))
    item = smoothed_doc['layers']['zones']['items'][0]
    assert item['id'] == 'zima' and item['kind'] == 'custom'
    assert item['poly'] == [list(p) for p in meta['smoothed']['poly_latlon']]
    assert smoothed_doc['version'] == src['version']


def test_smoothing_is_local_and_simple():
    meta = load_meta()
    mj, geo, ll, orig_px, round_px, plan = geometry()
    sm = [tuple(p) for p in meta['smoothed']['poly_px']]
    assert gen.self_intersections(sm) == 0
    assert gen.self_intersections(orig_px) == 0
    assert max(gen.dist_to_boundary(p, orig_px) for p in sm) <= 15.0
    for c in meta['rounding']['corners']:
        assert c['tangent_px'] <= meta['rounding']['radius_px'] + 1e-6
        assert c['tangent_px'] <= 0.2 * min(c['edge_in_px'], c['edge_out_px']) + 0.01
    assert max(c['tangent_px'] for c in meta['rounding']['corners']) <= 60.0
    a0, a1 = gen.polygon_area(orig_px), gen.polygon_area(sm)
    assert abs(a1 - a0) / a0 < 0.001
    # long edges are kept: >= 90 % of the original outline lies within 0.5 px of the smoothed outline
    n = len(orig_px)
    near = tot = 0
    for i in range(n):
        a, b = np.array(orig_px[i]), np.array(orig_px[(i + 1) % n])
        for t in np.linspace(0, 1, max(2, int(np.linalg.norm(b - a) / 25))):
            tot += 1
            near += gen.dist_to_boundary(a + (b - a) * t, sm) <= 0.5
    assert near / tot >= 0.9, near / tot
    # every original vertex was actually cut (rounded) unless the turn is negligible
    for c, v in zip(meta['rounding']['corners'], orig_px):
        if abs(c['turn_deg']) > 1:
            assert gen.dist_to_boundary(v, sm) > 0.5


# ---------------------------------------------------------------- mask
def test_mask_never_extends_beyond_original_polygon():
    mj, geo, ll, orig_px, round_px, plan = geometry()
    a = mask_array()
    mh, mw = a.shape
    ys, xs = np.nonzero(a)
    rng = np.random.default_rng(5)
    for i in rng.choice(len(xs), 3000, replace=False):
        cx, cy = (xs[i] + 0.5) * geo.w / mw, (ys[i] + 0.5) * geo.h / mh
        assert gen.point_in_polygon(cx, cy, orig_px) or gen.dist_to_boundary((cx, cy), orig_px) <= 4.0
    inside = gen._poly_canvas(orig_px, geo.w, geo.h, 0)[:geo.h, :geo.w]
    big = np.asarray(Image.fromarray(a).resize((geo.w, geo.h), Image.NEAREST))
    assert np.count_nonzero(big[~inside]) <= 0.002 * np.count_nonzero(big)  # at most one-cell rounding at the rim
    assert mask_at(10, 10) == 0 and mask_at(10, geo.h - 10) == 0 and mask_at(1000, 4000) == 0


def test_feather_is_inside_60_to_100px_and_irregular():
    mj, geo, ll, orig_px, round_px, plan = geometry()
    sm = [tuple(p) for p in load_meta()['smoothed']['poly_px']]
    a = mask_array()
    mh, mw = a.shape
    ys, xs = np.nonzero(a)
    rng = np.random.default_rng(9)
    depths_partial, depths_full = [], []
    for i in rng.choice(len(xs), 1500, replace=False):
        cx, cy = (xs[i] + 0.5) * geo.w / mw, (ys[i] + 0.5) * geo.h / mh
        d = min(gen.dist_to_boundary((cx, cy), orig_px), gen.dist_to_boundary((cx, cy), sm))
        (depths_full if a[ys[i], xs[i]] == 255 else depths_partial).append(d)
    assert min(depths_full) >= 50.0, min(depths_full)          # full snow never starts closer than the narrowest feather (~60 px)
    assert max(depths_partial) <= 108.0, max(depths_partial)   # nothing partial deeper than ~100 px (+ cell size)
    # irregular width: walk inward from points along the long NW edge until the mask reaches 255
    widths = []
    p0, p1 = np.array(orig_px[9]), np.array(orig_px[10])
    d = (p1 - p0) / np.linalg.norm(p1 - p0)
    nrm = np.array([d[1], -d[0]])
    if not gen.point_in_polygon(*(p0 + d * 100 + nrm * 20), orig_px):
        nrm = -nrm
    for t in np.linspace(0.1, 0.9, 25):
        base = p0 + (p1 - p0) * t
        for k in range(0, 130, 2):
            q = base + nrm * k
            if 0 <= q[0] < geo.w and 0 <= q[1] < geo.h and mask_at(*q) >= 0.999:
                widths.append(k)
                break
    assert len(widths) >= 15 and max(widths) <= 112 and min(widths) >= 40, widths
    assert max(widths) - min(widths) >= 8, widths      # not a constant-width band


# ---------------------------------------------------------------- test points
def test_recommended_points_are_walkable_and_geometrically_correct():
    meta = load_meta()
    mj, geo, ll, orig_px, round_px, plan = geometry()
    col = np.asarray(Image.open(COLLIDE))
    det = meta['testPointsDetail']
    for kind in ('inside', 'outside', 'boundary'):
        assert det[kind], kind
        for p in det[kind]:
            x, y = p['x'], p['y']
            assert p['walkable'] and (col[y - 4:y + 5, x - 4:x + 5] == 0).all(), (kind, p)
            inside = gen.point_in_polygon(x, y, orig_px)
            if kind == 'inside':
                assert inside and p['intensity'] == 1.0
            elif kind == 'outside':
                assert not inside and p['intensity'] == 0.0 and gen.dist_to_boundary((x, y), orig_px) > 100
            else:
                assert 0 < p['intensity'] < 1 and inside
    tp = meta['testPoints']
    assert tp['inside'] == [det['inside'][0]['x'], det['inside'][0]['y']]


# ---------------------------------------------------------------- assets
def test_asset_dimensions_alpha_and_source_hashes():
    meta = load_meta()
    assert meta['sourceSha256']['ground'] == sha(GROUND) and meta['sourceSha256']['objects'] == sha(OBJECTS), 'stale: sources changed'
    assert meta['assetSha256'] == {'ground': sha(GROUND_W), 'objects': sha(OBJECTS_W), 'mask': sha(MASK)}
    w, h = meta['map']['w'], meta['map']['h']
    gs, os_, gw, ow = Image.open(GROUND), Image.open(OBJECTS), Image.open(GROUND_W), Image.open(OBJECTS_W)
    assert gw.size == gs.size == (w, h) and ow.size == os_.size == (w, h)
    assert gw.mode == 'RGB' and ow.mode == 'RGBA'
    for y0, y1 in _bands(os_):
        assert np.array_equal(np.asarray(os_.crop((0, y0, w, y1)))[..., 3], np.asarray(ow.crop((0, y0, w, y1)))[..., 3]), 'alpha changed'


def test_pixels_outside_zone_are_byte_identical():
    meta = load_meta()
    mj, geo, ll, orig_px, round_px, plan = geometry()
    inside = gen._poly_canvas(orig_px, geo.w, geo.h, 0)[:geo.h, :geo.w]
    w = geo.w
    gs, os_, gw, ow = Image.open(GROUND), Image.open(OBJECTS), Image.open(GROUND_W), Image.open(OBJECTS_W)
    changed_g = changed_o = 0
    for y0, y1 in _bands(gs):
        out = ~inside[y0:y1]
        a = np.asarray(gs.convert('RGB').crop((0, y0, w, y1)))
        b = np.asarray(gw.crop((0, y0, w, y1)))
        diff = (a != b).any(-1)
        assert not diff[out].any(), f'ground changed outside the zone (rows {y0}-{y1})'
        changed_g += int(diff.sum())
        a = np.asarray(os_.crop((0, y0, w, y1)))
        b = np.asarray(ow.crop((0, y0, w, y1)))
        diff = (a != b).any(-1)
        assert not diff[out].any(), f'objects changed outside the zone (rows {y0}-{y1})'
        assert not (diff & (a[..., 3] == 0)).any(), 'transparent pixels must keep their RGB'
        changed_o += int(diff.sum())
    assert changed_g > 5_000_000 and changed_o > 50_000      # the effect really exists
    assert changed_g <= meta['metrics']['assets']['ground']['changed_pixels']
    assert changed_o <= meta['metrics']['assets']['objects']['changed_pixels']


def test_geometry_layers_and_map_untouched_and_roles_survive():
    for rel in ('docs/map.json', 'docs/img/map_collide.png', 'docs/img/map_terrain.png', 'docs/img/map_ground.png', 'docs/img/map_objects.png'):
        r = subprocess.run(['git', 'diff', '--quiet', 'HEAD', '--', rel], cwd=ROOT)
        assert r.returncode == 0, f'{rel} differs from HEAD'
    mj, geo, ll, orig_px, round_px, plan = geometry()
    gs = Image.open(GROUND)
    pal = np.array(gs.getpalette(), np.uint8).reshape(-1, 3)[:256]
    cls_lut = gen.classify_palette(pal)
    gw = Image.open(GROUND_W)
    full = np.asarray(Image.fromarray(mask_array()).resize((geo.w, geo.h), Image.NEAREST)) == 255
    snow_luma, road_luma, track_luma, water_blue = [], [], [], []
    for y0, y1 in _bands(gs, 1024):
        idx = np.asarray(gs.crop((0, y0, geo.w, y1)))
        out = np.asarray(gw.crop((0, y0, geo.w, y1))).astype(np.float32)
        sel = full[y0:y1]
        L = gen.luma(out)
        cl = cls_lut[idx]
        snow_luma.append(L[sel & (cl == gen.CLS_VEG) & (pal[idx].sum(-1) > 300)][::50])
        road_luma.append(L[sel & (cl == gen.CLS_ROAD)])
        track_luma.append(L[sel & (cl == gen.CLS_TRACK)])
        wsel = sel & (cl == gen.CLS_WATER)
        water_blue.append((out[..., 2] - out[..., 0])[wsel])
    snow, road, track, blue = (np.concatenate(v) for v in (snow_luma, road_luma, track_luma, water_blue))
    assert len(track) > 1000 and len(blue) > 100   # the zone contains no asphalt: grey road rule applies only if some exists
    assert np.median(snow) > 0.78
    if len(road) > 100:
        assert np.median(road) < np.median(snow) - 0.22, 'roads must stay darker than snow'
    assert np.median(track) < np.median(snow) - 0.12, 'tracks must stay darker than snow'
    assert np.median(blue) > 25, 'water must stay blue'


def test_colour_rules_inside_full_winter():
    mj, geo, ll, orig_px, round_px, plan = geometry()
    full = np.asarray(Image.fromarray(mask_array()).resize((geo.w, geo.h), Image.NEAREST)) == 255
    gw, ow = Image.open(GROUND_W), Image.open(OBJECTS_W)
    n = green = 0
    o_n = o_green = o_white = 0
    for y0, y1 in _bands(gw, 1024):
        sel = full[y0:y1]
        g = np.asarray(gw.crop((0, y0, geo.w, y1))).astype(np.int16)[sel]
        n += len(g)
        green += int(((g[:, 1] > g[:, 0] + 20) & (g[:, 1] > g[:, 2] + 20)).sum())
        o = np.asarray(ow.crop((0, y0, geo.w, y1))).astype(np.int16)
        px = o[(o[..., 3] > 0) & sel]
        o_n += len(px)
        o_green += int(((px[:, 1] > px[:, 0] + 6) & (px[:, 1] > px[:, 2] + 10)).sum())
        o_white += int((px[:, :3] >= 236).all(1).sum())
    assert green / n < 0.01, f'green ground pixels in snow: {green / n:.4f}'
    assert o_green / o_n < 0.01, f'green object pixels in snow: {o_green / o_n:.4f}'
    assert o_white / o_n < 0.30, f'objects are flat white: {o_white / o_n:.3f}'


# ---------------------------------------------------------------- determinism
def test_geometry_build_is_deterministic():
    with tempfile.TemporaryDirectory(dir=os.environ.get('TMPDIR')) as td:
        r = subprocess.run([sys.executable, str(ROOT / 'gen/build_winter_zone.py'), '--geometry-only', '--out-root', td],
                           capture_output=True, text=True)
        assert r.returncode == 0, r.stderr
        assert sha(Path(td) / 'docs/img/winter_zone_mask.png') == sha(MASK)
        assert sha(Path(td) / 'gen/winter-zone/selection-smoothed.json') == sha(SMOOTHED)
        assert sha(Path(td) / 'gen/winter-zone/selection-original.json') == SOURCE_SHA256
        m2 = json.loads((Path(td) / 'docs/data/winter-zone.json').read_text(encoding='utf-8'))
        meta = load_meta()
        for k in ('smoothed', 'original', 'testPoints', 'rounding', 'mask', 'map'):
            assert m2[k] == meta[k], k


def test_full_asset_build_is_deterministic():
    if os.environ.get('WINTER_FULL') != '1':
        print('  (skipped: set WINTER_FULL=1)')
        return
    with tempfile.TemporaryDirectory(dir=os.environ.get('TMPDIR')) as td:
        r = subprocess.run([sys.executable, str(ROOT / 'gen/build_winter_zone.py'), '--out-root', td], capture_output=True, text=True)
        assert r.returncode == 0, r.stderr
        for rel in ('docs/img/map_ground_winter.png', 'docs/img/map_objects_winter.png', 'docs/img/winter_zone_mask.png'):
            a, b = Image.open(Path(td) / rel), Image.open(ROOT / rel)
            assert a.size == b.size and np.array_equal(np.asarray(a), np.asarray(b)), rel


if __name__ == '__main__':
    tests = [v for k, v in globals().items() if k.startswith('test_') and callable(v)]
    for t in tests:
        t()
        print('ok', t.__name__)
    print('winter_zone_assets_test OK')
