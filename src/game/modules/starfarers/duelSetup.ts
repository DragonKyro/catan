import type { PlayerId, SfdModuleId, SfdPlayerSymbol, SfdSectorCard, SfdStarship, StarfarersDuelState } from '../../types';
import { shuffle } from '../../rng';
import {
  SFD_BASE_SECTOR_CARDS,
  SFD_MISSIONS,
  SFD_MISSIONS_FACE_UP,
  SFD_MODULE_ORDER,
  SFD_RESERVE_CARDS,
  SFD_SECTOR_COUNT,
  SFD_SECTOR_SIZE,
  SFD_STARTING_ASTRO,
  SFD_STARTING_COLONIES,
} from './duelData';

// Set-up of Catan: Starfarers Duel (rulebook pp. 2-3).

function startingShip(pid: PlayerId, symbol: SfdPlayerSymbol, seat: 0 | 1): SfdStarship {
  const start = SFD_STARTING_COLONIES[symbol];
  const modules = Object.fromEntries(SFD_MODULE_ORDER.map((m) => [m, 0])) as Record<SfdModuleId, 0>;
  return {
    symbol,
    // 1 trade good, every other dial at zero (p. 2, step 1); the lab at 1 tech (step 2).
    dials: { ore: 0, fuel: 0, carbon: 0, food: 0, goods: 1 },
    tech: 1,
    astro: SFD_STARTING_ASTRO[seat],
    // 1 colony ship + 1 trade ship in the hangar (step 3).
    hangar: { colonyShips: 1, tradeShips: 1 },
    // 2 active level 1 boosters and cannons (steps 6-7).
    boosters: [1, 1],
    cannons: [1, 1],
    // All six modules start cost side up; each player secretly turns two of
    // them active before the first turn (step 4, `startingModules`).
    modules,
    colonies: [{ id: `${pid}-start-${symbol}`, name: start.name, die: start.die, resource: start.resource }],
    tradeStations: [],
    pirates: [],
    missions: [],
    friendshipIcons: 0,
    fameIcons: 0,
    missionVp: 0,
  };
}

export function initialStarfarersDuelState(playerIds: PlayerId[], rngState: number): [StarfarersDuelState, number] {
  let rng = rngState;
  const [p0, p1] = playerIds as [PlayerId, PlayerId];

  // The stack without a symbol is shuffled and divided into the four starting
  // sectors of 9 cards (p. 3, step 3).
  let base: SfdSectorCard[];
  [base, rng] = shuffle(rng, SFD_BASE_SECTOR_CARDS);
  const sectors = Array.from({ length: SFD_SECTOR_COUNT }, (_, i) =>
    base.slice(i * SFD_SECTOR_SIZE, (i + 1) * SFD_SECTOR_SIZE),
  ) as StarfarersDuelState['sectors'];

  // Stacks I-IV are shuffled separately and piled I (top) to IV (bottom).
  const reserveDeck: SfdSectorCard[] = [];
  for (const stack of ['I', 'II', 'III', 'IV'] as const) {
    let cards: SfdSectorCard[];
    [cards, rng] = shuffle(rng, SFD_RESERVE_CARDS[stack]);
    reserveDeck.push(...cards);
  }

  // Mission cards 1-15 are shuffled; the top 3 are turned face up (step 4).
  let missions = [...SFD_MISSIONS];
  [missions, rng] = shuffle(rng, missions);

  return [
    {
      starships: {
        [p0]: startingShip(p0, 'sun', 0),
        [p1]: startingShip(p1, 'moon', 1),
      },
      sectors,
      reserveDeck,
      missionsFaceUp: missions.slice(0, SFD_MISSIONS_FACE_UP),
      missionDeck: missions.slice(SFD_MISSIONS_FACE_UP),
      level2Available: Object.fromEntries(SFD_MODULE_ORDER.map((m) => [m, true])) as Record<SfdModuleId, boolean>,
      friendOfThePeopleHolder: null,
      heroOfThePeopleHolder: null,
      orangeDie: null,
      choice: { kind: 'startingModules', playerId: p0 },
      setupPicks: {},
      tradeStationsVisitedThisTurn: [],
      tradeModuleUses: 0,
    },
    rng,
  ];
}
