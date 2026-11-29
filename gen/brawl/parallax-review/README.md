# Farmyard (PODWORKO) parallax - review pack

Approved by Tomek on 2026-11-29 ("paralaksa ok") after the A/B film at factors .55/.75/1.0, and shipped to `main`. Review stills, GIF and MP4 stay local (gitignored).

## What it is

BIJATYKA, stage PODWORKO / FARMYARD only. The accepted art `docs/img/brawl/stage_farmyard.webp` (1280x720, untouched) is split into three
lossless layers in `docs/img/brawl/farmyard_parallax/`, drawn back to front and stretched to 1120x540 (view 960x540, world 1120, camera 0..160, start 80):

| layer | file | camera factor | content |
|---|---|---|---|
| far | `far.webp` (opaque) | 0.55 | sky and clouds, neutral distant tree-line band |
| church | `church.webp` (alpha) | 0.75 | church, churchyard, crosses, poplars, hedges, wheat, distant houses |
| near | `near.webp` (alpha) | 1.00 | barn, hay bale, both birches, right house, picket fence, cart, grass and dirt |

Placement: `x = -80 - (cam - 80) * factor`. The near layer therefore sits exactly where the flat image sits (`x = -cam`), so fighters
(drawn at `x - cam`) keep their feet on the same ground. Biggest relative slide: church vs near 20 game px (about 23 art px), far vs near 36 (about 41), far vs church 16.

## Launch and compare

```
python -m http.server <free-port> --bind 127.0.0.1 --directory docs      # from the worktree root
# open http://127.0.0.1:<free-port>/index.html , walk to the BIJATYKA flag (south-west), choose PODWORKO
```

- Lobby checkbox **PARALAKSA** (EN: PARALLAX). Default on; default off when the system asks for reduced motion. Saved in `ark_brawl_opts_v1` as `parallax`.
- **F2** during a fight toggles it live (same camera and world; only the scenery changes). Other stages ignore the option.
- Layers are fetched only after the farmyard is selected (or a fight starts there) and only with the option on. If any layer fails to load, the whole scene is the original art.

## Frozen fighters

An ice hit no longer draws a rectangle: the frozen fighter gets a pale-blue outline (the sprite silhouette nudged 4 art px each way, behind the sprite) and a blue tint over it. `test/brawl_frozen_look_test.py` fails on the old build (it fills and strokes a 60x110 box) and passes now; screenshot `frozen_silhouette.png`.

## Files in this folder

The review images, GIF and MP4 are not in git (left out at the 2026-11-27 integration; they stay on branch `feat/brawl-farmyard-parallax`). Regenerate them with `python gen/brawl/build_farmyard_parallax.py --review`, `gen/brawl/record_parallax_demo.py` and the two browser tests.

| file | what |
|---|---|
| `contact_sheet.png` | top: far / church / near on a checkerboard; bottom: original stage, then composites at camera 0 / 80 / 160 |
| `layer_far.png`, `layer_church.png`, `layer_near.png` | each layer on a checkerboard, 1280x720 |
| `composite_left.png`, `composite_mid.png`, `composite_right.png` | layers only, game scale 960x540 at camera 0 / 80 / 160 (no fighters) |
| `demo_ab.mp4`, `demo_ab.gif` | A/B clip recorded from the real game canvas (about 12 s each): the same scripted keys for P1 (run right, attack, run left) against a CPU opponent (easy, seeded random), PARALLAX ON first, then OFF (flat). The two fights are similar but not identical (the CPU reacts), so compare the scenery, not the fight. Badge bottom-left is added afterwards |
| `still_on_*.png`, `still_off_*.png` | real in-game frames with fighters and HUD (`left` exists only if the camera got to its left end in the clip) |
| `test_farmyard_desktop.png`, `test_farmyard_mobile.png` | screenshots written by `test/brawl_parallax_test.py` (1280x720 and 390x844) |
| `demo_ab_camera.json` | camera position per frame of the clip (ON run, then OFF run); both reach 0 and 160 |
| `layer_masks.json` | pixel counts of the generator's masks |

## Regenerate

```
python gen/brawl/build_farmyard_parallax.py --review      # layers + review images, ~30 s, needs numpy, Pillow, scipy
ARK_URL=http://127.0.0.1:<port>/index.html python test/isolated_browser_runner.py gen/brawl/record_parallax_demo.py    # clip + stills, needs ffmpeg
```

Tests (browser ones only through the isolated runner, never bare):

```
python test/farmyard_parallax_assets_test.py
ARK_URL=http://127.0.0.1:<port>/index.html python test/isolated_browser_runner.py test/brawl_parallax_test.py
```

## Limits

- The art is stretched 1280 -> 1120 px wide (x0.875; before: x0.75) and the arena is 160 game px wider than the old fixed frame.
- Areas hidden behind near objects are filled by mirroring neighbouring church-layer strips (no church copy). They show only in a band of at most about 51 art px at the camera extremes.
- Hard alpha in the files, but the browser smooths when scaling, so silhouette edges are slightly soft.
- Sky pixels within 4 px of an object belong to that object (the source has ringing halos); the source sky has a pre-existing tone step at x ~ 589.
- Lossless layers weigh 65 + 754 + 835 KB (the flat stage: 162 KB). They load only on the farmyard.
- The source sky has a vertical tone step at x ~ 589 (original art); with the far layer sliding it is faintly visible near the top centre.
- Camera only follows human fighters, so parallax needs horizontal movement; nothing moves with the cursor.
