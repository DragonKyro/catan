import { describe, expect, it } from 'vitest';
import type { RivalsCardRef, RivalsLocation } from '../../../../types';
import { calculateVictoryPoints } from '../../../../scoring/points';
import { rivalsRequirementIssue } from '../../index';
import { RIVALS_CARDS, RIVALS_THEME_DRAW_CARDS } from '../../catalogue';
import { commercePoints, refreshRivalsAdvantages, rivalsResourcesOf } from '../../state';
import { P0, P1, act, afterSetup, game, inMain, makeCities, patchP, place, prin, roll, setHand, setRes, type G } from '../../testSupport';
import { residencesOf } from './rules';

// The Era of Merchant Princes (Age of Darkness pp. 12-15), one test per rule.

const M = 'eraOfMerchantPrinces' as const;
const ref = (cardId: string): RivalsCardRef => ({ cardId, set: M });
const main = (seed = 1): G => inMain(afterSetup(game('eraOfMerchantPrinces', seed)));
const play = (s: G, cardId: string, extra: Record<string, unknown> = {}, pid = P0): G => act(s, { type: 'rivalsPlayCard', playerId: pid, cardId, ...extra });
const head = (s: G) => s.rivals.pending[0];
// Region expansions beside top region `index` (P0's top row: wood 0, gold 1, wheat 2 — the Red start).
const residence = (s: G, pid: string, cardId: string, row: 'top' | 'bottom', index: number, level = 1): G =>
  patchP(s, pid, (p) => {
    const regs = row === 'top' ? p.topRegions : p.bottomRegions;
    const next = regs.map((r, i) => (i === index ? { ...r, expansion: { cardId, set: M, level } } : r));
    return row === 'top' ? { ...p, topRegions: next } : { ...p, bottomRegions: next };
  });
const regionOf = (s: G, pid: string, resource: string) =>
  [...prin(s, pid).topRegions.map((r, index) => ({ r, row: 'top' as const, index })), ...prin(s, pid).bottomRegions.map((r, index) => ({ r, row: 'bottom' as const, index }))].find(
    (x) => x.r.resource === resource,
  )!;

describe('The Era of Merchant Princes: set-up', () => {
  it('2 draw stacks of 12 and the 2 Commercial Harbors face up', () => {
    const s = afterSetup(game('eraOfMerchantPrinces', 3));
    expect(s.rivals.drawStacks.filter((st) => st.set === M).map((st) => st.cards.length)).toEqual([12, 12]);
    expect(s.rivals.faceUpStack).toEqual(['commercialHarbor', 'commercialHarbor']);
    expect(RIVALS_THEME_DRAW_CARDS.eraOfMerchantPrinces.reduce((n, e) => n + e.count, 0)).toBe(26);
    expect(s.settings.victoryPointsToWin).toBe(12);
  });
});

