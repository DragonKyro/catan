import type {
  CommodityGood,
  CommodityLocationId,
  PlayerId,
  TbDevCard,
  TradersBarbariansState,
} from '../../../types';
import { shuffle } from '../../../rng';
import type { TradersBarbariansBoardSetup } from './board';
import { TB_LOCATION_NEEDS, tbDeckCountsFor, tbLocationStackFor } from './constants';

// Setup: shuffle each location type's tokens face down (12 per stack at
// 3-4p, 18 per stack at 5-6p; all hexes of the same type share their stack)
// and the scenario's development cards (25 at 3-4p, 37 at 5-6p). Wagons go
// on the board with each player's setup city (see hooks.ts).
export function initialTradersBarbariansState(
  setup: TradersBarbariansBoardSetup,
  playerIds: PlayerId[],
  rngState: number,
): [TradersBarbariansState, number] {
  let rng = rngState;
  const stackSpec = tbLocationStackFor(playerIds.length);
  const stacksByType = {} as Record<CommodityLocationId, CommodityGood[]>;
  for (const id of ['quarry', 'castle', 'glassworks'] as const) {
    const tokens: CommodityGood[] = [];
    for (const [good, n] of Object.entries(stackSpec[id]) as Array<[CommodityGood, number]>) {
      for (let i = 0; i < n; i++) tokens.push(good);
    }
    let stack: CommodityGood[];
    [stack, rng] = shuffle(rng, tokens);
    stacksByType[id] = stack;
  }
  const locations = setup.locations.map((loc) => ({
    ...loc,
    stack: [...stacksByType[loc.id]],
    needs: [...TB_LOCATION_NEEDS[loc.id]],
  }));
  const deckSpec = tbDeckCountsFor(playerIds.length);
  const cards: TbDevCard[] = [];
  for (const [card, n] of Object.entries(deckSpec) as Array<[TbDevCard, number]>) {
    for (let i = 0; i < n; i++) cards.push(card);
  }
  let deck: TbDevCard[];
  [deck, rng] = shuffle(rng, cards);
  return [
    {
      locations,
      barbarians: [...setup.barbarians],
      wagons: {},
      deck,
      swiftJourney: Object.fromEntries(playerIds.map((id) => [id, { unplayed: 0, boughtThisTurn: 0 }])),
    },
    rng,
  ];
}
