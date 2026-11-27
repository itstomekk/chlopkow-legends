"""Pocket Tanks integration. Always run through isolated_browser_runner.py.
ARK_URL points at the exact feature worktree; ARK_BROWSER defaults to firefox.
"""
import math
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

URL = os.environ.get('ARK_URL', 'http://127.0.0.1:8826/index.html').split('?')[0]
OUT = Path(os.environ.get('ARK_SHOTS', 'gen/tanks'))
OUT.mkdir(parents=True, exist_ok=True)


def check(condition, message):
    assert condition, message
    print('OK   ' + message, flush=True)


with sync_playwright() as pw:
    browser = getattr(pw, os.environ.get('ARK_BROWSER', 'firefox')).launch()
    page = browser.new_page(viewport={'width': 1280, 'height': 800}, reduced_motion='reduce')
    errors, bad, writes = [], [], []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('response', lambda r: bad.append(f'{r.status} {r.url}') if r.status >= 400 else None)
    page.on('request', lambda r: writes.append(r.url) if r.method in ('POST', 'PUT', 'DELETE') else None)
    page.goto(URL + '?play=world')
    page.wait_for_function('window.ARK && window.__devtools && __devtools.ready')
    check(page.evaluate('!!ARK.tanks'), 'minigame entry installed')
    check(page.evaluate('!window.ARK_TANKS_ENGINE && !window.ARK_TANKS_UI'), 'heavy engine and UI not loaded on village entry')
    check(page.evaluate('ARK.tanks.venue && !ARK.blocked(ARK.tanks.venue.x,ARK.tanks.venue.y)'), 'venue is a real walkable map point')
    check(page.evaluate('__devtools.entries().some(e => e.id === "tanks")'), 'dev menu discovers the minigame')
    page.evaluate('ARK.tanks.open()')
    page.locator('#tanks-start').wait_for()
    check(page.evaluate('ARK.tanks.busy && ARK.HOOKS.busy.some(f => f())'), 'overlay blocks village activity')
    page.screenshot(path=str(OUT / 'tanks-lobby.png'))
    page.locator('#tanks-mode').select_option('local')
    page.locator('#tanks-start').click()
    page.wait_for_function('ARK.tanks.match && ARK.tanks.match.phase === "draft"')
    check(page.locator('[data-pick]').count() == 20, 'shared shop contains exactly 20 weapon instances')
    page.locator('[data-pick]').first.click()
    check(page.evaluate('ARK.tanks.match.tanks[0].inventory.length === 1 && ARK.tanks.match.turn === 1'), 'real click drafts one piece then hands over to P2')
    check(page.locator('[data-pick]').first.is_disabled() and page.locator('[data-pick].taken').count() == 1, 'taken card is visibly marked and disabled')
    check(page.locator('.tk-card svg').count() == 20 and page.locator('.tk-taken-badge').count() == 1, 'every draft card has an illustrated icon; taken badge shows who took it')
    check('PKT' in page.evaluate('[...document.querySelectorAll("#tanks-overlay .tk-howto, #tanks-overlay .tk-picker")].map(e => e.textContent).join(" ")'), 'draft explains what points mean')
    fonts = page.evaluate('[...document.querySelectorAll("#tanks-overlay h2, #tanks-overlay button, #tanks-overlay p")].map(e => getComputedStyle(e).fontFamily)')
    check(fonts and all('Segoe UI' in f and 'Pixelify' not in f for f in fonts), 'DOM uses the readable system font, not the pixel font')
    check(not page.evaluate('/[^\\x00-\\x7F]/.test(document.querySelector(".tk-card svg").outerHTML)'), 'weapon icons are drawn SVG, no emoji stand-ins')
    page.screenshot(path=str(OUT / 'tanks-draft.png'))
    page.locator('[data-pick]:not(:disabled)').nth(3).click()
    check(page.locator('[data-pick]:disabled').count() == 2 and page.evaluate('ARK.tanks.match.poolTaken.filter(Boolean).length') == 2, 'every pick leaves another disabled taken card; no double picks')
    page.locator('#tanks-random').click()
    page.wait_for_function('ARK.tanks.match.phase === "aim"')
    check(page.evaluate('ARK.tanks.match.tanks.every(t => t.inventory.length === 10 && t.moves === 4)'), 'both players start with 10 shots and 4 total moves')
    initial = page.evaluate('({x: ARK.tanks.match.tanks[0].x, angle:ARK.tanks.match.tanks[0].angle,power:ARK.tanks.match.tanks[0].power})')
    page.locator('#tanks-angle').fill('70')
    page.locator('#tanks-angle').dispatch_event('input')
    page.locator('#tanks-power').fill('75')
    page.locator('#tanks-power').dispatch_event('input')
    check(page.evaluate('ARK.tanks.match.tanks[0].angle === 70 && ARK.tanks.match.tanks[0].power === 75'), 'actual controls set angle and power')
    page.locator('#tanks-canvas').focus()
    page.keyboard.press('ArrowLeft')
    page.keyboard.press('ArrowUp')
    check(page.evaluate('ARK.tanks.match.tanks[0].angle === 71 && ARK.tanks.match.tanks[0].power === 76'), 'classic arrow-key bindings work without moving village')
    arena = page.locator('#tanks-arena').bounding_box()
    check(arena['width'] >= 1270 and arena['height'] >= 480 and arena['width'] * arena['height'] >= .6 * 1280 * 800, f'desktop battlefield dominates the viewport: {arena}')
    check(page.evaluate('ARK.tanks.match.wind !== 0') and 'WIATR' in page.locator('#tanks-wind-chip').inner_text(), 'wind is on by default and shown in the HUD')
    check(page.evaluate('Math.abs(ARK.tanks.match.wind) <= 20'), 'wind is within the engine range')
    # mouse aiming through the real projection (incl. letterbox): click a known logical point and read it back
    box = page.locator('#tanks-canvas').bounding_box()
    t0 = page.evaluate('({x: ARK.tanks.match.tanks[0].x, y: ARK.tanks.match.tanks[0].y - 6})')
    s_ = min(box['width'] / 960, box['height'] / 400)  # independent of the game: field is 960x400, centred horizontally, bottom aligned
    geo = {'s': s_, 'ox': (box['width'] - 960 * s_) / 2, 'oy': box['height'] - 400 * s_, 'x': t0['x'], 'y': t0['y']}
    # Tanks spawn at x=80..160: a 120°/80-power target can be left of the canvas.
    # Keep backward-aim targets clickable for every seed; full power is tested to the right.
    for ang, pw in ((45, 60), (120, 40), (10, 100)):
        r = pw / 100 * 240
        lx, ly = geo['x'] + math.cos(math.radians(ang)) * r, geo['y'] - math.sin(math.radians(ang)) * r
        assert 0 < lx < 960 and 0 < ly < 400, f'pointer fixture must be on the actual field: {(lx, ly)}'
        page.mouse.click(box['x'] + geo['ox'] + lx * geo['s'], box['y'] + geo['oy'] + ly * geo['s'])
        got = page.evaluate('({a:ARK.tanks.match.tanks[0].angle, p:ARK.tanks.match.tanks[0].power})')
        check(abs(got['a'] - ang) <= 1 and abs(got['p'] - pw) <= 1, f'mouse click aims angle/power ({ang},{pw}) -> {got}')
    check(page.evaluate('ARK.tanks.match.shotsTaken === 0'), 'clicking the field only aims, it never fires')
    page.mouse.move(box['x'] + 200, box['y'] + 200); page.mouse.down(); page.mouse.move(box['x'] + 260, box['y'] + 120, steps=4); page.mouse.up()
    check(page.evaluate('ARK.tanks.match.shotsTaken === 0') and page.locator('#tanks-angle').input_value() == str(page.evaluate('ARK.tanks.match.tanks[0].angle')), 'dragging updates the controls without firing')
    page.evaluate('ARK.tanks.match.aim(71, 76)')
    check(page.locator('.tk-strip .tk-wchip').count() == 10 and page.locator('#tanks-wicon svg').count() == 1, 'weapon strip and selected-weapon icon rendered')
    check(page.locator('#tanks-wscore').inner_text().strip() != '' and page.locator('#tanks-description').inner_text().strip() != '', 'selected weapon shows score meaning and Polish description')
    page.locator('.tk-strip .tk-wchip').nth(2).click()
    check(page.evaluate('document.querySelector("#tanks-weapon").value') == '2', 'clicking a weapon icon selects it')
    page.screenshot(path=str(OUT / 'tanks-battle.png'))
    # optional real fullscreen: either the overlay really enters fullscreen and leaves again, or nothing breaks
    page.locator('#tanks-fullscreen').click()
    page.wait_for_timeout(400)
    entered = page.evaluate('document.fullscreenElement === document.querySelector("#tanks-overlay")')
    check(page.locator('#tanks-canvas').is_visible() and page.locator('#tanks-fire').is_visible(), f'fullscreen button leaves the game usable (real fullscreen entered: {entered})')
    if entered:
        page.locator('#tanks-fullscreen').click()
        page.wait_for_function('!document.fullscreenElement')
        check(True, 'fullscreen toggles back to windowed')
    # Inspect the real click synchronously: a laser or an immediately buried shell
    # can finish before Playwright's next round-trip, legitimately enabling P2's button.
    page.evaluate('''() => {
      const b = document.querySelector('#tanks-fire');
      b.addEventListener('click', () => {
        const m = ARK.tanks.match, shots = m.shotsTaken;
        const disabled = b.disabled, phase = m.phase;
        b.click();
        window.__tanksFireProbe = { disabled, phase, shots, after: m.shotsTaken };
      }, { once: true });
    }''')
    page.locator('#tanks-fire').click()
    check(page.evaluate('ARK.tanks.match.shotsTaken === 1 && ARK.tanks.match.tanks[0].inventory.length === 9'), 'fire consumes exactly one round')
    fire_probe = page.evaluate('window.__tanksFireProbe')
    check(fire_probe == {'disabled': True, 'phase': 'flight', 'shots': 1, 'after': 1}, f'double fire blocked synchronously during flight: {fire_probe}')
    page.wait_for_function('ARK.tanks.match.phase === "aim" && ARK.tanks.match.turn === 1', timeout=45000)
    check(page.evaluate('ARK.tanks.match.tanks.every(t => !Object.hasOwn(t,"hp"))'), 'scores not hit points: tanks survive')
    # Fast-forward the real engine, not a fake response, to verify an entire completed local match.
    result = page.evaluate('''() => {
      const m=ARK.tanks.match;
      let guard=0;
      while(m.phase!=='done' && guard++<21) {
        if(m.phase==='aim') { m.aim(90,20); if(!m.fire(0)) throw Error('fire rejected'); }
        for(let i=0;i<20000 && m.phase==='flight';i++) m.step(1/60);
      }
      return {phase:m.phase,shots:m.shotsTaken,sizes:m.tanks.map(t=>t.inventory.length),scores:m.tanks.map(t=>t.score)};
    }''')
    check(result['phase'] == 'done' and result['shots'] == 20 and result['sizes'] == [0, 0], f'complete 10-volley match: {result}')
    page.locator('#tanks-result').wait_for()
    page.screenshot(path=str(OUT / 'tanks-result.png'))
    page.locator('#tanks-rematch').click()
    page.wait_for_function('ARK.tanks.match.phase === "draft"')
    check(page.evaluate('ARK.tanks.match.shotsTaken === 0 && ARK.tanks.match.tanks.every(t=>t.score===0)'), 'rematch is a fresh draft and fresh score')
    page.keyboard.press('Escape')
    page.locator('#tanks-start').wait_for()
    page.locator('#tanks-mode').select_option('practice')
    page.locator('#tanks-start').click()
    page.wait_for_function('ARK.tanks.match.phase === "aim"')
    check(page.evaluate('ARK.tanks.match.tanks[0].inventory.length >= 17'), 'practice offers the actual weapon catalogue')
    before = page.evaluate('ARK.tanks.match.tanks[0].inventory.length')
    page.locator('#tanks-fire').click()
    page.wait_for_function('ARK.tanks.match.phase === "aim"', timeout=45000)
    check(page.evaluate('ARK.tanks.match.tanks[0].inventory.length') == before, 'practice ammunition is unlimited')
    page.keyboard.press('Escape')
    page.locator('#tanks-mode').select_option('cpu')
    page.locator('#tanks-start').click()
    page.locator('#tanks-random').click()
    page.wait_for_function('ARK.tanks.match.phase === "aim" && ARK.tanks.match.turn === 0')
    page.evaluate('ARK.tanks.match.aim(90,10)')
    page.locator('#tanks-fire').click()
    page.wait_for_function('ARK.tanks.match.shotsTaken >= 2', timeout=60000)
    check(page.evaluate('ARK.tanks.match.shotsTaken >= 2'), 'CPU actually aims and fires its turn')
    page.keyboard.press('Escape')
    page.keyboard.press('Escape')
    check(page.locator('#tanks-overlay').count() == 0 and page.evaluate('!ARK.tanks.busy'), 'Escape returns control and removes overlay')
    # CPU draft: only still-free cards, never a double pick
    page.evaluate('ARK.tanks.open()')
    page.locator('#tanks-start').wait_for()
    page.locator('#tanks-mode').select_option('cpu')
    page.locator('#tanks-start').click()
    page.locator('[data-pick]:not(:disabled)').first.click()
    page.wait_for_function('ARK.tanks.match.turn === 0 && ARK.tanks.match.poolTaken.filter(Boolean).length === 2', timeout=8000)
    check(page.evaluate('ARK.tanks.match.tanks[1].inventory.length === 1') and page.locator('[data-pick]:disabled').count() == 2, 'CPU took exactly one still-free card; taken cards show disabled')
    page.keyboard.press('Escape'); page.keyboard.press('Escape')
    page.goto(URL + '?play=tanks')
    page.locator('#tanks-start').wait_for()
    check(page.evaluate('__devtools.playStatus === "started"'), '?play=tanks opens the playable local menu')
    page.set_viewport_size({'width': 390, 'height': 844})
    page.locator('#tanks-mode').select_option('local')
    page.locator('#tanks-start').click()
    page.locator('#tanks-random').click()
    page.wait_for_function('ARK.tanks.match.phase === "aim"')
    check(page.evaluate('document.querySelector("#tanks-overlay").scrollWidth <= innerWidth'), 'portrait mobile has no horizontal overflow')
    for selector in ('#tanks-fire', '#tanks-angle', '#tanks-power', '#tanks-weapon'):
        box = page.locator(selector).bounding_box()
        check(box and box['x'] >= 0 and box['x']+box['width'] <= 391 and box['height'] >= 30, f'mobile control fits: {selector}')
    page.screenshot(path=str(OUT / 'tanks-mobile.png'))
    page.set_viewport_size({'width': 844, 'height': 390})
    page.wait_for_timeout(300)
    check(page.evaluate('document.querySelector("#tanks-overlay").scrollWidth <= innerWidth + 1'), 'landscape phone has no horizontal overflow')
    arena = page.locator('#tanks-arena').bounding_box()
    check(arena['height'] >= 150 and arena['width'] >= 840, f'landscape phone: battlefield stays large: {arena}')
    check(page.locator('#tanks-fire').bounding_box()['y'] + 20 < 390, 'landscape phone: FIRE reachable without scrolling')
    page.screenshot(path=str(OUT / 'tanks-mobile-landscape.png'))
    page.set_viewport_size({'width': 390, 'height': 844})
    page.wait_for_timeout(300)
    page.locator('#tanks-fire').click()
    check(page.evaluate('ARK.tanks.match.shotsTaken === 1'), 'mobile tap fires a real shot')
    page.keyboard.press('Escape')
    page.locator('#tanks-close').click()
    check(not errors, f'page errors: {errors}')
    check(not bad, f'HTTP errors: {bad}')
    check(not writes, f'no production writes: {writes}')
    browser.close()
print('PASS tanks desktop/mobile, draft, full match, practice, CPU, lifecycle and safety')
