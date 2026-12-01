import { describe, expect, it } from 'vitest';
import type { RivalsPlacedCard } from '../../../../types';
import { RIVALS_THEME_DRAW_CARDS, getRivalsScenario } from '../../catalogue';
import { expandEntries } from '../../init';
import { effectiveCardCost, rivalsResourcesOf } from '../../state';
import { calculateVictoryPoints } from '../../../../scoring/points';
import { P0, P1, act, afterSetup, game, inMain, makeCities, patchP, patchR, place, prin, roll, setHand, setRes, withOnlyReadySets, type G } from '../../testSupport';
import { starsOf } from './stars';
import { ERA_OF_PROSPERITY } from './cards';

// The Era of Prosperity (Age of Enlightenment pp. 11-12, 20-23): its decks,
// the stars on Public Feeling, every card's effect and decision, its events
// (and their place in the event stack) and the Duel.

const theme = () => afterSetup(game('eraOfProsperity', 3));
const choose = (s: G, pid: string, fields: Record<string, unknown> = {}) => act(s, { type: 'rivalsChoose', playerId: pid, ...fields });

function withStars(s: G, pid: string, n: number): G {
  return patchP(s, pid, (p) => ({ ...p, markers: (p.markers ?? []).map((m) => (m.card.cardId === 'publicFeeling' ? { ...m, card: { ...m.card, stored: n } } : m)) }));
}

function road(s: G, pid: string, index: number, cardId: string): G {
  return patchP(s, pid, (p) => ({ ...p, roadCards: { ...p.roadCards, [index]: { cardId, set: 'eraOfProsperity' } as RivalsPlacedCard } }));
}

describe('The Era of Prosperity: decks and set-up', () => {
  it('34 cards: 2 stacks of 12; face up 2 Builders’ Huts, the Prince, the Princess; each player starts with Public Feeling; 12 VP', () => {
    const all = expandEntries(RIVALS_THEME_DRAW_CARDS.eraOfProsperity, { halfMoon: true, faceUp: true });
    const events = expandEntries(ERA_OF_PROSPERITY.events, { halfMoon: true, faceUp: true });
    expect(all.length + events.length + 2).toBe(34);
    const s = game('eraOfProsperity', 1);
    expect(s.rivals.drawStacks.filter((st) => st.set === 'eraOfProsperity').map((st) => st.cards.length)).toEqual([12, 12]);
    expect([...s.rivals.faceUpStack].sort()).toEqual(['buildersHut', 'buildersHut', 'prince', 'princess']);
    for (const pid of [P0, P1]) {
      expect(prin(s, pid).markers?.map((m) => m.card.cardId)).toEqual(['publicFeeling']);
      expect(starsOf(prin(s, pid))).toBe(0);
    }
    expect(getRivalsScenario('eraOfProsperity').defaultVpToWin).toBe(12);
  });

  it('the event stack: both Insurrections above the Yule; a drawn one goes under the 4 topmost cards', () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const deck = game('eraOfProsperity', seed).rivals.eventDeck;
      expect(deck[3]).toBe('yule');
      expect(deck.slice(0, 3)).not.toContain('insurrection');
      expect(deck.filter((c) => c === 'insurrection')).toHaveLength(2);
    }
    let s = roll(theme(), P0, 6, 'eventCard', 'insurrection');
    while (s.rivals.pending.length > 0) {
      const h = s.rivals.pending[0]!;
      s = h.kind === 'loseCard' ? choose(s, h.playerId, { site: h.options[0] }) : choose(s, h.playerId);
    }
    const d = s.rivals.eventDeck;
    expect(d[d.length - 5]).toBe('insurrection');
  });

  it('the Duel: the plain cards, Insurrection and Taxation; each player has Public Feeling', () => {
    const undo = withOnlyReadySets(['eraOfGold', 'eraOfTurmoil', 'eraOfProsperity']);
    try {
      const s = game('duelOfThePrinces', 2);
      const st = s.rivals.drawStacks.find((x) => x.set === 'eraOfProsperity')!;
      expect(st.cards).toHaveLength(13);
      expect(st.cards).toContain('prince');
      expect(st.cards).not.toContain('princess');
      expect(s.rivals.eventPool).toContain('insurrection');
      expect(s.rivals.eventPool).toContain('taxation');
      expect(s.rivals.eventDeck.slice(0, 3)).not.toContain('insurrection');
      for (const pid of [P0, P1]) expect(prin(s, pid).markers?.map((m) => m.card.cardId)).toEqual(['publicFeeling']);
    } finally {
      undo();
    }
  });
});

