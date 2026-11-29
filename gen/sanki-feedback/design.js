// CORE=path node gen/sanki-feedback/design.js K HS  — for a grid of design scales Kd, solve the straight inrun length `line`
// so the best CPU flight lands at ~0.97 HS. Prints the candidates; the chosen rows are copied by hand into HILLS (sanki-core.js).
const path = require('path'); const C = require(path.resolve(process.env.CORE || 'docs/js/boards/sanki-core.js'));
const [K, HS] = [+process.argv[2], +process.argv[3]];
const best = h => { const H = C.buildHill(h), J = C.newJump(H, 0, 3), ap = C.autopilot(1); let air = 0; for (let n = 0; n < 70 * 90 && !(J.landed && J.t > .05) && J.phase !== 'fallen'; n++) { C.step(J, C.DT, { auto: ap }); if (J.airborne && !J.landed) air += C.DT; } return { d: J.dist, fell: J.fell, v0: J.v0 * 3.6, air, len: H.inrunLen, drop: H.oy - H.inY(H.startX) < 0 ? H.inY(H.startX) - H.oy : 0 }; };
for (const f of (process.argv[4] ? process.argv[4].split(",").map(Number) : [1.1, 1.3, 1.5, 1.7, 1.9])) {
  const Kd = Math.round(K * f * 10) / 10; let lo = 1, hi = .45 * Kd, r;
  for (let i = 0; i < 22; i++) { const m = (lo + hi) / 2; r = best({ id: 'x', K, HS, Kd, line: m }); if (r.fell || r.d < .97 * HS) lo = m; else hi = m; }
  const line = Math.round(hi * 10) / 10; r = best({ id: 'x', K, HS, Kd, line });
  console.log(`Kd ${Kd} (${f}K) line ${line}: dist ${r.d} fell ${r.fell} v0 ${r.v0.toFixed(1)} km/h air ${r.air.toFixed(2)} s inrun ${r.len.toFixed(1)} m start height above edge ${r.drop.toFixed(1)} m`);
}
