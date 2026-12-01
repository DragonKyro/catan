import type {
  GameState,
  PlayerId,
  ResourceBank,
  RivalsLocation,
  RivalsLogEvent,
  RivalsPlacedCard,
  RivalsPrincipality,
  RivalsRegion,
  RivalsResource,
  RivalsSiteRef,
  RivalsSlotId,
  RivalsState,
  RivalsThemeSet,
} from '../../types';
import { RESOURCES, RIVALS_RESOURCES } from '../../types';
import { RIVALS_CARDS, getRivalsScenario, placementOf, type RivalsCardDef } from './catalogue';
import { RIVALS_SET_DATA } from './sets/registry';
import type { RivalsCardQuery, RivalsPlacedInfo, RivalsPointKind } from './sets/types';

export type RivalsGame = GameState & { rivals: RivalsState };

export function isRivals(state: GameState): state is RivalsGame {
  return state.rivals !== undefined;
}

export function patchRivals(state: RivalsGame, fn: (r: RivalsState) => RivalsState): RivalsGame {
  return { ...state, rivals: fn(state.rivals) };
}

export function patchPrincipality(
  state: RivalsGame,
  playerId: PlayerId,
  fn: (p: RivalsPrincipality) => RivalsPrincipality,
): RivalsGame {
  return patchRivals(state, (r) => ({
    ...r,
    principalities: {
      ...r.principalities,
      [playerId]: fn(r.principalities[playerId]!),
    },
  }));
}

export function pushRivalsEvents(state: RivalsGame, events: RivalsLogEvent[]): RivalsGame {
  if (events.length === 0) return state;
  const seq = (state.rivals.lastEvents?.seq ?? 0) + 1;
  return patchRivals(state, (r) => ({ ...r, lastEvents: { seq, events } }));
}

export function opponentOf(state: GameState, playerId: PlayerId): PlayerId {
  return state.playerOrder.find((id) => id !== playerId) ?? state.playerOrder[0]!;
}

// The Theme Sets in play: a Theme Game's own, the Duel's chosen three.
export function rivalsThemeSetsInPlay(state: GameState): RivalsThemeSet[] {
  const r = state.rivals;
  if (!r) return [];
  return r.themeSets ?? [...getRivalsScenario(r.scenarioId).themeSets];
}

// ---------------------------------------------------------------------------
// Where cards lie
// ---------------------------------------------------------------------------

export const RIVALS_SLOTS: readonly RivalsSlotId[] = ['above', 'below', 'above2', 'below2'];

export function isSiteLocation(loc: RivalsLocation): loc is RivalsSiteRef {
  return !('at' in loc);
}

// Same place (the principality it's in aside).
export function sameLocation(a: RivalsLocation, b: RivalsLocation): boolean {
  if (isSiteLocation(a) || isSiteLocation(b)) {
    return isSiteLocation(a) && isSiteLocation(b) && a.settlementIndex === b.settlementIndex && a.slot === b.slot;
  }
  if (a.at !== b.at) return false;
  switch (a.at) {
    case 'region':
      return b.at === 'region' && a.row === b.row && a.index === b.index;
    case 'road':
      return b.at === 'road' && a.index === b.index;
    case 'metropolis':
      return b.at === 'metropolis' && a.settlementIndex === b.settlementIndex;
    case 'marker':
      return b.at === 'marker' && a.index === b.index;
  }
}

// The card at a location of `p`.
export function cardAtLocation(p: RivalsPrincipality, loc: RivalsLocation): RivalsPlacedCard | undefined {
  if (isSiteLocation(loc)) return p.settlements[loc.settlementIndex]?.slots[loc.slot];
  switch (loc.at) {
    case 'region':
      return (loc.row === 'top' ? p.topRegions : p.bottomRegions)[loc.index]?.expansion;
    case 'road':
      return p.roadCards?.[loc.index];
    case 'metropolis':
      return p.settlements[loc.settlementIndex]?.metropolis;
    case 'marker':
      return p.markers?.[loc.index]?.card;
  }
}

// Road positions with a road: 1 … N-1 always (between settlements), the
// ends when an open road is built there.
export function builtRoadPositions(p: RivalsPrincipality): number[] {
  const n = p.settlements.length;
  const out: number[] = [];
  if (p.roadLeft) out.push(0);
  for (let i = 1; i < n; i++) out.push(i);
  if (p.roadRight) out.push(n);
  return out;
}

// Settlements / cities beside road position i.
export function settlementsBesideRoad(p: RivalsPrincipality, index: number): number[] {
  return [index - 1, index].filter((i) => i >= 0 && i < p.settlements.length);
}

