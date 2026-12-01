import type { PlayerId, RivalsPrincipality } from '../../../../types';
import type { RivalsCardDef, RivalsCardQuery, RivalsSetData } from '../types';

// The Era of Prosperity — Age of Enlightenment pp. 11-12 (rules), 20-23
// (card index; costs and symbols read from the card pictures). 34 cards: 9
// action cards, the Thieves' Hideout (a foreign region expansion), 3
// settlement/city expansions, 12 city expansions (the face-up expansion
// stack: 2 Builders' Huts, the Prince and the Princess), 3 road
// complements, the 2 Public Feeling marker cards (each player starts with
// one) and 4 event cards. 2 draw stacks of 12.
//
// Stars (contentment points) are no resources: they're kept on the Public
// Feeling card (0-3, `placed.stored`), never counted by the Brigand Attack,
// and paid for some cards; once a turn 2 stars buy 1 resource. Effects:
// rules.ts; star bookkeeping: stars.ts.
//
// ASSUMPTION: only one copy of each two-copy card is pictured; we give one
// copy the half moon (left out of the Duel) and one not.
//
// ASSUMPTION: the book's contents say the set "also uses 6 explorer ships
// from The Era of Explorers" but no rule says what for. Like the Era of
// Explorers' ships, which stay on a visited card for the rest of the turn,
// we use them to mark the cards whose "1x during your turn" ability was used
// this turn (the UI draws a ship on them); the engine keeps that count in
// `usedThisTurn` and no rule depends on the ships themselves.

const STAR_COUNTER = { icon: '✦', name: 'stars', max: 3 } as const;

// Strength points of a principality's own cards (the Thieves' Hideout
// leaves at 5 — this file is data only, so no engine helpers: printed and
// level points).
function strengthOf(q: RivalsCardQuery): number {
  return q.cards().reduce((n, x) => {
    if (x.foreign) return n;
    const lv = x.def.levels?.points?.strength;
    return n + (x.def.strength ?? 0) + (lv ? lv[Math.max(0, (x.placed.level ?? x.def.levels!.start ?? 1) - 1)] ?? 0 : 0);
  }, 0);
}

// Buildings (not units, sites or markers) that cost 6+ resources: the
// Builders' Hut makes them 1 resource cheaper.
function bigBuilding(t: RivalsCardDef): boolean {
  if (t.kind !== 'building' && t.kind !== 'cityBuilding') return false;
  return Object.values(t.cost).reduce((a, b) => a + (b ?? 0), 0) >= 6;
}

export const ARTWORKS: Record<string, string> = {
  artworkEpic: 'theater',
  artworkFountain: 'aqueduct',
  artworkRelief: 'cityPalace',
  artworkSculpture: 'buildersHut',
};

function artwork(id: string, title: string, bonusName: string): RivalsCardDef {
  return {
    id,
    name: `Artwork: ${title}`,
    kind: 'action',
    cost: {},
    requiresBuilding: ['prince', 'princess'],
    text: `You receive 1 star. If you have a ${bonusName}, you receive another 1 star. Requires: Prince or Princess.`,
  };
}

