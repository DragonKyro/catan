import type { Action, ActionType, GameState, PlayerId } from '../../types';
import { COSTS } from '../../types';
import { canAfford } from '../../resources';
import { canConnectRoad, canPlaceSettlement } from '../../placement';
import { EP_COSTS } from './constants';
import {
  buildableShipEdges,
  epScenarioOf,
  epSupply,
  harborUpgradeSpots,
  harborsOf,
  patchEp,
  pieceSpots,
  type EpGame,
} from './state';

// The Special Building Phase (Explorers & Pirates 5-6 rules, "Game play"):
// after a player finishes their turn (Movement phase included), each
// opponent in turn order, starting on their left, may build anything they
// can pay for. No trades with players or the supply, no ship moves, nothing
// bought with gold. Then the player on the left starts their normal turn.
//
// The builder acts as the seat at `currentPlayerIndex` in phase 'main', so
// the Action-phase build handlers, board highlights and AI driver work as
// they are; `turnHolderIndex` keeps the turn's player. `specialBuild.queue`
// holds the players still to come. A player who can't build anything now
// (nothing affordable with a legal spot) is skipped rather than asked.
// Nobody wins during the phase: the win is checked on your own turn (the
// module's `hasWon` hook), so a builder who reaches the target wins when
// their turn begins.

const SPECIAL_BUILD_ACTIONS: ReadonlySet<ActionType> = new Set<ActionType>([
  'buildRoad',
  'buildSettlement',
  'epBuildHarbor',
  'epBuildShip',
  'epBuildSettler',
  'epBuildCrew',
  'endTurn',
]);

export function inSpecialBuild(state: GameState): boolean {
  return !!state.explorersPirates?.specialBuild;
}

// `validators.action`: only builds (and Done) during the phase.
export function specialBuildRefusal(state: GameState, action: Action): string | null {
  if (!inSpecialBuild(state) || SPECIAL_BUILD_ACTIONS.has(action.type)) return null;
  return 'Special Building Phase: you may only build (no trades, gold or ship moves)';
}

// Could `pid` build anything right now: a piece they can pay for with a
// legal spot (a ship with none left in the supply may bring one home).
export function epCanBuildAnything(state: GameState, pid: PlayerId): boolean {
  const p = state.players.find((x) => x.id === pid);
  if (!p) return false;
  const res = p.resources;
  const supply = epSupply(state, pid);
  if (
    canAfford(res, COSTS.road) &&
    supply.roads > 0 &&
    state.board.edgeIds.some((e) => canConnectRoad(state, pid, e))
  ) {
    return true;
  }
  if (
    canAfford(res, COSTS.settlement) &&
    supply.settlements > 0 &&
    state.board.vertexIds.some((v) => canPlaceSettlement(state, pid, v))
  ) {
    return true;
  }
  if (canAfford(res, EP_COSTS.harbor) && harborUpgradeSpots(state, pid).length > 0) return true;
  if (
    canAfford(res, EP_COSTS.ship) &&
    (supply.ships > 0 ? buildableShipEdges(state, pid).length > 0 : harborsOf(state, pid).length > 0)
  ) {
    return true;
  }
  if (canAfford(res, EP_COSTS.settler) && supply.settlers > 0 && pieceSpots(state, pid, 'settler', false).length > 0) {
    return true;
  }
  return (
    epScenarioOf(state).hasCrews &&
    canAfford(res, EP_COSTS.crew) &&
    supply.crews > 0 &&
    pieceSpots(state, pid, 'crew', false).length > 0
  );
}

// Hand the phase to the first player in `queue` who can build, or null when
// nobody can.
function nextBuilder(state: EpGame, queue: readonly PlayerId[]): EpGame | null {
  const rest = [...queue];
  while (rest.length > 0) {
    const pid = rest.shift()!;
    if (!epCanBuildAnything(state, pid)) continue;
    return patchEp(
      { ...state, phase: 'main', currentPlayerIndex: state.playerOrder.indexOf(pid), pendingTrade: undefined },
      (ep) => ({ ...ep, specialBuild: { queue: rest } }),
    );
  }
  return null;
}

// Start the phase after the turn's player is done (null = nobody can build).
export function openSpecialBuild(state: EpGame): EpGame | null {
  const n = state.playerOrder.length;
  const holder = state.turnHolderIndex ?? state.currentPlayerIndex;
  const queue: PlayerId[] = [];
  for (let i = 1; i < n; i++) queue.push(state.playerOrder[(holder + i) % n]!);
  return nextBuilder(state, queue);
}

// The builder's Done: the next player who can build, or null when the
// phase is over.
export function advanceSpecialBuild(state: EpGame): EpGame | null {
  return nextBuilder(state, state.explorersPirates.specialBuild?.queue ?? []);
}

// End the phase: the turn's player is the current seat again (their
// endTurn then passes the turn on).
export function closeSpecialBuild(state: EpGame): EpGame {
  const holder = state.turnHolderIndex ?? state.currentPlayerIndex;
  return patchEp({ ...state, currentPlayerIndex: holder }, (ep) => {
    const { specialBuild: _done, ...rest } = ep;
    return rest;
  });
}
