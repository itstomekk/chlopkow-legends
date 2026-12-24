/* WERTEPY sound: a small two-stroke engine and a few effects, synthesised here (WebAudio, no samples). Muted with the game's music toggle. */
'use strict';
(function () {
  const G = window.__wertepy = window.__wertepy || {}; let AC = null, NOISE = null;
  const muted = () => { try { return localStorage.getItem('arek-music-muted') === '1'; } catch (e) { return false; } };
  function ctx() {
    if (muted()) return null;
    try { if (!AC) AC = new (window.AudioContext || window.webkitAudioContext)(); if (AC.state === 'suspended') AC.resume(); if (!NOISE) { NOISE = AC.createBuffer(1, AC.sampleRate, AC.sampleRate); const d = NOISE.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; } return AC; } catch (e) { return null; }
  }
  G.sound = function () {
    const ac = ctx(), counts = {}, count = k => { counts[k] = (counts[k] || 0) + 1; };
    if (!ac) return { play: count, engine() {}, dispose() {}, debug: () => ({ on: false, counts: { ...counts } }) };
    const master = ac.createGain(); master.gain.value = .6; master.connect(ac.destination);
    const eng = ac.createGain(); eng.gain.value = 0; const low = ac.createBiquadFilter(); low.type = 'lowpass'; low.frequency.value = 500; eng.connect(low); low.connect(master);
    const o1 = ac.createOscillator(), o2 = ac.createOscillator(); o1.type = 'sawtooth'; o2.type = 'square'; o1.frequency.value = 40; o2.frequency.value = 20; const g2 = ac.createGain(); g2.gain.value = .5; o1.connect(eng); o2.connect(g2); g2.connect(eng); o1.start(); o2.start();
    const tone = (f0, f1, dur, vol, type = 'square', at = 0) => { const t = ac.currentTime + at, o = ac.createOscillator(), g = ac.createGain(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.001, t + dur); o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + .02); };
    const noise = (dur, f0, f1, vol) => { const t = ac.currentTime, s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(); s.buffer = NOISE; f.type = 'lowpass'; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.001, t + dur); s.connect(f); f.connect(g); g.connect(master); s.start(t, Math.random() * .5); s.stop(t + dur); };
    const FX = {
      egg() { tone(880, 880, .06, .12, 'triangle'); tone(1320, 1320, .1, .12, 'triangle', .06); }, last() { [660, 880, 1100].forEach((f, i) => tone(f, f, .1, .13, 'triangle', i * .07)); }, turn() { noise(.08, 1800, 500, .16); }, thud() { noise(.1, 420, 90, .4); },
      crash() { noise(.4, 1800, 90, .6); tone(220, 50, .35, .2, 'sawtooth'); }, done() { [523, 659, 784, 659, 1047].forEach((f, i) => tone(f, f, .15, .13, 'triangle', i * .11)); }, tick() { tone(520, 520, .06, .1); }, go() { tone(1040, 1040, .2, .1); },
    }; let last = 0;
    return {
      play(k) { if (!FX[k]) return; const t = ac.currentTime; if (k === 'thud') { if (t - last < .09) return; last = t; } count(k); FX[k](); },
      engine(rev, gas) { const t = ac.currentTime, f = 38 + rev * 105 + (gas ? 14 : 0); o1.frequency.setTargetAtTime(f, t, .05); o2.frequency.setTargetAtTime(f / 2, t, .05); low.frequency.setTargetAtTime(gas ? 1100 : 480, t, .05); eng.gain.setTargetAtTime(rev < 0 ? 0 : gas ? .13 : .06, t, .06); },
      dispose() { master.gain.setTargetAtTime(0, ac.currentTime, .04); setTimeout(() => { try { o1.stop(); o2.stop(); master.disconnect(); } catch (e) { /* already gone */ } }, 250); },
      debug: () => ({ on: true, counts: { ...counts } }),
    };
  };
})();
