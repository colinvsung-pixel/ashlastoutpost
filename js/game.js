// ============================================================
//  Ashfall: Last Outpost — core simulation
// ============================================================

const SAVE_KEY = 'ashfall_outpost_save_v1';
const now = () => Date.now();
const rand = (a, b) => a + Math.random() * (b - a);
const randi = (a, b) => Math.floor(rand(a, b + 1));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

let S = null; // game state

// ---------- New game ----------
function newGame() {
  const s = {
    v: 1,
    balanceV: 3,
    runId: Math.random().toString(36).slice(2, 10),
    saved: now(),
    res: { food: 300, wood: 400, steel: 120 },
    tokens: 1,
    survivors: 5,
    survivorTimer: 0,
    starveTimer: 0,
    troops: { t1: 0, t2: 0, t3: 0 },
    wounded: 0,
    woundedT: { t1: 0, t2: 0, t3: 0 },
    buildings: [],
    rubble: [],
    research: {},
    researchJob: null,
    trainJob: null,
    heroes: [{ key: 'bram', level: 1, stars: 0 }],
    squad: ['bram'],
    world: { nodes: [], marches: [], nextId: 1 },
    cycle: { day: 1, t: 0, nightResolved: false },
    questIdx: 0,
    stats: { trained: 0, nests: 0, maxNest: 0, bosses: 0, nights: 0, kills: 0, bestNight: 0 },
    log: [],
    nextBid: 1,
  };
  for (const k in TECHS) s.research[k] = 0;
  s.buildings.push({ id: s.nextBid++, type: 'hq', x: HQ_POS.x, y: HQ_POS.y, level: 1, buffer: {}, job: null });
  for (let y = 0; y < GRID_ROWS; y++)
    for (let x = 0; x < GRID_COLS; x++)
      if (x < START_CLEAR.x0 || x > START_CLEAR.x1 || y < START_CLEAR.y0 || y > START_CLEAR.y1)
        s.rubble.push(x + ',' + y);
  S = s;
  for (let i = 0; i < 14; i++) spawnNode();
  addLog('Day 1. You have reached the old depot. Make it a home.', 'info');
  return s;
}

// ---------- Save / load ----------
function saveGame() {
  if (!S) return;
  S.saved = now();
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(S)); } catch (e) { /* ignore */ }
}
function loadGame() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return false;
    const s = JSON.parse(raw);
    if (!s || s.v !== 1) return false;
    S = s;
    for (const k in TECHS) if (S.research[k] == null) S.research[k] = 0;
    if (!S.woundedT) S.woundedT = { t1: S.wounded || 0, t2: 0, t3: 0 };
    migrateMarches(S);
    clampTimers();
    migrateBalance();
    if (!S.runId) S.runId = Math.random().toString(36).slice(2, 10);
    if (S.stats.bestNight == null) S.stats.bestNight = S.won ? S.won.day : (S.stats.nights >= S.cycle.day - 1 ? S.cycle.day - 1 : 0);
    if (S.stats.bestNight > bestNightRecord()) { const r = loadRecord(); r.bestNight = S.stats.bestNight; r.runId = S.runId; r.date = new Date().toISOString().slice(0, 10); localStorage.setItem(RECORD_KEY, JSON.stringify(r)); }
    // Offline production (capped at 8h, buffers cap naturally)
    const away = clamp((now() - S.saved) / 1000, 0, 8 * 3600);
    if (away > 5) {
      const before = { ...S.res };
      let t = away;
      while (t > 0) { const d = Math.min(t, 10); simulateEconomy(d, true); t -= d; }
      collectAll(true);
      const gained = Object.keys(before).map(k => `${RES_ICON[k]}${fmt(S.res[k] - before[k])}`).join(' ');
      addLog(`Welcome back! While away (${fmtTime(away)}): ${gained}`, 'good');
    }
    return true;
  } catch (e) { return false; }
}
// ---------- Best night survived ----------
// Per run: S.stats.bestNight. All-time record across runs (survives "Reset game"): its own localStorage key.
const RECORD_KEY = 'ashfall_records';
function loadRecord() { try { return JSON.parse(localStorage.getItem(RECORD_KEY)) || { bestNight: 0 }; } catch (e) { return { bestNight: 0 }; } }
function bestNightRecord() { return loadRecord().bestNight || 0; }
// Returns true when this night beats a record that was set by an earlier run (so the record-holding
// run doesn't celebrate every single night).
function noteNightSurvived(day) {
  S.stats.bestNight = Math.max(S.stats.bestNight || 0, day);
  const rec = loadRecord(), beat = day > (rec.bestNight || 0), fromOtherRun = (rec.bestNight || 0) > 0 && rec.runId !== S.runId;
  if (beat) { rec.bestNight = day; rec.runId = S.runId; rec.date = new Date().toISOString().slice(0, 10); try { localStorage.setItem(RECORD_KEY, JSON.stringify(rec)); } catch (e) { /* ignore */ } }
  return beat && fromOtherRun;
}

// One-time update for saves made before the late-game rebalance (balance v2): running upgrades and
// research get the new, shorter durations, and a horde already planned tonight is re-sized.
function migrateBalance() {
  if ((S.balanceV || 1) >= 2) {
    // v3: Blood Moon horde lowered from x1.5 to x1.25 — re-size one that is already planned tonight
    if (S.balanceV < 3) { const p = S.cycle.plan; if (p && p.day === S.cycle.day && p.type === 'bloodmoon') { p.horde = Math.floor(p.horde * 1.25 / 1.5); p.win = p.def + nightBonus() >= p.horde; } S.balanceV = 3; }
    return;
  }
  const t = now();
  const rescale = (j, nt) => { if (!j || !(j.total > 0) || nt >= j.total) return; j.end = t + Math.max(0, j.end - t) * nt / j.total; j.total = nt; };
  for (const b of S.buildings) if (b.job) rescale(b.job, timeFor(b.type, b.level));
  if (S.researchJob) rescale(S.researchJob, techTime(S.researchJob.key));
  const p = S.cycle.plan;
  if (p && p.day === S.cycle.day) { const h = tonightHorde(); if (p.horde > h * 1.1) { p.horde = h; p.win = p.def >= h; } }
  S.balanceV = 3;
}
function resetGame() { localStorage.removeItem(SAVE_KEY); newGame(); saveGame(); }

// ---------- Pause support ----------
// Jobs finish at wall-clock timestamps; while paused we push them forward so nothing advances.
// Old saves had one march (S.world.march); now a list of expedition cars.
function migrateMarches(s) {
  if (s.world.marches) return;
  s.world.marches = s.world.march ? [{ id: 1, ...s.world.march }] : [];
  delete s.world.march;
}
function shiftTimers(ms) {
  if (!S || ms <= 0) return;
  migrateMarches(S);
  for (const b of S.buildings) if (b.job) b.job.end += ms;
  if (S.trainJob) S.trainJob.end += ms;
  if (S.researchJob) S.researchJob.end += ms;
  for (const m of S.world.marches) { m.start += ms; m.end += ms; }
  clampTimers();
}
// Safety net: a job can never have more time left than its full duration.
// Also repairs saves whose timers were over-extended by an old pause bug.
function clampTimers() {
  if (!S) return;
  const t = now();
  const fix = j => { if (j && j.total > 0 && j.end - t > j.total * 1000) j.end = t + j.total * 1000; };
  for (const b of S.buildings) fix(b.job);
  fix(S.trainJob); fix(S.researchJob);
  migrateMarches(S);
  for (const m of S.world.marches)
    if (m.dur > 0 && m.end - t > m.dur * 1000) { m.end = t + m.dur * 1000; m.start = m.end - m.dur * 1000; }
}

