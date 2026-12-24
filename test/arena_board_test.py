"""ZADYMA and KRETOWISKO in a real browser: lazy loading, lobby, keyboard + mouse, second player, touch, rooster rules, results, clean exit.
Usage (ALWAYS through the isolated runner): ARK_URL=http://127.0.0.1:<port>/index.html python test/isolated_browser_runner.py test/arena_board_test.py"""
import os, sys
from playwright.sync_api import sync_playwright
URL = os.environ.get('ARK_URL', 'http://127.0.0.1:8765/index.html'); fails = []


def check(c, m):
    print(('OK   ' if c else 'FAIL ') + m)
    if not c: fails.append(m)


def slot(t, ch, ctrl, arm): return {'type': t, 'char': ch, 'ctrl': ctrl, 'name': '', 'arm': arm}


with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1280, 'height': 720}); errs = []; reqs = []
    pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('response', lambda r: errs.append(f'{r.status} {r.url}') if r.status >= 400 else None); pg.on('request', lambda r: reqs.append(r.url))
    G = lambda: pg.evaluate('ARK.board.state.game')
    me = lambda i=0: G()['actors'][i]
    def frames(n): pg.evaluate("n => new Promise(ok => { const t0 = ARK.board.state.game.t; const f = () => ARK.board.state.game.t - t0 >= n ? ok() : requestAnimationFrame(f); f(); })", n)
    pg.goto(URL + '?play=world'); pg.wait_for_function('window.ARK && ARK.board && ARK.scene === "play"')
    heavy = [u for u in reqs if 'arena-' in u or 'img/arena/' in u]; check(any('boards/arena.js' in u for u in reqs) and not heavy, f'only the small descriptor loads with the page {heavy[:2]}')
    v = pg.evaluate("() => { const V = ARK.board.venues; return { V, ok: ['zadyma', 'kretowisko'].map(k => V[k] && __game.isSpawnReachable(V[k].x, V[k].y)), near: Object.keys(V).filter(k => !['zadyma', 'kretowisko'].includes(k)).map(k => Math.min(...['zadyma', 'kretowisko'].map(q => Math.hypot(V[k].x - V[q].x, V[k].y - V[q].y)))) }; }"); print('    flags', v['V'].get('zadyma'), v['V'].get('kretowisko')); check(all(v['ok']), 'both flags stand on reachable ground'); check(not v['near'] or min(v['near']) > 60, f"flags keep a distance from other boards {v['near']}")

    # ---- ZADYMA, one human
    check(pg.evaluate("ARK.board.open('zadyma')"), 'the lobby opens'); pg.wait_for_function("__arena.status === 'ok'"); pg.wait_for_timeout(300); check(pg.inner_text('#board-lobby h2') == 'ZADYMA', 'title'); check(pg.inner_text('#board-error') == '', 'no lobby error: ' + pg.inner_text('#board-error'))
    pg.evaluate("s => ARK.board.setSlots(s)", [slot('human', 'tomek', 'kb1', 'kartoflanka'), slot('cpu', 'soltys', 'kb2', 'dubeltowka'), slot('off', 'arek', 'pad1', 'random'), slot('off', 'edytka', 'pad2', 'random')]); pg.evaluate("ARK.board.setOpts({ map: 'stodola', rules: 'dm', bots: '0', skill: 'easy' }); __arena.tune = { seed: 3, fast: true }")
    pg.click('#board-start'); pg.wait_for_function("ARK.board.state && ARK.board.state.phase === 'run'"); g = G(); check(len(g['actors']) == 2 and len(g['views']) == 1, 'two fighters, one full view'); check(pg.evaluate("getComputedStyle(document.querySelector('#board-canvas')).display") == 'block', 'canvas visible')
    pg.evaluate("() => { const S = __arena.last.g.S; S.actors[1].cpu = false; S.actors[0].x = 800; S.actors[0].y = 520; S.actors[1].x = 860; S.actors[1].y = 530; for (const a of S.actors) a.shield = 0; }"); frames(20)
    x0 = me()['x']; pg.keyboard.down('KeyA'); frames(30); pg.keyboard.up('KeyA'); check(me()['x'] < x0 - 25, f"A walks left {x0:.0f} -> {me()['x']:.0f}"); y0 = me()['y']; f0 = me()['fuel']; pg.keyboard.down('Space'); frames(45); m = me(); pg.keyboard.up('Space'); check(m['y'] < y0 - 30 and m['fuel'] < f0, f"Space flies {y0:.0f} -> {m['y']:.0f}, fuel {m['fuel']}"); frames(120)
    def point(i):
        q = pg.evaluate("i => { const g = ARK.board.state.game, v = g.views[0], a = g.actors[i], k = Math.min(innerWidth / 960, innerHeight / 540); return [(innerWidth - 960 * k) / 2 + (v.x + v.w / 2 + (a.x - v.cx) * v.z) * k, (innerHeight - 540 * k) / 2 + (v.y + v.h / 2 + (a.y - 13 - v.cy) * v.z) * k]; }", i); pg.mouse.move(*q)
    pg.evaluate("() => { const S = __arena.last.g.S; S.actors[0].x = 740; S.actors[1].x = 860; }"); frames(30); ammo = me()['ammo']; hp = me(1)['hp']; pg.mouse.move(700, 300); frames(5)
    for k in range(14): point(1); frames(4) if k else pg.mouse.down()
    pg.mouse.up(); check(me()['ammo'] != ammo, f"left button fires {ammo} -> {me()['ammo']}"); check(me(1)['hp'] < hp or me(1)['deaths'] > 0, f"the mouse aims: rival {hp} -> {me(1)['hp']:.0f}")
    n0 = me()['nades']; pg.keyboard.press('KeyE', delay=60); frames(4); check(me()['nades'] == n0 - 1, 'E throws a jar'); w0 = me()['weapon']; pg.keyboard.press('KeyQ', delay=60); frames(4); check(me()['weapon'] != w0, f"Q changes the weapon {w0} -> {me()['weapon']}"); w1 = me()['weapon']; pg.mouse.wheel(0, 100); pg.wait_for_function("w => ARK.board.state.game.actors[0].weapon !== w", arg=w1, timeout=10000); check(me()['weapon'] != w1, f"the wheel changes it too {w1} -> {me()['weapon']}"); check(G()['sound']['on'] and G()['sound']['n'] > 3, f"sounds played {G()['sound']['n']}")
    pg.evaluate("() => { const S = __arena.last.g.S; S.actors[0].kills = 4; S.timeLeft = 3; }"); pg.wait_for_function("ARK.board.state.phase === 'done'", timeout=15000); r = pg.evaluate('ARK.board.state.results'); check(r[0]['slot'] == 0 and r[0]['place'] == 1, f'the leader wins {r[0]}'); pg.wait_for_timeout(1100); pg.keyboard.press('Enter'); pg.wait_for_function("ARK.board.state.phase !== 'done'"); check(True, 'Enter plays again'); pg.keyboard.press('Escape'); pg.wait_for_timeout(200); check(pg.evaluate('ARK.board.ui.lobby'), 'Esc returns to the lobby'); check(pg.evaluate("ARK.Q.mg && ARK.Q.mg.zadyma") is None, 'no records are written'); pg.keyboard.press('Escape'); check(pg.evaluate('ARK.board.ui') is None, 'Esc closes')

    # ---- rooster rules with extra computers, real time speed
    pg.evaluate("ARK.board.open('zadyma')"); pg.wait_for_timeout(200); pg.evaluate("s => ARK.board.setSlots(s)", [slot('human', 'tomek', 'kb1', 'random')] + [slot('cpu', c, 'pad1', 'random') for c in ('arek', 'soltys', 'edytka')]); pg.evaluate("ARK.board.setOpts({ map: 'kosciol', rules: 'ctf', bots: '4' }); ARK.board.start()"); pg.wait_for_function("ARK.board.state.phase === 'run'"); g = G(); check(len(g['actors']) == 8 and sum(a['team'] for a in g['actors']) == 4, 'four against four')
    fps = pg.evaluate("() => new Promise(ok => { const t = performance.now(), n0 = ARK.board.state.game.t; let f = 0; const q = () => { f++; performance.now() - t < 2500 ? requestAnimationFrame(q) : ok([f / 2.5, (ARK.board.state.game.t - n0) / 2.5]); }; q(); })"); print('    frames/s, ticks/s', fps); check(fps[1] > 50, 'the match runs at full speed with eight fighters'); pg.evaluate('ARK.board.close()')

    # ---- KRETOWISKO, two humans on one keyboard
    pg.evaluate("ARK.board.open('kretowisko')"); pg.wait_for_timeout(300); pg.evaluate("s => ARK.board.setSlots(s)", [slot('human', 'tomek', 'kb1', 'classic'), slot('human', 'damian', 'kb2', 'heavy'), slot('off', 'arek', 'pad1', 'random'), slot('off', 'edytka', 'pad2', 'random')]); pg.evaluate("ARK.board.setOpts({ map: 'buraki' }); ARK.board.start()"); pg.wait_for_function("ARK.board.state.phase === 'run'"); g = G(); check(len(g['views']) == 2 and g['views'][1]['x'] == 480, 'split screen'); frames(30)
    dirt = "(() => { const m = __arena.last.map.mat; let n = 0; for (let i = 0; i < m.length; i++) if (m[i] === 1) n++; return n; })()"
    pg.evaluate("() => { const L = __arena.last, a = L.g.S.actors[1]; a.x = 640; a.y = L.map.ground[640]; }"); d0 = pg.evaluate(dirt); y0 = me(1)['y']; pg.keyboard.down('ArrowDown'); frames(16); pg.keyboard.up('ArrowDown'); aim = me(1)['aim']; pg.keyboard.down('ArrowRight'); frames(90); pg.keyboard.up('ArrowRight'); d1 = pg.evaluate(dirt); check(d1 < d0 - 600 and me(1)['y'] > y0 + 10, f"player 2 digs down: {d0 - d1} units of dirt, y {y0:.0f} -> {me(1)['y']:.0f}")
    s0 = me(1)['ammo']; pg.keyboard.press('KeyK', delay=80); frames(6); check(me(1)['ammo'] != s0 or G()['shots'] > 0, 'K fires'); w0 = me(1)['weapon']; pg.keyboard.press('KeyI', delay=80); frames(4); check(me(1)['weapon'] != w0, 'I changes the weapon'); pg.evaluate("() => { const L = __arena.last, a = L.g.S.actors[0]; for (let y = 210; y < 420; y++) for (let x = 330; x < 430; x++) L.map.mat[y * L.map.w + x] = 0; a.x = 380; a.y = 410; }"); pg.mouse.move(320, 60); frames(6)
    q = pg.evaluate("() => { const g = ARK.board.state.game, v = g.views[0], a = g.actors[0], k = Math.min(innerWidth / 960, innerHeight / 540); return [(v.x + v.w / 2 + (a.x + 58 - v.cx) * v.z) * k, (v.y + v.h / 2 + (a.y - 90 - v.cy) * v.z) * k]; }"); pg.mouse.move(*q); pg.mouse.click(*q, button='right', delay=70); frames(24); check(me()['rope'], 'the right button throws the rope'); check(pg.evaluate('ARK.board.state.game.sound.on'), 'sound on'); pg.evaluate('ARK.board.close()'); pg.close()

    # ---- phone
    cx = b.new_context(viewport={'width': 844, 'height': 390}, has_touch=True, is_mobile=True); pg = cx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e))); pg.goto(URL + '?play=world'); pg.wait_for_function('window.ARK && ARK.board'); pg.evaluate("ARK.board.open('zadyma')"); pg.wait_for_function("__arena.status === 'ok'"); pg.wait_for_timeout(300); check(pg.evaluate('ARK.board.ui.slots[0].ctrl') == 'touch', 'a phone starts with touch control'); pg.evaluate("__arena.tune = { seed: 3, fast: true }; ARK.board.setOpts({ map: 'stodola', bots: '0' }); ARK.board.start()"); pg.wait_for_function("ARK.board.state.phase === 'run'"); pg.evaluate("() => { const S = __arena.last.g.S; for (const a of S.actors) a.cpu = false; S.actors[0].x = 700; S.actors[0].y = 520; }"); frames(20)
    cdp = cx.new_cdp_session(pg); T = lambda k, *pts: cdp.send('Input.dispatchTouchEvent', {'type': k, 'touchPoints': [{'x': x, 'y': y, 'id': i} for i, x, y in pts]}); x0 = me()['x']; a0 = me()['ammo']; T('touchStart', (1, 150, 280)); T('touchMove', (1, 200, 280)); T('touchStart', (1, 200, 280), (2, 680, 250)); T('touchMove', (1, 200, 280), (2, 640, 215)); frames(40); m = me(); T('touchEnd'); check(m['x'] > x0 + 25 and m['ammo'] < a0, f"two thumbs: walk {x0:.0f} -> {m['x']:.0f} and fire {a0} -> {m['ammo']}"); frames(4); check(not G()['inp'][0].get('fire'), 'lifting the thumbs stops the fire'); pg.close(); cx.close()
    check(not errs, f'no page or HTTP errors {errs[:3]}'); b.close()
print('RESULT:', 'PASS' if not fails else f'FAIL {fails}'); sys.exit(1 if fails else 0)
