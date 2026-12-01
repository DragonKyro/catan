import type { RivalsCardDef, RivalsCardQuery, RivalsSetData } from '../types';

// The Era of Intrigue — Age of Darkness pp. 6, 8-11 (28 cards: 24 in the two
// draw stacks of 12, 4 event cards; no face-up expansion stack). The clash
// of the Christian and the Odinist faiths: the Religious Dispute takes the
// hands of players with a city, Churches and Odin's Temples keep 2 cards
// each, the Great Thingstead (Church + Temple) ends the dispute and every
// attack card. 12 VP wins (the usual Theme Game target). Effects: rules.ts.
//
// Costs and symbols are read from the card pictures (pp. 8-11). Half moons:
// the pictured copy's; ASSUMPTION — for the cards with 2 copies (Bishop,
// Priestess of the Norns, Bishop's See, Church, Odin's Temple and both event
// cards) one copy has the half moon and one doesn't (the book pictures only
// one; the Duel list confirms it for Good Neighbors and Religious Dispute).

// Heroines (Red Light Tavern). ASSUMPTION: the book's list — Inga, Siglind,
// Judith, and in the Duel Irmgard and Marie.
const HEROINES = ['inga', 'siglind', 'judith', 'irmgard', 'marie'];
const heroines = (q: RivalsCardQuery): number => q.cards().filter((x) => !x.foreign && HEROINES.includes(x.def.id)).length;
const isUnitKind = (k: RivalsCardDef['kind']): boolean => k === 'unitHero' || k === 'unitTradeShip' || k === 'unitOther' || k === 'unitSage';

