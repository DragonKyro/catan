import type { RivalsCardDef, RivalsCardQuery, RivalsSetData } from '../types';

// The Era of Barbarians — Age of Darkness pp. 6, 16-18 (32 cards): 24 cards
// in 2 draw stacks of 12, the face-up expansion stack's 2 Castles and 2
// Triumph Cards, 4 event cards. Barbarians land on Catan: each Barbarian
// Attack compares a player's units with the victory points of their cities,
// Metropolises and city expansions — fewer units: discard 2 resources; more
// units (and a city): 2 resources or the Triumph Card one level up. 13 VP
// wins. Effects: rules.ts.
//
// Event stack (p. 6): the 3 Barbarian Attacks are shuffled into the part
// above Yule (`eventStack.aboveYule`); a resolved Barbarian Attack goes
// under the top 4 event cards (`returnUnderTop`). The Triumph Card comes
// into play with your first city (the Duel: from your hand once you have a
// city).
//
// Costs and symbols are read from the card pictures (pp. 16-18); the Border
// Fortress and the Triumph Card are built upright (no symbols) and rotate up.
// Half moons: the pictured copy's; ASSUMPTION — of the cards with 2 copies
// (Alliance Against the Barbarians, Castellan, Contest of the Heroes, Border
// Fortress, Arsenal, Bailiwick, Castle, Secret Brotherhood, Triumph Card) one
// copy has the half moon and one doesn't; of the 3 Barbarian Attacks two are
// plain (see `duelEvents`).

// The Triumph Card's VP in a principality (0 without one).
const triumphVp = (q: RivalsCardQuery): number => {
  for (const x of q.cards()) {
    if (x.foreign || x.def.id !== 'triumphCard') continue;
    const level = x.placed.level ?? 1;
    return x.def.levels?.points?.vp?.[level - 1] ?? 0;
  }
  return 0;
};

