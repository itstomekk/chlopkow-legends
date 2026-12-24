"""BITWA O STODOŁĘ greybox (docs/js/boards/stodola.js on docs/js/board.js, rules in docs/js/stodola-core.js).

Browser checks: ?play=stodola loads the engine on demand and starts a 1P run; the lobby has two rows (human/off only);
real keyboard drives the engine (held direction moves 0.75 px/frame, a held fire key gives exactly one shot);
own shots break the barn wall and then the barn (lost/base) -> results -> R restarts; Escape -> lobby; 2P co-op start;
no page errors and no HTTP >= 400. Screenshots: desktop + phone in gen/stodola/.
Usage (ALWAYS through the isolated runner):
  ARK_URL=http://127.0.0.1:<port>/index.html python test/isolated_browser_runner.py test/stodola_board_test.py"""
import os, sys
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
URL = sys.argv[1] if len(sys.argv) > 1 else os.environ.get("ARK_URL", "http://127.0.0.1:8765/index.html")
BASE = URL.split("?")[0]
SHOTS = os.environ.get("ARK_SHOTS", os.path.join(ROOT, "gen", "stodola"))
os.makedirs(SHOTS, exist_ok=True)
fails = []


def check(cond, msg):
    print(("OK   " if cond else "FAIL ") + msg)
    if not cond:
        fails.append(msg)


def watch(pg, errs, bad):
    pg.on("response", lambda r: bad.append(f"{r.status} {r.url}") if r.status >= 400 else None)
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.on("console", lambda m: errs.append(m.text) if m.type == "error" and "wss://" not in m.text and "WebSocket is already in CLOSING or CLOSED state" not in m.text else None)


def player(ev, i=0):
    return ev(f"(() => {{ const t = __board.state.game.tanks.find(t => t.side === 'player' && t.player === {i}); return t ? {{ x: t.x, y: t.y, dir: t.dir, state: t.state }} : null; }})()")


def wait_alive(pg, ev, i=0, limit=400):
    for _ in range(limit):
        t = player(ev, i)
        if t and t["state"] == "alive":
            return t
        ev("__board.step(1)")
    return player(ev, i)


