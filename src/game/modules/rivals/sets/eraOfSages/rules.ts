import type {
  PlayerId,
  RivalsCardRef,
  RivalsEventDieFace,
  RivalsLocation,
  RivalsLogEvent,
  RivalsPending,
  RivalsPlayCardAction,
  RivalsPrincipality,
  RivalsResource,
} from '../../../../types';
import { RIVALS_RESOURCES } from '../../../../types';
import { currentPlayerId } from '../../../../helpers';
import { rollDie } from '../../../../rng';
import { calculateVictoryPoints } from '../../../../scoring/points';
import { RIVALS_CARDS, RIVALS_EVENT_DIE_LABEL, RIVALS_EVENT_NAMES } from '../../catalogue';
import {
  compact,
  enqueue,
  holds,
  inTurnOrder,
  locationKey,
  markUsedThisTurn,
  namesOf,
  popDecision,
  putUnderStack,
  resourceChoice,
  stackName,
  transfer,
  usedThisTurn,
} from '../../core';
import { continueRivalsRoll, resolveRivalsActionCard } from '../../index';
import { rivalsEventPool } from '../../init';
import {
  cardAtLocation,
  hasPrincipalityCard,
  isSiteLocation,
  opponentOf,
  ownCards,
  patchPrincipality,
  patchRivals,
  payRivalsResources,
  rivalsResourcesOf,
  rivalsThemeSetsInPlay,
  storageRoom,
  totalRivalsResources,
  type RivalsGame,
} from '../../state';
import { eventRules, rivalsFlowHooks } from '../rulesRegistry';
import type { RivalsAbilityRules, RivalsSetRules, RivalsUseContext } from '../rulesTypes';
import { GROVE_OWLS, OWL_BUILD_COSTS, OWL_PLAY_COSTS } from './cards';
import { OWL_MAX, addOwlsAt, distributeOwls, isSageAt, owlRoom, owlWord, owlsOf, payOwls, sagesOf } from './owls';

// The Era of Sages' card effects, events and decisions (Age of
// Enlightenment pp. 10-11, 16-19). Owls are kept on the sages (owls.ts);
// owl prices are paid through the `cardCost` hook (with the play, before
// any defence), and checked by each card's requirement.

// ---------------------------------------------------------------------------
// Shared state (`rivals.ext.eraOfSages`)
// ---------------------------------------------------------------------------

interface SagesExt {
  // Grove of Justice: the event die result chosen before the roll.
  forcedEventDie?: { pid: PlayerId; face: RivalsEventDieFace };
  // Players asked about the Grove of Vigilance for the roll being resolved.
  vigilanceAsked?: PlayerId[];
}

function ext(state: RivalsGame): SagesExt {
  return (state.rivals.ext?.eraOfSages as SagesExt | undefined) ?? {};
}

function patchExt(state: RivalsGame, fn: (e: SagesExt) => SagesExt): RivalsGame {
  return patchRivals(state, (r) => ({ ...r, ext: { ...r.ext, eraOfSages: fn((r.ext?.eraOfSages as SagesExt | undefined) ?? {}) } }));
}

// The event die results a card may name (the event die's five symbols).
export const EVENT_DIE_CHOICES: readonly RivalsEventDieFace[] = ['brigand', 'trade', 'celebration', 'plentifulHarvest', 'eventCard'];

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const prin = (state: RivalsGame, pid: PlayerId) => state.rivals.principalities[pid]!;

function hasCity(p: RivalsPrincipality): boolean {
  return p.settlements.some((s) => s.isCity);
}

function grovesOf(p: RivalsPrincipality): number {
  return ownCards(p).filter((x) => GROVE_OWLS[x.def.id] !== undefined).length;
}

// Robert, Herald of the Sages: a roll that must surpass a number wins on a tie.
export function winsTies(state: RivalsGame, pid: PlayerId): boolean {
  return hasPrincipalityCard(prin(state, pid), 'robert');
}

function log(events: RivalsLogEvent[], pid: PlayerId, text: string): void {
  events.push({ kind: 'choice', playerId: pid, text });
}

const useKey = (cardId: string, loc: RivalsLocation) => `${cardId}@${loc.in ?? ''}${locationKey(loc)}`;

function owlIssue(state: RivalsGame, pid: PlayerId, n: number): string | null {
  return owlsOf(prin(state, pid)) >= n ? null : `Needs ${owlWord(n)} on your sages`;
}

// Build a city on settlement `idx` without paying (Wise Compensation; the
// Era of Prosperity's Prosperity pays its own price first): the center
// card's rules and the sets' afterCenterBuild hooks (the Manifesto…).
export function buildCityFor(state: RivalsGame, pid: PlayerId, idx: number | undefined, events: RivalsLogEvent[], text: string): RivalsGame {
  const p = prin(state, pid);
  if (state.rivals.citiesLeft <= 0) throw new Error('No city cards left');
  const i = idx ?? p.settlements.findIndex((s) => !s.isCity);
  if (i < 0 || i >= p.settlements.length || p.settlements[i]!.isCity) throw new Error('Pick a settlement to upgrade');
  for (const h of rivalsFlowHooks('centerBuildIssue')) {
    const issue = h(state, pid, { kind: 'city', settlementIndex: i });
    if (issue) throw new Error(issue);
  }
  let next = patchPrincipality(state, pid, (pr) => ({ ...pr, settlements: pr.settlements.map((s, k) => (k === i ? { ...s, isCity: true } : s)) }));
  next = patchRivals(next, (r) => ({ ...r, citiesLeft: r.citiesLeft - 1 }));
  events.push({ kind: 'buildCenter', playerId: pid, text });
  for (const h of rivalsFlowHooks('afterCenterBuild')) next = h(next, pid, 'city', i, events);
  return next;
}

