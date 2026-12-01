import type {
  BoardState,
  EpHiddenTile,
  EpRegion,
  EpSpiceAbility,
  HexId,
  Resource,
  Terrain,
  VertexId,
} from '../../types';
import { assembleBoardFromDefs } from '../../board/scenarioAssembly';
import type { ScenarioHexDef } from '../../board/scenarioTypes';
import { shuffle } from '../../rng';
import { getEpScenario, type EpScenarioId } from './constants';

// Explorers & Pirates scenario maps (2025 Rulebook pp. 6-7, 2025 Mission
// Guide, and the 5-6 Player Extension rulebook), measured from the rulebook
// pictures: pointy-top hexes, axial (q, r), the Council of Catan at (0, 0).
// Corners run clockwise from the north-east (0 NE, 1 SE, 2 S, 3 SW, 4 NW, 5 N).

export const EP_ROWS: ReadonlyArray<{ r: number; qMin: number; qMax: number }> = [
  { r: -3, qMin: 0, qMax: 8 },
  { r: -2, qMin: -1, qMax: 8 },
  { r: -1, qMin: -2, qMax: 8 },
  { r: 0, qMin: -3, qMax: 8 },
  { r: 1, qMin: -3, qMax: 7 },
  { r: 2, qMin: -3, qMax: 6 },
  { r: 3, qMin: -3, qMax: 5 },
];

function rows3_4(qMaxR0: number): ReadonlyArray<{ r: number; qMin: number; qMax: number }> {
  return [
    { r: -3, qMin: 0, qMax: qMaxR0 },
    { r: -2, qMin: -1, qMax: qMaxR0 },
    { r: -1, qMin: -2, qMax: qMaxR0 },
    { r: 0, qMin: -3, qMax: qMaxR0 },
    { r: 1, qMin: -3, qMax: qMaxR0 - 1 },
    { r: 2, qMin: -3, qMax: qMaxR0 - 2 },
    { r: 3, qMin: -3, qMax: qMaxR0 - 3 },
  ];
}

function rows5_6(qMaxR0: number): ReadonlyArray<{ r: number; qMin: number; qMax: number }> {
  return [
    { r: -4, qMin: 0, qMax: qMaxR0 },
    { r: -3, qMin: -1, qMax: qMaxR0 },
    { r: -2, qMin: -2, qMax: qMaxR0 },
    { r: -1, qMin: -3, qMax: qMaxR0 },
    { r: 0, qMin: -4, qMax: qMaxR0 },
    { r: 1, qMin: -4, qMax: qMaxR0 - 1 },
    { r: 2, qMin: -4, qMax: qMaxR0 - 2 },
    { r: 3, qMin: -4, qMax: qMaxR0 - 3 },
    { r: 4, qMin: -4, qMax: qMaxR0 - 4 },
  ];
}

// Starting island (3-4p): (q, r) → printed number disc (15 hexes).
export const EP_START_ISLAND: ReadonlyArray<{ q: number; r: number; token: number }> = [
  { q: 0, r: -3, token: 11 },
  { q: 1, r: -3, token: 9 },
  { q: -1, r: -2, token: 3 },
  { q: 0, r: -2, token: 8 },
  { q: -2, r: -1, token: 4 },
  { q: -1, r: -1, token: 10 },
  { q: -3, r: 0, token: 6 },
  { q: -2, r: 0, token: 12 },
  { q: -1, r: 0, token: 8 },
  { q: -3, r: 1, token: 10 },
  { q: -2, r: 1, token: 4 },
  { q: -3, r: 2, token: 11 },
  { q: -2, r: 2, token: 6 },
  { q: -3, r: 3, token: 3 },
  { q: -2, r: 3, token: 5 },
];
export const EP_FIXED_PASTURE = { q: -3, r: 0 } as const;
export const EP_START_TERRAINS: Partial<Record<Resource, number>> = {
  brick: 2,
  wood: 4,
  sheep: 3,
  wheat: 2,
  ore: 3,
};

