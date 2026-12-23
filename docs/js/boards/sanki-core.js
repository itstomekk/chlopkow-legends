/* SKOKI NARCIARSKIE (skis, with a sled variant) — physics core, DSJ2 model (plan: plans/2026-10-16-sanki-ski-jump.md).
   Our own implementation of the Deluxe Ski Jump 2 (v2.1, DOS, 2001) jump mechanics, written from the public
   functional description in visvaya/telemark docs/physics-spec.md (formulas and constants read from the original by
   its authors; only that GPL repo's document was used, none of its source). No code, data tables or hills of the original are included: the village hills below are our own
   parameters in the same profile form, and the parts the description leaves open (the jumper's knee and ski/runner
   angles) are our own simple models, fitted by gen/sanki/measure.js against a recorded jump of the original.
   Units: metres, seconds, radians; 70 Hz fixed step; x to the right, y UP; vy is positive DOWN (as in the original).
   Pure functions, no DOM: the browser game and node tools use the same file. */
'use strict';
(function (root) {
  const G = 9.81, M = 60, DT = 1 / 70, DEG = Math.PI / 180;
  const TUNE = {
    muIn: .02, muLand: .05,          // inrun / landing friction
    area: .5,                        // body area factor (k_4D06)
    pushF: 1275,                     // takeoff force factor per button
    kneeCrouch: .54, kneeRate: 2.7,  // our model: knee extension during the takeoff (fitted, gen/sanki/measure.js)
    skiK: .32,                       // runner force factor per runner (fitted; the sled has two)
    skiFollow: 3.2, skiBody: .3, skiBase: 0,      // our model: runner angle follows the body angle (fitted: 109.40 m vs 109.25 m recorded)
    bodyMax: .6, bodyMouse: 1.5,     // body angle limit and mouse gain (rad per mickey per second)
    leanKey: 60 * DEG, leanPx: .7 * DEG,   // the game's keyboard lean rate (rad/s) and pointer lean per board pixel
    kickP: 1 / 30,                   // chance per frame of a small backward kick of the body
    prepMax: .6, prepBest: .4,       // landing preparation time
    keyMickeys: 2.2,                 // keyboard: mickeys per frame while a lean key is held
    backDrift: .3,                   // feedback pass: the rider keeps tipping back by himself (rad/s), as in DSJ2: hands off = sitting up = a short flight
    windGain: 1.5,                   // feedback pass: the air-speed effect of the wind is scaled up (gameplay scale, not a 1:1 physics claim)
    leanBand: [0, .2],               // forward lean (rad) the HUD paints as the sweet spot (the best flights hold it)
    riderTurn: .9, sledTurn: .45,    // drawing: rider turn relative to the sled per rad of lean; sled turn per rad of body angle
    fallTele: 60, fallTwo: 60,       // impact limit (worst + mean) of the two landing styles
    twoPen: 2,                       // style points every judge takes off for a two-footed (two-runner) landing
    apBase: .25, apSpan: .37,        // CPU body angle: apBase - apSpan * skill
    apPrep: .4, apTwoBeyond: 99,     // CPU landing: preparation lead of the best skill (s); beyond this share of HS it lands two-footed
  };
  /* The ski parameter set, laid over TUNE (same model, two runners = two skis). Gameplay choices of our own: waxed skis
     slide a little better than a sled, the V gives a bit more lift, the jumper tips back a little more gently, and the
     telemark is the riskier landing (lower impact limit) with a bigger style gap to the two-footed one. The sled keeps TUNE. */
  const SKI = { muIn: .016, skiK: .34, backDrift: .27, fallTele: 52, fallTwo: 66, twoPen: 3, apPrep: .34, apTwoBeyond: .98 };
  const GEAR = { sled: TUNE, ski: Object.assign({}, TUNE, SKI) };
  /* ------------------------------------------------------------------ hills: our own, in the original's profile form */
  // inrun: flat to x1, line a*x+b to x2, then parabola c*x^2+d*x+e to the table edge at `to`; gate at `start`.
  // landing: B - A*tanh((x - cx) / w) up to `outX`, then a parabola (coefficient `outA`) continuous in value and slope.
  const HILLS = [
    // Kd = design scale, line = straight inrun length; solved with gen/sanki-feedback/design.js and solve.js so the best flight lands near 0.97 HS.
    // Feedback pass (2026-10-18): every hill is bigger than before (K-40/60/120 -> K-70/100/140) so the flight lasts longer.
    // 2026-12-22: K-90 and K-185 added; K-185 counts 60 points at K like the others, so its totals stay comparable.
    // skiLine = the straight inrun length (the gate) used with skis, solved by the same tool (GEAR=ski).
    { id: 'wapnica', pl: 'GÓRKA NA WAPNICY', en: 'WAPNICA HILLOCK', K: 70, HS: 80, Kd: 91, line: 16.1, skiLine: 15 },
    { id: 'kosciol', pl: 'SKOCZNIA ZA KOŚCIOŁEM', en: 'THE HILL BEHIND THE CHURCH', K: 90, HS: 101, Kd: 117, line: 24.8, skiLine: 23.6 },
    { id: 'soltys', pl: 'SKOCZNIA SOŁTYSA', en: "THE MAYOR'S HILL", K: 100, HS: 115, Kd: 145, line: 35.7, skiLine: 33.3 },
    { id: 'mamut', pl: 'MAMUT ZA ELEWATOREM', en: 'THE MAMMOTH BEHIND THE SILO', K: 140, HS: 160, Kd: 189, line: 66.8, skiLine: 62.6 },
    { id: 'melioranka', pl: 'MAMUT NAD MELIORANKĄ', en: 'THE MAMMOTH OVER THE MELIORANKA', K: 185, HS: 210, Kd: 213, line: 108.4, skiLine: 99.9, kpts: 60 },
  ];
  // our hill design rule, scaled by K (generic proportions of a hill, not the original's data): a 45-degree straight
  // inrun of `line` metres, a curve of curvature 1.8/K into a table about 6 degrees down, the landing tanh centred
  // 0.76 K behind the edge (half-width 0.5 K, amplitude 0.46 K), the knoll 0.023 K below the edge, a soft outrun.
  function design(h) {
    if (h.inrun) return h;
    const K = h.Kd || h.K, a = -1, c = 1.8 / K, x1 = 1, start = 1.5, x2 = start + h.line * Math.SQRT1_2, to = x2 + .25 * K;
    const d = a - 2 * c * x2, edgeAt0 = c * to * to + d * to;   // inrun height at the edge without the intercept
    const yEdge = 10 + .9 * K, b = yEdge - (a * x2 + c * x2 * x2 + d * x2 - (c * x2 * x2 + d * x2)) - (edgeAt0 - (a * x2) - 0) ;
    const w = .5 * K, A = .46 * K, cx = to + .76 * K, h0 = .023 * K;
    const inr = { x1, x2, to, start, a, b: 0, c };
    // set b so the edge sits at yEdge: inY(to) = c*to^2 + d*to + e with e = a*x2 + b - c*x2^2 - d*x2
    inr.b = yEdge - (c * to * to + d * to) + c * x2 * x2 + d * x2 - a * x2;
    void b;
    const cy = yEdge - h0 + A * Math.tanh((to - cx) / w);
    return { ...h, inrun: inr, land: { cx, cy, A, w, outX: cx + 1.05 * K, outA: .32 / K }, blend: .3 };
  }
  const kValue = K => (K <= 90 ? 2 : K < 145 ? 1.8 : 1.2);
  const kPoints = K => (K < 145 ? 60 : 120);

  // gear: 'sled' (the default) or 'ski'. The landing hill is the same; skis start from their own gate (skiLine).
  function buildHill(h0, gear) {
    const g = gear === 'ski' ? 'ski' : 'sled';
    const h = design(g === 'ski' && h0.skiLine ? { ...h0, line: h0.skiLine } : h0);
    const I = h.inrun, L = h.land, hill = { ...h, gear: g, T: GEAR[g], mv: kValue(h.K), kpts: h.kpts || kPoints(h.K) };
    const d = I.a - 2 * I.c * I.x2, e = I.a * I.x2 + I.b - I.c * I.x2 * I.x2 - d * I.x2;
    const inCurve = x => I.c * x * x + d * x + e;
    const inY = x => (x < I.x1 ? I.a * I.x1 + I.b : x <= I.x2 ? I.a * x + I.b : inCurve(x));
    const inD = x => (x < I.x1 ? 0 : x <= I.x2 ? I.a : 2 * I.c * x + d);
    const tanhY = x => L.cy - L.A * Math.tanh((x - L.cx) / L.w);
    const tanhD = x => { const u = (x - L.cx) / L.w, ch = Math.cosh(u); return -L.A / L.w / (ch * ch); };
    const ob = tanhD(L.outX) - 2 * L.outA * L.outX, oc = tanhY(L.outX) - L.outA * L.outX * L.outX - ob * L.outX;
    const outBottom = -ob / (2 * L.outA);
    let landY = x => { const xx = Math.min(x, outBottom); return xx <= L.outX ? tanhY(xx) : L.outA * xx * xx + ob * xx + oc; };
    let landD = x => (x >= outBottom ? 0 : x <= L.outX ? tanhD(x) : 2 * L.outA * x + ob);
    const base = landY, baseD = landD, w = h.blend || 0;
    landY = x => (x <= I.to && w ? base(x) - inCurve(I.to) * w + (x <= I.x2 ? I.a * x + I.b : inCurve(x)) * w : base(x));
    landD = x => (x <= I.to && w ? baseD(x) + (x <= I.x2 ? I.a : 2 * I.c * x + d) * w : baseD(x));
    hill.ground = x => (x <= I.to ? inY(x) : landY(x));
    hill.slope = x => (x <= I.to ? inD(x) : landD(x));
    hill.landY = landY; hill.inY = inY; hill.takeoffX = I.to; hill.startX = I.start; hill.outBottom = outBottom;
    // arc length of the landing hill from the edge, sampled every 0.1 m (distance = arc length, as in the original)
    const step = .1, arc = [0]; for (let x = I.to + step; x <= outBottom + 40; x += step) { const m = landD(x - step / 2); arc.push(arc[arc.length - 1] + Math.sqrt(m * m + 1) * step); }
    hill.arcAt = x => { if (x <= I.to) return 0; const f = (x - I.to) / step, i = Math.min(arc.length - 2, Math.floor(f)); return arc[i] + (arc[i + 1] - arc[i]) * (f - i); };
    hill.xAtDist = s => { let lo = I.to, hi = outBottom + 40; for (let k = 0; k < 40; k++) { const m = (lo + hi) / 2; if (hill.arcAt(m) < s) lo = m; else hi = m; } return lo; };
    // views for the renderer, relative to the table edge (0, 0), y up: the inrun polyline from the gate and the landing
    // slope sampled every DS metres of arc length (the same shape the physics uses)
    hill.ox = I.to; hill.oy = inY(I.to);
    const inr = []; for (let x = I.start; x < I.to; x += .25) inr.push([x - I.to, inY(x) - hill.oy, -Math.atan(inD(x))]);
    inr.push([0, 0, -Math.atan(inD(I.to))]); hill.inrun = inr; hill.inrunLen = I.to - I.start;
    const DS = .25, xs = [], ys = [], ang = []; const end = hill.arcAt(outBottom) + 60;
    for (let s = 0, x = I.to; s <= end; s += DS) { while (hill.arcAt(x) < s && x < outBottom + 60) x += .02; xs.push(x - I.to); ys.push(landY(x) - hill.oy); ang.push(-Math.atan(landD(x))); }
    hill.land = { DS, xs, ys, ang, h0: hill.oy - landY(I.to + .01) };
    return hill;
  }
  // renderer helpers in edge-relative coordinates (x from the edge, y relative to the edge height)
  const surf = (hill, x) => { const X = x + hill.ox; return { y: hill.landY(Math.max(hill.ox, X)) - hill.oy, a: -Math.atan(hill.slope(Math.max(hill.ox, X))), s: hill.arcAt(X) }; };
  const atDist = (hill, s) => { const X = hill.xAtDist(s); return { x: X - hill.ox, y: hill.landY(X) - hill.oy, a: -Math.atan(hill.slope(X)) }; };

  /* ------------------------------------------------------------------ Borland Pascal Random (the original's generator) */
  function bpRandom(seed) {
    let s = seed >>> 0;
    return n => { s = (Math.imul(s, 0x08088405) + 1) >>> 0; return Math.floor((s / 4294967296) * n); };
  }
  const rng = seed => { const R = bpRandom(seed); return () => R(65536) / 65536; };

  /* ------------------------------------------------------------------ wind (random walk every 10 frames) */
  function newWind(seed, base = 0, variability = .2) {
    const R = bpRandom(seed ^ 0x51ED);
    return { R, x: base, y: (R(65535) / 65534 - .5) * .4, varb: variability, speed: Math.abs(base), dir: base >= 0 ? 0 : Math.PI, shown: base >= 0 ? 0 : Math.PI, rot: 0 };
  }
  function windStep(W, frame) {
    if (frame % 10 !== 0) return;
    const g = () => { let s = 0; for (let i = 0; i < 5; i++) s += W.R(65535); return (s / 5 / 65534) * 2 - 1; };
    W.y += g() * W.varb; W.x += g() * W.varb;
    W.dir = W.x > 0 ? Math.atan(W.y / W.x) : W.x < 0 ? Math.atan(W.y / W.x) + Math.PI : (W.y > 0 ? Math.PI / 2 : -Math.PI / 2);
    W.speed = Math.hypot(W.x, W.y);
    if (W.speed > 3.8) { const k = 1 - (W.speed - 3.8) / 50; W.x *= k; W.y *= k; W.speed = Math.hypot(W.x, W.y); }
    const diff = Math.sin(W.dir - W.shown);
    if (Math.abs(diff) > .05) { W.rot = Math.max(-.2, Math.min(.2, W.rot + (diff > 0 ? .05 : -.05))); W.shown += W.rot; } else W.rot = 0;
  }
  // headwind is positive in our HUD; the original's horizontal wind is negative for a headwind
  const headwind = W => -W.speed * Math.cos(W.dir);

  /* ------------------------------------------------------------------ one jump */
  // input per frame: { L, R } buttons held, dy = vertical mouse movement in mickeys (down positive), go = start press
  function newJump(hill, wind, seed) {
    const W = typeof wind === 'object' ? wind : newWind(seed, -(wind || 0));
    const x0 = hill.startX;
    return { hill, T: hill.T || TUNE, W, wind: headwind(W), seed: seed >>> 0, R: bpRandom(seed), frame: 0, phase: 'gate', ph: 1, t: 0, gateT: 0,
      X: x0, Y: hill.ground(x0), x: x0 - hill.ox, y: hill.ground(x0) - hill.oy, lean: 0, acc: 0, hold: false, pulse: null, rvx: 0, rvy: 0, pitch: -Math.atan(hill.slope(x0)), v: 0, vx: 0, vy: 0, speed: 0, refY: hill.ground(x0), refV: 0, lost: 0, airborne: false, contact: false,
      airT: 0, trackA: 0, slopeA: Math.atan(hill.slope(x0)), knee: TUNE.kneeCrouch, impX: 0, impY: 0, pushT: 0, quietN: 0, body: 0, ski: 0,
      prevL: false, prevR: false, prepAt: null, prepStop: null, prepT: 0, land: null, landed: false, fell: false, why: '', dist: null, v0: 0,
      takeoffX: null, pressAt: null, q: null, bodySum: 0, bodyErr: 0, bodyN: 0, dsq: false, trail: [] };
  }
  function groundStep(J, H) {
    const T = J.T;
    J.trackA = J.slopeA; if (J.speed === 0) J.speed = .0001;
    const mu = J.X < H.takeoffX ? T.muIn : T.muLand, cosA = Math.cos(J.trackA);
    const vRel = Math.max(0, J.speed - .2 * J.W.speed * Math.cos(J.W.dir) * cosA);
    J.lost += Math.abs(J.speed * DT * (mu * M * G * cosA + .583 * T.area * vRel * vRel));
    if (J.braking) J.lost += Math.abs(J.speed * DT * mu * J.braking * M * G * cosA);
    J.lost = Math.min(J.lost, M * G * (J.refY - J.Y) + .5 * M * J.refV * J.refV);
    J.speed = Math.sqrt(Math.abs(2 * (M * G * J.refY + .5 * M * J.refV * J.refV - J.lost - M * G * J.Y) / M));
    J.vy = -Math.sin(J.trackA) * J.speed; J.vx = Math.cos(J.trackA) * J.speed;   // vy positive down
    const before = J.X; J.X += J.vx * DT;
    if (before < H.takeoffX && J.X >= H.takeoffX && !J.landed) J.contact = true;
    else J.Y = H.ground(J.X);
    if (!J.contact && H.ground(J.X) < J.Y - 1e-6 && J.X > H.takeoffX && !J.landed) { J.airborne = true; J.contact = true; }
  }
  function flightStep(J) {
    const T = J.T, w = J.W.speed * Math.cos(J.W.dir) * T.windGain, u = J.vx - w;
    const alpha = Math.abs(u) > 1e-4 ? Math.atan(J.vy / u) : Math.PI / 2, V2 = u * u + J.vy * J.vy;
    const bA = .35 + J.body;
    const Fb = .53 * 1.1 * T.area * V2 * Math.sin(bA + alpha);
    const Fs = 2 * T.skiK * V2 * Math.sin(alpha + J.ski);   // a sled: two runners at the same angle
    let Fy = Math.abs(Math.cos(bA) * Fb) + Math.abs(Math.cos(J.ski) * Fs) + .1166 * J.vy * J.vy;
    const Fx = Math.abs(Math.sin(bA) * Fb) + Math.abs(Math.sin(J.ski) * Fs) + .1166 * J.vx * J.vx;
    Fy = Math.min(Fy, M * G);
    J.vy += (G - Fy / M) * DT; J.vx -= (Fx / M) * DT; J.X += J.vx * DT; J.Y -= J.vy * DT;
  }
  // public step: any frame time; runs the fixed 70 Hz ticks. Two input forms:
  //  game form { go, jump, tele (presses), lean (rad of forward lean this frame) } or { auto: ctrl } for a CPU,
  //  native form { go, L, R (buttons held), dy (mouse mickeys) } as in the original.
  // Game form: `jump` on the inrun holds both buttons until the sled leaves the table (the takeoff push);
  // in the air `jump` presses both at once (two-runner landing), `tele` presses the right one first (hand-up landing).
  function step(J, dt, inp = {}) {
    const native = 'L' in inp || 'R' in inp || 'dy' in inp;
    if (!native && !inp.auto) {
      const p = J.pulse || (J.pulse = {});
      if (inp.go) p.go = true;
      if (inp.jump) { if (J.phase === 'inrun' && !J.airborne) J.hold = true; else if (J.phase === 'flight') p.L = p.R = true; }
      if (inp.tele && J.phase === 'flight') p.R = true;
      if (inp.lean) J.body -= inp.lean;   // forward lean (positive) = body angle down
    }
    J.acc += dt; let n = Math.floor((J.acc + 1e-9) / DT);
    if (n > 12) { n = 12; J.acc = 0; } else J.acc -= n * DT;
    for (let k = 0; k < n; k++) {
      let i = inp;
      if (inp.auto) i = inp.auto(J);
      else if (!native) {
        const p = J.pulse || {}; J.pulse = null;
        const held = J.hold && !J.airborne && J.phase === 'inrun';
        if (J.airborne) J.hold = false;
        i = { go: p.go, L: held || !!p.L, R: held || !!p.R };
      }
      tick(J, i);
    }
    return J;
  }
  function tick(J, inp = {}) {
    const H = J.hill, T = J.T;
    if (J.dsq) return J;
    J.frame++; J.t += DT; windStep(J.W, J.frame); J.wind = headwind(J.W);
    const L = !!inp.L, Rb = !!inp.R, pressL = L && !J.prevL, pressR = Rb && !J.prevR; J.prevL = L; J.prevR = Rb;
    if (J.phase === 'gate') {   // green light: 15 s to push off with the left button
      J.gateT += DT;
      if (J.gateT > 15) { J.phase = 'fallen'; J.dsq = true; J.fell = true; J.why = 'dsq'; J.dist = 0; J.points = 0; J.dpts = 0; J.style = { notes: [0, 0, 0, 0, 0], drop: [0, 4], sum: 0 }; return J; }
      if (inp.go || pressL) { J.phase = 'inrun'; J.ph = 2; J.t = 0; J.speed = J.refV = 1; J.refY = J.Y; J.lost = 0; }
      return J;
    }
    if (J.ph === 2) { J.quietN = L || Rb ? 0 : J.quietN + 1; if (J.quietN > 20) J.ph = 3; }   // crouch after 20 quiet frames
    if ((J.ph === 3 || J.ph === 2) && L && Rb && J.X < H.takeoffX) { J.ph = 4; J.pressAt = H.takeoffX - J.X; }
    if (J.ph === 4 && !J.airborne) {   // the takeoff push: both buttons extend the knee, the force falls off as it straightens
      const n = (L ? 1 : 0) + (Rb ? 1 : 0);
      if (n) J.knee = Math.min(1.08, J.knee + T.kneeRate * DT * n / 2);
      const F = n * T.pushF * DT * Math.cos(((J.knee / 1.08 - .5) / .5) * Math.PI / 2);
      J.impX -= Math.sin(J.slopeA) * F; J.impY += Math.cos(J.slopeA) * F; J.pushT += n * DT / 2;
      if (J.knee > 1.07 && J.X < H.takeoffX) { J.contact = true; J.early = true; }
    }
    if (!J.airborne) groundStep(J, H); else flightStep(J);
    if (J.airborne && !J.landed) {
      J.airT += DT;
      // body angle: the mouse (or the lean keys) and small backward kicks
      J.body -= (inp.dy || 0) * DT * T.bodyMouse;
      if (J.R(Math.round(1 / T.kickP)) === 1) J.body += (7 - J.W.speed * Math.cos(J.W.dir)) * DT / 10;
      if (J.ph < 8) J.body += T.backDrift * DT;   // the steady backward rotation: the player has to keep pulling forward
      if (J.ph < 8) J.body = Math.max(-T.bodyMax, Math.min(T.bodyMax, J.body));
      const skiT = J.ph >= 8 ? -J.slopeA * .5 : T.skiBase + T.skiBody * J.body;
      J.ski += (skiT - J.ski) * Math.min(1, T.skiFollow * DT);
      J.bodySum += J.body; J.bodyErr += Math.abs(J.body - (J.bodyRef !== undefined ? J.bodyRef : 0)); J.bodyN++;
      // landing: the first press prepares (body upright), the second stops the preparation timer (telemark width)
      if (J.ph < 8 && J.t > .2 && (pressL || pressR)) { J.ph = 8; J.body = .75; J.prepAt = J.t; J.land = pressL && pressR ? 'two' : 'tele'; J.firstBtn = pressL ? 'L' : 'R'; if (pressL && pressR) J.prepStop = J.t; }
      else if (J.ph === 8 && J.prepStop === null && ((J.firstBtn === 'L' && pressR) || (J.firstBtn === 'R' && pressL))) J.prepStop = J.t;
      if (J.ph === 8 && J.prepStop === null) J.prepT = Math.min(T.prepMax, J.t - J.prepAt);
      if (J.trail.length < 2400 && J.frame % 3 === 0) J.trail.push([J.X - H.ox, J.Y - H.oy]);
      if (H.ground(J.X) >= J.Y) touchdown(J);
    }
    if (J.contact) {   // leaving the table (or an early forced takeoff)
      J.contact = false; J.airborne = true; J.trackA = J.slopeA;
      J.vy = -Math.sin(J.trackA) * J.speed - J.impY / M; J.vx = Math.cos(J.trackA) * J.speed + J.impX / M;
      J.v0 = J.speed; J.takeoffX = J.X; J.impX = J.impY = 0; J.ph = 6; J.phase = 'flight'; J.t = 0;
      J.q = Math.max(0, Math.min(1, J.pushT / .16)) * (J.early ? .6 : 1);
    }
    J.slopeA = Math.atan(H.slope(J.X));
    if (J.landed) { J.braking = J.fell ? 20 : J.X > H.outBottom - 40 ? 10 : 0; J.v = J.speed; }
    else J.v = J.airborne ? Math.hypot(J.vx, J.vy) : J.speed;
    view(J);
    return J;
  }
  // what the game draws and shows: position relative to the table edge, y up, and a drawing angle of the sled
  function view(J) {
    const H = J.hill; J.x = J.X - H.ox; J.y = J.Y - H.oy; J.lean = -J.body; J.rvx = J.vx; J.rvy = -J.vy;
    const T = J.T;
    J.pitch = J.airborne ? -Math.atan2(J.vy, J.vx) + (J.ph >= 8 ? .15 : (.35 + J.body) * T.sledTurn) : Math.atan(H.slope(J.X));
    // what the player sees: the sled turns with the body angle and the rider turns on top of it (forward lean = nose down)
    const rider = J.airborne && J.ph < 8 ? -J.lean * T.riderTurn : 0, lb = T.leanBand;
    J.pose = { sled: J.pitch, rider, body: J.pitch + rider, leanDeg: J.lean / DEG, band: lb, inBand: J.lean >= lb[0] && J.lean <= lb[1] };
    J.ground = H.ground(J.X) - H.oy; J.slopeView = -Math.atan(H.slope(J.X));
  }
  function touchdown(J) {
    const H = J.hill, T = J.T;
    const ty = H.landY(J.X), sa = Math.atan(H.slope(J.X)), V = Math.hypot(J.vx, J.vy);
    const beta = Math.abs(Math.atan(-J.vy / J.vx) - sa);
    J.refY = ty; J.Y = ty; J.refV = J.speed = Math.cos(beta) * Math.hypot(J.vx, J.vy); J.lost = 0; J.airborne = false; J.landed = true;
    J.beta = beta; J.vn = Math.sin(beta) * Math.hypot(J.vx, J.vy);
    const prep = J.ph === 8 ? (J.prepStop !== null ? J.prepStop - J.prepAt : J.t - J.prepAt) : 0;
    J.prep = prep;
    // impact components (our model of the original's five): impact angle/speed, preparation, body, runners, none prepared
    const comps = [beta / DEG * V / 10, (J.prepAt !== null ? (J.t - J.prepAt) : 0) * 92, J.ph === 8 ? 0 : 95, Math.abs(J.ski + sa) / DEG * .8, J.vn * 3];
    const mean = comps.reduce((s, v) => s + v, 0) / comps.length, worst = Math.max(...comps);
    J.impact = { comps, mean, worst };
    const limit = J.ph === 8 && prep >= .05 ? T.fallTele : T.fallTwo;
    if (!J.fell && worst + mean > limit) { J.fell = true; J.why = J.ph !== 8 ? 'noland' : comps[1] === worst ? 'early' : 'hard'; }
    J.land = J.ph === 8 ? (prep < .05 ? 'two' : 'tele') : null;
    J.shaky = !J.fell && J.land === 'tele' && Math.abs(prep - T.prepBest) > .25;
    // distance: arc length from the edge to (x - preparation time), cut to cm, points at half metres
    J.dist = Math.floor(H.arcAt(J.X - prep) * 100) / 100;
    J.phase = J.fell ? 'fallen' : 'landed'; J.t = 0;
    score(J);
  }
  /* ------------------------------------------------------------------ points: distance + 5 judges */
  function score(J) {
    const H = J.hill, R = rng(J.seed ^ 0x9e3779b9), T = J.T;
    const half = Math.floor(J.dist * 2) / 2;
    J.dpts = Math.max(0, Math.round((H.kpts + (half - H.K) * H.mv) * 10) / 10);
    const flight = J.bodyN ? Math.min(3, (J.bodyErr / J.bodyN) * 4) : 3;
    const takeoffPen = Math.min(2, Math.abs((J.q || 0) - 1) * 2.5);
    let landPen = 0;
    if (J.fell) landPen = 9;
    else if (J.land === 'two') landPen = T.twoPen;
    else landPen = Math.min(4, (T.prepBest - J.prep) * (T.prepBest - J.prep) * 18);
    const notes = [];
    for (let k = 0; k < 5; k++) {
      const wgt = .85 + R() * .3;
      notes.push(Math.max(0, Math.min(20, Math.round((20 - (flight + takeoffPen + landPen) * wgt + (R() - .5) * 1.2) * 2) / 2)));
    }
    const sorted = notes.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0]), drop = [sorted[0][1], sorted[4][1]];
    const sum = sorted.slice(1, 4).reduce((s, v) => s + v[0], 0);
    J.style = { notes, drop, sum };
    J.points = Math.round((J.dpts + sum) * 10) / 10;
    return J.points;
  }

  /* ------------------------------------------------------------------ CPU autopilot */
  // skill 0..1: when it presses for the takeoff, which body angle it holds, when it prepares the landing
  function autopilot(skill) {
    return (J) => {
      const H = J.hill, T = J.T, inp = {};
      if (J.phase === 'gate') { inp.go = J.gateT > .5; return inp; }
      if (!J.airborne && !J.landed) {   // both buttons ~13 frames before the edge (the recorded best timing); weaker CPUs press later
        const lead = .18 - (1 - skill) * .1, tEdge = (H.takeoffX - J.X) / Math.max(1, J.speed);
        if (J.ph >= 3 && tEdge <= lead) { inp.L = inp.R = true; }
        return inp;
      }
      if (J.airborne && !J.landed) {
        const target = T.apBase - T.apSpan * skill;   // best is a slight forward lean (about -0.1 rad); weaker CPUs sit up
        inp.dy = Math.max(-6, Math.min(6, (J.body - target) / (DT * T.bodyMouse) * .35));
        const h = J.Y - H.landY(J.X), rate = J.vy + J.vx * H.slope(J.X), ttc = rate > .2 ? h / rate : 99;
        const two = skill <= .45 || (J.ph === 8 ? J.land === 'two' : H.arcAt(J.X) > H.HS * T.apTwoBeyond);   // as in DSJ: no telemark on a very long jump
        const lead = two ? .06 : T.apPrep * (.8 + .2 * skill);
        if (J.ph < 8 && J.t > .4 && (ttc < lead || h < .3)) { inp.R = true; if (two) inp.L = true; }
        if (J.ph === 8) { inp.R = true; if (two || J.t - J.prepAt > .22 + .06 * skill) inp.L = true; }
      }
      return inp;
    };
  }
  function simulate(hill, ctrl, wind = 0, seed = 1) {
    const J = newJump(hill, wind, seed);
    for (let n = 0; n < 70 * 60 && !(J.landed && J.t > .05) && J.phase !== 'fallen'; n++) step(J, DT, ctrl(J));
    return J;
  }
  function skillFor(hill, target, wind = 0, seed = 1) {
    const pts = s => { const J = simulate(hill, autopilot(s), wind, seed); return J.fell ? 0 : J.points; };
    if (pts(1) <= target) return 1;
    if (pts(0) >= target) return 0;
    let lo = 0, hi = 1, m = .5;
    for (let i = 0; i < 12; i++) { m = (lo + hi) / 2; if (pts(m) < target) lo = m; else hi = m; }
    return m;
  }
  const windFor = (seed, hill) => { const R = rng(seed ^ 0x77); return Math.round((R() * 6.8 - 3.2) * 10) / 10; };   // headwind -3.2..3.6 m/s (was -1.2..3.4)

  const CORE = { TUNE, SKI, GEAR, HILLS, design, tick, DEG, G, M, DT, buildHill, surf, atDist, newJump, newWind, windStep, headwind, step, score, autopilot, simulate, skillFor, windFor, rng, bpRandom };
  root.__sankiCore = CORE;
  if (typeof module !== 'undefined' && module.exports) module.exports = CORE;
})(typeof window !== 'undefined' ? window : globalThis);
