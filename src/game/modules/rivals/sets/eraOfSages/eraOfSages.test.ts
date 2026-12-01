import { describe, expect, it } from 'vitest';
import type { RivalsPlacedCard, RivalsPrincipality } from '../../../../types';
import { RIVALS_THEME_DRAW_CARDS, getRivalsScenario } from '../../catalogue';
import { expandEntries } from '../../init';
import { calculateRivalsVp, rivalsResourcesOf } from '../../state';
import { calculateVictoryPoints } from '../../../../scoring/points';
import { P0, P1, act, afterSetup, game, inMain, makeCities, patchP, patchR, place, prin, rngFor, roll, setHand, setRes, withOnlyReadySets, type G } from '../../testSupport';
import { rollDie } from '../../../../rng';
import { owlsOf, sagesOf } from './owls';
import { ERA_OF_SAGES } from './cards';

// The Era of Sages (Age of Enlightenment pp. 10-11, 16-19): its decks, the
// owls on the sages, every card's effect and decision, its events and the Duel.

const theme = () => afterSetup(game('eraOfSages', 3));

// A sage beside region `index` of `row` with `owls`.
function putSage(s: G, pid = P0, cardId = 'principalSageWoman', row: 'top' | 'bottom' = 'top', index = 0, owls = 0): G {
  return patchP(s, pid, (p) => {
    const card: RivalsPlacedCard = { cardId, set: 'eraOfSages', stored: owls };
    const put = (regs: RivalsPrincipality['topRegions']) => regs.map((r, i) => (i === index ? { ...r, expansion: card } : r));
    return row === 'top' ? { ...p, topRegions: put(p.topRegions) } : { ...p, bottomRegions: put(p.bottomRegions) };
  });
}

const sageRef = (row: 'top' | 'bottom' = 'top', index = 0) => ({ at: 'region' as const, row, index });
const choose = (s: G, pid: string, fields: Record<string, unknown> = {}) => act(s, { type: 'rivalsChoose', playerId: pid, ...fields });

describe('The Era of Sages: decks', () => {
  it('41 cards: 2 stacks of 18 and 17, the 2 Manifestos face up, 4 event cards; 12 VP', () => {
    const all = expandEntries(RIVALS_THEME_DRAW_CARDS.eraOfSages, { halfMoon: true, faceUp: true });
    const events = expandEntries(ERA_OF_SAGES.events, { halfMoon: true, faceUp: true });
    expect(all.length + events.length).toBe(41);
    const s = game('eraOfSages', 1);
    const stacks = s.rivals.drawStacks.filter((st) => st.set === 'eraOfSages').map((st) => st.cards.length);
    expect(stacks).toEqual([18, 17]);
    expect(s.rivals.faceUpStack).toEqual(['manifesto', 'manifesto']);
    expect(getRivalsScenario('eraOfSages').defaultVpToWin).toBe(12);
    expect(s.settings.victoryPointsToWin).toBe(12);
    for (const id of ['famine', 'councilOfTheSages']) expect(s.rivals.eventDeck.filter((c) => c === id)).toHaveLength(2);
  });

  it('the Duel: the plain cards (one Manifesto in the stack), Famine and Council of the Sages', () => {
    const undo = withOnlyReadySets(['eraOfGold', 'eraOfTurmoil', 'eraOfSages']);
    try {
      const s = game('duelOfThePrinces', 2);
      const st = s.rivals.drawStacks.find((x) => x.set === 'eraOfSages')!;
      expect(st.cards).toHaveLength(19);
      expect(st.cards.filter((c) => c === 'manifesto')).toHaveLength(1);
      expect(s.rivals.eventPool).toContain('famine');
      expect(s.rivals.eventPool).toContain('councilOfTheSages');
    } finally {
      undo();
    }
  });
});

