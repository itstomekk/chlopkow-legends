// BITWA O STODOLE: stages, campaign, mowing. node --test test/stodola_campaign_test.cjs
'use strict';
const test = require('node:test'), assert = require('node:assert'), C = require('../docs/js/stodola-core.js');
const SP = [[0, 0], [6, 0], [12, 0], [4, 12], [8, 12]];
test('eight fields: 13x13, free spawns, every spawn reaches the barn, no steel cage', () => {
  assert.equal(C.STAGES.length, 8);
  C.STAGES.forEach((st, i) => {
    assert.ok(st.map.length === 13 && st.map.every(r => r.length === 13), st.id); const T = C.create({ seed: 1, players: 2, stage: i + 1 }).state.tiles;
    const blocked = (x, y) => { for (let b = y; b < y + 2; b++) for (let a = x; a < x + 2; a++) { const v = T[b * 26 + a]; if (v === 0x10 || v === 0x12 || v >= 0xC8) return true; } return false; };
    for (const [bx, by] of SP) { assert.equal(st.map[by][bx], '.', st.id); const seen = new Set(), q = [[bx * 2, by * 2]]; let ok = false; while (q.length) { const [x, y] = q.pop(); if (x === 12 && y === 22) { ok = true; break; } if (seen.has(y * 26 + x) || x < 0 || y < 0 || x > 24 || y > 24 || blocked(x, y)) continue; seen.add(y * 26 + x); q.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]); } assert.ok(ok, `${st.id}: spawn ${bx},${by} is cut off`); }
  });
});
test('twenty machines per stage, never easier than before', () => { let last = -1; const W = { basic: 0, fast: 1, power: 2, armor: 3 }; C.STAGE_ROSTERS.forEach(r => { assert.equal(r.length, 20); const w = r.reduce((s, k) => s + W[k], 0); assert.ok(w > last); last = w; }); });
test('campaign: score and stars carry over, a player who is out stays out, the last stage wins the run', () => {
  const run = C.campaign({ seed: 9, players: 2, stage: 7 }), S = run.game.state; S.players[0].score = 1234; S.players[0].stars = 2; S.players[1].lives = 0; S.phase = 'won'; assert.equal(run.status, 'clear'); assert.equal(run.advance(), true); assert.equal(run.stage, 8);
  const P = run.game.state.players; assert.equal(P[0].score, 1234); assert.equal(P[0].stars, 2); assert.equal(P[1].lives, 0); for (let i = 0; i < 600; i++) run.step([{ dir: -1, fire: false }, { dir: 0, fire: true }]); assert.ok(!run.game.state.tanks.some(t => t.side === 'player' && t.player === 1 && t.state === 'alive'));
  run.game.state.phase = 'won'; assert.equal(run.status, 'won'); assert.equal(run.cleared, 2); assert.equal(run.advance(), false);
});
test('mowing: grain becomes stubble only when switched on, for 10 points a tile', () => {
  const map = ['.............', '.............', '.............', '.............', '.............', '.............', '.............', '.............', '....G........', '....G........', '....G........', '.............', '......H......'];
  for (const mow of [true, false]) { const g = C.create({ seed: 2, players: 1, map, mow, quickStart: true }); for (let i = 0; i < 90; i++) g.step([{ dir: 0, fire: false }]); const n = g.state.tiles.filter(v => v === C.TILE.STUBBLE).length; if (mow) { assert.ok(n >= 8, String(n)); assert.equal(g.state.players[0].mown, n); assert.ok(g.state.players[0].score >= n * 10); } else { assert.equal(n, 0); assert.equal(g.state.players[0].score, 0); } }
});
