/*
 * STODOLA_CORE: DOM-free, deterministic simulation of BITWA O STODOLE (Battle City rules, farm theme).
 *
 * Source of truth: the annotated NES disassembly "Battle City (J).asm" (romhack/battle-city-disassembly @ 629ecc2).
 * "ASM nnnn" in comments = line number in that file. Where secondary sources (feichao nes-values docs, the MIT TS
 * port notes) disagree with the ASM, the ASM wins.
 *
 * ---------------------------------------------------------------------------------------------------------------
 * PUBLIC API (contract of plans/2026-10-18-bitwa-o-stodole-spec.md)
 *   const g = STODOLA_CORE.create({ seed, players: 1|2, roster: 'classic'|'mixed'|[types], stage: 1 });
 *   g.step(inputs)   one 60 Hz frame. inputs[i] = { dir: -1|0..3, fire: bool }. fire = TRUE ONLY on the frame of a
 *                    new press (the UI does edge detection). dir order = ROM order: UP 0, LEFT 1, DOWN 2, RIGHT 3
 *                    (verified against Bullet_Coord_X/Y_Increment tables ASM 6407-6409 and the "EOR #2 = opposite"
 *                    test ASM 4667).
 *   g.state          read-only snapshot (see "STATE" below)
 *   g.results()      [{ player, score, kills: { basic, fast, power, armor } }]
 *   STODOLA_CORE.DIR / TILE / ARENA / STAGES / ROSTERS / STAGE_ROSTERS / POWERUP_TABLE / POWERUP_POINTS / brickMask(qx,qy) /
 *   hasQuadrant(v,qx,qy)
 *
 * STAGES AND CAMPAIGN (ours)
 *   create({ stage }) picks the arena STAGES[(stage-1) % 8] (unless `map` is given) and the spawn interval 190-4*stage.
 *   roster 'campaign' = the per-stage enemy mix STAGE_ROSTERS (stage 1 = the original stage 1: 18 basic, 2 fast);
 *   'hard' = the mix of stage+3; 'classic' / 'mixed' / [types] ignore the stage.
 *   create({ mow: true }): a player's combine driving over grain leaves TILE.STUBBLE (hides nothing) for 10 points a
 *   tile. Enemies never mow. Default false = the pure Battle City rules.
 *   create({ carry }) / g.carry(): lives, score, stars and the one-time extra life of each player between stages.
 *   STODOLA_CORE.campaign({ seed, players, roster, stage, mow }) runs stages one after another in one go, see below.
 *
 * STATE (all coordinates are integer px of the 208x208 field; a tank is its 16x16 box's TOP-LEFT corner)
 *   frame, phase 'play'|'won'|'lost', lostReason null|'base'|'lives', tiles Uint8Array(26*26) (index ty*26+tx,
 *   8x8 tiles), baseAlive, shovel {t, blink}, freeze,
 *   tanks   [{ id, side:'player'|'enemy', player, type:'basic'|'fast'|'power'|'armor'|null, x, y, dir, hp, bonus,
 *              stars, state:'spawn'|'alive'|'explode', shield, stun, moving, spawnIndex }]
 *   bullets [{ owner, slot, x, y, dir, fast, steel, state:'fly'|'hit' }]
 *   powerup null | { type, id, x, y }
 *   players [{ lives, score, stars, alive, kills }], enemiesLeft, enemiesAlive, enemiesRemaining, events
 *
 * Additions beyond the contract (every contract field is present and unchanged):
 *   tanks[].spawnIndex (enemy order of entry 0..19, -1 for debug tanks), bullets[].slot / .steel,
 *   powerup.id (ROM bonus number 0..5), players[].kills, state.eventKinds (strings of this frame's event kinds),
 *   state.enemiesRemaining (= ROM Enemy_Counter: enemiesLeft + enemiesAlive), state.stage / nPlayers / spawnDelay.
 *
 * Field semantics worth knowing
 *   tiles      TILE.EMPTY 0, bricks 1..15 = quadrant bitmask (bit0 top-left, bit1 top-right, bit2 bottom-left,
 *              bit3 bottom-right; ASM Temp_Coord_shl 3719-3735), STEEL 0x10, BORDER 0x11 (only returned for
 *              out-of-field lookups, never stored), WATER 0x12, ICE 0x21, GRAIN 0x22 (=forest), BASE 0xC8..0xCB
 *              (alive barn, TL C8, TR CA, BL C9, BR CB) and 0xCC..0xCF (destroyed barn).
 *   players[i].lives   ROM counter (ASM 674): 3 = three tanks in total, the tank on the field included. A player is
 *              out when the counter reaches 0 at the end of his explosion (ASM 5083-5088). Show lives-1 as reserve.
 *   tank.shield        remaining ROM "units" (one unit = a 64-frame boundary). Spawn shield 3, helmet 10.
 *   tank.stun          remaining friendly-fire stun in PLAYER TICKS (starts at $C8 = 200, ASM 6993; ~267 frames).
 *   tank.state 'explode' tanks are still listed (they occupy their slot) until the animation ends.
 *   freeze / shovel.t  ROM units of 64 frames. shovel.blink = true while the ring flashes (t = 1..3).
 *   events     array of { kind, ... } for THIS step only. kinds: shot, brick, steel, kill, armorHit, playerDie, stun,
 *              pickup, powerupSpawn, lifeUp, baseHit, stageClear, shield (bullet absorbed by a helmet).
 *              `player` = 0/1 where relevant, -1 for enemies. kill: {player, id, enemy, points, x, y}; grenade kills
 *              come as kill events with points 0 and grenade:true (no score, no kill count, like the ROM).
 *   tanks[] also carry internal fields (anim, mode, wait, onIce, iceCnt, pmode, fast): read-only, do not rely on them.
 *
 * Step order = Battle_Loop (ASM 695-709): ice detect + occupancy marks, ice/input, enemy+player status dispatch,
 *   bullet status (move / hit animation), shovel timer, shield timers, player shots, enemy shots, enemy spawn,
 *   bullet-vs-terrain, bullet-vs-bullet, bullet-vs-tank, power-up pickup; then LevelEnd_Check (ASM 1360).
 *
 * TEST / DEBUG HOOKS (used by test/stodola_core_test.cjs, harmless in the game)
 *   create options: map (13 rows x 13 block chars or 26x26 tile chars, see LEGEND), quickStart (players start alive
 *     with no shield), autoSpawn:false (no enemy entry), enemyFire:false, enemyAI:false (enemies stand still),
 *     roster as array of type names, invulnerableBase:true (barn behaves like steel; soak runs only).
 *   g._debug: tank(id), setPlayer(i,{x,y,dir,stars,shield,stun,lives,score}), addEnemy({type,x,y,dir,bonus,hp,id}),
 *     shoot(id), hitEnemy(id,player), explodeEnemy(id), clearEnemies(), setTile(tx,ty,v), getTile(tx,ty),
 *     setFrame(n), placePowerup(type,x,y).
 *
 * ---------------------------------------------------------------------------------------------------------------
 * FAITHFUL (checked against the ASM)
 *   player tick f%4 in {0,1,3} (4611-4617, 4712-4718); enemy speed: fast every frame, others every 2nd frame with
 *   slot-parity phase (4729-4736); 90-degree turn snap (v+4)&~7 on both axes, reversal and same-direction no snap
 *   (4661-4679); two-corner leading-edge probe, blocked by any tile 1..$1F, >=$80 (barn, occupancy marks) (4809-4879);
 *   tank-tank blocking through 8x8 occupancy marks of the tiles under every ACTIVE tank (not spawning / exploding):
 *   always the tile (r+1,c+1), plus (r+1,c) when x%8==0 and (r,c+1) when y%8==0 (5838-5873; marks are computed at
 *   frame start and are therefore one frame stale; the ROM marks only three of the four tiles); ice slide with 28-step
 *   counter, input locked while counter>=16 (4627-4690, 4769-4779, 5838-5847); friendly-fire stun (6987-6995);
 *   bullet start = tank centre + dir*8, 2 px/frame (+2 for property bit0), hit animation = 9 frames of slot occupancy
 *   (5589-5606), property 0/1/3 per tank type (5640-5659), second player slot with 2+ stars (5753-5770), probe points
 *   A,B,C,D with the 4-px quadrant logic of BulletToObject_Impact_Handle (6596-6724), slow bullets probe only on frames
 *   where (slot^frame)&1 (6563-6568), bullet-vs-bullet only if at least one is a player bullet, different owners,
 *   |dx|<6 && |dy|<6, both vanish silently (7069-7131), bullet-vs-tank |d|<10 from the tank centre (6764-6776, 6845-6857),
 *   helmet swallows bullets (6779-6783), armor 4 hits and bonus drop on the first hit even for armor (6860-6876),
 *   power-up placement on 4x4 fixed points, rejected when a live player is within 12 px (7012-7029), table
 *   [0,1,2,3,4,5,4,3] (7046), 500 points, pickup |d|<12 (7161-7172), helmet 10 / watch 10 / shovel 20 units (7221-7243),
 *   star cap 3 (7252-7262), grenade without score or kill count (7268-7290), life +1 (7297), shovel timer and blinking
 *   (6033-6055), spawn: respawn timer = 190-4*stage (-20 in 2P) with an immediate first enemy (760-811, 4573-4604),
 *   limit 4/6 slots counting spawn + explosion, entry order centre-right-left (6200-6210), spawn clears the 16x16
 *   underneath (6233), bonus tanks = 4th/11th/18th (6213-6219), 28 / 24 status dispatches for spawn star / explosion
 *   (5062-5081, 5140-5150, 5156-5165), AI aim phases by Seconds_Counter vs Respawn_Delay/4 and /8 (5172-5208) with the
 *   direction tables of 6423, blocked enemy: 75% wait 2 ticks, 25% reverse (+random re-decision on the grid)
 *   (4881-4914, 4920-4945), 1/16 decision chance on the 8-px grid (4794-4807), enemy fire 1/32 per frame while the slot
 *   is empty and not frozen (5785-5806), freeze counter decremented on 64-frame boundaries (4701-4706), extra life once
 *   per player at the first 20000 points while the barn stands (2897-2927), score 100/200/300/400 (7007).
 *
 * RESOLVED SOURCE DISPUTES
 *   * power-up table entry 6: ASM 7044-7046 "6 and 7 were planned but later replaced with 4 and 3" -> index 6 = GRENADE
 *     (index 7 = star); the no-op "pistol" (id 6, ASM 7216) is unreachable and not implemented.
 *   * bullet-vs-tank window: ASM 6764-6776 compares |bullet - tank centre| against $A -> hit when both |dx| < 10 and
 *     |dy| < 10 (a 19x19 window around the 16x16 tank), the feichao value.
 *   * tank-tank occupancy: ASM marks tiles under tanks (5838-5873) and treats marked tiles as walls (4846) -> tanks DO
 *     block each other (but see the three-of-four-tiles quirk above); the browser clone that lets tanks overlap is wrong.
 *   * brick wall around the barn: ASM 3137-3140 is ONE tile (8 px) thick: tiles x 11..14 at y 23 and x 11 / 14 at y 24,25
 *     (field tile coordinates), not 16 px thick. The 'H' in the arena map builds exactly this ring (plus clears the
 *     6x4 tile window like Draw_ArmourHQ / DraW_Normal_HQ do).
 *   * enemy stage-1 order is 18 basic then 2 fast (ASM 6477, 6514); the 'mixed' roster is ours.
 *
 * KNOWN APPROXIMATIONS / DEVIATIONS
 *   * RNG: mulberry32, not the ROM's stream. Keyboard "last pressed direction wins" is a UI concern.
 *   * create({ tail: n }) plays on for n frames after the last enemy explosion (the ROM plays on for 128, ASM 263-285;
 *     state.clearing = true, the barn cannot be hit) before phase becomes 'won', and after a loss the enemies keep
 *     moving while the players' input is ignored. Default 0: phase changes at once and step() only advances `frame`.
 *     The barn explosion itself (39 frames, ASM 6672 / 6057-6089) is drawn by the UI.
 *   * campaign() gives 1000 points for a cleared stage to the player with more kills (2P, no bonus on a tie). The 8-bit Seconds_Counter wrap bug is not
 *     reproduced (AI phases never wrap back to "random").
 *   * Enemy types are drawn from the roster at ACTIVATION (end of the spawn star, ASM 6252-6283), the bonus flag at
 *     spawn start (6213-6223), exactly like the ROM. Spawn stars of players take ~37 frames, enemies 56 (28 dispatches).
 *   * Hit-animation frames, bullet/tank explosions and score pop-ups have no art; the state only exposes their timing.
 *   * Level layout is our own arena, not a ROM stage. 'mixed' roster is interleaved by a smooth weighted round robin.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.STODOLA_CORE = factory();
})(this, function () {
  'use strict';

  var FIELD = 208;
  var NT = 26;                                         // tiles per side
  var DIR = { UP: 0, LEFT: 1, DOWN: 2, RIGHT: 3 };
  var DX = [0, -1, 0, 1];                              // Bullet_Coord_X_Increment_1 (ASM 6407)
  var DY = [-1, 0, 1, 0];                              // Bullet_Coord_Y_Increment_1 (ASM 6409)
  var TILE = {
    EMPTY: 0, BRICK: 15, BRICK_MIN: 1, BRICK_MAX: 15, STEEL: 0x10, BORDER: 0x11, WATER: 0x12,
    ICE: 0x21, GRAIN: 0x22, BASE: 0xC8, BASE_DEAD: 0xCC, STUBBLE: 0x23,   // STUBBLE: mown grain (>= $20: free for tanks, >= WATER: free for bullets)
  };
  var MOW_POINTS = 10;
  var Q = { TL: 1, TR: 2, BL: 4, BR: 8 };

  function brickMask(qx, qy) { return 1 << (qy * 2 + qx); }                        // qx,qy in {0,1}
  function hasQuadrant(v, qx, qy) { return v >= 1 && v <= 15 && (v & brickMask(qx, qy)) !== 0; }

  // ---- arena (ours): 13 x 13 blocks of 16 px. LEGEND: . empty, B straw bale (brick), n/s/w/e half bales
  // (north/south/west/east half), S concrete (steel), ~ pond (water), G grain (forest), I ice, H barn + brick ring.
  // In 26x26 tile mode the same characters mean one 8x8 tile (digits 1..9 = brick quadrant mask).
  var ARENA = [
    '.............',
    '.BB.S...S.BB.',
    '.BB..~~~..BB.',
    '....GG.GG....',
    'S.BB.....BB.S',
    '..BB.III.BB..',
    'GG...I.I...GG',
    '..BB.SSS.BB..',
    '....G...G....',
    '.BB.B.n.B.BB.',
    '.BB.......BB.',
    '.............',
    '......H......',
  ];
  // Own arenas named after places in the village (same legend). Stage 1 is the arena above. Rows 11-12, columns 5-7
  // belong to the barn and its bale ring; (4,12) and (8,12) are the player spawns; (0,0), (6,0), (12,0) the enemy ones.
  var STAGES = [
    { id: 'zastodola', pl: 'ZA STODOŁĄ', en: 'BEHIND THE BARN', map: ARENA },
    { id: 'staw', pl: 'STAW', en: 'THE POND', map: [
      '.............',
      '.B.BB...BB.B.',
      '.B..G...G..B.',
      '..G.~~~~~.G..',
      'BB.~~~~~~~.BB',
      '...~~GIG~~...',
      'S..~~III~~..S',
      '...G~~S~~G...',
      '.BB.G.B.G.BB.',
      '.B..BB.BB..B.',
      '.B.S..G..S.B.',
      '..B.......B..',
      '..B...H...B..',
    ] },
    { id: 'melioranka', pl: 'MELIORANKA', en: 'THE MELIORANKA', map: [
      '.............',
      '.BB.B.G.B.BB.',
      '.G..B...B..G.',
      '.GG.BB.BB.GG.',
      'BB..G.S.G..BB',
      'GGG..G.G..GGG',
      '~~.~~~I~~~.~~',
      'GG...G.G...GG',
      'BB.BB...BB.BB',
      '..B...S...B..',
      '.BB.G.B.G.BB.',
      '.S.........S.',
      '......H......',
    ] },
    { id: 'sad', pl: 'SAD', en: 'THE ORCHARD', map: [
      '.............',
      '.G.G.G.G.G.G.',
      '.B.B.BSB.B.B.',
      '.G.G.G.G.G.G.',
      '.B.B.S.S.B.B.',
      '.G.G.G.G.G.G.',
      'SB.B.BBB.B.BS',
      '.G.G.G.G.G.G.',
      '.B.S.BBB.S.B.',
      '.G.G.G.G.G.G.',
      '.B.B.....B.B.',
      '.............',
      '......H......',
    ] },
    { id: 'ulica', pl: 'GŁÓWNA ULICA', en: 'MAIN STREET', map: [
      '....I...I....',
      '.BBBI...IBBB.',
      '.BSBI.S.IBSB.',
      '.BBBI...IBBB.',
      '....I.B.I....',
      'GBB.I...I.BBG',
      '....I.S.I....',
      'SBB.I...I.BBS',
      '....I.B.I....',
      '.BBBI...IBBB.',
      '.BSB..B..BSB.',
      '.B.BB...BB.B.',
      '......H......',
    ] },
    { id: 'cmentarz', pl: 'CMENTARZ', en: 'THE CEMETERY', map: [
      '.............',
      '.SS.S.B.S.SS.',
      '.S....B....S.',
      '.S.B.SSS.B.S.',
      '...BG...GB...',
      'GG.SS.G.SS.GG',
      '...SG.G.GS...',
      'BB.S.BBB.S.BB',
      '.B.G.....G.B.',
      '.SS.B.S.B.SS.',
      '....B...B....',
      'BBB.......BBB',
      '......H......',
    ] },
    { id: 'boisko', pl: 'BOISKO', en: 'THE PITCH', map: [
      '.............',
      'G...SSSSS...G',
      'G.G.S...S.G.G',
      'G.BG.....GB.G',
      'GGG..B.B..GGG',
      'BG.B..B..B.GB',
      'BB..GBSBG..BB',
      '.G.B..B..B.G.',
      'GGG..B.B..GGG',
      'G.BG.....GB.G',
      'G.G.S...S.G.G',
      'G...........G',
      '......H......',
    ] },
    { id: 'wapnica', pl: 'WAPNICA', en: 'THE LIME PIT', map: [
      '.............',
      '.S.BB.S.BB.S.',
      '..S.B...B.S..',
      'B..S..B..S..B',
      '..BB.~~~.BB..',
      'SS...~~~...SS',
      '..G.I~~~I.G..',
      '.BB.I...I.BB.',
      '...S.GSG.S...',
      'GB.S.....S.BG',
      '.B...B.B...B.',
      '.SB.......BS.',
      '......H......',
    ] },
  ];
  var CHAR_VALUE = {
    '.': 0, B: 15, n: 15, s: 15, w: 15, e: 15, S: 0x10, '~': 0x12, G: 0x22, I: 0x21, H: 0,
  };
  var HALF = { n: [1, 1, 0, 0], s: [0, 0, 1, 1], w: [1, 0, 1, 0], e: [0, 1, 0, 1] };   // which tiles of a block (TL,TR,BL,BR) a half bale fills

  var ENEMY_TYPES = {
    basic: { pts: 100, hp: 1, fast: false, bullet: 0, idx: 0 },   // ASM 6477 $80, score table 7007
    fast: { pts: 200, hp: 1, fast: true, bullet: 0, idx: 1 },     // $A0 moves every frame (4731)
    power: { pts: 300, hp: 1, fast: false, bullet: 1, idx: 2 },   // $C0: fast bullet (5645-5646)
    armor: { pts: 400, hp: 4, fast: false, bullet: 0, idx: 3 },   // $E0|3: four hits (6280-6283)
  };
  var TYPE_ORDER = ['basic', 'fast', 'power', 'armor'];

  function weightedRoster(counts) {
    var used = { basic: 0, fast: 0, power: 0, armor: 0 }, out = [], total = 0, i, k;
    for (k = 0; k < TYPE_ORDER.length; k++) total += counts[TYPE_ORDER[k]];
    for (i = 0; i < total; i++) {
      var best = null, bestLag = -1e9;
      for (k = 0; k < TYPE_ORDER.length; k++) {
        var tp = TYPE_ORDER[k];
        var lag = counts[tp] * (i + 1) / total - used[tp] - (used[tp] >= counts[tp] ? 1e6 : 0);
        if (lag > bestLag + 1e-9) { bestLag = lag; best = tp; }
      }
      used[best]++; out.push(best);
    }
    return out;
  }
  var ROSTERS = {
    classic: (function () { var a = [], i; for (i = 0; i < 18; i++) a.push('basic'); a.push('fast', 'fast'); return a; })(), // ASM 6477/6514
    mixed: weightedRoster({ basic: 8, fast: 5, power: 4, armor: 3 }),
  };
  // campaign: 20 per stage, harder every stage (ours, except stage 1)
  var STAGE_ROSTERS = [ROSTERS.classic].concat([
    [14, 4, 2, 0], [12, 4, 2, 2], [10, 5, 3, 2], [8, 5, 4, 3], [6, 5, 5, 4], [4, 5, 6, 5], [2, 6, 6, 6],
  ].map(function (c) { return weightedRoster({ basic: c[0], fast: c[1], power: c[2], armor: c[3] }); }));
  function rosterFor(name, stage) {
    if (Array.isArray(name)) return name.slice();
    var last = STAGE_ROSTERS.length - 1;
    if (name === 'campaign') return STAGE_ROSTERS[Math.min(last, stage - 1)].slice();
    if (name === 'hard') return STAGE_ROSTERS[Math.min(last, stage + 2)].slice();
    return (ROSTERS[name] || ROSTERS.classic).slice();
  }

  // power-ups: ROM ids 0 helmet, 1 clock, 2 shovel, 3 star, 4 grenade, 5 tank(life); 6 pistol = unreachable no-op (ASM 7210-7216)
  var POWERUP_NAMES = ['helmet', 'clock', 'shovel', 'star', 'grenade', 'life'];
  var POWERUP_TABLE = ['helmet', 'clock', 'shovel', 'star', 'grenade', 'life', 'grenade', 'star'];   // BonusNumber_ROM_Array ASM 7046
  var POWERUP_BYTES = [0, 1, 2, 3, 4, 5, 4, 3];
  var POWERUP_POINTS = { x: [24, 72, 120, 168], y: [24, 72, 120, 168] };   // ((n*6)+6)*8 screen centre -> top-left field px (ASM 7051-7062)

  // AI direction tables, ASM 6423-6424 (index = 3*(sign(dy)+1) + sign(dx)+1; second row = horizontal priority)
  var AI_TABLE = [0, 0, 0, 1, 0, 3, 2, 2, 2, 1, 0, 3, 1, 0, 3, 1, 2, 3];

  var ENEMY_SPAWN_X = [0, 96, 192];                 // left, centre, right (X_Enemy_Respawn $18,$78,$D8 -> field px, ASM 6410)
  var PLAYER_SPAWN = [[64, 192], [128, 192]];       // X_Player_Respawn $58,$98 / Y $D8 (ASM 6414-6416)
  var BASE_TX = 12, BASE_TY = 24;                   // barn = tiles (12..13, 24..25) = px (96,192)
  var EXPLODE_DISPATCHES = 24;                      // 6 segments x 3 + final 6 (ASM 5062-5081)
  var SPAWN_DISPATCHES = 28;                        // ASM 5140-5165
  var HIT_FRAMES = 9;                               // $33 -> 0 in 9 frames (ASM 5589-5606)

  function mulberry32(a) {
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0);
    };
  }

  // ---------------------------------------------------------------- map parsing
  function parseMap(map, tiles) {
    var rows = typeof map === 'string' ? map.split(/\r?\n/).filter(function (r) { return r.length; }) : map;
    var hasBarn = false, bx, by, c, v;
    if (rows.length === 13) {
      for (by = 0; by < 13; by++) for (bx = 0; bx < 13; bx++) {
        c = rows[by].charAt(bx);
        if (c === 'H') hasBarn = true;
        v = CHAR_VALUE.hasOwnProperty(c) ? CHAR_VALUE[c] : 0;
        var tx = bx * 2, ty = by * 2;
        // half bales are whole 8x8 tiles (ROM TSA blocks, ASM 4492-4503): two tiles of the block, not a quadrant mask
        var half = HALF[c];
        setT(tiles, tx, ty, half ? (half[0] ? v : 0) : v);
        setT(tiles, tx + 1, ty, half ? (half[1] ? v : 0) : v);
        setT(tiles, tx, ty + 1, half ? (half[2] ? v : 0) : v);
        setT(tiles, tx + 1, ty + 1, half ? (half[3] ? v : 0) : v);
      }
    } else if (rows.length === NT) {
      for (var y = 0; y < NT; y++) for (var x = 0; x < NT; x++) {
        c = rows[y].charAt(x);
        if (c === 'H') hasBarn = true;
        if (c >= '1' && c <= '9') v = c.charCodeAt(0) - 48;
        else v = CHAR_VALUE.hasOwnProperty(c) ? CHAR_VALUE[c] : 0;
        tiles[y * NT + x] = v;
      }
    } else {
      throw new Error('stodola map must have 13 or 26 rows');
    }
    return hasBarn;
  }
  function setT(tiles, tx, ty, v) { tiles[ty * NT + tx] = v; }

  // ---------------------------------------------------------------- create
  function create(opts) {
    opts = opts || {};
    var nPlayers = opts.players === 2 ? 2 : 1;
    var stage = Math.max(1, Math.min(35, (opts.stage | 0) || 1));                 // 35 cap: ASM 6346
    var queue = rosterFor(opts.roster, stage);
    var mow = !!opts.mow, carried = opts.carry || null;
    var total = queue.length;
    var seed = opts.seed === undefined ? 1 : (opts.seed >>> 0);
    var next32 = mulberry32(seed);
    function rand(n) { return Math.floor(next32() / 4294967296 * n); }
    var enemyFire = opts.enemyFire !== false, enemyAI = opts.enemyAI !== false, autoSpawn = opts.autoSpawn !== false;
    var tail = Math.max(0, opts.tail | 0), clearT = tail;
    var invulnerableBase = !!opts.invulnerableBase;   // debug/soak only

    var tiles = new Uint8Array(NT * NT);
    var hasBarn = parseMap(opts.map || STAGES[(stage - 1) % STAGES.length].map, tiles);
    var occ = new Uint8Array(NT * NT);

    // Respawn_Delay: 190 - 4*stage (- 20 in 2P)  ASM 798-811
    var spawnDelay = 190 - 4 * stage - (nPlayers === 2 ? 20 : 0);
    var slotCap = nPlayers === 2 ? 7 : 5;           // TanksOnScreen: highest enemy slot index (ASM 1937-1945)

    var S = {
      frame: 0, phase: 'play', lostReason: null, tiles: tiles, baseAlive: true,
      shovel: { t: 0, blink: false }, freeze: 0, tanks: [], bullets: [], powerup: null,
      players: [], enemiesLeft: total, enemiesAlive: 0, enemiesRemaining: total,
      events: [], eventKinds: [], clearing: false, stage: stage, nPlayers: nPlayers, spawnDelay: spawnDelay,
    };
    var slots = [null, null, null, null, null, null, null, null];
    var bul = [null, null, null, null, null, null, null, null, null, null];
    var reserve = total, respawnTimer = 0, placeIdx = 0, spawnCount = 0, qPos = 0;
    var inputs = [];

    // ------------------------------------------------------------ helpers
    function emit(kind, data) {
      var e = { kind: kind };
      if (data) for (var k in data) e[k] = data[k];
      S.events.push(e); S.eventKinds.push(kind);
    }
    function tileAt(tx, ty) { return (tx < 0 || ty < 0 || tx >= NT || ty >= NT) ? TILE.BORDER : tiles[ty * NT + tx]; }
    function clearBlock(px, py) {
      var tx = px >> 3, ty = py >> 3;
      tiles[ty * NT + tx] = tiles[ty * NT + tx + 1] = tiles[(ty + 1) * NT + tx] = tiles[(ty + 1) * NT + tx + 1] = 0;
    }
    function writeBarn(kind) {      // DraW_Normal_HQ / Draw_ArmourHQ: ASM 2034-2083, 2128-2178, data 3137-3144
      var wall = kind === 'steel' ? TILE.STEEL : 15, x, y;
      for (x = 10; x <= 15; x++) for (y = 22; y <= 25; y++) tiles[y * NT + x] = 0;
      for (x = 11; x <= 14; x++) tiles[23 * NT + x] = wall;
      for (y = 24; y <= 25; y++) { tiles[y * NT + 11] = wall; tiles[y * NT + 14] = wall; }
      writeBase();
    }
    function writeBase() {
      var d = S.baseAlive ? 0 : 4;
      tiles[BASE_TY * NT + BASE_TX] = TILE.BASE + (S.baseAlive ? 0 : 4);          // TL C8 / CC
      tiles[BASE_TY * NT + BASE_TX + 1] = TILE.BASE + 2 + d;                       // TR CA / CE
      tiles[(BASE_TY + 1) * NT + BASE_TX] = TILE.BASE + 1 + d;                     // BL C9 / CD
      tiles[(BASE_TY + 1) * NT + BASE_TX + 1] = TILE.BASE + 3 + d;                 // BR CB / CF
    }
    if (hasBarn) writeBarn('brick'); else writeBase();

    function newTank(id) {
      return {
        id: id, side: id < 2 ? 'player' : 'enemy', player: id < 2 ? id : -1, type: null, x: 0, y: 0,
        dir: id < 2 ? 0 : 2, hp: 1, bonus: false, stars: 0, state: 'spawn', shield: 0, stun: 0, moving: false,
        spawnIndex: -1, anim: 0, mode: 'A', wait: 0, onIce: false, iceCnt: 0, pmode: 'idle', fast: false,
      };
    }
    function isFree(t) { return !t || t.state === 'out'; }
    function isActive(t) { return !!t && t.state === 'alive'; }

    // players
    var pl = [];
    var pt = [];
    (function () {
      for (var i = 0; i < nPlayers; i++) {
        var c = (carried && carried[i]) || { lives: 3, score: 0, stars: 0, lifeFlag: false };
        pl.push({ lives: c.lives, score: c.score, stars: c.stars, alive: c.lives > 0, kills: { basic: 0, fast: 0, power: 0, armor: 0 }, lifeFlag: !!c.lifeFlag, mown: 0 });
        var t = newTank(i); pt.push(t); slots[i] = t;
        if (!(c.lives > 0)) { t.state = 'out'; continue; }   // a player who ran out stays out on the next stage
        placePlayer(i);
        if (opts.quickStart) { t.state = 'alive'; t.shield = 0; }
      }
      S.players = pl;
    })();
    function placePlayer(i) {       // Make_Respawn for a player (ASM 6185-6197, 6233)
      var t = pt[i];
      t.x = PLAYER_SPAWN[i][0]; t.y = PLAYER_SPAWN[i][1]; t.dir = 0; t.state = 'spawn'; t.anim = SPAWN_DISPATCHES;
      t.stun = 0; t.shield = 0; t.stars = pl[i].stars; t.hp = 1; t.moving = false; t.pmode = 'idle';
      clearBlock(t.x, t.y);
    }

    // ------------------------------------------------------------ terrain probes for tanks
    function tankBlocked(px, py) {   // ASM 4845-4849: BMI (>=$80, marks / barn) or 1..$1F blocks; $20+ (ice, grain) free
      var tx = Math.floor(px / 8), ty = Math.floor(py / 8);
      if (tx < 0 || ty < 0 || tx >= NT || ty >= NT) return true;
      var i = ty * NT + tx;
      if (occ[i]) return true;
      var v = tiles[i];
      if (v >= 0x80) return true;
      return v !== 0 && v < 0x20;
    }
    function stepTank(t) {           // Check_Obj: probe the two corners of the leading edge after a 1 px move (ASM 4809-4879)
      var d = t.dir, nx = t.x + DX[d], ny = t.y + DY[d], ax, ay, bx, by;
      if (d === 0) { ax = nx; ay = ny; bx = nx + 15; by = ny; }
      else if (d === 1) { ax = nx; ay = ny; bx = nx; by = ny + 15; }
      else if (d === 2) { ax = nx + 15; ay = ny + 15; bx = nx; by = ny + 15; }
      else { ax = nx + 15; ay = ny; bx = nx + 15; by = ny + 15; }
      if (tankBlocked(ax, ay) || tankBlocked(bx, by)) return false;
      t.x = nx; t.y = ny;
      return true;
    }
    function aligned(t) { return (t.x & 7) === 0 && (t.y & 7) === 0; }

    function buildOcc() {            // Ice_Detect marks (ASM 5838-5873) of tanks that are active
      occ.fill(0);
      for (var id = 7; id >= 0; id--) {
        var t = slots[id];
        if (!isActive(t)) continue;
        var c = t.x >> 3, r = t.y >> 3;
        mark(c + 1, r + 1);
        if ((t.x & 7) === 0) mark(c, r + 1);
        if ((t.y & 7) === 0) mark(c + 1, r);
      }
    }
    function mark(c, r) { if (c >= 0 && r >= 0 && c < NT && r < NT) occ[r * NT + c] = 1; }

    function iceDetect() {           // ice flag from the tile at (c+1, r+1), ASM 5841-5852
      for (var i = 0; i < nPlayers; i++) {
        var t = pt[i];
        if (!isActive(t)) continue;
        t.onIce = tileAt((t.x >> 3) + 1, (t.y >> 3) + 1) === TILE.ICE;
      }
    }
    function playerTickFrame(f) { return (f & 1) !== 0 || (f & 3) === 0; }   // ASM 4712-4718

    function iceMove(f) {            // Ice_Move: input -> player status (ASM 4611-4690)
      if (!playerTickFrame(f)) return;
      for (var i = nPlayers - 1; i >= 0; i--) {
        var t = pt[i];
        if (!isActive(t)) continue;
        t.pmode = 'idle';
        if (t.stun > 0) { t.stun--; continue; }                                  // 4627-4630
        if (t.onIce && (t.iceCnt & 0x10)) continue;                              // 4633-4636 locked while counter >= 16
        var inp = inputs[i], d = inp && inp.dir !== undefined ? inp.dir : -1;
        if (!(d >= 0 && d <= 3)) continue;
        if (t.onIce && (t.iceCnt & 0x1F) === 0) t.iceCnt = 28;                   // 4653-4660 ($9C)
        var cur = t.dir;
        if (d !== cur && d !== (cur ^ 2)) {                                      // 4663-4679
          t.x = (t.x + 4) & ~7; t.y = (t.y + 4) & ~7;
        }
        t.dir = d; t.pmode = 'move';
      }
    }

    // ------------------------------------------------------------ dispatch (Motion_Handle / Status_Core)
    function motion(f) {
      if (S.freeze > 0 && (f & 63) === 0) S.freeze--;                            // ASM 4701-4706
      for (var id = 7; id >= 0; id--) {
        var t = slots[id];
        if (isFree(t)) continue;
        if (id >= 2) {
          if (S.freeze > 0 && t.state === 'alive') continue;                     // 4721-4726
          if (!t.fast) { if ((((id ^ f) & 1) === 0)) continue; }                 // 4729-4736
        } else if (!playerTickFrame(f)) continue;
        dispatch(t);
      }
    }
    function dispatch(t) {
      t.moving = false;
      if (t.state === 'explode') { if (--t.anim <= 0) finishExplode(t); }
      else if (t.state === 'spawn') { if (--t.anim <= 0) activate(t); }
      else if (t.side === 'player') playerDispatch(t);
      else if (enemyAI) enemyDispatch(t);
    }
    function playerDispatch(t) {
      if (t.pmode === 'move') t.moving = stepTank(t);
      else if (t.onIce && t.iceCnt > 0) { t.iceCnt--; t.moving = stepTank(t); }  // Misc_Status_Handle 4769-4779
      if (mow && t.moving) mowUnder(t);
    }
    function mowUnder(t) {           // every grain tile whose centre is under the combine becomes stubble
      var x0 = Math.ceil((t.x - 4) / 8), x1 = Math.floor((t.x + 11) / 8), y0 = Math.ceil((t.y - 4) / 8), y1 = Math.floor((t.y + 11) / 8);
      for (var ty = Math.max(0, y0); ty <= Math.min(NT - 1, y1); ty++) for (var tx = Math.max(0, x0); tx <= Math.min(NT - 1, x1); tx++) {
        if (tiles[ty * NT + tx] !== TILE.GRAIN) continue;
        tiles[ty * NT + tx] = TILE.STUBBLE; pl[t.id].mown++;
        emit('mow', { player: t.id, x: tx * 8 + 4, y: ty * 8 + 4, points: MOW_POINTS });
        addScore(t.id, MOW_POINTS);
      }
    }
    function activate(t) {           // Load_New_Tank (ASM 6242-6294)
      t.state = 'alive'; t.moving = false;
      if (t.side === 'player') {
        t.dir = 0; t.shield = 3; t.stars = pl[t.id].stars; t.hp = 1; t.pmode = 'idle';
      } else {
        var type = queue[qPos++] || 'basic';
        var def = ENEMY_TYPES[type] || ENEMY_TYPES.basic;
        t.type = type; t.hp = def.hp; t.fast = def.fast; t.dir = 2; t.mode = 'A'; t.wait = 0;
      }
    }
    function finishExplode(t) {      // Explode_Handle end (ASM 5083-5094)
      if (t.side === 'enemy') { slots[t.id] = null; return; }
      var p = pl[t.id];
      p.lives--;
      if (p.lives > 0) placePlayer(t.id);
      else { t.state = 'out'; p.alive = false; }
    }

    // ---- enemy AI (Check_TileReach and friends)
    function enemyDispatch(t) {
      switch (t.mode) {
        case 'A':
          if (aligned(t) && rand(16) === 0) { randomAim(t); return; }            // 4794-4807
          checkObjEnemy(t); return;
        case '8': if (--t.wait <= 0) t.mode = 'A'; return;                       // two dispatches of waiting (4781-4789)
        case '9': randomStatus(t); return;
        case 'B': aimAt(t, BASE_TX * 8, BASE_TY * 8); return;                    // Aim_HQ  $78,$D8 centre = px (96,192)
        case 'C': aimAt(t, pt[1] ? pt[1].x : 0, pt[1] ? pt[1].y : 0); return;    // Aim_ScndPlayer
        case 'D': aimAt(t, pt[0].x, pt[0].y); return;                            // Aim_FirstPlayer
        default: t.mode = 'A';
      }
    }
    function checkObjEnemy(t) {      // ASM 4809-4914
      if (stepTank(t)) { t.moving = true; return; }
      if (rand(4) !== 0) { t.mode = '8'; t.wait = 2; return; }                   // 75 %: wait (4885-4893)
      if (aligned(t)) t.mode = '9';                                              // 4900-4909
      t.dir ^= 2;                                                                // 4910-4913 reverse
    }
    function randomStatus(t) {       // Get_RandomStatus ASM 4920-4945
      if (rand(2) === 0) { randomAim(t); return; }
      t.dir = rand(2) === 0 ? (t.dir - 1) & 3 : (t.dir + 1) & 3;
      t.mode = 'A';
    }
    function randomAim(t) {          // Get_RandomAim ASM 5172-5208
      var sec = Math.floor(S.frame / 64), a = spawnDelay >> 2;
      if (a < sec) { t.mode = 'B'; return; }                                      // attack the barn
      if ((a >> 1) < sec) {                                                       // attack a player
        var p0 = pt[0], p1 = pt[1];
        var p0present = p0 && p0.state !== 'out', p1present = p1 && p1.state !== 'out';
        if (!p0present) t.mode = 'C';
        else if ((t.id & 1) === 0) t.mode = 'D';
        else if (!p1present) t.mode = 'D';
        else t.mode = 'C';
        return;
      }
      t.dir = rand(4); t.mode = 'A';                                              // random direction
    }
    function aimAt(t, tx, ty) {      // Load_AI_Status ASM 5008-5056
      var sx = tx > t.x ? 1 : (tx < t.x ? -1 : 0), sy = ty > t.y ? 1 : (ty < t.y ? -1 : 0);
      var idx = 3 * (sy + 1) + (sx + 1);
      if (rand(2) === 1) idx += 9;
      t.dir = AI_TABLE[idx]; t.mode = 'A';
    }

    // ------------------------------------------------------------ bullets
    function bulletProp(t) {         // Make_Shot ASM 5640-5659
      if (t.side === 'enemy') return ENEMY_TYPES[t.type] ? ENEMY_TYPES[t.type].bullet : 0;
      return t.stars === 0 ? 0 : (t.stars === 3 ? 3 : 1);
    }
    function makeShot(slot) {        // slot = tank id (main slot)
      if (bul[slot]) return null;
      var t = slots[slot & 7];
      if (!t) return null;
      var d = t.dir;
      var b = { slot: slot, owner: slot & 7, x: t.x + 8 + DX[d] * 8, y: t.y + 8 + DY[d] * 8, dir: d, prop: bulletProp(t), mode: 'fly', hitAge: 0 };
      bul[slot] = b;
      emit('shot', { player: t.side === 'player' ? t.id : -1, owner: t.id, x: b.x, y: b.y, dir: d });
      return b;
    }
    function bulletStatus() {        // AllBulletsStatus_Handle ASM 5520-5606
      for (var s = 9; s >= 0; s--) {
        var b = bul[s];
        if (!b) continue;
        if (b.mode === 'fly') {
          var steps = (b.prop & 1) ? 2 : 1;
          for (var k = 0; k < steps; k++) { b.x += DX[b.dir] * 2; b.y += DY[b.dir] * 2; }
        } else if (++b.hitAge >= HIT_FRAMES) bul[s] = null;
      }
    }
    function playerShots() {         // Make_Player_Shot ASM 5738-5778
      for (var p = nPlayers - 1; p >= 0; p--) {
        var t = pt[p], inp = inputs[p];
        if (!isActive(t) || !inp || !inp.fire) continue;
        if (t.stars >= 2 && bul[p]) {
          if (bul[8 + p]) continue;
          var mv = bul[p]; mv.slot = 8 + p; bul[8 + p] = mv; bul[p] = null;
        }
        makeShot(p);
      }
    }
    function enemyShots() {          // Make_Enemy_Shot ASM 5785-5806
      if (!enemyFire || S.freeze > 0) return;
      for (var id = 7; id >= 2; id--) {
        var t = slots[id];
        if (!isActive(t)) continue;
        if (rand(32) === 0) makeShot(id);
      }
    }

    function impact(b, tx, ty, px, py) {   // BulletToObject_Impact_Handle ASM 6662-6724; returns 1 if a brick quadrant went
      var m = 1;
      if (py & 4) m <<= 2;
      if (px & 4) m <<= 1;
      var oob = tx < 0 || ty < 0 || tx >= NT || ty >= NT;
      var v = oob ? TILE.BORDER : tiles[ty * NT + tx];
      if ((((m | 0xF0) & v) & 0xFF) === 0) return 0;
      var who = b.owner < 2 ? b.owner : -1;
      if ((v & 0xFC) === 0xC8) {                                                  // barn 6666-6681
        if (S.baseAlive && (invulnerableBase || S.clearing)) { b.mode = 'hit'; b.hitAge = 0; }       // debug only: barn acts like steel
        else if (S.baseAlive) {
          S.baseAlive = false; writeBase();
          b.mode = 'hit'; b.hitAge = 0;
          emit('baseHit', { player: who, x: b.x, y: b.y });
        }
        return 0;
      }
      if (v >= TILE.WATER) return 0;                                              // 6684-6686 water, ice, grain, dead barn
      b.mode = 'hit'; b.hitAge = 0;
      if (v === TILE.BORDER) { emit('steel', { player: who, x: b.x, y: b.y, border: true }); return 0; }
      if (b.prop & 2) {                                                           // 3 stars clear the whole 8x8 tile (6693-6700)
        tiles[ty * NT + tx] = 0;
        emit(v === TILE.STEEL ? 'steel' : 'brick', { player: who, x: b.x, y: b.y, destroyed: true });
        return 0;
      }
      if (v === TILE.STEEL) { emit('steel', { player: who, x: b.x, y: b.y }); return 0; }
      tiles[ty * NT + tx] = v & ~m;                                               // Draw_Destroyed_Brick 3753-3757
      emit('brick', { player: who, x: b.x, y: b.y });
      return 1;
    }
    function bulletFly(f) {          // Bullet_Fly_Handle ASM 6553-6645
      for (var s = 9; s >= 0; s--) {
        var b = bul[s];
        if (!b || b.mode !== 'fly') continue;
        if (b.prop === 0 && (((s ^ f) & 1) === 0)) continue;                      // slow bullets: every other frame
        var ax = Math.abs(DX[b.dir]), ay = Math.abs(DY[b.dir]);
        var x = b.x, y = b.y, tx = Math.floor(x / 8), ty = Math.floor(y / 8);
        if (impact(b, tx, ty, x, y)) impact(b, tx, ty, x + 4 * ay, y + 4 * ax);   // A, then B (+4 sideways)
        var cx = x - ay, cy = y - ax, tx2 = Math.floor(cx / 8), ty2 = Math.floor(cy / 8);
        if (impact(b, tx2, ty2, cx, cy)) impact(b, tx2, ty2, cx - 4 * ay, cy - 4 * ax);   // C (-1), then D (-5)
      }
    }
    function bulletVsBullet() {      // ASM 7069-7131
      for (var c = 9; c >= 0; c--) {
        if ((c & 6) !== 0) continue;
        var a = bul[c];
        if (!a || a.mode !== 'fly') continue;
        for (var c2 = 9; c2 >= 0; c2--) {
          if ((c2 & 7) === (c & 7)) continue;
          var o = bul[c2];
          if (!o || o.mode !== 'fly' || !bul[c]) continue;
          if (Math.abs(o.x - a.x) < 6 && Math.abs(o.y - a.y) < 6) { bul[c] = null; bul[c2] = null; break; }
        }
      }
    }

    // ---- bullet vs tank
    function playerDie(t, by) {
      t.state = 'explode'; t.anim = EXPLODE_DISPATCHES; t.moving = false; t.stars = 0;
      pl[t.id].stars = 0;
      emit('playerDie', { player: t.id, by: by, x: t.x, y: t.y });
    }
    function near(b, t) { return Math.abs(b.x - (t.x + 8)) < 10 && Math.abs(b.y - (t.y + 8)) < 10; }   // |d| < $A (6764-6776)

    function dropPowerup() {         // Bonus_Appear_Handle ASM 7012-7041
      var x, y, guard = 0, ok;
      do {
        x = POWERUP_POINTS.x[rand(4)]; y = POWERUP_POINTS.y[rand(4)];
        ok = true;
        for (var i = 0; i < nPlayers; i++) {
          var t = pt[i];
          if (isActive(t) && Math.abs(t.x - x) < 12 && Math.abs(t.y - y) < 12) ok = false;
        }
      } while (!ok && ++guard < 200);
      var idx = POWERUP_BYTES[rand(8)];
      S.powerup = { type: POWERUP_NAMES[idx], id: idx, x: x, y: y };
      emit('powerupSpawn', { type: S.powerup.type, x: x, y: y });
    }
    function addScore(p, pts) {
      pl[p].score += pts;
      addLife();
    }
    function addLife() {             // Add_Life ASM 2897-2927: first 20000 per player, barn must stand
      if (!S.baseAlive) return;
      if (!pl[0].lifeFlag && pl[0].score >= 20000) { pl[0].lifeFlag = true; pl[0].lives++; emit('lifeUp', { player: 0, reason: 'score' }); return; }
      if (nPlayers === 2 && !pl[1].lifeFlag && pl[1].score >= 20000) { pl[1].lifeFlag = true; pl[1].lives++; emit('lifeUp', { player: 1, reason: 'score' }); }
    }
    function enemyHit(t, by) {       // ASM 6860-6912; returns true when the tank died
      if (t.bonus) { dropPowerup(); t.bonus = false; }
      if (t.hp > 1) { t.hp--; emit('armorHit', { player: by, id: t.id, hp: t.hp }); return false; }
      t.hp = 0; t.state = 'explode'; t.anim = EXPLODE_DISPATCHES; t.moving = false;
      var def = ENEMY_TYPES[t.type];
      pl[by].kills[t.type]++;
      emit('kill', { player: by, id: t.id, enemy: t.type, points: def.pts, x: t.x, y: t.y });
      addScore(by, def.pts);
      return true;
    }
    function bulletVsTank() {        // BulletToTank_Impact_Handle ASM 6731-7005
      var X, s, b, t;
      for (X = 1; X >= 0; X--) {                      // enemy bullets (slots 7..2) vs players
        t = pt[X];
        if (!t || !isActive(t)) continue;
        for (s = 7; s >= 2; s--) {
          b = bul[s];
          if (!b || b.mode !== 'fly' || !near(b, t)) continue;
          b.mode = 'hit'; b.hitAge = 0;
          if (t.shield > 0) { bul[s] = null; emit('shield', { player: X }); continue; }
          playerDie(t, s);
          break;
        }
      }
      for (X = 7; X >= 2; X--) {                      // player bullets (9,8,1,0) vs enemies
        t = slots[X];
        if (!isActive(t)) continue;
        var order = [9, 8, 1, 0];
        for (var k = 0; k < 4; k++) {
          s = order[k]; b = bul[s];
          if (!b || b.mode !== 'fly' || !near(b, t)) continue;
          b.mode = 'hit'; b.hitAge = 0;
          if (enemyHit(t, s & 1)) break;
        }
      }
      for (X = 1; X >= 0; X--) {                      // friendly fire
        t = pt[X];
        if (!t || !isActive(t)) continue;
        var order2 = [9, 8, 1, 0];
        for (var k2 = 0; k2 < 4; k2++) {
          s = order2[k2]; b = bul[s];
          if (!b || b.mode !== 'fly' || (((X ^ s) & 1) === 0) || !near(b, t)) continue;
          b.mode = 'hit'; b.hitAge = 0;
          if (t.shield > 0) { bul[s] = null; emit('shield', { player: X }); continue; }
          if (t.stun !== 0) continue;
          t.stun = 0xC8;                               // ASM 6993
          emit('stun', { player: X, by: s & 1 });
          break;
        }
      }
    }

    // ------------------------------------------------------------ pickups
    function applyPowerup(t, id) {
      switch (id) {
        case 0: t.shield = 10; break;                                             // helmet 7221
        case 1: S.freeze = 10; break;                                             // watch 7230
        case 2: if (S.baseAlive) { writeBarn('steel'); S.shovel.t = 20; S.shovel.blink = false; } break;   // 7238-7245
        case 3: if (pl[t.id].stars < 3) { pl[t.id].stars++; t.stars = pl[t.id].stars; } break;   // 7252-7261
        case 4:                                                                    // grenade 7268-7290
          for (var i = 7; i >= 2; i--) {
            var e = slots[i];
            if (!isActive(e)) continue;
            e.state = 'explode'; e.anim = EXPLODE_DISPATCHES; e.fast = false; e.bonus = false; e.moving = false;
            emit('kill', { player: t.id, id: e.id, enemy: e.type, points: 0, grenade: true, x: e.x, y: e.y });
          }
          break;
        case 5: pl[t.id].lives++; emit('lifeUp', { player: t.id, reason: 'pickup' }); break;   // 7297
        default: break;
      }
    }
    function bonusPickup() {         // Bonus_Handle ASM 7138-7207
      var pu = S.powerup;
      if (!pu) return;
      for (var p = nPlayers - 1; p >= 0; p--) {
        var t = pt[p];
        if (!isActive(t)) continue;
        if (Math.abs(t.x - pu.x) >= 12 || Math.abs(t.y - pu.y) >= 12) continue;
        S.powerup = null;
        emit('pickup', { player: p, powerup: pu.type, points: 500, x: pu.x, y: pu.y });
        addScore(p, 500);
        applyPowerup(t, pu.id);
        return;
      }
    }

    // ------------------------------------------------------------ barn shovel timer (HQ_Handle ASM 6032-6055)
    function hqHandle(f) {
      var sh = S.shovel;
      if (sh.t > 0 && (f & 15) === 0) {
        if ((f & 63) === 0) {
          sh.t--;
          if (sh.t === 0) { writeBarn('brick'); sh.blink = false; return; }
        }
        if (sh.t >= 4) { sh.blink = false; return; }
        sh.blink = true;
        writeBarn((f & 0x10) === 0 ? 'brick' : 'steel');
      }
    }
    function shieldTimers(f) {       // Invisible_Timer_Handle ASM 5995-6026
      if ((f & 63) !== 0) return;
      for (var i = 0; i < nPlayers; i++) if (pt[i].shield > 0) pt[i].shield--;
    }

    // ------------------------------------------------------------ spawn (Respawn_Handle ASM 4573-4604, Make_Respawn 6185-6235)
    function respawnHandle() {
      if (respawnTimer > 0) { respawnTimer--; return; }
      if (reserve === 0 || !autoSpawn) return;
      for (var s = slotCap; s >= 2; s--) if (!slots[s]) { spawnEnemy(s); return; }
    }
    function spawnEnemy(s) {
      respawnTimer = spawnDelay;
      placeIdx++; if (placeIdx === 3) placeIdx = 0;
      var t = newTank(s);
      t.x = ENEMY_SPAWN_X[placeIdx]; t.y = 0; t.dir = 2; t.state = 'spawn'; t.anim = SPAWN_DISPATCHES;
      t.spawnIndex = spawnCount++;
      if (reserve === 17 || reserve === 10 || reserve === 3) { t.bonus = true; S.powerup = null; }
      clearBlock(t.x, t.y);
      reserve--;
      slots[s] = t;
    }

    // ------------------------------------------------------------ level end (LevelEnd_Check ASM 1360-1388)
    function levelEnd() {
      if (!S.baseAlive) { S.phase = 'lost'; S.lostReason = 'base'; return; }
      var any = false, i, livesLeft = 0;
      for (i = 2; i < 8; i++) if (slots[i]) any = true;
      if (reserve === 0 && !any) {
        if (!S.clearing) { S.clearing = true; emit('stageClear', {}); }
        if (clearT > 0) { clearT--; return; }                                    // the ROM plays on for 128 frames
        S.phase = 'won'; return;
      }
      for (i = 0; i < nPlayers; i++) livesLeft += pl[i].lives;
      if (livesLeft === 0) { S.phase = 'lost'; S.lostReason = 'lives'; }
    }

    // ------------------------------------------------------------ public snapshot
    function refresh() {
      var tanks = [], i, t, a = 0;
      for (i = 0; i < 8; i++) {
        t = slots[i];
        if (isFree(t)) continue;
        tanks.push(t);
        if (i >= 2) a++;
      }
      S.tanks = tanks;
      var bullets = [];
      for (i = 0; i < 10; i++) {
        var b = bul[i];
        if (!b) continue;
        bullets.push({ owner: b.owner, slot: b.slot, x: b.x, y: b.y, dir: b.dir, fast: (b.prop & 1) !== 0, steel: (b.prop & 2) !== 0, state: b.mode });
      }
      S.bullets = bullets;
      S.enemiesLeft = reserve; S.enemiesAlive = a; S.enemiesRemaining = reserve + a;
    }

    function step(inp) {
      S.events = []; S.eventKinds = [];
      if (S.phase !== 'play' && !(tail && S.phase === 'lost')) { S.frame++; return; }
      inputs = S.phase === 'play' ? inp || [] : [];
      var f = S.frame;
      buildOcc();
      iceDetect();
      iceMove(f);
      motion(f);
      bulletStatus();
      hqHandle(f);
      shieldTimers(f);
      playerShots();
      enemyShots();
      respawnHandle();
      bulletFly(f);
      bulletVsBullet();
      bulletVsTank();
      bonusPickup();
      if (S.phase === 'play') levelEnd();
      refresh();
      S.frame = f + 1;
    }

    function results() {
      var out = [];
      for (var i = 0; i < nPlayers; i++) out.push({ player: i, score: pl[i].score, kills: { basic: pl[i].kills.basic, fast: pl[i].kills.fast, power: pl[i].kills.power, armor: pl[i].kills.armor } });
      return out;
    }

    // ------------------------------------------------------------ debug hooks
    var dbg = {
      tank: function (id) { return slots[id]; },
      setPlayer: function (i, o) {
        var t = pt[i], p = pl[i];
        if (!t) return;
        if (o.x !== undefined) t.x = o.x;
        if (o.y !== undefined) t.y = o.y;
        if (o.dir !== undefined) t.dir = o.dir;
        if (o.stars !== undefined) { p.stars = o.stars; t.stars = o.stars; }
        if (o.shield !== undefined) t.shield = o.shield;
        if (o.stun !== undefined) t.stun = o.stun;
        if (o.lives !== undefined) p.lives = o.lives;
        if (o.score !== undefined) p.score = o.score;
        refresh();
      },
      addEnemy: function (o) {
        var id = o.id, s;
        if (id === undefined) { for (s = 2; s < 8; s++) if (!slots[s]) { id = s; break; } }
        if (id === undefined) throw new Error('no free enemy slot');
        var type = o.type || 'basic', def = ENEMY_TYPES[type];
        var t = newTank(id);
        t.type = type; t.hp = o.hp !== undefined ? o.hp : def.hp; t.fast = def.fast; t.bonus = !!o.bonus;
        t.x = o.x | 0; t.y = o.y | 0; t.dir = o.dir === undefined ? 2 : o.dir; t.state = 'alive'; t.mode = 'A';
        slots[id] = t; refresh();
        return t;
      },
      shoot: function (id) { var b = makeShot(id); refresh(); return b; },
      hitEnemy: function (id, player) { var t = slots[id]; if (t) enemyHit(t, player | 0); refresh(); },
      explodeEnemy: function (id) {
        var t = slots[id];
        if (t && t.state !== 'explode') { t.state = 'explode'; t.anim = EXPLODE_DISPATCHES; t.moving = false; }
        refresh();
      },
      clearEnemies: function () { for (var i = 2; i < 8; i++) { slots[i] = null; bul[i] = null; } refresh(); },
      setTile: function (tx, ty, v) { tiles[ty * NT + tx] = v; },
      getTile: function (tx, ty) { return tileAt(tx, ty); },
      setFrame: function (n) { S.frame = n | 0; },
      placePowerup: function (type, x, y) {
        var idx = POWERUP_NAMES.indexOf(type);
        S.powerup = { type: type, id: idx, x: x, y: y };
      },
    };

    function carry() {               // what each player takes to the next stage (a tank still exploding is already lost)
      return pl.map(function (p, i) {
        var dying = pt[i].state === 'explode';
        return { lives: Math.max(0, p.lives - (dying ? 1 : 0)), score: p.score, stars: dying ? 0 : p.stars, lifeFlag: !!p.lifeFlag };
      });
    }

    refresh();
    return { state: S, step: step, results: results, carry: carry, _debug: dbg, roster: queue.slice() };
  }

  // ---------------------------------------------------------------- campaign
  // Stages one after another in one run. status: 'play' | 'clear' (this stage won, call advance()) | 'won' (last stage
  // cleared) | 'lost'. results() = whole run; summary() = the current stage only. opts.engine = extra create() options.
  function campaign(opts) {
    opts = opts || {};
    var first = Math.max(1, Math.min(STAGES.length, (opts.stage | 0) || 1)), last = STAGES.length;
    var seed = opts.seed === undefined ? 1 : (opts.seed >>> 0);
    var stage = first, carried = null, cleared = 0, past = null, game;
    function make() {
      var o = {}, k;
      for (k in opts.engine || {}) o[k] = opts.engine[k];
      o.seed = (seed + Math.imul(stage - first, 0x9E3779B1)) >>> 0;
      o.players = opts.players; o.roster = opts.roster || 'campaign'; o.stage = stage; o.mow = !!opts.mow; o.carry = carried; o.tail = opts.tail | 0;
      return create(o);
    }
    function status() {
      var p = game.state.phase;
      if (p !== 'won') return p;                                                 // 'play' or 'lost'
      if (!game.carry().some(function (c) { return c.lives > 0; })) return 'lost';   // the last tank went with the last enemy
      return stage < last ? 'clear' : 'won';
    }
    function sumKills(a, b) { return { basic: a.basic + b.basic, fast: a.fast + b.fast, power: a.power + b.power, armor: a.armor + b.armor }; }
    function bonus(i) {              // 2P: 1000 points to whoever wrecked more machines on a cleared stage
      var r = game.results(); if (r.length < 2 || game.state.phase !== 'won') return 0;
      var n = r.map(function (q) { return q.kills.basic + q.kills.fast + q.kills.power + q.kills.armor; });
      return n[i] > n[1 - i] ? 1000 : 0;
    }
    function results() {
      return game.results().map(function (r, i) {
        return { player: r.player, score: r.score + bonus(i), kills: past ? sumKills(past[i], r.kills) : r.kills };
      });
    }
    function summary() {
      return game.results().map(function (r, i) {
        return { player: i, kills: r.kills, mown: game.state.players[i].mown, bonus: bonus(i), score: r.score + bonus(i), stageScore: r.score + bonus(i) - (carried ? carried[i].score : 0) };
      });
    }
    function advance() {
      if (status() !== 'clear') return false;
      past = results().map(function (r) { return r.kills; });
      carried = game.carry().map(function (c, i) { c.score += bonus(i); return c; }); cleared++; stage++;
      game = make();
      return true;
    }
    game = make();
    return {
      get game() { return game; }, get stage() { return stage; }, get status() { return status(); },
      get cleared() { return cleared + (status() === 'won' ? 1 : 0); },
      first: first, last: last,
      step: function (inp) { game.step(inp); }, advance: advance, results: results, summary: summary,
    };
  }

  return {
    create: create, campaign: campaign, DIR: DIR, TILE: TILE, QUADRANT: Q, ARENA: ARENA, STAGES: STAGES,
    ROSTERS: ROSTERS, STAGE_ROSTERS: STAGE_ROSTERS, MOW_POINTS: MOW_POINTS,
    POWERUP_TABLE: POWERUP_TABLE, POWERUP_POINTS: POWERUP_POINTS, ENEMY_TYPES: ENEMY_TYPES,
    brickMask: brickMask, hasQuadrant: hasQuadrant, FIELD: FIELD,
  };
});
