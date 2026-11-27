'use strict';
// Deterministic Node tests for docs/js/tanks-engine.js (Pocket Tanks style simulation).
// Run: node --test test/tanks_engine_test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const E = require(path.join(__dirname, '..', 'docs', 'js', 'tanks-engine.js'));
const { W, H } = E;
const DT = 1 / 60;

// ---------- helpers ----------
function solid(m, x, y) {
  if (x < 0 || x >= W || y < 0) return false;
  if (y >= H) return true;
  return m.terrain.data[y * W + x] !== 0;
}
function countSolid(m) {
  let n = 0;
  const d = m.terrain.data;
  for (let i = 0; i < d.length; i++) if (d[i]) n++;
  return n;
}
function bodyOverlapsSolid(m, t) {
  const g = E.TANK;
  for (let yy = Math.round(t.y) - g.halfH; yy < Math.round(t.y) + g.halfH; yy++)
    for (let xx = Math.round(t.x) - g.halfW; xx <= Math.round(t.x) + g.halfW; xx++)
      if (solid(m, xx, yy)) return true;
  return false;
}
function supported(m, t) {
  const g = E.TANK;
  const row = Math.round(t.y) + g.halfH;
  for (let dx = -g.baseHalf; dx <= g.baseHalf; dx++) if (solid(m, Math.round(t.x) + dx, row)) return true;
  return false;
}
function runFlight(m, maxTicks = 4000) {
  let n = 0;
  while (m.phase === 'flight' && n < maxTicks) { m.step(DT); n++; }
  return n;
}
/** Practice match with an unlimited arsenal; returns the inventory index of weaponId. */
function practice(opts = {}) {
  return E.createMatch(Object.assign({ seed: 7, terrain: 'flat', practice: true }, opts));
}
function invIndex(m, id, who = m.turn) {
  const i = m.tanks[who].inventory.indexOf(id);
  assert.ok(i >= 0, 'weapon ' + id + ' missing from inventory of ' + who);
  return i;
}
function draftAll(m) {
  assert.equal(m.phase, 'draft');
  m.randomizeDraft();
  assert.equal(m.phase, 'aim');
}

// =====================================================================
// Slice 1: public contract, weapon table, draft
// =====================================================================
test('exports W/H, WEAPONS and createMatch', () => {
  assert.equal(W, 960);
  assert.equal(H, 400);
  assert.equal(typeof E.createMatch, 'function');
  assert.ok(Array.isArray(E.WEAPONS));
  assert.ok(E.WEAPONS.length >= 25, 'at least 25 weapons, got ' + E.WEAPONS.length);
});

