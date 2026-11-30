import type {
  EndTurnAction,
  GameState,
  PlayerId,
  RivalsBuildCenterAction,
  RivalsCardRef,
  RivalsChooseAction,
  RivalsEventDieFace,
  RivalsExchangeAction,
  RivalsLogEvent,
  RivalsPending,
  RivalsPlayCardAction,
  RivalsPrincipality,
  RivalsRegion,
  RivalsRemoveCardAction,
  RivalsReplenishAction,
  RivalsResource,
  RivalsResourceReason,
  RivalsSiteRef,
  RivalsThemeSet,
  RivalsTradeAction,
  RollDiceAction,
} from '../../types';
import { RIVALS_RESOURCES } from '../../types';
import type { RuleModule } from '../types';
import { currentPlayerId } from '../../helpers';
import { rngInt, rollDie, shuffle } from '../../rng';
import { calculateVictoryPoints } from '../../scoring/points';
import {
  RIVALS_CARDS,
  RIVALS_CENTER_COSTS,
  RIVALS_EVENT_DIE_FACES,
  RIVALS_EVENT_DIE_LABEL,
  RIVALS_EVENT_NAMES,
  rivalsStackLabel,
  RIVALS_EXPANSION_ID,
  type RivalsCardDef,
} from './catalogue';
import { buildRivalsEventDeck } from './init';
import {
  canAffordRivals,
  commercePoints,
  countPrincipalityCard,
  effectiveCardCost,
  exchangePickCost,
  gainRivalsResource,
  handLimit,
  hasPrincipalityCard,
  heroCount,
  isRivals,
  isRivalsBuilding,
  isRivalsUnit,
  largestRegionRoom,
  legalSlotsForCard,
  opponentOf,
  patchPrincipality,
  patchRivals,
  payRivalsResources,
  placedCardsOf,
  pushRivalsEvents,
  refreshRivalsAdvantages,
  rivalsResourcesOf,
  skillPoints,
  storageRoom,
  syncPlayerFromPrincipality,
  tradeShipCount,
  type RivalsGame,
} from './state';

// The Rivals for Catan (2020 4th Edition Rulebook, `docs/catan rivals.pdf`).
//
// Turn: roll (phase 'rollOrPlayKnight'; Brigitta / Reiner first), the Action
// phase ('main'), then the end of the turn ('rivalsEndOfTurn': replenish
// your hand and maybe exchange a card — cards you get there wait for your
// next turn). Every choice the rulebook gives a player is a decision in
// `rivals.pending` (phase 'rivalsDecision', answered with `rivalsChoose` by
// the head's player); the Theme Games open with the set-up decisions
// (phase 'rivalsSetup'). The Introductory Game is won at the end of your
// turn, the others as soon as you reach the target on your turn (the
// engine's win check, via `hasWon`).

const SLOTS = ['above', 'below', 'above2', 'below2'] as const;

function stackName(state: RivalsGame): (id: string) => string {
  return (id) => {
    const st = state.rivals.drawStacks.find((x) => x.id === id);
    return st ? rivalsStackLabel(st) : id;
  };
}

function namesOf(list: readonly RivalsResource[]): string {
  return list.length === 0 ? 'nothing' : list.join(', ');
}

// ---------------------------------------------------------------------------
// Decision queue
// ---------------------------------------------------------------------------

// Add decisions (at the front when they follow from the one just answered)
// and switch to the decision phase, remembering where play resumes.
function enqueue(state: RivalsGame, items: RivalsPending[], front = false): RivalsGame {
  if (items.length === 0) return state;
  const inSetup = state.phase === 'rivalsSetup';
  const resume =
    state.rivals.resumePhase ??
    (state.phase === 'rollOrPlayKnight' || state.phase === 'main' ? state.phase : 'main');
  const next = patchRivals(state, (r) => ({
    ...r,
    pending: front ? [...items, ...r.pending] : [...r.pending, ...items],
    resumePhase: resume,
  }));
  return inSetup ? next : { ...next, phase: 'rivalsDecision' };
}

// Drop the answered head; with nothing left, play resumes.
function popDecision(state: RivalsGame): RivalsGame {
  const rest = state.rivals.pending.slice(1);
  if (rest.length > 0) return patchRivals(state, (r) => ({ ...r, pending: rest }));
  const phase = state.rivals.resumePhase ?? 'main';
  return patchRivals({ ...state, phase }, (r) => {
    const { resumePhase: _done, ...rest2 } = r;
    return { ...rest2, pending: [] };
  });
}

// A resource choice, trimmed to what can actually be taken (and skipped
// when nothing can).
function resourceChoice(
  state: RivalsGame,
  playerId: PlayerId,
  reason: RivalsResourceReason,
  count: number,
  opts: { min?: number; allowed?: RivalsResource[]; fromPlayer?: PlayerId; goldEach?: boolean } = {},
): RivalsPending | null {
  const me = state.rivals.principalities[playerId]!;
  const allowed = opts.allowed ?? [...RIVALS_RESOURCES];
  let max = count;
  if (opts.fromPlayer) {
    const theirs = rivalsResourcesOf(state.rivals.principalities[opts.fromPlayer]!);
    const takeable = allowed.reduce((n, r) => n + Math.min(theirs[r], storageRoom(me, r)), 0);
    max = Math.min(max, takeable);
  } else if (opts.goldEach) {
    max = Math.min(max, rivalsResourcesOf(me).gold);
  }
  if (allowed.every((r) => storageRoom(me, r) === 0)) max = 0;
  if (max <= 0) return null;
  return {
    kind: 'resources',
    playerId,
    reason,
    count: max,
    min: Math.min(opts.min ?? max, max),
    ...(opts.allowed ? { allowed: opts.allowed } : {}),
    ...(opts.fromPlayer ? { fromPlayer: opts.fromPlayer } : {}),
    ...(opts.goldEach ? { goldEach: true } : {}),
  };
}

function compact<T>(list: Array<T | null | undefined>): T[] {
  return list.filter((x): x is T => x !== null && x !== undefined);
}

// Active player first, then the opponent (both-player events).
function inTurnOrder(state: RivalsGame): PlayerId[] {
  const active = currentPlayerId(state);
  return [active, opponentOf(state, active)];
}

// ---------------------------------------------------------------------------
// Cards moving around
// ---------------------------------------------------------------------------

function firstStackWithSet(state: RivalsGame, set: RivalsThemeSet): string | undefined {
  return state.rivals.drawStacks.find((st) => st.set === set)?.id;
}

// Put a card under a draw stack whose cards share its back (p. 16).
function putUnderStack(state: RivalsGame, ref: RivalsCardRef, stackId?: string): RivalsGame {
  const targetId = stackId ?? firstStackWithSet(state, ref.set) ?? state.rivals.drawStacks[0]!.id;
  const target = state.rivals.drawStacks.find((st) => st.id === targetId);
  if (!target) throw new Error(`No draw stack ${targetId}`);
  if (target.set !== ref.set && state.rivals.drawStacks.some((st) => st.set === ref.set)) {
    throw new Error('Put the card under a draw stack whose cards have the same back');
  }
  return patchRivals(state, (r) => ({
    ...r,
    drawStacks: r.drawStacks.map((st) => (st.id === targetId ? { ...st, cards: [...st.cards, ref.cardId] } : st)),
  }));
}

function toDiscard(state: RivalsGame, ref: RivalsCardRef): RivalsGame {
  return patchRivals(state, (r) => ({ ...r, discardPile: [...r.discardPile, ref] }));
}

// Take a card out of a principality (Town Hall: its Parish Hall stays).
// It goes back to the face-up stack if it came from there, else under a
// matching draw stack or onto the discard pile. Losing a card to an attack
// or an event pays Irmgard's owner a resource of choice.
function sendPlacedCardAway(
  state: RivalsGame,
  playerId: PlayerId,
  site: RivalsSiteRef,
  dest: 'stack' | 'discard',
  byOpponentOrEvent: boolean,
): RivalsGame {
  const p = state.rivals.principalities[playerId]!;
  const placed = p.settlements[site.settlementIndex]?.slots[site.slot];
  if (!placed) throw new Error('No card at that building site');
  let next = patchPrincipality(state, playerId, (pr) => ({
    ...pr,
    settlements: pr.settlements.map((s, idx) => {
      if (idx !== site.settlementIndex) return s;
      const slots = { ...s.slots };
      // (The Parish Hall under a Town Hall is a Basic Set card.)
      if (placed.underneath) slots[site.slot] = { cardId: placed.underneath, set: 'basic' };
      else delete slots[site.slot];
      return { ...s, slots };
    }),
  }));
  const ref: RivalsCardRef = { cardId: placed.cardId, set: placed.set };
  if (placed.fromFaceUp) next = patchRivals(next, (r) => ({ ...r, faceUpStack: [...r.faceUpStack, placed.cardId] }));
  else if (dest === 'stack') next = putUnderStack(next, ref);
  else next = toDiscard(next, ref);
  next = refreshRivalsAdvantages(next);
  if (byOpponentOrEvent && placed.cardId !== 'irmgard' && hasPrincipalityCard(next.rivals.principalities[playerId]!, 'irmgard')) {
    const choice = resourceChoice(next, playerId, 'irmgard', 1);
    if (choice) next = enqueue(next, [choice], true);
  }
  return next;
}