describe('The Era of Sages: sages and owls', () => {
  it('a sage goes beside a matching region with a resource, paid from it; it gains an owl when the number is rolled (boosters add none)', () => {
    let s = inMain(theme());
    s = setHand(s, P0, [{ cardId: 'peter', set: 'eraOfSages' }]);
    const p = prin(s, P0);
    const forest = p.topRegions.findIndex((r) => r.resource === 'wood');
    expect(p.topRegions[forest]!.stored).toBe(1);
    expect(() => act(s, { type: 'rivalsPlayCard', playerId: P0, cardId: 'peter', regionRow: 'bottom', regionIndex: 0 })).toThrow();
    s = act(s, { type: 'rivalsPlayCard', playerId: P0, cardId: 'peter', regionRow: 'top', regionIndex: forest });
    expect(prin(s, P0).topRegions[forest]!.stored).toBe(0);
    expect(sagesOf(prin(s, P0))).toHaveLength(1);
    const die = prin(s, P0).topRegions[forest]!.die;
    s = roll(s, P0, die, 'plentifulHarvest');
    expect(owlsOf(prin(s, P0))).toBe(1);
    // Owls aren't resources and don't count for the Brigand Attack.
    expect(rivalsResourcesOf(prin(s, P0)).wood).toBe(1);
  });

  it('an owl tops out at 3', () => {
    let s = putSage(inMain(theme()), P0, 'principalSageWoman', 'top', 0, 3);
    s = roll(s, P0, prin(s, P0).topRegions[0]!.die, 'plentifulHarvest');
    expect(owlsOf(prin(s, P0))).toBe(3);
  });
});

