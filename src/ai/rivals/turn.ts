import type {
  Action,
  RivalsBuildCenterAction,
  RivalsLocation,
  RivalsPlayCardAction,
  RivalsResource,
  RivalsSiteRef,
  RivalsThemeSet,
} from '@/game/types';
import { RIVALS_RESOURCES } from '@/game/types';
import { RIVALS_CARDS, RIVALS_CENTER_COSTS, placementOf as placementOfCard } from '@/game/modules/rivals/catalogue';
import { rivalsMustReplenish, rivalsRequirementIssue } from '@/game/modules/rivals';
import { arsonistTargets } from '@/game/modules/rivals/sets/eraOfTurmoil/rules';
import {
  countPrincipalityCard,
  exchangePickCost,
  handLimit,
  isSiteLocation,
  largestRegionRoom,
  legalLocationsForCard,
  placedCardsOf,
  rivalsResourcesOf,
  skillPoints,
} from '@/game/modules/rivals/state';
import { calculateVictoryPoints } from '@/game/scoring/points';
import {
  boostCounts,
  brigandLoss,
  canPay,
  emptyRes,
  firstLegal,
  handHas,
  isLegal,
  isTopSlot,
  room,
  type RivalsView,
} from './view';
import {
  bestTradeFor,
  cardOptions,
  desire,
  hasOpenRoad,
  leastWanted,
  leavesReserve,
  pickResources,
  planTrades,
  reserveFor,
  roomLeft,
  settlementPossible,
  wantsOf,
  type Goal,
  type Wants,
} from './plan';
import {
  VP,
  commerceGain,
  costValue,
  discountPick,
  expectedBestOf,
  handValue,
  keepValue,
  meanValue,
  opponentView,
  placeValue,
  poolValues,
  price,
  resWeight,
  tokenDelta,
  unseenPool,
  vpGain,
} from './value';
import { aiActionPlays, aiEndOfTurnMove, aiMainMoves, aiPreRoll } from './sets';

// The Rivals AI's own turn. Before the roll: Brigitta / Reiner when they pay.
// The Action phase is a priority tree (every move checked by the reducer):
//   settlement > city > expansions that add victory points now (their own,
//   a Harbor's, an advantage token) > the road toward the next settlement >
//   free cards and action cards that pay > the goal (plan.ts) or the trades
//   that complete it this turn > other expansions worth their cost that
//   leave the goal's resources alone > a road > a trade out of a full region
//   or away from the Brigand Attack > (Theme Games) removing a weak card for
//   a much better one > end the Action phase.
// End of the turn: put the least useful cards back when over the limit, draw
// blind from the back whose unseen cards are worth most, then exchange the
// least useful card when it pays: blind, or paying to choose (whether to pay
// rests on what the stack is expected to hold; only then does it look).

// ---------------------------------------------------------------------------
// Before the roll: Brigitta (choose the production number) and Reiner
// (Celebration with an extra resource).
// ---------------------------------------------------------------------------

function dieGain(v: RivalsView, who: 'me' | 'opp', die: number, wants: Wants): number {
  const p = who === 'me' ? v.p : v.o;
  const b = boostCounts(p);
  const have = rivalsResourcesOf(p);
  const left = emptyRes();
  for (const r of RIVALS_RESOURCES) left[r] = room(p, r);
  let gain = 0;
  const add = (reg: { resource: RivalsResource; die: number; stored: number }, boost: number) => {
    if (reg.die !== die) return;
    const n = Math.min(3 - reg.stored, 1 + boost);
    if (n <= 0) return;
    const w = who === 'me' ? Math.max(0.3, desire(v, reg.resource, have, left, wants)) : resWeight(v, reg.resource);
    gain += n * w;
  };
  p.topRegions.forEach((reg, i) => add(reg, b.top[i] ?? 0));
  p.bottomRegions.forEach((reg, i) => add(reg, b.bottom[i] ?? 0));
  return gain;
}

function brigittaDie(v: RivalsView): number | null {
  const wants = wantsOf(v);
  const scores = [1, 2, 3, 4, 5, 6].map((d) => dieGain(v, 'me', d, wants) - 0.6 * dieGain(v, 'opp', d, wants));
  const best = Math.max(...scores);
  const avg = scores.reduce((a, b) => a + b, 0) / 6;
  if (best - avg < 1.0) return null;
  return scores.indexOf(best) + 1;
}