// Move resources from one player to the other (each one only if the
// receiver can store it; it stays with the giver otherwise).
function transfer(
  state: RivalsGame,
  fromId: PlayerId,
  toId: PlayerId,
  wanted: readonly RivalsResource[],
): [RivalsGame, RivalsResource[]] {
  let s = state;
  const moved: RivalsResource[] = [];
  for (const r of wanted) {
    const fromP = s.rivals.principalities[fromId]!;
    const toP = s.rivals.principalities[toId]!;
    if (rivalsResourcesOf(fromP)[r] <= 0 || storageRoom(toP, r) <= 0) continue;
    s = patchPrincipality(s, fromId, (pr) => payRivalsResources(pr, { [r]: 1 }));
    s = patchPrincipality(s, toId, (pr) => gainRivalsResource(pr, r, 1)[0]);
    moved.push(r);
  }
  return [s, moved];
}

function gainEach(state: RivalsGame, playerId: PlayerId, list: readonly RivalsResource[]): RivalsGame {
  let s = state;
  for (const r of list) s = patchPrincipality(s, playerId, (pr) => gainRivalsResource(pr, r, 1)[0]);
  return s;
}

// The multiset `list` fits in `have`.
function holds(have: Record<RivalsResource, number>, list: readonly RivalsResource[]): boolean {
  const left = { ...have };
  for (const r of list) {
    if (left[r] <= 0) return false;
    left[r] -= 1;
  }
  return true;
}

// ---------------------------------------------------------------------------
// Production and the event die
// ---------------------------------------------------------------------------

// Brigand Attack (p. 12): a player with more than 7 resources — not counting
// the regions beside a Storehouse or the Gold Cache — loses all gold and wool
// in their regions.
function resolveBrigandAttack(state: RivalsGame, events: RivalsLogEvent[]): RivalsGame {
  let next = state;
  for (const pid of state.playerOrder) {
    const p = next.rivals.principalities[pid]!;
    const protectedTop = new Set<number>();
    const protectedBottom = new Set<number>();
    p.settlements.forEach((s, i) => {
      for (const slot of SLOTS) {
        if (s.slots[slot]?.cardId !== 'storehouse') continue;
        const set = slot === 'above' || slot === 'above2' ? protectedTop : protectedBottom;
        set.add(i);
        set.add(i + 1);
      }
    });
    let counted = 0;
    p.topRegions.forEach((reg, idx) => {
      if (!protectedTop.has(idx)) counted += reg.stored;
    });
    p.bottomRegions.forEach((reg, idx) => {
      if (!protectedBottom.has(idx)) counted += reg.stored;
    });
    if (counted <= 7) continue;
    let lost = 0;
    const clear = (regs: RivalsRegion[]) =>
      regs.map((reg) => {
        if ((reg.resource === 'gold' || reg.resource === 'sheep') && reg.stored > 0) {
          lost += reg.stored;
          return { ...reg, stored: 0 };
        }
        return reg;
      });
    next = patchPrincipality(next, pid, (pr) => ({
      ...pr,
      topRegions: clear(pr.topRegions),
      bottomRegions: clear(pr.bottomRegions),
    }));
    if (lost > 0) events.push({ kind: 'roll', playerId: pid, text: `Brigand Attack: lost ${lost} gold / wool` });
  }
  return next;
}

// Production for one player, with production boosters beside the regions.
function produceForPlayer(p: RivalsPrincipality, die: number): RivalsPrincipality {
  const boostTop = new Map<number, number>();
  const boostBottom = new Map<number, number>();
  p.settlements.forEach((s, i) => {
    for (const slot of SLOTS) {
      const card = s.slots[slot];
      const boost = card ? RIVALS_CARDS[card.cardId]?.boostResource : undefined;
      if (!boost) continue;
      const top = slot === 'above' || slot === 'above2';
      const regs = top ? p.topRegions : p.bottomRegions;
      const map = top ? boostTop : boostBottom;
      for (const idx of [i, i + 1]) {
        if (regs[idx]?.resource === boost) map.set(idx, (map.get(idx) ?? 0) + 1);
      }
    }
  });
  const grow = (regs: RivalsRegion[], map: Map<number, number>) =>
    regs.map((reg, idx) => (reg.die === die ? { ...reg, stored: Math.min(3, reg.stored + 1 + (map.get(idx) ?? 0)) } : reg));
  return { ...p, topRegions: grow(p.topRegions, boostTop), bottomRegions: grow(p.bottomRegions, boostBottom) };
}

function resolveProduction(state: RivalsGame, die: number): RivalsGame {
  let next = state;
  for (const pid of state.playerOrder) next = patchPrincipality(next, pid, (p) => produceForPlayer(p, die));
  // Marketplace: the number appears on more of your opponent's regions than
  // yours → 1 resource of a type their matching regions produce.
  const choices: RivalsPending[] = [];
  for (const pid of inTurnOrder(next)) {
    const me = next.rivals.principalities[pid]!;
    if (!hasPrincipalityCard(me, 'marketplace')) continue;
    const opp = next.rivals.principalities[opponentOf(next, pid)]!;
    const mine = [...me.topRegions, ...me.bottomRegions].filter((r) => r.die === die).length;
    const theirs = [...opp.topRegions, ...opp.bottomRegions].filter((r) => r.die === die);
    if (theirs.length <= mine) continue;
    const allowed = [...new Set(theirs.map((r) => r.resource))];
    const c = resourceChoice(next, pid, 'marketplace', 1, { allowed });
    if (c) choices.push(c);
  }
  return enqueue(next, choices);
}

function protectedByChapel(p: RivalsPrincipality, die: number | null): boolean {
  if (die === null) return false;
  return placedCardsOf(p).some((x) => x.def.riotsProtection?.includes(die));
}

function riotsUnits(p: RivalsPrincipality): RivalsSiteRef[] {
  return placedCardsOf(p)
    .filter((x) => isRivalsUnit(x.def) && ((x.def.strength ?? 0) > 0 || (x.def.commerce ?? 0) > 0))
    .map((x) => ({ settlementIndex: x.settlementIndex, slot: x.slot }));
}

// Riots for one player (p. 25): 1 or 2 such units pay 1 gold, more pay 2;
// whoever doesn't pay puts one of them under a matching draw stack.
function riotsDecision(state: RivalsGame, pid: PlayerId): RivalsPending | null {
  const p = state.rivals.principalities[pid]!;
  if (protectedByChapel(p, state.rivals.productionDie)) return null;
  const units = riotsUnits(p);
  if (units.length === 0) return null;
  const gold = units.length > 2 ? 2 : 1;
  return {
    kind: 'loseCard',
    playerId: pid,
    reason: 'riots',
    options: units,
    ...(rivalsResourcesOf(p).gold >= gold ? { payGold: gold } : {}),
  };
}

// A Sebastian you can play now: not one drawn at the end of your last turn
// (those wait until your next turn, p. 10).
function holdsSebastian(state: RivalsGame, pid: PlayerId): boolean {
  return state.rivals.principalities[pid]!.hand.some((c) => c.cardId === 'sebastian' && !c.fresh);
}

function buildingsOf(p: RivalsPrincipality): RivalsSiteRef[] {
  return placedCardsOf(p)
    .filter((x) => isRivalsBuilding(x.def))
    .map((x) => ({ settlementIndex: x.settlementIndex, slot: x.slot }));
}

// Feud (p. 20): the Strength Advantage holder names 3 of the opponent's
// buildings (all of them when there are 3 or fewer); the opponent loses one.
function feudDecision(state: RivalsGame, holder: PlayerId, victimId: PlayerId): RivalsPending | null {
  const buildings = buildingsOf(state.rivals.principalities[victimId]!);
  if (buildings.length === 0) return null;
  if (buildings.length <= 3) return { kind: 'loseCard', playerId: victimId, reason: 'feud', options: buildings };
  return { kind: 'feudSelect', playerId: holder, victimId };
}

function fraternalFeudsDecision(state: RivalsGame, holder: PlayerId, victimId: PlayerId): RivalsPending | null {
  if (state.rivals.principalities[victimId]!.hand.length === 0) return null;
  return { kind: 'handPick', playerId: holder, victimId, reason: 'fraternalFeuds' };
}

