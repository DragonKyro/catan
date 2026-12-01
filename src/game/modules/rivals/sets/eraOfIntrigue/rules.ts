import type {
  PlayerId,
  RivalsCardRef,
  RivalsLocation,
  RivalsLogEvent,
  RivalsPending,
  RivalsResource,
  RivalsThemeSet,
} from '../../../../types';
import { RIVALS_RESOURCES } from '../../../../types';
import { calculateVictoryPoints } from '../../../../scoring/points';
import { RIVALS_CARDS, RIVALS_EVENT_NAMES, rivalsStackLabel } from '../../catalogue';
import {
  compact,
  enqueue,
  holds,
  inTurnOrder,
  markUsedThisTurn,
  namesOf,
  popDecision,
  putUnderStack,
  resourceChoice,
  sendPlacedCardAway,
  toDiscard,
  transfer,
  unitsOf,
  usedThisTurn,
  locationKey,
} from '../../core';
import {
  cardAtLocation,
  exchangePickCost,
  handLimit,
  hasPrincipalityCard,
  isRivalsBuilding,
  isRivalsUnit,
  isSiteLocation,
  largestRegionRoom,
  legalLocationsIn,
  ownCards,
  patchPrincipality,
  patchRivals,
  payRivalsResources,
  rivalsResourcesOf,
  regionsBesideLocation,
  sameLocation,
  type RivalsGame,
} from '../../state';
import type { RivalsSetRules } from '../rulesTypes';
import {
  cardsInStacks,
  chooseStackDecision,
  drawDecision,
  drawTop,
  extOf,
  gain,
  handLost,
  hasCity,
  levelOf,
  liftCard,
  masterMerchantsAlliance,
  opponent,
  patchExt,
  payFromRegion,
  pilgrimageRefill,
  prin,
  putCard,
  regionAt,
  setLevelAt,
  stacksFor,
  takeFromStack,
  type ChooseStackData,
  type PickFromStackData,
} from './darkness';

// The Era of Intrigue's card effects and events (Age of Darkness pp. 8-11);
// the generic Age of Darkness decisions (drawing cards, choosing a stack and
// picking from it) are registered here too.

const SET: RivalsThemeSet = 'eraOfIntrigue';

export interface IntrigueExt {
  // Michael the Master Builder: the resources the next building's price
  // pays with gold instead (this turn).
  michael?: { playerId: PlayerId; resources: RivalsResource[] };
  // Good Neighbors: the draw stacks whose top card lies face up (stack id →
  // that card; it stays revealed while it's still on top).
  revealed?: Record<string, string>;
}

export const intrigueExt = (state: RivalsGame): Partial<IntrigueExt> => extOf<IntrigueExt>(state, SET);

// The face-up top card of a draw stack (Good Neighbors), or null.
export function revealedTop(state: RivalsGame, stackId: string): string | null {
  const id = intrigueExt(state).revealed?.[stackId];
  const st = state.rivals.drawStacks.find((x) => x.id === stackId);
  return id && st && st.cards[0] === id ? id : null;
}

// Action cards that can cost their victim a hand card or a placed card (the
// Master of the Brotherhood's tax). ASSUMPTION: the books' such action cards
// (the Basic Set and the six Theme Sets known when this was written).
export const CARD_LOSS_ACTIONS: readonly string[] = ['archer', 'arsonist', 'traitor', 'missionary', 'odinsPriest'];

const vp = (state: RivalsGame, pid: PlayerId) => calculateVictoryPoints(state, pid, true);

// The Master of the Brotherhood's price for `pid` playing `cardId` (0 = none).
export function brotherhoodTax(state: RivalsGame, pid: PlayerId, cardId: string): number {
  if (!CARD_LOSS_ACTIONS.includes(cardId)) return 0;
  const oppId = opponent(state, pid);
  if (!hasPrincipalityCard(prin(state, oppId), 'masterOfTheBrotherhood')) return 0;
  return 2 * Math.max(0, vp(state, pid) - vp(state, oppId));
}

export function heroLocations(state: RivalsGame, pid: PlayerId): RivalsLocation[] {
  return unitsOf(prin(state, pid), (x) => x.def.kind === 'unitHero');
}

export function greatThingsteadInPlay(state: RivalsGame): boolean {
  return state.playerOrder.some((pid) => hasPrincipalityCard(prin(state, pid), 'greatThingstead'));
}

// Hand cards that are action cards or units (Odin's Priest, Godfrey).
export function actionOrUnit(cardId: string): boolean {
  const def = RIVALS_CARDS[cardId];
  return !!def && (def.kind === 'action' || isRivalsUnit(def));
}

