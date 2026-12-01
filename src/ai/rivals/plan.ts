import type { RivalsLocation, RivalsResource, RivalsTradeAction } from '@/game/types';
import { RIVALS_RESOURCES } from '@/game/types';
import { RIVALS_CARDS, RIVALS_CENTER_COSTS, placementOf } from '@/game/modules/rivals/catalogue';
import { countPrincipalityCard, placedCardsOf } from '@/game/modules/rivals/state';
import { rivalsRequirementIssue } from '@/game/modules/rivals';
import {
  brigandCount,
  capacity,
  emptyRes,
  isTopSlot,
  missingFor,
  productionRates,
  room,
  type Cost,
  type Res,
  type RivalsView,
} from './view';
import { VP, bestSite, costValue, effectiveCost, placeValue, resWeight, vpGain } from './value';

// What the AI is saving for, and how it gets the resources: the goal
// (settlement, road toward one, city, or an expansion worth its cost), the
// resources it most wants (picks, demands, trades) and a short trade plan
// that completes a cost this turn.

export type GoalKind = 'settlement' | 'road' | 'city' | 'card';

export interface Goal {
  kind: GoalKind;
  // What the next build costs, and the whole goal (road + settlement).
  build: Cost;
  full: Cost;
  value: number;
  score: number;
  cardId?: string;
  fromFaceUp?: boolean;
  site?: RivalsLocation;
}

export function settlementPossible(v: RivalsView): boolean {
  return v.state.rivals.settlementsLeft > 0 && v.state.rivals.regionDeck.length >= 2;
}

export function hasOpenRoad(v: RivalsView): boolean {
  return v.p.roadLeft || v.p.roadRight;
}

export function sumCosts(a: Cost, b: Cost): Cost {
  const out: Cost = {};
  for (const r of RIVALS_RESOURCES) {
    const n = (a[r] ?? 0) + (b[r] ?? 0);
    if (n > 0) out[r] = n;
  }
  return out;
}

// Rounds until the missing resources come in (production, plus about one
// resource of choice every few rounds from events and trades).
export function turnsFor(v: RivalsView, cost: Cost, have: Res = v.have): number {
  const miss = missingFor(have, cost);
  const rates = productionRates(v.p);
  let t = 0;
  for (const r of RIVALS_RESOURCES) {
    if (miss[r] <= 0) continue;
    if ((cost[r] ?? 0) > capacity(v.p, r)) return Infinity;
    t += miss[r] / (rates[r] + 0.3);
  }
  return t;
}

// Expansion cards we could build now or soon (hand + face-up stack), with
// their best site.
export interface CardOption {
  cardId: string;
  fromFaceUp: boolean;
  site: RivalsLocation;
  cost: Cost;
  value: number;
}

