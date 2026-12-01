// The New Encounters boards (set-up pictures on pp. 6, 14 and 22), measured
// like the base board (board.ts): flat-top hexes, axial (q, r), the
// Catanian fuel planet "4" at (0, 0). All three keep the beginner board's
// Catanian Colonies, starting pieces and planetary systems' planets; they
// move sectors around:
//   - The Space Amoebas (p. 14): the beginner board as it is.
//   - The Pirate Hog Kahm (p. 6): the Diplomats' outpost moves from the top
//     right to the empty sector above the nebula field; 6 location markers
//     and the asteroid lie on single hexes.
//   - The Lost People (p. 22): the Scientists' outpost moves to the empty
//     sector above the nebula field, the Diplomats' to planetary system 2's
//     place, system 2's planets to system 3's, system 3's to the left empty
//     sector; the top corners and the sector below the nebula stay empty.

import type { SfAlienId, SfSpaceNode, StarfarersScenarioId, StarfarersState } from '../../types';
import {
  catanianColonies,
  deepSpaceSystems,
  emptySectors,
  hexKey,
  latticeToPx,
  outpostDefs,
  parseHex,
  vertexHexes,
  vertexOf,
  type OutpostDef,
  type SystemDef,
} from './board';

type H = [number, number];

export interface NeBoardDefs {
  systems: SystemDef[];
  outposts: OutpostDef[];
  empties: Array<[H, H, H]>;
}

/** The empty sector above the nebula field (the beginner board's middle one). */
const ABOVE_NEBULA: [H, H, H] = [[4, -10], [5, -11], [5, -10]];

/** The planetary systems, outposts and empty sectors of a 3-4 player New Encounters board. */
export function neBoardDefs(scenario: Exclude<StarfarersScenarioId, 'starfarersDuel' | 'starfarers'>): NeBoardDefs {
  const home = catanianColonies(false);
  const deep = deepSpaceSystems(false);
  const baseOut = outpostDefs(false);
  const baseEmpty = emptySectors(false);
  const same = (a: [H, H, H], b: [H, H, H]) => a.every((h, i) => h[0] === b[i]![0] && h[1] === b[i]![1]);
  if (scenario === 'spaceAmoebas') {
    return { systems: [...home, ...deep], outposts: baseOut, empties: baseEmpty };
  }
  if (scenario === 'hogKahm') {
    const diplomats = baseOut.find((o) => o.id === 'diplomats')!;
    return {
      systems: [...home, ...deep],
      outposts: baseOut.map((o) => (o.id === 'diplomats' ? { ...o, hexes: ABOVE_NEBULA } : o)),
      empties: [...baseEmpty.filter((e) => !same(e, ABOVE_NEBULA)), diplomats.hexes],
    };
  }
  // The Lost People (p. 22).
  const moved: Record<string, Array<[H, string]>> = {
    // System 2's planets (goods ▲★, ore ⬡★, food ■★) on system 3's place.
    'sys-2': [[[6, -14], 'triangleStar'], [[6, -13], 'hexStar'], [[7, -14], 'squareStar']],
    // System 3's planets (ore ⬡★, carbon ▲★, goods ■★) on the left empty sector.
    'sys-3': [[[0, -10], 'hexStar'], [[1, -11], 'triangleStar'], [[1, -10], 'squareStar']],
  };
  const systems = deep.map((s): SystemDef => {
    const m = moved[s.id];
    if (!m) return s;
    const planets = s.planets.map((p) => {
      const hex = m.find(([, icon]) => icon === p.icon)![0];
      return { ...p, hex };
    }) as SystemDef['planets'];
    return { ...s, planets };
  });
  return {
    systems: [...home, ...systems],
    outposts: baseOut.map((o) => {
      if (o.id === 'scientists') return { ...o, hexes: ABOVE_NEBULA };
      if (o.id === 'diplomats') return { ...o, hexes: [[3, -12], [3, -11], [4, -12]] as [H, H, H] };
      return o;
    }),
    empties: [
      [[0, -13], [0, -12], [1, -13]],
      [[7, -16], [8, -17], [8, -16]],
      [[4, -7], [5, -8], [5, -7]],
    ],
  };
}

// ---------------------------------------------------------------------------
// The Pirate Hog Kahm (p. 6).
// ---------------------------------------------------------------------------

/**
 * The 6 location markers' hexes. Marker 3 sits under the picture's
 * "Diplomats' Outpost" label; it's the one marker left (hex (3, -10)).
 */
export const HOG_LOCATION_MARKERS: Readonly<Record<number, string>> = {
  1: hexKey(0, -11),
  2: hexKey(8, -15),
  3: hexKey(3, -10),
  4: hexKey(0, -6),
  5: hexKey(6, -10),
  6: hexKey(5, -6),
};
export const HOG_ASTEROID_HEX = hexKey(4, -6);

/** The intersections at the corners of a hex (in `nodes`). */
export function hexCorners(nodes: Record<string, SfSpaceNode>, hexId: string): string[] {
  return Object.values(nodes)
    .filter((n) => n.hexIds?.includes(hexId))
    .map((n) => n.id)
    .sort();
}

