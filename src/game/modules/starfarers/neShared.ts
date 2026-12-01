// Rules shared by the three New Encounters scenarios (New Encounters pp. 2-3):
// mission ships, ship tokens, free ships and the encounter cards' space
// jumps. Scenario rules live in hogKahm.ts, amoebas.ts and lostPeople.ts;
// newEncounters.ts wires them into the base rules.

import type {
  GameState,
  PlayerId,
  SfBuildAction,
  SfDecideAction,
  SfPending,
  SfShip,
  SfShipKind,
  StarfarersState,
} from '../../types';
import { patchStarfarers, pushStarfarersEvents, type StarfarersGame } from './state';
import {
  sfCanEndAt,
  sfColoniesInSupply,
  sfEstablishBlocker,
  sfOccupied,
  sfSpaceportSites,
  sfStationsInSupply,
  sfTransportsInSupply,
} from './queries';
import { arriveAt } from './rules';

type G = StarfarersGame;
export type Events = Array<{ playerId: PlayerId; text: string }>;

/** The scenario's name for its mission ship. */
export const MISSION_SHIP_NAMES: Record<string, string> = {
  hogKahm: 'corvette',
  spaceAmoebas: 'drone ship',
  lostPeople: 'research vessel',
};

export function missionShipName(sf: StarfarersState): string {
  return MISSION_SHIP_NAMES[sf.scenarioId] ?? 'mission ship';
}

export function shipLabel(sf: StarfarersState, kind: SfShipKind): string {
  return kind === 'colony' ? 'colony ship' : kind === 'trade' ? 'trade ship' : missionShipName(sf);
}

export function nameOf(state: GameState, pid: PlayerId): string {
  return state.players.find((p) => p.id === pid)?.name ?? pid;
}

export function pushPendingNe(state: G, items: SfPending[]): G {
  if (items.length === 0) return state;
  return patchStarfarers(state, (sf) => ({ ...sf, pending: [...(sf.pending ?? []), ...items] }));
}

/** Insert decisions right after the head (so they're asked next). */
export function pushPendingNext(state: G, items: SfPending[]): G {
  if (items.length === 0) return state;
  return patchStarfarers(state, (sf) => ({ ...sf, pending: [...items, ...(sf.pending ?? [])] }));
}

export function newShipId(sf: StarfarersState, pid: PlayerId): string {
  let k = 1;
  while (sf.ships.some((s) => s.id === `${pid}-ship-${k}`)) k++;
  return `${pid}-ship-${k}`;
}

/** Free spaceport sites of a player (where a new ship can go). */
export function freeSpaceportSites(sf: StarfarersState, pid: PlayerId): string[] {
  return sfSpaceportSites(sf, pid).filter((n) => !sfOccupied(sf, n) && !(sf.blockedNodes ?? []).includes(n));
}

/**
 * Could `pid` put a ship of this kind on the board now (a transport ship in
 * the supply, a free spaceport site, a colony / trade station for it, and
 * at most 1 mission ship)?
 */
export function canPlaceShip(sf: StarfarersState, pid: PlayerId, kind: SfShipKind): boolean {
  if (sfTransportsInSupply(sf, pid) <= 0) return false;
  if (freeSpaceportSites(sf, pid).length === 0) return false;
  if (kind === 'colony' && sfColoniesInSupply(sf, pid) <= 0) return false;
  if (kind === 'trade' && sfStationsInSupply(sf, pid) <= 0) return false;
  if (kind === 'mission' && sf.ships.some((s) => s.owner === pid && s.kind === 'mission')) return false;
  return true;
}

export function placeShip(state: G, pid: PlayerId, kind: SfShipKind, nodeId: string): G {
  const sf = state.starfarers;
  if (!canPlaceShip(sf, pid, kind)) throw new Error(`You can't build a ${shipLabel(sf, kind)} now`);
  if (!freeSpaceportSites(sf, pid).includes(nodeId)) throw new Error('A ship is built on an unoccupied spaceport site of yours');
  return patchStarfarers(state, (cur) => ({
    ...cur,
    ships: [...cur.ships, { id: newShipId(cur, pid), owner: pid, kind, nodeId, mpLeft: 0, cargo: 0 }],
  }));
}