describe('The Era of Merchant Princes: Residences', () => {
  it('built at level 0 with a city; 2 wool from its pasture rotate it up (commerce 1, 2, 3)', () => {
    let s = makeCities(main(), P0, [0]);
    const pasture = regionOf(s, P0, 'sheep');
    s = setRes(s, P0, { sheep: 3 });
    s = setHand(s, P0, [ref('clothMerchantsResidence')]);
    const before = commercePoints(prin(s, P0));
    const loc: RivalsLocation = { at: 'region', row: pasture.row, index: pasture.index };
    s = play(s, 'clothMerchantsResidence', { location: loc });
    expect(commercePoints(prin(s, P0))).toBe(before);
    s = act(s, { type: 'rivalsUseCard', playerId: P0, location: loc });
    expect(commercePoints(prin(s, P0))).toBe(before + 1);
    expect(residencesOf(s, P0)[0]!.level).toBe(1);
    expect(rivalsResourcesOf(prin(s, P0)).sheep).toBe(1);
  });

  it('the Residence needs a city', () => {
    const s = main();
    expect(rivalsRequirementIssue(s, P0, RIVALS_CARDS.clothMerchantsResidence!)).toMatch(/city/);
  });

  it('Craft Guild rotates every Residence; Commercial Harbor turns one back for 2 resources', () => {
    let s = makeCities(main(), P0, [0]);
    const forest = regionOf(s, P0, 'wood');
    s = residence(s, P0, 'paperMerchantsResidence', forest.row, forest.index, 3); // level 2
    s = setRes(setHand(s, P0, [ref('craftGuild')]), P0, { ore: 3, wood: 1, brick: 1 });
    s = play(s, 'craftGuild', { settlementIndex: 0, slot: 'above2' });
    expect(residencesOf(s, P0)[0]!.level).toBe(3);
    const vp = calculateVictoryPoints(s, P0, true);
    s = place(s, P0, 0, 'below2', 'commercialHarbor', M);
    s = setRes(s, P0, {});
    s = act(s, { type: 'rivalsUseCard', playerId: P0, location: { settlementIndex: 0, slot: 'below2' }, target: { at: 'region', row: forest.row, index: forest.index }, resources: ['ore', 'wheat'] });
    expect(residencesOf(s, P0)[0]!.level).toBe(2);
    expect(rivalsResourcesOf(prin(s, P0))).toMatchObject({ ore: 1, wheat: 1 });
    // Level 3 → 2 loses the Paper Merchant's VP; the Harbor adds its own.
    expect(calculateVictoryPoints(s, P0, true)).toBe(vp - 1 + 1);
  });

  it('Commercial Metropolis: on a city, with a level 3 Residence or 6 commerce; 2 VP on top of the city', () => {
    let s = makeCities(main(), P0, [0]);
    expect(rivalsRequirementIssue(s, P0, RIVALS_CARDS.commercialMetropolis!)).toMatch(/Residence/);
    const pasture = regionOf(s, P0, 'sheep');
    s = residence(s, P0, 'clothMerchantsResidence', pasture.row, pasture.index, 4);
    expect(rivalsRequirementIssue(s, P0, RIVALS_CARDS.commercialMetropolis!)).toBeNull();
    const vp = calculateVictoryPoints(refreshRivalsAdvantages(s), P0, true);
    s = setRes(setHand(s, P0, [ref('commercialMetropolis')]), P0, { wood: 2, brick: 2, sheep: 2 });
    s = play(s, 'commercialMetropolis', { location: { at: 'metropolis', settlementIndex: 0 } });
    expect(calculateVictoryPoints(s, P0, true)).toBe(vp + 2);
  });
});

