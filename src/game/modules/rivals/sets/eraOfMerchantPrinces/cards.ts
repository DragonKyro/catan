import type { RivalsCardDef, RivalsSetData } from '../types';

// The Era of Merchant Princes — Age of Darkness pp. 6, 12-15 (30 cards; the
// card index calls it "The Era of Master Merchants"): 24 cards in 2 draw
// stacks of 12, the 2 Commercial Harbors in the face-up expansion stack, 4
// event cards. The Commercial Harbor and the Merchant's Residences fight for
// the Trade Advantage; Maritime Trade Monopolies, Hergild, Gero and the Ship
// Builder make trade ships count; the Commercial Metropolis (a center card
// on a city) is worth 2 VP more. 12 VP wins. Effects: rules.ts.
//
// Costs and symbols are read from the card pictures (pp. 12-15). The
// Residences, like every rotating card here, are built upright (no
// symbols, the book's "level 0") and rotate to 1, 2, 3. Half moons: the
// pictured copy's; ASSUMPTION — of the cards with 2 copies (Maritime Trade
// Monopoly, Trading Post, Commercial Harbor, Craft Guild, Lighthouse and the
// Fortunate Trade Voyage) one copy has the half moon and one doesn't.

const CARDS: Record<string, RivalsCardDef> = {
  // --- Action cards (8) ---
  gero: {
    id: 'gero',
    name: 'Gero the Master Merchant',
    kind: 'action',
    cost: {},
    text: 'Requires at least 2 trade ships. Take any 1 or 2 resources of your choice.',
  },
  guildMaster: {
    id: 'guildMaster',
    name: 'Guild Master',
    kind: 'action',
    cost: {},
    requiresBuilding: ['craftGuild'],
    text: 'Requires Craft Guild. Take up to 2 resources of your choice.',
  },
  hergild: {
    id: 'hergild',
    name: 'Hergild the Master Merchant',
    kind: 'action',
    cost: {},
    text: 'Requires Commercial Harbor or at least 2 trade ships. This turn, trade each resource you have a trade ship for at 1:1, as often as you like.',
  },
  maritimeTradeMonopoly: {
    id: 'maritimeTradeMonopoly',
    name: 'Maritime Trade Monopoly',
    kind: 'action',
    cost: {},
    attack: true,
    text: 'For each trade ship you have more than your opponent, demand 1 resource from them — at most 2.',
  },
  mendicants: {
    id: 'mendicants',
    name: 'Mendicants',
    kind: 'action',
    cost: {},
    attack: true,
    text: 'If your opponent has the Trade Advantage, demand 1 resource from them; if they also have more VP than you, up to 2.',
  },
  tacticalRetreat: {
    id: 'tacticalRetreat',
    name: 'Tactical Retreat',
    kind: 'action',
    cost: {},
    attack: true,
    text: 'Remove one of the buildings you placed in your opponent’s principality: take any 2 resources of your choice, 1 of them from your opponent.',
  },
  tradeMonopoly: {
    id: 'tradeMonopoly',
    name: 'Trade Monopoly',
    kind: 'action',
    cost: {},
    attack: true,
    requiresBuilding: ['commercialHarbor'],
    text: 'Requires Commercial Harbor. Demand 1, 2 or 3 resources of one type from your opponent and give them 1 resource of your choice in return.',
  },

  // --- Metropolis (center card) (1) ---
  commercialMetropolis: {
    id: 'commercialMetropolis',
    name: 'Commercial Metropolis',
    kind: 'metropolis',
    cost: { wood: 2, brick: 2, sheep: 2 },
    // 4 VP with the city underneath.
    vp: 2,
    text: 'Metropolis on a city: 2 VP (4 with the city). Requires: a Residence at its highest level or 6 commerce points.',
  },

  // --- Road complements (3) ---
  brigandCamp: {
    id: 'brigandCamp',
    name: 'Brigand Camp',
    kind: 'building',
    placement: 'road',
    foreign: true,
    cost: { sheep: 1, gold: 1 },
    modifyTotal: (_q, _self, kind, total) => (kind === 'commerce' ? Math.max(0, total - 1) : total),
    text: 'Place on a free road of your opponent: their commerce points −1 (not below 0). Each time their Marketplace brings them a resource, you receive 1 gold.',
  },
  tradingPost: {
    id: 'tradingPost',
    name: 'Trading Post',
    kind: 'building',
    placement: 'road',
    cost: { wheat: 1, sheep: 1 },
    commerce: 1,
    text: 'Place on a free road of your own: 1 commerce. Once per turn, trade 1 resource between the two regions beside its road at 1:1.',
  },

  // --- Region expansions (2) ---
  clothMerchantsResidence: {
    id: 'clothMerchantsResidence',
    name: 'Cloth Merchant’s Residence',
    kind: 'building',
    placement: 'region',
    regionType: 'sheep',
    cost: {},
    levels: { max: 4, start: 1, points: { commerce: [0, 1, 2, 3] }, names: ['level 0', 'level 1', 'level 2', 'level 3'] },
    text: 'Residence beside a pasture region (built at level 0). Pay 2 wool from that pasture to rotate it to the next level: 1, 2, 3 commerce. Requires: City.',
  },
  paperMerchantsResidence: {
    id: 'paperMerchantsResidence',
    name: 'Paper Merchant’s Residence',
    kind: 'building',
    placement: 'region',
    regionType: 'wood',
    cost: {},
    levels: { max: 4, start: 1, points: { commerce: [0, 1, 1, 1], progress: [0, 0, 1, 1], vp: [0, 0, 0, 1] }, names: ['level 0', 'level 1', 'level 2', 'level 3'] },
    text: 'Residence beside a forest region (built at level 0). Pay 2 lumber from that forest to rotate it: 1 commerce; + 1 progress; + 1 VP. Requires: City.',
  },

  // --- Settlement/city expansions (4; the Pirate Ship is the Era of Gold's) ---
  wainwright: {
    id: 'wainwright',
    name: 'Wainwright',
    kind: 'building',
    cost: { wood: 1, ore: 1 },
    commerce: 1,
    text: 'Building: 1 commerce. Once per turn: move resources between two of your regions of the same type, or trade 3 resources of your choice for 1 other resource.',
  },
  olaf: {
    id: 'olaf',
    name: 'Olaf the Merchant Ship Captain',
    kind: 'unitHero',
    cost: { wheat: 1, sheep: 1 },
    commerce: 1,
    skill: 1,
    text: 'Hero: 1 commerce, 1 skill. In a later turn, demand 1 or 2 resources from your opponent and give them 1 of your choice; then Olaf goes to the discard pile.',
  },
  shipBuilder: {
    id: 'shipBuilder',
    name: 'Ship Builder',
    kind: 'unitOther',
    unique: true,
    cost: { sheep: 1, ore: 1 },
    skill: 1,
    // Every ship costs 1 lumber or 1 wool less (ASSUMPTION: ships = trade
    // ships, the Pirate Ship and the Caravel).
    discount: {
      applies: (t) => t.kind === 'unitTradeShip' || t.id === 'pirateShip' || t.id === 'caravel',
      resources: ['wood', 'sheep'],
    },
    text: 'Unit (1x): 1 skill. Each ship you build costs 1 lumber or 1 wool less. For 1 gold, take a trade ship from the discard pile into your hand (as often as you like).',
  },

  // --- City expansions (8) ---
  commercialHarbor: {
    id: 'commercialHarbor',
    name: 'Commercial Harbor',
    kind: 'cityBuilding',
    unique: true,
    cost: { wheat: 2, sheep: 2, brick: 1 },
    commerce: 1,
    vp: 1,
    text: 'City building (1x): 1 VP, 1 commerce. Once per turn: turn 1 of your Residences back 1 level and take any 2 resources of your choice.',
  },
  craftGuild: {
    id: 'craftGuild',
    name: 'Craft Guild',
    kind: 'cityBuilding',
    unique: true,
    cost: { ore: 3, wood: 1, brick: 1 },
    vp: 1,
    text: 'City building (1x): 1 VP. When built, rotate each of your Residences to the next level; if none can be rotated, take any 2 resources instead.',
  },
  lighthouse: {
    id: 'lighthouse',
    name: 'Lighthouse',
    kind: 'cityBuilding',
    cost: { brick: 2, wood: 1, ore: 1 },
    vp: 1,
    text: 'City building: 1 VP. Once per turn, a trade ship right beside it trades at 1:1. You lose no trade ship on Capricious Sea. Requires: Commercial Harbor or 2 trade ships.',
  },
  masterMerchantsAlliance: {
    id: 'masterMerchantsAlliance',
    name: 'Master Merchants’ Alliance',
    kind: 'cityBuilding',
    cost: { wheat: 2, wood: 1, brick: 1 },
    vp: 1,
    text: 'City building: 1 VP. Each time your opponent trades 2 or 3 resources of one type for 1 other resource, you receive 1 resource of the type they paid.',
  },
  tradingStation: {
    id: 'tradingStation',
    name: 'Trading Station',
    kind: 'cityBuilding',
    foreign: true,
    cost: { brick: 1, sheep: 1 },
    requiresBuilding: ['commercialHarbor'],
    text: 'Place on a building site of an opponent’s city. Once per turn: for 1 gold, buy 1 resource of your choice from your opponent. Requires: Commercial Harbor.',
  },
};

