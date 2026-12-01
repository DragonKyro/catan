import type { RivalsLocation } from '../../../../types';
import { shuffle } from '../../../../rng';
import type { RivalsCardDef, RivalsPlaceQuery, RivalsSetData } from '../types';
import {
  EXPLORERS,
  SEA_SET,
  discoveredCount,
  explorersOf,
  islandsAtLeast,
  newExplorersPlayer,
  seaPoints,
  seaVp,
  withExplorers,
} from './sea';

// The Era of Explorers — Age of Enlightenment pp. 7-10 (rules), 13-16 (card
// index), 12 (the Duel): 50 cards. 26 draw cards (2 stacks of 12 plus the
// face-up stack's 2 Shipyards), 4 event cards, and each player's 10 sea
// cards (the Explorer Harbor + 9 face down in a 3 × 3 grid; the Duel: 6 in
// 2 columns). Costs and symbols are read from the card pictures. The sea
// area's state and the sea cards' levels are in sea.ts; what the cards do
// in rules.ts.

// Beside a region directly adjacent to the Explorer Harbor: the harbor
// takes the left road position, so the regions above and below it (column 0).
const besideHarbor = (q: RivalsPlaceQuery, loc: RivalsLocation): boolean =>
  'at' in loc && loc.at === 'region' && loc.index === 0 && !!explorersOf(q.host.p);

// "Requires: At least 6 discovered sea cards or at least 2 level 3 islands."
// ASSUMPTION: the card index (p. 15) says "2 or more level 2 islands"; we
// follow the card picture (level 3).
export function explorerMetropolisAllowed(q: { p: RivalsPlaceQuery['host']['p'] }): boolean {
  const x = explorersOf(q.p);
  return discoveredCount(x) >= 6 || islandsAtLeast(x, 3) >= 2;
}

const seaCard = (id: string, name: string, text: string): RivalsCardDef => ({
  id,
  name,
  kind: 'extraordinarySite',
  placement: 'sea',
  cost: {},
  text,
});

