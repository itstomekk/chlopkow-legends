"""Build the memory-friendly map assets from the four full-size map PNGs.

    python gen/build_map_tiles.py            # (re)build docs/img/map/*
    python gen/build_map_tiles.py --no-mini  # skip the browser-rendered minimap (keeps the old one)

Why: the game used to decode map_ground.png (15 MB) and map_objects.png (1.3 MB) at full size
(5143 x 7091 x 4 B = 146 MB each), copy the ground into a second full-size canvas for the
forest-floor bake, and expand map_collide.png into a 36 MB byte-per-pixel array. This script
produces the pieces the runtime now loads instead (docs/js/game.js, "map tiles"):

  docs/img/map/g_<tx>_<ty>.png  512x512 palette-PNG tiles of map_ground.png (lossless, exact)
  docs/img/map/objects.png      atlas holding exactly the pixels each map.json object draws
                                (crop of map_objects.png at o.x,o.y,o.w,o.h, 1 px gutter)
  docs/img/map/collide.bin      collision as 16x16 blocks: uniform blocks cost 2 bytes, mixed
                                blocks 64 bytes (2 bits/px, value 0 free / 1 low / 2 tall)
  docs/img/map/mini.png         400 px minimap (what the runtime used to draw each boot)
  docs/img/map/manifest.json    sizes, object source rects, source hashes

map_ground.png / map_objects.png / map_collide.png / map_terrain.png stay in docs/img as the
source of truth (generators, editor and tests read them); the game no longer downloads them.
Re-run this script after every osm/render_map.py run; test/map_tiles_test.py fails if the
shipped assets are stale. Forest-floor texture is NOT baked here: it is still applied at
runtime per tile by the same code as before (docs/js/game.js bakeForestRegion).
"""
import argparse
import base64
import hashlib
import json
import struct
import sys
from pathlib import Path

import numpy as np
from PIL import Image

