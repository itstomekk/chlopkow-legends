'use strict';
// Pure (DOM-free) helpers of the Pocket Tanks UI: Polish weapon data, icons, scoring labels, pointer projection,
// wind options and settings sanitising. Rules themselves stay in tanks-engine.js (tanks_engine_test.cjs).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const docs = path.join(__dirname, '../docs');
const uiSource = fs.readFileSync(path.join(docs, 'js/tanks-ui.js'), 'utf8');
const cssSource = fs.readFileSync(path.join(docs, 'tanks.css'), 'utf8');

function load() {
  const window = {};
  const sandbox = { window, performance: { now: () => 0 }, Math, Number, String, Object, Array, JSON, Set, Map, Uint8Array, Date };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(docs, 'js/tanks-engine.js'), 'utf8'), sandbox);
  vm.runInContext(uiSource, sandbox);
  return { E: window.ARK_TANKS_ENGINE, U: window.ARK_TANKS_UI && window.ARK_TANKS_UI.helpers };
}
const { E, U } = load();
const same = (a, b, m) => assert.equal(JSON.stringify(a), JSON.stringify(b), m); // objects come from a vm realm

test('helpers are exported without touching the DOM', () => {
  assert.ok(U, 'ARK_TANKS_UI.helpers');
  assert.equal(E.WEAPONS.length, 28);
});

test('this game uses a readable system font on DOM and canvas, never the pixel font', () => {
  assert.match(U.FONT_STACK, /Segoe UI/);
  assert.match(U.FONT_STACK, /Arial/);
  assert.doesNotMatch(U.FONT_STACK, /Pixelify/i);
  assert.doesNotMatch(uiSource, /Pixelify/i, 'no pixel font anywhere in the UI module (canvas text included)');
  assert.doesNotMatch(cssSource, /Pixelify/i, 'no pixel font in tanks.css');
  assert.match(cssSource, /Segoe UI/);
});

test('all 28 weapons have Polish name and description while English engine metadata survives', () => {
  const sameAsEnglishOk = new Set(['laser', 'napalm', 'bazooka']);
  const names = new Set();
  for (const w of E.WEAPONS) {
    assert.ok(w.name && w.original && w.description, 'engine EN metadata kept: ' + w.id);
    const info = U.weaponInfo(w.id);
    assert.ok(info.name && info.desc && info.short, 'info for ' + w.id);
    assert.ok(info.desc.length > 40, 'Polish description is a real sentence: ' + w.id);
    assert.notEqual(info.desc, w.description, 'description translated: ' + w.id);
    if (!sameAsEnglishOk.has(w.id)) assert.notEqual(info.name, w.name, 'name translated: ' + w.id);
    assert.ok(!names.has(info.name), 'unique Polish name: ' + info.name);
    names.add(info.name);
    assert.equal(U.weaponInfo(w.id, false).name, w.name, 'English fallback keeps the engine name: ' + w.id);
  }
});

