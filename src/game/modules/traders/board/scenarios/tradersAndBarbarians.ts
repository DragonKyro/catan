import type { ScenarioLayout, ScenarioPosition } from '../../../../board/scenarioTypes';
import type { TradersScenario, TradersBarbariansDef } from './types';
import { standardLand3_4 } from '../../../base/scenarios/standardShape';
import { hexagonalDisk, seaPositionsInDisk } from '../../../base/scenarios/helpers';
import { TB_FRAME_PORTS_3_4, TB_TBS_PORTS_5_6 } from '../frame';
import { TB_SCENARIO_DEFAULT_VP } from '../../tradersBarbarians/constants';

// "Traders & Barbarians" (2025 rulebook pp. 20-24; 5-6 rulebook pp. 10-11).
//
// 3-4 players: Variable setup minus 1 pasture, 1 field, the desert and the
// 2 / 12 discs. Three commodity hexes sit on corner hexes of the island with
// the sides that have no interior path against the frame; each frame-side
// edge carries an "X" marker (no roads). Each hex's four inland corners have
// an interior path to its centre plaza. Three barbarians start on edges.
//
// 5-6 players: 37-hex island (radius-3 hexagon) using the two extra T&B 5-6
// frame pieces; 7 commodity hexes (3 quarries, 3 glassworks, 1 castle in the
// centre — only (0,-3) and (0,3) have 4 paths + X markers; the other five
// have 6 interior paths and no X markers), 2 deserts at (0,-2) and (0,2),
// and all 28 CATAN 5-6 land hexes with fixed printed number discs (2s and
// 12s included, not re-rolled).

const QUARRY = { q: 2, r: -2 };
const CASTLE = { q: -2, r: 0 };
const GLASSWORKS = { q: 0, r: 2 };
const COMMODITY_HEXES = [QUARRY, CASTLE, GLASSWORKS];

export const TRADERS_BARBARIANS_DEF: TradersBarbariansDef = {
  locations: [
    // X on NW, NE, E; paths from SE, S, SW, NW.
    { id: 'quarry', ...QUARRY, xEdges: [4, 5, 0], pathCorners: [1, 2, 3, 4] },
    // X on NW, W, SW; paths from N, NE, SE, S.
    { id: 'castle', ...CASTLE, xEdges: [4, 3, 2], pathCorners: [5, 0, 1, 2] },
    // X on E, SE, SW; paths from N, NE, SW, NW.
    { id: 'glassworks', ...GLASSWORKS, xEdges: [0, 1, 2], pathCorners: [5, 0, 3, 4] },
  ],
  barbarians: [
    [{ q: 1, r: -2 }, { q: 1, r: -1 }],
    [{ q: -1, r: 0 }, { q: -2, r: 1 }],
    [{ q: 0, r: 1 }, { q: 1, r: 1 }],
  ],
};

const ALL_CORNERS: Array<0 | 1 | 2 | 3 | 4 | 5> = [0, 1, 2, 3, 4, 5];

export const TRADERS_BARBARIANS_DEF_5_6: TradersBarbariansDef = {
  locations: [
    // Top-left quarry (0,-3): 4 paths, X on W, NW, NE.
    { id: 'quarry', q: 0, r: -3, xEdges: [3, 4, 5], pathCorners: [0, 1, 2, 3] },
    // Top-right glassworks (3,-3): 6 paths, no X markers.
    { id: 'glassworks', q: 3, r: -3, xEdges: [], pathCorners: ALL_CORNERS },
    // Left glassworks (-3,0): 6 paths, no X markers.
    { id: 'glassworks', q: -3, r: 0, xEdges: [], pathCorners: ALL_CORNERS },
    // Centre castle (0,0): 6 paths, no X markers.
    { id: 'castle', q: 0, r: 0, xEdges: [], pathCorners: ALL_CORNERS },
    // Right quarry (3,0): 6 paths, no X markers.
    { id: 'quarry', q: 3, r: 0, xEdges: [], pathCorners: ALL_CORNERS },
    // Bottom-left quarry (-3,3): 6 paths, no X markers.
    { id: 'quarry', q: -3, r: 3, xEdges: [], pathCorners: ALL_CORNERS },
    // Bottom-right glassworks (0,3): 4 paths, X on E, SE, SW.
    { id: 'glassworks', q: 0, r: 3, xEdges: [0, 1, 2], pathCorners: [5, 0, 3, 4] },
  ],
  barbarians: [
    [{ q: 2, r: -3 }, { q: 2, r: -2 }],
    [{ q: -2, r: 0 }, { q: -3, r: 1 }],
    [{ q: 0, r: 2 }, { q: 1, r: 2 }],
  ],
};

