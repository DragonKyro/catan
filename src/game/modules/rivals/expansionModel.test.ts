import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { RivalsLocation, RivalsPlacedCard } from '../../types';
import { calculateVictoryPoints } from '../../scoring/points';
import { createGame } from '../../createGame';
import { RIVALS_EXPANSION_ID, RIVALS_SCENARIO_LIST, RIVALS_SCENARIO_ORDER, getRivalsScenario, placementOf, type RivalsCardDef } from './catalogue';
import { buildingsOf, markUsedThisTurn } from './core';
import { rivalsRequirementIssue } from './index';
import { assembleRivalsEventDeck } from './init';
import {
  cardAtLocation,
  commercePoints,
  legalLocationsForCard,
  principalityPoints,
  rivalsResourcesOf,
  strengthPoints,
  type RivalsGame,
} from './state';
import { RIVALS_SET_DATA } from './sets/registry';
import { registerRivalsRulesForTests } from './sets/rulesRegistry';
import { arsonistTargets } from './sets/eraOfTurmoil/rules';
import { feudDecision } from './sets/basic/rules';
import {
  P0,
  P1,
  act,
  addFakeCards,
  afterSetup,
  game,
  inMain,
  makeCities,
  patchP,
  prin,
  roll,
  setHand,
  setRes,
  withOnlyReadySets,
  withReadySets,
  type G,
} from './testSupport';

// The expansions' shared card types, exercised with test-only cards: region
// expansions, road complements, metropolises, marker cards, extraordinary
// sites, foreign cards and the "second tab"; plus the updated Duel of the
// Princes (set choice, event stack) and the readiness flags.

const FAKE: Record<string, RivalsCardDef> = {
  // A building region expansion tied to a region type, paid from its region, with levels.
  tFort: {
    id: 'tFort',
    name: 'Test Fortress',
    kind: 'building',
    placement: 'region',
    regionType: 'brick',
    regionMinStored: 1,
    payFromRegion: 1,
    unique: true,
    cost: {},
    levels: { max: 3, points: { strength: [1, 2, 3] } },
    text: 'Test: beside hills with 1 brick; pay it. Strength by level.',
  },
  // A unit region expansion beside any region.
  tSage: { id: 'tSage', name: 'Test Sage', kind: 'unitSage', placement: 'region', cost: { wheat: 1 }, skill: 1, text: 'Test sage.' },
  // A road complement with an ability.
  tPost: { id: 'tPost', name: 'Test Post', kind: 'building', placement: 'road', cost: { wood: 1 }, commerce: 1, text: 'Test road complement.' },
  // A metropolis.
  tMetro: { id: 'tMetro', name: 'Test Metropolis', kind: 'metropolis', cost: { ore: 1 }, vp: 2, text: 'Test metropolis.' },
  // A marker card with VP by level.
  tMarker: { id: 'tMarker', name: 'Test Marker', kind: 'marker', cost: {}, levels: { max: 3, points: { vp: [0, 1, 3] } }, text: 'Test marker.' },
  // An extraordinary site on a building site.
  tSite: { id: 'tSite', name: 'Test Site', kind: 'extraordinarySite', placement: 'settlementCity', cost: {}, vp: 1, text: 'Test site.' },
  // A foreign road complement: the host's commerce −1 (not below 0); leaves when the host has 5 strength.
  tCamp: {
    id: 'tCamp',
    name: 'Test Camp',
    kind: 'building',
    placement: 'road',
    foreign: true,
    cost: {},
    modifyTotal: (_q, _self, kind, total) => (kind === 'commerce' ? Math.max(0, total - 1) : total),
    autoRemove: (q) => q.cards().reduce((n, x) => n + (x.foreign ? 0 : x.def.strength ?? 0), 0) >= 5,
    text: 'Test foreign camp.',
  },
  // A foreign city expansion (on a building site of the opponent's city).
  tStation: { id: 'tStation', name: 'Test Station', kind: 'cityBuilding', foreign: true, cost: {}, text: 'Test foreign station.' },
};

