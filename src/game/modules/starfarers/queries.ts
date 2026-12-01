// Read-only Catan: Starfarers helpers shared by the engine, the AI and the UI.
// None of them reads hidden information (face-down discs, the reserve pile,
// the encounter deck, the reserve discs or the RNG).

import type {
  GameState,
  PlayerId,
  Resource,
  SfAlienId,
  SfColonySite,
  SfMothership,
  SfOutpost,
  SfPlanetarySystem,
  SfShip,
  SfSpaceNode,
  SfUpgradeKind,
  StarfarersState,
} from '../../types';
import { SF_FRIENDSHIP_CARDS, type SfFriendshipEffect } from './catalogue';
import {
  SF_MAX_BOOSTERS,
  SF_MAX_CANNONS,
  SF_MAX_COLONIES,
  SF_MAX_FREIGHT_PODS,
  SF_MAX_SHIPS,
  SF_MAX_SPACEPORTS,
  SF_MAX_STATIONS,
  SF_OUTPOST_DOCKS,
} from './constants';

export const SF_UPGRADE_MAX: Record<SfUpgradeKind, number> = {
  booster: SF_MAX_BOOSTERS,
  cannon: SF_MAX_CANNONS,
  freightPod: SF_MAX_FREIGHT_PODS,
};

export const SF_UPGRADE_FIELD: Record<SfUpgradeKind, 'boosters' | 'cannons' | 'freightPods'> = {
  booster: 'boosters',
  cannon: 'cannons',
  freightPod: 'freightPods',
};

export function sfNode(sf: StarfarersState, id: string): SfSpaceNode | undefined {
  return sf.spaceNodes[id];
}

/** The colony site at an intersection, with its system. */
export function sfSiteAt(
  sf: StarfarersState,
  nodeId: string,
): { system: SfPlanetarySystem; site: SfColonySite } | null {
  for (const system of sf.systems) {
    for (const site of system.sites) if (site.nodeId === nodeId) return { system, site };
  }
  return null;
}

/** Planets with a corner at this intersection. */
export function sfPlanetsAt(
  sf: StarfarersState,
  nodeId: string,
): Array<{ system: SfPlanetarySystem; index: number }> {
  const hexes = sf.spaceNodes[nodeId]?.hexIds;
  if (!hexes) return [];
  const out: Array<{ system: SfPlanetarySystem; index: number }> = [];
  for (const system of sf.systems) {
    system.planets.forEach((p, index) => {
      if (p.hexId && hexes.includes(p.hexId)) out.push({ system, index });
    });
  }
  return out;
}

/** Is a ship at `nodeId` next to (one of the planets of) this system? */
export function sfNodeAdjacentToSystem(sf: StarfarersState, nodeId: string, system: SfPlanetarySystem): boolean {
  const hexes = sf.spaceNodes[nodeId]?.hexIds;
  if (!hexes || !system.hexIds) return nodeId === system.nodeId;
  return system.hexIds.some((h) => hexes.includes(h));
}

export function sfNodesAdjacentToSystem(sf: StarfarersState, system: SfPlanetarySystem): string[] {
  if (!system.hexIds) return [system.nodeId];
  return Object.values(sf.spaceNodes)
    .filter((n) => n.hexIds?.some((h) => system.hexIds!.includes(h)))
    .map((n) => n.id);
}

export function sfOutpostAtDock(sf: StarfarersState, nodeId: string): SfOutpost | undefined {
  return sf.outposts.find((o) => o.nodeId === nodeId);
}

/** Intersections next to the player's spaceports (Rulebook p. 5). */
export function sfSpaceportSites(sf: StarfarersState, playerId: PlayerId): string[] {
  const out = new Set<string>();
  for (const system of sf.systems) {
    for (const site of system.sites) {
      if (site.owner !== playerId || !site.isSpaceport || !site.nodeId) continue;
      for (const n of sf.spaceNodes[site.nodeId]?.neighbors ?? []) out.add(n);
    }
  }
  return [...out].sort();
}

/** Is `nodeId` a spaceport site of a player other than `playerId`? */
export function sfIsOthersSpaceportSite(sf: StarfarersState, nodeId: string, playerId: PlayerId): boolean {
  const node = sf.spaceNodes[nodeId];
  if (!node) return false;
  return node.neighbors.some((n) => {
    const at = sfSiteAt(sf, n);
    return !!at && at.site.isSpaceport && at.site.owner !== null && at.site.owner !== playerId;
  });
}

/** A playing piece (ship, colony, spaceport, blocking colony, New Encounters' amoeba) on this intersection. */
export function sfOccupied(sf: StarfarersState, nodeId: string, exceptShipId?: string): boolean {
  if (sf.ships.some((s) => s.nodeId === nodeId && s.id !== exceptShipId)) return true;
  if ((sf.blockedNodes ?? []).includes(nodeId)) return true;
  const at = sfSiteAt(sf, nodeId);
  return !!at && (at.site.owner !== null || !!at.site.blockedByNeutral);
}

// ---------------------------------------------------------------------------
// Pieces and upgrades.
// ---------------------------------------------------------------------------

