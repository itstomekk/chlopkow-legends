/* BITWA O STODOŁĘ — sound, synthesised with WebAudio in our own code (no samples, none of the original game's
   melodies). Loaded on demand by boards/stodola.js. One session per run:
     engine  a chugging bed under the players' combines: slow and low when idling, faster, higher and louder when driving
     one-shots: shot, straw, stone, explosion, mow, appear (bonus), pickup, life, barn (destroyed), clear (stage won),
                jingle (stage start), lose
   Muted together with the game's music toggle (localStorage 'arek-music-muted', or MUSIC.muted for ?music=0).
   Diagnostics for tests: session.debug() -> { on, muted, ctx, engine: 'off'|'idle'|'drive', events, counts, rms }. */
'use strict';
(function () {
  const S = window.__stodola = window.__stodola || {};
  let AC = null, NOISE = null;
  const muted = () => {
    try { if (localStorage.getItem('arek-music-muted') === '1') return true; } catch (e) { /* private mode */ }
    return !!(window.MUSIC && window.MUSIC.muted);
  };
  function ctx() {
    if (muted()) return null;
    try {
      if (!AC) AC = new (window.AudioContext || window.webkitAudioContext)();
      if (AC.state === 'suspended') AC.resume();
      if (!NOISE) { NOISE = AC.createBuffer(1, AC.sampleRate * 2, AC.sampleRate); const d = NOISE.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
      return AC;
    } catch (e) { return null; }
  }

  function session() {
    const ac = ctx(), events = [], counts = {};
    let engine = 'off';
    const log = k => { counts[k] = (counts[k] || 0) + 1; events.push(k); if (events.length > 60) events.shift(); };
    const debug = extra => Object.assign({ on: false, muted: muted(), ctx: null, engine, events: events.slice(), counts: Object.assign({}, counts), rms: 0 }, extra);
    const NAMES = ['shot', 'straw', 'stone', 'explosion', 'mow', 'appear', 'pickup', 'life', 'barn', 'clear', 'jingle', 'lose', 'tick', 'doors'];
    if (!ac) {   // muted or no WebAudio: keep the event log, play nothing
      const idle = { engine(m) { engine = m; }, dispose() { engine = 'off'; }, debug: () => debug() };
      for (const n of NAMES) idle[n] = () => log(n);
      return idle;
    }
    const master = ac.createGain(); master.gain.value = .8; master.connect(ac.destination);
    const an = ac.createAnalyser(); an.fftSize = 2048; master.connect(an);
    const sink = ac.createGain(); sink.gain.value = 0; an.connect(sink); sink.connect(ac.destination);
    const buf = new Float32Array(an.fftSize);

    // engine: two low oscillators through a low-pass, their level pulsed by an LFO (the chug of a diesel)
    const low = ac.createBiquadFilter(); low.type = 'lowpass'; low.frequency.value = 260;
    const body = ac.createGain(); body.gain.value = .6; const out = ac.createGain(); out.gain.value = 0;
    const o1 = ac.createOscillator(), o2 = ac.createOscillator(), lfo = ac.createOscillator(), depth = ac.createGain();
    o1.type = 'sawtooth'; o2.type = 'square'; o1.frequency.value = 44; o2.frequency.value = 33;
    lfo.type = 'square'; lfo.frequency.value = 9; depth.gain.value = .4;
    lfo.connect(depth); depth.connect(body.gain); o1.connect(low); o2.connect(low); low.connect(body); body.connect(out); out.connect(master);
    o1.start(); o2.start(); lfo.start();
    let dead = false;

    const T = () => ac.currentTime;
    function setEngine(mode) {
      if (dead || mode === engine) return;
      engine = mode; const t = T(), drive = mode === 'drive';
      out.gain.setTargetAtTime(mode === 'off' ? 0 : drive ? .1 : .055, t, .06);
      o1.frequency.setTargetAtTime(drive ? 74 : 44, t, .09); o2.frequency.setTargetAtTime(drive ? 55.5 : 33, t, .09);
      lfo.frequency.setTargetAtTime(drive ? 19 : 9, t, .09); low.frequency.setTargetAtTime(drive ? 520 : 260, t, .1);
    }
    function tone(f0, f1, dur, vol, type = 'square', at = 0) {
      const o = ac.createOscillator(), g = ac.createGain(), t = T() + at;
      o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
      g.gain.setValueAtTime(.0001, t); g.gain.linearRampToValueAtTime(vol, t + .006); g.gain.exponentialRampToValueAtTime(.0008, t + dur);
      o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + .02);
    }
    function noise(dur, f0, f1, vol, type = 'lowpass', at = 0) {
      const s = ac.createBufferSource(), fl = ac.createBiquadFilter(), g = ac.createGain(), t = T() + at;
      s.buffer = NOISE; fl.type = type; fl.frequency.setValueAtTime(f0, t); fl.frequency.exponentialRampToValueAtTime(f1, t + dur);
      g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.0008, t + dur);
      s.connect(fl); fl.connect(g); g.connect(master); s.start(t, Math.random()); s.stop(t + dur + .02);
    }
    const tune = (notes, step, vol, type) => notes.forEach((f, i) => { if (f) tone(f, f, step * 1.6, vol, type, i * step); });

    // short gaps between repeats of the same quiet effect, so volleys and mowing do not turn into a roar
    const last = {};
    const fx = {
      shot() { tone(520, 130, .11, .09); noise(.07, 3000, 600, .12); },
      straw() { noise(.1, 3200, 900, .2, 'bandpass'); },
      stone() { tone(1750, 950, .09, .08, 'triangle'); noise(.05, 6000, 3000, .1, 'highpass'); },
      explosion() { noise(.45, 1400, 80, .55); tone(130, 36, .35, .3, 'sine'); },
      mow() { noise(.07, 5200, 2600, .07, 'highpass'); },
      appear() { tune([659, 0, 880, 1175], .07, .07, 'triangle'); },
      pickup() { tune([523, 659, 784, 1047, 1319], .055, .07, 'square'); },
      life() { tune([784, 988, 784, 988, 1175], .08, .08, 'square'); },
      barn() { noise(1.3, 2200, 60, .8); tone(220, 34, 1.1, .2, 'sawtooth'); noise(.5, 5000, 800, .25, 'highpass', .12); },
      clear() { tune([587, 0, 587, 740, 880, 0, 740, 880, 1175], .1, .08, 'square'); tune([294, 0, 0, 370, 440, 0, 0, 440, 587], .1, .09, 'triangle'); },
      jingle() { tune([392, 494, 587, 494, 659, 587, 0, 784], .11, .075, 'square'); tune([196, 0, 247, 0, 262, 0, 294, 196], .11, .09, 'triangle'); },
      tick() { tone(1180, 1180, .035, .05); },
      doors() { noise(.5, 420, 160, .3); tone(92, 61, .35, .1, 'triangle', .28); },
      lose() { tune([392, 370, 330, 0, 294, 247, 196], .17, .08, 'triangle'); },
    };
    const GAP = { shot: .05, straw: .05, stone: .05, explosion: .08, mow: .11 };
    function play(name) {
      log(name); if (dead) return;
      if (ac.state === 'suspended') { try { ac.resume(); } catch (e) { /* no gesture yet */ } }
      const t = T(); if (GAP[name] && last[name] !== undefined && t - last[name] < GAP[name] && t >= last[name]) return;
      last[name] = t; fx[name]();
    }
    const api = {
      engine: setEngine,
      dispose() {
        if (dead) return;
        setEngine('off'); dead = true;
        try {
          master.gain.setTargetAtTime(0, T(), .05);
          setTimeout(() => { try { o1.stop(); o2.stop(); lfo.stop(); master.disconnect(); an.disconnect(); sink.disconnect(); } catch (e) { /* already stopped */ } }, 350);
        } catch (e) { /* context closed */ }
      },
      debug() {
        let rms = 0;
        try { an.getFloatTimeDomainData(buf); let s2 = 0; for (let i = 0; i < buf.length; i++) s2 += buf[i] * buf[i]; rms = Math.sqrt(s2 / buf.length); } catch (e) { /* gone */ }
        return debug({ on: !dead, ctx: ac.state, rms: +rms.toFixed(5) });
      },
    };
    for (const n of NAMES) api[n] = () => play(n);
    return api;
  }
  S.sound = { session };
})();
