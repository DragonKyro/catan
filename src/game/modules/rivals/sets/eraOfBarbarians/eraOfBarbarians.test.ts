import { describe, expect, it } from 'vitest';
import type { RivalsCardRef } from '../../../../types';
import { calculateVictoryPoints } from '../../../../scoring/points';
import { RIVALS_CARDS, RIVALS_THEME_DRAW_CARDS } from '../../catalogue';
import { rivalsResourcesOf } from '../../state';
import { P0, P1, act, afterSetup, game, inMain, makeCities, patchP, place, prin, roll, setHand, setRes, type G } from '../../testSupport';
import { barbarianStrength, barbarianUnits, triumphOf } from './rules';

// The Era of Barbarians (Age of Darkness pp. 6, 16-18), one test per rule.

const B = 'eraOfBarbarians' as const;
const ref = (cardId: string): RivalsCardRef => ({ cardId, set: B });
const main = (seed = 1): G => inMain(afterSetup(game('eraOfBarbarians', seed)));
const play = (s: G, cardId: string, extra: Record<string, unknown> = {}, pid = P0): G => act(s, { type: 'rivalsPlayCard', playerId: pid, cardId, ...extra });
const head = (s: G) => s.rivals.pending[0];
const withTriumph = (s: G, pid: string, level: number): G =>
  patchP(s, pid, (p) => ({ ...p, markers: [{ card: { cardId: 'triumphCard', set: B, level, fromFaceUp: true }, row: 'top', index: 0 }] }));

describe('The Era of Barbarians: set-up', () => {
  it('13 VP; 2 draw stacks of 12; 2 Castles and 2 Triumph Cards face up; the Barbarian Attacks above Yule', () => {
    const s = afterSetup(game('eraOfBarbarians', 4));
    expect(s.settings.victoryPointsToWin).toBe(13);
    expect(s.rivals.drawStacks.filter((st) => st.set === B).map((st) => st.cards.length)).toEqual([12, 12]);
    expect([...s.rivals.faceUpStack].sort()).toEqual(['castle', 'castle', 'triumphCard', 'triumphCard']);
    expect(RIVALS_THEME_DRAW_CARDS.eraOfBarbarians.reduce((n, e) => n + e.count, 0)).toBe(28);
    const deck = s.rivals.eventDeck;
    expect(deck[3]).toBe('yule');
    expect(deck.slice(0, 3)).not.toContain('barbarianAttack');
    expect(deck.filter((c) => c === 'barbarianAttack')).toHaveLength(3);
  });
});