describe('The Era of Merchant Princes: trade', () => {
  it('Master Merchants’ Alliance: the opponent’s 3:1 trade gives its owner 1 of what they paid', () => {
    let s = place(makeCities(main(), P1, [0]), P1, 0, 'above2', 'masterMerchantsAlliance', M);
    s = setRes(s, P1, {});
    s = setRes(s, P0, { brick: 3 });
    s = act(s, { type: 'rivalsTrade', playerId: P0, mode: 'bank3to1', give: 'brick', receive: 'ore' });
    expect(rivalsResourcesOf(prin(s, P1)).brick).toBe(1);
  });

  it('Hergild: 1:1 with the resources you have a trade ship for, this turn', () => {
    let s = place(place(main(), P0, 0, 'above', 'lumberShip'), P0, 1, 'above', 'oreShip');
    s = setRes(setHand(s, P0, [ref('hergild')]), P0, { wood: 2 });
    s = play(s, 'hergild');
    s = act(s, { type: 'rivalsSetAction', playerId: P0, set: M, action: 'hergildTrade', params: { give: 'wood', receive: 'brick' } });
    s = act(s, { type: 'rivalsSetAction', playerId: P0, set: M, action: 'hergildTrade', params: { give: 'wood', receive: 'brick' } });
    expect(rivalsResourcesOf(prin(s, P0))).toMatchObject({ wood: 0, brick: 2 });
    expect(() => act(s, { type: 'rivalsSetAction', playerId: P0, set: M, action: 'hergildTrade', params: { give: 'sheep', receive: 'brick' } })).toThrow();
  });

  it('Brigand Camp: −1 commerce for its host; their Marketplace pays its owner 1 gold', () => {
    let s = place(place(main(), P1, 0, 'above', 'lumberShip'), P1, 0, 'below', 'marketplace');
    const before = commercePoints(prin(s, P1));
    s = setRes(setHand(s, P0, [ref('brigandCamp')]), P0, { sheep: 1, gold: 1 });
    s = play(s, 'brigandCamp', { location: { at: 'road', index: 1 } });
    expect(commercePoints(prin(s, P1))).toBe(before - 1);
    // A number on more of P0's regions than P1's: P1's Marketplace.
    const p0dice = [...prin(s, P0).topRegions, ...prin(s, P0).bottomRegions].map((r) => r.die);
    const p1dice = [...prin(s, P1).topRegions, ...prin(s, P1).bottomRegions].map((r) => r.die);
    const die = [1, 2, 3, 4, 5, 6].find((d) => p0dice.filter((x) => x === d).length > p1dice.filter((x) => x === d).length);
    if (die === undefined) return;
    s = setRes(s, P0, {});
    s = roll(s, P0, die, 'trade');
    expect(s.rivals.pending.some((d) => d.kind === 'resources' && d.reason === 'marketplace')).toBe(true);
    expect(rivalsResourcesOf(prin(s, P0)).gold).toBeGreaterThanOrEqual(1);
  });

  it('Trading Station: on the opponent’s city; 1 gold buys 1 of their resources once a turn', () => {
    let s = place(makeCities(main(), P0, [0]), P0, 0, 'above2', 'commercialHarbor', M);
    s = makeCities(s, P1, [1]);
    s = setRes(setHand(s, P0, [ref('tradingStation')]), P0, { brick: 1, sheep: 1, gold: 1 });
    s = setRes(s, P1, { ore: 2 });
    s = play(s, 'tradingStation', { location: { settlementIndex: 1, slot: 'above2' } });
    const loc: RivalsLocation = { settlementIndex: 1, slot: 'above2', in: P1 };
    s = act(s, { type: 'rivalsUseCard', playerId: P0, location: loc, resources: ['ore'] });
    expect(rivalsResourcesOf(prin(s, P0))).toMatchObject({ ore: 1, gold: 0 });
    expect(rivalsResourcesOf(prin(s, P1))).toMatchObject({ ore: 1, gold: 1 });
  });
});

describe('The Era of Merchant Princes: events', () => {
  it('Capricious Sea: Calm Sea gives 1 resource per trade ship; Storm sinks one (not with a Lighthouse)', () => {
    let s = place(place(main(), P0, 0, 'above', 'lumberShip'), P0, 1, 'above', 'oreShip');
    s = place(s, P1, 0, 'above', 'brickShip');
    let calm = roll(s, P0, 2, 'eventCard', 'capriciousSea');
    expect(calm.rivals.pending.filter((d) => d.kind === 'resources').map((d) => (d.kind === 'resources' ? [d.playerId, d.count] : null))).toEqual([
      [P0, 2],
      [P1, 1],
    ]);
    calm = roll(place(makeCities(s, P1, [0]), P1, 0, 'above2', 'lighthouse', M), P0, 6, 'eventCard', 'capriciousSea');
    expect(prin(calm, P1).settlements[0]!.slots.above?.cardId).toBe('brickShip');
    expect(head(calm)).toMatchObject({ kind: 'loseCard', playerId: P0 });
  });

  it('Hour of the Master Merchants: Residences rotate; one at level 3 fills its region instead', () => {
    let s = makeCities(main(), P0, [0]);
    const pasture = regionOf(s, P0, 'sheep');
    const forest = regionOf(s, P0, 'wood');
    s = residence(s, P0, 'clothMerchantsResidence', pasture.row, pasture.index, 4);
    s = residence(s, P0, 'paperMerchantsResidence', forest.row, forest.index, 1);
    s = setRes(s, P0, {});
    s = roll(s, P0, 6, 'eventCard', 'hourOfTheMasterMerchants');
    expect(residencesOf(s, P0).map((r) => [r.def.id, r.level])).toEqual(
      expect.arrayContaining([
        ['clothMerchantsResidence', 3],
        ['paperMerchantsResidence', 1],
      ]),
    );
    expect(rivalsResourcesOf(prin(s, P0)).sheep).toBeGreaterThanOrEqual(1);
  });
});
