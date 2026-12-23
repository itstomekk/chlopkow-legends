/* ARENA CORE — the DOM-free simulation behind two board minigames: ZADYMA (jets, village rooftops) and KRETOWISKO (digging, rope).
   Runs in the browser (window.ARENA_CORE) and in node (module.exports, see test/arena_core_test.cjs). Fixed 60 Hz step, seeded RNG:
   the same seed and inputs give the same match.
   ZADYMA movement: the published constants and tick order of OpenSoldat / soldat-web (MIT licence, (c) 2020 Transhuman Design, (c) 2026
   humanova; Constants.pas, Control.pas, Parts.pas): gravity .06, damping .99, RUNSPEED .118, FLYSPEED .03, JUMPSPEED .66, JUMPDIRSPEED .3,
   JETSPEED .1, ground friction .97, speed limit 11, 150 health, bullet gravity 2.25 x. Full MIT notice: docs/credits.html. Weapon rates follow the classic weapon table; each row
   names its model. Known differences: a box body instead of the ragdoll, a shorter jump wind-up, no prone / roll, explosions simplified.
   KRETOWISKO is our own take on the digging-duel genre (own numbers, nothing ported).
   World units = pixels of the material grid. Materials: 0 air, 1 dirt (can be dug), 2 rock / masonry, 4 one-way platform. */