function reinerWorth(v: RivalsView): boolean {
  const mine = skillPoints(v.p);
  const theirs = skillPoints(v.o);
  const meGets = (mine >= theirs ? 1 : 0) + 1;
  const oppGets = theirs >= mine ? 1 : 0;
  // Celebration also means no Brigand Attack this roll.
  const brigandSaved = (brigandLoss(v.p) * resWeight(v, 'sheep')) / 6;
  return meGets - 0.7 * oppGets + brigandSaved >= 1;
}

export function preRollAction(v: RivalsView, rollDice: () => [number, number]): Action {
  const { state, me } = v;
  if (handHas(v.p, 'brigitta') && state.rivals.forcedProductionDie === undefined) {
    const die = brigittaDie(v);
    if (die !== null) {
      const a: Action = { type: 'rivalsPlayCard', playerId: me, cardId: 'brigitta', die };
      if (isLegal(state, a)) return a;
    }
  }
  if (handHas(v.p, 'reiner') && !state.rivals.forcedCelebration && reinerWorth(v)) {
    const a: Action = { type: 'rivalsPlayCard', playerId: me, cardId: 'reiner' };
    if (isLegal(state, a)) return a;
  }
  // The expansions' own moves before the roll.
  const extra = aiPreRoll(v);
  if (extra && isLegal(state, extra)) return extra;
  return { type: 'rollDice', playerId: me, dice: rollDice() };
}

// ---------------------------------------------------------------------------
// The Action phase
// ---------------------------------------------------------------------------

function road(v: RivalsView): RivalsBuildCenterAction {
  return { type: 'rivalsBuildCenter', playerId: v.me, kind: 'road', side: v.p.roadRight ? 'left' : 'right' };
}

// Scout: the 2 regions we want most from the region stack (the Scout lets
// us look through it).
function regionPickValue(v: RivalsView, reg: { resource: RivalsResource; die: number }): number {
  const regs = [...v.p.topRegions, ...v.p.bottomRegions];
  let val = resWeight(v, reg.resource);
  if (!regs.some((r) => r.resource === reg.resource)) val += 1.0;
  if (!regs.some((r) => r.die === reg.die)) val += 0.4;
  if (v.p.hand.some((c) => RIVALS_CARDS[c.cardId]?.boostResource === reg.resource)) val += 0.8;
  const wants = wantsOf(v);
  if (wants.goal && (wants.goal.full[reg.resource] ?? 0) > v.have[reg.resource]) val += 0.3;
  return val;
}

function settlement(v: RivalsView): RivalsBuildCenterAction {
  const side = v.p.roadRight ? 'right' : 'left';
  const a: RivalsBuildCenterAction = { type: 'rivalsBuildCenter', playerId: v.me, kind: 'settlement', side };
  const deck = v.state.rivals.regionDeck;
  if (handHas(v.p, 'scout') && deck.length >= 2) {
    const ranked = deck.map((reg, i) => ({ i, val: regionPickValue(v, reg) })).sort((x, y) => y.val - x.val || x.i - y.i);
    a.scoutPicks = [ranked[0]!.i, ranked[1]!.i];
  }
  return a;
}

function city(v: RivalsView): RivalsBuildCenterAction | null {
  const idx = v.p.settlements
    .map((s, i) => ({ s, i }))
    .filter(({ s }) => !s.isCity)
    .sort((a, b) => Object.keys(b.s.slots).length - Object.keys(a.s.slots).length || a.i - b.i)[0]?.i;
  if (idx === undefined) return null;
  return { type: 'rivalsBuildCenter', playerId: v.me, kind: 'city', settlementIndex: idx };
}