let undoCards: () => void;
let undoRules: () => void;
beforeAll(() => {
  undoCards = addFakeCards(FAKE, { tEvent: { name: 'Test Event', text: 'Goes under the top 2.', returnUnderTop: 2 } });
  undoRules = registerRivalsRulesForTests({
    set: 'eraOfIntrigue',
    abilities: {
      // 1x during your turn: +1 wood.
      tPost: {
        usable: ({ state, location }) => (state.rivals.usedThisTurn?.[`tPost@${JSON.stringify(location)}`] ? 'Already used this turn' : null),
        use: ({ state, playerId, location, events }) => {
          let next = markUsedThisTurn(state, `tPost@${JSON.stringify(location)}`);
          next = { ...next, rivals: { ...next.rivals, principalities: { ...next.rivals.principalities } } };
          const p = next.rivals.principalities[playerId]!;
          next.rivals.principalities[playerId] = { ...p, topRegions: p.topRegions.map((r) => (r.resource === 'wood' ? { ...r, stored: Math.min(3, r.stored + 1) } : r)) };
          events.push({ kind: 'choice', playerId, text: 'Test Post: +1 lumber' });
          return next;
        },
      },
    },
    events: {
      tEvent: { resolve: (state) => state },
    },
  });
});
afterAll(() => {
  undoRules();
  undoCards();
});

const themeMain = (seed = 1): G => inMain(afterSetup(game('eraOfGold', seed)));
const build = (s: G, cardId: string, location?: RivalsLocation, pid = P0): G =>
  act(setHand(s, pid, [cardId]), { type: 'rivalsPlayCard', playerId: pid, cardId, ...(location ? { location } : {}) });
const placed = (s: G, pid: string, loc: RivalsLocation): RivalsPlacedCard | undefined => cardAtLocation(prin(s, pid), loc);

describe('Rivals expansions: the second tab', () => {
  it('derives the placement class from the kind, or the card says it', () => {
    expect(placementOf({ ...FAKE.tPost!, placement: undefined, kind: 'building' })).toBe('settlementCity');
    expect(placementOf({ ...FAKE.tPost!, placement: undefined, kind: 'cityBuilding' })).toBe('city');
    expect(placementOf({ ...FAKE.tPost!, placement: undefined, kind: 'regionExpansion' })).toBe('region');
    expect(placementOf(FAKE.tMetro!)).toBe('metropolis');
    expect(placementOf(FAKE.tMarker!)).toBe('marker');
    expect(placementOf(FAKE.tPost!)).toBe('road');
  });
});

