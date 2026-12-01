import type { Action, RivalsChooseAction, RivalsPending, RivalsSetAction } from '@/game/types';
import type { RivalsPointKind } from '@/game/modules/rivals/catalogue';
import { RIVALS_RESOURCES } from '@/game/types';
import {
  advantageIssue,
  ambassadorOptions,
  astronomerIssue,
  availableShip,
  bardsPickable,
  broadsideTargets,
  buildShipIssue,
  canPayPirate,
  canPlayLars,
  cannonPoints,
  discoverCells,
  discoveriesLeft,
  explorersFor,
  inRange,
  landingStageUsable,
  missionCells,
  missionCost,
  missionIssue,
  opponentLevel,
  pirateDemand,
  pirateWinChance,
  returnableShips,
  rotateIssue,
  sailPoints,
  type MissionOptions,
} from '@/game/modules/rivals/sets/eraOfExplorers/logic';
import {
  SEA_CARD_META,
  SEA_SET,
  SHIP_COST,
  cellDistance,
  turnOf,
  type ExplorersPlayer,
} from '@/game/modules/rivals/sets/eraOfExplorers/sea';
import { usedThisTurn } from '@/game/modules/rivals/core';
import { handLimit, skillPoints, storageRoom, type RivalsGame } from '@/game/modules/rivals/state';
import { applyAction } from '@/game/engine';
import { viewOf, type RivalsView } from '../view';
import { desire, leastWanted, leavesReserve, pickResources, reserveFor, roomLeft, wantsOf, type Wants } from '../plan';
import { VP, costValue, handValue, price, tokenDelta } from '../value';
import { bestDrawStack } from '../turn';
import type { RivalsAiPlay, RivalsSetAi } from './types';

// The Era of Explorers' heuristic: explorer ships (build, discover, go on
// missions, fight pirates), the cards and the set's decisions. Values are
// in resource cards (1 VP = VP).
//
// It never reads a face-down sea card: what it knows of a cell is its card
// when face up, or when its owner looked at it (Cartographer, `peeked`);
// otherwise it reasons from the sea set's public make-up minus what it has
// seen. eraOfExplorers.sim.test.ts scrambles every face-down card (and the
// stacks, the opponent's hand, the event deck, the RNG) and requires the
// same decision.

const SET = 'eraOfExplorers' as const;
const SHIP_LOSS = 2.4; // a lost ship: rebuilding it and a turn without it

function xOf(v: RivalsView): ExplorersPlayer | undefined {
  return explorersFor(v.state, v.me);
}

// The card the AI knows at a cell of its own sea area (null = face down, unseen).
function knownCard(x: ExplorersPlayer, cell: number): string | null {
  const c = x.sea[cell]!;
  if (c.faceUp || x.peeked?.includes(cell)) return c.cardId;
  return null;
}

// The face-down cards it hasn't seen: the set's make-up (the Duel's 6 or
// the full 9) minus every card it knows.
function unseenSea(x: ExplorersPlayer): string[] {
  const pool = SEA_SET.filter((c) => x.cols === 3 || !c.halfMoon).map((c) => c.cardId);
  for (let i = 0; i < x.sea.length; i++) {
    const k = knownCard(x, i);
    if (k === null) continue;
    const at = pool.indexOf(k);
    if (at >= 0) pool.splice(at, 1);
  }
  return pool;
}

function act(v: RivalsView, action: string, params: Record<string, unknown> = {}): RivalsSetAction {
  return { type: 'rivalsSetAction', playerId: v.me, set: SET, action, params };
}

function choose(v: RivalsView, fields: Omit<RivalsChooseAction, 'type' | 'playerId'>): RivalsChooseAction {
  return { type: 'rivalsChoose', playerId: v.me, ...fields };
}

// ---------------------------------------------------------------------------
// What points and levels are worth
// ---------------------------------------------------------------------------

function skillState(mine: number, theirs: number): number {
  return mine > theirs ? 1.5 : mine === theirs ? 0.6 : 0;
}