const CARDS: Record<string, RivalsCardDef> = {
  // ----- Action cards (10) -----
  ambassador: {
    id: 'ambassador',
    name: 'Ambassador',
    kind: 'action',
    cost: {},
    attack: true,
    text: 'You get the advantage of discovering the Island of the Bards, the Island of the Scholars, or the Island of the Merchants another time. Requires: you have rotated the respective card at least to level 1.',
  },
  broadside: {
    id: 'broadside',
    name: 'Broadside',
    kind: 'action',
    cost: {},
    attack: true,
    text: 'Your opponent must either rotate 1 island card to the next lower level or lose 1 explorer ship (lay the ship marker on its side) — you choose. Requires: at least 2 cannon points.',
  },
  cartographer: {
    id: 'cartographer',
    name: 'Cartographer',
    kind: 'action',
    cost: {},
    text: 'View up to 2 of your face-down sea cards and/or switch the positions of any 2 sea cards of your choice in your principality. Requires: at least 1 sail point.',
  },
  lars: {
    id: 'lars',
    name: 'Lars the Naval Hero',
    kind: 'action',
    cost: {},
    text: 'When you fight against a pirate, the die roll is omitted and the pirate is defeated. Requires: at least 1 cannon point.',
  },
  navigator: {
    id: 'navigator',
    name: 'Navigator',
    kind: 'action',
    cost: {},
    text: 'Return 1 of your ships you have used for an action to your Explorer Harbor. You may perform another action with this ship. Requires: 2 sail points.',
  },

  // ----- Region expansions (4), tied to the Explorer Harbor -----
  landingStage: {
    id: 'landingStage',
    name: 'Landing Stage',
    kind: 'building',
    placement: 'region',
    cost: { brick: 1, wheat: 1 },
    unique: true,
    commerce: 1,
    canPlaceAt: besideHarbor,
    text: 'Building (1x): 1 commerce point. Place above or below a region directly adjacent to your Explorer Harbor. 1x during your turn: on a mission to the Island of the Bards, Scholars or Merchants, you may replace 1 of the resources you have to pay with 1 gold.',
  },
  shipyard: {
    id: 'shipyard',
    name: 'Shipyard',
    kind: 'building',
    placement: 'region',
    cost: { wood: 1, brick: 1, sheep: 1 },
    unique: true,
    cannon: 1,
    sail: 1,
    canPlaceAt: besideHarbor,
    text: 'Building (1x): 1 cannon point, 1 sail point. Place above or below a region directly adjacent to your Explorer Harbor. 1x during your turn: you may trade any 1 resource of your choice for 1 lumber or 1 wool.',
  },

  // ----- Metropolis (2): a center card on the city beside the harbor -----
  explorerMetropolis: {
    id: 'explorerMetropolis',
    name: 'Explorer Metropolis',
    kind: 'metropolis',
    cost: { brick: 2, wheat: 2, ore: 2 },
    unique: true,
    vp: 2,
    canPlaceAt: (q, loc) => 'at' in loc && loc.at === 'metropolis' && loc.settlementIndex === 0 && explorerMetropolisAllowed(q.host),
    text: 'Metropolis (1x): 2 VP on top of its city’s 2. Place on the city adjacent to the Explorer Harbor. Requires: at least 6 discovered sea cards or at least 2 level 3 islands.',
  },

  // ----- Settlement/city expansions (6) -----
  armory: {
    id: 'armory',
    name: 'Armory',
    kind: 'building',
    cost: { brick: 1, ore: 1 },
    strength: 1,
    cannon: 1,
    text: 'Building: 1 strength point, 1 cannon point.',
  },
  sailmakersShop: {
    id: 'sailmakersShop',
    name: 'Sailmakers’ Shop',
    kind: 'building',
    cost: { brick: 1, wheat: 1 },
    commerce: 1,
    sail: 1,
    text: 'Building: 1 commerce point, 1 sail point.',
  },

  // ----- City expansions (4) -----
  cannonFoundry: {
    id: 'cannonFoundry',
    name: 'Cannon Foundry',
    kind: 'cityBuilding',
    cost: { ore: 2, wood: 1, brick: 1 },
    unique: true,
    vp: 1,
    strength: 1,
    cannon: 2,
    text: 'City building (1x): 1 VP, 1 strength point, 2 cannon points. 1x during your turn: if you lose against a pirate, you may repeat the die roll once.',
  },
  astronomer: {
    id: 'astronomer',
    name: 'Astronomer',
    kind: 'unitOther',
    placement: 'city',
    cost: { wheat: 2, brick: 1, sheep: 1 },
    unique: true,
    vp: 1,
    sail: 2,
    text: 'Unit (1x), in a city: 1 VP, 2 sail points. 1x during your turn: if you have discovered fewer sea cards than your opponent, you may pay 1 gold to carry out a second journey of exploration.',
  },

  // ----- Sea cards (each player's 10; not in the draw stacks) -----
  explorerHarbor: seaCard(
    'explorerHarbor',
    'Explorer Harbor',
    'Building an explorer ship costs 1 lumber and 1 wool (stand the ship marker upright). You may only make 1 discovery during each of your turns.',
  ),
  islandOfTheBards: seaCard(
    'islandOfTheBards',
    'Island of the Bards',
    'Discovery: your opponent shows you their hand of cards, from which you may draw 1 action card or unit into your hand. Mission: pay 2 grain to rotate the card to the next higher level. Levels: 2 skill · +1 commerce · +1 VP.',
  ),
  islandOfTheForgottenTribe: seaCard(
    'islandOfTheForgottenTribe',
    'Island of the Forgotten Tribe',
    'Discovery: return the ship to the Explorer Harbor; you may carry out 1 additional mission. Mission: roll the production die! 1: Reef — you lose your ship. 2-4: Event — roll the event die. 5-6: Treasure — rotate the card to the next higher level. Levels: 2 resources · 2 resources · 1 VP.',
  ),
  islandOfTheMerchants: seaCard(
    'islandOfTheMerchants',
    'Island of the Merchants',
    'Discovery: you may immediately trade any 1 resource of your choice for any 2 other resources of your choice. Mission: pay 2 wool to rotate the card to the next higher level. Levels: 1 commerce · 2 commerce · +1 VP.',
  ),
  islandOfTheScholars: seaCard(
    'islandOfTheScholars',
    'Island of the Scholars',
    'Discovery: you may choose up to 2 cards from any 1 draw stack of your choice and draw them into your hand. Mission: pay 2 lumber to rotate the card to the next higher level. Levels: 1 strength · +1 progress · +1 VP.',
  ),
  cimmarone: seaCard(
    'cimmarone',
    'Cimmarone',
    'Pirate, strength 6. Discovery / Mission: pay 1 gold or fight — roll the production die and add your cannons. More: rotate the card and take the bounty (1 resource · 2 resources · 1 VP). Less: you lose your ship. Tie: roll again.',
  ),
  jean: seaCard(
    'jean',
    'Jean',
    'Pirate, strength 8. Discovery / Mission: pay 2 resources or fight — roll the production die and add your cannons. More: rotate the card and take the bounty (1 resource · 2 resources · 1 VP). Less: you lose your ship. Tie: roll again.',
  ),
  haidaoChang: seaCard(
    'haidaoChang',
    'Haidao Chang',
    'Pirate, strength 5. Discovery / Mission: pay 1 gold or fight — roll the production die and add your cannons. More: rotate the card and take the bounty (1 resource · 2 resources · 1 VP). Less: you lose your ship. Tie: roll again.',
  ),
  shipwreck: seaCard('shipwreck', 'Shipwreck', 'Discovery: you receive any 1 resource of your choice. Missions to the Shipwreck are not possible.'),
};

