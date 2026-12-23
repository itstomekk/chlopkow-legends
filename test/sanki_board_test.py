"""SKOKI NA SANKACH / SLED JUMPING minigame (docs/js/boards/sanki*.js on docs/js/board.js).

Lazy loading (no sanki code before the lobby opens) -> venue flag at the Wapnica pit -> lobby -> real keyboard jumps
(perfect takeoff, lean, landing on runners / hand up) -> failure paths (no takeoff, no landing, no lean = stall)
-> hot-seat turns with shared controls, two series, worst-first second series -> CPU near the PRZECIĘTNIAK target
-> mouse control (move = lean, right button = hand up) -> saves -> other boards keep their contracts -> mobile.
Feedback pass 2026-10-18 (second half of this file, "FEEDBACK"): real-time keyboard and mouse leaning, pose / HUD angle, hands-off cost, longer
flights on bigger hills, wind (HUD, windsock, snow drift, distance), stable view tracking, snow effects, no advertising boards, and the sled's
own AudioContext running with non-zero snow / wind gains (diagnostics: __board.state.game.sound). Physics / timing in node: test/sanki_physics_test.js.
Usage (ALWAYS through the isolated runner, own server e.g. python -m http.server 8832 in docs/):
  ARK_URL=http://127.0.0.1:8832/index.html python test/isolated_browser_runner.py test/sanki_board_test.py
Screenshots go to ARK_SHOTS (default gen/sanki-feedback)."""
import json, os, subprocess, sys, time
import numpy as np
from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
Image.MAX_IMAGE_PIXELS = None
mp = json.load(open(os.path.join(ROOT, "docs/map.json"), encoding="utf-8"))
collide = np.array(Image.open(os.path.join(ROOT, "docs/img/map_collide.png")))
URL = sys.argv[1] if len(sys.argv) > 1 else os.environ.get("ARK_URL", "http://127.0.0.1:8765/index.html")
SHOTS = os.environ.get("ARK_SHOTS", os.path.join(ROOT, "gen", "sanki-feedback"))
os.makedirs(SHOTS, exist_ok=True)
fails = []


def check(cond, msg):
    print(("OK   " if cond else "FAIL ") + msg)
    if not cond: fails.append(msg)


# ------------------------------------------------------------------ static: the physics core in node (same file the browser runs)
core = os.path.join(ROOT, "docs/js/boards/sanki-core.js").replace("\\", "/")
probe = r"""
const C = require(process.argv[1]); const out = {};
for (const h of C.HILLS) { const H = C.buildHill(h); out[h.id] = { K: h.K, HS: h.HS, skills: [0, .5, 1].map(s => { const J = C.simulate(H, C.autopilot(s), 0, 3); return { dist: J.dist, fell: J.fell, points: J.points }; }),
  windy: [-1.6, 2.6].map(w => C.simulate(H, C.autopilot(.7), w, 3).dist), v0: C.simulate(H, C.autopilot(1), 0, 3).v0 * 3.6 }; }
console.log(JSON.stringify(out));
"""
try:
    sim = json.loads(subprocess.run(["node", "-e", probe, core], capture_output=True, text=True, timeout=60).stdout)
except Exception as e:  # node missing or the module broken
    sim = {}; check(False, f"physics core runs in node ({e})")
for hid, s in sim.items():
    d = [x["dist"] for x in s["skills"]]
    check(all(not x["fell"] for x in s["skills"]), f"{hid}: the CPU autopilot lands at every skill ({d})")
    check(d[0] < d[1] <= d[2] + .5 and s["K"] * .5 < d[0] and d[2] <= s["HS"] * 1.05, f"{hid} K-{s['K']} HS-{s['HS']}: skill orders the distance, weakest > 0.5 K, best <= 1.05 HS ({d})")
    if s["K"] >= 50:   # as in DSJ2, on a small hill the headwind's inrun drag costs about as much as it gives in the air
        check(s["windy"][1] > s["windy"][0], f"{hid}: head wind carries further than tail wind ({s['windy']})")
check(len(sim) == 5, f"five hills simulated ({list(sim)})")
pt = subprocess.run(["node", os.path.join(ROOT, "test/sanki_physics_test.js")], capture_output=True, text=True, timeout=180)
check(pt.returncode == 0, "node physics test (test/sanki_physics_test.js): leaning, flight time, wind" + ("" if pt.returncode == 0 else "\n" + pt.stdout[-2500:]))
for fn in ["sanki.js", "sanki-core.js", "sanki-art.js", "sanki-sound.js", "sanki-game.js"]:
    src = open(os.path.join(ROOT, "docs/js/boards", fn), encoding="utf-8").read()
    bad = [w for w in ["SOKÓŁ", "OSP", "BOLONIA", "PIEKARNIA", "KÓŁKO ROLNICZE"] if w in src]
    check(not bad, f"{fn}: no club / bakery advertising board names ({bad})")