// ---------- Export / import ----------
const EXPORT_TAG = 'ashfall-last-outpost';
function exportSave() {
  saveGame();
  return JSON.stringify({ game: EXPORT_TAG, exported: new Date().toISOString(), state: S }, null, 1);
}
// Returns { ok, state, error }. Does not touch the current game.
function parseSave(text) {
  let data;
  try { data = JSON.parse(text); } catch (e) { return { ok: false, error: 'That file is not a valid save (could not read it).' }; }
  const s = data && data.game === EXPORT_TAG ? data.state : data; // also accept a raw state object
  if (!s || typeof s !== 'object' || s.v == null) return { ok: false, error: 'That file is not an Ashfall save.' };
  if (s.v !== 1) return { ok: false, error: 'This save is from an unsupported version of the game.' };
  const need = ['res', 'buildings', 'rubble', 'heroes', 'squad', 'troops', 'world', 'cycle', 'stats', 'research'];
  const missing = need.filter(k => s[k] == null);
  if (missing.length) return { ok: false, error: `This save is incomplete (missing ${missing.join(', ')}).` };
  if (!Array.isArray(s.buildings) || !s.buildings.some(b => b.type === 'hq')) return { ok: false, error: 'This save has no Command Center.' };
  if (!Array.isArray(s.heroes) || s.heroes.some(h => !HEROES[h.key])) return { ok: false, error: 'This save contains unknown heroes.' };
  if (s.buildings.some(b => !BLD[b.type])) return { ok: false, error: 'This save contains unknown buildings.' };
  return { ok: true, state: s };
}
// ---------- Save slots ----------
// Three manual slots beside the auto-save. A slot stores a snapshot of the whole outpost; loading one
// replaces the current game and resumes every timer exactly where it was when the slot was saved.
const SLOT_COUNT = 3;
const slotKey = n => `ashfall_slot_${n}`;
function slotInfo(n) {
  try {
    const d = JSON.parse(localStorage.getItem(slotKey(n)) || 'null');
    if (!d || !d.state) return null;
    const s = d.state, h = s.buildings.find(b => b.type === 'hq');
    return { savedAt: d.savedAt, day: s.cycle.day, hq: h ? h.level : 1, heroes: s.heroes.length, survivors: s.survivors, won: !!s.won };
  } catch (e) { return null; }
}
function saveToSlot(n) {
  saveGame();
  try { localStorage.setItem(slotKey(n), JSON.stringify({ savedAt: now(), state: S })); return true; }
  catch (e) { return false; } // storage full
}
function loadFromSlot(n) {
  let d; try { d = JSON.parse(localStorage.getItem(slotKey(n)) || 'null'); } catch (e) { d = null; }
  if (!d || !d.state) return { ok: false, error: 'That slot is empty.' };
  const r = parseSave(JSON.stringify(d.state));
  if (!r.ok) return r;
  S = r.state;
  shiftTimers(now() - (d.savedAt || now())); // the slot's time on the shelf doesn't count
  applyImportedSave(S);
  return { ok: true };
}
function deleteSlot(n) { localStorage.removeItem(slotKey(n)); }

function applyImportedSave(s) {
  s.saved = now(); // no free offline production for the time the file sat on disk
  localStorage.setItem(SAVE_KEY, JSON.stringify(s));
  S = s;
}

// ---------- Helpers ----------
const RES_ICON = { food: '🌽', wood: '🪵', steel: '⚙️', tokens: '📻' };