// The change in value of `d` more points of each kind.
function pointsValue(v: RivalsView, d: Partial<Record<RivalsPointKind, number>>): number {
  let val = (d.vp ?? 0) * VP;
  if (d.commerce) val += tokenDelta(v, 'commerce', d.commerce);
  if (d.strength) val += tokenDelta(v, 'strength', d.strength);
  if (d.skill) {
    const mine = skillPoints(v.p);
    const theirs = skillPoints(v.o);
    val += skillState(mine + d.skill, theirs) - skillState(mine, theirs);
  }
  if (d.progress) val += d.progress * (handLimit(v.p) < 5 ? 1.5 : 0.8);
  return val;
}

function levelPoints(cardId: string, level: number): Partial<Record<RivalsPointKind, number>> {
  return level <= 0 ? {} : SEA_CARD_META[cardId]?.levelPoints?.[level - 1] ?? {};
}

// Turning a card from `level` to `level + 1`: its new symbols, the bounty /
// treasure, and progress toward the level 3 VP (while it can still be ours).
function stepValue(v: RivalsView, cardId: string, level: number): number {
  if (level >= 3) return 0;
  const before = levelPoints(cardId, level);
  const after = levelPoints(cardId, level + 1);
  const diff: Partial<Record<RivalsPointKind, number>> = {};
  for (const k of new Set([...Object.keys(before), ...Object.keys(after)]) as Set<RivalsPointKind>) diff[k] = (after[k] ?? 0) - (before[k] ?? 0);
  let val = pointsValue(v, diff);
  val += (SEA_CARD_META[cardId]?.levelBounty?.[level] ?? 0) * 1.1;
  const theirs = opponentLevel(v.state, v.me, cardId);
  if (level + 1 < 3 && theirs < 3) val += theirs >= level + 1 ? 1.4 : 0.5 * VP;
  return val;
}

// What a pirate fight is worth (`level` = its level now): the chance to win
// times the next level, minus the ship at risk. With Lars: a sure win (Lars
// itself is worth keeping, though).
function fightValue(v: RivalsView, cardId: string, level: number): number {
  const strength = SEA_CARD_META[cardId]!.pirate!.strength;
  const pWin = pirateWinChance(cannonPoints(v.p), strength);
  return pWin * stepValue(v, cardId, level) - (1 - pWin) * SHIP_LOSS;
}

function payValue(v: RivalsView, cardId: string): number {
  const d = pirateDemand(cardId);
  if (d.gold) return -d.gold * price(v, 'gold');
  return -leastWanted(v, d.resources ?? 0).reduce((n, r) => n + price(v, r), 0);
}

// Meeting a pirate: the best of paying, fighting and Lars.
function encounterValue(v: RivalsView, cardId: string, level: number): number {
  let best = fightValue(v, cardId, level);
  if (canPayPirate(v.p, cardId)) best = Math.max(best, payValue(v, cardId));
  if (canPlayLars(v.p)) best = Math.max(best, stepValue(v, cardId, level) - 1.3);
  return best;
}

// A discovery advantage (also the Ambassador's).
function advantageValue(v: RivalsView, cardId: string): number {
  switch (cardId) {
    case 'islandOfTheBards':
      return v.o.hand.length > 0 ? 1.4 : 0;
    case 'islandOfTheMerchants':
      return advantageIssue(v.state, v.me, cardId) ? 0 : 1.0;
    case 'islandOfTheScholars':
      return advantageIssue(v.state, v.me, cardId) ? 0 : 2.2;
    default:
      return 0;
  }
}

// What discovering `cardId` would bring now (and later: a mission target).
function discoveryValueOf(v: RivalsView, x: ExplorersPlayer, cardId: string): number {
  const meta = SEA_CARD_META[cardId]!;
  if (meta.kind === 'shipwreck') return 1.0;
  if (meta.kind === 'pirate') return encounterValue(v, cardId, 0) + 0.6;
  if (cardId === 'islandOfTheForgottenTribe') return 1.6 + (x.ships.filter((s) => s.built).length > 0 ? 0.5 : 0);
  return advantageValue(v, cardId) + 1.4;
}

