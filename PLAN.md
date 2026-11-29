# PLAN — Arek w Chłopkowie

## Current local feedback worktree (2026-10-18)

This copy is `feat/games-playtest-feedback` at `C:/Users/Lenovo/Hermes/projects/games/chlopkow-legends-games-feedback`, not the canonical checkout. Older release entries below are inherited history, not this worktree's status.

- [x] Sprint camera and all twelve Liquid War maps are implemented and independently verified. The camera anchors the rear human, including idle/slow play and CPUs already finished; distant players keep edge markers. The generator opens terrain walls and widens team routes to at least seven cells while keeping one connected region and leaving village map/collision PNGs unchanged.
- [x] `liquid_open_maps_test.py`, `sprint_camera_test.py`, `sprint_board_test.py` and `liquid_board_test.py` passed. Liquid War measured 8000 fighters, 2.29 ms average tick, 2.80 ms p95. New tests are registered in `test/run_all.py`.
This copy is `feat/tanks-playtest-feedback` at `C:/Users/Lenovo/Hermes/projects/games/chlopkow-legends-tanks-feedback`, not the canonical checkout. Older release entries below are inherited history, not this worktree's status.

- [x] Artillery feedback is implemented: explained score-based draft, 28 Polish weapon names/descriptions with distinct SVG icons, readable system font, viewport-sized battlefield, real fullscreen, mouse/touch aiming, wind controls and improved tractor artwork. Power remains 0..100; classic draft, ten volleys and four total moves remain intact.
- [x] 109 Node contracts passed through `test/tanks_unit_test.py`. `tanks_test.py` passed in Firefox and Chromium, including real fullscreen, mouse projection, complete match, CPU and mobile controls. `tanks_loading_test.py` passed. Parent corrected two seed/timing errors in the test: backward aim outside the canvas and asynchronous inspection after an instant shot finished.
This copy is `feat/sanki-playtest-feedback` at `C:/Users/Lenovo/Hermes/projects/games/chlopkow-legends-sanki-feedback`, not the canonical checkout. Older release entries below are inherited history, not this worktree's status.

- [x] Sled feedback is implemented: hills K-70/100/140, actively held lean with visible pose/gauge, fixed rider camera, stronger measurable wind, drifting snow and contact/air/landing sound effects. Advertising boards removed. Village music is suppressed only while the sled is open; its saved preference is unchanged and music resumes on exit.
- [x] `sanki_physics_test.js`, isolated `sanki_board_test.py` and `board_music_isolation_test.py` passed. Default hill measured 115.7 m / 4.79 s vs baseline 66.3 m / 3.31 s. Real keyboard/mouse/touch lean, windsock/snow direction and nonzero effects audio with music suppressed were verified. Metrics and screenshots: `gen/sanki-feedback/`, parent screenshots: `gen/parent-review/`.
- [x] Serve the verified builds through the local hub `http://127.0.0.1:8826/`; all 14 launcher links and exact served feedback bytes verified.
- [ ] Await Tomek's hands-on playtest. Integration/publication requires a separate explicit request. No commit, push, merge or deploy performed.

## Last completed phase: audit, bigger map, minigame overhaul (2026-09-27)
- [x] Audit code and repo; fix the skeet stub, the Sołtys/signboard clash, missing bridges and the boxed-in spawn (details in HANDOFF.md)
- [x] Map enlarged to 3897×2698 px via `osm/geo.py`; all hand-placed spots converted with `legacy_i()`
- [x] Minigames rewritten in `docs/js/minigames.js`: medals, records, retry, race ghost + off-track slowdown, tiring pig, telegraphed dog lunges, working shooting gallery
- [x] `test/run_all.py`: 10/10 pass locally and on the live site

The previous phase's plan (village assets + cemetery archive) is in `_archive/2026-09-27_PLAN-village-assets.md`.

## Active phase: Chłopków Bolonia, staged local integration

### Release 2026-11-27: CHŁOPKÓW LEGENDS

- [x] Rebrand, intro falcon, sprint/Liquid War fixes, CZOŁGI, BITWA O STODOŁĘ greybox, winter zone integrated one commit each; repository renamed to `chlopkow-legends` with a redirect repo at the old name.
- [ ] Next integration: `feat/sanki-playtest-feedback` (board.js conflict), `feat/brawl-farmyard-parallax` (brawl.js conflict, drop review frames), `feat/map-memory` (game.js conflicts, regenerate tiles).

### Local winter pilot (2026-10-27)

