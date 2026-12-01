import type { RivalsChooseAction, RivalsLocation, RivalsPlayCardAction, RivalsResource } from '@/game/types';
import { RIVALS_RESOURCES } from '@/game/types';
import { RIVALS_CARDS } from '@/game/modules/rivals/catalogue';
import { rivalsCardCost, rivalsRequirementIssue } from '@/game/modules/rivals';
import { unitsOf } from '@/game/modules/rivals/core';
import {
  cardAtLocation,
  hasPrincipalityCard,
  isRivalsBuilding,
  isSiteLocation,
  largestRegionRoom,
  legalLocationsForCard,
  legalLocationsIn,
  ownCards,
  principalityCards,
  regionsBesideLocation,
  type RivalsGame,
} from '@/game/modules/rivals/state';
import {
  actionOrUnit,
  brotherhoodTax,
  fountainExchangeIssue,
  heroLocations,
  intrigueExt,
  revealedTop,
} from '@/game/modules/rivals/sets/eraOfIntrigue/rules';
import { levelOf, stacksFor, type PickFromStackData, type ChooseStackData } from '@/game/modules/rivals/sets/eraOfIntrigue/darkness';
import { abilityRules } from '@/game/modules/rivals/sets/rulesRegistry';
import type { RivalsView } from '../view';
import { missingFor, room } from '../view';
import { desire, leastWanted, roomLeft, wantsOf, type Wants } from '../plan';
import { VP, costValue, handValue, keepValue, meanValue, opponentView, placeValue, poolValues, price, resWeight, siteValue, tokenDelta, unseenPool } from '../value';
import type { RivalsAiPlay, RivalsSetAi } from './types';

// The heuristic AI for The Era of Intrigue (and the Age of Darkness
// decisions every one of its sets uses: drawing from stacks of your choice,
// choosing a stack and picking from it). Reads only what the player sees:
// the stacks it picks from only once the rules let it look (`mayLook`).

// ---------------------------------------------------------------------------
// Helpers shared with the other Age of Darkness AIs
// ---------------------------------------------------------------------------

export function choose(v: RivalsView, fields: Omit<RivalsChooseAction, 'type' | 'playerId'>): RivalsChooseAction {
  return { type: 'rivalsChoose', playerId: v.me, ...fields };
}

// How much a list of resources (taken one after another) is worth to us.
export function sumDesire(v: RivalsView, list: readonly RivalsResource[], wants: Wants = wantsOf(v)): number {
  const have = { ...v.have };
  const left = roomLeft(v);
  let s = 0;
  for (const r of list) {
    s += Math.max(0, desire(v, r, have, left, wants));
    have[r] += 1;
    left[r] = Math.max(0, left[r] - 1);
  }
  return s;
}

// The draw stack to draw blind from (by back and size only); `exclude` = not these.
export function blindStack(v: RivalsView, exclude: readonly string[] = []): string | null {
  // (The shared choice, skipping excluded stacks.)
  let best: { id: string; score: number } | null = null;
  for (const st of v.state.rivals.drawStacks) {
    if (st.cards.length === 0 || exclude.includes(st.id)) continue;
    // (By back and size only: a face-up top card is only weighed when the
    // rules make it the point — Good Neighbors' draw.)
    const score = stackBackValue(v, st.set) + st.cards.length * 0.001;
    if (!best || score > best.score) best = { id: st.id, score };
  }
  return best?.id ?? null;
}

// The value of a blind draw from a back: the mean of the cards we haven't seen.
const backCache = new WeakMap<object, Map<string, number>>();
function stackBackValue(v: RivalsView, set: string): number {
  let m = backCache.get(v.state);
  if (!m) backCache.set(v.state, (m = new Map()));
  const key = `${v.me}:${set}`;
  if (m.has(key)) return m.get(key)!;
  const val = blindValue(v, set);
  m.set(key, val);
  return val;
}

function blindValue(v: RivalsView, set: string): number {
  return meanValue(poolValues(v, set as never, unseenPool(v)));
}

// The best legal place for a card in our own principality (a taken-over hero).
export function bestOwnSite(v: RivalsView, cardId: string): RivalsLocation | null {
  const def = RIVALS_CARDS[cardId];
  if (!def) return null;
  let best: { loc: RivalsLocation; val: number } | null = null;
  for (const loc of legalLocationsIn(v.p, v.p, def)) {
    const val = siteValue(v, def, loc);
    if (!best || val > best.val) best = { loc, val };
  }
  return best?.loc ?? null;
}

