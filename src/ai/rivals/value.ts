import type { PlayerId, RivalsLocation, RivalsPrincipality, RivalsResource, RivalsThemeSet } from '@/game/types';
import { RIVALS_RESOURCES } from '@/game/types';
import {
  RIVALS_BASIC_DRAW_CARDS,
  RIVALS_CARDS,
  RIVALS_CENTER_COSTS,
  RIVALS_THEME_DRAW_CARDS,
  getRivalsScenario,
  type RivalsCardDef,
} from '@/game/modules/rivals/catalogue';
import {
  cardAtLocation,
  commercePoints,
  countPrincipalityCard,
  handLimit,
  heroCount,
  isSiteLocation,
  legalLocationsForCard,
  nextAdvantageHolder,
  placedCardsOf,
  principalityCards,
  rivalsThemeSetsInPlay,
  skillPoints,
  strengthPoints,
  tradeShipCount,
} from '@/game/modules/rivals/state';
import { rivalsCardCost } from '@/game/modules/rivals';
import { aiActionValue, aiCardValue, aiLocationValue } from './sets';
import {
  brigandCount,
  capacity,
  cardDef,
  hasCard,
  regionsAt,
  scenarioHas,
  viewOf,
  type Cost,
  type Res,
  type RivalsView,
} from './view';

// Card and resource values for the Rivals heuristic, in "resource cards":
// a victory point is worth VP cards. Everything here reads public
// information only (both principalities, the token holders, the face-up
// stack, stack sizes) plus the AI's own hand.

export const VP = 5;

const BASE_WEIGHT: Res = { wood: 1, brick: 1, sheep: 0.9, wheat: 1.1, ore: 1.1, gold: 0.8 };

export function resWeight(v: RivalsView, r: RivalsResource): number {
  if (r === 'gold') return v.theme ? 1.0 : 0.7;
  return BASE_WEIGHT[r];
}

// What the next center card (road + settlement, or city) still needs: the
// resources that keep their full price.
export function centerNeeds(v: RivalsView): Cost {
  const r = v.state.rivals;
  const out: Cost = {};
  const add = (c: Cost) => {
    for (const k of RIVALS_RESOURCES) out[k] = Math.max(out[k] ?? 0, c[k] ?? 0);
  };
  if (r.settlementsLeft > 0 && r.regionDeck.length >= 2) {
    if (v.p.roadLeft || v.p.roadRight) add(RIVALS_CENTER_COSTS.settlement);
    else if (r.roadsLeft > 0) {
      add({ brick: 3, wood: 2, wheat: 1, sheep: 1 });
    }
  }
  if (r.citiesLeft > 0 && v.p.settlements.some((s) => !s.isCity)) add(RIVALS_CENTER_COSTS.city);
  return out;
}

// What spending one `r` costs us: full weight while a center card needs
// it, less otherwise, much less when its regions are (nearly) full and
// production would go to waste.
export function price(v: RivalsView, r: RivalsResource, needs: Cost = centerNeeds(v)): number {
  let f = (needs[r] ?? 0) > 0 ? 1.0 : 0.65;
  const cap = capacity(v.p, r);
  if (cap > 0 && v.have[r] >= cap - 1) f *= 0.6;
  if (Object.keys(needs).length === 0) f *= 0.7;
  return resWeight(v, r) * f;
}

export function costValue(v: RivalsView, cost: Cost): number {
  const needs = centerNeeds(v);
  return RIVALS_RESOURCES.reduce((n, r) => n + (cost[r] ?? 0) * price(v, r, needs), 0);
}

// ---------------------------------------------------------------------------
// Advantage tokens and Celebration
// ---------------------------------------------------------------------------

