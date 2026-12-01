import type { RivalsScenarioId, RivalsThemeSet } from '../../types';

// The Rivals for Catan's facts the menus and `createGame` need, without the
// card catalogue: the rest of the module loads only when a Rivals game is
// created or replayed (src/game/ruleSets.ts). Keep this file free of imports
// other than types — `ruleSets.test.ts` checks the first page can't reach the
// catalogue through it. `catalogue.ts` re-exports everything here.

export const RIVALS_EXPANSION_ID = 'rivals';
export const DEFAULT_RIVALS_SCENARIO_ID: RivalsScenarioId = 'introductory';

// A 2-player game.
export const RIVALS_MIN_PLAYERS = 2;
export const RIVALS_MAX_PLAYERS = 2;

export type RivalsThemeSetId = Exclude<RivalsThemeSet, 'basic'>;

// Each Theme Set's Theme Game, in registry order (sets/registry.ts; a test
// pins the order and that each name is its set's `fullName`).
export const RIVALS_THEME_GAMES: Record<RivalsThemeSetId, { name: string; description: string; vp: number }> = {
  eraOfGold: {
    name: 'The Era of Gold',
    vp: 12,
    description:
      'Theme Game 1: intensifies the struggle for the Trade Advantage and gold with the face-up Merchant Guilds, Gold Cache, Mint, Harbor, Salt Silo, Moneylender, Pirate Ships and attack actions. 12 VP wins.',
  },
  eraOfTurmoil: {
    name: 'The Era of Turmoil',
    vp: 12,
    description:
      'Theme Game 2: adds aggressive action cards (Archer, Arsonist, Traitor, Voyage of Plunder) enabled by the face-up Hedge Taverns, plus defensive heroes, Lookout Tower, Fire Brigade, Chapel and Large Festival Hall. 12 VP wins.',
  },
  eraOfProgress: {
    name: 'The Era of Progress',
    vp: 12,
    description:
      'Theme Game 3: constructive city development with the face-up Universities, Bath Houses, Pharmacies, Libraries, Building Crane, Town Hall, Parliament and Chief Cannoneers. 12 VP wins.',
  },
  eraOfIntrigue: {
    name: 'The Era of Intrigue',
    vp: 12,
    description:
      'Religious Dispute on Catan! Churches and Temples limit the losses; a Church lures away opposing heroes and earns gold, a Temple opens your draw stacks, and with both you may build the Great Thingstead and end the dispute. 12 VP wins.',
  },
  eraOfMerchantPrinces: {
    name: 'The Era of Merchant Princes',
    vp: 12,
    description:
      "The Commercial Harbor and the Merchants' Residences fight for the Trade Advantage; Maritime Trade Monopolies, the master merchants Hergild and Gero and the Ship Builder make trade ships count. 12 VP wins.",
  },
  eraOfBarbarians: {
    name: 'The Era of Barbarians',
    vp: 13,
    description:
      'Barbarians land on Catan: muster units against their attacks with Castles, Border Fortresses, Arnd the Strategist and the Caravel. Lose and you are ransacked; win and you take resources or raise your Triumph Card. 13 VP wins.',
  },
  eraOfExplorers: {
    name: 'The Era of Explorers',
    vp: 12,
    description:
      'Explore the 9 sea cards beside your Explorer Harbor with up to 3 explorer ships: discover islands, pirates and shipwrecks, then go on missions to rotate them — the first to bring an island or pirate to level 3 earns its victory point. Sail points give your ships their range, cannon points beat pirates. 12 VP wins.',
  },
  eraOfSages: {
    name: 'The Era of Sages',
    vp: 12,
    description:
      "Sages collect wisdom points (owls) when their region's number is rolled; owls pay for cards that influence events, open the draw stacks and soften your opponent's attacks. Beware of famines. 12 VP wins.",
  },
  eraOfProsperity: {
    name: 'The Era of Prosperity',
    vp: 12,
    description:
      "Govern wisely in times of peace: Village Schools, a Hospital and the arts raise your people's contentment (stars), which pays for buildings and protects you from riots. 12 VP wins.",
  },
};

