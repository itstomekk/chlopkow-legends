"""BIJATYKA: a frozen fighter is drawn as an ice-tinted silhouette, never as a rectangle.

Run ONLY through the isolated runner:
    ARK_URL=http://127.0.0.1:<port>/index.html python test/isolated_browser_runner.py test/brawl_frozen_look_test.py
Env: FROZEN_OUT = folder for the review screenshot (default gen/brawl/parallax-review).
"""
import os
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
URL = os.environ.get("ARK_URL", "http://127.0.0.1:8874/index.html")
OUT = Path(os.environ.get("FROZEN_OUT", ROOT / "gen" / "brawl" / "parallax-review"))
OUT.mkdir(parents=True, exist_ok=True)
FAILS = []
F = "ARK.brawl.fight"

# Record every box fill/stroke and every silhouette (canvas-sourced) drawImage on the fight canvas.
CAPTURE = """
window.__boxes = []; window.__sil = 0;
const _fr = CanvasRenderingContext2D.prototype.fillRect, _sr = CanvasRenderingContext2D.prototype.strokeRect, _di = CanvasRenderingContext2D.prototype.drawImage;
CanvasRenderingContext2D.prototype.fillRect = function (x, y, w, h) { if (this.canvas && this.canvas.id === 'brawl-canvas' && w >= 40 && w <= 80 && h >= 90 && h <= 130) window.__boxes.push(['fill', w, h]); return _fr.call(this, x, y, w, h); };
CanvasRenderingContext2D.prototype.strokeRect = function (x, y, w, h) { if (this.canvas && this.canvas.id === 'brawl-canvas' && w >= 40 && w <= 80 && h >= 90 && h <= 130) window.__boxes.push(['stroke', w, h]); return _sr.call(this, x, y, w, h); };
CanvasRenderingContext2D.prototype.drawImage = function (img, ...a) { if (this.canvas && this.canvas.id === 'brawl-canvas' && img instanceof HTMLCanvasElement && img.width > 500) window.__sil++; return _di.call(this, img, ...a); };
"""


def check(ok, msg):
    print(("OK   " if ok else "FAIL ") + msg)
    if not ok:
        FAILS.append(msg)


def ev(page, js, arg=None):
    return page.evaluate(js, arg) if arg is not None else page.evaluate(js)


def frame(page):
    return ev(page, "() => { window.__boxes.length = 0; window.__sil = 0; ARK.brawl.render(); return { boxes: window.__boxes.slice(), sil: window.__sil }; }")


with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page(viewport={"width": 1280, "height": 720})
    page.add_init_script(CAPTURE)
    errors, bad = [], []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("response", lambda r: bad.append((r.status, r.url)) if r.status >= 400 else None)
    page.goto(URL, wait_until="domcontentloaded")
    page.wait_for_function("window.ARK && window.ARK.brawl && window.ARK.brawl.venue")
    if ev(page, "window.ARK.scene") != "play":
        page.keyboard.press("KeyN")
        page.locator("#player-name-input").fill("Pilot")
        page.keyboard.press("Enter")
        page.wait_for_function("window.ARK.scene === 'play'")
    ev(page, """() => { const b = ARK.brawl; if (b.ui) b.close(); b.open();
        b.setOpts({ stage: 'farmyard', items: false, sound: false, effects: true, parallax: true });
        b.setSlots([{ type: 'human', fighter: 'damian', ctrl: 'kb1', team: '' }, { type: 'human', fighter: 'edytka', ctrl: 'kb2', team: '' },
                    { type: 'off', fighter: 'renik', ctrl: 'kb3', team: '' }, { type: 'off', fighter: 'arek', ctrl: 'pad1', team: '' }]);
        b.start(); }""")
    page.wait_for_function(f"{F} && {F}.phase === 'fight'")
    ev(page, "ARK.brawl.loaded()")
    page.wait_for_timeout(600)
    ev(page, f"""() => {{ const f = {F}; f.paused = true; f.cam = 80; const [a, e] = f.fighters;
        a.x = 420; a.z = 120; a.face = 1; e.x = 640; e.z = 120; e.face = -1; e.mp = 500;
        for (const q of f.fighters) {{ q.st = 'stand'; q.t = 0; q.inv = 0; q.vx = q.vy = q.vz = 0; q.y = 0; q.flash = 0; q.hist = []; }} }}""")
    base = frame(page)
    check(base["boxes"] == [] and base["sil"] == 0, f"standing fighters: no box, no ice silhouette ({base})")
    # Edytka's real ice power: DEFEND, down, ATTACK on the arrow keyboard
    page.keyboard.down("ShiftRight"); ev(page, "ARK.brawl.step(3)")
    page.keyboard.down("ArrowDown"); ev(page, "ARK.brawl.step(3)")
    page.keyboard.up("ArrowDown"); page.keyboard.up("ShiftRight")
    page.keyboard.press("Period")
    frozen = False
    for _ in range(80):
        ev(page, "ARK.brawl.step(1)")
        if ev(page, f"{F}.fighters[0].st") == "frozen":
            frozen = True
            break
    check(frozen, "Edytka's ice shard freezes the target")
    ev(page, "ARK.brawl.step(6)")
    check(ev(page, f"{F}.fighters[0].st") == "frozen", "target is still frozen for the check")
    fr = frame(page)
    check(fr["boxes"] == [], f"frozen: no 60x110-style box is filled or stroked ({fr['boxes']})")
    check(fr["sil"] >= 5, f"frozen: outline x4 + tint come from the sprite's own silhouette ({fr['sil']} silhouette draws)")
    page.screenshot(path=str(OUT / "frozen_silhouette.png"))
    # end-of-freeze blink phase must also stay box-free
    ev(page, f"{F}.fighters[0].t = {F}.fighters[0].frozenDur - 0.1")
    check(frame(page)["boxes"] == [], "end-of-freeze blink: still no box")
    ev(page, "ARK.brawl.step(40)")
    check(ev(page, f"{F}.fighters[0].st") != "frozen", "the ice shatters or wears off")
    after = frame(page)
    check(after["sil"] == 0 and after["boxes"] == [], f"thawed: no ice silhouette left ({after})")
    check(not errors, f"no page errors ({errors})")
    check(not bad, f"no HTTP >= 400 ({bad})")
    browser.close()

print("RESULT: FAIL" if FAILS else "PASS: brawl frozen look")
sys.exit(1 if FAILS else 0)
