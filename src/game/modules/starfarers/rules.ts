// Catan: Starfarers rules for 3-6 players (Rulebook; 5-6 Player Extension).
// The Duel (2 players) lives in duel.ts.
//
// Turn: production (roll, planets produce, reserve pile) → trade & build →
// flight (shake the mothership: base speed or an encounter; move the ships
// one by one). At 5-6 players two pilots share each turn: Pilot 1 rolls,
// both draw from the reserve pile, both trade & build (Pilot 2 with the
// supply only), Pilot 1 shakes for both, both answer an encounter, Pilot 1
// then Pilot 2 move (5-6 rules pp. 5-7).

import type {
  BankTradeAction,
  DiscardAction,
  EndTurnAction,
  GameState,
  PlayerId,
  Resource,
  RollDiceAction,
  SfBuildAction,
  SfDecideAction,
  SfEstablishAction,
  SfFlightState,
  SfMissionAction,
  SfMoveShipAction,
  SfPending,
  SfPlanetarySystem,
  SfResolveEncounterAction,
  SfSetupAction,
  SfShip,
  SfTravelersAction,
  SfUpgradeKind,
  StealResourceAction,
  StarfarersState,
} from '../../types';
import { RESOURCES } from '../../types';
import { currentPlayerId } from '../../helpers';
import { addResources, canAfford, subtractResources, totalResources } from '../../resources';
import { rngInt, rollDie, shuffle } from '../../rng';
import { calculateVictoryPoints } from '../../scoring/points';
import {
  SF_BLACK_BALL,
  SF_COSTS,
  SF_DISCARD_LIMIT,
  SF_ENCOUNTER_BASE_SPEED,
  SF_MOTHERSHIP_BALLS,
  sfReserveAllowance,
} from './constants';
import { SF_ENCOUNTER_CARDS, SF_FRIENDSHIP_CARDS, type SfEncounterStep } from './catalogue';
import { isStarfarers, patchStarfarers, pushStarfarersEvents, refreshOutpostHolders, type StarfarersGame } from './state';
import {
  SF_UPGRADE_FIELD,
  SF_UPGRADE_MAX,
  sfBoosters,
  sfCanEndAt,
  sfCanFinishFrom,
  sfCannons,
  sfCivilizations,
  sfColoniesInSupply,
  sfEffectCount,
  sfEstablishBlocker,
  sfFreightPods,
  sfHasEffect,
  sfLeftOf,
  sfOccupied,
  sfPlanetsAt,
  sfRightOf,
  sfSiteAt,
  sfShipyardsInSupply,
  sfSpaceportSites,
  sfStationsInSupply,
  sfSupplyRate,
  sfTransportsInSupply,
  sfTurnPilots,
} from './queries';
import { freshReservePile } from './setup';
import { applyNeOutcome, decideNe, handleSfMission as handleNeMission, neAutoResolve, sfScenarioHooks } from './newEncounters';
import { buildFromToken, missionShipName, takeOffMissionShip, tokenBlocker } from './neShared';

type G = StarfarersGame;
type Events = Array<{ playerId: PlayerId; text: string }>;
type Cost = Partial<Record<Resource, number>>;

const RES_NAME: Record<Resource, string> = { wood: 'carbon', ore: 'ore', brick: 'fuel', wheat: 'food', sheep: 'goods' };

function game(state: GameState): G {
  if (!isStarfarers(state)) throw new Error('Not a Starfarers game');
  return state;
}

function sfPatch(state: G, patch: Partial<StarfarersState>): G {
  return { ...state, starfarers: { ...state.starfarers, ...patch } };
}

// ASSUMPTION: the supply's card counts are in the Almanac (the 5-6 box adds 8
// of each); the supply is treated as never running out.
export function addCards(state: G, pid: PlayerId, cards: Cost): G {
  return { ...state, players: state.players.map((p) => (p.id === pid ? { ...p, resources: addResources(p.resources, cards) } : p)) };
}

export function takeCards(state: G, pid: PlayerId, cards: Cost): G {
  const p = state.players.find((x) => x.id === pid)!;
  if (!canAfford(p.resources, cards)) throw new Error('Not enough resource cards');
  return { ...state, players: state.players.map((x) => (x.id === pid ? { ...x, resources: subtractResources(x.resources, cards) } : x)) };
}

/** Number of cards in a hand-like map; throws on anything but whole, non-negative counts. */
function cardCount(cards: Cost | undefined): number {
  let n = 0;
  for (const [k, v] of Object.entries(cards ?? {})) {
    if (!(RESOURCES as readonly string[]).includes(k) || !Number.isInteger(v) || (v as number) < 0) {
      throw new Error('Bad resource counts');
    }
    n += v as number;
  }
  return n;
}

const UPGRADES: readonly SfUpgradeKind[] = ['booster', 'cannon', 'freightPod'];

function hand(state: GameState, pid: PlayerId) {
  return state.players.find((p) => p.id === pid)!.resources;
}

function ensureTurn(state: GameState, playerId: PlayerId): void {
  if (playerId !== currentPlayerId(state)) throw new Error('Not your turn');
}

// ---------------------------------------------------------------------------
// The reserve pile, fame medal pieces, upgrades.
// ---------------------------------------------------------------------------

/** Draw `count` cards from the face-down reserve pile, rebuilding it when it runs out (Rulebook p. 4). */
export function drawReserve(state: G, pid: PlayerId, count: number): G {
  if (count <= 0) return state;
  let rng = state.rngState;
  let pile = [...(state.starfarers.reservePile ?? [])];
  const grant: Cost = {};
  for (let i = 0; i < count; i++) {
    if (pile.length === 0) {
      [pile, rng] = shuffle(rng, freshReservePile(state.starfarers.reserveRefill ?? 8));
    }
    const r = pile.pop()!;
    grant[r] = (grant[r] ?? 0) + 1;
  }
  return addCards(sfPatch({ ...state, rngState: rng }, { reservePile: pile }), pid, grant);
}

/** Win / lose fame medal pieces: gains come from the upgrades tray while it lasts; you can't go below 0. */
export function addFame(state: G, pid: PlayerId, delta: number): G {
  const sf = state.starfarers;
  const ms = sf.motherships[pid]!;
  let tray = sf.fameTray ?? Infinity;
  let d = delta;
  if (d > 0) d = Math.min(d, tray);
  else d = -Math.min(-d, ms.fameMedalPieces);
  tray -= d;
  return sfPatch(state, {
    fameTray: Number.isFinite(tray) ? tray : sf.fameTray,
    motherships: { ...sf.motherships, [pid]: { ...ms, fameMedalPieces: ms.fameMedalPieces + d } },
  });
}

export function canAddUpgrade(sf: StarfarersState, pid: PlayerId, kind: SfUpgradeKind): boolean {
  const ms = sf.motherships[pid]!;
  return ms[SF_UPGRADE_FIELD[kind]] < SF_UPGRADE_MAX[kind] && (sf.upgradeTray?.[kind] ?? 1) > 0;
}

export function changeUpgrade(state: G, pid: PlayerId, kind: SfUpgradeKind, delta: 1 | -1): G {
  if (!UPGRADES.includes(kind)) throw new Error('Unknown upgrade');
  const sf = state.starfarers;
  const ms = sf.motherships[pid]!;
  const field = SF_UPGRADE_FIELD[kind];
  if (delta > 0 && !canAddUpgrade(sf, pid, kind)) throw new Error(`No ${kind} can be added`);
  if (delta < 0 && ms[field] <= 0) throw new Error(`No ${kind} to remove`);
  return sfPatch(state, {
    motherships: { ...sf.motherships, [pid]: { ...ms, [field]: ms[field] + delta } },
    ...(sf.upgradeTray ? { upgradeTray: { ...sf.upgradeTray, [kind]: sf.upgradeTray[kind] - delta } } : {}),
  });
}

// ---------------------------------------------------------------------------
// Production phase (Rulebook p. 4; 7: p. 8).
// ---------------------------------------------------------------------------