// Build an expansion card with the extra choices some of them take (a
// building site as settlementIndex / slot, any other place as `location`).
function playExpansion(v: RivalsView, cardId: string, fromFaceUp: boolean, site: RivalsLocation): RivalsPlayCardAction {
  const def = RIVALS_CARDS[cardId]!;
  const a: RivalsPlayCardAction = {
    type: 'rivalsPlayCard',
    playerId: v.me,
    cardId,
    ...(isSiteLocation(site) ? { settlementIndex: site.settlementIndex, slot: site.slot } : { location: site }),
    ...(fromFaceUp ? { fromFaceUp: true } : {}),
  };
  const discount = discountPick(v, def);
  if (discount) a.giveResources = [discount];
  if (cardId === 'stapleHouse' || cardId === 'fairgrounds') {
    a.resources = pickResources(afterPaying(v, def.cost), { count: 2, min: 2 });
  }
  if (cardId === 'titheBarn') {
    a.resources = [room(v.p, 'wheat') >= room(v.p, 'sheep') ? 'wheat' : 'sheep'];
  }
  if (cardId === 'library') {
    // Library: take a card from a draw stack. The stack is chosen blind,
    // then we may look through it.
    const stack = bestDrawStack(v);
    if (stack) {
      const cards = v.state.rivals.drawStacks.find((st) => st.id === stack)!.cards;
      const ranked = cards.map((c, i) => ({ i, val: handValue(v, c) })).sort((x, y) => y.val - x.val || x.i - y.i);
      if (ranked[0]) a.libraryPick = { stackId: stack, index: ranked[0].i };
    }
  }
  return a;
}

// The view after paying `cost` (for picks that come after the payment).
function afterPaying(v: RivalsView, cost: Partial<Record<RivalsResource, number>>): RivalsView {
  const have = { ...v.have };
  for (const r of RIVALS_RESOURCES) have[r] = Math.max(0, have[r] - (cost[r] ?? 0));
  return { ...v, have };
}

function goldCacheAction(v: RivalsView): RivalsPlayCardAction | null {
  if (!handHas(v.p, 'goldCache')) return null;
  const rows = [
    ...v.p.topRegions.map((r, i) => ({ r, row: 'top' as const, i })),
    ...v.p.bottomRegions.map((r, i) => ({ r, row: 'bottom' as const, i })),
  ].filter((x) => !x.r.expansion);
  const pick = rows.find((x) => x.r.resource === 'gold') ?? rows[0];
  if (!pick) return null;
  return { type: 'rivalsPlayCard', playerId: v.me, cardId: 'goldCache', regionRow: pick.row, regionIndex: pick.i };
}

