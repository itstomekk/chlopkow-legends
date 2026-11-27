/* Pocket Tanks style artillery simulation for "Wojna o miedze".
 *
 * Pure JS, no DOM, no dependencies. Browser: window.ARK_TANKS_ENGINE. Node: module.exports.
 * Rules are modelled from the PUBLIC descriptions of the classic PC game (GameFAQs PC FAQ by REIKANE_6379,
 * blitwise.com): 20 randomly drawn weapon instances drafted alternately (10 each), 10 volleys each,
 * enemy-hit points minus self-hit points, indestructible tanks, four moves per MATCH, 360 degree turret,
 * bitmap terrain with caves/overhangs/burying. No original code, art or sounds are used and NO numeric
 * claim of equivalence with the original physics is made: every constant marked (ESTIMATE) is a guess to be
 * calibrated later.
 *
 * Coordinates: pixels, x right (0..W-1), y DOWN (0..H-1). Angle: degrees in the CLASSIC Pocket Tanks
 * convention (mathematical, counter-clockwise): 0 = straight right, 90 = straight up, 180 = left, 270 = straight down.
 * Direction vector = (cos a, -sin a) in our y-down pixel space. Angles are normalised to 0..359.
 * Tank geometry: (x,y) is the CENTRE of the body. Body = columns x-10..x+10, rows y-6..y+5 (TANK.halfW/halfH);
 * it rests when solid terrain exists in row y+6 within the body's columns (baseHalf = 10), i.e. on the highest ground under it. Hit circle radius TANK.hitR = 11 around
 * (x,y). Turret pivot (x, y-6) (top edge of the body); the muzzle is (x + 21*cos a, y-6 - 21*sin a), 21 px along the angle from the pivot.
 */
