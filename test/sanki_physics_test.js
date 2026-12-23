/* SKOKI NA SANKACH — node tests for the playtest feedback (2026-10-18): leaning must matter, flights must be long,
   wind must be measurable. Runs the same sanki-core.js the browser loads, driven through the GAME input form
   (what sanki-game.js sends: presses + per-frame lean), at 60 fps like a browser.
   Usage: node test/sanki_physics_test.js [path-to-core.js]      (defaults to docs/js/boards/sanki-core.js)
   Baseline numbers (before the feedback pass, core copied to gen/sanki-feedback/sanki-core.baseline.js) are in BASE. */
'use strict';
const path = require('path'), assert = require('assert');
const C = require(path.resolve(process.argv[2] || path.join(__dirname, '../docs/js/boards/sanki-core.js')));
let fails = 0;
const check = (cond, msg) => { console.log((cond ? 'OK   ' : 'FAIL ') + msg); if (!cond) fails++; };
const hill = id => C.buildHill(C.HILLS.find(h => h.id === id));
// measured on the baseline core, seed 3, wind 0, best autopilot (node gen/sanki-feedback/measure.js gen/sanki-feedback/sanki-core.baseline.js)
const BASE = { wapnica: { dist: 44.73, airT: 2.73 }, soltys: { dist: 66.3, airT: 3.31, K: 60 }, mamut: { dist: 137.88, airT: 5.66 } };

/* A keyboard pilot in the game form. lean: forward-lean target in rad (null = hands off); the lean key is "held" at the
   game's rate (TUNE.leanKey rad/s) while the lean is below the target, and the opposite key while it is above target + .08. */
function fly(H, o = {}) {
  const wind = o.windObj || C.newWind(o.seed || 3, -(o.wind || 0), o.varb === undefined ? 0 : o.varb);
  const J = C.newJump(H, wind, o.seed || 3), dt = 1 / 60;
  let went = false, took = false, landed = false, air = 0, minLean = 9, maxLean = -9, step = 0;
  while (step++ < 60 * 40 && !(J.landed && J.t > .05) && J.phase !== 'fallen') {
    const inp = { lean: 0 };
    if (J.phase === 'gate' && !went) { inp.go = true; went = true; }
    if (J.phase === 'inrun' && !took && !J.airborne && (H.takeoffX - J.X) / Math.max(1, J.speed) < (o.at || .175)) { inp.jump = true; took = true; }
    if (J.phase === 'flight') {
      air += dt;
      const target = o.lean === undefined ? .1 : o.lean;
      if (target !== null) { const k = C.TUNE.leanKey * dt; if (J.lean < target - .01) inp.lean += k; else if (J.lean > target + .08) inp.lean -= k; }
      const h = J.y - J.ground, rate = -J.vy - J.vx * Math.tan(J.slopeView === undefined ? 0 : -J.slopeView), ttc = rate > .3 ? h / rate : 99;
      if (!landed && J.t > .4 && (ttc < .08 || h < .2)) { inp.jump = true; landed = true; }
      if (J.ph < 8) { minLean = Math.min(minLean, J.lean); maxLean = Math.max(maxLean, J.lean); }   // before the landing preparation (which sits the rider upright)
    }
    C.step(J, dt, inp);
  }
  return { J, dist: J.dist, fell: J.fell, air: +air.toFixed(2), v0: J.v0 * 3.6, minLean, maxLean };
}
const wobble = H => C.simulate(H, C.autopilot(1), 0, 3);

/* ---- 1. hills: bigger, and the best flight lasts longer (not a slower animation: same 70 Hz physics) */
for (const h of C.HILLS) {
  const H = C.buildHill(h), J = C.newJump(H, 0, 3); let air = 0;
  const ap = C.autopilot(1);
  for (let n = 0; n < 70 * 90 && !(J.landed && J.t > .05) && J.phase !== 'fallen'; n++) { C.step(J, C.DT, { auto: ap }); if (J.airborne && !J.landed) air += C.DT; }
  const b = BASE[h.id];
  console.log(`   ${h.id} K-${h.K} HS-${h.HS}: best flight ${J.dist} m (baseline ${b ? b.dist : '-'}), air ${air.toFixed(2)} s (baseline ${b ? b.airT : '-'}), v0 ${(J.v0 * 3.6).toFixed(1)} km/h, inrun ${H.inrunLen.toFixed(1)} m`);
  check(!J.fell && J.dist <= h.HS * 1.05 && J.dist >= h.HS * .85, `${h.id}: best CPU flight lands at 0.85-1.05 HS (${J.dist} m of HS ${h.HS})`);
  if (!b) continue;   // hills added on 2026-12-22 have no baseline
  const f = h.id === 'mamut' ? 1.05 : 1.2;   // the baseline mammoth already flew 5.7 s
  check(air >= b.airT * f, `${h.id}: flight lasts >= ${f}x the baseline (${air.toFixed(2)} s vs ${b.airT} s)`);
  check(H.inrunLen > 0 && J.dist > b.dist * f, `${h.id}: flies >= ${f}x as far as the baseline hill (${J.dist} vs ${b.dist} m)`);
}
const def = C.HILLS.find(h => h.id === 'soltys');
check(def.K >= 90 && def.K <= 100, `default hill (soltys) is K-90..100 (baseline K-60): K-${def.K}`);
const defAir = (() => { const H = C.buildHill(def), J = C.newJump(H, 0, 3), ap = C.autopilot(1); let a = 0; for (let n = 0; n < 70 * 90 && !(J.landed && J.t > .05) && J.phase !== 'fallen'; n++) { C.step(J, C.DT, { auto: ap }); if (J.airborne && !J.landed) a += C.DT; } return a; })();
check(defAir >= BASE.soltys.airT * 1.35, `default hill: flight time >= 1.35x baseline (${defAir.toFixed(2)} s vs ${BASE.soltys.airT} s)`);
for (const h of C.HILLS) {
  const H = C.buildHill(h), d = [0, .5, 1].map(s => C.simulate(H, C.autopilot(s), 0, 3));
  check(d.every(x => !x.fell) && d[0].dist < d[1].dist && d[1].dist <= d[2].dist + .5 && d[0].dist > h.K * .5, `${h.id}: CPU skills all land and order the distance (${d.map(x => x.dist)})`);
}