// How good a token situation is for `me` (holding it = 1 VP, sticky).
// Progress toward the token is linear in the points it takes (3, or one
// more than the other side), so the first hero is worth building too.
function tokenStateValue(holder: PlayerId | null, me: PlayerId, opp: PlayerId, mine: number, theirs: number): number {
  if (holder === me) return VP + 1 + 0.6 * Math.min(2, Math.max(0, mine - theirs));
  const progress = (a: number, b: number) => Math.min(1, Math.max(0, a / Math.max(3, b + 1)));
  if (holder === opp) {
    return -0.8 * VP - 0.4 * Math.min(2, Math.max(0, theirs - mine)) + progress(mine, theirs) * 1.8 * VP * 0.7;
  }
  return progress(mine, theirs) * (VP + 1) * 0.8 - progress(theirs, mine) * (VP + 1) * 0.4;
}

export function tokenDelta(v: RivalsView, kind: 'strength' | 'commerce', dMine: number, dTheirs = 0): number {
  if (dMine === 0 && dTheirs === 0) return 0;
  const points = kind === 'strength' ? strengthPoints : commercePoints;
  const holder = kind === 'strength' ? v.state.rivals.strengthHolder : v.state.rivals.tradeHolder;
  const mine = points(v.p);
  const theirs = points(v.o);
  const before = tokenStateValue(holder, v.me, v.opp, mine, theirs);
  const after = nextAdvantageHolder(holder, { [v.me]: mine + dMine, [v.opp]: theirs + dTheirs });
  return tokenStateValue(after, v.me, v.opp, mine + dMine, theirs + dTheirs) - before;
}

function skillStateValue(mine: number, theirs: number): number {
  return mine > theirs ? 1.5 : mine === theirs ? 0.6 : 0;
}

function skillDelta(v: RivalsView, d: number): number {
  if (d === 0) return 0;
  const mine = skillPoints(v.p);
  const theirs = skillPoints(v.o);
  return skillStateValue(mine + d, theirs) - skillStateValue(mine, theirs);
}

function progressWorth(v: RivalsView): number {
  return handLimit(v.p) < 5 ? 1.5 : 0.8;
}

// Commerce a new card would add (Salt Silo / Trading Base bonuses included).
export function commerceGain(p: RivalsPrincipality, def: RivalsCardDef): number {
  let c = def.commerce ?? 0;
  if (def.id === 'saltSilo' && !hasCard(p, 'saltSilo')) c += tradeShipCount(p);
  if (def.id === 'tradingBase' && !hasCard(p, 'tradingBase')) {
    c += countPrincipalityCard(p, 'marketplace') + countPrincipalityCard(p, 'harbor');
  }
  if (def.kind === 'unitTradeShip' && hasCard(p, 'saltSilo')) c += 1;
  if ((def.id === 'marketplace' || def.id === 'harbor') && hasCard(p, 'tradingBase')) c += 1;
  return c;
}

// Victory points the card adds the moment it's placed.
export function vpGain(p: RivalsPrincipality, def: RivalsCardDef): number {
  let vp = def.vp ?? 0;
  const ships = tradeShipCount(p);
  if (def.id === 'harbor' && ships >= 3) vp += 1;
  if (def.kind === 'unitTradeShip' && ships === 2) vp += countPrincipalityCard(p, 'harbor');
  return vp;
}

// ---------------------------------------------------------------------------
// Placing an expansion
// ---------------------------------------------------------------------------

const ATTACKS = ['archer', 'arsonist', 'traitor'];
const UNIVERSITY_CARDS = ['buildingCrane', 'mineralMining', 'threeFieldSystem', 'chiefCannoneer'];
const BOOSTERS = ['brickFactory', 'grainMill', 'ironFoundry', 'lumberCamp', 'weaversShop'];

function handCount(p: RivalsPrincipality, ids: readonly string[]): number {
  return p.hand.filter((c) => ids.includes(c.cardId)).length;
}

function boosterResourcesInHand(p: RivalsPrincipality): RivalsResource[] {
  return p.hand.map((c) => RIVALS_CARDS[c.cardId]?.boostResource).filter((r): r is RivalsResource => !!r);
}

// Abbey / Library let us build the face-up University (1 VP).
function universityEnabler(v: RivalsView): number {
  const p = v.p;
  if (hasCard(p, 'university') || hasCard(p, 'abbey') || hasCard(p, 'library')) return 0;
  const available = v.state.rivals.faceUpStack.includes('university') || handCount(p, ['university']) > 0;
  return available ? 0.6 * VP : 0;
}

