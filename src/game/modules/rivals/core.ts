import type {
  PlayerId,
  RivalsCardRef,
  RivalsLocation,
  RivalsPending,
  RivalsPlacedCard,
  RivalsPrincipality,
  RivalsResource,
  RivalsResourceReason,
  RivalsSiteRef,
  RivalsThemeSet,
} from '../../types';
import { RIVALS_RESOURCES } from '../../types';
import { currentPlayerId } from '../../helpers';
import { RIVALS_CARDS, rivalsStackLabel, type RivalsCardDef } from './catalogue';
import {
  cardAtLocation,
  gainRivalsResource,
  isRivalsBuilding,
  isRivalsUnit,
  isSiteLocation,
  opponentOf,
  ownCards,
  patchPrincipality,
  patchRivals,
  payRivalsResources,
  refreshRivalsAdvantages,
  rivalsResourcesOf,
  storageRoom,
  type RivalsGame,
} from './state';
import { rivalsFlowHooks } from './sets/rulesRegistry';
import type { RivalsPlacedInfo } from './sets/types';

// Engine helpers shared by the Rivals module (index.ts) and every Theme
// Set's rules (sets/*/rules.ts): the decision queue, moving cards and
// resources, and the hook runners. Pure and deterministic like the rest.

export function stackName(state: RivalsGame): (id: string) => string {
  return (id) => {
    const st = state.rivals.drawStacks.find((x) => x.id === id);
    return st ? rivalsStackLabel(st) : id;
  };
}

export function namesOf(list: readonly RivalsResource[]): string {
  return list.length === 0 ? 'nothing' : list.join(', ');
}

export function compact<T>(list: Array<T | null | undefined>): T[] {
  return list.filter((x): x is T => x !== null && x !== undefined);
}

// Active player first, then the opponent (both-player events).
export function inTurnOrder(state: RivalsGame): PlayerId[] {
  const active = currentPlayerId(state);
  return [active, opponentOf(state, active)];
}

export function sameSite(a: RivalsSiteRef, b: RivalsSiteRef): boolean {
  return a.settlementIndex === b.settlementIndex && a.slot === b.slot;
}

// ---------------------------------------------------------------------------
// Decision queue
// ---------------------------------------------------------------------------