function produce(state: G, total: number): G {
  const grants: Record<PlayerId, Cost> = {};
  for (const sys of state.starfarers.systems) {
    if (!sys.explored) continue;
    for (const site of sys.sites) {
      if (!site.owner) continue;
      for (const i of site.planetIndices) {
        const pl = sys.planets[i]!;
        if (pl.obstacle) continue;
        if (pl.number !== total && pl.number2 !== total) continue;
        const g = (grants[site.owner] ??= {});
        g[pl.resource] = (g[pl.resource] ?? 0) + 1;
      }
    }
  }
  let next = state;
  for (const [pid, g] of Object.entries(grants)) next = addCards(next, pid, g);
  return next;
}

function reserveCardsFor(state: G, pid: PlayerId): number {
  const base = sfReserveAllowance(calculateVictoryPoints(state, pid, true));
  if (base === 0) return 0;
  return base + sfEffectCount(state.starfarers.motherships[pid], 'reserveBonus');
}

function finishProduction(state: G, seven: boolean): G {
  let next = state;
  const p1 = next.playerOrder[next.starfarers.pilot1Index]!;
  const events: Events = [];
  if (seven) {
    // Every opponent of the roller, from their left, draws 1 card from the reserve pile.
    let pid = sfLeftOf(next, p1);
    while (pid !== p1) {
      next = drawReserve(next, pid, 1);
      pid = sfLeftOf(next, pid);
    }
  }
  for (const pilot of sfTurnPilots(next)) {
    const n = reserveCardsFor(next, pilot);
    if (n > 0) {
      next = drawReserve(next, pilot, n);
      events.push({ playerId: pilot, text: `took ${n} card${n === 1 ? '' : 's'} from the reserve pile` });
    }
  }
  next = {
    ...next,
    phase: 'main',
    currentPlayerIndex: next.starfarers.pilot1Index,
    discardState: undefined,
  };
  next = sfPatch(next, { activePilot: 1 });
  return pushStarfarersEvents(next, events);
}

function stealVictims(state: G, roller: PlayerId): PlayerId[] {
  return state.players
    .filter((p) => p.id !== roller && totalResources(p.resources) > 0 && !sfHasEffect(state.starfarers.motherships[p.id], 'noSteal'))
    .map((p) => p.id);
}

function startSteal(state: G): G {
  const roller = state.playerOrder[state.starfarers.pilot1Index]!;
  if (stealVictims(state, roller).length === 0) return finishProduction(state, true);
  return { ...state, phase: 'stealResource', currentPlayerIndex: state.starfarers.pilot1Index, discardState: undefined };
}

export function handleSfRollDice(state: GameState, action: RollDiceAction): GameState {
  let next = game(state);
  if (next.phase !== 'rollOrPlayKnight') throw new Error(`Cannot roll dice in phase ${next.phase}`);
  ensureTurn(next, action.playerId);
  // The dice are rolled from the seeded RNG so every device gets the same roll.
  let rng = next.rngState;
  let d1: number;
  let d2: number;
  [d1, rng] = rollDie(rng);
  [d2, rng] = rollDie(rng);
  const total = d1 + d2;
  next = {
    ...next,
    rngState: rng,
    hasRolledThisTurn: true,
    lastRoll: { dice: [d1, d2], total, player: action.playerId },
  };
  next = pushStarfarersEvents(next, [{ playerId: action.playerId, text: `rolled ${d1} + ${d2} = ${total}` }]);
  const hooks = sfScenarioHooks(next.starfarers);
  if (hooks.onRoll) next = hooks.onRoll(next, d1, d2);
  // New Encounters (the amoebas): what the roll set off is decided before production.
  if ((next.starfarers.pending ?? []).length > 0) {
    next = sfPatch({ ...next, phase: 'sfDecision' }, { deferredRoll: total, resumePhase: 'main' });
    return continueFlow(next);
  }
  return afterRoll(next, total);
}

/** Production (or a 7's discards and draw) for a roll of `total` (Rulebook pp. 4, 8). */
function afterRoll(state: G, total: number): G {
  const next = state;
  if (total !== 7) return finishProduction(produce(next, total), false);

  // A 7: no production; more than 7 cards → discard half (Green Folk protect).
  const required: Record<PlayerId, number> = {};
  for (const p of next.players) {
    const n = totalResources(p.resources);
    if (n > SF_DISCARD_LIMIT && !sfHasEffect(next.starfarers.motherships[p.id], 'noDiscard')) {
      required[p.id] = Math.floor(n / 2);
    }
  }
  if (Object.keys(required).length > 0) return { ...next, phase: 'discard', discardState: { required } };
  return startSteal(next);
}

export function handleSfDiscard(state: GameState, action: DiscardAction): GameState {
  const g = game(state);
  if (g.phase !== 'discard' || !g.discardState) throw new Error('No discard pending');
  const need = g.discardState.required[action.playerId];
  if (need === undefined) throw new Error('You need not discard');
  if (cardCount(action.resources) !== need) throw new Error(`Discard exactly ${need} cards`);
  let next = takeCards(g, action.playerId, action.resources);
  const required = { ...g.discardState.required };
  delete required[action.playerId];
  next = pushStarfarersEvents(next, [{ playerId: action.playerId, text: `discarded ${need} cards` }]);
  if (Object.keys(required).length > 0) return { ...next, discardState: { required } };
  return startSteal({ ...next, discardState: undefined });
}

export function handleSfSteal(state: GameState, action: StealResourceAction): GameState {
  const g = game(state);
  if (g.phase !== 'stealResource') throw new Error('Nothing to steal now');
  ensureTurn(g, action.playerId);
  const victims = stealVictims(g, action.playerId);
  if (!action.stealFrom || !victims.includes(action.stealFrom)) throw new Error('Choose another player with cards to draw from');
  const cards: Resource[] = [];
  const h = hand(g, action.stealFrom);
  for (const r of RESOURCES) for (let i = 0; i < h[r]; i++) cards.push(r);
  const [idx, rng] = rngInt(g.rngState, cards.length);
  const res = cards[idx]!;
  let next: G = { ...g, rngState: rng };
  next = takeCards(next, action.stealFrom, { [res]: 1 });
  next = addCards(next, action.playerId, { [res]: 1 });
  const victimName = g.players.find((p) => p.id === action.stealFrom)?.name ?? action.stealFrom;
  next = pushStarfarersEvents(next, [{ playerId: action.playerId, text: `drew a card from ${victimName}` }]);
  return finishProduction(next, true);
}

// ---------------------------------------------------------------------------
// Trade & build phase (Rulebook pp. 5-6).
// ---------------------------------------------------------------------------

export function handleSfBankTrade(state: GameState, action: BankTradeAction): GameState {
  const g = game(state);
  if (g.phase !== 'main') throw new Error('Trade with the supply during your trade & build phase');
  ensureTurn(g, action.playerId);
  if (action.give === action.receive) throw new Error('Give and receive resources must differ');
  const count = action.count ?? 1;
  if (!Number.isInteger(count) || count < 1) throw new Error('Bad trade count');
  const rate = sfSupplyRate(g.starfarers, action.playerId, action.give);
  const need = rate * count;
  if (hand(g, action.playerId)[action.give] < need) throw new Error(`Need ${need} ${RES_NAME[action.give]} for a ${rate}:1 supply trade`);
  return addCards(takeCards(g, action.playerId, { [action.give]: need }), action.playerId, { [action.receive]: count });
}

function shipId(sf: StarfarersState, pid: PlayerId): string {
  let k = 1;
  while (sf.ships.some((s) => s.id === `${pid}-ship-${k}`)) k++;
  return `${pid}-ship-${k}`;
}

