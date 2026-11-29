"""BIJATYKA farmyard parallax: real Canvas drawImage calls, real held keys, fallbacks, option persistence.

Run ONLY through the isolated runner (a bare run publishes arrivals to public Nostr):

    ARK_URL=http://127.0.0.1:<port>/index.html python test/isolated_browser_runner.py test/brawl_parallax_test.py

Env: PARALLAX_OUT = folder for review screenshots (default gen/brawl/parallax-review).
Contract under test (docs/js/brawl.js STAGES.farmyard): world 1120, view 960x540, camera 0..160 (start 80),
layers far/church/near drawn back to front at x = -80 - (cam - 80) * factor (.55/.75/1), width 1120, height 540.
"""
import json
import os
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
URL = os.environ.get("ARK_URL", "http://127.0.0.1:8874/index.html")
OUT = Path(os.environ.get("PARALLAX_OUT", ROOT / "gen" / "brawl" / "parallax-review"))
OUT.mkdir(parents=True, exist_ok=True)
FAILS = []
F = "ARK.brawl.fight"
LAYERS = ["far.webp", "church.webp", "near.webp"]
CLEAR_LS = "['keys', 'slots', 'opts'].forEach(k => localStorage.removeItem('ark_brawl_' + k + '_v1'))"

# Wrap the real Canvas API: every stage image drawn on the fight canvas and every HUD string.
CAPTURE = """
window.__stageDraws = []; window.__texts = [];
const _draw = CanvasRenderingContext2D.prototype.drawImage;
CanvasRenderingContext2D.prototype.drawImage = function (image, ...args) {
  if (this.canvas && this.canvas.id === 'brawl-canvas' && image && image.src && /farmyard_parallax\\/|\\/stage_/.test(image.src))
    window.__stageDraws.push({ src: image.src.split('/').pop(), args: [...args] });
  return _draw.call(this, image, ...args);
};
const _text = CanvasRenderingContext2D.prototype.fillText;
CanvasRenderingContext2D.prototype.fillText = function (t, ...a) {
  if (this.canvas && this.canvas.id === 'brawl-canvas') window.__texts.push(String(t));
  return _text.call(this, t, ...a);
};
"""


def check(ok, msg):
    print(("OK   " if ok else "FAIL ") + msg)
    if not ok:
        FAILS.append(msg)


def ev(page, js, arg=None):
    return page.evaluate(js, arg) if arg is not None else page.evaluate(js)


class Watch:
    """Page errors, failed responses and parallax-layer requests of one page."""

    def __init__(self, page):
        self.errors, self.bad, self.layer_requests = [], [], []
        page.on("pageerror", lambda e: self.errors.append(str(e)))
        page.on("response", lambda r: self.bad.append((r.status, r.url)) if r.status >= 400 else None)
        page.on("request", lambda r: self.layer_requests.append(r.url.split("/")[-1]) if "farmyard_parallax/" in r.url else None)


def render_at(page, cam=None):
    """Render once on the real canvas and return the stage draws and HUD strings of that frame."""
    return ev(page, """cam => { const b = ARK.brawl; if (cam !== null) b.fight.cam = cam;
        window.__stageDraws.length = 0; window.__texts.length = 0; b.render();
        return { draws: window.__stageDraws.slice(), texts: window.__texts.slice() }; }""", cam)


def names(frame):
    return [d["src"] for d in frame["draws"]]


def start_game(page):
    page.goto(URL, wait_until="domcontentloaded")
    page.wait_for_function("window.ARK && window.ARK.brawl && window.ARK.brawl.venue")
    if ev(page, "window.ARK.scene") != "play":
        page.keyboard.press("KeyN")
        page.locator("#player-name-input").fill("Pilot")
        page.keyboard.press("Enter")
        page.wait_for_function("window.ARK.scene === 'play'")


def reload_brawl(page):
    page.reload(wait_until="domcontentloaded")
    page.wait_for_function("window.ARK && window.ARK.brawl && window.ARK.brawl.venue")