test('weapon table: unique ids, honest metadata, required classic weapons present', () => {
  const ids = new Set();
  for (const w of E.WEAPONS) {
    assert.match(w.id, /^[a-z0-9_]+$/);
    assert.ok(!ids.has(w.id), 'duplicate id ' + w.id);
    ids.add(w.id);
    for (const k of ['name', 'original', 'description', 'color', 'family'])
      assert.equal(typeof w[k], 'string', w.id + '.' + k);
    assert.ok(w.description.length >= 30, w.id + ' description too short');
    assert.match(w.color, /^#[0-9a-fA-F]{6}$/);
    assert.ok(Number.isFinite(w.points) && w.points >= 0, w.id + ' points');
  }
  const required = ['single_shot', 'big_shot', 'shot3', 'shot5', 'dirtball', 'mountain_mover', 'magic_wall',
    'cruiser', 'roller', 'heavy_roller', 'napalm', 'skipper', 'heatseeker', 'jackhammer',
    'chain_reaction', 'laser', 'jump_jets', 'tracer'];
  for (const id of required) assert.ok(ids.has(id), 'missing weapon ' + id);
  // FAQ-stated direct-hit values
  const byId = Object.fromEntries(E.WEAPONS.map((w) => [w.id, w]));
  assert.equal(byId.single_shot.points, 60);
  assert.equal(byId.big_shot.points, 30);
  assert.equal(byId.shot3.points, 20);
  assert.equal(byId.shot5.points, 20);
  assert.equal(byId.cruiser.points, 20);
  assert.equal(byId.roller.points, 30);
  assert.equal(byId.heavy_roller.points, 40);
  assert.equal(byId.heatseeker.points, 40);
  assert.equal(byId.jackhammer.points, 10);
  assert.equal(byId.mountain_mover.points, 0);
  assert.equal(byId.dirtball.points, 0);
  assert.ok(byId.big_shot.crater > byId.single_shot.crater, 'Big Shot digs a larger crater');
});

test('createMatch defaults and shape', () => {
  const m = E.createMatch({ seed: 1 });
  assert.equal(m.phase, 'draft');
  assert.equal(m.turn, 0);
  assert.equal(m.volley, 1);
  assert.equal(m.shotsTaken, 0);
  assert.equal(m.winner, null);
  assert.equal(m.pool.length, 20);
  for (const id of m.pool) assert.ok(E.WEAPONS.some((w) => w.id === id));
  assert.equal(m.tanks.length, 2);
  for (const t of m.tanks) {
    assert.equal(t.moves, 4);
    assert.equal(t.score, 0);
    assert.deepEqual(t.inventory, []);
    assert.equal(typeof t.name, 'string');
    assert.ok(Number.isFinite(t.x) && Number.isFinite(t.y));
  }
  assert.ok(m.tanks[0].x < m.tanks[1].x);
  assert.equal(m.terrain.data.length, W * H);
  assert.ok(m.terrain.data instanceof Uint8Array);
  assert.equal(typeof m.terrain.revision, 'number');
  assert.deepEqual(m.projectiles, []);
  assert.deepEqual(m.effects, []);
  assert.deepEqual(m.messages, []);
});

test('names option and malformed options fall back safely', () => {
  const m = E.createMatch({ seed: 3, names: ['Arek', 'Patryk'] });
  assert.equal(m.tanks[0].name, 'Arek');
  assert.equal(m.tanks[1].name, 'Patryk');
  const bad = E.createMatch({ seed: NaN, terrain: 'lava', names: [5, null], wind: 'x' });
  assert.equal(bad.phase, 'draft');
  assert.equal(bad.wind, 0);
  assert.equal(typeof bad.tanks[0].name, 'string');
  const none = E.createMatch();
  assert.equal(none.pool.length, 20);
});

test('same seed gives identical pool and terrain; different seed differs', () => {
  const a = E.createMatch({ seed: 99, terrain: 'random' });
  const b = E.createMatch({ seed: 99, terrain: 'random' });
  const c = E.createMatch({ seed: 100, terrain: 'random' });
  assert.deepEqual(a.pool, b.pool);
  assert.deepEqual(Buffer.from(a.terrain.data), Buffer.from(b.terrain.data));
  assert.deepEqual(a.tanks.map((t) => [t.x, t.y]), b.tanks.map((t) => [t.x, t.y]));
  assert.notDeepEqual(Buffer.from(a.terrain.data), Buffer.from(c.terrain.data));
});

test('draft: picks alternate, 20 picks give 10 each, then aim for player 0', () => {
  const m = E.createMatch({ seed: 5 });
  assert.equal(m.choose(-1), false);
  assert.equal(m.choose(20), false);
  assert.equal(m.choose(1.5), false);
  assert.equal(m.choose('2'), false);
  const first = m.pool[3];
  assert.equal(m.choose(3), true);
  assert.deepEqual(m.tanks[0].inventory, [first]);
  assert.equal(m.turn, 1);
  assert.equal(m.choose(3), false, 'already taken');
  assert.equal(m.turn, 1);
  const second = m.pool[0];
  assert.equal(m.choose(0), true);
  assert.deepEqual(m.tanks[1].inventory, [second]);
  assert.equal(m.turn, 0);
  for (let i = 0; i < 20; i++) m.choose(i);
  assert.equal(m.phase, 'aim');
  assert.equal(m.turn, 0);
  assert.equal(m.tanks[0].inventory.length, 10);
  assert.equal(m.tanks[1].inventory.length, 10);
  assert.equal(m.choose(0), false, 'cannot choose outside draft');
  const all = m.tanks[0].inventory.concat(m.tanks[1].inventory).sort();
  assert.deepEqual(all, m.pool.slice().sort());
});

test('draft: duplicate instances in the pool are separate picks', () => {
  let found = null;
  for (let seed = 1; seed < 400 && !found; seed++) {
    const m = E.createMatch({ seed });
    const idx = m.pool.findIndex((id, i) => m.pool.indexOf(id) !== i);
    if (idx >= 0) found = { seed, id: m.pool[idx] };
  }
  assert.ok(found, 'some seed draws a duplicate in 20 of ' + E.WEAPONS.length);
  const m = E.createMatch({ seed: found.seed });
  const idxs = m.pool.map((id, i) => (id === found.id ? i : -1)).filter((i) => i >= 0);
  assert.ok(idxs.length >= 2);
  assert.equal(m.choose(idxs[0]), true);
  assert.equal(m.choose(idxs[1]), true);
  assert.deepEqual(m.tanks[0].inventory, [found.id]);
  assert.deepEqual(m.tanks[1].inventory, [found.id]);
});

test('randomizeDraft finishes a partial draft and is deterministic', () => {
  const run = () => {
    const m = E.createMatch({ seed: 21 });
    m.choose(4);
    assert.equal(m.randomizeDraft(), true);
    assert.equal(m.phase, 'aim');
    return m.tanks.map((t) => t.inventory.slice());
  };
  const a = run();
  const b = run();
  assert.deepEqual(a, b);
  assert.equal(a[0].length + a[1].length, 20);
  const m = E.createMatch({ seed: 21 });
  draftAll(m);
  assert.equal(m.randomizeDraft(), false, 'nothing left to randomize');
});

test('practice match skips the draft, grants one of every weapon, tanks rest on ground', () => {
  const m = practice();
  assert.equal(m.phase, 'aim');
  assert.equal(m.practice, true);
  for (const w of E.WEAPONS) assert.ok(m.tanks[0].inventory.includes(w.id), w.id);
  for (const t of m.tanks) {
    assert.equal(bodyOverlapsSolid(m, t), false);
    assert.equal(supported(m, t), true);
  }
});

test('terrain presets: mountain peaks in the middle, valley dips, flat is level', () => {
  const surf = (m, x) => { let y = 0; while (y < H && !solid(m, x, y)) y++; return y; };
  const mt = E.createMatch({ seed: 2, terrain: 'mountain' });
  const va = E.createMatch({ seed: 2, terrain: 'valley' });
  const fl = E.createMatch({ seed: 2, terrain: 'flat' });
  assert.ok(surf(mt, 480) < surf(mt, 100) - 40, 'mountain centre higher (smaller y)');
  assert.ok(surf(va, 480) > surf(va, 100) + 40, 'valley centre lower');
  let lo = H, hi = 0;
  for (let x = 0; x < W; x += 10) { const s = surf(fl, x); lo = Math.min(lo, s); hi = Math.max(hi, s); }
  assert.ok(hi - lo <= 6, 'flat spread ' + (hi - lo));
  assert.ok(countSolid(fl) > W * 50);
});

// =====================================================================
// Slice 2: aiming and movement
// =====================================================================
function fillRect(m, x0, y0, x1, y1, v = 1) {
  for (let y = Math.max(0, y0); y <= Math.min(H - 1, y1); y++)
    for (let x = Math.max(0, x0); x <= Math.min(W - 1, x1); x++) m.terrain.data[y * W + x] = v;
}
function carveRect(m, x0, y0, x1, y1) { fillRect(m, x0, y0, x1, y1, 0); }
function placeTank(m, i, x) {
  m.tanks[i].x = x;
  let top = H;
  for (let dx = -E.TANK.halfW; dx <= E.TANK.halfW; dx++) {
    let y = 0;
    while (y < H && !solid(m, x + dx, y)) y++;
    top = Math.min(top, y);
  }
  m.tanks[i].y = top - E.TANK.halfH;
}

test('aim: validates phase and numbers, normalises angle, clamps power', () => {
  const d = E.createMatch({ seed: 1 });
  assert.equal(d.aim(10, 10), false, 'not during draft');
  const m = practice();
  assert.equal(m.aim(30, 70), true);
  assert.equal(m.tanks[0].angle, 30);
  assert.equal(m.tanks[0].power, 70);
  assert.equal(m.aim(-90, 150), true);
  assert.equal(m.tanks[0].angle, 270);
  assert.equal(m.tanks[0].power, 100);
  assert.equal(m.aim(725, -5), true);
  assert.equal(m.tanks[0].angle, 5);
  assert.equal(m.tanks[0].power, 0);
  assert.equal(m.aim(33.6, 41.4), true);
  assert.equal(m.tanks[0].angle, 34);
  assert.equal(m.tanks[0].power, 41);
  for (const bad of [[NaN, 5], [5, NaN], [Infinity, 1], ['10', 20], [null, 1], [undefined, undefined], [1, {}]]) {
    assert.equal(m.aim(...bad), false, JSON.stringify(bad));
  }
  assert.equal(m.tanks[0].angle, 34);
  assert.equal(m.tanks[0].power, 41);
});

test('aim only touches the active tank and each player remembers angle/power', () => {
  const m = E.createMatch({ seed: 4 });
  draftAll(m);
  m.aim(100, 80);
  assert.equal(m.tanks[1].angle, 135);
  assert.equal(m.tanks[1].power, 50);
  assert.equal(m.tanks[0].angle, 100);
});

test('move: dir validation, finite distance, supported afterwards', () => {
  const m = practice({ terrain: 'flat' });
  const t = m.tanks[0];
  for (const bad of [0, 2, -2, 0.5, NaN, '1', null]) assert.equal(m.move(bad), false, String(bad));
  const x0 = t.x;
  assert.equal(m.move(1), true);
  assert.ok(t.x > x0);
  assert.ok(t.x - x0 <= E.PHYS.MOVE_PX, 'distance ' + (t.x - x0));
  assert.equal(bodyOverlapsSolid(m, t), false);
  assert.equal(supported(m, t), true);
  const x1 = t.x;
  assert.equal(m.move(-1), true);
  assert.ok(t.x < x1);
});

test('move: four moves per whole match, then refused without side effects', () => {
  const m = E.createMatch({ seed: 6, terrain: 'flat' });
  draftAll(m);
  const t = m.tanks[0];
  for (let i = 0; i < 4; i++) {
    assert.equal(m.move(i % 2 ? -1 : 1), true, 'move ' + i);
    assert.equal(t.moves, 3 - i);
  }
  const x = t.x;
  assert.equal(m.move(1), false);
  assert.equal(t.x, x);
  assert.equal(t.moves, 0);
  assert.equal(m.tanks[1].moves, 4, 'other tank keeps its own budget');
});

test('move: a steep wall stops the tank and a fully blocked move is free', () => {
  const m = practice({ terrain: 'flat' });
  const t = m.tanks[0];
  placeTank(m, 0, 300);
  fillRect(m, 330, 100, 345, H - 1); // vertical cliff 30 px to the right of the tank
  const before = t.moves;
  assert.equal(m.move(1), true);
  assert.ok(t.x <= 330 - E.TANK.halfW - 1, 'stopped at the cliff, x=' + t.x);
  assert.equal(bodyOverlapsSolid(m, t), false);
  m.tanks[0].moves = 4;
  for (let i = 0; i < 3; i++) m.move(1);
  const stuckX = t.x;
  m.tanks[0].moves = 4;
  assert.equal(m.move(1), false, 'no progress possible');
  assert.equal(t.x, stuckX);
  assert.equal(m.tanks[0].moves, 4, 'a move that goes nowhere is not consumed');
  void before;
});

test('move: gentle slopes can be climbed', () => {
  const m = practice({ terrain: 'flat' });
  placeTank(m, 0, 300);
  // 1:1 ramp (45 degrees) rising to the right, 14 px tall
  for (let k = 0; k < 14; k++) fillRect(m, 330 + k, 280 - (k + 1), 330 + k, 285);
  fillRect(m, 344, 266, 420, 285);
  const t = m.tanks[0];
  const y0 = t.y;
  m.move(1);
  m.tanks[0].moves = 4;
  m.move(1);
  assert.ok(t.x > 330, 'got onto the ramp, x=' + t.x);
  assert.ok(t.y < y0, 'tank rose with the ground');
  assert.equal(bodyOverlapsSolid(m, t), false);
  assert.equal(supported(m, t), true);
});

test('move: tanks cannot drive through each other or off the map', () => {
  const m = practice({ terrain: 'flat' });
  placeTank(m, 0, 400);
  placeTank(m, 1, 424);
  const t = m.tanks[0];
  m.move(1);
  assert.ok(m.tanks[1].x - t.x >= 2 * E.TANK.halfW, 'no overlap, gap ' + (m.tanks[1].x - t.x));
  placeTank(m, 0, 14);
  m.tanks[0].moves = 4;
  m.move(-1);
  assert.ok(t.x >= E.TANK.halfW);
  m.tanks[0].moves = 4;
  m.move(-1);
  assert.ok(t.x >= E.TANK.halfW);
});

test('move: cliff edges (big drop) block the move', () => {
  const m = practice({ terrain: 'flat' });
  placeTank(m, 0, 300);
  carveRect(m, 330, 0, 500, 330); // pit 50 px deeper to the right
  m.move(1);
  assert.ok(m.tanks[0].x <= 330 + E.TANK.baseHalf, 'did not drive into the pit, x=' + m.tanks[0].x);
  assert.equal(supported(m, m.tanks[0]), true);
});

test('practice: moves are not limited', () => {
  const m = practice({ terrain: 'flat' });
  for (let i = 0; i < 12; i++) assert.equal(m.move(i % 2 ? -1 : 1), true, 'move ' + i);
  assert.equal(m.tanks[0].moves, 4);
});

// =====================================================================
// Slice 3: firing, ballistics, scoring, turn cycle, match end
// =====================================================================
function muzzleOf(t) {
  const a = (t.angle * Math.PI) / 180;
  return { x: t.x + Math.cos(a) * E.TANK.muzzle, y: t.y + E.TANK.pivotDY - Math.sin(a) * E.TANK.muzzle };
}
/** Fire one weapon from the active tank, run to the end of the shot, return {score deltas, ticks}. */
function shoot(m, id, angle, power) {
  const who = m.turn;
  m.aim(angle, power);
  const s0 = m.tanks.map((t) => t.score);
  assert.equal(m.fire(invIndex(m, id, who)), true, 'fire ' + id);
  const ticks = runFlight(m);
  assert.notEqual(m.phase, 'flight', id + ' must finish within the tick budget');
  return { d: m.tanks.map((t, i) => t.score - s0[i]), ticks };
}
/** Find (angle,power) for which weapon id scores >0 for the shooter, by trial on fresh matches. */
function findHit(mk, id, who = 0) {
  for (let power = 30; power <= 100; power += 2) {
    for (const angle of [45, 30, 60, 15, 70, 10, 135, 150, 120, 165, 110, 180]) {
      const m = mk();
      m.turn = who;
      const r = shoot(m, id, angle, power);
      if (r.d[who] > 0) return { angle, power };
    }
  }
  return null;
}

test('fire: validates phase and inventory index, consumes exactly one weapon', () => {
  const d = E.createMatch({ seed: 2 });
  assert.equal(d.fire(0), false, 'not in draft');
  const m = E.createMatch({ seed: 2, terrain: 'flat' });
  draftAll(m);
  for (const bad of [-1, 10, 99, 1.5, NaN, '0', null, undefined]) assert.equal(m.fire(bad), false, String(bad));
  assert.equal(m.phase, 'aim');
  const t = m.tanks[0];
  const id = t.inventory[3];
  const before = t.inventory.slice();
  assert.equal(m.fire(3), true);
  assert.equal(m.phase, 'flight');
  assert.equal(t.inventory.length, 9);
  assert.deepEqual(t.inventory, before.filter((_, i) => i !== 3));
  assert.deepEqual(t.used, [id]);
  assert.equal(m.shotsTaken, 1);
  assert.equal(m.fire(0), false, 'cannot fire during flight');
  assert.equal(m.aim(10, 10), false, 'cannot aim during flight');
  assert.equal(m.move(1), false, 'cannot move during flight');
});

test('practice: firing never consumes ammunition', () => {
  const m = practice();
  const n = m.tanks[0].inventory.length;
  const idx = invIndex(m, 'single_shot');
  for (let i = 0; i < 3; i++) {
    assert.equal(m.fire(idx), true);
    runFlight(m);
    assert.equal(m.phase, 'aim');
  }
  assert.equal(m.tanks[0].inventory.length, n);
  assert.equal(m.tanks[0].inventory[idx], 'single_shot');
});

test('projectile leaves the muzzle with power*5 px/s along the angle', () => {
  const m = practice();
  m.aim(0, 60);
  m.fire(invIndex(m, 'single_shot'));
  assert.equal(m.projectiles.length, 1);
  const p = m.projectiles[0];
  const mz = muzzleOf(m.tanks[0]);
  assert.ok(Math.abs(p.x - mz.x) < 1e-6 && Math.abs(p.y - mz.y) < 1e-6);
  assert.ok(Math.abs(p.vx - 300) < 1e-6 && Math.abs(p.vy) < 1e-6);
  assert.equal(typeof p.color, 'string');
});

test('ballistics: constant gravity, vertical shot matches the closed form', () => {
  const m = practice();
  m.aim(90, 60);
  m.fire(invIndex(m, 'single_shot'));
  const p = m.projectiles[0];
  const y0 = p.y;
  for (let i = 0; i < 30; i++) m.step(DT);
  assert.ok(Math.abs(p.vy - (-300 + E.PHYS.GRAVITY * 0.5)) < 1e-6, 'vy ' + p.vy);
  const expect = y0 - 300 * 0.5 + 0.5 * E.PHYS.GRAVITY * 0.25;
  assert.ok(Math.abs(p.y - expect) < 3, 'y ' + p.y + ' vs ' + expect);
  assert.ok(Math.abs(p.x - muzzleOf(m.tanks[0]).x) < 1e-6, 'no drift without wind');
});

test('wind pushes shells sideways, default is windless', () => {
  const run = (wind) => {
    const m = practice({ wind });
    m.aim(90, 60);
    m.fire(invIndex(m, 'single_shot'));
    for (let i = 0; i < 60; i++) m.step(DT);
    return m.projectiles.length ? m.projectiles[0].x : NaN;
  };
  const x0 = run(0), xr = run(5), xl = run(-5);
  assert.ok(xr > x0 + 1, 'right wind');
  assert.ok(xl < x0 - 1, 'left wind');
});

test('step: bad dt ignored, accumulator runs fixed ticks deterministically', () => {
  const mk = () => { const m = practice(); m.aim(45, 70); m.fire(invIndex(m, 'single_shot')); return m; };
  const a = mk(), b = mk();
  for (const bad of [NaN, -1, 0, Infinity, '1', null, undefined]) assert.equal(a.step(bad), 0);
  assert.equal(a.projectiles[0].x, b.projectiles[0].x);
  for (let i = 0; i < 40; i++) a.step(DT);
  for (let i = 0; i < 20; i++) b.step(2 * DT);
  assert.equal(a.projectiles[0].x, b.projectiles[0].x);
  assert.equal(a.projectiles[0].y, b.projectiles[0].y);
  const c = mk();
  assert.ok(c.step(1000) <= 20, 'a single huge dt is capped');
});

test('a shell that lands digs a crater, bumps terrain.revision, turn passes', () => {
  const m = E.createMatch({ seed: 8, terrain: 'flat' });
  draftAll(m);
  m.tanks[0].inventory[0] = 'single_shot';
  const rev = m.terrain.revision, solid0 = countSolid(m);
  const r = shoot(m, 'single_shot', 45, 40);
  assert.ok(m.terrain.revision > rev);
  assert.ok(countSolid(m) < solid0 - 100, 'a crater of several hundred cells');
  assert.equal(m.phase, 'aim');
  assert.equal(m.turn, 1);
  assert.equal(m.shotsTaken, 1);
  assert.equal(m.volley, 1);
  assert.ok(r.ticks > 30 && r.ticks < 1500);
  assert.equal(m.projectiles.length, 0);
  assert.ok(m.effects.some((e) => e.type === 'explosion'), 'explosion effect for the renderer');
  for (const t of m.tanks) assert.equal(supported(m, t), true);
});

test('Big Shot digs a larger crater than Single Shot', () => {
  const crater = (id) => {
    const m = practice({ seed: 9 });
    const s0 = countSolid(m);
    shoot(m, id, 45, 40);
    return s0 - countSolid(m);
  };
  const a = crater('single_shot'), b = crater('big_shot');
  assert.ok(b > a * 2, 'big ' + b + ' vs single ' + a);
});

test('direct hit scores the weapon value for the shooter, with a floater message', () => {
  const mk = () => { const m = practice({ seed: 11 }); placeTank(m, 1, m.tanks[0].x + 250); return m; };
  const hit = findHit(mk, 'single_shot');
  assert.ok(hit, 'some shot hits a tank 250 px away on flat ground');
  const m = mk();
  const r = shoot(m, 'single_shot', hit.angle, hit.power);
  assert.ok(r.d[0] > 0 && r.d[0] <= 60, 'score ' + r.d[0]);
  assert.equal(r.d[1], 0, 'target is not credited');
  assert.ok(m.messages.length >= 1);
  const msg = m.messages[m.messages.length - 1];
  assert.match(msg.text, /^\+\d+$/);
  for (const k of ['x', 'y', 'color', 'age', 'life']) assert.ok(k in msg, k);
});

test('score falls off with distance from the blast centre; every hit is worth at least 1', () => {
  const results = [];
  for (let power = 30; power <= 100; power += 1) {
    const m = practice({ seed: 12 });
    placeTank(m, 1, m.tanks[0].x + 300);
    const r = shoot(m, 'big_shot', 45, power);
    if (r.d[0] > 0) results.push(r.d[0]);
  }
  assert.ok(results.length >= 3, 'several powers graze the target, got ' + results.length);
  assert.ok(Math.max(...results) > Math.min(...results), 'graze scores differ by distance');
  assert.ok(Math.max(...results) <= 30);
  assert.ok(Math.min(...results) >= 1);
});

test('self hit subtracts from the shooter (shot straight up lands on its own tank)', () => {
  const m = E.createMatch({ seed: 14, terrain: 'flat' });
  draftAll(m);
  m.tanks[0].inventory[0] = 'big_shot';
  const r = shoot(m, 'big_shot', 90, 40);
  assert.ok(r.d[0] < 0, 'shooter score ' + r.d[0]);
  assert.equal(r.d[1], 0);
  assert.match(m.messages[m.messages.length - 1].text, /^-\d+$/);
});

test('shells that leave the map fizzle and the turn still passes', () => {
  const m = practice({ seed: 15 });
  const r = shoot(m, 'single_shot', 180, 100);
  assert.equal(m.phase, 'aim');
  assert.deepEqual(r.d, [0, 0]);
  assert.equal(m.projectiles.length, 0);
});

test('practice keeps the same tank in control unless practiceAlternate is set', () => {
  const a = practice({ seed: 15 });
  shoot(a, 'single_shot', 45, 40);
  assert.equal(a.turn, 0);
  assert.equal(a.volley, 1);
  const b = practice({ seed: 15, practiceAlternate: true });
  shoot(b, 'single_shot', 45, 40);
  assert.equal(b.turn, 1);
});

test('turn and volley bookkeeping through a full 20-shot match, then done with winner', () => {
  const m = E.createMatch({ seed: 16, terrain: 'mountain' });
  draftAll(m);
  for (let s = 0; s < 20; s++) {
    assert.equal(m.phase, 'aim');
    assert.equal(m.turn, s % 2);
    assert.equal(m.volley, Math.floor(s / 2) + 1);
    m.fire(0);
    runFlight(m);
  }
  assert.equal(m.phase, 'done');
  assert.equal(m.shotsTaken, 20);
  assert.equal(m.volley, 10);
  assert.equal(m.tanks[0].inventory.length, 0);
  assert.equal(m.tanks[1].inventory.length, 0);
  const [a, b] = m.tanks.map((t) => t.score);
  assert.equal(m.winner, a > b ? 0 : b > a ? 1 : null);
  assert.equal(m.fire(0), false);
  assert.ok(m.step(DT) >= 0);
});

test('identical inputs give bit-identical matches', () => {
  const play = () => {
    const m = E.createMatch({ seed: 31, terrain: 'random' });
    draftAll(m);
    for (let s = 0; s < 20; s++) {
      m.aim(40 + s * 7, 35 + s * 3);
      m.fire(s % 3);
      runFlight(m);
    }
    return { scores: m.tanks.map((t) => t.score), terrain: Buffer.from(m.terrain.data).toString('base64'), rev: m.terrain.revision };
  };
  assert.deepEqual(play(), play());
});

// =====================================================================
// Slice 4: bitmap terrain - dirt, burial, caves, digging, kick, settling
// =====================================================================
function snapshot(m) { return Uint8Array.from(m.terrain.data); }
function diffCells(a, b) { // cells that changed between two snapshots
  const out = [];
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) out.push({ x: i % W, y: (i / W) | 0, from: a[i], to: b[i] });
  return out;
}
/** Fire `id` and run until the shot ends, returning the terrain cells it changed. */
function shootDiff(m, id, angle, power) {
  const before = snapshot(m);
  const r = shoot(m, id, angle, power);
  return Object.assign(r, { cells: diffCells(before, m.terrain.data) });
}
/** Find a shot that lands directly on tank `target` (projectile hits its hit circle). */
function directShot(mk, id, target) {
  const sweep = [];
  for (let power = 30; power <= 100; power += 1) for (const angle of [45, 40, 50, 55, 35, 30, 60, 20, 70]) sweep.push([angle, power]);
  for (const [angle, power] of sweep) {
    const m = mk();
    m.aim(angle, power);
    m.fire(invIndex(m, id));
    let hit = false;
    for (let i = 0; i < 4000 && m.phase === 'flight' && !hit; i++) {
      m.step(DT);
      const p = m.projectiles[0];
      if (p) {
        const t = m.tanks[target];
        if (Math.hypot(p.x - t.x, p.y - t.y) <= E.TANK.hitR + 2) hit = true;
      }
    }
    if (hit) return { angle, power };
  }
  return null;
}