function cardDefOf(placed: RivalsPlacedCard): RivalsCardDef | undefined {
  return RIVALS_CARDS[placed.cardId];
}

// Every card in a principality, foreign ones included (`foreign` = owned by
// the other player): building sites, region expansions, road complements,
// metropolises, then marker cards.
export function principalityCards(p: RivalsPrincipality): RivalsPlacedInfo[] {
  const out: RivalsPlacedInfo[] = [];
  const push = (loc: RivalsLocation, placed: RivalsPlacedCard | undefined) => {
    if (!placed) return;
    const def = cardDefOf(placed);
    if (def) out.push({ loc, placed, def, foreign: placed.owner !== undefined });
  };
  p.settlements.forEach((s, settlementIndex) => {
    for (const slot of RIVALS_SLOTS) push({ settlementIndex, slot }, s.slots[slot]);
  });
  p.topRegions.forEach((reg, index) => push({ at: 'region', row: 'top', index }, reg.expansion));
  p.bottomRegions.forEach((reg, index) => push({ at: 'region', row: 'bottom', index }, reg.expansion));
  if (p.roadCards) {
    for (const k of Object.keys(p.roadCards).map(Number).sort((a, b) => a - b)) push({ at: 'road', index: k }, p.roadCards[k]);
  }
  p.settlements.forEach((s, settlementIndex) => push({ at: 'metropolis', settlementIndex }, s.metropolis));
  (p.markers ?? []).forEach((m, index) => push({ at: 'marker', index }, m.card));
  return out;
}

// The principality owner's own cards (not foreign cards hosted there).
export function ownCards(p: RivalsPrincipality): RivalsPlacedInfo[] {
  return principalityCards(p).filter((x) => !x.foreign);
}

// The owner's own cards on settlement / city building sites ("in a
// settlement/city") — what the Basic Set and the first Theme Sets mean by
// your cards.
export function placedCardsOf(p: RivalsPrincipality): Array<{
  settlementIndex: number;
  slot: RivalsSlotId;
  placed: RivalsPlacedCard;
  def: RivalsCardDef;
}> {
  const out: Array<{ settlementIndex: number; slot: RivalsSlotId; placed: RivalsPlacedCard; def: RivalsCardDef }> = [];
  p.settlements.forEach((s, settlementIndex) => {
    for (const slot of RIVALS_SLOTS) {
      const placed = s.slots[slot];
      if (!placed || placed.owner !== undefined) continue;
      const def = RIVALS_CARDS[placed.cardId];
      if (def) out.push({ settlementIndex, slot, placed, def });
    }
  });
  return out;
}

// Every placed card of a principality, wherever it lies (no definitions:
// the fast path for has / count).
function forEachPlacedCard(p: RivalsPrincipality, fn: (placed: RivalsPlacedCard) => void): void {
  for (const s of p.settlements) {
    for (const slot of RIVALS_SLOTS) {
      const placed = s.slots[slot];
      if (placed) fn(placed);
    }
    if (s.metropolis) fn(s.metropolis);
  }
  for (const reg of p.topRegions) if (reg.expansion) fn(reg.expansion);
  for (const reg of p.bottomRegions) if (reg.expansion) fn(reg.expansion);
  if (p.roadCards) for (const k of Object.keys(p.roadCards)) fn(p.roadCards[Number(k)]!);
  if (p.markers) for (const m of p.markers) fn(m.card);
}

// Ids of a principality owner's own cards, the ones underneath included.
function ownCardIds(p: RivalsPrincipality): string[] {
  const ids: string[] = [];
  forEachPlacedCard(p, (placed) => {
    if (placed.owner !== undefined) return;
    ids.push(placed.cardId);
    if (placed.underneath) ids.push(placed.underneath);
  });
  return ids;
}

export function hasPrincipalityCard(p: RivalsPrincipality, cardId: string): boolean {
  let found = false;
  forEachPlacedCard(p, (placed) => {
    if (!found && placed.owner === undefined && (placed.cardId === cardId || placed.underneath === cardId)) found = true;
  });
  return found;
}

export function countPrincipalityCard(p: RivalsPrincipality, cardId: string): number {
  let n = 0;
  forEachPlacedCard(p, (placed) => {
    if (placed.owner !== undefined) return;
    if (placed.cardId === cardId) n++;
    if (placed.underneath === cardId) n++;
  });
  return n;
}

// Units are heroes, trade ships, sages and the other units (Pirate Ship,
// Chief Cannoneer); buildings are settlement/city and city expansions —
// wherever they lie (region expansions and road complements too).
// Extraordinary sites, metropolises and marker cards are neither.
export function isRivalsUnit(def: RivalsCardDef): boolean {
  return def.kind === 'unitHero' || def.kind === 'unitTradeShip' || def.kind === 'unitOther' || def.kind === 'unitSage';
}

