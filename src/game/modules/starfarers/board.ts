// The Catan: Starfarers game board (Rulebook pp. 1-3, the "Set-up for
// beginners" picture on pp. 2-3; 5-6 rules p. 3).
//
// The board is a grid of flat-top hexes. Ships fly along the grid lines from
// intersection to intersection. A sector covers three mutually adjacent hexes
// (a "trefoil"): a planetary system (three planets), an alien outpost (its
// docking point in the centre, 5 docks around it) or an empty sector. The 4
// Catanian Colonies at the near (bottom) end are planetary systems printed on
// the board.
//
// Coordinates: axial (q, r) with the hex centre at lattice point
// (X, Y) = (3q, 2r + q), X in units of half a hex radius, Y in units of half
// a hex height. Corner k of a hex is the centre + CORNER_OFFSETS[k]. The
// positions were measured from the rulebook picture (hex radius 99.3 px at
// 4x zoom, origin = the Catanian fuel planet "4" at (0, 0)); the board's
// intersections are those inside the printed area: -5 <= X <= 29,
// -27 <= Y <= 3.
//
// Inside a sector there are no grid lines: the three edges between its own
// hexes are not flight paths, so a planetary system's (or empty sector's)
// centre is no intersection at all. An outpost's three inner edges lead to
// its docking point (Rulebook p. 7, the Merchants example: 1 → 2 → 3). A
// colony site is the intersection between two planets of a system (the
// notch of the trefoil); the two intersections next to a spaceport are its
// spaceport sites (Rulebook p. 5).

import type { Resource, SfAlienId, SfDisc, SfDiscIcon, SfHex, SfSpaceNode } from '../../types';

export type HexKey = string; // "q,r"
export type Lattice = { X: number; Y: number };

export const CORNER_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [2, 0],
  [1, 1],
  [-1, 1],
  [-2, 0],
  [-1, -1],
  [1, -1],
];

export const BOARD_BOUNDS = { minX: -5, maxX: 29, minY: -27, maxY: 3 } as const;

// Screen-ish units for the UI: hex radius 30.
const PX_X = 15; // half a hex radius
const PX_Y = 25.98; // half a hex height
const OFF_X = 6;
const OFF_Y = 28;

export function hexKey(q: number, r: number): HexKey {
  return `${q},${r}`;
}

export function hexCenter(q: number, r: number): Lattice {
  return { X: 3 * q, Y: 2 * r + q };
}

export function latticeToPx(X: number, Y: number): { x: number; y: number } {
  return { x: Math.round((X + OFF_X) * PX_X * 100) / 100, y: Math.round((Y + OFF_Y) * PX_Y * 100) / 100 };
}

export function vertexId(X: number, Y: number): string {
  return `v${X}_${Y}`;
}

/** The hexes (as "q,r") meeting at lattice vertex (X, Y). */
export function vertexHexes(X: number, Y: number): HexKey[] {
  const out: HexKey[] = [];
  for (const [dx, dy] of CORNER_OFFSETS) {
    const cx = X - dx;
    const cy = Y - dy;
    if (cx % 3 !== 0) continue;
    const q = cx / 3;
    if ((cy - q) % 2 !== 0) continue;
    out.push(hexKey(q, (cy - q) / 2));
  }
  return out.sort();
}

function parseHex(k: HexKey): [number, number] {
  const [q, r] = k.split(',').map(Number) as [number, number];
  return [q, r];
}

/** The vertex id where the three given (mutually adjacent) hexes meet. */
type RH = readonly [number, number];
export function vertexOf(a: RH, b: RH, c: RH): string {
  const want = [hexKey(...a), hexKey(...b), hexKey(...c)].sort().join('|');
  const [q, r] = a;
  const { X, Y } = hexCenter(q, r);
  for (const [dx, dy] of CORNER_OFFSETS) {
    if (vertexHexes(X + dx, Y + dy).join('|') === want) return vertexId(X + dx, Y + dy);
  }
  throw new Error(`Hexes ${want} don't meet at a corner`);
}

function inBounds(X: number, Y: number): boolean {
  return X >= BOARD_BOUNDS.minX && X <= BOARD_BOUNDS.maxX && Y >= BOARD_BOUNDS.minY && Y <= BOARD_BOUNDS.maxY;
}