/* ---- 2. leaning: the hold has to be visible in the pose AND in the trajectory */
const Hs = hill('soltys');
const best = fly(Hs, { lean: .1 }), off = fly(Hs, { lean: null }), up = fly(Hs, { lean: -.35 }), dive = fly(Hs, { lean: .55 });
console.log(`   soltys wind 0: lean .10 held ${best.dist} m | hands off ${off.dist} m (lean ${off.minLean.toFixed(2)}..${off.maxLean.toFixed(2)}) | sitting up ${up.dist} m | diving ${dive.dist} m`);
check(!best.fell && best.dist >= Hs.HS * .85, `a pilot holding the lean lands the flight (${best.dist} m, fell ${best.fell})`);
check(off.dist <= best.dist * .9, `hands off the lean key loses >= 10% (${off.dist} vs ${best.dist} m): the rider drifts back on his own`);
check(off.minLean < -.3, `hands off, the lean drifts backward by itself to ${off.minLean.toFixed(2)} rad (<= -0.3)`);
check(up.dist <= best.dist * .88 && dive.dist <= best.dist * .88, `sitting up (${up.dist}) and diving (${dive.dist}) both cost >= 12% against the held lean (${best.dist})`);
{   // 0.3 s of the forward key (the game's rate) moves the pose by a clearly visible angle
  const J = C.newJump(Hs, C.newWind(3, 0, 0), 3); let n = 0; const dt = 1 / 60;
  C.step(J, dt, { go: true });
  while (n++ < 60 * 20 && J.phase !== 'flight') { C.step(J, dt, { jump: (Hs.takeoffX - J.X) / Math.max(1, J.speed) < .175 && J.phase === 'inrun' }); }
  const pose0 = J.pose && J.pose.body, lean0 = J.lean;
  for (let i = 0; i < 18; i++) C.step(J, dt, { lean: C.TUNE.leanKey * dt });
  const pose1 = J.pose && J.pose.body, dl = J.lean - lean0;
  check(dl > .2, `0.3 s of the forward key = +${dl.toFixed(2)} rad of lean (>= 0.2)`);
  check(Number.isFinite(pose0) && Number.isFinite(pose1) && Math.abs(pose1 - pose0) >= 12 * C.DEG, `rider pose angle (J.pose.body) turns >= 12 deg for that 0.3 s (${Number.isFinite(pose1) ? ((pose1 - pose0) / C.DEG).toFixed(1) : 'no J.pose'} deg)`);
}

/* ---- 3. wind: measurable, monotonic, strong (the game scales the wind: this is gameplay, not a 1:1 physics claim) */
for (const id of ['wapnica', 'soltys', 'mamut']) {
  const H = hill(id), ws = [-3, -1.5, 0, 1.5, 3], d = ws.map(w => fly(H, { wind: w, lean: .1 }).dist);
  const mono = d.every((v, i) => i === 0 || v > d[i - 1]);
  console.log(`   ${id} wind ${ws.join('/')}: ${d.join(' / ')} m`);
  check(mono, `${id}: distance rises strictly with head wind (${d.join(' < ')})`);
  check(d[4] - d[0] >= H.HS * .12, `${id}: 3 m/s tail -> 3 m/s head wind is worth >= 12% of HS (${(d[4] - d[0]).toFixed(1)} m of ${H.HS})`);
}
{   // the horizontal wind is the air speed the jumper feels: the HUD value and the physics agree
  const W = C.newWind(7, -3, 0), J = C.newJump(Hs, W, 7);
  check(Math.abs(J.wind - 3) < 1e-9 && Math.abs(C.headwind(W) - 3) < 1e-9, `HUD head wind = physics head wind (${J.wind.toFixed(2)} m/s)`);
  const R = Array.from({ length: 200 }, (_, i) => C.windFor(i + 1, Hs)), mn = Math.min(...R), mx = Math.max(...R);
  check(mn <= -2.8 && mx >= 3.2, `drawn winds span tail ${mn} .. head ${mx} m/s (needs <= -2.8 and >= 3.2)`);
}
/* ---- 4. skis: every hill works with every CPU skill, and the two landings are a real choice */
for (const h of C.HILLS) {
  const H = C.buildHill(h, 'ski'), d = [0, .25, .5, .75, 1].map(s => C.simulate(H, C.autopilot(s), 0, 3));
  check(H.gear === 'ski' && d.every(x => !x.fell) && d[4].dist > d[0].dist && d[4].dist >= h.HS * .85 && d[4].dist <= h.HS * 1.05, `skis ${h.id}: all CPU skills land, the best near HS ${h.HS} (${d.map(x => x.dist)})`);
}
check(C.GEAR.ski.fallTele < C.GEAR.ski.fallTwo && C.GEAR.ski.twoPen > C.GEAR.sled.twoPen, 'skis: the telemark is riskier and worth more than two-footed');
console.log('\nFAILED:', fails ? fails + ' checks' : 'none');
process.exit(fails ? 1 : 0);
