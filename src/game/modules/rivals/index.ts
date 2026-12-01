import type {
  EndTurnAction,
  GameState,
  PlayerId,
  RivalsBuildCenterAction,
  RivalsCardRef,
  RivalsChooseAction,
  RivalsEventDieFace,
  RivalsExchangeAction,
  RivalsLocation,
  RivalsLogEvent,
  RivalsMoveMarkerAction,
  RivalsPending,
  RivalsPlacedCard,
  RivalsPlayCardAction,
  RivalsPrincipality,
  RivalsRegion,
  RivalsRemoveCardAction,
  RivalsReplenishAction,
  RivalsResource,
  RivalsResourceReason,
  RivalsSetAction,
  RivalsThemeSet,
  RivalsTradeAction,
  RivalsUseCardAction,
  RollDiceAction,
} from '../../types';
import type { RuleModule } from '../types';
import { currentPlayerId } from '../../helpers';
import { rngInt, rollDie, shuffle } from '../../rng';
import { calculateVictoryPoints } from '../../scoring/points';
import {
  RIVALS_CARDS,
  RIVALS_CENTER_COSTS,
  RIVALS_EVENT_DEFS,
  RIVALS_EVENT_DIE_FACES,
  RIVALS_EVENT_DIE_LABEL,
  RIVALS_EVENT_NAMES,
  RIVALS_EXPANSION_ID,
  placementOf,
  rivalsStackLabel,
  type RivalsCardDef,
} from './catalogue';
import { assembleRivalsEventDeck, buildRivalsEventDeck, completeRivalsDuelSetup } from './init';
import {
  attackStopped,
  buildingsOf,
  compact,
  enqueue,
  gainEach,
  holds,
  inTurnOrder,
  namesOf,
  popDecision,
  putUnderStack,
  resourceChoice,
  sendPlacedCardAway,
  stackName,
  toDiscard,
  transfer,
} from './core';
import {
  brigandAttackOn,
  canAffordRivals,
  cardAtLocation,
  commercePoints,
  countPrincipalityCard,
  effectiveCardCost,
  exchangePickCost,
  gainRivalsResource,
  handLimit,
  isRivals,
  isRivalsBuilding,
  isRivalsUnit,
  isSiteLocation,
  legalLocationsForCard,
  opponentOf,
  ownCards,
  patchPrincipality,
  patchRivals,
  payRivalsResources,
  placedCardsOf,
  principalityCards,
  pushRivalsEvents,
  refreshRivalsAdvantages,
  regionsBesideLocation,
  rivalsCardQuery,
  rivalsResourcesOf,
  rivalsThemeSetsInPlay,
  sameLocation,
  skillPoints,
  syncPlayerFromPrincipality,
  type RivalsGame,
} from './state';
import {
  abilityRules,
  actionRules,
  buildRules,
  decisionRules,
  eventRules,
  rivalsFlowHooks,
  setActionRules,
} from './sets/rulesRegistry';
import { RIVALS_SET_DATA } from './sets/registry';

// The Rivals for Catan (2020 4th Edition Rulebook, `docs/catan rivals.pdf`;
// the expansions' Theme Sets plug in through sets/registry.ts).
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
//
// This file is the turn flow and the generic card mechanics (placement of
// every card type, paying, removing, decisions); what each card does is in
// its set's rules (sets/*/rules.ts), looked up by card id.

// ---------------------------------------------------------------------------
// Production and the event die
// ---------------------------------------------------------------------------

// Brigand Attack (p. 12): a player with more than 7 resources — not counting
// the regions beside a Storehouse (`brigandShelter`) or the resources on
// cards (the Gold Cache) — loses all gold and wool in their regions (except
// where a shelter also stops the theft).
function resolveBrigandAttack(state: RivalsGame, events: RivalsLogEvent[]): RivalsGame {
  let next = state;
  for (const pid of state.playerOrder) {
    const before = next.rivals.principalities[pid]!;
    let [after, lost] = brigandAttackOn(before);
    if (after === before) continue;
    // A set may give part of it back (the Era of Prosperity's Mercenaries).
    const hooks = rivalsFlowHooks('brigandLoss');
    if (hooks.length > 0) {
      for (const h of hooks) after = h(next, pid, before, after);
      const gs = (p: RivalsPrincipality) => rivalsResourcesOf(p).gold + rivalsResourcesOf(p).sheep;
      lost = gs(before) - gs(after);
    }
    next = patchPrincipality(next, pid, () => after);
    if (lost > 0) events.push({ kind: 'roll', playerId: pid, text: `Brigand Attack: lost ${lost} gold / wool` });
  }
  for (const h of rivalsFlowHooks('afterBrigandAttack')) next = h(next, events);
  return next;
}

