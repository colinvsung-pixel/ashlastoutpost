// ============================================================
//  Ashfall: Last Outpost — static game data & balance tables
// ============================================================

const GRID_COLS = 14;
const GRID_ROWS = 10;
const HQ_POS = { x: 6, y: 4 };           // HQ occupies 2x2 starting here
const START_CLEAR = { x0: 3, y0: 2, x1: 10, y1: 7 }; // inclusive cleared area

const BUILDER_COUNT = 3;
const FREE_SPEEDUP_SEC = 15;

const DAY_LENGTH = 110;   // seconds of daylight
const NIGHT_LENGTH = 40;  // seconds of night (horde attack)
const CYCLE_LENGTH = DAY_LENGTH + NIGHT_LENGTH;
const COLLECT_CYCLE = 6;  // seconds for a production building's ring to fill and deliver a batch

// Win goal: hold out until night WIN_NIGHT, when the Final Horde attacks. Beat it to win.
const WIN_NIGHT = 30;
const MARCH_SLOTS = 2; // expedition cars: squads that can be out on the world map at once
const FINAL_HORDE_MULT = 1.3; // the Final Horde is this much stronger than a normal night 30
// Horde growth: +26% a night early on, then it slows so late-game building can keep up.
const HORDE_EARLY_GROWTH = 1.26;
const HORDE_SLOW_FROM = 20;      // nights after this grow by HORDE_LATE_GROWTH instead
const HORDE_LATE_GROWTH = 1.12;
// Each level of a building / research takes this much longer than the last.
const BUILD_TIME_GROWTH = 1.35;
const RESEARCH_TIME_GROWTH = 1.35;

const BLD = {
  hq: {
    name: 'Command Center', icon: '🏛️', size: 2, max: 1, unlock: 1, maxLevel: 15,
    color: '#8a6f4e', cost: { wood: 120, steel: 60 }, time: 20,
    desc: 'Heart of the outpost. Its level caps every other building, raises storage and unlocks new structures.'
  },
  farm: {
    name: 'Hydro Farm', icon: '🌽', max: 5, unlock: 1, color: '#5d7f39',
    cost: { wood: 40 }, time: 5, prod: { food: 0.9 },
    desc: 'Grows food. Everyone at the outpost eats, soldiers more than civilians.'
  },
  mill: {
    name: 'Lumber Yard', icon: '🪵', max: 5, unlock: 1, color: '#80522e',
    cost: { food: 30 }, time: 5, prod: { wood: 0.7 },
    desc: 'Salvages and cuts wood, the main construction material.'
  },
  foundry: {
    name: 'Scrap Foundry', icon: '⚙️', max: 4, unlock: 1, color: '#5c6670',
    cost: { wood: 80, food: 40 }, time: 10, prod: { steel: 0.35 },
    desc: 'Melts scrap into steel for weapons, towers and advanced buildings.'
  },
  shelter: {
    name: 'Shelter', icon: '🏚️', max: 4, unlock: 1, color: '#6d5a48',
    cost: { wood: 50 }, time: 6,
    desc: 'Houses survivors. Survivors boost production and can be trained into troops.'
  },
  barracks: {
    name: 'Barracks', icon: '🪖', max: 1, unlock: 1, color: '#4f5d3a',
    cost: { wood: 80, food: 60 }, time: 10,
    desc: 'Trains troops. Higher levels raise troop capacity and unlock stronger units.'
  },
  wall: {
    name: 'Barricade', icon: '🧱', max: 6, unlock: 1, color: '#7b5c4a',
    cost: { wood: 60 }, time: 6, def: 18,
    desc: 'Adds defense against the nightly horde.'
  },
  tower: {
    name: 'Watchtower', icon: '🗼', max: 4, unlock: 2, color: '#59606b',
    cost: { wood: 90, steel: 50 }, time: 12, def: 35,
    desc: 'Lookout tower with a machine gun and searchlight. Fires fast bursts at the nearest zombie.'
  },
  sniper: {
    name: 'Sniper Nest', icon: '🎯', max: 2, unlock: 3, color: '#4d5a3c',
    cost: { wood: 150, steel: 130 }, time: 20, def: 55,
    desc: 'Camouflaged high perch with a long rifle. Huge range, slow but devastating shots — picks off the toughest monsters first.'
  },
  flamer: {
    name: 'Flame Bunker', icon: '🔥', max: 2, unlock: 4, color: '#6b6560',
    cost: { wood: 120, steel: 180, food: 60 }, time: 25, def: 70,
    desc: 'Concrete bunker with a flamethrower. Short range, but roasts every zombie in its cone and leaves them burning.'
  },
  mortar: {
    name: 'Mortar Pit', icon: '💣', max: 2, unlock: 5, color: '#5c5040',
    cost: { wood: 200, steel: 240 }, time: 30, def: 90,
    desc: 'Sandbagged mortar emplacement. Lobs explosive shells into the thickest part of the horde.'
  },
  tesla: {
    name: 'Tesla Coil', icon: '⚡', max: 2, unlock: 6, color: '#4a5a70',
    cost: { wood: 180, steel: 320, food: 80 }, time: 35, def: 100,
    desc: 'High-voltage coil. Lightning arcs from zombie to zombie, chaining through packs and stunning everything it hits.'
  },
  clinic: {
    name: 'Clinic', icon: '🏥', max: 1, unlock: 2, color: '#8b8f96',
    cost: { wood: 100, steel: 40 }, time: 12,
    desc: 'Treats wounded troops so they return to duty. Without beds, the wounded die.'
  },
  warehouse: {
    name: 'Warehouse', icon: '📦', max: 2, unlock: 2, color: '#7d6a3e',
    cost: { wood: 120, food: 40 }, time: 10,
    desc: 'Raises resource storage capacity.'
  },
  workshop: {
    name: 'Workshop', icon: '🔬', max: 1, unlock: 3, color: '#3f6470',
    cost: { wood: 200, steel: 120 }, time: 20,
    desc: 'Researches technology. Its level caps tech levels.'
  },
};