const cardOrEvent = (id: string | undefined): string => (id ? (RIVALS_CARDS[id]?.name ?? RIVALS_EVENT_NAMES[id] ?? id) : 'Card');

const name = (state: RivalsGame, pid: PlayerId) => state.players.find((p) => p.id === pid)?.name ?? pid;

// Put hand cards (by index) of `pid` under draw stacks (`stackIds[k]` for
// the k-th, default the first stack with its back).
function handUnderStacks(state: RivalsGame, pid: PlayerId, indices: readonly number[], stackIds: readonly (string | undefined)[] = []): RivalsGame {
  const hand = prin(state, pid).hand;
  const cards = indices.map((i) => hand[i]!);
  let next = patchPrincipality(state, pid, (p) => ({ ...p, hand: p.hand.filter((_, i) => !indices.includes(i)) }));
  cards.forEach((c, k) => {
    const want = stackIds[k];
    if (want && !stacksFor(next, c.set).includes(want)) throw new Error('Put each card under a draw stack with the same back');
    next = putUnderStack(next, c, want);
  });
  return next;
}

// Every hand card in `indices` has only one stack it may go under.
function noStackChoice(state: RivalsGame, pid: PlayerId, indices: readonly number[]): boolean {
  const hand = prin(state, pid).hand;
  return indices.every((i) => stacksFor(state, hand[i]!.set).length <= 1);
}

// Missionary: the attacker places the taken hero (or discards it).
function missionaryTaken(state: RivalsGame, attacker: PlayerId, victim: PlayerId, loc: RivalsLocation, events: RivalsLogEvent[]): RivalsGame {
  const [next, card] = liftCard(state, victim, loc, true);
  const def = RIVALS_CARDS[card.cardId]!;
  events.push({ kind: 'choice', playerId: victim, text: `Missionary: gave up ${def.name}` });
  const me = prin(next, attacker);
  if (legalLocationsIn(me, me, def).length === 0) {
    events.push({ kind: 'choice', playerId: attacker, text: `Missionary: ${def.name} goes to the discard pile (no room)` });
    return toDiscard(next, { cardId: card.cardId, set: card.set });
  }
  return enqueue(next, [{ kind: 'set', playerId: attacker, handler: 'eraOfIntrigue.missionaryPlace', cardId: 'missionary', data: { cardId: card.cardId, set: card.set } }], true);
}

// Religious Dispute for one player: how many cards a Church / Temple keeps.
export function religiousDisputeKeep(state: RivalsGame, pid: PlayerId): number {
  const p = prin(state, pid);
  return (hasPrincipalityCard(p, 'church') ? 2 : 0) + (hasPrincipalityCard(p, 'odinsTemple') ? 2 : 0);
}

// The second exchange of an Odin's Fountain (end of the turn, after the first).
export function fountainExchangeIssue(state: RivalsGame, pid: PlayerId): string | null {
  if (state.phase !== 'rivalsEndOfTurn' || state.playerOrder[state.currentPlayerIndex] !== pid) return 'At the end of your turn';
  const p = prin(state, pid);
  if (!hasPrincipalityCard(p, 'odinsFountain')) return 'Requires Odin’s Fountain';
  if (!state.rivals.exchangedThisTurn) return 'Exchange your first card first';
  if (usedThisTurn(state, 'odinsFountain') > 0) return 'You already exchanged 2 cards';
  if (p.hand.length !== handLimit(p)) return 'Exchange once your hand is at its limit';
  if (cardsInStacks(state) === 0) return 'The draw stacks are empty';
  return null;
}

