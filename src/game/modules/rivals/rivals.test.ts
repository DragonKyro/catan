import { describe, expect, it } from 'vitest';
import type { Action, PlayerId, RivalsCardRef, RivalsResource, RivalsScenarioId, RivalsThemeSet } from '../../types';
import { getActingPlayerId } from '../../helpers';
import { calculateVictoryPoints } from '../../scoring/points';
import {
  RIVALS_BASIC_DRAW_CARDS,
  RIVALS_CARDS,
  RIVALS_CENTER_COSTS,
  RIVALS_EVENT_CARDS,
  RIVALS_SCENARIO_LIST,
  RIVALS_THEME_DRAW_CARDS,
  type RivalsDeckCardEntry,
} from './catalogue';
import { buildRivalsEventDeck } from './init';
import { rivalsMustReplenish } from './index';
import {
  exchangePickCost,
  handLimit,
  nextAdvantageHolder,
  refreshRivalsAdvantages,
  rivalsResourcesOf,
  strengthPoints,
} from './state';
import {
  P0,
  P1,
  act,
  addSettlement,
  afterSetup,
  game,
  inMain,
  makeCities,
  onTurn,
  patchP,
  place,
  prin,
  rngForDefenceDie,
  roll,
  setHand,
  setRes,
  withOnlyReadySets,
  type G,
} from './testSupport';

// Engine rules of The Rivals for Catan (2020 Rulebook, docs/catan rivals.pdf),
// one test per rule. States are built from a real game and then edited
// (testSupport.ts); dice and the event die are pinned by the RNG state.

function counts(list: readonly string[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const id of list) out[id] = (out[id] ?? 0) + 1;
  return out;
}

function expand(entries: readonly RivalsDeckCardEntry[], keep: (e: RivalsDeckCardEntry) => boolean = () => true): string[] {
  return entries.filter(keep).flatMap((e) => Array<string>(e.count).fill(e.cardId));
}

function costOf(cardId: string): Partial<Record<RivalsResource, number>> {
  return RIVALS_CARDS[cardId]!.cost;
}

const pendingKinds = (s: G) => s.rivals.pending.map((d) => `${d.kind}:${d.playerId}`);

// ---------------------------------------------------------------------------