export function cardOptions(v: RivalsView): CardOption[] {
  const out: CardOption[] = [];
  const seen = new Set<string>();
  const sources: Array<{ cardId: string; fromFaceUp: boolean }> = [
    ...v.p.hand.map((c) => ({ cardId: c.cardId, fromFaceUp: false })),
    ...v.state.rivals.faceUpStack.map((cardId) => ({ cardId, fromFaceUp: true })),
  ];
  for (const src of sources) {
    const key = `${src.cardId}:${src.fromFaceUp}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const def = RIVALS_CARDS[src.cardId];
    // (The Gold Cache is placed by its own rule in turn.ts; sea cards are the Explorers set's.)
    if (!def || def.kind === 'action' || def.kind === 'regionExpansion' || placementOf(def) === 'sea') continue;
    // (Not while a requirement fails: the Era of Sages / Prosperity cards' owls and stars.)
    if (rivalsRequirementIssue(v.state, v.me, def)) continue;
    const pick = bestSite(v, def);
    if (!pick) continue;
    out.push({ cardId: src.cardId, fromFaceUp: src.fromFaceUp, site: pick.site, cost: effectiveCost(v, def), value: placeValue(v, def, pick.site) });
  }
  return out;
}

function cityValue(v: RivalsView): number {
  // City expansions in hand with no free city site make the city worth more.
  const freeCitySite = v.p.settlements.some((s) => s.isCity && (!s.slots.above || !s.slots.below || !s.slots.above2 || !s.slots.below2));
  const cityCards = v.p.hand.filter((c) => RIVALS_CARDS[c.cardId]?.kind === 'cityBuilding').length;
  const vpCityCards = v.p.hand.filter((c) => {
    const d = RIVALS_CARDS[c.cardId];
    return d?.kind === 'cityBuilding' && (d.vp ?? 0) > 0;
  }).length;
  return VP + (v.theme ? 2.0 : 0.8) + (freeCitySite ? 0 : 0.6 * cityCards + 1.2 * vpCityCards);
}

export const SETTLEMENT_VALUE = VP + 3.3;

// Every goal we could work toward, best first.
export function goalsOf(v: RivalsView): Goal[] {
  const out: Goal[] = [];
  const score = (value: number, cost: Cost) => {
    const t = turnsFor(v, cost);
    return Number.isFinite(t) ? value / (1 + t) : -Infinity;
  };
  if (settlementPossible(v)) {
    if (hasOpenRoad(v)) {
      const c = RIVALS_CENTER_COSTS.settlement;
      out.push({ kind: 'settlement', build: c, full: c, value: SETTLEMENT_VALUE, score: score(SETTLEMENT_VALUE, c) });
    } else if (v.state.rivals.roadsLeft > 0) {
      const full = sumCosts(RIVALS_CENTER_COSTS.road, RIVALS_CENTER_COSTS.settlement);
      out.push({ kind: 'road', build: RIVALS_CENTER_COSTS.road, full, value: SETTLEMENT_VALUE, score: score(SETTLEMENT_VALUE, full) });
    }
  }
  if (v.state.rivals.citiesLeft > 0 && v.p.settlements.some((s) => !s.isCity)) {
    const c = RIVALS_CENTER_COSTS.city;
    const value = cityValue(v);
    out.push({ kind: 'city', build: c, full: c, value, score: score(value, c) });
  }
  for (const opt of cardOptions(v)) {
    const net = opt.value - costValue(v, opt.cost);
    const def = RIVALS_CARDS[opt.cardId]!;
    if (net < 0.3 && vpGain(v.p, def) === 0) continue;
    out.push({
      kind: 'card',
      build: opt.cost,
      full: opt.cost,
      value: opt.value,
      score: score(opt.value * 0.85, opt.cost),
      cardId: opt.cardId,
      fromFaceUp: opt.fromFaceUp,
      site: opt.site,
    });
  }
  return out.filter((g) => g.score > -Infinity).sort((a, b) => b.score - a.score);
}

// Resources kept for the goal: the part of its cost we already hold.
export function reserveFor(v: RivalsView, goal: Goal | null): Res {
  const out = emptyRes();
  if (!goal) return out;
  for (const r of RIVALS_RESOURCES) out[r] = Math.min(v.have[r], goal.full[r] ?? 0);
  return out;
}

// Paying `cost` leaves the reserve untouched.
export function leavesReserve(v: RivalsView, cost: Cost, reserve: Res): boolean {
  return RIVALS_RESOURCES.every((r) => v.have[r] - (cost[r] ?? 0) >= reserve[r]);
}

// ---------------------------------------------------------------------------
// Which resources we want
// ---------------------------------------------------------------------------

export interface Wants {
  goal: Goal | null;
  second: Goal | null;
}

export function wantsOf(v: RivalsView): Wants {
  const goals = goalsOf(v);
  return { goal: goals[0] ?? null, second: goals[1] ?? null };
}

// How much one more `r` is worth to us, given what we hold (`have`) and how
// much room is left (`left`). Negative = can't store it.
export function desire(v: RivalsView, r: RivalsResource, have: Res, left: Res, wants: Wants): number {
  if (left[r] <= 0) return -1;
  let d = resWeight(v, r);
  const need = (g: Goal | null) => (g ? Math.max(0, (g.full[r] ?? 0) - have[r]) : 0);
  if (need(wants.goal) > 0) d += 2.0;
  else if (need(wants.second) > 0) d += 0.6;
  // A region about to fill up wastes production.
  if (left[r] <= 1) d -= 0.2;
  if (brigandCount(v.p) > 7 && (r === 'gold' || r === 'sheep')) d -= 0.4;
  return d;
}

export function roomLeft(v: RivalsView): Res {
  const out = emptyRes();
  for (const r of RIVALS_RESOURCES) out[r] = room(v.p, r);
  return out;
}

// Choose resources one at a time, most wanted first. `stock` limits what can
// be taken (the opponent's supply); `goldEach` = each costs 1 gold (stop
// when the resource isn't worth the gold).
export function pickResources(
  v: RivalsView,
  opts: { count: number; min: number; allowed?: readonly RivalsResource[]; stock?: Res; goldEach?: boolean },
  wants: Wants = wantsOf(v),
): RivalsResource[] {
  const allowed = (opts.allowed ?? RIVALS_RESOURCES).filter((r) => !(opts.goldEach && r === 'gold'));
  const have = { ...v.have };
  const left = roomLeft(v);
  const taken = emptyRes();
  const picks: RivalsResource[] = [];
  for (let k = 0; k < opts.count; k++) {
    let best: RivalsResource | null = null;
    let bestD = -Infinity;
    for (const r of allowed) {
      if (opts.stock && opts.stock[r] - taken[r] <= 0) continue;
      const d = desire(v, r, have, left, wants);
      if (d < 0) continue;
      if (d > bestD) {
        bestD = d;
        best = r;
      }
    }
    if (opts.goldEach && best && k >= opts.min) {
      const goldNeed = wants.goal ? (wants.goal.full.gold ?? 0) : 0;
      const goldWorth = have.gold <= goldNeed ? resWeight(v, 'gold') + 1.5 : resWeight(v, 'gold');
      if (bestD < goldWorth + 0.3) best = null;
    }
    if (!best) {
      if (k >= opts.min) break;
      // Must take one but nothing fits: from the supply it's simply lost.
      if (opts.stock) break;
      best = allowed[0]!;
    }
    picks.push(best);
    taken[best] += 1;
    have[best] += 1;
    left[best] = Math.max(0, left[best] - 1);
    if (opts.goldEach) have.gold = Math.max(0, have.gold - 1);
  }
  return picks;
}

// The resources we'd miss least (to give away), with what we hold.
export function leastWanted(v: RivalsView, n: number, wants: Wants = wantsOf(v), have: Res = v.have): RivalsResource[] {
  const h = { ...have };
  const out: RivalsResource[] = [];
  for (let k = 0; k < n; k++) {
    let best: RivalsResource | null = null;
    let bestKeep = Infinity;
    for (const r of RIVALS_RESOURCES) {
      if (h[r] <= 0) continue;
      const left = emptyRes();
      for (const q of RIVALS_RESOURCES) left[q] = 1;
      const h2 = { ...h, [r]: h[r] - 1 };
      const keep = desire(v, r, h2, left, wants);
      if (keep < bestKeep) {
        bestKeep = keep;
        best = r;
      }
    }
    if (!best) break;
    out.push(best);
    h[best] -= 1;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Trades
// ---------------------------------------------------------------------------

export type TradeStep = Omit<RivalsTradeAction, 'type' | 'playerId'>;

interface LargeShipSide {
  settlementIndex: number;
  slot: RivalsTradeAction['slot'];
  side: 'left' | 'right';
  row: 'top' | 'bottom';
  index: number;
}

function largeShipSides(v: RivalsView): LargeShipSide[] {
  const out: LargeShipSide[] = [];
  for (const x of placedCardsOf(v.p)) {
    if (x.def.id !== 'largeTradeShip') continue;
    const row = isTopSlot(x.slot) ? 'top' : 'bottom';
    out.push({ settlementIndex: x.settlementIndex, slot: x.slot, side: 'left', row, index: x.settlementIndex });
    out.push({ settlementIndex: x.settlementIndex, slot: x.slot, side: 'right', row, index: x.settlementIndex + 1 });
  }
  return out;
}

// The cheapest single trade that turns resources we can spare (`spare`)
// into one `receive`.
export function bestTradeFor(
  v: RivalsView,
  receive: RivalsResource,
  spare: Res,
  state: { mintsLeft: number; regionStored: Map<string, number> } = tradeState(v),
): { step: TradeStep; give: RivalsResource; n: number; loss: number } | null {
  let best: { step: TradeStep; give: RivalsResource; n: number; loss: number } | null = null;
  const consider = (step: TradeStep, give: RivalsResource, n: number) => {
    const full = [...v.p.topRegions, ...v.p.bottomRegions].filter((r) => r.resource === give).every((r) => r.stored >= 3);
    const loss = n * resWeight(v, give) * (full ? 0.75 : 1);
    if (!best || loss < best.loss - 1e-9) best = { step, give, n, loss };
  };
  if (receive !== 'gold' && state.mintsLeft > 0 && spare.gold >= 1) {
    consider({ mode: 'mint1to1', give: 'gold', receive }, 'gold', 1);
  }
  const ships = new Set(placedCardsOf(v.p).map((x) => x.def.tradeShipResource).filter((r): r is RivalsResource => !!r));
  for (const g of ships) {
    if (g !== receive && spare[g] >= 2) consider({ mode: 'ship2to1', give: g, receive }, g, 2);
  }
  for (const side of largeShipSides(v)) {
    const regs = side.row === 'top' ? v.p.topRegions : v.p.bottomRegions;
    const reg = regs[side.index];
    if (!reg || reg.resource === receive) continue;
    const stored = state.regionStored.get(reg.id) ?? reg.stored;
    if (stored >= 2 && spare[reg.resource] >= 2) {
      consider(
        { mode: 'largeShip2to1', give: reg.resource, receive, settlementIndex: side.settlementIndex, slot: side.slot, regionSide: side.side },
        reg.resource,
        2,
      );
    }
  }
  for (const g of RIVALS_RESOURCES) {
    if (g !== receive && spare[g] >= 3) consider({ mode: 'bank3to1', give: g, receive }, g, 3);
  }
  return best;
}

function tradeState(v: RivalsView): { mintsLeft: number; regionStored: Map<string, number> } {
  return {
    mintsLeft: countPrincipalityCard(v.p, 'mint') - v.state.rivals.mintsUsedThisTurn,
    regionStored: new Map([...v.p.topRegions, ...v.p.bottomRegions].map((r) => [r.id, r.stored])),
  };
}

// Trades (at most `maxSteps`) that make `cost` affordable this turn, giving
// only what `cost` doesn't need. Null when there's no such plan.
export function planTrades(v: RivalsView, cost: Cost, maxSteps = 4): TradeStep[] | null {
  const have = { ...v.have };
  const left = roomLeft(v);
  const st = tradeState(v);
  const steps: TradeStep[] = [];
  for (;;) {
    const miss = missingFor(have, cost);
    const need = RIVALS_RESOURCES.filter((r) => miss[r] > 0);
    if (need.length === 0) return steps;
    if (steps.length >= maxSteps) return null;
    const spare = emptyRes();
    for (const r of RIVALS_RESOURCES) spare[r] = Math.max(0, have[r] - (cost[r] ?? 0));
    let pick: { step: TradeStep; give: RivalsResource; n: number; loss: number; receive: RivalsResource } | null = null;
    for (const r of need) {
      if (left[r] <= 0) return null;
      const t = bestTradeFor(v, r, spare, st);
      if (t && (!pick || t.loss < pick.loss)) pick = { ...t, receive: r };
    }
    if (!pick) return null;
    steps.push(pick.step);
    have[pick.give] -= pick.n;
    left[pick.give] += pick.n;
    have[pick.receive] += 1;
    left[pick.receive] -= 1;
    if (pick.step.mode === 'mint1to1') st.mintsLeft -= 1;
    if (pick.step.mode === 'largeShip2to1') {
      const regs = pick.step.regionSide === 'right' ? pick.step.settlementIndex! + 1 : pick.step.settlementIndex!;
      const row = pick.step.slot && isTopSlot(pick.step.slot) ? v.p.topRegions : v.p.bottomRegions;
      const reg = row[regs];
      if (reg) st.regionStored.set(reg.id, (st.regionStored.get(reg.id) ?? reg.stored) - 2);
    }
  }
}