const CARDS: Record<string, RivalsCardDef> = {
  // --- Action cards (8; Relocation is the Basic Set's) ---
  allianceAgainstTheBarbarians: {
    id: 'allianceAgainstTheBarbarians',
    name: 'Alliance Against the Barbarians',
    kind: 'action',
    cost: {},
    text: 'Each player with at least 1 unit takes 1 resource of choice; the player with the most units up to 1 more. Requires: Triumph Card showing 1+ VP and at least 1 unit.',
  },
  castellan: {
    id: 'castellan',
    name: 'Castellan',
    kind: 'action',
    cost: {},
    requiresBuilding: ['castle'],
    text: 'Requires Castle. The two regions beside your Castle each receive 1 resource (if they have room).',
  },
  contestOfTheHeroes: {
    id: 'contestOfTheHeroes',
    name: 'Contest of the Heroes',
    kind: 'action',
    cost: {},
    attack: true,
    text: 'Name 1 of your heroes and 1 of your opponent’s. Each rolls the production die and adds their hero’s strength (a tie rolls again). The winner takes 1 resource and may demand 1 from the loser.',
  },
  siegfried: {
    id: 'siegfried',
    name: 'Siegfried, Vanquisher of the Barbarians',
    kind: 'action',
    cost: {},
    text: 'Requires Castle and at least 2 heroes. Take 1 or 2 resources of your choice, or rotate your Triumph Card to the next level.',
  },

  // --- Road complement (1) ---
  barbarianStronghold: {
    id: 'barbarianStronghold',
    name: 'Barbarian Stronghold',
    kind: 'building',
    placement: 'road',
    foreign: true,
    cost: { wood: 1, gold: 1 },
    // On a free road beside one of the opponent's cities; not once their Triumph Card shows 3 VP.
    canPlaceAt: (q, loc) => {
      if (!('at' in loc) || loc.at !== 'road') return false;
      const s = q.host.p.settlements;
      return (s[loc.index - 1]?.isCity || s[loc.index]?.isCity) === true && triumphVp(q.host) < 3;
    },
    autoRemove: (q) => triumphVp(q) >= 3,
    text: 'Place on a free road beside one of your opponent’s cities: for them, the barbarians’ strength +1. Removal: their Triumph Card shows 3 VP.',
  },

  // --- Region expansion (2) ---
  borderFortress: {
    id: 'borderFortress',
    name: 'Border Fortress',
    kind: 'building',
    placement: 'region',
    regionType: 'brick',
    regionMinStored: 1,
    payFromRegion: 1,
    unique: true,
    cost: {},
    levels: { max: 4, start: 1, points: { strength: [0, 1, 2, 4] }, names: ['level 0', 'level 1 (1 strength)', 'level 2 (2 strength)', 'level 3 (4 strength)'] },
    text: 'Building (1x) beside a hills region holding 1 brick — pay that brick. For 1 ore + 1 wool, rotate it up: 1, 2, 4 strength.',
  },

  // --- Settlement/city expansions (7) ---
  whiteRavenTavern: {
    id: 'whiteRavenTavern',
    name: 'White Raven Tavern',
    kind: 'building',
    cost: { wood: 1, wheat: 1 },
    skill: 1,
    text: 'Building: 1 skill. Once per turn: pay 1 gold and roll — 1-2 nothing, 3-5 1 resource of your choice, 6 2 resources.',
  },
  arnd: {
    id: 'arnd',
    name: 'Arnd the Strategist',
    kind: 'unitHero',
    cost: { wheat: 1, sheep: 1, ore: 1 },
    strength: 1,
    skill: 1,
    text: 'Hero: 1 strength, 1 skill. In a Barbarian Attack each other hero in his settlement / city counts as 2 units.',
  },
  baroc: {
    id: 'baroc',
    name: 'Baroc the Barbarian',
    kind: 'unitHero',
    cost: { ore: 1, gold: 1 },
    strength: 1,
    text: 'Hero: 1 strength. After a Brigand Attack receive 1 ore — 2 if your Barbarian Stronghold lies in your opponent’s principality.',
  },
  caravel: {
    id: 'caravel',
    name: 'Caravel',
    kind: 'unitOther',
    cost: { wood: 1, sheep: 1, ore: 1 },
    strength: 2,
    text: 'Ship: 2 strength. In a Barbarian Attack each other ship in its settlement / city counts as 2 units. Requires: City (it may go in a settlement).',
  },
  marie: {
    id: 'marie',
    name: 'Marie the Shieldmaiden',
    kind: 'unitHero',
    cost: { sheep: 2, ore: 1 },
    strength: 1,
    skill: 1,
    text: 'Heroine: 1 strength, 1 skill. In a later turn your opponent offers 2 of their heroes that fit Marie’s site; take 1 onto it, Marie goes to the discard pile.',
  },
  siward: {
    id: 'siward',
    name: 'Siward the Scout',
    kind: 'unitHero',
    cost: { wheat: 1, gold: 1 },
    strength: 1,
    text: 'Hero: 1 strength. Once per turn: look at the top 3 cards of the event stack or of a draw stack, or pay 1 gold to look at your opponent’s hand.',
  },
  wolfgang: {
    id: 'wolfgang',
    name: 'Wolfgang the Street Performer',
    kind: 'unitHero',
    cost: { gold: 2 },
    skill: 1,
    text: 'Hero: 1 skill. On Celebration you may add 1 resource to each region beside him; if you do, your opponent may take him over for 2 gold.',
  },

  // --- City expansions (8) ---
  arsenal: {
    id: 'arsenal',
    name: 'Arsenal',
    kind: 'cityBuilding',
    cost: { ore: 2, wood: 1, brick: 1 },
    vp: 1,
    brigandShelter: { notRobbed: true },
    text: 'City building: 1 VP. On a Brigand Attack the regions beside it are neither counted nor robbed.',
  },
  bailiwick: {
    id: 'bailiwick',
    name: 'Bailiwick',
    kind: 'cityBuilding',
    unique: true,
    cost: { sheep: 2, wood: 1, brick: 1 },
    vp: 1,
    text: 'City building (1x): 1 VP. Once per turn: draw the top card of a draw stack.',
  },
  castle: {
    id: 'castle',
    name: 'Castle',
    kind: 'cityBuilding',
    unique: true,
    cost: { brick: 2, wood: 1, ore: 1 },
    vp: 1,
    text: 'City building (1x): 1 VP. In a Barbarian Attack each strength point of your Border Fortress counts as 1 more unit.',
  },
  secretBrotherhood: {
    id: 'secretBrotherhood',
    name: 'Secret Brotherhood',
    kind: 'cityBuilding',
    unique: true,
    cost: { sheep: 2, wood: 1, gold: 1 },
    vp: 1,
    text: 'City building (1x): 1 VP. Losing to the barbarians costs you only 1 resource. Once per turn: discard an unplayed unit or action card for 1 resource of your choice.',
  },

  // --- Marker card (2) ---
  triumphCard: {
    id: 'triumphCard',
    name: 'Triumph Card',
    kind: 'marker',
    unique: true,
    cost: {},
    levels: { max: 4, start: 1, points: { vp: [0, 1, 2, 3] }, names: ['0 VP', '1 VP', '2 VP', '3 VP'] },
    text: 'Marker card (1x) beside any region; comes into play with your first city (built at 0 VP). Win a Barbarian Attack to rotate it up instead of taking 2 resources: 1, 2, 3 VP. Requires: City.',
  },
};