describe('Rivals for Catan: set-up', () => {
  it('Introductory Game: 4 Basic draw stacks of 9, each player starts with the top 3 of a different stack', () => {
    const s = game('introductory', 3);
    expect(s.phase).toBe('rollOrPlayKnight');
    expect(s.settings.victoryPointsToWin).toBe(7);
    expect(s.rivals.drawStacks.map((st) => st.set)).toEqual(['basic', 'basic', 'basic', 'basic']);
    expect(s.rivals.drawStacks.map((st) => st.cards.length)).toEqual([6, 6, 9, 9]);
    expect(s.rivals.faceUpStack).toEqual([]);
    const all: string[] = s.rivals.drawStacks.flatMap((st) => st.cards);
    for (const pid of [P0, P1]) {
      const p = prin(s, pid);
      expect(p.hand).toHaveLength(3);
      expect(p.hand.every((c) => c.set === 'basic')).toBe(true);
      all.push(...p.hand.map((c) => c.cardId));
      expect(calculateVictoryPoints(s, pid, true)).toBe(2);
      expect(rivalsResourcesOf(p)).toEqual({ wood: 1, brick: 1, sheep: 1, wheat: 1, ore: 1, gold: 0 });
    }
    expect(all).toHaveLength(36);
    expect(counts(all)).toEqual(counts(expand(RIVALS_BASIC_DRAW_CARDS)));
  });

  it('Theme Games: 3 Basic stacks of 12, 2 Theme stacks (11 / 11 / 12), the face-up stack, then the set-up decisions', () => {
    const cases: Array<[RivalsScenarioId, string, number]> = [
      ['eraOfGold', 'merchantGuild', 11],
      ['eraOfTurmoil', 'hedgeTavern', 11],
      ['eraOfProgress', 'university', 12],
    ];
    for (const [id, faceUp, size] of cases) {
      const s = game(id, 5);
      const theme = id as Exclude<RivalsThemeSet, 'basic'>;
      expect(s.settings.victoryPointsToWin).toBe(12);
      expect(s.rivals.drawStacks.filter((st) => st.set === 'basic').map((st) => st.cards.length)).toEqual([12, 12, 12]);
      const themeStacks = s.rivals.drawStacks.filter((st) => st.set === theme);
      expect(themeStacks.map((st) => st.cards.length)).toEqual([size, size]);
      expect(counts(themeStacks.flatMap((st) => st.cards))).toEqual(counts(expand(RIVALS_THEME_DRAW_CARDS[theme], (e) => !e.faceUp)));
      expect(s.rivals.faceUpStack).toEqual([faceUp, faceUp]);
      expect(s.phase).toBe('rivalsSetup');
      expect(pendingKinds(s)).toEqual(['startingHand:p0', 'startingHand:p1', 'arrangeRegions:p0', 'arrangeRegions:p1']);
      expect(prin(s, P0).hand).toEqual([]);
      expect(getActingPlayerId(s)).toBe(P0);
      // Event deck: the Basic Set's event cards plus the Theme Set's.
      expect(counts(s.rivals.eventDeck.filter((c) => c !== 'yule'))).toEqual(
        counts([...expand(RIVALS_EVENT_CARDS.basic), ...expand(RIVALS_EVENT_CARDS[theme])]),
      );
    }
    // The Trading Base is an Era of Gold card.
    expect(game('eraOfGold').rivals.drawStacks.flatMap((st) => st.cards)).toContain('tradingBase');
  });

  it('Theme Games: each player picks 3 cards of a Basic stack (its order kept), then may rearrange their regions', () => {
    let s = game('eraOfGold', 2);
    const stack = [...s.rivals.drawStacks.find((st) => st.id === 'basic-1')!.cards];
    expect(() => act(s, { type: 'rivalsChoose', playerId: P1, stackId: 'basic-2', cardIndices: [0, 1, 2] })).toThrow(/not yours/);
    s = act(s, { type: 'rivalsChoose', playerId: P0, stackId: 'basic-1', cardIndices: [1, 4, 7] });
    expect(prin(s, P0).hand.map((c) => c.cardId)).toEqual([stack[1], stack[4], stack[7]]);
    expect(s.rivals.drawStacks.find((st) => st.id === 'basic-1')!.cards).toEqual(stack.filter((_, i) => ![1, 4, 7].includes(i)));
    // Only a Basic Set stack.
    expect(() => act(s, { type: 'rivalsChoose', playerId: P1, stackId: 'eraOfGold-1', cardIndices: [0, 1, 2] })).toThrow(/Basic/);
    s = act(s, { type: 'rivalsChoose', playerId: P1, stackId: 'basic-2', cardIndices: [0, 1, 2] });
    const p = prin(s, P0);
    const top = [p.bottomRegions[0]!.id, p.topRegions[1]!.id, p.topRegions[2]!.id];
    const bottom = [p.topRegions[0]!.id, p.bottomRegions[1]!.id, p.bottomRegions[2]!.id];
    s = act(s, { type: 'rivalsChoose', playerId: P0, top, bottom });
    expect(prin(s, P0).topRegions.map((r) => r.id)).toEqual(top);
    expect(prin(s, P0).bottomRegions.map((r) => r.id)).toEqual(bottom);
    s = act(s, { type: 'rivalsChoose', playerId: P1 });
    expect(s.phase).toBe('rollOrPlayKnight');
    expect(s.rivals.pending).toEqual([]);
  });

  it('The Duel of the Princes: 3 Basic + 3 Theme stacks without half-moon cards, no face-up stack, 6 plain + 6 half-moon event cards', () => {
    const undo = withOnlyReadySets();
    const s = game('duelOfThePrinces', 4);
    undo();
    expect(s.settings.victoryPointsToWin).toBe(13);
    expect(s.rivals.drawStacks.map((st) => st.set)).toEqual(['basic', 'basic', 'basic', 'eraOfGold', 'eraOfTurmoil', 'eraOfProgress']);
    expect(s.rivals.drawStacks.slice(0, 3).map((st) => st.cards.length)).toEqual([12, 12, 12]);
    for (const theme of ['eraOfGold', 'eraOfTurmoil', 'eraOfProgress'] as const) {
      const st = s.rivals.drawStacks.find((x) => x.set === theme)!;
      expect(counts(st.cards)).toEqual(counts(expand(RIVALS_THEME_DRAW_CARDS[theme], (e) => !e.halfMoon)));
    }
    expect(s.rivals.faceUpStack).toEqual([]);
    const sets = ['basic', 'eraOfGold', 'eraOfTurmoil', 'eraOfProgress'] as const;
    const plain = sets.flatMap((t) => expand(RIVALS_EVENT_CARDS[t], (e) => !e.halfMoon));
    expect(counts([...plain, 'yule'])).toEqual(counts(['yule', 'invention', 'yearOfPlenty', 'riots', 'travelingMerchant', 'plague']));
    const halfMoon = counts(sets.flatMap((t) => expand(RIVALS_EVENT_CARDS[t], (e) => !!e.halfMoon)));
    expect(Object.values(halfMoon).reduce((a, b) => a + b, 0)).toBe(15);
    const deck = counts(s.rivals.eventDeck);
    expect(s.rivals.eventDeck).toHaveLength(12);
    for (const id of [...plain, 'yule']) expect(deck[id], id).toBeGreaterThanOrEqual(1);
    const extra = { ...deck };
    for (const id of [...plain, 'yule']) extra[id]! -= 1;
    let picked = 0;
    for (const [id, n] of Object.entries(extra)) {
      if (n <= 0) continue;
      expect(n).toBeLessThanOrEqual(halfMoon[id] ?? 0);
      picked += n;
    }
    expect(picked).toBe(6);
  });

  it('Yule is 4th from the bottom of every event deck, and drawing it rebuilds the deck', () => {
    // (The Duel: with 3 sets ready, so the stacks are built at once.)
    const undo = withOnlyReadySets();
    try {
      for (const sc of RIVALS_SCENARIO_LIST) {
        for (const seed of [1, 2, 3, 4, 5]) {
          const deck = game(sc.id, seed).rivals.eventDeck;
          expect(deck[3], `${sc.id} seed ${seed}`).toBe('yule');
          expect(deck.filter((c) => c === 'yule')).toHaveLength(1);
          expect(buildRivalsEventDeck(sc.id, seed * 31)[0][3]).toBe('yule');
        }
      }
    } finally {
      undo();
    }
    // Yule on top: a new deck, then the next card is drawn and resolved.
    const s = roll(inMain(game('introductory')), P0, 6, 'eventCard', 'yule');
    expect(s.rivals.lastEventCard).not.toBe('yule');
    expect(s.rivals.eventDeck.filter((c) => c === 'yule')).toHaveLength(1);
    expect(s.rivals.eventDeck).toHaveLength(game('introductory').rivals.eventDeck.length);
  });
});

describe('Rivals for Catan: advantage tokens', () => {
  it('taken with 3+ points and strictly more; kept on a tie; lost below 3 or below the opponent, who takes it only with 3+', () => {
    const h = (holder: PlayerId | null, a: number, b: number) => nextAdvantageHolder(holder, { [P0]: a, [P1]: b });
    expect(h(null, 2, 0)).toBe(null);
    expect(h(null, 3, 3)).toBe(null);
    expect(h(null, 3, 2)).toBe(P0);
    expect(h(null, 1, 4)).toBe(P1);
    expect(h(P0, 3, 3)).toBe(P0);
    expect(h(P0, 5, 5)).toBe(P0);
    expect(h(P0, 4, 5)).toBe(P1);
    expect(h(P0, 2, 1)).toBe(null);
    expect(h(P0, 2, 2)).toBe(null);
    expect(h(P0, 2, 3)).toBe(P1);

    // In play: build heroes to 3+, the opponent ties (kept), then overtakes.
    let s = inMain(game('introductory'));
    const heroes = Object.values(RIVALS_CARDS).filter((d) => d.kind === 'unitHero' && d.cost.gold === undefined);
    const first = heroes.find((d) => (d.strength ?? 0) >= 3)!;
    s = setHand(s, P0, [first.id]);
    s = setRes(s, P0, first.cost);
    s = act(s, { type: 'rivalsPlayCard', playerId: P0, cardId: first.id, settlementIndex: 0, slot: 'above' });
    expect(s.rivals.strengthHolder).toBe(P0);
    expect(calculateVictoryPoints(s, P0, true)).toBe(3);
    // The opponent ties: the token stays.
    s = place(s, P1, 0, 'above', first.id);
    s = act(s, { type: 'endTurn', playerId: P0 });
    expect(strengthPoints(prin(s, P1))).toBe(strengthPoints(prin(s, P0)));
    expect(s.rivals.strengthHolder).toBe(P0);
    // One more point for the opponent: they take it.
    const one = heroes.find((d) => d.strength === 1)!;
    s = place(s, P1, 0, 'below', one.id);
    s = act(s, { type: 'rivalsReplenish', playerId: P0, stackId: 'basic-3' });
    expect(s.rivals.strengthHolder).toBe(P1);
  });
});