export function addShipToken(state: G, pid: PlayerId, kind: SfShipKind): G {
  const next = patchStarfarers(state, (sf) => ({
    ...sf,
    shipTokens: { ...(sf.shipTokens ?? {}), [pid]: [...(sf.shipTokens?.[pid] ?? []), kind] },
  }));
  return pushStarfarersEvents(next, [{ playerId: pid, text: `took a ${shipLabel(state.starfarers, kind)} token` }]);
}

/**
 * A free ship (Galactic Council help, an encounter card): asked as a
 * decision (where it goes) when it can be placed; otherwise the player
 * takes a ship token of that kind (New Encounters p. 2). `optional` ships
 * may be declined.
 */
export function grantFreeShip(state: G, pid: PlayerId, kind: SfShipKind, optional: boolean): G {
  if (canPlaceShip(state.starfarers, pid, kind)) {
    return pushPendingNe(state, [{ kind: 'neFreeShip', playerId: pid, shipKind: kind, optional }]);
  }
  return addShipToken(state, pid, kind);
}

/** Ship tokens of `pid` that could be exchanged right now. */
export function exchangeableTokens(sf: StarfarersState, pid: PlayerId): SfShipKind[] {
  return [...new Set(sf.shipTokens?.[pid] ?? [])].filter((k) => canPlaceShip(sf, pid, k));
}

/**
 * Exchange a ship token for its ship (`sfBuild` with `fromToken`): free, on a
 * free spaceport site of yours, during your trade & build phase.
 * ASSUMPTION: the book says only "as soon as possible"; tokens are exchanged
 * in their owner's trade & build phase (the phase ships are built in), and
 * that phase can't end while one could be.
 */
export function buildFromToken(state: G, action: SfBuildAction): G {
  const pid = action.playerId;
  const kind: SfShipKind | null =
    action.item === 'colonyShip' ? 'colony' : action.item === 'tradeShip' ? 'trade' : action.item === 'missionShip' ? 'mission' : null;
  if (!kind) throw new Error('A ship token is exchanged for a ship');
  const tokens = state.starfarers.shipTokens?.[pid] ?? [];
  const i = tokens.indexOf(kind);
  if (i < 0) throw new Error(`You have no ${shipLabel(state.starfarers, kind)} token`);
  const nodeId = action.nodeId ?? freeSpaceportSites(state.starfarers, pid)[0];
  if (!nodeId) throw new Error('No free spaceport site for the ship');
  let next = placeShip(state, pid, kind, nodeId);
  next = patchStarfarers(next, (sf) => ({
    ...sf,
    shipTokens: { ...(sf.shipTokens ?? {}), [pid]: tokens.filter((_, j) => j !== i) },
  }));
  return pushStarfarersEvents(next, [{ playerId: pid, text: `exchanged a ship token for a ${shipLabel(state.starfarers, kind)}` }]);
}

/** Why `pid` may not end the trade & build phase yet (a ship token must be exchanged). */
export function tokenBlocker(state: G, pid: PlayerId): string | null {
  const ex = exchangeableTokens(state.starfarers, pid);
  return ex.length > 0 ? `Exchange your ${shipLabel(state.starfarers, ex[0]!)} token for a ship first` : null;
}

/**
 * New Encounters p. 2: "You may remove a mission ship from the game board
 * and use it to build another ship." The mission ship leaves the board
 * before the new ship is built.
 * ASSUMPTION: what it carried (escape pods / an artifact) goes back to the supply.
 */
export function takeOffMissionShip(state: G, pid: PlayerId, returnCargo: (s: G, ship: SfShip) => G): G {
  const ship = state.starfarers.ships.find((s) => s.owner === pid && s.kind === 'mission');
  if (!ship) throw new Error('You have no mission ship on the board');
  let next = patchStarfarers(state, (sf) => ({ ...sf, ships: sf.ships.filter((s) => s.id !== ship.id) }));
  if (ship.cargo > 0) next = returnCargo(next, ship);
  return pushStarfarersEvents(next, [{ playerId: pid, text: `took their ${missionShipName(state.starfarers)} off the board to build another ship` }]);
}