// Action cards worth playing right now, with their value.
function actionCardPlays(v: RivalsView, wants: Wants): Array<{ action: RivalsPlayCardAction; value: number }> {
  const out: Array<{ action: RivalsPlayCardAction; value: number }> = [];
  const { state, me, p, o } = v;
  const oppRes = rivalsResourcesOf(o);
  const seen = new Set<string>();
  for (const ref of p.hand) {
    const id = ref.cardId;
    if (seen.has(id)) continue;
    seen.add(id);
    const def = RIVALS_CARDS[id];
    if (!def || def.kind !== 'action') continue;
    if (['brigitta', 'reiner', 'scout', 'sebastian'].includes(id)) continue;
    if (rivalsRequirementIssue(state, me, def)) continue;
    const base: RivalsPlayCardAction = { type: 'rivalsPlayCard', playerId: me, cardId: id };
    const sumDesire = (list: RivalsResource[], from: RivalsView = v) => {
      const have = { ...from.have };
      const left = roomLeft(from);
      let s = 0;
      for (const r of list) {
        s += Math.max(0, desire(from, r, have, left, wants));
        have[r] += 1;
        left[r] = Math.max(0, left[r] - 1);
      }
      return s;
    };
    switch (id) {
      case 'goldsmith': {
        if (v.have.gold < 3) break;
        const after = afterPaying(v, { gold: 3 });
        const picks = pickResources(after, { count: 2, min: 2, allowed: RIVALS_RESOURCES.filter((r) => r !== 'gold') }, wants);
        const goldNeed = wants.goal?.full.gold ?? 0;
        const goldCost = 3 * resWeight(v, 'gold') + (v.have.gold - 3 < goldNeed ? 2 : 0);
        out.push({ action: { ...base, resources: picks }, value: sumDesire(picks, after) - goldCost });
        break;
      }
      case 'merchantCaravan': {
        if (v.have.gold + v.have.wood + v.have.brick + v.have.sheep + v.have.wheat + v.have.ore < 2) break;
        const give = leastWanted(v, 2, wants);
        const after = afterPaying(v, { [give[0]!]: give[0] === give[1] ? 2 : 1, ...(give[0] !== give[1] ? { [give[1]!]: 1 } : {}) });
        const take = pickResources(after, { count: 2, min: 2 }, wants);
        const lost = give.reduce((n, r, k) => {
          const h = { ...v.have };
          if (k === 1) h[give[0]!] -= 1;
          h[r] -= 1;
          const left = roomLeft(v);
          for (const q of RIVALS_RESOURCES) left[q] = Math.max(1, left[q]);
          return n + Math.max(0, desire(v, r, h, left, wants));
        }, 0);
        out.push({ action: { ...base, giveResources: give, resources: take }, value: sumDesire(take, after) - lost });
        break;
      }
      case 'relocation': {
        const r = relocationPlay(v);
        if (r) out.push({ action: { ...base, ...r.fields }, value: r.value });
        break;
      }
      case 'brigands': {
        let best: { r: RivalsResource; n: number; val: number } | null = null;
        for (const r of RIVALS_RESOURCES) {
          const n = Math.min(3, largestRegionRoom(p, r), oppRes[r]);
          if (n <= 0) continue;
          const val = sumDesire(Array<RivalsResource>(n).fill(r)) + 0.5 * n;
          if (!best || val > best.val) best = { r, n, val };
        }
        if (best) out.push({ action: { ...base, resources: [best.r], count: best.n }, value: best.val });
        break;
      }
      case 'gudrun': {
        const n = Math.min(2 * countPrincipalityCard(p, 'pirateShip'), oppRes.gold, room(p, 'gold'));
        if (n > 0) out.push({ action: { ...base, count: n }, value: n * (resWeight(v, 'gold') + 0.5) });
        break;
      }
      case 'merchant':
      case 'tradeMaster':
      case 'voyageOfPlunder': {
        const max =
          id === 'voyageOfPlunder'
            ? calculateVictoryPoints(state, v.opp, true) > calculateVictoryPoints(state, me, true)
              ? 2
              : 1
            : 2;
        const demand = pickResources(v, { count: max, min: 1, stock: oppRes }, wants);
        if (demand.length === 0) break;
        let value = sumDesire(demand) + 0.5 * demand.length;
        const action: RivalsPlayCardAction = { ...base, resources: demand };
        if (id === 'merchant') {
          const have = { ...v.have };
          for (const r of demand) have[r] += 1;
          const back = leastWanted(v, 1, wants, have)[0];
          if (!back) break;
          action.giveResources = [back];
          value -= resWeight(v, back) + 0.3;
        }
        out.push({ action, value });
        break;
      }
      case 'archer':
        out.push({ action: base, value: 2.5 });
        break;
      case 'arsonist': {
        const target = arsonistTarget(v);
        if (target) out.push({ action: { ...base, targetSlot: target.site }, value: 1 + target.value });
        break;
      }
      case 'traitor':
        if (o.hand.length > 0) out.push({ action: base, value: 2.0 });
        break;
      case 'benjamin': {
        const die = state.rivals.productionDie;
        if (die === null) break;
        const gains = [...p.topRegions, ...p.bottomRegions].filter((r) => r.die === die && r.stored < 3).map((r) => r.resource);
        const value = sumDesire(gains);
        if (gains.length >= 2 || (gains.length === 1 && value >= 2)) out.push({ action: base, value });
        break;
      }
      case 'doctor': {
        let best: { city: number; value: number } | null = null;
        p.settlements.forEach((s, i) => {
          if (!Object.values(s.slots).some((pl) => pl?.cardId === 'bathHouse')) return;
          const gains = [p.topRegions[i], p.topRegions[i + 1], p.bottomRegions[i], p.bottomRegions[i + 1]]
            .filter((r) => r && r.stored < 3)
            .map((r) => r!.resource);
          const value = sumDesire(gains);
          if (!best || value > best.value) best = { city: i, value };
        });
        const b = best as { city: number; value: number } | null;
        if (b && b.value >= 2) out.push({ action: { ...base, bathCity: b.city }, value: b.value });
        break;
      }
      case 'guido':
      case 'gustav': {
        // Choosing from the discard pile lets the player look through it.
        const pile = state.rivals.discardPile;
        let best: { i: number; val: number } | null = null;
        pile.forEach((c, i) => {
          if (c.cardId === 'guido' || c.cardId === 'gustav') return;
          const val = handValue(v, c.cardId);
          if (!best || val > best.val) best = { i, val };
        });
        const b = best as { i: number; val: number } | null;
        if (b && b.val >= 1.2) out.push({ action: { ...base, discardIndex: b.i }, value: b.val - 0.8 });
        break;
      }
      case 'mineralMining':
      case 'threeFieldSystem': {
        const r: RivalsResource = id === 'mineralMining' ? 'ore' : 'wheat';
        const n = Math.min(2, room(p, r));
        if (n > 0) out.push({ action: base, value: sumDesire(Array<RivalsResource>(n).fill(r)) - (n < 2 ? 1 : 0) });
        break;
      }
      default: {
        // The expansions' action cards: their set's AI (src/ai/rivals/sets/).
        for (const play of aiActionPlays(v, id, wants, base) ?? []) {
          if (play.action.type === 'rivalsPlayCard') out.push({ action: play.action, value: play.value });
        }
        break;
      }
    }
  }
  return out;
}