const CARDS: Record<string, RivalsCardDef> = {
  // ----- Action cards -----
  artworkEpic: artwork('artworkEpic', 'Epic', 'Theater'),
  artworkFountain: artwork('artworkFountain', 'Fountain', 'Aqueduct'),
  artworkRelief: artwork('artworkRelief', 'Relief', 'City Palace'),
  artworkSculpture: artwork('artworkSculpture', 'Sculpture', 'Builders’ Hut'),
  bera: {
    id: 'bera',
    name: 'Bera the Insurrectionist',
    kind: 'action',
    cost: {},
    attack: true,
    text: 'You choose: your opponent either gives you up to 2 stars, or gives you 1 resource of their choice for each victory point they have in excess of your own (up to 3 resources). Requires: Public Feeling.',
  },
  courtAstrologer: {
    id: 'courtAstrologer',
    name: 'Court Astrologer',
    kind: 'action',
    cost: {},
    attack: true,
    extraCost: '1 star',
    requiresBuilding: ['prince', 'princess'],
    text: 'If you play this card and pay 1 star, you may once more determine an event die roll result during your turn (it applies to both players). Requires: Prince or Princess.',
  },
  feedingThePoor: {
    id: 'feedingThePoor',
    name: 'Feeding the Poor',
    kind: 'action',
    cost: { wheat: 1 },
    text: 'Pay 1 grain. You receive up to 2 stars.',
  },
  prosperity: {
    id: 'prosperity',
    name: 'Prosperity',
    kind: 'action',
    cost: { ore: 1, wheat: 2 },
    requiresBuilding: ['aqueduct'],
    text: 'Building a city costs you only 1 ore and 2 grain. Requires: Aqueduct.',
  },

  // ----- Region expansion (foreign) -----
  thievesHideout: {
    id: 'thievesHideout',
    name: 'Thieves’ Hideout',
    kind: 'extraordinarySite',
    placement: 'region',
    foreign: true,
    cost: { sheep: 1 },
    canPlaceAt: (q) => strengthOf(q.host) < 5,
    autoRemove: (q) => strengthOf(q) >= 5,
    text: 'Foreign card: place beside a free region of your opponent. 1x during your turn: for 1 wool, move the Thieves beside another region (with a resource) and take 1 resource from it. Removal: the opponent has at least 5 strength points or pays 3 stars.',
  },

  // ----- Settlement/City expansions -----
  commonLand: {
    id: 'commonLand',
    name: 'Common Land',
    kind: 'extraordinarySite',
    placement: 'settlementCity',
    cost: { wheat: 1 },
    text: '1x during your turn: pay 1 star to trade any 1 resource of your choice for 1 different resource.',
  },
  villageSchool: {
    id: 'villageSchool',
    name: 'Village School',
    kind: 'building',
    cost: { wood: 1, wheat: 1 },
    unique: true,
    text: 'Building (1x): after building it you immediately receive up to 2 stars. You receive another 1 star each time the event Trade occurs.',
  },

  // ----- City expansions -----
  prince: {
    id: 'prince',
    name: 'Prince',
    kind: 'unitOther',
    placement: 'city',
    cost: { wheat: 1, ore: 1 },
    extraCost: '1 star',
    unique: true,
    strength: 1,
    text: 'Unit (city, 1x): 1 strength point. Costs 1 star too. 1x during your turn: for 1 gold, retrieve 1 Artwork from the discard pile. Never changes over to the opponent’s principality or hand. Requires: not having a Princess.',
  },
  princess: {
    id: 'princess',
    name: 'Princess',
    kind: 'unitOther',
    placement: 'city',
    cost: { sheep: 1, ore: 1 },
    extraCost: '1 star',
    unique: true,
    skill: 1,
    text: 'Unit (city, 1x): 1 skill point. Costs 1 star too. 1x during your turn: for 1 gold, retrieve 1 Artwork from the discard pile. Never changes over to the opponent’s principality or hand. Requires: not having a Prince.',
  },
  aqueduct: {
    id: 'aqueduct',
    name: 'Aqueduct',
    kind: 'cityBuilding',
    cost: { wood: 2, brick: 2, ore: 2 },
    unique: true,
    vp: 1,
    text: 'City building (1x): 1 VP. If the number of a fields or pasture region beside its city (all 4 regions) is rolled, you receive 1 additional resource there.',
  },
  buildersHut: {
    id: 'buildersHut',
    name: 'Builders’ Hut',
    kind: 'cityBuilding',
    cost: { brick: 2, ore: 2 },
    unique: true,
    vp: 1,
    discount: { applies: bigBuilding },
    text: 'City building (1x): 1 VP. (1) If the event Celebration is rolled, you receive 1 star. (2) A building that costs at least 6 resources costs you 1 resource less.',
  },
  cityPalace: {
    id: 'cityPalace',
    name: 'City Palace',
    kind: 'cityBuilding',
    cost: { brick: 2, ore: 1 },
    extraCost: '2 stars',
    unique: true,
    vp: 1,
    text: 'City building (1x): 1 VP. Costs 2 stars too. 1x during your turn: pay 3 stars and take 1 action card (whose text has no requirement) or a unit from the discard pile into your hand.',
  },
  hospital: {
    id: 'hospital',
    name: 'Hospital',
    kind: 'cityBuilding',
    cost: { sheep: 2, wood: 1, ore: 1 },
    unique: true,
    vp: 1,
    requiresBuilding: ['aqueduct'],
    text: 'City building (1x): 1 VP. 1x during your turn: you receive 1 star, or you pay 1 star and receive any 1 resource of your choice. Requires: Aqueduct.',
  },
  monumentToThePrince: {
    id: 'monumentToThePrince',
    name: 'Monument to the Prince',
    kind: 'cityBuilding',
    cost: { gold: 2, brick: 1 },
    extraCost: '2 stars',
    vp: 1,
    text: 'City building: 1 VP. Costs 2 stars too. After you have built it, your opponent must name 2 of the units they placed; choose 1 of them and add it to your hand.',
  },
  theater: {
    id: 'theater',
    name: 'Theater',
    kind: 'cityBuilding',
    cost: { sheep: 2, wood: 1, brick: 1 },
    vp: 1,
    skill: 2,
    text: 'City building: 1 VP, 2 skill points. After building the Theater, you immediately receive 1 star.',
  },

  // ----- Road complements -----
  mercenaries: {
    id: 'mercenaries',
    name: 'Mercenaries',
    kind: 'unitOther',
    placement: 'road',
    cost: { ore: 1, gold: 1 },
    strength: 1,
    text: 'Unit (road): 1 strength point. You may keep 1 gold and 1 wool when the event Brigand Attack occurs; if you pay 1 star, you keep all resources.',
  },
  travelingTheater: {
    id: 'travelingTheater',
    name: 'Traveling Theater',
    kind: 'unitOther',
    placement: 'road',
    cost: { wheat: 1, gold: 1 },
    text: 'Unit (road): you receive 1 star. 1x during your turn (not the turn you build it): move it onto another of your free roads and trade 1 resource of a region beside it for 1 star.',
  },
  smallMarketTown: {
    id: 'smallMarketTown',
    name: 'Small Market Town',
    kind: 'building',
    placement: 'road',
    cost: { wheat: 1 },
    commerce: 1,
    text: 'Building (road): 1 commerce point. 1x during your turn: if one of your regions holds 3 resources, you may trade 1 of them for any 1 different resource.',
  },

  // ----- Marker card (a starting card) -----
  publicFeeling: {
    id: 'publicFeeling',
    name: 'Public Feeling',
    kind: 'marker',
    cost: {},
    unique: true,
    counter: STAR_COUNTER,
    text: 'Marker card: your stars (0-3). If you pay 1 star, the events Riots and Insurrection do not affect you. 1x during your turn: for 2 stars, you receive any 1 resource of your choice.',
  },
};