export function isRivalsBuilding(def: RivalsCardDef): boolean {
  return def.kind === 'building' || def.kind === 'cityBuilding';
}

export function isExtraordinarySite(def: RivalsCardDef): boolean {
  return def.kind === 'extraordinarySite' || def.kind === 'regionExpansion';
}

// A card at a building site of a settlement / city (not a region expansion,
// road complement, metropolis or marker card): what "a building in a
// settlement/city" means.
export function inSettlementOrCity(x: { loc: RivalsLocation }): boolean {
  return isSiteLocation(x.loc);
}

export function tradeShipCount(p: RivalsPrincipality): number {
  return ownCards(p).filter((x) => x.def.kind === 'unitTradeShip').length;
}

export function heroCount(p: RivalsPrincipality): number {
  return ownCards(p).filter((x) => x.def.kind === 'unitHero').length;
}

// ---------------------------------------------------------------------------
// Points (strength, commerce, skill, progress, VP …)
// ---------------------------------------------------------------------------

export function rivalsCardQuery(p: RivalsPrincipality): RivalsCardQuery {
  return {
    p,
    count: (id) => countPrincipalityCard(p, id),
    has: (id) => hasPrincipalityCard(p, id),
    cards: () => principalityCards(p),
    tradeShips: () => tradeShipCount(p),
    heroes: () => heroCount(p),
  };
}

function baseSymbol(def: RivalsCardDef, kind: RivalsPointKind): number {
  return def[kind] ?? 0;
}

// What one card shows for `kind`: its symbol, its level's, its bonus, then
// what the cards around it change (e.g. a foreign card's malus). `mods` =
// the principality's cards that change others (computed when not given).
export function cardPoints(
  p: RivalsPrincipality,
  x: RivalsPlacedInfo,
  kind: RivalsPointKind,
  q: RivalsCardQuery = rivalsCardQuery(p),
  mods: readonly RivalsPlacedInfo[] = principalityCards(p).filter((m) => m.def.modifyCard),
): number {
  let n = baseSymbol(x.def, kind);
  const lv = x.def.levels?.points?.[kind];
  if (lv) n += lv[Math.max(0, (x.placed.level ?? x.def.levels!.start ?? 1) - 1)] ?? 0;
  if (x.def.bonus) n += x.def.bonus(q, kind);
  for (const m of mods) n = m.def.modifyCard!(q, m, x, kind, n);
  return n;
}

// A principality's total for `kind` (its owner's cards; VP: the cards only).
export function principalityPoints(p: RivalsPrincipality, kind: RivalsPointKind): number {
  const q = rivalsCardQuery(p);
  const all = principalityCards(p);
  const mods = all.filter((m) => m.def.modifyCard);
  let total = 0;
  for (const x of all) if (!x.foreign) total += cardPoints(p, x, kind, q, mods);
  // The sets' own per-player state (the Era of Explorers' sea cards).
  if (kind !== 'vp' && p.ext) for (const set of Object.values(RIVALS_SET_DATA)) if (set.points) total += set.points(p, kind);
  for (const m of all) {
    if (m.def.modifyTotal) total = m.def.modifyTotal(q, m, kind, total);
  }
  return total;
}

export function strengthPoints(p: RivalsPrincipality): number {
  return principalityPoints(p, 'strength');
}

export function commercePoints(p: RivalsPrincipality): number {
  return principalityPoints(p, 'commerce');
}

export function skillPoints(p: RivalsPrincipality): number {
  return principalityPoints(p, 'skill');
}

export function progressPoints(p: RivalsPrincipality): number {
  return principalityPoints(p, 'progress');
}

export function handLimit(p: RivalsPrincipality): number {
  return 3 + progressPoints(p);
}

// Who holds an advantage token after a change (Rulebook p. 11). You take it
// with 3+ points and strictly more than your opponent; you lose it when you
// fall below 3 or below your opponent (so a tie keeps it), and then your
// opponent takes it if they have 3 or more.
export function nextAdvantageHolder(
  holder: PlayerId | null,
  points: Record<PlayerId, number>,
): PlayerId | null {
  const ids = Object.keys(points);
  if (holder !== null && points[holder] !== undefined) {
    const mine = points[holder]!;
    const other = ids.find((id) => id !== holder);
    const theirs = other !== undefined ? points[other]! : 0;
    if (mine >= 3 && mine >= theirs) return holder;
    return other !== undefined && theirs >= 3 && theirs > mine ? other : null;
  }
  const [a, b] = ids as [PlayerId, PlayerId];
  if (points[a]! >= 3 && points[a]! > points[b]!) return a;
  if (points[b]! >= 3 && points[b]! > points[a]!) return b;
  return null;
}

