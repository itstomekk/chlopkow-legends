"""Map tiles must be pixel-identical to the full-size map images and must not download them.

Checks (all against the ORIGINAL full-image path, re-implemented verbatim below as the reference):
  * docs/img/map/manifest.json is fresh (source hashes, object rects == docs/map.json)
  * every ground tile == the full ground image baked with the original runtime forest-floor code
  * packed collision == v>200 ? 2 : v>64 ? 1 : 0 over every pixel of map_collide.png
  * every object's atlas crop == its crop of map_objects.png
  * minimap == the minimap the old boot drew from the full images
  * ground.draw() == drawImage(full baked ground) at fractional zoom across tile seams
  * normal boot never requests the three full-size PNGs; ?legacymap=1 and a missing manifest
    both still boot through the old path

Run:  ARK_URL=http://127.0.0.1:PORT/index.html python test/isolated_browser_runner.py test/map_tiles_test.py
"""
import hashlib
import json
import os
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
URL = os.environ.get("ARK_URL", "http://127.0.0.1:8765/index.html")
fails = []


def check(ok, msg):
    print(("PASS " if ok else "FAIL ") + msg, flush=True)
    if not ok:
        fails.append(msg)


# ---- static: shipped tile set matches the shipped source images / map.json ----
mf = json.loads((ROOT / "docs/img/map/manifest.json").read_text(encoding="utf-8"))
mp = json.loads((ROOT / "docs/map.json").read_text(encoding="utf-8"))
for name, digest in mf["sources"].items():
    check(hashlib.sha256((ROOT / "docs/img" / name).read_bytes()).hexdigest() == digest,
          f"{name} unchanged since gen/build_map_tiles.py ran (else rebuild the tiles)")
check([[o["x"], o["y"], o["w"], o["h"]] for o in mp["objects"]] == [r[:4] for r in mf["objects"]["rects"]],
      "manifest object rects == docs/map.json objects")
check((mf["w"], mf["h"]) == (mp["w"], mp["h"]), "manifest size == map.json size")

