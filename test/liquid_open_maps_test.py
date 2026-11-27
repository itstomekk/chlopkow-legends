"""WOJNA PŁYNÓW / LIQUID WAR: the levels must be open enough to move in (Tomek, 2026-10-18: "te mapy są trochę zbyt zamknięte").

Static, no browser (the browser run of the same levels is test/liquid_board_test.py). Everything is MEASURED from docs/data/liquid-maps.json
(re-decoded from its RLE rows) and from the generator, never taken from numbers stored in the file alone:
  * open share of the grid               (BEFORE = the layout of d514389, the first Liquid War v2)
  * narrow share  = open cells that belong to no free 5x5 square (thin lanes, pockets, rims)
  * gate width    = widest route between the four start areas, worst pair, as free cells to the nearest wall (width 2*c-1)
  * connectivity  = one open region under the game's movement rule, four start areas inside it with a free 7x7 square
  * walls kept    = share of the collision-mask walls (houses, walls, fences) that are still walls: the villages stay recognisable
  * the real map (map.json, map PNGs) is untouched, and the file equals what the generator builds from it (nothing hand-edited)
Run:  python test/liquid_open_maps_test.py            (about 1-2 minutes: it re-runs the generator on all 12 levels)
      python test/liquid_open_maps_test.py --fast     (skip the full regeneration)"""
import json, os, subprocess, sys
import numpy as np
from PIL import Image

Image.MAX_IMAGE_PIXELS = None
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'gen'))
import build_liquid_maps as GEN

GW, GH = GEN.GW, GEN.GH
fails = []


def check(cond, msg):
    print(('OK   ' if cond else 'FAIL ') + msg)
    if not cond: fails.append(msg)


# measured on the shipped file of origin/main d514389 (before the opening-up): (open cells, narrow share, gate clearance)
BEFORE = {
    'village': (26839, 0.1091, 1), 'street': (27593, 0.0627, 1), 'shop': (29522, 0.0599, 2), 'church': (30263, 0.0151, 4),
    'cemetery': (30730, 0.0176, 9), 'farmyard': (41331, 0.0175, 2), 'pond': (30990, 0.0189, 1), 'river': (30578, 0.0139, 2),
    'forest': (23110, 0.0502, 1), 'pitch': (31946, 0.0116, 2), 'kolonia': (25160, 0.0294, 2), 'barn': (32138, 0.0025, 9),
}
MIN_GAIN = .05          # open share must grow by at least this much ...
ALREADY_OPEN = .75      # ... unless the level was open enough already
MIN_GATE = 4            # free cells to the nearest wall on the widest route between any two teams (= a 7-cell gate)
MAX_NARROW = .08        # lanes narrower than 5 cells / pockets: at most this share of the open cells (and never more than before)
MIN_WALLS_KEPT = .78    # of the collision-mask wall cells (houses, walls, fences; fences are the first to get a gap)
MIN_TALL_KEPT = .85     # of the building / solid-wall cells (mask value 255)

mp = json.load(open(os.path.join(ROOT, 'docs/map.json'), encoding='utf-8'))
lm = json.load(open(os.path.join(ROOT, 'docs/data/liquid-maps.json'), encoding='utf-8'))
collide = np.array(Image.open(os.path.join(ROOT, 'docs/img/map_collide.png')))
terrain = np.array(Image.open(os.path.join(ROOT, 'docs/img/map_terrain.png')))
objects = Image.open(os.path.join(ROOT, 'docs/img/map_objects.png'))
poi = {}
for p in mp['pois']: poi.setdefault(p['key'], (p['x'], p['y']))
LV = {v['id']: v for v in GEN.LEVELS}

# ------------------------------------------------------------------ the measuring tools themselves, on a hand-made fixture
fx = np.zeros((GH, GW), bool); fx[20:100, 20:100] = True; fx[20:100, 140:240] = True; fx[58:61, 100:140] = True   # two rooms, a 3-cell door
fclear = GEN.clearance(fx, cap=24)
check(GEN.gate_clearance(fx, [[60, 60], [190, 60]], fclear) == 2, 'fixture: a 3-cell door between two rooms measures gate clearance 2 (width 3)')
fo, carved = GEN.carve_gates(fx, [[60, 60], [190, 60]])
check(GEN.gate_clearance(fo, [[60, 60], [190, 60]]) >= GEN.GATE_CLEAR and carved > 0, f'fixture: carve_gates widens that door to clearance >= {GEN.GATE_CLEAR} ({carved} cells carved)')
check(not (fo & ~fx)[:, :20].any() and not (fo & ~fx)[:, 240:].any() and not (fo & ~fx)[:15].any() and not (fo & ~fx)[105:].any(), 'fixture: only walls next to the route are carved')
check(.0 < GEN.narrow_share(fx) < .05, f'fixture: two rooms and one door: only the door lane is narrow ({GEN.narrow_share(fx):.3f})')

# ------------------------------------------------------------------ the real map is untouched
try:
    out = subprocess.run(['git', '-C', ROOT, 'status', '--porcelain', '--', 'docs/map.json', 'docs/img/map_collide.png', 'docs/img/map_terrain.png',
                          'docs/img/map_objects.png', 'docs/img/map_ground.png', 'docs/data/world-props.json'], capture_output=True, text=True, timeout=60).stdout.strip()
    check(out == '', f'real map files (map.json, map PNGs, world props) have no local change {out!r}')
except Exception as e:
    print('SKIP git status:', e)