describe('The Era of Sages: action cards', () => {
  it('Wise Compensation: 3 owls, a free city — only with fewer cities or VP', () => {
    let s = putSage(inMain(theme()), P0, 'principalSageWoman', 'top', 0, 3);
    s = setHand(s, P0, [{ cardId: 'wiseCompensation', set: 'eraOfSages' }]);
    s = setRes(s, P0, {});
    // Equal cities and VP: not allowed.
    expect(() => act(s, { type: 'rivalsPlayCard', playerId: P0, cardId: 'wiseCompensation', settlementIndex: 0 })).toThrow(/fewer/);
    s = makeCities(s, P1, [0]);
    s = act(s, { type: 'rivalsPlayCard', playerId: P0, cardId: 'wiseCompensation', settlementIndex: 1 });
    expect(prin(s, P0).settlements[1]!.isCity).toBe(true);
    expect(owlsOf(prin(s, P0))).toBe(0);
    // The first city brings the Manifesto from the face-up stack.
    expect(prin(s, P0).markers?.some((m) => m.card.cardId === 'manifesto')).toBe(true);
    expect(s.rivals.faceUpStack).toEqual(['manifesto']);
  });

  it('Age of Enlightenment: 1 owl, 1 resource per VP on the Manifesto', () => {
    let s = putSage(makeCities(inMain(theme()), P0, [0]), P0, 'principalSageWoman', 'top', 0, 2);
    s = patchP(s, P0, (p) => ({ ...p, markers: [{ card: { cardId: 'manifesto', set: 'eraOfSages', stored: 2 } }] }));
    expect(calculateRivalsVp(s, P0)).toBe(3 + 2);
    s = setHand(s, P0, [{ cardId: 'ageOfEnlightenment', set: 'eraOfSages' }]);
    s = act(s, { type: 'rivalsPlayCard', playerId: P0, cardId: 'ageOfEnlightenment' });
    expect(owlsOf(prin(s, P0))).toBe(1);
    expect(s.rivals.pending[0]).toMatchObject({ kind: 'resources', count: 2, cardId: 'ageOfEnlightenment' });
  });

  it('Dispute of the Sages: die + owls; the winner takes 2, Robert wins a tie', () => {
    let s = putSage(putSage(inMain(theme()), P0, 'peter', 'top', 0, 2), P1, 'peter', 'top', 0, 0);
    s = setHand(s, P0, [{ cardId: 'disputeOfTheSages', set: 'eraOfSages' }]);
    // Same dice for both: P0 has 1 owl after paying, so P0 wins.
    const st = rngFor((x) => {
      const [a, r] = rollDie(x);
      return rollDie(r)[0] === a;
    });
    s = { ...s, rngState: st };
    s = act(s, { type: 'rivalsPlayCard', playerId: P0, cardId: 'disputeOfTheSages' });
    expect(s.rivals.pending[0]).toMatchObject({ kind: 'resources', playerId: P0, count: 2 });
    // A tie (P0 pays its only owl) goes to Robert's owner.
    let t = putSage(putSage(inMain(theme()), P0, 'peter', 'top', 0, 1), P1, 'peter', 'top', 0, 0);
    t = place(makeCities(t, P1, [0]), P1, 0, 'above2', 'robert', 'eraOfSages');
    t = setHand(t, P0, [{ cardId: 'disputeOfTheSages', set: 'eraOfSages' }]);
    t = act({ ...t, rngState: st }, { type: 'rivalsPlayCard', playerId: P0, cardId: 'disputeOfTheSages' });
    expect(t.rivals.pending[0]).toMatchObject({ kind: 'resources', playerId: P1, count: 2 });
  });

  it('Great Foresight: look through the event stack and take 1 event (not the Yule) out of the game', () => {
    let s = putSage(inMain(theme()), P0, 'peter', 'top', 0, 1);
    s = setHand(s, P0, [{ cardId: 'greatForesight', set: 'eraOfSages' }]);
    s = act(s, { type: 'rivalsPlayCard', playerId: P0, cardId: 'greatForesight' });
    expect(s.rivals.pending[0]).toMatchObject({ kind: 'set', handler: 'eraOfSages.greatForesight' });
    const yule = s.rivals.eventDeck.indexOf('yule');
    expect(() => choose(s, P0, { option: yule })).toThrow(/Yule/);
    const i = s.rivals.eventDeck.indexOf('famine');
    const before = s.rivals.eventDeck.length;
    s = choose(s, P0, { option: i });
    expect(s.rivals.eventDeck).toHaveLength(before - 1);
    expect(s.rivals.eventDeck.filter((c) => c === 'famine')).toHaveLength(1);
    // Out of the game: Yule doesn't bring it back.
    const y = roll(s, P0, 2, 'eventCard', 'yule');
    const all = [...y.rivals.eventDeck, y.rivals.lastEventCard];
    expect(all.filter((c) => c === 'famine')).toHaveLength(1);
  });

  it('Power of the Groves: 1 owl per grove, shared out among 2+ sages', () => {
    let s = putSage(putSage(inMain(theme()), P0, 'peter', 'top', 0, 0), P0, 'piet', 'bottom', 2, 0);
    s = place(place(s, P0, 0, 'above', 'groveOfPeace', 'eraOfSages'), P0, 1, 'above', 'groveOfJustice', 'eraOfSages');
    s = setHand(s, P0, [{ cardId: 'powerOfTheGroves', set: 'eraOfSages' }]);
    s = act(s, { type: 'rivalsPlayCard', playerId: P0, cardId: 'powerOfTheGroves', params: { sages: [sageRef('bottom', 2), sageRef('bottom', 2)] } });
    expect(sagesOf(prin(s, P0)).map((x) => x.owls)).toEqual([0, 2]);
  });

  it('Wise Protection: the victim with an attack card puts the whole hand under the stacks; Grove of Peace may stop it', () => {
    let s = putSage(inMain(theme()), P0, 'peter', 'top', 0, 1);
    s = setHand(s, P0, [{ cardId: 'wiseProtection', set: 'eraOfSages' }]);
    s = setHand(s, P1, [{ cardId: 'wiseProtection', set: 'eraOfSages' }, { cardId: 'scout', set: 'basic' }]);
    let a = act(s, { type: 'rivalsPlayCard', playerId: P0, cardId: 'wiseProtection' });
    expect(owlsOf(prin(a, P0))).toBe(0);
    expect(a.rivals.pending[0]).toMatchObject({ kind: 'set', playerId: P1, handler: 'eraOfSages.wiseProtection' });
    a = choose(a, P1, { stackIds: ['eraOfSages-1', 'basic-2'] });
    expect(prin(a, P1).hand).toEqual([]);
    expect(a.rivals.drawStacks.find((x) => x.id === 'basic-2')!.cards.at(-1)).toBe('scout');
    // Grove of Peace (1 owl): a roll above 3 stops it.
    let b = putSage(place(s, P1, 0, 'above', 'groveOfPeace', 'eraOfSages'), P1, 'peter', 'top', 0, 1);
    b = act({ ...b, rngState: rngFor((x) => rollDie(x)[0] === 5) }, { type: 'rivalsPlayCard', playerId: P0, cardId: 'wiseProtection' });
    expect(b.rivals.pending[0]).toMatchObject({ kind: 'set', playerId: P1, handler: 'eraOfSages.peace' });
    b = choose(b, P1, { use: true });
    expect(b.rivals.pending).toEqual([]);
    expect(prin(b, P1).hand).toHaveLength(2);
    expect(owlsOf(prin(b, P1))).toBe(0);
  });
});