test('dirtball: adds only dirt, scores nothing, every new cell rests on solid support', () => {
  const m = practice({ seed: 20, terrain: 'valley' });
  const r = shootDiff(m, 'dirtball', 45, 55);
  assert.deepEqual(r.d, [0, 0]);
  assert.ok(r.cells.length > 300, 'dirt cells ' + r.cells.length);
  for (const c of r.cells) {
    assert.equal(c.from, 0);
    assert.equal(c.to, 1);
  }
  const added = new Set(r.cells.map((c) => c.y * W + c.x));
  for (const c of r.cells) {
    const below = (c.y + 1) * W + c.x;
    assert.ok(c.y + 1 >= H || m.terrain.data[below] !== 0, 'dirt cell ' + c.x + ',' + c.y + ' is floating');
  }
  assert.ok(added.size === r.cells.length);
});

test('dirtball over a pit falls to the bottom of the pit (settling), not a floating blob', () => {
  const mk = () => {
    const m = practice({ seed: 21, terrain: 'flat' });
    placeTank(m, 0, 100);
    carveRect(m, 380, 230, 520, 399); // a deep pit
    return m;
  };
  let gained = null;
  for (let power = 40; power <= 100 && !gained; power++) {
    const mm = mk();
    const rr = shootDiff(mm, 'dirtball', 45, power);
    const inPit = rr.cells.filter((c) => c.x >= 380 && c.x <= 520 && c.y >= 230);
    if (inPit.length > 200) gained = { mm, inPit };
  }
  assert.ok(gained, 'some power lands the dirt in the pit');
  for (const c of gained.inPit) assert.ok(solid(gained.mm, c.x, c.y + 1), 'cell ' + c.x + ',' + c.y + ' rests on something');
  assert.ok(Math.max(...gained.inPit.map((c) => c.y)) >= 390, 'dirt reached the pit floor');
});