// A discovery at an unseen cell: the mean over the unseen cards.
function discoveryValue(v: RivalsView, x: ExplorersPlayer, cell: number): number {
  const known = knownCard(x, cell);
  if (known) return discoveryValueOf(v, x, known);
  const pool = unseenSea(x);
  if (pool.length === 0) return 1;
  return pool.reduce((n, id) => n + discoveryValueOf(v, x, id), 0) / pool.length;
}

// The Forgotten Tribe's mission: a reef (1), the event die (2-4), a
// treasure (5-6, the card turns).
function tribeMissionValue(v: RivalsView, x: ExplorersPlayer, cell: number): number {
  const c = x.sea[cell]!;
  const turn = rotateIssue(v.state, v.me, cell) ? 0 : stepValue(v, c.cardId, c.level);
  return (-1 / 6) * SHIP_LOSS + (1 / 2) * 0.8 + (1 / 3) * turn;
}

// A mission to `cell` (the best way to pay), or null when there's none.
function missionPlay(v: RivalsView, x: ExplorersPlayer, cell: number, wants: Wants, opts: MissionOptions = {}): { value: number; landingStage: boolean } | null {
  const c = x.sea[cell]!;
  const meta = SEA_CARD_META[c.cardId]!;
  if (meta.kind === 'pirate') {
    if (missionIssue(v.state, v.me, cell, opts) !== null) return null;
    const value = canPlayLars(v.p) ? Math.max(fightValue(v, c.cardId, c.level), stepValue(v, c.cardId, c.level) - 1.3) : fightValue(v, c.cardId, c.level);
    return { value, landingStage: false };
  }
  if (c.cardId === 'islandOfTheForgottenTribe') {
    return missionIssue(v.state, v.me, cell, opts) === null ? { value: tribeMissionValue(v, x, cell), landingStage: false } : null;
  }
  const reserve = reserveFor(v, wants.goal);
  let best: { value: number; landingStage: boolean } | null = null;
  for (const landingStage of [false, true]) {
    if (landingStage && !landingStageUsable(v.state, v.me)) continue;
    if (missionIssue(v.state, v.me, cell, { ...opts, landingStage }) !== null) continue;
    const cost = missionCost(c.cardId, landingStage);
    let value = stepValue(v, c.cardId, c.level) - costValue(v, cost);
    if (!leavesReserve(v, cost, reserve) && c.level < 2) value -= 2.0;
    if (!best || value > best.value) best = { value, landingStage };
  }
  return best;
}

// ---------------------------------------------------------------------------
// Sail and cannon points (what the cards' symbols do for us)
// ---------------------------------------------------------------------------

// `d` more sail points: the sea cards that come into range.
export function sailValue(v: RivalsView, d: number): number {
  const x = xOf(v);
  if (!x || d <= 0) return 0;
  const now = sailPoints(v.p);
  let val = now === 0 ? 1.2 : 0;
  x.sea.forEach((c, i) => {
    const dist = cellDistance(x, i);
    if (dist <= now || dist > now + d) return;
    if (!c.faceUp) val += 1.1;
    else if (SEA_CARD_META[c.cardId]?.kind !== 'shipwreck' && c.level < 3) val += 0.9;
  });
  return Math.min(val, 5);
}

// `d` more cannons: better odds against the pirates still to fight.
export function cannonValue(v: RivalsView, d: number): number {
  const x = xOf(v);
  if (!x || d <= 0) return 0;
  const c = cannonPoints(v.p);
  let val = 0;
  const pirates = [
    ...x.sea.filter((cell) => cell.faceUp && SEA_CARD_META[cell.cardId]?.kind === 'pirate' && cell.level < 3).map((cell) => cell.cardId),
    ...unseenSea(x).filter((id) => SEA_CARD_META[id]?.kind === 'pirate'),
  ];
  for (const id of pirates) {
    const s = SEA_CARD_META[id]!.pirate!.strength;
    val += (pirateWinChance(c + d, s) - pirateWinChance(c, s)) * 3.5;
  }
  return Math.min(val, 4);
}

// ---------------------------------------------------------------------------
// Action-phase moves
// ---------------------------------------------------------------------------

