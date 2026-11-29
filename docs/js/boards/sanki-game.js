/* SKOKI NA SANKACH — the game module behind docs/js/boards/sanki.js (loaded on demand, not at page start).
   Turn-based like Deluxe Ski Jump 2: every player jumps in turn, two series, the second series goes worst-first.
   Physics, hills, judges and the CPU autopilot live in sanki-core.js; this file only runs turns, reads input and draws.
   All art is drawn here procedurally (snow, hill, sled, village skyline); the riders reuse the BIJATYKA character
   sheets the board lobby already loads, so the minigame adds no image files. */
'use strict';
(function () {
  const C = window.__sankiCore;
  const DEG = C.DEG, SERIES = 2;
  const PXM = { wapnica: 10, soltys: 8, mamut: 6 };   // board px per metre, per hill (bigger hills: a smaller scale)
  const LEAD_PX = 120;   // the rider is held this many board px ahead of the screen centre, in the direction of the jump (a fixed offset: stable view)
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
      fly: (d, u, j, t) => `TRZYMAJ ${d} = DO PRZODU (SAM SIĘ ODCHYLASZ) · ${u} = DO TYŁU · ${j} = LĄDUJ · ${t} = RĘKA W GÓRĘ`,
      flyTouch: 'MYSZ / PALEC W DÓŁ OD PUNKTU WYBICIA = DO PRZODU · KLIK / STUKNIĘCIE = LĄDUJ · PRAWY PRZYCISK / DRUGI PALEC = RĘKA W GÓRĘ', gateTouch: 'STUKNIJ — RUSZAJ', inrunTouch: 'STUKNIJ TUŻ PRZED PROGIEM = WYBICIE',
      cpu: 'KOMPUTER SKACZE…', wind: 'WIATR', head: 'w twarz', tail: 'w plecy', lean: 'POCHYLENIE', fwd: 'DO PRZODU', back: 'DO TYŁU', sweet: 'IDEALNIE', pullDown: 'POCHYL DO PRZODU!', pullUp: 'ZA DUŻO DO PRZODU!', air: 'powietrze', speed: 'prędkość', m: 'm', pts: 'pkt', dist: 'odległość', style: 'noty', total: 'razem', place: 'miejsce',
      two: 'NA DWIE PŁOZY', tele: 'RĘKA W GÓRĘ!', shaky: 'NIEPEWNIE…', fall: { stall: 'ZA DUŻO DO TYŁU — UPADEK', dive: 'NOSEM W ŚNIEG — UPADEK', noland: 'BEZ LĄDOWANIA — UPADEK', hard: 'ZA TWARDO — UPADEK', tele: 'RĘKA NIE WYSZŁA — UPADEK', early: 'ZA WCZEŚNIE DO LĄDOWANIA — UPADEK', dsq: 'NIE RUSZYŁ — DYSKWALIFIKACJA' },
      early: 'ZA WCZEŚNIE', late: 'ZA PÓŹNO', perfect: 'IDEALNE WYBICIE', none: 'BEZ WYBICIA', leader: 'LIDER', next: 'DALEJ',
    } : {
      series: n => `ROUND ${n}/${SERIES}`, gate: k => `${k} — GO`, inrun: k => `${k} JUST BEFORE THE EDGE = TAKE OFF`,
      fly: (d, u, j, t) => `HOLD ${d} = LEAN FORWARD (YOU TIP BACK BY YOURSELF) · ${u} = BACK · ${j} = LAND · ${t} = HAND UP`,
      flyTouch: 'MOUSE / FINGER BELOW THE TAKEOFF POINT = LEAN FORWARD · CLICK / TAP = LAND · RIGHT BUTTON / SECOND FINGER = HAND UP', gateTouch: 'TAP — GO', inrunTouch: 'TAP JUST BEFORE THE EDGE = TAKE OFF',
      cpu: 'COMPUTER JUMPING…', wind: 'WIND', head: 'head', tail: 'tail', lean: 'LEAN', fwd: 'FORWARD', back: 'BACK', sweet: 'SWEET SPOT', pullDown: 'LEAN FORWARD!', pullUp: 'TOO FAR FORWARD!', air: 'airspeed', speed: 'speed', m: 'm', pts: 'pts', dist: 'distance', style: 'judges', total: 'total', place: 'place',
      two: 'ON BOTH RUNNERS', tele: 'HAND UP!', shaky: 'SHAKY…', fall: { stall: 'TOO FAR BACK — FALL', dive: 'NOSE INTO THE SNOW — FALL', noland: 'NO LANDING — FALL', hard: 'TOO HARD — FALL', tele: 'HAND-UP FAILED — FALL', early: 'LANDING TOO EARLY — FALL', dsq: 'DID NOT START — DISQUALIFIED' },
      early: 'TOO EARLY', late: 'TOO LATE', perfect: 'PERFECT TAKEOFF', none: 'NO TAKEOFF', leader: 'LEADER', next: 'NEXT',
    };
    const name = h => (PL ? h.pl : h.en);
    const R = players.map(p => ({ p, jumps: [], total: 0 }));
    let series = 1, queue = R.slice(), qi = 0, cur = null, J = null, ctrl = null, phase = 'wait', pt = 0, time = 0, done = false;
    let ptrY = null, anchorY = null, tdown = null, msg = null, msgT = 0, cam = { x: hill.inrun[0][0], y: hill.inrun[0][1], vx: 0, vy: 0 }, camReady = false;
    const seedBase = Number.isFinite(tune.seed) ? tune.seed : Math.floor(Math.random() * 2 ** 31);
    let jumpNo = 0;
    const leader = () => R.reduce((b, r) => (!b || r.total > b.total ? r : b), null);
    const bestDist = () => { let b = 0; for (const r of R) for (const j of r.jumps) if (j.dist > b) b = j.dist; return b; };

    function startJump() {
      cur = queue[qi]; jumpNo++;
      const seed = (seedBase + jumpNo * 7919) >>> 0;
      const wind = Number.isFinite(tune.wind) ? tune.wind : C.windFor(seed, hill);
      J = C.newJump(hill, wind, seed); ctrl = null; ptrY = null; anchorY = null; tdown = null; msg = null; fxReset();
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
      play(dt, ev, bphase);
      fxUpdate(dt); follow(dt);   // the view and the snow follow the game clock (not the wall clock): the same at any frame rate and in tests
    }
    function play(dt, ev, bphase) {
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
          inp.lean += ptrRate() * dt;   // mouse / finger: the offset from the takeoff point is a lean RATE, like holding a key (bounded by the screen)
          if (J.phase !== 'flight') inp.lean = 0;
        }
        const before = J.phase;
        C.step(J, dt, inp);
        if (before === 'inrun' && J.phase === 'flight') { takeoffNote(); snd.takeoff(J.q || 0); anchorY = ptrY; burst(18, 3.5, 2); }
        if (before === 'flight' && J.phase !== 'flight') {
          snd.land(J.fell); burst(J.fell ? 56 : 34, J.fell ? 8 : 5.5, 0);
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
    // Mouse / finger lean. The lean is a RATE (like holding a key): the vertical offset of the pointer from where it was at takeoff
    // (a finger: from where it touched down) is the rate, full rate (= the keyboard's) at PTR_FULL board px, a small dead zone around 0.
    // A rate, not a position delta, so it can be held and never runs out of screen. A finger lands with a TAP (decided on release, so a drag
    // down is a lean and not an instant landing); a mouse lands with a click; right button / second finger = hand up.
    const PTR_DEAD = 3, PTR_FULL = 30;
    function ptrRate() {
      if (ptrY === null || anchorY === null || !J || J.phase !== 'flight') return 0;
      if (cur && cur.p.ctrl === 'touch' && tdown === null && lastTouch) return 0;   // a finger leans only while it is down
      const off = ptrY - anchorY, a = Math.abs(off); if (a <= PTR_DEAD) return 0;
      return Math.sign(off) * Math.min(1, (a - PTR_DEAD) / (PTR_FULL - PTR_DEAD)) * C.TUNE.leanKey;
    }
    let lastTouch = false;
    function pointer(kind, x, y, p, e) {
      if (!cur || cur.p.cpu || cur.p.ctrl !== 'touch') return;
      const touch = !!(e && e.pointerType === 'touch'); if (e) lastTouch = touch;
      if (kind === 'down') {
        const tele = !!(e && (e.button === 2 || e.isPrimary === false));
        if (phase === 'panel') { cur.pend = null; if (pt > .6) nextJump(); return; }
        if (tele) { cur.pend = { tele: true, go: true }; return; }
        ptrY = y;
        if (touch && J && J.phase === 'flight') { tdown = { y, t: time, moved: false }; anchorY = y; return; }   // tap (= land) or drag (= lean): decided on release
        cur.pend = { jump: true, go: true };
      } else if (kind === 'move') {
        if (e && e.isPrimary === false) return;
        if (touch && !tdown && !(e.buttons & 1)) return;
        ptrY = y; if (tdown && Math.abs(y - tdown.y) > 10) tdown.moved = true;
      } else if (kind === 'up' && touch && e.isPrimary !== false) {
        if (tdown && !tdown.moved && time - tdown.t < .5 && J && J.phase === 'flight') cur.pend = { jump: true, go: true };
        tdown = null; if (J && J.phase !== 'flight') ptrY = null;
      }
    }
    const finished = () => done;
    function results() {
      return R.map(r => ({ slot: r.p.slot, score: r.jumps.length ? r.total : null,
        note: r.jumps.map(j => `${j.dist.toFixed(1)} m${j.fell ? '*' : ''}`).join(' + '),
        proof: { hill: hill.id, jumps: r.jumps.map(j => ({ dist: j.dist, points: j.points, fell: j.fell })) } }));
    }

    /* ------------------------------------------------------------------ snow effects (game clock, preallocated, no garbage) */
    // (a) background snowfall as streaks: falls, is carried by the wind (head wind blows it back toward the inrun) and streams past with the camera
    const NF = 150, fxF = new Float32Array(NF * 3); for (let i = 0; i < NF; i++) { fxF[i * 3] = Math.random() * W; fxF[i * 3 + 1] = Math.random() * H; fxF[i * 3 + 2] = .4 + Math.random(); }
    const WV = 24;   // board px per second of snow drift per m/s of wind (a visual scale: the snow shows the wind, it does not measure it)
    const dirScreen = hd => (hd >= 0 ? 1 : -1) * (MIR ? 1 : -1);   // where the air goes on screen: head wind blows toward the inrun
    let flakeVx = 0;
    // (b) world-space particles: spray off the runners, take-off and touch-down bursts, and the snow the sled sheds in the air (it hangs in the wind)
    const NP = 240, pX = new Float32Array(NP), pY = new Float32Array(NP), pVx = new Float32Array(NP), pVy = new Float32Array(NP), pL = new Float32Array(NP), pM = new Float32Array(NP), pS = new Float32Array(NP), pK = new Uint8Array(NP);
    let pCur = 0, accSpray = 0, accWake = 0;
    const fxStat = { spray: 0, wake: 0, bursts: 0, emitted: 0 };
    function fxReset() { pL.fill(0); accSpray = accWake = 0; }
    function spawn(x, y, vx, vy, life, size, kind) {
      let i = -1; for (let k = 0; k < NP; k++) { const j = (pCur + k) % NP; if (pL[j] <= 0) { i = j; break; } }
      if (i < 0) i = pCur = (pCur + 1) % NP; else pCur = (i + 1) % NP;
      pX[i] = x; pY[i] = y; pVx[i] = vx; pVy[i] = vy; pL[i] = pM[i] = life; pS[i] = size; pK[i] = kind; fxStat.emitted++;
    }
    const rnd = () => Math.random() - .5;
    function burst(n, sp, kind) {   // a puff of snow at the take-off and the touch-down
      if (!J) return; fxStat.bursts++;
      for (let i = 0; i < n; i++) spawn(J.x + rnd() * 1.6, J.y + .2, -J.vx * .1 + rnd() * sp * 1.4, sp * (.4 + Math.random()), .5 + Math.random() * .7, 1 + Math.random() * 1.6, kind || 0);
    }
    function fxUpdate(dt) {
      dt = Math.min(dt, .05);
      const head = J ? J.wind : 0, dS = dirScreen(head), vwx = -head * 1.5;   // world air velocity (m/s, +x = the jump direction): a head wind blows it back
      flakeVx = dS * Math.abs(head) * WV; const camSv = (MIR ? 1 : -1) * cam.vx * pxm;
      for (let i = 0; i < NF; i++) {
        const k = i * 3, z = fxF[k + 2];
        fxF[k + 1] += (18 + z * 22) * dt; fxF[k] += (Math.sin(time * .8 + i) * 5 + flakeVx * (.5 + z * .5) + camSv * (.25 + z * .55)) * dt;
        if (fxF[k + 1] > H) { fxF[k + 1] = -4; fxF[k] = Math.random() * W; } if (fxF[k] < -10) fxF[k] += W + 20; else if (fxF[k] > W + 10) fxF[k] -= W + 20;
      }
      if (J && !J.dsq) {
        const sp = J.speed || 0;
        if ((J.phase === 'inrun' && !J.airborne) && sp > 2) accSpray += dt * (8 + sp * .9);
        else if ((J.phase === 'landed' || J.phase === 'fallen') && sp > 1.5) accSpray += dt * (14 + sp * 3.2);
        const heavy = J.phase !== 'inrun';
        while (accSpray >= 1) { accSpray--; spawn(J.x - 1.1, J.y + .15, -sp * (heavy ? .22 : .1) + rnd() * 2, (heavy ? 2.4 : 1.2) + Math.random() * (heavy ? 4 : 2), (heavy ? .6 : .4) + Math.random() * .4, .8 + Math.random() * (heavy ? 2 : 1.2), 0); fxStat.spray++; }
        if (J.phase === 'flight') { accWake += dt * 30; while (accWake >= 1) { accWake--; spawn(J.x - 1.5, J.y + .3 + rnd() * .8, J.vx * .1, rnd() * .6, 1.3 + Math.random() * .8, 1 + Math.random() * 1.2, 1); fxStat.wake++; } }
      }
      for (let i = 0; i < NP; i++) {
        if (pL[i] <= 0) continue; pL[i] -= dt;
        if (pK[i] === 1) { pVx[i] += (vwx - pVx[i]) * Math.min(1, 2.2 * dt); pVy[i] += (.4 - pVy[i]) * Math.min(1, dt); }   // snow shed in the air hangs in the air and drifts with the wind
        else { pVy[i] -= 9.81 * .4 * dt; pVx[i] *= 1 - Math.min(1, 1.6 * dt); }
        pX[i] += pVx[i] * dt; pY[i] += pVy[i] * dt;
      }
    }
    function drawFx(c) {   // world layer: spray and shed snow
      c.fillStyle = '#ffffff';
      for (let i = 0; i < NP; i++) {
        if (pL[i] <= 0) continue; const a = Math.min(1, pL[i] / pM[i] * 1.6); c.globalAlpha = (pK[i] === 1 ? .55 : .9) * a;
        const r = Math.max(2, pS[i] * pxm * .3); c.fillRect(sx(pX[i]) - r / 2, sy(pY[i]) - r / 2, r, r);
      }
      c.globalAlpha = 1;
    }
    function drawSnow(c) {   // screen layer: streaks long enough to read the wind and the speed
      c.strokeStyle = 'rgba(255,255,255,.8)';
      for (let i = 0; i < NF; i++) {
        const k = i * 3, z = fxF[k + 2], vx = flakeVx * (.5 + z * .5) + (MIR ? 1 : -1) * cam.vx * pxm * (.25 + z * .55), vy = 18 + z * 22, L = .045;
        c.lineWidth = z * 1.6; c.beginPath(); c.moveTo(fxF[k], fxF[k + 1]); c.lineTo(fxF[k] - vx * L, fxF[k + 1] - vy * L); c.stroke();
      }
    }
    /* ------------------------------------------------------------------ drawing */
    const sx = x => W * .5 + (x - cam.x) * pxm, sy = y => H * .5 - (y - cam.y) * pxm;
    const scrX = x => (MIR ? W - sx(x) : sx(x));   // where the world x lands on the screen (the world layer is mirrored)
    function follow(dt) {   // fixed screen offset: rigid in x, damped in y with the vertical speed fed forward; driven by the game clock only
      if (!J) return;
      const ox = cam.x, oy = cam.y, tx = J.x + (MIR ? 1 : -1) * LEAD_PX / pxm, ty = J.y + 34 / pxm;
      if (!camReady) { cam.x = tx; cam.y = ty; cam.vx = cam.vy = 0; camReady = true; return; }
      cam.y += J.rvy * dt; cam.y += (ty - cam.y) * Math.min(1, dt * 2.5); cam.x = tx;
      cam.vx = dt > 0 ? (cam.x - ox) / dt : 0; cam.vy = dt > 0 ? (cam.y - oy) / dt : 0;
    }
    function drawSled(c) {   // wooden sled with curled runners, about 1.7 m long, drawn in the rider's frame
      c.fillStyle = '#6b3f1d'; c.fillRect(-26, -3, 50, 5);
      c.fillStyle = '#8a5428'; for (let k = 0; k < 4; k++) c.fillRect(-24 + k * 12, -6, 9, 4);
      c.strokeStyle = '#2a2a33'; c.lineWidth = 2.2; c.beginPath(); c.moveTo(-26, 6); c.lineTo(22, 6); c.quadraticCurveTo(32, 6, 30, -4); c.stroke();
      c.fillStyle = '#2a2a33'; c.fillRect(-18, 1, 3, 5); c.fillRect(10, 1, 3, 5);
    }
    const RS = 1.45;   // the rider is drawn bigger than the world scale: you must read the pose
    function drawRider(c) {
      if (!J) return;
      const X = sx(J.x), Y = sy(J.y), atlas = cur.p.atlas;
      const fell = J.fell && (J.phase === 'fallen' || J.phase === 'flight');
      c.save(); c.translate(X, Y); c.rotate(-J.pitch); c.scale(RS, RS);
      if (!fell) {
        c.save(); c.translate(0, -8); c.scale(1.2, 1.2); drawSled(c); c.restore();
        const rr = J.pose ? J.pose.rider : 0;   // the rider turns on the sled with the lean: forward lean = head down
        c.save(); c.translate(0, -8); c.rotate(-rr); c.translate(0, 8);
        if (!drawSprite(c, atlas, ['lying_front', 'dash', 'stand'], 3, -11, 1, .44)) { c.fillStyle = cur.p.color; c.fillRect(-18, -20, 36, 10); }
        c.restore();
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
        c.font = '10px PixelifySans'; c.fillStyle = '#10141f'; txt(cur.p.tag, X + 1, Y - 62, 'center'); c.fillStyle = cur.p.color; txt(cur.p.tag, X, Y - 63, 'center');
      }
    }
    const fmt1 = v => v.toFixed(1);
    function keyHint(a) {
      const p = cur.p; if (p.ctrl === 'touch') return '';
      if (p.ctrl.startsWith('pad')) return { jump: 'A', tele: 'B', up: '↑', down: '↓' }[a];
      return api.keyLabel(p, a);
    }
    // The lean gauge: the rider's forward lean in degrees on a bar, the sweet spot painted green. You can SEE the angle you hold and whether
    // the rider is drifting back (he does, by himself). Also exposed to tests through debug().hud.
    function gauge() {
      const lb = C.TUNE.leanBand, lean = J ? J.lean : 0, deg = lean / DEG, lo = lb[0] / DEG, hi = lb[1] / DEG;
      const state = !J || J.phase !== 'flight' ? 'idle' : lean < lb[0] ? 'back' : lean > lb[1] ? 'fwd' : 'sweet';
      return { deg, lo, hi, state, range: 40 };
    }
    function drawGauge(c) {
      if (!J || J.ph >= 8 || !['gate', 'inrun', 'flight'].includes(J.phase) || cur.p.cpu && J.phase === 'gate') return;   // not while the landing is prepared: the rider sits upright then
      const g = gauge(), x = 10, y = 88, w = 232, h = 50, bx = x + 10, bw = w - 20, by = y + 28;
      c.fillStyle = 'rgba(8,12,40,.82)'; c.fillRect(x, y, w, h);
      c.font = '11px PixelifySans'; c.fillStyle = '#c8cee0'; c.fillText(TX.lean, x + 10, y + 16);
      const px = d => bx + (Math.max(-g.range, Math.min(g.range, d)) + g.range) / (2 * g.range) * bw;
      c.fillStyle = 'rgba(200,206,224,.18)'; c.fillRect(bx, by, bw, 8);
      c.fillStyle = 'rgba(124,255,107,.75)'; c.fillRect(px(g.lo), by - 2, px(g.hi) - px(g.lo), 12);
      c.fillStyle = 'rgba(200,206,224,.5)'; c.fillRect(px(0) - .5, by - 4, 1, 16);
      const col = g.state === 'sweet' ? '#7cff6b' : g.state === 'idle' ? '#c8cee0' : '#ffd21f', mx = px(g.deg);
      c.fillStyle = col; c.beginPath(); c.moveTo(mx, by - 5); c.lineTo(mx - 5, by - 12); c.lineTo(mx + 5, by - 12); c.closePath(); c.fill(); c.fillRect(mx - 1, by - 5, 2, 15);
      c.textAlign = 'right'; c.fillStyle = col; c.fillText(`${g.deg >= 0 ? '+' : ''}${g.deg.toFixed(0)}°  ${g.deg >= 0 ? TX.fwd : TX.back}`, x + w - 10, y + 16); c.textAlign = 'left';
      c.font = '9px PixelifySans'; c.fillStyle = 'rgba(200,206,224,.6)'; c.fillText(TX.back, bx, by + 22); c.textAlign = 'right'; c.fillText(TX.fwd, bx + bw, by + 22); c.textAlign = 'center'; c.fillStyle = 'rgba(124,255,107,.8)'; c.fillText(TX.sweet, (px(g.lo) + px(g.hi)) / 2, by + 22); c.textAlign = 'left';
      if (g.state === 'back' && J.lean < lbWarn()) { c.font = '18px PixelifySans'; c.textAlign = 'center'; c.fillStyle = '#10141f'; c.fillText(TX.pullDown, W / 2 + 1, 211); c.fillStyle = '#ffd21f'; c.fillText(TX.pullDown, W / 2, 210); c.textAlign = 'left'; }
      else if (g.state === 'fwd' && J.lean > C.TUNE.leanBand[1] + .25) { c.font = '18px PixelifySans'; c.textAlign = 'center'; c.fillStyle = '#10141f'; c.fillText(TX.pullUp, W / 2 + 1, 211); c.fillStyle = '#ff9a5e'; c.fillText(TX.pullUp, W / 2, 210); c.textAlign = 'left'; }
    }
    const lbWarn = () => C.TUNE.leanBand[0] - .12;
    function drawHud(c) {
      const box = (x, y, w, h) => { c.fillStyle = 'rgba(8,12,40,.82)'; c.fillRect(x, y, w, h); };
      box(10, 8, 340, 74);
      c.font = '13px PixelifySans'; c.fillStyle = '#ffd21f'; c.fillText(`${name(hill)}  K-${hill.K}  HS-${hill.HS}`, 18, 26);
      c.font = '11px PixelifySans'; c.fillStyle = '#c8cee0'; c.fillText(TX.series(series), 18, 42);
      if (cur) { c.fillStyle = cur.p.color; c.fillText(`${cur.p.name}  ${cur.p.tag}`, 100, 42); }
      if (J) {   // wind (live, it gusts): green = head wind (helps), red = tail wind; the windsock and the arrow point where the air goes on screen
        const w = J.wind, col = w >= 0 ? '#7cff6b' : '#ff6b5e', dir = dirScreen(w);
        c.fillStyle = col; c.fillText(`${TX.wind} ${w >= 0 ? TX.head : TX.tail} ${Math.abs(w).toFixed(1)} m/s`, 18, 58);
        const ax = 300, ay = 52, len = 10 + Math.abs(w) * 5;
        c.strokeStyle = col; c.lineWidth = 3; c.beginPath(); c.moveTo(ax - dir * len / 2 - 6 * dir, ay + 12); c.lineTo(ax + dir * len / 2 - 6 * dir, ay + 12); c.lineTo(ax + dir * (len / 2 - 5) - 6 * dir, ay + 8); c.moveTo(ax + dir * len / 2 - 6 * dir, ay + 12); c.lineTo(ax + dir * (len / 2 - 5) - 6 * dir, ay + 16); c.stroke();
        S.art.windsock(c, ax - 25, ay + 8, 36, dir, Math.min(1, Math.abs(w) / 3.6), time, .8);
        const sp = J.phase === 'flight' ? Math.hypot(J.vx + w, J.vy) : J.v0;
        if (sp) { c.fillStyle = '#c8cee0'; c.fillText(`${J.phase === 'flight' ? TX.air : TX.speed} ${fmt1(sp * 3.6)} km/h`, 18, 74); }
      }
      drawGauge(c);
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
      if (J && !camReady) follow(0);
      const k = { W, H, cam, pxm, sx, sy, hill, scene, time, best: bestDist(), txt, lang: PL ? 'pl' : 'en', wind: J ? { head: J.wind, speed: J.W.speed } : null };
      c.save(); if (MIR) { c.translate(W, 0); c.scale(-1, 1); }   // viewer west of the hill looking east: north (the jump direction) is on the left
      S.art.sky(c, k); S.art.silhouettes(c, k); S.art.hillBody(c, k); drawFx(c); drawRider(c);
      c.restore(); curCtx = null;
      drawSnow(c); drawHud(c); drawPanel(c);
      if (innerHeight > innerWidth * 1.15) { c.font = '13px PixelifySans'; c.textAlign = 'center'; c.fillStyle = 'rgba(8,12,40,.82)'; c.fillRect(W / 2 - 150, H - 74, 300, 20); c.fillStyle = '#ffd21f'; c.fillText(PL ? 'obróć telefon poziomo, będzie większe' : 'turn the phone sideways for a bigger view', W / 2, H - 60); c.textAlign = 'left'; }
      if (bphase === 'count' || (phase === 'wait')) { c.font = '30px PixelifySans'; c.textAlign = 'center'; c.fillStyle = '#ffd21f'; c.fillText(name(hill), W / 2, H * .4); c.textAlign = 'left'; }
    }
    function go() { sfx('tick'); }
    function debug() {
      return { hill: hill.id, K: hill.K, HS: hill.HS, pxm, series, phase, time, qi, order: queue.map(r => r.p.slot), cur: cur ? cur.p.slot : null, cam: { ...cam },
        jump: J ? { phase: J.phase, t: J.t, x: J.x, y: J.y, v: J.v, vx: J.vx, vy: -J.vy, pitch: J.pitch, lean: J.lean, q: J.q, pressAt: J.pressAt, early: !!J.early, toEdge: J.airborne || J.landed ? null : (hill.takeoffX - J.X) / Math.max(1, J.speed), land: J.land, dist: J.dist, points: J.points, fell: J.fell, why: J.why, wind: J.wind, v0: J.v0, vn: J.vn, prep: J.prep, shaky: !!J.shaky, ground: C.surf(hill, J.x).y, slope: C.surf(hill, J.x).a } : null,
        skill: cur && cur.skill !== undefined ? cur.skill : null, view: scene.view, venue, sound: snd.debug(),
        // what the player sees, for tests: the lean gauge, the wind (HUD value, drift of the snow on screen, windsock strength), the rider's place on the screen
        hud: J ? { lean: gauge(), pose: J.pose ? { sled: J.pose.sled, rider: J.pose.rider, body: J.pose.body } : null, airT: J.airT, head: J.wind, windSpeed: J.W.speed, sockStrength: Math.min(1, Math.abs(J.wind) / 3.6), sockDir: dirScreen(J.wind), snowDriftPx: flakeVx, airKmh: J.phase === 'flight' ? Math.hypot(J.vx + J.wind, J.vy) * 3.6 : null } : null,
        scr: J ? { x: scrX(J.x), y: sy(J.y), W, H } : null,
        fx: { spray: fxStat.spray, wake: fxStat.wake, bursts: fxStat.bursts, emitted: fxStat.emitted, alive: pL.reduce((n, v) => n + (v > 0 ? 1 : 0), 0), flakes: NF },
        billboards: S.art.billboards,
        scene: { items: scene.items.length, houses: scene.items.filter(i => i.t === 'house' || i.t === 'barn').length, trees: scene.items.filter(i => i.t === 'tree').length, church: scene.church ? { wx: scene.church.wx, d: scene.church.d } : null, rectory: scene.rectory ? { wx: scene.rectory.wx, d: scene.rectory.d } : null, riverWx: scene.riverWx },
        players: R.map(r => ({ slot: r.p.slot, cpu: r.p.cpu, total: r.total, jumps: r.jumps.map(j => ({ dist: j.dist, points: j.points, fell: j.fell, why: j.why, land: j.land, style: j.style.sum })) })) };
    }
    S.game = { hill, R, scene, venue, snd, get J() { return J; } };
    function dispose() { snd.dispose(); }
    return { countLen: .6, update, go, finished, results, draw, debug, pointer, dispose };
  }
  S.create = create; S.core = C;
})();