export const ERA_OF_MERCHANT_PRINCES: RivalsSetData = {
  id: 'eraOfMerchantPrinces',
  name: 'Era of Merchant Princes',
  fullName: 'The Era of Merchant Princes',
  book: 'ageOfDarkness',
  ready: true,
  cards: CARDS,
  drawCards: [
    { cardId: 'gero', count: 1 },
    { cardId: 'guildMaster', count: 1, halfMoon: true },
    { cardId: 'hergild', count: 1, halfMoon: true },
    { cardId: 'maritimeTradeMonopoly', count: 1 },
    { cardId: 'maritimeTradeMonopoly', count: 1, halfMoon: true },
    { cardId: 'mendicants', count: 1, halfMoon: true },
    { cardId: 'tacticalRetreat', count: 1, halfMoon: true },
    { cardId: 'tradeMonopoly', count: 1 },
    { cardId: 'commercialMetropolis', count: 1, halfMoon: true },
    { cardId: 'brigandCamp', count: 1 },
    { cardId: 'tradingPost', count: 1 },
    { cardId: 'tradingPost', count: 1, halfMoon: true },
    { cardId: 'clothMerchantsResidence', count: 1, halfMoon: true },
    { cardId: 'paperMerchantsResidence', count: 1 },
    { cardId: 'wainwright', count: 1 },
    { cardId: 'olaf', count: 1 },
    // "See the Rivals for Catan rules for The Era of Gold."
    { cardId: 'pirateShip', count: 1, halfMoon: true },
    { cardId: 'shipBuilder', count: 1 },
    { cardId: 'craftGuild', count: 1 },
    { cardId: 'craftGuild', count: 1, halfMoon: true },
    { cardId: 'lighthouse', count: 1 },
    { cardId: 'lighthouse', count: 1, halfMoon: true },
    { cardId: 'masterMerchantsAlliance', count: 1 },
    { cardId: 'tradingStation', count: 1, halfMoon: true },
    { cardId: 'commercialHarbor', count: 1, faceUp: true },
    { cardId: 'commercialHarbor', count: 1, faceUp: true, halfMoon: true },
  ],
  events: [
    { cardId: 'capriciousSea', count: 1 },
    { cardId: 'fortunateTradeVoyage', count: 1 },
    { cardId: 'fortunateTradeVoyage', count: 1, halfMoon: true },
    { cardId: 'hourOfTheMasterMerchants', count: 1, halfMoon: true },
  ],
  eventDefs: {
    capriciousSea: {
      name: 'Capricious Sea',
      text: 'The production die decides. Calm Sea (1-4): each player takes 1 resource of choice per trade ship. Storm (5, 6): each player puts 1 of their trade ships under a matching stack (not with a Lighthouse).',
    },
    fortunateTradeVoyage: {
      name: 'Fortunate Trade Voyage',
      text: 'For 1 of their trade ships, each player receives up to 2 resources of the type that ship trades (the Large Trade Ship: of the region left or right of it).',
    },
    hourOfTheMasterMerchants: {
      name: 'Hour of the Master Merchants',
      text: 'Rotate each of your Residences to the next level; a Residence already at level 3 gives each region beside it 1 resource instead.',
    },
  },
  duelEvents: ['capriciousSea', 'fortunateTradeVoyage'],
  themeGame: {
    description:
      "The Commercial Harbor and the Merchants' Residences fight for the Trade Advantage; Maritime Trade Monopolies, the master merchants Hergild and Gero and the Ship Builder make trade ships count. 12 VP wins.",
    vp: 12,
  },
};