test('dirtball direct hit buries the tank in place: no teleport to the surface', () => {
  const mk = () => { const m = practice({ seed: 22 }); placeTank(m, 1, m.tanks[0].x + 260); return m; };
  const shot = directShot(mk, 'dirtball', 1);
  assert.ok(shot, 'found a direct dirtball shot');
  const m = mk();
  const t = m.tanks[1];
  const y0 = t.y, x0 = t.x;
  shoot(m, 'dirtball', shot.angle, shot.power);
  assert.equal(t.x, x0);
  assert.equal(t.y, y0, 'tank was not lifted to the new surface');
  assert.equal(bodyOverlapsSolid(m, t), true, 'tank is inside dirt');
  assert.equal(supported(m, t), true);
  assert.deepEqual([m.tanks[0].score, t.score], [0, 0], 'dirt never scores');
});

test('a buried tank cannot drive and its shells burst inside the dirt', () => {
  const mk = () => { const m = practice({ seed: 22, practiceAlternate: true }); placeTank(m, 1, m.tanks[0].x + 260); return m; };
  const shot = directShot(mk, 'dirtball', 1);
  const m = mk();
  shoot(m, 'dirtball', shot.angle, shot.power); // buries tank 1; practiceAlternate -> tank 1's turn
  assert.equal(m.turn, 1);
  assert.equal(m.move(-1), false, 'buried tank cannot move');
  assert.equal(m.move(1), false);
  const solidBefore = countSolid(m);
  const r = shoot(m, 'single_shot', 135, 60);
  assert.ok(countSolid(m) < solidBefore, 'the shot still blasted terrain');
  assert.ok(r.d[1] <= 0, 'self-damage never credits the shooter');
});

test('Mountain Mover carves a buried tank free and the tank settles on firm ground', () => {
  const mk = () => {
    const k = practice({ seed: 23 });
    placeTank(k, 1, k.tanks[0].x + 260);
    fillRect(k, k.tanks[1].x - 25, k.tanks[1].y - 20, k.tanks[1].x + 25, k.tanks[1].y + 30); // bury by hand
    return k;
  };
  assert.equal(bodyOverlapsSolid(mk(), mk().tanks[1]), true);
  let freed = false;
  for (let power = 30; power <= 100 && !freed; power++) {
    const k = mk();
    shoot(k, 'mountain_mover', 45, power);
    if (!bodyOverlapsSolid(k, k.tanks[1])) { freed = true; assert.equal(supported(k, k.tanks[1]), true); }
  }
  assert.ok(freed);
});

test('mountain mover: no points, one big hole; the rock above the hole stays (cave / overhang)', () => {
  const mk = () => {
    const m = practice({ seed: 24, terrain: 'flat' });
    placeTank(m, 0, 60);
    fillRect(m, 500, 60, 700, 399); // tall plateau block, vertical face at x=500
    return m;
  };
  let r = null;
  for (const angle of [30, 25, 20, 15, 10, 5, 0]) {
    for (let power = 60; power <= 100 && !r; power++) {
      const k = mk();
      const rr = shootDiff(k, 'mountain_mover', angle, power);
      const ys = rr.cells.map((c) => c.y);
      const inRockCells = rr.cells.filter((c) => c.x >= 505).length;
      if (inRockCells > 3000 && Math.min(...ys) > 70) r = Object.assign(rr, { m: k });
    }
    if (r) break;
  }
  assert.ok(r, 'a shot digs a big hole into the cliff face below the plateau top');
  assert.deepEqual(r.d, [0, 0]);
  assert.ok(r.cells.every((c) => c.from === 1 && c.to === 0), 'only removals');
  const inRock = r.cells.filter((c) => c.x >= 505);
  const topCell = inRock.reduce((a, c) => (c.y < a.y ? c : a), inRock[0]);
  assert.equal(solid(r.m, topCell.x, topCell.y - 3), true, 'rock above the hole is not collapsed');
  assert.equal(solid(r.m, topCell.x, topCell.y + 8), false, 'hole is air: a cave under an overhang');
});

test('overhangs are honoured by ballistics: a shell passes under a floating slab', () => {
  const m = practice({ seed: 25, terrain: 'flat' });
  placeTank(m, 0, 100);
  fillRect(m, 300, 120, 700, 150); // floating slab, nothing under it until y=280
  m.aim(0, 60); // horizontal shot at y ~ 270 passes below the slab
  m.fire(invIndex(m, 'single_shot'));
  let minY = 1e9;
  for (let i = 0; i < 40 && m.phase === 'flight'; i++) { m.step(DT); if (m.projectiles[0]) minY = Math.min(minY, m.projectiles[0].y); }
  assert.ok(minY > 150, 'projectile stayed below the slab');
  runFlight(m);
  assert.equal(solid(m, 500, 135), true, 'slab not collapsed by the explosion');
});

test('magic wall raises a thin tall wall of dirt standing on the ground', () => {
  const m = practice({ seed: 26, terrain: 'flat' });
  const r = shootDiff(m, 'magic_wall', 45, 45);
  assert.equal(r.cells.length > 150, true, 'wall cells ' + r.cells.length);
  const xs = r.cells.map((c) => c.x), ys = r.cells.map((c) => c.y);
  const width = Math.max(...xs) - Math.min(...xs) + 1;
  const height = Math.max(...ys) - Math.min(...ys) + 1;
  assert.ok(width <= 6, 'thin, width ' + width);
  assert.ok(height >= 70, 'tall, height ' + height);
  assert.deepEqual(r.d, [0, 0]);
  for (const c of r.cells) assert.equal(c.to, 1);
});

