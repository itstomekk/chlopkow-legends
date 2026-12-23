/* ZADYMA and KRETOWISKO — the two board descriptors (flag, lobby, controls). Everything heavy (rules, maps, art, sound, drawing) loads
   the first time one of the lobbies opens, through one cached promise with a visible failure path. Plan: plans/2026-12-22-arena-soldat-liero.md.
     ZADYMA      a fast side-view shoot-out with a backpack jet on rooftops of the village (in the spirit of Soldat)
     KRETOWISKO  a digging duel under the village: soft ground, a rope, silly weapons (in the spirit of Liero)
   Own code and art; the movement constants come from the MIT-licensed OpenSoldat sources (see arena-core.js). */
'use strict';
(() => {
  const BASE = (document.currentScript && document.currentScript.src) ? new URL('.', document.currentScript.src).href : 'js/boards/', IMG = new URL('../../img/arena/', BASE).href;
  const G = window.__arena = window.__arena || {}; let status = 'idle', loading = null;
  const script = f => new Promise((ok, fail) => { const el = document.createElement('script'); el.src = BASE + f; el.async = false; el.onload = ok; el.onerror = () => { el.remove(); fail(new Error('load failed: ' + f)); }; document.head.appendChild(el); });
  const image = f => new Promise((ok, fail) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => fail(new Error('load failed: ' + f)); i.src = IMG + f; });
  function load() {
    if (status === 'ok') return Promise.resolve(); if (loading) return loading; status = 'loading';
    loading = Promise.all([['arena-core.js', 'arena-maps.js', 'arena-sound.js', 'arena-game.js'].reduce((p, f) => p.then(() => script(f)), Promise.resolve()), image('scenery.webp'), image('weapons.webp'), image('sky.webp'), image('sky2.webp'), fetch(IMG + 'arena.json').then(r => { if (!r.ok) throw new Error('arena.json ' + r.status); return r.json(); })])
      .then(([, scenery, weapons, sky, sky2, meta]) => { const c = document.createElement('canvas'); c.width = c.height = 1; const x = c.getContext('2d'); x.drawImage(sky, 0, 0, sky.width, 4, 0, 0, 1, 1); const p = x.getImageData(0, 0, 1, 1).data; x.drawImage(sky2, 0, sky2.height - 6, sky2.width, 6, 0, 0, 1, 1); const q = x.getImageData(0, 0, 1, 1).data; G.art = { scenery, weapons, sky, sky2, meta, top: `rgb(${p[0]},${p[1]},${p[2]})`, low: `rgb(${q[0]},${q[1]},${q[2]})` }; if (!G.create) throw new Error('arena-game.js did not register'); status = 'ok'; })
      .catch(e => { status = 'error'; loading = null; G.error = String(e); throw e; });
    return loading;
  }
  Object.assign(G, { load }); Object.defineProperty(G, 'status', { get: () => status, configurable: true });
  // the flag stands on open ground near a landmark: the first free spot on a widening ring around the anchor
  function near(A, key, dx, dy) {
    const m = A.MAP, a = key === 'pitch' ? m.football_pitch : (m.pois || []).find(p => p.key === key); if (!a) return null;
    const x0 = (a.cx || a.x || (a.x0 + a.x1) / 2) + dx, y0 = (a.cy || a.y || (a.y0 + a.y1) / 2) + dy, g = window.__game, free = g && g.isSpawnReachable ? (x, y) => g.isSpawnReachable(x, y) : null; if (typeof free !== 'function') return { x: Math.round(x0), y: Math.round(y0) };
    for (let r = 0; r <= 240; r += 24) for (let k = 0; k < 12; k++) { const x = Math.round(x0 + Math.cos(k * Math.PI / 6) * r), y = Math.round(y0 + Math.sin(k * Math.PI / 6) * r); if (free(x, y)) return { x, y }; } return null;
  }
  const time = { key: 'time', label: PL => (PL ? 'czas' : 'time'), default: '5', values: PL => [['3', '3 min'], ['5', '5 min'], ['10', '10 min']] };
  const skill = { key: 'skill', label: PL => (PL ? 'komputer' : 'computer'), default: 'normal', values: PL => (PL ? [['easy', 'łatwy'], ['normal', 'normalny'], ['hard', 'trudny']] : [['easy', 'easy'], ['normal', 'normal'], ['hard', 'hard']]) };
  const common = { host: null, global: false, records: false, pointer: true, load, status: () => status, score: { unit: 'points', lower: false, medals: [1, 2, 3], cpuDefault: 0, format: v => String(Math.round(v)) } };
  const pads = [{ ctrl: 'kb1' }, { ctrl: 'kb2' }, { ctrl: 'pad1' }, { ctrl: 'pad2' }], touchFirst = () => !!(window.matchMedia && matchMedia('(pointer: coarse)').matches);

  window.ARK_BOARD_REGISTER({
    ...common, id: 'zadyma', title: PL => (PL ? 'ZADYMA' : 'VILLAGE SHOOT-OUT'), logName: PL => (PL ? 'Zadyma' : 'Village shoot-out'), flagLabel: 'ZADYMA', flagColors: ['#e2552b', '#20242c'],
    sub: PL => (PL ? 'Szybka strzelanina na dachach Chłopkowa. Na plecach masz opryskiwacz, który działa jak plecak odrzutowy. Zdejmuj rywali z kartoflanki i dubeltówki albo kradnij im koguta.' : 'A fast shoot-out on the rooftops of Chłopków. The sprayer on your back works as a jet pack. Knock rivals out with a potato rifle or steal their rooster.'),
    cpuNote: PL => (PL ? 'Mleko leczy, jajka dają słoiki, bimber podwaja siłę. W drużynach P1 i P3 grają na czerwono, P2 i P4 na niebiesko.' : 'Milk heals, eggs give jars, moonshine doubles your power. In teams P1 and P3 are red, P2 and P4 blue.'),
    actions: ['left', 'right', 'up', 'down', 'fire', 'jet', 'nade', 'swap'], schemeName: { kb1: PL => (PL ? 'WASD + MYSZ' : 'WASD + MOUSE'), kb2: PL => (PL ? 'STRZAŁKI + I J K L' : 'ARROWS + I J K L') },
    keys: { kb1: { left: 'KeyA', right: 'KeyD', up: 'KeyW', down: 'KeyS', fire: 'KeyF', jet: 'Space', nade: 'KeyE', swap: 'KeyQ' }, kb2: { left: 'ArrowLeft', right: 'ArrowRight', up: 'ArrowUp', down: 'ArrowDown', fire: 'KeyK', jet: 'KeyL', nade: 'KeyJ', swap: 'KeyI' } },
    get slotDefaults() { return pads.map((p, i) => (i === 0 && touchFirst() ? { ctrl: 'touch' } : p)); },
    slotOption: { key: 'arm', label: PL => (PL ? 'broń' : 'weapon'), defaults: ['kartoflanka', 'random', 'random', 'random'], values: PL => [['random', PL ? 'losowa' : 'random'], ['gwozdziarka', PL ? 'gwoździarka' : 'nail gun'], ['kartoflanka', PL ? 'kartoflanka' : 'potato rifle'], ['dubeltowka', PL ? 'dubeltówka' : 'shotgun'], ['wiatrowka', PL ? 'wiatrówka' : 'air rifle'], ['bimbromiot', PL ? 'bimbromiot' : 'moonshine launcher'], ['sztucer', PL ? 'sztucer' : 'big-game rifle'], ['siewnik', PL ? 'siewnik' : 'seed drill'], ['sieczkarnia', PL ? 'sieczkarnia' : 'chaff cutter']], shared: true },
    options: [
      { key: 'rules', label: PL => (PL ? 'zasady' : 'rules'), default: 'dm', values: PL => (PL ? [['dm', 'każdy na każdego'], ['team', 'drużyny'], ['ctf', 'ukradnij koguta']] : [['dm', 'free for all'], ['team', 'teams'], ['ctf', 'steal the rooster']]) },
      { key: 'map', label: PL => (PL ? 'miejsce' : 'place'), default: 'kosciol', values: PL => (PL ? [['kosciol', 'kościół i cmentarz'], ['sklep', 'sklep i Melioranka'], ['stodola', 'stodoły i silosy'], ['random', 'losowe']] : [['kosciol', 'church and cemetery'], ['sklep', 'shop and the ditch'], ['stodola', 'barns and silos'], ['random', 'random']]) },
      { key: 'bots', label: PL => (PL ? 'dodatkowe komputery' : 'extra computers'), default: '2', values: () => [['0', '0'], ['2', '2'], ['4', '4']] }, skill, time,
    ],
    venue: A => near(A, 'cemetery', -150, 40), create: api => G.create(api, 'zadyma', api.opts || {}),
  });
  window.ARK_BOARD_REGISTER({
    ...common, id: 'kretowisko', title: PL => (PL ? 'KRETOWISKO' : 'MOLEHILL'), logName: PL => (PL ? 'Kretowisko' : 'Molehill'), flagLabel: 'KRETOWISKO', flagColors: ['#8a5a2e', '#f0d9a0'],
    sub: PL => (PL ? 'Pojedynek pod ziemią. Idziesz w ścianę, to kopiesz tam, gdzie celujesz. Bujasz się na linie, a na przeciwnika puszczasz kurę z zapalnikiem albo dzika.' : 'A duel under the ground. Walk into a wall and you dig where you aim. Swing on a rope and send a time-bomb hen or a wild boar at your rival.'),
    cpuNote: PL => (PL ? 'Dwoje graczy ma podzielony ekran. Mleko leczy, skrzynka daje inną broń.' : 'Two players get a split screen. Milk heals, a crate gives another weapon.'),
    actions: ['left', 'right', 'up', 'down', 'fire', 'jump', 'rope', 'swap'], schemeName: { kb1: PL => (PL ? 'WASD + MYSZ' : 'WASD + MOUSE'), kb2: PL => (PL ? 'STRZAŁKI + I J K L' : 'ARROWS + I J K L') },
    keys: { kb1: { left: 'KeyA', right: 'KeyD', jump: 'KeyW', fire: 'KeyF', rope: 'Space', swap: 'KeyQ' }, kb2: { left: 'ArrowLeft', right: 'ArrowRight', up: 'ArrowUp', down: 'ArrowDown', fire: 'KeyK', jump: 'KeyL', rope: 'KeyJ', swap: 'KeyI' } },
    get slotDefaults() { return pads.map((p, i) => ({ ...p, ...(i === 0 && touchFirst() ? { ctrl: 'touch' } : {}), ...(i > 1 ? { type: i === 2 ? 'cpu' : 'off' } : {}) })); },
    slotOption: { key: 'arm', label: PL => (PL ? 'zestaw broni' : 'weapon set'), defaults: ['classic', 'random', 'random', 'random'], values: PL => (PL ? [['classic', 'klasyczny'], ['heavy', 'ciężki'], ['close', 'z bliska'], ['random', 'losowy']] : [['classic', 'classic'], ['heavy', 'heavy'], ['close', 'close range'], ['random', 'random']]), shared: true },
    options: [
      { key: 'map', label: PL => (PL ? 'miejsce' : 'place'), default: 'krypta', values: PL => (PL ? [['krypta', 'pod kościołem'], ['piwnica', 'pod sklepem'], ['buraki', 'pole buraków'], ['random', 'losowe']] : [['krypta', 'under the church'], ['piwnica', 'under the shop'], ['buraki', 'beetroot field'], ['random', 'random']]) },
      { key: 'limit', label: PL => (PL ? 'gramy do' : 'play to'), default: '10', values: () => [['5', '5'], ['10', '10'], ['20', '20']] }, skill, time,
    ],
    venue: A => near(A, 'pitch', 0, 0), create: api => G.create(api, 'krety', api.opts || {}),
  });
})();