export function handleSfBuild(state: GameState, action: SfBuildAction): GameState {
  const g = game(state);
  if (g.phase !== 'main') throw new Error('Build during your trade & build phase');
  ensureTurn(g, action.playerId);
  const pid = action.playerId;
  const sf = g.starfarers;
  const pay = (cost: Cost) => {
    if (!canAfford(hand(g, pid), cost)) throw new Error(`Cannot afford ${action.item}`);
    return takeCards(g, pid, cost);
  };

  if (action.item === 'spaceport') {
    if (sfShipyardsInSupply(sf, pid) <= 0) throw new Error('All 3 shipyards are already built');
    const target = sf.systems
      .flatMap((s) => s.sites.map((site) => ({ s, site })))
      .find(
        ({ site }) =>
          site.owner === pid &&
          !site.isSpaceport &&
          (action.siteId === undefined || site.id === action.siteId) &&
          (action.nodeId === undefined || site.nodeId === action.nodeId),
      );
    if (!target) throw new Error('Choose one of your colonies to upgrade');
    let next = pay(SF_COSTS.spaceport);
    next = patchStarfarers(next, (cur) => ({
      ...cur,
      systems: cur.systems.map((s) =>
        s.id === target.s.id ? { ...s, sites: s.sites.map((x) => (x.id === target.site.id ? { ...x, isSpaceport: true } : x)) } : s,
      ),
    }));
    return pushStarfarersEvents(next, [{ playerId: pid, text: `built a spaceport in ${target.s.name}` }]);
  }

  if (action.item === 'colonyShip' || action.item === 'tradeShip' || action.item === 'missionShip') {
    const hooks = sfScenarioHooks(sf);
    // New Encounters (p. 2): a ship token is exchanged for its ship for free.
    if (action.fromToken) return buildFromToken(g, action);
    // New Encounters (p. 2): the mission ship may be taken off the board to build another ship.
    if (action.fromMissionShip) {
      if (!hooks.missionShipCost) throw new Error('Mission ships are only in the New Encounters scenarios');
      const off = takeOffMissionShip(g, pid, hooks.returnCargo ?? ((x) => x));
      const { fromMissionShip: _x, ...rest } = action;
      void _x;
      return handleSfBuild(off, rest);
    }
    if (sfTransportsInSupply(sf, pid) <= 0) throw new Error('All 3 transport ships are already on the board');
    if (action.item === 'missionShip') {
      if (!hooks.missionShipCost) throw new Error('Mission ships are only in the New Encounters scenarios');
      if (sf.ships.some((s) => s.owner === pid && s.kind === 'mission')) throw new Error('You may only have 1 mission ship on the board');
    }
    if (action.item === 'colonyShip' && sfColoniesInSupply(sf, pid) <= 0) throw new Error('No colonies left in your supply');
    if (action.item === 'tradeShip' && sfStationsInSupply(sf, pid) <= 0) throw new Error('No trade stations left in your supply');
    const free = sfSpaceportSites(sf, pid).filter((n) => !sfOccupied(sf, n));
    const nodeId = action.nodeId ?? free[0];
    if (!nodeId || !free.includes(nodeId)) throw new Error('A ship is built on an unoccupied spaceport site of yours');
    const cost =
      action.item === 'colonyShip' ? SF_COSTS.colonyShip : action.item === 'tradeShip' ? SF_COSTS.tradeShip : hooks.missionShipCost!;
    const kind = action.item === 'colonyShip' ? 'colony' : action.item === 'tradeShip' ? 'trade' : 'mission';
    const next = patchStarfarers(pay(cost), (cur) => ({
      ...cur,
      ships: [...cur.ships, { id: shipId(cur, pid), owner: pid, kind, nodeId, mpLeft: 0, cargo: 0 }],
    }));
    const label = kind === 'colony' ? 'a colony ship' : kind === 'trade' ? 'a trade ship' : `a ${missionShipName(sf)}`;
    return pushStarfarersEvents(next, [{ playerId: pid, text: `built ${label}` }]);
  }

  const kind: SfUpgradeKind | null =
    action.item === 'booster' ? 'booster' : action.item === 'cannon' ? 'cannon' : action.item === 'freightPod' ? 'freightPod' : null;
  if (!kind) throw new Error(`Unknown Starfarers build item: ${action.item}`);
  if (!canAddUpgrade(sf, pid, kind)) throw new Error(`Your mothership can't take another ${kind}`);
  const next = changeUpgrade(pay(SF_COSTS[kind]), pid, kind, 1);
  const label = kind === 'booster' ? 'a booster' : kind === 'cannon' ? 'a cannon' : 'a freight pod';
  return pushStarfarersEvents(next, [{ playerId: pid, text: `added ${label} to their mothership` }]);
}

// ---------------------------------------------------------------------------
// Decisions.
// ---------------------------------------------------------------------------

function encounterUi(state: G): G {
  const head = state.starfarers.pending?.[0];
  if (head?.kind !== 'encounter') return sfPatch(state, { pendingEncounter: null });
  const card = SF_ENCOUNTER_CARDS[head.cardId]!;
  return sfPatch(state, {
    pendingEncounter: {
      cardId: card.id,
      title: card.title,
      prompt: card.prompt,
      options: card.options,
      playerId: head.playerId,
      answer: card.answer,
    },
  });
}

function pushPending(state: G, items: SfPending[]): G {
  return sfPatch(state, { pending: [...(state.starfarers.pending ?? []), ...items] });
}

function popPending(state: G): G {
  return sfPatch(state, { pending: (state.starfarers.pending ?? []).slice(1) });
}

/** After a decision (or a step that may add some): ask the next one, or go on. */
export function continueFlow(state: G): G {
  // New Encounters: skip queued decisions that can't be answered any more.
  let pruned = state;
  for (let head = pruned.starfarers.pending?.[0]; head; head = pruned.starfarers.pending?.[0]) {
    const r = neAutoResolve(pruned, head);
    if (!r) break;
    pruned = r;
  }
  let next = encounterUi(pruned);
  if ((next.starfarers.pending ?? []).length > 0) {
    if (next.phase !== 'sfDecision') {
      next = sfPatch({ ...next, phase: 'sfDecision' }, { resumePhase: next.starfarers.resumePhase ?? next.phase });
    }
    return next;
  }
  // A roll whose production waited for those decisions.
  const deferred = next.starfarers.deferredRoll;
  if (deferred !== undefined) {
    next = sfPatch(next, { deferredRoll: undefined, resumePhase: undefined });
    return afterRoll(next, deferred);
  }
  const flight = next.starfarers.flight;
  if (flight && flight.stage !== 'moving') {
    if (flight.stage === 'targeted') return beginEncounters(next);
    if (flight.stage === 'answers' || flight.stage === 'results') return resolveNextAnswer(next);
  }
  const resume = next.starfarers.resumePhase;
  if (next.phase === 'sfDecision') {
    next = { ...next, phase: resume ?? 'main' };
  }
  return sfPatch(next, { resumePhase: undefined });
}

/** Can the player add any upgrade / remove any upgrade? */
function anyAddable(sf: StarfarersState, pid: PlayerId): boolean {
  return (['booster', 'cannon', 'freightPod'] as const).some((k) => canAddUpgrade(sf, pid, k));
}
function anyRemovable(sf: StarfarersState, pid: PlayerId): boolean {
  const ms = sf.motherships[pid]!;
  return ms.boosters + ms.cannons + ms.freightPods > 0;
}