function resolveEventCard(state: RivalsGame, rollerId: PlayerId, events: RivalsLogEvent[]): RivalsGame {
  let next = state;
  let deck = [...next.rivals.eventDeck];
  let rng = next.rngState;
  if (deck.length === 0) [deck, rng] = buildRivalsEventDeck(next.rivals.scenarioId, rng);
  let cardId = deck.pop()!;
  if (cardId === 'yule') {
    events.push({ kind: 'eventCard', playerId: rollerId, text: 'Event card: Yule — the event deck is rebuilt' });
    [deck, rng] = buildRivalsEventDeck(next.rivals.scenarioId, rng);
    cardId = deck.pop()!;
  }
  // A resolved event card goes to the bottom of the deck.
  deck.unshift(cardId);
  next = patchRivals({ ...next, rngState: rng }, (r) => ({ ...r, eventDeck: deck, lastEventCard: cardId }));
  events.push({ kind: 'eventCard', playerId: rollerId, text: `Event card: ${RIVALS_EVENT_NAMES[cardId] ?? cardId}` });

  const order = inTurnOrder(next);
  switch (cardId) {
    case 'invention': {
      // 1 resource of choice per building with a progress point, at most 2.
      return enqueue(
        next,
        compact(
          order.map((pid) => {
            const n = placedCardsOf(next.rivals.principalities[pid]!).filter((x) => (x.def.progress ?? 0) > 0).length;
            return n > 0 ? resourceChoice(next, pid, 'invention', Math.min(2, n)) : null;
          }),
        ),
      );
    }
    case 'yearOfPlenty': {
      for (const pid of next.playerOrder) {
        next = patchPrincipality(next, pid, (p) => {
          const top = new Map<number, number>();
          const bottom = new Map<number, number>();
          p.settlements.forEach((s, i) => {
            for (const slot of SLOTS) {
              const id = s.slots[slot]?.cardId;
              if (id !== 'storehouse' && id !== 'abbey') continue;
              const map = slot === 'above' || slot === 'above2' ? top : bottom;
              map.set(i, (map.get(i) ?? 0) + 1);
              map.set(i + 1, (map.get(i + 1) ?? 0) + 1);
            }
          });
          const grow = (regs: RivalsRegion[], map: Map<number, number>) =>
            regs.map((reg, idx) => ({ ...reg, stored: Math.min(3, reg.stored + (map.get(idx) ?? 0)) }));
          return { ...p, topRegions: grow(p.topRegions, top), bottomRegions: grow(p.bottomRegions, bottom) };
        });
      }
      return next;
    }
    case 'tradeShipsRace': {
      const ships = Object.fromEntries(order.map((pid) => [pid, tradeShipCount(next.rivals.principalities[pid]!)]));
      const best = Math.max(...Object.values(ships));
      if (best <= 0) return next;
      return enqueue(next, compact(order.filter((pid) => ships[pid] === best).map((pid) => resourceChoice(next, pid, 'tradeShipsRace', 1))));
    }
    case 'travelingMerchant':
      return enqueue(
        next,
        compact(order.map((pid) => resourceChoice(next, pid, 'travelingMerchant', 2, { min: 0, goldEach: true }))),
      );
    case 'giftForThePrince': {
      for (const pid of next.playerOrder) {
        const n = placedCardsOf(next.rivals.principalities[pid]!).filter((x) => isRivalsUnit(x.def) && (x.def.strength ?? 0) >= 1).length;
        if (n > 0) next = patchPrincipality(next, pid, (pr) => gainRivalsResource(pr, 'gold', n)[0]);
      }
      return next;
    }
    case 'feud':
    case 'fraternalFeuds': {
      const holder = next.rivals.strengthHolder;
      if (!holder) return next;
      const victimId = opponentOf(next, holder);
      if (holdsSebastian(next, victimId)) {
        return enqueue(next, [{ kind: 'sebastian', playerId: victimId, event: cardId }]);
      }
      const d = cardId === 'feud' ? feudDecision(next, holder, victimId) : fraternalFeudsDecision(next, holder, victimId);
      return enqueue(next, compact([d]));
    }
    case 'riots':
      return enqueue(
        next,
        compact(
          order.map((pid) => {
            const d = riotsDecision(next, pid);
            if (!d) return null;
            return holdsSebastian(next, pid) ? ({ kind: 'sebastian', playerId: pid, event: 'riots' } as const) : d;
          }),
        ),
      );
    case 'plague': {
      // Every region bordering a city loses 1 (once, even beside 2 cities),
      // except those bordering a city with a Bath House; each Pharmacy then
      // pays 1 resource of choice.
      const pharmacies: RivalsPending[] = [];
      for (const pid of order) {
        next = patchPrincipality(next, pid, (p) => {
          const loseTop = new Set<number>();
          const loseBottom = new Set<number>();
          const safeTop = new Set<number>();
          const safeBottom = new Set<number>();
          p.settlements.forEach((s, i) => {
            if (!s.isCity) return;
            const bath = Object.values(s.slots).some((pl) => pl?.cardId === 'bathHouse');
            for (const idx of [i, i + 1]) {
              (bath ? safeTop : loseTop).add(idx);
              (bath ? safeBottom : loseBottom).add(idx);
            }
          });
          return {
            ...p,
            topRegions: p.topRegions.map((reg, idx) =>
              loseTop.has(idx) && !safeTop.has(idx) ? { ...reg, stored: Math.max(0, reg.stored - 1) } : reg,
            ),
            bottomRegions: p.bottomRegions.map((reg, idx) =>
              loseBottom.has(idx) && !safeBottom.has(idx) ? { ...reg, stored: Math.max(0, reg.stored - 1) } : reg,
            ),
          };
        });
        const n = countPrincipalityCard(next.rivals.principalities[pid]!, 'pharmacy');
        const c = n > 0 ? resourceChoice(next, pid, 'pharmacy', n) : null;
        if (c) pharmacies.push(c);
      }
      return enqueue(next, pharmacies);
    }
    default:
      return next;
  }
}

function handleRivalsRollDice(state: GameState, action: RollDiceAction): GameState {
  if (!isRivals(state)) throw new Error('Not a Rivals for Catan game');
  if (state.phase !== 'rollOrPlayKnight') throw new Error(`Cannot roll dice in phase ${state.phase}`);
  if (action.playerId !== currentPlayerId(state)) throw new Error('Not your turn');

  let rng = state.rngState;
  let prodDie: number;
  if (state.rivals.forcedProductionDie !== undefined) prodDie = state.rivals.forcedProductionDie;
  else [prodDie, rng] = rollDie(rng);
  let faceIdx: number;
  [faceIdx, rng] = rngInt(rng, RIVALS_EVENT_DIE_FACES.length);
  const eventDie: RivalsEventDieFace = state.rivals.forcedCelebration ? 'celebration' : RIVALS_EVENT_DIE_FACES[faceIdx]!;
  const reiner = !!state.rivals.forcedCelebration;
  const events: RivalsLogEvent[] = [{ kind: 'roll', playerId: action.playerId, text: `rolled ${prodDie} · ${RIVALS_EVENT_DIE_LABEL[eventDie]}` }];

  // Decisions raised below resume in the Action phase.
  let next: RivalsGame = patchRivals(
    {
      ...state,
      phase: 'main',
      rngState: rng,
      hasRolledThisTurn: true,
      lastRoll: { dice: [prodDie, faceIdx + 1], total: prodDie, player: action.playerId },
    },
    (r) => ({ ...r, productionDie: prodDie, eventDie, forcedProductionDie: undefined, forcedCelebration: undefined }),
  );

  // The red Brigand Attack comes before production; black symbols after it.
  if (eventDie === 'brigand') {
    next = resolveBrigandAttack(next, events);
    next = resolveProduction(next, prodDie);
  } else {
    next = resolveProduction(next, prodDie);
    const order = inTurnOrder(next);
    if (eventDie === 'trade') {
      const holder = next.rivals.tradeHolder;
      if (holder) {
        const money = hasPrincipalityCard(next.rivals.principalities[holder]!, 'moneylender');
        const c = resourceChoice(next, holder, money ? 'moneylender' : 'trade', money ? 2 : 1, {
          fromPlayer: opponentOf(next, holder),
          ...(money ? { min: 0 } : {}),
        });
        next = enqueue(next, compact([c]));
      }
    } else if (eventDie === 'celebration') {
      // The most skill points take 1 resource of choice; on a tie both do.
      // Reiner the Herald: the roller always gets 1 more.
      const skill = Object.fromEntries(order.map((pid) => [pid, skillPoints(next.rivals.principalities[pid]!)]));
      const best = Math.max(...Object.values(skill));
      const winners = order.filter((pid) => skill[pid] === best);
      next = enqueue(
        next,
        compact(
          order.map((pid) => {
            const n = (winners.includes(pid) ? 1 : 0) + (reiner && pid === action.playerId ? 1 : 0);
            return n > 0 ? resourceChoice(next, pid, reiner && pid === action.playerId ? 'reiner' : 'celebration', n) : null;
          }),
        ),
      );
    } else if (eventDie === 'plentifulHarvest') {
      for (const pid of next.playerOrder) {
        const p = next.rivals.principalities[pid]!;
        const gold = countPrincipalityCard(p, 'tollBridge') * 2 + countPrincipalityCard(p, 'pirateShip');
        if (gold > 0) next = patchPrincipality(next, pid, (pr) => gainRivalsResource(pr, 'gold', gold)[0]);
      }
      next = enqueue(next, compact(order.map((pid) => resourceChoice(next, pid, 'plentifulHarvest', 1))));
    } else if (eventDie === 'eventCard') {
      next = resolveEventCard(next, action.playerId, events);
    }
  }
  return pushRivalsEvents(next, events);
}

// ---------------------------------------------------------------------------
// Answering a decision
// ---------------------------------------------------------------------------

const REASON_LABEL: Record<RivalsResourceReason, string> = {
  trade: 'Trade',
  moneylender: 'Moneylender',
  celebration: 'Celebration',
  reiner: 'Celebration (Reiner)',
  plentifulHarvest: 'Plentiful Harvest',
  tradeShipsRace: 'Trade Ships Race',
  invention: 'Invention',
  travelingMerchant: 'Traveling Merchant',
  pharmacy: 'Pharmacy',
  irmgard: 'Irmgard',
  marketplace: 'Marketplace',
};

function sameSite(a: RivalsSiteRef, b: RivalsSiteRef): boolean {
  return a.settlementIndex === b.settlementIndex && a.slot === b.slot;
}

