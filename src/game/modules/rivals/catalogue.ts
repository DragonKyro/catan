import type {
  RivalsEventDieFace,
  RivalsResource,
  RivalsScenarioId,
  RivalsThemeSet,
} from '../../types';

// The Rivals for Catan (2020 4th Edition Rulebook, `docs/catan rivals.pdf`):
// scenarios, starting principalities, center cards, draw-stack cards and
// event cards across the Basic Set and the three Theme Sets (The Era of
// Gold, The Era of Turmoil, The Era of Progress).

export const RIVALS_EXPANSION_ID = 'rivals';
export const DEFAULT_RIVALS_SCENARIO_ID: RivalsScenarioId = 'introductory';

export const RIVALS_MIN_PLAYERS = 2;
export const RIVALS_MAX_PLAYERS = 2;

export interface RivalsScenario {
  id: RivalsScenarioId;
  name: string;
  description: string;
  defaultVpToWin: number;
  themeSets: readonly RivalsThemeSet[];
  faceUpCardId?: string;
}

export const RIVALS_SCENARIO_LIST: readonly RivalsScenario[] = [
  {
    id: 'introductory',
    name: 'The First Catanians (Introductory)',
    description:
      'The introductory game using the Basic Set (4 draw stacks of 9 cards): build roads, settlements and cities, place buildings, heroes and trade ships, and compete for the Strength and Trade Advantages. 7 VP wins.',
    defaultVpToWin: 7,
    themeSets: [],
  },
  {
    id: 'eraOfGold',
    name: 'The Era of Gold',
    description:
      'Theme Game 1: intensifies the struggle for the Trade Advantage and gold with the face-up Merchant Guilds, Gold Cache, Mint, Harbor, Salt Silo, Moneylender, Pirate Ships and attack actions. 12 VP wins.',
    defaultVpToWin: 12,
    themeSets: ['eraOfGold'],
    faceUpCardId: 'merchantGuild',
  },
  {
    id: 'eraOfTurmoil',
    name: 'The Era of Turmoil',
    description:
      'Theme Game 2: adds aggressive action cards (Archer, Arsonist, Traitor, Voyage of Plunder) enabled by the face-up Hedge Taverns, plus defensive heroes, Lookout Tower, Fire Brigade, Chapel and Large Festival Hall. 12 VP wins.',
    defaultVpToWin: 12,
    themeSets: ['eraOfTurmoil'],
    faceUpCardId: 'hedgeTavern',
  },
  {
    id: 'eraOfProgress',
    name: 'The Era of Progress',
    description:
      'Theme Game 3: constructive city development with the face-up Universities, Bath Houses, Pharmacies, Libraries, Building Crane, Town Hall, Parliament and Chief Cannoneers. 12 VP wins.',
    defaultVpToWin: 12,
    themeSets: ['eraOfProgress'],
    faceUpCardId: 'university',
  },
  {
    id: 'duelOfThePrinces',
    name: 'The Duel of the Princes',
    description:
      'The combined game using the Basic Set and all three Theme Sets (with half-moon cards filtered per rulebook p. 17). First to 13 VP wins.',
    defaultVpToWin: 13,
    themeSets: ['eraOfGold', 'eraOfTurmoil', 'eraOfProgress'],
  },
];

export const RIVALS_SCENARIOS: Record<RivalsScenarioId, RivalsScenario> = Object.fromEntries(
  RIVALS_SCENARIO_LIST.map((s) => [s.id, s]),
) as Record<RivalsScenarioId, RivalsScenario>;

export const RIVALS_SCENARIO_ORDER: { id: RivalsScenarioId; label: string }[] =
  RIVALS_SCENARIO_LIST.map((s) => ({ id: s.id, label: s.name }));

export function getRivalsScenario(id?: string): RivalsScenario {
  const key = (id ?? DEFAULT_RIVALS_SCENARIO_ID) as RivalsScenarioId;
  const s = RIVALS_SCENARIOS[key];
  if (!s) throw new Error(`Unknown Rivals for Catan scenario: ${id}`);
  return s;
}

// Event die faces (6 faces: 1 brigand, 1 trade, 1 celebration, 1 plentifulHarvest, 2 eventCard).
export const RIVALS_EVENT_DIE_FACES: readonly RivalsEventDieFace[] = [
  'brigand',
  'trade',
  'celebration',
  'plentifulHarvest',
  'eventCard',
  'eventCard',
];

export const RIVALS_EVENT_DIE_LABEL: Record<RivalsEventDieFace, string> = {
  brigand: 'Brigand Attack',
  trade: 'Trade',
  celebration: 'Celebration',
  plentifulHarvest: 'Plentiful Harvest',
  eventCard: 'Event card',
};

const SET_LABEL: Record<RivalsThemeSet, string> = {
  basic: 'Basic Set',
  eraOfGold: 'Era of Gold',
  eraOfTurmoil: 'Era of Turmoil',
  eraOfProgress: 'Era of Progress',
};