// The locations among `options` (ours) ranked from the least to the most valuable to keep.
export function cheapestFirst(v: RivalsView, options: readonly RivalsLocation[]): RivalsLocation[] {
  return [...options].sort((a, b) => keepValue(v, a) - keepValue(v, b));
}

// An ability move of one of our placed cards, if the engine would allow it.
export function abilityMove(v: RivalsView, location: RivalsLocation, fields: Record<string, unknown>, value: number): RivalsAiPlay | null {
  const placed = cardAtLocation(v.state.rivals.principalities[location.in ?? v.me]!, location);
  if (!placed) return null;
  const ab = abilityRules(placed.cardId);
  if (!ab) return null;
  const ability = fields.ability as string | undefined;
  const issue = ab.usable?.({
    state: v.state,
    playerId: v.me,
    opponentId: v.opp,
    hostId: location.in ?? v.me,
    location,
    placed,
    def: RIVALS_CARDS[placed.cardId]!,
    ...(ability ? { ability } : {}),
  });
  if (issue) return null;
  return { action: { type: 'rivalsUseCard', playerId: v.me, location, ...fields }, value };
}

// Our own placed cards with this id (and where they are).
export function ownOf(v: RivalsView, cardId: string) {
  return ownCards(v.p).filter((x) => x.def.id === cardId);
}

const has = (v: RivalsView, id: string) => hasPrincipalityCard(v.p, id);
const inHand = (v: RivalsView, id: string) => v.p.hand.some((c) => c.cardId === id);

// ---------------------------------------------------------------------------
// The generic Age of Darkness decisions
// ---------------------------------------------------------------------------

function drawAnswer(v: RivalsView, count: number): RivalsChooseAction {
  const sizes = new Map(v.state.rivals.drawStacks.map((st) => [st.id, st.cards.length]));
  const ids: string[] = [];
  for (let k = 0; k < count; k++) {
    const empty = [...sizes].filter(([, n]) => n <= 0).map(([id]) => id);
    const id = blindStack(v, empty);
    if (!id) break;
    ids.push(id);
    sizes.set(id, sizes.get(id)! - 1);
  }
  return choose(v, { stackIds: ids });
}

function pickAnswer(v: RivalsView, data: PickFromStackData): RivalsChooseAction {
  // The rules let us look through the chosen stack now.
  const st = v.state.rivals.drawStacks.find((x) => x.id === data.stackId)!;
  const max = Math.min(data.max, st.cards.length);
  const min = Math.min(data.min, max);
  const ranked = st.cards.map((c, i) => ({ i, val: handValue(v, c) })).sort((a, b) => b.val - a.val || a.i - b.i);
  const picks = ranked.filter((x, k) => k < max && (k < min || x.val >= 0.3)).map((x) => x.i);
  return choose(v, { cardIndices: picks.sort((a, b) => a - b) });
}

// ---------------------------------------------------------------------------
// Era of Intrigue plays
// ---------------------------------------------------------------------------

// Michael the Master Builder: the best building we could build now only
// with gold standing in for up to 3 missing resources.
function michaelPlan(v: RivalsView): { resources: RivalsResource[]; value: number } | null {
  let best: { resources: RivalsResource[]; value: number } | null = null;
  const sources = [...v.p.hand.map((c) => c.cardId), ...v.state.rivals.faceUpStack];
  for (const id of new Set(sources)) {
    const def = RIVALS_CARDS[id];
    if (!def || !isRivalsBuilding(def) || def.kind === 'action') continue;
    if (rivalsRequirementIssue(v.state, v.me, def)) continue;
    if (legalLocationsForCard(v.state, v.me, def).length === 0) continue;
    const cost = rivalsCardCost(v.state, v.me, def);
    const miss = missingFor(v.have, cost);
    const short = RIVALS_RESOURCES.filter((r) => r !== 'gold' && miss[r] > 0).flatMap((r) => Array<RivalsResource>(miss[r]).fill(r));
    if (short.length === 0 || short.length > 3 || miss.gold > 0) continue;
    if (v.have.gold < (cost.gold ?? 0) + short.length) continue;
    const paid = { ...cost, gold: (cost.gold ?? 0) + short.length };
    for (const r of short) paid[r] = (paid[r] ?? 0) - 1;
    const val = placeValue(v, def, null) - costValue(v, paid);
    if (val >= 1.5 && (!best || val > best.value)) best = { resources: short, value: val };
  }
  return best;
}