describe('The Era of Prosperity: stars', () => {
  it('Public Feeling: 1x a turn 2 stars → 1 resource; stars cap at 3 and aren’t resources', () => {
    let s = withStars(inMain(theme()), P0, 3);
    s = setRes(s, P0, {});
    s = act(s, { type: 'rivalsUseCard', playerId: P0, location: { at: 'marker', index: 0 }, resources: ['ore'] });
    expect(starsOf(prin(s, P0))).toBe(1);
    expect(rivalsResourcesOf(prin(s, P0)).ore).toBe(1);
    expect(() => act(withStars(s, P0, 3), { type: 'rivalsUseCard', playerId: P0, location: { at: 'marker', index: 0 }, resources: ['ore'] })).toThrow(/Already/);
    s = setHand(s, P0, [{ cardId: 'feedingThePoor', set: 'eraOfProsperity' }]);
    s = setRes(s, P0, { wheat: 1 });
    s = act(s, { type: 'rivalsPlayCard', playerId: P0, cardId: 'feedingThePoor' });
    expect(starsOf(prin(s, P0))).toBe(3);
    expect(rivalsResourcesOf(prin(s, P0)).wheat).toBe(0);
  });

  it('Artworks need the Prince or Princess; +1 with their building', () => {
    let s = withStars(inMain(theme()), P0, 0);
    s = setHand(s, P0, [{ cardId: 'artworkFountain', set: 'eraOfProsperity' }]);
    expect(() => act(s, { type: 'rivalsPlayCard', playerId: P0, cardId: 'artworkFountain' })).toThrow(/Prince/);
    s = makeCities(s, P0, [0]);
    s = place(place(s, P0, 0, 'above2', 'prince', 'eraOfProsperity'), P0, 0, 'below2', 'aqueduct', 'eraOfProsperity');
    s = act(s, { type: 'rivalsPlayCard', playerId: P0, cardId: 'artworkFountain' });
    expect(starsOf(prin(s, P0))).toBe(2);
    // The Prince: 1 gold, an Artwork back from the discard pile.
    s = setRes(s, P0, { gold: 1 });
    const i = s.rivals.discardPile.findIndex((c) => c.cardId === 'artworkFountain');
    s = act(s, { type: 'rivalsUseCard', playerId: P0, location: { settlementIndex: 0, slot: 'above2' }, params: { discardIndex: i } });
    expect(prin(s, P0).hand.map((c) => c.cardId)).toEqual(['artworkFountain']);
  });

  it('Prince / Princess cost a star and exclude each other; the Village School gives 2 and 1 per Trade event', () => {
    let s = withStars(makeCities(inMain(theme()), P0, [0]), P0, 1);
    s = setRes(s, P0, { wheat: 1, ore: 1, wood: 1, sheep: 1 });
    s = act(s, { type: 'rivalsPlayCard', playerId: P0, cardId: 'prince', fromFaceUp: true, settlementIndex: 0, slot: 'above2' });
    expect(starsOf(prin(s, P0))).toBe(0);
    s = setRes(withStars(s, P0, 1), P0, { sheep: 1, ore: 1 });
    expect(() => act(s, { type: 'rivalsPlayCard', playerId: P0, cardId: 'princess', fromFaceUp: true, settlementIndex: 0, slot: 'below2' })).toThrow(/Prince/);
    s = setHand(setRes(s, P0, { wood: 1, wheat: 1 }), P0, [{ cardId: 'villageSchool', set: 'eraOfProsperity' }]);
    s = act(s, { type: 'rivalsPlayCard', playerId: P0, cardId: 'villageSchool', settlementIndex: 1, slot: 'above' });
    expect(starsOf(prin(s, P0))).toBe(3);
    s = withStars(s, P0, 0);
    s = roll(s, P1, 1, 'trade');
    expect(starsOf(prin(s, P0))).toBe(1);
  });

  it('Taxation: whoever pays a star takes a resource of choice and 1 gold', () => {
    let s = withStars(withStars(theme(), P0, 1), P1, 0);
    s = setRes(s, P0, {});
    s = roll(s, P0, 4, 'eventCard', 'taxation');
    expect(s.rivals.pending.map((p) => p.playerId)).toEqual([P0]);
    s = choose(s, P0, { use: true, resources: ['ore'] });
    expect(rivalsResourcesOf(prin(s, P0))).toMatchObject({ ore: 1, gold: 1 });
    expect(starsOf(prin(s, P0))).toBe(0);
  });

  it('Insurrection: a building costing 2+ under a stack — or 1 star on Public Feeling', () => {
    let s = place(place(theme(), P0, 0, 'above', 'villageSchool', 'eraOfProsperity'), P1, 0, 'above', 'villageSchool', 'eraOfProsperity');
    s = withStars(s, P0, 1);
    s = roll(s, P0, 4, 'eventCard', 'insurrection');
    expect(s.rivals.pending[0]).toMatchObject({ kind: 'set', playerId: P0, handler: 'eraOfProsperity.publicFeeling' });
    s = choose(s, P0, { use: true });
    expect(s.rivals.pending[0]).toMatchObject({ kind: 'loseCard', playerId: P1, cardId: 'insurrection' });
    s = choose(s, P1, { site: { settlementIndex: 0, slot: 'above' } });
    expect(prin(s, P0).settlements[0]!.slots.above?.cardId).toBe('villageSchool');
    expect(prin(s, P1).settlements[0]!.slots.above).toBeUndefined();
  });

  it('Mercenaries keep 1 gold and 1 wool from the brigands; with 1 star everything', () => {
    let s = road(theme(), P0, 1, 'mercenaries');
    s = setRes(s, P0, { gold: 3, sheep: 3, wood: 3 });
    s = withStars(s, P0, 0);
    let a = roll(s, P0, 6, 'brigand');
    expect(rivalsResourcesOf(prin(a, P0))).toMatchObject({ gold: 1, sheep: 1 });
    s = withStars(s, P0, 1);
    a = roll(s, P0, 6, 'brigand');
    expect(a.rivals.pending[0]).toMatchObject({ kind: 'set', handler: 'eraOfProsperity.mercenaries' });
    a = choose(a, P0, { use: true });
    expect(rivalsResourcesOf(prin(a, P0))).toMatchObject({ gold: 3, sheep: 3 });
    expect(starsOf(prin(a, P0))).toBe(0);
  });

  it('the Aqueduct adds 1 on fields / pasture beside its city; the Builders’ Hut takes 1 off a 6+ building and gives a star on Celebration', () => {
    let s = place(makeCities(theme(), P0, [0]), P0, 0, 'above2', 'aqueduct', 'eraOfProsperity');
    s = setRes(s, P0, {});
    // Red: bottom region 1 is the pasture (4).
    s = roll(s, P0, 4, 'plentifulHarvest');
    expect(rivalsResourcesOf(prin(s, P0)).sheep).toBe(2);
    const t = place(makeCities(theme(), P0, [0]), P0, 0, 'above2', 'buildersHut', 'eraOfProsperity');
    const cost = effectiveCardCost(prin(t, P0), { id: 'x', name: 'x', kind: 'cityBuilding', cost: { wood: 2, brick: 2, ore: 2 }, text: '' });
    expect(Object.values(cost).reduce((a, b) => a + (b ?? 0), 0)).toBe(5);
    const c = roll(withStars(t, P0, 0), P1, 1, 'celebration');
    expect(starsOf(prin(c, P0))).toBe(1);
  });

  it('Thieves’ Hideout: a foreign card; 1 wool to move it and take 1 resource; gone at 5 strength or for 3 stars', () => {
    let s = setHand(inMain(theme()), P0, [{ cardId: 'thievesHideout', set: 'eraOfProsperity' }]);
    s = setRes(s, P0, { sheep: 2 });
    s = act(s, { type: 'rivalsPlayCard', playerId: P0, cardId: 'thievesHideout', location: { at: 'region', row: 'top', index: 0 } });
    expect(prin(s, P1).topRegions[0]!.expansion).toMatchObject({ cardId: 'thievesHideout', owner: P0 });
    const reg = prin(s, P1).bottomRegions[0]!;
    s = setRes(s, P0, { sheep: 1 });
    s = act(s, { type: 'rivalsUseCard', playerId: P0, location: { at: 'region', row: 'top', index: 0, in: P1 }, target: { at: 'region', row: 'bottom', index: 0 } });
    expect(prin(s, P1).bottomRegions[0]!.expansion?.cardId).toBe('thievesHideout');
    expect(prin(s, P1).bottomRegions[0]!.stored).toBe(reg.stored - 1);
    expect(rivalsResourcesOf(prin(s, P0))[reg.resource]).toBe(1);
    // The host pays 3 stars.
    let h = withStars(inMain(s, P1), P1, 3);
    h = act(h, { type: 'rivalsSetAction', playerId: P1, set: 'eraOfProsperity', action: 'payOffThieves' });
    expect(prin(h, P1).bottomRegions[0]!.expansion).toBeUndefined();
    // 5 strength: removed by itself.
    let k = place(place(makeCities(s, P1, [0]), P1, 0, 'above2', 'carlForkbeard', 'eraOfTurmoil'), P1, 0, 'below2', 'mercenaries', 'eraOfProsperity');
    k = act(inMain(k, P1), { type: 'endTurn', playerId: P1 });
    expect(prin(k, P1).bottomRegions[0]!.expansion).toBeUndefined();
  });

  it('Monument to the Prince: the opponent names 2 units, the builder takes 1 into the hand', () => {
    let s = withStars(makeCities(inMain(theme()), P0, [0]), P0, 2);
    s = place(place(place(s, P1, 0, 'above', 'candamir'), P1, 1, 'above', 'harald'), P1, 1, 'below', 'austin');
    s = setHand(setRes(s, P0, { gold: 2, brick: 1 }), P0, [{ cardId: 'monumentToThePrince', set: 'eraOfProsperity' }]);
    const vp = calculateVictoryPoints(s, P0, true);
    s = act(s, { type: 'rivalsPlayCard', playerId: P0, cardId: 'monumentToThePrince', settlementIndex: 0, slot: 'above2' });
    expect(calculateVictoryPoints(s, P0, true)).toBe(vp + 1);
    expect(s.rivals.pending[0]).toMatchObject({ kind: 'set', playerId: P1, handler: 'eraOfProsperity.monumentName' });
    s = choose(s, P1, { sites: [{ settlementIndex: 1, slot: 'above' }, { settlementIndex: 1, slot: 'below' }] });
    expect(s.rivals.pending[0]).toMatchObject({ playerId: P0, handler: 'eraOfProsperity.monumentTake' });
    s = choose(s, P0, { site: { settlementIndex: 1, slot: 'above' } });
    expect(prin(s, P0).hand.map((c) => c.cardId)).toEqual(['harald']);
    expect(prin(s, P1).settlements[1]!.slots.above).toBeUndefined();
  });

  it('Bera: up to 2 stars, or 1 resource per VP ahead (the victim chooses which); Court Astrologer: 1 star, an event of choice', () => {
    let s = withStars(withStars(inMain(theme()), P1, 3), P0, 0);
    s = setHand(s, P0, [{ cardId: 'bera', set: 'eraOfProsperity' }]);
    let a = act(s, { type: 'rivalsPlayCard', playerId: P0, cardId: 'bera', option: 0 });
    expect(starsOf(prin(a, P0))).toBe(2);
    expect(starsOf(prin(a, P1))).toBe(1);
    expect(() => act(s, { type: 'rivalsPlayCard', playerId: P0, cardId: 'bera', option: 1 })).toThrow(/victory points/);
    a = makeCities(s, P1, [0, 1]);
    a = act(a, { type: 'rivalsPlayCard', playerId: P0, cardId: 'bera', option: 1 });
    expect(a.rivals.pending[0]).toMatchObject({ kind: 'set', playerId: P1, handler: 'eraOfProsperity.beraGive', data: { count: 2 } });
    // Court Astrologer.
    let c = place(makeCities(withStars(inMain(theme()), P0, 1), P0, [0]), P0, 0, 'above2', 'princess', 'eraOfProsperity');
    c = setHand(c, P0, [{ cardId: 'courtAstrologer', set: 'eraOfProsperity' }]);
    c = act(c, { type: 'rivalsPlayCard', playerId: P0, cardId: 'courtAstrologer', option: 3 });
    expect(starsOf(prin(c, P0))).toBe(0);
    expect(c.rivals.pending.map((p) => p.kind)).toEqual(['resources', 'resources']);
  });

  it('Court Astrologer’s Brigand Attack: the Mercenaries’ owner may pay a star first', () => {
    let c = place(makeCities(withStars(inMain(theme()), P0, 1), P0, [0]), P0, 0, 'above2', 'prince', 'eraOfProsperity');
    c = setHand(c, P0, [{ cardId: 'courtAstrologer', set: 'eraOfProsperity' }]);
    c = withStars(road(c, P1, 1, 'mercenaries'), P1, 1);
    c = setRes(c, P1, { gold: 3, sheep: 3, wood: 3 });
    c = act(c, { type: 'rivalsPlayCard', playerId: P0, cardId: 'courtAstrologer', option: 0 });
    expect(c.rivals.pending[0]).toMatchObject({ kind: 'set', playerId: P1, handler: 'eraOfProsperity.mercenaries' });
    c = choose(c, P1, { use: true });
    expect(rivalsResourcesOf(prin(c, P1))).toMatchObject({ gold: 3, sheep: 3 });
    expect(c.phase).toBe('main');
  });

  it('Prosperity: a city for 1 ore and 2 grain with an Aqueduct; Hospital, Common Land, Small Market Town, Traveling Theater', () => {
    let s = place(makeCities(inMain(theme()), P0, [0]), P0, 0, 'above2', 'aqueduct', 'eraOfProsperity');
    s = setHand(setRes(s, P0, { ore: 1, wheat: 2 }), P0, [{ cardId: 'prosperity', set: 'eraOfProsperity' }]);
    s = act(s, { type: 'rivalsPlayCard', playerId: P0, cardId: 'prosperity', settlementIndex: 1 });
    expect(prin(s, P0).settlements.every((n) => n.isCity)).toBe(true);
    expect(rivalsResourcesOf(prin(s, P0))).toMatchObject({ ore: 0, wheat: 0 });
    s = place(s, P0, 0, 'below2', 'hospital', 'eraOfProsperity');
    s = act(withStars(s, P0, 0), { type: 'rivalsUseCard', playerId: P0, location: { settlementIndex: 0, slot: 'below2' }, option: 0 });
    expect(starsOf(prin(s, P0))).toBe(1);
    s = place(s, P0, 1, 'above2', 'commonLand', 'eraOfProsperity');
    s = setRes(s, P0, { brick: 1 });
    s = act(s, { type: 'rivalsUseCard', playerId: P0, location: { settlementIndex: 1, slot: 'above2' }, giveResources: ['brick'], resources: ['ore'] });
    expect(rivalsResourcesOf(prin(s, P0))).toMatchObject({ brick: 0, ore: 1 });
    expect(starsOf(prin(s, P0))).toBe(0);
    // Small Market Town on the road between the cities: a full region trades 1.
    s = road(s, P0, 1, 'smallMarketTown');
    s = setRes(s, P0, { wood: 3 });
    s = act(s, { type: 'rivalsUseCard', playerId: P0, location: { at: 'road', index: 1 }, giveResources: ['wood'], resources: ['gold'] });
    expect(rivalsResourcesOf(prin(s, P0))).toMatchObject({ wood: 2, gold: 1 });
    // Traveling Theater: build (+1 star), not moved that turn; next turn moves to another free road.
    let t = setHand(setRes(patchP(s, P0, (p) => ({ ...p, roadRight: true })), P0, { wheat: 1, gold: 1, ore: 1 }), P0, [{ cardId: 'travelingTheater', set: 'eraOfProsperity' }]);
    t = act(t, { type: 'rivalsPlayCard', playerId: P0, cardId: 'travelingTheater', location: { at: 'road', index: 2 } });
    expect(starsOf(prin(t, P0))).toBe(1);
    expect(() => act(t, { type: 'rivalsUseCard', playerId: P0, location: { at: 'road', index: 2 }, params: { road: 2, row: 'top' } })).toThrow();
    t = patchR(t, (r) => ({ ...r, usedThisTurn: {} }));
    const free = prin(t, P0).roadCards;
    expect(free?.[2]?.cardId).toBe('travelingTheater');
  });
});