// Refresh the Strength (hero) and Trade tokens.
export function refreshRivalsAdvantages(state: RivalsGame): RivalsGame {
  const strength: Record<PlayerId, number> = {};
  const commerce: Record<PlayerId, number> = {};
  for (const pid of state.playerOrder) {
    const pr = state.rivals.principalities[pid]!;
    strength[pid] = strengthPoints(pr);
    commerce[pid] = commercePoints(pr);
  }
  const strengthHolder = nextAdvantageHolder(state.rivals.strengthHolder, strength);
  const tradeHolder = nextAdvantageHolder(state.rivals.tradeHolder, commerce);
  if (strengthHolder === state.rivals.strengthHolder && tradeHolder === state.rivals.tradeHolder) return state;
  return patchRivals(state, (r) => ({ ...r, strengthHolder, tradeHolder }));
}

// ---------------------------------------------------------------------------
// Resources: the regions, plus cards that store resources (the Gold Cache)
// ---------------------------------------------------------------------------

// A place resources are stored, in fill order: each region, then the region
// expansion beside it if it stores resources; then other cards that store.
type Store =
  | { kind: 'region'; row: 'top' | 'bottom'; index: number; resource: RivalsResource; stored: number; capacity: number }
  | { kind: 'card'; loc: RivalsLocation; resource: RivalsResource; stored: number; capacity: number };

function storesOf(p: RivalsPrincipality): Store[] {
  const out: Store[] = [];
  const addRow = (row: 'top' | 'bottom', regs: RivalsRegion[]) =>
    regs.forEach((reg, index) => {
      out.push({ kind: 'region', row, index, resource: reg.resource, stored: reg.stored, capacity: 3 });
      const ex = reg.expansion;
      const st = ex && ex.owner === undefined ? cardDefOf(ex)?.storage : undefined;
      if (ex && st) out.push({ kind: 'card', loc: { at: 'region', row, index }, resource: st.resource, stored: ex.stored ?? 0, capacity: st.capacity });
    });
  addRow('top', p.topRegions);
  addRow('bottom', p.bottomRegions);
  // Other cards that store resources (rare: checked without building the card list).
  const add = (loc: RivalsLocation, placed: RivalsPlacedCard | undefined) => {
    if (!placed || placed.owner !== undefined) return;
    const st = cardDefOf(placed)?.storage;
    if (st) out.push({ kind: 'card', loc, resource: st.resource, stored: placed.stored ?? 0, capacity: st.capacity });
  };
  p.settlements.forEach((s, settlementIndex) => {
    for (const slot of RIVALS_SLOTS) if (s.slots[slot]) add({ settlementIndex, slot }, s.slots[slot]);
    if (s.metropolis) add({ at: 'metropolis', settlementIndex }, s.metropolis);
  });
  if (p.roadCards) for (const k of Object.keys(p.roadCards)) add({ at: 'road', index: Number(k) }, p.roadCards[Number(k)]);
  if (p.markers) p.markers.forEach((m, index) => add({ at: 'marker', index }, m.card));
  return out;
}

function withStored(p: RivalsPrincipality, changes: Array<{ s: Store; stored: number }>): RivalsPrincipality {
  if (changes.length === 0) return p;
  let topRegions = p.topRegions;
  let bottomRegions = p.bottomRegions;
  let settlements = p.settlements;
  let roadCards = p.roadCards;
  let markers = p.markers;
  for (const { s, stored } of changes) {
    if (s.kind === 'region') {
      if (s.row === 'top') topRegions = topRegions.map((reg, i) => (i === s.index ? { ...reg, stored } : reg));
      else bottomRegions = bottomRegions.map((reg, i) => (i === s.index ? { ...reg, stored } : reg));
      continue;
    }
    const loc = s.loc;
    if (isSiteLocation(loc)) {
      settlements = settlements.map((n, i) =>
        i === loc.settlementIndex ? { ...n, slots: { ...n.slots, [loc.slot]: { ...n.slots[loc.slot]!, stored } } } : n,
      );
    } else if (loc.at === 'region') {
      const upd = (regs: RivalsRegion[]) => regs.map((reg, i) => (i === loc.index ? { ...reg, expansion: { ...reg.expansion!, stored } } : reg));
      if (loc.row === 'top') topRegions = upd(topRegions);
      else bottomRegions = upd(bottomRegions);
    } else if (loc.at === 'road') {
      roadCards = { ...roadCards, [loc.index]: { ...roadCards![loc.index]!, stored } };
    } else if (loc.at === 'metropolis') {
      settlements = settlements.map((n, i) => (i === loc.settlementIndex ? { ...n, metropolis: { ...n.metropolis!, stored } } : n));
    } else {
      markers = (markers ?? []).map((m, i) => (i === loc.index ? { ...m, card: { ...m.card, stored } } : m));
    }
  }
  return {
    ...p,
    topRegions,
    bottomRegions,
    settlements,
    ...(roadCards !== p.roadCards ? { roadCards } : {}),
    ...(markers !== p.markers ? { markers } : {}),
  };
}