export function upgradableSettlements(p: RivalsPrincipality): number[] {
  return p.settlements.map((s, i) => (s.isCity ? -1 : i)).filter((i) => i >= 0);
}

// Draw the top card of a stack into a hand.
function drawFrom(state: RivalsGame, pid: PlayerId, stackId: string, fresh: boolean): RivalsGame {
  const st = state.rivals.drawStacks.find((x) => x.id === stackId);
  if (!st || st.cards.length === 0) throw new Error('That draw stack is empty');
  const card: RivalsCardRef = { cardId: st.cards[0]!, set: st.set, ...(fresh ? { fresh: true } : {}) };
  const next = patchRivals(state, (r) => ({
    ...r,
    drawStacks: r.drawStacks.map((x) => (x.id === stackId ? { ...x, cards: x.cards.slice(1) } : x)),
  }));
  return patchPrincipality(next, pid, (pr) => ({ ...pr, hand: [...pr.hand, card] }));
}

function stacksWithCards(state: RivalsGame): string[] {
  return state.rivals.drawStacks.filter((st) => st.cards.length > 0).map((st) => st.id);
}

// ---------------------------------------------------------------------------
// The Manifesto of Humane Conduct
// ---------------------------------------------------------------------------

function hasManifesto(p: RivalsPrincipality): boolean {
  return (p.markers ?? []).some((m) => m.card.cardId === 'manifesto' && m.card.owner === undefined);
}

export function manifestoLocation(p: RivalsPrincipality): RivalsLocation | null {
  const i = (p.markers ?? []).findIndex((m) => m.card.cardId === 'manifesto' && m.card.owner === undefined);
  return i >= 0 ? { at: 'marker', index: i } : null;
}

export function manifestoVpOf(p: RivalsPrincipality): number {
  const loc = manifestoLocation(p);
  return loc ? (cardAtLocation(p, loc)?.stored ?? 0) : 0;
}

// Beside the first region without a region expansion (a marker card blocks
// nothing and may be moved at any time).
function placeMarker(p: RivalsPrincipality, card: { cardId: string; set: RivalsCardRef['set']; fromFaceUp?: boolean }): RivalsPrincipality {
  const free = [
    ...p.topRegions.map((r, index) => ({ row: 'top' as const, index, free: !r.expansion })),
    ...p.bottomRegions.map((r, index) => ({ row: 'bottom' as const, index, free: !r.expansion })),
  ].find((x) => x.free);
  return { ...p, markers: [...(p.markers ?? []), { card: { ...card, stored: 0 }, ...(free ? { row: free.row, index: free.index } : {}) }] };
}

// With your first city you take the Manifesto: from the face-up expansion
// stack (Theme Game), or — the Duel — from your hand, as soon as you have
// a city.
function takeManifesto(state: RivalsGame, pid: PlayerId, events: RivalsLogEvent[]): RivalsGame {
  const p = prin(state, pid);
  if (hasManifesto(p) || !hasCity(p)) return state;
  const handIdx = p.hand.findIndex((c) => c.cardId === 'manifesto');
  if (handIdx >= 0) {
    const ref = p.hand[handIdx]!;
    log(events, pid, 'placed the Manifesto of Humane Conduct');
    return patchPrincipality(state, pid, (pr) => placeMarker({ ...pr, hand: pr.hand.filter((_, i) => i !== handIdx) }, { cardId: 'manifesto', set: ref.set }));
  }
  const fu = state.rivals.faceUpStack.indexOf('manifesto');
  if (fu < 0) return state;
  let next = patchRivals(state, (r) => ({ ...r, faceUpStack: r.faceUpStack.filter((_, i) => i !== fu) }));
  next = patchPrincipality(next, pid, (pr) => placeMarker(pr, { cardId: 'manifesto', set: 'eraOfSages', fromFaceUp: true }));
  log(events, pid, 'took the Manifesto of Humane Conduct (first city)');
  return next;
}

// ---------------------------------------------------------------------------
// The groves' functions (also used through Cole, Paladin of the Sages)
// ---------------------------------------------------------------------------

type GroveFn = {
  phase: 'main' | 'rollOrPlayKnight';
  usable: (state: RivalsGame, pid: PlayerId) => string | null;
  use: (state: RivalsGame, pid: PlayerId, ctx: RivalsUseContext) => RivalsGame;
};

const ACTIVE_GROVES: Record<string, GroveFn> = {
  // Draw 3 from any stacks; then the opponent may draw 1.
  groveOfFraternity: {
    phase: 'main',
    usable: (state) => (stacksWithCards(state).length > 0 ? null : 'The draw stacks are empty'),
    use: (state, pid, ctx) => {
      const ids = (ctx.action.params?.stackIds as string[] | undefined) ?? [];
      let next = state;
      const want = Math.min(3, next.rivals.drawStacks.reduce((n, st) => n + st.cards.length, 0));
      if (ids.length !== want) throw new Error(`Choose the draw stack for each of the ${want} cards`);
      for (const id of ids) next = drawFrom(next, pid, id, false);
      log(ctx.events, pid, `drew ${want} card${want === 1 ? '' : 's'} (${ids.map(stackName(next)).join(', ')})`);
      const opp = opponentOf(next, pid);
      if (stacksWithCards(next).length === 0) return next;
      return enqueue(next, [{ kind: 'set', playerId: opp, handler: 'eraOfSages.fraternityDraw', cardId: 'groveOfFraternity' }]);
    },
  },
  // Look through a draw stack and take 1 card.
  groveOfFreedom: {
    phase: 'main',
    usable: (state) => (stacksWithCards(state).length > 0 ? null : 'The draw stacks are empty'),
    use: (state, pid, ctx) => {
      const stackId = ctx.action.params?.stackId as string | undefined;
      if (!stackId || !stacksWithCards(state).includes(stackId)) throw new Error('Choose a draw stack with cards');
      return enqueue(state, [{ kind: 'set', playerId: pid, handler: 'eraOfSages.freedomPick', cardId: 'groveOfFreedom', data: { stackId } }]);
    },
  },
  // View the top 3 event cards; put some under the stack.
  groveOfGreatForesight: {
    phase: 'main',
    usable: (state) => (state.rivals.eventDeck.length > 0 ? null : 'The event stack is empty'),
    use: (state, pid) => enqueue(state, [{ kind: 'set', playerId: pid, handler: 'eraOfSages.groveForesight', cardId: 'groveOfGreatForesight' }]),
  },
  // Determine the event die before your roll.
  groveOfJustice: {
    phase: 'rollOrPlayKnight',
    usable: (state, pid) => (ext(state).forcedEventDie?.pid === pid ? 'The event die is already set' : null),
    use: (state, pid, ctx) => {
      const face = EVENT_DIE_CHOICES[ctx.action.option ?? -1];
      if (!face) throw new Error('Choose the event die result');
      log(ctx.events, pid, `the event die will show ${RIVALS_EVENT_DIE_LABEL[face]}`);
      return patchExt(state, (e) => ({ ...e, forcedEventDie: { pid, face } }));
    },
  },
};