- [x] Preserve Tomek's exact `edits.json` / `zima` selection and produce a separately rounded, editor-compatible export. This pilot does not decide the future east-to-west winter front or season triggers.
- [x] Implement local `feat/winter-zone-local` worktree, based on `4eeb49a`: rounded boundary, inside-only feather, separate snowy ground/object layers, snowfall, footprints and synthesized winter sound. Opt-in `?winter=1`; no commit or publication.
- [x] Verify all 14 geometry/asset tests with full deterministic regeneration, five Node runtime tests and isolated Firefox behavior on desktop/mobile, including normal URL and missing-mask fallback. Review screenshots; keep visual polish and production loading/memory review open. Details: `plans/2026-10-27-winter-zone.md`. Full game suite not run.

### Safe release batch (2026-10-18)

- [x] Separate the completed ZOSIA, WAJPER/Frodo companion, ERNEST captain-cap and church-stage changes from the dirty canonical checkout into a clean worktree based on `origin/main` (`f713a98`). Preserve local work and exclude private reference photos, SANKI, map tiling, unfinished parallax and promotional experiments.
- [x] Register all six new ZOSIA/dog regressions without dropping the existing Liquid War, devtools or LF2 tests.
- [x] Pass the integrated 66-test suite and independent code review. Full `run_all` 66/66 on 2026-10-18 against the local server of this worktree (including new ZOSIA/dog tests, Liquid War, devtools and LF2 physics). Review found one real bug (inherited object keys accepted as `?dog=` values); fixed test-first in `ce68531`.
- [ ] Publish the verified batch and confirm the exact GitHub Pages build and live asset bytes.


- [x] Add a public arrival log alongside Nostr chat (2026-10-05): five varied Polish greetings, turquoise timestamped single-line notices, one event per document visit, minimized-panel publication, bounded stable-event retries, and public-name disclosure. Focused arrival/chat/branding/selector/Sołtys/save-migration tests passed; real pinned nostr-tools signing and delivery between two isolated browsers verified with zero public test writes. `run_all.py` now isolates public Nostr for all regression browsers. `save_name_test.py` still reproduces its pre-existing save/load race, observed before feature changes; no full-suite green claimed. Tomek authorized narrow commit/push. Design: `plans/2026-10-05-arrival-log.md`. Published feature commit `296701c`; GitHub Pages exact-head build succeeded and both live scripts match the tested source. Focused arrival and real-signature/two-client controlled-transport tests passed against the live site as well.

The complete requested roadmap, coordinates, prerequisites and release gates are in
[`plans/2026-09-27-chlopkow-bolonia-roadmap.md`](plans/2026-09-27-chlopkow-bolonia-roadmap.md).
The old coordinates refer to the 3897×2698 map before northern expansion; use
`pre_expansion_i()` rather than copying their y values into the expanded map.

- [x] Rename remote repository and establish old Pages URL redirect (remote metadata only).
- [x] Locally integrate expanded map, Irenka/Kuba sprites, car, Nostr overlay,
      cemetery art, NPC randomization and minigame tuning; earlier local test suite 11/11.
- [x] Fast-forward local `main` to `origin/main` at `54fc9ce`, then publish tested gameplay release `ba64220` to `main`/GitHub Pages. Local and live suites: 11/11; targeted chat/world-life/metadata/core checks passed. Pending feature batches remain below.
- [ ] Batch A: README in Polish with separate developer guide, refreshed HTML metadata,
      linear music slowdown beginning at 0.3×, player name + Nostr signature,
      and small terrain-specific walking speeds.
- [x] Batch A partial: Polish player-facing README, English DEVELOPMENT.md,
      HTML description/Open Graph metadata and updated favicon; focused metadata test passed.
- [x] Compress the existing Polka Dziadek chiptune asset to mono Ogg Opus for the game (356 KB, down from 1.43 MB); archive the WAV source outside `docs/audio/`.
- [x] Download five requested YouTube sources as final mono Ogg Opus files below 500 KB each; the printed Polka Dziadek is now the entrance-screen track alone and village/field share a random default playlist, with a linear 0.4x-1.3x activity tempo. Duplicate MP3/Opus variants were removed from `docs/audio/` and source files archived; nothing is published until rights and final track selection are reviewed.
- [ ] Batch B: Kasia's 10/15 mushrooms, Sołtys as farmer at old-map (1887,1237),
      relocated shrine/school, pond, second shop and richer varied dialogue.
- [ ] Batch C: Michał and Kuba at a target range, duck hunt, pitchfork throw,
      boundary wrap, diagonal Arek/Frodo animations and art QA.