// ---------------------------------------------------------------------------
// The beginner board (Rulebook pp. 2-3).
// ---------------------------------------------------------------------------

type H = [number, number];

export interface PlanetDef {
  hex: H;
  resource: Resource;
  // Face-up disc (Catanian Colonies) or the icon of a face-down disc.
  numbers?: number[];
  icon?: SfDiscIcon;
}

export interface SystemDef {
  id: string;
  name: string;
  home: boolean;
  planets: [PlanetDef, PlanetDef, PlanetDef];
}

export interface OutpostDef {
  id: SfAlienId;
  hexes: [H, H, H];
}

// Resources: carbon = wood (blue), ore = ore (red), fuel = brick (orange),
// food = wheat (green), goods = sheep (multicolour).
const CARBON: Resource = 'wood';
const ORE: Resource = 'ore';
const FUEL: Resource = 'brick';
const FOOD: Resource = 'wheat';
const GOODS: Resource = 'sheep';

/**
 * The Catanian Colonies, with the 3-4 player discs (Rulebook pp. 2-3) or the
 * 5-6 extension's recommended first-game discs (5-6 rules p. 3: α 10/11,
 * β 9/12, γ 3/4, δ 2/5 replace 11, 3/12, 3 and 2/11).
 */
export function catanianColonies(fiveSix: boolean): SystemDef[] {
  return [
    {
      id: 'home-0',
      name: 'Catanian Colony 1',
      home: true,
      planets: [
        { hex: [0, 0], resource: FUEL, numbers: fiveSix ? [10, 11] : [4] },
        { hex: [-1, 1], resource: FOOD, numbers: fiveSix ? [4] : [11] },
        { hex: [0, 1], resource: CARBON, numbers: [8] },
      ],
    },
    {
      id: 'home-1',
      name: 'Catanian Colony 2',
      home: true,
      planets: [
        { hex: [2, -1], resource: FUEL, numbers: fiveSix ? [9, 12] : [10] },
        { hex: [2, 0], resource: ORE, numbers: [8] },
        { hex: [3, -1], resource: GOODS, numbers: fiveSix ? [10] : [3, 12] },
      ],
    },
    {
      id: 'home-2',
      name: 'Catanian Colony 3',
      home: true,
      planets: [
        { hex: [5, -2], resource: ORE, numbers: [5] },
        { hex: [6, -3], resource: CARBON, numbers: fiveSix ? [3, 4] : [6] },
        { hex: [6, -2], resource: FOOD, numbers: fiveSix ? [6] : [3] },
      ],
    },
    {
      id: 'home-3',
      name: 'Catanian Colony 4',
      home: true,
      planets: [
        { hex: [8, -4], resource: GOODS, numbers: fiveSix ? [9] : [2, 11] },
        { hex: [9, -4], resource: ORE, numbers: fiveSix ? [2, 5] : [9] },
        { hex: [8, -3], resource: FUEL, numbers: [6] },
      ],
    },
  ];
}

/**
 * The 8 planetary systems of the beginner board with the icons printed on
 * their planets (the far three — S1-S3 — carry the starred icons). At 5-6
 * players the 3 new sectors replace the empty ones (5-6 rules p. 3).
 * ASSUMPTION: the 5-6 rules don't print a beginner board, so the two new
 * planetary systems go on the beginner board's lower and left empty sectors
 * and the Travelers' outpost on the middle one; their planets as on the
 * component sheet (5-6 rules p. 2), turned to fit, the plain-icon system
 * nearer to the Catanian Colonies.
 */