(function (root) {
  'use strict';

  const W = 960;
  const H = 400;
  const DT = 1 / 60;
  const TANK = Object.freeze({ halfW: 10, halfH: 6, hitR: 11, baseHalf: 10, pivotDY: -6, muzzle: 21 });

  // ---------- physics constants (ESTIMATE: not measured from the original) ----------
  const PHYS = Object.freeze({
    GRAVITY: 240,            // px/s^2. With SPEED_PER_POWER 5, power 100 at 45deg flies ~1040 px on flat ground.
    SPEED_PER_POWER: 5,      // muzzle speed = power * 5 px/s
    WIND_ACCEL: 6,           // px/s^2 per wind unit (wind option, default 0)
    MOVE_PX: 20,             // maximum distance of one tank move
    CLIMB: 2,                // max px a tank climbs per 1 px of horizontal travel
    DROP: 5,                 // max px a tank may drop per 1 px of travel (cliff edges block a move)
    JUMP_SPEED: 3.2,         // Jump Jets launch speed = power * 3.2 (power 100: ~70 px high, ~400 px long)
    MAX_FLIGHT_TICKS: 60 * 40, // watchdog: a single shot resolves in at most 40 s
    MAX_PROJECTILE_AGE: 60 * 14,
    MAX_PROJECTILES: 160,
    MAX_EFFECTS: 360,
    MAX_MESSAGES: 14,
    OWNER_GRACE_TICKS: 10    // a fresh shell cannot hit its own tank for this many ticks
  });

  const KICK = { N: 30, S: 70, M: 110, L: 160, EX: 260 }; // px/s horizontal launch of a blasted tank (ESTIMATE)

  const PALETTE = ['#e0463c', '#3c8de0'];

  // ---------- weapons ----------
  // points: direct-hit score (blast centre inside the tank hit circle); falls off linearly to 0 at blast radius.
  // blast: scoring radius; crater: terrain removal radius (0 = no terrain damage); kick: classic EK letter.
  const WEAPONS = [
    { id: 'single_shot', name: 'Single Shot', original: 'Single Shot', fidelity: 'described', color: '#f2e6c8',
      family: 'shell', description: 'One shell on a ballistic arc. Small crater, 60 points for a direct hit, strong kick.',
      points: 60, blast: 20, crater: 20, kick: 'M' },
    { id: 'big_shot', name: 'Big Shot', original: 'Big Shot', fidelity: 'described', color: '#ffb347',
      family: 'shell', description: 'One shell with a much larger explosion and crater, only 30 points for a direct hit.',
      points: 30, blast: 36, crater: 36, kick: 'S' },
    { id: 'shot3', name: '3 Shot', original: '3 Shot', fidelity: 'described', color: '#d9e86a',
      family: 'multishell', description: 'Three shells leave the barrel together in a narrow fan, 20 points each.',
      points: 20, blast: 20, crater: 20, kick: 'N', spreads: [-4, 0, 4] },
    { id: 'shot5', name: '5 Shot', original: '5 Shot', fidelity: 'described', color: '#9be86a',
      family: 'multishell', description: 'Five shells in a wider fan, 20 points each. Covers more ground, one tank rarely eats them all.',
      points: 20, blast: 20, crater: 20, kick: 'N', spreads: [-8, -4, 0, 4, 8] },
    { id: 'tracer', name: 'Tracer', original: 'Tracer', fidelity: 'described', color: '#f5f5f5',
      family: 'shell', description: 'A calibration round: tiny crater, no points, and a marker that stays on screen for a few seconds.',
      points: 0, blast: 8, crater: 6, kick: null, marker: true },
    { id: 'dirtball', name: 'Dirtball', original: 'Dirtball', fidelity: 'described', color: '#b07a4a',
      family: 'shell', description: 'Lands as a heap of dirt. No damage. It can raise a hill, plug a crater or bury a tank.',
      points: 0, blast: 0, crater: 0, kick: null, dirt: 30 },
    { id: 'mountain_mover', name: 'Mountain Mover', original: 'Mountain Mover', fidelity: 'described', color: '#7a6a5a',
      family: 'shell', description: 'Removes a very large circle of terrain. No damage, but it can dig out a buried tank or flatten a bunker.',
      points: 0, blast: 0, crater: 70, kick: null },
    { id: 'magic_wall', name: 'Magic Wall', original: 'Magic Wall', fidelity: 'described', color: '#c27bff',
      family: 'shell', description: 'Raises a thin, tall wall of dirt where it lands. No damage. Blocks shots until someone blows it up.',
      points: 0, blast: 0, crater: 0, kick: null, wall: { w: 4, h: 90 } },
    { id: 'cruiser', name: 'Cruiser', original: 'Cruiser', fidelity: 'described', color: '#ff6b6b',
      family: 'roller', description: 'On landing it rolls on in the direction it was fired, climbs hills and bursts on contact. 20 points.',
      points: 20, blast: 22, crater: 20, kick: 'S', roll: { speed: 90, climb: 3, mode: 'cruise', ttl: 5 } },
    { id: 'mega_cruiser', name: 'Mega Cruiser', original: 'Mega Cruiser', fidelity: 'described', color: '#ff3b3b',
      family: 'roller', description: 'A heavier Cruiser: bigger blast, 30 points.',
      points: 30, blast: 28, crater: 26, kick: 'S', roll: { speed: 80, climb: 3, mode: 'cruise', ttl: 5 } },
    { id: 'roller', name: 'Roller', original: 'Roller', fidelity: 'described', color: '#6bd0ff',
      family: 'roller', description: 'Rolls downhill only and stops where the ground rises. Lose speed on flats and slopes up. 30 points.',
      points: 30, blast: 24, crater: 22, kick: 'S', roll: { speed: 60, climb: 1, mode: 'downhill', ttl: 6 } },
    { id: 'heavy_roller', name: 'Heavy Roller', original: 'Heavy Roller', fidelity: 'described', color: '#3b9dff',
      family: 'roller', description: 'A Roller with a bigger blast and 40 points.',
      points: 40, blast: 30, crater: 28, kick: 'M', roll: { speed: 55, climb: 1, mode: 'downhill', ttl: 6 } },
    { id: 'napalm', name: 'Napalm', original: 'Napalm', fidelity: 'described', color: '#ff8a1f',
      family: 'shell', description: 'Bursts into liquid fire that falls, pools downhill along the surface and burns anything it touches for a few seconds.',
      points: 0, blast: 0, crater: 10, kick: null, flames: 26 },
    { id: 'skipper', name: 'Skipper', original: 'Skimmer/Skipper', fidelity: 'approximate', color: '#4fe0c0',
      family: 'shell', description: 'Ricochets off the ground up to three times, then detonates for 25 points. Skips over low ridges.',
      points: 25, blast: 20, crater: 16, kick: 'S', skips: 3 },
    { id: 'heatseeker', name: 'Heatseeker', original: 'Heatseeker', fidelity: 'described', color: '#ff5fa2',
      family: 'shell', description: 'Flies like a shell until it gets near the enemy tank, then steers onto it. Terrain still stops it. 40 points.',
      points: 40, blast: 24, crater: 22, kick: 'S', seek: { range: 140, turn: 2.6 } },
    { id: 'jackhammer', name: 'Jackhammer', original: 'Jackhammer', fidelity: 'described', color: '#b0b0b8',
      family: 'shell', description: 'Drills into the ground with five consecutive blasts of 10 points each.',
      points: 10, blast: 14, crater: 13, kick: 'N', drill: { n: 5, step: 11, delay: 6 } },
    { id: 'chain_reaction', name: 'Chain Reaction', original: 'Chain Reaction', fidelity: 'approximate', color: '#ffe14a',
      family: 'shell', description: 'Each blast sets off two more nearby, three generations deep: fifteen explosions of 12 points around the impact.',
      points: 12, blast: 22, crater: 18, kick: 'N', chain: { kids: 2, gens: 3, min: 28, max: 46, delay: 8 } },
    { id: 'laser', name: 'Laser', original: 'Laser', fidelity: 'approximate', color: '#ff2b2b',
      family: 'beam', description: 'An instant straight beam along the barrel. Ignores gravity and power, stops at the first terrain or tank, 20 points.',
      points: 20, blast: 8, crater: 8, kick: 'N' },
    { id: 'jump_jets', name: 'Jump Jets', original: 'Jump Jets', fidelity: 'described', color: '#8affb0',
      family: 'jump', description: 'Your own tank leaps along the barrel direction. Power sets the height. No damage; use it to cross a mountain.',
      points: 0, blast: 0, crater: 0, kick: null },
    { id: 'fission_bomb', name: 'Fission Bomb', original: 'Fission Bomb', fidelity: 'approximate', color: '#d6ff5a',
      family: 'splitter', description: 'At the top of its arc the shell splits into three bombs of 20 points each that fall apart.',
      points: 20, blast: 18, crater: 16, kick: 'N', split: { n: 3, dv: 55 } },
    { id: 'carpet_bomb', name: 'Carpet Bomb', original: 'Carpet Bomb', fidelity: 'approximate', color: '#c4c47a',
      family: 'splitter', description: 'At the top of its arc it drops a blanket of seven bombs, 10 points each.',
      points: 10, blast: 16, crater: 14, kick: 'N', split: { n: 7, dv: 38 } },
    { id: 'mud_pie', name: 'Mud Pie', original: 'Mud Pie', fidelity: 'approximate', color: '#8a5a32',
      family: 'shell', description: 'Where it lands it throws up a spray of dirtballs. No damage, but plenty of dirt for burying someone.',
      points: 0, blast: 0, crater: 0, kick: null, mud: { n: 8, dirt: 15 } },
    { id: 'buckshot', name: 'Buckshot', original: 'Buckshot', fidelity: 'approximate', color: '#d0d0d0',
      family: 'scatter', description: 'Fourteen pellets in a random cone that widens with distance, 5 points each.',
      points: 5, blast: 7, crater: 6, kick: null, pellets: 14 },
    { id: 'bazooka', name: 'Bazooka', original: 'Bazooka', fidelity: 'approximate', color: '#ff4d2e',
      family: 'straight', description: 'A rocket that flies dead straight with no arc and a very big blast. 150 points on a direct hit, huge kick.',
      points: 150, blast: 52, crater: 50, kick: 'EX' },
    { id: 'flash_blast', name: 'Flash Blast', original: 'Flash Blast', fidelity: 'described', color: '#ffffff',
      family: 'shell', description: 'Large explosion that leaves the terrain untouched. 40 points for a direct hit, still shoves the tank.',
      points: 40, blast: 44, crater: 0, kick: 'M', flash: true },
    { id: 'flying_digger', name: 'Flying Digger', original: 'Flying Digger', fidelity: 'approximate', color: '#c8a05a',
      family: 'shell', description: 'Tunnels a narrow shaft along its flight direction on impact. 10 points for a direct hit.',
      points: 10, blast: 10, crater: 7, kick: null, tunnel: { n: 12, step: 6, delay: 2 } },
    { id: 'earth_mover', name: 'Earth Mover', original: 'Earth Mover', fidelity: 'approximate', color: '#6b5a48',
      family: 'shell', description: 'The biggest crater in the game, a hole large enough to remove a good part of the map. No damage.',
      points: 0, blast: 0, crater: 115, kick: null },
    { id: 'meteor_shower', name: 'Meteor Shower', original: 'Meteor Shower', fidelity: 'approximate', color: '#ff9a3c',
      family: 'shell', description: 'Where the shell lands, ten meteors fall from the sky one after another, 8 points each.',
      points: 8, blast: 14, crater: 12, kick: null, meteors: 10 }
  ];
  WEAPONS.forEach((w) => Object.freeze(w));
  Object.freeze(WEAPONS);
  const WEAPON_BY_ID = Object.create(null);
  WEAPONS.forEach((w) => { WEAPON_BY_ID[w.id] = w; });

  // ---------- small utilities ----------
  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
  const rad = (deg) => (deg * Math.PI) / 180;

  function hashSeed(seed) {
    if (typeof seed === 'string') {
      let h = 2166136261;
      for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
      return h >>> 0;
    }
    if (isNum(seed)) return (Math.floor(Math.abs(seed)) >>> 0) || 1;
    return 1;
  }
  function makeRng(state) {
    const r = {
      state: state >>> 0,
      next() { // mulberry32
        r.state = (r.state + 0x6d2b79f5) >>> 0;
        let t = r.state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      },
      range(a, b) { return a + (b - a) * r.next(); },
      int(n) { return Math.floor(r.next() * n); }
    };
    return r;
  }

  // ---------- terrain generation ----------
  function generateTerrain(kind, rng) {
    const data = new Uint8Array(W * H);
    const phases = [rng.range(0, 6.28), rng.range(0, 6.28), rng.range(0, 6.28), rng.range(0, 6.28)];
    const heights = new Array(W);
    let mode = kind;
    if (mode === 'random') mode = ['mountain', 'valley', 'flat', 'hills', 'hills'][rng.int(5)];
    const amp1 = rng.range(5, 12);
    const hillsAmp = [rng.range(30, 70), rng.range(15, 40), rng.range(6, 16)];
    for (let x = 0; x < W; x++) {
      const u = (x - W / 2) / 230;
      const bump = Math.exp(-u * u);
      const ripple = amp1 * Math.sin(x * 0.021 + phases[0]) + amp1 * 0.6 * Math.sin(x * 0.047 + phases[1]);
      let h;
      if (mode === 'mountain') h = 300 - 130 * bump + ripple;
      else if (mode === 'valley') h = 205 + 120 * bump + ripple;
      else if (mode === 'flat') h = 280 + 1.5 * Math.sin(x * 0.05 + phases[2]);
      else h = 260 + hillsAmp[0] * Math.sin(x * 0.0065 + phases[0]) + hillsAmp[1] * Math.sin(x * 0.015 + phases[1])
        + hillsAmp[2] * Math.sin(x * 0.037 + phases[2]);
      heights[x] = clamp(Math.round(h), 130, 360);
    }
    for (let x = 0; x < W; x++) for (let y = heights[x]; y < H; y++) data[y * W + x] = 1;
    return data;
  }

  // ---------- match ----------
  function createMatch(options) {
    const opt = options && typeof options === 'object' ? options : {};
    const seed = hashSeed(opt.seed);
    const terrainKind = ['mountain', 'valley', 'flat', 'random'].includes(opt.terrain) ? opt.terrain : 'mountain';
    const practiceMode = opt.practice === true;
    const wind = isNum(opt.wind) ? clamp(opt.wind, -20, 20) : 0;
    const rng = makeRng(seed);
    const cpuRng = makeRng(seed ^ 0x9e3779b9);

    const terrain = { data: generateTerrain(terrainKind, rng), revision: 0 };
    const nameOf = (i) => (opt.names && typeof opt.names[i] === 'string' && opt.names[i].trim()
      ? opt.names[i].trim().slice(0, 24) : 'Player ' + (i + 1));

    const m = {
      seed, wind, practice: practiceMode, terrainKind,
      phase: 'draft', turn: 0, volley: 1, shotsTaken: 0, winner: null,
      pool: [], poolTaken: [],
      tanks: [],
      terrain,
      projectiles: [], effects: [], messages: [],
      lastShot: null
    };

    // draw the shared weapon shop: 20 random instances, duplicates allowed
    for (let i = 0; i < 20; i++) { m.pool.push(WEAPONS[rng.int(WEAPONS.length)].id); m.poolTaken.push(false); }

    // ---------- terrain access ----------
    const data = terrain.data;
    function solidAt(x, y) {
      if (y >= H) return true;               // the bottom of the map is a floor
      if (x < 0 || x >= W || y < 0) return false;
      return data[y * W + x] !== 0;
    }
    /** Resting centre-y for a tank at column x, standing on the highest ground under its whole body width. */
    function restY(x) {
      let top = H;
      for (let dx = -TANK.halfW; dx <= TANK.halfW; dx++) {
        const cx = clamp(x + dx, 0, W - 1);
        let y = 0;
        while (y < H && data[y * W + cx] === 0) y++;
        if (y < top) top = y;
      }
      return top - TANK.halfH;
    }

    // ---------- tank geometry ----------
    /** True when the 21x12 tank body at centre (x,y) touches no solid cell. */
    function bodyFree(x, y) {
      if (y + TANK.halfH > H) return false;
      for (let yy = y - TANK.halfH; yy < y + TANK.halfH; yy++) {
        if (yy < 0) continue;
        for (let xx = x - TANK.halfW; xx <= x + TANK.halfW; xx++) if (solidAt(xx, yy)) return false;
      }
      return true;
    }
    /** True when solid ground (or the floor) touches the base row under the tank. */
    function supportedAt(x, y) {
      const row = y + TANK.halfH;
      if (row >= H) return true;
      for (let dx = -TANK.baseHalf; dx <= TANK.baseHalf; dx++) if (solidAt(x + dx, row)) return true;
      return false;
    }
    function tankBlocked(self, x, y) {
      for (const o of m.tanks) {
        if (o === self) continue;
        if (Math.abs(o.x - x) < 2 * TANK.halfW && Math.abs(o.y - y) < 2 * TANK.halfH) return true;
      }
      return false;
    }

    // ---------- simulation contexts ----------
    // A context owns the projectiles/effects/timers of one simulation. `live` is the real match; CPU shot
    // search builds throw-away "dry" contexts that run the SAME projectile code but never touch terrain,
    // tanks, scores or the match RNG (they only accumulate the predicted net score for the shooter).
    function makeCtx(dry, rngObj, owner) {
      return {
        dry, rng: rngObj, owner: owner || 0, net: 0, tick: 0, nextId: 1, flightTicks: 0,
        projectiles: dry ? [] : m.projectiles, effects: dry ? [] : m.effects, timers: []
      };
    }
    const live = makeCtx(false, rng, 0);
    let stepAcc = 0;

    function addEffect(ctx, e) {
      if (ctx.dry && e.type !== 'fire') return null;
      e.age = 0;
      e.blocking = !!e.blocking;
      const list = ctx.effects;
      if (list.length >= PHYS.MAX_EFFECTS) {
        const i = list.findIndex((x) => !x.blocking);
        if (i < 0) return null;
        list.splice(i, 1);
      }
      list.push(e);
      return e;
    }
    function addMessage(ctx, x, y, text, color) {
      if (ctx.dry) return;
      m.messages.push({ x, y, text, color, age: 0, life: 1.4 });
      while (m.messages.length > PHYS.MAX_MESSAGES) m.messages.shift();
    }
    function addTimer(ctx, delayTicks, type, data) {
      data.type = type;
      data.at = ctx.tick + Math.max(1, delayTicks);
      ctx.timers.push(data);
    }

    // ---------- terrain editing (live only) ----------
    function carve(cx, cy, r) {
      const r2 = (r + 0.5) * (r + 0.5);
      const y0 = Math.max(0, Math.floor(cy - r)), y1 = Math.min(H - 1, Math.ceil(cy + r));
      const x0 = Math.max(0, Math.floor(cx - r)), x1 = Math.min(W - 1, Math.ceil(cx + r));
      let n = 0;
      for (let y = y0; y <= y1; y++) {
        const dy = y - cy;
        for (let x = x0; x <= x1; x++) {
          const dx = x - cx;
          if (dx * dx + dy * dy <= r2 && data[y * W + x] !== 0) { data[y * W + x] = 0; n++; }
        }
      }
      if (n) terrain.revision++;
      return n;
    }
    /** Dirt: the air cells of a disc become dirt, then every column's dirt falls onto whatever is below it.
     *  Overhangs and caves outside the disc are untouched; tanks are not solid so dirt may bury them. */
    function addDirt(cx, cy, r) {
      let n = 0;
      for (let x = Math.max(0, Math.round(cx - r)); x <= Math.min(W - 1, Math.round(cx + r)); x++) {
        const dx = x - cx;
        const span = Math.floor(Math.sqrt(Math.max(0, (r + 0.5) * (r + 0.5) - dx * dx)));
        const y0 = Math.max(0, Math.round(cy) - span), y1 = Math.min(H - 1, Math.round(cy) + span);
        let y = y1;
        while (y >= y0) {
          if (data[y * W + x] !== 0) { y--; continue; }
          let top = y;
          while (top - 1 >= y0 && data[(top - 1) * W + x] === 0) top--;
          const len = y - top + 1;
          let s = y + 1;
          while (s < H && data[s * W + x] === 0) s++;
          for (let k = 1; k <= len && s - k >= 0; k++) { data[(s - k) * W + x] = 1; n++; }
          y = top - 1;
        }
      }
      if (n) terrain.revision++;
      return n;
    }

    // ---------- scoring ----------
    function award(ctx, owner, victim, pts, tx, ty) {
      const self = owner === victim;
      const delta = self ? -pts : pts;
      if (ctx.dry) { ctx.net += delta; return; }
      m.tanks[owner].score += delta;
      addMessage(ctx, tx, ty - 18, (delta > 0 ? '+' : '-') + pts, self ? '#ff5555' : m.tanks[owner].color);
    }
    function kickTank(t, bx, frac, level) {
      if (!KICK[level] || t.air || !bodyFree(t.x, t.y)) return;
      const v = KICK[level] * (0.35 + 0.65 * frac);
      const dir = t.x >= bx ? 1 : -1;
      t.air = { vx: dir * v, vy: -v * 0.6, ax: 0, ay: 0, age: 0 };
    }
    /** One explosion. spec: {x,y,r(scoring radius),crater,pts,kick,owner,color,flash}. */
    function blast(ctx, s) {
      if (!ctx.dry) {
        if (s.crater > 0) carve(Math.round(s.x), Math.round(s.y), s.crater);
        addEffect(ctx, { type: s.flash ? 'flash' : 'explosion', x: s.x, y: s.y, r: Math.max(s.r || 0, s.crater || 0, 6),
          life: s.flash ? 0.6 : 0.45, color: s.color });
        if (s.crater > 0) addEffect(ctx, { type: 'dirt', x: s.x, y: s.y, r: s.crater, life: 0.6, color: '#8a6a44' });
      }
      if (!(s.r > 0 && s.pts > 0)) return;
      for (const t of m.tanks) {
        const d = Math.hypot(t.x - s.x, t.y - s.y);
        if (d > s.r + TANK.hitR) continue;
        const frac = d <= TANK.hitR ? 1 : 1 - (d - TANK.hitR) / s.r;
        const pts = Math.max(1, Math.round(s.pts * frac));
        award(ctx, s.owner, t.index, pts, t.x, t.y);
        if (!ctx.dry && s.kick) kickTank(t, s.x, frac, s.kick);
      }
    }
    function specOf(w) { return { r: w.blast, crater: w.crater, pts: w.points, kick: w.kick, flash: !!w.flash, dirt: w.dirt || 0 }; }

    // ---------- projectiles ----------
    const IMPACT = Object.create(null);    // behaviour on contact, by name
    const LAUNCH = Object.create(null);    // launchers by weapon family
    const IMPACT_OF = Object.create(null); // weapon id -> impact behaviour name

    function spawn(ctx, p) {
      if (ctx.projectiles.length >= PHYS.MAX_PROJECTILES) return null;
      p.id = ctx.nextId++;
      p.age = p.age || 0;
      p.mode = p.mode || 'air';
      p.vx = p.vx || 0; p.vy = p.vy || 0;
      ctx.projectiles.push(p);
      return p;
    }
    function muzzle(t, angle) {
      const a = rad(angle);
      const dx = Math.cos(a), dy = -Math.sin(a);
      return { x: t.x + dx * TANK.muzzle, y: t.y + TANK.pivotDY + dy * TANK.muzzle, dx, dy };
    }
    function shellOf(ctx, w, t, x, y, vx, vy, extra) {
      return spawn(ctx, Object.assign({
        weapon: w.id, owner: t.index, x, y, vx, vy, color: w.color,
        impact: IMPACT_OF[w.id] || 'blast', spec: specOf(w),
        skipsLeft: w.skips || 0, seek: w.seek || null
      }, extra || {}));
    }
    LAUNCH.shell = function (ctx, t, w, angle, power) {
      const mz = muzzle(t, angle);
      const sp = power * PHYS.SPEED_PER_POWER;
      shellOf(ctx, w, t, mz.x, mz.y, mz.dx * sp, mz.dy * sp);
    };

    function tankAt(p, x, y) {
      for (const t of m.tanks) {
        if (t.index === p.owner && p.age <= PHYS.OWNER_GRACE_TICKS) continue;
        if ((t.x - x) * (t.x - x) + (t.y - y) * (t.y - y) <= TANK.hitR * TANK.hitR) return t;
      }
      return null;
    }
    function impact(ctx, p, tankHit) {
      p.keepAlive = false;
      (IMPACT[p.impact] || IMPACT.blast)(ctx, p, tankHit);
      if (!p.keepAlive) p.dead = true;
    }
    function detonate(ctx, p) { IMPACT.blast(ctx, p); p.dead = true; }
    IMPACT.blast = function (ctx, p) {
      blast(ctx, Object.assign({ x: p.x, y: p.y, owner: p.owner, color: p.color }, p.spec));
    };

    function stepProjectile(ctx, p) {
      p.age++;
      if (p.age > PHYS.MAX_PROJECTILE_AGE) { p.dead = true; return; }
      if (p.mode === 'roll') { stepRoll(ctx, p); return; }
      if (p.seek) seekSteer(p);
      if (!p.noGravity && !p.homing) p.vy += PHYS.GRAVITY * DT;
      if (!p.noWind && wind) p.vx += wind * PHYS.WIND_ACCEL * DT;
      if (p.split && p.age >= 12 && p.vy >= 0) { doSplit(ctx, p); return; }
      const dx = p.vx * DT, dy = p.vy * DT;
      const n = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 1.5));
      const sx = dx / n, sy = dy / n;
      for (let i = 0; i < n; i++) {
        const nx = p.x + sx, ny = p.y + sy;
        if (nx < -30 || nx > W + 30) { p.dead = true; return; }
        const hit = tankAt(p, nx, ny);
        if (hit) { p.x = nx; p.y = ny; impact(ctx, p, hit); return; }
        if (solidAt(Math.round(nx), Math.round(ny))) {
          if (p.skipsLeft > 0 && skipBounce(ctx, p)) return;
          impact(ctx, p, null);
          return;
        }
        p.x = nx; p.y = ny;
      }
    }
    function updateProjectiles(ctx) {
      const list = ctx.projectiles;
      const n = list.length;
      for (let i = 0; i < n; i++) if (!list[i].dead) stepProjectile(ctx, list[i]);
      let j = 0;
      for (let i = 0; i < list.length; i++) if (!list[i].dead) list[j++] = list[i];
      list.length = j;
    }

    // ---------- timers ----------
    const TIMER = Object.create(null);
    function processTimers(ctx) {
      for (let guard = 0; guard < 8 && ctx.timers.length; guard++) {
        const due = ctx.timers.filter((t) => t.at <= ctx.tick);
        if (!due.length) break;
        ctx.timers = ctx.timers.filter((t) => t.at > ctx.tick);
        for (const t of due) TIMER[t.type](ctx, t);
      }
    }

    // ---------- effects ----------
    const EFFECT_STEP = Object.create(null); // physical effects (fire) register a stepper by type
    function updateEffects(ctx) {
      const list = ctx.effects;
      for (let i = 0; i < list.length; i++) {
        const e = list[i];
        e.age += DT;
        if (EFFECT_STEP[e.type]) EFFECT_STEP[e.type](ctx, e);
      }
      if (ctx.tick > 0 && ctx.tick % 30 === 0) burnTanks(ctx);
      let j = 0;
      for (let i = 0; i < list.length; i++) if (list[i].age < list[i].life && !list[i].dead) list[j++] = list[i];
      list.length = j;
    }

    // ---------- tanks: kicked/jumping flight and falling ----------
    function stepTankAir(t) {
      const a = t.air;
      a.age++;
      a.vy += PHYS.GRAVITY * DT;
      a.ax += a.vx * DT;
      a.ay += a.vy * DT;
      while (Math.abs(a.ax) >= 1) {
        const s = a.ax > 0 ? 1 : -1;
        a.ax -= s;
        const nx = t.x + s;
        if (nx < TANK.halfW || nx > W - 1 - TANK.halfW || tankBlocked(t, nx, t.y)) { a.vx = 0; a.ax = 0; break; }
        if (bodyFree(nx, t.y)) t.x = nx;
        else if (bodyFree(nx, t.y - 1)) { t.x = nx; t.y--; }
        else { a.vx = 0; a.ax = 0; break; }
      }
      while (Math.abs(a.ay) >= 1) {
        const s = a.ay > 0 ? 1 : -1;
        a.ay -= s;
        if (s > 0) {
          if (supportedAt(t.x, t.y) || !bodyFree(t.x, t.y + 1)) { t.air = null; return; }
          t.y++;
        } else if (bodyFree(t.x, t.y - 1)) t.y--;
        else { a.vy = 0; a.ay = 0; break; }
      }
      if (a.age > 60 * 8) t.air = null;
    }
    function stepTankFall(t) {
      if (supportedAt(t.x, t.y)) { t.fallV = 0; t.fallAcc = 0; return; }
      t.fallV = (t.fallV || 0) + PHYS.GRAVITY * DT;
      t.fallAcc = (t.fallAcc || 0) + t.fallV * DT;
      while (t.fallAcc >= 1) {
        t.fallAcc -= 1;
        if (supportedAt(t.x, t.y)) { t.fallV = 0; t.fallAcc = 0; return; }
        t.y++;
      }
    }
    function tickTanks() {
      for (const t of m.tanks) {
        if (t.air) stepTankAir(t);
        else stepTankFall(t);
      }
    }
    function snapDown(t) { t.air = null; let g = 0; while (!supportedAt(t.x, t.y) && g++ < H) t.y++; t.fallV = 0; t.fallAcc = 0; }

    // ---------- shot lifecycle ----------
    function shotSettled() {
      return live.projectiles.length === 0 && live.timers.length === 0 && !m.effects.some((e) => e.blocking)
        && m.tanks.every((t) => !t.air && supportedAt(t.x, t.y));
    }
    function finishShot(forced) {
      if (forced) {
        live.projectiles.length = 0;
        live.timers.length = 0;
        for (let i = m.effects.length - 1; i >= 0; i--) if (m.effects[i].blocking) m.effects.splice(i, 1);
        for (const t of m.tanks) snapDown(t);
      }
      if (!practiceMode && m.shotsTaken >= 20) {
        m.phase = 'done';
        const a = m.tanks[0].score, b = m.tanks[1].score;
        m.winner = a === b ? null : a > b ? 0 : 1;
        m.volley = 10;
        return;
      }
      if (!practiceMode || opt.practiceAlternate === true) m.turn = 1 - m.turn;
      m.volley = practiceMode ? 1 : Math.min(10, Math.floor(m.shotsTaken / 2) + 1);
      m.phase = 'aim';
    }
    function tick() {
      live.tick++;
      if (m.phase === 'flight') {
        live.flightTicks++;
        processTimers(live);
        updateProjectiles(live);
        tickTanks();
      }
      updateEffects(live);
      for (const g of m.messages) g.age += DT;
      if (m.messages.length) {
        let j = 0;
        for (let i = 0; i < m.messages.length; i++) if (m.messages[i].age < m.messages[i].life) m.messages[j++] = m.messages[i];
        m.messages.length = j;
      }
      if (m.phase === 'flight') {
        if (live.flightTicks >= PHYS.MAX_FLIGHT_TICKS) finishShot(true);
        else if (shotSettled()) finishShot(false);
      }
    }

    // ---------- terrain-shaping impacts ----------
    IMPACT_OF.dirtball = 'dirt';
    IMPACT_OF.mountain_mover = 'mover';
    IMPACT_OF.earth_mover = 'mover';
    IMPACT_OF.magic_wall = 'wall';
    IMPACT_OF.tracer = 'tracer';
    IMPACT.dirt = function (ctx, p) {
      if (ctx.dry) return;
      addDirt(p.x, p.y, p.spec.dirt);
      addEffect(ctx, { type: 'dirt', x: p.x, y: p.y, r: p.spec.dirt, life: 0.7, color: '#a07848' });
    };
    IMPACT.mover = function (ctx, p) {
      blast(ctx, { x: p.x, y: p.y, r: 0, pts: 0, crater: p.spec.crater, owner: p.owner, color: p.color });
    };
    IMPACT.wall = function (ctx, p) {
      if (ctx.dry) return;
      const wd = WEAPON_BY_ID.magic_wall.wall;
      const cx = Math.round(p.x);
      let s = Math.max(0, Math.round(p.y));
      while (s < H && !solidAt(cx, s)) s++;
      const base = Math.min(H - 1, s - 1);
      let n = 0;
      for (let x = cx - Math.floor(wd.w / 2); x < cx - Math.floor(wd.w / 2) + wd.w; x++) {
        if (x < 0 || x >= W) continue;
        for (let y = Math.max(0, base - wd.h + 1); y <= base; y++) if (data[y * W + x] === 0) { data[y * W + x] = 1; n++; }
      }
      if (n) terrain.revision++;
      addEffect(ctx, { type: 'dirt', x: cx, y: base - wd.h / 2, r: 14, life: 0.7, color: p.color });
    };
    IMPACT.tracer = function (ctx, p) {
      IMPACT.blast(ctx, p);
      addEffect(ctx, { type: 'marker', x: p.x, y: p.y, r: 14, life: 3.5, color: '#ffffff' });
    };

    // ---------- launchers by family ----------
    LAUNCH.multishell = function (ctx, t, w, angle, power) {
      for (const sp of w.spreads) LAUNCH.shell(ctx, t, w, angle - sp, power);
    };
    LAUNCH.scatter = function (ctx, t, w, angle, power) {
      for (let i = 0; i < w.pellets; i++) {
        const a = angle - ctx.rng.range(-6, 6);
        const mz = muzzle(t, a);
        const sp = power * PHYS.SPEED_PER_POWER * ctx.rng.range(0.92, 1.08);
        shellOf(ctx, w, t, mz.x, mz.y, mz.dx * sp, mz.dy * sp);
      }
    };
    LAUNCH.straight = function (ctx, t, w, angle, power) {
      const mz = muzzle(t, angle);
      const sp = Math.max(150, power * PHYS.SPEED_PER_POWER); // a rocket: power only changes speed, never the arc
      shellOf(ctx, w, t, mz.x, mz.y, mz.dx * sp, mz.dy * sp, { noGravity: true, noWind: true });
    };
    LAUNCH.splitter = function (ctx, t, w, angle, power) {
      const mz = muzzle(t, angle);
      const sp = power * PHYS.SPEED_PER_POWER;
      shellOf(ctx, w, t, mz.x, mz.y, mz.dx * sp, mz.dy * sp, { split: w.split });
    };
    function doSplit(ctx, p) {
      const w = WEAPON_BY_ID[p.weapon];
      const n = p.split.n;
      addEffect(ctx, { type: 'burst', x: p.x, y: p.y, r: 12, life: 0.25, color: p.color });
      for (let i = 0; i < n; i++) {
        const off = (i - (n - 1) / 2) * p.split.dv;
        spawn(ctx, { weapon: w.id, owner: p.owner, x: p.x, y: p.y, vx: p.vx + off, vy: p.vy, color: p.color,
          impact: 'blast', spec: p.spec, frag: true });
      }
      p.dead = true;
    }
    LAUNCH.beam = function (ctx, t, w, angle) {
      const mz = muzzle(t, angle);
      let x = mz.x, y = mz.y, endX = x, endY = y, hit = false;
      for (let i = 0; i < 1400; i++) {
        const nx = x + mz.dx, ny = y + mz.dy;
        if (nx < -10 || nx > W + 10 || ny < -600) { endX = x; endY = y; break; }
        let tankHit = false;
        for (const o of m.tanks) {
          if (o.index === t.index && i < 22) continue;
          if ((o.x - nx) * (o.x - nx) + (o.y - ny) * (o.y - ny) <= TANK.hitR * TANK.hitR) { tankHit = true; break; }
        }
        if (tankHit) { endX = nx; endY = ny; hit = true; break; }
        if (solidAt(Math.round(nx), Math.round(ny))) { endX = x; endY = y; hit = true; break; }
        x = nx; y = ny; endX = x; endY = y;
      }
      addEffect(ctx, { type: 'laser', x: mz.x, y: mz.y, x2: endX, y2: endY, r: 2, life: 0.35, color: w.color });
      if (hit) blast(ctx, Object.assign({ x: endX, y: endY, owner: t.index, color: w.color }, specOf(w)));
    };
    LAUNCH.jump = function (ctx, t, w, angle, power) {
      if (ctx.dry || t.air || !bodyFree(t.x, t.y)) return;
      const mz = muzzle(t, angle);
      const v = power * PHYS.JUMP_SPEED;
      t.air = { vx: mz.dx * v, vy: Math.min(mz.dy * v, -60), ax: 0, ay: 0, age: 0 };
      addEffect(ctx, { type: 'burst', x: t.x, y: t.y + TANK.halfH, r: 14, life: 0.3, color: w.color });
    };

    // ---------- rolling weapons ----------
    WEAPONS.forEach((w) => { if (w.family === 'roller') IMPACT_OF[w.id] = 'roll'; });
    LAUNCH.roller = function (ctx, t, w, angle, power) {
      const mz = muzzle(t, angle);
      const sp = power * PHYS.SPEED_PER_POWER;
      const other = m.tanks[1 - t.index];
      const fireDir = Math.abs(mz.dx) > 1e-6 ? (mz.dx > 0 ? 1 : -1) : (other.x >= t.x ? 1 : -1);
      shellOf(ctx, w, t, mz.x, mz.y, mz.dx * sp, mz.dy * sp, { roll: w.roll, fireDir, rollTicks: 0 });
    };
    function surfaceY(x, y0) {
      let y = Math.max(0, Math.round(y0) - 10);
      while (y < H && !solidAt(x, y)) y++;
      return y;
    }
    IMPACT.roll = function (ctx, p, tankHit) {
      if (tankHit) { IMPACT.blast(ctx, p); return; }
      const roll = p.roll;
      let dir = p.fireDir;
      if (roll.mode === 'downhill') {
        const x = Math.round(p.x);
        const l = surfaceY(x - 5, p.y), r = surfaceY(x + 5, p.y);
        if (l > r) dir = -1; else if (r > l) dir = 1;
      }
      p.mode = 'roll';
      p.dir = dir;
      if (!(p.speed > 0)) p.speed = roll.speed;
      p.rollAcc = 0;
      p.x = Math.round(p.x);
      p.y = Math.round(p.y);
      let g = 0;
      while (!solidAt(p.x, p.y + 1) && g++ < 8) p.y++;
      p.keepAlive = true; // keep the projectile: it now rolls instead of bursting
    };
    function rollStep(p) {
      const roll = p.roll;
      const nx = p.x + p.dir;
      if (nx < 0 || nx >= W) return 'dead';
      let ny = p.y;
      if (solidAt(nx, ny)) {
        let k = 1;
        while (k <= roll.climb && solidAt(nx, ny - k)) k++;
        if (k > roll.climb) return 'blocked';
        ny -= k;
      } else {
        let k = 0;
        while (k < 7 && !solidAt(nx, ny + k + 1)) k++;
        if (k >= 7) { p.x = nx; return 'fall'; }
        ny += k;
      }
      const dy = ny - p.y;
      if (roll.mode === 'downhill') {
        if (dy > 0) p.speed += 7 * dy;
        else if (dy < 0) p.speed -= 20 * -dy;
      }
      p.x = nx; p.y = ny;
      return 'ok';
    }
    function rollContact(p) {
      for (const t of m.tanks) {
        if (t.index === p.owner && p.rollTicks < 30 && p.age < 60) continue;
        if ((t.x - p.x) * (t.x - p.x) + (t.y - p.y) * (t.y - p.y) <= TANK.hitR * TANK.hitR) return t;
      }
      return null;
    }
    function stepRoll(ctx, p) {
      const roll = p.roll;
      p.rollTicks++;
      if (p.rollTicks > roll.ttl * 60) { detonate(ctx, p); return; }
      if (roll.mode === 'downhill') p.speed = Math.max(0, p.speed - 22 * DT);
      if (p.speed <= 6) { detonate(ctx, p); return; }
      p.rollAcc += p.speed * DT;
      while (p.rollAcc >= 1) {
        p.rollAcc -= 1;
        const res = rollStep(p);
        if (res === 'dead') { p.dead = true; return; }
        if (res === 'blocked') { detonate(ctx, p); return; }
        if (res === 'fall') {
          p.mode = 'air'; p.vx = p.dir * Math.max(p.speed, 30); p.vy = 0; p.rollAcc = 0;
          return;
        }
        if (roll.mode === 'downhill' && p.speed <= 6) { detonate(ctx, p); return; }
        const hit = rollContact(p);
        if (hit) { detonate(ctx, p); return; }
      }
    }

    // ---------- skipper ----------
    function surfaceNormal(x, y) {
      let nx = 0, ny = 0;
      for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) if (solidAt(x + dx, y + dy)) { nx -= dx; ny -= dy; }
      const l = Math.hypot(nx, ny);
      return l < 1e-6 ? { x: 0, y: -1 } : { x: nx / l, y: ny / l };
    }
    function skipBounce(ctx, p) {
      const n = surfaceNormal(Math.round(p.x), Math.round(p.y));
      const vn = p.vx * n.x + p.vy * n.y;
      if (vn >= 0) return false;
      const rx = (p.vx - 2 * vn * n.x) * 0.62, ry = (p.vy - 2 * vn * n.y) * 0.62; // restitution (ESTIMATE)
      if (Math.hypot(rx, ry) < 45) return false;
      p.vx = rx; p.vy = ry;
      p.x += n.x; p.y += n.y;
      p.skipsLeft--;
      addEffect(ctx, { type: 'burst', x: p.x, y: p.y, r: 8, life: 0.2, color: p.color });
      return true;
    }

    // ---------- heatseeker ----------
    function seekSteer(p) {
      const target = m.tanks[1 - p.owner];
      const dx = target.x - p.x, dy = target.y - p.y;
      const d = Math.hypot(dx, dy);
      p.homing = d <= p.seek.range;
      if (!p.homing) return;
      const speed = Math.max(Math.hypot(p.vx, p.vy), 220);
      let diff = Math.atan2(dy, dx) - Math.atan2(p.vy, p.vx);
      while (diff > Math.PI) diff -= 2 * Math.PI;
      while (diff < -Math.PI) diff += 2 * Math.PI;
      const turn = clamp(diff, -p.seek.turn * DT, p.seek.turn * DT);
      const h = Math.atan2(p.vy, p.vx) + turn;
      p.vx = Math.cos(h) * speed;
      p.vy = Math.sin(h) * speed;
    }

    // ---------- compound impacts: drill, tunnel, chain, meteors, mud, napalm ----------
    IMPACT_OF.jackhammer = 'drill';
    IMPACT_OF.flying_digger = 'tunnel';
    IMPACT_OF.chain_reaction = 'chain';
    IMPACT_OF.meteor_shower = 'meteors';
    IMPACT_OF.mud_pie = 'mud';
    IMPACT_OF.napalm = 'napalm';
    function unit(vx, vy) { const l = Math.hypot(vx, vy) || 1; return { x: vx / l, y: vy / l }; }
    function nextBlast(ctx, p, i) {
      return { x: p.x + p.dx * p.step * i, y: p.y + p.dy * p.step * i };
    }
    IMPACT.drill = function (ctx, p) {
      const w = WEAPON_BY_ID[p.weapon];
      const d = unit(p.vx * 0.4, Math.max(p.vy, Math.hypot(p.vx, p.vy) * 0.7)); // always drills downward
      const base = { x: p.x, y: p.y, dx: d.x, dy: d.y, step: w.drill.step, owner: p.owner, color: p.color, spec: p.spec };
      for (let i = 0; i < w.drill.n; i++) {
        const q = nextBlast(ctx, base, i);
        if (i === 0) blast(ctx, Object.assign({ x: q.x, y: q.y, owner: p.owner, color: p.color }, p.spec));
        else addTimer(ctx, i * w.drill.delay, 'blast', { x: q.x, y: q.y, owner: p.owner, color: p.color, spec: p.spec });
      }
    };
    TIMER.blast = function (ctx, t) {
      blast(ctx, Object.assign({ x: t.x, y: t.y, owner: t.owner, color: t.color }, t.spec));
    };
    IMPACT.tunnel = function (ctx, p) {
      const w = WEAPON_BY_ID[p.weapon];
      const d = unit(p.vx, p.vy);
      IMPACT.blast(ctx, p);
      const quiet = Object.assign({}, p.spec, { r: 0, pts: 0, kick: null });
      for (let i = 1; i <= w.tunnel.n; i++) {
        addTimer(ctx, i * w.tunnel.delay, 'blast',
          { x: p.x + d.x * w.tunnel.step * i, y: p.y + d.y * w.tunnel.step * i, owner: p.owner, color: p.color, spec: quiet });
      }
    };
    function chainBlast(ctx, c) {
      const w = WEAPON_BY_ID.chain_reaction;
      blast(ctx, Object.assign({ x: c.x, y: c.y, owner: c.owner, color: c.color }, c.spec));
      if (c.gen >= w.chain.gens) return;
      for (let k = 0; k < w.chain.kids; k++) {
        const a = ctx.rng.range(0, Math.PI * 2), dist = ctx.rng.range(w.chain.min, w.chain.max);
        addTimer(ctx, w.chain.delay, 'chain', {
          x: clamp(c.x + Math.cos(a) * dist, 0, W - 1), y: clamp(c.y + Math.sin(a) * dist, 0, H - 1),
          gen: c.gen + 1, owner: c.owner, color: c.color, spec: c.spec
        });
      }
    }
    TIMER.chain = chainBlast;
    IMPACT.chain = function (ctx, p) { chainBlast(ctx, { x: p.x, y: p.y, gen: 0, owner: p.owner, color: p.color, spec: p.spec }); };
    IMPACT.meteors = function (ctx, p) {
      const w = WEAPON_BY_ID.meteor_shower;
      addEffect(ctx, { type: 'burst', x: p.x, y: p.y, r: 14, life: 0.3, color: p.color });
      for (let i = 0; i < w.meteors; i++) {
        addTimer(ctx, 6 + i * 5, 'meteor', { x: p.x + ctx.rng.range(-70, 70), owner: p.owner, color: p.color, spec: p.spec });
      }
    };
    TIMER.meteor = function (ctx, t) {
      spawn(ctx, { weapon: 'meteor_shower', owner: t.owner, x: clamp(t.x, 1, W - 2), y: -10, vx: ctx.rng.range(-20, 20), vy: 260,
        color: t.color, impact: 'blast', spec: t.spec, age: PHYS.OWNER_GRACE_TICKS + 1 });
    };
    IMPACT.mud = function (ctx, p) {
      const w = WEAPON_BY_ID.mud_pie;
      addEffect(ctx, { type: 'burst', x: p.x, y: p.y, r: 16, life: 0.3, color: p.color });
      for (let i = 0; i < w.mud.n; i++) {
        spawn(ctx, { weapon: 'dirtball', owner: p.owner, x: p.x, y: p.y - 3, vx: ctx.rng.range(-90, 90), vy: ctx.rng.range(-260, -160),
          color: p.color, impact: 'dirt', spec: { dirt: w.mud.dirt, r: 0, pts: 0, crater: 0 }, age: PHYS.OWNER_GRACE_TICKS + 1 });
      }
    };

    // ---------- napalm: liquid fire particles ----------
    IMPACT.napalm = function (ctx, p) {
      const w = WEAPON_BY_ID.napalm;
      if (!ctx.dry) carve(Math.round(p.x), Math.round(p.y), w.crater);
      for (let i = 0; i < w.flames; i++) {
        addEffect(ctx, { type: 'fire', x: p.x, y: p.y - 2, vx: ctx.rng.range(-80, 80), vy: ctx.rng.range(-150, -40), r: 3,
          life: ctx.rng.range(2.4, 3.6), color: ctx.rng.next() < 0.5 ? '#ff8a1f' : '#ffd23a', mode: 'air', owner: p.owner, blocking: true });
      }
    };
    EFFECT_STEP.fire = function (ctx, e) {
      if (e.mode === 'air') {
        e.vy += PHYS.GRAVITY * DT;
        const nx = e.x + e.vx * DT, ny = e.y + e.vy * DT;
        if (nx < 0 || nx >= W) { e.dead = true; return; }
        if (solidAt(Math.round(nx), Math.round(ny))) { e.mode = 'pool'; e.vx = 0; e.vy = 0; return; }
        e.x = nx; e.y = ny;
        return;
      }
      let x = Math.round(e.x), y = Math.round(e.y);
      if (solidAt(x, y)) { // dirt landed on the flame: climb a little or be snuffed out
        let k = 0;
        while (k < 3 && solidAt(x, y - k)) k++;
        if (k >= 3) { e.dead = true; return; }
        e.y = y - k; y = e.y;
      }
      if (!solidAt(x, y + 1)) { e.mode = 'air'; e.vx = 0; e.vy = 30; return; }
      if (ctx.tick % 2) return;
      const l = surfaceY(x - 1, y), r = surfaceY(x + 1, y), here = surfaceY(x, y);
      let dir = 0;
      if (l < r && here >= r - 0) dir = 0;
      if (l > here || r > here) dir = l > r ? -1 : 1;           // a lower neighbour: flow into it
      else if (ctx.rng.next() < 0.25) dir = ctx.rng.next() < 0.5 ? -1 : 1; // flat: slow spreading
      if (dir) {
        const nx = x + dir;
        if (nx >= 1 && nx < W - 1 && !solidAt(nx, y)) { e.x = nx; e.y = surfaceY(nx, y) - 1; }
      }
    };
    function burnTanks(ctx) {
      for (const t of m.tanks) {
        let n = 0;
        for (const e of ctx.effects) {
          if (e.type !== 'fire' || e.dead) continue;
          if ((e.x - t.x) * (e.x - t.x) + (e.y - t.y) * (e.y - t.y) <= (TANK.hitR + 3) * (TANK.hitR + 3)) n++;
        }
        if (n > 0) award(ctx, ctx.owner, t.index, Math.min(10, Math.ceil(n / 2)), t.x, t.y);
      }
    }


    const startX = [rng.range(80, 160), rng.range(800, 880)];
    for (let i = 0; i < 2; i++) {
      const x = Math.round(startX[i]);
      m.tanks.push({
        index: i, name: nameOf(i), color: PALETTE[i], x, y: 0,
        angle: i === 0 ? 45 : 135, power: 50, score: 0, moves: 4, inventory: [], used: [],
        air: null
      });
      m.tanks[i].y = restY(x);
    }

    function beginAim() { m.phase = 'aim'; m.turn = 0; }

    m.choose = function choose(poolIndex) {
      if (m.phase !== 'draft') return false;
      if (!Number.isInteger(poolIndex) || poolIndex < 0 || poolIndex >= m.pool.length) return false;
      if (m.poolTaken[poolIndex]) return false;
      m.poolTaken[poolIndex] = true;
      m.tanks[m.turn].inventory.push(m.pool[poolIndex]);
      if (m.poolTaken.every(Boolean)) beginAim();
      else m.turn = 1 - m.turn;
      return true;
    };
    m.randomizeDraft = function randomizeDraft() {
      if (m.phase !== 'draft') return false;
      while (m.phase === 'draft') {
        const free = [];
        for (let i = 0; i < m.pool.length; i++) if (!m.poolTaken[i]) free.push(i);
        m.choose(free[rng.int(free.length)]);
      }
      return true;
    };

    m.aim = function aim(angle, power) {
      if (m.phase !== 'aim' || !isNum(angle) || !isNum(power)) return false;
      const t = m.tanks[m.turn];
      t.angle = ((Math.round(angle) % 360) + 360) % 360;
      t.power = clamp(Math.round(power), 0, 100);
      return true;
    };

    m.move = function move(dir) {
      if (m.phase !== 'aim' || (dir !== 1 && dir !== -1)) return false;
      const t = m.tanks[m.turn];
      if (t.air || (!practiceMode && t.moves <= 0)) return false;
      let x = t.x, y = t.y, moved = 0;
      for (let s = 0; s < PHYS.MOVE_PX; s++) {
        const nx = x + dir;
        if (nx < TANK.halfW || nx > W - 1 - TANK.halfW) break;
        let found = null;
        for (let k = -PHYS.CLIMB; k <= PHYS.DROP; k++) {
          if (bodyFree(nx, y + k) && supportedAt(nx, y + k) && !tankBlocked(t, nx, y + k)) { found = y + k; break; }
        }
        if (found === null) break;
        x = nx; y = found; moved++;
      }
      if (!moved) return false;
      t.x = x; t.y = y;
      if (!practiceMode) t.moves--;
      return true;
    };

    m.fire = function fire(index) {
      if (m.phase !== 'aim' || !Number.isInteger(index)) return false;
      const t = m.tanks[m.turn];
      if (index < 0 || index >= t.inventory.length) return false;
      const w = WEAPON_BY_ID[t.inventory[index]];
      if (!w) return false;
      if (!practiceMode) { t.inventory.splice(index, 1); t.used.push(w.id); }
      m.shotsTaken++;
      m.lastShot = { turn: t.index, weapon: w.id, angle: t.angle, power: t.power };
      live.owner = t.index;
      live.flightTicks = 0;
      m.phase = 'flight';
      (LAUNCH[w.family] || LAUNCH.shell)(live, t, w, t.angle, t.power);
      return true;
    };

    m.step = function step(dt) {
      if (!isNum(dt) || dt <= 0) return 0;
      stepAcc += Math.min(dt, 0.25);
      let n = 0;
      while (stepAcc >= DT - 1e-9) { stepAcc -= DT; tick(); n++; }
      if (stepAcc < 0) stepAcc = 0;
      return n;
    };

    // ---------- CPU: shot search by REAL simulation ----------
    // Each candidate is flown through the same projectile/timer/effect code on a throw-away "dry" context
    // (terrain is read, never written, so craters made by the shot itself are not predicted; dirt, jumps and
    // knock-back are not predicted either). Result: net score for the shooter + closest approach to the enemy.
    function drySimulate(t, w, angle, power, maxTicks) {
      const ctx = makeCtx(true, makeRng(0x5eed1234), t.index);
      ctx.owner = t.index;
      const enemy = m.tanks[1 - t.index];
      let minDist = Infinity;
      (LAUNCH[w.family] || LAUNCH.shell)(ctx, t, w, angle, power);
      for (let i = 0; i < maxTicks; i++) {
        ctx.tick++;
        processTimers(ctx);
        updateProjectiles(ctx);
        updateEffects(ctx);
        for (const p of ctx.projectiles) {
          const d = Math.hypot(p.x - enemy.x, p.y - enemy.y);
          if (d < minDist) minDist = d;
        }
        if (!ctx.projectiles.length && !ctx.timers.length && !ctx.effects.some((e) => e.type === 'fire')) break;
      }
      return { net: ctx.net, minDist };
    }
    function rateShot(sim) {
      if (sim.net < 0) return -1e5 + sim.net;
      if (sim.net > 0) return sim.net * 100 - (Number.isFinite(sim.minDist) ? sim.minDist * 0.01 : 0);
      return -(Number.isFinite(sim.minDist) ? sim.minDist : 1500);
    }
    function classic(compass) { return (((90 - compass) % 360) + 360) % 360; } // search grid kept on the old compass lattice
    function gauss(r) { return (r.next() + r.next() + r.next() + r.next() - 2) * 1.7; }

    m.suggestShot = function suggestShot(level) {
      if (m.phase !== 'aim') return null;
      const lv = isNum(level) ? clamp(Math.round(level), 1, 10) : 5;
      const t = m.tanks[m.turn];
      if (!t.inventory.length) return null;
      const ids = [];
      t.inventory.forEach((id) => { if (!ids.includes(id)) ids.push(id); });
      const options = [];
      // cap the number of weapons searched (a practice arsenal has every weapon): keep the first MAX distinct
      // scoring ones in a seeded shuffle so the cost of one suggestion stays bounded.
      const searchable = ids.filter((id) => WEAPON_BY_ID[id].points > 0 || id === 'napalm');
      for (let i = searchable.length - 1; i > 0; i--) { const j = cpuRng.int(i + 1); const x = searchable[i]; searchable[i] = searchable[j]; searchable[j] = x; }
      const searched = new Set(searchable.slice(0, 7));
      for (const id of ids) {
        const w = WEAPON_BY_ID[id];
        const idx = t.inventory.indexOf(id);
        if (!searched.has(id)) { options.push({ id, idx, angle: t.angle, power: t.power, score: -2000 }); continue; }
        let best = null;
        const consider = (a, pw, cap) => {
          const sim = drySimulate(t, w, a, pw, cap);
          const sc = rateShot(sim);
          if (!best || sc > best.score) best = { id, idx, angle: a, power: pw, score: sc };
        };
        if (w.family === 'beam') {
          for (let c = 0; c < 360; c += 1) consider(classic(c), 50, 3);
        } else {
          for (let c = 0; c < 360; c += 8) for (let pw = 24; pw <= 100; pw += 12) consider(classic(c), pw, 380);
          const a0 = best.angle, p0 = best.power;
          for (let a = a0 + 4; a >= a0 - 4; a--) for (let pw = p0 - 6; pw <= p0 + 6; pw++) {
            if (pw < 0 || pw > 100) continue;
            consider(((a % 360) + 360) % 360, pw, 520);
          }
        }
        options.push(best);
      }
      options.sort((a, b) => b.score - a.score);
      // weaker CPUs sometimes take the 2nd/3rd best weapon
      let pick = options[0];
      if (lv < 6 && options.length > 1 && cpuRng.next() < (6 - lv) * 0.12) pick = options[Math.min(options.length - 1, 1 + cpuRng.int(2))];
      const sigA = (10 - lv) * 0.9, sigP = (10 - lv) * 1.8;
      const angle = ((Math.round(pick.angle - gauss(cpuRng) * sigA) % 360) + 360) % 360;
      const power = clamp(Math.round(pick.power + gauss(cpuRng) * sigP), 0, 100);
      return { angle, power, weaponIndex: pick.idx };
    };


    if (practiceMode) {
      for (const t of m.tanks) t.inventory = WEAPONS.map((w) => w.id);
      m.pool = [];
      m.poolTaken = [];
      beginAim();
    }
    return m;
  }

  const API = { W, H, DT, TANK, PHYS, WEAPONS, createMatch };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  if (root) root.ARK_TANKS_ENGINE = API;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