export function handleSfDecide(state: GameState, action: SfDecideAction): GameState {
  const g = game(state);
  const head = g.starfarers.pending?.[0];
  if (g.phase !== 'sfDecision' || !head) throw new Error('Nothing to decide');
  if (head.playerId !== action.playerId) throw new Error("It's not your decision");
  const pid = action.playerId;
  let next = popPending(g);
  const events: Events = [];
  switch (head.kind) {
    case 'encounter':
      throw new Error('Answer the encounter card');
    case 'giveResource': {
      const r = action.resource;
      if (!r || hand(g, pid)[r] <= 0) throw new Error('Give a resource you hold');
      next = addCards(takeCards(next, pid, { [r]: 1 }), head.to, { [r]: 1 });
      events.push({ playerId: pid, text: `gave 1 card to ${g.players.find((p) => p.id === head.to)?.name}` });
      break;
    }
    case 'takeResources': {
      const res: Cost = head.only ? { [head.only]: head.count } : action.resources ?? (action.resource ? { [action.resource]: 1 } : {});
      if (cardCount(res) !== head.count) throw new Error(`Take ${head.count} resource${head.count === 1 ? '' : 's'}`);
      next = addCards(next, pid, res);
      events.push({ playerId: pid, text: `took ${head.count} resource${head.count === 1 ? '' : 's'} from the supply` });
      break;
    }
    case 'addUpgrade': {
      if (!action.upgrade) throw new Error('Choose an upgrade');
      next = changeUpgrade(next, pid, action.upgrade, 1);
      events.push({ playerId: pid, text: `added a ${action.upgrade} to their mothership` });
      break;
    }
    case 'removeUpgrade': {
      if (!action.upgrade) throw new Error('Choose an upgrade to remove');
      next = changeUpgrade(next, pid, action.upgrade, -1);
      events.push({ playerId: pid, text: `lost a ${action.upgrade} from their mothership` });
      break;
    }
    case 'targetedEncounter': {
      const have = !!action.accept;
      const flight = next.starfarers.flight!;
      next = sfPatch(next, {
        flight: {
          ...flight,
          encounterFor: { ...flight.encounterFor, [pid]: have },
          skipped: { ...flight.skipped, [pid]: head.black && !have },
        },
      });
      events.push({
        playerId: pid,
        text: head.black
          ? have
            ? 'faces the encounter'
            : 'ignores the encounter (Targeted Encounter)'
          : have
            ? 'chooses to have an encounter (Targeted Encounter)'
            : 'flies on without an encounter',
      });
      break;
    }
    case 'donation': {
      if (action.accept) {
        if (hand(g, pid)[head.resource] <= 0) throw new Error(`You have no ${RES_NAME[head.resource]} to give`);
        next = addCards(takeCards(next, pid, { [head.resource]: 1 }), head.from, { [head.resource]: 1 });
        next = addFame(addFame(next, pid, 1), head.from, 1);
        events.push({ playerId: pid, text: `gave 1 ${RES_NAME[head.resource]} (Glorious Donation): both get a fame medal piece` });
      } else {
        events.push({ playerId: pid, text: 'declined the Glorious Donation' });
      }
      break;
    }
    default:
      // The New Encounters decisions (newEncounters.ts).
      next = decideNe(next, head, action, events);
  }
  next = pushStarfarersEvents(next, events);
  return continueFlow(next);
}

// ---------------------------------------------------------------------------
// Flight phase: shaking, encounters (Rulebook pp. 6, 8; 5-6 rules p. 7).
// ---------------------------------------------------------------------------

function shake(rngState: number): [{ balls: [number, number]; sum: number; black: boolean }, number] {
  let rng = rngState;
  let i1: number;
  let i2: number;
  [i1, rng] = rngInt(rng, SF_MOTHERSHIP_BALLS.length);
  [i2, rng] = rngInt(rng, SF_MOTHERSHIP_BALLS.length - 1);
  if (i2 >= i1) i2 += 1;
  const b1 = SF_MOTHERSHIP_BALLS[i1]!;
  const b2 = SF_MOTHERSHIP_BALLS[i2]!;
  return [{ balls: [b1, b2], sum: b1 + b2, black: b1 === SF_BLACK_BALL || b2 === SF_BLACK_BALL }, rng];
}

function startFlight(state: G): G {
  const pilots = sfTurnPilots(state);
  const flyers = pilots.filter((p) => state.starfarers.ships.some((s) => s.owner === p));
  // Nobody has a ship on the board: no flight phase.
  if (flyers.length === 0) return advanceTurn(state);
  // Pilot 1 shakes (even without ships of their own, for Pilot 2).
  const [res, rng] = shake(state.rngState);
  const baseSpeed = res.black ? SF_ENCOUNTER_BASE_SPEED : res.sum;
  const flight: SfFlightState = {
    stage: 'targeted',
    pilots: flyers,
    index: 0,
    baseSpeed,
    black: res.black,
    encounterFor: Object.fromEntries(flyers.map((p) => [p, res.black])),
    skipped: {},
    movingShipId: null,
    jumps: 0,
    answers: [],
  };
  let next: G = { ...state, rngState: rng, pendingTrade: undefined };
  next = sfPatch(next, {
    flight,
    lastShake: { balls: res.balls, baseSpeed, encounter: res.black },
  });
  next = pushStarfarersEvents(next, [
    {
      playerId: pilots[0]!,
      text: res.black ? 'shook the mothership: a black ball — an encounter! Base speed 3' : `shook the mothership: base speed ${baseSpeed}`,
    },
  ]);
  // Targeted Encounter (Travelers): each flying pilot with the card chooses first.
  const targeted: SfPending[] = flyers
    .filter((p) => sfHasEffect(next.starfarers.motherships[p], 'targetedEncounter'))
    .map((p) => ({ kind: 'targetedEncounter', playerId: p, black: res.black }));
  if (targeted.length > 0) {
    next = pushPending(sfPatch({ ...next, phase: 'sfDecision' }, { resumePhase: 'sfFlight' }), targeted);
    return continueFlow(next);
  }
  return beginEncounters(next);
}

function beginEncounters(state: G): G {
  const flight = state.starfarers.flight!;
  const facing = flight.pilots.filter((p) => flight.encounterFor[p]);
  if (facing.length === 0) return startMovement(state);
  // The player to the left of Pilot 1 draws the top card; it applies to every pilot facing it.
  let deck = [...(state.starfarers.encounterDeck ?? [])];
  let discard = [...(state.starfarers.encounterDiscard ?? [])];
  let rng = state.rngState;
  if (deck.length === 0) {
    // ASSUMPTION: the rulebook doesn't say; an empty deck is reshuffled from its discards.
    [deck, rng] = shuffle(rng, discard);
    discard = [];
  }
  const cardId = deck.pop() ?? 'spacePirate';
  discard.push(cardId);
  let next = sfPatch(
    { ...state, rngState: rng },
    { encounterDeck: deck, encounterDiscard: discard, flight: { ...flight, stage: 'answers', answers: [] } },
  );
  const card = SF_ENCOUNTER_CARDS[cardId]!;
  next = pushStarfarersEvents(next, [{ playerId: facing[0]!, text: `encounter: ${card.prompt}` }]);
  next = pushPending(sfPatch(next, { resumePhase: 'sfFlight' }), facing.map((p) => ({ kind: 'encounter', playerId: p, cardId })));
  return continueFlow({ ...next, phase: 'sfDecision' });
}

export function handleSfResolveEncounter(state: GameState, action: SfResolveEncounterAction): GameState {
  const g = game(state);
  const head = g.starfarers.pending?.[0];
  if (g.phase !== 'sfDecision' || head?.kind !== 'encounter') throw new Error('No encounter card to answer');
  if (head.playerId !== action.playerId) throw new Error("It's not your encounter");
  const card = SF_ENCOUNTER_CARDS[head.cardId]!;
  const choice = action.choiceIndex;
  if (!Number.isInteger(choice) || choice < 0 || choice >= card.results.length) throw new Error('Choose one of the answers');
  let next = popPending(g);
  let gift: Cost | undefined;
  if (card.gift) {
    gift = action.gift ?? {};
    if (cardCount(gift) !== choice) throw new Error(`Pay ${choice} resource card${choice === 1 ? '' : 's'} as your gift`);
    if (choice > 0) next = takeCards(next, action.playerId, gift);
  }
  const flight = next.starfarers.flight!;
  next = sfPatch(next, {
    flight: { ...flight, answers: [...flight.answers, { playerId: action.playerId, cardId: card.id, choice, ...(gift ? { gift } : {}) }] },
  });
  next = pushStarfarersEvents(next, [{ playerId: action.playerId, text: `answered: ${card.options[choice]}` }]);
  return continueFlow(next);
}

// ASSUMPTION: the rulebook's card 16 says "shake your respective motherships
// and compare the Mothership Strength" and that each cannon adds 1 to combat
// strength (p. 6); the Almanac's exact formula isn't in docs/, so strength =
// the two balls' values + cannons (mothership + Scientists cards).
function strength(state: G, pid: PlayerId, rng: number): [number, [number, number], number] {
  const [res, r] = shake(rng);
  const bonus = sfEffectCount(state.starfarers.motherships[pid], 'encounterStrength');
  return [res.sum + sfCannons(state.starfarers, pid) + bonus, res.balls, r];
}

