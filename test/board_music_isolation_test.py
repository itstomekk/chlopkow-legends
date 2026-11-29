"""Sled audio is effects-only without mutating the village music preference.
Always execute through isolated_browser_runner.py (Nostr/API writes isolated).
"""
import os
from playwright.sync_api import sync_playwright

URL = os.environ.get('ARK_URL', 'http://127.0.0.1:8832/index.html').split('?')[0]
with sync_playwright() as pw:
    browser = pw.chromium.launch(args=['--autoplay-policy=no-user-gesture-required'])
    page = browser.new_page(viewport={'width': 1200, 'height': 800}, reduced_motion='reduce')
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(URL + '?play=world')
    page.wait_for_function('window.ARK && window.MUSIC && window.__devtools && __devtools.ready')
    page.evaluate('''() => {
      ARK.teleport(2651,5421);
      MUSIC.setMuted(false);
      MUSIC.play('krakowiak');
    }''')
    page.wait_for_function('MUSIC.state === "running" && MUSIC.mainPlaying', timeout=15000)
    preference = page.evaluate('localStorage.getItem("arek-music-muted")')
    page.evaluate('ARK.board.open("sanki")')
    page.wait_for_function('ARK.board.ui && ARK.board.ui.id === "sanki"')
    page.wait_for_function('!MUSIC.mainPlaying && MUSIC.busGain < 0.01 && MUSIC.musicSuppressed && MUSIC.musicGain < 0.01', timeout=5000)
    assert not page.evaluate('MUSIC.muted'), 'per-game silence must not become global mute'
    assert page.evaluate('localStorage.getItem("arek-music-muted")') == preference
    print('OK   sled lobby pauses Ogg and silences synth without persistent mute')
    page.evaluate('ARK_BOARDS.sanki.load()')
    assert page.evaluate('ARK.board.start()'), 'sled board failed to start'
    page.wait_for_function('ARK.board.run && ARK.board.run.phase === "run"', timeout=20000)
    assert page.evaluate('!MUSIC.mainPlaying && MUSIC.busGain < 0.01 && MUSIC.musicSuppressed && MUSIC.musicGain < 0.01 && !MUSIC.muted')
    print('OK   active sled run is effects-only, village music stays silent')
    page.evaluate('ARK.board.toLobby()')
    page.wait_for_timeout(400)
    assert page.evaluate('!MUSIC.mainPlaying && MUSIC.busGain < 0.01 && MUSIC.musicSuppressed && MUSIC.musicGain < 0.01')
    page.evaluate('ARK.board.close()')
    page.wait_for_function('MUSIC.mainPlaying', timeout=5000)
    assert page.evaluate('localStorage.getItem("arek-music-muted")') == preference
    print('OK   village music resumes on exit; preference unchanged')
    page.evaluate('ARK.board.open("sprint")')
    page.wait_for_timeout(400)
    assert page.evaluate('MUSIC.mainPlaying'), 'suppressing sled audio must not suppress other games'
    page.evaluate('ARK.board.close(); MUSIC.setMuted(true); ARK.board.open("sanki")')
    page.wait_for_timeout(400)
    assert page.evaluate('MUSIC.muted && !MUSIC.mainPlaying')
    page.evaluate('ARK.board.close()')
    page.wait_for_timeout(400)
    assert page.evaluate('MUSIC.muted && localStorage.getItem("arek-music-muted")==="1"')
    assert not errors, errors
    # A direct sled link must not briefly select the entrance/village soundtrack either.
    page.goto(URL + '?play=sanki&lobby=1')
    page.wait_for_function('window.__devtools && __devtools.playStatus === "started"')
    page.wait_for_function('MUSIC.musicSuppressed && MUSIC.musicGain < 0.01 && !MUSIC.mainPlaying')
    assert page.evaluate('MUSIC.allMainEls.every(el => el.paused || el.ended)')
    print('OK   direct sled launch remains effects-only through loading and lobby')
    assert not errors, errors
    browser.close()
print('PASS sled-specific music suppression, resume and mute preference isolation')
