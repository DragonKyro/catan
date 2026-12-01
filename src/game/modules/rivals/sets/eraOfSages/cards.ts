import type { RivalsCardDef, RivalsCardQuery, RivalsSetData } from '../types';

// The Era of Sages — Age of Enlightenment pp. 10-11 (rules), 16-19 (card
// index; costs and symbols read from the card pictures). 41 cards: 12 action
// cards, 8 sages (region expansions), 7 groves (extraordinary sites), 8 city
// expansions, the 2 Manifesto of Humane Conduct marker cards (the face-up
// expansion stack) and 4 event cards. 2 draw stacks of 18 and 17.
//
// Owls (wisdom points) are no resources: a sage holds 0-3 of them
// (`placed.stored`; it rotates to the next level when its region's number
// is rolled), and cards pay owls from the sages. The Brigand Attack never
// counts them. Effects: rules.ts; owl bookkeeping: owls.ts.
//
// ASSUMPTION: only one copy of each two-copy card is pictured; we give one
// copy the half moon (left out of the Duel) and one not, as the Basic Set's
// cards do.

// The owls a grove costs to use (the owl symbols on its card).
export const GROVE_OWLS: Record<string, number> = {
  groveOfCourage: 2,
  groveOfFraternity: 1,
  groveOfFreedom: 1,
  groveOfGreatForesight: 2,
  groveOfJustice: 2,
  groveOfPeace: 1,
  groveOfVigilance: 1,
};

export const SAGE_IDS = ['principalSageWoman', 'barbara', 'frederich', 'michaela', 'peter', 'piet', 'walther'] as const;

const OWL_COUNTER = { icon: '🦉', name: 'owls', max: 3 } as const;

function sage(id: string, name: string, region: 'wheat' | 'brick' | 'sheep' | 'wood' | 'ore' | 'gold', regionName: string, resName: string): RivalsCardDef {
  return {
    id,
    name,
    kind: 'unitSage',
    placement: 'region',
    cost: {},
    regionType: region,
    regionMinStored: 1,
    payFromRegion: 1,
    counter: OWL_COUNTER,
    text: `Sage (region): place beside a ${regionName} region with at least 1 ${resName}; pay this ${resName}. When the region's number is rolled in production, ${name.split(',')[0]} gains 1 owl (0-3).`,
  };
}

// A grove: an extraordinary site on a building site (no building: Feud and
// the Arsonist can't touch it), used for the owls on its card.
function grove(id: string, name: string, cost: RivalsCardDef['cost'], text: string): RivalsCardDef {
  const owls = GROVE_OWLS[id]!;
  return { id, name, kind: 'extraordinarySite', placement: 'settlementCity', cost, text: `${text} (Each use: ${owls} owl${owls === 1 ? '' : 's'}.)` };
}

// The Manifesto's VP: its rotation level (0-3), kept in `stored`.
function manifestoVp(q: RivalsCardQuery, kind: string): number {
  if (kind !== 'vp') return 0;
  const m = q.cards().find((x) => !x.foreign && x.def.id === 'manifesto');
  return m?.placed.stored ?? 0;
}