function arsonistTarget(v: RivalsView): { site: RivalsLocation; value: number } | null {
  const ov = opponentView(v);
  let best: { site: RivalsLocation; value: number } | null = null;
  for (const site of arsonistTargets(v.state, v.me)) {
    // (Their foreign building in our own principality: rid ourselves of it.)
    const value = site.in === v.me ? 1.5 : keepValue(ov, site);
    if (!best || value > best.value) best = { site, value };
  }
  return best;
}

// Relocation: swap two regions so a production booster sits beside its
// resource (the best swap by booster matches gained).
function relocationPlay(v: RivalsView): { fields: Partial<RivalsPlayCardAction>; value: number } | null {
  const p = v.p;
  const matches = (top: typeof p.topRegions, bottom: typeof p.bottomRegions) => {
    let n = 0;
    for (const x of placedCardsOf(p)) {
      if (!x.def.boostResource) continue;
      const regs = isTopSlot(x.slot) ? top : bottom;
      for (const i of [x.settlementIndex, x.settlementIndex + 1]) if (regs[i]?.resource === x.def.boostResource) n++;
    }
    return n;
  };
  const before = matches(p.topRegions, p.bottomRegions);
  const all = [
    ...p.topRegions.map((_, i) => ({ row: 'top' as const, index: i })),
    ...p.bottomRegions.map((_, i) => ({ row: 'bottom' as const, index: i })),
  ];
  let best: { a: (typeof all)[number]; b: (typeof all)[number]; gain: number } | null = null;
  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      const a = all[i]!;
      const b = all[j]!;
      const rows = { top: [...p.topRegions], bottom: [...p.bottomRegions] };
      const ra = rows[a.row][a.index]!;
      rows[a.row][a.index] = rows[b.row][b.index]!;
      rows[b.row][b.index] = ra;
      const gain = matches(rows.top, rows.bottom) - before;
      if (gain > 0 && (!best || gain > best.gain)) best = { a, b, gain };
    }
  }
  if (!best) return null;
  return { fields: { swapRegions: [best.a, best.b] }, value: 1.6 * best.gain };
}

// A card we'd build if it had room, and the placed card it could replace
// (Theme Games: removing one of your own cards is free).
function removalFor(v: RivalsView, wants: Wants): Action | null {
  if (!v.theme) return null;
  const reserve = reserveFor(v, wants.goal);
  for (const ref of v.p.hand) {
    const def = RIVALS_CARDS[ref.cardId];
    if (!def || def.kind === 'action' || def.kind === 'regionExpansion') continue;
    // (Only cards for building sites: freeing a site makes room.)
    if (def.foreign || !['settlementCity', 'city'].includes(placementOfCard(def))) continue;
    if (def.unique && placedCardsOf(v.p).some((x) => x.def.id === def.id)) continue;
    if (def.requiresBuilding && !def.requiresBuilding.some((b) => placedCardsOf(v.p).some((x) => x.def.id === b || x.placed.underneath === b))) continue;
    if (def.onCard) continue;
    if (legalLocationsForCard(v.state, v.me, def).length > 0) continue;
    const cost = def.cost;
    if (!canPay(v.p, cost)) continue;
    const big = vpGain(v.p, def) > 0;
    if (!big && !leavesReserve(v, cost, reserve)) continue;
    const newValue = placeValue(v, def, null) - costValue(v, cost);
    // Candidate sites: a city site for a city expansion, any site otherwise.
    let worst: { site: RivalsSiteRef; keep: number } | null = null;
    for (const x of placedCardsOf(v.p)) {
      if (x.placed.underneath) continue;
      if (def.kind === 'cityBuilding' && !v.p.settlements[x.settlementIndex]!.isCity) continue;
      if ((x.def.vp ?? 0) > 0) continue;
      const site = { settlementIndex: x.settlementIndex, slot: x.slot };
      const keep = keepValue(v, site);
      if (!worst || keep < worst.keep) worst = { site, keep };
    }
    if (worst && newValue - worst.keep > 1.5) {
      return { type: 'rivalsRemoveCard', playerId: v.me, settlementIndex: worst.site.settlementIndex, slot: worst.site.slot };
    }
  }
  return null;
}

