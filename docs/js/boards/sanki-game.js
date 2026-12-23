/* SKOKI NARCIARSKIE — the game module behind docs/js/boards/sanki.js (loaded on demand, not at page start).
   Turn-based like Deluxe Ski Jump 2: every player jumps in turn. KONKURS: one hill, two series, the second worst-first.
   PUCHAR CHŁOPKOWA: every hill in order, one series each, a running table, a podium at the end. After a human jump a
   slow-motion replay (the jump re-simulated from the recorded inputs; automatic for a new hill record).
   Physics, hills, judges and the CPU autopilot live in sanki-core.js, the skier figure in sanki-jumper.js; this file
   runs turns, reads input and draws the HUD. All art is procedural; heads come from the BIJATYKA character sheets the
   board lobby already loads, so the minigame adds no image files. */
'use strict';
(function () {
  const C = window.__sankiCore;
  const DEG = C.DEG, SERIES = 2;
  const PXM = { wapnica: 10, kosciol: 9, soltys: 8, mamut: 6, melioranka: 5 };   // board px per metre, per hill (bigger hills: a smaller scale)
  const LONG_KEY = 'ark_board_sanki_longest_v1';   // longest standing human jump per hill and gear on this computer
  const CUP_KEY = 'ark_board_sanki_cup_v1';        // best cup total per gear on this computer (never mixed with contest records)
  const readLS = k => { try { const v = JSON.parse(localStorage.getItem(k)); return v && typeof v === 'object' ? v : {}; } catch (e) { return {}; } };
  const writeLS = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode */ } };
  const SNAP = ['phase', 'ph', 't', 'x', 'y', 'X', 'Y', 'vx', 'vy', 'pitch', 'lean', 'knee', 'ski', 'land', 'prepAt', 'q', 'fell', 'why', 'braking', 'speed', 'airborne', 'landed', 'slopeA', 'rvy', 'dist', 'wind'];
  const LEAD_PX = 120;   // the rider is held this many board px ahead of the screen centre, in the direction of the jump (a fixed offset: stable view)
  const S = window.__sanki = window.__sanki || { tune: {} };

  function create(api, opts) {
    const { PL, W, H, players, sfx, drawSprite } = api;
    const tune = S.tune || {};
    const gear = opts.gear === 'sled' ? 'sled' : 'ski', skis = gear === 'ski', cup = opts.mode === 'cup';
    const cupHills = cup ? C.HILLS.map(h => h.id) : null;
    const series_n = cup ? 1 : SERIES;
    const pick = opts.hill && opts.hill !== 'random' ? opts.hill : C.HILLS[Math.floor(Math.random() * C.HILLS.length)].id;
    const venue = S.venue ? S.venue(api.A) : null;
    let hill, pxm, scene, cupIdx = 0;
    function setHill(id) {
      hill = C.buildHill(C.HILLS.find(h => h.id === id) || C.HILLS.find(h => h.id === 'soltys'), gear);
      pxm = PXM[hill.id] || 8; scene = S.art.scene(api.A, venue, hill, pxm);
      if (S.game) { S.game.hill = hill; S.game.scene = scene; }
    }
    setHill(cup ? cupHills[0] : pick);
    const MIR = scene.view === 'east';
    const snd = S.sound.session();
    const TX = PL ? {
      series: n => `SERIA ${n}/${SERIES}`, gate: k => `${k} = RUSZAJ Z BELKI`, inrun: k => `${k} TUŻ PRZED PROGIEM = WYBICIE`,
      fly: (d, u, j, t) => [`TRZYMAJ ${d} = DO PRZODU (SAM SIĘ ODCHYLASZ) · ${u} = DO TYŁU`, `PRZED ZESKOKIEM: ${j} = ${skis ? 'NA DWIE NOGI' : 'NA DWIE PŁOZY'} · ${t} = ${skis ? 'TELEMARK' : 'RĘKA W GÓRĘ'}`],
      flyTouch: ['MYSZ / PALEC PONIŻEJ PUNKTU WYBICIA = DO PRZODU', `KLIK / STUKNIĘCIE = LĄDUJ · PRAWY PRZYCISK / DRUGI PALEC = ${skis ? 'TELEMARK' : 'RĘKA W GÓRĘ'}`], gateTouch: 'STUKNIJ = RUSZAJ Z BELKI', inrunTouch: 'STUKNIJ TUŻ PRZED PROGIEM = WYBICIE',
      cpu: 'KOMPUTER SKACZE…', wind: 'WIATR', head: 'w twarz', tail: 'w plecy', lean: 'POCHYLENIE', fwd: 'DO PRZODU', back: 'DO TYŁU', sweet: 'IDEALNIE', pullDown: 'POCHYL DO PRZODU!', pullUp: 'ZA DUŻO DO PRZODU!', air: 'powietrze', speed: 'prędkość', m: 'm', pts: 'pkt', dist: 'za odległość', style: 'noty sędziów', total: 'razem', place: 'miejsce',
      two: skis ? 'NA DWIE NOGI' : 'NA DWIE PŁOZY', tele: skis ? 'TELEMARK!' : 'RĘKA W GÓRĘ!', shaky: 'NIEPEWNIE…', fall: { stall: 'ZA DUŻO DO TYŁU — UPADEK', dive: 'NOSEM W ŚNIEG — UPADEK', noland: 'BEZ LĄDOWANIA — UPADEK', hard: 'ZA TWARDO — UPADEK', tele: (skis ? 'TELEMARK' : 'RĘKA') + ' NIE WYSZŁA — UPADEK', early: 'ZA WCZEŚNIE DO LĄDOWANIA — UPADEK', dsq: 'BRAK STARTU — DYSKWALIFIKACJA' },
      early: 'ZA WCZEŚNIE', late: 'ZA PÓŹNO', perfect: 'IDEALNE WYBICIE', none: 'BEZ WYBICIA', leader: 'LIDER', next: 'DALEJ',
      record: 'REKORD SKOCZNI', newRecord: 'NOWY REKORD SKOCZNI!', replay: 'POWTÓRKA', slow: 'zwolnione tempo', skip: k => `${k} = pomiń`, cup: 'PUCHAR CHŁOPKOWA', hillOf: (i, n) => `skocznia ${i}/${n}`,
      table: 'KLASYFIKACJA PUCHARU', thisHill: 'ta skocznia', sum: 'suma', nextHill: n => `NASTĘPNA: ${n}`, cupDone: 'PUCHAR CHŁOPKOWA — PODIUM', wins: 'WYGRYWA', again: 'ENTER / R — JESZCZE RAZ     ESC — MENU', top: 'REKORDY NA TYM KOMPUTERZE', medal: ['', 'BRĄZ', 'SREBRO', 'ZŁOTO'], newBest: 'NOWY REKORD!', falls: '* = upadek', cupBest: 'najlepszy wynik pucharu na tym komputerze', rotate: 'obróć telefon poziomo, będzie większe',
    } : {
      series: n => `ROUND ${n}/${SERIES}`, gate: k => `${k} = PUSH OFF THE BAR`, inrun: k => `${k} JUST BEFORE THE EDGE = TAKE OFF`,
      fly: (d, u, j, t) => [`HOLD ${d} = LEAN FORWARD (YOU TIP BACK BY YOURSELF) · ${u} = BACK`, `BEFORE THE SLOPE: ${j} = ${skis ? 'TWO-FOOTED' : 'BOTH RUNNERS'} · ${t} = ${skis ? 'TELEMARK' : 'HAND UP'}`],
      flyTouch: ['MOUSE / FINGER BELOW THE TAKEOFF POINT = LEAN FORWARD', `CLICK / TAP = LAND · RIGHT BUTTON / SECOND FINGER = ${skis ? 'TELEMARK' : 'HAND UP'}`], gateTouch: 'TAP = PUSH OFF THE BAR', inrunTouch: 'TAP JUST BEFORE THE EDGE = TAKE OFF',
      cpu: 'COMPUTER JUMPING…', wind: 'WIND', head: 'head', tail: 'tail', lean: 'LEAN', fwd: 'FORWARD', back: 'BACK', sweet: 'SWEET SPOT', pullDown: 'LEAN FORWARD!', pullUp: 'TOO FAR FORWARD!', air: 'airspeed', speed: 'speed', m: 'm', pts: 'pts', dist: 'distance points', style: 'judges', total: 'total', place: 'place',
      two: skis ? 'TWO-FOOTED' : 'ON BOTH RUNNERS', tele: skis ? 'TELEMARK!' : 'HAND UP!', shaky: 'SHAKY…', fall: { stall: 'TOO FAR BACK — FALL', dive: 'NOSE INTO THE SNOW — FALL', noland: 'NO LANDING — FALL', hard: 'TOO HARD — FALL', tele: (skis ? 'TELEMARK' : 'HAND-UP') + ' FAILED — FALL', early: 'LANDING TOO EARLY — FALL', dsq: 'DID NOT START — DISQUALIFIED' },
      early: 'TOO EARLY', late: 'TOO LATE', perfect: 'PERFECT TAKEOFF', none: 'NO TAKEOFF', leader: 'LEADER', next: 'NEXT',
      record: 'HILL RECORD', newRecord: 'NEW HILL RECORD!', replay: 'REPLAY', slow: 'slow motion', skip: k => `${k} = skip`, cup: 'CHŁOPKÓW CUP', hillOf: (i, n) => `hill ${i}/${n}`,
      table: 'CUP STANDINGS', thisHill: 'this hill', sum: 'total', nextHill: n => `NEXT: ${n}`, cupDone: 'CHŁOPKÓW CUP — PODIUM', wins: 'WINNER', again: 'ENTER / R — AGAIN     ESC — MENU', top: 'RECORDS ON THIS COMPUTER', medal: ['', 'BRONZE', 'SILVER', 'GOLD'], newBest: 'NEW RECORD!', falls: '* = fall', cupBest: 'best cup total on this computer', rotate: 'turn the phone sideways for a bigger view',
    };
    const name = h => (PL ? h.pl : h.en);
    const R = players.map(p => ({ p, jumps: [], total: 0 }));
    let series = 1, queue = R.slice(), qi = 0, cur = null, J = null, ctrl = null, phase = 'wait', pt = 0, time = 0, done = false;
    let ptrY = null, anchorY = null, tdown = null, msg = null, msgT = 0, cam = { x: hill.inrun[0][0], y: hill.inrun[0][1], vx: 0, vy: 0 }, camReady = false;
    let fig = S.jumper.create(), tape = null, rp = null, cheer = 0, ooh = 0;
    const longKey = () => `${hill.id}:${gear}`;
    const longest = () => { const e = readLS(LONG_KEY)[longKey()]; return e && Number.isFinite(e.d) ? e : null; };
    const seedBase = Number.isFinite(tune.seed) ? tune.seed : Math.floor(Math.random() * 2 ** 31);
    let jumpNo = 0;
    const leader = () => R.reduce((b, r) => (!b || r.total > b.total ? r : b), null);
    const bestDist = id => { let b = 0; for (const r of R) for (const j of r.jumps) if ((!id || j.hill === id) && j.dist > b) b = j.dist; return b; };   // longest of this contest (on this hill)

    function startJump() {
      cur = queue[qi]; jumpNo++;
      const seed = (seedBase + jumpNo * 7919) >>> 0;
      const wind = Number.isFinite(tune.wind) ? tune.wind : C.windFor(seed, hill);
      J = C.newJump(hill, wind, seed); ctrl = null; ptrY = null; anchorY = null; tdown = null; msg = null; fxReset();
      tape = { seed, wind, inputs: [] }; rp = null; fig = S.jumper.create(); cheer = ooh = 0;
      if (cur.p.cpu) {
        const target = Number.isFinite(cur.p.cpuScore) ? cur.p.cpuScore / SERIES : 105;
        const jitter = 1 + (C.rng(seed)() - .5) * .08;
        cur.skill = C.skillFor(hill, target * jitter, wind, seed); ctrl = C.autopilot(cur.skill);
      }
      phase = 'jump'; pt = 0; camReady = false;
      snd.bell();
    }
    function endJump() {
      const j = { hill: hill.id, dist: J.dist, points: J.points, dpts: J.dpts, style: J.style, fell: J.fell, why: J.why, land: J.land, wind: J.wind, q: J.q, v0: J.v0, shaky: !!J.shaky, record: false };
      cur.jumps.push(j); cur.total = Math.round(cur.jumps.reduce((s, x) => s + x.points, 0) * 10) / 10;
      let broke = false;
      if (!cur.p.cpu && !j.fell && j.dist > 0) {   // the longest standing human jump on this hill with this gear
        const all = readLS(LONG_KEY), prev = all[longKey()];
        if (!prev || !(j.dist <= prev.d)) { all[longKey()] = { d: j.dist, name: cur.p.name, at: Date.now() }; writeLS(LONG_KEY, all); j.record = !!prev; broke = !!prev; }
      }
      phase = 'panel'; pt = 0;
      if (broke && !tune.noReplay) startReplay(true);
    }
    const order = () => R.slice().sort((a, b) => a.total - b.total);   // worst first, the leader jumps last
    function nextJump() {
      qi++;
      if (qi >= queue.length) {
        if (cup) {
          if (cupIdx >= cupHills.length - 1) { finishCup(); return; }
          phase = 'table'; pt = 0; return;
        }
        if (series >= SERIES) { done = true; phase = 'over'; return; }
        series++; qi = 0; queue = order();
      }
      startJump();
    }
    function nextHill() { cupIdx++; setHill(cupHills[cupIdx]); queue = order(); qi = 0; startJump(); }
    let cupRecord = null;
    function finishCup() {
      done = true; phase = 'over';
      const humans = R.filter(r => !r.p.cpu).sort((a, b) => b.total - a.total);
      if (humans.length) {
        const all = readLS(CUP_KEY), prev = all[gear];
        if (!prev || humans[0].total > prev.score) { all[gear] = { score: humans[0].total, name: humans[0].p.name, at: Date.now() }; writeLS(CUP_KEY, all); }
        cupRecord = all[gear];
      } else cupRecord = readLS(CUP_KEY)[gear] || null;
    }

    /* ------------------------------------------------------------------ replay: the same jump again from the recorded inputs */
    const REPLAY_SPEED = .35;
    function startReplay(auto) {
      if (!tape || !tape.inputs.length) return false;
      const K = C.newJump(hill, tape.wind, tape.seed), frames = [], snap = () => { const f = {}; for (const k of SNAP) f[k] = K[k]; return f; };
      let off = -1, down = -1;
      for (const [dt, inp] of tape.inputs) {
        C.step(K, dt, inp.auto ? { auto: inp.auto } : Object.assign({}, inp));
        frames.push(snap());
        if (off < 0 && K.phase === 'flight') off = frames.length - 1;
        if (down < 0 && (K.phase === 'landed' || K.phase === 'fallen')) down = frames.length - 1;
      }
      if (off < 0 || down < 0) return false;
      const cuts = [[Math.max(0, off - 48), Math.min(frames.length - 1, off + 36)], [Math.max(off + 37, down - 54), Math.min(frames.length - 1, down + 54)]];
      rp = { frames, cuts, cut: 0, at: cuts[0][0], auto, dist: K.dist, fell: K.fell, off, down };
      phase = 'replay'; pt = 0; camReady = false; fig = S.jumper.create();
      return true;
    }
    function replayFrame() {
      const i = Math.floor(rp.at), a = rp.frames[i], b = rp.frames[Math.min(rp.frames.length - 1, i + 1)], u = rp.at - i, f = Object.assign({}, a);
      for (const k of ['x', 'y', 'X', 'Y', 'pitch', 'lean', 'knee', 'ski', 'vx', 'vy', 't']) if (a.phase === b.phase) f[k] = a[k] + (b[k] - a[k]) * u;
      f.good = !f.fell && rp.dist >= hill.K;
      return f;
    }
    function endReplay() { phase = 'panel'; pt = 0; rp = null; camReady = false; fig = S.jumper.create(); if (J) S.jumper.update(fig, J, 1); }
    const say = (t, k = 1.8) => { msg = t; msgT = k; };
    function takeoffNote() {
      if (J.q === null) return;
      if (J.pressAt === null) say(TX.none); else if (J.early) say(TX.early); else if (J.q >= .99) say(TX.perfect); else say(TX.late);
    }

    function update(dt, ev, bphase) {
      msgT = Math.max(0, msgT - dt);
      cheer = Math.max(0, cheer - dt * .28); ooh = Math.max(0, ooh - dt * .4);
      snd.update(phase === 'replay' || phase === 'table' ? null : J);
      play(dt, ev, bphase);
      const V = view();
      if (V) S.jumper.update(fig, V, phase === 'replay' ? dt * REPLAY_SPEED : dt);
      fxUpdate(phase === 'replay' ? dt * REPLAY_SPEED : dt); follow(phase === 'replay' ? dt * REPLAY_SPEED : dt);   // the view and the snow follow the game clock (not the wall clock): the same at any frame rate and in tests
    }
    // what is on screen: the live jump, or the replay's frame
    function view() {
      if (phase === 'replay' && rp) return replayFrame();
      if (J) J.good = !J.fell && J.dist !== null && J.dist >= hill.K;
      return J;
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
        if (tape && !J.landed || tape && J.t < 1.6) tape.inputs.push([dt, inp.auto ? { auto: inp.auto } : Object.assign({}, inp)]);
        C.step(J, dt, inp);
        if (before === 'inrun' && J.phase === 'flight') { takeoffNote(); snd.takeoff(J.q || 0); anchorY = ptrY; burst(18, 3.5, 2); }
        if (before === 'flight' && J.phase !== 'flight') {
          snd.land(J.fell); burst(J.fell ? 56 : 34, J.fell ? 8 : 5.5, 0);
          if (J.fell) { say(TX.fall[J.why] || TX.fall.hard, 2.4); snd.ooh(); ooh = 1; }
          else { say(J.land === 'tele' ? (J.shaky ? TX.shaky : TX.tele) : TX.two); const k = Math.max(.1, Math.min(1, (J.dist - hill.K * .7) / (hill.HS - hill.K * .7))); snd.cheer(k); cheer = .25 + .75 * k; }
        }
        if (J.phase === 'flight' && J.fell && J.why && !J.fellSaid) { J.fellSaid = true; say(TX.fall[J.why], 2.4); snd.ooh(); ooh = 1; }
        if ((J.phase === 'landed' || J.phase === 'fallen') && J.t > (tune.fast ? .05 : 1.4)) endJump();
        return;
      }
      if (phase === 'panel') {
        if (J) C.step(J, dt, {});
        const mine = cur && !cur.p.cpu, pressed = a => mine && pt > .6 && ev.some(e => e.action === a && e.slot === cur.p.slot);
        if (pressed('tele') && startReplay(false)) return;
        const skip = ev.some(e => e.action === 'jump' && !(queue[qi] && queue[qi].p.cpu) && pt > .6);
        if (pt > (tune.fast ? .05 : mine ? 7 : 3.2) || skip) nextJump();
        return;
      }
      if (phase === 'replay') {
        const skip = pt > .4 && ev.some(e => e.action === 'jump' || e.action === 'tele');
        rp.at += dt * 60 * REPLAY_SPEED;
        if (rp.at >= rp.cuts[rp.cut][1]) {
          if (rp.cut + 1 < rp.cuts.length) { rp.cut++; rp.at = rp.cuts[rp.cut][0]; camReady = false; fig = S.jumper.create(); }
          else { endReplay(); return; }
        }
        if (skip) endReplay();
        return;
      }
      if (phase === 'table') {
        const anyHuman = R.some(r => !r.p.cpu), skip = pt > .6 && ev.some(e => e.action === 'jump');
        if (skip || pt > (tune.fast ? .05 : anyHuman ? 15 : 6)) nextHill();
      }
    }
    // Mouse / finger lean. The lean is a RATE (like holding a key): the vertical offset of the pointer from where it was at takeoff
    // (a finger: from where it touched down) is the rate, full rate (= the keyboard's) at PTR_FULL board px, a small dead zone around 0.
    // A rate, not a position delta, so it can be held and never runs out of screen. A finger lands with a TAP (decided on release, so a drag
    // down is a lean and not an instant landing); a mouse lands with a click; right button / second finger = hand up.
    const PTR_DEAD = 3, PTR_FULL = 30;
    const BTN = { replay: { x: 184, y: 145, w: 196, h: 30 }, next: { x: 392, y: 145, w: 152, h: 30 } };   // the notes panel (also hit-tested for mouse / touch)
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
        if (phase === 'table') { if (pt > .6) nextHill(); return; }
        if (phase === 'replay') { if (pt > .4) endReplay(); return; }
        if (phase === 'panel') { cur.pend = null; if (pt > .6 && !(x >= BTN.replay.x && x <= BTN.replay.x + BTN.replay.w && y >= BTN.replay.y && y <= BTN.replay.y + BTN.replay.h && startReplay(false))) nextJump(); return; }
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
        note: r.jumps.map(j => `${j.dist.toFixed(1)} m${j.fell ? '*' : ''}`).join(cup ? ' · ' : ' + '),
        proof: { hill: cup ? 'cup' : hill.id, gear, jumps: r.jumps.map(j => ({ dist: j.dist, points: j.points, fell: j.fell })) } }));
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
      const J = view(); if (!J) return; fxStat.bursts++;
      for (let i = 0; i < n; i++) spawn(J.x + rnd() * 1.6, J.y + .2, -J.vx * .1 + rnd() * sp * 1.4, sp * (.4 + Math.random()), .5 + Math.random() * .7, 1 + Math.random() * 1.6, kind || 0);
    }
    function fxUpdate(dt) {
      dt = Math.min(dt, .05);
      const J = view(), head = J ? J.wind : 0, dS = dirScreen(head), vwx = -head * 1.5;   // world air velocity (m/s, +x = the jump direction): a head wind blows it back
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
      const J = view(); if (!J) return;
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
    const RS = 1.6;   // the riders are drawn bigger than the world scale: you must read the pose
    const art = () => api.atlas(cur.p.atlas);
    function drawShadow(c, V) {   // under a flying jumper: how high he is
      if (V.phase !== 'flight') return;
      const s = C.surf(hill, V.x), gap = Math.max(0, V.y - s.y), k = Math.max(.35, 1 - gap / 14);
      c.save(); c.translate(sx(V.x), sy(s.y)); c.rotate(-s.a); c.fillStyle = `rgba(40,60,110,${.34 * k})`; c.beginPath(); c.ellipse(8, 2, (skis ? 46 : 30) * k, 4.5 * k, 0, 0, 7); c.fill(); c.restore();
    }
    function drawBar(c, X, Y) {   // the start bar the skier sits on
      const a = -fig.ski, px = -17, py = -13, bx = X + Math.cos(a) * px - Math.sin(a) * py, by = Y + Math.sin(a) * px + Math.cos(a) * py;
      c.fillStyle = '#3a4560'; c.fillRect(bx - 17, by, 3, 24); c.fillRect(bx + 11, by, 3, 36);
      c.fillStyle = '#10141f'; c.fillRect(bx - 23, by - 2, 44, 8); c.fillStyle = '#b0702f'; c.fillRect(bx - 22, by - 1, 42, 6);
    }
    function drawSkier(c, V) {
      const X = sx(V.x), Y = sy(V.y);
      drawShadow(c, V);
      if (V.phase === 'fallen' && V.why !== 'dsq') { S.jumper.tumble(c, fig, X, Y, cur.p, art(), V.t, V.pitch); return; }
      if (V.phase === 'gate') drawBar(c, X, Y);
      S.jumper.draw(c, fig, X, Y, cur.p, art());
    }
    function drawSledRider(c, J) {
      const X = sx(J.x), Y = sy(J.y), atlas = cur.p.atlas;
      drawShadow(c, J);
      const fell = J.fell && (J.phase === 'fallen' || J.phase === 'flight');
      c.save(); c.translate(X, Y); c.rotate(-J.pitch); c.scale(RS, RS);
      if (!fell) {
        c.save(); c.translate(0, -8); c.scale(1.2, 1.2); drawSled(c); c.restore();
        const rr = J.airborne && J.ph < 8 ? -J.lean * hill.T.riderTurn : 0;   // the rider turns on the sled with the lean: forward lean = head down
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
    }
    function drawRider(c) {
      const V = view(); if (!V || !cur) return;
      if (skis) drawSkier(c, V); else drawSledRider(c, V);
      if (phase !== 'replay' && (V.phase === 'flight' || V.phase === 'inrun' || V.phase === 'gate')) {   // tag above the rider
        const X = sx(V.x), Y = sy(V.y) - (skis ? 98 : 72);
        c.font = '14px PixelifySans'; c.fillStyle = '#10141f'; txt(cur.p.tag, X + 1, Y + 1, 'center'); c.fillStyle = cur.p.color; txt(cur.p.tag, X, Y, 'center');
      }
    }
    const fmt1 = v => v.toFixed(1);
    function keyHint(a) {
      const p = cur.p; if (p.ctrl === 'touch') return '';
      if (p.ctrl.startsWith('pad')) return { jump: 'A', tele: 'B', up: '↑', down: '↓' }[a];
      return api.keyLabel(p, a);
    }
    // text with a dark drop shadow; every HUD size is at least 13 px on the 960x540 board
    function T(c, s, x, y, size, col, align = 'left', max) {
      c.font = `${size}px PixelifySans`; c.textAlign = align; c.fillStyle = '#10141f'; c.fillText(s, x + (size > 20 ? 2 : 1), y + (size > 20 ? 2 : 1), max); c.fillStyle = col; c.fillText(s, x, y, max); c.textAlign = 'left';
    }
    const box = (c, x, y, w, h, a = .84) => { c.fillStyle = `rgba(8,12,40,${a})`; c.fillRect(x, y, w, h); };
    // The lean gauge: the rider's forward lean in degrees on a bar, the sweet spot painted green. You can SEE the angle you hold and whether
    // the rider is drifting back (he does, by himself). Also exposed to tests through debug().hud.
    function gauge() {
      const lb = hill.T.leanBand, lean = J ? J.lean : 0, deg = lean / DEG, lo = lb[0] / DEG, hi = lb[1] / DEG;
      const state = !J || J.phase !== 'flight' ? 'idle' : lean < lb[0] ? 'back' : lean > lb[1] ? 'fwd' : 'sweet';
      return { deg, lo, hi, state, range: 40 };
    }
    function drawGauge(c) {
      if (!J || J.ph >= 8 || !['gate', 'inrun', 'flight'].includes(J.phase) || cur.p.cpu && J.phase === 'gate') return;   // not while the landing is prepared: the rider sits upright then
      const g = gauge(), x = 10, y = 114, w = 300, h = 66, bx = x + 12, bw = w - 24, by = y + 34;
      box(c, x, y, w, h);
      T(c, TX.lean, x + 10, y + 17, 14, '#c8cee0');
      const px = d => bx + (Math.max(-g.range, Math.min(g.range, d)) + g.range) / (2 * g.range) * bw;
      c.fillStyle = 'rgba(200,206,224,.18)'; c.fillRect(bx, by, bw, 8);
      c.fillStyle = 'rgba(124,255,107,.75)'; c.fillRect(px(g.lo), by - 2, px(g.hi) - px(g.lo), 12);
      c.fillStyle = 'rgba(200,206,224,.5)'; c.fillRect(px(0) - .5, by - 4, 1, 16);
      const col = g.state === 'sweet' ? '#7cff6b' : g.state === 'idle' ? '#c8cee0' : '#ffd21f', mx = px(g.deg);
      c.fillStyle = col; c.beginPath(); c.moveTo(mx, by - 4); c.lineTo(mx - 6, by - 13); c.lineTo(mx + 6, by - 13); c.closePath(); c.fill(); c.fillRect(mx - 1.5, by - 5, 3, 16);
      T(c, `${g.deg >= 0 ? '+' : ''}${g.deg.toFixed(0)}°  ${g.deg >= 0 ? TX.fwd : TX.back}`, x + w - 10, y + 17, 14, col, 'right');
      T(c, TX.back, bx, by + 25, 13, '#aab0c8'); T(c, TX.fwd, bx + bw, by + 25, 13, '#aab0c8', 'right'); T(c, TX.sweet, (px(g.lo) + px(g.hi)) / 2, by + 25, 13, '#7cff6b', 'center');
      if (g.state === 'back' && J.lean < lbWarn()) T(c, TX.pullDown, W / 2, 216, 22, '#ffd21f', 'center');
      else if (g.state === 'fwd' && J.lean > hill.T.leanBand[1] + .25) T(c, TX.pullUp, W / 2, 216, 22, '#ff9a5e', 'center');
    }
    const lbWarn = () => hill.T.leanBand[0] - .12;
    function drawHud(c) {
      const rec = longest();
      box(c, 10, 8, 380, 100);
      T(c, `${name(hill)}  K-${hill.K}  HS-${hill.HS}`, 18, 27, 15, '#ffd21f', 'left', 366);
      const head1 = cup ? `${TX.cup} · ${TX.hillOf(cupIdx + 1, cupHills.length)}` : TX.series(series);
      T(c, head1, 18, 45, 13, '#c8cee0');
      if (cur) T(c, `${cur.p.name}  ${cur.p.tag}`, 382, 45, 14, cur.p.color, 'right', cup ? 130 : 230);
      if (J) {   // wind (live, it gusts): green = head wind (helps), red = tail wind; the windsock and the arrow point where the air goes on screen
        const w = J.wind, col = w >= 0 ? '#7cff6b' : '#ff6b5e', dir = dirScreen(w);
        T(c, `${TX.wind} ${w >= 0 ? TX.head : TX.tail} ${Math.abs(w).toFixed(1)} m/s`, 18, 63, 14, col);
        const ax = 330, ay = 58, len = 10 + Math.abs(w) * 5;
        c.strokeStyle = col; c.lineWidth = 3; c.beginPath(); c.moveTo(ax - dir * len / 2 - 6 * dir, ay + 10); c.lineTo(ax + dir * len / 2 - 6 * dir, ay + 10); c.lineTo(ax + dir * (len / 2 - 5) - 6 * dir, ay + 6); c.moveTo(ax + dir * len / 2 - 6 * dir, ay + 10); c.lineTo(ax + dir * (len / 2 - 5) - 6 * dir, ay + 14); c.stroke();
        S.art.windsock(c, ax - 34, ay + 8, 30, dir, Math.min(1, Math.abs(w) / 3.6), time, .8);
        const sp = J.phase === 'flight' ? Math.hypot(J.vx + w, J.vy) : J.v0;
        if (sp) T(c, `${J.phase === 'flight' ? TX.air : TX.speed} ${fmt1(sp * 3.6)} km/h`, 18, 81, 13, '#c8cee0');
      }
      T(c, `${TX.record}: ${rec ? `${fmt1(rec.d)} ${TX.m}  ${rec.name}` : '—'}`, 18, 99, 13, rec ? '#ffd86b' : '#8a90aa', 'left', 366);
      drawGauge(c);
      // standings
      const st = R.slice().sort((a, b) => b.total - a.total), bw = 250, bh = 12 + st.length * 19;
      box(c, W - bw - 10, 8, bw, bh);
      st.forEach((r, i) => {
        const y = 27 + i * 19;
        T(c, `${i + 1}. ${r.p.name.slice(0, 12)}`, W - bw - 2, y, 14, r === cur ? '#ffffff' : '#c8cee0', 'left', 130);
        T(c, r.p.tag, W - 112, y, 13, r.p.color);
        T(c, r.jumps.length ? fmt1(r.total) : '—', W - 18, y, 14, '#f5f0e0', 'right');
      });
      // live distance after touchdown
      if (J && J.dist !== null && phase === 'jump') T(c, `${fmt1(J.dist)} ${TX.m}`, W / 2, 112, 36, J.fell ? '#ff9a5e' : '#ffffff', 'center');
      if (msgT > 0 && msg && phase === 'jump') { c.globalAlpha = Math.min(1, msgT * 2); T(c, msg, W / 2, 150, 24, '#ffd21f', 'center'); c.globalAlpha = 1; }
      // controls hint
      if (cur && phase === 'jump') {
        const touch = cur.p.ctrl === 'touch';
        const hint = cur.p.cpu ? TX.cpu : J.phase === 'gate' ? (touch ? TX.gateTouch : TX.gate(keyHint('jump'))) : J.phase === 'inrun' ? (touch ? TX.inrunTouch : TX.inrun(keyHint('jump')))
          : J.phase === 'flight' ? (touch ? TX.flyTouch : TX.fly(keyHint('down'), keyHint('up'), keyHint('jump'), keyHint('tele'))) : '';
        if (hint) {
          const lines = [].concat(hint); c.font = '14px PixelifySans'; const tw = Math.min(W - 20, Math.max(...lines.map(l => c.measureText(l).width)) + 20), top = H - 24 - lines.length * 19;
          box(c, W / 2 - tw / 2, top, tw, lines.length * 19 + 6);
          lines.forEach((l, i) => T(c, l, W / 2, top + 17 + i * 19, 14, '#f5f0e0', 'center', W - 40));
        }
      }
    }
    /* the judges: five cards, the best and the worst struck out */
    function drawCard(c, x, y, i, n, dropped, shown) {
      c.fillStyle = dropped ? '#39415f' : '#f5f0e0'; c.fillRect(x, y, 66, 62); c.strokeStyle = dropped ? '#5a6384' : '#ffd21f'; c.lineWidth = 2; c.strokeRect(x, y, 66, 62);
      c.fillStyle = dropped ? '#4a5378' : '#1c2b4d'; c.fillRect(x, y, 66, 17);
      c.textAlign = 'center'; c.font = '13px PixelifySans'; c.fillStyle = dropped ? '#c2c8dc' : '#ffffff'; c.fillText(`S${i + 1}`, x + 33, y + 13);
      if (shown) {
        c.font = '24px PixelifySans'; c.fillStyle = dropped ? '#aab0c8' : '#111a33'; c.fillText(n.toFixed(1), x + 33, y + 46);
        if (dropped) { c.strokeStyle = '#e0685e'; c.lineWidth = 2; c.beginPath(); c.moveTo(x + 9, y + 40); c.lineTo(x + 57, y + 34); c.stroke(); }
      }
      c.textAlign = 'left';
    }
    function button(c, b, label, col) { c.fillStyle = '#263a61'; c.fillRect(b.x, b.y, b.w, b.h); c.strokeStyle = col; c.lineWidth = 2; c.strokeRect(b.x, b.y, b.w, b.h); T(c, label, b.x + b.w / 2, b.y + 20, 14, '#ffffff', 'center', b.w - 8); }
    function drawPanel(c) {
      if (phase !== 'panel' || !cur || !cur.jumps.length) return;
      const j = cur.jumps[cur.jumps.length - 1], bw = 620, bh = 176, bx = (W - bw) / 2, by = 10;   // upper part: the jumper stays visible below
      c.fillStyle = 'rgba(8,12,40,.92)'; c.fillRect(bx, by, bw, bh); c.strokeStyle = cur.p.color; c.lineWidth = 2; c.strokeRect(bx, by, bw, bh);
      T(c, `${cur.p.name} ${cur.p.tag}`, bx + 14, by + 26, 18, cur.p.color, 'left', 250);
      T(c, `${fmt1(j.dist)} ${TX.m}${j.fell ? ' *' : ''}`, bx + bw - 14, by + 33, 32, '#ffd21f', 'right');
      if (j.record) T(c, TX.newRecord, bx + bw - 170, by + 26, 15, '#7cff6b', 'right');
      T(c, `${TX.dist}: ${fmt1(j.dpts)} ${TX.pts} · ${TX.wind} ${j.wind >= 0 ? '+' : ''}${j.wind.toFixed(1)} m/s · v ${fmt1(j.v0 * 3.6)} km/h`, bx + 14, by + 48, 13, '#c8cee0');
      j.style.notes.forEach((n, i) => drawCard(c, bx + 14 + i * 74, by + 58, i, n, j.style.drop.includes(i), pt > .15 + i * .18 || !!tune.fast));
      const place = R.slice().sort((a, b) => b.total - a.total).indexOf(cur) + 1, rx = bx + bw - 14;
      T(c, `${TX.style}: ${fmt1(j.style.sum)}`, rx, by + 72, 14, '#c8cee0', 'right');
      T(c, `${TX.total}: ${fmt1(j.points)} ${TX.pts}`, rx, by + 95, 19, '#7cff6b', 'right');
      T(c, `${TX.place}: ${place}.${cur.jumps.length > 1 ? `  (${fmt1(cur.total)})` : ''}`, rx, by + 117, 15, '#ffd21f', 'right');
      if (cur.p.cpu) return;
      const touch = cur.p.ctrl === 'touch';
      button(c, BTN.replay, touch ? TX.replay : `${TX.replay} [${keyHint('tele')}]`, '#9fd0f0');
      button(c, BTN.next, touch ? TX.next : `${TX.next} [${keyHint('jump')}]`, '#7cff6b');
    }
    function drawReplay(c) {
      if (phase !== 'replay' || !rp) return;
      c.fillStyle = 'rgba(5,7,13,.92)'; c.fillRect(0, 0, W, 54); c.fillRect(0, H - 50, W, 50);
      c.fillStyle = Math.floor(time * 2) % 2 ? '#d8262c' : '#ff6b5e'; c.beginPath(); c.arc(24, 27, 8, 0, 7); c.fill();
      T(c, `${TX.replay} · ${TX.slow}`, 42, 34, 20, '#ffffff');
      T(c, `${cur.p.name} · ${name(hill)}`, W - 16, 34, 16, cur.p.color, 'right', 480);
      const landed = rp.at >= rp.down;
      if (landed) T(c, `${fmt1(rp.dist)} ${TX.m}${rp.fell ? ' *' : ''}`, W / 2, 104, 40, rp.fell ? '#ff9a5e' : '#ffd21f', 'center');
      if (rp.auto && landed) T(c, TX.newRecord, W / 2, 134, 22, '#7cff6b', 'center');
      const who = cur.p.ctrl === 'touch' ? (PL ? 'STUKNIJ' : 'TAP') : keyHint('jump');
      T(c, TX.skip(who), W - 16, H - 20, 15, '#f5f0e0', 'right');
    }
    function drawTable(c) {
      if (phase !== 'table') return;
      const st = R.slice().sort((a, b) => b.total - a.total), bw = 700, bh = 150 + st.length * 36, bx = (W - bw) / 2, by = (H - bh) / 2;
      c.fillStyle = 'rgba(5,8,24,.62)'; c.fillRect(0, 0, W, H);
      c.fillStyle = 'rgba(8,12,40,.95)'; c.fillRect(bx, by, bw, bh); c.strokeStyle = '#ffd21f'; c.lineWidth = 2; c.strokeRect(bx, by, bw, bh);
      T(c, TX.table, W / 2, by + 32, 24, '#ffd21f', 'center');
      T(c, `${TX.hillOf(cupIdx + 1, cupHills.length)}: ${name(hill)} K-${hill.K}`, W / 2, by + 54, 14, '#c8cee0', 'center');
      T(c, TX.thisHill, bx + 530, by + 80, 13, '#9fd0f0', 'right'); T(c, TX.sum, bx + bw - 22, by + 80, 13, '#9fd0f0', 'right');
      st.forEach((r, i) => {
        const y = by + 108 + i * 36, j = r.jumps[r.jumps.length - 1];
        if (i % 2 === 0) { c.fillStyle = 'rgba(255,255,255,.06)'; c.fillRect(bx + 10, y - 23, bw - 20, 34); }
        T(c, `${i + 1}.`, bx + 22, y, 18, '#f5f0e0');
        S.jumper.head(c, bx + 76, y - 6, 27, 0, r.p, api.atlas(r.p.atlas));
        T(c, `${r.p.name}  ${r.p.tag}`, bx + 102, y, 17, r.p.color, 'left', 250);
        if (j) T(c, `${fmt1(j.dist)} ${TX.m}${j.fell ? ' *' : ''}   +${fmt1(j.points)}`, bx + 530, y, 16, '#c8cee0', 'right');
        T(c, fmt1(r.total), bx + bw - 22, y, 19, '#ffd21f', 'right');
      });
      const next = C.HILLS.find(h => h.id === cupHills[cupIdx + 1]);
      const human = R.find(r => !r.p.cpu), key = !human ? '' : human.p.ctrl === 'touch' ? (PL ? 'STUKNIJ' : 'TAP') : human.p.ctrl.startsWith('pad') ? 'A' : api.keyLabel(human.p, 'jump');
      T(c, `${TX.nextHill(name(next))} K-${next.K}${key ? `     ${key} = ${TX.next}` : ''}`, W / 2, by + bh - 16, 15, '#7cff6b', 'center', bw - 20);
    }
    /* ------------------------------------------------------------------ the final screens (board.js calls this instead of its table) */
    const format = v => window.ARK_BOARDS.sanki.score.format(v);
    function againHint(c, doneT, y) { if (doneT > .8) T(c, TX.again, W / 2, y, 15, Math.floor(doneT * 3) % 2 ? '#ffd21f' : '#fff3b0', 'center'); }
    function drawPodium(c, rows, doneT) {
      const g = c.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#0f1838'); g.addColorStop(1, '#46619c'); c.fillStyle = g; c.fillRect(0, 0, W, H);
      c.fillStyle = '#e6eef9'; c.fillRect(0, 430, W, H - 430);
      c.fillStyle = '#ffffff'; for (let i = 0; i < 70; i++) { const x = (i * 211 + 37 + Math.sin(doneT + i) * 9) % W, y = (i * 97 + doneT * (14 + i % 9 * 3)) % 430; c.fillRect(x, y, 2, 2); }
      T(c, TX.cupDone, W / 2, 46, 30, '#ffd21f', 'center');
      const spots = [[480, 112, '#ffd21f'], [262, 80, '#d8d8e0'], [698, 58, '#cd7f32']];
      [1, 2, 0].forEach(i => {
        const r = rows[i]; if (!r) return;
        const [x, h, col] = spots[i], top = 430 - h, p = r.player;
        c.fillStyle = '#263a61'; c.fillRect(x - 100, top, 200, h); c.fillStyle = col; c.fillRect(x - 100, top, 200, 9);
        T(c, `${r.place}.`, x, top + 34, 24, col, 'center');
        T(c, format(r.score), x, top + 52, 16, '#f5f0e0', 'center');
        if (skis) for (const [dx, lean] of [[-52, -.05], [-42, .04]]) { c.save(); c.translate(x + dx, top); c.rotate(lean); c.fillStyle = '#10141f'; c.fillRect(-3, -122, 7, 122); c.fillStyle = p.color; c.fillRect(-1.5, -120, 4, 118); c.restore(); }
        else { c.save(); c.translate(x - 56, top - 14); c.scale(1.3, 1.3); drawSled(c); c.restore(); }
        S.jumper.standing(c, x + 4, top, p, api.atlas(p.atlas), 1.55, i === 0 ? 1 : i === 1 ? .0 : 0, doneT);
        T(c, `${p.name} ${p.avg ? '' : p.tag}`, x, top - 160, 18, p.color, 'center', 200);
      });
      rows.slice(3).forEach((r, i) => T(c, `${r.place}. ${r.player.name} — ${format(r.score)}`, W / 2, 456 + i * 20, 15, '#1b2747', 'center'));
      box(c, 0, H - 52, W, 52, .9);
      if (cupRecord) T(c, `${TX.cupBest}: ${format(cupRecord.score)} (${cupRecord.name})`, W / 2, H - 32, 14, '#9fd0f0', 'center');
      againHint(c, doneT, H - 10);
    }
    function drawResults(c, rows, doneT) {
      if (cup) { drawPodium(c, rows, doneT); return; }
      const top = (Array.isArray(readLS('ark_board_sanki_top_v1')) ? readLS('ark_board_sanki_top_v1') : []).filter(e => e && Number.isFinite(e.score)).slice(0, 5);
      const bw = 720, rh = 40, bh = 100 + rows.length * rh + (top.length ? 30 + top.length * 18 : 0), bx = (W - bw) / 2, by = Math.max(8, (H - bh) / 2);
      c.fillStyle = 'rgba(8,12,40,.93)'; c.fillRect(bx, by, bw, bh); c.strokeStyle = '#ffd21f'; c.lineWidth = 2; c.strokeRect(bx, by, bw, bh);
      const w = rows[0] && rows[0].score != null ? rows[0].player : null;
      T(c, w ? `${TX.wins} ${w.name}${w.cpu && !w.avg ? ' (CPU)' : ''}` : '—', W / 2, by + 34, 24, w && !w.cpu ? '#7cff6b' : '#ffd21f', 'center');
      rows.forEach((r, i) => {
        const y = by + 74 + i * rh, p = r.player;
        if (i % 2) { c.fillStyle = 'rgba(255,255,255,.05)'; c.fillRect(bx + 10, y - 22, bw - 20, rh); }
        T(c, r.place ? `${r.place}.` : '—', bx + 18, y + 3, 19, '#f5f0e0');
        S.jumper.head(c, bx + 72, y - 3, 28, 0, p, api.atlas(p.atlas));
        T(c, `${p.name}${p.avg ? '' : ` ${p.tag}`}`, bx + 100, y - 2, 16, p.color, 'left', 230);
        if (r.note) T(c, r.note, bx + 100, y + 15, 13, '#ffb084', 'left', 300);
        T(c, r.score == null ? '—' : format(r.score), bx + 500, y + 3, 18, '#f5f0e0', 'right');
        if (r.medal) { c.fillStyle = ['#666', '#cd7f32', '#d8d8e0', '#ffd21f'][r.medal]; c.beginPath(); c.arc(bx + 526, y - 2, 10, 0, 7); c.fill(); T(c, TX.medal[r.medal], bx + 544, y + 1, 14, ['#666', '#cd7f32', '#d8d8e0', '#ffd21f'][r.medal]); }
        if (r.record) T(c, `★ ${TX.newBest}`, bx + 544, y + 17, 13, '#7cff6b');
      });
      let y = by + 74 + rows.length * rh;
      if (top.length) {
        T(c, TX.top, W / 2, y + 4, 14, '#ffd21f', 'center');
        top.forEach((e, i) => T(c, `${i + 1}. ${e.name} — ${format(e.score)}`, W / 2, y + 24 + i * 18, 13, '#c8cee0', 'center'));
      }
      againHint(c, doneT, by + bh - 12);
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
      const V = view();
      if (V && !camReady) follow(0);
      const rec = longest();
      const k = { W, H, cam, pxm, sx, sy, hill, scene, time, best: cup ? bestDist(hill.id) : bestDist(), record: rec ? rec.d : 0, cheer, ooh, txt, mir: MIR, lang: PL ? 'pl' : 'en', wind: V ? { head: V.wind, speed: J.W.speed } : null };
      c.save(); if (MIR) { c.translate(W, 0); c.scale(-1, 1); }   // viewer west of the hill looking east: north (the jump direction) is on the left
      if (phase === 'replay' && V) { const X = sx(V.x), Y = sy(V.y) - 30; c.translate(X, Y); c.scale(1.7, 1.7); c.translate(-X, -Y); }   // the replay is a close-up
      S.art.sky(c, k); S.art.silhouettes(c, k); S.art.hillBody(c, k); drawFx(c); drawRider(c);
      c.restore(); curCtx = null;
      drawSnow(c);
      if (phase === 'jump' || phase === 'wait') drawHud(c);
      drawPanel(c); drawReplay(c); drawTable(c);
      if (innerHeight > innerWidth * 1.15) { box(c, W / 2 - 200, H - 112, 400, 24); T(c, TX.rotate, W / 2, H - 95, 15, '#ffd21f', 'center'); }
      if (bphase === 'count' || (phase === 'wait')) T(c, name(hill), W / 2, H * .4, 30, '#ffd21f', 'center');
    }
    function go() { sfx('tick'); }
    function debug() {
      const V = view();
      return { hill: hill.id, K: hill.K, HS: hill.HS, pxm, gear, mode: cup ? 'cup' : 'single', series, phase, time, qi, order: queue.map(r => r.p.slot), cur: cur ? cur.p.slot : null, cam: { ...cam },
        cup: cup ? { index: cupIdx, hills: cupHills.slice(), record: cupRecord } : null, longest: longest(),
        replay: rp ? { at: rp.at, cut: rp.cut, auto: rp.auto, dist: rp.dist, fell: rp.fell, frames: rp.frames.length, takeoff: rp.off, touchdown: rp.down, phase: replayFrame().phase } : null,
        tape: tape ? tape.inputs.length : 0, figure: fig.pose ? { ...fig.pose, ski: fig.ski } : null, cheer, ooh,
        jump: J ? { phase: J.phase, t: J.t, x: J.x, y: J.y, v: J.v, vx: J.vx, vy: -J.vy, pitch: J.pitch, lean: J.lean, q: J.q, pressAt: J.pressAt, early: !!J.early, toEdge: J.airborne || J.landed ? null : (hill.takeoffX - J.X) / Math.max(1, J.speed), land: J.land, dist: J.dist, points: J.points, fell: J.fell, why: J.why, wind: J.wind, v0: J.v0, vn: J.vn, prep: J.prep, shaky: !!J.shaky, ground: C.surf(hill, J.x).y, slope: C.surf(hill, J.x).a } : null,
        skill: cur && cur.skill !== undefined ? cur.skill : null, view: scene.view, venue, sound: snd.debug(),
        // what the player sees, for tests: the lean gauge, the wind (HUD value, drift of the snow on screen, windsock strength), the rider's place on the screen
        hud: J ? { lean: gauge(), pose: J.pose ? { sled: J.pose.sled, rider: J.pose.rider, body: J.pose.body } : null, airT: J.airT, head: J.wind, windSpeed: J.W.speed, sockStrength: Math.min(1, Math.abs(J.wind) / 3.6), sockDir: dirScreen(J.wind), snowDriftPx: flakeVx, airKmh: J.phase === 'flight' ? Math.hypot(J.vx + J.wind, J.vy) * 3.6 : null } : null,
        scr: V ? { x: scrX(V.x), y: sy(V.y), W, H } : null,
        fx: { spray: fxStat.spray, wake: fxStat.wake, bursts: fxStat.bursts, emitted: fxStat.emitted, alive: pL.reduce((n, v) => n + (v > 0 ? 1 : 0), 0), flakes: NF },
        billboards: S.art.billboards,
        scene: { items: scene.items.length, houses: scene.items.filter(i => i.t === 'house' || i.t === 'barn').length, trees: scene.items.filter(i => i.t === 'tree').length, church: scene.church ? { wx: scene.church.wx, d: scene.church.d } : null, rectory: scene.rectory ? { wx: scene.rectory.wx, d: scene.rectory.d } : null, riverWx: scene.riverWx },
        players: R.map(r => ({ slot: r.p.slot, cpu: r.p.cpu, total: r.total, jumps: r.jumps.map(j => ({ hill: j.hill, dist: j.dist, points: j.points, fell: j.fell, why: j.why, land: j.land, style: j.style.sum, notes: j.style.notes.slice(), record: j.record })) })) };
    }
    S.game = { hill, R, scene, venue, snd, get J() { return J; } };
    function dispose() { snd.dispose(); }
    return { countLen: .6, menuPx: 13, update, go, finished, results, draw, drawResults, debug, pointer, dispose };
  }
  S.create = create; S.core = C;
})();
