(() => {
  'use strict';
  /* Intro falcon on the boot splash (CHŁOPKÓW LEGENDS).
     When its sprites are loaded, a black cover hides the falcon painted on img/boot-logo.png (that corner of the
     logo is empty, the splash is black) and a pixel-exact copy takes its place. It takes off, circles the church
     once (front half in front of the logo and larger; back half behind the logo and smaller, so the tower hides it:
     a 3D loop) and lands on the shed's roof ridge. Cosmetic only: never changes or delays boot stages
     (js/loading-splash.js) and fades out with the logo. Reduced motion: the falcon simply sits on the roof.
     Missing sprite: nothing changes, the painted falcon stays. Sprites and frame data:
     gen/brand/build_intro_bird.py -> docs/img/intro-bird.json. */
  const overlay = document.getElementById('boot-splash');
  const logo = document.getElementById('boot-splash-logo');
  const LOGO_W = 768, LOGO_H = 544;
  const SHEETS = {
    takeoff: { src: 'img/intro-bird-takeoff.png', frames: 1, w: 146, h: 140 },
    fly: { src: 'img/intro-bird-fly.png', frames: 4, w: 103, h: 116, span: 99 },        // span: wing-to-beak width
    perch: { src: 'img/intro-bird-perch.png', frames: 3, w: 65, h: 95, feet: [35, 93], tall: 91 }
  };
  const TAKEOFF_BOX = [1, 0, 147, 140];        // painted falcon in boot-logo.png pixels
  const COVER_PAD = 3;                         // logo px around it (smoothed edges); no other art there
  const PERCH_AT = [248, 143];                 // shed roof ridge (feet), logo pixels
  const PERCH_TALL = .118;                     // perched bird height / logo width
  const HOLD_MS = 700, FLIGHT_MS = 4400, LAND_MS = 420, FPS = 9;
  // Loop waypoints, bird centre in logo fractions (u = x / width, v = y / height), s = wingspan / logo width,
  // b = behind the logo from this point on. Layer switches happen only where the bird is clear of the logo.
  const PATH = [
    { u: .096, v: .129, s: .19 },            // painted spot
    { u: .26, v: .40, s: .21 },
    { u: .55, v: .60, s: .23 },              // in front of the church
    { u: .92, v: .50, s: .19 },
    { u: 1.12, v: .30, s: .13, b: true },    // right turn, outside the logo -> goes behind
    { u: .85, v: .14, s: .10, b: true, glide: true },
    { u: .58, v: .13, s: .09, b: true, glide: true },   // behind the tower
    { u: .32, v: .10, s: .095, glide: true },          // empty sky above the shed -> back to the front
    { u: -.09, v: .20, s: .12 },             // left turn, outside the logo -> comes to the front
    { u: .10, v: .31, s: .15 },
    { u: .26, v: .17, s: .14 }               // flare above the ridge, then lands
  ];
  const state = { covered: false, status: 'idle', phase: '', frame: 0, layer: 'front', facing: 1, sheet: '', u: 0, v: 0, s: 0, landedAt: 0 };
  Object.defineProperty(window, '__introBird', { configurable: false, enumerable: false, value: state });
  if (!overlay || !logo) { state.status = 'no-overlay'; return; }
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const bird = document.createElement('div');
  bird.id = 'boot-splash-bird';
  bird.setAttribute('aria-hidden', 'true');
  const cover = document.createElement('div');   // hides the painted falcon once the animated one exists
  cover.id = 'boot-splash-bird-cover';
  cover.setAttribute('aria-hidden', 'true');
  overlay.append(cover, bird);
  const stage = () => (window.__arkBoot && window.__arkBoot.stage) || 'loading';

  // ---- path: Catmull-Rom through the waypoints, sampled and re-parametrised by on-screen length ----
  const ASPECT = LOGO_H / LOGO_W;
  const SAMPLES = [];
  (function sample() {
    const P = PATH, n = P.length;
    const at = i => P[Math.max(0, Math.min(n - 1, i))];
    for (let i = 0; i < n - 1; i++) {
      const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
      for (let k = 0; k < 24; k++) {
        const t = k / 24, t2 = t * t, t3 = t2 * t;
        const cr = key => .5 * (2 * p1[key] + (-p0[key] + p2[key]) * t + (2 * p0[key] - 5 * p1[key] + 4 * p2[key] - p3[key]) * t2
          + (-p0[key] + 3 * p1[key] - 3 * p2[key] + p3[key]) * t3);
        SAMPLES.push({ u: cr('u'), v: cr('v'), s: p1.s + (p2.s - p1.s) * t, b: !!p1.b, glide: !!p1.glide && !!p2.glide });
      }
    }
    const last = P[n - 1];
    SAMPLES.push({ u: last.u, v: last.v, s: last.s, b: !!last.b, glide: false });
    let len = 0;
    SAMPLES[0].d = 0;
    for (let i = 1; i < SAMPLES.length; i++) {
      const a = SAMPLES[i - 1], c = SAMPLES[i];
      len += Math.hypot(c.u - a.u, (c.v - a.v) * ASPECT);
      c.d = len;
    }
    SAMPLES.forEach(p => { p.d /= len; });
  })();
  function along(p) {   // p in 0..1 of path length
    let i = 1;
    while (i < SAMPLES.length - 1 && SAMPLES[i].d < p) i++;
    const a = SAMPLES[i - 1], c = SAMPLES[i], f = c.d > a.d ? (p - a.d) / (c.d - a.d) : 0;
    return { u: a.u + (c.u - a.u) * f, v: a.v + (c.v - a.v) * f, s: a.s + (c.s - a.s) * f, b: a.b, glide: a.glide, du: c.u - a.u };
  }
  const easeInOut = t => t * t * (3 - 2 * t);
  // The logo uses object-fit: contain, so on short screens the art is smaller than the <img> box.
  function artRect() {
    if (!logo.complete || !logo.naturalWidth) return null;
    const b = logo.getBoundingClientRect();
    if (!b.width || !b.height) return null;
    const k = Math.min(b.width / LOGO_W, b.height / LOGO_H), w = LOGO_W * k, h = LOGO_H * k;
    return { left: b.left + (b.width - w) / 2, top: b.top + (b.height - h) / 2, width: w, height: h };
  }
  window.__introBirdArtRect = artRect;

  // ---- drawing ----
  function show(sheet, frame, cssW, left, top, facing, layer) {
    const S = SHEETS[sheet], h = cssW * S.h / S.w;
    Object.assign(bird.style, {
      visibility: 'visible', width: cssW + 'px', height: h + 'px', zIndex: layer === 'back' ? '1' : '3',
      backgroundImage: `url(${S.src})`, backgroundSize: `${cssW * S.frames}px ${h}px`,
      backgroundPosition: `${-frame * cssW}px 0`,
      transform: `translate3d(${left}px, ${top}px, 0)${facing < 0 ? ' scaleX(-1)' : ''}`
    });
    state.frame = frame; state.layer = layer; state.facing = facing; state.sheet = sheet;
  }
  function drawCover(r) {
    const kx = r.width / LOGO_W, ky = r.height / LOGO_H;
    Object.assign(cover.style, {
      visibility: 'visible',
      left: r.left + (TAKEOFF_BOX[0] - COVER_PAD) * kx + 'px', top: r.top + (TAKEOFF_BOX[1] - COVER_PAD) * ky + 'px',
      width: (TAKEOFF_BOX[2] - TAKEOFF_BOX[0] + 2 * COVER_PAD) * kx + 'px', height: (TAKEOFF_BOX[3] - TAKEOFF_BOX[1] + 2 * COVER_PAD) * ky + 'px'
    });
    state.covered = true;
  }
  function drawTakeoff(r) {
    const k = r.width / LOGO_W;
    state.u = (TAKEOFF_BOX[0] + TAKEOFF_BOX[2]) / 2 / LOGO_W; state.v = (TAKEOFF_BOX[1] + TAKEOFF_BOX[3]) / 2 / LOGO_H;
    show('takeoff', 0, (TAKEOFF_BOX[2] - TAKEOFF_BOX[0]) * k, r.left + TAKEOFF_BOX[0] * k, r.top + TAKEOFF_BOX[1] * r.height / LOGO_H, 1, 'front');
  }
  function drawFly(r, q, frame) {
    const cssW = q.s * r.width * SHEETS.fly.w / SHEETS.fly.span, h = cssW * SHEETS.fly.h / SHEETS.fly.w;
    const cx = r.left + q.u * r.width, cy = r.top + q.v * r.height;
    state.u = q.u; state.v = q.v; state.s = q.s;
    show('fly', frame, cssW, cx - cssW / 2, cy - h / 2, q.du < 0 ? -1 : 1, q.b ? 'back' : 'front');
  }
  function drawPerch(r, frame) {
    const S = SHEETS.perch, cssH = PERCH_TALL * r.width * S.h / S.tall, cssW = cssH * S.w / S.h;
    const fx = r.left + PERCH_AT[0] * r.width / LOGO_W, fy = r.top + PERCH_AT[1] * r.height / LOGO_H;
    state.u = PERCH_AT[0] / LOGO_W; state.v = PERCH_AT[1] / LOGO_H;
    show('perch', frame, cssW, fx - S.feet[0] / S.w * cssW, fy - S.feet[1] / S.h * cssH, 1, 'front');
  }
  // Perched: a ruffle right after landing, then calm, glancing up now and then.
  const perchFrame = since => since < 320 ? 2 : (since % 2600 > 1900 ? 1 : 0);

  let t0 = 0;
  function tick(now) {
    const st = stage();
    if (st !== 'loading' && st !== 'logo-out') { finish(); return; }
    if (overlay.classList.contains('logo-missing')) { finish(); return; }
    const r = artRect();
    if (!r) { requestAnimationFrame(tick); return; }
    drawCover(r);
    if (reduced) {
      drawPerch(r, 0); state.status = state.phase = 'perched';
      requestAnimationFrame(tick); return;
    }
    if (!t0) t0 = now;
    const t = now - t0;
    if (t < HOLD_MS) {
      drawTakeoff(r); state.status = 'flying'; state.phase = 'hold';
    } else if (t < HOLD_MS + FLIGHT_MS) {
      const q = along(easeInOut((t - HOLD_MS) / FLIGHT_MS));
      const frame = q.glide ? 1 : Math.floor((t - HOLD_MS) / (1000 / FPS)) % 4;
      drawFly(r, q, frame); state.status = 'flying'; state.phase = 'loop';
    } else if (t < HOLD_MS + FLIGHT_MS + LAND_MS) {
      // Flare: wings up then level, glide down onto the ridge.
      const f = easeInOut((t - HOLD_MS - FLIGHT_MS) / LAND_MS), end = PATH[PATH.length - 1];
      const feetU = PERCH_AT[0] / LOGO_W, feetV = PERCH_AT[1] / LOGO_H;
      const q = { u: end.u + (feetU - end.u) * f, v: end.v + (feetV - .06 - end.v) * f, s: end.s - .02 * f, b: false, du: 1 };
      drawFly(r, q, f < .5 ? 0 : 1); state.status = 'flying'; state.phase = 'landing';
    } else {
      if (!state.landedAt) state.landedAt = now;
      drawPerch(r, perchFrame(now - state.landedAt)); state.status = state.phase = 'perched';
    }
    requestAnimationFrame(tick);
  }
  function finish() { state.status = 'done'; bird.remove(); cover.remove(); }
  function spriteMissing() { state.status = 'sprite-missing'; bird.remove(); cover.remove(); }   // painted falcon stays

  let pending = Object.keys(SHEETS).length, failed = false;
  for (const S of Object.values(SHEETS)) {
    const im = new Image();
    im.onload = () => { if (!failed && --pending === 0) { state.status = 'waiting'; requestAnimationFrame(tick); } };
    im.onerror = () => { if (!failed) { failed = true; spriteMissing(); } };
    im.src = S.src;
  }
})();
