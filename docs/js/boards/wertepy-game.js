/* WERTEPY — the game screen: input, cameras, drawing, records and ghosts. Rules and physics: wertepy-core.js.
   Everything is composed on a 480x270 canvas with hard pixels and doubled, so the bike, ground and scenery share one pixel size.
   Saves (localStorage ark_wertepy_v1): per track the best time and the path of that ride (x, y, angle, facing every 3rd frame). */
'use strict';
(() => {
  const G = window.__wertepy = window.__wertepy || {}, KEY = 'ark_wertepy_v1', AW = 480, AH = 270, Z = .72, PAR = { sklep: 7.08, miedza: 11.12, melioranka: 7.08, dachy: 8.23, wapnica: 7.88, las: 12.88, stogi: 10.55, odpust: 13.33 };
  const PLACE = {   // scenery behind each track: [sprite, x on the track, depth 0..1 (1 = on the track line)]
    shop: [['shop', 2200, .8], ['lime', 700, .7], ['birch', 1350, .7], ['bus', 1750, .8], ['lamp', 400, .85]], windmill: [['windmill', 1150, .55], ['birch', 500, .7], ['wagon', 1950, .8], ['willow', 2500, .7]], river: [['willow', 500, .7], ['willow', 1550, .7], ['stork', 1000, .85], ['birch', 2300, .65]],
    barn: [['barn', 1100, .7], ['silo', 2100, .6], ['wagon', 350, .8], ['bale', 2850, .85]], wapnica: [['birch', 260, .7], ['bush', 1450, .85], ['birch', 1700, .6], ['bush', 2700, .85]], forest: [['spruce', 200, .7], ['spruce', 560, .6], ['birch', 800, .7], ['spruce', 1150, .65], ['spruce', 1500, .7], ['spruce', 1900, .6], ['birch', 2200, .7], ['spruce', 2600, .7]],
    field: [['bale', 300, .85], ['wagon', 950, .8], ['windmill', 1900, .5], ['bale', 1650, .85], ['silo', 2700, .5]], church: [['church', 450, .7], ['chapel', 1000, .8], ['lime', 1500, .7], ['thuja', 760, .8], ['cross', 2000, .8]],
  };
  const read = () => { try { const v = JSON.parse(localStorage.getItem(KEY)); return v && typeof v === 'object' ? v : {}; } catch (e) { return {}; } }, write = v => { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch (e) { /* private mode */ } };
  const medal = (id, t) => { const p = PAR[id]; return t <= p * 1.35 ? 3 : t <= p * 1.8 ? 2 : t <= p * 2.6 ? 1 : 0; }, MCOL = ['#8a93a8', '#cd7f32', '#d8d8e0', '#ffd21f'];

  function create(api, opts) {
    const { PL, W, H, players } = api, C = window.WERTEPY_CORE, art = G.art, snd = G.sound(), ids = C.TRACKS.map(t => t.id);
    const TX = PL ? { eggs: 'JAJKA', best: 'REKORD', crash: 'WYWROTKA!', fork: 'WIDŁY!', done: 'DOWIEZIONE!', rec: 'NOWY REKORD!', next: 'ENTER = NASTĘPNA TRASA', again: 'R = JESZCZE RAZ', back: 'WRACAJ DO WOZU!', medal: ['', 'BRĄZ', 'SREBRO', 'ZŁOTO'], wins: 'WYGRYWA', time: 'CZAS', gold: 'złoto od', turn: 'OBRÓT', gas: 'GAZ', stop: 'HAMULEC', tapN: 'PRAWA: NASTĘPNA TRASA', tapA: 'LEWA: JESZCZE RAZ', hint: ['gaz', 'hamulec', 'przechył', 'obrót'] }
      : { eggs: 'EGGS', best: 'BEST', crash: 'YOU FELL!', fork: 'PITCHFORK!', done: 'DELIVERED!', rec: 'NEW RECORD!', next: 'ENTER = NEXT TRACK', again: 'R = AGAIN', back: 'BACK TO THE CART!', medal: ['', 'BRONZE', 'SILVER', 'GOLD'], wins: 'WINS', time: 'TIME', gold: 'gold from', turn: 'TURN', gas: 'GAS', stop: 'BRAKE', tapN: 'RIGHT: NEXT TRACK', tapA: 'LEFT: AGAIN', hint: ['gas', 'brake', 'lean', 'turn'] };
    let id = ids.includes(opts.track) ? opts.track : ids[0], track, riders, clock = 0, over = null, wait = 0, saved = read(), ghost = null, backs = null; const fx = [], touches = new Map();
    const two = players.length > 1, vh = two ? AH / 2 : AH;
    const cv = document.createElement('canvas'); cv.width = AW; cv.height = AH; const c = cv.getContext('2d'); c.imageSmoothingEnabled = false;
    const heads = {}; for (const p of players) { const a = api.atlas(p.atlas); a.ready.then(() => { if (!a.img) return; const f = a.meta.frames.stand, h = Math.round(f.h * .38), k = document.createElement('canvas'), s = 17 / h; k.width = Math.round(f.w * s); k.height = 17; const x = k.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(a.img, f.x, f.y, f.w, h, 0, 0, k.width, 17); const d = x.getImageData(0, 0, k.width, 17); for (let i = 3; i < d.data.length; i += 4) d.data[i] = d.data[i] > 120 ? 255 : 0; x.putImageData(d, 0, 0); heads[p.slot] = k; }); }

    function start(tid) {
      id = tid; track = C.TRACKS.find(t => t.id === id); clock = 0; over = null; wait = 0; fx.length = 0; backs = null; ghost = !two && saved[id] && Array.isArray(saved[id].path) ? saved[id].path : null;
      riders = players.map(p => { const g = C.create({ track: id }); return { p, g, cx: g.S.bike.x, cy: g.S.bike.y - 20, crashT: 0, falls: 0, path: [], turn: false, inp: {} }; });
    }
    function input(r, ev) {
      const p = r.p, d = a => api.down(p, a); r.turn = ev.some(e => e.slot === p.slot && e.action === 'jump');
      if (p.ctrl === 'touch') { const on = k => [...touches.values()].some(t => t.k === k); r.inp = { gas: on('gas'), brake: on('stop'), l: on('l'), r: on('r'), turn: r.tapTurn }; r.tapTurn = false; return; }
      if (p.ctrl.startsWith('pad')) { const q = (navigator.getGamepads ? navigator.getGamepads() : [])[+p.ctrl.slice(3) - 1]; if (!q) { r.inp = {}; return; } const b = i => !!(q.buttons[i] && q.buttons[i].pressed), x = q.axes[0] || 0; r.inp = { gas: b(7) || b(5), brake: b(6) || b(4), l: x < -.35 || b(14), r: x > .35 || b(15), turn: r.turn }; return; }
      r.inp = { gas: d('up'), brake: d('down'), l: d('left'), r: d('right'), turn: r.turn };
    }
    function finish(r) {
      const t = r.g.S.t, old = saved[id], best = !old || t < old.t; over = { r, t, best: !two && best, medal: medal(id, t), at: 0 }; snd.play('done'); if (api.A.celebrate) api.A.celebrate();
      if (!two && best) { saved = read(); saved[id] = { t, name: r.p.name, path: r.path.slice(0, 7200) }; write(saved); }
    }
    function dust(x, y, n, col, v) { for (let i = 0; i < n; i++) { if (fx.length > 160) fx.shift(); fx.push({ x, y, vx: (Math.random() - .5) * v, vy: -Math.random() * v * .7, l: 16 + Math.random() * 18, c: col[(Math.random() * col.length) | 0] }); } }
    function update(dt, ev, phase) {
      for (let i = fx.length - 1; i >= 0; i--) { const q = fx[i]; q.x += q.vx; q.y += q.vy; q.vy += .12; if (--q.l <= 0) fx.splice(i, 1); }
      if (phase !== 'run') { for (const r of riders) cam(r, true); snd.engine(.05, false); return; }
      clock += dt; if (over) over.at += dt; let rev = -1, gas = false;
      for (const r of riders) {
        const S = r.g.S; if (over) r.inp = { brake: S.phase === 'ride' }; else input(r, ev);
        if (S.phase === 'crash') { r.crashT += dt; if (r.crashT > 1.1 && !over) { r.g.reset(); if (!two) { clock = 0; } r.path = []; r.crashT = 0; cam(r, true); continue; } }
        r.g.step(r.inp); const B = r.g.S.bike, rear = B.wheels[B.face > 0 ? 0 : 1]; if (S.phase === 'ride') { rev = Math.max(rev, Math.min(1, Math.abs(rear.w) / 44)); gas = gas || !!r.inp.gas; if (S.frame % 3 === 0) r.path.push(Math.round(B.x), Math.round(B.y), Math.round(B.a * 50), B.face); }
        if (r.inp.gas && rear.on && rear.slip > 60 && S.frame % 3 === 0) dust(rear.x, rear.y + 13, 1, ['#8a6238', '#6b4a28'], 2);
        for (const e of S.events) { if (e.k === 'egg') { snd.play(e.left ? 'egg' : 'last'); dust(e.x, e.y, 9, ['#fff3b0', '#ffffff', '#ffd21f'], 3); } else if (e.k === 'crash') { r.falls++; r.crashT = 0; snd.play('crash'); dust(e.x, e.y, 18, ['#8a6238', '#5b8c40', '#d8c79a'], 5); } else if (e.k === 'thud') { snd.play('thud'); dust(e.x, e.y + 13, 3, ['#8a6238', '#a98657'], 2.4); } else if (e.k === 'turn') snd.play('turn'); else if (e.k === 'done' && !over) finish(r); }
        cam(r, false);
      }
      snd.engine(over ? .04 : rev, gas);
    }
    function cam(r, snap) { const B = r.g.S.bike, e = track.ground, hw = AW / 2 / Z - 24, tx = Math.max(e[0][0] + hw, Math.min(e[e.length - 1][0] - hw, B.x + B.vx * .28 + B.face * 40)), ty = B.y - 14, k = snap ? 1 : .09; r.cx += (tx - r.cx) * k; r.cy += (ty - r.cy) * (snap ? 1 : .07); }
    function next() { start(ids[(ids.indexOf(id) + 1) % ids.length]); snd.play('go'); }
    function onKey(e) { if (over && over.at > .5 && (e.code === 'Enter' || e.code === 'NumpadEnter')) { next(); return true; } if (e.code === 'KeyR') { start(id); return true; } return false; }

    /* ---------------- touch: lean on the left, gas / brake / turn on the right */
    const BTN = [{ k: 'l', x: 74, y: H - 74, r: 46, t: '↶' }, { k: 'r', x: 182, y: H - 74, r: 46, t: '↷' }, { k: 'gas', x: W - 76, y: H - 84, r: 54, t: TX.gas }, { k: 'stop', x: W - 196, y: H - 62, r: 42, t: TX.stop }, { k: 'turn', x: W - 62, y: H - 192, r: 36, t: TX.turn }];
    function pointer(kind, x, y, p, e) {
      const pid = e ? e.pointerId : 1; if (kind === 'down') { if (over) { if (over.at > .6) { if (x > W / 2) next(); else start(id); } return; } const b = BTN.find(q => Math.hypot(q.x - x, q.y - y) < q.r + 12); if (!b) return; if (b.k === 'turn') { const r = riders.find(q => q.p.ctrl === 'touch'); if (r) r.tapTurn = true; } touches.set(pid, b); return; }
      if (kind === 'up') { touches.delete(pid); return; } if (touches.has(pid)) { const b = BTN.find(q => q.k !== 'turn' && Math.hypot(q.x - x, q.y - y) < q.r + 12); if (b) touches.set(pid, b); }
    }

    /* ---------------- drawing on the 480x270 canvas */
    const px = (x, y, w, h, col) => { c.fillStyle = col; c.fillRect(Math.round(x), Math.round(y), w, h); };
    function line(x0, y0, x1, y1, w, col) { const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)))), o = (w - 1) / 2; c.fillStyle = col; for (let i = 0; i <= n; i++) c.fillRect(Math.round(x0 + (x1 - x0) * i / n - o), Math.round(y0 + (y1 - y0) * i / n - o), w, w); }
    function disc(x, y, r, col) { c.fillStyle = col; x = Math.round(x); y = Math.round(y); for (let j = -r; j <= r; j++) { const w = Math.floor(Math.sqrt(r * r + r * .6 - j * j)); c.fillRect(x - w, y + j, w * 2 + 1, 1); } }
    const spr = (name, x, y, k = .5, flip) => { const q = art.S[name]; if (!q) return; const [sx, sy, sw, sh] = q.c, w = Math.round(sw * k), h = Math.round(sh * k); c.drawImage(art.scenery, sx, sy, sw, sh, Math.round(x - w / 2), Math.round(y - h), w, h); };
    function groundTile() {   // soil with stones, drawn once
      const t = document.createElement('canvas'); t.width = t.height = 64; const x = t.getContext('2d'); x.fillStyle = '#6a4527'; x.fillRect(0, 0, 64, 64); for (let i = 0; i < 90; i++) { x.fillStyle = ['#5c3a20', '#7a5230', '#54341c'][i % 3]; x.fillRect((i * 37) % 64, (i * 23 + (i >> 3) * 5) % 64, 1 + i % 3, 1); } for (let i = 0; i < 7; i++) { x.fillStyle = '#93826a'; x.fillRect((i * 29 + 5) % 60, (i * 41 + 9) % 61, 3, 2); x.fillStyle = '#b3a387'; x.fillRect((i * 29 + 5) % 60, (i * 41 + 9) % 61, 2, 1); } return c.createPattern(t, 'repeat');
    }
    const soil = groundTile();
    function shape(pts, X, Y, close) { c.beginPath(); pts.forEach((p, i) => (i ? c.lineTo(X(p[0]), Y(p[1])) : c.moveTo(X(p[0]), Y(p[1])))); if (close) c.closePath(); }
    function bike(B, X, Y, slot, lean, crashed) {
      const col = players.find(p => p.slot === slot).color, ca = Math.cos(B.a), sa = Math.sin(B.a), f = B.face, at = (x, y) => [X(B.x + (x * f) * ca - y * sa), Y(B.y + (x * f) * sa + y * ca)], L = (a, b, w, k) => line(...a, ...b, w, k);
      const lx = lean * f * 7, rear = B.wheels[f > 0 ? 0 : 1], front = B.wheels[f > 0 ? 1 : 0], rw = [X(rear.x), Y(rear.y)], fw = [X(front.x), Y(front.y)];
      for (const w of B.wheels) { const x = X(w.x), y = Y(w.y), r = Math.round(C.P.R * Z); disc(x, y, r, '#17130f'); disc(x, y, r - 1, '#2b2622'); disc(x, y, r - 4, '#d3d6de'); disc(x, y, r - 5, '#4a4e58'); for (let i = 0; i < 3; i++) { const a = w.a + i * Math.PI / 3; line(x - Math.cos(a) * (r - 5), y - Math.sin(a) * (r - 5), x + Math.cos(a) * (r - 5), y + Math.sin(a) * (r - 5), 1, '#c9ccd4'); } disc(x, y, 1, '#f4f4f4'); }
      L(at(-8, 10), rw, 2, '#4a4e58'); L(at(24, -12), fw, 2, '#c9ccd4'); L(at(-22, 0), rw, 1, '#8a8f9c');                               // swing arm, fork, shock
      L(at(-10, 9), at(11, 9), 9, '#3a3d46'); for (const q of [3, 6, 9]) L(at(-3, q), at(11, q), 1, '#aab0bc'); disc(...at(-7, 10), 3, '#8a8f9c'); L(at(8, 15), at(-14, 15), 2, '#c9ccd4'); L(at(-14, 15), at(-36, 11), 4, '#c9ccd4');       // engine, exhaust
      L(at(-24, -4), at(2, -3), 4, '#241d18'); L(at(3, -3), at(20, -7), 8, col); L(at(5, -8), at(17, -11), 1, '#ffffff'); L(at(-46, 6), at(-36, -1), 2, col); L(at(-36, -1), at(-22, 0), 2, col); L(at(24, 2), at(36, 1), 2, col); L(at(36, 1), at(45, 7), 2, col); disc(...at(28, -13), 3, '#c9ccd4'); disc(...at(30, -13), 2, '#ffe97a'); L(at(20, -6), at(24, -20), 2, '#4a4e58'); L(at(22, -20), at(17, -21), 2, '#241d18');   // seat, tank, handlebar
      L(at(-24, -8), at(-33, -5), 2, col); for (const q of [-36, -30, -24]) disc(...at(q, -17), 2, '#fffdf2'); L(at(-38, -13), at(-22, -13), 2, '#f0cf8a'); L(at(-36, -9), at(-24, -9), 4, '#d9a856'); L(at(-36, -9), at(-24, -9), 1, '#a87432');                                                          // rear rack with the basket
      const hip = at(-8 + lx * .4, -8), sh = at(-2 + lx, -25), kn = at(10, -3), ft = at(4, 11), hand = crashed ? at(12 + lx, -34) : at(18, -21);
      L(hip, kn, 3, '#2b3f73'); L(kn, ft, 3, '#23345f'); L(ft, at(9, 12), 2, '#f0f0f0'); L(hip, sh, 6, '#1f2430'); L(hip, sh, 4, col); L(at(-4 + lx, -20), hand, 2, '#e2a878'); L(sh, at(-14 + lx - Math.min(8, Math.abs(B.vx) * .02), -24), 2, '#ffd21f');   // legs, body, arm, scarf
      const h = heads[slot], hc = at(1 + lx, -35); if (h) { c.save(); c.translate(Math.round(hc[0]), Math.round(hc[1])); c.rotate(B.a); c.scale(f, 1); c.drawImage(h, -Math.round(h.width * .5), -11); c.restore(); } else disc(...hc, 6, '#e2a878');
    }
    function view(r, top) {
      const S = r.g.S, B = S.bike, g = track.ground, x0 = r.cx - AW / 2 / Z, X = x => (x - x0) * Z, y0 = r.cy - vh * .56 / Z, Y = y => top + (y - y0) * Z;
      c.save(); c.beginPath(); c.rect(0, top, AW, vh); c.clip();
      const sk = art.sky, sw = Math.round(sk.width * .5), sh = Math.round(sk.height * .5), sy = top + Math.round(vh * .5 - sh * .62 - (r.cy - 380) * .06), so = -Math.round(((x0 * .08) % sw + sw) % sw); px(0, top, AW, vh, '#6fb2e4'); for (let x = so; x < AW; x += sw) c.drawImage(sk, x, sy, sw, sh);
      px(0, sy + sh, AW, top + vh - sy - sh > 0 ? top + vh - sy - sh : 0, '#7fa650');
      const hill = (d, base, amp, col) => { c.fillStyle = col; const o = x0 * d * Z; for (let x = 0; x < AW; x += 2) { const q = (x + o) * .011, h = base + Math.sin(q) * amp + Math.sin(q * 2.3 + 1) * amp * .5; const y = Math.round(top + h - (r.cy - 380) * d * Z); c.fillRect(x, y, 2, top + vh - y); } };
      hill(.18, vh * .5, 9, '#8db36a'); hill(.32, vh * .58, 8, '#769f50');
      for (const [n, wx, d] of PLACE[track.place] || []) { const x = AW / 2 + (wx - r.cx) * Z * d; if (x < -260 || x > AW + 260) continue; spr(n, x, top + vh * .56 + (groundY(wx) - r.cy) * Z * d + 14, .34 + d * .2); }
      px(0, top, AW, vh, 'rgba(222,236,243,.5)');   // haze: the backdrop steps back, the track and the bike keep full colour
      for (const w of track.water || []) { const a = X(w[0]), b = X(w[1]), y = Y(w[2]); px(a, y, Math.ceil(b - a), 200, '#2c6fae'); for (let i = a; i < b; i += 9) px(i + Math.sin(clock * 2 + i) * 2, y + 2 + (i * 7 % 9), 4, 1, '#7fb8e8'); px(a, y, Math.ceil(b - a), 1, '#bfe0f5'); }
      c.save(); shape([[g[0][0] - 900, g[0][1] - 900], [g[0][0], g[0][1] - 900]].concat(g, [[g[g.length - 1][0], g[g.length - 1][1] - 900], [g[g.length - 1][0] + 900, -900], [g[g.length - 1][0] + 900, 2400], [g[0][0] - 900, 2400]]), X, Y, true); c.clip();   // the clip has soft edges, the turf line below covers them
      c.translate(Math.round(X(0)) % 64, Math.round(Y(0)) % 64); c.fillStyle = soil; c.fillRect(-64, -64, AW + 128, AH + 128); c.restore();
      for (const b of track.blocks || []) { if (X(b[1][0]) < -200 || X(b[0][0]) > AW + 200) continue; block(b, X, Y); }
      for (let i = 0; i + 1 < g.length; i++) turf(g[i], g[i + 1], X, Y);
      for (const f of track.forks || []) { const x = X(f[0]), y = Y(f[1]); line(x, y, x, y - 8, 2, '#8a5a2e'); line(x - 4, y - 9, x + 4, y - 9, 1, '#d8dbe2'); for (const o of [-4, 0, 4]) line(x + o, y - 9, x + o, y - 16, 1, '#f0f2f6'); if (Math.floor(clock * 3) % 2) px(x - 4 + (Math.floor(clock * 6) % 3) * 4, y - 16, 1, 1, '#ffffff'); }
      const gx = X(track.goal[0]), gy = Y(track.goal[1]); spr('wagon', gx + 26, gy + 1, .32); line(gx, gy, gx, gy - 38, 1, '#e8dcc0'); const ok = !S.left; for (let i = 0; i < 16; i++) px(gx + 1 + i, gy - 38 + Math.sin(clock * 6 + i * .5) * (i * .1), 1, 9, ok ? ((i >> 2) % 2 ? '#7cff6b' : '#ffffff') : '#8a8f9c');
      track.eggs.forEach((e, i) => { if (S.eggs[i]) return; const q = art.S.eggs.c, y = Y(e[1]) + Math.sin(clock * 3 + i) * 2; if (Math.floor(clock * 4 + i) % 4 === 0) px(X(e[0]) + 7, y - 9, 2, 2, '#ffffff'); c.drawImage(art.scenery, ...q, Math.round(X(e[0]) - 8), Math.round(y - 7), 16, 15); });
      if (ghost && !over) { const k = Math.floor(S.frame / 3) * 4; if (k + 3 < ghost.length) { const a = ghost[k + 2] / 50, B2 = { x: ghost[k], y: ghost[k + 1], a, face: ghost[k + 3], vx: 0, wheels: C.P.mount.map(m => ({ x: ghost[k] + m[0] * Math.cos(a) - m[1] * Math.sin(a), y: ghost[k + 1] + m[0] * Math.sin(a) + m[1] * Math.cos(a), a: 0 })) }; c.globalAlpha = .32; bike(B2, X, Y, r.p.slot, 0, false); c.globalAlpha = 1; } }
      for (const q of riders) if (q !== r) { c.globalAlpha = .5; bike(q.g.S.bike, X, Y, q.p.slot, q.g.S.bike.lean, q.g.S.phase === 'crash'); c.globalAlpha = 1; }
      bike(B, X, Y, r.p.slot, B.lean, S.phase === 'crash');
      for (const q of fx) px(X(q.x), Y(q.y), 2, 2, q.c);
      c.restore();
    }
    function groundY(x) { const g = track.ground; for (let i = 0; i + 1 < g.length; i++) if (x >= g[i][0] && x <= g[i + 1][0]) { const d = g[i + 1][0] - g[i][0]; return d ? g[i][1] + (g[i + 1][1] - g[i][1]) * (x - g[i][0]) / d : g[i][1]; } return g[g.length - 1][1]; }
    function turf(a, b, X, Y) {
      const x0 = X(a[0]), y0 = Y(a[1]), x1 = X(b[0]), y1 = Y(b[1]); if (Math.max(x0, x1) < -4 || Math.min(x0, x1) > AW + 4) return;
      if (Math.abs(b[0] - a[0]) < 9) { line(x0, y0, x1, y1, 2, '#4a2e18'); return; } const straw = track.place === 'field', lime = track.place === 'wapnica', col = straw ? ['#b8922f', '#e0bd55', '#f3dd8c'] : lime ? ['#a99f8c', '#d8d0be', '#f0eadb'] : ['#3c6b2a', '#5b9a3a', '#83c050'];
      line(x0, y0 + 3, x1, y1 + 3, 4, col[0]); line(x0, y0 + 1, x1, y1 + 1, 2, col[1]); const n = Math.floor((x1 - x0) / 5); for (let i = 0; i <= n; i++) { const t = (i + .3) / (n + 1), wx = Math.round(a[0] + (b[0] - a[0]) * t), h = lime ? 1 : 1 + wx % 3; px(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t - h + 1, 1, h, col[1 + wx % 2]); }
    }
    function block(b, X, Y) {
      const ys = b.map(p => p[1]), xs = b.map(p => p[0]), l = X(Math.min(...xs)), r = X(Math.max(...xs)), t = Y(Math.min(...ys)), bt = Y(Math.max(...ys)); shape(b, X, Y, true);
      if (b.length > 4) { c.fillStyle = '#d9c7a0'; c.fill(); for (let y = Y(b[0][1]) + 8; y < bt; y += 5) px(l + 7, y, r - l - 14, 1, '#bfa97d'); const mx = (l + r) / 2; px(mx - 6, bt - 24, 12, 24, '#5a3a22'); px(l + 16, bt - 26, 12, 10, '#33485e'); px(r - 28, bt - 26, 12, 10, '#33485e'); line(X(b[0][0]), Y(b[0][1]), X(b[1][0]), Y(b[1][1]), 5, '#8f3a24'); line(X(b[1][0]), Y(b[1][1]), X(b[2][0]), Y(b[2][1]), 5, '#a0432b'); line(X(b[0][0]), Y(b[0][1]) - 1, X(b[1][0]), Y(b[1][1]) - 1, 1, '#d4714f'); line(X(b[1][0]), Y(b[1][1]) - 1, X(b[2][0]), Y(b[2][1]) - 1, 1, '#d4714f'); }
      else { c.fillStyle = '#8a5a2e'; c.fill(); for (let y = t + 4; y < bt; y += 5) px(l, y, r - l, 1, '#6b4320'); for (let x = l + 14; x < r; x += 22) px(x, t, 1, bt - t, '#6b4320'); px(l, t, r - l, 2, '#c08a4e'); }
    }

    /* ---------------- text on the full-size canvas */
    const say = (g, s, x, y, col, size, al = 'left') => { g.font = `${size}px PixelifySans`; g.textAlign = al; g.fillStyle = 'rgba(12,9,6,.85)'; g.fillText(s, x + 1.5, y + 1.5); g.fillStyle = col; g.fillText(s, x, y); g.textAlign = 'left'; };
    function draw(g, phase, t) {
      riders.forEach((r, i) => view(r, i * vh)); if (two) px(0, vh - 1, AW, 2, '#17130f');
      g.imageSmoothingEnabled = false; g.drawImage(cv, 0, 0, W, H); g.imageSmoothingEnabled = true; const name = track[PL ? 'pl' : 'en'], best = saved[id];
      riders.forEach((r, i) => {
        const S = r.g.S, y = i * vh * 2, n = track.eggs.length; g.fillStyle = 'rgba(16,12,8,.55)'; g.fillRect(8, y + 8, 212, two ? 34 : 58); say(g, `${(two ? clock : S.t).toFixed(2)}`, 16, y + 33, '#fff', 24); say(g, `${TX.eggs} ${n - S.left}/${n}`, 108, y + 31, S.left ? '#fff3b0' : '#7cff6b', 16);
        if (two) say(g, r.p.name, W - 12, y + 28, r.p.color, 18, 'right'); else say(g, best ? `${TX.best} ${best.t.toFixed(2)}` : `${TX.gold} ${(PAR[id] * 1.35).toFixed(1)} s`, 16, y + 56, '#ffd21f', 14);
        if (S.phase === 'crash') say(g, S.why === 'fork' ? TX.fork : TX.crash, W / 2, y + (two ? 80 : 150), '#ff6b5e', 34, 'center'); else if (!S.left && !over && Math.abs(S.bike.x - track.goal[0]) > 260) say(g, (track.goal[0] > S.bike.x ? '' : '← ') + TX.back + (track.goal[0] > S.bike.x ? ' →' : ''), W / 2, y + 40, '#7cff6b', 18, 'center');
      });
      if (!two) say(g, `${ids.indexOf(id) + 1}/${ids.length} ${name}`, W - 14, 30, '#ffd21f', 18, 'right');
      const hy = two ? H / 2 + 61 : H; if (players[0].ctrl !== 'touch' && (phase === 'count' || !two && clock < 3.2 && !over)) { g.fillStyle = 'rgba(16,12,8,.6)'; g.fillRect(W / 2 - 270, hy - 86, 540, 50); say(g, name, W / 2, hy - 64, '#ffd21f', 19, 'center'); const p = players[0]; say(g, p.ctrl === 'kb1' ? `↑ ${TX.hint[0]}   ↓ ${TX.hint[1]}   ← → ${TX.hint[2]}   ${PL ? 'SPACJA' : 'SPACE'} ${TX.hint[3]}   R ${PL ? 'od nowa' : 'restart'}` : p.ctrl === 'kb2' ? `W ${TX.hint[0]}   S ${TX.hint[1]}   A D ${TX.hint[2]}   F ${TX.hint[3]}   R ${PL ? 'od nowa' : 'restart'}` : `RT ${TX.hint[0]}   LT ${TX.hint[1]}   ${PL ? 'gałka' : 'stick'} ${TX.hint[2]}   A ${TX.hint[3]}`, W / 2, hy - 44, '#fff', 14, 'center'); }
      if (riders.some(r => r.p.ctrl === 'touch') && !over) for (const b of BTN) { const on = [...touches.values()].some(q => q.k === b.k); g.fillStyle = on ? 'rgba(255,210,31,.8)' : 'rgba(16,12,8,.42)'; g.strokeStyle = 'rgba(255,255,255,.7)'; g.lineWidth = 3; g.beginPath(); g.arc(b.x, b.y, b.r, 0, 7); g.fill(); g.stroke(); say(g, b.t, b.x, b.y + 6, '#fff', b.t.length > 1 ? 15 : 34, 'center'); }
      if (over && over.at > .5) panel(g);
    }
    function panel(g) {
      const o = over, bw = 520, bh = two ? 170 : 210, x = (W - bw) / 2, y = 110; g.fillStyle = 'rgba(20,13,7,.93)'; g.fillRect(x, y, bw, bh); g.strokeStyle = '#ffd21f'; g.lineWidth = 3; g.strokeRect(x, y, bw, bh);
      say(g, two ? `${TX.wins} ${o.r.p.name}!` : TX.done, W / 2, y + 42, '#7cff6b', 30, 'center'); say(g, `${TX.time} ${(two ? clock - o.at : o.t).toFixed(2)} s`, W / 2, y + 82, '#fff', 26, 'center');
      if (!two) { if (o.medal) { const w = 60; g.fillStyle = MCOL[o.medal]; g.beginPath(); g.arc(W / 2 - w, y + 112, 11, 0, 7); g.fill(); say(g, TX.medal[o.medal], W / 2 - w + 20, y + 118, MCOL[o.medal], 20); } if (o.best) say(g, TX.rec, W / 2, y + 148, '#ffd21f', 18, 'center'); else if (saved[id]) say(g, `${TX.best} ${saved[id].t.toFixed(2)} s`, W / 2, y + 148, '#d8c79a', 16, 'center'); }
      const tc = riders.some(r => r.p.ctrl === 'touch'); say(g, tc ? `${TX.tapA}      ${TX.tapN}` : `${TX.next}      ${TX.again}`, W / 2, y + bh - 18, '#9fd0f0', 16, 'center');
    }
    function debug() { return { id, clock, over: over ? { t: over.t, best: over.best, medal: over.medal } : null, ghost: !!ghost, sound: snd.debug(), riders: riders.map(r => ({ x: r.g.S.bike.x, y: r.g.S.bike.y, a: r.g.S.bike.a, vx: r.g.S.bike.vx, face: r.g.S.bike.face, phase: r.g.S.phase, why: r.g.S.why, left: r.g.S.left, t: r.g.S.t, falls: r.falls })) }; }
    start(id); snd.play('tick');
    return { countLen: 1.2, menuPx: 13, update, draw, debug, pointer, onKey, go() { snd.play('go'); }, finished: () => false, results: () => players.map(p => ({ slot: p.slot, score: null })), dispose() { snd.dispose(); }, get riders() { return riders; }, start };
  }
  G.create = create; G.PAR = PAR;
})();
