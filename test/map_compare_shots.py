"""Before/after in-game screenshots at fixed teleport spots: ?legacymap=1 (old full-image path) vs tiles.

Not pixel-exact by construction (clouds drift, NPCs/animals move between two real-time runs), so it reports the
differing-pixel share and saves diff images for eyeballing. The exact ground/object/collision/minimap equality
is asserted by test/map_tiles_test.py.

Usage: python test/map_compare_shots.py http://127.0.0.1:PORT/index.html OUTDIR
"""
import sys
import time
from pathlib import Path

import numpy as np
from PIL import Image
from playwright.sync_api import Browser, sync_playwright

from isolated_browser_runner import isolate

URL, OUT = sys.argv[1], Path(sys.argv[2])
OUT.mkdir(parents=True, exist_ok=True)
Browser.new_page = isolate(Browser.new_page)

SEED = """(() => { let s = 12345; Math.random = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; })();"""
SPOTS = {"spawn": None, "forest_n": (0.5, 0.06), "forest_mid": (0.2, 0.5), "field_se": (0.8, 0.8), "corner_nw": (0.01, 0.01), "corner_se": (0.99, 0.99)}


def run(query):
    shots = {}
    with sync_playwright() as p:
        br = p.chromium.launch()
        pg = br.new_page(viewport={"width": 1280, "height": 720})
        pg.add_init_script(SEED)
        pg.goto(URL + query)
        pg.wait_for_function("window.__game && window.__worldLife", timeout=90000)
        pg.evaluate("localStorage.clear()")
        pg.reload(wait_until="load")
        pg.wait_for_function("window.__game && window.__worldLife", timeout=90000)
        pg.keyboard.press("KeyN")
        pg.locator("#player-name-input").fill("Shot")
        pg.locator("#player-name-submit").click()
        pg.wait_for_function("__game.scene === 'play'", timeout=60000)
        W, H = pg.evaluate("[__game.MAP.w, __game.MAP.h]")
        for name, f in SPOTS.items():
            x, y = pg.evaluate("[__game.MAP.spawn.x, __game.MAP.spawn.y]") if f is None else (W * f[0], H * f[1])
            pg.evaluate(f"ARK.teleport({x}, {y})")
            time.sleep(3.5)
            pg.wait_for_function("window.__mapMem().mode === 'legacy' || window.__mapMem().loading === 0", timeout=30000)
            pg.evaluate("ARK.zoom")   # no-op, keeps eval cheap
            path = OUT / f"{'legacy' if query else 'tiles'}_{name}.png"
            pg.screenshot(path=str(path))
            shots[name] = path
        br.close()
    return shots


a = run("?legacymap=1")
b = run("")
for name in SPOTS:
    ia, ib = np.array(Image.open(a[name]).convert("RGB")).astype(int), np.array(Image.open(b[name]).convert("RGB")).astype(int)
    d = np.abs(ia - ib).sum(2) > 0
    print(f"{name:11s} differing pixels {d.sum():6d} of {d.size} ({100 * d.mean():.2f}%)")
    Image.fromarray((d * 255).astype(np.uint8)).save(OUT / f"diff_{name}.png")