describe('The Era of Sages: groves and city expansions', () => {
  it('Grove of Justice: before the roll, 2 owls set the event die', () => {
    let s = putSage(place(theme(), P0, 0, 'above', 'groveOfJustice', 'eraOfSages'), P0, 'peter', 'top', 0, 2);
    s = patchR({ ...s, phase: 'rollOrPlayKnight', currentPlayerIndex: 0 }, (r) => ({ ...r, pending: [] }));
    s = act(s, { type: 'rivalsUseCard', playerId: P0, location: { settlementIndex: 0, slot: 'above' }, option: 2 });
    expect(owlsOf(prin(s, P0))).toBe(0);
    s = act(s, { type: 'rollDice', playerId: P0, dice: [1, 1] });
    expect(s.rivals.eventDie).toBe('celebration');
  });

  it('Grove of Vigilance: a rolled Trade becomes an event card (the roll waits for the answer)', () => {
    let s = putSage(place(theme(), P1, 0, 'above', 'groveOfVigilance', 'eraOfSages'), P1, 'peter', 'top', 0, 1);
    s = roll(s, P0, 3, 'trade', 'yearOfPlenty');
    expect(s.rivals.pending[0]).toMatchObject({ kind: 'set', playerId: P1, handler: 'eraOfSages.vigilance' });
    expect(s.rivals.lastEventCard).toBeNull();
    s = choose(s, P1, { use: true });
    expect(s.rivals.eventDie).toBe('eventCard');
    expect(s.rivals.lastEventCard).toBe('yearOfPlenty');
    expect(s.phase).toBe('main');
  });

  it('Grove of Fraternity: draw 3, then the opponent may draw 1', () => {
    let s = putSage(place(inMain(theme()), P0, 0, 'above', 'groveOfFraternity', 'eraOfSages'), P0, 'peter', 'top', 0, 1);
    const hand = prin(s, P0).hand.length;
    s = act(s, { type: 'rivalsUseCard', playerId: P0, location: { settlementIndex: 0, slot: 'above' }, params: { stackIds: ['basic-1', 'basic-1', 'eraOfSages-2'] } });
    expect(prin(s, P0).hand).toHaveLength(hand + 3);
    expect(s.rivals.pending[0]).toMatchObject({ kind: 'set', playerId: P1, handler: 'eraOfSages.fraternityDraw' });
    const opp = prin(s, P1).hand.length;
    s = choose(s, P1, { stackId: 'basic-3' });
    expect(prin(s, P1).hand).toHaveLength(opp + 1);
    expect(() => act(s, { type: 'rivalsUseCard', playerId: P0, location: { settlementIndex: 0, slot: 'above' }, params: { stackIds: ['basic-1'] } })).toThrow();
  });

  it('Grove of Freedom: look through a stack and take any card; Grove of Great Foresight reorders the top 3 events', () => {
    let s = putSage(place(place(inMain(theme()), P0, 0, 'above', 'groveOfFreedom', 'eraOfSages'), P0, 0, 'below', 'groveOfGreatForesight', 'eraOfSages'), P0, 'peter', 'top', 0, 3);
    s = act(s, { type: 'rivalsUseCard', playerId: P0, location: { settlementIndex: 0, slot: 'above' }, params: { stackId: 'basic-2' } });
    const pick = s.rivals.drawStacks.find((x) => x.id === 'basic-2')!.cards[4]!;
    s = choose(s, P0, { option: 4 });
    expect(prin(s, P0).hand.at(-1)!.cardId).toBe(pick);
    const deck = [...s.rivals.eventDeck];
    s = act(s, { type: 'rivalsUseCard', playerId: P0, location: { settlementIndex: 0, slot: 'below' } });
    const topCard = deck.at(-1)!;
    s = choose(s, P0, { params: { under: topCard === 'yule' ? [] : [0] } });
    if (topCard !== 'yule') {
      expect(s.rivals.eventDeck[0]).toBe(topCard);
      expect(s.rivals.eventDeck.at(-1)).toBe(deck.at(-2));
    }
  });

  it('Cole costs 3 owls; Academy of Sages pays a resource for an owl; the Courthouse lets the victim choose the Trade resource', () => {
    let s = putSage(makeCities(inMain(theme()), P0, [0]), P0, 'peter', 'top', 0, 2);
    s = setHand(s, P0, [{ cardId: 'cole', set: 'eraOfSages' }]);
    s = setRes(s, P0, { wheat: 2, ore: 1 });
    expect(() => act(s, { type: 'rivalsPlayCard', playerId: P0, cardId: 'cole', settlementIndex: 0, slot: 'above2' })).toThrow(/owls/);
    s = putSage(s, P0, 'peter', 'top', 0, 3);
    s = act(s, { type: 'rivalsPlayCard', playerId: P0, cardId: 'cole', settlementIndex: 0, slot: 'above2' });
    expect(owlsOf(prin(s, P0))).toBe(0);
    s = place(s, P0, 0, 'below2', 'academyOfSages', 'eraOfSages');
    s = setRes(s, P0, { brick: 1 });
    s = act(s, { type: 'rivalsUseCard', playerId: P0, location: { settlementIndex: 0, slot: 'below2' }, giveResources: ['brick'], target: sageRef() });
    expect(owlsOf(prin(s, P0))).toBe(1);
    // Courthouse.
    let t = place(makeCities(theme(), P1, [0]), P1, 0, 'above2', 'courthouse', 'eraOfSages');
    t = patchR(t, (r) => ({ ...r, tradeHolder: P0 }));
    t = roll(t, P0, 6, 'trade');
    expect(t.rivals.pending[0]).toMatchObject({ kind: 'set', playerId: P1, handler: 'eraOfSages.courthouse' });
    const r = (['brick', 'sheep', 'ore', 'wood'] as const).find((x) => rivalsResourcesOf(prin(t, P1))[x] > 0)!;
    t = choose(t, P1, { resources: [r] });
    expect(t.rivals.pending).toEqual([]);
  });

  it('the Courthouse against the Era of Gold’s Moneylender (the Duel): the victim chooses, and gives 2', () => {
    let t = place(makeCities(theme(), P1, [0]), P1, 0, 'above2', 'courthouse', 'eraOfSages');
    t = place(makeCities(t, P0, [0]), P0, 0, 'above2', 'moneylender', 'eraOfGold');
    t = setRes(setRes(t, P0, {}), P1, { brick: 1, ore: 1, wood: 1 });
    t = patchR(t, (r) => ({ ...r, tradeHolder: P0 }));
    t = roll(t, P0, 6, 'trade');
    expect(t.rivals.pending[0]).toMatchObject({ kind: 'set', playerId: P1, handler: 'eraOfSages.courthouse', data: { count: 2 } });
    const before = rivalsResourcesOf(prin(t, P1));
    t = choose(t, P1, { resources: ['brick', 'ore'] });
    const after = rivalsResourcesOf(prin(t, P1));
    expect([before.brick - after.brick, before.ore - after.ore, before.wood - after.wood]).toEqual([1, 1, 0]);
    expect(t.rivals.pending).toEqual([]);
  });

  it('Granary: 1 grain into an empty fields region of the opponent, then 1 other resource back; Famine passes it by', () => {
    let s = place(makeCities(inMain(theme()), P0, [0]), P0, 0, 'above2', 'granary', 'eraOfSages');
    s = setRes(s, P0, { wheat: 1 });
    s = setRes(s, P1, { ore: 1 });
    const f = prin(s, P1).topRegions.findIndex((r) => r.resource === 'wheat');
    s = act(s, {
      type: 'rivalsUseCard',
      playerId: P0,
      location: { settlementIndex: 0, slot: 'above2' },
      target: { at: 'region', row: 'top', index: f },
      resources: ['ore'],
    });
    expect(rivalsResourcesOf(prin(s, P1))).toMatchObject({ wheat: 1, ore: 0 });
    expect(rivalsResourcesOf(prin(s, P0))).toMatchObject({ wheat: 0, ore: 1 });
    // Famine: the Granary's owner keeps their grain; the other discards 1 grain.
    // (A 4 produces wool for Red, gold for Blue: no grain.)
    s = setRes(s, P0, { wheat: 1 });
    s = roll(s, P0, 4, 'eventCard', 'famine');
    expect(rivalsResourcesOf(prin(s, P0)).wheat).toBe(1);
    expect(rivalsResourcesOf(prin(s, P1)).wheat).toBe(0);
  });

  it('Famine without grain: discard 2 of your choice; Council of the Sages: owls or resources by the sages', () => {
    let s = setRes(putSage(theme(), P0, 'peter', 'top', 0, 0), P0, { ore: 2, brick: 1 });
    s = setRes(s, P1, {});
    s = roll(s, P0, 4, 'eventCard', 'famine');
    expect(s.rivals.pending[0]).toMatchObject({ kind: 'set', playerId: P0, handler: 'eraOfSages.famine', data: { count: 2 } });
    s = choose(s, P0, { resources: ['ore', 'brick'] });
    expect(rivalsResourcesOf(prin(s, P0))).toMatchObject({ ore: 1, brick: 0 });
    // Blue got 1 gold from the 4: it goes.
    expect(s.rivals.pending[0]).toMatchObject({ playerId: P1, data: { count: 1 } });
    s = choose(s, P1, { resources: ['gold'] });
    s = roll(s, P0, 4, 'eventCard', 'councilOfTheSages');
    expect(s.rivals.pending.map((p) => p.playerId)).toEqual([P0]);
    s = choose(s, P0, { option: 1, sites: [sageRef(), sageRef()] });
    expect(prin(s, P0).topRegions[0]!.stored).toBe(2);
  });

  it('The Manifesto: 1 lumber, 2 gold, 3 owls (or 1 owl and an attack card) per level; VP by level', () => {
    let s = putSage(makeCities(inMain(theme()), P0, [0]), P0, 'peter', 'top', 0, 3);
    s = patchP(s, P0, (p) => ({ ...p, markers: [{ card: { cardId: 'manifesto', set: 'eraOfSages', stored: 0 } }] }));
    s = setRes(s, P0, { wood: 2, gold: 3 });
    const vp = calculateVictoryPoints(s, P0, true);
    s = act(s, { type: 'rivalsUseCard', playerId: P0, location: { at: 'marker', index: 0 } });
    expect(calculateVictoryPoints(s, P0, true)).toBe(vp + 1);
    expect(owlsOf(prin(s, P0))).toBe(0);
    s = putSage(s, P0, 'peter', 'top', 0, 1);
    s = setRes(s, P0, { wood: 1, gold: 2 });
    s = setHand(s, P0, [{ cardId: 'wiseProtection', set: 'eraOfSages' }]);
    s = act(s, { type: 'rivalsUseCard', playerId: P0, location: { at: 'marker', index: 0 }, params: { attackCard: 0 } });
    expect(calculateVictoryPoints(s, P0, true)).toBe(vp + 2);
    expect(prin(s, P0).hand).toEqual([]);
  });

  it('Grove of Courage: 2 owls and a Feud passes you by', () => {
    let s = putSage(place(theme(), P1, 0, 'above', 'groveOfCourage', 'eraOfSages'), P1, 'peter', 'top', 0, 2);
    s = place(s, P1, 1, 'above', 'abbey');
    s = patchR(s, (r) => ({ ...r, strengthHolder: P0 }));
    s = roll(s, P0, 6, 'eventCard', 'feud');
    expect(s.rivals.pending[0]).toMatchObject({ kind: 'set', playerId: P1, handler: 'eraOfSages.courage' });
    s = choose(s, P1, { use: true });
    expect(s.rivals.pending).toEqual([]);
    expect(owlsOf(prin(s, P1))).toBe(0);
  });
});