// Production for one player, with production boosters beside the regions.
function produceForPlayer(p: RivalsPrincipality, die: number): RivalsPrincipality {
  const boostTop = new Map<number, number>();
  const boostBottom = new Map<number, number>();
  for (const x of ownCards(p)) {
    const boost = x.def.boostResource;
    if (!boost) continue;
    for (const { row, index } of regionsBesideLocation(p, x.loc)) {
      const regs = row === 'top' ? p.topRegions : p.bottomRegions;
      const map = row === 'top' ? boostTop : boostBottom;
      if (regs[index]?.resource === boost) map.set(index, (map.get(index) ?? 0) + 1);
    }
  }
  const grow = (regs: RivalsRegion[], map: Map<number, number>) =>
    regs.map((reg, idx) => (reg.die === die ? { ...reg, stored: Math.min(3, reg.stored + 1 + (map.get(idx) ?? 0)) } : reg));
  return { ...p, topRegions: grow(p.topRegions, boostTop), bottomRegions: grow(p.bottomRegions, boostBottom) };
}

function resolveProduction(state: RivalsGame, die: number, events: RivalsLogEvent[]): RivalsGame {
  let next = state;
  for (const pid of state.playerOrder) next = patchPrincipality(next, pid, (p) => produceForPlayer(p, die));
  for (const h of rivalsFlowHooks('afterProduction')) next = h(next, die, events);
  return next;
}

// A fresh event stack: the Duel's 12 cards again, or the scenario's.
function rebuiltEventDeck(state: RivalsGame, rng: number): [string[], number] {
  const sets = rivalsThemeSetsInPlay(state);
  if (state.rivals.eventPool) return assembleRivalsEventDeck(state.rivals.eventPool, sets, rng);
  return buildRivalsEventDeck(state.rivals.scenarioId, rng, sets);
}

function resolveEventCard(state: RivalsGame, rollerId: PlayerId, events: RivalsLogEvent[]): RivalsGame {
  let next = state;
  let deck = [...next.rivals.eventDeck];
  let rng = next.rngState;
  if (deck.length === 0) [deck, rng] = rebuiltEventDeck(next, rng);
  let cardId = deck.pop()!;
  if (cardId === 'yule') {
    events.push({ kind: 'eventCard', playerId: rollerId, text: 'Event card: Yule — the event deck is rebuilt' });
    [deck, rng] = rebuiltEventDeck(next, rng);
    cardId = deck.pop()!;
  }
  // A resolved event card goes to the bottom of the deck (some under the top few).
  const under = RIVALS_EVENT_DEFS[cardId]?.returnUnderTop;
  if (under !== undefined) deck.splice(Math.max(0, deck.length - under), 0, cardId);
  else deck.unshift(cardId);
  next = patchRivals({ ...next, rngState: rng }, (r) => ({ ...r, eventDeck: deck, lastEventCard: cardId }));
  events.push({ kind: 'eventCard', playerId: rollerId, text: `Event card: ${RIVALS_EVENT_NAMES[cardId] ?? cardId}` });
  const rules = eventRules(cardId);
  return rules ? rules.resolve(next, rollerId, events) : next;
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
  const events: RivalsLogEvent[] = [];

  // Decisions raised below resume in the Action phase. (Reiner's
  // `forcedCelebration` stays until the roll resolves: continueRivalsRoll.)
  let next: RivalsGame = patchRivals(
    {
      ...state,
      phase: 'main',
      rngState: rng,
      hasRolledThisTurn: true,
      lastRoll: { dice: [prodDie, faceIdx + 1], total: prodDie, player: action.playerId },
    },
    (r) => ({ ...r, productionDie: prodDie, eventDie, forcedProductionDie: undefined }),
  );
  // A set may set the event die's result (the Era of Sages' Grove of Justice).
  for (const h of rivalsFlowHooks('eventDie')) next = h(next, action.playerId, events);
  events.unshift({ kind: 'roll', playerId: action.playerId, text: `rolled ${prodDie} · ${RIVALS_EVENT_DIE_LABEL[next.rivals.eventDie ?? eventDie]}` });
  return pushRivalsEvents(continueRivalsRoll(next, events), events);
}

// The rest of a roll once both dice are known (`rivals.productionDie` /
// `eventDie`, rolled on the current player's turn): a set may first ask a
// player something (`rollInterrupt`: Grove of Vigilance, Mercenaries — the
// answer calls this again), then the red Brigand Attack before production,
// the black symbols after it.
export function continueRivalsRoll(state: RivalsGame, events: RivalsLogEvent[]): RivalsGame {
  for (const h of rivalsFlowHooks('rollInterrupt')) {
    const ask = h(state);
    if (ask) return enqueue(state, [ask]);
  }
  const rollerId = currentPlayerId(state);
  const prodDie = state.rivals.productionDie ?? 1;
  const eventDie = state.rivals.eventDie ?? 'eventCard';
  const reiner = !!state.rivals.forcedCelebration && eventDie === 'celebration';
  let next = state.rivals.forcedCelebration ? patchRivals(state, (r) => ({ ...r, forcedCelebration: undefined })) : state;
  if (eventDie === 'brigand') {
    next = resolveRivalsEventSymbol(next, 'brigand', rollerId, events);
    next = resolveProduction(next, prodDie, events);
  } else {
    next = resolveProduction(next, prodDie, events);
    next = resolveRivalsEventSymbol(next, eventDie, rollerId, events, reiner);
  }
  return next;
}