function handleRivalsChoose(state: GameState, action: RivalsChooseAction): GameState {
  if (!isRivals(state)) throw new Error('Not a Rivals for Catan game');
  const head = state.rivals.pending[0];
  if (!head) throw new Error('No decision is pending');
  if (action.playerId !== head.playerId) throw new Error('This decision is not yours');
  const pid = head.playerId;
  let next: RivalsGame = state;
  const events: RivalsLogEvent[] = [];

  switch (head.kind) {
    case 'resources': {
      const picks = action.resources ?? [];
      if (picks.length < head.min || picks.length > head.count) {
        throw new Error(`Choose ${head.min === head.count ? head.count : `${head.min}-${head.count}`} resource(s)`);
      }
      if (head.allowed && picks.some((r) => !head.allowed!.includes(r))) throw new Error('That resource is not on offer');
      next = popDecision(next);
      if (head.fromPlayer) {
        if (!holds(rivalsResourcesOf(next.rivals.principalities[head.fromPlayer]!), picks)) {
          throw new Error('Your opponent does not have those resources');
        }
        let moved: RivalsResource[];
        [next, moved] = transfer(next, head.fromPlayer, pid, picks);
        if (moved.length < picks.length) throw new Error('You can only take resources you can store');
      } else {
        if (head.goldEach) {
          if (rivalsResourcesOf(next.rivals.principalities[pid]!).gold < picks.length) throw new Error('Pay 1 gold per resource');
          next = patchPrincipality(next, pid, (pr) => payRivalsResources(pr, { gold: picks.length }));
        }
        next = gainEach(next, pid, picks);
      }
      events.push({ kind: 'choice', playerId: pid, text: `${REASON_LABEL[head.reason]}: took ${namesOf(picks)}` });
      break;
    }
    case 'loseCard': {
      if (action.payGold) {
        if (!head.payGold) throw new Error('You cannot pay gold here');
        next = popDecision(next);
        next = patchPrincipality(next, pid, (pr) => payRivalsResources(pr, { gold: head.payGold! }));
        events.push({ kind: 'choice', playerId: pid, text: `Riots: paid ${head.payGold} gold` });
        break;
      }
      const site = action.site;
      if (!site || !head.options.some((o) => sameSite(o, site))) throw new Error('Pick one of the offered cards');
      const name = RIVALS_CARDS[next.rivals.principalities[pid]!.settlements[site.settlementIndex]!.slots[site.slot]!.cardId]?.name;
      next = popDecision(next);
      next = sendPlacedCardAway(next, pid, site, head.toDiscard ? 'discard' : 'stack', true);
      events.push({ kind: 'choice', playerId: pid, text: `lost ${name ?? 'a card'} (${head.reason})` });
      break;
    }
    case 'feudSelect': {
      const victim = next.rivals.principalities[head.victimId]!;
      const all = buildingsOf(victim);
      const sites = action.sites ?? [];
      const want = Math.min(3, all.length);
      const distinct = sites.filter((s, i) => sites.findIndex((t) => sameSite(s, t)) === i);
      if (distinct.length !== want || !distinct.every((s) => all.some((b) => sameSite(b, s)))) {
        throw new Error(`Name ${want} of your opponent's buildings`);
      }
      next = popDecision(next);
      next = enqueue(next, [{ kind: 'loseCard', playerId: head.victimId, reason: 'feud', options: distinct }], true);
      break;
    }
    case 'handPick': {
      const victim = next.rivals.principalities[head.victimId]!;
      const idx = action.handIndices ?? [];
      const valid = idx.every((i, k) => i >= 0 && i < victim.hand.length && idx.indexOf(i) === k);
      if (!valid) throw new Error('Pick cards from the hand');
      if (head.reason === 'traitor') {
        if (idx.length > 1) throw new Error('Traitor takes at most 1 card');
        next = popDecision(next);
        if (idx.length === 1) {
          const { fresh: _f, ...card } = victim.hand[idx[0]!]!; // a stolen card may be played at once
          next = patchPrincipality(next, head.victimId, (pr) => ({ ...pr, hand: pr.hand.filter((_, i) => i !== idx[0]) }));
          next = patchPrincipality(next, pid, (pr) => ({ ...pr, hand: [...pr.hand, card] }));
          events.push({ kind: 'choice', playerId: pid, text: 'Traitor: took a card' });
        } else {
          events.push({ kind: 'choice', playerId: pid, text: 'Traitor: took no card' });
        }
        break;
      }
      // Fraternal Feuds: 2 cards under draw stacks with matching backs.
      const want = Math.min(2, victim.hand.length);
      const stacks = action.stackIds ?? [];
      if (idx.length !== want || stacks.length !== want) throw new Error(`Pick ${want} card(s) and a draw stack for each`);
      const cards = idx.map((i) => victim.hand[i]!);
      next = popDecision(next);
      next = patchPrincipality(next, head.victimId, (pr) => ({ ...pr, hand: pr.hand.filter((_, i) => !idx.includes(i)) }));
      cards.forEach((c, k) => {
        next = putUnderStack(next, c, stacks[k]);
      });
      // Hit on their own turn, the victim doesn't replenish at its end
      // ("may not replenish until the end of their next turn").
      if (head.victimId === currentPlayerId(next)) {
        next = patchRivals(next, (r) => ({ ...r, skipReplenishFor: head.victimId }));
      }
      events.push({ kind: 'choice', playerId: pid, text: `Fraternal Feuds: put ${want} of the opponent's cards under ${stacks.map(stackName(next)).join(' / ')}` });
      break;
    }
    case 'sebastian': {
      next = popDecision(next);
      if (action.use) {
        const hand = next.rivals.principalities[pid]!.hand;
        const i = hand.findIndex((c) => c.cardId === 'sebastian' && !c.fresh);
        if (i < 0) throw new Error('You do not hold Sebastian');
        const card = hand[i]!;
        next = patchPrincipality(next, pid, (pr) => ({ ...pr, hand: pr.hand.filter((_, k) => k !== i) }));
        next = toDiscard(next, card);
        events.push({ kind: 'choice', playerId: pid, text: `played Sebastian: ${RIVALS_EVENT_NAMES[head.event]} does not apply` });
        break;
      }
      const holder = next.rivals.strengthHolder;
      const d =
        head.event === 'riots'
          ? riotsDecision(next, pid)
          : holder && holder !== pid
            ? head.event === 'feud'
              ? feudDecision(next, holder, pid)
              : fraternalFeudsDecision(next, holder, pid)
            : null;
      next = enqueue(next, compact([d]), true);
      break;
    }
    case 'startingHand': {
      const stack = next.rivals.drawStacks.find((st) => st.id === action.stackId);
      if (!stack || stack.set !== 'basic') throw new Error('Choose a Basic Set draw stack');
      const idx = action.cardIndices ?? [];
      const want = Math.min(3, stack.cards.length);
      if (idx.length !== want || !idx.every((i, k) => i >= 0 && i < stack.cards.length && idx.indexOf(i) === k)) {
        throw new Error(`Pick ${want} cards from the stack`);
      }
      const taken = idx.map((i) => ({ cardId: stack.cards[i]!, set: 'basic' as const }));
      next = patchRivals(next, (r) => ({
        ...r,
        drawStacks: r.drawStacks.map((st) => (st.id === stack.id ? { ...st, cards: st.cards.filter((_, i) => !idx.includes(i)) } : st)),
      }));
      next = patchPrincipality(next, pid, (pr) => ({ ...pr, hand: [...pr.hand, ...taken] }));
      next = popDecision(next);
      events.push({ kind: 'choice', playerId: pid, text: `chose 3 starting cards from the ${rivalsStackLabel(stack)}` });
      break;
    }
    case 'arrangeRegions': {
      if (action.top || action.bottom) {
        const p = next.rivals.principalities[pid]!;
        const all = [...p.topRegions, ...p.bottomRegions];
        const top = action.top ?? [];
        const bottom = action.bottom ?? [];
        const ids = [...top, ...bottom];
        if (top.length !== p.topRegions.length || bottom.length !== p.bottomRegions.length || new Set(ids).size !== all.length || !ids.every((id) => all.some((r) => r.id === id))) {
          throw new Error('Rearrange your own regions: every one of them, each once');
        }
        const byId = (id: string) => all.find((r) => r.id === id)!;
        next = patchPrincipality(next, pid, (pr) => ({ ...pr, topRegions: top.map(byId), bottomRegions: bottom.map(byId) }));
        events.push({ kind: 'choice', playerId: pid, text: 'rearranged their regions' });
      }
      next = popDecision(next);
      break;
    }
    case 'placeRegions': {
      next = popDecision(next);
      if (action.use) {
        const i = head.regionIndex;
        next = patchPrincipality(next, pid, (pr) => {
          const top = pr.topRegions[i];
          const bottom = pr.bottomRegions[i];
          if (!top || !bottom) throw new Error('No new regions to place');
          // Swap the two cards (each row keeps its region id, for stable UI keys).
          const topRegions = pr.topRegions.map((reg, k) => (k === i ? { ...bottom, id: top.id } : reg));
          const bottomRegions = pr.bottomRegions.map((reg, k) => (k === i ? { ...top, id: bottom.id } : reg));
          return { ...pr, topRegions, bottomRegions };
        });
        events.push({ kind: 'choice', playerId: pid, text: 'placed the new regions the other way round' });
      }
      break;
    }
  }
  return pushRivalsEvents(next, events);
}

// ---------------------------------------------------------------------------
// The Action phase
// ---------------------------------------------------------------------------

function assertActionPhase(state: RivalsGame, playerId: PlayerId): void {
  if (state.phase !== 'main') throw new Error('Do that in your Action phase');
  if (playerId !== currentPlayerId(state)) throw new Error('Not your turn');
}