with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={"width": 1280, "height": 720})
    pg = ctx.new_page(); errs, bad = [], []; watch(pg, errs, bad)
    ev = pg.evaluate

    # ---- ?play=stodola: engine is loaded on demand, then a run starts
    check(True, "start")
    pg.goto(BASE + "?play=stodola")
    pg.wait_for_function("window.__devtools && __devtools.playStatus === 'started'", timeout=30000)
    pg.wait_for_function("window.__board && __board.state && __board.state.game", timeout=15000)
    check(ev("!!window.STODOLA_CORE && !!document.querySelector('script[src$=\"js/stodola-core.js\"]')"), "engine loaded on demand by the board")
    check(ev("!document.querySelector('script[src=\"js/stodola-core.js\"][defer]')"), "engine is not an eager page script")
    ui = ev("__board.ui")
    check(ui and ui["id"] == "stodola" and len(ui["slots"]) == 2, f"two lobby rows {ui and ui['slots']}")
    check(ui and [s["type"] for s in ui["slots"]] == ["human", "off"], "default 1P: human + off")
    ev("__board.pause()")
    pg.wait_for_function("__board.state.phase === 'count' || __board.state.phase === 'run'")
    for _ in range(200):
        if ev("__board.state.phase") == "run":
            break
        ev("__board.step(1)")
    check(ev("__board.state.phase") == "run", "count -> run")
    g = ev("__board.state.game")
    check(g["phase"] == "play" and len([t for t in g["players"]]) == 1, f"engine running with one player {g['phase']}")
    t0 = wait_alive(pg, ev)
    check(t0 and t0["state"] == "alive", f"player tank alive after its spawn {t0}")
    pg.screenshot(path=os.path.join(SHOTS, "stodola_start_desktop.png"))
    pg.wait_for_function("window.__stodola && __stodola.art()", timeout=10000)
    sheet = ev("(() => { const i = new Image(); i.src = 'img/stodola_vehicles.png'; return i.decode().then(() => [i.naturalWidth, i.naturalHeight]); })()")
    check(ev("__stodola.art()") and sheet == [256, 192], f"vehicle, terrain and object sheets loaded (vehicles 2 tread frames x 4 dirs x 6 machines, 32 px) {sheet}")

    # ---- real keyboard: hold UP on the canvas, 0.75 px per frame (3 of 4 frames); the bale at block (4,9) is 32 px away
    pg.keyboard.down("ArrowUp"); ev("__board.step(40)"); pg.keyboard.up("ArrowUp")
    t1 = player(ev)
    moved = t0["y"] - t1["y"]
    check(t1["dir"] == 0 and 29 <= moved <= 31, f"held ArrowUp moved the tank up {moved} px in 40 frames (30 expected)")
    pg.keyboard.down("ArrowUp"); ev("__board.step(40)"); pg.keyboard.up("ArrowUp")
    check(player(ev)["y"] == 160, f"stopped by the straw bale above (y {player(ev)['y']}, expected 160)")
    t1 = player(ev)
    ev("__board.step(5)"); t2 = player(ev)
    check(t2["y"] == t1["y"], "released key: tank stops")

    # ---- a held fire key gives one shot only
    pg.keyboard.down("Space"); ev("__board.step(1)")
    own = "__board.state.game.bullets.filter(b => b.owner === 0 || b.owner === 'p0' || b.owner === 'player0').length"
    first = ev("__board.state.game.bullets.length")
    check(first >= 1, f"Space press fired ({first} bullet(s) on field)")
    shots = 0
    for _ in range(120):
        ev("__board.step(1)")
        shots += sum(1 for e in ev("__stodola.core.state.events") or [] if (e if isinstance(e, str) else (e.get("type") or e.get("kind"))) == "shot" and (isinstance(e, str) or e.get("player", 0) == 0))
    pg.keyboard.up("Space")
    check(shots == 0, f"holding Space for 120 frames fired no extra shot (extra: {shots})")

    # ---- P pauses the field and resumes it
    fr = "__board.state.game.frame"
    pg.keyboard.press("KeyP"); n0 = ev(fr); ev("__board.step(30)"); check(ev("__board.state.game.paused") and ev(fr) == n0, "P pauses the field"); pg.keyboard.press("KeyP"); ev("__board.step(30)"); check(ev(fr) == n0 + 30, "P again resumes it")

    # ---- Escape -> lobby, START -> new run
    pg.keyboard.press("Escape")
    check(ev("__board.ui && __board.ui.lobby && !__board.state"), "Escape returns to the lobby")
    pg.screenshot(path=os.path.join(SHOTS, "stodola_lobby_desktop.png"))
    opts = ev("[...document.querySelectorAll('#board-lobby .board-slot select[data-k=type]')].map(s => [...s.options].map(o => o.value))")
    check(opts == [["human", "off"], ["human", "off"]], f"no computer players in the lobby {opts}")
    check(ev("!!document.querySelector('#board-lobby select.board-opt[data-opt=roster]')"), "roster option in the lobby")

    # ---- own shots: break the barn wall, then the barn -> lost / base
    ev("__board.start()"); ev("__board.pause()")
    for _ in range(200):
        if ev("__board.state.phase") == "run":
            break
        ev("__board.step(1)")
    t = wait_alive(pg, ev)
    pg.keyboard.down("ArrowRight"); ev("__board.step(60)"); pg.keyboard.up("ArrowRight")
    t = player(ev)
    check(t["dir"] == 3, f"turned right toward the barn wall {t}")
    lost = None
    for _ in range(60):
        pg.keyboard.press("Space"); ev("__board.step(25)")
        g = ev("__board.state.game")
        if g["phase"] != "play":
            lost = g
            break
        if player(ev) is None or player(ev)["state"] != "alive":
            wait_alive(pg, ev); pg.keyboard.down("ArrowRight"); ev("__board.step(4)"); pg.keyboard.up("ArrowRight")
    check(lost is not None and lost["phase"] == "lost" and lost["lostReason"] == "base", f"own shots destroyed the barn: {lost and (lost['phase'], lost['lostReason'])}")
    pg.screenshot(path=os.path.join(SHOTS, "stodola_barn_lost_desktop.png"))
    for _ in range(400):
        if ev("__board.state.phase") == "done":
            break
        ev("__board.step(1)")
    st = ev("__board.state")
    check(st["phase"] == "done" and st["results"] and st["results"][0]["score"] is not None, f"results shown {st['results']}")
    ev("__board.step(70)")
    pg.screenshot(path=os.path.join(SHOTS, "stodola_results_desktop.png"))
    pg.keyboard.press("KeyR")
    check(ev("__board.state && __board.state.phase") == "count", "R restarts immediately")

    # ---- 2P co-op from the lobby
    pg.keyboard.press("Escape")
    ev("__board.setSlots([{ type: 'human', ctrl: 'kb1', char: 'arek', name: 'A' }, { type: 'human', ctrl: 'kb2', char: 'damian', name: 'B' }])")
    check(ev("__board.start()"), "2P start")
    ev("__board.pause()")
    for _ in range(200):
        if ev("__board.state.phase") == "run":
            break
        ev("__board.step(1)")
    g = ev("__board.state.game")
    check(len(g["players"]) == 2, f"two players in the engine ({len(g['players'])})")
    t2p = wait_alive(pg, ev, 1)
    pg.keyboard.down("KeyW"); ev("__board.step(40)"); pg.keyboard.up("KeyW")
    t2q = player(ev, 1)
    check(t2p and t2q and t2q["y"] < t2p["y"], f"P2 drives with W {t2p} -> {t2q}")
    ev("__board.step(400)")
    pg.screenshot(path=os.path.join(SHOTS, "stodola_2p_desktop.png"))
    check(not errs, f"no page errors {errs[:5]}")
    check(not bad, f"no HTTP >= 400 {bad[:5]}")

    # ---- campaign: clear stage 1, the summary, the next field with score kept; mowing; sound; the flag by the barn
    ev("__board.toLobby()"); ev("__board.setSlots([{ type: 'human', ctrl: 'kb1', char: 'arek', name: 'A' }, { type: 'off', ctrl: 'kb2', char: 'damian', name: 'B' }])")
    ev("__stodola.tune = { seed: 5, engine: { quickStart: true } }"); ev("__board.setOpts({ stage: '4', mow: 'yes', roster: 'classic' })"); check(ev("__board.start()"), "start at stage 4"); ev("__board.pause()"); ev("__board.step(130)")
    g = ev("__board.state.game"); check(g["stage"] == 4 and g["status"] == "play", f"stage 4 runs {g['stage']} {g['status']}")
    pg.keyboard.down("ArrowUp"); ev("__board.step(64)"); pg.keyboard.up("ArrowUp"); pg.keyboard.down("ArrowLeft"); ev("__board.step(60)"); pg.keyboard.up("ArrowLeft"); pg.keyboard.down("ArrowUp"); ev("__board.step(20)"); pg.keyboard.up("ArrowUp")
    print("     mown", ev("__board.state.game.mown"), "sound", ev("JSON.stringify(__board.state.game.sound)"), ev("__board.state.game.status"), player(ev)); check(ev("__board.state.game.mown[0]") > 0, "driving over grain mows it"); check(ev("__board.state.game.sound.counts.mow") > 0 and ev("__board.state.game.sound.on"), "mowing is heard")
    pg.screenshot(path=os.path.join(SHOTS, "stodola_v2_sad.png")); s0 = ev("__board.state.game.players[0].score")
    ev("() => { __stodola.core.state.phase = 'won'; __board.step(170); }"); g = ev("__board.state.game"); check(g["inter"] and g["status"] == "clear", "the stage summary appears"); ev("__board.step(60)"); pg.screenshot(path=os.path.join(SHOTS, "stodola_v2_summary.png"))
    pg.keyboard.press("Space"); ev("__board.step(2)"); g = ev("__board.state.game"); check(g["stage"] == 5 and not g["inter"] and g["players"][0]["score"] >= s0, f"fire starts stage {g['stage']} with the score kept ({s0} -> {g['players'][0]['score']})"); f0 = g["frame"]; check(g["intro"], "the barn doors open the next field"); ev("__board.step(60)"); check(ev(fr) == f0, "the field waits behind the doors"); ev("__board.step(400)"); pg.screenshot(path=os.path.join(SHOTS, "stodola_v2_ulica.png"))
    v = ev("(() => { const v = __board.venues.stodola; return v && [v.x, v.y, __game.isSpawnReachable(v.x, v.y)]; })()"); check(v and v[2], f"the flag stands by the barn on reachable ground {v}")
    check(ev("__stodola.STAGES.every((s, i) => s[0] === STODOLA_CORE.STAGES[i].pl && s[1] === STODOLA_CORE.STAGES[i].en)"), "lobby stage names match the engine"); ev("__board.close()"); check(not errs and not bad, f"campaign: no errors {errs[:3]} {bad[:3]}")
    ctx.close()

    # ---- phone, landscape: pad on the left, fire on the right
    ctx = b.new_context(viewport={"width": 844, "height": 390}, is_mobile=True, has_touch=True); pg = ctx.new_page(); errs, bad = [], []; watch(pg, errs, bad); ev = pg.evaluate
    pg.goto(BASE + "?play=stodola"); pg.wait_for_function("window.__board && __board.state && __board.state.phase === 'run'", timeout=30000); ev("__board.pause()"); wait_alive(pg, ev); check(ev("__board.ui.slots[0].ctrl") == "touch", "a phone starts with touch control")
    cdp = ctx.new_cdp_session(pg); T = lambda k, *pts: cdp.send("Input.dispatchTouchEvent", {"type": k, "touchPoints": [{"x": x, "y": y, "id": i} for i, x, y in pts]}); y0 = player(ev)["y"]
    T("touchStart", (1, 160, 290)); T("touchMove", (1, 160, 250)); ev("__board.step(20)"); check(player(ev)["y"] < y0 - 10, "the thumb drives up"); T("touchStart", (1, 160, 250), (2, 700, 300)); ev("__board.step(1)"); check(ev("__board.state.game.bullets.length") > 0, "the other thumb fires"); pg.wait_for_timeout(200); pg.screenshot(path=os.path.join(SHOTS, "stodola_v2_phone.png")); T("touchEnd"); ev("__board.step(8)"); y1 = player(ev)["y"]; ev("__board.step(12)"); check(player(ev)["y"] == y1, "lifting the thumb stops"); check(not errs and not bad, f"touch: no errors {errs[:3]} {bad[:3]}")
    ctx.close()

    # ---- phone viewport: the board letterboxes, no errors
    ctx = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
    pg = ctx.new_page(); errs, bad = [], []; watch(pg, errs, bad)
    pg.goto(BASE + "?play=stodola")
    pg.wait_for_function("window.__devtools && __devtools.playStatus === 'started'", timeout=30000)
    pg.wait_for_function("window.__board && __board.state && __board.state.game", timeout=15000)
    pg.wait_for_timeout(2500)
    pg.screenshot(path=os.path.join(SHOTS, "stodola_phone.png"))
    check(not errs and not bad, f"phone: no page errors / HTTP errors {errs[:3]} {bad[:3]}")
    ctx.close()
    b.close()

print("RESULT:", "PASS" if not fails else f"FAIL {len(fails)}")
sys.exit(1 if fails else 0)