describe('The Era of Barbarians: the Barbarian Attack', () => {
  it('fewer units than city VP: discard 2 resources (1 with a Secret Brotherhood); the card goes under the top 4', () => {
    let s = makeCities(main(), P0, [0]);
    expect(barbarianStrength(s, P0)).toBe(2);
    expect(barbarianUnits(s, P0)).toBe(0);
    s = setRes(s, P0, { wood: 2, brick: 2 });
    s = roll(s, P0, 6, 'eventCard', 'barbarianAttack');
    expect(head(s)).toMatchObject({ kind: 'set', handler: 'eraOfBarbarians.ransack', playerId: P0, data: { count: 2 } });
    expect(s.rivals.eventDeck[s.rivals.eventDeck.length - 5]).toBe('barbarianAttack');
    s = act(s, { type: 'rivalsChoose', playerId: P0, resources: ['wood', 'brick'] });
    expect(rivalsResourcesOf(prin(s, P0))).toMatchObject({ wood: 1, brick: 1 });
    // Settlements only: nothing happens to P1.
    expect(s.rivals.pending).toEqual([]);

    let t = place(makeCities(main(), P0, [0]), P0, 0, 'above2', 'secretBrotherhood', B);
    t = roll(setRes(t, P0, { wood: 2, brick: 2 }), P0, 6, 'eventCard', 'barbarianAttack');
    expect(head(t)).toMatchObject({ data: { count: 1 } });
  });

  it('more units and a city: 2 resources, or the Triumph Card one level up', () => {
    let s = makeCities(main(), P0, [0]);
    s = place(place(place(s, P0, 0, 'above', 'candamir'), P0, 0, 'below', 'harald'), P0, 1, 'above', 'inga');
    s = withTriumph(s, P0, 1);
    expect(barbarianUnits(s, P0)).toBe(3);
    s = roll(s, P0, 6, 'eventCard', 'barbarianAttack');
    expect(head(s)).toMatchObject({ handler: 'eraOfBarbarians.victory', playerId: P0 });
    const vp = calculateVictoryPoints(s, P0, true);
    s = act(s, { type: 'rivalsChoose', playerId: P0, option: 1 });
    expect(triumphOf(s, P0)).toMatchObject({ level: 2, vp: 1 });
    expect(calculateVictoryPoints(s, P0, true)).toBe(vp + 1);
  });

  it('Arnd, the Caravel and the Castle with the Border Fortress count extra units; a Barbarian Stronghold adds strength', () => {
    let s = makeCities(main(), P0, [0, 1]);
    s = place(place(s, P0, 0, 'above', 'arnd', B), P0, 0, 'below', 'candamir');
    expect(barbarianUnits(s, P0)).toBe(3);
    s = place(place(s, P0, 1, 'above', 'caravel', B), P0, 1, 'below', 'lumberShip');
    expect(barbarianUnits(s, P0)).toBe(6);
    s = patchP(s, P0, (p) => ({ ...p, bottomRegions: p.bottomRegions.map((r, i) => (i === 0 ? { ...r, expansion: { cardId: 'borderFortress', set: B, level: 4 } } : r)) }));
    s = place(s, P0, 0, 'above2', 'castle', B);
    expect(barbarianUnits(s, P0)).toBe(10);
    expect(barbarianStrength(s, P0)).toBe(5);
    s = patchP(s, P0, (p) => ({ ...p, roadCards: { 1: { cardId: 'barbarianStronghold', set: B, owner: P1 } } }));
    expect(barbarianStrength(s, P0)).toBe(6);
  });

  it('the Triumph Card comes into play with the first city (Theme Game)', () => {
    let s = setRes(main(), P0, { ore: 3, wheat: 2 });
    s = act(s, { type: 'rivalsBuildCenter', playerId: P0, kind: 'city', settlementIndex: 0 });
    expect(triumphOf(s, P0)).toMatchObject({ level: 1, vp: 0 });
    expect(s.rivals.faceUpStack.filter((c) => c === 'triumphCard')).toHaveLength(1);
  });

  it('Barbarian Stronghold: beside an opponent’s city; it leaves when their Triumph Card shows 3 VP', () => {
    let s = makeCities(main(), P1, [1]);
    s = setRes(setHand(s, P0, [ref('barbarianStronghold')]), P0, { wood: 1, gold: 1 });
    expect(() => play(s, 'barbarianStronghold', { location: { at: 'road', index: 0 } })).toThrow();
    s = play(s, 'barbarianStronghold', { location: { at: 'road', index: 1 } });
    expect(prin(s, P1).roadCards?.[1]?.cardId).toBe('barbarianStronghold');
    s = withTriumph(s, P1, 4);
    s = act(setRes(s, P0, { wood: 3 }), { type: 'rivalsTrade', playerId: P0, mode: 'bank3to1', give: 'wood', receive: 'ore' });
    expect(prin(s, P1).roadCards?.[1]).toBeUndefined();
  });
});