# Reference: the pre-tiles runtime code (docs/js/game.js before map-tiles.js), verbatim.
REFERENCE_JS = r"""
async ({ gUrl, oUrl, cUrl, tUrl }) => {
  const load = s => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error(s)); i.src = s; });
  const [g, o, c, terrainImg] = await Promise.all([load(gUrl), load(oUrl), load(cUrl), load(tUrl)]);
  const t = document.createElement('canvas'); t.width = terrainImg.width; t.height = terrainImg.height;
  const tx2 = t.getContext('2d', { willReadFrequently: true }); tx2.drawImage(terrainImg, 0, 0);
  const px = tx2.getImageData(0, 0, terrainImg.width, terrainImg.height).data;
  const TERRAIN = { w: terrainImg.width, h: terrainImg.height, v: new Uint8Array(terrainImg.width * terrainImg.height) };
  for (let i = 0; i < TERRAIN.v.length; i++) TERRAIN.v[i] = px[i * 4];
  const FLOOR = [31, 79, 36];
  const TONES = [[22, 58, 26], [24, 64, 29], [28, 71, 32], [30, 76, 35], [33, 80, 37],
                 [35, 86, 40], [36, 83, 39], [38, 92, 42], [40, 88, 40], [42, 95, 45]];
  const SEED = 0x2D06C029 | 0;
  const gw = g.width, gh = g.height;
  const gc = document.createElement('canvas'); gc.width = gw; gc.height = gh;
  const gx = gc.getContext('2d'); gx.drawImage(g, 0, 0);
  const img = gx.getImageData(0, 0, gw, gh), d = img.data;
  const draw = (x, y, salt) => {
    let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(salt, 1442695041)) | 0;
    h = Math.imul(h ^ h >>> 13, 1274126177) ^ SEED;
    return ((h ^ h >>> 16) >>> 0) / 4294967296;
  };
  for (let ty = 0; ty < TERRAIN.h; ty++) {
    const y0 = 2 + ty * 4;
    if (y0 >= gh) break;
    for (let tx = 0; tx < TERRAIN.w; tx++) {
      if (TERRAIN.v[ty * TERRAIN.w + tx] !== 220) continue;
      const x0 = 2 + tx * 4;
      if (x0 >= gw) continue;
      const vw = Math.min(4, gw - x0), vh = Math.min(4, gh - y0);
      const dapple = draw(tx, ty, 1);
      const dm = dapple < 0.30 ? 0.86 : dapple > 0.73 ? 1.06 : 1;
      for (let yy = 0; yy < vh; yy++) for (let xx = 0; xx < vw; xx++) {
        const ax = x0 + xx, ay = y0 + yy, pi = (ay * gw + ax) * 4;
        const r = d[pi], gg = d[pi + 1], b = d[pi + 2];
        if (r >= 60 || gg < 50 || gg > 100 || b >= 60 || gg - r <= 15) continue;
        if (draw(ax, ay, 2) >= 0.52) {
          const t0 = TONES[(draw(ax, ay, 3) * TONES.length) | 0];
          const j = ((draw(ax, ay, 4) - 0.5) * 7) | 0;
          d[pi] = Math.min(59, Math.max(0, ((t0[0] + j) * dm) | 0));
          d[pi + 1] = Math.min(100, Math.max(50, ((t0[1] + j) * dm) | 0));
          d[pi + 2] = Math.min(59, Math.max(20, ((t0[2] + (j >> 1)) * dm) | 0));
        }
      }
    }
  }
  gx.putImageData(img, 0, 0);
  const T = window.__mapTiles, out = {};

  // 1. ground tiles
  const TS = 512, cols = Math.ceil(gw / TS), rows = Math.ceil(gh / TS);
  let badTiles = [], tiles = 0, forestTiles = 0;
  for (let ty = 0; ty < rows; ty++) for (let tx = 0; tx < cols; tx++) {
    const cv = await T.ground.tile(tx, ty);
    const x0 = tx * TS, y0 = ty * TS, tw = Math.min(TS, gw - x0), th = Math.min(TS, gh - y0);
    const a = cv.getContext('2d').getImageData(0, 0, tw, th).data, b = gx.getImageData(x0, y0, tw, th).data;
    let diff = 0;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) diff++;
    tiles++;
    if (diff) badTiles.push([tx, ty, diff]);
  }
  out.tiles = tiles; out.badTiles = badTiles;

  // 2. collision
  const cc = document.createElement('canvas'); cc.width = c.width; cc.height = c.height;
  const cx = cc.getContext('2d', { willReadFrequently: true }); cx.drawImage(c, 0, 0);
  const cd = cx.getImageData(0, 0, c.width, c.height).data;
  let solidBad = 0, firstBad = null;
  const S = T.solid, W = c.width, H = c.height;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const v = cd[(y * W + x) * 4], want = v > 200 ? 2 : v > 64 ? 1 : 0;
    if (MapTiles.solidValue(S, x, y) !== want) { solidBad++; if (!firstBad) firstBad = [x, y, want]; }
  }
  out.solidBad = solidBad; out.solidFirstBad = firstBad; out.solidCells = W * H;

  // 3. objects
  const oc = document.createElement('canvas'); oc.width = o.width; oc.height = o.height;
  const ox = oc.getContext('2d', { willReadFrequently: true }); ox.drawImage(o, 0, 0);
  const ac = document.createElement('canvas'); ac.width = T.atlas.width; ac.height = T.atlas.height;
  const ax = ac.getContext('2d', { willReadFrequently: true }); ax.drawImage(T.atlas, 0, 0);
  const MAP = window.__game.MAP;
  let objBad = [];
  MAP.objects.forEach((ob, i) => {
    const src = T.objSrc(ob);
    const a = ax.getImageData(src[0], src[1], ob.w, ob.h).data, b = ox.getImageData(ob.x, ob.y, ob.w, ob.h).data;
    for (let k = 0; k < a.length; k++) if (a[k] !== b[k]) { objBad.push(i); break; }
  });
  out.objects = MAP.objects.length; out.objBad = objBad.slice(0, 10); out.objBadN = objBad.length;

  // 4. minimap
  const mc = document.createElement('canvas'); mc.width = 400; mc.height = Math.round(400 * MAP.h / MAP.w);
  const mx = mc.getContext('2d', { willReadFrequently: true }); mx.drawImage(g, 0, 0, mc.width, mc.height); mx.drawImage(o, 0, 0, mc.width, mc.height);
  const m2 = document.createElement('canvas'); m2.width = T.mini.width; m2.height = T.mini.height;
  const m2x = m2.getContext('2d', { willReadFrequently: true }); m2x.drawImage(T.mini, 0, 0);
  const ma = mx.getImageData(0, 0, mc.width, mc.height).data, mb = m2x.getImageData(0, 0, m2.width, m2.height).data;
  let miniBad = ma.length === mb.length ? 0 : -1;
  if (miniBad === 0) for (let i = 0; i < ma.length; i++) if (ma[i] !== mb[i]) miniBad++;
  out.miniBad = miniBad; out.miniSize = [mc.width, mc.height, m2.width, m2.height];

  // 5. composite draw at fractional zoom, across tile seams (forest, village, map corners)
  const spots = [[512 * 3, 512 * 4], [2300, 2900], [5143 - 300, 7091 - 200], [100, 100], [2560, 3584], [1500, 6100]];
  const dbad = [];
  for (const zoom of [3, 2, 2.37, 1.6]) for (const [sx, sy] of spots) {
    const Wv = 1280, Hv = 720;
    const sx0 = Math.max(0, Math.min(gw - 10, sx)), sy0 = Math.max(0, Math.min(gh - 10, sy));
    const sw = Math.max(1, Math.min(gw - sx0, Math.ceil(Wv / zoom) + 2)), sh = Math.max(1, Math.min(gh - sy0, Math.ceil(Hv / zoom) + 2));
    const ox0 = Math.round(Wv / 2 - (sx0 + sw / 2) * zoom), oy0 = Math.round(Hv / 2 - (sy0 + sh / 2) * zoom);
    // the live render loop keeps running: it evicts tiles it is not looking at, so retry until all are cached together
    for (let k = 0; k < 20 && !T.ground.ready(sx0, sy0, sw, sh); k++) await T.ground.prefetchRect(sx0, sy0, sw, sh);
    if (!T.ground.ready(sx0, sy0, sw, sh)) { dbad.push([zoom, sx, sy, 'tiles never ready together']); continue; }
    const a = document.createElement('canvas'), b = document.createElement('canvas');
    a.width = b.width = Wv; b.height = a.height = Hv;
    const A = a.getContext('2d', { willReadFrequently: true }), B = b.getContext('2d', { willReadFrequently: true });
    A.imageSmoothingEnabled = B.imageSmoothingEnabled = false;
    T.ground.draw(A, sx0, sy0, sw, sh, ox0, oy0, zoom);
    B.drawImage(gc, sx0, sy0, sw, sh, ox0 + sx0 * zoom, oy0 + sy0 * zoom, sw * zoom, sh * zoom);
    const da = A.getImageData(0, 0, Wv, Hv).data, db = B.getImageData(0, 0, Wv, Hv).data;
    // A differing pixel is only tolerated when it is a one-source-texel nearest-neighbour tie flip: it equals
    // the reference pixel directly above/below/left/right (the sampler rounds exact .5 positions by float noise
    // that depends on the source image origin). Integer zoom has no such ties and must match exactly.
    const same = (i, j) => da[i] === db[j] && da[i + 1] === db[j + 1] && da[i + 2] === db[j + 2] && da[i + 3] === db[j + 3];
    let n = 0, unexplained = 0;
    for (let y = 0; y < Hv; y++) for (let x = 0; x < Wv; x++) {
      const i = (y * Wv + x) * 4;
      if (same(i, i)) continue;
      n++;
      if (!((x > 0 && same(i, i - 4)) || (x < Wv - 1 && same(i, i + 4)) || (y > 0 && same(i, i - Wv * 4)) || (y < Hv - 1 && same(i, i + Wv * 4)))) unexplained++;
    }
    if (unexplained || (Number.isInteger(zoom) && n)) dbad.push([zoom, sx, sy, n, unexplained]);
    else if (n) out.tieFlips = (out.tieFlips || 0) + n;
  }
  out.drawBad = dbad; out.drawCases = 4 * spots.length;
  return out;
}
"""