// The Mission Guide prints the starting island's terrain for Land Ho! (p. 4)
// and Pirate Lairs (p. 8; "for additional variability" the 14 land hexes may
// be placed at random — not offered here). Fish for Catan and Spices for
// Catan place them at random, as does the complete scenario.
export const EP_FIXED_ISLAND_TERRAIN: Partial<Record<EpScenarioId, Readonly<Record<HexId, Resource>>>> = {
  landHo: {
    '0,-3': 'ore',
    '1,-3': 'wood',
    '-1,-2': 'wheat',
    '0,-2': 'sheep',
    '-2,-1': 'brick',
    '-1,-1': 'sheep',
    '-2,0': 'ore',
    '-1,0': 'wood',
    '-3,1': 'wheat',
    '-2,1': 'sheep',
    '-3,2': 'wood',
    '-2,2': 'brick',
    '-3,3': 'ore',
    '-2,3': 'wood',
  },
  pirateLairs: {
    '0,-3': 'sheep',
    '1,-3': 'wood',
    '-1,-2': 'wheat',
    '0,-2': 'sheep',
    '-2,-1': 'brick',
    '-1,-1': 'ore',
    '-2,0': 'ore',
    '-1,0': 'wood',
    '-3,1': 'wheat',
    '-2,1': 'sheep',
    '-3,2': 'wood',
    '-2,2': 'ore',
    '-3,3': 'brick',
    '-2,3': 'wood',
  },
};

// Land Ho! (Mission Guide pp. 4-5) has no placement rounds: each color's
// settlement, road, harbor settlement and ship with a settler are printed on
// the map. Corners as above (0 NE … 5 N); a side runs from corner
// `direction` to the next one clockwise (0 = E side, 1 = SE, 2 = SW, …).
// Each player then takes 1 resource per hex around their settlement, which
// is exactly the cards the Mission Guide shows for each color.
export interface EpStartSlot {
  color: 'blue' | 'red' | 'white' | 'orange';
  settlement: { q: number; r: number; corner: number };
  road: { q: number; r: number; direction: number };
  harbor: { q: number; r: number; corner: number };
  ship: { q: number; r: number; direction: number };
}
export const LAND_HO_START: readonly EpStartSlot[] = [
  {
    color: 'blue',
    settlement: { q: 0, r: -3, corner: 2 },
    road: { q: 0, r: -3, direction: 1 },
    harbor: { q: -2, r: 2, corner: 1 },
    ship: { q: -2, r: 3, direction: 5 },
  },
  {
    color: 'red',
    settlement: { q: -3, r: 2, corner: 1 },
    road: { q: -2, r: 2, direction: 2 },
    harbor: { q: 1, r: -3, corner: 2 },
    ship: { q: 1, r: -3, direction: 1 },
  },
  {
    color: 'white',
    settlement: { q: -2, r: 0, corner: 3 },
    road: { q: -2, r: 0, direction: 2 },
    harbor: { q: -1, r: 0, corner: 2 },
    ship: { q: -1, r: 0, direction: 1 },
  },
  {
    color: 'orange',
    settlement: { q: -2, r: -1, corner: 3 },
    road: { q: -2, r: -1, direction: 2 },
    harbor: { q: -1, r: -1, corner: 1 },
    ship: { q: -1, r: 0, direction: 5 },
  },
];
// Scenarios with printed starting pieces (the rest use the Variable Setup).
export const EP_START_SLOTS: Partial<Record<EpScenarioId, readonly EpStartSlot[]>> = {
  landHo: LAND_HO_START,
};

// Starting island (5-6p, E&P 5-6 rulebook Examples 1-4): 22 hexes (21 random
// land hexes from CATAN + CATAN 5-6 plus the frame pasture at (-4, 0)).
export const EP_START_ISLAND_5_6: ReadonlyArray<{ q: number; r: number; token: number }> = [
  { q: 0, r: -4, token: 2 },
  { q: 1, r: -4, token: 9 },
  { q: -1, r: -3, token: 11 },
  { q: 0, r: -3, token: 8 },
  { q: -2, r: -2, token: 4 },
  { q: -1, r: -2, token: 10 },
  { q: -3, r: -1, token: 10 },
  { q: -2, r: -1, token: 3 },
  { q: -1, r: -1, token: 8 },
  { q: -4, r: 0, token: 6 },
  { q: -3, r: 0, token: 5 },
  { q: -2, r: 0, token: 4 },
  { q: -1, r: 0, token: 5 },
  { q: -4, r: 1, token: 3 },
  { q: -3, r: 1, token: 10 },
  { q: -2, r: 1, token: 6 },
  { q: -4, r: 2, token: 8 },
  { q: -3, r: 2, token: 4 },
  { q: -4, r: 3, token: 11 },
  { q: -3, r: 3, token: 6 },
  { q: -4, r: 4, token: 12 },
  { q: -3, r: 4, token: 9 },
];
export const EP_FIXED_PASTURE_5_6 = { q: -4, r: 0 } as const;
// 14 CATAN hexes + 7 CATAN 5-6 hexes (2 pasture, 2 mountains, 1 forest, 1 fields, 1 hills) = 21.
export const EP_START_TERRAINS_5_6: Partial<Record<Resource, number>> = {
  brick: 3,
  wood: 5,
  sheep: 5,
  wheat: 3,
  ore: 5,
};

