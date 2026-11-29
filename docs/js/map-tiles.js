/* Map tiles: low-memory outdoor map (ground tiles, object atlas, packed collision, prebuilt minimap).
 *
 * The full-size map PNGs (5143 x 7091) decode to ~146 MB each, and the old boot copied them into two
 * more full-size canvases. This module lets game.js load only what is on screen:
 *   - ground: 512 px palette-PNG tiles, LRU cache, forest-floor texture baked per tile at load
 *   - objects: one small atlas (exact crops of map_objects.png), drawn from atlas coordinates
 *   - collision: 16x16 blocks, 2 bits per cell, decoded straight from docs/img/map/collide.bin
 *   - minimap: docs/img/map/mini.png (also the placeholder while a tile is still loading)
 * Built by gen/build_map_tiles.py. `?legacymap=1` (or any mismatch / missing file) keeps the old
 * full-image path in game.js. Visuals are pixel-identical: the forest bake below is the exact code
 * game.js ran over the whole image, now clipped to a region.
 */
(function () {
  'use strict';

  /* ---------- C06 forest-floor texture (deterministic, fixed seed) ---------- */
  const FLOOR = [31, 79, 36];   // #1f4f24 generator fill
  const TONES = [[22, 58, 26], [24, 64, 29], [28, 71, 32], [30, 76, 35], [33, 80, 37],
                 [35, 86, 40], [36, 83, 39], [38, 92, 42], [40, 88, 40], [42, 95, 45]];
  const SEED = 0x2D06C029 | 0;   // fixed C06 seed

  // cheap deterministic spatial hash (no PRNG stream, no call overhead)
  const draw = (x, y, salt) => {
    let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(salt, 1442695041)) | 0;
    h = Math.imul(h ^ h >>> 13, 1274126177) ^ SEED;
    return ((h ^ h >>> 16) >>> 0) / 4294967296;
  };

  function newStats() {
    return { n: 0, sR: 0, sG: 0, sB: 0, ssR: 0, ssG: 0, ssB: 0, maxD: 0, baseExact: 0, fnv: 2166136261 >>> 0,
             distinct: new Set(), touched: 0, outside: 0, canopyKept: 0, ms: 0 };
  }
  function noteStat(s, r, gg, b) {
    s.n++; s.sR += r; s.sG += gg; s.sB += b; s.ssR += r * r; s.ssG += gg * gg; s.ssB += b * b;
    s.distinct.add((r >> 2) + ':' + (gg >> 2) + ':' + (b >> 2));
    const dd = Math.abs(r - FLOOR[0]) + Math.abs(gg - FLOOR[1]) + Math.abs(b - FLOOR[2]);
    if (dd > s.maxD) s.maxD = dd;
    if (dd === 0) s.baseExact++;
    s.fnv ^= r; s.fnv = Math.imul(s.fnv, 16777619) >>> 0;
    s.fnv ^= gg; s.fnv = Math.imul(s.fnv, 16777619) >>> 0;
    s.fnv ^= b; s.fnv = Math.imul(s.fnv, 16777619) >>> 0;
  }
  function finishStats(s) {
    const n = s.n;
    return {
      seed: '0x2D06C029', floorTouched: s.touched, outsideForest: s.outside, canopyKept: s.canopyKept,
      buildMs: s.ms, sampled: n,
      floorMean: [s.sR / n, s.sG / n, s.sB / n],
      floorStdev: [Math.sqrt(s.ssR / n - (s.sR / n) ** 2), Math.sqrt(s.ssG / n - (s.sG / n) ** 2), Math.sqrt(s.ssB / n - (s.sB / n) ** 2)],
      distinctColors: s.distinct.size, baseExactShare: s.baseExact / n, cohesionMax: s.maxD, fnv: s.fnv,
    };
  }

  /* Bake moss/litter tones and dappled shade onto forest-floor pixels ONLY (canopy/trunk art is left
   * untouched). `d` is RGBA data for the map region (rx, ry, rw, rh); gw/gh is the whole map size.
   * Terrain cells map to 4x4 art-res blocks with the generator's (2,2) offset. */
  function bakeForestRegion(d, rx, ry, rw, rh, gw, gh, terrain, st) {
    const t0 = st ? performance.now() : 0;
    const tyFrom = Math.max(0, Math.floor((ry - 2) / 4)), txFrom = Math.max(0, Math.floor((rx - 2) / 4));
    for (let ty = tyFrom; ty < terrain.h; ty++) {
      const y0 = 2 + ty * 4;
      if (y0 >= gh || y0 >= ry + rh) break;
      const vh = Math.min(4, gh - y0), yFrom = Math.max(0, ry - y0), yTo = Math.min(vh, ry + rh - y0);
      for (let tx = txFrom; tx < terrain.w; tx++) {
        const x0 = 2 + tx * 4;
        if (x0 >= rx + rw) break;
        if (terrain.v[ty * terrain.w + tx] !== 220) continue;
        if (x0 >= gw) continue;
        const vw = Math.min(4, gw - x0), xFrom = Math.max(0, rx - x0), xTo = Math.min(vw, rx + rw - x0);
        const dapple = draw(tx, ty, 1);      // coarse canopy shade per block
        const dm = dapple < 0.30 ? 0.86 : dapple > 0.73 ? 1.06 : 1;
        for (let yy = yFrom; yy < yTo; yy++) for (let xx = xFrom; xx < xTo; xx++) {
          const ax = x0 + xx, ay = y0 + yy, pi = ((ay - ry) * rw + (ax - rx)) * 4;
          const r = d[pi], gg = d[pi + 1], b = d[pi + 2];
          // floor-classified pixels only: close to the flat fill, never canopy/trunk
          if (r >= 60 || gg < 50 || gg > 100 || b >= 60 || gg - r <= 15) { if (st) st.canopyKept++; continue; }
          if (draw(ax, ay, 2) >= 0.52) {
            const t0t = TONES[(draw(ax, ay, 3) * TONES.length) | 0];
            const j = ((draw(ax, ay, 4) - 0.5) * 7) | 0;
            // stay inside the floor colour box so every written pixel remains
            // floor-classified and the bake never touches canopy/trunk art
            d[pi] = Math.min(59, Math.max(0, ((t0t[0] + j) * dm) | 0));
            d[pi + 1] = Math.min(100, Math.max(50, ((t0t[1] + j) * dm) | 0));
            d[pi + 2] = Math.min(59, Math.max(20, ((t0t[2] + (j >> 1)) * dm) | 0));
          }
          if (st) { if (st.n < 900000) noteStat(st, d[pi], d[pi + 1], d[pi + 2]); st.touched++; }
        }
      }
    }
    if (st) st.ms += performance.now() - t0;
  }

  /* ---------- packed collision ---------- */
  function decodeCollide(buf) {
    const dv = new DataView(buf);
    if (dv.getUint32(0, true) !== 0x314C4243) throw new Error('collide.bin: bad magic');   // "CBL1"
    const w = dv.getUint32(4, true), h = dv.getUint32(8, true), block = dv.getUint16(12, true);
    if (block !== 16) throw new Error('collide.bin: unsupported block size ' + block);
    const bw = Math.ceil(w / block), bh = Math.ceil(h / block);
    return { packed: true, w, h, block, bw, bh, table: new Uint16Array(buf, 16, bw * bh), pool: new Uint8Array(buf, 16 + bw * bh * 2), bytes: buf.byteLength };
  }
  // 0 free, 1 low (fences, streams, hay), 2 tall (walls, trees, ponds). x,y must be inside the map.
  function solidValue(S, x, y) {
    const t = S.table[(y >> 4) * S.bw + (x >> 4)];
    if (t >= 0xFFF0) return t & 15;
    const k = ((y & 15) << 4) | (x & 15);
    return (S.pool[t * 64 + (k >> 2)] >> ((k & 3) << 1)) & 3;
  }

  /* ---------- tile ground ---------- */
  function createTileGround({ base, ver, manifest, terrain, mini, load, cap = 20 }) {
    const getMini = typeof mini === 'function' ? mini : () => mini;
    const T = manifest.tile, W = manifest.w, H = manifest.h, cols = manifest.cols, rows = manifest.rows;
    const cache = new Map(), loading = new Map(), failed = new Map();
    let frame = 0, loadedTotal = 0, bakedTotal = 0, bakeMs = 0, errors = 0;
    const scratch = document.createElement('canvas');
    scratch.width = scratch.height = T;
    const sx = scratch.getContext('2d', { willReadFrequently: true });
    const url = (tx, ty) => base + manifest.ground.replace('{x}', tx).replace('{y}', ty) + ver;
    const hasForest = (x0, y0, x1, y1) => {   // any forest terrain cell touching this region?
      const cx0 = Math.max(0, Math.floor((x0 - 2) / 4)), cx1 = Math.min(terrain.w - 1, Math.floor((x1 - 1 - 2) / 4));
      const cy0 = Math.max(0, Math.floor((y0 - 2) / 4)), cy1 = Math.min(terrain.h - 1, Math.floor((y1 - 1 - 2) / 4));
      for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) if (terrain.v[cy * terrain.w + cx] === 220) return true;
      return false;
    };

    async function buildTile(tx, ty) {
      const img = await load(url(tx, ty));
      const x0 = tx * T, y0 = ty * T, tw = Math.min(T, W - x0), th = Math.min(T, H - y0);
      const cv = document.createElement('canvas');
      cv.width = tw; cv.height = th;
      const cx = cv.getContext('2d');
      if (hasForest(x0, y0, x0 + tw, y0 + th)) {
        const t0 = performance.now();
        sx.clearRect(0, 0, T, T);
        sx.drawImage(img, 0, 0);
        const id = sx.getImageData(0, 0, tw, th);
        bakeForestRegion(id.data, x0, y0, tw, th, W, H, terrain, null);
        cx.putImageData(id, 0, 0);
        bakeMs += performance.now() - t0; bakedTotal++;
      } else cx.drawImage(img, 0, 0);
      img.src = '';   // drop the decoded PNG now; the canvas holds the pixels
      return cv;
    }
    function request(tx, ty) {
      const key = ty * cols + tx;
      if (tx < 0 || ty < 0 || tx >= cols || ty >= rows) return null;
      if (cache.has(key)) return Promise.resolve(cache.get(key));
      if (loading.has(key)) return loading.get(key);
      if (failed.has(key) && performance.now() - failed.get(key) < 3000) return null;
      const p = buildTile(tx, ty).then(cv => {
        loading.delete(key); failed.delete(key);
        const e = { cv, last: frame, tx, ty };
        cache.set(key, e); loadedTotal++;
        evict();
        return e;
      }, err => { loading.delete(key); failed.set(key, performance.now()); errors++; console.error('map tile failed', tx, ty, err); return null; });
      loading.set(key, p);
      return p;
    }
    function evict() {
      if (cache.size <= cap) return;
      const old = [...cache.entries()].filter(([, e]) => e.last < frame - 2).sort((a, b) => a[1].last - b[1].last);
      for (const [key, e] of old) { if (cache.size <= cap) break; e.cv.width = 0; cache.delete(key); }
    }
    // The visible rect is first assembled 1:1 (integer art pixels) in `win`, then scaled to the screen in ONE
    // drawImage, exactly like the old single-image draw. Drawing each tile scaled on its own would round
    // differently at tile seams for fractional zoom (most window sizes) and cost pixel-identity.
    const PAD = 2;
    const win = document.createElement('canvas');
    const wx = win.getContext('2d');
    wx.imageSmoothingEnabled = false;
    function placeholder(ax0, ay0, ax1, ay1, dx, dy) {   // tile still loading: blurry minimap stand-in
      const mini = getMini();
      if (mini && mini.width) {
        const k = mini.width / W;
        wx.imageSmoothingEnabled = true;
        wx.drawImage(mini, ax0 * k, ay0 * k, (ax1 - ax0) * k, (ay1 - ay0) * k, dx, dy, ax1 - ax0, ay1 - ay0);
        wx.imageSmoothingEnabled = false;
      } else { wx.fillStyle = '#2f5a2b'; wx.fillRect(dx, dy, ax1 - ax0, ay1 - ay0); }
    }

    return {
      kind: 'tiles',
      // Draws the visible world rect (sx0, sy0, sw, sh) exactly where ctx.drawImage(GROUND, ...) used to.
      // (fx, fy) is the player: only tiles near the player are requested. While the camera glides across the
      // map after a teleport, tiles on the way show the minimap placeholder instead of being downloaded.
      draw(ctx, sx0, sy0, sw, sh, ox, oy, zoom, fx, fy) {
        frame++;
        const near = (tx, ty) => fx === undefined || (Math.abs((tx + .5) * T - fx) < 1.5 * T && Math.abs((ty + .5) * T - fy) < 1.5 * T);
        // The window carries PAD real map pixels around the visible rect: a fractional destination edge may
        // blend with the neighbouring source texel, and the old single-image draw saw the real map pixel there.
        const wx0 = Math.max(0, sx0 - PAD), wy0 = Math.max(0, sy0 - PAD), wx1 = Math.min(W, sx0 + sw + PAD), wy1 = Math.min(H, sy0 + sh + PAD);
        const ww = wx1 - wx0, wh = wy1 - wy0;
        if (win.width < ww) win.width = ww;       // grow-only; resizing resets context state
        if (win.height < wh) win.height = wh;
        wx.imageSmoothingEnabled = false;
        wx.clearRect(0, 0, win.width, win.height);   // outside the map stays transparent, as with the full image
        const tx0 = Math.floor(wx0 / T), tx1 = Math.floor((wx1 - 1) / T), ty0 = Math.floor(wy0 / T), ty1 = Math.floor((wy1 - 1) / T);
        for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
          const e = cache.get(ty * cols + tx);
          const ax0 = Math.max(wx0, tx * T), ay0 = Math.max(wy0, ty * T), ax1 = Math.min(wx1, (tx + 1) * T), ay1 = Math.min(wy1, (ty + 1) * T);
          if (e) { e.last = frame; wx.drawImage(e.cv, ax0 - tx * T, ay0 - ty * T, ax1 - ax0, ay1 - ay0, ax0 - wx0, ay0 - wy0, ax1 - ax0, ay1 - ay0); }
          else { if (near(tx, ty)) request(tx, ty); placeholder(ax0, ay0, ax1, ay1, ax0 - wx0, ay0 - wy0); }
        }
        ctx.drawImage(win, sx0 - wx0, sy0 - wy0, sw, sh, ox + sx0 * zoom, oy + sy0 * zoom, sw * zoom, sh * zoom);
        // keep the 3x3 tiles around the player warm (prefetch while walking, protect from eviction)
        const ptx = fx === undefined ? Math.floor((sx0 + sw / 2) / T) : Math.floor(fx / T), pty = fy === undefined ? Math.floor((sy0 + sh / 2) / T) : Math.floor(fy / T);
        for (let ty = pty - 1; ty <= pty + 1; ty++) for (let tx = ptx - 1; tx <= ptx + 1; tx++) {
          if (tx < 0 || ty < 0 || tx >= cols || ty >= rows) continue;
          const e = cache.get(ty * cols + tx);
          if (e) e.last = frame;
          else if (loading.size < 6) request(tx, ty);
        }
      },
      // Resolves when the tiles under a ~680 x 440 view centred on (x, y) are ready; also warms the 3x3 around it.
      prefetch(x, y) {
        const need = [], tx = Math.floor(x / T), ty = Math.floor(y / T);
        for (let j = ty - 1; j <= ty + 1; j++) for (let i = tx - 1; i <= tx + 1; i++) {
          if (i < 0 || j < 0 || i >= cols || j >= rows) continue;
          const p = request(i, j);
          const intersects = (i + 1) * T > x - 340 && i * T < x + 340 && (j + 1) * T > y - 220 && j * T < y + 220;
          if (p && intersects) need.push(p);
        }
        return Promise.all(need);
      },
      // Resolves when every tile under the world rect is ready (tests, scripted capture).
      prefetchRect(x, y, w, h) {
        const ps = [];
        for (let ty = Math.floor(y / T); ty <= Math.floor((y + h - 1) / T); ty++) for (let tx = Math.floor(x / T); tx <= Math.floor((x + w - 1) / T); tx++) { const p = request(tx, ty); if (p) ps.push(p); }
        return Promise.all(ps);
      },
      ready(x, y, w, h) {   // all tiles under the world rect are cached right now
        for (let ty = Math.floor(y / T); ty <= Math.floor((y + h - 1) / T); ty++) for (let tx = Math.floor(x / T); tx <= Math.floor((x + w - 1) / T); tx++) if (!cache.has(ty * cols + tx)) return false;
        return true;
      },
      // Whole-map forest texture statistics (what game.js used to compute while baking the full image).
      // Walks every tile once without keeping it; ~15 MB of tile downloads, meant for tests/diagnostics.
      async fullStats() {
        const st = newStats();
        for (let ty = 0; ty < rows; ty++) for (let tx = 0; tx < cols; tx++) {
          const x0 = tx * T, y0 = ty * T, tw = Math.min(T, W - x0), th = Math.min(T, H - y0);
          if (!hasForest(x0, y0, x0 + tw, y0 + th)) continue;
          const img = await load(url(tx, ty));
          sx.clearRect(0, 0, T, T);
          sx.drawImage(img, 0, 0);
          const id = sx.getImageData(0, 0, tw, th);
          bakeForestRegion(id.data, x0, y0, tw, th, W, H, terrain, st);
        }
        return finishStats(st);
      },
      info() {
        let px = 0;
        for (const e of cache.values()) px += e.cv.width * e.cv.height;
        return { mode: 'tiles', cached: cache.size, loading: loading.size, cap, loadedTotal, bakedTotal, bakeMs: Math.round(bakeMs), errors,
                 cachedBytes: px * 4, tile: T, cols, rows };
      },
      pending: () => loading.size,
      tile: (tx, ty) => request(tx, ty).then(e => e && e.cv),   // tests: the baked tile canvas (may be evicted later)
    };
  }

  /* ---------- opening the tile set ---------- */
  // Returns null (=> caller uses the full-image path) when disabled, missing or out of date.
  async function open({ params, MAP, load, base = 'img/map/' }) {
    if (params.has('legacymap')) return null;
    try {
      const res = await fetch(base + 'manifest.json', { cache: 'no-cache' });
      if (!res.ok) throw new Error('manifest ' + res.status);
      const mf = await res.json();
      const rects = mf.objects && mf.objects.rects;
      if (mf.version !== 1 || mf.w !== MAP.w || mf.h !== MAP.h || !Array.isArray(rects) || rects.length !== MAP.objects.length) throw new Error('tile set does not match map.json');
      for (let i = 0; i < rects.length; i++) {
        const o = MAP.objects[i], r = rects[i];
        if (o.x !== r[0] || o.y !== r[1] || o.w !== r[2] || o.h !== r[3]) throw new Error('object ' + i + ' differs; rebuild with gen/build_map_tiles.py');
      }
      const ver = '?v=' + Object.values(mf.sources).map(h => h.slice(0, 6)).join('');
      return {
        manifest: mf,
        async loadAssets() {
          const [atlas, collideBuf, mini] = await Promise.all([
            load(base + mf.objects.file + ver),
            fetch(base + mf.collide.file + ver).then(r => { if (!r.ok) throw new Error('collide ' + r.status); return r.arrayBuffer(); }),
            load(base + mf.mini.file + ver),
          ]);
          const solid = decodeCollide(collideBuf);
          if (solid.w !== MAP.w || solid.h !== MAP.h) throw new Error('collide.bin size mismatch');
          // atlas source position per object (WeakMap: map.json objects stay untouched)
          const src = new WeakMap();
          MAP.objects.forEach((o, i) => src.set(o, [rects[i][4], rects[i][5]]));
          return { atlas, solid, mini, objSrc: src };
        },
        createGround: (terrain, mini) => createTileGround({ base, ver, manifest: mf, terrain, mini, load }),
      };
    } catch (e) {
      console.warn('Map tiles unavailable, loading full map images:', e && e.message || e);
      return null;
    }
  }

  window.MapTiles = { open, bakeForestRegion, newStats, finishStats, decodeCollide, solidValue };
})();