describe('Rivals expansions: region expansions', () => {
  it('go beside a region of their type holding enough, are paid from it, one per region, and count their level', () => {
    let s = setRes(themeMain(), P0, { brick: 1, wheat: 2 });
    const p = prin(s, P0);
    const hills = p.bottomRegions.findIndex((r) => r.resource === 'brick');
    const legal = legalLocationsForCard(s, P0, FAKE.tFort!);
    expect(legal).toEqual([{ at: 'region', row: 'bottom', index: hills }]);
    const strengthBefore = strengthPoints(prin(s, P0));
    s = build(s, 'tFort', { at: 'region', row: 'bottom', index: hills });
    expect(placed(s, P0, { at: 'region', row: 'bottom', index: hills })).toMatchObject({ cardId: 'tFort', level: 1 });
    // The brick was paid from that region.
    expect(prin(s, P0).bottomRegions[hills]!.stored).toBe(0);
    expect(strengthPoints(prin(s, P0))).toBe(strengthBefore + 1);
    // Level 3 shows 3 strength.
    s = patchP(s, P0, (pr) => ({
      ...pr,
      bottomRegions: pr.bottomRegions.map((r, i) => (i === hills ? { ...r, expansion: { ...r.expansion!, level: 3 } } : r)),
    }));
    expect(strengthPoints(prin(s, P0))).toBe(strengthBefore + 3);
    // One region expansion per region: the sage can't go there any more.
    expect(legalLocationsForCard(s, P0, FAKE.tSage!).some((l) => 'at' in l && l.at === 'region' && l.row === 'bottom' && l.index === hills)).toBe(false);
    expect(legalLocationsForCard(s, P0, FAKE.tSage!)).toHaveLength(5);
  });

  it('move with their region on Relocation, and refuse a swap that breaks their region type', () => {
    let s = setRes(themeMain(), P0, { brick: 1 });
    const hills = prin(s, P0).bottomRegions.findIndex((r) => r.resource === 'brick');
    s = build(s, 'tFort', { at: 'region', row: 'bottom', index: hills });
    const other = hills === 0 ? 1 : 0;
    s = setHand(s, P0, ['relocation']);
    s = act(s, {
      type: 'rivalsPlayCard',
      playerId: P0,
      cardId: 'relocation',
      swapRegions: [
        { row: 'bottom', index: hills },
        { row: 'bottom', index: other },
      ],
    });
    expect(prin(s, P0).bottomRegions[other]!.expansion?.cardId).toBe('tFort');
    expect(prin(s, P0).bottomRegions[other]!.resource).toBe('brick');
    expect(prin(s, P0).bottomRegions[hills]!.expansion).toBeUndefined();
    // Swapping just the expansion card onto a non-hills region: refused.
    s = setRes(s, P0, { wheat: 1 });
    s = build(s, 'tSage', { at: 'region', row: 'top', index: 0 });
    s = setHand(s, P0, ['relocation']);
    expect(() =>
      act(s, {
        type: 'rivalsPlayCard',
        playerId: P0,
        cardId: 'relocation',
        targetSlot: { at: 'region', row: 'bottom', index: other },
        secondSlot: { at: 'region', row: 'top', index: 0 },
      }),
    ).toThrow(/placement/);
  });

  it('are buildings for Feud but not "buildings in a settlement/city" for the Arsonist', () => {
    let s = setRes(themeMain(), P0, { brick: 1 });
    const hills = prin(s, P0).bottomRegions.findIndex((r) => r.resource === 'brick');
    s = build(s, 'tFort', { at: 'region', row: 'bottom', index: hills });
    const loc: RivalsLocation = { at: 'region', row: 'bottom', index: hills };
    expect(buildingsOf(prin(s, P0))).toContainEqual(loc);
    expect(feudDecision(s, P1, P0)).toMatchObject({ kind: 'loseCard', options: [loc] });
    expect(arsonistTargets(s, P1)).toEqual([]);
    // Losing it to the Feud.
    s = { ...s, phase: 'rivalsDecision', rivals: { ...s.rivals, pending: [feudDecision(s, P1, P0)!], resumePhase: 'main' } };
    s = act(s, { type: 'rivalsChoose', playerId: P0, site: loc });
    expect(placed(s, P0, loc)).toBeUndefined();
  });

  it('the Gold Cache is a region expansion storing gold safe from the Brigand Attack', () => {
    let s = setRes(themeMain(), P0, {});
    s = patchP(s, P0, (pr) => ({ ...pr, settlements: pr.settlements.map((n, i) => (i === 0 ? { ...n, slots: { above: { cardId: 'candamir', set: 'basic' } } } : n)) }));
    s = build(s, 'goldCache', undefined);
    expect(prin(s, P0).topRegions[0]!.expansion).toMatchObject({ cardId: 'goldCache', stored: 0 });
    s = setRes(s, P0, { gold: 1, sheep: 3, wheat: 3, ore: 2 });
    // 1 gold region (+ cache room 3): 4 gold fit.
    s = patchP(s, P0, (pr) => ({ ...pr, topRegions: pr.topRegions.map((r, i) => (i === 0 ? { ...r, expansion: { ...r.expansion!, stored: 3 } } : r)) }));
    expect(rivalsResourcesOf(prin(s, P0)).gold).toBe(4);
    s = roll(s, P0, 6, 'brigand');
    // 9 counted (the cache isn't): gold and wool in the regions go, the cache keeps its 3.
    expect(rivalsResourcesOf(prin(s, P0)).gold).toBe(3);
    expect(rivalsResourcesOf(prin(s, P0)).sheep).toBe(0);
  });
});