// Free room for `resource` in the single region (or card) with the most
// room — the cap for Brigands ("no more than you can accommodate in 1 of
// your regions").
export function largestRegionRoom(p: RivalsPrincipality, resource: RivalsResource): number {
  let best = 0;
  for (const s of storesOf(p)) if (s.resource === resource) best = Math.max(best, s.capacity - s.stored);
  return best;
}

// Total free room for `resource` across your regions (and cards that store it).
export function storageRoom(p: RivalsPrincipality, resource: RivalsResource): number {
  let room = 0;
  for (const s of storesOf(p)) if (s.resource === resource) room += s.capacity - s.stored;
  return room;
}

// How much of `resource` the principality can hold in all (regions 3 each,
// plus cards that store it).
export function storageCapacity(p: RivalsPrincipality, resource: RivalsResource): number {
  let n = 0;
  for (const s of storesOf(p)) if (s.resource === resource) n += s.capacity;
  return n;
}

// The Brigand Attack (p. 12) as it would hit `p` now: the regions beside a
// card with `brigandShelter` aren't counted (and, `notRobbed`, keep their
// gold and wool); resources stored on cards never count.
function brigandShelterTest(p: RivalsPrincipality): { counted: (row: 'top' | 'bottom', i: number, r: RivalsResource) => boolean; robbed: (row: 'top' | 'bottom', i: number, r: RivalsResource) => boolean } {
  const uncounted = new Map<string, Set<RivalsResource> | null>();
  const unrobbed = new Map<string, Set<RivalsResource> | null>();
  const mark = (map: Map<string, Set<RivalsResource> | null>, key: string, res: readonly RivalsResource[] | undefined) => {
    if (map.get(key) === null) return;
    if (!res) map.set(key, null);
    else map.set(key, new Set([...(map.get(key) ?? []), ...res]));
  };
  for (const x of ownCards(p)) {
    const sh = x.def.brigandShelter;
    if (!sh) continue;
    for (const { row, index } of regionsBesideLocation(p, x.loc)) {
      mark(uncounted, `${row}:${index}`, sh.resources);
      if (sh.notRobbed) mark(unrobbed, `${row}:${index}`, sh.resources);
    }
  }
  const covers = (map: Map<string, Set<RivalsResource> | null>, row: string, i: number, r: RivalsResource) => {
    const v = map.get(`${row}:${i}`);
    return v === null || (v !== undefined && v.has(r));
  };
  return {
    counted: (row, i, r) => !covers(uncounted, row, i, r),
    robbed: (row, i, r) => !covers(unrobbed, row, i, r),
  };
}

// The resources a Brigand Attack counts (more than 7 = it strikes).
export function brigandCounted(p: RivalsPrincipality): number {
  const t = brigandShelterTest(p);
  let n = 0;
  p.topRegions.forEach((reg, i) => {
    if (t.counted('top', i, reg.resource)) n += reg.stored;
  });
  p.bottomRegions.forEach((reg, i) => {
    if (t.counted('bottom', i, reg.resource)) n += reg.stored;
  });
  return n;
}

// A Brigand Attack now: the principality after it, and how much it lost.
export function brigandAttackOn(p: RivalsPrincipality): [RivalsPrincipality, number] {
  if (brigandCounted(p) <= 7) return [p, 0];
  const t = brigandShelterTest(p);
  let lost = 0;
  const clear = (row: 'top' | 'bottom', regs: RivalsRegion[]) =>
    regs.map((reg, i) => {
      if ((reg.resource === 'gold' || reg.resource === 'sheep') && reg.stored > 0 && t.robbed(row, i, reg.resource)) {
        lost += reg.stored;
        return { ...reg, stored: 0 };
      }
      return reg;
    });
  return [{ ...p, topRegions: clear('top', p.topRegions), bottomRegions: clear('bottom', p.bottomRegions) }, lost];
}

