/* Local winter pilot. No state, requests or hooks on the normal URL. */
'use strict';
(() => {
  if (new URLSearchParams(location.search).get('winter') !== '1') return;
  let mask = null, world = null;
  const api = window.ARK_WINTER = {
    enabled: true, active: false, error: null, metadata: null,
    intensityAt(x, y) {
      if (!api.active || !mask || !Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 || x >= world.w || y >= world.h) return 0;
      const ix = Math.min(mask.w - 1, Math.floor(x / world.w * mask.w));
      const iy = Math.min(mask.h - 1, Math.floor(y / world.h * mask.h));
      return mask.data[(iy * mask.w + ix) * 4] / 255;
    },
    async loadMap(load, map) {
      api.active = false; mask = null; api.error = null;
      try {
        const response = await fetch('data/winter-zone.json');
        if (!response.ok) throw new Error('Winter region metadata unavailable');
        const meta = await response.json(), m = meta.map;
        if (!m || m.w !== map.w || m.h !== map.h || m.scale !== map.scale || JSON.stringify(m.bbox) !== JSON.stringify(map.bbox)) throw new Error('Winter pack does not match this map');
        const [ground, objects, zone] = await Promise.all([load(meta.assets.ground), load(meta.assets.objects), load(meta.assets.mask)]);
        if (ground.width !== map.w || ground.height !== map.h || objects.width !== map.w || objects.height !== map.h || !zone.width || !zone.height) throw new Error('Winter asset dimensions do not match this map');
        const cv = document.createElement('canvas'); cv.width = zone.width; cv.height = zone.height;
        const c = cv.getContext('2d', { willReadFrequently: true }); c.drawImage(zone, 0, 0);
        mask = { w: zone.width, h: zone.height, data: c.getImageData(0, 0, zone.width, zone.height).data };
        world = map; api.metadata = meta; api.active = true;
        return { ground, objects };
      } catch (error) {
        api.error = error.message; api.active = false; mask = null;
        console.warn('Winter pilot unavailable; using the normal map:', error.message);
        return null;
      }
    },
  };
  window.__winterZone = api;

  let A = null, installed = false, previous = null, stride = 0, side = 1;
  let marks = [], audio = null;
  const state = api.effects = { intensity: 0, snowDrawn: 0, crunchCount: 0, windGain: 0, audioUnlocked: false, muted: true };
  const outdoor = () => !!(A && api.active && A.scene === 'play' && !A.room);
  api.currentIntensity = () => outdoor() ? api.intensityAt(A.P.x, A.P.y) : 0;
  api.footprints = () => marks.map(m => ({ ...m }));
  api.audioState = () => audio ? { state: audio.ac.state, masterGain: audio.master.gain.value, windGain: audio.wind.gain.value } : null;
  const muted = () => !!(document.hidden || !outdoor() || (window.MUSIC && window.MUSIC.muted));
  const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Browser-generated noise: no downloaded audio or license dependency. Created only by a real gesture.
  function unlockAudio() {
    if (!api.active || !A) return;
    try {
      if (!audio) {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) return;
        const ac = new Ctx(), master = ac.createGain(), wind = ac.createGain();
        master.gain.value = 0; wind.gain.value = .022;
        master.connect(ac.destination); wind.connect(master);
        const noise = ac.createBuffer(1, ac.sampleRate * 3, ac.sampleRate), data = noise.getChannelData(0);
        let seed = 4619;
        for (let i = 0; i < data.length; i++) { seed = (Math.imul(seed, 1664525) + 1013904223) | 0; data[i] = (seed >>> 0) / 2147483648 - 1; }
        const src = ac.createBufferSource(), filter = ac.createBiquadFilter();
        src.buffer = noise; src.loop = true; filter.type = 'lowpass'; filter.frequency.value = 460;
        src.connect(filter); filter.connect(wind); src.start();
        audio = { ac, master, wind, noise, src }; state.audioUnlocked = true;
      }
      if (audio.ac.state === 'suspended' && !document.hidden) audio.ac.resume().catch(() => {});
    } catch (error) { state.audioError = error.message; }
  }
  function syncAudio() {
    state.intensity = api.currentIntensity(); state.muted = muted();
    state.windGain = state.muted ? 0 : state.intensity * (.8 + .2 * Math.sin(A.time * .47));
    if (audio) {
      const now = audio.ac.currentTime, gain = audio.master.gain;
      gain.cancelScheduledValues(now); gain.setTargetAtTime(state.windGain, now, .22);
    }
  }
  function crunch() {
    if (!audio || muted() || state.intensity < .08) return;
    try {
      const { ac, master, noise } = audio, t = ac.currentTime;
      const src = ac.createBufferSource(), filter = ac.createBiquadFilter(), g = ac.createGain();
      src.buffer = noise; filter.type = 'bandpass'; filter.frequency.value = 1600; filter.Q.value = .65;
      g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(.15, t + .012); g.gain.exponentialRampToValueAtTime(.0001, t + .16);
      src.connect(filter); filter.connect(g); g.connect(master);
      src.start(t, (state.crunchCount * .217) % 2, .18); src.stop(t + .19);
      src.onended = () => { src.disconnect(); filter.disconnect(); g.disconnect(); };
      state.crunchCount++;
    } catch (error) { state.audioError = error.message; }
  }
  function update() {
    syncAudio();
    marks = marks.filter(m => A.time - m.t < 10);
    const p = A.P;
    if (!outdoor() || A.talk || !p.moving || p.air) { previous = { x: p.x, y: p.y }; stride = 0; return; }
    if (previous) {
      const dx = p.x - previous.x, dy = p.y - previous.y, distance = Math.hypot(dx, dy);
      if (distance < 36) {
        stride += distance;
        if (stride >= 6 && state.intensity > .15) {
          const d = distance || 1;
          marks.push({ x: p.x - dy / d * side * 2, y: p.y + dx / d * side * 2, angle: Math.atan2(dy, dx), t: A.time, intensity: state.intensity });
          if (marks.length > 96) marks.shift();
          side *= -1; stride = 0; crunch();
        }
      } else stride = 0;   // teleports must never draw a trail or trigger a crunch
    }
    previous = { x: p.x, y: p.y };
  }
  function worldEffects(push, S, inView) {
    syncAudio(); state.snowDrawn = 0;
    if (!outdoor()) return;
    push(-1000000, () => {
      const c = A.ctx; c.save(); c.fillStyle = '#6f899e';
      for (const m of marks) {
        if (!inView(m.x, m.y)) continue;
        const [x, y] = S(m.x, m.y), z = A.zoom;
        c.globalAlpha = .28 * m.intensity * Math.min(1, (10 - (A.time - m.t)) / 3);
        c.translate(x, y); c.rotate(m.angle); c.fillRect(-2 * z, -z, 4 * z, 2 * z); c.rotate(-m.angle); c.translate(-x, -y);
      }
      c.restore();
    });
    if (reduced()) return;
    push(1000000, () => {
      const c = A.ctx, cam = A.camera;
      if (!cam) return;
      const W = c.canvas.width, H = c.canvas.height;
      c.save(); c.fillStyle = '#fff';
      // World-anchored cells: each flake is clipped by the same geographic mask as the ground,
      // even when the player stands outside and looks across the boundary.
      const span = 45, x0 = Math.floor(-cam.ox / cam.zoom / span) - 1, y0 = Math.floor(-cam.oy / cam.zoom / span) - 1;
      const nx = Math.ceil(W / cam.zoom / span) + 3, ny = Math.ceil(H / cam.zoom / span) + 3;
      for (let iy = y0; iy < y0 + ny; iy++) for (let ix = x0; ix < x0 + nx; ix++) {
        const hash = ((Math.imul(ix, 73856093) ^ Math.imul(iy, 19349663)) >>> 0);
        const wx = (ix + (hash % 997) / 997) * span + Math.sin(A.time * .6 + hash % 31) * 5;
        const wy = iy * span + ((hash % 43 + A.time * (9 + hash % 7)) % span);
        const k = api.intensityAt(wx, wy);
        if (k < .04) continue;
        const [x, y] = S(wx, wy), size = Math.max(1, Math.round(cam.zoom * (hash % 4 ? .65 : 1.1)));
        if (x < 0 || y < 0 || x >= W || y >= H) continue;
        c.globalAlpha = k * (.45 + (hash % 5) * .1); c.fillRect(Math.round(x), Math.round(y), size, size); state.snowDrawn++;
      }
      c.restore();
    });
  }
  window.addEventListener('ark-ready', () => {
    if (installed || !api.active) return;
    installed = true; A = window.ARK;
    A.HOOKS.update.push(update); A.HOOKS.world.push(worldEffects);
    A.HOOKS.hud.push(() => { if (!outdoor()) state.snowDrawn = 0; syncAudio(); });
  });
  window.addEventListener('keydown', unlockAudio, true);
  window.addEventListener('pointerdown', unlockAudio, true);
  window.addEventListener('visibilitychange', () => { if (A) syncAudio(); });
  window.addEventListener('pagehide', () => { if (audio) { audio.src.stop(); audio.ac.close().catch(() => {}); audio = null; } });
})();
