// New Encounters Scenario 3: The Lost People (New Encounters pp. 20-24).
//
// The 5 special discs (pirate bases and ice planets) are artifact discs:
// exploring one puts a reserve number disc face up on the planet (colonies
// may be founded there at once) and 1 artifact per player on it. A
// research vessel (the mission ship, 1 ore + 1 fuel + 1 carbon) carries 1
// artifact at a time: it picks one up flying onto / over an intersection
// next to the planet and delivers it over the Scientists' docking point into
// its owner's storage locker. Each time you store an artifact or receive a
// friendship card your research marker moves to (friendship cards ×
// artifacts stored), taking the rewards it reaches. The first to reach space
// 12 finds the Lost People: their outpost replaces the empty sector furthest
// from the Catanian Colonies (one trade station each, its friendship card
// worth 1 VP). Space 16 pays 4 fame medal pieces to the first, 2 to later
// players, who then collect no more artifacts. Friendship markers are worth
// 1 VP in this scenario (state.ts).

import type {
  PlayerId,
  SfDecideAction,
  SfDisc,
  SfDiscIcon,
  SfLostPeopleState,
  SfMissionAction,
  SfOutpost,
  SfPending,
  SfPlanetarySystem,
  SfShip,
  StarfarersState,
} from '../../types';
import { calculateVictoryPoints } from '../../scoring/points';
import { LP_ARTIFACTS, SF_RESEARCH_TRACK, SF_RESEARCH_TRACK_END, neEncounterDeckList } from './neCards';
import { farthestEmptySector, outpostOnSector } from './neBoards';
import { addFame, canAddUpgrade, changeUpgrade } from './rules';
import { patchStarfarers, pushStarfarersEvents, type StarfarersGame } from './state';
import { sfPlanetsAt } from './queries';
import { SF_ALIEN_NAMES } from './constants';
import { grantFreeShip, pushPendingNe, type Events } from './neShared';
import type { SfNeOutcome } from './catalogue';

type G = StarfarersGame;

function lp(sf: StarfarersState): SfLostPeopleState {
  if (!sf.lostPeople) throw new Error('Not in The Lost People scenario');
  return sf.lostPeople;
}

function patchLp(state: G, fn: (x: SfLostPeopleState) => SfLostPeopleState): G {
  return patchStarfarers(state, (sf) => ({ ...sf, lostPeople: fn(sf.lostPeople!) }));
}

export function lpInit(sf: StarfarersState, _playerIds: PlayerId[], rng: number): [StarfarersState, number] {
  void _playerIds;
  return [{ ...sf, lostPeople: { outpostDiscovered: false, firstTo16Claimed: false, artifactSupply: LP_ARTIFACTS, finished: [] } }, rng];
}

/** p. 22: "Replace the ice planet and pirate base number discs with artifact number discs." */
export function lpDisc(disc: SfDisc, _icon: SfDiscIcon): SfDisc {
  void _icon;
  return disc.kind === 'number' ? disc : { kind: 'artifact', req: 0 };
}

export function lpEncounterDeck(): string[] {
  return neEncounterDeckList('lostPeople');
}

/**
 * Discovering an artifact disc (p. 23): a random reserve disc goes face up
 * on the planet (colonies may be founded at once), then 1 artifact per player.
 */
export function lpRevealArtifact(state: G, systemId: string, planetIndex: number): G | null {
  const sf = state.starfarers;
  const planet = sf.systems.find((s) => s.id === systemId)?.planets[planetIndex];
  if (!planet || planet.obstacle?.kind !== 'artifact') return null;
  const [disc, ...reserve] = sf.reserveNumbers;
  const count = Math.min(lp(sf).artifactSupply, state.players.length);
  const next = patchStarfarers(state, (cur) => ({
    ...cur,
    reserveNumbers: reserve,
    lostPeople: { ...cur.lostPeople!, artifactSupply: cur.lostPeople!.artifactSupply - count },
    systems: cur.systems.map((s) =>
      s.id === systemId
        ? {
            ...s,
            planets: s.planets.map((p, i) =>
              i === planetIndex ? { ...p, obstacle: null, number: disc ?? null, number2: null, tokens: p.tokens + count } : p,
            ) as SfPlanetarySystem['planets'],
          }
        : s,
    ),
  }));
  return pushStarfarersEvents(next, [
    { playerId: state.playerOrder[state.currentPlayerIndex]!, text: `found ${count} artifact${count === 1 ? '' : 's'}; the planet now produces on ${disc ?? '—'}` },
  ]);
}

export function lpScientistsDock(sf: StarfarersState): string | undefined {
  return sf.outposts.find((o) => o.id === 'scientists')?.nodeId;
}