export interface SfPieceCounts {
  colonies: number; // colonies on the board (spaceports excluded)
  spaceports: number;
  colonyShips: number;
  tradeShips: number;
  missionShips: number;
  stations: number;
}

export function sfPieceCounts(sf: StarfarersState, playerId: PlayerId): SfPieceCounts {
  let colonies = 0;
  let spaceports = 0;
  for (const s of sf.systems) {
    for (const site of s.sites) {
      if (site.owner !== playerId) continue;
      if (site.isSpaceport) spaceports++;
      else colonies++;
    }
  }
  let stations = 0;
  for (const o of sf.outposts) for (const p of o.stations) if (p === playerId) stations++;
  const mine = sf.ships.filter((s) => s.owner === playerId);
  return {
    colonies,
    spaceports,
    colonyShips: mine.filter((s) => s.kind === 'colony').length,
    tradeShips: mine.filter((s) => s.kind === 'trade').length,
    missionShips: mine.filter((s) => s.kind === 'mission').length,
    stations,
  };
}

/** Colonies left in the player's supply (a spaceport stands on a colony; a colony ship carries one). */
export function sfColoniesInSupply(sf: StarfarersState, playerId: PlayerId): number {
  const c = sfPieceCounts(sf, playerId);
  return SF_MAX_COLONIES - c.colonies - c.spaceports - c.colonyShips;
}

export function sfStationsInSupply(sf: StarfarersState, playerId: PlayerId): number {
  const c = sfPieceCounts(sf, playerId);
  return SF_MAX_STATIONS - c.stations - c.tradeShips;
}

export function sfTransportsInSupply(sf: StarfarersState, playerId: PlayerId): number {
  return SF_MAX_SHIPS - sf.ships.filter((s) => s.owner === playerId).length;
}

export function sfShipyardsInSupply(sf: StarfarersState, playerId: PlayerId): number {
  return SF_MAX_SPACEPORTS - sfPieceCounts(sf, playerId).spaceports;
}

// ---------------------------------------------------------------------------
// Friendship cards.
// ---------------------------------------------------------------------------

export function sfEffects(ms: SfMothership | undefined): SfFriendshipEffect[] {
  if (!ms) return [];
  const out: SfFriendshipEffect[] = [];
  for (const id of ms.friendshipCards) {
    const c = SF_FRIENDSHIP_CARDS[id];
    if (c) out.push(c.effect);
  }
  return out;
}

export function sfHasEffect(ms: SfMothership | undefined, kind: SfFriendshipEffect['kind']): boolean {
  return sfEffects(ms).some((e) => e.kind === kind);
}

export function sfEffectCount(ms: SfMothership | undefined, kind: SfFriendshipEffect['kind']): number {
  return sfEffects(ms).filter((e) => e.kind === kind).length;
}

function cardUpgrades(ms: SfMothership | undefined, field: 'boosters' | 'cannons' | 'freightPods'): number {
  let n = 0;
  for (const e of sfEffects(ms)) if (e.kind === 'upgrades') n += e[field] ?? 0;
  return n;
}

/** Boosters for speed: the mothership's plus the Scientists cards' (Rulebook p. 6). */
export function sfBoosters(sf: StarfarersState, playerId: PlayerId): number {
  const ms = sf.motherships[playerId];
  return (ms?.boosters ?? 0) + cardUpgrades(ms, 'boosters');
}

/** Cannons for combat and pirate bases: the mothership's plus the Scientists cards' (Rulebook p. 7). */
export function sfCannons(sf: StarfarersState, playerId: PlayerId): number {
  const ms = sf.motherships[playerId];
  return (ms?.cannons ?? 0) + cardUpgrades(ms, 'cannons');
}

/** Freight pods for trade stations and ice planets (mothership + cards). */
export function sfFreightPods(sf: StarfarersState, playerId: PlayerId): number {
  const ms = sf.motherships[playerId];
  return (ms?.freightPods ?? 0) + cardUpgrades(ms, 'freightPods');
}

/** Distinct civilizations the player holds friendship cards of (5-6 artifacts). */
export function sfCivilizations(ms: SfMothership | undefined): number {
  const set = new Set<SfAlienId>();
  for (const id of ms?.friendshipCards ?? []) {
    const c = SF_FRIENDSHIP_CARDS[id];
    if (c) set.add(c.alien);
  }
  return set.size;
}

/** The player's supply rate for a resource: 3:1, goods 2:1, Merchants cards 2:1 (Rulebook p. 5). */
export function sfSupplyRate(sf: StarfarersState, playerId: PlayerId, give: Resource): number {
  if (give === 'sheep') return 2;
  for (const e of sfEffects(sf.motherships[playerId])) {
    if (e.kind === 'supply2' && (e.resource === give || e.resource === 'any')) return 2;
  }
  return 3;
}

// ---------------------------------------------------------------------------
// Ships and flight.
// ---------------------------------------------------------------------------