Image.MAX_IMAGE_PIXELS = None
ROOT = Path(__file__).resolve().parents[1]
IMG = ROOT / "docs" / "img"
OUT = IMG / "map"
TILE = 512
BLOCK = 16
GUTTER = 1
ATLAS_W = 2048


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def build_ground(manifest):
    im = Image.open(IMG / "map_ground.png")
    assert im.mode == "P", im.mode
    arr = np.array(im)
    pal = im.getpalette()
    h, w = arr.shape
    cols, rows = -(-w // TILE), -(-h // TILE)
    total = 0
    for ty in range(rows):
        for tx in range(cols):
            tile = Image.fromarray(np.ascontiguousarray(arr[ty * TILE:(ty + 1) * TILE, tx * TILE:(tx + 1) * TILE]), "P")
            tile.putpalette(pal)
            f = OUT / f"g_{tx}_{ty}.png"
            tile.save(f, optimize=True)
            total += f.stat().st_size
    manifest.update(tile=TILE, cols=cols, rows=rows, ground="g_{x}_{y}.png", groundBytes=total)
    print(f"ground: {cols}x{rows} tiles, {total / 1e6:.1f} MB total")
    return w, h


def build_atlas(manifest, objects):
    src = Image.open(IMG / "map_objects.png").convert("RGBA")
    sw, sh = src.size
    full = np.array(src)
    order = sorted(range(len(objects)), key=lambda i: (-objects[i]["h"], -objects[i]["w"], i))
    pos = {}
    x = y = shelf = 0
    for i in order:
        o = objects[i]
        w, h = int(o["w"]), int(o["h"])
        if x + w + GUTTER > ATLAS_W:
            x, y, shelf = 0, y + shelf + GUTTER, 0
        pos[i] = (x, y)
        x += w + GUTTER
        shelf = max(shelf, h)
    ah = y + shelf + GUTTER
    atlas = np.zeros((ah, ATLAS_W, 4), np.uint8)
    for i, (ax, ay) in pos.items():
        o = objects[i]
        ox, oy, w, h = int(o["x"]), int(o["y"]), int(o["w"]), int(o["h"])
        # out-of-image part of a crop is transparent, exactly like drawImage clipping
        x0, y0, x1, y1 = max(0, ox), max(0, oy), min(sw, ox + w), min(sh, oy + h)
        if x1 > x0 and y1 > y0:
            atlas[ay + (y0 - oy):ay + (y1 - oy), ax + (x0 - ox):ax + (x1 - ox)] = full[y0:y1, x0:x1]
    f = OUT / "objects.png"
    Image.fromarray(atlas, "RGBA").save(f, optimize=True)
    manifest["objects"] = {"file": "objects.png", "w": ATLAS_W, "h": ah,
                           # [x, y, w, h, atlasX, atlasY] per map.json object, same order
                           "rects": [[int(o["x"]), int(o["y"]), int(o["w"]), int(o["h"]), pos[i][0], pos[i][1]] for i, o in enumerate(objects)]}
    print(f"objects atlas: {ATLAS_W}x{ah}, {f.stat().st_size / 1e6:.2f} MB, {len(objects)} sprites")


def build_collide(manifest):
    c = np.array(Image.open(IMG / "map_collide.png").convert("L"))
    v = np.where(c > 200, 2, np.where(c > 64, 1, 0)).astype(np.uint8)   # same thresholds game.js used
    h, w = v.shape
    bw, bh = -(-w // BLOCK), -(-h // BLOCK)
    pad = np.zeros((bh * BLOCK, bw * BLOCK), np.uint8)
    pad[:h, :w] = v
    blk = pad.reshape(bh, BLOCK, bw, BLOCK).transpose(0, 2, 1, 3).reshape(bh * bw, BLOCK * BLOCK)
    uniform = blk.min(1) == blk.max(1)
    table = np.zeros(bh * bw, np.uint16)
    pool = []
    for i in range(bh * bw):
        if uniform[i]:
            table[i] = 0xFFF0 | int(blk[i, 0])
        else:
            assert len(pool) < 0xFFF0
            table[i] = len(pool)
            cells = blk[i].reshape(-1, 4).astype(np.uint8)          # 4 cells per byte, cell k at bits (k&3)*2
            pool.append((cells[:, 0] | cells[:, 1] << 2 | cells[:, 2] << 4 | cells[:, 3] << 6).astype(np.uint8))
    pooled = np.concatenate(pool) if pool else np.zeros(0, np.uint8)
    f = OUT / "collide.bin"
    with open(f, "wb") as fh:
        fh.write(b"CBL1" + struct.pack("<IIHH", w, h, BLOCK, 0))
        fh.write(table.astype("<u2").tobytes())
        fh.write(pooled.tobytes())
    manifest["collide"] = {"file": "collide.bin", "block": BLOCK, "bw": bw, "bh": bh, "pool": len(pool)}
    print(f"collide.bin: {f.stat().st_size / 1e3:.0f} KB ({len(pool)} mixed blocks of {bh * bw})")


MINI_JS = """async ([gUrl, oUrl, w, h]) => {
  const load = s => new Promise((r, j) => { const i = new Image(); i.onload = () => r(i); i.onerror = () => j(new Error(s)); i.src = s; });
  const [g, o] = await Promise.all([load(gUrl), load(oUrl)]);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d'); x.drawImage(g, 0, 0, w, h); x.drawImage(o, 0, 0, w, h);
  return c.toDataURL('image/png');
}"""


def build_mini(manifest, w, h, use_browser=True):
    mw = 400
    mh = round(mw * h / w)
    f = OUT / "mini.png"
    done = False
    if use_browser:
        try:   # render exactly what game.js used to draw at boot, with the browser's own downscaler
            from playwright.sync_api import sync_playwright
            with sync_playwright() as p:
                br = p.chromium.launch()
                pg = br.new_page()
                pg.route("http://mini.local/**", lambda r: r.fulfill(path=str(IMG / Path(r.request.url).name)))
                pg.goto("http://mini.local/map_ground.png")   # same-origin page for the loader
                url = pg.evaluate(MINI_JS, ["http://mini.local/map_ground.png", "http://mini.local/map_objects.png", mw, mh])
                br.close()
            f.write_bytes(base64.b64decode(url.split(",", 1)[1]))
            done = True
        except Exception as e:   # noqa: BLE001
            print("browser minimap failed, using PIL:", e)
    if not done:
        g = Image.open(IMG / "map_ground.png").convert("RGBA").resize((mw, mh), Image.BILINEAR, reducing_gap=None)
        o = Image.open(IMG / "map_objects.png").convert("RGBA").resize((mw, mh), Image.BILINEAR)
        g.alpha_composite(o)
        g.convert("RGB").save(f, optimize=True)
    manifest["mini"] = {"file": "mini.png", "w": mw, "h": mh}
    print(f"mini.png: {mw}x{mh}, {f.stat().st_size / 1e3:.0f} KB ({'browser' if done else 'PIL'})")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--no-mini", action="store_true")
    ap.add_argument("--pil-mini", action="store_true")
    a = ap.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)
    mp = json.load(open(ROOT / "docs" / "map.json", encoding="utf-8"))
    manifest = {"version": 1, "w": mp["w"], "h": mp["h"]}
    w, h = build_ground(manifest)
    assert (w, h) == (mp["w"], mp["h"]), "map.json size differs from map_ground.png"
    build_atlas(manifest, mp["objects"])
    build_collide(manifest)
    if a.no_mini and (OUT / "mini.png").exists():
        manifest["mini"] = {"file": "mini.png", "w": 400, "h": round(400 * h / w)}
    else:
        build_mini(manifest, w, h, use_browser=not a.pil_mini)
    manifest["sources"] = {n: sha(IMG / n) for n in ("map_ground.png", "map_objects.png", "map_collide.png")}
    (OUT / "manifest.json").write_text(json.dumps(manifest, separators=(",", ":")), encoding="utf-8")
    total = sum(p.stat().st_size for p in OUT.iterdir())
    print(f"done: {len(list(OUT.iterdir()))} files, {total / 1e6:.1f} MB in {OUT}")


if __name__ == "__main__":
    sys.exit(main())