- [ ] Map editor (local tool in `editor/`, edits in `osm/edits.json` applied by the
      generator, satellite basemap, extensible tool registry). Design and ordered worker
      tasks E1–E7: [`plans/2026-09-28-map-editor.md`](plans/2026-09-28-map-editor.md).
- [x] A0 audit (2026-10-02): architecture + asset audit in
      [`plans/2026-10-02-architecture-asset-audit.md`](plans/2026-10-02-architecture-asset-audit.md);
      review sheet builder `gen/build_asset_review.py` (output gitignored `asset-review/`).
      Three safe fixes applied locally (save loss for "Arek" name, clouds in interiors,
      duplicate collide decode). Waiting for Tomek's asset labels before A1.
- [x] J12 satellite uncertainty review: portable HTML with six source crops, marked yard context,
      saved decisions/notes, JSON import/download and Copy JSON with manual clipboard fallback (`gen/build_yard_evidence_review.py`). Supplied decisions can be preloaded with `--decisions`.
- [x] Integrate Tomek's five accepted J12 categories / omit one skipped object: three small bushes, truck, grain silo, two hedge segments and three exact field-art bales. Ten safe y-sorted static props, runtime collision; no shared map rewrite. Decision snapshot and details: `plans/j12-yard-props.md`. Focused prop/copy/HUD/church/Frodo/save tests pass locally; not deployed.
- [x] Prefer chickens/dogs around dense `yard_building` clusters, with some rural scatter; preserve 81 animals / 12 chickens / 7 dogs and stable identities/saves. `test/farmyard_animals_test.py` and existing `animals_test.py` pass against the integrated props build. Parent observed five chickens and one dog near J12 with the fixed test seed; older saved positions are preserved.
- [x] Redraw hay bales as horizontal cylinders, with straight barrel sides and a complete round end. The same six-colour 24x16 bitmap is used by rolling field bales and stationary J12 props. New bitmap/contour regression and real renderer/hero/Frodo pushing tests pass; current map's 83 field bales and coordinates remain unchanged by this redraw. Release scope is approved, excluding private references and future-feature sketches. Full regression 40/40 green on 2026-10-04 (after fixing the forest-shade harness's random-start assumption and filtering the known Nostr WebSocket-close race in features_test). Tomek decided: publish ONE combined push once the parallel Polonia branding session finishes (it shares docs/index.html, README, DEVELOPMENT, run_all.py). Pushed to origin/main as 0be5f2d on 2026-10-04 (40/40 green).
- [ ] Asset consistency, **planning stage**: refine the existing pixel-art look, with
      Tomek choosing which existing assets are style anchors and which need changes.
      GPT Luna's first asset-style task is A0 (safe inventory + review sheet); wait for
      Tomek's labels before a style guide, generation or implementation. Ordered
      gates A0–A4: [`plans/2026-09-28-asset-style-roadmap.md`](plans/2026-09-28-asset-style-roadmap.md).
- [x] Canonical Luna queue implementation: P10 and D01–D05 are verified and fast-forwarded into local `main` at `e93ed11` (not pushed or deployed). D05 is one `home-example` outdoor pilot; do not scale it without Tomek's acceptance.
- [x] E01 session-only participant/input model is implemented on `luna/2026-09-30-phase-de` (`771aced`); E02 has a playable two-key race prototype and focused tests, with the full integrated suite currently running. Await Tomek's playability review before any additional competition modes.
- [ ] Z00: after E02 review, finish local test integration/quality audit, update verified handoff, and do not push/deploy without explicit permission.
- The unified queue remains [`plans/2026-09-28-unified-luna-execution-plan.md`](plans/2026-09-28-unified-luna-execution-plan.md); previous G0–G9 is historical context. Nostr scores and mass-populating houses remain deferred.
- [x] Publish the current playable batch and verify the Pages build at `ba64220` plus 11/11 tests against the public site. Future batches need their own release gates and fresh remote fetch.
- [x] Character selector and sprite batch for Arek, Marcin, Damian, Edytka and Renik are live at `d34ff94`. Local follow-up: rebuilt Patryk's NPC sprite from four private reference photos; not deployed.
- [x] BERCIK sprites, playable selector entry and reachable visitable NPC in J12 integrated and verified locally. GPT Luna implementation/asset pipeline, parent review fixes, focused desktop/mobile tests and PL/EN dialogues passed. No commit/push/deployment; full-suite pass not claimed after parent tool timeout.

Use GPT Luna for narrow implementation tasks and Sol for architecture, integration,
review and deployment. No unverified allegations about identifiable village residents.