function handleRivalsBuildCenter(state: GameState, action: RivalsBuildCenterAction): GameState {
  if (!isRivals(state)) throw new Error('Not a Rivals for Catan game');
  assertActionPhase(state, action.playerId);
  const p = state.rivals.principalities[action.playerId]!;
  const cost = RIVALS_CENTER_COSTS[action.kind];
  if (!canAffordRivals(p, cost)) throw new Error(`Cannot afford the ${action.kind}`);
  let next: RivalsGame = state;

  if (action.kind === 'road') {
    if (next.rivals.roadsLeft <= 0) throw new Error('No road cards left');
    const side = action.side ?? (!p.roadRight ? 'right' : 'left');
    if ((side === 'left' && p.roadLeft) || (side === 'right' && p.roadRight)) throw new Error(`There is already a road on the ${side}`);
    const paid = payRivalsResources(p, cost);
    next = patchPrincipality(next, action.playerId, () => ({
      ...paid,
      roadLeft: side === 'left' ? true : paid.roadLeft,
      roadRight: side === 'right' ? true : paid.roadRight,
    }));
    next = patchRivals(next, (r) => ({ ...r, roadsLeft: r.roadsLeft - 1 }));
    return pushRivalsEvents(next, [{ kind: 'buildCenter', playerId: action.playerId, text: 'built a road' }]);
  }

  if (action.kind === 'settlement') {
    if (next.rivals.settlementsLeft <= 0) throw new Error('No settlement cards left');
    const side = action.side ?? (p.roadRight ? 'right' : p.roadLeft ? 'left' : null);
    if (!side || (side === 'left' && !p.roadLeft) || (side === 'right' && !p.roadRight)) {
      throw new Error('A settlement goes at the open end of a road');
    }
    let deck = [...next.rivals.regionDeck];
    let rng = next.rngState;
    let hand = [...p.hand];
    let picked: Array<{ resource: RivalsResource; die: number }>;
    if (action.scoutPicks) {
      // Scout: 2 regions of your choice from the region stack, which is then reshuffled.
      const si = hand.findIndex((c) => c.cardId === 'scout');
      if (si < 0) throw new Error('You do not hold a Scout');
      const [a, b] = action.scoutPicks;
      if (a === b || !deck[a] || !deck[b]) throw new Error('Pick 2 different regions from the region stack');
      picked = [deck[a]!, deck[b]!];
      deck = deck.filter((_, i) => i !== a && i !== b);
      [deck, rng] = shuffle(rng, deck);
      next = toDiscard(next, hand[si]!);
      hand = hand.filter((_, i) => i !== si);
    } else {
      if (deck.length < 2) throw new Error('The region stack is empty');
      picked = [deck.pop()!, deck.pop()!];
    }
    if (action.swapRegions) picked = [picked[1]!, picked[0]!];
    const paid = payRivalsResources({ ...p, hand }, cost);
    const n = paid.settlements.length;
    const node = { id: `${action.playerId}-s${n}`, isCity: false, slots: {} };
    const newTop: RivalsRegion = { id: `${action.playerId}-rt${n + 1}`, resource: picked[0]!.resource, die: picked[0]!.die, stored: 0 };
    const newBot: RivalsRegion = { id: `${action.playerId}-rb${n + 1}`, resource: picked[1]!.resource, die: picked[1]!.die, stored: 0 };
    next = patchPrincipality({ ...next, rngState: rng }, action.playerId, () =>
      side === 'right'
        ? {
            ...paid,
            settlements: [...paid.settlements, node],
            topRegions: [...paid.topRegions, newTop],
            bottomRegions: [...paid.bottomRegions, newBot],
            roadRight: false,
          }
        : {
            // Building to the left shifts every site index by one.
            ...paid,
            settlements: [node, ...paid.settlements],
            topRegions: [newTop, ...paid.topRegions],
            bottomRegions: [newBot, ...paid.bottomRegions],
            roadLeft: false,
          },
    );
    next = patchRivals(next, (r) => ({ ...r, settlementsLeft: r.settlementsLeft - 1, regionDeck: deck }));
    // The drawn regions are face up: the player decides which goes above
    // and which below (p. 8). A Scout's picks are placed as chosen; two
    // regions of the same type would play the same either way.
    if (!action.scoutPicks && picked[0]!.resource !== picked[1]!.resource) {
      const regionIndex = side === 'right' ? n + 1 : 0;
      next = enqueue(next, [{ kind: 'placeRegions', playerId: action.playerId, regionIndex }]);
    }
    return pushRivalsEvents(next, [{ kind: 'buildCenter', playerId: action.playerId, text: 'built a settlement (+1 VP)' }]);
  }

  if (next.rivals.citiesLeft <= 0) throw new Error('No city cards left');
  const idx = action.settlementIndex ?? p.settlements.findIndex((s) => !s.isCity);
  if (idx < 0 || idx >= p.settlements.length || p.settlements[idx]!.isCity) throw new Error('Pick a settlement to upgrade');
  const paid = payRivalsResources(p, cost);
  next = patchPrincipality(next, action.playerId, () => ({
    ...paid,
    settlements: paid.settlements.map((s, i) => (i === idx ? { ...s, isCity: true } : s)),
  }));
  next = patchRivals(next, (r) => ({ ...r, citiesLeft: r.citiesLeft - 1 }));
  return pushRivalsEvents(next, [{ kind: 'buildCenter', playerId: action.playerId, text: 'built a city (+1 VP)' }]);
}

// Lookout Tower (1-2) / Heinrich the Sentinel (3-5) against Archer, Arsonist
// and Traitor: one die roll for both.
function attackBlockedByDefense(state: RivalsGame, victimId: PlayerId): [RivalsGame, boolean] {
  const victim = state.rivals.principalities[victimId]!;
  const tower = hasPrincipalityCard(victim, 'lookoutTower');
  const heinrich = hasPrincipalityCard(victim, 'heinrich');
  if (!tower && !heinrich) return [state, false];
  const [die, rng] = rollDie(state.rngState);
  return [{ ...state, rngState: rng }, (tower && die <= 2) || (heinrich && die >= 3 && die <= 5)];
}

// Why `def` can't be played right now (requirements on you and your
// opponent, p. 16), or null.
export function rivalsRequirementIssue(state: RivalsGame, playerId: PlayerId, def: RivalsCardDef): string | null {
  const p = state.rivals.principalities[playerId]!;
  const oppId = opponentOf(state, playerId);
  const opp = state.rivals.principalities[oppId]!;
  const oppRes = rivalsResourcesOf(opp);
  const oppTotal = RIVALS_RESOURCES.reduce((s, r) => s + oppRes[r], 0);
  if (def.requiresBuilding && !def.requiresBuilding.some((b) => hasPrincipalityCard(p, b))) {
    return `Requires ${def.requiresBuilding.map((b) => RIVALS_CARDS[b]?.name ?? b).join(' or ')}`;
  }
  if (def.requiresStrengthAdvantage && state.rivals.strengthHolder !== playerId) return 'Requires the Strength Advantage';
  if (def.requiresCommerceOrCity && commercePoints(p) < 3 && !p.settlements.some((s) => s.isCity)) {
    return 'Requires 3 commerce points or a city';
  }
  if (def.requiresProgressPoints && placedCardsOf(p).reduce((n, x) => n + (x.def.progress ?? 0), 0) < def.requiresProgressPoints) {
    return `Requires ${def.requiresProgressPoints} progress points`;
  }
  if (def.requiresHero && !placedCardsOf(p).some((x) => x.def.kind === 'unitHero' && (x.def.strength ?? 0) >= 1)) {
    return 'Requires a hero with at least 1 strength point';
  }
  const myVp = calculateVictoryPoints(state, playerId, true);
  const oppVp = calculateVictoryPoints(state, oppId, true);
  switch (def.id) {
    case 'scout':
      return 'Play the Scout when you build a settlement';
    case 'sebastian':
      return 'Play Sebastian when Riots, Feud or Fraternal Feuds is revealed';
    case 'brigitta':
    case 'reiner':
      return state.phase === 'rollOrPlayKnight' ? null : 'Play this card before rolling the dice';
    case 'goldsmith':
      return rivalsResourcesOf(p).gold >= 3 ? null : 'Requires 3 gold';
    case 'merchantCaravan':
      return RIVALS_RESOURCES.reduce((s, r) => s + rivalsResourcesOf(p)[r], 0) >= 2 ? null : 'Requires 2 resources';
    case 'gudrun':
      return countPrincipalityCard(p, 'pirateShip') > 0 && oppRes.gold > 0 ? null : 'Requires a Pirate Ship and an opponent with gold';
    case 'merchant':
    case 'tradeMaster':
      return oppTotal > 0 ? null : 'Your opponent has no resources';
    case 'voyageOfPlunder':
      // Not allowed when none of the opponent's resources fit in your regions (p. 24).
      return RIVALS_RESOURCES.some((r) => oppRes[r] > 0 && storageRoom(p, r) > 0)
        ? null
        : 'None of your opponent’s resources would fit in your regions';
    case 'archer':
      return placedCardsOf(opp).some((x) => isRivalsUnit(x.def) && (x.def.strength ?? 0) >= 1)
        ? null
        : 'Your opponent has no unit with strength points';
    case 'arsonist':
      return arsonistTargets(opp).length > 0 ? null : 'Your opponent has no unprotected building';
    case 'traitor':
      return opp.hand.length > 0 ? null : 'Your opponent has no cards in hand';
    case 'guido':
    case 'gustav': {
      const building = def.id === 'guido' ? 'townHall' : 'library';
      if (!hasPrincipalityCard(p, building) && myVp >= oppVp) {
        return `Requires ${RIVALS_CARDS[building]!.name} or fewer victory points than your opponent`;
      }
      return state.rivals.discardPile.length > 0 ? null : 'The discard pile is empty';
    }
    default:
      return null;
  }
}