export function deepSpaceSystems(fiveSix: boolean): SystemDef[] {
  const sys = (id: string, n: number, planets: SystemDef['planets']): SystemDef => ({
    id,
    name: `Planetary System ${n}`,
    home: false,
    planets,
  });
  const out: SystemDef[] = [
    sys('sys-1', 1, [
      { hex: [4, -15], resource: CARBON, icon: 'squareStar' },
      { hex: [5, -15], resource: FUEL, icon: 'triangleStar' },
      { hex: [4, -14], resource: GOODS, icon: 'hexStar' },
    ]),
    sys('sys-2', 2, [
      { hex: [3, -12], resource: GOODS, icon: 'triangleStar' },
      { hex: [3, -11], resource: ORE, icon: 'hexStar' },
      { hex: [4, -12], resource: FOOD, icon: 'squareStar' },
    ]),
    sys('sys-3', 3, [
      { hex: [6, -14], resource: ORE, icon: 'hexStar' },
      { hex: [7, -14], resource: CARBON, icon: 'triangleStar' },
      { hex: [6, -13], resource: GOODS, icon: 'squareStar' },
    ]),
    sys('sys-4', 4, [
      { hex: [7, -12], resource: FUEL, icon: 'triangle' },
      { hex: [8, -12], resource: ORE, icon: 'square' },
      { hex: [8, -13], resource: FOOD, icon: 'circle' },
    ]),
    sys('sys-5', 5, [
      { hex: [2, -7], resource: ORE, icon: 'triangle' },
      { hex: [1, -6], resource: FUEL, icon: 'square' },
      { hex: [2, -6], resource: GOODS, icon: 'circle' },
    ]),
    sys('sys-6', 6, [
      { hex: [0, -4], resource: CARBON, icon: 'triangle' },
      { hex: [1, -4], resource: ORE, icon: 'circle' },
      { hex: [0, -3], resource: GOODS, icon: 'square' },
    ]),
    sys('sys-7', 7, [
      { hex: [3, -5], resource: CARBON, icon: 'square' },
      { hex: [3, -4], resource: FUEL, icon: 'circle' },
      { hex: [4, -5], resource: FOOD, icon: 'triangle' },
    ]),
    sys('sys-8', 8, [
      { hex: [8, -8], resource: CARBON, icon: 'circle' },
      { hex: [7, -7], resource: FOOD, icon: 'square' },
      { hex: [8, -7], resource: GOODS, icon: 'triangle' },
    ]),
  ];
  if (fiveSix) {
    out.push(
      sys('sys-9', 9, [
        { hex: [4, -7], resource: ORE, icon: 'square' },
        { hex: [5, -8], resource: FUEL, icon: 'triangle' },
        { hex: [5, -7], resource: CARBON, icon: 'circle' },
      ]),
      sys('sys-10', 10, [
        { hex: [0, -10], resource: FUEL, icon: 'hexStar' },
        { hex: [1, -11], resource: GOODS, icon: 'squareStar' },
        { hex: [1, -10], resource: FOOD, icon: 'triangleStar' },
      ]),
    );
  }
  return out;
}

/**
 * The alien outposts. The Merchants' outpost is the one in the rulebook's
 * trade-station example (p. 7), the Green Folk's the green one. The
 * rulebook doesn't name the other two; the New Encounters set-up pictures
 * do: the blue-white one (top right) is the Diplomats' (New Encounters p. 6),
 * the red one (top left) the Scientists' (New Encounters p. 22).
 */
export function outpostDefs(fiveSix: boolean): OutpostDef[] {
  const out: OutpostDef[] = [
    { id: 'scientists', hexes: [[0, -13], [0, -12], [1, -13]] },
    { id: 'diplomats', hexes: [[7, -16], [8, -17], [8, -16]] },
    { id: 'greenFolk', hexes: [[0, -8], [0, -7], [1, -8]] },
    { id: 'merchants', hexes: [[7, -10], [7, -9], [8, -10]] },
  ];
  if (fiveSix) out.push({ id: 'travelers', hexes: [[4, -10], [5, -11], [5, -10]] });
  return out;
}

/** The empty sectors of the beginner board (3-4 players only). */
export function emptySectors(fiveSix: boolean): Array<[H, H, H]> {
  if (fiveSix) return [];
  return [
    [[0, -10], [1, -11], [1, -10]],
    [[4, -10], [5, -11], [5, -10]],
    [[4, -7], [5, -8], [5, -7]],
  ];
}

/**
 * The beginner set-up's starting pieces for the 4 colours (Rulebook pp. 2-3),
 * each as hex triples: 2 colonies, the spaceport and the colony ship on one
 * of its spaceport sites. At 3 players the unused colour's colonies and
 * spaceport only block their sites.
 */
export interface BeginnerSlot {
  color: 'white' | 'red' | 'yellow' | 'blue';
  colonies: Array<[H, H, H]>;
  spaceport: [H, H, H];
  ship: [H, H, H];
}