// Live combat stats for the night battle animation (range in tiles, cd = seconds between attacks)
const TOWER_STATS = {
  tower:  { kind: 'mg',     range: 3.6, dmg: 1,   cd: 1.1, burst: 4, turn: 7,   label: 'Machine gun' },
  sniper: { kind: 'sniper', range: 7.5, dmg: 6,   cd: 2.4, aim: 0.65, turn: 2.6, label: 'Sniper rifle' },
  flamer: { kind: 'flame',  range: 2.6, dmg: 3,   cd: 0,   turn: 5,   label: 'Flamethrower (per second)' },
  mortar: { kind: 'mortar', range: 6.5, min: 1.6, dmg: 4, cd: 3.4, splash: 1.0, turn: 3, label: 'Mortar shell (splash)' },
  tesla:  { kind: 'tesla',  range: 3.4, dmg: 2.2, cd: 1.7, chain: 4, stun: 0.9, turn: 99, label: 'Chain lightning' },
};
function towerStats(type, level) {
  const b = TOWER_STATS[type]; if (!b) return null;
  const L = Math.max(1, level);
  return { ...b, dmg: b.dmg * (1 + 0.15 * (L - 1)), cd: b.cd / (1 + 0.1 * (L - 1)), range: b.range * (1 + 0.03 * (L - 1)) };
}

const BUILD_ORDER = ['farm', 'mill', 'foundry', 'shelter', 'barracks', 'wall', 'tower', 'sniper', 'flamer', 'mortar', 'tesla', 'clinic', 'warehouse', 'workshop'];

// Night types: most nights are ordinary; some are special and are announced at dawn so you can prepare.
// def: multipliers on a building type's defense that night (towers, sniper, mortar, wall ...; 'all' = every building)
// horde: horde power multiplier · reward: salvage multiplier · flare: Flare Strike bonus multiplier
// lossCap: most of your food/wood/steel a breach can take that night (default 40%)
const NIGHT_TYPES = {
  normal:   { name: 'Ordinary Night', icon: '🌙', tip: '' },
  runners:  { name: 'Runner Night',   icon: '🏃', short: 'Watchtowers, Flame Bunkers & Tesla +50%', tip: 'Fast, frail runners. Watchtowers, Flame Bunkers and Tesla Coils get +50% defense.', def: { tower: 1.5, flamer: 1.5, tesla: 1.5 } },
  brutes:   { name: 'Brute Night',    icon: '🦍', short: 'Snipers & Mortars +50% · Barricades 75%', tip: 'Fewer, huge brutes. Sniper Nests and Mortar Pits get +50%; Barricades only 75%.', def: { sniper: 1.5, mortar: 1.5, wall: 0.75 } },
  fog:      { name: 'Fog Night',      icon: '🌫️', short: 'Tower range cut · Flares +50%', tip: 'Thick fog: tower range is cut and buildings defend at 85%. Flares light it up (+50% Flare bonus).', def: { all: 0.85 }, flare: 1.5 },
  bloodmoon:{ name: 'Blood Moon',     icon: '🩸', short: 'Horde +25% · double salvage', tip: 'A blood moon rises: a 25% stronger horde, but double the salvage. A breach loots at most 25% of your stock.', horde: 1.25, reward: 2, lossCap: 0.25 },
};
const SPECIAL_NIGHT_FROM = 4;    // nights before this are always ordinary
const SPECIAL_NIGHT_CHANCE = 0.4;
const BLOOD_MOON_EVERY = 10;     // every Nth night (not the Final Horde)