function arsonistTargets(opp: RivalsPrincipality): RivalsSiteRef[] {
  return placedCardsOf(opp)
    .filter((x) => {
      if (!isRivalsBuilding(x.def)) return false;
      const node = opp.settlements[x.settlementIndex]!;
      return !Object.values(node.slots).some((pl) => pl?.cardId === 'fireBrigade');
    })
    .map((x) => ({ settlementIndex: x.settlementIndex, slot: x.slot }));
}

function handleRivalsPlayCard(state: GameState, action: RivalsPlayCardAction): GameState {
  if (!isRivals(state)) throw new Error('Not a Rivals for Catan game');
  if (action.playerId !== currentPlayerId(state)) throw new Error('Not your turn');
  if (state.phase !== 'main' && state.phase !== 'rollOrPlayKnight') throw new Error(`Cannot play cards in phase ${state.phase}`);
  const def = RIVALS_CARDS[action.cardId];
  if (!def) throw new Error(`Unknown card: ${action.cardId}`);
  if (state.phase === 'rollOrPlayKnight' && def.id !== 'brigitta' && def.id !== 'reiner') {
    throw new Error('Roll the dice first');
  }
  const pid = action.playerId;
  const p = state.rivals.principalities[pid]!;
  const oppId = opponentOf(state, pid);
  const opp = state.rivals.principalities[oppId]!;

  const fromFaceUp = !!action.fromFaceUp;
  const handIdx = fromFaceUp ? -1 : p.hand.findIndex((c) => c.cardId === action.cardId);
  if (fromFaceUp ? !state.rivals.faceUpStack.includes(action.cardId) : handIdx < 0) {
    throw new Error(fromFaceUp ? `${def.name} is not in the face-up stack` : `You do not hold ${def.name}`);
  }
  const ref: RivalsCardRef = fromFaceUp
    ? { cardId: def.id, set: state.rivals.scenarioId as RivalsThemeSet }
    : p.hand[handIdx]!;
  const issue = rivalsRequirementIssue(state, pid, def);
  if (issue) throw new Error(`${def.name}: ${issue}`);

  const takeFromSource = (s: RivalsGame): RivalsGame =>
    fromFaceUp
      ? patchRivals(s, (r) => {
          const i = r.faceUpStack.indexOf(def.id);
          return { ...r, faceUpStack: r.faceUpStack.filter((_, k) => k !== i) };
        })
      : patchPrincipality(s, pid, (pr) => ({ ...pr, hand: pr.hand.filter((_, i) => i !== handIdx) }));
  const log = (s: RivalsGame, text: string, extra: RivalsLogEvent[] = []): RivalsGame =>
    pushRivalsEvents(s, [{ kind: 'playCard', playerId: pid, text }, ...extra]);

  // --- Region expansion (Gold Cache): above or below any region.
  if (def.kind === 'regionExpansion') {
    const row = action.regionRow ?? 'top';
    const rIdx = action.regionIndex ?? 0;
    const regs = row === 'top' ? p.topRegions : p.bottomRegions;
    if (!regs[rIdx] || regs[rIdx]!.goldCache !== undefined) throw new Error('Pick a region without a Gold Cache');
    if (!canAffordRivals(p, def.cost)) throw new Error(`Cannot afford ${def.name}`);
    let next = takeFromSource(state);
    next = patchPrincipality(next, pid, (pr) => {
      const paid = payRivalsResources(pr, def.cost);
      const place = (list: RivalsRegion[]) => list.map((reg, i) => (i === rIdx ? { ...reg, goldCache: 0 } : reg));
      return { ...paid, topRegions: row === 'top' ? place(paid.topRegions) : paid.topRegions, bottomRegions: row === 'bottom' ? place(paid.bottomRegions) : paid.bottomRegions };
    });
    return log(next, `built ${def.name}`);
  }

  // --- Settlement/city and city expansions (buildings and units).
  if (def.kind !== 'action') {
    const cost = effectiveCardCost(p, def, action.giveResources?.[0]);
    if (!canAffordRivals(p, cost)) throw new Error(`Cannot afford ${def.name}`);
    const legal = legalSlotsForCard(p, def);
    if (legal.length === 0) throw new Error(`No building site for ${def.name}`);
    const chosen =
      action.settlementIndex !== undefined && action.slot !== undefined
        ? legal.find((l) => l.settlementIndex === action.settlementIndex && l.slot === action.slot)
        : legal[0];
    if (!chosen) throw new Error(`${def.name} can't go on that building site`);
    if ((def.id === 'stapleHouse' || def.id === 'fairgrounds') && action.resources && action.resources.length !== 2) {
      throw new Error('Choose 2 resources');
    }
    let next = takeFromSource(state);
    next = patchPrincipality(next, pid, (pr) => {
      const paid = payRivalsResources(pr, cost);
      return {
        ...paid,
        settlements: paid.settlements.map((s, idx) => {
          if (idx !== chosen.settlementIndex) return s;
          const prev = s.slots[chosen.slot];
          return {
            ...s,
            slots: {
              ...s.slots,
              [chosen.slot]: {
                cardId: def.id,
                set: ref.set,
                ...(fromFaceUp ? { fromFaceUp: true } : {}),
                ...(def.id === 'townHall' && prev ? { underneath: prev.cardId } : {}),
              },
            },
          };
        }),
      };
    });
    next = refreshRivalsAdvantages(next);

    // On-build effects (resources come after the cost is paid).
    const picksOr = (fallback: RivalsResource[]) => action.resources?.slice(0, 2) ?? fallback;
    if (def.id === 'pirateShip') {
      // The opponent sinks one trade ship of their choice.
      const ships = placedCardsOf(opp)
        .filter((x) => x.def.kind === 'unitTradeShip')
        .map((x) => ({ settlementIndex: x.settlementIndex, slot: x.slot }));
      if (ships.length === 1) next = sendPlacedCardAway(next, oppId, ships[0]!, 'discard', true);
      else if (ships.length > 1) next = enqueue(next, [{ kind: 'loseCard', playerId: oppId, reason: 'pirateShip', options: ships, toDiscard: true }]);
    } else if (def.id === 'stapleHouse') {
      next = gainEach(next, pid, picksOr(['ore', 'wheat']));
    } else if (def.id === 'fairgrounds') {
      if (skillPoints(next.rivals.principalities[pid]!) > skillPoints(next.rivals.principalities[oppId]!)) {
        next = gainEach(next, pid, picksOr(['ore', 'wheat']));
      }
    } else if (def.id === 'titheBarn') {
      const res: RivalsResource = action.resources?.[0] === 'sheep' ? 'sheep' : 'wheat';
      const heroes = heroCount(next.rivals.principalities[pid]!);
      if (heroes > 0) next = patchPrincipality(next, pid, (pr) => gainRivalsResource(pr, res, heroes)[0]);
    } else if (def.id === 'library' && action.libraryPick) {
      // Choose 1 card from a draw stack.
      const { stackId, index } = action.libraryPick;
      const stack = next.rivals.drawStacks.find((st) => st.id === stackId);
      const cardId = stack?.cards[index];
      if (!stack || !cardId) throw new Error('Pick a card from a draw stack');
      next = patchRivals(next, (r) => ({
        ...r,
        drawStacks: r.drawStacks.map((st) => (st.id === stackId ? { ...st, cards: st.cards.filter((_, i) => i !== index) } : st)),
      }));
      next = patchPrincipality(next, pid, (pr) => ({ ...pr, hand: [...pr.hand, { cardId, set: stack.set }] }));
    }
    return log(next, `built ${def.name}`);
  }

  // --- Action cards: resolve, then onto the discard pile.
  const pileBefore = state.rivals.discardPile;
  let next = toDiscard(takeFromSource(state), ref);
  const oppRes = rivalsResourcesOf(opp);
  switch (def.id) {
    case 'brigitta': {
      if (!action.die || action.die < 1 || action.die > 6) throw new Error('Choose the production die result (1-6)');
      next = patchRivals(next, (r) => ({ ...r, forcedProductionDie: action.die }));
      break;
    }
    case 'reiner':
      next = patchRivals(next, (r) => ({ ...r, forcedCelebration: true }));
      break;
    case 'goldsmith': {
      const picks = action.resources ?? [];
      if (picks.length !== 2) throw new Error('Choose 2 resources');
      next = patchPrincipality(next, pid, (pr) => payRivalsResources(pr, { gold: 3 }));
      next = gainEach(next, pid, picks);
      break;
    }
    case 'merchantCaravan': {
      const give = action.giveResources ?? [];
      const take = action.resources ?? [];
      if (give.length !== 2 || take.length !== 2) throw new Error('Discard exactly 2 resources and take 2');
      if (!holds(rivalsResourcesOf(p), give)) throw new Error('You do not have those resources');
      for (const g of give) next = patchPrincipality(next, pid, (pr) => payRivalsResources(pr, { [g]: 1 }));
      next = gainEach(next, pid, take);
      break;
    }
    case 'relocation':
      next = applyRelocation(next, pid, action);
      break;
    case 'brigands': {
      // 1-3 of one type, no more than fits in one of your regions.
      const type = action.resources?.[0];
      const count = action.count ?? 1;
      if (!type) throw new Error('Choose the resource you demand');
      if (count < 1 || count > 3) throw new Error('Demand 1, 2 or 3');
      if (count > largestRegionRoom(p, type)) throw new Error('You may not demand more than you can store in 1 of your regions');
      next = transfer(next, oppId, pid, Array<RivalsResource>(count).fill(type))[0];
      break;
    }
    case 'gudrun': {
      const count = action.count ?? 2 * countPrincipalityCard(p, 'pirateShip');
      if (count < 1 || count > 2 * countPrincipalityCard(p, 'pirateShip')) throw new Error('Up to 2 gold per Pirate Ship');
      next = transfer(next, oppId, pid, Array<RivalsResource>(count).fill('gold'))[0];
      break;
    }
    case 'merchant':
    case 'tradeMaster':
    case 'voyageOfPlunder': {
      const demand = action.resources ?? [];
      const max = def.id === 'voyageOfPlunder' ? (calculateVictoryPoints(state, oppId, true) > calculateVictoryPoints(state, pid, true) ? 2 : 1) : 2;
      if (demand.length < 1 || demand.length > max) throw new Error(`Demand 1${max > 1 ? ` or ${max}` : ''} resource(s)`);
      if (!holds(oppRes, demand)) throw new Error('Your opponent does not have those resources');
      next = transfer(next, oppId, pid, demand)[0];
      if (def.id === 'merchant') {
        // Give 1 resource of your choice back (it may be one you just took).
        const back = action.giveResources?.[0];
        if (!back) throw new Error('Choose the resource you give back');
        if (rivalsResourcesOf(next.rivals.principalities[pid]!)[back] <= 0) throw new Error('You do not have that resource');
        next = patchPrincipality(next, pid, (pr) => payRivalsResources(pr, { [back]: 1 }));
        next = patchPrincipality(next, oppId, (pr) => gainRivalsResource(pr, back, 1)[0]);
      }
      break;
    }
    case 'archer':
    case 'arsonist':
    case 'traitor': {
      let blocked: boolean;
      [next, blocked] = attackBlockedByDefense(next, oppId);
      if (blocked) {
        return log(next, `played ${def.name}`, [{ kind: 'playCard', playerId: oppId, text: `fended off the ${def.name}` }]);
      }
      if (def.id === 'archer') {
        const units = placedCardsOf(opp)
          .filter((x) => isRivalsUnit(x.def) && (x.def.strength ?? 0) >= 1)
          .map((x) => ({ settlementIndex: x.settlementIndex, slot: x.slot }));
        if (units.length === 1) next = sendPlacedCardAway(next, oppId, units[0]!, 'stack', true);
        else next = enqueue(next, [{ kind: 'loseCard', playerId: oppId, reason: 'archer', options: units }]);
      } else if (def.id === 'arsonist') {
        const targets = arsonistTargets(opp);
        const target = action.targetSlot;
        if (!target || !targets.some((t) => sameSite(t, target))) throw new Error('Choose an unprotected building of your opponent');
        next = sendPlacedCardAway(next, oppId, target, 'stack', true);
      } else {
        next = enqueue(next, [{ kind: 'handPick', playerId: pid, victimId: oppId, reason: 'traitor' }]);
      }
      break;
    }
    case 'benjamin': {
      // Once more 1 resource from each region with this turn's number (no boosters).
      const die = next.rivals.productionDie;
      if (die !== null) {
        next = patchPrincipality(next, pid, (pr) => ({
          ...pr,
          topRegions: pr.topRegions.map((reg) => (reg.die === die ? { ...reg, stored: Math.min(3, reg.stored + 1) } : reg)),
          bottomRegions: pr.bottomRegions.map((reg) => (reg.die === die ? { ...reg, stored: Math.min(3, reg.stored + 1) } : reg)),
        }));
      }
      break;
    }
    case 'doctor': {
      const cities = p.settlements
        .map((s, i) => ({ s, i }))
        .filter(({ s }) => Object.values(s.slots).some((pl) => pl?.cardId === 'bathHouse'))
        .map(({ i }) => i);
      const city = action.bathCity ?? cities[0]!;
      if (!cities.includes(city)) throw new Error('Choose a city with your Bath House');
      next = patchPrincipality(next, pid, (pr) => {
        const grow = (regs: RivalsRegion[]) => regs.map((reg, idx) => (idx === city || idx === city + 1 ? { ...reg, stored: Math.min(3, reg.stored + 1) } : reg));
        return { ...pr, topRegions: grow(pr.topRegions), bottomRegions: grow(pr.bottomRegions) };
      });
      break;
    }
    case 'guido':
    case 'gustav': {
      // Choose 1 card from the discard pile (you may play it at once).
      const i = action.discardIndex ?? pileBefore.length - 1;
      const card = pileBefore[i];
      if (!card) throw new Error('Choose a card from the discard pile');
      next = patchRivals(next, (r) => ({ ...r, discardPile: [...pileBefore.filter((_, k) => k !== i), ref] }));
      next = patchPrincipality(next, pid, (pr) => ({ ...pr, hand: [...pr.hand, card] }));
      break;
    }
    case 'mineralMining':
      next = patchPrincipality(next, pid, (pr) => gainRivalsResource(pr, 'ore', 2)[0]);
      break;
    case 'threeFieldSystem':
      next = patchPrincipality(next, pid, (pr) => gainRivalsResource(pr, 'wheat', 2)[0]);
      break;
    default:
      break;
  }
  return log(next, `played ${def.name}`);
}