/** Resolve the next pilot's answer (Pilot 1's result first, 5-6 rules p. 7). */
function resolveNextAnswer(state: G): G {
  const flight = state.starfarers.flight!;
  // Every facing pilot must have answered first.
  if (flight.stage === 'answers') {
    const next = sfPatch(state, { flight: { ...flight, stage: 'results' } });
    return resolveNextAnswer(next);
  }
  const [answer, ...rest] = flight.answers;
  if (!answer) return startMovement(state);
  let next = sfPatch(state, { flight: { ...flight, answers: rest } });
  const pid = answer.playerId;
  const card = SF_ENCOUNTER_CARDS[answer.cardId]!;
  const events: Events = [];
  let step: SfEncounterStep = card.results[answer.choice]!;
  // The adversary for checks is the player to your right (5-6: each pilot's own right neighbour).
  const right = sfRightOf(next, pid);
  while (step.kind === 'check') {
    let pass: boolean;
    if (step.test === 'boostersVsRight') {
      const mine = next.starfarers.motherships[pid]!.boosters;
      const theirs = next.starfarers.motherships[right]!.boosters;
      pass = mine >= theirs;
      events.push({ playerId: pid, text: `boosters ${mine} vs ${theirs}: ${pass ? 'escaped' : 'must fight'}` });
    } else {
      let rng = next.rngState;
      let mine: number;
      let theirs: number;
      let b1: [number, number];
      let b2: [number, number];
      [mine, b1, rng] = strength(next, pid, rng);
      [theirs, b2, rng] = strength(next, right, rng);
      next = { ...next, rngState: rng };
      pass = mine >= theirs;
      events.push({
        playerId: pid,
        text: `fought (${b1.join('+')} + cannons = ${mine} vs ${b2.join('+')} + cannons = ${theirs}): ${pass ? 'victory' : 'defeat'}`,
      });
    }
    step = pass ? step.pass : step.fail;
  }
  events.push({ playerId: pid, text: step.text });
  if (step.fame) next = addFame(next, pid, step.fame);
  const decisions: SfPending[] = [];
  if (step.take) {
    if (step.take.only) next = addCards(next, pid, { [step.take.only]: step.take.count });
    else decisions.push({ kind: 'takeResources', playerId: pid, count: step.take.count });
  }
  if (step.othersGive) {
    let other = sfLeftOf(next, pid);
    while (other !== pid) {
      if (totalResources(hand(next, other)) > 0) decisions.push({ kind: 'giveResource', playerId: other, to: pid });
      other = sfLeftOf(next, other);
    }
  }
  if (step.addUpgrade && anyAddable(next.starfarers, pid)) decisions.push({ kind: 'addUpgrade', playerId: pid });
  if (step.removeUpgrade && anyRemovable(next.starfarers, pid)) decisions.push({ kind: 'removeUpgrade', playerId: pid });
  next = pushStarfarersEvents(next, events);
  next = pushPending(next, decisions);
  // New Encounters results (space jumps, escape pods, amoebas, ...).
  if (step.ne) next = applyNeOutcome(next, pid, step.ne);
  return continueFlow(next);
}

function startMovement(state: G): G {
  const flight = state.starfarers.flight!;
  return pilotMoves(sfPatch(state, { flight: { ...flight, stage: 'moving', index: 0 } }), 0);
}

function pilotMoves(state: G, index: number): G {
  const flight = state.starfarers.flight!;
  const pid = flight.pilots[index]!;
  const sf = state.starfarers;
  // New Encounters "Ignore boosters when determining speed" (p. 3).
  const boosters = (flight.ignoreBoosters ?? []).includes(pid) ? 0 : sfBoosters(sf, pid);
  const speed = flight.baseSpeed + boosters;
  const bonus = sfScenarioHooks(sf).missionShipSpeed ?? 0;
  const ships = sf.ships.map((s) => {
    if (s.owner !== pid) return s;
    // An encounter card's space jump was this ship's flight.
    if (s.neJumped) return { ...s, mpLeft: 0, startNodeId: s.nodeId, moved: true, jumped: true, done: true };
    return { ...s, mpLeft: speed + (s.kind === 'mission' ? bonus : 0), startNodeId: s.nodeId, moved: false, jumped: false, done: false };
  });
  const idx = state.playerOrder.indexOf(pid);
  return sfPatch(
    { ...state, phase: 'sfFlight', currentPlayerIndex: idx },
    {
      ships,
      flight: { ...flight, index, movingShipId: null, jumps: 0 },
      activePilot: idx === sf.pilot1Index ? 1 : 2,
      pendingEncounter: null,
      resumePhase: undefined,
    },
  );
}

// ---------------------------------------------------------------------------
// Flight phase: moving (Rulebook pp. 6-8).
// ---------------------------------------------------------------------------

function ensureMoving(state: G, pid: PlayerId): SfFlightState {
  if (state.phase !== 'sfFlight') throw new Error('Move ships during the flight phase');
  ensureTurn(state, pid);
  const flight = state.starfarers.flight;
  if (!flight || flight.stage !== 'moving') throw new Error('Resolve the encounter first');
  return flight;
}

/** Finish the moving ship's move when another ship starts (ships move one by one). */
function finishMovingShip(state: G, exceptId: string | null): G {
  const flight = state.starfarers.flight!;
  const id = flight.movingShipId;
  if (!id || id === exceptId) return state;
  const ship = state.starfarers.ships.find((s) => s.id === id);
  let next = sfPatch(state, { flight: { ...flight, movingShipId: null } });
  if (!ship) return next;
  if (!sfCanEndAt(state.starfarers, ship, ship.nodeId)) {
    throw new Error('Your moving ship may not end its flight where it is: move it on first');
  }
  next = sfPatch(next, { ships: next.starfarers.ships.map((s) => (s.id === id ? { ...s, done: true } : s)) });
  return next;
}

function revealSystem(state: G, system: SfPlanetarySystem, pid: PlayerId, events: Events): G {
  const hidden = { ...(state.starfarers.hiddenDiscs ?? {}) };
  let next = state;
  const specials: number[] = [];
  const planets = system.planets.map((p, i) => {
    const d = hidden[p.id];
    if (!d) return p;
    delete hidden[p.id];
    if (d.kind === 'number') return { ...p, number: d.numbers[0]!, number2: d.numbers[1] ?? null };
    specials.push(i);
    return { ...p, number: null, obstacle: { kind: d.kind, req: d.req } };
  }) as SfPlanetarySystem['planets'];
  next = sfPatch(next, {
    hiddenDiscs: hidden,
    systems: next.starfarers.systems.map((s) => (s.id === system.id ? { ...s, explored: true, planets } : s)),
  });
  const shown = planets
    .map((p) =>
      p.obstacle
        ? `${p.obstacle.kind === 'pirate' ? 'a pirate base' : p.obstacle.kind === 'ice' ? 'an ice planet' : 'an artifact'}${p.obstacle.req > 0 ? ` (${p.obstacle.req})` : ''}`
        : String(p.number),
    )
    .join(', ');
  events.push({ playerId: pid, text: `explored ${system.name}: ${shown}` });
  const hooks = sfScenarioHooks(next.starfarers);
  if (hooks.onRevealSpecial) {
    for (const i of specials) next = hooks.onRevealSpecial(next, system.id, i) ?? next;
  }
  return next;
}