const CARDS: Record<string, RivalsCardDef> = {
  // ----- Action cards -----
  ageOfEnlightenment: {
    id: 'ageOfEnlightenment',
    name: 'Age of Enlightenment',
    kind: 'action',
    cost: {},
    extraCost: '1 owl',
    text: 'Pay 1 owl: you receive any 1 resource of your choice for each victory point on the Manifesto of Humane Conduct card. (Requires the Manifesto at level 1 or higher.)',
  },
  disputeOfTheSages: {
    id: 'disputeOfTheSages',
    name: 'Dispute of the Sages',
    kind: 'action',
    cost: {},
    extraCost: '1 owl',
    text: "Pay 1 owl: you and your opponent roll the production die, and each adds their sages' owls to their result. The winner receives any 2 resources of their choice. Tie: both players each receive 1 resource. Requires: both players each have at least 1 sage.",
  },
  greatForesight: {
    id: 'greatForesight',
    name: 'Great Foresight',
    kind: 'action',
    cost: {},
    extraCost: '1 owl',
    text: 'Pay 1 owl. View the event card stack and remove — without changing the order of the cards — 1 event (except for the Yule).',
  },
  powerOfTheGroves: {
    id: 'powerOfTheGroves',
    name: 'Power of the Groves',
    kind: 'action',
    cost: {},
    text: 'You receive 1 owl for each grove in your principality. You may distribute the owls among your sages as desired. Requires: at least 2 sages.',
  },
  wiseProtection: {
    id: 'wiseProtection',
    name: 'Wise Protection',
    kind: 'action',
    cost: {},
    attack: true,
    extraCost: '1 owl',
    text: 'Pay 1 owl: your opponent must show you their hand of cards. If it contains an action attack card, they must place all cards in their hand under any matching draw stacks.',
  },
  wiseCompensation: {
    id: 'wiseCompensation',
    name: 'Wise Compensation',
    kind: 'action',
    cost: {},
    extraCost: '3 owls',
    text: 'Pay 3 owls: you may build 1 city for free (without paying resources). Requires: fewer cities or victory points than your opponent.',
  },

  // ----- Region expansions: the sages (units) -----
  principalSageWoman: {
    id: 'principalSageWoman',
    name: 'Principal Sage Woman',
    kind: 'unitSage',
    placement: 'region',
    cost: {},
    regionMinStored: 1,
    payFromRegion: 1,
    unique: true,
    counter: OWL_COUNTER,
    text: "Sage (region, 1x): place beside any region with at least 1 resource; pay this resource. When the region's number is rolled in production, she gains 1 owl (0-3).",
  },
  barbara: sage('barbara', 'Barbara, Sage of the Fields', 'wheat', 'fields', 'grain'),
  frederich: sage('frederich', 'Frederich, Sage of the Hills', 'brick', 'hills', 'brick'),
  michaela: sage('michaela', 'Michaela, Sage of the Pasture', 'sheep', 'pasture', 'wool'),
  peter: sage('peter', 'Peter, Sage of the Forest', 'wood', 'forest', 'lumber'),
  piet: sage('piet', 'Piet, Sage of the Mountains', 'ore', 'mountains', 'ore'),
  walther: sage('walther', 'Walther, Sage of the Gold Field', 'gold', 'gold field', 'gold'),

  // ----- Settlement/City expansions: the groves (extraordinary sites) -----
  groveOfCourage: grove(
    'groveOfCourage',
    'Grove of Courage',
    { gold: 1 },
    'If, during your own or your opponent’s turn, you were to lose cards from your hand or buildings due to a Feud or Fraternal Feuds, these event cards would have no effect.',
  ),
  groveOfFraternity: grove(
    'groveOfFraternity',
    'Grove of Fraternity',
    { ore: 1, gold: 1 },
    '1x during your turn: you may draw 3 cards from any draw stack(s) of your choice. Afterwards, your opponent may draw 1 card from any draw stack of their choice.',
  ),
  groveOfFreedom: grove('groveOfFreedom', 'Grove of Freedom', { ore: 1, gold: 1 }, '1x during your turn: choose 1 card from a draw stack.'),
  groveOfGreatForesight: grove(
    'groveOfGreatForesight',
    'Grove of Great Foresight',
    { ore: 1 },
    '1x during your turn: you may view the 3 topmost event cards. You may place as many of them under the stack as you like (in the order you choose), except for the Yule card.',
  ),
  groveOfJustice: grove('groveOfJustice', 'Grove of Justice', { ore: 1 }, 'Use this card before your dice roll and determine the result of the event die roll.'),
  groveOfPeace: grove(
    'groveOfPeace',
    'Grove of Peace',
    { gold: 1 },
    'Roll the production die if your opponent plays an action attack card. If the result is larger than 3, the card has no effect and goes to the discard pile.',
  ),
  groveOfVigilance: grove(
    'groveOfVigilance',
    'Grove of Vigilance',
    { gold: 1 },
    'If the event Trade, Celebration or Brigand Attack is rolled, you may declare the event void. Instead, the event Event Card applies.',
  ),

  // ----- City expansions -----
  cole: {
    id: 'cole',
    name: 'Cole, Paladin of the Sages',
    kind: 'unitHero',
    placement: 'city',
    cost: { wheat: 2, ore: 1 },
    extraCost: '3 owls',
    strength: 3,
    vp: 1,
    text: "Hero (city): 3 strength points, 1 VP. Costs 3 owls too. 1x during your turn: you may use the function of one of your opponent's groves if you pay the number of owls indicated on that grove.",
  },
  robert: {
    id: 'robert',
    name: 'Robert, Herald of the Sages',
    kind: 'unitHero',
    placement: 'city',
    cost: { wheat: 1, ore: 1 },
    extraCost: '2 owls',
    strength: 2,
    vp: 1,
    text: 'Hero (city): 2 strength points, 1 VP. Costs 2 owls too. Each time you must roll the production die to surpass either a number on a card or the number rolled by your opponent, you also win on a tie.',
  },
  academyOfSages: {
    id: 'academyOfSages',
    name: 'Academy of Sages',
    kind: 'cityBuilding',
    cost: { brick: 2, gold: 1 },
    extraCost: '1 owl',
    vp: 1,
    text: 'City building: 1 VP. Costs 1 owl too. 1x during your turn: pay any 1 resource of your choice and rotate any 1 sage card to the next higher level (+1 owl).',
  },
  courthouse: {
    id: 'courthouse',
    name: 'Courthouse',
    kind: 'cityBuilding',
    cost: { wood: 2, brick: 1 },
    extraCost: '1 owl',
    unique: true,
    vp: 1,
    text: 'City building (1x): 1 VP. Costs 1 owl too. If you lose resources when the event Trade is rolled, you determine which resources to give to your opponent.',
  },
  granary: {
    id: 'granary',
    name: 'Granary',
    kind: 'cityBuilding',
    cost: { brick: 2, sheep: 2, wheat: 1 },
    unique: true,
    vp: 1,
    commerce: 1,
    text: "City building (1x): 1 VP, 1 commerce point. Protects you from Famine. 1x during your turn: if one of your opponent's fields regions has no grain, you may give them 1 grain (stored there), then demand any 1 resource of a different type from them.",
  },

  // ----- Marker card -----
  manifesto: {
    id: 'manifesto',
    name: 'Manifesto of Humane Conduct',
    kind: 'marker',
    cost: {},
    unique: true,
    bonus: manifestoVp,
    counter: { icon: '★', name: 'VP', max: 3 },
    text: 'Marker card (1x): taken with your first city. Pay 1 lumber, 2 gold and 3 owls to rotate it to the next higher level (+1 VP, up to 3). For 2 of those owls you may instead place 1 action attack card from your hand on the discard pile. Requires: City.',
  },
};

