/* Route finder for WERTEPY: a beam search over short held inputs. Proves that a track can be finished and gives a par time.
   node test/wertepy_solver.cjs [track ...]   prints time, eggs and the input list; exported for the test. */
'use strict';
const C = require('../docs/js/boards/wertepy-core.js');
const ACTS = [{ gas: 1 }, { gas: 1, l: 1 }, { gas: 1, r: 1 }, {}, { l: 1 }, { r: 1 }, { brake: 1 }, { brake: 1, r: 1 }, { brake: 1, l: 1 }];
function solve(id, o = {}) {
  const g = C.create({ track: id }), T = g.track, hold = o.hold || 12, width = o.width || 90, limit = o.limit || 70;
  // eggs in the order of the ride, then the goal
  const order = T.eggs.map((e, i) => i).sort((a, b) => T.eggs[a][0] - T.eggs[b][0]); if (T.goal[0] < T.start[0]) { /* out and back: farthest last */ }
  const score = () => { const S = g.S, B = S.bike; let need = 0, x = B.x, y = B.y; for (const i of order) if (!S.eggs[i]) { need += Math.hypot(T.eggs[i][0] - x, (T.eggs[i][1] - y) * .6); [x, y] = T.eggs[i]; } need += Math.abs(T.goal[0] - x); const dir = (order.map(i => S.eggs[i] ? null : T.eggs[i][0]).find(v => v !== null) ?? T.goal[0]) > B.x ? 1 : -1; let tilt = Math.atan2(Math.sin(B.a), Math.cos(B.a)); return need - B.vx * dir * .35 + Math.abs(tilt) * 60 + Math.abs(B.w) * 6 + (B.face !== dir ? 40 : 0); };
  let beam = [{ s: g.save(), path: [], v: 0 }];
  for (let k = 0; k * hold / 60 < limit; k++) {
    const next = [];
    for (const n of beam) { g.load(n.s); const B0 = g.S.bike, slow = Math.hypot(B0.vx, B0.vy) < 160; const acts = slow ? ACTS.concat([{ turn: 1 }]) : ACTS;
      for (const a of acts) { g.load(n.s); let f = 0; for (; f < hold && g.S.phase === 'ride'; f++) g.step(a.turn && f ? { gas: 1 } : a); if (g.S.phase === 'crash') continue; const path = n.path.concat([a]); if (g.S.phase === 'done') return { ok: true, t: g.S.t, path, hold }; next.push({ s: g.save(), path, v: score(), key: `${Math.round(g.S.bike.x / 14)}/${Math.round(g.S.bike.y / 14)}/${Math.round(g.S.bike.a * 4)}/${Math.round(g.S.bike.vx / 50)}/${g.S.left}/${g.S.bike.face}` }); } }
    if (!next.length) return { ok: false, why: 'dead end', best: beam[0] && beam[0].v, x: (g.load(beam[0].s), g.S.bike.x) };
    next.sort((a, b) => a.v - b.v); const seen = new Set(); beam = []; for (const n of next) { if (seen.has(n.key)) continue; seen.add(n.key); beam.push(n); if (beam.length >= width) break; }
  }
  g.load(beam[0].s); return { ok: false, why: 'time', x: Math.round(g.S.bike.x), left: g.S.left, eggs: g.S.eggs };
}
module.exports = { solve, ACTS };
if (require.main === module) for (const id of process.argv.slice(2).length ? process.argv.slice(2) : C.TRACKS.map(t => t.id)) { const t0 = Date.now(), r = solve(id); console.log(id, r.ok ? `OK ${r.t.toFixed(2)} s` : `FAIL ${JSON.stringify(r)}`, `(${((Date.now() - t0) / 1000).toFixed(0)} s search)`); }