describe('Rivals for Catan: events', () => {
  // Units: heroes and trade ships; buildings don't count for Riots.
  const hero = Object.values(RIVALS_CARDS).find((d) => d.kind === 'unitHero' && (d.strength ?? 0) > 0)!.id;
  const hero2 = Object.values(RIVALS_CARDS).filter((d) => d.kind === 'unitHero' && (d.strength ?? 0) > 0)[1]!.id;
  const ship = 'brickShip';
  const ship2 = 'woolShip';

  function riotsTable(p0Gold: number, p1Gold: number): G {
    let s = afterSetup(game('eraOfTurmoil'));
    s = place(s, P0, 0, 'above', hero);
    s = place(s, P0, 0, 'below', ship);
    s = place(s, P0, 1, 'above', 'marketplace');
    s = place(s, P1, 0, 'above', hero);
    s = place(s, P1, 0, 'below', hero2);
    s = place(s, P1, 1, 'above', ship2);
    s = setRes(s, P0, { gold: p0Gold, wheat: 1 });
    return setRes(s, P1, { gold: p1Gold, wheat: 1 });
  }

  it('Riots: 1-2 units with strength or commerce pay 1 gold, 3+ pay 2; whoever does not pay loses one under a matching stack', () => {
    let s = roll(riotsTable(1, 2), P0, 6, 'eventCard', 'riots');
    expect(s.rivals.lastEventCard).toBe('riots');
    const [d0, d1] = s.rivals.pending;
    expect(d0).toMatchObject({ kind: 'loseCard', playerId: P0, reason: 'riots', payGold: 1 });
    // The Marketplace (a building with a commerce point) doesn't count.
    expect(d0!.kind === 'loseCard' && d0!.options).toEqual([
      { settlementIndex: 0, slot: 'above' },
      { settlementIndex: 0, slot: 'below' },
    ]);
    expect(d1).toMatchObject({ kind: 'loseCard', playerId: P1, reason: 'riots', payGold: 2 });
    expect(d1!.kind === 'loseCard' && d1!.options).toHaveLength(3);
    s = act(s, { type: 'rivalsChoose', playerId: P0, payGold: true });
    expect(rivalsResourcesOf(prin(s, P0)).gold).toBe(0);
    const before = s.rivals.drawStacks.find((st) => st.id === 'basic-1')!.cards.length;
    s = act(s, { type: 'rivalsChoose', playerId: P1, site: { settlementIndex: 1, slot: 'above' } });
    expect(prin(s, P1).settlements[1]!.slots.above).toBeUndefined();
    const basic1 = s.rivals.drawStacks.find((st) => st.id === 'basic-1')!.cards;
    expect(basic1).toHaveLength(before + 1);
    expect(basic1[basic1.length - 1]).toBe(ship2);
    expect(s.phase).toBe('main');

    // Without the gold, a unit must go.
    s = roll(riotsTable(0, 2), P0, 6, 'eventCard', 'riots');
    const d = s.rivals.pending[0]!;
    expect(d.kind === 'loseCard' && d.payGold).toBeUndefined();
    expect(() => act(s, { type: 'rivalsChoose', playerId: P0, payGold: true })).toThrow(/cannot pay/);
    expect(() => act(s, { type: 'rivalsChoose', playerId: P0, site: { settlementIndex: 1, slot: 'above' } })).toThrow(/offered/);
  });

  it('Riots: a Chapel protects only on its production die results (1-3, or 4-6 for the other Chapel)', () => {
    const table = (chapel: string) => place(makeCities(riotsTable(1, 2), P0, [0]), P0, 0, 'above2', chapel, 'eraOfTurmoil');
    expect(RIVALS_CARDS.chapel!.riotsProtection).toEqual([1, 2, 3]);
    expect(RIVALS_CARDS.chapel2!.riotsProtection).toEqual([4, 5, 6]);
    expect(pendingKinds(roll(table('chapel'), P0, 2, 'eventCard', 'riots'))).toEqual(['loseCard:p1']);
    expect(pendingKinds(roll(table('chapel'), P0, 5, 'eventCard', 'riots'))).toEqual(['loseCard:p0', 'loseCard:p1']);
    expect(pendingKinds(roll(table('chapel2'), P0, 5, 'eventCard', 'riots'))).toEqual(['loseCard:p1']);
    expect(pendingKinds(roll(table('chapel2'), P0, 1, 'eventCard', 'riots'))).toEqual(['loseCard:p0', 'loseCard:p1']);
  });

  it('Riots: Sebastian in hand is offered first; played, the event passes you by', () => {
    const table = setHand(riotsTable(1, 2), P0, [{ cardId: 'sebastian', set: 'eraOfTurmoil' }]);
    let s = roll(table, P0, 6, 'eventCard', 'riots');
    expect(s.rivals.pending[0]).toMatchObject({ kind: 'sebastian', playerId: P0, event: 'riots' });
    const used = act(s, { type: 'rivalsChoose', playerId: P0, use: true });
    expect(pendingKinds(used)).toEqual(['loseCard:p1']);
    expect(used.rivals.discardPile.at(-1)).toEqual({ cardId: 'sebastian', set: 'eraOfTurmoil' });
    expect(prin(used, P0).hand).toEqual([]);
    s = act(s, { type: 'rivalsChoose', playerId: P0, use: false });
    expect(pendingKinds(s)).toEqual(['loseCard:p0', 'loseCard:p1']);
    expect(prin(s, P0).hand).toHaveLength(1);
  });

  it('Riots: a Sebastian drawn at the end of your last turn waits for your next turn', () => {
    // P1 is the victim on P0's turn; their Sebastian came at the end of their turn.
    const table = setHand(riotsTable(1, 2), P1, [{ cardId: 'sebastian', set: 'eraOfTurmoil', fresh: true }]);
    const s = roll(table, P0, 6, 'eventCard', 'riots');
    expect(pendingKinds(s)).toEqual(['loseCard:p0', 'loseCard:p1']);
    // Cards drawn at the end of a turn are marked, and the mark goes when
    // their owner's next turn begins.
    let e = onTurn(setHand(game('introductory'), P0, []), P0, 'rivalsEndOfTurn');
    e = act(e, { type: 'rivalsReplenish', playerId: P0, stackId: 'basic-3' });
    expect(prin(e, P0).hand[0]!.fresh).toBe(true);
    e = act(act(act(e, { type: 'rivalsReplenish', playerId: P0, stackId: 'basic-3' }), { type: 'rivalsReplenish', playerId: P0, stackId: 'basic-3' }), { type: 'endTurn', playerId: P0 });
    expect(prin(e, P0).hand.every((c) => c.fresh)).toBe(true);
    e = onTurn(e, P1, 'rivalsEndOfTurn');
    e = act(e, { type: 'endTurn', playerId: P1 });
    expect(e.playerOrder[e.currentPlayerIndex]).toBe(P0);
    expect(prin(e, P0).hand.some((c) => c.fresh)).toBe(false);
  });

  it('Reiner: the roller gets 2 Celebration resources with the most skill (or a tie), 1 when the opponent has more', () => {
    const skilled = Object.values(RIVALS_CARDS).find((d) => d.kind === 'unitHero' && (d.skill ?? 0) >= 1)!.id;
    const celebrate = (p0Skill: boolean, p1Skill: boolean) => {
      let s = onTurn(afterSetup(game('eraOfGold')), P0, 'rollOrPlayKnight');
      s = setHand(s, P0, [{ cardId: 'reiner', set: 'eraOfGold' }]);
      if (p0Skill) s = place(s, P0, 0, 'above', skilled);
      if (p1Skill) s = place(s, P1, 0, 'above', skilled);
      if (p1Skill && !p0Skill) s = place(s, P1, 1, 'above', skilled);
      s = act(s, { type: 'rivalsPlayCard', playerId: P0, cardId: 'reiner' });
      s = act(s, { type: 'rollDice', playerId: P0, dice: [1, 1] });
      expect(s.rivals.eventDie).toBe('celebration');
      return s.rivals.pending.map((d) => (d.kind === 'resources' ? `${d.playerId}:${d.reason}:${d.count}` : d.kind));
    };
    expect(celebrate(true, false)).toEqual(['p0:reiner:2']);
    expect(celebrate(false, false)).toEqual(['p0:reiner:2', 'p1:celebration:1']);
    expect(celebrate(false, true)).toEqual(['p0:reiner:1', 'p1:celebration:1']);
  });

  it('Marketplace: a number on more of the opponent’s regions pays 1 resource of a type their matching regions produce', () => {
    let s = place(inMain(game('introductory')), P0, 0, 'above', 'marketplace');
    const p0Die = prin(s, P0).bottomRegions[0]!.die; // red hills
    // Two of the opponent's regions roll that number: their forest and mountains.
    s = patchP(s, P1, (p) => ({
      ...p,
      topRegions: p.topRegions.map((r) => (r.resource === 'wood' ? { ...r, die: p0Die } : r.die === p0Die ? { ...r, die: 6 } : r)),
      bottomRegions: p.bottomRegions.map((r) => (r.resource === 'ore' ? { ...r, die: p0Die } : r.die === p0Die ? { ...r, die: 6 } : r)),
    }));
    s = roll(s, P0, p0Die, 'brigand');
    const d = s.rivals.pending[0]!;
    expect(d).toMatchObject({ kind: 'resources', playerId: P0, reason: 'marketplace', count: 1 });
    expect(d.kind === 'resources' && [...(d.allowed ?? [])].sort()).toEqual(['ore', 'wood']);
    expect(() => act(s, { type: 'rivalsChoose', playerId: P0, resources: ['brick'] })).toThrow(/not on offer/);
    const after = act(s, { type: 'rivalsChoose', playerId: P0, resources: ['ore'] });
    expect(rivalsResourcesOf(prin(after, P0)).ore).toBe(rivalsResourcesOf(prin(s, P0)).ore + 1);
    // As many of their regions as ours: nothing.
    const even = patchP(s, P1, (p) => ({ ...p, bottomRegions: p.bottomRegions.map((r) => (r.resource === 'ore' ? { ...r, die: 6 } : r)) }));
    expect(roll(onTurn(even, P0, 'main'), P0, p0Die, 'brigand').rivals.pending).toEqual([]);
  });

  function fraternalFeudsTable(): G {
    let s = afterSetup(game('eraOfTurmoil'));
    s = place(s, P0, 0, 'above', 'candamir');
    return refreshRivalsAdvantages(s);
  }

  it('Fraternal Feuds on the holder’s turn: 2 of the victim’s cards go under matching stacks, the victim still replenishes', () => {
    let s = roll(fraternalFeudsTable(), P0, 6, 'eventCard', 'fraternalFeuds');
    expect(s.rivals.strengthHolder).toBe(P0);
    expect(s.rivals.pending[0]).toMatchObject({ kind: 'handPick', playerId: P0, victimId: P1, reason: 'fraternalFeuds' });
    const victimHand = prin(s, P1).hand;
    const stacks = [victimHand[0]!, victimHand[2]!].map((c) => s.rivals.drawStacks.find((st) => st.set === c.set)!.id);
    expect(() => act(s, { type: 'rivalsChoose', playerId: P0, handIndices: [0], stackIds: [stacks[0]!] })).toThrow(/Pick 2/);
    s = act(s, { type: 'rivalsChoose', playerId: P0, handIndices: [0, 2], stackIds: stacks });
    expect(prin(s, P1).hand).toEqual([victimHand[1]]);
    expect(s.rivals.skipReplenishFor ?? null).toBe(null);
    expect(rivalsMustReplenish(onTurn(s, P1, 'rivalsEndOfTurn'), P1)).toBe(true);
  });

  it('Fraternal Feuds on the victim’s own turn: they don’t replenish at its end (but do at the end of their next turn)', () => {
    let s = roll(fraternalFeudsTable(), P1, 6, 'eventCard', 'fraternalFeuds');
    expect(getActingPlayerId(s)).toBe(P0);
    const hand = prin(s, P1).hand;
    s = act(s, {
      type: 'rivalsChoose',
      playerId: P0,
      handIndices: [0, 1],
      stackIds: [0, 1].map((i) => s.rivals.drawStacks.find((st) => st.set === hand[i]!.set)!.id),
    });
    expect(s.rivals.skipReplenishFor).toBe(P1);
    expect(s.phase).toBe('main');
    s = act(s, { type: 'endTurn', playerId: P1 });
    expect(rivalsMustReplenish(s, P1)).toBe(false);
    s = act(s, { type: 'endTurn', playerId: P1 });
    expect(prin(s, P1).hand).toHaveLength(1);
    expect(s.rivals.skipReplenishFor ?? null).toBe(null);
    expect(rivalsMustReplenish(onTurn(s, P1, 'rivalsEndOfTurn'), P1)).toBe(true);
  });

  it('Feud: with more than 3 buildings the holder names 3 and the victim loses one of them; with 3 or fewer the victim picks', () => {
    let s = fraternalFeudsTable();
    s = place(s, P1, 0, 'above', 'marketplace');
    s = place(s, P1, 0, 'below', 'tollBridge');
    s = place(s, P1, 1, 'above', 'storehouse');
    s = place(s, P1, 1, 'below', 'parishHall');
    let f = roll(s, P0, 6, 'eventCard', 'feud');
    expect(f.rivals.pending[0]).toMatchObject({ kind: 'feudSelect', playerId: P0, victimId: P1 });
    const three = [
      { settlementIndex: 0, slot: 'above' as const },
      { settlementIndex: 1, slot: 'above' as const },
      { settlementIndex: 1, slot: 'below' as const },
    ];
    expect(() => act(f, { type: 'rivalsChoose', playerId: P0, sites: three.slice(0, 2) })).toThrow(/Name 3/);
    f = act(f, { type: 'rivalsChoose', playerId: P0, sites: three });
    expect(f.rivals.pending[0]).toMatchObject({ kind: 'loseCard', playerId: P1, reason: 'feud', options: three });
    expect(() => act(f, { type: 'rivalsChoose', playerId: P1, site: { settlementIndex: 0, slot: 'below' } })).toThrow(/offered/);
    f = act(f, { type: 'rivalsChoose', playerId: P1, site: { settlementIndex: 1, slot: 'above' } });
    expect(prin(f, P1).settlements[1]!.slots.above).toBeUndefined();
    expect(f.rivals.drawStacks.find((st) => st.set === 'basic')!.cards.at(-1)).toBe('storehouse');

    // Three buildings: the victim chooses straight away.
    s = patchP(s, P1, (p) => ({ ...p, settlements: p.settlements.map((n, i) => (i === 1 ? { ...n, slots: { above: n.slots.above } } : n)) }));
    f = roll(s, P0, 6, 'eventCard', 'feud');
    expect(f.rivals.pending[0]).toMatchObject({ kind: 'loseCard', playerId: P1, reason: 'feud' });
    expect(f.rivals.pending[0]!.kind === 'loseCard' && f.rivals.pending[0]!.options).toHaveLength(3);
  });
});