function mainMoves(v: RivalsView, wants: Wants): RivalsAiPlay[] {
  const x = xOf(v);
  if (!x || v.state.phase !== 'main' || v.state.rivals.pending.length > 0) return [];
  const out: RivalsAiPlay[] = [];

  // A discovery (the best in range: a known good card, else any unseen).
  const cells = discoverCells(v.state, v.me);
  let disc: { cell: number; value: number } | null = null;
  for (const cell of cells) {
    const value = discoveryValue(v, x, cell);
    if (!disc || value > disc.value + 1e-9) disc = { cell, value };
  }
  if (disc) out.push({ action: act(v, 'discover', { cell: disc.cell }), value: Math.max(disc.value, 1.0) });

  // Missions.
  for (const cell of missionCells(v.state, v.me)) {
    const m = missionPlay(v, x, cell, wants);
    if (m) out.push({ action: act(v, 'mission', { cell, ...(m.landingStage ? { landingStage: true } : {}) }), value: m.value });
  }

  // A ship when there's more to do than ships to do it (it serves every
  // turn from now on) — above all when none is left.
  if (buildShipIssue(v.state, v.me) === null && sailPoints(v.p) > 0) {
    const free = x.ships.filter((s) => s.built && s.at === null && !s.spent).length;
    const built = x.ships.filter((s) => s.built).length;
    const t = turnOf(x);
    // What ships could do this turn, whether or not one is free now.
    const reach = x.sea.flatMap((c, i) => (inRange(v.p, x, i) ? [{ c, i }] : []));
    const discover = discoveriesLeft(x) > 0 && reach.some(({ c }) => !c.faceUp) ? 1 : 0;
    const missions = reach.filter(
      ({ c, i }) => c.faceUp && SEA_CARD_META[c.cardId]?.kind !== 'shipwreck' && c.level < 3 && !t.acted.includes(i) && !t.found.includes(i),
    ).length;
    const targets = discover + missions;
    const later = x.sea.filter((c) => !c.faceUp || (SEA_CARD_META[c.cardId]?.kind !== 'shipwreck' && c.level < 3)).length;
    const need =
      built === 0 && later > 0
        ? 5.0
        : targets > free
          ? 3.4 + 0.6 * Math.min(2, targets - free - 1)
          : built < 2 && later >= 3 && sailPoints(v.p) >= 2
            ? 2.2
            : 0.3;
    const reserve = reserveFor(v, wants.goal);
    const value = need - costValue(v, SHIP_COST) - (leavesReserve(v, SHIP_COST, reserve) || built === 0 ? 0 : 1.5);
    out.push({ action: act(v, 'buildShip'), value });
  }

  // Astronomer: a second discovery when behind.
  const astro = astronomerSite(v);
  if (astro && astronomerIssue(v.state, v.me) === null && discoveriesLeft(x) === 0 && availableShip(x) >= 0) {
    const reach = x.sea.map((c, i) => ({ c, i })).filter(({ c, i }) => !c.faceUp && inRange(v.p, x, i));
    if (reach.length > 0) {
      const value = Math.max(...reach.map(({ i }) => discoveryValue(v, x, i))) - price(v, 'gold');
      out.push({ action: { type: 'rivalsUseCard', playerId: v.me, location: astro }, value });
    }
  }

  // Shipyard: a spare resource for the lumber / wool we want.
  const yard = shipyardTrade(v, wants);
  if (yard) out.push(yard);
  return out;
}

function astronomerSite(v: RivalsView) {
  for (const [i, s] of v.p.settlements.entries()) {
    for (const slot of ['above', 'below', 'above2', 'below2'] as const) {
      if (s.slots[slot]?.cardId === 'astronomer' && s.slots[slot]?.owner === undefined) return { settlementIndex: i, slot };
    }
  }
  return null;
}

