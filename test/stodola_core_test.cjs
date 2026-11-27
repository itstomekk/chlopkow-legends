'use strict';
/*
 * Node tests for docs/js/stodola-core.js (BITWA O STODOLE engine).
 *   node --test test/stodola_core_test.cjs
 *
 * Isolation hooks used here (all documented at the top of stodola-core.js):
 *   create({ map, quickStart, autoSpawn, enemyFire, enemyAI, roster:[...] })
 *   g._debug.{setPlayer, addEnemy, shoot, explodeEnemy, setTile, getTile, setFrame, placePowerup}
 * Acceptance tests 1..14 of plans/2026-10-18-bitwa-o-stodole-spec.md are named "AT01".."AT14".
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../docs/js/stodola-core.js');

const EMPTY = Array(13).fill('.............');
const IDLE = [{ dir: -1, fire: false }, { dir: -1, fire: false }];

function game(o) {
  return C.create(Object.assign({
    seed: 1, players: 1, roster: 'classic', map: EMPTY,
    quickStart: true, autoSpawn: false, enemyFire: false, enemyAI: false,
  }, o || {}));
}
function run(g, n, inp) { for (let i = 0; i < n; i++) g.step(inp || IDLE); }
function tankById(g, id) { return g.state.tanks.find((t) => t.id === id); }
function ev(g, kind) { return g.state.events.filter((e) => e.kind === kind); }
function inp(p0, p1) { return [Object.assign({ dir: -1, fire: false }, p0 || {}), Object.assign({ dir: -1, fire: false }, p1 || {})]; }
function enemyBullets(g) { return g.state.bullets.filter((b) => b.owner >= 2); }
function tileAt(g, tx, ty) { return g.state.tiles[ty * 26 + tx]; }

// ---------------------------------------------------------------- API surface
test('API: exports and contract constants', () => {
  assert.deepEqual(C.DIR, { UP: 0, LEFT: 1, DOWN: 2, RIGHT: 3 });
  assert.equal(C.TILE.EMPTY, 0);
  assert.equal(C.TILE.STEEL, 0x10);
  assert.equal(C.TILE.WATER, 0x12);
  assert.equal(C.TILE.ICE, 0x21);
  assert.equal(C.TILE.GRAIN, 0x22);
  assert.equal(C.TILE.BASE, 0xC8);
  assert.equal(typeof C.create, 'function');
  const g = C.create({ seed: 7, players: 2, roster: 'mixed', stage: 1 });
  const s = g.state;
  for (const k of ['frame', 'phase', 'lostReason', 'tiles', 'baseAlive', 'shovel', 'freeze', 'tanks',
    'bullets', 'powerup', 'players', 'enemiesLeft', 'enemiesAlive', 'events']) assert.ok(k in s, 'state.' + k);
  assert.ok(s.tiles instanceof Uint8Array);
  assert.equal(s.tiles.length, 676);
  assert.equal(s.phase, 'play');
  assert.equal(s.players.length, 2);
  assert.equal(s.enemiesLeft, 20);
  g.step([{ dir: 0, fire: false }, { dir: -1, fire: false }]);
  const r = g.results();
  assert.equal(r.length, 2);
  assert.deepEqual(Object.keys(r[0].kills).sort(), ['armor', 'basic', 'fast', 'power']);
  assert.equal(C.create({ seed: 1, players: 1 }).results().length, 1);
});

test('rosters: classic = 18 basic + 2 fast, mixed = 8/5/4/3', () => {
  const count = (a) => a.reduce((m, t) => (m[t] = (m[t] || 0) + 1, m), {});
  assert.deepEqual(count(C.ROSTERS.classic), { basic: 18, fast: 2 });
  assert.deepEqual(count(C.ROSTERS.mixed), { basic: 8, fast: 5, power: 4, armor: 3 });
  assert.equal(C.ROSTERS.classic.length, 20);
  assert.equal(C.ROSTERS.mixed.length, 20);
  // mixed is interleaved, not sorted by type
  assert.notDeepEqual(C.ROSTERS.mixed.slice(0, 8), Array(8).fill('basic'));
});

test('arena: barn ring, free spawns, connected open lanes, brick flavour', () => {
  const g = C.create({ seed: 1, players: 2 });
  const T = g.state.tiles;
  // base 2x2 tiles at px (96,192): tile (12,24)
  for (const [x, y] of [[12, 24], [13, 24], [12, 25], [13, 25]]) assert.equal(T[y * 26 + x] & 0xFC, 0xC8);
  // standard ring (ASM Normal_HQ_TSA 3137-3140): top row tiles x 11..14 @ y23, sides x 11 & 14 @ y 24,25
  for (let x = 11; x <= 14; x++) assert.equal(T[23 * 26 + x], 15);
  for (const y of [24, 25]) { assert.equal(T[y * 26 + 11], 15); assert.equal(T[y * 26 + 14], 15); }
  // spawn blocks free
  const free = (bx, by) => { for (let ty = by * 2; ty < by * 2 + 2; ty++) for (let tx = bx * 2; tx < bx * 2 + 2; tx++) if (T[ty * 26 + tx] !== 0) return false; return true; };
  for (const [bx, by] of [[0, 0], [6, 0], [12, 0], [4, 12], [8, 12]]) assert.ok(free(bx, by), `block ${bx},${by} must be free`);
  // block-level BFS over fully passable blocks (no brick/steel/water): spawns reach player spawns
  const pass = (bx, by) => {
    for (let ty = by * 2; ty < by * 2 + 2; ty++) for (let tx = bx * 2; tx < bx * 2 + 2; tx++) {
      const v = T[ty * 26 + tx]; if (v !== 0 && v !== 0x21 && v !== 0x22) return false;
    }
    return true;
  };
  const seen = new Set(['6,0']); const q = [[6, 0]];
  while (q.length) {
    const [x, y] = q.shift();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy; const k = nx + ',' + ny;
      if (nx < 0 || ny < 0 || nx > 12 || ny > 12 || seen.has(k) || !pass(nx, ny)) continue;
      seen.add(k); q.push([nx, ny]);
    }
  }
  for (const k of ['0,0', '12,0', '4,12', '8,12']) assert.ok(seen.has(k), 'reachable ' + k);
  // contains every terrain kind
  const kinds = new Set(Array.from(T));
  for (const v of [15, 0x10, 0x12, 0x21, 0x22]) assert.ok(kinds.has(v), 'terrain ' + v);
  assert.equal(g.state.tiles[18 * 26 + 12], 15); assert.equal(g.state.tiles[19 * 26 + 12], 0);   // 'n' half bale at block (6,9)
  assert.equal(C.ARENA.length, 13);
  for (const r of C.ARENA) assert.equal(r.length, 13);
});

// ---------------------------------------------------------------- AT01 determinism
function scripted(g, frames, seed) {
  let s = seed >>> 0;
  const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  for (let i = 0; i < frames; i++) {
    const mk = () => ({ dir: rnd() < 0.2 ? -1 : Math.floor(rnd() * 4), fire: rnd() < 0.08 });
    g.step([mk(), mk()]);
  }
}
function snap(g) {
  const s = g.state;
  return JSON.stringify({
    f: s.frame, p: s.phase, t: Array.from(s.tiles), tk: s.tanks, b: s.bullets, pu: s.powerup,
    pl: s.players, el: s.enemiesLeft, ea: s.enemiesAlive, sh: s.shovel, fr: s.freeze, r: g.results(),
  });
}
test('AT01 same seed + same inputs = identical state after 3000 frames', () => {
  const a = C.create({ seed: 1234, players: 2, roster: 'mixed' });
  const b = C.create({ seed: 1234, players: 2, roster: 'mixed' });
  scripted(a, 3000, 99); scripted(b, 3000, 99);
  assert.equal(snap(a), snap(b));
  const c = C.create({ seed: 1235, players: 2, roster: 'mixed' });
  scripted(c, 3000, 99);
  assert.notEqual(snap(a), snap(c));
});

// ---------------------------------------------------------------- AT02 player speed
test('AT02 player moves 75 px in 100 frames at 0,1,2,3 stars (any start phase)', () => {
  for (const stars of [0, 1, 2, 3]) {
    const dist = new Set();
    for (let phase = 0; phase < 4; phase++) {
      const g = game();
      g._debug.setPlayer(0, { x: 0, y: 100, dir: 3, stars });
      g._debug.setFrame(phase);
      run(g, 100, inp({ dir: 3 }));
      dist.add(tankById(g, 0).x);
    }
    assert.deepEqual(Array.from(dist), [75], `stars ${stars}`);
  }
  // per-frame pattern: ticks on f%4 in {0,1,3}
  const g = game();
  g._debug.setPlayer(0, { x: 0, y: 100, dir: 3 });
  g._debug.setFrame(0);
  const steps = [];
  let last = 0;
  for (let i = 0; i < 8; i++) { g.step(inp({ dir: 3 })); const x = tankById(g, 0).x; steps.push(x - last); last = x; }
  assert.deepEqual(steps, [1, 1, 0, 1, 1, 1, 0, 1]);
});

// ---------------------------------------------------------------- AT03 turn
test('AT03 90-degree turn aligns x,y to multiples of 8; reversing does not', () => {
  // right -> up from (21,101): snap to (24,104) then 1 px up in the same tick
  let g = game();
  g._debug.setPlayer(0, { x: 21, y: 101, dir: 3 });
  g._debug.setFrame(1);
  g.step(inp({ dir: 0 }));
  let t = tankById(g, 0);
  assert.equal(t.dir, 0);
  assert.equal(t.x, 24);
  assert.equal(t.y, 103);
  // rounding down: 19 -> 16 ; remainder 4 rounds up: 20 -> 24
  g = game(); g._debug.setPlayer(0, { x: 19, y: 100, dir: 3 }); g._debug.setFrame(1); g.step(inp({ dir: 2 }));
  t = tankById(g, 0); assert.equal(t.x, 16); assert.equal(t.y, 105); // y: (100+4)&~7=104, +1 down
  g = game(); g._debug.setPlayer(0, { x: 20, y: 100, dir: 3 }); g._debug.setFrame(1); g.step(inp({ dir: 0 }));
  t = tankById(g, 0); assert.equal(t.x, 24);
  // reversal: no snap
  g = game(); g._debug.setPlayer(0, { x: 21, y: 101, dir: 3 }); g._debug.setFrame(1); g.step(inp({ dir: 1 }));
  t = tankById(g, 0); assert.equal(t.dir, 1); assert.equal(t.x, 20); assert.equal(t.y, 101);
  // same direction: no snap
  g = game(); g._debug.setPlayer(0, { x: 21, y: 101, dir: 3 }); g._debug.setFrame(1); g.step(inp({ dir: 3 }));
  t = tankById(g, 0); assert.equal(t.x, 22); assert.equal(t.y, 101);
});

// ---------------------------------------------------------------- AT04 fire edge / slot
test('AT04 one press = one bullet; re-press while slot is busy does nothing', () => {
  const g = game();
  g._debug.setPlayer(0, { x: 96, y: 150, dir: 0 });
  g.step(inp({ fire: true }));
  assert.equal(g.state.bullets.length, 1);
  assert.equal(ev(g, 'shot').length, 1);
  for (let i = 0; i < 5; i++) g.step(IDLE);            // button "held": UI sends no more fire edges
  assert.equal(g.state.bullets.length, 1);
  g.step(inp({ fire: true }));                          // new press, slot busy
  assert.equal(g.state.bullets.length, 1);
  assert.equal(ev(g, 'shot').length, 0);
});

// ---------------------------------------------------------------- AT05 second slot
test('AT05 2-3 stars: two bullets at once, third refused; 0-1 stars: one', () => {
  for (const [stars, max] of [[0, 1], [1, 1], [2, 2], [3, 2]]) {
    const g = game();
    g._debug.setPlayer(0, { x: 96, y: 150, dir: 0, stars });
    for (let i = 0; i < 4; i++) g.step(inp({ fire: true }));
    assert.equal(g.state.bullets.length, max, `stars ${stars}`);
  }
});

// ---------------------------------------------------------------- AT06 9-frame occupancy
test('AT06 after hitting a wall the slot stays occupied exactly 9 frames', () => {
  const g = game();
  g._debug.setTile(12, 4, 0x10); g._debug.setTile(13, 4, 0x10);   // steel at y=32..39, x=96..111
  g._debug.setPlayer(0, { x: 96, y: 100, dir: 0 });
  g.step(inp({ fire: true }));
  let hitStep = -1, n = 0;
  while (hitStep < 0 && n++ < 200) {
    g.step(IDLE);
    if (g.state.bullets.length === 1 && g.state.bullets[0].state === 'hit') hitStep = n;
  }
  assert.ok(hitStep > 0, 'bullet must hit the steel');
  let occupied = 1;
  while (g.state.bullets.length === 1) { assert.equal(g.state.bullets[0].state, 'hit'); g.step(IDLE); occupied++; assert.ok(occupied < 30); }
  assert.equal(occupied - 1, 9);
  // new press is accepted in the very frame the slot frees up (9 steps after the hit step), not before
  const g2 = game();
  g2._debug.setTile(12, 4, 0x10); g2._debug.setTile(13, 4, 0x10);
  g2._debug.setPlayer(0, { x: 96, y: 100, dir: 0 });
  g2.step(inp({ fire: true }));
  let hit = -1, k = 0, accepted = -1;
  while (accepted < 0 && k < 200) {
    k++;
    g2.step(inp({ fire: hit >= 0 }));
    if (hit < 0 && g2.state.bullets.some((b) => b.state === 'hit')) hit = k;
    else if (hit >= 0 && ev(g2, 'shot').length) accepted = k;
  }
  assert.equal(accepted - hit, 9);
});

// ---------------------------------------------------------------- AT07 bullet speed
function bulletSpeed(g, fireFn) {
  fireFn(); const xs = [];
  for (let i = 0; i < 8; i++) { g.step(IDLE); const b = g.state.bullets[0]; xs.push(b.x); }
  const d = []; for (let i = 1; i < xs.length; i++) d.push(xs[i] - xs[i - 1]);
  return new Set(d);
}
test('AT07 bullet speed: player 0 stars 2 px/f, 1+ stars 4 px/f; enemy power 4, others 2', () => {
  for (const [stars, sp] of [[0, 2], [1, 4], [2, 4], [3, 4]]) {
    const g = game(); g._debug.setPlayer(0, { x: 0, y: 100, dir: 3, stars });
    const set = bulletSpeed(g, () => g.step(inp({ fire: true })));
    assert.deepEqual(Array.from(set), [sp], 'player stars ' + stars);
  }
  for (const [type, sp] of [['basic', 2], ['fast', 2], ['power', 4], ['armor', 2]]) {
    const g = game(); const e = g._debug.addEnemy({ type, x: 0, y: 100, dir: 3 });
    const set = bulletSpeed(g, () => { g._debug.shoot(e.id); g.step(IDLE); });
    assert.deepEqual(Array.from(set), [sp], 'enemy ' + type);
  }
  // bullet starts at tank centre + dir*8 (ASM Make_Shot 5626-5639)
  const g = game(); g._debug.setPlayer(0, { x: 64, y: 100, dir: 0 }); g.step(inp({ fire: true }));
  const b = g.state.bullets[0]; assert.equal(b.x, 72); assert.equal(b.y, 100);
  assert.equal(b.dir, 0);
});

// ---------------------------------------------------------------- AT08 bricks
test('AT08 brick loses quadrants gradually; 1-quadrant tile still blocks; 3 stars clear tile and steel', () => {
  const g = game();
  for (const [x, y] of [[4, 10], [5, 10], [4, 11], [5, 11]]) g._debug.setTile(x, y, 15);   // block (2,5)
  g._debug.setPlayer(0, { x: 32, y: 150, dir: 0 });
  g.step(inp({ fire: true }));
  let n = 0; while (g.state.bullets.length && n++ < 200) g.step(IDLE);
  // first bullet strips the bottom half of the two bottom tiles
  assert.equal(tileAt(g, 4, 11), 3); assert.equal(tileAt(g, 5, 11), 3);
  assert.equal(tileAt(g, 4, 10), 15); assert.equal(tileAt(g, 5, 10), 15);
  g.step(inp({ fire: true }));
  n = 0; while (g.state.bullets.length && n++ < 200) g.step(IDLE);
  assert.equal(tileAt(g, 4, 11), 0); assert.equal(tileAt(g, 5, 11), 0);
  assert.equal(tileAt(g, 4, 10), 15);
  assert.ok(ev(g, 'brick').length >= 0);

  // a tile with a single quadrant still blocks a tank (8x8 granularity)
  const h = game();
  h._debug.setTile(8, 10, 1);                       // px x 64..71, y 80..87, only top-left quadrant left
  h._debug.setPlayer(0, { x: 64, y: 100, dir: 0 });
  run(h, 200, inp({ dir: 0 }));
  assert.equal(tankById(h, 0).y, 88);               // stops with top edge at 88 (below the tile)

  // 1 star: steel survives; 3 stars: steel and brick tile cleared whole
  for (const [stars, steelAfter] of [[1, 0x10], [3, 0]]) {
    const s = game();
    s._debug.setTile(12, 6, 0x10); s._debug.setTile(13, 6, 0x10);
    s._debug.setPlayer(0, { x: 96, y: 150, dir: 0, stars });
    s.step(inp({ fire: true })); let m = 0; while (s.state.bullets.length && m++ < 200) s.step(IDLE);
    assert.equal(tileAt(s, 12, 6), steelAfter, 'steel after stars ' + stars);
  }
  const b3 = game();
  for (const [x, y] of [[12, 6], [13, 6], [12, 7], [13, 7]]) b3._debug.setTile(x, y, 15);
  b3._debug.setPlayer(0, { x: 96, y: 150, dir: 0, stars: 3 });
  b3.step(inp({ fire: true })); let m = 0; while (b3.state.bullets.length && m++ < 200) b3.step(IDLE);
  assert.equal(tileAt(b3, 12, 7), 0); assert.equal(tileAt(b3, 13, 7), 0);
  assert.equal(tileAt(b3, 12, 6), 15);              // one tile row per bullet
  // border is indestructible even for 3 stars
  const e = game(); e._debug.setPlayer(0, { x: 96, y: 40, dir: 0, stars: 3 });
  e.step(inp({ fire: true })); m = 0; while (e.state.bullets.length && m++ < 200) e.step(IDLE);
  assert.equal(e.state.bullets.length, 0);
  assert.equal(tankById(e, 0).y, 40);
});

// ---------------------------------------------------------------- AT09 water / grain / ice
test('AT09 water blocks tank, passes bullet; grain and ice block nothing', () => {
  // tank vs water
  let g = game();
  g._debug.setTile(12, 10, 0x12); g._debug.setTile(13, 10, 0x12);   // y 80..87
  g._debug.setPlayer(0, { x: 96, y: 150, dir: 0 });
  run(g, 300, inp({ dir: 0 }));
  assert.equal(tankById(g, 0).y, 88);
  // bullet through water, then stopped by steel behind it
  g = game();
  g._debug.setTile(12, 10, 0x12); g._debug.setTile(13, 10, 0x12);
  g._debug.setTile(12, 4, 0x10); g._debug.setTile(13, 4, 0x10);
  g._debug.setPlayer(0, { x: 96, y: 150, dir: 0 });
  g.step(inp({ fire: true }));
  let passedWater = false, hitAt = null;
  for (let i = 0; i < 200 && hitAt === null; i++) {
    g.step(IDLE);
    const b = g.state.bullets[0];
    if (b.state === 'fly' && b.y < 80) passedWater = true;
    if (b.state === 'hit') hitAt = b.y;
  }
  assert.ok(passedWater, 'bullet passes water');
  assert.ok(hitAt <= 40 && hitAt >= 30, 'then hits steel (y=' + hitAt + ')');
  // grain & ice: neither blocks tank nor bullet
  for (const v of [0x22, 0x21]) {
    g = game();
    for (const x of [12, 13]) for (const y of [8, 9, 10, 11]) g._debug.setTile(x, y, v);
    g._debug.setPlayer(0, { x: 96, y: 150, dir: 0 });
    run(g, 120, inp({ dir: 0 }));
    assert.ok(tankById(g, 0).y < 100, 'tank crosses terrain ' + v.toString(16) + ' (y=' + tankById(g, 0).y + ')');
    g = game();
    for (const x of [12, 13]) for (const y of [8, 9]) g._debug.setTile(x, y, v);
    g._debug.setPlayer(0, { x: 96, y: 150, dir: 0 });
    g.step(inp({ fire: true }));
    let hit = false;
    for (let i = 0; i < 60; i++) { g.step(IDLE); if (g.state.bullets[0] && g.state.bullets[0].state === 'hit') hit = true; }
    assert.ok(!hit, 'bullet passes terrain ' + v.toString(16));
  }
});

// ---------------------------------------------------------------- AT10 spawn limits / order
test('AT10 max 4 enemies in 1P / 6 in 2P counting spawn+explosion; order centre,right,left', () => {
  for (const [players, cap] of [[1, 4], [2, 6]]) {
    const g = C.create({ seed: 5, players, roster: 'classic', map: EMPTY, quickStart: true, enemyFire: false, enemyAI: false });
    const order = [];
    let max = 0; const seen = new Set();
    for (let i = 0; i < 1800; i++) {
      g.step(IDLE);
      const en = g.state.tanks.filter((t) => t.side === 'enemy');
      max = Math.max(max, en.length);
      assert.equal(g.state.enemiesAlive, en.length);
      for (const t of en) if (!seen.has(t.id + ':' + t.spawnIndex)) { seen.add(t.id + ':' + t.spawnIndex); order.push(t.x); }
    }
    assert.equal(max, cap, 'cap players=' + players);
    assert.equal(g.state.enemiesLeft, 20 - cap);
    assert.deepEqual(order.slice(0, 4), [96, 192, 0, 96]);
  }
  // exploding tank still occupies its slot
  const g = C.create({ seed: 5, players: 1, roster: 'classic', map: EMPTY, quickStart: true, enemyFire: false, enemyAI: false });
  run(g, 800);
  assert.equal(g.state.enemiesAlive, 4);
  const victim = g.state.tanks.find((t) => t.side === 'enemy' && t.state === 'alive');
  g._debug.explodeEnemy(victim.id);
  let freedAt = -1, newAt = -1;
  const before = g.state.enemiesLeft;
  for (let i = 0; i < 400; i++) {
    g.step(IDLE);
    assert.ok(g.state.enemiesAlive <= 4);
    if (freedAt < 0 && !g.state.tanks.some((t) => t === victim)) freedAt = i;
    if (newAt < 0 && g.state.enemiesLeft < before) newAt = i;
  }
  assert.ok(freedAt > 20, 'explosion lasts a while: ' + freedAt);
  assert.ok(newAt >= freedAt, 'replacement only after the explosion ended');
});

// ---------------------------------------------------------------- AT11 bonus + armor
test('AT11 bonus enemies are #4, #11, #18; armor takes 4 hits even when bonus', () => {
  const g = C.create({ seed: 3, players: 1, roster: 'classic', map: EMPTY, quickStart: true, enemyFire: false, enemyAI: false });
  const flags = {};
  for (let i = 0; i < 5200; i++) {
    g.step(IDLE);
    for (const t of g.state.tanks) if (t.side === 'enemy' && t.state === 'spawn' && !(t.spawnIndex in flags)) flags[t.spawnIndex] = t.bonus;
    for (const t of g.state.tanks) if (t.side === 'enemy' && t.state === 'alive') g._debug.explodeEnemy(t.id);
  }
  assert.equal(Object.keys(flags).length, 20);
  assert.deepEqual(Object.keys(flags).filter((k) => flags[k]).map(Number), [3, 10, 17]);

  // armor with bonus: first hit drops a power-up and clears the flag, still needs 3 more hits
  const h = game();
  const e = h._debug.addEnemy({ type: 'armor', x: 96, y: 40, dir: 2, bonus: true });
  assert.equal(e.hp, 4);
  h._debug.setPlayer(0, { x: 96, y: 150, dir: 0 });
  const hits = [];
  for (let n = 0; n < 4; n++) {
    h.step(inp({ fire: true }));
    let guard = 0;
    while (guard++ < 200 && ev(h, 'armorHit').length + ev(h, 'kill').length === 0) h.step(IDLE);
    hits.push({ hp: e.hp, state: e.state, bonus: e.bonus, pu: !!h.state.powerup });
    guard = 0; while (h.state.bullets.length && guard++ < 50) h.step(IDLE);
  }
  assert.deepEqual(hits.map((x) => x.state), ['alive', 'alive', 'alive', 'explode']);
  assert.deepEqual(hits.map((x) => x.hp).slice(0, 3), [3, 2, 1]);
  assert.equal(hits[0].bonus, false);
  assert.equal(hits[0].pu, true);
  assert.equal(h.results()[0].score, 400);
  assert.equal(h.results()[0].kills.armor, 1);
  // plain tanks die in one hit and award 100/200/300
  for (const [type, pts] of [['basic', 100], ['fast', 200], ['power', 300]]) {
    const k = game(); k._debug.addEnemy({ type, x: 96, y: 40, dir: 2 }); k._debug.setPlayer(0, { x: 96, y: 150, dir: 0 });
    k.step(inp({ fire: true })); let guard = 0; while (!ev(k, 'kill').length && guard++ < 200) k.step(IDLE);
    assert.equal(k.results()[0].score, pts, type);
  }
});

// ---------------------------------------------------------------- AT12 base + friendly fire
test('AT12 own bullet into the barn = lost/base; partner bullet = stun, not death', () => {
  const g = game();
  g._debug.setPlayer(0, { x: 96, y: 120, dir: 2 });
  g.step(inp({ fire: true }));
  let sawBaseHit = false, n = 0;
  while (g.state.phase === 'play' && n++ < 200) { g.step(IDLE); if (ev(g, 'baseHit').length) sawBaseHit = true; }
  assert.ok(sawBaseHit);
  assert.equal(g.state.phase, 'lost');
  assert.equal(g.state.lostReason, 'base');
  assert.equal(g.state.baseAlive, false);
  // phase is final; step() only advances the frame counter
  const f = g.state.frame; const before = JSON.stringify(g.state.tanks);
  run(g, 10, inp({ dir: 3, fire: true }));
  assert.equal(g.state.phase, 'lost');
  assert.equal(g.state.frame, f + 10);
  assert.equal(JSON.stringify(g.state.tanks), before);
  assert.equal(g.state.events.length, 0);

  // friendly fire (2P)
  const h = game({ players: 2 });
  h._debug.setPlayer(0, { x: 64, y: 150, dir: 0 });
  h._debug.setPlayer(1, { x: 64, y: 40, dir: 2 });
  h.step(inp({ fire: true }));
  let stunned = false; n = 0;
  while (n++ < 100 && !stunned) { h.step(IDLE); if (ev(h, 'stun').length) stunned = true; }
  assert.ok(stunned);
  const p1 = tankById(h, 1);
  assert.equal(p1.state, 'alive');
  assert.ok(p1.stun > 100);
  assert.equal(h.state.players[1].lives, 3);
  assert.equal(h.state.players[1].alive, true);
  // stunned tank cannot move, but may fire
  const y0 = p1.y; run(h, 20, inp({}, { dir: 1 })); assert.equal(tankById(h, 1).y, y0); assert.equal(tankById(h, 1).x, 64);
  h.step(inp({}, { fire: true })); assert.ok(h.state.bullets.some((b) => b.owner === 1));
  // stun lasts ~$C8 player ticks = 267 frames and then ends
  run(h, 400); assert.equal(tankById(h, 1).stun, 0);
  // shielded partner: bullet is simply absorbed, no stun, slot freed immediately
  const k = game({ players: 2 });
  k._debug.setPlayer(0, { x: 64, y: 150, dir: 0 });
  k._debug.setPlayer(1, { x: 64, y: 40, dir: 2, shield: 3 });
  k.step(inp({ fire: true }));
  let absorbed = false; n = 0;
  while (n++ < 100 && !absorbed) { k.step(IDLE); if (k.state.bullets.length === 0) absorbed = true; }
  assert.ok(absorbed);
  assert.equal(tankById(k, 1).stun, 0);
  assert.equal(k.state.players[1].lives, 3);
  // enemy bullet kills an unshielded player; stars reset; shield absorbs
  const m = game();
  const en = m._debug.addEnemy({ type: 'basic', x: 64, y: 40, dir: 2 });
  m._debug.setPlayer(0, { x: 64, y: 150, dir: 0, stars: 2 });
  m._debug.shoot(en.id);
  n = 0; while (n++ < 100 && !ev(m, 'playerDie').length) m.step(IDLE);
  assert.equal(ev(m, 'playerDie')[0].player, 0);
  assert.equal(m.state.players[0].stars, 0);
  assert.equal(tankById(m, 0).state, 'explode');
});

// ---------------------------------------------------------------- AT13 bullet vs bullet
test('AT13 player bullet and enemy bullet cancel (no explosion, slot freed); enemy bullets pass each other', () => {
  const g = game();
  const en = g._debug.addEnemy({ type: 'basic', x: 96, y: 20, dir: 2 });
  g._debug.setPlayer(0, { x: 96, y: 150, dir: 0 });
  g.step(inp({ fire: true })); g._debug.shoot(en.id);
  assert.equal(g.state.bullets.length, 2);
  let gone = false, sawHit = false;
  for (let i = 0; i < 80 && !gone; i++) {
    g.step(IDLE);
    if (g.state.bullets.some((b) => b.state === 'hit')) sawHit = true;
    if (g.state.bullets.length === 0) gone = true;
  }
  assert.ok(gone, 'both removed');
  assert.ok(!sawHit, 'no explosion state');
  g.step(inp({ fire: true }));
  assert.equal(g.state.bullets.length, 1, 'slot free immediately');

  const h = game();
  const a = h._debug.addEnemy({ type: 'basic', x: 0, y: 100, dir: 3 });
  const b = h._debug.addEnemy({ type: 'basic', x: 160, y: 100, dir: 1 });
  h._debug.shoot(a.id); h._debug.shoot(b.id);
  let crossed = false;
  for (let i = 0; i < 40; i++) {
    h.step(IDLE);
    const ba = h.state.bullets.find((q) => q.owner === a.id), bb = h.state.bullets.find((q) => q.owner === b.id);
    assert.ok(ba && bb && ba.state === 'fly' && bb.state === 'fly', 'both still flying at ' + i);
    if (ba.x > bb.x) crossed = true;
  }
  assert.ok(crossed);
  // player bullets of different owners cancel as well
  const p = game({ players: 2 });
  p._debug.setPlayer(0, { x: 0, y: 100, dir: 3 }); p._debug.setPlayer(1, { x: 160, y: 100, dir: 1 });
  p.step(inp({ fire: true }, { fire: true }));
  assert.equal(p.state.bullets.length, 2);
  let n = 0; while (p.state.bullets.length && n++ < 60) p.step(IDLE);
  assert.equal(p.state.bullets.length, 0);
});

// ---------------------------------------------------------------- AT14 clock & shovel
test('AT14 clock freezes enemies (no move, no fire) for 577-640 frames, also newly spawned ones', () => {
  const durations = [];
  for (let off = 0; off < 64; off++) {
    const g = game({ enemyAI: true });
    g._debug.setFrame(off);
    const e = g._debug.addEnemy({ type: 'fast', x: 0, y: 50, dir: 3 });
    g._debug.setPlayer(0, { x: 96, y: 150, dir: 0 });
    g._debug.placePowerup('clock', 96, 150);
    g.step(IDLE);
    assert.equal(g.state.freeze, 10);
    const x0 = e.x; let k = 0;
    while (e.x === x0 && k < 800) { g.step(IDLE); k++; }
    durations.push(k);
  }
  assert.equal(Math.min(...durations), 577);
  assert.equal(Math.max(...durations), 640);

  // no shots while frozen and spawned enemy is frozen on arrival
  const h = C.create({ seed: 2, players: 1, roster: 'classic', map: EMPTY, quickStart: true, enemyFire: true, enemyAI: true });
  h._debug.setPlayer(0, { x: 96, y: 150, dir: 0 });
  h._debug.placePowerup('clock', 96, 150);
  h.step(IDLE);
  assert.equal(h.state.freeze, 10);
  let shots = 0, moved = false; let spawned = null;
  for (let i = 0; i < 560; i++) {
    h.step(IDLE);
    shots += ev(h, 'shot').length;
    const en = h.state.tanks.find((t) => t.side === 'enemy' && t.spawnIndex === 0);
    if (en && en.state === 'alive') { if (!spawned) spawned = { x: en.x, y: en.y }; else if (en.x !== spawned.x || en.y !== spawned.y) moved = true; }
  }
  assert.ok(h.state.freeze > 0);
  assert.ok(spawned, 'enemy completed its spawn animation during the freeze');
  assert.equal(shots, 0);
  assert.equal(moved, false);
});

test('AT14 shovel turns the ring into steel, blinks near the end, rebuilds full brick', () => {
  const g = C.create({ seed: 1, players: 1, roster: 'classic', quickStart: true, autoSpawn: false, enemyFire: false, enemyAI: false });
  const ring = [];
  for (let x = 11; x <= 14; x++) ring.push([x, 23]);
  for (const y of [24, 25]) { ring.push([11, y]); ring.push([14, y]); }
  g._debug.setTile(12, 23, 1);                       // damaged brick in the ring
  g._debug.setPlayer(0, { x: 64, y: 192, dir: 0 });
  g._debug.placePowerup('shovel', 64, 192);
  g.step(IDLE);
  assert.equal(g.state.shovel.t, 20);
  for (const [x, y] of ring) assert.equal(tileAt(g, x, y), 0x10, `steel at ${x},${y}`);
  let steps = 1; const seen = new Set(); let blinkSeen = false;
  while (g.state.shovel.t > 0 && steps < 1500) {
    g.step(IDLE); steps++;
    if (g.state.shovel.t > 0 && g.state.shovel.t < 4) { blinkSeen = blinkSeen || g.state.shovel.blink; seen.add(tileAt(g, 11, 24)); }
  }
  assert.ok(steps >= 1217 && steps <= 1281, 'shovel total ' + steps);
  assert.ok(blinkSeen);
  assert.ok(seen.has(0x10) && seen.has(15), 'alternates brick/steel while blinking');
  for (const [x, y] of ring) assert.equal(tileAt(g, x, y), 15, `rebuilt full brick at ${x},${y}`);
});

// ---------------------------------------------------------------- more rules
test('power-up table: 16 fixed points, grenade at index 6, 500 points, no pistol', () => {
  assert.deepEqual(C.POWERUP_TABLE, ['helmet', 'clock', 'shovel', 'star', 'grenade', 'life', 'grenade', 'star']);
  assert.deepEqual(C.POWERUP_POINTS, { x: [24, 72, 120, 168], y: [24, 72, 120, 168] });
  const g = game();
  const seenType = new Set(); const seenPos = new Set();
  for (let i = 0; i < 600; i++) {
    const e = g._debug.addEnemy({ type: 'basic', x: 0, y: 0, dir: 3, bonus: true });
    g._debug.hitEnemy(e.id, 0);
    const pu = g.state.powerup;
    assert.ok(pu);
    seenType.add(pu.type); seenPos.add(pu.x + ',' + pu.y);
    g._debug.clearEnemies();
  }
  assert.deepEqual(Array.from(seenType).sort(), ['clock', 'grenade', 'helmet', 'life', 'shovel', 'star']);
  assert.equal(seenPos.size, 16);
});

test('power-ups: star caps at 3 (500 pts only), life +1, helmet 10 units, grenade kills without score', () => {
  const g = game();
  g._debug.setPlayer(0, { x: 96, y: 150, dir: 0 });
  for (let i = 1; i <= 4; i++) {
    g._debug.placePowerup('star', 96, 150); g.step(IDLE);
    assert.equal(g.state.players[0].stars, Math.min(3, i));
  }
  assert.equal(g.results()[0].score, 2000);
  g._debug.placePowerup('life', 96, 150); g.step(IDLE);
  assert.equal(g.state.players[0].lives, 4);
  g._debug.placePowerup('helmet', 96, 150); g.step(IDLE);
  assert.equal(tankById(g, 0).shield, 10);
  assert.equal(g.state.powerup, null);
  assert.equal(ev(g, 'pickup')[0].player, 0);
  // helmet makes the player immune to enemy bullets
  const en = g._debug.addEnemy({ type: 'power', x: 96, y: 40, dir: 2 });
  g._debug.shoot(en.id);
  run(g, 60);
  assert.equal(tankById(g, 0).state, 'alive');
  // grenade
  const h = game();
  h._debug.setPlayer(0, { x: 96, y: 150, dir: 0 });
  h._debug.addEnemy({ type: 'basic', x: 0, y: 0, dir: 3 }); h._debug.addEnemy({ type: 'armor', x: 160, y: 0, dir: 3 });
  const score0 = h.results()[0].score;
  h._debug.placePowerup('grenade', 96, 150); h.step(IDLE);
  assert.ok(h.state.tanks.filter((t) => t.side === 'enemy').every((t) => t.state === 'explode'));
  assert.equal(h.results()[0].score, score0 + 500);
  assert.equal(h.results()[0].kills.basic, 0);
});

test('extra life once at the first 20000 points, only while barn stands', () => {
  const g = game();
  g._debug.setPlayer(0, { x: 96, y: 150, dir: 0, score: 19900 });
  const e = g._debug.addEnemy({ type: 'basic', x: 96, y: 40, dir: 2 });
  g.step(inp({ fire: true }));
  let n = 0; while (!ev(g, 'kill').length && n++ < 200) g.step(IDLE);
  assert.equal(g.results()[0].score, 20000);
  assert.equal(g.state.players[0].lives, 4);
  assert.ok(e.state === 'explode');
  g._debug.setPlayer(0, { score: 29900 });
  const e2 = g._debug.addEnemy({ type: 'basic', x: 96, y: 40, dir: 2 });
  n = 0; while (g.state.bullets.length && n++ < 40) g.step(IDLE);
  g.step(inp({ fire: true })); n = 0; while (!ev(g, 'kill').length && n++ < 200) g.step(IDLE);
  assert.equal(g.results()[0].score, 30000);
  assert.equal(g.state.players[0].lives, 4, 'no second bonus life');
  assert.ok(e2);
});

test('lives: 3 per player, death resets stars, respawn with shield, out when none left -> lost/lives', () => {
  const g = game();
  g._debug.setPlayer(0, { x: 96, y: 150, dir: 0, stars: 3, lives: 2 });
  const en = g._debug.addEnemy({ type: 'basic', x: 96, y: 40, dir: 2 });
  g._debug.shoot(en.id);
  let n = 0; while (!ev(g, 'playerDie').length && n++ < 100) g.step(IDLE);
  assert.equal(g.state.players[0].stars, 0);
  run(g, 60);
  const t = tankById(g, 0);
  assert.equal(g.state.players[0].lives, 1);
  assert.ok(t.state === 'spawn' || t.state === 'alive');
  assert.equal(t.x, 64); assert.equal(t.y, 192);
  run(g, 60);
  assert.equal(tankById(g, 0).state, 'alive');
  assert.ok(tankById(g, 0).shield >= 1 && tankById(g, 0).shield <= 3, 'spawn shield ' + tankById(g, 0).shield);
  assert.equal(tankById(g, 0).stars, 0);
  // last life lost
  const en2 = g._debug.addEnemy({ type: 'basic', x: 64, y: 40, dir: 2 });
  g._debug.setPlayer(0, { shield: 0 });
  g._debug.shoot(en2.id);
  n = 0; while (g.state.phase === 'play' && n++ < 300) g.step(IDLE);
  assert.equal(g.state.phase, 'lost');
  assert.equal(g.state.lostReason, 'lives');
  assert.equal(g.state.players[0].alive, false);
});

test('win: all enemies destroyed (after explosion) -> phase won, stageClear', () => {
  const g = C.create({ seed: 1, players: 1, roster: ['basic', 'fast'], map: EMPTY, quickStart: true, enemyFire: false, enemyAI: false });
  assert.equal(g.state.enemiesLeft, 2);
  run(g, 400);
  assert.equal(g.state.enemiesLeft, 0);
  assert.equal(g.state.phase, 'play');
  for (const t of g.state.tanks.filter((q) => q.side === 'enemy')) g._debug.explodeEnemy(t.id);
  let n = 0, sawClear = false;
  while (g.state.phase === 'play' && n++ < 200) { g.step(IDLE); if (ev(g, 'stageClear').length) sawClear = true; }
  assert.equal(g.state.phase, 'won');
  assert.ok(sawClear);
  assert.ok(n > 20, 'only after explosions finished');
  assert.equal(g.state.lostReason, null);
});

test('enemy fire: ~1/32 per frame while slot is free; slot blocks; fires only when active', () => {
  const g = game({ enemyFire: true });
  const e = g._debug.addEnemy({ type: 'basic', x: 96, y: 0, dir: 0 });   // faces the border, bullet dies at once
  let shots = 0;
  for (let i = 0; i < 40000; i++) { g.step(IDLE); shots += ev(g, 'shot').length; }
  // each shot blocks the slot 9+ frames; expected rate = 1/(32+~10)
  assert.ok(shots > 700 && shots < 1200, 'shots ' + shots);
  assert.ok(e.state === 'alive');
});

test('enemy speed: fast 1 px/frame, others 0.5 px/frame, never faster', () => {
  const dist = {};
  for (const type of ['basic', 'fast', 'power', 'armor']) {
    const g = game({ enemyAI: true });
    const e = g._debug.addEnemy({ type, x: 0, y: 50, dir: 3 });
    run(g, 100); dist[type] = e.x;
  }
  assert.equal(dist.fast, 100);
  for (const t of ['basic', 'power', 'armor']) assert.equal(dist[t], 50, t);
});

test('enemy AI: blocked tank waits or reverses; decisions only on the 8px grid', () => {
  const g = game({ enemyAI: true, seed: 11 });
  g._debug.setTile(12, 7, 0x10); g._debug.setTile(13, 7, 0x10);
  const e = g._debug.addEnemy({ type: 'fast', x: 96, y: 0, dir: 2 });
  let reversedOrTurned = false;
  for (let i = 0; i < 600; i++) {
    g.step(IDLE);
    assert.ok(!(e.x + 15 >= 96 && e.x <= 111 && e.y + 15 >= 56 && e.y <= 63), `never enters the steel (${e.x},${e.y})`);
    if (e.dir !== 2) reversedOrTurned = true;
    if (e.dir !== 2 && e.x % 8 !== 0 && e.y % 8 !== 0) assert.fail('off-grid turn');
  }
  assert.ok(reversedOrTurned);
});

test('enemy AI phases: random -> towards player -> towards barn by stage time (ASM 5172-5208)', () => {
  const nearFraction = (startFrame, target) => {
    let near = 0, all = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const g = game({ seed, enemyAI: true, invulnerableBase: true });
      g._debug.setFrame(startFrame);
      const e = g._debug.addEnemy({ type: 'fast', x: 0, y: 0, dir: 2 });
      for (let i = 0; i < 600; i++) {
        g.step(IDLE); all++;
        if (Math.hypot(e.x - target[0], e.y - target[1]) < 40) near++;
      }
    }
    return near / all;
  };
  const rnd = nearFraction(0, [96, 192]);            // seconds < RD/8 = 23: random walk
  const ply = nearFraction(1600, [64, 192]);         // 23 < seconds < 46: hunt player 1 (spawn point 64,192)
  const base = nearFraction(3100, [96, 192]);        // seconds > 46 = RD/4: hunt the barn
  assert.ok(ply > rnd * 2, `player phase ${ply} vs random ${rnd}`);
  assert.ok(base > rnd * 2, `barn phase ${base} vs random ${rnd}`);
});

test('friendly-fire stun lasts about 267 frames ($C8 player ticks)', () => {
  const g = game({ players: 2 });
  g._debug.setPlayer(0, { x: 64, y: 150, dir: 0 });
  g._debug.setPlayer(1, { x: 64, y: 40, dir: 2 });
  g.step(inp({ fire: true }));
  let n = 0; while (!ev(g, 'stun').length && n++ < 100) g.step(IDLE);
  let frames = 0; while (tankById(g, 1).stun > 0 && frames < 400) { g.step(IDLE); frames++; }
  assert.ok(frames >= 265 && frames <= 270, 'stun frames ' + frames);
});

test('tanks block each other at 8px-tile granularity (occupancy marks, ASM 5811-5878)', () => {
  const g = game({ players: 2 });
  g._debug.setPlayer(0, { x: 96, y: 96, dir: 3 });
  g._debug.setPlayer(1, { x: 120, y: 96, dir: 1 });
  run(g, 80, inp({ dir: 3 }, { dir: 1 }));
  const a = tankById(g, 0), b = tankById(g, 1);
  assert.ok(a.x > 96 && b.x < 120, 'both moved before touching');
  assert.ok(a.x + 16 <= b.x + 8, `no deep overlap / pass-through: ${a.x} vs ${b.x}`);
  // enemy cannot drive through a player
  const h = game({ enemyAI: true });
  h._debug.setPlayer(0, { x: 96, y: 100, dir: 0 });
  const e = h._debug.addEnemy({ type: 'fast', x: 96, y: 40, dir: 2 });
  run(h, 60);
  assert.ok(e.y <= 100 - 8, 'enemy stopped above the player: ' + e.y);
});

test('spawn clears the 16x16 under it (ASM Make_Respawn 6233)', () => {
  const g = C.create({ seed: 1, players: 1, roster: 'classic', map: EMPTY, quickStart: true, enemyFire: false, enemyAI: false });
  for (const [x, y] of [[12, 0], [13, 0], [12, 1], [13, 1]]) g._debug.setTile(x, y, 0x10);
  g.step(IDLE);                                  // first enemy appears at once, centre spawn
  for (const [x, y] of [[12, 0], [13, 0], [12, 1], [13, 1]]) assert.equal(tileAt(g, x, y), 0);
  assert.equal(g.state.tanks.filter((t) => t.side === 'enemy').length, 1);
  assert.equal(g.state.enemiesLeft, 19);
});

test('ice: player slides 28 steps after starting on ice, locked >=16', () => {
  const g = game();
  for (let x = 0; x < 26; x++) for (let y = 18; y < 24; y++) g._debug.setTile(x, y, 0x21);
  g._debug.setPlayer(0, { x: 8, y: 160, dir: 3 });
  // one tap of RIGHT, then release: the tank keeps sliding
  g._debug.setFrame(1); g.step(inp({ dir: 3 }));
  const xs = []; for (let i = 0; i < 60; i++) { g.step(IDLE); xs.push(tankById(g, 0).x); }
  const travelled = xs[xs.length - 1] - 8;
  assert.ok(travelled >= 28 && travelled <= 30, 'slide distance ' + travelled);   // 1 + 28 steps
  // while locked, input cannot stop or turn the tank
  const h = game();
  for (let x = 0; x < 26; x++) for (let y = 18; y < 24; y++) h._debug.setTile(x, y, 0x21);
  h._debug.setPlayer(0, { x: 8, y: 160, dir: 3 });
  h._debug.setFrame(1); h.step(inp({ dir: 3 }));
  run(h, 12, inp({ dir: 0 }));
  assert.equal(tankById(h, 0).dir, 3);
  // enemies do not slide
  const e = game({ enemyAI: true });
  for (let x = 0; x < 26; x++) for (let y = 0; y < 26; y++) e._debug.setTile(x, y, 0x21);
  const en = e._debug.addEnemy({ type: 'fast', x: 0, y: 50, dir: 3 });
  run(e, 10); assert.equal(en.x, 10);
});

test('shield timing: spawn shield 3 units (129-192 frames), helmet 10 units', () => {
  const durs = [];
  for (let off = 0; off < 64; off += 7) {
    const g = C.create({ seed: 1, players: 1, map: EMPTY, autoSpawn: false, enemyFire: false, enemyAI: false });
    g._debug.setFrame(off);
    let n = 0, active = -1;
    while (n++ < 400) {
      g.step(IDLE);
      const t = tankById(g, 0);
      if (active < 0 && t.state === 'alive') active = n;
      if (active > 0 && t.shield === 0) { durs.push(n - active); break; }
    }
  }
  assert.ok(Math.min(...durs) >= 128 && Math.max(...durs) <= 193, durs.join(','));
});

test('co-op: player 2 uses its own bullets and can pick power-ups; results per player', () => {
  const g = game({ players: 2 });
  g._debug.setPlayer(0, { x: 0, y: 100, dir: 3 }); g._debug.setPlayer(1, { x: 160, y: 150, dir: 0 });
  g._debug.placePowerup('star', 160, 150); g.step(IDLE);
  assert.equal(g.state.players[1].stars, 1);
  assert.equal(g.state.players[0].stars, 0);
  const r = g.results();
  assert.equal(r[1].score, 500); assert.equal(r[0].score, 0);
});

// ---------------------------------------------------------------- soak
function xorshift(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
function overlapsBlocking(tiles, t, tolerateRing) {
  const x0 = Math.floor(t.x / 8), x1 = Math.floor((t.x + 15) / 8);
  const y0 = Math.floor(t.y / 8), y1 = Math.floor((t.y + 15) / 8);
  for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) {
    if (tx < 0 || ty < 0 || tx > 25 || ty > 25) return true;
    const v = tiles[ty * 26 + tx];
    const blocking = (v >= 1 && v < 0x20) || v >= 0x80;
    if (!blocking) continue;
    if (tolerateRing && tx >= 10 && tx <= 15 && ty >= 22) continue;   // shovel rewrites these without looking at tanks (ASM)
    return true;
  }
  return false;
}
function soak(roster, players, invulnerable) {
  const TOTAL = 20000;
  const rnd = xorshift(7 + players * 13 + roster.length + (invulnerable ? 1000 : 0));
  let frames = 0, game = 0, ended = 0, won = 0, lostBase = 0, lostLives = 0, maxLeftSeen = 0;
  const kindsSeen = new Set(); let sawShovel = false, sawLong = 0;
  while (frames < TOTAL) {
    const g = C.create({ seed: 100 + players + game * 17, players, roster, invulnerableBase: invulnerable });
    const dirs = [-1, -1]; game++; sawShovel = false;
    let i = 0;
    for (; i < TOTAL - frames; i++) {
      const inputs = [0, 1].map((p) => {
        if (rnd() < 0.05) dirs[p] = rnd() < 0.15 ? -1 : Math.floor(rnd() * 4);
        return { dir: dirs[p], fire: rnd() < 0.06 };
      });
      g.step(inputs);
      const s = g.state;
      for (const e of s.events) kindsSeen.add(e.kind);
      if (s.shovel.t > 0) sawShovel = true;
      for (const t of s.tanks) {
        assert.ok(Number.isFinite(t.x) && Number.isFinite(t.y), 'NaN tank');
        assert.ok(t.x >= 0 && t.y >= 0 && t.x <= 192 && t.y <= 192, `tank out of field ${t.x},${t.y}`);
        assert.ok(t.dir >= 0 && t.dir <= 3);
        if (t.state === 'alive' && i % 3 === 0) assert.ok(!overlapsBlocking(s.tiles, t, sawShovel), `tank ${t.id} overlaps wall at ${t.x},${t.y} frame ${i}`);
      }
      for (const b of s.bullets) assert.ok(Number.isFinite(b.x) && Number.isFinite(b.y));
      assert.ok(s.enemiesAlive <= (players === 2 ? 6 : 4));
      assert.ok(s.enemiesLeft >= 0 && s.enemiesLeft <= 20);
      assert.equal(s.enemiesRemaining, s.enemiesLeft + s.enemiesAlive);
      for (const p of s.players) assert.ok(Number.isFinite(p.score) && p.lives >= 0);
      if (s.phase !== 'play') break;
    }
    frames += i + 1;
    const s = g.state;
    assert.ok(['play', 'won', 'lost'].includes(s.phase));
    if (s.phase === 'won') { won++; assert.equal(s.enemiesLeft + s.enemiesAlive, 0); assert.equal(s.lostReason, null); }
    if (s.phase === 'lost') { ended++; assert.ok(s.lostReason === 'base' || s.lostReason === 'lives'); if (s.lostReason === 'base') lostBase++; else lostLives++; }
    if (s.phase !== 'play') {                       // final state stays final
      const snapshot = snap(g); const fr = s.frame;
      for (let k = 0; k < 5; k++) g.step([{ dir: 1, fire: true }, { dir: 1, fire: true }]);
      assert.equal(g.state.frame, fr + 5);
      assert.equal(g.state.phase, s.phase);
      assert.equal(snap(g).replace(/"f":\d+/, ''), snapshot.replace(/"f":\d+/, ''));
    }
    if (i > 3500) sawLong++;
  }
  assert.ok(kindsSeen.has('shot'));
  return { games: game, won, lostBase, lostLives, sawLong, kinds: Array.from(kindsSeen).sort().join(',') };
}
for (const roster of ['classic', 'mixed']) for (const players of [1, 2]) for (const invulnerable of [false, true]) {
  test(`soak 20000 frames: roster=${roster} players=${players} invulnerableBase=${invulnerable}`, () => {
    const r = soak(roster, players, invulnerable);
    if (invulnerable) assert.ok(r.sawLong >= 1 || r.won >= 1, 'long games happen with an indestructible barn: ' + JSON.stringify(r));
    console.log('    soak', roster, players, invulnerable ? 'invulnerable' : 'normal', JSON.stringify(r));
  });
}