describe('The Era of Barbarians: cards', () => {
  it('Border Fortress: beside hills holding a brick, paid from there; 1 ore + 1 wool rotate it (1, 2, 4 strength)', () => {
    let s = setRes(main(), P0, { brick: 1, ore: 1, sheep: 1 });
    const hills = prin(s, P0).bottomRegions.findIndex((r) => r.resource === 'brick');
    s = setHand(s, P0, [ref('borderFortress')]);
    s = play(s, 'borderFortress', { location: { at: 'region', row: 'bottom', index: hills } });
    expect(rivalsResourcesOf(prin(s, P0)).brick).toBe(0);
    s = act(s, { type: 'rivalsUseCard', playerId: P0, location: { at: 'region', row: 'bottom', index: hills } });
    expect(prin(s, P0).bottomRegions[hills]!.expansion?.level).toBe(2);
  });

  it('Siegfried: needs a Castle and 2 heroes; rotates the Triumph Card', () => {
    let s = place(makeCities(main(), P0, [0]), P0, 0, 'above2', 'castle', B);
    s = place(place(s, P0, 0, 'above', 'candamir'), P0, 1, 'above', 'harald');
    s = withTriumph(s, P0, 1);
    s = setHand(s, P0, [ref('siegfried')]);
    s = play(s, 'siegfried', { option: 1 });
    expect(triumphOf(s, P0)?.vp).toBe(1);
  });

  it('Alliance Against the Barbarians: 1 resource each for players with units, 1 more for the most units', () => {
    let s = withTriumph(makeCities(main(), P0, [0]), P0, 2);
    s = place(place(s, P0, 0, 'above', 'candamir'), P0, 1, 'above', 'harald');
    s = place(s, P1, 0, 'above', 'inga');
    s = setHand(s, P0, [ref('allianceAgainstTheBarbarians')]);
    s = play(s, 'allianceAgainstTheBarbarians');
    expect(s.rivals.pending.map((d) => (d.kind === 'resources' ? [d.playerId, d.count] : null))).toEqual([
      [P0, 2],
      [P1, 1],
    ]);
  });

  it('Wolfgang: on Celebration, 1 resource beside him; the opponent may take him over for 2 gold', () => {
    let s = place(main(), P0, 0, 'above', 'wolfgang', B);
    s = setRes(s, P0, {});
    s = setRes(s, P1, { gold: 2 });
    s = roll(s, P0, 6, 'celebration');
    expect(head(s)).toMatchObject({ handler: 'eraOfBarbarians.wolfgang', playerId: P0 });
    s = act(s, { type: 'rivalsChoose', playerId: P0, option: 3 });
    expect(head(s)).toMatchObject({ handler: 'eraOfBarbarians.wolfgangTakeover', playerId: P1 });
    s = act(s, { type: 'rivalsChoose', playerId: P1, use: true, site: { settlementIndex: 1, slot: 'below' } });
    expect(prin(s, P1).settlements[1]!.slots.below?.cardId).toBe('wolfgang');
    expect(prin(s, P0).settlements[0]!.slots.above).toBeUndefined();
    expect(rivalsResourcesOf(prin(s, P1)).gold).toBe(0);
  });

  it('Marie the Shieldmaiden: in a later turn she brings over one of 2 offered heroes', () => {
    let s = place(main(), P0, 0, 'above', 'marie', B);
    s = place(place(s, P1, 0, 'above', 'candamir'), P1, 1, 'above', 'harald');
    s = act(s, { type: 'rivalsUseCard', playerId: P0, location: { settlementIndex: 0, slot: 'above' } });
    expect(head(s)).toMatchObject({ handler: 'eraOfBarbarians.marieOffer', playerId: P1 });
    s = act(s, { type: 'rivalsChoose', playerId: P1, sites: [{ settlementIndex: 0, slot: 'above' }, { settlementIndex: 1, slot: 'above' }] });
    s = act(s, { type: 'rivalsChoose', playerId: P0, site: { settlementIndex: 1, slot: 'above' } });
    expect(prin(s, P0).settlements[0]!.slots.above?.cardId).toBe('harald');
    expect(s.rivals.discardPile.map((c) => c.cardId)).toContain('marie');
  });

  it('Baroc: 1 ore after a Brigand Attack (2 with your Barbarian Stronghold over there)', () => {
    let s = place(setRes(main(), P0, {}), P0, 0, 'above', 'baroc', B);
    s = roll(s, P1, 6, 'brigand');
    expect(rivalsResourcesOf(prin(s, P0)).ore).toBeGreaterThanOrEqual(1);
  });

  it('Retreat of the Barbarians: players with a unit pick from different stacks', () => {
    let s = place(place(main(), P0, 0, 'above', 'candamir'), P1, 0, 'above', 'inga');
    s = roll(s, P0, 6, 'eventCard', 'retreatOfTheBarbarians');
    expect(head(s)).toMatchObject({ handler: 'eraOfIntrigue.chooseStack', playerId: P0 });
    s = act(s, { type: 'rivalsChoose', playerId: P0, stackId: 'basic-1' });
    s = act(s, { type: 'rivalsChoose', playerId: P0, cardIndices: [0] });
    expect(head(s)).toMatchObject({ handler: 'eraOfIntrigue.chooseStack', playerId: P1, data: { exclude: ['basic-1'] } });
    expect(() => act(s, { type: 'rivalsChoose', playerId: P1, stackId: 'basic-1' })).toThrow(/different/);
  });

  it('card data matches the pictures (a few spot checks)', () => {
    expect(RIVALS_CARDS.castle!.cost).toEqual({ brick: 2, wood: 1, ore: 1 });
    expect(RIVALS_CARDS.caravel!.strength).toBe(2);
    expect(RIVALS_CARDS.wolfgang!.cost).toEqual({ gold: 2 });
    expect(RIVALS_CARDS.borderFortress!.levels?.points?.strength).toEqual([0, 1, 2, 4]);
  });
});