function intrigueActionPlays(v: RivalsView, id: string, _wants: Wants, base: RivalsPlayCardAction): RivalsAiPlay[] {
  switch (id) {
    case 'bishop': {
      const n = 1 + Math.max(0, largestRegionRoom(v.p, 'gold') - 1);
      return [{ action: base, value: Math.min(4, n) * resWeight(v, 'gold') * 0.8 + 0.3 - taxCost(v, id) }];
    }
    case 'michael': {
      const plan = michaelPlan(v);
      return plan ? [{ action: { ...base, resources: plan.resources }, value: plan.value }] : [];
    }
    case 'missionary': {
      const ov = opponentView(v);
      const heroes = heroLocations(v.state, v.opp);
      const lose = Math.min(...heroes.map((h) => keepValue(ov, h)));
      return [{ action: base, value: 1.2 + Math.min(4, lose) - taxCost(v, id) }];
    }
    case 'odinsPriest':
      // Blind: about half of a hand is action cards and units.
      return [{ action: base, value: 0.6 * v.o.hand.length - taxCost(v, id) }];
    case 'priestessOfTheNorns':
      return [{ action: base, value: 2.2 }];
    default:
      return [];
  }
}

function taxCost(v: RivalsView, cardId: string): number {
  return brotherhoodTax(v.state, v.me, cardId) * price(v, 'gold');
}