function groveAbility(id: string): RivalsAbilityRules {
  const g = ACTIVE_GROVES[id]!;
  const owls = GROVE_OWLS[id]!;
  return {
    phases: [g.phase],
    usable: ({ state, playerId, location }) =>
      usedThisTurn(state, useKey(id, location)) > 0 ? 'Already used this turn' : owlIssue(state, playerId, owls) ?? g.usable(state, playerId),
    use: (ctx) => {
      let next = markUsedThisTurn(ctx.state, useKey(id, ctx.location));
      next = payOwls(next, ctx.playerId, owls);
      return g.use(next, ctx.playerId, { ...ctx, state: next });
    },
  };
}

// Cole: one of the opponent's groves with a function you can use now.
export function coleTargets(state: RivalsGame, pid: PlayerId): RivalsLocation[] {
  const oppId = opponentOf(state, pid);
  return ownCards(prin(state, oppId))
    .filter((x) => {
      const g = ACTIVE_GROVES[x.def.id];
      return !!g && g.phase === state.phase;
    })
    .map((x) => ({ ...x.loc, in: oppId }));
}

// ---------------------------------------------------------------------------
// Decisions raised on events and attacks
// ---------------------------------------------------------------------------

// Grove of Courage: escape a Feud / Fraternal Feuds (2 owls), when it would hit.
function courageDecision(state: RivalsGame, pid: PlayerId, eventId: string): RivalsPending | null {
  if (eventId !== 'feud' && eventId !== 'fraternalFeuds') return null;
  const p = prin(state, pid);
  if (!hasPrincipalityCard(p, 'groveOfCourage') || owlsOf(p) < GROVE_OWLS.groveOfCourage!) return null;
  if (!eventRules(eventId)?.decisionFor?.(state, pid)) return null;
  return { kind: 'set', playerId: pid, handler: 'eraOfSages.courage', cardId: 'groveOfCourage', data: { event: eventId } };
}

// Famine for one player: no Granary — 1 grain (automatic), or without grain 2 resources of choice.
function famineFor(state: RivalsGame, pid: PlayerId, events: RivalsLogEvent[]): [RivalsGame, RivalsPending | null] {
  const p = prin(state, pid);
  if (hasPrincipalityCard(p, 'granary')) return [state, null];
  const have = rivalsResourcesOf(p);
  if (have.wheat > 0) {
    log(events, pid, 'Famine: discarded 1 grain');
    return [patchPrincipality(state, pid, (pr) => payRivalsResources(pr, { wheat: 1 })), null];
  }
  const total = totalRivalsResources(p);
  if (total === 0) return [state, null];
  return [state, { kind: 'set', playerId: pid, handler: 'eraOfSages.famine', cardId: 'famine', data: { count: Math.min(2, total) } }];
}

// Grove of Vigilance: offered (in turn order) when Trade, Celebration or the
// Brigand Attack is rolled; Cole may use the opponent's on your own roll.
function vigilanceDecision(state: RivalsGame): RivalsPending | null {
  const face = state.rivals.eventDie;
  if (face !== 'trade' && face !== 'celebration' && face !== 'brigand') return null;
  const asked = ext(state).vigilanceAsked ?? [];
  const roller = currentPlayerId(state);
  const cost = GROVE_OWLS.groveOfVigilance!;
  for (const pid of inTurnOrder(state)) {
    if (asked.includes(pid)) continue;
    const p = prin(state, pid);
    if (owlsOf(p) < cost) continue;
    if (hasPrincipalityCard(p, 'groveOfVigilance')) {
      return { kind: 'set', playerId: pid, handler: 'eraOfSages.vigilance', cardId: 'groveOfVigilance', data: { face } };
    }
    const cole = ownCards(p).find((x) => x.def.id === 'cole');
    if (pid === roller && cole && usedThisTurn(state, useKey('cole', cole.loc)) === 0 && hasPrincipalityCard(prin(state, opponentOf(state, pid)), 'groveOfVigilance')) {
      return { kind: 'set', playerId: pid, handler: 'eraOfSages.vigilance', cardId: 'groveOfVigilance', data: { face, cole: locationKey(cole.loc) } };
    }
  }
  return null;
}

function markAsked(state: RivalsGame, pid: PlayerId): RivalsGame {
  return patchExt(state, (e) => ({ ...e, vigilanceAsked: [...(e.vigilanceAsked ?? []), pid] }));
}

// ---------------------------------------------------------------------------
// The rules
// ---------------------------------------------------------------------------