export const ERA_OF_INTRIGUE_RULES: RivalsSetRules = {
  set: SET,
  actions: {
    bishop: {
      requirement: (state, pid) => (rivalsResourcesOf(prin(state, opponent(state, pid))).gold > 0 ? null : 'Your opponent has no gold'),
      play: ({ state, playerId, opponentId, events }) => {
        let [next, moved] = transfer(state, opponentId, playerId, ['gold']);
        const room = largestRegionRoom(prin(next, playerId), 'gold');
        let got = 0;
        [next, got] = gain(next, playerId, 'gold', room);
        events.push({ kind: 'choice', playerId, text: `Bishop: took ${moved.length} gold from ${name(state, opponentId)} and ${got} more gold` });
        return next;
      },
    },
    michael: {
      requirement: (state, pid) => (rivalsResourcesOf(prin(state, pid)).gold >= 1 ? null : 'You need gold to pay with'),
      play: ({ state, playerId, action, events }) => {
        const res = action.resources ?? [];
        if (res.length < 1 || res.length > 3 || res.includes('gold')) throw new Error('Choose 1-3 resources (not gold) to pay with gold');
        if (rivalsResourcesOf(prin(state, playerId)).gold < res.length) throw new Error(`You need ${res.length} gold`);
        events.push({ kind: 'choice', playerId, text: `Michael the Master Builder: the next building costs gold instead of ${namesOf(res)}` });
        return patchExt<IntrigueExt>(state, SET, (e) => ({ ...e, michael: { playerId, resources: [...res] } }));
      },
    },
    missionary: {
      requirement: (state, pid) => (heroLocations(state, opponent(state, pid)).length > 0 ? null : 'Your opponent has no hero'),
      play: ({ state, playerId, opponentId, events }) => {
        const heroes = heroLocations(state, opponentId);
        if (heroes.length === 1) return missionaryTaken(state, playerId, opponentId, heroes[0]!, events);
        return enqueue(state, [{ kind: 'set', playerId: opponentId, handler: 'eraOfIntrigue.missionaryPick', cardId: 'missionary', data: { attacker: playerId } }]);
      },
    },
    odinsPriest: {
      requirement: (state, pid) => (prin(state, opponent(state, pid)).hand.length > 0 ? null : 'Your opponent has no cards in hand'),
      play: ({ state, playerId, opponentId, events }) => {
        const hand = prin(state, opponentId).hand;
        const losing = hand.map((c, i) => (actionOrUnit(c.cardId) ? i : -1)).filter((i) => i >= 0);
        events.push({
          kind: 'choice',
          playerId: opponentId,
          text: `Odin’s Priest: showed their hand to ${name(state, playerId)} — ${losing.length} action card${losing.length === 1 ? '' : 's'} / unit${losing.length === 1 ? '' : 's'} go under the stacks`,
        });
        if (losing.length === 0) return state;
        if (noStackChoice(state, opponentId, losing)) return handLost(handUnderStacks(state, opponentId, losing), opponentId, losing.length, events);
        return enqueue(state, [{ kind: 'set', playerId: opponentId, handler: 'eraOfIntrigue.underStacks', cardId: 'odinsPriest', data: { indices: losing } }]);
      },
    },
    priestessOfTheNorns: {
      requirement: (state) => (cardsInStacks(state) > 0 ? null : 'The draw stacks are empty'),
      play: ({ state, playerId }) => enqueue(state, [chooseStackDecision(playerId, 'priestessOfTheNorns', { max: 2, min: 0 })]),
    },
  },
  builds: {
    abbeyBrewery: { requirement: (state, pid) => (hasCity(prin(state, pid)) ? null : 'Requires a city') },
    greatThingstead: {
      requirement: (state, pid) => {
        const p = prin(state, pid);
        return hasPrincipalityCard(p, 'church') && hasPrincipalityCard(p, 'odinsTemple') ? null : 'Requires a Church and Odin’s Temple';
      },
    },
    masterOfTheBrotherhood: {
      requirement: (state, pid) => (hasPrincipalityCard(prin(state, pid), 'abbey') ? 'Not with an Abbey' : null),
    },
    godfrey: { onBuild: ({ state }) => markUsedThisTurn(state, 'new:godfrey') },
    bishopsSee: {
      onBuild: ({ state, playerId, opponentId }) =>
        unitsOf(prin(state, opponentId)).length > 0
          ? enqueue(state, [{ kind: 'set', playerId, handler: 'eraOfIntrigue.bishopsSee', cardId: 'bishopsSee' }])
          : state,
    },
    church: {
      onBuild: ({ state, playerId }) => enqueue(state, compact([resourceChoice(state, playerId, 'card', 2, { min: 0, allowed: ['gold'], cardId: 'church' })])),
    },
    odinsTemple: {
      onBuild: ({ state, playerId }) => (cardsInStacks(state) > 0 ? enqueue(state, [drawDecision(playerId, 1, 'odinsTemple')]) : state),
    },
    bran: {
      onBuild: ({ state, playerId }) => {
        const n = Math.min(2, cardsInStacks(state));
        return n > 0 ? enqueue(state, [drawDecision(playerId, n, 'bran')]) : state;
      },
    },
  },
  abilities: {
    // Pay 2 grain from its fields region: turn it to another side (level).
    abbeyBrewery: {
      usable: ({ state, playerId, location }) => {
        if (isSiteLocation(location) || location.at !== 'region') return 'Not beside a region';
        const reg = regionAt(prin(state, playerId), location.row, location.index);
        return (reg?.stored ?? 0) >= 2 ? null : 'Its fields region needs 2 grain';
      },
      use: ({ state, playerId, location, placed, action, events }) => {
        if (isSiteLocation(location) || location.at !== 'region') throw new Error('Not beside a region');
        const to = action.option ?? 0;
        const cur = levelOf(placed);
        if (to < 1 || to > 4 || to === cur) throw new Error('Choose another side (level 1-4)');
        let next = payFromRegion(state, playerId, location.row, location.index, 2);
        next = setLevelAt(next, playerId, location, to);
        events.push({ kind: 'choice', playerId, text: 'Abbey Brewery: paid 2 grain and turned it' });
        return next;
      },
    },
    // Grain of his fields region: 2:1, or (Grain Mill beside it) 1:1 once a turn.
    reinerTheMiller: {
      usable: ({ state, playerId, location, ability }) => {
        if (isSiteLocation(location) || location.at !== 'region') return 'Not beside a region';
        const reg = regionAt(prin(state, playerId), location.row, location.index);
        const oneToOne = (): string | null => {
          if (!grainMillBeside(state, playerId, location)) return 'Needs a Grain Mill beside this fields region';
          if (usedThisTurn(state, `reinerTheMiller@${locationKey(location)}`) > 0) return 'Already traded 1:1 this turn';
          return (reg?.stored ?? 0) >= 1 ? null : 'This fields region holds no grain';
        };
        const twoToOne = (): string | null => ((reg?.stored ?? 0) >= 2 ? null : 'This fields region needs 2 grain');
        if (ability === 'trade1') return oneToOne();
        if (ability === 'trade2') return twoToOne();
        return twoToOne() === null || oneToOne() === null ? null : twoToOne();
      },
      use: ({ state, playerId, location, action, events }) => {
        if (isSiteLocation(location) || location.at !== 'region') throw new Error('Not beside a region');
        const receive = action.resources?.[0];
        if (!receive || receive === 'wheat') throw new Error('Choose a resource other than grain');
        const one = action.ability === 'trade1';
        let next = state;
        if (one) next = markUsedThisTurn(next, `reinerTheMiller@${locationKey(location)}`);
        next = payFromRegion(next, playerId, location.row, location.index, one ? 1 : 2);
        const [after, got] = gain(next, playerId, receive, 1);
        if (got === 0) throw new Error(`No room to store ${receive}`);
        events.push({ kind: 'trade', playerId, text: `Reiner the Miller: traded ${one ? 1 : 2} grain → ${receive}` });
        return one ? after : masterMerchantsAlliance(after, playerId, 'wheat', 2, events);
      },
    },
    // Once a turn: pay 1 resource (not gold), receive up to 2 gold.
    judith: {
      usable: ({ state, playerId, location }) => {
        if (usedThisTurn(state, `judith@${locationKey(location)}`) > 0) return 'Already used this turn';
        const have = rivalsResourcesOf(prin(state, playerId));
        return RIVALS_RESOURCES.some((r) => r !== 'gold' && have[r] > 0) ? null : 'You have no resource (other than gold) to pay';
      },
      use: ({ state, playerId, location, action, events }) => {
        const pay = action.giveResources?.[0];
        if (!pay || pay === 'gold') throw new Error('Pay 1 resource other than gold');
        let next = markUsedThisTurn(state, `judith@${locationKey(location)}`);
        next = patchPrincipality(next, playerId, (p) => payRivalsResources(p, { [pay]: 1 }));
        const [after, got] = gain(next, playerId, 'gold', 2);
        events.push({ kind: 'choice', playerId, text: `Judith: paid 1 ${pay}, took ${got} gold` });
        return after;
      },
    },
    // In a later turn: 1 gold to look at the opponent's hand (take 1 unit or
    // action card, then Godfrey leaves). ASSUMPTION: once a turn.
    godfrey: {
      usable: ({ state, playerId, opponentId }) => {
        if (usedThisTurn(state, 'new:godfrey') > 0) return 'Only in your later turns';
        if (usedThisTurn(state, 'godfrey') > 0) return 'Already used this turn';
        if (rivalsResourcesOf(prin(state, playerId)).gold < 1) return 'Costs 1 gold';
        return prin(state, opponentId).hand.length > 0 ? null : 'Your opponent has no cards in hand';
      },
      use: ({ state, playerId, location, events }) => {
        let next = markUsedThisTurn(state, 'godfrey');
        next = patchPrincipality(next, playerId, (p) => payRivalsResources(p, { gold: 1 }));
        events.push({ kind: 'choice', playerId, text: 'Godfrey the Intriguer: paid 1 gold to look at the opponent’s hand' });
        return enqueue(next, [{ kind: 'set', playerId, handler: 'eraOfIntrigue.godfrey', cardId: 'godfrey', data: { loc: location } }]);
      },
    },
  },
  events: {
    goodNeighbors: {
      resolve: (state, _roller, events) => {
        const revealed: Record<string, string> = {};
        for (const st of state.rivals.drawStacks) {
          if (st.cards.length === 0) continue;
          // A card already face up on top stays (no further card is revealed).
          revealed[st.id] = revealedTop(state, st.id) ?? st.cards[0]!;
        }
        let next = patchExt<IntrigueExt>(state, SET, (e) => ({ ...e, revealed }));
        events.push({ kind: 'eventCard', playerId: _roller, text: 'Good Neighbors: the top cards of the draw stacks lie face up' });
        const items: RivalsPending[] = [];
        for (const pid of inTurnOrder(next)) {
          const p = prin(next, pid);
          if (hasPrincipalityCard(p, 'pilgrimageSite')) {
            const c = resourceChoice(next, pid, 'card', 1, { cardId: 'goodNeighbors' });
            if (c) items.push(c);
          }
          if (hasPrincipalityCard(p, 'odinsFountain') && cardsInStacks(next) > 0) {
            items.push({ kind: 'set', playerId: pid, handler: 'eraOfIntrigue.fountainDraw', cardId: 'goodNeighbors' });
          }
        }
        next = enqueue(next, items);
        return next;
      },
    },
    religiousDispute: {
      resolve: (state, roller, events) => {
        if (greatThingsteadInPlay(state)) {
          events.push({ kind: 'eventCard', playerId: roller, text: 'Religious Dispute: the Great Thingstead keeps the peace' });
          return state;
        }
        let next = state;
        const items: RivalsPending[] = [];
        const refills: PlayerId[] = [];
        for (const pid of inTurnOrder(state)) {
          const p = prin(next, pid);
          if (!hasCity(p)) continue;
          const keep = religiousDisputeKeep(next, pid);
          if (p.hand.length > keep) {
            const lose = p.hand.map((_, i) => i);
            if (keep === 0 && noStackChoice(next, pid, lose)) {
              next = handUnderStacks(next, pid, lose);
              events.push({ kind: 'choice', playerId: pid, text: `Religious Dispute: put ${lose.length} card${lose.length === 1 ? '' : 's'} under the stacks` });
              refills.push(pid);
            } else {
              items.push({ kind: 'set', playerId: pid, handler: 'eraOfIntrigue.religiousDispute', cardId: 'religiousDispute', data: { keep } });
            }
          }
          if (hasPrincipalityCard(p, 'sacrificialSite')) {
            items.push(...compact([resourceChoice(next, pid, 'card', 3, { min: 0, allowed: ['sheep'], cardId: 'religiousDispute' })]));
          }
          if (hasPrincipalityCard(p, 'bishopsSee')) {
            items.push(...compact([resourceChoice(next, pid, 'card', 3, { min: 0, allowed: ['gold'], cardId: 'religiousDispute' })]));
          }
        }
        next = enqueue(next, items);
        for (const pid of refills) next = handLost(next, pid, 1, events);
        return next;
      },
    },
  },
  decisions: {
    // Draw `count` top cards from the stacks of your choice (`stackIds`, one per card).
    'eraOfIntrigue.draw': {
      answer: (state, head, action, events) => {
        if (head.kind !== 'set') throw new Error('Not a draw decision');
        const want = Math.min((head.data as { count: number }).count, cardsInStacks(state));
        const ids = action.stackIds ?? [];
        if (ids.length !== want) throw new Error(`Choose a draw stack for each of the ${want} card(s)`);
        let next = popDecision(state);
        for (const id of ids) next = drawTop(next, head.playerId, id);
        events.push({ kind: 'choice', playerId: head.playerId, text: `${cardOrEvent(head.cardId)}: drew ${want} card${want === 1 ? '' : 's'}` });
        return next;
      },
    },
    // Choose a draw stack (blind); then look through it and pick cards.
    'eraOfIntrigue.chooseStack': {
      answer: (state, head, action) => {
        if (head.kind !== 'set') throw new Error('Not a stack choice');
        const data = head.data as ChooseStackData;
        const st = state.rivals.drawStacks.find((x) => x.id === action.stackId);
        if (!st || st.cards.length === 0) throw new Error('Choose a draw stack with cards');
        if (data.exclude?.includes(st.id)) throw new Error('Choose a different draw stack than your opponent');
        const next = popDecision(state);
        const pick: PickFromStackData = { ...data, stackId: st.id };
        return enqueue(next, [{ kind: 'set', playerId: head.playerId, handler: 'eraOfIntrigue.pickFromStack', ...(head.cardId ? { cardId: head.cardId } : {}), data: pick }], true);
      },
    },
    'eraOfIntrigue.pickFromStack': {
      answer: (state, head, action, events) => {
        if (head.kind !== 'set') throw new Error('Not a stack pick');
        const data = head.data as PickFromStackData;
        const st = state.rivals.drawStacks.find((x) => x.id === data.stackId)!;
        const idx = action.cardIndices ?? [];
        const max = Math.min(data.max, st.cards.length);
        const min = Math.min(data.min, max);
        if (idx.length < min || idx.length > max) throw new Error(min === max ? `Take ${max} card(s)` : `Take up to ${max} card(s)`);
        let next = popDecision(state);
        next = takeFromStack(next, head.playerId, st.id, idx);
        events.push({ kind: 'choice', playerId: head.playerId, text: `${cardOrEvent(head.cardId)}: took ${idx.length} card${idx.length === 1 ? '' : 's'} from the ${rivalsStackLabel(st)}` });
        const [first, ...rest] = data.next ?? [];
        const exclude = [...(data.exclude ?? []), st.id];
        // The next player chooses a different stack (if one still has cards).
        if (first && next.rivals.drawStacks.some((x) => x.cards.length > 0 && !exclude.includes(x.id))) {
          next = enqueue(next, [chooseStackDecision(first.playerId, head.cardId ?? '', { max: first.max, min: first.min, exclude, next: rest })], true);
        }
        return next;
      },
    },
    // Missionary: the victim names the hero they give up.
    'eraOfIntrigue.missionaryPick': {
      answer: (state, head, action, events) => {
        if (head.kind !== 'set') throw new Error('Not a Missionary decision');
        const site = action.site;
        if (!site || !heroLocations(state, head.playerId).some((h) => sameLocation(h, site))) throw new Error('Choose one of your heroes');
        const attacker = (head.data as { attacker: PlayerId }).attacker;
        return missionaryTaken(popDecision(state), attacker, head.playerId, site, events);
      },
    },
    // Missionary: place the hero in your principality (`site`) or discard it (no `site`).
    'eraOfIntrigue.missionaryPlace': {
      answer: (state, head, action, events) => {
        if (head.kind !== 'set') throw new Error('Not a Missionary decision');
        const card = head.data as RivalsCardRef;
        const def = RIVALS_CARDS[card.cardId]!;
        let next = popDecision(state);
        const me = prin(next, head.playerId);
        if (!action.site) {
          events.push({ kind: 'choice', playerId: head.playerId, text: `Missionary: put ${def.name} on the discard pile` });
          return toDiscard(next, card);
        }
        const site = action.site;
        if (!legalLocationsIn(me, me, def).some((l) => sameLocation(l, site))) throw new Error(`${def.name} can't go there`);
        next = patchPrincipality(next, head.playerId, (p) => putCard(p, site, { cardId: card.cardId, set: card.set }));
        events.push({ kind: 'choice', playerId: head.playerId, text: `Missionary: placed ${def.name} in their principality` });
        return next;
      },
    },
    // Odin's Priest (and other forced losses): the stacks the cards go under.
    'eraOfIntrigue.underStacks': {
      answer: (state, head, action, events) => {
        if (head.kind !== 'set') throw new Error('Not a stack decision');
        const indices = (head.data as { indices: number[] }).indices;
        const next = handUnderStacks(popDecision(state), head.playerId, indices, action.stackIds ?? []);
        events.push({ kind: 'choice', playerId: head.playerId, text: `put ${indices.length} card${indices.length === 1 ? '' : 's'} under the draw stacks` });
        return handLost(next, head.playerId, indices.length, events);
      },
    },
    // Godfrey: take 0 or 1 unit / action card from the opponent's hand.
    'eraOfIntrigue.godfrey': {
      answer: (state, head, action, events) => {
        if (head.kind !== 'set') throw new Error('Not a Godfrey decision');
        const pid = head.playerId;
        const oppId = opponent(state, pid);
        const idx = action.handIndices ?? [];
        let next = popDecision(state);
        if (idx.length === 0) {
          events.push({ kind: 'choice', playerId: pid, text: 'Godfrey: took no card' });
          return next;
        }
        const hand = prin(next, oppId).hand;
        const i = idx[0]!;
        if (idx.length > 1 || !hand[i] || !actionOrUnit(hand[i]!.cardId)) throw new Error('Take 1 unit or action card');
        const { fresh: _f, ...card } = hand[i]!;
        next = patchPrincipality(next, oppId, (p) => ({ ...p, hand: p.hand.filter((_, k) => k !== i) }));
        next = patchPrincipality(next, pid, (p) => ({ ...p, hand: [...p.hand, card] }));
        const loc = (head.data as { loc: RivalsLocation }).loc;
        if (cardAtLocation(prin(next, pid), loc)?.cardId === 'godfrey') next = sendPlacedCardAway(next, pid, loc, 'discard', false);
        events.push({ kind: 'choice', playerId: pid, text: 'Godfrey: took a card and went to the discard pile' });
        return handLost(next, oppId, 1, events);
      },
    },
    // Bishop's See: name up to 3 of the opponent's units (they discard one), or skip.
    'eraOfIntrigue.bishopsSee': {
      answer: (state, head, action, events) => {
        if (head.kind !== 'set') throw new Error('Not a Bishop’s See decision');
        const oppId = opponent(state, head.playerId);
        const next = popDecision(state);
        if (action.use === false || !action.sites) {
          events.push({ kind: 'choice', playerId: head.playerId, text: 'Bishop’s See: named no units' });
          return next;
        }
        const all = unitsOf(prin(next, oppId));
        const want = Math.min(3, all.length);
        const sites = action.sites.filter((s, i) => action.sites!.findIndex((t) => sameLocation(s, t)) === i);
        if (sites.length !== want || !sites.every((s) => all.some((u) => sameLocation(u, s)))) throw new Error(`Name ${want} of your opponent's units`);
        return enqueue(next, [{ kind: 'loseCard', playerId: oppId, reason: 'card', cardId: 'bishopsSee', options: sites, toDiscard: true }], true);
      },
    },
    // Good Neighbors: the Odin's Fountain owner may draw 1 card (`stackId`; none = skip).
    'eraOfIntrigue.fountainDraw': {
      answer: (state, head, action, events) => {
        if (head.kind !== 'set') throw new Error('Not a Good Neighbors decision');
        const next = popDecision(state);
        if (!action.stackId) return next;
        events.push({ kind: 'choice', playerId: head.playerId, text: 'Good Neighbors: drew a card (Odin’s Fountain)' });
        return drawTop(next, head.playerId, action.stackId);
      },
    },
    // Religious Dispute: keep up to `keep` cards (`handIndices`), the rest go
    // under matching stacks (`stackIds`, in hand order of the rest).
    'eraOfIntrigue.religiousDispute': {
      answer: (state, head, action, events) => {
        if (head.kind !== 'set') throw new Error('Not a Religious Dispute decision');
        const keep = (head.data as { keep: number }).keep;
        const pid = head.playerId;
        const hand = prin(state, pid).hand;
        const kept = action.handIndices ?? [];
        if (kept.length > keep || !kept.every((i, k) => i >= 0 && i < hand.length && kept.indexOf(i) === k)) {
          throw new Error(`Keep up to ${keep} cards`);
        }
        const lose = hand.map((_, i) => i).filter((i) => !kept.includes(i));
        const next = handUnderStacks(popDecision(state), pid, lose, action.stackIds ?? []);
        events.push({ kind: 'choice', playerId: pid, text: `Religious Dispute: kept ${kept.length}, put ${lose.length} card${lose.length === 1 ? '' : 's'} under the stacks` });
        return handLost(next, pid, lose.length, events);
      },
    },
  },
  setActions: {
    // Odin's Fountain: a second exchange at the end of the turn (the same
    // fields as `rivalsExchange`).
    exchange2: (state, action, events) => {
      const pid = action.playerId;
      const issue = fountainExchangeIssue(state, pid);
      if (issue) throw new Error(`Odin’s Fountain: ${issue}`);
      const params = (action.params ?? {}) as { putHandIndex?: number; putStackId?: string; takeStackId?: string; pickIndex?: number; payResources?: RivalsResource[] };
      const p = prin(state, pid);
      const card = params.putHandIndex !== undefined ? p.hand[params.putHandIndex] : undefined;
      if (!card) throw new Error('Pick the card to exchange');
      let me = { ...p, hand: p.hand.filter((_, i) => i !== params.putHandIndex) };
      if (params.pickIndex !== undefined) {
        const n = exchangePickCost(me);
        const pay = params.payResources ?? [];
        if (pay.length !== n) throw new Error(`Pay ${n} resource(s) to choose a card`);
        if (!holds(rivalsResourcesOf(me), pay)) throw new Error('You do not have those resources');
        for (const r of pay) me = payRivalsResources(me, { [r]: 1 });
      }
      let next = markUsedThisTurn(state, 'odinsFountain');
      next = putUnderStack(patchPrincipality(next, pid, () => me), card, params.putStackId);
      const take = next.rivals.drawStacks.find((st) => st.id === params.takeStackId);
      if (!take || take.cards.length === 0) throw new Error('That draw stack is empty');
      const index = params.pickIndex ?? 0;
      const taken = take.cards[index];
      if (!taken) throw new Error('Pick a card from that stack');
      next = patchRivals(next, (r) => ({
        ...r,
        drawStacks: r.drawStacks.map((st) => (st.id === take.id ? { ...st, cards: st.cards.filter((_, i) => i !== index) } : st)),
      }));
      next = patchPrincipality(next, pid, (pr) => ({ ...pr, hand: [...pr.hand, { cardId: taken, set: take.set, fresh: true }] }));
      events.push({ kind: 'exchange', playerId: pid, text: 'exchanged a second card (Odin’s Fountain)' });
      return next;
    },
  },
  hooks: {
    // The Great Thingstead stops every attack card; the Master of the
    // Brotherhood and the Abbey exclude each other.
    cardRequirement: (state, pid, def) => {
      if (def.attack && greatThingsteadInPlay(state)) return 'The Great Thingstead: no attack cards may be played';
      if (def.id === 'abbey' && hasPrincipalityCard(prin(state, pid), 'masterOfTheBrotherhood')) return 'Not with the Master of the Brotherhood';
      const tax = brotherhoodTax(state, pid, def.id);
      if (tax > rivalsResourcesOf(prin(state, pid)).gold) return `The Master of the Brotherhood: costs ${tax} gold`;
      return null;
    },
    cardCost: (state, pid, def, cost) => {
      let next = state;
      let c = cost;
      // Michael: gold instead of the chosen resources, on the first building
      // whose price includes one of them.
      const m = intrigueExt(state).michael;
      if (m && m.playerId === pid && isRivalsBuilding(def) && m.resources.some((r) => (c[r] ?? 0) > 0)) {
        c = { ...c };
        for (const r of m.resources) {
          if ((c[r] ?? 0) <= 0) continue;
          c[r] = c[r]! - 1;
          c.gold = (c.gold ?? 0) + 1;
        }
        next = patchExt<IntrigueExt>(next, SET, (e) => {
          const { michael: _done, ...rest } = e;
          return rest;
        });
      }
      // The Master of the Brotherhood: 2 gold per VP the player leads by;
      // its owner gets 1 of it. ASSUMPTION: nothing to pay, nothing received.
      const tax = def.kind === 'action' ? brotherhoodTax(state, pid, def.id) : 0;
      if (tax > 0) {
        c = { ...c, gold: (c.gold ?? 0) + tax };
        next = gain(next, opponent(state, pid), 'gold', 1)[0];
      }
      return [next, c];
    },
    afterHandLoss: (state, pid) => pilgrimageRefill(state, pid),
    // Michael's gold lasts the turn; face-up tops that were drawn are forgotten.
    onTurnEnd: (state) => {
      const ext = intrigueExt(state);
      if (!ext.michael && !ext.revealed) return state;
      return patchExt<IntrigueExt>(state, SET, (e) => {
        const { michael: _gone, revealed, ...rest } = e;
        const still = Object.fromEntries(Object.entries(revealed ?? {}).filter(([id]) => revealedTop(state, id)));
        return Object.keys(still).length > 0 ? { ...rest, revealed: still } : rest;
      });
    },
  },
};

// A Grain Mill of yours beside the fields region at `loc`.
function grainMillBeside(state: RivalsGame, pid: PlayerId, loc: Extract<RivalsLocation, { at: 'region' }>): boolean {
  const p = prin(state, pid);
  return ownCards(p).some(
    (x) => x.def.id === 'grainMill' && regionsBesideLocation(p, x.loc).some((r) => r.row === loc.row && r.index === loc.index),
  );
}