export const EP_PARROT_POSITIONS: ReadonlyArray<{ q: number; r: number }> = [
  ...[4, 5, 6, 7, 8].map((q) => ({ q, r: -3 })),
  ...[3, 4, 5, 6, 7, 8].map((q) => ({ q, r: -2 })),
  ...[2, 3, 5, 7, 8].map((q) => ({ q, r: -1 })),
];
export const EP_GOOSE_POSITIONS: ReadonlyArray<{ q: number; r: number }> = [
  ...[1, 2, 4, 6, 7].map((q) => ({ q, r: 1 })),
  ...[1, 2, 3, 4, 5, 6].map((q) => ({ q, r: 2 })),
  ...[1, 2, 3, 4, 5].map((q) => ({ q, r: 3 })),
];

// Reflection of a Parrot hex (q, r < 0) across r = 0 into the Goose region.
function reflectToGoose(positions: ReadonlyArray<{ q: number; r: number }>): Array<{ q: number; r: number }> {
  return [...positions]
    .map(({ q, r }) => ({ q: q + r, r: -r }))
    .sort((a, b) => a.r - b.r || a.q - b.q);
}

// 3-4p Parrot positions, measured from the Mission Guide maps (pp. 4, 8,
// 14, 16); each Goose region is the mirror image across r = 0.
export const PARROT_LAND_HO_3_4 = [
  ...[4, 5].map((q) => ({ q, r: -3 })),
  ...[3, 4, 5].map((q) => ({ q, r: -2 })),
  ...[2, 4, 5].map((q) => ({ q, r: -1 })),
];
export const PARROT_LAIRS_FISH_3_4 = [
  ...[4, 5, 6].map((q) => ({ q, r: -3 })),
  ...[3, 4, 5, 6].map((q) => ({ q, r: -2 })),
  ...[2, 3, 5, 6].map((q) => ({ q, r: -1 })),
];
export const PARROT_SPICES_3_4 = [
  ...[4, 5, 6, 7].map((q) => ({ q, r: -3 })),
  ...[3, 4, 5, 6, 7].map((q) => ({ q, r: -2 })),
  ...[2, 3, 5, 7].map((q) => ({ q, r: -1 })),
];

// 5-6p Parrot positions (Examples 1-4 in the E&P 5-6 rulebook).
export const PARROT_LAIRS_5_6 = [
  ...[4, 6].map((q) => ({ q, r: -4 })),
  ...[3, 4, 5, 6].map((q) => ({ q, r: -3 })),
  ...[2, 3, 4, 5, 6].map((q) => ({ q, r: -2 })),
  ...[2, 4, 6].map((q) => ({ q, r: -1 })),
];
export const PARROT_FISH_SPICES_5_6 = [
  ...[4, 6, 7].map((q) => ({ q, r: -4 })),
  ...[3, 4, 5, 6, 7].map((q) => ({ q, r: -3 })),
  ...[2, 3, 4, 7].map((q) => ({ q, r: -2 })),
  ...[2, 4, 5, 7].map((q) => ({ q, r: -1 })),
];
export const EP_PARROT_POSITIONS_5_6: ReadonlyArray<{ q: number; r: number }> = [
  ...[4, 6, 8].map((q) => ({ q, r: -4 })),
  ...[3, 4, 5, 6, 7, 8].map((q) => ({ q, r: -3 })),
  ...[2, 3, 4, 5, 6, 7, 8].map((q) => ({ q, r: -2 })),
  ...[2, 4, 6, 8].map((q) => ({ q, r: -1 })),
];
export const EP_GOOSE_POSITIONS_5_6: ReadonlyArray<{ q: number; r: number }> = reflectToGoose(EP_PARROT_POSITIONS_5_6);