def duel(page, stage="farmyard", frozen_dummy=True, items=False):
    """Human P1 (kb1) against a P2 that stands still, so P1 alone drives the camera."""
    ev(page, """o => { const b = ARK.brawl; if (b.fight) b.end(); if (!b.ui) b.open();
        b.setOpts({ stage: o.stage, items: o.items, sound: false, effects: false });
        b.setSlots([{ type: 'human', fighter: 'arek', ctrl: 'kb1', team: '' }, { type: 'cpu', fighter: 'edytka', ctrl: 'kb2', team: '' },
                    { type: 'off', fighter: 'renik', ctrl: 'kb3', team: '' }, { type: 'off', fighter: 'arek', ctrl: 'pad1', team: '' }]);
        b.start(); }""", {"stage": stage, "items": items})
    page.wait_for_function(f"{F} && {F}.phase === 'fight'")
    if frozen_dummy:
        ev(page, f"{F}.fighters[1].cpu = false; {F}.fighters[1].ctrl = 'none'")
    ev(page, "ARK.brawl.loaded()")
    ev(page, f"{F}.paused = true")


def hold(page, key, ticks):
    page.keyboard.down(key)
    ev(page, "n => ARK.brawl.step(n)", ticks)
    page.keyboard.up(key)


def stage_checks(page):
    st = ev(page, "ARK.brawl.STAGES.farmyard")
    check(st["world"] == 1120 and st["cam0"] == 80, f"farmyard world {st['world']}, start camera {st['cam0']}")
    check([l[0] + ".webp" for l in st["parallax"]["layers"]] == LAYERS and [l[1] for l in st["parallax"]["layers"]] == [.55, .75, 1],
          "layers far/church/near with factors .55/.75/1")
    check(ev(page, f"{F}.ww") == 1120 and ev(page, f"{F}.stage") == "farmyard", "fight uses the 1120 px farmyard world")
    frames = {cam: render_at(page, cam) for cam in (0, 80, 160)}
    for cam, frame in frames.items():
        check(names(frame) == LAYERS, f"cam {cam}: Canvas draws exactly {LAYERS} in order (got {names(frame)})")
        for d in frame["draws"]:
            x, y, dw, dh = d["args"]
            check(x <= 0 and x + dw >= 960 and y == 0 and dw == 1120 and dh == 540, f"cam {cam} {d['src']} covers the 960x540 view ({d['args']})")
    xs = {cam: [d["args"][0] for d in frames[cam]["draws"]] for cam in frames}
    check(xs[80] == [-80, -80, -80], f"neutral camera: all layers at x=-80 ({xs[80]})")
    check([xs[160][i] - xs[0][i] for i in range(3)] == [-88, -120, -160], f"cam 0->160 offsets far/church/near = -88/-120/-160 ({xs[0]} -> {xs[160]})")
    check(render_at(page, 80) == render_at(page, 80), "stationary camera draws identical frames (no drift)")
    check("ZACHÓD" not in frames[80]["texts"] and "WEST" not in frames[80]["texts"], "road progress bar absent on the farmyard")
    ev(page, "ARK.brawl.setOpts({ parallax: false })")
    flats = {cam: render_at(page, cam) for cam in (0, 80, 160)}
    check(all(names(f) == ["stage_farmyard.webp"] for f in flats.values()), "parallax off: only the original stage image is drawn")
    check([f["draws"][0]["args"] for f in flats.values()] == [[0, 0, 1120, 540], [-80, 0, 1120, 540], [-160, 0, 1120, 540]],
          "flat variant: x=-cam, width 1120 (same camera and world as the near layer)")
    check(xs[0][2] == 0 and xs[80][2] == -80 and xs[160][2] == -160, "near layer sits exactly where the flat image sits")
    ev(page, "ARK.brawl.setOpts({ parallax: true })")
    check(names(render_at(page, 80)) == LAYERS, "parallax back on: three layers again")


