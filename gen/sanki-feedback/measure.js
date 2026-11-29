// node gen/sanki-feedback/measure.js [core.js] — flight metrics of the sled hills (baseline vs new), no wind, seed 3
const C = require(require('path').resolve(process.argv[2] || 'docs/js/boards/sanki-core.js'));
const DT = C.DT, out = {};
function run(H, ctrl, wind, seed) {
  const J = C.newJump(H, wind, seed); let air = 0, hmax = 0, n = 0, inrunT = 0, vmax = 0;
  for (; n < 70 * 90 && !(J.landed && J.t > .05) && J.phase !== 'fallen'; n++) {
    C.step(J, DT, { auto: ctrl });
    if (J.phase === 'inrun') inrunT += DT;
    if (J.airborne && !J.landed) { air += DT; hmax = Math.max(hmax, J.y - J.ground); }
  }
  return { d: J.dist, fell: J.fell, pts: J.points, v0kmh: +(J.v0 * 3.6).toFixed(1), airT: +air.toFixed(2), hmax: +hmax.toFixed(1), inrunT: +inrunT.toFixed(2), lean: +J.lean.toFixed(2) };
}
for (const h of C.HILLS) {
  const H = C.buildHill(h);
  out[h.id] = { K: h.K, HS: h.HS, inrunLen: +H.inrunLen.toFixed(1), skills: [0, .5, 1].map(s => run(H, C.autopilot(s), 0, 3)) };
}
console.log(JSON.stringify(out));
for (const [k, v] of Object.entries(out)) { console.log(k, `K${v.K}/HS${v.HS} inrun ${v.inrunLen} m`); for (const s of v.skills) console.log('  ', JSON.stringify(s)); }
