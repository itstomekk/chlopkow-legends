/* ARENA SOUND — synthesised effects for ZADYMA / KRETOWISKO (WebAudio, no samples). Loaded on demand with arena-game.js.
   Effects only: music.js keeps the village music silent while these boards are open. Muted together with the game's music toggle. */
'use strict';
(function () {
  const G = window.__arena = window.__arena || {};
  let AC = null, NOISE = null;
  const muted = () => { try { return localStorage.getItem('arek-music-muted') === '1'; } catch (e) { return false; } };
  function ctx() {
    if (muted()) return null;
    try {
      if (!AC) AC = new (window.AudioContext || window.webkitAudioContext)(); if (AC.state === 'suspended') AC.resume();
      if (!NOISE) { NOISE = AC.createBuffer(1, AC.sampleRate, AC.sampleRate); const d = NOISE.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; } return AC;
    } catch (e) { return null; }
  }
  G.sound = function () {
    const ac = ctx(), log = []; let last = {}, n = 0; const count = k => { log.push(k); if (log.length > 60) log.shift(); n++; };
    if (!ac) return { play: k => count(k), beds() {}, dispose() {}, debug: () => ({ on: false, n, log: log.slice() }) };
    const master = ac.createGain(); master.gain.value = .55; const comp = ac.createDynamicsCompressor(); master.connect(comp); comp.connect(ac.destination);
    const out = (vol, pan) => { const g = ac.createGain(); g.gain.value = vol; if (ac.createStereoPanner) { const p = ac.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan)); g.connect(p); p.connect(master); } else g.connect(master); return g; };
    function noise(o, dur, type, f0, f1, vol, at = 0, q = .8) { const t = ac.currentTime + at, s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(); s.buffer = NOISE; s.loop = true; f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.001, t + dur); s.connect(f); f.connect(g); g.connect(o); s.start(t, Math.random() * .8); s.stop(t + dur); }
    function tone(o, dur, type, f0, f1, vol, at = 0) { const t = ac.currentTime + at, s = ac.createOscillator(), g = ac.createGain(); s.type = type; s.frequency.setValueAtTime(f0, t); s.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.001, t + dur); s.connect(g); g.connect(o); s.start(t); s.stop(t + dur); }
    const jet = ac.createBufferSource(), jf = ac.createBiquadFilter(), jg = ac.createGain(); jet.buffer = NOISE; jet.loop = true; jf.type = 'bandpass'; jf.frequency.value = 620; jf.Q.value = .7; jg.gain.value = 0; jet.connect(jf); jf.connect(jg); jg.connect(master); jet.start();
    const SHOT = {
      gwozdziarka: o => { noise(o, .05, 'highpass', 3000, 1500, .5); tone(o, .04, 'square', 900, 300, .15); }, kartoflanka: o => { noise(o, .1, 'lowpass', 2400, 300, .8); tone(o, .08, 'triangle', 260, 90, .5); }, dubeltowka: o => { noise(o, .28, 'lowpass', 3200, 160, 1); tone(o, .16, 'sine', 160, 45, .8); },
      wiatrowka: o => { noise(o, .12, 'highpass', 5000, 1200, .7); tone(o, .06, 'square', 1500, 400, .1); }, sztucer: o => { noise(o, .5, 'lowpass', 5000, 120, 1.1); tone(o, .3, 'sine', 130, 35, 1); noise(o, .7, 'bandpass', 900, 200, .25, .08); }, siewnik: o => { noise(o, .08, 'lowpass', 1900, 300, .7); tone(o, .06, 'square', 190, 80, .2); }, sieczkarnia: o => { noise(o, .05, 'bandpass', 1500, 600, .6); },
      kapiszon: o => { noise(o, .08, 'highpass', 2500, 900, .6); }, bimbromiot: o => { tone(o, .16, 'sine', 420, 110, .8); noise(o, .1, 'lowpass', 900, 200, .4); }, bazuka: o => { noise(o, .4, 'bandpass', 400, 1600, .7); }, opalarka: o => { noise(o, .12, 'lowpass', 900, 400, .25); }, gnoj: o => { noise(o, .16, 'lowpass', 600, 120, .9); }, widly: o => { noise(o, .12, 'bandpass', 900, 2600, .5); }, pila: o => { tone(o, .07, 'sawtooth', 95 + Math.random() * 25, 80, .22); },
      kura: o => { tone(o, .09, 'square', 700, 1150, .12); tone(o, .14, 'square', 900, 500, .12, .1); }, dzik: o => { tone(o, .3, 'sawtooth', 120, 60, .3); noise(o, .3, 'lowpass', 500, 150, .4); },
    };
    const FX = {
      shot: (o, e) => (SHOT[e.w] || (q => { tone(q, .1, 'sine', 500, 240, .35); }))(o), boom: (o, e) => { noise(o, .55, 'lowpass', 1500, 60, 1.2); tone(o, .4, 'sine', 120, 28, 1.1); if (e.r > 40) noise(o, .9, 'lowpass', 400, 60, .4, .1); }, spark: o => noise(o, .03, 'highpass', 4000, 2500, .12), hurt: o => { noise(o, .06, 'lowpass', 900, 200, .4); },
      die: o => { tone(o, .35, 'square', 340, 90, .22); noise(o, .25, 'lowpass', 700, 100, .5); }, jump: o => tone(o, .09, 'sine', 210, 330, .12), land: o => noise(o, .09, 'lowpass', 420, 90, .4), reload: o => { tone(o, .03, 'square', 700, 500, .1); tone(o, .03, 'square', 500, 380, .1, .14); }, loaded: o => { tone(o, .04, 'square', 480, 900, .13); }, swap: o => tone(o, .03, 'square', 620, 520, .07),
      throw: o => noise(o, .12, 'bandpass', 600, 1500, .3), clink: o => tone(o, .05, 'triangle', 1700 + Math.random() * 500, 1200, .1), dig: o => noise(o, .1, 'lowpass', 700, 160, .5), splat: o => noise(o, .16, 'lowpass', 500, 90, .7), rope: o => noise(o, .16, 'bandpass', 900, 2200, .3), hook: o => tone(o, .06, 'square', 1200, 700, .1), cluck: o => { tone(o, .05, 'square', 820, 1200, .1); tone(o, .06, 'square', 1000, 620, .1, .06); },
      pick: o => { tone(o, .07, 'triangle', 620, 620, .3); tone(o, .12, 'triangle', 930, 930, .3, .07); }, steal: o => rooster(o), cap: o => { rooster(o); [523, 659, 784].forEach((f, i) => tone(o, .16, 'triangle', f, f, .3, .5 + i * .1)); }, back: o => { tone(o, .1, 'triangle', 500, 700, .25); }, over: o => [784, 659, 523, 392].forEach((f, i) => tone(o, .22, 'triangle', f, f, .35, i * .16)), go: o => { noise(o, .25, 'highpass', 3000, 400, .5); rooster(o); }, tick: o => tone(o, .06, 'square', 880, 880, .1),
    };
    function rooster(o) { tone(o, .09, 'sawtooth', 620, 760, .12); tone(o, .09, 'sawtooth', 700, 880, .12, .11); tone(o, .4, 'sawtooth', 1150, 640, .16, .23); }
    return {
      play(k, e, vol = 1, pan = 0) { if (!FX[k] || vol < .03) return; const t = ac.currentTime, id = k + (e && e.w || ''); if (last[id] && t - last[id] < (k === 'boom' ? .03 : .045)) return; last[id] = t; count(k); FX[k](out(vol, pan), e || {}); },
      beds(level) { jg.gain.setTargetAtTime(level * .35, ac.currentTime, .04); },
      dispose() { master.gain.setTargetAtTime(0, ac.currentTime, .04); setTimeout(() => { try { jet.stop(); master.disconnect(); comp.disconnect(); } catch (e) { /* already gone */ } }, 250); },
      debug: () => ({ on: true, ctx: ac.state, n, log: log.slice() }),
    };
  };
})();