def movement_checks(page):
    ev(page, f"""() => {{ const f = {F}; f.cam = 80; const [a, d] = f.fighters;
        a.x = 400; a.z = 100; a.face = 1; d.x = 460; d.z = 100; d.face = -1;
        for (const p of f.fighters) {{ p.st = 'stand'; p.t = 0; p.inv = 0; p.vx = p.vy = p.vz = 0; p.y = 0; p.running = 0; p.hist = []; p.hp = p.hpMax; p.hpDark = p.hpMax; }} }}""")
    hp0 = ev(page, f"{F}.fighters[1].hp")
    page.keyboard.press("KeyF")
    for _ in range(40):
        ev(page, "ARK.brawl.step(2)")
        if ev(page, f"{F}.fighters[1].hp") < hp0:
            break
    check(ev(page, f"{F}.fighters[1].hp") < hp0, "real ATTACK key hits the dummy while the layered stage is active")
    check(len(names(render_at(page))) == 3, "layers keep drawing after an attack")
    ev(page, f"{F}.fighters[1].hp = {F}.fighters[1].hpMax; {F}.fighters[1].st = 'stand'; {F}.fighters[1].t = 0; {F}.fighters[1].vx = 0; {F}.fighters[1].x = 300")
    ev(page, f"{F}.fighters[0].x = 420; {F}.cam = 80")
    x0 = ev(page, f"{F}.fighters[0].x")
    hold(page, "KeyD", 150)
    s = ev(page, f"({{cam: {F}.cam, x: {F}.fighters[0].x}})")
    check(s["x"] > x0 + 100, f"held D moves the fighter ({round(x0)} -> {round(s['x'])})")
    check(s["cam"] > 100, f"camera follows to the right ({round(s['cam'])})")
    frame = render_at(page)
    cam = ev(page, f"{F}.cam")
    check([d["args"][0] for d in frame["draws"]] == [round(-80 - (cam - 80) * k) for k in (.55, .75, 1)],
          f"drawn offsets follow the live camera {round(cam, 1)}: {[d['args'][0] for d in frame['draws']]}")
    hold(page, "KeyA", 220)
    cam_l = ev(page, f"{F}.cam")
    check(cam_l < cam - 20, f"held A pans back ({round(cam)} -> {round(cam_l)})")
    ev(page, "ARK.brawl.step(300)")
    c1 = ev(page, f"{F}.cam"); ev(page, "ARK.brawl.step(120)"); c2 = ev(page, f"{F}.cam")
    check(abs(c1 - c2) < 0.01, f"camera does not drift while nobody moves ({c1:.3f} -> {c2:.3f})")
    check(render_at(page) == render_at(page), "two renders of a still camera are identical")
    # both ends of the scroll range, with a real fighter pushing into the edge
    for edge, key in (("right", "KeyD"), ("left", "KeyA")):
        ev(page, f"""edge => {{ const f = {F}; f.cam = edge === 'right' ? 120 : 40; f.fighters[0].x = edge === 'right' ? 1040 : 80; f.fighters[0].vx = 0; f.fighters[0].st = 'stand';
            f.fighters[1].x = edge === 'right' ? 1000 : 120; f.fighters[1].z = 40; f.fighters[0].z = 100; }}""", edge)
        hold(page, key, 300)
        r = ev(page, f"({{cam: {F}.cam, xs: {F}.fighters.map(f => f.x)}})")
        want = 160 if edge == "right" else 0
        check(abs(r["cam"] - want) < 1.5, f"{edge}: camera reaches and holds the end ({r['cam']:.2f})")
        check(all(44 <= x <= 1076 for x in r["xs"]) and all(r["cam"] + 28 <= x <= r["cam"] + 932 or x in (44, 1076) for x in r["xs"]),
              f"{edge}: fighters stay inside the world and the view ({[round(x) for x in r['xs']]}, cam {r['cam']:.1f})")
        ox = [d["args"][0] for d in render_at(page)["draws"]]
        check(len(ox) == 3 and all(o <= 0 and o + 1120 >= 960 for o in ox), f"{edge}: layers still cover the view ({ox})")
    ev(page, f"{F}.cam = 80")


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch()

        # ============================================================ main page
        page = browser.new_page(viewport={"width": 1280, "height": 720})
        page.add_init_script(CAPTURE)
        w = Watch(page)
        start_game(page)
        ev(page, CLEAR_LS)
        page.wait_for_timeout(300)
        check(w.layer_requests == [], f"village start-up requests no parallax layers ({w.layer_requests})")
        ev(page, "ARK.brawl.open()")
        page.wait_for_timeout(300)
        check(w.layer_requests == [], f"opening the lobby on another stage requests no layers ({w.layer_requests})")
        lab = page.locator("label:has(#brawl-parallax)")
        label = lab.inner_text().strip() if lab.count() else None
        check(label in ("PARALAKSA", "PARALLAX"), f"lobby checkbox label: {label}")
        check(page.locator("#brawl-parallax").is_checked(), "parallax defaults to on")
        page.select_option("#brawl-stage", "farmyard")
        page.wait_for_function("ARK.brawl.loadParallax('farmyard').then(v => !!v)")
        check(sorted(w.layer_requests) == sorted(LAYERS), f"selecting the farmyard fetches the three layers once ({w.layer_requests})")
        check(json.loads(ev(page, "localStorage.getItem('ark_brawl_opts_v1')"))["stage"] == "farmyard", "stage choice saved")

        duel(page)
        stage_checks(page)
        movement_checks(page)

        # overlay screenshots with real fighters on the layered stage (desktop, then mobile); real-time loop stopped and the
        # fight unpaused for the shot, so no PAUZA overlay and no camera drift
        ev(page, f"window.__raf = window.requestAnimationFrame; window.requestAnimationFrame = () => 1; {F}.paused = false")
        page.wait_for_timeout(150)
        ev(page, f"{F}.cam = 80; {F}.fighters[0].x = 380; {F}.fighters[1].x = 560; {F}.fighters[0].z = 130; {F}.fighters[1].z = 150")
        render_at(page, 80)
        page.screenshot(path=str(OUT / "test_farmyard_desktop.png"))
        page.set_viewport_size({"width": 390, "height": 844})
        page.wait_for_timeout(200)
        check(names(render_at(page, 80)) == LAYERS, "mobile 390x844: layers still drawn")
        size = ev(page, "(() => { const c = document.getElementById('brawl-canvas'); return [c.clientWidth, c.clientHeight]; })()")
        check(size == [390, 844], f"mobile fight canvas fills the viewport ({size})")
        page.screenshot(path=str(OUT / "test_farmyard_mobile.png"))
        page.set_viewport_size({"width": 1280, "height": 720})
        page.wait_for_timeout(200)
        ev(page, f"window.requestAnimationFrame = window.__raf; {F}.paused = true")

        # restart through the result screen, then exit
        ev(page, f"""() => {{ const f = {F}; f.paused = false; f.fighters[0].x = 400; f.fighters[1].x = 450; f.fighters[0].z = f.fighters[1].z = 100;
            f.fighters[0].face = 1; f.fighters[1].face = -1; f.fighters[1].hp = 1; f.fighters[1].hpDark = 1; f.fighters[1].st = 'stand'; f.fighters[1].t = 0; }}""")
        page.keyboard.press("KeyF")
        for _ in range(200):
            ev(page, "ARK.brawl.step(10)")
            if ev(page, f"{F}.phase") == "over":
                break
        check(ev(page, f"{F}.phase") == "over", "a real attack finishes the fight")
        ev(page, "ARK.brawl.step(90)")
        page.keyboard.press("Enter")
        check(ev(page, f"{F}.phase") == "intro" and ev(page, f"{F}.cam") == 80, "restart: new fight starts at the neutral camera")
        ev(page, "ARK.brawl.step(120)")
        check(names(render_at(page)) == LAYERS, "restart: layers draw again")
        sx = ev(page, f"{F}.fighters.map(f => f.x - {F}.cam)")
        check(all(40 < v < 920 for v in sx), f"restart: fighters spawn inside the view ({[round(v) for v in sx]})")
        page.keyboard.press("Escape")
        check(ev(page, F) is None and page.locator("#brawl-lobby").is_visible(), "ESC leaves the fight for the lobby")

        # other stages are untouched
        duel(page, "shop", frozen_dummy=False)
        fr = render_at(page, 0)
        check(ev(page, f"{F}.ww") == 960 and names(fr) == ["stage_shop.webp"] and fr["draws"][0]["args"] == [0, 0, 960, 540], f"shop: flat stage, unchanged ({fr['draws']})")
        check("ZACHÓD" not in fr["texts"] and "WEST" not in fr["texts"], "shop: no road bar")
        duel(page, "road", frozen_dummy=False)
        fr = render_at(page, 0)
        d0 = fr["draws"][0]
        check(ev(page, f"{F}.ww") == 11540 and names(fr) == ["stage_road.webp"] and len(d0["args"]) == 8, f"road: single source-crop draw, world 11540 ({d0})")
        check(any(t in ("ZACHÓD", "WEST") for t in fr["texts"]) and any(t in ("WSCHÓD", "EAST") for t in fr["texts"]), "road: progress bar is shown")
        check(ev(page, f"{F}.cam") == 0, "road: camera starts at the west end")
        duel(page)
        check(names(render_at(page, 80)) == LAYERS, "back to the farmyard after the road: layers draw")
        page.keyboard.press("Escape")
        check(not w.errors, f"no page errors ({w.errors})")
        check(not w.bad, f"no HTTP >= 400 ({w.bad})")
        check(sorted(w.layer_requests) == sorted(LAYERS), f"each layer was fetched exactly once for the whole session ({w.layer_requests})")
        page.close()

        # ============================================================ missing layer: atomic fallback
        page = browser.new_page(viewport={"width": 1280, "height": 720})
        page.add_init_script(CAPTURE)
        w = Watch(page)
        hits = []
        page.route("**/farmyard_parallax/church.webp", lambda route: (hits.append(1), route.fulfill(status=404, content_type="text/plain", body="missing")))
        start_game(page)
        ev(page, CLEAR_LS)
        duel(page)
        page.wait_for_function("ARK.brawl.loadParallax('farmyard').then(v => v === null)")
        fr = render_at(page, 120)
        check(names(fr) == ["stage_farmyard.webp"] and fr["draws"][0]["args"] == [-120, 0, 1120, 540],
              f"church.webp missing: the whole scene falls back to the original art ({fr['draws']})")
        for cam in (0, 80, 160):
            check(names(render_at(page, cam)) == ["stage_farmyard.webp"], f"missing layer, cam {cam}: never a half set")
        hold(page, "KeyD", 60)
        page.keyboard.press("Escape")
        duel(page)
        duel(page)
        render_at(page, 80)
        check(len(hits) == 1, f"the failed layer is requested once, not on every start/render ({len(hits)})")
        check(sorted(w.layer_requests) == sorted(LAYERS), f"the other layers were fetched once each ({w.layer_requests})")
        expected = [(s, u) for s, u in w.bad if s == 404 and u.endswith("farmyard_parallax/church.webp")]
        unexpected = [(s, u) for s, u in w.bad if (s, u) not in expected]
        check(len(expected) == 1, f"controlled 404 for the faked layer observed once ({expected})")
        check(not unexpected, f"no other HTTP failures ({unexpected})")
        check(not w.errors, f"no page errors / unhandled rejections in the fallback ({w.errors})")
        page.close()

        # ============================================================ option: persistence, additive field
        page = browser.new_page(viewport={"width": 1280, "height": 720})
        page.add_init_script(CAPTURE)
        w = Watch(page)
        start_game(page)
        ev(page, "localStorage.setItem('ark_brawl_opts_v1', JSON.stringify({ stage: 'farmyard', items: false, level: 'hard', sound: false }))")   # old save: no parallax field
        reload_brawl(page)
        o = ev(page, "ARK.brawl.opts")
        check(o["parallax"] is True and o["stage"] == "farmyard" and o["level"] == "hard" and o["sound"] is False and o["items"] is False,
              f"old saved options load; the new field defaults to true; others untouched ({o})")
        ev(page, "ARK.brawl.open()")
        page.wait_for_function("ARK.brawl.loadParallax('farmyard').then(v => !!v)")   # saved stage = farmyard: layers come with the lobby
        page.locator("#brawl-parallax").uncheck()
        check(json.loads(ev(page, "localStorage.getItem('ark_brawl_opts_v1')"))["parallax"] is False, "unchecking saves parallax=false")
        reload_brawl(page)
        check(ev(page, "ARK.brawl.opts.parallax") is False, "saved off survives a reload")
        ev(page, "ARK.brawl.open()")
        check(not page.locator("#brawl-parallax").is_checked(), "lobby shows it unchecked after the reload")
        n_before = len(w.layer_requests)
        page.wait_for_timeout(300)
        check(len(w.layer_requests) == n_before, f"with the option off, no layer is requested after the reload ({w.layer_requests[n_before:]})")
        duel(page)
        fr = render_at(page, 80)
        check(names(fr) == ["stage_farmyard.webp"] and fr["draws"][0]["args"] == [-80, 0, 1120, 540], "option off: flat original over the same world and camera")
        check(len(w.layer_requests) == n_before, "starting a fight with the option off requests no layers")
        ev(page, f"{F}.paused = false")
        page.keyboard.press("F2")
        page.wait_for_function("ARK.brawl.opts.parallax === true")
        page.wait_for_function("ARK.brawl.loadParallax('farmyard').then(v => !!v)")
        ev(page, f"{F}.paused = true")
        check(names(render_at(page, 80)) == LAYERS, "F2 during the fight switches to the layers (same camera)")
        ev(page, f"{F}.paused = false")
        page.keyboard.press("F2")
        page.wait_for_function("ARK.brawl.opts.parallax === false")
        ev(page, f"{F}.paused = true")
        check(names(render_at(page, 80)) == ["stage_farmyard.webp"], "F2 again switches back to the flat art")
        page.keyboard.press("Escape")
        check(not w.errors and not w.bad, f"persistence page clean ({w.errors} {w.bad})")
        page.close()

        # ============================================================ reduced motion: default off, explicit choice wins
        page = browser.new_page(viewport={"width": 1280, "height": 720}, reduced_motion="reduce")
        w = Watch(page)
        start_game(page)
        ev(page, CLEAR_LS)
        reload_brawl(page)
        o = ev(page, "ARK.brawl.opts")
        check(o["parallax"] is False and o["effects"] is False, f"prefers-reduced-motion: parallax and effects default off ({o})")
        ev(page, "ARK.brawl.open()")
        check(not page.locator("#brawl-parallax").is_checked(), "reduced motion: checkbox unchecked by default")
        page.locator("#brawl-parallax").check()
        reload_brawl(page)
        check(ev(page, "ARK.brawl.opts.parallax") is True, "reduced motion: an explicit opt-in is remembered")
        check(not w.errors and not w.bad, f"reduced-motion page clean ({w.errors} {w.bad})")
        page.close()
        browser.close()

    print("\nFAILED: " + "; ".join(FAILS) if FAILS else "\nPASS: brawl farmyard parallax")
    sys.exit(1 if FAILS else 0)


main()
