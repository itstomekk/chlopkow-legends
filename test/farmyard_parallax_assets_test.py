"""Farmyard parallax layers: alpha, exact neutral composite, church integrity, coverage, reproducible build.

Pure Python (no browser). From the project root:
    python test/farmyard_parallax_assets_test.py
Runs the generator in memory and compares it with the committed WebP files (takes ~30 s).
"""
import importlib.util
import subprocess
import sys
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "gen" / "brawl" / "build_farmyard_parallax.py"
OUT = ROOT / "docs" / "img" / "brawl" / "farmyard_parallax"
SOURCE = ROOT / "docs" / "img" / "brawl" / "stage_farmyard.webp"
REVIEW = ROOT / "gen" / "brawl" / "parallax-review"
FAILS = []


def check(ok, msg):
    print(("OK   " if ok else "FAIL ") + msg)
    if not ok:
        FAILS.append(msg)


def rgba(name):
    return np.asarray(Image.open(OUT / f"{name}.webp").convert("RGBA"))


spec = importlib.util.spec_from_file_location("farmyard_parallax_builder", SCRIPT)
builder = importlib.util.module_from_spec(spec)
spec.loader.exec_module(builder)

source = np.asarray(Image.open(SOURCE).convert("RGB"))
far, church, near = rgba("far"), rgba("church"), rgba("near")

check(far.shape == church.shape == near.shape == (720, 1280, 4) and source.shape == (720, 1280, 3), "all layers and the source are 1280x720")
check(bool((far[..., 3] == 255).all()), "far is an opaque plate")
for name, layer in (("church", church), ("near", near)):
    values = set(np.unique(layer[..., 3]).tolist())
    check(values == {0, 255}, f"{name}: hard alpha edges, values {sorted(values)}")

# the accepted stage stays untouched and is reproduced exactly by the neutral stack
composite = Image.alpha_composite(Image.alpha_composite(Image.fromarray(far), Image.fromarray(church)), Image.fromarray(near))
comp_rgb = np.asarray(composite)[..., :3]
differs = (comp_rgb != source).any(2)
# The one intended change: the accepted sky has a hard tone step at x=589 (see smooth_sky_step); the far plate fades
# the left gradient into the flat tone over x=400..589. Everywhere else the neutral stack is the accepted art, pixel for pixel.
sky_zone = np.zeros_like(differs)
sky_zone[:260, builder.SKY_BLEND[0]:builder.SKY_STEP_X + 1] = True   # rows down to the far plate's horizon band
outside = int((differs & ~sky_zone).sum())
check(outside == 0, f"far + church + near at the neutral offset equals stage_farmyard.webp pixel for pixel outside the sky blend ({outside} differing)")
inside = np.abs(comp_rgb.astype(int) - source.astype(int))[differs & sky_zone]
check(len(inside) > 0 and int(inside.max()) <= 60, f"sky blend only softens the tone (max channel change {int(inside.max()) if len(inside) else 0} <= 60, cloud edges included)")
check(not (differs & sky_zone & (near[..., 3] == 255)).any() and not (differs & sky_zone & (church[..., 3] == 255)).any(), "sky blend never touches church or near pixels")

# the sky has no hard tone step any more (the accepted art has one in column 589)
def tone_step(img, cx):
    out = []
    for y in range(235):
        lo, hi = img[y, cx - 9:cx].astype(float), img[y, cx + 1:cx + 10].astype(float)
        plain = (np.abs(lo - lo.mean(0)).sum(1) < 40).all() and (np.abs(hi - hi.mean(0)).sum(1) < 40).all() and (near[y, cx - 9:cx + 10, 3] == 0).all() and (church[y, cx - 9:cx + 10, 3] == 0).all()
        if plain:
            out.append(float(np.abs(lo.mean(0) - hi.mean(0)).sum()))
    return float(np.median(out)), len(out)
src_step, n_src = tone_step(source, builder.SKY_STEP_X)
far_step, n_far = tone_step(far[..., :3], builder.SKY_STEP_X)
check(n_far >= 100 and src_step > 12, f"accepted sky really has the step ({src_step:.1f} over {n_src} plain rows)")
check(far_step < 5 and far_step < src_step / 3, f"far plate: tone step across x=589 gone ({far_step:.1f} vs {src_step:.1f} in the accepted art)")