// One trade that turns resources we can spare into what the goal lacks
// when a region is full (its production would be wasted) or the Brigand
// Attack threatens our gold and wool.
function surplusTrade(v: RivalsView, wants: Wants): Action | null {
  const goal = wants.goal;
  const spare = emptyRes();
  for (const r of RIVALS_RESOURCES) {
    const keep = goal ? Math.min(v.have[r], goal.full[r] ?? 0) : 0;
    spare[r] = Math.max(0, v.have[r] - keep);
  }
  const regions = [...v.p.topRegions, ...v.p.bottomRegions];
  const full = new Set(regions.filter((r) => r.stored >= 3).map((r) => r.resource));
  const loss = brigandLoss(v.p);
  const threatened = (r: RivalsResource) => loss > 0 && (r === 'gold' || r === 'sheep');
  const giveable = emptyRes();
  for (const r of RIVALS_RESOURCES) giveable[r] = full.has(r) || threatened(r) ? spare[r] : 0;
  const left = roomLeft(v);
  let best: { action: Action; gain: number } | null = null;
  for (const recv of RIVALS_RESOURCES) {
    const d = desire(v, recv, v.have, left, wants);
    if (d < 1.0) continue;
    const t = bestTradeFor(v, recv, giveable);
    if (!t) continue;
    // A full region frees room for production; the Brigand Attack would take
    // about a third of the gold and wool on the table.
    const saved = threatened(t.give) ? Math.min(t.n, loss) * 0.33 * resWeight(v, t.give) + 0.3 : 0;
    const gain = d + saved + (full.has(t.give) ? 0.4 : 0) - t.loss;
    if (gain > 0.2 && (!best || gain > best.gain)) best = { action: { type: 'rivalsTrade', playerId: v.me, ...t.step }, gain };
  }
  return best?.action ?? null;
}