// Star prices on cards (rules.ts pays them with the card).
export const STAR_COSTS: Record<string, number> = { prince: 1, princess: 1, cityPalace: 2, monumentToThePrince: 2, courtAstrologer: 1 };

// Each player's Public Feeling beside the first region without a region
// expansion (the Theme Game: one of the opponent's choice; the Duel: one of
// your own). ASSUMPTION: a marker card blocks nothing and its owner may move
// it at any time, so the opponent's choice isn't asked.
function withPublicFeeling(p: RivalsPrincipality): RivalsPrincipality {
  if ((p.markers ?? []).some((m) => m.card.cardId === 'publicFeeling' && m.card.owner === undefined)) return p;
  const free = [
    ...p.topRegions.map((r, index) => ({ row: 'top' as const, index, free: !r.expansion })),
    ...p.bottomRegions.map((r, index) => ({ row: 'bottom' as const, index, free: !r.expansion })),
  ].find((x) => x.free);
  return {
    ...p,
    markers: [...(p.markers ?? []), { card: { cardId: 'publicFeeling', set: 'eraOfProsperity', stored: 0 }, ...(free ? { row: free.row, index: free.index } : {}) }],
  };
}

export const ERA_OF_PROSPERITY: RivalsSetData = {
  id: 'eraOfProsperity',
  name: 'Era of Prosperity',
  fullName: 'The Era of Prosperity',
  book: 'ageOfEnlightenment',
  ready: true,
  cards: CARDS,
  drawCards: [
    // Action cards (9)
    { cardId: 'artworkEpic', count: 1, halfMoon: true },
    { cardId: 'artworkFountain', count: 1 },
    { cardId: 'artworkRelief', count: 1, halfMoon: true },
    { cardId: 'artworkSculpture', count: 1 },
    { cardId: 'bera', count: 1, halfMoon: true },
    { cardId: 'courtAstrologer', count: 1 },
    { cardId: 'feedingThePoor', count: 1 },
    { cardId: 'feedingThePoor', count: 1, halfMoon: true },
    { cardId: 'prosperity', count: 1 },
    // Region expansion (1)
    { cardId: 'thievesHideout', count: 1, halfMoon: true },
    // Settlement/city expansions (3)
    { cardId: 'commonLand', count: 1 },
    { cardId: 'villageSchool', count: 1 },
    { cardId: 'villageSchool', count: 1, halfMoon: true },
    // City expansions (12; the face-up stack's 4 among them)
    { cardId: 'prince', count: 1, faceUp: true },
    { cardId: 'princess', count: 1, faceUp: true, halfMoon: true },
    { cardId: 'buildersHut', count: 1, faceUp: true },
    { cardId: 'buildersHut', count: 1, faceUp: true, halfMoon: true },
    { cardId: 'aqueduct', count: 1 },
    { cardId: 'aqueduct', count: 1, halfMoon: true },
    { cardId: 'cityPalace', count: 1, halfMoon: true },
    { cardId: 'hospital', count: 1 },
    { cardId: 'hospital', count: 1, halfMoon: true },
    { cardId: 'monumentToThePrince', count: 1 },
    { cardId: 'monumentToThePrince', count: 1, halfMoon: true },
    { cardId: 'theater', count: 1, halfMoon: true },
    // Road complements (3)
    { cardId: 'mercenaries', count: 1 },
    { cardId: 'travelingTheater', count: 1, halfMoon: true },
    { cardId: 'smallMarketTown', count: 1, halfMoon: true },
  ],
  events: [
    { cardId: 'insurrection', count: 1 },
    { cardId: 'insurrection', count: 1, halfMoon: true },
    { cardId: 'taxation', count: 1 },
    { cardId: 'taxation', count: 1, halfMoon: true },
  ],
  eventDefs: {
    insurrection: {
      name: 'Insurrection',
      text: 'Each player must place 1 building that costs at least 2 resources under a matching draw stack. Afterwards this card goes under the 4 topmost cards of the event stack.',
      returnUnderTop: 4,
    },
    taxation: {
      name: 'Taxation',
      text: 'Each player who pays 1 star receives any 1 resource of their choice and 1 gold.',
    },
  },
  duelEvents: ['insurrection', 'taxation'],
  eventStack: { aboveYule: ['insurrection'] },
  themeGame: {
    description:
      "Govern wisely in times of peace: Village Schools, a Hospital and the arts raise your people's contentment (stars), which pays for buildings and protects you from riots. 12 VP wins.",
    vp: 12,
  },
  // Each player starts with a Public Feeling card (0 stars) — the Theme Game and the Duel.
  setup: (r, ctx) => {
    const principalities = { ...r.principalities };
    for (const pid of ctx.players as readonly PlayerId[]) principalities[pid] = withPublicFeeling(principalities[pid]!);
    return [{ ...r, principalities }, ctx.rng];
  },
};
