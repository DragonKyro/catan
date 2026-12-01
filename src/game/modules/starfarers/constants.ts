import type {
  Resource,
  SfAlienId,
  StarfarersScenarioId,
} from '../../types';

export const STARFARERS_EXPANSION_ID = 'starfarers';
export const DEFAULT_STARFARERS_SCENARIO_ID: StarfarersScenarioId = 'starfarers';

// Mapping between Catan's 5 Resource keys and Catan: Starfarers' 5 resources:
//   wood  -> Carbon (blue planets)
//   ore   -> Ore (red planets)
//   brick -> Fuel (orange planets)
//   wheat -> Food (green planets)
//   sheep -> Goods (multicolor planets; traded 2:1 with the supply!)
export const SF_RESOURCE_LABELS: Record<Resource, string> = {
  wood: 'Carbon',
  ore: 'Ore',
  brick: 'Fuel',
  wheat: 'Food',
  sheep: 'Goods',
};

export const SF_RESOURCE_ICONS: Record<Resource, string> = {
  wood: '🔷',
  ore: '🔴',
  brick: '🟠',
  wheat: '🟢',
  sheep: '🟣',
};

export interface StarfarersScenario {
  id: StarfarersScenarioId;
  name: string;
  description: string;
  minPlayers: number;
  maxPlayers: number;
  defaultVpToWin: number;
}

export const STARFARERS_SCENARIO_LIST: readonly StarfarersScenario[] = [
  {
    id: 'starfarers',
    name: 'Starfarers (Base & 5-6p)',
    description:
      'Explore planetary systems and alien outposts beyond the Catanian Colonies, upgrade your mothership with boosters, cannons and freight pods, defeat pirate bases, terraform ice planets and earn alien friendships. 3-4 players or 5-6 players (with Pilot 1 & Pilot 2 paired turns, The Travelers and Artifacts). 15 VP wins.',
    minPlayers: 3,
    maxPlayers: 6,
    defaultVpToWin: 15,
  },
  {
    id: 'hogKahm',
    name: 'New Encounters 1: The Pirate Hog Kahm',
    description:
      'Hunt the space pirate Hog Kahm (New Encounters, 3-4 players). Build a corvette (mission ship: 1 ore + 1 fuel + 1 carbon, +2 speed), pick up escape pods at the asteroid, at defeated pirate bases and next to your colonies, and deliver them to the Diplomats for upgrades or fame. Each full location card leads to Hog Kahm’s base: attack it with your cannons and reinforcements for fame before he flees. 17 VP wins.',
    minPlayers: 3,
    maxPlayers: 4,
    defaultVpToWin: 17,
  },
  {
    id: 'spaceAmoebas',
    name: 'New Encounters 2: The Space Amoebas',
    description:
      'Two space amoebas wander the sector on every production roll (New Encounters, 3-4 players), destroying ships, colonies, shipyards and trade stations. Build drone ships (mission ship: 1 ore + 1 fuel, +2 speed) and scan the amoebas from 1-3 intersections away for the research cards’ upgrades and fame until they are fully researched. 17 VP wins.',
    minPlayers: 3,
    maxPlayers: 4,
    defaultVpToWin: 17,
  },
  {
    id: 'lostPeople',
    name: 'New Encounters 3: The Lost People',
    description:
      'Recover the Lost People’s artifacts (New Encounters, 3-4 players): a research vessel (mission ship: 1 ore + 1 fuel + 1 carbon, +2 speed) carries one at a time from the planets to the Scientists. Friendship cards × stored artifacts move you along the research track to its rewards; the first to space 12 finds the Lost People’s outpost. Friendship markers are worth 1 VP. 17 VP wins.',
    minPlayers: 3,
    maxPlayers: 4,
    defaultVpToWin: 17,
  },
  {
    id: 'starfarersDuel',
    name: 'Starfarers Duel (2-Player Game)',
    description:
      'The standalone 2-player Starfarers starship game: manage your starship’s resource and tech dials, explore 4 space sector stacks during your Flight phase, fight pirates, complete Galactic Council missions, and upgrade starship modules to Level 2. 10 VP wins.',
    minPlayers: 2,
    maxPlayers: 2,
    defaultVpToWin: 10,
  },
];

export const STARFARERS_SCENARIOS: Record<StarfarersScenarioId, StarfarersScenario> = Object.fromEntries(
  STARFARERS_SCENARIO_LIST.map((s) => [s.id, s]),
) as Record<StarfarersScenarioId, StarfarersScenario>;

