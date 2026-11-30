import type {
  GameState,
  PlayerId,
  ResourceBank,
  RivalsLogEvent,
  RivalsPlacedCard,
  RivalsPrincipality,
  RivalsRegion,
  RivalsResource,
  RivalsSlotId,
  RivalsState,
} from '../../types';
import { RESOURCES, RIVALS_RESOURCES } from '../../types';
import { RIVALS_CARDS, type RivalsCardDef } from './catalogue';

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

// All placed cards in a player's principality (including a Parish Hall underneath a Town Hall).
export function placedCardsOf(p: RivalsPrincipality): Array<{
  settlementIndex: number;
  slot: RivalsSlotId;
  placed: RivalsPlacedCard;
  def: RivalsCardDef;
}> {
  const out: Array<{
    settlementIndex: number;
    slot: RivalsSlotId;
    placed: RivalsPlacedCard;
    def: RivalsCardDef;
  }> = [];
  p.settlements.forEach((s, settlementIndex) => {
    for (const slot of ['above', 'below', 'above2', 'below2'] as const) {
      const placed = s.slots[slot];
      if (!placed) continue;
      const def = RIVALS_CARDS[placed.cardId];
      if (def) out.push({ settlementIndex, slot, placed, def });
    }
  });
  return out;
}

export function hasPrincipalityCard(p: RivalsPrincipality, cardId: string): boolean {
  for (const s of p.settlements) {
    for (const placed of Object.values(s.slots)) {
      if (!placed) continue;
      if (placed.cardId === cardId || placed.underneath === cardId) return true;
    }
  }
  return false;
}

export function countPrincipalityCard(p: RivalsPrincipality, cardId: string): number {
  let n = 0;
  for (const s of p.settlements) {
    for (const placed of Object.values(s.slots)) {
      if (!placed) continue;
      if (placed.cardId === cardId || placed.underneath === cardId) n++;
    }
  }
  return n;
}

export function tradeShipCount(p: RivalsPrincipality): number {
  return placedCardsOf(p).filter((x) => x.def.kind === 'unitTradeShip').length;
}

export function heroCount(p: RivalsPrincipality): number {
  return placedCardsOf(p).filter((x) => x.def.kind === 'unitHero').length;
}

export function strengthPoints(p: RivalsPrincipality): number {
  return placedCardsOf(p).reduce((sum, x) => sum + (x.def.strength ?? 0), 0);
}

export function commercePoints(p: RivalsPrincipality): number {
  const cards = placedCardsOf(p);
  let sum = cards.reduce((acc, x) => acc + (x.def.commerce ?? 0), 0);
  if (hasPrincipalityCard(p, 'saltSilo')) {
    sum += tradeShipCount(p);
  }
  if (hasPrincipalityCard(p, 'tradingBase')) {
    sum += countPrincipalityCard(p, 'marketplace') + countPrincipalityCard(p, 'harbor');
  }
  return sum;
}

export function skillPoints(p: RivalsPrincipality): number {
  return placedCardsOf(p).reduce((sum, x) => sum + (x.def.skill ?? 0), 0);
}

