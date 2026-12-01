import type {
  SfdGood,
  SfdMissionCard,
  SfdModuleId,
  SfdPirateDamage,
  SfdPlayerSymbol,
  SfdResource,
  SfdSectorCard,
  SfdStack,
  SfdTradeOffer,
} from '../../types';

// Catan: Starfarers Duel — components and numbers from the 2024 rulebook
// (`docs/catan starfarers duel.pdf`, pages cited as p. N). The rulebook shows
// only some of the cards (the Overview sheet and the card list aren't part of
// it): every card it pictures is transcribed below as printed; the rest of each
// deck is marked ASSUMPTION, keeping to the card kinds, prices and rewards the
// pictured cards use.

export const SFD_SECTOR_SIZE = 9; // "A sector stack must always have 9 cards" (p. 7)
export const SFD_SECTOR_COUNT = 4; // the four spaces of the sector board (p. 3)
// The starting player receives 22 astro, the other player 25 (p. 3).
export const SFD_STARTING_ASTRO: readonly [number, number] = [22, 25];
export const SFD_MAX_TECH = 4; // "The lab may always hold up to 4 tech" (p. 5)
export const SFD_MAX_BOOSTERS = 3; // three booster slots (p. 10)
export const SFD_MAX_CANNONS = 3; // three cannon slots (p. 10)
export const SFD_HANGAR_SLOTS = 2; // never more than 2 ships in the hangar (p. 10)
export const SFD_PIRATE_TOLL = 3; // pay 3 astro and continue your flight (p. 8)
export const SFD_SPECIAL_CARD_MIN = 3; // Friend / Hero of the People need 3 icons (pp. 7, 9)
export const SFD_MISSIONS_FACE_UP = 3; // always 3 missions available (p. 8)

// ASSUMPTION: the faces of the orange (production / flight speed) and blue
// (combat) dice. The rulebook never lists them, but every number it prints on
// a colony planet or a module is 1, 2 or 3, and the largest flight speed (three
// level 2 boosters = 6, plus the die) then equals one sector stack's 9 cards —
// so both dice are read as the usual CATAN 1-3 dice (each number twice).
export const SFD_DIE_FACES: readonly number[] = [1, 1, 2, 2, 3, 3];

// Building costs (pp. 10-11; "the cost is shown on the back of the item").
export const SFD_COSTS: Record<
  'colonyShip' | 'tradeShip' | 'booster1' | 'booster2' | 'cannon1' | 'cannon2' | 'module1' | 'module2',
  Partial<Record<SfdGood, number>>
> = {
  colonyShip: { ore: 1, fuel: 1, food: 1 },
  tradeShip: { ore: 1, fuel: 1, goods: 1 },
  booster1: { fuel: 2 },
  booster2: { fuel: 2, tech: 1 }, // + a level 1 booster, which it replaces
  cannon1: { carbon: 2 },
  cannon2: { carbon: 2, tech: 1 }, // + a level 1 cannon, which it replaces
  module1: { ore: 1, carbon: 1, food: 1 },
  module2: { ore: 1, carbon: 1, food: 2 },
};

// The six modules (pp. 2-3, 5-6, 10-11). The rulebook names Storage, Command,
// Production and Science and gives their numbers; the other two are known only
// from their pictured faces (p. 3) — the Overview sheet that explains them
// isn't in the rulebook.
export const SFD_MODULE_ORDER: readonly SfdModuleId[] = ['command', 'storage', 'production', 'science', 'trade', 'sensor'];

export const SFD_MODULE_NAMES: Record<SfdModuleId, string> = {
  command: 'Command module',
  storage: 'Storage module',
  production: 'Production module',
  science: 'Science module',
  trade: 'Trade module',
  sensor: 'Sensor module',
};

// Flight actions per flight by Command module level (p. 6: 2 / 3 / 4).
export const SFD_FLIGHT_ACTIONS: readonly [number, number, number] = [2, 3, 4];
// Resources per cargo bay by Storage module level (p. 5: 2 / 3 / 4).
export const SFD_STORAGE: readonly [number, number, number] = [2, 3, 4];

// Production and Science modules produce 1 trade good / 1 tech when the orange
// die shows one of their numbers (p. 5). Each player's level 1 modules carry
// their own numbers (p. 3, the sun player's starship: Production 2, Science 3;
// p. 4 the moon player's Production 3; p. 11 a level 1 Science on 2), and the
// shared level 2 Science module covers 2 and 3 (p. 11).
// ASSUMPTION: the level 2 Production module likewise covers 2 and 3 (both level
// 1 numbers), as level 2 Science does — it isn't pictured.
export const SFD_MODULE_NUMBERS: Record<'production' | 'science', Record<SfdPlayerSymbol, readonly number[]> & { level2: readonly number[] }> = {
  production: { sun: [2], moon: [3], level2: [2, 3] },
  science: { sun: [3], moon: [2], level2: [2, 3] },
};