// Add decisions (at the front when they follow from the one just answered)
// and switch to the decision phase, remembering where play resumes.
export function enqueue(state: RivalsGame, items: RivalsPending[], front = false): RivalsGame {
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
export function popDecision(state: RivalsGame): RivalsGame {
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
export function resourceChoice(
  state: RivalsGame,
  playerId: PlayerId,
  reason: RivalsResourceReason,
  count: number,
  opts: { min?: number; allowed?: RivalsResource[]; fromPlayer?: PlayerId; goldEach?: boolean; cardId?: string } = {},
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
    ...(opts.cardId ? { cardId: opts.cardId } : {}),
  };
}

// ---------------------------------------------------------------------------
// Cards moving around
// ---------------------------------------------------------------------------

function firstStackWithSet(state: RivalsGame, set: RivalsThemeSet): string | undefined {
  return state.rivals.drawStacks.find((st) => st.set === set)?.id;
}

// Put a card under a draw stack whose cards share its back (p. 16).
export function putUnderStack(state: RivalsGame, ref: RivalsCardRef, stackId?: string): RivalsGame {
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

export function toDiscard(state: RivalsGame, ref: RivalsCardRef): RivalsGame {
  return patchRivals(state, (r) => ({ ...r, discardPile: [...r.discardPile, ref] }));
}

// Take the card off a location (a card underneath stays). (Exported for a
// card that goes somewhere else: the Monument to the Prince's unit to a hand.)
export function withoutCardAt(p: RivalsPrincipality, loc: RivalsLocation, placed: RivalsPlacedCard): RivalsPrincipality {
  if (isSiteLocation(loc)) {
    return {
      ...p,
      settlements: p.settlements.map((s, idx) => {
        if (idx !== loc.settlementIndex) return s;
        const slots = { ...s.slots };
        if (placed.underneath) slots[loc.slot] = { cardId: placed.underneath, set: placed.underneathSet ?? 'basic' };
        else delete slots[loc.slot];
        return { ...s, slots };
      }),
    };
  }
  switch (loc.at) {
    case 'region': {
      const drop = (regs: RivalsPrincipality['topRegions']) =>
        regs.map((reg, i) => {
          if (i !== loc.index) return reg;
          const { expansion: _gone, ...rest } = reg;
          return rest;
        });
      return loc.row === 'top' ? { ...p, topRegions: drop(p.topRegions) } : { ...p, bottomRegions: drop(p.bottomRegions) };
    }
    case 'road': {
      const roadCards = { ...p.roadCards };
      delete roadCards[loc.index];
      return { ...p, roadCards };
    }
    case 'metropolis':
      throw new Error('A metropolis is a center card: it is never removed');
    case 'marker':
      throw new Error('Marker cards are never removed');
  }
}

// Take a card out of a principality (a card underneath stays). It goes back
// to the face-up stack if it came from there, else under a matching draw
// stack or onto the discard pile. `hostId` = the principality it lies in;
// its owner is the host, or the builder of a foreign card. Losing a card to
// an attack or an event runs the sets' `afterCardLost` hooks (Irmgard).
export function sendPlacedCardAway(
  state: RivalsGame,
  hostId: PlayerId,
  loc: RivalsLocation,
  dest: 'stack' | 'discard',
  byOpponentOrEvent: boolean,
): RivalsGame {
  const p = state.rivals.principalities[hostId]!;
  const placed = cardAtLocation(p, loc);
  if (!placed) throw new Error('No card at that building site');
  let next = patchPrincipality(state, hostId, (pr) => withoutCardAt(pr, loc, placed));
  const ref: RivalsCardRef = { cardId: placed.cardId, set: placed.set };
  if (placed.fromFaceUp) next = patchRivals(next, (r) => ({ ...r, faceUpStack: [...r.faceUpStack, placed.cardId] }));
  else if (dest === 'stack') next = putUnderStack(next, ref);
  else next = toDiscard(next, ref);
  next = refreshRivalsAdvantages(next);
  const ownerId = placed.owner ?? hostId;
  for (const h of rivalsFlowHooks('afterCardLost')) next = h(next, ownerId, placed, byOpponentOrEvent);
  return next;
}

// Move resources from one player to the other (each one only if the
// receiver can store it; it stays with the giver otherwise).
export function transfer(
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

export function gainEach(state: RivalsGame, playerId: PlayerId, list: readonly RivalsResource[]): RivalsGame {
  let s = state;
  for (const r of list) s = patchPrincipality(s, playerId, (pr) => gainRivalsResource(pr, r, 1)[0]);
  return s;
}

// The multiset `list` fits in `have`.
export function holds(have: Record<RivalsResource, number>, list: readonly RivalsResource[]): boolean {
  const left = { ...have };
  for (const r of list) {
    if (left[r] <= 0) return false;
    left[r] -= 1;
  }
  return true;
}

// A Sebastian-style card you can play now: not one drawn at the end of your
// last turn (those wait until your next turn, p. 10).
export function holdsPlayable(state: RivalsGame, pid: PlayerId, cardId: string): boolean {
  return state.rivals.principalities[pid]!.hand.some((c) => c.cardId === cardId && !c.fresh);
}

// ---------------------------------------------------------------------------
// Targets of attacks and events (the expansions' card types included)
// ---------------------------------------------------------------------------

// A player's buildings wherever they lie — region expansions and road
// complements too, as the books say for effects on "buildings" (Feud).
// Not extraordinary sites, metropolises or marker cards.
export function buildingsOf(p: RivalsPrincipality): RivalsLocation[] {
  return ownCards(p)
    .filter((x) => isRivalsBuilding(x.def))
    .map((x) => x.loc);
}

// A player's units wherever they lie (`filter` narrows them: Archer, Riots).
export function unitsOf(p: RivalsPrincipality, filter: (x: RivalsPlacedInfo) => boolean = () => true): RivalsLocation[] {
  return ownCards(p)
    .filter((x) => isRivalsUnit(x.def) && filter(x))
    .map((x) => x.loc);
}

export function cardDefAt(p: RivalsPrincipality, loc: RivalsLocation): RivalsCardDef | undefined {
  const placed = cardAtLocation(p, loc);
  return placed ? RIVALS_CARDS[placed.cardId] : undefined;
}

// ---------------------------------------------------------------------------
// Hook runners (every set's hooks, registry order)
// ---------------------------------------------------------------------------

// The first decision a set offers `playerId` before `eventId` applies to
// them (Sebastian), or null.
export function eventImmunityDecision(state: RivalsGame, playerId: PlayerId, eventId: string): RivalsPending | null {
  for (const h of rivalsFlowHooks('eventImmunity')) {
    const d = h(state, playerId, eventId);
    if (d) return d;
  }
  return null;
}

// Does a defence stop an attack card (Lookout Tower, Heinrich, …)? Dice
// come from the seeded RNG, so the returned state carries it on.
export function attackStopped(state: RivalsGame, attackerId: PlayerId, victimId: PlayerId, def: RivalsCardDef): [RivalsGame, boolean] {
  let next = state;
  for (const h of rivalsFlowHooks('defendAttack')) {
    let blocked: boolean;
    [next, blocked] = h(next, attackerId, victimId, def);
    if (blocked) return [next, true];
  }
  return [next, false];
}

// Demand 1..`max` resources of your choice from your opponent (Merchant,
// Trade Master, Voyage of Plunder…); with `giveBack`, give them 1 resource
// of your choice in return (it may be one you just took).
export function demandFromOpponent(
  state: RivalsGame,
  playerId: PlayerId,
  opponentId: PlayerId,
  demand: readonly RivalsResource[],
  max: number,
  giveBack?: RivalsResource,
  mustGiveBack = false,
): RivalsGame {
  if (demand.length < 1 || demand.length > max) throw new Error(`Demand 1${max > 1 ? ` or ${max}` : ''} resource(s)`);
  if (!holds(rivalsResourcesOf(state.rivals.principalities[opponentId]!), demand)) throw new Error('Your opponent does not have those resources');
  let next = transfer(state, opponentId, playerId, demand)[0];
  if (mustGiveBack) {
    if (!giveBack) throw new Error('Choose the resource you give back');
    if (rivalsResourcesOf(next.rivals.principalities[playerId]!)[giveBack] <= 0) throw new Error('You do not have that resource');
    next = patchPrincipality(next, playerId, (pr) => payRivalsResources(pr, { [giveBack]: 1 }));
    next = patchPrincipality(next, opponentId, (pr) => gainRivalsResource(pr, giveBack, 1)[0]);
  }
  return next;
}

// "1x during your turn": how often `key` was used this turn, and marking a
// use (throws past `max`). Cleared when the turn passes.
export function usedThisTurn(state: RivalsGame, key: string): number {
  return state.rivals.usedThisTurn?.[key] ?? 0;
}

export function markUsedThisTurn(state: RivalsGame, key: string, max = 1): RivalsGame {
  const n = usedThisTurn(state, key);
  if (n >= max) throw new Error(max === 1 ? 'Already used this turn' : `Used ${max} times this turn already`);
  return patchRivals(state, (r) => ({ ...r, usedThisTurn: { ...r.usedThisTurn, [key]: n + 1 } }));
}

// A stable key for a placed card's per-turn use ("<cardId>@<where>").
export function locationKey(loc: RivalsLocation): string {
  if (isSiteLocation(loc)) return `s:${loc.settlementIndex}:${loc.slot}`;
  switch (loc.at) {
    case 'region':
      return `x:${loc.row}:${loc.index}`;
    case 'road':
      return `rd:${loc.index}`;
    case 'metropolis':
      return `m:${loc.settlementIndex}`;
    case 'marker':
      return `k:${loc.index}`;
  }
}
