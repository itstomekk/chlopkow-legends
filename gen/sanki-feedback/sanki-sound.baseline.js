/* SKOKI NA SANKACH — sound (loaded on demand with sanki-game.js). Synthesised with WebAudio, no sample files:
   in the spirit of Deluxe Ski Jump 2's soundscape (a murmuring crowd, the hiss of the inrun, wind rushing past in
   the air, a thump on landing, applause that grows with the distance, an "oooh" on a fall, a start bell), but every
   sound is generated here. Muted together with the game's music (localStorage 'arek-music-muted'). */
'use strict';
(function () {
  const S = window.__sanki = window.__sanki || { tune: {} };
  let AC = null, NOISE = null;
  const muted = () => { try { return localStorage.getItem('arek-music-muted') === '1'; } catch (e) { return false; } };
  function ctx() {
    if (muted()) return null;
    try {
      if (!AC) AC = new (window.AudioContext || window.webkitAudioContext)();
      if (AC.state === 'suspended') AC.resume();
      if (!NOISE) { NOISE = AC.createBuffer(1, AC.sampleRate * 2, AC.sampleRate); const d = NOISE.getChannelData(0); let b = 0; for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; b = .97 * b + .03 * w; d[i] = w * .6 + b * 3; } }
      return AC;
    } catch (e) { return null; }
  }
  // one session per run: a looping noise source split into three continuous beds (crowd, runners on ice, wind)
  function session() {
    const ac = ctx(); const st = { on: !!ac, events: [] };
    const log = k => { st.events.push(k); if (st.events.length > 50) st.events.shift(); };
    if (!ac) return Object.assign(st, { update() {}, bell: () => log('bell'), takeoff: () => log('takeoff'), land: () => log('land'), cheer: () => log('cheer'), ooh: () => log('ooh'), dispose() {} });
    const master = ac.createGain(); master.gain.value = 0; master.connect(ac.destination); master.gain.setTargetAtTime(.8, ac.currentTime, .3);
    const src = ac.createBufferSource(); src.buffer = NOISE; src.loop = true;
    const bed = (type, f, q) => { const fl = ac.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; const g = ac.createGain(); g.gain.value = 0; src.connect(fl); fl.connect(g); g.connect(master); return { fl, g }; };
    const crowd = bed('bandpass', 700, .7), run = bed('bandpass', 2400, 2.5), wind = bed('lowpass', 500, .9);
    const lfo = ac.createOscillator(), lg = ac.createGain(); lfo.frequency.value = .23; lg.gain.value = .015; lfo.connect(lg); lg.connect(crowd.g.gain); lfo.start();
    src.start();
    const T = () => ac.currentTime;
    function update(J) {   // continuous beds follow the jump
      const t = T(), v = J ? (J.phase === 'flight' ? Math.hypot(J.vx + J.wind, J.vy) : J.v || 0) : 0;
      crowd.g.gain.setTargetAtTime(.05, t, .5);
      const onIce = J && (J.phase === 'inrun' || ((J.phase === 'landed' || J.phase === 'fallen') && J.v > .5));
      run.g.gain.setTargetAtTime(onIce ? Math.min(.22, .02 + v * .008) : 0, t, .06);
      run.fl.frequency.setTargetAtTime(1200 + v * 70, t, .1);
      const fly = J && J.phase === 'flight';
      wind.g.gain.setTargetAtTime(fly ? Math.min(.5, .04 + v * v * .0006) : 0, t, .12);
      wind.fl.frequency.setTargetAtTime(fly ? 300 + v * 28 : 300, t, .15);
    }
    const tone = (f0, f1, dur, vol, type = 'sine', at = 0) => {
      const o = ac.createOscillator(), g = ac.createGain(), t = T() + at; o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
      g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.0008, t + dur); o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + .02);
    };
    const burst = (dur, f, vol, type = 'lowpass', at = 0) => {
      const s = ac.createBufferSource(), fl = ac.createBiquadFilter(), g = ac.createGain(), t = T() + at; s.buffer = NOISE; fl.type = type; fl.frequency.value = f;
      g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.0008, t + dur); s.connect(fl); fl.connect(g); g.connect(master); s.start(t, Math.random()); s.stop(t + dur + .02);
    };
    function bell() { log('bell'); tone(1320, 1310, .5, .12, 'triangle'); tone(1320, 1310, .5, .12, 'triangle', .55); }
    function takeoff(q) { log('takeoff'); burst(.12, 900, .35 + q * .2); tone(180, 70, .12, .25); }
    function land(fell) { log('land'); burst(fell ? .5 : .22, fell ? 500 : 700, fell ? .7 : .5); tone(110, 50, .18, .4); }
    // applause: a dense rain of short hand-clap bursts swelling and fading; strength 0..1 follows the distance
    function cheer(k) {
      log('cheer'); const n = Math.round(40 + 110 * k), dur = 1.6 + k * 1.8;
      for (let i = 0; i < n; i++) { const at = Math.pow(Math.random(), .8) * dur; burst(.03 + Math.random() * .03, 1800 + Math.random() * 2600, (.05 + .12 * k) * (1 - at / dur * .7), 'bandpass', at); }
      crowd.g.gain.setTargetAtTime(.12 + k * .2, T(), .05); crowd.g.gain.setTargetAtTime(.05, T() + dur, .6);
      if (k > .6) for (let i = 0; i < 5; i++) tone(300 + Math.random() * 160, 420 + Math.random() * 120, .9, .02, 'sawtooth', .1 + i * .07);   // a few whoops
    }
    // the crowd's "oooh": detuned voices gliding down through a vowel-like band
    function ooh() {
      log('ooh'); const t = T(), bp = ac.createBiquadFilter(), g = ac.createGain(); bp.type = 'bandpass'; bp.frequency.value = 600; bp.Q.value = 3; g.gain.setValueAtTime(.0008, t); g.gain.exponentialRampToValueAtTime(.16, t + .25); g.gain.exponentialRampToValueAtTime(.0008, t + 1.6); bp.connect(g); g.connect(master);
      for (let i = 0; i < 8; i++) { const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(220 + Math.random() * 90, t); o.frequency.exponentialRampToValueAtTime(140 + Math.random() * 40, t + 1.5); o.connect(bp); o.start(t); o.stop(t + 1.7); }
    }
    function dispose() {
      try { master.gain.setTargetAtTime(0, T(), .08); const s = src, l = lfo; setTimeout(() => { try { s.stop(); l.stop(); master.disconnect(); } catch (e) { /* already stopped */ } }, 400); } catch (e) { /* closed */ }
      st.on = false;
    }
    return Object.assign(st, { update, bell, takeoff, land, cheer, ooh, dispose });
  }
  S.sound = { session };
})();
