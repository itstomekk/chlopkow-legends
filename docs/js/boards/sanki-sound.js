/* SKOKI NA SANKACH — sound effects only (loaded on demand with sanki-game.js). No music: the village music is silenced by
   music.js while this board is open. Synthesised with WebAudio, no sample files. Beds that follow the jump:
     hiss    snow under the runners: only while the sled really touches the snow (inrun, landing slide), pitch and level follow the speed
     wind    air rushing past in flight: level follows the air speed the jumper feels (speed + head wind)
     whistle a thin whistle that appears with a head wind in flight
     breeze  the ambient wind on the ground, level follows the wind strength (so the player hears the gusts before the jump)
     crowd   a low murmur; applause and "oooh" are one-shots.
   Diagnostics for tests (nothing here pretends to hear): S.sound.session().debug() -> { on, ctx (AudioContext state), rms (real output
   level read from an AnalyserNode on the master bus), gain {crowd,hiss,wind,whistle,breeze} (current AudioParam values), target {...}
   (what update() last asked for), contact, events }. Muted together with the game's music toggle (localStorage 'arek-music-muted'). */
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
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  // one session per run: a looping noise source split into continuous beds
  function session() {
    const ac = ctx(); S.sessions = (S.sessions || 0) + 1;
    const st = { on: !!ac, events: [], target: { crowd: 0, hiss: 0, wind: 0, whistle: 0, breeze: 0 }, contact: false, session: S.sessions };
    const log = k => { st.events.push(k); if (st.events.length > 50) st.events.shift(); };
    const idle = { update() {}, bell: () => log('bell'), takeoff: () => log('takeoff'), land: () => log('land'), cheer: () => log('cheer'), ooh: () => log('ooh'), dispose() {},
      debug: () => ({ on: false, ctx: null, rms: 0, gain: null, target: st.target, contact: st.contact, muted: muted(), events: st.events.slice() }) };
    if (!ac) return Object.assign(st, idle);
    const master = ac.createGain(); master.gain.value = 0; master.connect(ac.destination); master.gain.setTargetAtTime(.8, ac.currentTime, .3);
    const an = ac.createAnalyser(); an.fftSize = 1024; master.connect(an); const sink = ac.createGain(); sink.gain.value = 0; an.connect(sink); sink.connect(ac.destination);
    const buf = new Float32Array(an.fftSize);
    const src = ac.createBufferSource(); src.buffer = NOISE; src.loop = true;
    const bed = (type, f, q) => { const fl = ac.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; const g = ac.createGain(); g.gain.value = 0; src.connect(fl); fl.connect(g); g.connect(master); return { fl, g }; };
    const crowd = bed('bandpass', 700, .7), hiss = bed('bandpass', 3200, 1.1), wind = bed('lowpass', 500, .9), whistle = bed('bandpass', 1500, 7), breeze = bed('lowpass', 380, .6);
    const sparkle = bed('highpass', 5200, .5);   // the crisp top of the snow hiss
    const lfo = ac.createOscillator(), lg = ac.createGain(); lfo.frequency.value = .23; lg.gain.value = .015; lfo.connect(lg); lg.connect(crowd.g.gain); lfo.start();
    const gust = ac.createOscillator(), gg = ac.createGain(); gust.frequency.value = .37; gg.gain.value = .02; gust.connect(gg); gg.connect(breeze.g.gain); gust.start();   // the breeze swells and falls
    src.start();
    const T = () => ac.currentTime; let lastResume = 0;
    function update(J) {   // continuous beds follow the jump
      const t = T(); if (ac.state !== 'running' && t - lastResume > 1) { lastResume = t; try { ac.resume(); } catch (e) { /* no gesture yet */ } }
      const ph = J ? J.phase : 'none', fly = ph === 'flight';
      const head = J ? J.wind || 0 : 0, ws = J && J.W ? J.W.speed : Math.abs(head);
      const ground = J ? (J.phase === 'inrun' && !J.airborne) || ((ph === 'landed' || ph === 'fallen') && J.speed > .6) : false;   // the sled really touches the snow
      const v = J ? (fly ? Math.hypot(J.vx, J.vy) : J.speed || 0) : 0;
      const air = fly ? Math.hypot(J.vx + head, J.vy) : 0;   // the air speed the jumper feels
      st.contact = !!ground;
      const T0 = st.target;
      T0.crowd = .05;
      T0.hiss = ground ? clamp(.025 + v * .009, 0, .26) : 0;
      T0.wind = fly ? clamp(.04 + air * air * .0006, 0, .5) : 0;
      T0.whistle = fly ? clamp(.004 + Math.max(0, head) * .012 + air * .0006, 0, .09) : 0;
      T0.breeze = clamp(.012 + ws * .02, 0, .1);
      crowd.g.gain.setTargetAtTime(T0.crowd, t, .5);
      hiss.g.gain.setTargetAtTime(T0.hiss, t, .06); hiss.fl.frequency.setTargetAtTime(2200 + v * 55, t, .1); sparkle.g.gain.setTargetAtTime(T0.hiss * .45, t, .06);
      wind.g.gain.setTargetAtTime(T0.wind, t, .12); wind.fl.frequency.setTargetAtTime(fly ? 300 + air * 28 : 300, t, .15);
      whistle.g.gain.setTargetAtTime(T0.whistle, t, .2); whistle.fl.frequency.setTargetAtTime(1100 + air * 22 + Math.max(0, head) * 90, t, .2);
      breeze.g.gain.setTargetAtTime(T0.breeze, t, .4); breeze.fl.frequency.setTargetAtTime(260 + ws * 90, t, .3);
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
    function takeoff(q) { log('takeoff'); burst(.12, 900, .35 + q * .2); tone(180, 70, .12, .25); burst(.25, 4200, .12, 'highpass', .02); }
    function land(fell) { log('land'); burst(fell ? .5 : .22, fell ? 500 : 700, fell ? .7 : .5); tone(110, 50, .18, .4); burst(fell ? .7 : .45, 4600, fell ? .3 : .2, 'highpass', .02); }   // thump + a spray of snow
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
    function debug() {
      let rms = 0; try { an.getFloatTimeDomainData(buf); let s2 = 0; for (let i = 0; i < buf.length; i++) s2 += buf[i] * buf[i]; rms = Math.sqrt(s2 / buf.length); } catch (e) { /* analyser gone */ }
      const gv = b => +b.g.gain.value.toFixed(4);
      return { on: st.on, ctx: ac.state, rms: +rms.toFixed(5), gain: { crowd: gv(crowd), hiss: gv(hiss), wind: gv(wind), whistle: gv(whistle), breeze: gv(breeze) }, target: { ...st.target }, contact: st.contact, muted: muted(), events: st.events.slice(), session: st.session };
    }
    function dispose() {
      try { master.gain.setTargetAtTime(0, T(), .08); const s = src, l = lfo, g2 = gust; setTimeout(() => { try { s.stop(); l.stop(); g2.stop(); master.disconnect(); an.disconnect(); } catch (e) { /* already stopped */ } }, 400); } catch (e) { /* closed */ }
      st.on = false;
    }
    return Object.assign(st, { update, bell, takeoff, land, cheer, ooh, dispose, debug });
  }
  S.sound = { session };
})();
