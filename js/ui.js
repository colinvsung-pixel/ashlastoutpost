// ============================================================
//  Ashfall: Last Outpost — DOM user interface
// ============================================================

const UI = (() => {
  const $ = s => document.querySelector(s);
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  let current = null; // { render: fn, auto: bool }
  const api = { selectedTile: null };

  // ---------- Toasts / log ----------
  api.toast = (msg, kind = 'info') => {
    if (kind === 'bad') Sound.play('error');
    const t = el('div', 'toast ' + kind, msg);
    $('#toasts').appendChild(t);
    setTimeout(() => t.classList.add('out'), 2600);
    setTimeout(() => t.remove(), 3100);
  };
  api.onLog = (text, kind) => {
    const box = $('#ticker'); if (!box) return;
    const line = el('div', 'tick ' + kind, text);
    box.prepend(line);
    while (box.children.length > 5) box.lastChild.remove();
    if (current && current.auto) setTimeout(() => current && current.auto && current.render(), 0);
  };

  // ---------- Modal ----------
  function open(title, renderFn, auto = false) {
    current = { title, render: () => { $('#modal-title').innerHTML = title; const body = $('#modal-body'); body.innerHTML = ''; renderFn(body); liveUpdate(); }, auto };
    if ($('#modal').classList.contains('hidden')) Sound.play('open');
    $('#modal').classList.remove('hidden');
    current.render();
  }
  function close() { if (current) Sound.play('close'); current = null; api.selectedTile = null; $('#modal').classList.add('hidden'); if (api.minigameHold) { api.minigameHold = false; Game.setHeld(false); } }
  api.close = close;
  function rerender() { if (current) current.render(); }

  function costHTML(cost) {
    return `<span class="cost" data-cost='${JSON.stringify(cost)}'>` + Object.keys(cost).map(r => `<span class="c" data-r="${r}">${RES_ICON[r]} ${fmt(cost[r])}</span>`).join('') + '</span>';
  }
  function btn(label, onClick, cls = '', cost) {
    const b = el('button', 'btn ' + cls, label);
    if (cost) b.dataset.cost = JSON.stringify(cost);
    b.onclick = e => { e.stopPropagation(); onClick(); };
    return b;
  }

  // ---------- Tap routing ----------
  api.handleTap = t => {
    if (api.moving) {
      if (t.kind !== 'tile') return;
      const b = api.moving;
      if (b.x === t.x && b.y === t.y) return endMove();
      if (relocateBuilding(b, t.x, t.y)) { api.toast(`${BLD[b.type].name} moved.`, 'good'); endMove(); }
      return;
    }
    if (t.kind === 'tile') {
      const b = buildingAt(t.x, t.y);
      if (b) { api.selectedTile = { x: b.x, y: b.y, w: BLD[b.type].size || 1 }; return buildingPanel(b); }
      api.selectedTile = { x: t.x, y: t.y };
      if (S.rubble.includes(t.x + ',' + t.y)) return rubblePanel(t.x, t.y);
      return buildMenu(t.x, t.y);
    }
    if (t.kind === 'node') return nodePanel(t.node);
    if (t.kind === 'base') { switchView('base'); }
  };

  // ---------- Build menu ----------
  function buildMenu(x, y, highlight) {
    open('🔨 Construct', body => {
      body.appendChild(el('p', 'muted', `Builders: ${BUILDER_COUNT - activeJobs()}/${BUILDER_COUNT} free · Tile (${x + 1}, ${y + 1})`));
      const grid = el('div', 'card-grid');
      for (const type of BUILD_ORDER) {
        const d = BLD[type], c = costFor(type, 0);
        const locked = hq() < d.unlock, full = countType(type) >= maxCountFor(type);
        const card = el('div', 'card build-card' + (locked || full ? ' locked' : '') + (type === highlight ? ' hint' : ''));
        card.innerHTML = `<div class="big-icon">${d.icon}</div><div class="card-title">${d.name}</div>
          <div class="muted small">${d.desc}</div>
          <div class="small">${locked ? `🔒 Command Center Lv.${d.unlock}` : `Built ${countType(type)}/${maxCountFor(type)}${maxCountFor(type) < d.max ? ` <span class="muted">(max ${d.max})</span>` : ''}`}</div>
          <div class="row">${costHTML(c)}<span class="muted small">⏱ ${fmtTime(timeFor(type, 0))}</span></div>`;
        if (!locked && !full) card.onclick = () => { const b = placeBuilding(type, x, y); if (b) close(); };
        grid.appendChild(card);
      }
      body.appendChild(grid);
    });
  }

  function rubblePanel(x, y) {
    open('🪨 Rubble', body => {
      body.appendChild(el('p', null, 'Collapsed debris and wrecked vehicles. Clear it to expand the outpost. You might find scrap metal.'));
      const c = clearRubbleCost();
      const row = el('div', 'row'); row.innerHTML = costHTML(c);
      row.appendChild(btn('Clear Rubble', () => { clearRubble(x, y); if (!S.rubble.includes(x + ',' + y)) close(); }, 'primary', c));
      body.appendChild(row);
    });
  }

  // ---------- Building panel ----------
  function statLines(b, L) {
    const d = BLD[b.type], out = [];
    if (L <= 0) return out;
    if (d.prod) for (const r in d.prod) out.push(`${RES_ICON[r]} ${(d.prod[r] * L * Math.pow(1.12, L - 1) * prodMult(r) * 60).toFixed(0)}/min`);
    if (d.def) out.push(`🛡️ Defense ${Math.floor(d.def * L * Math.pow(1.15, L - 1))}`);
    const ts = typeof towerStats === 'function' && towerStats(b.type, L);
    if (ts) out.push(`🎯 ${ts.label}: range ${ts.range.toFixed(1)} tiles · dmg ${ts.dmg.toFixed(1)}${ts.cd ? ` · every ${ts.cd.toFixed(1)}s` : ''}${ts.burst ? ` ×${ts.burst}` : ''}`);
    if (b.type === 'shelter') out.push(`👥 +${8 * L} survivor capacity`);
    if (b.type === 'barracks') out.push(`🪖 Troop capacity ${15 + 20 * L}`);
    if (b.type === 'clinic') out.push(`🛏️ ${15 * L} beds · heals ${L}/4s`);
    if (b.type === 'warehouse') out.push(`📦 +${fmt(1500 * Math.pow(1.5, L - 1))} storage`);
    if (b.type === 'workshop') out.push(`🔬 Tech level cap ${L}`);
    if (b.type === 'hq') out.push(`📦 Storage ${fmt(1000 * Math.pow(1.5, L - 1))} · Hero cap Lv.${L * 5}`);
    return out;
  }
  function buildingPanel(b) {
    const d = BLD[b.type];
    open(`${d.icon} ${d.name} <span class="lv">Lv.${b.level}</span>`, body => {
      body.appendChild(el('p', 'muted', d.desc));
      if (b.job) {
        const j = b.job;
        const box = el('div', 'job');
        box.innerHTML = `<div>${b.level === 0 ? 'Under construction' : `Upgrading to Lv.${b.level + 1}`} · <b data-end="${j.end}"></b></div><div class="bar"><div class="fill" data-end-bar="${j.end}" data-total="${j.total}"></div></div>`;
        const fb = btn('⚡ Free Speed-up', () => { speedUpFree(b); rerender(); }, 'good small-btn');
        fb.dataset.freeEnd = j.end;
        box.appendChild(fb);
        if (S.haste > 0) box.appendChild(btn(`⚡ Use Haste — finish now (${S.haste} left)`, () => { if (useHaste(b)) { Sound.play('levelup'); api.toast(`⚡ ${d.name} finished instantly!`, 'good'); } rerender(); }, 'primary small-btn'));
        body.appendChild(box);
      }
      const cur = statLines(b, b.level), nxt = statLines(b, b.level + 1);
      const maxL = b.type === 'hq' ? d.maxLevel : hq();
      const stats = el('div', 'stats');
      stats.innerHTML = `<div><div class="muted small">Current</div>${cur.map(s => `<div>${s}</div>`).join('') || '<div class="muted">—</div>'}</div>
        ${b.level < (b.type === 'hq' ? d.maxLevel : 99) ? `<div class="arrow">➜</div><div><div class="muted small">Lv.${b.level + 1}</div>${nxt.map(s => `<div class="up">${s}</div>`).join('')}</div>` : ''}`;
      body.appendChild(stats);
      if (d.prod && b.level > 0) {
        const r = buildingRate(b), k = Object.keys(r)[0];
        const p = el('div', 'row');
        const full = S.res[k] >= storageCap();
        p.innerHTML = full
          ? `<span class="warn">📦 Storage full — ${RES_ICON[k]} waits here (<b>${fmt(b.buffer[k] || 0)}</b> / ${fmt(bufferMax(b)[k])}). Spend some, or build a Warehouse.</span>`
          : `<span>Producing ${RES_ICON[k]} <b>${fmt(r[k] * 60)}</b>/min · collected automatically</span>`;
        body.appendChild(p);
      }
      if (!b.job) {
        const c = costFor(b.type, b.level);
        const up = el('div', 'upgrade');
        let note = '';
        if (b.level >= maxL) note = b.type === 'hq' ? 'Max level' : `Requires Command Center Lv.${b.level + 1}`;
        if (b.type === 'hq') { const req = hqRequirement(); if (req && !req.ok) note = `Requires ${req.text}`; }
        up.innerHTML = `<div class="row"><b>Upgrade to Lv.${b.level + 1}</b><span class="muted small">⏱ ${fmtTime(timeFor(b.type, b.level))}</span></div>`;
        const r2 = el('div', 'row'); r2.innerHTML = costHTML(c);
        if (note) r2.appendChild(el('span', 'warn', note));
        else r2.appendChild(btn('⬆ Upgrade', () => { upgradeBuilding(b); rerender(); }, 'primary', c));
        up.appendChild(r2);
        body.appendChild(up);
      }
      // special actions
      if (b.type === 'barracks' && b.level > 0) body.appendChild(btn('🪖 Train Troops', armyPanel, 'wide'));
      if (b.type === 'workshop' && b.level > 0) body.appendChild(btn('🔬 Research', researchPanel, 'wide'));
      if (b.type === 'hq') {
        const info = el('div', 'muted small');
        info.innerHTML = `Defense power: <b>${fmt(defensePower())}</b> · Tonight's horde: ~<b>${fmt(tonightHorde())}</b>`;
        body.appendChild(info);
      }
      if (b.type === 'clinic') body.appendChild(el('p', null, `🤕 Wounded: <b>${S.wounded}</b> / ${woundedCap()}`));
      // relocate
      const mv = el('div', 'demolish');
      mv.innerHTML = '<span class="muted small">Relocate — free and instant</span>';
      mv.appendChild(btn('↔ Move', () => startMove(b), 'small-btn'));
      body.appendChild(mv);
      // demolish
      if (b.type !== 'hq') {
        const dem = el('div', 'demolish');
        const refund = demolishRefund(b);
        dem.innerHTML = `<span class="muted small">${b.job ? 'Cancel & demolish' : 'Demolish'} — salvage 50%: ${costStr(refund) || 'nothing'}</span>`;
        dem.appendChild(btn('🧨 Demolish', () => {
          const block = demolishBlocker(b);
          if (block) return api.toast(block, 'bad');
          const warn = demolishWarnings(b);
          const msg = `Demolish ${d.name} Lv.${b.level}?\n\nYou get back: ${costStr(refund) || 'nothing'}` + (warn.length ? `\n\n⚠ ${warn.join('\n⚠ ')}` : '') + '\n\nThis cannot be undone.';
          if (!confirm(msg)) return;
          if (demolishBuilding(b)) close();
        }, 'danger small-btn'));
        body.appendChild(dem);
      }
    }, true);
  }

  // ---------- Army ----------
  function armyPanel() {
    open('🪖 Army', body => {
      const ht = homeTroops();
      body.appendChild(el('p', null, `Troops: <b>${totalTroops()}</b> / ${troopCap()} · Survivors available: <b>${S.survivors}</b> · Wounded: <b>${S.wounded}</b>${clinicLevel() ? '' : ' <span class="warn">(no Clinic — wounded die)</span>'}`));
      if (S.trainJob) {
        const j = S.trainJob, t = TROOPS.find(x => x.key === j.tier);
        const box = el('div', 'job');
        box.innerHTML = `<div>Training ${j.count} × ${t.icon} ${t.name} · <b data-end="${j.end}"></b></div><div class="bar"><div class="fill" data-end-bar="${j.end}" data-total="${j.total}"></div></div>`;
        body.appendChild(box);
      }
      for (const t of TROOPS) {
        const card = el('div', 'card troop-card' + (barracksLevel() < t.req ? ' locked' : ''));
        card.innerHTML = `<div class="big-icon">${t.icon}</div>
          <div class="grow"><div class="card-title">${t.name} <span class="muted small">Power ${troopPower(t.key).toFixed(1)}</span></div>
          <div class="small">Owned: <b>${S.troops[t.key]}</b> (home ${ht[t.key]}) · each ${costHTML(t.cost)} 👥1 · ⏱${t.time}s</div></div>`;
        if (barracksLevel() >= t.req) {
          const mx = maxTrainable(t.key);
          const ctl = el('div', 'train-ctl');
          const sl = el('input'); sl.type = 'range'; sl.min = 0; sl.max = mx; sl.value = Math.min(10, mx);
          const lab = el('span', 'small', sl.value);
          sl.oninput = () => lab.textContent = sl.value;
          ctl.append(sl, lab, btn('Train', () => { trainTroops(t.key, +sl.value); rerender(); }, 'primary small-btn'));
          if (S.trainJob || mx === 0) ctl.querySelector('button').disabled = true;
          card.appendChild(ctl);
        } else card.appendChild(el('div', 'warn small', `🔒 Barracks Lv.${t.req}`));
        body.appendChild(card);
      }
      if (!barracksLevel()) body.appendChild(el('p', 'warn', 'Build a Barracks to train troops.'));
    });
  }

  // ---------- Research ----------
  function researchPanel() {
    open('🔬 Research', body => {
      if (!workshopLevel()) { body.appendChild(el('p', 'warn', 'Build a Workshop (Command Center Lv.3) to unlock research.')); return; }
      if (S.researchJob) {
        const j = S.researchJob;
        const box = el('div', 'job');
        box.innerHTML = `<div>${TECHS[j.key].icon} ${TECHS[j.key].name} Lv.${S.research[j.key] + 1} · <b data-end="${j.end}"></b></div><div class="bar"><div class="fill" data-end-bar="${j.end}" data-total="${j.total}"></div></div>`;
        body.appendChild(box);
      }
      const grid = el('div', 'card-grid');
      for (const k in TECHS) {
        const t = TECHS[k], L = S.research[k];
        const card = el('div', 'card');
        card.innerHTML = `<div class="big-icon">${t.icon}</div><div class="card-title">${t.name} <span class="lv">${L}/${t.max}</span></div><div class="muted small">${t.desc}</div>`;
        if (L < t.max) {
          const c = techCost(k);
          const row = el('div', 'row'); row.innerHTML = costHTML(c) + `<span class="muted small">⏱${fmtTime(techTime(k))}</span>`;
          card.appendChild(row);
          if (L >= workshopLevel()) card.appendChild(el('div', 'warn small', `Requires Workshop Lv.${L + 1}`));
          else { const b = btn('Research', () => { startResearch(k); rerender(); }, 'primary small-btn', c); if (S.researchJob) b.disabled = true; card.appendChild(b); }
        }
        grid.appendChild(card);
      }
      body.appendChild(grid);
    }, true);
  }

  // ---------- Heroes ----------
  function heroesPanel() {
    open('🦸 Heroes', body => {
      const top = el('div', 'row');
      top.innerHTML = `<span>📻 Radio Tokens: <b>${S.tokens}</b></span><span class="muted small">Squad: ${S.squad.length}/3</span>`;
      const rb = btn('📻 Recruit (1 token)', () => {
        const r = recruitHero();
        if (!r) return api.toast('You need a Radio Token. Earn them from quests and nests.', 'bad');
        rerender(); recruitReveal(r); Sound.play('recruit');
      }, 'primary');
      if (S.tokens < 1) rb.disabled = true;
      top.appendChild(rb);
      body.appendChild(top);
      body.appendChild(el('p', 'muted small', 'Odds: R 55% · SR 35% · SSR 10%. Duplicates add a ⭐ (+20% stats). Heroes in the squad lead expeditions; heroes at home help defend at night.'));
      const grid = el('div', 'hero-grid');
      for (const h of S.heroes) {
        const d = HEROES[h.key], p = heroPower(h), inSq = S.squad.includes(h.key);
        const card = el('div', 'hero-card' + (inSq ? ' in-squad' : ''));
        card.style.setProperty('--hc', d.color);
        card.innerHTML = `<div class="hero-portrait"><span>${d.icon}</span><div class="rar" style="background:${RARITY_COLOR[d.rarity]}">${d.rarity}</div></div>
          <div class="hero-info"><div class="card-title">${d.name} <span class="lv">Lv.${h.level}</span></div>
          <div class="muted small">${d.title} ${'⭐'.repeat(h.stars)}</div>
          <div class="small">⚔️ ${fmt(p.atk)} · 🛡️ ${fmt(p.def)} · Power <b>${fmt(p.total)}</b></div>
          <div class="small skill">${d.skill}</div>
          ${heroMarching(h.key) ? '<div class="small warn">On expedition</div>' : ''}</div>`;
        const acts = el('div', 'hero-acts');
        const c = heroLevelCost(h);
        const lu = btn(`⬆ ${h.level >= heroLevelCap() ? 'Cap ' + heroLevelCap() : 'Level'}`, () => { levelUpHero(h.key); rerender(); }, 'small-btn', c);
        if (h.level >= heroLevelCap()) lu.disabled = true;
        acts.appendChild(lu);
        acts.appendChild(el('div', 'tiny', costHTML(c)));
        acts.appendChild(btn(inSq ? '✓ In Squad' : '+ Squad', () => { toggleSquad(h.key); rerender(); }, 'small-btn ' + (inSq ? 'good' : '')));
        card.appendChild(acts);
        grid.appendChild(card);
      }
      body.appendChild(grid);
      const locked = Object.keys(HEROES).filter(k => !heroOwned(k));
      if (locked.length) body.appendChild(el('p', 'muted small', 'Still out there: ' + locked.map(k => `${HEROES[k].icon} ${HEROES[k].name} (${HEROES[k].rarity})`).join(' · ')));
    });
  }
  function recruitReveal(r) {
    const d = HEROES[r.key];
    const ov = el('div', 'reveal');
    ov.innerHTML = `<div class="reveal-card" style="--hc:${d.color}"><div class="rays"></div><div class="reveal-icon">${d.icon}</div>
      <div class="rar big" style="background:${RARITY_COLOR[d.rarity]}">${d.rarity}</div><h2>${d.name}</h2><div class="muted">${d.title}</div>
      <div class="small skill">${d.skill}</div><div>${r.dup ? '⭐ Duplicate — star rank increased!' : 'Joined your outpost!'}</div><div class="muted small">tap to continue</div></div>`;
    ov.onclick = () => ov.remove();
    document.body.appendChild(ov);
  }

  // ---------- World node ----------
  function nodePanel(n) {
    Render.clearFocus(n.id);
    const icon = n.kind === 'boss' ? '👹' : n.kind === 'cache' ? '📦' : '🧟';
    open(`${icon} ${nodeName(n)} <span class="lv">Lv.${n.level}</span>`, body => {
      const en = nodePower(n), loot = nodeLoot(n);
      body.appendChild(el('p', 'muted', n.kind === 'boss' ? 'A towering mutated horror. Extremely dangerous, but it guards radio equipment.' : n.kind === 'cache' ? 'An abandoned supply drop, guarded by a few infected.' : 'A festering nest of the infected. Clear it for salvage.'));
      const info = el('div', 'stats');
      info.innerHTML = `<div><div class="muted small">Enemy power</div><div class="enemy">☠️ ${fmt(en)}</div></div><div><div class="muted small">Possible loot</div>${costHTML(loot)}${n.kind === 'nest' ? ' <span class="muted small">+12% 📻</span>' : ''}</div><div><div class="muted small">March</div>⏱ ${fmtTime(marchTime(n))}</div>`;
      body.appendChild(info);
      const here = S.world.marches.find(m => m.nodeId === n.id && m.phase === 'out');
      if (here) {
        body.appendChild(el('p', 'warn', `🚙 Car ${here.id} is on its way here.`));
        body.appendChild(btn('↩ Recall Car', () => { recallMarch(here.id); close(); }, 'wide'));
        return;
      }
      if (freeCars() <= 0) {
        body.appendChild(el('p', 'warn', `Both expedition cars are out. Wait for one to return.`));
        return;
      }
      body.appendChild(el('p', 'muted small', `🚙 Cars available: <b>${freeCars()}/${MARCH_SLOTS}</b>`));
      // heroes for this car: anyone at home, up to 3 (starts with your squad)
      const heroes = defaultTeam();
      const home = S.heroes.filter(h => heroAtHome(h.key));
      const chips = el('div', 'hero-pick');
      body.appendChild(el('div', 'small', 'Heroes for this car (max 3) · <a href="#" id="edit-squad">set default squad</a>'));
      if (!home.length) chips.appendChild(el('span', 'warn small', 'All heroes are out on expeditions.'));
      for (const h of home) {
        const d = HEROES[h.key], c = el('button', 'btn small-btn' + (heroes.includes(h.key) ? ' good' : ''), `${d.icon} ${d.name}`);
        c.onclick = () => {
          const i = heroes.indexOf(h.key);
          if (i >= 0) heroes.splice(i, 1);
          else { if (heroes.length >= 3) return api.toast('A car holds at most 3 heroes.', 'bad'); heroes.push(h.key); }
          c.classList.toggle('good', i < 0); upd();
        };
        chips.appendChild(c);
      }
      body.appendChild(chips);
      const ht = homeTroops(), sel = {};
      const chanceEl = el('div', 'chance');
      const upd = () => {
        const my = armyPower(heroes, sel), ch = winChance(my, en);
        chanceEl.innerHTML = `Your power <b>${fmt(my)}</b> vs <b>${fmt(en)}</b> — win chance <b class="${ch > 0.75 ? 'good-t' : ch > 0.4 ? 'mid-t' : 'bad-t'}">${Math.round(ch * 100)}%</b>`;
      };
      for (const t of TROOPS) {
        if (ht[t.key] <= 0) { sel[t.key] = 0; continue; }
        sel[t.key] = ht[t.key];
        const row = el('div', 'row');
        const sl = el('input'); sl.type = 'range'; sl.min = 0; sl.max = ht[t.key]; sl.value = ht[t.key];
        const lab = el('span', 'small', `${sl.value}/${ht[t.key]}`);
        sl.oninput = () => { sel[t.key] = +sl.value; lab.textContent = `${sl.value}/${ht[t.key]}`; upd(); };
        row.append(el('span', null, `${t.icon} ${t.name}`), sl, lab);
        body.appendChild(row);
      }
      if (!totalTroops()) body.appendChild(el('p', 'muted small', 'No troops at home. Train some at the Barracks.'));
      upd();
      body.appendChild(chanceEl);
      body.appendChild(el('p', 'muted small', 'Troops left at home still defend the outpost at night.'));
      body.appendChild(btn('⚔️ Attack', () => { if (sendMarch(n.id, sel, heroes)) close(); }, 'primary wide'));
      body.querySelector('#edit-squad').onclick = e => { e.preventDefault(); heroesPanel(); };
    });
  }

  // ---------- Reports ----------
  api.battleReport = r => {
    if (r.gone) return api.toast('The target was gone when the squad arrived.', 'info');
    open(r.win ? '🏆 Victory!' : '☠️ Defeat', body => {
      body.appendChild(el('p', null, `${r.name} Lv.${r.level} · Power ${fmt(r.my)} vs ${fmt(r.en)} (${Math.round(r.chance * 100)}% odds)`));
      if (r.win) { const l = el('div', 'loot'); l.innerHTML = 'Loot: ' + costHTML(r.loot); body.appendChild(l); }
      const lost = TROOPS.filter(t => r.losses[t.key]).map(t => `${t.icon}${r.losses[t.key]}`).join(' ') || 'none';
      body.appendChild(el('p', null, `Casualties: ${lost}`));
      body.appendChild(el('p', 'small', `🤕 Wounded to clinic: ${r.wounded - (r.extraDead || 0)} · 💀 Killed: ${r.dead + (r.extraDead || 0)}${r.extraDead ? ' <span class="warn">(not enough clinic beds)</span>' : ''}`));
      body.appendChild(btn('OK', close, 'primary wide'));
    });
  };
  // Defeat screen: carry on (Rebuild) or abandon this outpost and start a new run (Give up).
  function defeatButtons() {
    const row = el('div', 'defeat-row');
    row.appendChild(btn('🔨 Rebuild', close, 'primary'));
    row.appendChild(btn('🏳️ Give up', () => {
      if (!confirm(`Give up and abandon this outpost?

Your current game (Day ${S.cycle.day}) will be erased and a new run starts from Day 1.
Your best-night record (Night ${bestNightRecord()}) and your save slots are kept.`)) return;
      resetGame(); close(); location.reload();
    }, 'danger'));
    return row;
  }
  api.nightReport = rep => {
    if (rep.final && rep.win) return victoryScreen(rep);
    if (rep.newRecord) setTimeout(() => { api.toast(`🏅 New record! Night ${rep.day} is the furthest you have ever survived.`, 'good'); Sound.play('quest'); }, 1200);
    api.toast(rep.win ? `${rep.type === 'bloodmoon' ? '🩸 Blood Moon' : '🌙 Night ' + rep.day} survived! +${costStr(rep.reward)}${rep.type === 'bloodmoon' ? ' (double salvage)' : ''}` : `🧟 The horde broke through! Lost ${costStr(rep.lost)}`, rep.win ? 'good' : 'bad');
    if (!rep.win) {
      if (rep.final) open('🧟 The Final Horde Broke Through', body => {
        body.appendChild(el('p', null, `Night ${rep.day}: Defense <b>${fmt(rep.def)}</b> vs Final Horde <b>${fmt(rep.horde)}</b>.`));
        body.appendChild(el('p', null, `Looted: ${costHTML(rep.lost)}`));
        body.appendChild(el('p', null, `Survivors lost: ${rep.survivorsLost} · Troops lost: ${rep.troopsLost}`));
        body.appendChild(el('p', 'muted small', 'The Final Horde regroups and returns tomorrow night at the same strength. Strengthen your defense and hold the line.'));
        body.appendChild(defeatButtons());
      });
      else
      open('🧟 The Horde Broke Through', body => {
        body.appendChild(el('p', null, `Night ${rep.day}: Defense <b>${fmt(rep.def)}</b> vs Horde <b>${fmt(rep.horde)}</b>.`));
        body.appendChild(el('p', null, `Looted: ${costHTML(rep.lost)}`));
        body.appendChild(el('p', null, `Survivors lost: ${rep.survivorsLost} · Troops lost: ${rep.troopsLost}`));
        body.appendChild(el('p', 'muted small', 'The result is Defense vs Horde. Build and upgrade towers, keep troops and heroes home at night, research Fortification — and during the attack use your abilities (keys 1–4): each use adds bonus defense.'));
        body.appendChild(defeatButtons());
      });
    }
  };

  function victoryScreen(rep) {
    open('🏆 The Outpost Endures!', body => {
      body.appendChild(el('p', 'victory-lead', `The Final Horde has broken against your walls. After ${rep.day} days in the ash, the outpost is safe.`));
      body.appendChild(el('p', null, `Night ${rep.day}: Defense <b>${fmt(rep.def)}</b> vs Final Horde <b>${fmt(rep.horde)}</b>`));
      const l = el('div', 'loot'); l.innerHTML = 'Spoils of victory: ' + costHTML(rep.reward); body.appendChild(l);
      body.appendChild(el('h3', null, 'Your run'));
      body.appendChild(el('p', 'small', `Command Center Lv.${hq()} · Nights survived ${S.stats.nights} · 🏅 Record Night ${bestNightRecord()} · Nests cleared ${S.stats.nests} · Abominations ${S.stats.bosses} · Heroes ${S.heroes.length} · Zombies killed ~${fmt(S.stats.kills)}`));
      body.appendChild(el('p', 'muted small', 'Keep playing: the nights continue in endless mode, each horde stronger than the last.'));
      body.appendChild(btn('Keep playing', close, 'primary wide'));
      body.appendChild(btn('Start a new run', () => { if (confirm('Erase this outpost and start a new run?')) { resetGame(); close(); api.toast('New game started.'); } }, 'wide'));
    });
  }

  // ---------- Settings / help ----------
  function menuPanel() {
    open('☰ Outpost Log & Settings', body => {
      body.appendChild(el('h3', null, 'How to survive'));
      body.appendChild(el('p', 'goal-line', S.won ? `🏆 Goal complete: you beat the Final Horde on Day ${S.won.day}. Endless mode.` : `🎯 Goal: survive until night ${WIN_NIGHT} and beat the Final Horde (Day ${S.cycle.day} of ${WIN_NIGHT}).`));
      body.appendChild(el('ul', 'help', `
        <li>Tap empty ground to build. Tap rubble to clear more land.</li>
        <li>Production buildings deliver to storage automatically: the ring around the level number fills up, delivers a batch, and starts again. A pulsing red ring means storage is full.</li>
        <li>Everyone eats food. If food runs out, survivors leave.</li>
        <li>Survivors arrive over time; Shelters raise the cap. Each survivor boosts production by 1% and can be trained into a soldier.</li>
        <li>Every night a horde attacks. Defense = Barricades + Watchtowers + troops & heroes at home.</li>
        <li>During the day, events appear on the left (traders, refugees, raiders, radio signals, supply drops, locked crates). A 🔒 Locked Military Crate is a lockpicking mini-game: the more pins you set, the better the prize you choose — including ⚡ Haste, which finishes a building upgrade instantly. Choose before dusk — each choice has a cost or a risk.</li>
        <li>Some nights are special and are announced at dawn (next to the clock): 🏃 Runner, 🦍 Brute and 🌫️ Fog nights favour different towers, and every 10th night is a 🩸 Blood Moon with a stronger horde and double salvage.</li>
        <li>During the attack use the ability bar: 🔥 Flare Strike, 🧱 Emergency Repair, 📢 Rally and ✈️ Air Strike (keys 1–4) each add bonus defense for the night and can turn a losing night into a win. A stronger fence at dawn also means more salvage.</li>
        <li>Use the World map to raid Zombie Nests and Supply Caches with your hero squad. You have ${MARCH_SLOTS} expedition cars, so two squads can be out at once; pick each car's heroes when you attack. Abominations drop Radio Tokens.</li>
        <li>Radio Tokens recruit new heroes.</li>`));
      body.appendChild(el('h3', null, 'Stats'));
      body.appendChild(el('p', 'goal-line', `🏅 Best night survived: <b>Night ${S.stats.bestNight || 0}</b> this run · All-time record: <b>Night ${bestNightRecord()}</b>`));
      body.appendChild(el('p', 'small', `Day ${S.cycle.day} · Nights survived ${S.stats.nights} · Nests cleared ${S.stats.nests} · Highest nest Lv.${S.stats.maxNest} · Abominations ${S.stats.bosses} · Zombies killed ~${fmt(S.stats.kills)}`));
      body.appendChild(el('h3', null, 'Audio'));
      body.appendChild(btn(`🎵 Music: ${Sound.prefs.music ? 'On' : 'Off'}`, () => { Sound.toggle('music'); rerender(); }, Sound.prefs.music ? 'good' : ''));
      body.appendChild(btn(`🔊 Sound FX: ${Sound.prefs.sfx ? 'On' : 'Off'}`, () => { Sound.toggle('sfx'); rerender(); }, Sound.prefs.sfx ? 'good' : ''));
      body.appendChild(el('h3', null, 'Game'));
      body.appendChild(el('p', 'muted small', 'Your outpost auto-saves in this browser. Use the save slots to keep up to 3 snapshots you can go back to. Export to a file to back it up or move it to another browser or computer.'));
      body.appendChild(btn('💾 Save / Load slots', slotsPanel, 'primary'));
      body.appendChild(btn('🚪 Save & Quit', saveAndQuit, ''));
      body.appendChild(btn('⬇ Export save', exportToFile, 'good'));
      body.appendChild(btn('⬆ Import save', importFromFile, ''));
      body.appendChild(btn('🗑 Reset game', () => { if (confirm('Erase your outpost and start over?')) { resetGame(); close(); api.toast('New game started.'); } }, 'danger'));
      body.appendChild(el('h3', null, 'Recent events'));
      const log = el('div', 'log');
      for (const l of S.log.slice(0, 25)) log.appendChild(el('div', 'tick ' + l.kind, l.text));
      body.appendChild(log);
    });
  }

  function slotsPanel() {
    open('💾 Save Slots', body => {
      body.appendChild(el('p', 'muted small', 'Save your outpost into a slot, or load a slot to continue from it. Loading replaces the game you are playing now (it keeps auto-saving as usual).'));
      for (let n = 1; n <= SLOT_COUNT; n++) {
        const info = slotInfo(n), card = el('div', 'slot' + (info ? '' : ' empty'));
        const when = info && info.savedAt ? new Date(info.savedAt).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
        card.appendChild(el('div', 'slot-info', info
          ? `<div class="slot-title">Slot ${n}${info.won ? ' · 🏆' : ''}</div><div class="slot-meta">Day ${info.day} · Command Center Lv.${info.hq} · ${info.heroes} heroes · ${info.survivors} survivors</div><div class="slot-meta muted">Saved ${when}</div>`
          : `<div class="slot-title">Slot ${n}</div><div class="slot-meta muted">Empty</div>`));
        const acts = el('div', 'slot-actions');
        acts.appendChild(btn('💾 Save here', () => {
          if (info && !confirm(`Overwrite Slot ${n} (Day ${info.day})\nwith your current outpost (Day ${S.cycle.day})?`)) return;
          if (!saveToSlot(n)) return api.toast('Could not save: browser storage is full. Delete a slot or export to a file.', 'bad');
          Sound.play('complete'); api.toast(`Saved to Slot ${n}.`, 'good'); rerender();
        }, 'good'));
        const load = btn('📂 Load', () => {
          if (!confirm(`Load Slot ${n} (Day ${info.day})?\n\nYour current outpost (Day ${S.cycle.day}) will be replaced. Save it to another slot first if you want to keep it.`)) return;
          const r = loadFromSlot(n);
          if (!r.ok) return api.toast(r.error, 'bad');
          location.reload();
        });
        load.disabled = !info; acts.appendChild(load);
        if (info) acts.appendChild(btn('🗑', () => { if (confirm(`Delete Slot ${n} (Day ${info.day})? This cannot be undone.`)) { deleteSlot(n); rerender(); } }, 'danger'));
        card.appendChild(acts); body.appendChild(card);
      }
      body.appendChild(btn('← Back', menuPanel, 'wide'));
    });
  }

  // ---------- Move mode ----------
  function startMove(b) {
    close();
    if (Render.getMode() !== 'base') switchView('base');
    api.moving = b;
    let bar = $('#move-bar');
    if (!bar) { bar = el('div', null); bar.id = 'move-bar'; document.body.appendChild(bar); }
    bar.innerHTML = `<span>↔ Moving <b>${BLD[b.type].icon} ${BLD[b.type].name}</b> — tap a free tile (green) to place it</span>`;
    bar.appendChild(btn('✕ Cancel', endMove, 'small-btn'));
    bar.classList.remove('hidden');
  }
  function endMove() {
    api.moving = null;
    const bar = $('#move-bar'); if (bar) bar.classList.add('hidden');
  }
  api.endMove = endMove;

  // ---------- Save files ----------
  function exportToFile() {
    const blob = new Blob([exportSave()], { type: 'application/json' });
    const a = el('a');
    a.href = URL.createObjectURL(blob);
    a.download = `ashfall-day${S.cycle.day}-hq${hq()}-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    api.toast('Save exported. Check your Downloads folder.', 'good');
  }
  function importFromFile() {
    const inp = el('input'); inp.type = 'file'; inp.accept = '.json,application/json';
    inp.onchange = () => {
      const f = inp.files && inp.files[0]; if (!f) return;
      if (f.size > 5e6) return api.toast('That file is too large to be a save.', 'bad');
      const rd = new FileReader();
      rd.onload = () => {
        const r = parseSave(String(rd.result));
        if (!r.ok) return api.toast(r.error, 'bad');
        const s = r.state, hqL = (s.buildings.find(b => b.type === 'hq') || {}).level || 1;
        if (!confirm(`Load this save?\n\nDay ${s.cycle.day} · Command Center Lv.${hqL} · ${s.heroes.length} heroes\n\nYour current outpost (Day ${S.cycle.day}) will be replaced. Export it first if you want to keep it.`)) return;
        applyImportedSave(s);
        location.reload();
      };
      rd.onerror = () => api.toast('Could not read that file.', 'bad');
      rd.readAsText(f);
    };
    inp.click();
  }

  // ---------- View switching ----------
  function switchView(v) {
    if (v !== 'base') endMove();
    Render.setMode(v);
    $('#btn-view').innerHTML = v === 'base' ? '<span>🗺️</span>World' : '<span>🏰</span>Base';
    document.body.classList.toggle('world-mode', v === 'world');
    if (v === 'world') Render.centerWorld();
    close();
  }

  // ---------- HUD update ----------
  function liveUpdate() {
    const t = now();
    document.querySelectorAll('[data-end]').forEach(e => e.textContent = fmtTime((+e.dataset.end - t) / 1000));
    document.querySelectorAll('[data-end-bar]').forEach(e => { const p = clamp(1 - (+e.dataset.endBar - t) / (+e.dataset.total * 1000), 0, 1); e.style.width = (p * 100) + '%'; });
    document.querySelectorAll('[data-free-end]').forEach(e => e.disabled = (+e.dataset.freeEnd - t) / 1000 > FREE_SPEEDUP_SEC);
    document.querySelectorAll('[data-cost]').forEach(e => {
      const c = JSON.parse(e.dataset.cost);
      if (e.tagName === 'BUTTON') { e.classList.toggle('cant', !canAfford(c)); }
      else e.querySelectorAll('.c').forEach(s => { const r = s.dataset.r; s.classList.toggle('short', r === 'tokens' ? S.tokens < c[r] : S.res[r] < c[r]); });
    });
  }

  api.update = () => {
    const rates = totalRates(), cap = storageCap();
    for (const r of ['food', 'wood', 'steel']) {
      let rate = rates[r] * 60;
      if (r === 'food') rate -= foodUpkeep() * 60;
      $(`#r-${r} .v`).textContent = fmt(S.res[r]);
      const re = $(`#r-${r} .rate`);
      re.textContent = `${rate >= 0 ? '+' : ''}${fmt(rate)}/m`;
      re.classList.toggle('neg', rate < 0);
      $(`#r-${r} .capbar`).style.width = clamp(S.res[r] / cap * 100, 0, 100) + '%';
      $(`#r-${r}`).classList.toggle('full', S.res[r] >= cap);
    }
    $('#r-surv .v').textContent = `${S.survivors}/${survivorCap()}`;
    $('#r-troops .v').textContent = `${totalTroops()}/${troopCap()}`;
    $('#r-tokens .v').textContent = S.tokens;
    $('#r-power .v').textContent = fmt(defensePower());
    // clock
    const night = cyclePhase() === 'night';
    const left = night ? CYCLE_LENGTH - S.cycle.t : DAY_LENGTH - S.cycle.t;
    const final = isFinalNight();
    const dayLbl = S.won ? `Day ${S.cycle.day}` : `Day ${S.cycle.day}/${WIN_NIGHT}`;
    const ntk = nightTypeKey(), nt = NIGHT_TYPES[ntk];
    const tag = final ? ' · <b class="bad-t">FINAL HORDE</b>' : ntk !== 'normal' ? ` · <b class="night-tag ${ntk}" title="${nt.tip}">${nt.icon} ${nt.name}</b>` : '';
    $('#clock').innerHTML = `${night ? '🌙' : '☀️'} ${dayLbl}${tag} · ${night ? 'Night' : 'Dusk in'} ${fmtTime(left)}`;
    $('#clock').title = ntk !== 'normal' && !final ? `Tonight: ${nt.name}. ${nt.tip}` : '';
    $('#clock').classList.toggle('night', night);
    const warn = $('#horde-warning');
    if (!night && left < 25) {
      const h = tonightHorde(), d = nightDefense();
      warn.innerHTML = `⚠️ ${S.cycle.raiders === S.cycle.day ? '🏴 Raiders + ' : ''}${final ? 'The FINAL HORDE' : nightTypeKey() !== 'normal' ? nightType().icon + ' ' + nightType().name + ':' : 'Horde'} approaching in ${fmtTime(left)} — Horde ~<b>${fmt(h)}</b> vs your Defense <b class="${d >= h * 1.1 ? 'good-t' : d >= h * 0.9 ? 'mid-t' : 'bad-t'}">${fmt(d)}</b>`;
      warn.classList.remove('hidden');
    } else if (night && !S.cycle.nightResolved) {
      const plan = nightPlan(), fence = clamp(S.cycle.fence == null ? 1 : S.cycle.fence, 0, 1);
      const col = fence > 0.5 ? '#5fd35f' : fence > 0.25 ? '#e8c341' : '#e0523f';
      const nb = nightBonus();
      warn.innerHTML = `🧟 Horde <b>${fmt(plan.horde)}</b> vs Defense <b class="${plan.win ? 'good-t' : 'bad-t'}">${fmt(Math.max(plan.def, nightDefense()) + nb)}</b>${nb ? ` <span class="good-t small">(+${fmt(nb)} abilities)</span>` : ''}${!plan.win ? ` <span class="bad-t small">· need +${fmt(plan.horde - Math.max(plan.def, nightDefense()) - nb)} — use abilities!</span>` : ''}
        <span class="fence-bar" title="Fence integrity"><span style="width:${fence * 100}%;background:${col}"></span></span> 🧱 ${Math.round(fence * 100)}%`;
      warn.classList.remove('hidden');
    } else warn.classList.add('hidden');
    updateAbilityBar();
    updateEventCard();
    // quest
    const q = currentQuest(), qb = $('#quest');
    if (q) {
      const done = q.check(S);
      const pr = q.progress ? q.progress(S) : null, have = pr ? Math.min(pr[0], pr[1]) : 0;
      const key = S.questIdx + ':' + done + ':' + have;
      if (qb.dataset.key !== key) {
        qb.dataset.key = key;
        qb.innerHTML = `<div class="q-label">📜 Objective <span class="q-num">${S.questIdx + 1}/${QUESTS.length}</span></div><div class="q-text">${q.text}</div>${pr ? `<div class="q-prog"><span class="q-bar"><span style="width:${have / pr[1] * 100}%"></span></span> ${have}/${pr[1]}</div>` : ''}<div class="q-rew">Reward: ${costStr(q.reward)}</div>${done ? '<button class="btn primary small-btn" id="q-claim">🎁 Claim</button>' : '<button class="btn small-btn" id="q-go">➜ Go</button>'}`;
        if (!done) qb.querySelector('#q-go').onclick = () => questGo(q);
      }
      qb.classList.toggle('done', done);
      if (done) qb.querySelector('#q-claim').onclick = () => { claimQuest(); api.update(); };
    } else if (qb.dataset.key !== 'end') qb.dataset.key = 'end', qb.innerHTML = '<div class="q-label">📜 All objectives complete</div><div class="q-text">Survive as long as you can.</div>';
    // queue
    const qu = $('#queue'); let h = '';
    const jobs = S.buildings.filter(b => b.job);
    for (let i = 0; i < BUILDER_COUNT; i++) {
      const b = jobs[i];
      h += b ? `<div class="qi" data-bid="${b.id}">🔨 ${BLD[b.type].name} <b>${fmtTime((b.job.end - now()) / 1000)}</b>${(b.job.end - now()) / 1000 <= FREE_SPEEDUP_SEC ? ' <span class="free">FREE</span>' : S.haste > 0 ? ' <span class="free haste">⚡</span>' : ''}</div>` : `<div class="qi idle">🔨 Builder idle</div>`;
    }
    if (S.haste > 0) h += `<div class="qi haste-count" title="Tap a building being upgraded, then Use Haste">⚡ Haste ×${S.haste}</div>`;
    if (S.trainJob) h += `<div class="qi">🪖 Training ${S.trainJob.count} <b>${fmtTime((S.trainJob.end - now()) / 1000)}</b></div>`;
    if (S.researchJob) h += `<div class="qi">🔬 ${TECHS[S.researchJob.key].name} <b>${fmtTime((S.researchJob.end - now()) / 1000)}</b></div>`;
    for (const m of S.world.marches) h += `<div class="qi march">🚙 ${m.phase === 'out' ? 'Marching' : 'Returning'} <b>${fmtTime((m.end - now()) / 1000)}</b></div>`;
    if (qu.innerHTML !== h) {
      qu.innerHTML = h;
      qu.querySelectorAll('[data-bid]').forEach(e => e.onclick = () => {
        const b = S.buildings.find(x => x.id === +e.dataset.bid); if (!b) return;
        if ((b.job.end - now()) / 1000 <= FREE_SPEEDUP_SEC) { speedUpFree(b); } else { switchView('base'); buildingPanel(b); }
      });
    }
    // badges
    $('#btn-heroes').classList.toggle('badge', S.tokens > 0);
    const starving = S.res.food <= 0 && foodUpkeep() > 0;
    $('#r-food').classList.toggle('alert', starving);
    liveUpdate();
  };


  // ---------- Quest guidance ----------
  function questGo(q) {
    const t = q.text.toLowerCase();
    const findType = Object.keys(BLD).find(k => t.includes(BLD[k].name.toLowerCase()));
    if (t.includes('command center')) { switchView('base'); return buildingPanel(getHQ()); }
    if (t.includes('build') && findType) {
      switchView('base');
      // pick a free tile near the HQ
      let best = null, bd = 1e9;
      for (let y = 0; y < GRID_ROWS; y++) for (let x = 0; x < GRID_COLS; x++)
        if (tileFree(x, y)) { const d = Math.hypot(x - HQ_POS.x - 0.5, y - HQ_POS.y - 0.5); if (d < bd) { bd = d; best = { x, y }; } }
      if (!best) return api.toast('No free land — clear some rubble first.', 'bad');
      api.selectedTile = best;
      return buildMenu(best.x, best.y, findType);
    }
    if (t.includes('train')) return armyPanel();
    if (t.includes('recruit')) return heroesPanel();
    if (t.includes('research')) return researchPanel();
    if (t.includes('nest') || t.includes('abomination')) return goToTarget(t);
    api.toast('Keep your defenses strong and wait for nightfall.');
  }

  // Objective target on the world map: fly the camera there, mark it and open its panel.
  function goToTarget(t) {
    switchView('world');
    const nodes = S.world.nodes, near = n => Math.hypot(n.x - BASE_POS.x, n.y - BASE_POS.y);
    const byNear = (a, b) => near(a) - near(b);
    let target = null, note = '';
    if (t.includes('abomination')) {
      target = nodes.filter(n => n.kind === 'boss').sort(byNear)[0];
      if (!target) { // none on the map: one emerges so the objective can be done
        target = spawnNode({ kind: 'boss', level: clamp(S.stats.maxNest + 1, 3, 99) });
        note = 'An Abomination has been spotted!';
      }
    } else {
      const m = t.match(/lv\.(\d+)/), want = m ? +m[1] : 1;
      const nests = nodes.filter(n => n.kind === 'nest');
      // "Lv.N" objectives want a nest of exactly that level (nearest first); spawn one if the map has none
      target = m ? nests.filter(n => n.level >= want).sort((a, b) => a.level - b.level || byNear(a, b))[0]
                 : nests.sort(byNear)[0]; // "Clear N nests": any nest counts, nearest first
      if (!target || (m && target.level !== want)) { // no exact match: a nest of that level appears so the objective can be done
        target = spawnNode({ kind: 'nest', level: want });
        note = `A Lv.${want} Zombie Nest has been spotted!`;
      }
    }
    Render.focusNode(target); // marked with a beacon; the player taps it to open the attack panel
    const q = currentQuest(), pr = q && q.progress && q.text.toLowerCase() === t ? q.progress(S) : null;
    const cnt = pr && !/lv\.\d+/.test(t) ? ` Any nest counts (${Math.min(pr[0], pr[1])}/${pr[1]} cleared).` : '';
    api.toast((note ? note + ' ' : '') + 'Tap the marked target to attack.' + cnt);
  }

  // ---------- Daytime event card ----------
  function updateEventCard() {
    const box = $('#event-card'); if (!box) return;
    const e = S.event;
    if (!e) { box.classList.add('hidden'); box.dataset.key = ''; return; }
    const E = EVENTS[e.key], key = e.key + ':' + e.day + ':' + JSON.stringify(e.d);
    if (box.dataset.key !== key) {
      box.dataset.key = key;
      box.innerHTML = `<div class="ev-head"><span class="ev-icon">${E.icon}</span><span class="ev-title">${E.title}</span></div><div class="ev-text">${E.text(e.d)}</div><div class="ev-choices"></div><div class="ev-foot muted small">Decide before dusk${E.expire ? ' — no answer counts as refusing' : ''}.</div>`;
      const wrap = box.querySelector('.ev-choices');
      eventChoices().forEach((ch, i) => {
        const b = btn(`${ch.label}${ch.cost ? ` <span class="ev-cost">${costStr(ch.cost)}</span>` : ''}${ch.note ? ` <span class="ev-note">${ch.note}</span>` : ''}`, () => {
          const r = chooseEvent(i);
          if (!r.ok) return api.toast(r.error || 'Not possible.', 'bad');
          if (r.game === 'lockpick') { updateEventCard(); return lockpickGame(); }
          api.toast(`${E.icon} ${r.text}`, /infect|revenge|stronger|lost|empty|static/i.test(r.text) ? 'bad' : 'good');
          Sound.play(/infect|revenge|stronger/i.test(r.text) ? 'error' : 'coins');
          updateEventCard(); api.update();
        }, i === 0 ? 'primary' : '', ch.cost);
        b.dataset.i = i; wrap.appendChild(b);
      });
      box.classList.remove('hidden');
    }
    // keep affordability / availability live
    box.querySelectorAll('.ev-choices .btn').forEach(b => { const ch = eventChoices()[+b.dataset.i]; if (ch) b.disabled = !!(ch.can && !ch.can()) || !!(ch.cost && !canAfford(ch.cost)); });
  }

  // ---------- Mini-game: pick the crate lock ----------
  // A pick sweeps back and forth; tap (or Space) while it is inside the green zone to set the pin.
  // Three pins, each with a smaller zone and a faster pick. Pins set = score (0–3) -> prize tier.
  function lockpickGame() {
    const ZONES = [0.24, 0.17, 0.11], SPEEDS = [0.85, 1.15, 1.5];
    let pin = 0, score = 0, pos = 0, dir = 1, raf = 0, last = 0, zone = null, locked = false, done = false;
    const results = [];
    const newZone = () => { const w = ZONES[pin]; const c = 0.15 + Math.random() * 0.7; zone = { a: Math.max(0.02, c - w / 2), b: Math.min(0.98, c + w / 2) }; };
    const render = body => {
      body.innerHTML = '';
      body.appendChild(el('p', 'muted', 'Tap <b>Set pin</b> (or press <b>Space</b>) when the pick is inside the green zone. Three pins — the better you do, the better the prize. <b>⏸ Time is stopped</b> while you pick the lock.'));
      const pins = el('div', 'lp-pins');
      for (let i = 0; i < 3; i++) pins.appendChild(el('span', 'lp-pin ' + (results[i] === true ? 'ok' : results[i] === false ? 'bad' : i === pin ? 'cur' : ''), results[i] === true ? '✔' : results[i] === false ? '✖' : i + 1));
      body.appendChild(pins);
      const track = el('div', 'lp-track'); track.innerHTML = '<div class="lp-zone"></div><div class="lp-pick"></div>';
      body.appendChild(track);
      const b = btn('🔓 Set pin', setPin, 'primary wide'); b.id = 'lp-btn'; body.appendChild(b);
    };
    const draw = () => {
      const z = document.querySelector('.lp-zone'), p = document.querySelector('.lp-pick'); if (!z || !p) return;
      z.style.left = zone.a * 100 + '%'; z.style.width = (zone.b - zone.a) * 100 + '%'; p.style.left = pos * 100 + '%';
    };
    const loop = ts => {
      if (done) return;
      if (!document.querySelector('.lp-track')) { done = true; window.removeEventListener('keydown', key); return; } // panel closed: forfeit
      const dt = Math.min(0.05, (ts - (last || ts)) / 1000); last = ts;
      if (!locked) { pos += dir * SPEEDS[pin] * dt; if (pos > 1) { pos = 1; dir = -1; } if (pos < 0) { pos = 0; dir = 1; } }
      draw(); raf = requestAnimationFrame(loop);
    };
    function setPin() {
      if (locked || done) return;
      const hit = pos >= zone.a && pos <= zone.b;
      results[pin] = hit; if (hit) score++;
      Sound.play(hit ? 'click' : 'error'); if (hit) Sound.play('coins');
      locked = true;
      const trk = document.querySelector('.lp-track'); if (trk) trk.classList.add(hit ? 'flash-ok' : 'flash-bad');
      setTimeout(() => {
        pin++; locked = false;
        if (pin >= 3) { done = true; cancelAnimationFrame(raf); window.removeEventListener('keydown', key); return crateReward(score); }
        newZone(); pos = 0; dir = 1; current && current.render();
      }, 550);
    }
    const key = e => { if (e.code === 'Space' && document.querySelector('.lp-track')) { e.preventDefault(); setPin(); } };
    window.addEventListener('keydown', key);
    newZone();
    api.minigameHold = true; Game.setHeld(true); // the day clock and the coming attack wait while you pick the lock
    open('🔒 Locked Military Crate', body => { render(body); draw(); });
    raf = requestAnimationFrame(loop);
  }
  function crateReward(score) {
    const P = cratePrizes(score);
    open(score === 3 ? '🔓 Perfect! The crate swings open' : score > 0 ? '🔓 The crate creaks open' : '🔒 The lock jammed', body => {
      body.appendChild(el('p', null, `Pins set: <b>${score} / 3</b>`));
      if (P.mode === 'none') { body.appendChild(el('p', 'muted', 'The last pin snapped and the lock seized. Better luck next time.')); body.appendChild(btn('OK', close, 'primary wide')); addLog('🔒 The crate lock jammed.', 'bad'); return; }
      if (P.mode === 'given') {
        const p = P.list[0]; p.grant(); Sound.play('coins'); addLog(`🔓 Crate opened: ${p.label}.`, 'good');
        body.appendChild(el('div', 'loot', `${p.icon} You find <b>${p.label}</b>. ${p.desc}`));
        body.appendChild(el('p', 'muted small', 'Set two or more pins to choose your prize.'));
        body.appendChild(btn('OK', close, 'primary wide')); return;
      }
      body.appendChild(el('p', 'muted', 'Choose your prize:'));
      const row = el('div', 'prize-row');
      for (const p of P.list) {
        const card = el('button', 'prize-card', `<div class="pz-icon">${p.icon}</div><div class="pz-label">${p.label}</div><div class="pz-desc">${p.desc}</div>`);
        card.onclick = () => { p.grant(); Sound.play('quest'); addLog(`🔓 Crate prize: ${p.label}.`, 'good'); api.toast(`🎁 ${p.icon} ${p.label}`, 'good'); close(); api.update(); };
        row.appendChild(card);
      }
      body.appendChild(row);
    });
  }

  // ---------- Night ability bar ----------
  api.targeting = null;
  function buildAbilityBar() {
    const bar = $('#abilities'); bar.innerHTML = '';
    for (const key in ABILITIES) {
      const A = ABILITIES[key], b = el('button', 'ab-btn');
      b.dataset.key = key;
      b.innerHTML = `<span class="ab-icon">${A.icon}</span><span class="ab-name">${A.name}</span><span class="ab-cost"></span><span class="ab-cd"></span><span class="ab-hot">${A.key}</span>`;
      b.title = A.desc;
      b.onclick = e => { e.stopPropagation(); triggerAbility(key); };
      bar.appendChild(b);
    }
  }
  function triggerAbility(key) {
    const A = ABILITIES[key];
    if (!nightActive() || Render.getMode() !== 'base') return;
    if (abilityCooldown(key) > 0) return api.toast(`${A.name} is recharging.`, 'bad');
    if (!canAfford(abilityCost(key))) return api.toast(`Not enough resources for ${A.name}.`, 'bad');
    if (A.target) { // Flare Strike: pick a spot on the battlefield
      if (api.targeting === key) return setTargeting(null);
      return setTargeting(key);
    }
    const r = useAbility(key);
    if (!r.ok) api.toast(r.error, 'bad');
    updateAbilityBar();
  }
  function setTargeting(key) {
    api.targeting = key;
    document.body.classList.toggle('targeting', !!key);
    if (key) api.toast(ABILITIES[key].aim || 'Tap the battlefield. (Esc to cancel)');
    updateAbilityBar();
  }
  api.targetTap = (px, py) => {
    const key = api.targeting; setTargeting(null);
    const r = useAbility(key, px, py);
    if (!r.ok) api.toast(r.error, 'bad');
    updateAbilityBar();
  };
  function updateAbilityBar() {
    const bar = $('#abilities'); if (!bar) return;
    const show = nightActive() && Render.getMode() === 'base';
    bar.classList.toggle('hidden', !show);
    if (!show) { if (api.targeting) setTargeting(null); return; }
    for (const b of bar.children) {
      const key = b.dataset.key, A = ABILITIES[key], cd = abilityCooldown(key), cost = abilityCost(key), afford = canAfford(cost);
      b.querySelector('.ab-cost').innerHTML = Object.keys(cost).map(r => `${RES_ICON[r]}${fmt(cost[r])}`).join(' ');
      const cdEl = b.querySelector('.ab-cd');
      cdEl.textContent = cd > 0 ? Math.ceil(cd) + 's' : '';
      cdEl.style.setProperty('--p', cd > 0 ? (cd / A.cd) : 0);
      b.classList.toggle('cooling', cd > 0);
      b.classList.toggle('cant', cd <= 0 && !afford);
      b.classList.toggle('aiming', api.targeting === key);
    }
  }

  // ---------- Big banners / resource pulse ----------
  api.banner = (title, sub, kind) => {
    const b = el('div', 'banner ' + kind, `<div class="b-title">${title}</div><div class="b-sub">${sub}</div>`);
    document.body.appendChild(b);
    setTimeout(() => b.remove(), 3200);
  };
  api.pulseRes = r => {
    const e = $(`#r-${r}`); if (!e) return;
    e.classList.remove('pulse'); void e.offsetWidth; e.classList.add('pulse');
  };

  // ---------- Start screen ----------
  function startScreen(onStart) {
    const ov = el('div', 'start-screen');
    const cont = S.cycle.day > 1 || S.buildings.length > 1;
    ov.innerHTML = `<div class="embers"></div><div class="start-inner">
      <div class="logo">ASHFALL</div><div class="logo-sub">LAST OUTPOST</div>
      <div class="tagline">The world ended. Your outpost doesn't have to.</div>
      <button class="btn primary start-btn">${cont ? `▶ Continue — Day ${S.cycle.day}` : '▶ Start Surviving'}</button>
      <div class="muted small">🎧 Best with sound on</div></div>`;
    const emb = ov.querySelector('.embers');
    for (let i = 0; i < 40; i++) {
      const e = el('i'); e.style.left = Math.random() * 100 + '%'; e.style.animationDelay = -Math.random() * 8 + 's';
      e.style.animationDuration = 5 + Math.random() * 6 + 's'; emb.appendChild(e);
    }
    ov.querySelector('.start-btn').onclick = () => {
      Sound.unlock(); Sound.setMood(cyclePhase()); Sound.play('complete');
      ov.classList.add('out'); setTimeout(() => ov.remove(), 600); onStart && onStart();
    };
    document.body.appendChild(ov);
  }
  api.startScreen = startScreen;

  // ---------- Pause ----------
  // Save & Quit: saves, freezes the game, then closes the window. A desktop build closes the app
  // (window.close, or a wrapper's ashfallDesktop.quit); a browser tab can't close itself, so it shows a
  // "saved, you can close this tab" screen instead.
  function saveAndQuit() {
    close(); endMove();
    saveGame(); Game.setHeld(true); Sound.suspend();
    if (window.ashfallDesktop && typeof window.ashfallDesktop.quit === 'function') return window.ashfallDesktop.quit();
    window.close();
    setTimeout(() => {
      let ov = $('#quit-overlay');
      if (!ov) {
        ov = el('div', null); ov.id = 'quit-overlay';
        ov.innerHTML = `<div class="pause-box"><div class="pause-title">💾 SAVED</div>
          <div>Your outpost is saved. You can close this tab now.</div>
          <div class="muted small">While you're away, production keeps running for up to 8 hours.</div>
          <button class="btn primary start-btn" id="btn-unquit">▶ Keep playing</button></div>`;
        document.body.appendChild(ov);
        ov.querySelector('#btn-unquit').onclick = () => { ov.classList.add('hidden'); Sound.resume(); Game.setHeld(false); };
      }
      ov.classList.remove('hidden');
    }, 250);
  }

  api.showPaused = on => {
    $('#btn-pause').textContent = on ? '▶' : '⏸';
    $('#btn-pause').classList.toggle('on', on);
    let ov = $('#pause-overlay');
    if (on) {
      close(); endMove();
      if (!ov) {
        ov = el('div', null); ov.id = 'pause-overlay';
        ov.innerHTML = `<div class="pause-box"><div class="pause-title">⏸ PAUSED</div>
          <div class="muted">Time is frozen — no production, timers, marches or hordes.</div>
          <button class="btn primary start-btn" id="btn-resume">▶ Resume</button>
          <div class="muted small">Press <b>P</b> to pause or resume</div></div>`;
        document.body.appendChild(ov);
        ov.querySelector('#btn-resume').onclick = () => Game.setPaused(false);
      }
      ov.classList.remove('hidden');
    } else if (ov) ov.classList.add('hidden');
  };

  api.init = () => {
    $('#btn-view').onclick = () => switchView(Render.getMode() === 'base' ? 'world' : 'base');
    $('#btn-heroes').onclick = heroesPanel;
    $('#btn-army').onclick = armyPanel;
    $('#btn-research').onclick = researchPanel;
    $('#btn-menu').onclick = menuPanel;
    document.addEventListener('pointerdown', e => { Sound.unlock(); if (e.target.closest('.btn, .side-btn, .build-card, .qi')) Sound.play('click'); });
    $('#modal-close').onclick = close;
    $('#modal').onclick = e => { if (e.target.id === 'modal') close(); };
    $('#btn-pause').onclick = () => Game.togglePause();
    document.addEventListener('keydown', e => {
      if ((e.key === 'p' || e.key === 'P') && !e.ctrlKey && !e.metaKey && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) { e.preventDefault(); Game.togglePause(); }
    });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') { if (api.targeting) setTargeting(null); else if (api.moving) endMove(); else close(); }
      if (/INPUT|TEXTAREA/.test(document.activeElement.tagName) || e.ctrlKey || e.metaKey) return;
      const key = Object.keys(ABILITIES).find(k => ABILITIES[k].key === e.key);
      if (key && nightActive()) { e.preventDefault(); triggerAbility(key); }
    });
    buildAbilityBar();
    $('#ticker').innerHTML = '';
    for (const l of S.log.slice(0, 4).reverse()) api.onLog(l.text, l.kind);
  };

  return api;
})();
