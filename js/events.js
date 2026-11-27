// ============================================================
//  Ashfall: Last Outpost — daytime events (choice cards)
//  Once or twice a day something happens at the gate and the
//  player picks how to respond. Amounts scale with storage, so
//  the choices matter early and late.
// ============================================================

const EVENT_MIN_DAY = 2;          // no events on day 1
const EVENTS_PER_DAY = 2;
const RAIDER_HORDE_MULT = 1.2;    // raiders who are refused join tonight's horde

const evPct = f => Math.max(20, Math.round(storageCap() * f / 10) * 10);
const evPick = a => a[Math.floor(Math.random() * a.length)];
const curEvent = () => S.event;

// Each event: can() — may it appear now; make() — the card's data; choices(d) — buttons.
// A choice: { label, cost?, note?, can?, run(d) -> outcome text }.
const EVENTS = {
  trader: {
    icon: '🐫', title: 'Trader Caravan',
    can: () => true,
    make() {
      const [give, get] = evPick([['food', 'steel'], ['wood', 'steel'], ['food', 'wood'], ['wood', 'food'], ['steel', 'food'], ['steel', 'wood']]);
      return { give, get, giveAmt: evPct(0.1), getAmt: evPct(give === 'steel' ? 0.16 : 0.13) };
    },
    text: d => `A caravan of armed traders stops at the gate. They offer ${RES_ICON[d.get]} <b>${fmt(d.getAmt)}</b> for ${RES_ICON[d.give]} <b>${fmt(d.giveAmt)}</b>.`,
    choices: d => [
      { label: 'Trade', cost: { [d.give]: d.giveAmt }, run: () => { grant({ [d.get]: d.getAmt }); return `Deal done: +${fmt(d.getAmt)} ${RES_ICON[d.get]}.`; } },
      { label: 'Decline', run: () => 'The caravan moves on.' },
    ],
  },
  refugees: {
    icon: '🧳', title: 'Refugees at the Gate',
    can: () => survivorCap() - S.survivors >= 3,
    make: () => ({ n: Math.max(3, Math.min(survivorCap() - S.survivors, Math.round(survivorCap() * 0.07))), food: evPct(0.05) }),
    text: d => `<b>${d.n}</b> exhausted survivors beg to be let in. Some of them are coughing — a few may be infected.`,
    choices: d => [
      { label: 'Let them in', note: '25% risk', run: () => {
        if (Math.random() < 0.25) {
          const lost = Math.ceil(d.n * 0.6), ht = homeTroops(); let troopsLost = 0;
          for (const t of TROOPS) { const l = Math.floor(ht[t.key] * 0.05); S.troops[t.key] -= l; troopsLost += l; }
          S.survivors = Math.max(0, S.survivors + d.n - lost);
          return `☣️ Infection! ${lost} turned inside the walls. Net +${d.n - lost} survivors, ${troopsLost} troops lost.`;
        }
        S.survivors = Math.min(survivorCap(), S.survivors + d.n);
        return `They were clean. +${d.n} survivors.`;
      } },
      { label: 'Quarantine first', cost: { food: d.food }, run: () => { S.survivors = Math.min(survivorCap(), S.survivors + d.n); return `After a safe quarantine, +${d.n} survivors join you.`; } },
      { label: 'Turn away', run: () => 'You close the gate. The refugees disappear into the ash.' },
    ],
  },
  raiders: {
    icon: '🏴', title: 'Raider Ultimatum',
    can: () => S.cycle.day >= 4 && S.cycle.raiders !== S.cycle.day,
    make: () => ({ wood: evPct(0.08), steel: evPct(0.09) }),
    text: d => `A raider gang demands ${RES_ICON.wood} <b>${fmt(d.wood)}</b>. Refuse, and they will attack tonight alongside the horde (+${Math.round((RAIDER_HORDE_MULT - 1) * 100)}% horde).`,
    choices: d => [
      { label: 'Pay', cost: { wood: d.wood }, run: () => 'The raiders take the wood and leave.' },
      { label: 'Ambush them', note: 'lose ~8% troops', can: () => totalTroops() >= 10, run: () => {
        const ht = homeTroops(); let lost = 0;
        for (const t of TROOPS) { const l = Math.ceil(ht[t.key] * 0.08); S.troops[t.key] -= Math.min(l, ht[t.key]); lost += Math.min(l, ht[t.key]); }
        grant({ steel: d.steel });
        return `Ambush! The raiders are routed. ${lost} troops lost, +${fmt(d.steel)} ${RES_ICON.steel} looted.`;
      } },
      { label: 'Refuse', run: () => { S.cycle.raiders = S.cycle.day; return `The raiders swear revenge. Tonight's horde is ${Math.round((RAIDER_HORDE_MULT - 1) * 100)}% stronger.`; } },
    ],
    expire: () => { S.cycle.raiders = S.cycle.day; return 'No answer to the raiders — they join tonight\'s horde!'; },
  },
  radio: {
    icon: '📡', title: 'Faint Radio Signal',
    can: () => true,
    make: () => ({ food: evPct(0.04), res: evPick(['food', 'wood', 'steel']), amt: evPct(0.12) }),
    text: () => 'A weak signal crackles through the static, repeating coordinates. It could be survivors with supplies… or nothing at all.',
    choices: d => [
      { label: 'Send scouts', cost: { food: d.food }, note: '60% chance', run: () => {
        if (Math.random() < 0.6) { grant({ tokens: 1, [d.res]: d.amt }); return `The scouts found a stash: +1 📻 Radio Token and +${fmt(d.amt)} ${RES_ICON[d.res]}.`; }
        return 'Only an abandoned radio, still looping its message. The scouts return empty-handed.';
      } },
      { label: 'Ignore', run: () => 'The signal fades into static.' },
    ],
  },
  crate: {
    icon: '🔒', title: 'Locked Military Crate',
    weight: 2, // the mini-game turns up more often than the other events
    can: () => true,
    make: () => ({}),
    text: () => 'Scouts drag in a sealed army crate with a three-pin lock. Pick it carefully — the better you do, the better the prize you can choose.',
    choices: () => [
      { label: '🔓 Pick the lock', note: 'mini-game', game: 'lockpick', run: () => 'You kneel at the crate and get to work…' },
      { label: 'Leave it', run: () => 'The crate is left to rust.' },
    ],
  },
  supply: {
    icon: '🪂', title: 'Supply Drop',
    can: () => true,
    make: () => ({ amt: evPct(0.12) }),
    text: d => 'A crate on a tattered parachute lands just outside the fence. There is only time to haul in one load before the infected swarm it.',
    choices: d => ['food', 'wood', 'steel'].map(r => ({ label: `${RES_ICON[r]} ${fmt(d.amt)}`, run: () => { grant({ [r]: d.amt }); return `Hauled in +${fmt(d.amt)} ${RES_ICON[r]}.`; } })),
  },
};