const CARDS: Record<string, RivalsCardDef> = {
  // --- Action cards (7) ---
  bishop: {
    id: 'bishop',
    name: 'Bishop',
    kind: 'action',
    cost: {},
    attack: true,
    requiresBuilding: ['church', 'bishopsSee'],
    text: 'Requires Church or Bishop’s See. Demand 1 gold from your opponent. In addition, receive as much gold as fits in one of your gold fields or your Gold Cache.',
  },
  michael: {
    id: 'michael',
    name: 'Michael the Master Builder',
    kind: 'action',
    cost: {},
    text: 'Play this card when you build a building: substitute 1, 2 or 3 of the resources it requires with 1 gold each (exactly 1 building).',
  },
  missionary: {
    id: 'missionary',
    name: 'Missionary',
    kind: 'action',
    cost: {},
    attack: true,
    requiresBuilding: ['church', 'bishopsSee'],
    text: 'Requires Church or Bishop’s See. Your opponent removes 1 of their heroes; place it in your principality or on the discard pile.',
  },
  odinsPriest: {
    id: 'odinsPriest',
    name: 'Odin’s Priest',
    kind: 'action',
    cost: {},
    attack: true,
    requiresBuilding: ['odinsTemple'],
    text: 'Requires Odin’s Temple. Your opponent shows you their hand and places all its action cards and units under matching stacks.',
  },
  priestessOfTheNorns: {
    id: 'priestessOfTheNorns',
    name: 'Priestess of the Norns',
    kind: 'action',
    cost: {},
    requiresBuilding: ['odinsFountain', 'odinsTemple'],
    text: 'Requires Odin’s Fountain or Temple. Choose 1 draw stack and take up to 2 cards of your choice from it.',
  },

  // --- Road complement (1) ---
  redLightTavern: {
    id: 'redLightTavern',
    name: 'Red Light Tavern',
    kind: 'building',
    placement: 'road',
    foreign: true,
    cost: { wood: 1, wheat: 1 },
    // In the settlements / cities beside its road, every unit with strength shows 1.
    modifyCard: (_q, self, target, kind, value) => {
      if (kind !== 'strength' || value <= 1 || target.foreign || !isUnitKind(target.def.kind)) return value;
      if ('at' in target.loc || !('at' in self.loc) || self.loc.at !== 'road') return value;
      const road = self.loc.index;
      return target.loc.settlementIndex === road - 1 || target.loc.settlementIndex === road ? 1 : value;
    },
    canPlaceAt: (q) => heroines(q.host) < 3,
    autoRemove: (q) => heroines(q) >= 3,
    text: 'Place on a free road of your opponent. In the settlements / cities beside it, each unit with strength points has only 1. Removal: the opponent has at least 3 heroines.',
  },

  // --- Region expansions (2) ---
  abbeyBrewery: {
    id: 'abbeyBrewery',
    name: 'Abbey Brewery',
    kind: 'building',
    placement: 'region',
    regionType: 'wheat',
    cost: {},
    // Built upright (no symbols); its sides: 2 commerce / 1 strength + 1 commerce / 2 strength.
    levels: { max: 4, start: 1, points: { commerce: [0, 2, 1, 0], strength: [0, 0, 1, 2] }, names: ['upright (no symbols)', '2 commerce', '1 strength + 1 commerce', '2 strength'] },
    text: 'Place beside a fields region. Pay 2 grain from that region to rotate it to any side: 2 commerce, 1 strength + 1 commerce, or 2 strength. Requires: City.',
  },
  reinerTheMiller: {
    id: 'reinerTheMiller',
    name: 'Reiner the Miller',
    kind: 'unitHero',
    placement: 'region',
    regionType: 'wheat',
    cost: { wheat: 1, gold: 1 },
    commerce: 1,
    text: 'Hero beside a fields region: 1 commerce. Trade grain of this region 2:1 for other resources; with a Grain Mill beside this region, also 1:1 once per turn.',
  },

  // --- Settlement/city expansions (5) ---
  greatThingstead: {
    id: 'greatThingstead',
    name: 'Great Thingstead',
    kind: 'extraordinarySite',
    placement: 'settlementCity',
    cost: { wood: 2, wheat: 2, sheep: 2 },
    vp: 2,
    text: 'Extraordinary site: 2 VP. Neither player may play attack cards; the event Religious Dispute affects nobody. Requires: Church and Odin’s Temple.',
  },
  odinsFountain: {
    id: 'odinsFountain',
    name: 'Odin’s Fountain',
    kind: 'extraordinarySite',
    placement: 'settlementCity',
    unique: true,
    cost: { brick: 1, ore: 1, gold: 1 },
    text: 'Extraordinary site (1x). At the end of your turn you may exchange 2 cards instead of 1 (paying each time you choose a card).',
  },
  pilgrimageSite: {
    id: 'pilgrimageSite',
    name: 'Pilgrimage Site',
    kind: 'extraordinarySite',
    placement: 'settlementCity',
    unique: true,
    cost: { ore: 1, gold: 1 },
    commerce: 1,
    text: 'Extraordinary site (1x): 1 commerce. When an event or your opponent’s card makes you lose hand cards, draw back up to your hand limit at once.',
  },
  godfrey: {
    id: 'godfrey',
    name: 'Godfrey the Intriguer',
    kind: 'unitOther',
    cost: { sheep: 1, ore: 1 },
    strength: 1,
    text: 'Unit: 1 strength. In your later turns, pay 1 gold to look at your opponent’s hand and take 1 unit or action card; then Godfrey goes to the discard pile.',
  },
  masterOfTheBrotherhood: {
    id: 'masterOfTheBrotherhood',
    name: 'Master of the Brotherhood',
    kind: 'unitOther',
    unique: true,
    cost: { sheep: 1, gold: 2 },
    progress: 1,
    skill: 1,
    text: 'Unit (1x): 1 progress, 1 skill. An action card that could cost you a hand or placed card costs your opponent 2 gold per VP they lead by; you get 1 gold of it. Not with an Abbey.',
  },

  // --- City expansions (9) ---
  bishopsSee: {
    id: 'bishopsSee',
    name: 'Bishop’s See',
    kind: 'cityBuilding',
    cost: { ore: 2, gold: 2, brick: 1 },
    vp: 1,
    requiresBuilding: ['church', 'abbey', 'chapel', 'chapel2'],
    text: 'City building: 1 VP. When built you may name 3 of your opponent’s units; they discard 1 of them. Requires: Church, Abbey or Chapel.',
  },
  church: {
    id: 'church',
    name: 'Church',
    kind: 'cityBuilding',
    unique: true,
    cost: { brick: 2, ore: 2 },
    vp: 1,
    text: 'City building (1x): 1 VP. When built, receive up to 2 gold. Keeps 2 hand cards in a Religious Dispute.',
  },
  odinsTemple: {
    id: 'odinsTemple',
    name: 'Odin’s Temple',
    kind: 'cityBuilding',
    unique: true,
    cost: { wood: 2, wheat: 2 },
    vp: 1,
    text: 'City building (1x): 1 VP. When built, draw 1 card from any draw stack. Keeps 2 hand cards in a Religious Dispute.',
  },
  sacrificialSite: {
    id: 'sacrificialSite',
    name: 'Sacrificial Site',
    kind: 'cityBuilding',
    cost: { sheep: 2, wood: 1, brick: 1 },
    vp: 1,
    requiresBuilding: ['odinsFountain', 'odinsTemple'],
    tradeShipResource: 'sheep',
    brigandShelter: { resources: ['sheep'], notRobbed: true },
    text: 'City building: 1 VP. Trade wool 2:1. Wool in the pastures beside it is neither counted nor lost on a Brigand Attack. Requires: Odin’s Fountain or Temple.',
  },
  bran: {
    id: 'bran',
    name: 'Bran, Defender of the Temple',
    kind: 'unitHero',
    placement: 'city',
    onCard: ['odinsTemple'],
    cost: { sheep: 2, ore: 2 },
    strength: 2,
    // 2 VP together with the Temple underneath.
    vp: 2,
    text: 'Hero placed on your Odin’s Temple: 2 strength, 2 VP with the Temple. When built, draw 2 cards from the draw stacks. Your Temple is protected from everything.',
  },
  judith: {
    id: 'judith',
    name: 'Judith, Guardian of the Church',
    kind: 'unitHero',
    placement: 'city',
    onCard: ['church'],
    cost: { wheat: 2, ore: 2 },
    skill: 2,
    // 2 VP together with the Church underneath.
    vp: 2,
    text: 'Heroine placed on your Church: 2 skill, 2 VP with the Church. Your Church is protected from everything. Once per turn: pay 1 resource (not gold) for up to 2 gold.',
  },
};