// Progress points toward the Parliament's requirement (2) when we hold it.
function parliamentEnabler(v: RivalsView, progress: number): number {
  if (progress <= 0 || handCount(v.p, ['parliament']) === 0) return 0;
  const have = placedCardsOf(v.p).reduce((n, x) => n + (x.def.progress ?? 0), 0);
  return Math.max(0, Math.min(progress, 2 - have)) * 0.35 * VP;
}

function attacksPossible(v: RivalsView): boolean {
  return scenarioHas(v, 'eraOfTurmoil');
}

// Value of what the card does that doesn't depend on where it goes.
function abilityValue(v: RivalsView, def: RivalsCardDef): number {
  const { p, o } = v;
  switch (def.id) {
    case 'abbey':
      return 0.3 + universityEnabler(v);
    case 'marketplace':
      return 1.0;
    case 'parishHall':
      return 0.7 + (handCount(p, ['townHall']) > 0 ? 0.6 * VP : scenarioHas(v, 'eraOfProgress') ? 0.8 : 0);
    case 'tollBridge':
      return 1.0;
    case 'pirateShip': {
      const oppShips = tradeShipCount(o);
      if (oppShips === 0) return 0.5;
      const lost = 1 + (hasCard(o, 'saltSilo') ? 1 : 0);
      return 0.5 + 2.0 + Math.max(0, tokenDelta(v, 'commerce', 0, -lost));
    }
    case 'merchantGuild':
      return 0.5 + 1.2 * handCount(p, ['tradeMaster', 'stapleHouse']);
    case 'moneylender':
      return v.state.rivals.tradeHolder === v.me ? 1.2 : 0.5;
    case 'mint':
      return 1.0;
    case 'stapleHouse':
      return 2.0;
    case 'drillGround':
      return 0.4 + 0.7 * p.hand.filter((c) => RIVALS_CARDS[c.cardId]?.kind === 'unitHero').length;
    case 'lookoutTower':
      return attacksPossible(v) ? 1.0 : 0.2;
    case 'heinrich':
      return attacksPossible(v) ? 0.8 : 0;
    case 'irmgard':
      return 0.5;
    case 'chapel':
    case 'chapel2':
      return attacksPossible(v) ? 0.5 : 0;
    case 'fairgrounds':
      return skillPoints(p) + (def.skill ?? 0) > skillPoints(o) ? 2.0 : 0;
    case 'fireBrigade':
      return attacksPossible(v) ? 0.5 : 0;
    case 'hedgeTavern':
      return 0.4 + 1.3 * handCount(p, ATTACKS);
    case 'titheBarn':
      return heroCount(p) * 0.9;
    case 'bathHouse':
      return scenarioHas(v, 'eraOfProgress') ? 0.6 : 0.1;
    case 'buildingCrane':
      return 0.5;
    case 'library':
      return 1.5 + universityEnabler(v);
    case 'pharmacy':
      return scenarioHas(v, 'eraOfProgress') ? 0.4 : 0;
    case 'townHall':
      return 0.5;
    case 'university':
      return 0.5 + 1.0 * handCount(p, UNIVERSITY_CARDS);
    default:
      // The expansions' cards: their set's AI (src/ai/rivals/sets/).
      return aiCardValue(v, def);
  }
}

// Value of the spot itself: boosters beside matching regions, a Storehouse
// beside full regions, the Large Trade Ship beside producing regions; minus
// what the spot would have been worth to something else. (Any location: a
// building site, a region expansion's region, a road complement's road…)
export function siteValue(v: RivalsView, def: RivalsCardDef, site: RivalsLocation): number {
  const { p } = v;
  const regs = regionsAt(p, site);
  let val = 0;
  if (def.boostResource) val += 1.6 * regs.filter((r) => r.resource === def.boostResource).length;
  if (def.id === 'storehouse') {
    const stored = regs.reduce((n, r) => n + r.stored, 0);
    const count = brigandCount(p);
    val += 0.25 * stored + 0.15 * regs.length + (count > 7 ? 1.2 : count > 5 ? 0.5 : 0);
  }
  if (def.id === 'abbey') val += 0.15 * regs.length;
  if (def.id === 'largeTradeShip') val += 0.4 + 0.4 * regs.filter((r) => r.resource !== 'gold').length;
  if (!def.boostResource) {
    const wanted = boosterResourcesInHand(p);
    val -= 0.3 * regs.filter((r) => wanted.includes(r.resource)).length;
  }
  const node = isSiteLocation(site) ? p.settlements[site.settlementIndex] : undefined;
  if (v.theme && node?.isCity && def.kind !== 'cityBuilding') val -= 0.4;
  return val + aiLocationValue(v, def, site);
}