// Total resources stored across a player's regions (and cards that store them).
export function rivalsResourcesOf(p: RivalsPrincipality): Record<RivalsResource, number> {
  const out: Record<RivalsResource, number> = {
    wood: 0,
    brick: 0,
    sheep: 0,
    wheat: 0,
    ore: 0,
    gold: 0,
  };
  for (const s of storesOf(p)) out[s.resource] += s.stored;
  return out;
}

export function totalRivalsResources(p: RivalsPrincipality): number {
  const res = rivalsResourcesOf(p);
  return RIVALS_RESOURCES.reduce((s, r) => s + res[r], 0);
}

// Sync `player.resources` (the 5 standard resources) and `player.gold` from
// the principality's region cards so panels / timelines see exact counts.
export function syncPlayerFromPrincipality(state: RivalsGame): RivalsGame {
  const players = state.players.map((pl) => {
    const pr = state.rivals.principalities[pl.id];
    if (!pr) return pl;
    const totals = rivalsResourcesOf(pr);
    const resources: ResourceBank = {
      wood: totals.wood,
      brick: totals.brick,
      sheep: totals.sheep,
      wheat: totals.wheat,
      ore: totals.ore,
    };
    return { ...pl, resources, gold: totals.gold };
  });
  return { ...state, players };
}

// Add `amount` of `resource` to a player's regions (up to 3 per region, then
// cards that store it). Returns the new principality and the amount stored.
export function gainRivalsResource(
  p: RivalsPrincipality,
  resource: RivalsResource,
  amount: number,
): [RivalsPrincipality, number] {
  if (amount <= 0) return [p, 0];
  let rem = amount;
  let gained = 0;
  const changes: Array<{ s: Store; stored: number }> = [];
  for (const s of storesOf(p)) {
    if (rem <= 0) break;
    if (s.resource !== resource || s.stored >= s.capacity) continue;
    const add = Math.min(rem, s.capacity - s.stored);
    changes.push({ s, stored: s.stored + add });
    rem -= add;
    gained += add;
  }
  return [withStored(p, changes), gained];
}

export function canAffordRivals(
  p: RivalsPrincipality,
  cost: Partial<Record<RivalsResource, number>>,
): boolean {
  const have = rivalsResourcesOf(p);
  for (const r of RIVALS_RESOURCES) {
    if ((cost[r] ?? 0) > have[r]) return false;
  }
  return true;
}

export function payRivalsResources(
  p: RivalsPrincipality,
  cost: Partial<Record<RivalsResource, number>>,
): RivalsPrincipality {
  const rem: Record<RivalsResource, number> = {
    wood: cost.wood ?? 0,
    brick: cost.brick ?? 0,
    sheep: cost.sheep ?? 0,
    wheat: cost.wheat ?? 0,
    ore: cost.ore ?? 0,
    gold: cost.gold ?? 0,
  };
  const changes: Array<{ s: Store; stored: number }> = [];
  for (const s of storesOf(p)) {
    if (rem[s.resource] <= 0 || s.stored <= 0) continue;
    const take = Math.min(rem[s.resource], s.stored);
    changes.push({ s, stored: s.stored - take });
    rem[s.resource] -= take;
  }
  for (const r of RIVALS_RESOURCES) {
    if (rem[r] > 0) throw new Error(`Not enough ${r}`);
  }
  return withStored(p, changes);
}

// ---------------------------------------------------------------------------
// Costs and placement
// ---------------------------------------------------------------------------

// The card of yours that gives `def` a building discount (Drill Ground for
// heroes, Building Crane for big city expansions), if any.
export function discountSource(p: RivalsPrincipality, def: RivalsCardDef): RivalsCardDef | null {
  for (const x of ownCards(p)) if (x.def.discount?.applies(def)) return x.def;
  return null;
}

// The resources a discount on `def` may save (null = no discount).
export function discountResources(p: RivalsPrincipality, def: RivalsCardDef): RivalsResource[] | null {
  const src = discountSource(p, def);
  if (!src) return null;
  return RIVALS_RESOURCES.filter((r) => (def.cost[r] ?? 0) > 0 && (!src.discount!.resources || src.discount!.resources.includes(r)));
}