/** Free a pirate base / terraform an ice planet / find an artifact (Rulebook pp. 7-8; 5-6 rules p. 6). */
export function clearObstacle(state: G, pid: PlayerId, systemId: string, index: number): G {
  const system = state.starfarers.systems.find((s) => s.id === systemId)!;
  const planet = system.planets[index]!;
  const obs = planet.obstacle;
  if (!obs) throw new Error('No special token on that planet');
  const sf = state.starfarers;
  if (obs.kind === 'pirate' && sfCannons(sf, pid) < obs.req) throw new Error(`You need ${obs.req} cannons to defeat this pirate base`);
  if (obs.kind === 'ice' && sfFreightPods(sf, pid) < obs.req) throw new Error(`You need ${obs.req} freight pods to terraform this ice planet`);
  if (obs.kind === 'artifact' && sfCivilizations(sf.motherships[pid]) < obs.req) {
    throw new Error(`You need friendship cards of ${obs.req} civilizations to find this artifact`);
  }
  const [disc, ...reserve] = sf.reserveNumbers;
  const ms = sf.motherships[pid]!;
  let next = sfPatch(state, {
    reserveNumbers: reserve,
    systems: sf.systems.map((s) =>
      s.id === systemId
        ? {
            ...s,
            planets: s.planets.map((p, i) => (i === index ? { ...p, obstacle: null, number: disc ?? null, number2: null } : p)) as SfPlanetarySystem['planets'],
          }
        : s,
    ),
    motherships: {
      ...sf.motherships,
      [pid]: { ...ms, specialMedals: ms.specialMedals + 1, specialTokens: [...(ms.specialTokens ?? []), { ...obs }] },
    },
  });
  const what = obs.kind === 'pirate' ? 'freed a planet from a pirate base' : obs.kind === 'ice' ? 'terraformed an ice planet' : 'found an artifact';
  next = pushStarfarersEvents(next, [{ playerId: pid, text: `${what} in ${system.name} (+1 VP); the planet now produces on ${disc ?? '—'}` }]);
  const hooks = sfScenarioHooks(next.starfarers);
  if (hooks.onObstacleCleared) next = hooks.onObstacleCleared(next, pid, systemId, index, obs.kind);
  return next;
}

/** A ship arrived at (or passed) `nodeId`: explore, then free / terraform / find what it can. */
export function arriveAt(state: G, pid: PlayerId, nodeId: string, ship: SfShip): G {
  const events: Events = [];
  let next = state;
  const touched = new Set(sfPlanetsAt(next.starfarers, nodeId).map((x) => x.system.id));
  for (const sysId of touched) {
    const sys = next.starfarers.systems.find((s) => s.id === sysId)!;
    if (!sys.explored) next = revealSystem(next, sys, pid, events);
  }
  next = pushStarfarersEvents(next, events);
  const canClear = sfScenarioHooks(next.starfarers).canClearObstacle?.(ship) ?? true;
  for (const { system, index } of sfPlanetsAt(next.starfarers, nodeId)) {
    const obs = system.planets[index]!.obstacle;
    if (!obs || !canClear) continue;
    const sf = next.starfarers;
    const ok =
      obs.kind === 'pirate'
        ? sfCannons(sf, pid) >= obs.req
        : obs.kind === 'ice'
          ? sfFreightPods(sf, pid) >= obs.req
          : sfCivilizations(sf.motherships[pid]) >= obs.req;
    if (ok) next = clearObstacle(next, pid, system.id, index);
  }
  return next;
}

export function handleSfMoveShip(state: GameState, action: SfMoveShipAction): GameState {
  const g = game(state);
  ensureMoving(g, action.playerId);
  const ship = g.starfarers.ships.find((s) => s.id === action.shipId && s.owner === action.playerId);
  if (!ship) throw new Error('Ship not found');
  if (ship.done || ship.jumped) throw new Error('That ship has finished its flight this turn');
  const from = g.starfarers.spaceNodes[ship.nodeId];
  if (!from?.neighbors.includes(action.toNodeId)) throw new Error('Move one intersection at a time along the flight paths');
  if (ship.mpLeft < 1) throw new Error('That ship has used up its speed');
  if ((g.starfarers.blockedNodes ?? []).includes(action.toNodeId)) throw new Error('No ship may move onto or over an amoeba');
  let next = finishMovingShip(g, ship.id);
  const moved: SfShip = { ...ship, nodeId: action.toNodeId, mpLeft: ship.mpLeft - 1, moved: true };
  const sfAfter = { ...next.starfarers, ships: next.starfarers.ships.map((s) => (s.id === ship.id ? moved : s)) };
  const canStop = sfCanFinishFrom(sfAfter, moved, action.toNodeId, moved.mpLeft);
  const docks =
    moved.kind === 'trade' &&
    sfAfter.spaceNodes[action.toNodeId]?.kind === 'dock' &&
    sfEstablishBlocker({ ...next, starfarers: sfAfter }, moved) === null;
  if (!canStop && !docks) throw new Error("That step would leave the ship nowhere it may end its flight");
  next = sfPatch(next, { ships: sfAfter.ships, flight: { ...next.starfarers.flight!, movingShipId: ship.id } });
  next = arriveAt(next, action.playerId, action.toNodeId, moved);
  if (action.establishColonySiteId || action.establishOutpostId) {
    return handleSfEstablish(next, { type: 'sfEstablish', playerId: action.playerId, shipId: ship.id });
  }
  return next;
}

export function handleSfEstablish(state: GameState, action: SfEstablishAction): GameState {
  const g = game(state);
  ensureMoving(g, action.playerId);
  const ship = g.starfarers.ships.find((s) => s.id === action.shipId && s.owner === action.playerId);
  if (!ship) throw new Error('Ship not found');
  const blocker = sfEstablishBlocker(g, ship);
  if (blocker) throw new Error(blocker);
  const pid = action.playerId;
  const flight = g.starfarers.flight!;
  // Finish any other ship's move first; this ship's flight ends here.
  let next = finishMovingShip(g, ship.id);
  next = sfPatch(next, {
    ships: next.starfarers.ships.filter((s) => s.id !== ship.id),
    flight: { ...next.starfarers.flight!, movingShipId: flight.movingShipId === ship.id ? null : next.starfarers.flight!.movingShipId },
  });
  if (ship.kind === 'colony') {
    const at = sfSiteAt(next.starfarers, ship.nodeId)!;
    next = patchStarfarers(next, (sf) => ({
      ...sf,
      systems: sf.systems.map((s) =>
        s.id === at.system.id ? { ...s, sites: s.sites.map((x) => (x.id === at.site.id ? { ...x, owner: pid } : x)) } : s,
      ),
    }));
    return pushStarfarersEvents(next, [{ playerId: pid, text: `founded a colony in ${at.system.name} (+1 VP)` }]);
  }
  const out = next.starfarers.outposts.find((o) => o.nodeId === ship.nodeId)!;
  const cardId = action.friendshipCardId ?? out.cardsLeft[0];
  if (cardId !== undefined && !out.cardsLeft.includes(cardId)) throw new Error('Choose one of the friendship cards still available');
  const before = out.friendshipHolder;
  next = patchStarfarers(next, (sf) =>
    refreshOutpostHolders({
      ...sf,
      outposts: sf.outposts.map((o) =>
        o.id === out.id ? { ...o, stations: [...o.stations, pid], cardsLeft: o.cardsLeft.filter((c) => c !== cardId) } : o,
      ),
      motherships: {
        ...sf.motherships,
        [pid]: { ...sf.motherships[pid]!, friendshipCards: cardId ? [...sf.motherships[pid]!.friendshipCards, cardId] : sf.motherships[pid]!.friendshipCards },
      },
    }),
  );
  const after = next.starfarers.outposts.find((o) => o.id === out.id)!.friendshipHolder;
  const events: Events = [
    { playerId: pid, text: `built a trade station at ${out.name}${cardId && SF_FRIENDSHIP_CARDS[cardId] ? ` and took "${SF_FRIENDSHIP_CARDS[cardId]!.name}"` : ''}` },
  ];
  if (after === pid && before !== pid) events.push({ playerId: pid, text: `took ${out.name}' friendship marker (+2 VP)` });
  next = pushStarfarersEvents(next, events);
  const hooks = sfScenarioHooks(next.starfarers);
  if (hooks.onTradeStation) next = hooks.onTradeStation(next, pid, out.id);
  return next;
}

/** May this pilot's colony ship stay where it parked last flight? Only if it can't move away legally. */
function stuck(sf: StarfarersState, ship: SfShip): boolean {
  const probe = { ...ship, startNodeId: undefined };
  for (const n of sf.spaceNodes[ship.nodeId]?.neighbors ?? []) {
    if (sfCanFinishFrom(sf, { ...probe, nodeId: n }, n, Math.max(0, ship.mpLeft - 1))) return false;
  }
  return true;
}