export interface SitePick {
  site: RivalsLocation;
  value: number;
}

// The best place for `def` (any placement class; a foreign card's places
// are in the opponent's principality).
export function bestSite(v: RivalsView, def: RivalsCardDef): SitePick | null {
  const legal = legalLocationsForCard(v.state, v.me, def);
  let best: SitePick | null = null;
  for (const site of legal) {
    const value = siteValue(v, def, site);
    if (!best || value > best.value + 1e-9) best = { site, value };
  }
  return best;
}

// The value of placing `def` at `site` (null = wherever it goes later).
export function placeValue(v: RivalsView, def: RivalsCardDef, site: RivalsLocation | null): number {
  const { p } = v;
  let val = vpGain(p, def) * VP;
  val += tokenDelta(v, 'strength', def.strength ?? 0);
  val += tokenDelta(v, 'commerce', commerceGain(p, def));
  val += skillDelta(v, def.skill ?? 0);
  val += (def.progress ?? 0) * progressWorth(v) + parliamentEnabler(v, def.progress ?? 0);
  if (def.tradeShipResource) {
    const regions = [...p.topRegions, ...p.bottomRegions].filter((r) => r.resource === def.tradeShipResource).length;
    const owned = placedCardsOf(p).some((x) => x.def.tradeShipResource === def.tradeShipResource);
    val += owned ? 0.2 : 0.4 + 0.5 * regions;
  }
  if (site) val += siteValue(v, def, site);
  val += abilityValue(v, def);
  return val;
}

// What we'd lose if the card at `site` left our principality.
export function keepValue(v: RivalsView, site: RivalsLocation): number {
  const placed = cardAtLocation(v.p, site);
  const def = placed ? RIVALS_CARDS[placed.cardId] : undefined;
  if (!placed || !def) return 0;
  const p = v.p;
  let vp = def.vp ?? 0;
  const ships = tradeShipCount(p);
  if (def.id === 'harbor' && ships >= 3) vp += 1;
  if (def.kind === 'unitTradeShip' && ships === 3) vp += countPrincipalityCard(p, 'harbor');
  // Town Hall: the Parish Hall stays.
  let val = vp * VP;
  let commerce = def.commerce ?? 0;
  if (def.kind === 'unitTradeShip' && hasCard(p, 'saltSilo')) commerce += 1;
  if (def.id === 'saltSilo') commerce += ships;
  if (def.id === 'tradingBase') commerce += countPrincipalityCard(p, 'marketplace') + countPrincipalityCard(p, 'harbor');
  if ((def.id === 'marketplace' || def.id === 'harbor') && hasCard(p, 'tradingBase')) commerce += 1;
  val -= tokenDelta(v, 'strength', -(def.strength ?? 0));
  val -= tokenDelta(v, 'commerce', -commerce);
  const skill = def.skill ?? 0;
  if (skill) val += skillStateValue(skillPoints(p), skillPoints(v.o)) - skillStateValue(skillPoints(p) - skill, skillPoints(v.o));
  val += (def.progress ?? 0) * progressWorth(v);
  if (def.tradeShipResource) val += 0.6;
  val += Math.max(0, siteValue(v, def, site));
  // Abilities that already paid off (Staple House, Library, Fairgrounds, Tithe Barn) don't count again.
  if (!['stapleHouse', 'library', 'fairgrounds', 'titheBarn', 'pirateShip'].includes(def.id)) val += abilityValue(v, def);
  // Something that took resources to build is worth at least a little.
  return Math.max(0.3, val);
}