// Effective cost of a card for `p` (with a discount: 1 resource less, the
// requested one or the one you're short of).
export function effectiveCardCost(
  p: RivalsPrincipality,
  def: RivalsCardDef,
  discountResource?: RivalsResource,
): Partial<Record<RivalsResource, number>> {
  const raw = { ...def.cost };
  const candidates = discountResources(p, def);
  if (!candidates) return raw;
  const have = rivalsResourcesOf(p);
  // Prefer the requested discount resource, or a resource in the cost that the player is short of, or the first positive cost resource.
  const pick =
    (discountResource && candidates.includes(discountResource) ? discountResource : undefined) ??
    candidates.find((r) => (raw[r] ?? 0) > have[r]) ??
    candidates[0];
  if (pick) raw[pick] = Math.max(0, (raw[pick] ?? 0) - 1);
  // Discounts of different cards add up (the Era of Prosperity's Builders'
  // Hut with the Building Crane: 2 less) — the others save the resource you
  // are short of, else the first one left in the cost.
  const first = discountSource(p, def);
  const seen = new Set<string>(first ? [first.id] : []);
  for (const x of ownCards(p)) {
    const d = x.def.discount;
    if (!d || seen.has(x.def.id) || !d.applies(def)) continue;
    seen.add(x.def.id);
    const opts = RIVALS_RESOURCES.filter((r) => (raw[r] ?? 0) > 0 && (!d.resources || d.resources.includes(r)));
    const more = opts.find((r) => (raw[r] ?? 0) > have[r]) ?? opts[0];
    if (more) raw[more] = (raw[more] ?? 0) - 1;
  }
  return raw;
}

// Requirements every placement checks on the builder: (1x), a required
// building, progress points.
function builderMayBuild(p: RivalsPrincipality, def: RivalsCardDef): boolean {
  if (def.unique && hasPrincipalityCard(p, def.id)) return false;
  if (def.requiresBuilding && !def.requiresBuilding.some((b) => hasPrincipalityCard(p, b))) return false;
  if (def.requiresProgressPoints && progressPoints(p) < def.requiresProgressPoints) return false;
  return true;
}

// Building sites of `host` a settlement/city (or city) card may take: free
// ones, or — for a card placed on another (`onCard`) — the ones holding it.
function siteSlots(host: RivalsPrincipality, def: RivalsCardDef): RivalsSiteRef[] {
  const placement = placementOf(def);
  if (placement !== 'settlementCity' && placement !== 'city') return [];
  const cityOnly = placement === 'city';
  const out: RivalsSiteRef[] = [];
  host.settlements.forEach((s, settlementIndex) => {
    if (cityOnly && !s.isCity) return;
    const slots: readonly RivalsSlotId[] = s.isCity ? RIVALS_SLOTS : ['above', 'below'];
    for (const slot of slots) {
      const placed = s.slots[slot];
      if (def.onCard) {
        if (placed && placed.owner === undefined && !placed.underneath && def.onCard.includes(placed.cardId)) out.push({ settlementIndex, slot });
      } else if (!placed) out.push({ settlementIndex, slot });
    }
  });
  return out;
}

// Legal building sites in `p` for `def` (settlement/city and city cards
// placed in your own principality).
export function legalSlotsForCard(
  p: RivalsPrincipality,
  def: RivalsCardDef,
): Array<{ settlementIndex: number; slot: RivalsSlotId }> {
  if (def.foreign || !builderMayBuild(p, def)) return [];
  const sites = siteSlots(p, def);
  if (!def.canPlaceAt) return sites;
  const q = rivalsCardQuery(p);
  return sites.filter((loc) => def.canPlaceAt!({ host: q, builder: q }, loc));
}

// Every location `def` may be built at by `builder` (in `host`: the
// builder's own principality, or the opponent's for a foreign card). A
// marker card's location is the next marker index.
export function legalLocationsIn(
  builder: RivalsPrincipality,
  host: RivalsPrincipality,
  def: RivalsCardDef,
): RivalsLocation[] {
  if (!builderMayBuild(builder, def)) return [];
  let out: RivalsLocation[] = [];
  switch (placementOf(def)) {
    case 'settlementCity':
    case 'city':
      out = siteSlots(host, def);
      break;
    case 'region': {
      const rows: Array<['top' | 'bottom', RivalsRegion[]]> = [
        ['top', host.topRegions],
        ['bottom', host.bottomRegions],
      ];
      for (const [row, regs] of rows) {
        regs.forEach((reg, index) => {
          if (reg.expansion) return;
          if (def.regionType && reg.resource !== def.regionType) return;
          if (def.regionMinStored && reg.stored < def.regionMinStored) return;
          out.push({ at: 'region', row, index });
        });
      }
      break;
    }
    case 'road':
      out = builtRoadPositions(host)
        .filter((i) => !host.roadCards?.[i])
        .map((index) => ({ at: 'road' as const, index }));
      break;
    case 'metropolis':
      host.settlements.forEach((s, settlementIndex) => {
        if (s.isCity && !s.metropolis) out.push({ at: 'metropolis', settlementIndex });
      });
      break;
    case 'marker':
      out = [{ at: 'marker', index: host.markers?.length ?? 0 }];
      break;
    default:
      return [];
  }
  if (!def.canPlaceAt) return out;
  const q = { host: rivalsCardQuery(host), builder: rivalsCardQuery(builder) };
  return out.filter((loc) => def.canPlaceAt!(q, loc));
}