export const ERA_OF_EXPLORERS: RivalsSetData = {
  id: 'eraOfExplorers',
  name: 'Era of Explorers',
  fullName: 'The Era of Explorers',
  book: 'ageOfEnlightenment',
  ready: true,
  cards: CARDS,
  // ASSUMPTION: the pictures show a half moon on one Ambassador and one
  // Armory; like the Basic Set, every other card with 2 copies has one
  // with a half moon, and the 3-copy cards one of three.
  drawCards: [
    { cardId: 'ambassador', count: 1 },
    { cardId: 'ambassador', count: 1, halfMoon: true },
    { cardId: 'broadside', count: 1 },
    { cardId: 'broadside', count: 1, halfMoon: true },
    { cardId: 'cartographer', count: 1 },
    { cardId: 'cartographer', count: 1, halfMoon: true },
    { cardId: 'lars', count: 1 },
    { cardId: 'lars', count: 1, halfMoon: true },
    { cardId: 'navigator', count: 1 },
    { cardId: 'navigator', count: 1, halfMoon: true },
    { cardId: 'landingStage', count: 1 },
    { cardId: 'landingStage', count: 1, halfMoon: true },
    { cardId: 'explorerMetropolis', count: 1 },
    { cardId: 'explorerMetropolis', count: 1, halfMoon: true },
    { cardId: 'armory', count: 2 },
    { cardId: 'armory', count: 1, halfMoon: true },
    { cardId: 'sailmakersShop', count: 2 },
    { cardId: 'sailmakersShop', count: 1, halfMoon: true },
    { cardId: 'cannonFoundry', count: 1 },
    { cardId: 'cannonFoundry', count: 1, halfMoon: true },
    { cardId: 'astronomer', count: 1 },
    { cardId: 'astronomer', count: 1, halfMoon: true },
    // The face-up expansion stack of the Theme Game (p. 7).
    { cardId: 'shipyard', count: 1, faceUp: true },
    { cardId: 'shipyard', count: 1, faceUp: true, halfMoon: true },
  ],
  events: [
    { cardId: 'friendshipBetweenPeoples', count: 1 },
    { cardId: 'friendshipBetweenPeoples', count: 1, halfMoon: true },
    { cardId: 'mostSuccessfulExplorer', count: 1 },
    { cardId: 'mostSuccessfulExplorer', count: 1, halfMoon: true },
  ],
  eventDefs: {
    friendshipBetweenPeoples: {
      name: 'Friendship Between Peoples',
      text: 'Each player receives any 1 resource of their choice for each island card they have rotated at least to the next higher level (resources that don’t fit are lost).',
    },
    mostSuccessfulExplorer: {
      name: 'Most Successful Explorer',
      text: 'The player who discovered the most sea cards in their principality (at least 1) may draw up to 2 cards from any 1 draw stack of their choice. Tie: each player may draw 1 card; the player whose turn it is begins.',
    },
  },
  duelEvents: ['mostSuccessfulExplorer', 'friendshipBetweenPeoples'],
  themeGame: {
    description:
      'Explore the 9 sea cards beside your Explorer Harbor with up to 3 explorer ships: discover islands, pirates and shipwrecks, then go on missions to rotate them — the first to bring an island or pirate to level 3 earns its victory point. Sail points give your ships their range, cannon points beat pirates. 12 VP wins.',
    vp: 12,
  },
  // Each player's Explorer Harbor (beside their left settlement, in place of
  // the road there) and their sea cards shuffled face down: 3 × 3, or in the
  // Duel the 6 without a half moon in 2 columns (p. 12). 1 explorer ship
  // built, 2 lying on their side.
  setup: (r, ctx) => {
    let rng = ctx.rng;
    const cards = SEA_SET.filter((c) => !ctx.duel || !c.halfMoon).map((c) => c.cardId);
    const cols = ctx.duel ? 2 : 3;
    const principalities = { ...r.principalities };
    for (const pid of ctx.players) {
      let order: string[];
      [order, rng] = shuffle(rng, cards);
      principalities[pid] = withExplorers(principalities[pid]!, newExplorersPlayer(order, cols));
    }
    return [{ ...r, principalities }, rng];
  },
  // Level 3 sea cards (1 VP each).
  vp: seaVp,
  // Islands' symbols at their level.
  points: (p, kind) => seaPoints(p, kind),
};

export { EXPLORERS };