export function mainAction(v: RivalsView): Action {
  const { state, me, p } = v;
  const endTurn: Action = { type: 'endTurn', playerId: me };
  const try1 = (a: Action | null | undefined) => (a && isLegal(state, a) ? a : null);

  // 1) Settlement (+1 VP, 2 new regions) and city (+1 VP, 2 more sites).
  if (settlementPossible(v) && hasOpenRoad(v) && canPay(p, RIVALS_CENTER_COSTS.settlement)) {
    const a = firstLegal(state, [settlement(v), { ...settlement(v), scoutPicks: undefined }]);
    if (a) return a;
  }
  if (state.rivals.citiesLeft > 0 && canPay(p, RIVALS_CENTER_COSTS.city)) {
    const a = try1(city(v));
    if (a) return a;
  }

  const options = cardOptions(v).filter((o) => canPay(p, o.cost));
  const net = (o: (typeof options)[number]) => o.value - costValue(v, o.cost);

  // 2) Expansions that add victory points now (their own, a Harbor's, or
  //    an advantage token).
  const vpCards = options
    .filter((o) => {
      const def = RIVALS_CARDS[o.cardId]!;
      return (
        vpGain(p, def) > 0 ||
        tokenDelta(v, 'strength', def.strength ?? 0) >= VP ||
        tokenDelta(v, 'commerce', commerceGain(p, def)) >= VP
      );
    })
    .sort((a, b) => net(b) - net(a));
  for (const o of vpCards) {
    const a = try1(playExpansion(v, o.cardId, o.fromFaceUp, o.site));
    if (a) return a;
  }

  const wants = wantsOf(v);
  const goal = wants.goal;

  // 3) The road toward the next settlement.
  if (goal?.kind === 'road' && canPay(p, RIVALS_CENTER_COSTS.road)) {
    const a = try1(road(v));
    if (a) return a;
  }

  // 4) Free cards and action cards that pay now.
  const cache = goldCacheAction(v);
  if (cache) {
    const a = try1(cache);
    if (a) return a;
  }
  const plays = actionCardPlays(v, wants)
    .filter((x) => x.value >= 1.0)
    .sort((a, b) => b.value - a.value);
  for (const x of plays) {
    const a = try1(x.action);
    if (a) return a;
  }
  // The expansions' other moves (card abilities, the sets' own moves).
  for (const x of aiMainMoves(v, wants).filter((m) => m.value >= 1.0).sort((a, b) => b.value - a.value)) {
    const a = try1(x.action);
    if (a) return a;
  }

  // 5) The goal itself, or the trades that complete it this turn.
  if (goal) {
    const a = buildGoal(v, goal);
    if (a) return a;
    const plan = planTrades(v, goal.build);
    if (plan && plan.length > 0) {
      const t = try1({ type: 'rivalsTrade', playerId: me, ...plan[0]! });
      if (t) return t;
    }
  }

  // 6) Other expansions worth their cost that leave the goal's resources.
  const reserve = reserveFor(v, goal);
  const others = options
    .filter((o) => net(o) >= 2.0 || (net(o) >= 0.3 && leavesReserve(v, o.cost, reserve)))
    .sort((a, b) => net(b) - net(a));
  for (const o of others) {
    const a = try1(playExpansion(v, o.cardId, o.fromFaceUp, o.site));
    if (a) return a;
  }

  // 7) A road when the goal is something else and it doesn't eat into it.
  if (
    goal?.kind !== 'road' &&
    settlementPossible(v) &&
    !hasOpenRoad(v) &&
    state.rivals.roadsLeft > 0 &&
    canPay(p, RIVALS_CENTER_COSTS.road) &&
    leavesReserve(v, RIVALS_CENTER_COSTS.road, reserve)
  ) {
    const a = try1(road(v));
    if (a) return a;
  }

  // 8) Trades that use full regions or save gold / wool from the brigands.
  const st = surplusTrade(v, wants);
  if (st) {
    const a = try1(st);
    if (a) return a;
  }

  // 9) Make room for a much better card (Theme Games).
  const rm = removalFor(v, wants);
  if (rm) {
    const a = try1(rm);
    if (a) return a;
  }

  return endTurn;
}

function buildGoal(v: RivalsView, goal: Goal): Action | null {
  if (!canPay(v.p, goal.build)) return null;
  const a =
    goal.kind === 'settlement'
      ? settlement(v)
      : goal.kind === 'road'
        ? road(v)
        : goal.kind === 'city'
          ? city(v)
          : goal.cardId && goal.site
            ? playExpansion(v, goal.cardId, !!goal.fromFaceUp, goal.site)
            : null;
  return a && isLegal(v.state, a) ? a : null;
}

// ---------------------------------------------------------------------------
// End of the turn: replenish, exchange, pass
// ---------------------------------------------------------------------------

// The draw stack to take from blind: the back whose unseen cards are worth
// most to us, then the fullest stack of that back.
export function bestDrawStack(v: RivalsView, exclude?: string): string | null {
  const pool = unseenPool(v);
  let best: { id: string; score: number } | null = null;
  for (const st of v.state.rivals.drawStacks) {
    if (st.cards.length === 0 || st.id === exclude) continue;
    const score = meanValue(poolValues(v, st.set, pool)) + st.cards.length * 0.001;
    if (!best || score > best.score) best = { id: st.id, score };
  }
  return best?.id ?? null;
}

function stackFor(v: RivalsView, set: RivalsThemeSet, avoid?: string): string {
  const stacks = v.state.rivals.drawStacks.filter((st) => st.set === set);
  const pick = stacks.find((st) => st.id !== avoid) ?? stacks[0] ?? v.state.rivals.drawStacks[0]!;
  return pick.id;
}

function worstHandIndex(v: RivalsView): number {
  let worst = 0;
  let worstVal = Infinity;
  v.p.hand.forEach((c, i) => {
    const val = handValue(v, c.cardId);
    if (val < worstVal) {
      worstVal = val;
      worst = i;
    }
  });
  return worst;
}

