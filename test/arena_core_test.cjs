// node --test test/arena_core_test.cjs — rules of ZADYMA and KRETOWISKO without a browser
const test = require('node:test'), assert = require('node:assert'), path = require('node:path');
const D = path.join(__dirname, '..', 'docs');
const C = require(path.join(D, 'js/boards/arena-core.js')), M = require(path.join(D, 'js/boards/arena-maps.js')), art = JSON.parse(require('node:fs').readFileSync(path.join(D, 'img/arena/arena.json'), 'utf8'));
const mk = (id, o = {}, players) => { const map = M.build(id, art, o.seed || 5); return C.create({ mode: map.mode, map, seed: o.seed || 5, players: players || [{}, {}], ...o }); };
const flat = (mode = 'zadyma', w = 1200, h = 400) => { const mat = new Uint8Array(w * h); for (let y = 300; y < h; y++) mat.fill(mode === 'krety' ? 1 : 2, y * w, y * w + w); return { mode, w, h, mat, spawns: [[200, 300], [900, 300]], items: [[600, 300]], bases: [[60, 300], [1140, 300]], teamSpawns: [[[200, 300]], [[900, 300]]] }; };
const duel = (o = {}, mode) => { const map = flat(mode); const g = C.create({ mode: map.mode, map, seed: 3, players: [{}, {}], ...o }); const [a, b] = g.S.actors; a.x = 200; b.x = 900; a.y = b.y = 300; a.shield = b.shield = 0; return { g, a, b }; };
const run = (g, n, f = () => ({})) => { for (let i = 0; i < n; i++) g.step(g.S.actors.map(a => f(a, i) || {})); };

test('running speed settles near the original terminal speed and stops at once', () => {
  const { g, a } = duel(); run(g, 120, q => (q === a ? { r: true, aim: 0 } : {})); const v = a.vx; assert.ok(v > 2.4 && v < 3.1, 'speed ' + v); run(g, 12); assert.ok(Math.abs(a.vx) < .05, 'stopped ' + a.vx); assert.ok(a.ground);
});
test('straight jump is high, side jump is low and long; jets climb and run out, then refill', () => {
  let { g, a } = duel(), top = 300; run(g, 130, (q, i) => { top = Math.min(top, a.y); return q === a ? { u: i < 20 } : {}; }); assert.ok(300 - top > 60 && 300 - top < 130, 'height ' + (300 - top)); assert.ok(a.ground);
  ({ g, a } = duel()); const x = a.x; let t2 = 300; run(g, 60, (q, i) => { t2 = Math.min(t2, a.y); return q === a ? { u: i < 12, r: true } : {}; }); assert.ok(a.x - x > 70 && 300 - t2 < 60, `side ${a.x - x} ${300 - t2}`);
  ({ g, a } = duel()); run(g, 120, q => (q === a ? { jet: true } : {})); assert.ok(a.y < 200, 'jet height ' + a.y); run(g, 200, q => (q === a ? { jet: true } : {})); assert.equal(a.fuel, 0); run(g, 700); assert.equal(a.fuel, g.FUEL);
});
test('bullet damage follows damage x speed; a kill scores, the dead come back', () => {
  const { g, a, b } = duel({ players: [{ weapon: 'kartoflanka' }, {}] }); b.x = 420; const hp = b.hp; run(g, 30, (q, i) => (q === a ? { aim: -.015, fire: i === 0 } : {})); const dmg = hp - b.hp; assert.ok(dmg > 14 && dmg < 28, 'one hit ' + dmg);
  run(g, 160, q => (q === a ? { aim: -.015, fire: true } : {})); assert.equal(a.kills, 1); assert.equal(b.deaths, 1); run(g, 200); assert.ok(b.alive);
});
test('platforms: stand on top, pass from below, drop through with down', () => {
  const map = flat(); for (let x = 150; x < 260; x++) for (let k = 0; k < 2; k++) map.mat[(240 + k) * map.w + x] = 4; const g = C.create({ mode: 'zadyma', map, seed: 3, players: [{}, {}] }), a = g.S.actors[0]; a.x = 200; a.y = 300;
  run(g, 110, (q, i) => (q === a ? { u: i < 20 } : {})); assert.equal(Math.round(a.y), 240); run(g, 60, (q, i) => (q === a ? { d: i < 8 } : {})); assert.equal(Math.round(a.y), 300);
});
test('digging, dirt from the muck thrower, rock stays', () => {
  const { g, a } = duel({}, 'krety'); const n0 = g.map.mat.reduce((s, v) => s + (v === 1), 0); a.vx = 0; run(g, 200, q => (q === a ? { r: true, aim: .7 } : {})); const n1 = g.map.mat.reduce((s, v) => s + (v === 1), 0); assert.ok(n0 - n1 > 1500 && a.y > 330, `dug ${n0 - n1}, x ${a.x} y ${a.y}`);
  g.heap(700, 280, 14); assert.equal(g.at(700, 280), 1); for (let x = 500; x < 520; x++) g.map.mat[310 * g.map.w + x] = 2; g.dig(510, 310, 12); assert.equal(g.at(510, 310), 2); assert.equal(g.at(510, 303), 0);
});
test('rope hooks to the ceiling and lifts', () => {
  const { g, a } = duel({}, 'krety'); for (let y = 0; y < 120; y++) g.map.mat.fill(2, y * g.map.w, y * g.map.w + g.map.w); run(g, 90, (q, i) => (q === a ? { rope: i === 2, aim: -Math.PI / 2 } : {})); assert.ok(a.rope && a.rope.on); assert.ok(a.y < 240, 'lifted to ' + a.y);
});
test('every KRETOWISKO weapon does its job without breaking the match', () => {
  for (const w of C.K) { const { g, a, b } = duel({ players: [{ weapons: [w.id] }, {}] }, 'krety'); const bx = w.kind === 'gren' ? 430 : w.kind === 'saw' ? 222 : 240; b.x = bx; let hurt = 0; const lob = w.kind === 'gren' || w.kind === 'hen' || w.kind === 'mine'; for (let i = 0; i < 420; i++) { g.step([{ aim: lob ? -.5 : 0, fire: i % 40 < 20 }, {}]); for (const e of g.S.events) if (e.k === 'hurt' && e.i === 1) hurt += e.n; b.shield = 0; if (b.alive && Math.abs(b.x - bx) > 60) { b.x = bx; b.vx = 0; } } assert.ok(hurt > 5 || w.kind === 'mine', w.id + ' hurt ' + hurt); assert.ok(Number.isFinite(a.x + a.y + b.x + b.y), w.id); }
});
test('capture the rooster: steal, carry home, score; the owner returns a dropped one', () => {
  const { g, a, b } = duel({ rules: 'ctf', players: [{ team: 0 }, { team: 1 }] }); a.x = 1140; a.y = 300; run(g, 2); assert.equal(a.carry, 1); a.x = 62; run(g, 3); assert.equal(g.S.score[0], 1); assert.equal(g.S.flags[1].state, 'home');
  a.x = 1140; run(g, 2); g.hurt(a, 999, b, 'x'); run(g, 40); assert.equal(g.S.flags[1].state, 'loose'); b.x = g.S.flags[1].x; b.y = 300; run(g, 3); assert.equal(g.S.flags[1].state, 'home');
});
test('team mates do not hurt each other', () => { const { g, a, b } = duel({ rules: 'team', players: [{ team: 0 }, { team: 0 }] }); g.hurt(b, 50, a, 'x'); assert.equal(b.hp, g.HPMAX); });

