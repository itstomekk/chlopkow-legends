/* ARENA GAME — input, cameras, drawing and HUD of ZADYMA and KRETOWISKO over arena-core.js (rules) and arena-maps.js (levels).
   One human: a full screen view; two: split left / right; three or four: quarters. Loaded on demand by boards/arena.js.
   Mouse, touch and gamepads are read here directly from the board canvas: the shared board framework stays unchanged for the other games. */
'use strict';
(function () {
  const G = window.__arena = window.__arena || {}, C = window.ARENA_CORE, M = window.ARENA_MAPS, W = 960, H = 540;
  const TAU = Math.PI * 2, clamp = (v, a, b) => (v < a ? a : v > b ? b : v), TEAM = ['#ff6b5e', '#5fb8ff'], F = px => `${px}px PixelifySans`;
  const hash = (x, y) => { let h = Math.imul(x, 374761393) + Math.imul(y, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  const smooth = (x, y, s) => { const X = Math.floor(x / s), Y = Math.floor(y / s), u = x / s - X, v = y / s - Y, a = hash(X, Y), b = hash(X + 1, Y), c = hash(X, Y + 1), d = hash(X + 1, Y + 1); return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v; };

  /* ---------------------------------------------------------------- terrain picture: one canvas, 1 pixel per world unit, repainted where it changes */
  function terrain(map) {
    const cv = document.createElement('canvas'); cv.width = map.w; cv.height = map.h; const cx = cv.getContext('2d'), { w, h, mat, ground } = map, krety = map.mode === 'krety';
    const solid = (x, y) => { if (x < 0 || y < 0 || x >= w || y >= h) return true; const m = mat[y * w + x]; return m === 1 || m === 2; };
    function paint(x0, y0, x1, y1) {
      x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(w, x1); y1 = Math.min(h, y1); if (x1 <= x0 || y1 <= y0) return;
      const im = cx.createImageData(x1 - x0, y1 - y0), d = im.data; let k = 0;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++, k += 4) {
        const m = mat[y * w + x], g = ground[x]; let r = 0, gr = 0, b = 0, a = 255;
        if (m === 1 || m === 2) {
          const up = !solid(x, y - 1), edge = up || !solid(x - 1, y) || !solid(x + 1, y) || !solid(x, y + 1), dep = y - g, n = smooth(x, y, 14) * .6 + smooth(x, y, 4) * .4, sp = hash(x, y);
          if (m === 2 && krety) { const q = smooth(x, y, 7); r = 92 + q * 52; gr = r - 3; b = r + 8; if ((x + (y >> 3) * 5) % 11 === 0 || y % 8 === 0) { r -= 26; gr -= 26; b -= 22; } if (up) { r += 40; gr += 40; b += 40; } }
          else {
            const t = clamp(dep / 190, 0, 1); r = 128 - t * 52 + n * 26; gr = 88 - t * 40 + n * 19; b = 54 - t * 18 + n * 14;
            if (sp > .985) { r += 34; gr += 30; b += 26; } else if (sp < .03) { r -= 24; gr -= 20; b -= 14; }
            const st = smooth(x + 900, y, 9); if (st > .8 && dep > 26) { r = 118 + sp * 16; gr = 112 + sp * 16; b = 108 + sp * 16; } else if (st > .775 && dep > 26) { r *= .6; gr *= .6; b *= .6; }   // stones with a dark rim
            if (dep >= 0 && dep < 9 + smooth(x, 3, 5) * 7) { const top = dep < 2 + hash(x, 1) * 2; r = top ? 126 : 74 + sp * 18; gr = top ? 184 : 126 + sp * 26; b = top ? 66 : 46; if (dep > 6) { r *= .72; gr *= .72; b *= .72; } }
            else if (up) { r += 38; gr += 30; b += 18; }
          }
          if (edge && !(up && dep >= 0 && dep < 4)) { r *= .5; gr *= .47; b *= .5; }
        } else if (y > g + 1) {   // a hole in the ground: the dark back wall
          const n = smooth(x, y, 10) * .7 + hash(x, y) * .3, near = solid(x, y - 3) || solid(x - 3, y) || solid(x + 3, y), t = clamp((y - g) / 26, 0, 1); r = 58 + n * 18; gr = 42 + n * 14; b = 34 + n * 12; if (near) { r *= .7; gr *= .7; b *= .7; }
          r += (1 - t) * 26; gr += (1 - t) * 22; b += (1 - t) * 18; a = Math.round(255 * clamp((y - g) / 10, 0, 1));
        } else a = 0;
        d[k] = r; d[k + 1] = gr; d[k + 2] = b; d[k + 3] = a;
      }
      cx.putImageData(im, x0, y0);
    }
    paint(0, 0, w, h); return { cv, paint };
  }

  /* ---------------------------------------------------------------- the board game object */
  function create(api, mode, opts) {
    const { PL, players, A } = api, krety = mode === 'krety', art = G.art, cvs = document.getElementById('board-canvas');
    const tune = G.tune || {}, seed = Number.isFinite(tune.seed) ? tune.seed : (Math.random() * 2 ** 31) >>> 0, pool = M.LIST.filter(m => m.mode === mode);
    const mapId = opts.map && opts.map !== 'random' ? opts.map : pool[seed % pool.length].id, map = M.build(mapId, art.meta, seed), rules = krety ? 'dm' : opts.rules || 'dm', skill = { easy: .15, normal: .5, hard: .9 }[opts.skill] ?? .5;
    // extra computer fighters beyond the four lobby rows
    const all = players.map(p => ({ ...p })), roster = A.board ? A.board.roster() : [], taken = new Set(all.map(p => p.char)), COL = ['#ff9a3d', '#c78bff', '#59e0c5', '#f48fb1'], extra = krety ? 0 : +opts.bots || 0;
    for (let i = 0; i < extra; i++) { const r = roster.find(q => !taken.has(q.id)) || roster[i % Math.max(1, roster.length)]; if (!r) break; taken.add(r.id); all.push({ slot: -1, cpu: true, name: r.name, atlas: r.atlas, char: r.id, color: COL[i % 4], tag: 'CPU', arm: C.Z[(seed + i * 3) % C.Z.length].id }); api.atlas(r.atlas); }
    const team = all.map((p, i) => i % 2), R = C.rng(seed ^ 0x55), kit = () => { const L = C.K.map((_, i) => i); const out = []; while (out.length < 5) out.push(L.splice((R() * L.length) | 0, 1)[0]); return out; };
    const kits = { classic: ['dubeltowka', 'gwozdziarka', 'bazuka', 'sloiki', 'kura'], heavy: ['bazuka', 'buraki', 'dzik', 'sztucer', 'miny'], close: ['pila', 'opalarka', 'dubeltowka', 'gnoj', 'sloiki'] };
    const g = C.create({ mode, map, seed, rules, limit: +opts.limit || undefined, time: 60 * 60 * (+opts.time || 5), players: all.map((p, i) => ({ cpu: p.cpu, skill: p.cpu ? clamp(skill + (R() - .5) * .16, 0, 1) : .5, team: team[i], weapon: krety ? null : p.arm && p.arm !== 'random' ? p.arm : C.Z[(R() * C.Z.length) | 0].id, weapons: krety ? kits[p.arm] || kit() : null })) });
    const S = g.S, T = terrain(map), snd = G.sound(), calm = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
    const color = i => (g.teams ? TEAM[S.actors[i].team] : all[i].color), humans = all.map((p, i) => ({ p, i })).filter(q => !q.p.cpu);
    const spect = humans.length === 0, views = (humans.length ? humans : [{ p: all[0], i: 0 }]).map((q, k, L) => { const n = L.length, two = n > 1, four = n > 2; return { ...q, x: two && k % 2 ? W / 2 : 0, y: four && k > 1 ? H / 2 : 0, w: two ? W / 2 : W, h: four ? H / 2 : H, z: four ? 1.15 : two ? 1.5 : 1.9, cx: S.actors[q.i].x, cy: S.actors[q.i].y - 40, shake: 0, mx: 0, my: 0 }; });
    const TX = PL ? { dead: s => `WRACASZ ZA ${s}`, pick: 'BROŃ PO POWROCIE', chg: 'ZMIEŃ', reload: 'ŁADUJĘ', time: 'CZAS', left: 'DO', over: 'KONIEC!', wins: 'WYGRYWA', draw: 'REMIS', teams: ['CZERWONI', 'NIEBIESCY'], red: 'WYGRYWAJĄ CZERWONI', blue: 'WYGRYWAJĄ NIEBIESCY', frags: 'TRAFIENI', deaths: 'WPADKI', caps: 'KOGUTY', steal: 'MA KOGUTA!', cap: 'KOGUT ZDOBYTY!', back: 'KOGUT WRÓCIŁ', self: 'SAM SIĘ ZAŁATWIŁ', streak: ['', '', 'DWÓCH Z RZĘDU', 'TRZECH Z RZĘDU!', 'POSTRACH WSI!', 'SOŁTYS SIĘ BOI!'], again: 'ENTER / R: JESZCZE RAZ     ESC: MENU', rot: 'Obróć telefon poziomo.', bimber: 'BIMBER: PODWÓJNA SIŁA', got: 'MASZ', carry: 'ZANIEŚ KOGUTA DO SIEBIE' }
      : { dead: s => `BACK IN ${s}`, pick: 'WEAPON AFTER RETURN', chg: 'CHANGE', reload: 'LOADING', time: 'TIME', left: 'TO', over: 'TIME!', wins: 'WINS', draw: 'DRAW', teams: ['REDS', 'BLUES'], red: 'REDS WIN', blue: 'BLUES WIN', frags: 'KNOCKOUTS', deaths: 'DOWNS', caps: 'ROOSTERS', steal: 'HAS THE ROOSTER!', cap: 'ROOSTER CAPTURED!', back: 'ROOSTER IS BACK', self: 'DID IT TO HIMSELF', streak: ['', '', 'TWO IN A ROW', 'THREE IN A ROW!', 'TERROR OF THE VILLAGE!', 'THE MAYOR IS SCARED!'], again: 'ENTER / R: AGAIN     ESC: MENU', rot: 'Turn the phone sideways.', bimber: 'MOONSHINE: DOUBLE POWER', got: 'YOU GOT', carry: 'BRING THE ROOSTER HOME' };
    const wname = d => (PL ? d.pl : d.en);
    let time = 0, endT = 0, slow = 0, started = false, banner = null, disposed = false; const note = views.map(() => null);

    /* ---------------- input */
    const inp = all.map(() => ({ aim: 0 })), mouse = { on: false, x: W / 2, y: H / 2, fire: false, alt: false, wheel: 0 }, touches = new Map();
    const mouseMan = humans.find(q => q.p.ctrl === 'kb1'), touchMan = humans.find(q => q.p.ctrl === 'touch');
    const pos = e => { const r = cvs.getBoundingClientRect(), d = cvs.width / r.width, k = Math.min(cvs.width / W, cvs.height / H); return [((e.clientX - r.left) * d - (cvs.width - W * k) / 2) / k, ((e.clientY - r.top) * d - (cvs.height - H * k) / 2) / k]; };
    const view = i => views.find(v => v.i === i);
    const BTN = () => { const v = touchMan && view(touchMan.i); if (!v) return []; const y = v.y + v.h; return krety ? [{ k: 'jump', x: v.x + v.w - 190, y: y - 44, r: 28, t: PL ? 'SKOK' : 'JUMP' }, { k: 'rope', x: v.x + v.w - 250, y: y - 92, r: 28, t: PL ? 'LINA' : 'ROPE' }, { k: 'swap', x: v.x + v.w - 40, y: y - 205, r: 26, t: PL ? 'BROŃ' : 'ARMS' }] : [{ k: 'jet', x: v.x + v.w - 200, y: y - 44, r: 32, t: PL ? 'ODRZUT' : 'JET' }, { k: 'nade', x: v.x + v.w - 40, y: y - 205, r: 26, t: PL ? 'SŁOIK' : 'JAR' }, { k: 'swap', x: v.x + v.w - 110, y: y - 205, r: 26, t: PL ? 'BROŃ' : 'ARMS' }]; };
    function onDown(e) {
      const [x, y] = pos(e); if (e.pointerType === 'mouse' && mouseMan) { mouse.on = true; mouse.x = x; mouse.y = y; if (e.button === 0) mouse.fire = true; if (e.button === 2) mouse.alt = true; e.preventDefault(); return; }
      if (!touchMan) return; e.preventDefault(); try { cvs.setPointerCapture(e.pointerId); } catch (q) { /* synthetic */ } const b = BTN().find(q => Math.hypot(q.x - x, q.y - y) < q.r + 8), v = view(touchMan.i);
      touches.set(e.pointerId, { kind: b ? b.k : x < v.x + v.w * .42 ? 'move' : 'aim', x0: x, y0: y, x, y });
    }
    function onMove(e) { const [x, y] = pos(e); if (e.pointerType === 'mouse' && mouseMan) { mouse.on = true; mouse.x = x; mouse.y = y; return; } const t = touches.get(e.pointerId); if (t) { t.x = x; t.y = y; e.preventDefault(); } }
    function onUp(e) { if (e.pointerType === 'mouse' && mouseMan) { if (e.button === 0) mouse.fire = false; if (e.button === 2) mouse.alt = false; return; } touches.delete(e.pointerId); }
    const onWheel = e => { mouse.wheel += Math.sign(e.deltaY); e.preventDefault(); }, onBlur = () => { mouse.fire = mouse.alt = false; touches.clear(); };
    const LIS = [['pointerdown', onDown], ['pointermove', onMove], ['pointerup', onUp], ['pointercancel', onUp], ['wheel', onWheel]]; for (const [k, f] of LIS) cvs.addEventListener(k, f, { passive: false }); window.addEventListener('blur', onBlur);
    if (mouseMan) cvs.style.cursor = 'none';
    const badge = document.getElementById('dev-badge'); if (badge) badge.style.display = 'none';   // it would cover the health bar
    function assist(a, dir) {   // players without a pointer: aim at the nearest fighter in sight, otherwise ahead
      let e = null, bd = 430; for (const b of S.actors) { if (!b.alive || b === a || g.teams && b.team === a.team) continue; const d = Math.hypot(b.x - a.x, b.y - a.y); if (d < bd && !g.ray(a.x, a.y - 16, b.x, b.y - 13)) { bd = d; e = b; } }
      const d = a.arms[a.cur].def, sp = d.speed || 20, t = Math.min(50, bd / sp), gr = d.kind === 'bullet' ? .135 : d.kind === 'saw' ? 0 : .12, want = e ? Math.atan2(e.y - 13 - .5 * gr * t * t - a.y + 16, e.x + e.vx * t * .7 - a.x) : dir ? (dir > 0 ? -.03 : Math.PI + .03) : a.face > 0 ? -.03 : Math.PI + .03;
      let q = want - a.aim; while (q > Math.PI) q -= TAU; while (q < -Math.PI) q += TAU; return a.aim + clamp(q, -.2, .2);
    }
    function read(q, ev) {
      const a = S.actors[q.i], p = q.p, o = inp[q.i], dn = k => api.down(p, k) || ev.some(e => e.slot === p.slot && e.action === k), v = view(q.i); for (const k in o) if (k !== 'aim') o[k] = false;
      if (p.ctrl === 'touch') {
        let aimT = null; for (const t of touches.values()) {
          if (t.kind === 'move') { const dx = t.x - t.x0, dy = t.y - t.y0; o.l = dx < -12; o.r = dx > 12; if (!krety) { o.u = dy < -26; o.d = dy > 30; } else if (dy < -40) o.u = true; if (Math.hypot(dx, dy) > 60) { const k = 60 / Math.hypot(dx, dy); t.x0 = t.x - dx * k; t.y0 = t.y - dy * k; } }
          else if (t.kind === 'aim') aimT = t; else if (t.kind === 'jump') o.u = true; else o[t.kind] = true;
        }
        if (aimT && Math.hypot(aimT.x - aimT.x0, aimT.y - aimT.y0) > 10) { o.aim = Math.atan2(aimT.y - aimT.y0, aimT.x - aimT.x0); o.fire = Math.hypot(aimT.x - aimT.x0, aimT.y - aimT.y0) > 26; } else o.aim = krety && !aimT ? (o.l || o.r ? (Math.cos(a.aim) < 0) !== !!o.l ? (o.l ? Math.PI : 0) : a.aim : a.aim) : assist(a, (o.r ? 1 : 0) - (o.l ? 1 : 0)); return;
      }
      if (p.ctrl.startsWith('pad')) {
        const gp = (navigator.getGamepads ? navigator.getGamepads() : [])[+p.ctrl.slice(3) - 1]; if (!gp) return; const b = i => !!(gp.buttons[i] && gp.buttons[i].pressed), ax = i => gp.axes[i] || 0;
        o.l = ax(0) < -.35 || b(14); o.r = ax(0) > .35 || b(15); o.u = b(0) || !krety && ax(1) < -.6; o.d = ax(1) > .6 || b(13); o.fire = b(7) || b(2); o.jet = o.rope = b(6); o.nade = b(5) || b(1); o.swap = b(3); o.swapBack = b(4); o.aim = Math.hypot(ax(2), ax(3)) > .3 ? Math.atan2(ax(3), ax(2)) : krety ? (o.l || o.r ? Math.atan2(Math.abs(ax(1)) > .3 ? ax(1) : 0, ax(0) || (o.l ? -1 : 1)) : a.aim) : assist(a, (o.r ? 1 : 0) - (o.l ? 1 : 0)); return;
      }
      o.l = dn('left'); o.r = dn('right'); o.fire = dn('fire'); o.swap = dn('swap');
      const dir = (o.r ? 1 : 0) - (o.l ? 1 : 0), useMouse = q === mouseMan && mouse.on;
      if (krety) { o.u = dn('jump'); o.rope = dn('rope'); } else { o.u = dn('up'); o.d = dn('down'); o.jet = dn('jet'); o.nade = dn('nade'); }
      if (useMouse) { const px = v.x + v.w / 2 + (a.x - v.cx) * v.z, py = v.y + v.h / 2 + (a.y - 16 - v.cy) * v.z; o.aim = Math.atan2(mouse.y - py, mouse.x - px); o.fire = o.fire || mouse.fire; if (krety) o.rope = o.rope || mouse.alt; else o.jet = o.jet || mouse.alt; if (mouse.wheel) { if (mouse.wheel > 0) o.swap = true; else o.swapBack = true; mouse.wheel = 0; } }
      else if (krety && q !== mouseMan) { let s = Math.asin(clamp(Math.sin(a.aim), -1, 1)); if (dn('up')) s -= .045; if (dn('down')) s += .045; s = clamp(s, -1.45, 1.45); const f = dir || a.face; o.aim = f > 0 ? s : Math.PI - s; }
      else o.aim = assist(a, dir);
    }

    /* ---------------- particles and wrecks (preallocated) */
    const NP = 620, P = Array.from({ length: NP }, () => ({ l: 0 })); let pi = 0;
    function part(x, y, vx, vy, l, s, c, gr = .06, kind = 0) { const p = P[pi = (pi + 1) % NP]; p.x = x; p.y = y; p.vx = vx; p.vy = vy; p.l = p.m = l; p.s = s; p.c = c; p.g = gr; p.k = kind; }
    const rr = (a, b) => a + Math.random() * (b - a), dead = [], rings = [];
    function events() {
      for (const e of S.events) {
        let vol = 0, pan = 0; for (const v of views) { const dx = e.x - v.cx, d = Math.hypot(dx, e.y - v.cy), q = clamp(1.15 - d / 620, 0, 1); if (q > vol) { vol = q; pan = clamp(dx / 420, -1, 1); } }
        if (e.x === undefined) vol = 1; snd.play(e.k, e, vol * vol, pan);
        if (e.k === 'boom') { rings.push({ x: e.x, y: e.y, r: e.r, t: 0 }); const n = Math.round(e.r * .8); for (let i = 0; i < n; i++) { const an = rr(0, TAU), v = rr(.6, 4.6); part(e.x, e.y, Math.cos(an) * v, Math.sin(an) * v - 1, rr(18, 46), rr(1.5, 4), ['#ffe08a', '#ff9a3d', '#e2552b', '#6b5a4c'][(Math.random() * 4) | 0], .07); } for (let i = 0; i < 10; i++) part(e.x + rr(-9, 9), e.y + rr(-9, 9), rr(-.6, .6), rr(-1.1, -.1), rr(50, 90), rr(6, 12), '#5a544e', -.004, 1); for (const v of views) v.shake = Math.max(v.shake, clamp(1.2 - Math.hypot(e.x - v.cx, e.y - v.cy) / 380, 0, 1) * e.r * .14); }
        else if (e.k === 'spark') for (let i = 0; i < 4; i++) part(e.x, e.y, rr(-1.3, 1.3), rr(-1.8, .2), rr(8, 18), rr(1, 2), e.m === 1 ? '#8a6238' : '#e8dcc0'); else if (e.k === 'dig' || e.k === 'splat') for (let i = 0; i < 9; i++) part(e.x + rr(-5, 5), e.y + rr(-5, 5), rr(-1.5, 1.5), rr(-2.2, 0), rr(16, 34), rr(1.5, 3), Math.random() < .5 ? '#7a5230' : '#5d3d24');
        else if (e.k === 'hurt') { const n = Math.min(7, 1 + e.n / 9); for (let i = 0; i < n; i++) part(e.x, e.y, rr(-1.5, 1.5), rr(-2, .3), rr(14, 30), rr(1.5, 2.6), Math.random() < .6 ? '#d8433a' : '#fff1c9'); const q = view(e.i); if (q) q.shake = Math.max(q.shake, Math.min(4, e.n * .06)); }
        else if (e.k === 'die') { const a = S.actors[e.i]; dead.push({ i: e.i, x: e.x, y: e.y, vx: clamp(e.vx, -4, 4), vy: Math.min(-1.4, e.vy - 1.6), t: 0, face: a.face, ground: false }); if (dead.length > 14) dead.shift(); for (let i = 0; i < 16; i++) part(e.x, e.y - 12, rr(-2.2, 2.2), rr(-3, .4), rr(30, 60), rr(1.6, 3), ['#d8433a', '#ffffff', '#f0d9a0'][(Math.random() * 3) | 0], .05, 2); const k = e.by; if (k >= 0 && e.streak > 1) { const q = views.findIndex(v => v.i === k); if (q >= 0) note[q] = { s: TX.streak[Math.min(5, e.streak)], t: 110, c: '#ffd21f' }; } }
        else if (e.k === 'jet') { const a = S.actors[e.i]; part(a.x - a.face * 6, a.y - 8, a.vx * .4 + rr(-.4, .4), rr(1, 2.4), rr(12, 22), rr(2, 4), Math.random() < .5 ? '#ffd35a' : '#ff8a2b', 0); part(a.x - a.face * 6, a.y - 6, rr(-.4, .4), rr(.4, 1.2), rr(26, 44), rr(3, 6), '#cfcabf', -.01, 1); }
        else if (e.k === 'pick') { const q = views.findIndex(v => v.i === e.i); if (q >= 0) note[q] = e.kind === 'bimber' ? { s: TX.bimber, t: 130, c: '#9ff0c8' } : e.w ? { s: `${TX.got}: ${wname(C.K.find(k => k.id === e.w))}`, t: 110, c: '#9fd0f0' } : null; for (let i = 0; i < 8; i++) part(e.x, e.y - 6, rr(-1, 1), rr(-1.6, -.2), 24, 2, '#fff3b0', 0); }
        else if (e.k === 'steal') banner = { s: `${all[e.i].name} ${TX.steal}`, t: 110, c: TEAM[S.actors[e.i].team] }; else if (e.k === 'cap') banner = { s: TX.cap, t: 150, c: TEAM[e.team] }; else if (e.k === 'back') banner = { s: TX.back, t: 90, c: TEAM[e.team] }; else if (e.k === 'land') for (let i = 0; i < 5; i++) part(e.x + rr(-6, 6), e.y, rr(-1, 1), rr(-.8, -.1), rr(12, 24), rr(2, 4), '#b9a88a', -.005, 1);
      }
      for (const [a, b, c, d] of S.dirty) T.paint(a - 4, b - 4, c + 4, d + 4);
    }
    function fx() {
      for (const p of P) if (p.l > 0) { p.l--; p.vy += p.g; p.x += p.vx; p.y += p.vy; if (p.k !== 1 && p.g > 0 && g.hard(p.x, p.y)) { p.vx *= .4; p.vy = 0; p.y -= 1; } if (p.k === 2) p.vx = p.vx * .97 + Math.sin(p.l * .2) * .05; }
      for (const r of rings) r.t++; while (rings.length && rings[0].t > 22) rings.shift();
      for (const d of dead) { d.t++; if (!d.ground) { d.vy += .08; let n = Math.ceil(Math.abs(d.vy)); const s = Math.sign(d.vy); while (n-- > 0) { if (g.hard(d.x, d.y + s)) { if (s > 0) d.ground = true; d.vy = 0; break; } d.y += s; } if (!g.hard(d.x + d.vx, d.y - 6)) d.x += d.vx; } else if (!g.hard(d.x, d.y + 1)) d.ground = false; } while (dead.length && dead[0].t > 300) dead.shift();
      for (const s of S.shots) { if (s.w.kind === 'shell' && S.t % 2 === 0) part(s.x, s.y, rr(-.2, .2), rr(-.2, .2), rr(18, 32), rr(2, 4), '#d8d3c8', -.006, 1); }
    }
    function follow(dt) {
      for (const v of views) {
        let a = S.actors[v.i]; if (spect && S.phase === 'play') { if (!a.alive || S.t % 480 === 0) { const L = S.actors.filter(q => q.alive).sort((p, q) => p.shotT - q.shotT); if (L[0]) { v.i = L[0].i; a = L[0]; } } }
        let tx = a.x, ty = a.y - 26; if (!a.alive) { const d = dead.filter(q => q.i === v.i).pop(); if (d && a.respawn > 20) { tx = d.x; ty = d.y - 26; } }
        else if (mouseMan && mouseMan.i === v.i && mouse.on) { tx += (mouse.x - v.x - v.w / 2) / v.z * .42; ty += (mouse.y - v.y - v.h / 2) / v.z * .42; } else { tx += Math.cos(a.aim) * 44; ty += Math.sin(a.aim) * 30; }
        const hw = v.w / 2 / v.z, hh = v.h / 2 / v.z; tx = clamp(tx, hw, map.w - hw); ty = clamp(ty, hh - 190, map.h - hh); const k = 1 - Math.pow(.0008, dt); v.cx += (tx - v.cx) * k; v.cy += (ty - v.cy) * k; v.shake *= .86;
      }
    }
    function update(dt, ev, phase) {
      time += dt; if (phase === 'done') { fx(); return; }
      if (phase === 'count') { follow(dt * 3); return; }
      for (const q of humans) read(q, ev);
      slow++; if (S.phase === 'over') { endT += dt; if (endT < 1.6 && slow % 3) { follow(dt); return; } }
      g.step(inp); events(); fx(); follow(dt); snd.beds(S.actors.some(a => a.alive && a.jetting && views.some(v => Math.hypot(a.x - v.cx, a.y - v.cy) < 330)) ? 1 : 0);
      for (let i = 0; i < note.length; i++) if (note[i] && --note[i].t <= 0) note[i] = null; if (banner && --banner.t <= 0) banner = null;
    }

    /* ---------------- drawing: the world of one view */
    const sprite = (c, n, x, y, w, h, flip) => { const q = art.meta.scenery[n].c; if (flip) { c.save(); c.translate(x + w, y); c.scale(-1, 1); c.drawImage(art.scenery, q[0], q[1], q[2], q[3], 0, 0, w, h); c.restore(); } else c.drawImage(art.scenery, q[0], q[1], q[2], q[3], x, y, w, h); };
    const mid = (c, n, x, y, hgt, rot = 0, flip = false) => { const q = art.meta.scenery[n], k = hgt / q.h; c.save(); c.translate(x, y); if (rot) c.rotate(rot); if (flip) c.scale(-1, 1); c.drawImage(art.scenery, q.c[0], q.c[1], q.c[2], q.c[3], -q.w * k / 2, -hgt / 2, q.w * k, hgt); c.restore(); };
    function special(c, s) {
      if (s.n === 'crypt' || s.n === 'cellar') {
        const crypt = s.n === 'crypt'; c.fillStyle = crypt ? '#4b4652' : '#5a4636'; c.fillRect(s.x, s.y, s.w, s.h); c.fillStyle = 'rgba(0,0,0,.18)'; for (let y = 0; y < s.h; y += 9) for (let x = (y / 9 % 2) * 10; x < s.w; x += 20) c.fillRect(s.x + x, s.y + y, 1, 9), c.fillRect(s.x + x, s.y + y, 20, 1);
        const n = Math.max(2, Math.round(s.w / 62)); for (let i = 0; i < n; i++) { const x = s.x + (i + .5) * s.w / n; if (crypt) { c.fillStyle = '#2c2833'; c.beginPath(); c.arc(x, s.y + s.h * .5, 13, Math.PI, 0); c.fill(); c.fillRect(x - 13, s.y + s.h * .5, 26, s.h * .5); c.fillStyle = '#7a6a55'; c.fillRect(x - 9, s.y + s.h - 13, 18, 7); c.fillStyle = '#c9a45a'; c.fillRect(x - 1, s.y + s.h - 12, 2, 5); c.fillRect(x - 3, s.y + s.h - 11, 6, 1.5); } else { c.fillStyle = '#3b2b1e'; c.fillRect(x - 24, s.y + 16, 48, 2); c.fillRect(x - 24, s.y + 32, 48, 2); for (let k = 0; k < 6; k++) { mid(c, k % 3 ? 'jar' : 'milk', x - 19 + k * 7.6, s.y + 11.5, 9); mid(c, k % 2 ? 'jar' : 'bimber', x - 19 + k * 7.6, s.y + 27.5, 9); } } }
        const f = .75 + Math.sin(time * 9 + s.x) * .08; for (let i = 0; i <= n; i += 2) { const x = s.x + 6 + i * (s.w - 12) / n, gr = c.createRadialGradient(x, s.y + 16, 1, x, s.y + 16, 42); gr.addColorStop(0, `rgba(255,196,96,${.5 * f})`); gr.addColorStop(1, 'rgba(255,170,60,0)'); c.fillStyle = gr; c.fillRect(x - 42, s.y, 84, Math.min(58, s.h)); c.fillStyle = '#ffe9a8'; c.fillRect(x - 1, s.y + 13, 2, 4); c.fillStyle = '#e8e0cc'; c.fillRect(x - 1.5, s.y + 17, 3, 6); }
      } else if (s.n === 'brick') { for (let x = s.x0; x < s.x1; x += 2) { const y = map.ground[x], pil = (x - s.x0) % 44 < 8 || x > s.x1 - 9, u = (x - s.x0) % 44; for (let k = 0; k < s.hgt; k += 4) { if (s.open && !pil && k > 3 && k < s.hgt - 4 && ((u >> 2) + (k >> 2)) % 2) continue; const o = ((k / 4) % 2) * 5; c.fillStyle = (x - s.x0 + o) % 10 < 2 ? '#7d4a3a' : hash(((x + o) / 10) | 0, k) > .5 ? '#b5533c' : '#a34731'; c.fillRect(x, y - s.hgt + k, 2, 3.2); c.fillStyle = '#7d4a3a'; c.fillRect(x, y - s.hgt + k + 3.2, 2, .8); } if (pil) { c.fillStyle = '#a34731'; c.fillRect(x, y - s.hgt - 4, 2, 5); } c.fillStyle = pil ? '#c9c4bc' : '#8f8a86'; c.fillRect(x, y - s.hgt - (pil ? 6 : 2), 2, 3); } }
      else if (s.n === 'bridge') { c.fillStyle = '#6d4a2c'; c.fillRect(s.x, s.y, s.w, 5); c.fillStyle = '#8f6338'; for (let x = 0; x < s.w; x += 9) c.fillRect(s.x + x, s.y, 8, 3); c.fillStyle = '#59391f'; for (let x = 14; x < s.w; x += 58) { c.fillRect(s.x + x, s.y - 22, 3, 22); c.fillRect(s.x + x, s.y + 5, 4, 20); } c.fillRect(s.x + 8, s.y - 20, s.w - 16, 2.5); }
      else if (s.n === 'water') { c.fillStyle = 'rgba(66,120,140,.62)'; for (let x = 0; x < s.w; x += 2) { const bed = map.ground[Math.min(map.w - 1, s.x + x)], top = s.y + Math.sin(x * .09 + time * 2) * 1.3; if (bed > top) c.fillRect(s.x + x, top, 2, bed - top); } c.fillStyle = 'rgba(220,240,240,.5)'; for (let x = 0; x < s.w; x += 34) { const X = s.x + x + Math.sin(time + x) * 5, Y = s.y + 5 + (x % 3) * 4; if (map.ground[Math.round(X)] > Y + 1 && map.ground[Math.round(X + 12)] > Y + 1) c.fillRect(X, Y, 12, 1); } }
      else if (s.n === 'nest') { const m = s.x + s.w / 2; c.fillStyle = '#8b8a88'; c.fillRect(m - 4, s.y + 10, 8, s.h - 10); c.fillStyle = '#6a6966'; c.fillRect(m + 1, s.y + 10, 3, s.h - 10); c.strokeStyle = '#6a6966'; c.lineWidth = 3; c.beginPath(); c.moveTo(m, s.y + 44); c.lineTo(m - 30, s.y + 12); c.moveTo(m, s.y + 44); c.lineTo(m + 30, s.y + 12); c.stroke(); mid(c, 'stork', m + 16, s.y - 15, 34); c.fillStyle = '#5b4128'; c.beginPath(); c.moveTo(s.x, s.y); c.lineTo(s.x + s.w, s.y); c.lineTo(s.x + s.w - 14, s.y + 15); c.lineTo(s.x + 14, s.y + 15); c.fill(); c.strokeStyle = '#8a6a42'; c.lineWidth = 1; for (let i = 0; i < 26; i++) { const x = s.x + 4 + hash(i, 1) * (s.w - 8); c.beginPath(); c.moveTo(x - 8, s.y + 2 + hash(i, 2) * 8); c.lineTo(x + 8, s.y + 1 + hash(i, 3) * 8); c.stroke(); } }
      else if (s.n === 'beetrow') { const y = s.y + 1; c.fillStyle = '#4f8f3c'; for (const q of [-4, -1.5, 1, 3.4]) c.fillRect(s.x + q, y - 8 - (q > 0 ? 2 : 0), 1.8, 9); c.fillStyle = '#9b2a52'; c.fillRect(s.x - 2.5, y - 1, 5, 3); }
    }
    function platforms(c, x0, x1, y0, y1) {   // branches, lofts and ledges that are not a roof get a visible plank
      for (const q of planks) { if (q[1] < x0 || q[0] > x1 || q[2] < y0 || q[2] > y1) continue;
        if (q[3] === 'church') { c.fillStyle = '#8d8a86'; c.fillRect(q[0], q[2] + 2, q[1] - q[0], 2); c.fillStyle = '#f7f4ec'; c.fillRect(q[0], q[2], q[1] - q[0], 2); c.fillStyle = '#d9d4c8'; for (let x = q[0] + 2; x < q[1] - 3; x += 6) c.fillRect(x, q[2] + 4, 3, 2.5); continue; }   // a cornice with dentils, like the real ones
        if (q[3] === 'tree') { c.fillStyle = '#3a2a1a'; c.fillRect(q[0] + 4, q[2] + 1, q[1] - q[0] - 8, 3); for (let x = q[0]; x < q[1] - 3; x += 5) { const h0 = hash(x, q[2]), h1 = hash(q[2], x), dy = Math.floor(h1 * 4); c.fillStyle = '#23501f'; c.fillRect(x, q[2] + 2 + dy, 7, 5); c.fillStyle = h0 < .5 ? '#3f7d2f' : '#4f9238'; c.fillRect(x, q[2] + dy, 6, 4); c.fillStyle = '#86bb4c'; c.fillRect(x + 1, q[2] + (dy > 1 ? dy : 0), 3, 1); } continue; }   // a leafy bough
        c.fillStyle = '#4b321d'; c.fillRect(q[0], q[2], q[1] - q[0], 4); c.fillStyle = '#a87a48'; c.fillRect(q[0], q[2], q[1] - q[0], 1.6); c.fillStyle = 'rgba(40,24,12,.55)'; for (let x = q[0] + 13; x < q[1] - 2; x += 15) c.fillRect(x, q[2], 1, 4); }
    }
    const planks = []; {   // level runs of platform pixels that are not on a sprite's roof line
      const { w, h, mat } = map, roofs = map.scenery.filter(s => art.meta.scenery[s.n] && art.meta.scenery[s.n].top); for (let y = 1; y < h; y++) for (let x = 0; x < w; x++) { if (mat[y * w + x] !== 4 || mat[(y - 1) * w + x] === 4) continue; let e = x; while (e < w && mat[y * w + e] === 4 && mat[(y - 1) * w + e] !== 4) e++; const len = e - x, cx = x + len / 2;
        const roof = roofs.some(s => { if (cx < s.x || cx > s.x + s.w) return false; const T0 = art.meta.scenery[s.n].top, n = T0.length, i = clamp(Math.floor((cx - s.x) / s.w * n), 0, n - 1), t = T0[s.flip ? n - 1 - i : i] * s.h / art.meta.scenery[s.n].h; return Math.abs(s.y + s.h - t - y) < 7; }), bridge = map.scenery.some(s => (s.n === 'bridge' || s.n === 'nest') && Math.abs(s.y - y) < 4 && cx > s.x && cx < s.x + s.w); if (len > 20 && !roof && !bridge) { const on = L => map.scenery.some(s => L.includes(s.n) && cx > s.x && cx < s.x + s.w && y > s.y && y < s.y + s.h); planks.push([x, e, y, on(['church']) ? 'church' : on(['lime', 'birch', 'spruce', 'willow']) ? 'tree' : '']); } x = e; } }
    const LEG = { run: ['run1', 'walk1', 'run2', 'walk2'], walk: ['walk1', 'stand', 'walk2', 'stand'] };
    function weapon(c, d, x, y, ang, k = 1) { const n = art.meta.weapons.order[d.art], q = art.meta.weapons.cells[n], w = q[2] / 2 * k, h = q[3] / 2 * k; c.save(); c.translate(x, y); c.rotate(ang); if (Math.cos(ang) < 0) c.scale(1, -1); c.drawImage(art.weapons, q[0], q[1], q[2], q[3], -w * .3, -h * .5, w, h); c.restore(); }
    const THING = { sloiki: 'jar', buraki: 'beet', kura: 'hen', dzik: 'boar', miny: 'mine' };
    function fighter(c, a, v) {
      if (!a.alive || a.shield > 0 && S.t % 8 < 3) return; const p = all[a.i], L = LEG[krety ? 'walk' : 'run'], sc = .27, moving = Math.abs(a.vx) > .35;
      let fr = 'stand'; if (!a.ground) fr = 'jump'; else if (moving && !a.crouch) fr = L[Math.floor(a.runD / (krety ? 7 : 13)) % 4];
      const legs = moving ? Math.sign(a.vx) : a.face, x = a.x, y = a.y + 1;
      if (!krety) { c.fillStyle = '#20242c'; c.fillRect(x - a.face * 9 - 3, y - 20, 6, 11); c.fillStyle = '#e2b93b'; c.fillRect(x - a.face * 9 - 2, y - 19, 4, 9); }   // the backpack sprayer that does for a jet pack
      c.save(); c.translate(x, y); if (a.crouch) c.scale(1.08, .7); const drawn = api.drawSprite(c, p.atlas, [fr, 'stand'], 0, 0, legs === a.face || fr === 'stand' || fr === 'jump' ? a.face : legs, sc); c.restore();
      if (!drawn) { c.fillStyle = p.color; c.fillRect(x - 5, y - 24, 10, 24); }
      const g0 = a.arms[a.cur], d = g0.def, back = Math.max(0, 5 - a.shotT) * .7, wx = x + a.face * 2 - Math.cos(a.aim) * back, wy = y - (a.crouch ? 10 : 13) - Math.sin(a.aim) * back;
      if (d.art >= 0) { const thrust = d.kind === 'saw' && a.shotT < 8 ? (8 - a.shotT) * 1.1 : 0; weapon(c, d, wx + Math.cos(a.aim) * thrust, wy + Math.sin(a.aim) * thrust, a.aim, .92); } else mid(c, THING[d.id] || 'jar', wx + Math.cos(a.aim) * 7, wy + Math.sin(a.aim) * 7 - 2, THING[d.id] === 'boar' ? 11 : 9, 0, a.face < 0);
      c.fillStyle = '#2a1c14'; c.beginPath(); c.arc(wx + Math.cos(a.aim) * 3, wy + Math.sin(a.aim) * 3 + 1.4, 2.3, 0, TAU); c.fill(); c.fillStyle = '#e9b58c'; c.beginPath(); c.arc(wx + Math.cos(a.aim) * 3, wy + Math.sin(a.aim) * 3 + 1.2, 1.6, 0, TAU); c.fill();
      if (a.shotT < 3 && d.kind === 'bullet') { const L0 = 16; c.fillStyle = a.shotT < 1 ? '#fff6cf' : '#ffc94d'; c.beginPath(); c.arc(wx + Math.cos(a.aim) * L0, wy + Math.sin(a.aim) * L0, 4 - a.shotT, 0, TAU); c.fill(); }
      if (a.berserk > 0) { c.strokeStyle = `rgba(120,255,190,${.4 + Math.sin(time * 14) * .25})`; c.lineWidth = 1.5; c.beginPath(); c.ellipse(x, y - 13, 11, 17, 0, 0, TAU); c.stroke(); }
      if (!still && (a.i !== v.i || views.length > 1)) { const col = color(a.i); c.textAlign = 'center'; c.font = F(9); c.fillStyle = 'rgba(8,12,24,.7)'; c.fillText(p.name, x + .6, y - 33.4); c.fillStyle = col; c.fillText(p.name, x, y - 34); c.fillStyle = 'rgba(8,12,24,.6)'; c.fillRect(x - 11, y - 31.5, 22, 3); c.fillStyle = a.hp > g.HPMAX * .35 ? '#7cff6b' : '#ff6b5e'; c.fillRect(x - 10.5, y - 31, 21 * a.hp / g.HPMAX, 2); c.textAlign = 'left'; }
    }
    function shot(c, s) {
      const d = s.w, k = d.look, rot = s.t * .25 * s.face;
      if (d.kind === 'flame') { const q = s.t / d.life; c.globalAlpha = 1 - q; c.fillStyle = q < .3 ? '#fff2a8' : q < .65 ? '#ffab3d' : '#d8502b'; c.beginPath(); c.arc(s.x, s.y, 2 + q * 5, 0, TAU); c.fill(); c.globalAlpha = 1; return; }
      if (d.kind === 'hen') return mid(c, 'hen', s.x, s.y - 7 - (s.ground ? Math.abs(Math.sin(s.t * .4)) * 1.5 : 0), 15, s.t > d.fuse - 70 && s.t % 8 < 4 ? .12 : 0, s.face < 0); if (d.kind === 'boar') return mid(c, 'boar', s.x, s.y - 9 + Math.sin(s.t * .6), 19, Math.sin(s.t * .5) * .06, s.face < 0);
      if (d.kind === 'mine') { mid(c, 'mine', s.x, s.y - 2, 8); if (s.t % 40 < 20) { c.fillStyle = '#ff3b30'; c.fillRect(s.x - 1, s.y - 8, 2, 2); } return; }
      if (d.kind === 'clod') { c.fillStyle = '#4a3018'; c.beginPath(); c.arc(s.x, s.y, 4.5, 0, TAU); c.fill(); c.fillStyle = '#7a5530'; c.fillRect(s.x - 2, s.y - 3, 3, 2); return; }
      if (k === 'jar' || k === 'beet') return mid(c, k, s.x, s.y - 3, s.child ? 7 : 10, rot); if (k === 'bottle') return mid(c, 'bimber', s.x, s.y, 12, Math.atan2(s.vy, s.vx) + Math.PI / 2);
      const L0 = Math.hypot(s.vx, s.vy) || 1, l = Math.min(16, L0 * 1.1); c.strokeStyle = k === 'grain' ? 'rgba(255,220,120,.75)' : 'rgba(255,244,205,.8)'; c.lineWidth = d.id === 'sztucer' ? 2 : 1.2; c.beginPath(); c.moveTo(s.x - s.vx / L0 * l, s.y - s.vy / L0 * l); c.lineTo(s.x, s.y); c.stroke(); if (k === 'potato') mid(c, 'potato', s.x, s.y, 4.2, rot);
    }
    function world(c, v) {
      const z = v.z, sh = calm ? 0 : v.shake, ox = Math.sin(time * 71) * sh * .5, oy = Math.cos(time * 83) * sh * .5, cx = v.cx + ox, cy = v.cy + oy, x0 = cx - v.w / 2 / z, x1 = cx + v.w / 2 / z, y0 = cy - v.h / 2 / z, y1 = cy + v.h / 2 / z;
      c.save(); c.beginPath(); c.rect(v.x, v.y, v.w, v.h); c.clip();
      const sk = map.near ? art.sky2 : art.sky, sw = sk.width * 1.35, shh = sk.height * 1.35, horizon = v.y + v.h / 2 + (map.ground[map.w >> 1] - cy) * z * .55 - shh * .8, sx0 = v.x - (((cx * .3 + (map.sky || 0)) % sw) + sw) % sw; const gr = c.createLinearGradient(0, v.y, 0, v.y + v.h); gr.addColorStop(0, '#5f9fd2'); gr.addColorStop(1, '#b9d6e2'); c.fillStyle = gr; c.fillRect(v.x, v.y, v.w, v.h);
      for (let x = sx0, k = 0; x < v.x + v.w; x += sw - 1, k++) { const odd = (Math.floor((cx * .3 + (map.sky || 0)) / sw) + k) & 1; c.save(); c.translate(x, horizon); if (odd) { c.translate(sw, 0); c.scale(-1, 1); } c.drawImage(sk, 0, 0, sw, shh); c.restore(); } if (horizon > v.y) { c.fillStyle = art.top; c.fillRect(v.x, v.y, v.w, horizon - v.y + 1); } if (horizon + shh < v.y + v.h) { c.fillStyle = art.low; c.fillRect(v.x, horizon + shh - 1, v.w, v.y + v.h - horizon - shh + 1); }
      if (horizon + shh < v.y + v.h) { c.fillStyle = '#7f9c57'; c.fillRect(v.x, horizon + shh - 1, v.w, v.h); }
      c.translate(v.x + v.w / 2, v.y + v.h / 2); c.scale(z, z); c.translate(-cx, -cy); const see = s => s.x < x1 + 10 && s.x + s.w > x0 - 10 && s.y < y1 + 30 && s.y + s.h > y0 - 30;
      c.imageSmoothingEnabled = true; for (const s of map.scenery) if (!s.front && s.n !== 'crypt' && s.n !== 'cellar' && see(s)) art.meta.scenery[s.n] ? sprite(c, s.n, s.x, s.y, s.w, s.h, s.flip) : s.n !== 'bridge' && s.n !== 'beetrow' && special(c, s);
      c.imageSmoothingEnabled = false; const tx = Math.max(0, Math.floor(x0)), ty = Math.max(0, Math.floor(y0)), tw = Math.min(map.w, Math.ceil(x1) + 1) - tx, th = Math.min(map.h, Math.ceil(y1) + 1) - ty; if (tw > 0 && th > 0) c.drawImage(T.cv, tx, ty, tw, th, tx, ty, tw, th); c.imageSmoothingEnabled = true;
      for (const s of map.scenery) if ((s.n === 'crypt' || s.n === 'cellar') && see(s)) special(c, s); if (krety && map.scenery.some(s => s.n === 'crypt' || s.n === 'cellar')) c.drawImage(T.cv, tx, ty, tw, th, tx, ty, tw, th);
      if (S.dirtRooms) c.globalAlpha = 1; platforms(c, x0, x1, y0, y1); for (const s of map.scenery) if ((s.n === 'bridge' || s.n === 'beetrow' || s.n === 'bale' || s.n === 'brick') && see(s)) s.n === 'bale' ? sprite(c, s.n, s.x, s.y, s.w, s.h) : special(c, s);
      if (g.ctf) for (const f of S.flags) { c.strokeStyle = TEAM[f.team]; c.fillStyle = TEAM[f.team]; c.lineWidth = 1.5; const [hx, hy] = f.home; c.fillRect(hx - 13, hy - 4, 26, 4); c.fillStyle = '#5b381b'; c.fillRect(hx - 12, hy - 6, 24, 3); c.fillStyle = TEAM[f.team]; c.fillRect(hx + 13, hy - 44, 2, 44); c.beginPath(); c.moveTo(hx + 15, hy - 44); c.lineTo(hx + 31, hy - 38 + Math.sin(time * 4)); c.lineTo(hx + 15, hy - 32); c.fill(); }
      for (const q of S.items) { const n = { milk: 'milk', eggs: 'eggs', bimber: 'bimber', crate: 'crate' }[q.kind]; const by = Math.sin(time * 3 + q.x) * 1.2; c.fillStyle = 'rgba(255,240,170,.22)'; c.beginPath(); c.arc(q.x, q.y - 8 + by, 11, 0, TAU); c.fill(); mid(c, n, q.x, q.y - 8 + by, art.meta.scenery[n].h); }
      for (const a of S.actors) if (a.alive && a.rope) { c.strokeStyle = '#3b2a1a'; c.lineWidth = 2; c.beginPath(); c.moveTo(a.x, a.y - 14); c.lineTo(a.rope.x, a.rope.y); c.stroke(); c.strokeStyle = '#d9b679'; c.lineWidth = 1; c.stroke(); c.fillStyle = '#50565f'; c.fillRect(a.rope.x - 2.5, a.rope.y - 2.5, 5, 5); }
      for (const d of dead) { const p = all[d.i]; c.globalAlpha = clamp((300 - d.t) / 50, 0, 1); c.save(); c.translate(d.x, d.y + 1); if (!d.ground) c.rotate(clamp(d.t * .05, 0, 1.2) * -d.face); api.drawSprite(c, p.atlas, d.ground ? ['lying_back', 'fall'] : ['fall', 'hurt'], 0, 0, d.face, .27); c.restore(); c.globalAlpha = 1; if (d.ground && d.t < 160) { c.fillStyle = '#ffe27a'; for (let i = 0; i < 3; i++) { const an = time * 4 + i * 2.1; c.fillRect(d.x - d.face * 9 + Math.cos(an) * 7 - 1, d.y - 13 + Math.sin(an) * 2 - 1, 2.4, 2.4); } } }
      for (const a of S.actors) fighter(c, a, v); if (g.ctf) for (const f of S.flags) { mid(c, 'rooster', f.x, f.y - 13 + (f.state === 'held' ? -12 : 0), 20, f.state === 'held' ? Math.sin(time * 12) * .16 : 0, f.team === 1); }
      for (const s of S.shots) shot(c, s);
      for (const p of P) if (p.l > 0 && p.x > x0 - 10 && p.x < x1 + 10) { const q = p.l / p.m; c.fillStyle = p.c; if (p.k === 1) { c.globalAlpha = q * .4; c.beginPath(); c.arc(p.x, p.y, p.s * (1.7 - q), 0, TAU); c.fill(); } else { c.globalAlpha = Math.min(1, q * 2); c.fillRect(p.x - p.s / 2, p.y - p.s / 2, p.s, p.s); } } c.globalAlpha = 1;
      for (const r of rings) { const q = r.t / 22; if (r.t < 4) { c.fillStyle = 'rgba(255,248,215,.9)'; c.beginPath(); c.arc(r.x, r.y, r.r * .55, 0, TAU); c.fill(); } c.strokeStyle = `rgba(255,214,140,${.7 * (1 - q)})`; c.lineWidth = 5 * (1 - q); c.beginPath(); c.arc(r.x, r.y, r.r * (.3 + .8 * q), 0, TAU); c.stroke(); }
      for (const s of map.scenery) if (s.n === 'water' && see(s)) special(c, s);
      c.restore();
    }

    /* ---------------- HUD */
    const text = (c, s, x, y, col, px = 14, al = 'left', shadow = true) => { c.font = F(px); c.textAlign = al; if (shadow) { c.fillStyle = 'rgba(6,9,18,.85)'; c.fillText(s, x + 1.5, y + 1.5); } c.fillStyle = col; c.fillText(s, x, y); c.textAlign = 'left'; };
    const bar = (c, x, y, w, h, q, col, bg = 'rgba(8,12,30,.75)') => { c.fillStyle = bg; c.fillRect(x - 2, y - 2, w + 4, h + 4); c.fillStyle = col; c.fillRect(x, y, w * clamp(q, 0, 1), h); };
    function hud(c, v, k) {
      const a = S.actors[v.i], small = v.w < W, y = v.y + v.h - 22, x = v.x + 14, gun = a.arms[a.cur], d = gun.def;
      if (!spect && a.alive) {
        bar(c, x, y, small ? 110 : 170, 13, a.hp / g.HPMAX, a.hurtT ? '#ffffff' : a.hp > g.HPMAX * .35 ? '#4fce5d' : '#ff5a4a'); text(c, String(Math.max(0, Math.ceil(a.hp))), x + 5, y + 11.5, '#fff', 13);
        if (!krety) { bar(c, x, y - 15, small ? 110 : 170, 6, a.fuel / g.FUEL, '#ffb02e'); for (let i = 0; i < a.nades; i++) mid(c, 'jar', x + 8 + i * 15, y - 30, 16); } else a.arms.forEach((q, i) => { const X = x + 13 + i * 30, on = i === a.cur; c.fillStyle = on ? 'rgba(255,210,31,.9)' : 'rgba(8,12,30,.7)'; c.fillRect(X - 13, y - 34, 27, 24); c.fillStyle = 'rgba(20,28,52,.95)'; c.fillRect(X - 11, y - 32, 23, 20); if (q.def.art >= 0) weapon(c, q.def, X - 3, y - 22, 0, 1.15 * Math.min(1, 16 / (art.meta.weapons.cells[art.meta.weapons.order[q.def.art]][2] / 2))); else mid(c, THING[q.def.id], X, y - 22, 15); if (q.reload) { c.fillStyle = 'rgba(8,12,30,.65)'; c.fillRect(X - 11, y - 32, 23 * q.reload / q.def.reload, 20); } });
        const wx = v.x + (small ? 140 : 200) + (krety ? small ? -4 : 0 : 0), wy = y + 11, nm = wname(d); text(c, nm, wx + (krety && small ? 0 : 0), wy, '#ffd21f', small ? 13 : 16); c.font = F(small ? 13 : 16); const tw = c.measureText(nm).width;
        if (gun.reload) { bar(c, wx + tw + 12, wy - 9, 60, 8, 1 - gun.reload / d.reload, '#9fd0f0'); if (!small) text(c, TX.reload, wx + tw + 80, wy, '#9fd0f0', 13); } else text(c, d.ammo === Infinity ? '∞' : `${gun.ammo}/${d.ammo}`, wx + tw + 12, wy, '#ffffff', small ? 13 : 16);
        if (a.berserk) bar(c, x, y - 48 - (krety ? 0 : 0), 90, 5, a.berserk / 720, '#7ef0b4');
      } else if (!spect && S.phase === 'play') {
        const cx = v.x + v.w / 2, cy = v.y + v.h * .3; c.fillStyle = 'rgba(8,12,30,.72)'; c.fillRect(cx - 170, cy - 30, 340, krety ? 48 : 104); text(c, TX.dead(Math.ceil(a.respawn / 60)), cx, cy - 4, '#ffd21f', 22, 'center');
        if (!krety) { const q = C.Z.find(z => z.id === (a.next || a.arms[0].def.id)); text(c, TX.pick, cx, cy + 20, '#c8cee0', 13, 'center'); weapon(c, q, cx - 118, cy + 46, 0, 2); text(c, wname(q), cx - 40, cy + 51, '#fff', 17); text(c, `${v.p.ctrl === 'touch' ? (PL ? 'BROŃ' : 'ARMS') : v.p.ctrl.startsWith('pad') ? 'Y' : api.keyLabel(v.p, 'swap')} = ${TX.chg}`, cx, cy + 69, '#9fd0f0', 13, 'center'); }
      }
      if (note[k]) text(c, note[k].s, v.x + v.w / 2, v.y + v.h * .24, note[k].c, small ? 17 : 24, 'center');
      if (g.ctf) for (const f of S.flags) { const X = v.x + v.w / 2 + (f.x - v.cx) * v.z, Y = v.y + v.h / 2 + (f.y - 14 - v.cy) * v.z; if (X > v.x + 10 && X < v.x + v.w - 10 && Y > v.y + 10 && Y < v.y + v.h - 10) continue; const px = clamp(X, v.x + 26, v.x + v.w - 26), py = clamp(Y, v.y + 80, v.y + v.h - 70), an = Math.atan2(Y - py, X - px); c.fillStyle = TEAM[f.team]; c.beginPath(); c.arc(px, py, 14, 0, TAU); c.fill(); c.beginPath(); c.moveTo(px + Math.cos(an) * 22, py + Math.sin(an) * 22); c.lineTo(px + Math.cos(an + .6) * 13, py + Math.sin(an + .6) * 13); c.lineTo(px + Math.cos(an - .6) * 13, py + Math.sin(an - .6) * 13); c.fill(); mid(c, 'rooster', px, py, 20); }
      if (a.carry >= 0) text(c, TX.carry, v.x + v.w / 2, v.y + v.h - 48, TEAM[a.team], small ? 14 : 18, 'center');
      if (views.length > 1) { c.strokeStyle = all[v.i].color; c.lineWidth = 3; c.strokeRect(v.x + 1.5, v.y + 1.5, v.w - 3, v.h - 3); }
    }
    function top(c) {
      const mm = Math.max(0, Math.ceil(S.timeLeft / 60)), tt = `${Math.floor(mm / 60)}:${String(mm % 60).padStart(2, '0')}`; c.fillStyle = 'rgba(8,12,30,.72)'; c.fillRect(W / 2 - 62, 6, 124, 38); text(c, tt, W / 2, 26, mm < 30 ? '#ff6b5e' : '#fff', 20, 'center'); text(c, `${TX.left} ${g.limit}`, W / 2, 40, '#c8cee0', 13, 'center');
      if (g.teams) [0, 1].forEach(t => { const X = W / 2 + (t ? 66 : -166); c.fillStyle = TEAM[t]; c.globalAlpha = .85; c.fillRect(X, 6, 100, 38); c.globalAlpha = 1; text(c, String(S.score[t]), X + 50, 34, '#fff', 26, 'center'); });
      else { const L = S.actors.slice().sort((p, q) => q.kills - p.kills || p.deaths - q.deaths).slice(0, views.length > 2 ? 0 : 4); if (views.length === 1) { c.fillStyle = 'rgba(8,12,30,.6)'; c.fillRect(8, 6, 178, 8 + L.length * 18); } L.forEach((a, i) => { const X = views.length === 1 ? 16 : W / 2 - 62, Y = views.length === 1 ? 23 + i * 18 : 60 + i * 17; if (views.length > 1) { c.fillStyle = 'rgba(8,12,30,.6)'; c.fillRect(X, Y - 13, 124, 17); } text(c, all[a.i].name.slice(0, 13), X + 4, Y, color(a.i), 14, 'left', false); text(c, String(a.kills), X + (views.length === 1 ? 162 : 118), Y, '#fff', 14, 'right', false); }); }
      if (views.length < 3) S.feed.filter(f => S.t - f.t < 330).slice(-4).forEach((f, i) => { const Y = 22 + i * 19, w = f.w && [...C.Z, ...C.Z2, ...C.K, C.JAR].find(q => q.id === f.w), who = all[f.who].name; c.font = F(13); const ww = c.measureText(who).width; const right = W - 12; text(c, who, right, Y, color(f.who), 13, 'right'); let X = right - ww - 8; if (f.by < 0) text(c, TX.self, X, Y, '#c8cee0', 13, 'right'); else { if (w && w.art >= 0) { const q = art.meta.weapons.cells[art.meta.weapons.order[w.art]]; X -= q[2] / 2; c.drawImage(art.weapons, q[0], q[1], q[2], q[3], X, Y - 11, q[2] / 2, q[3] / 2); } else { X -= 14; mid(c, w ? THING[w.id] || 'jar' : 'jar', X + 7, Y - 5, 14); } text(c, all[f.by].name, X - 7, Y, color(f.by), 13, 'right'); } });
      if (banner) text(c, banner.s, W / 2, 82, banner.c, 26, 'center');
    }
    function touchUi(c) {
      if (!touchMan) return; const v = view(touchMan.i), mv = [...touches.values()].find(t => t.kind === 'move'), am = [...touches.values()].find(t => t.kind === 'aim'), st = (x, y, t) => { c.strokeStyle = 'rgba(255,255,255,.55)'; c.lineWidth = 3; c.fillStyle = 'rgba(10,16,34,.3)'; c.beginPath(); c.arc(x, y, 48, 0, TAU); c.fill(); c.stroke(); const dx = t ? clamp(t.x - t.x0, -40, 40) : 0, dy = t ? clamp(t.y - t.y0, -40, 40) : 0; c.fillStyle = 'rgba(255,255,255,.6)'; c.beginPath(); c.arc(x + dx, y + dy, 20, 0, TAU); c.fill(); };
      st(mv ? mv.x0 : v.x + 74, mv ? mv.y0 : v.y + v.h - 120, mv); st(am ? am.x0 : v.x + v.w - 74, am ? am.y0 : v.y + v.h - 120, am);
      for (const b of BTN()) { const on = [...touches.values()].some(t => t.kind === b.k); c.fillStyle = on ? 'rgba(255,210,31,.8)' : 'rgba(10,16,34,.55)'; c.strokeStyle = '#ffd21f'; c.lineWidth = 2; c.beginPath(); c.arc(b.x, b.y, b.r, 0, TAU); c.fill(); c.stroke(); text(c, b.t, b.x, b.y + 5, '#fff', 13, 'center'); }
    }
    let still = null;   // review only (gen/arena/frames.py): a fixed camera without HUD and names
    function draw(c, phase, t) {
      if (still) { const v = views[0]; v.cx = still.x; v.cy = still.y; v.z = still.z; world(c, v); return; }
      for (const v of views) world(c, v); if (phase !== 'done') { views.forEach((v, k) => hud(c, v, k)); top(c); touchUi(c); }
      if (mouseMan && mouse.on && phase !== 'done') { const { x, y } = mouse; c.strokeStyle = 'rgba(0,0,0,.6)'; c.lineWidth = 4; const cr = () => { c.beginPath(); for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { c.moveTo(x + a * 5, y + b * 5); c.lineTo(x + a * 13, y + b * 13); } c.stroke(); }; cr(); c.strokeStyle = '#fff'; c.lineWidth = 2; cr(); }
      if (phase === 'count') { c.fillStyle = 'rgba(8,12,30,.84)'; c.fillRect(0, 196, W, 134); text(c, PL ? map.name.pl : map.name.en, W / 2, 246, '#ffd21f', 38, 'center'); text(c, krety ? (PL ? 'Kop, bujaj się na linie i wykurz resztę spod ziemi.' : 'Dig, swing on the rope and smoke the others out.') : g.ctf ? (PL ? 'Ukradnij koguta przeciwników i zanieś go do siebie.' : 'Steal the other side\'s rooster and bring it home.') : g.teams ? (PL ? 'Czerwoni na niebieskich.' : 'Reds against blues.') : (PL ? 'Każdy na każdego.' : 'Everyone for themselves.'), W / 2, 278, '#fff', 19, 'center'); humans.length && humans.slice(0, 2).forEach((q, i) => text(c, hint(q), W / 2, 303 + i * 18, i ? '#a9d8ff' : '#ffc9c2', 15, 'center')); }
      if (S.phase === 'over' && phase !== 'done') { c.fillStyle = 'rgba(8,12,30,.55)'; c.fillRect(0, 210, W, 100); text(c, S.winner < 0 ? TX.draw : g.teams ? (S.winner ? TX.blue : TX.red) : `${TX.wins} ${all[S.winner].name}!`, W / 2, 272, g.teams && S.winner >= 0 ? TEAM[S.winner] : '#ffd21f', 38, 'center'); }
      if (innerHeight > innerWidth * 1.15) { c.fillStyle = 'rgba(8,12,40,.85)'; c.fillRect(W / 2 - 170, H - 112, 340, 26); text(c, TX.rot, W / 2, H - 94, '#ffd21f', 16, 'center'); }
    }
    function hint(q) {
      const L = k => api.keyLabel(q.p, k), n = humans.length > 1 ? `${q.p.name}: ` : ''; if (q.p.ctrl === 'touch') return n + (PL ? 'Lewy kciuk chodzi, prawy celuje i strzela.' : 'Left thumb moves, right thumb aims and fires.'); if (q.p.ctrl.startsWith('pad')) return n + (PL ? 'Gałki: ruch i celowanie, RT strzał, LT ' : 'Sticks: move and aim, RT fire, LT ') + (krety ? (PL ? 'lina, A skok, Y broń' : 'rope, A jump, Y weapon') : (PL ? 'odrzut, A skok, RB słoik, Y broń' : 'jet, A jump, RB jar, Y weapon'));
      if (krety) return n + (q.p.ctrl === 'kb1' ? (PL ? `${L('left')}/${L('right')} idź i kop, ${L('jump')} skok, mysz celuje i strzela, prawy przycisk lina, kółko broń` : `${L('left')}/${L('right')} walk and dig, ${L('jump')} jump, mouse aims and fires, right button rope, wheel weapon`) : (PL ? `strzałki: ruch i celowanie, ${L('fire')} strzał, ${L('jump')} skok, ${L('rope')} lina, ${L('swap')} broń` : `arrows: move and aim, ${L('fire')} fire, ${L('jump')} jump, ${L('rope')} rope, ${L('swap')} weapon`));
      return n + (q.p.ctrl === 'kb1' ? (PL ? `WASD ruch, mysz celuje i strzela, prawy przycisk lub ${L('jet')} odrzut, ${L('nade')} słoik, ${L('swap')} druga broń` : `WASD move, mouse aims and fires, right button or ${L('jet')} jet, ${L('nade')} jar, ${L('swap')} other weapon`) : (PL ? `strzałki ruch, ${L('fire')} strzał (sam celuje), ${L('jet')} odrzut, ${L('nade')} słoik, ${L('swap')} broń` : `arrows move, ${L('fire')} fire (aims itself), ${L('jet')} jet, ${L('nade')} jar, ${L('swap')} weapon`));
    }
    function drawResults(c, rows, doneT) {
      const L = S.actors.map(a => ({ a, p: all[a.i] })).sort((x, y) => (g.teams && S.winner >= 0 ? (x.a.team === S.winner ? 0 : 1) - (y.a.team === S.winner ? 0 : 1) : 0) || y.a.kills - x.a.kills || x.a.deaths - y.a.deaths), bw = 640, rh = Math.min(42, 300 / L.length), bh = 132 + L.length * rh, bx = (W - bw) / 2, by = (H - bh) / 2;
      c.fillStyle = 'rgba(8,12,40,.93)'; c.fillRect(bx, by, bw, bh); c.strokeStyle = '#ffd21f'; c.lineWidth = 3; c.strokeRect(bx, by, bw, bh); const t = S.winner < 0 ? TX.draw : g.teams ? `${S.winner ? TX.blue : TX.red}  ${S.score[S.winner]}:${S.score[1 - S.winner]}` : `${TX.wins} ${all[S.winner].name}`; text(c, t, W / 2, by + 40, g.teams && S.winner >= 0 ? TEAM[S.winner] : '#ffd21f', 28, 'center');
      const cols = [[TX.frags, 400], [TX.deaths, 500], ...(g.ctf ? [[TX.caps, 596]] : [])]; for (const [s, x] of cols) text(c, s, bx + x, by + 70, '#9fd0f0', 13, 'center');
      L.forEach(({ a, p }, i) => { const y = by + 82 + i * rh; if (i % 2 === 0) { c.fillStyle = 'rgba(255,255,255,.05)'; c.fillRect(bx + 10, y, bw - 20, rh); } c.save(); c.beginPath(); c.rect(bx + 20, y, 56, rh); c.clip(); api.drawSprite(c, p.atlas, 'stand', bx + 48, y + rh * 2.3, 1, rh / 42); c.restore(); text(c, `${i + 1}. ${p.name}${p.cpu ? '' : ` (${p.tag})`}`, bx + 88, y + rh / 2 + 6, color(a.i), 18); for (const [n, x] of [[a.kills, 400], [a.deaths, 500], ...(g.ctf ? [[a.caps, 596]] : [])]) text(c, String(n), bx + x, y + rh / 2 + 6, '#fff', 18, 'center'); });
      if (doneT > .8) text(c, TX.again, W / 2, by + bh - 18, '#ffd21f', 15, 'center');
    }
    const api2 = {
      countLen: tune.fast ? .1 : 3.2, menuPx: 13, update, draw, drawResults, go() { started = true; snd.play('go', {}); }, finished: () => S.phase === 'over' && endT > 3.2,
      results: () => g.results().filter(r => all[r.i].slot >= 0).map(r => ({ slot: all[r.i].slot, score: S.winner === r.i || g.teams && S.winner === r.team ? 1000 + r.kills : r.kills, note: '' })),
      dispose() { disposed = true; snd.dispose(); for (const [k, f] of LIS) cvs.removeEventListener(k, f); window.removeEventListener('blur', onBlur); cvs.style.cursor = ''; if (badge) badge.style.display = ''; },
      debug: () => ({ mode, map: mapId, rules, seed, t: S.t, phase: S.phase, winner: S.winner, score: S.score.slice(), timeLeft: S.timeLeft, actors: S.actors.map(a => ({ i: a.i, name: all[a.i].name, cpu: a.cpu, team: a.team, x: a.x, y: a.y, vx: a.vx, vy: a.vy, hp: a.hp, alive: a.alive, aim: a.aim, fuel: a.fuel, weapon: a.arms[a.cur].def.id, ammo: a.arms[a.cur].ammo, nades: a.nades, kills: a.kills, deaths: a.deaths, rope: !!(a.rope && a.rope.on), ground: a.ground, carry: a.carry })), shots: S.shots.length, views: views.map(v => ({ x: v.x, y: v.y, w: v.w, h: v.h, z: v.z, cx: v.cx, cy: v.cy, i: v.i })), planks: planks.length, sound: snd.debug(), inp: humans.map(q => ({ ...inp[q.i] })) }),
    };
    G.last = { g, all, views, map, tune, frame(x, y, z) { still = x === undefined ? null : { x, y, z }; } }; return api2;
  }
  G.create = create;
})();