// ASSUMPTION: the Trade module's face (p. 3) shows 3 astro, a "1x" exchange
// arrow, a resource of your choice and a person: read as "once per turn, in
// your Trade and Build phase, pay your opponent 3 astro and take 1 resource of
// your choice from their cargo bays". Its level 2 version is not pictured; it
// is taken to allow the trade twice per turn (level 2 modules "increase level 1
// benefits", p. 10).
export const SFD_TRADE_MODULE_PRICE = 3;
export const SFD_TRADE_MODULE_USES: readonly [number, number, number] = [0, 1, 2];

// ASSUMPTION: the Sensor module's face (p. 3) shows an eye, a "2" and two
// arrows to the top and the bottom of a card stack: read as "once per flight,
// before your opponent reveals the next card, look at the top 2 cards of the
// sector stack and put each one back on top or under the stack". It costs no
// flight action (the face shows none). The level 2 version is not pictured; it
// is taken to show 3 cards.
export const SFD_SENSOR_CARDS: readonly [number, number, number] = [0, 2, 3];

// Starting colonies (p. 3): the sun player's Megrez VII (1: fuel) and the moon
// player's Alioth VIII (1: carbon). ASSUMPTION: the starting player (first in
// turn order) plays the sun symbol — the rulebook doesn't say who takes which.
export const SFD_STARTING_COLONIES: Record<SfdPlayerSymbol, { name: string; die: number; resource: SfdResource }> = {
  sun: { name: 'Megrez VII', die: 1, resource: 'fuel' },
  moon: { name: 'Alioth VIII', die: 1, resource: 'carbon' },
};

// ---------------------------------------------------------------------------
// Sector cards (p. 3: five stacks by the symbol in the lower left corner).
// ---------------------------------------------------------------------------

function colony(id: string, name: string, resource: SfdResource, die: number, stack: SfdStack = 'base'): SfdSectorCard {
  return { id, kind: 'colonyPlanet', name, stack, resource, die };
}
function tradePlanet(
  id: string,
  name: string,
  good: SfdGood,
  price: number,
  station: boolean,
  stack: SfdStack = 'base',
): SfdSectorCard {
  return { id, kind: 'tradePlanet', name, stack, trade: { good, price, direction: 'both' }, station };
}
function outpost(id: string, name: string, trade: SfdTradeOffer, station: boolean, stack: SfdStack = 'base'): SfdSectorCard {
  return { id, kind: 'outpost', name, stack, trade, station };
}
function target(id: string, name: SfdMissionCard['planetName'], stack: SfdStack = 'base'): SfdSectorCard {
  return { id, kind: 'targetPlanet', name, stack };
}
function pirate(id: string, cannons: number, fame: number, damage?: SfdPirateDamage, stack: SfdStack = 'base'): SfdSectorCard {
  return {
    id,
    kind: 'pirate',
    name: 'Pirate',
    stack,
    pirateCannons: cannons,
    fameReward: fame,
    ...(damage ? { damage } : {}),
  };
}
function asteroid(id: string, stack: SfdStack = 'base'): SfdSectorCard {
  return { id, kind: 'asteroid', name: 'Asteroid field', stack };
}