test('every weapon has its own illustrated SVG icon (no emoji stand-ins, no shared drawing)', () => {
  const shapes = new Set();
  for (const w of E.WEAPONS) {
    const svg = U.iconSVG(w.id, 48);
    assert.match(svg, /^<svg[^>]+viewBox/, w.id);
    assert.ok(/^[\x20-\x7e\n]*$/.test(svg), 'pure ASCII markup, no emoji: ' + w.id);
    const parts = (svg.match(/<(path|circle|rect|polygon|ellipse|line|polyline)\b/g) || []).length;
    assert.ok(parts >= 4, `icon has real drawing (${parts} shapes): ${w.id}`);
    const sig = svg.replace(/#[0-9a-fA-F]{3,8}/g, '#').replace(/width="\d+" height="\d+"/, '');
    assert.ok(!shapes.has(sig), 'distinct geometry: ' + w.id);
    shapes.add(sig);
  }
  assert.equal(shapes.size, 28);
  assert.equal(U.iconSVG('nope', 20).includes('<svg'), true, 'unknown id degrades to a generic icon');
});

test('score labels explain what points mean and do not mislead for tools', () => {
  const lab = (id) => U.weaponInfo(id).score;
  assert.equal(lab('single_shot').kind, 'direct');
  assert.match(lab('single_shot').main, /60/);
  assert.equal(lab('bazooka').kind, 'direct');
  assert.match(lab('bazooka').main, /150/);
  for (const [id, n, pts] of [['shot3', 3, 20], ['shot5', 5, 20], ['buckshot', 14, 5], ['carpet_bomb', 7, 10], ['fission_bomb', 3, 20], ['jackhammer', 5, 10], ['chain_reaction', 15, 12], ['meteor_shower', 10, 8]]) {
    assert.equal(lab(id).kind, 'each', id);
    assert.ok(lab(id).main.includes(n + ' × ' + pts), `${id}: "${lab(id).main}" shows count × points`);
    assert.ok(lab(id).sub.includes(String(n * pts)), `${id}: sub states the full total ${n * pts}`);
  }
  assert.equal(lab('napalm').kind, 'burn');
  assert.doesNotMatch(lab('napalm').main, /BEZ PUNKT|^0/i, 'napalm does score by burning');
  for (const id of ['dirtball', 'mountain_mover', 'magic_wall', 'earth_mover', 'mud_pie', 'jump_jets']) {
    assert.equal(lab(id).kind, 'tool', id);
    assert.doesNotMatch(lab(id).main, /^\d+ PKT/, 'a tool is not advertised as a point value: ' + id);
    assert.ok(lab(id).sub.length > 5);
  }
  assert.equal(lab('tracer').kind, 'tool');
  // consistent with the engine: no weapon claims points the engine does not award
  for (const w of E.WEAPONS) if (w.points === 0 && w.id !== 'napalm') assert.equal(lab(w.id).kind, 'tool', w.id);
  for (const w of E.WEAPONS) if (w.points > 0) assert.ok(lab(w.id).main.includes(String(w.points)), w.id);
});

test('pointer aiming: logical projection incl. letterbox and classic angle convention', () => {
  const wide = U.fitView(1600, 500, E.W, E.H);
  assert.ok(Math.abs(wide.s - 1.25) < 1e-9);
  assert.ok(Math.abs(wide.ox - 200) < 1e-9 && Math.abs(wide.oy - 0) < 1e-9, 'wide arena: side bands, battlefield bottom-aligned');
  const tall = U.fitView(390, 600, E.W, E.H);
  assert.ok(Math.abs(tall.s - 390 / 960) < 1e-9 && Math.abs(tall.ox) < 1e-9);
  assert.ok(Math.abs(tall.oy - (600 - 400 * tall.s)) < 1e-9, 'portrait: sky above, ground flush with the bottom');
  for (const v of [wide, tall]) {
    const p = U.pointToLogical(v, v.ox + 123 * v.s, v.oy + 77 * v.s);
    assert.ok(Math.abs(p.x - 123) < 1e-9 && Math.abs(p.y - 77) < 1e-9);
  }
  const pivot = { x: 100, y: 100 };
  const R = U.AIM_RADIUS;
  assert.ok(R > 100 && R < 500);
  same(U.aimFromPoint(pivot, { x: 100 + R / 2, y: 100 }), { angle: 0, power: 50 });
  same(U.aimFromPoint(pivot, { x: 100, y: 100 - R }), { angle: 90, power: 100 });
  same(U.aimFromPoint(pivot, { x: 100 - R * 3, y: 100 }), { angle: 180, power: 100 }, 'power is capped at 100');
  same(U.aimFromPoint(pivot, { x: 100, y: 100 + R / 4 }), { angle: 270, power: 25 });
  const diag = U.aimFromPoint(pivot, { x: 100 + R / 2, y: 100 - R / 2 });
  assert.equal(diag.angle, 45);
  assert.equal(U.aimFromPoint(pivot, { x: 102, y: 101 }), null, 'a click on the pivot itself is not an aim');
  // the engine accepts exactly what the pointer produces
  const m = E.createMatch({ seed: 4, practice: true });
  const a = U.aimFromPoint({ x: m.tanks[0].x, y: m.tanks[0].y + E.TANK.pivotDY }, { x: m.tanks[0].x + 90, y: m.tanks[0].y + E.TANK.pivotDY - 90 });
  assert.ok(m.aim(a.angle, a.power));
  assert.equal(m.tanks[0].angle, 45);
});

test('wind options use honest units and never exceed the engine range', () => {
  assert.equal(U.WIND_MAX, 20);
  assert.ok(U.WIND_LEVELS.some((l) => l.key === 'off' && l.value === 0));
  assert.ok(U.WIND_LEVELS.length >= 4);
  for (const l of U.WIND_LEVELS) {
    assert.ok(l.value >= 0 && l.value <= 20, l.key);
    for (const dir of ['left', 'right', 'random']) for (const r of [0, 0.3, 0.99]) {
      const v = U.windValue(l.key, dir, r);
      assert.ok(Math.abs(v) <= 20 && Number.isInteger(v));
      assert.ok(!Object.is(v, -0), 'no negative zero');
      if (l.key === 'off') assert.equal(v, 0);
      else {
        assert.equal(Math.abs(v), l.value);
        if (dir === 'left') assert.ok(v < 0);
        if (dir === 'right') assert.ok(v > 0);
      }
      assert.equal(E.createMatch({ seed: 1, wind: v }).wind, v, 'engine uses exactly the offered wind');
    }
  }
  assert.ok(U.WIND_LEVELS.some((l) => l.key !== 'off' && l.value < 20), 'there is a gentle option');
  assert.notEqual(U.DEFAULT_SETTINGS.windLevel, undefined);
  assert.notEqual(U.DEFAULT_SETTINGS.windLevel, 'off', 'wind is visible by default');
});

test('saved options are sanitised: legacy ±50 wind and garbage cannot leak through', () => {
  const s = U.sanitizeSettings({ wind: 50, windLevel: 'hurricane', windDir: 'up', mode: 'zzz', terrain: 'lava', level: 99, name1: '<b>x</b>'.repeat(10) });
  assert.equal(s.windLevel, U.DEFAULT_SETTINGS.windLevel);
  assert.equal(s.windDir, U.DEFAULT_SETTINGS.windDir);
  assert.equal(s.mode, 'cpu');
  assert.equal(s.terrain, 'mountain');
  assert.equal(s.level, 10);
  assert.ok(s.name1.length <= 18 && !/[<>]/.test(s.name1));
  assert.equal('wind' in s, false, 'legacy numeric wind is dropped');
  same(U.sanitizeSettings(null), U.sanitizeSettings({}));
  const ok = U.sanitizeSettings({ windLevel: 'high', windDir: 'left', mode: 'practice', terrain: 'flat', level: 3 });
  assert.equal(ok.windLevel, 'high'); assert.equal(ok.windDir, 'left'); assert.equal(ok.mode, 'practice'); assert.equal(ok.level, 3);
});

test('CPU and random draft only ever pick cards that are still on the table', () => {
  const m = E.createMatch({ seed: 9 });
  for (let n = 0; n < 20; n++) {
    const free = m.poolTaken.filter((t) => !t).length;
    assert.equal(free, 20 - n);
    const i = U.pickFreeIndex(m, (k) => k - 1);       // worst-case rng: always the last free card
    assert.equal(m.poolTaken[i], false, 'untaken at step ' + n);
    const j = U.pickFreeIndex(m, () => 0);
    assert.equal(m.poolTaken[j], false);
    assert.ok(m.choose(i));
  }
  assert.equal(m.phase, 'aim');
  assert.equal(U.pickFreeIndex(m, () => 0), -1, 'nothing left to pick');
});

test('tank artwork matches the engine geometry: barrel starts at the pivot and ends at the muzzle', () => {
  assert.equal(U.tankGeometry.pivotDY, E.TANK.pivotDY);
  assert.equal(U.tankGeometry.muzzle, E.TANK.muzzle);
  assert.ok(U.tankGeometry.halfW <= E.TANK.halfW + 1, 'sprite stays within the engine body width');
  assert.ok(U.tankGeometry.top >= -E.TANK.hitR && U.tankGeometry.bottom <= E.TANK.halfH, 'sprite stays inside hit circle height and the resting row');
});

test('pixel tractor map is a clean 21-wide rectangle that fits the engine body', () => {
  const rows = U.tankGeometry.rows;
  assert.equal(rows.length, U.tankGeometry.bottom - U.tankGeometry.top + 1);
  for (const r of rows) assert.equal(r.length, 21, r);
  const used = new Set(rows.join('').replace(/\./g, ''));
  for (const ch of used) assert.ok('kmnwgyabc'.includes(ch), 'known palette key ' + ch);
  assert.ok(rows.join('').includes('w') && rows.join('').includes('g'), 'treads and cab glass drawn');
});
