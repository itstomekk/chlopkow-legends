/* BITWA O STODOŁĘ (EN: BATTLE FOR THE BARN) — greybox board on docs/js/board.js.
   Spec: plans/2026-10-18-bitwa-o-stodole-spec.md. Research: plans/research/2026-10-18-bitwa-o-stodole-battle-city.md.
   A rules-faithful Battle City (NES, 1985) with a farm theme. This file is only the shell: lobby entry, input mapping,
   greybox drawing (coloured blocks, no sprites yet) and the HUD. Every rule lives in the DOM-free engine
   docs/js/stodola-core.js (window.STODOLA_CORE), loaded on demand the first time the board opens.
   Input: the board framework gives press events (one per new key press, auto-repeat ignored) and held state.
   Direction = the most recently pressed direction key still held (a NES d-pad has one direction at a time);
   fire = true only on the frame of a new press (the original fires on the press edge, holding does not repeat).
   No computer players: 1 or 2 humans in co-op. No flag on the village map yet: ?play=stodola or the ?dev=1 panel. */
'use strict';
(() => {
  const CORE_SRC = 'js/stodola-core.js';
  let coreState = 'idle', corePromise = null;
  function loadCore() {
    if (window.STODOLA_CORE) { coreState = 'ready'; return Promise.resolve(window.STODOLA_CORE); }
    if (corePromise) return corePromise;
    coreState = 'loading';
    corePromise = new Promise((resolve, reject) => {
      const s = document.createElement('script'); s.src = CORE_SRC; s.async = true;
      s.onload = () => { if (window.STODOLA_CORE) { coreState = 'ready'; resolve(window.STODOLA_CORE); } else { coreState = 'error'; corePromise = null; reject(new Error('STODOLA_CORE missing')); } };
      s.onerror = () => { coreState = 'error'; corePromise = null; s.remove(); reject(new Error('stodola-core.js failed to load')); };
      document.head.appendChild(s);
    });
    return corePromise;
  }

  const FIELD = 208, K = 2.4;                 // logical field px and its scale on the 960x540 board
  const FX = 150, FY = Math.round((540 - FIELD * K) / 2);
  const DIRS = ['up', 'left', 'down', 'right'];   // index = STODOLA_CORE.DIR value (UP 0, LEFT 1, DOWN 2, RIGHT 3)
  const COL = {
    bg: '#5c5c5c', field: '#000', brick: '#c98a2b', brickDark: '#8a5a17', steel: '#b9b9b9', steelDark: '#7a7a7a',
    water: '#2c6fd8', water2: '#5b93ea', ice: '#cfe4ee', grain: '#3a8f2c', grain2: '#57b03f',
    barn: '#a8452a', barnRoof: '#6e2a17', barnDead: '#3a3a3a',
    p: ['#e8c020', '#38b84a'], enemy: '#b8b8b8', bonus: '#d43a2a', armor: ['#b8b8b8', '#e8c020', '#38b84a'],
  };
  /* Vehicle art: docs/img/stodola_vehicles.png from gen/build_stodola_vehicles.py (GPT Image, 2026-10-18).
     32 px cells drawn at 16 logical px; columns = frame * 4 + DIR (up, left, down, right), rows = VROW. Frame 1 has the
     tread pixels rolled: the frame follows the distance driven, so tracks roll while moving and freeze when stopped. Until the sheet loads
     (or if it fails) the greybox blocks are drawn instead. Flashing (bonus carrier, armour hits) is a tint. */
  const VROW = { p0: 0, p1: 1, basic: 2, fast: 3, power: 4, armor: 5 }, VCELL = 32;
  const vSheet = new Image(); let vReady = false;
  vSheet.onload = () => { vReady = true; }; vSheet.src = 'img/stodola_vehicles.png';
  /* Terrain and objects: docs/img/stodola_tiles.png (16 px cells = one 8 px tile) and stodola_objects.png (32 px cells =
     16 logical px), both from gen/build_stodola_terrain.py. Same fallback: greybox shapes until both are loaded. */
  const TCELL = { bale: 0, stone: 1, water0: 2, water1: 3, wheat: 4, ice: 5, soil: 6, potato: 7 };
  const OCELL = { barn: 0, barn_dead: 1, explosion: 2, star: 3, helmet: 4, clock: 5, shovel: 6, grenade: 7, life: 8 };
  const tSheet = new Image(), oSheet = new Image(); let tLoaded = 0;
  tSheet.onload = oSheet.onload = () => { tLoaded++; };
  tSheet.src = 'img/stodola_tiles.png'; oSheet.src = 'img/stodola_objects.png';
  const tReady = () => tLoaded >= 2;
  const tintCache = new Map();
  function tinted(row, dir, col) {   // dir here is the sheet column (frame * 4 + DIR)
    const k = `${row}/${dir}/${col}`; let cv = tintCache.get(k);
    if (!cv) {
      cv = document.createElement('canvas'); cv.width = cv.height = VCELL; const x = cv.getContext('2d');
      x.drawImage(vSheet, dir * VCELL, row * VCELL, VCELL, VCELL, 0, 0, VCELL, VCELL);
      x.globalCompositeOperation = 'source-atop'; x.globalAlpha = 0.55; x.fillStyle = col; x.fillRect(0, 0, VCELL, VCELL);
      tintCache.set(k, cv);
    }
    return cv;
  }
  const PU = { // power-up letters (greybox icons)
    star: ['★', '#ffd21f'], helmet: ['H', '#9fd0f0'], clock: ['Z', '#f5f0e0'], shovel: ['Ł', '#c98a2b'], grenade: ['G', '#ff6b5e'], life: ['+1', '#7cff6b'],
  };

  function create(api) {
    const { PL, W, H, players, sfx } = api;
    const C = window.STODOLA_CORE;
    const seed = (Math.random() * 2 ** 31) >>> 0;
    const g = C.create({ seed, players: players.length, roster: api.opts.roster || 'classic', stage: 1 });
    const TX = PL ? { stage: 'ETAP 1', won: 'STODOŁA OBRONIONA!', lostBase: 'STODOŁA ZNISZCZONA', lostLives: 'KONIEC GRY', grey: 'WERSJA TESTOWA', left: 'WROGOWIE', pts: 'pkt', stun: 'OGŁUSZONY' }
      : { stage: 'STAGE 1', won: 'BARN DEFENDED!', lostBase: 'BARN DESTROYED', lostLives: 'GAME OVER', grey: 'TEST BUILD', left: 'ENEMIES', pts: 'pts', stun: 'STUNNED' };
    // per player: directions in press order; the newest one still held wins
    const stack = players.map(() => []);
    let endT = 0;
    window.__stodola = { core: g, seed, players: players.map(p => p.slot), art: () => vReady && tReady() };

    function inputsFor(ev) {
      const fire = players.map(() => false);
      for (const e of ev) {
        const i = players.findIndex(p => p.slot === e.slot); if (i < 0) continue;
        if (e.action === 'fire') fire[i] = true;
        else { const d = DIRS.indexOf(e.action); if (d >= 0) { stack[i] = stack[i].filter(x => x !== d); stack[i].push(d); } }
      }
      return players.map((p, i) => {
        stack[i] = stack[i].filter(d => api.down(p, DIRS[d]));
        return { dir: stack[i].length ? stack[i][stack[i].length - 1] : -1, fire: fire[i] };
      });
    }
    function sounds(events) {
      for (const e of events || []) {
        const k = typeof e === 'string' ? e : e.type || e.kind;
        if (k === 'shot' && (e.player === undefined || e.player >= 0) && e.side !== 'enemy') sfx('tick');
        else if (k === 'kill' || k === 'playerDie' || k === 'baseHit') sfx('stumble');
        else if (k === 'pickup' || k === 'stageClear') sfx('finish');
      }
    }
    function update(dt, ev, phase) {
      if (phase === 'run') { g.step(inputsFor(ev)); sounds(g.state.events); if (g.state.phase !== 'play') endT += dt; }
      else if (phase === 'done') { g.step(players.map(() => ({ dir: -1, fire: false }))); }
    }
    const finished = () => g.state.phase !== 'play' && endT > 2;
    function results() {
      const res = g.results(), st = g.state;
      const note = st.phase === 'won' ? TX.won : st.lostReason === 'base' ? TX.lostBase : TX.lostLives;
      return players.map((p, i) => {
        const r = res.find(x => x.player === i) || { score: 0 };
        return { slot: p.slot, score: r.score, note, proof: { kills: r.kills || null, won: st.phase === 'won', frames: st.frame } };
      });
    }

    /* ------------------------------------------------------------------ greybox drawing */
    const px = v => FX + v * K, py = v => FY + v * K;
    function rect(c, x, y, w, h, col) { c.fillStyle = col; c.fillRect(px(x), py(y), w * K, h * K); }
    function quadBits(v) { return C.brickQuadrants ? C.brickQuadrants(v) : [v & 1, v & 2, v & 4, v & 8].map(Boolean); }  // [TL, TR, BL, BR]
    function tile(c, cell, x, y, sx = 0, sy = 0, sw = 16, lw = 8) {   // sprite cell (or part of it) at logical x,y
      c.drawImage(tSheet, cell * 16 + sx, sy, sw, sw, px(x), py(y), lw * K, lw * K);
    }
    function drawTilesArt(c, layer) {
      const T = C.TILE, t = g.state.tiles, f = g.state.frame;
      for (let ty = 0; ty < 26; ty++) for (let tx = 0; tx < 26; tx++) {
        const v = t[ty * 26 + tx], x = tx * 8, y = ty * 8;
        if (layer === 'top') { if (v === T.GRAIN) tile(c, TCELL.wheat, x, y); continue; }
        if (v >= 1 && v <= 15) {   // straw: draw only the bale quarters still standing (ROM brick quadrant mask)
          if (v === 15) tile(c, TCELL.bale, x, y);
          else quadBits(v).forEach((on, q) => { if (on) tile(c, TCELL.bale, x + (q & 1) * 4, y + (q >> 1) * 4, (q & 1) * 8, (q >> 1) * 8, 8, 4); });
        } else if (v === T.STEEL) tile(c, TCELL.stone, x, y);
        else if (v === T.WATER) tile(c, (f >> 5) & 1 ? TCELL.water1 : TCELL.water0, x, y);
        else if (v === T.ICE) tile(c, TCELL.ice, x, y);
      }
    }
    function drawTiles(c, layer) {
      if (tReady()) { const sm = c.imageSmoothingEnabled; c.imageSmoothingEnabled = false; drawTilesArt(c, layer); c.imageSmoothingEnabled = sm; return; }
      const T = C.TILE, t = g.state.tiles, f = g.state.frame;
      for (let ty = 0; ty < 26; ty++) for (let tx = 0; tx < 26; tx++) {
        const v = t[ty * 26 + tx], x = tx * 8, y = ty * 8;
        if (layer === 'top') { if (v === T.GRAIN) { rect(c, x, y, 8, 8, COL.grain); rect(c, x + 1, y + 1, 2, 2, COL.grain2); rect(c, x + 5, y + 4, 2, 2, COL.grain2); } continue; }
        if (v === T.EMPTY || v === T.GRAIN) continue;
        if (v >= 1 && v <= 15) {   // brick: quadrant mask (ROM tile values $01-$0F)
          quadBits(v).forEach((on, q) => { if (!on) return; const qx = x + (q & 1) * 4, qy = y + (q >> 1) * 4; rect(c, qx, qy, 4, 4, COL.brick); rect(c, qx, qy + 3, 4, 1, COL.brickDark); rect(c, qx + ((qy >> 2) & 1 ? 0 : 2), qy, 1, 3, COL.brickDark); });
        } else if (v === T.STEEL) { rect(c, x, y, 8, 8, COL.steelDark); rect(c, x, y, 7, 7, COL.steel); rect(c, x + 2, y + 2, 4, 4, '#e6e6e6'); }
        else if (v === T.WATER) { rect(c, x, y, 8, 8, COL.water); rect(c, x + ((f >> 5) & 1 ? 1 : 4), y + 3, 3, 1, COL.water2); }
        else if (v === T.ICE) { rect(c, x, y, 8, 8, COL.ice); rect(c, x + 1, y + 6, 6, 1, '#ffffff'); }
      }
    }
    function drawBarn(c) {
      const b = g.state.base || { x: 96, y: 192 };
      if (tReady()) { c.imageSmoothingEnabled = false; c.drawImage(oSheet, (g.state.baseAlive ? OCELL.barn : OCELL.barn_dead) * 32, 0, 32, 32, px(b.x), py(b.y), 16 * K, 16 * K); c.imageSmoothingEnabled = true; return; }
      if (g.state.baseAlive) { rect(c, b.x + 1, b.y + 5, 14, 11, COL.barn); rect(c, b.x, b.y + 2, 16, 4, COL.barnRoof); rect(c, b.x + 6, b.y + 10, 4, 6, '#3b1a0e'); rect(c, b.x + 2, b.y + 7, 3, 2, '#f5f0e0'); rect(c, b.x + 11, b.y + 7, 3, 2, '#f5f0e0'); }
      else { rect(c, b.x, b.y + 8, 16, 8, COL.barnDead); rect(c, b.x + 3, b.y + 4, 4, 5, '#555'); rect(c, b.x + 9, b.y + 6, 5, 3, '#555'); }
    }
    function tankColor(t, f) {
      if (t.side === 'player') return COL.p[t.player] || COL.p[0];
      if (t.bonus) return (f >> 3) & 1 ? COL.bonus : COL.enemy;
      if (t.type === 'armor' && t.hp > 1) return f & 1 ? COL.enemy : ['', '', COL.armor[1], COL.armor[1], COL.armor[2]][t.hp] || COL.armor[2];
      return COL.enemy;
    }
    function drawTank(c, t, f) {
      const x = t.x, y = t.y;
      if (t.state === 'spawn') { const r = 2 + ((f >> 2) % 4) * 2; rect(c, x + 8 - r, y + 7, r * 2, 2, '#fff'); rect(c, x + 7, y + 8 - r, 2, r * 2, '#fff'); return; }
      if (t.state === 'explode' && tReady()) { const r = 8 + ((f >> 2) % 3) * 4; boom(c, x + 8, y + 8, r); return; }
      if (t.state === 'explode') { const r = 4 + ((f >> 2) % 3) * 3; c.fillStyle = (f >> 1) & 1 ? '#ffd21f' : '#ff6b1e'; c.beginPath(); c.arc(px(x + 8), py(y + 8), r * K, 0, 7); c.fill(); return; }
      if (t.side === 'player' && t.stun && (f >> 3) & 1) return;   // stunned partner blinks
      if (vReady) {
        const row = t.side === 'player' ? (t.player ? VROW.p1 : VROW.p0) : VROW[t.type] ?? VROW.basic;
        const d = (t.dir & 3) + 4 * (((t.x + t.y) >> 1) & 1);   // tread frame flips every 2 px driven
        // flashes as in the original: the bonus carrier blinks red, a damaged armoured machine shimmers by remaining hits
        const tint = t.side === 'player' ? null : t.bonus ? ((f >> 3) & 1 ? COL.bonus : null)
          : t.type === 'armor' && t.hp > 1 && (f & 1) ? (['', '', COL.armor[1], COL.armor[1], COL.armor[2]][t.hp] || COL.armor[2]) : null;
        const smooth = c.imageSmoothingEnabled; c.imageSmoothingEnabled = false;
        if (tint) c.drawImage(tinted(row, d, tint), px(x), py(y), 16 * K, 16 * K);
        else c.drawImage(vSheet, d * VCELL, row * VCELL, VCELL, VCELL, px(x), py(y), 16 * K, 16 * K);
        c.imageSmoothingEnabled = smooth;
        if (t.side === 'player' && t.shield) { c.strokeStyle = (f >> 1) & 1 ? '#ffffff' : '#9fd0f0'; c.lineWidth = 2; c.strokeRect(px(x - 1), py(y - 1), 18 * K, 18 * K); }
        return;
      }
      const col = tankColor(t, f), d = t.dir;
      const big = t.type === 'armor', fast = t.type === 'fast';
      rect(c, x + 1, y + 1, 14, 14, '#202020');
      if (d === 0 || d === 2) { rect(c, x + 1, y + 1, 3, 14, '#3a3a3a'); rect(c, x + 12, y + 1, 3, 14, '#3a3a3a'); rect(c, x + 4, y + (big ? 2 : 3), 8, big ? 12 : 10, col); }
      else { rect(c, x + 1, y + 1, 14, 3, '#3a3a3a'); rect(c, x + 1, y + 12, 14, 3, '#3a3a3a'); rect(c, x + (big ? 2 : 3), y + 4, big ? 12 : 10, 8, col); }
      // barrel
      if (d === 0) rect(c, x + 7, y, 2, 7, col); else if (d === 2) rect(c, x + 7, y + 9, 2, 7, col);
      else if (d === 1) rect(c, x, y + 7, 7, 2, col); else rect(c, x + 9, y + 7, 7, 2, col);
      if (fast) rect(c, x + 6, y + 6, 4, 4, '#ff9a5e'); else if (t.type === 'power') rect(c, x + 6, y + 6, 4, 4, '#ff3030');
      if (t.side === 'player' && t.shield) { c.strokeStyle = (f >> 1) & 1 ? '#ffffff' : '#9fd0f0'; c.lineWidth = 2; c.strokeRect(px(x - 1), py(y - 1), 18 * K, 18 * K); }
    }
    function boom(c, cx, cy, r) {   // explosion sprite centred on logical cx,cy with logical radius r
      c.imageSmoothingEnabled = false; c.drawImage(oSheet, OCELL.explosion * 32, 0, 32, 32, px(cx - r), py(cy - r), 2 * r * K, 2 * r * K); c.imageSmoothingEnabled = true;
    }
    function drawBullets(c) {
      if (tReady()) {
        for (const b of g.state.bullets) {
          if (b.state === 'hit') { boom(c, b.x, b.y, 5); continue; }
          c.save(); c.imageSmoothingEnabled = false; c.translate(px(b.x), py(b.y)); c.rotate(-(b.dir & 3) * Math.PI / 2);   // DIR: up, left, down, right
          c.drawImage(tSheet, TCELL.potato * 16, 0, 16, 16, -3 * K, -3 * K, 6 * K, 6 * K); c.restore();
        }
        return;
      }
      for (const b of g.state.bullets) {
        if (b.state === 'hit') { c.fillStyle = '#fff'; c.beginPath(); c.arc(px(b.x), py(b.y), 5 * K, 0, 7); c.fill(); continue; }
        rect(c, b.x - 1, b.y - 1, 3, 3, '#ffffff');
      }
    }
    function drawPowerup(c, f) {
      const p = g.state.powerup; if (!p || (f >> 3) & 1) return;
      const [ch, col] = PU[p.type] || ['?', '#fff'];
      if (tReady() && OCELL[p.type] !== undefined) {
        rect(c, p.x, p.y, 16, 16, 'rgba(16,20,31,.75)'); c.strokeStyle = col; c.lineWidth = 2; c.strokeRect(px(p.x) + 1, py(p.y) + 1, 16 * K - 2, 16 * K - 2);
        c.imageSmoothingEnabled = false; c.drawImage(oSheet, OCELL[p.type] * 32, 0, 32, 32, px(p.x + 1), py(p.y + 1), 14 * K, 14 * K); c.imageSmoothingEnabled = true; return;
      }
      rect(c, p.x, p.y, 16, 16, '#10141f'); c.strokeStyle = col; c.lineWidth = 2; c.strokeRect(px(p.x) + 1, py(p.y) + 1, 16 * K - 2, 16 * K - 2);
      c.font = `${Math.round(10 * K)}px PixelifySans`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = col; c.fillText(ch, px(p.x + 8), py(p.y + 8.5)); c.textBaseline = 'alphabetic'; c.textAlign = 'left';
    }
    function drawHud(c) {
      const st = g.state, hx = FX + FIELD * K + 24;
      c.font = '14px PixelifySans'; c.fillStyle = '#10141f'; c.fillText(TX.left, hx, FY + 14);
      const left = Math.max(0, st.enemiesLeft | 0);
      for (let i = 0; i < left; i++) {
        const cx = hx + (i % 2) * 22, cy = FY + 24 + Math.floor(i / 2) * 22;
        if (vReady) { c.imageSmoothingEnabled = false; c.drawImage(vSheet, 0, VROW.basic * VCELL, VCELL, VCELL, cx - 2, cy - 2, 20, 20); c.imageSmoothingEnabled = true; }
        else { c.fillStyle = '#10141f'; c.fillRect(cx, cy, 16, 16); c.fillStyle = '#9a9a9a'; c.fillRect(cx + 4, cy + 3, 8, 10); }
      }
      st.players.forEach((p, i) => {
        const y = FY + 280 + i * 70; c.fillStyle = COL.p[i]; c.fillRect(hx, y - 12, 6, 50);
        c.fillStyle = '#10141f'; c.font = '16px PixelifySans'; c.fillText(`${i + 1}P  ×${Math.max(0, p.lives - 1)}`, hx + 12, y + 4);   // engine lives include the tank on the field; show the reserve like the original
        c.font = '13px PixelifySans'; c.fillText(`${p.score} ${TX.pts}`, hx + 12, y + 22);
        c.fillText('★'.repeat(p.stars || 0) || '·', hx + 12, y + 38);
        const tk = st.tanks.find(t => t.side === 'player' && t.player === i);
        if (tk && tk.stun) { c.fillStyle = '#7a1f1f'; c.fillText(TX.stun, hx + 60, y + 38); }
      });
      c.fillStyle = '#10141f'; c.font = '16px PixelifySans'; c.fillText(`⚑ 1`, hx, FY + FIELD * K - 6);
      c.font = '11px PixelifySans'; c.fillStyle = 'rgba(255,255,255,.7)'; c.fillText(TX.grey, 14, FY + 128);
      // left column: the four enemy types (greybox legend)
      const names = PL ? [['basic', 'TRAKTOREK'], ['fast', 'KOSIARKA'], ['power', 'OPRYSKIWACZ'], ['armor', 'CIĘŻKI KOMBAJN']] : [['basic', 'SMALL TRACTOR'], ['fast', 'MOWER'], ['power', 'SPRAYER'], ['armor', 'HEAVY COMBINE']];
      c.font = '11px PixelifySans';
      names.forEach(([id, n], i) => {
        const y = FY + 20 + i * 26;
        if (vReady) { c.imageSmoothingEnabled = false; c.drawImage(vSheet, 0, VROW[id] * VCELL, VCELL, VCELL, 10, y - 14, 22, 22); c.imageSmoothingEnabled = true; }
        else { c.fillStyle = '#202020'; c.fillRect(14, y - 10, 14, 14); c.fillStyle = id === 'fast' ? '#ff9a5e' : id === 'power' ? '#ff3030' : id === 'armor' ? COL.armor[2] : COL.enemy; c.fillRect(17, y - 7, 8, 8); }
        c.fillStyle = '#f5f0e0'; c.fillText(n, 36, y + 1);
      });
    }
    function drawBanner(c, phase, t) {
      const st = g.state;
      let txt = null, col = '#ffd21f';
      if (phase === 'count') txt = TX.stage;
      else if (st.phase === 'won') { txt = TX.won; col = '#7cff6b'; }
      else if (st.phase === 'lost') { txt = st.lostReason === 'base' ? TX.lostBase : TX.lostLives; col = '#ff6b5e'; }
      if (!txt || (phase === 'done' && t > .6)) return;
      c.font = '34px PixelifySans'; c.textAlign = 'center'; c.fillStyle = '#10141f'; c.fillText(txt, FX + FIELD * K / 2 + 3, FY + FIELD * K / 2 + 3); c.fillStyle = col; c.fillText(txt, FX + FIELD * K / 2, FY + FIELD * K / 2); c.textAlign = 'left';
    }
    function draw(c, phase, t) {
      const f = g.state.frame;
      c.fillStyle = COL.bg; c.fillRect(0, 0, W, H);
      c.fillStyle = COL.field; c.fillRect(FX, FY, FIELD * K, FIELD * K);
      c.save(); c.beginPath(); c.rect(FX, FY, FIELD * K, FIELD * K); c.clip();
      if (tReady()) { c.imageSmoothingEnabled = false; for (let ty = 0; ty < 26; ty++) for (let tx = 0; tx < 26; tx++) tile(c, TCELL.soil, tx * 8, ty * 8); c.imageSmoothingEnabled = true; }
      drawTiles(c, 'bottom'); drawBarn(c);
      for (const tk of g.state.tanks) drawTank(c, tk, f);
      drawBullets(c); drawTiles(c, 'top'); drawPowerup(c, f);
      c.restore();
      drawHud(c); drawBanner(c, phase, t);
    }
    function debug() {
      const st = g.state;
      return { frame: st.frame, phase: st.phase, lostReason: st.lostReason, enemiesLeft: st.enemiesLeft, enemiesAlive: st.enemiesAlive,
        players: st.players.map(p => ({ ...p })), tanks: st.tanks.map(t => ({ id: t.id, side: t.side, player: t.player, type: t.type, x: t.x, y: t.y, dir: t.dir, state: t.state, hp: t.hp, stun: t.stun, shield: t.shield })),
        bullets: st.bullets.map(b => ({ ...b })), powerup: st.powerup ? { ...st.powerup } : null, seed };
    }
    return { countLen: 1.6, update, go() { sfx('gun'); }, finished, results, draw, debug };
  }

  window.ARK_BOARD_REGISTER({
    id: 'stodola', host: 'soltys', global: false, slotCount: 2, types: ['human', 'off'],
    slotDefaults: [{ type: 'human', ctrl: 'kb1' }, { type: 'off', ctrl: 'kb2' }],
    title: PL => (PL ? 'BITWA O STODOŁĘ' : 'BATTLE FOR THE BARN'),
    sub: PL => (PL
      ? 'Broń stodoły przed 20 maszynami. Strzelasz jednym przyciskiem, jak w starych Tankach: każde wciśnięcie to jeden pocisk. Uważaj, własny strzał też niszczy stodołę. Wersja testowa.'
      : 'Defend the barn from 20 machines. One button fires, like the old Battle City: each press is one shot. Careful, your own shot destroys the barn too. Test build.'),
    cpuNote: PL => (PL ? '1 albo 2 graczy razem. Trafienie partnera tylko go ogłusza.' : '1 or 2 players together. Hitting your partner only stuns them.'),
    logName: PL => (PL ? 'Bitwa o stodołę' : 'Battle for the barn'),
    resultTitle: (PL, rows) => { const r = rows[0] || {}; return [r.note || '', r.proof && r.proof.won ? '#7cff6b' : '#ff6b5e']; },
    flagLabel: 'STODOŁA', flagColors: ['#a8452a', '#f5f0e0'],
    actions: ['up', 'left', 'down', 'right', 'fire'],
    keys: {
      kb1: { up: 'ArrowUp', left: 'ArrowLeft', down: 'ArrowDown', right: 'ArrowRight', fire: 'Space' },
      kb2: { up: 'KeyW', left: 'KeyA', down: 'KeyS', right: 'KeyD', fire: 'KeyF' },
    },
    options: [{ key: 'roster', label: PL => (PL ? 'Przeciwnicy' : 'Enemies'), default: 'classic',
      values: PL => (PL ? [['classic', 'klasyczni (jak etap 1)'], ['mixed', 'mieszani (wszystkie 4 typy)']] : [['classic', 'classic (like stage 1)'], ['mixed', 'mixed (all 4 types)']]) }],
    score: { unit: 'points', lower: false, medals: [1500, 2500, 3500], cpuDefault: 0, format: v => `${Math.round(v)} pkt` },
    load: loadCore, status: () => coreState,
    venue() { return null; },   // greybox: no flag in the village yet (?play=stodola, ?dev=1)
    create,
  });
})();