// The stack without a symbol: 36 cards, dealt into the four starting sectors
// of 9 cards each (p. 3).
export const SFD_BASE_SECTOR_CARDS: readonly SfdSectorCard[] = [
  // Pictured, as printed:
  colony('heka-ii', 'Heka II', 'ore', 2), // p. 5
  colony('dubhe-iv', 'Dubhe IV', 'carbon', 2), // p. 5
  colony('phekda-vi', 'Phekda VI', 'food', 1), // p. 7
  tradePlanet('kopernikus-ii', 'Kopernikus II', 'tech', 3, false), // p. 6
  tradePlanet('saiph-vi', 'Saiph VI', 'food', 3, true), // p. 6
  tradePlanet('litigus-ix', 'Litigus IX', 'fuel', 1, false), // p. 6
  tradePlanet('betelgeuze-vi', 'Betelgeuze VI', 'carbon', 3, true), // pp. 6-7
  tradePlanet('laedel-x', 'Laedel X', 'ore', 4, false), // p. 6
  tradePlanet('algol-x', 'Algol X', 'ore', 3, true), // p. 9
  tradePlanet('mintaka-ii', 'Mintaka II', 'fuel', 3, true), // p. 9
  // p. 6: "Buy OR sell any 1 resource for 3 Astro" (1x, no trade-station icon).
  outpost('trading-starship', 'Trading starship', { good: 'anyResource', price: 3, direction: 'both', uses: 1 }, false),
  target('andromeda-1', 'Andromeda'), // p. 7
  target('kassiopeia-1', 'Kassiopeia'), // p. 7
  target('perseus-1', 'Perseus'), // p. 7
  target('mestor-1', 'Mestor'), // p. 7
  pirate('pirate-1', 2, 1), // p. 8: 2 cannons; win: a resource + 1 fame; lose: the flight ends
  asteroid('asteroid-1'), // p. 7
  // ASSUMPTION: the other 19 cards of the stack (not pictured).
  colony('base-colony-ore-1', 'Ore colony planet', 'ore', 1),
  colony('base-colony-ore-3', 'Ore colony planet', 'ore', 3),
  colony('base-colony-fuel-2', 'Fuel colony planet', 'fuel', 2),
  colony('base-colony-fuel-3', 'Fuel colony planet', 'fuel', 3),
  colony('base-colony-carbon-3', 'Carbon colony planet', 'carbon', 3),
  colony('base-colony-food-2', 'Food colony planet', 'food', 2),
  colony('base-colony-food-3', 'Food colony planet', 'food', 3),
  tradePlanet('base-trade-goods', 'Trade goods planet', 'goods', 3, true),
  target('andromeda-2', 'Andromeda'),
  target('kassiopeia-2', 'Kassiopeia'),
  target('perseus-2', 'Perseus'),
  target('mestor-2', 'Mestor'),
  pirate('pirate-2', 1, 1),
  pirate('pirate-3', 2, 1),
  pirate('pirate-4', 2, 1),
  pirate('pirate-5', 3, 1, 'cannon'),
  pirate('pirate-6', 3, 1, 'booster'),
  asteroid('asteroid-2'),
  asteroid('asteroid-3'),
];

// The reserve deck: stacks I-IV, shuffled separately and piled with I on top
// and IV at the bottom (p. 3). The rulebook pictures two of their cards: the
// Scientists' outpost from stack I ("Sell 1 tech for 4 Astro", 1x, p. 6) and
// the Merchant outpost from stack III ("Sell any 1 resource for 3 Astro up to
// two times", pp. 6, 9).
// ASSUMPTION: the size of each stack (8) and every other card in them — later
// stacks carry stronger pirates and the outposts with the better trades.
export const SFD_RESERVE_CARDS: Record<Exclude<SfdStack, 'base'>, readonly SfdSectorCard[]> = {
  I: [
    outpost('scientists-outpost', "Scientists' outpost", { good: 'tech', price: 4, direction: 'sell', uses: 1 }, true, 'I'),
    colony('i-colony-ore-2', 'Ore colony planet', 'ore', 2, 'I'),
    colony('i-colony-food-2', 'Food colony planet', 'food', 2, 'I'),
    colony('i-colony-fuel-1', 'Fuel colony planet', 'fuel', 1, 'I'),
    tradePlanet('i-trade-tech', 'Tech trade planet', 'tech', 3, true, 'I'),
    target('andromeda-3', 'Andromeda', 'I'),
    pirate('pirate-i', 3, 1, undefined, 'I'),
    asteroid('asteroid-i', 'I'),
  ],
  II: [
    outpost('ii-outpost', 'Supply outpost', { good: 'anyResource', price: 3, direction: 'buy', uses: 2 }, true, 'II'),
    colony('ii-colony-carbon-1', 'Carbon colony planet', 'carbon', 1, 'II'),
    colony('ii-colony-ore-3', 'Ore colony planet', 'ore', 3, 'II'),
    colony('ii-colony-fuel-2', 'Fuel colony planet', 'fuel', 2, 'II'),
    tradePlanet('ii-trade-goods', 'Trade goods planet', 'goods', 3, true, 'II'),
    target('kassiopeia-3', 'Kassiopeia', 'II'),
    pirate('pirate-ii', 4, 1, 'booster', 'II'),
    asteroid('asteroid-ii', 'II'),
  ],
  III: [
    outpost('merchant-outpost', 'Merchant outpost', { good: 'anyResource', price: 3, direction: 'sell', uses: 2 }, true, 'III'),
    colony('iii-colony-food-3', 'Food colony planet', 'food', 3, 'III'),
    colony('iii-colony-carbon-2', 'Carbon colony planet', 'carbon', 2, 'III'),
    colony('iii-colony-fuel-3', 'Fuel colony planet', 'fuel', 3, 'III'),
    tradePlanet('iii-trade-tech', 'Tech trade planet', 'tech', 3, true, 'III'),
    target('perseus-3', 'Perseus', 'III'),
    pirate('pirate-iii', 4, 2, 'cannon', 'III'),
    asteroid('asteroid-iii', 'III'),
  ],
  IV: [
    outpost('iv-outpost', 'Exchange outpost', { good: 'anyResource', price: 3, direction: 'both', uses: 2 }, true, 'IV'),
    colony('iv-colony-ore-1', 'Ore colony planet', 'ore', 1, 'IV'),
    colony('iv-colony-carbon-3', 'Carbon colony planet', 'carbon', 3, 'IV'),
    colony('iv-colony-food-1', 'Food colony planet', 'food', 1, 'IV'),
    tradePlanet('iv-trade-food', 'Food trade planet', 'food', 3, true, 'IV'),
    target('mestor-3', 'Mestor', 'IV'),
    pirate('pirate-iv', 5, 2, 'module', 'IV'),
    asteroid('asteroid-iv', 'IV'),
  ],
};