test('wall blocks a flat shot: Single Shot at 0 degrees (flat, to the right) detonates on it', () => {
  const m = practice({ seed: 27, terrain: 'flat' });
  placeTank(m, 0, 100);
  fillRect(m, 400, 150, 404, 399);
  m.aim(0, 70);
  m.fire(invIndex(m, 'single_shot'));
  runFlight(m);
  assert.ok(m.tanks[1].x > 600);
  assert.equal(solid(m, 402, 330), true);
  let carved = false;
  for (let y = 240; y < 280; y++) for (let x = 396; x < 400; x++) if (!solid(m, x, y)) carved = true;
  assert.equal(carved, true, 'blast happened at the wall');
});

test('flash blast: big score zone but terrain is untouched', () => {
  const mk = () => { const m = practice({ seed: 28 }); placeTank(m, 1, m.tanks[0].x + 260); return m; };
  const hit = findHit(mk, 'flash_blast');
  assert.ok(hit);
  const m = mk();
  const rev = m.terrain.revision;
  const before = snapshot(m);
  const r = shoot(m, 'flash_blast', hit.angle, hit.power);
  assert.ok(r.d[0] > 0);
  assert.equal(diffCells(before, m.terrain.data).length, 0);
  assert.equal(m.terrain.revision, rev);
});

test('tracer: no points, tiny crater, and a marker effect that outlives the shot', () => {
  const m = practice({ seed: 29 });
  const r = shootDiff(m, 'tracer', 45, 50);
  assert.deepEqual(r.d, [0, 0]);
  assert.ok(r.cells.length > 0 && r.cells.length < 200);
  assert.ok(m.effects.some((e) => e.type === 'marker'));
  for (let i = 0; i < 60 * 8; i++) m.step(DT);
  assert.equal(m.effects.length, 0, 'marker expires');
});

test('blasts shove tanks (kick) and they settle again; falling is free', () => {
  const mk = () => { const m = practice({ seed: 30 }); placeTank(m, 1, m.tanks[0].x + 250); return m; };
  const hit = findHit(mk, 'big_shot');
  assert.ok(hit);
  const m = mk();
  const t = m.tanks[1];
  const x0 = t.x;
  const r = shoot(m, 'big_shot', hit.angle, hit.power);
  assert.ok(Math.abs(t.x - x0) >= 3, 'tank moved ' + (t.x - x0));
  assert.equal(supported(m, t), true, 'tank came back to rest');
  assert.equal(m.tanks[1].score, 0, 'being shoved/falling costs nothing');
  assert.ok(r.d[0] > 0);
});

test('digging under a tank makes it fall to the crater floor over several ticks, no damage', () => {
  const m = practice({ seed: 31, terrain: 'flat' });
  placeTank(m, 1, 700);
  const y0 = m.tanks[1].y;
  // hand-cut a hole under tank 1 (as a blast would) and let physics run
  carveRect(m, 680, y0 + E.TANK.halfH, 720, y0 + E.TANK.halfH + 40);
  m.aim(45, 1);
  m.fire(invIndex(m, 'tracer')); // starts a flight so physics ticks are active
  let ticksFalling = 0;
  for (let i = 0; i < 600 && m.phase === 'flight'; i++) {
    const before = m.tanks[1].y;
    m.step(DT);
    if (m.tanks[1].y > before) ticksFalling++;
  }
  assert.ok(m.tanks[1].y >= y0 + 38, 'fell ' + (m.tanks[1].y - y0));
  assert.ok(ticksFalling > 5, 'fall takes time, ticks ' + ticksFalling);
  assert.equal(m.tanks[1].score, 0);
  assert.equal(supported(m, m.tanks[1]), true);
});

// =====================================================================
// Slice 5a: multi-shell, splitters, scatter, straight, beam, jump
// =====================================================================
function headingDeg(p) { return (Math.atan2(-p.vy, p.vx) * 180) / Math.PI; }
function explosions(m) { return m.effects.filter((e) => e.type === 'explosion'); }
/** Fire and collect every distinct effect object of `type` that appears during the shot. */
function collectEffects(m, id, angle, power, type) {
  m.aim(angle, power);
  m.fire(invIndex(m, id));
  const seen = new Set();
  let maxProj = m.projectiles.length;
  for (let i = 0; i < 4000 && m.phase === 'flight'; i++) {
    m.step(DT);
    for (const e of m.effects) if (e.type === type) seen.add(e);
    maxProj = Math.max(maxProj, m.projectiles.length);
  }
  assert.notEqual(m.phase, 'flight');
  return { seen: [...seen], maxProj };
}

test('3 Shot and 5 Shot launch a fan of shells at the same speed', () => {
  for (const [id, n, spread] of [['shot3', 3, 4], ['shot5', 5, 8]]) {
    const m = practice();
    m.aim(30, 70);
    m.fire(invIndex(m, id));
    assert.equal(m.projectiles.length, n, id);
    const headings = m.projectiles.map(headingDeg).sort((a, b) => a - b);
    assert.ok(Math.abs(headings[0] - (30 - spread)) < 1e-6, id + ' ' + headings[0]);
    assert.ok(Math.abs(headings[n - 1] - (30 + spread)) < 1e-6);
    for (const p of m.projectiles) assert.ok(Math.abs(Math.hypot(p.vx, p.vy) - 350) < 1e-6);
  }
});

test('3 Shot can score on a tank with several shells; each shell is worth at most 20', () => {
  const mk = () => { const m = practice({ seed: 40 }); placeTank(m, 1, m.tanks[0].x + 250); return m; };
  const hit = findHit(mk, 'shot3');
  assert.ok(hit);
  const m = mk();
  const r = shoot(m, 'shot3', hit.angle, hit.power);
  assert.ok(r.d[0] >= 1 && r.d[0] <= 60);
});

test('Fission Bomb splits into three at the top of the arc, Carpet Bomb into seven', () => {
  for (const [id, n] of [['fission_bomb', 3], ['carpet_bomb', 7]]) {
    const m = practice({ seed: 41 });
    const r = collectEffects(m, id, 30, 70, 'explosion');
    assert.equal(r.maxProj, n, id + ' projectiles after split');
    assert.equal(r.seen.length, n, id + ' blasts');
  }
});

test('a splitter fired flat (no apex) still detonates safely instead of vanishing', () => {
  const m = practice({ seed: 42 });
  const r = collectEffects(m, 'fission_bomb', 270, 30, 'explosion');
  assert.ok(r.seen.length >= 1);
});

test('Buckshot: fourteen pellets in a random cone, deterministic per seed', () => {
  const angles = () => {
    const m = practice({ seed: 43 });
    m.aim(40, 80);
    m.fire(invIndex(m, 'buckshot'));
    return m.projectiles.map((p) => headingDeg(p).toFixed(6));
  };
  const a = angles();
  assert.equal(a.length, 14);
  assert.equal(new Set(a).size > 8, true, 'pellets differ');
  assert.deepEqual(a, angles());
  const lo = Math.min(...a.map(Number)), hi = Math.max(...a.map(Number));
  assert.ok(lo >= 40 - 8 && hi <= 40 + 8, 'cone stays narrow, ' + lo + '..' + hi);
});

test('Bazooka flies dead straight (no gravity) and digs a huge crater', () => {
  const m = practice({ seed: 44, terrain: 'flat' });
  m.aim(350, 60);
  m.fire(invIndex(m, 'bazooka'));
  const p = m.projectiles[0];
  const vy0 = p.vy;
  for (let i = 0; i < 20; i++) m.step(DT);
  assert.equal(p.vy, vy0, 'no gravity');
  runFlight(m);
  const big = shootDiff(practice({ seed: 44, terrain: 'flat' }), 'bazooka', 350, 60).cells.length;
  const sml = shootDiff(practice({ seed: 44, terrain: 'flat' }), 'big_shot', 45, 40).cells.length;
  assert.ok(big > sml * 1.5, 'bazooka ' + big + ' vs big shot ' + sml);
});

test('Bazooka near-direct hit is worth close to 150 and kicks the tank far', () => {
  let best = null;
  for (let a = 10; a >= -10; a--) {
    const k = practice({ seed: 45, terrain: 'flat' });
    placeTank(k, 1, k.tanks[0].x + 300);
    const x0 = k.tanks[1].x;
    const r = shoot(k, 'bazooka', a, 80);
    if (r.d[0] > 0 && (!best || r.d[0] > best.v)) best = { a, v: r.d[0], moved: k.tanks[1].x - x0 };
  }
  assert.ok(best, 'some angle hits');
  assert.ok(best.v <= 150 && best.v >= 100, 'bazooka hit ' + best.v);
  assert.ok(best.moved >= 20, 'kicked far, moved ' + best.moved);
});

test('Laser: instant beam that ignores power, hits the first tank in line for 20', () => {
  for (const power of [1, 50, 100]) {
    const m = practice({ seed: 46, terrain: 'flat' });
    placeTank(m, 1, m.tanks[0].x + 300);
    m.tanks[1].y = m.tanks[0].y; // same height
    m.aim(0, power);
    assert.equal(m.fire(invIndex(m, 'laser')), true);
    assert.equal(m.projectiles.length, 0, 'beam is instantaneous');
    const beam = m.effects.find((e) => e.type === 'laser');
    assert.ok(beam, 'beam effect to draw');
    for (const k of ['x', 'y', 'x2', 'y2']) assert.ok(Number.isFinite(beam[k]), k);
    runFlight(m);
    assert.equal(m.tanks[0].score, 20, 'power ' + power);
  }
});