// ---------------------------------------------------------------------------
// The Space Amoebas (p. 14).
// ---------------------------------------------------------------------------

/** The amoebas' starting points in the nebula field (lattice X, Y). */
export const AMOEBA_STARTS = { pink: 'v7_-15', green: 'v19_-15' } as const;
/**
 * The '1' on top of each figure: the pink one points to the top right of
 * the line (60°), the green one to the bottom left (240°, towards the
 * Catanian Colonies). Directions: 0 = right, then clockwise in 60° steps.
 * ASSUMPTION: both starting points are corners whose lines run left, up-right
 * and down-right, so "the bottom left of the line" is read as the opposite of
 * the pink one's 60° (240°, across the hex).
 */
export const AMOEBA_FACING = { pink: 5, green: 2 } as const;
/**
 * The boundary markers (p. 14) point at the intersections (-4, -2) and
 * (28, -2), the row above the Catanian Colonies' ships: the amoeba zone is
 * every intersection at Y <= -2.
 * ASSUMPTION: intersections on the markers' line itself belong to the zone
 * (as those on the board's side and top edges do).
 */
export const AMOEBA_ZONE_MAX_Y = -2;

/** Lattice steps of the six directions (0 = right, clockwise; y grows downwards). */
export const AMOEBA_DIRECTIONS: ReadonlyArray<readonly [number, number]> = [
  [2, 0],
  [1, 1],
  [-1, 1],
  [-2, 0],
  [-1, -1],
  [1, -1],
];

export function nodeLattice(id: string): { X: number; Y: number } | null {
  const m = /^v(-?\d+)_(-?\d+)$/.exec(id);
  return m ? { X: Number(m[1]), Y: Number(m[2]) } : null;
}

// ---------------------------------------------------------------------------
// The Lost People (p. 24): their outpost replaces the empty sector furthest
// from the Catanian Colonies (the rightmost of equally distant ones).
// ---------------------------------------------------------------------------

/** The empty sector the Lost People's outpost replaces: furthest up (smallest centre Y), then furthest right. */
export function farthestEmptySector(sf: StarfarersState): string[] | null {
  const groups = new Map<string, string[]>();
  for (const h of Object.values(sf.hexes ?? {})) {
    if (h.sector?.kind !== 'empty') continue;
    groups.set(h.sector.id, [...(groups.get(h.sector.id) ?? []), h.id]);
  }
  let best: { hexes: string[]; y: number; x: number } | null = null;
  for (const hexes of groups.values()) {
    if (hexes.length !== 3) continue;
    const cs = hexes.map((k) => parseHex(k)).map(([q, r]) => ({ X: 3 * q, Y: 2 * r + q }));
    const y = cs.reduce((t, c) => t + c.Y, 0) / 3;
    const x = cs.reduce((t, c) => t + c.X, 0) / 3;
    if (!best || y < best.y - 1e-9 || (Math.abs(y - best.y) < 1e-9 && x > best.x)) best = { hexes: hexes.sort(), y, x };
  }
  return best ? best.hexes : null;
}

/**
 * Turn an empty sector into an alien outpost on the flight graph: its centre
 * becomes a docking point reached from its three notches (like every outpost,
 * board.ts). Returns the new graph, hexes and the docking point.
 */
export function outpostOnSector(
  sf: StarfarersState,
  sectorHexes: string[],
  alien: SfAlienId,
): { spaceNodes: StarfarersState['spaceNodes']; hexes: NonNullable<StarfarersState['hexes']>; dock: string } {
  const [a, b, c] = sectorHexes.map((k) => parseHex(k)) as [H, H, H];
  const dock = vertexOf(a, b, c);
  const pos = nodeLattice(dock)!;
  const dockHexes = vertexHexes(pos.X, pos.Y);
  const notches: string[] = [];
  for (const [dx, dy] of [
    [2, 0],
    [-2, 0],
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ] as const) {
    const id = `v${pos.X + dx}_${pos.Y + dy}`;
    const n = sf.spaceNodes[id];
    if (!n) continue;
    const shared = (n.hexIds ?? []).filter((h) => dockHexes.includes(h));
    if (shared.length === 2) notches.push(id);
  }
  const px = latticeToPx(pos.X, pos.Y);
  const spaceNodes: StarfarersState['spaceNodes'] = { ...sf.spaceNodes };
  spaceNodes[dock] = { id: dock, x: px.x, y: px.y, neighbors: [...notches].sort(), kind: 'dock', hexIds: dockHexes };
  for (const n of notches) {
    const node = spaceNodes[n]!;
    spaceNodes[n] = { ...node, neighbors: [...new Set([...node.neighbors, dock])].sort() };
  }
  const hexes = { ...(sf.hexes ?? {}) };
  for (const k of sectorHexes) {
    const h = hexes[k];
    if (h) hexes[k] = { ...h, sector: { kind: 'outpost', id: alien } };
  }
  return { spaceNodes, hexes, dock };
}
