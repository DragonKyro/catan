import type {
  EdgeId,
  EpCargo,
  EpShip,
  GameState,
  PlaceInitialRoadAction,
  PlaceInitialSettlementAction,
  PlaceInitialShipAction,
  Player,
  PlayerId,
  Resource,
  ResourceBank,
  VertexId,
} from '../../types';
import { RESOURCES } from '../../types';
import type { ActionHandler } from '../types';
import { currentPlayerId, updatePlayer } from '../../helpers';
import { addResources, subtractResources } from '../../resources';
import { advanceSetupTurn, isSetupPhase } from '../../actions/setup';
import { canPlaceInitialRoad, canPlaceInitialSettlement } from '../../placement';
import { edgeKey } from '../../board/coords';
import { EP_START_SLOTS, type EpStartSlot } from './board';
import { exploreAroundEdge } from './explore';
import {
  epScenarioOf,
  harborsOf,
  isExplorersPirates,
  isShipEdge,
  patchEp,
  plainSettlementsOf,
  pushEpEvents,
  shipsOnEdge,
  type EpGame,
} from './state';

// Explorers & Pirates setup (Rulebook p. 7), "Variable Setup":
//   round 1 (clockwise):        a harbor settlement on a marked intersection;
//   round 2 (counter-clockwise): a settlement on the starting island
//                                (it pays 1 resource per adjacent hex);
//   round 3 (clockwise):        a road next to the settlement, then a ship
//                                with a settler next to the harbor settlement.
// Nothing gets a road in rounds 1 and 2. createGame sets setupRounds = 3.
//
// Land Ho! (Mission Guide p. 5) instead prints every color's pieces on the
// map: `placeEpStartingPieces` puts them down and the game opens at the
// first roll.

// Which printed color each seat plays: a seat whose color is printed sits
// there (so the board looks like the Mission Guide's), the others take the
// remaining colors in turn order. With 3 players one color stays empty.
export function seatEpStartSlots(
  slots: readonly EpStartSlot[],
  players: readonly Pick<Player, 'id' | 'color'>[],
  playerOrder: readonly PlayerId[],
): Record<PlayerId, EpStartSlot> {
  if (playerOrder.length > slots.length) {
    throw new Error(`This scenario's printed set-up has room for ${slots.length} players.`);
  }
  const bySeat: Record<PlayerId, EpStartSlot> = {};
  const claimed = new Set<EpStartSlot>();
  for (const id of playerOrder) {
    const color = players.find((p) => p.id === id)?.color;
    const match = slots.find((s) => s.color === color && !claimed.has(s));
    if (match) {
      bySeat[id] = match;
      claimed.add(match);
    }
  }
  const free = slots.filter((s) => !claimed.has(s));
  for (const id of playerOrder) {
    if (!bySeat[id]) bySeat[id] = free.shift()!;
  }
  return bySeat;
}

// Place a scenario's printed starting pieces (Land Ho!): per seat a
// settlement and a road next to it, a harbor settlement, and a ship with a
// settler next to it; each player takes 1 resource per hex around their
// settlement. Scenarios without printed pieces are returned unchanged.
export function placeEpStartingPieces(state: GameState): GameState {
  if (!isExplorersPirates(state)) return state;
  const slots = EP_START_SLOTS[epScenarioOf(state).id];
  if (!slots) return state;
  const board = state.board;
  const corner = (c: EpStartSlot['settlement']): VertexId => {
    const v = board.hexes[`${c.q},${c.r}`]?.corners[c.corner];
    if (!v || !board.vertices[v]) throw new Error(`Starting set-up: no corner ${c.q},${c.r}/${c.corner}`);
    return v;
  };
  const side = (s: EpStartSlot['road']): EdgeId => {
    const corners = board.hexes[`${s.q},${s.r}`]?.corners;
    const a = corners?.[s.direction];
    const b = corners?.[(s.direction + 1) % 6];
    const e = a && b ? edgeKey(a, b) : undefined;
    if (!e || !board.edges[e]) throw new Error(`Starting set-up: no side ${s.q},${s.r}/${s.direction}`);
    return e;
  };

  const bySeat = seatEpStartSlots(slots, state.players, state.playerOrder);
  const ep = state.explorersPirates;
  let bank = state.bank;
  let nextShipId = ep.nextShipId;
  const ships: EpShip[] = [...ep.ships];
  const harbors: Record<VertexId, EpCargo[]> = { ...ep.harbors };
  const players = state.players.map((p) => {
    const slot = bySeat[p.id];
    if (!slot) return p;
    const settlement = corner(slot.settlement);
    const harbor = corner(slot.harbor);
    const grants: Partial<Record<Resource, number>> = {};
    for (const h of board.vertices[settlement]!.hexes) {
      const t = board.hexes[h]!.terrain;
      if ((RESOURCES as readonly string[]).includes(t)) grants[t as Resource] = (grants[t as Resource] ?? 0) + 1;
    }
    bank = subtractResources(bank, grants);
    harbors[harbor] = [];
    ships.push({ id: `s${nextShipId}`, owner: p.id, edge: side(slot.ship), cargo: ['settler'] });
    nextShipId += 1;
    return {
      ...p,
      settlements: [...p.settlements, settlement, harbor],
      roads: [...p.roads, side(slot.road)],
      resources: addResources(p.resources, grants),
    };
  });
  return {
    ...state,
    players,
    bank,
    phase: 'rollOrPlayKnight',
    setupState: undefined,
    explorersPirates: { ...ep, harbors, ships, nextShipId },
  };
}

