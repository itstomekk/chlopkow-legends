/* BITWA O STODOŁĘ (EN: BATTLE FOR THE BARN) — the board descriptor on docs/js/board.js.
   Spec: plans/2026-10-18-bitwa-o-stodole-spec.md. Research: plans/research/2026-10-18-bitwa-o-stodole-battle-city.md.
   A rules-faithful Battle City (NES, 1985) with a farm theme, eight own stages and optional grain mowing.
   This file is the only part loaded with the page: the flag by the barn, the lobby and the controls. The rules
   (js/stodola-core.js, DOM-free), the sound (boards/stodola-sound.js) and the game screen (boards/stodola-game.js)
   load the first time the lobby opens, through one cached promise with a visible failure path. */
'use strict';
(() => {
  const BASE = (document.currentScript && document.currentScript.src) ? new URL('.', document.currentScript.src).href : 'js/boards/';
  const PARTS = ['../stodola-core.js', 'stodola-sound.js', 'stodola-game.js'];
  // stage names are listed here so the lobby can show them before the code arrives; the test compares them with the engine
  const STAGES = [
    ['ZA STODOŁĄ', 'BEHIND THE BARN'], ['STAW', 'THE POND'], ['MELIORANKA', 'THE MELIORANKA'], ['SAD', 'THE ORCHARD'],
    ['GŁÓWNA ULICA', 'MAIN STREET'], ['CMENTARZ', 'THE CEMETERY'], ['BOISKO', 'THE PITCH'], ['WAPNICA', 'THE LIME PIT'],
  ];
  /* Where the flag stands: by the village barn (JAZZ W STODOLE), resolved from the CURRENT map.json at runtime: the
     largest building right above the barn yard anchor (map.jazz), and a spot on the grass just off its west wall,
     clear of the yard benches, the quiz mark and the musician. Moving the barn moves the flag with it. */
  const VENUE = { kind: 'barn', anchor: 'jazz', minWidth: 90, offset: { dx: -22, dy: 12 } };
  const VENUE_RESOLVERS = {
    barn(A, v) {
      const M = A.MAP || {}, yard = M[v.anchor];
      if (!yard || !Number.isFinite(yard.x) || !Number.isFinite(yard.y)) return null;
      const barn = (M.objects || []).filter(o => o.w >= v.minWidth && o.x <= yard.x && o.x + o.w >= yard.x && o.base <= yard.y && yard.y - o.base < 90)
        .sort((a, b) => b.w * b.h - a.w * a.h)[0];
      return barn ? { x: Math.round(barn.x + v.offset.dx), y: Math.round(barn.base + v.offset.dy) } : null;
    },
    building() { return null; },   // TODO(later): a door / interior hook once buildings carry ids in map.json
  };

  let status = 'idle', loading = null;
  const S = window.__stodola = window.__stodola || {};
  function script(src) {
    return new Promise((ok, fail) => {
      const el = document.createElement('script'); el.src = src; el.async = false; el.dataset.board = 'stodola';
      el.onload = () => ok(); el.onerror = () => { el.remove(); fail(new Error(`load failed: ${src}`)); };
      document.head.appendChild(el);
    });
  }
  function load() {
    if (status === 'ready') return Promise.resolve();
    if (loading) return loading;
    status = 'loading';
    loading = PARTS.reduce((p, f) => p.then(() => script(new URL(f, new URL(BASE, location.href)).href)), Promise.resolve())
      .then(() => { if (!window.STODOLA_CORE || !S.create) throw new Error('stodola parts did not register'); status = 'ready'; })
      .catch(e => { status = 'error'; loading = null; S.error = String(e); throw e; });   // the next lobby open tries again
    return loading;
  }
  const venue = A => (VENUE_RESOLVERS[VENUE.kind] || (() => null))(A, VENUE);
  Object.assign(S, { STAGES, VENUE, load, venue });

  // Short screens (phones in landscape): the shared lobby is tightened so START stays in view.
  const style = document.createElement('style');
  style.textContent = '@media (max-height:560px){'
    + '#board-overlay[data-board=stodola] section{padding:8px 12px!important}'
    + '#board-overlay[data-board=stodola] h2{font-size:20px!important;margin:0!important}'
    + '#board-overlay[data-board=stodola] p{margin:3px 0!important;font-size:11px!important;line-height:1.3!important}'
    + '#board-overlay[data-board=stodola] #board-error{min-height:0!important}'
    + '#board-overlay[data-board=stodola] .board-slot{padding:2px 6px!important}'
    + '#board-overlay[data-board=stodola] .board-slot>div,#board-overlay[data-board=stodola] .board-slot canvas{height:40px!important;width:32px!important}'
    + '#board-overlay[data-board=stodola] #board-preview{display:none!important}'
    + '#board-overlay[data-board=stodola] button{min-height:34px!important}}';
  document.head.appendChild(style);

  const lang = () => (window.ARK && window.ARK.LANG === 'en' ? 'en' : 'pl');

  window.ARK_BOARD_REGISTER({
    id: 'stodola', host: null, global: false, slotCount: 2, types: ['human', 'off'], pointer: true,
    slotDefaults: [{ type: 'human' }, { type: 'off' }],   // controls are left to the framework: keyboard, or touch on phones
    title: PL => (PL ? 'BITWA O STODOŁĘ' : 'BATTLE FOR THE BARN'),
    sub: PL => (PL
      ? 'Broń stodoły na ośmiu polach, po 20 maszyn na każdym. Jeden przycisk strzela jak w starych Tankach: jedno wciśnięcie to jeden ziemniak. Uważaj, własny strzał też niszczy stodołę.'
      : 'Defend the barn on eight fields, 20 machines on each. One button fires, like the old Battle City: one press is one potato. Careful, your own shot destroys the barn too.'),
    cpuNote: PL => (PL ? '1 albo 2 graczy razem. Trafienie partnera tylko go ogłusza.' : '1 or 2 players together. Hitting your partner only stuns them.'),
    logName: PL => (PL ? 'Bitwa o stodołę' : 'Battle for the barn'),
    resultTitle: (PL, rows) => { const r = rows[0] || {}; return [(r.proof && r.proof.title) || '', r.proof && r.proof.won ? '#7cff6b' : '#ff6b5e']; },
    get flagLabel() { return lang() === 'pl' ? 'STODOŁA' : 'BARN'; },
    flagColors: ['#a8452a', '#f5f0e0'],
    actions: ['up', 'left', 'down', 'right', 'fire'],
    keys: {
      kb1: { up: 'ArrowUp', left: 'ArrowLeft', down: 'ArrowDown', right: 'ArrowRight', fire: 'Space' },
      kb2: { up: 'KeyW', left: 'KeyA', down: 'KeyS', right: 'KeyD', fire: 'KeyF' },
    },
    options: [
      { key: 'stage', label: PL => (PL ? 'od etapu' : 'start at'), default: '1',
        values: PL => STAGES.map((s, i) => [String(i + 1), `${i + 1}. ${s[PL ? 0 : 1]}`]) },
      { key: 'roster', label: PL => (PL ? 'przeciwnicy' : 'enemies'), default: 'classic',
        values: PL => (PL ? [['classic', 'coraz trudniejsi'], ['mixed', 'od razu trudni']] : [['classic', 'harder every stage'], ['mixed', 'hard from the start']]) },
      { key: 'mow', label: PL => (PL ? 'koszenie' : 'mowing'), default: 'yes',
        values: PL => (PL ? [['yes', 'tak'], ['no', 'nie']] : [['yes', 'yes'], ['no', 'no']]) },
    ],
    preview(canvas, opts) {   // the field of the starting stage
      const C = window.STODOLA_CORE; if (!C) return;
      const st = C.STAGES[(+opts.stage || 1) - 1] || C.STAGES[0];
      canvas.width = canvas.height = 104; canvas.style.width = '104px';
      const c = canvas.getContext('2d'), COL = { B: '#d9a441', n: '#d9a441', s: '#d9a441', w: '#d9a441', e: '#d9a441', S: '#a9a9a9', '~': '#3b7bd0', G: '#c9b23c', I: '#cfe4ee', H: '#c0432b' };
      c.fillStyle = '#4a3322'; c.fillRect(0, 0, 104, 104);
      st.map.forEach((row, y) => [...row].forEach((ch, x) => {
        if (!COL[ch]) return; c.fillStyle = COL[ch];
        c.fillRect(x * 8, y * 8 + (ch === 's' ? 4 : 0), ch === 'w' || ch === 'e' ? 4 : 8, ch === 'n' || ch === 's' ? 4 : 8);
      }));
    },
    score: { unit: 'points', lower: false, medals: [4000, 12000, 24000], cpuDefault: 0, format: v => `${Math.round(v)} ${lang() === 'pl' ? 'pkt' : 'pts'}` },
    load, status: () => status,
    venue,
    create(api) { return S.create(api); },
  });
})();