// "Basic Set stack 2", "Era of Gold stack 1", "Era of Progress stack" (the
// Duel's single Theme stacks) — for the log and the UI.
export function rivalsStackLabel(stack: { id: string; set: RivalsThemeSet }): string {
  const n = /-(\d+)$/.exec(stack.id)?.[1];
  return `${SET_LABEL[stack.set]} stack${n ? ` ${n}` : ''}`;
}

// Center card costs (Rulebook p. 8-9).
export const RIVALS_CENTER_COSTS: Record<'road' | 'settlement' | 'city', Partial<Record<RivalsResource, number>>> = {
  road: { brick: 2, wood: 1 },
  settlement: { brick: 1, wood: 1, wheat: 1, sheep: 1 },
  city: { ore: 3, wheat: 2 },
};

// Starting regions (Rulebook pp. 2, 4, 5): Red shield (player 0) and Blue shield (player 1).
// Every region starts with 1 resource stored EXCEPT the Gold Field (0 stored).
export const RIVALS_START_REGIONS_RED: {
  top: Array<{ resource: RivalsResource; die: number; stored: number }>;
  bottom: Array<{ resource: RivalsResource; die: number; stored: number }>;
} = {
  top: [
    { resource: 'wood', die: 2, stored: 1 },
    { resource: 'gold', die: 1, stored: 0 },
    { resource: 'wheat', die: 6, stored: 1 },
  ],
  bottom: [
    { resource: 'brick', die: 3, stored: 1 },
    { resource: 'sheep', die: 4, stored: 1 },
    { resource: 'ore', die: 5, stored: 1 },
  ],
};

export const RIVALS_START_REGIONS_BLUE: {
  top: Array<{ resource: RivalsResource; die: number; stored: number }>;
  bottom: Array<{ resource: RivalsResource; die: number; stored: number }>;
} = {
  top: [
    { resource: 'wood', die: 3, stored: 1 },
    { resource: 'gold', die: 4, stored: 0 },
    { resource: 'wheat', die: 5, stored: 1 },
  ],
  bottom: [
    { resource: 'brick', die: 2, stored: 1 },
    { resource: 'sheep', die: 1, stored: 1 },
    { resource: 'ore', die: 6, stored: 1 },
  ],
};

// The 12 center Region cards (2 of each terrain, Rulebook p. 18).
// ASSUMPTION: the rulebook pictures only a Gold Field 2 and a Mountains 4
// from this stack (pp. 8, 13); the other numbers are ours, each number twice.
export const RIVALS_CENTER_REGIONS: ReadonlyArray<{ resource: RivalsResource; die: number }> = [
  { resource: 'wood', die: 1 },
  { resource: 'wood', die: 4 },
  { resource: 'gold', die: 2 },
  { resource: 'gold', die: 6 },
  { resource: 'wheat', die: 3 },
  { resource: 'wheat', die: 5 },
  { resource: 'brick', die: 2 },
  { resource: 'brick', die: 6 },
  { resource: 'sheep', die: 1 },
  { resource: 'sheep', die: 5 },
  { resource: 'ore', die: 3 },
  { resource: 'ore', die: 4 },
];

export type RivalsCardKind =
  | 'action'
  | 'building'
  | 'cityBuilding'
  | 'unitHero'
  | 'unitTradeShip'
  | 'unitOther'
  | 'regionExpansion';

export interface RivalsCardDef {
  id: string;
  name: string;
  kind: RivalsCardKind;
  cost: Partial<Record<RivalsResource, number>>;
  // Max 1 copy in your principality ("(1x)").
  unique?: boolean;
  // Points / symbols on the card.
  vp?: number;
  strength?: number;
  commerce?: number;
  skill?: number;
  progress?: number;
  // Production booster resource (doubles neighboring regions of this resource on a production roll).
  boostResource?: RivalsResource;
  // 2:1 trade ship resource.
  tradeShipResource?: RivalsResource;
  // Prerequisite building id(s) required in your principality (any one satisfies if array).
  requiresBuilding?: string[];
  requiresStrengthAdvantage?: boolean;
  requiresCommerceOrCity?: boolean;
  requiresProgressPoints?: number;
  requiresHero?: boolean;
  // Chapel: production die results on which Riots doesn't apply to you.
  riotsProtection?: number[];
  text: string;
}