// Night abilities: used during the horde attack. Each use adds bonus defense for that night
// (a share of the horde's power), so good timing can turn a close loss into a win.
const ABILITIES = {
  flare:  { name: 'Flare Strike',     icon: '🔥', key: '1', cd: 8, bonus: 0.05, cost: d => ({ steel: 15 * d }), target: true,
            aim: 'Tap the battlefield where the flare should land. (Esc to cancel)',
            desc: 'Tap the battlefield: a blast sets every zombie nearby on fire. Hit more zombies for a bigger bonus.' },
  repair: { name: 'Emergency Repair', icon: '🧱', key: '2', cd: 10, bonus: 0.04, cost: d => ({ wood: 25 * d }),
            desc: 'Patch the fence: +25% integrity. Worth more when the fence is damaged.' },
  rally:  { name: 'Rally',            icon: '📢', key: '3', cd: 18, bonus: 0.07, cost: d => ({ food: 30 * d }),
            desc: 'Your defenders fire 3× faster for 8 seconds.' },
  airstrike: { name: 'Air Strike',    icon: '✈️', key: '4', cd: 25, bonus: 0.08, cost: d => ({ steel: 25 * d, food: 20 * d }), target: true, band: true,
            aim: 'Tap the battlefield: a jet drops a line of bombs across that spot. (Esc to cancel)',
            desc: 'Call in a jet: a carpet of bombs across a strip of the battlefield. Line it up through the thickest crowd.' },
};

const TROOPS = [
  { key: 't1', name: 'Scavenger',    icon: '🔪', power: 4,  cost: { food: 15, steel: 5 },  time: 1.2, req: 1 },
  { key: 't2', name: 'Rifleman',     icon: '🔫', power: 10, cost: { food: 25, steel: 15 }, time: 2.0, req: 4 },
  { key: 't3', name: 'Heavy Gunner', icon: '💥', power: 24, cost: { food: 45, steel: 35 }, time: 3.5, req: 8 },
];

const TECHS = {
  agri:     { name: 'Hydroponics',   icon: '🌱', desc: '+8% food production',       max: 10 },
  forestry: { name: 'Salvage Saws',  icon: '🪚', desc: '+8% wood production',       max: 10 },
  metal:    { name: 'Smelting',      icon: '🔥', desc: '+8% steel production',      max: 10 },
  weapons:  { name: 'Gunsmithing',   icon: '🔫', desc: '+7% troop power',           max: 10 },
  fort:     { name: 'Fortification', icon: '🛡️', desc: '+10% base defense',         max: 10 },
  medicine: { name: 'Field Medicine',icon: '💊', desc: '+6% of casualties become wounded instead of dead', max: 10 },
  logistics:{ name: 'Logistics',     icon: '🚚', desc: '-6% march time, +8% loot',  max: 10 },
  construct:{ name: 'Engineering',   icon: '🏗️', desc: '-5% build time',            max: 10 },
};

const HEROES = {
  bram:   { name: 'Bram Kessler',      title: 'Scrap Brawler',    rarity: 'R',   icon: '🥊', atk: 30, def: 30, skill: 'Scrapper: +15% loot from expeditions', color: '#b8743a' },
  sparks: { name: 'Lin "Sparks" Hale', title: 'Field Engineer',   rarity: 'R',   icon: '🔧', atk: 18, def: 22, skill: 'Rigging: -10% build time while at base', color: '#c9a227' },
  ilsa:   { name: 'Dr. Ilsa Brandt',   title: 'Combat Medic',     rarity: 'SR',  icon: '💉', atk: 16, def: 30, skill: 'Triage: +20% of casualties saved as wounded', color: '#d94f6a' },
  mara:   { name: 'Mara Voss',         title: 'Wasteland Ranger', rarity: 'SR',  icon: '🏹', atk: 44, def: 20, skill: 'Volley: +10% squad attack', color: '#5aa05a' },
  dutch:  { name: 'Dutch Okafor',      title: 'Riot Breaker',     rarity: 'SR',  icon: '🛡️', atk: 22, def: 48, skill: 'Bulwark: -15% casualties', color: '#4f7fc4' },
  kaito:  { name: 'Kaito Rourke',      title: 'Ghost Sniper',     rarity: 'SSR', icon: '🎯', atk: 78, def: 24, skill: 'Headshot: +18% squad attack', color: '#9b6be0' },
  nova:   { name: 'Nova Reyes',        title: 'Flame Warden',     rarity: 'SSR', icon: '🔥', atk: 62, def: 44, skill: 'Inferno: +25% base defense at night when home', color: '#ef6c2f' },
};

