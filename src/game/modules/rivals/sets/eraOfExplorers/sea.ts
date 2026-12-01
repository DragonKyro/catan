import type { PlayerId, RivalsPrincipality, RivalsResource, RivalsState } from '../../../../types';
import type { RivalsPointKind } from '../types';

// The Era of Explorers' sea area (Age of Enlightenment pp. 7-10, 13-15):
// the per-player state, the sea cards' levels and the geometry. Pure data
// helpers — they import only types, so cards.ts (read by the registry) may
// use them without an import cycle. The engine is rules.ts.
//
// Each player's sea area: the Explorer Harbor at the left end of their
// principality (it replaces the road there), and beside it a grid of face-
// down sea cards, 3 rows × 3 columns (the Duel: 3 × 2). Cells are numbered
// row by row; column 0 is the one beside the harbor, and the harbor faces
// the middle row. The distance from the harbor (p. 9's diagram) is
// col + 1 + |row − 1|: 1 for the card in front of it, up to 4.
//
// A face-down card's id is hidden information: only the engine reads it.
// The UI shows a back; the AI (src/ai/rivals/sets/eraOfExplorers.ts) never
// looks, except at the cells its owner has looked at (Cartographer,
// `peeked`).

export const EXPLORERS = 'eraOfExplorers' as const;

export type SeaCardKind = 'island' | 'pirate' | 'shipwreck';

export interface SeaCardMeta {
  kind: SeaCardKind;
  // The symbols the card shows at levels 1..3 (index 0 = level 1): its
  // points while it lies at that level (an island's commerce / skill /
  // strength / progress, and 1 VP at level 3). Read from the card pictures
  // (p. 14): level 1 = the left edge, 2 = the top, 3 = the right.
  levelPoints?: ReadonlyArray<Partial<Record<RivalsPointKind, number>>>;
  // Resources of choice taken on reaching levels 1..3 (a pirate's bounty,
  // the Forgotten Tribe's treasure: the "any resource" symbols).
  levelBounty?: readonly number[];
  // An island mission: pay 2 of this resource to rotate the card.
  missionPay?: RivalsResource;
  // A pirate: fighting strength and the demand (gold, or resources of choice).
  pirate?: { strength: number; gold?: number; resources?: number };
}

export const SEA_CARD_META: Record<string, SeaCardMeta> = {
  islandOfTheBards: {
    kind: 'island',
    levelPoints: [{ skill: 2 }, { commerce: 1, skill: 2 }, { vp: 1, commerce: 1, skill: 2 }],
    missionPay: 'wheat',
  },
  // ASSUMPTION: the Forgotten Tribe's "any resource" symbols (2 at level 1,
  // 2 at level 2) are a treasure taken when the card turns to that level,
  // like a pirate's bounty; level 3 shows 1 VP.
  islandOfTheForgottenTribe: {
    kind: 'island',
    levelPoints: [{}, {}, { vp: 1 }],
    levelBounty: [2, 2, 0],
  },
  islandOfTheMerchants: {
    kind: 'island',
    levelPoints: [{ commerce: 1 }, { commerce: 2 }, { vp: 1, commerce: 2 }],
    missionPay: 'sheep',
  },
  islandOfTheScholars: {
    kind: 'island',
    levelPoints: [{ strength: 1 }, { progress: 1, strength: 1 }, { vp: 1, progress: 1, strength: 1 }],
    missionPay: 'wood',
  },
  cimmarone: { kind: 'pirate', levelPoints: [{}, {}, { vp: 1 }], levelBounty: [1, 2, 0], pirate: { strength: 6, gold: 1 } },
  jean: { kind: 'pirate', levelPoints: [{}, {}, { vp: 1 }], levelBounty: [1, 2, 0], pirate: { strength: 8, resources: 2 } },
  haidaoChang: { kind: 'pirate', levelPoints: [{}, {}, { vp: 1 }], levelBounty: [1, 2, 0], pirate: { strength: 5, gold: 1 } },
  shipwreck: { kind: 'shipwreck' },
};

export const ISLAND_IDS = ['islandOfTheBards', 'islandOfTheForgottenTribe', 'islandOfTheMerchants', 'islandOfTheScholars'] as const;
export const PIRATE_IDS = ['cimmarone', 'jean', 'haidaoChang'] as const;
// The islands whose discovery advantage the Ambassador repeats.
export const AMBASSADOR_ISLANDS = ['islandOfTheBards', 'islandOfTheScholars', 'islandOfTheMerchants'] as const;