// Relocation (p. 18): swap 2 of your regions (with what they store) or 2 of
// your expansion cards; the placement rules still apply.
function applyRelocation(state: RivalsGame, pid: PlayerId, action: RivalsPlayCardAction): RivalsGame {
  if (action.swapRegions) {
    const [a, b] = action.swapRegions;
    return patchPrincipality(state, pid, (pr) => {
      const rows = { top: [...pr.topRegions], bottom: [...pr.bottomRegions] };
      const ra = rows[a.row][a.index];
      const rb = rows[b.row][b.index];
      if (!ra || !rb || ra === rb) throw new Error('Pick 2 of your regions');
      rows[a.row][a.index] = rb;
      rows[b.row][b.index] = ra;
      return { ...pr, topRegions: rows.top, bottomRegions: rows.bottom };
    });
  }
  const s1 = action.targetSlot;
  const s2 = action.secondSlot;
  if (!s1 || !s2 || sameSite(s1, s2)) throw new Error('Pick 2 of your regions or 2 of your expansion cards');
  return patchPrincipality(state, pid, (pr) => {
    const c1 = pr.settlements[s1.settlementIndex]?.slots[s1.slot];
    const c2 = pr.settlements[s2.settlementIndex]?.slots[s2.slot];
    if (!c1 || !c2) throw new Error('Pick 2 of your expansion cards');
    for (const [card, to] of [[c1, s2], [c2, s1]] as const) {
      if (RIVALS_CARDS[card.cardId]?.kind === 'cityBuilding' && !pr.settlements[to.settlementIndex]!.isCity) {
        throw new Error('A city expansion must stay next to a city');
      }
    }
    const settlements = pr.settlements.map((s) => ({ ...s, slots: { ...s.slots } }));
    settlements[s1.settlementIndex]!.slots[s1.slot] = c2;
    settlements[s2.settlementIndex]!.slots[s2.slot] = c1;
    return { ...pr, settlements };
  });
}

// Theme Games: remove one of your buildings or units to free its site
// (p. 15) — onto the discard pile, or back to the face-up stack.
function handleRivalsRemoveCard(state: GameState, action: RivalsRemoveCardAction): GameState {
  if (!isRivals(state)) throw new Error('Not a Rivals for Catan game');
  assertActionPhase(state, action.playerId);
  if (state.rivals.scenarioId === 'introductory') throw new Error('Removing cards is a Theme Game rule');
  const placed = state.rivals.principalities[action.playerId]!.settlements[action.settlementIndex]?.slots[action.slot];
  if (!placed) throw new Error('No card at that building site');
  const next = sendPlacedCardAway(state, action.playerId, { settlementIndex: action.settlementIndex, slot: action.slot }, 'discard', false);
  return pushRivalsEvents(next, [
    { kind: 'removeCard', playerId: action.playerId, text: `removed ${RIVALS_CARDS[placed.cardId]?.name ?? placed.cardId}` },
  ]);
}

