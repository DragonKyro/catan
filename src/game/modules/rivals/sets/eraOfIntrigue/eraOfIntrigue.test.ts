import { describe, expect, it } from 'vitest';
import type { RivalsCardRef } from '../../../../types';
import { calculateVictoryPoints } from '../../../../scoring/points';
import { rivalsCardCost, rivalsRequirementIssue } from '../../index';
import { RIVALS_CARDS, RIVALS_THEME_DRAW_CARDS } from '../../catalogue';
import { handLimit, rivalsResourcesOf, strengthPoints } from '../../state';
import { P0, P1, act, afterSetup, game, inMain, makeCities, place, prin, roll, setHand, setRes, type G } from '../../testSupport';
import { brotherhoodTax, revealedTop } from './rules';

// The Era of Intrigue (Age of Darkness pp. 8-11), one test per rule.

const I = 'eraOfIntrigue' as const;
const ref = (cardId: string): RivalsCardRef => ({ cardId, set: I });
const main = (seed = 1): G => inMain(afterSetup(game('eraOfIntrigue', seed)));
const play = (s: G, cardId: string, extra: Record<string, unknown> = {}, pid = P0): G =>
  act(s, { type: 'rivalsPlayCard', playerId: pid, cardId, ...extra });
const head = (s: G) => s.rivals.pending[0];

describe('The Era of Intrigue: set-up', () => {
  it('24 draw cards in 2 stacks of 12, no face-up stack, 12 VP', () => {
    const s = afterSetup(game('eraOfIntrigue', 2));
    const theme = s.rivals.drawStacks.filter((st) => st.set === I);
    expect(theme.map((st) => st.cards.length)).toEqual([12, 12]);
    expect(s.rivals.faceUpStack).toEqual([]);
    expect(s.settings.victoryPointsToWin).toBe(12);
    expect(RIVALS_THEME_DRAW_CARDS.eraOfIntrigue.reduce((n, e) => n + e.count, 0)).toBe(24);
    expect(s.rivals.eventDeck.filter((c) => c === 'religiousDispute')).toHaveLength(2);
    expect(s.rivals.eventDeck.filter((c) => c === 'goodNeighbors')).toHaveLength(2);
  });
});