function finishPilotFlight(state: G, pid: PlayerId): G {
  let next = finishMovingShip(state, null);
  const sf = next.starfarers;
  for (const s of sf.ships) {
    if (s.owner !== pid) continue;
    if (s.moved && !s.jumped && !sfCanEndAt(sf, s, s.nodeId)) {
      throw new Error('A ship may not end its flight where it is');
    }
    if (s.jumped && !sfCanEndAt(sf, { ...s, startNodeId: undefined }, s.nodeId)) {
      throw new Error('A ship may not end its flight where it is');
    }
    if (s.parkedAt && s.nodeId === s.parkedAt && !stuck(sf, s)) {
      throw new Error('Your colony ship must leave the colony site or found the colony there this turn');
    }
  }
  const ships = sf.ships.map((s) => {
    if (s.owner !== pid) return s;
    const onSite = s.kind === 'colony' && sf.spaceNodes[s.nodeId]?.kind === 'colonySite';
    const { startNodeId: _a, moved: _b, jumped: _c, done: _d, parkedAt: _e, neJumped: _f, ...rest } = s;
    void _a;
    void _b;
    void _c;
    void _d;
    void _e;
    void _f;
    return { ...rest, mpLeft: 0, ...(onSite ? { parkedAt: s.nodeId } : {}) };
  });
  next = sfPatch(next, { ships });
  const flight = next.starfarers.flight!;
  if (flight.index + 1 < flight.pilots.length) return pilotMoves(next, flight.index + 1);
  return advanceTurn(next);
}

function advanceTurn(state: G): G {
  const sf = state.starfarers;
  const n = state.players.length;
  const p1 = (sf.pilot1Index + 1) % n;
  const p2 = sf.pilot2Index !== null ? (sf.pilot2Index + 1) % n : null;
  return {
    ...state,
    starfarers: {
      ...sf,
      pilot1Index: p1,
      pilot2Index: p2,
      activePilot: 1,
      flight: null,
      lastShake: null,
      pendingEncounter: null,
      pending: [],
      resumePhase: undefined,
      usedThisTurn: {},
      turnCount: (sf.turnCount ?? 0) + 1,
      ships: sf.ships.map((s) => ({ ...s, mpLeft: 0 })),
    },
    currentPlayerIndex: p1,
    turnHolderIndex: p1,
    phase: 'rollOrPlayKnight',
    hasRolledThisTurn: false,
    hasPlayedDevCardThisTurn: false,
    tradesProposedThisTurn: 0,
    countersThisTurn: undefined,
    lastRoll: null,
    pendingTrade: undefined,
    tradeResourcesThisTurn: undefined,
    proposedTradesThisTurn: undefined,
    discardState: undefined,
  };
}

export function handleSfEndTurn(state: GameState, action: EndTurnAction): GameState {
  const g = game(state);
  ensureTurn(g, action.playerId);
  const sf = g.starfarers;
  if (g.phase === 'main') {
    if (!g.hasRolledThisTurn) throw new Error('Roll the dice first');
    const token = tokenBlocker(g, action.playerId);
    if (token) throw new Error(token);
    // 5-6: Pilot 1's trade & build hands over to Pilot 2's.
    if (sf.pilot2Index !== null && sf.activePilot === 1) {
      return sfPatch({ ...g, currentPlayerIndex: sf.pilot2Index, pendingTrade: undefined }, { activePilot: 2 });
    }
    return startFlight(sfPatch({ ...g, currentPlayerIndex: sf.pilot1Index, pendingTrade: undefined }, { activePilot: 1 }));
  }
  if (g.phase === 'sfFlight') {
    ensureMoving(g, action.playerId);
    return finishPilotFlight(g, action.playerId);
  }
  throw new Error(`Cannot end turn in phase ${g.phase}`);
}

// ---------------------------------------------------------------------------
// The Travelers (5-6 rules p. 8).
// ---------------------------------------------------------------------------

function used(sf: StarfarersState, pid: PlayerId, what: 'donation' | 'shipExchange'): boolean {
  return (sf.usedThisTurn?.[pid] ?? []).includes(what);
}

function markUsed(state: G, pid: PlayerId, what: 'donation' | 'shipExchange'): G {
  const u = state.starfarers.usedThisTurn ?? {};
  return sfPatch(state, { usedThisTurn: { ...u, [pid]: [...(u[pid] ?? []), what] } });
}

/** Is `pid` one of this turn's pilots (their turn, 5-6 rules p. 8 "as either pilot")? */
function isPilotTurn(state: G, pid: PlayerId): boolean {
  return sfTurnPilots(state).includes(pid) && pid === currentPlayerId(state);
}

export function handleSfTravelers(state: GameState, action: SfTravelersAction): GameState {
  const g = game(state);
  const pid = action.playerId;
  const ms = g.starfarers.motherships[pid];
  if (!ms) throw new Error('Unknown player');
  if (action.card === 'spaceJump') {
    const flight = ensureMoving(g, pid);
    if (sfEffectCount(ms, 'spaceJump') <= flight.jumps) throw new Error('No Space Jump card left to use this flight');
    if (flight.black) throw new Error('No space jump after a black ball');
    if (sfBoosters(g.starfarers, pid) < 3) throw new Error('A space jump needs 3 or more boosters');
    const ship = g.starfarers.ships.find((s) => s.id === action.shipId && s.owner === pid);
    if (!ship) throw new Error('Ship not found');
    if (ship.moved || ship.jumped || ship.done) throw new Error('A space jump replaces the ship’s whole move this turn');
    const to = action.toNodeId;
    if (!to || !g.starfarers.spaceNodes[to] || to === ship.nodeId) throw new Error('Choose where to jump');
    let next = finishMovingShip(g, null);
    // ASSUMPTION: the rules don't say where a jump may go; any intersection the
    // ship may end its flight on (or a docking point to build a trade station).
    const probe: SfShip = { ...ship, nodeId: to, startNodeId: ship.startNodeId ?? ship.nodeId };
    const sfAfter = { ...next.starfarers, ships: next.starfarers.ships.map((s) => (s.id === ship.id ? probe : s)) };
    const okEnd = sfCanEndAt(sfAfter, probe, to);
    const docks = probe.kind === 'trade' && sfAfter.spaceNodes[to]!.kind === 'dock' && sfEstablishBlocker({ ...next, starfarers: sfAfter }, probe) === null;
    if (!okEnd && !docks) throw new Error('Your ship may not end its flight there');
    next = sfPatch(next, {
      ships: next.starfarers.ships.map((s) => (s.id === ship.id ? { ...s, nodeId: to, mpLeft: 0, moved: true, jumped: true, done: true } : s)),
      flight: { ...next.starfarers.flight!, jumps: flight.jumps + 1, movingShipId: null },
    });
    next = pushStarfarersEvents(next, [{ playerId: pid, text: 'made a space jump' }]);
    return arriveAt(next, pid, to, { ...ship, nodeId: to });
  }
  if (action.card === 'donation') {
    if (!sfHasEffect(ms, 'donation')) throw new Error('You have no Glorious Donation card');
    if (g.phase !== 'main' && g.phase !== 'sfFlight') throw new Error('Ask for a donation during your turn');
    if (!isPilotTurn(g, pid)) throw new Error('Not your turn');
    if (used(g.starfarers, pid, 'donation')) throw new Error('Glorious Donation once per turn');
    const target = action.target;
    const res = action.resource;
    if (!target || target === pid || !g.players.some((p) => p.id === target) || !res) throw new Error('Ask another player for a resource');
    let next = markUsed(g, pid, 'donation');
    next = pushStarfarersEvents(next, [
      { playerId: pid, text: `asked ${g.players.find((p) => p.id === target)?.name} for 1 ${RES_NAME[res]} (Glorious Donation)` },
    ]);
    if (hand(g, target)[res] <= 0) {
      // They can't give it: nothing happens.
      return pushStarfarersEvents(next, [{ playerId: target, text: `has no ${RES_NAME[res]} to give` }]);
    }
    next = pushPending(sfPatch(next, { resumePhase: g.phase }), [{ kind: 'donation', playerId: target, from: pid, resource: res }]);
    return continueFlow({ ...next, phase: 'sfDecision' });
  }
  if (action.card === 'shipExchange') {
    if (!sfHasEffect(ms, 'shipExchange')) throw new Error('You have no Ship Exchange card');
    if (g.phase !== 'main' && g.phase !== 'sfFlight' && g.phase !== 'rollOrPlayKnight') throw new Error('Exchange a ship during your turn');
    if (!isPilotTurn(g, pid)) throw new Error('Not your turn');
    if (used(g.starfarers, pid, 'shipExchange')) throw new Error('Ship Exchange once per turn');
    const ship = g.starfarers.ships.find((s) => s.id === action.shipId && s.owner === pid);
    if (!ship || ship.kind === 'mission') throw new Error('Choose one of your colony or trade ships');
    const kind = ship.kind === 'colony' ? 'trade' : 'colony';
    const sf = g.starfarers;
    if (kind === 'trade' && sfStationsInSupply(sf, pid) <= 0) throw new Error('No trade station left in your supply');
    if (kind === 'colony' && sfColoniesInSupply(sf, pid) <= 0) throw new Error('No colony left in your supply');
    const node = sf.spaceNodes[ship.nodeId]!;
    if ((kind === 'trade' && node.kind === 'colonySite') || (kind === 'colony' && node.kind === 'dock')) {
      throw new Error('That ship may not stand where it is as the other kind');
    }
    // A ship in the middle of its move must still be able to end it as the other kind.
    if (g.phase === 'sfFlight' && ship.moved && !ship.done && !sfCanFinishFrom(sf, { ...ship, kind }, ship.nodeId, ship.mpLeft)) {
      throw new Error('As the other kind that ship could not end its flight');
    }
    let next = markUsed(g, pid, 'shipExchange');
    next = sfPatch(next, {
      ships: sf.ships.map((s) => (s.id === ship.id ? { ...s, kind, parkedAt: undefined } : s)),
    });
    return pushStarfarersEvents(next, [{ playerId: pid, text: `turned a ${ship.kind} ship into a ${kind} ship (Ship Exchange)` }]);
  }
  throw new Error('Unknown Travelers card');
}

