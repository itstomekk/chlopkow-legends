/* WERTEPY — the board descriptor: flag, lobby, controls. Our own side-view motorbike game (own physics, tracks, art and sound).
   Physics, sound and the game screen load the first time the lobby opens, through one cached promise with a visible failure path. */
'use strict';
(() => {
  const BASE = (document.currentScript && document.currentScript.src) ? new URL('.', document.currentScript.src).href : 'js/boards/', IMG = new URL('../../img/arena/', BASE).href;
  const G = window.__wertepy = window.__wertepy || {}; let status = 'idle', loading = null;
  // names are listed here so the lobby can show them before the code arrives; the test compares them with the engine
  const TRACKS = [['sklep', 'PO JAJKA DO SKLEPU', 'EGGS FOR THE SHOP'], ['miedza', 'PRZEZ MIEDZĘ', 'ALONG THE FIELD EDGE'], ['melioranka', 'SKOK PRZEZ MELIORANKĘ', 'ACROSS THE DRAINAGE DITCH'], ['dachy', 'PO DACHACH', 'OVER THE ROOFS'], ['wapnica', 'DÓŁ NA WAPNICY', 'THE LIME PIT'], ['las', 'KORZENIE W LESIE', 'ROOTS IN THE WOOD'], ['stogi', 'STOGI PO ŻNIWACH', 'HAYSTACKS AFTER HARVEST'], ['odpust', 'Z POWROTEM POD KOŚCIÓŁ', 'BACK TO THE CHURCH']];
  const script = f => new Promise((ok, fail) => { const el = document.createElement('script'); el.src = BASE + f; el.async = false; el.onload = ok; el.onerror = () => { el.remove(); fail(new Error('load failed: ' + f)); }; document.head.appendChild(el); });
  const image = f => new Promise((ok, fail) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => fail(new Error('load failed: ' + f)); i.src = IMG + f; });
  function load() {
    if (status === 'ok') return Promise.resolve(); if (loading) return loading; status = 'loading';
    loading = Promise.all([['wertepy-core.js', 'wertepy-sound.js', 'wertepy-game.js'].reduce((p, f) => p.then(() => script(f)), Promise.resolve()), image('scenery.webp'), image('sky.webp'), fetch(IMG + 'arena.json').then(r => { if (!r.ok) throw new Error('arena.json ' + r.status); return r.json(); })])
      .then(([, scenery, sky, meta]) => { G.art = { scenery, sky, S: meta.scenery }; status = 'ok'; })
      .catch(e => { status = 'error'; loading = null; G.error = String(e); throw e; });
    return loading;
  }
  // the flag: free ground near the windmill, the first reachable spot on a widening ring
  function venue(A) {
    const a = (A.MAP.pois || []).find(p => p.key === 'windmill'); if (!a) return null; const x0 = a.x + 90, y0 = a.y + 70, g = window.__game, free = g && g.isSpawnReachable ? (x, y) => g.isSpawnReachable(x, y) : null;
    if (!free) return { x: x0, y: y0 };
    for (let r = 0; r <= 300; r += 24) for (let k = 0; k < 12; k++) { const x = Math.round(x0 + Math.cos(k * Math.PI / 6) * r), y = Math.round(y0 + Math.sin(k * Math.PI / 6) * r); if (free(x, y)) return { x, y }; } return null;
  }
  Object.assign(G, { load, TRACKS }); Object.defineProperty(G, 'status', { get: () => status, configurable: true });
  const touch = () => !!(window.matchMedia && matchMedia('(pointer: coarse)').matches);
  window.ARK_BOARD_REGISTER({
    id: 'wertepy', host: null, global: false, records: false, slotCount: 2, types: ['human', 'off'], pointer: true, load, status: () => status, venue,
    title: PL => (PL ? 'WERTEPY' : 'ROUGH TRACKS'), logName: PL => (PL ? 'Wertepy' : 'Rough tracks'), flagLabel: 'WERTEPY', flagColors: ['#2f7d4f', '#ffd21f'],
    sub: PL => (PL ? 'Stary motorek, miękkie sprężyny i koszyki jajek. Zbierz wszystkie i dowieź do wozu jak najszybciej. Balansuj ciałem, bo dotknięcie ziemi głową kończy jazdę.' : 'An old motorbike, soft springs and baskets of eggs. Collect them all and reach the cart as fast as you can. Shift your weight: if your head touches anything, the ride is over.'),
    cpuNote: PL => (PL ? 'We dwoje ścigacie się na podzielonym ekranie, a po wywrotce zaczynacie od startu. Solo jedziesz przeciw duchowi swojego rekordu.' : 'Two players race on a split screen and restart after a fall. Alone you ride against the ghost of your best time.'),
    actions: ['up', 'down', 'left', 'right', 'jump'],
    schemeName: { kb1: PL => (PL ? 'STRZAŁKI + SPACJA' : 'ARROWS + SPACE'), kb2: PL => 'W S A D + F' },
    keys: { kb1: { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', jump: 'Space' }, kb2: { up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD', jump: 'KeyF' } },
    get slotDefaults() { return [{ type: 'human', ctrl: touch() ? 'touch' : 'kb1' }, { type: 'off', ctrl: 'kb2' }]; },
    options: [{ key: 'track', label: PL => (PL ? 'trasa' : 'track'), default: 'sklep', values: PL => TRACKS.map((t, i) => [t[0], `${i + 1}. ${t[PL ? 1 : 2]}`]) }],
    preview(cv, opts) {
      const C = window.WERTEPY_CORE; if (!C) return; const t = C.TRACKS.find(q => q.id === opts.track) || C.TRACKS[0], e = t.ground[t.ground.length - 1][0], k = 192 / e, y = v => 50 + (v - 380) * k * 2.4, c = cv.getContext('2d'); cv.width = 192; cv.height = 101;
      c.fillStyle = '#8fc4e8'; c.fillRect(0, 0, 192, 101); c.fillStyle = '#5b3c22'; c.beginPath(); c.moveTo(0, 101); t.ground.forEach(p => c.lineTo(p[0] * k, y(p[1]))); c.lineTo(192, 101); c.fill(); (t.blocks || []).forEach(b => { c.beginPath(); b.forEach(p => c.lineTo(p[0] * k, y(p[1]))); c.fill(); });
      c.fillStyle = '#fff3b0'; t.eggs.forEach(p => c.fillRect(p[0] * k - 1, y(p[1]) - 1, 3, 3)); c.fillStyle = '#e2552b'; (t.forks || []).forEach(p => c.fillRect(p[0] * k - 1, y(p[1]) - 5, 2, 5)); c.fillStyle = '#7cff6b'; c.fillRect(t.goal[0] * k - 2, y(t.goal[1]) - 6, 4, 6); c.fillStyle = '#ffd21f'; c.fillRect(t.start[0] * k - 2, y(t.start[1]) - 4, 4, 4);
    },
    score: { unit: 'time', lower: true, medals: [60, 30, 20], cpuDefault: 0, format: v => `${v.toFixed(2)} s` },
    create: api => G.create(api, api.opts || {}),
  });
})();
