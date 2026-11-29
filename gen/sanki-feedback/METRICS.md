# SKOKI NA SANKACH — playtest feedback pass (2026-10-18), measured

Baseline = `sanki-core.baseline.js` (copied before any edit), new = `docs/js/boards/sanki-core.js`. Same 70 Hz physics step, seed 3, wind 0, best CPU autopilot.
Reproduce: `node test/sanki_physics_test.js [core.js]` (baseline run: 16 FAIL, new: 0), `node gen/sanki-feedback/measure.js [core.js]`, `node gen/sanki-feedback/design.js K HS [factors]`
(solves the inrun length for a hill), browser: `ARK_URL=http://127.0.0.1:8832/index.html python test/isolated_browser_runner.py test/sanki_board_test.py` (last output: `last_run.txt`, screenshots: `screens/`).

| | baseline | new |
|---|---|---|
| hills (K / HS) | 40/46, 60/68, 120/137 | 70/80, 100/115, 140/160 |
| default hill best flight (distance / air time) | 66.3 m / 3.31 s | 115.7 m / 4.79 s (x1.74 / x1.45) |
| smallest hill | 44.7 m / 2.73 s | 79.9 m / 3.86 s |
| biggest hill | 137.9 m / 5.66 s | 159.2 m / 6.06 s |
| inrun length (default hill) | 33.3 m | 61.5 m (takeoff 66.9 -> 85.8 km/h) |
| hands off the lean key, default hill | -0.4% (64.9 vs 65.2 m) | -33% (77.6 vs 115.1 m); the lean drifts to -0.60 rad (clamp) |
| sitting up / diving | -13% / -20% | -29% / -35% |
| 3 m/s tail -> 3 m/s head, default hill | 13.7 m (20% of HS) | 36.7 m (32% of HS), strictly monotonic on all hills |
| winds drawn per jump | -1.2 .. +3.4 m/s | -3.2 .. +3.6 m/s |
| keyboard lean, 0.3 s of the key | +0.26 rad, no pose / HUD readout | +0.22 net of the drift, pose turns 25 deg, HUD gauge in degrees |
| rider on screen, inrun -> landing (600 ticks) | camera lagging on the wall clock | x 600.0 px fixed, y 303..305 px, max step 1.76 px |

Wind is gameplay-scaled (`TUNE.windGain` 1.5 on the air speed the jumper feels): it is not a 1:1 physics claim.