check(lm['source']['w'] == mp['w'] and lm['source']['h'] == mp['h'] and lm['source']['bbox'] == mp['bbox'] and collide.shape == (mp['h'], mp['w']), 'liquid-maps.json is built from the current map size and bbox')
check([l['id'] for l in lm['levels']] == list(BEFORE) == [v['id'] for v in GEN.LEVELS], 'the same twelve levels, same order, as before')

# ------------------------------------------------------------------ per level, measured from the shipped RLE
res = {}
for l in lm['levels']:
    lid = l['id']; op = GEN.decode(l['rle']); res[lid] = op
    n0, nar0, gate0 = BEFORE[lid]; a = l['anchors']
    share, share0 = op.mean(), n0 / (GW * GH)
    nar = GEN.narrow_share(op); gate = GEN.gate_clearance(op, a)
    check(share >= share0 + MIN_GAIN or share >= ALREADY_OPEN, f'{lid}: open share {share0:.1%} -> {share:.1%} (>= +{MIN_GAIN:.0%} or already >= {ALREADY_OPEN:.0%})')
    check(share <= GEN.OPEN_CAP + .03, f'{lid}: still not an empty field ({share:.1%} <= {GEN.OPEN_CAP + .03:.0%}): the walls stay as strategic barriers')
    check(gate >= MIN_GATE, f'{lid}: widest route between the teams keeps clearance {gate0} -> {gate} cells (width {2 * gate0 - 1} -> {2 * gate - 1}); needs >= {MIN_GATE}')
    check(nar <= MAX_NARROW and nar <= nar0 + .003, f'{lid}: narrow share {nar0:.1%} -> {nar:.1%} (<= {MAX_NARROW:.0%} and not worse)')
    lab, sizes = GEN.components(op)
    check(len(sizes) == 2 and op.sum() == l['open'] and not (op[0].any() or op[-1].any() or op[:, 0].any() or op[:, -1].any()), f'{lid}: one connected region, border is wall, open count matches')
    check(len(a) == 4 and all(op[y - 3:y + 4, x - 3:x + 4].all() and lab[y, x] == 1 for x, y in a), f'{lid}: four start areas, each with a free 7x7 square, all in the one region (nobody trapped)')
    ds = [GEN.walk_dist(op, tuple(q)) for q in a]
    wmin = min(int(ds[i][a[j][1], a[j][0]]) for i in range(4) for j in range(i + 1, 4))
    check(wmin >= GEN.MIN_WALK, f'{lid}: start areas are {wmin} steps apart by walking (>= {GEN.MIN_WALK})')
    # recognisable: collision walls that are still walls
    v = LV[lid]; x0, y0 = l['origin']
    cw, _ = GEN.wall_layers(v, collide, terrain, x0, y0, objects)
    kept = (~op)[cw].mean()
    tall = GEN.tall_walls(v, collide, x0, y0) & GEN.despeckle(cw | GEN.wall_layers(v, collide, terrain, x0, y0, objects)[1], v.get('speck', 6))
    tkept = (~op)[tall].mean() if tall.any() else 1.0
    check(kept >= MIN_WALLS_KEPT and tkept >= MIN_TALL_KEPT, f'{lid}: collision-mask walls kept {kept:.1%} (>= {MIN_WALLS_KEPT:.0%}), buildings / solid walls kept {tkept:.1%} (>= {MIN_TALL_KEPT:.0%})')
    o = l.get('openness') or {}
    check(abs(o.get('share', -1) - share) < 1e-3 and abs(o.get('narrow', -1) - nar) < 1e-3 and o.get('gate') == gate and abs(o.get('walls_kept', -1) - kept) < 1e-3 and abs(o.get('tall_kept', -1) - tkept) < 1e-3, f"{lid}: the numbers stored in the file match the re-measurement {o}")
    check(o.get('open_before') == n0 and o.get('gate_before') == gate0, f'{lid}: the file records the before-values it was compared with')

print('\nlevel      open before->after   narrow      gate width   walls kept')
for l in lm['levels']:
    o = l['openness']; n0, nar0, g0 = BEFORE[l['id']]
    print(f"{l['id']:9s}  {n0 / (GW * GH):5.1%} -> {o['share']:5.1%}   {nar0:5.1%} -> {o['narrow']:5.1%}   {2 * g0 - 1:2d} -> {2 * o['gate'] - 1:2d}      {o['walls_kept']:.1%} / {o['tall_kept']:.1%}")

# ------------------------------------------------------------------ the file is what the generator builds from the real map (no hand edits, no synthetic maps)
if '--fast' not in sys.argv:
    for l in lm['levels']:
        built, _ = GEN.build(LV[l['id']], collide, terrain, mp, poi, objects)
        check(built['rle'] == l['rle'] and built['anchors'] == l['anchors'] and built['openness'] == l['openness'], f"{l['id']}: file equals a fresh generator run on docs/map.json + map_collide.png")
    # the generator's own old layout (no erosion, no gates) reproduces the closed bottleneck on the real map
    closed = 0
    for l in lm['levels']:
        v = LV[l['id']]; x0, y0 = l['origin']; k = GEN.walls(v, collide, terrain, x0, y0, objects, shrink=0)
        op0 = ~k; op0[0, :] = op0[-1, :] = op0[:, 0] = op0[:, -1] = False
        lab0, sz0 = GEN.components(op0); op0 = lab0 == int(np.argmax(sz0[1:])) + 1
        if GEN.gate_clearance(op0, GEN.pick_anchors(op0)) < MIN_GATE: closed += 1
    check(closed >= 8, f'without the opening-up the real map gives gates narrower than {2 * MIN_GATE - 1} cells on {closed} of 12 levels (the reported closed bottleneck is reproducible)')

print('\nFAILED:', fails if fails else 'none')
sys.exit(1 if fails else 0)