export const EP_COUNCIL = { q: 0, r: 0 } as const;
export const EP_COUNCIL_ANCHOR_CORNERS = [5, 2] as const;
export const EP_FRAME_HEXES: ReadonlyArray<{ q: number; r: number }> = [{ q: 8, r: 0 }];
export const EP_HARBOR_SITE_HEXES: ReadonlyArray<{ q: number; r: number }> = [
  { q: 1, r: -3 },
  { q: 0, r: -2 },
  { q: -1, r: -1 },
  { q: -1, r: 0 },
  { q: -2, r: 1 },
  { q: -2, r: 2 },
  { q: -2, r: 3 },
];
export const EP_HARBOR_SITE_HEXES_5_6: ReadonlyArray<{ q: number; r: number }> = [
  { q: 1, r: -4 },
  { q: 0, r: -3 },
  { q: -1, r: -2 },
  { q: -1, r: -1 },
  { q: -1, r: 0 },
  { q: -2, r: 1 },
  { q: -3, r: 2 },
  { q: -3, r: 3 },
  { q: -3, r: 4 },
];

interface RegionTile {
  terrain: Terrain;
  shoal?: number;
  ability?: EpSpiceAbility;
  pirateNumber?: number;
}

export interface EpRegionPoolCounts {
  land: number;
  sea: number;
  gold: number;
  shoal: number;
  spice: number;
}

export function epRegionPoolCounts(
  scenarioId: string | undefined,
  numPlayers: number,
  region: EpRegion,
): EpRegionPoolCounts {
  const sc = getEpScenario(scenarioId).id;
  const is56 = numPlayers >= 5;
  const land = is56 ? 9 : 6;
  switch (sc) {
    case 'landHo':
      return { land: 6, sea: 2, gold: 0, shoal: 0, spice: 0 };
    case 'pirateLairs':
      return { land, sea: is56 ? 1 : 2, gold: is56 ? 4 : 3, shoal: 0, spice: 0 };
    case 'fishForCatan':
      if (is56) return { land: 9, sea: 0, gold: 4, shoal: 3, spice: 0 };
      return region === 'parrot'
        ? { land: 6, sea: 0, gold: 3, shoal: 2, spice: 0 }
        : { land: 6, sea: 0, gold: 2, shoal: 3, spice: 0 };
    case 'spicesForCatan':
      return { land, sea: 1, gold: 0, shoal: 3, spice: 3 };
    case 'explorersPirates':
      return { land, sea: 1, gold: is56 ? 4 : 3, shoal: 3, spice: 3 };
  }
}

function regionLandCounts(region: EpRegion, is56: boolean): Partial<Record<Resource, number>> {
  if (!is56) {
    return region === 'parrot'
      ? { brick: 1, wood: 1, sheep: 1, wheat: 1, ore: 2 }
      : { brick: 1, wood: 1, sheep: 1, wheat: 2, ore: 1 };
  }
  // 5-6p adds: green moon = 1 mountains, 1 forest, 1 fields; orange sun = 1 mountains, 1 pasture, 1 hills.
  return region === 'parrot'
    ? { brick: 1, wood: 2, sheep: 1, wheat: 2, ore: 3 }
    : { brick: 2, wood: 1, sheep: 2, wheat: 2, ore: 2 };
}

function buildRegionPool(
  region: EpRegion,
  scenarioId: EpScenarioId,
  is56: boolean,
  rngState: number,
): [RegionTile[], number] {
  let rng = rngState;
  const spec = epRegionPoolCounts(scenarioId, is56 ? 5 : 4, region);
  const land = regionLandCounts(region, is56);
  const tiles: RegionTile[] = [];
  for (const [t, n] of Object.entries(land) as Array<[Resource, number]>) {
    for (let i = 0; i < n; i++) tiles.push({ terrain: t });
  }
  for (let i = 0; i < spec.sea; i++) tiles.push({ terrain: 'sea' });
  for (let i = 0; i < spec.gold; i++) tiles.push({ terrain: 'gold' });
  if (spec.shoal > 0) {
    const allShoals = region === 'parrot' ? [1, 2, 3] : [4, 5, 6];
    let picked = allShoals;
    if (spec.shoal < allShoals.length) {
      let sh: number[];
      [sh, rng] = shuffle(rng, allShoals);
      picked = sh.slice(0, spec.shoal);
    }
    for (const n of picked) tiles.push({ terrain: 'sea', shoal: n });
  }
  if (spec.spice > 0) {
    tiles.push({ terrain: 'spice', ability: 'swiftVoyage' });
    tiles.push({ terrain: 'spice', ability: 'fastGold' });
    tiles.push({ terrain: 'spice', ability: 'pirateBonus', pirateNumber: region === 'parrot' ? 5 : 4 });
  }
  return [tiles, rng];
}