/**
 * May this ship end its movement on `nodeId` (Rulebook pp. 6, 8: one piece
 * per intersection; never on another player's spaceport site; a trade ship
 * never on a colony site; a colony ship never on a docking point; a trade
 * ship on a docking point only to build a trade station there and then)?
 * Its own starting intersection is always allowed (not moving at all).
 */
export function sfCanEndAt(sf: StarfarersState, ship: SfShip, nodeId: string): boolean {
  const node = sf.spaceNodes[nodeId];
  if (!node) return false;
  if (sfOccupied(sf, nodeId, ship.id)) return false;
  // New Encounters: no ship on an amoeba's intersection.
  if ((sf.blockedNodes ?? []).includes(nodeId)) return false;
  if (nodeId === (ship.startNodeId ?? ship.nodeId) && !ship.parkedAt) return true;
  if (sfIsOthersSpaceportSite(sf, nodeId, ship.owner)) return false;
  if (node.kind === 'dock') return false;
  if (node.kind === 'colonySite' && ship.kind !== 'colony') return false;
  if (ship.parkedAt === nodeId) return false;
  return true;
}

/**
 * Breadth-first distances (in steps) from a node, never onto or over an
 * intersection ships may not enter (New Encounters: the amoebas).
 */
export function sfDistances(sf: StarfarersState, from: string, maxDepth = Infinity): Map<string, number> {
  const dist = new Map<string, number>([[from, 0]]);
  const blocked = sf.blockedNodes ?? [];
  let frontier = [from];
  let d = 0;
  while (frontier.length && d < maxDepth) {
    d++;
    const next: string[] = [];
    for (const id of frontier) {
      for (const n of sf.spaceNodes[id]?.neighbors ?? []) {
        if (dist.has(n) || blocked.includes(n)) continue;
        dist.set(n, d);
        next.push(n);
      }
    }
    frontier = next;
  }
  return dist;
}

/** Can the ship, standing on `nodeId` with `mp` steps left, still reach a legal end? */
export function sfCanFinishFrom(sf: StarfarersState, ship: SfShip, nodeId: string, mp: number): boolean {
  const probe = { ...ship, nodeId };
  for (const [n] of sfDistances(sf, nodeId, mp)) if (sfCanEndAt(sf, probe, n)) return true;
  return false;
}

/** Would establishing with this ship where it stands be allowed (ignoring phase / turn)? */
export function sfEstablishBlocker(state: GameState, ship: SfShip): string | null {
  const sf = state.starfarers!;
  if (ship.kind === 'colony') {
    const at = sfSiteAt(sf, ship.nodeId);
    if (!at) return 'A colony ship founds a colony on a colony site (between two planets)';
    if (at.site.owner || at.site.blockedByNeutral) return 'That colony site is taken';
    if (sf.ships.some((s) => s.id !== ship.id && s.nodeId === ship.nodeId)) return 'Another ship is on that colony site';
    const [a, b] = at.site.planetIndices;
    if (at.system.planets[a]!.obstacle || at.system.planets[b]!.obstacle) {
      return 'A planet next to this site has a pirate base, an ice planet or an artifact';
    }
    if (state.players.length === 3 && !at.system.isHome) {
      const taken = at.system.sites.filter((s) => s.owner !== null || s.blockedByNeutral).length;
      if (taken >= 2) return 'In a 3-player game only 2 colonies can be established in each planetary system';
    }
    return null;
  }
  if (ship.kind === 'trade') {
    const out = sf.outposts.find((o) => o.nodeId === ship.nodeId);
    if (!out) return "A trade ship builds a trade station on an outpost's docking point";
    if (out.stations.length >= SF_OUTPOST_DOCKS) return 'All 5 docks of this outpost are taken';
    // New Encounters p. 24: one trade station each at the Lost People's outpost
    // (the freight pod rule applies as at every outpost).
    if (out.id === 'lostPeople' && out.stations.includes(ship.owner)) return 'Only 1 trade station each at the Lost People';
    const pods = sfFreightPods(sf, ship.owner);
    if (pods <= out.stations.length) {
      return `You need more than ${out.stations.length} freight pod${out.stations.length === 1 ? '' : 's'} to dock here`;
    }
    return null;
  }
  return 'Mission ships found nothing';
}

/** The pilots taking part in this turn: Pilot 1, and Pilot 2 at 5-6 players. */
export function sfTurnPilots(state: GameState): PlayerId[] {
  const sf = state.starfarers;
  if (!sf) return [];
  const out = [state.playerOrder[sf.pilot1Index]!];
  if (sf.pilot2Index !== null) out.push(state.playerOrder[sf.pilot2Index]!);
  return out;
}

/** The player to the right of `playerId` (the encounter adversary, Rulebook p. 8). */
export function sfRightOf(state: GameState, playerId: PlayerId): PlayerId {
  const i = state.playerOrder.indexOf(playerId);
  const n = state.playerOrder.length;
  return state.playerOrder[(i - 1 + n) % n]!;
}

export function sfLeftOf(state: GameState, playerId: PlayerId): PlayerId {
  const i = state.playerOrder.indexOf(playerId);
  return state.playerOrder[(i + 1) % state.playerOrder.length]!;
}