function shipyardTrade(v: RivalsView, wants: Wants): RivalsAiPlay | null {
  if (usedThisTurn(v.state, 'shipyard') > 0) return null;
  const loc = (['top', 'bottom'] as const)
    .map((row) => ({ row, reg: (row === 'top' ? v.p.topRegions : v.p.bottomRegions)[0] }))
    .find((r) => r.reg?.expansion?.cardId === 'shipyard' && r.reg.expansion.owner === undefined);
  if (!loc) return null;
  const left = roomLeft(v);
  let best: RivalsAiPlay | null = null;
  for (const take of ['wood', 'sheep'] as const) {
    if (storageRoom(v.p, take) <= 0) continue;
    const gain = desire(v, take, v.have, left, wants);
    const have = { ...v.have, [take]: v.have[take] + 1 };
    const give = leastWanted(v, 1, wants, have).find((r) => r !== take);
    if (!give) continue;
    const value = gain - price(v, give) - 0.2;
    const action: Action = { type: 'rivalsUseCard', playerId: v.me, location: { at: 'region', row: loc.row, index: 0 }, giveResources: [give], resources: [take] };
    if (!best || value > best.value) best = { action, value };
  }
  return best;
}

// ---------------------------------------------------------------------------
// Decisions
// ---------------------------------------------------------------------------

function dataOf(head: RivalsPending): Record<string, unknown> {
  return head.kind === 'set' && head.data && typeof head.data === 'object' ? (head.data as Record<string, unknown>) : {};
}

function pirateAnswer(v: RivalsView, head: RivalsPending): RivalsChooseAction[] {
  const x = xOf(v)!;
  const cell = Number(dataOf(head).cell);
  const c = x.sea[cell]!;
  const options: Array<{ a: RivalsChooseAction; value: number }> = [{ a: choose(v, { option: 1 }), value: fightValue(v, c.cardId, c.level) }];
  if (canPayPirate(v.p, c.cardId)) {
    const d = pirateDemand(c.cardId);
    const a = d.gold ? choose(v, { option: 0 }) : choose(v, { option: 0, resources: leastWanted(v, d.resources ?? 0) });
    options.push({ a, value: payValue(v, c.cardId) });
  }
  if (canPlayLars(v.p)) options.push({ a: choose(v, { option: 2 }), value: stepValue(v, c.cardId, c.level) - 1.3 });
  return options.sort((p, q) => q.value - p.value).map((o) => o.a);
}

function bardsAnswer(v: RivalsView): RivalsChooseAction[] {
  // The discoverer may look at the opponent's hand now.
  const hand = v.state.rivals.principalities[v.opp]!.hand;
  const ranked = bardsPickable(v.state, v.me)
    .map((i) => ({ i, val: handValue(v, hand[i]!.cardId) }))
    .sort((a, b) => b.val - a.val || a.i - b.i);
  return [choose(v, { handIndices: ranked.length > 0 ? [ranked[0]!.i] : [] }), choose(v, { handIndices: [] })];
}

function merchantsAnswer(v: RivalsView): RivalsChooseAction[] {
  const wants = wantsOf(v);
  const give = leastWanted(v, 1, wants)[0];
  if (!give) return [choose(v, {})];
  const after = { ...v, have: { ...v.have, [give]: v.have[give] - 1 } };
  const take = pickResources(after, { count: 2, min: 2, allowed: RIVALS_RESOURCES.filter((r) => r !== give) }, wants);
  const gain = take.reduce((n, r) => n + Math.max(0, desire(after, r, after.have, roomLeft(after), wants)), 0);
  if (take.length !== 2 || gain - price(v, give) < 0.3) return [choose(v, {})];
  return [choose(v, { params: { give }, resources: take }), choose(v, {})];
}

// Choose the stack blind, then (having looked) the 2 best cards in it.
function scholarsAnswer(v: RivalsView): RivalsChooseAction[] {
  const stackId = bestDrawStack(v);
  if (!stackId) return [choose(v, {})];
  const cards = v.state.rivals.drawStacks.find((st) => st.id === stackId)!.cards;
  const ranked = cards.map((c, i) => ({ i, val: handValue(v, c) })).sort((a, b) => b.val - a.val || a.i - b.i);
  const pick = ranked.slice(0, 2).filter((x) => x.val > 0.1).map((x) => x.i);
  return [choose(v, { stackId, cardIndices: pick }), choose(v, {})];
}