export const RIVALS_CARDS: Record<string, RivalsCardDef> = {
  // --- Basic Set: Action cards ---
  brigitta: {
    id: 'brigitta',
    name: 'Brigitta the Wise Woman',
    kind: 'action',
    cost: {},
    text: 'Play before rolling the dice: choose the production die result (1–6).',
  },
  goldsmith: {
    id: 'goldsmith',
    name: 'Goldsmith',
    kind: 'action',
    cost: {},
    text: 'Pay 3 gold and take any 2 resources of your choice.',
  },
  merchantCaravan: {
    id: 'merchantCaravan',
    name: 'Merchant Caravan',
    kind: 'action',
    cost: {},
    text: 'Discard any 2 of your resources and take any 2 resources of your choice.',
  },
  relocation: {
    id: 'relocation',
    name: 'Relocation',
    kind: 'action',
    cost: {},
    text: 'Swap 2 of your own regions (keeping stored resources) or 2 of your own expansion cards.',
  },
  scout: {
    id: 'scout',
    name: 'Scout',
    kind: 'action',
    cost: {},
    text: 'When building a settlement, choose any 2 regions from the region stack.',
  },

  // --- Basic Set: Settlement/City Buildings ---
  abbey: {
    id: 'abbey',
    name: 'Abbey',
    kind: 'building',
    cost: { brick: 1, wheat: 1, ore: 1 },
    unique: true,
    progress: 1,
    text: '1 progress point (+1 hand size). Adjacent regions gain 1 resource on Year of Plenty.',
  },
  marketplace: {
    id: 'marketplace',
    name: 'Marketplace',
    kind: 'building',
    cost: { wheat: 1, sheep: 1 },
    unique: true,
    commerce: 1,
    text: '1 commerce point. If a production number appears on more of your opponent’s regions than yours, take 1 resource of a type their matching regions produce.',
  },
  parishHall: {
    id: 'parishHall',
    name: 'Parish Hall',
    kind: 'building',
    cost: { brick: 1, wheat: 1 },
    unique: true,
    text: 'Pay only 1 resource (instead of 2) to pick a specific card when exchanging.',
  },
  storehouse: {
    id: 'storehouse',
    name: 'Storehouse',
    kind: 'building',
    cost: { wood: 1, sheep: 1 },
    text: 'Resources on the 2 neighboring regions are not counted on a Brigand Attack. Its neighboring regions gain 1 resource on Year of Plenty.',
  },
  tollBridge: {
    id: 'tollBridge',
    name: 'Toll Bridge',
    kind: 'building',
    cost: { wood: 1, brick: 1 },
    commerce: 1,
    text: '1 commerce point. On Event Plentiful Harvest, receive 2 additional gold.',
  },
  brickFactory: {
    id: 'brickFactory',
    name: 'Brick Factory',
    kind: 'building',
    cost: { brick: 1, ore: 1 },
    boostResource: 'brick',
    text: 'Doubles the brick production of neighboring hills on a production roll.',
  },
  grainMill: {
    id: 'grainMill',
    name: 'Grain Mill',
    kind: 'building',
    cost: { wood: 1, wheat: 1 },
    boostResource: 'wheat',
    text: 'Doubles the grain production of neighboring fields on a production roll.',
  },
  ironFoundry: {
    id: 'ironFoundry',
    name: 'Iron Foundry',
    kind: 'building',
    cost: { brick: 1, ore: 1 },
    boostResource: 'ore',
    text: 'Doubles the ore production of neighboring mountains on a production roll.',
  },
  lumberCamp: {
    id: 'lumberCamp',
    name: 'Lumber Camp',
    kind: 'building',
    cost: { wood: 1, ore: 1 },
    boostResource: 'wood',
    text: 'Doubles the lumber production of neighboring forests on a production roll.',
  },
  weaversShop: {
    id: 'weaversShop',
    name: "Weaver's Shop",
    kind: 'building',
    cost: { wood: 1, sheep: 1 },
    boostResource: 'sheep',
    text: 'Doubles the wool production of neighboring pastures on a production roll.',
  },

  // --- Basic Set: Trade Ships ---
  largeTradeShip: {
    id: 'largeTradeShip',
    name: 'Large Trade Ship',
    kind: 'unitTradeShip',
    cost: { wood: 1, sheep: 1 },
    commerce: 1,
    text: '1 commerce point. Trade 2 resources from its left or right neighboring region for 1 resource of choice.',
  },
  brickShip: {
    id: 'brickShip',
    name: 'Brick Ship',
    kind: 'unitTradeShip',
    cost: { wood: 1, sheep: 1 },
    commerce: 1,
    tradeShipResource: 'brick',
    text: '1 commerce point. Trade 2 brick for 1 resource of your choice.',
  },
  goldShip: {
    id: 'goldShip',
    name: 'Gold Ship',
    kind: 'unitTradeShip',
    cost: { wood: 1, sheep: 1 },
    commerce: 1,
    tradeShipResource: 'gold',
    text: '1 commerce point. Trade 2 gold for 1 resource of your choice.',
  },
  grainShip: {
    id: 'grainShip',
    name: 'Grain Ship',
    kind: 'unitTradeShip',
    cost: { wood: 1, sheep: 1 },
    commerce: 1,
    tradeShipResource: 'wheat',
    text: '1 commerce point. Trade 2 grain for 1 resource of your choice.',
  },
  lumberShip: {
    id: 'lumberShip',
    name: 'Lumber Ship',
    kind: 'unitTradeShip',
    cost: { wood: 1, sheep: 1 },
    commerce: 1,
    tradeShipResource: 'wood',
    text: '1 commerce point. Trade 2 lumber for 1 resource of your choice.',
  },
  oreShip: {
    id: 'oreShip',
    name: 'Ore Ship',
    kind: 'unitTradeShip',
    cost: { wood: 1, sheep: 1 },
    commerce: 1,
    tradeShipResource: 'ore',
    text: '1 commerce point. Trade 2 ore for 1 resource of your choice.',
  },
  woolShip: {
    id: 'woolShip',
    name: 'Wool Ship',
    kind: 'unitTradeShip',
    cost: { wood: 1, sheep: 1 },
    commerce: 1,
    tradeShipResource: 'sheep',
    text: '1 commerce point. Trade 2 wool for 1 resource of your choice.',
  },

  // --- Basic Set: Heroes ---
  austin: {
    id: 'austin',
    name: 'Austin',
    kind: 'unitHero',
    cost: { wheat: 1, ore: 1 },
    skill: 2,
    strength: 1,
    text: 'Hero: 1 strength point, 2 skill points.',
  },
  candamir: {
    id: 'candamir',
    name: 'Candamir',
    kind: 'unitHero',
    cost: { sheep: 2, wheat: 1, ore: 1 },
    skill: 1,
    strength: 4,
    text: 'Hero: 4 strength points, 1 skill point.',
  },
  harald: {
    id: 'harald',
    name: 'Harald',
    kind: 'unitHero',
    cost: { wheat: 1, ore: 1 },
    skill: 1,
    strength: 2,
    text: 'Hero: 2 strength points, 1 skill point.',
  },
  inga: {
    id: 'inga',
    name: 'Inga',
    kind: 'unitHero',
    cost: { wheat: 1, sheep: 1 },
    strength: 1,
    skill: 2,
    text: 'Hero: 1 strength point, 2 skill points.',
  },
  osmund: {
    id: 'osmund',
    name: 'Osmund',
    kind: 'unitHero',
    cost: { wheat: 2, ore: 1 },
    strength: 2,
    skill: 1,
    text: 'Hero: 2 strength points, 1 skill point.',
  },
  siglind: {
    id: 'siglind',
    name: 'Siglind',
    kind: 'unitHero',
    cost: { sheep: 2, wheat: 1, ore: 1 },
    skill: 3,
    strength: 2,
    text: 'Hero: 2 strength points, 3 skill points.',
  },

  // --- The Era of Gold ---
  brigands: {
    id: 'brigands',
    name: 'Brigands',
    kind: 'action',
    cost: {},
    requiresStrengthAdvantage: true,
    text: 'Requires Strength Advantage. Demand up to 3 resources of one type from your opponent (up to space in 1 of your regions).',
  },
  gudrun: {
    id: 'gudrun',
    name: 'Gudrun, Terror of the Seas',
    kind: 'action',
    cost: {},
    text: 'Requires a Pirate Ship and opponent gold. Demand up to 2 gold per Pirate Ship from your opponent.',
  },
  merchant: {
    id: 'merchant',
    name: 'Merchant',
    kind: 'action',
    cost: {},
    requiresCommerceOrCity: true,
    text: 'Requires 3 commerce points or a city. Demand 1 or 2 resources from your opponent and give 1 resource in return.',
  },
  reiner: {
    id: 'reiner',
    name: 'Reiner the Herald',
    kind: 'action',
    cost: {},
    text: 'Play before rolling dice: sets event die to Celebration and gives you +1 extra resource.',
  },
  tradeMaster: {
    id: 'tradeMaster',
    name: 'Trade Master',
    kind: 'action',
    cost: {},
    requiresBuilding: ['merchantGuild'],
    text: 'Requires Merchant Guild. Demand 1 or 2 resources from your opponent.',
  },
  goldCache: {
    id: 'goldCache',
    name: 'Gold Cache',
    kind: 'regionExpansion',
    cost: {},
    requiresHero: true,
    text: 'Requires a Hero. Attach to a region to store up to 3 extra gold safe from Brigand Attack.',
  },
  pirateShip: {
    id: 'pirateShip',
    name: 'Pirate Ship',
    kind: 'unitOther',
    cost: { wood: 1, sheep: 1 },
    text: 'Unit. On build, your opponent removes 1 trade ship of their choice to the discard pile. Plentiful Harvest: +1 gold.',
  },
  harbor: {
    id: 'harbor',
    name: 'Harbor',
    kind: 'cityBuilding',
    cost: { brick: 1, sheep: 1, ore: 1 },
    commerce: 1,
    text: 'City building: 1 commerce point (2 with a Trading Base). Worth 1 VP while you have at least 3 trade ships.',
  },
  merchantGuild: {
    id: 'merchantGuild',
    name: 'Merchant Guild',
    kind: 'cityBuilding',
    cost: { brick: 2, sheep: 2, wheat: 1 },
    unique: true,
    commerce: 2,
    vp: 1,
    text: 'City building (1x): 1 VP, 2 commerce points. Needed for Trade Master and Staple House.',
  },
  moneylender: {
    id: 'moneylender',
    name: 'Moneylender',
    kind: 'cityBuilding',
    cost: { wood: 2, ore: 2, brick: 1 },
    unique: true,
    vp: 1,
    text: 'City building (1x): 1 VP. With the Trade Advantage, the Trade event takes up to 2 resources of your choice.',
  },
  mint: {
    id: 'mint',
    name: 'Mint',
    kind: 'cityBuilding',
    cost: { wood: 2, ore: 2, brick: 1 },
    vp: 1,
    text: 'City building: 1 VP. Once per turn, trade 1 gold for 1 resource of your choice.',
  },
  saltSilo: {
    id: 'saltSilo',
    name: 'Salt Silo',
    kind: 'cityBuilding',
    cost: { sheep: 2, wheat: 2, brick: 1 },
    vp: 1,
    text: 'City building: 1 VP. Each of your trade ships is worth 1 more commerce point.',
  },
  stapleHouse: {
    id: 'stapleHouse',
    name: 'Staple House',
    kind: 'cityBuilding',
    cost: { brick: 2, ore: 2, sheep: 1 },
    vp: 1,
    requiresBuilding: ['merchantGuild'],
    text: 'City building (requires Merchant Guild): 1 VP. When built, receive 2 resources of your choice.',
  },

  // --- The Era of Turmoil ---
  archer: {
    id: 'archer',
    name: 'Archer',
    kind: 'action',
    cost: {},
    requiresBuilding: ['hedgeTavern'],
    text: 'Requires Hedge Tavern. Opponent removes 1 of their units with ≥1 strength under a matching draw stack.',
  },
  arsonist: {
    id: 'arsonist',
    name: 'Arsonist',
    kind: 'action',
    cost: {},
    requiresBuilding: ['hedgeTavern'],
    text: 'Requires Hedge Tavern. Remove 1 of your opponent’s unprotected buildings under a matching draw stack.',
  },
  sebastian: {
    id: 'sebastian',
    name: 'Sebastian the Itinerant Preacher',
    kind: 'action',
    cost: {},
    text: 'Play it when the event Riots, Feud or Fraternal Feuds is revealed: the event does not apply to you.',
  },
  traitor: {
    id: 'traitor',
    name: 'Traitor',
    kind: 'action',
    cost: {},
    requiresBuilding: ['hedgeTavern'],
    text: 'Requires Hedge Tavern. Steal 1 card from your opponent’s hand.',
  },
  voyageOfPlunder: {
    id: 'voyageOfPlunder',
    name: 'Voyage of Plunder',
    kind: 'action',
    cost: {},
    requiresStrengthAdvantage: true,
    text: 'Requires Strength Advantage. Demand 1 resource from opponent (+1 more if opponent has more VP than you).',
  },
  drillGround: {
    id: 'drillGround',
    name: 'Drill Ground',
    kind: 'building',
    cost: { brick: 1, ore: 1 },
    unique: true,
    strength: 1,
    text: 'Building (1x): 1 strength point. Each hero you build costs 1 resource of your choice less.',
  },
  lookoutTower: {
    id: 'lookoutTower',
    name: 'Lookout Tower',
    kind: 'building',
    cost: { wood: 1, wheat: 1 },
    strength: 1,
    text: 'Building: 1 strength point. When your opponent plays an Archer, Arsonist or Traitor, a roll of 1 or 2 stops it (1–5 with Heinrich).',
  },
  carlForkbeard: {
    id: 'carlForkbeard',
    name: 'Carl Forkbeard',
    kind: 'unitHero',
    cost: { sheep: 2, wheat: 1, ore: 1 },
    strength: 5,
    text: 'Hero: 5 strength points.',
  },
  heinrich: {
    id: 'heinrich',
    name: 'Heinrich the Sentinel',
    kind: 'unitHero',
    cost: { wheat: 1, sheep: 1, ore: 1 },
    strength: 2,
    text: 'Hero: 2 strength points. Protects against Archer, Arsonist and Traitor on a die roll of 3–5.',
  },
  irmgard: {
    id: 'irmgard',
    name: 'Irmgard, Keeper of the Light',
    kind: 'unitHero',
    cost: { wheat: 1, gold: 1 },
    skill: 2,
    text: 'Hero: 2 skill points. Receive 1 resource whenever you lose a principality card to an event or attack.',
  },
  tradingBase: {
    id: 'tradingBase',
    name: 'Trading Base',
    kind: 'cityBuilding',
    cost: { wheat: 2, sheep: 2, brick: 1 },
    commerce: 1,
    vp: 1,
    text: 'City building: 1 VP, 1 commerce point. Your Marketplace and Harbor each get a second commerce point.',
  },
  chapel: {
    id: 'chapel',
    name: 'Chapel',
    kind: 'cityBuilding',
    cost: { ore: 2, brick: 1, wheat: 1 },
    vp: 1,
    riotsProtection: [1, 2, 3],
    text: 'City building: 1 VP. If a 1, 2 or 3 is rolled with the production die, the event Riots does not apply to you.',
  },
  chapel2: {
    id: 'chapel2',
    name: 'Chapel',
    kind: 'cityBuilding',
    cost: { ore: 2, brick: 1, wheat: 1 },
    vp: 1,
    riotsProtection: [4, 5, 6],
    text: 'City building: 1 VP. If a 4, 5 or 6 is rolled with the production die, the event Riots does not apply to you.',
  },
  fairgrounds: {
    id: 'fairgrounds',
    name: 'Fairgrounds',
    kind: 'cityBuilding',
    cost: { wood: 2, wheat: 1, sheep: 1 },
    vp: 1,
    text: 'City building: 1 VP. When built, if you have more skill points than your opponent, receive 2 resources of your choice.',
  },
  fireBrigade: {
    id: 'fireBrigade',
    name: 'Fire Brigade',
    kind: 'cityBuilding',
    cost: { sheep: 2, brick: 1, ore: 1 },
    vp: 1,
    text: 'City building: 1 VP. Protects all buildings in its city from the Arsonist.',
  },
  hedgeTavern: {
    id: 'hedgeTavern',
    name: 'Hedge Tavern',
    kind: 'cityBuilding',
    cost: { gold: 2, wheat: 1, sheep: 1 },
    unique: true,
    vp: 1,
    text: 'City building (1x): 1 VP. Needed for Archer, Arsonist and Traitor.',
  },
  largeFestivalHall: {
    id: 'largeFestivalHall',
    name: 'Large Festival Hall',
    kind: 'cityBuilding',
    cost: { wheat: 3, ore: 3, brick: 2 },
    vp: 2,
    text: 'City building: 2 VP.',
  },
  titheBarn: {
    id: 'titheBarn',
    name: 'Tithe Barn',
    kind: 'cityBuilding',
    cost: { wood: 2, brick: 1, ore: 1 },
    vp: 1,
    text: 'City building: 1 VP. When built, receive 1 wool or 1 grain (your choice) for each of your heroes.',
  },

  // --- The Era of Progress ---
  benjamin: {
    id: 'benjamin',
    name: 'Benjamin the Traveling Scholar',
    kind: 'action',
    cost: {},
    text: 'Receive 1 resource from each of your regions matching this turn’s production die roll.',
  },
  doctor: {
    id: 'doctor',
    name: 'Doctor',
    kind: 'action',
    cost: {},
    requiresBuilding: ['bathHouse'],
    text: 'Requires Bath House. Each region bordering your Bath House’s city receives 1 resource.',
  },
  guido: {
    id: 'guido',
    name: 'Guido the Ambassador',
    kind: 'action',
    cost: {},
    text: 'Requires Town Hall or fewer VP than opponent. Take 1 card from the discard pile into your hand.',
  },
  gustav: {
    id: 'gustav',
    name: 'Gustav the Librarian',
    kind: 'action',
    cost: {},
    text: 'Requires Library or fewer VP than opponent. Take 1 card from the discard pile into your hand.',
  },
  mineralMining: {
    id: 'mineralMining',
    name: 'Mineral Mining',
    kind: 'action',
    cost: {},
    requiresBuilding: ['university'],
    text: 'Requires University. Receive up to 2 ore.',
  },
  threeFieldSystem: {
    id: 'threeFieldSystem',
    name: 'Three-Field System',
    kind: 'action',
    cost: {},
    requiresBuilding: ['university'],
    text: 'Requires University. Receive up to 2 grain.',
  },
  chiefCannoneer: {
    id: 'chiefCannoneer',
    name: 'Chief Cannoneer',
    kind: 'unitOther',
    cost: { wood: 1, ore: 1 },
    strength: 4,
    requiresBuilding: ['university'],
    text: 'Unit, not a hero (requires University): 4 strength points.',
  },
  bathHouse: {
    id: 'bathHouse',
    name: 'Bath House',
    kind: 'cityBuilding',
    cost: { brick: 2, sheep: 1, ore: 1 },
    vp: 1,
    text: 'City building: 1 VP. Protects the 4 regions bordering its city from the Plague.',
  },
  buildingCrane: {
    id: 'buildingCrane',
    name: 'Building Crane',
    kind: 'cityBuilding',
    cost: { wood: 1 },
    requiresBuilding: ['university'],
    text: 'City building (requires University): every city expansion you build that costs more than 4 resources costs 1 resource less.',
  },
  library: {
    id: 'library',
    name: 'Library',
    kind: 'cityBuilding',
    cost: { wood: 2, brick: 1, ore: 1 },
    vp: 1,
    text: 'City building: 1 VP. When built, you may choose 1 card from a draw stack.',
  },
  parliament: {
    id: 'parliament',
    name: 'Parliament',
    kind: 'cityBuilding',
    cost: { wood: 3, brick: 2, sheep: 2 },
    vp: 2,
    requiresProgressPoints: 2,
    text: 'City building (requires 2 progress points): 2 VP.',
  },
  pharmacy: {
    id: 'pharmacy',
    name: 'Pharmacy',
    kind: 'cityBuilding',
    cost: { sheep: 2, brick: 1, gold: 1 },
    vp: 1,
    text: 'City building: 1 VP. When the Plague occurs, receive 1 resource of your choice.',
  },
  townHall: {
    id: 'townHall',
    name: 'Town Hall',
    kind: 'cityBuilding',
    cost: { sheep: 2, ore: 2, brick: 1 },
    vp: 1,
    requiresBuilding: ['parishHall'],
    text: 'City building (placed on your Parish Hall): 1 VP. Choosing a card when exchanging costs nothing.',
  },
  university: {
    id: 'university',
    name: 'University',
    kind: 'cityBuilding',
    cost: { wood: 2, wheat: 2, brick: 1 },
    unique: true,
    progress: 1,
    vp: 1,
    requiresBuilding: ['abbey', 'library'],
    text: 'City building (1x, requires Abbey or Library): 1 VP, 1 progress point. Needed for Building Crane, Mineral Mining, Three-Field System and Chief Cannoneer.',
  },
};

