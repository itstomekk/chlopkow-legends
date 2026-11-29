"""Split the BIJATYKA PODWORKO stage into three parallax layers.

    python gen/brawl/build_farmyard_parallax.py [--review]

Input : docs/img/brawl/stage_farmyard.webp (accepted art, 1280x720, never modified)
Output: docs/img/brawl/farmyard_parallax/{far,church,near}.webp  (lossless WebP, 1280x720)
        gen/brawl/parallax-review/*.png                          (with --review: masks, contact sheet, previews)

Layer contract (drawn back to front, every layer is stretched to 1120x540 in the game):
  far.webp     opaque: sky (original pixels where visible) + a neutral distant tree-line band, filled where hidden.
  church.webp  alpha:  everything between the sky and the fence line: church, churchyard, crosses, poplars, hedges,
                       wheat field, distant houses and tree-line. Areas hidden behind near objects are filled by
                       mirroring neighbouring church-layer texture, never by copying the church.
  near.webp    alpha:  barn, hay bale, both birches, right house + chimney, picket fence, cart, grass and dirt.
Alpha is binary (0/255). With the three layers at neutral offset the composite is the accepted stage, pixel for pixel.

Method: colour rules and fixed geometry, no image generation. Constants below were measured on the accepted art.
Dependencies: numpy, Pillow, scipy.
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage as ndi

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / "docs" / "img" / "brawl" / "stage_farmyard.webp"
OUT_DIR = ROOT / "docs" / "img" / "brawl" / "farmyard_parallax"
REVIEW_DIR = ROOT / "gen" / "brawl" / "parallax-review"

# Renderer contract (mirrors docs/js/brawl.js STAGES.farmyard.parallax).
VIEW_W, VIEW_H, WORLD_W = 960, 540, 1120
CAM_MID = 80
FACTORS = {"far": 0.55, "church": 0.75, "near": 1.0}

GROUND_Y = 374          # first row of grass/dirt (near layer)
CLOUD_MIRROR = 28      # px of a cloud mirrored into the area hidden by an object
RING = 4                # sky pixels this close to an object belong to the object (halo)
HORIZON_Y = 250         # top of the neutral distant tree-line band in the far layer
LEFT_DONOR = (366, 120)     # (x of first donor column, donor width) for holes left of the poplars
BIRCH_X0, BIRCH_X1 = 200, 364   # the left birch crown is one tree, centred on its trunk (x~287): x 205..362
BIRCH_Y0, BIRCH_Y1 = 84, 308
SKY_STEP_X = 589        # the accepted sky has a hard tone step here (left: vertical gradient, right: flat)
SKY_BLEND = (400, 589)  # the left gradient fades into the flat tone over this x range, ending at the step (far layer only)
RIGHT_DONOR = (1017, 80)    # (x of last donor column, donor width) for holes right of the church-yard trees


def disk(radius: int) -> np.ndarray:
    y, x = np.ogrid[-radius:radius + 1, -radius:radius + 1]
    return (x * x + y * y) <= radius * radius


def dilate(mask, n): return ndi.binary_dilation(mask, disk(n))
def close(mask, n): return ndi.binary_closing(mask, disk(n))
def opened(mask, n): return ndi.binary_opening(mask, disk(n))


def keep_big(mask, min_px):
    labels, count = ndi.label(mask)
    if not count:
        return mask
    sizes = ndi.sum(mask, labels, range(1, count + 1))
    keep = np.zeros(count + 1, bool)
    keep[1:] = sizes >= min_px
    return keep[labels]


class Source:
    """Accepted stage and the per-pixel quantities every rule shares."""

    def __init__(self, path: Path = SOURCE):
        self.rgb = np.asarray(Image.open(path).convert("RGB"))
        self.h, self.w = self.rgb.shape[:2]
        i = self.rgb.astype(int)
        self.r, self.g, self.b = i[..., 0], i[..., 1], i[..., 2]
        self.lum = 0.3 * self.r + 0.59 * self.g + 0.11 * self.b
        self.sat = i.max(2) - i.min(2)
        self.yy, self.xx = np.mgrid[0:self.h, 0:self.w]
        self.green = (self.g > self.r + 8) & (self.g > self.b + 15)
        self.white = (self.lum > 185) & (self.sat < 50)


def sky_mask(s: Source):
    """Blue sky and white clouds connected to the top edge (still includes anti-aliasing/ringing next to objects)."""
    cand = ((s.b >= 185) & ((s.b - s.r) >= 25)) | ((s.b >= s.r - 3) & (np.minimum(np.minimum(s.r, s.g), s.b) >= 185))
    labels, _ = ndi.label(cand, structure=np.ones((3, 3)))
    return np.isin(labels, np.unique(labels[0][labels[0] > 0]))


def sky_row_model(s: Source, sky) -> np.ndarray:
    """Median sky colour per row (rows without enough sky inherit the row above)."""
    model = np.zeros((s.h, 3), int)
    last = np.array([163, 201, 245])
    for y in range(s.h):
        row = s.rgb[y][sky[y] & ((s.b[y] - s.r[y]) > 25)]
        if len(row) >= 20:
            last = np.median(row, axis=0).astype(int)
        model[y] = last
    return model


def birch_right_edge(s: Source, sky, core) -> np.ndarray:
    """Per row: x of the last lit leaf of the birch crown (the lit lobes reach x~361, a dark poplar follows).
    Starts at the rightmost pixel of the old lit core and extends over bright leaves; two non-bright pixels end it."""
    edge = np.zeros(s.h, int)
    bright = s.green & (s.lum >= 105) & ~sky
    for y in range(BIRCH_Y0, BIRCH_Y1 + 1):
        xs = np.where(core[y])[0]
        last = int(xs.max()) if len(xs) else 0
        gap = 0
        for x in range(last + 1, BIRCH_X1 + 1):
            if bright[y, x]:
                last, gap = x, 0
            else:
                gap += 1
                if gap > 2:
                    break
        edge[y] = last
    # smooth: a median over 7 rows keeps single leaf pixels from making a ragged cut
    padded = np.pad(edge[BIRCH_Y0:BIRCH_Y1 + 1], 3, mode="edge")
    med = np.array([np.median(padded[i:i + 7]) for i in range(len(edge[BIRCH_Y0:BIRCH_Y1 + 1]))]).astype(int)
    edge[BIRCH_Y0:BIRCH_Y1 + 1] = med
    return edge


def near_mask(s: Source, sky):
    """Pixels that belong to the camera-speed plane."""
    near = s.yy >= GROUND_Y

    # barn (+ hay bale): everything under the red roof line, up to the birch
    sat_red = (s.r > 150) & (s.g < 115) & (s.b < 95) & (s.r - s.g > 60)
    red = ndi.uniform_filter(sat_red.astype(float), size=5) > 0.4
    barn = np.zeros_like(near)
    for x in range(0, 259):
        ys = np.where(red[:, x])[0]
        top = ys[0] if len(ys) else s.h
        barn[(top - 3 if x >= 185 else 0):, x] = True
    near |= barn & ~sky

    # left birch: white trunk and branches + the WHOLE leaf crown (lit right half and the shaded left half are one tree,
    # centred on the trunk), and the hedge at the barn corner. The right edge follows the lit leaves row by row:
    # the crown has lobes beyond x=342 and a poplar stands right behind it.
    core = s.green & (s.lum >= 98) & (s.xx >= 238) & (s.xx <= 342) & (s.yy >= 88) & (s.yy <= 335)
    right = birch_right_edge(s, sky, core)
    crown = s.green & (s.lum >= 40) & ~sky & (s.xx >= BIRCH_X0) & (s.xx <= right[:, None]) & (s.yy >= BIRCH_Y0) & (s.yy <= BIRCH_Y1)
    trunk = s.white & (s.xx >= 262) & (s.xx <= 312) & (s.yy >= 120) & (s.yy <= 372)
    near |= keep_big(ndi.binary_fill_holes(close(crown | core | dilate(trunk, 1), 3)), 200)
    near |= s.green & (s.xx >= 200) & (s.xx <= 300) & (s.yy >= 335) & (s.yy < GROUND_Y)

    # right house: slate roof (sloped left eave, flat ridge), walls, chimney, everything down to the ground
    slate = (np.abs(s.r - s.g) < 9) & ((s.b - s.r) >= 4) & ((s.b - s.r) <= 24) & (s.r > 85) & (s.r < 150) \
        & (s.xx >= 1015) & (s.yy > 150) & (s.yy < 330)
    slate = opened(slate, 1)
    house = np.zeros_like(near)
    for x in range(1034, s.w):
        top = 251 - (x - 1032) * 1.69 if x < 1068 else 188
        house[int(top) - 1:, x] = True
    eave = dilate(slate & (s.xx < 1034), 2)
    brick = (s.r > s.g + 25) & (s.r > s.b + 30) & (s.xx >= 1188) & (s.xx <= 1232) & (s.yy >= 176) & (s.yy <= 232)
    near |= (house | eave | close(brick, 2)) & ~sky

    # right birch
    crown_r = s.green & (s.lum >= 100) & (s.xx >= 1078) & (s.xx <= 1222) & (s.yy >= 80) & (s.yy <= 310)
    trunk_r = s.white & (s.xx >= 1126) & (s.xx <= 1166) & (s.yy >= 190) & (s.yy <= 372)
    near |= keep_big(ndi.binary_fill_holes(close(crown_r | dilate(trunk_r, 1), 3)), 200)

    # picket fence between the barn corner and the house (gaps between the pickets stay in the church layer)
    band = (s.yy >= 318) & (s.yy <= 376) & (s.xx >= 255) & (s.xx < 1032)
    brown = (s.r > s.g + 8) & (s.g >= s.b + 8) & ((s.r - s.b) > 40) & (s.r < 215) & (s.lum < 175)
    near |= keep_big(opened(close(brown & band, 2), 1), 150)
    return near & ~sky


def _pingpong(d, length: int):
    t = np.asarray(d) % (2 * length)
    return np.where(t < length, t, 2 * length - 1 - t)


def church_layer(s: Source, sky, near):
    """Church-layer RGB and alpha: original pixels plus local fill under near objects."""
    rgb = s.rgb.copy()
    alpha = ~near & ~sky & (s.yy < GROUND_Y)

    # 1) thin holes (pickets): nearest clean pixel on the same row
    fence_hole = near & (s.yy < GROUND_Y) & (s.xx >= 300) & (s.xx < 1018) & (s.yy >= 316)
    for y in np.unique(s.yy[fence_hole]):
        clean = np.where(alpha[y])[0]
        holes = np.where(fence_hole[y])[0]
        if not len(clean):
            continue
        pos = np.searchsorted(clean, holes)
        left = clean[np.clip(pos - 1, 0, len(clean) - 1)]
        right = clean[np.clip(pos, 0, len(clean) - 1)]
        pick = np.where(np.abs(holes - left) <= np.abs(right - holes), left, right)
        rgb[y, holes] = rgb[y, pick]
        alpha[y, holes] = True

    # 2) large holes: ping-pong copy of the neighbouring church-layer strip (a donor alpha of 0 leaves sky visible)
    out_a = alpha.copy()
    out_rgb = rgb.copy()
    big = near & (s.yy < GROUND_Y)
    lx, ll = LEFT_DONOR
    rx, rl = RIGHT_DONOR
    for y in range(GROUND_Y):
        xs = np.where(big[y, :lx])[0]
        src = lx + _pingpong(lx - 1 - xs, ll)
        out_rgb[y, xs], out_a[y, xs] = rgb[y, src], alpha[y, src]
        xs = np.where(big[y, rx + 1:])[0] + rx + 1
        src = rx - _pingpong(xs - rx - 1, rl)
        out_rgb[y, xs], out_a[y, xs] = rgb[y, src], alpha[y, src]
    out_a &= s.yy < GROUND_Y
    return out_rgb, out_a


def smooth_sky_step(s: Source, out, base):
    """The accepted sky changes tone in one column (x=SKY_STEP_X): left of it a gradient (lighter towards the bottom
    and the left), right of it flat blue. That straight cut slides visibly when the far layer moves. Fade the left
    gradient into the flat tone of the same row over SKY_BLEND, ending exactly at the step column. Only plain sky
    pixels are touched, so clouds, trees and their anti-aliasing stay as drawn."""
    x0 = SKY_BLEND[0]
    out = out.copy()
    flat = np.full((s.h, 3), np.nan)
    for y in range(s.h):
        px = s.rgb[y, SKY_STEP_X + 3:SKY_STEP_X + 111][base[y, SKY_STEP_X + 3:SKY_STEP_X + 111]]
        if len(px) >= 20:
            flat[y] = np.median(px, axis=0)
    rows = np.where(~np.isnan(flat[:, 0]))[0]
    for c in range(3):                                         # rows without enough plain sky inherit from their neighbours
        flat[:, c] = np.interp(np.arange(s.h), rows, flat[rows, c])
    t = np.clip((np.arange(s.w) - x0) / float(SKY_STEP_X - x0), 0, 1)
    w = t * t * (3 - 2 * t)                                    # smoothstep, 0 at x0, 1 at the step column
    w[SKY_STEP_X + 1:] = 0                                     # the flat side is not touched
    use = base & (w[None, :] > 0)
    blended = out * (1 - w[None, :, None]) + flat[:, None, :] * w[None, :, None]
    out[use] = blended[use]
    return out


def far_layer(s: Source, sky):
    """Opaque back plate: source sky where visible; hidden pixels get a smooth sky (cloud edges are mirrored
    for CLOUD_MIRROR px) and, below the horizon line, a neutral distant tree-line band."""
    model = sky_row_model(s, sky)
    cloud = sky & (s.r > model[:, 0:1] + 35)
    base = sky & ~cloud
    out = smooth_sky_step(s, s.rgb.astype(float), base)
    smooth = np.broadcast_to(model[:, None, :].astype(float), out.shape).copy()   # fallback: median sky of the row
    for sigma in ((3, 240), (3, 60), (3, 16)):   # coarse first, finer overrides where it has support
        weight = ndi.gaussian_filter(base.astype(float), sigma)
        acc = np.stack([ndi.gaussian_filter(out[..., c] * base, sigma) for c in range(3)], -1)
        ok = weight > 0.04
        smooth = np.where(ok[..., None], acc / np.maximum(weight, 1e-6)[..., None], smooth)
    result = np.where(sky[..., None], out, smooth)
    # continue clouds that touch a hidden run by mirroring them a short way into it
    for y in range(s.h):
        hidden = ~sky[y]
        if not hidden.any() or not cloud[y].any():
            continue
        padded = np.concatenate([[False], hidden, [False]])
        starts = np.where(padded[1:-1] & ~padded[:-2])[0]
        ends = np.where(padded[1:-1] & ~padded[2:])[0]
        for st, en in zip(starts, ends):
            for x in range(st, min(en, st + CLOUD_MIRROR) + 1):
                m = 2 * st - 1 - x
                if m >= 0 and cloud[y, m]:
                    result[y, x] = out[y, m]
            for x in range(max(st, en - CLOUD_MIRROR), en + 1):
                m = 2 * en + 1 - x
                if m < s.w and cloud[y, m]:
                    result[y, x] = out[y, m]
    # neutral distant tree-line band (hard stepped edge) below the horizon line, and under the ground
    xs = np.arange(s.w)
    edge = (HORIZON_Y + np.round(5 * np.sin(xs / 37.0) + 3 * np.sin(xs / 13.0 + 1.0))).astype(int)
    t = np.clip((np.arange(s.h) - HORIZON_Y) / float(GROUND_Y - HORIZON_Y), 0, 1)[:, None, None]
    tree = np.array([78, 140, 134]) * (1 - t) + np.array([60, 116, 98]) * t
    below = (np.arange(s.h)[:, None] >= edge[None, :]) & ~sky
    result = np.where(below[..., None], tree, result)
    return np.clip(np.round(result), 0, 255).astype(np.uint8)


def build_layers(source: Source | None = None):
    s = source or Source()
    sky_raw = sky_mask(s)
    near_core = near_mask(s, sky_raw)
    # Sky pixels within RING px of an object carry anti-aliasing / ringing of that object: they travel with it.
    dist, (iy, ix) = ndi.distance_transform_edt(sky_raw, return_indices=True)
    ring = sky_raw & (dist <= RING)
    near_ring = ring & near_core[iy, ix]
    church_ring = ring & ~near_core[iy, ix] & (s.yy < GROUND_Y)
    sky = sky_raw & ~ring
    near = near_core | near_ring
    church_rgb, church_alpha = church_layer(s, sky_raw, near_core)
    church_alpha = church_alpha | church_ring
    far_rgb = far_layer(s, sky)
    near_rgba = np.dstack([s.rgb, (near * 255).astype(np.uint8)])
    church_rgba = np.dstack([church_rgb, (church_alpha * 255).astype(np.uint8)])
    far_rgba = np.dstack([far_rgb, np.full(far_rgb.shape[:2], 255, np.uint8)])
    return {"far": far_rgba, "church": church_rgba, "near": near_rgba}, \
        {"sky": sky, "near": near, "church_alpha": church_alpha, "ring": ring}


def composite(layers, cam=CAM_MID, size=(VIEW_W, VIEW_H)):
    """Reference renderer: same placement formula as docs/js/brawl.js, output size (960, 540)."""
    canvas = Image.new("RGBA", size, (5, 7, 13, 255))
    for name in ("far", "church", "near"):
        layer = Image.fromarray(layers[name]).resize((WORLD_W, VIEW_H), Image.BILINEAR)
        x = round(-CAM_MID - (cam - CAM_MID) * FACTORS[name])
        canvas.alpha_composite(layer, (x, 0)) if x >= 0 else canvas.alpha_composite(layer.crop((-x, 0, WORLD_W, VIEW_H)), (0, 0))
    return canvas


def save_webp(array, path: Path):
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(array, "RGBA").save(path, "WEBP", lossless=True, exact=True, quality=100, method=6)


def write_review(layers, masks, out: Path = REVIEW_DIR):
    """Layer previews on a checkerboard, left/mid/right composites at game scale and a contact sheet."""
    out.mkdir(parents=True, exist_ok=True)
    checker = (np.indices((720, 1280)).sum(0) // 16 % 2)[..., None]
    bg = np.where(checker == 0, 200, 150).astype(np.uint8) * np.ones((1, 1, 3), np.uint8)
    thumbs = []
    for name in ("far", "church", "near"):
        base = Image.fromarray(bg).convert("RGBA")
        base.alpha_composite(Image.fromarray(layers[name]))
        base = base.convert("RGB")
        base.save(out / f"layer_{name}.png")
        thumbs.append(base.resize((640, 360), Image.NEAREST))
    composites = {}
    for label, cam in (("left", 0), ("mid", CAM_MID), ("right", 160)):
        composites[label] = composite(layers, cam).convert("RGB")
        composites[label].save(out / f"composite_{label}.png")
    sheet = Image.new("RGB", (1920, 360 + 360), (20, 24, 36))
    for index, thumb in enumerate(thumbs):
        sheet.paste(thumb, (index * 640, 0))
    sheet.paste(Image.fromarray(Source().rgb).resize((480, 270), Image.BILINEAR), (0, 360))
    for index, label in enumerate(("left", "mid", "right")):
        sheet.paste(composites[label].resize((480, 270), Image.BILINEAR), (480 * (index + 1), 360))
    sheet.save(out / "contact_sheet.png")
    (out / "layer_masks.json").write_text(json.dumps({k: int(v.sum()) for k, v in masks.items()}), encoding="utf-8")


def build(write=True, review=False):
    layers, masks = build_layers()
    if write:
        for name, array in layers.items():
            save_webp(array, OUT_DIR / f"{name}.webp")
    if review:
        write_review(layers, masks)
    return layers, masks


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--review", action="store_true", help="also write masks/contact sheet/previews to gen/brawl/parallax-review")
    args = parser.parse_args()
    build(review=args.review)
    print(f"wrote {OUT_DIR}")