test('Laser stops at terrain: a wall in the way saves the target', () => {
  const m = practice({ seed: 47, terrain: 'flat' });
  placeTank(m, 1, m.tanks[0].x + 300);
  m.tanks[1].y = m.tanks[0].y;
  fillRect(m, m.tanks[0].x + 100, 0, m.tanks[0].x + 110, 399);
  const rev = m.terrain.revision;
  shoot(m, 'laser', 0, 50);
  assert.equal(m.tanks[0].score, 0);
  assert.ok(m.terrain.revision > rev, 'beam scorched a small hole at the wall');
  const beam = m.effects.find((e) => e.type === 'laser');
  assert.ok(beam.x2 < m.tanks[0].x + 115);
});

test('Laser fired straight down into the ground or off-map is harmless and finishes', () => {
  for (const a of [270, 180, 90]) {
    const m = practice({ seed: 48 });
    shoot(m, 'laser', a, 50);
    assert.equal(m.phase, 'aim');
  }
});

test('Jump Jets: your own tank leaps along the barrel, lands supported, no damage', () => {
  const m = practice({ seed: 49, terrain: 'flat' });
  const t = m.tanks[0];
  const x0 = t.x;
  const r = shoot(m, 'jump_jets', 45, 60);
  assert.ok(t.x > x0 + 50, 'jumped right ' + (t.x - x0));
  assert.equal(bodyOverlapsSolid(m, t), false);
  assert.equal(supported(m, t), true);
  assert.deepEqual(r.d, [0, 0]);
  const far = practice({ seed: 49, terrain: 'flat' });
  shoot(far, 'jump_jets', 45, 100);
  assert.ok(far.tanks[0].x - x0 > t.x - x0, 'more power, more distance');
  const left = practice({ seed: 49, terrain: 'flat' });
  placeTank(left, 0, 400);
  shoot(left, 'jump_jets', 135, 60);
  assert.ok(left.tanks[0].x < 400 - 50, 'leaps left');
});

test('Jump Jets over a hill lands on the far side and never inside the ground', () => {
  const m = practice({ seed: 50, terrain: 'flat' });
  placeTank(m, 0, 100);
  fillRect(m, 250, 240, 290, 399);
  shoot(m, 'jump_jets', 35, 100);
  assert.ok(m.tanks[0].x > 290, 'cleared the hill, x=' + m.tanks[0].x);
  assert.equal(bodyOverlapsSolid(m, m.tanks[0]), false);
});

test('Jump Jets cannot leave the map sideways', () => {
  const m = practice({ seed: 51, terrain: 'flat' });
  placeTank(m, 0, 30);
  shoot(m, 'jump_jets', 180, 100);
  assert.ok(m.tanks[0].x >= E.TANK.halfW);
});

// =====================================================================
// Slice 5b: rolling weapons, skipper, heatseeker
// =====================================================================
/** Fire and record, per tick, the projectile list; returns trace info. */
function trace(m, id, angle, power, maxTicks = 4000) {
  m.aim(angle, power);
  assert.equal(m.fire(invIndex(m, id)), true);
  const rec = { rolls: [], modes: new Set(), explosions: new Set(), bounces: 0, revAtBounce: [], ticks: 0, maxProj: 0 };
  let lastVy = null;
  for (let i = 0; i < maxTicks && m.phase === 'flight'; i++) {
    m.step(DT);
    rec.ticks++;
    const p = m.projectiles[0];
    rec.maxProj = Math.max(rec.maxProj, m.projectiles.length);
    if (p) {
      rec.modes.add(p.mode);
      if (p.mode === 'roll') rec.rolls.push({ x: p.x, y: p.y, dir: p.dir, speed: p.speed });
      if (lastVy !== null && lastVy > 0 && p.vy < 0 && p.mode === 'air') { rec.bounces++; rec.revAtBounce.push(m.terrain.revision); }
      lastVy = p.vy;
    }
    for (const e of m.effects) if (e.type === 'explosion') rec.explosions.add(e);
  }
  assert.notEqual(m.phase, 'flight', id + ' terminates');
  rec.last = [...rec.explosions].pop();
  return rec;
}
function groundTop(m, x) { let y = 0; while (y < H && !solid(m, x, y)) y++; return y; }

test('Cruiser rolls on after landing, in the direction it was fired, hugging the ground', () => {
  const m = practice({ seed: 60, terrain: 'flat' });
  placeTank(m, 0, 100);
  const rec = trace(m, 'cruiser', 45, 30);
  assert.ok(rec.modes.has('roll'), 'switches to roll mode');
  assert.ok(rec.rolls.length > 100, 'rolls for a while, ticks ' + rec.rolls.length);
  assert.ok(rec.rolls.every((r) => r.dir === 1));
  assert.ok(rec.rolls[rec.rolls.length - 1].x - rec.rolls[0].x > 150, 'travelled a long way');
  for (const r of rec.rolls) assert.ok(r.y >= 270 && r.y <= 282, 'ball hugs the flat ground, y=' + r.y);
  const first = rec.rolls[0], last = rec.rolls[rec.rolls.length - 1];
  assert.ok(Math.abs(last.y - first.y) < 6, 'stays on flat ground');
  assert.equal(rec.explosions.size, 1, 'one blast at the end');
});

test('Cruiser fired to the left rolls left', () => {
  const m = practice({ seed: 61, terrain: 'flat' });
  placeTank(m, 0, 700);
  const rec = trace(m, 'cruiser', 135, 30);
  assert.ok(rec.rolls.length > 50);
  assert.ok(rec.rolls.every((r) => r.dir === -1));
  assert.ok(rec.rolls[rec.rolls.length - 1].x < rec.rolls[0].x - 100);
});

test('a rolling Cruiser bursts on contact with a tank for its full 20 points', () => {
  const m = practice({ seed: 62, terrain: 'flat' });
  placeTank(m, 0, 100);
  placeTank(m, 1, 400);
  const rec = trace(m, 'cruiser', 45, 30);
  assert.ok(rec.modes.has('roll'));
  assert.equal(m.tanks[0].score, 20);
  assert.ok(rec.last.x > 380 && rec.last.x < 420, 'burst at the tank, x=' + rec.last.x);
});

function hillTerrain(m) {
  // 45 degree ramp x=240..260 up to 20 px, plateau to 320, then a 20 px cliff
  const base = groundTop(m, 100);
  for (let x = 240; x <= 320; x++) {
    const h = Math.min(20, x - 240);
    fillRect(m, x, base - h, x, base);
  }
  return base;
}

test('Cruiser climbs hills, Roller loses momentum and stops at the foot of one', () => {
  const run = (id) => {
    const m = practice({ seed: 63, terrain: 'flat' });
    placeTank(m, 0, 100);
    hillTerrain(m);
    return trace(m, id, 45, 30);
  };
  const cr = run('cruiser'), ro = run('roller');
  assert.ok(cr.last.x > 300, 'cruiser went over, burst at x=' + cr.last.x);
  assert.ok(ro.last.x < 262, 'roller stalled on/before the ramp, burst at x=' + ro.last.x);
});

test('Roller always rolls downhill, whichever way it was fired', () => {
  // ground rises to the right between x=300..520, so downhill is LEFT
  const mk = () => {
    const m = practice({ seed: 64, terrain: 'flat' });
    placeTank(m, 0, 100);
    for (let x = 300; x <= 520; x++) {
      const top = 330 - Math.floor((x - 300) * 0.4);
      if (top > 281) carveRect(m, x, 270, x, top - 1);
      else fillRect(m, x, top, x, 400);
    }
    return m;
  };
  let tested = false;
  for (let power = 40; power <= 90 && !tested; power++) {
    const m = mk();
    const rec = trace(m, 'roller', 45, power);
    const r0 = rec.rolls[0];
    if (r0 && r0.x > 330 && r0.x < 500) {
      tested = true;
      assert.equal(r0.dir, -1, 'rolls toward lower ground');
      assert.ok(rec.rolls[rec.rolls.length - 1].x < r0.x);
    }
  }
  assert.ok(tested, 'found a shot landing on the slope');
});

test('Mega Cruiser and Heavy Roller are heavier: bigger blast and more points than their light versions', () => {
  const w = Object.fromEntries(E.WEAPONS.map((x) => [x.id, x]));
  assert.ok(w.mega_cruiser.points > w.cruiser.points && w.mega_cruiser.blast > w.cruiser.blast);
  assert.ok(w.heavy_roller.points > w.roller.points && w.heavy_roller.blast > w.roller.blast);
});

test('a roller that rolls off a cliff becomes airborne again and keeps going', () => {
  const m = practice({ seed: 65, terrain: 'flat' });
  placeTank(m, 0, 100);
  carveRect(m, 300, 0, 400, 399);
  fillRect(m, 300, 340, 400, 399); // a 60 px deep step down at x=300
  const rec = trace(m, 'cruiser', 45, 30);
  assert.ok(rec.modes.has('roll') && rec.modes.has('air'));
  assert.ok(rec.last.x > 300, 'went over the edge');
});

test('Skipper ricochets off flat ground three times before it bursts', () => {
  const m = practice({ seed: 66, terrain: 'flat' });
  placeTank(m, 0, 100);
  const rev0 = m.terrain.revision;
  const rec = trace(m, 'skipper', 45, 60);
  assert.equal(rec.bounces, 3);
  assert.ok(rec.revAtBounce.every((r) => r === rev0), 'no terrain damage until the final burst');
  assert.equal(rec.explosions.size, 1);
  assert.ok(m.terrain.revision > rev0);
});

test('Skipper hops over a ridge that stops an ordinary shell', () => {
  const mk = () => {
    const m = practice({ seed: 67, terrain: 'flat' });
    placeTank(m, 0, 100);
    fillRect(m, 300, 255, 304, 399); // a 25 px high thin ridge
    return m;
  };
  const a = mk();
  const ra = trace(a, 'skipper', 62, 36);
  const b = mk();
  const rb = trace(b, 'single_shot', 62, 36);
  assert.ok(ra.last.x !== rb.last.x);
});

