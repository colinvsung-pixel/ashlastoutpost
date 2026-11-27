// ============================================================
//  Ashfall: Last Outpost — defensive towers
//  Per-tower targeting, rotating turrets, projectiles and weapon
//  effects (machine gun, sniper, flamethrower, mortar, tesla coil).
//  createDefense(env) is called by the renderer, which passes
//  accessors for its internal state.
// ============================================================

function createDefense(env) {
  const TAU = Math.PI * 2;
  const st = {};                 // per-building turret state
  let shots = [], fx = [], flames = [], smoke = [];

  const isTower = type => !!TOWER_STATS[type];
  const alive = z => z && !z.dead && z.delay <= 0;
  function tileXY(b) { const T = env.T(); return { px: env.ox() + b.x * T, py: env.oy() + b.y * T }; }
  function center(b) { const T = env.T(), p = tileXY(b); return { x: p.px + T / 2, y: p.py + T / 2 }; }
  const PIVOT = { tower: [0.5, 0.1], sniper: [0.5, -0.02], flamer: [0.5, 0.36], mortar: [0.5, 0.5], tesla: [0.5, -0.32] };
  const BARREL = { tower: 0.36, sniper: 0.56, flamer: 0.3, mortar: 0.24, tesla: 0 };
  function pivot(b) { const T = env.T(), p = tileXY(b), o = PIVOT[b.type]; return { x: p.px + o[0] * T, y: p.py + o[1] * T }; }
  function state(b) { return st[b.id] || (st[b.id] = { aim: (b.id * 1.7) % TAU, cd: Math.random(), burst: 0, burstT: 0, aimT: 0, target: null, flame: false, recoil: 0, dmgT: 0 }); }
  function muzzle(b, s, pv) {
    const p = pv || pivot(b), T = env.T(), len = BARREL[b.type] * T - s.recoil * T * 0.05;
    const lift = b.type === 'mortar' ? -T * 0.1 : 0; // mortar tube points up and out
    return { x: p.x + Math.cos(s.aim) * len, y: p.y + Math.sin(s.aim) * len * 0.8 + lift };
  }
  function aimPoint(z) { return { x: z.x + (z.kx || 0), y: z.y - env.T() * 0.42 * Sprites.VARIANTS[z.v].scale }; }
  function angDiff(a, b) { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; }
  function turn(a, want, max) { const d = angDiff(a, want); return a + Math.max(-max, Math.min(max, d)); }

  // ---------- targeting ----------
  function pick(kind, cands, c) {
    if (!cands.length) return null;
    const T = env.T();
    let best = null, score = -Infinity;
    for (const z of cands) {
      const d = Math.hypot(z.x - c.x, z.y - c.y);
      let sc;
      if (kind === 'sniper') sc = z.hp * 100 - d;                     // biggest threat first
      else if (kind === 'mortar') sc = cands.filter(o => Math.hypot(o.x - z.x, o.y - z.y) < T).length * 100 - d * 0.1; // densest cluster
      else sc = -d - (z.attacking ? 0 : T);                            // nearest, prefer ones at the fence
      if (sc > score) { score = sc; best = z; }
    }
    return best;
  }

  // ---------- update ----------
  function update(dt, active) {
    const T = env.T(), time = env.time();
    const zs = env.zombies().filter(alive);
    for (const b of S.buildings) {
      if (!isTower(b.type) || b.level <= 0) continue;
      const s = state(b), stats = towerStats(b.type, b.level), c = center(b), pv = pivot(b);
      s.recoil = Math.max(0, s.recoil - dt * 5);
      s.cd -= dt;
      if (!active) { // idle scanning
        s.target = null; s.flame = false; s.aimT = 0; s.burst = 0;
        s.aim = turn(s.aim, b.id * 1.7 + Math.sin(time * 0.35 + b.id) * 1.3, dt * 0.8);
        continue;
      }
      const R = stats.range * T * (env.rangeMult ? env.rangeMult() : 1), Rmin = (stats.min || 0) * T; // fog cuts range
      const inRange = z => { const d = Math.hypot(z.x - c.x, z.y - c.y); return d <= R && d >= Rmin; };
      if (stats.kind === 'tesla') { // no turret: discharges at the nearest zombie in range and chains on
        s.charge = Math.min(1, (s.charge || 0) + dt / stats.cd);
        if (s.cd <= 0) { const first = pick('tesla', zs.filter(inRange), c); if (first) { fireTesla(b, s, first, stats, zs); s.cd = stats.cd; s.charge = 0; } }
        continue;
      }
      let t = s.target;
      if (!alive(t) || !inRange(t)) { t = s.target = pick(stats.kind, zs.filter(inRange), c); s.aimT = 0; }
      if (!t) { s.flame = false; s.aim = turn(s.aim, s.aim + Math.sin(time * 0.6 + b.id), dt * 0.6); continue; }
      const ap = aimPoint(t);
      const want = Math.atan2(ap.y - pv.y, ap.x - pv.x);
      s.aim = turn(s.aim, want, stats.turn * dt);
      const aligned = Math.abs(angDiff(s.aim, want)) < 0.12;
      if (stats.kind === 'mg') {
        if (s.burst > 0) { s.burstT -= dt; if (s.burstT <= 0) { fireBullet(b, s, t, stats); s.burst--; s.burstT = 0.085; } }
        else if (aligned && s.cd <= 0) { s.burst = stats.burst; s.cd = stats.cd; s.burstT = 0; }
      } else if (stats.kind === 'sniper') {
        if (aligned && s.cd <= 0) { s.aimT += dt; if (s.aimT >= stats.aim) { fireSniper(b, s, t, stats); s.cd = stats.cd; s.aimT = 0; } }
        else s.aimT = Math.max(0, s.aimT - dt);
      } else if (stats.kind === 'flame') {
        s.flame = aligned;
        if (s.flame) {
          emitFlame(b, s, dt, R);
          s.dmgT -= dt;
          if (s.dmgT <= 0) {
            s.dmgT = 0.2;
            for (const z of zs) {
              const zp = aimPoint(z), d = Math.hypot(zp.x - pv.x, zp.y - pv.y);
              if (d <= R && Math.abs(angDiff(s.aim, Math.atan2(zp.y - pv.y, zp.x - pv.x))) < 0.34) { env.damage(z, stats.dmg * 0.2, pv.x, pv.y, true); z.burn = 2.5; }
            }
          }
          Sound.play('flame');
        }
      } else if (stats.kind === 'mortar') {
        if (aligned && s.cd <= 0) { fireMortar(b, s, t, stats); s.cd = stats.cd; }
      }
    }
    // stunned zombies recover; burning zombies keep taking damage
    for (const z of zs) if (z.stun > 0) z.stun -= dt;
    for (const z of zs) {
      if (!(z.burn > 0)) continue;
      z.burn -= dt; z.burnT = (z.burnT || 0) - dt;
      if (z.burnT <= 0) { z.burnT = 0.5; env.damage(z, 0.45, z.x, z.y, true); }
      if (Math.random() < dt * 22) { const p = aimPoint(z); flames.push({ x: p.x + (Math.random() - 0.5) * T * 0.2, y: p.y + (Math.random() - 0.2) * T * 0.3, vx: (Math.random() - 0.5) * 10, vy: -T * 0.9, t: 0, life: 0.45, r0: T * 0.05, r1: T * 0.12 }); }
    }
    // projectiles
    for (const p of shots) {
      p.t += dt;
      if (p.k === 'bullet') {
        p.x += p.vx * dt; p.y += p.vy * dt;
        if (p.t >= p.life) {
          p.done = true;
          if (p.hit && alive(p.target)) env.damage(p.target, p.dmg, p.sx, p.sy);
          else { // miss: dirt kicked up + spark
            for (let i = 0; i < 4; i++) env.particles().push({ x: p.tx, y: p.ty + T * 0.35, vx: (Math.random() - 0.5) * 60, vy: -Math.random() * 70, life: 0.35, t: 0, color: 'rgba(120,100,80,0.8)' });
            fx.push({ k: 'spark', x: p.tx, y: p.ty + T * 0.35, t: 0, life: 0.08 });
          }
        }
      } else if (p.k === 'shell' && p.t >= p.life) { p.done = true; explode(p.tx, p.ty, p.dmg, p.splash); }
    }
    shots = shots.filter(p => !p.done);
    // particles
    for (const f of flames) { f.t += dt; const k = Math.pow(0.12, dt); f.vx *= k; f.vy = f.vy * k - T * 0.6 * dt; f.x += f.vx * dt; f.y += f.vy * dt; }
    flames = flames.filter(f => f.t < f.life);
    if (flames.length > 900) flames.splice(0, flames.length - 900);
    for (const m of smoke) { m.t += dt; m.x += m.vx * dt; m.y += m.vy * dt; m.vx *= Math.pow(0.4, dt); }
    smoke = smoke.filter(m => m.t < m.life);
    for (const e of fx) e.t += dt;
    fx = fx.filter(e => e.t < e.life);
  }

  // ---------- weapons ----------
  function muzzleFlash(x, y, a, size, life = 0.06) { fx.push({ k: 'flash', x, y, a, size, t: 0, life }); }
  function puffSmoke(x, y, n, size, dark = 0.35) {
    for (let i = 0; i < n; i++) smoke.push({ x, y, vx: (Math.random() - 0.5) * 30, vy: -10 - Math.random() * 20, t: 0, life: 0.8 + Math.random() * 0.8, r: size * (0.6 + Math.random() * 0.6), a: dark });
  }
  function fireBullet(b, s, t, stats) {
    const T = env.T(), m = muzzle(b, s), ap = aimPoint(t);
    const tx = ap.x + (Math.random() - 0.5) * T * 0.25, ty = ap.y + (Math.random() - 0.5) * T * 0.25;
    const d = Math.hypot(tx - m.x, ty - m.y), sp = T * 26;
    shots.push({ k: 'bullet', x: m.x, y: m.y, sx: m.x, sy: m.y, tx, ty, vx: (tx - m.x) / d * sp, vy: (ty - m.y) / d * sp, life: d / sp, t: 0, target: t, dmg: stats.dmg, hit: Math.random() < 0.8 });
    muzzleFlash(m.x, m.y, s.aim, T * 0.2);
    const pv = pivot(b), perp = s.aim + Math.PI / 2;
    env.particles().push({ x: pv.x, y: pv.y, vx: Math.cos(perp) * 50 + (Math.random() - 0.5) * 20, vy: -60 - Math.random() * 30, life: 0.4, t: 0, color: '#e0b850' }); // brass casing
    s.recoil = 1;
    Sound.play('mg');
  }
  function fireSniper(b, s, t, stats) {
    const T = env.T(), m = muzzle(b, s), ap = aimPoint(t);
    fx.push({ k: 'beam', x1: m.x, y1: m.y, x2: ap.x, y2: ap.y, t: 0, life: 0.14 });
    muzzleFlash(m.x, m.y, s.aim, T * 0.38, 0.09);
    puffSmoke(m.x, m.y, 3, T * 0.08, 0.3);
    env.damage(t, stats.dmg, m.x, m.y);
    s.recoil = 1.6;
    Sound.play('sniper');
  }
  function emitFlame(b, s, dt, R) {
    const T = env.T(), m = muzzle(b, s), n = Math.ceil(dt * 110);
    for (let i = 0; i < n; i++) {
      const a = s.aim + (Math.random() - 0.5) * 0.42, sp = R / 0.32 * (0.75 + Math.random() * 0.35);
      flames.push({ x: m.x, y: m.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, t: 0, life: 0.38 + Math.random() * 0.14, r0: T * 0.04, r1: T * 0.26 });
    }
    if (Math.random() < dt * 8) puffSmoke(m.x + Math.cos(s.aim) * R * 0.8, m.y + Math.sin(s.aim) * R * 0.8, 1, T * 0.18, 0.25);
  }
  function fireMortar(b, s, t, stats) {
    const T = env.T(), m = muzzle(b, s);
    const tx = t.x + (Math.random() - 0.5) * T * 0.4, ty = t.y + (Math.random() - 0.5) * T * 0.3;
    const d = Math.hypot(tx - m.x, ty - m.y);
    shots.push({ k: 'shell', sx: m.x, sy: m.y, tx, ty, t: 0, life: 0.9 + d / (T * 5), dmg: stats.dmg, splash: stats.splash * T, arc: d * 0.45 + T * 1.6 });
    muzzleFlash(m.x, m.y, -Math.PI / 2, T * 0.3, 0.1);
    puffSmoke(m.x, m.y, 6, T * 0.12, 0.4);
    s.recoil = 1.5;
    Sound.play('mortar');
  }
  // Jagged lightning path between two points (midpoint displacement)
  function boltPath(x1, y1, x2, y2, rough) {
    let pts = [[x1, y1], [x2, y2]];
    for (let k = 0; k < 4; k++) {
      const out = [pts[0]];
      for (let i = 1; i < pts.length; i++) {
        const [ax, ay] = pts[i - 1], [bx, by] = pts[i], d = Math.hypot(bx - ax, by - ay);
        const nx = -(by - ay) / (d || 1), ny = (bx - ax) / (d || 1), off = (Math.random() - 0.5) * d * rough;
        out.push([(ax + bx) / 2 + nx * off, (ay + by) / 2 + ny * off], pts[i]);
      }
      pts = out;
    }
    return pts;
  }
  function fireTesla(b, s, first, stats, zs) {
    const T = env.T(), top = pivot(b), hits = [first], links = stats.chain + Math.floor((b.level - 1) / 3), hop = T * 1.6;
    // chain to the nearest not-yet-hit zombie each time
    while (hits.length < links) {
      const last = hits[hits.length - 1];
      let best = null, bd = hop;
      for (const z of zs) { if (hits.includes(z)) continue; const d = Math.hypot(z.x - last.x, z.y - last.y); if (d < bd) { bd = d; best = z; } }
      if (!best) break;
      hits.push(best);
    }
    let from = { x: top.x, y: top.y };
    hits.forEach((z, i) => {
      const ap = aimPoint(z);
      fx.push({ k: 'bolt', pts: boltPath(from.x, from.y, ap.x, ap.y, 0.35), t: 0, life: 0.22 });
      fx.push({ k: 'zap', x: ap.x, y: ap.y, t: 0, life: 0.3 });
      for (let k = 0; k < 6; k++) env.particles().push({ x: ap.x, y: ap.y, vx: (Math.random() - 0.5) * 140, vy: (Math.random() - 0.5) * 140 - 30, life: 0.25 + Math.random() * 0.2, t: 0, color: k % 2 ? '#bfe6ff' : '#ffffff' });
      env.damage(z, stats.dmg * Math.pow(0.85, i), from.x, from.y, true); // each jump a little weaker
      z.stun = Math.max(z.stun || 0, stats.stun);
      from = ap;
    });
    fx.push({ k: 'zap', x: top.x, y: top.y, t: 0, life: 0.25, big: true });
    Sound.play('zap');
  }
  function explode(x, y, dmg, splash) {
    const T = env.T();
    fx.push({ k: 'boom', x, y, r: splash, t: 0, life: 0.7 });
    for (const z of env.zombies().filter(alive)) {
      const d = Math.hypot(z.x - x, z.y - y);
      if (d < splash) { env.damage(z, dmg * (1 - d / splash * 0.5), x, y); z.kx = (z.kx || 0) + Math.sign(z.x - x || 1) * T * 0.35; }
    }
    for (let i = 0; i < 26; i++) { const a = Math.random() * TAU, sp = splash * (1.5 + Math.random() * 2.5); flames.push({ x, y: y - T * 0.1, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.6 - T * 0.8, t: 0, life: 0.3 + Math.random() * 0.25, r0: T * 0.1, r1: T * 0.3 }); }
    for (let i = 0; i < 14; i++) env.particles().push({ x, y, vx: (Math.random() - 0.5) * 200, vy: -80 - Math.random() * 160, life: 0.6 + Math.random() * 0.4, t: 0, color: ['#5a4a38', '#3a3028', '#7a6a50'][i % 3] });
    puffSmoke(x, y - T * 0.2, 10, T * 0.3, 0.45);
    env.decals().push({ x, y, r: splash * 0.75, t: 0, color: '22,17,12' });
    env.shake(0.22);
    Sound.play('boom');
  }

  // ---------- drawing: effects ----------
  function drawUnder(ctx) { // searchlights (additive, after darkness)
    const night = env.night(); if (night < 0.15) return;
    const T = env.T();
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (const b of S.buildings) {
      if (b.type !== 'tower' || b.level <= 0) continue;
      const s = state(b), p = pivot(b), L = towerStats('tower', b.level).range * T;
      const a = s.aim, w = 0.2;
      const g = ctx.createLinearGradient(p.x, p.y, p.x + Math.cos(a) * L, p.y + Math.sin(a) * L);
      g.addColorStop(0, `rgba(255,245,210,${0.22 * night})`); g.addColorStop(1, 'rgba(255,245,210,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x + Math.cos(a - w) * L, p.y + Math.sin(a - w) * L); ctx.lineTo(p.x + Math.cos(a + w) * L, p.y + Math.sin(a + w) * L); ctx.closePath(); ctx.fill();
      const ex = p.x + Math.cos(a) * L * 0.8, ey = p.y + Math.sin(a) * L * 0.8, rg = ctx.createRadialGradient(ex, ey, 0, ex, ey, T * 0.7);
      rg.addColorStop(0, `rgba(255,245,210,${0.18 * night})`); rg.addColorStop(1, 'rgba(255,245,210,0)');
      ctx.fillStyle = rg; ctx.beginPath(); ctx.ellipse(ex, ey, T * 0.7, T * 0.45, 0, 0, TAU); ctx.fill();
    }
    ctx.restore();
  }

  function drawOver(ctx) {
    const T = env.T(), night = env.night();
    // smoke (normal blend)
    for (const m of smoke) {
      const a = m.t / m.life, r = m.r * (1 + a * 1.8);
      ctx.fillStyle = `rgba(55,50,46,${m.a * (1 - a)})`; ctx.beginPath(); ctx.arc(m.x, m.y, r, 0, TAU); ctx.fill();
    }
    // mortar shells in flight
    for (const p of shots) {
      if (p.k !== 'shell') continue;
      const f = p.t / p.life, gx = p.sx + (p.tx - p.sx) * f, gy = p.sy + (p.ty - p.sy) * f, h = Math.sin(Math.PI * f) * p.arc;
      ctx.fillStyle = `rgba(0,0,0,${0.25 + 0.25 * f})`; ctx.beginPath(); ctx.ellipse(gx, gy, T * 0.06 * (1.5 - Math.sin(Math.PI * f) * 0.6), T * 0.03, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#2a2a26'; ctx.beginPath(); ctx.arc(gx, gy - h, T * 0.055, 0, TAU); ctx.fill();
      // incoming whistle marker
      if (f > 0.6) { ctx.strokeStyle = `rgba(255,80,60,${(f - 0.6) * 1.5})`; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.ellipse(p.tx, p.ty, p.splash * (1.3 - f), p.splash * 0.5 * (1.3 - f), 0, 0, TAU); ctx.stroke(); }
    }
    // sniper laser sights
    for (const b of S.buildings) {
      if (b.type !== 'sniper' || b.level <= 0) continue;
      const s = state(b);
      if (!s.target || !alive(s.target) || s.aimT <= 0) continue;
      const m = muzzle(b, s), ap = aimPoint(s.target), k = Math.min(1, s.aimT / TOWER_STATS.sniper.aim);
      ctx.strokeStyle = `rgba(255,30,30,${0.25 + 0.55 * k})`; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(m.x, m.y); ctx.lineTo(ap.x, ap.y); ctx.stroke();
      ctx.save(); ctx.shadowColor = '#ff2020'; ctx.shadowBlur = 8;
      ctx.fillStyle = '#ff4040'; ctx.beginPath(); ctx.arc(ap.x, ap.y, 1.6 + k, 0, TAU); ctx.fill(); ctx.restore();
    }
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    // flames & fire
    for (const f of flames) {
      const a = f.t / f.life, r = f.r0 + (f.r1 - f.r0) * a;
      let col;
      if (a < 0.15) col = `rgba(255,250,215,${0.55})`;
      else if (a < 0.45) col = `rgba(255,${Math.round(190 - a * 150)},40,${0.45})`;
      else col = `rgba(200,${Math.round(60 - a * 40)},15,${0.4 * (1 - a)})`;
      ctx.fillStyle = col; ctx.beginPath(); ctx.arc(f.x, f.y, r, 0, TAU); ctx.fill();
    }
    // flamethrower glow on the ground + pilot lights
    for (const b of S.buildings) {
      if (b.type !== 'flamer' || b.level <= 0) continue;
      const s = state(b), m = muzzle(b, s);
      if (s.flame) {
        const R = towerStats('flamer', b.level).range * T, cx = m.x + Math.cos(s.aim) * R * 0.5, cy = m.y + Math.sin(s.aim) * R * 0.5;
        const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 0.9); g.addColorStop(0, `rgba(255,140,40,${0.18 + 0.2 * night})`); g.addColorStop(1, 'rgba(255,140,40,0)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, R * 0.9, 0, TAU); ctx.fill();
      }
      const fl = 0.6 + Math.random() * 0.4;
      ctx.fillStyle = `rgba(120,170,255,${0.7 * fl})`; ctx.beginPath(); ctx.arc(m.x, m.y, T * 0.025 * fl + 1, 0, TAU); ctx.fill();
      ctx.fillStyle = `rgba(255,170,60,${0.5 * fl})`; ctx.beginPath(); ctx.arc(m.x + Math.cos(s.aim) * 2, m.y + Math.sin(s.aim) * 2 - 1, T * 0.03 * fl + 1, 0, TAU); ctx.fill();
    }
    // bullets (tracers)
    for (const p of shots) {
      if (p.k !== 'bullet') continue;
      const tx = p.x - p.vx * 0.03, ty = p.y - p.vy * 0.03;
      ctx.strokeStyle = 'rgba(255,200,90,0.9)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(p.x, p.y); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,230,1)'; ctx.lineWidth = 0.8; ctx.beginPath(); ctx.moveTo((tx + p.x) / 2, (ty + p.y) / 2); ctx.lineTo(p.x, p.y); ctx.stroke();
    }
    // stunned zombies crackle
    for (const z of env.zombies()) {
      if (!alive(z) || !(z.stun > 0) || Math.random() > 0.5) continue;
      const p = aimPoint(z), a1 = Math.random() * TAU, r = T * 0.18;
      ctx.strokeStyle = 'rgba(170,220,255,0.85)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(p.x + Math.cos(a1) * r, p.y + Math.sin(a1) * r); ctx.lineTo(p.x + (Math.random() - 0.5) * r, p.y + (Math.random() - 0.5) * r); ctx.lineTo(p.x + Math.cos(a1 + 2) * r, p.y + Math.sin(a1 + 2) * r); ctx.stroke();
    }
    for (const e of fx) {
      const a = e.t / e.life;
      if (e.k === 'bolt') {
        const path = () => { ctx.beginPath(); ctx.moveTo(e.pts[0][0], e.pts[0][1]); for (const q of e.pts) ctx.lineTo(q[0], q[1]); };
        ctx.lineJoin = 'round'; ctx.lineCap = 'round';
        path(); ctx.strokeStyle = `rgba(90,160,255,${0.35 * (1 - a)})`; ctx.lineWidth = 9 * (1 - a) + 2; ctx.stroke();
        path(); ctx.strokeStyle = `rgba(170,215,255,${0.8 * (1 - a)})`; ctx.lineWidth = 3.2 * (1 - a) + 1; ctx.stroke();
        path(); ctx.strokeStyle = `rgba(255,255,255,${1 - a})`; ctx.lineWidth = 1.2; ctx.stroke();
        continue;
      }
      if (e.k === 'zap') {
        const r = (e.big ? T * 1.4 : T * 0.7) * (0.6 + a * 0.6), g = ctx.createRadialGradient(e.x, e.y, 0, e.x, e.y, r);
        g.addColorStop(0, `rgba(210,235,255,${0.75 * (1 - a)})`); g.addColorStop(1, 'rgba(90,160,255,0)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(e.x, e.y, r, 0, TAU); ctx.fill();
        continue;
      }
      if (e.k === 'flash') {
        // ground light pop
        const lg = ctx.createRadialGradient(e.x, e.y, 0, e.x, e.y, e.size * 5);
        lg.addColorStop(0, `rgba(255,200,110,${0.35 * (1 - a)})`); lg.addColorStop(1, 'rgba(255,200,110,0)');
        ctx.fillStyle = lg; ctx.beginPath(); ctx.arc(e.x, e.y, e.size * 5, 0, TAU); ctx.fill();
        // star-shaped flash pointing down the barrel
        ctx.save(); ctx.translate(e.x, e.y); ctx.rotate(e.a);
        ctx.fillStyle = `rgba(255,235,160,${1 - a})`;
        ctx.beginPath(); ctx.moveTo(0, -e.size * 0.35); ctx.lineTo(e.size * 1.6, 0); ctx.lineTo(0, e.size * 0.35); ctx.lineTo(e.size * 0.3, 0); ctx.closePath(); ctx.fill();
        ctx.beginPath(); ctx.moveTo(e.size * 0.2, 0); ctx.lineTo(e.size * 0.7, -e.size * 0.7); ctx.lineTo(e.size * 0.5, 0); ctx.lineTo(e.size * 0.7, e.size * 0.7); ctx.closePath(); ctx.fill();
        ctx.fillStyle = `rgba(255,255,240,${1 - a})`; ctx.beginPath(); ctx.arc(0, 0, e.size * 0.3, 0, TAU); ctx.fill();
        ctx.restore();
      } else if (e.k === 'beam') {
        ctx.strokeStyle = `rgba(255,255,230,${1 - a})`; ctx.lineWidth = 2.2 * (1 - a) + 0.5;
        ctx.beginPath(); ctx.moveTo(e.x1, e.y1); ctx.lineTo(e.x2, e.y2); ctx.stroke();
        ctx.strokeStyle = `rgba(180,210,255,${0.4 * (1 - a)})`; ctx.lineWidth = 5 * (1 - a);
        ctx.beginPath(); ctx.moveTo(e.x1, e.y1); ctx.lineTo(e.x2, e.y2); ctx.stroke();
      } else if (e.k === 'spark') {
        ctx.fillStyle = `rgba(255,230,150,${1 - a})`; ctx.beginPath(); ctx.arc(e.x, e.y, 2, 0, TAU); ctx.fill();
      } else if (e.k === 'boom') {
        if (a < 0.3) {
          const fa = a / 0.3, g = ctx.createRadialGradient(e.x, e.y - T * 0.1, 0, e.x, e.y - T * 0.1, e.r * (0.5 + fa));
          g.addColorStop(0, `rgba(255,255,220,${1 - fa})`); g.addColorStop(0.4, `rgba(255,180,60,${0.8 * (1 - fa)})`); g.addColorStop(1, 'rgba(255,100,20,0)');
          ctx.fillStyle = g; ctx.beginPath(); ctx.arc(e.x, e.y - T * 0.1, e.r * (0.5 + fa), 0, TAU); ctx.fill();
          const lg = ctx.createRadialGradient(e.x, e.y, 0, e.x, e.y, e.r * 3);
          lg.addColorStop(0, `rgba(255,170,80,${0.4 * (1 - fa)})`); lg.addColorStop(1, 'rgba(255,170,80,0)');
          ctx.fillStyle = lg; ctx.beginPath(); ctx.arc(e.x, e.y, e.r * 3, 0, TAU); ctx.fill();
        }
        ctx.strokeStyle = `rgba(255,220,170,${0.6 * (1 - a)})`; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.ellipse(e.x, e.y, e.r * (0.3 + a * 1.3), e.r * (0.15 + a * 0.65), 0, 0, TAU); ctx.stroke();
      }
    }
    ctx.restore();
  }

  // ---------- drawing: tower structures & turrets ----------
  function bag(ctx, x, y, w, h, dim = 1) {
    const g = ctx.createLinearGradient(x, y - h / 2, x, y + h / 2);
    g.addColorStop(0, `rgb(${Math.round(196 * dim)},${Math.round(176 * dim)},${Math.round(128 * dim)})`);
    g.addColorStop(1, `rgb(${Math.round(120 * dim)},${Math.round(102 * dim)},${Math.round(70 * dim)})`);
    ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(x, y, w / 2, h / 2, 0, 0, TAU); ctx.fill();
    ctx.strokeStyle = `rgba(60,45,25,${0.5 * dim})`; ctx.lineWidth = 0.6; ctx.stroke();
  }
  function post(ctx, x1, y1, x2, y2, w, col) {
    ctx.strokeStyle = col; ctx.lineWidth = w; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  }
  function gunMetal(ctx, x, y, w, h) {
    const g = ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, '#7d8288'); g.addColorStop(0.5, '#3c4046'); g.addColorStop(1, '#1d2024');
    ctx.fillStyle = g; ctx.fillRect(x, y, w, h);
  }
  function helmet(ctx, x, y, r) {
    const g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.4, r * 0.1, x, y, r);
    g.addColorStop(0, '#8f9a62'); g.addColorStop(1, '#3a4224');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
  }

  function drawTower(ctx, b, px, py) {
    const T = env.T(), s = state(b), rc = s.recoil * T * 0.05;
    const P = (fx, fy) => [px + fx * T, py + fy * T];
    const o = PIVOT[b.type], pv = { x: px + o[0] * T, y: py + o[1] * T };
    if (b.type === 'tower') {
      // back legs, braces, front legs
      post(ctx, ...P(0.28, 0.72), ...P(0.3, 0.26), T * 0.05, '#4a3726');
      post(ctx, ...P(0.72, 0.72), ...P(0.7, 0.26), T * 0.05, '#4a3726');
      post(ctx, ...P(0.2, 0.92), ...P(0.78, 0.4), T * 0.025, '#3b2c1f');
      post(ctx, ...P(0.8, 0.92), ...P(0.22, 0.4), T * 0.025, '#3b2c1f');
      post(ctx, ...P(0.2, 0.92), ...P(0.22, 0.3), T * 0.06, '#6a4e33');
      post(ctx, ...P(0.8, 0.92), ...P(0.78, 0.3), T * 0.06, '#6a4e33');
      // platform deck (top + front face)
      const [dx, dy] = P(0.08, -0.04), dw = T * 0.84, dh = T * 0.3;
      const g = ctx.createLinearGradient(dx, dy, dx, dy + dh); g.addColorStop(0, '#9a7a52'); g.addColorStop(1, '#6e5436');
      ctx.fillStyle = g; ctx.fillRect(dx, dy, dw, dh);
      ctx.strokeStyle = 'rgba(40,28,15,0.5)'; ctx.lineWidth = 0.7;
      for (let i = 1; i < 5; i++) { ctx.beginPath(); ctx.moveTo(dx + dw * i / 5, dy); ctx.lineTo(dx + dw * i / 5, dy + dh); ctx.stroke(); }
      ctx.fillStyle = '#4e3a26'; ctx.fillRect(dx, dy + dh, dw, T * 0.06);
      // sandbags on the rim
      for (let i = 0; i < 5; i++) bag(ctx, dx + dw * (0.1 + i * 0.2), dy + dh - T * 0.02, T * 0.19, T * 0.1, 0.95);
      // searchlight housing
      const [lx, ly] = P(0.83, 0.0); ctx.fillStyle = '#2a2c30'; ctx.beginPath(); ctx.arc(lx, ly, T * 0.06, 0, TAU); ctx.fill();
      ctx.fillStyle = env.night() > 0.2 ? '#fff6d0' : '#8a8f96'; ctx.beginPath(); ctx.arc(lx, ly, T * 0.035, 0, TAU); ctx.fill();
      // machine gun + gunner (rotating)
      const p = pv;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(s.aim);
      helmet(ctx, -T * 0.1, 0, T * 0.065);
      gunMetal(ctx, -T * 0.05 - rc, -T * 0.035, T * 0.14, T * 0.07);
      ctx.fillStyle = '#4b5a32'; ctx.fillRect(-T * 0.02 - rc, T * 0.035, T * 0.07, T * 0.05); // ammo box
      gunMetal(ctx, T * 0.09 - rc, -T * 0.014, T * 0.27, T * 0.028);
      ctx.fillStyle = 'rgba(0,0,0,0.5)'; for (let i = 0; i < 4; i++) ctx.fillRect(T * (0.11 + i * 0.035) - rc, -T * 0.01, T * 0.012, T * 0.02);
      ctx.restore();
    } else if (b.type === 'sniper') {
      // tall stilts + ladder
      post(ctx, ...P(0.3, 0.92), ...P(0.34, 0.1), T * 0.055, '#5a4430');
      post(ctx, ...P(0.7, 0.92), ...P(0.66, 0.1), T * 0.055, '#5a4430');
      post(ctx, ...P(0.3, 0.92), ...P(0.66, 0.35), T * 0.022, '#3b2c1f');
      post(ctx, ...P(0.7, 0.92), ...P(0.34, 0.35), T * 0.022, '#3b2c1f');
      ctx.strokeStyle = '#7a5c3c'; ctx.lineWidth = T * 0.018;
      for (let i = 0; i < 5; i++) { const [a1, b1] = P(0.42, 0.85 - i * 0.14); ctx.beginPath(); ctx.moveTo(a1, b1); ctx.lineTo(a1 + T * 0.16, b1); ctx.stroke(); }
      // platform
      const [dx, dy] = P(0.16, -0.16), dw = T * 0.68, dh = T * 0.28;
      ctx.fillStyle = '#7a5e40'; ctx.fillRect(dx, dy, dw, dh); ctx.fillStyle = '#4a3826'; ctx.fillRect(dx, dy + dh, dw, T * 0.05);
      // rifle (rotating) + prone sniper
      const p = pv;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(s.aim);
      ctx.fillStyle = '#3f4a2e'; ctx.beginPath(); ctx.ellipse(-T * 0.12, 0, T * 0.13, T * 0.06, 0, 0, TAU); ctx.fill(); // ghillie body
      helmet(ctx, -T * 0.02, 0, T * 0.05);
      ctx.fillStyle = '#5a3a22'; ctx.fillRect(-T * 0.02 - rc, -T * 0.018, T * 0.12, T * 0.036); // stock
      gunMetal(ctx, T * 0.08 - rc, -T * 0.01, T * 0.46, T * 0.02);
      gunMetal(ctx, T * 0.06 - rc, -T * 0.05, T * 0.12, T * 0.025); // scope
      ctx.fillStyle = 'rgba(120,200,255,0.8)'; ctx.fillRect(T * 0.17 - rc, -T * 0.047, T * 0.012, T * 0.018);
      ctx.restore();
      // camo net roof over it
      const [rx, ry] = P(0.06, -0.36);
      ctx.fillStyle = 'rgba(58,70,40,0.88)';
      ctx.beginPath(); ctx.moveTo(rx, ry + T * 0.18); ctx.lineTo(rx + T * 0.2, ry); ctx.lineTo(rx + T * 0.7, ry - T * 0.02); ctx.lineTo(rx + T * 0.88, ry + T * 0.16); ctx.lineTo(rx + T * 0.6, ry + T * 0.2); ctx.lineTo(rx + T * 0.3, ry + T * 0.22); ctx.closePath(); ctx.fill();
      for (let i = 0; i < 9; i++) { ctx.fillStyle = ['#6b5a3a', '#2f3a22', '#7a7448'][i % 3]; ctx.beginPath(); ctx.arc(rx + T * (0.12 + (i * 0.37 % 1) * 0.66), ry + T * (0.05 + (i * 0.53 % 1) * 0.13), T * 0.035, 0, TAU); ctx.fill(); }
    } else if (b.type === 'flamer') {
      // fuel tanks behind
      for (const fxp of [0.24, 0.4]) {
        const [tx, ty] = P(fxp, 0.02), tw = T * 0.13, th = T * 0.38;
        const g = ctx.createLinearGradient(tx, 0, tx + tw, 0); g.addColorStop(0, '#5a1410'); g.addColorStop(0.4, '#d8382a'); g.addColorStop(1, '#6a1812');
        ctx.fillStyle = g; ctx.beginPath(); ctx.roundRect(tx, ty, tw, th, tw / 2); ctx.fill();
        ctx.fillStyle = '#ffe680'; ctx.fillRect(tx, ty + th * 0.4, tw, T * 0.03);
      }
      ctx.strokeStyle = '#222'; ctx.lineWidth = T * 0.02; ctx.beginPath(); ctx.moveTo(...P(0.37, 0.3)); ctx.quadraticCurveTo(...P(0.45, 0.45), ...P(0.5, 0.38)); ctx.stroke();
      // concrete bunker
      const [bx, by] = P(0.08, 0.3), bw = T * 0.84, bh = T * 0.6;
      const g = ctx.createLinearGradient(bx, by, bx, by + bh); g.addColorStop(0, '#b0aca4'); g.addColorStop(0.5, '#7c7872'); g.addColorStop(1, '#4e4b47');
      ctx.fillStyle = g; ctx.beginPath(); ctx.roundRect(bx, by, bw, bh, T * 0.16); ctx.fill();
      ctx.fillStyle = '#171513'; ctx.fillRect(bx + bw * 0.2, by + bh * 0.55, bw * 0.6, T * 0.06); // firing slit
      ctx.fillStyle = 'rgba(40,30,20,0.35)'; ctx.beginPath(); ctx.ellipse(bx + bw * 0.75, by + bh * 0.3, T * 0.08, T * 0.05, 0.4, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(255,200,60,0.8)'; for (let i = 0; i < 5; i++) ctx.fillRect(bx + bw * (0.08 + i * 0.18), by + bh - T * 0.05, bw * 0.09, T * 0.035); // hazard stripes
      // nozzle turret
      const p = pv;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(s.aim);
      ctx.fillStyle = '#3a3d42'; ctx.beginPath(); ctx.arc(0, 0, T * 0.1, 0, TAU); ctx.fill();
      gunMetal(ctx, T * 0.02, -T * 0.03, T * 0.26, T * 0.06);
      ctx.fillStyle = '#16181a'; ctx.fillRect(T * 0.26, -T * 0.04, T * 0.04, T * 0.08);
      ctx.restore();
    } else if (b.type === 'tesla') {
      const cx = px + T * 0.5, night = env.night(), charge = s.charge || 0, glow = 0.35 + charge * 0.65;
      // concrete pad with hazard edge
      const [bx, by] = P(0.14, 0.62), bw = T * 0.72, bh = T * 0.3;
      const pg = ctx.createLinearGradient(bx, by, bx, by + bh); pg.addColorStop(0, '#9a968e'); pg.addColorStop(1, '#55524c');
      ctx.fillStyle = pg; ctx.beginPath(); ctx.roundRect(bx, by, bw, bh, T * 0.05); ctx.fill();
      ctx.fillStyle = 'rgba(255,200,60,0.85)'; for (let i = 0; i < 6; i++) ctx.fillRect(bx + bw * (0.04 + i * 0.16), by + bh - T * 0.045, bw * 0.08, T * 0.03);
      // transformer box + cable
      ctx.fillStyle = '#3d4652'; ctx.fillRect(...P(0.62, 0.5), T * 0.2, T * 0.18); ctx.fillStyle = '#ffd24a'; ctx.fillRect(...P(0.68, 0.55), T * 0.08, T * 0.05);
      ctx.strokeStyle = '#151719'; ctx.lineWidth = T * 0.025; ctx.beginPath(); ctx.moveTo(...P(0.62, 0.62)); ctx.quadraticCurveTo(...P(0.56, 0.72), ...P(0.52, 0.66)); ctx.stroke();
      // lattice mast
      ctx.strokeStyle = '#5a646e'; ctx.lineWidth = T * 0.035;
      ctx.beginPath(); ctx.moveTo(...P(0.33, 0.7)); ctx.lineTo(...P(0.44, -0.12)); ctx.moveTo(...P(0.67, 0.7)); ctx.lineTo(...P(0.56, -0.12)); ctx.stroke();
      ctx.lineWidth = T * 0.015;
      for (let i = 0; i < 5; i++) { const y1 = 0.62 - i * 0.16, y2 = y1 - 0.16, w1 = 0.17 - i * 0.012, w2 = w1 - 0.012; ctx.beginPath(); ctx.moveTo(cx - w1 * T, py + y1 * T); ctx.lineTo(cx + w2 * T, py + y2 * T); ctx.moveTo(cx + w1 * T, py + y1 * T); ctx.lineTo(cx - w2 * T, py + y2 * T); ctx.stroke(); }
      // copper coil
      for (let i = 0; i < 7; i++) {
        const y = py + T * (0.28 - i * 0.07), w = T * (0.11 - i * 0.004);
        const cg = ctx.createLinearGradient(cx - w, 0, cx + w, 0); cg.addColorStop(0, '#5a2e12'); cg.addColorStop(0.45, '#e09048'); cg.addColorStop(1, '#6a3414');
        ctx.fillStyle = cg; ctx.beginPath(); ctx.ellipse(cx, y, w, T * 0.03, 0, 0, TAU); ctx.fill();
      }
      // toroid top
      const ty = pv.y + T * 0.06, tg = ctx.createLinearGradient(0, ty - T * 0.07, 0, ty + T * 0.07); tg.addColorStop(0, '#dfe5ea'); tg.addColorStop(1, '#6d7780');
      ctx.fillStyle = tg; ctx.beginPath(); ctx.ellipse(cx, ty, T * 0.22, T * 0.075, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#4a525a'; ctx.beginPath(); ctx.ellipse(cx, ty - T * 0.01, T * 0.1, T * 0.03, 0, 0, TAU); ctx.fill();
      // charged orb + glow
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      const gr = ctx.createRadialGradient(cx, pv.y, 0, cx, pv.y, T * (0.35 + glow * 0.35));
      gr.addColorStop(0, `rgba(170,215,255,${0.35 * glow + 0.2 * night})`); gr.addColorStop(1, 'rgba(80,150,255,0)');
      ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(cx, pv.y, T * (0.35 + glow * 0.35), 0, TAU); ctx.fill();
      ctx.restore();
      const og = ctx.createRadialGradient(cx - T * 0.03, pv.y - T * 0.03, 0, cx, pv.y, T * 0.08);
      og.addColorStop(0, '#ffffff'); og.addColorStop(0.5, '#a8d8ff'); og.addColorStop(1, '#3a7ad0');
      ctx.fillStyle = og; ctx.beginPath(); ctx.arc(cx, pv.y, T * 0.08, 0, TAU); ctx.fill();
      // idle crackle arcs around the orb as it charges
      if (charge > 0.3 && Math.random() < charge * 0.6) {
        ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.strokeStyle = 'rgba(190,225,255,0.9)'; ctx.lineWidth = 1;
        const a = Math.random() * TAU, pts = boltPath(cx, pv.y, cx + Math.cos(a) * T * 0.3, pv.y + Math.sin(a) * T * 0.25, 0.5);
        ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]); for (const q of pts) ctx.lineTo(q[0], q[1]); ctx.stroke(); ctx.restore();
      }
    } else if (b.type === 'mortar') {
      const c = pv, R = T * 0.38;
      // pit
      ctx.fillStyle = '#2a2219'; ctx.beginPath(); ctx.ellipse(c.x, c.y + T * 0.05, R * 0.85, R * 0.6, 0, 0, TAU); ctx.fill();
      // back half of the sandbag ring
      for (let i = 0; i < 12; i++) { const a = Math.PI + i / 12 * Math.PI; bag(ctx, c.x + Math.cos(a) * R, c.y + T * 0.05 + Math.sin(a) * R * 0.7, T * 0.2, T * 0.11, 0.8); }
      // ammo crates
      ctx.fillStyle = '#4b5a32'; ctx.fillRect(c.x - R * 0.75, c.y - T * 0.02, T * 0.14, T * 0.09); ctx.fillRect(c.x - R * 0.75, c.y + T * 0.08, T * 0.14, T * 0.09);
      ctx.fillStyle = '#c9b25a'; ctx.fillRect(c.x - R * 0.72, c.y + T * 0.01, T * 0.08, T * 0.02);
      // mortar tube on base plate, pointing up toward the target
      ctx.fillStyle = '#3a3d42'; ctx.beginPath(); ctx.ellipse(c.x, c.y + T * 0.06, T * 0.09, T * 0.05, 0, 0, TAU); ctx.fill();
      const m = muzzle(b, s, pv);
      ctx.strokeStyle = '#1d2024'; ctx.lineWidth = T * 0.085; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(c.x, c.y + T * 0.04); ctx.lineTo(m.x, m.y); ctx.stroke();
      ctx.strokeStyle = '#6a7078'; ctx.lineWidth = T * 0.03;
      ctx.beginPath(); ctx.moveTo(c.x - T * 0.015, c.y + T * 0.03); ctx.lineTo(m.x - T * 0.015, m.y); ctx.stroke();
      ctx.fillStyle = '#0d0e10'; ctx.beginPath(); ctx.arc(m.x, m.y, T * 0.035, 0, TAU); ctx.fill();
      helmet(ctx, c.x + Math.cos(s.aim + 2.2) * T * 0.17, c.y + Math.sin(s.aim + 2.2) * T * 0.12, T * 0.06);
      // front half of the ring
      for (let i = 0; i <= 12; i++) { const a = i / 12 * Math.PI; bag(ctx, c.x + Math.cos(a) * R, c.y + T * 0.05 + Math.sin(a) * R * 0.7, T * 0.2, T * 0.11, 1); }
    }
  }

  // rifle fire from the defenders on the fence line (troops, heroes, barricades)
  function garrisonShot(z, sx, sy) {
    const T = env.T(), ap = aimPoint(z), a = Math.atan2(ap.y - sy, ap.x - sx);
    const d = Math.hypot(ap.x - sx, ap.y - sy), sp = T * 22;
    shots.push({ k: 'bullet', x: sx, y: sy, sx, sy, tx: ap.x, ty: ap.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: d / sp, t: 0, target: z, dmg: 1, hit: Math.random() < 0.75 });
    muzzleFlash(sx, sy, a, T * 0.12, 0.05);
    Sound.play('mg');
  }

  function reset() { shots = []; fx = []; flames = []; smoke = []; for (const k in st) { st[k].target = null; st[k].burst = 0; st[k].flame = false; } }

  return { isTower, update, drawUnder, drawOver, drawTower, reset, garrisonShot, explode };
}