// Which Theme Sets are finished: their Theme Game is offered in the New Game
// screen and the Duel can choose them. Read at call time — tests flip these
// (testSupport's `withReadySets` / `withOnlyReadySets`).
export const RIVALS_THEME_SET_READY: Record<RivalsThemeSetId, boolean> = {
  eraOfGold: true,
  eraOfTurmoil: true,
  eraOfProgress: true,
  eraOfIntrigue: true,
  eraOfMerchantPrinces: true,
  eraOfBarbarians: true,
  eraOfExplorers: true,
  eraOfSages: true,
  eraOfProsperity: true,
};

export const RIVALS_THEME_SET_ORDER = Object.keys(RIVALS_THEME_GAMES) as RivalsThemeSetId[];

// Theme Sets whose cards exist (read at call time: tests may flip a flag).
export function readyRivalsThemeSets(): RivalsThemeSetId[] {
  return RIVALS_THEME_SET_ORDER.filter((id) => RIVALS_THEME_SET_READY[id]);
}

export interface RivalsScenario {
  id: RivalsScenarioId;
  name: string;
  description: string;
  defaultVpToWin: number;
  // The Theme Sets of a Theme Game (the Duel's are chosen at the start:
  // `rivals.themeSets`, read through `rivalsThemeSetsInPlay`).
  themeSets: readonly RivalsThemeSet[];
  duel?: boolean;
  // Offered in the New Game screen (a Theme Game once its set is ready).
  ready: boolean;
}

function themeScenario(id: RivalsThemeSetId): RivalsScenario {
  const g = RIVALS_THEME_GAMES[id];
  return {
    id: id as RivalsScenarioId,
    name: g.name,
    description: g.description,
    defaultVpToWin: g.vp,
    themeSets: [id],
    get ready() {
      return RIVALS_THEME_SET_READY[id];
    },
  };
}

export const RIVALS_SCENARIO_LIST: readonly RivalsScenario[] = [
  {
    id: 'introductory',
    name: 'The First Catanians (Introductory)',
    description:
      'The introductory game using the Basic Set (4 draw stacks of 9 cards): build roads, settlements and cities, place buildings, heroes and trade ships, and compete for the Strength and Trade Advantages. 7 VP wins.',
    defaultVpToWin: 7,
    themeSets: [],
    ready: true,
  },
  ...RIVALS_THEME_SET_ORDER.map(themeScenario),
  {
    id: 'duelOfThePrinces',
    name: 'The Duel of the Princes',
    description:
      'The combined game: each player chooses a Theme Set (the starting player first) and a third is drawn by lot — or all three at random. Their cards without a half moon join the Basic Set; the event stack holds the plain event cards of the Basic Set and the chosen sets, filled up at random to 12. First to 13 VP wins.',
    defaultVpToWin: 13,
    themeSets: [],
    duel: true,
    ready: true,
  },
];

export const RIVALS_SCENARIOS: Record<RivalsScenarioId, RivalsScenario> = Object.fromEntries(
  RIVALS_SCENARIO_LIST.map((s) => [s.id, s]),
) as Record<RivalsScenarioId, RivalsScenario>;

// The scenarios the New Game screen offers: the ready ones.
export const RIVALS_SCENARIO_ORDER: { id: RivalsScenarioId; label: string }[] = RIVALS_SCENARIO_LIST.filter(
  (s) => s.ready,
).map((s) => ({ id: s.id, label: s.name }));

export function getRivalsScenario(id?: string): RivalsScenario {
  const key = (id ?? DEFAULT_RIVALS_SCENARIO_ID) as RivalsScenarioId;
  const s = RIVALS_SCENARIOS[key];
  if (!s) throw new Error(`Unknown Rivals for Catan scenario: ${id}`);
  return s;
}