/** Planets with artifacts next to `nodeId`. */
export function lpArtifactPlanets(sf: StarfarersState, nodeId: string): Array<{ systemId: string; planetIndex: number }> {
  return sfPlanetsAt(sf, nodeId)
    .filter(({ system, index }) => system.planets[index]!.tokens > 0)
    .map(({ system, index }) => ({ systemId: system.id, planetIndex: index }));
}

/** Why this research vessel can't pick up an artifact now (null = it can). */
export function lpPickupBlocker(sf: StarfarersState, ship: SfShip): string | null {
  if (ship.kind !== 'mission') return 'Only a research vessel can recover artifacts';
  if (lp(sf).finished.includes(ship.owner)) return 'You reached space 16: you may no longer collect artifacts';
  if (ship.cargo >= 1) return 'A research vessel may only transport 1 artifact at a time';
  if (!ship.moved) return 'Move your research vessel onto or over an intersection next to the artifacts';
  if (lpArtifactPlanets(sf, ship.nodeId).length === 0) return 'No artifacts next to your research vessel';
  return null;
}

function pickup(state: G, action: SfMissionAction, ship: SfShip): G {
  const blocker = lpPickupBlocker(state.starfarers, ship);
  if (blocker) throw new Error(blocker);
  const src = lpArtifactPlanets(state.starfarers, ship.nodeId).find(
    (p) => (!action.systemId || p.systemId === action.systemId) && (action.planetIndex === undefined || p.planetIndex === action.planetIndex),
  );
  if (!src) throw new Error('No artifacts on that planet next to your research vessel');
  const next = patchStarfarers(state, (sf) => ({
    ...sf,
    ships: sf.ships.map((s) => (s.id === ship.id ? { ...s, cargo: 1 } : s)),
    systems: sf.systems.map((s) =>
      s.id === src.systemId
        ? { ...s, planets: s.planets.map((p, i) => (i === src.planetIndex ? { ...p, tokens: p.tokens - 1 } : p)) as SfPlanetarySystem['planets'] }
        : s,
    ),
  }));
  return pushStarfarersEvents(next, [{ playerId: ship.owner, text: 'recovered an artifact' }]);
}

function deliver(state: G, ship: SfShip): G {
  const sf = state.starfarers;
  if (ship.kind !== 'mission' || ship.cargo < 1) throw new Error('Your research vessel carries no artifact');
  if (ship.nodeId !== lpScientistsDock(sf) || !ship.moved) throw new Error("Fly your research vessel over the Scientists' docking point");
  const pid = ship.owner;
  let next = patchStarfarers(state, (cur) => ({
    ...cur,
    ships: cur.ships.map((s) => (s.id === ship.id ? { ...s, cargo: 0 } : s)),
    motherships: { ...cur.motherships, [pid]: { ...cur.motherships[pid]!, storedArtifacts: cur.motherships[pid]!.storedArtifacts + 1 } },
  }));
  next = pushStarfarersEvents(next, [{ playerId: pid, text: 'stored an artifact with the Scientists' }]);
  return lpAdvanceResearch(next, pid);
}

export function handleLostPeopleMission(state: G, action: SfMissionAction, ship: SfShip): G {
  lp(state.starfarers);
  if (action.kind === 'pickupArtifact') return pickup(state, action, ship);
  if (action.kind === 'deliverArtifact') return deliver(state, ship);
  throw new Error('Not a mission of The Lost People');
}

// ---------------------------------------------------------------------------
// The research track (p. 24).
// ---------------------------------------------------------------------------

/** The space the research marker belongs on: friendship cards × stored artifacts (max 16). */
export function lpResearchTarget(sf: StarfarersState, pid: PlayerId): number {
  const ms = sf.motherships[pid]!;
  return Math.min(SF_RESEARCH_TRACK_END, ms.friendshipCards.length * ms.storedArtifacts);
}

/** The Lost People's outpost appears (p. 24). */
function discoverLostPeople(state: G, pid: PlayerId): G {
  const sf = state.starfarers;
  const sector = farthestEmptySector(sf);
  if (!sector) return state;
  const { spaceNodes, hexes, dock } = outpostOnSector(sf, sector, 'lostPeople');
  const outpost: SfOutpost = {
    id: 'lostPeople',
    name: SF_ALIEN_NAMES.lostPeople,
    nodeId: dock,
    stations: [],
    friendshipHolder: null,
    cardsLeft: ['lostPeople:1', 'lostPeople:2', 'lostPeople:3', 'lostPeople:4'],
    hexIds: sector,
  };
  const next = patchStarfarers(state, (cur) => ({
    ...cur,
    spaceNodes,
    hexes,
    outposts: [...cur.outposts, outpost],
    lostPeople: { ...cur.lostPeople!, outpostDiscovered: true },
  }));
  return pushStarfarersEvents(next, [{ playerId: pid, text: "found the Lost People! Their outpost appears in a faraway sector" }]);
}

