"""Quick games menu (docs/gry.html): every card opens a game that actually starts.
Usage (ALWAYS through the isolated runner):
  ARK_URL=http://127.0.0.1:<port>/index.html python test/isolated_browser_runner.py test/gry_menu_test.py"""
import os, sys
from playwright.sync_api import sync_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else os.environ.get("ARK_URL", "http://127.0.0.1:8765/index.html")
BASE = URL.split("?")[0].rsplit("/", 1)[0] + "/"
fails = []


def check(cond, msg):
    print(("OK   " if cond else "FAIL ") + msg)
    if not cond:
        fails.append(msg)


with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={"width": 1280, "height": 900})
    bad, errs = [], []
    pg.on("response", lambda r: bad.append(f"{r.status} {r.url}") if r.status >= 400 else None)
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(BASE + "gry.html")
    links = pg.evaluate("[...document.querySelectorAll('a.card')].map(a => a.getAttribute('href'))")
    check(len(links) >= 12, f"{len(links)} cards in the menu")
    check(not bad and not errs, f"menu page loads clean {bad[:3]} {errs[:3]}")
    pg.screenshot(path=os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "gen", "stodola", "gry_menu.png"), full_page=True)
    for href in links:
        if "play=" not in href:
            continue
        bad.clear(); errs.clear()
        pg.goto(BASE + href)
        try:
            pg.wait_for_function("window.__devtools && __devtools.playStatus && __devtools.playStatus !== 'pending'", timeout=40000)
            st = pg.evaluate("__devtools.playStatus")
        except Exception as e:
            st = f"timeout {e}"
        check(st == "started", f"{href}: {st}")
        check(not errs, f"{href}: no page errors {errs[:2]}")
        check(not bad, f"{href}: no HTTP >= 400 {bad[:2]}")
    b.close()

print("RESULT:", "PASS" if not fails else f"FAIL {len(fails)}")
sys.exit(1 if fails else 0)