# birch: the whole crown is one object on the near layer (lit right half, shaded left half, lobes up to x~361)
near_a = near[..., 3] == 255
church_a = church[..., 3] == 255
green_lit = (source[..., 1].astype(int) > source[..., 0].astype(int) + 8) & (source[..., 1].astype(int) > source[..., 2].astype(int) + 15)
lum = 0.3 * source[..., 0] + 0.59 * source[..., 1] + 0.11 * source[..., 2]
from scipy import ndimage as ndi
box_b = (slice(140, 300), slice(236, 341))   # right of x=341 a dark poplar with its own highlights stands behind the crown
bright_b = green_lit[box_b] & (lum[box_b] >= 105)
check(bright_b.sum() > 3000 and float(near_a[box_b][bright_b].mean()) > 0.97, f"birch: bright leaves are on the near layer ({float(near_a[box_b][bright_b].mean()):.3f} of {int(bright_b.sum())})")
check(bool(near_a[224, 340:356].all()), "birch: the lower right lobe (x 340..356 at y=224) is on the near layer, not cut at x=342")
hug = ndi.binary_dilation(near_a, iterations=2) & green_lit & (lum >= 98) & ~near_a
hug_box = hug[100:300, 200:360]
lab_h, n_h = ndi.label(hug_box, structure=np.ones((3, 3)))
big_h = [int((lab_h == i).sum()) for i in range(1, n_h + 1) if (lab_h == i).sum() >= 25]
check(not big_h, f"birch: no bright leaf cluster is left behind on the church layer along the crown ({big_h})")
check(float(near_a[130:200, 215:240][green_lit[130:200, 215:240]].mean()) > 0.9, "birch: the shaded left half of the crown moves with the lit half")
head = subprocess.run(["git", "show", "HEAD:docs/img/brawl/stage_farmyard.webp"], cwd=ROOT, capture_output=True)
check(head.returncode != 0 or head.stdout == SOURCE.read_bytes(), "stage_farmyard.webp is byte-identical to the committed accepted art")

# church: present once, intact, not duplicated into hidden areas
box = (slice(145, 295), slice(780, 915))
patch = source[box].astype(int)
church_alpha = church[..., 3] == 255
check(bool(church_alpha[box].mean() > 0.6) and bool((near[box][..., 3] == 0).all()), "church box is church-layer art, nothing of it on the near layer")
church_px = church_alpha[box]
same = (church[box][..., :3].astype(int) == patch).all(2)
check(bool(same[church_px].all()), "church-layer pixels in the church box equal the accepted art")
best = None
church_rgb = church[..., :3].astype(int)
for dx in range(-420, 421):
    if abs(dx) < 30:
        continue
    x0 = 780 + dx
    if x0 < 0 or x0 + 135 > 1280:
        continue
    cand = church[145:295, x0:x0 + 135]
    live = church_px & (cand[..., 3] == 255)
    if live.sum() < 800:
        continue
    mad = np.abs(cand[..., :3].astype(int) - patch)[live].mean()
    best = mad if best is None else min(best, mad)
check(best is None or best > 18, f"no second copy of the church anywhere in the church layer (closest shifted copy differs by {best:.1f}/255)")

# continuity behind the fence and under every near object
band = church[300:374]
check(bool((band[..., 3] == 255).all()), "church layer is opaque from y=300 to the ground line: nothing to see through fence gaps or behind near objects")
near_a = near[..., 3] == 255
check(bool(near_a[374:].all()), "grass and dirt (y >= 374) are fully on the near layer")
gaps = int((~near_a[335:372, 320:1000]).sum())
check(gaps > 2000, f"fence gaps are real see-through areas on the near layer ({gaps} px)")
holes = near_a & (np.arange(720)[:, None] < 374) & ~church_alpha
check(int(holes[262:].sum()) == 0, "below the horizon (y >= 262) every pixel hidden by a near object has church-layer fill")
check(int(holes[:262].sum()) < 30000 and bool((far[..., 3] == 255).all()), f"above the horizon only sky is left behind near objects ({int(holes[:262].sum())} px, far plate is opaque there)")

# coverage at both ends of the camera range, renderer formula x = -80 - (cam - 80) * factor
for cam in (0, 80, 160):
    for name, factor in builder.FACTORS.items():
        x = round(-builder.CAM_MID - (cam - builder.CAM_MID) * factor)
        check(x <= 0 and x + builder.WORLD_W >= builder.VIEW_W, f"cam {cam}: {name} spans {x}..{x + builder.WORLD_W} over the 0..960 view")
check(builder.FACTORS == {"far": .55, "church": .75, "near": 1.0}, "factors match the plan")

# review artefacts and reproducibility (the review images are not in git: write them when missing)
REVIEW_FILES = ("contact_sheet.png", "composite_left.png", "composite_mid.png", "composite_right.png")
if not all((REVIEW / name).exists() for name in REVIEW_FILES):
    builder.write_review(*builder.build_layers(), out=REVIEW)
for name in REVIEW_FILES:
    ok = (REVIEW / name).exists() and Image.open(REVIEW / name).width >= 960
    check(ok, f"review artefact {name} exists")
for name in ("composite_left.png", "composite_mid.png", "composite_right.png"):
    check(Image.open(REVIEW / name).size == (960, 540), f"{name} is game scale 960x540")
layers, _ = builder.build_layers()
for name, built in layers.items():
    check(np.array_equal(built, rgba(name)), f"generator output equals committed {name}.webp (reproducible)")

print("\nFAILED: " + "; ".join(FAILS) if FAILS else "\nPASS: farmyard parallax assets")
sys.exit(1 if FAILS else 0)