export function progressPoints(p: RivalsPrincipality): number {
  return placedCardsOf(p).reduce((sum, x) => sum + (x.def.progress ?? 0), 0);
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

// Units are heroes, trade ships and the other units (Pirate Ship, Chief
// Cannoneer); buildings are settlement/city and city expansions.
export function isRivalsUnit(def: RivalsCardDef): boolean {
  return def.kind === 'unitHero' || def.kind === 'unitTradeShip' || def.kind === 'unitOther';
}

export function isRivalsBuilding(def: RivalsCardDef): boolean {
  return def.kind === 'building' || def.kind === 'cityBuilding';
}

// Free room for `resource` in the single region (or Gold Cache) with the
// most room — the cap for Brigands ("no more than you can accommodate in 1
// of your regions").
export function largestRegionRoom(p: RivalsPrincipality, resource: RivalsResource): number {
  let best = 0;
  for (const reg of [...p.topRegions, ...p.bottomRegions]) {
    if (reg.resource === resource) best = Math.max(best, 3 - reg.stored);
    if (resource === 'gold' && reg.goldCache !== undefined) best = Math.max(best, 3 - reg.goldCache);
  }
  return best;
}

// Total free room for `resource` across your regions (and Gold Caches for gold).
export function storageRoom(p: RivalsPrincipality, resource: RivalsResource): number {
  let room = 0;
  for (const reg of [...p.topRegions, ...p.bottomRegions]) {
    if (reg.resource === resource) room += 3 - reg.stored;
    if (resource === 'gold' && reg.goldCache !== undefined) room += 3 - reg.goldCache;
  }
  return room;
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

// Total resources stored across a player's regions (and Gold Cache).
export function rivalsResourcesOf(p: RivalsPrincipality): Record<RivalsResource, number> {
  const out: Record<RivalsResource, number> = {
    wood: 0,
    brick: 0,
    sheep: 0,
    wheat: 0,
    ore: 0,
    gold: 0,
  };
  for (const reg of [...p.topRegions, ...p.bottomRegions]) {
    out[reg.resource] += reg.stored;
    if (reg.goldCache) out.gold += reg.goldCache;
  }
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

// Add `amount` of `resource` to a player's regions (up to 3 per region, plus
// Gold Cache for gold). Returns the new principality and the amount actually stored.
export function gainRivalsResource(
  p: RivalsPrincipality,
  resource: RivalsResource,
  amount: number,
): [RivalsPrincipality, number] {
  if (amount <= 0) return [p, 0];
  let rem = amount;
  let gained = 0;
  const fill = (regs: RivalsRegion[]): RivalsRegion[] =>
    regs.map((reg) => {
      let next = reg;
      if (reg.resource === resource && rem > 0 && reg.stored < 3) {
        const add = Math.min(rem, 3 - reg.stored);
        next = { ...next, stored: reg.stored + add };
        rem -= add;
        gained += add;
      }
      if (resource === 'gold' && rem > 0 && next.goldCache !== undefined && next.goldCache < 3) {
        const add = Math.min(rem, 3 - next.goldCache);
        next = { ...next, goldCache: next.goldCache + add };
        rem -= add;
        gained += add;
      }
      return next;
    });
  const topRegions = fill(p.topRegions);
  const bottomRegions = fill(p.bottomRegions);
  return [{ ...p, topRegions, bottomRegions }, gained];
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
  const drain = (regs: RivalsRegion[]): RivalsRegion[] =>
    regs.map((reg) => {
      let next = reg;
      const r = reg.resource;
      if (rem[r] > 0 && next.stored > 0) {
        const take = Math.min(rem[r], next.stored);
        next = { ...next, stored: next.stored - take };
        rem[r] -= take;
      }
      if (rem.gold > 0 && next.goldCache && next.goldCache > 0) {
        const take = Math.min(rem.gold, next.goldCache);
        next = { ...next, goldCache: next.goldCache - take };
        rem.gold -= take;
      }
      return next;
    });
  const topRegions = drain(p.topRegions);
  const bottomRegions = drain(p.bottomRegions);
  for (const r of RIVALS_RESOURCES) {
    if (rem[r] > 0) throw new Error(`Not enough ${r}`);
  }
  return { ...p, topRegions, bottomRegions };
}

// Effective cost of a card for `p` (accounting for Drill Ground on heroes and
// Building Crane on city buildings costing >4 resources).
export function effectiveCardCost(
  p: RivalsPrincipality,
  def: RivalsCardDef,
  discountResource?: RivalsResource,
): Partial<Record<RivalsResource, number>> {
  const raw = { ...def.cost };
  const totalCost = RIVALS_RESOURCES.reduce((s, r) => s + (raw[r] ?? 0), 0);
  const hasDiscount =
    (def.kind === 'unitHero' && hasPrincipalityCard(p, 'drillGround')) ||
    (def.kind === 'cityBuilding' && totalCost > 4 && hasPrincipalityCard(p, 'buildingCrane'));
  if (!hasDiscount) return raw;
  const have = rivalsResourcesOf(p);
  // Prefer the requested discount resource, or a resource in the cost that the player is short of, or the first positive cost resource.
  const candidates = RIVALS_RESOURCES.filter((r) => (raw[r] ?? 0) > 0);
  const pick =
    (discountResource && (raw[discountResource] ?? 0) > 0 ? discountResource : undefined) ??
    candidates.find((r) => (raw[r] ?? 0) > have[r]) ??
    candidates[0];
  if (pick) raw[pick] = Math.max(0, (raw[pick] ?? 0) - 1);
  return raw;
}

// Legal building slots in `p` for `def`.
export function legalSlotsForCard(
  p: RivalsPrincipality,
  def: RivalsCardDef,
): Array<{ settlementIndex: number; slot: RivalsSlotId }> {
  if (def.unique && hasPrincipalityCard(p, def.id)) return [];
  if (def.requiresBuilding && !def.requiresBuilding.some((b) => hasPrincipalityCard(p, b))) return [];
  if (def.requiresProgressPoints && progressPoints(p) < def.requiresProgressPoints) return [];
  if (def.id === 'townHall') {
    // Town Hall goes onto a Parish Hall in a city.
    const out: Array<{ settlementIndex: number; slot: RivalsSlotId }> = [];
    p.settlements.forEach((s, settlementIndex) => {
      if (!s.isCity) return;
      for (const slot of ['above', 'below', 'above2', 'below2'] as const) {
        if (s.slots[slot]?.cardId === 'parishHall') out.push({ settlementIndex, slot });
      }
    });
    return out;
  }
  if (def.kind !== 'building' && def.kind !== 'cityBuilding' && def.kind !== 'unitHero' && def.kind !== 'unitTradeShip' && def.kind !== 'unitOther') {
    return [];
  }
  const cityOnly = def.kind === 'cityBuilding';
  const out: Array<{ settlementIndex: number; slot: RivalsSlotId }> = [];
  p.settlements.forEach((s, settlementIndex) => {
    if (cityOnly && !s.isCity) return;
    const slots: readonly RivalsSlotId[] = s.isCity
      ? ['above', 'below', 'above2', 'below2']
      : ['above', 'below'];
    for (const slot of slots) {
      if (!s.slots[slot]) out.push({ settlementIndex, slot });
    }
  });
  return out;
}

// Cost to pick a specific card from a draw stack during exchange (Rulebook pp. 10, 19, 27).
export function exchangePickCost(p: RivalsPrincipality): number {
  if (hasPrincipalityCard(p, 'townHall')) return 0;
  if (hasPrincipalityCard(p, 'parishHall')) return 1;
  return 2;
}

// Victory points for `playerId` in a Rivals for Catan game (Rulebook p. 16).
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
  const ships = tradeShipCount(p);
  for (const { def } of placedCardsOf(p)) {
    vp += def.vp ?? 0;
    if (def.id === 'harbor' && ships >= 3) vp += 1;
  }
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
