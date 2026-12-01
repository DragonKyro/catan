import type { PlayerId, RivalsLocation, RivalsPending, RivalsPrincipality, RivalsResource } from '../../../../types';
import { RIVALS_RESOURCES } from '../../../../types';
import { rollDie } from '../../../../rng';
import { calculateVictoryPoints } from '../../../../scoring/points';
import { RIVALS_EVENT_NAMES } from '../../catalogue';
import {
  compact,
  demandFromOpponent,
  enqueue,
  eventImmunityDecision,
  gainEach,
  holdsPlayable,
  inTurnOrder,
  popDecision,
  resourceChoice,
  sendPlacedCardAway,
  toDiscard,
  unitsOf,
} from '../../core';
import {
  gainRivalsResource,
  hasPrincipalityCard,
  heroCount,
  isRivalsBuilding,
  isSiteLocation,
  opponentOf,
  patchPrincipality,
  placedCardsOf,
  principalityCards,
  rivalsResourcesOf,
  sameLocation,
  skillPoints,
  storageRoom,
  type RivalsGame,
} from '../../state';
import { eventRules } from '../rulesRegistry';
import type { RivalsSetRules } from '../rulesTypes';

// The Era of Turmoil's card effects and event (Rulebook pp. 23-24): the
// attacks, Sebastian, the defences (Lookout Tower, Heinrich), Irmgard,
// Chapels against Riots and Fire Brigades against the Arsonist.

// The buildings an Arsonist may burn: the opponent's buildings in a
// settlement/city (not in a city with a Fire Brigade), plus the opponent's
// foreign buildings on building sites of the attacker's own principality
// (`in` = the attacker; Age of Darkness p. 5). Region expansions, road
// complements, extraordinary sites, metropolises and marker cards are never
// "buildings in a settlement/city".
export function arsonistTargets(state: RivalsGame, attackerId: PlayerId): RivalsLocation[] {
  const oppId = opponentOf(state, attackerId);
  const opp = state.rivals.principalities[oppId]!;
  const own = placedCardsOf(opp)
    .filter((x) => {
      if (!isRivalsBuilding(x.def)) return false;
      const node = opp.settlements[x.settlementIndex]!;
      return !Object.values(node.slots).some((pl) => pl?.cardId === 'fireBrigade');
    })
    .map((x): RivalsLocation => ({ settlementIndex: x.settlementIndex, slot: x.slot }));
  const foreign = principalityCards(state.rivals.principalities[attackerId]!)
    .filter((x) => x.foreign && x.placed.owner === oppId && isSiteLocation(x.loc) && isRivalsBuilding(x.def))
    .map((x): RivalsLocation => ({ ...x.loc, in: attackerId }));
  return [...own, ...foreign];
}

function protectedByChapel(p: RivalsPrincipality, die: number | null): boolean {
  if (die === null) return false;
  return placedCardsOf(p).some((x) => x.def.riotsProtection?.includes(die));
}