// ---------------------------------------------------------------------------
// Cards in hand
// ---------------------------------------------------------------------------

export function effectiveCost(v: RivalsView, def: RivalsCardDef): Cost {
  // (With the sets' price changes: Michael the Master Builder's gold.)
  return rivalsCardCost(v.state, v.me, def, discountPick(v, def));
}

// Drill Ground / Building Crane: save the resource we're shortest of.
export function discountPick(v: RivalsView, def: RivalsCardDef): RivalsResource | undefined {
  const inCost = RIVALS_RESOURCES.filter((r) => (def.cost[r] ?? 0) > 0);
  if (inCost.length === 0) return undefined;
  return [...inCost].sort((a, b) => (def.cost[b]! - v.have[b]) - (def.cost[a]! - v.have[a]) || resWeight(v, b) - resWeight(v, a))[0];
}

function strengthHolderIsMe(v: RivalsView): boolean {
  return v.state.rivals.strengthHolder === v.me;
}

function canReach(v: RivalsView, building: string): number {
  if (hasCard(v.p, building)) return 1;
  if (v.state.rivals.faceUpStack.includes(building) || handCount(v.p, [building]) > 0) return 0.5;
  return 0.2;
}

// What holding an action card is worth.
export function actionValue(v: RivalsView, cardId: string): number {
  const { p } = v;
  const settlementPossible = v.state.rivals.settlementsLeft > 0 && v.state.rivals.regionDeck.length >= 2;
  switch (cardId) {
    case 'brigitta':
      return 1.4;
    case 'goldsmith':
      return 0.4 + 0.3 * [...p.topRegions, ...p.bottomRegions].filter((r) => r.resource === 'gold').length;
    case 'merchantCaravan':
      return 1.2;
    case 'relocation':
      return 0.4;
    case 'scout':
      return settlementPossible ? 1.6 : 0.1;
    case 'brigands':
      return strengthHolderIsMe(v) ? 2.0 : 0.8;
    case 'gudrun':
      return countPrincipalityCard(p, 'pirateShip') > 0 ? 1.4 : 0.3;
    case 'merchant':
      return commercePoints(p) >= 3 || p.settlements.some((s) => s.isCity) ? 1.6 : 0.8;
    case 'reiner':
      return 1.2;
    case 'tradeMaster':
      return 0.3 + 1.2 * canReach(v, 'merchantGuild');
    case 'archer':
    case 'arsonist':
    case 'traitor':
      return 0.3 + 1.5 * canReach(v, 'hedgeTavern');
    case 'sebastian':
      return 1.0;
    case 'voyageOfPlunder':
      return strengthHolderIsMe(v) ? 1.4 : 0.6;
    case 'benjamin':
      return 0.9;
    case 'doctor':
      return hasCard(p, 'bathHouse') ? 1.4 : 0.4;
    case 'guido':
    case 'gustav':
      return 0.8;
    case 'mineralMining':
    case 'threeFieldSystem':
      return 0.4 + 1.0 * canReach(v, 'university');
    default:
      // The expansions' action cards: their set's AI (src/ai/rivals/sets/).
      return aiActionValue(v, cardId) ?? 0.3;
  }
}

// What holding `cardId` is worth to the player viewed by `v`.
export function handValue(v: RivalsView, cardId: string): number {
  const def = cardDef(cardId);
  if (!def) return 0;
  if (def.kind === 'action') return actionValue(v, cardId);
  if (def.kind === 'regionExpansion') {
    return placedCardsOf(v.p).some((x) => x.def.kind === 'unitHero' && (x.def.strength ?? 0) >= 1) ? 1.2 : 0.6;
  }
  if (def.unique && hasCard(v.p, def.id)) return 0.05;
  const pick = bestSite(v, def);
  let raw = placeValue(v, def, pick?.site ?? null) - 0.6 * costValue(v, effectiveCost(v, def));
  if (!pick) raw *= 0.5;
  if (BOOSTERS.includes(def.id) && pick && pick.value <= 0) raw -= 0.5;
  return Math.max(0.1, raw);
}