describe('The Era of Intrigue: action cards', () => {
  it('Bishop: 1 gold from the opponent, then a gold field filled up', () => {
    let s = makeCities(main(), P0, [0]);
    s = place(s, P0, 0, 'above2', 'church', I);
    s = setRes(s, P0, {});
    s = setRes(s, P1, { gold: 2 });
    s = setHand(s, P0, [ref('bishop')]);
    s = play(s, 'bishop');
    expect(rivalsResourcesOf(prin(s, P1)).gold).toBe(1);
    // 1 gold received + a gold field (3 room) filled: 3 in all.
    expect(rivalsResourcesOf(prin(s, P0)).gold).toBe(3);
  });

  it('Bishop needs a Church (or Bishop’s See) and an opponent with gold', () => {
    let s = setHand(setRes(main(), P1, {}), P0, [ref('bishop')]);
    expect(rivalsRequirementIssue(s, P0, RIVALS_CARDS.bishop!)).toMatch(/Church/);
    s = place(makeCities(s, P0, [0]), P0, 0, 'above2', 'church', I);
    expect(rivalsRequirementIssue(s, P0, RIVALS_CARDS.bishop!)).toMatch(/no gold/);
  });

  it('Michael the Master Builder: the next building pays chosen resources with gold, once', () => {
    let s = setRes(makeCities(main(), P0, [0]), P0, { gold: 2, wheat: 2, wood: 1 });
    s = setHand(s, P0, [ref('michael'), ref('odinsTemple'), ref('church')]);
    s = play(s, 'michael', { resources: ['wood'] });
    expect(rivalsCardCost(s, P0, RIVALS_CARDS.odinsTemple!)).toEqual({ wood: 1, wheat: 2, gold: 1 });
    // The Church's price has no lumber: Michael waits for a building that uses it.
    expect(rivalsCardCost(s, P0, RIVALS_CARDS.church!)).toEqual(RIVALS_CARDS.church!.cost);
    s = play(s, 'odinsTemple', { settlementIndex: 0, slot: 'above2' });
    expect(rivalsResourcesOf(prin(s, P0))).toMatchObject({ gold: 1, wood: 0, wheat: 0 });
    expect(rivalsCardCost(s, P0, RIVALS_CARDS.odinsTemple!)).toEqual(RIVALS_CARDS.odinsTemple!.cost);
  });

  it('Missionary: the opponent gives up a hero; the attacker places it', () => {
    let s = place(makeCities(main(), P0, [0]), P0, 0, 'above2', 'church', I);
    s = place(s, P1, 0, 'above', 'candamir');
    s = place(s, P1, 1, 'below', 'harald');
    s = setHand(s, P0, [ref('missionary')]);
    s = play(s, 'missionary');
    expect(head(s)).toMatchObject({ kind: 'set', handler: 'eraOfIntrigue.missionaryPick', playerId: P1 });
    s = act(s, { type: 'rivalsChoose', playerId: P1, site: { settlementIndex: 0, slot: 'above' } });
    expect(head(s)).toMatchObject({ handler: 'eraOfIntrigue.missionaryPlace', playerId: P0 });
    s = act(s, { type: 'rivalsChoose', playerId: P0, site: { settlementIndex: 1, slot: 'below' } });
    expect(prin(s, P0).settlements[1]!.slots.below?.cardId).toBe('candamir');
    expect(prin(s, P1).settlements[0]!.slots.above).toBeUndefined();
  });

  it('Odin’s Priest: action cards and units of the hand go under the stacks; the Pilgrimage Site draws back', () => {
    let s = place(makeCities(main(), P0, [0]), P0, 0, 'above2', 'odinsTemple', I);
    s = place(s, P1, 0, 'above', 'pilgrimageSite', I);
    s = setHand(s, P1, ['brigitta', 'candamir', 'abbey']);
    s = setHand(s, P0, [ref('odinsPriest')]);
    s = play(s, 'odinsPriest');
    // Basic Set cards have 3 stacks to go under: the victim chooses.
    expect(head(s)).toMatchObject({ handler: 'eraOfIntrigue.underStacks', playerId: P1 });
    s = act(s, { type: 'rivalsChoose', playerId: P1, stackIds: ['basic-1', 'basic-2'] });
    expect(prin(s, P1).hand.map((c) => c.cardId)).toEqual(['abbey']);
    // The Pilgrimage Site: draw up to the hand limit at once.
    expect(head(s)).toMatchObject({ handler: 'eraOfIntrigue.draw', playerId: P1, cardId: 'pilgrimageSite', data: { count: 2 } });
    s = act(s, { type: 'rivalsChoose', playerId: P1, stackIds: ['basic-3', 'basic-3'] });
    expect(prin(s, P1).hand).toHaveLength(handLimit(prin(s, P1)));
  });

  it('Priestess of the Norns: choose a stack, then take up to 2 of its cards', () => {
    let s = place(makeCities(main(), P0, [0]), P0, 0, 'above2', 'odinsTemple', I);
    s = setHand(s, P0, [ref('priestessOfTheNorns')]);
    s = play(s, 'priestessOfTheNorns');
    s = act(s, { type: 'rivalsChoose', playerId: P0, stackId: 'eraOfIntrigue-1' });
    const st = s.rivals.drawStacks.find((x) => x.id === 'eraOfIntrigue-1')!;
    const want = [st.cards[3]!, st.cards[7]!];
    s = act(s, { type: 'rivalsChoose', playerId: P0, cardIndices: [3, 7] });
    expect(prin(s, P0).hand.map((c) => c.cardId)).toEqual(want);
    expect(s.rivals.drawStacks.find((x) => x.id === 'eraOfIntrigue-1')!.cards).toHaveLength(10);
  });
});