function handleRivalsTrade(state: GameState, action: RivalsTradeAction): GameState {
  if (!isRivals(state)) throw new Error('Not a Rivals for Catan game');
  assertActionPhase(state, action.playerId);
  if (action.give === action.receive) throw new Error('Trade for a different resource');
  const p = state.rivals.principalities[action.playerId]!;
  let updated = p;
  if (action.mode === 'bank3to1') {
    if (!canAffordRivals(p, { [action.give]: 3 })) throw new Error(`Need 3 ${action.give}`);
    updated = payRivalsResources(p, { [action.give]: 3 });
  } else if (action.mode === 'ship2to1') {
    if (!placedCardsOf(p).some((x) => x.def.tradeShipResource === action.give)) throw new Error(`You have no ${action.give} ship`);
    if (!canAffordRivals(p, { [action.give]: 2 })) throw new Error(`Need 2 ${action.give}`);
    updated = payRivalsResources(p, { [action.give]: 2 });
  } else if (action.mode === 'largeShip2to1') {
    // 2 of the resource of the region left or right of the Large Trade Ship.
    const ship = placedCardsOf(p).find(
      (x) =>
        x.def.id === 'largeTradeShip' &&
        (action.settlementIndex === undefined || x.settlementIndex === action.settlementIndex) &&
        (action.slot === undefined || x.slot === action.slot),
    );
    if (!ship) throw new Error('You have no Large Trade Ship');
    const top = ship.slot === 'above' || ship.slot === 'above2';
    const regs = top ? p.topRegions : p.bottomRegions;
    const regIdx = action.regionSide === 'right' ? ship.settlementIndex + 1 : ship.settlementIndex;
    const reg = regs[regIdx];
    if (!reg || reg.resource !== action.give || reg.stored < 2) throw new Error('That neighboring region needs 2 of the resource');
    const nextRegs = regs.map((r, i) => (i === regIdx ? { ...r, stored: r.stored - 2 } : r));
    updated = top ? { ...p, topRegions: nextRegs } : { ...p, bottomRegions: nextRegs };
  } else {
    const mints = countPrincipalityCard(p, 'mint');
    if (mints <= 0 || state.rivals.mintsUsedThisTurn >= mints) throw new Error('No Mint left to use this turn');
    if (action.give !== 'gold' || !canAffordRivals(p, { gold: 1 })) throw new Error('A Mint trades 1 gold for 1 resource');
    updated = payRivalsResources(p, { gold: 1 });
  }
  const [afterGain, gained] = gainRivalsResource(updated, action.receive, 1);
  if (gained === 0) throw new Error(`No room to store ${action.receive}`);
  let next = patchPrincipality(state, action.playerId, () => afterGain);
  if (action.mode === 'mint1to1') next = patchRivals(next, (r) => ({ ...r, mintsUsedThisTurn: r.mintsUsedThisTurn + 1 }));
  return pushRivalsEvents(next, [{ kind: 'trade', playerId: action.playerId, text: `traded ${action.give} → ${action.receive}` }]);
}

// ---------------------------------------------------------------------------
// End of the turn: replenish, exchange, pass
// ---------------------------------------------------------------------------

function assertEndOfTurn(state: RivalsGame, playerId: PlayerId): void {
  if (state.phase !== 'rivalsEndOfTurn') throw new Error('Do that at the end of your turn');
  if (playerId !== currentPlayerId(state)) throw new Error('Not your turn');
}

// Can the player still draw towards their hand limit?
export function rivalsMustReplenish(state: RivalsGame, playerId: PlayerId): boolean {
  const p = state.rivals.principalities[playerId]!;
  if (state.rivals.skipReplenishFor === playerId) return false;
  return p.hand.length < handLimit(p) && state.rivals.drawStacks.some((st) => st.cards.length > 0);
}

function handleRivalsReplenish(state: GameState, action: RivalsReplenishAction): GameState {
  if (!isRivals(state)) throw new Error('Not a Rivals for Catan game');
  assertEndOfTurn(state, action.playerId);
  const p = state.rivals.principalities[action.playerId]!;
  const limit = handLimit(p);
  if (action.discardHandIndex !== undefined) {
    // Over the limit: put a card of your choice under a matching draw stack.
    if (p.hand.length <= limit) throw new Error('Your hand is not over its limit');
    const card = p.hand[action.discardHandIndex];
    if (!card) throw new Error('Pick a card from your hand');
    let next = patchPrincipality(state, action.playerId, (pr) => ({ ...pr, hand: pr.hand.filter((_, i) => i !== action.discardHandIndex) }));
    next = putUnderStack(next, card, action.stackId);
    return pushRivalsEvents(next, [{ kind: 'replenish', playerId: action.playerId, text: `put a card under the ${stackName(next)(action.stackId)}` }]);
  }
  if (!rivalsMustReplenish(state, action.playerId)) throw new Error('You cannot draw more cards');
  const stack = state.rivals.drawStacks.find((st) => st.id === action.stackId);
  if (!stack || stack.cards.length === 0) throw new Error('That draw stack is empty');
  let next = patchRivals(state, (r) => ({
    ...r,
    drawStacks: r.drawStacks.map((st) => (st.id === stack.id ? { ...st, cards: st.cards.slice(1) } : st)),
  }));
  next = patchPrincipality(next, action.playerId, (pr) => ({ ...pr, hand: [...pr.hand, { cardId: stack.cards[0]!, set: stack.set, fresh: true }] }));
  return pushRivalsEvents(next, [{ kind: 'replenish', playerId: action.playerId, text: `drew a card from the ${rivalsStackLabel(stack)}` }]);
}

function handleRivalsExchange(state: GameState, action: RivalsExchangeAction): GameState {
  if (!isRivals(state)) throw new Error('Not a Rivals for Catan game');
  assertEndOfTurn(state, action.playerId);
  if (state.rivals.exchangedThisTurn) throw new Error('You already exchanged a card this turn');
  const p = state.rivals.principalities[action.playerId]!;
  if (p.hand.length !== handLimit(p)) throw new Error('Exchange once your hand is at its limit');
  const card = p.hand[action.putHandIndex];
  if (!card) throw new Error('Pick the card to exchange');

  let me: RivalsPrincipality = { ...p, hand: p.hand.filter((_, i) => i !== action.putHandIndex) };
  if (action.pickIndex !== undefined) {
    const n = exchangePickCost(me);
    const pay = action.payResources ?? [];
    if (pay.length !== n) throw new Error(`Pay ${n} resource(s) to choose a card`);
    if (!holds(rivalsResourcesOf(me), pay)) throw new Error('You do not have those resources');
    for (const r of pay) me = payRivalsResources(me, { [r]: 1 });
  }
  let next = putUnderStack(patchPrincipality(state, action.playerId, () => me), card, action.putStackId);
  const take = next.rivals.drawStacks.find((st) => st.id === action.takeStackId);
  if (!take || take.cards.length === 0) throw new Error('That draw stack is empty');
  const index = action.pickIndex ?? 0;
  const taken = take.cards[index];
  if (!taken) throw new Error('Pick a card from that stack');
  next = patchRivals(next, (r) => ({
    ...r,
    exchangedThisTurn: true,
    drawStacks: r.drawStacks.map((st) => (st.id === take.id ? { ...st, cards: st.cards.filter((_, i) => i !== index) } : st)),
  }));
  next = patchPrincipality(next, action.playerId, (pr) => ({ ...pr, hand: [...pr.hand, { cardId: taken, set: take.set, fresh: true }] }));
  return pushRivalsEvents(next, [{ kind: 'exchange', playerId: action.playerId, text: 'exchanged a card' }]);
}

// endTurn: in the Action phase it moves to the end of the turn; there, once
// the hand is settled, it passes the turn (the Introductory Game is won now).
function handleRivalsEndTurn(state: GameState, action: EndTurnAction): GameState {
  if (!isRivals(state)) throw new Error('Not a Rivals for Catan game');
  if (action.playerId !== currentPlayerId(state)) throw new Error('Not your turn');
  if (state.phase === 'main') {
    if (!state.hasRolledThisTurn) throw new Error('Roll the dice first');
    return { ...state, phase: 'rivalsEndOfTurn' };
  }
  if (state.phase !== 'rivalsEndOfTurn') throw new Error(`Cannot end the turn in phase ${state.phase}`);
  const p = state.rivals.principalities[action.playerId]!;
  if (p.hand.length > handLimit(p)) throw new Error('Put cards under the draw stacks down to your hand limit first');
  if (rivalsMustReplenish(state, action.playerId)) throw new Error('Draw cards up to your hand limit first');

  let next: RivalsGame = state;
  if (next.rivals.skipReplenishFor === action.playerId) next = patchRivals(next, (r) => ({ ...r, skipReplenishFor: null }));
  if (next.rivals.scenarioId === 'introductory') {
    const synced = syncPlayerFromPrincipality(refreshRivalsAdvantages(next));
    if (calculateVictoryPoints(synced, action.playerId, true) >= synced.settings.victoryPointsToWin) {
      return { ...synced, winner: action.playerId, phase: 'gameOver' };
    }
  }
  const nextIdx = (next.currentPlayerIndex + 1) % next.players.length;
  next = patchRivals(next, (r) => ({ ...r, mintsUsedThisTurn: 0, exchangedThisTurn: false, forcedProductionDie: undefined, forcedCelebration: undefined }));
  // The next player's cards from the end of their last turn are usable now.
  const nextPid = next.playerOrder[nextIdx]!;
  next = patchPrincipality(next, nextPid, (pr) =>
    pr.hand.some((c) => c.fresh) ? { ...pr, hand: pr.hand.map(({ fresh: _f, ...c }) => c) } : pr,
  );
  return { ...next, currentPlayerIndex: nextIdx, turnHolderIndex: nextIdx, phase: 'rollOrPlayKnight', hasRolledThisTurn: false, lastRoll: null };
}

export const rivalsModule: RuleModule = {
  id: RIVALS_EXPANSION_ID,
  name: 'The Rivals for Catan',
  // Advantage tokens and the players' resource mirrors after every action.
  derive: (state) => (isRivals(state) ? syncPlayerFromPrincipality(refreshRivalsAdvantages(state)) : state),
  // The Introductory Game is won at the end of your turn (endTurn checks);
  // the Theme Games as soon as you reach the target on your turn.
  hasWon: (state) => (isRivals(state) && state.rivals.scenarioId === 'introductory' ? false : undefined),
  handlers: {
    rollDice: handleRivalsRollDice as never,
    rivalsBuildCenter: handleRivalsBuildCenter as never,
    rivalsPlayCard: handleRivalsPlayCard as never,
    rivalsRemoveCard: handleRivalsRemoveCard as never,
    rivalsTrade: handleRivalsTrade as never,
    rivalsReplenish: handleRivalsReplenish as never,
    rivalsExchange: handleRivalsExchange as never,
    rivalsChoose: handleRivalsChoose as never,
    endTurn: handleRivalsEndTurn as never,
  },
};