// ---------------------------------------------------------------------------
// The cards we haven't seen (what a draw from a stack of a given back holds)
// ---------------------------------------------------------------------------

function addEntries(out: Map<string, number>, entries: ReadonlyArray<{ cardId: string; count: number; halfMoon?: boolean; faceUp?: boolean }>, opts: { halfMoon: boolean; faceUp: boolean }) {
  for (const e of entries) {
    if (!opts.halfMoon && e.halfMoon) continue;
    if (!opts.faceUp && e.faceUp) continue;
    out.set(e.cardId, (out.get(e.cardId) ?? 0) + e.count);
  }
}

// The draw-stack cards of each back in this scenario, minus every card we
// can see: our hand, both principalities and the top of the discard pile.
export function unseenPool(v: RivalsView): Map<RivalsThemeSet, Map<string, number>> {
  const duel = !!getRivalsScenario(v.state.rivals.scenarioId).duel;
  const pool = new Map<RivalsThemeSet, Map<string, number>>();
  const basic = new Map<string, number>();
  addEntries(basic, RIVALS_BASIC_DRAW_CARDS, { halfMoon: true, faceUp: true });
  pool.set('basic', basic);
  for (const t of rivalsThemeSetsInPlay(v.state)) {
    const theme = t as Exclude<RivalsThemeSet, 'basic'>;
    const m = new Map<string, number>();
    addEntries(m, RIVALS_THEME_DRAW_CARDS[theme], { halfMoon: !duel, faceUp: duel });
    pool.set(theme, m);
  }
  const seen = (set: RivalsThemeSet, cardId: string) => {
    const m = pool.get(set);
    if (m && (m.get(cardId) ?? 0) > 0) m.set(cardId, m.get(cardId)! - 1);
  };
  for (const c of v.p.hand) seen(c.set, c.cardId);
  // Every card on the table (all placement classes, foreign ones too).
  for (const pr of [v.p, v.o]) {
    for (const { placed } of principalityCards(pr)) {
      if (!placed.fromFaceUp) seen(placed.set, placed.cardId);
      if (placed.underneath) seen(placed.underneathSet ?? 'basic', placed.underneath);
    }
  }
  const top = v.state.rivals.discardPile[v.state.rivals.discardPile.length - 1];
  if (top) seen(top.set, top.cardId);
  return pool;
}

export function poolValues(v: RivalsView, set: RivalsThemeSet, pool = unseenPool(v)): number[] {
  const m = pool.get(set);
  if (!m) return [];
  const out: number[] = [];
  for (const [cardId, n] of m) {
    const val = handValue(v, cardId);
    for (let i = 0; i < n; i++) out.push(val);
  }
  return out.sort((a, b) => b - a);
}

export function meanValue(values: readonly number[]): number {
  return values.length === 0 ? 0 : values.reduce((a, b) => a + b, 0) / values.length;
}

// Expected best of `n` cards drawn without replacement from `values`
// (sorted best first).
export function expectedBestOf(values: readonly number[], n: number): number {
  const total = values.length;
  if (total === 0 || n <= 0) return 0;
  const k = Math.min(n, total);
  // P(the best of the k is the i-th best) = C(total - 1 - i, k - 1) / C(total, k).
  let e = 0;
  let pRest = 1; // P(none of the first i cards is among the k)
  for (let i = 0; i < total; i++) {
    const remaining = total - i;
    const pThis = pRest * (k / remaining);
    e += pThis * values[i]!;
    pRest *= 1 - k / remaining;
    if (pRest <= 1e-9) break;
  }
  return e;
}

// The opponent's side of the same table, as we see it: their hand is hidden
// (only its size is known) unless we're the one allowed to look at it
// (Traitor / Fraternal Feuds).
export function opponentView(v: RivalsView, seeHand = false): RivalsView {
  const ov = viewOf(v.state, v.opp);
  if (seeHand) return ov;
  return { ...ov, p: { ...ov.p, hand: [] } };
}