def enter_play(pg):
    pg.goto(URL)
    pg.wait_for_function("window.__game && window.__worldLife", timeout=60000)
    pg.evaluate("localStorage.clear()")
    pg.reload(wait_until="load")
    pg.wait_for_function("window.__game && window.__worldLife", timeout=60000)
    pg.keyboard.press("KeyN")
    pg.locator("#player-name-input").fill("Tiles")
    pg.locator("#player-name-submit").click()
    pg.wait_for_function("__game.scene === 'play'", timeout=30000)


FULL = ("map_ground.png", "map_objects.png", "map_collide.png")
base = URL.rsplit("/", 1)[0] + "/"

with sync_playwright() as p:
    br = p.chromium.launch()

    # ---- normal boot: tiles, no full-size PNG downloads ----
    pg = br.new_page(viewport={"width": 1280, "height": 720})
    errors, requested = [], []
    pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    pg.on("request", lambda r: requested.append(r.url))
    enter_play(pg)
    check(pg.evaluate("window.__mapMem().mode") == "tiles", "normal boot uses the tile set")
    check(not [u for u in requested if any(f in u for f in FULL)], "normal boot downloads none of map_ground/objects/collide.png")
    res = pg.evaluate(REFERENCE_JS, {"gUrl": base + "img/map_ground.png", "oUrl": base + "img/map_objects.png",
                                      "cUrl": base + "img/map_collide.png", "tUrl": base + "img/map_terrain.png"})
    check(res["tiles"] == mf["cols"] * mf["rows"] and not res["badTiles"],
          f"all {res['tiles']} ground tiles identical to the baked full image (bad: {res['badTiles'][:5]})")
    check(res["solidBad"] == 0, f"packed collision identical on {res['solidCells']:,} cells (bad {res['solidBad']}, first {res['solidFirstBad']})")
    check(res["objBadN"] == 0, f"all {res['objects']} object atlas crops identical (bad {res['objBadN']}: {res['objBad']})")
    check(res["miniBad"] == 0, f"minimap identical to the old boot-time minimap ({res['miniSize']}, differing bytes {res['miniBad']})")
    check(not res["drawBad"], f"ground.draw == drawImage on {res['drawCases']} frames (exact at integer zoom; fractional zoom only sampler tie flips: {res.get('tieFlips', 0)} px of {res['drawCases'] * 1280 * 720:,}) (bad {res['drawBad']})")

    # gameplay still collides: spawn is free, a wall pixel from the collide PNG blocks
    check(pg.evaluate("ARK.blocked(__game.MAP.spawn.x, __game.MAP.spawn.y)") is False, "spawn is not blocked")
    import numpy as np
    from PIL import Image
    Image.MAX_IMAGE_PIXELS = None
    c = np.array(Image.open(ROOT / "docs/img/map_collide.png").convert("L"))
    ys, xs = np.where(c[200:-200, 200:-200] == 255)
    wx, wy = int(xs[len(xs) // 2]) + 200, int(ys[len(ys) // 2]) + 200
    check(pg.evaluate(f"ARK.blocked({wx}, {wy})") is True, f"tall-solid pixel ({wx},{wy}) from map_collide.png blocks")

    # cache stays bounded after a long tour
    W, H = pg.evaluate("[__game.MAP.w, __game.MAP.h]")
    for fx, fy in [(.5, .5), (.15, .12), (.85, .2), (.2, .85), (.8, .9)]:
        pg.evaluate(f"ARK.teleport({W * fx}, {H * fy})")
        pg.wait_for_function("__mapMem().loading === 0", timeout=20000)
        pg.wait_for_timeout(1200)
    info = pg.evaluate("__mapMem()")
    check(info["cached"] <= 20 and info["errors"] == 0, f"tile cache bounded after a map tour: {info}")
    check(not errors, f"no page errors ({errors[:3]})")
    pg.close()

    # ---- legacy switch + broken tile set both boot through the old path ----
    pg = br.new_page(viewport={"width": 1280, "height": 720})
    requested.clear()
    pg.on("request", lambda r: requested.append(r.url))
    old = URL
    URL = old + ("&" if "?" in old else "?") + "legacymap=1"
    enter_play(pg)
    URL = old
    check(pg.evaluate("window.__mapMem().mode") == "legacy" and pg.evaluate("window.__mapTiles") is None, "?legacymap=1 boots the full-image path")
    check(any("map_ground.png" in u for u in requested), "legacy path downloads map_ground.png")
    pg.close()

    pg = br.new_page(viewport={"width": 1280, "height": 720})
    pg.route("**/img/map/manifest.json*", lambda r: r.fulfill(status=404, body="nope"))
    enter_play(pg)
    check(pg.evaluate("window.__mapMem().mode") == "legacy", "missing manifest falls back to the full-image path")
    pg.close()
    br.close()

if fails:
    print(f"map tiles FAILED: {len(fails)} check(s)")
    raise SystemExit(1)
print("map tiles OK")
