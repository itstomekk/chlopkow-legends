/* SKOKI NARCIARSKIE — scenery (loaded on demand with sanki-game.js).
   The hill stands where Tomek put it: on the grass between the rectory and the Melioranka, the landing slope running
   north toward the river. The viewer stands west of it looking east, so north is on the LEFT of the screen; the game
   mirrors the world layer for that (text is drawn un-mirrored through ctx.txt).
   The skyline is the real village: every building and tree from map.json east of the hill line becomes a silhouette
   at its real position along the hill (map y), with perspective from its real distance (map x), plus the church
   (tall square tower with a spire) and the rectory from the map POIs. Chłopków is flat, so the hill is built like a
   flat-land jump: a steel lattice inrun tower and a snow-covered earth mound under the landing slope.
   Trees are small cached sprites (a few KB each), everything else is drawn with paths.
   Feedback pass (2026-10-18): no advertising boards (the coloured village-club strips are gone: a plain snow wall
   and a wooden rail instead), muted spectators, a steel-grey tower, labelled K / HS lines, and windsocks that show the live wind. */
'use strict';
(function () {
  const S = window.__sanki = window.__sanki || { tune: {} };
  const C = window.__sankiCore;
  const rng = seed => C.rng(seed >>> 0 || 1);

  /* ------------------------------------------------------------------ cached tree sprites */
  const SPR = {};
  function sprite(kind, v) {
    const key = kind + v; if (SPR[key]) return SPR[key];
    const w = kind === 'pine' ? 48 : 80, h = 104, cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const g = cv.getContext('2d'), R = rng(0x7e1 + v * 977 + (kind === 'oak' ? 31 : kind === 'pine' ? 77 : 0));
    if (kind === 'pine') {   // spruce: stacked tiers, snow on every tier edge
      g.fillStyle = '#3b2a1c'; g.fillRect(w / 2 - 2, h - 14, 4, 14);
      const tiers = 6 + (v % 2);
      for (let i = 0; i < tiers; i++) {
        const t = i / tiers, y = h - 12 - t * (h - 18), half = (w / 2 - 2) * (1 - t * .82), y2 = y - (h - 18) / tiers * 1.7;
        g.fillStyle = i % 2 ? '#1d3b2c' : '#234634'; g.beginPath(); g.moveTo(w / 2 - half, y); g.lineTo(w / 2, y2); g.lineTo(w / 2 + half, y); g.closePath(); g.fill();
        g.fillStyle = '#eef4fb'; g.beginPath(); g.moveTo(w / 2 - half, y); g.lineTo(w / 2 - half * .55, y - 3); g.lineTo(w / 2 + half * .55, y - 3); g.lineTo(w / 2 + half, y); g.lineTo(w / 2 + half * .6, y - 1); g.lineTo(w / 2 - half * .6, y - 1); g.fill();
      }
    } else {   // bare winter deciduous / oak: recursive branches, snow on the upper side
      const big = kind === 'oak';
      g.lineCap = 'round';
      const branch = (x, y, len, ang, wd, depth) => {
        const x2 = x + Math.cos(ang) * len, y2 = y + Math.sin(ang) * len;
        g.strokeStyle = depth > 3 ? '#4a3a2e' : '#5b4a3c'; g.lineWidth = wd; g.beginPath(); g.moveTo(x, y); g.lineTo(x2, y2); g.stroke();
        if (wd > 1.2) { g.strokeStyle = 'rgba(240,246,255,.85)'; g.lineWidth = Math.max(1, wd * .35); g.beginPath(); g.moveTo(x, y - wd * .35); g.lineTo(x2, y2 - wd * .35); g.stroke(); }
        if (depth <= 0 || len < 3) return;
        const n = depth > 3 ? 2 : 2 + (R() < .5 ? 1 : 0);
        for (let k = 0; k < n; k++) branch(x2, y2, len * (.62 + R() * .18), ang + (k - (n - 1) / 2) * (big ? .7 : .55) + (R() - .5) * .35, wd * .66, depth - 1);
      };
      branch(w / 2, h, big ? 30 : 34, -Math.PI / 2 + (R() - .5) * .12, big ? 7 : 5, big ? 6 : 5);
    }
    return (SPR[key] = cv);
  }

  /* ------------------------------------------------------------------ landmarks (docs/img/sanki_places.webp, gen/build_sanki_places.py) */
  const LM = { img: new Image(), cells: null }; LM.img.src = 'img/sanki_places.webp';
  fetch('img/sanki_places.json').then(r => (r.ok ? r.json() : null)).then(j => { LM.cells = j; }).catch(() => {});   // without them the plain silhouettes stay
  const lmReady = n => !!(LM.cells && LM.cells[n] && LM.img.complete && LM.img.naturalWidth);
  // What stands by each hill, so that you know the place without reading its name. The village lies far below the hill, so the landmarks are
  // placed for the eye: [sprite, place at mid-flight (-1..1 of half the screen, + = the way of the jump), depth factor (1 = the hill, 0 = the horizon), height in px].
  const NEARBY = {
    wapnica: [['church', .92, .13, 74], ['wapnica', .52, .2, 84], ['sign', .2, .26, 44]],
    kosciol: [['church', .55, .2, 210], ['cross', .86, .25, 72], ['cross', .24, .25, 60], ['lamp', .33, .26, 52], ['thuja', .8, .22, 80]],
    soltys: [['church', .84, .13, 120], ['hall', .42, .2, 92], ['sign', .1, .25, 46], ['chapel', .72, .26, 62]],
    mamut: [['church', .93, .1, 70], ['silo', .7, .17, 150], ['silo', .57, .18, 160], ['silo', .44, .19, 150], ['barn', .18, .22, 84], ['wagon', .4, .26, 32]],
    melioranka: [['church', .86, .12, 110], ['windmill', .56, .18, 128], ['shop', .26, .21, 78], ['chapel', .74, .24, 60], ['sign', .05, .25, 44]],
  };

  /* ------------------------------------------------------------------ the real village around the hill */
  // wx: metres along the hill (north positive, 0 at the table edge); d: metres east of the hill line (depth behind it).
  function scene(A, venue, hill, pxm = 8) {
    const M = A && A.MAP, out = { items: [], church: null, rectory: null, yG: hill.land.ys[hill.land.ys.length - 1], view: 'east', venue };
    if (!M || !venue) return out;
    const vx = venue.x, vy = venue.y, sc = M.scale || 2, toW = y => (vy - y) / sc, toD = x => (x - vx) / sc;
    for (const o of M.objects || []) {
      if (!Number.isFinite(o.x) || !Number.isFinite(o.w)) continue;
      const cx = o.x + o.w / 2, base = Number.isFinite(o.base) ? o.base : o.y + o.h, d = toD(cx), wx = toW(base);
      if (d < 8 || d > 420 || wx < -260 || wx > 420) continue;
      const h = (o.x * 73856093 ^ o.y * 19349663) >>> 0;
      if (o.kind === 'tree') out.items.push({ t: 'tree', sp: o.species === 'oak' ? 'oak' : 'bare', v: h % 3, wx, d, hm: (o.species === 'oak' ? 15 : 10) + (h % 7) });
      else out.items.push({ t: o.kind === 'yard_building' ? 'barn' : 'house', wx, d, wm: Math.max(5, Math.min(26, o.h / sc * .8)), hm: 3.2 + Math.min(6.5, o.h * .085), lit: h % 3 !== 0, h });
    }
    const poi = k => (M.pois || []).find(p => p.key === k);
    const ch = poi('church'), re = poi('rectory');
    if (ch) out.items.push(out.church = { t: 'church', wx: toW(ch.y), d: Math.max(14, toD(ch.x)), wm: 30, hm: 11, tower: 34 });
    if (re) out.items.push(out.rectory = { t: 'house', wx: toW(re.y), d: Math.max(10, Math.abs(toD(re.x)) + 8), wm: 15, hm: 8.5, lit: true, h: 7, rectory: true });
    // the Melioranka: nearest water point north of the hill (drawn as a frozen strip beyond the outrun)
    const water = (M.water || []).filter(p => p.y < vy).sort((a, b) => Math.hypot(a.x - vx, a.y - vy) - Math.hypot(b.x - vx, b.y - vy))[0];
    out.riverWx = water ? toW(water.y) : null;
    const mid = hill.HS * .45, sx0 = (wx, d) => (wx - mid) * pxm * D0 / (D0 + d), near = (NEARBY[hill.id] || []).map(([n, u, f, px]) => ({ t: 'spr', n, wx: mid + u * 480 / (pxm * f), d: D0 / f - D0, hm: px / (pxm * f), px, X: u * 480 }));
    if (near.length) out.items = out.items.filter(o => o.t !== 'church' && !near.some(q => o.d < q.d + 12 && Math.abs(sx0(o.wx, o.d) - q.X) < q.px * .75 + 14));   // keep the view of a landmark free
    for (const q of near) { q.wm = q.hm * 2.6; out.items.push(q); }
    out.items.sort((a, b) => b.d - a.d);   // far first
    return out;
  }

  /* ------------------------------------------------------------------ drawing */
  const lerp = (a, b, t) => a + (b - a) * t;
  const mix = (c1, c2, t) => `rgb(${Math.round(lerp(c1[0], c2[0], t))},${Math.round(lerp(c1[1], c2[1], t))},${Math.round(lerp(c1[2], c2[2], t))})`;
  const NEAR = [22, 30, 56], FAR = [70, 92, 140];
  let glow = null;
  function glowSprite() {
    if (glow) return glow;
    const cv = document.createElement('canvas'); cv.width = cv.height = 128; const g = cv.getContext('2d');
    const gr = g.createRadialGradient(64, 64, 2, 64, 64, 64); gr.addColorStop(0, 'rgba(255,244,210,.9)'); gr.addColorStop(.25, 'rgba(255,236,190,.35)'); gr.addColorStop(1, 'rgba(255,230,180,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128); return (glow = cv);
  }
  function sky(c, k) {
    const { W, H, cam, pxm } = k;
    const g = c.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#0f1838'); g.addColorStop(.5, '#3e5a96'); g.addColorStop(1, '#8fa8d2');
    c.fillStyle = g; c.fillRect(0, 0, W, H);
    c.fillStyle = 'rgba(255,255,255,.7)';
    for (let i = 0; i < 40; i++) { const x = (i * 211 + 37) % W, y = (i * 97) % (H * .45); c.fillRect(x, y, i % 5 ? 1 : 2, i % 5 ? 1 : 2); }
    c.fillStyle = 'rgba(255,250,225,.92)'; c.beginPath(); c.arc(W * .18, 64, 20, 0, 7); c.fill();
    // distant forest edge on the horizon, very slow parallax
    const hz = H * .5 + (k.sy(k.scene.yG) - H * .5) * .04, off = cam.x * pxm * .03;
    c.fillStyle = '#2b3f6e'; c.beginPath(); c.moveTo(0, hz + 1);
    for (let x = 0; x <= W; x += 6) c.lineTo(x, hz - 10 - Math.abs(Math.sin((x + off) * .045)) * 7 - Math.sin((x + off) * .013) * 5);
    c.lineTo(W, hz + 1); c.fill();
    // snowy fields from the horizon down: the village silhouettes stand on them
    const fg = c.createLinearGradient(0, hz, 0, Math.max(hz + 40, H)); fg.addColorStop(0, '#7f95c0'); fg.addColorStop(1, '#d4e0f1');
    c.fillStyle = fg; c.fillRect(0, hz, W, H - hz + 2);
  }
  // perspective for an object `d` metres behind the hill plane: the hill plane is at 1, the horizon at 0
  const D0 = 45;
  function silhouettes(c, k) {
    const { W, H, cam, pxm } = k, horizon = H * .5, groundY = k.sy(k.scene.yG);
    for (const it of k.scene.items) {
      const f = D0 / (D0 + it.d), x = W / 2 + (it.wx - cam.x) * pxm * f;
      const ww = (it.wm || 8) * pxm * f; if (x + ww < -60 || x - ww > W + 60) continue;
      const base = horizon + (groundY - horizon) * f, col = mix(NEAR, FAR, Math.min(1, it.d / 300)), s = pxm * f;
      if (it.t === 'spr' || it.t === 'church' && lmReady('church')) {
        const n = it.n || 'church', q = LM.cells && LM.cells[n]; if (!lmReady(n)) continue; const hh = (it.n ? it.hm : it.tower) * s, wd = hh * q[2] / q[3];
        c.save(); c.translate(x, base + 1); if (k.mir) c.scale(-1, 1); c.imageSmoothingEnabled = hh < q[3] * .75; c.drawImage(LM.img, q[0], q[1], q[2], q[3], -wd / 2, -hh, wd, hh);
        c.restore(); continue;
      }
      if (it.t === 'tree') {
        const spr = sprite(it.sp, it.v), hh = it.hm * s, wd = hh * spr.width / spr.height;
        c.globalAlpha = Math.max(.35, 1 - it.d / 420); c.drawImage(spr, x - wd / 2, base - hh, wd, hh); c.globalAlpha = 1;
        continue;
      }
      c.fillStyle = col;
      if (it.t === 'church') {   // nave with a gable roof, a tall square tower with a spire and a cross at the north-west end
        const nw = it.wm * s, nh = it.hm * s, tw = 7 * s, th = it.tower * s, tx = x - nw / 2;
        c.fillRect(x - nw / 2, base - nh, nw, nh);
        c.beginPath(); c.moveTo(x - nw / 2 - s, base - nh); c.lineTo(x, base - nh - 6 * s); c.lineTo(x + nw / 2 + s, base - nh); c.fill();
        c.fillRect(tx - tw / 2, base - th * .72, tw, th * .72);
        c.beginPath(); c.moveTo(tx - tw / 2 - s * .6, base - th * .72); c.lineTo(tx, base - th); c.lineTo(tx + tw / 2 + s * .6, base - th * .72); c.fill();
        c.fillRect(tx - s * .25, base - th - 3 * s, s * .5, 3 * s); c.fillRect(tx - s, base - th - 2.2 * s, 2 * s, s * .45);
        c.fillStyle = '#ffd77a'; for (let i = 0; i < 4; i++) { const wx = x - nw / 2 + nw * (.2 + i * .2); c.fillRect(wx, base - nh * .75, s * 1.2, nh * .38); }
        c.fillRect(tx - s * .6, base - th * .55, s * 1.2, s * 2.2);
        continue;
      }
      const w = it.wm * s, h = it.hm * s, roof = (it.t === 'barn' ? .5 : .62) * w * .55;
      c.fillRect(x - w / 2, base - h, w, h);
      c.beginPath(); c.moveTo(x - w / 2 - s * .5, base - h); c.lineTo(x, base - h - Math.min(roof, h * .9)); c.lineTo(x + w / 2 + s * .5, base - h); c.fill();
      if (it.t !== 'barn') { c.fillStyle = 'rgba(235,242,255,.55)'; c.beginPath(); c.moveTo(x - w / 2 - s * .5, base - h); c.lineTo(x, base - h - Math.min(roof, h * .9)); c.lineTo(x, base - h - Math.min(roof, h * .9) + s * .8); c.lineTo(x - w / 2 + s, base - h + s * .2); c.fill(); }
      if (it.lit && s > .6) { c.fillStyle = it.rectory ? '#ffe19a' : '#ffd77a'; const nwin = Math.max(1, Math.round(w / (4 * s))); for (let i = 0; i < nwin; i++) if (((it.h >> i) & 1) || it.rectory) c.fillRect(x - w / 2 + (i + .5) * w / nwin - s * .6, base - h * .65, s * 1.2, s * 1.4); }
      if (it.t !== 'barn' && it.h % 4 === 0) { c.fillStyle = col; c.fillRect(x + w * .2, base - h - roof * .8, s * .9, roof * .5); }   // chimney
    }
  }
  function hillBody(c, k) {
    const { W, H, cam, pxm, sx, sy, hill, scene } = k, L = hill.land, P = hill.inrun, yG = scene.yG, gY = sy(yG);
    const x0 = cam.x - W / 2 / pxm - 6, x1 = cam.x + W / 2 / pxm + 6;
    // village ground (snowy field) in front of the silhouettes
    const fg = c.createLinearGradient(0, H * .5, 0, H); fg.addColorStop(0, '#9fb3d6'); fg.addColorStop(1, '#dfe8f5');
    c.fillStyle = fg; c.fillRect(0, Math.min(H, gY), W, H);
    // floodlight masts behind the slope
    const masts = [hill.K * .25, hill.K * .75, hill.HS * 1.08];
    for (const m of masts) {
      const p = C.atDist(hill, m), X = sx(p.x + 6), top = sy(Math.max(p.y, yG) + Math.max(14, hill.K * .22));
      if (X < -40 || X > W + 40) continue;
      c.strokeStyle = '#3a4560'; c.lineWidth = Math.max(1.5, pxm * .25); c.beginPath(); c.moveTo(X, gY); c.lineTo(X, top); c.stroke();
      c.fillStyle = '#3a4560'; c.fillRect(X - pxm * 1.2, top - pxm * .5, pxm * 2.4, pxm * .8);
      c.save(); c.globalCompositeOperation = 'lighter'; c.globalAlpha = .55; const gs = Math.max(50, pxm * 13); c.drawImage(glowSprite(), X - gs / 2, top - gs / 2, gs, gs); c.restore();
    }
    // the earth mound: back side under the table, then the landing slope down to the village ground
    const backA = Math.tan(32 * Math.PI / 180);
    const snow = c.createLinearGradient(0, sy(cam.y + 12), 0, sy(cam.y - 30)); snow.addColorStop(0, '#ffffff'); snow.addColorStop(1, '#d3dff0');
    c.fillStyle = snow; c.beginPath();
    const bx0 = -1.5 - (-L.h0 - yG) / backA;   // the mound's back foot (yG, the village ground, lies below the edge)
    c.moveTo(sx(bx0), gY); c.lineTo(sx(-1.5), sy(-L.h0)); c.lineTo(sx(0), sy(-L.h0));
    const step = Math.max(.5, 3 / pxm);
    for (let x = 0; x <= Math.min(x1, L.xs[L.xs.length - 1]); x += step) c.lineTo(sx(x), sy(C.surf(hill, x).y));
    c.lineTo(sx(Math.max(x1, 0)), sy(yG)); c.lineTo(sx(Math.max(x1, 0)), H + 10); c.lineTo(sx(bx0), H + 10); c.fill();
    // shading on the mound's back side
    c.fillStyle = 'rgba(70,90,140,.18)'; c.beginPath(); c.moveTo(sx(bx0), gY); c.lineTo(sx(-1.5), sy(-L.h0)); c.lineTo(sx(-1.5), gY); c.fill();
    // steel lattice inrun tower from the ground up to the track
    const legsEvery = 5, legs = [];
    for (let i = 0; i < P.length; i += Math.round(legsEvery / .25)) legs.push(P[i]);
    legs.push(P[P.length - 1]);
    const groundAt = x => Math.max(yG, x < -1.5 && x > bx0 ? -L.h0 - (-1.5 - x) * backA : yG);
    c.strokeStyle = '#5d6679'; c.lineWidth = Math.max(1, pxm * .18);
    for (let i = 0; i < legs.length; i++) {
      const [x, y] = legs[i], gy = groundAt(x); if (y - gy < .6) continue;
      const X = sx(x); if (X < -30 || X > W + 30) continue;
      c.beginPath(); c.moveTo(X, sy(y - .4)); c.lineTo(X, sy(gy)); c.stroke();
      const nx = legs[i + 1]; if (!nx) continue;
      const X2 = sx(nx[0]), gy2 = groundAt(nx[0]), top = Math.min(y, nx[1]);
      for (let hh = gy + 4; hh < top - 1; hh += 4) {   // X bracing in 4 m bands
        const ya = sy(Math.max(gy, hh - 4)), yb = sy(Math.min(hh, top - .5)), yb2 = sy(Math.max(gy2, Math.min(hh, nx[1] - .5)));
        c.beginPath(); c.moveTo(X, ya); c.lineTo(X2, yb2); c.moveTo(X, yb); c.lineTo(X2, sy(Math.max(gy2, hh - 4))); c.stroke();
      }
    }
    // the inrun: concrete side wall, ice channel with two grooves, little lamps
    const line = (dy, col, wd) => { c.strokeStyle = col; c.lineWidth = wd; c.beginPath(); let st = false; for (let i = 0; i < P.length; i += 2) { const X = sx(P[i][0]); if (X < -40 || X > W + 40) continue; const Y = sy(P[i][1] + dy); if (!st) { c.moveTo(X, Y); st = true; } else c.lineTo(X, Y); } c.lineTo(sx(0), sy(dy)); c.stroke(); };
    line(-.5, '#8b93a3', Math.max(4, pxm * .9)); line(0, '#f4f8ff', Math.max(2, pxm * .35)); line(.12, '#b8cbe6', 1);
    line(.9, '#9aa3b4', Math.max(1.5, pxm * .22));   // far handrail
    c.fillStyle = '#ffe9a8'; for (let i = 0; i < P.length; i += 40) { const X = sx(P[i][0]); if (X > -10 && X < W + 10) c.fillRect(X - 1, sy(P[i][1] + 1.1) - 1, 2, 2); }
    // start hut at the gate
    const gt = P[0], GX = sx(gt[0]), GY = sy(gt[1]), hs = Math.max(10, pxm * 3);
    c.fillStyle = '#5a3a1e'; c.fillRect(GX - hs * 1.3, GY - hs, hs, hs); c.fillStyle = '#3a2614'; c.beginPath(); c.moveTo(GX - hs * 1.45, GY - hs); c.lineTo(GX - hs * .8, GY - hs * 1.5); c.lineTo(GX - hs * .15, GY - hs); c.fill();
    c.fillStyle = '#ffd77a'; c.fillRect(GX - hs * 1.05, GY - hs * .7, hs * .35, hs * .3);
    // landing slope details: surface edge, the far side wall with boards, groomed tick marks, blue dye lines
    c.strokeStyle = 'rgba(110,130,175,.55)'; c.lineWidth = 1; c.beginPath();
    for (let x = Math.max(0, x0); x <= x1; x += step) { const Y = sy(C.surf(hill, x).y); if (x === Math.max(0, x0)) c.moveTo(sx(x), Y); else c.lineTo(sx(x), Y); }
    c.stroke();
    // the side wall along the landing slope: a plain packed-snow bank with a dark wooden rail on top (no advertising boards)
    const wallH = 1.3, every = hill.K < 40 ? 5 : 10;
    const wallPath = (h0, h1) => { c.beginPath(); let st = false; for (let x = Math.max(0, x0); x <= x1; x += step) { const p = C.surf(hill, x); if (p.s > hill.HS * 1.2) break; const X = sx(x), Y = sy(p.y + h1); if (!st) { c.moveTo(X, Y); st = true; } else c.lineTo(X, Y); } for (let x = Math.min(x1, hill.land.xs[hill.land.xs.length - 1]); x >= Math.max(0, x0); x -= step) { const p = C.surf(hill, x); if (p.s <= hill.HS * 1.2) c.lineTo(sx(x), sy(p.y + h0)); } c.closePath(); };
    c.fillStyle = '#e6eef9'; wallPath(.35, wallH); c.fill();
    c.fillStyle = 'rgba(120,140,190,.35)'; wallPath(.35, .8); c.fill();
    c.strokeStyle = '#4a3a2e'; c.lineWidth = Math.max(1.2, pxm * .16); c.beginPath(); { let st = false; for (let x = Math.max(0, x0); x <= x1; x += step) { const p = C.surf(hill, x); if (p.s > hill.HS * 1.2) break; const X = sx(x), Y = sy(p.y + wallH + .25); if (!st) { c.moveTo(X, Y); st = true; } else c.lineTo(X, Y); } } c.stroke();
    c.fillStyle = 'rgba(60,80,130,.25)';
    for (let x = Math.max(1, Math.floor(x0)); x <= x1; x += 2) { const p = C.surf(hill, x); if (p.s > hill.HS * 1.2) break; c.fillRect(sx(x), sy(p.y) + 2, 1, 3); }
    c.font = '13px PixelifySans';
    const markEvery = every * pxm < 34 ? every * 2 : every;   // labels never closer than ~34 px
    for (let dd = every; dd <= hill.HS * 1.15; dd += every) {
      const p = C.atDist(hill, dd), X = sx(p.x), Y = sy(p.y); if (X < -20 || X > W + 20) continue;
      c.fillStyle = 'rgba(40,90,200,.55)'; c.fillRect(X - 1, Y, 2, 7);
      if (dd % markEvery) continue;
      c.fillStyle = '#1b2747'; k.txt(`${dd}`, X, sy(p.y + wallH) - 5, 'center');
    }
    const mark = (d, col, w) => { const p = C.atDist(hill, d), X = sx(p.x), Y = sy(p.y); if (X < -40 || X > W + 40) return; c.strokeStyle = col; c.lineWidth = w; c.beginPath(); c.moveTo(X, sy(p.y + wallH)); c.lineTo(X, Y + 8); c.stroke(); };
    mark(hill.K, '#d8262c', 3); mark(hill.HS, '#2f6fd8', 3); if (k.best > 0) mark(k.best, '#2f7f4a', 2);
    const tag = (d, col, label, dy = 21) => { const p = C.atDist(hill, d), X = sx(p.x); if (X < -90 || X > W + 90) return; c.font = '13px PixelifySans'; c.fillStyle = col; k.txt(label, X, sy(p.y + wallH) - dy, 'center'); };
    tag(hill.K, '#8e1419', `K ${hill.K}`); tag(hill.HS, '#173f8a', `HS ${hill.HS}`);
    if (k.best > 0) tag(k.best, '#1f5c35', k.lang === 'pl' ? `DZIŚ ${k.best.toFixed(0)}` : `TODAY ${k.best.toFixed(0)}`, 36);
    if (k.record > 0) {   // the longest jump ever made on this hill on this computer: a golden line across the slope
      mark(k.record, '#c98a00', 4); tag(k.record, '#7a4f00', k.lang === 'pl' ? `REKORD ${k.record.toFixed(1)}` : `RECORD ${k.record.toFixed(1)}`, 51);
    }
    // judges' tower: glass booth on legs by the K point
    const kp = C.atDist(hill, hill.K * .85), tx = sx(kp.x + 4), tb = sy(kp.y + 10), tw = Math.max(26, pxm * 5), th = Math.max(14, pxm * 2.2);
    if (tx > -60 && tx < W + 60) {
      c.fillStyle = '#4b5568'; c.fillRect(tx, tb - th, tw, th); c.fillStyle = '#ffe9a8'; for (let i = 0; i < 5; i++) c.fillRect(tx + 3 + i * (tw - 6) / 5, tb - th + 3, (tw - 6) / 5 - 2, th * .45);
      c.fillStyle = '#2f3746'; c.fillRect(tx - 2, tb - th - 3, tw + 4, 3); c.fillRect(tx + 3, tb, 3, gY - tb); c.fillRect(tx + tw - 6, tb, 3, gY - tb);
    }
    // windsocks on poles beside the landing slope: they show the live wind (the same wind the physics uses)
    const head = k.wind ? k.wind.head : 0, ws = k.wind ? k.wind.speed : 0;
    for (const d of [hill.K * .42, hill.K * 1.02]) {
      const p = C.atDist(hill, d), X = sx(p.x + 3), Y0 = sy(p.y + wallH), len = Math.max(26, pxm * 8);
      if (X < -60 || X > W + 60) continue;
      windsock(c, X, Y0, len, head >= 0 ? -1 : 1, Math.min(1, Math.max(head >= 0 ? head : -head, ws * .25) / 3.6), k.time, Math.max(1, pxm / 8));
    }
    // outrun: where riders really stop (past the bottom of the slope): a board fence, flags, the crowd, then the frozen Melioranka
    const endX = L.xs[Math.min(L.xs.length - 1, Math.round(hill.HS * 1.3 / L.DS))];
    const bottomX = hill.outBottom - hill.ox, fenceX = bottomX + 30, rX = Math.max(fenceX + 14, scene.riverWx !== null && scene.riverWx > fenceX + 14 ? scene.riverWx : fenceX + 18);
    outrun(c, k, bottomX - 48, fenceX, gY);
    const R0 = sx(rX), R1 = sx(rX + 12);
    if (Math.max(R0, R1) > -20 && Math.min(R0, R1) < W + 20) {
      c.fillStyle = '#b9d4ea'; c.fillRect(Math.min(R0, R1), gY + 1, Math.abs(R1 - R0), Math.max(4, pxm * .7));
      c.fillStyle = '#7c6a46'; for (let x = rX - 1.5; x < rX + 13.5; x += .7) { const X = sx(x); c.fillRect(X, gY - 2 - ((x * 7) % 3) * pxm * .3, 1, 3 + ((x * 7) % 3) * pxm * .3); }
    }
    // a few snowy spruces at the foot of the mound and the tower (in the hill plane)
    const pines = [bx0 - 4, bx0 - 9, -P.length * .25 * .35, endX - 40, endX - 52, rX + 16, rX + 24];   // drawn last: in front of the foot of the mound
    pines.forEach((x, i) => { const X = sx(x); if (X < -40 || X > W + 40) return; const spr = sprite('pine', i % 2), hh = (9 + (i % 3) * 3) * pxm, wd = hh * spr.width / spr.height; c.drawImage(spr, X - wd / 2, gY - hh + 2, wd, hh); });
  }

  /* the outrun stands: fixed little figures (bigger than the world scale, so they read), arms up after a good jump (k.cheer 0..1),
     hands on heads after a fall (k.ooh), flags that wave with the live wind. No advertising. */
  const COATS = ['#c8423c', '#2f6fd8', '#3d8a55', '#8a5ac0', '#d98a2b', '#4a5570', '#b83a6a', '#2e8f9a'];
  const FLAGS = [['#f4f4f0', '#d8262c'], ['#ffd21f', '#1f7a3a'], ['#f4f4f0', '#d8262c'], ['#2f6fd8', '#f4f4f0'], ['#d8262c', '#ffd21f']];
  function outrun(c, k, x0, x1, gY) {
    const { W, H, pxm, sx, time } = k, cheer = k.cheer || 0, ooh = k.ooh || 0;
    if (gY > H + 80 || gY < -40) return;
    const A = sx(x0), B = sx(x1);
    if (Math.max(A, B) < -80 || Math.min(A, B) > W + 80) return;
    // flags on poles behind the crowd
    const wind = k.wind ? k.wind.head : 0, blow = wind >= 0 ? -1 : 1, wave = .5 + Math.min(1, Math.abs(wind) / 3);
    for (let i = 0, x = x0 + 4; x < x1; i++, x += Math.max(9, 70 / pxm)) {
      const X = sx(x); if (X < -40 || X > W + 40) continue;
      const top = gY - 74 - (i % 2) * 10, [c1, c2] = FLAGS[i % FLAGS.length];
      c.strokeStyle = '#3a4560'; c.lineWidth = 2; c.beginPath(); c.moveTo(X, gY - 8); c.lineTo(X, top); c.stroke();
      for (let s = 0; s < 8; s++) {
        const yy = Math.sin(time * (4 + wave * 3) + s * .8 + i) * (s * .45) * wave;
        c.fillStyle = c1; c.fillRect(X + blow * s * 3.4 - (blow < 0 ? 3.6 : 0), top + yy, 3.6, 8);
        c.fillStyle = c2; c.fillRect(X + blow * s * 3.4 - (blow < 0 ? 3.6 : 0), top + 8 + yy, 3.6, 8);
      }
    }
    // the fence
    c.fillStyle = '#5a3a1e'; const L = Math.min(A, B), R = Math.max(A, B);
    for (let X = L; X <= R; X += 14) if (X > -10 && X < W + 10) c.fillRect(X, gY - 17, 3, 15);
    c.fillRect(L, gY - 15, R - L, 3);
    // the crowd: two rows, back row first
    for (let row = 1; row >= 0; row--) {
      const step = 15, n = Math.floor((R - L - 8) / step);
      for (let i = 0; i < n; i++) {
        const X = L + 8 + i * step + row * 7; if (X < -16 || X > W + 16) continue;
        const h = (i * 37 + row * 11) % 17, hop = cheer > 0 ? Math.max(0, Math.sin(time * 11 + i * 1.7 + row)) * 6 * cheer : Math.sin(time * 1.6 + i) * .6;
        const Y = gY - 2 - row * 11 - hop;
        c.fillStyle = COATS[(i * 3 + row * 5 + h) % COATS.length]; c.fillRect(X - 5, Y - 14, 10, 14);
        c.fillStyle = '#232a40'; c.fillRect(X - 4, Y, 3, 4); c.fillRect(X + 1, Y, 3, 4);
        c.fillStyle = '#f2c9a0'; c.fillRect(X - 3.5, Y - 21, 7, 7);
        c.fillStyle = COATS[(i + h) % COATS.length]; c.fillRect(X - 4, Y - 23, 8, 3); c.fillStyle = '#f4f4f0'; c.fillRect(X - 1.5, Y - 26, 3, 3);
        c.strokeStyle = COATS[(i * 3 + row * 5 + h) % COATS.length]; c.lineWidth = 2.6; c.lineCap = 'round';
        c.beginPath();
        if (cheer > .05 && (h % 4 !== 0 || cheer > .6)) { const w = Math.sin(time * 9 + i) * 3; c.moveTo(X - 4, Y - 12); c.lineTo(X - 9 + w, Y - 24); c.moveTo(X + 4, Y - 12); c.lineTo(X + 9 + w, Y - 24); }
        else if (ooh > .05) { c.moveTo(X - 4, Y - 12); c.lineTo(X - 8, Y - 17); c.lineTo(X - 4, Y - 21); c.moveTo(X + 4, Y - 12); c.lineTo(X + 8, Y - 17); c.lineTo(X + 4, Y - 21); }
        else { c.moveTo(X - 5, Y - 12); c.lineTo(X - 7, Y - 4); c.moveTo(X + 5, Y - 12); c.lineTo(X + 7, Y - 4); }
        c.stroke();
      }
    }
  }

  // a windsock on a pole, in whatever coordinates the context is in: pole base (x, y), pole height h px, dir = +1 / -1 the way the air blows
  // on screen, strength 0..1 (0 = hangs down, 1 = flies level). Four stripes, each a little more raised and fluttering.
  function windsock(c, x, y, h, dir, strength, time, sc = 1) {
    c.save(); c.lineCap = 'round';
    c.strokeStyle = '#3a4560'; c.lineWidth = Math.max(1.5, 2 * sc); c.beginPath(); c.moveTo(x, y); c.lineTo(x, y - h); c.stroke();
    const seg = h * .13, top = y - h; let px = x, py = top, a = (1 - strength) * 1.45 + .12;   // angle from straight down toward the wind
    for (let i = 0; i < 5; i++) {
      const fl = Math.sin(time * 7 + i * .9) * .16 * (.3 + strength), ang = Math.min(1.55, Math.max(.05, a + fl - i * .05 * (1 - strength) + i * .035 * strength));
      const nx = px + Math.sin(ang) * seg * dir, ny = py + Math.cos(ang) * seg, wd = (5 - i * .8) * sc;
      c.strokeStyle = i % 2 ? '#f4f4f0' : '#e8761f'; c.lineWidth = wd; c.beginPath(); c.moveTo(px, py); c.lineTo(nx, ny); c.stroke(); px = nx; py = ny;
    }
    c.restore();
  }
  S.art = { scene, sky, silhouettes, hillBody, sprite, windsock, billboards: 0 };
})();