const RARITY_ROLL = [ ['R', 0.55], ['SR', 0.35], ['SSR', 0.10] ];
const RARITY_COLOR = { R: '#6fa8dc', SR: '#b07be6', SSR: '#f2b33d' };

// Quests: check(state) -> bool, reward object
const QUESTS = [
  { text: 'Build a Hydro Farm',             check: s => countB(s, 'farm') >= 1,      reward: { wood: 100 } },
  { text: 'Build a Lumber Yard',            check: s => countB(s, 'mill') >= 1,      reward: { food: 100 } },
  { text: 'Build a Shelter',                check: s => countB(s, 'shelter') >= 1,   reward: { wood: 80, food: 80 } },
  { text: 'Build a Barracks',               check: s => countB(s, 'barracks') >= 1,  reward: { food: 120, steel: 40 } },
  { text: 'Train 10 troops',                check: s => s.stats.trained >= 10,        reward: { tokens: 1 }, progress: s => [s.stats.trained, 10] },
  { text: 'Recruit a new hero',             check: s => s.heroes.length >= 2,         reward: { food: 150, wood: 150 } },
  { text: 'Clear a Lv.1 Zombie Nest',       check: s => s.stats.nests >= 1,           reward: { steel: 100 } },
  { text: 'Build a Barricade',              check: s => countB(s, 'wall') >= 1,      reward: { wood: 120 } },
  { text: 'Build a Scrap Foundry',          check: s => countB(s, 'foundry') >= 1,   reward: { steel: 80 } },
  { text: 'Upgrade Command Center to Lv.2', check: s => hqLevel(s) >= 2,              reward: { tokens: 1 } },
  { text: 'Survive 2 nights',               check: s => s.stats.nights >= 2,          reward: { food: 300, steel: 120 }, progress: s => [s.stats.nights, 2] },
  { text: 'Build a Clinic',                 check: s => countB(s, 'clinic') >= 1,    reward: { wood: 250 } },
  { text: 'Build a Watchtower',             check: s => countB(s, 'tower') >= 1,     reward: { steel: 150 } },
  { text: 'Clear 5 Zombie Nests (any level)', check: s => s.stats.nests >= 5,         reward: { tokens: 1 }, progress: s => [s.stats.nests, 5] },
  { text: 'Upgrade Command Center to Lv.3', check: s => hqLevel(s) >= 3,              reward: { wood: 400, steel: 200 } },
  { text: 'Build a Workshop',               check: s => countB(s, 'workshop') >= 1,  reward: { steel: 250 } },
  { text: 'Complete a research',            check: s => techTotal(s) >= 1,            reward: { tokens: 1 } },
  { text: 'Clear a Lv.5 Zombie Nest',       check: s => s.stats.maxNest >= 5,         reward: { tokens: 2 } },
  { text: 'Defeat an Abomination',          check: s => s.stats.bosses >= 1,          reward: { tokens: 2 } },
  { text: 'Upgrade Command Center to Lv.5', check: s => hqLevel(s) >= 5,              reward: { tokens: 2, steel: 500 } },
  { text: 'Survive 10 nights',              check: s => s.stats.nights >= 10,         reward: { tokens: 3 }, progress: s => [s.stats.nights, 10] },
  { text: 'Clear a Lv.10 Zombie Nest',      check: s => s.stats.maxNest >= 10,        reward: { tokens: 3 } },
  { text: 'Upgrade Command Center to Lv.8', check: s => hqLevel(s) >= 8,              reward: { tokens: 3 } },
];

function countB(s, type) { return s.buildings.filter(b => b.type === type && b.level > 0).length; }
function hqLevel(s) { const h = s.buildings.find(b => b.type === 'hq'); return h ? h.level : 1; }
function techTotal(s) { return Object.values(s.research).reduce((a, b) => a + b, 0); }