/** Move the research marker forward after storing an artifact or receiving a friendship card. */
export function lpAdvanceResearch(state: G, pid: PlayerId): G {
  if (!state.starfarers.lostPeople) return state;
  const from = state.starfarers.motherships[pid]!.researchTrackPos;
  const to = lpResearchTarget(state.starfarers, pid);
  if (to <= from) return state;
  let next = patchStarfarers(state, (sf) => ({
    ...sf,
    motherships: { ...sf.motherships, [pid]: { ...sf.motherships[pid]!, researchTrackPos: to } },
  }));
  const events: Events = [{ playerId: pid, text: `moved their research marker from ${from} to ${to}` }];
  for (let space = from + 1; space <= to; space++) {
    const r = SF_RESEARCH_TRACK[space];
    if (!r) continue;
    if (r.kind === 'upgrade') {
      // ASSUMPTION: a mothership that can't take the pictured upgrade gets nothing for it.
      if (canAddUpgrade(next.starfarers, pid, r.upgrade)) {
        next = changeUpgrade(next, pid, r.upgrade, 1);
        events.push({ playerId: pid, text: `research reward: a ${r.upgrade}` });
      }
    } else if (r.kind === 'fame') {
      next = addFame(next, pid, r.pieces);
      events.push({ playerId: pid, text: `research reward: ${r.pieces} fame medal piece${r.pieces === 1 ? '' : 's'}` });
    } else if (r.kind === 'lostPeople') {
      if (!lp(next.starfarers).outpostDiscovered) next = discoverLostPeople(next, pid);
    } else {
      const first = !lp(next.starfarers).firstTo16Claimed;
      next = addFame(next, pid, first ? 4 : 2);
      next = patchLp(next, (x) => ({ ...x, firstTo16Claimed: true, finished: [...x.finished, pid] }));
      events.push({ playerId: pid, text: `reached space 16: ${first ? 4 : 2} fame medal pieces; no more artifacts for them` });
    }
  }
  return pushStarfarersEvents(next, events);
}

export function lpOnTradeStation(state: G, pid: PlayerId): G {
  return lpAdvanceResearch(state, pid);
}

/** A research vessel taken off the board: its artifact goes back to the supply. */
export function lpReturnCargo(state: G, ship: SfShip): G {
  return patchLp(state, (x) => ({ ...x, artifactSupply: x.artifactSupply + ship.cargo }));
}

// ---------------------------------------------------------------------------
// Encounter results (p. 3, the LP-1 card) and decisions.
// ---------------------------------------------------------------------------

/**
 * The player with the fewest (research points / VPs).
 * ASSUMPTION: the cards break ties by age ("the youngest", "the oldest", …),
 * which the game doesn't know; ties go to the tied player who comes first in
 * turn order from the encountering player.
 */
function fewest(state: G, from: PlayerId, score: (pid: PlayerId) => number): PlayerId {
  const start = state.playerOrder.indexOf(from);
  const order = state.playerOrder.map((_, i) => state.playerOrder[(start + i) % state.playerOrder.length]!);
  let best = order[0]!;
  for (const p of order) if (score(p) < score(best)) best = p;
  return best;
}

export function lpOutcome(state: G, pid: PlayerId, outcome: SfNeOutcome): G | null {
  if (outcome.kind === 'fewestResearchUpgradeOrFame') {
    const who = fewest(state, pid, (p) => state.starfarers.motherships[p]!.researchTrackPos);
    return pushPendingNe(state, [{ kind: 'lpUpgradeOrFame', playerId: who }]);
  }
  if (outcome.kind === 'fewestVpTradeShip') {
    const who = fewest(state, pid, (p) => calculateVictoryPoints(state, p, true));
    const next = pushStarfarersEvents(state, [{ playerId: who, text: 'has the fewest VPs and receives a trade ship' }]);
    return grantFreeShip(next, who, 'trade', true);
  }
  return null;
}

export function lpDecide(state: G, head: SfPending, action: SfDecideAction, events: Events): G | null {
  if (head.kind !== 'lpUpgradeOrFame') return null;
  const pid = action.playerId;
  if (action.upgrade) {
    if (!canAddUpgrade(state.starfarers, pid, action.upgrade)) throw new Error(`Your mothership can't take another ${action.upgrade}`);
    events.push({ playerId: pid, text: `added a ${action.upgrade} to their mothership` });
    return changeUpgrade(state, pid, action.upgrade, 1);
  }
  events.push({ playerId: pid, text: 'took 1 fame medal piece' });
  return addFame(state, pid, 1);
}