// A Brigand Attack a card brings about rather than the roll (the Court
// Astrologer, the Forgotten Tribe's event die): a set may ask first
// (`brigandAsk`: the Mercenaries' star), and the last answer resolves it.
export function rivalsCardBrigandAttack(state: RivalsGame, causedBy: PlayerId, events: RivalsLogEvent[]): RivalsGame {
  for (const h of rivalsFlowHooks('brigandAsk')) {
    const asks = h(state, causedBy);
    if (asks.length > 0) return enqueue(state, asks);
  }
  return resolveRivalsEventSymbol(state, 'brigand', causedBy, events);
}

// What the event die's symbol does (after production; the Brigand Attack
// before it) — also rolled on its own by a card (the Era of Explorers'
// Island of the Forgotten Tribe). `reiner`: Reiner the Herald's Celebration.
export function resolveRivalsEventSymbol(
  state: RivalsGame,
  eventDie: RivalsEventDieFace,
  rollerId: PlayerId,
  events: RivalsLogEvent[],
  reiner = false,
): RivalsGame {
  if (eventDie === 'brigand') return resolveBrigandAttack(state, events);
  let next = state;
  const order = inTurnOrder(next);
  if (eventDie === 'trade') {
    const holder = next.rivals.tradeHolder;
    if (holder) {
      // A set may replace the plain choice (Moneylender: up to 2).
      let c: RivalsPending | null | undefined;
      for (const h of rivalsFlowHooks('tradeEvent')) {
        c = h(next, holder);
        if (c !== undefined) break;
      }
      if (c === undefined) c = resourceChoice(next, holder, 'trade', 1, { fromPlayer: opponentOf(next, holder) });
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
          const n = (winners.includes(pid) ? 1 : 0) + (reiner && pid === rollerId ? 1 : 0);
          return n > 0 ? resourceChoice(next, pid, reiner && pid === rollerId ? 'reiner' : 'celebration', n) : null;
        }),
      ),
    );
  } else if (eventDie === 'plentifulHarvest') {
    for (const pid of next.playerOrder) {
      const gold = ownCards(next.rivals.principalities[pid]!).reduce((n, x) => n + (x.def.plentifulHarvestGold ?? 0), 0);
      if (gold > 0) next = patchPrincipality(next, pid, (pr) => gainRivalsResource(pr, 'gold', gold)[0]);
    }
    next = enqueue(next, compact(order.map((pid) => resourceChoice(next, pid, 'plentifulHarvest', 1))));
  } else if (eventDie === 'eventCard') {
    next = resolveEventCard(next, rollerId, events);
  }
  return next;
}

// ---------------------------------------------------------------------------
// Answering a decision
// ---------------------------------------------------------------------------