describe('Rivals expansions: road complements', () => {
  it('go on a free road of your own, keep the road (a settlement still goes at its end), and shift with it', () => {
    let s = setRes(themeMain(), P0, { wood: 3, brick: 3, wheat: 1, sheep: 1 });
    // Only the road between the 2 starting settlements is built.
    expect(legalLocationsForCard(s, P0, FAKE.tPost!)).toEqual([{ at: 'road', index: 1 }]);
    s = act(s, { type: 'rivalsBuildCenter', playerId: P0, kind: 'road', side: 'left' });
    expect(legalLocationsForCard(s, P0, FAKE.tPost!)).toEqual([
      { at: 'road', index: 0 },
      { at: 'road', index: 1 },
    ]);
    s = build(s, 'tPost', { at: 'road', index: 0 });
    expect(legalLocationsForCard(s, P0, FAKE.tPost!)).toEqual([{ at: 'road', index: 1 }]);
    expect(commercePoints(prin(s, P0))).toBe(1);
    // A settlement at the left end: the road (and its complement) is now road 1.
    s = act(s, { type: 'rivalsBuildCenter', playerId: P0, kind: 'settlement', side: 'left' });
    s = { ...s, phase: 'main', rivals: { ...s.rivals, pending: [] } };
    expect(placed(s, P0, { at: 'road', index: 1 })?.cardId).toBe('tPost');
    expect(placed(s, P0, { at: 'road', index: 0 })).toBeUndefined();
  });

  it('a placed card ability: 1x during your turn, cleared when the turn passes', () => {
    let s = setRes(themeMain(), P0, { wood: 1 });
    s = build(s, 'tPost', { at: 'road', index: 1 });
    const wood = rivalsResourcesOf(prin(s, P0)).wood;
    s = act(s, { type: 'rivalsUseCard', playerId: P0, location: { at: 'road', index: 1 } });
    expect(rivalsResourcesOf(prin(s, P0)).wood).toBe(wood + 1);
    expect(() => act(s, { type: 'rivalsUseCard', playerId: P0, location: { at: 'road', index: 1 } })).toThrow(/Already used/);
    expect(() => act(s, { type: 'rivalsUseCard', playerId: P1, location: { at: 'road', index: 1 } })).toThrow(/Not your turn/);
    s = act(s, { type: 'endTurn', playerId: P0 });
    expect(s.rivals.usedThisTurn).toBeDefined();
    s = act(setHand(s, P0, ['scout', 'scout', 'scout']), { type: 'endTurn', playerId: P0 });
    expect(s.currentPlayerIndex).toBe(1);
    expect(s.rivals.usedThisTurn).toBeUndefined();
  });
});

describe('Rivals expansions: metropolises', () => {
  it('go on a city (which keeps its sites and still counts), add 2 VP, and are never removed or attacked', () => {
    let s = makeCities(setRes(themeMain(), P0, { ore: 1 }), P0, [0]);
    expect(legalLocationsForCard(s, P0, FAKE.tMetro!)).toEqual([{ at: 'metropolis', settlementIndex: 0 }]);
    const vp = calculateVictoryPoints(s, P0, true);
    s = build(s, 'tMetro', { at: 'metropolis', settlementIndex: 0 });
    expect(calculateVictoryPoints(s, P0, true)).toBe(vp + 2);
    expect(prin(s, P0).settlements[0]!.isCity).toBe(true);
    // City expansions still go on that city's sites.
    expect(legalLocationsForCard(s, P0, RIVALS_SET_DATA.eraOfGold.cards.mint!)).toContainEqual({ settlementIndex: 0, slot: 'above2' });
    expect(() => act(s, { type: 'rivalsRemoveCard', playerId: P0, location: { at: 'metropolis', settlementIndex: 0 } })).toThrow();
    expect(buildingsOf(prin(s, P0))).toEqual([]);
    expect(legalLocationsForCard(s, P0, FAKE.tMetro!)).toEqual([]);
  });
});

describe('Rivals expansions: marker cards', () => {
  it('lie beside a region, show VP by level, move freely and are immune to everything else', () => {
    let s = build(themeMain(), 'tMarker');
    expect(prin(s, P0).markers).toHaveLength(1);
    const vp = calculateVictoryPoints(s, P0, true);
    s = patchP(s, P0, (pr) => ({ ...pr, markers: pr.markers!.map((m) => ({ ...m, card: { ...m.card, level: 3 } })) }));
    expect(calculateVictoryPoints(s, P0, true)).toBe(vp + 3);
    s = act(s, { type: 'rivalsMoveMarker', playerId: P0, index: 0, row: 'bottom', regionIndex: 2 });
    expect(prin(s, P0).markers![0]).toMatchObject({ row: 'bottom', index: 2 });
    expect(buildingsOf(prin(s, P0))).toEqual([]);
    expect(() => act(s, { type: 'rivalsRemoveCard', playerId: P0, location: { at: 'marker', index: 0 } })).toThrow();
  });
});