describe('Rivals for Catan: winning', () => {
  it('Introductory Game: 7 VP mid-turn doesn’t end it; the game ends at the end of the winner’s turn', () => {
    let s = inMain(game('introductory'));
    s = addSettlement(s, P0);
    s = makeCities(s, P0, [0, 1, 2]);
    s = patchP(s, P0, (p) => ({ ...p, roadRight: true }));
    s = setRes(s, P0, RIVALS_CENTER_COSTS.settlement);
    expect(calculateVictoryPoints(s, P0, true)).toBe(6);
    s = act(s, { type: 'rivalsBuildCenter', playerId: P0, kind: 'settlement', side: 'right' });
    // (Placing the 2 drawn regions, when they differ.)
    if (s.rivals.pending[0]?.kind === 'placeRegions') s = act(s, { type: 'rivalsChoose', playerId: P0, use: false });
    expect(calculateVictoryPoints(s, P0, true)).toBe(7);
    expect(s.phase).toBe('main');
    expect(s.winner).toBe(null);
    s = act(s, { type: 'endTurn', playerId: P0 });
    expect(s.phase).toBe('rivalsEndOfTurn');
    expect(s.winner).toBe(null);
    s = act(s, { type: 'endTurn', playerId: P0 });
    expect(s.phase).toBe('gameOver');
    expect(s.winner).toBe(P0);
  });

  it('Theme Games: the active player wins the moment they reach 12; 12 at the start of your turn wins at once', () => {
    let s = inMain(afterSetup(game('eraOfGold')));
    s = addSettlement(addSettlement(s, P0), P0);
    s = makeCities(s, P0, [0, 1, 2, 3]);
    for (const [i, card] of [[0, 'mint'], [1, 'saltSilo'], [2, 'moneylender']] as const) {
      s = place(s, P0, i, 'above2', card, 'eraOfGold');
    }
    s = patchP(s, P0, (p) => ({ ...p, roadRight: true }));
    s = setRes(s, P0, RIVALS_CENTER_COSTS.settlement);
    expect(calculateVictoryPoints(s, P0, true)).toBe(11);
    const won = act(s, { type: 'rivalsBuildCenter', playerId: P0, kind: 'settlement', side: 'right' });
    expect(won.phase).toBe('gameOver');
    expect(won.winner).toBe(P0);

    // The opponent at 12 when their turn starts.
    let t = onTurn(afterSetup(game('eraOfGold')), P0, 'rivalsEndOfTurn');
    t = addSettlement(addSettlement(t, P1), P1);
    t = makeCities(t, P1, [0, 1, 2, 3]);
    for (const [i, card] of [[0, 'mint'], [1, 'saltSilo'], [2, 'moneylender'], [3, 'tradingBase']] as const) {
      t = place(t, P1, i, 'above2', card, 'eraOfGold');
    }
    expect(calculateVictoryPoints(t, P1, true)).toBe(12);
    t = act(t, { type: 'endTurn', playerId: P0 });
    expect(t.phase).toBe('gameOver');
    expect(t.winner).toBe(P1);
  });
});