// Called every tick. Schedules up to EVENTS_PER_DAY cards in daylight; an unanswered card expires at dusk.
function updateEvents() {
  const c = S.cycle;
  if (!c.ev || c.ev.day !== c.day) c.ev = { day: c.day, count: 0, next: Math.max(c.t + 8, rand(18, 35)) };
  if (cyclePhase() === 'night') {
    if (S.event) expireEvent();
    return;
  }
  if (S.event || c.day < EVENT_MIN_DAY || c.ev.count >= EVENTS_PER_DAY || c.t < c.ev.next || c.t > DAY_LENGTH - 20) return;
  const keys = Object.keys(EVENTS).filter(k => EVENTS[k].can() && k !== c.ev.last);
  if (!keys.length) return;
  const pool = keys.flatMap(k => Array(EVENTS[k].weight || 1).fill(k));
  const key = evPick(pool);
  S.event = { key, day: c.day, d: EVENTS[key].make() };
  c.ev.count++; c.ev.last = key; c.ev.next = c.t + rand(35, 55);
  addLog(`${EVENTS[key].icon} ${EVENTS[key].title}: a decision is waiting.`, 'info');
  Sound.play('recruit');
}
function eventChoices() { const e = curEvent(); return e ? EVENTS[e.key].choices(e.d) : []; }
function chooseEvent(i) {
  const e = curEvent(); if (!e) return { ok: false };
  const ch = eventChoices()[i]; if (!ch) return { ok: false };
  if (ch.can && !ch.can()) return { ok: false, error: 'You cannot do that right now.' };
  if (ch.cost && !canAfford(ch.cost)) return { ok: false, error: 'Not enough resources.' };
  if (ch.cost) pay(ch.cost);
  const text = ch.run(e.d);
  S.event = null;
  if (ch.game) return { ok: true, text, game: ch.game };
  addLog(`${EVENTS[e.key].icon} ${text}`, /infect|revenge|stronger|lost|empty|static/i.test(text) ? 'bad' : 'good');
  return { ok: true, text };
}
function expireEvent() {
  const e = curEvent(); if (!e) return;
  const E = EVENTS[e.key];
  const text = E.expire ? E.expire() : `${E.title}: the moment has passed.`;
  S.event = null;
  addLog(`${E.icon} ${text}`, E.expire ? 'bad' : 'info');
  if (typeof UI !== 'undefined' && E.expire) UI.toast(`${E.icon} ${text}`, 'bad');
}

// ---------- Crate mini-game prizes ----------
// score = pins set (0–3). 3: choose one of three big prizes, 2: choose one of three smaller ones,
// 1: a small prize is given, 0: the lock jams.
function cratePrizes(score) {
  const big = score >= 3;
  if (score <= 0) return { mode: 'none', list: [] };
  if (score === 1) { const r = evPick(['food', 'wood', 'steel']), amt = evPct(0.1); return { mode: 'given', list: [{ icon: RES_ICON[r], label: `${fmt(amt)} ${RES_ICON[r]}`, desc: 'Supplies rattling around the crate.', grant: () => grant({ [r]: amt }) }] }; }
  const n = big ? 2 : 1, amt = evPct(big ? 0.18 : 0.09);
  return { mode: 'choose', list: [
    { icon: '⚡', label: `${n}× Haste`, desc: `Finish ${n === 1 ? 'a building upgrade' : 'two building upgrades'} instantly — use it from a building's panel.`, grant: () => { S.haste = (S.haste || 0) + n; } },
    { icon: '📦', label: `${fmt(amt)} each`, desc: `${RES_ICON.food} ${RES_ICON.wood} ${RES_ICON.steel} — ${fmt(amt)} of every resource.`, grant: () => grant({ food: amt, wood: amt, steel: amt }) },
    { icon: '📻', label: `${n}× Radio Token`, desc: 'Recruit new heroes from the radio.', grant: () => grant({ tokens: n }) },
  ] };
}