describe('Rivals expansions: extraordinary sites', () => {
  it('are neither buildings nor units: no Feud, no Arsonist, no removal', () => {
    let s = build(themeMain(), 'tSite', { settlementIndex: 0, slot: 'above' });
    expect(placed(s, P0, { settlementIndex: 0, slot: 'above' })?.cardId).toBe('tSite');
    expect(buildingsOf(prin(s, P0))).toEqual([]);
    expect(arsonistTargets(s, P1)).toEqual([]);
    expect(feudDecision(s, P1, P0)).toBeNull();
    expect(() => act(s, { type: 'rivalsRemoveCard', playerId: P0, settlementIndex: 0, slot: 'above' })).toThrow(/buildings and units/);
    expect(principalityPoints(prin(s, P0), 'vp')).toBe(1);
  });
});

describe('Rivals expansions: foreign cards', () => {
  it("are built into the opponent's principality, owned by the builder, change the host, and only the owner removes them", () => {
    let s = build(themeMain(), 'tCamp', { at: 'road', index: 1 });
    expect(placed(s, P1, { at: 'road', index: 1 })).toMatchObject({ cardId: 'tCamp', owner: P0 });
    expect(placed(s, P0, { at: 'road', index: 1 })).toBeUndefined();
    // The host's commerce −1, never below 0.
    expect(commercePoints(prin(s, P1))).toBe(0);
    s = patchP(s, P1, (pr) => ({ ...pr, settlements: pr.settlements.map((n, i) => (i === 0 ? { ...n, slots: { above: { cardId: 'woolShip', set: 'basic' } } } : n)) }));
    expect(commercePoints(prin(s, P1))).toBe(0);
    s = patchP(s, P1, (pr) => ({ ...pr, settlements: pr.settlements.map((n, i) => (i === 0 ? { ...n, slots: { ...n.slots, below: { cardId: 'oreShip', set: 'basic' } } } : n)) }));
    expect(commercePoints(prin(s, P1))).toBe(1);
    // It isn't the host's card.
    expect(buildingsOf(prin(s, P1))).toEqual([]);
    const host = inMain(s, P1);
    expect(() => act(host, { type: 'rivalsRemoveCard', playerId: P1, location: { at: 'road', index: 1 } })).toThrow(/owner/);
    // The owner removes it (`in` = the opponent).
    const gone = act(s, { type: 'rivalsRemoveCard', playerId: P0, location: { at: 'road', index: 1, in: P1 } });
    expect(placed(gone, P1, { at: 'road', index: 1 })).toBeUndefined();
    expect(gone.rivals.discardPile.at(-1)?.cardId).toBe('tCamp');
  });

  it('leave on their own when their removal condition holds', () => {
    let s = build(themeMain(), 'tCamp', { at: 'road', index: 1 });
    s = patchP(s, P1, (pr) => ({ ...pr, settlements: pr.settlements.map((n, i) => (i === 0 ? { ...n, slots: { above: { cardId: 'carlForkbeard', set: 'eraOfTurmoil' } } } : n)) }));
    // Any move runs the check (derive).
    s = act(setRes(s, P0, { brick: 3 }), { type: 'rivalsTrade', playerId: P0, mode: 'bank3to1', give: 'brick', receive: 'ore' });
    expect(placed(s, P1, { at: 'road', index: 1 })).toBeUndefined();
    expect(s.rivals.discardPile.at(-1)?.cardId).toBe('tCamp');
  });

  it("a foreign building on a site of the attacker's own city is an Arsonist target", () => {
    let s = makeCities(themeMain(), P1, [0]);
    s = build(s, 'tStation', { settlementIndex: 0, slot: 'above2' });
    expect(placed(s, P1, { settlementIndex: 0, slot: 'above2' })).toMatchObject({ cardId: 'tStation', owner: P0 });
    expect(arsonistTargets(s, P1)).toContainEqual({ settlementIndex: 0, slot: 'above2', in: P1 });
    // The host's Arsonist burns it (Hedge Tavern needed).
    let h = makeCities(inMain(s, P1), P1, [1]);
    h = patchP(h, P1, (pr) => ({ ...pr, settlements: pr.settlements.map((n, i) => (i === 1 ? { ...n, slots: { above2: { cardId: 'hedgeTavern', set: 'eraOfTurmoil' } } } : n)) }));
    h = setHand(h, P1, ['arsonist']);
    expect(rivalsRequirementIssue(h, P1, RIVALS_SET_DATA.eraOfTurmoil.cards.arsonist!)).toBeNull();
    h = act(h, { type: 'rivalsPlayCard', playerId: P1, cardId: 'arsonist', targetSlot: { settlementIndex: 0, slot: 'above2', in: P1 } });
    expect(placed(h, P1, { settlementIndex: 0, slot: 'above2' })).toBeUndefined();
  });
});

