// Catan: Starfarers – New Encounters (docs/catan starfarers new encounters.pdf):
// Scenario 1 The Pirate Hog Kahm (hogKahm.ts), Scenario 2 The Space Amoebas
// (amoebas.ts), Scenario 3 The Lost People (lostPeople.ts), 3-4 players,
// 17 VP. They use the Starfarers rules with additions (pp. 2-3, neShared.ts):
// a scenario mission ship, ship tokens, and 13 scenario encounter cards
// (neCards.ts) replacing 13 of the base deck. Each scenario plugs into the
// base rules (rules.ts) through the hooks below; the boards are in
// neBoards.ts.

import type {
  GameState,
  PlayerId,
  Resource,
  SfDecideAction,
  SfDisc,
  SfDiscIcon,
  SfMissionAction,
  SfObstacleKind,
  SfPending,
  SfShip,
  StarfarersState,
} from '../../types';
import { SF_COSTS } from './constants';
import type { SfNeOutcome } from './catalogue';
import { patchStarfarers, type StarfarersGame } from './state';
import { sfNodeAdjacentToSystem, sfNodesAdjacentToSystem } from './queries';
import { addShipToken, canPlaceShip, decideShared, jumpOrBuild, jumpTargets, shipLabel, type Events } from './neShared';
import {
  handleHogMission,
  hogDecide,
  hogDerive,
  hogDisc,
  hogEncounterDeck,
  hogInit,
  hogOutcome,
  hogPirateDefeated,
  hogReturnCargo,
  hogVacuous,
} from './hogKahm';
import {
  amoebaCanClear,
  amoebaDecide,
  amoebaEncounterDeck,
  amoebaInit,
  amoebaOnRoll,
  amoebaOutcome,
  amoebaVacuous,
  handleAmoebaMission,
} from './amoebas';
import {
  handleLostPeopleMission,
  lpDecide,
  lpDisc,
  lpEncounterDeck,
  lpInit,
  lpOnTradeStation,
  lpOutcome,
  lpReturnCargo,
  lpRevealArtifact,
} from './lostPeople';

type Cost = Partial<Record<Resource, number>>;
type G = StarfarersGame;

export interface SfScenarioHooks {
  // The scenario's mission ship (Corvette / Drone Ship / Research Vessel): its cost and extra speed.
  missionShipCost?: Cost;
  missionShipSpeed?: number;
  // Set-up: the scenario's own state (after the board, discs and decks are built).
  init?: (sf: StarfarersState, playerIds: PlayerId[], rng: number) => [StarfarersState, number];
  // Set-up: what a face-down disc of the base pool is in this scenario.
  scenarioDisc?: (disc: SfDisc, icon: SfDiscIcon) => SfDisc;
  // Set-up: the encounter deck (card ids, before shuffling).
  encounterDeck?: () => string[];
  // After the production dice are rolled, before production (decisions it queues are answered first).
  onRoll?: (state: G, d1: number, d2: number) => G;
  // May this ship free pirate bases / terraform ice planets?
  canClearObstacle?: (ship: SfShip) => boolean;
  onObstacleCleared?: (state: G, playerId: PlayerId, systemId: string, planetIndex: number, kind: SfObstacleKind) => G;
  // A planet's face-down disc turned out to be a special token: replace it.
  onRevealSpecial?: (state: G, systemId: string, planetIndex: number) => G | null;
  // A trade station was built at `outpostId` (a friendship card was taken).
  onTradeStation?: (state: G, playerId: PlayerId, outpostId: string) => G;
  // The scenario's mission actions (`sfMission`).
  mission?: (state: G, action: SfMissionAction, ship: SfShip) => G;
  // Scenario encounter results / decisions (null = not this scenario's).
  outcome?: (state: G, playerId: PlayerId, outcome: SfNeOutcome) => G | null;
  decide?: (state: G, head: SfPending, action: SfDecideAction, events: Events) => G | null;
  // A queued decision nobody can answer any more (skipped).
  vacuous?: (state: G, head: SfPending) => boolean;
  // After every action.
  derive?: (state: G) => G;
  // A mission ship taken off the board: what it carried goes back.
  returnCargo?: (state: G, ship: SfShip) => G;
}

let HOOKS: Partial<Record<StarfarersState['scenarioId'], SfScenarioHooks>> | null = null;

