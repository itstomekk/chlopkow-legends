/* Optional winter pilot: normal URLs make no requests or hooks. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const plugin = path.join(__dirname, '../docs/js/winter-zone.js');

test('winter loads only for the explicit winter=1 query', () => {
  assert.ok(fs.existsSync(plugin), 'winter plugin must exist');
  for (const search of ['', '?winter=0', '?winter=false', '?winter=01']) {
    const window = {};
    vm.runInNewContext(fs.readFileSync(plugin, 'utf8'), { window, location: { search }, URLSearchParams });
    assert.equal(window.ARK_WINTER, undefined);
    assert.equal(window.__winterZone, undefined);
  }
});

function pilot(metadata, loadFailure) {
  const map = { w: 20, h: 20, bbox: [1, 2, 3, 4], scale: 2 };
  const meta = metadata || { map, assets: { ground: 'img/map_ground_winter.png', objects: 'img/map_objects_winter.png', mask: 'img/winter_zone_mask.png' } };
  const listeners = {};
  const window = { addEventListener: (name, fn) => { listeners[name] = fn; } };
  const data = new Uint8ClampedArray([255,255,255,255, 128,128,128,255, 0,0,0,255, 255,255,255,255]);
  const sandbox = { window, location: { search: '?winter=1' }, URLSearchParams,
    document: { createElement: () => ({ getContext: () => ({ drawImage() {}, getImageData: () => ({ data }) }) }) },
    fetch: async () => ({ ok: true, json: async () => meta }), console,
  };
  vm.runInNewContext(fs.readFileSync(plugin, 'utf8'), sandbox);
  const load = async src => {
    if (loadFailure && src.includes(loadFailure)) throw new Error('missing asset');
    return { width: src.includes('mask') ? 2 : 20, height: src.includes('mask') ? 2 : 20, src };
  };
  return { api: window.ARK_WINTER, map, load, listeners, window, document: sandbox.document };
}

test('winter loads atomically and samples matching mask without wrapping map edges', async () => {
  const p = pilot();
  assert.equal(typeof p.api.loadMap, 'function', 'asset loader contract');
  const art = await p.api.loadMap(p.load, p.map);
  assert.equal(p.api.active, true);
  assert.equal(art.ground.src, 'img/map_ground_winter.png');
  assert.equal(p.api.intensityAt(2, 2), 1);
  assert.ok(Math.abs(p.api.intensityAt(12, 2) - 128 / 255) < 0.001);
  assert.equal(p.api.intensityAt(2, 12), 0);
  for (const [x, y] of [[-1, 0], [20, 2], [2, 20], [NaN, 0]]) assert.equal(p.api.intensityAt(x, y), 0);
});

test('missing winter art falls back atomically, with no half-winter particles or sound', async () => {
  const p = pilot(null, 'objects');
  assert.equal(typeof p.api.loadMap, 'function');
  assert.equal(await p.api.loadMap(p.load, p.map), null);
  assert.equal(p.api.active, false);
  assert.equal(p.api.intensityAt(2, 2), 0);
  assert.match(p.api.error, /missing asset/);
});

test('stale geometry rejects the optional winter pack', async () => {
  const p = pilot({ map: { w: 21, h: 20, bbox: [1,2,3,4], scale: 2 }, assets: {} });
  assert.equal(typeof p.api.loadMap, 'function');
  assert.equal(await p.api.loadMap(p.load, p.map), null);
  assert.equal(p.api.active, false);
});

test('winter effects suppress interiors/title and record only real ground movement in snow', async () => {
  const p = pilot();
  await p.api.loadMap(p.load, p.map);
  const A = p.window.ARK = { HOOKS: { world: [], update: [], hud: [] }, P: { x: 2, y: 2, moving: true, air: false, dir: 'right' }, room: null, scene: 'play', time: 0, talk: null };
  assert.equal(typeof p.listeners['ark-ready'], 'function', 'winter effect integration');
  p.listeners['ark-ready']();
  assert.equal(A.HOOKS.world.length, 1);
  assert.equal(A.HOOKS.update.length, 1);
  const step = () => { A.time += .1; A.HOOKS.update[0](.1); };
  step();
  assert.equal(p.api.currentIntensity(), 1);
  A.P.x = 8; step(); A.P.x = 9; step();
  assert.ok(p.api.footprints().length > 0, 'snow keeps footmarks');
  const before = p.api.footprints().length;
  p.document.hidden = true;
  p.listeners.visibilitychange();
  assert.equal(p.api.effects.windGain, 0, 'hidden document silences winter immediately');
  p.document.hidden = false;
  p.listeners.visibilitychange();
  assert.ok(p.api.effects.windGain > 0);
  A.P.air = true; A.P.x = 1; step();
  assert.equal(p.api.footprints().length, before, 'no midair footmarks');
  A.room = { kind: 'church' }; step();
  assert.equal(p.api.currentIntensity(), 0);
  A.room = null; A.scene = 'title'; step();
  assert.equal(p.api.currentIntensity(), 0);
});
