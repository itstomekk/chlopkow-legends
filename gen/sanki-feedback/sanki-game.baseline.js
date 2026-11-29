/* SKOKI NA SANKACH — the game module behind docs/js/boards/sanki.js (loaded on demand, not at page start).
   Turn-based like Deluxe Ski Jump 2: every player jumps in turn, two series, the second series goes worst-first.
   Physics, hills, judges and the CPU autopilot live in sanki-core.js; this file only runs turns, reads input and draws.
   All art is drawn here procedurally (snow, hill, sled, village skyline); the riders reuse the BIJATYKA character
   sheets the board lobby already loads, so the minigame adds no image files. */
'use strict';
(function () {
  const C = window.__sankiCore;
  const DEG = C.DEG, SERIES = 2;
  const PXM = { wapnica: 14, soltys: 9, mamut: 6.2 };   // board px per metre, per hill
  const S = window.__sanki = window.__sanki || { tune: {} };

  function create(api, opts) {
    const { PL, W, H, players, drawSprite, sfx } = api;
    const tune = S.tune || {};
    const pick = opts.hill && opts.hill !== 'random' ? opts.hill : C.HILLS[Math.floor(Math.random() * C.HILLS.length)].id;
    const hill = C.buildHill(C.HILLS.find(h => h.id === pick) || C.HILLS[1]);
    const pxm = PXM[hill.id] || 9;
    const venue = S.venue ? S.venue(api.A) : null, scene = S.art.scene(api.A, venue, hill), MIR = scene.view === 'east';
    const snd = S.sound.session();
    const TX = PL ? {
      series: n => `SERIA ${n}/${SERIES}`, gate: k => `${k} — RUSZAJ`, inrun: k => `${k} TUŻ PRZED PROGIEM = WYBICIE`,
      fly: (d, u, j, t) => `${d} / MYSZ W DÓŁ = DO PRZODU · ${u} = DO TYŁU · ${j} = LĄDUJ NA PŁOZY · ${t} = RĘKA W GÓRĘ`,
      flyTouch: 'PRZECIĄGNIJ W DÓŁ = DO PRZODU · STUKNIJ = LĄDUJ · DRUGI PALEC = RĘKA W GÓRĘ', gateTouch: 'STUKNIJ — RUSZAJ', inrunTouch: 'STUKNIJ TUŻ PRZED PROGIEM = WYBICIE',
      cpu: 'KOMPUTER SKACZE…', wind: 'WIATR', head: 'w twarz', tail: 'w plecy', speed: 'prędkość', m: 'm', pts: 'pkt', dist: 'odległość', style: 'noty', total: 'razem', place: 'miejsce',
      two: 'NA DWIE PŁOZY', tele: 'RĘKA W GÓRĘ!', shaky: 'NIEPEWNIE…', fall: { stall: 'ZA DUŻO DO TYŁU — UPADEK', dive: 'NOSEM W ŚNIEG — UPADEK', noland: 'BEZ LĄDOWANIA — UPADEK', hard: 'ZA TWARDO — UPADEK', tele: 'RĘKA NIE WYSZŁA — UPADEK', early: 'ZA WCZEŚNIE DO LĄDOWANIA — UPADEK', dsq: 'NIE RUSZYŁ — DYSKWALIFIKACJA' },
      early: 'ZA WCZEŚNIE', late: 'ZA PÓŹNO', perfect: 'IDEALNE WYBICIE', none: 'BEZ WYBICIA', leader: 'LIDER', next: 'DALEJ',
    } : {
      series: n => `ROUND ${n}/${SERIES}`, gate: k => `${k} — GO`, inrun: k => `${k} JUST BEFORE THE EDGE = TAKE OFF`,
      fly: (d, u, j, t) => `${d} / MOUSE DOWN = LEAN FORWARD · ${u} = BACK · ${j} = LAND ON RUNNERS · ${t} = HAND UP`,
      flyTouch: 'DRAG DOWN = LEAN FORWARD · TAP = LAND · SECOND FINGER = HAND UP', gateTouch: 'TAP — GO', inrunTouch: 'TAP JUST BEFORE THE EDGE = TAKE OFF',
      cpu: 'COMPUTER JUMPING…', wind: 'WIND', head: 'head', tail: 'tail', speed: 'speed', m: 'm', pts: 'pts', dist: 'distance', style: 'judges', total: 'total', place: 'place',
      two: 'ON BOTH RUNNERS', tele: 'HAND UP!', shaky: 'SHAKY…', fall: { stall: 'TOO FAR BACK — FALL', dive: 'NOSE INTO THE SNOW — FALL', noland: 'NO LANDING — FALL', hard: 'TOO HARD — FALL', tele: 'HAND-UP FAILED — FALL', early: 'LANDING TOO EARLY — FALL', dsq: 'DID NOT START — DISQUALIFIED' },
      early: 'TOO EARLY', late: 'TOO LATE', perfect: 'PERFECT TAKEOFF', none: 'NO TAKEOFF', leader: 'LEADER', next: 'NEXT',
    };
    const name = h => (PL ? h.pl : h.en);
    const R = players.map(p => ({ p, jumps: [], total: 0 }));
    let series = 1, queue = R.slice(), qi = 0, cur = null, J = null, ctrl = null, phase = 'wait', pt = 0, time = 0, done = false;
    let ptrY = null, ptrLean = 0, msg = null, msgT = 0, cam = { x: hill.inrun[0][0], y: hill.inrun[0][1] }, camReady = false;
    const seedBase = Number.isFinite(tune.seed) ? tune.seed : Math.floor(Math.random() * 2 ** 31);
    let jumpNo = 0;
    const leader = () => R.reduce((b, r) => (!b || r.total > b.total ? r : b), null);
    const bestDist = () => { let b = 0; for (const r of R) for (const j of r.jumps) if (j.dist > b) b = j.dist; return b; };

    function startJump() {
      cur = queue[qi]; jumpNo++;
      const seed = (seedBase + jumpNo * 7919) >>> 0;
      const wind = Number.isFinite(tune.wind) ? tune.wind : C.windFor(seed, hill);
      J = C.newJump(hill, wind, seed); ctrl = null; ptrY = null; ptrLean = 0; msg = null;
      if (cur.p.cpu) {
        const target = Number.isFinite(cur.p.cpuScore) ? cur.p.cpuScore / SERIES : 105;
        const jitter = 1 + (C.rng(seed)() - .5) * .08;
        cur.skill = C.skillFor(hill, target * jitter, wind, seed); ctrl = C.autopilot(cur.skill);
      }
      phase = 'jump'; pt = 0; camReady = false;
      snd.bell();
    }
    function endJump() {
      const j = { dist: J.dist, points: J.points, dpts: J.dpts, style: J.style, fell: J.fell, why: J.why, land: J.land, wind: J.wind, q: J.q, v0: J.v0, shaky: !!J.shaky };
      cur.jumps.push(j); cur.total = Math.round(cur.jumps.reduce((s, x) => s + x.points, 0) * 10) / 10;
      phase = 'panel'; pt = 0;
    }
    function nextJump() {
      qi++;
      if (qi >= queue.length) {
        if (series >= SERIES) { done = true; phase = 'over'; return; }
        series++; qi = 0; queue = R.slice().sort((a, b) => a.total - b.total);   // second series: worst first, the leader jumps last
      }
      startJump();
    }
    const say = (t, k = 1.8) => { msg = t; msgT = k; };
    function takeoffNote() {
      if (J.q === null) return;
      if (J.pressAt === null) say(TX.none); else if (J.early) say(TX.early); else if (J.q >= .99) say(TX.perfect); else say(TX.late);
    }

    function update(dt, ev, bphase) {
      msgT = Math.max(0, msgT - dt);
      snd.update(J);
      if (bphase === 'count') return;
      if (bphase === 'done') { if (J && (J.phase === 'landed' || J.phase === 'fallen')) C.step(J, dt, {}); return; }
      time += dt; pt += dt;
      if (phase === 'wait') { startJump(); return; }
      if (phase === 'jump') {
        let inp;
        if (cur.p.cpu) { inp = J.phase === 'gate' && pt < (tune.fast ? 0 : .8) ? {} : { auto: ctrl }; }
        else {
          inp = { lean: 0 };
          for (const e of ev) {
            if (e.slot !== cur.p.slot) continue;
            if (e.action === 'jump') { inp.jump = true; inp.go = true; }
            if (e.action === 'tele') { inp.tele = true; inp.go = true; }
          }
          if (cur.pend) { Object.assign(inp, cur.pend); cur.pend = null; }
          const k = C.TUNE.leanKey * dt;
          if (api.down(cur.p, 'down')) inp.lean += k;
          if (api.down(cur.p, 'up')) inp.lean -= k;
          inp.lean += ptrLean; ptrLean = 0;
          if (J.phase !== 'flight') inp.lean = 0;
        }
        const before = J.phase;
        C.step(J, dt, inp);
        if (before === 'inrun' && J.phase === 'flight') { takeoffNote(); snd.takeoff(J.q || 0); }
        if (before === 'flight' && J.phase !== 'flight') {
          snd.land(J.fell);
          if (J.fell) { say(TX.fall[J.why] || TX.fall.hard, 2.4); snd.ooh(); }
          else { say(J.land === 'tele' ? (J.shaky ? TX.shaky : TX.tele) : TX.two); snd.cheer(Math.max(.1, Math.min(1, (J.dist - hill.K * .7) / (hill.HS - hill.K * .7)))); }
        }
        if (J.phase === 'flight' && J.fell && J.why && !J.fellSaid) { J.fellSaid = true; say(TX.fall[J.why], 2.4); snd.ooh(); }
        if ((J.phase === 'landed' || J.phase === 'fallen') && J.t > (tune.fast ? .05 : 1.4)) endJump();
        return;
      }
      if (phase === 'panel') {
        if (J) C.step(J, dt, {});
        const skip = ev.some(e => e.action === 'jump' && !(queue[qi] && queue[qi].p.cpu) && pt > .6);
        if (pt > (tune.fast ? .05 : 2.8) || skip) nextJump();
      }
    }
    function pointer(kind, x, y, p, e) {
      if (!cur || cur.p.cpu || cur.p.ctrl !== 'touch') return;
      if (kind === 'down') {
        const tele = !!(e && (e.button === 2 || e.isPrimary === false));
        if (phase === 'panel') { cur.pend = null; if (pt > .6) nextJump(); return; }
        cur.pend = tele ? { tele: true, go: true } : { jump: true, go: true };
        if (!e || e.isPrimary !== false) ptrY = y;
      } else if (kind === 'move') {
        if (e && e.pointerType === 'touch' && !(e.buttons & 1) && e.isPrimary !== false) return;
        if (e && e.isPrimary === false) return;
        if (ptrY !== null && J && J.phase === 'flight') ptrLean += (y - ptrY) * C.TUNE.leanPx;
        ptrY = y;
      } else if (kind === 'up' && e && e.pointerType === 'touch' && e.isPrimary !== false) ptrY = null;
    }
    const finished = () => done;
    function results() {
      return R.map(r => ({ slot: r.p.slot, score: r.jumps.length ? r.total : null,
        note: r.jumps.map(j => `${j.dist.toFixed(1)} m${j.fell ? '*' : ''}`).join(' + '),
        proof: { hill: hill.id, jumps: r.jumps.map(j => ({ dist: j.dist, points: j.points, fell: j.fell })) } }));
    }

    /* ------------------------------------------------------------------ drawing */
    const flakes = new Float32Array(90 * 3); for (let i = 0; i < 90; i++) { flakes[i * 3] = Math.random() * W; flakes[i * 3 + 1] = Math.random() * H; flakes[i * 3 + 2] = .4 + Math.random(); }
    const sx = x => W * .5 + (x - cam.x) * pxm, sy = y => H * .5 - (y - cam.y) * pxm;
    function follow(dt, snap) {
      if (!J) return;
      const lead = J.phase === 'flight' ? Math.min(14, J.vx * .55) : J.phase === 'inrun' ? 6 : 4;
      const tx = J.x + lead, ty = J.y + (J.phase === 'flight' ? -3 : 2);
      if (snap) { cam.x = tx; cam.y = ty; return; }
      const k = Math.min(1, dt * 4); cam.x += (tx - cam.x) * k; cam.y += (ty - cam.y) * k;
    }
    function drawSled(c) {   // wooden sled with curled runners, about 1.7 m long, drawn in the rider's frame
      c.fillStyle = '#6b3f1d'; c.fillRect(-26, -3, 50, 5);
      c.fillStyle = '#8a5428'; for (let k = 0; k < 4; k++) c.fillRect(-24 + k * 12, -6, 9, 4);
      c.strokeStyle = '#2a2a33'; c.lineWidth = 2.2; c.beginPath(); c.moveTo(-26, 6); c.lineTo(22, 6); c.quadraticCurveTo(32, 6, 30, -4); c.stroke();
      c.fillStyle = '#2a2a33'; c.fillRect(-18, 1, 3, 5); c.fillRect(10, 1, 3, 5);
    }
    function drawRider(c) {
      if (!J) return;
      const X = sx(J.x), Y = sy(J.y), atlas = cur.p.atlas;
      const fell = J.fell && (J.phase === 'fallen' || J.phase === 'flight');
      c.save(); c.translate(X, Y); c.rotate(-J.pitch);
      if (!fell) {
        c.save(); c.translate(0, -8); c.scale(1.2, 1.2); drawSled(c); c.restore();
        if (!drawSprite(c, atlas, ['lying_front', 'dash', 'stand'], 3, -11, 1, .44)) { c.fillStyle = cur.p.color; c.fillRect(-18, -20, 36, 10); }
        if (J.phase === 'landed' && J.land === 'tele') {   // the "hand up" landing: a waving mitten
          const wv = Math.sin(J.t * 12) * 3; c.strokeStyle = '#2a2a6a'; c.lineWidth = 3; c.beginPath(); c.moveTo(18, -20); c.lineTo(23 + wv, -40); c.stroke(); c.fillStyle = '#d8262c'; c.fillRect(20 + wv, -47, 8, 8);
        }
      } else {
        const tumble = J.phase === 'fallen' ? Math.min(1, J.t * 2) : 0;
        c.save(); c.translate(18 + tumble * 30, -4); c.rotate(tumble * 2.4); c.scale(1.2, 1.2); drawSled(c); c.restore();
        c.rotate(J.phase === 'fallen' ? J.t * 9 * Math.max(0, 1 - J.t / 1.2) : 0);
        if (!drawSprite(c, atlas, J.phase === 'fallen' && J.t > 1 ? ['lying_back', 'fall'] : ['fall', 'roll', 'hurt'], 0, 0, 1, .44)) { c.fillStyle = cur.p.color; c.fillRect(-10, -20, 20, 20); }
      }
      c.restore();
      if (J.phase === 'flight' || J.phase === 'inrun' || J.phase === 'gate') {   // tag above the rider
        c.font = '10px PixelifySans'; c.fillStyle = '#10141f'; txt(cur.p.tag, X + 1, Y - 45, 'center'); c.fillStyle = cur.p.color; txt(cur.p.tag, X, Y - 46, 'center');
      }
    }
    function drawSnow(c, dt) {
      c.fillStyle = 'rgba(255,255,255,.85)';
      for (let i = 0; i < 90; i++) {
        const k = i * 3; flakes[k + 1] += (18 + flakes[k + 2] * 22) * dt; flakes[k] += (Math.sin(time + i) * 6 + (J ? J.wind * 4 * (MIR ? 1 : -1) : 0)) * dt;
        if (flakes[k + 1] > H) { flakes[k + 1] = -4; flakes[k] = Math.random() * W; } if (flakes[k] < 0) flakes[k] += W; else if (flakes[k] > W) flakes[k] -= W;
        c.fillRect(flakes[k], flakes[k + 1], flakes[k + 2] * 2, flakes[k + 2] * 2);
      }
    }
    const fmt1 = v => v.toFixed(1);
    function keyHint(a) {
      const p = cur.p; if (p.ctrl === 'touch') return '';
      if (p.ctrl.startsWith('pad')) return { jump: 'A', tele: 'B', up: '↑', down: '↓' }[a];
      return api.keyLabel(p, a);
    }
    function drawHud(c) {
      const box = (x, y, w, h) => { c.fillStyle = 'rgba(8,12,40,.82)'; c.fillRect(x, y, w, h); };
      box(10, 8, 300, 58);
      c.font = '13px PixelifySans'; c.fillStyle = '#ffd21f'; c.fillText(`${name(hill)}  K-${hill.K}  HS-${hill.HS}`, 18, 26);
      c.font = '11px PixelifySans'; c.fillStyle = '#c8cee0'; c.fillText(TX.series(series), 18, 42);
      if (cur) { c.fillStyle = cur.p.color; c.fillText(`${cur.p.name}  ${cur.p.tag}`, 100, 42); }
      if (J) {   // wind: green = head wind (helps), red = tail wind
        const w = J.wind, col = w >= 0 ? '#7cff6b' : '#ff6b5e';
        c.fillStyle = '#c8cee0'; c.fillText(`${TX.wind} ${w >= 0 ? TX.head : TX.tail} ${Math.abs(w).toFixed(1)} m/s`, 18, 58);
        const ax = 270, ay = 52, len = 8 + Math.abs(w) * 6, dir = (w >= 0 ? -1 : 1) * (MIR ? -1 : 1);   // arrow = where the air goes on screen
        c.strokeStyle = col; c.lineWidth = 3; c.beginPath(); c.moveTo(ax - dir * len / 2, ay); c.lineTo(ax + dir * len / 2, ay); c.lineTo(ax + dir * (len / 2 - 5), ay - 4); c.moveTo(ax + dir * len / 2, ay); c.lineTo(ax + dir * (len / 2 - 5), ay + 4); c.stroke();
        if (J.v0) { c.fillStyle = '#c8cee0'; c.textAlign = 'right'; c.fillText(`${TX.speed} ${fmt1(J.v0 * 3.6)} km/h`, 302, 26 + 16); c.textAlign = 'left'; }
      }
      // standings
      const st = R.slice().sort((a, b) => b.total - a.total), bw = 210, bh = 18 + st.length * 16;
      box(W - bw - 10, 8, bw, bh);
      st.forEach((r, i) => {
        const y = 24 + i * 16; c.font = '11px PixelifySans'; c.fillStyle = r === cur ? '#ffffff' : '#c8cee0'; c.fillText(`${i + 1}. ${r.p.name.slice(0, 12)}`, W - bw - 2, y);
        c.fillStyle = r.p.color; c.fillText(r.p.tag, W - bw + 112, y);
        c.textAlign = 'right'; c.fillStyle = '#f5f0e0'; c.fillText(r.jumps.length ? fmt1(r.total) : '—', W - 18, y); c.textAlign = 'left';
      });
      // live distance after touchdown
      if (J && J.dist !== null && phase === 'jump') { c.font = '34px PixelifySans'; c.textAlign = 'center'; c.fillStyle = '#10141f'; c.fillText(`${fmt1(J.dist)} ${TX.m}`, W / 2 + 2, 112); c.fillStyle = J.fell ? '#ff9a5e' : '#ffffff'; c.fillText(`${fmt1(J.dist)} ${TX.m}`, W / 2, 110); c.textAlign = 'left'; }
      if (msgT > 0 && msg && phase !== 'panel') { c.globalAlpha = Math.min(1, msgT * 2); c.font = '22px PixelifySans'; c.textAlign = 'center'; c.fillStyle = '#10141f'; c.fillText(msg, W / 2 + 2, 152); c.fillStyle = '#ffd21f'; c.fillText(msg, W / 2, 150); c.textAlign = 'left'; c.globalAlpha = 1; }
      // controls hint
      if (cur && phase === 'jump') {
        const touch = cur.p.ctrl === 'touch';
        const hint = cur.p.cpu ? TX.cpu : J.phase === 'gate' ? (touch ? TX.gateTouch : TX.gate(keyHint('jump'))) : J.phase === 'inrun' ? (touch ? TX.inrunTouch : TX.inrun(keyHint('jump')))
          : J.phase === 'flight' ? (touch ? TX.flyTouch : TX.fly(keyHint('down'), keyHint('up'), keyHint('jump'), keyHint('tele'))) : '';
        if (hint) { c.font = '12px PixelifySans'; c.textAlign = 'center'; const tw = c.measureText(hint).width + 16; box(W / 2 - tw / 2, H - 46, tw, 20); c.fillStyle = '#f5f0e0'; c.fillText(hint, W / 2, H - 32); c.textAlign = 'left'; }
      }
    }
    function drawPanel(c) {
      if (phase !== 'panel' || !cur || !cur.jumps.length) return;
      const j = cur.jumps[cur.jumps.length - 1], bw = 460, bh = 150, bx = (W - bw) / 2, by = 76;   // upper half: the rider stays visible below
      c.fillStyle = 'rgba(8,12,40,.9)'; c.fillRect(bx, by, bw, bh); c.strokeStyle = cur.p.color; c.lineWidth = 2; c.strokeRect(bx, by, bw, bh);
      c.font = '16px PixelifySans'; c.fillStyle = cur.p.color; c.fillText(`${cur.p.name} ${cur.p.tag}`, bx + 14, by + 24);
      c.textAlign = 'right'; c.fillStyle = '#ffd21f'; c.font = '26px PixelifySans'; c.fillText(`${fmt1(j.dist)} ${TX.m}${j.fell ? ' *' : ''}`, bx + bw - 14, by + 30); c.textAlign = 'left';
      c.font = '12px PixelifySans'; c.fillStyle = '#c8cee0'; c.fillText(`${TX.dist}: ${fmt1(j.dpts)} ${TX.pts}`, bx + 14, by + 52);
      c.fillText(`${TX.style}:`, bx + 14, by + 76);
      j.style.notes.forEach((n, i) => {
        const x = bx + 74 + i * 52, dropped = j.style.drop.includes(i);
        c.fillStyle = dropped ? 'rgba(200,206,224,.35)' : '#f5f0e0'; c.font = '16px PixelifySans'; c.fillText(n.toFixed(1), x, by + 78);
        if (dropped) { c.strokeStyle = 'rgba(200,206,224,.5)'; c.lineWidth = 1; c.beginPath(); c.moveTo(x - 2, by + 72); c.lineTo(x + 30, by + 72); c.stroke(); }
      });
      c.font = '12px PixelifySans'; c.fillStyle = '#c8cee0'; c.fillText(`= ${fmt1(j.style.sum)}`, bx + 340, by + 77);
      const place = R.slice().sort((a, b) => b.total - a.total).indexOf(cur) + 1;
      c.font = '15px PixelifySans'; c.fillStyle = '#7cff6b'; c.fillText(`${TX.total}: ${fmt1(j.points)} ${TX.pts}${cur.jumps.length > 1 ? `  (${fmt1(cur.total)})` : ''}`, bx + 14, by + 108);
      c.textAlign = 'right'; c.fillStyle = '#ffd21f'; c.fillText(`${TX.place}: ${place}.`, bx + bw - 14, by + 108); c.textAlign = 'left';
      c.font = '10px PixelifySans'; c.fillStyle = 'rgba(255,255,255,.6)'; c.fillText(`${TX.wind} ${j.wind >= 0 ? '+' : ''}${j.wind.toFixed(1)} m/s · v ${fmt1(j.v0 * 3.6)} km/h`, bx + 14, by + 136);
    }
    let lastDraw = 0, curCtx = null;
    // world text stays readable when the world layer is mirrored
    function txt(s, x, y, align = 'left') {
      const c = ui();
      if (!MIR) { c.textAlign = align; c.fillText(s, x, y); c.textAlign = 'left'; return; }
      c.save(); c.translate(x, y); c.scale(-1, 1); c.textAlign = align; c.fillText(s, 0, 0); c.restore();
    }
    const ui = () => curCtx;
    function draw(c, bphase) {
      curCtx = c;
      const now = performance.now(), dt = lastDraw ? Math.min(.1, (now - lastDraw) / 1000) : 1 / 60; lastDraw = now;
      if (J && !camReady) { follow(dt, true); camReady = true; } else follow(dt, false);
      const k = { W, H, cam, pxm, sx, sy, hill, scene, time, best: bestDist(), txt };
      c.save(); if (MIR) { c.translate(W, 0); c.scale(-1, 1); }   // viewer west of the hill looking east: north (the jump direction) is on the left
      S.art.sky(c, k); S.art.silhouettes(c, k); S.art.hillBody(c, k); drawRider(c);
      c.restore(); curCtx = null;
      drawSnow(c, dt); drawHud(c); drawPanel(c);
      if (innerHeight > innerWidth * 1.15) { c.font = '13px PixelifySans'; c.textAlign = 'center'; c.fillStyle = 'rgba(8,12,40,.82)'; c.fillRect(W / 2 - 150, H - 74, 300, 20); c.fillStyle = '#ffd21f'; c.fillText(PL ? 'obróć telefon poziomo, będzie większe' : 'turn the phone sideways for a bigger view', W / 2, H - 60); c.textAlign = 'left'; }
      if (bphase === 'count' || (phase === 'wait')) { c.font = '30px PixelifySans'; c.textAlign = 'center'; c.fillStyle = '#ffd21f'; c.fillText(name(hill), W / 2, H * .4); c.textAlign = 'left'; }
    }
    function go() { sfx('tick'); }
    function debug() {
      return { hill: hill.id, K: hill.K, HS: hill.HS, pxm, series, phase, time, qi, order: queue.map(r => r.p.slot), cur: cur ? cur.p.slot : null, cam: { ...cam },
        jump: J ? { phase: J.phase, t: J.t, x: J.x, y: J.y, v: J.v, vx: J.vx, vy: -J.vy, pitch: J.pitch, lean: J.lean, q: J.q, pressAt: J.pressAt, early: !!J.early, toEdge: J.airborne || J.landed ? null : (hill.takeoffX - J.X) / Math.max(1, J.speed), land: J.land, dist: J.dist, points: J.points, fell: J.fell, why: J.why, wind: J.wind, v0: J.v0, vn: J.vn, prep: J.prep, shaky: !!J.shaky, ground: C.surf(hill, J.x).y, slope: C.surf(hill, J.x).a } : null,
        skill: cur && cur.skill !== undefined ? cur.skill : null, view: scene.view, venue, sound: { on: snd.on, events: snd.events.slice() },
        scene: { items: scene.items.length, houses: scene.items.filter(i => i.t === 'house' || i.t === 'barn').length, trees: scene.items.filter(i => i.t === 'tree').length, church: scene.church ? { wx: scene.church.wx, d: scene.church.d } : null, rectory: scene.rectory ? { wx: scene.rectory.wx, d: scene.rectory.d } : null, riverWx: scene.riverWx },
        players: R.map(r => ({ slot: r.p.slot, cpu: r.p.cpu, total: r.total, jumps: r.jumps.map(j => ({ dist: j.dist, points: j.points, fell: j.fell, why: j.why, land: j.land, style: j.style.sum })) })) };
    }
    S.game = { hill, R, scene, venue, snd, get J() { return J; } };
    function dispose() { snd.dispose(); }
    return { countLen: .6, update, go, finished, results, draw, debug, pointer, dispose };
  }
  S.create = create; S.core = C;
})();