export const ERA_OF_BARBARIANS: RivalsSetData = {
  id: 'eraOfBarbarians',
  name: 'Era of Barbarians',
  fullName: 'The Era of Barbarians',
  book: 'ageOfDarkness',
  ready: true,
  cards: CARDS,
  drawCards: [
    { cardId: 'allianceAgainstTheBarbarians', count: 1 },
    { cardId: 'allianceAgainstTheBarbarians', count: 1, halfMoon: true },
    { cardId: 'castellan', count: 1 },
    { cardId: 'castellan', count: 1, halfMoon: true },
    { cardId: 'contestOfTheHeroes', count: 1 },
    { cardId: 'contestOfTheHeroes', count: 1, halfMoon: true },
    // "See the Rivals for Catan rules for Basic Cards."
    { cardId: 'relocation', count: 1 },
    { cardId: 'siegfried', count: 1, halfMoon: true },
    { cardId: 'barbarianStronghold', count: 1, halfMoon: true },
    { cardId: 'borderFortress', count: 1 },
    { cardId: 'borderFortress', count: 1, halfMoon: true },
    { cardId: 'whiteRavenTavern', count: 1, halfMoon: true },
    { cardId: 'arnd', count: 1 },
    { cardId: 'baroc', count: 1, halfMoon: true },
    { cardId: 'caravel', count: 1, halfMoon: true },
    { cardId: 'marie', count: 1 },
    { cardId: 'siward', count: 1 },
    { cardId: 'wolfgang', count: 1 },
    { cardId: 'arsenal', count: 1 },
    { cardId: 'arsenal', count: 1, halfMoon: true },
    { cardId: 'bailiwick', count: 1 },
    { cardId: 'bailiwick', count: 1, halfMoon: true },
    { cardId: 'secretBrotherhood', count: 1 },
    { cardId: 'secretBrotherhood', count: 1, halfMoon: true },
    { cardId: 'castle', count: 1, faceUp: true },
    { cardId: 'castle', count: 1, faceUp: true, halfMoon: true },
    { cardId: 'triumphCard', count: 1, faceUp: true },
    { cardId: 'triumphCard', count: 1, faceUp: true, halfMoon: true },
  ],
  events: [
    { cardId: 'barbarianAttack', count: 2 },
    { cardId: 'barbarianAttack', count: 1, halfMoon: true },
    { cardId: 'retreatOfTheBarbarians', count: 1, halfMoon: true },
  ],
  eventDefs: {
    barbarianAttack: {
      name: 'Barbarian Attack',
      text: 'Fewer units than VP from your cities, Metropolises and city expansions: discard 2 resources. More units and a city: receive 2 resources (or rotate your Triumph Card). The card goes under the top 4 event cards.',
      returnUnderTop: 4,
    },
    retreatOfTheBarbarians: {
      name: 'Retreat of the Barbarians',
      text: 'Each player with a unit chooses 1 card from a draw stack — up to 2 with the Strength Advantage; the turn player chooses first, the other a different stack.',
    },
  },
  // ASSUMPTION: the Duel adds 2 Barbarian Attacks. Age of Enlightenment
  // (p. 12) lists "2x Barbarian Attack", Age of Darkness (p. 7) "1x"; Age of
  // Darkness's own Duel text then shuffles in "the Barbarian Attack event
  // cards" (plural), so we follow the later book.
  duelEvents: ['barbarianAttack', 'barbarianAttack'],
  eventStack: { aboveYule: ['barbarianAttack'] },
  themeGame: {
    description:
      'Barbarians land on Catan: muster units against their attacks with Castles, Border Fortresses, Arnd the Strategist and the Caravel. Lose and you are ransacked; win and you take resources or raise your Triumph Card. 13 VP wins.',
    vp: 13,
  },
};