// Riots for one player (p. 25): 1 or 2 units with strength or commerce
// points pay 1 gold, more pay 2; whoever doesn't pay puts one of them under
// a matching draw stack.
export function riotsDecision(state: RivalsGame, pid: PlayerId): RivalsPending | null {
  const p = state.rivals.principalities[pid]!;
  if (protectedByChapel(p, state.rivals.productionDie)) return null;
  const units = unitsOf(p, (x) => (x.def.strength ?? 0) > 0 || (x.def.commerce ?? 0) > 0);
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

const SEBASTIAN_EVENTS = ['riots', 'feud', 'fraternalFeuds'] as const;
const DEFENDED_ATTACKS = ['archer', 'arsonist', 'traitor'];

export const ERA_OF_TURMOIL_RULES: RivalsSetRules = {
  set: 'eraOfTurmoil',
  actions: {
    archer: {
      requirement: (state, pid) =>
        unitsOf(state.rivals.principalities[opponentOf(state, pid)]!, (x) => (x.def.strength ?? 0) >= 1).length > 0
          ? null
          : 'Your opponent has no unit with strength points',
      play: ({ state, opponentId }) => {
        const units = unitsOf(state.rivals.principalities[opponentId]!, (x) => (x.def.strength ?? 0) >= 1);
        if (units.length === 1) return sendPlacedCardAway(state, opponentId, units[0]!, 'stack', true);
        return enqueue(state, [{ kind: 'loseCard', playerId: opponentId, reason: 'archer', options: units }]);
      },
    },
    arsonist: {
      requirement: (state, pid) => (arsonistTargets(state, pid).length > 0 ? null : 'Your opponent has no unprotected building'),
      play: ({ state, playerId, opponentId, action }) => {
        const target = action.targetSlot;
        const host = (loc: RivalsLocation) => loc.in ?? opponentId;
        if (!target || !arsonistTargets(state, playerId).some((t) => sameLocation(t, target) && host(t) === host(target))) {
          throw new Error('Choose an unprotected building of your opponent');
        }
        return sendPlacedCardAway(state, host(target), target, 'stack', true);
      },
    },
    sebastian: {
      requirement: () => 'Play Sebastian when Riots, Feud or Fraternal Feuds is revealed',
      play: ({ state }) => state,
    },
    traitor: {
      requirement: (state, pid) =>
        state.rivals.principalities[opponentOf(state, pid)]!.hand.length > 0 ? null : 'Your opponent has no cards in hand',
      play: ({ state, playerId, opponentId }) =>
        enqueue(state, [{ kind: 'handPick', playerId, victimId: opponentId, reason: 'traitor' }]),
    },
    voyageOfPlunder: {
      // Not allowed when none of the opponent's resources fit in your regions (p. 24).
      requirement: (state, pid) => {
        const p = state.rivals.principalities[pid]!;
        const oppRes = rivalsResourcesOf(state.rivals.principalities[opponentOf(state, pid)]!);
        return RIVALS_RESOURCES.some((r) => oppRes[r] > 0 && storageRoom(p, r) > 0)
          ? null
          : 'None of your opponent’s resources would fit in your regions';
      },
      play: ({ before, state, playerId, opponentId, action }) => {
        const max = calculateVictoryPoints(before, opponentId, true) > calculateVictoryPoints(before, playerId, true) ? 2 : 1;
        return demandFromOpponent(state, playerId, opponentId, action.resources ?? [], max);
      },
    },
  },
  builds: {
    fairgrounds: {
      validate: ({ action }) => {
        if (action.resources && action.resources.length !== 2) throw new Error('Choose 2 resources');
      },
      onBuild: ({ state, playerId, opponentId, action }) => {
        if (skillPoints(state.rivals.principalities[playerId]!) <= skillPoints(state.rivals.principalities[opponentId]!)) return state;
        return gainEach(state, playerId, action.resources?.slice(0, 2) ?? ['ore', 'wheat']);
      },
    },
    titheBarn: {
      onBuild: ({ state, playerId, action }) => {
        const res: RivalsResource = action.resources?.[0] === 'sheep' ? 'sheep' : 'wheat';
        const heroes = heroCount(state.rivals.principalities[playerId]!);
        if (heroes <= 0) return state;
        return patchPrincipality(state, playerId, (pr) => gainRivalsResource(pr, res, heroes)[0]);
      },
    },
  },
  events: {
    riots: {
      resolve: (state) =>
        enqueue(
          state,
          compact(
            inTurnOrder(state).map((pid) => {
              const d = riotsDecision(state, pid);
              if (!d) return null;
              return eventImmunityDecision(state, pid, 'riots') ?? d;
            }),
          ),
        ),
      decisionFor: riotsDecision,
    },
  },
  decisions: {
    // Sebastian the Itinerant Preacher: play it (`use: true`) so the event
    // doesn't apply; otherwise it does.
    sebastian: {
      answer: (state, head, action, events) => {
        if (head.kind !== 'sebastian') throw new Error('Not a Sebastian decision');
        const pid = head.playerId;
        let next = popDecision(state);
        if (action.use) {
          const hand = next.rivals.principalities[pid]!.hand;
          const i = hand.findIndex((c) => c.cardId === 'sebastian' && !c.fresh);
          if (i < 0) throw new Error('You do not hold Sebastian');
          const card = hand[i]!;
          next = patchPrincipality(next, pid, (pr) => ({ ...pr, hand: pr.hand.filter((_, k) => k !== i) }));
          next = toDiscard(next, card);
          events.push({ kind: 'choice', playerId: pid, text: `played Sebastian: ${RIVALS_EVENT_NAMES[head.event]} does not apply` });
          return next;
        }
        const d = eventRules(head.event)?.decisionFor?.(next, pid) ?? null;
        return enqueue(next, compact([d]), true);
      },
    },
  },
  hooks: {
    // Sebastian: offered when Riots, Feud or Fraternal Feuds is revealed.
    eventImmunity: (state, pid, eventId) =>
      (SEBASTIAN_EVENTS as readonly string[]).includes(eventId) && holdsPlayable(state, pid, 'sebastian')
        ? { kind: 'sebastian', playerId: pid, event: eventId as (typeof SEBASTIAN_EVENTS)[number] }
        : null,
    // Lookout Tower (1-2) / Heinrich the Sentinel (3-5) against Archer,
    // Arsonist and Traitor: one die roll for both.
    defendAttack: (state, _attackerId, victimId, def) => {
      if (!DEFENDED_ATTACKS.includes(def.id)) return [state, false];
      const victim = state.rivals.principalities[victimId]!;
      const tower = hasPrincipalityCard(victim, 'lookoutTower');
      const heinrich = hasPrincipalityCard(victim, 'heinrich');
      if (!tower && !heinrich) return [state, false];
      const [die, rng] = rollDie(state.rngState);
      return [{ ...state, rngState: rng }, (tower && die <= 2) || (heinrich && die >= 3 && die <= 5)];
    },
    // Irmgard: losing a card to an attack or an event pays 1 resource of choice.
    afterCardLost: (state, ownerId, placed, byOpponentOrEvent) => {
      if (!byOpponentOrEvent || placed.cardId === 'irmgard') return state;
      if (!hasPrincipalityCard(state.rivals.principalities[ownerId]!, 'irmgard')) return state;
      const choice = resourceChoice(state, ownerId, 'irmgard', 1);
      return choice ? enqueue(state, [choice], true) : state;
    },
  },
};
