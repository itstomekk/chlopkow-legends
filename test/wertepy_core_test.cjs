/* WERTEPY physics and tracks. node --test test/wertepy_core_test.cjs */
'use strict';
const test = require('node:test'), assert = require('node:assert'), C = require('../docs/js/boards/wertepy-core.js'), { solve } = require('./wertepy_solver.cjs');
const flat = () => C.create({ track: { start: [300, 400], goal: [9000, 400], eggs: [], ground: [[-500, 400], [9500, 400]] } });
const run = (g, n, i) => { for (let k = 0; k < n; k++) g.step(i); return g.S.bike; };
test('the bike rests, drives, brakes without going over the bars', () => { const g = flat(); let b = run(g, 60, {}); assert.ok(Math.abs(b.vx) < 1 && Math.abs(b.a) < .02); b = run(g, 120, { gas: 1 }); assert.ok(b.vx > 300, String(b.vx)); run(g, 150, { brake: 1 }); assert.equal(g.S.phase, 'ride'); assert.ok(Math.abs(g.S.bike.vx) < 20); });
test('turning swaps the driven wheel', () => { const g = flat(); g.step({ turn: 1 }); assert.equal(g.S.bike.face, -1); const x = g.S.bike.x; run(g, 60, { gas: 1 }); assert.ok(g.S.bike.x < x - 40); });
test('leaning turns the bike in the air, a head on the ground ends the ride', () => { const g = flat(), b = g.S.bike; b.y -= 500; b.wheels.forEach(w => { w.y -= 500; }); run(g, 30, { l: 1 }); assert.ok(b.a < -.5); while (g.S.phase === 'ride') g.step({ l: b.a > -Math.PI * .95 ? 1 : 0 }); assert.equal(g.S.why, 'head'); });
test('same inputs, same ride', () => { const f = () => { const g = C.create({ track: 'miedza' }); for (let i = 0; i < 400; i++) g.step({ gas: i % 50 < 35, l: i % 90 < 12, r: i % 70 > 60 }); return g.save(); }; assert.equal(f(), f()); });
test('a pitchfork ends the ride', () => { const g = C.create({ track: { start: [300, 400], goal: [9000, 400], eggs: [], forks: [[600, 400]], ground: [[-500, 400], [9500, 400]] } }); for (let i = 0; i < 300 && g.S.phase === 'ride'; i++) g.step({ gas: 1 }); assert.equal(g.S.why, 'fork'); });
test('the goal opens only with every basket on board', () => { const g = C.create({ track: { start: [300, 400], goal: [500, 400], eggs: [[3000, 370]], ground: [[-500, 400], [9500, 400]] } }); run(g, 200, { gas: 1 }); assert.equal(g.S.phase, 'ride'); });
for (const t of C.TRACKS) test(`track ${t.id} can be finished`, () => { const r = solve(t.id); assert.ok(r.ok, JSON.stringify(r)); assert.ok(r.t > 5 && r.t < 40, String(r.t)); });
