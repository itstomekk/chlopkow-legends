# Winter region pilot

Status: locally implemented and focused-verified. No commit, push, merge or deployment.

## Scope

Worktree: `C:/Users/Lenovo/Hermes/projects/games/arek-w-chlopkowie-winter`, branch `feat/winter-zone-local`, based on `4eeb49a`.

Use Tomek's exact exported `zima` polygon from `C:/Users/Lenovo/OneDrive/---temporary---/edits.json`. Keep the original export byte-identical in `gen/winter-zone/selection-original.json`. A new editor-compatible export is `gen/winter-zone/selection-smoothed.json`.

This is a bounded visual/audio experiment, not the implementation or rejection of the earlier east-to-west winter-front idea. No season scheduler, permanent-world rule, story trigger, sledding mission, voice acting, collision or save changes are included.

## Geometry and assets

`gen/build_winter_zone.py` rounds each corner with a quadratic Bezier. Tangent distance is capped at 60 map-art pixels and 20% of each adjoining edge. This avoids shrinking the whole selected region. The output has 380 vertices, maximum deviation 12.01 art pixels and zero self-intersections. Metadata records original/smoothed areas and corner caps. Small geometric bulges at concave corners are clipped out of the painted pack: no painted pixel lies outside the original selection.

The irregular transition is 60–100 art pixels wide and lies inside the selection. It uses pixel-art dithering rather than a blur. Ground and object alternatives are separate PNGs; source map images, terrain, collision and map.json are not rewritten. Source pixels and object alpha outside the region are unchanged. Forests baked into ground are recoloured by their palette class; object sprites get separate snow treatment. Water and tracks remain distinct.

The mask is 1286x1773 for a 5143x7091 map. Runtime indexes by `floor(x/map.w*mask.w)` and the corresponding y ratio, never a rounded integer scale. Metadata also validates exact map dimensions, scale and bbox before the pack is applied.

## Runtime

`docs/js/winter-zone.js` returns immediately unless `winter=1`. `game.js` calls the optional loader once; a missing asset or incompatible map rejects the entire pack and keeps the original map. The control URL requests no winter metadata/mask/images and creates no winter diagnostics or hooks.

Enabled effects: geographically masked falling snow; movement-only footprints that fade; synthesized wind and foot crunches. Existing K/music mute also mutes winter audio; audio is unlocked by an input gesture. Indoors/title/hidden documents suppress winter sound. Reduced-motion mode keeps static winter artwork without falling flakes. No downloaded audio or new license dependency.

## Local preview

Loopback-only static server on port 6906, serving this worktree's `docs/` only. Left running intentionally for Tomek's playtest.

- Snow interior: http://127.0.0.1:6906/index.html?winter=1&play=world&dev=1&x=3601&y=4301
- Transition: http://127.0.0.1:6906/index.html?winter=1&play=world&dev=1&x=2921&y=4481
- Original control: http://127.0.0.1:6906/index.html?play=world&dev=1&x=3601&y=4301

Throwaway saves and no production score/arrival writes. If the server has ended, run `python -m http.server 6906 --bind 127.0.0.1 --directory docs` from the worktree.

## Verification

- `WINTER_FULL=1 C:/Python314/python.exe test/winter_zone_assets_test.py`: all 14 tests passed, including a real full regeneration into a temporary output root and exact pixel determinism.
- `node --test test/winter_zone_runtime_test.cjs`: five tests, covering flag gating, atomic load/failure, stale geometry rejection, mask bounds, footprints and indoor/title/visibility suppression.
- Isolated Firefox browser regression: inside/outside/boundary, actual key-driven movement, footprints/crunch, running AudioContext and positive real gain, existing K mute, actual church entry, normal URL, 390x844 reduced-motion view and a deliberate missing-mask 404 with a still-playable normal-map fallback. No unexpected HTTP failures or page errors. Registered both new Python tests in `test/run_all.py`.
- axe-core 4.10.3 WCAG2A/AA + WCAG2.1AA audit at desktop/mobile: enabled and control results identical. Both retain the existing `meta-viewport` finding. No claim of full game accessibility.
- Existing forest shade, church and site metadata regressions passed through the isolated runner, using Firefox in place of Chromium on this host.
- JS syntax and `git diff --check` passed. Full game suite was not run.

Browser evidence: `gen/winter-zone/browser/winter-{inside,edge,outside,interior,mobile}.png`. Offline comparisons: `gen/winter-zone/review/*_before_after.png`.

## Remaining visual/product decisions

This is a pilot, not approved final artwork. Snow dithering is conspicuous close up; the existing field/forest material edges still read as angular patches even though the region outline is rounded. Ground winter PNG is approximately 19 MB RGB: unsuitable for an unreviewed production/mobile release without a loading/memory pass. The wind/crunch graph was exercised, not judged through a physical speaker. The earlier advancing front and future sled/horse-sleigh activities remain separate design work.
