"""Sprint camera: a human must stay on screen while faster runners pull away (user report: "w biegu nie widzę
siebie, bo inni mnie wyprzedzili"). Real board, fixed 60 Hz ticks. Screen assertions use the sprite's feet and
bounding box as the canvas really drew them (CanvasRenderingContext2D hook), not the game's own diagnostics.
Usage: ARK_URL=... python test/isolated_browser_runner.py test/sprint_camera_test.py"""
import os, sys, time
from playwright.sync_api import sync_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else os.environ.get("ARK_URL", "http://127.0.0.1:8765/index.html")
SHOTS = os.environ.get("ARK_SHOTS", "test")
fails = []


def check(cond, msg):
    print(("OK   " if cond else "FAIL ") + msg)
    if not cond: fails.append(msg)


HOOK = """(() => {
  if (window.__hook) return; window.__hook = { spr: [], txt: [] };
  const di = CanvasRenderingContext2D.prototype.drawImage, ft = CanvasRenderingContext2D.prototype.fillText;
  CanvasRenderingContext2D.prototype.drawImage = function (...a) {
    if (this.canvas && this.canvas.id === 'board-canvas' && a.length === 9 && a[7] !== 960) {   // character frame (the backdrop is drawn W wide)
      const t = this.getTransform(); window.__hook.spr.push({ fx: t.e, fy: t.f, left: t.e + t.a * a[5], right: t.e + t.a * (a[5] + a[7]) });
    }
    return di.apply(this, a);
  };
  CanvasRenderingContext2D.prototype.fillText = function (s, ...r) {
    if (this.canvas && this.canvas.id === 'board-canvas') window.__hook.txt.push(String(s));
    return ft.call(this, s, ...r);
  };
})()"""

W = 960