function tribeMissionAnswer(v: RivalsView, head: RivalsPending): RivalsChooseAction[] {
  const x = xOf(v)!;
  const ship = Number(dataOf(head).ship);
  const wants = wantsOf(v);
  let best: { cell: number; value: number; landingStage: boolean } | null = null;
  for (const cell of missionCells(v.state, v.me, { tribeShip: ship })) {
    const m = missionPlay(v, x, cell, wants, { tribeShip: ship });
    if (m && (!best || m.value > best.value)) best = { cell, ...m };
  }
  const decline = choose(v, {});
  if (!best || best.value < 0.5) return [decline];
  return [choose(v, { params: { cell: best.cell, ...(best.landingStage ? { landingStage: true } : {}) } }), decline];
}

function mseAnswer(v: RivalsView, head: RivalsPending): RivalsChooseAction[] {
  const stackId = bestDrawStack(v);
  const max = Number(dataOf(head).max ?? 1);
  return stackId ? [choose(v, { stackId, option: max }), choose(v, {})] : [choose(v, {})];
}

// Look at the face-down cards just out of reach first (a good one can then
// be switched in), else the nearest unseen ones.
function cartographerViewAnswer(v: RivalsView): RivalsChooseAction[] {
  const x = xOf(v)!;
  const sail = sailPoints(v.p);
  const unseen = x.sea
    .map((c, i) => ({ c, i, d: cellDistance(x, i) }))
    .filter(({ c, i }) => !c.faceUp && !x.peeked?.includes(i))
    .sort((a, b) => (a.d > sail ? 0 : 1) - (b.d > sail ? 0 : 1) || a.d - b.d || a.i - b.i)
    .slice(0, 2)
    .map(({ i }) => i);
  return [choose(v, { params: { cells: unseen } }), choose(v, { params: { cells: [] } })];
}

// The worth of having a known card at a cell we can reach now (an island
// or a beatable pirate in range is good, Jean in range with few cannons bad).
function cardHereValue(v: RivalsView, cardId: string | null, inReach: boolean): number {
  if (!inReach) return 0;
  if (cardId === null) return 0.9;
  const meta = SEA_CARD_META[cardId]!;
  if (meta.kind === 'island') return 2;
  if (meta.kind === 'shipwreck') return 0.6;
  return pirateWinChance(cannonPoints(v.p), meta.pirate!.strength) * 2 - 0.6;
}

function cartographerSwapAnswer(v: RivalsView, head: RivalsPending): RivalsChooseAction[] {
  const x = xOf(v)!;
  const viewed = (dataOf(head).viewed as number[] | undefined) ?? [];
  const sail = sailPoints(v.p);
  const reach = (i: number) => cellDistance(x, i) <= sail;
  let best: { a: number; b: number; gain: number } | null = null;
  for (let a = 0; a < x.sea.length; a++) {
    for (let b = a + 1; b < x.sea.length; b++) {
      // Only face-down cards gain from a better place (face-up ones are as
      // good anywhere in range).
      if (x.sea[a]!.faceUp && x.sea[b]!.faceUp) continue;
      const ka = knownCard(x, a);
      const kb = knownCard(x, b);
      const before = cardHereValue(v, ka, reach(a)) + cardHereValue(v, kb, reach(b));
      const after = cardHereValue(v, kb, reach(a)) + cardHereValue(v, ka, reach(b));
      const gain = after - before;
      if (!best || gain > best.gain + 1e-9) best = { a, b, gain };
    }
  }
  const swap = best ? choose(v, { params: { swap: [best.a, best.b] } }) : null;
  if (viewed.length > 0 && (!best || best.gain <= 0.05)) return [choose(v, {}), ...(swap ? [swap] : [])];
  // Must swap (or it helps): the best switch, else the two farthest cards.
  const far = x.sea.map((_, i) => i).sort((p, q) => cellDistance(x, q) - cellDistance(x, p) || p - q);
  return [...(swap ? [swap] : []), choose(v, { params: { swap: [far[0], far[1]] } })];
}

// ---------------------------------------------------------------------------
// Action cards
// ---------------------------------------------------------------------------

