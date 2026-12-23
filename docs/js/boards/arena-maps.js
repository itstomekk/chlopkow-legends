/* ARENA MAPS — side-view arenas of the village for ZADYMA (fixed, hand-made) and KRETOWISKO (soil generated from a seed).
   DOM-free: build(id, art, seed) returns { w, h, mat, scenery, spawns, items, bases, teamSpawns, name }.
   `art` is docs/img/arena/arena.json: building sizes and roof profiles, so every roof you see is a platform you can stand on.
   Buildings are walk-in scenery (you pass in front of them); only roofs, lofts and branches hold you, and those are one-way. */
'use strict';
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api; else root.ARENA_MAPS = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const DIRT = 1, ROCK = 2, PLAT = 4;
  const rng = seed => { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), a | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
  const LIST = [
    { id: 'kosciol', mode: 'zadyma', near: 1, pl: 'KOŚCIÓŁ I CMENTARZ', en: 'CHURCH AND CEMETERY' },
    { id: 'sklep', mode: 'zadyma', pl: 'SKLEP I MELIORANKA', en: 'SHOP AND THE DITCH' },
    { id: 'stodola', mode: 'zadyma', pl: 'STODOŁY I SILOSY', en: 'BARNS AND SILOS' },
    { id: 'krypta', mode: 'krety', near: 1, pl: 'POD KOŚCIOŁEM', en: 'UNDER THE CHURCH' },
    { id: 'piwnica', mode: 'krety', pl: 'POD SKLEPEM', en: 'UNDER THE SHOP' },
    { id: 'buraki', mode: 'krety', pl: 'POLE BURAKÓW', en: 'BEETROOT FIELD' },
  ];

  function kit(w, h, art) {
    const mat = new Uint8Array(w * h), scenery = [], ground = new Float32Array(w);
    const M = {
      w, h, mat, scenery, ground,
      set(x, y, m) { if (x >= 0 && y >= 0 && x < w && y < h) mat[y * w + x] = m; },
      rect(x0, y0, x1, y1, m) { for (let y = Math.max(0, y0 | 0); y < Math.min(h, y1); y++) for (let x = Math.max(0, x0 | 0); x < Math.min(w, x1); x++) mat[y * w + x] = m; },
      profile(pts, m) {   // ground line through [x, y] points, smoothed between them
        for (let i = 0, x = 0; x < w; x++) { while (i < pts.length - 2 && x > pts[i + 1][0]) i++; const [ax, ay] = pts[i], [bx, by] = pts[i + 1], t = Math.max(0, Math.min(1, (x - ax) / (bx - ax || 1))), s = t * t * (3 - 2 * t); ground[x] = Math.round(ay + (by - ay) * s); for (let y = ground[x]; y < h; y++) mat[y * w + x] = m; }
      },
      tunnel(pts, r) {   // carve a passage: [x, y] points, radius r, flat floor
        for (let i = 0; i < pts.length - 1; i++) { const [ax, ay] = pts[i], [bx, by] = pts[i + 1], n = Math.ceil(Math.hypot(bx - ax, by - ay) / 2); for (let k = 0; k <= n; k++) { const x = ax + (bx - ax) * k / n, y = ay + (by - ay) * k / n; for (let j = -r; j <= r * .8; j++) for (let q = -r; q <= r; q++) if (q * q + j * j <= r * r) { const X = Math.round(x + q), Y = Math.round(y + j); if (X > 5 && X < w - 6 && Y < h - 10 && Y >= 0) mat[Y * w + X] = 0; } } }
      },
      plat(x0, x1, y, y1 = y) { for (let x = Math.round(x0); x <= x1; x++) { const Y = Math.round(y + (y1 - y) * (x - x0) / Math.max(1, x1 - x0)); for (let k = 0; k < 2; k++) if (x >= 0 && x < w && Y + k >= 0 && Y + k < h && mat[(Y + k) * w + x] === 0) mat[(Y + k) * w + x] = PLAT; } },
      put(name, x, o = {}) {   // stand a sprite on the ground at centre x; its roof becomes a platform
        const a = art.scenery[name], k = o.k || 1, W = a.w * k, H = a.h * k, y = o.y !== undefined ? o.y : ground[Math.round(Math.max(0, Math.min(w - 1, x)))] + (o.sink || 0);
        scenery.push({ n: name, x: x - W / 2, y: y - H, w: W, h: H, flip: !!o.flip, front: !!o.front, bob: !!o.bob });
        if (a.top && !o.bare) { const T = a.top, q = 4 * k, n = T.length; let prev = null; for (let i = 0; i < n; i++) { const t = T[o.flip ? n - 1 - i : i] * k; if (t < 14) { prev = null; continue; } const X = x - W / 2 + i * q, Y = y - t; M.plat(X, X + q, prev !== null && Math.abs(prev - Y) < 14 * k ? prev : Y, Y); prev = Y; } }
        return { x0: x - W / 2, x1: x + W / 2, y, top: y - H };
      },
      bales(x, n) { const y = ground[Math.round(x)]; const b = art.scenery.bale, D = 28; let k = 0; for (let row = n; row > 0; row--) { for (let i = 0; i < row; i++) { const cx = x + (i - (row - 1) / 2) * D, by = y - k * (D - 5) + 1; scenery.push({ n: 'bale', x: cx - b.w * .5 * D / b.h, y: by - D, w: b.w * D / b.h, h: D, front: true }); for (let j = -D / 2; j <= D / 2; j++) for (let q = -D / 2; q <= D / 2; q++) if (q * q + j * j <= D * D / 4 - 10) M.set(Math.round(cx + q), Math.round(by - D / 2 + j), ROCK); } k++; } },
      wall(x0, x1, hgt) { for (let x = x0; x < x1; x++) M.rect(x, ground[x] - hgt, x + 1, ground[x], ROCK); scenery.push({ n: 'brick', x: x0, y: Math.min(ground[x0], ground[x1]) - hgt, w: x1 - x0, h: hgt, x0, x1, hgt, front: true }); },
      fence(x0, x1, hgt) { scenery.push({ n: 'brick', x: x0, y: Math.min(ground[x0], ground[x1]) - hgt, w: x1 - x0, h: hgt, x0, x1, hgt, open: true, front: true }); },   // the churchyard wall as a picture only: you pass in front of it
      stand(x) { return M.floor(x, Math.max(0, ground[Math.round(x)] - 14)); },
      floor(x, y) {   // the first spot below (x, y) where a fighter's box stands free
        x = Math.round(x); const low = q => { for (let i = -6; i <= 6; i++) { const m = mat[q * w + x + i]; if (m === DIRT || m === ROCK) return true; } return false; };
        for (y = Math.round(y); y < h - 12; y++) if (low(y) || mat[y * w + x] === PLAT) return [x, y]; return [x, h - 12];
      },
    };
    return M;
  }

  const Z = {
    kosciol(M) {
      M.profile([[0, 470], [160, 500], [420, 520], [900, 520], [1040, 528], [1300, 560], [1560, 548], [1760, 505], [2000, 470], [2200, 440]], ROCK);
      M.rect(0, 0, 6, M.h, ROCK); M.rect(M.w - 6, 0, M.w, M.h, ROCK);
      M.put('lime', 200); M.plat(158, 242, 405); M.plat(176, 226, 440); M.put('thuja', 290); M.put('sign', 318, { bare: true }); M.put('lime', 385); M.plat(340, 430, 408); M.plat(362, 412, 440); M.bales(468, 2);
      const c = M.put('church', 720, { sink: 2 }); M.scenery[M.scenery.length - 1].main = true;
      M.plat(c.x0 + 30, c.x1 - 70, 455); M.plat(c.x1 - 66, c.x1 - 8, 400); M.plat(c.x1 - 66, c.x1 - 8, 345);
      M.fence(538, 668, 15); M.fence(738, 900, 15); M.put('thuja', 518); M.put('lamp', 703); M.put('cross', 926); M.put('thuja', 968, { k: .9 }); M.put('cross', 1003, { k: .8 });   // choir loft and the tower floors
      M.wall(905, 1010, 22); M.wall(1330, 1420, 22);
      for (const [x, k] of [[1060, 1], [1105, .9], [1150, 1.1], [1205, 1], [1250, .9], [1300, 1.05]]) M.put('grave', x, { k, bare: true });
      M.put('spruce', 1032); M.plat(1000, 1064, 440); M.put('willow', 1370); M.plat(1325, 1415, 446); M.put('shrine_iron', 1480);
      M.put('birch', 1600); M.plat(1572, 1628, 442); M.put('barn', 1830, { k: .8, flip: true, sink: 6 }); M.plat(1760, 1900, 420); M.bales(2030, 2); M.put('bush', 1960, { bare: true }); M.put('lime', 2130); M.plat(2090, 2168, 345);
      // the crypt and the tunnel to the cemetery, as told in the village
      M.tunnel([[640, 640], [880, 640]], 30); M.rect(612, 618, 910, 662, 0); M.tunnel([[560, 528], [570, 600], [640, 645]], 17); M.tunnel([[880, 645], [1000, 690], [1160, 700], [1300, 665]], 21); M.tunnel([[1300, 665], [1420, 640], [1500, 555]], 18); M.tunnel([[1180, 700], [1180, 545]], 16);
      M.tunnel([[640, 640], [420, 660], [250, 600], [120, 480]], 22); M.plat(1166, 1196, 620); M.plat(1166, 1196, 575); M.plat(552, 584, 566);
      M.scenery.push({ n: 'crypt', x: 612, y: 612, w: 298, h: 50 });
      return { sky: 0, spawns: [[60, 0], [260, 0], [520, 0], [872, 0], [1140, 0], [1440, 0], [1700, 0], [1900, 0], [2150, 0]].map(p => M.stand(p[0])).concat([M.floor(700, 630), M.floor(1080, 690)]),
        items: [M.stand(330), M.floor(760, 630), M.stand(1200), M.floor(1300, 655), M.stand(1660), M.floor(720, 450), M.floor(c.x1 - 40, 330), M.floor(1830, 410), M.floor(384, 400)], bases: [M.stand(110), M.stand(2085)] };
    },
    sklep(M) {
      M.profile([[0, 430], [220, 455], [700, 470], [860, 470], [960, 560], [1060, 585], [1160, 560], [1260, 470], [1500, 462], [1800, 440], [2100, 430]], ROCK);
      M.rect(0, 0, 6, M.h, ROCK); M.rect(M.w - 6, 0, M.w, M.h, ROCK);
      // west to east as in the village: wayside chapel, bus shelter, shop, windmill, the Melioranka, the village hall
      M.put('lime', 60); M.plat(26, 98, 345); M.put('chapel', 135, { sink: 1 }); M.put('bus', 235, { sink: 2 }); M.put('shop', 455, { sink: 2 }); M.put('birch', 590); M.plat(562, 620, 372); M.put('windmill', 715, { sink: 2 }); M.wall(795, 840, 20);
      M.plat(842, 1276, 468); M.scenery.push({ n: 'bridge', x: 842, y: 468, w: 434, h: 14 });   // the footbridge over the ditch
      M.scenery.push({ n: 'water', x: 930, y: 562, w: 262, h: 30, front: true }); M.put('willow', 900, { k: .9 }); M.plat(858, 940, 392); M.put('willow', 1245, { flip: true }); M.plat(1202, 1290, 372);
      M.plat(1010, 1110, 380); M.scenery.push({ n: 'nest', x: 1010, y: 380, w: 100, h: 210 });   // stork nest on a pole
      M.put('hall', 1500, { sink: 2 }); M.bales(1650, 2); M.put('shrine_white', 1735); M.put('silo', 1790, { sink: 2 }); M.plat(1736, 1846, 330); M.put('lime', 1940); M.plat(1890, 1985, 330); M.plat(1910, 1964, 366); M.put('wagon', 2030, { sink: 1 }); M.put('sign', 1985);
      M.tunnel([[320, 470], [360, 560], [520, 610], [760, 620], [930, 580], [1000, 552]], 23); M.tunnel([[1120, 552], [1190, 580], [1380, 620], [1560, 610], [1705, 560], [1715, 445]], 23); M.rect(430, 578, 590, 624, 0); M.plat(306, 344, 520); M.plat(1696, 1734, 505);
      M.scenery.push({ n: 'cellar', x: 430, y: 578, w: 160, h: 46 });
      return { sky: 360, spawns: [60, 260, 400, 640, 745, 1300, 1530, 1770, 1860, 2060].map(M.stand).concat([M.floor(520, 600), M.floor(1470, 600), M.floor(1060, 570)]),
        items: [M.floor(470, 370), M.floor(500, 600), M.floor(1060, 370), M.floor(1060, 460), M.floor(1060, 570), M.floor(1470, 600), M.floor(1440, 360), M.floor(1790, 320), M.floor(715, 250), M.stand(1690)], bases: [M.stand(70), M.stand(2055)] };
    },
    stodola(M) {
      M.profile([[0, 520], [300, 520], [520, 505], [760, 540], [1000, 548], [1240, 540], [1480, 505], [1700, 520], [2000, 520]], ROCK);
      M.rect(0, 0, 6, M.h, ROCK); M.rect(M.w - 6, 0, M.w, M.h, ROCK);
      for (const f of [0, 1]) {   // a fair, mirrored farmyard: good for the rooster game
        const X = x => (f ? 2000 - x : x), P = (a, b, y, y1) => (f ? M.plat(2000 - b, 2000 - a, y1 === undefined ? y : y1, y) : M.plat(a, b, y, y1));
        M.put('silo', X(90), { flip: !!f }); M.put('silo', X(185), { k: .86, flip: !!f }); M.put('barn', X(430), { flip: !!f, sink: 6 }); P(300, 420, 450); P(470, 570, 420); P(330, 540, 395);
        M.bales(X(655), 2); M.put('lime', X(770)); P(722, 818, 430); P(744, 800, 462); M.put('wagon', X(690), { k: 1, sink: 1, flip: !!f }); M.put('bush', X(850), { bare: true });
        const T = (pts, r) => M.tunnel(pts.map(p => [X(p[0]), p[1]]), r); T([[260, 530], [280, 620], [420, 660], [640, 660], [840, 640], [1000, 650]], 20); T([[640, 660], [640, 548]], 16); P(622, 658, 600); P(244, 282, 566);
      }
      M.put('windmill', 1000, { sink: 3 }); M.plat(965, 1035, 440); M.tunnel([[1000, 650], [1000, 700]], 34); M.rect(900, 650, 1100, 690, 0); M.scenery.push({ n: 'cellar', x: 900, y: 640, w: 200, h: 50 });
      return { sky: 380, spawns: [60, 320, 400, 560, 860, 1140, 1440, 1600, 1680, 1940].map(M.stand).concat([M.floor(500, 650), M.floor(1500, 650), M.floor(1000, 660)]),
        items: [M.floor(1000, 365), M.floor(1000, 660), M.floor(435, 385), M.floor(1565, 385), M.floor(770, 420), M.floor(1230, 420), M.floor(90, 300), M.floor(1910, 300), M.floor(640, 590), M.floor(1360, 590)], bases: [M.stand(130), M.stand(1870)] };
    },
  };

  function soil(M, id, seed) {   // KRETOWISKO: soft ground with caves and stones; the houses stand on top
    const R = rng(seed || 7), { w, h, mat } = M, g = 190, pts = []; for (let x = 0; x <= w; x += 110) pts.push([x, g + (R() - .5) * 34]); pts.push([w + 1, g]);
    M.profile(pts, DIRT);
    const blob = (x, y, r, m, only) => { const a = R() * 6, b = R() * 6; for (let j = -r * 1.4; j <= r * 1.4; j++) for (let i = -r * 1.4; i <= r * 1.4; i++) { const t = Math.atan2(j, i), q = r * (1 + .18 * Math.sin(3 * t + a) + .12 * Math.sin(5 * t + b)); if (i * i + j * j < q * q) { const X = Math.round(x + i), Y = Math.round(y + j); if (X < 0 || Y < 0 || X >= w || Y >= h) continue; const k = Y * w + X; if (!only || mat[k] === only) mat[k] = m; } } };
    const caves = []; for (let n = 0; n < 26; n++) { const x = 40 + R() * (w - 80), y = g + 70 + R() * (h - g - 120), r = 16 + R() * 26; caves.push([x, y]); blob(x, y, r, 0, DIRT); if (R() < .6) blob(x + r, y + (R() - .5) * 14, r * .8, 0, DIRT); }
    for (let n = 0; n < 5; n++) { let x = 60 + R() * (w - 120), y = g + 60 + R() * (h - g - 140), a = R() * 6; for (let k = 0; k < 26; k++) { blob(x, y, 11 + R() * 4, 0, DIRT); a += (R() - .5) * .9; x += Math.cos(a) * 11; y += Math.sin(a) * 7; } }
    for (let n = 0; n < 20; n++) blob(R() * w, g + 50 + R() * (h - g - 60), 7 + R() * 12, ROCK, DIRT);
    const rooms = [];
    if (id === 'krypta') { rooms.push([430, 330, 250, 62, 'crypt'], [120, 520, 150, 52, 'crypt'], [810, 500, 170, 52, 'crypt']); M.put('church', 555, { bare: true, sink: 14, k: .82 }); M.put('cross', 374, { sink: 6, k: .8 }); M.put('cross', 742, { sink: 6, k: .7 }); M.put('sign', 305, { sink: 5 }); M.put('lamp', 768, { sink: 6, k: .9 }); for (const x of [150, 200, 245, 830, 880, 935]) M.put('grave', x, { bare: true, sink: 3, k: .9 + R() * .2 }); M.put('spruce', 90, { bare: true, sink: 6, k: .9 }); M.put('lime', 1010, { bare: true, sink: 6 }); }
    else if (id === 'piwnica') { rooms.push([380, 290, 220, 56, 'cellar'], [700, 480, 190, 54, 'cellar'], [160, 560, 160, 50, 'cellar']); M.put('shop', 480, { bare: true, sink: 8, k: 1.2 }); M.put('hall', 872, { bare: true, sink: 8, k: .95 }); M.put('bus', 235, { bare: true, sink: 5 }); M.put('chapel', 135, { sink: 6 }); M.put('birch', 55, { bare: true, sink: 5 }); M.put('sign', 305, { sink: 5 }); }
    else { M.put('windmill', 860, { bare: true, sink: 10, k: .85 }); M.put('barn', 250, { bare: true, sink: 12, k: .75 }); M.put('wagon', 560, { bare: true, sink: 3 }); M.put('willow', 680, { bare: true, sink: 6, k: .9 }); for (let n = 0; n < 26; n++) { const x = 30 + R() * (w - 60); M.scenery.push({ n: 'beetrow', x, y: M.ground[Math.round(x)], w: 8, h: 8 }); } }
    for (const [x, y, W, H, n] of rooms) { M.rect(x - 7, y - 7, x + W + 7, y + H + 7, ROCK); M.rect(x, y, x + W, y + H, 0); for (const dx of [.22, .72]) M.rect(x + W * dx, y - 8, x + W * dx + 30, y, DIRT); M.rect(x - 8, y + H - 34, x, y + H, DIRT); M.rect(x + W, y + H - 34, x + W + 8, y + H, DIRT); M.scenery.push({ n, x, y, w: W, h: H }); }
    M.rect(0, 0, 5, h, ROCK); M.rect(w - 5, 0, w, h, ROCK); M.rect(0, h - 9, w, h, ROCK);
    const near = []; for (const [x, y] of caves) { const f = M.floor(Math.min(w - 20, Math.max(20, x)), Math.min(h - 30, y)); if (f[1] < h - 6 && f[1] > g) near.push(f); }
    for (const [x, y, W, H] of rooms) near.push([Math.round(x + W / 2), y + H]);
    const top = [70, 330, 640, 760, 1020].map(M.stand); return { sky: 530, spawns: near.slice(0, 14).concat(top), items: near.concat(top) };
  }

  function build(id, art, seed) {
    const L = LIST.find(m => m.id === id) || LIST[0]; let M, r;
    if (L.mode === 'krety') { M = kit(1100, 700, art); r = soil(M, L.id, seed); } else { M = kit({ kosciol: 2200, sklep: 2100, stodola: 2000 }[L.id], 760, art); r = Z[L.id](M); M.rect(0, M.h - 12, M.w, M.h, ROCK); }
    const mid = M.w / 2; const out = { id: L.id, mode: L.mode, near: !!L.near, name: { pl: L.pl, en: L.en }, w: M.w, h: M.h, mat: M.mat, scenery: M.scenery, ground: M.ground, ...r };
    if (r.bases) { const side = t => r.spawns.filter(p => (t ? p[0] > mid + 250 : p[0] < mid - 250)); out.teamSpawns = [side(0), side(1)]; }
    return out;
  }
  return { LIST, build };
});
