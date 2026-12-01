// Test helpers for Catan: Starfarers (3-6 players). Build a game, put it in
// a given phase, place pieces, pin the dice / mothership through the RNG.

import type {
  Action,
  GameState,
  PlayerId,
  Resource,
  SfDisc,
  SfMothership,
  SfShip,
  SfShipKind,
  StarfarersState,
} from '../../types';
import { createGame } from '../../createGame';
import { applyAction } from '../../engine';
import { rngInt, rollDie } from '../../rng';
import { SF_MOTHERSHIP_BALLS, STARFARERS_EXPANSION_ID } from './constants';
import type { StarfarersGame } from './state';
import { sfBoosters, sfSpaceportSites } from './queries';

export function sfGame(numPlayers: number, seed = 1, colors?: string[]): StarfarersGame {
  return createGame({
    playerNames: Array.from({ length: numPlayers }, (_, i) => `P${i}`),
    playerTypes: Array.from({ length: numPlayers }, () => 'human' as const),
    ...(colors ? { playerColors: colors as never } : {}),
    seed,
    settings: { expansions: [STARFARERS_EXPANSION_ID], starfarersScenarioId: 'starfarers' },
    randomizeTurnOrder: false,
  }) as StarfarersGame;
}

export function act(state: GameState, action: Action): StarfarersGame {
  return applyAction(state, action) as StarfarersGame;
}

export function patchSf(state: StarfarersGame, patch: Partial<StarfarersState>): StarfarersGame {
  return { ...state, starfarers: { ...state.starfarers, ...patch } };
}

export const EMPTY: Record<Resource, number> = { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 0 };

export function setHand(state: StarfarersGame, pid: PlayerId, cards: Partial<Record<Resource, number>>): StarfarersGame {
  return {
    ...state,
    players: state.players.map((p) => (p.id === pid ? { ...p, resources: { ...EMPTY, ...cards } } : p)),
  };
}

export function hand(state: GameState, pid: PlayerId): Record<Resource, number> {
  return state.players.find((p) => p.id === pid)!.resources;
}

export function setMothership(state: StarfarersGame, pid: PlayerId, patch: Partial<SfMothership>): StarfarersGame {
  const sf = state.starfarers;
  return patchSf(state, { motherships: { ...sf.motherships, [pid]: { ...sf.motherships[pid]!, ...patch } } });
}

/** The trade & build phase of `pid` (Pilot 1 unless `pilot2`). */
export function inMain(state: StarfarersGame, pid: PlayerId): StarfarersGame {
  const idx = state.playerOrder.indexOf(pid);
  return {
    ...state,
    phase: 'main',
    hasRolledThisTurn: true,
    currentPlayerIndex: idx,
    turnHolderIndex: state.starfarers.pilot2Index === null ? idx : state.turnHolderIndex,
    starfarers: {
      ...state.starfarers,
      ...(state.starfarers.pilot2Index === null ? { pilot1Index: idx } : {}),
      activePilot: state.starfarers.pilot2Index !== null && state.playerOrder[state.starfarers.pilot2Index] === pid ? 2 : 1,
    },
  };
}

/** `pid` moving its ships with this base speed (no encounter). */
export function inFlight(state: StarfarersGame, pid: PlayerId, baseSpeed = 3, black = false): StarfarersGame {
  const idx = state.playerOrder.indexOf(pid);
  const sf = state.starfarers;
  const boosters = sfBoosters(sf, pid);
  return {
    ...state,
    phase: 'sfFlight',
    hasRolledThisTurn: true,
    currentPlayerIndex: idx,
    turnHolderIndex: sf.pilot2Index === null ? idx : state.turnHolderIndex,
    starfarers: {
      ...sf,
      ...(sf.pilot2Index === null ? { pilot1Index: idx } : {}),
      flight: {
        stage: 'moving',
        pilots: [pid],
        index: 0,
        baseSpeed,
        black,
        encounterFor: { [pid]: black },
        skipped: {},
        movingShipId: null,
        jumps: 0,
        answers: [],
      },
      ships: sf.ships.map((s) =>
        s.owner === pid ? { ...s, mpLeft: baseSpeed + boosters, startNodeId: s.nodeId, moved: false, jumped: false, done: false } : s,
      ),
    },
  };
}

export function putShip(state: StarfarersGame, pid: PlayerId, kind: SfShipKind, nodeId: string, id = `${pid}-t${kind}-${nodeId}`): StarfarersGame {
  const ship: SfShip = { id, owner: pid, kind, nodeId, mpLeft: 0, cargo: 0 };
  return patchSf(state, { ships: [...state.starfarers.ships.filter((s) => s.id !== id), ship] });
}

export function removeShips(state: StarfarersGame, pid?: PlayerId): StarfarersGame {
  return patchSf(state, { ships: state.starfarers.ships.filter((s) => pid !== undefined && s.owner !== pid) });
}