function broadsidePlay(v: RivalsView, base: Action): RivalsAiPlay[] {
  const t = broadsideTargets(v.state, v.me);
  const ox = explorersFor(v.state, v.opp);
  const out: RivalsAiPlay[] = [];
  if (ox) {
    for (const cell of t.islands) {
      const level = ox.sea[cell]!.level;
      out.push({ action: { ...base, params: { target: cell } } as Action, value: level === 3 ? VP * 0.9 : level === 2 ? 2.0 : 1.2 });
    }
  }
  if (t.ship) out.push({ action: { ...base, params: { target: 'ship' } } as Action, value: 1.4 });
  return out;
}

// The Navigator, when no ship is free and the one it sends home would have
// something good to do (judged on the position after the play: it reveals
// nothing).
function navigatorPlay(v: RivalsView, base: Action, wants: Wants): RivalsAiPlay[] {
  const x = xOf(v);
  if (!x || returnableShips(x).length === 0 || availableShip(x) >= 0) return [];
  let after: RivalsGame;
  try {
    after = applyAction(v.state, base) as RivalsGame;
  } catch {
    return [];
  }
  const va = viewOf(after, v.me);
  const xa = explorersFor(after, v.me)!;
  let best = 0;
  for (const cell of missionCells(after, v.me)) best = Math.max(best, missionPlay(va, xa, cell, wants)?.value ?? 0);
  for (const cell of discoverCells(after, v.me)) best = Math.max(best, discoveryValue(va, xa, cell));
  return best >= 1.5 ? [{ action: base, value: best - 0.8 }] : [];
}

export const ERA_OF_EXPLORERS_AI: RivalsSetAi = {
  set: SET,
  cardValue: {
    sailmakersShop: (v) => sailValue(v, 1),
    armory: (v) => cannonValue(v, 1),
    shipyard: (v) => sailValue(v, 1) + cannonValue(v, 1) + 0.8,
    cannonFoundry: (v) => cannonValue(v, 2) + 0.4,
    astronomer: (v) => sailValue(v, 2) + 0.6,
    landingStage: (v) => (xOf(v) ? 0.7 : 0),
  },
  actionValue: {
    ambassador: (v) => (ambassadorOptions(v.state, v.me).length > 0 ? 1.4 : 0.6),
    broadside: (v) => (cannonPoints(v.p) >= 2 ? 1.3 : 0.5),
    cartographer: (v) => (sailPoints(v.p) >= 1 ? 0.8 : 0.4),
    lars: (v) => {
      const x = xOf(v);
      return x && (x.sea.some((c) => c.faceUp && SEA_CARD_META[c.cardId]?.kind === 'pirate' && c.level < 3) || unseenSea(x).some((id) => SEA_CARD_META[id]?.kind === 'pirate')) ? 1.4 : 0.3;
    },
    navigator: (v) => (sailPoints(v.p) >= 2 ? 1.0 : 0.4),
  },
  actionPlays: {
    ambassador: (v, _wants, base) =>
      ambassadorOptions(v.state, v.me).map((island) => ({ action: { ...base, params: { island } }, value: advantageValue(v, island) })),
    broadside: (v, _wants, base) => broadsidePlay(v, base),
    cartographer: (v, _wants, base) => {
      const x = xOf(v);
      if (!x) return [];
      const down = x.sea.filter((c) => !c.faceUp).length;
      const outOfReach = x.sea.some((c, i) => !c.faceUp && !inRange(v.p, x, i));
      return down >= 2 && outOfReach && turnOf(x).discoveries === 0 ? [{ action: base, value: 1.1 }] : [];
    },
    navigator: (v, wants, base) => navigatorPlay(v, base, wants),
  },
  decisions: {
    'eraOfExplorers.pirate': pirateAnswer,
    'eraOfExplorers.foundry': (v) => [choose(v, { use: true }), choose(v, { use: false })],
    'eraOfExplorers.bards': (v) => bardsAnswer(v),
    'eraOfExplorers.merchants': (v) => merchantsAnswer(v),
    'eraOfExplorers.scholars': (v) => scholarsAnswer(v),
    'eraOfExplorers.tribeMission': tribeMissionAnswer,
    'eraOfExplorers.mse': mseAnswer,
    'eraOfExplorers.cartographerView': (v) => cartographerViewAnswer(v),
    'eraOfExplorers.cartographerSwap': cartographerSwapAnswer,
  },
  mainMoves,
};
