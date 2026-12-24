/* BITWA O STODOŁĘ — the game screen: input, drawing, HUD and the screens between stages. Loaded on demand by boards/stodola.js.
   Every rule lives in the DOM-free engine docs/js/stodola-core.js (window.STODOLA_CORE), which also runs the eight-stage campaign.
   Direction = the most recently pressed direction key still held; fire = true only on the frame of a new press. */
'use strict';
(() => {
  const S = window.__stodola = window.__stodola || {};
  const FIELD = 208, K = 2.5;                 // logical field px and its scale on the 960x540 board
  /* One pixel size everywhere: the field is composed on a 416 px canvas (N = 2 art pixels per logical px, the native size
     of every sheet), doubled without smoothing and only then scaled to the screen. */
  const N = 2, FPX = FIELD * N;
  const FX = 156, FY = Math.round((540 - FIELD * K) / 2);
  const DIRS = ['up', 'left', 'down', 'right'];   // index = STODOLA_CORE.DIR value (UP 0, LEFT 1, DOWN 2, RIGHT 3)
  const COL = {
    bg: '#5c5c5c', field: '#4a3322', brick: '#c98a2b', brickDark: '#8a5a17', steel: '#b9b9b9', steelDark: '#7a7a7a',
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
  // the surroundings of each field: a real piece of the village map around the place the stage is named after (gen/build_stodola_places.py)
  const places = {}; const place = id => { let q = places[id]; if (!q) { q = places[id] = new Image(); q.src = `img/stodola_places/${id}.webp`; } return q.complete && q.naturalWidth ? q : null; };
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
  const INTRO = 1.8, KINDS = ['basic', 'fast', 'power', 'armor'];
  const PU = { // power-up letters (greybox icons)
    star: ['★', '#ffd21f'], helmet: ['H', '#9fd0f0'], clock: ['Z', '#f5f0e0'], shovel: ['Ł', '#c98a2b'], grenade: ['G', '#ff6b5e'], life: ['+1', '#7cff6b'],
  };

  function create(api) {
    const { PL, W, H, players } = api;
    const C = window.STODOLA_CORE;
    const seed = (Math.random() * 2 ** 31) >>> 0;
    const o = api.opts || {}, run = C.campaign({ seed: Number.isFinite((S.tune || {}).seed) ? S.tune.seed : seed, players: players.length, roster: o.roster === 'mixed' ? 'hard' : 'campaign', stage: +o.stage || 1, mow: o.mow !== 'no', tail: 128, engine: (S.tune || {}).engine });
    let g = run.game, inter = null, stageT = 0, intro = 0, paused = false, barnT = 0; const snd = S.sound.session(), fx = [];
    const TX = PL ? { stage: 'ETAP', won: 'WIEŚ OBRONIONA!', clear: 'POLE OBRONIONE', lostBase: 'STODOŁA ZNISZCZONA', lostLives: 'KONIEC GRY', left: 'WROGOWIE', pts: 'pkt', stun: 'OGŁUSZONY', next: 'STRZAŁ = NASTĘPNE POLE', mown: 'skoszone kłosy', down: 'rozbite maszyny', reach: 'doszliście do etapu', fire: 'OGNIA', sum: 'razem', goal: 'BROŃ STODOŁY', bonus: 'więcej maszyn', pause: 'PAUZA', resume: 'P = GRAJ DALEJ', tap: 'DOTKNIJ, ŻEBY GRAĆ', pkey: 'P - PAUZA' }
      : { stage: 'STAGE', won: 'THE VILLAGE IS SAFE!', clear: 'FIELD DEFENDED', lostBase: 'BARN DESTROYED', lostLives: 'GAME OVER', left: 'ENEMIES', pts: 'pts', stun: 'STUNNED', next: 'FIRE = NEXT FIELD', mown: 'mown grain', down: 'machines wrecked', reach: 'you reached stage', fire: 'FIRE', sum: 'total', goal: 'DEFEND THE BARN', bonus: 'more machines', pause: 'PAUSED', resume: 'P = RESUME', tap: 'TAP TO RESUME', pkey: 'P - PAUSE' };
    const stageId = n => C.STAGES[(n - 1) % C.STAGES.length].id;
    const stageName = n => C.STAGES[(n - 1) % C.STAGES.length][PL ? 'pl' : 'en'];
    // per player: directions in press order; the newest one still held wins
    const stack = players.map(() => []);
    let endT = 0;
    Object.assign(S, { seed, players: players.map(p => p.slot), art: () => vReady && tReady() }); Object.defineProperty(S, 'core', { get: () => g, configurable: true }); S.run = run;

    function inputsFor(ev) {
      const fire = players.map(() => false);
      for (const e of ev) {
        const i = players.findIndex(p => p.slot === e.slot); if (i < 0) continue;
        if (e.action === 'fire') fire[i] = true;
        else { const d = DIRS.indexOf(e.action); if (d >= 0) { stack[i] = stack[i].filter(x => x !== d); stack[i].push(d); } }
      }
      return players.map((p, i) => {
        stack[i] = stack[i].filter(d => api.down(p, DIRS[d]));
        if (p.ctrl === 'touch') { const f = tFire; tFire = false; return { dir: tDir, fire: f }; }
        return { dir: stack[i].length ? stack[i][stack[i].length - 1] : -1, fire: fire[i] };
      });
    }
    /* touch: a floating pad on the left half (the direction can change without lifting the thumb), a fire button on the right half */
    let tDir = -1, tFire = false, pad = null, fireId = null;
    function pointer(kind, x, y, p, e) {
      const id = e ? e.pointerId : 1;
      if (kind === 'down') { if (paused) { setPause(false); return; } if (inter) { tallyFire(); return; } if (x < W / 2) { pad = { id, x0: x, y0: y, x, y }; tDir = -1; } else { fireId = id; tFire = true; } return; }
      if (kind === 'up') { if (pad && pad.id === id) { pad = null; tDir = -1; } if (fireId === id) fireId = null; return; }
      if (!pad || pad.id !== id) return; pad.x = x; pad.y = y; const dx = x - pad.x0, dy = y - pad.y0, d = Math.hypot(dx, dy); if (d < 12) { tDir = -1; return; }
      tDir = Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 1 : 3) : (dy < 0 ? 0 : 2); if (d > 44) { pad.x0 = x - dx * 44 / d; pad.y0 = y - dy * 44 / d; }
    }
    function chips(x, y, n, col, sp) { for (let i = 0; i < n; i++) { if (fx.length > 260) fx.shift(); fx.push({ x, y, vx: (Math.random() - .5) * sp, vy: (Math.random() - .5) * sp - .2, l: 14 + Math.random() * 16, c: col[(Math.random() * col.length) | 0] }); } }
    function sounds(events) {
      for (const e of events || []) {
        const k = e.kind || e.type;
        if (k === 'shot') { if (e.player >= 0) snd.shot(); } else if (k === 'brick') { snd.straw(); chips(e.x, e.y, 5, ['#e8c35a', '#c98a2b', '#f3dd8c'], 1.6); } else if (k === 'steel') { if (e.player >= 0) snd.stone(); chips(e.x, e.y, 2, ['#d8d8d8', '#9a9a9a'], 1.4); }
        else if (k === 'kill' || k === 'playerDie') { snd.explosion(); chips((e.x || 0) + 8, (e.y || 0) + 8, 22, ['#ffb02e', '#e2552b', '#555049', '#ffe08a'], 3); if (e.points) fx.push({ x: e.x + 8, y: e.y + 4, vx: 0, vy: -.25, l: 46, t: String(e.points) }); }
        else if (k === 'baseHit') { snd.barn(); chips(104, 200, 60, ['#ffb02e', '#e2552b', '#7a2f1c', '#555049'], 4); shake = 16; barnT = 39; } else if (k === 'mow') { snd.mow(); chips(e.x, e.y, 3, ['#e8d27a', '#c9b23c'], 1.2); }
        else if (k === 'powerupSpawn') snd.appear(); else if (k === 'pickup') { snd.pickup(); fx.push({ x: e.x + 8, y: e.y + 4, vx: 0, vy: -.25, l: 46, t: '500' }); } else if (k === 'lifeUp') snd.life(); else if (k === 'armorHit') snd.stone();
      }
    }
    let shake = 0;
    function goNext() { if (!inter) return; run.advance(); g = run.game; inter = null; stageT = 0; intro = INTRO; fx.length = 0; stack.forEach(s => s.length = 0); tFire = false; snd.doors(); snd.jingle(); }
    /* the tally counts the machines up row by row like the original; fire first finishes the count, then starts the next field */
    function tallyPlan(rows) { let t = .2; const start = KINDS.map(id => { const q = t; t += .2 + Math.max(...rows.map(r => r.kills[id])) * .09; return q; }); return { start, end: t }; }
    const counted = (r, k) => Math.max(0, Math.min(r.kills[KINDS[k]], Math.floor((stageT - inter.plan.start[k]) / .09) + 1));
    function tallyFire() { if (stageT >= inter.plan.end) goNext(); else stageT = inter.plan.end; }
    function setPause(on) { if (on && (inter || run.status !== 'play')) return; paused = on; stack.forEach(s => s.length = 0); tFire = false; tDir = -1; pad = null; if (on) snd.engine('off'); snd.tick(); }
    const onKey = e => e.code === 'KeyP' && live && (setPause(!paused), true), onHide = () => { if (document.hidden && live) setPause(true); };
    let live = false, startWas = false; document.addEventListener('visibilitychange', onHide);
    function padStart() { const now = [...(navigator.getGamepads ? navigator.getGamepads() : [])].some(q => q && q.buttons[9] && q.buttons[9].pressed), hit = now && !startWas; startWas = now; return hit; }
    function update(dt, ev, phase) {
      live = phase === 'run'; if (live && padStart()) setPause(!paused); if (paused && live) return;
      if (barnT > 0) barnT--;
      for (const q of fx) { q.x += q.vx; q.y += q.vy; if (!q.t) q.vy += .06; q.l--; } for (let i = fx.length - 1; i >= 0; i--) if (fx[i].l <= 0) fx.splice(i, 1); if (shake > 0) shake--;
      if (phase === 'done') { snd.engine('off'); g.step(players.map(() => ({ dir: -1, fire: false }))); return; } if (phase !== 'run') return; stageT += dt;
      if (inter) { snd.engine('off'); const n = inter.rows.reduce((s, r) => s + KINDS.reduce((q, id, k) => q + counted(r, k), 0), 0); if (n > inter.n) { inter.n = n; snd.tick(); } if (ev.some(e => e.action === 'fire')) tallyFire(); else if (stageT > inter.plan.end + 12) goNext(); return; }
      if (intro > 0) { intro -= dt; snd.engine('off'); return; }   // the barn doors are still shut: the field waits, as behind the original curtain
      g.step(inputsFor(ev)); sounds(g.state.events); snd.engine(run.status !== 'play' ? 'off' : g.state.tanks.some(t => t.side === 'player' && t.moving) || stack.some(s => s.length) || tDir >= 0 ? 'drive' : 'idle');
      if (run.status === 'clear') { endT += dt; if (endT > .5) { inter = { rows: run.summary(), stage: run.stage, n: 0 }; inter.plan = tallyPlan(inter.rows); stageT = 0; endT = 0; snd.clear(); } } else if (run.status !== 'play') { if (!endT) { if (run.status === 'won') snd.clear(); else snd.lose(); } endT += dt; }
    }
    const finished = () => (run.status === 'won' || run.status === 'lost') && endT > 2.4;
    function results() {
      const res = run.results(), st = g.state, won = run.status === 'won';
      const title = won ? TX.won : st.lostReason === 'base' ? TX.lostBase : TX.lostLives, note = `${TX.reach} ${run.stage}: ${stageName(run.stage)}`;
      return players.map((p, i) => {
        const r = res.find(x => x.player === i) || { score: 0 };
        return { slot: p.slot, score: r.score, note, proof: { kills: r.kills || null, won, title, stage: run.stage, cleared: run.cleared, frames: st.frame } };
      });
    }

    /* ------------------------------------------------------------------ the field, in native art pixels */
    const px = v => Math.round(v * N), py = px;
    function rect(c, x, y, w, h, col) { c.fillStyle = col; c.fillRect(px(x), py(y), Math.max(1, Math.round(w * N)), Math.max(1, Math.round(h * N))); }
    function quadBits(v) { return C.brickQuadrants ? C.brickQuadrants(v) : [v & 1, v & 2, v & 4, v & 8].map(Boolean); }  // [TL, TR, BL, BR]
    function tile(c, cell, x, y, sx = 0, sy = 0, sw = 16, lw = 8) {   // sprite cell (or part of it) at logical x,y
      c.drawImage(tSheet, cell * 16 + sx, sy, sw, sw, px(x), py(y), lw * N, lw * N);
    }
    function stubble(c, x, y) { rect(c, x, y, 8, 8, 'rgba(214,186,96,.34)'); for (let i = 0; i < 4; i++) rect(c, x + .5 + i * 2, y + 1 + (i % 2) * 3, .9, 2.6, '#d8bb62'); }
    function drawTilesArt(c, layer) {
      const T = C.TILE, t = g.state.tiles, f = g.state.frame;
      for (let ty = 0; ty < 26; ty++) for (let tx = 0; tx < 26; tx++) {
        const v = t[ty * 26 + tx], x = tx * 8, y = ty * 8;
        if (layer === 'top') { if (v === T.GRAIN) tile(c, TCELL.wheat, x, y); continue; }
        const solid = q => q >= 1 && q <= 15 || q === T.STEEL, up = ty ? t[(ty - 1) * 26 + tx] : 0;
        if (v === T.STUBBLE) { stubble(c, x, y); continue; }
        if (v >= 1 && v <= 15) {   // straw: draw only the bale quarters still standing (ROM brick quadrant mask)
          if (v === 15) tile(c, TCELL.bale, x, y);
          else quadBits(v).forEach((on, q) => { if (on) tile(c, TCELL.bale, x + (q & 1) * 4, y + (q >> 1) * 4, (q & 1) * 8, (q >> 1) * 8, 8, 4); });
        } else if (v === T.STEEL) tile(c, TCELL.stone, x, y);
        else if (v === T.WATER) {   // a clay bank wherever the pond meets land
          tile(c, (f >> 5) & 1 ? TCELL.water1 : TCELL.water0, x, y); const wet = (a, b) => a < 0 || b < 0 || a > 25 || b > 25 || t[b * 26 + a] === T.WATER;
          if (!wet(tx, ty - 1)) { rect(c, x, y, 8, 1, '#2c1d11'); rect(c, x, y + 1, 8, .5, '#7fb0ee'); } if (!wet(tx, ty + 1)) rect(c, x, y + 7, 8, 1, '#8a6a42');
          if (!wet(tx - 1, ty)) rect(c, x, y, 1, 8, '#6d5030'); if (!wet(tx + 1, ty)) rect(c, x + 7, y, 1, 8, '#6d5030');
        }
        else if (v === T.ICE) { if (stageId(run.stage) === 'ulica') { rect(c, x, y, 8, 8, '#6c6d72'); rect(c, x + (tx * 5 + ty * 3) % 6, y + (tx * 3 + ty * 5) % 6, 1.2, 1, '#83848a'); rect(c, x + (tx * 7 + ty) % 6, y + (tx + ty * 7) % 7, 1.6, .8, '#5b5c61'); if (tx % 2) rect(c, x + 7, y, 1, 8, '#a9a498'); else rect(c, x, y, 1, 8, '#a9a498'); if (tx % 2 && ty % 3) rect(c, x - .5, y + 1, 1, 6, '#e8e6dc'); } else tile(c, TCELL.ice, x, y); }   // the main street is asphalt, still slippery
        if (!solid(v) && v !== T.WATER && solid(up)) { rect(c, x, y, 8, 1.5, 'rgba(20,10,4,.42)'); rect(c, x, y + 1.5, 8, 1, 'rgba(20,10,4,.18)'); }   // bales and stones stand up from the ground
      }
    }
    function drawTiles(c, layer) {
      if (tReady()) { const sm = c.imageSmoothingEnabled; c.imageSmoothingEnabled = false; drawTilesArt(c, layer); c.imageSmoothingEnabled = sm; return; }
      const T = C.TILE, t = g.state.tiles, f = g.state.frame;
      for (let ty = 0; ty < 26; ty++) for (let tx = 0; tx < 26; tx++) {
        const v = t[ty * 26 + tx], x = tx * 8, y = ty * 8;
        if (layer === 'top') { if (v === T.GRAIN) { rect(c, x, y, 8, 8, COL.grain); rect(c, x + 1, y + 1, 2, 2, COL.grain2); rect(c, x + 5, y + 4, 2, 2, COL.grain2); } continue; }
        if (v === T.EMPTY || v === T.GRAIN) continue; if (v === T.STUBBLE) { stubble(c, x, y); continue; }
        if (v >= 1 && v <= 15) {   // brick: quadrant mask (ROM tile values $01-$0F)
          quadBits(v).forEach((on, q) => { if (!on) return; const qx = x + (q & 1) * 4, qy = y + (q >> 1) * 4; rect(c, qx, qy, 4, 4, COL.brick); rect(c, qx, qy + 3, 4, 1, COL.brickDark); rect(c, qx + ((qy >> 2) & 1 ? 0 : 2), qy, 1, 3, COL.brickDark); });
        } else if (v === T.STEEL) { rect(c, x, y, 8, 8, COL.steelDark); rect(c, x, y, 7, 7, COL.steel); rect(c, x + 2, y + 2, 4, 4, '#e6e6e6'); }
        else if (v === T.WATER) { rect(c, x, y, 8, 8, COL.water); rect(c, x + ((f >> 5) & 1 ? 1 : 4), y + 3, 3, 1, COL.water2); }
        else if (v === T.ICE) { rect(c, x, y, 8, 8, COL.ice); rect(c, x + 1, y + 6, 6, 1, '#ffffff'); }
      }
    }
    function drawBarn(c) {
      const b = g.state.base || { x: 96, y: 192 };
      if (tReady()) { c.imageSmoothingEnabled = false; c.drawImage(oSheet, (g.state.baseAlive ? OCELL.barn : OCELL.barn_dead) * 32, 0, 32, 32, px(b.x), py(b.y), 16 * N, 16 * N); return; }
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
      if (t.state === 'spawn') {   // a four-point star that swells and shrinks, as in the original
        const r = [2, 4, 6, 7, 6, 4][(f >> 2) % 6]; for (let i = 0; i <= r; i++) { const w = i > r * .6 ? .5 : i > r * .3 ? 1 : 2, q = i < r * .5 ? '#ffffff' : '#ffd21f'; rect(c, x + 8 - w, y + 8 - i, w * 2, 1, q); rect(c, x + 8 - w, y + 7 + i, w * 2, 1, q); rect(c, x + 8 - i, y + 8 - w, 1, w * 2, q); rect(c, x + 7 + i, y + 8 - w, 1, w * 2, q); } return;
      }
      if (t.state === 'explode' && tReady()) { boom(c, x + 8, y + 8, t.anim > 14 || t.anim < 5 ? 8 : 16); return; }   // small, big, small
      if (t.state === 'explode') { const r = 4 + ((f >> 2) % 3) * 3; c.fillStyle = (f >> 1) & 1 ? '#ffd21f' : '#ff6b1e'; c.beginPath(); c.arc(px(x + 8), py(y + 8), r * N, 0, 7); c.fill(); return; }
      if (t.side === 'player' && t.stun && (f >> 3) & 1) return;   // stunned partner blinks
      if (vReady) {
        const row = t.side === 'player' ? (t.player ? VROW.p1 : VROW.p0) : VROW[t.type] ?? VROW.basic;
        const d = (t.dir & 3) + 4 * (((t.x + t.y) >> 1) & 1);   // tread frame flips every 2 px driven
        // flashes as in the original: the bonus carrier blinks red, a damaged armoured machine shimmers by remaining hits
        const tint = t.side === 'player' ? null : t.bonus ? ((f >> 3) & 1 ? COL.bonus : null)
          : t.type === 'armor' && t.hp > 1 && (f & 1) ? (['', '', COL.armor[1], COL.armor[1], COL.armor[2]][t.hp] || COL.armor[2]) : null;
        rect(c, x + 1, y + 14.5, 14, 2, 'rgba(20,10,4,.35)');
        if (tint) c.drawImage(tinted(row, d, tint), px(x), py(y), 16 * N, 16 * N);
        else c.drawImage(vSheet, d * VCELL, row * VCELL, VCELL, VCELL, px(x), py(y), 16 * N, 16 * N);
        if (t.side === 'player' && t.shield) shield(c, x, y, f);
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
      if (t.side === 'player' && t.shield) shield(c, x, y, f);
    }
    function shield(c, x, y, f) {   // brackets that jump between two frames
      const a = (f >> 2) & 1, o = a ? 0 : -1, w = 16 - 2 * o, l = a ? 6 : 4, q = a ? '#ffffff' : '#9fd0f0';
      for (const [sx, sy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const X = x + o + sx * (w - 1), Y = y + o + sy * (w - 1); rect(c, sx ? X + 1 - l : X, Y, l, 1, q); rect(c, X, sy ? Y + 1 - l : Y, 1, l, q); }
    }
    function boom(c, cx, cy, r) {   // explosion sprite centred on logical cx,cy with logical radius r
      c.drawImage(oSheet, OCELL.explosion * 32, 0, 32, 32, px(cx - r), py(cy - r), 2 * r * N, 2 * r * N);
    }
    function drawBullets(c) {
      if (tReady()) {
        for (const b of g.state.bullets) {
          if (b.state === 'hit') { boom(c, b.x, b.y, 8); continue; }
          c.save(); c.translate(px(b.x), py(b.y)); c.rotate(-(b.dir & 3) * Math.PI / 2);   // DIR: up, left, down, right
          c.drawImage(tSheet, TCELL.potato * 16, 0, 16, 16, -4 * N, -4 * N, 8 * N, 8 * N); c.restore();
        }
        return;
      }
      for (const b of g.state.bullets) {
        if (b.state === 'hit') { c.fillStyle = '#fff'; c.beginPath(); c.arc(px(b.x), py(b.y), 5 * N, 0, 7); c.fill(); continue; }
        rect(c, b.x - 1, b.y - 1, 3, 3, '#ffffff');
      }
    }
    function drawPowerup(c, f) {
      const p = g.state.powerup; if (!p || (f >> 3) & 1) return;
      const [ch, col] = PU[p.type] || ['?', '#fff'];
      if (tReady() && OCELL[p.type] !== undefined) {
        rect(c, p.x, p.y, 16, 16, 'rgba(16,20,31,.75)'); c.strokeStyle = col; c.lineWidth = 2; c.strokeRect(px(p.x) + 1, py(p.y) + 1, 16 * N - 2, 16 * N - 2);
        c.drawImage(oSheet, OCELL[p.type] * 32, 0, 32, 32, px(p.x), py(p.y), 16 * N, 16 * N); return;
      }
      rect(c, p.x, p.y, 16, 16, '#10141f'); c.strokeStyle = col; c.lineWidth = 2; c.strokeRect(px(p.x) + 1, py(p.y) + 1, 16 * N - 2, 16 * N - 2);
      c.font = `${Math.round(10 * N)}px PixelifySans`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = col; c.fillText(ch, px(p.x + 8), py(p.y + 8.5)); c.textBaseline = 'alphabetic'; c.textAlign = 'left';
    }
    const say = (c, s, x, y, col, size, al = 'left', max) => { c.font = `${size}px PixelifySans`; c.textAlign = al; c.fillStyle = 'rgba(12,9,6,.85)'; c.fillText(s, x + 1.5, y + 1.5, max); c.fillStyle = col; c.fillText(s, x, y, max); c.textAlign = 'left'; };
    const cell = (c, row, x, y, s, col = 0) => { if (!vReady) { c.fillStyle = '#b8b8b8'; c.fillRect(x + 3, y + 3, s - 6, s - 6); return; } c.imageSmoothingEnabled = false; c.drawImage(vSheet, col * VCELL, row * VCELL, VCELL, VCELL, x, y, s, s); c.imageSmoothingEnabled = true; };
    const touchMan = players.some(p => p.ctrl === 'touch');
    function drawHud(c) {
      const st = g.state, hx = FX + FIELD * K + 22, left = Math.max(0, st.enemiesLeft | 0);
      c.fillStyle = 'rgba(20,14,8,.58)'; c.fillRect(4, FY, FX - 16, touchMan ? 54 : 236); c.fillRect(hx - 6, FY, 190, 30 + Math.ceil(left / 7) * 25);
      say(c, `${TX.stage} ${run.stage}/${run.last}`, 12, FY + 22, '#ffd21f', 20); say(c, stageName(run.stage), 12, FY + 42, '#f5f0e0', 15, 'left', FX - 22);
      if (!touchMan) { const names = PL ? [['basic', 'TRAKTOREK', 100], ['fast', 'KOSIARKA', 200], ['power', 'OPRYSKIWACZ', 300], ['armor', 'KOMBAJN', 400]] : [['basic', 'TRACTOR', 100], ['fast', 'MOWER', 200], ['power', 'SPRAYER', 300], ['armor', 'COMBINE', 400]]; names.forEach(([id, n, pts], i) => { const y = FY + 78 + i * 42; cell(c, VROW[id], 10, y - 16, 30); say(c, n, 44, y - 2, '#f5f0e0', 13); say(c, `${pts} ${TX.pts}`, 44, y + 13, '#d8c79a', 13); }); }
      if (!touchMan) say(c, TX.pkey, hx, FY + FIELD * K - 4, 'rgba(255,255,255,.75)', 13);
      say(c, `${TX.left}: ${left}`, hx, FY + 20, '#ffd21f', 16); for (let i = 0; i < left; i++) cell(c, VROW.basic, hx + (i % 7) * 25, FY + 28 + Math.floor(i / 7) * 25, 24);
      st.players.forEach((p, i) => {
        const y = FY + 134 + i * 92, q = players[i]; c.fillStyle = 'rgba(20,14,8,.55)'; c.fillRect(hx, y, 262, 82); c.fillStyle = COL.p[i]; c.fillRect(hx, y, 5, 82);
        say(c, q.name, hx + 60, y + 22, COL.p[i], 16, 'left', 190); cell(c, i ? VROW.p1 : VROW.p0, hx + 13, y + 6, 40); say(c, `x${Math.max(0, p.lives - 1)}`, hx + 33, y + 66, '#fff', 17, 'center');
        say(c, `${p.score} ${TX.pts}`, hx + 60, y + 45, '#fff', 18); for (let s = 0; s < 3; s++) say(c, '★', hx + 60 + s * 20, y + 70, s < (p.stars || 0) ? '#ffd21f' : 'rgba(255,255,255,.22)', 18);
        const tk = st.tanks.find(t => t.side === 'player' && t.player === i); if (tk && tk.stun) say(c, TX.stun, hx + 130, y + 69, '#ff8a7a', 14);
      });
      if (touchMan) { const x0 = pad ? pad.x0 : 74, y0 = pad ? pad.y0 : H - 130; c.fillStyle = 'rgba(10,8,5,.4)'; c.strokeStyle = 'rgba(255,255,255,.6)'; c.lineWidth = 3; c.beginPath(); c.arc(x0, y0, 56, 0, 7); c.fill(); c.stroke(); for (let d = 0; d < 4; d++) { const a = [-Math.PI / 2, Math.PI, Math.PI / 2, 0][d]; c.fillStyle = tDir === d ? '#ffd21f' : 'rgba(255,255,255,.55)'; c.beginPath(); c.moveTo(x0 + Math.cos(a) * 46, y0 + Math.sin(a) * 46); c.lineTo(x0 + Math.cos(a + .45) * 28, y0 + Math.sin(a + .45) * 28); c.lineTo(x0 + Math.cos(a - .45) * 28, y0 + Math.sin(a - .45) * 28); c.fill(); }
        c.fillStyle = fireId !== null ? 'rgba(255,210,31,.85)' : 'rgba(168,69,42,.85)'; c.strokeStyle = '#ffd21f'; c.beginPath(); c.arc(W - 110, H - 110, 58, 0, 7); c.fill(); c.stroke(); say(c, TX.fire, W - 110, H - 104, '#fff', 20, 'center'); }
    }
    function drawBanner(c, phase, t) {
      const cx = FX + FIELD * K / 2, cy = FY + FIELD * K / 2, st = run.status;
      const left = phase === 'count' ? INTRO - t : intro;
      if (left > 0 && phase !== 'done') { if (left > .45) { c.fillStyle = 'rgba(20,9,4,.82)'; c.fillRect(FX + 60, cy - 58, FIELD * K - 120, 104); c.strokeStyle = '#ffd21f'; c.lineWidth = 2; c.strokeRect(FX + 60, cy - 58, FIELD * K - 120, 104); say(c, `${TX.stage} ${run.stage}`, cx, cy - 16, '#ffd21f', 38, 'center'); say(c, stageName(run.stage), cx, cy + 10, '#fff', 20, 'center'); say(c, TX.goal, cx, cy + 34, '#d8c79a', 15, 'center'); } return; }
      if (paused) { c.fillStyle = 'rgba(12,9,6,.72)'; c.fillRect(FX, cy - 46, FIELD * K, 84); say(c, TX.pause, cx, cy - 4, '#ffd21f', 34, 'center'); say(c, touchMan ? TX.tap : TX.resume, cx, cy + 24, '#fff', 16, 'center'); return; }
      if (st === 'lost' && !inter && phase !== 'done') { const y = cy + Math.max(0, 1 - endT / 1.5) * FIELD * K * .52; c.save(); c.beginPath(); c.rect(FX, FY, FIELD * K, FIELD * K); c.clip(); c.fillStyle = 'rgba(12,9,6,.66)'; c.fillRect(FX, y - 40, FIELD * K, 66); say(c, g.state.lostReason === 'base' ? TX.lostBase : TX.lostLives, cx, y + 6, '#ff6b5e', 32, 'center'); c.restore(); return; }   // rises from below like GAME OVER
      if (st === 'play' && !g.state.clearing || phase === 'done' || inter) return; c.fillStyle = 'rgba(12,9,6,.66)'; c.fillRect(FX, cy - 40, FIELD * K, 66); say(c, run.stage < run.last ? TX.clear : TX.won, cx, cy + 6, '#7cff6b', 32, 'center');
    }
    function drawInter(c) {
      const bw = 640, bh = 330, x = (W - bw) / 2, y = (H - bh) / 2, n = inter.rows.length; c.fillStyle = 'rgba(10,7,4,.55)'; c.fillRect(0, 0, W, H); c.fillStyle = 'rgb(20,13,7)'; c.fillRect(x, y, bw, bh); c.strokeStyle = '#ffd21f'; c.lineWidth = 3; c.strokeRect(x, y, bw, bh);
      say(c, TX.clear, W / 2, y + 42, '#7cff6b', 30, 'center'); say(c, `${TX.stage} ${inter.stage}: ${stageName(inter.stage)}`, W / 2, y + 68, '#d8c79a', 16, 'center');
      const col = i => x + (n === 1 ? 430 : 380 + i * 150); inter.rows.forEach((r, i) => say(c, players[i].name, col(i), y + 98, COL.p[i], 16, 'center', 140));
      KINDS.forEach((id, k) => { const Y = y + 126 + k * 30; cell(c, VROW[id], x + 60, Y - 20, 28); say(c, `${(k + 1) * 100} ${TX.pts}`, x + 100, Y, '#f5f0e0', 16); inter.rows.forEach((r, i) => say(c, stageT < inter.plan.start[k] ? '' : `${counted(r, k)}`, col(i), Y, '#fff', 18, 'center')); }); const all = stageT >= inter.plan.end;
      say(c, TX.mown, x + 60, y + 250, '#f5f0e0', 16); say(c, TX.sum, x + 60, y + 278, '#ffd21f', 18); inter.rows.forEach((r, i) => { if (!all) return; say(c, String(r.mown), col(i), y + 250, '#fff', 18, 'center'); say(c, String(r.score), col(i), y + 278, '#ffd21f', 20, 'center'); if (r.bonus) say(c, `+${r.bonus} ${TX.bonus}`, col(i), y + 296, '#7cff6b', 13, 'center'); });
      if (all) say(c, `${TX.next}: ${stageName(inter.stage + 1)}`, W / 2, y + bh - 16, '#9fd0f0', 16, 'center');
    }
    function grass(c) { c.fillStyle = '#4f7d38'; c.fillRect(0, 0, W, H); for (let i = 0; i < 420; i++) { const x = (i * 137.5) % W, y = (i * 71.3) % H; c.fillStyle = i % 3 ? '#5b8c40' : '#456e31'; c.fillRect(x, y, 3 + i % 3, 2); } }   // until the picture of the place arrives
    function backdrop(c) {   // the fence around the field
      c.fillStyle = '#6b4526'; c.fillRect(FX - 7, FY - 7, FIELD * K + 14, FIELD * K + 14); c.fillStyle = '#a87443'; c.fillRect(FX - 5, FY - 5, FIELD * K + 10, FIELD * K + 10); c.fillStyle = '#4f311a'; for (let k = 0; k < 14; k++) { const q = k * (FIELD * K + 2) / 13; c.fillRect(FX - 8 + q, FY - 8, 6, 6); c.fillRect(FX - 8 + q, FY + FIELD * K + 2, 6, 6); c.fillRect(FX - 8, FY - 8 + q, 6, 6); c.fillRect(FX + FIELD * K + 2, FY - 8 + q, 6, 6); }
    }
    const back = document.createElement('canvas'); back.width = W; back.height = H; let backId = null;
    function paintBack() { const id = stageId(run.stage), im = place(id), key = im ? id : 'grass'; if (backId === key) return; backId = key; const b = back.getContext('2d'); if (im) b.drawImage(im, 0, 0, W, H); else grass(b); backdrop(b); if (run.stage < run.last) place(stageId(run.stage + 1)); }
    const layer = s => { const cv = document.createElement('canvas'); cv.width = cv.height = s; const x = cv.getContext('2d'); x.imageSmoothingEnabled = false; return { cv, x }; };
    const nat = layer(FPX), big = layer(FPX * 2), low = layer(FPX), high = layer(FPX), ruts = layer(FPX); let seen = null, seenKey = '', rutStage = 0; const lastRut = {};
    function layers(f) {   // ground and grain are repainted only when a tile, the water frame or the field changes
      const st = g.state, key = `${run.stage}/${(f >> 5) & 1}/${tReady()}`; let dirty = key !== seenKey || !seen;
      if (rutStage !== run.stage) { rutStage = run.stage; ruts.x.clearRect(0, 0, FPX, FPX); }
      for (const t of st.tanks) if (t.state === 'alive' && t.moving && (t.x + t.y) % 4 === 0 && lastRut[t.id] !== t.x * 256 + t.y) { lastRut[t.id] = t.x * 256 + t.y; for (const o of [2, 12]) rect(ruts.x, t.dir & 1 ? t.x + 7 : t.x + o, t.dir & 1 ? t.y + o : t.y + 7, 2, 2, 'rgba(28,15,7,.13)'); dirty = dirty || (f & 7) === 0; }
      if (!dirty) for (let i = 0; i < 676; i++) if (seen[i] !== st.tiles[i]) { dirty = true; break; }
      if (!dirty) return; seen = st.tiles.slice(); seenKey = key; const b = low.x; b.fillStyle = COL.field; b.fillRect(0, 0, FPX, FPX);
      if (tReady()) for (let ty = 0; ty < 26; ty++) for (let tx = 0; tx < 26; tx++) tile(b, TCELL.soil, tx * 8, ty * 8);
      b.drawImage(ruts.cv, 0, 0); drawTiles(b, 'bottom'); high.x.clearRect(0, 0, FPX, FPX); drawTiles(high.x, 'top');
    }
    function doors(c, k) {   // the original's curtain, here the two leaves of the barn door; k = 1 shut, 0 open
      const w = FIELD / 2, dx = Math.round(w * (1 - k)); for (const side of [0, 1]) { const x = side ? w + dx : -dx; for (let i = 0; i < 13; i++) { rect(c, x + i * 8, 0, 8, FIELD, i % 2 ? '#8f3a24' : '#a0432b'); rect(c, x + i * 8, 0, .5, FIELD, '#5e2314'); for (let j = 0; j < 9; j++) rect(c, x + i * 8 + 2 + (i * 5 + j * 3) % 5, (i * 37 + j * 23) % 208, .5, 5, '#7c3220'); }
        for (let i = 0; i < 100; i++) { rect(c, x + 2 + i, 6 + i * 1.9, 3, 6, '#e8dcc0'); rect(c, x + 101 - i, 6 + i * 1.9, 3, 6, '#d6c8a6'); }
        for (const y of [0, 101, 202]) { rect(c, x, y, w, 6, '#e8dcc0'); rect(c, x, y + 5, w, 1, '#a8987a'); } rect(c, x, 0, 5, FIELD, '#e8dcc0'); rect(c, x + w - 5, 0, 5, FIELD, '#e8dcc0'); rect(c, side ? x : x + w - 1, 0, 1, FIELD, '#5e2314'); }
    }
    function draw(c, phase, t) {
      const f = g.state.frame;
      paintBack(); c.drawImage(back, 0, 0); layers(f);
      const n = nat.x; n.drawImage(low.cv, 0, 0); drawBarn(n);
      for (const tk of g.state.tanks) drawTank(n, tk, f);
      drawBullets(n); n.drawImage(high.cv, 0, 0); drawPowerup(n, f);
      for (const q of fx) if (!q.t) rect(n, q.x, q.y, 1, 1, q.c);
      if (barnT > 0 && tReady()) boom(n, 104, 200, barnT > 28 || barnT < 8 ? 8 : 16);
      const left = phase === 'count' ? INTRO - t : intro; if (left > 0) doors(n, Math.min(1, left / .45));
      big.x.drawImage(nat.cv, 0, 0, FPX * 2, FPX * 2);
      c.save(); c.beginPath(); c.rect(FX, FY, FIELD * K, FIELD * K); c.clip(); c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high';
      c.drawImage(big.cv, FX + (shake > 0 ? Math.sin(shake * 2.1) * shake * .3 : 0), FY, FIELD * K, FIELD * K);
      for (const q of fx) if (q.t) say(c, q.t, FX + q.x * K, FY + q.y * K, '#fff3b0', 15, 'center');
      c.restore();
      drawHud(c); drawBanner(c, phase, t); if (inter && phase !== 'done') drawInter(c);
    }
    function debug() {
      const st = g.state;
      return { frame: st.frame, stage: run.stage, status: run.status, cleared: run.cleared, inter: !!inter, paused, intro: intro > 0, clearing: st.clearing, mown: st.players.map(p => p.mown), sound: snd.debug(), phase: st.phase, lostReason: st.lostReason, enemiesLeft: st.enemiesLeft, enemiesAlive: st.enemiesAlive,
        players: st.players.map(p => ({ ...p })), tanks: st.tanks.map(t => ({ id: t.id, side: t.side, player: t.player, type: t.type, x: t.x, y: t.y, dir: t.dir, state: t.state, hp: t.hp, stun: t.stun, shield: t.shield })),
        bullets: st.bullets.map(b => ({ ...b })), powerup: st.powerup ? { ...st.powerup } : null, seed };
    }
    snd.doors();
    return { countLen: INTRO, menuPx: 13, menuAt: [74, H - 14], onKey, update, go() { snd.jingle(); }, finished, results, draw, debug, pointer, dispose() { document.removeEventListener('visibilitychange', onHide); snd.dispose(); } };
  }
  S.create = create;
})();