export function ship(state: StarfarersGame, id: string): SfShip | undefined {
  return state.starfarers.ships.find((s) => s.id === id);
}

export function move(state: StarfarersGame, pid: PlayerId, shipId: string, path: string[]): StarfarersGame {
  let s = state;
  for (const n of path) s = act(s, { type: 'sfMoveShip', playerId: pid, shipId, toNodeId: n });
  return s;
}

/** Shortest path (excluding the start) along the flight paths. */
export function pathTo(state: StarfarersGame, from: string, to: string): string[] {
  const sf = state.starfarers;
  const prev = new Map<string, string>();
  const seen = new Set([from]);
  let frontier = [from];
  while (frontier.length && !seen.has(to)) {
    const next: string[] = [];
    for (const id of frontier) {
      for (const n of sf.spaceNodes[id]!.neighbors) {
        if (seen.has(n)) continue;
        seen.add(n);
        prev.set(n, id);
        next.push(n);
      }
    }
    frontier = next;
  }
  if (!seen.has(to)) throw new Error(`no path ${from} → ${to}`);
  const path: string[] = [];
  for (let cur = to; cur !== from; cur = prev.get(cur)!) path.unshift(cur);
  return path;
}

/** Set the face-down disc of a planet (`systemId`, index). */
export function setHidden(state: StarfarersGame, systemId: string, index: number, disc: SfDisc): StarfarersGame {
  return patchSf(state, { hiddenDiscs: { ...state.starfarers.hiddenDiscs, [`${systemId}-p${index}`]: disc } });
}

/** Reveal a system with the given discs (numbers or specials), as if explored. */
export function revealAs(state: StarfarersGame, systemId: string, discs: SfDisc[]): StarfarersGame {
  const hidden = { ...state.starfarers.hiddenDiscs };
  const systems = state.starfarers.systems.map((s) => {
    if (s.id !== systemId) return s;
    const planets = s.planets.map((p, i) => {
      delete hidden[p.id];
      const d = discs[i]!;
      return d.kind === 'number'
        ? { ...p, number: d.numbers[0]!, number2: d.numbers[1] ?? null, obstacle: null }
        : { ...p, number: null, obstacle: { kind: d.kind, req: d.req } };
    }) as typeof s.planets;
    return { ...s, explored: true, planets };
  });
  return patchSf(state, { systems, hiddenDiscs: hidden });
}

/** An RNG state whose next two dice give `total` (seeded search). */
export function rngForRoll(total: number, from = 1): number {
  for (let seed = from; seed < from + 100000; seed++) {
    const [a, r1] = rollDie(seed);
    const [b] = rollDie(r1);
    if (a + b === total) return seed;
  }
  throw new Error('no seed');
}

/** An RNG state whose next mothership shake gives these two ball values (order-free). */
export function rngForShake(balls: [number, number], from = 1): number {
  const want = [...balls].sort().join();
  for (let seed = from; seed < from + 100000; seed++) {
    const [i1, r1] = rngInt(seed, SF_MOTHERSHIP_BALLS.length);
    let [i2] = rngInt(r1, SF_MOTHERSHIP_BALLS.length - 1);
    if (i2 >= i1) i2 += 1;
    if ([SF_MOTHERSHIP_BALLS[i1]!, SF_MOTHERSHIP_BALLS[i2]!].sort().join() === want) return seed;
  }
  throw new Error('no seed');
}

/** `pid` rolls `total` (as Pilot 1 of the turn, at 3-4 players). */
export function roll(state: StarfarersGame, pid: PlayerId, total: number): StarfarersGame {
  const idx = state.playerOrder.indexOf(pid);
  const ready: StarfarersGame =
    state.starfarers.pilot2Index === null
      ? { ...state, currentPlayerIndex: idx, turnHolderIndex: idx, starfarers: { ...state.starfarers, pilot1Index: idx } }
      : state;
  return act({ ...ready, rngState: rngForRoll(total) }, { type: 'rollDice', playerId: pid, dice: [1, 1] });
}

/** A distant intersection (next to the Merchants' docking point). */
export function farNode(state: StarfarersGame, alien = 'merchants'): string {
  const out = state.starfarers.outposts.find((o) => o.id === alien)!;
  return state.starfarers.spaceNodes[out.nodeId]!.neighbors[0]!;
}

export function freeSpaceportSite(state: StarfarersGame, pid: PlayerId): string {
  const sf = state.starfarers;
  const n = sfSpaceportSites(sf, pid).find((x) => !sf.ships.some((s) => s.nodeId === x));
  if (!n) throw new Error('no free spaceport site');
  return n;
}

export function siteNode(state: StarfarersGame, systemId: string, siteIdx: number): string {
  return state.starfarers.systems.find((s) => s.id === systemId)!.sites[siteIdx]!.nodeId!;
}