// Each player's 9 sea cards (besides the Explorer Harbor). The Duel uses the
// 6 without a half moon (p. 12: "6 sea cards in 2 columns of 3").
// ASSUMPTION: the pictures show the half moon on the Island of the Bards and
// Haidao Chang; one of the 2 Shipwrecks must carry the third.
export const SEA_SET: ReadonlyArray<{ cardId: string; halfMoon?: boolean }> = [
  { cardId: 'islandOfTheBards', halfMoon: true },
  { cardId: 'islandOfTheForgottenTribe' },
  { cardId: 'islandOfTheMerchants' },
  { cardId: 'islandOfTheScholars' },
  { cardId: 'cimmarone' },
  { cardId: 'jean' },
  { cardId: 'haidaoChang', halfMoon: true },
  { cardId: 'shipwreck' },
  { cardId: 'shipwreck', halfMoon: true },
];

export const SHIP_COST: Partial<Record<RivalsResource, number>> = { wood: 1, sheep: 1 };
export const SHIP_COUNT = 3;
export const SEA_ROWS = 3;

// ---------------------------------------------------------------------------
// Per-player state (`principality.ext.eraOfExplorers`)
// ---------------------------------------------------------------------------

export interface ExplorersCell {
  cardId: string;
  faceUp: boolean;
  // 0 when discovered; each successful mission rotates it 90° (max 3).
  level: number;
}

export interface ExplorersShip {
  // Standing upright (built). A lost ship lies on its side until rebuilt.
  built: boolean;
  // The sea card it's on this turn (it marks that card as used); null = in
  // the Explorer Harbor.
  at: number | null;
  // Lost this turn (it stays on its card until the turn ends; rebuilt on a
  // later turn).
  sunk?: boolean;
  // Used this turn but back in the harbor (the Forgotten Tribe's discovery).
  spent?: boolean;
}

export interface ExplorersTurn {
  discoveries: number;
  // Extra discoveries allowed this turn (the Astronomer).
  extra: number;
  // Sea cards an action was performed with this turn.
  acted: number[];
  // Sea cards discovered this turn (no mission to them until a later turn).
  found: number[];
}

export interface ExplorersPlayer {
  cols: number;
  sea: ExplorersCell[];
  ships: ExplorersShip[];
  // Face-down cells the owner has looked at (Cartographer): the owner knows
  // these cards; nobody else does.
  peeked?: number[];
  turn?: ExplorersTurn;
}

export function explorersOf(p: RivalsPrincipality | undefined): ExplorersPlayer | undefined {
  return p?.ext?.[EXPLORERS] as ExplorersPlayer | undefined;
}

export function withExplorers(p: RivalsPrincipality, x: ExplorersPlayer): RivalsPrincipality {
  return { ...p, ext: { ...p.ext, [EXPLORERS]: x } };
}

export function turnOf(x: ExplorersPlayer): ExplorersTurn {
  return x.turn ?? { discoveries: 0, extra: 0, acted: [], found: [] };
}

export function cellRow(x: ExplorersPlayer, cell: number): number {
  return Math.floor(cell / x.cols);
}

export function cellCol(x: ExplorersPlayer, cell: number): number {
  return cell % x.cols;
}

// Movement points needed to reach a cell from the Explorer Harbor.
export function cellDistance(x: ExplorersPlayer, cell: number): number {
  return cellCol(x, cell) + 1 + Math.abs(cellRow(x, cell) - 1);
}

export function discoveredCount(x: ExplorersPlayer | undefined): number {
  return x ? x.sea.filter((c) => c.faceUp).length : 0;
}

// What a face-up card shows at its level (nothing at level 0).
export function cellPoints(c: ExplorersCell, kind: RivalsPointKind): number {
  if (!c.faceUp || c.level <= 0) return 0;
  return SEA_CARD_META[c.cardId]?.levelPoints?.[c.level - 1]?.[kind] ?? 0;
}

export function seaPoints(p: RivalsPrincipality, kind: RivalsPointKind): number {
  const x = explorersOf(p);
  if (!x) return 0;
  let n = 0;
  for (const c of x.sea) n += cellPoints(c, kind);
  return n;
}

export function seaVp(r: RivalsState, pid: PlayerId): number {
  return seaPoints(r.principalities[pid]!, 'vp');
}

export function isIsland(cardId: string): boolean {
  return SEA_CARD_META[cardId]?.kind === 'island';
}

export function isPirate(cardId: string): boolean {
  return SEA_CARD_META[cardId]?.kind === 'pirate';
}

// Islands at level 1+ (Friendship Between Peoples), at level 3 (Explorer
// Metropolis).
export function islandsAtLeast(x: ExplorersPlayer | undefined, level: number): number {
  return x ? x.sea.filter((c) => c.faceUp && isIsland(c.cardId) && c.level >= level).length : 0;
}

// A fresh sea area: `cards` in the given (shuffled) order, face down.
export function newExplorersPlayer(cards: readonly string[], cols: number): ExplorersPlayer {
  return {
    cols,
    sea: cards.map((cardId) => ({ cardId, faceUp: false, level: 0 })),
    ships: Array.from({ length: SHIP_COUNT }, (_, i) => ({ built: i === 0, at: null })),
  };
}
