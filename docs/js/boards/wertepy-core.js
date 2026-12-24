/* WERTEPY_CORE: DOM-free, deterministic physics and tracks of WERTEPY, our own side-view motorbike game.
   Own code, own constants, own tracks. Units: 1 = one board px at zoom 1 (about 2.4 cm), y grows downwards, time in seconds.
     const g = WERTEPY_CORE.create({ track: 'sklep' })   one bike on one track
     g.step({ gas, brake, l, r, turn })                  one 60 Hz frame (4 substeps); turn = true only on the frame of the press
     g.S = { t, phase 'ride'|'crash'|'done', why, bike, eggs: [bool taken], left, events }
     g.save() / g.load(s)                                plain snapshot, used by the route finder in test/wertepy_solver.cjs
   Bike = a frame (rigid body with the rider on it) + two wheels, each hanging on a damped spring from its mount on the frame.
   The motor turns the rear wheel only; the brake locks both wheels to the frame; leaning is a torque on the frame, so it
   works in the air. The rider's head must not touch anything. */
(function (root, factory) { if (typeof module === 'object' && module.exports) module.exports = factory(); else root.WERTEPY_CORE = factory(); })(this, function () {
  'use strict';
  var P = {
    g: 620, sub: 4, dt: 1 / 240,
    R: 15, mw: 12, Iw: 1500, M: 74, I: 52000,          // wheel radius, wheel mass / inertia, frame mass / inertia
    mount: [[-31, 21], [31, 21]],                       // rear and front wheel mounts in the frame (facing right)
    head: [2, -35], headR: 9,                           // rider's head in the frame
    k: 9200, c: 420, mu: 1.25, rest: .06,               // suspension spring / damper, grip, bounce
    motor: 420000, react: .2, spin: 44, brake: 330000,           // motor torque and its kick on the frame, top wheel speed (rad/s), brake torque per wheel
    lean: 520000, leanMax: 5.4, drag: .06,
  };

  /* ---------------- tracks. ground: the surface from left to right; blocks: closed shapes standing on their own;
     eggs: crates of eggs to collect; forks: pitchforks to avoid; goal: the van to reach once every egg is on board. */
  function wave(x0, x1, y, amp, len) { var o = []; for (var x = x0; x <= x1; x += 16) o.push([x, Math.round(y - amp * (1 - Math.cos((x - x0) / len * 2 * Math.PI)) / 2)]); return o; }
  function box(x, y, w, h) { return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]; }
  function roof(x, y, w, h, wall) { return [[x, y], [x + w / 2, y - h], [x + w, y], [x + w - 10, y + 6], [x + w - 10, y + wall], [x + 10, y + wall], [x + 10, y + 6]]; }
  var TRACKS = [
    { id: 'sklep', pl: 'PO JAJKA DO SKLEPU', en: 'EGGS FOR THE SHOP', place: 'shop', start: [110, 400], goal: [2380, 400],
      ground: [[0, 400], [260, 400]].concat(wave(276, 900, 400, 34, 208), [[920, 400], [1040, 400], [1180, 352], [1300, 352], [1420, 400], [1560, 400], [1640, 424], [1720, 424], [1800, 400]], wave(1816, 2130, 400, 22, 104), [[2140, 400], [2520, 400]]),
      eggs: [[588, 356], [1240, 318], [1680, 390], [2000, 360]] },
    { id: 'miedza', pl: 'PRZEZ MIEDZĘ', en: 'ALONG THE FIELD EDGE', place: 'windmill', start: [110, 380], goal: [2900, 380],
      ground: [[0, 380], [220, 380], [420, 300], [470, 300], [560, 380], [700, 380]].concat(wave(716, 1240, 380, 18, 64), [[1250, 380], [1400, 330], [1500, 330], [1640, 420], [1840, 420], [1980, 350], [2060, 350], [2110, 390], [2260, 390], [2420, 300], [2520, 300], [2680, 380], [3040, 380]]),
      eggs: [[445, 264], [980, 338], [1450, 292], [1740, 386], [2470, 262]] },
    { id: 'melioranka', pl: 'SKOK PRZEZ MELIORANKĘ', en: 'ACROSS THE DRAINAGE DITCH', place: 'river', start: [110, 360], goal: [3080, 372],
      ground: [[0, 360], [420, 360], [560, 334], [620, 312], [626, 470], [742, 470], [748, 340], [860, 360], [1240, 360], [1400, 330], [1480, 298], [1486, 480], [1652, 480], [1658, 336], [1800, 372], [2060, 372], [2180, 420], [2300, 420], [2420, 356], [2500, 330], [2506, 490], [2690, 490], [2696, 350], [2840, 372], [3240, 372]],
      eggs: [[684, 262], [1050, 326], [1568, 246], [2240, 386], [2598, 266]], water: [[626, 742, 440], [1486, 1652, 446], [2506, 2690, 452]] },
    { id: 'dachy', pl: 'PO DACHACH', en: 'OVER THE ROOFS', place: 'barn', start: [110, 420], goal: [3120, 420],
      ground: [[0, 420], [300, 420], [520, 330], [560, 330], [566, 420], [1500, 420], [1700, 350], [1760, 340], [1766, 420], [3280, 420]],
      blocks: [box(640, 330, 210, 24), roof(930, 340, 260, 46, 80), box(1840, 336, 170, 84), roof(2090, 344, 300, 52, 76), box(2470, 356, 190, 64)],
      eggs: [[745, 294], [1060, 256], [1925, 300], [2240, 254], [2565, 320]] },
    { id: 'wapnica', pl: 'DÓŁ NA WAPNICY', en: 'THE LIME PIT', place: 'wapnica', start: [110, 260], goal: [3000, 300],
      ground: [[0, 260], [300, 260], [420, 300], [520, 380], [600, 470], [690, 540], [800, 570], [920, 570], [1030, 540], [1120, 470], [1200, 390], [1290, 330], [1400, 310], [1560, 310], [1660, 350], [1740, 430], [1820, 500], [1930, 530], [2040, 500], [2130, 430], [2220, 360], [2330, 320], [2440, 300], [2520, 300], [2610, 262], [2616, 300], [3160, 300]],
      eggs: [[860, 534], [1480, 274], [1930, 494], [2400, 270], [1240, 316]], forks: [[2650, 300]] },
    { id: 'las', pl: 'KORZENIE W LESIE', en: 'ROOTS IN THE WOOD', place: 'forest', start: [110, 380], goal: [2900, 330],
      ground: [[0, 380], [260, 380], [280, 366], [300, 380], [380, 380], [404, 360], [428, 380], [540, 380], [660, 340], [700, 340], [716, 322], [738, 340], [860, 340], [980, 400], [1080, 400], [1100, 380], [1124, 400], [1180, 400], [1206, 374], [1232, 400], [1260, 400], [1330, 366], [1336, 400], [1440, 400], [1500, 380], [1570, 340], [1630, 312], [1690, 304], [1760, 330], [1780, 316], [1800, 332], [1960, 380], [2140, 380], [2168, 352], [2196, 380], [2260, 380], [2288, 350], [2318, 380], [2400, 380], [2480, 340], [2486, 380], [2600, 380], [2720, 330], [3060, 330]],
      blocks: [box(1880, 180, 300, 40)],
      eggs: [[416, 324], [728, 288], [1218, 338], [1660, 268], [2228, 344]], forks: [[1366, 400], [2520, 380]] },
    { id: 'stogi', pl: 'STOGI PO ŻNIWACH', en: 'HAYSTACKS AFTER HARVEST', place: 'field', start: [110, 420], goal: [3320, 420],
      ground: [[0, 420], [340, 420], [400, 400], [460, 360], [520, 330], [580, 322], [640, 330], [700, 360], [760, 400], [800, 392], [806, 420], [1000, 420], [1070, 380], [1130, 320], [1190, 280], [1250, 268], [1310, 280], [1370, 320], [1430, 380], [1500, 420], [1700, 420], [1860, 340], [1930, 318], [1936, 420], [2200, 420], [2206, 330], [2300, 360], [2460, 420], [2620, 420], [2700, 370], [2770, 340], [2840, 370], [2920, 420], [3480, 420]],
      eggs: [[580, 284], [1250, 230], [2068, 262], [2770, 302], [3060, 384]], forks: [[2068, 420], [840, 420]] },
    { id: 'odpust', pl: 'Z POWROTEM POD KOŚCIÓŁ', en: 'BACK TO THE CHURCH', place: 'church', start: [560, 400], goal: [300, 400],
      ground: [[0, 330], [60, 400], [900, 400], [1060, 330], [1120, 330], [1260, 400]].concat(wave(1276, 1680, 400, 26, 134), [[1690, 400], [1820, 350], [1960, 350], [2060, 390], [2240, 390], [2380, 320], [2460, 260], [2500, 200]]),
      eggs: [[1090, 294], [1478, 350], [1890, 314], [2180, 354]], forks: [] },
  ];

  function segsOf(track) {
    var s = [], add = function (pts, closed) { for (var i = 0; i + 1 < pts.length + (closed ? 1 : 0); i++) { var a = pts[i], b = pts[(i + 1) % pts.length]; s.push([a[0], a[1], b[0], b[1]]); } };
    var g = track.ground, l = g[0], e = g[g.length - 1]; add([[l[0], l[1] - 900], l].slice(0, 2)); add(g); add([e, [e[0], e[1] - 900]]); (track.blocks || []).forEach(function (b) { add(b, true); });
    return s;
  }
  function create(o) {
    var track = typeof o.track === 'string' ? TRACKS.filter(function (t) { return t.id === o.track; })[0] : o.track || TRACKS[0];
    var segs = segsOf(track), CELL = 64, grid = {}, forks = track.forks || [];
    segs.forEach(function (s, i) { for (var c = Math.floor((Math.min(s[0], s[2]) - 40) / CELL); c <= Math.floor((Math.max(s[0], s[2]) + 40) / CELL); c++) (grid[c] = grid[c] || []).push(i); });
    var B, S = { t: 0, frame: 0, phase: 'ride', why: null, eggs: [], left: 0, events: [], track: track };
    function reset() {
      var x = track.start[0], y = track.start[1] - P.R - P.mount[0][1] + 1;
      B = S.bike = { x: x, y: y, a: 0, vx: 0, vy: 0, w: 0, face: 1, turnT: 0, lean: 0, wheels: P.mount.map(function (m) { return { x: x + m[0], y: y + m[1], vx: 0, vy: 0, w: 0, a: 0, on: false, slip: 0 }; }) };
      S.t = 0; S.frame = 0; S.phase = 'ride'; S.why = null; S.eggs = track.eggs.map(function () { return false; }); S.left = track.eggs.length; S.events = [];
    }
    function near(x, y, r, fn) {
      var l = grid[Math.floor(x / CELL)]; if (!l) return;
      for (var i = 0; i < l.length; i++) { var s = segs[l[i]], dx = s[2] - s[0], dy = s[3] - s[1], q = ((x - s[0]) * dx + (y - s[1]) * dy) / (dx * dx + dy * dy); q = q < 0 ? 0 : q > 1 ? 1 : q; var nx = x - s[0] - dx * q, ny = y - s[1] - dy * q, d = Math.sqrt(nx * nx + ny * ny); if (d < r) { if (fn(d > 1e-6 ? nx / d : 0, d > 1e-6 ? ny / d : -1, r - d)) return; } }
    }
    function crash(why) { if (S.phase !== 'ride') return; S.phase = 'crash'; S.why = why; S.events.push({ k: 'crash', x: B.x, y: B.y, why: why }); }
    function sub(inp) {
      var h = P.dt, ca = Math.cos(B.a), sa = Math.sin(B.a), fx = 0, fy = P.M * P.g, tq = 0, i, w;
      var rear = B.face > 0 ? 0 : 1, ride = S.phase === 'ride';
      for (i = 0; i < 2; i++) {
        w = B.wheels[i]; var mx = P.mount[i][0], my = P.mount[i][1], rx = mx * ca - my * sa, ry = mx * sa + my * ca;
        var ex = w.x - B.x - rx, ey = w.y - B.y - ry, ux = w.vx - B.vx + B.w * ry, uy = w.vy - B.vy - B.w * rx;
        var Fx = P.k * ex + P.c * ux, Fy = P.k * ey + P.c * uy;
        fx += Fx; fy += Fy; tq += rx * Fy - ry * Fx; w.vx -= Fx / P.mw * h; w.vy += (P.g - Fy / P.mw) * h;
        if (ride && inp.brake) { var rel = w.w - B.w, T = Math.max(-P.brake, Math.min(P.brake, rel * P.Iw / h * .5)); w.w -= T / P.Iw * h; tq += T; }
        else if (ride && inp.gas && i === rear) { if (w.w * B.face < P.spin) { w.w += B.face * P.motor / P.Iw * h; tq -= B.face * P.motor * P.react; } }
        else w.w *= 1 - .25 * h;
      }
      var L = ride ? (inp.r ? 1 : 0) - (inp.l ? 1 : 0) : 0; if (L && B.w * L < P.leanMax) tq += L * P.lean; else if (!L) B.w *= 1 - 1.6 * h;
      B.vx += fx / P.M * h; B.vy += fy / P.M * h; B.w += tq / P.I * h; var dr = 1 - P.drag * h; B.vx *= dr; B.vy *= dr;
      B.x += B.vx * h; B.y += B.vy * h; B.a += B.w * h;
      for (i = 0; i < 2; i++) {
        w = B.wheels[i]; w.x += w.vx * h; w.y += w.vy * h; w.a += w.w * h; w.touch = false;
        near(w.x, w.y, P.R, function (nx, ny, pen) {
          w.x += nx * pen; w.y += ny * pen; w.touch = true; var vn = w.vx * nx + w.vy * ny; if (vn >= 0) return false;
          var jn = -vn * (1 + (vn < -120 ? P.rest : 0)); w.vx += nx * jn; w.vy += ny * jn; if (-vn > 170) S.events.push({ k: 'thud', x: w.x, y: w.y, v: -vn });
          var tx = -ny, ty = nx, vt = w.vx * tx + w.vy * ty - w.w * P.R, m = 1 / (1 / P.mw + P.R * P.R / P.Iw), jt = -vt * m, lim = P.mu * jn * P.mw; w.slip = Math.abs(vt); if (jt > lim) jt = lim; if (jt < -lim) jt = -lim;
          w.vx += tx * jt / P.mw; w.vy += ty * jt / P.mw; w.w -= jt * P.R / P.Iw; return false;
        });
        w.on = w.touch;
      }
      if (!ride) { near(B.x, B.y, 14, function (nx, ny, pen) { B.x += nx * pen; B.y += ny * pen; var v = B.vx * nx + B.vy * ny; if (v < 0) { B.vx -= nx * v * 1.3; B.vy -= ny * v * 1.3; B.vx *= .96; B.w *= .97; } return false; }); return; }
      ca = Math.cos(B.a); sa = Math.sin(B.a); var hx = B.x + P.head[0] * B.face * ca - P.head[1] * sa, hy = B.y + P.head[0] * B.face * sa + P.head[1] * ca;
      near(hx, hy, P.headR, function () { crash('head'); return true; });
      for (i = 0; i < forks.length && S.phase === 'ride'; i++) { var f = forks[i], pts = [[hx, hy, P.headR], [B.wheels[0].x, B.wheels[0].y, P.R], [B.wheels[1].x, B.wheels[1].y, P.R]]; for (var j = 0; j < 3; j++) if (Math.abs(pts[j][0] - f[0]) < pts[j][2] + 4 && pts[j][1] + pts[j][2] > f[1] - 24 && pts[j][1] - pts[j][2] < f[1]) { crash('fork'); break; } }
      if (B.y > 1200) crash('fall');
      if (S.phase !== 'ride') return;
      var pp = [[B.x, B.y - 8, 26], [B.wheels[0].x, B.wheels[0].y, P.R], [B.wheels[1].x, B.wheels[1].y, P.R], [hx, hy, P.headR]];
      for (i = 0; i < track.eggs.length; i++) if (!S.eggs[i]) for (var q = 0; q < 4; q++) if (Math.hypot(pp[q][0] - track.eggs[i][0], pp[q][1] - track.eggs[i][1]) < pp[q][2] + 13) { S.eggs[i] = true; S.left--; S.events.push({ k: 'egg', x: track.eggs[i][0], y: track.eggs[i][1], left: S.left }); break; }
      if (!S.left && Math.abs(B.x - track.goal[0]) < 42 && B.y > track.goal[1] - 110 && B.y < track.goal[1] + 20) { S.phase = 'done'; S.events.push({ k: 'done', x: B.x, y: B.y }); }
    }
    function step(inp) {
      inp = inp || {}; S.events = []; if (S.phase === 'ride' && inp.turn) { B.face = -B.face; B.turnT = 12; S.events.push({ k: 'turn' }); } if (B.turnT) B.turnT--;
      B.lean += (((inp.r ? 1 : 0) - (inp.l ? 1 : 0)) - B.lean) * .2; var was = S.phase;
      for (var i = 0; i < P.sub; i++) sub(inp);
      S.frame++; if (was === 'ride') S.t = S.frame / 60;
    }
    reset();
    return {
      S: S, P: P, track: track, segs: segs, step: step, reset: reset, touching: near,
      save: function () { return JSON.stringify([S.t, S.frame, S.phase, S.why, S.eggs, S.left, B]); },
      load: function (s) { var q = JSON.parse(s); S.t = q[0]; S.frame = q[1]; S.phase = q[2]; S.why = q[3]; S.eggs = q[4]; S.left = q[5]; B = S.bike = q[6]; S.events = []; },
    };
  }
  return { P: P, TRACKS: TRACKS, create: create };
});
