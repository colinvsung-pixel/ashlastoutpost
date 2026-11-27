// ============================================================
//  Ashfall: Last Outpost — bootstrap & main loop
// ============================================================
(function () {
  if (!loadGame()) { newGame(); }
  UI.init();
  Render.init(document.getElementById('game'), UI.handleTap);
  if (cyclePhase() === 'night' && !S.cycle.nightResolved) Render.nightStart();

  let last = performance.now(), lastWall = Date.now(), acc = 0, hudAcc = 0, saveAcc = 0;
  let started = false, paused = false, held = false; // held: silent freeze (e.g. during a mini-game), no PAUSED overlay

  function loop(ts) {
    const dt = Math.min(0.1, (ts - last) / 1000);
    last = ts;
    const wall = Date.now();
    if (paused || held) {
      // freeze: push every job timer forward by the real time that passed, draw a still frame
      shiftTimers(wall - lastWall);
      lastWall = wall;
      acc = 0;
      Render.frame(0);
      requestAnimationFrame(loop);
      return;
    }
    lastWall = wall;
    acc += dt; hudAcc += dt; saveAcc += dt;
    if (!started) acc = 0;
    while (acc >= 0.1) { tick(0.1); acc -= 0.1; }
    if (hudAcc >= 0.25) { hudAcc = 0; UI.update(); }
    if (saveAcc >= 5) { saveAcc = 0; saveGame(); }
    Render.frame(dt);
    requestAnimationFrame(loop);
  }

  // ---------- pause API ----------
  function setPaused(v) {
    if (!started || paused === v) return;
    paused = v;
    lastWall = Date.now();
    if (paused) { saveGame(); Sound.suspend(); } else { Sound.resume(); last = performance.now(); }
    UI.showPaused(paused);
    UI.update();
  }
  // Silent hold: same freeze as pausing (day/night clock, jobs, marches all stop) but without the overlay,
  // so a mini-game can run on top. Sound keeps playing.
  function setHeld(v) {
    if (held === v) return;
    held = v;
    lastWall = Date.now();
    if (!held) last = performance.now();
    UI.update();
  }
  window.Game = { setPaused, togglePause: () => setPaused(!paused), isPaused: () => paused, setHeld, isHeld: () => held };

  UI.update();
  UI.startScreen(() => { started = true; });
  requestAnimationFrame(loop);
  window.addEventListener('beforeunload', saveGame);

  // catch up economy when the tab was in the background (rAF stops) — unless the game is paused
  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { saveGame(); hiddenAt = Date.now(); }
    else if (hiddenAt) {
      const gapMs = Date.now() - hiddenAt; hiddenAt = 0;
      // Paused: the loop may have kept shifting timers while hidden, so shift only what it hasn't (shared lastWall baseline).
      if (paused || held) { const w = Date.now(); shiftTimers(w - lastWall); lastWall = w; return; }
      let gap = Math.min(gapMs / 1000, 8 * 3600);
      while (gap > 0) { const d = Math.min(gap, 10); simulateEconomy(d, true); gap -= d; }
      last = performance.now();
    }
  });
})();