test('Heatseeker homes only when near the enemy: far away it flies exactly like a Single Shot', () => {
  const posAfter = (id) => {
    const m = practice({ seed: 68, terrain: 'flat' });
    placeTank(m, 1, 900);
    m.aim(45, 55);
    m.fire(invIndex(m, id));
    for (let i = 0; i < 25; i++) m.step(DT);
    return [m.projectiles[0].x, m.projectiles[0].y];
  };
  assert.deepEqual(posAfter('heatseeker'), posAfter('single_shot'));
});

test('Heatseeker steers onto a tank the same aim would miss; Single Shot at that aim scores nothing', () => {
  const base = () => { const m = practice({ seed: 69, terrain: 'flat' }); placeTank(m, 0, 100); placeTank(m, 1, 900); return m; };
  const probe = base();
  const rp = trace(probe, 'single_shot', 45, 55);
  const landX = rp.last.x;
  const scenario = (id, dist) => {
    const m = base();
    placeTank(m, 1, Math.round(landX) + dist);
    return shoot(m, id, 45, 55).d[0];
  };
  for (const dist of [50, 70, 90]) {
    assert.equal(scenario('single_shot', dist), 0, 'single shot misses at +' + dist);
    assert.ok(scenario('heatseeker', dist) > 0, 'heatseeker hits at +' + dist);
  }
  assert.equal(scenario('heatseeker', 400), 0, 'no homing from far away');
});

test('Heatseeker does not home on its own tank', () => {
  const m = practice({ seed: 70, terrain: 'flat' });
  placeTank(m, 1, 900);
  const r = shoot(m, 'heatseeker', 90, 35); // fired straight up, comes back down next to its own tank
  assert.ok(r.d[0] <= 0);
});

// =====================================================================
// Slice 5c: drill, chain reaction, tunnel, meteors, mud pie, napalm
// =====================================================================
function blastsOf(m, id, angle, power, extra) {
  const r = collectEffects(m, id, angle, power, 'explosion');
  return r.seen;
}

test('tank geometry constants match the documented sprite contract', () => {
  assert.deepEqual({ ...E.TANK }, { halfW: 10, halfH: 6, hitR: 11, baseHalf: 10, pivotDY: -6, muzzle: 21 });
});

test('Jackhammer: five consecutive blasts, each deeper than the last, drilling into the ground', () => {
  const m = practice({ seed: 80, terrain: 'flat' });
  const seen = blastsOf(m, 'jackhammer', 45, 45);
  assert.equal(seen.length, 5);
  const ys = seen.map((e) => e.y);
  for (let i = 1; i < 5; i++) assert.ok(ys[i] > ys[i - 1] + 5, 'blast ' + i + ' deeper: ' + ys.join(','));
  const w = E.WEAPONS.find((x) => x.id === 'jackhammer');
  assert.equal(w.points, 10);
});

test('Jackhammer scores 10 per blast on a tank in the drill path', () => {
  const m = practice({ seed: 81, terrain: 'flat' });
  placeTank(m, 1, m.tanks[0].x + 250);
  const hit = findHit(() => { const k = practice({ seed: 81, terrain: 'flat' }); placeTank(k, 1, k.tanks[0].x + 250); return k; }, 'jackhammer');
  assert.ok(hit);
  const r = shoot(m, 'jackhammer', hit.angle, hit.power);
  assert.ok(r.d[0] >= 1 && r.d[0] <= 50, 'score ' + r.d[0]);
});

test('Chain Reaction: 1 + 2 + 4 + 8 blasts spreading near the impact, deterministic', () => {
  const run = () => {
    const m = practice({ seed: 82, terrain: 'flat' });
    return blastsOf(m, 'chain_reaction', 45, 50).map((e) => [Math.round(e.x), Math.round(e.y)]);
  };
  const a = run();
  assert.equal(a.length, 15);
  assert.deepEqual(a, run());
  const [x0, y0] = a[0];
  for (const [x, y] of a) assert.ok(Math.hypot(x - x0, y - y0) <= 46 * 3 + 2, 'stays near impact');
  const spread = Math.max(...a.map(([x, y]) => Math.hypot(x - x0, y - y0)));
  assert.ok(spread > 40, 'actually spreads, ' + spread);
});

test('Chain Reaction near a tank hits it repeatedly and self-hits are penalised', () => {
  const m = practice({ seed: 83, terrain: 'flat' });
  const r = shoot(m, 'chain_reaction', 90, 30); // up and back down on top of oneself
  assert.ok(r.d[0] < 0, 'self hits ' + r.d[0]);
  let best = 0;
  for (let power = 30; power <= 100; power++) {
    const k = practice({ seed: 83, terrain: 'flat' });
    placeTank(k, 1, k.tanks[0].x + 250);
    best = Math.max(best, shoot(k, 'chain_reaction', 45, power).d[0]);
  }
  assert.ok(best >= 24, 'chain blasts add up on a tank near the impact: best ' + best);
});

test('Flying Digger tunnels a long narrow shaft', () => {
  const m = practice({ seed: 84, terrain: 'flat' });
  const r = shootDiff(m, 'flying_digger', 60, 55);
  assert.ok(r.cells.length > 300);
  const ys = r.cells.map((c) => c.y);
  const depth = Math.max(...ys) - Math.min(...ys);
  assert.ok(depth >= 40, 'depth ' + depth);
});

test('Meteor Shower: ten meteors fall one after another near the impact point', () => {
  const m = practice({ seed: 85, terrain: 'flat' });
  const r = collectEffects(m, 'meteor_shower', 45, 50, 'explosion');
  assert.equal(r.seen.length, 10);
  const xs = r.seen.map((e) => e.x);
  assert.ok(Math.max(...xs) - Math.min(...xs) > 30, 'spread over an area');
  const t0 = r.seen.length;
  assert.equal(t0, 10);
});

test('Mud Pie throws many dirtballs: lots of dirt, no points', () => {
  const m = practice({ seed: 86, terrain: 'flat' });
  const r = shootDiff(m, 'mud_pie', 45, 50);
  assert.ok(r.cells.length > 1200, 'dirt ' + r.cells.length);
  assert.deepEqual(r.d, [0, 0]);
  assert.ok(r.cells.every((c) => c.to === 1));
});

test('Earth Mover digs far more than Mountain Mover', () => {
  const a = shootDiff(practice({ seed: 87, terrain: 'flat' }), 'mountain_mover', 45, 50).cells.length;
  const b = shootDiff(practice({ seed: 87, terrain: 'flat' }), 'earth_mover', 45, 50).cells.length;
  assert.ok(b > a * 2, 'earth ' + b + ' vs mountain ' + a);
});

test('Napalm: liquid fire effects fall, pool, burn for a while and then burn out', () => {
  const m = practice({ seed: 88, terrain: 'flat' });
  m.aim(45, 50);
  m.fire(invIndex(m, 'napalm'));
  let peak = 0, ticks = 0;
  for (; ticks < 4000 && m.phase === 'flight'; ticks++) {
    m.step(DT);
    peak = Math.max(peak, m.effects.filter((e) => e.type === 'fire').length);
  }
  assert.ok(peak >= 20, 'flames ' + peak);
  assert.ok(ticks > 90, 'keeps the shot open while burning, ticks ' + ticks);
  assert.ok(ticks < 60 * 8);
  assert.equal(m.effects.filter((e) => e.type === 'fire').length, 0);
  assert.equal(m.phase, 'aim');
});

test('Napalm flows downhill along the surface', () => {
  const mk = () => {
    const m = practice({ seed: 89, terrain: 'flat' });
    placeTank(m, 0, 100);
    for (let x = 300; x <= 520; x++) {
      const top = 330 - Math.floor((x - 300) * 0.4); // rises to the right: downhill is left
      if (top > 281) carveRect(m, x, 270, x, top - 1); else fillRect(m, x, top, x, 400);
    }
    return m;
  };
  let tested = false;
  for (let power = 45; power <= 90 && !tested; power++) {
    const m = mk();
    m.aim(45, power);
    m.fire(invIndex(m, 'napalm'));
    let impactX = null, endX = null;
    for (let i = 0; i < 4000 && m.phase === 'flight'; i++) {
      m.step(DT);
      const f = m.effects.filter((e) => e.type === 'fire');
      if (f.length >= 20) {
        const mean = f.reduce((a, e) => a + e.x, 0) / f.length;
        if (impactX === null) impactX = mean;
        endX = mean;
      }
    }
    if (impactX !== null && impactX > 340 && impactX < 480) {
      tested = true;
      assert.ok(endX < impactX - 5, 'flames drifted left/downhill: ' + impactX + ' -> ' + endX);
    }
  }
  assert.ok(tested);
});

test('Napalm burns a tank it lands on for repeated points; a tank far away is untouched', () => {
  const mk = () => { const m = practice({ seed: 90, terrain: 'flat' }); placeTank(m, 1, m.tanks[0].x + 250); return m; };
  const hit = findHit(mk, 'napalm');
  assert.ok(hit, 'napalm can score');
  const m = mk();
  const r = shoot(m, 'napalm', hit.angle, hit.power);
  assert.ok(r.d[0] >= 3 && r.d[0] <= 90, 'burn score ' + r.d[0]);
  const far = practice({ seed: 90, terrain: 'flat' });
  placeTank(far, 1, 900);
  assert.equal(shoot(far, 'napalm', 45, 50).d[0], 0);
});