// Number discs per region (Rulebook p. 3; 5-6 rulebook p. 1 adds green 2,5,9 and orange 3,4,10).
export const EP_REGION_DISCS: Record<EpRegion, readonly number[]> = {
  parrot: [3, 4, 5, 6, 9, 10],
  goose: [4, 5, 8, 9, 10, 11],
};
export const EP_REGION_DISCS_5_6: Record<EpRegion, readonly number[]> = {
  parrot: [3, 4, 5, 6, 9, 10, 2, 5, 9],
  goose: [4, 5, 8, 9, 10, 11, 3, 4, 10],
};

// Pirate lair tokens: 6 at 3-4p; 5-6 rulebook p. 1 adds 9 and 10 (8 tokens).
export const EP_LAIR_TOKENS: readonly number[] = [3, 4, 5, 9, 10, 11];
export const EP_LAIR_TOKENS_5_6: readonly number[] = [3, 4, 5, 9, 10, 11, 9, 10];

interface ScenarioBoardGeometry {
  rows: ReadonlyArray<{ r: number; qMin: number; qMax: number }>;
  parrot: ReadonlyArray<{ q: number; r: number }>;
  goose: ReadonlyArray<{ q: number; r: number }>;
  frameHexes: ReadonlyArray<{ q: number; r: number }>;
}

function geometryFor(scenarioId: EpScenarioId, is56: boolean): ScenarioBoardGeometry {
  if (!is56) {
    switch (scenarioId) {
      case 'landHo':
        return {
          rows: rows3_4(5),
          parrot: PARROT_LAND_HO_3_4,
          goose: reflectToGoose(PARROT_LAND_HO_3_4),
          frameHexes: [{ q: 5, r: 0 }],
        };
      case 'pirateLairs':
      case 'fishForCatan':
        return {
          rows: rows3_4(6),
          parrot: PARROT_LAIRS_FISH_3_4,
          goose: reflectToGoose(PARROT_LAIRS_FISH_3_4),
          frameHexes: [{ q: 6, r: 0 }],
        };
      case 'spicesForCatan':
        return {
          rows: rows3_4(7),
          parrot: PARROT_SPICES_3_4,
          goose: reflectToGoose(PARROT_SPICES_3_4),
          frameHexes: [{ q: 7, r: 0 }],
        };
      case 'explorersPirates':
        return {
          rows: EP_ROWS,
          parrot: EP_PARROT_POSITIONS,
          goose: EP_GOOSE_POSITIONS,
          frameHexes: EP_FRAME_HEXES,
        };
    }
  }
  // 5-6 frames (E&P 5-6 rulebook Examples 1-4): the east-most hex of the
  // middle row is the sea printed on the "A2" frame piece, as at 3-4.
  // Land Ho! isn't played at 5-6 (the rulebook says to skip it); its case
  // is here only so the switch is total.
  switch (scenarioId) {
    case 'landHo':
    case 'pirateLairs':
      return {
        rows: rows5_6(6),
        parrot: PARROT_LAIRS_5_6,
        goose: reflectToGoose(PARROT_LAIRS_5_6),
        frameHexes: [{ q: 6, r: 0 }],
      };
    case 'fishForCatan':
    case 'spicesForCatan':
      return {
        rows: rows5_6(7),
        parrot: PARROT_FISH_SPICES_5_6,
        goose: reflectToGoose(PARROT_FISH_SPICES_5_6),
        frameHexes: [{ q: 7, r: 0 }],
      };
    case 'explorersPirates':
      return {
        rows: rows5_6(8),
        parrot: EP_PARROT_POSITIONS_5_6,
        goose: EP_GOOSE_POSITIONS_5_6,
        frameHexes: [{ q: 8, r: 0 }],
      };
  }
}

export interface EpBoardSetup {
  hidden: Record<HexId, EpHiddenTile>;
  regionOf: Record<HexId, EpRegion>;
  discs: Record<EpRegion, number[]>;
  lairTokens: number[];
  councilHex: HexId;
  councilAnchors: VertexId[];
  startIsland: HexId[];
  frameHexes: HexId[];
  harborSites: VertexId[];
}

export interface EpBoardResult {
  board: BoardState;
  rngState: number;
  setup: EpBoardSetup;
}

const key = (c: { q: number; r: number }): HexId => `${c.q},${c.r}`;

