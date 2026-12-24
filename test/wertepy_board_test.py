"""WERTEPY (docs/js/boards/wertepy*.js): lobby, real keys, a fall and restart, a full ride replayed from the route finder, record + ghost,
next track, two players, touch. Run through test/isolated_browser_runner.py with ARK_URL. Screenshots: gen/wertepy/ (gitignored)."""
import json, os, subprocess, sys
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); BASE = os.environ.get('ARK_URL', 'http://127.0.0.1:8765/index.html').split('?')[0]
SHOTS = os.path.join(ROOT, 'gen', 'wertepy'); os.makedirs(SHOTS, exist_ok=True); fails = []
def check(ok, msg):
    print(('OK   ' if ok else 'FAIL ') + msg)
    if not ok: fails.append(msg)
r = subprocess.run(['node', '-e', "const r=require('./test/wertepy_solver.cjs').solve('sklep');console.log(JSON.stringify(r))"], cwd=ROOT, capture_output=True, text=True); ride = json.loads(r.stdout)
with sync_playwright() as p:
    b = p.chromium.launch(); errs, bad = [], []
    def page(**k):
        pg = b.new_context(**k).new_page(); pg.set_default_timeout(60000); pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('response', lambda q: bad.append(f'{q.status} {q.url}') if q.status >= 400 else None); return pg
    pg = page(viewport={'width': 1280, 'height': 720}); ev = pg.evaluate; G = lambda: ev('__board.state.game')
    pg.goto(BASE + '?play=wertepy'); pg.wait_for_function("window.__board && __board.state && __board.state.phase === 'run'"); ev('__board.pause()')
    check(ev('__wertepy.TRACKS.every((t, i) => t[0] === WERTEPY_CORE.TRACKS[i].id && t[1] === WERTEPY_CORE.TRACKS[i].pl && t[2] === WERTEPY_CORE.TRACKS[i].en)'), 'lobby track names match the engine')
    x0 = G()['riders'][0]['x']; pg.keyboard.down('ArrowUp'); ev('__board.step(50)'); pg.keyboard.up('ArrowUp'); g = G()['riders'][0]; check(g['x'] > x0 + 40, f"the up arrow drives {x0:.0f} -> {g['x']:.0f}")
    pg.keyboard.press('Space'); ev('__board.step(2)'); check(G()['riders'][0]['face'] == -1, 'Space turns the bike round')
    pg.keyboard.down('ArrowUp'); pg.keyboard.down('ArrowRight'); fell = False
    for _ in range(40):
        ev('__board.step(10)')
        if G()['riders'][0]['phase'] == 'crash': fell = True; break
    pg.keyboard.up('ArrowUp'); pg.keyboard.up('ArrowRight'); check(fell and G()['riders'][0]['why'] == 'head', 'landing on the head ends the ride'); ev('__board.step(5)'); pg.wait_for_timeout(150); pg.screenshot(path=SHOTS + '/crash.png')
    ev('__board.step(90)'); g = G(); check(g['riders'][0]['phase'] == 'ride' and g['riders'][0]['t'] < 1 and g['riders'][0]['falls'] == 1, f"a new try starts by itself ({g['riders'][0]['phase']}, {g['riders'][0]['t']:.2f} s)")
    # the route finder's inputs through the real keyboard path
    pg.keyboard.press('KeyR'); K = {'gas': 'ArrowUp', 'brake': 'ArrowDown', 'l': 'ArrowLeft', 'r': 'ArrowRight'}; held = set()
    check(ride['ok'], 'the route finder finishes the first track')
    for i, a in enumerate(ride['path']):
        want = {K[k] for k in a if k in K}
        for k in held - want: pg.keyboard.up(k)
        for k in want - held: pg.keyboard.down(k)
        held = want; ev(f"__board.step({ride['hold']})")
        if i == 12: pg.wait_for_timeout(120); pg.screenshot(path=SHOTS + '/ride.png')
    for k in held: pg.keyboard.up(k)
    ev('__board.step(45)'); g = G(); check(g['over'] and g['over']['best'] and abs(g['over']['t'] - ride['t']) < .3, f"finished with a record {g['over']} (route finder {ride['t']:.2f})"); pg.wait_for_timeout(150); pg.screenshot(path=SHOTS + '/done.png')
    check(ev("JSON.parse(localStorage.getItem('ark_wertepy_v1')).sklep.path.length") > 200, 'time and path are saved'); check(g['sound']['on'] and g['sound']['counts'].get('egg', 0) >= 3, f"sounds {g['sound']['counts']}")
    pg.keyboard.press('KeyR'); ev('__board.step(30)'); check(G()['ghost'] and not G()['over'], 'the next try has the ghost')
    ids = ev('WERTEPY_CORE.TRACKS.map(t => t.id)')
    for t in ids: ev(f"__board.setOpts({{ track: '{t}' }}); __board.start(); __board.pause(); __board.step(80)"); check(G()['id'] == t, f'track {t} starts'); pg.keyboard.down('ArrowUp'); ev('__board.step(70)'); pg.keyboard.up('ArrowUp'); pg.wait_for_timeout(120); pg.screenshot(path=f'{SHOTS}/track_{t}.png')
    # two players
    ev("__board.toLobby(); __board.setSlots([{ type: 'human', ctrl: 'kb1', char: 'arek', name: 'A' }, { type: 'human', ctrl: 'kb2', char: 'edytka', name: 'B' }]); __board.setOpts({ track: 'miedza' }); __board.start(); __board.pause(); __board.step(80)")
    pg.keyboard.down('KeyW'); ev('__board.step(60)'); pg.keyboard.up('KeyW'); q = G()['riders']; check(len(q) == 2 and q[1]['x'] > q[0]['x'] + 40, 'the second player drives with W'); pg.wait_for_timeout(300); pg.screenshot(path=SHOTS + '/two.png')
    ev('__board.toLobby()'); pg.wait_for_timeout(300); pg.screenshot(path=SHOTS + '/lobby.png'); v = ev("(() => { const v = __board.venues.wertepy; return v && [v.x, v.y, __game.isSpawnReachable(v.x, v.y)]; })()"); check(v and v[2], f'the flag stands on reachable ground {v}')
    near = ev("Object.entries(__board.venues).filter(([k]) => k !== 'wertepy').map(([k, v]) => v && [k, Math.round(Math.hypot(v.x - __board.venues.wertepy.x, v.y - __board.venues.wertepy.y))]).filter(Boolean).sort((a, b) => a[1] - b[1])[0]"); check(not near or near[1] > 80, f'no other flag on top of it {near}')
    # phone
    pg = page(viewport={'width': 844, 'height': 390}, is_mobile=True, has_touch=True); ev = pg.evaluate
    pg.goto(BASE + '?play=wertepy'); pg.wait_for_function("window.__board && __board.state && __board.state.phase === 'run'"); ev('__board.pause()'); check(ev("__board.ui.slots[0].ctrl") == 'touch', 'a phone starts with touch control')
    cdp = pg.context.new_cdp_session(pg); k = 390 / 540; ox = (844 - 960 * k) / 2; x0 = ev('__board.state.game.riders[0].x'); cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': ox + 884 * k, 'y': 456 * k, 'id': 1}]}); ev('__board.step(50)'); pg.wait_for_timeout(150); pg.screenshot(path=SHOTS + '/phone.png'); check(ev('__board.state.game.riders[0].x') > x0 + 40, 'the gas button drives'); cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
    check(not errs and not bad, f'no page or HTTP errors {errs[:3]} {bad[:3]}'); b.close()
print('RESULT:', 'PASS' if not fails else f'FAIL {fails}'); sys.exit(1 if fails else 0)