// The same, from the game: where `playerId` may build `def` now.
export function legalLocationsForCard(state: RivalsGame, playerId: PlayerId, def: RivalsCardDef): RivalsLocation[] {
  const me = state.rivals.principalities[playerId]!;
  const host = def.foreign ? state.rivals.principalities[opponentOf(state, playerId)]! : me;
  return legalLocationsIn(me, host, def);
}

// The settlement/city a site belongs to and the regions it borders: a card
// above settlement i touches top regions i and i + 1, below it the bottom
// ones (Rulebook p. 9: the city's extra sites touch the same two regions).
export function regionsBesideSite(
  p: RivalsPrincipality,
  settlementIndex: number,
  slot: RivalsSlotId,
): Array<{ row: 'top' | 'bottom'; index: number }> {
  const row = slot === 'above' || slot === 'above2' ? 'top' : 'bottom';
  const regs = row === 'top' ? p.topRegions : p.bottomRegions;
  return [settlementIndex, settlementIndex + 1]
    .filter((i) => regs[i] !== undefined)
    .map((index) => ({ row, index }));
}

// The regions a card at `loc` lies beside: a site's two, a region
// expansion's one, a road complement's two (above and below the road), a
// metropolis's four; none for a marker card.
export function regionsBesideLocation(p: RivalsPrincipality, loc: RivalsLocation): Array<{ row: 'top' | 'bottom'; index: number }> {
  if (isSiteLocation(loc)) return regionsBesideSite(p, loc.settlementIndex, loc.slot);
  switch (loc.at) {
    case 'region':
      return [{ row: loc.row, index: loc.index }];
    case 'road':
      return [
        ...(p.topRegions[loc.index] ? [{ row: 'top' as const, index: loc.index }] : []),
        ...(p.bottomRegions[loc.index] ? [{ row: 'bottom' as const, index: loc.index }] : []),
      ];
    case 'metropolis':
      return [
        ...regionsBesideSite(p, loc.settlementIndex, 'above'),
        ...regionsBesideSite(p, loc.settlementIndex, 'below'),
      ];
    case 'marker':
      return [];
  }
}

// Cost to pick a specific card from a draw stack during exchange (Rulebook
// pp. 10, 19, 27): 2, or less with a card that says so (Parish Hall 1,
// Town Hall 0).
export function exchangePickCost(p: RivalsPrincipality): number {
  let cost = 2;
  for (const id of ownCardIds(p)) {
    const c = RIVALS_CARDS[id]?.exchangePickCost;
    if (c !== undefined) cost = Math.min(cost, c);
  }
  return cost;
}

// Victory points for `playerId` in a Rivals for Catan game (Rulebook p. 16):
// settlements 1, cities 2, the advantage tokens, every card's VP (a
// metropolis's 2 on top of its city's), and the sets' own (e.g. missions).
export function calculateRivalsVp(state: GameState, playerId: PlayerId): number {
  if (!isRivals(state)) return 0;
  const p = state.rivals.principalities[playerId];
  if (!p) return 0;
  let vp = 0;
  for (const s of p.settlements) {
    vp += s.isCity ? 2 : 1;
  }
  if (state.rivals.strengthHolder === playerId) vp += 1;
  if (state.rivals.tradeHolder === playerId) vp += 1;
  vp += principalityPoints(p, 'vp');
  for (const set of Object.values(RIVALS_SET_DATA)) if (set.vp) vp += set.vp(state.rivals, playerId);
  return vp;
}

// Best resource a player can store right now (prefers resources needed for cities/settlements/roads).
export function pickStorableResource(
  p: RivalsPrincipality,
  preferred: readonly RivalsResource[] = ['ore', 'wheat', 'brick', 'wood', 'sheep', 'gold'],
): RivalsResource | null {
  for (const r of preferred) {
    const [, gained] = gainRivalsResource(p, r, 1);
    if (gained > 0) return r;
  }
  for (const r of RIVALS_RESOURCES) {
    const [, gained] = gainRivalsResource(p, r, 1);
    if (gained > 0) return r;
  }
  return null;
}

// Unused helper to keep RESOURCES referenced if needed.
export const STANDARD_RESOURCES = RESOURCES;
