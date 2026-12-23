/* SKOKI NARCIARSKIE (ski jumping, with a sled variant) — the board descriptor. Plan: plans/2026-10-16-sanki-ski-jump.md.
   A remake of the Deluxe Ski Jump 2 gameplay (from its public description, no code or art copied). The board id and the
   save keys stay 'sanki' (it shipped as a sled game), so old records survive. This file is the only part loaded with the
   page: the flag, the lobby texts, the controls and the score rules. The physics (sanki-core.js), the figures and the
   game (sanki-game.js) load the first time the lobby opens, through one cached promise with a visible failure path. */
'use strict';
(() => {
  const BASE = (document.currentScript && document.currentScript.src) ? new URL('.', document.currentScript.src).href : 'js/boards/';
  const PARTS = ['sanki-core.js', 'sanki-art.js', 'sanki-jumper.js', 'sanki-sound.js', 'sanki-game.js'];
  // hill names are listed here so the lobby can show them before the code arrives; the test compares them with sanki-core.js
  const HILLS = [
    { id: 'wapnica', pl: 'GÓRKA NA WAPNICY K-70', en: 'WAPNICA HILLOCK K-70' },
    { id: 'kosciol', pl: 'SKOCZNIA ZA KOŚCIOŁEM K-90', en: 'THE HILL BEHIND THE CHURCH K-90' },
    { id: 'soltys', pl: 'SKOCZNIA SOŁTYSA K-100', en: 'THE MAYOR\'S HILL K-100' },
    { id: 'mamut', pl: 'MAMUT ZA ELEWATOREM K-140', en: 'THE MAMMOTH BEHIND THE SILO K-140' },
    { id: 'melioranka', pl: 'MAMUT NAD MELIORANKĄ K-185', en: 'THE MAMMOTH OVER THE MELIORANKA K-185' },
  ];
  // where the hill stands (Tomek, 2026-10-16): on the grass between the rectory and the river, half way from the
  // rectory POI to the nearest Melioranka point north of it. Resolved against the current map.json at runtime.
  const VENUE = { kind: 'between', from: { poi: 'rectory' }, to: { water: 'north' }, t: .5 };
  const VENUE_RESOLVERS = {
    between(A, v) {
      const M = A.MAP || {}, a = (M.pois || []).find(p => p.key === v.from.poi); if (!a) return null;
      const w = (M.water || []).filter(p => p.y < a.y).sort((p, q) => Math.hypot(p.x - a.x, p.y - a.y) - Math.hypot(q.x - a.x, q.y - a.y))[0]; if (!w) return null;
      return { x: Math.round(a.x + (w.x - a.x) * v.t), y: Math.round(a.y + (w.y - a.y) * v.t) };
    },
    flag(A, v) {
      const a = A.MAP && A.MAP[v.anchor.key]; if (!a || !Number.isFinite(a[v.anchor.x]) || !Number.isFinite(a[v.anchor.y])) return null;
      const r = Number.isFinite(a[v.anchor.r]) ? a[v.anchor.r] : 0;
      return { x: Math.round(a[v.anchor.x] + v.offset.dx), y: Math.round(a[v.anchor.y] - r + v.offset.dy) };
    },
    building() { return null; },   // TODO(later): a door / interior hook once buildings carry ids in map.json
  };
  let status = 'idle', loading = null;
  const S = window.__sanki = window.__sanki || { tune: {} };
  function script(src) {
    return new Promise((ok, fail) => {
      const el = document.createElement('script'); el.src = src; el.async = false; el.dataset.board = 'sanki';
      el.onload = () => ok(); el.onerror = () => { el.remove(); fail(new Error(`load failed: ${src}`)); };
      document.head.appendChild(el);
    });
  }
  function load() {
    if (status === 'ok') return Promise.resolve();
    if (loading) return loading;
    status = 'loading';
    loading = PARTS.reduce((p, f) => p.then(() => script(BASE + f)), Promise.resolve())
      .then(() => { if (!S.create) throw new Error('sanki-game.js did not register'); status = 'ok'; })
      .catch(e => { status = 'error'; loading = null; S.error = String(e); });   // the next lobby open tries again
    return loading;
  }
  Object.assign(S, { HILLS, VENUE, load, venue: A => (VENUE_RESOLVERS[VENUE.kind] || (() => null))(A, VENUE) });
  Object.defineProperty(S, 'status', { get: () => status, configurable: true });

  window.ARK_BOARD_REGISTER({
    id: 'sanki', host: null, global: false, sharedControls: true,
    title: PL => (PL ? 'SKOKI NARCIARSKIE' : 'SKI JUMPING'),
    sub: PL => (PL
      ? 'Na nartach albo na sankach. Ruszasz z belki, przy samym progu wybijasz się, w locie TRZYMASZ pochylenie do przodu (strzałka w dół albo mysz poniżej punktu wybicia), bo sam z siebie odchylasz się do tyłu. Wiatr w twarz niesie dalej, w plecy skraca. Przed zeskokiem lądujesz: na dwie nogi bezpiecznie albo telemarkiem za lepsze noty, ale łatwiej o upadek (na sankach: na dwie płozy albo z ręką w górze).'
      : 'On skis or on a sled. Push off the bar, take off right at the edge, HOLD the forward lean in the air (down arrow, or the mouse below the takeoff point) because you keep tipping back on your own. A head wind carries further, a tail wind cuts it short. Before the slope, land: two-footed to be safe, or a telemark for better marks at a higher risk of a fall (on a sled: both runners, or a hand up).'),
    logName: PL => (PL ? 'Skoki narciarskie' : 'Ski jumping'),
    get flagLabel() { const A = window.ARK; return A && A.LANG === 'pl' ? 'SKOCZNIA' : 'SKI JUMP'; },
    flagColors: ['#d8262c', '#ffffff'],
    actions: ['jump', 'tele', 'up', 'down'],
    keys: {
      kb1: { jump: 'Space', tele: 'Enter', up: 'ArrowUp', down: 'ArrowDown' },
      kb2: { jump: 'KeyA', tele: 'KeyD', up: 'KeyW', down: 'KeyS' },
      kb3: { jump: 'KeyJ', tele: 'KeyL', up: 'KeyI', down: 'KeyK' },
      kb4: { jump: 'Numpad4', tele: 'Numpad6', up: 'Numpad8', down: 'Numpad5' },
    },
    pointer: true,
    options: [
      { key: 'gear', label: PL => (PL ? 'sprzęt' : 'gear'), values: PL => [['ski', PL ? 'NARTY' : 'SKIS'], ['sled', PL ? 'SANKI' : 'SLED']], default: 'ski' },
      { key: 'mode', label: PL => (PL ? 'tryb' : 'mode'), values: PL => [['single', PL ? 'KONKURS (2 serie)' : 'CONTEST (2 rounds)'], ['cup', PL ? 'PUCHAR CHŁOPKOWA (wszystkie skocznie)' : 'CHŁOPKÓW CUP (all hills)']], default: 'single' },
      { key: 'hill', label: PL => (PL ? 'skocznia (konkurs)' : 'hill (contest)'), values: PL => [...HILLS.map(h => [h.id, PL ? h.pl : h.en]), ['random', PL ? 'LOSOWA' : 'RANDOM']], default: 'soltys' },
    ],
    unranked: opts => !!opts && opts.mode === 'cup',   // the cup keeps its own table: no single-contest records, medals or benchmark
    cpuNote: (PL, v, src) => (PL ? `PRZECIĘTNIAK = przeciętny skoczek (${src === 'local' ? 'średnia z tego komputera' : 'jeszcze brak wyników'}): ${v} za dwa skoki. KOMPUTER skacze trochę lepiej albo gorzej. Gracze mogą mieć to samo sterowanie, skaczecie po kolei.` : `AVERAGE JOE = the average jumper (${src === 'local' ? 'mean on this computer' : 'no results yet'}): ${v} for two jumps. COMPUTER jumps a bit better or worse. Players may share controls, you jump in turns.`),
    score: { unit: 'points', lower: false, medals: [200, 230, 250], cpuDefault: 205, traceLen: 0, format: v => `${v.toFixed(1)} ${window.ARK && window.ARK.LANG !== 'pl' ? 'pts' : 'pkt'}` },
    load, status: () => status,
    venue: A => S.venue(A),
    create(api) { return S.create(api, api.opts || {}); },
  });
})();