// Printed number discs on the 28 land hexes of the 5-6 map (rulebook p. 11).
const PRINTED_NUMBERS_5_6: Record<string, number> = {
  '1,-3': 6, '2,-3': 10,
  '-1,-2': 4, '1,-2': 3, '2,-2': 12, '3,-2': 8,
  '-2,-1': 3, '-1,-1': 5, '0,-1': 10, '1,-1': 5, '2,-1': 9, '3,-1': 11,
  '-2,0': 8, '-1,0': 12, '1,0': 2, '2,0': 6,
  '-3,1': 11, '-2,1': 9, '-1,1': 4, '0,1': 9, '1,1': 5, '2,1': 3,
  '-3,2': 6, '-2,2': 2, '-1,2': 11, '1,2': 4,
  '-2,3': 10, '-1,3': 8,
};

const DESERTS_5_6 = new Set(['0,-2', '0,2']);
const COMMODITY_5_6 = new Set(TRADERS_BARBARIANS_DEF_5_6.locations.map((l) => `${l.q},${l.r}`));

function land(): ScenarioPosition[] {
  return standardLand3_4().map((p) =>
    COMMODITY_HEXES.some((c) => c.q === p.q && c.r === p.r)
      ? { ...p, fixedTerrain: 'commodity' as const, noToken: true }
      : p,
  );
}

function land5_6(): ScenarioPosition[] {
  return hexagonalDisk(3).map(({ q, r }) => {
    const k = `${q},${r}`;
    if (COMMODITY_5_6.has(k)) {
      return { q, r, kind: 'land' as const, fixedTerrain: 'commodity' as const, noToken: true };
    }
    if (DESERTS_5_6.has(k)) {
      return { q, r, kind: 'land' as const, fixedTerrain: 'desert' as const, noToken: true };
    }
    return { q, r, kind: 'land' as const, fixedToken: PRINTED_NUMBERS_5_6[k] };
  });
}

const LAYOUT_3_4: ScenarioLayout = {
  positions: [...land(), ...seaPositionsInDisk(land(), 3)],
  portAnchors: TB_FRAME_PORTS_3_4,
  pools: {
    // Base terrain minus 1 pasture, 1 field and the desert: 16 hexes.
    terrainCounts: { wood: 4, sheep: 3, wheat: 3, brick: 3, ore: 3 },
    // Base discs minus the 2 and the 12.
    tokens: [3, 3, 4, 4, 5, 5, 6, 6, 8, 8, 9, 9, 10, 10, 11, 11],
    portTypes: [],
  },
};

const LAYOUT_5_6: ScenarioLayout = {
  positions: [...land5_6(), ...seaPositionsInDisk(land5_6(), 4)],
  portAnchors: TB_TBS_PORTS_5_6,
  pools: {
    // All 28 non-desert land hexes of CATAN + CATAN 5-6.
    terrainCounts: { wood: 6, sheep: 6, wheat: 6, brick: 5, ore: 5 },
    tokens: [],
    portTypes: [],
  },
};

export const tradersAndBarbarians: TradersScenario = {
  id: 'tradersAndBarbarians',
  name: 'Traders & Barbarians',
  description:
    'Haul goods between the quarry, the castle and the glassworks. At the end of your turn your wagon moves along the roads (cheap on your own, a toll on a rival’s, slow past a barbarian), delivers a token for 1 VP and gold, and picks up the next. Upgrade the wagon, buy Knights to move barbarians and rob roads. At 3-4 players 2s and 12s are re-rolled. 13 VP wins.',
  minPlayers: 3,
  maxPlayers: 6,
  defaultVpToWin: TB_SCENARIO_DEFAULT_VP,
  coins: true,
  layout3p: LAYOUT_3_4,
  layout5_6p: LAYOUT_5_6,
  tradersBarbarians: TRADERS_BARBARIANS_DEF,
  board5_6: {
    tradersBarbarians: TRADERS_BARBARIANS_DEF_5_6,
  },
};

