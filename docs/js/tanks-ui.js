/* Pocket Tanks-style controller and presentation. Rules live exclusively in tanks-engine.js.
   Presentation notes (Tomek's playtest feedback): readable system font on DOM *and* canvas, Polish weapon data,
   per-weapon SVG icons, explicit draft/score explanations, pointer aiming projected through the real letterbox,
   a wind HUD, and hand-drawn pixel tractors whose barrel and body match the engine's TANK geometry. */
'use strict';
(() => {
  const FONT_STACK = '"Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
  const COLORS = ['#c080ef', '#f4a45d'];
  const SKINS = [{ a: '#c080ef', b: '#8350ad', c: '#e6c4ff' }, { a: '#f4a45d', b: '#b46a2a', c: '#ffd9ae' }];
  const SOIL = [[66,87,29],[72,96,31],[79,105,34],[86,112,36]], GRASS = [133,164,59], BOUNCY = [122,93,178];
  const AIM_RADIUS = 240;      // logical px from the turret pivot that mean power 100
  const WIND_MAX = 20;         // the engine clamps wind to -20..20
  const WIND_LEVELS = Object.freeze([
    { key: 'off', value: 0 }, { key: 'low', value: 3 }, { key: 'mid', value: 8 }, { key: 'high', value: 14 }, { key: 'storm', value: 20 }
  ].map(Object.freeze));
  const DEFAULT_SETTINGS = Object.freeze({ mode: 'cpu', terrain: 'mountain', level: 5, windLevel: 'low', windDir: 'random', name1: '', name2: 'SOŁTYS' });
  const MODES = ['cpu', 'local', 'practice'], TERRAINS = ['mountain', 'valley', 'flat', 'random'], WIND_DIRS = ['random', 'left', 'right'];
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
  const eng = () => window.ARK_TANKS_ENGINE;
  const cleanName = (s, fallback) => String(s || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 18) || fallback;

  // ---------- pure helpers (also tested in Node: test/tanks_ui_test.cjs) ----------
  function sanitizeSettings(raw) {
    const r = raw && typeof raw === 'object' ? raw : {}, d = DEFAULT_SETTINGS;
    const lv = r.level === null || r.level === '' || r.level === undefined ? NaN : Number(r.level);
    const level = Number.isFinite(lv) ? Math.min(10, Math.max(1, Math.round(lv))) : d.level;
    return {
      mode: MODES.includes(r.mode) ? r.mode : d.mode, terrain: TERRAINS.includes(r.terrain) ? r.terrain : d.terrain, level,
      windLevel: WIND_LEVELS.some(l => l.key === r.windLevel) ? r.windLevel : d.windLevel,
      windDir: WIND_DIRS.includes(r.windDir) ? r.windDir : d.windDir,
      name1: cleanName(r.name1, ''), name2: cleanName(r.name2, d.name2)
    };
  }
  function windValue(levelKey, dirKey, rnd) {
    const level = WIND_LEVELS.find(l => l.key === levelKey), v = level ? Math.min(WIND_MAX, level.value) : 0;
    if (!v) return 0;
    if (dirKey === 'left') return -v;
    if (dirKey === 'right') return v;
    return Number(rnd) < .5 ? -v : v;
  }
  /** Largest battlefield fit; the battlefield is bottom-aligned (sky above, side bands filled with scenery). */
  function fitView(cssW, cssH, W, H) {
    const s = Math.min(cssW / W, cssH / H);
    return { s, ox: (cssW - W * s) / 2, oy: cssH - H * s };
  }
  const pointToLogical = (view, px, py) => ({ x: (px - view.ox) / view.s, y: (py - view.oy) / view.s });
  /** Classic angle (0 right, 90 up) and 0..100 power from a logical point relative to the turret pivot. */
  function aimFromPoint(pivot, pt) {
    const dx = pt.x - pivot.x, dy = pt.y - pivot.y, dist = Math.hypot(dx, dy);
    if (dist < 7) return null;
    const deg = Math.atan2(-dy, dx) * 180 / Math.PI;
    return { angle: ((Math.round(deg) % 360) + 360) % 360, power: Math.max(0, Math.min(100, Math.round(dist / AIM_RADIUS * 100))) };
  }
  function pickFreeIndex(m, rnd) {
    const free = [];
    for (let i = 0; i < m.pool.length; i++) if (!m.poolTaken[i]) free.push(i);
    return free.length ? free[Math.max(0, Math.min(free.length - 1, Math.floor(rnd(free.length))))] : -1;
  }

  // ---------- Polish weapon data (the engine keeps the English name/original/description) ----------
  const PL_WEAPONS = {
    single_shot: ['Pojedynczy strzał', 'Klasyczny pocisk', 'Jeden pocisk po łuku. Mały krater i najwyższa premia za trafienie bezpośrednie (60 pkt); mocno odrzuca pojazd.'],
    big_shot: ['Wielki strzał', 'Duży wybuch, mała premia', 'Jeden pocisk z dużo większym wybuchem i kraterem, ale za trafienie bezpośrednie tylko 30 pkt. Łatwiej trafić, mniej zyskujesz.'],
    shot3: ['Salwa 3×', 'Trzy pociski w wachlarzu', 'Trzy pociski wylatują razem w wąskim wachlarzu. Każdy trafiający pocisk liczy się osobno (po 20 pkt).'],
    shot5: ['Salwa 5×', 'Pięć pocisków w wachlarzu', 'Pięć pocisków w szerszym wachlarzu, po 20 pkt każdy. Pokrywa więcej terenu, ale jeden pojazd rzadko oberwie wszystkimi.'],
    tracer: ['Pocisk smugowy', 'Próbny, nie rani', 'Pocisk kalibrujący: maleńki krater, zero punktów i biały znacznik, który zostaje na ekranie kilka sekund. Sprawdzasz nim kąt i siłę bez ryzyka.'],
    dirtball: ['Kula ziemi', 'Sypie kopiec ziemi', 'Po upadku zostawia kopiec ziemi. Nie daje punktów; może zasypać dół, podnieść wzgórze albo przysypać pojazd.'],
    mountain_mover: ['Przesuwacz gór', 'Wycina duży krąg gruntu', 'Usuwa bardzo duży krąg terenu. Bez punktów, ale odkopie zasypany pojazd albo rozbije osłonę.'],
    magic_wall: ['Magiczny mur', 'Stawia ziemny mur', 'Po upadku wyrasta cienki, wysoki mur z ziemi. Bez punktów. Blokuje strzały, dopóki ktoś go nie rozwali.'],
    cruiser: ['Krążownik', 'Toczy się i wybucha', 'Po upadku toczy się dalej w kierunku strzału, wspina się na wzgórza i wybucha przy kontakcie. 20 pkt.'],
    mega_cruiser: ['Mega Krążownik', 'Cięższy Krążownik', 'Cięższy Krążownik: większy wybuch i 30 pkt za trafienie. Toczy się w kierunku strzału i wspina się na wzgórza.'],
    roller: ['Toczek', 'Zjeżdża z górki', 'Toczy się tylko w dół i staje, gdy teren się wznosi. Zwalnia na płaskim i pod górę. 30 pkt.'],
    heavy_roller: ['Ciężki toczek', 'Większy i mocniejszy', 'Toczek z większym wybuchem i 40 pkt za trafienie. Jak zwykły toczek zjeżdża tylko w dół.'],
    napalm: ['Napalm', 'Płonąca ciecz', 'Rozlewa płonącą ciecz, która spływa w dół po zboczu i parzy wszystko, czego dotknie, przez kilka sekund. Punkty naliczane są podczas palenia.'],
    skipper: ['Rykoszet', 'Odbija się od ziemi', 'Odbija się od gruntu do trzech razy, a potem wybucha za 25 pkt. Przeskakuje niskie grzbiety.'],
    heatseeker: ['Samonaprowadzany', 'Skręca w stronę wroga', 'Leci jak zwykły pocisk, a w pobliżu wrogiego pojazdu skręca prosto na niego. Teren nadal go zatrzymuje. 40 pkt.'],
    jackhammer: ['Młot pneumatyczny', 'Wwierca się w ziemię', 'Wwierca się w grunt pięcioma kolejnymi wybuchami, po 10 pkt każdy.'],
    chain_reaction: ['Reakcja łańcuchowa', 'Wybuchy rodzą wybuchy', 'Każdy wybuch odpala dwa kolejne w pobliżu, przez trzy pokolenia: razem piętnaście wybuchów po 12 pkt wokół miejsca trafienia.'],
    laser: ['Laser', 'Prosta wiązka', 'Natychmiastowa wiązka wzdłuż lufy. Ignoruje grawitację, siłę i wiatr; zatrzymuje się na pierwszym terenie lub pojeździe. 20 pkt.'],
    jump_jets: ['Dopalacze skoku', 'Skok twojego pojazdu', 'Twój pojazd skacze w kierunku lufy, a siła ustala wysokość. Bez obrażeń i bez punktów; przydaje się do przejścia nad górą.'],
    fission_bomb: ['Bomba rozszczepialna', 'Dzieli się na trzy', 'W najwyższym punkcie lotu pocisk rozpada się na trzy bomby po 20 pkt, które spadają osobno.'],
    carpet_bomb: ['Nalot dywanowy', 'Siedem bomb naraz', 'W najwyższym punkcie łuku zrzuca „dywan” siedmiu bomb po 10 pkt każda.'],
    mud_pie: ['Placek błota', 'Rozbryzg ziemi', 'Po upadku wyrzuca fontannę kulek ziemi. Bez punktów, ale dużo ziemi do zasypywania przeciwnika.'],
    buckshot: ['Śrut', 'Chmura drobnych kulek', 'Czternaście śrucin w losowym stożku, który rozszerza się z dystansem; po 5 pkt za każdą, która trafi.'],
    bazooka: ['Bazooka', 'Prosty, potężny pocisk', 'Rakieta leci idealnie prosto, bez łuku, i nie znosi jej wiatr. Bardzo duży wybuch i 150 pkt za trafienie bezpośrednie.'],
    flash_blast: ['Błysk', 'Wybuch bez krateru', 'Duży wybuch, który nie rusza terenu. 40 pkt za trafienie bezpośrednie, nadal odrzuca pojazd.'],
    flying_digger: ['Latający kopacz', 'Wierci tunel', 'Po uderzeniu drąży wąski tunel wzdłuż kierunku lotu. 10 pkt za trafienie bezpośrednie.'],
    earth_mover: ['Wielka koparka', 'Największy krater', 'Największy wykop w grze: dziura zdolna usunąć sporą część mapy. Bez punktów, więc to narzędzie, nie broń.'],
    meteor_shower: ['Deszcz meteorów', 'Dziesięć spadających', 'W miejscu upadku z nieba spada dziesięć meteorów jeden po drugim, po 8 pkt każdy.']
  };
  const EACH = { shot3: 3, shot5: 5, buckshot: 14, carpet_bomb: 7, fission_bomb: 3, jackhammer: 5, chain_reaction: 15, meteor_shower: 10 };
  const TOOL_SUB = {
    tracer: ['0 pkt · tylko znacznik do kalibracji', '0 pts · calibration marker only'], dirtball: ['0 pkt · usypuje ziemię', '0 pts · piles up dirt'],
    mountain_mover: ['0 pkt · wycina teren', '0 pts · digs away terrain'], magic_wall: ['0 pkt · stawia mur', '0 pts · raises a wall'],
    earth_mover: ['0 pkt · ogromny wykop', '0 pts · huge crater'], mud_pie: ['0 pkt · sypie ziemię', '0 pts · sprays dirt'],
    jump_jets: ['0 pkt · przenosi twój pojazd', '0 pts · moves your vehicle']
  };
  function scoreOf(w, pl) {
    const P = pl ? 'PKT' : 'PTS';
    if (w.id === 'napalm') return { kind: 'burn', main: pl ? 'DO 10 PKT / 0,5 s' : 'UP TO 10 PTS / 0.5 s', sub: pl ? 'za każde pół sekundy, gdy pojazd stoi w ogniu' : 'for every half second a vehicle stands in the fire' };
    if (!(w.points > 0)) { const t = TOOL_SUB[w.id] || ['0 pkt', '0 pts']; return { kind: 'tool', main: pl ? 'NARZĘDZIE' : 'TOOL', sub: t[pl ? 0 : 1] }; }
    if (EACH[w.id]) { const n = EACH[w.id]; return { kind: 'each', main: `${n} × ${w.points} ${P}`, sub: pl ? `razem do ${n * w.points} ${P}; każdy pocisk liczy się osobno` : `up to ${n * w.points} ${P} in total; every hit counts separately` }; }
    return { kind: 'direct', main: `${w.points} ${P}`, sub: pl ? 'za trafienie bezpośrednie; im dalej od wybuchu, tym mniej' : 'for a direct hit; less the farther from the blast' };
  }
  function weaponInfo(id, pl = true) {
    const w = (eng().WEAPONS || []).find(x => x.id === id);
    if (!w) return { id, name: String(id), short: '', desc: '', score: { kind: 'tool', main: '—', sub: '' } };
    const p = PL_WEAPONS[id];
    if (pl && p) return { id, name: p[0], short: p[1], desc: p[2], score: scoreOf(w, true), color: w.color };
    return { id, name: w.name, short: String(w.description || '').split('. ')[0], desc: w.description || '', score: scoreOf(w, false), color: w.color };
  }

  // ---------- weapon icons (SVG, 48x48 viewBox) ----------
  const f1 = v => Math.round(v * 10) / 10, INK = '#1b1326';
  const star = (cx, cy, R, r, n, fill, stroke) => {
    let d = ''; for (let i = 0; i < n * 2; i++) { const a = Math.PI * i / n - Math.PI / 2, rr = i % 2 ? r : R; d += (i ? 'L' : 'M') + f1(cx + Math.cos(a) * rr) + ' ' + f1(cy + Math.sin(a) * rr); }
    return `<path d="${d}Z" fill="${fill}"${stroke ? ` stroke="${stroke}" stroke-width="1"` : ''}/>`;
  };
  const shell = (x, y, rot, len, wd, c) => `<g transform="translate(${x} ${y}) rotate(${rot})"><path d="M${f1(-len / 2)} ${f1(-wd / 2)}H${f1(len * .1)}Q${f1(len / 2)} 0 ${f1(len * .1)} ${f1(wd / 2)}H${f1(-len / 2)}Z" fill="${c}" stroke="${INK}" stroke-width="1.3"/><path d="M${f1(-len / 2)} ${f1(-wd / 2)}h${f1(len * .2)}v${wd}h${f1(-len * .2)}z" fill="${INK}" opacity=".45"/></g>`;
  const ring = (cx, cy, r, c, sw) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${c}" stroke-width="${sw || 1.5}"/>`;
  const dot = (cx, cy, r, c) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${c}"/>`;
  const line = (d, c, sw, dash, op) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${sw || 1.5}" stroke-linecap="round"${dash ? ` stroke-dasharray="${dash}"` : ''}${op ? ` opacity="${op}"` : ''}/>`;
  const grass = y => `<path d="M3 ${y}H45V41Q45 45 41 45H7Q3 45 3 41Z" fill="#6b4a2c"/><path d="M3 ${y}H45" stroke="#86b04a" stroke-width="3"/>`;
  const ICONS = {
    single_shot: c => grass(40) + line('M5 34Q20 0 38 34', '#fff', 1.4, '2 3', .5) + shell(27, 12, 40, 16, 7, c) + star(38, 37, 7, 3.5, 8, '#ffd45c', INK),
    big_shot: c => grass(40) + `<ellipse cx="24" cy="41" rx="16" ry="5" fill="${INK}" opacity=".6"/>` + shell(18, 13, 45, 24, 12, c) + star(31, 33, 14, 7, 10, '#ff9a3c', INK) + star(31, 33, 7, 3.5, 8, '#fff2a8'),
    shot3: c => grass(41) + line('M8 37L36 10M8 37L40 20M8 37L38 30', '#fff', 1, '2 3', .4) + shell(33, 10, 15, 13, 5.5, c) + shell(37, 20, 33, 13, 5.5, c) + shell(35, 30, 52, 13, 5.5, c) + `<rect x="4" y="33" width="10" height="7" rx="2" fill="#7b7189" stroke="${INK}"/>`,
    shot5: c => grass(41) + [0, 1, 2, 3, 4].map(k => { const th = (12 + k * 17) * Math.PI / 180; return shell(f1(14 + Math.cos(th) * 24), f1(35 - Math.sin(th) * 26), -(12 + k * 17), 9, 4, c); }).join('') + `<rect x="3" y="33" width="9" height="7" rx="2" fill="#7b7189" stroke="${INK}"/>`,
    tracer: c => grass(41) + line('M5 36Q16 8 32 22', '#fff', 2, '1 4') + shell(26, 17, 30, 14, 4, '#f5f5f5') + ring(37, 33, 7, c, 1.6) + ring(37, 33, 3, c, 1.6) + line('M37 22V27M37 39V44M26 33H31M43 33H46', c, 1.6),
    dirtball: c => `<path d="M3 45V36Q14 24 24 30Q36 22 45 36V41Q45 45 41 45H7Q3 45 3 41Z" fill="#7a5632" stroke="${INK}" stroke-width="1.2"/>` + dot(24, 12, 8, c) + `<path d="M19 9Q21 6 25 7" stroke="#fff" stroke-opacity=".5" fill="none" stroke-width="2" stroke-linecap="round"/>` + line('M24 22V27M21 25L24 28L27 25', '#fff', 2) + dot(12, 31, 2, '#a07848') + dot(37, 29, 2, '#a07848'),
    mountain_mover: c => `<path d="M3 44L20 10L28 20L35 12L45 44Z" fill="#8b8190" stroke="${INK}" stroke-width="1.2"/><path d="M20 10L24 17L17 19Z" fill="#fff" opacity=".8"/><circle cx="33" cy="30" r="11" fill="${INK}"/>` + ring(33, 30, 11, c, 2) + `<polygon points="36,8 41,10 39,15 34,13" fill="${c}"/><polygon points="9,26 13,24 14,29 10,30" fill="${c}"/>` + line('M7 40H13M5 36H10', '#c9bfd3', 2),
    magic_wall: c => grass(40) + `<rect x="19" y="4" width="10" height="36" fill="${c}" stroke="${INK}" stroke-width="1.3"/>` + line('M19 12H29M19 20H29M19 28H29M24 4V12M21.5 12V20M26.5 20V28M24 28V36', INK, 1.2, null, .7) + star(10, 14, 5, 1.8, 4, '#fff') + star(38, 24, 5, 1.8, 4, '#fff') + star(36, 8, 3, 1, 4, c),
    cruiser: c => `<path d="M3 20Q22 22 45 40V41Q45 45 41 45H7Q3 45 3 41Z" fill="#6b4a2c"/><path d="M3 20Q22 22 45 40" stroke="#86b04a" stroke-width="3" fill="none"/><g transform="translate(26 24) rotate(26)"><rect x="-11" y="-6" width="20" height="9" rx="3" fill="${c}" stroke="${INK}" stroke-width="1.3"/><path d="M9 -6L14 -1L9 3Z" fill="#ffd45c" stroke="${INK}"/><circle cx="-6" cy="4" r="3.5" fill="#443a52" stroke="${INK}"/><circle cx="4" cy="4" r="3.5" fill="#443a52" stroke="${INK}"/></g>` + line('M5 10H15M3 15H11', '#fff', 1.6, null, .6) + star(8, 29, 4, 2, 6, '#ff9a3c'),
    mega_cruiser: c => `<path d="M3 18Q22 20 45 38V41Q45 45 41 45H7Q3 45 3 41Z" fill="#6b4a2c"/><path d="M3 18Q22 20 45 38" stroke="#86b04a" stroke-width="3" fill="none"/><g transform="translate(25 22) rotate(26)"><rect x="-14" y="-9" width="26" height="14" rx="4" fill="${c}" stroke="${INK}" stroke-width="1.4"/><rect x="-9" y="-13" width="12" height="6" rx="2" fill="#a52a2a" stroke="${INK}"/><path d="M12 -9L18 -2L12 5Z" fill="#ffd45c" stroke="${INK}"/><circle cx="-8" cy="6" r="4.5" fill="#443a52" stroke="${INK}"/><circle cx="5" cy="6" r="4.5" fill="#443a52" stroke="${INK}"/></g>` + line('M4 8H16M3 13H12M6 3H12', '#fff', 1.6, null, .6),
    roller: c => `<path d="M3 14L45 40V41Q45 45 41 45H7Q3 45 3 41Z" fill="#6b4a2c"/><path d="M3 14L45 40" stroke="#86b04a" stroke-width="3"/>` + dot(24, 20, 9, c) + ring(24, 20, 9, INK, 1.4) + line('M24 20L24 11M24 20L31 24M24 20L17 24', INK, 1.6, null, .8) + line('M6 12H14M4 18H10', '#fff', 1.6, null, .6) + line('M36 26L40 34M34 24L39 28', c, 2, null, .5) + `<path d="M34 12L40 17L36 18Z" fill="#fff" opacity=".7"/>`,
    heavy_roller: c => `<path d="M3 12L45 38V41Q45 45 41 45H7Q3 45 3 41Z" fill="#6b4a2c"/><path d="M3 12L45 38" stroke="#86b04a" stroke-width="3"/>` + dot(23, 20, 13, c) + ring(23, 20, 13, INK, 1.8) + dot(23, 20, 6, '#34405a') + ring(23, 20, 6, INK, 1.2) + dot(23, 7.5, 1.6, '#fff') + dot(23, 32.5, 1.6, '#fff') + dot(10.5, 20, 1.6, '#fff') + dot(35.5, 20, 1.6, '#fff') + line('M5 8H11M3 14H8', '#fff', 1.6, null, .6),
    napalm: c => `<path d="M3 38H45V41Q45 45 41 45H7Q3 45 3 41Z" fill="#4a3a2c"/><path d="M6 38Q14 33 20 38Q28 32 34 38Q40 35 44 38" stroke="#ff8a1f" stroke-width="3.5" fill="none" stroke-linecap="round"/><path d="M24 5Q32 14 33 22Q35 14 38 18Q41 28 34 35Q30 39 24 39Q16 39 13 32Q10 24 17 17Q17 24 21 22Q18 13 24 5Z" fill="${c}" stroke="${INK}" stroke-width="1.3"/><path d="M24 21Q30 27 28 33Q26 37 23 37Q18 36 19 30Q20 26 24 21Z" fill="#ffe36a"/>` + dot(8, 22, 2, c) + dot(41, 12, 2, c) + dot(39, 28, 1.6, '#ffe36a'),
    skipper: c => grass(40) + line('M4 34Q9 14 16 34Q21 22 27 34Q31 27 35 34', '#fff', 1.4, '2 3', .6) + shell(40, 25, -35, 12, 5.5, c) + `<path d="M6 36L8 40M16 36L14 40M27 36L25 40M35 36L37 40" stroke="#bfe9ff" stroke-width="1.6"/>` + star(16, 36, 4, 1.8, 6, '#bfe9ff'),
    heatseeker: c => line('M5 40Q10 6 30 14Q34 16 33 22', '#fff', 1.4, '2 3', .55) + shell(31, 19, 82, 17, 6.5, c) + `<path d="M26 13L30 17L32 13Z M36 13L32 17L30 13Z" fill="${INK}" opacity=".7"/>` + ring(35, 36, 8, '#ff5fa2', 1.7) + ring(35, 36, 4, '#ff5fa2', 1.7) + dot(35, 36, 1.4, '#ff5fa2') + `<path d="M9 36l-5 5h10z" fill="#7b7189" stroke="${INK}"/>`,
    jackhammer: c => grass(25) + `<path d="M3 25H45" stroke="#86b04a" stroke-width="3"/>` + shell(24, 12, 90, 20, 8, c) + `<path d="M20 22L24 30L28 22Z" fill="#c9c9d1" stroke="${INK}"/>` + [0, 1, 2, 3, 4].map(i => star(24 + (i % 2 ? 6 : -6) * (i ? 1 : 0), 31 + i * 3, 3.2, 1.4, 6, '#ffd45c')).join('') + line('M16 28L12 34M32 28L36 34', '#fff', 1.4, null, .6),
    chain_reaction: c => line('M24 24L12 12M24 24L36 12M12 12L6 6M12 12L18 5M36 12L42 6M36 12L30 5M24 24L14 38M24 24L34 38', INK, 3) + line('M24 24L12 12M24 24L36 12M12 12L6 6M12 12L18 5M36 12L42 6M36 12L30 5M24 24L14 38M24 24L34 38', c, 1.4) + star(24, 24, 9, 4.5, 8, c, INK) + [[12, 12], [36, 12], [14, 38], [34, 38]].map(p => star(p[0], p[1], 6, 3, 7, '#ffd45c', INK)).join('') + [[6, 6], [18, 5], [42, 6], [30, 5]].map(p => dot(p[0], p[1], 2.6, '#fff')).join(''),
    laser: c => `<rect x="3" y="31" width="13" height="10" rx="2" fill="#7b7189" stroke="${INK}" stroke-width="1.2"/><rect x="12" y="34" width="8" height="4" fill="#443a52" stroke="${INK}"/>` + line('M20 36L38 12', c, 7, null, .35) + line('M20 36L38 12', c, 4) + line('M20 36L38 12', '#fff', 1.6) + star(39, 11, 8, 3.5, 8, '#ffd45c', INK) + star(39, 11, 3.5, 1.6, 6, '#fff'),
    jump_jets: c => grass(41) + `<rect x="13" y="26" width="22" height="7" rx="2" fill="${c}" stroke="${INK}" stroke-width="1.3"/><rect x="19" y="20" width="10" height="7" rx="2" fill="#7b7189" stroke="${INK}"/><circle cx="17" cy="35" r="3" fill="#443a52" stroke="${INK}"/><circle cx="31" cy="35" r="3" fill="#443a52" stroke="${INK}"/>` + `<path d="M16 34Q14 40 17 41Q19 39 18 34Z M30 34Q28 40 31 41Q33 39 32 34Z" fill="#ff8a1f"/>` + line('M24 17V5M19 10L24 4L29 10', '#fff', 2.2) + line('M8 24Q9 14 14 10', '#fff', 1.2, '2 3', .5),
    fission_bomb: c => dot(24, 24, 7, c) + ring(24, 24, 7, INK, 1.5) + [90, 210, 330].map(a => { const x = f1(24 + Math.cos(a * Math.PI / 180) * 16), y = f1(24 + Math.sin(a * Math.PI / 180) * 16); return line(`M24 24L${x} ${y}`, '#fff', 1.4, '2 2', .7) + dot(x, y, 4.5, c) + ring(x, y, 4.5, INK, 1.2); }).join('') + `<path d="M22 14L24 9L26 14Z M30 31L35 33L31 36Z M18 31L13 33L17 36Z" fill="#fff"/>`,
    carpet_bomb: c => line('M3 8H45', '#fff', 1, '3 3', .45) + [6, 12, 18, 24, 30, 36, 42].map((x, i) => `<path d="M${x} ${14 + (i % 2) * 4}q-3 4 -3 8q0 4 3 4q3 0 3 -4q0 -4 -3 -8z" fill="${c}" stroke="${INK}" stroke-width="1"/>`).join('') + grass(40) + [8, 20, 32, 42].map(x => star(x, 38, 3, 1.4, 6, '#ffd45c')).join(''),
    mud_pie: c => `<ellipse cx="24" cy="32" rx="17" ry="8" fill="#4d331b" stroke="${INK}" stroke-width="1.3"/><path d="M8 30Q12 18 24 18Q36 18 40 30Q24 36 8 30Z" fill="${c}" stroke="${INK}" stroke-width="1.3"/>` + line('M14 27Q16 22 20 22M24 21Q26 25 30 24', '#c79a6a', 1.8) + dot(10, 12, 3, c) + dot(24, 8, 3.4, c) + dot(38, 12, 3, c) + dot(16, 6, 1.8, c) + dot(33, 5, 1.8, c) + line('M10 15V19M24 12V16M38 15V19', c, 1.4, '1 2') + `<path d="M3 40H45V41Q45 45 41 45H7Q3 45 3 41Z" fill="#6b4a2c"/>`,
    buckshot: c => `<path d="M9 36L42 11M9 36L44 28" stroke="#fff" stroke-opacity=".35" stroke-width="1" fill="none"/><rect x="3" y="31" width="12" height="9" rx="2" fill="#7b7189" stroke="${INK}" stroke-width="1.2"/>` + [[24, 30], [28, 25], [30, 33], [34, 20], [36, 28], [38, 36], [40, 16], [41, 24], [43, 31], [32, 27], [37, 12], [26, 35], [43, 40], [44, 20]].map(p => dot(p[0], p[1], 1.9, c)).join(''),
    bazooka: c => `<g transform="translate(14 32) rotate(-30)"><rect x="-12" y="-4" width="24" height="8" rx="2" fill="#5d6b4a" stroke="${INK}" stroke-width="1.3"/><path d="M-12 -6L-16 -7V7L-12 6Z" fill="#3e4a30" stroke="${INK}"/><rect x="-3" y="-7" width="6" height="3" fill="#7b7189" stroke="${INK}"/></g>` + line('M18 20H34', '#fff', 1.4, '3 3', .5) + shell(30, 14, -30, 18, 7, c) + `<path d="M17 28Q13 28 14 24Q12 23 14 21" stroke="#c9c9d1" stroke-width="2" fill="none"/>` + star(41, 9, 6, 3, 8, '#ffd45c', INK),
    flash_blast: c => `<circle cx="24" cy="22" r="19" fill="#fff" opacity=".22"/>` + star(24, 22, 19, 8, 12, c, INK) + star(24, 22, 11, 5, 10, '#fff7c2') + dot(24, 22, 4, '#fff') + `<path d="M3 41H45" stroke="#86b04a" stroke-width="3"/><path d="M3 43H45V43Q45 45 41 45H7Q3 45 3 43Z" fill="#6b4a2c"/>`,
    flying_digger: c => grass(26) + `<path d="M30 28L40 44" stroke="${INK}" stroke-width="6" stroke-linecap="round" opacity=".9"/><path d="M30 28L40 44" stroke="#2b1d12" stroke-width="3.5" stroke-linecap="round" stroke-dasharray="3 2"/>` + shell(16, 11, 58, 14, 6, c) + `<path d="M23 17L28 26L21 22Z" fill="#c9c9d1" stroke="${INK}"/><path d="M26 26L32 33" stroke="#c9c9d1" stroke-width="2"/>` + dot(35, 24, 1.6, '#a07848') + dot(40, 23, 1.6, '#a07848') + line('M8 10L13 14', '#fff', 1.4, null, .5),
    earth_mover: c => `<path d="M3 21H9A19 19 0 0 0 39 21H45V41Q45 45 41 45H7Q3 45 3 41Z" fill="#6b4a2c" stroke="${INK}" stroke-width="1.2"/><path d="M3 21H9M39 21H45" stroke="#86b04a" stroke-width="3"/>` + line('M9 21A19 19 0 0 0 39 21', c, 2, '3 2') + line('M7 12H41M10 9L6 12L10 15M38 9L42 12L38 15', '#fff', 1.8) + `<polygon points="8,8 12,5 14,9 10,11" fill="${c}"/><polygon points="35,6 40,6 39,10 35,9" fill="${c}"/><polygon points="22,4 26,3 27,7 23,7" fill="${c}"/>`,
    meteor_shower: c => grass(41) + [[14, 12], [30, 8], [38, 22]].map((p, i) => `<path d="M${p[0]} ${p[1]}L${p[0] - 12} ${p[1] - 11}L${p[0] - 9} ${p[1] - 14}Z" fill="${c}" opacity=".6"/>` + dot(p[0], p[1], 5 - i * .5, c) + ring(p[0], p[1], 5 - i * .5, INK, 1.2) + dot(p[0] - 1.5, p[1] - 1.5, 1.4, '#fff')).join('') + star(10, 38, 4, 2, 6, '#ffd45c') + star(28, 38, 4, 2, 6, '#ffd45c') + star(40, 38, 4, 2, 6, '#ffd45c')
  };
  function iconSVG(id, size) {
    const w = (eng().WEAPONS || []).find(x => x.id === id), c = w ? w.color : '#cfc2dc', draw = ICONS[id] || ICONS.single_shot;
    const px = Math.max(12, Math.round(size) || 48);
    return `<svg class="tk-ico" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="${px}" height="${px}" aria-hidden="true" focusable="false"><rect x="1" y="1" width="46" height="46" rx="7" fill="#251934" stroke="#5a4470" stroke-width="1.4"/>${draw(c)}</svg>`;
  }

  // ---------- tractor-tank artwork (hand-drawn pixel map; matches engine body x+-10, rows y-10..y+5) ----------
  const TANK_ROWS = [
    '.......kkkkkkk.......',
    '......kcccaaabk......',
    '..kk..kcggggabk......',
    '..nk..kcggggabk......',
    '..nk..kaaaaaabk......',
    '.kkkkkkkkkkkkkkkkkkk.',
    'kcccaaaaaaaaaaaaaaabk',
    'kcaaaaaaaaaaaaaaaaayk',
    'kkbbbbbbbbbbbbbbbbbkk',
    '.kmmmmmmmmmmmmmmmmmk.',
    'kmmmmmmmmmmmmmmmmmmmk',
    'knwwnmnwwnmnwwnmnwwnk',
    'kwwwwmwwwwmwwwwmwwwwk',
    'kwnnwmwnnwmwnnwmwnnwk',
    'knwwnmnwwnmnwwnmnwwnk',
    '.kkkkkkkkkkkkkkkkkkk.'
  ];
  const tankGeometry = Object.freeze({ halfW: 10, top: -10, bottom: 5, pivotDY: -6, muzzle: 21, rows: TANK_ROWS });
  const PIXEL_COLORS = { k: '#171320', m: '#4d4759', n: '#2f2a39', w: '#9a93a6', g: '#8bd8ff', y: '#ffe27a' };

  // ---------- controller ----------
  function create({ A, root, close, PL }) {
    const E = window.ARK_TANKS_ENGINE, byId = Object.fromEntries(E.WEAPONS.map(w => [w.id, w]));
    const tr = (pl, en) => PL ? pl : en;
    let match = null, mode = 'cpu', appPhase = 'menu', destroyed = false, frame = 0, last = 0, acc = 0;
    let selected = [0, 0], rendered = '', cpuAt = 0, cpuTurnKey = '', openedAt = performance.now();
    let settings = { ...DEFAULT_SETTINGS };
    let muted = false, audio = null, lastShot = -1, lastEffects = new Set(), trail = [], terrainRevision = -1;
    let pickedBy = [], view = null, dpr = 1, ro = null, dragging = false, ridge = null, windNow = 0;
    const reduceMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    const terrainCanvas = document.createElement('canvas'); terrainCanvas.width = E.W; terrainCanvas.height = E.H;
    const tc = terrainCanvas.getContext('2d'), terrainPixels = tc.createImageData(E.W, E.H);
    const oldFocus = document.activeElement;
    const $ = id => root.querySelector('#' + id);
    root.style.setProperty('font-family', FONT_STACK, 'important');
    root.classList.add('tk-root');
    const info = id => weaponInfo(id, PL);
    const weaponName = id => info(id).name;
    try { settings = sanitizeSettings(JSON.parse(localStorage.getItem('chlopkow_tanks_options_v1'))); } catch (e) { settings = sanitizeSettings(null); }
    function saveOptions() { try { localStorage.setItem('chlopkow_tanks_options_v1', JSON.stringify(settings)); } catch (e) { /* private browser */ } }
    const sprites = SKINS.map(skin => {
      const cv = document.createElement('canvas'); cv.width = 21; cv.height = 16; const g = cv.getContext('2d');
      TANK_ROWS.forEach((row, y) => [...row].forEach((ch, x) => {
        if (ch === '.') return;
        g.fillStyle = ch === 'a' ? skin.a : ch === 'b' ? skin.b : ch === 'c' ? skin.c : PIXEL_COLORS[ch]; g.fillRect(x, y, 1, 1);
      }));
      return cv;
    });
    function sound(kind) {
      if (muted) return;
      try {
        if (!audio) audio = new (window.AudioContext || window.webkitAudioContext)();
        if (audio.state === 'suspended') audio.resume().catch(() => {});
        const t = audio.currentTime, gain = audio.createGain(); gain.connect(audio.destination);
        if (kind === 'blast') {
          const length = Math.ceil(audio.sampleRate * .25), buffer = audio.createBuffer(1, length, audio.sampleRate), data = buffer.getChannelData(0);
          for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length);
          const source = audio.createBufferSource(), filter = audio.createBiquadFilter(); source.buffer = buffer;
          filter.type = 'lowpass'; filter.frequency.setValueAtTime(1200, t); filter.frequency.exponentialRampToValueAtTime(90, t + .25);
          source.connect(filter); filter.connect(gain); gain.gain.setValueAtTime(.13, t); gain.gain.exponentialRampToValueAtTime(.001, t + .25); source.start(t); source.stop(t + .26);
        } else {
          const osc = audio.createOscillator(); osc.type = kind === 'fire' ? 'sawtooth' : 'triangle'; osc.frequency.setValueAtTime(kind === 'fire' ? 170 : 620, t);
          osc.frequency.exponentialRampToValueAtTime(kind === 'fire' ? 55 : 900, t + .1); osc.connect(gain);
          gain.gain.setValueAtTime(.06, t); gain.gain.exponentialRampToValueAtTime(.001, t + .13); osc.start(t); osc.stop(t + .14);
        }
      } catch (e) { /* sound is optional */ }
    }

    // ----- fullscreen (optional; the overlay already covers the whole viewport, so the fallback is "do nothing") -----
    const fsElement = () => document.fullscreenElement || document.webkitFullscreenElement || null;
    const fsSupported = () => !!(root.requestFullscreen || root.webkitRequestFullscreen) && document.fullscreenEnabled !== false;
    function fsLabel() { return fsElement() ? tr('⤡ OKNO', '⤡ WINDOW') : tr('⛶ PEŁNY EKRAN', '⛶ FULLSCREEN'); }
    function toggleFullscreen() {
      try {
        if (fsElement()) { (document.exitFullscreen || document.webkitExitFullscreen).call(document); return; }
        const p = (root.requestFullscreen || root.webkitRequestFullscreen).call(root);
        const done = () => { try { if (screen.orientation && screen.orientation.lock && matchMedia('(pointer:coarse)').matches) screen.orientation.lock('landscape').catch(() => {}); } catch (e) { /* optional */ } };
        if (p && p.then) p.then(done, () => { const b = $('tanks-fullscreen'); if (b) b.textContent = tr('PEŁNY EKRAN NIEDOSTĘPNY', 'FULLSCREEN UNAVAILABLE'); }); else done();
      } catch (e) { const b = $('tanks-fullscreen'); if (b) b.hidden = true; }
    }
    function onFullscreenChange() { const b = $('tanks-fullscreen'); if (b) b.textContent = fsLabel(); layout(); }
    document.addEventListener('fullscreenchange', onFullscreenChange); document.addEventListener('webkitfullscreenchange', onFullscreenChange);

    function windText() {
      return !windNow ? tr('BRAK WIATRU', 'NO WIND') : `${tr('WIATR', 'WIND')} ${windNow < 0 ? '←' : '→'} ${Math.abs(windNow)} / ${WIND_MAX}`;
    }
    function header(center) {
      return `<header class="tk-bar${center ? ' tk-bar-battle' : ''}"><div class="tk-brand"><small>CHŁOPKÓW LEGENDS</small><strong>${tr('WOJNA O MIEDZĘ', 'FIELD ARTILLERY')}</strong></div>${center || '<div></div>'}<div class="tk-tools"><button id="tanks-sound" type="button" aria-label="${tr('Włącz lub wyłącz dźwięk', 'Toggle sound')}">${muted ? '♪ OFF' : '♪ ON'}</button><button id="tanks-fullscreen" type="button"${fsSupported() ? '' : ' hidden'}>${fsLabel()}</button><button id="tanks-menu" type="button">MENU</button></div></header>`;
    }
    function wireHeader() {
      $('tanks-menu').onclick = menu;
      $('tanks-sound').onclick = () => { muted = !muted; $('tanks-sound').textContent = muted ? '♪ OFF' : '♪ ON'; };
      $('tanks-fullscreen').onclick = toggleFullscreen;
    }
    function menu() {
      match = null; appPhase = 'menu'; rendered = ''; cpuAt = 0; cpuTurnKey = ''; trail = []; last = 0; acc = 0; openedAt = performance.now(); view = null;
      if (ro) { ro.disconnect(); ro = null; }
      const windOpt = l => `<option value="${l.key}">${{ off: tr('WYŁĄCZONY', 'OFF'), low: tr('SŁABY', 'LOW'), mid: tr('ŚREDNI', 'MEDIUM'), high: tr('SILNY', 'STRONG'), storm: tr('BURZA', 'STORM') }[l.key]}${l.value ? ` (${l.value})` : ''}</option>`;
      root.innerHTML = `<div class="tk-menu"><p class="tk-eyebrow">CHŁOPKÓW LEGENDS / ${tr('LEGENDARNE GRY', 'LEGENDARY GAMES')}</p>
        <h1>${tr('WOJNA O MIEDZĘ', 'FIELD ARTILLERY')}</h1>
        <p class="tk-lead">${tr('Dwa ciągniki. Jedna miedza. Wybierz broń, ustaw kąt i siłę (myszką, dotykiem albo klawiaturą) i wygraj na punkty.', 'Two tractors. One field boundary. Pick weapons, set angle and power (mouse, touch or keyboard) and win on points.')}</p>
        <div class="tk-menu-grid">
          <label>${tr('TRYB', 'MODE')}<select id="tanks-mode"><option value="cpu">${tr('GRACZ KONTRA KOMPUTER', 'PLAYER VS COMPUTER')}</option><option value="local">${tr('DWÓCH GRACZY NA JEDNYM URZĄDZENIU', 'TWO PLAYERS / SAME DEVICE')}</option><option value="practice">${tr('TRENING / WSZYSTKIE BRONIE', 'TARGET PRACTICE / ALL WEAPONS')}</option></select></label>
          <label>${tr('TEREN', 'TERRAIN')}<select id="tanks-terrain"><option value="mountain">${tr('GÓRY', 'MOUNTAIN')}</option><option value="valley">${tr('DOLINA', 'VALLEY')}</option><option value="flat">${tr('PŁASKI', 'FLAT')}</option><option value="random">${tr('LOSOWY', 'RANDOM')}</option></select></label>
          <label>${tr('GRACZ 1', 'PLAYER 1')}<input id="tanks-name1" maxlength="18" value="${esc(settings.name1 || (window.__game && window.__game.playerName) || 'AREK')}"></label>
          <label>${tr('GRACZ 2 / PRZECIWNIK', 'PLAYER 2 / OPPONENT')}<input id="tanks-name2" maxlength="18" value="${esc(settings.name2)}"></label>
          <label>${tr('POZIOM KOMPUTERA', 'CPU LEVEL')}<select id="tanks-level">${Array.from({ length: 10 }, (_, i) => `<option value="${i + 1}">CPU ${i + 1}</option>`).join('')}</select></label>
          <label>${tr('WIATR (SIŁA 0–20)', 'WIND (STRENGTH 0–20)')}<select id="tanks-windlevel">${WIND_LEVELS.map(windOpt).join('')}</select></label>
          <label>${tr('KIERUNEK WIATRU', 'WIND DIRECTION')}<select id="tanks-winddir"><option value="random">${tr('LOSOWY', 'RANDOM')}</option><option value="left">${tr('← W LEWO', '← LEFT')}</option><option value="right">${tr('W PRAWO →', 'RIGHT →')}</option></select></label>
        </div>
        <p class="tk-note">${tr(`Wiatr znosi pociski w bok przez cały lot (nie dotyczy Bazooki i Lasera). Liczba to siła wiatru; 1 jednostka = ${E.PHYS.WIND_ACCEL} px/s² przyspieszenia bocznego. Kierunek i siłę zobaczysz na wiatrowskazie.`, `Wind pushes shells sideways for the whole flight (not Bazooka or Laser). The number is the wind strength; 1 unit = ${E.PHYS.WIND_ACCEL} px/s² of sideways acceleration. A windsock shows direction and strength.`)}</p>
        <div class="tk-rules"><div><strong>10 + 10</strong><span>${tr('BRONI Z WSPÓLNEGO WYBORU', 'WEAPONS FROM A SHARED DRAFT')}</span></div><div><strong>10</strong><span>${tr('SALW NA MECZ', 'VOLLEYS PER MATCH')}</span></div><div><strong>4</strong><span>${tr('RUCHY NA CAŁY MECZ', 'MOVES FOR THE ENTIRE MATCH')}</span></div></div>
        <p class="tk-note">${tr('Nie ma życia ani eliminacji: pojazdy są niezniszczalne, liczą się punkty. Trafiasz przeciwnika — zyskujesz; trafiasz siebie — tracisz. Kratery, zasypywanie i specjalne pociski zmieniają pole walki.', 'There is no health and no elimination: vehicles are indestructible and points decide. Hit your opponent to gain, hit yourself to lose. Craters, dirt and special weapons reshape the battlefield.')}</p>
        <div class="tk-buttons"><button id="tanks-start" type="button">${tr('DO ZBROJOWNI →', 'TO THE WEAPON SHOP →')}</button><button id="tanks-close" type="button">${tr('WRÓĆ DO WSI', 'BACK TO THE VILLAGE')}</button></div>
        <p class="tk-note">${tr('Sterowanie: kliknij lub przeciągnij po polu walki (kierunek = kąt, odległość od lufy = siła), potem OGNIA! · klawiatura: ← → kąt · ↑ ↓ siła · A/Z broń · , . ruch · SPACJA strzał · F pełny ekran · ESC wstecz.', 'Controls: click or drag on the battlefield (direction = angle, distance from the barrel = power), then FIRE! · keyboard: ← → angle · ↑ ↓ power · A/Z weapon · , . move · SPACE fire · F fullscreen · ESC back.')}</p>
      </div>`;
      for (const [id, key] of [['tanks-mode', 'mode'], ['tanks-terrain', 'terrain'], ['tanks-level', 'level'], ['tanks-windlevel', 'windLevel'], ['tanks-winddir', 'windDir']]) {
        const el = $(id); el.value = String(settings[key]); if (el.selectedIndex < 0) el.selectedIndex = 0;
      }
      $('tanks-start').onclick = e => { if (e.detail === 0 && performance.now() - openedAt < 400) return; start(); };
      $('tanks-close').onclick = close;
      setTimeout(() => { if (!destroyed && appPhase === 'menu') $('tanks-start').focus({ preventScroll: true }); }, 450);
    }
    function start() {
      settings = sanitizeSettings({ mode: $('tanks-mode').value, terrain: $('tanks-terrain').value, level: $('tanks-level').value, windLevel: $('tanks-windlevel').value, windDir: $('tanks-winddir').value,
        name1: cleanName($('tanks-name1').value, 'AREK'), name2: cleanName($('tanks-name2').value, 'SOŁTYS') });
      saveOptions(); mode = settings.mode; newMatch(); sound('pick');
    }
    function newMatch() {
      windNow = windValue(settings.windLevel, settings.windDir, Math.random());
      match = E.createMatch({ seed: (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0, terrain: settings.terrain, wind: windNow, practice: mode === 'practice', names: [settings.name1 || 'AREK', settings.name2] });
      windNow = match.wind;
      selected = [0, 0]; rendered = ''; terrainRevision = -1; trail = []; lastShot = -1; lastEffects = new Set(); cpuTurnKey = ''; cpuAt = 0; last = 0; acc = 0; pickedBy = []; ridge = null;
      appPhase = match.phase; sync();
    }
    const takenCount = () => match.poolTaken.filter(Boolean).length;
    function pick(index) {
      if (!match || match.phase !== 'draft' || (mode === 'cpu' && match.turn === 1) || match.poolTaken[index]) return;
      const who = match.turn;
      if (match.choose(index)) { pickedBy[index] = who; sound('pick'); sync(); }
    }
    function randomizeRest() {
      while (match.phase === 'draft') {
        const i = pickFreeIndex(match, n => Math.floor(Math.random() * n)); if (i < 0) break;
        const who = match.turn; if (!match.choose(i)) break; pickedBy[i] = who;
      }
      sound('pick'); sync();
    }
    function detailHTML(id) {
      const w = byId[id], i = info(id);
      return `<div class="tk-detail-head">${iconSVG(id, 84)}<div><h3>${esc(i.name)}</h3><p class="tk-orig">${esc(w.original || w.name)}</p></div></div>
        <p class="tk-score-chip tk-k-${i.score.kind}"><b>${esc(i.score.main)}</b><span>${esc(i.score.sub)}</span></p><p class="tk-detail-desc">${esc(i.desc)}</p>`;
    }
    function renderDraft() {
      appPhase = 'draft'; const keep = root.scrollTop;
      const n = takenCount(), left = match.pool.length - n, cpuTurn = mode === 'cpu' && match.turn === 1, who = match.tanks[match.turn];
      const slots = t => Array.from({ length: 10 }, (_, k) => t.inventory[k] ? `<span class="tk-slot" title="${esc(weaponName(t.inventory[k]))}">${iconSVG(t.inventory[k], 30)}</span>` : '<span class="tk-slot empty"></span>').join('');
      root.innerHTML = header() + `<main class="tk-shop"><section class="tk-draft-head">
        <div class="tk-picker" style="--pc:${COLORS[match.turn]}"><p class="tk-eyebrow">${tr('ZBROJOWNIA · WYBIERACIE NA PRZEMIAN, PO 10 SZTUK', 'WEAPON SHOP · TAKE TURNS, 10 EACH')}</p>
          <h2 id="tanks-draft-status" role="status" aria-live="polite"></h2>
          <p class="tk-picker-sub">${tr(`Wybrano ${n} z ${match.pool.length}. Zostało ${left}. Każdy bierze 10 sztuk — pierwszy wybiera ${esc(match.tanks[0].name)}.`, `${n} of ${match.pool.length} taken, ${left} left. Each side takes 10 — ${esc(match.tanks[0].name)} picks first.`)}</p></div>
        <ul class="tk-howto"><li><b>1</b><span>${tr('Kliknij kartę broni, którą chcesz zabrać. Wzięte karty szarzeją i nie da się ich wziąć drugi raz.', 'Click the card of the weapon you want. Taken cards grey out and cannot be taken twice.')}</span></li>
          <li><b>2</b><span>${tr('To jest wynik, nie życie: pojazdy są niezniszczalne. Liczba przy broni to punkty dla ciebie za trafienie przeciwnika. Trafisz siebie — tracisz tyle samo.', 'This is score, not health: vehicles are indestructible. The number on a weapon is what you score for hitting your opponent. Hit yourself and you lose the same.')}</span></li>
          <li><b>3</b><span>${tr('„60 PKT” = cały wynik za trafienie bezpośrednie (mniej, gdy wybuch jest obok). „3 × 20 PKT” = trzy pociski liczone osobno. „NARZĘDZIE” = zmienia teren, punktów nie daje.', '“60 PTS” = the full score for a direct hit (less for a near miss). “3 × 20 PTS” = three shells scored separately. “TOOL” = reshapes terrain, no points.')}</span></li></ul></section>
        <div class="tk-draft-grid"><div class="tk-pool" role="group" aria-label="${tr('Broń do wyboru', 'Weapons on the table')}">${match.pool.map((id, i) => {
          const inf = info(id), by = pickedBy[i];
          return `<button type="button" class="tk-card tk-k-${inf.score.kind}${match.poolTaken[i] ? ' taken' : ''}" data-pick="${i}"${by != null ? ` style="--tc:${COLORS[by]}"` : ''} aria-label="${esc(inf.name)} — ${esc(inf.score.main)}${by != null ? ` — ${tr('wzięte przez', 'taken by')} ${esc(match.tanks[by].name)}` : ''}">${iconSVG(id, 52)}<span class="tk-card-text"><strong>${esc(inf.name)}</strong><em class="tk-chip-score">${esc(inf.score.main)}</em><small>${esc(inf.short)}</small>${by != null ? `<span class="tk-taken-badge">${tr('WZIĘTE', 'TAKEN')} · ${esc(match.tanks[by].name)}</span>` : ''}</span></button>`;
        }).join('')}</div>
        <aside class="tk-side"><div class="tk-detail" id="tanks-detail" aria-live="off"></div>
          <div class="tk-loadouts">${match.tanks.map((t, i) => `<div style="--pc:${COLORS[i]}"><strong>${esc(t.name)} · ${t.inventory.length}/10</strong><div class="tk-slots">${slots(t)}</div></div>`).join('')}</div>
          <div class="tk-buttons"><button id="tanks-random" type="button">${tr('WYLOSUJ RESZTĘ →', 'RANDOMIZE THE REST →')}</button></div>
          <p class="tk-note">${tr('Każdą sztukę broni użyjesz raz. Duplikaty to osobne sztuki amunicji. Narzędzia terenowe mogą być ważniejsze niż punkty.', 'Each picked weapon fires once. Duplicates are separate rounds. Terrain tools can matter more than points.')}</p></aside></div></main>`;
      wireHeader();
      $('tanks-draft-status').textContent = cpuTurn ? `${who.name} (CPU) ${tr('wybiera…', 'is picking…')}` : `${tr('WYBIERA', 'PICKING')}: ${who.name} · ${tr('sztuka', 'piece')} ${who.inventory.length + 1}/10`;
      const firstFree = match.pool.findIndex((_, i) => !match.poolTaken[i]), show = id => { $('tanks-detail').innerHTML = detailHTML(id); };
      show(match.pool[firstFree >= 0 ? firstFree : 0]);
      root.querySelectorAll('[data-pick]').forEach(b => {
        const i = Number(b.dataset.pick); b.disabled = match.poolTaken[i] || cpuTurn;
        b.title = info(match.pool[i]).desc;
        b.onclick = () => pick(i);
        b.onmouseenter = b.onfocus = () => { if (!match.poolTaken[i]) show(match.pool[i]); };
      });
      $('tanks-random').onclick = randomizeRest;
      (root.querySelector('[data-pick]:not(:disabled)') || $('tanks-random')).focus({ preventScroll: true });
      root.scrollTop = keep;
    }
    function scoreBox(i) { return `<div class="tk-score p${i + 1}" style="--pc:${COLORS[i]}"><span class="nm" id="tanks-name-${i ? 'right' : 'left'}"></span><b id="tanks-score-${i ? 'right' : 'left'}">0</b></div>`; }
    function renderBattle() {
      appPhase = 'battle';
      const centre = `<div class="tk-scorebar">${scoreBox(0)}<div class="tk-center"><div class="tk-volley" id="tanks-volley"></div><div class="tk-windchip" id="tanks-wind-chip" title="${tr('Wiatr znosi pociski w bok. Siła 0–20.', 'Wind pushes shells sideways. Strength 0–20.')}"></div></div>${scoreBox(1)}</div>`;
      root.innerHTML = header(centre) + `<main class="tk-battle"><div class="tk-arena" id="tanks-arena"><canvas id="tanks-canvas" tabindex="0" role="img" aria-label="${tr('Pole walki. Kliknij lub przeciągnij, aby wycelować; steruj też suwakami lub klawiaturą. Przyciski są pod planszą.', 'Battlefield. Click or drag to aim; sliders and keyboard work too. Buttons are below the field.')}"></canvas>
        <p class="tk-turn" id="tanks-turn" aria-live="polite"></p>
        <p class="tk-aimhint">${tr('Kliknij lub przeciągnij po polu walki: kierunek = KĄT, odległość od lufy = SIŁA. Potem OGNIA!', 'Click or drag on the field: direction = ANGLE, distance from the barrel = POWER. Then FIRE!')}</p>
        <p class="tk-rotate">${tr('Obróć telefon poziomo lub włącz pełny ekran, aby powiększyć pole walki.', 'Rotate your phone or use fullscreen for a bigger field.')}</p></div>
        <section class="tk-console" aria-label="${tr('Sterowanie artylerią', 'Artillery controls')}">
          <div class="tk-weapon-panel"><div class="tk-strip" id="tanks-strip" role="group" aria-label="${tr('Twój arsenał — wybierz broń', 'Your arsenal — choose a weapon')}"></div>
            <div class="tk-weapon-card"><span class="tk-wicon" id="tanks-wicon"></span><div class="tk-wtext"><label>${tr('BROŃ', 'WEAPON')}<select id="tanks-weapon"></select></label><p class="tk-wscore" id="tanks-wscore"></p><p id="tanks-description" class="tk-weapon-desc"></p></div></div></div>
          <div class="tk-aim-panel">
            <label>${tr('KĄT', 'ANGLE')} <small>${tr('0° prawo · 90° góra · 180° lewo', '0° right · 90° up · 180° left')}</small><span class="tk-control-pair"><input id="tanks-angle-slider" type="range" min="0" max="359" aria-label="${tr('Kąt suwak', 'Angle slider')}"><input id="tanks-angle" type="number" min="0" max="359" aria-label="${tr('Kąt w stopniach', 'Angle in degrees')}"></span></label>
            <label>${tr('SIŁA', 'POWER')} <small>${tr('0–100 (100 = maksimum)', '0–100 (100 = maximum)')}</small><span class="tk-control-pair"><input id="tanks-power-slider" type="range" min="0" max="100" aria-label="${tr('Siła suwak', 'Power slider')}"><input id="tanks-power" type="number" min="0" max="100" aria-label="${tr('Siła strzału', 'Shot power')}"></span></label>
            <div class="tk-move"><button id="tanks-left" type="button" aria-label="${tr('Przesuń w lewo', 'Move left')}">←</button><span id="tanks-moves"></span><button id="tanks-right" type="button" aria-label="${tr('Przesuń w prawo', 'Move right')}">→</button></div>
            <button id="tanks-fire" type="button">${tr('OGNIA!', 'FIRE!')}</button>
            <span class="tk-keys">← → ${tr('KĄT', 'ANGLE')} · ↑ ↓ ${tr('SIŁA', 'POWER')} · A/Z ${tr('BROŃ', 'WEAPON')} · ${tr('SPACJA', 'SPACE')} ${tr('STRZAŁ', 'FIRE')}</span></div>
        </section><div id="tanks-result" class="tk-finish" hidden></div></main>`;
      wireHeader();
      for (const kind of ['angle', 'power']) for (const suffix of ['', '-slider']) $('tanks-' + kind + suffix).oninput = e => {
        if (!canAct()) return;
        const t = match.tanks[match.turn], value = e.target.valueAsNumber;
        if (Number.isFinite(value)) match.aim(kind === 'angle' ? value : t.angle, kind === 'power' ? value : t.power);
        updateControls();
      };
      $('tanks-weapon').onchange = e => { selected[match.turn] = Number(e.target.value); updateControls(); };
      $('tanks-fire').onclick = fire;
      $('tanks-left').onclick = () => { if (canAct()) { match.move(-1); updateControls(); } };
      $('tanks-right').onclick = () => { if (canAct()) { match.move(1); updateControls(); } };
      wireCanvas();
      if (ro) ro.disconnect();
      if (window.ResizeObserver) { ro = new ResizeObserver(layout); ro.observe($('tanks-arena')); } else { ro = null; }
      layout();
      $('tanks-canvas').focus({ preventScroll: true });
    }
    function canAct() { return match && match.phase === 'aim' && !(mode === 'cpu' && match.turn === 1); }
    function fire() {
      if (canAct() && match.fire(selected[match.turn])) { sound('fire'); $('tanks-canvas').focus({ preventScroll: true }); sync(); }
    }
    // ----- pointer aiming: screen -> logical battlefield (through the real letterbox) -> angle/power -----
    function pointerAim(e) {
      if (!canAct() || !view) return;
      const r = $('tanks-canvas').getBoundingClientRect(), t = match.tanks[match.turn];
      const a = aimFromPoint({ x: t.x, y: t.y + E.TANK.pivotDY }, pointToLogical(view, e.clientX - r.left, e.clientY - r.top));
      if (a) { match.aim(a.angle, a.power); updateControls(); }
    }
    function wireCanvas() {
      const cv = $('tanks-canvas');
      cv.addEventListener('pointerdown', e => {
        if (e.button > 0 || !canAct()) return;
        dragging = true; try { cv.setPointerCapture(e.pointerId); } catch (err) { /* synthetic pointers */ }
        pointerAim(e); e.preventDefault(); cv.focus({ preventScroll: true });
      });
      cv.addEventListener('pointermove', e => { if (dragging) pointerAim(e); });
      const end = e => { dragging = false; try { cv.releasePointerCapture(e.pointerId); } catch (err) { /* already released */ } };
      cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
    }
    function layout() {
      const cv = root.querySelector('#tanks-canvas'), arena = cv && cv.parentElement; if (!arena) return;
      const r = arena.getBoundingClientRect(), w = Math.max(1, r.width), h = Math.max(1, r.height);
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      const bw = Math.round(w * dpr), bh = Math.round(h * dpr);
      if (cv.width !== bw || cv.height !== bh) { cv.width = bw; cv.height = bh; }
      view = { ...fitView(w, h, E.W, E.H), w, h };
    }
    function updateControls() {
      if (!match || !$('tanks-weapon')) return;
      const t = match.tanks[match.turn], disabled = !canAct();
      selected[match.turn] = Math.max(0, Math.min(selected[match.turn], t.inventory.length - 1));
      const sel = selected[match.turn], id = t.inventory[sel], select = $('tanks-weapon'), signature = match.turn + ':' + t.inventory.join('|') + mode;
      if (select.dataset.signature !== signature) {
        select.innerHTML = t.inventory.map((wid, i) => `<option value="${i}">${esc(weaponName(wid))} · ${esc(info(wid).score.main)}${mode === 'practice' ? ' ∞' : ''}</option>`).join(''); select.dataset.signature = signature;
        $('tanks-strip').innerHTML = t.inventory.map((wid, i) => `<button type="button" class="tk-wchip" data-w="${i}" title="${esc(weaponName(wid))} — ${esc(info(wid).score.main)}" aria-label="${esc(weaponName(wid))} — ${esc(info(wid).score.main)}">${iconSVG(wid, 38)}</button>`).join('');
        $('tanks-strip').querySelectorAll('[data-w]').forEach(b => { b.onclick = () => { if (canAct()) { selected[match.turn] = Number(b.dataset.w); updateControls(); } }; });
      }
      select.value = String(sel); select.disabled = disabled;
      $('tanks-strip').querySelectorAll('[data-w]').forEach(b => { const on = Number(b.dataset.w) === sel; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); b.disabled = disabled; });
      if ($('tanks-wicon').dataset.id !== id) {
        $('tanks-wicon').dataset.id = id || ''; $('tanks-wicon').innerHTML = id ? iconSVG(id, 64) : '';
        const inf = id ? info(id) : null;
        $('tanks-wscore').innerHTML = inf ? `<b class="tk-k-${inf.score.kind}">${esc(inf.score.main)}</b> <span>${esc(inf.score.sub)}</span>` : '';
        $('tanks-description').textContent = inf ? inf.desc : '';
      }
      for (const kind of ['angle', 'power']) for (const suffix of ['', '-slider']) {
        const input = $('tanks-' + kind + suffix); if (document.activeElement !== input || suffix) input.value = String(t[kind]); input.disabled = disabled;
      }
      $('tanks-fire').disabled = disabled || !t.inventory.length;
      $('tanks-left').disabled = $('tanks-right').disabled = disabled || t.moves <= 0;
      const set = (el, v) => { if (el.textContent !== v) el.textContent = v; };
      set($('tanks-moves'), `${tr('RUCHY', 'MOVES')}: ${t.moves}`);
      set($('tanks-name-left'), match.tanks[0].name); set($('tanks-name-right'), match.tanks[1].name);
      set($('tanks-score-left'), String(match.tanks[0].score)); set($('tanks-score-right'), String(match.tanks[1].score));
      root.querySelector('.p1').classList.toggle('active', match.turn === 0 && match.phase !== 'done');
      root.querySelector('.p2').classList.toggle('active', match.turn === 1 && match.phase !== 'done');
      set($('tanks-volley'), mode === 'practice' ? tr('TRENING · ∞', 'PRACTICE · ∞') : `${tr('SALWA', 'VOLLEY')} ${Math.min(10, match.volley)} / 10`);
      set($('tanks-wind-chip'), windText());
      const status = match.phase === 'flight' ? tr('POCZEKAJ NA KONIEC SALWY…', 'RESOLVING SHOT…') : match.phase === 'done' ? tr('KONIEC MECZU', 'MATCH COMPLETE') : `${tr('TURA', 'TURN')}: ${t.name}${mode === 'cpu' && match.turn === 1 ? ` · CPU ${settings.level}` : ''}`;
      set($('tanks-turn'), status);
      $('tanks-canvas').style.cursor = canAct() ? 'crosshair' : 'default';
      if (match.phase === 'done' && $('tanks-result').hidden) {
        const result = $('tanks-result'); result.hidden = false;
        const a = match.tanks[0].score, b = match.tanks[1].score;
        result.innerHTML = `<h2>${a === b ? tr('REMIS!', 'DRAW!') : tr('WYGRYWA: ', 'WINNER: ') + esc(match.tanks[a > b ? 0 : 1].name)}</h2><p class="tk-note">${esc(match.tanks[0].name)} ${a} : ${b} ${esc(match.tanks[1].name)}</p><div class="tk-buttons"><button id="tanks-rematch" type="button">${tr('REWANŻ →', 'REMATCH →')}</button><button id="tanks-results-menu" type="button">MENU</button></div>`;
        $('tanks-rematch').onclick = newMatch; $('tanks-results-menu').onclick = menu;
        $('tanks-rematch').focus({ preventScroll: true });
      }
    }
    function sync() {
      if (!match) return;
      const key = match.phase === 'draft' ? 'draft:' + takenCount() + ':' + match.turn : 'battle';
      if (key !== rendered) { rendered = key; if (match.phase === 'draft') renderDraft(); else renderBattle(); }
      if (match.phase !== 'draft') updateControls();
    }
    function updateCPU(now) {
      if (!match || mode !== 'cpu' || match.turn !== 1 || !['draft', 'aim'].includes(match.phase)) { cpuAt = 0; cpuTurnKey = ''; return; }
      const key = match.phase + ':' + match.shotsTaken + ':' + takenCount();
      if (key !== cpuTurnKey) { cpuTurnKey = key; cpuAt = now + (match.phase === 'draft' ? 450 : 800); }
      if (now < cpuAt || !cpuAt) return;
      cpuAt = 0;
      let accepted = false;
      if (match.phase === 'draft') {
        const i = pickFreeIndex(match, n => Math.floor(Math.random() * n));   // only cards still on the table
        if (i >= 0 && match.choose(i)) { pickedBy[i] = 1; accepted = true; sound('pick'); }
      } else { const shot = match.suggestShot(settings.level); match.aim(shot.angle, shot.power); accepted = match.fire(shot.weaponIndex); if (accepted) sound('fire'); }
      if (!accepted) { cpuTurnKey = ''; cpuAt = now + 500; }
      sync();
    }

    // ----- rendering -----
    function paintTerrain() {
      if (terrainRevision === match.terrain.revision) return;
      terrainRevision = match.terrain.revision;
      const data = match.terrain.data, pixels = terrainPixels.data;
      for (let y = 0; y < E.H; y++) for (let x = 0; x < E.W; x++) {
        const i = y * E.W + x, p = i * 4, v = data[i];
        if (!v) { pixels[p + 3] = 0; continue; }
        const edge = y > 0 && !data[i - E.W], layer = ((y + Math.floor(Math.sin(x * .015) * 6)) / 13 | 0) % 4;
        const palette = v === 2 ? BOUNCY : edge ? GRASS : SOIL[layer];
        pixels[p] = palette[0]; pixels[p + 1] = palette[1]; pixels[p + 2] = palette[2]; pixels[p + 3] = 255;
      }
      tc.putImageData(terrainPixels, 0, 0);
      const top = x => { let y = 0; while (y < E.H && !data[y * E.W + x]) y++; return y; };
      ridge = { left: top(0), right: top(E.W - 1) };
    }
    function drawTank(c, t, i) {
      const px = Math.round(t.x), py = Math.round(t.y), pivotY = py + E.TANK.pivotDY, a = t.angle * Math.PI / 180;
      const dx = Math.cos(a), dy = -Math.sin(a), cs = Math.abs(dx) < .02 ? (i === 0 ? 1 : -1) : dx > 0 ? 1 : -1;
      // barrel first: it emerges from under the turret dome and ends exactly at the engine's muzzle point
      const mx = px + dx * E.TANK.muzzle, my = pivotY + dy * E.TANK.muzzle;
      c.lineCap = 'butt';
      c.strokeStyle = '#171320'; c.lineWidth = 6; c.beginPath(); c.moveTo(px, pivotY); c.lineTo(mx, my); c.stroke();
      c.strokeStyle = '#6a627a'; c.lineWidth = 3.4; c.beginPath(); c.moveTo(px, pivotY); c.lineTo(mx, my); c.stroke();
      c.strokeStyle = '#b9b2c4'; c.lineWidth = 1; c.beginPath(); c.moveTo(px + dx * 5 - dy * .9, pivotY + dy * 5 + dx * .9); c.lineTo(mx - dx * 4 - dy * .9, my - dy * 4 + dx * .9); c.stroke();
      c.strokeStyle = '#171320'; c.lineWidth = 7; c.beginPath(); c.moveTo(px + dx * 17, pivotY + dy * 17); c.lineTo(mx, my); c.stroke();
      c.strokeStyle = SKINS[i].b; c.lineWidth = 4.6; c.beginPath(); c.moveTo(px + dx * 17.6, pivotY + dy * 17.6); c.lineTo(mx - dx * .5, my - dy * .5); c.stroke();
      c.save(); c.translate(px, py); c.scale(cs, 1); c.drawImage(sprites[i], -10, -10); c.restore();
    }
    function drawAim(c, t, i) {
      const px = t.x, py = t.y + E.TANK.pivotDY, a = t.angle * Math.PI / 180, dx = Math.cos(a), dy = -Math.sin(a), len = t.power / 100 * AIM_RADIUS;
      c.save(); c.lineCap = 'round';
      c.strokeStyle = 'rgba(255,255,255,.28)'; c.lineWidth = 1.4; c.setLineDash([3, 5]); c.beginPath(); c.moveTo(px + dx * len, py + dy * len); c.lineTo(px + dx * AIM_RADIUS, py + dy * AIM_RADIUS); c.stroke();
      c.setLineDash([]); c.strokeStyle = 'rgba(16,10,28,.8)'; c.lineWidth = 4.4; c.beginPath(); c.moveTo(px + dx * 26, py + dy * 26); c.lineTo(px + dx * len, py + dy * len); c.stroke();
      c.strokeStyle = COLORS[i]; c.lineWidth = 2.2; c.beginPath(); c.moveTo(px + dx * 26, py + dy * 26); c.lineTo(px + dx * len, py + dy * len); c.stroke();
      for (const q of [.25, .5, .75, 1]) { const d = q * AIM_RADIUS; c.fillStyle = q === 1 ? 'rgba(255,255,255,.5)' : 'rgba(255,255,255,.35)'; c.beginPath(); c.arc(px + dx * d, py + dy * d, q === 1 ? 2.6 : 1.6, 0, 7); c.fill(); }
      const hx = px + dx * len, hy = py + dy * len;
      c.fillStyle = '#ffe9a8'; c.strokeStyle = '#2a1c34'; c.lineWidth = 2; c.beginPath(); c.arc(hx, hy, 6.5, 0, 7); c.fill(); c.stroke();
      c.fillStyle = COLORS[i]; c.beginPath(); c.arc(hx, hy, 2.8, 0, 7); c.fill();
      const label = `${tr('KĄT', 'ANGLE')} ${t.angle}° · ${tr('SIŁA', 'POWER')} ${t.power}`;
      c.font = `700 13px ${FONT_STACK}`; c.textAlign = 'center'; c.textBaseline = 'middle';
      const lx = Math.max(60, Math.min(E.W - 60, hx)), ly = hy < 24 ? hy + 20 : hy - 18, w = c.measureText(label).width + 12;
      c.fillStyle = 'rgba(16,10,28,.82)'; c.fillRect(lx - w / 2, ly - 10, w, 20); c.fillStyle = '#fff1d2'; c.fillText(label, lx, ly + .5);
      c.restore();
    }
    function drawWindsock(c, x, y, wind, time) {
      const dir = wind < 0 ? -1 : 1, lift = Math.min(1, Math.abs(wind) / 12);
      c.save(); c.translate(x, y); c.strokeStyle = '#d8cfe0'; c.lineWidth = 2; c.beginPath(); c.moveTo(0, 22); c.lineTo(0, 0); c.stroke();
      let px = 0, py = 0;
      const ang = wind ? (1 - lift) * Math.PI / 2 : Math.PI / 2;     // calm: the sock hangs down; strong wind: it flies flat
      for (let k = 0; k < 4; k++) {
        const wave = reduceMotion || !wind ? 0 : Math.sin(time * 5 - k * 1.1) * .12 * lift, th = ang + wave, len = 8, w0 = 8 - k * 1.6, w1 = 8 - (k + 1) * 1.6;
        const nx = px + Math.cos(th) * len * dir, ny = py + Math.sin(th) * len;
        const ox = -Math.sin(th) * dir, oy = Math.cos(th);   // unit normal (up to sign) of the segment
        c.fillStyle = k % 2 ? '#f3efe6' : '#e2573d'; c.beginPath();
        c.moveTo(px + ox * w0 / 2, py + oy * w0 / 2); c.lineTo(nx + ox * w1 / 2, ny + oy * w1 / 2); c.lineTo(nx - ox * w1 / 2, ny - oy * w1 / 2); c.lineTo(px - ox * w0 / 2, py - oy * w0 / 2); c.closePath(); c.fill();
        px = nx; py = ny;
      }
      c.restore();
    }
    function paint(now) {
      const cv = $('tanks-canvas'); if (!cv || !match || match.phase === 'draft') return;
      if (!view) layout();
      const c = cv.getContext('2d'), { s, ox, oy, w: cw, h: ch } = view, time = reduceMotion ? 0 : now / 1000;
      c.setTransform(dpr, 0, 0, dpr, 0, 0); c.imageSmoothingEnabled = false;
      const sky = c.createLinearGradient(0, 0, 0, ch); sky.addColorStop(0, '#120a24'); sky.addColorStop(.55, '#2c1d3c'); sky.addColorStop(1, '#67504a'); c.fillStyle = sky; c.fillRect(0, 0, cw, ch);
      c.fillStyle = 'rgba(255,244,214,.75)';
      for (let k = 0; k < 46; k++) { const sx = (Math.sin(k * 12.9898) * 43758.5453 % 1 + 1) % 1 * cw, sy = (Math.sin(k * 78.233) * 12543.331 % 1 + 1) % 1 * (oy + E.H * s * .42); c.fillRect(sx, sy, k % 5 ? 1 : 2, k % 5 ? 1 : 2); }
      c.save(); c.translate(ox, oy); c.scale(s, s);
      const x0 = -ox / s - 4, x1 = (cw - ox) / s + 4;
      // Arena scenery is cosmetic, not a claimed elevation profile of the real map.
      c.fillStyle = '#e6d4aa'; c.beginPath(); c.arc(818, 52, 16, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#2c2638'; c.beginPath(); c.moveTo(x0, E.H); for (let x = x0; x <= x1; x += 12) c.lineTo(x, 226 + Math.sin(x * .008) * 20 + Math.sin(x * .024) * 7); c.lineTo(x1, E.H); c.fill();
      c.fillStyle = '#231b30';
      for (const x of [-160, -110, 45, 76, 343, 376, 689, 735, 893, 1010, 1070]) { c.fillRect(x, 204, 4, 33); c.beginPath(); c.moveTo(x - 14, 216); c.lineTo(x + 2, 175 - (Math.abs(x) % 17)); c.lineTo(x + 18, 216); c.fill(); }
      c.fillRect(495, 200, 41, 28); c.beginPath(); c.moveTo(489, 200); c.lineTo(515, 181); c.lineTo(542, 200); c.fill();
      c.fillRect(561, 177, 14, 51); c.beginPath(); c.moveTo(556, 177); c.lineTo(568, 154); c.lineTo(580, 177); c.fill(); c.fillRect(567, 144, 2, 15); c.fillRect(563, 149, 10, 2);
      if (windNow) { // drifting streaks: purely cosmetic, direction and speed follow the real wind
        c.strokeStyle = 'rgba(220,235,255,.22)'; c.lineWidth = 1.2;
        for (let k = 0; k < 16; k++) {
          const span = x1 - x0 + 160, base = (k * 97) % span, yy = 20 + (k * 53) % 170, sp = 18 + Math.abs(windNow) * 9;
          let xx = (base + time * sp * Math.sign(windNow)) % span; if (xx < 0) xx += span; xx += x0 - 80;
          c.beginPath(); c.moveTo(xx, yy); c.lineTo(xx + Math.sign(windNow) * (8 + Math.abs(windNow) * 1.6), yy); c.stroke();
        }
      }
      paintTerrain(); c.drawImage(terrainCanvas, 0, 0);
      if (ridge) { // bands left and right of the battlefield continue the edge columns instead of showing empty bars
        if (x0 < 0) { c.fillStyle = 'rgb(72,96,31)'; c.fillRect(x0, ridge.left, -x0, E.H - ridge.left + 1); c.fillStyle = 'rgb(133,164,59)'; c.fillRect(x0, ridge.left, -x0, 1); }
        if (x1 > E.W) { c.fillStyle = 'rgb(72,96,31)'; c.fillRect(E.W, ridge.right, x1 - E.W, E.H - ridge.right + 1); c.fillStyle = 'rgb(133,164,59)'; c.fillRect(E.W, ridge.right, x1 - E.W, 1); }
      }
      c.save(); c.globalAlpha = .65;
      for (let i = 0; i < trail.length; i++) { const p = trail[i]; c.fillStyle = p.color; c.fillRect(p.x, p.y, 2, 2); } c.restore();
      match.tanks.forEach((t, i) => drawTank(c, t, i));
      match.tanks.forEach((t, i) => {
        const active = match.turn === i && match.phase === 'aim', bob = active && !reduceMotion ? Math.sin(time * 6) * 2 : 0;
        c.font = `700 12px ${FONT_STACK}`; c.textAlign = 'center'; c.textBaseline = 'alphabetic'; c.lineWidth = 3; c.strokeStyle = 'rgba(16,10,28,.85)'; c.strokeText(t.name, t.x, t.y - 38); c.fillStyle = active ? '#fff1d2' : COLORS[i]; c.fillText(t.name, t.x, t.y - 38);
        if (active) { c.fillStyle = COLORS[i]; c.beginPath(); c.moveTo(t.x - 5, t.y - 33 + bob); c.lineTo(t.x + 5, t.y - 33 + bob); c.lineTo(t.x, t.y - 27 + bob); c.fill(); }
      });
      if (canAct()) drawAim(c, match.tanks[match.turn], match.turn);
      for (const p of match.projectiles || []) { c.fillStyle = p.color || COLORS[match.turn]; c.strokeStyle = 'rgba(16,10,28,.8)'; c.lineWidth = 1; c.beginPath(); c.arc(p.x, p.y, p.r || 2.8, 0, Math.PI * 2); c.fill(); c.stroke(); }
      for (const e of match.effects || []) {
        const age = e.age || 0, life = e.life || .7, alpha = Math.max(0, 1 - age / life), r = e.r || e.radius || 8;
        c.save();
        if (e.type === 'laser') { c.globalAlpha = alpha; c.lineCap = 'round'; c.strokeStyle = e.color || '#ff2b2b'; c.lineWidth = 5; c.beginPath(); c.moveTo(e.x, e.y); c.lineTo(e.x2, e.y2); c.stroke(); c.strokeStyle = '#fff'; c.lineWidth = 1.6; c.stroke(); }
        else if (e.type === 'marker') { c.globalAlpha = Math.min(1, alpha * 2); c.strokeStyle = '#fff'; c.lineWidth = 2; c.beginPath(); c.arc(e.x, e.y, r, 0, 7); c.stroke(); c.beginPath(); c.moveTo(e.x - r - 4, e.y); c.lineTo(e.x + r + 4, e.y); c.moveTo(e.x, e.y - r - 4); c.lineTo(e.x, e.y + r + 4); c.stroke(); }
        else if (e.type === 'fire') { c.globalAlpha = Math.min(1, alpha * 2); c.fillStyle = e.color || '#ff8a1f'; c.beginPath(); c.arc(e.x, e.y, 3, 0, 7); c.fill(); }
        else { c.globalAlpha = alpha * .8; c.fillStyle = e.color || '#ed6c6b'; c.beginPath(); c.arc(e.x, e.y, Math.max(1, r * (.3 + .7 * (1 - alpha))), 0, Math.PI * 2); c.fill(); c.globalAlpha = alpha * .9; c.strokeStyle = '#ffe0a4'; c.lineWidth = 2; c.stroke(); }
        c.restore();
      }
      c.textAlign = 'center'; c.textBaseline = 'alphabetic'; c.font = `700 17px ${FONT_STACK}`; c.lineWidth = 4; c.strokeStyle = 'rgba(16,10,28,.9)';
      for (const m of match.messages || []) { c.globalAlpha = Math.max(0, 1 - (m.age || 0) / (m.life || 1.5)); const my = m.y - (m.age || 0) * 20, txt = String(m.text || ''); c.strokeText(txt, m.x, my); c.fillStyle = m.color || '#ffe0a4'; c.fillText(txt, m.x, my); } c.globalAlpha = 1;
      c.restore();
      // screen-space HUD: wind pill with windsock (always visible, honest units 0..20)
      const pw = 196, ph = 46, hx = Math.round(cw / 2 - pw / 2), hy = 8;
      c.fillStyle = 'rgba(16,10,28,.78)'; c.strokeStyle = 'rgba(200,170,225,.45)'; c.lineWidth = 1; c.beginPath(); c.rect(hx + .5, hy + .5, pw, ph); c.fill(); c.stroke();
      drawWindsock(c, hx + 24, hy + 12, windNow, time);
      c.textBaseline = 'alphabetic'; c.textAlign = 'left'; c.font = `600 11px ${FONT_STACK}`; c.fillStyle = '#c5b5d1'; c.fillText(tr('WIATR', 'WIND'), hx + 50, hy + 17);
      c.font = `700 18px ${FONT_STACK}`; c.fillStyle = '#fff1d2'; c.fillText(windNow ? `${windNow < 0 ? '←' : '→'} ${Math.abs(windNow)} / ${WIND_MAX}` : tr('brak', 'none'), hx + 50, hy + 38);
    }
    function loop(now) {
      if (destroyed) return;
      if (!last) last = now;
      acc += Math.min(.15, (now - last) / 1000); last = now;
      if (match) {
        if (match.shotsTaken !== lastShot) { lastShot = match.shotsTaken; trail = []; }
        let steps = 0;
        while (acc >= 1 / 60 && steps++ < 10) { match.step(1 / 60); acc -= 1 / 60; }
        if (steps >= 10) acc = 0;
        for (const p of match.projectiles || []) trail.push({ x: p.x, y: p.y, color: p.color || COLORS[match.turn] });
        if (trail.length > 1600) trail.splice(0, trail.length - 1600);
        const effects = new Set(match.effects || []);
        if ([...effects].some(f => !lastEffects.has(f) && ['blast', 'explosion'].includes(f.type))) sound('blast'); lastEffects = effects;
        sync(); updateCPU(now); paint(now);
      } else acc = 0;
      frame = requestAnimationFrame(loop);
    }
    function onKey(e) {
      if (destroyed) return;
      if (e.code === 'Tab') {
        const controls = [...root.querySelectorAll('button,input,select,[tabindex="0"]')].filter(el => !el.disabled && el.getClientRects().length);
        if (controls.length) { const first = controls[0], lastControl = controls[controls.length - 1]; if (!root.contains(document.activeElement)) { e.preventDefault(); (e.shiftKey ? lastControl : first).focus(); } else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); lastControl.focus(); } else if (!e.shiftKey && document.activeElement === lastControl) { e.preventDefault(); first.focus(); } }
        e.stopImmediatePropagation(); return;
      }
      if (e.code === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); if (match) menu(); else close(); return; }
      const typing = e.target && e.target.matches && e.target.matches('input,select,textarea');
      const nativeButton = e.target && e.target.matches && e.target.matches('button') && ['Enter', 'Space'].includes(e.code);
      if (typing || nativeButton) { e.stopImmediatePropagation(); return; }
      e.stopImmediatePropagation();
      if (e.code === 'KeyF' && !e.repeat && fsSupported() && root.querySelector('#tanks-fullscreen')) { e.preventDefault(); toggleFullscreen(); return; }
      if (!canAct()) return;
      const t = match.tanks[match.turn];
      const action = { ArrowLeft: () => match.aim(t.angle + 1, t.power), ArrowRight: () => match.aim(t.angle - 1, t.power), ArrowUp: () => match.aim(t.angle, t.power + 1), ArrowDown: () => match.aim(t.angle, t.power - 1),
        KeyA: () => { selected[match.turn] = (selected[match.turn] - 1 + t.inventory.length) % t.inventory.length; }, KeyZ: () => { selected[match.turn] = (selected[match.turn] + 1) % t.inventory.length; },
        Comma: () => { if (!e.repeat) match.move(-1); }, Period: () => { if (!e.repeat) match.move(1); }, Space: () => { if (!e.repeat) fire(); } }[e.code];
      if (action) { e.preventDefault(); action(); updateControls(); }
    }
    function onKeyUp(e) { if (!destroyed) e.stopImmediatePropagation(); }
    window.addEventListener('keydown', onKey, true); window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('resize', layout);
    root.addEventListener('pointerdown', e => e.stopPropagation());
    menu(); frame = requestAnimationFrame(loop);
    return { get match() { return match; }, get mode() { return mode; }, get view() { return view; }, destroy() {
      destroyed = true; cancelAnimationFrame(frame); window.removeEventListener('keydown', onKey, true); window.removeEventListener('keyup', onKeyUp, true); window.removeEventListener('resize', layout);
      document.removeEventListener('fullscreenchange', onFullscreenChange); document.removeEventListener('webkitfullscreenchange', onFullscreenChange);
      if (ro) ro.disconnect();
      try { if (fsElement() === root) (document.exitFullscreen || document.webkitExitFullscreen).call(document); } catch (e) { /* already out */ }
      if (audio) audio.close().catch(() => {}); if (oldFocus && oldFocus.isConnected) oldFocus.focus({ preventScroll: true });
    } };
  }
  window.ARK_TANKS_UI = { create, helpers: { FONT_STACK, AIM_RADIUS, WIND_MAX, WIND_LEVELS, DEFAULT_SETTINGS, sanitizeSettings, windValue, fitView, pointToLogical, aimFromPoint, pickFreeIndex, weaponInfo, iconSVG, tankGeometry } };
})();
