/* SKOKI NARCIARSKIE — the ski jumper, drawn procedurally (loaded on demand with sanki-game.js). Our own drawing.
   An articulated side-view figure: two skis, two-segment legs (solved from the ankles and the hip), torso, arms and the
   character's head cut from the BIJATYKA 'stand' frame under a helmet and goggles (a drawn head with the character's hair
   colour when the sheet has no head box). The pose follows the physics (phase, knee extension, lean, ski angle) and is
   smoothed on the game clock, so the same jump always looks the same.
   Angles inside the figure are in degrees relative to the skis: 0 = toward the ski tips, 90 = straight up. */
'use strict';
(function () {
  const S = window.__sanki = window.__sanki || { tune: {} };
  const DEG = Math.PI / 180;
  // head box [x0, y0, x1, y1] inside the 'stand' frame of each character sheet (top of hair / cap to chin, facing right)
  const HEAD = {
    arek: [22, 3, 101, 74], artur: [44, 2, 111, 67], damian: [31, 4, 101, 75], edytka: [24, 2, 107, 66], ernest: [27, 3, 98, 66], ernest_bald: [27, 1, 97, 65],
    felcu: [27, 0, 108, 71], michal: [32, 1, 96, 68], renik: [28, 2, 112, 76], soltys: [29, 0, 108, 68], tomek: [26, 2, 112, 77], urban: [24, 2, 110, 72], wesoly: [40, 0, 114, 66],
  };
  const HAIR = { arek: '#6b4226', artur: '#4a3222', damian: '#e0b860', edytka: '#7a4a2a', ernest: '#c9c4b8', ernest_bald: '#b0562c', felcu: '#3a2c22', michal: '#8a7258', renik: '#8a4a2a', soltys: '#6a4a30', tomek: '#b08250', urban: '#6b4a2e', wesoly: '#b8b4ac' };
  const THIGH = 22, SHIN = 21, TORSO = 27, UARM = 15, FARM = 14, SKI_BACK = 56, SKI_FRONT = 70, ANKLE = 8, HEAD_H = 31, FAT = 1.24;   // the proportions of the village cast: a big head, chunky limbs

  const shade = (hex, k) => { const n = parseInt(hex.slice(1), 16), f = v => Math.max(0, Math.min(255, Math.round(k < 0 ? v * (1 + k) : v + (255 - v) * k))); return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`; };
  const dir = (a, len) => [Math.cos(a * DEG) * len, -Math.sin(a * DEG) * len];
  const add = (p, v) => [p[0] + v[0], p[1] + v[1]];

  // knee from ankle and hip, bending toward the ski tips
  function knee(ankle, hip) {
    let dx = hip[0] - ankle[0], dy = hip[1] - ankle[1], d = Math.hypot(dx, dy) || 1;
    const dd = Math.max(Math.abs(SHIN - THIGH) + .5, Math.min(SHIN + THIGH - .01, d)), a = (SHIN * SHIN - THIGH * THIGH + dd * dd) / (2 * dd), h = Math.sqrt(Math.max(0, SHIN * SHIN - a * a));
    const ux = dx / d, uy = dy / d, m = [ankle[0] + ux * a, ankle[1] + uy * a];
    const k1 = [m[0] - uy * h, m[1] + ux * h], k2 = [m[0] + uy * h, m[1] - ux * h];
    return k1[0] >= k2[0] ? k1 : k2;
  }

  /* ------------------------------------------------------------------ poses
     hx, hy  hip relative to the middle of the skis (px, y down), a1 / a2 near / far ankle along the ski, torso angle,
     u1 f1 / u2 f2 near and far upper arm / forearm angles, head tilt (deg, + = looking up), v = V opening of the far ski,
     lift = vertical offset of the far ski (px). */
  const P = (hx, hy, torso, u1, f1, o = {}) => Object.assign({ hx, hy, torso, u1, f1, u2: u1 + 4, f2: f1 + 4, a1: 0, a2: -3, head: 0, v: 0, lift: 0 }, o);
  const POSE = {
    gate: P(-20, -25, 68, -96, -62, { u2: -108, f2: -80, head: -4 }),
    tuck: P(-15, -27, 9, 196, 188, { head: 10 }),
    push: P(4, -46, 38, 205, 198, { head: 8 }),
    two: P(-10, -28, 62, -8, 14, { u2: 168, f2: 150, a1: 4, a2: -6 }),
    tele: P(-3, -31, 82, 2, 10, { u2: 178, f2: 168, a1: 20, a2: -22 }),
    prep: P(0, -41, 68, -20, 4, { u2: 200, f2: 176, a1: 8, a2: -9, v: 3 }),
    ride: P(-7, -37, 74, -55, -20, { u2: -70, f2: -40, a1: 8, a2: -8 }),
    cheer: P(-5, -39, 92, 28, 68, { u2: 150, f2: 112, a1: 10, a2: -10, head: 6 }),
    brake: P(-12, -33, 96, -15, 25, { u2: 195, f2: 160, a1: 12, a2: -6, v: -9 }),
    stand: P(0, -48, 88, -82, -76, { u2: -96, f2: -92, a1: 3, a2: -4 }),
  };
  const KEYS = Object.keys(POSE.tuck);
  const mixPose = (a, b, t) => { const o = {}; for (const k of KEYS) o[k] = a[k] + (b[k] - a[k]) * t; return o; };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  // flight: the body lies out over the skis; `attack` (deg between legs and skis) shrinks with the forward lean
  function flightPose(lean) {
    const th = clamp(36 - lean / DEG * .55, 17, 66), hip = dir(th, THIGH + SHIN - 2);
    return P(hip[0], hip[1] - ANKLE, th - 5, th + 186, th + 180, { head: 16, v: 18, lift: 11, a2: 2 });
  }

  // what the pose and the ski angle should be for a physics state (J or a replay snapshot). Returns { pose, ski (rad, nose up +), rate }
  function target(J, mem) {
    const fly = J.phase === 'flight';
    if (J.phase === 'gate') return { pose: POSE.gate, ski: J.pitch, rate: 12 };
    if (J.phase === 'inrun') {
      if (J.ph >= 4) return { pose: mixPose(POSE.tuck, POSE.push, clamp((J.knee - .54) / .5, 0, 1)), ski: J.pitch, rate: 22 };
      return { pose: mixPose(POSE.gate, POSE.tuck, clamp(J.t * 2.2, 0, 1)), ski: J.pitch, rate: 12 };
    }
    if (fly) {
      const path = -Math.atan2(J.vy, Math.max(1, J.vx));
      if (J.ph >= 8) {   // preparing the landing: straighten up, skis onto the slope
        const k = clamp((J.t - (J.prepAt || J.t)) * 4, 0, 1), want = J.land === 'tele' ? mixPose(POSE.prep, POSE.tele, k * .7) : mixPose(POSE.prep, POSE.two, k * .6);
        return { pose: want, ski: J.slopeSki === undefined ? path * .6 : J.slopeSki, rate: 11 };
      }
      const ski = J.ski + path * .38;
      if (J.t < .5) {   // the takeoff: from the push into the flight position
        const q = J.q === null || J.q === undefined ? 1 : J.q, from = mixPose(POSE.ride, POSE.push, q);
        return { pose: mixPose(from, flightPose(J.lean), clamp((J.t - .08) * 2.6, 0, 1)), ski: ski, rate: 16 };
      }
      const p = flightPose(J.lean), steer = clamp((J.lean - (mem.lean === undefined ? J.lean : mem.lean)) * 260, -14, 14) + Math.sin(J.t * 5.3) * 2.5;   // the arms steer
      p.u1 += steer; p.f1 += steer * 1.6; p.u2 -= steer * .7; p.f2 -= steer;
      return { pose: p, ski, rate: 9 };
    }
    // on the snow
    if (J.t < .75) return { pose: J.land === 'tele' ? POSE.tele : POSE.two, ski: J.pitch, rate: 18 };
    if (J.speed > 9 && J.t < 2.2) return { pose: mixPose(POSE.ride, J.land === 'tele' ? POSE.tele : POSE.two, clamp(1.5 - J.t, 0, 1)), ski: J.pitch, rate: 8 };
    if (J.braking || J.speed < 9) return { pose: J.speed > 2.5 ? POSE.brake : (J.good ? POSE.cheer : POSE.stand), ski: J.pitch, rate: 7 };
    return { pose: POSE.ride, ski: J.pitch, rate: 7 };
  }

  function create() { return { pose: null, ski: 0, lean: undefined, fellT: 0, a: 0 }; }
  function update(st, J, dt) {
    if (!J) return;
    const t = target(J, st), k = st.pose ? 1 - Math.exp(-dt * t.rate) : 1;
    st.pose = st.pose ? mixPose(st.pose, t.pose, k) : Object.assign({}, t.pose);
    st.ski += (t.ski - st.ski) * (st.a ? 1 - Math.exp(-dt * 14) : 1); st.a = 1;
    st.lean = J.lean;
  }

  /* ------------------------------------------------------------------ drawing */
  // a tapered capsule from a (radius ra) to b (radius rb)
  function capsule(c, a, b, ra, rb) {
    const ang = Math.atan2(b[1] - a[1], b[0] - a[0]), d = Math.hypot(b[0] - a[0], b[1] - a[1]), th = d > Math.abs(ra - rb) ? Math.acos((ra - rb) / d) : Math.PI / 2;
    c.beginPath(); c.arc(a[0], a[1], ra, ang + th, ang - th + Math.PI * 2); c.arc(b[0], b[1], rb, ang - th, ang + th); c.closePath(); c.fill();
  }
  // one body part made of capsules [a, b, ra, rb]: a common dark outline, then the fill, so joints stay clean
  function part(c, segs, col, out = 1.6) {
    segs = segs.map(([a, b, ra, rb]) => [a, b, ra * FAT, rb * FAT]);
    c.fillStyle = '#121726'; for (const [a, b, ra, rb] of segs) capsule(c, a, b, ra + out, rb + out);
    c.fillStyle = col; for (const [a, b, ra, rb] of segs) capsule(c, a, b, ra, rb);
  }
  function stripe(c, pts, col, w) { c.strokeStyle = col; c.lineWidth = w; c.lineCap = 'round'; c.lineJoin = 'round'; c.beginPath(); c.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]); c.stroke(); }
  function ski(c, col, stripe) {   // centred on the binding, lying along +x, tip turned up
    c.lineCap = 'round';
    const path = () => { c.beginPath(); c.moveTo(-SKI_BACK, -1.5); c.lineTo(-SKI_BACK + 4, 0); c.lineTo(SKI_FRONT - 9, 0); c.quadraticCurveTo(SKI_FRONT + 1, -.5, SKI_FRONT + 3, -9); };
    c.strokeStyle = '#10141f'; c.lineWidth = 6.4; path(); c.stroke();
    c.strokeStyle = col; c.lineWidth = 4; path(); c.stroke();
    c.strokeStyle = stripe; c.lineWidth = 1.4; c.beginPath(); c.moveTo(-SKI_BACK + 8, -.6); c.lineTo(SKI_FRONT - 12, -.6); c.stroke();
  }
  // the head: centre (x, y), height h, turned by `tilt` radians (+ = looks up)
  function head(c, x, y, h, tilt, player, art) {
    const id = player.atlas, box = HEAD[id], ready = !!(box && art && art.img && art.meta && art.meta.frames && art.meta.frames.stand);
    c.save(); c.translate(x, y); c.rotate(-tilt);
    let w = h * .96;
    if (ready) {
      const f = art.meta.frames.stand, bw = box[2] - box[0], bh = box[3] - box[1]; w = h * clamp(bw / bh, .88, 1.14);
      c.save(); c.beginPath(); c.ellipse(0, 0, w * .53, h * .53, 0, 0, 7); c.clip();   // caps, headphones and big hair stay under the helmet
      c.imageSmoothingEnabled = true; c.drawImage(art.img, f.x + box[0], f.y + box[1], bw, bh, -w / 2, -h / 2, w, h); c.restore();
    } else {
      c.fillStyle = '#f0c49a'; c.beginPath(); c.ellipse(1, 2, w * .42, h * .46, 0, 0, 7); c.fill();
      c.fillStyle = HAIR[id] || '#6b4a2e'; c.beginPath(); c.ellipse(-w * .14, -h * .06, w * .36, h * .4, 0, 0, 7); c.fill();
      c.fillStyle = '#f0c49a'; c.beginPath(); c.ellipse(w * .14, h * .1, w * .28, h * .34, 0, 0, 7); c.fill();
      c.fillStyle = '#1b2038'; c.fillRect(w * .2, 0, 2, 2.4); c.fillStyle = '#c98a6a'; c.fillRect(w * .12, h * .24, w * .18, 1.5);
    }
    // helmet: a dome from the nape over the forehead
    const R = w * .56, T = h * .57;
    const dome = () => { c.beginPath(); c.moveTo(-R * .86, h * .24); c.bezierCurveTo(-R * 1.18, -T * .5, -R * .55, -T * 1.14, R * .12, -T * 1.08); c.bezierCurveTo(R * .72, -T * 1.02, R * 1.03, -T * .62, R * .98, -h * .2); c.lineTo(R * .12, -h * .19); c.quadraticCurveTo(-R * .12, -h * .12, -R * .2, h * .08); c.quadraticCurveTo(-R * .42, h * .3, -R * .86, h * .24); c.closePath(); };
    dome(); c.fillStyle = player.color; c.fill(); c.strokeStyle = '#121726'; c.lineWidth = 1.5; c.stroke();
    c.strokeStyle = 'rgba(255,255,255,.75)'; c.lineWidth = 2; c.beginPath(); c.moveTo(-R * .55, -T * .72); c.quadraticCurveTo(0, -T * 1.0, R * .6, -T * .68); c.stroke();
    // goggles: strap round the helmet, a tinted lens over the eyes (the face stays readable)
    c.strokeStyle = '#121726'; c.lineWidth = 3; c.beginPath(); c.moveTo(-R * .78, -h * .04); c.quadraticCurveTo(-R * .1, -h * .17, R * .4, -h * .09); c.stroke();
    c.fillStyle = 'rgba(255,170,50,.62)'; c.strokeStyle = '#121726'; c.lineWidth = 1.3;
    c.beginPath(); c.moveTo(R * .3, -h * .14); c.lineTo(R * .98, -h * .13); c.quadraticCurveTo(R * 1.06, h * .03, R * .78, h * .06); c.lineTo(R * .4, h * .04); c.closePath(); c.fill(); c.stroke();
    c.fillStyle = 'rgba(255,255,255,.8)'; c.fillRect(R * .72, -h * .1, R * .18, 1.6);
    c.restore();
  }
  // the figure for a pose, origin = the snow under the binding, +x = ski tips. `skis`: draw them (false while they fly off)
  function figure(c, p, player, art, skis = true) {
    const col = player.color, far = shade(col, -.34), trim = '#f5f7fb', boot = '#232a44';
    const hip = [p.hx, p.hy], a1 = [p.a1, -ANKLE], a2 = [p.a2, -ANKLE - p.lift];
    const sh = add(hip, dir(p.torso, TORSO));
    const arm = (u, f) => { const s = add(sh, dir(p.torso + 180, 4)), e = add(s, dir(u, UARM)); return [s, e, add(e, dir(f, FARM))]; };
    const drawArm = (a, fill, glove) => { part(c, [[a[0], a[1], 4.6, 3.6], [a[1], a[2], 3.6, 2.8]], fill); part(c, [[a[2], add(a[2], [1.5, .5]), 3.3, 3]], glove, 1); };
    const leg = (ankle, fill) => { const k = knee(ankle, hip); part(c, [[ankle, k, 3.6, 5], [k, hip, 5, 6.8]], fill); return k; };
    const bootAt = (ankle, fill) => part(c, [[[ankle[0] - .5, ankle[1] - 2], [ankle[0] - 1, ankle[1] + 3], 4, 4], [[ankle[0] - 2, ankle[1] + 3], [ankle[0] + 7, ankle[1] + 4], 3.6, 2.6]], fill, 1.1);
    // far side first: ski (opened into the V in flight), leg, boot, arm
    if (skis) { c.save(); c.translate(p.a2, -p.lift); c.rotate(-p.v * DEG); ski(c, '#3c4766', col); c.restore(); }
    drawArm(arm(p.u2, p.f2), far, '#2b3147');
    leg(a2, far); bootAt(a2, '#171c30');
    if (skis) { c.save(); c.translate(p.a1, 0); ski(c, '#e9eef8', col); c.restore(); }
    // near leg, torso, neck, head, near arm
    const k1 = leg(a1, col); stripe(c, [[a1[0], a1[1] - 3], k1, hip], trim, 1.8); bootAt(a1, boot);
    const mid = add(hip, dir(p.torso, TORSO * .6)), top = add(hip, dir(p.torso, TORSO - 3));
    const tilt = clamp(p.torso - 72 + p.head, -24, 14), hc = add(sh, dir(clamp(p.torso * .62 + 34, 36, 98), HEAD_H * .56));
    part(c, [[sh, hc, 4, 4]], '#e9b890', 1);   // neck
    part(c, [[hip, mid, 6.8, 8], [mid, top, 8, 7.4]], col);
    stripe(c, [hip, mid, top], trim, 2.2);
    // the start number bib
    const bib = add(hip, dir(p.torso, TORSO * .6));
    c.save(); c.translate(bib[0], bib[1]); c.rotate((90 - p.torso) * DEG); c.fillStyle = '#f5f7fb'; c.fillRect(-5.5, -6.5, 11, 12); c.fillStyle = '#1b2038'; c.fillRect(-1.3, -4, 2.6, 7); c.restore();
    head(c, hc[0] + 1.5, hc[1] - .5, HEAD_H, tilt * DEG, player, art);
    const na = arm(p.u1, p.f1); drawArm(na, shade(col, .06), '#1c2233'); stripe(c, na, trim, 1.4);
  }
  // the cast is pixel art: draw into a small canvas, make the edges hard, enlarge it twice without smoothing
  const PXS = 2, bufs = {};
  function pixel(c, x, y, size, fn) {
    const b = bufs[size] || (bufs[size] = (() => { const cv = document.createElement('canvas'); cv.width = cv.height = size; return { cv, g: cv.getContext('2d', { willReadFrequently: true }) }; })()), g = b.g;
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, size, size); g.setTransform(1 / PXS, 0, 0, 1 / PXS, size / 2, size * .66); fn(g);
    const im = g.getImageData(0, 0, size, size), d = im.data; for (let i = 3; i < d.length; i += 4) d[i] = d[i] > 105 ? 255 : 0; g.putImageData(im, 0, 0);
    const sm = c.imageSmoothingEnabled; c.imageSmoothingEnabled = false; c.drawImage(b.cv, Math.round(x) - size / 2 * PXS, Math.round(y) - Math.round(size * .66 * PXS), size * PXS, size * PXS); c.imageSmoothingEnabled = sm;
  }
  // draw at screen (x, y) = the snow under the binding, rotated with the skis
  function draw(c, st, x, y, player, art, scale = 1) {
    if (!st.pose) return;
    pixel(c, x, y, 140, g => { g.rotate(-st.ski); g.scale(scale, scale); figure(g, st.pose, player, art); });
  }
  // a fall: the jumper tumbles and ends up in the snow, the skis come off and fly their own way. t = seconds since the touchdown
  function tumble(c0, st, x, y, player, art, t, slope, scale = 1) { pixel(c0, x, y, 280, c => tumbling(c, player, art, t, slope, scale)); }
  function tumbling(c, player, art, t, slope, scale) {
    const air = Math.max(0, 1 - t / 1.3);
    c.save(); c.rotate(-slope); c.scale(scale, scale);
    [[-1, 74, -9, '#e9eef8'], [1, 62, 13, '#46506b']].forEach(([side, v, spin, col], i) => {
      const tt = Math.min(t, 1.5), sx = side * v * tt + (i ? 10 : -6), sy = -Math.max(0, (95 + i * 30) * tt - 120 * tt * tt) - 2;
      c.save(); c.translate(sx, sy); c.rotate(spin * Math.min(tt, .9 + i * .25)); ski(c, col, i ? 'rgba(255,255,255,.3)' : player.color); c.restore();
    });
    const roll = P(-2, -9, 172, 130 + Math.sin(t * 17) * 50 * air, 100 + Math.cos(t * 13) * 70 * air, { u2: 48 - Math.sin(t * 15) * 60 * air, f2: 20, a1: 36, a2: 18 - 10 * air, lift: 16, head: -20 });   // ends up on his back
    const spin = t < 1.3 ? (1 - air * air) * Math.PI * 4 : 0;
    c.translate(0, -16 - Math.abs(Math.sin(t * 7)) * 22 * air); c.rotate(spin); c.translate(0, 18);
    figure(c, roll, player, art, false);
    c.restore();
  }
  // a standing jumper (the podium), origin at the feet, facing right
  function standing(c, x, y, player, art, scale = 1, cheer = 0, time = 0) {
    const p = cheer ? mixPose(POSE.stand, POSE.cheer, cheer) : Object.assign({}, POSE.stand);
    if (cheer) { p.f1 += Math.sin(time * 9) * 10; p.f2 -= Math.sin(time * 9) * 10; }
    p.a1 = 4; p.a2 = -6; p.hx = 0;
    c.save(); c.translate(x, y); c.scale(scale, scale); figure(c, p, player, art, false); c.restore();
  }
  S.jumper = { create, update, draw, tumble, standing, head, HEAD, POSE, target };
})();