function hooksTable(): Partial<Record<StarfarersState['scenarioId'], SfScenarioHooks>> {
  HOOKS ??= {
    hogKahm: {
      missionShipCost: SF_COSTS.corvette,
      missionShipSpeed: 2,
      init: hogInit,
      scenarioDisc: hogDisc,
      encounterDeck: hogEncounterDeck,
      onObstacleCleared: hogPirateDefeated,
      mission: handleHogMission,
      outcome: hogOutcome,
      decide: hogDecide,
      vacuous: hogVacuous,
      derive: hogDerive,
      returnCargo: hogReturnCargo,
    },
    spaceAmoebas: {
      missionShipCost: SF_COSTS.droneShip,
      missionShipSpeed: 2,
      init: amoebaInit,
      encounterDeck: amoebaEncounterDeck,
      onRoll: amoebaOnRoll,
      canClearObstacle: amoebaCanClear,
      mission: handleAmoebaMission,
      outcome: amoebaOutcome,
      decide: amoebaDecide,
      vacuous: amoebaVacuous,
    },
    lostPeople: {
      missionShipCost: SF_COSTS.researchVessel,
      missionShipSpeed: 2,
      init: lpInit,
      scenarioDisc: lpDisc,
      encounterDeck: lpEncounterDeck,
      onRevealSpecial: lpRevealArtifact,
      onTradeStation: (state, pid) => lpOnTradeStation(state, pid),
      mission: handleLostPeopleMission,
      outcome: lpOutcome,
      decide: lpDecide,
      returnCargo: lpReturnCargo,
    },
  };
  return HOOKS;
}

export function scenarioHooks(id: StarfarersState['scenarioId']): SfScenarioHooks {
  return hooksTable()[id] ?? {};
}

export function sfScenarioHooks(sf: StarfarersState): SfScenarioHooks {
  return scenarioHooks(sf.scenarioId);
}

// ---------------------------------------------------------------------------
// Encounter results and decisions.
// ---------------------------------------------------------------------------

/** Apply a New Encounters card result for `pid` (decisions it needs are queued). */
export function applyNeOutcome(state: G, pid: PlayerId, outcome: SfNeOutcome): G {
  if (outcome.kind === 'jumpOrBuild') return jumpOrBuild(state, pid, outcome.ship);
  if (outcome.kind === 'ignoreBoosters') {
    const flight = state.starfarers.flight;
    if (!flight) return state;
    return patchStarfarers(state, (sf) => ({ ...sf, flight: { ...flight, ignoreBoosters: [...(flight.ignoreBoosters ?? []), pid] } }));
  }
  const res = sfScenarioHooks(state.starfarers).outcome?.(state, pid, outcome);
  return res ?? state;
}

/** Answer a New Encounters decision (the head was already popped). */
export function decideNe(state: G, head: SfPending, action: SfDecideAction, events: Events): G {
  const shared = decideShared(state, head, action, events);
  if (shared) return shared;
  const res = sfScenarioHooks(state.starfarers).decide?.(state, head, action, events);
  if (!res) throw new Error('Nothing to decide');
  return res;
}

/**
 * A queued decision that can't be answered any more (the state changed while
 * it waited): skipped — or, for a ship that had to be built, a ship token.
 * Returns the state with the head removed, or null if the head stands.
 */
export function neAutoResolve(state: G, head: SfPending): G | null {
  const sf = state.starfarers;
  const pop = (s: G): G => patchStarfarers(s, (cur) => ({ ...cur, pending: (cur.pending ?? []).slice(1) }));
  if (head.kind === 'neFreeShip') {
    if (canPlaceShip(sf, head.playerId, head.shipKind)) return null;
    return head.optional ? pop(state) : addShipToken(pop(state), head.playerId, head.shipKind);
  }
  if (head.kind === 'neJump') {
    const ships = sf.ships.filter((s) => s.owner === head.playerId && s.kind === head.shipKind);
    return ships.some((s) => jumpTargets(state, s).length > 0) ? null : pop(state);
  }
  return sfScenarioHooks(sf).vacuous?.(state, head) ? pop(state) : null;
}

// ---------------------------------------------------------------------------
// Mission actions (`sfMission`, Flight phase).
// ---------------------------------------------------------------------------

export function handleSfMission(
  state: GameState,
  action: SfMissionAction,
  clearObstacle: (s: StarfarersGame, pid: PlayerId, systemId: string, planetIndex: number) => StarfarersGame,
): GameState {
  if (!state.starfarers) throw new Error('Not a Starfarers game');
  const game = state as G;
  const sf = game.starfarers;
  const ship = sf.ships.find((sh) => sh.id === action.shipId && sh.owner === action.playerId);
  if (!ship) throw new Error('Ship not found');
  const hooks = sfScenarioHooks(sf);

  if (action.kind === 'clearObstacle') {
    const sys = sf.systems.find((s) => s.id === action.systemId);
    const pIdx = action.planetIndex ?? 2;
    const planet = sys?.planets[pIdx];
    if (!sys || !planet || !planet.obstacle) throw new Error('No special token on that planet');
    if (!sfNodeAdjacentToSystem(sf, ship.nodeId, sys)) throw new Error('Your ship must be next to that planet');
    if (hooks.canClearObstacle && !hooks.canClearObstacle(ship)) {
      throw new Error(`A ${shipLabel(sf, ship.kind)} may not capture pirate bases or terraform ice planets`);
    }
    return clearObstacle(game, action.playerId, sys.id, pIdx);
  }
  if (!hooks.mission) throw new Error('Mission actions are only in the New Encounters scenarios');
  return hooks.mission(game, action, ship);
}

export { sfNodesAdjacentToSystem };