export function withEpSetupSettlement(
  inner: ActionHandler<PlaceInitialSettlementAction>,
): ActionHandler<PlaceInitialSettlementAction> {
  return (state, action) => {
    if (!isExplorersPirates(state)) return inner(state, action);
    if (state.phase !== 'setupRound1' && state.phase !== 'setupRound2') {
      throw new Error(`Cannot place a starting settlement in phase ${state.phase}`);
    }
    if (state.setupState?.step !== 'settlement') throw new Error('Not placing a settlement now');
    if (action.playerId !== currentPlayerId(state)) throw new Error(`Not ${action.playerId}'s turn`);
    if (!canPlaceInitialSettlement(state, action.vertex)) {
      throw new Error(
        state.phase === 'setupRound1'
          ? 'Your harbor settlement goes on a marked intersection, following the distance rule'
          : 'Your settlement goes on the starting island, following the distance rule',
      );
    }
    const vertex = state.board.vertices[action.vertex]!;
    let next: GameState = updatePlayer(state, action.playerId, (p) => ({
      ...p,
      settlements: [...p.settlements, action.vertex],
    }));
    if (state.phase === 'setupRound1') {
      next = patchEp(next as EpGame, (ep) => ({
        ...ep,
        harbors: { ...ep.harbors, [action.vertex]: [] },
      }));
    } else {
      const grants: Partial<ResourceBank> = {};
      for (const h of vertex.hexes) {
        const t = next.board.hexes[h]!.terrain;
        if ((RESOURCES as readonly string[]).includes(t)) {
          grants[t as Resource] = (grants[t as Resource] ?? 0) + 1;
        }
      }
      next = updatePlayer(next, action.playerId, (p) => ({
        ...p,
        resources: addResources(p.resources, grants),
      }));
      next = { ...next, bank: subtractResources(next.bank, grants) };
    }
    return startRound3Step(advanceSetupTurn(next));
  };
}

export function withEpSetupRoad(inner: ActionHandler<PlaceInitialRoadAction>): ActionHandler<PlaceInitialRoadAction> {
  return (state, action) => {
    if (!isExplorersPirates(state)) return inner(state, action);
    if (state.phase !== 'setupRound3' || state.setupState?.step !== 'road') {
      throw new Error('Not placing a starting road now');
    }
    if (action.playerId !== currentPlayerId(state)) throw new Error(`Not ${action.playerId}'s turn`);
    const settlement = state.setupState.lastPlacedSettlement;
    if (!settlement || !canPlaceInitialRoad(state, settlement, action.edge)) {
      throw new Error('Your road goes next to your starting settlement');
    }
    const next = updatePlayer(state, action.playerId, (p) => ({ ...p, roads: [...p.roads, action.edge] }));
    return { ...next, setupState: { step: 'ship', lastPlacedSettlement: settlement } };
  };
}

// Round 3, second half: a ship carrying a settler next to the harbor
// settlement.
export function handleEpSetupShip(state: GameState, action: PlaceInitialShipAction): GameState {
  if (!isExplorersPirates(state)) throw new Error('Not an Explorers & Pirates game');
  if (state.phase !== 'setupRound3' || state.setupState?.step !== 'ship') {
    throw new Error('Not placing a starting ship now');
  }
  if (action.playerId !== currentPlayerId(state)) throw new Error(`Not ${action.playerId}'s turn`);
  if (!epSetupShipEdges(state, action.playerId).includes(action.edge)) {
    throw new Error('Your ship goes on an empty sea edge next to your harbor settlement');
  }
  const ep = state.explorersPirates;
  let next = patchEp(state, (e) => ({
    ...e,
    nextShipId: e.nextShipId + 1,
    ships: [...e.ships, { id: `s${ep.nextShipId}`, owner: action.playerId, edge: action.edge, cargo: ['settler'] }],
  }));
  const [explored, events] = exploreAroundEdge(next, action.playerId, action.edge);
  next = pushEpEvents(explored, events);
  return startRound3Step(advanceSetupTurn(next));
}

export function epSetupShipEdges(state: GameState, playerId: string): string[] {
  if (!isExplorersPirates(state)) return [];
  const out: string[] = [];
  for (const h of harborsOf(state, playerId)) {
    for (const e of state.board.vertices[h]!.edges) {
      if (!out.includes(e) && isShipEdge(state, e) && shipsOnEdge(state, e).length === 0) out.push(e);
    }
  }
  return out;
}

// Round 3 starts each player at the road step, anchored on the settlement
// from round 2.
function startRound3Step(state: GameState): GameState {
  if (state.phase !== 'setupRound3' || !isSetupPhase(state.phase)) return state;
  const pid = currentPlayerId(state);
  const settlement = plainSettlementsOf(state, pid)[0] ?? null;
  return { ...state, setupState: { step: 'road', lastPlacedSettlement: settlement } };
}