export interface RivalsDeckCardEntry {
  cardId: string;
  count: number;
  // Marked with a half moon: left out of The Duel of the Princes (p. 17).
  halfMoon?: boolean;
  // In a single Theme Game this card is in the face-up expansion stack, not
  // a draw stack (p. 16: 2 Merchant Guilds / 2 Hedge Taverns / 2 Universities).
  faceUp?: boolean;
}

// 36 Basic Set draw cards (Rulebook pp. 18-20).
export const RIVALS_BASIC_DRAW_CARDS: readonly RivalsDeckCardEntry[] = [
  { cardId: 'brigitta', count: 2 },
  { cardId: 'goldsmith', count: 2 },
  { cardId: 'merchantCaravan', count: 2 },
  { cardId: 'relocation', count: 1 },
  { cardId: 'scout', count: 2 },
  { cardId: 'abbey', count: 2 },
  { cardId: 'marketplace', count: 2 },
  { cardId: 'parishHall', count: 2 },
  { cardId: 'storehouse', count: 2 },
  { cardId: 'tollBridge', count: 1 },
  { cardId: 'brickFactory', count: 1 },
  { cardId: 'grainMill', count: 1 },
  { cardId: 'ironFoundry', count: 1 },
  { cardId: 'lumberCamp', count: 1 },
  { cardId: 'weaversShop', count: 1 },
  { cardId: 'largeTradeShip', count: 1 },
  { cardId: 'brickShip', count: 1 },
  { cardId: 'goldShip', count: 1 },
  { cardId: 'grainShip', count: 1 },
  { cardId: 'lumberShip', count: 1 },
  { cardId: 'oreShip', count: 1 },
  { cardId: 'woolShip', count: 1 },
  { cardId: 'austin', count: 1 },
  { cardId: 'candamir', count: 1 },
  { cardId: 'harald', count: 1 },
  { cardId: 'inga', count: 1 },
  { cardId: 'osmund', count: 1 },
  { cardId: 'siglind', count: 1 },
];