// ---------------------------------------------------------------------------
// 5-6 player set-up (5-6 rules pp. 4-5).
// ---------------------------------------------------------------------------

export function handleSfSetup(state: GameState, action: SfSetupAction): GameState {
  const g = game(state);
  const setup = g.starfarers.setup;
  if (g.phase !== 'sfSetup' || !setup) throw new Error('Not in the set-up');
  const pid = action.playerId;
  if (setup.order[setup.index] !== pid) throw new Error('Not your set-up turn');
  const sf = g.starfarers;
  let next: G = g;
  const events: Events = [];
  if (setup.round === 1 || setup.round === 2) {
    const at = action.nodeId ? sfSiteAt(sf, action.nodeId) : null;
    if (!at || !at.system.isHome) throw new Error('Place your colony on a colony site of the Catanian Colonies');
    if (at.site.owner || at.site.blockedByNeutral) throw new Error('That colony site is taken');
    next = patchStarfarers(next, (cur) => ({
      ...cur,
      systems: cur.systems.map((s) =>
        s.id === at.system.id ? { ...s, sites: s.sites.map((x) => (x.id === at.site.id ? { ...x, owner: pid } : x)) } : s,
      ),
    }));
    events.push({ playerId: pid, text: `placed a colony in ${at.system.name}` });
  } else if (setup.round === 3) {
    const at = action.nodeId ? sfSiteAt(sf, action.nodeId) : null;
    if (!at || at.site.owner !== pid || at.site.isSpaceport) throw new Error('Turn one of your colonies into a spaceport');
    const sites = (sf.spaceNodes[at.site.nodeId!]?.neighbors ?? []).filter((n) => !sfOccupied(sf, n));
    if (!action.shipNodeId || !sites.includes(action.shipNodeId)) throw new Error('Place your ship on a free spaceport site of that spaceport');
    const kind = action.shipKind === 'trade' ? 'trade' : 'colony';
    next = patchStarfarers(next, (cur) => ({
      ...cur,
      systems: cur.systems.map((s) =>
        s.id === at.system.id ? { ...s, sites: s.sites.map((x) => (x.id === at.site.id ? { ...x, isSpaceport: true } : x)) } : s,
      ),
      ships: [...cur.ships, { id: shipId(cur, pid), owner: pid, kind, nodeId: action.shipNodeId!, mpLeft: 0, cargo: 0 }],
    }));
    events.push({ playerId: pid, text: `built a spaceport and placed a ${kind} ship` });
  } else {
    const u = action.upgrade;
    if (!u || setup.upgradePool[u] <= 0) throw new Error('Take one of the upgrades laid out');
    next = changeUpgrade(next, pid, u, 1);
    next = sfPatch(next, { setup: { ...setup, upgradePool: { ...setup.upgradePool, [u]: setup.upgradePool[u] - 1 } } });
    events.push({ playerId: pid, text: `took a ${u} for their mothership` });
  }
  next = pushStarfarersEvents(next, events);
  const cur = next.starfarers.setup!;
  if (cur.index + 1 < cur.order.length) {
    const idx = cur.index + 1;
    return sfPatch({ ...next, currentPlayerIndex: next.playerOrder.indexOf(cur.order[idx]!) }, { setup: { ...cur, index: idx } });
  }
  const order = next.playerOrder;
  if (cur.round === 1) {
    // Round 2 starts with the last player of round 1, counterclockwise.
    const o = [...order].reverse();
    return sfPatch({ ...next, currentPlayerIndex: order.indexOf(o[0]!) }, { setup: { ...cur, round: 2, order: o, index: 0 } });
  }
  if (cur.round === 2) {
    // 5 players: the 6th colour's colonies block the free sites (5-6 rules p. 5, note 3).
    next = patchStarfarers(next, (s) => ({
      ...s,
      systems: s.systems.map((sys) =>
        sys.isHome ? { ...sys, sites: sys.sites.map((x) => (x.owner ? x : { ...x, blockedByNeutral: true })) } : sys,
      ),
    }));
    // Round 3 starts with the last player of round 2 (the starting player), clockwise.
    return sfPatch({ ...next, currentPlayerIndex: 0 }, { setup: { ...cur, round: 3, order: [...order], index: 0 } });
  }
  if (cur.round === 3) {
    // Round 4 starts with the last player of round 3, counterclockwise.
    const o = [...order].reverse();
    return sfPatch({ ...next, currentPlayerIndex: order.indexOf(o[0]!) }, { setup: { ...cur, round: 4, order: o, index: 0 } });
  }
  // Set-up done: the starting player (Pilot 1) begins.
  return sfPatch({ ...next, phase: 'rollOrPlayKnight', currentPlayerIndex: 0, turnHolderIndex: 0 }, { setup: null });
}

export function handleSfMission(state: GameState, action: SfMissionAction): GameState {
  const g = game(state);
  ensureMoving(g, action.playerId);
  const next = handleNeMission(g, action, clearObstacle) as G;
  // Decisions a mission set off (a research card, Hog Kahm's resource) are
  // answered before the flight goes on.
  if ((next.starfarers.pending ?? []).length === 0) return next;
  return continueFlow(sfPatch({ ...next, phase: 'sfDecision' }, { resumePhase: 'sfFlight' }));
}

/**
 * The win check for both pilots (5-6 rules p. 7: "your turn" is Pilot 1's and
 * Pilot 2's; Pilot 1 first). The engine checks only the seat acting now; a
 * pilot who reaches the target while the other one acts (an encounter, a
 * Glorious Donation) wins at once too.
 */
export function sfDerive(state: GameState): GameState {
  if (!isStarfarers(state) || state.winner || state.phase === 'gameOver' || state.phase === 'sfSetup') return state;
  const derive = sfScenarioHooks(state.starfarers).derive;
  if (derive) state = derive(state);
  for (const pid of sfTurnPilots(state)) {
    if (calculateVictoryPoints(state, pid, true) >= state.settings.victoryPointsToWin) {
      return { ...state, winner: pid, phase: 'gameOver' };
    }
  }
  return state;
}
