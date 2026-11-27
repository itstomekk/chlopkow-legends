"""Intro falcon on the boot splash: takes off from its painted spot, loops around the church (front + behind
the logo), lands on the shed roof; never delays boot.

    ARK_URL=http://127.0.0.1:8841/index.html python test/isolated_browser_runner.py test/splash_bird_test.py

Named splash_* so the isolated runner does not wait for boot 'ready' on navigation (map.json is gated here).
"""
import json
import os
from io import BytesIO
from pathlib import Path

from PIL import Image
from playwright.sync_api import sync_playwright

URL = os.environ.get("ARK_URL", "http://127.0.0.1:8799/index.html")
ROOT = Path(__file__).resolve().parents[1]
META = json.loads((ROOT / "docs" / "img" / "intro-bird.json").read_text())
SHOTS = Path(os.environ.get("ARK_SPLASH_SHOTS", "C:/Users/Lenovo/AppData/Local/hermes/cache/scratch/chlopkow-intro-bird"))
SHOTS.mkdir(parents=True, exist_ok=True)
PERCH_AT = (248, 143)   # docs/js/intro-bird.js PERCH_AT, logo px

GATE = """(() => {
  const nativeFetch = window.fetch.bind(window);
  let release; const gate = new Promise(r => { release = r; });
  window.__releaseBootMap = () => { window.__bootMapReleased = true; release(); };
  window.fetch = (input, ...args) => {
    const url = typeof input === 'string' ? input : input.url;
    if (!window.__bootMapReleased && String(url).includes('map.json')) return gate.then(() => nativeFetch(input, ...args));
    return nativeFetch(input, ...args);
  };
})()"""

SAMPLE = """(() => { const b = document.querySelector('#boot-splash-bird'); const s = window.__introBird;
  const r = b ? b.getBoundingClientRect() : null;
  return {status: s.status, phase: s.phase, sheet: s.sheet, layer: s.layer, facing: s.facing, frame: s.frame,
    u: s.u, v: s.v, s: s.s, covered: s.covered, stage: __arkBoot.stage,
    rect: r && {l: r.left, t: r.top, w: r.width, h: r.height}, z: b && getComputedStyle(b).zIndex}; })()"""


def isolate(page):
    page.route('https://esm.sh/**', lambda route: route.fulfill(
        status=200, content_type='application/javascript', body='export {};'))
    page.route_web_socket('wss://**', lambda socket: socket.close())


def new_page(browser, viewport, reduced=False, block=None):
    page = browser.new_page(viewport=viewport)
    isolate(page)
    if reduced:
        page.emulate_media(reduced_motion="reduce")
    if block:
        page.route(f"**/img/{block}", lambda route: route.fulfill(status=404, body="missing"))
    errors, bad = [], []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("response", lambda r: bad.append(f"{r.status} {r.url}") if r.status >= 400 and not (block and block in r.url) else None)
    page.add_init_script(GATE)
    return page, errors, bad


def art_rect(page):
    return page.evaluate("__introBirdArtRect()")


def finish_boot(page):
    page.evaluate("window.__releaseBootMap()")
    page.wait_for_function("window.__arkBoot && window.__arkBoot.stage === 'ready'", timeout=60000)
    page.wait_for_function("window.__introBird.status === 'done'", timeout=5000)
    assert page.evaluate("!document.querySelector('#boot-splash-bird') && !document.querySelector('#boot-splash-bird-cover')"), \
        "bird and cover must be removed after boot"


def dark_share(png_bytes):
    im = Image.open(BytesIO(png_bytes)).convert("L")
    px = list(im.getdata())
    return sum(1 for p in px if p < 12) / len(px)