// Theme Set cards other than event cards (Rulebook pp. 21-27): 24 / 24 / 26,
// of which 2 each form the face-up expansion stack in a single Theme Game.
export const RIVALS_THEME_DRAW_CARDS: Record<Exclude<RivalsThemeSet, 'basic'>, readonly RivalsDeckCardEntry[]> = {
  eraOfGold: [
    { cardId: 'brigands', count: 1 },
    { cardId: 'goldsmith', count: 1, halfMoon: true },
    { cardId: 'gudrun', count: 1 },
    { cardId: 'merchant', count: 1 },
    { cardId: 'merchant', count: 1, halfMoon: true },
    { cardId: 'reiner', count: 1, halfMoon: true },
    { cardId: 'tradeMaster', count: 1 },
    { cardId: 'tradeMaster', count: 1, halfMoon: true },
    { cardId: 'goldCache', count: 1 },
    { cardId: 'storehouse', count: 1, halfMoon: true },
    { cardId: 'tollBridge', count: 1, halfMoon: true },
    { cardId: 'largeTradeShip', count: 1, halfMoon: true },
    { cardId: 'pirateShip', count: 1 },
    { cardId: 'pirateShip', count: 1, halfMoon: true },
    { cardId: 'harbor', count: 1, halfMoon: true },
    { cardId: 'moneylender', count: 1 },
    { cardId: 'mint', count: 1 },
    { cardId: 'mint', count: 1, halfMoon: true },
    { cardId: 'saltSilo', count: 1 },
    { cardId: 'stapleHouse', count: 1 },
    { cardId: 'stapleHouse', count: 1, halfMoon: true },
    { cardId: 'tradingBase', count: 1, halfMoon: true },
    { cardId: 'merchantGuild', count: 1, faceUp: true },
    { cardId: 'merchantGuild', count: 1, faceUp: true, halfMoon: true },
  ],
  eraOfTurmoil: [
    { cardId: 'archer', count: 1 },
    { cardId: 'archer', count: 1, halfMoon: true },
    { cardId: 'arsonist', count: 1 },
    { cardId: 'arsonist', count: 1, halfMoon: true },
    { cardId: 'brigands', count: 1, halfMoon: true },
    { cardId: 'sebastian', count: 1, halfMoon: true },
    { cardId: 'traitor', count: 1 },
    { cardId: 'traitor', count: 1, halfMoon: true },
    { cardId: 'voyageOfPlunder', count: 1 },
    { cardId: 'voyageOfPlunder', count: 1, halfMoon: true },
    { cardId: 'drillGround', count: 1, halfMoon: true },
    { cardId: 'lookoutTower', count: 1 },
    { cardId: 'carlForkbeard', count: 1, halfMoon: true },
    { cardId: 'heinrich', count: 1 },
    { cardId: 'irmgard', count: 1, halfMoon: true },
    { cardId: 'chapel', count: 1 },
    { cardId: 'chapel2', count: 1, halfMoon: true },
    { cardId: 'fairgrounds', count: 1, halfMoon: true },
    { cardId: 'fireBrigade', count: 1 },
    { cardId: 'fireBrigade', count: 1, halfMoon: true },
    { cardId: 'largeFestivalHall', count: 1 },
    { cardId: 'titheBarn', count: 1, halfMoon: true },
    { cardId: 'hedgeTavern', count: 1, faceUp: true },
    { cardId: 'hedgeTavern', count: 1, faceUp: true, halfMoon: true },
  ],
  eraOfProgress: [
    { cardId: 'benjamin', count: 1 },
    { cardId: 'brigitta', count: 1, halfMoon: true },
    { cardId: 'doctor', count: 1 },
    { cardId: 'doctor', count: 1, halfMoon: true },
    { cardId: 'guido', count: 1 },
    { cardId: 'gustav', count: 1 },
    { cardId: 'mineralMining', count: 1 },
    { cardId: 'mineralMining', count: 1, halfMoon: true },
    { cardId: 'relocation', count: 1, halfMoon: true },
    { cardId: 'threeFieldSystem', count: 1 },
    { cardId: 'threeFieldSystem', count: 1, halfMoon: true },
    { cardId: 'chiefCannoneer', count: 1 },
    { cardId: 'chiefCannoneer', count: 1, halfMoon: true },
    { cardId: 'bathHouse', count: 2 },
    { cardId: 'bathHouse', count: 1, halfMoon: true },
    { cardId: 'buildingCrane', count: 1 },
    { cardId: 'library', count: 1 },
    { cardId: 'library', count: 1, halfMoon: true },
    { cardId: 'parliament', count: 1, halfMoon: true },
    { cardId: 'pharmacy', count: 1 },
    { cardId: 'pharmacy', count: 1, halfMoon: true },
    { cardId: 'townHall', count: 1 },
    { cardId: 'townHall', count: 1, halfMoon: true },
    { cardId: 'university', count: 1, faceUp: true },
    { cardId: 'university', count: 1, faceUp: true, halfMoon: true },
  ],
};