with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={"width": 960, "height": 540})   # canvas px == board px
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.on("console", lambda m: errs.append(m.text) if m.type == "error" and "wss://" not in m.text and "WebSocket is already in CLOSING or CLOSED state" not in m.text else None)
    pg.goto(URL); pg.wait_for_function("!!(window.__game && window.__board)")
    pg.evaluate("localStorage.clear()"); pg.reload(); pg.wait_for_function("!!(window.__game && window.__board)")
    pg.keyboard.press("KeyN"); pg.locator("#player-name-input").fill("Tester"); pg.keyboard.press("Enter")
    pg.wait_for_function("__game.scene === 'play'"); time.sleep(.3)
    ev = pg.evaluate
    ev(HOOK)

    def start(slots):
        """Open the sprint lobby with the given slots, press START, run the countdown into the 'run' phase."""
        if ev("!!__board.ui"): ev("__board.toLobby && __board.toLobby()")
        if not ev("!!__board.ui"): ev("__board.open('sprint')")
        time.sleep(.2)
        ev(f"__board.setSlots({slots})")
        pg.locator("#board-start").click(); ev("__board.pause()")
        ev("(() => { let k = 0; while (__board.state.phase === 'count' && k < 600) { __board.step(1); k++; } })()")
        check(ev("__board.state.phase") == "run", "countdown ends in the run phase")

    def human(i, ctrl, name): return f"{{type:'human',char:'arek',ctrl:'{ctrl}',name:'{name}'}}"
    CPU = "{type:'cpu',char:'damian',ctrl:'kb3',name:''}"
    OFF = "{type:'off',char:'renik',ctrl:'kb4',name:''}"

    def look():
        """One render, then what the canvas really drew: [(lane, left, right, feet_x, feet_y)] and the text drawn."""
        ev("window.__hook.spr.length = 0; window.__hook.txt.length = 0; __board.step(0)")
        h = ev("window.__hook"); g = ev("__board.state.game")
        out = {}
        for s in h["spr"]:
            lane = min(range(4), key=lambda l: abs(g["feet"][l] - s["fy"]))
            if abs(g["feet"][lane] - s["fy"]) <= 4: out.setdefault(lane, []).append(s)   # +-4: the running hop
        return out, h["txt"], g

    def lane_of(g, slot): return next(i for i, r in enumerate(g["runners"]) if r["slot"] == slot)

    def sprite_of(drawn, g, slot):
        r = g["runners"][lane_of(g, slot)]
        lane = {0: 0, 1: 1, 2: 2, 3: 3}[r["slot"]]   # lane == slot in the lobby
        return (drawn.get(lane) or [None])[0]

    def fully_visible(s): return s is not None and s["left"] >= 0 and s["right"] <= W

    def step_keys(n, rates):
        """n ticks; rates {slot: strides per second}. Returns the biggest distance any runner moved in one tick."""
        ev(f"""(() => {{ window.__maxStep = 0; const rates = {rates!r}, st = window.__stp = window.__stp || {{}};
          for (let k = 0; k < {n} && __board.state && __board.state.phase === 'run'; k++) {{
            for (const [slot, rate] of Object.entries(rates)) {{ const every = Math.round(60 / rate); st[slot] = (st[slot] || 0) + 1; if (st[slot] >= every) {{ st[slot] = 0; window.__side = window.__side || {{}}; window.__side[slot] = !window.__side[slot]; __board.press(+slot, window.__side[slot] ? 'left' : 'right'); }} }}
            const before = __board.state.game.runners.map(r => r.d); __board.step(1);
            const after = __board.state.game.runners.map(r => r.d); after.forEach((d, i) => {{ window.__maxStep = Math.max(window.__maxStep, Math.abs(d - before[i])); }});
          }} }})()""")
        return ev("window.__maxStep")

    # ============================================================ 1. one human who never moves, three fast CPUs
    start(f"[{human(0, 'kb1', 'Slow')},{CPU},{CPU},{CPU}]")
    ev("window.__stp = {}; window.__side = {}")
    check(ev("document.getElementById('board-canvas').width") == 960 and ev("devicePixelRatio") == 1, "canvas px == board px for the screen assertions")
    seen_far, worst = 0, []
    for sec in range(0, 40):   # standing human until the CPUs are done (DNF at 45 s)
        d, txt, g = look()
        me = g["runners"][0]
        s = sprite_of(d, g, 0)
        lead = max(r["d"] for r in g["runners"])
        if lead - me["d"] > 30: seen_far += 1   # the CPUs are at least 30 m (1200 px) ahead of the human
        if not fully_visible(s): worst.append((round(g["time"], 1), round(lead, 1), s))
        step_keys(60, {})
    check(seen_far >= 25, f"scenario really has the CPUs far ahead for {seen_far} of 40 s")
    check(not worst, f"idle human sprite fully on screen every second, CPUs 30+ m ahead (missing at {worst[:3]})")
    d, txt, g = look(); me = g["runners"][0]
    check(me["d"] == 0 and g["time"] > 38, f"human never moved (d={me['d']}, t={g['time']:.1f}): no force-moved runner")
    cpus_d = [r["d"] for r in g["runners"][1:]]
    check(all(x >= 100 for x in cpus_d), f"CPUs ran the whole 100 m (d={[round(x) for x in cpus_d]})")
    check(g["cam"] >= 0, f"camera never left the world on the left (cam={g['cam']:.0f})")
    x0 = sprite_of(d, g, 0)
    check(x0 is not None and abs(x0["fx"] - (g["view"]["x0"] + me["d"] * g["view"]["mpx"] - g["cam"])) < 1, "drawn feet = start line x + d*scale - camera (matches the real camera)")
    check(x0 is not None and abs(x0["fy"] - g["feet"][0]) <= 4 and g["feet"][0] < g["feet"][1] < g["feet"][2] < g["feet"][3], f"feet still on the road art lanes {g['feet']}")
    ev("document.fonts && document.fonts.ready"); time.sleep(.1)
    pg.screenshot(path=f"{SHOTS}/sprint_camera_slow_human.png")
    ev("__board.toLobby()")

    # ============================================================ 2. the report: idle, CPUs lead, then the human moves (slow), finishes
    start(f"[{human(0, 'kb1', 'Slow')},{CPU},{CPU},{CPU}]")
    ev("window.__stp = {}; window.__side = {}")
    miss, big = [], 0
    shot = False
    phase_log = []
    for tick in range(0, 60 * 60, 15):
        d, txt, g = look(); me = g["runners"][0]; s = sprite_of(d, g, 0); lead = max(r["d"] for r in g["runners"])
        if me["finish"] is None and not me["dnf"] and not fully_visible(s): miss.append((round(g["time"], 1), round(me["d"], 1), round(lead, 1)))
        if not shot and lead - me["d"] > 30 and g["time"] > 6 and me["d"] > 3:
            pg.screenshot(path=f"{SHOTS}/sprint_camera_moving_behind.png"); shot = True; phase_log.append(("shot", round(g["time"], 1), round(me["d"], 1), round(lead, 1)))
        if ev("__board.state.phase") != "run": break
        # idle 5 s (CPUs lead), then 5.5 strides/s
        big = max(big, step_keys(15, {} if g["time"] < 5 else {0: 5.5}))
    check(shot, f"saw the human moving while 30+ m behind the leader {phase_log}")
    check(not miss, f"human fully visible every 0.25 s from start to finish (missing {miss[:3]})")
    check(big < 0.45, f"nobody was teleported (largest per-tick move {big:.3f} m)")
    ev("__board.step(240)")
    st = ev("__board.state"); g = st["game"]; me = g["runners"][0]
    check(me["finish"] is not None and 15 < me["finish"] < 40, f"the slow human finished at {me['finish']}")
    # at the line: the finish line and the human are both on screen
    ev("__board.toLobby()")
    start(f"[{human(0, 'kb1', 'Slow')},{CPU},{CPU},{CPU}]")
    ev("window.__stp = {}; window.__side = {}")
    atline = None
    for _ in range(60 * 45):
        step_keys(1, {} if ev("__board.state.game.time") < 5 else {0: 5.5})
        g = ev("__board.state.game")
        if g["runners"][0]["d"] >= 100: break
    d, txt, g = look(); s = sprite_of(d, g, 0)
    fx = g["view"]["x0"] + 100 * g["view"]["mpx"] - g["cam"]
    check(fully_visible(s) and 0 < fx < W, f"human on screen when crossing the line (feet {s and round(s['fx'])}, line x {fx:.0f})")
    check(g["cam"] <= (g["view"]["dist"] + 5) * g["view"]["mpx"] + g["view"]["x0"] - W * .8 + 1, f"camera stops at the finish end (cam {g['cam']:.0f})")
    ev("__board.toLobby()")

    # ============================================================ 3. human leading: camera unchanged (leader near .62 W)
    start(f"[{human(0, 'kb1', 'Fast')},{CPU},{CPU},{CPU}]")
    ev("window.__stp = {}; window.__side = {}")
    for _ in range(60 * 3): step_keys(1, {0: 9})
    for _ in range(60 * 2): step_keys(1, {0: 9})
    d, txt, g = look(); s = sprite_of(d, g, 0); me = g["runners"][0]
    lead = max(r["d"] for r in g["runners"])
    check(me["d"] >= lead - 1e-9 and 0 < me["d"] < 90, f"fast human leads mid-race ({me['d']:.1f} m)")
    check(s is not None and .5 * W < s["fx"] < .72 * W, f"leading human keeps the usual camera position (feet x {s and round(s['fx'])})")
    ev("__board.toLobby()")

    # ============================================================ 4. two humans, both on screen when the gap fits
    start(f"[{human(0, 'kb1', 'Ala')},{human(1, 'kb4', 'Ola')},{CPU},{OFF}]")
    ev("window.__stp = {}; window.__side = {}")
    for _ in range(60 * 3): step_keys(1, {0: 7, 1: 5.5})
    d, txt, g = look(); a = sprite_of(d, g, 0); o = sprite_of(d, g, 1)
    gap = g["runners"][0]["d"] - g["runners"][1]["d"]
    check(0 < gap < 12, f"two humans about {gap:.1f} m apart")
    check(fully_visible(a) and fully_visible(o), "both humans visible when their gap fits the screen")

    # ============================================================ 5. two humans too far apart: slower one is the anchor, the other gets an edge marker
    for _ in range(60 * 14): step_keys(1, {0: 9, 1: 3})
    d, txt, g = look(); a = sprite_of(d, g, 0); o = sprite_of(d, g, 1)
    gap = g["runners"][0]["d"] - g["runners"][1]["d"]
    check(gap * g["view"]["mpx"] > W, f"humans {gap:.0f} m apart: wider than the screen")
    check(fully_visible(o), "the slower (rear) human is the anchor and stays fully visible")
    if a is None or not fully_visible(a):
        check(any("P1" in t and "▶" in t for t in txt), f"the other human is off screen but has a P1 edge marker ({[t for t in txt if 'P' in t]})")
    ev("__board.toLobby()")

    # ============================================================ 6. human in slot 3 on the grass, others far ahead: feet use the lane's own y
    start(f"[{CPU},{CPU},{CPU},{human(3, 'kb4', 'Grass')}]")
    for _ in range(60 * 12): step_keys(1, {})
    d, txt, g = look(); s = sprite_of(d, g, 3)
    check(fully_visible(s) and abs(s["fy"] - g["feet"][3]) <= 4, f"lane-3 human visible at its own lane feet y ({s and round(s['fy'])} vs {g['feet'][3]:.0f})")
    ev("__board.toLobby()")

    check(not errs, f"no page errors {errs}")
    b.close()
print("\nFAILED:", fails if fails else "none")
sys.exit(1 if fails else 0)