// ---------------------------------------------------------------------------
// Mission cards 1-15 (p. 3: "Take cards 1-15").
// ---------------------------------------------------------------------------

function mission(
  number: number,
  planetName: SfdMissionCard['planetName'],
  cost: SfdMissionCard['cost'],
  reward: Partial<Pick<SfdMissionCard, 'rewardAstro' | 'rewardResources' | 'rewardTech' | 'vpIcon' | 'friendshipIcon' | 'fameIcon'>>,
): SfdMissionCard {
  return {
    id: `m${number}`,
    number,
    planetName,
    cost,
    rewardAstro: reward.rewardAstro ?? 0,
    ...(reward.rewardResources ? { rewardResources: reward.rewardResources } : {}),
    ...(reward.rewardTech ? { rewardTech: reward.rewardTech } : {}),
    vpIcon: reward.vpIcon ?? 0,
    friendshipIcon: reward.friendshipIcon ?? 0,
    fameIcon: reward.fameIcon ?? 0,
  };
}

export const SFD_MISSIONS: readonly SfdMissionCard[] = [
  // Pictured, as printed:
  mission(1, 'Kassiopeia', { carbon: 1, astro: 5 }, { vpIcon: 1 }), // p. 7
  mission(2, 'Mestor', { fuel: 1, ore: 1, astro: 2 }, { vpIcon: 1 }), // p. 7
  mission(13, 'Perseus', { ore: 2, tech: 1 }, { rewardAstro: 7, fameIcon: 1 }), // p. 8
  // ASSUMPTION: missions 3-12, 14 and 15 aren't pictured; they mix the same
  // kinds of costs and rewards (resources, tech and astro for a VP, friendship
  // or fame icon and/or a one-time payout), about four per target planet.
  mission(3, 'Andromeda', { food: 1, goods: 1, astro: 3 }, { vpIcon: 1 }),
  mission(4, 'Perseus', { carbon: 1, fuel: 1, astro: 3 }, { vpIcon: 1 }),
  mission(5, 'Andromeda', { ore: 1, tech: 1 }, { rewardAstro: 6, friendshipIcon: 1 }),
  mission(6, 'Kassiopeia', { food: 2, tech: 1 }, { rewardAstro: 6, fameIcon: 1 }),
  mission(7, 'Mestor', { goods: 2 }, { rewardAstro: 5, friendshipIcon: 1 }),
  mission(8, 'Perseus', { food: 1, carbon: 1, astro: 2 }, { friendshipIcon: 1, fameIcon: 1 }),
  mission(9, 'Andromeda', { fuel: 2, tech: 1 }, { vpIcon: 1, rewardAstro: 2 }),
  mission(10, 'Kassiopeia', { goods: 1, fuel: 1, tech: 1 }, { vpIcon: 1 }),
  mission(11, 'Mestor', { carbon: 2, ore: 1 }, { vpIcon: 1 }),
  mission(12, 'Andromeda', { ore: 1, carbon: 1, food: 1 }, { fameIcon: 1, friendshipIcon: 1 }),
  mission(14, 'Kassiopeia', { ore: 1, food: 1, astro: 3 }, { fameIcon: 1, rewardTech: 1 }),
  mission(15, 'Mestor', { tech: 2, astro: 2 }, { vpIcon: 1 }),
];
