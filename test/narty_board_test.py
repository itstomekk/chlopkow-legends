"""SKOKI NARCIARSKIE: skis, telemark, replay, hill record, the five-hill cup with its podium. The sled rules stay in sanki_board_test.py.
Usage (ALWAYS through the isolated runner): ARK_URL=http://127.0.0.1:<port>/index.html python test/isolated_browser_runner.py test/narty_board_test.py"""
import json, os, sys
from playwright.sync_api import sync_playwright
URL = os.environ.get('ARK_URL', 'http://127.0.0.1:8765/index.html'); ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); SHOTS = os.path.join(ROOT, 'gen', 'narty'); os.makedirs(SHOTS, exist_ok=True); fails = []


def check(c, m):
    print(('OK   ' if c else 'FAIL ') + m)
    if not c: fails.append(m)


# a keyboard pilot in real time steps: push off, take off at the edge, hold the lean, land (telemark or two-footed)
PILOT = """o => { const B = __board; let n = 0, took = false, tele = false; while (n++ < 60 * 40) { const g = B.state.game, j = g.jump; if (g.phase !== 'jump') break;
  if (j.phase === 'gate') B.press(0, 'jump'); else if (j.phase === 'inrun' && !took && j.toEdge !== null && j.toEdge < .175) { B.press(0, 'jump'); took = true; }
  else if (j.phase === 'flight') { const S = __sanki.game.J, h = j.y - j.ground, rate = -S.rvy + 0 + S.vx * Math.tan(-(S.slopeView || 0)), ttc = rate > .3 ? h / rate : 99; window.__held(j.lean < .09 ? 'down' : j.lean > .17 ? 'up' : null); if (!tele && j.t > .4 && (ttc < (o.tele ? .34 : .08) || h < .2)) { B.press(0, o.tele ? 'tele' : 'jump'); tele = true; } if (o.stopAt && j.t > o.stopAt) return j; }
  B.step(1); } window.__held(null); return B.state.game.jump; }"""
HELD = """() => { let cur = null; const K = { down: 'ArrowDown', up: 'ArrowUp' }; const c = document.querySelector('#board-canvas') || document.body; window.__held = k => { if (k === cur) return; for (const [t, q] of [['keyup', cur], ['keydown', k]]) if (q) c.dispatchEvent(new KeyboardEvent(t, { code: window.__keys[q], bubbles: true })); cur = k; }; }"""
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1280, 'height': 720}); errs = []; pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('response', lambda r: errs.append(f'{r.status} {r.url}') if r.status >= 400 else None); ev = pg.evaluate
    pg.goto(URL + '?play=world'); pg.wait_for_function('window.__board && window.__sanki && ARK.scene === "play"'); ev("__board.open('sanki')"); pg.wait_for_function("__sanki.status === 'ok'"); pg.wait_for_timeout(300); check(pg.inner_text('#board-lobby h2') == 'SKOKI NARCIARSKIE', 'the lobby says ski jumping'); check(ev("__board.ui.opts.gear") == 'ski', 'skis are the default'); pg.screenshot(path=SHOTS + '/v2_lobby.png')
    ev("() => { const k = ARK_BOARDS.sanki.keys.kb1; window.__keys = { down: k.down, up: k.up }; }"); H, C = 'human', 'cpu'
    def begin(hill, mode, types, tune): ev("a => { const [h, m, t, tu] = a; if (__board.state) __board.toLobby(); __board.setSlots(t.map((x, i) => ({ type: x, char: ['tomek', 'soltys', 'arek', 'edytka'][i], ctrl: 'kb1', name: '' }))); __board.setOpts({ hill: h, mode: m, gear: 'ski' }); __sanki.tune = tu; for (const k in tu) __sanki.tune[k] = tu[k]; __board.start(); __board.pause(); __board.step(45); }", [hill, mode, types, tune]); ev(HELD)
    begin('soltys', 'single', [H, 'off', 'off', 'off'], {'seed': 11, 'wind': 0}); check(ev('__board.state.game.gear') == 'ski' and ev('__board.state.game.jump.phase') == 'gate', 'a skier waits on the bar'); pg.screenshot(path=SHOTS + '/v2_gate.png')
    ev(PILOT, {'tele': False, 'stopAt': 2.2}); pg.screenshot(path=SHOTS + '/v2_flight.png'); j1 = ev(PILOT, {'tele': False}); check(not j1['fell'] and j1['dist'] > 90, f"two-footed: {j1['dist']} m"); ev('__board.step(90)'); pg.screenshot(path=SHOTS + '/v2_marks.png'); check(ev('__board.state.game.phase') == 'panel', 'five marks are shown')
    ev("__board.press(0, 'tele'); __board.step(30)"); r = ev('__board.state.game.replay'); check(r and r['frames'] > 60 and abs(r['dist'] - j1['dist']) < .01, f"the replay repeats the same jump {r and (r['frames'], r['dist'])}"); ev('__board.step(120)'); pg.screenshot(path=SHOTS + '/v2_replay.png'); ev("__board.press(0, 'jump'); __board.step(3)"); check(ev('__board.state.game.replay') is None or ev('__board.state.game.phase') != 'replay', 'the replay can be skipped')
    ev("() => { let n = 0; while (__board.state.game.phase !== 'jump' && n++ < 900) __board.step(1); }"); j2 = ev(PILOT, {'tele': True}); print('    telemark', j2['dist'], j2['land'], j2['fell'], j2['why']); check(j2['land'] == 'tele', 'the second button lands a telemark'); ev("() => { let n = 0; while (__board.state.phase !== 'done' && n++ < 2500) __board.step(1); __board.step(70); }"); check(ev('__board.state.phase') == 'done', 'two rounds end the contest'); pg.screenshot(path=SHOTS + '/v2_results.png'); lg = ev("localStorage.getItem('ark_board_sanki_longest_v1')"); check(lg and 'soltys:ski' in lg, f'the hill record is kept {lg}')
    tries = ev('ARK.Q.mg.sanki.tries'); begin('soltys', 'cup', [H, C, C, 'off'], {'seed': 5, 'wind': 0, 'fast': True}); seen = set()
    for _ in range(3000):
        if ev("__board.state.game.phase === 'jump' && __board.state.game.cur === 0 && __board.state.game.jump.phase === 'gate'"): ev(PILOT, {'tele': False})
        ev('__board.step(8)'); g = ev('__board.state.game'); seen.add(g['hill'])
        if g['phase'] == 'table' and 'table' not in seen: seen.add('table'); pg.screenshot(path=SHOTS + '/v2_cup_table.png')
        if ev('__board.state.phase') == 'done': break
    st = ev('__board.state'); check(len(seen - {'table'}) == 5, f'the cup visits five hills {seen}'); check(st['phase'] == 'done' and all(len(x['jumps']) == 5 for x in st['game']['players']), 'everyone jumps five times'); fell = sum(q['fell'] for x in st['game']['players'] for q in x['jumps']); check(fell <= 3, f'computers mostly stand: {fell} falls in 15 jumps'); ev('__board.step(90)'); pg.screenshot(path=SHOTS + '/v2_podium.png'); check(ev('ARK.Q.mg.sanki.tries') == tries, 'the cup does not touch contest records')
    ev('__board.close()'); check(not errs, f'no errors {errs[:3]}'); b.close()
print('RESULT:', 'PASS' if not fails else f'FAIL {fails}'); sys.exit(1 if fails else 0)
