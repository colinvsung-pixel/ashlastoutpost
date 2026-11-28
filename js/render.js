// ============================================================
//  Ashfall: Last Outpost — canvas rendering (base + world map)
// ============================================================

const Render = (() => {
  let cv, ctx, W = 0, H = 0, dpr = 1;
  let mode = 'base';
  let T = 48, ox = 0, oy = 0;           // base tile size & offset
  let groundCache = null, worldCache = null;
  let darkCv, darkCtx;
  const cam = { x: BASE_POS.x, y: BASE_POS.y, zoom: 1 };
  let floaters = [], particles = [], zombies = [], tracers = [], decals = [];
  let nightAlpha = 0, shake = 0, lastShot = 0, breach = false;
  let onTap = () => {};
  let defense = null;
  let hover = null, aim = null; const pops = {};
  let time = 0;

  // deterministic hash for tile decoration
  function hash(x, y, s = 0) { let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
  function seeded(seed) { let s = seed; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

  function init(canvas, tapHandler) {
    cv = canvas; ctx = cv.getContext('2d'); onTap = tapHandler;
    darkCv = document.createElement('canvas'); darkCtx = darkCv.getContext('2d');
    defense = createDefense({
      T: () => T, ox: () => ox, oy: () => oy, time: () => time, night: () => nightAlpha,
      zombies: () => zombies, particles: () => particles, decals: () => decals,
      damage: damageZombie, shake: v => { shake = Math.max(shake, v); },
      rangeMult: () => (cyclePhase() === 'night' && S.cycle.plan && S.cycle.plan.type === 'fog' ? 0.65 : 1),
    });
    window.addEventListener('resize', resize);
    resize();
    setupInput();
    buildWorldCache();
  }
  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    const r = cv.getBoundingClientRect();
    W = r.width; H = r.height;
    cv.width = W * dpr; cv.height = H * dpr;
    darkCv.width = cv.width; darkCv.height = cv.height;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    T = Math.floor(Math.min(W / (GRID_COLS + 3), (H - 40) / (GRID_ROWS + 3)));
    T = Math.max(24, T);
    ox = Math.floor((W - GRID_COLS * T) / 2);
    oy = Math.floor((H - GRID_ROWS * T) / 2) + 10;
    groundCache = null;
    if (typeof Sprites !== 'undefined') Sprites.clear();
    if (typeof BuildingArt !== 'undefined') BuildingArt.clear();
  }
  function setMode(m) { mode = m; }
  function getMode() { return mode; }

  // ---------- Input ----------
  function setupInput() {
    let down = null, moved = false, last = null;
    cv.addEventListener('pointerdown', e => { down = { x: e.offsetX, y: e.offsetY }; last = { ...down }; moved = false; cv.setPointerCapture(e.pointerId); });
    cv.addEventListener('pointermove', e => {
      if (mode === 'base') { aim = { px: e.offsetX, py: e.offsetY }; const tx = Math.floor((e.offsetX - ox) / T), ty = Math.floor((e.offsetY - oy) / T); hover = (tx >= 0 && ty >= 0 && tx < GRID_COLS && ty < GRID_ROWS) ? { x: tx, y: ty } : null; }
      if (!down) return;
      const dx = e.offsetX - last.x, dy = e.offsetY - last.y;
      if (Math.hypot(e.offsetX - down.x, e.offsetY - down.y) > 6) moved = true;
      if (moved && mode === 'world') { cam.x -= dx / cam.zoom; cam.y -= dy / cam.zoom; clampCam(); }
      last = { x: e.offsetX, y: e.offsetY };
    });
    cv.addEventListener('pointerleave', () => { hover = null; });
    cv.addEventListener('pointerup', e => {
      if (down && !moved) handleTap(e.offsetX, e.offsetY);
      down = null;
    });
    cv.addEventListener('wheel', e => {
      if (mode !== 'world') return;
      e.preventDefault();
      cam.zoom = clamp(cam.zoom * (e.deltaY < 0 ? 1.1 : 0.9), 0.45, 1.6); clampCam();
    }, { passive: false });
  }
  function clampCam() {
    const hw = W / 2 / cam.zoom, hh = H / 2 / cam.zoom;
    cam.x = clamp(cam.x, Math.min(hw, WORLD_W / 2), Math.max(WORLD_W - hw, WORLD_W / 2));
    cam.y = clamp(cam.y, Math.min(hh, WORLD_H / 2), Math.max(WORLD_H - hh, WORLD_H / 2));
  }
  function centerWorld(x = BASE_POS.x, y = BASE_POS.y) { cam.x = x; cam.y = y; clampCam(); }
  let focus = null; // world node highlighted by an objective's Go button
  // the beacon stays until the player opens that target (or 60s pass)
  function focusNode(n) { centerWorld(n.x, n.y); focus = { id: n.id, until: time + 60 }; }
  function clearFocus(id) { if (focus && focus.id === id) focus = null; }

  function handleTap(px, py) {
    if (mode === 'base') {
      if (UI.targeting) return UI.targetTap(px, py); // aiming a night ability (Flare Strike)
      const tx = Math.floor((px - ox) / T), ty = Math.floor((py - oy) / T);
      if (tx < 0 || ty < 0 || tx >= GRID_COLS || ty >= GRID_ROWS) return;
      onTap({ kind: 'tile', x: tx, y: ty });
    } else {
      const wx = (px - W / 2) / cam.zoom + cam.x, wy = (py - H / 2) / cam.zoom + cam.y;
      if (Math.hypot(wx - BASE_POS.x, wy - BASE_POS.y) < 50) return onTap({ kind: 'base' });
      let best = null, bd = 42 / Math.min(1, cam.zoom);
      for (const n of S.world.nodes) { const d = Math.hypot(n.x - wx, n.y - wy); if (d < bd) { bd = d; best = n; } }
      if (best) onTap({ kind: 'node', node: best });
    }
  }

  // ---------- Effects API ----------
  function tileCenter(b) { const sz = BLD[b.type].size || 1; return { x: ox + (b.x + sz / 2) * T, y: oy + (b.y + sz / 2) * T }; }
  function floatText(b, text) { const c = tileCenter(b); floaters.push({ x: c.x, y: c.y - T * 0.3, text, t: 0 }); }
  function burst(b) {
    pops[b.id] = time;
    const c = tileCenter(b);
    floaters.push({ x: c.x, y: c.y - T * 0.6, text: b.level === 1 ? 'BUILT!' : `LEVEL ${b.level}!`, t: 0, color: '#9cf09c' });
    for (let i = 0; i < 24; i++) { const a = Math.random() * Math.PI * 2, s = rand(40, 140); particles.push({ x: c.x, y: c.y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 60, life: rand(0.5, 1), t: 0, color: ['#ffd36b', '#ffb03b', '#fff3c4'][randi(0, 2)] }); }
  }
  // zombie scale: screen px per sprite unit
  const zu = () => T / 48 * 0.85;
  let hpMult = 1, reinforce = false, waveT = 0, garrisonT = 0, rallyT = 0, crowd = 1, tough = 1;
  const CROWD_MULT = { normal: 1.6, runners: 2.2, brutes: 1.5, fog: 1.9, bloodmoon: 2.4, final: 2.4 };
  const CROWD_MAX = 220;
  const CROWD_HP_EXP = 1.5;
  function nightStart() {
    zombies = []; breach = false; decals = []; rallyT = 0; strikes = [];
    if (defense) defense.reset();
    const day = S.cycle.day, plan = nightPlan();
    // A horde stronger than your defense is visibly tougher and keeps coming in waves until it breaks through.
    hpMult = plan.win ? 1 : clamp(plan.horde / Math.max(1, plan.def) * 1.6, 2, 6);
    reinforce = !plan.win; waveT = 0;
    const nt = plan.type || 'normal';
    // How many zombies the battle "really" has (sets the horde's total toughness, as before) …
    const base = Math.round(Math.min(70, 10 + day * 3) * (nt === 'brutes' ? 0.55 : nt === 'runners' ? 1.25 : nt === 'bloodmoon' ? 1.3 : 1));
    // … and how many are shown: a bigger, more intense swarm, especially on special nights. Each one is
    // proportionally weaker (crowd = shown / base), so towers need the same total firepower: same difficulty.
    const show = CROWD_MULT[plan.final ? 'final' : nt] || CROWD_MULT.normal;
    const n = Math.min(CROWD_MAX, Math.round(base * show));
    crowd = n / base;
    tough = hpMult;   // extra toughness of a horde that is winning tonight
    hpMult = tough / Math.pow(crowd, CROWD_HP_EXP); // a little extra off each to offset shots wasted on overkill
    const spread = Math.min(14, n * 0.2); // whole horde arrives within ~14s so every tower gets to fight
    // arrives in three surges rather than a trickle
    for (let i = 0; i < n; i++) { const wave = i % 3; spawnZombie(wave * spread / 3 + Math.random() * spread * 0.22, pickVariant(day)); }
    if (plan.final) { for (let i = 0; i < 3; i++) spawnZombie(3 + i * 2.5, 'boss'); } // the Final Horde brings three
    else if (day % 5 === 0) spawnZombie(4, 'boss'); // an Abomination leads every 5th horde
  }
  function pickVariant(day) {
    const r = Math.random(), nt = (S.cycle.plan && S.cycle.plan.type) || 'normal';
    if (nt === 'runners') return r < 0.75 ? 'runner' : r < 0.9 ? 'walker' : 'bloater';
    if (nt === 'brutes') return r < 0.55 ? 'brute' : r < 0.7 ? 'bloater' : 'walker';
    if (day >= 3 && r < 0.1) return 'brute';
    if (day >= 2 && r < 0.2) return 'bloater';
    if (r < 0.4) return 'runner';
    return 'walker';
  }
  function spawnZombie(delay, variant = 'walker') {
    const side = randi(0, 3), mw = GRID_COLS * T, mh = GRID_ROWS * T;
    let x, y;
    if (side === 0) { x = ox + rand(-T, mw + T); y = oy - T * 1.5; }
    else if (side === 1) { x = ox + mw + T * 1.5; y = oy + rand(-T, mh + T); }
    else if (side === 2) { x = ox + rand(-T, mw + T); y = oy + mh + T * 1.5; }
    else { x = ox - T * 1.5; y = oy + rand(-T, mh + T); }
    const V = Sprites.VARIANTS[variant];
    const spd = { walker: 1, runner: 1.7, brute: 0.7, bloater: 0.6, boss: 0.5 }[variant];
    const hp = V.hp * (variant === 'boss' ? hpMult * crowd : hpMult); // Abominations are never thinned out
    zombies.push({ x, y, delay, v: variant, pal: randi(0, 7), hp, maxHp: hp, dead: 0, hit: 0, kx: 0,
      speed: rand(20, 28) * spd, wob: Math.random() * 6, phase: Math.random(), face: x < ox + mw / 2 ? 1 : -1 });
  }
  function damageZombie(z, dmg, fromX, fromY, noBlood) {
    if (!z || z.dead) return;
    z.hp -= dmg; z.hit = 0.18;
    if (!noBlood) { z.kx = (z.kx || 0) + Math.sign(z.x - fromX || 1) * T * 0.08 * Math.min(2, dmg); bloodSpray(z, Math.min(16, 3 + Math.round(dmg * 2))); }
    if (z.hp <= 0) { killZombie(z, !noBlood); Sound.play('splat'); }
  }
  function hc0() { return tileCenter(getHQ()); }
  function killZombie(z, spray = true) {
    z.dead = 0.01; z.fallDir = -z.face;
    if (z.v === 'bloater') { // bursts in a cloud of acid
      for (let i = 0; i < 26; i++) { const a = Math.random() * Math.PI * 2, sp = rand(30, 110); particles.push({ x: z.x, y: z.y - T * 0.35, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 40, life: rand(0.4, 0.9), t: 0, color: ['#b9d23a', '#8aa02a', '#e0f070'][randi(0, 2)] }); }
      decals.push({ x: z.x, y: z.y, r: T * 0.32, t: 0, color: '90,120,20' });
    } else if (spray) bloodSpray(z, 12);
    decals.push({ x: z.x + z.fallDir * T * 0.18, y: z.y + 1, r: T * (z.v === 'boss' ? 0.4 : 0.2), t: 0, grow: 0, color: '85,5,5' });
    if (decals.length > 140) decals.shift();
  }
  function bloodSpray(z, n) {
    const hy = z.y - T * 0.45 * Sprites.VARIANTS[z.v].scale;
    for (let i = 0; i < n; i++) particles.push({ x: z.x, y: hy, vx: rand(-50, 50) - z.face * 30, vy: rand(-80, -10), life: rand(0.3, 0.6), t: 0, color: ['#8a0e0e', '#b01818', '#5a0606'][randi(0, 2)] });
  }
  function nightEnd(win) {
    breach = !win; reinforce = false;
    if (win) { for (const z of zombies) if (!z.dead && z.delay <= 0) killZombie(z); zombies = zombies.filter(z => z.delay <= 0); return; }
    // the fence gives way: debris bursts where the horde smashes in, and a final surge pours through
    shake = 0.8;
    const hc = tileCenter(getHQ()), attackers = zombies.filter(z => !z.dead && z.delay <= 0 && z.attacking);
    for (let i = 0; i < 4; i++) {
      const z = attackers[i] || zombies[i]; if (!z) break;
      for (let k = 0; k < 16; k++) particles.push({ x: z.x, y: z.y - T * 0.2, vx: rand(-90, 90), vy: rand(-160, -40), life: rand(0.5, 1), t: 0, color: ['#6b5a43', '#4a3726', '#8a7a5b'][k % 3] });
    }
    for (let i = 0, k = Math.round(14 * crowd); i < k; i++) spawnZombie(i * 0.08 / crowd, pickVariant(S.cycle.day));
    for (const z of zombies) if (z.delay > 0) { const a = Math.atan2(z.y - hc.y, z.x - hc.x); z.x = hc.x + Math.cos(a) * T * 4.5; z.y = hc.y + Math.sin(a) * T * 3.2; }
  }
  // ---------- Night ability effects ----------
  // Flare Strike: a blast at (x, y) that damages and sets fire to every zombie nearby. Returns zombies hit.
  function flareStrike(x, y) {
    const R = T * 1.7;
    const hit = zombies.filter(z => !z.dead && z.delay <= 0 && Math.hypot(z.x - x, z.y - y) < R);
    defense.explode(x, y, 6, R);
    for (const z of hit) if (!z.dead) { z.burn = 4; z.burnT = 0; }
    for (let i = 0; i < 30; i++) { const a = Math.random() * Math.PI * 2, sp = rand(40, 170); particles.push({ x, y: y - T * 0.2, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.6 - 60, life: rand(0.4, 0.9), t: 0, color: ['#ffd36b', '#ff8a2a', '#ff5a1f', '#fff3c4'][randi(0, 3)] }); }
    flashes.push({ x, y, r: R * 1.6, t: 0, life: 0.5, color: '255,170,80' });
    floaters.push({ x, y: y - T * 0.6, text: hit.length ? `🔥 ${hit.length} hit` : '🔥 missed', t: 0 });
    return hit.length;
  }
  // Air Strike: a jet crosses the screen and drops a line of bombs through (x, y). Returns zombies in the strip.
  const STRIKE_LEN = 7, STRIKE_BOMBS = 7;
  let strikes = [];
  function airStrike(x, y) {
    const L = T * STRIKE_LEN, x0 = x - L / 2;
    const hit = zombies.filter(z => !z.dead && z.delay <= 0 && Math.abs(z.y - y) < T * 1.1 && Math.abs(z.x - x) < L / 2 + T * 0.5).length;
    const speed = (W + T * 8) / 1.7, start = -T * 4;
    const bombs = [];
    for (let i = 0; i < STRIKE_BOMBS; i++) { const bx = x0 + L * (i + 0.5) / STRIKE_BOMBS; bombs.push({ x: bx + rand(-T * 0.2, T * 0.2), y: y + rand(-T * 0.35, T * 0.35), drop: (bx - start) / speed, done: false }); }
    strikes.push({ t: 0, y, start, speed, bombs });
    Sound.play('jet');
    floaters.push({ x, y: y - T * 1.2, text: hit ? `✈️ ${hit} in the strike zone` : '✈️ Air strike inbound', t: 0 });
    return hit;
  }
  function updateStrikes(dt) {
    for (const st of strikes) {
      st.t += dt;
      for (const b of st.bombs) if (!b.done && st.t >= b.drop + 0.35) { b.done = true; defense.explode(b.x, b.y, 7, T * 1.25); flashes.push({ x: b.x, y: b.y, r: T * 2.2, t: 0, life: 0.35, color: '255,190,110' }); }
    }
    strikes = strikes.filter(st => st.t < 3.2);
  }
  function drawStrikes() {
    for (const st of strikes) {
      const px = st.start + st.speed * st.t, py = st.y - T * 2.6, s = T * 0.9;
      // falling bombs
      for (const b of st.bombs) if (!b.done && st.t >= b.drop) {
        const k = (st.t - b.drop) / 0.35, by = py + (b.y - py) * k * k;
        ctx.fillStyle = '#2a2a2a'; ctx.beginPath(); ctx.ellipse(b.x, by, T * 0.06, T * 0.12, 0, 0, 7); ctx.fill();
      }
      if (px > W + s * 3) continue;
      // ground shadow
      ctx.fillStyle = 'rgba(0,0,0,0.28)'; drawJet(px + T * 0.6, st.y + T * 0.2, s, true);
      // afterburner
      const g = ctx.createRadialGradient(px - s * 1.25, py, 0, px - s * 1.25, py, s * 0.9);
      g.addColorStop(0, 'rgba(255,210,120,0.9)'); g.addColorStop(1, 'rgba(255,120,40,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(px - s * 1.25, py, s * 0.9, 0, 7); ctx.fill();
      ctx.fillStyle = '#5d6670'; drawJet(px, py, s, false);
    }
  }
  // top-down jet silhouette pointing right, nose at (x + s*1.2, y)
  function drawJet(x, y, s, shadow) {
    ctx.beginPath();
    ctx.moveTo(x + s * 1.25, y);
    ctx.quadraticCurveTo(x + s * 0.9, y - s * 0.12, x + s * 0.3, y - s * 0.14);
    ctx.lineTo(x - s * 0.2, y - s * 0.95); ctx.lineTo(x - s * 0.45, y - s * 0.95); ctx.lineTo(x - s * 0.25, y - s * 0.14);
    ctx.lineTo(x - s * 0.85, y - s * 0.12); ctx.lineTo(x - s * 1.1, y - s * 0.45); ctx.lineTo(x - s * 1.2, y - s * 0.45); ctx.lineTo(x - s * 1.1, y);
    ctx.lineTo(x - s * 1.2, y + s * 0.45); ctx.lineTo(x - s * 1.1, y + s * 0.45); ctx.lineTo(x - s * 0.85, y + s * 0.12);
    ctx.lineTo(x - s * 0.25, y + s * 0.14); ctx.lineTo(x - s * 0.45, y + s * 0.95); ctx.lineTo(x - s * 0.2, y + s * 0.95); ctx.lineTo(x + s * 0.3, y + s * 0.14);
    ctx.quadraticCurveTo(x + s * 0.9, y + s * 0.12, x + s * 1.25, y);
    ctx.fill();
    if (!shadow) {
      ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.fillRect(x - s * 0.8, y - s * 0.05, s * 1.8, s * 0.05);
      ctx.fillStyle = '#2b3a48'; ctx.beginPath(); ctx.ellipse(x + s * 0.65, y, s * 0.22, s * 0.07, 0, 0, 7); ctx.fill(); // canopy
    }
  }
  // Emergency Repair: sparks and dust run along the fence line
  function repairFx() {
    const mw = GRID_COLS * T, mh = GRID_ROWS * T;
    for (let i = 0; i < 60; i++) {
      const side = randi(0, 3), u = Math.random();
      const x = side < 2 ? ox + u * mw : side === 2 ? ox : ox + mw, y = side >= 2 ? oy + u * mh : side === 0 ? oy : oy + mh;
      particles.push({ x, y, vx: rand(-30, 30), vy: rand(-90, -20), life: rand(0.4, 0.9), t: 0, color: i % 3 ? '#ffd36b' : 'rgba(150,125,95,0.8)', r: i % 3 ? undefined : rand(3, 5) });
    }
    const c = tileCenter(getHQ());
    floaters.push({ x: c.x, y: oy - T * 0.2, text: '🧱 Fence +25%', t: 0 });
    Sound.play('build');
  }
  // Rally: defenders fire 3x faster for `sec` seconds
  function rally(sec) {
    rallyT = sec;
    const c = tileCenter(getHQ());
    flashes.push({ x: c.x, y: c.y, r: Math.max(GRID_COLS, GRID_ROWS) * T * 0.7, t: 0, life: 0.8, color: '255,220,120' });
    floaters.push({ x: c.x, y: c.y - T * 1.3, text: '📢 RALLY!', t: 0 });
    Sound.play('march');
  }
  // The night has flipped to a win: no more reinforcements and the horde loses its extra toughness.
  function turnTide() {
    reinforce = false;
    if (tough > 1) { for (const z of zombies) { z.hp /= tough; z.maxHp /= tough; } hpMult = 1 / Math.pow(crowd, CROWD_HP_EXP); tough = 1; }
  }
  // Special-night atmosphere: drifting fog banks, or a blood moon with a red haze.
  function drawWeather() {
    if (nightAlpha < 0.05 || !S.cycle.plan || S.cycle.plan.day !== S.cycle.day) return;
    const type = S.cycle.plan.type, a = Math.min(1, nightAlpha / 0.6);
    if (type === 'fog') {
      const cx = ox + GRID_COLS * T / 2, cy = oy + GRID_ROWS * T / 2;
      for (let i = 0; i < 14; i++) {
        const k = i * 1.7, x = ((i * 173 + time * (8 + i % 4 * 3)) % (W + 400)) - 200, y = (i * 97 % H) + Math.sin(time * 0.3 + k) * 30;
        const r = T * (3 + (i % 3)), inBase = Math.hypot((x - cx) / (GRID_COLS * T * 0.5), (y - cy) / (GRID_ROWS * T * 0.5)) < 1;
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, `rgba(170,178,186,${(inBase ? 0.12 : 0.28) * a})`); g.addColorStop(1, 'rgba(170,178,186,0)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
      }
    } else if (type === 'bloodmoon') {
      const mx = W - T * 3.2, my = T * 2.4, mr = T * 0.9;
      const glow = ctx.createRadialGradient(mx, my, mr * 0.5, mx, my, mr * 3.2);
      glow.addColorStop(0, `rgba(200,30,30,${0.35 * a})`); glow.addColorStop(1, 'rgba(200,30,30,0)');
      ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(mx, my, mr * 3.2, 0, 7); ctx.fill();
      const mg = ctx.createRadialGradient(mx - mr * 0.3, my - mr * 0.3, mr * 0.1, mx, my, mr);
      mg.addColorStop(0, `rgba(255,120,100,${a})`); mg.addColorStop(1, `rgba(150,20,20,${a})`);
      ctx.fillStyle = mg; ctx.beginPath(); ctx.arc(mx, my, mr, 0, 7); ctx.fill();
      ctx.fillStyle = `rgba(90,10,10,${0.35 * a})`; ctx.beginPath(); ctx.arc(mx + mr * 0.25, my + mr * 0.1, mr * 0.22, 0, 7); ctx.arc(mx - mr * 0.3, my + mr * 0.35, mr * 0.14, 0, 7); ctx.fill();
      const v = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.max(W, H) * 0.7);
      v.addColorStop(0, 'rgba(120,0,0,0)'); v.addColorStop(1, `rgba(120,0,0,${0.3 * a})`);
      ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);
    }
  }
  let flashes = [];
  function drawFlashes(dt) {
    for (const f of flashes) {
      f.t += dt; const k = f.t / f.life; if (k >= 1) continue;
      const g = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.r);
      g.addColorStop(0, `rgba(${f.color},${0.45 * (1 - k)})`); g.addColorStop(1, `rgba(${f.color},0)`);
      ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = g; ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, 7); ctx.fill(); ctx.restore();
    }
    flashes = flashes.filter(f => f.t < f.life);
  }
  function rallyActive() { return rallyT > 0; }

  function dust(x, y) {
    const cx = ox + (x + 0.5) * T, cy = oy + (y + 0.5) * T;
    for (let i = 0; i < 18; i++) particles.push({ x: cx + rand(-T / 3, T / 3), y: cy + rand(-T / 3, T / 3), vx: rand(-30, 30), vy: rand(-30, -5), life: rand(0.6, 1.2), t: 0, color: 'rgba(140,120,95,0.6)', r: rand(3, 6) });
  }
  function puff(x, y, color) { for (let i = 0; i < 6; i++) particles.push({ x, y, vx: rand(-40, 40), vy: rand(-60, 0), life: rand(0.3, 0.6), t: 0, color }); }

  // ---------- Main draw ----------
  function frame(dt) {
    time += dt;
    if (!ctx) return;
    if (cyclePhase() === 'day' && S.cycle.t > 5) Sprites.warm(2, zu() * dpr); // get tonight's zombie frames ready
    ctx.save();
    if (shake > 0) { shake -= dt; ctx.translate(rand(-4, 4), rand(-4, 4)); }
    if (mode === 'base') drawBase(dt); else drawWorld(dt);
    ctx.restore();
  }

  // ===== BASE =====
  // Ground art is painted once per resize into caches: the wasteland backdrop, one continuous packed-dirt
  // sheet for cleared land and one debris sheet for rubble. Each frame just copies tiles out of them.
  let clearTex = null, rubbleTex = null;
  function makeNoise(seed) {
    const r = seeded(seed), N = 256, v = new Float32Array(N * N);
    for (let i = 0; i < v.length; i++) v[i] = r();
    const at = (x, y) => v[(y & 255) * N + (x & 255)];
    const n = (x, y) => {
      const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
      const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
      const a = at(xi, yi), b = at(xi + 1, yi), c = at(xi, yi + 1), d = at(xi + 1, yi + 1);
      return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
    };
    return (x, y, oct = 4) => { let s = 0, amp = 0.5, f = 1, tot = 0; for (let o = 0; o < oct; o++) { s += n(x * f, y * f) * amp; tot += amp; amp *= 0.5; f *= 2.03; } return s / tot; };
  }
  // Paint a per-pixel texture at reduced resolution (smoothly upscaled) — colorFn(x, y) -> [r,g,b] in CSS px.
  function paintNoise(g, w, h, colorFn, step = 2) {
    const cw = Math.ceil(w / step), ch = Math.ceil(h / step);
    const c = document.createElement('canvas'); c.width = cw; c.height = ch;
    const cx = c.getContext('2d'), img = cx.createImageData(cw, ch), d = img.data;
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
      const col = colorFn(x * step, y * step), i = (y * cw + x) * 4;
      d[i] = col[0]; d[i + 1] = col[1]; d[i + 2] = col[2]; d[i + 3] = 255;
    }
    cx.putImageData(img, 0, 0);
    g.imageSmoothingEnabled = true; g.drawImage(c, 0, 0, w, h);
  }
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const sstep = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
  function pebbles(g, rnd, x0, y0, w, h, count, size, cols) {
    for (let i = 0; i < count; i++) {
      const x = x0 + rnd() * w, y = y0 + rnd() * h, r = size * (0.4 + rnd() * 0.8), a = rnd() * 3;
      g.fillStyle = 'rgba(0,0,0,0.28)'; g.beginPath(); g.ellipse(x + r * 0.35, y + r * 0.35, r, r * 0.75, a, 0, 7); g.fill();
      g.fillStyle = cols[Math.floor(rnd() * cols.length)]; g.beginPath(); g.ellipse(x, y, r, r * 0.75, a, 0, 7); g.fill();
      g.fillStyle = 'rgba(255,245,225,0.18)'; g.beginPath(); g.ellipse(x - r * 0.3, y - r * 0.3, r * 0.45, r * 0.3, a, 0, 7); g.fill();
    }
  }
  function crack(g, rnd, x, y, len, width, col) {
    g.strokeStyle = col; g.lineWidth = width; g.lineCap = 'round'; g.lineJoin = 'round';
    let a = rnd() * Math.PI * 2; g.beginPath(); g.moveTo(x, y);
    for (let s = 0; s < len; s += 4) {
      a += (rnd() - 0.5) * 0.9; x += Math.cos(a) * 4; y += Math.sin(a) * 4; g.lineTo(x, y);
      if (rnd() < 0.08) { const bx = x, by = y, ba = a + (rnd() < 0.5 ? 1 : -1) * (0.6 + rnd()); g.moveTo(bx, by); g.lineTo(bx + Math.cos(ba) * 7, by + Math.sin(ba) * 7); g.moveTo(x, y); }
    }
    g.stroke();
  }
  function grassTuft(g, rnd, x, y, s, dry) {
    const n = 4 + Math.floor(rnd() * 5);
    g.lineCap = 'round';
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + (rnd() - 0.5) * 1.6, l = s * (0.6 + rnd() * 0.7);
      g.strokeStyle = dry ? ['#8a7a4a', '#9c8a55', '#6f6a3a', '#7d6b3c'][i % 4] : ['#5d6a32', '#6e7a3a', '#4c5a2a'][i % 3];
      g.lineWidth = 1 + rnd() * 0.6;
      g.beginPath(); g.moveTo(x + (rnd() - 0.5) * s * 0.4, y);
      g.quadraticCurveTo(x + Math.cos(a) * l * 0.5, y + Math.sin(a) * l * 0.6, x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
    }
  }
  function deadTree(g, rnd, x, y, s) {
    g.fillStyle = 'rgba(0,0,0,0.25)'; g.beginPath(); g.ellipse(x + s * 0.5, y + 2, s * 0.9, s * 0.22, 0, 0, 7); g.fill();
    const branch = (bx, by, a, l, w, d) => {
      const ex = bx + Math.cos(a) * l, ey = by + Math.sin(a) * l;
      g.strokeStyle = d === 0 ? '#2a2119' : '#33281e'; g.lineWidth = w; g.lineCap = 'round';
      g.beginPath(); g.moveTo(bx, by); g.quadraticCurveTo((bx + ex) / 2 + (rnd() - 0.5) * l * 0.3, (by + ey) / 2, ex, ey); g.stroke();
      if (d < 3) { const k = 2 + (rnd() < 0.4 ? 1 : 0); for (let i = 0; i < k; i++) branch(ex, ey, a + (rnd() - 0.5) * 1.3, l * (0.55 + rnd() * 0.2), w * 0.6, d + 1); }
    };
    branch(x, y, -Math.PI / 2 + (rnd() - 0.5) * 0.3, s * 0.55, Math.max(2, s * 0.12), 0);
  }

  function buildGround() {
    groundCache = document.createElement('canvas');
    groundCache.width = W * dpr; groundCache.height = H * dpr;
    const g = groundCache.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const rnd = seeded(42), nA = makeNoise(7), nB = makeNoise(19), nC = makeNoise(31);
    const gx0 = ox, gy0 = oy, gx1 = ox + GRID_COLS * T, gy1 = oy + GRID_ROWS * T;
    const roadY = gy1 + T * 0.9;
    // --- wasteland earth: dry soil, darker damp hollows, patches of dead grass, ash drifts
    const soil = [96, 80, 58], damp = [62, 52, 40], grass = [92, 88, 54], ash = [118, 110, 100];
    paintNoise(g, W, H, (x, y) => {
      const sc = 1 / (T * 3);
      const base = nA(x * sc, y * sc, 5), patch = nB(x * sc * 0.8 + 9, y * sc * 0.8, 4), ashN = nC(x * sc * 0.6, y * sc * 0.6 + 5, 3);
      const grain = nC(x * 0.35, y * 0.35, 2);
      let c = mix(damp, soil, sstep(0.3, 0.62, base));
      c = mix(c, grass, sstep(0.55, 0.72, patch) * 0.8);
      c = mix(c, ash, sstep(0.6, 0.8, ashN) * 0.45);
      const k = 0.86 + grain * 0.28;
      return [c[0] * k, c[1] * k, c[2] * k];
    });
    // old asphalt road along the bottom, broken and overgrown
    const rh = T * 0.95;
    g.fillStyle = '#2c2a27'; g.fillRect(0, roadY - rh / 2, W, rh);
    for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(${rnd() < 0.5 ? '0,0,0' : '120,115,105'},${rnd() * 0.15})`; g.fillRect(rnd() * W, roadY - rh / 2 + rnd() * rh, 1 + rnd() * 3, 1 + rnd() * 2); }
    g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(0, roadY - rh / 2, W, 2); g.fillRect(0, roadY + rh / 2 - 2, W, 2);
    g.strokeStyle = 'rgba(205,180,90,0.42)'; g.lineWidth = 2.5; g.setLineDash([T * 0.5, T * 0.45]);
    g.beginPath(); g.moveTo(0, roadY); g.lineTo(W, roadY); g.stroke(); g.setLineDash([]);
    for (let i = 0; i < 14; i++) crack(g, rnd, rnd() * W, roadY - rh / 2 + rnd() * rh, 20 + rnd() * 40, 1.2, 'rgba(10,8,6,0.55)');
    for (let i = 0; i < 6; i++) { // potholes
      const x = rnd() * W, y = roadY - rh * 0.3 + rnd() * rh * 0.6, r = T * (0.12 + rnd() * 0.12);
      g.fillStyle = 'rgba(15,13,11,0.7)'; g.beginPath(); g.ellipse(x, y, r * 1.3, r * 0.8, rnd(), 0, 7); g.fill();
      g.fillStyle = 'rgba(70,80,85,0.35)'; g.beginPath(); g.ellipse(x - r * 0.2, y - r * 0.1, r * 0.7, r * 0.4, 0, 0, 7); g.fill();
    }
    for (let i = 0; i < 40; i++) grassTuft(g, rnd, rnd() * W, roadY + (rnd() < 0.5 ? -1 : 1) * (rh / 2 - rnd() * 4), 5 + rnd() * 5, true);
    // tire tracks across the dirt
    g.strokeStyle = 'rgba(40,32,24,0.22)'; g.lineWidth = 3;
    for (let t = 0; t < 2; t++) {
      const sx = rnd() * W * 0.3, sy = rnd() < 0.5 ? 0 : H;
      for (const off of [0, 9]) { g.beginPath(); g.moveTo(sx + off, sy); g.bezierCurveTo(sx + W * 0.25 + off, H * 0.4, gx0 - T + off, gy0 + T * 3, gx0 - T * 0.2 + off, roadY); g.stroke(); }
    }
    // cracks in the dry soil, stones, tufts
    const outside = (x, y) => x < gx0 - 8 || x > gx1 + 8 || y < gy0 - 8 || y > gy1 + 8;
    for (let i = 0; i < 70; i++) { const x = rnd() * W, y = rnd() * H; if (outside(x, y)) crack(g, rnd, x, y, 12 + rnd() * 30, 1, 'rgba(30,22,15,0.35)'); }
    for (let i = 0; i < 520; i++) { const x = rnd() * W, y = rnd() * H; if (outside(x, y)) pebbles(g, rnd, x, y, 1, 1, 1, 1.2 + rnd() * 2.2, ['#7a6f62', '#8c8273', '#5f574d', '#9a8f7d']); }
    for (let i = 0; i < 240; i++) {
      const x = rnd() * W, y = rnd() * H; if (!outside(x, y)) continue;
      if (nB(x / (T * 2.4) + 9, y / (T * 2.4), 3) > 0.5 || rnd() < 0.25) grassTuft(g, rnd, x, y, 6 + rnd() * 7, rnd() < 0.8);
    }
    // a few rocks and scrap pieces
    for (let i = 0; i < 18; i++) {
      const x = rnd() * W, y = rnd() * H; if (!outside(x, y)) continue;
      const r = T * (0.15 + rnd() * 0.2);
      g.fillStyle = 'rgba(0,0,0,0.3)'; g.beginPath(); g.ellipse(x + r * 0.4, y + r * 0.5, r * 1.1, r * 0.6, 0, 0, 7); g.fill();
      const rg = g.createLinearGradient(x - r, y - r, x + r, y + r); rg.addColorStop(0, '#8e8577'); rg.addColorStop(1, '#4e473f');
      g.fillStyle = rg; g.beginPath(); g.moveTo(x - r, y + r * 0.3); g.lineTo(x - r * 0.6, y - r * 0.6); g.lineTo(x + r * 0.3, y - r * 0.8); g.lineTo(x + r, y - r * 0.1); g.lineTo(x + r * 0.7, y + r * 0.5); g.closePath(); g.fill();
    }
    // the ruin field fades into the wasteland: soft dark falloff plus debris spilling past the edge
    g.save(); g.shadowColor = 'rgba(20,16,12,0.85)'; g.shadowBlur = T * 0.9;
    g.fillStyle = '#463e35'; g.fillRect(gx0, gy0, gx1 - gx0, gy1 - gy0); g.restore();
    for (let i = 0; i < 600; i++) {
      const side = Math.floor(rnd() * 4), out = Math.pow(rnd(), 2) * T * 0.9;
      const x = side < 2 ? gx0 + rnd() * (gx1 - gx0) : side === 2 ? gx0 - out : gx1 + out;
      const y = side >= 2 ? gy0 + rnd() * (gy1 - gy0) : side === 0 ? gy0 - out : gy1 + out;
      pebbles(g, rnd, x, y, 1, 1, 1, 1 + rnd() * 2.6, ['#8a8276', '#6f685e', '#9a9283', '#8e4a34']);
    }
    // dead trees with long shadows
    for (let i = 0; i < 22; i++) {
      const x = rnd() * W, y = rnd() * H;
      if (x > gx0 - T * 1.2 && x < gx1 + T * 1.2 && y > gy0 - T * 1.2 && y < gy1 + T * 1.5) continue;
      if (Math.abs(y - roadY) < rh * 0.8) continue;
      deadTree(g, rnd, x, y, T * (0.45 + rnd() * 0.4));
    }
    // soft vignette so the eye settles on the outpost
    const vg = g.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.38)');
    g.fillStyle = vg; g.fillRect(0, 0, W, H);
    buildTileSheets();
  }

  // Grid-sized sheets in grid coordinates (0..GRID_COLS*T). Drawn at device resolution.
  function buildTileSheets() {
    const w = GRID_COLS * T, h = GRID_ROWS * T;
    const sheet = () => { const c = document.createElement('canvas'); c.width = Math.ceil(w * dpr); c.height = Math.ceil(h * dpr); const g = c.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); return [c, g]; };
    // --- cleared land: packed, swept dirt with gravel, footpath wear and faint tile seams
    const [cc, cg] = sheet(), n1 = makeNoise(55), n2 = makeNoise(77), rnd = seeded(99);
    const hqC = { x: (HQ_POS.x + 1) * T, y: (HQ_POS.y + 1) * T };
    paintNoise(cg, w, h, (x, y) => {
      const sc = 1 / (T * 1.6), base = n1(x * sc, y * sc, 4), grain = n2(x * 0.5, y * 0.5, 2);
      const dh = Math.hypot(x - hqC.x, y - hqC.y) / (T * 4.5);
      let c = mix([118, 100, 74], [146, 126, 94], sstep(0.3, 0.7, base));
      c = mix(c, [158, 140, 108], clamp(1 - dh, 0, 1) * 0.35); // ground around the HQ is worn lighter
      const k = 0.9 + grain * 0.2;
      return [c[0] * k, c[1] * k, c[2] * k];
    });
    // worn paths: cross from HQ to the edges
    cg.strokeStyle = 'rgba(170,152,118,0.22)'; cg.lineCap = 'round';
    for (const [ex, ey] of [[0, hqC.y], [w, hqC.y], [hqC.x, 0], [hqC.x, h]]) {
      cg.lineWidth = T * 0.5; cg.beginPath(); cg.moveTo(hqC.x, hqC.y); cg.quadraticCurveTo((hqC.x + ex) / 2 + (rnd() - 0.5) * T, (hqC.y + ey) / 2 + (rnd() - 0.5) * T, ex, ey); cg.stroke();
    }
    // boot/tire marks, gravel, small stones, the odd oil stain
    for (let i = 0; i < 30; i++) { const x = rnd() * w, y = rnd() * h, r = T * (0.12 + rnd() * 0.25); const og = cg.createRadialGradient(x, y, 0, x, y, r); og.addColorStop(0, 'rgba(40,30,22,0.22)'); og.addColorStop(1, 'rgba(40,30,22,0)'); cg.fillStyle = og; cg.beginPath(); cg.ellipse(x, y, r * 1.4, r, rnd() * 3, 0, 7); cg.fill(); }
    for (let i = 0; i < w * h / 55; i++) { cg.fillStyle = `rgba(${rnd() < 0.5 ? '70,58,42' : '190,175,145'},${0.2 + rnd() * 0.3})`; cg.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 1.4, 1 + rnd() * 1.4); }
    pebbles(cg, rnd, 0, 0, w, h, Math.floor(GRID_COLS * GRID_ROWS * 1.6), 1.6, ['#8b7f6c', '#a1957f', '#6e6455']);
    for (let i = 0; i < GRID_COLS * GRID_ROWS * 0.35; i++) crack(cg, rnd, rnd() * w, rnd() * h, 6 + rnd() * 14, 0.8, 'rgba(60,45,30,0.3)');
    // faint survey seams so the build grid stays readable
    cg.strokeStyle = 'rgba(55,40,26,0.16)'; cg.lineWidth = 1;
    for (let x = 0; x <= GRID_COLS; x++) { cg.beginPath(); cg.moveTo(x * T + 0.5, 0); cg.lineTo(x * T + 0.5, h); cg.stroke(); }
    for (let y = 0; y <= GRID_ROWS; y++) { cg.beginPath(); cg.moveTo(0, y * T + 0.5); cg.lineTo(w, y * T + 0.5); cg.stroke(); }
    clearTex = cc;

    // --- rubble: collapsed concrete, bricks, rebar, scrap and weeds on dusty ground
    const [rc, rg] = sheet(), n3 = makeNoise(123);
    paintNoise(rg, w, h, (x, y) => {
      const v = n3(x / (T * 1.2), y / (T * 1.2), 4), grain = n2(x * 0.6 + 50, y * 0.6, 2);
      const c = mix([58, 52, 45], [86, 78, 66], v), k = 0.85 + grain * 0.3;
      return [c[0] * k, c[1] * k, c[2] * k];
    });
    paintRubbleField(rg, w, h);
    rubbleTex = rc;
  }

  // Rubble is painted across the whole sheet (not tile by tile) so neighbouring debris tiles read as one
  // continuous ruin field; each tile is then cut out of it. Debris density follows a noise field.
  function paintRubbleField(g, w, h) {
    const r = seeded(4242), dens = makeNoise(321), pad = T * 0.3;
    const density = (x, y) => sstep(0.25, 0.7, dens(x / (T * 1.8), y / (T * 1.8), 3));
    // 1. low mounds of crushed concrete and dust
    for (let i = 0; i < GRID_COLS * GRID_ROWS * 1.4; i++) {
      const x = -pad + r() * (w + pad * 2), y = -pad + r() * (h + pad * 2), d = density(x, y);
      if (r() > 0.35 + d * 0.65) continue;
      const rx = T * (0.35 + r() * 0.45 + d * 0.25), ry = rx * (0.55 + r() * 0.25), a = (r() - 0.5) * 0.8;
      g.save(); g.translate(x, y); g.rotate(a);
      let gr = g.createRadialGradient(rx * 0.25, ry * 0.4, 0, rx * 0.1, ry * 0.2, rx * 1.15);
      gr.addColorStop(0, 'rgba(0,0,0,0.32)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.beginPath(); g.ellipse(rx * 0.15, ry * 0.3, rx * 1.15, ry * 1.1, 0, 0, 7); g.fill();
      gr = g.createRadialGradient(-rx * 0.3, -ry * 0.4, 0, 0, 0, rx);
      gr.addColorStop(0, 'rgba(150,142,128,0.55)'); gr.addColorStop(0.6, 'rgba(105,97,86,0.4)'); gr.addColorStop(1, 'rgba(80,72,62,0)');
      g.fillStyle = gr; g.beginPath(); g.ellipse(0, 0, rx, ry, 0, 0, 7); g.fill();
      g.restore();
    }
    // 2. fine gravel and grit everywhere
    for (let i = 0; i < w * h / 18; i++) {
      const x = r() * w, y = r() * h;
      g.fillStyle = `rgba(${r() < 0.5 ? '28,24,20' : '165,155,138'},${0.18 + r() * 0.3})`;
      g.fillRect(x, y, 1 + r() * 1.8, 1 + r() * 1.8);
    }
    // 3. broken wall stubs: a run of concrete with exposed brick, lying across tiles
    for (let i = 0; i < GRID_COLS * GRID_ROWS * 0.07; i++) {
      const x = r() * w, y = r() * h, L = T * (0.8 + r() * 1.1), th = T * 0.16, a = r() < 0.5 ? (r() - 0.5) * 0.3 : Math.PI / 2 + (r() - 0.5) * 0.3;
      g.save(); g.translate(x, y); g.rotate(a);
      g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(-L / 2 + 3, -th / 2 + 4, L, th);
      g.fillStyle = '#8a8478'; g.beginPath(); g.moveTo(-L / 2, -th / 2);
      for (let s = 0; s <= 6; s++) g.lineTo(-L / 2 + L * s / 6, -th / 2 + (s % 2 ? -1 : 1) * r() * 2);
      g.lineTo(L / 2, th / 2); g.lineTo(-L / 2, th / 2); g.closePath(); g.fill();
      g.fillStyle = 'rgba(255,250,235,0.18)'; g.fillRect(-L / 2, -th / 2, L, 2);
      const bs = -L / 2 + L * (0.3 + r() * 0.3), bl = L * 0.25;
      for (let bx = bs; bx < bs + bl; bx += T * 0.09) { g.fillStyle = r() < 0.5 ? '#8e4a34' : '#7a3f2c'; g.fillRect(bx, -th / 2 + 1, T * 0.08, th - 2); }
      g.strokeStyle = '#6a3a22'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(L / 2, 0); g.lineTo(L / 2 + T * 0.12, -T * 0.05); g.moveTo(L / 2, th * 0.3); g.lineTo(L / 2 + T * 0.09, th * 0.6); g.stroke();
      g.restore();
    }
    // 4. concrete chunks, denser on the mounds
    for (let i = 0; i < GRID_COLS * GRID_ROWS * 16; i++) {
      const cx = r() * w, cy = r() * h, d = density(cx, cy);
      if (r() > 0.2 + d * 0.8) continue;
      const big = r() < 0.15, s = T * (big ? 0.1 + r() * 0.08 : 0.025 + r() * 0.06), a = r() * Math.PI, k = 4 + Math.floor(r() * 3), pts = [];
      for (let j = 0; j < k; j++) { const aa = a + j / k * Math.PI * 2 + (r() - 0.5) * 0.7, rr = s * (0.6 + r() * 0.6); pts.push([cx + Math.cos(aa) * rr, cy + Math.sin(aa) * rr * 0.75]); }
      const poly = (dx, dy) => { g.beginPath(); g.moveTo(pts[0][0] + dx, pts[0][1] + dy); for (const p of pts) g.lineTo(p[0] + dx, p[1] + dy); g.closePath(); };
      g.fillStyle = 'rgba(0,0,0,0.38)'; poly(s * 0.35, s * 0.4); g.fill();
      const brick = r() < 0.18, tone = 105 + Math.floor(r() * 60);
      g.fillStyle = brick ? ['#8e4a34', '#7a3f2c', '#9c5a40'][Math.floor(r() * 3)] : `rgb(${tone},${tone - 5},${tone - 13})`; poly(0, 0); g.fill();
      if (s > T * 0.05) {
        g.strokeStyle = 'rgba(255,250,235,0.22)'; g.lineWidth = 1; g.beginPath(); g.moveTo(pts[0][0], pts[0][1]); g.lineTo(pts[1][0], pts[1][1]); g.stroke();
        if (big && !brick && r() < 0.6) { g.strokeStyle = '#6a3a22'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a) * s * 1.8, cy + Math.sin(a) * s * 1.4 - s * 0.6); g.stroke(); }
      }
    }
    // 5. scrap: planks, corrugated sheets, tyres, a barrel
    for (let i = 0; i < GRID_COLS * GRID_ROWS * 0.35; i++) {
      const x = r() * w, y = r() * h, kind = r();
      g.save(); g.translate(x, y); g.rotate(r() * Math.PI);
      if (kind < 0.4) { g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(-T * 0.22 + 2, -T * 0.035 + 2, T * 0.44, T * 0.07); g.fillStyle = r() < 0.5 ? '#6d5236' : '#5a4430'; g.fillRect(-T * 0.22, -T * 0.035, T * 0.44, T * 0.07); g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(-T * 0.22, 0, T * 0.44, 1); }
      else if (kind < 0.7) { g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(-T * 0.15 + 2, -T * 0.1 + 3, T * 0.3, T * 0.2); g.fillStyle = '#676b6c'; g.fillRect(-T * 0.15, -T * 0.1, T * 0.3, T * 0.2); g.fillStyle = 'rgba(140,70,35,0.55)'; g.fillRect(-T * 0.04, -T * 0.1, T * 0.13, T * 0.2); for (let k = -3; k <= 3; k++) { g.fillStyle = 'rgba(0,0,0,0.2)'; g.fillRect(k * T * 0.042, -T * 0.1, 1, T * 0.2); } }
      else if (kind < 0.88) { g.fillStyle = 'rgba(0,0,0,0.3)'; g.beginPath(); g.arc(2, 3, T * 0.1, 0, 7); g.fill(); g.fillStyle = '#1b1a19'; g.beginPath(); g.arc(0, 0, T * 0.1, 0, 7); g.fill(); g.fillStyle = '#3a3632'; g.beginPath(); g.arc(0, 0, T * 0.045, 0, 7); g.fill(); }
      else { g.fillStyle = 'rgba(0,0,0,0.3)'; g.beginPath(); g.ellipse(3, 3, T * 0.18, T * 0.09, 0, 0, 7); g.fill(); g.fillStyle = '#5b6b3c'; g.fillRect(-T * 0.17, -T * 0.08, T * 0.34, T * 0.16); g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(-T * 0.06, -T * 0.08, 2, T * 0.16); g.fillRect(T * 0.06, -T * 0.08, 2, T * 0.16); g.fillStyle = 'rgba(120,60,30,0.5)'; g.fillRect(-T * 0.17, -T * 0.02, T * 0.1, T * 0.08); }
      g.restore();
    }
    // 6. wrecked cars, kept inside a tile so a car is never cut in half at the edge of cleared land
    for (let y = 0; y < GRID_ROWS; y++) for (let x = 0; x < GRID_COLS; x++)
      if (hash(x, y, 7) < 0.08) wreckedCar(g, seeded(Math.floor(hash(x, y, 8) * 1e9)), x * T, y * T);
    // 7. weeds pushing through
    for (let i = 0; i < GRID_COLS * GRID_ROWS * 1.6; i++) grassTuft(g, r, r() * w, r() * h, T * (0.08 + r() * 0.1), r() < 0.6);
  }
  function wreckedCar(g, r, px, py) {
    const cx = px + T / 2, cy = py + T / 2, a = (r() - 0.5) * 0.8;
    g.save(); g.translate(cx, cy); g.rotate(a);
    const L = T * 0.78, Wd = T * 0.4;
    g.fillStyle = 'rgba(0,0,0,0.35)'; g.beginPath(); g.roundRect(-L / 2 + 3, -Wd / 2 + 4, L, Wd, 5); g.fill();
    const body = ['#6e3b2a', '#4f5a5e', '#7b6a3a', '#5c3c3c'][Math.floor(r() * 4)];
    const bg = g.createLinearGradient(0, -Wd / 2, 0, Wd / 2); bg.addColorStop(0, shade(body, 1.25)); bg.addColorStop(1, shade(body, 0.7));
    g.fillStyle = bg; g.beginPath(); g.roundRect(-L / 2, -Wd / 2, L, Wd, 5); g.fill();
    g.fillStyle = 'rgba(120,60,30,0.45)'; for (let i = 0; i < 6; i++) { g.beginPath(); g.ellipse((r() - 0.5) * L * 0.8, (r() - 0.5) * Wd * 0.7, T * 0.05, T * 0.03, r() * 3, 0, 7); g.fill(); } // rust
    g.fillStyle = '#1c1f22'; g.beginPath(); g.roundRect(-L * 0.12, -Wd * 0.38, L * 0.3, Wd * 0.76, 3); g.fill(); // roof hole / windows
    g.fillStyle = 'rgba(150,170,180,0.25)'; g.fillRect(-L * 0.1, -Wd * 0.34, L * 0.08, Wd * 0.3);
    g.fillStyle = shade(body, 0.85); g.fillRect(L * 0.2, -Wd * 0.42, L * 0.26, Wd * 0.84); // hood
    g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 1; g.strokeRect(L * 0.2, -Wd * 0.42, L * 0.26, Wd * 0.84);
    g.fillStyle = '#121212'; for (const [wx, wy] of [[-L * 0.32, -Wd / 2], [L * 0.28, -Wd / 2], [-L * 0.32, Wd / 2], [L * 0.28, Wd / 2]]) { g.fillRect(wx - T * 0.05, wy - T * 0.025, T * 0.1, T * 0.05); }
    g.restore();
  }

  function drawBase(dt) {
    if (!groundCache) buildGround();
    ctx.drawImage(groundCache, 0, 0, W, H);
    const rub = new Set(S.rubble);
    // tiles: copy each one out of the matching pre-painted sheet
    for (let y = 0; y < GRID_ROWS; y++) for (let x = 0; x < GRID_COLS; x++) {
      const isRub = rub.has(x + ',' + y), src = isRub ? rubbleTex : clearTex;
      ctx.drawImage(src, x * T * dpr, y * T * dpr, T * dpr, T * dpr, ox + x * T, oy + y * T, T, T);
    }
    // cleared land sits a little higher than the rubble field: soft shadow where it meets debris
    for (let y = 0; y < GRID_ROWS; y++) for (let x = 0; x < GRID_COLS; x++) {
      if (!rub.has(x + ',' + y)) continue;
      const px = ox + x * T, py = oy + y * T, s = T * 0.18;
      const open = (a, b) => a >= 0 && b >= 0 && a < GRID_COLS && b < GRID_ROWS && !rub.has(a + ',' + b);
      if (open(x, y - 1)) { const gr = ctx.createLinearGradient(0, py, 0, py + s); gr.addColorStop(0, 'rgba(0,0,0,0.35)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = gr; ctx.fillRect(px, py, T, s); }
      if (open(x - 1, y)) { const gr = ctx.createLinearGradient(px, 0, px + s, 0); gr.addColorStop(0, 'rgba(0,0,0,0.3)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = gr; ctx.fillRect(px, py, s, T); }
    }
    // fence on edges between cleared and rubble/out
    drawFence(rub);
    if (hover && !UI.selectedTile && !UI.moving && !UI.targeting) { ctx.fillStyle = 'rgba(255,226,138,0.12)'; ctx.fillRect(ox + hover.x * T, oy + hover.y * T, T, T); }
    // buildings (sorted by y for overlap)
    const list = [...S.buildings].sort((a, b) => (a.y + (BLD[a.type].size || 1)) - (b.y + (BLD[b.type].size || 1)));
    for (const b of list) drawBuilding(b);
    // move-mode preview
    if (UI.moving) {
      const mb = UI.moving, sz = BLD[mb.type].size || 1, pulse = 0.5 + Math.sin(time * 6) * 0.3;
      ctx.strokeStyle = `rgba(255,226,138,${pulse})`; ctx.lineWidth = 2; ctx.setLineDash([6, 4]);
      ctx.strokeRect(ox + mb.x * T + 2, oy + mb.y * T + 2, sz * T - 4, sz * T - 4); ctx.setLineDash([]);
      if (hover) {
        const ok = canPlaceAt(mb, hover.x, hover.y) || (hover.x === mb.x && hover.y === mb.y);
        const gx = ox + hover.x * T, gy = oy + hover.y * T;
        ctx.fillStyle = ok ? 'rgba(95,211,95,0.35)' : 'rgba(224,82,63,0.35)';
        ctx.fillRect(gx, gy, sz * T, sz * T);
        ctx.strokeStyle = ok ? '#7fe07f' : '#ff6a55'; ctx.lineWidth = 2; ctx.strokeRect(gx + 1, gy + 1, sz * T - 2, sz * T - 2);
        ctx.globalAlpha = 0.85; ctx.font = `${Math.floor(T * (sz === 2 ? 0.7 : 0.5))}px serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(BLD[mb.type].icon, gx + sz * T / 2, gy + sz * T / 2); ctx.globalAlpha = 1;
      }
    }
    // selection highlight
    if (UI.selectedTile) {
      const st = UI.selectedTile;
      ctx.strokeStyle = '#ffe28a'; ctx.lineWidth = 2; ctx.setLineDash([5, 4]);
      ctx.strokeRect(ox + st.x * T + 2, oy + st.y * T + 2, (st.w || 1) * T - 4, (st.w || 1) * T - 4); ctx.setLineDash([]);
    }
    // zombies & night
    drawNight(dt);
    updateZombies(dt);
    defense.drawUnder(ctx);
    drawZombies();
    defense.drawOver(ctx);
    drawWeather();
    updateStrikes(dt);
    drawFlashes(dt);
    drawStrikes();
    if (UI.targeting && aim) { // aiming reticle under the cursor: circle for the flare, a strip for the air strike
      const R = T * 1.7, p = 0.6 + Math.sin(time * 8) * 0.25;
      ctx.strokeStyle = `rgba(255,150,60,${p})`; ctx.lineWidth = 2; ctx.setLineDash([6, 5]);
      if (ABILITIES[UI.targeting].band) { const L = T * STRIKE_LEN; ctx.fillStyle = `rgba(255,120,50,${p * 0.15})`; ctx.fillRect(aim.px - L / 2, aim.py - T * 1.1, L, T * 2.2); ctx.strokeRect(aim.px - L / 2, aim.py - T * 1.1, L, T * 2.2); }
      else { ctx.beginPath(); ctx.arc(aim.px, aim.py, R, 0, 7); ctx.stroke(); }
      ctx.setLineDash([]);
      ctx.beginPath(); ctx.moveTo(aim.px - 8, aim.py); ctx.lineTo(aim.px + 8, aim.py); ctx.moveTo(aim.px, aim.py - 8); ctx.lineTo(aim.px, aim.py + 8); ctx.stroke();
    }
    drawLabels();
    drawParticles(dt);
    drawFloaters(dt);
  }

  function drawFence(rub) {
    const isOpen = (x, y) => x >= 0 && y >= 0 && x < GRID_COLS && y < GRID_ROWS && !rub.has(x + ',' + y);
    ctx.strokeStyle = '#5b4632'; ctx.lineWidth = Math.max(2, T * 0.08); ctx.lineCap = 'round';
    for (let y = 0; y < GRID_ROWS; y++) for (let x = 0; x < GRID_COLS; x++) {
      if (!isOpen(x, y)) continue;
      const px = ox + x * T, py = oy + y * T;
      const segs = [];
      if (!isOpen(x, y - 1)) segs.push([px, py, px + T, py]);
      if (!isOpen(x, y + 1)) segs.push([px, py + T, px + T, py + T]);
      if (!isOpen(x - 1, y)) segs.push([px, py, px, py + T]);
      if (!isOpen(x + 1, y)) segs.push([px + T, py, px + T, py + T]);
      for (const [a, b, c, d] of segs) {
        ctx.strokeStyle = '#4b3a2a'; ctx.beginPath(); ctx.moveTo(a, b); ctx.lineTo(c, d); ctx.stroke();
        // posts
        ctx.fillStyle = '#7d6145';
        for (let i = 0; i <= 2; i++) { const fx = a + (c - a) * i / 2, fy = b + (d - b) * i / 2; ctx.fillRect(fx - 2, fy - 5, 4, 8); }
      }
    }
  }

  function shade(hex, f) {
    const n = parseInt(hex.slice(1), 16);
    let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    r = clamp(Math.round(r * f), 0, 255); g = clamp(Math.round(g * f), 0, 255); b = clamp(Math.round(b * f), 0, 255);
    return `rgb(${r},${g},${b})`;
  }

  function drawBuilding(b) {
    const d = BLD[b.type], sz = d.size || 1;
    const px = ox + b.x * T, py = oy + b.y * T, w = sz * T;
    const pad = T * 0.1;
    if (b.level === 0 && b.job) { drawScaffold(b, px, py, w); return; }
    const pt = pops[b.id] != null ? time - pops[b.id] : 99;
    const body = () => {
      if (pt < 0.6) {
        const k = 1 + Math.sin(pt / 0.6 * Math.PI) * 0.18 * (1 - pt / 0.6);
        const cx = px + w / 2, cy = py + w;
        ctx.save(); ctx.translate(cx, cy); ctx.scale(k, 1 / k + 0.0); ctx.translate(-cx, -cy);
        drawBuildingBody(b, d, sz, px, py, w); ctx.restore();
      } else drawBuildingBody(b, d, sz, px, py, w);
    };
    // Is there a building on the row behind (above) this one? Then whatever pokes up into it
    // (tower roofs, chimneys, masts) is drawn see-through so the building behind stays visible.
    let behind = false;
    for (let dx = -1; dx <= sz && !behind; dx++) { const o = buildingAt(b.x + dx, b.y - 1); if (o && o !== b) behind = true; }
    if (!behind) return body();
    ctx.save(); ctx.beginPath(); ctx.rect(px - T, py, w + T * 2, w + T); ctx.clip(); body(); ctx.restore();
    ctx.save(); ctx.beginPath(); ctx.rect(px - T, py - T * 2.5, w + T * 2, T * 2.5); ctx.clip(); ctx.globalAlpha = 0.32; body(); ctx.restore();
  }
  // Production ring around the level badge: fills over one collect cycle, empties with a flash when the
  // batch is delivered, then fills again. Stuck full and pulsing red when storage has no room.
  const RING_COL = { food: '130,220,90', wood: '235,160,70', steel: '140,200,255' };
  const ringPrev = {}, ringFlash = {};
  function drawCollectRing(b, bx, by, r) {
    const res = Object.keys(BLD[b.type].prod)[0], col = RING_COL[res] || '230,200,120';
    const f = clamp(b.cyc / COLLECT_CYCLE, 0, 1), rr = r + 3.2;
    const stuck = f >= 1 && (b.buffer[res] || 0) >= 1 && S.res[res] >= storageCap();
    if (ringPrev[b.id] != null && f < ringPrev[b.id] - 0.5) ringFlash[b.id] = time; // just delivered
    ringPrev[b.id] = f;
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(20,16,12,0.75)'; ctx.lineWidth = 3.5; ctx.beginPath(); ctx.arc(bx, by, rr, 0, 7); ctx.stroke();
    if (stuck) {
      const p = 0.55 + Math.sin(time * 6) * 0.45;
      ctx.strokeStyle = `rgba(230,80,60,${p})`; ctx.lineWidth = 2.6; ctx.beginPath(); ctx.arc(bx, by, rr, 0, 7); ctx.stroke();
    } else if (f > 0.01) {
      ctx.strokeStyle = `rgb(${col})`; ctx.lineWidth = 2.6;
      ctx.beginPath(); ctx.arc(bx, by, rr, -Math.PI / 2, -Math.PI / 2 + f * Math.PI * 2); ctx.stroke();
    }
    const ft = ringFlash[b.id] != null ? time - ringFlash[b.id] : 9;
    if (ft < 0.45) { // delivery pop: a bright ring expands and fades
      const k = ft / 0.45;
      ctx.strokeStyle = `rgba(${col},${1 - k})`; ctx.lineWidth = 2.5 * (1 - k) + 0.5;
      ctx.beginPath(); ctx.arc(bx, by, rr + k * 9, 0, 7); ctx.stroke();
    }
    ctx.lineCap = 'butt';
  }
  // Level badges and progress bars go on top of everything so no building can hide them.
  function drawLabels() {
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const b of S.buildings) {
      const sz = BLD[b.type].size || 1, px = ox + b.x * T, py = oy + b.y * T, w = sz * T, pad = T * 0.1;
      if (b.level > 0) {
        const r = clamp(T * 0.15, 5.5, 9), bx = px + r + 2, by = py + w - r - 2;
        if (BLD[b.type].prod && b.cyc != null && !UI.moving) drawCollectRing(b, bx, by, r);
        ctx.fillStyle = 'rgba(29,26,22,0.92)'; ctx.strokeStyle = '#e8c36a'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(bx, by, r, 0, 7); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#f5e6c0'; ctx.font = `bold ${Math.round(r * 1.2)}px sans-serif`; ctx.textBaseline = 'middle'; ctx.fillText(b.level, bx, by + 0.5);
      }
      if (b.job) drawProgress(b, px, py, w);
    }
  }
  function drawBuildingBody(b, d, sz, px, py, w) {
    const pad = T * 0.1;
    const heights = { hq: 0.55, tower: 0.9, wall: 0.25, farm: 0.18, shelter: 0.35, warehouse: 0.4, workshop: 0.4, clinic: 0.38, barracks: 0.36, mill: 0.3, foundry: 0.42 };
    const hgt = T * (heights[b.type] || 0.35) * (1 + Math.min(b.level, 10) * 0.025);
    const x = px + pad, y = py + pad, bw = w - pad * 2, bh = w - pad * 2;
    if (BuildingArt.has(b.type)) BuildingArt.draw(ctx, b, px, py, T, dpr, nightAlpha, time);
    else {
    // shadow
    ctx.fillStyle = 'rgba(0,0,0,0.28)'; ctx.fillRect(x + 4, y + 6, bw, bh);
    if (b.type === 'farm') {
      ctx.fillStyle = '#4c3a24'; ctx.fillRect(x, y, bw, bh);
      for (let i = 0; i < 4; i++) { ctx.fillStyle = i % 2 ? '#6c9a3b' : '#5c8a31'; ctx.fillRect(x + 3, y + 3 + i * (bh - 6) / 4, bw - 6, (bh - 6) / 4 - 2); }
      ctx.fillStyle = 'rgba(200,230,255,0.35)'; ctx.fillRect(x + bw * 0.55, y + 2, bw * 0.42, bh * 0.45);
      ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.strokeRect(x + bw * 0.55, y + 2, bw * 0.42, bh * 0.45);
    } else if (defense.isTower(b.type)) {
      defense.drawTower(ctx, b, px, py);
    } else if (b.type === 'wall') {
      ctx.fillStyle = shade(d.color, 0.7); ctx.fillRect(x, y + bh * 0.35, bw, bh * 0.55);
      ctx.fillStyle = d.color; ctx.fillRect(x, y + bh * 0.2, bw, bh * 0.25);
      ctx.fillStyle = '#9a9a9a';
      for (let i = 0; i < 4; i++) { const sx = x + bw * (0.12 + i * 0.25); ctx.beginPath(); ctx.moveTo(sx - 4, y + bh * 0.2); ctx.lineTo(sx, y + bh * 0.02 - hgt * 0.4); ctx.lineTo(sx + 4, y + bh * 0.2); ctx.fill(); }
      ctx.strokeStyle = 'rgba(0,0,0,0.3)'; ctx.lineWidth = 1;
      for (let i = 1; i < 4; i++) { ctx.beginPath(); ctx.moveTo(x + bw * i / 4, y + bh * 0.35); ctx.lineTo(x + bw * i / 4, y + bh * 0.9); ctx.stroke(); }
    } else {
      // generic block: front face + roof
      ctx.fillStyle = shade(d.color, 0.62); ctx.fillRect(x, y + bh - hgt, bw, hgt);
      ctx.fillStyle = shade(d.color, 1.0); ctx.fillRect(x, y - hgt * 0.15, bw, bh - hgt + hgt * 0.15);
      ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fillRect(x, y - hgt * 0.15, bw, 3);
      // windows / doors on front face
      ctx.fillStyle = cyclePhase() === 'night' ? '#ffd36b' : '#2a2420';
      const wn = sz === 2 ? 4 : 2;
      for (let i = 0; i < wn; i++) ctx.fillRect(x + bw * (i + 0.5) / wn - 3, y + bh - hgt * 0.7, 6, hgt * 0.35);
      if (b.type === 'hq') {
        ctx.fillStyle = '#2b2b2b'; ctx.fillRect(x + bw * 0.75, y - hgt * 0.9, 3, hgt * 0.9);
        ctx.fillStyle = '#c0392b'; ctx.beginPath(); ctx.moveTo(x + bw * 0.75 + 3, y - hgt * 0.9); ctx.lineTo(x + bw * 0.75 + 3 + 14 + Math.sin(time * 4) * 2, y - hgt * 0.75); ctx.lineTo(x + bw * 0.75 + 3, y - hgt * 0.6); ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = 2; ctx.strokeRect(x + bw * 0.15, y + bh * 0.05, bw * 0.7, bh * 0.4);
      }
      if (b.type === 'foundry') { // smokestack + smoke
        ctx.fillStyle = '#3b3f44'; ctx.fillRect(x + bw * 0.7, y - hgt * 0.9, bw * 0.14, hgt);
        if (Math.random() < 0.08) particles.push({ x: x + bw * 0.77, y: y - hgt * 0.9, vx: rand(-5, 8), vy: rand(-25, -15), life: 2, t: 0, color: 'rgba(80,80,80,0.5)', r: 5 });
      }
      if (b.type === 'mill') { ctx.fillStyle = '#6b4424'; for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(x + bw * 0.25 + i * 6, y + bh * 0.25, 4, 0, 7); ctx.fill(); } }
      if (b.type === 'clinic') { ctx.fillStyle = '#d33'; ctx.fillRect(x + bw / 2 - 2, y + bh * 0.05, 4, 12); ctx.fillRect(x + bw / 2 - 6, y + bh * 0.05 + 4, 12, 4); }
    }
    // icon
    const iconSize = Math.floor(T * (sz === 2 ? 0.62 : 0.4));
    ctx.font = `${iconSize}px serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    if (b.type !== 'farm' && b.type !== 'wall' && !defense.isTower(b.type)) ctx.fillText(d.icon, px + w / 2, py + w * 0.4 - (b.type === 'tower' ? hgt * 0.15 : 0));
    }
  }

  function drawScaffold(b, px, py, w) {
    const pad = T * 0.12, x = px + pad, y = py + pad, s = w - pad * 2;
    ctx.fillStyle = 'rgba(80,60,40,0.4)'; ctx.fillRect(x, y, s, s);
    ctx.strokeStyle = '#c9a15a'; ctx.lineWidth = 2;
    ctx.strokeRect(x, y, s, s);
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + s, y + s); ctx.moveTo(x + s, y); ctx.lineTo(x, y + s); ctx.moveTo(x, y + s / 2); ctx.lineTo(x + s, y + s / 2); ctx.stroke();
    ctx.font = `${Math.floor(T * 0.35)}px serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('🔨', px + w / 2 + Math.sin(time * 10) * 2, py + w / 2 - 4);
  }
  function drawProgress(b, px, py, w) {
    const j = b.job, p = clamp(1 - (j.end - now()) / (j.total * 1000), 0, 1);
    const bw = w * 0.8, x = px + w * 0.1, y = py - 4;
    ctx.fillStyle = 'rgba(0,0,0,0.7)'; ctx.fillRect(x, y, bw, 8);
    ctx.fillStyle = '#5fd35f'; ctx.fillRect(x + 1, y + 1, (bw - 2) * p, 6);
    ctx.fillStyle = '#fff'; ctx.font = 'bold 9px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
    ctx.fillText(fmtTime((j.end - now()) / 1000), px + w / 2, y - 1);
  }

  // ---------- Zombies / night ----------
  function updateZombies(dt) {
    for (const d of decals) { d.t += dt; if (d.grow != null) d.grow = Math.min(1, d.grow + dt * 1.5); }
    decals = decals.filter(d => d.t < 45);
    const fighting = cyclePhase() === 'night' && !breach && zombies.some(z => !z.dead && z.delay <= 0);
    defense.update(dt, fighting);
    if (cyclePhase() === 'night' && !S.cycle.nightResolved) {
      // losing nights: reinforcements keep the pressure on until the fence breaks
      if (reinforce) {
        waveT -= dt;
        const alive = zombies.filter(z => !z.dead).length, want = Math.round(Math.min(45, 14 + S.cycle.day) * crowd);
        if (alive < want && waveT <= 0) { spawnZombie(0, pickVariant(S.cycle.day)); waveT = 0.3 / crowd; }
      }
      // troops, heroes and barricades fire from the fence line at zombies attacking it
      const garrison = totalTroops() + S.heroes.length + S.buildings.filter(b => b.type === 'wall' && b.level > 0).length;
      garrisonT -= dt; rallyT = Math.max(0, rallyT - dt);
      if (fighting && garrison > 0 && garrisonT <= 0) {
        garrisonT = clamp(0.9 - garrison * 0.02, 0.18, 0.9) / (rallyT > 0 ? 3 : 1);
        const targets = zombies.filter(z => !z.dead && z.delay <= 0 && z.attacking);
        if (targets.length) {
          const z = targets[randi(0, targets.length - 1)], a = Math.atan2(hc0().y - z.y, hc0().x - z.x);
          defense.garrisonShot(z, z.x + Math.cos(a) * T * 0.8, z.y + Math.sin(a) * T * 0.8 - T * 0.2);
        }
      }
    }
    if (!zombies.length) return;
    const night = cyclePhase() === 'night';
    const hc = tileCenter(getHQ());
    const rub = new Set(S.rubble);
    for (const z of zombies) {
      if (z.delay > 0) { z.delay -= dt; continue; }
      if (z.dead) { z.dead += dt; continue; }
      const V = Sprites.VARIANTS[z.v];
      z.hit = Math.max(0, z.hit - dt);
      z.kx *= Math.pow(0.002, dt);
      const tx = Math.floor((z.x - ox) / T), ty = Math.floor((z.y - oy) / T);
      const inside = tx >= 0 && ty >= 0 && tx < GRID_COLS && ty < GRID_ROWS && !rub.has(tx + ',' + ty);
      if (!inside || breach) {
        const a = Math.atan2(hc.y - z.y, hc.x - z.x);
        const sp = z.speed * (breach ? 3 : 1) * (T / 48) * (z.hit > 0 ? 0.3 : 1) * (z.stun > 0 ? 0.25 : 1); // tesla stun slows
        z.x += Math.cos(a) * sp * dt + Math.sin(time * 3 + z.wob) * 0.15;
        z.y += Math.sin(a) * sp * dt;
        if (Math.abs(Math.cos(a)) > 0.15) z.face = Math.cos(a) > 0 ? 1 : -1;
        z.attacking = false;
        z.phase += dt * V.anim * 1.1 * (breach ? 2 : 1);
      } else { z.attacking = true; z.phase += dt * 1.6; }
      if (breach && Math.hypot(hc.x - z.x, hc.y - z.y) < T) { z.dead = 0.01; z.fallDir = -z.face; }
    }
    if (night && Math.random() < dt * 0.9 && zombies.some(z => !z.dead && z.delay <= 0)) Sound.play('groan');
    if (!night) zombies = zombies.filter(z => !z.dead || z.dead < 3.5).filter(z => z.dead || Math.random() > 0.02);
    zombies = zombies.filter(z => !(z.dead && z.dead > 3.5));
  }
  function drawZombies() {
    const tint = nightAlpha > 0.25, u = zu();
    // blood pools on the ground
    for (const d of decals) {
      const a = clamp(1 - (d.t - 30) / 15, 0, 1) * (tint ? 0.75 : 0.9), r = d.r * (d.grow != null ? 0.3 + d.grow * 0.7 : 1);
      const g = ctx.createRadialGradient(d.x, d.y, 0, d.x, d.y, r);
      g.addColorStop(0, `rgba(${d.color},${a})`); g.addColorStop(0.7, `rgba(${d.color},${a * 0.8})`); g.addColorStop(1, `rgba(${d.color},0)`);
      ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(d.x, d.y, r, r * 0.5, 0, 0, 7); ctx.fill();
    }
    for (const tr of tracers) { tr.t += 0.016; ctx.strokeStyle = `rgba(255,230,120,${1 - tr.t * 6})`; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(tr.x1, tr.y1); ctx.lineTo(tr.x2, tr.y2); ctx.stroke(); }
    tracers = tracers.filter(t => t.t < 0.16);
    const list = zombies.filter(z => z.delay <= 0).sort((a, b) => a.y - b.y);
    for (const z of list) {
      const V = Sprites.VARIANTS[z.v], s = V.scale;
      const x = z.x + z.kx;
      // contact shadow
      ctx.fillStyle = 'rgba(0,0,0,0.38)';
      ctx.beginPath(); ctx.ellipse(x + (z.dead ? z.fallDir * 10 * u * s : 0), z.y, (z.dead ? 16 : 9) * u * s, 3 * u * s, 0, 0, 7); ctx.fill();
      if (z.dead) {
        const fall = clamp(z.dead / 0.45, 0, 1), ease = fall * fall;
        ctx.globalAlpha = clamp(3.5 - z.dead, 0, 1);
        Sprites.draw(ctx, z.v, z.pal, 'walk', 0.25, x, z.y, u, z.face, tint, dpr, z.fallDir * ease * Math.PI / 2);
        ctx.globalAlpha = 1;
        continue;
      }
      Sprites.draw(ctx, z.v, z.pal, z.attacking ? 'attack' : 'walk', z.phase, x, z.y, u, z.face, tint, dpr);
      if (z.hit > 0) { // white hit-flash ring
        ctx.globalAlpha = z.hit / 0.18 * 0.6; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(x, z.y - 40 * u * s, 6 * u * s + (0.18 - z.hit) * 30, 0, 7); ctx.stroke(); ctx.globalAlpha = 1;
      }
      if ((z.maxHp || V.hp) > 1.5 && z.hp < (z.maxHp || V.hp)) { // health bar on tough ones
        const bw = 22 * u * s, by = z.y - 96 * u * s;
        ctx.fillStyle = 'rgba(0,0,0,0.7)'; ctx.fillRect(x - bw / 2, by, bw, 3);
        ctx.fillStyle = '#e0523f'; ctx.fillRect(x - bw / 2, by, bw * Math.max(0, z.hp) / (z.maxHp || V.hp), 3);
      }
    }
  }
  function nightTarget() {
    const t = S.cycle.t;
    if (t < 6) return 0.6 * (1 - t / 6);
    if (t < DAY_LENGTH - 12) return 0;
    if (t < DAY_LENGTH) return 0.6 * (t - (DAY_LENGTH - 12)) / 12;
    if (t > CYCLE_LENGTH - 4) return 0.6;
    return 0.6;
  }
  function drawNight(dt) {
    nightAlpha += (nightTarget() - nightAlpha) * Math.min(1, dt * 3);
    if (nightAlpha < 0.01) return;
    const d = darkCtx;
    d.setTransform(1, 0, 0, 1, 0, 0);
    d.clearRect(0, 0, darkCv.width, darkCv.height);
    d.globalCompositeOperation = 'source-over';
    const ntype = (S.cycle.plan && S.cycle.plan.day === S.cycle.day && S.cycle.plan.type) || 'normal';
    d.fillStyle = ntype === 'bloodmoon' ? `rgba(40,6,8,${nightAlpha})` : ntype === 'fog' ? `rgba(30,34,40,${nightAlpha})` : `rgba(8,12,35,${nightAlpha})`;
    d.fillRect(0, 0, darkCv.width, darkCv.height);
    d.setTransform(dpr, 0, 0, dpr, 0, 0);
    d.globalCompositeOperation = 'destination-out';
    for (const b of S.buildings) {
      if (b.level <= 0) continue;
      const r = TOWER_STATS[b.type] ? T * 2.2 : b.type === 'hq' ? T * 2.4 : T * 0.9;
      const c = tileCenter(b);
      const g = d.createRadialGradient(c.x, c.y, 0, c.x, c.y, r);
      g.addColorStop(0, 'rgba(0,0,0,0.85)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      d.fillStyle = g; d.beginPath(); d.arc(c.x, c.y, r, 0, 7); d.fill();
    }
    d.globalCompositeOperation = 'source-over';
    ctx.drawImage(darkCv, 0, 0, W, H);
    // warm glow
    ctx.globalCompositeOperation = 'lighter';
    for (const b of S.buildings) {
      if (!TOWER_STATS[b.type] && b.type !== 'hq' || b.level <= 0) continue;
      const c = tileCenter(b), r = T * 1.5;
      const g = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, r);
      g.addColorStop(0, `rgba(255,170,60,${0.18 * nightAlpha})`); g.addColorStop(1, 'rgba(255,170,60,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(c.x, c.y, r, 0, 7); ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  function drawParticles(dt) {
    for (const p of particles) {
      p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += (p.r ? -2 : 220) * dt;
      ctx.globalAlpha = clamp(1 - p.t / p.life, 0, 1);
      ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(p.x, p.y, (p.r || 2.5) * (p.r ? 1 + p.t : 1), 0, 7); ctx.fill();
    }
    ctx.globalAlpha = 1;
    particles = particles.filter(p => p.t < p.life);
  }
  function drawFloaters(dt) {
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = 'bold 15px sans-serif';
    for (const f of floaters) {
      f.t += dt;
      ctx.globalAlpha = clamp(1.4 - f.t, 0, 1);
      ctx.lineWidth = 3; ctx.strokeStyle = '#000'; ctx.strokeText(f.text, f.x, f.y - f.t * 40);
      ctx.fillStyle = f.color || '#ffe27a'; ctx.fillText(f.text, f.x, f.y - f.t * 40);
    }
    ctx.globalAlpha = 1;
    floaters = floaters.filter(f => f.t < 1.4);
  }

  // ===== WORLD =====
  function buildWorldCache() {
    worldCache = document.createElement('canvas');
    worldCache.width = WORLD_W; worldCache.height = WORLD_H;
    const g = worldCache.getContext('2d'), rnd = seeded(1337);
    g.fillStyle = '#2b2a22'; g.fillRect(0, 0, WORLD_W, WORLD_H);
    for (let i = 0; i < 2500; i++) {
      g.fillStyle = `rgba(${rnd() < 0.5 ? '15,15,10' : '70,68,50'},${rnd() * 0.2})`;
      g.beginPath(); g.arc(rnd() * WORLD_W, rnd() * WORLD_H, rnd() * 40 + 4, 0, 7); g.fill();
    }
    // river
    g.strokeStyle = '#233340'; g.lineWidth = 46; g.lineCap = 'round';
    g.beginPath(); g.moveTo(0, 300);
    for (let x = 0; x <= WORLD_W; x += 120) g.lineTo(x, 300 + Math.sin(x / 260) * 120 + x * 0.12);
    g.stroke();
    g.strokeStyle = '#2e4352'; g.lineWidth = 30; g.stroke();
    // roads
    g.lineCap = 'butt';
    const roads = [];
    for (let i = 0; i < 9; i++) roads.push([rnd() * WORLD_W, rnd() * WORLD_H, rnd() * WORLD_W, rnd() * WORLD_H]);
    roads.push([0, WORLD_H / 2, WORLD_W, WORLD_H / 2], [WORLD_W / 2, 0, WORLD_W / 2, WORLD_H]);
    for (const [a, b, c, d] of roads) {
      g.strokeStyle = '#1c1b18'; g.lineWidth = 22; g.beginPath(); g.moveTo(a, b); g.lineTo(c, d); g.stroke();
      g.strokeStyle = 'rgba(190,170,80,0.25)'; g.lineWidth = 2; g.setLineDash([16, 18]); g.beginPath(); g.moveTo(a, b); g.lineTo(c, d); g.stroke(); g.setLineDash([]);
    }
    // ruined city blocks
    for (let i = 0; i < 260; i++) {
      const x = rnd() * WORLD_W, y = rnd() * WORLD_H, w = 20 + rnd() * 50, h = 20 + rnd() * 50;
      if (Math.hypot(x - BASE_POS.x, y - BASE_POS.y) < 140) continue;
      g.fillStyle = `rgba(${55 + rnd() * 20},${52 + rnd() * 15},${45},0.9)`; g.fillRect(x, y, w, h);
      g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(x + w, y + 4, 5, h); g.fillRect(x + 4, y + h, w, 5);
      if (rnd() < 0.4) { g.fillStyle = 'rgba(20,18,15,0.8)'; g.beginPath(); g.arc(x + rnd() * w, y + rnd() * h, 6 + rnd() * 8, 0, 7); g.fill(); }
    }
    // dead forests
    for (let i = 0; i < 40; i++) {
      const cx = rnd() * WORLD_W, cy = rnd() * WORLD_H;
      for (let j = 0; j < 14; j++) { g.fillStyle = `rgba(40,50,30,${0.5 + rnd() * 0.4})`; g.beginPath(); g.arc(cx + rnd() * 90 - 45, cy + rnd() * 90 - 45, 6 + rnd() * 9, 0, 7); g.fill(); }
    }
    // vignette grid
    g.strokeStyle = 'rgba(255,255,255,0.03)'; g.lineWidth = 1;
    for (let x = 0; x < WORLD_W; x += 100) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, WORLD_H); g.stroke(); }
    for (let y = 0; y < WORLD_H; y += 100) { g.beginPath(); g.moveTo(0, y); g.lineTo(WORLD_W, y); g.stroke(); }
  }

  function w2s(x, y) { return { x: (x - cam.x) * cam.zoom + W / 2, y: (y - cam.y) * cam.zoom + H / 2 }; }

  function drawWorld(dt) {
    ctx.fillStyle = '#111'; ctx.fillRect(0, 0, W, H);
    ctx.save();
    ctx.translate(W / 2, H / 2); ctx.scale(cam.zoom, cam.zoom); ctx.translate(-cam.x, -cam.y);
    ctx.drawImage(worldCache, 0, 0);
    // territory ring
    ctx.strokeStyle = 'rgba(120,200,255,0.25)'; ctx.lineWidth = 3; ctx.setLineDash([10, 8]);
    ctx.beginPath(); ctx.arc(BASE_POS.x, BASE_POS.y, 120, 0, 7); ctx.stroke(); ctx.setLineDash([]);
    // march line
    for (const m of S.world.marches) {
      ctx.strokeStyle = m.phase === 'out' ? 'rgba(120,220,120,0.8)' : 'rgba(240,220,120,0.8)';
      ctx.lineWidth = 3; ctx.setLineDash([8, 8]); ctx.lineDashOffset = -time * 30;
      ctx.beginPath(); ctx.moveTo(BASE_POS.x, BASE_POS.y); ctx.lineTo(m.target.x, m.target.y); ctx.stroke(); ctx.setLineDash([]);
    }
    // nodes
    const myP = armyPower(defaultTeam(), homeTroops());
    for (const n of S.world.nodes) {
      const ch = winChance(myP, nodePower(n));
      const ring = ch > 0.75 ? '#5fd35f' : ch > 0.4 ? '#e8c341' : '#e0523f';
      const r = n.kind === 'boss' ? 30 : 22;
      if (focus && focus.id === n.id && time < focus.until) { // objective target: pulsing beacon
        const p = (time * 1.4) % 1;
        ctx.strokeStyle = `rgba(255,226,138,${1 - p})`; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(n.x, n.y, r + 8 + p * 40, 0, 7); ctx.stroke();
        ctx.fillStyle = '#ffe28a'; const ay = n.y - r - 26 - Math.abs(Math.sin(time * 5)) * 8;
        ctx.beginPath(); ctx.moveTo(n.x, ay + 16); ctx.lineTo(n.x - 10, ay); ctx.lineTo(n.x + 10, ay); ctx.closePath(); ctx.fill();
      }
      ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.beginPath(); ctx.ellipse(n.x, n.y + r * 0.8, r, r * 0.35, 0, 0, 7); ctx.fill();
      ctx.fillStyle = n.kind === 'cache' ? '#3d4a30' : n.kind === 'boss' ? '#4a1f1f' : '#2f3a26';
      ctx.strokeStyle = ring; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(n.x, n.y, r, 0, 7); ctx.fill(); ctx.stroke();
      if (n.kind === 'boss') { ctx.strokeStyle = `rgba(255,60,60,${0.4 + Math.sin(time * 4) * 0.3})`; ctx.beginPath(); ctx.arc(n.x, n.y, r + 7, 0, 7); ctx.stroke(); }
      ctx.font = `${r}px serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const zq = Math.max(1, Math.ceil(cam.zoom * 2) / 2) * dpr; // crisp sprites at the current zoom
      if (n.kind === 'cache') ctx.fillText(RES_ICON[n.res], n.x, n.y + 1);
      else {
        // festering mound with a blood pool
        const mg = ctx.createRadialGradient(n.x - r * 0.2, n.y + r * 0.2, 2, n.x, n.y + r * 0.35, r * 0.85);
        mg.addColorStop(0, n.kind === 'boss' ? '#5a2422' : '#3e4a2c'); mg.addColorStop(1, 'rgba(10,8,6,0.9)');
        ctx.fillStyle = mg; ctx.beginPath(); ctx.ellipse(n.x, n.y + r * 0.4, r * 0.85, r * 0.4, 0, 0, 7); ctx.fill();
        ctx.fillStyle = 'rgba(90,6,6,0.6)'; ctx.beginPath(); ctx.ellipse(n.x + r * 0.2, n.y + r * 0.5, r * 0.35, r * 0.12, 0, 0, 7); ctx.fill();
        if (n.kind === 'boss') {
          Sprites.draw(ctx, 'boss', 0, 'attack', time * 0.35 + n.id * 0.17, n.x, n.y + r * 0.55, 0.46, n.x < BASE_POS.x ? 1 : -1, false, zq);
        } else {
          const crew = [[-0.42, 0.42, 1], [0.42, 0.5, -1], [0, 0.62, n.x < BASE_POS.x ? 1 : -1]];
          const vars = ['walker', n.level >= 4 ? 'brute' : 'runner', n.level >= 2 ? 'bloater' : 'walker'];
          crew.forEach(([dx, dy, f], i) => Sprites.draw(ctx, vars[(i + n.id) % 3], n.id + i, 'attack', time * 0.3 + i * 0.37 + n.id * 0.11, n.x + dx * r, n.y + dy * r, 0.42, f, false, zq));
        }
      }
      ctx.fillStyle = '#111'; ctx.strokeStyle = ring; ctx.lineWidth = 1.5;
      const lw = 34; ctx.beginPath(); ctx.roundRect(n.x - lw / 2, n.y + r - 2, lw, 15, 7); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.font = 'bold 11px sans-serif'; ctx.fillText('Lv' + n.level, n.x, n.y + r + 6);
    }
    // base
    ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.beginPath(); ctx.ellipse(BASE_POS.x, BASE_POS.y + 30, 44, 12, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#5b4a35'; ctx.strokeStyle = '#7ec8ff'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(BASE_POS.x, BASE_POS.y, 38, 0, 7); ctx.fill(); ctx.stroke();
    ctx.font = '40px serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('🏰', BASE_POS.x, BASE_POS.y);
    ctx.fillStyle = '#7ec8ff'; ctx.font = 'bold 13px sans-serif'; ctx.fillText(`Your Outpost · HQ ${hq()}`, BASE_POS.x, BASE_POS.y + 54);
    // expedition cars
    for (const m of S.world.marches) {
      const p = clamp((now() - m.start) / (m.dur * 1000), 0, 1);
      const f = m.phase === 'out' ? p : 1 - p;
      const sx = BASE_POS.x + (m.target.x - BASE_POS.x) * f, sy = BASE_POS.y + (m.target.y - BASE_POS.y) * f;
      ctx.fillStyle = '#1b3a1b'; ctx.strokeStyle = '#9cf09c'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(sx, sy, 15, 0, 7); ctx.fill(); ctx.stroke();
      ctx.font = '16px serif'; ctx.fillText('🚙', sx, sy + 1);
      ctx.fillStyle = '#fff'; ctx.font = 'bold 11px sans-serif'; ctx.fillText(fmtTime((m.end - now()) / 1000), sx, sy - 24);
    }
    ctx.restore();
    // edge fog
    const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.55)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  }

  return { aliveCount: () => zombies.filter(z => !z.dead && z.delay <= 0).length, attackingCount: () => zombies.filter(z => !z.dead && z.delay <= 0 && z.attacking).length, init, frame, resize, setMode, getMode, floatText, burst, dust, nightStart, nightEnd, flareStrike, airStrike, repairFx, rally, turnTide, rallyActive, crowd: () => crowd, liveZombies: () => zombies.filter(z => !z.dead && z.delay <= 0), centerWorld, focusNode, clearFocus, tileSize: () => T };
})();