const REASON_LABEL: Record<Exclude<RivalsResourceReason, 'card'>, string> = {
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

// A card or event card's name (for a decision with reason 'card').
export function rivalsCardOrEventName(id: string | undefined): string {
  if (!id) return 'Card';
  return RIVALS_CARDS[id]?.name ?? RIVALS_EVENT_NAMES[id] ?? id;
}

function reasonLabel(reason: RivalsResourceReason, cardId?: string): string {
  return reason === 'card' ? rivalsCardOrEventName(cardId) : REASON_LABEL[reason];
}

// The principality a location is in: its `in`, else the default.
function hostOf(loc: RivalsLocation, fallback: PlayerId): PlayerId {
  return loc.in ?? fallback;
}

const SET_FULL_NAME = (id: RivalsThemeSet): string => RIVALS_SET_DATA[id].fullName;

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
      events.push({ kind: 'choice', playerId: pid, text: `${reasonLabel(head.reason, head.cardId)}: took ${namesOf(picks)}` });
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
      if (!site || !head.options.some((o) => sameLocation(o, site) && hostOf(o, pid) === hostOf(site, pid))) {
        throw new Error('Pick one of the offered cards');
      }
      const hostId = hostOf(site, pid);
      const placed = cardAtLocation(next.rivals.principalities[hostId]!, site);
      const name = placed ? RIVALS_CARDS[placed.cardId]?.name : undefined;
      next = popDecision(next);
      next = sendPlacedCardAway(next, hostId, site, head.toDiscard ? 'discard' : 'stack', true);
      events.push({
        kind: 'choice',
        playerId: pid,
        text: `lost ${name ?? 'a card'} (${head.reason === 'card' ? rivalsCardOrEventName(head.cardId) : head.reason})`,
      });
      break;
    }
    case 'feudSelect': {
      const victim = next.rivals.principalities[head.victimId]!;
      const all = buildingsOf(victim);
      const sites = action.sites ?? [];
      const want = Math.min(3, all.length);
      const distinct = sites.filter((s, i) => sites.findIndex((t) => sameLocation(s, t)) === i);
      if (distinct.length !== want || !distinct.every((s) => all.some((b) => sameLocation(b, s)))) {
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
          for (const h of rivalsFlowHooks('afterHandLoss')) next = h(next, head.victimId, 1, events);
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
      for (const h of rivalsFlowHooks('afterHandLoss')) next = h(next, head.victimId, want, events);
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
    case 'duelSet': {
      // The Duel of the Princes: each player chooses a Theme Set (the
      // starting player first); the third is drawn by lot from the rest.
      const set = action.set;
      if (!set || !head.options.includes(set)) throw new Error('Choose one of the offered Theme Sets');
      next = popDecision(next);
      const chosen: RivalsThemeSet[] = [...(next.rivals.themeSets ?? []), set];
      events.push({ kind: 'choice', playerId: pid, text: `chose ${SET_FULL_NAME(set)}` });
      const rest = head.options.filter((s) => s !== set);
      if (chosen.length < 2) {
        next = patchRivals(next, (r) => ({ ...r, themeSets: chosen }));
        next = enqueue(next, [{ kind: 'duelSet', playerId: opponentOf(next, pid), options: rest }], true);
        break;
      }
      let rng = next.rngState;
      let third: RivalsThemeSet | undefined;
      if (rest.length > 0) {
        let i: number;
        [i, rng] = rngInt(rng, rest.length);
        third = rest[i];
      }
      const sets = third ? [...chosen, third] : chosen;
      if (third) events.push({ kind: 'choice', playerId: pid, text: `${SET_FULL_NAME(third)} was drawn by lot` });
      const order = next.playerOrder as [PlayerId, PlayerId];
      let r = next.rivals;
      [r, rng] = completeRivalsDuelSetup(r, order, rng, sets);
      next = { ...next, rngState: rng, rivals: r };
      break;
    }
    default: {
      // A set's own decision (Sebastian, or a `{ kind: 'set' }` handler).
      const key = head.kind === 'set' ? head.handler : head.kind;
      const rules = decisionRules(key);
      if (!rules) throw new Error(`No rules answer the decision "${key}"`);
      next = rules.answer(next, head, action, events);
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

// Why a road / settlement / city can't be built there under the sets'
// rules (the Era of Explorers: nothing on the Explorer Harbor's side), or
// null — the UI asks this too.
export function rivalsCenterBuildIssue(
  state: RivalsGame,
  playerId: PlayerId,
  build: { kind: 'road' | 'settlement' | 'city'; side?: 'left' | 'right'; settlementIndex?: number },
): string | null {
  for (const h of rivalsFlowHooks('centerBuildIssue')) {
    const why = h(state, playerId, build);
    if (why) return why;
  }
  return null;
}

function afterCenterBuild(state: RivalsGame, pid: PlayerId, kind: 'road' | 'settlement' | 'city', idx: number | undefined, text: string): RivalsGame {
  let next = state;
  const events: RivalsLogEvent[] = [{ kind: 'buildCenter', playerId: pid, text }];
  for (const h of rivalsFlowHooks('afterCenterBuild')) next = h(next, pid, kind, idx, events);
  return pushRivalsEvents(next, events);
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
    const why = rivalsCenterBuildIssue(next, action.playerId, { kind: 'road', side });
    if (why) throw new Error(why);
    const paid = payRivalsResources(p, cost);
    next = patchPrincipality(next, action.playerId, () => ({
      ...paid,
      roadLeft: side === 'left' ? true : paid.roadLeft,
      roadRight: side === 'right' ? true : paid.roadRight,
    }));
    next = patchRivals(next, (r) => ({ ...r, roadsLeft: r.roadsLeft - 1 }));
    return afterCenterBuild(next, action.playerId, 'road', undefined, 'built a road');
  }

  if (action.kind === 'settlement') {
    if (next.rivals.settlementsLeft <= 0) throw new Error('No settlement cards left');
    const side = action.side ?? (p.roadRight ? 'right' : p.roadLeft ? 'left' : null);
    if (!side || (side === 'left' && !p.roadLeft) || (side === 'right' && !p.roadRight)) {
      throw new Error('A settlement goes at the open end of a road');
    }
    const why = rivalsCenterBuildIssue(next, action.playerId, { kind: 'settlement', side });
    if (why) throw new Error(why);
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
            // Building to the left shifts every site index (and road position) by one.
            ...paid,
            settlements: [node, ...paid.settlements],
            topRegions: [newTop, ...paid.topRegions],
            bottomRegions: [newBot, ...paid.bottomRegions],
            roadLeft: false,
            ...(paid.roadCards
              ? { roadCards: Object.fromEntries(Object.entries(paid.roadCards).map(([k, c]) => [Number(k) + 1, c])) }
              : {}),
            ...(paid.markers
              ? { markers: paid.markers.map((m) => (m.index !== undefined ? { ...m, index: m.index + 1 } : m)) }
              : {}),
          },
    );
    next = patchRivals(next, (r) => ({ ...r, settlementsLeft: r.settlementsLeft - 1, regionDeck: deck }));
    // The drawn regions are face up: the player decides which goes above
    // and which below (p. 8). A Scout's picks are placed as chosen; two
    // regions of the same type would play the same either way.
    const regionIndex = side === 'right' ? n + 1 : 0;
    if (!action.scoutPicks && picked[0]!.resource !== picked[1]!.resource) {
      next = enqueue(next, [{ kind: 'placeRegions', playerId: action.playerId, regionIndex }]);
    }
    return afterCenterBuild(next, action.playerId, 'settlement', side === 'right' ? n : 0, 'built a settlement (+1 VP)');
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
  return afterCenterBuild(next, action.playerId, 'city', idx, 'built a city (+1 VP)');
}

// The sets' `cardCost` hooks on a card's price (Michael the Master Builder,
// the Master of the Brotherhood): the price, and the state paying it leaves.
function withCardCostHooks(
  state: RivalsGame,
  playerId: PlayerId,
  def: RivalsCardDef,
  cost: Partial<Record<RivalsResource, number>>,
): [RivalsGame, Partial<Record<RivalsResource, number>>] {
  let next = state;
  let c = cost;
  for (const h of rivalsFlowHooks('cardCost')) [next, c] = h(next, playerId, def, c);
  return [next, c];
}

// What playing / building `def` costs `playerId` now: the printed cost, a
// discount (`discountResource` = the one saved), and the sets' price
// changes — what the UI shows and the AI plans with.
export function rivalsCardCost(
  state: RivalsGame,
  playerId: PlayerId,
  def: RivalsCardDef,
  discountResource?: RivalsResource,
): Partial<Record<RivalsResource, number>> {
  const p = state.rivals.principalities[playerId]!;
  const base = def.kind === 'action' ? { ...def.cost } : effectiveCardCost(p, def, discountResource);
  return withCardCostHooks(state, playerId, def, base)[1];
}

// Why `def` can't be played right now (requirements on you and your
// opponent, p. 16), or null: the card's `requires…` fields, then its set's
// rules, then every set's `cardRequirement` hook.
export function rivalsRequirementIssue(state: RivalsGame, playerId: PlayerId, def: RivalsCardDef): string | null {
  const p = state.rivals.principalities[playerId]!;
  if (def.requiresBuilding && !def.requiresBuilding.some((b) => countPrincipalityCard(p, b) > 0)) {
    return `Requires ${def.requiresBuilding.map((b) => RIVALS_CARDS[b]?.name ?? b).join(' or ')}`;
  }
  if (def.requiresStrengthAdvantage && state.rivals.strengthHolder !== playerId) return 'Requires the Strength Advantage';
  if (def.requiresCommerceOrCity && commercePoints(p) < 3 && !p.settlements.some((s) => s.isCity)) {
    return 'Requires 3 commerce points or a city';
  }
  if (def.requiresProgressPoints && placedCardsOf(p).reduce((n, x) => n + (x.def.progress ?? 0), 0) < def.requiresProgressPoints) {
    return `Requires ${def.requiresProgressPoints} progress points`;
  }
  if (def.requiresHero && !ownCards(p).some((x) => x.def.kind === 'unitHero' && (x.def.strength ?? 0) >= 1)) {
    return 'Requires a hero with at least 1 strength point';
  }
  const ar = actionRules(def.id);
  if (ar?.beforeRoll) return state.phase === 'rollOrPlayKnight' ? null : 'Play this card before rolling the dice';
  const own = ar?.requirement?.(state, playerId, def) ?? buildRules(def.id)?.requirement?.(state, playerId, def) ?? null;
  if (own) return own;
  for (const h of rivalsFlowHooks('cardRequirement')) {
    const issue = h(state, playerId, def);
    if (issue) return issue;
  }
  return null;
}

// The location a play / build action names (its `location`, or the legacy
// site / region fields), or undefined for "the first legal one".
function requestedLocation(def: RivalsCardDef, action: RivalsPlayCardAction): RivalsLocation | undefined {
  if (action.location) return action.location;
  if (action.settlementIndex !== undefined && action.slot !== undefined) {
    return { settlementIndex: action.settlementIndex, slot: action.slot };
  }
  if (placementOf(def) === 'region') return { at: 'region', row: action.regionRow ?? 'top', index: action.regionIndex ?? 0 };
  return undefined;
}

// Put `placed` at `loc` of `p` (a card placed on another keeps it underneath).
function placeCardAt(p: RivalsPrincipality, loc: RivalsLocation, placed: RivalsPlacedCard, action: RivalsPlayCardAction): RivalsPrincipality {
  if (isSiteLocation(loc)) {
    return {
      ...p,
      settlements: p.settlements.map((s, idx) => {
        if (idx !== loc.settlementIndex) return s;
        const prev = s.slots[loc.slot];
        const def = RIVALS_CARDS[placed.cardId];
        const under = def?.onCard && prev ? { underneath: prev.cardId, ...(prev.set !== 'basic' ? { underneathSet: prev.set } : {}) } : {};
        return { ...s, slots: { ...s.slots, [loc.slot]: { ...placed, ...under } } };
      }),
    };
  }
  switch (loc.at) {
    case 'region': {
      const put = (regs: RivalsRegion[]) => regs.map((reg, i) => (i === loc.index ? { ...reg, expansion: placed } : reg));
      return loc.row === 'top' ? { ...p, topRegions: put(p.topRegions) } : { ...p, bottomRegions: put(p.bottomRegions) };
    }
    case 'road':
      return { ...p, roadCards: { ...p.roadCards, [loc.index]: placed } };
    case 'metropolis':
      return { ...p, settlements: p.settlements.map((s, i) => (i === loc.settlementIndex ? { ...s, metropolis: placed } : s)) };
    case 'marker': {
      // Beside the region the move names, else the first free one (cosmetic: a marker blocks nothing).
      const rows = [
        ...p.topRegions.map((r, index) => ({ row: 'top' as const, index, free: !r.expansion })),
        ...p.bottomRegions.map((r, index) => ({ row: 'bottom' as const, index, free: !r.expansion })),
      ];
      const want = action.regionRow !== undefined && action.regionIndex !== undefined ? { row: action.regionRow, index: action.regionIndex } : rows.find((r) => r.free);
      const at = want && (want.row === 'top' ? p.topRegions : p.bottomRegions)[want.index] ? { row: want.row, index: want.index } : {};
      return { ...p, markers: [...(p.markers ?? []), { card: placed, ...at }] };
    }
  }
}

function handleRivalsPlayCard(state: GameState, action: RivalsPlayCardAction): GameState {
  if (!isRivals(state)) throw new Error('Not a Rivals for Catan game');
  if (action.playerId !== currentPlayerId(state)) throw new Error('Not your turn');
  if (state.phase !== 'main' && state.phase !== 'rollOrPlayKnight') throw new Error(`Cannot play cards in phase ${state.phase}`);
  const def = RIVALS_CARDS[action.cardId];
  if (!def) throw new Error(`Unknown card: ${action.cardId}`);
  const ar = actionRules(def.id);
  if (state.phase === 'rollOrPlayKnight' && !ar?.beforeRoll) {
    throw new Error('Roll the dice first');
  }
  const pid = action.playerId;
  const p = state.rivals.principalities[pid]!;
  const oppId = opponentOf(state, pid);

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
  const extra: RivalsLogEvent[] = [];

  // --- Expansion cards of every placement class (the "second tab").
  if (def.kind !== 'action') {
    const placement = placementOf(def);
    if (placement === 'none' || placement === 'sea') throw new Error(`${def.name} isn't built from the hand`);
    const hostId = def.foreign ? oppId : pid;
    const [paidState, cost] = withCardCostHooks(state, pid, def, effectiveCardCost(p, def, action.giveResources?.[0]));
    if (!canAffordRivals(p, cost)) throw new Error(`Cannot afford ${def.name}`);
    const legal = legalLocationsForCard(state, pid, def);
    if (legal.length === 0) throw new Error(`No building site for ${def.name}`);
    const want = requestedLocation(def, action);
    const chosen = want ? legal.find((l) => sameLocation(l, want)) : legal[0];
    if (!chosen) throw new Error(`${def.name} can't go on that building site`);
    const ctxBase = { before: state, playerId: pid, opponentId: oppId, action, def, ref, location: chosen, events: extra };
    buildRules(def.id)?.validate?.({ ...ctxBase, state });
    const placed: RivalsPlacedCard = {
      cardId: def.id,
      set: ref.set,
      ...(fromFaceUp ? { fromFaceUp: true } : {}),
      ...(def.foreign ? { owner: pid } : {}),
      ...(def.levels ? { level: def.levels.start ?? 1 } : {}),
      ...(def.storage ? { stored: 0 } : {}),
    };
    let next = takeFromSource(paidState);
    next = patchPrincipality(next, pid, (pr) => payRivalsResources(pr, cost));
    // A region expansion paid from its region ("Pay this brick").
    if (def.payFromRegion && !isSiteLocation(chosen) && chosen.at === 'region') {
      const n = def.payFromRegion;
      next = patchPrincipality(next, hostId, (pr) => {
        const regs = chosen.row === 'top' ? pr.topRegions : pr.bottomRegions;
        if ((regs[chosen.index]?.stored ?? 0) < n) throw new Error(`That region needs ${n} stored to pay`);
        const paidRegs = regs.map((reg, i) => (i === chosen.index ? { ...reg, stored: reg.stored - n } : reg));
        return chosen.row === 'top' ? { ...pr, topRegions: paidRegs } : { ...pr, bottomRegions: paidRegs };
      });
    }
    next = patchPrincipality(next, hostId, (pr) => placeCardAt(pr, chosen, placed, action));
    next = refreshRivalsAdvantages(next);
    const onBuild = buildRules(def.id)?.onBuild;
    if (onBuild) next = onBuild({ ...ctxBase, state: next });
    return log(next, `built ${def.name}`, extra);
  }

  // --- Action cards: onto the discard pile, then (unless a defence stops
  // an attack) their effect.
  // (A set may put a price on it: the Master of the Brotherhood's tax.)
  const [paidState, price] = withCardCostHooks(state, pid, def, { ...def.cost });
  if (!canAffordRivals(p, price)) throw new Error(`Cannot afford to play ${def.name}`);
  let next = toDiscard(takeFromSource(paidState), ref);
  next = patchPrincipality(next, pid, (pr) => payRivalsResources(pr, price));
  if (def.attack) {
    // A set may let the victim answer first (the Era of Sages' Grove of
    // Peace); the answer resolves the card with resolveRivalsActionCard.
    for (const h of rivalsFlowHooks('attackInterrupt')) {
      const ask = h(next, pid, oppId, def, action);
      if (ask) return log(enqueue(next, [ask]), `played ${def.name}`, extra);
    }
  }
  next = resolveRivalsActionCard(next, action, extra, state, ref);
  return log(next, `played ${def.name}`, extra);
}

// An action card's effect once it's on the discard pile and paid: unless a
// defence stops an attack, its rules. `before` = the state the move came in
// (default: this one), `ref` = the card (default: the discard pile's copy).
export function resolveRivalsActionCard(
  state: RivalsGame,
  action: RivalsPlayCardAction,
  events: RivalsLogEvent[],
  before: RivalsGame = state,
  ref?: RivalsCardRef,
): RivalsGame {
  const def = RIVALS_CARDS[action.cardId]!;
  const pid = action.playerId;
  const oppId = opponentOf(state, pid);
  let next = state;
  if (def.attack) {
    let blocked: boolean;
    [next, blocked] = attackStopped(next, pid, oppId, def);
    if (blocked) {
      events.push({ kind: 'playCard', playerId: oppId, text: `fended off the ${def.name}` });
      return next;
    }
  }
  const card = ref ?? [...next.rivals.discardPile].reverse().find((c) => c.cardId === def.id) ?? { cardId: def.id, set: 'basic' as const };
  const ar = actionRules(def.id);
  if (ar) next = ar.play({ before, state: next, playerId: pid, opponentId: oppId, action, def, ref: card, events });
  return next;
}

// Theme Games: remove one of your buildings or units to free its site
// (p. 15) — onto the discard pile, or back to the face-up stack. Your own
// buildings / units anywhere in your principality (not foreign ones there),
// or your foreign cards in the opponent's (`location.in`). Extraordinary
// sites, metropolises and marker cards are never removed.
function handleRivalsRemoveCard(state: GameState, action: RivalsRemoveCardAction): GameState {
  if (!isRivals(state)) throw new Error('Not a Rivals for Catan game');
  assertActionPhase(state, action.playerId);
  if (state.rivals.scenarioId === 'introductory') throw new Error('Removing cards is a Theme Game rule');
  const pid = action.playerId;
  const loc: RivalsLocation | undefined =
    action.location ??
    (action.settlementIndex !== undefined && action.slot !== undefined ? { settlementIndex: action.settlementIndex, slot: action.slot } : undefined);
  if (!loc) throw new Error('No card at that building site');
  const hostId = hostOf(loc, pid);
  const placed = cardAtLocation(state.rivals.principalities[hostId]!, loc);
  if (!placed) throw new Error('No card at that building site');
  if ((placed.owner ?? hostId) !== pid) throw new Error('Only its owner may remove that card');
  const def = RIVALS_CARDS[placed.cardId];
  if (!def || !(isRivalsBuilding(def) || isRivalsUnit(def))) throw new Error('Only buildings and units can be removed');
  const next = sendPlacedCardAway(state, hostId, loc, 'discard', false);
  return pushRivalsEvents(next, [
    { kind: 'removeCard', playerId: pid, text: `removed ${RIVALS_CARDS[placed.cardId]?.name ?? placed.cardId}` },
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
    if (!ownCards(p).some((x) => x.def.tradeShipResource === action.give)) throw new Error(`You have no ${action.give} ship`);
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
  const events: RivalsLogEvent[] = [{ kind: 'trade', playerId: action.playerId, text: `traded ${action.give} → ${action.receive}` }];
  for (const h of rivalsFlowHooks('afterTrade')) next = h(next, action.playerId, action, events);
  return pushRivalsEvents(next, events);
}

// A placed card's ability ("1x during your turn: …", rotating a card…).
function handleRivalsUseCard(state: GameState, action: RivalsUseCardAction): GameState {
  if (!isRivals(state)) throw new Error('Not a Rivals for Catan game');
  const pid = action.playerId;
  if (pid !== currentPlayerId(state)) throw new Error('Not your turn');
  if (state.rivals.pending.length > 0) throw new Error('Answer the open decision first');
  const hostId = hostOf(action.location, pid);
  const placed = cardAtLocation(state.rivals.principalities[hostId]!, action.location);
  if (!placed) throw new Error('No card there');
  if ((placed.owner ?? hostId) !== pid) throw new Error('Only its owner may use that card');
  const def = RIVALS_CARDS[placed.cardId];
  const ab = def ? abilityRules(def.id) : undefined;
  if (!def || !ab) throw new Error(`${def?.name ?? placed.cardId} has no ability to use`);
  const phases = ab.phases ?? ['main'];
  if (!(phases as readonly string[]).includes(state.phase)) throw new Error(`Use ${def.name} in your Action phase`);
  const base = { state, playerId: pid, opponentId: opponentOf(state, pid), hostId, location: action.location, placed, def };
  const issue = ab.usable?.({ ...base, ...(action.ability ? { ability: action.ability } : {}) });
  if (issue) throw new Error(`${def.name}: ${issue}`);
  const events: RivalsLogEvent[] = [];
  const next = ab.use({ ...base, action, events });
  return pushRivalsEvents(next, [{ kind: 'playCard', playerId: pid, text: `used ${def.name}` }, ...events]);
}

// A Theme Set's own move (not a card).
function handleRivalsSetAction(state: GameState, action: RivalsSetAction): GameState {
  if (!isRivals(state)) throw new Error('Not a Rivals for Catan game');
  const fn = setActionRules(action.set, action.action);
  if (!fn) throw new Error(`Unknown move ${action.set}.${action.action}`);
  const events: RivalsLogEvent[] = [];
  const next = fn(state, action, events);
  return pushRivalsEvents(next, events);
}

// Move a marker card beside another region (or none) — at any time.
function handleRivalsMoveMarker(state: GameState, action: RivalsMoveMarkerAction): GameState {
  if (!isRivals(state)) throw new Error('Not a Rivals for Catan game');
  if (state.phase === 'gameOver') throw new Error('The game is over');
  const p = state.rivals.principalities[action.playerId];
  const marker = p?.markers?.[action.index];
  if (!p || !marker) throw new Error('No marker card there');
  const has = action.row !== undefined && action.regionIndex !== undefined;
  if (has && !(action.row === 'top' ? p.topRegions : p.bottomRegions)[action.regionIndex!]) throw new Error('No such region');
  return patchPrincipality(state, action.playerId, (pr) => ({
    ...pr,
    markers: pr.markers!.map((m, i) => (i === action.index ? { card: m.card, ...(has ? { row: action.row, index: action.regionIndex } : {}) } : m)),
  }));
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
  const events: RivalsLogEvent[] = [];
  if (next.rivals.skipReplenishFor === action.playerId) next = patchRivals(next, (r) => ({ ...r, skipReplenishFor: null }));
  if (next.rivals.scenarioId === 'introductory') {
    const synced = syncPlayerFromPrincipality(refreshRivalsAdvantages(next));
    if (calculateVictoryPoints(synced, action.playerId, true) >= synced.settings.victoryPointsToWin) {
      return { ...synced, winner: action.playerId, phase: 'gameOver' };
    }
  }
  for (const h of rivalsFlowHooks('onTurnEnd')) next = h(next, action.playerId, events);
  const nextIdx = (next.currentPlayerIndex + 1) % next.players.length;
  next = patchRivals(next, (r) => {
    const { usedThisTurn: _used, ...rest } = r;
    return { ...rest, mintsUsedThisTurn: 0, exchangedThisTurn: false, forcedProductionDie: undefined, forcedCelebration: undefined };
  });
  // The next player's cards from the end of their last turn are usable now.
  const nextPid = next.playerOrder[nextIdx]!;
  next = patchPrincipality(next, nextPid, (pr) =>
    pr.hand.some((c) => c.fresh) ? { ...pr, hand: pr.hand.map(({ fresh: _f, ...c }) => c) } : pr,
  );
  next = { ...next, currentPlayerIndex: nextIdx, turnHolderIndex: nextIdx, phase: 'rollOrPlayKnight', hasRolledThisTurn: false, lastRoll: null };
  for (const h of rivalsFlowHooks('onTurnStart')) next = h(next, nextPid, events);
  return pushRivalsEvents(next, events);
}

// Foreign cards whose removal condition holds leave for the discard pile.
function removeExpiredForeignCards(state: RivalsGame): RivalsGame {
  let next = state;
  for (const hostId of state.playerOrder) {
    for (;;) {
      const host = next.rivals.principalities[hostId]!;
      const q = rivalsCardQuery(host);
      const gone = principalityCards(host).find((x) => x.foreign && x.def.autoRemove?.(q));
      if (!gone) break;
      next = sendPlacedCardAway(next, hostId, gone.loc, 'discard', false);
    }
  }
  return next;
}

export const rivalsModule: RuleModule = {
  id: RIVALS_EXPANSION_ID,
  name: 'The Rivals for Catan',
  // Foreign cards that leave on their own, then the advantage tokens and
  // the players' resource mirrors, after every action.
  derive: (state) =>
    isRivals(state) ? syncPlayerFromPrincipality(refreshRivalsAdvantages(removeExpiredForeignCards(state))) : state,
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
    rivalsUseCard: handleRivalsUseCard as never,
    rivalsSetAction: handleRivalsSetAction as never,
    rivalsMoveMarker: handleRivalsMoveMarker as never,
    endTurn: handleRivalsEndTurn as never,
  },
};