export const BEGINNER_START: BeginnerSlot[] = [
  {
    color: 'white',
    colonies: [
      [[0, 0], [-1, 1], [-1, 0]],
      [[2, 0], [3, -1], [3, 0]],
    ],
    spaceport: [[6, -3], [5, -3], [5, -2]],
    ship: [[6, -3], [5, -3], [6, -4]],
  },
  {
    color: 'red',
    colonies: [
      [[-1, 1], [0, 1], [-1, 2]],
      [[9, -4], [8, -3], [9, -3]],
    ],
    spaceport: [[2, -1], [3, -1], [3, -2]],
    ship: [[3, -1], [3, -2], [4, -2]],
  },
  {
    color: 'yellow',
    colonies: [
      [[5, -2], [6, -2], [5, -1]],
      [[8, -4], [8, -3], [7, -3]],
    ],
    spaceport: [[0, 0], [0, 1], [1, 0]],
    ship: [[0, 0], [1, 0], [1, -1]],
  },
  {
    color: 'blue',
    colonies: [
      [[2, -1], [2, 0], [1, 0]],
      [[6, -3], [6, -2], [7, -3]],
    ],
    spaceport: [[8, -4], [9, -4], [9, -5]],
    ship: [[8, -4], [8, -5], [9, -5]],
  },
];

// ---------------------------------------------------------------------------
// Face-down number discs.
// ---------------------------------------------------------------------------

/**
 * The face-down discs by icon. ASSUMPTION: the rulebook lists the components
 * in its Almanac, which isn't in docs/. Known: 5 special tokens (pirate bases
 * and ice planets, p. 3), a "4" pirate base among the plain circle discs and
 * a 5 and a 3 among the plain square / triangle ones (pp. 7-8), the 5-6
 * extension's six discs (5-6 rules p. 2: plain triangle 3, square 8, circle
 * a "2" artifact; starred triangle 4, square 12, hexagon a "3" artifact).
 * The rest is our choice: 19 production numbers symmetric around 7 (one 2,
 * two of everything else), pirate bases 4 / 5 / 6 and ice planets 3 / 4, the
 * harder ones under the far (starred) sectors.
 */
export function discPool(fiveSix: boolean): Record<SfDiscIcon, SfDisc[]> {
  const n = (x: number): SfDisc => ({ kind: 'number', numbers: [x] });
  const pool: Record<SfDiscIcon, SfDisc[]> = {
    triangle: [n(3), n(6), n(9), n(11), { kind: 'ice', req: 3 }],
    square: [n(2), n(4), n(5), n(8), n(10)],
    circle: [n(5), n(6), n(8), n(10), { kind: 'pirate', req: 4 }],
    triangleStar: [n(4), n(12), { kind: 'pirate', req: 6 }],
    squareStar: [n(3), n(11), { kind: 'ice', req: 4 }],
    hexStar: [n(9), n(12), { kind: 'pirate', req: 5 }],
  };
  if (fiveSix) {
    pool.triangle.push(n(3));
    pool.square.push(n(8));
    pool.circle.push({ kind: 'artifact', req: 2 });
    pool.triangleStar.push(n(4));
    pool.squareStar.push(n(12));
    pool.hexStar.push({ kind: 'artifact', req: 3 });
  }
  return pool;
}

/**
 * The reserve number discs, placed on a planet freed from its special token.
 * Known: a "3" (Rulebook p. 8) and the 5-6 extension's 5 and 10.
 * ASSUMPTION: the other four base discs.
 */
export function reserveDiscPool(fiveSix: boolean): number[] {
  return fiveSix ? [3, 4, 6, 9, 11, 5, 10] : [3, 4, 6, 9, 11];
}

// ---------------------------------------------------------------------------
// Graph building.
// ---------------------------------------------------------------------------

export interface BuiltBoard {
  hexes: Record<string, SfHex>;
  nodes: Record<string, SfSpaceNode>;
  // Sector of each sector hex.
  sectorOf: Record<HexKey, { kind: 'system' | 'outpost' | 'empty'; id: string }>;
  // Centre vertex of each sector (lattice), by sector id.
  centers: Record<string, string>;
}