// =====================================================================
// Slice 6: CPU shot search, every weapon terminates, invariants
// =====================================================================
function stateKey(m) {
  return JSON.stringify({ s: m.tanks.map((t) => [t.x, t.y, t.angle, t.power, t.score, t.moves, t.inventory.length]),
    rev: m.terrain.revision, ph: m.phase, turn: m.turn, sh: m.shotsTaken, eff: m.effects.length, proj: m.projectiles.length });
}

test('suggestShot returns a legal {angle,power,weaponIndex} and never mutates the match', () => {
  const m = E.createMatch({ seed: 100, terrain: 'mountain' });
  draftAll(m);
  const before = stateKey(m);
  const hash = Buffer.from(m.terrain.data).toString('base64');
  const s = m.suggestShot(5);
  assert.equal(stateKey(m), before);
  assert.equal(Buffer.from(m.terrain.data).toString('base64'), hash);
  assert.ok(Number.isInteger(s.angle) && s.angle >= 0 && s.angle <= 359, 'angle ' + s.angle);
  assert.ok(Number.isInteger(s.power) && s.power >= 0 && s.power <= 100);
  assert.ok(Number.isInteger(s.weaponIndex) && s.weaponIndex >= 0 && s.weaponIndex < m.tanks[0].inventory.length);
  assert.equal(m.aim(s.angle, s.power), true);
  assert.equal(m.fire(s.weaponIndex), true);
});

test('suggestShot is null outside the aim phase and clamps absurd levels', () => {
  const d = E.createMatch({ seed: 100 });
  assert.equal(d.suggestShot(5), null);
  const m = practice({ seed: 101 });
  for (const lvl of [undefined, NaN, -5, 99, 'x']) assert.ok(m.suggestShot(lvl), String(lvl));
});

test('level 10 CPU puts a real shot on the enemy over open ground', () => {
  let hits = 0, tries = 0;
  for (let seed = 110; seed < 116; seed++) {
    const m = E.createMatch({ seed, terrain: 'flat' });
    draftAll(m);
    const s = m.suggestShot(10);
    const r = (() => { m.aim(s.angle, s.power); const id = m.tanks[0].inventory[s.weaponIndex]; m.fire(s.weaponIndex); runFlight(m); return id; })();
    tries++;
    if (m.tanks[0].score > 0) hits++;
    void r;
  }
  assert.ok(hits >= 4, 'level-10 CPU scored on ' + hits + '/' + tries + ' opening shots');
});

test('level 10 CPU shoots over a mountain that blocks the direct line (terrain-aware simulation)', () => {
  let scored = 0;
  for (let seed = 120; seed < 125; seed++) {
    const m = E.createMatch({ seed, terrain: 'mountain' });
    draftAll(m);
    const s = m.suggestShot(10);
    m.aim(s.angle, s.power);
    m.fire(s.weaponIndex);
    runFlight(m);
    if (m.tanks[0].score > 0) scored++;
  }
  assert.ok(scored >= 2, 'scored ' + scored + '/5');
});

test('CPU never picks a shot that its own simulation says hurts itself', () => {
  for (let seed = 130; seed < 134; seed++) {
    const m = E.createMatch({ seed, terrain: 'valley' });
    draftAll(m);
    const s = m.suggestShot(10);
    m.aim(s.angle, s.power);
    m.fire(s.weaponIndex);
    runFlight(m);
    assert.ok(m.tanks[0].score >= 0, 'seed ' + seed + ' score ' + m.tanks[0].score);
  }
});

test('weaker CPU levels are less accurate than level 10 on average and the choice is deterministic', () => {
  const total = (level) => {
    let sum = 0;
    for (let seed = 140; seed < 146; seed++) {
      const m = E.createMatch({ seed, terrain: 'flat' });
      draftAll(m);
      const s = m.suggestShot(level);
      m.aim(s.angle, s.power);
      m.fire(s.weaponIndex);
      runFlight(m);
      sum += m.tanks[0].score;
    }
    return sum;
  };
  const hi = total(10), lo = total(1);
  assert.ok(hi > lo, 'level 10 ' + hi + ' vs level 1 ' + lo);
  assert.equal(total(3), total(3));
});

test('a full CPU-vs-CPU match runs to completion with legal moves only', () => {
  for (const terrain of ['mountain', 'random']) {
    const m = E.createMatch({ seed: 160, terrain });
    draftAll(m);
    let guard = 0;
    while (m.phase === 'aim' && guard++ < 25) {
      const s = m.suggestShot(m.turn === 0 ? 8 : 4);
      assert.equal(m.aim(s.angle, s.power), true);
      assert.equal(m.fire(s.weaponIndex), true);
      runFlight(m);
    }
    assert.equal(m.phase, 'done', terrain);
    assert.equal(m.shotsTaken, 20);
    for (const t of m.tanks) assert.equal(supported(m, t), true);
  }
});

test('every weapon terminates from many aims, leaves tanks supported and bounded effect lists', () => {
  const caps = { projectiles: E.PHYS.MAX_PROJECTILES, effects: E.PHYS.MAX_EFFECTS, messages: E.PHYS.MAX_MESSAGES };
  for (const w of E.WEAPONS) {
    for (const terrain of ['mountain', 'valley', 'flat']) {
      for (const [angle, power] of [[45, 60], [0, 100], [90, 50], [250, 40], [135, 80], [315, 30], [30, 0]]) {
        const m = practice({ seed: 170, terrain, practiceAlternate: true });
        const idx = invIndex(m, w.id, 0);
        m.aim(angle, power);
        assert.equal(m.fire(idx), true);
        let n = 0;
        while (m.phase === 'flight' && n < E.PHYS.MAX_FLIGHT_TICKS + 10) {
          m.step(DT);
          n++;
          assert.ok(m.projectiles.length <= caps.projectiles, w.id + ' projectiles');
          assert.ok(m.effects.length <= caps.effects, w.id + ' effects');
          assert.ok(m.messages.length <= caps.messages, w.id + ' messages');
        }
        assert.equal(m.phase, 'aim', w.id + ' ' + terrain + ' ' + angle + '/' + power + ' ended');
        for (const t of m.tanks) {
          assert.ok(Number.isFinite(t.x) && Number.isFinite(t.y) && t.x >= 0 && t.x < W && t.y > 0 && t.y < H, w.id + ' tank finite');
          assert.equal(supported(m, t), true, w.id + ' supported');
        }
        assert.equal(m.projectiles.length, 0, w.id + ' projectiles drained');
      }
    }
  }
});

test('a full 20-shot match with every weapon type in rotation keeps score arithmetic honest', () => {
  const m = E.createMatch({ seed: 180, terrain: 'random' });
  draftAll(m);
  const delta = [0, 0];
  for (let s = 0; s < 20; s++) {
    const t0 = m.tanks.map((t) => t.score);
    m.aim((s * 37) % 360, 30 + ((s * 13) % 70));
    m.fire(0);
    runFlight(m);
    m.tanks.forEach((t, i) => { delta[i] += t.score - t0[i]; });
    for (const g of m.messages) assert.match(g.text, /^[+-]\d+$/);
  }
  assert.deepEqual(delta, m.tanks.map((t) => t.score));
  assert.equal(m.phase, 'done');
});

test('malformed calls never throw and never corrupt state', () => {
  const m = E.createMatch({ seed: 190 });
  const junk = [undefined, null, NaN, Infinity, -Infinity, '5', {}, [], true, () => 0, -1, 1e9, 0.5];
  for (const a of junk) {
    assert.doesNotThrow(() => { m.choose(a); m.aim(a, a); m.move(a); m.fire(a); m.step(a); m.suggestShot(a); });
  }
  assert.equal(m.phase, 'draft');
  assert.equal(m.tanks[0].inventory.length, 0);
  draftAll(m);
  for (const a of junk) assert.doesNotThrow(() => { m.aim(a, a); m.move(a); m.fire(a); m.step(a); m.randomizeDraft(); m.choose(a); });
  for (const t of m.tanks) {
    assert.ok(Number.isInteger(t.angle) && t.angle >= 0 && t.angle < 360);
    assert.ok(t.power >= 0 && t.power <= 100);
  }
});

test('a huge dt cannot stall the page: bounded ticks per call', () => {
  const m = practice({ seed: 191 });
  m.aim(45, 100);
  m.fire(invIndex(m, 'napalm'));
  const t0 = Date.now();
  m.step(1e6);
  assert.ok(Date.now() - t0 < 500);
});

test('per-player angle and power persist across turns', () => {
  const m = E.createMatch({ seed: 192, terrain: 'flat' });
  draftAll(m);
  m.aim(77, 66);
  m.fire(0);
  runFlight(m);
  assert.equal(m.turn, 1);
  m.aim(280, 44);
  m.fire(0);
  runFlight(m);
  assert.equal(m.turn, 0);
  assert.equal(m.tanks[0].angle, 77);
  assert.equal(m.tanks[0].power, 66);
  assert.equal(m.tanks[1].angle, 280);
  assert.equal(m.tanks[1].power, 44);
});

test('browser global is registered when window exists', () => {
  const vm = require('node:vm');
  const fs = require('node:fs');
  const src = fs.readFileSync(path.join(__dirname, '..', 'docs', 'js', 'tanks-engine.js'), 'utf8');
  const win = {};
  vm.runInNewContext(src, { window: win });
  assert.equal(typeof win.ARK_TANKS_ENGINE.createMatch, 'function');
  assert.equal(win.ARK_TANKS_ENGINE.W, 960);
});
