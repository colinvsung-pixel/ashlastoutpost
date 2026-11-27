// ============================================================
//  Ashfall: Last Outpost — synthesized audio (no asset files)
//  All sound effects and the adaptive ambient score are generated
//  live with the Web Audio API.
// ============================================================

const Sound = (() => {
  const PREF_KEY = 'ashfall_audio_prefs';
  let ac = null, master, sfxBus, musicBus, noiseBuf, reverb;
  const prefs = Object.assign({ sfx: true, music: true }, JSON.parse(localStorage.getItem(PREF_KEY) || '{}'));
  let musicTimer = null, nextNote = 0, step = 0, mood = 'day', lastPlay = {};

  function savePrefs() { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); }

  function unlock() {
    if (ac) { if (ac.state === 'suspended') ac.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ac = new AC();
    master = ac.createGain(); master.gain.value = 0.8;
    const comp = ac.createDynamicsCompressor();
    comp.threshold.value = -18; comp.ratio.value = 4;
    master.connect(comp); comp.connect(ac.destination);
    sfxBus = ac.createGain(); sfxBus.gain.value = prefs.sfx ? 0.7 : 0; sfxBus.connect(master);
    musicBus = ac.createGain(); musicBus.gain.value = prefs.music ? 0.32 : 0; musicBus.connect(master);
    // white noise buffer
    noiseBuf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    // cheap reverb: decaying noise impulse
    reverb = ac.createConvolver();
    const len = ac.sampleRate * 2.2, ir = ac.createBuffer(2, len, ac.sampleRate);
    for (let c = 0; c < 2; c++) { const ch = ir.getChannelData(c); for (let i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3); }
    reverb.buffer = ir;
    const rvGain = ac.createGain(); rvGain.gain.value = 0.35;
    reverb.connect(rvGain); rvGain.connect(master);
    startMusic();
  }

  // ---------- primitives ----------
  function tone({ f = 440, to = null, dur = 0.15, type = 'sine', vol = 0.3, at = 0, attack = 0.005, bus = sfxBus, wet = false, detune = 0 }) {
    if (!ac) return;
    const t = ac.currentTime + at;
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t); o.detune.value = detune;
    if (to) o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(bus);
    if (wet) g.connect(reverb);
    o.start(t); o.stop(t + dur + 0.05);
  }
  function noise({ dur = 0.1, vol = 0.3, filter = 'lowpass', freq = 1200, to = null, q = 1, at = 0, bus = sfxBus, wet = false, attack = 0.003 }) {
    if (!ac) return;
    const t = ac.currentTime + at;
    const s = ac.createBufferSource(); s.buffer = noiseBuf;
    const fl = ac.createBiquadFilter(); fl.type = filter; fl.frequency.setValueAtTime(freq, t); fl.Q.value = q;
    if (to) fl.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(fl); fl.connect(g); g.connect(bus);
    if (wet) g.connect(reverb);
    s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }
  const N = n => 440 * Math.pow(2, (n - 69) / 12); // midi -> Hz

  // throttle so spammy events don't stack into noise
  function gate(name, ms) { const t = performance.now(); if (lastPlay[name] && t - lastPlay[name] < ms) return false; lastPlay[name] = t; return true; }

  // ---------- sound effects ----------
  const fx = {
    click()   { if (!gate('click', 40)) return; tone({ f: 900, to: 600, dur: 0.06, type: 'triangle', vol: 0.18 }); },
    open()    { tone({ f: 380, to: 620, dur: 0.12, type: 'triangle', vol: 0.15 }); noise({ dur: 0.08, vol: 0.05, filter: 'highpass', freq: 3000 }); },
    close()   { tone({ f: 600, to: 360, dur: 0.1, type: 'triangle', vol: 0.12 }); },
    error()   { if (!gate('error', 200)) return; tone({ f: 140, dur: 0.18, type: 'square', vol: 0.12 }); tone({ f: 110, dur: 0.22, type: 'square', vol: 0.1, at: 0.08 }); },
    build()   { // hammer knocks
      for (let i = 0; i < 3; i++) { noise({ dur: 0.07, vol: 0.35, filter: 'bandpass', freq: 900 + i * 120, q: 3, at: i * 0.13 }); tone({ f: 180, to: 90, dur: 0.08, type: 'sine', vol: 0.25, at: i * 0.13 }); }
    },
    complete() { [60, 64, 67, 72].forEach((n, i) => tone({ f: N(n), dur: 0.35, type: 'triangle', vol: 0.18, at: i * 0.07, wet: true })); tone({ f: N(84), dur: 0.6, type: 'sine', vol: 0.08, at: 0.28, wet: true }); },
    collect(kind) {
      if (!gate('collect', 60)) return;
      const base = kind === 'food' ? 76 : kind === 'wood' ? 71 : 79;
      tone({ f: N(base), dur: 0.08, type: 'square', vol: 0.08 }); tone({ f: N(base + 7), dur: 0.14, type: 'square', vol: 0.08, at: 0.06 });
      if (kind === 'wood') noise({ dur: 0.08, vol: 0.12, filter: 'bandpass', freq: 500, q: 4 });
      if (kind === 'steel') tone({ f: 2400, dur: 0.25, type: 'sine', vol: 0.05, at: 0.02, wet: true });
    },
    coins()   { for (let i = 0; i < 4; i++) tone({ f: N(84 + (i % 2) * 3), dur: 0.09, type: 'square', vol: 0.06, at: i * 0.05 }); },
    train()   { [0, 0.18, 0.36].forEach(a => { noise({ dur: 0.05, vol: 0.2, filter: 'lowpass', freq: 400, at: a }); tone({ f: 90, to: 60, dur: 0.1, vol: 0.2, at: a }); }); },
    research(){ for (let i = 0; i < 6; i++) tone({ f: N(72 + [0, 7, 12, 4, 11, 16][i]), dur: 0.1, type: 'sine', vol: 0.09, at: i * 0.06, wet: true }); },
    recruit() {
      noise({ dur: 1.0, vol: 0.12, filter: 'bandpass', freq: 800, to: 5000, q: 2 }); // radio sweep
      [67, 72, 76, 79, 84].forEach((n, i) => tone({ f: N(n), dur: 0.5, type: 'sawtooth', vol: 0.07, at: 0.7 + i * 0.09, wet: true }));
      [72, 76, 79].forEach(n => tone({ f: N(n), dur: 1.4, type: 'triangle', vol: 0.12, at: 1.2, attack: 0.05, wet: true }));
      for (let i = 0; i < 8; i++) tone({ f: N(96 + Math.floor(Math.random() * 8)), dur: 0.2, type: 'sine', vol: 0.04, at: 1.2 + i * 0.06, wet: true });
    },
    march()   { for (let i = 0; i < 4; i++) { tone({ f: 70, to: 45, dur: 0.15, vol: 0.3, at: i * 0.22 }); noise({ dur: 0.05, vol: 0.08, filter: 'highpass', freq: 4000, at: i * 0.22 + 0.11 }); } tone({ f: N(55), dur: 0.5, type: 'sawtooth', vol: 0.06, at: 0, attack: 0.05 }); tone({ f: N(62), dur: 0.6, type: 'sawtooth', vol: 0.06, at: 0.45, attack: 0.05 }); },
    victory() { [[60, 64, 67], [65, 69, 72], [67, 71, 74], [72, 76, 79]].forEach((ch, i) => ch.forEach(n => tone({ f: N(n), dur: i === 3 ? 1.2 : 0.22, type: 'sawtooth', vol: 0.05, at: i * 0.18, attack: 0.01, wet: true }))); tone({ f: N(48), dur: 1.3, type: 'triangle', vol: 0.2, at: 0.54, wet: true }); },
    defeat()  { [[63, 67, 70], [62, 65, 69], [58, 62, 65]].forEach((ch, i) => ch.forEach(n => tone({ f: N(n - 12), dur: i === 2 ? 1.4 : 0.45, type: 'sawtooth', vol: 0.05, at: i * 0.4, attack: 0.03, wet: true }))); noise({ dur: 1.5, vol: 0.08, filter: 'lowpass', freq: 300, at: 0.8 }); },
    nightHorn() { // distant air-raid siren
      if (!ac) return;
      const t = ac.currentTime, o = ac.createOscillator(), o2 = ac.createOscillator(), g = ac.createGain();
      o.type = 'sawtooth'; o2.type = 'square';
      o.frequency.setValueAtTime(220, t); o.frequency.linearRampToValueAtTime(440, t + 1.2); o.frequency.linearRampToValueAtTime(440, t + 2); o.frequency.linearRampToValueAtTime(200, t + 3.4);
      o2.frequency.setValueAtTime(223, t); o2.frequency.linearRampToValueAtTime(444, t + 1.2); o2.frequency.linearRampToValueAtTime(444, t + 2); o2.frequency.linearRampToValueAtTime(202, t + 3.4);
      const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1400;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.08, t + 0.5); g.gain.setValueAtTime(0.08, t + 2.4); g.gain.exponentialRampToValueAtTime(0.0001, t + 3.5);
      o.connect(lp); o2.connect(lp); lp.connect(g); g.connect(sfxBus); g.connect(reverb);
      o.start(t); o2.start(t); o.stop(t + 3.6); o2.stop(t + 3.6);
    },
    zap() { // electric discharge: sharp crack + buzzing crackle
      if (!gate('zap', 120)) return;
      noise({ dur: 0.05, vol: 0.3, filter: 'highpass', freq: 3500 });
      noise({ dur: 0.28, vol: 0.14, filter: 'bandpass', freq: 2200, to: 900, q: 3, attack: 0.005 });
      tone({ f: 120, to: 60, dur: 0.25, type: 'square', vol: 0.06 });
      for (let i = 0; i < 4; i++) noise({ dur: 0.025, vol: 0.12, filter: 'highpass', freq: 5000, at: 0.04 + i * 0.045 });
    },
    jet() { // fighter jet screaming overhead: rising then falling roar with a doppler whine
      noise({ dur: 2.2, vol: 0.32, filter: 'bandpass', freq: 400, to: 1800, q: 0.8, attack: 0.9 });
      noise({ dur: 1.6, vol: 0.2, filter: 'lowpass', freq: 900, to: 200, at: 0.9, attack: 0.05 });
      tone({ f: 1400, to: 600, dur: 2.0, type: 'sawtooth', vol: 0.025, attack: 0.8 });
    },
    dawn() { [69, 72, 76, 81].forEach((n, i) => tone({ f: N(n), dur: 1.6, type: 'sine', vol: 0.07, at: i * 0.25, attack: 0.1, wet: true })); },
    groan() {
      if (!ac || !gate('groan', 700)) return;
      const t = ac.currentTime, dur = 0.8 + Math.random() * 0.8;
      const o = ac.createOscillator(), g = ac.createGain(), f = ac.createBiquadFilter(), lfo = ac.createOscillator(), lg = ac.createGain();
      o.type = 'sawtooth'; const base = 70 + Math.random() * 60;
      o.frequency.setValueAtTime(base, t); o.frequency.linearRampToValueAtTime(base * 0.7, t + dur);
      lfo.frequency.value = 5 + Math.random() * 6; lg.gain.value = 12; lfo.connect(lg); lg.connect(o.frequency);
      f.type = 'bandpass'; f.frequency.setValueAtTime(500 + Math.random() * 300, t); f.Q.value = 4;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.05 + Math.random() * 0.04, t + 0.15); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      const pan = ac.createStereoPanner ? ac.createStereoPanner() : null;
      o.connect(f); f.connect(g);
      if (pan) { pan.pan.value = Math.random() * 1.6 - 0.8; g.connect(pan); pan.connect(sfxBus); } else g.connect(sfxBus);
      g.connect(reverb);
      o.start(t); lfo.start(t); o.stop(t + dur + 0.05); lfo.stop(t + dur + 0.05);
    },
    shot() { if (!gate('shot', 90)) return; noise({ dur: 0.12, vol: 0.18, filter: 'lowpass', freq: 3000, to: 300 }); tone({ f: 160, to: 50, dur: 0.1, vol: 0.15 }); },
    splat() { if (!gate('splat', 80)) return; noise({ dur: 0.1, vol: 0.12, filter: 'bandpass', freq: 400, q: 2 }); },
    breach() { noise({ dur: 0.8, vol: 0.4, filter: 'lowpass', freq: 600, to: 80 }); tone({ f: 60, to: 30, dur: 0.8, vol: 0.4 }); },
    mg() { // short, punchy machine-gun round
      if (!gate('mg', 70)) return;
      noise({ dur: 0.07, vol: 0.22, filter: 'bandpass', freq: 1800, q: 0.8 });
      noise({ dur: 0.12, vol: 0.18, filter: 'lowpass', freq: 900, to: 150 });
      tone({ f: 120, to: 50, dur: 0.06, vol: 0.15 });
    },
    sniper() { // sharp crack with a long rolling echo
      noise({ dur: 0.05, vol: 0.45, filter: 'highpass', freq: 2500 });
      noise({ dur: 0.9, vol: 0.2, filter: 'lowpass', freq: 1400, to: 120, wet: true, attack: 0.01 });
      tone({ f: 180, to: 40, dur: 0.25, vol: 0.3 });
    },
    flame() { // roaring whoosh
      if (!gate('flame', 260)) return;
      noise({ dur: 0.34, vol: 0.13, filter: 'bandpass', freq: 600 + Math.random() * 300, q: 0.7, attack: 0.04 });
      noise({ dur: 0.3, vol: 0.06, filter: 'highpass', freq: 3500, attack: 0.03 });
    },
    mortar() { // hollow tube thoomp
      tone({ f: 95, to: 45, dur: 0.3, vol: 0.4 });
      noise({ dur: 0.2, vol: 0.2, filter: 'lowpass', freq: 500, to: 100 });
      tone({ f: 1400, to: 700, dur: 1.0, type: 'sine', vol: 0.025, at: 0.4, attack: 0.3 }); // faint whistle
    },
    boom() { // explosion
      if (!gate('boom', 120)) return;
      noise({ dur: 1.1, vol: 0.5, filter: 'lowpass', freq: 1200, to: 60, wet: true, attack: 0.005 });
      tone({ f: 70, to: 25, dur: 0.7, vol: 0.45 });
      noise({ dur: 0.6, vol: 0.12, filter: 'bandpass', freq: 2500, to: 400, q: 1, at: 0.05 }); // debris rattle
    },
    quest() { [72, 76, 79, 84, 88].forEach((n, i) => tone({ f: N(n), dur: 0.25, type: 'triangle', vol: 0.11, at: i * 0.06, wet: true })); fx.coins(); },
    clear() { noise({ dur: 0.35, vol: 0.25, filter: 'lowpass', freq: 1200, to: 200 }); for (let i = 0; i < 4; i++) noise({ dur: 0.05, vol: 0.12, filter: 'bandpass', freq: 1500 + Math.random() * 1500, q: 5, at: 0.05 + i * 0.06 }); },
    levelup() { [64, 67, 71, 76].forEach((n, i) => tone({ f: N(n), dur: 0.18, type: 'square', vol: 0.06, at: i * 0.05 })); tone({ f: N(88), dur: 0.5, type: 'sine', vol: 0.08, at: 0.2, wet: true }); },
  };

  function play(name, arg) { if (!ac || !prefs.sfx) return; try { fx[name] && fx[name](arg); } catch (e) { /* ignore */ } }

  // ---------- adaptive ambient score ----------
  // Day: slow minor pads + sparse plucked melody.
  // Night (the horde attack): a horror score — a dark detuned drone, a warped music-box lullaby,
  // dissonant string swells, a slow heartbeat and distant eerie sounds (whispers, bell, scrapes, wails).
  const DAY_CHORDS = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]];   // Am F C G
  const PENTA = [69, 72, 74, 76, 79, 81, 84];
  // creepy lullaby in A harmonic minor, leaning on the tritone (D#) and the G# leading tone; 0 = rest
  const LULLABY = [
    [81, 0, 84, 0, 83, 0, 80, 0, 81, 0, 77, 0, 75, 0, 0, 0],
    [76, 0, 77, 0, 80, 0, 81, 0, 84, 0, 83, 0, 87, 0, 0, 0],
  ];
  const CLUSTERS = [[45, 46, 51], [44, 45, 50], [46, 47, 53], [45, 48, 51]]; // minor seconds + tritones
  const BEAT = 0.5, NIGHT_BEAT = 0.42;
  let drone = null;

  function setMood(m) {
    if (m === mood) return;
    mood = m;
    if (m === 'night') startDrone(); else stopDrone();
  }
  // A continuous low drone that slowly breathes (filter sweep), faded in at nightfall and out at dawn.
  function startDrone() {
    if (!ac || drone) return;
    const t = ac.currentTime, out = ac.createGain(), lp = ac.createBiquadFilter(), lfo = ac.createOscillator(), lfoG = ac.createGain();
    lp.type = 'lowpass'; lp.frequency.value = 220; lp.Q.value = 6;
    lfo.frequency.value = 0.07; lfoG.gain.value = 140; lfo.connect(lfoG); lfoG.connect(lp.frequency);
    const oscs = [[55, 'sawtooth', 0.5], [58.27, 'sawtooth', 0.4], [27.5, 'sine', 0.9], [82.4, 'triangle', 0.15]].map(([f, type, v]) => {
      const o = ac.createOscillator(), g = ac.createGain(); o.type = type; o.frequency.value = f; o.detune.value = (Math.random() - 0.5) * 12;
      g.gain.value = v; o.connect(g); g.connect(lp); o.start(t); return o;
    });
    out.gain.setValueAtTime(0.0001, t); out.gain.exponentialRampToValueAtTime(0.11, t + 3);
    lp.connect(out); out.connect(musicBus); out.connect(reverb);
    lfo.start(t);
    drone = { out, oscs: [...oscs, lfo] };
  }
  function stopDrone() {
    if (!ac || !drone) return;
    const t = ac.currentTime, d = drone; drone = null;
    d.out.gain.cancelScheduledValues(t); d.out.gain.setValueAtTime(Math.max(0.0001, d.out.gain.value), t);
    d.out.gain.exponentialRampToValueAtTime(0.0001, t + 2.5);
    for (const o of d.oscs) o.stop(t + 2.6);
  }
  function startMusic() {
    if (musicTimer) return;
    nextNote = ac.currentTime + 0.2;
    musicTimer = setInterval(schedule, 120);
    if (mood === 'night') startDrone();
  }
  function schedule() {
    if (!ac || !prefs.music) { if (ac) nextNote = Math.max(nextNote, ac.currentTime); return; }
    while (nextNote < ac.currentTime + 0.4) { playStep(step, nextNote - ac.currentTime); step++; nextNote += mood === 'night' ? NIGHT_BEAT : BEAT; }
  }
  function pad(notes, at, dur, vol) {
    for (const n of notes) {
      tone({ f: N(n), dur, type: 'sawtooth', vol: vol * 0.5, at, attack: dur * 0.35, bus: musicBus, detune: -7 });
      tone({ f: N(n), dur, type: 'triangle', vol, at, attack: dur * 0.35, bus: musicBus, detune: 7, wet: true });
    }
  }
  // music-box tine: bright sine with an inharmonic overtone, slightly out of tune like a warped tape
  function musicBox(n, at, vol) {
    const warp = (Math.random() - 0.5) * 30;
    tone({ f: N(n), dur: 1.6, type: 'sine', vol, at, attack: 0.004, bus: musicBus, wet: true, detune: warp });
    tone({ f: N(n) * 4.2, dur: 0.35, type: 'sine', vol: vol * 0.22, at, attack: 0.002, bus: musicBus, wet: true, detune: warp });
  }
  function spookyEvent(at) {
    const r = Math.random();
    if (r < 0.25) { // whisper: breathy noise sweeping down
      const f = 1500 + Math.random() * 1500;
      noise({ dur: 1.6, vol: 0.035, filter: 'bandpass', freq: f, to: f * 0.55, q: 5, at, bus: musicBus, wet: true, attack: 0.4 });
      noise({ dur: 1.2, vol: 0.02, filter: 'bandpass', freq: f * 1.4, to: f * 0.8, q: 7, at: at + 0.25, bus: musicBus, wet: true, attack: 0.3 });
    } else if (r < 0.45) { // distant church bell (inharmonic partials)
      const f = N(43 + Math.floor(Math.random() * 3));
      [[1, 0.09], [2.76, 0.05], [5.4, 0.025], [8.93, 0.012]].forEach(([k, v]) => tone({ f: f * k, dur: 4.5 / Math.sqrt(k), type: 'sine', vol: v, at, attack: 0.005, bus: musicBus, wet: true }));
    } else if (r < 0.65) { // metal scraping
      const f = 2200 + Math.random() * 1600;
      noise({ dur: 1.8, vol: 0.03, filter: 'bandpass', freq: f, to: f * (0.75 + Math.random() * 0.4), q: 25, at, bus: musicBus, wet: true, attack: 0.6 });
    } else if (r < 0.85) { // ghostly wail: a slow falling glide
      const n = 74 + Math.floor(Math.random() * 6);
      tone({ f: N(n), to: N(n - 4), dur: 2.6, type: 'sine', vol: 0.035, at, attack: 1.0, bus: musicBus, wet: true });
      tone({ f: N(n) * 1.006, to: N(n - 4) * 1.006, dur: 2.6, type: 'triangle', vol: 0.015, at, attack: 1.0, bus: musicBus, wet: true });
    } else { // low sub thump, like something heavy far away
      tone({ f: 48, to: 28, dur: 1.2, type: 'sine', vol: 0.18, at, attack: 0.01, bus: musicBus, wet: true });
    }
  }
  function playStep(s, at) {
    const bar = Math.floor(s / 8), beat = s % 8;
    if (mood === 'day') {
      const ch = DAY_CHORDS[bar % 4];
      if (beat === 0) { pad(ch, at, BEAT * 8.5, 0.035); tone({ f: N(ch[0] - 12), dur: BEAT * 8, type: 'sine', vol: 0.09, at, attack: 0.3, bus: musicBus }); }
      if (Math.random() < 0.32) tone({ f: N(PENTA[Math.floor(Math.random() * PENTA.length)]), dur: 0.9, type: 'triangle', vol: 0.05, at, bus: musicBus, wet: true });
    } else {
      // lullaby: two phrases, then a bar of silence-ish space; occasionally a note goes missing
      const phrase = Math.floor(s / 16) % 3;
      if (phrase < 2) { const n = LULLABY[phrase][s % 16]; if (n && Math.random() > 0.08) musicBox(n, at, 0.05); }
      // dissonant string swell every 4 bars
      if (s % 32 === 0) { const cl = CLUSTERS[(s / 32) % CLUSTERS.length]; for (const n of cl) { tone({ f: N(n), dur: NIGHT_BEAT * 30, type: 'sawtooth', vol: 0.012, at, attack: NIGHT_BEAT * 14, bus: musicBus, wet: true, detune: -9 }); tone({ f: N(n + 12), dur: NIGHT_BEAT * 28, type: 'triangle', vol: 0.022, at, attack: NIGHT_BEAT * 12, bus: musicBus, wet: true, detune: 8 }); } }
      // slow heartbeat (lub-dub once a bar)
      if (beat === 0 || beat === 1) { const soft = beat === 1; tone({ f: soft ? 52 : 60, to: 32, dur: 0.22, type: 'sine', vol: soft ? 0.14 : 0.22, at, bus: musicBus }); }
      if (Math.random() < 0.05) spookyEvent(at);
    }
    // wind bed
    if (beat === 0 && Math.random() < 0.5) noise({ dur: 4, vol: mood === 'night' ? 0.035 : 0.02, filter: 'bandpass', freq: 400 + Math.random() * 600, to: 300 + Math.random() * 900, q: 1.5, at, bus: musicBus, attack: 1.5 });
  }

  function toggle(which) {
    prefs[which] = !prefs[which]; savePrefs();
    if (ac) {
      const bus = which === 'sfx' ? sfxBus : musicBus, v = which === 'sfx' ? 0.7 : 0.32;
      bus.gain.setTargetAtTime(prefs[which] ? v : 0, ac.currentTime, 0.1);
    }
    return prefs[which];
  }

  function suspend() { if (ac && ac.state === 'running') ac.suspend(); }
  function resume() { if (ac && ac.state === 'suspended') ac.resume(); }

  return { unlock, play, setMood, toggle, prefs, suspend, resume, spooky: spookyEvent, mood: () => mood };
})();
