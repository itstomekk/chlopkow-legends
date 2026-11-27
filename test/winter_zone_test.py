"""Winter pilot real-browser contract. Always run via isolated_browser_runner.py."""
import json
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

BASE = os.environ.get('ARK_URL', 'http://127.0.0.1:6906/index.html').split('?')[0]
OUT = Path(os.environ.get('ARK_SHOTS', 'gen/winter-zone/browser'))
OUT.mkdir(parents=True, exist_ok=True)

with sync_playwright() as p:
    browser = p.firefox.launch(headless=True)
    ctx = browser.new_context(viewport={'width': 1280, 'height': 800})
    page = ctx.new_page()
    errors, bad, requests = [], [], []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('response', lambda r: bad.append([r.status, r.url]) if r.status >= 400 else None)
    page.on('request', lambda r: requests.append(r.url))
    page.goto(BASE + '?winter=1&play=world&music=0')
    page.wait_for_function('!!window.__game', timeout=60000)
    assert page.evaluate('!!window.__winterZone'), 'Winter plugin must be installed on winter=1 URL'
    if os.environ.get('WINTER_RED'):
        raise SystemExit(0)
    page.wait_for_function('__winterZone.active && ARK.scene === "play"', timeout=60000)
    meta = page.evaluate('__winterZone.metadata')
    inside, outside, edge = (meta['testPoints'][k] for k in ('inside', 'outside', 'boundary'))

    def teleport(point):
        page.evaluate('(p) => ARK.teleport(p[0], p[1])', point)
        page.wait_for_function('''() => {
          const a = ARK, c = a.camera, w = a.ctx.canvas.width / a.zoom, h = a.ctx.canvas.height / a.zoom;
          if (!c) return false;
          const x = Math.max(w / 2, Math.min(a.MAP.w - w / 2, a.P.x));
          const y = Math.max(h / 2, Math.min(a.MAP.h - h / 2, a.P.y - 16));
          return Math.abs(c.toWorld(a.ctx.canvas.width / 2, a.ctx.canvas.height / 2)[0] - x) < 1.2 && Math.abs(c.toWorld(a.ctx.canvas.width / 2, a.ctx.canvas.height / 2)[1] - y) < 1.2;
        }''')

    def audit(target):
        axe_path = os.environ.get('ARK_AXE')
        if not axe_path:
            return None
        target.add_script_tag(path=axe_path)
        return target.evaluate('''async () => (await axe.run(document, {runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa']}})).violations.map(v=>({id:v.id,targets:v.nodes.map(n=>n.target)}))''')

    teleport(inside)
    page.wait_for_function('__winterZone.effects.intensity > .85 && __winterZone.effects.snowDrawn > 0')
    desktop_audit = audit(page)
    assert page.evaluate('__winterZone.effects.windGain') == 0, 'music=0 mutes winter sounds'
    page.screenshot(path=str(OUT / 'winter-inside.png'))
    # Unlock real audio with a key gesture and use the game's existing K mute control.
    page.keyboard.press('k')
    page.wait_for_function('__winterZone.effects.audioUnlocked && !MUSIC.muted && __winterZone.effects.windGain > .1')
    page.wait_for_function('__winterZone.audioState().state === "running" && __winterZone.audioState().masterGain > .1')
    page.evaluate('window.__winterStart = {x:ARK.P.x,y:ARK.P.y}')
    before = page.evaluate('__winterZone.effects.crunchCount')
    # Find a short reachable lane, then exercise actual movement input.
    direction = page.evaluate('''() => {
      const a=ARK; const dirs=[['ArrowRight',1,0],['ArrowLeft',-1,0],['ArrowDown',0,1],['ArrowUp',0,-1]];
      return dirs.find(([,dx,dy]) => [8,16,24,32].every(d => !a.blocked(a.P.x+dx*d,a.P.y+dy*d) && __winterZone.intensityAt(a.P.x+dx*d,a.P.y+dy*d)>.7))?.[0];
    }''')
    assert direction, 'winter sample must have a walkable lane'
    page.keyboard.down(direction)
    page.wait_for_function('Math.hypot(ARK.P.x-__winterStart.x, ARK.P.y-__winterStart.y)>18')
    page.keyboard.up(direction)
    page.wait_for_function(f'__winterZone.effects.crunchCount > {before} && __winterZone.footprints().length > 0')
    assert not page.evaluate('__winterZone.effects.audioError || null')
    page.keyboard.press('k')
    page.wait_for_function('__winterZone.effects.windGain === 0')

    teleport(edge)
    page.screenshot(path=str(OUT / 'winter-edge.png'))
    teleport(outside)
    page.wait_for_function('__winterZone.effects.intensity === 0 && __winterZone.effects.windGain === 0')
    page.screenshot(path=str(OUT / 'winter-outside.png'))
    # Interiors share neither weather nor footprints, even if their local coords intersect the region.
    church = page.evaluate('ARK.MAP.pois.find(p => p.key === "church")')
    teleport([church['x'], church['y'] + 40])
    page.keyboard.press('KeyE')
    page.wait_for_function('!!ARK.room')
    page.wait_for_function('__winterZone.effects.intensity === 0 && __winterZone.effects.snowDrawn === 0')
    page.screenshot(path=str(OUT / 'winter-interior.png'))
    ctx.close()

    # The unflagged path makes no winter metadata/image request and creates no plugin state.
    control = browser.new_page(viewport={'width':1280,'height':800})
    control_requests = []
    control.on('request', lambda r: control_requests.append(r.url))
    control.on('pageerror', lambda e: errors.append(str(e)))
    control.on('response', lambda r: bad.append([r.status, r.url]) if r.status >= 400 else None)
    control.goto(BASE + '?play=world&music=0')
    control.wait_for_function('!!window.__game && ARK.scene === "play"')
    control_audit = audit(control)
    assert desktop_audit == control_audit, {'winter':desktop_audit,'normal':control_audit}
    assert control.evaluate('typeof window.__winterZone') == 'undefined'
    assert not any('/winter-zone.json' in u or '_winter.png' in u or 'winter_zone_mask.png' in u for u in control_requests)
    control.close()

    # Reduced motion keeps the static snow but omits animated snowfall on mobile.
    mobile_ctx = browser.new_context(viewport={'width':390,'height':844}, reduced_motion='reduce')
    mobile = mobile_ctx.new_page()
    mobile.on('pageerror', lambda e: errors.append(str(e)))
    mobile.on('response', lambda r: bad.append([r.status, r.url]) if r.status >= 400 else None)
    mobile.goto(BASE + f'?winter=1&play=world&music=0&x={inside[0]}&y={inside[1]}')
    mobile.wait_for_function('!!window.__winterZone && __winterZone.active && ARK.scene === "play"')
    mobile.wait_for_function('__winterZone.effects.intensity > .85')
    assert mobile.evaluate('__winterZone.effects.snowDrawn') == 0
    assert mobile.evaluate('document.documentElement.scrollWidth <= innerWidth')
    mobile.screenshot(path=str(OUT / 'winter-mobile.png'))
    mobile_audit = audit(mobile)
    mobile.goto(BASE + '?play=world&music=0')
    mobile.wait_for_function('!!window.__game && ARK.scene === "play"')
    mobile_control_audit = audit(mobile)
    assert mobile_audit == mobile_control_audit, {'winter':mobile_audit,'normal':mobile_control_audit}
    mobile_ctx.close()

    fallback_ctx = browser.new_context()
    fallback_ctx.route('**/img/winter_zone_mask.png', lambda route: route.fulfill(status=404, body='Deliberate missing winter mask'))
    fallback = fallback_ctx.new_page()
    fallback.on('pageerror', lambda e: errors.append(str(e)))
    fallback_bad = []
    fallback.on('response', lambda r: fallback_bad.append([r.status,r.url]) if r.status >= 400 else None)
    fallback.goto(BASE + f'?winter=1&play=world&music=0&x={inside[0]}&y={inside[1]}')
    fallback.wait_for_function('!!window.__game && ARK.scene === "play"')
    assert fallback.evaluate('!__winterZone.active && !!__winterZone.error && __winterZone.currentIntensity() === 0')
    fallback.evaluate('window.__winterStart = {x:ARK.P.x,y:ARK.P.y}')
    fallback.keyboard.down(direction)
    fallback.wait_for_function('Math.hypot(ARK.P.x-__winterStart.x, ARK.P.y-__winterStart.y)>12')
    fallback.keyboard.up(direction)
    assert fallback.evaluate('__winterZone.effects.snowDrawn === 0 && __winterZone.footprints().length === 0')
    assert len(fallback_bad) == 1 and fallback_bad[0][0] == 404 and fallback_bad[0][1].endswith('/img/winter_zone_mask.png'), fallback_bad
    fallback_ctx.close()
    browser.close()
    assert not errors, errors
    assert not bad, bad
    print(json.dumps({'PASS':['flag gating','inside/outside boundary','falling snow','real movement footprints','running wind/crunch audio graph','existing mute control','interior suppression','unchanged normal URL','mobile reduced motion','missing-pack playable fallback'], 'inside':inside,'outside':outside,'boundary':edge,'page_errors':errors,'http_errors':bad,'expected_fallback_http_errors':fallback_bad,'axe':{'desktop':desktop_audit,'mobile':mobile_audit,'no_new_violations':desktop_audit is not None}}, ensure_ascii=False))