describe('Rivals for Catan: end of turn', () => {
  it('cards drawn at the end of the turn wait for the next turn; the hand must be filled to its limit', () => {
    let s = inMain(afterSetup(game('eraOfGold')));
    const playable = prin(s, P0).hand.find((c) => RIVALS_CARDS[c.cardId]!.kind !== 'action')!;
    s = setHand(s, P0, [playable]);
    s = act(s, { type: 'endTurn', playerId: P0 });
    expect(s.phase).toBe('rivalsEndOfTurn');
    expect(() => act(s, { type: 'endTurn', playerId: P0 })).toThrow(/Draw cards/);
    s = act(s, { type: 'rivalsReplenish', playerId: P0, stackId: 'basic-3' });
    s = act(s, { type: 'rivalsReplenish', playerId: P0, stackId: 'eraOfGold-1' });
    expect(prin(s, P0).hand).toHaveLength(handLimit(prin(s, P0)));
    s = setRes(s, P0, { wood: 3, brick: 3, sheep: 3, wheat: 3, ore: 3 });
    for (const c of prin(s, P0).hand) {
      expect(() => act(s, { type: 'rivalsPlayCard', playerId: P0, cardId: c.cardId })).toThrow(/Cannot play cards in phase/);
    }
    expect(() => act(s, { type: 'rivalsReplenish', playerId: P0, stackId: 'basic-3' })).toThrow(/cannot draw/);
    s = act(s, { type: 'endTurn', playerId: P0 });
    expect(s.phase).toBe('rollOrPlayKnight');
  });

  it('over the limit: put cards under draw stacks with the same back until the hand fits', () => {
    let s = onTurn(afterSetup(game('eraOfGold')), P0, 'rivalsEndOfTurn');
    const gold: RivalsCardRef = { cardId: 'mint', set: 'eraOfGold' };
    s = setHand(s, P0, ['abbey', 'storehouse', gold, 'austin', 'marketplace']);
    expect(() => act(s, { type: 'endTurn', playerId: P0 })).toThrow(/hand limit/);
    // A Theme card can't go under a Basic Set stack.
    expect(() => act(s, { type: 'rivalsReplenish', playerId: P0, stackId: 'basic-1', discardHandIndex: 2 })).toThrow(/same back/);
    s = act(s, { type: 'rivalsReplenish', playerId: P0, stackId: 'eraOfGold-2', discardHandIndex: 2 });
    expect(s.rivals.drawStacks.find((st) => st.id === 'eraOfGold-2')!.cards.at(-1)).toBe('mint');
    s = act(s, { type: 'rivalsReplenish', playerId: P0, stackId: 'basic-1', discardHandIndex: 0 });
    expect(s.rivals.drawStacks.find((st) => st.id === 'basic-1')!.cards.at(-1)).toBe('abbey');
    expect(() => act(s, { type: 'rivalsReplenish', playerId: P0, stackId: 'basic-1', discardHandIndex: 0 })).toThrow(/not over/);
    s = act(s, { type: 'endTurn', playerId: P0 });
    expect(s.currentPlayerIndex).toBe(1);
  });

  it('the exchange: only with a full hand, once a turn; choosing a card costs 2 resources, 1 with a Parish Hall, 0 with a Town Hall', () => {
    const base = setRes(onTurn(afterSetup(game('eraOfProgress')), P0, 'rivalsEndOfTurn'), P0, { wood: 3, brick: 3, sheep: 3 });
    // Below the hand limit there's no exchange.
    const short = setHand(base, P0, ['abbey', 'storehouse']);
    expect(() => act(short, { type: 'rivalsExchange', playerId: P0, putHandIndex: 0, putStackId: 'basic-1', takeStackId: 'basic-2' })).toThrow(/at its limit/);
    // Blind: the top card of a stack.
    let s = setHand(base, P0, ['abbey', 'storehouse', 'austin']);
    const top = s.rivals.drawStacks.find((st) => st.id === 'basic-2')!.cards[0]!;
    s = act(s, { type: 'rivalsExchange', playerId: P0, putHandIndex: 0, putStackId: 'basic-1', takeStackId: 'basic-2' });
    expect(prin(s, P0).hand.map((c) => c.cardId)).toEqual(['storehouse', 'austin', top]);
    expect(s.rivals.drawStacks.find((st) => st.id === 'basic-1')!.cards.at(-1)).toBe('abbey');
    expect(() => act(s, { type: 'rivalsExchange', playerId: P0, putHandIndex: 0, putStackId: 'basic-1', takeStackId: 'basic-2' })).toThrow(/already exchanged/);

    // Choosing a card.
    const pick = (t: G, pay: RivalsResource[]) =>
      act(setHand(t, P0, ['abbey', 'storehouse', 'austin']), {
        type: 'rivalsExchange',
        playerId: P0,
        putHandIndex: 0,
        putStackId: 'basic-1',
        takeStackId: 'eraOfProgress-1',
        pickIndex: 3,
        payResources: pay,
      });
    const wanted = base.rivals.drawStacks.find((st) => st.id === 'eraOfProgress-1')!.cards[3]!;
    expect(exchangePickCost(prin(base, P0))).toBe(2);
    expect(() => pick(base, ['wood'])).toThrow(/Pay 2/);
    const paid = pick(base, ['wood', 'sheep']);
    expect(prin(paid, P0).hand.at(-1)).toEqual({ cardId: wanted, set: 'eraOfProgress', fresh: true });
    expect(rivalsResourcesOf(prin(paid, P0))).toMatchObject({ wood: 2, sheep: 2, brick: 3 });
    expect(paid.rivals.drawStacks.find((st) => st.id === 'eraOfProgress-1')!.cards).not.toContain(undefined);

    const parish = place(base, P0, 0, 'above', 'parishHall');
    expect(exchangePickCost(prin(parish, P0))).toBe(1);
    expect(() => pick(parish, ['wood', 'sheep'])).toThrow(/Pay 1/);
    expect(rivalsResourcesOf(prin(pick(parish, ['brick']), P0)).brick).toBe(2);

    const townHall = place(makeCities(base, P0, [0]), P0, 0, 'above', 'townHall', 'eraOfProgress', { underneath: 'parishHall' });
    expect(exchangePickCost(prin(townHall, P0))).toBe(0);
    expect(rivalsResourcesOf(prin(pick(townHall, []), P0))).toEqual(rivalsResourcesOf(prin(townHall, P0)));
  });
});