// ---------------------------------------------------------------------------
// Encounter results: "Make a Space Jump with your … ship. If you do not have
// one, build 1 … ship for free" (p. 3).
// ---------------------------------------------------------------------------

export function jumpOrBuild(state: G, pid: PlayerId, kind: SfShipKind): G {
  const has = state.starfarers.ships.some((s) => s.owner === pid && s.kind === kind);
  if (has) return pushPendingNe(state, [{ kind: 'neJump', playerId: pid, shipKind: kind }]);
  return grantFreeShip(state, pid, kind, true);
}

/**
 * Where a ship may land with an encounter card's space jump.
 * ASSUMPTION: the book doesn't limit the jump; like the Travelers' Space
 * Jump (rules.ts) it may go to any intersection the ship may end its flight
 * on (a trade ship also to a docking point where it can build a trade
 * station); it is the ship's flight this turn.
 */
export function jumpTargets(state: G, ship: SfShip): string[] {
  const sf = state.starfarers;
  const out: string[] = [];
  for (const id of Object.keys(sf.spaceNodes)) {
    if (id === ship.nodeId || (sf.blockedNodes ?? []).includes(id)) continue;
    // (Its start stays where it is, so "not moving at all" doesn't make every spot legal.)
    const probe: SfShip = { ...ship, nodeId: id, startNodeId: ship.nodeId, parkedAt: undefined };
    const ok = sfCanEndAt(sf, probe, id);
    const docks =
      !ok &&
      ship.kind === 'trade' &&
      sf.spaceNodes[id]!.kind === 'dock' &&
      sfEstablishBlocker({ ...state, starfarers: { ...sf, ships: sf.ships.map((s) => (s.id === ship.id ? probe : s)) } }, probe) === null;
    if (ok || docks) out.push(id);
  }
  return out.sort();
}

/** Answer the shared decisions (`neFreeShip`, `neJump`). Returns null for any other kind. */
export function decideShared(state: G, head: SfPending, action: SfDecideAction, events: Events): G | null {
  const pid = action.playerId;
  if (head.kind === 'neFreeShip') {
    if (action.accept === false) {
      if (!head.optional) throw new Error('This ship must be built');
      events.push({ playerId: pid, text: `didn't build the free ${shipLabel(state.starfarers, head.shipKind)}` });
      return state;
    }
    const nodeId = action.nodeId ?? freeSpaceportSites(state.starfarers, pid)[0];
    if (!nodeId) throw new Error('Choose one of your free spaceport sites');
    const next = placeShip(state, pid, head.shipKind, nodeId);
    events.push({ playerId: pid, text: `built a ${shipLabel(state.starfarers, head.shipKind)} for free` });
    return next;
  }
  if (head.kind === 'neJump') {
    if (action.accept === false) {
      events.push({ playerId: pid, text: 'made no space jump' });
      return state;
    }
    const ship = state.starfarers.ships.find(
      (s) => s.owner === pid && s.kind === head.shipKind && (action.shipId === undefined || s.id === action.shipId),
    );
    if (!ship) throw new Error(`Choose one of your ${shipLabel(state.starfarers, head.shipKind)}s`);
    const to = action.nodeId;
    if (!to || !jumpTargets(state, ship).includes(to)) throw new Error('Your ship may not jump there');
    let next = patchStarfarers(state, (sf) => ({
      ...sf,
      ships: sf.ships.map((s) => (s.id === ship.id ? { ...s, nodeId: to, neJumped: true, parkedAt: undefined } : s)),
    }));
    events.push({ playerId: pid, text: `made a space jump with their ${shipLabel(state.starfarers, ship.kind)}` });
    next = arriveAt(next, pid, to, { ...ship, nodeId: to });
    return next;
  }
  return null;
}
