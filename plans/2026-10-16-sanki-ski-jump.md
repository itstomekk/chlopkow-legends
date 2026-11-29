# SKOKI NA SANKACH: a Deluxe Ski Jump 2 minigame on a sled (plan, 2026-10-16)

Status: P1 BUILT on local branch `feat/sanki-jump` (worktree `arek-w-chlopkowie-sanki`), cut from the unmerged
`feat/liquid-wars-board` because it reuses that branch's additive board.js features (held keys, pointer, lobby options).
Not pushed, not deployed.

## 1. Request (Tomek, 2026-10-16)
- Rebuild Deluxe Ski Jump 2 / 2.1 as one more minigame in Chłopków Bolonia.
- Same game, but on a sled: you ride down on a sled and jump.
- Plan first, then build it in, and think about how minigames should be built so they do not eat memory or make
  the game heavy.

## 2. What DSJ2 is (sources: mediamond.fi/dsj2, the DSJ2 FAQ, Mediamond forum, ubuntuusers wiki)
- DOS ski jumping sim by Jussi Koskela / Mediamond (Finland), 1999-2001 (2.0, then 2.1). Turbo Pascal, mouse only.
  32 fictional hills from K50 to K250, world cup / team cup / practice, up to 16 players hot-seat on one PC, replays,
  web hill records. Re-released for Android/iOS in 2020 (tilt or touch controls).
- Controls: a mouse button starts the inrun; BOTH buttons at the table edge = takeoff (timing is the hardest part);
  in the air the mouse up/down tilts the jumper back/forward; the jumper keeps rotating back by himself, so the
  whole flight is a slow steady pull down; landing: both buttons = two-footed (safe), one button = telemark
  (better marks, riskier, avoided on very long jumps). Wind (head/tail) changes the distance.
- Points: FIS style. Distance points (60 at the K point, a metre value by hill size) + 5 judges up to 20.0,
  best and worst dropped.
- Licence: commercial shareware. We copy nothing (no code, hills, graphics, sounds); we rebuild the mechanics from
  the public description, like WOJNA PŁYNÓW does with Liquid Wars.

## 3. The sled version (what P1 ships)
- Rider lies belly-down on a wooden sled (the BIJATYKA `lying_front` frame on a procedural sled). Same four phases
  as DSJ: gate -> inrun -> takeoff -> flight -> landing -> outrun -> judges.
- Landing styles: NA DWIE PŁOZY (both runners, safe) and RĘKA W GÓRĘ (one hand up and waving: the telemark,
  better marks, falls more easily on a hard landing).
- Falls: tipping back too far (stall), nose into the snow (dive), no landing pressed, too hard a landing.
- Three hills in the village: GÓRKA NA WAPNICY K-25, SKOCZNIA SOŁTYSA K-60, MAMUT ZA ELEWATOREM K-120 (+ random).
  A hill is a small data record (K, HS, steepest angle, takeoff speed, inrun and table angles); the inrun length is
  solved so the takeoff speed matches, the landing profile is generated. New hills = new data rows.
- Two series, hot-seat, players take turns and may share one keyboard; the second series goes worst-first.
- Controls: keyboard (kb1 Space jump / Enter hand up / arrows lean; three more schemes), mouse (left = go / take off
  / land, move = lean, right = hand up), touch (tap, drag, second finger = hand up), gamepad (A / B, stick or d-pad).
- CPU and PRZECIĘTNIAK: the CPU flies the same physics with an autopilot; its skill is solved so its two jumps land
  near the board's benchmark (average of human results, else 205 pts). Medals: 200 / 230 / 250 pts for two jumps.
- Venue (Tomek, 2026-10-16): between the rectory and the river, half way from the `rectory` POI to the nearest
  Melioranka point north of it (resolved from `map.json` at runtime). The landing slope runs north toward the river.
- Scenery (`sanki-art.js`): the viewer stands west of the hill looking east (north is on the left, so the world
  layer is mirrored and world text is drawn un-mirrored). The skyline is the real village: every building and tree
  from `map.json` east of the hill line becomes a silhouette at its real position (map y) with perspective from its
  real distance (map x), plus the church (tall square tower, spire) and the rectory from the POIs, standing on snowy
  fields. Chłopków is flat, so the hill is a flat-land jump: steel lattice inrun tower, start hut, concrete inrun with
  an ice channel, an earth mound under the landing slope, side wall with village boards, blue distance lines, red K
  and blue HS lines, floodlights, a judges' booth, spectators, the frozen Melioranka with reeds beyond the outrun,
  snowy spruces and bare winter trees (small cached sprites).
- Sound (`sanki-sound.js`): synthesised, DSJ2-style soundscape: crowd murmur, inrun hiss rising with speed, wind
  in flight, takeoff and landing thumps, applause growing with the distance, an "oooh" on a fall, a start bell.
  No sample files; muted together with the game music; stopped through the new `game.dispose()` board hook.

## 3b. DSJ2 mechanics port (2026-10-16, second pass)

Tomek asked to find or decompile the DSJ2 code and copy its mechanics. Done without copying any of it:

- **Source of the mechanics:** `github.com/visvaya/telemark` (GPL-3.0, 2026), a DSJ2 v2.1 re-implementation whose
  `docs/physics-spec.md` writes out the original's formulas and constants (read from the original executable by its
  authors, verified frame-by-frame against recorded replays). Our `sanki-core.js` is a new implementation from that
  description: 70 Hz fixed step, energy-based inrun with friction and air drag, two-button takeoff push through a knee
  extension (force falls off as the knee straightens, forced early takeoff), body angle in flight driven by the mouse
  with random backward kicks, body + runner aerodynamic forces, wind random walk every 10 frames, hill profiles in the
  original's form (inrun line + parabola, landing `B - A*tanh`, outrun parabola, knoll blend), arc-length distance,
  Borland Pascal `Random` as the generator.
- **Measurement:** the free DSJ 2.1 demo (mediamond.fi `dsj210.zip`) was downloaded to the scratch folder only. Local
  readers (scratch, not in the repo) decode its `EXAMPLE.RPL` replay and read hill 1's profile out of `DSJ.EXE`.
  `gen/sanki/measure.js` replays the recorded inputs through our model: **109.40 m vs 109.25 m recorded**, takeoff on
  the same frame (349), touchdown 7 frames apart, and the recorded takeoff timing is the best timing. The fit set the
  three values the description leaves open (knee rate 2.7, runner factor 0.32 per runner, runner angle = 0.3 x body).
- **Licence:** only telemark's spec documents were read, never its source; formulas and constants are facts, our code
  is written independently, so the repo takes on no GPL obligation. Credit stays in the `sanki-core.js` header.
- **Not taken:** no code, tables, hills, graphics, sounds or replays of the original are in the repo. Decompiling the
  commercial DSJ2 into the public repo would infringe Mediamond's copyright; reading its behaviour from the free demo is fine.
- **What changed in play:** takeoff = press ~0.15-0.2 s before the edge (too early = the sled leaves before the edge, too
  late = weak push; the window is DSJ-tight), the best flight is a slight forward lean (sitting up or diving both cost
  distance), landing: Space = both runners at once, Enter = hand up (best prepared ~0.4 s before touchdown), no landing
  press = fall. Gate: 15 s to push off or disqualification. Village hills now K-40 / K-60 / K-120 (the DSJ model needs
  speed; the original's smallest hill is K-50); our own profiles solved by `gen/sanki/design.js` so the best CPU reaches
  about 0.97 HS and every CPU skill lands.

## 4. Files
- `docs/js/boards/sanki.js` (5 KB, loaded with the page): descriptor, venue, lobby texts, controls, score rules, loader.
- `docs/js/boards/sanki-core.js` (15 KB, on demand): physics, hills, judges, CPU autopilot. No DOM, runs in node too.
- `docs/js/boards/sanki-art.js` (19 KB, on demand): scenery from the real map.
- `docs/js/boards/sanki-sound.js` (6 KB, on demand): synthesised sounds.
- `docs/js/boards/sanki-game.js` (22 KB, on demand): turns, input, HUD, diagnostics.
- `docs/js/board.js`: additive `sharedControls`, `game.dispose()` when a run ends, raw PointerEvent to `game.pointer`, gamepad A/B as actions,
  no context menu on pointer boards.
- `gen/sanki/tune.js`, `gen/sanki/design.js`: tuning probes (`node gen/sanki/design.js` re-solves takeoff speeds).
- `test/sanki_board_test.py` (in `run_all.py`).

## 5. Keeping minigames light (applies to every minigame)
Measured today: `docs/` is 35 MB, almost all of it the map. `map_ground.png` is 15.5 MB on disk and about 146 MB of
RAM decoded (5143 x 7091 x 4 bytes). The minigames are small next to that, but each eager script and image adds
up on phones, so the rules are:
1. **Eager = descriptor only.** The page loads a few KB per minigame: flag, names, controls, score rules. Physics,
   drawing and data load the first time the lobby opens, through one cached promise with a visible error and a
   retry on the next open (`def.load` / `def.status` in board.js). SKOKI NA SANKACH does this; WOJNA PŁYNÓW loads its
   level data the same way. Sprint and BIJATYKA are still eager (follow-up task below).
2. **Draw, do not download.** Scenery is procedural (gradients, polygons, a few rectangles). Characters reuse the
   BIJATYKA sheets that the board lobby already loads. No new PNGs for SKOKI NA SANKACH.
3. **One canvas.** All boards draw on the shared 960x540 board canvas. No per-game offscreen canvases bigger
   than needed; no full-map copies.
4. **No garbage in the loop.** Preallocate particles (typed arrays), keep per-frame allocation near zero.
5. **Release on close.** Closing a board removes the overlay and drops the run; the code stays cached (small), the
   state goes.
6. **Small saves.** Per-board record in `Q.mg[id]` (last 20 results), lobby slots/options under their own keys.
7. **Budget per minigame:** under 60 KB of code (unminified), under 300 KB of new assets, 0 bytes until opened.
   The test asserts the lazy part (no sanki files fetched before the lobby opens).

## 6. Follow-ups (not in P1)
- Convert `boards/sprint.js` and `brawl.js` to the descriptor + on-demand pattern (brawl is the biggest eager one).
- Ask Tomek whether to pin real names to the hills, and whether the K-120 should be a fantasy flying hill (K-185).
- Replays (the jump is deterministic from seed + inputs, so a replay is a list of input ticks).
- Global records per hill once the scores server gets per-board variants (today one history per board id).
- Sound: a sled scrape on the inrun and a crowd cheer; snowfall that follows the wind.