// Ability moves of our Era of Intrigue cards.
function intrigueMainMoves(v: RivalsView, wants: Wants): RivalsAiPlay[] {
  const out: RivalsAiPlay[] = [];
  const left = roomLeft(v);
  // Michael's gold is waiting: build the building it was meant for.
  const m = intrigueExt(v.state).michael;
  if (m && m.playerId === v.me) {
    for (const c of new Set([...v.p.hand.map((h) => h.cardId), ...v.state.rivals.faceUpStack])) {
      const def = RIVALS_CARDS[c];
      if (!def || !isRivalsBuilding(def) || !m.resources.some((r) => (def.cost[r] ?? 0) > 0)) continue;
      const loc = legalLocationsForCard(v.state, v.me, def)[0];
      if (!loc) continue;
      const fromFaceUp = !v.p.hand.some((h) => h.cardId === c);
      out.push({
        action: {
          type: 'rivalsPlayCard',
          playerId: v.me,
          cardId: c,
          ...(isSiteLocation(loc) ? { settlementIndex: loc.settlementIndex, slot: loc.slot } : { location: loc }),
          ...(fromFaceUp ? { fromFaceUp: true } : {}),
        },
        value: 50,
      });
    }
  }
  for (const x of ownCards(v.p)) {
    switch (x.def.id) {
      case 'abbeyBrewery': {
        const cur = levelOf(x.placed, x.def);
        const options = [
          { level: 2, commerce: 2, strength: 0 },
          { level: 3, commerce: 1, strength: 1 },
          { level: 4, commerce: 0, strength: 2 },
        ];
        const now = options.find((o) => o.level === cur) ?? { commerce: 0, strength: 0 };
        let best: { level: number; gain: number } | null = null;
        for (const o of options) {
          if (o.level === cur) continue;
          const gain =
            tokenDelta(v, 'commerce', o.commerce - now.commerce) + tokenDelta(v, 'strength', o.strength - now.strength) + 0.3 * (o.commerce + o.strength - now.commerce - now.strength);
          if (!best || gain > best.gain) best = { level: o.level, gain };
        }
        if (best) {
          const move = abilityMove(v, x.loc, { option: best.level }, best.gain - 2 * price(v, 'wheat') + (cur === 1 ? 1.2 : 0));
          if (move) out.push(move);
        }
        break;
      }
      case 'reinerTheMiller': {
        let bestR: RivalsResource | null = null;
        let bestD = -Infinity;
        for (const r of RIVALS_RESOURCES) {
          if (r === 'wheat') continue;
          const d = desire(v, r, v.have, left, wants);
          if (d > bestD) {
            bestD = d;
            bestR = r;
          }
        }
        if (!bestR) break;
        const reg = regionsBesideLocation(v.p, x.loc)[0];
        const full = reg ? ((reg.row === 'top' ? v.p.topRegions : v.p.bottomRegions)[reg.index]?.stored ?? 0) >= 3 : false;
        const one = abilityMove(v, x.loc, { ability: 'trade1', resources: [bestR] }, bestD - price(v, 'wheat'));
        if (one) out.push(one);
        const two = abilityMove(v, x.loc, { ability: 'trade2', resources: [bestR] }, bestD - 2 * price(v, 'wheat') + (full ? 0.5 : 0));
        if (two) out.push(two);
        break;
      }
      case 'judith': {
        const pay = leastWanted(v, 1, wants).find((r) => r !== 'gold') ?? RIVALS_RESOURCES.find((r) => r !== 'gold' && v.have[r] > 0);
        if (!pay) break;
        const gold = Math.min(2, room(v.p, 'gold'));
        const move = abilityMove(v, x.loc, { giveResources: [pay] }, gold * (resWeight(v, 'gold') + 0.2) - price(v, pay));
        if (move) out.push(move);
        break;
      }
      case 'godfrey': {
        if (v.o.hand.length < 2 || v.have.gold < 2) break;
        const move = abilityMove(v, x.loc, {}, 0.5 + 0.35 * v.o.hand.length);
        if (move) out.push(move);
        break;
      }
      default:
        break;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// The registry entry
// ---------------------------------------------------------------------------

export const ERA_OF_INTRIGUE_AI: RivalsSetAi = {
  set: 'eraOfIntrigue',
  cardValue: {
    redLightTavern: () => 0.6,
    abbeyBrewery: (v) => 1.8 + (v.p.topRegions.concat(v.p.bottomRegions).some((r) => r.resource === 'wheat' && r.stored >= 2) ? 0.6 : 0),
    reinerTheMiller: () => 1.0,
    greatThingstead: () => 0.6,
    odinsFountain: () => 1.0,
    pilgrimageSite: () => 0.8,
    godfrey: () => 0.8,
    masterOfTheBrotherhood: () => 0.8,
    bishopsSee: (v) => (unitsOf(v.o).length > 0 ? 1.5 : 0.3),
    church: (v) => 2.0 + (inHand(v, 'bishop') || inHand(v, 'missionary') ? 0.8 : 0) + (inHand(v, 'judith') ? 1.0 : 0),
    odinsTemple: (v) => 1.2 + (inHand(v, 'odinsPriest') || inHand(v, 'priestessOfTheNorns') ? 0.8 : 0) + (inHand(v, 'bran') ? 1.0 : 0),
    sacrificialSite: () => 0.6,
    // Bran / Judith cover the Temple's / Church's own VP.
    bran: () => 2.0 - VP,
    judith: () => 1.5 - VP,
  },
  locationValue: {
    // The units the tavern would cut back to 1 strength (in the opponent's principality).
    redLightTavern: (v, _def, loc) => {
      if (isSiteLocation(loc) || loc.at !== 'road') return 0;
      let cut = 0;
      for (const x of principalityCards(v.o)) {
        if (x.foreign || !isSiteLocation(x.loc)) continue;
        if (x.loc.settlementIndex !== loc.index - 1 && x.loc.settlementIndex !== loc.index) continue;
        cut += Math.max(0, (x.def.strength ?? 0) - 1);
      }
      return cut === 0 ? -3 : Math.max(0, tokenDelta(v, 'strength', 0, -cut)) + 0.6 * cut;
    },
  },
  actionValue: {
    bishop: (v) => (has(v, 'church') || has(v, 'bishopsSee') ? 1.6 : 0.5),
    michael: () => 1.0,
    missionary: (v) => (has(v, 'church') || has(v, 'bishopsSee') ? 1.6 : 0.5),
    odinsPriest: (v) => (has(v, 'odinsTemple') ? 1.3 : 0.4),
    priestessOfTheNorns: (v) => (has(v, 'odinsTemple') || has(v, 'odinsFountain') ? 1.8 : 0.5),
  },
  actionPlays: {
    bishop: (v, w, b) => intrigueActionPlays(v, 'bishop', w, b),
    michael: (v, w, b) => intrigueActionPlays(v, 'michael', w, b),
    missionary: (v, w, b) => intrigueActionPlays(v, 'missionary', w, b),
    odinsPriest: (v, w, b) => intrigueActionPlays(v, 'odinsPriest', w, b),
    priestessOfTheNorns: (v, w, b) => intrigueActionPlays(v, 'priestessOfTheNorns', w, b),
  },
  decisions: {
    'eraOfIntrigue.draw': (v, head) => [drawAnswer(v, Math.min((head as { data: { count: number } }).data.count, totalCards(v.state)))],
    'eraOfIntrigue.chooseStack': (v, head) => {
      const data = (head as { data: ChooseStackData }).data;
      const id = blindStack(v, data.exclude ?? []);
      return id ? [choose(v, { stackId: id })] : [];
    },
    'eraOfIntrigue.pickFromStack': (v, head) => [pickAnswer(v, (head as { data: PickFromStackData }).data)],
    // Give up the hero we'd miss least.
    'eraOfIntrigue.missionaryPick': (v) => cheapestFirst(v, heroLocations(v.state, v.me)).map((site) => choose(v, { site })),
    'eraOfIntrigue.missionaryPlace': (v, head) => {
      const card = (head as { data: { cardId: string } }).data;
      const site = bestOwnSite(v, card.cardId);
      return site ? [choose(v, { site }), choose(v, {})] : [choose(v, {})];
    },
    'eraOfIntrigue.underStacks': (v, head) => {
      const indices = (head as { data: { indices: number[] } }).data.indices;
      return [choose(v, { stackIds: indices.map((i) => stacksFor(v.state, v.p.hand[i]!.set)[0]!) })];
    },
    // Godfrey lets us look at the opponent's hand: take its best unit or action card.
    'eraOfIntrigue.godfrey': (v) => {
      const ranked = v.o.hand
        .map((c, i) => ({ i, ok: actionOrUnit(c.cardId), val: handValue(v, c.cardId) }))
        .filter((x) => x.ok)
        .sort((a, b) => b.val - a.val || a.i - b.i);
      const top = ranked[0];
      return top && top.val >= 0.9 ? [choose(v, { handIndices: [top.i] }), choose(v, { handIndices: [] })] : [choose(v, { handIndices: [] })];
    },
    // Name their 3 most valuable units (they lose the least of those).
    'eraOfIntrigue.bishopsSee': (v) => {
      const ov = opponentView(v);
      const units = unitsOf(v.o).sort((a, b) => keepValue(ov, b) - keepValue(ov, a));
      return [choose(v, { sites: units.slice(0, 3) }), choose(v, { use: false })];
    },
    // Good Neighbors: the face-up top cards are public — draw the best one.
    'eraOfIntrigue.fountainDraw': (v) => {
      let best: { id: string; val: number } | null = null;
      for (const st of v.state.rivals.drawStacks) {
        if (st.cards.length === 0) continue;
        const top = revealedTop(v.state, st.id);
        const val = top ? handValue(v, top) : 0.5;
        if (!best || val > best.val) best = { id: st.id, val };
      }
      return best && best.val >= 0.3 ? [choose(v, { stackId: best.id }), choose(v, {})] : [choose(v, {})];
    },
    // Keep our best cards.
    'eraOfIntrigue.religiousDispute': (v, head) => {
      const keep = (head as { data: { keep: number } }).data.keep;
      const ranked = v.p.hand.map((c, i) => ({ i, val: handValue(v, c.cardId) })).sort((a, b) => b.val - a.val || a.i - b.i);
      const kept = ranked.slice(0, keep).map((x) => x.i);
      const rest = v.p.hand.map((_, i) => i).filter((i) => !kept.includes(i));
      return [choose(v, { handIndices: kept, stackIds: rest.map((i) => stacksFor(v.state, v.p.hand[i]!.set)[0]!) })];
    },
  },
  mainMoves: (v, wants) => intrigueMainMoves(v, wants),
  // Odin's Fountain: a second blind exchange when the worst hand card is poor.
  endOfTurn: (v) => {
    if (fountainExchangeIssue(v.state, v.me)) return null;
    const ranked = v.p.hand.map((c, i) => ({ i, val: handValue(v, c.cardId) })).sort((a, b) => a.val - b.val || a.i - b.i);
    const worst = ranked[0];
    const take = blindStack(v);
    if (!worst || !take) return null;
    const takeSet = v.state.rivals.drawStacks.find((st) => st.id === take)!.set;
    if (blindValue(v, takeSet) - worst.val < 0.8) return null;
    const card = v.p.hand[worst.i]!;
    const putStacks = stacksFor(v.state, card.set);
    const putStackId = putStacks.find((id) => id !== take) ?? putStacks[0]!;
    return { type: 'rivalsSetAction', playerId: v.me, set: 'eraOfIntrigue', action: 'exchange2', params: { putHandIndex: worst.i, putStackId, takeStackId: take } };
  },
  mayLook: (state, actor) => {
    const head = state.rivals.pending[0];
    const tops = state.rivals.drawStacks.filter((st) => revealedTop(state, st.id)).map((st) => st.id);
    const out: { oppHand?: boolean; stacks?: string[]; tops?: string[] } = tops.length > 0 ? { tops } : {};
    if (head?.kind === 'set' && head.playerId === actor) {
      if (head.handler === 'eraOfIntrigue.pickFromStack') out.stacks = [(head.data as PickFromStackData).stackId];
      if (head.handler === 'eraOfIntrigue.godfrey') out.oppHand = true;
    }
    return out;
  },
};

function totalCards(state: RivalsGame): number {
  return state.rivals.drawStacks.reduce((n, st) => n + st.cards.length, 0);
}
