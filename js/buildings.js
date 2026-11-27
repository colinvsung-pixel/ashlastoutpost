// ============================================================
//  Ashfall: Last Outpost — realistic building art
//  Each building is painted procedurally from material textures
//  (concrete, brick, corrugated metal, planks, glass) with lighting,
//  soft shadows and grime, cached per type / upgrade tier / night,
//  plus a live overlay for moving parts (smoke, fire, lights...).
//  Units: one tile = 100 units, ground footprint origin top-left.
// ============================================================

const BuildingArt = (() => {
  const TAU = Math.PI * 2;
  const PAD = { x0: -16, y0: -110, ex: 44, ey: 122 }; // canvas margin around the footprint (units)

  // ---------- utils ----------
  function seeded(seed) { let s = seed >>> 0 || 1; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
  function rgb(hex) { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  function sh(hex, f, a = 1) {
    const [r, g, b] = rgb(hex);
    const m = v => Math.max(0, Math.min(255, Math.round(f >= 1 ? v + (255 - v) * (f - 1) : v * f)));
    return `rgba(${m(r)},${m(g)},${m(b)},${a})`;
  }
  const tierOf = L => (L >= 8 ? 3 : L >= 4 ? 2 : 1);

  // ---------- material textures (draw inside a rect) ----------
  function clipRect(g, x, y, w, h, fn) { g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); fn(); g.restore(); }
  function concrete(g, x, y, w, h, base, rnd) {
    g.fillStyle = base; g.fillRect(x, y, w, h);
    clipRect(g, x, y, w, h, () => {
      for (let i = 0; i < w * h / 18; i++) { g.fillStyle = rnd() < 0.5 ? 'rgba(0,0,0,0.07)' : 'rgba(255,255,255,0.06)'; g.fillRect(x + rnd() * w, y + rnd() * h, 1 + rnd() * 1.5, 1 + rnd() * 1.5); }
      for (let i = 0; i < 3; i++) { // water stains
        const sx = x + rnd() * w, gr = g.createLinearGradient(0, y, 0, y + h);
        gr.addColorStop(0, 'rgba(40,35,30,0.25)'); gr.addColorStop(1, 'rgba(40,35,30,0)');
        g.fillStyle = gr; g.fillRect(sx, y, 2 + rnd() * 5, h * (0.4 + rnd() * 0.6));
      }
      g.strokeStyle = 'rgba(30,25,20,0.35)'; g.lineWidth = 0.5; // cracks
      for (let i = 0; i < 2; i++) { g.beginPath(); let cx = x + rnd() * w, cy = y + rnd() * h; g.moveTo(cx, cy); for (let k = 0; k < 4; k++) { cx += (rnd() - 0.5) * 10; cy += rnd() * 6; g.lineTo(cx, cy); } g.stroke(); }
    });
  }
  function brick(g, x, y, w, h, base, rnd) {
    g.fillStyle = sh(base, 0.55); g.fillRect(x, y, w, h); // mortar
    clipRect(g, x, y, w, h, () => {
      const bh = 4, bw = 9;
      for (let r = 0, yy = y; yy < y + h; r++, yy += bh) {
        for (let xx = x - (r % 2 ? bw / 2 : 0); xx < x + w; xx += bw) {
          g.fillStyle = sh(base, 0.85 + rnd() * 0.3); g.fillRect(xx + 0.5, yy + 0.5, bw - 1, bh - 1);
        }
      }
    });
  }
  function planks(g, x, y, w, h, base, rnd, vertical = false) {
    g.fillStyle = sh(base, 0.5); g.fillRect(x, y, w, h);
    clipRect(g, x, y, w, h, () => {
      const pw = 6;
      if (vertical) for (let xx = x; xx < x + w; xx += pw) {
        g.fillStyle = sh(base, 0.8 + rnd() * 0.35); g.fillRect(xx + 0.4, y, pw - 0.8, h);
        g.strokeStyle = 'rgba(40,25,10,0.25)'; g.lineWidth = 0.3; g.beginPath(); g.moveTo(xx + 2 + rnd() * 2, y); g.lineTo(xx + 2 + rnd() * 2, y + h); g.stroke();
      } else for (let yy = y; yy < y + h; yy += pw) {
        g.fillStyle = sh(base, 0.8 + rnd() * 0.35); g.fillRect(x, yy + 0.4, w, pw - 0.8);
        g.strokeStyle = 'rgba(40,25,10,0.25)'; g.lineWidth = 0.3; g.beginPath(); g.moveTo(x, yy + 2 + rnd() * 2); g.lineTo(x + w, yy + 2 + rnd() * 2); g.stroke();
        g.fillStyle = 'rgba(30,30,30,0.6)'; g.fillRect(x + 3, yy + 2.5, 0.8, 0.8); g.fillRect(x + w - 4, yy + 2.5, 0.8, 0.8);
      }
    });
  }
  function corrugated(g, x, y, w, h, base, rnd, vertical = true, rustAmt = 0.5) {
    clipRect(g, x, y, w, h, () => {
      const p = 3.2;
      const len = vertical ? w : h;
      for (let i = 0; i < len; i += p) {
        const gr = vertical ? g.createLinearGradient(x + i, 0, x + i + p, 0) : g.createLinearGradient(0, y + i, 0, y + i + p);
        gr.addColorStop(0, sh(base, 0.7)); gr.addColorStop(0.5, sh(base, 1.15)); gr.addColorStop(1, sh(base, 0.75));
        g.fillStyle = gr;
        if (vertical) g.fillRect(x + i, y, p, h); else g.fillRect(x, y + i, w, p);
      }
      rust(g, x, y, w, h, rnd, rustAmt);
    });
  }
  function rust(g, x, y, w, h, rnd, amt = 0.5) {
    const n = Math.round(w / 12 * amt);
    for (let i = 0; i < n; i++) {
      const sx = x + rnd() * w, sy = y + rnd() * h * 0.5, gr = g.createLinearGradient(0, sy, 0, sy + h * 0.6);
      gr.addColorStop(0, 'rgba(140,60,20,0.55)'); gr.addColorStop(1, 'rgba(120,50,15,0)');
      g.fillStyle = gr; g.fillRect(sx, sy, 1.5 + rnd() * 4, h * 0.6);
    }
    for (let i = 0; i < n; i++) { g.fillStyle = `rgba(${120 + rnd() * 40},${50 + rnd() * 20},15,${0.25 + rnd() * 0.3})`; g.beginPath(); g.ellipse(x + rnd() * w, y + rnd() * h, 1 + rnd() * 4, 1 + rnd() * 3, 0, 0, TAU); g.fill(); }
  }
  function grime(g, x, y, w, h) { // ambient occlusion at the base of a wall
    const gr = g.createLinearGradient(0, y + h * 0.55, 0, y + h);
    gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.35)');
    g.fillStyle = gr; g.fillRect(x, y, w, h);
  }
  function edge(g, x, y, w) { g.fillStyle = 'rgba(255,255,255,0.22)'; g.fillRect(x, y, w, 0.9); }

  // ---------- architectural parts ----------
  function windowPane(g, x, y, w, h, night, o = {}) {
    g.fillStyle = '#2b2620'; g.fillRect(x - 1, y - 1, w + 2, h + 2); // frame
    if (o.boarded) {
      g.fillStyle = '#1a1714'; g.fillRect(x, y, w, h);
      if (night && o.lit) { g.fillStyle = 'rgba(255,190,90,0.8)'; g.fillRect(x + 1, y + 1, w - 2, h - 2); }
      g.save(); g.translate(x + w / 2, y + h / 2);
      for (const a of [0.5, -0.5]) { g.save(); g.rotate(a); g.fillStyle = '#8a6a44'; g.fillRect(-w * 0.7, -1.2, w * 1.4, 2.4); g.restore(); }
      g.restore(); return;
    }
    let gr;
    if (night && o.lit !== false) { gr = g.createLinearGradient(x, y, x, y + h); gr.addColorStop(0, o.cool ? '#e8f4ff' : '#ffe29a'); gr.addColorStop(1, o.cool ? '#9cc8ff' : '#f0a040'); }
    else { gr = g.createLinearGradient(x, y, x + w, y + h); gr.addColorStop(0, '#8fb0c8'); gr.addColorStop(0.45, '#3d5466'); gr.addColorStop(1, '#1c2630'); }
    g.fillStyle = gr; g.fillRect(x, y, w, h);
    if (!night) { g.fillStyle = 'rgba(255,255,255,0.35)'; g.beginPath(); g.moveTo(x, y + h * 0.6); g.lineTo(x + w * 0.5, y); g.lineTo(x + w * 0.7, y); g.lineTo(x, y + h); g.closePath(); g.fill(); }
    if (o.cracked) { g.strokeStyle = 'rgba(255,255,255,0.6)'; g.lineWidth = 0.35; g.beginPath(); g.moveTo(x + w * 0.3, y + h * 0.3); g.lineTo(x, y + h * 0.1); g.moveTo(x + w * 0.3, y + h * 0.3); g.lineTo(x + w, y + h * 0.5); g.moveTo(x + w * 0.3, y + h * 0.3); g.lineTo(x + w * 0.5, y + h); g.stroke(); }
    g.fillStyle = '#2b2620'; g.fillRect(x + w / 2 - 0.4, y, 0.8, h); g.fillRect(x, y + h / 2 - 0.4, w, 0.8); // mullions
    if (o.bars) { g.fillStyle = '#1a1a1a'; for (let i = 1; i < 4; i++) g.fillRect(x + w * i / 4 - 0.4, y, 0.8, h); }
    g.fillStyle = 'rgba(255,255,255,0.25)'; g.fillRect(x - 1, y + h + 1, w + 2, 0.8); // sill
  }
  function door(g, x, y, w, h, color, rnd, o = {}) {
    g.fillStyle = '#1e1a16'; g.fillRect(x - 1, y - 1, w + 2, h + 1);
    if (o.metal) corrugated(g, x, y, w, h, color, rnd, false, 0.6);
    else planks(g, x, y, w, h, color, rnd, true);
    g.fillStyle = '#c9b070'; g.beginPath(); g.arc(x + w * 0.8, y + h * 0.55, 0.9, 0, TAU); g.fill();
    g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x, y, w, 1.5);
  }
  function bag(g, x, y, w = 9, h = 5) {
    const gr = g.createLinearGradient(x, y - h / 2, x, y + h / 2);
    gr.addColorStop(0, '#cbb688'); gr.addColorStop(1, '#7a6646');
    g.fillStyle = gr; g.beginPath(); g.ellipse(x, y, w / 2, h / 2, 0, 0, TAU); g.fill();
    g.strokeStyle = 'rgba(60,45,25,0.5)'; g.lineWidth = 0.4; g.stroke();
  }
  function sandbagRow(g, x, y, n, rows = 2) { for (let r = rows - 1; r >= 0; r--) for (let i = 0; i < n - (r ? 1 : 0); i++) bag(g, x + i * 8 + (r ? 4 : 0), y - r * 4); }
  function crate(g, x, y, s, rnd, color = '#8a6a40') {
    // top + front face
    planks(g, x, y + s * 0.35, s, s * 0.65, color, rnd, true);
    g.fillStyle = sh(color, 1.2); g.fillRect(x, y, s, s * 0.35);
    g.strokeStyle = sh(color, 0.45); g.lineWidth = 0.6; g.strokeRect(x, y + s * 0.35, s, s * 0.65);
    g.beginPath(); g.moveTo(x, y + s * 0.35); g.lineTo(x + s, y + s); g.stroke();
  }
  function barrel(g, x, y, r, h, color) {
    const gr = g.createLinearGradient(x - r, 0, x + r, 0);
    gr.addColorStop(0, sh(color, 0.45)); gr.addColorStop(0.4, sh(color, 1.15)); gr.addColorStop(1, sh(color, 0.5));
    g.fillStyle = gr; g.fillRect(x - r, y - h, r * 2, h);
    g.beginPath(); g.ellipse(x, y, r, r * 0.4, 0, 0, Math.PI); g.fill();
    g.fillStyle = sh(color, 0.8); g.beginPath(); g.ellipse(x, y - h, r, r * 0.4, 0, 0, TAU); g.fill();
    g.strokeStyle = sh(color, 0.4); g.lineWidth = 0.5; g.stroke();
    g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x - r, y - h * 0.35, r * 2, 0.8); g.fillRect(x - r, y - h * 0.7, r * 2, 0.8);
  }
  function softShadow(g, pts, blur = 3, a = 0.38) {
    g.save(); g.filter = `blur(${blur}px)`; g.fillStyle = `rgba(0,0,0,${a})`;
    g.beginPath(); g.moveTo(pts[0][0], pts[0][1]); for (const p of pts.slice(1)) g.lineTo(p[0], p[1]); g.closePath(); g.fill(); g.restore();
  }
  // Box with a front wall (height h) and a roof: footprint x,y,w,d on the ground.
  function boxShadow(g, x, y, w, d, h) { const s = h * 0.55; softShadow(g, [[x + 2, y + d], [x + w, y + d - 2], [x + w + s, y + d - 2 + s * 0.15], [x + w + s, y - h + s * 0.35], [x + w, y - h + 2]]); }
  function pad(g, x, y, w, h, kind, rnd) {
    if (kind === 'concrete') { concrete(g, x, y, w, h, '#8a8478', rnd); g.strokeStyle = 'rgba(40,35,30,0.4)'; g.lineWidth = 0.5; for (let i = 1; i < 3; i++) { g.beginPath(); g.moveTo(x + w * i / 3, y); g.lineTo(x + w * i / 3, y + h); g.stroke(); } }
    else if (kind === 'dirt') { g.fillStyle = '#6d5a40'; g.fillRect(x, y, w, h); for (let i = 0; i < 120; i++) { g.fillStyle = rnd() < 0.5 ? 'rgba(40,30,20,0.25)' : 'rgba(170,150,110,0.25)'; g.fillRect(x + rnd() * w, y + rnd() * h, 1.2, 1.2); } }
    else if (kind === 'gravel') { g.fillStyle = '#7c7466'; g.fillRect(x, y, w, h); for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(${90 + rnd() * 90},${85 + rnd() * 80},${70 + rnd() * 70},0.8)`; g.beginPath(); g.arc(x + rnd() * w, y + rnd() * h, 0.6 + rnd() * 0.9, 0, TAU); g.fill(); } }
    g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(x, y + h - 2, w, 2);
  }
  function stencil(g, text, x, y, size, color = 'rgba(230,220,190,0.75)') { g.font = `bold ${size}px Impact, 'Arial Black', sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = color; g.fillText(text, x, y); }
  function gableRoof(g, x, y, w, d, ridgeLift, base, rnd, mat = 'corr') {
    // overhang + two slopes; ridge runs left-right
    const ox = 3, yr = y + d / 2 - ridgeLift;
    const back = [[x - ox, y - 1], [x + w + ox, y - 1], [x + w + ox, yr], [x - ox, yr]];
    const front = [[x - ox, yr], [x + w + ox, yr], [x + w + ox, y + d + 2], [x - ox, y + d + 2]];
    for (const [poly, f] of [[back, 1.15], [front, 0.82]]) {
      g.save(); g.beginPath(); g.moveTo(...poly[0]); for (const p of poly.slice(1)) g.lineTo(...p); g.closePath(); g.clip();
      const bx = x - ox, by = Math.min(poly[0][1], poly[2][1]), bw = w + ox * 2, bh = Math.abs(poly[2][1] - poly[0][1]) + 2;
      if (mat === 'corr') corrugated(g, bx, by, bw, bh, sh(base, f).replace(/rgba\((\d+),(\d+),(\d+),[^)]+\)/, (m, r, gg, b) => '#' + [r, gg, b].map(v => (+v).toString(16).padStart(2, '0')).join('')), rnd, true, 0.7);
      else if (mat === 'tarp') { g.fillStyle = sh(base, f); g.fillRect(bx, by, bw, bh); g.strokeStyle = 'rgba(0,0,0,0.15)'; g.lineWidth = 0.6; for (let i = 0; i < 6; i++) { g.beginPath(); g.moveTo(bx + rnd() * bw, by); g.quadraticCurveTo(bx + rnd() * bw, by + bh / 2, bx + rnd() * bw, by + bh); g.stroke(); } }
      else { g.fillStyle = sh(base, f); g.fillRect(bx, by, bw, bh); }
      g.restore();
    }
    g.fillStyle = sh(base, 0.5); g.fillRect(x - ox, yr - 0.8, w + ox * 2, 1.6); // ridge cap
    g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(x - ox, y + d + 1, w + ox * 2, 1.5); // eave shadow line
    return yr;
  }
  function flatRoof(g, x, y, w, d, base, rnd, parapet = true) {
    concrete(g, x, y, w, d, base, rnd);
    for (let i = 0; i < 4; i++) { g.fillStyle = 'rgba(30,30,30,0.18)'; g.beginPath(); g.ellipse(x + rnd() * w, y + rnd() * d, 4 + rnd() * 8, 3 + rnd() * 5, 0, 0, TAU); g.fill(); } // puddles/tar patches
    if (parapet) { g.strokeStyle = sh(base, 1.3); g.lineWidth = 2.2; g.strokeRect(x + 1.1, y + 1.1, w - 2.2, d - 2.2); g.strokeStyle = 'rgba(0,0,0,0.3)'; g.lineWidth = 0.6; g.strokeRect(x + 2.4, y + 2.4, w - 4.8, d - 4.8); }
  }
  function acUnit(g, x, y) { g.fillStyle = '#9da3a6'; g.fillRect(x, y, 10, 7); g.fillStyle = '#5d6366'; g.beginPath(); g.arc(x + 5, y + 3.5, 2.6, 0, TAU); g.fill(); g.strokeStyle = '#3a3f42'; g.lineWidth = 0.4; for (let i = 0; i < 3; i++) { g.beginPath(); g.moveTo(x + 2.6 + i * 1.8, y + 1.5); g.lineTo(x + 2.6 + i * 1.8, y + 5.5); g.stroke(); } }
  function solar(g, x, y, w, h) { const gr = g.createLinearGradient(x, y, x + w, y + h); gr.addColorStop(0, '#3a5a9a'); gr.addColorStop(1, '#14203a'); g.fillStyle = '#c0c4c8'; g.fillRect(x - 0.8, y - 0.8, w + 1.6, h + 1.6); g.fillStyle = gr; g.fillRect(x, y, w, h); g.strokeStyle = 'rgba(180,200,255,0.35)'; g.lineWidth = 0.3; for (let i = 1; i < 4; i++) { g.beginPath(); g.moveTo(x + w * i / 4, y); g.lineTo(x + w * i / 4, y + h); g.stroke(); } g.beginPath(); g.moveTo(x, y + h / 2); g.lineTo(x + w, y + h / 2); g.stroke(); }
  function pipe(g, pts, w, color) { g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = sh(color, 0.5); g.lineWidth = w + 0.8; g.beginPath(); g.moveTo(...pts[0]); for (const p of pts.slice(1)) g.lineTo(...p); g.stroke(); g.strokeStyle = color; g.lineWidth = w; g.stroke(); g.strokeStyle = sh(color, 1.4, 0.6); g.lineWidth = w * 0.3; g.stroke(); }
  function wireCoil(g, x1, x2, y, rnd) { g.strokeStyle = 'rgba(170,170,170,0.85)'; g.lineWidth = 0.5; g.beginPath(); for (let x = x1; x < x2; x += 1) { const a = x * 0.9; g.lineTo(x + Math.cos(a) * 2.2, y + Math.sin(a) * 2.6 + (rnd() - 0.5) * 0.4); } g.stroke(); }

  // ============================================================
  //  BUILDINGS
  // ============================================================
  const ART = {};

  ART.hq = (g, t, night, rnd) => {
    pad(g, 4, 6, 192, 190, 'concrete', rnd);
    // floodlight poles & razor-wire perimeter at higher tiers
    if (t >= 2) { for (const [x, y] of [[10, 186], [190, 186]]) { g.fillStyle = '#333'; g.fillRect(x - 1, y - 60, 2, 60); g.fillStyle = '#555'; g.fillRect(x - 4, y - 62, 8, 4); } wireCoil(g, 8, 192, 190, rnd); }
    // main two-storey block
    const x = 22, y = 62, w = 156, d = 84, h = 56;
    boxShadow(g, x, y, w, d, h);
    concrete(g, x, y + d - h, w, h, '#9b968b', rnd);
    g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(x, y + d - h + h / 2 - 1, w, 2); // floor line
    for (let row = 0; row < 2; row++) for (let i = 0; i < 6; i++) {
      if (row === 1 && (i === 2 || i === 3)) continue; // door bay
      windowPane(g, x + 9 + i * 24.5, y + d - h + 7 + row * 27, 12, 13, night, { bars: row === 1, cracked: rnd() < 0.2, lit: rnd() < 0.75 });
    }
    // reinforced entrance with canopy
    const dx = x + w / 2 - 13, dy = y + d - 26;
    g.fillStyle = '#5e6166'; g.fillRect(dx - 6, dy - 6, 38, 4);
    door(g, dx, dy, 12, 26, '#4d5a4a', rnd, { metal: true }); door(g, dx + 14, dy, 12, 26, '#4d5a4a', rnd, { metal: true });
    g.fillStyle = '#2a2a2a'; g.fillRect(dx + 2, dy - 13, 22, 6); stencil(g, 'COMMAND', dx + 13, dy - 10, 4.5, '#e8c36a');
    grime(g, x, y + d - h, w, h); edge(g, x, y + d - h, w);
    // sandbag emplacements either side of the door
    sandbagRow(g, dx - 36, y + d + 8, 4); sandbagRow(g, dx + 40, y + d + 8, 4);
    // roof
    flatRoof(g, x, y - h + 2, w, d - 2, '#6f6b64', rnd);
    const ry = y - h + 2;
    acUnit(g, x + 12, ry + 10); acUnit(g, x + 26, ry + 10);
    // water tank
    barrel(g, x + w - 22, ry + 40, 10, 20, '#7a8a90');
    // satellite dish
    g.fillStyle = '#555'; g.fillRect(x + 20, ry + 50, 2, 8);
    const dg = g.createRadialGradient(x + 18, ry + 46, 1, x + 21, ry + 49, 10); dg.addColorStop(0, '#f4f4f0'); dg.addColorStop(1, '#8c8c88');
    g.fillStyle = dg; g.beginPath(); g.ellipse(x + 21, ry + 48, 10, 7, -0.5, 0, TAU); g.fill();
    g.strokeStyle = '#444'; g.lineWidth = 0.6; g.beginPath(); g.moveTo(x + 21, ry + 48); g.lineTo(x + 27, ry + 43); g.stroke();
    if (t >= 3) { // helipad
      g.fillStyle = '#4a4a46'; g.beginPath(); g.arc(x + 88, ry + 42, 30, 0, TAU); g.fill();
      g.strokeStyle = '#e8d84a'; g.lineWidth = 1.6; g.beginPath(); g.arc(x + 88, ry + 42, 26, 0, TAU); g.stroke();
      stencil(g, 'H', x + 88, ry + 43, 30, 'rgba(245,245,240,0.9)');
    } else if (t >= 2) { for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) solar(g, x + 52 + i * 22, ry + 22 + j * 20, 18, 14); }
    else { g.fillStyle = 'rgba(30,30,30,0.35)'; g.fillRect(x + 60, ry + 30, 50, 22); stencil(g, 'HQ', x + 85, ry + 41, 16, 'rgba(230,220,190,0.5)'); }
    // radio mast base (lattice drawn here, blinking light in overlay)
    const mx = x + w - 14, my = ry + 12;
    g.strokeStyle = '#3a3a3a'; g.lineWidth = 0.8;
    g.beginPath(); g.moveTo(mx - 4, my); g.lineTo(mx, my - 95); g.lineTo(mx + 4, my); g.stroke();
    for (let i = 0; i < 9; i++) { const yy = my - i * 10.5, hw = 4 * (1 - i / 9); g.beginPath(); g.moveTo(mx - hw, yy); g.lineTo(mx + hw * 0.9, yy - 10); g.stroke(); }
    // flag pole
    g.fillStyle = '#bbb'; g.fillRect(x + 6, ry - 40, 1.6, 50);
  };

  ART.farm = (g, t, night, rnd) => {
    pad(g, 3, 3, 94, 94, 'dirt', rnd);
    // crop rows
    for (let r = 0; r < 5; r++) {
      const yy = 56 + r * 8.5;
      g.fillStyle = '#4a3622'; g.fillRect(6, yy + 2, 88, 3); // furrow
      for (let i = 0; i < 11; i++) {
        const cx = 9 + i * 8 + (r % 2) * 3, cy = yy;
        const gr = g.createRadialGradient(cx - 1, cy - 1.5, 0.3, cx, cy, 4.2); gr.addColorStop(0, '#a6d65a'); gr.addColorStop(1, '#2f5a1c');
        g.fillStyle = gr; g.beginPath(); for (let k = 0; k < 5; k++) { const a = k / 5 * TAU + rnd(); g.ellipse(cx + Math.cos(a) * 1.8, cy + Math.sin(a) * 1.2, 2.6, 1.5, a, 0, TAU); } g.fill();
        if (r < 2 && rnd() < 0.5) { g.fillStyle = '#e8c84a'; g.fillRect(cx - 0.6, cy - 5, 1.2, 3); }
      }
    }
    // greenhouse (glass gable)
    const x = 8, y = 18, w = t >= 2 ? 60 : 52, d = 28, h = 20;
    boxShadow(g, x, y, w, d, h);
    // interior plants behind the glass
    g.fillStyle = night ? '#3a2a4a' : '#2a3a22'; g.fillRect(x, y + d - h, w, h);
    for (let i = 0; i < 9; i++) { g.fillStyle = '#4f8a2a'; g.beginPath(); g.arc(x + 4 + i * (w - 8) / 8, y + d - 4, 3.2, 0, TAU); g.fill(); }
    const glass = night ? 'rgba(220,120,255,0.42)' : 'rgba(190,225,240,0.45)';
    g.fillStyle = glass; g.fillRect(x, y + d - h, w, h);
    g.strokeStyle = '#e8ece8'; g.lineWidth = 0.9; g.strokeRect(x, y + d - h, w, h);
    for (let i = 1; i < 6; i++) { g.beginPath(); g.moveTo(x + w * i / 6, y + d - h); g.lineTo(x + w * i / 6, y + d); g.stroke(); }
    // glass roof
    const yr = y - h + d / 2 - 6;
    g.fillStyle = night ? 'rgba(230,150,255,0.5)' : 'rgba(210,235,245,0.6)'; g.fillRect(x - 1, y - h, w + 2, yr - (y - h));
    g.fillStyle = night ? 'rgba(200,110,240,0.45)' : 'rgba(160,195,210,0.55)'; g.fillRect(x - 1, yr, w + 2, y + d - h - yr);
    g.strokeStyle = '#f2f4f2'; g.lineWidth = 0.7;
    for (let i = 0; i <= 8; i++) { g.beginPath(); g.moveTo(x + w * i / 8, y - h); g.lineTo(x + w * i / 8, y + d - h); g.stroke(); }
    g.beginPath(); g.moveTo(x - 1, yr); g.lineTo(x + w + 1, yr); g.stroke();
    if (!night) { g.fillStyle = 'rgba(255,255,255,0.5)'; g.beginPath(); g.moveTo(x + 6, y - h); g.lineTo(x + 14, y - h); g.lineTo(x + 4, yr + 4); g.lineTo(x - 1, yr + 4); g.fill(); }
    // water tank & hose
    barrel(g, 82, 44, 7, 16, '#2f6ea8');
    pipe(g, [[82, 44], [82, 50], [70, 52], [20, 52]], 1.2, '#2a2a2a');
    if (t >= 2) solar(g, 72, 10, 22, 14);
  };

  ART.mill = (g, t, night, rnd) => {
    pad(g, 3, 3, 94, 94, 'dirt', rnd);
    for (let i = 0; i < 90; i++) { g.fillStyle = 'rgba(220,190,130,0.5)'; g.fillRect(40 + rnd() * 55, 50 + rnd() * 45, 1.2, 0.8); } // sawdust
    // open-fronted saw shed
    const x = 42, y = 18, w = 52, d = 34, h = 26;
    boxShadow(g, x, y, w, d, h);
    planks(g, x, y + d - h, w, h, '#7a5634', rnd, true);
    g.fillStyle = '#1c1611'; g.fillRect(x + 8, y + d - h + 6, w - 16, h - 6); // open bay
    g.fillStyle = '#6a6e72'; g.fillRect(x + 14, y + d - 8, 24, 4); // saw table
    const sg = g.createRadialGradient(x + 26, y + d - 9, 0, x + 26, y + d - 9, 5); sg.addColorStop(0, '#e0e4e8'); sg.addColorStop(1, '#70767c');
    g.fillStyle = sg; g.beginPath(); g.arc(x + 26, y + d - 9, 5, Math.PI, TAU); g.fill();
    if (night) { g.fillStyle = 'rgba(255,200,110,0.35)'; g.fillRect(x + 8, y + d - h + 6, w - 16, h - 6); }
    grime(g, x, y + d - h, w, h);
    gableRoof(g, x, y - h, w, d, 5, '#7a7065', rnd, 'corr');
    // log pile (end-on), pyramid
    const rows = t >= 2 ? [5, 4, 3, 2] : [4, 3, 2];
    const r = 6.2;
    rows.forEach((n, ri) => {
      for (let i = 0; i < n; i++) {
        const cx = 8 + r + i * r * 2 + ri * r, cy = 90 - ri * r * 1.7;
        g.fillStyle = '#4a321e'; g.beginPath(); g.arc(cx, cy, r, 0, TAU); g.fill();
        const lg = g.createRadialGradient(cx - 1, cy - 1, 0.5, cx, cy, r - 1); lg.addColorStop(0, '#e8c890'); lg.addColorStop(1, '#a87c4a');
        g.fillStyle = lg; g.beginPath(); g.arc(cx, cy, r - 1.2, 0, TAU); g.fill();
        g.strokeStyle = 'rgba(120,80,40,0.6)'; g.lineWidth = 0.4; for (let k = 1; k < 4; k++) { g.beginPath(); g.arc(cx, cy, k * 1.4, 0, TAU); g.stroke(); }
      }
    });
    // long logs lying on the ground
    for (let i = 0; i < 2; i++) {
      const lx = 50, ly = 66 + i * 11, lw = 44;
      const lg = g.createLinearGradient(0, ly - 4, 0, ly + 4); lg.addColorStop(0, '#8a6038'); lg.addColorStop(1, '#3e2a18');
      g.fillStyle = lg; g.beginPath(); g.roundRect(lx, ly - 4, lw, 8, 4); g.fill();
      g.strokeStyle = 'rgba(20,12,5,0.4)'; g.lineWidth = 0.4; for (let k = 0; k < 8; k++) { g.beginPath(); g.moveTo(lx + 3 + k * 5, ly - 3); g.lineTo(lx + 5 + k * 5, ly + 3); g.stroke(); }
      g.fillStyle = '#d8b47a'; g.beginPath(); g.ellipse(lx + lw, ly, 2, 4, 0, 0, TAU); g.fill();
    }
    // stump with axe
    g.fillStyle = '#5a3c22'; g.fillRect(84, 42, 9, 6); g.fillStyle = '#c8a26a'; g.beginPath(); g.ellipse(88.5, 42, 4.5, 2, 0, 0, TAU); g.fill();
    g.strokeStyle = '#6a4a2a'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(88, 41); g.lineTo(93, 32); g.stroke(); g.fillStyle = '#aab0b4'; g.fillRect(86, 39, 4, 3);
    if (t >= 3) { g.strokeStyle = '#e0b020'; g.lineWidth = 2; g.beginPath(); g.moveTo(10, 50); g.lineTo(10, 10); g.lineTo(38, 18); g.stroke(); g.strokeStyle = '#333'; g.lineWidth = 0.5; g.beginPath(); g.moveTo(38, 18); g.lineTo(38, 40); g.stroke(); }
  };

  ART.foundry = (g, t, night, rnd) => {
    pad(g, 3, 3, 94, 94, 'gravel', rnd);
    for (let i = 0; i < 3; i++) { g.fillStyle = 'rgba(10,10,10,0.3)'; g.beginPath(); g.ellipse(20 + rnd() * 60, 75 + rnd() * 15, 6 + rnd() * 6, 3, 0, 0, TAU); g.fill(); } // oil stains
    const x = 6, y = 36, w = 66, d = 42, h = 34;
    boxShadow(g, x, y, w, d, h);
    brick(g, x, y + d - h, w, h, '#8a4a34', rnd);
    // furnace mouth
    const fx = x + 10, fy = y + d - 20;
    g.fillStyle = '#1a1410'; g.beginPath(); g.moveTo(fx, fy + 20); g.lineTo(fx, fy + 6); g.arc(fx + 9, fy + 6, 9, Math.PI, TAU); g.lineTo(fx + 18, fy + 20); g.closePath(); g.fill();
    const glow = g.createRadialGradient(fx + 9, fy + 14, 1, fx + 9, fy + 14, 12); glow.addColorStop(0, '#fff2b0'); glow.addColorStop(0.4, '#ff9a2a'); glow.addColorStop(1, 'rgba(200,50,10,0.2)');
    g.fillStyle = glow; g.beginPath(); g.moveTo(fx + 2, fy + 20); g.lineTo(fx + 2, fy + 7); g.arc(fx + 9, fy + 7, 7, Math.PI, TAU); g.lineTo(fx + 16, fy + 20); g.closePath(); g.fill();
    windowPane(g, x + 38, y + d - h + 8, 10, 9, night, { lit: true }); windowPane(g, x + 52, y + d - h + 8, 10, 9, night, { cracked: true });
    pipe(g, [[x + 36, y + d], [x + 36, y + d - 22], [x + w - 2, y + d - 22]], 2, '#6e6e6e');
    grime(g, x, y + d - h, w, h); edge(g, x, y + d - h, w);
    // shed roof (corrugated, sloped)
    corrugated(g, x - 2, y - h, w + 4, d + 1, '#6c6660', rnd, true, 0.9);
    g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(x - 2, y + d - h, w + 4, 1.5);
    // smokestacks
    const stacks = t >= 2 ? [[x + 48, 13], [x + 30, 9]] : [[x + 48, 13]];
    for (const [sx, sw] of stacks) {
      const top = sw > 10 ? -88 : -60, bot = y - h + 18;
      brick(g, sx, top, sw, bot - top, '#7a3e2c', rnd);
      const sg = g.createLinearGradient(sx, 0, sx + sw, 0); sg.addColorStop(0, 'rgba(0,0,0,0.35)'); sg.addColorStop(0.4, 'rgba(255,255,255,0.08)'); sg.addColorStop(1, 'rgba(0,0,0,0.45)');
      g.fillStyle = sg; g.fillRect(sx, top, sw, bot - top);
      g.fillStyle = '#3a2a22'; g.fillRect(sx - 1.5, top - 2, sw + 3, 4);
      g.fillStyle = '#111'; g.beginPath(); g.ellipse(sx + sw / 2, top - 1, sw / 2, 1.6, 0, 0, TAU); g.fill();
      g.fillStyle = 'rgba(20,20,20,0.55)'; g.fillRect(sx, top + 2, sw, 10); // soot
    }
    // scrap pile
    const cols = ['#6b6058', '#8a4a2a', '#4a4e52', '#7a7a74', '#5a3a2a'];
    for (let i = 0; i < 16; i++) {
      const px = 74 + rnd() * 22, py = 64 + rnd() * 30, s = 3 + rnd() * 6;
      g.fillStyle = cols[i % cols.length]; g.beginPath(); g.moveTo(px - s, py); g.lineTo(px - s * 0.3, py - s * (0.6 + rnd())); g.lineTo(px + s, py - s * 0.3); g.lineTo(px + s * 0.6, py + s * 0.4); g.closePath(); g.fill();
    }
    g.strokeStyle = '#111'; g.lineWidth = 2.2; g.beginPath(); g.arc(84, 86, 4.5, 0, TAU); g.stroke(); // tyre
  };

  ART.shelter = (g, t, night, rnd) => {
    pad(g, 3, 3, 94, 94, 'dirt', rnd);
    const x = 10, y = 40, w = 70, d = 36, h = t >= 3 ? 44 : 28;
    boxShadow(g, x, y, w, d, h);
    planks(g, x, y + d - h, w, h, '#7d6448', rnd, false);
    // patched metal sheets
    corrugated(g, x + 40, y + d - h + 4, 18, h - 10, '#7f8a8c', rnd, true, 0.9);
    corrugated(g, x + 2, y + d - h + 2, 12, 12, '#8a7a5a', rnd, true, 1);
    door(g, x + 20, y + d - 20, 11, 20, '#5a4430', rnd);
    windowPane(g, x + 5, y + d - 16, 10, 9, night, { boarded: true, lit: true });
    windowPane(g, x + 60, y + d - 17, 8, 9, night, { lit: true, cracked: true });
    if (t >= 3) { windowPane(g, x + 10, y + d - h + 5, 10, 9, night, { lit: true }); windowPane(g, x + 48, y + d - h + 5, 10, 9, night, { boarded: true }); g.fillStyle = 'rgba(0,0,0,0.2)'; g.fillRect(x, y + d - 24, w, 1.5); }
    grime(g, x, y + d - h, w, h);
    // tarp & tin roof
    gableRoof(g, x, y - h, w, d, 8, '#7a6a5a', rnd, 'corr');
    g.save(); g.globalAlpha = 0.92;
    g.fillStyle = '#2f6aa8'; g.beginPath(); g.moveTo(x + 8, y - h + 4); g.lineTo(x + 34, y - h + 2); g.lineTo(x + 36, y - h + d - 2); g.lineTo(x + 10, y - h + d + 1); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = 0.5; for (let i = 0; i < 4; i++) { g.beginPath(); g.moveTo(x + 12 + i * 6, y - h + 3); g.lineTo(x + 13 + i * 6, y - h + d); g.stroke(); }
    g.restore();
    for (let i = 0; i < 4; i++) { g.fillStyle = '#555'; g.fillRect(x + 6 + rnd() * 50, y - h + 4 + rnd() * 26, 2, 2); } // tyres holding the roof down
    // chimney
    brick(g, x + 54, y - h - 12, 7, 18, '#6a4a3a', rnd); g.fillStyle = '#2a2a2a'; g.fillRect(x + 53, y - h - 14, 9, 3);
    // laundry line
    g.strokeStyle = '#5a4a3a'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(12, 96); g.lineTo(12, 82); g.moveTo(66, 96); g.lineTo(66, 82); g.stroke();
    g.strokeStyle = '#ccc'; g.lineWidth = 0.4; g.beginPath(); g.moveTo(12, 83); g.quadraticCurveTo(39, 86, 66, 83); g.stroke();
    ['#b84a3a', '#d8d0b0', '#3a5a8a', '#6a8a3a', '#c8a040'].forEach((c, i) => { g.fillStyle = c; g.fillRect(16 + i * 10, 84.5, 6, 6 + (i % 2) * 2); });
    // oil-drum fire pit (flames in overlay)
    barrel(g, 86, 90, 4.5, 9, '#4a3a2e');
    if (t >= 2) { barrel(g, 88, 64, 5, 12, '#3a6a9a'); solar(g, x + 18, y - h + 6, 14, 9); }
  };

  ART.barracks = (g, t, night, rnd) => {
    pad(g, 3, 3, 94, 94, 'gravel', rnd);
    const x = 12, y = 22, w = 64, d = 54, h = 30;
    softShadow(g, [[x + 4, y + d], [x + w, y + d], [x + w + 16, y + d - 4], [x + w + 16, y - h + 10], [x + w, y - h + 4]]);
    // quonset body (half cylinder seen from above)
    clipRect(g, x, y - h, w, d, () => {
      corrugated(g, x, y - h, w, d, '#5a6a3c', rnd, false, 0.5);
      const cg = g.createLinearGradient(x, 0, x + w, 0);
      cg.addColorStop(0, 'rgba(0,0,0,0.7)'); cg.addColorStop(0.18, 'rgba(0,0,0,0.25)'); cg.addColorStop(0.38, 'rgba(255,255,230,0.28)'); cg.addColorStop(0.55, 'rgba(255,255,255,0.05)'); cg.addColorStop(0.82, 'rgba(0,0,0,0.35)'); cg.addColorStop(1, 'rgba(0,0,0,0.75)');
      g.fillStyle = cg; g.fillRect(x, y - h, w, d);
    });
    if (t >= 2) { g.fillStyle = 'rgba(60,72,40,0.85)'; g.beginPath(); g.moveTo(x - 4, y - h + 6); g.lineTo(x + w * 0.6, y - h + 2); g.lineTo(x + w * 0.7, y - h + 26); g.lineTo(x - 2, y - h + 30); g.closePath(); g.fill(); for (let i = 0; i < 10; i++) { g.fillStyle = ['#6b5a3a', '#2f3a22'][i % 2]; g.beginPath(); g.arc(x + rnd() * w * 0.6, y - h + 6 + rnd() * 22, 2.4, 0, TAU); g.fill(); } }
    // front arch wall
    const cx = x + w / 2, base = y + d;
    g.fillStyle = '#4a5532'; g.beginPath(); g.moveTo(x, base); g.ellipse(cx, base, w / 2, h, 0, Math.PI, TAU); g.closePath(); g.fill();
    g.save(); g.beginPath(); g.moveTo(x, base); g.ellipse(cx, base, w / 2, h, 0, Math.PI, TAU); g.closePath(); g.clip();
    planks(g, x, base - h, w, h, '#5e6a44', rnd, true); grime(g, x, base - h, w, h); g.restore();
    g.strokeStyle = '#3a4228'; g.lineWidth = 1.2; g.beginPath(); g.ellipse(cx, base, w / 2, h, 0, Math.PI, TAU); g.stroke();
    door(g, cx - 7, base - 20, 14, 20, '#3e4a2c', rnd, { metal: true });
    windowPane(g, x + 9, base - 16, 9, 8, night, { bars: true }); windowPane(g, x + w - 18, base - 16, 9, 8, night, { bars: true });
    stencil(g, 'B-1', cx, base - 25, 6);
    // sandbags, ammo crates, jerry cans
    sandbagRow(g, 6, 92, 5); crate(g, 76, 74, 11, rnd, '#4b5a32'); crate(g, 82, 84, 10, rnd, '#4b5a32');
    g.fillStyle = '#c9b25a'; g.fillRect(78, 80, 7, 1.5);
    for (const jx of [56, 62]) { g.fillStyle = '#4a5a2a'; g.fillRect(jx, 84, 5, 8); g.fillStyle = '#2a3018'; g.fillRect(jx + 1, 83, 2, 1.5); }
    if (t >= 3) wireCoil(g, 6, 94, 10, rnd);
  };

  ART.wall = (g, t, night, rnd) => {
    pad(g, 3, 30, 94, 64, 'dirt', rnd);
    if (t >= 3) for (let i = 0; i < 6; i++) { // sharpened stakes in front
      const sx = 10 + i * 16; g.strokeStyle = '#6a4a2a'; g.lineWidth = 2.2; g.beginPath(); g.moveTo(sx, 94); g.lineTo(sx + 6, 82); g.stroke(); g.fillStyle = '#c8a878'; g.beginPath(); g.arc(sx + 6, 82, 1, 0, TAU); g.fill();
    }
    const segs = 3, sw = 30, h = t >= 2 ? 26 : 18, y = 52, d = 18;
    softShadow(g, [[4, y + d], [96, y + d], [104, y + d - 2], [104, y - h + 6], [96, y - h]]);
    for (let i = 0; i < segs; i++) {
      const x = 5 + i * sw + i;
      if (t >= 2) { // welded steel plate wall
        corrugated(g, x, y + d - h, sw, h, '#6e6a66', rnd, true, 1.2);
        g.fillStyle = 'rgba(0,0,0,0.5)'; for (let k = 0; k < 3; k++) g.fillRect(x + 3 + k * 10, y + d - h + 4, 1.2, 1.2);
        g.fillStyle = sh('#6e6a66', 1.25); g.fillRect(x, y - h, sw, d);
      } else { // jersey barrier
        g.fillStyle = '#8f8a80'; g.beginPath(); g.moveTo(x, y + d); g.lineTo(x + 2, y + d - h * 0.35); g.lineTo(x + 6, y + d - h); g.lineTo(x + sw - 6, y + d - h); g.lineTo(x + sw - 2, y + d - h * 0.35); g.lineTo(x + sw, y + d); g.closePath(); g.fill();
        concrete(g, x + 2, y + d - h, sw - 4, h, '#9a958a', rnd);
        g.fillStyle = sh('#9a958a', 1.2); g.fillRect(x + 6, y - h, sw - 12, d);
        g.fillStyle = 'rgba(220,180,40,0.7)'; g.fillRect(x + 4, y + d - 6, sw - 8, 2);
      }
      grime(g, x, y + d - h, sw, h); edge(g, x, y + d - h, sw);
    }
    wireCoil(g, 5, 96, y - h + 4, rnd);
    sandbagRow(g, 6, 86, 11, 2);
  };

  ART.clinic = (g, t, night, rnd) => {
    pad(g, 3, 3, 94, 94, 'concrete', rnd);
    // prefab ward
    const x = 8, y = 30, w = 58, d = 36, h = 26;
    boxShadow(g, x, y, w, d, h);
    g.fillStyle = '#dcdcd6'; g.fillRect(x, y + d - h, w, h);
    g.strokeStyle = 'rgba(0,0,0,0.12)'; g.lineWidth = 0.5; for (let i = 1; i < 8; i++) { g.beginPath(); g.moveTo(x + w * i / 8, y + d - h); g.lineTo(x + w * i / 8, y + d); g.stroke(); }
    windowPane(g, x + 6, y + d - 18, 10, 9, night, { cool: true }); windowPane(g, x + 40, y + d - 18, 10, 9, night, { cool: true });
    door(g, x + 23, y + d - 20, 11, 20, '#c8ccd0', rnd, { metal: true });
    g.fillStyle = '#8a8a8a'; g.fillRect(x + 21, y + d, 15, 2.5); g.fillRect(x + 22, y + d + 2.5, 13, 2.5); // steps
    rust(g, x, y + d - h, w, h, rnd, 0.3); grime(g, x, y + d - h, w, h); edge(g, x, y + d - h, w);
    flatRoof(g, x, y - h, w, d, '#e8e8e2', rnd, false);
    g.fillStyle = '#c62828'; g.fillRect(x + w / 2 - 4, y - h + 6, 8, 24); g.fillRect(x + w / 2 - 12, y - h + 14, 24, 8);
    // canvas tent annex
    const tx = 62, ty = 50, tw = 32, td = 34, th = 20;
    softShadow(g, [[tx, ty + td], [tx + tw, ty + td], [tx + tw + 10, ty + td - 4], [tx + tw + 6, ty - th + 10]]);
    g.fillStyle = '#c8c4b0'; g.beginPath(); g.moveTo(tx, ty + td); g.lineTo(tx + tw / 2, ty + td - th); g.lineTo(tx + tw, ty + td); g.closePath(); g.fill();
    g.fillStyle = '#1e1c18'; g.beginPath(); g.moveTo(tx + tw / 2 - 5, ty + td); g.lineTo(tx + tw / 2, ty + td - 12); g.lineTo(tx + tw / 2 + 5, ty + td); g.closePath(); g.fill();
    if (night) { g.fillStyle = 'rgba(255,230,170,0.7)'; g.beginPath(); g.moveTo(tx + tw / 2 - 4, ty + td); g.lineTo(tx + tw / 2, ty + td - 10); g.lineTo(tx + tw / 2 + 4, ty + td); g.closePath(); g.fill(); }
    const tg = g.createLinearGradient(tx, 0, tx + tw, 0); tg.addColorStop(0, '#e6e2d0'); tg.addColorStop(0.5, '#cfcab4'); tg.addColorStop(1, '#a8a490');
    g.fillStyle = tg; g.beginPath(); g.moveTo(tx, ty + td - th + td * 0.0); g.lineTo(tx + tw / 2, ty - th + 6); g.lineTo(tx + tw, ty + td - th); g.lineTo(tx + tw, ty + td - th + 0.1); g.lineTo(tx + tw / 2, ty + td - th); g.closePath(); g.fill();
    g.fillStyle = '#d8d4c0'; g.beginPath(); g.moveTo(tx + tw / 2, ty - th + 6); g.lineTo(tx + tw / 2, ty + td - th); g.lineTo(tx, ty + td - th + 0.5); g.closePath(); g.fill();
    g.fillStyle = '#b8b4a0'; g.beginPath(); g.moveTo(tx + tw / 2, ty - th + 6); g.lineTo(tx + tw / 2, ty + td - th); g.lineTo(tx + tw, ty + td - th); g.closePath(); g.fill();
    g.fillStyle = '#c62828'; g.fillRect(tx + tw / 2 - 1.5, ty + td - th - 10, 3, 9); g.fillRect(tx + tw / 2 - 4.5, ty + td - th - 7, 9, 3);
    // stretcher, generator, oxygen tanks
    g.fillStyle = '#5a6a4a'; g.fillRect(10, 82, 26, 6); g.fillStyle = '#ddd'; g.fillRect(12, 83, 20, 4);
    g.fillStyle = '#d8b020'; g.fillRect(40, 78, 14, 10); g.fillStyle = '#333'; g.fillRect(42, 80, 10, 4);
    for (let i = 0; i < 3; i++) barrel(g, 88 - i * 4, 96, 1.6, 10, '#3a8a5a');
  };

  ART.warehouse = (g, t, night, rnd) => {
    pad(g, 3, 3, 94, 94, 'concrete', rnd);
    const x = 5, y = 24, w = 90, d = 48, h = 34;
    boxShadow(g, x, y, w, d, h);
    corrugated(g, x, y + d - h, w, h, '#5d6b78', rnd, true, 0.9);
    // roll-up door (half open)
    const dx = x + 18, dw = 40, dh = 28;
    g.fillStyle = '#121416'; g.fillRect(dx, y + d - dh, dw, dh);
    if (night) { g.fillStyle = 'rgba(255,210,130,0.45)'; g.fillRect(dx, y + d - 14, dw, 14); }
    corrugated(g, dx, y + d - dh, dw, 14, '#9aa0a6', rnd, false, 0.6);
    g.fillStyle = '#e0b020'; for (let i = 0; i < 6; i++) g.fillRect(dx + i * 7, y + d - 1.5, 3.5, 1.5);
    for (let i = 0; i < 3; i++) crate(g, dx + 4 + i * 10, y + d - 9, 8, rnd);
    windowPane(g, x + 66, y + d - 22, 10, 8, night, {}); stencil(g, 'STORAGE 02', x + 78, y + d - 6, 4.2);
    grime(g, x, y + d - h, w, h); edge(g, x, y + d - h, w);
    // roof with skylight strips
    gableRoof(g, x, y - h, w, d, 4, '#7a8088', rnd, 'corr');
    for (let i = 0; i < 3; i++) { g.fillStyle = night ? 'rgba(255,220,150,0.65)' : 'rgba(170,210,230,0.6)'; g.fillRect(x + 14 + i * 26, y - h + 6, 14, 6); }
    // pallets & crates outside
    for (let i = 0; i < 3; i++) { g.fillStyle = '#a07a4a'; g.fillRect(6 + i * 14, 84, 12, 2); g.fillRect(6 + i * 14, 88, 12, 2); }
    crate(g, 8, 74, 10, rnd); crate(g, 20, 76, 9, rnd, '#6a5a3a');
    if (t >= 2) { // forklift
      g.fillStyle = '#e0a820'; g.fillRect(70, 82, 14, 8); g.fillStyle = '#222'; g.fillRect(72, 77, 8, 6); g.beginPath(); g.arc(72, 91, 2.2, 0, TAU); g.arc(82, 91, 2.2, 0, TAU); g.fill();
      g.fillStyle = '#555'; g.fillRect(84, 76, 1.5, 15); g.fillRect(84, 89, 7, 1.5);
    }
    if (t >= 3) { g.fillStyle = '#9a3a2a'; g.fillRect(52, 80, 18, 12); corrugated(g, 52, 80, 18, 12, '#9a3a2a', rnd, true, 0.8); }
  };

  ART.workshop = (g, t, night, rnd) => {
    pad(g, 3, 3, 94, 94, 'concrete', rnd);
    const x = 6, y = 32, w = 72, d = 42, h = 30;
    boxShadow(g, x, y, w, d, h);
    brick(g, x, y + d - h, w, h, '#6e5a4a', rnd);
    // open garage bay with workbench
    g.fillStyle = '#16130f'; g.fillRect(x + 8, y + d - 22, 30, 22);
    if (night) { g.fillStyle = 'rgba(170,210,255,0.4)'; g.fillRect(x + 8, y + d - 22, 30, 22); }
    g.fillStyle = '#6a4a2a'; g.fillRect(x + 12, y + d - 9, 22, 3); g.fillStyle = '#888'; g.fillRect(x + 14, y + d - 13, 4, 4); g.fillRect(x + 24, y + d - 12, 6, 3);
    corrugated(g, x + 8, y + d - 22, 30, 6, '#8a8f94', rnd, false, 0.5);
    windowPane(g, x + 46, y + d - 20, 9, 9, night, { cool: true }); windowPane(g, x + 59, y + d - 20, 9, 9, night, { cool: true, cracked: true });
    grime(g, x, y + d - h, w, h); edge(g, x, y + d - h, w);
    // sawtooth roof with north-light glazing
    const teeth = t >= 2 ? 4 : 3, tw = w / teeth;
    for (let i = 0; i < teeth; i++) {
      const tx = x + i * tw;
      corrugated(g, tx, y - h, tw * 0.62, d, '#7a746c', rnd, false, 0.6);
      const glass = night ? '#ffe9b0' : '#9cc4d8';
      const gg = g.createLinearGradient(tx + tw * 0.62, 0, tx + tw, 0); gg.addColorStop(0, sh(glass, 0.7)); gg.addColorStop(1, sh(glass, 1.1));
      g.fillStyle = gg; g.fillRect(tx + tw * 0.62, y - h, tw * 0.38, d);
      g.strokeStyle = 'rgba(255,255,255,0.6)'; g.lineWidth = 0.4; for (let k = 1; k < 5; k++) { g.beginPath(); g.moveTo(tx + tw * 0.62, y - h + d * k / 5); g.lineTo(tx + tw, y - h + d * k / 5); g.stroke(); }
      g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(tx + tw * 0.62 - 0.8, y - h, 1.6, d);
    }
    // antenna / tesla-ish coil
    g.strokeStyle = '#444'; g.lineWidth = 0.8; g.beginPath(); g.moveTo(x + 8, y - h + 6); g.lineTo(x + 8, y - h - 34); g.stroke();
    if (t >= 2) { g.fillStyle = '#b87333'; for (let i = 0; i < 6; i++) g.fillRect(x + 5, y - h - 8 - i * 3, 6, 1.6); g.fillStyle = '#aab'; g.beginPath(); g.arc(x + 8, y - h - 30, 3.5, 0, TAU); g.fill(); }
    // generator + gas cylinders + toolbox
    g.fillStyle = '#c0392b'; g.fillRect(80, 60, 14, 12); g.fillStyle = '#2a2a2a'; g.fillRect(82, 62, 10, 5); g.fillStyle = '#ddd'; g.fillRect(83, 68, 3, 2);
    barrel(g, 82, 92, 2.4, 14, '#2a5a8a'); barrel(g, 88, 92, 2.4, 14, '#c0a020');
    g.fillStyle = '#b02020'; g.fillRect(12, 84, 14, 7); g.fillStyle = '#222'; g.fillRect(17, 82, 4, 2);
  };

  // ---------- live overlay: moving parts ----------
  function smoke(ctx, x, y, k, time, seed, n = 6, dark = 0.45, rise = 60, spread = 1) {
    for (let i = 0; i < n; i++) {
      const p = ((time * 0.35 + i / n + seed * 0.13) % 1);
      const sx = x + Math.sin(time * 0.8 + i * 2 + seed) * 4 * k * spread + p * 14 * k;
      const sy = y - p * rise * k, r = (3 + p * 10) * k;
      ctx.fillStyle = `rgba(${60 + p * 40},${58 + p * 40},${55 + p * 40},${dark * (1 - p)})`;
      ctx.beginPath(); ctx.arc(sx, sy, r, 0, TAU); ctx.fill();
    }
  }
  function fire(ctx, x, y, k, time, scale = 1) {
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 7; i++) {
      const p = (time * 1.8 + i / 7) % 1, fx = x + Math.sin(time * 9 + i * 3) * 1.5 * k * scale, fy = y - p * 9 * k * scale, r = (2.6 - p * 1.8) * k * scale;
      ctx.fillStyle = `rgba(255,${Math.round(200 - p * 140)},40,${0.7 * (1 - p)})`; ctx.beginPath(); ctx.arc(fx, fy, Math.max(0.3, r), 0, TAU); ctx.fill();
    }
    ctx.restore();
  }
  function overlay(ctx, b, px, py, k, time, night) {
    const t = tierOf(b.level), U = (ux, uy) => [px + ux * k, py + uy * k];
    if (b.type === 'hq') {
      const [fx, fy] = U(29.6, 62 - 56 + 2 - 40);
      ctx.fillStyle = '#b0302a'; ctx.beginPath(); ctx.moveTo(fx, fy);
      for (let i = 0; i <= 8; i++) { const xx = fx + i * 2.6 * k, w = Math.sin(time * 5 - i * 0.7) * 1.6 * k * (i / 8); ctx.lineTo(xx, fy + w); }
      for (let i = 8; i >= 0; i--) { const xx = fx + i * 2.6 * k, w = Math.sin(time * 5 - i * 0.7) * 1.6 * k * (i / 8); ctx.lineTo(xx, fy + 12 * k + w); }
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.beginPath(); ctx.arc(fx + 9 * k, fy + 6 * k + Math.sin(time * 5 - 3) * 0.8 * k, 2.4 * k, 0, TAU); ctx.fill();
      const on = (time % 1.6) < 0.25;
      const [mx, my] = U(178 - 14, 62 - 56 + 2 + 12 - 95);
      ctx.save(); ctx.shadowColor = '#ff2020'; ctx.shadowBlur = on ? 10 : 0;
      ctx.fillStyle = on ? '#ff3030' : '#5a1010'; ctx.beginPath(); ctx.arc(mx, my, 1.8 * k + 0.5, 0, TAU); ctx.fill(); ctx.restore();
      if (t >= 2 && night > 0.2) for (const ux of [10, 190]) { // floodlight beams
        const [lx, ly] = U(ux, 186 - 60);
        const g = ctx.createRadialGradient(lx, ly + 30 * k, 0, lx, ly + 30 * k, 50 * k); g.addColorStop(0, `rgba(255,240,200,${0.2 * night})`); g.addColorStop(1, 'rgba(255,240,200,0)');
        ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = g; ctx.beginPath(); ctx.arc(lx, ly + 30 * k, 50 * k, 0, TAU); ctx.fill(); ctx.restore();
      }
    } else if (b.type === 'foundry') {
      const stacks = t >= 2 ? [[6 + 48 + 6.5, -90], [6 + 30 + 4.5, -62]] : [[6 + 48 + 6.5, -90]];
      stacks.forEach(([sx, sy], i) => { const [x, y] = U(sx, sy); smoke(ctx, x, y, k, time, i * 3 + b.id, 7, 0.5, 70); });
      const [gx, gy] = U(25, 36 + 42 - 6), fl = 0.6 + Math.sin(time * 13) * 0.15 + Math.sin(time * 7.3) * 0.15;
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      const g = ctx.createRadialGradient(gx, gy, 0, gx, gy, 18 * k); g.addColorStop(0, `rgba(255,150,50,${0.35 * fl})`); g.addColorStop(1, 'rgba(255,120,30,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(gx, gy, 18 * k, 0, TAU); ctx.fill(); ctx.restore();
    } else if (b.type === 'shelter') {
      const h = t >= 3 ? 44 : 28, [cx, cy] = U(10 + 57.5, 40 - h - 14);
      smoke(ctx, cx, cy, k, time, b.id, 5, 0.35, 45, 0.6);
      const [bx, by] = U(86, 90 - 9); fire(ctx, bx, by, k, time, 1);
      if (night > 0.2) { const g = ctx.createRadialGradient(bx, by, 0, bx, by, 16 * k); g.addColorStop(0, `rgba(255,160,60,${0.3 * night})`); g.addColorStop(1, 'rgba(255,160,60,0)'); ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = g; ctx.beginPath(); ctx.arc(bx, by, 16 * k, 0, TAU); ctx.fill(); ctx.restore(); }
    } else if (b.type === 'farm') {
      if (t >= 3) { // wind pump
        const [wx, wy] = U(88, 8);
        ctx.strokeStyle = '#5a5a5a'; ctx.lineWidth = Math.max(1, 0.8 * k); ctx.beginPath(); ctx.moveTo(wx - 4 * k, wy + 40 * k); ctx.lineTo(wx, wy); ctx.lineTo(wx + 4 * k, wy + 40 * k); ctx.stroke();
        ctx.save(); ctx.translate(wx, wy); ctx.rotate(time * 2.5);
        ctx.fillStyle = '#c8c8c0'; for (let i = 0; i < 8; i++) { ctx.rotate(TAU / 8); ctx.fillRect(1 * k, -1 * k, 9 * k, 2.2 * k); }
        ctx.restore(); ctx.fillStyle = '#444'; ctx.beginPath(); ctx.arc(wx, wy, 1.5 * k, 0, TAU); ctx.fill();
      }
      if (night > 0.2) { // grow-light glow
        const [gx, gy] = U(36, 22), p = 0.85 + Math.sin(time * 2) * 0.15;
        const g = ctx.createRadialGradient(gx, gy, 0, gx, gy, 40 * k); g.addColorStop(0, `rgba(210,90,255,${0.28 * night * p})`); g.addColorStop(1, 'rgba(210,90,255,0)');
        ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = g; ctx.beginPath(); ctx.arc(gx, gy, 40 * k, 0, TAU); ctx.fill(); ctx.restore();
      }
    } else if (b.type === 'workshop') {
      if ((time * 1.3 + b.id) % 3 < 1.1) { // welding sparks at the bench
        const [sx, sy] = U(6 + 27, 32 + 42 - 12);
        ctx.save(); ctx.globalCompositeOperation = 'lighter';
        const g = ctx.createRadialGradient(sx, sy, 0, sx, sy, 14 * k); g.addColorStop(0, 'rgba(160,200,255,0.55)'); g.addColorStop(1, 'rgba(160,200,255,0)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(sx, sy, 14 * k, 0, TAU); ctx.fill();
        for (let i = 0; i < 8; i++) { const a = -Math.PI / 2 + (Math.sin(time * 37 + i * 11) * 1.3), r = ((time * 4 + i / 8) % 1) * 9 * k; ctx.fillStyle = 'rgba(255,230,150,0.9)'; ctx.fillRect(sx + Math.cos(a) * r, sy + Math.sin(a) * r + r * r / (12 * k), 0.9, 0.9); }
        ctx.restore();
      }
      if (tierOf(b.level) >= 2 && (time % 2.2) < 0.12) { const [ax, ay] = U(14, 32 - 30 - 30); ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.strokeStyle = 'rgba(170,200,255,0.9)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(ax, ay); for (let i = 1; i < 5; i++) ctx.lineTo(ax + (Math.random() - 0.5) * 10 * k, ay - i * 4 * k); ctx.stroke(); ctx.restore(); }
    } else if (b.type === 'barracks') {
      const [fx, fy] = U(90, 14);
      ctx.fillStyle = '#bbb'; ctx.fillRect(fx, fy, 1.2, 48 * k);
      ctx.fillStyle = '#3e5a2a'; ctx.beginPath(); ctx.moveTo(fx + 1, fy);
      for (let i = 0; i <= 6; i++) ctx.lineTo(fx + 1 - i * 2.2 * k, fy + Math.sin(time * 5 - i) * 1.2 * k * (i / 6));
      for (let i = 6; i >= 0; i--) ctx.lineTo(fx + 1 - i * 2.2 * k, fy + 9 * k + Math.sin(time * 5 - i) * 1.2 * k * (i / 6));
      ctx.closePath(); ctx.fill();
    }
  }

  // ---------- cache & draw ----------
  const cache = new Map();
  function get(type, tier, night, kq) {
    const key = `${type}|${tier}|${night ? 1 : 0}|${kq}`;
    let c = cache.get(key);
    if (c) return c;
    const size = (BLD[type] && BLD[type].size) || 1;
    const uw = size * 100 - PAD.x0 + PAD.ex, uh = size * 100 - PAD.y0 + 16;
    c = document.createElement('canvas');
    c.width = Math.ceil(uw * kq); c.height = Math.ceil(uh * kq);
    const g = c.getContext('2d');
    g.scale(kq, kq); g.translate(-PAD.x0, -PAD.y0);
    const rnd = seeded(type.length * 7919 + tier * 131 + 17);
    try { ART[type](g, tier, night, rnd); } catch (e) { console.error('BuildingArt', type, e); }
    c.uw = uw; c.uh = uh;
    cache.set(key, c);
    if (cache.size > 200) cache.delete(cache.keys().next().value);
    return c;
  }
  function has(type) { return !!ART[type]; }
  // px,py = tile top-left on screen; T = tile size in px; nightA = 0..1
  function draw(ctx, b, px, py, T, dpr, nightA, time) {
    const k = T / 100, kq = Math.round(k * dpr * 20) / 20;
    const c = get(b.type, tierOf(b.level), nightA > 0.3, kq);
    ctx.drawImage(c, px + PAD.x0 * k, py + PAD.y0 * k, c.uw * k, c.uh * k);
    overlay(ctx, b, px, py, k, time, nightA);
  }
  function clear() { cache.clear(); }

  return { draw, has, clear, tierOf };
})();