function fmt(n) {
  n = Math.floor(n);
  const a = Math.abs(n);
  if (a >= 1e6) return (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M';
  if (a >= 1e4) return (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'K';
  return String(n);
}
function fmtTime(sec) {
  sec = Math.max(0, Math.ceil(sec));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  if (h) return `${h}h ${m}m`;
  if (m) return `${m}m ${s}s`;
  return `${s}s`;
}
function addLog(text, kind = 'info') {
  S.log.unshift({ text, kind, t: now() });
  if (S.log.length > 40) S.log.length = 40;
  if (typeof UI !== 'undefined') UI.onLog(text, kind);
}
function getHQ() { return S.buildings.find(b => b.type === 'hq'); }
function hq() { return getHQ().level; }
function heroDef(k) { return HEROES[k]; }
function heroOwned(k) { return S.heroes.find(h => h.key === k); }

function costFor(type, level) { // cost to go from `level` to level+1
  const base = BLD[type].cost, m = Math.pow(1.55, level), c = {};
  for (const r in base) c[r] = Math.ceil(base[r] * m);
  if (type === 'hq' && level >= 1) c.food = Math.ceil(80 * Math.pow(1.6, level));
  return c;
}
function timeFor(type, level) {
  let t = BLD[type].time * Math.pow(BUILD_TIME_GROWTH, level);
  t *= 1 - 0.05 * S.research.construct;
  if (heroAtHome('sparks')) t *= 0.9;
  return Math.max(2, t);
}
function canAfford(cost) { for (const r in cost) { if (r === 'tokens') { if (S.tokens < cost[r]) return false; } else if ((S.res[r] || 0) < cost[r]) return false; } return true; }
function pay(cost) { for (const r in cost) { if (r === 'tokens') S.tokens -= cost[r]; else S.res[r] -= cost[r]; } }
function grant(rew, mult = 1) {
  const cap = storageCap();
  for (const r in rew) {
    if (r === 'tokens') S.tokens += rew[r];
    else S.res[r] = Math.min(cap, (S.res[r] || 0) + Math.floor(rew[r] * mult));
  }
}
function costStr(cost) { return Object.keys(cost).map(r => `${RES_ICON[r]}${fmt(cost[r])}`).join(' '); }

function storageCap() {
  let cap = 1000 * Math.pow(1.5, hq() - 1);
  for (const b of S.buildings) if (b.type === 'warehouse' && b.level > 0) cap += 1500 * Math.pow(1.5, b.level - 1);
  return Math.floor(cap);
}
function survivorCap() {
  let c = 5 + hq() * 2;
  for (const b of S.buildings) if (b.type === 'shelter' && b.level > 0) c += 8 * b.level;
  return c;
}
function barracksLevel() { const b = S.buildings.find(b => b.type === 'barracks'); return b ? b.level : 0; }
function clinicLevel() { const b = S.buildings.find(b => b.type === 'clinic'); return b ? b.level : 0; }
function workshopLevel() { const b = S.buildings.find(b => b.type === 'workshop'); return b ? b.level : 0; }
function troopCap() { const L = barracksLevel(); return L ? 15 + 20 * L : 0; }
function totalTroops() { return S.troops.t1 + S.troops.t2 + S.troops.t3; }
function marchingTroops() {
  const o = { t1: 0, t2: 0, t3: 0 };
  for (const m of S.world.marches) for (const k in o) o[k] += m.troops[k];
  return o;
}
function homeTroops() { const m = marchingTroops(); return { t1: S.troops.t1 - m.t1, t2: S.troops.t2 - m.t2, t3: S.troops.t3 - m.t3 }; }
function woundedCap() { return clinicLevel() * 15; }
function troopPower(tier) { return TROOPS.find(t => t.key === tier).power * (1 + 0.07 * S.research.weapons); }

function prodMult(res) {
  let m = 1 + S.survivors * 0.01;
  if (res === 'food') m += 0.08 * S.research.agri;
  if (res === 'wood') m += 0.08 * S.research.forestry;
  if (res === 'steel') m += 0.08 * S.research.metal;
  return m;
}
function buildingRate(b) { // per second, per resource
  const d = BLD[b.type];
  if (!d.prod || b.level <= 0) return {};
  const out = {};
  for (const r in d.prod) out[r] = d.prod[r] * b.level * Math.pow(1.12, b.level - 1) * prodMult(r);
  return out;
}
function bufferMax(b) { // 10 minutes of production
  const r = buildingRate(b), out = {};
  for (const k in r) out[k] = r[k] * 600;
  return out;
}
function totalRates() {
  const t = { food: 0, wood: 0, steel: 0 };
  for (const b of S.buildings) { const r = buildingRate(b); for (const k in r) t[k] += r[k]; }
  return t;
}
function foodUpkeep() { return S.survivors * 0.03 + totalTroops() * 0.05 + S.wounded * 0.03; }

// ---------- Heroes ----------
function heroLevelCap() { return hq() * 5; }
function heroPower(h) {
  const d = HEROES[h.key], m = (1 + 0.12 * (h.level - 1)) * (1 + 0.2 * h.stars);
  return { atk: d.atk * m, def: d.def * m, total: (d.atk + d.def) * m };
}
function heroLevelCost(h) { const m = Math.pow(1.35, h.level - 1); return { food: Math.ceil(60 * m), steel: Math.ceil(25 * m) }; }
function levelUpHero(key) {
  const h = heroOwned(key); if (!h) return;
  if (h.level >= heroLevelCap()) return UI.toast(`Upgrade Command Center to raise the level cap (${heroLevelCap()}).`, 'bad');
  const c = heroLevelCost(h);
  if (!canAfford(c)) return UI.toast('Not enough resources.', 'bad');
  pay(c); h.level++;
  Sound.play('levelup');
  UI.toast(`${HEROES[key].name} reached Lv.${h.level}!`, 'good');
}
function heroMarching(k) { return S.world.marches.some(m => m.heroes.includes(k)); }
// Heroes a new expedition takes by default: the squad members at home, else the strongest heroes at home.
function defaultTeam() {
  const home = S.squad.filter(k => heroAtHome(k));
  if (home.length) return home;
  return S.heroes.filter(h => !heroMarching(h.key)).sort((a, b) => heroPower(b).total - heroPower(a).total).slice(0, 3).map(h => h.key);
}
function freeCars() { return MARCH_SLOTS - S.world.marches.length; }
function heroAtHome(k) { return heroOwned(k) && !heroMarching(k); }
function toggleSquad(key) {
  const i = S.squad.indexOf(key);
  if (i >= 0) S.squad.splice(i, 1);
  else { if (S.squad.length >= 3) return UI.toast('A squad holds at most 3 heroes.', 'bad'); S.squad.push(key); }
}
function recruitHero() {
  if (S.tokens < 1) return null;
  S.tokens--;
  let roll = Math.random(), rarity = 'R';
  for (const [r, p] of RARITY_ROLL) { if (roll < p) { rarity = r; break; } roll -= p; }
  const pool = Object.keys(HEROES).filter(k => HEROES[k].rarity === rarity);
  const key = pool[randi(0, pool.length - 1)];
  const owned = heroOwned(key);
  let dup = false;
  if (owned) { if (owned.stars < 5) owned.stars++; else grant({ steel: 500 }); dup = true; }
  else { S.heroes.push({ key, level: 1, stars: 0 }); if (S.squad.length < 3) S.squad.push(key); }
  addLog(`Radio contact! ${HEROES[key].name} (${rarity}) ${dup ? 'gained a star' : 'joined the outpost'}.`, 'good');
  return { key, dup };
}

// squad modifiers
function squadMods(keys) {
  const m = { atk: 0, casualty: 0, wounded: 0, loot: 0 };
  if (keys.includes('mara')) m.atk += 0.10;
  if (keys.includes('kaito')) m.atk += 0.18;
  if (keys.includes('dutch')) m.casualty += 0.15;
  if (keys.includes('ilsa')) m.wounded += 0.20;
  if (keys.includes('bram')) m.loot += 0.15;
  return m;
}
function armyPower(heroKeys, troops) {
  const mods = squadMods(heroKeys);
  let p = 0, def = 0;
  for (const k of heroKeys) { const h = heroOwned(k); if (h) { const hp = heroPower(h); p += hp.atk * 1.5; def += hp.def; } }
  for (const t of TROOPS) p += (troops[t.key] || 0) * troopPower(t.key);
  p = (p + def * 0.8) * (1 + mods.atk);
  return Math.floor(p);
}

// ---------- Defense ----------
// mods: per-building-type multipliers for tonight's night type (see NIGHT_TYPES); omitted = plain power
function defensePower(mods) {
  let d = 0;
  for (const b of S.buildings) {
    const bd = BLD[b.type];
    if (bd.def && b.level > 0) d += bd.def * b.level * Math.pow(1.15, b.level - 1) * (mods ? (mods[b.type] || 1) * (mods.all || 1) : 1);
  }
  d += hq() * 15;
  const ht = homeTroops();
  for (const t of TROOPS) d += ht[t.key] * troopPower(t.key) * 0.9;
  for (const h of S.heroes) if (!heroMarching(h.key)) d += heroPower(h).total * 0.8;
  d *= 1 + 0.10 * S.research.fort;
  if (heroAtHome('nova')) d *= 1.25;
  return Math.floor(d);
}
function hordePower(day) {
  const early = d => 45 * Math.pow(HORDE_EARLY_GROWTH, d - 1) + d * 10;
  if (day <= HORDE_SLOW_FROM) return Math.floor(early(day));
  return Math.floor(early(HORDE_SLOW_FROM) * Math.pow(HORDE_LATE_GROWTH, day - HORDE_SLOW_FROM));
}
// The Final Horde comes on night WIN_NIGHT and returns every night (same strength) until it is beaten.
function isFinalNight() { return !S.won && S.cycle.day >= WIN_NIGHT; }
// Tonight's night type. Deterministic per run and day, so it can be announced at dawn and never changes.
function nightTypeKey(day = S.cycle.day) {
  if (isFinalNight() && day === S.cycle.day) return 'normal'; // the Final Horde is its own event
  if (day % BLOOD_MOON_EVERY === 0 && day !== WIN_NIGHT) return 'bloodmoon';
  if (day < SPECIAL_NIGHT_FROM) return 'normal';
  let h = 0; const seed = (S.runId || 'ash') + ':' + day;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  h = ((h ^ (h >>> 15)) * 2246822519) >>> 0;
  const r = (h % 10000) / 10000;
  if (r >= SPECIAL_NIGHT_CHANCE) return 'normal';
  return ['runners', 'brutes', 'fog'][Math.floor(r / SPECIAL_NIGHT_CHANCE * 3)];
}
function nightType(day) { return NIGHT_TYPES[nightTypeKey(day)]; }
// defense against tonight's horde, with the night type's building modifiers
function nightDefense() { return defensePower(nightType().def); }
function tonightHorde() {
  const raiders = S.cycle.raiders === S.cycle.day ? RAIDER_HORDE_MULT : 1; // refused raiders join the attack
  return Math.floor((isFinalNight() ? hordePower(WIN_NIGHT) * FINAL_HORDE_MULT : hordePower(S.cycle.day) * (nightType().horde || 1)) * raiders);
}

// ---------- Buildings ----------
function tileFree(x, y, size = 1) {
  for (let dy = 0; dy < size; dy++) for (let dx = 0; dx < size; dx++) {
    const tx = x + dx, ty = y + dy;
    if (tx < 0 || ty < 0 || tx >= GRID_COLS || ty >= GRID_ROWS) return false;
    if (S.rubble.includes(tx + ',' + ty)) return false;
    if (buildingAt(tx, ty)) return false;
  }
  return true;
}
function buildingAt(x, y) {
  return S.buildings.find(b => { const sz = BLD[b.type].size || 1; return x >= b.x && x < b.x + sz && y >= b.y && y < b.y + sz; });
}
function activeJobs() { return S.buildings.filter(b => b.job).length; }
function builderFree() { return activeJobs() < BUILDER_COUNT; }
function countType(type) { return S.buildings.filter(b => b.type === type).length; }
function maxCountFor(type) {
  const d = BLD[type];
  if (hq() < d.unlock) return 0;
  // count limit grows a little with HQ level for production buildings
  if (['farm', 'mill', 'foundry', 'shelter', 'wall', 'tower'].includes(type))
    return Math.min(d.max, 1 + (hq() - d.unlock) + (['wall', 'farm', 'mill'].includes(type) ? 1 : 0));
  return d.max;
}

function placeBuilding(type, x, y) {
  const d = BLD[type];
  if (hq() < d.unlock) return UI.toast(`Requires Command Center Lv.${d.unlock}.`, 'bad');
  if (countType(type) >= maxCountFor(type)) return UI.toast('Limit reached. Upgrade the Command Center for more.', 'bad');
  if (!tileFree(x, y)) return UI.toast('That tile is blocked.', 'bad');
  if (!builderFree()) return UI.toast('All builders are busy.', 'bad');
  const c = costFor(type, 0);
  if (!canAfford(c)) return UI.toast('Not enough resources.', 'bad');
  pay(c);
  const t = timeFor(type, 0);
  const b = { id: S.nextBid++, type, x, y, level: 0, buffer: {}, job: { end: now() + t * 1000, total: t } };
  S.buildings.push(b);
  addLog(`Construction started: ${d.name}.`);
  Sound.play('build');
  return b;
}
function upgradeBuilding(b) {
  const d = BLD[b.type];
  if (b.job) return;
  const maxL = b.type === 'hq' ? d.maxLevel : hq();
  if (b.level >= maxL) return UI.toast(b.type === 'hq' ? 'Max level reached.' : 'Upgrade the Command Center first.', 'bad');
  if (b.type === 'hq') {
    const req = hqRequirement();
    if (req && !req.ok) return UI.toast(`Requires ${req.text}.`, 'bad');
  }
  if (!builderFree()) return UI.toast('All builders are busy.', 'bad');
  const c = costFor(b.type, b.level);
  if (!canAfford(c)) return UI.toast('Not enough resources.', 'bad');
  pay(c);
  const t = timeFor(b.type, b.level);
  b.job = { end: now() + t * 1000, total: t };
  addLog(`Upgrading ${d.name} to Lv.${b.level + 1}.`);
  Sound.play('build');
}
// ---------- Relocate ----------
function canPlaceAt(b, x, y) { // like tileFree, but the building may overlap its own current spot
  const sz = BLD[b.type].size || 1;
  for (let dy = 0; dy < sz; dy++) for (let dx = 0; dx < sz; dx++) {
    const tx = x + dx, ty = y + dy;
    if (tx < 0 || ty < 0 || tx >= GRID_COLS || ty >= GRID_ROWS) return false;
    if (S.rubble.includes(tx + ',' + ty)) return false;
    const o = buildingAt(tx, ty);
    if (o && o !== b) return false;
  }
  return true;
}
function relocateBuilding(b, x, y) {
  if (b.x === x && b.y === y) return false;
  if (!canPlaceAt(b, x, y)) { UI.toast('It does not fit there.', 'bad'); return false; }
  b.x = x; b.y = y;
  Sound.play('build');
  if (typeof Render !== 'undefined') { const sz = BLD[b.type].size || 1; for (let dy = 0; dy < sz; dy++) for (let dx = 0; dx < sz; dx++) Render.dust(x + dx, y + dy); }
  return true;
}

// ---------- Demolish ----------
const DEMOLISH_REFUND = 0.5;
function demolishRefund(b) { // half of everything invested, including an in-progress job
  const total = {}, levels = b.level + (b.job ? 1 : 0);
  for (let i = 0; i < levels; i++) { const c = costFor(b.type, i); for (const r in c) total[r] = (total[r] || 0) + c[r]; }
  for (const r in total) total[r] = Math.floor(total[r] * DEMOLISH_REFUND);
  return total;
}
function demolishBlocker(b) { // returns a reason string, or null if allowed
  if (b.type === 'hq') return 'The Command Center cannot be removed.';
  if (b.type === 'barracks' && S.trainJob) return 'Wait for the Barracks to finish training.';
  if (b.type === 'workshop' && S.researchJob) return 'Wait for the current research to finish.';
  return null;
}
function demolishWarnings(b) {
  const w = [];
  if (b.type === 'clinic' && S.wounded > 0) w.push(`${S.wounded} wounded troops will die without beds.`);
  if (b.type === 'warehouse') w.push('Storage capacity will drop; resources above the new cap are lost.');
  if (b.type === 'shelter') w.push('Survivor capacity will drop.');
  if (b.type === 'barracks') w.push('Troop capacity drops to 0 and you cannot train until you rebuild.');
  if (BLD[b.type].def) w.push('Base defense will drop.');
  return w;
}
function demolishBuilding(b) {
  const block = demolishBlocker(b);
  if (block) { UI.toast(block, 'bad'); return false; }
  collectBuilding(b, true); // bank whatever it had produced
  const refund = demolishRefund(b);
  grant(refund);
  S.buildings = S.buildings.filter(x => x !== b);
  addLog(`${BLD[b.type].name} demolished. Salvaged ${costStr(refund) || 'nothing'}.`);
  Sound.play('clear');
  if (typeof Render !== 'undefined') { const sz = BLD[b.type].size || 1; for (let dy = 0; dy < sz; dy++) for (let dx = 0; dx < sz; dx++) Render.dust(b.x + dx, b.y + dy); }
  return true;
}

function hqRequirement() { // gate HQ upgrades behind a key building
  const L = hq();
  const need = L < 3 ? 'farm' : L < 6 ? 'barracks' : 'wall';
  const b = S.buildings.filter(x => x.type === need).sort((a, b) => b.level - a.level)[0];
  const ok = !!b && b.level >= L;
  return { ok, text: `${BLD[need].name} Lv.${L}` };
}
function speedUpFree(b) {
  if (!b.job) return;
  if ((b.job.end - now()) / 1000 <= FREE_SPEEDUP_SEC) b.job.end = now();
}
// Haste charge (won from the crate mini-game): finishes one building's construction/upgrade instantly.
function useHaste(b) {
  if (!b.job || !(S.haste > 0)) return false;
  S.haste--; b.job.end = now();
  addLog(`⚡ Haste! ${BLD[b.type].name} finished instantly.`, 'good');
  return true;
}
function finishJob(b) {
  b.level++;
  b.job = null;
  addLog(`${BLD[b.type].name} ${b.level === 1 ? 'completed' : 'upgraded to Lv.' + b.level}.`, 'good');
  if (typeof Render !== 'undefined') Render.burst(b);
  Sound.play('complete');
}
function clearRubbleCost() { const cleared = (GRID_COLS * GRID_ROWS) - S.rubble.length; return { wood: Math.ceil(25 * Math.pow(1.06, cleared - 48)) }; }
function clearRubble(x, y) {
  const key = x + ',' + y, i = S.rubble.indexOf(key);
  if (i < 0) return;
  // must be adjacent to cleared land
  const adj = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => {
    const nx = x + dx, ny = y + dy;
    return nx >= 0 && ny >= 0 && nx < GRID_COLS && ny < GRID_ROWS && !S.rubble.includes(nx + ',' + ny);
  });
  if (!adj) return UI.toast('Clear the rubble next to your land first.', 'bad');
  const c = clearRubbleCost();
  if (!canAfford(c)) return UI.toast('Not enough wood.', 'bad');
  pay(c); S.rubble.splice(i, 1);
  Sound.play('clear');
  if (typeof Render !== 'undefined') Render.dust(x, y);
  if (Math.random() < 0.25) { const loot = { steel: randi(10, 30) * hq() }; grant(loot); UI.toast(`Found scrap in the rubble: ${costStr(loot)}`, 'good'); }
}
function collectBuilding(b, silent) {
  let got = {};
  for (const r in b.buffer) { const v = Math.floor(b.buffer[r]); if (v > 0) { got[r] = v; b.buffer[r] -= v; } }
  const cap = storageCap();
  for (const r in got) {
    const before = S.res[r];
    S.res[r] = Math.min(cap, S.res[r] + got[r]);
    if (!silent && typeof Render !== 'undefined') { Render.floatText(b, `+${fmt(S.res[r] - before)} ${RES_ICON[r]}`); Sound.play('collect', r); if (typeof UI !== 'undefined') UI.pulseRes(r); }
  }
}
// Moves a building's whole units into storage. Returns false if storage is full and something is still waiting.
function deliverBuilding(b) {
  const cap = storageCap(); let blocked = false;
  for (const r in b.buffer) {
    const want = Math.floor(b.buffer[r]), v = Math.min(want, Math.floor(Math.max(0, cap - S.res[r])));
    if (v > 0) { S.res[r] += v; b.buffer[r] -= v; }
    if (want - v >= 1) blocked = true;
  }
  return !blocked;
}
// Auto-collect in cycles: each producing building fills a ring over COLLECT_CYCLE seconds, then delivers
// its batch to storage and starts again. If storage is full the ring stays full until there is room.
function autoCollect(dt, offline) {
  for (const b of S.buildings) {
    if (!BLD[b.type].prod || b.level <= 0) continue;
    if (offline) { deliverBuilding(b); continue; }
    b.cyc = (b.cyc == null ? (b.id * 0.37) % COLLECT_CYCLE : b.cyc) + dt; // stagger so rings don't all pop together
    if (b.cyc >= COLLECT_CYCLE) b.cyc = deliverBuilding(b) ? b.cyc % COLLECT_CYCLE : COLLECT_CYCLE;
  }
}
function collectAll(silent) { for (const b of S.buildings) collectBuilding(b, silent); }

// ---------- Training ----------
function trainTroops(tierKey, count) {
  const t = TROOPS.find(x => x.key === tierKey);
  if (!barracksLevel()) return UI.toast('Build a Barracks first.', 'bad');
  if (barracksLevel() < t.req) return UI.toast(`Requires Barracks Lv.${t.req}.`, 'bad');
  if (S.trainJob) return UI.toast('Barracks is already training.', 'bad');
  count = Math.floor(count);
  if (count <= 0) return;
  if (totalTroops() + count > troopCap()) return UI.toast('Not enough troop capacity.', 'bad');
  if (S.survivors < count) return UI.toast('Not enough survivors to recruit.', 'bad');
  const c = {}; for (const r in t.cost) c[r] = t.cost[r] * count;
  if (!canAfford(c)) return UI.toast('Not enough resources.', 'bad');
  pay(c); S.survivors -= count;
  const total = t.time * count;
  S.trainJob = { tier: tierKey, count, end: now() + total * 1000, total };
  addLog(`Training ${count} ${t.name}${count > 1 ? 's' : ''}.`);
  Sound.play('train');
}
function maxTrainable(tierKey) {
  const t = TROOPS.find(x => x.key === tierKey);
  let n = Math.min(troopCap() - totalTroops(), S.survivors);
  for (const r in t.cost) n = Math.min(n, Math.floor(S.res[r] / t.cost[r]));
  return Math.max(0, n);
}

// ---------- Research ----------
function techCost(key) { const L = S.research[key], m = Math.pow(1.6, L); return { wood: Math.ceil(150 * m), steel: Math.ceil(100 * m), food: Math.ceil(80 * m) }; }
function techTime(key) { return 15 * Math.pow(RESEARCH_TIME_GROWTH, S.research[key]); }
function startResearch(key) {
  if (!workshopLevel()) return UI.toast('Build a Workshop first.', 'bad');
  if (S.researchJob) return UI.toast('Already researching.', 'bad');
  const L = S.research[key];
  if (L >= TECHS[key].max) return UI.toast('Max level.', 'bad');
  if (L >= workshopLevel()) return UI.toast('Upgrade the Workshop to research further.', 'bad');
  const c = techCost(key);
  if (!canAfford(c)) return UI.toast('Not enough resources.', 'bad');
  pay(c);
  const t = techTime(key);
  S.researchJob = { key, end: now() + t * 1000, total: t };
  addLog(`Research started: ${TECHS[key].name} Lv.${L + 1}.`);
  Sound.play('research');
}

// ---------- World ----------
const WORLD_W = 2400, WORLD_H = 1600;
const BASE_POS = { x: WORLD_W / 2, y: WORLD_H / 2 };

function nodePower(n) {
  const base = 40 * Math.pow(1.42, n.level - 1);
  if (n.kind === 'boss') return Math.floor(base * 2.4);
  if (n.kind === 'cache') return Math.floor(base * 0.6);
  return Math.floor(base);
}
function nodeLoot(n) {
  const v = 70 * Math.pow(1.38, n.level - 1);
  if (n.kind === 'cache') { const o = {}; o[n.res] = Math.floor(v * 3); return o; }
  const o = { food: Math.floor(v), wood: Math.floor(v), steel: Math.floor(v * 0.7) };
  if (n.kind === 'boss') { o.tokens = 2; o.steel = Math.floor(v * 2); }
  return o;
}
// force: { kind, level } places a specific target (used to guarantee an objective's nest exists).
function spawnNode(force) {
  const W = S.world;
  const top = S.stats.maxNest;
  let tries = 0, x, y;
  do {
    const ang = Math.random() * Math.PI * 2, dist = rand(160, 1050);
    x = BASE_POS.x + Math.cos(ang) * dist; y = BASE_POS.y + Math.sin(ang) * dist * 0.65;
    tries++;
  } while (tries < 50 && (x < 60 || y < 60 || x > WORLD_W - 60 || y > WORLD_H - 60 || W.nodes.some(n => Math.hypot(n.x - x, n.y - y) < 110)));
  const dist = Math.hypot(x - BASE_POS.x, (y - BASE_POS.y) / 0.65);
  let level = clamp(Math.round(1 + dist / 1050 * (top + 3) + rand(-1, 1)), 1, top + 3);
  const r = Math.random();
  let kind = 'nest', res;
  if (r < 0.25) { kind = 'cache'; res = ['food', 'wood', 'steel'][randi(0, 2)]; }
  else if (r < 0.32 && top >= 2) { kind = 'boss'; level = clamp(top + 1, 3, 99); }
  if (force) { kind = force.kind; level = force.level; res = undefined; }
  const node = { id: W.nextId++, kind, res, level, x, y };
  W.nodes.push(node);
  return node;
}
function marchTime(n) {
  const d = Math.hypot(n.x - BASE_POS.x, n.y - BASE_POS.y);
  return Math.max(4, (4 + d / 45) * (1 - 0.06 * S.research.logistics));
}
function winChance(my, enemy) {
  if (my <= 0) return 0;
  const ratio = my / enemy;
  return clamp(0.5 + (ratio - 1) * 1.1, 0.03, 0.98);
}
// Returns true when a car set off.
function sendMarch(nodeId, troops, team) {
  if (freeCars() <= 0) return UI.toast(`Both cars are out. Wait for one to return.`, 'bad'), false;
  const n = S.world.nodes.find(x => x.id === nodeId); if (!n) return false;
  if (S.world.marches.some(m => m.nodeId === nodeId && m.phase === 'out')) return UI.toast('A car is already heading there.', 'bad'), false;
  const heroes = (team || defaultTeam()).filter(k => heroAtHome(k)).slice(0, 3);
  const t = { t1: Math.floor(troops.t1 || 0), t2: Math.floor(troops.t2 || 0), t3: Math.floor(troops.t3 || 0) };
  const ht = homeTroops();
  for (const k in t) t[k] = clamp(t[k], 0, ht[k]);
  if (!heroes.length && !(t.t1 + t.t2 + t.t3)) return UI.toast('Send at least one hero or troop.', 'bad'), false;
  const mt = marchTime(n);
  const id = Math.max(0, ...S.world.marches.map(m => m.id)) + 1;
  S.world.marches.push({ id, nodeId, heroes, troops: t, phase: 'out', start: now(), end: now() + mt * 1000, dur: mt, target: { x: n.x, y: n.y }, result: null });
  addLog(`Squad deployed to ${nodeName(n)} Lv.${n.level}.`);
  Sound.play('march');
  return true;
}
function nodeName(n) { return n.kind === 'boss' ? 'Abomination' : n.kind === 'cache' ? `Supply Cache (${n.res})` : 'Zombie Nest'; }
function resolveBattle(m) {
  const n = S.world.nodes.find(x => x.id === m.nodeId);
  if (!n) { m.result = { win: false, gone: true, loot: {}, dead: 0, wounded: 0 }; return; }
  const my = armyPower(m.heroes, m.troops), en = nodePower(n);
  const chance = winChance(my, en), win = Math.random() < chance;
  const mods = squadMods(m.heroes);
  let lossFrac = win ? clamp(en / (my + en) * 0.45, 0.02, 0.5) : clamp(0.35 + en / (my + en) * 0.4, 0.3, 0.8);
  lossFrac *= 1 - mods.casualty;
  let dead = 0, wounded = 0;
  const woundRatio = clamp(0.45 + 0.06 * S.research.medicine + mods.wounded, 0, 0.95);
  const losses = {}, woundedT = {};
  for (const t of TROOPS) {
    const lost = Math.round(m.troops[t.key] * lossFrac);
    losses[t.key] = lost;
    m.troops[t.key] -= lost;
    S.troops[t.key] -= lost;
    const w = Math.round(lost * woundRatio);
    woundedT[t.key] = w;
    wounded += w; dead += lost - w;
  }
  let loot = {};
  if (win) {
    loot = nodeLoot(n);
    const mult = 1 + mods.loot + 0.08 * S.research.logistics;
    for (const r in loot) if (r !== 'tokens') loot[r] = Math.floor(loot[r] * mult);
    if (n.kind === 'nest' && Math.random() < 0.12) loot.tokens = (loot.tokens || 0) + 1;
    S.stats.kills += n.level * randi(8, 15);
    if (n.kind !== 'cache') { S.stats.nests++; S.stats.maxNest = Math.max(S.stats.maxNest, n.level); }
    if (n.kind === 'boss') S.stats.bosses++;
    for (const k of m.heroes) { /* heroes gain nothing extra for now; leveled with resources */ }
    S.world.nodes = S.world.nodes.filter(x => x !== n);
    spawnNode();
  }
  m.result = { win, chance, my, en, loot, dead, wounded, woundedT, losses, name: nodeName(n), level: n.level };
  // wounded go to clinic when the squad returns
}
function finishMarch(m) {
  const r = m.result;
  if (r) {
    if (r.win) grant(r.loot);
    let space = Math.max(0, woundedCap() - S.wounded), admitted = 0;
    for (const k of ['t3', 't2', 't1']) { // best troops get beds first
      const a = Math.min(space, (r.woundedT && r.woundedT[k]) || 0);
      S.woundedT[k] += a; space -= a; admitted += a;
    }
    S.wounded += admitted;
    r.extraDead = r.wounded - admitted;
    UI.battleReport(r);
    addLog(r.win ? `Victory at ${r.name} Lv.${r.level}! Loot: ${costStr(r.loot)}` : `Defeat at ${r.name} Lv.${r.level}. The squad retreated.`, r.win ? 'good' : 'bad');
  }
  S.world.marches = S.world.marches.filter(x => x !== m);
}
function recallMarch(id) {
  const m = S.world.marches.find(x => x.id === id); if (!m || m.phase !== 'out') return;
  const elapsed = (now() - m.start) / 1000;
  m.phase = 'back'; m.start = now(); m.end = now() + elapsed * 1000; m.dur = elapsed; m.result = null;
  addLog('Squad recalled.');
}

// ---------- Night horde ----------
function cyclePhase() { return S.cycle.t < DAY_LENGTH ? 'day' : 'night'; }
// The night's outcome is decided at nightfall so the battle on screen can play out to match it.
function planNight() {
  const final = isFinalNight();
  const horde = Math.floor(tonightHorde() * (final ? 1 : rand(0.9, 1.1))), def = nightDefense();
  S.cycle.plan = { day: S.cycle.day, horde, def, win: def >= horde, final, type: nightTypeKey() };
  S.cycle.fence = 1; S.cycle.fenceCurve = 1;
  S.cycle.ab = { bonus: 0, ready: {} };
  return S.cycle.plan;
}
// ---------- Night abilities ----------
function nightActive() { return cyclePhase() === 'night' && !S.cycle.nightResolved; }
function nightBonus() { const a = S.cycle.ab; return a && S.cycle.plan && S.cycle.plan.day === S.cycle.day ? a.bonus || 0 : 0; }
function abilityCost(key) { return ABILITIES[key].cost(S.cycle.day); }
// seconds until the ability can be used again (0 = ready)
function abilityCooldown(key) { const a = S.cycle.ab; return a && a.ready[key] ? Math.max(0, a.ready[key] - S.cycle.t) : 0; }
// Returns { ok, error } or { ok: true, bonus, hits }. x, y = battlefield point (for targeted abilities).
function useAbility(key, x, y) {
  const A = ABILITIES[key];
  if (!A || !nightActive()) return { ok: false, error: 'Abilities can only be used during the night attack.' };
  if (!S.cycle.ab) S.cycle.ab = { bonus: 0, ready: {} };
  if (abilityCooldown(key) > 0) return { ok: false, error: `${A.name} is recharging.` };
  const cost = abilityCost(key);
  if (!canAfford(cost)) return { ok: false, error: `Not enough resources for ${A.name}.` };
  const plan = nightPlan(), R = typeof Render !== 'undefined' ? Render : null;
  let eff = 1, hits = 0;
  if (key === 'flare') { hits = R ? R.flareStrike(x, y) : 4; eff = 0.3 + 0.7 * Math.min(1, hits / (4 * (R ? R.crowd() : 1))); } // bigger crowds need more hits for the same bonus
  else if (key === 'airstrike') { hits = R ? R.airStrike(x, y) : 8; eff = 0.3 + 0.7 * Math.min(1, hits / (8 * (R ? R.crowd() : 1))); }
  else if (key === 'repair') { const f = S.cycle.fence == null ? 1 : S.cycle.fence; eff = f < 0.9 ? 1 : 0.35; S.cycle.fence = Math.min(1, f + 0.25); if (R) R.repairFx(); }
  else if (key === 'rally') { if (R) R.rally(8); }
  pay(cost);
  const bonus = Math.floor(plan.horde * A.bonus * eff * (key === 'flare' ? nightType().flare || 1 : 1));
  S.cycle.ab.bonus += bonus;
  S.cycle.ab.ready[key] = S.cycle.t + A.cd;
  // enough to hold the line now? the battle on screen turns in your favour
  if (!plan.win && Math.max(plan.def, nightDefense()) + nightBonus() >= plan.horde) {
    plan.win = true;
    if (R) R.turnTide();
    if (typeof UI !== 'undefined') UI.toast('⚡ The tide turns! Your defenses can hold tonight.', 'good');
    Sound.play('quest');
  }
  return { ok: true, bonus, hits };
}
function nightPlan() { const p = S.cycle.plan; return p && p.day === S.cycle.day ? p : planNight(); }
function resolveNight() {
  const day = S.cycle.day, plan = nightPlan();
  const horde = plan.horde;
  // reinforcing during the night can still save you, and so can night abilities
  const def = Math.max(plan.def, nightDefense()) + nightBonus();
  const win = def >= horde;
  const fenceLeft = clamp(S.cycle.fence == null ? 1 : S.cycle.fence, 0, 1);
  S.cycle.fence = win ? Math.max(0.05, fenceLeft) : 0;
  const rep = { day, horde, def, win, final: !!plan.final, type: plan.type || 'normal', lost: {}, survivorsLost: 0, troopsLost: 0, reward: {} };
  if (win) {
    rep.reward = plan.final ? { steel: 60 * day, food: 40 * day, wood: 40 * day, tokens: 5 } : { steel: 15 * day + 20, food: 10 * day };
    // a well-kept fence earns more salvage: 70% of the reward at 0% integrity, 120% at full
    rep.fenceMult = 0.7 + 0.5 * fenceLeft;
    const nightMult = NIGHT_TYPES[plan.type || 'normal'].reward || 1; // Blood Moon pays double
    for (const k in rep.reward) if (k !== 'tokens') rep.reward[k] = Math.floor(rep.reward[k] * rep.fenceMult * nightMult);
    grant(rep.reward);
    S.stats.nights++;
    rep.newRecord = noteNightSurvived(day);
    S.stats.kills += Math.floor(horde / 6);
    if (plan.final) {
      S.won = { day, at: now() };
      addLog(`🏆 The Final Horde is broken! Ashfall Outpost endures (Day ${day}).`, 'good');
    } else addLog(`Night ${day} survived! Defense ${fmt(def)} vs horde ${fmt(horde)}.`, 'good');
    Sound.play('victory');
  } else {
    const lossCap = NIGHT_TYPES[plan.type || 'normal'].lossCap || 0.4;
    const frac = clamp(0.15 + (horde - def) / horde * 0.25, 0.15, lossCap);
    for (const r of ['food', 'wood', 'steel']) { rep.lost[r] = Math.floor(S.res[r] * frac); S.res[r] -= rep.lost[r]; }
    rep.survivorsLost = Math.min(S.survivors, Math.ceil(S.survivors * 0.15));
    S.survivors -= rep.survivorsLost;
    const ht = homeTroops();
    for (const t of TROOPS) { const l = Math.floor(ht[t.key] * 0.2); S.troops[t.key] -= l; rep.troopsLost += l; }
    addLog(`The horde broke through on night ${day}! Lost ${costStr(rep.lost)}.`, 'bad');
    Sound.play('breach'); Sound.play('defeat');
  }
  UI.nightReport(rep);
  if (typeof Render !== 'undefined') Render.nightEnd(win);
}

// ---------- Economy simulation ----------
function simulateEconomy(dt, offline) {
  // production into building buffers
  for (const b of S.buildings) {
    const r = buildingRate(b);
    if (!Object.keys(r).length) continue;
    const mx = bufferMax(b);
    for (const k in r) b.buffer[k] = Math.min(mx[k], (b.buffer[k] || 0) + r[k] * dt);
  }
  // auto-collect: whole units flow straight into storage. If storage is full, production waits in the
  // building (up to its own buffer limit) and flows in as soon as there is room again.
  autoCollect(dt, offline);
  // food upkeep
  S.res.food -= foodUpkeep() * dt;
  if (S.res.food < 0) {
    S.res.food = 0;
    S.starveTimer += dt;
    if (S.starveTimer >= 12) {
      S.starveTimer = 0;
      if (S.survivors > 0) { S.survivors--; if (!offline) addLog('A survivor left the outpost due to starvation.', 'bad'); }
      else if (totalTroops() > 0) { const k = S.troops.t1 > 0 ? 't1' : S.troops.t2 > 0 ? 't2' : 't3'; if (homeTroops()[k] > 0) S.troops[k]--; if (!offline) addLog('A soldier deserted — no food.', 'bad'); }
    }
  } else S.starveTimer = 0;
  // survivors arrive
  if (S.survivors + totalTroops() < survivorCap() + troopCap() && S.survivors < survivorCap() && S.res.food > 0) {
    S.survivorTimer += dt;
    const every = 7;
    while (S.survivorTimer >= every && S.survivors < survivorCap()) { S.survivorTimer -= every; S.survivors++; }
  } else S.survivorTimer = 0;
  // clinic healing
  if (S.wounded > 0 && clinicLevel()) {
    S.healTimer = (S.healTimer || 0) + dt * clinicLevel();
    while (S.healTimer >= 4 && S.wounded > 0) {
      S.healTimer -= 4;
      const k = ['t3', 't2', 't1'].find(k => S.woundedT[k] > 0) || 't1';
      S.woundedT[k] = Math.max(0, S.woundedT[k] - 1); S.wounded--; S.troops[k]++;
    }
  }
  if (S.wounded > woundedCap()) { // beds lost: trim lowest tiers first
    let over = S.wounded - woundedCap();
    for (const k of ['t1', 't2', 't3']) { const d = Math.min(over, S.woundedT[k]); S.woundedT[k] -= d; over -= d; }
    S.wounded = woundedCap();
  }
  const cap = storageCap();
  for (const r in S.res) S.res[r] = Math.min(S.res[r], cap);
}

function tick(dt) {
  const t = now();
  simulateEconomy(dt, false);
  updateEvents();
  // building jobs
  for (const b of S.buildings) if (b.job && t >= b.job.end) finishJob(b);
  // training
  if (S.trainJob && t >= S.trainJob.end) {
    const j = S.trainJob; S.troops[j.tier] += j.count; S.stats.trained += j.count; S.trainJob = null;
    addLog(`${j.count} ${TROOPS.find(x => x.key === j.tier).name}(s) ready for duty.`, 'good');
    Sound.play('levelup');
  }
  // research
  if (S.researchJob && t >= S.researchJob.end) {
    const j = S.researchJob; S.research[j.key]++; S.researchJob = null;
    addLog(`Research complete: ${TECHS[j.key].name} Lv.${S.research[j.key]}.`, 'good');
    Sound.play('complete');
  }
  // march
  for (const m of [...S.world.marches]) {
    if (t < m.end) continue;
    if (m.phase === 'out') {
      resolveBattle(m);
      const back = m.dur;
      m.phase = 'back'; m.start = t; m.end = t + back * 1000;
      if (m.result && !m.result.gone) Sound.play(m.result.win ? 'victory' : 'defeat');
      if (m.result && !m.result.gone) UI.toast(m.result.win ? `⚔️ Victory! Squad returning with loot.` : `☠️ Defeat. Squad retreating.`, m.result.win ? 'good' : 'bad');
    } else finishMarch(m);
  }
  // day/night
  const prevPhase = cyclePhase();
  S.cycle.t += dt;
  if (prevPhase === 'day' && cyclePhase() === 'night') {
    S.cycle.nightResolved = false;
    if (S.event) expireEvent(); // unanswered day event (refused raiders join the horde)
    planNight();
    addLog(`Night ${S.cycle.day} falls. The horde is coming!`, 'bad');
    if (typeof Render !== 'undefined') Render.nightStart();
    Sound.play('nightHorn'); Sound.setMood('night');
    const nt = nightType();
    if (typeof UI !== 'undefined') UI.banner(`NIGHT ${S.cycle.day}`, nightTypeKey() === 'normal' ? 'The horde is coming' : `${nt.icon} ${nt.name} · ${nt.short}`, nightTypeKey() === 'bloodmoon' ? 'night blood' : 'night');
  }
  if (cyclePhase() === 'night' && !S.cycle.nightResolved) {
    // Fence integrity drains along a curve toward the planned result, but only while zombies are actually
    // hitting the fence. Once the horde is dead the fence holds. (On the world map the battle isn't
    // simulated, so it drains on the curve.) Losing nights always drain, since reinforcements keep coming.
    const plan = nightPlan(), p = clamp((S.cycle.t - DAY_LENGTH) / (NIGHT_LENGTH * 0.75), 0, 1);
    const dmg = plan.win ? clamp(plan.horde / Math.max(1, plan.def), 0, 1) * 0.85 : 1;
    const curve = 1 - dmg * Math.pow(p, 1.4), prev = S.cycle.fenceCurve == null ? curve : S.cycle.fenceCurve;
    const watching = typeof Render !== 'undefined' && Render.getMode() === 'base';
    // the swarm on screen is bigger than the "real" horde (Render.crowd()), so attackers count in proportion
    const pressure = !plan.win || !watching ? 1 : Math.min(1, Render.attackingCount() / Render.crowd());
    if (S.cycle.fence == null) S.cycle.fence = 1;
    if (!plan.win) {
      // losing: drain in proportion, so the fence always hits 0% exactly when the horde breaks through —
      // even after Emergency Repairs (repairs buy bonus defense, not a different ending)
      if (prev > 0) S.cycle.fence = clamp(S.cycle.fence * Math.min(1, curve / prev), 0, 1);
    } else if (pressure > 0) S.cycle.fence = clamp(S.cycle.fence - Math.max(0, prev - curve) * pressure, 0, 1);
    S.cycle.fenceCurve = curve;
  }
  if (cyclePhase() === 'night' && !S.cycle.nightResolved && S.cycle.t >= DAY_LENGTH + NIGHT_LENGTH * 0.75) {
    S.cycle.nightResolved = true;
    resolveNight();
  }
  if (S.cycle.t >= CYCLE_LENGTH) {
    S.cycle.t -= CYCLE_LENGTH; S.cycle.day++; addLog(`Dawn of day ${S.cycle.day}.`, 'info');
    S.cycle.plan = null; S.cycle.fence = 1; S.cycle.fenceCurve = 1;
    Sound.play('dawn'); Sound.setMood('day');
    const nt = nightType();
    if (typeof UI !== 'undefined') UI.banner(`DAY ${S.cycle.day}`, nightTypeKey() === 'normal' ? 'The sun rises over the wasteland' : `Scouts warn: tonight is a ${nt.icon} ${nt.name}`, 'day');
    if (nightTypeKey() !== 'normal') addLog(`Scouts warn: tonight is a ${nt.name}. ${nt.tip}`, 'bad');
  }
}

// ---------- Quests ----------
function currentQuest() { return QUESTS[S.questIdx] || null; }
function claimQuest() {
  const q = currentQuest();
  if (!q || !q.check(S)) return;
  grant(q.reward);
  Sound.play('quest');
  UI.toast(`Quest complete! ${costStr(q.reward)}`, 'good');
  S.questIdx++;
}