// A set decision's stored data.
export function dataOf<T>(head: RivalsPending): T {
  return (head.kind === 'set' ? head.data : undefined) as T;
}

// A yes / no decision: `use: true` = yes.
function useOf(action: { use?: boolean }): boolean {
  return !!action.use;
}

export const ERA_OF_SAGES_RULES: RivalsSetRules = {
  set: 'eraOfSages',
  actions: {
    ageOfEnlightenment: {
      requirement: (state, pid) => {
        if (manifestoVpOf(prin(state, pid)) < 1) return 'Requires your Manifesto of Humane Conduct at level 1 or higher';
        return owlIssue(state, pid, 1);
      },
      play: ({ state, playerId }) => {
        const n = manifestoVpOf(prin(state, playerId));
        return enqueue(state, compact([resourceChoice(state, playerId, 'card', n, { cardId: 'ageOfEnlightenment' })]));
      },
    },
    disputeOfTheSages: {
      requirement: (state, pid) => {
        if (sagesOf(prin(state, pid)).length === 0 || sagesOf(prin(state, opponentOf(state, pid))).length === 0) {
          return 'Requires both players to have at least 1 sage';
        }
        return owlIssue(state, pid, 1);
      },
      play: ({ state, playerId, opponentId, events }) => {
        let rng = state.rngState;
        let a: number;
        let b: number;
        [a, rng] = rollDie(rng);
        [b, rng] = rollDie(rng);
        const mine = a + owlsOf(prin(state, playerId));
        const theirs = b + owlsOf(prin(state, opponentId));
        let next: RivalsGame = { ...state, rngState: rng };
        // Robert: whoever has him wins a tie (both or neither: a tie).
        const tieTo = winsTies(state, playerId) !== winsTies(state, opponentId) ? (winsTies(state, playerId) ? playerId : opponentId) : null;
        const winner = mine > theirs ? playerId : theirs > mine ? opponentId : tieTo;
        log(events, playerId, `Dispute of the Sages: rolled ${a} + ${owlWord(owlsOf(prin(state, playerId)))} = ${mine} vs ${b} + ${owlsOf(prin(state, opponentId))} = ${theirs}`);
        if (winner) {
          log(events, winner, 'won the Dispute of the Sages (2 resources)');
          return enqueue(next, compact([resourceChoice(next, winner, 'card', 2, { cardId: 'disputeOfTheSages' })]));
        }
        log(events, playerId, 'the Dispute of the Sages is a tie (1 resource each)');
        next = enqueue(next, compact(inTurnOrder(next).map((pid) => resourceChoice(next, pid, 'card', 1, { cardId: 'disputeOfTheSages' }))));
        return next;
      },
    },
    greatForesight: {
      requirement: (state, pid) =>
        state.rivals.eventDeck.some((c) => c !== 'yule') ? owlIssue(state, pid, 1) : 'The event stack holds no event but the Yule',
      play: ({ state, playerId }) => enqueue(state, [{ kind: 'set', playerId, handler: 'eraOfSages.greatForesight', cardId: 'greatForesight' }]),
    },
    powerOfTheGroves: {
      requirement: (state, pid) => {
        const p = prin(state, pid);
        if (sagesOf(p).length < 2) return 'Requires at least 2 sages';
        if (grovesOf(p) === 0) return 'You have no grove';
        return owlRoom(p) > 0 ? null : 'Your sages have no room for an owl';
      },
      play: ({ state, playerId, action, events }) => {
        const n = grovesOf(prin(state, playerId));
        const targets = action.params?.sages as RivalsLocation[] | undefined;
        if (targets && targets.length > n) throw new Error(`Hand out ${n} owl${n === 1 ? '' : 's'}`);
        const [next, got] = distributeOwls(state, playerId, n, targets);
        log(events, playerId, `Power of the Groves: ${owlWord(got)} for the sages`);
        return next;
      },
    },
    wiseProtection: {
      requirement: (state, pid) => (prin(state, opponentOf(state, pid)).hand.length > 0 ? owlIssue(state, pid, 1) : 'Your opponent has no cards in hand'),
      play: ({ state, opponentId, events }) => {
        const hand = prin(state, opponentId).hand;
        log(events, opponentId, `showed their hand: ${hand.map((c) => RIVALS_CARDS[c.cardId]?.name ?? c.cardId).join(', ') || 'nothing'}`);
        const hasAttack = hand.some((c) => {
          const d = RIVALS_CARDS[c.cardId];
          return d?.kind === 'action' && !!d.attack;
        });
        if (!hasAttack) return state;
        return enqueue(state, [{ kind: 'set', playerId: opponentId, handler: 'eraOfSages.wiseProtection', cardId: 'wiseProtection' }]);
      },
    },
    wiseCompensation: {
      requirement: (state, pid) => {
        const p = prin(state, pid);
        const opp = opponentOf(state, pid);
        const fewerCities = p.settlements.filter((s) => s.isCity).length < prin(state, opp).settlements.filter((s) => s.isCity).length;
        const fewerVp = calculateVictoryPoints(state, pid, true) < calculateVictoryPoints(state, opp, true);
        if (!fewerCities && !fewerVp) return 'Requires fewer cities or victory points than your opponent';
        if (upgradableSettlements(p).length === 0) return 'You have no settlement to upgrade';
        if (state.rivals.citiesLeft <= 0) return 'No city cards left';
        return owlIssue(state, pid, 3);
      },
      play: ({ state, playerId, action, events }) =>
        buildCityFor(state, playerId, action.settlementIndex, events, 'built a city for free (Wise Compensation, +1 VP)'),
    },
  },
  builds: {
    cole: { requirement: (state, pid) => owlIssue(state, pid, OWL_BUILD_COSTS.cole!) },
    robert: { requirement: (state, pid) => owlIssue(state, pid, OWL_BUILD_COSTS.robert!) },
    academyOfSages: { requirement: (state, pid) => owlIssue(state, pid, OWL_BUILD_COSTS.academyOfSages!) },
    courthouse: { requirement: (state, pid) => owlIssue(state, pid, OWL_BUILD_COSTS.courthouse!) },
    manifesto: { requirement: (state, pid) => (hasCity(prin(state, pid)) ? null : 'Requires a city') },
  },
  events: {
    famine: {
      resolve: (state, _roller, events) => {
        let next = state;
        const asks: RivalsPending[] = [];
        for (const pid of inTurnOrder(next)) {
          let d: RivalsPending | null;
          [next, d] = famineFor(next, pid, events);
          if (d) asks.push(d);
        }
        return enqueue(next, asks);
      },
    },
    councilOfTheSages: {
      resolve: (state) =>
        enqueue(
          state,
          inTurnOrder(state)
            .filter((pid) => sagesOf(prin(state, pid)).length > 0)
            .map((pid): RivalsPending => ({ kind: 'set', playerId: pid, handler: 'eraOfSages.council', cardId: 'councilOfTheSages' })),
        ),
    },
  },
  abilities: {
    groveOfFraternity: groveAbility('groveOfFraternity'),
    groveOfFreedom: groveAbility('groveOfFreedom'),
    groveOfGreatForesight: groveAbility('groveOfGreatForesight'),
    groveOfJustice: groveAbility('groveOfJustice'),
    // Cole: use one of the opponent's groves for its owls (`target`, in the
    // opponent's principality; the grove's own parameters as for the grove).
    cole: {
      phases: ['main', 'rollOrPlayKnight'],
      usable: ({ state, playerId, location }) => {
        if (usedThisTurn(state, useKey('cole', location)) > 0) return 'Already used this turn';
        const targets = coleTargets(state, playerId);
        if (targets.length === 0) return state.phase === 'main' ? 'Your opponent has no grove to use now' : 'Your opponent has no Grove of Justice';
        const cheapest = Math.min(...targets.map((t) => GROVE_OWLS[cardAtLocation(prin(state, t.in!), t)!.cardId]!));
        return owlIssue(state, playerId, cheapest);
      },
      use: (ctx) => {
        const target = ctx.action.target;
        const oppId = ctx.opponentId;
        const ok = target && coleTargets(ctx.state, ctx.playerId).some((t) => locationKey(t) === locationKey(target));
        if (!target || !ok) throw new Error("Choose one of your opponent's groves");
        const groveId = cardAtLocation(prin(ctx.state, oppId), target)!.cardId;
        const g = ACTIVE_GROVES[groveId]!;
        const issue = g.usable(ctx.state, ctx.playerId);
        if (issue) throw new Error(issue);
        let next = markUsedThisTurn(ctx.state, useKey('cole', ctx.location));
        next = payOwls(next, ctx.playerId, GROVE_OWLS[groveId]!);
        log(ctx.events, ctx.playerId, `used the opponent's ${RIVALS_CARDS[groveId]?.name}`);
        return g.use(next, ctx.playerId, { ...ctx, state: next });
      },
    },
    // Academy of Sages: pay 1 resource, +1 owl on a sage (each Academy once a turn).
    academyOfSages: {
      usable: ({ state, playerId, location }) => {
        if (usedThisTurn(state, useKey('academyOfSages', location)) > 0) return 'Already used this turn';
        const p = prin(state, playerId);
        if (owlRoom(p) === 0) return 'None of your sages has room for an owl';
        return totalRivalsResources(p) > 0 ? null : 'You have no resource to pay';
      },
      use: (ctx) => {
        const give = ctx.action.giveResources?.[0];
        const target = ctx.action.target;
        if (!give || rivalsResourcesOf(prin(ctx.state, ctx.playerId))[give] <= 0) throw new Error('Pay a resource you have');
        if (!target || !isSageAt(prin(ctx.state, ctx.playerId), target)) throw new Error('Pick one of your sages');
        let next = markUsedThisTurn(ctx.state, useKey('academyOfSages', ctx.location));
        next = patchPrincipality(next, ctx.playerId, (pr) => payRivalsResources(pr, { [give]: 1 }));
        let got: number;
        [next, got] = addOwlsAt(next, ctx.playerId, target, 1);
        if (got === 0) throw new Error('That sage has no room for an owl');
        log(ctx.events, ctx.playerId, `paid 1 ${give}: +1 owl`);
        return next;
      },
    },
    // Granary: 1 grain into an empty fields region of the opponent, then demand 1 resource of another type.
    granary: {
      usable: ({ state, playerId }) => granaryIssue(state, playerId),
      use: (ctx) => {
        const issue = granaryIssue(ctx.state, ctx.playerId);
        if (issue) throw new Error(issue);
        const oppId = ctx.opponentId;
        const at = ctx.action.target;
        const want = ctx.action.resources?.[0];
        const opp = prin(ctx.state, oppId);
        if (!at || isSiteLocation(at) || at.at !== 'region') throw new Error("Pick one of your opponent's fields regions without grain");
        const reg = (at.row === 'top' ? opp.topRegions : opp.bottomRegions)[at.index];
        if (!reg || reg.resource !== 'wheat' || reg.stored > 0) throw new Error("Pick one of your opponent's fields regions without grain");
        if (!want || want === 'wheat') throw new Error('Demand a resource other than grain');
        let next = markUsedThisTurn(ctx.state, useKey('granary', ctx.location));
        next = patchPrincipality(next, ctx.playerId, (pr) => payRivalsResources(pr, { wheat: 1 }));
        next = patchPrincipality(next, oppId, (pr) => {
          const upd = (regs: typeof pr.topRegions) => regs.map((r, i) => (i === at.index ? { ...r, stored: r.stored + 1 } : r));
          return at.row === 'top' ? { ...pr, topRegions: upd(pr.topRegions) } : { ...pr, bottomRegions: upd(pr.bottomRegions) };
        });
        let moved: RivalsResource[];
        [next, moved] = transfer(next, oppId, ctx.playerId, [want]);
        if (moved.length === 0) throw new Error("You can't take that resource");
        log(ctx.events, ctx.playerId, `Granary: gave 1 grain, took 1 ${want}`);
        return next;
      },
    },
    // Manifesto: 1 lumber, 2 gold, 3 owls → the next level (+1 VP). For 2
    // of the owls an action attack card from the hand (`params.attackCard`
    // = its hand index) may go to the discard pile instead.
    manifesto: {
      usable: ({ state, playerId, placed }) => {
        const p = prin(state, playerId);
        if ((placed.stored ?? 0) >= 3) return 'The Manifesto is at its highest level';
        if (!hasCity(p)) return 'Requires a city';
        const have = rivalsResourcesOf(p);
        if (have.wood < 1 || have.gold < 2) return 'Costs 1 lumber, 2 gold and 3 owls';
        const owls = owlsOf(p);
        const attack = p.hand.some((c) => RIVALS_CARDS[c.cardId]?.kind === 'action' && RIVALS_CARDS[c.cardId]?.attack && !c.fresh);
        return owls >= 3 || (attack && owls >= 1) ? null : 'Needs 3 owls (or 1 owl and an action attack card)';
      },
      use: (ctx) => {
        const idx = ctx.action.params?.attackCard as number | undefined;
        let next = ctx.state;
        let owls = 3;
        if (idx !== undefined) {
          const card = prin(next, ctx.playerId).hand[idx];
          const d = card ? RIVALS_CARDS[card.cardId] : undefined;
          if (!card || d?.kind !== 'action' || !d.attack) throw new Error('Pick an action attack card from your hand');
          next = patchPrincipality(next, ctx.playerId, (pr) => ({ ...pr, hand: pr.hand.filter((_, i) => i !== idx) }));
          next = patchRivals(next, (r) => ({ ...r, discardPile: [...r.discardPile, card] }));
          owls = 1;
          log(ctx.events, ctx.playerId, `discarded ${d.name} for 2 of the owls`);
        }
        next = patchPrincipality(next, ctx.playerId, (pr) => payRivalsResources(pr, { wood: 1, gold: 2 }));
        next = payOwls(next, ctx.playerId, owls);
        const loc = ctx.location as { at: 'marker'; index: number };
        next = patchPrincipality(next, ctx.playerId, (pr) => ({
          ...pr,
          markers: pr.markers!.map((m, i) => (i === loc.index ? { ...m, card: { ...m.card, stored: Math.min(3, (m.card.stored ?? 0) + 1) } } : m)),
        }));
        log(ctx.events, ctx.playerId, `rotated the Manifesto to level ${manifestoVpOf(prin(next, ctx.playerId))} (+1 VP)`);
        return next;
      },
    },
  },
  decisions: {
    // Grove of Courage: `use` = pay 2 owls so the event doesn't apply.
    'eraOfSages.courage': {
      answer: (state, head, action, events) => {
        const event = dataOf<{ event: string }>(head).event;
        let next = popDecision(state);
        if (useOf(action)) {
          next = payOwls(next, head.playerId, GROVE_OWLS.groveOfCourage!);
          log(events, head.playerId, `used the Grove of Courage: ${RIVALS_EVENT_NAMES[event] ?? event} does not apply`);
          return next;
        }
        return enqueue(next, compact([eventRules(event)?.decisionFor?.(next, head.playerId) ?? null]), true);
      },
    },
    // Grove of Peace: `use` = pay 1 owl and roll (> 3 stops the card; 3 too with Robert).
    'eraOfSages.peace': {
      answer: (state, head, action, events) => {
        const played = dataOf<{ action: RivalsPlayCardAction }>(head).action;
        let next = popDecision(state);
        if (useOf(action)) {
          next = payOwls(next, head.playerId, GROVE_OWLS.groveOfPeace!);
          const [die, rng] = rollDie(next.rngState);
          next = { ...next, rngState: rng };
          const need = winsTies(next, head.playerId) ? 3 : 4;
          if (die >= need) {
            log(events, head.playerId, `Grove of Peace: rolled ${die} — the ${RIVALS_CARDS[played.cardId]?.name} has no effect`);
            return next;
          }
          log(events, head.playerId, `Grove of Peace: rolled ${die} — no luck`);
        }
        return resolveRivalsActionCard(next, played, events);
      },
    },
    // Grove of Vigilance: `use` = pay 1 owl; the rolled event is void and the Event Card applies.
    'eraOfSages.vigilance': {
      answer: (state, head, action, events) => {
        const d = dataOf<{ face: RivalsEventDieFace; cole?: string }>(head);
        let next = markAsked(popDecision(state), head.playerId);
        if (useOf(action)) {
          if (d.cole) {
            const cole = ownCards(prin(next, head.playerId)).find((x) => x.def.id === 'cole');
            if (cole) next = markUsedThisTurn(next, useKey('cole', cole.loc));
          }
          next = payOwls(next, head.playerId, GROVE_OWLS.groveOfVigilance!);
          next = patchRivals(next, (r) => ({ ...r, eventDie: 'eventCard' }));
          log(events, head.playerId, `Grove of Vigilance: ${RIVALS_EVENT_DIE_LABEL[d.face]} is void — an event card instead`);
        }
        return continueRivalsRoll(next, events);
      },
    },
    // Grove of Fraternity, the opponent's side: `stackId` = draw 1 from it (none = no).
    'eraOfSages.fraternityDraw': {
      answer: (state, head, action, events) => {
        let next = popDecision(state);
        if (action.stackId) {
          next = drawFrom(next, head.playerId, action.stackId, true);
          log(events, head.playerId, `drew 1 card (${stackName(next)(action.stackId)})`);
        }
        return next;
      },
    },
    // Grove of Freedom: `option` = the card's index in the stack (the player looks through it).
    'eraOfSages.freedomPick': {
      answer: (state, head, action, events) => {
        const stackId = dataOf<{ stackId: string }>(head).stackId;
        const st = state.rivals.drawStacks.find((x) => x.id === stackId);
        const i = action.option ?? -1;
        if (!st || !st.cards[i]) throw new Error('Pick a card from the stack');
        let next = popDecision(state);
        const card: RivalsCardRef = { cardId: st.cards[i]!, set: st.set };
        next = patchRivals(next, (r) => ({ ...r, drawStacks: r.drawStacks.map((x) => (x.id === stackId ? { ...x, cards: x.cards.filter((_, k) => k !== i) } : x)) }));
        next = patchPrincipality(next, head.playerId, (pr) => ({ ...pr, hand: [...pr.hand, card] }));
        log(events, head.playerId, `chose a card from the ${stackName(next)(stackId)}`);
        return next;
      },
    },
    // Grove of Great Foresight: `params.under` = which of the top 3 (0 = the
    // top card) go under the stack, in the order they're put there.
    'eraOfSages.groveForesight': {
      answer: (state, head, action, events) => {
        const deck = [...state.rivals.eventDeck];
        const top = deck.slice(-3).reverse(); // index 0 = the top card
        const under = ((action.params?.under as number[] | undefined) ?? []).filter((i, k, a) => a.indexOf(i) === k);
        if (under.some((i) => i < 0 || i >= top.length || top[i] === 'yule')) throw new Error('Pick among the 3 top cards (not the Yule)');
        const keep = top.filter((_, i) => !under.includes(i));
        let rest = deck.slice(0, Math.max(0, deck.length - 3));
        for (const i of under) rest = [top[i]!, ...rest];
        const next = patchRivals(popDecision(state), (r) => ({ ...r, eventDeck: [...rest, ...keep.reverse()] }));
        log(events, head.playerId, `looked at the top event cards and put ${under.length} under the stack`);
        return next;
      },
    },
    // Great Foresight: `option` = the index in `eventDeck` of the event to
    // remove from the game (not the Yule).
    'eraOfSages.greatForesight': {
      answer: (state, head, action, events) => {
        const i = action.option ?? -1;
        const cardId = state.rivals.eventDeck[i];
        if (!cardId || cardId === 'yule') throw new Error('Pick an event card other than the Yule');
        let pool = state.rivals.eventPool;
        if (!pool) pool = rivalsEventPool(state.rivals.scenarioId, rivalsThemeSetsInPlay(state), state.rngState)[0];
        const k = pool.indexOf(cardId);
        if (k >= 0) pool = pool.filter((_, j) => j !== k);
        const next = patchRivals(popDecision(state), (r) => ({ ...r, eventDeck: r.eventDeck.filter((_, j) => j !== i), eventPool: pool }));
        log(events, head.playerId, 'removed an event card from the game (Great Foresight)');
        return next;
      },
    },
    // Wise Protection, the victim: `stackIds[i]` = the stack hand card i goes under.
    'eraOfSages.wiseProtection': {
      answer: (state, head, action, events) => {
        const hand = prin(state, head.playerId).hand;
        const ids = action.stackIds ?? [];
        if (ids.length !== hand.length) throw new Error('Choose a draw stack for every card in your hand');
        let next = patchPrincipality(popDecision(state), head.playerId, (pr) => ({ ...pr, hand: [] }));
        hand.forEach((c, i) => {
          next = putUnderStack(next, { cardId: c.cardId, set: c.set }, ids[i]);
        });
        log(events, head.playerId, `put all ${hand.length} cards of their hand under the draw stacks (Wise Protection)`);
        for (const h of rivalsFlowHooks('afterHandLoss')) next = h(next, head.playerId, hand.length, events);
        return next;
      },
    },
    // Famine without grain: `resources` = the resources discarded.
    'eraOfSages.famine': {
      answer: (state, head, action, events) => {
        const n = dataOf<{ count: number }>(head).count;
        const picks = action.resources ?? [];
        if (picks.length !== n) throw new Error(`Discard ${n} resource${n === 1 ? '' : 's'}`);
        if (!holds(rivalsResourcesOf(prin(state, head.playerId)), picks)) throw new Error('You do not have those resources');
        let next = popDecision(state);
        for (const r of picks) next = patchPrincipality(next, head.playerId, (pr) => payRivalsResources(pr, { [r]: 1 }));
        log(events, head.playerId, `Famine: discarded ${namesOf(picks)}`);
        return next;
      },
    },
    // Council of the Sages: `option` 0 = owls for the sages at `sites`, 1 =
    // resources for the regions at `sites` (each beside a sage); up to 2.
    'eraOfSages.council': {
      answer: (state, head, action, events) => {
        const pid = head.playerId;
        const sites = (action.sites ?? []).slice(0, 2);
        const p = prin(state, pid);
        if (!sites.every((s) => isSageAt(p, s))) throw new Error('Pick your sages (or the regions beside them)');
        let next = popDecision(state);
        if (action.option === 1) {
          const got: RivalsResource[] = [];
          for (const s of sites) {
            const loc = s as { row: 'top' | 'bottom'; index: number };
            next = patchPrincipality(next, pid, (pr) => {
              const regs = loc.row === 'top' ? pr.topRegions : pr.bottomRegions;
              const reg = regs[loc.index]!;
              if (reg.stored >= 3) return pr;
              got.push(reg.resource);
              const upd = regs.map((r, i) => (i === loc.index ? { ...r, stored: r.stored + 1 } : r));
              return loc.row === 'top' ? { ...pr, topRegions: upd } : { ...pr, bottomRegions: upd };
            });
          }
          log(events, pid, `Council of the Sages: took ${namesOf(got)}`);
          return next;
        }
        let got: number;
        [next, got] = distributeOwls(next, pid, sites.length, sites);
        log(events, pid, `Council of the Sages: ${owlWord(got)} for the sages`);
        return next;
      },
    },
    // Courthouse: the victim of the Trade event chooses what to give (`resources`).
    'eraOfSages.courthouse': {
      answer: (state, head, action, events) => {
        const holder = dataOf<{ holder: PlayerId }>(head).holder;
        const n = dataOf<{ count: number }>(head).count;
        const picks = action.resources ?? [];
        if (picks.length !== n) throw new Error(`Give ${n} resource${n === 1 ? '' : 's'}`);
        if (!holds(rivalsResourcesOf(prin(state, head.playerId)), picks)) throw new Error('You do not have those resources');
        let next = popDecision(state);
        let moved: RivalsResource[];
        [next, moved] = transfer(next, head.playerId, holder, picks);
        if (moved.length < picks.length) throw new Error('Your opponent can’t store that resource');
        log(events, head.playerId, `Trade (Courthouse): gave ${namesOf(moved)}`);
        return next;
      },
    },
  },
  hooks: {
    // Owls pay with the card, before any defence (the `cardCost` hook's state).
    cardCost: (state, pid, def, cost) => {
      const n = (def.kind === 'action' ? OWL_PLAY_COSTS[def.id] : OWL_BUILD_COSTS[def.id]) ?? 0;
      if (n === 0 || owlsOf(prin(state, pid)) < n) return [state, cost];
      return [payOwls(state, pid, n), cost];
    },
    // A sage beside a region whose number was rolled gains 1 owl (boosters add none).
    afterProduction: (state, die, events) => {
      let next = state.rivals.ext?.eraOfSages ? patchExt(state, (e) => ({ ...e, vigilanceAsked: [] })) : state;
      for (const pid of next.playerOrder) {
        let gained = 0;
        for (const s of sagesOf(prin(next, pid))) {
          if (s.region.die !== die || s.owls >= OWL_MAX) continue;
          let k: number;
          [next, k] = addOwlsAt(next, pid, s.loc, 1);
          gained += k;
        }
        if (gained > 0) log(events, pid, `sages gained ${owlWord(gained)}`);
      }
      return next;
    },
    afterCenterBuild: (state, pid, kind, _i, events) => (kind === 'city' ? takeManifesto(state, pid, events) : state),
    // The Duel: a Manifesto in hand is placed as soon as you have a city.
    onTurnStart: (state, pid, events) => (prin(state, pid).hand.some((c) => c.cardId === 'manifesto') ? takeManifesto(state, pid, events) : state),
    eventImmunity: (state, pid, eventId) => courageDecision(state, pid, eventId),
    // Courthouse: the Trade event's victim chooses what the holder takes.
    tradeEvent: (state, holder) => {
      const victim = opponentOf(state, holder);
      if (!hasPrincipalityCard(prin(state, victim), 'courthouse')) return undefined;
      const theirs = rivalsResourcesOf(prin(state, victim));
      const takeable = RIVALS_RESOURCES.reduce((n, r) => n + Math.min(theirs[r], storageRoom(prin(state, holder), r)), 0);
      if (takeable === 0) return null;
      // With the Era of Gold's Moneylender (the Duel) the Trade event takes 2.
      // ASSUMPTION: the Moneylender's "up to 2" is always 2 here (the holder
      // would never take fewer); the Courthouse only decides which.
      const want = hasPrincipalityCard(prin(state, holder), 'moneylender') ? 2 : 1;
      return { kind: 'set', playerId: victim, handler: 'eraOfSages.courthouse', cardId: 'courthouse', data: { holder, count: Math.min(want, takeable) } };
    },
    attackInterrupt: (state, _attacker, victimId, _def, action) => {
      const p = prin(state, victimId);
      if (!hasPrincipalityCard(p, 'groveOfPeace') || owlsOf(p) < GROVE_OWLS.groveOfPeace!) return null;
      return { kind: 'set', playerId: victimId, handler: 'eraOfSages.peace', cardId: 'groveOfPeace', data: { action } };
    },
    eventDie: (state, roller, events) => {
      const forced = ext(state).forcedEventDie;
      if (!forced) return state;
      let next = patchExt(state, (e) => {
        const { forcedEventDie: _f, ...rest } = e;
        return rest;
      });
      if (forced.pid !== roller) return next;
      next = patchRivals(next, (r) => ({ ...r, eventDie: forced.face }));
      log(events, roller, `Grove of Justice: the event die shows ${RIVALS_EVENT_DIE_LABEL[forced.face]}`);
      return next;
    },
    rollInterrupt: (state) => vigilanceDecision(state),
  },
};

function granaryIssue(state: RivalsGame, pid: PlayerId): string | null {
  const loc = ownCards(prin(state, pid)).find((x) => x.def.id === 'granary')?.loc;
  if (loc && usedThisTurn(state, useKey('granary', loc)) > 0) return 'Already used this turn';
  if (rivalsResourcesOf(prin(state, pid)).wheat < 1) return 'You have no grain to give';
  const opp = prin(state, opponentOf(state, pid));
  if (![...opp.topRegions, ...opp.bottomRegions].some((r) => r.resource === 'wheat' && r.stored === 0)) return "Your opponent's fields regions all hold grain";
  const theirs = rivalsResourcesOf(opp);
  const me = prin(state, pid);
  if (!RIVALS_RESOURCES.some((r) => r !== 'wheat' && theirs[r] > 0 && storageRoom(me, r) > 0)) return 'Your opponent has no other resource you could store';
  return null;
}