describe('Rivals expansions: event stack hooks', () => {
  it('cards a set sets aside go above Yule; a card with returnUnderTop goes back under the top cards', () => {
    const pool = ['a', 'b', 'c', 'd', 'e', 'barbarianAttack', 'barbarianAttack'];
    for (let seed = 1; seed < 20; seed++) {
      const [deck] = assembleRivalsEventDeck(pool, ['eraOfBarbarians'], seed);
      expect(deck[3]).toBe('yule');
      expect(deck.slice(0, 3)).not.toContain('barbarianAttack');
      expect(deck.filter((c) => c === 'barbarianAttack')).toHaveLength(2);
    }
    // The test event resolves, then sits under the top 2 cards.
    const s = roll(inMain(game('eraOfGold', 2)), P0, 3, 'eventCard', 'tEvent');
    const deck = s.rivals.eventDeck;
    expect(s.rivals.lastEventCard).toBe('tEvent');
    expect(deck[deck.length - 3]).toBe('tEvent');
  });
});

describe('Rivals expansions: Theme Set readiness', () => {
  it('a set that is not ready is not offered in the New Game screen (its Theme Game still exists)', () => {
    // (Whichever sets are finished: the offered list is the ready ones.)
    expect(RIVALS_SCENARIO_ORDER.map((s) => s.id)).toEqual(RIVALS_SCENARIO_LIST.filter((s) => s.ready).map((s) => s.id));
    expect(RIVALS_SCENARIO_ORDER.map((s) => s.id).slice(0, 4)).toEqual(['introductory', 'eraOfGold', 'eraOfTurmoil', 'eraOfProgress']);
    expect(RIVALS_SCENARIO_LIST.map((s) => s.id)).toContain('eraOfBarbarians');
    expect(getRivalsScenario('eraOfBarbarians').defaultVpToWin).toBe(13);
    const undo = withOnlyReadySets();
    try {
      expect(getRivalsScenario('eraOfBarbarians').ready).toBe(false);
    } finally {
      undo();
    }
    expect(getRivalsScenario('duelOfThePrinces').defaultVpToWin).toBe(13);
  });
});

