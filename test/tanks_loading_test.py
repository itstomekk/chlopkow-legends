"""Artillery loading/failure isolation. Injects only network failures, never a replacement game.
Always run through isolated_browser_runner.py.
"""
import os
from playwright.sync_api import sync_playwright

URL = os.environ.get('ARK_URL', 'http://127.0.0.1:8826/index.html').split('?')[0]
with sync_playwright() as pw:
    browser = pw.firefox.launch()
    page = browser.new_page(viewport={'width': 1100, 'height': 720}, reduced_motion='reduce')
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(URL + '?play=world')
    page.wait_for_function('window.ARK && window.__devtools && __devtools.ready && ARK.tanks.venue')
    assert page.evaluate('!window.ARK_TANKS_ENGINE && !window.ARK_TANKS_UI')
    # The actual engine request fails; the village still has a recoverable, keyboard-isolated overlay.
    page.route('**/tanks-engine.js', lambda route: route.fulfill(status=503, content_type='application/javascript', body=''))
    page.evaluate('() => { void ARK.tanks.open(); }')
    page.locator('#tanks-overlay [role=alert]').wait_for()
    before = page.evaluate('[ARK.P.x, ARK.P.y]')
    page.keyboard.down('ArrowUp')
    page.wait_for_timeout(450)
    page.keyboard.up('ArrowUp')
    assert page.evaluate('[ARK.P.x, ARK.P.y]') == before, 'village moved underneath failed loader'
    assert page.evaluate('ARK.HOOKS.blocksPlayer.some(f => f()) && ARK.keys.size === 0')
    assert page.locator('#tanks-overlay button').count() == 2
    print('OK   failed module displays retry/leave, blocks movement and isolates keys')
    page.keyboard.press('Escape')
    assert page.locator('#tanks-overlay').count() == 0
    assert page.evaluate('!ARK.tanks.busy && !ARK.HOOKS.blocksPlayer.some(f => f())')
    print('OK   Escape from failed loader returns village control')
    # Hold a real network request open, close the overlay, then fail the request late.
    page.unroute('**/tanks-engine.js')
    pending = []
    page.route('**/tanks-engine.js', lambda route: pending.append(route))
    page.evaluate('() => { void ARK.tanks.open(); }')
    page.wait_for_function('document.querySelector("#tanks-overlay [role=status]") !== null')
    page.wait_for_timeout(200)
    assert pending, 'lazy module did not retry after failure'
    page.keyboard.down('KeyW')
    page.wait_for_timeout(300)
    page.keyboard.up('KeyW')
    assert page.evaluate('[ARK.P.x, ARK.P.y]') == before
    page.keyboard.press('Escape')
    for request in pending:
        request.abort()
    page.wait_for_timeout(200)
    assert page.locator('#tanks-overlay').count() == 0 and page.evaluate('!ARK.tanks.busy')
    assert not errors, errors
    print('OK   close-during-load invalidates late failure and never resurrects overlay')
    browser.close()
print('PASS tanks lazy-load failure/retry/cancellation and village input isolation')