// Owl costs on cards that aren't action cards are paid when built (rules.ts).
export const OWL_BUILD_COSTS: Record<string, number> = { cole: 3, robert: 2, academyOfSages: 1, courthouse: 1 };
// Owls an action card costs to play.
export const OWL_PLAY_COSTS: Record<string, number> = {
  ageOfEnlightenment: 1,
  disputeOfTheSages: 1,
  greatForesight: 1,
  wiseProtection: 1,
  wiseCompensation: 3,
};

export const ERA_OF_SAGES: RivalsSetData = {
  id: 'eraOfSages',
  name: 'Era of Sages',
  fullName: 'The Era of Sages',
  book: 'ageOfEnlightenment',
  ready: true,
  cards: CARDS,
  drawCards: [
    // Action cards (12)
    { cardId: 'ageOfEnlightenment', count: 1 },
    { cardId: 'ageOfEnlightenment', count: 1, halfMoon: true },
    { cardId: 'disputeOfTheSages', count: 1 },
    { cardId: 'disputeOfTheSages', count: 1, halfMoon: true },
    { cardId: 'greatForesight', count: 1 },
    { cardId: 'greatForesight', count: 1, halfMoon: true },
    { cardId: 'powerOfTheGroves', count: 1 },
    { cardId: 'powerOfTheGroves', count: 1, halfMoon: true },
    { cardId: 'wiseProtection', count: 1 },
    { cardId: 'wiseProtection', count: 1, halfMoon: true },
    { cardId: 'wiseCompensation', count: 1 },
    { cardId: 'wiseCompensation', count: 1, halfMoon: true },
    // Region expansions: the sages (8)
    { cardId: 'principalSageWoman', count: 1 },
    { cardId: 'principalSageWoman', count: 1, halfMoon: true },
    { cardId: 'barbara', count: 1, halfMoon: true },
    { cardId: 'frederich', count: 1 },
    { cardId: 'michaela', count: 1, halfMoon: true },
    { cardId: 'peter', count: 1 },
    { cardId: 'piet', count: 1 },
    { cardId: 'walther', count: 1, halfMoon: true },
    // Settlement/city expansions: the groves (7)
    { cardId: 'groveOfCourage', count: 1, halfMoon: true },
    { cardId: 'groveOfFraternity', count: 1 },
    { cardId: 'groveOfFreedom', count: 1 },
    { cardId: 'groveOfGreatForesight', count: 1, halfMoon: true },
    { cardId: 'groveOfJustice', count: 1 },
    { cardId: 'groveOfPeace', count: 1 },
    { cardId: 'groveOfVigilance', count: 1, halfMoon: true },
    // City expansions (8)
    { cardId: 'cole', count: 1, halfMoon: true },
    { cardId: 'robert', count: 1 },
    { cardId: 'academyOfSages', count: 1 },
    { cardId: 'academyOfSages', count: 1, halfMoon: true },
    { cardId: 'courthouse', count: 1 },
    { cardId: 'courthouse', count: 1, halfMoon: true },
    { cardId: 'granary', count: 1 },
    { cardId: 'granary', count: 1, halfMoon: true },
    // The face-up expansion stack: the 2 Manifestos (in the Duel: the
    // plain one is in the Theme Set's draw stack).
    { cardId: 'manifesto', count: 1, faceUp: true },
    { cardId: 'manifesto', count: 1, faceUp: true, halfMoon: true },
  ],
  events: [
    { cardId: 'councilOfTheSages', count: 1 },
    { cardId: 'councilOfTheSages', count: 1, halfMoon: true },
    { cardId: 'famine', count: 1 },
    { cardId: 'famine', count: 1, halfMoon: true },
  ],
  eventDefs: {
    councilOfTheSages: {
      name: 'Council of the Sages',
      text: 'Each player may distribute, at their own discretion, either up to 2 owls among their sages or up to 2 resources among regions with an adjacent sage.',
    },
    famine: {
      name: 'Famine',
      text: 'Each player without a Granary must discard 1 grain. If a player doesn’t have grain, they must discard 2 resources of their choice.',
    },
  },
  duelEvents: ['famine', 'councilOfTheSages'],
  themeGame: {
    description:
      "Sages collect wisdom points (owls) when their region's number is rolled; owls pay for cards that influence events, open the draw stacks and soften your opponent's attacks. Beware of famines. 12 VP wins.",
    vp: 12,
  },
};