describe('Rivals for Catan: action cards and attacks', () => {
  it('Pirate Ship: the opponent chooses which of their trade ships goes to the discard pile (no choice with one)', () => {
    const table = (ships: string[]) => {
      let s = inMain(afterSetup(game('eraOfGold')));
      s = setHand(s, P0, [{ cardId: 'pirateShip', set: 'eraOfGold' }]);
      s = setRes(s, P0, costOf('pirateShip'));
      ships.forEach((id, i) => {
        s = place(s, P1, i, 'above', id);
      });
      return act(s, { type: 'rivalsPlayCard', playerId: P0, cardId: 'pirateShip', settlementIndex: 0, slot: 'above' });
    };
    let s = table(['brickShip', 'goldShip']);
    expect(s.rivals.pending[0]).toMatchObject({ kind: 'loseCard', playerId: P1, reason: 'pirateShip', toDiscard: true });
    expect(getActingPlayerId(s)).toBe(P1);
    s = act(s, { type: 'rivalsChoose', playerId: P1, site: { settlementIndex: 1, slot: 'above' } });
    expect(s.rivals.discardPile.at(-1)).toEqual({ cardId: 'goldShip', set: 'basic' });
    expect(prin(s, P1).settlements[0]!.slots.above?.cardId).toBe('brickShip');
    s = table(['woolShip']);
    expect(s.rivals.pending).toEqual([]);
    expect(s.rivals.discardPile.at(-1)).toEqual({ cardId: 'woolShip', set: 'basic' });
    expect(prin(s, P1).settlements[0]!.slots.above).toBeUndefined();
  });

  // Era of Turmoil: P0 has a Hedge Tavern; P1 has a hero (and maybe the
  // Lookout Tower / Heinrich); the defence die is pinned by the RNG.
  function attackTable(defence: Array<'tower' | 'heinrich'>, die: number): G {
    let s = inMain(afterSetup(game('eraOfTurmoil')));
    s = makeCities(s, P0, [0]);
    s = place(s, P0, 0, 'above2', 'hedgeTavern', 'eraOfTurmoil', { fromFaceUp: true });
    s = setHand(s, P0, ['archer', 'traitor', 'arsonist'].map((cardId) => ({ cardId, set: 'eraOfTurmoil' as const })));
    s = place(s, P1, 0, 'above', 'harald');
    s = place(s, P1, 1, 'above', 'marketplace');
    if (defence.includes('tower')) s = place(s, P1, 0, 'below', 'lookoutTower', 'eraOfTurmoil');
    if (defence.includes('heinrich')) s = place(s, P1, 1, 'below', 'heinrich', 'eraOfTurmoil');
    return { ...s, rngState: rngForDefenceDie(die) };
  }
  const archer: Action = { type: 'rivalsPlayCard', playerId: P0, cardId: 'archer' };
  const harald = (s: G) => prin(s, P1).settlements[0]!.slots.above?.cardId;

  it('Archer / Traitor / Arsonist: the Lookout Tower stops them on 1-2, Heinrich on 3-5, both on 1-5', () => {
    expect(harald(act(attackTable(['tower'], 2), archer))).toBe('harald');
    expect(harald(act(attackTable(['tower'], 3), archer))).toBeUndefined();
    expect(act(attackTable(['heinrich'], 4), archer).rivals.pending).toEqual([]);
    const hit = act(attackTable(['heinrich'], 6), archer);
    // Two units with strength: the victim chooses (the tower is a building).
    expect(hit.rivals.pending[0]).toMatchObject({ kind: 'loseCard', playerId: P1, reason: 'archer' });
    expect(hit.rivals.pending[0]!.kind === 'loseCard' && hit.rivals.pending[0]!.options).toHaveLength(2);
    expect(harald(act(attackTable(['tower', 'heinrich'], 5), archer))).toBe('harald');
    expect(act(attackTable(['tower', 'heinrich'], 6), archer).rivals.pending).toHaveLength(1);
    // The card is used up either way.
    expect(act(attackTable(['tower'], 1), archer).rivals.discardPile.at(-1)?.cardId).toBe('archer');
    const traitor: Action = { type: 'rivalsPlayCard', playerId: P0, cardId: 'traitor' };
    expect(act(attackTable(['tower'], 1), traitor).rivals.pending).toEqual([]);
    expect(act(attackTable(['heinrich'], 3), traitor).rivals.pending).toEqual([]);
    const arsonist: Action = { type: 'rivalsPlayCard', playerId: P0, cardId: 'arsonist', targetSlot: { settlementIndex: 1, slot: 'above' } };
    expect(prin(act(attackTable(['tower'], 2), arsonist), P1).settlements[1]!.slots.above?.cardId).toBe('marketplace');
    expect(prin(act(attackTable(['tower'], 4), arsonist), P1).settlements[1]!.slots.above).toBeUndefined();
  });

  it('Traitor: the attacker sees the hand and takes 0 or 1 card', () => {
    let s = act(attackTable([], 1), { type: 'rivalsPlayCard', playerId: P0, cardId: 'traitor' });
    expect(s.rivals.pending[0]).toMatchObject({ kind: 'handPick', playerId: P0, victimId: P1, reason: 'traitor' });
    const victimHand = prin(s, P1).hand;
    expect(() => act(s, { type: 'rivalsChoose', playerId: P0, handIndices: [0, 1] })).toThrow(/at most 1/);
    const none = act(s, { type: 'rivalsChoose', playerId: P0, handIndices: [] });
    expect(prin(none, P1).hand).toEqual(victimHand);
    expect(none.rivals.discardPile.at(-1)?.cardId).toBe('traitor');
    s = act(s, { type: 'rivalsChoose', playerId: P0, handIndices: [1] });
    expect(prin(s, P1).hand).toEqual([victimHand[0], victimHand[2]]);
    expect(prin(s, P0).hand.at(-1)).toEqual(victimHand[1]);
    expect(s.phase).toBe('main');
  });

  it('Brigands: needs the Strength Advantage; no more than fits in one of your regions', () => {
    let s = inMain(afterSetup(game('eraOfGold')));
    s = setHand(s, P0, [{ cardId: 'brigands', set: 'eraOfGold' }]);
    s = setRes(s, P0, { wheat: 2 });
    s = setRes(s, P1, { wheat: 3, ore: 3 });
    const demand = (t: G, r: RivalsResource, count: number) =>
      act(t, { type: 'rivalsPlayCard', playerId: P0, cardId: 'brigands', resources: [r], count });
    expect(() => demand(s, 'ore', 1)).toThrow(/Strength Advantage/);
    s = refreshRivalsAdvantages(place(s, P0, 0, 'above', 'candamir'));
    expect(s.rivals.strengthHolder).toBe(P0);
    // One fields region holding 2: room for 1 grain.
    expect(() => demand(s, 'wheat', 2)).toThrow(/1 of your regions/);
    expect(rivalsResourcesOf(prin(demand(s, 'wheat', 1), P0)).wheat).toBe(3);
    const ore = demand(s, 'ore', 3);
    expect(rivalsResourcesOf(prin(ore, P0)).ore).toBe(3);
    expect(rivalsResourcesOf(prin(ore, P1)).ore).toBe(0);
    expect(() => demand(s, 'ore', 4)).toThrow(/1, 2 or 3/);
  });

  it('cards put under a stack must share its back (a Theme card never under a Basic Set stack)', () => {
    // A unit lost to an attack goes under a stack with its own back.
    let s = attackTable(['heinrich'], 6);
    s = patchP(s, P1, (p) => ({ ...p, settlements: p.settlements.map((n, i) => (i === 0 ? { ...n, slots: {} } : n)) }));
    s = act(s, archer);
    expect(prin(s, P1).settlements[1]!.slots.below).toBeUndefined();
    expect(s.rivals.drawStacks.find((st) => st.set === 'eraOfTurmoil')!.cards.at(-1)).toBe('heinrich');
    // Fraternal Feuds: the picker chooses the stacks, with matching backs.
    let f = roll(refreshRivalsAdvantages(place(afterSetup(game('eraOfTurmoil')), P0, 0, 'above', 'candamir')), P0, 6, 'eventCard', 'fraternalFeuds');
    f = setHand(f, P1, [{ cardId: 'heinrich', set: 'eraOfTurmoil' }, 'abbey', 'austin']);
    expect(() => act(f, { type: 'rivalsChoose', playerId: P0, handIndices: [0, 1], stackIds: ['basic-1', 'basic-1'] })).toThrow(/same back/);
    f = act(f, { type: 'rivalsChoose', playerId: P0, handIndices: [0, 1], stackIds: ['eraOfTurmoil-2', 'basic-3'] });
    expect(f.rivals.drawStacks.find((st) => st.id === 'eraOfTurmoil-2')!.cards.at(-1)).toBe('heinrich');
    expect(f.rivals.drawStacks.find((st) => st.id === 'basic-3')!.cards.at(-1)).toBe('abbey');
    // In the Introductory Game every card has the Basic Set back.
    const intro = setHand(onTurn(game('introductory'), P0, 'rivalsEndOfTurn'), P0, ['abbey', 'storehouse', 'austin', 'marketplace']);
    expect(act(intro, { type: 'rivalsReplenish', playerId: P0, stackId: 'basic-4', discardHandIndex: 0 }).rivals.drawStacks[3]!.cards.at(-1)).toBe('abbey');
  });

  it('removing one of your own expansions: refused in the Introductory Game; allowed in a Theme Game (face-up cards go back face up)', () => {
    const intro = place(inMain(game('introductory')), P0, 0, 'above', 'marketplace');
    expect(() => act(intro, { type: 'rivalsRemoveCard', playerId: P0, settlementIndex: 0, slot: 'above' })).toThrow(/Theme Game/);

    let s = place(inMain(afterSetup(game('eraOfGold'))), P0, 0, 'above', 'marketplace');
    s = act(s, { type: 'rivalsRemoveCard', playerId: P0, settlementIndex: 0, slot: 'above' });
    expect(prin(s, P0).settlements[0]!.slots.above).toBeUndefined();
    expect(s.rivals.discardPile.at(-1)).toEqual({ cardId: 'marketplace', set: 'basic' });
    expect(() => act(s, { type: 'rivalsRemoveCard', playerId: P0, settlementIndex: 0, slot: 'above' })).toThrow(/No card/);

    // Built from the face-up stack: it returns there, not to the discard pile.
    s = makeCities(inMain(afterSetup(game('eraOfGold'))), P0, [0]);
    s = setRes(s, P0, costOf('merchantGuild'));
    s = act(s, { type: 'rivalsPlayCard', playerId: P0, cardId: 'merchantGuild', fromFaceUp: true, settlementIndex: 0, slot: 'above2' });
    expect(s.rivals.faceUpStack).toEqual(['merchantGuild']);
    const pile = s.rivals.discardPile.length;
    s = act(s, { type: 'rivalsRemoveCard', playerId: P0, settlementIndex: 0, slot: 'above2' });
    expect(s.rivals.faceUpStack).toEqual(['merchantGuild', 'merchantGuild']);
    expect(s.rivals.discardPile).toHaveLength(pile);
  });
});