describe('The Era of Intrigue: expansions', () => {
  it('Red Light Tavern: units beside its road have 1 strength; it leaves once the host has 3 heroines', () => {
    let s = place(main(), P1, 0, 'above', 'candamir'); // 3 strength (Basic Set)
    const before = strengthPoints(prin(s, P1));
    s = setRes(setHand(s, P0, [ref('redLightTavern')]), P0, { wood: 1, wheat: 1 });
    s = play(s, 'redLightTavern', { location: { at: 'road', index: 1 } });
    expect(prin(s, P1).roadCards?.[1]?.owner).toBe(P0);
    expect(strengthPoints(prin(s, P1))).toBe(before - (RIVALS_CARDS.candamir!.strength! - 1));
    // 3 heroines: the tavern leaves after the next move.
    s = place(place(place(s, P1, 0, 'below', 'inga'), P1, 1, 'above', 'siglind'), P1, 1, 'below', 'judith', I);
    s = act(setRes(s, P0, { wood: 3 }), { type: 'rivalsTrade', playerId: P0, mode: 'bank3to1', give: 'wood', receive: 'ore' });
    expect(prin(s, P1).roadCards?.[1]).toBeUndefined();
    expect(s.rivals.discardPile.map((c) => c.cardId)).toContain('redLightTavern');
  });

  it('Abbey Brewery: free beside a fields region with a city; 2 grain turn it to a side', () => {
    let s = setRes(makeCities(main(), P0, [0]), P0, { wheat: 3 });
    s = setHand(s, P0, [ref('abbeyBrewery')]);
    s = play(s, 'abbeyBrewery', { location: { at: 'region', row: 'top', index: 2 } });
    const loc = { at: 'region' as const, row: 'top' as const, index: 2 };
    s = act(s, { type: 'rivalsUseCard', playerId: P0, location: loc, option: 4 });
    expect(strengthPoints(prin(s, P0))).toBe(2);
    expect(rivalsResourcesOf(prin(s, P0)).wheat).toBe(1);
  });

  it('Great Thingstead: needs Church and Temple; then no attack cards and no Religious Dispute', () => {
    let s = makeCities(main(), P0, [0]);
    expect(rivalsRequirementIssue(s, P0, RIVALS_CARDS.greatThingstead!)).toMatch(/Church/);
    s = place(place(s, P0, 0, 'above2', 'church', I), P0, 0, 'below2', 'odinsTemple', I);
    expect(rivalsRequirementIssue(s, P0, RIVALS_CARDS.greatThingstead!)).toBeNull();
    s = place(s, P0, 1, 'above', 'greatThingstead', I);
    expect(rivalsRequirementIssue(s, P0, RIVALS_CARDS.odinsPriest!)).toMatch(/Great Thingstead/);
    s = makeCities(setHand(s, P1, ['brigitta', 'abbey']), P1, [0]);
    s = roll(s, P0, 6, 'eventCard', 'religiousDispute');
    expect(prin(s, P1).hand).toHaveLength(2);
  });

  it('Religious Dispute: players with a city put their hand away; Church and Temple keep 2 each', () => {
    let s = makeCities(main(), P0, [0]);
    s = place(s, P0, 0, 'above2', 'church', I);
    s = setHand(s, P0, ['brigitta', 'abbey', 'scout']);
    s = setHand(s, P1, ['brigitta', 'abbey']); // no city: unaffected
    s = roll(s, P0, 6, 'eventCard', 'religiousDispute');
    expect(head(s)).toMatchObject({ handler: 'eraOfIntrigue.religiousDispute', playerId: P0, data: { keep: 2 } });
    s = act(s, { type: 'rivalsChoose', playerId: P0, handIndices: [0, 2] });
    expect(prin(s, P0).hand.map((c) => c.cardId)).toEqual(['brigitta', 'scout']);
    expect(prin(s, P1).hand).toHaveLength(2);
  });

  it('Bran sits on the Temple (2 VP together) and draws 2 cards', () => {
    let s = place(makeCities(main(), P0, [0]), P0, 0, 'above2', 'odinsTemple', I);
    const vp = calculateVictoryPoints(s, P0, true);
    s = setRes(setHand(s, P0, [ref('bran')]), P0, { sheep: 2, ore: 2 });
    s = play(s, 'bran', { settlementIndex: 0, slot: 'above2' });
    expect(prin(s, P0).settlements[0]!.slots.above2).toMatchObject({ cardId: 'bran', underneath: 'odinsTemple' });
    expect(calculateVictoryPoints(s, P0, true)).toBe(vp + 1);
    expect(head(s)).toMatchObject({ handler: 'eraOfIntrigue.draw', data: { count: 2 } });
  });

  it('Master of the Brotherhood: a leading opponent pays 2 gold per VP for a card-loss attack', () => {
    let s = place(main(), P1, 0, 'above', 'masterOfTheBrotherhood', I);
    s = place(makeCities(s, P0, [0, 1]), P0, 0, 'above2', 'odinsTemple', I);
    const lead = calculateVictoryPoints(s, P0, true) - calculateVictoryPoints(s, P1, true);
    expect(lead).toBeGreaterThan(0);
    expect(brotherhoodTax(s, P0, 'odinsPriest')).toBe(2 * lead);
    s = setRes(s, P0, {});
    expect(rivalsRequirementIssue(s, P0, RIVALS_CARDS.odinsPriest!)).toMatch(/Brotherhood/);
    expect(rivalsRequirementIssue(s, P1, RIVALS_CARDS.abbey!)).toMatch(/Brotherhood/);
  });

  it('Odin’s Fountain: a second exchange at the end of the turn', () => {
    let s = place(main(), P0, 0, 'above', 'odinsFountain', I);
    s = setHand(s, P0, ['brigitta', 'abbey', 'scout']);
    s = { ...s, phase: 'rivalsEndOfTurn' };
    s = act(s, { type: 'rivalsExchange', playerId: P0, putHandIndex: 0, putStackId: 'basic-1', takeStackId: 'basic-2' });
    s = act(s, { type: 'rivalsSetAction', playerId: P0, set: I, action: 'exchange2', params: { putHandIndex: 0, putStackId: 'basic-1', takeStackId: 'basic-3' } });
    expect(prin(s, P0).hand).toHaveLength(3);
    expect(() => act(s, { type: 'rivalsSetAction', playerId: P0, set: I, action: 'exchange2', params: { putHandIndex: 0, putStackId: 'basic-1', takeStackId: 'basic-3' } })).toThrow(/already/);
  });

  it('Good Neighbors: the top cards lie face up; the Pilgrimage Site takes a resource, Odin’s Fountain may draw', () => {
    let s = place(main(), P0, 0, 'above', 'pilgrimageSite', I);
    s = place(s, P1, 0, 'above', 'odinsFountain', I);
    s = roll(s, P0, 6, 'eventCard', 'goodNeighbors');
    for (const st of s.rivals.drawStacks) expect(revealedTop(s, st.id)).toBe(st.cards[0]);
    const kinds = s.rivals.pending.map((d) => (d.kind === 'set' ? d.handler : d.kind));
    expect(kinds).toEqual(['resources', 'eraOfIntrigue.fountainDraw']);
  });
});