for (const L of M.LIST) test(`map ${L.id}: spawns, items and bases are free and connected`, () => {
  for (const seed of L.mode === 'krety' ? [1, 2, 3, 4, 5, 6] : [1]) {
    const map = M.build(L.id, art, seed), g = C.create({ mode: L.mode, map, seed, players: [{}, {}] }); assert.ok(map.spawns.length >= 8, 'spawns ' + map.spawns.length);
    const f = g.field(map.spawns[0][0], map.spawns[0][1], new Uint16Array(g.nav.nw * g.nav.nh));
    for (const [kind, P] of [['spawn', map.spawns], ['item', map.items], ['base', map.bases || []]]) for (const [x, y] of P) { let best = 65535; for (let j = -2; j <= 1; j++) for (let i = -1; i <= 1; i++) { const cx = (x / 12 | 0) + i, cy = ((y - 12) / 12 | 0) + j; if (cx >= 0 && cy >= 0 && cx < g.nav.nw && cy < g.nav.nh) best = Math.min(best, f[cy * g.nav.nw + cx]); } assert.ok(best < 65535, `${L.id} seed ${seed}: ${kind} ${x},${y} is cut off`); if (kind === 'spawn' && L.mode !== 'krety') for (let j = 1; j < 24; j += 3) assert.ok(!g.hard(x - 5, y - j) && !g.hard(x + 5, y - j), `${kind} ${x},${y} blocked`); }
  }
});
for (const [id, rules] of [['kosciol', 'dm'], ['sklep', 'team'], ['stodola', 'ctf'], ['kosciol', 'ctf'], ['sklep', 'ctf'], ['krypta', 'dm'], ['piwnica', 'dm'], ['buraki', 'dm']]) test(`computer match ${id} ${rules}: they fight, move and finish`, () => {
  const g = mk(id, { rules, limit: 999, time: 60 * 120, seed: 11 }, [0, 1, 2, 3].map(i => ({ cpu: true, skill: .6, team: i % 2, weapon: C.Z[i * 2].id, weapons: [i, i + 3, i + 6, 8, 11] }))); const seen = g.S.actors.map(() => new Set()); const t0 = process.hrtime.bigint(); let still = 0, own = 0;
  while (g.S.phase === 'play') { g.step([]); if (g.S.t % 30 === 0) g.S.actors.forEach((a, i) => { if (a.alive) { seen[i].add((a.x / 80 | 0) + ',' + (a.y / 80 | 0)); if (Math.hypot(a.x - (a.qx || 0), a.y - (a.qy || 0)) < 3) still++; a.qx = a.x; a.qy = a.y; } }); for (const e of g.S.events) if (e.k === 'die' && e.by < 0) own++; }
  const ms = Number(process.hrtime.bigint() - t0) / 1e6 / g.S.t, k = g.S.actors.reduce((s, a) => s + a.deaths, 0), cov = seen.map(s => s.size); console.log(`   ${id} ${rules}: deaths ${k} (self ${own}), caps ${g.S.score}, cells ${cov}, idle ${(still / (g.S.t / 30 * 4) * 100).toFixed(0)}%, ${ms.toFixed(3)} ms/tick`);
  assert.ok(k >= 6, 'deaths ' + k); assert.ok(Math.min(...cov) >= 8, 'coverage ' + cov); assert.ok(ms < 4, 'ms ' + ms);
});
test('same seed, same match', () => { const sig = () => { const g = mk('krypta', { seed: 9, time: 2000 }, [{ cpu: true }, { cpu: true }, { cpu: true }]); for (let i = 0; i < 1500; i++) g.step([]); return JSON.stringify(g.S.actors.map(a => [a.x, a.y, a.hp, a.kills])); }; assert.equal(sig(), sig()); });