describe('The Duel of the Princes (updated rules)', () => {
  it('with only 3 sets ready, all three play without a choice', () => {
    const undo = withOnlyReadySets();
    try {
      const s = game('duelOfThePrinces', 2);
      expect(s.rivals.pending.map((p) => p.kind)).toEqual(['startingHand', 'startingHand', 'arrangeRegions', 'arrangeRegions']);
      expect(s.rivals.themeSets).toEqual(['eraOfGold', 'eraOfTurmoil', 'eraOfProgress']);
      expect(s.rivals.eventPool).toHaveLength(12);
    } finally {
      undo();
    }
  });

  it('each player chooses a set (the starting player first), the third is drawn by lot, and the event stack is built from them', () => {
    const undo = withOnlyReadySets(['eraOfGold', 'eraOfTurmoil', 'eraOfProgress', 'eraOfIntrigue', 'eraOfBarbarians']);
    try {
      let s = game('duelOfThePrinces', 5);
      expect(s.phase).toBe('rivalsSetup');
      const head = s.rivals.pending[0]!;
      expect(head).toEqual({ kind: 'duelSet', playerId: P0, options: ['eraOfGold', 'eraOfTurmoil', 'eraOfProgress', 'eraOfIntrigue', 'eraOfBarbarians'] });
      // Not built yet.
      expect(s.rivals.drawStacks.map((st) => st.set)).toEqual(['basic', 'basic', 'basic']);
      expect(s.rivals.eventDeck).toEqual([]);
      expect(() => act(s, { type: 'rivalsChoose', playerId: P1, set: 'eraOfGold' })).toThrow(/not yours/);
      expect(() => act(s, { type: 'rivalsChoose', playerId: P0, set: 'eraOfSages' })).toThrow(/offered/);
      s = act(s, { type: 'rivalsChoose', playerId: P0, set: 'eraOfBarbarians' });
      expect(s.rivals.pending[0]).toEqual({ kind: 'duelSet', playerId: P1, options: ['eraOfGold', 'eraOfTurmoil', 'eraOfProgress', 'eraOfIntrigue'] });
      expect(() => act(s, { type: 'rivalsChoose', playerId: P1, set: 'eraOfBarbarians' })).toThrow(/offered/);
      s = act(s, { type: 'rivalsChoose', playerId: P1, set: 'eraOfTurmoil' });
      const sets = s.rivals.themeSets!;
      expect(sets).toHaveLength(3);
      expect(sets).toContain('eraOfBarbarians');
      expect(sets).toContain('eraOfTurmoil');
      // Registry order: the draw stacks too.
      expect(s.rivals.drawStacks.slice(3).map((st) => st.set)).toEqual(sets);
      // The event stack: 12 cards, Yule 4th from the bottom; the Basic Set's
      // plain cards and each chosen set's listed cards are all in it.
      const pool = s.rivals.eventPool!;
      expect(pool).toHaveLength(12);
      expect(s.rivals.eventDeck).toHaveLength(12);
      expect(s.rivals.eventDeck[3]).toBe('yule');
      const must = ['yule', 'invention', 'travelingMerchant', 'yearOfPlenty', ...sets.flatMap((t) => RIVALS_SET_DATA[t].duelEvents)];
      const left = [...pool];
      for (const id of must) {
        const i = left.indexOf(id);
        expect(i, id).toBeGreaterThanOrEqual(0);
        left.splice(i, 1);
      }
      // ASSUMPTION check: 2 Barbarian Attacks always (the third, with a half
      // moon, may be among the cards drawn at random), all above Yule.
      expect(pool.filter((c) => c === 'barbarianAttack').length).toBeGreaterThanOrEqual(2);
      expect(s.rivals.eventDeck.slice(0, 4)).not.toContain('barbarianAttack');
      // Then the usual set-up: starting hands, regions.
      expect(s.rivals.pending.map((p) => p.kind)).toEqual(['startingHand', 'startingHand', 'arrangeRegions', 'arrangeRegions']);
      s = afterSetup(s);
      expect(s.phase).toBe('rollOrPlayKnight');
      expect(s.settings.victoryPointsToWin).toBe(13);
      // Yule reassembles the same 12 cards.
      const y = roll(inMain(s), P0, 2, 'eventCard', 'yule');
      expect([...y.rivals.eventDeck].sort()).toEqual([...pool].sort());
    } finally {
      undo();
    }
  });

  it('can draw all three sets at random instead (a game option)', () => {
    const undo = withReadySets(['eraOfIntrigue', 'eraOfSages']);
    try {
      for (const seed of [1, 2, 3, 4]) {
        const s = createDuel(seed, true);
        expect(s.rivals.pending[0]?.kind).toBe('startingHand');
        expect(s.rivals.themeSets).toHaveLength(3);
        expect(new Set(s.rivals.themeSets).size).toBe(3);
      }
    } finally {
      undo();
    }
  });
});

function createDuel(seed: number, random: boolean): RivalsGame {
  return createGame({
    playerNames: ['Red', 'Blue'],
    seed,
    settings: { expansions: [RIVALS_EXPANSION_ID], rivalsScenarioId: 'duelOfThePrinces', rivalsDuelRandomSets: random },
    randomizeTurnOrder: false,
  }) as RivalsGame;
}