with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={"width": 1280, "height": 720})
    # map tiles are separate requests: the default 250-entry resource-timing buffer fills up before the lobby opens
    pg.add_init_script("performance.setResourceTimingBufferSize(5000)")
    errs = []; bad_urls = []
    pg.on("response", lambda r: bad_urls.append(f"{r.status} {r.url}") if r.status >= 400 else None)
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.on("console", lambda m: errs.append(m.text) if m.type == "error" and "wss://" not in m.text and "WebSocket is already in CLOSING or CLOSED state" not in m.text else None)
    pg.goto(URL); pg.wait_for_function("!!(window.__game && window.__board && window.__sanki)")
    pg.evaluate("localStorage.clear()"); pg.reload(); pg.wait_for_function("!!(window.__game && window.__board && window.__sanki)")
    pg.keyboard.press("KeyN"); pg.locator("#player-name-input").fill("Tester"); pg.keyboard.press("Enter")
    pg.wait_for_function("__game.scene === 'play'"); time.sleep(.3)
    ev = pg.evaluate
    res_js = "performance.getEntriesByType('resource').map(r => r.name).filter(n => /sanki-(core|art|jumper|sound|game)\\.js/.test(n)).length"

    # ---- lazy loading: the page carries only the descriptor
    check(ev(res_js) == 0 and ev("!window.__sankiCore && !__sanki.create && __sanki.status === 'idle'"), "before the lobby opens, sanki-core.js / sanki-game.js are not loaded")
    check(ev("ARK_BOARDS.sanki.title(true)") == "SKOKI NARCIARSKIE" and ev("ARK_BOARDS.sanki.title(false)") == "SKI JUMPING", "titles PL/EN")
    v = ev("__board.venues.sanki")
    re_ = next(p_ for p_ in mp["pois"] if p_["key"] == "rectory"); wn = min((w_ for w_ in mp["water"] if w_["y"] < re_["y"]), key=lambda w_: (w_["x"] - re_["x"]) ** 2 + (w_["y"] - re_["y"]) ** 2)
    want = {"x": round(re_["x"] + (wn["x"] - re_["x"]) * .5), "y": round(re_["y"] + (wn["y"] - re_["y"]) * .5)}
    check(v == want, f"flag venue = half way from the rectory to the river, read from map.json: {v} (expected {want})")
    check(not (collide[v["y"] - 12:v["y"] + 12, v["x"] - 12:v["x"] + 12] > 0).any(), "the flag stands on open ground (collision mask)")
    near = ev(f"ARK.HOOKS.near.flatMap(f => f(__game.P)).filter(c => Math.hypot(c.x - {v['x']}, c.y - {v['y']}) < 40).map(c => c._board || 'other')")
    check(near == ["sanki"], f"exactly one interaction at the flag: {near}")
    ev(f"ARK.teleport({v['x'] + 4}, {v['y'] + 6})"); time.sleep(.4)
    pg.keyboard.press("KeyE")
    pg.wait_for_function("!!__board.ui", timeout=4000)
    check(ev("__board.ui.id === 'sanki' && __board.ui.lobby"), "E at the flag opens the lobby")
    pg.wait_for_function("__sanki.status === 'ok'", timeout=8000)
    check(ev(res_js) == 5 and ev("!!window.__sankiCore && typeof __sanki.create === 'function' && !!__sanki.art && !!__sanki.sound"), "opening the lobby loads the five game files (core, art, jumper, sound, game)")
    check(ev("__sanki.HILLS.every(h => { const c = __sankiCore.HILLS.find(x => x.id === h.id); return c && h.pl.startsWith(c.pl) && h.en.startsWith(c.en) && h.pl.endsWith('K-' + c.K); }) && __sanki.HILLS.length === __sankiCore.HILLS.length"), "lobby hill names match the physics core hills")
    time.sleep(.5)
    hills = ev("[...document.querySelectorAll('.board-opt[data-opt=hill] option')].map(o => o.textContent)")
    check(len(hills) == 6 and hills[-1] == "LOSOWA" and "SKOCZNIA SOŁTYSA K-100" in hills, f"lobby picks a hill or random (bigger hills K-70 / 100 / 140): {hills}")
    ctrls = ev("[...document.querySelectorAll('.board-slot')[0].querySelectorAll('[data-k=ctrl] option')].map(o => o.value)")
    check("touch" in ctrls and "kb1" in ctrls, f"keyboard and mouse/touch schemes offered ({ctrls})")
    pg.screenshot(path=f"{SHOTS}/sanki_lobby_desktop.png")
    ev("__board.close()"); ev("__board.open('sanki')"); time.sleep(.2)
    check(ev("document.querySelectorAll('script[data-board=sanki]').length") == 5 and ev(res_js) == 5, "reopening reuses the loaded code (no second download)")

    def slots(*spec):
        chars = ["arek", "damian", "edytka", "soltys"]; out = []
        for i in range(4):
            t, c = spec[i] if i < len(spec) else ("off", "kb1")
            out.append({"type": t, "char": chars[i], "ctrl": c, "name": f"G{i + 1}" if t == "human" else ""})
        return json.dumps(out)

    def begin(hill, spec, tune="{}"):
        ev(f"Object.keys(__sanki.tune).forEach(k => delete __sanki.tune[k]); Object.assign(__sanki.tune, {tune})")
        if not ev("!!__board.ui"): ev("__board.open('sanki')")
        pg.wait_for_function("__sanki.status === 'ok'")
        ev(f"__board.setOpts({{hill: '{hill}', gear: 'sled', mode: 'single'}})"); ev(f"__board.setSlots({slots(*spec)})")
        ok = ev("__board.start()"); ev("__board.pause()"); ev("__board.step(40)")
        return ok

    # A human pilot made of real keyboard events (dispatched like a keyboard would): Space at the edge, hold ArrowDown
    # while the angle of attack is above the target, Space / Enter shortly before touchdown. Flags switch each part off.
    PILOT = r"""(o) => {
      const key = (t, c) => window.dispatchEvent(new KeyboardEvent(t, { code: c, key: c, bubbles: true, cancelable: true }));
      const tap = c => { key('keydown', c); key('keyup', c); };
      let n = 0, held = null, went = false, took = false, landed = false, log = [];
      const hold = c => { if (held === c) return; if (held) key('keyup', held); held = c; if (c) key('keydown', c); };
      while (n < (o.max || 4000)) {
        const st = __board.state; if (!st || st.phase === 'done') break;
        const g = st.game, j = g.jump;
        if (g.phase !== 'jump' || g.cur !== o.slot || !j) { hold(null); if (o.once && took && g.phase === 'panel') break; __board.step(1); n++; continue; }
        if (j.phase === 'gate' && !went) { tap(o.goKey || 'Space'); went = true; }
        if (j.phase === 'inrun' && o.takeoff !== false && !took && j.toEdge !== null && j.toEdge < (o.at || .175)) { tap('Space'); took = true; }
        if (j.phase === 'flight') {
          took = true;
          const tgt = o.target === undefined ? .1 : o.target;   // forward lean (rad) to hold, as a DSJ player holds the mouse
          if (o.lean !== false) hold(j.lean < tgt - .01 ? 'ArrowDown' : j.lean > tgt + .08 ? 'ArrowUp' : null); else hold(null);
          const h = j.y - j.ground, rate = -j.vy - j.vx * Math.tan(j.slope), ttc = rate > .3 ? h / rate : 99;
          if (o.land !== false && !landed && j.t > .4 && (ttc < (o.ttc || (o.tele ? .4 : .08)) || h < .2)) { tap(o.tele ? 'Enter' : 'Space'); landed = true; }
        }
        if (j.phase === 'landed' || j.phase === 'fallen') { hold(null); if (o.once) { const jj = j; let k = 0; while (k++ < (o.after || 600) && __board.state.phase !== 'done' && __board.state.game.phase === 'jump') __board.step(1); return { n, j: jj }; } }
        __board.step(1); n++;
      }
      hold(null); return { n, j: __board.state && __board.state.game.jump };
    }"""

    def fly(slot=0, **o):
        o["slot"] = slot; o.setdefault("once", True)
        return ev(f"({PILOT})({json.dumps(o)})")["j"]

    # ---- a good keyboard jump on the K-60
    check(begin("soltys", [("human", "kb1")], "{seed: 11, wind: 0}"), "a run starts with one human")
    s0 = ev("__board.state.game")
    sc = s0["scene"]
    check(s0["view"] == "east" and sc["houses"] >= 5 and sc["trees"] >= 5, f"skyline is built from real map objects east of the hill: {sc['houses']} buildings, {sc['trees']} trees")
    check(sc["church"] and sc["church"]["d"] > 0 and sc["church"]["wx"] < 0 and sc["rectory"] and sc["rectory"]["wx"] < 0, f"church and rectory stand south of the hill (behind the inrun) {sc['church']} {sc['rectory']}")
    check(sc["riverWx"] is not None and sc["riverWx"] > 0, f"the Melioranka lies north of the hill ({sc['riverWx']} m)")
    check(s0["hill"] == "soltys" and s0["K"] == 100 and s0["jump"]["phase"] == "gate", f"jumper waits at the gate of the K-100 ({s0['jump']['phase']})")
    ev("__board.step(120)")
    check(ev("__board.state.game.jump.phase") == "gate", "nobody moves until the player presses the jump key")
    pg.screenshot(path=f"{SHOTS}/sanki_gate_desktop.png")
    # push off and take off by hand, then fly 50 ticks for a mid-air screenshot
    shot_mid = ev(r"""(() => { let n = 0; window.dispatchEvent(new KeyboardEvent('keydown', {code: 'Space'})); window.dispatchEvent(new KeyboardEvent('keyup', {code: 'Space'}));
      while (n++ < 3000 && __board.state.game.jump.phase !== 'flight') { const j = __board.state.game.jump; if (j.phase === 'inrun' && j.toEdge !== null && j.toEdge < .175) { window.dispatchEvent(new KeyboardEvent('keydown', {code: 'Space'})); window.dispatchEvent(new KeyboardEvent('keyup', {code: 'Space'})); } __board.step(1); }
      return __board.state.game.jump; })()""")
    check(shot_mid["phase"] == "flight" and shot_mid["q"] >= .95 and not shot_mid["early"], f"Space ~0.175 s before the edge = full takeoff push (q {shot_mid['q']}, pressed {shot_mid['pressAt']:.2f} m before the edge)")
    j = fly(max=50)   # 50 ticks of real flight with lean
    pg.screenshot(path=f"{SHOTS}/sanki_flight_desktop.png")
    j = fly()
    good = j["dist"]
    check(j["phase"] == "landed" and not j["fell"] and j["land"] == "two", f"leaning with ArrowDown and landing with Space: landed on both runners ({j['phase']}, {j['why']})")
    check(100 <= j["dist"] <= 125, f"a good jump reaches near K-100 / HS-115: {j['dist']} m (the K-60 of the baseline reached 67.5 m)")
    snd = ev("__board.state.game.sound")["events"]
    check(all(e_ in snd for e_ in ["bell", "takeoff", "land", "cheer"]) and "ooh" not in snd, f"sounds: start bell, takeoff, landing, applause ({snd})")
    ev("__board.step(30)"); pg.screenshot(path=f"{SHOTS}/sanki_panel_desktop.png")
    pts1 = ev("__board.state.game.players[0].jumps[0]")
    check(pts1["points"] > 80 and pts1["style"] >= 45, f"distance + 3 middle judges: {pts1['points']} pts, style {pts1['style']}")
    ev("__board.toLobby()")

    # ---- hand up (telemark) gives better marks than both runners
    begin("soltys", [("human", "kb1")], "{seed: 11, wind: 0}")
    j = fly(tele=True)
    st_t = ev("__board.state.game.players[0].jumps[0]")
    check(j["land"] == "tele" and not j["fell"] and not j["shaky"] and st_t["style"] > pts1["style"], f"Enter = hand-up landing, better style ({st_t['style']} vs {pts1['style']}; vn {j['vn']:.1f}, prepared {j['prep']:.2f} s before, shaky {j['shaky']})")
    ev("__board.toLobby()")

    # ---- failure paths
    begin("soltys", [("human", "kb1")], "{seed: 11, wind: 0}")
    j = fly(takeoff=False)
    check(j["q"] == 0 and j["dist"] < good * .6, f"no takeoff press = dead drop, short jump ({j['dist']} m vs {good} m, q {j['q']})")
    ev("__board.toLobby()")
    begin("soltys", [("human", "kb1")], "{seed: 11, wind: 0}")
    j = fly(land=False)
    check(j["fell"] and j["why"] == "noland", f"no landing press = fall ({j['why']})")
    check("ooh" in ev("__board.state.game.sound")["events"], "a fall makes the crowd go oooh")
    ev("window.__sndRef = __sanki.game.snd"); ev("__board.toLobby()")
    check(ev("__sndRef.on === false"), "leaving the run stops its sounds (dispose)")
    ev("__board.toLobby()")
    begin("soltys", [("human", "kb1")], "{seed: 11, wind: 0}")
    j = fly(target=.6)
    check(j["dist"] < good - 4, f"diving too far forward = a much shorter flight ({j['dist']} vs {good} m)")
    ev("__board.toLobby()")
    begin("soltys", [("human", "kb1")], "{seed: 11, wind: 0}")
    j = fly(target=-.3)
    check(j["dist"] < good - 4, f"sitting up = a much shorter flight ({j['dist']} vs {good} m)")
    ev("__board.toLobby()")
    begin("soltys", [("human", "kb1")], "{seed: 11, wind: 0}")
    j = fly(at=.5)
    check(j["early"] and j["q"] < .7 and j["dist"] < good - 8, f"pressing far too early = the sled leaves before the edge, short jump (q {j['q']:.2f}, {j['dist']} m)")
    ev("__board.toLobby()")

    # ---- hot seat: two humans on the SAME keys + AVERAGE + CPU, two series, the second worst-first
    ev("delete __game.Q.mg.sanki")
    check(begin("wapnica", [("human", "kb1"), ("human", "kb1"), ("avg", "kb2"), ("cpu", "kb3")], "{seed: 21, fast: true}"), "two humans may share the same keys (turn-based board)")
    order1 = ev("__board.state.game.order")
    # drive the whole competition: slot 0 jumps well, slot 1 never lands (falls), the CPUs fly themselves
    series2 = None; tot1 = {}
    WAIT = "(() => { let k = 0; while (k++ < 20000 && __board.state.phase !== 'done') { const g = __board.state.game; if (g.phase === 'jump' && [0, 1].includes(g.cur) && g.jump.phase === 'gate') break; __board.step(1); } })()"
    for _ in range(20):
        ev(WAIT)
        st = ev("__board.state")
        if st["phase"] == "done": break
        gm = st["game"]
        if gm["series"] == 2 and series2 is None:
            series2 = gm["order"]; tot1 = {pp["slot"]: pp["jumps"][0]["points"] for pp in gm["players"]}
        fly(0) if gm["cur"] == 0 else fly(1, land=False)
        ev("__board.step(3)")
    st = ev("__board.state")
    check(order1 == [0, 1, 2, 3], f"series 1 in slot order {order1}")
    check(series2 is not None and [tot1[s] for s in series2] == sorted(tot1[s] for s in series2), f"series 2 goes worst-first: {series2} with totals {series2 and [tot1[s] for s in series2]}")
    check(st["phase"] == "done" and len(st["results"]) == 4, f"the competition ends with 4 results ({st['phase']})")
    pl = {pp["slot"]: pp for pp in st["game"]["players"]}
    check(all(len(pp["jumps"]) == 2 for pp in pl.values()), "everyone jumped twice")
    check(all(j2["fell"] for j2 in pl[1]["jumps"]) and not any(j2["fell"] for j2 in pl[0]["jumps"]), "the landing player stands, the non-landing one falls, on the same shared keys")
    cpub = st["cpuBase"]; avg_tot = pl[2]["total"]
    check(abs(avg_tot - cpub) < cpub * .2, f"PRZECIĘTNIAK lands near its benchmark: {avg_tot} vs {cpub:.1f} for two jumps")
    check(st["results"][0]["score"] >= st["results"][-1]["score"], f"results ranked by points {[r['score'] for r in st['results']]}")
    q = ev("__game.Q.mg.sanki")
    check(q["tries"] == 1 and q["unit"] == "points" and len(q["history"]) == 2 and q["best"] > 0, f"save: one try, points, two human results ({q['history']})")
    ev("__board.step(60)"); pg.screenshot(path=f"{SHOTS}/sanki_results_desktop.png")
    lines = ev("(() => { const l = []; ARK.HOOKS.questLog.forEach(f => f(l)); return l.map(x => x[0]); })()")
    check(any("Skoki narciarskie" in x for x in lines), "quest log lists the minigame")
    check(abs(ev("__board.cpuBase('sanki')") - sum(q["history"]) / 2) < .01, "the next PRZECIĘTNIAK is the average of the human results")
    ev("__board.toLobby()")

    # ---- mouse: the pointer below the takeoff point = lean forward (a RATE, like a held key), right button = hand up
    begin("mamut", [("human", "touch")], "{seed: 5, wind: 0}")
    geo = ev("(() => { const cv = document.getElementById('board-canvas'), r = cv.getBoundingClientRect(), d = cv.width / r.width, k = Math.min(cv.width / 960, cv.height / 540); return { l: r.left, t: r.top, d, k, cw: cv.width, ch: cv.height }; })()")
    toc = lambda bx, by: ((bx * geo["k"] + (geo["cw"] - 960 * geo["k"]) / 2) / geo["d"] + geo["l"], (by * geo["k"] + (geo["ch"] - 540 * geo["k"]) / 2) / geo["d"] + geo["t"])
    my = 200
    pg.mouse.move(*toc(480, my)); pg.mouse.down(); pg.mouse.up(); ev("__board.step(2)")
    check(ev("__board.state.game.jump.phase") == "inrun", "a left click at the gate pushes off")
    ev("(() => { let n = 0; while (n++ < 3000) { const j = __board.state.game.jump; if (j.toEdge !== null && j.toEdge < .2) break; __board.step(1); } })()")
    pg.mouse.down(); pg.mouse.up()
    ev("(() => { let n = 0; while (n++ < 200 && __board.state.game.jump.phase !== 'flight') __board.step(1); })()")
    l0 = ev("__board.state.game.jump.lean"); anchor = my
    pg.mouse.move(*toc(480, anchor + 30)); ev("__board.step(25)")
    l1 = ev("__board.state.game.jump.lean")
    check(l1 > l0 + 0.2, f"the mouse held 30 px below the takeoff point leans the rider forward ({l0:.2f} -> {l1:.2f} rad in 0.36 s, against the backward drift)")
    # keep a sensible angle with the mouse until close to the ground, then a right click
    for _ in range(600):
        jj = ev("__board.state.game.jump")
        if jj["phase"] != "flight": break
        import math
        h = jj["y"] - jj["ground"]
        rate = -jj["vy"] - jj["vx"] * math.tan(jj["slope"]); ttc = h / rate if rate > .3 else 99
        if jj["t"] > .4 and (ttc < .4 or h < .25):
            pg.mouse.down(button="right"); pg.mouse.up(button="right"); ev("__board.step(2)"); continue
        off = 30 if jj["lean"] < .05 else (-4 if jj["lean"] > .15 else 11)   # 11 px = the offset whose rate cancels the backward drift
        pg.mouse.move(*toc(480, anchor + off)); ev("__board.step(2)")
    jj = ev("__board.state.game.jump")
    check(jj["land"] == "tele" and not jj["fell"] and jj["dist"] > 130, f"mouse-flown K-140 jump, right button = hand-up landing ({jj['dist']} m, {jj['land']}, fell={jj['fell']} {jj['why']})")
    ev("__board.toLobby()")
    # ================================================================== FEEDBACK 2026-10-18 (playtest: leaning unclear, flights short, wind weak, snow, billboards, music)
    G = "__board.state.game"
    DEG = 3.141592653589793 / 180
    SNAP = f"(() => {{ const g = {G}; return {{ ph: g.jump && g.jump.phase, lean: g.jump && g.jump.lean, toEdge: g.jump && g.jump.toEdge, hud: g.hud, scr: g.scr, t: g.jump && g.jump.t, q: g.jump && g.jump.q }}; }})()"

    def rt_to_flight(click=None):
        """Real time (the board loop runs on rAF): push off, take off ~0.17 s before the edge with the real key / mouse, return when airborne."""
        t0 = time.time()
        (pg.mouse.click(*click) if click else pg.keyboard.press("Space"))
        while True:
            s = ev(SNAP)
            if s["ph"] == "inrun" and s["toEdge"] is not None and s["toEdge"] < .17:
                (pg.mouse.click(*click) if click else pg.keyboard.press("Space")); break
            if time.time() - t0 > 20: raise RuntimeError(f"no takeoff window: {s}")
            time.sleep(.003)
        t0 = time.time()
        while ev(SNAP)["ph"] != "flight":
            if time.time() - t0 > 5: raise RuntimeError("never left the table")
            time.sleep(.01)
        return ev(SNAP)

    def step_until(cond_js, maxn=5000, takeoff=True):
        """Deterministic stepping with real key events: tap Space for the takeoff, stop when cond (js over g, j) holds."""
        return ev(f"""(() => {{ let n = 0, took = false; const tap = () => {{ window.dispatchEvent(new KeyboardEvent('keydown', {{ code: 'Space' }})); window.dispatchEvent(new KeyboardEvent('keyup', {{ code: 'Space' }})); }};
          tap(); while (n++ < {maxn}) {{ const g = {G}, j = g.jump; if ({cond_js}) return true;
            if ({'true' if takeoff else 'false'} && !took && j.phase === 'inrun' && j.toEdge !== null && j.toEdge < .175) {{ tap(); took = true; }} __board.step(1); }} return false; }})()""")

    # ---- 1. KEYBOARD, real time: the key moves the rider, the pose and the HUD angle, and the rider drifts back when you let go
    begin("soltys", [("human", "kb1")], "{seed: 11, wind: 0}"); ev("__board.resume()"); time.sleep(.3)
    s0 = rt_to_flight()
    check(s0["q"] is not None and s0["q"] >= .5, f"real keyboard: Space at the gate and again just before the edge = takeoff (q {s0['q']})")
    k0 = ev(SNAP); pg.keyboard.down("ArrowDown"); time.sleep(.3); k1 = ev(SNAP); pg.keyboard.up("ArrowDown"); k1u = ev(SNAP)
    pg.screenshot(path=f"{SHOTS}/sanki_lean_forward_keyboard.png")
    check(k1["lean"] - k0["lean"] > .15, f"real ArrowDown held 0.3 s: lean {k0['lean']:.2f} -> {k1['lean']:.2f} rad (+{k1['lean'] - k0['lean']:.2f}, against the backward drift)")
    dpose = abs(k1["hud"]["pose"]["body"] - k0["hud"]["pose"]["body"]) / DEG
    check(dpose >= 8, f"the rider's drawn pose angle changed {dpose:.1f} deg (sled {k0['hud']['pose']['sled'] / DEG:.1f} -> {k1['hud']['pose']['sled'] / DEG:.1f}, rider on the sled {k0['hud']['pose']['rider'] / DEG:.1f} -> {k1['hud']['pose']['rider'] / DEG:.1f})")
    check(abs(k1["hud"]["lean"]["deg"] - k1["lean"] / DEG) < .5 and k1["hud"]["lean"]["state"] in ("sweet", "fwd"), f"HUD gauge shows the physics angle: {k1['hud']['lean']['deg']:.1f} deg vs {k1['lean'] / DEG:.1f} deg, state {k1['hud']['lean']['state']}")
    time.sleep(1.0); k2 = ev(SNAP)
    pg.screenshot(path=f"{SHOTS}/sanki_lean_back_handsoff.png")
    check(k2["lean"] < k1u["lean"] - .2 and k2["hud"]["lean"]["state"] == "back", f"keys released 1.0 s: the rider tipped back by himself {k1u['lean']:.2f} -> {k2['lean']:.2f} rad (gauge state {k2['hud']['lean']['state']})")
    ev("__board.toLobby()")

    # ---- 2. MOUSE, real time: the pointer below the takeoff point leans forward, above it back; pose and HUD follow
    begin("soltys", [("human", "touch")], "{seed: 11, wind: 0}")
    geo = ev("(() => { const cv = document.getElementById('board-canvas'), r = cv.getBoundingClientRect(), d = cv.width / r.width, k = Math.min(cv.width / 960, cv.height / 540); return { l: r.left, t: r.top, d, k, cw: cv.width, ch: cv.height }; })()")
    toc = lambda bx, by: ((bx * geo["k"] + (geo["cw"] - 960 * geo["k"]) / 2) / geo["d"] + geo["l"], (by * geo["k"] + (geo["ch"] - 540 * geo["k"]) / 2) / geo["d"] + geo["t"])
    ev("__board.resume()"); time.sleep(.3); pg.mouse.move(*toc(480, 200))
    s0 = rt_to_flight(click=toc(480, 200))
    check(s0["q"] is not None and s0["q"] >= .5, f"real mouse: click at the gate and again just before the edge = takeoff (q {s0['q']})")
    k0 = ev(SNAP); pg.mouse.move(*toc(480, 232)); time.sleep(.3); k1 = ev(SNAP)
    check(k1["lean"] - k0["lean"] > .15 and abs(k1["hud"]["pose"]["body"] - k0["hud"]["pose"]["body"]) / DEG >= 8, f"real mouse 32 px below the takeoff point for 0.3 s: lean {k0['lean']:.2f} -> {k1['lean']:.2f} rad, pose {abs(k1['hud']['pose']['body'] - k0['hud']['pose']['body']) / DEG:.1f} deg")
    pg.mouse.move(*toc(480, 200)); pg.mouse.move(*toc(480, 192)); k1u = ev(SNAP); time.sleep(.4); k2 = ev(SNAP)
    pg.screenshot(path=f"{SHOTS}/sanki_lean_mouse_above_takeoff_point.png")
    check(k2["lean"] < k1u["lean"] - .15, f"the pointer above the takeoff point pulls the rider back {k1u['lean']:.2f} -> {k2['lean']:.2f} rad")
    check(abs(k2["hud"]["lean"]["deg"] - k2["lean"] / DEG) < .5, "mouse path: HUD gauge shows the same angle as the physics")
    ev("__board.toLobby()")

    # ---- 3. what the lean is worth: same hill, seed and wind, held lean vs hands off (browser pilot with real key events)
    begin("soltys", [("human", "kb1")], "{seed: 11, wind: 0}"); held = fly()["dist"]; ev("__board.toLobby()")
    begin("soltys", [("human", "kb1")], "{seed: 11, wind: 0}"); jo = fly(lean=False); off = jo["dist"]; ev("__board.toLobby()")
    check(off <= held * .9, f"hands off the lean keys: {off} m vs {held} m held (-{(1 - off / held) * 100:.0f}%, baseline was -0.4%)")
    check(jo["lean"] < -.2 or jo["land"] is not None, f"hands off: the lean ends at {jo['lean']:.2f} rad (backward)")

    # ---- 4. view tracking: the rider stays at a fixed place on the screen (rigid in x, damped in y) from the gate to the outrun
    PILOT_T = PILOT.replace("let n = 0, held = null", "let trk = [], n = 0, held = null").replace("const g = st.game, j = g.jump;", "const g = st.game, j = g.jump; if (o.track && j && g.scr && ['inrun', 'flight', 'landed'].includes(j.phase)) trk.push([g.scr.x, g.scr.y]);").replace("return { n, j: jj };", "return { n, j: jj, trk };").replace("return { n, j: __board.state && __board.state.game.jump };", "return { n, j: __board.state && __board.state.game.jump, trk };")
    begin("soltys", [("human", "kb1")], "{seed: 11, wind: 0}")
    trk = ev(f"({PILOT_T})({json.dumps({'slot': 0, 'once': True, 'track': True})})")["trk"]
    xs = [t_[0] for t_ in trk]; ys = [t_[1] for t_ in trk]; dxs = [abs(xs[i] - xs[i - 1]) for i in range(1, len(xs))]; dys = [abs(ys[i] - ys[i - 1]) for i in range(1, len(ys))]
    print(f"     view samples {len(trk)}: rider x {min(xs):.1f}..{max(xs):.1f}, y {min(ys):.1f}..{max(ys):.1f}, max step x {max(dxs):.2f} y {max(dys):.2f} px")
    check(len(trk) > 300 and max(xs) - min(xs) <= 3, f"rider screen x is rigid from inrun to landing: {max(xs) - min(xs):.2f} px spread over {len(trk)} ticks")
    check(max(ys) - min(ys) <= 100 and min(ys) > 540 * .3 and max(ys) < 540 * .8, f"rider screen y stays in the middle band (y {min(ys):.0f}..{max(ys):.0f} of 540)")
    check(max(dxs) <= 3 and max(dys) <= 4, f"no camera jumps: largest step per tick x {max(dxs):.2f} px, y {max(dys):.2f} px")
    ev("__board.toLobby()")

    # ---- 5. wind: HUD value, windsock, snow drift on screen, and the distance, head wind +3 vs tail wind -3 (same seed and hill)
    wres = {}
    for w in (3, -3):
        begin("soltys", [("human", "kb1")], f"{{seed: 11, wind: {w}}}")
        fly(max=380); gs = ev(G); h = gs["hud"]
        pg.screenshot(path=f"{SHOTS}/sanki_wind_{'head' if w > 0 else 'tail'}_{'+3' if w > 0 else '-3'}.png")
        j = fly(); wres[w] = {"dist": j["dist"], "hud": h, "fell": j["fell"]}
        ev("__board.toLobby()")
    hw, tw = wres[3], wres[-3]
    print(f"     head +3: {hw['dist']} m  head {hw['hud']['head']:.2f} m/s sock {hw['hud']['sockStrength']:.2f} drift {hw['hud']['snowDriftPx']:.0f} px/s | tail -3: {tw['dist']} m  head {tw['hud']['head']:.2f} sock {tw['hud']['sockStrength']:.2f} drift {tw['hud']['snowDriftPx']:.0f} px/s")
    check(hw["hud"]["head"] > 1.5 and tw["hud"]["head"] < -1.5, f"HUD wind value follows the live wind ({hw['hud']['head']:.1f} / {tw['hud']['head']:.1f} m/s)")
    check(hw["hud"]["sockStrength"] >= .5 and tw["hud"]["sockStrength"] >= .5 and hw["hud"]["sockDir"] == -tw["hud"]["sockDir"], f"windsock flies level in a strong wind and points the opposite way for tail wind ({hw['hud']['sockDir']} / {tw['hud']['sockDir']})")
    check(hw["hud"]["snowDriftPx"] > 35 and tw["hud"]["snowDriftPx"] < -35, f"snow drifts with the wind on screen: {hw['hud']['snowDriftPx']:.0f} px/s (head) vs {tw['hud']['snowDriftPx']:.0f} px/s (tail)")
    check(not hw["fell"] and not tw["fell"] and hw["dist"] - tw["dist"] >= 115 * .12, f"wind changes the flight: head +3 m/s {hw['dist']} m vs tail -3 m/s {tw['dist']} m (>= 12% of HS)")

    # ---- 6. snow effects: spray on the inrun, puffs at takeoff and touchdown, snow shed in the air, spray in the landing slide
    begin("soltys", [("human", "kb1")], "{seed: 11, wind: 0}")
    fly(max=100, takeoff=False); fx1 = ev(G)["fx"]; ph1 = ev(f"{G}.jump.phase")
    check(ph1 == "inrun" and fx1["spray"] > 10 and fx1["alive"] > 0, f"snow spray off the runners on the inrun ({fx1['spray']} emitted, {fx1['alive']} alive)")
    ev("__board.toLobby()")
    begin("soltys", [("human", "kb1")], "{seed: 11, wind: 0}")
    fly(max=420); g2 = ev(G); fx2 = g2["fx"]
    check(g2["jump"]["phase"] == "flight" and fx2["bursts"] >= 1 and fx2["wake"] > 10, f"takeoff puff and snow shed in the air ({fx2['bursts']} burst, {fx2['wake']} wake particles)")
    fly(max=70); pg.screenshot(path=f"{SHOTS}/sanki_flight_late_walls_labels.png")
    j = fly(after=16); fx3 = ev(G)["fx"]
    pg.screenshot(path=f"{SHOTS}/sanki_landing_spray.png")
    check(fx3["bursts"] >= 2 and fx3["spray"] > fx2["spray"] + 8, f"touchdown burst and spray in the landing slide ({fx3['bursts']} bursts, spray {fx2['spray']} -> {fx3['spray']})")
    check(ev(G)["billboards"] == 0, "no advertising billboards in the scenery (debug.billboards == 0, no board names in the sources)")
    ev("__board.toLobby()")

    # ---- 7. SOUND EFFECTS (music is silenced by music.js while the board is open; the sled's own AudioContext must still run).
    # Real output is measured: ctx state, the AnalyserNode rms on the sled's master bus, and the live gain of every bed.
    begin("soltys", [("human", "kb1")], "{seed: 11, wind: 0}"); ev("__board.step(5)"); time.sleep(.8); sA = ev(G)["sound"]
    check(sA["on"] and sA["ctx"] == "running" and not sA["muted"], f"the sled's AudioContext is running ({sA['ctx']}), not muted, with music suppressed")
    check(sA["gain"]["hiss"] < .005 and not sA["contact"], f"no snow hiss at the gate (hiss gain {sA['gain']['hiss']}, contact {sA['contact']})")
    ev("__board.toLobby()")
    begin("soltys", [("human", "kb1")], "{seed: 11, wind: 3}"); ev("__board.step(5)"); time.sleep(.8); sB = ev(G)["sound"]
    check(sB["gain"]["breeze"] > sA["gain"]["breeze"] + .02, f"the ambient wind is louder in a 3 m/s head wind (breeze gain {sB['gain']['breeze']} vs {sA['gain']['breeze']} at 0 m/s)")
    step_until("j.phase === 'inrun' && j.t > 1.2", takeoff=False); time.sleep(.8); sI = ev(G)["sound"]
    check(sI["ctx"] == "running" and sI["contact"] and sI["gain"]["hiss"] > .04 and sI["rms"] > 1e-4 and sI["gain"]["wind"] < .01, f"inrun: snow hiss on, gain {sI['gain']['hiss']}, rms {sI['rms']}, air wind off ({sI['gain']['wind']})")
    step_until("j.phase === 'flight' && j.t > .5"); time.sleep(.8); sF = ev(G)["sound"]
    check(sF["ctx"] == "running" and not sF["contact"] and sF["gain"]["wind"] > .04 and sF["gain"]["whistle"] > .004 and sF["gain"]["hiss"] < .01 and sF["rms"] > 1e-4, f"flight: air wind gain {sF['gain']['wind']}, head-wind whistle {sF['gain']['whistle']}, hiss off ({sF['gain']['hiss']}), rms {sF['rms']}")
    fly(); time.sleep(.8); sL = ev(G)["sound"]
    gl = ev(G)["jump"]
    check(gl["phase"] in ("landed", "fallen") and sL["contact"] and sL["gain"]["hiss"] > .04 and sL["rms"] > 1e-4, f"landing slide: snow hiss back (gain {sL['gain']['hiss']}, speed {gl['v']:.1f} m/s, rms {sL['rms']})")
    ev("__board.step(560)"); time.sleep(.8); sN = ev(G); sN2 = sN["sound"]
    check(sN["jump"]["phase"] in ("gate", "inrun") and sN2["gain"]["hiss"] < .01 and not sN2["contact"], f"next jump waits at the gate: hiss off again ({sN2['gain']['hiss']})")
    check(all(e_ in sL["events"] for e_ in ["bell", "takeoff", "land"]), f"one-shots fired: {sL['events']}")
    ev("window.__sndRef = __sanki.game.snd"); ev("__board.toLobby()")
    check(ev("__sndRef.on === false"), "leaving the run stops the sounds")
    ev("localStorage.setItem('arek-music-muted', '1')"); begin("soltys", [("human", "kb1")], "{seed: 11, wind: 0}"); ev("__board.step(5)"); sM = ev(G)["sound"]
    check(sM["on"] is False and sM["muted"] is True and sM["gain"] is None, "the music mute switch (K) also silences the sled effects (documented behaviour)")
    ev("localStorage.removeItem('arek-music-muted')"); ev("__board.toLobby()")

    # ---- other boards keep their contracts
    ev("__board.close()"); ev("__board.open('liquid')"); pg.wait_for_function("__liquid.status === 'ok'"); time.sleep(.3)
    arr = [{"type": "human", "char": "arek", "ctrl": "kb1", "name": "A", "sub": "slurry"}, {"type": "human", "char": "damian", "ctrl": "kb1", "name": "B", "sub": "milk"}, {"type": "off", "char": "arek", "ctrl": "kb3", "name": "", "sub": "orange"}, {"type": "off", "char": "arek", "ctrl": "kb4", "name": "", "sub": "melior"}]
    ev(f"__board.setSlots({json.dumps(arr)})")
    check("sterowanie" in pg.locator("#board-error").inner_text(), "liquid war still refuses two humans on the same keys")
    ev("__board.close()")
    check(ev("JSON.stringify(ARK_BOARDS.sprint.actions)") == '["left","right"]' and ev("!ARK_BOARDS.sprint.sharedControls && !ARK_BOARDS.sprint.pointer"), "sprint descriptor unchanged")
    ev("__board.open('sprint')"); time.sleep(.3)
    ev(f"__board.setSlots({json.dumps([{'type': 'human', 'char': 'arek', 'ctrl': 'kb1', 'name': 'A'}, {'type': 'cpu', 'char': 'damian', 'ctrl': 'kb2', 'name': ''}, {'type': 'off', 'char': 'arek', 'ctrl': 'kb3', 'name': ''}, {'type': 'off', 'char': 'arek', 'ctrl': 'kb4', 'name': ''}])})")
    check(ev("__board.start()") and ev("__board.state.phase") == "count", "sprint still starts")
    ev("__board.close()")
    check(ev("__board.run === null && !__board.ui && !document.getElementById('board-overlay')"), "closing removes the overlay and the run")

    # ---- mobile: touch drag + tap, layout
    ctx = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
    m = ctx.new_page(); merrs = []
    m.on("pageerror", lambda e: merrs.append(str(e)))
    m.goto(URL); m.wait_for_function("!!(window.__game && window.__board && window.__sanki)")
    m.keyboard.press("KeyN"); m.locator("#player-name-input").fill("Tester"); m.keyboard.press("Enter")
    m.wait_for_function("__game.scene === 'play'"); time.sleep(.3)
    mev = m.evaluate
    mev("__board.open('sanki')"); m.wait_for_function("__sanki.status === 'ok'"); time.sleep(.6)
    check(mev("__board.ui.slots[0].ctrl") == "touch", "on a touch device the first human defaults to touch")
    ow = mev("(() => { const s = document.querySelector('#board-lobby section'); return [s.scrollWidth <= s.clientWidth + 1, s.getBoundingClientRect().width <= innerWidth + 1]; })()")
    check(all(ow), f"mobile lobby has no horizontal overflow {ow}")
    m.screenshot(path=f"{SHOTS}/sanki_lobby_mobile.png")
    mev("Object.assign(__sanki.tune, {seed: 4, wind: 1})")
    mev(f"__board.setSlots({slots(('human', 'touch'), ('cpu', 'kb2'))})"); mev("__board.setOpts({hill: 'wapnica', gear: 'sled'})")
    mev("__board.start()"); mev("__board.pause()"); mev("__board.step(40)")
    cv = m.locator("#board-canvas").bounding_box()
    m.touchscreen.tap(cv["x"] + cv["width"] / 2, cv["y"] + cv["height"] / 2); mev("__board.step(2)")
    check(mev("__board.state.game.jump.phase") == "inrun", "a tap pushes off on a phone")
    mev("(() => { let n = 0; while (n++ < 3000 && __board.state.game.jump.phase !== 'flight') __board.step(1); __board.step(30); })()")
    m.screenshot(path=f"{SHOTS}/sanki_flight_mobile.png")
    mev("(() => { let k = 0; while (__board.state.phase !== 'done' && k < 20000) { const g = __board.state.game; if (g.phase === 'jump' && g.cur === 0 && g.jump.phase === 'gate') __board.press(0, 'jump'); __board.step(5); k += 5; } __board.step(70); })()")
    m.screenshot(path=f"{SHOTS}/sanki_results_mobile.png")
    check(mev("__board.state.phase") == "done", "mobile competition reaches the results")
    check(not merrs, f"no page errors on mobile {merrs}")
    # ---- touch: a finger dragged down in the air is a LEAN (not an instant landing); a tap lands (decided on release); real touch events via CDP
    mev("__board.toLobby()"); mev("Object.keys(__sanki.tune).forEach(k => delete __sanki.tune[k]); Object.assign(__sanki.tune, {seed: 4, wind: 0})")
    mev(f"__board.setSlots({slots(('human', 'touch'))})"); mev("__board.setOpts({hill: 'wapnica', gear: 'sled'})")
    mev("__board.start()"); mev("__board.pause()"); mev("__board.step(40)")
    cv = m.locator("#board-canvas").bounding_box(); tx_, ty_ = cv["x"] + cv["width"] / 2, cv["y"] + cv["height"] / 2
    m.touchscreen.tap(tx_, ty_); mev("__board.step(2)")
    mev("(() => { let n = 0; while (n++ < 3000) { const j = __board.state.game.jump; if (j.toEdge !== null && j.toEdge < .2) break; __board.step(1); } })()")
    m.touchscreen.tap(tx_, ty_); mev("(() => { let n = 0; while (n++ < 300 && __board.state.game.jump.phase !== 'flight') __board.step(1); })()")
    cdp = ctx.new_cdp_session(m)
    def tch(kind, y_): cdp.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": [] if kind == "touchEnd" else [{"x": tx_, "y": y_}]})
    l0 = mev("__board.state.game.jump.lean"); tch("touchStart", ty_)
    for i_ in range(1, 9): tch("touchMove", ty_ + i_ * 6); mev("__board.step(3)")
    jt = mev("__board.state.game.jump")
    check(jt["phase"] == "flight" and jt["land"] is None and jt["lean"] > l0 + .15, f"a finger dragged down in the air leans the rider ({l0:.2f} -> {jt['lean']:.2f} rad) and does NOT land him ({jt['phase']})")
    tch("touchEnd", ty_ + 48); mev("__board.step(2)")
    check(mev("__board.state.game.jump.land") is None, "lifting the finger after a drag does not start the landing either")
    m.touchscreen.tap(tx_, ty_); mev("__board.step(6)")
    check(mev("__board.state.game.jump.land") == "two", "a tap in the air presses the landing (both runners, on release)")
    m.screenshot(path=f"{SHOTS}/sanki_landing_mobile.png")
    ctx.close()

    check(not errs, f"no page errors {errs}")
    check(not bad_urls, f"no failed requests {bad_urls}")
    b.close()
print('\nFAILED:', fails if fails else 'none')
sys.exit(1 if fails else 0)