export const ERA_OF_INTRIGUE: RivalsSetData = {
  id: 'eraOfIntrigue',
  name: 'Era of Intrigue',
  fullName: 'The Era of Intrigue',
  book: 'ageOfDarkness',
  ready: true,
  cards: CARDS,
  drawCards: [
    { cardId: 'bishop', count: 1 },
    { cardId: 'bishop', count: 1, halfMoon: true },
    { cardId: 'michael', count: 1, halfMoon: true },
    { cardId: 'missionary', count: 1 },
    { cardId: 'odinsPriest', count: 1 },
    { cardId: 'priestessOfTheNorns', count: 1 },
    { cardId: 'priestessOfTheNorns', count: 1, halfMoon: true },
    { cardId: 'redLightTavern', count: 1, halfMoon: true },
    { cardId: 'abbeyBrewery', count: 1 },
    { cardId: 'reinerTheMiller', count: 1, halfMoon: true },
    { cardId: 'greatThingstead', count: 1, halfMoon: true },
    { cardId: 'odinsFountain', count: 1, halfMoon: true },
    { cardId: 'pilgrimageSite', count: 1 },
    { cardId: 'godfrey', count: 1 },
    { cardId: 'masterOfTheBrotherhood', count: 1, halfMoon: true },
    { cardId: 'bishopsSee', count: 1 },
    { cardId: 'bishopsSee', count: 1, halfMoon: true },
    { cardId: 'church', count: 1 },
    { cardId: 'church', count: 1, halfMoon: true },
    { cardId: 'odinsTemple', count: 1 },
    { cardId: 'odinsTemple', count: 1, halfMoon: true },
    { cardId: 'sacrificialSite', count: 1 },
    { cardId: 'bran', count: 1 },
    { cardId: 'judith', count: 1 },
  ],
  events: [
    { cardId: 'goodNeighbors', count: 1 },
    { cardId: 'goodNeighbors', count: 1, halfMoon: true },
    { cardId: 'religiousDispute', count: 1 },
    { cardId: 'religiousDispute', count: 1, halfMoon: true },
  ],
  eventDefs: {
    goodNeighbors: {
      name: 'Good Neighbors',
      text: 'The top cards of all draw stacks are turned face up. The owner of the Pilgrimage Site takes 1 resource of choice; the owner of Odin’s Fountain may draw 1 card from a draw stack.',
    },
    religiousDispute: {
      name: 'Religious Dispute',
      text: 'Players with a city put their hand under matching stacks; a Church and an Odin’s Temple each keep 2 cards. A Sacrificial Site brings up to 3 wool, a Bishop’s See up to 3 gold.',
    },
  },
  duelEvents: ['goodNeighbors', 'religiousDispute'],
  themeGame: {
    description:
      'Religious Dispute on Catan! Churches and Temples limit the losses; a Church lures away opposing heroes and earns gold, a Temple opens your draw stacks, and with both you may build the Great Thingstead and end the dispute. 12 VP wins.',
    vp: 12,
  },
};