export function buildBoardGraph(
  systems: SystemDef[],
  outposts: OutpostDef[],
  empties: Array<[H, H, H]>,
): BuiltBoard {
  const sectorOf: BuiltBoard['sectorOf'] = {};
  for (const s of systems) for (const p of s.planets) sectorOf[hexKey(...p.hex)] = { kind: 'system', id: s.id };
  for (const o of outposts) for (const h of o.hexes) sectorOf[hexKey(...h)] = { kind: 'outpost', id: o.id };
  empties.forEach((e, i) => {
    for (const h of e) sectorOf[hexKey(...h)] = { kind: 'empty', id: `empty-${i + 1}` };
  });

  // Hexes to draw: every hex touching the printed area.
  const hexes: Record<string, SfHex> = {};
  for (let q = -2; q <= 10; q++) {
    for (let r = -22; r <= 4; r++) {
      const { X, Y } = hexCenter(q, r);
      if (X < BOARD_BOUNDS.minX - 2 || X > BOARD_BOUNDS.maxX + 2) continue;
      if (Y < BOARD_BOUNDS.minY - 1 || Y > BOARD_BOUNDS.maxY + 1) continue;
      const id = hexKey(q, r);
      const px = latticeToPx(X, Y);
      hexes[id] = { id, q, r, x: px.x, y: px.y, ...(sectorOf[id] ? { sector: sectorOf[id] } : {}) };
    }
  }

  // Intersections.
  const vertexHexMap = new Map<string, HexKey[]>();
  const vertexPos = new Map<string, Lattice>();
  for (let q = -3; q <= 11; q++) {
    for (let r = -24; r <= 6; r++) {
      const c = hexCenter(q, r);
      for (const [dx, dy] of CORNER_OFFSETS) {
        const X = c.X + dx;
        const Y = c.Y + dy;
        if (!inBounds(X, Y)) continue;
        const id = vertexId(X, Y);
        if (!vertexHexMap.has(id)) {
          vertexHexMap.set(id, vertexHexes(X, Y));
          vertexPos.set(id, { X, Y });
        }
      }
    }
  }

  const centers: Record<string, string> = {};
  const adj = new Map<string, Set<string>>();
  const link = (a: string, b: string) => {
    if (!adj.has(a)) adj.set(a, new Set());
    if (!adj.has(b)) adj.set(b, new Set());
    adj.get(a)!.add(b);
    adj.get(b)!.add(a);
  };
  for (const [id, pos] of vertexPos) {
    const hs = vertexHexMap.get(id)!;
    const secs = hs.map((h) => sectorOf[h]?.id ?? null);
    if (secs[0] && secs[0] === secs[1] && secs[1] === secs[2]) centers[secs[0]] = id;
    // Edges to the neighbouring corners (each edge shared by 2 of this corner's hexes).
    for (const [dx, dy] of NEIGHBOR_STEPS) {
      const X = pos.X + dx;
      const Y = pos.Y + dy;
      const other = vertexId(X, Y);
      if (!vertexPos.has(other)) continue;
      const shared = hs.filter((h) => vertexHexMap.get(other)!.includes(h));
      if (shared.length !== 2) continue;
      const sa = sectorOf[shared[0]!];
      const sb = sectorOf[shared[1]!];
      // An edge inside a sector is a flight path only in an outpost (to its
      // docking point).
      if (sa && sb && sa.id === sb.id && sa.kind !== 'outpost') continue;
      link(id, other);
    }
  }

  const nodes: Record<string, SfSpaceNode> = {};
  for (const [id, pos] of vertexPos) {
    const nbs = adj.get(id);
    if (!nbs || nbs.size === 0) continue;
    const hs = vertexHexMap.get(id)!;
    const sys = hs.map((h) => sectorOf[h]).filter((s) => s?.kind === 'system');
    const isSite = sys.length === 2 && sys[0]!.id === sys[1]!.id;
    const isDock = Object.entries(centers).some(([sid, v]) => v === id && outposts.some((o) => o.id === sid));
    const px = latticeToPx(pos.X, pos.Y);
    nodes[id] = {
      id,
      x: px.x,
      y: px.y,
      neighbors: [...nbs].sort(),
      kind: isDock ? 'dock' : isSite ? 'colonySite' : 'space',
      hexIds: hs,
    };
  }
  return { hexes, nodes, sectorOf, centers };
}

// The 3 directions from a corner to its neighbouring corners differ by
// parity; trying all 6 neighbour offsets and keeping the ones that share an
// edge (2 hexes) is simplest.
const NEIGHBOR_STEPS: ReadonlyArray<readonly [number, number]> = [
  [1, 1],
  [-1, 1],
  [1, -1],
  [-1, -1],
  [2, 0],
  [-2, 0],
];

export { parseHex };
