// ============================================================
//  Ashfall: Last Outpost — procedural monster sprites
//  Shaded, animated 2D zombies drawn with gradients and
//  pre-rendered into cached frames (no image files needed).
//  All drawing is in "units": feet at (0,0), facing right (+x), up is -y.
// ============================================================

const Sprites = (() => {
  const TAU = Math.PI * 2;
  const FRAMES = { walk: 10, attack: 6 };
  const BOX = { w: 96, h: 104, ax: 48, ay: 94 }; // unit box & feet anchor

  // ---------- monster types ----------
  const VARIANTS = {
    walker: {
      name: 'Walker', scale: 1.0, skin: '#9a9e8a', eye: '#d8dccb', milky: true, pals: 8, torso: 'shirt', arms: 'reach',
      torsoW: 13, torsoH: 18, legLen: 10, armLen: 9, limb: 4.2, head: 6.6, lean: 0.28, stride: 0.5, drag: 0.55, bob: 1.2, tilt: 0.25, anim: 1.0,
      shirts: ['#55677b', '#7b4a39', '#6a6944', '#7d8088', '#8a8270', '#3f4a3a', '#6b5a6a', '#9a8f80'], pants: ['#363e4c', '#4a3c2d', '#2e3a2e', '#3c3c44', '#504536'], shoes: '#2a2118', hp: 2,
    },
    runner: {
      name: 'Runner', scale: 0.95, skin: '#a9a593', eye: '#ff3b2f', pals: 6, torso: 'tank', arms: 'pump',
      torsoW: 11, torsoH: 17, legLen: 10.5, armLen: 9, limb: 3.4, head: 6.2, lean: 0.55, stride: 0.85, drag: 1.0, bob: 1.6, tilt: 0.1, anim: 1.9,
      shirts: ['#6e2b2b', '#2f3d55', '#5a5a5a', '#7a6a3a'], pants: ['#2c3240', '#3a3a3a', '#4a4030'], shoes: '#1d1d1d', hp: 1.5,
    },
    brute: {
      name: 'Brute', scale: 1.35, skin: '#6f7262', eye: '#ff7a1a', pals: 4, torso: 'bare', arms: 'hang',
      torsoW: 21, torsoH: 19, legLen: 10, armLen: 10, limb: 6.8, head: 6.2, lean: 0.18, stride: 0.35, drag: 0.8, bob: 1.0, tilt: 0.05, anim: 0.7,
      shirts: [null], pants: ['#2f2a24'], shoes: '#1f1a14', hp: 7,
    },
    bloater: {
      name: 'Bloater', scale: 1.2, skin: '#a7a46e', eye: '#e4e8a0', milky: true, pals: 4, torso: 'belly', arms: 'short',
      torsoW: 16, torsoH: 17, legLen: 8, armLen: 8, limb: 4.6, head: 6.0, lean: 0.0, stride: 0.3, drag: 0.7, bob: 0.8, tilt: 0.2, anim: 0.6,
      shirts: ['#4a3a2a'], pants: ['#4a3b2b'], shoes: '#2a2118', hp: 3,
    },
    boss: {
      name: 'Abomination', scale: 1.9, skin: '#8a6a62', eye: '#ff2020', pals: 1, torso: 'boss', arms: 'hang',
      torsoW: 22, torsoH: 20, legLen: 10, armLen: 11, limb: 6.2, head: 6.8, lean: 0.3, stride: 0.3, drag: 0.6, bob: 1.2, tilt: 0.1, anim: 0.55,
      shirts: [null], pants: ['#2a1d1a'], shoes: '#1a1210', hp: 32,
    },
  };

  // Decaying skin tones every individual is blended toward, so no two zombies look alike.
  const SKIN_TONES = ['#b7b5a6', '#8e9884', '#6f6052', '#8a939c', '#b3a676', '#9c8573', '#a0a39a', '#7a6a5e'];
  const HAIR = ['bald', 'short', 'long', 'patchy', 'short', 'long', 'patchy', 'bald'];
  const HAIR_COL = ['#1c1712', '#3a2c1e', '#5a4a3a', '#2a2622', '#6b6258'];
  function mixHex(a, b, t) { const A = rgb(a), B = rgb(b); return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join(''); }
  // A per-individual copy of the variant: own skin, clothes, hair and wound pattern.
  function individual(V, pal) {
    if (!V.pals || V.pals <= 1) return Object.assign({}, V, { hair: V.torso === 'boss' ? 'bald' : 'patchy', hairCol: HAIR_COL[0], seed: 7 });
    return Object.assign({}, V, {
      skin: mixHex(V.skin, SKIN_TONES[pal % SKIN_TONES.length], V.torso === 'bare' ? 0.25 : 0.55), // bare-chested brutes stay darker
      shirts: [V.shirts[pal % V.shirts.length]], pants: [V.pants[(pal * 3 + 1) % V.pants.length]],
      hair: HAIR[(pal * 5 + 2) % HAIR.length], hairCol: HAIR_COL[pal % HAIR_COL.length], seed: pal * 131 + 17,
    });
  }

  // ---------- colour helpers ----------
  function rgb(hex) { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  function sh(hex, f, a = 1) {
    const [r, g, b] = rgb(hex);
    const m = v => Math.max(0, Math.min(255, Math.round(f >= 1 ? v + (255 - v) * (f - 1) : v * f)));
    return `rgba(${m(r)},${m(g)},${m(b)},${a})`;
  }
  function seeded(seed) { let s = seed >>> 0 || 1; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
  const P = (x, y) => ({ x, y });
  const add = (a, ang, len) => P(a.x + Math.sin(ang) * len, a.y + Math.cos(ang) * len); // ang from straight-down toward +x

  // ---------- shaded primitives ----------
  // A rounded "tube" with core, shadow edge and specular highlight — fakes a cylinder.
  function tube(g, pts, w, color, dim = 1) {
    g.lineCap = 'round'; g.lineJoin = 'round';
    const path = () => { g.beginPath(); g.moveTo(pts[0].x, pts[0].y); for (let i = 1; i < pts.length; i++) g.lineTo(pts[i].x, pts[i].y); };
    path(); g.strokeStyle = sh(color, 0.42 * dim); g.lineWidth = w + 0.9; g.stroke();
    path(); g.strokeStyle = sh(color, 0.72 * dim); g.lineWidth = w; g.stroke();
    g.save(); g.translate(-w * 0.12, -w * 0.14);
    path(); g.strokeStyle = sh(color, 1.0 * dim); g.lineWidth = w * 0.62; g.stroke();
    g.translate(-w * 0.1, -w * 0.1);
    path(); g.strokeStyle = sh(color, 1.35, 0.45 * dim); g.lineWidth = w * 0.22; g.stroke();
    g.restore();
  }
  function ball(g, x, y, r, color, dim = 1) {
    const gr = g.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
    gr.addColorStop(0, sh(color, 1.3 * dim)); gr.addColorStop(0.55, sh(color, 0.95 * dim)); gr.addColorStop(1, sh(color, 0.5 * dim));
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
  }
  function stain(g, x, y, r, a = 0.75) {
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, `rgba(95,8,8,${a})`); gr.addColorStop(0.6, `rgba(70,6,6,${a * 0.7})`); gr.addColorStop(1, 'rgba(60,5,5,0)');
    g.fillStyle = gr; g.beginPath(); g.ellipse(x, y, r, r * 0.8, 0.4, 0, TAU); g.fill();
  }

  // ---------- body parts ----------
  function leg(g, V, hip, a, bend, back, pal) {
    const knee = add(hip, a, V.legLen), foot = add(knee, a - bend, V.legLen);
    const dim = back ? 0.68 : 1;
    const pants = V.pants[pal % V.pants.length];
    tube(g, [hip, knee], V.limb * 1.15, pants, dim);
    // torn trouser leg showing skin on the shin
    tube(g, [knee, foot], V.limb * 0.95, (V.torso === 'bare' || V.torso === 'boss') && !back ? V.skin : pants, dim);
    if (V.torso !== 'boss') { // ragged cuff
      g.fillStyle = sh(pants, 0.5 * dim); g.beginPath(); g.ellipse(foot.x - 0.3, foot.y - 2.2, V.limb * 0.6, 1, a - bend, 0, TAU); g.fill();
    }
    // shoe / foot
    const sx = foot.x + 1.6, sy = foot.y - 0.6;
    const gr = g.createLinearGradient(sx, sy - 2, sx, sy + 2);
    const shoe = V.torso === 'boss' ? V.skin : V.shoes;
    gr.addColorStop(0, sh(shoe, 1.4 * dim)); gr.addColorStop(1, sh(shoe, 0.6 * dim));
    g.fillStyle = gr; g.beginPath(); g.ellipse(sx, sy, V.limb * 0.85, V.limb * 0.42, 0, 0, TAU); g.fill();
    if (V.torso === 'boss') { g.fillStyle = sh('#e8dcc0', dim); for (let i = 0; i < 3; i++) { g.beginPath(); g.moveTo(sx + 2 + i, sy - 1); g.lineTo(sx + 5 + i, sy + 0.5); g.lineTo(sx + 2 + i, sy + 1); g.fill(); } }
  }

  function arm(g, V, sh0, t1, t2, back, pal, sleeve) {
    const elbow = add(sh0, t1, V.armLen), hand = add(elbow, t2, V.armLen * 0.95);
    const dim = back ? 0.66 : 1;
    tube(g, [sh0, elbow], V.limb * (V.arms === 'hang' ? 1.15 : 1), sleeve || V.skin, dim);
    tube(g, [elbow, hand], V.limb * 0.88, V.skin, dim);
    if (sleeve) { g.fillStyle = sh(sleeve, 0.5 * dim); g.beginPath(); g.arc(elbow.x, elbow.y, V.limb * 0.55, 0, TAU); g.fill(); }
    // wound on forearm
    if (!back) { g.fillStyle = 'rgba(110,15,15,0.8)'; g.beginPath(); g.ellipse((elbow.x + hand.x) / 2, (elbow.y + hand.y) / 2, V.limb * 0.3, V.limb * 0.18, t2, 0, TAU); g.fill(); }
    // hand with clawed fingers
    const hr = V.limb * (V.arms === 'hang' ? 0.78 : 0.62);
    ball(g, hand.x, hand.y, hr, V.skin, dim);
    g.strokeStyle = sh(V.skin, 0.55 * dim); g.lineWidth = Math.max(0.6, V.limb * 0.22); g.lineCap = 'round';
    for (let i = -1; i <= 1; i++) {
      const fa = t2 + i * 0.35;
      const f1 = add(hand, fa, hr * 0.9), f2 = add(f1, fa + 0.7, hr * 0.8);
      g.beginPath(); g.moveTo(hand.x, hand.y); g.lineTo(f1.x, f1.y); g.lineTo(f2.x, f2.y); g.stroke();
    }
    if (!back) { g.fillStyle = 'rgba(80,8,8,0.55)'; g.beginPath(); g.arc(hand.x + 0.4, hand.y + 0.4, hr * 0.7, 0, TAU); g.fill(); }
    return hand;
  }

  function torso(g, V, hip, lean, pal, w) {
    const tw = V.torsoW, th = V.torsoH, rnd = seeded(pal * 97 + tw * 13 + th);
    g.save(); g.translate(hip.x, hip.y); g.rotate(lean);
    const shirt = V.shirts[pal % V.shirts.length];
    const shape = () => {
      g.beginPath();
      g.moveTo(-tw * 0.42, 1);
      g.lineTo(-tw * 0.5, -th * 0.55);
      g.quadraticCurveTo(-tw * 0.53, -th - 1, -tw * 0.08, -th - 1.2);
      g.lineTo(tw * 0.18, -th - 1.2);
      g.quadraticCurveTo(tw * 0.56, -th, tw * 0.5, -th * 0.55);
      g.lineTo(tw * 0.46, 1);
      const n = 7; // ragged hem
      for (let i = 1; i < n; i++) g.lineTo(tw * 0.46 - (tw * 0.88) * i / n, i % 2 ? 4.2 : 1.2);
      g.closePath();
    };
    if (V.torso === 'belly') {
      // swollen gut
      const cx = tw * 0.22, cy = -th * 0.4, rx = tw * 0.8, ry = th * 0.68;
      const gr = g.createRadialGradient(cx - rx * 0.3, cy - ry * 0.45, 1, cx, cy, rx * 1.05);
      gr.addColorStop(0, sh(V.skin, 1.35)); gr.addColorStop(0.5, sh(V.skin, 0.95)); gr.addColorStop(1, sh(V.skin, 0.45));
      g.fillStyle = gr; g.beginPath(); g.ellipse(cx, cy, rx, ry, 0, 0, TAU); g.fill();
      // stretch marks + veins
      g.strokeStyle = 'rgba(70,90,30,0.45)'; g.lineWidth = 0.5;
      for (let i = 0; i < 6; i++) { g.beginPath(); const a = rnd() * TAU; g.moveTo(cx + Math.cos(a) * rx * 0.3, cy + Math.sin(a) * ry * 0.3); g.quadraticCurveTo(cx + Math.cos(a + 0.3) * rx * 0.7, cy + Math.sin(a + 0.3) * ry * 0.7, cx + Math.cos(a) * rx * 0.95, cy + Math.sin(a) * ry * 0.95); g.stroke(); }
      // pustules
      for (let i = 0; i < 7; i++) {
        const a = rnd() * TAU, d = rnd() * 0.75, px = cx + Math.cos(a) * rx * d, py = cy + Math.sin(a) * ry * d, r = 1 + rnd() * 1.6;
        g.fillStyle = 'rgba(70,60,0,0.55)'; g.beginPath(); g.arc(px, py, r + 0.5, 0, TAU); g.fill();
        ball(g, px, py, r, '#d9d46a');
        g.fillStyle = 'rgba(255,255,230,0.8)'; g.beginPath(); g.arc(px - r * 0.35, py - r * 0.35, r * 0.25, 0, TAU); g.fill();
      }
      // stitched wound
      g.strokeStyle = 'rgba(90,10,10,0.9)'; g.lineWidth = 0.8;
      g.beginPath(); g.moveTo(cx - 3, cy + 3); g.lineTo(cx + 4, cy - 1); g.stroke();
      g.strokeStyle = '#2a2018'; g.lineWidth = 0.4;
      for (let i = 0; i < 4; i++) { const sx = cx - 2.5 + i * 2, sy = cy + 2.6 - i * 1.1; g.beginPath(); g.moveTo(sx - 0.6, sy - 1); g.lineTo(sx + 0.6, sy + 1); g.stroke(); }
      // vest strap remains
      g.fillStyle = sh(shirt, 0.8); g.fillRect(-tw * 0.5, -th - 0.5, 3, th * 0.7);
      g.fillStyle = sh(V.pants[0], 0.9); g.fillRect(-tw * 0.4, -1, tw * 0.95, 3);
      g.restore(); return;
    }
    shape();
    const isSkin = V.torso === 'bare' || V.torso === 'boss';
    const base = isSkin ? V.skin : shirt;
    let gr = g.createLinearGradient(-tw / 2, 0, tw / 2, 0);
    gr.addColorStop(0, sh(base, 0.5)); gr.addColorStop(0.35, sh(base, 0.9)); gr.addColorStop(0.75, sh(base, 1.08)); gr.addColorStop(1, sh(base, 1.3));
    g.fillStyle = gr; g.fill();
    g.save(); shape(); g.clip();
    gr = g.createLinearGradient(0, -th, 0, 4); gr.addColorStop(0, 'rgba(255,255,255,0.1)'); gr.addColorStop(1, 'rgba(0,0,0,0.35)');
    g.fillStyle = gr; g.fillRect(-tw, -th - 2, tw * 2, th + 8);
    if (isSkin) {
      // muscle definition
      g.strokeStyle = sh(V.skin, 0.55, 0.8); g.lineWidth = 0.7;
      g.beginPath(); g.moveTo(-tw * 0.1, -th * 0.72); g.quadraticCurveTo(tw * 0.2, -th * 0.55, tw * 0.45, -th * 0.68); g.stroke();
      for (let i = 0; i < 3; i++) { g.beginPath(); g.moveTo(tw * 0.05, -th * (0.45 - i * 0.13)); g.lineTo(tw * 0.38, -th * (0.45 - i * 0.13)); g.stroke(); }
      g.beginPath(); g.moveTo(tw * 0.22, -th * 0.5); g.lineTo(tw * 0.22, -th * 0.05); g.stroke();
      // veins
      g.strokeStyle = 'rgba(40,60,50,0.6)'; g.lineWidth = 0.45;
      for (let i = 0; i < 4; i++) { g.beginPath(); let x = -tw * 0.4 + rnd() * tw * 0.6, y = -th * rnd(); g.moveTo(x, y); for (let k = 0; k < 3; k++) { x += 1.5 + rnd() * 2; y += (rnd() - 0.5) * 3; g.lineTo(x, y); } g.stroke(); }
      // scars
      g.strokeStyle = 'rgba(140,30,30,0.85)'; g.lineWidth = 0.9;
      g.beginPath(); g.moveTo(-tw * 0.2, -th * 0.85); g.lineTo(tw * 0.15, -th * 0.35); g.stroke();
      if (V.torso === 'boss') {
        // exposed ribcage
        g.fillStyle = 'rgba(60,10,12,0.95)'; g.beginPath(); g.ellipse(tw * 0.12, -th * 0.5, tw * 0.22, th * 0.22, 0.2, 0, TAU); g.fill();
        g.strokeStyle = '#e8dcc0'; g.lineWidth = 1.1;
        for (let i = 0; i < 4; i++) { g.beginPath(); g.arc(tw * 0.0, -th * (0.62 - i * 0.08), tw * 0.22, -0.5, 0.7); g.stroke(); }
      }
    } else {
      // collar, stains, tears
      g.strokeStyle = sh(base, 0.45); g.lineWidth = 1; g.beginPath(); g.arc(tw * 0.18, -th - 1, 3.2, 0.2, Math.PI - 0.2); g.stroke();
      for (let i = 0; i < 3; i++) stain(g, (rnd() - 0.3) * tw * 0.8, -th * (0.2 + rnd() * 0.7), 2 + rnd() * 3.5);
      // tear showing rotten skin & ribs
      const hx = tw * (0.05 + rnd() * 0.2), hy = -th * (0.35 + rnd() * 0.2);
      g.fillStyle = sh(V.skin, 0.75); g.beginPath();
      g.moveTo(hx - 3, hy - 2); g.lineTo(hx + 1, hy - 3.5); g.lineTo(hx + 3.5, hy - 1); g.lineTo(hx + 2, hy + 2.5); g.lineTo(hx - 2.5, hy + 2); g.closePath(); g.fill();
      g.strokeStyle = sh(V.skin, 0.45); g.lineWidth = 0.5;
      for (let i = 0; i < 3; i++) { g.beginPath(); g.moveTo(hx - 2, hy - 1.5 + i * 1.4); g.lineTo(hx + 2.5, hy - 1.2 + i * 1.4); g.stroke(); }
      // blood soaked down from the neck, and grime toward the hem
      const bs = g.createLinearGradient(0, -th - 1, 0, -th * 0.3);
      bs.addColorStop(0, 'rgba(85,10,10,0.75)'); bs.addColorStop(1, 'rgba(85,10,10,0)');
      g.fillStyle = bs; g.beginPath(); g.ellipse(tw * 0.15, -th * 0.8, tw * 0.32, th * 0.35, 0.1, 0, TAU); g.fill();
      g.strokeStyle = 'rgba(80,8,8,0.6)'; g.lineWidth = 0.9;
      for (let i = 0; i < 3; i++) { const dx = tw * (0.02 + i * 0.12); g.beginPath(); g.moveTo(dx, -th * 0.6); g.lineTo(dx + 0.3, -th * (0.25 + rnd() * 0.2)); g.stroke(); }
      const dirt = g.createLinearGradient(0, -th * 0.4, 0, 4); dirt.addColorStop(0, 'rgba(40,30,20,0)'); dirt.addColorStop(1, 'rgba(40,30,20,0.45)');
      g.fillStyle = dirt; g.fillRect(-tw, -th * 0.4, tw * 2, th * 0.4 + 5);
      if (V.torso === 'tank') { // bare shoulders on a tank top
        g.fillStyle = sh(V.skin, 0.9); g.beginPath(); g.ellipse(-tw * 0.1, -th - 0.5, tw * 0.25, 2.4, 0, 0, TAU); g.fill();
      }
    }
    // belt
    g.fillStyle = sh(V.pants[pal % V.pants.length], 0.8); g.fillRect(-tw * 0.5, -1.2, tw, 3);
    g.fillStyle = '#8c7a4a'; g.fillRect(tw * 0.25, -0.9, 1.8, 2.4);
    g.restore();
    shape(); g.strokeStyle = 'rgba(0,0,0,0.45)'; g.lineWidth = 0.7; g.stroke();
    if (V.torso === 'boss') {
      // bone spikes tearing out of the back
      for (let i = 0; i < 4; i++) {
        const by = -th * (0.25 + i * 0.2), bx = -tw * 0.45, len = 7 + i * 1.5 + rnd() * 3, ang = -2.3 + i * 0.12;
        const tip = P(bx + Math.cos(ang) * len, by + Math.sin(ang) * len);
        const sg = g.createLinearGradient(bx, by, tip.x, tip.y); sg.addColorStop(0, '#6e3a34'); sg.addColorStop(0.3, '#d9ccae'); sg.addColorStop(1, '#fff6e0');
        g.fillStyle = sg; g.beginPath(); g.moveTo(bx, by - 1.6); g.lineTo(tip.x, tip.y); g.lineTo(bx + 0.5, by + 1.6); g.closePath(); g.fill();
      }
      // pulsing tumour on shoulder
      ball(g, tw * 0.15, -th - 0.5, 4.2, '#b4605a');
      ball(g, tw * 0.32, -th + 2, 2.6, '#c06a60');
    }
    g.restore();
  }

  function head(g, V, c, tilt, eyes, atk, w) {
    const r = V.head;
    g.save(); g.translate(c.x, c.y); g.rotate(tilt);
    // back of skull hair
    ball(g, 0, 0, r, V.skin);
    const hr = seeded(V.seed || 3), hc = V.hairCol || '#19140f';
    // mottled, bruised skin
    for (let i = 0; i < 4; i++) { const bx = (hr() - 0.4) * r * 1.4, by = (hr() - 0.5) * r * 1.4; const bg = g.createRadialGradient(bx, by, 0, bx, by, r * (0.25 + hr() * 0.3)); bg.addColorStop(0, i % 2 ? 'rgba(80,60,90,0.35)' : 'rgba(60,70,40,0.3)'); bg.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = bg; g.beginPath(); g.arc(bx, by, r * 0.6, 0, TAU); g.fill(); }
    const hair = V.hair || 'patchy';
    if (hair !== 'bald') {
      g.fillStyle = sh(hc, 1, 0.92);
      if (hair === 'short') { g.beginPath(); g.ellipse(-r * 0.2, -r * 0.5, r * 0.85, r * 0.55, -0.25, Math.PI * 0.95, Math.PI * 2.05); g.fill(); }
      else { g.beginPath(); g.ellipse(-r * 0.35, -r * 0.55, r * 0.6, r * 0.38, -0.4, 0, TAU); g.fill(); }
      g.strokeStyle = sh(hc, 1, 0.85); g.lineWidth = hair === 'long' ? 0.8 : 0.5;
      const n = hair === 'long' ? 7 : hair === 'patchy' ? 3 : 4, len = hair === 'long' ? 1.4 : 0.4;
      for (let i = 0; i < n; i++) { g.beginPath(); g.moveTo(-r * 0.7 + i * r * 0.18, -r * 0.65); g.quadraticCurveTo(-r * (0.95 - i * 0.05), -r * 0.1, -r * (0.75 - i * 0.12) - hr() * 0.8, r * (0.2 + len * 0.6)); g.stroke(); }
      if (hair === 'patchy') { g.fillStyle = sh(V.skin, 0.8, 0.9); g.beginPath(); g.ellipse(-r * 0.2, -r * 0.7, r * 0.22, r * 0.14, 0.2, 0, TAU); g.fill(); }
    }
    // ear
    g.fillStyle = sh(V.skin, 0.7); g.beginPath(); g.ellipse(-r * 0.12, r * 0.05, r * 0.2, r * 0.3, 0, 0, TAU); g.fill();
    // sunken cheek shadow
    g.fillStyle = sh(V.skin, 0.55, 0.6); g.beginPath(); g.ellipse(r * 0.35, r * 0.25, r * 0.32, r * 0.22, 0.3, 0, TAU); g.fill();
    // open, hanging jaw
    const jaw = atk ? 0.35 + Math.abs(Math.sin(w)) * 0.3 : 0.22 + Math.abs(Math.sin(w * 0.5)) * 0.12;
    g.fillStyle = '#2a0c0c'; g.beginPath(); g.ellipse(r * 0.62, r * 0.42, r * 0.3, r * jaw + 0.3, 0.15, 0, TAU); g.fill();
    g.fillStyle = '#d8d0b0';
    for (let i = 0; i < 3; i++) g.fillRect(r * (0.42 + i * 0.13), r * (0.42 - jaw * 0.8), r * 0.08, r * 0.14);
    g.fillStyle = 'rgba(120,10,10,0.9)'; g.beginPath(); g.ellipse(r * 0.7, r * (0.55 + jaw * 0.6), r * 0.12, r * 0.25, 0, 0, TAU); g.fill(); // drool of blood
    // dried blood smeared around the mouth and running down the chin
    g.fillStyle = 'rgba(70,8,8,0.55)'; g.beginPath(); g.ellipse(r * 0.6, r * 0.55, r * 0.42, r * 0.3, 0.2, 0, TAU); g.fill();
    g.strokeStyle = 'rgba(90,10,10,0.75)'; g.lineWidth = r * 0.09; g.lineCap = 'round';
    for (let i = 0; i < 2; i++) { const dx = r * (0.5 + i * 0.18); g.beginPath(); g.moveTo(dx, r * 0.7); g.lineTo(dx - r * 0.05, r * (1.05 + hr() * 0.35)); g.stroke(); }
    // brow & eye socket
    g.fillStyle = sh(V.skin, 0.35); g.beginPath(); g.ellipse(r * 0.5, -r * 0.12, r * 0.26, r * 0.22, 0, 0, TAU); g.fill();
    const eyePts = V.torso === 'boss' ? [[0.52, -0.12, 0.13], [0.2, -0.45, 0.09], [0.62, 0.12, 0.07]] : [[0.52, -0.12, 0.13]];
    for (const [ex, ey, er] of eyePts) {
      const m = g.getTransform(), p = m.transformPoint(new DOMPoint(r * ex, r * ey)), scale = Math.hypot(m.a, m.b);
      eyes.push({ x: p.x, y: p.y, r: r * er * scale, color: V.eye });
      if (V.milky) { g.fillStyle = 'rgba(20,10,10,0.6)'; g.beginPath(); g.arc(r * ex, r * ey, r * er * 1.35, 0, TAU); g.fill(); glowEye(g, r * ex, r * ey, r * er, V.eye, r * er * scale * 2.5); }
      else glowEye(g, r * ex, r * ey, r * er, V.eye, r * er * scale * 5);
    }
    // head wound
    g.fillStyle = 'rgba(120,15,15,0.85)'; g.beginPath(); g.ellipse(r * 0.1, -r * 0.75, r * 0.25, r * 0.12, 0.3, 0, TAU); g.fill();
    g.fillStyle = 'rgba(230,210,190,0.7)'; g.beginPath(); g.arc(r * 0.12, -r * 0.76, r * 0.07, 0, TAU); g.fill();
    g.restore();
  }
  function glowEye(g, x, y, r, color, blurPx) {
    g.save();
    g.shadowColor = color; g.shadowBlur = blurPx;
    g.fillStyle = color; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
    g.shadowBlur = 0; g.fillStyle = 'rgba(255,255,230,0.95)'; g.beginPath(); g.arc(x + r * 0.2, y - r * 0.2, r * 0.38, 0, TAU); g.fill();
    g.restore();
  }

  // ---------- full figure ----------
  function drawFigure(g, V, pal, mode, p, eyes) {
    const w = p * TAU, atk = mode === 'attack';
    const bob = atk ? 0 : -Math.abs(Math.sin(w)) * V.bob;
    const lean = V.lean + (atk ? 0.2 + Math.sin(w) * 0.1 : Math.sin(w * 2) * 0.03);
    const lunge = atk ? Math.sin(w) * 1.6 : 0;
    const hip = P(lunge, -V.legLen * 2 + bob);
    const swing = atk ? 0 : Math.sin(w) * V.stride;
    const aF = atk ? 0.32 : swing, aB = atk ? -0.28 : -swing;
    const bF = atk ? 0.35 : 0.1 + Math.max(0, Math.cos(w)) * 0.9;
    const bB = atk ? 0.15 : (0.1 + Math.max(0, -Math.cos(w)) * 0.9) * V.drag;
    const TH = V.torsoH;
    const shoulder = P(hip.x + Math.sin(lean) * TH, hip.y - Math.cos(lean) * TH + 1.5);
    const shoulderB = P(shoulder.x - 2.2, shoulder.y + 0.5);
    // arm angles
    let fa1, fa2, ba1, ba2;
    if (atk) {
      fa1 = 1.4 + Math.sin(w) * 0.5; fa2 = fa1 + 0.15 - Math.sin(w) * 0.35; // clawing swipe
      ba1 = 1.2 - Math.sin(w) * 0.4; ba2 = ba1 + 0.25;
    } else if (V.arms === 'reach') {
      fa1 = 1.3 + Math.sin(w) * 0.08; fa2 = 1.48 + Math.sin(w + 1) * 0.1;
      ba1 = 1.1 + Math.sin(w + 1.5) * 0.12; ba2 = 1.3;
    } else if (V.arms === 'pump') {
      fa1 = -Math.sin(w) * 0.95; fa2 = fa1 + 1.35;
      ba1 = Math.sin(w) * 0.95; ba2 = ba1 + 1.35;
    } else if (V.arms === 'hang') {
      fa1 = 0.28 + Math.sin(w) * 0.3; fa2 = fa1 + 0.25;
      ba1 = 0.12 - Math.sin(w) * 0.3; ba2 = ba1 + 0.2;
    } else { // short
      fa1 = 1.0 + Math.sin(w) * 0.15; fa2 = fa1 + 0.35;
      ba1 = 0.8 - Math.sin(w) * 0.15; ba2 = ba1 + 0.3;
    }
    const shirt = V.shirts[pal % V.shirts.length];
    const sleeve = V.torso === 'shirt' ? shirt : null;
    // back limbs
    arm(g, V, shoulderB, ba1, ba2, true, pal, sleeve);
    leg(g, V, P(hip.x - 1.5, hip.y), aB, bB, true, pal);
    // body
    torso(g, V, hip, lean, pal, w);
    leg(g, V, P(hip.x + 1, hip.y), aF, bF, false, pal);
    // neck + head (hunched forward)
    const hd = V.head, hunch = V.arms === 'pump' ? 1.5 : 2.5;
    const hc = P(shoulder.x + Math.sin(lean) * (hd + 1) + Math.cos(lean) * hunch, shoulder.y - Math.cos(lean) * (hd + 1) + Math.sin(lean) * hunch + 1.5);
    tube(g, [P(shoulder.x + 0.5, shoulder.y + 1), P(hc.x - 1, hc.y + hd * 0.4)], V.limb * 0.95, V.skin, 0.9);
    const tilt = V.tilt + (atk ? Math.sin(w) * 0.2 : Math.sin(w * 0.5 + 0.3) * 0.12);
    head(g, V, hc, tilt, eyes, atk, w);
    // front arm last
    arm(g, V, shoulder, fa1, fa2, false, pal, sleeve);
  }

  // Weathering pass over the finished figure: darker toward the feet, plus grit and dried-blood flecks.
  function grime(g, c, V) {
    g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'source-atop';
    const dk = g.createLinearGradient(0, c.height * 0.35, 0, c.height); dk.addColorStop(0, 'rgba(25,20,15,0)'); dk.addColorStop(1, 'rgba(25,20,15,0.4)');
    g.fillStyle = dk; g.fillRect(0, 0, c.width, c.height);
    const r = seeded((V.seed || 5) * 7 + c.width), n = Math.round(c.width * c.height / 90), px = Math.max(1, c.width / 96);
    for (let i = 0; i < n; i++) { g.fillStyle = r() < 0.75 ? `rgba(20,15,10,${0.15 + r() * 0.2})` : `rgba(90,10,10,${0.25 + r() * 0.3})`; g.fillRect(r() * c.width, r() * c.height, px, px); }
    g.restore();
  }

  // ---------- cache ----------
  const cache = new Map();
  function get(variant, pal, mode, frame, tint, k) {
    const V0 = VARIANTS[variant];
    pal = pal % (V0.pals || 1);
    const V = individual(V0, pal);
    const kq = Math.round(k * 20) / 20;
    const key = `${variant}|${pal}|${mode}|${frame}|${tint ? 1 : 0}|${kq}`;
    let s = cache.get(key);
    if (s) return s;
    const vs = V.scale, c = document.createElement('canvas');
    c.width = Math.ceil(BOX.w * vs * kq); c.height = Math.ceil(BOX.h * vs * kq);
    const g = c.getContext('2d');
    g.translate(BOX.ax * vs * kq, BOX.ay * vs * kq); g.scale(vs * kq, vs * kq);
    const eyes = [];
    drawFigure(g, V, 0, mode, frame / FRAMES[mode], eyes);
    grime(g, c, V);
    if (tint) { // moonlight: cool, darker body; eyes re-lit on top so they glow in the dark
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalCompositeOperation = 'source-atop';
      g.fillStyle = 'rgba(20,30,70,0.34)'; g.fillRect(0, 0, c.width, c.height);
      g.globalCompositeOperation = 'source-over';
      for (const e of eyes) glowEye(g, e.x, e.y, e.r * 1.15, e.color, e.r * 7);
    }
    s = { canvas: c, w: BOX.w * vs, h: BOX.h * vs, ax: BOX.ax * vs, ay: BOX.ay * vs };
    cache.set(key, s);
    if (cache.size > 1200) cache.delete(cache.keys().next().value);
    return s;
  }
  // draw a monster with its feet at (x, y); u = screen px per unit; face = 1 right / -1 left
  function draw(ctx, variant, pal, mode, phase, x, y, u, face, tint, dpr, rot = 0) {
    const n = FRAMES[mode], frame = Math.floor(((phase % 1) + 1) % 1 * n) % n;
    const s = get(variant, pal, mode, frame, tint, u * dpr);
    ctx.save(); ctx.translate(x, y);
    if (rot) ctx.rotate(rot);
    ctx.scale(face, 1);
    ctx.drawImage(s.canvas, -s.ax * u, -s.ay * u, s.w * u, s.h * u);
    ctx.restore();
  }
  function clear() { cache.clear(); warmAt = 0; }
  // Pre-render night frames a few at a time (called during the day) so the first big horde doesn't stutter.
  let warmList = null, warmAt = 0;
  function warm(n, k) {
    if (!warmList) { warmList = []; for (const v in VARIANTS) for (let p = 0; p < (VARIANTS[v].pals || 1); p++) for (const m in FRAMES) for (let f = 0; f < FRAMES[m]; f++) warmList.push([v, p, m, f]); }
    for (let i = 0; i < n && warmAt < warmList.length; i++, warmAt++) { const [v, p, m, f] = warmList[warmAt]; get(v, p, m, f, true, k); }
  }

  return { VARIANTS, FRAMES, draw, get, clear, warm };
})();