// Spare resources to pay for choosing a card (the ones we'd miss least).
function payFor(v: RivalsView, n: number, wants: Wants): RivalsResource[] | null {
  if (n === 0) return [];
  const total = RIVALS_RESOURCES.reduce((s, r) => s + v.have[r], 0);
  if (total < n) return null;
  return leastWanted(v, n, wants);
}

function exchangeAction(v: RivalsView): Action | null {
  const { state, me, p } = v;
  if (state.rivals.exchangedThisTurn || p.hand.length === 0 || p.hand.length !== handLimit(p)) return null;
  const putIdx = worstHandIndex(v);
  const putRef = p.hand[putIdx]!;
  const putVal = handValue(v, putRef.cardId);
  const pool = unseenPool(v);
  // Blind: the top card of the best stack.
  const blindStack = bestDrawStack(v);
  if (!blindStack) return null;
  const blindSet = state.rivals.drawStacks.find((st) => st.id === blindStack)!.set;
  const blindVal = meanValue(poolValues(v, blindSet, pool));
  // Pay to choose: we only see the stack after paying, so whether to pay
  // rests on what we expect it to hold.
  const wants = wantsOf(v);
  const cost = exchangePickCost(p);
  const pay = payFor(v, cost, wants);
  let pickPlan: { stackId: string; gain: number } | null = null;
  if (pay) {
    const payLoss = pay.reduce((n, r) => n + price(v, r), 0);
    for (const st of state.rivals.drawStacks) {
      if (st.cards.length === 0) continue;
      const best = expectedBestOf(poolValues(v, st.set, pool), st.cards.length);
      const gain = best - putVal - payLoss;
      if (!pickPlan || gain > pickPlan.gain) pickPlan = { stackId: st.id, gain };
    }
  }
  const blindGain = blindVal - putVal;
  if (pickPlan && pay && pickPlan.gain >= 1.5 && pickPlan.gain > blindGain + 0.5) {
    const take = state.rivals.drawStacks.find((st) => st.id === pickPlan!.stackId)!;
    const putStackId = stackFor(v, putRef.set, take.id);
    // Paid: now look through the stack and take the best card.
    const ranked = take.cards.map((c, i) => ({ i, val: handValue(v, c) })).sort((a, b) => b.val - a.val || a.i - b.i);
    const a: Action = {
      type: 'rivalsExchange',
      playerId: me,
      putHandIndex: putIdx,
      putStackId,
      takeStackId: take.id,
      pickIndex: ranked[0]!.i,
      payResources: pay,
    };
    if (isLegal(state, a)) return a;
  }
  if (blindGain >= 0.8) {
    const a: Action = {
      type: 'rivalsExchange',
      playerId: me,
      putHandIndex: putIdx,
      putStackId: stackFor(v, putRef.set, blindStack),
      takeStackId: blindStack,
    };
    if (isLegal(state, a)) return a;
  }
  return null;
}

export function endOfTurnAction(v: RivalsView): Action {
  const { state, me, p } = v;
  const limit = handLimit(p);
  if (p.hand.length > limit) {
    const i = worstHandIndex(v);
    const a: Action = { type: 'rivalsReplenish', playerId: me, stackId: stackFor(v, p.hand[i]!.set), discardHandIndex: i };
    if (isLegal(state, a)) return a;
    // Any card under any matching stack.
    for (let k = 0; k < p.hand.length; k++) {
      for (const st of state.rivals.drawStacks) {
        const b: Action = { type: 'rivalsReplenish', playerId: me, stackId: st.id, discardHandIndex: k };
        if (isLegal(state, b)) return b;
      }
    }
  }
  if (rivalsMustReplenish(state, me)) {
    const stackId = bestDrawStack(v);
    const a: Action | null = stackId ? { type: 'rivalsReplenish', playerId: me, stackId } : null;
    if (a && isLegal(state, a)) return a;
    for (const st of state.rivals.drawStacks) {
      const b: Action = { type: 'rivalsReplenish', playerId: me, stackId: st.id };
      if (isLegal(state, b)) return b;
    }
  }
  // (Then the sets' own end-of-turn moves: Odin's Fountain's second exchange.)
  return exchangeAction(v) ?? aiEndOfTurnMove(v) ?? { type: 'endTurn', playerId: me };
}