export function generateExplorersPiratesBoard(
  rngState: number,
  numPlayers = 3,
  scenarioId?: string,
): EpBoardResult {
  let rng = rngState;
  const sc = getEpScenario(scenarioId);
  const is56 = numPlayers >= 5;
  const startIslandSpec = is56 ? EP_START_ISLAND_5_6 : EP_START_ISLAND;
  const fixedPasture = is56 ? EP_FIXED_PASTURE_5_6 : EP_FIXED_PASTURE;
  const startTerrains = is56 ? EP_START_TERRAINS_5_6 : EP_START_TERRAINS;
  const harborSiteHexes = is56 ? EP_HARBOR_SITE_HEXES_5_6 : EP_HARBOR_SITE_HEXES;
  const geom = geometryFor(sc.id, is56);

  const island = new Map(startIslandSpec.map((h) => [key(h), h.token]));

  // Starting island terrain: the frame's pasture, the rest as printed
  // (Land Ho!, Pirate Lairs at 3-4) or at random.
  const printed = is56 ? undefined : EP_FIXED_ISLAND_TERRAIN[sc.id];
  let terrains: Terrain[] = [];
  if (!printed) {
    const terrainPool: Terrain[] = [];
    for (const [t, n] of Object.entries(startTerrains) as Array<[Resource, number]>) {
      for (let i = 0; i < n; i++) terrainPool.push(t);
    }
    [terrains, rng] = shuffle(rng, terrainPool);
  }

  const defs: ScenarioHexDef[] = [];
  for (const row of geom.rows) {
    for (let q = row.qMin; q <= row.qMax; q++) {
      const id = key({ q, r: row.r });
      const token = island.get(id);
      if (token !== undefined) {
        const fixed = q === fixedPasture.q && row.r === fixedPasture.r;
        const terrain = fixed ? 'sheep' : printed ? printed[id]! : terrains.pop()!;
        defs.push({ q, r: row.r, terrain, token });
      } else {
        defs.push({ q, r: row.r, terrain: 'sea', token: null });
      }
    }
  }

  const hidden: Record<HexId, EpHiddenTile> = {};
  const regionOf: Record<HexId, EpRegion> = {};
  for (const [region, positions] of [
    ['parrot', geom.parrot],
    ['goose', geom.goose],
  ] as const) {
    let rawPool: RegionTile[];
    [rawPool, rng] = buildRegionPool(region, sc.id, is56, rng);
    let pool: RegionTile[];
    [pool, rng] = shuffle(rng, rawPool);
    positions.forEach((pos, i) => {
      const tile = pool[i]!;
      const id = key(pos);
      regionOf[id] = region;
      hidden[id] = {
        region,
        terrain: tile.terrain,
        ...(tile.shoal !== undefined ? { shoal: tile.shoal } : {}),
        ...(tile.ability ? { ability: tile.ability } : {}),
        ...(tile.pirateNumber !== undefined ? { pirateNumber: tile.pirateNumber } : {}),
      };
    });
  }

  const discSpec = is56 ? EP_REGION_DISCS_5_6 : EP_REGION_DISCS;
  const lairSpec = is56 ? EP_LAIR_TOKENS_5_6 : EP_LAIR_TOKENS;
  let parrotDiscs: number[];
  let gooseDiscs: number[];
  let lairTokens: number[];
  [parrotDiscs, rng] = shuffle(rng, discSpec.parrot);
  [gooseDiscs, rng] = shuffle(rng, discSpec.goose);
  [lairTokens, rng] = shuffle(rng, lairSpec);

  const councilHex = key(EP_COUNCIL);
  const assembled = assembleBoardFromDefs(defs, [], { robberHint: EP_COUNCIL }, rng);
  const board = assembled.board;
  delete board.pirateHex;

  const council = board.hexes[councilHex]!;
  const councilAnchors = sc.hasCouncil
    ? EP_COUNCIL_ANCHOR_CORNERS.map((c) => council.corners[c]!)
    : [];
  const harborSites: VertexId[] = [];
  for (const h of harborSiteHexes) {
    const corners = board.hexes[key(h)]!.corners;
    for (const c of [0, 1]) {
      const v = corners[c]!;
      if (!harborSites.includes(v)) harborSites.push(v);
    }
  }

  return {
    board,
    rngState: assembled.rngState,
    setup: {
      hidden,
      regionOf,
      discs: { parrot: parrotDiscs, goose: gooseDiscs },
      lairTokens,
      councilHex,
      councilAnchors,
      startIsland: startIslandSpec.map(key),
      frameHexes: geom.frameHexes.map(key),
      harborSites,
    },
  };
}