describe('Rivals for Catan: placing what you draw', () => {
  it('a new settlement’s 2 regions come face up: its builder may swap which is above and which below', () => {
    let s = inMain(game('introductory'));
    s = setRes(s, P0, { brick: 3, wood: 2, wheat: 1, sheep: 1 });
    // The region stack's top card (the last element) goes above, the next below.
    s = { ...s, rivals: { ...s.rivals, regionDeck: [...s.rivals.regionDeck.slice(0, -2), { resource: 'ore', die: 4 }, { resource: 'gold', die: 2 }] } };
    s = act(s, { type: 'rivalsBuildCenter', playerId: P0, kind: 'road', side: 'right' });
    s = act(s, { type: 'rivalsBuildCenter', playerId: P0, kind: 'settlement', side: 'right' });
    expect(s.phase).toBe('rivalsDecision');
    expect(s.rivals.pending[0]).toEqual({ kind: 'placeRegions', playerId: P0, regionIndex: 3 });
    expect([prin(s, P0).topRegions[3]!.resource, prin(s, P0).bottomRegions[3]!.resource]).toEqual(['gold', 'ore']);
    const kept = act(s, { type: 'rivalsChoose', playerId: P0, use: false });
    expect([prin(kept, P0).topRegions[3]!.resource, prin(kept, P0).bottomRegions[3]!.resource]).toEqual(['gold', 'ore']);
    const swapped = act(s, { type: 'rivalsChoose', playerId: P0, use: true });
    expect(swapped.phase).toBe('main');
    expect([prin(swapped, P0).topRegions[3]!.resource, prin(swapped, P0).bottomRegions[3]!.die]).toEqual(['ore', 2]);
    expect(prin(swapped, P0).topRegions[3]!.stored + prin(swapped, P0).bottomRegions[3]!.stored).toBe(0);
  });

  it('Voyage of Plunder: refused when none of the opponent’s resources would fit in your regions', () => {
    let s = inMain(afterSetup(game('eraOfTurmoil')));
    s = setHand(s, P0, [{ cardId: 'voyageOfPlunder', set: 'eraOfTurmoil' }]);
    s = refreshRivalsAdvantages(place(s, P0, 0, 'above', 'candamir'));
    expect(s.rivals.strengthHolder).toBe(P0);
    const play = (t: G) => act(t, { type: 'rivalsPlayCard', playerId: P0, cardId: 'voyageOfPlunder', resources: ['gold'] });
    // The opponent holds only gold, and our one gold field is full.
    s = setRes(setRes(s, P1, { gold: 2 }), P0, { gold: 3 });
    expect(() => play(s)).toThrow(/would fit/);
    const ok = play(setRes(s, P0, { gold: 1 }));
    expect(rivalsResourcesOf(prin(ok, P0)).gold).toBe(2);
    expect(rivalsResourcesOf(prin(ok, P1)).gold).toBe(1);
  });
});