def flight(browser, viewport, tag):
    page, errors, bad = new_page(browser, viewport)
    page.goto(URL, wait_until="domcontentloaded")
    page.wait_for_function("window.__introBird && window.__introBird.phase === 'hold'", timeout=10000)
    s = page.evaluate(SAMPLE)
    r = art_rect(page)
    k = r["width"] / META["takeoff"]["logo"][0]
    box = META["takeoff"]["box"]
    assert s["sheet"] == "takeoff" and s["covered"], s
    assert abs(s["rect"]["l"] - (r["left"] + box[0] * k)) < 1.5 and abs(s["rect"]["t"] - (r["top"] + box[1] * k)) < 1.5, \
        f"take-off copy must sit exactly on the painted falcon: {s['rect']} vs art {r}"
    assert abs(s["rect"]["w"] - (box[2] - box[0]) * k) < 1.5, s
    page.screenshot(path=str(SHOTS / f"{tag}-hold.png"))
    # Record every animation frame in the page; Python polling can miss the short pass behind the tower.
    page.evaluate("""(() => { window.__birdLog = []; const rec = () => { const s = __introBird;
      if (s.status === 'done') return; const b = document.querySelector('#boot-splash-bird');
      __birdLog.push({status: s.status, phase: s.phase, layer: s.layer, facing: s.facing, frame: s.frame, u: s.u, s: s.s,
        stage: __arkBoot.stage, z: b && getComputedStyle(b).zIndex});
      if (s.status !== 'perched') requestAnimationFrame(rec); }; requestAnimationFrame(rec); })()""")
    shots = set()
    page.wait_for_function("__introBird.phase === 'loop' && __introBird.layer === 'front' && __introBird.s > .2 && __introBird.u > .45",
                           polling="raf", timeout=10000)
    page.screenshot(path=str(SHOTS / f"{tag}-front.png"))
    shots.add("front")
    # the painted falcon stays covered while the animated one is elsewhere
    clip = {"x": r["left"] + box[0] * k, "y": r["top"] + box[1] * k,
            "width": (box[2] - box[0]) * k, "height": (box[3] - box[1]) * k}
    share = dark_share(page.screenshot(clip=clip))
    assert share > .97, f"painted falcon must be hidden during flight (dark share {share:.3f})"
    page.wait_for_function("__introBird.layer === 'back' && __introBird.u > .5 && __introBird.u < .66",
                           polling="raf", timeout=10000)
    page.screenshot(path=str(SHOTS / f"{tag}-behind-tower.png"))
    shots.add("behind")
    page.wait_for_function("__introBird.status === 'perched'", timeout=10000)
    samples = page.evaluate("__birdLog")
    assert all(x["stage"] == "loading" for x in samples), "the bird must not change boot stages"
    loop = [x for x in samples if x["phase"] == "loop"]
    front = [x for x in loop if x["layer"] == "front"]
    back = [x for x in loop if x["layer"] == "back"]
    assert len(front) >= 10 and len(back) >= 5, f"loop needs a front and a back half: {len(front)} / {len(back)}"
    assert all(x["z"] == "1" for x in back) and all(x["z"] == "3" for x in front), \
        "back half behind the logo (z 1), front half above it (z 3)"
    mean = lambda xs: sum(xs) / len(xs)
    assert mean([x["s"] for x in back]) < .7 * mean([x["s"] for x in front]) and \
        max(x["s"] for x in back) < .7 * max(x["s"] for x in front), "behind the logo it must look smaller (farther)"
    assert any(.53 < x["u"] < .64 for x in back), "the back half must pass behind the church tower"
    assert {1, -1} <= {x["facing"] for x in loop}, "it must fly both ways round the loop"
    assert len({x["frame"] for x in loop}) >= 3, "wings must flap"
    assert any(x["phase"] == "landing" for x in samples), "landing phase missing"
    assert samples[-1]["status"] == "perched", f"falcon never landed: {samples[-1]}"
    assert {"behind", "front"} <= shots, shots
    # feet on the shed ridge
    page.wait_for_timeout(400)
    s = page.evaluate(SAMPLE)
    r = art_rect(page)
    k = r["width"] / META["takeoff"]["logo"][0]
    pm = META["perch"]
    feet_x = s["rect"]["l"] + pm["anchor"][0] / pm["w"] * s["rect"]["w"]
    feet_y = s["rect"]["t"] + pm["anchor"][1] / pm["h"] * s["rect"]["h"]
    want_x, want_y = r["left"] + PERCH_AT[0] * k, r["top"] + PERCH_AT[1] * k
    assert abs(feet_x - want_x) < 2 and abs(feet_y - want_y) < 2, \
        f"feet must be on the shed ridge: {feet_x:.1f},{feet_y:.1f} vs {want_x:.1f},{want_y:.1f}"
    page.screenshot(path=str(SHOTS / f"{tag}-perched.png"))
    finish_boot(page)
    assert not errors and not bad, f"errors {errors} bad responses {bad}"
    page.close()
    print(f"PASS flight {tag}: {len(front)} front / {len(back)} back samples, landed on the shed")


def reduced_motion(browser):
    page, errors, bad = new_page(browser, {"width": 1280, "height": 720}, reduced=True)
    page.goto(URL, wait_until="domcontentloaded")
    page.wait_for_function("window.__introBird.status === 'perched'", timeout=10000)
    a = page.evaluate(SAMPLE)
    page.wait_for_timeout(800)
    b = page.evaluate(SAMPLE)
    assert a["sheet"] == "perch" and a["covered"] and a["rect"] == b["rect"], f"reduced motion: static falcon on the roof {a} {b}"
    finish_boot(page)
    assert not errors and not bad, f"errors {errors} bad {bad}"
    page.close()
    print("PASS reduced motion: falcon sits still on the roof")


def sprite_missing(browser):
    page, errors, bad = new_page(browser, {"width": 1280, "height": 720}, block="intro-bird-fly.png")
    page.goto(URL, wait_until="domcontentloaded")
    page.wait_for_function("window.__introBird.status === 'sprite-missing'", timeout=10000)
    assert page.evaluate("!document.querySelector('#boot-splash-bird-cover')"), "no cover: the painted falcon must stay"
    assert page.evaluate("document.querySelector('#boot-splash-logo').getAttribute('src')") == "img/boot-logo.png"
    page.evaluate("window.__releaseBootMap()")
    page.wait_for_function("window.__arkBoot.stage === 'ready'", timeout=60000)
    assert not errors and not bad, f"errors {errors} bad {bad}"
    page.close()
    print("PASS sprite missing: painted falcon stays, boot unaffected")


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch()
        flight(browser, {"width": 1280, "height": 720}, "desktop")
        flight(browser, {"width": 390, "height": 844}, "mobile")
        flight(browser, {"width": 900, "height": 300}, "short")      # object-fit: contain letterboxes the logo
        reduced_motion(browser)
        sprite_missing(browser)
        browser.close()
    print("PASS splash_bird_test")


if __name__ == "__main__":
    main()
