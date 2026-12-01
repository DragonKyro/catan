import type {
  CommodityGood,
  CommodityLocationId,
  ResourceBank,
  TbDevCard,
} from '../../../types';

// The "Traders & Barbarians" scenario (2025 rulebook pp. 20-24).

export const TB_SCENARIO_DEFAULT_VP = 13;

// "Each player takes 5 gold."
export const TB_START_GOLD = 5;

// The scenario's 25 development cards at 3-4 players; 5-6 players shuffle
// in 12 more (T&B 5-6 rulebook p. 10), 37 in all. ASSUMPTION: the 5-6
// rulebook only shows the 12 cards' backs, not what they are; we use
// 6 Knight, 3 Road Building and 3 Swift Journey (no extra VP cards).
export const TB_DECK_COUNTS: Record<TbDevCard, number> = {
  knight: 16,
  roadBuilding: 3,
  swiftJourney: 3,
  victoryPoint: 3,
};

export const TB_DECK_COUNTS_5_6: Record<TbDevCard, number> = {
  knight: 22,
  roadBuilding: 6,
  swiftJourney: 6,
  victoryPoint: 3,
};

export function tbDeckCountsFor(numPlayers: number): Record<TbDevCard, number> {
  return numPlayers >= 5 ? TB_DECK_COUNTS_5_6 : TB_DECK_COUNTS;
}

// What each location buys and the tokens stacked next to it ("The castle
// needs marble and glass. It provides tools and sand." etc.). 3-4 players
// use 12 tokens per stack (36 total); 5-6 players add 6 per stack (3 of each
// back = 18 per stack, 54 total), shared across all hexes of that type.
export const TB_LOCATION_NEEDS: Record<CommodityLocationId, CommodityGood[]> = {
  quarry: ['tools'],
  castle: ['marble', 'glass'],
  glassworks: ['sand'],
};
export const TB_LOCATION_STACK: Record<CommodityLocationId, Partial<Record<CommodityGood, number>>> = {
  quarry: { sand: 6, marble: 6 },
  castle: { tools: 6, sand: 6 },
  glassworks: { glass: 6, tools: 6 },
};
export const TB_LOCATION_STACK_5_6: Record<CommodityLocationId, Partial<Record<CommodityGood, number>>> = {
  quarry: { sand: 9, marble: 9 },
  castle: { tools: 9, sand: 9 },
  glassworks: { glass: 9, tools: 9 },
};
export function tbLocationStackFor(
  numPlayers: number,
): Record<CommodityLocationId, Partial<Record<CommodityGood, number>>> {
  return numPlayers >= 5 ? TB_LOCATION_STACK_5_6 : TB_LOCATION_STACK;
}

// Where each good is delivered.
export const TB_GOOD_DESTINATION: Record<CommodityGood, CommodityLocationId> = {
  tools: 'quarry',
  marble: 'castle',
  glass: 'castle',
  sand: 'glassworks',
};

// The wagon board, one column per level (1..5): movement points, the
// lowest die face that drives a barbarian off (null = can't try), and the
// gold a delivery pays.
export interface TbWagonLevel {
  mp: number;
  driveOffMin: number | null;
  deliveryGold: number;
}
export const TB_WAGON_LEVELS: TbWagonLevel[] = [
  { mp: 4, driveOffMin: null, deliveryGold: 1 },
  { mp: 5, driveOffMin: 6, deliveryGold: 2 },
  { mp: 6, driveOffMin: 5, deliveryGold: 3 },
  { mp: 7, driveOffMin: 4, deliveryGold: 4 },
  { mp: 7, driveOffMin: 3, deliveryGold: 5 },
];
export const TB_MAX_WAGON_LEVEL = TB_WAGON_LEVELS.length;
// "If you upgrade your wagon four times, you receive 1 VP."
export const TB_FULL_UPGRADE_VP = 1;

// Upgrade costs, indexed by the CURRENT level (1→2 at index 1, …, 4→5 at 4).
export const TB_WAGON_UPGRADE_COSTS: Record<number, Partial<ResourceBank>> = {
  1: { wood: 1, sheep: 1, ore: 1 },
  2: { wood: 1, sheep: 1, ore: 1 },
  3: { wood: 2, sheep: 1, ore: 1 },
  4: { wood: 2, sheep: 1, ore: 1 },
};

// Movement point costs per edge.
export const TB_MP_NO_ROAD = 2;
export const TB_MP_ROAD = 1;
export const TB_MP_BARBARIAN = 2;
// Gold paid to the owner of a rival's road the wagon moves along.
export const TB_TOLL_GOLD = 1;

// "Spend 1 wheat to increase your MPs by two." Once per "Move your wagon"
// action (see wagon.ts for the once-per-turn / 2×-per-turn reading).
export const TB_BOOST_COST: Partial<ResourceBank> = { wheat: 1 };
export const TB_BOOST_MP = 2;
