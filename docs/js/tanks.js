/* WOJNA O MIEDZĘ: village entry only. Simulation, UI and CSS load on first visit.
   The battlefield is independent of the village map and never modifies its terrain/saves. */
'use strict';
(() => {
  function install() {
    const A = window.ARK;
    if (!A || A.tanks) return;
    let root = null, app = null, loading = null, generation = 0, previousFocus = null;
    const PL = A.LANG === 'pl';
    const title = PL ? 'WOJNA O MIEDZĘ' : 'FIELD ARTILLERY';
    const api = A.tanks = {
      venue: null,
      get busy() { return !!root; },
      get match() { return app ? app.match : null; },
      get mode() { return app ? app.mode : null; },
      open, close,
    };
    function script(src, global) {
      if (window[global]) return Promise.resolve();
      return new Promise((resolve, reject) => {
        const el = document.createElement('script'); el.src = src;
        el.onload = () => window[global] ? resolve() : reject(new Error('Module unavailable: ' + src));
        el.onerror = () => { el.remove(); reject(new Error('Could not load: ' + src)); };
        document.head.appendChild(el);
      });
    }
    function load() {
      if (!loading) loading = (async () => {
        if (!document.getElementById('tanks-css')) await new Promise((resolve, reject) => {
          const el = document.createElement('link'); el.id = 'tanks-css'; el.rel = 'stylesheet'; el.href = 'tanks.css';
          el.onload = resolve; el.onerror = () => { el.remove(); reject(new Error('Could not load tanks.css')); };
          document.head.appendChild(el);
        });
        await script('js/tanks-engine.js', 'ARK_TANKS_ENGINE');
        await script('js/tanks-ui.js', 'ARK_TANKS_UI');
      })().catch(error => { loading = null; throw error; });
      return loading;
    }
    async function open() {
      if (root || A.scene !== 'play' || A.room || A.talk || A.HOOKS.busy.some(f => f())) return false;
      const gen = ++generation;
      previousFocus = document.activeElement;
      A.keys.clear(); if (A.joy) { A.joy.x = 0; A.joy.y = 0; }
      root = document.createElement('section'); root.id = 'tanks-overlay'; root.tabIndex = -1;
      root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-label', title);
      root.style.cssText = 'position:fixed;inset:0;z-index:10040;background:#100d1c;color:#f9f1df;font:18px PixelifySans,sans-serif;overflow:auto';
      const msg = document.createElement('p'); msg.textContent = PL ? 'ŁADOWANIE ARTYLERII…' : 'LOADING ARTILLERY…';
      msg.setAttribute('role', 'status'); msg.style.padding = '24px';
      root.appendChild(msg); document.body.appendChild(root); root.focus();
      try {
        await load();
        if (gen !== generation || !root) return false;
        app = window.ARK_TANKS_UI.create({ A, root, close, PL });
        return true;
      } catch (error) {
        if (gen !== generation || !root) return false;
        msg.textContent = PL ? 'Nie udało się załadować gry. Możesz spróbować ponownie.' : 'Could not load the game. Try again.';
        msg.setAttribute('role', 'alert');
        const retry = document.createElement('button'); retry.textContent = PL ? 'SPRÓBUJ PONOWNIE' : 'RETRY';
        retry.onclick = () => { close(); open(); };
        const leave = document.createElement('button'); leave.textContent = PL ? 'WYJDŹ' : 'LEAVE'; leave.onclick = close;
        root.append(retry, leave); retry.focus(); return false;
      }
    }
    function close() {
      generation++;
      if (app) app.destroy(); app = null;
      if (root) root.remove(); root = null; A.keys.clear();
      if (previousFocus && previousFocus.isConnected && previousFocus.focus) previousFocus.focus({ preventScroll: true });
    }
    window.addEventListener('keydown', e => {
      if (!root || app) return;
      e.stopImmediatePropagation();
      if (e.code === 'Escape') { e.preventDefault(); close(); }
      else if (e.code !== 'Tab' && !['BUTTON', 'INPUT', 'SELECT'].includes(e.target && e.target.tagName)) e.preventDefault();
    }, true);
    window.addEventListener('keyup', e => { if (root && !app) e.stopImmediatePropagation(); }, true);
    A.HOOKS.busy.push(() => !!root);
    A.HOOKS.blocksPlayer.push(() => !!root);
    // Resolve against the current collision/reachability data, not a historical map coordinate.
    queueMicrotask(() => {
      const r = A.MAP.range, G = window.__game;
      if (!r || !G || typeof G.isSpawnReachable !== 'function') return;
      const occupied = [
        { x: r.x + 40, y: r.y + 22 },
        ...(A.ITEMS.npcs || []), ...(A.ITEMS.boards || []),
        ...Object.values((A.board && A.board.venues) || {}),
      ];
      for (let radius = 0; radius <= 170 && !api.venue; radius += 12) for (let a = 0; a < Math.PI * 2; a += .4) {
        const x = Math.round(r.x - 100 + Math.cos(a) * radius), y = Math.round(r.y + 70 + Math.sin(a) * radius);
        if (x < 30 || y < 40 || x > A.MAP.w - 30 || y > A.MAP.h - 30 || occupied.some(p => Math.hypot(p.x - x, p.y - y) < 55)) continue;
        if (!A.blocked(x, y) && G.isSpawnReachable(x, y)) { api.venue = { x, y }; break; }
      }
    });
    A.HOOKS.near.push(() => (!api.venue || root || A.HOOKS.busy.some(f => f()) ? [] : [{ ...api.venue, r: 30, onInteract: open }]));
    A.HOOKS.minimap.push(dot => { if (api.venue) dot(api.venue.x, api.venue.y, '#d58cff'); });
    A.HOOKS.world.push((push, S, inView) => {
      const v = api.venue; if (!v || !inView(v.x, v.y)) return;
      push(v.y, () => {
        const [x, y] = S(v.x, v.y), z = A.zoom, c = A.ctx;
        c.save(); A.shadow(x, y, z, 7);
        c.fillStyle = '#74513a'; c.fillRect(x - z, y - 29 * z, 2 * z, 29 * z);
        c.fillStyle = '#9b5cc5'; c.fillRect(x + z, y - 29 * z, 17 * z, 11 * z);
        c.fillStyle = '#f2dfae'; c.fillRect(x + 4 * z, y - 24 * z, 10 * z, 2 * z);
        c.font = `${6 * z}px PixelifySans`; c.textAlign = 'center'; c.textBaseline = 'middle';
        const text = PL ? 'WOJNA O MIEDZĘ' : 'ARTILLERY', w = c.measureText(text).width + 6 * z;
        c.fillStyle = '#100d1ce8'; c.fillRect(x - w / 2, y - 42 * z, w, 9 * z);
        c.fillStyle = '#f3d48a'; c.fillText(text, x, y - 37 * z); c.restore();
      });
    });
  }
  window.addEventListener('ark-ready', install);
  if (window.ARK) install();
})();
