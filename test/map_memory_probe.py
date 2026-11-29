"""Measure browser RAM + download for the Chłopków map (a tool, not a pass/fail test).

Usage: python test/map_memory_probe.py http://127.0.0.1:PORT/index.html [--label NAME] [--browser chromium|firefox]
                                       [--out result.json] [--query '?legacymap=1']

Reports: bytes over the wire, boot time, JS heap, and private memory (USS) of the whole browser
process tree (renderer / gpu / browser), peak during boot and steady state after play + a few
teleports. Runs through the same isolation routes as test/isolated_browser_runner.py so no
"Test" arrival is ever published to Nostr and nothing is written to the scores backend.
"""
import argparse
import json
import threading
import time

import psutil
from playwright.sync_api import sync_playwright

from isolated_browser_runner import isolate

MB = 1024 * 1024


def pw_pids():
    """pids of every process below this python process (driver + browser tree): other sessions' browsers are not counted."""
    import os
    try:
        return {c.pid for c in psutil.Process(os.getpid()).children(recursive=True)}
    except psutil.Error:
        return set()


def tree_usage(_pid=None):
    """USS per process role over the Playwright browser processes launched by this probe."""
    out = {}
    for pid in pw_pids():
        try:
            p = psutil.Process(pid)
            if "ms-playwright" not in (p.exe() or "").replace("\\", "/").lower():
                continue   # the node driver is not browser memory
            cmd = " ".join(p.cmdline())
            role = "browser"
            for t in ("renderer", "gpu-process", "utility", "crashpad-handler"):
                if f"--type={t}" in cmd:
                    role = t
            try:
                mem = p.memory_full_info().uss
            except (psutil.AccessDenied, AttributeError):
                mem = p.memory_info().rss
            out[role] = out.get(role, 0) + mem
        except psutil.Error:
            pass
    return out


class Sampler(threading.Thread):
    def __init__(self, pid):
        super().__init__(daemon=True)
        self.pid, self.stop, self.peak_total, self.peak = pid, False, 0, {}

    def run(self):
        while not self.stop:
            u = tree_usage(self.pid)
            tot = sum(u.values())
            if tot > self.peak_total:
                self.peak_total, self.peak = tot, u
            time.sleep(0.15)


def steady(n=8, gap=0.4):
    """median total USS (MB) and per-role median over n samples"""
    import statistics
    rows = []
    for _ in range(n):
        rows.append(tree_usage())
        time.sleep(gap)
    roles = {r for row in rows for r in row}
    per = {r: round(statistics.median(row.get(r, 0) for row in rows) / MB) for r in roles}
    return per, round(statistics.median(sum(row.values()) for row in rows) / MB)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("url")
    ap.add_argument("--label", default="run")
    ap.add_argument("--browser", default="chromium")
    ap.add_argument("--out")
    ap.add_argument("--query", default="")
    ap.add_argument("--headed", action="store_true")
    a = ap.parse_args()
    url = a.url + a.query

    from playwright.sync_api import Browser
    Browser.new_page = isolate(Browser.new_page)
    res = {"label": a.label, "url": url, "browser": a.browser}
    with sync_playwright() as p:
        br = getattr(p, a.browser).launch(headless=not a.headed, args=["--enable-precise-memory-info"] if a.browser == "chromium" else [])
        pid = None
        pg = br.new_page(viewport={"width": 1280, "height": 720})
        errors, bad = [], []
        pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.on("response", lambda r: bad.append((r.status, r.url)) if r.status >= 400 else None)
        cdp = pg.context.new_cdp_session(pg) if a.browser == "chromium" else None
        wire = {}
        if cdp:
            cdp.send("Network.enable")
            cdp.send("Performance.enable")
            reqs = {}
            cdp.on("Network.responseReceived", lambda e: reqs.__setitem__(e["requestId"], e["response"]["url"]))
            cdp.on("Network.loadingFinished", lambda e: wire.__setitem__(reqs.get(e["requestId"], e["requestId"]), wire.get(reqs.get(e["requestId"], e["requestId"]), 0) + e["encodedDataLength"]))

        def heap():
            if not cdp:
                return None
            m = {x["name"]: x["value"] for x in cdp.send("Performance.getMetrics")["metrics"]}
            return round(m.get("JSHeapUsedSize", 0) / MB, 1)

        # fresh profile first (no save), then the measured boot
        pg.goto(url)
        pg.evaluate("localStorage.clear()")
        samp = Sampler(pid)
        samp.start()
        wire.clear()
        t0 = time.time()
        pg.reload(wait_until="load")
        pg.wait_for_function("window.__game && window.__worldLife", timeout=120000)
        res["boot_s"] = round(time.time() - t0, 2)
        time.sleep(1.5)
        res["heap_mb_after_boot"] = heap()
        res["bytes_boot"] = sum(wire.values())
        res["map_bytes_boot"] = sum(v for k, v in wire.items() if "/img/map" in k)
        res["boot_peak_uss_mb"] = None  # filled after sampling loop below
        res["usage_after_boot_mb"], res["total_after_boot_mb"] = steady()
        pg.keyboard.press("KeyN")
        pg.locator("#player-name-input").fill("Probe")
        pg.locator("#player-name-submit").click()
        pg.wait_for_function("__game.scene === 'play'", timeout=60000)
        time.sleep(2.0)
        res["heap_mb_play"] = heap()
        res["usage_play_mb"], res["total_play_mb"] = steady()
        # walk the map: teleport to far corners/centre, settle each time
        W, H = pg.evaluate("[__game.MAP.w, __game.MAP.h]")
        spots = [(W * .5, H * .5), (W * .15, H * .12), (W * .85, H * .2), (W * .2, H * .85), (W * .8, H * .9), pg.evaluate("[__game.MAP.spawn.x, __game.MAP.spawn.y]")]
        for x, y in spots:
            pg.evaluate(f"ARK.teleport({x}, {y})")
            time.sleep(1.6)
        res["heap_mb_after_tour"] = heap()
        res["usage_after_tour_mb"], res["total_after_tour_mb"] = steady()
        res["bytes_total"] = sum(wire.values())
        res["map_bytes_total"] = sum(v for k, v in wire.items() if "/img/map" in k)
        res["bytes_by_url_top"] = sorted(((round(v / 1024), k.split("/")[-1][:50]) for k, v in wire.items()), reverse=True)[:8]
        res["n_requests"] = len(wire)
        res["boot_stats"] = pg.evaluate("window.__mapMem ? window.__mapMem() : null")
        samp.stop = True
        samp.join()
        res["peak_total_uss_mb"] = round(samp.peak_total / MB)
        res["peak_breakdown_mb"] = {k: round(v / MB) for k, v in samp.peak.items()}
        res["errors"] = errors
        res["http_4xx_5xx"] = bad
        br.close()
    print(json.dumps(res, indent=1, ensure_ascii=False))
    if a.out:
        open(a.out, "w", encoding="utf8").write(json.dumps(res, indent=1, ensure_ascii=False))


if __name__ == "__main__":
    main()