'use strict';
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api; else root.ARENA_CORE = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const AIR = 0, DIRT = 1, ROCK = 2, PLAT = 4;
  const GRAV = .06, DAMP = .99, RUN = .118, FLY = .03, JUMP = .66, JUMPDIR = .3, JET = .1, SURF = .97, VMAX = 11;
  const HW = 5, HH = 24, HCROUCH = 16, CELL = 12;
  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const wrap = a => { while (a > Math.PI) a -= TAU; while (a < -Math.PI) a += TAU; return a; };
  function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

  /* ---------------------------------------------------------------- weapons
     kind: bullet (damage = dmg x speed), shell (flat hit + blast), gren (bounces, fuse), mine, flame, saw (melee), hen, boar, clod (adds dirt)
     interval / reload in ticks, spread in velocity units, dig = radius carved where it hits */
  const Z = [
    { id: 'gwozdziarka', pl: 'GWOŹDZIARKA', en: 'NAIL GUN', art: 0, kind: 'bullet', dmg: 1.01, interval: 6, ammo: 30, reload: 105, speed: 18.9, spread: .3, push: .0112, auto: 1 },          // model: MP5
    { id: 'kartoflanka', pl: 'KARTOFLANKA', en: 'POTATO RIFLE', art: 1, kind: 'bullet', dmg: 1.004, interval: 10, ammo: 35, reload: 165, speed: 24.6, spread: .2, push: .01376, auto: 1, look: 'potato' },   // AK-74
    { id: 'dubeltowka', pl: 'DUBELTÓWKA', en: 'SHOTGUN', art: 2, kind: 'bullet', dmg: 1.22, interval: 32, ammo: 7, reload: 175, speed: 14, spread: .8, count: 6, push: .0188, kick: .55 },   // Spas-12
    { id: 'wiatrowka', pl: 'WIATRÓWKA', en: 'AIR RIFLE', art: 3, kind: 'bullet', dmg: 2.49, interval: 45, ammo: 4, reload: 78, speed: 33, spread: 0, push: .012 },                             // Ruger 77
    { id: 'bimbromiot', pl: 'BIMBROMIOT', en: 'MOONSHINE LAUNCHER', art: 4, kind: 'shell', hit: 60, interval: 6, ammo: 1, reload: 178, speed: 10.7, spread: 0, blast: { r: 62, dmg: 165, dig: 26 }, look: 'bottle' },   // M79
    { id: 'sztucer', pl: 'SZTUCER', en: 'BIG-GAME RIFLE', art: 5, kind: 'bullet', dmg: 4.45, interval: 100, ammo: 10, reload: 70, speed: 55, spread: 0, push: .018, startup: 19, move: .05 },    // Barrett (shorter bolt time)
    { id: 'siewnik', pl: 'SIEWNIK', en: 'SEED DRILL', art: 7, kind: 'bullet', dmg: .85, interval: 9, ammo: 50, reload: 250, speed: 27, spread: .5, push: .0128, auto: 1, look: 'grain' },        // Minimi
    { id: 'sieczkarnia', pl: 'SIECZKARNIA', en: 'CHAFF CUTTER', art: 6, kind: 'bullet', dmg: .468, interval: 3, ammo: 100, reload: 480, speed: 29, spread: 1.1, push: .0104, startup: 25, auto: 1, kick: .06, look: 'grain' },   // Minigun
  ];
  const Z2 = [
    { id: 'kapiszon', pl: 'KAPISZONOWIEC', en: 'CAP PISTOL', art: 8, kind: 'bullet', dmg: 1.49, interval: 10, ammo: 14, reload: 60, speed: 18, spread: 0, push: .02 },   // Socom
    { id: 'widly', pl: 'WIDŁY', en: 'PITCHFORK', art: 9, kind: 'saw', hit: 75, reach: 26, interval: 22, ammo: Infinity, reload: 1 },
  ];
  const JAR = { id: 'sloik', pl: 'SŁOIK OGÓRKÓW', en: 'PICKLE JAR', kind: 'gren', speed: 5.2, fuse: 180, bounce: .5, hit: 0, blast: { r: 58, dmg: 150, dig: 24 }, look: 'jar' };
  const K = [
    { id: 'dubeltowka', pl: 'DUBELTÓWKA', en: 'SHOTGUN', art: 2, kind: 'bullet', flat: 7, interval: 34, ammo: 6, reload: 150, speed: 11, spread: 1.4, count: 9, push: .04, dig: 3, kick: .4 },
    { id: 'gwozdziarka', pl: 'GWOŹDZIARKA', en: 'NAIL GUN', art: 0, kind: 'bullet', flat: 5, interval: 5, ammo: 40, reload: 150, speed: 12, spread: .5, push: .03, dig: 3, auto: 1 },
    { id: 'bazuka', pl: 'RURA Z BIMBREM', en: 'MOONSHINE PIPE', art: 4, kind: 'shell', hit: 25, interval: 40, ammo: 3, reload: 200, speed: 4.2, accel: 1.03, grav: 0, spread: 0, blast: { r: 44, dmg: 55, dig: 27 }, look: 'bottle' },
    { id: 'sloiki', pl: 'SŁOIKI', en: 'PICKLE JARS', art: -2, kind: 'gren', hit: 0, interval: 36, ammo: 3, reload: 190, speed: 4.6, fuse: 130, bounce: .55, spread: 0, blast: { r: 46, dmg: 60, dig: 27 }, look: 'jar' },
    { id: 'buraki', pl: 'GRAD BURAKÓW', en: 'BEETROOT HAIL', art: -3, kind: 'gren', hit: 10, interval: 60, ammo: 1, reload: 330, speed: 4.4, fuse: 80, bounce: .4, spread: 0, blast: { r: 26, dmg: 22, dig: 16 }, cluster: { n: 9, speed: 2.8 }, look: 'beet' },
    { id: 'kura', pl: 'KURA Z ZAPALNIKIEM', en: 'TIME-BOMB HEN', art: -4, kind: 'hen', hit: 0, interval: 60, ammo: 1, reload: 360, speed: 2.4, fuse: 300, spread: 0, blast: { r: 54, dmg: 75, dig: 34 }, look: 'hen' },
    { id: 'dzik', pl: 'DZIK', en: 'WILD BOAR', art: -5, kind: 'boar', hit: 45, interval: 60, ammo: 1, reload: 420, speed: 2.6, fuse: 260, spread: 0, dig: 13, blast: { r: 34, dmg: 35, dig: 24 }, look: 'boar' },
    { id: 'miny', pl: 'MINY Z PUSZKI', en: 'TIN-CAN MINES', art: -6, kind: 'mine', hit: 0, interval: 40, ammo: 2, reload: 300, speed: 1.6, fuse: 3600, spread: 0, blast: { r: 42, dmg: 60, dig: 24 }, look: 'mine' },
    { id: 'opalarka', pl: 'OPALARKA', en: 'BLOWTORCH', art: 11, kind: 'flame', flat: 2.2, interval: 2, ammo: 90, reload: 240, speed: 4.2, grav: -.01, life: 34, spread: 1, dig: 0, auto: 1, look: 'flame' },
    { id: 'pila', pl: 'PIŁA', en: 'CHAINSAW', art: 10, kind: 'saw', hit: 5, reach: 22, dig: 11, interval: 3, ammo: 160, reload: 200, auto: 1 },
    { id: 'sztucer', pl: 'SZTUCER', en: 'BIG-GAME RIFLE', art: 5, kind: 'bullet', flat: 48, interval: 70, ammo: 3, reload: 210, speed: 26, grav: 0, spread: 0, push: .05, dig: 5, move: .02 },
    { id: 'gnoj', pl: 'GNOJOMIOT', en: 'MUCK THROWER', art: 7, kind: 'clod', hit: 6, interval: 26, ammo: 6, reload: 190, speed: 5, spread: .3, heap: 15, look: 'clod' },
  ];
  const byId = (L, id) => L.find(w => w.id === id) || L[0];

  function create(cfg) {
    const R = rng(cfg.seed || 1), krety = cfg.mode === 'krety', map = cfg.map, w = map.w, h = map.h;
    const mat = map.mat;   // owned by this match
    const ctf = !krety && cfg.rules === 'ctf', teams = ctf || cfg.rules === 'team';
    const HPMAX = krety ? 100 : 150, FUEL = 190;
    const limit = cfg.limit || (ctf ? 3 : 15), timeLimit = cfg.time || 60 * 60 * 6;
    const S = { t: 0, phase: 'play', actors: [], shots: [], items: [], flags: [], feed: [], events: [], dirty: [], score: [0, 0], winner: null, timeLeft: timeLimit };
    const at = (x, y) => { x |= 0; y |= 0; return x < 0 || x >= w || y >= h ? ROCK : y < 0 ? AIR : mat[y * w + x]; };
    const hard = (x, y) => { const m = at(x, y); return m === DIRT || m === ROCK; };

    /* ---------------- navigation grid for the bots: 0 blocked, 1 free, 2 dirt (passable by digging) */
    const nw = Math.ceil(w / CELL), nh = Math.ceil(h / CELL), nav = new Uint8Array(nw * nh);
    function navCell(cx, cy) {
      const x0 = cx * CELL + CELL / 2, y0 = cy * CELL + CELL / 2; let dirt = 0;
      for (let y = y0 - 10; y <= y0 + 10; y += 4) for (let x = x0 - 4; x <= x0 + 4; x += 4) { const m = at(x, y); if (m === ROCK) return 0; if (m === DIRT) dirt++; }
      return dirt ? (krety ? 2 : 0) : 1;
    }
    function navRect(x0, y0, x1, y1) { const a = Math.max(0, ((x0 - 12) / CELL) | 0), b = Math.min(nw - 1, ((x1 + 12) / CELL) | 0), c = Math.max(0, ((y0 - 14) / CELL) | 0), d = Math.min(nh - 1, ((y1 + 14) / CELL) | 0); for (let cy = c; cy <= d; cy++) for (let cx = a; cx <= b; cx++) nav[cy * nw + cx] = navCell(cx, cy); }
    navRect(0, 0, w, h);
    const BUCKETS = 8, buckets = Array.from({ length: BUCKETS }, () => []);
    function field(tx, ty, out) {   // cost to reach (tx, ty) from every cell (Dial's algorithm, small integer costs)
      out.fill(65535); let cx = clamp((tx / CELL) | 0, 0, nw - 1), cy = clamp(((ty - 12) / CELL) | 0, 0, nh - 1);
      if (!nav[cy * nw + cx]) { let best = 1e9, bi = -1; for (let j = -4; j <= 4; j++) for (let i = -4; i <= 4; i++) { const x = cx + i, y = cy + j; if (x < 0 || y < 0 || x >= nw || y >= nh || !nav[y * nw + x]) continue; const d = i * i + j * j; if (d < best) { best = d; bi = y * nw + x; } } if (bi < 0) return out; cx = bi % nw; cy = (bi / nw) | 0; }
      for (const b of buckets) b.length = 0;
      const s = cy * nw + cx; out[s] = 0; buckets[0].push(s); let left = 1;
      for (let d = 0; left > 0; d++) {
        const b = buckets[d % BUCKETS];
        while (b.length) {
          const c = b.pop(); left--; if (out[c] !== d) continue; const x = c % nw, y = (c / nw) | 0;
          for (let k = 0; k < 4; k++) {
            const nx = x + (k === 0 ? 1 : k === 1 ? -1 : 0), ny = y + (k === 2 ? 1 : k === 3 ? -1 : 0); if (nx < 0 || ny < 0 || nx >= nw || ny >= nh) continue;
            const n = ny * nw + nx, m = nav[n]; if (!m) continue;
            const c2 = d + (m === 2 ? 4 : 1) + (k === 2 ? 1 : 0);   // coming from below (the walker must climb): dearer
            if (c2 < out[n]) { out[n] = c2; buckets[c2 % BUCKETS].push(n); left++; }
          }
        }
      }
      return out;
    }

    /* ---------------- terrain changes */
    function mark(x0, y0, x1, y1) { S.dirty.push([Math.max(0, x0 | 0), Math.max(0, y0 | 0), Math.min(w, Math.ceil(x1)), Math.min(h, Math.ceil(y1))]); navRect(x0, y0, x1, y1); }
    function dig(x, y, r) {
      if (!krety || r <= 0) return 0; const r2 = r * r; let n = 0;
      for (let j = Math.max(0, Math.floor(y - r)); j <= Math.min(h - 1, y + r); j++) for (let i = Math.max(0, Math.floor(x - r)); i <= Math.min(w - 1, x + r); i++) { if ((i - x) * (i - x) + (j - y) * (j - y) > r2) continue; const k = j * w + i; if (mat[k] === DIRT) { mat[k] = AIR; n++; } }
      if (n) mark(x - r, y - r, x + r + 1, y + r + 1); return n;
    }
    function heap(x, y, r) {   // the muck thrower builds terrain (never inside a fighter)
      const r2 = r * r; let n = 0;
      for (let j = Math.max(0, Math.floor(y - r)); j <= Math.min(h - 1, y + r); j++) for (let i = Math.max(0, Math.floor(x - r)); i <= Math.min(w - 1, x + r); i++) {
        if ((i - x) * (i - x) + (j - y) * (j - y) > r2 || mat[j * w + i] !== AIR) continue;
        if (S.actors.some(a => a.alive && Math.abs(i - a.x) < HW + 2 && j > a.y - HH - 2 && j <= a.y + 1)) continue; mat[j * w + i] = DIRT; n++;
      }
      if (n) mark(x - r, y - r, x + r + 1, y + r + 1);
    }
    function ray(x0, y0, x1, y1) {   // first solid point on the way, or null when the line is clear
      const d = Math.hypot(x1 - x0, y1 - y0), n = Math.ceil(d / 3); for (let i = 1; i < n; i++) { const x = x0 + (x1 - x0) * i / n, y = y0 + (y1 - y0) * i / n; if (hard(x, y)) return { x, y, d: d * i / n }; } return null;
    }

    /* ---------------- fighters */
    const foe = (a, b) => a !== b && !(teams && a.team === b.team);
    cfg.players.forEach((p, i) => {
      const arms = krety ? (p.weapons || [0, 1, 2, 3, 4]).map(k => (typeof k === 'string' ? byId(K, k) : K[k % K.length])) : [byId(Z, p.weapon), Z2[0], Z2[1]];
      S.actors.push({ i, team: teams ? (p.team || 0) : i, cpu: !!p.cpu, skill: p.skill === undefined ? .5 : p.skill, x: 0, y: 0, vx: 0, vy: 0, hp: HPMAX, alive: false, respawn: 0, shield: 0, face: 1, aim: 0, ground: false, crouch: false, jumpT: 0, jumpSide: 0,
        fuel: FUEL, jetting: false, arms: arms.map(gun), cur: 0, next: p.weapon || null, nades: 2, nadeT: 0, berserk: 0, kills: 0, deaths: 0, caps: 0, streak: 0, hurtT: 0, rope: null, digT: 0, carry: -1, drop: 0, runD: 0, shotT: 99, prev: {}, bot: { f: new Uint16Array(nw * nh), at: -1, wob: 0, err: 0, strafe: 1, strafeT: 0, react: 0, tgt: -1, ropeT: 0, stuck: 0, lx: 0, ly: 0, role: (i >> 1) % 2 } });
    });
    function gun(def) { return { def, ammo: def.ammo, cool: 0, reload: 0, spin: 0 }; }
    function spawnPoint(a) {
      let best = null, bs = -1e9;
      const L = teams && map.teamSpawns ? map.teamSpawns[a.team] : map.spawns;
      for (const p of L) { let d = 600; for (const b of S.actors) if (b.alive && foe(a, b)) d = Math.min(d, Math.hypot(b.x - p[0], b.y - p[1])); const s = d + R() * 140; if (s > bs) { bs = s; best = p; } }
      return best;
    }
    function spawn(a) {
      const p = spawnPoint(a); a.x = p[0]; a.y = p[1]; if (krety) dig(a.x, a.y - 12, 17);
      a.vx = a.vy = 0; a.hp = HPMAX; a.alive = true; a.shield = 120; a.fuel = FUEL; a.nades = 2; a.rope = null; a.berserk = 0; a.jumpT = 0; a.streak = 0; a.bot.at = -1; a.crouch = false;
      if (!krety && a.next) a.arms[0] = gun(byId(Z, a.next)); for (const g of a.arms) { g.ammo = g.def.ammo; g.reload = 0; g.cool = 0; } a.cur = krety ? a.cur : 0;
      S.events.push({ k: 'spawn', x: a.x, y: a.y, i: a.i });
    }
    const height = a => (a.crouch ? HCROUCH : HH);
    function hits(a, x, y) { const H = height(a); for (let j = 1; j <= H; j += 3) if (hard(x - HW, y - j) || hard(x + HW, y - j)) return true; return hard(x - HW, y - H) || hard(x + HW, y - H) || hard(x, y - H) || hard(x, y - 1); }
    const platAt = (x, y) => at(x, y) === PLAT || at(x - HW + 1, y) === PLAT || at(x + HW - 1, y) === PLAT;
    function move(a, dropping) {
      // horizontal, one unit at a time, climbing small steps
      const was = a.ground; let dx = a.vx, n = Math.ceil(Math.abs(dx)), s = n ? dx / n : 0;
      while (n-- > 0) {
        if (!hits(a, a.x + s, a.y)) a.x += s;
        else { let up = 0; const lim = krety ? 5 : 4; for (let k = 1; k <= lim; k++) if (!hits(a, a.x + s, a.y - k)) { up = k; break; } if (up && (was || a.vy >= -.5)) { a.x += s; a.y -= up; } else { a.bump = Math.sign(s); a.vx = 0; break; } }
      }
      a.ground = false; let dy = a.vy; n = Math.ceil(Math.abs(dy)); s = n ? dy / n : 0;
      while (n-- > 0) {
        const ny = a.y + s;
        if (s > 0) {
          if (hits(a, a.x, ny)) { a.y = Math.floor(ny); while (hits(a, a.x, a.y)) a.y--; land(a); break; }
          if (!dropping && Math.floor(ny) !== Math.floor(a.y) && platAt(a.x, Math.floor(ny)) && !platAt(a.x, Math.floor(a.y) - 1)) { a.y = Math.floor(ny); land(a); break; }
        } else if (hits(a, a.x, ny)) { a.vy = 0; break; }
        a.y = ny;
      }
      if (!a.ground && a.vy >= 0) {   // stay glued to slopes going down
        const probe = was ? 5 : 1;
        for (let k = 0; k <= probe; k++) if (hits(a, a.x, a.y + k + .5) || (!dropping && platAt(a.x, Math.floor(a.y) + k) && !platAt(a.x, Math.floor(a.y) + k - 1))) { a.y = Math.floor(a.y) + k; while (hits(a, a.x, a.y)) a.y--; land(a); break; }
      }
      a.x = clamp(a.x, HW + 1, w - HW - 2); if (a.y > h + 40) kill(a, null, 'fall');
    }
    function land(a) { if (a.vy > 5) S.events.push({ k: 'land', x: a.x, y: a.y, v: a.vy }); a.vy = 0; a.ground = true; }

    function hurt(a, dmg, by, wpn, x, y) {
      if (!a.alive || S.phase !== 'play') return; if (a.shield > 0 && by !== a) return; if (by && by !== a && !foe(a, by)) return;
      if (by && by.berserk > 0 && by !== a) dmg *= 2;
      a.hp -= dmg; a.hurtT = 14; if (by && by !== a) { a.lastBy = by.i; a.lastT = S.t; }
      S.events.push({ k: 'hurt', x: x === undefined ? a.x : x, y: y === undefined ? a.y - 14 : y, i: a.i, n: dmg });
      if (a.hp <= 0) kill(a, by && by !== a ? by : a.lastBy !== undefined && S.t - a.lastT < 240 ? S.actors[a.lastBy] : null, wpn);
    }
    function kill(a, by, wpn) {
      if (!a.alive) return; a.alive = false; a.hp = 0; a.deaths++; a.respawn = krety ? 110 : 150; a.rope = null; a.jetting = false;
      if (a.carry >= 0) { const f = S.flags[a.carry]; f.state = 'loose'; f.x = a.x; f.y = a.y - 10; f.vy = -2; f.vx = 0; f.t = 0; a.carry = -1; }
      if (by && by !== a) { by.kills++; by.streak++; if (cfg.rules === 'team') S.score[by.team]++; } else { a.kills--; if (cfg.rules === 'team') S.score[a.team]--; }
      S.feed.push({ t: S.t, by: by && by !== a ? by.i : -1, who: a.i, w: wpn && wpn.id ? wpn.id : wpn || '' }); if (S.feed.length > 6) S.feed.shift();
      S.events.push({ k: 'die', x: a.x, y: a.y, vx: a.vx, vy: a.vy, i: a.i, by: by ? by.i : -1, streak: by ? by.streak : 0 });
      if (R() < (krety ? .3 : .15)) item(R() < .6 ? 'milk' : krety ? 'crate' : 'eggs', a.x, a.y - 12);
    }
    function blast(x, y, b, by, wpn) {
      dig(x, y, b.dig); S.events.push({ k: 'boom', x, y, r: b.r });
      for (const a of S.actors) {
        if (!a.alive) continue; const ax = a.x, ay = a.y - 12, d = Math.max(0, Math.hypot(ax - x, ay - y) - 7); if (d >= b.r) continue;
        const c = ray(x, y - 2, ax, ay), q = (1 - d / b.r) * (c && c.d > 6 ? .45 : 1), l = Math.hypot(ax - x, ay - y) || 1;
        if (by === a || !by || foe(a, by)) { a.vx += (ax - x) / l * q * 4.2; a.vy += ((ay - y) / l * 4.2 - 1.2) * q; }
        hurt(a, b.dmg * q * (by === a ? .6 : 1), by, wpn, ax, ay);
      }
      for (const s of S.shots) if (s.w.kind === 'mine' && !s.dead && Math.hypot(s.x - x, s.y - y) < b.r * .7) s.t = Math.max(s.t, s.w.fuse - 4);
    }
    function shoot(a, def, ang, k = 1) {
      const n = def.count || 1, ox = a.x + Math.cos(ang) * 9, oy = a.y - (a.crouch ? 11 : 16) + Math.sin(ang) * 9, sp = def.speed * k;
      for (let i = 0; i < n; i++) {
        const j = def.spread || 0, m = def.move && !a.ground ? def.move * 3 : 0, an = ang + (R() - .5) * m;
        S.shots.push({ w: def, by: a, x: ox, y: oy, px: ox, py: oy, vx: Math.cos(an) * sp + (R() - .5) * 2 * j + a.vx * .5, vy: Math.sin(an) * sp + (R() - .5) * 2 * j + a.vy * .5, t: 0, face: Math.cos(ang) < 0 ? -1 : 1, hitBy: null });
      }
      if (def.kick) { a.vx -= Math.cos(ang) * def.kick * (krety ? 1 : 1.6); a.vy -= Math.sin(ang) * def.kick * (krety ? 1 : 1.6); }
    }
    function trigger(a, inp) {
      const g = a.arms[a.cur], d = g.def; for (const q of a.arms) { if (q.cool > 0) q.cool--; if (q.reload > 0 && (krety || q === g) && --q.reload === 0) { q.ammo = q.def.ammo; if (q === g) S.events.push({ k: 'loaded', x: a.x, y: a.y, i: a.i }); } }
      if (inp.reload && !g.reload && g.ammo < d.ammo && d.ammo !== Infinity) { g.reload = d.reload; S.events.push({ k: 'reload', x: a.x, y: a.y, i: a.i }); }
      const press = inp.fire && (d.auto || !a.prev.fire || g.held); g.held = inp.fire && (g.cool > 0 || g.held) && !d.auto && d.kind === 'bullet' && !krety;   // holding the trigger repeats rifles too, like the original
      if (d.startup) { g.spin = inp.fire && !g.reload ? Math.min(d.startup, g.spin + 1) : Math.max(0, g.spin - 2); if (inp.fire && g.spin < d.startup) return; }
      if (!(d.startup ? inp.fire : press) || g.cool > 0 || g.reload > 0 || g.ammo <= 0) return;
      g.cool = d.interval; if (g.ammo !== Infinity) g.ammo--; a.shotT = 0; a.shield = 0; if (d.startup && !d.auto) g.spin = 0;
      S.events.push({ k: 'shot', w: d.id, kind: d.kind, x: a.x, y: a.y - 16, a: a.aim, i: a.i });
      if (d.kind === 'saw') saw(a, d); else shoot(a, d, a.aim);
      if (g.ammo <= 0) { g.reload = d.reload; S.events.push({ k: 'reload', x: a.x, y: a.y, i: a.i }); }
    }
    function saw(a, d) {
      const cx = a.x + Math.cos(a.aim) * d.reach * .7, cy = a.y - 14 + Math.sin(a.aim) * d.reach * .7; if (d.dig) dig(cx, cy, d.dig);
      for (const b of S.actors) if (b.alive && foe(a, b) && Math.hypot(b.x - cx, b.y - 12 - cy) < d.reach * .75) { hurt(b, d.hit, a, d, b.x, b.y - 14); b.vx += Math.cos(a.aim) * 1.2; b.vy -= .6; }
    }

    /* ---------------- one fighter, one tick */
    function control(a, inp) {
      a.aim = Number.isFinite(inp.aim) ? wrap(inp.aim) : a.aim; a.face = Math.cos(a.aim) < 0 ? -1 : 1; a.bump = 0; a.shotT++;
      if (a.shield > 0) a.shield--; if (a.hurtT > 0) a.hurtT--; if (a.berserk > 0) a.berserk--; if (a.nadeT > 0) a.nadeT--;
      const dir = (inp.r ? 1 : 0) - (inp.l ? 1 : 0), jumpKey = inp.u, wasCrouch = a.crouch; let fx = 0, fy = GRAV; const drop = !!inp.d;
      if (krety) fy = .055;
      a.crouch = !krety && !!inp.d && a.ground && !(platAt(a.x, Math.floor(a.y)) && !hard(a.x, a.y + 1)); if (wasCrouch && !a.crouch && hits(a, a.x, a.y)) a.crouch = true;
      if (!krety) {
        if (a.jumpT > 0) {   // the jump is a push over a few ticks: straight up, or low and long to the side
          a.jumpT++; const t = a.jumpT - 2;
          if (a.jumpSide ? t > 0 && t <= 7 : t > 1 && t <= 7) { if (a.jumpSide) { fx = a.jumpSide * JUMPDIR; fy -= JUMPDIR / 1.2; } else fy -= JUMP; }
          if (a.jumpT > 14 && (a.ground || !jumpKey)) a.jumpT = 0;
        } else if (jumpKey && a.ground) { a.jumpT = 1; a.jumpSide = dir; S.events.push({ k: 'jump', x: a.x, y: a.y }); }
        if (!fx && dir) { if (a.ground) { fx = dir * RUN; fy -= RUN / 6; } else fx = dir * FLY; }
        a.jetting = false;
        if (inp.jet && a.fuel > 0) { a.jetting = true; fy -= a.ground ? 2.5 * JET : JET; a.fuel--; if (S.t % 7 === 0) S.events.push({ k: 'jet', x: a.x, y: a.y, i: a.i }); }
        else if (!inp.jet && a.fuel < FUEL && (a.ground || S.t % 2 === 0)) a.fuel++;
      } else {
        const top = a.rope && a.rope.on ? 3.2 : 1.35;
        if (dir && Math.sign(a.vx) * dir * Math.abs(a.vx) < top) fx = dir * (a.ground ? .13 : .05);
        if (jumpKey && !a.prev.u) { if (a.rope) { a.rope = null; a.vy -= .7; } else if (a.ground) { a.vy = -2.5; S.events.push({ k: 'jump', x: a.x, y: a.y }); } }
        if (inp.rope && !a.prev.rope) { if (a.rope) a.rope = null; else { a.rope = { x: a.x, y: a.y - 14, vx: Math.cos(a.aim) * 9, vy: Math.sin(a.aim) * 9, on: false, t: 0 }; S.events.push({ k: 'rope', x: a.x, y: a.y }); } }
        const r = a.rope;
        if (r) {
          if (!r.on) { for (let k = 0; k < 3 && !r.on; k++) { r.x += r.vx / 3; r.y += r.vy / 3; if (hard(r.x, r.y)) { r.on = true; S.events.push({ k: 'hook', x: r.x, y: r.y }); } } r.vy += .05; if (++r.t > 45 || r.y < -200) a.rope = null; }
          else if (!hard(r.x, r.y)) a.rope = null;   // the ground it held on to is gone
          else { const dx = r.x - a.x, dy = r.y - (a.y - 14), L = Math.hypot(dx, dy) || 1; if (L > 26) { fx += dx / L * .15; fy += dy / L * .15; } }
        }
        // digging: walk against the ground, the hole goes where you aim
        const tx = a.x + Math.cos(a.aim) * 10, ty = a.y - 12 + Math.sin(a.aim) * 15;
        if (a.digT > 0) a.digT--; if (dir && dir === a.face && a.digT === 0) { if (dig(tx, ty - 6, 12) + dig(tx, ty + 5, 12) > 10) { a.digT = 5;   // two circles: a hole tall enough to walk through
          S.events.push({ k: 'dig', x: tx, y: ty }); } }
      }
      a.vx += fx; a.vy += fy; a.vx = clamp(a.vx, -VMAX, VMAX); a.vy = clamp(a.vy, -VMAX, VMAX);
      const x0 = a.x; move(a, drop); a.runD += Math.abs(a.x - x0);
      a.vx *= DAMP; a.vy *= DAMP; if (a.ground) a.vx *= krety ? (dir ? .95 : .72) : dir ? (a.crouch ? .85 : SURF) : .5;
      if (inp.swap && !a.prev.swap) cycle(a, 1); if (inp.swapBack && !a.prev.swapBack) cycle(a, -1);
      if (!krety && inp.nade && !a.prev.nade && a.nades > 0 && a.nadeT === 0) { a.nades--; a.nadeT = 30; a.shield = 0; shoot(a, JAR, a.aim, 1); S.events.push({ k: 'throw', x: a.x, y: a.y, i: a.i }); }
      trigger(a, inp);
      a.prev = { fire: !!inp.fire, u: !!inp.u, nade: !!inp.nade, swap: !!inp.swap, swapBack: !!inp.swapBack, rope: !!inp.rope };
    }
    function cycle(a, d) { a.arms[a.cur].spin = 0; a.cur = (a.cur + d + a.arms.length) % a.arms.length; if (!krety && a.arms[a.cur].ammo <= 0 && !a.arms[a.cur].reload) a.arms[a.cur].reload = a.arms[a.cur].def.reload; S.events.push({ k: 'swap', x: a.x, y: a.y, i: a.i }); }

    /* ---------------- shots */
    function stepShot(s) {
      const d = s.w, k = d.kind; s.t++; s.px = s.x; s.py = s.y;
      const g = d.grav !== undefined ? d.grav : k === 'bullet' ? (krety ? .02 : GRAV * 2.25) : k === 'shell' ? GRAV * 2.25 : .09;
      if (d.accel && s.t < 60) { s.vx *= d.accel; s.vy *= d.accel; }
      if (k === 'hen' || k === 'boar') return critter(s);
      if (k === 'mine' && s.stuck) { if (!hard(s.x, s.y + 2)) s.stuck = false; else if (s.t > 50) { for (const a of S.actors) if (a.alive && (foe(s.by, a) || s.t > 240) && Math.hypot(a.x - s.x, a.y - 8 - s.y) < 17) { boom(s); return; } } if (s.t >= d.fuse) boom(s); return; }
      s.vy += g; const sp = Math.hypot(s.vx, s.vy), n = Math.max(1, Math.ceil(sp / 2.5)), sx = s.vx / n, sy = s.vy / n;
      for (let i = 0; i < n; i++) {
        const nx = s.x + sx, ny = s.y + sy;
        if (k !== 'mine') for (const a of S.actors) {
          if (!a.alive || a === s.hitBy || (a === s.by && (s.t < (k === 'gren' ? 26 : 12) || k === 'bullet' || k === 'flame')) || (a !== s.by && !foe(s.by, a)) || k === 'gren' && !d.hit) continue;
          const H = height(a); if (Math.abs(nx - a.x) > HW + 2 || ny < a.y - H - 1 || ny > a.y) continue;
          const z = (a.y - ny) / H, m = z > .72 ? 1.1 : z > .35 ? .95 : .85;
          if (k === 'bullet') { hurt(a, (d.flat ? d.flat * m : d.dmg * sp * m), s.by, d, nx, ny); if (a.shield <= 0) { a.vx += s.vx * (d.push || 0) * 2.2; a.vy += s.vy * (d.push || 0) * 2.2; } s.dead = true; return; }
          if (k === 'flame') { hurt(a, d.flat, s.by, d, nx, ny); s.dead = true; return; }
          s.x = nx; s.y = ny; if (d.hit) hurt(a, d.hit, s.by, d, nx, ny); if (k === 'clod') { s.dead = true; heap(nx, ny - 6, d.heap * .6); return; } boom(s); return;
        }
        if (hard(nx, ny)) {
          if (k === 'bullet') { dig(nx, ny, d.dig || 0); S.events.push({ k: 'spark', x: s.x, y: s.y, m: at(nx, ny) }); s.dead = true; return; }
          if (k === 'flame') { s.dead = true; return; }
          if (k === 'shell') { boom(s); return; }
          if (k === 'clod') { heap(s.x, s.y, d.heap); S.events.push({ k: 'splat', x: s.x, y: s.y }); s.dead = true; return; }
          if (k === 'mine') { s.stuck = true; s.vx = s.vy = 0; return; }
          const bx = hard(nx, s.y), by = hard(s.x, ny); if (bx || !by) s.vx *= -d.bounce; else s.vx *= .82; if (by || !bx) s.vy *= -d.bounce; else s.vy *= .92; if (sp > 1.2) S.events.push({ k: 'clink', x: s.x, y: s.y }); break;
        }
        s.x = nx; s.y = ny;
      }
      if (k === 'bullet' || k === 'gren') { s.vx *= DAMP; s.vy *= DAMP; }
      if (k === 'flame') { s.vx *= .96; s.vy *= .96; }
      if (d.life && s.t >= d.life) s.dead = true; if (d.fuse && s.t >= d.fuse) boom(s);
      if (s.x < -60 || s.x > w + 60 || s.y > h + 60 || s.t > 900 && !d.fuse) s.dead = true;
    }
    function boom(s) {
      if (s.dead) return; s.dead = true; blast(s.x, s.y, s.w.blast, s.by, s.w);
      const c = s.w.cluster; if (c && !s.child) for (let i = 0; i < c.n; i++) { const an = -Math.PI * (.12 + .76 * (i + R() * .6) / c.n), v = c.speed * (.7 + R() * .7); S.shots.push({ w: s.w, by: s.by, child: true, x: s.x, y: s.y - 4, px: s.x, py: s.y, vx: Math.cos(an) * v, vy: Math.sin(an) * v, t: 20 + (R() * 20 | 0), face: 1, hitBy: null }); }
    }
    function critter(s) {   // the hen hops, the boar ploughs straight on; both explode in the end
      const d = s.w, boar = d.kind === 'boar', sp = d.speed; s.vy = Math.min(6, s.vy + .11); if (s.t === 1) { s.vx = clamp(s.vx, -3, 3); }
      if (s.t > 10) s.vx += (s.face * sp - s.vx) * .2;
      let nx = s.x + s.vx; if (hard(nx + s.face * 5, s.y - 5)) { if (boar) { if (!dig(nx + s.face * 8, s.y - 8, d.dig)) { boom(s); return; } if (s.t % 6 === 0) S.events.push({ k: 'dig', x: nx, y: s.y }); nx = s.x + s.vx * .6; } else { let up = 0; for (let k = 2; k <= 8; k += 2) if (!hard(nx + s.face * 5, s.y - 5 - k)) { up = k; break; } if (up) s.y -= up; else { s.face = -s.face; s.vx = s.face * sp; nx = s.x; if (s.ground) s.vy = -2.6; } } }
      s.x = clamp(nx, 8, w - 8); s.ground = false; let n = Math.ceil(Math.abs(s.vy)); const q = n ? s.vy / n : 0;
      while (n-- > 0) { if (hard(s.x, s.y + q)) { if (q > 0) s.ground = true; s.vy = 0; break; } s.y += q; }
      while (hard(s.x, s.y - 1) && !hard(s.x, s.y - 9)) s.y--;
      if (s.ground && !boar && s.t % 38 === 0) { s.vy = -2.4 - R(); S.events.push({ k: 'cluck', x: s.x, y: s.y }); }
      for (const a of S.actors) if (a.alive && (a !== s.by || s.t > 90) && (a === s.by || foe(s.by, a)) && Math.abs(a.x - s.x) < 11 && s.y > a.y - 26 && s.y - 12 < a.y) { if (d.hit) hurt(a, d.hit, s.by, d); a.vx += s.face * 3; a.vy -= 2; boom(s); return; }
      if (s.t >= d.fuse) boom(s);
    }

    /* ---------------- things lying around */
    function item(kind, x, y) { S.items.push({ kind, x, y, vy: 0, t: 0 }); }
    let itemT = 240;
    function stepItems() {
      if (--itemT <= 0 && S.items.length < (krety ? 6 : 5)) {
        itemT = 420 + R() * 300; const free = map.items.filter(p => !S.items.some(q => Math.hypot(q.x - p[0], q.y - p[1]) < 60)); const p = free[(R() * free.length) | 0];
        if (p) { const r = R(); item(krety ? (r < .45 ? 'milk' : r < .92 ? 'crate' : 'bimber') : r < .5 ? 'milk' : r < .85 ? 'eggs' : 'bimber', p[0], p[1]); S.events.push({ k: 'item', x: p[0], y: p[1] }); }
      }
      for (const q of S.items) {
        q.t++; q.vy = Math.min(3, q.vy + .05); let n = Math.ceil(q.vy); while (n-- > 0) { if (hard(q.x, q.y + 1) || at(q.x, q.y + 1) === PLAT) { q.vy = 0; break; } q.y++; }
        for (const a of S.actors) {
          if (!a.alive || Math.abs(a.x - q.x) > 13 || Math.abs(a.y - 10 - (q.y - 6)) > 20) continue;
          if (q.kind === 'milk') { if (a.hp >= HPMAX) continue; a.hp = Math.min(HPMAX, a.hp + HPMAX * .55); } else if (q.kind === 'eggs') { if (a.nades >= 5) continue; a.nades = Math.min(5, a.nades + 3); } else if (q.kind === 'bimber') a.berserk = 720;
          else { let k; do k = K[(R() * K.length) | 0]; while (a.arms.some(g => g.def === k)); a.arms[a.cur] = gun(k); q.got = k.id; }
          q.dead = true; S.events.push({ k: 'pick', x: q.x, y: q.y, i: a.i, kind: q.kind, w: q.got }); break;
        }
        if (q.t > 2400) q.dead = true;
      }
      S.items = S.items.filter(q => !q.dead);
    }

    /* ---------------- capture the rooster */
    if (ctf) S.flags = [0, 1].map(t => ({ team: t, home: map.bases[t], x: map.bases[t][0], y: map.bases[t][1], vx: 0, vy: 0, state: 'home', t: 0, by: -1 }));
    function stepFlags() {
      for (const f of S.flags) {
        if (f.state === 'held') { const a = S.actors[f.by]; f.x = a.x - a.face * 6; f.y = a.y - 14; const own = S.flags[a.team]; if (own.state === 'home' && Math.hypot(a.x - own.home[0], a.y - own.home[1]) < 24) { S.score[a.team]++; a.caps++; a.kills += 2; a.carry = -1; home(f); S.events.push({ k: 'cap', x: a.x, y: a.y, i: a.i, team: a.team }); } continue; }
        if (f.state === 'loose') { f.vy = Math.min(4, f.vy + .08); let n = Math.ceil(Math.abs(f.vy)); const q = Math.sign(f.vy); while (n-- > 0) { if (q > 0 && (hard(f.x, f.y + 1) || at(f.x, f.y + 1) === PLAT)) { f.vy = 0; break; } if (q < 0 && hard(f.x, f.y - 10)) { f.vy = 0; break; } f.y += q; } if (++f.t > 1500 || f.y > h) { home(f); S.events.push({ k: 'back', x: f.x, y: f.y, team: f.team }); continue; } }
        for (const a of S.actors) {
          if (!a.alive || Math.abs(a.x - f.x) > 15 || Math.abs(a.y - f.y) > 24) continue;
          if (a.team !== f.team && a.carry < 0) { f.state = 'held'; f.by = a.i; a.carry = f.team; S.events.push({ k: 'steal', x: a.x, y: a.y, i: a.i, team: f.team }); break; }
          if (a.team === f.team && f.state === 'loose') { home(f); S.events.push({ k: 'back', x: a.x, y: a.y, i: a.i, team: f.team }); break; }
        }
      }
    }
    function home(f) { f.state = 'home'; f.x = f.home[0]; f.y = f.home[1]; f.vy = 0; f.t = 0; f.by = -1; }

    /* ---------------- computer players: a flow field for the way, a ray for the shot */
    function think(a) {
      const b = a.bot, out = { aim: a.aim }, sk = a.skill, g = a.arms[a.cur], d = g.def;
      if (S.t % 12 === a.i % 12) {   // who to fight
        let best = -1, bs = 1e9; for (const e of S.actors) { if (!e.alive || !foe(a, e) || e.shield > 60) continue; const dd = Math.hypot(e.x - a.x, e.y - a.y), see = dd < 460 && !ray(a.x, a.y - 16, e.x, e.y - 13), s = dd + (see ? 0 : 400) + (e.carry >= 0 ? -200 : 0) + (e.i === b.tgt ? -40 : 0); if (s < bs) { bs = s; best = e.i; } }
        if (best !== b.tgt) b.react = 6 + (1 - sk) * 26; b.tgt = best;
      }
      const e = b.tgt >= 0 ? S.actors[b.tgt] : null, ed = e && e.alive ? Math.hypot(e.x - a.x, e.y - a.y) : 1e9, see = e && e.alive && ed < 480 && !ray(a.x, a.y - 16, e.x, e.y - 13);
      // where to go
      let gx = a.x, gy = a.y, near = 0;
      if (e) { gx = e.x; gy = e.y; near = see ? (d.kind === 'saw' ? 10 : 110) : 0; }
      if (ctf) {
        const own = S.flags[a.team], opp = S.flags[1 - a.team];
        if (a.carry >= 0) { gx = own.home[0]; gy = own.home[1]; near = 0; } else if (own.state === 'loose' || own.state === 'held' && b.role) { gx = own.x; gy = own.y; near = 0; }
        else if (b.role === 0 || opp.state === 'loose') { if (opp.state !== 'held') { gx = opp.x; gy = opp.y; near = 0; } } else if (!see) { gx = own.home[0] + Math.sin(S.t / 200 + a.i) * 90; gy = own.home[1]; near = 30; }
      }
      if (a.carry < 0) { const want = a.hp < HPMAX * .45 ? 'milk' : null; let q = null, qd = want ? 700 : 170; for (const i of S.items) { if (want ? i.kind !== want : i.kind === 'milk' && a.hp > HPMAX * .8 || i.kind === 'eggs' && a.nades > 3) continue; const dd = Math.hypot(i.x - a.x, i.y - a.y); if (dd < qd) { qd = dd; q = i; } } if (q) { gx = q.x; gy = q.y; near = 0; } }
      if (b.at < 0 || S.t - b.at > 24 + a.i) { field(gx, gy, b.f); b.at = S.t; }
      // follow the field a few cells ahead
      let cx = clamp((a.x / CELL) | 0, 0, nw - 1), cy = clamp(((a.y - 12) / CELL) | 0, 0, nh - 1), c = cy * nw + cx;
      if (b.f[c] === 65535) { let bv = 65535; for (let j = -2; j <= 2; j++) for (let i = -1; i <= 1; i++) { const x = cx + i, y = cy + j; if (x < 0 || y < 0 || x >= nw || y >= nh) continue; const v = b.f[y * nw + x]; if (v < bv) { bv = v; c = y * nw + x; } } }
      const here = b.f[c]; let rise = 0;
      for (let s = 0; s < 5; s++) { const x = c % nw, y = (c / nw) | 0; let n = c, bv = b.f[c]; if (x > 0 && b.f[c - 1] < bv) { bv = b.f[c - 1]; n = c - 1; } if (x < nw - 1 && b.f[c + 1] < bv) { bv = b.f[c + 1]; n = c + 1; } if (y > 0 && b.f[c - nw] < bv) { bv = b.f[c - nw]; n = c - nw; } if (y < nh - 1 && b.f[c + nw] < bv) { bv = b.f[c + nw]; n = c + nw; } if (n === c) break; if (n === c - nw) rise++; c = n; }
      const wx = (c % nw) * CELL + CELL / 2, wy = ((c / nw) | 0) * CELL + CELL / 2 + 12, dx = wx - a.x, dy = wy - a.y, hold = see && near && ed < near + 60;
      if (--b.strafeT <= 0) { b.strafe = R() < .5 ? -1 : 1; b.strafeT = 24 + R() * 60; }
      let mv = 0;
      if (hold) mv = ed < near * .6 ? -Math.sign(e.x - a.x) : b.strafe; else if (Math.abs(dx) > 3) mv = Math.sign(dx);
      out.l = mv < 0; out.r = mv > 0;
      if (S.t % 40 === 0) { b.stuck = Math.hypot(a.x - b.lx, a.y - b.ly) < 8 && !hold && here > 1 ? b.stuck + 1 : 0; b.lx = a.x; b.ly = a.y; }
      if (!krety) {
        const climb = !hold && (dy < -9 || rise >= 2);
        if (climb && a.ground && a.fuel > 40) out.u = true; if (climb && !a.ground && a.vy > -2.6 && a.fuel > 6) out.jet = true;
        if (a.bump && a.ground) out.u = true; if (a.bump && !a.ground && a.fuel > 6) out.jet = true;
        if (hold && a.ground && R() < .02 + sk * .025) out.u = true; if (hold && !a.ground && a.fuel > 90 && a.vy > .5) out.jet = R() < .7;
        if (dy > 14 && !hold && a.ground) out.d = true;
        if (b.stuck > 0) { out.u = a.ground; out.jet = !a.ground; if (b.stuck > 2) { out.l = b.strafe < 0; out.r = !out.l; } }
      } else {
        let look = Math.atan2(dy, dx || .01); const digAhead = nav[c] === 2 || a.bump;
        if (!see) { out.aim = turn(a.aim, look, .25); if (Math.abs(dx) < 6 && dy > 8) { out.r = a.face > 0; out.l = !out.r; } if (digAhead && dy < -8) { out.r = Math.cos(look) >= 0; out.l = !out.r; } }
        if (dy < -14 && a.ground && !a.prev.u) out.u = true;
        if (dy < -20 && !a.rope && !see && b.ropeT <= 0) { const an = Math.abs(dx) < 10 ? -Math.PI / 2 + (R() - .5) * .7 : look, p = ray(a.x, a.y - 14, a.x + Math.cos(an) * 190, a.y - 14 + Math.sin(an) * 190); if (p && p.d > 20) { out.aim = an; out.rope = true; b.ropeT = 70; } else b.ropeT = 15; }
        if (b.ropeT > 0) b.ropeT--; if (a.rope && (b.ropeT <= 0 || (a.rope.on && dy > -6))) { out.rope = !a.prev.rope; }
        if (b.stuck > 1) { out.u = !a.prev.u; out.aim = -Math.PI / 2 + b.strafe * .9; out.r = b.strafe > 0; out.l = !out.r; }
      }
      // aiming and shooting
      if (e && e.alive && (see || krety && ed < 90)) {
        if (b.react > 0) b.react--;
        const sp = Math.max(1, d.speed || 10), gr = d.grav !== undefined ? d.grav : d.kind === 'bullet' ? (krety ? .02 : GRAV * 2.25) : .11, tt = d.kind === 'saw' ? 0 : Math.min(60, ed / sp), lead = .35 + sk * .6;
        const ty = e.y - 13 + e.vy * tt * lead * .7 - .5 * gr * tt * tt, tx = e.x + e.vx * tt * lead; if (S.t % 10 === 0) b.err = (R() - .5) * (.34 - sk * .28);
        const want = Math.atan2(ty - (a.y - 16), tx - a.x) + b.err; out.aim = turn(a.aim, want, .07 + sk * .16);
        const off = Math.abs(wrap(want - out.aim)), reach = d.kind === 'saw' ? d.reach + 12 : d.kind === 'flame' ? 95 : 480, safe = !(d.blast && ed < d.blast.r * .9 && d.kind !== 'mine');
        if (b.react <= 0 && off < .1 + 10 / Math.max(40, ed) && ed < reach && safe) out.fire = d.auto || d.startup || S.t % (4 + ((1 - sk) * 14 | 0)) < 2;
        if (!krety && a.nades > 0 && a.nadeT === 0 && ed > 90 && ed < 240 && R() < .004 + sk * .006) { out.nade = true; out.aim = Math.atan2(ty - a.y - ed * .16, tx - a.x); }
        if (g.reload > 60 || ed > reach || !safe) { if (S.t % 30 === a.i) out.swap = true; } else if (!krety && a.cur && a.arms[0].ammo > 0 && !a.arms[0].reload && S.t % 30 === a.i) out.swap = true;
      } else if (!krety) { out.aim = turn(a.aim, Math.atan2(clamp(dy, -40, 40) * .4, (mv || a.face) * 60), .12); if (a.cur && S.t % 30 === a.i) out.swap = true; if (!a.cur && g.ammo < d.ammo * .4 && !g.reload) out.reload = true; }
      return out;
    }
    function turn(from, to, max) { const q = wrap(to - from); return wrap(from + clamp(q, -max, max)); }

    /* ---------------- the match */
    function leader() { let b = null; for (const a of S.actors) if (!b || a.kills > b.kills || a.kills === b.kills && a.deaths < b.deaths) b = a; return b; }
    function step(inputs) {
      S.events.length = 0; S.dirty.length = 0; S.t++;
      for (const a of S.actors) {
        if (!a.alive) { if (S.phase === 'play' && --a.respawn <= 0) spawn(a); else if (!a.cpu && inputs[a.i] && !krety) { const q = inputs[a.i]; if (q.swap && !a.prev.swap || q.swapBack && !a.prev.swapBack) { const k = Z.findIndex(z => z.id === (a.next || a.arms[0].def.id)); a.next = Z[(k + (q.swap ? 1 : Z.length - 1)) % Z.length].id; } a.prev = { swap: !!q.swap, swapBack: !!q.swapBack }; } continue; }
        control(a, S.phase !== 'play' ? { aim: a.aim } : a.cpu ? think(a) : inputs[a.i] || {});
      }
      for (let i = 0; i < S.shots.length; i++) stepShot(S.shots[i]); S.shots = S.shots.filter(s => !s.dead);
      stepItems(); if (ctf) stepFlags();
      if (S.phase === 'play') {
        S.timeLeft--; const L = leader();
        if (teams ? Math.max(S.score[0], S.score[1]) >= limit : L.kills >= limit) end(); else if (S.timeLeft <= 0) end();
      }
    }
    function end() { S.phase = 'over'; S.winner = teams ? (S.score[0] === S.score[1] ? -1 : S.score[0] > S.score[1] ? 0 : 1) : leader().i; S.events.push({ k: 'over' }); }
    function results() { return S.actors.map(a => ({ i: a.i, team: a.team, kills: a.kills, deaths: a.deaths, caps: a.caps })); }
    for (const a of S.actors) spawn(a); S.events.length = 0;
    return { S, step, results, map, limit, teams, ctf, krety, HPMAX, FUEL, dig, heap, blast, field, hard, at, ray, spawn, hurt, nav: { nw, nh, cell: CELL, grid: nav } };
  }
  return { create, rng, Z, Z2, K, JAR, AIR, DIRT, ROCK, PLAT, CELL, HH, HW };
});