export const STARFARERS_SCENARIO_ORDER: { id: StarfarersScenarioId; label: string }[] =
  STARFARERS_SCENARIO_LIST.map((s) => ({ id: s.id, label: s.name }));

export function getStarfarersScenario(id?: string): StarfarersScenario {
  const key = (id ?? DEFAULT_STARFARERS_SCENARIO_ID) as StarfarersScenarioId;
  const s = STARFARERS_SCENARIOS[key];
  if (!s) throw new Error(`Unknown Starfarers scenario: ${id}`);
  return s;
}

// Building costs in Catan: Starfarers (Rulebook pp. 5-6; New Encounters pp. 7, 15, 23).
// Carbon = wood, Ore = ore, Fuel = brick, Food = wheat, Goods = sheep.
export const SF_COSTS = {
  spaceport: { wood: 3, wheat: 2 },
  colonyShip: { ore: 1, brick: 1, wood: 1, wheat: 1 },
  tradeShip: { ore: 1, brick: 1, sheep: 2 },
  corvette: { ore: 1, brick: 1, wood: 1 },
  droneShip: { ore: 1, brick: 1 },
  researchVessel: { ore: 1, brick: 1, wood: 1 },
  booster: { brick: 2 },
  cannon: { wood: 2 },
  freightPod: { ore: 2 },
} as const;

export const SF_MAX_COLONIES = 9;
export const SF_MAX_SPACEPORTS = 3;
export const SF_MAX_SHIPS = 3;
export const SF_MAX_STATIONS = 7;
export const SF_MAX_BOOSTERS = 6;
export const SF_MAX_CANNONS = 6;
export const SF_MAX_FREIGHT_PODS = 5;

export const SF_ALIEN_NAMES: Record<SfAlienId, string> = {
  merchants: 'The Merchants',
  greenFolk: 'The Green Folk',
  scientists: 'The Scientists',
  diplomats: 'The Diplomats',
  travelers: 'The Travelers',
  lostPeople: 'The Lost People',
};

// The 5 balls inside each player's mothership (Rulebook pp. 3, 6; the 5-6
// box's spare balls — 5 yellow, 3 red, 3 blue, 3 black for 2 motherships + 1
// spare of each — confirm the mix): 2 yellow (2), 1 red (3), 1 blue (1),
// 1 black (0 = encounter, base speed 3). Two non-black balls give 3-5.
export const SF_MOTHERSHIP_BALLS: readonly number[] = [2, 2, 3, 1, 0];
export const SF_BLACK_BALL = 0;
export const SF_ENCOUNTER_BASE_SPEED = 3;

// The upgrades tray (Rulebook p. 4: 20 freight pods, 24 cannons, 24 boosters,
// 40 fame medal pieces; the 5-6 extension adds 8 of each upgrade and 20 fame
// medal pieces). An item the tray has run out of can't be built or won.
export const SF_UPGRADE_TRAY = { freightPod: 20, cannon: 24, booster: 24 } as const;
export const SF_UPGRADE_TRAY_5_6_EXTRA = 8;
export const SF_FAME_TRAY = 40;
export const SF_FAME_TRAY_5_6_EXTRA = 20;

// The reserve pile (Rulebook p. 3: 8 cards of each resource, rebuilt the same
// way when it runs out; 5-6 rules pp. 4, 6: 12 of each, rebuilt with 10).
export const SF_RESERVE_PER_RESOURCE = 8;
export const SF_RESERVE_PER_RESOURCE_5_6 = 12;
export const SF_RESERVE_REFILL_5_6 = 10;

// Cards from the reserve pile on your turn by victory points (Rulebook p. 4):
// 4-7 VP: 2, 8-9 VP: 1, 10+: none.
export function sfReserveAllowance(vp: number): number {
  if (vp >= 10) return 0;
  if (vp >= 8) return 1;
  return 2;
}

// A 7: players with more than 7 resource cards discard half, rounded down.
export const SF_DISCARD_LIMIT = 7;
// Docks around an outpost (Rulebook p. 7).
export const SF_OUTPOST_DOCKS = 5;

// The Starfarers Duel's components (sector cards, missions, costs, modules)
// are in duelData.ts — not re-exported here, so the menus and createGame
// (which read this file) don't load them.