// Event cards (Basic Set + Theme Sets). 'yule' is kept separate and placed 4th from bottom.
export const RIVALS_EVENT_CARDS: Record<RivalsThemeSet, readonly RivalsDeckCardEntry[]> = {
  basic: [
    { cardId: 'feud', count: 1, halfMoon: true },
    { cardId: 'fraternalFeuds', count: 1, halfMoon: true },
    { cardId: 'invention', count: 1 },
    { cardId: 'tradeShipsRace', count: 1, halfMoon: true },
    { cardId: 'travelingMerchant', count: 1 },
    { cardId: 'travelingMerchant', count: 1, halfMoon: true },
    { cardId: 'yearOfPlenty', count: 1 },
    { cardId: 'yearOfPlenty', count: 1, halfMoon: true },
  ],
  eraOfGold: [
    { cardId: 'giftForThePrince', count: 1, halfMoon: true },
    { cardId: 'tradeShipsRace', count: 1, halfMoon: true },
    { cardId: 'travelingMerchant', count: 1, halfMoon: true },
  ],
  eraOfTurmoil: [
    { cardId: 'feud', count: 1, halfMoon: true },
    { cardId: 'fraternalFeuds', count: 1, halfMoon: true },
    { cardId: 'riots', count: 1 },
    { cardId: 'riots', count: 1, halfMoon: true },
  ],
  eraOfProgress: [
    { cardId: 'invention', count: 2, halfMoon: true },
    { cardId: 'plague', count: 1 },
    { cardId: 'plague', count: 2, halfMoon: true },
  ],
};

export const RIVALS_EVENT_NAMES: Record<string, string> = {
  yule: 'Yule',
  feud: 'Feud',
  fraternalFeuds: 'Fraternal Feuds',
  invention: 'Invention',
  tradeShipsRace: 'Trade Ships Race',
  travelingMerchant: 'Traveling Merchant',
  yearOfPlenty: 'Year of Plenty',
  giftForThePrince: 'Gift for the Prince',
  riots: 'Riots',
  plague: 'Plague',
};
