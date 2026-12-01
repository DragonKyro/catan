import { describe, expect, it } from 'vitest';
import type { PlayerId, RivalsSetAction } from '../../../../types';
import { rngInt, rollDie } from '../../../../rng';
import { calculateVictoryPoints } from '../../../../scoring/points';
import { createGame } from '../../../../createGame';
import { RIVALS_EXPANSION_ID, RIVALS_THEME_DRAW_CARDS, RIVALS_EVENT_CARDS, RIVALS_EVENT_DIE_FACES } from '../../catalogue';
import { commercePoints, handLimit, rivalsResourcesOf, skillPoints, strengthPoints, type RivalsGame } from '../../state';
import { P0, P1, act, afterSetup, game, inMain, makeCities, patchP, place, prin, rngFor, roll, setHand, setRes, withReadySets, type G } from '../../testSupport';
import { SEA_SET, cellDistance, explorersOf, withExplorers, type ExplorersCell, type ExplorersPlayer } from './sea';
import { cannonPoints, missionIssue, pirateWinChance, sailPoints } from './logic';

// The Era of Explorers' engine: set-up, the explorer ships' range, discovery
// and missions, the sea cards, pirates, the cards and the events
// (Age of Enlightenment pp. 7-16).

const X = 'eraOfExplorers' as const;
const sea = (s: G, pid: PlayerId): ExplorersPlayer => explorersOf(prin(s, pid))!;
const setX = (s: G, pid: PlayerId, fn: (x: ExplorersPlayer) => ExplorersPlayer): G => patchP(s, pid, (p) => withExplorers(p, fn(explorersOf(p)!)));
const cellsAs = (s: G, pid: PlayerId, cells: Array<Partial<ExplorersCell> & { cardId: string }>): G =>
  setX(s, pid, (x) => ({ ...x, sea: x.sea.map((c, i) => (cells[i] ? { faceUp: false, level: 0, ...cells[i] } : c)) }));
const setCell = (s: G, pid: PlayerId, cell: number, patch: Partial<ExplorersCell>): G =>
  setX(s, pid, (x) => ({ ...x, sea: x.sea.map((c, i) => (i === cell ? { ...c, ...patch } : c)) }));
const ships = (s: G, pid: PlayerId, n: number): G =>
  setX(s, pid, (x) => ({ ...x, ships: x.ships.map((_, i) => ({ built: i < n, at: null })) }));
const sa = (pid: PlayerId, action: string, params: Record<string, unknown> = {}): RivalsSetAction => ({
  type: 'rivalsSetAction',
  playerId: pid,
  set: X,
  action,
  params,
});
// `n` sail points from Sailmakers' Shops / an Astronomer (n ≤ 4).
function withSail(s: G, pid: PlayerId, n: number): G {
  const sites = [[0, 'above'], [0, 'below'], [1, 'above'], [1, 'below']] as const;
  for (let i = 0; i < n; i++) s = place(s, pid, sites[i]![0], sites[i]![1], 'sailmakersShop', X);
  return s;
}
const rngDice = (...dice: number[]) =>
  rngFor((st) => {
    let r = st;
    for (const d of dice) {
      const [v, n] = rollDie(r);
      if (v !== d) return false;
      r = n;
    }
    return true;
  });
const start = (seed = 1): G => inMain(afterSetup(game('eraOfExplorers', seed)));
const pendingHandler = (s: G) => {
  const h = s.rivals.pending[0];
  return h?.kind === 'set' ? h.handler : h?.kind;
};

describe('Era of Explorers: set-up', () => {
  it('each player gets the Explorer Harbor, 9 face-down sea cards in 3 columns and 1 of 3 ships built', () => {
    const s = game('eraOfExplorers', 3);
    for (const pid of [P0, P1]) {
      const x = sea(s, pid);
      expect(x.cols).toBe(3);
      expect(x.sea).toHaveLength(9);
      expect(x.sea.every((c) => !c.faceUp && c.level === 0)).toBe(true);
      expect([...x.sea.map((c) => c.cardId)].sort()).toEqual(SEA_SET.map((c) => c.cardId).sort());
      expect(x.ships.map((sh) => sh.built)).toEqual([true, false, false]);
    }
    // 2 draw stacks of 12, the 2 Shipyards face up, the set's 4 event cards.
    expect(s.rivals.drawStacks.filter((st) => st.set === X).map((st) => st.cards.length)).toEqual([12, 12]);
    expect(s.rivals.faceUpStack).toEqual(['shipyard', 'shipyard']);
    expect(RIVALS_EVENT_CARDS[X].reduce((n, e) => n + e.count, 0)).toBe(4);
    expect(RIVALS_THEME_DRAW_CARDS[X].reduce((n, e) => n + e.count, 0)).toBe(26);
    expect(s.settings.victoryPointsToWin).toBe(12);
  });

  it('the Duel: 6 sea cards without a half moon in 2 columns', () => {
    const undo = withReadySets([X]);
    try {
      let s = createGame({
        playerNames: ['Red', 'Blue'],
        seed: 4,
        settings: { expansions: [RIVALS_EXPANSION_ID], rivalsScenarioId: 'duelOfThePrinces' },
        randomizeTurnOrder: false,
      }) as RivalsGame;
      // Choose the Explorers and another set.
      s = act(s, { type: 'rivalsChoose', playerId: P0, set: X });
      s = act(s, { type: 'rivalsChoose', playerId: P1, set: 'eraOfGold' });
      expect(s.rivals.themeSets).toContain(X);
      for (const pid of [P0, P1]) {
        const x = sea(s, pid);
        expect(x.cols).toBe(2);
        expect([...x.sea.map((c) => c.cardId)].sort()).toEqual(SEA_SET.filter((c) => !c.halfMoon).map((c) => c.cardId).sort());
      }
      // The plain Most Successful Explorer and Friendship Between Peoples are in the event stack.
      expect(s.rivals.eventPool).toContain('mostSuccessfulExplorer');
      expect(s.rivals.eventPool).toContain('friendshipBetweenPeoples');
      const st = s.rivals.drawStacks.find((d) => d.set === X)!;
      expect(st.cards).toContain('shipyard');
      // 14 plain cards: one of each two-copy card, two Armories, two Sailmakers' Shops.
      expect(st.cards).toHaveLength(14);
    } finally {
      undo();
    }
  });

  it('nothing is built on the harbor side: roads and settlements go on the right', () => {
    let s = setRes(start(), P0, { brick: 3, wood: 2 });
    expect(() => act(s, { type: 'rivalsBuildCenter', playerId: P0, kind: 'road', side: 'left' })).toThrow(/harbor/i);
    s = act(s, { type: 'rivalsBuildCenter', playerId: P0, kind: 'road', side: 'right' });
    expect(prin(s, P0).roadRight).toBe(true);
    // The default second road would go left: refused.
    s = setRes(s, P0, { brick: 2, wood: 1 });
    expect(() => act(s, { type: 'rivalsBuildCenter', playerId: P0, kind: 'road' })).toThrow(/harbor/i);
  });
});

describe('Era of Explorers: range', () => {
  it('distance from the harbor follows the p. 9 diagram (columns from the harbor out, middle row in front)', () => {
    const x = sea(start(), P0);
    // Rows top / middle / bottom; column 0 beside the harbor.
    expect([0, 1, 2].map((c) => cellDistance(x, c))).toEqual([2, 3, 4]);
    expect([3, 4, 5].map((c) => cellDistance(x, c))).toEqual([1, 2, 3]);
    expect([6, 7, 8].map((c) => cellDistance(x, c))).toEqual([2, 3, 4]);
  });

  it('without sail points the ships go nowhere; 1 sail point reaches the card in front, 2 the three marked 2', () => {
    let s = start();
    expect(sailPoints(prin(s, P0))).toBe(0);
    expect(() => act(s, sa(P0, 'discover', { cell: 3 }))).toThrow(/range/);
    s = withSail(s, P0, 1);
    expect(() => act(s, sa(P0, 'discover', { cell: 0 }))).toThrow(/range/);
    expect(() => act(s, sa(P0, 'discover', { cell: 3 }))).not.toThrow();
    s = withSail(s, P0, 2);
    for (const c of [0, 4, 6]) expect(() => act(s, sa(P0, 'discover', { cell: c })), `cell ${c}`).not.toThrow();
    expect(() => act(s, sa(P0, 'discover', { cell: 1 }))).toThrow(/range/);
  });
});

describe('Era of Explorers: ships and discovery', () => {
  it('builds ships for 1 lumber + 1 wool, up to 3', () => {
    let s = setRes(start(), P0, { wood: 3, sheep: 3 });
    s = act(s, sa(P0, 'buildShip'));
    s = act(s, sa(P0, 'buildShip'));
    expect(sea(s, P0).ships.every((sh) => sh.built)).toBe(true);
    expect(rivalsResourcesOf(prin(s, P0))).toMatchObject({ wood: 1, sheep: 1 });
    expect(() => act(s, sa(P0, 'buildShip'))).toThrow(/All 3/);
  });

  it('one discovery a turn: the card turns face up, the ship stays on it, no mission to it this turn, home at the end of the turn', () => {
    let s = cellsAs(withSail(ships(start(), P0, 2), P0, 2), P0, [{ cardId: 'shipwreck' }, {}, {}, { cardId: 'islandOfTheMerchants' }] as never);
    s = setRes(s, P0, { sheep: 3 });
    s = act(s, sa(P0, 'discover', { cell: 3 }));
    expect(sea(s, P0).sea[3]).toMatchObject({ cardId: 'islandOfTheMerchants', faceUp: true, level: 0 });
    expect(sea(s, P0).ships[0]!.at).toBe(3);
    // The Merchants' advantage: decline.
    expect(pendingHandler(s)).toBe('eraOfExplorers.merchants');
    s = act(s, { type: 'rivalsChoose', playerId: P0 });
    expect(() => act(s, sa(P0, 'discover', { cell: 0 }))).toThrow(/1 discovery/);
    expect(missionIssue(s, P0, 3)).toMatch(/Discovered this turn/);
    // End the turn: the ship comes home; next turn the mission works.
    s = act(s, { type: 'endTurn', playerId: P0 });
    s = act(s, { type: 'endTurn', playerId: P0 });
    expect(sea(s, P0).ships[0]!.at).toBeNull();
    s = inMain(s, P0);
    s = act(s, sa(P0, 'mission', { cell: 3 }));
    expect(sea(s, P0).sea[3]!.level).toBe(1);
    expect(rivalsResourcesOf(prin(s, P0)).sheep).toBe(1);
  });

  it('a Shipwreck gives 1 resource of choice and allows no mission', () => {
    let s = cellsAs(withSail(start(), P0, 1), P0, [{}, {}, {}, { cardId: 'shipwreck' }] as never);
    s = act(s, sa(P0, 'discover', { cell: 3 }));
    expect(s.rivals.pending[0]).toMatchObject({ kind: 'resources', cardId: 'shipwreck', count: 1 });
    s = act(s, { type: 'rivalsChoose', playerId: P0, resources: ['ore'] });
    expect(rivalsResourcesOf(prin(s, P0)).ore).toBe(2);
    expect(missionIssue(inMain(s), P0, 3)).toMatch(/Shipwreck/);
  });
});

describe('Era of Explorers: islands', () => {
  it('Bards / Merchants / Scholars missions: pay 2, turn the card, its symbols count, level 3 = 1 VP', () => {
    let s = withSail(start(), P0, 2);
    s = cellsAs(s, P0, [{ cardId: 'islandOfTheBards', faceUp: true }, {}, {}, { cardId: 'islandOfTheMerchants', faceUp: true }, { cardId: 'islandOfTheScholars', faceUp: true }] as never);
    s = setRes(s, P0, { wheat: 2, sheep: 2, wood: 2 });
    s = ships(s, P0, 3);
    const vp0 = calculateVictoryPoints(s, P0, true);
    const skill0 = skillPoints(prin(s, P0));
    const str0 = strengthPoints(prin(s, P0));
    s = act(s, sa(P0, 'mission', { cell: 0 }));
    s = act(s, sa(P0, 'mission', { cell: 3 }));
    s = act(s, sa(P0, 'mission', { cell: 4 }));
    expect(skillPoints(prin(s, P0))).toBe(skill0 + 2);
    expect(strengthPoints(prin(s, P0))).toBe(str0 + 1);
    expect(rivalsResourcesOf(prin(s, P0))).toMatchObject({ wheat: 0, sheep: 0, wood: 0 });
    // Level 3 Merchants: 2 commerce (+ the 2 Sailmakers' Shops'), 1 VP;
    // Scholars at level 2: +1 progress → hand limit 4.
    s = setCell(setCell(s, P0, 3, { level: 3 }), P0, 4, { level: 2 });
    expect(commercePoints(prin(s, P0))).toBe(2 + 2);
    expect(handLimit(prin(s, P0))).toBe(4);
    expect(calculateVictoryPoints(s, P0, true)).toBe(vp0 + 1 + (s.rivals.tradeHolder === P0 ? 1 : 0));
  });

  it('only one player brings a card of a name to level 3', () => {
    let s = withSail(ships(start(), P0, 1), P0, 1);
    s = cellsAs(s, P0, [{}, {}, {}, { cardId: 'islandOfTheMerchants', faceUp: true, level: 2 }] as never);
    s = cellsAs(s, P1, [{ cardId: 'islandOfTheMerchants', faceUp: true, level: 3 }] as never);
    s = setRes(s, P0, { sheep: 2 });
    expect(missionIssue(s, P0, 3)).toMatch(/already brought/);
    s = setCell(s, P1, 0, { level: 2 });
    expect(missionIssue(s, P0, 3)).toBeNull();
  });

  it('the Landing Stage replaces 1 of the resources with 1 gold, once a turn', () => {
    let s = withSail(ships(start(), P0, 2), P0, 2);
    s = cellsAs(s, P0, [{ cardId: 'islandOfTheBards', faceUp: true }, {}, {}, { cardId: 'islandOfTheScholars', faceUp: true }] as never);
    s = setRes(s, P0, { wheat: 1, wood: 1, gold: 2, brick: 1 });
    s = setHand(s, P0, [{ cardId: 'landingStage', set: X }]);
    expect(() => act(s, { type: 'rivalsPlayCard', playerId: P0, cardId: 'landingStage', location: { at: 'region', row: 'top', index: 1 } })).toThrow();
    s = act(s, { type: 'rivalsPlayCard', playerId: P0, cardId: 'landingStage', location: { at: 'region', row: 'top', index: 0 } });
    s = setRes(s, P0, { wheat: 1, wood: 1, gold: 2 });
    expect(missionIssue(s, P0, 0)).toMatch(/costs 2/);
    s = act(s, sa(P0, 'mission', { cell: 0, landingStage: true }));
    expect(sea(s, P0).sea[0]!.level).toBe(1);
    expect(rivalsResourcesOf(prin(s, P0))).toMatchObject({ wheat: 0, gold: 1 });
    expect(() => act(s, sa(P0, 'mission', { cell: 3, landingStage: true }))).toThrow(/Landing Stage/);
  });

  it('Island of the Bards: look at the opponent’s hand and take 1 action card or unit', () => {
    let s = withSail(start(), P0, 1);
    s = cellsAs(s, P0, [{}, {}, {}, { cardId: 'islandOfTheBards' }] as never);
    s = setHand(s, P1, ['marketplace', 'brigitta', 'austin']);
    s = act(s, sa(P0, 'discover', { cell: 3 }));
    expect(pendingHandler(s)).toBe('eraOfExplorers.bards');
    expect(() => act(s, { type: 'rivalsChoose', playerId: P0, handIndices: [0] })).toThrow(/action card or unit/);
    s = act(s, { type: 'rivalsChoose', playerId: P0, handIndices: [2] });
    expect(prin(s, P0).hand.map((c) => c.cardId)).toContain('austin');
    expect(prin(s, P1).hand.map((c) => c.cardId)).toEqual(['marketplace', 'brigitta']);
  });

  it('Island of the Merchants: 1 resource for 2 others', () => {
    let s = withSail(start(), P0, 1);
    s = cellsAs(s, P0, [{}, {}, {}, { cardId: 'islandOfTheMerchants' }] as never);
    s = setRes(s, P0, { gold: 1 });
    s = act(s, sa(P0, 'discover', { cell: 3 }));
    expect(() => act(s, { type: 'rivalsChoose', playerId: P0, params: { give: 'gold' }, resources: ['gold', 'ore'] })).toThrow();
    s = act(s, { type: 'rivalsChoose', playerId: P0, params: { give: 'gold' }, resources: ['ore', 'wheat'] });
    expect(rivalsResourcesOf(prin(s, P0))).toMatchObject({ gold: 0, ore: 1, wheat: 1 });
  });

  it('Island of the Scholars: up to 2 cards from 1 draw stack', () => {
    let s = withSail(start(), P0, 1);
    s = cellsAs(s, P0, [{}, {}, {}, { cardId: 'islandOfTheScholars' }] as never);
    s = act(s, sa(P0, 'discover', { cell: 3 }));
    const st = s.rivals.drawStacks.find((d) => d.set === X)!;
    const want = [st.cards[2]!, st.cards[5]!];
    const hand = prin(s, P0).hand.length;
    s = act(s, { type: 'rivalsChoose', playerId: P0, stackId: st.id, cardIndices: [2, 5] });
    expect(prin(s, P0).hand.slice(hand).map((c) => c.cardId)).toEqual(want);
    expect(s.rivals.drawStacks.find((d) => d.id === st.id)!.cards).toHaveLength(st.cards.length - 2);
  });

  it('Island of the Forgotten Tribe: the ship sails home for 1 more mission at once; its mission rolls the die', () => {
    let s = withSail(ships(start(), P0, 1), P0, 2);
    s = cellsAs(s, P0, [{ cardId: 'islandOfTheBards', faceUp: true }, {}, {}, { cardId: 'islandOfTheForgottenTribe' }] as never);
    s = setRes(s, P0, { wheat: 2 });
    s = act(s, sa(P0, 'discover', { cell: 3 }));
    expect(sea(s, P0).ships[0]).toMatchObject({ at: null, spent: true });
    expect(pendingHandler(s)).toBe('eraOfExplorers.tribeMission');
    // The extra mission to the Tribe itself: a 6 is a treasure (level 1: 2 resources).
    s = { ...s, rngState: rngDice(6) };
    s = act(s, { type: 'rivalsChoose', playerId: P0, params: { cell: 3 } });
    expect(sea(s, P0).sea[3]!.level).toBe(1);
    expect(s.rivals.pending[0]).toMatchObject({ kind: 'resources', count: 2, cardId: 'islandOfTheForgottenTribe' });
    s = act(s, { type: 'rivalsChoose', playerId: P0, resources: ['ore', 'brick'] });
    // The ship is used now: no more missions this turn.
    expect(missionIssue(s, P0, 0)).toMatch(/No explorer ship/);
    // Next turn: a 1 is a reef.
    s = inMain(s, P0);
    s = setX(s, P0, (x) => ({ ...x, ships: x.ships.map(() => ({ built: true, at: null })), turn: undefined }));
    s = act({ ...s, rngState: rngDice(1) }, sa(P0, 'mission', { cell: 3 }));
    expect(sea(s, P0).ships[0]).toMatchObject({ built: false, at: 3, sunk: true });
    expect(() => act(setRes(s, P0, { wood: 1, sheep: 1 }), sa(P0, 'buildShip'))).toThrow(/end of the turn/);
  });
});

describe('Era of Explorers with other sets (the Duel)', () => {
  it('a Brigand Attack from the Forgotten Tribe’s event die lets a Mercenaries owner pay a star first', () => {
    let s = withSail(ships(start(), P0, 1), P0, 1);
    s = cellsAs(s, P0, [{}, {}, {}, { cardId: 'islandOfTheForgottenTribe', faceUp: true, level: 1 }] as never);
    // P1 has Mercenaries (Era of Prosperity) on a road and 1 star on Public Feeling.
    s = patchP(s, P1, (p) => ({
      ...p,
      roadCards: { ...p.roadCards, 1: { cardId: 'mercenaries', set: 'eraOfProsperity' } },
      markers: [...(p.markers ?? []), { card: { cardId: 'publicFeeling', set: 'eraOfProsperity', stored: 1 } }],
    }));
    s = setRes(s, P1, { gold: 3, sheep: 3, wood: 3 });
    // A 2-4 rolls the event die; find a seed whose event die then shows the Brigand Attack.
    const brigand = rngFor((st) => {
      const [d, r] = rollDie(st);
      if (d < 2 || d > 4) return false;
      const [face] = rngInt(r, RIVALS_EVENT_DIE_FACES.length);
      return RIVALS_EVENT_DIE_FACES[face] === 'brigand';
    });
    s = act({ ...s, rngState: brigand }, sa(P0, 'mission', { cell: 3 }));
    expect(s.rivals.pending[0]).toMatchObject({ kind: 'set', playerId: P1, handler: 'eraOfProsperity.mercenaries' });
    s = act(s, { type: 'rivalsChoose', playerId: P1, use: true });
    expect(rivalsResourcesOf(prin(s, P1))).toMatchObject({ gold: 3, sheep: 3 });
    expect(s.rivals.pending).toHaveLength(0);
    expect(s.phase).toBe('main');
  });
});

describe('Era of Explorers: pirates', () => {
  const pirateAt3 = (cardId: string, cannons = 0): G => {
    let s = withSail(ships(start(), P0, 1), P0, 1);
    for (let i = 0; i < cannons; i++) s = place(s, P0, 1, i === 0 ? 'above' : 'below', 'armory', X);
    return cellsAs(s, P0, [{}, {}, {}, { cardId }] as never);
  };

  it('win chances: die + cannons against the strength, ties rolled again', () => {
    expect(pirateWinChance(0, 5)).toBeCloseTo(1 / 5);
    expect(pirateWinChance(2, 6)).toBeCloseTo(2 / 5);
    expect(pirateWinChance(0, 8)).toBe(0);
    expect(pirateWinChance(3, 2)).toBe(1);
  });

  it('pay 1 gold, or fight: more than the strength wins the bounty, less loses the ship', () => {
    let s = setRes(pirateAt3('haidaoChang', 1), P0, { gold: 2 });
    expect(cannonPoints(prin(s, P0))).toBe(1);
    s = act(s, sa(P0, 'discover', { cell: 3 }));
    expect(pendingHandler(s)).toBe('eraOfExplorers.pirate');
    const paid = act(s, { type: 'rivalsChoose', playerId: P0, option: 0 });
    expect(rivalsResourcesOf(prin(paid, P0)).gold).toBe(1);
    expect(sea(paid, P0).sea[3]!.level).toBe(0);
    // Fight: 5 + 1 = 6 > 5 → level 1, 1 resource.
    const won = act({ ...s, rngState: rngDice(5) }, { type: 'rivalsChoose', playerId: P0, option: 1 });
    expect(sea(won, P0).sea[3]!.level).toBe(1);
    expect(won.rivals.pending[0]).toMatchObject({ kind: 'resources', count: 1, cardId: 'haidaoChang' });
    // Tie (4 + 1 = 5), then 2 + 1 = 3 < 5 → the ship is lost.
    const lost = act({ ...s, rngState: rngDice(4, 2) }, { type: 'rivalsChoose', playerId: P0, option: 1 });
    expect(sea(lost, P0).ships[0]).toMatchObject({ built: false, sunk: true, at: 3 });
    expect(sea(lost, P0).sea[3]!.level).toBe(0);
  });

  it('with no way to pay (and no Lars) the fight starts at once', () => {
    const s = act({ ...setRes(pirateAt3('jean'), P0, {}), rngState: rngDice(6) }, sa(P0, 'discover', { cell: 3 }));
    expect(s.rivals.pending).toHaveLength(0);
    expect(sea(s, P0).ships[0]!.sunk).toBe(true);
  });

  it('Jean takes 2 resources of your choice; Lars the Naval Hero defeats a pirate without a roll', () => {
    let s = setHand(setRes(pirateAt3('jean', 1), P0, { ore: 1, wheat: 1 }), P0, [{ cardId: 'lars', set: X }]);
    expect(() => act(s, { type: 'rivalsPlayCard', playerId: P0, cardId: 'lars' })).toThrow(/fight/);
    s = act(s, sa(P0, 'discover', { cell: 3 }));
    const paid = act(s, { type: 'rivalsChoose', playerId: P0, option: 0, resources: ['ore', 'wheat'] });
    expect(rivalsResourcesOf(prin(paid, P0))).toMatchObject({ ore: 0, wheat: 0 });
    const lars = act(s, { type: 'rivalsChoose', playerId: P0, option: 2 });
    expect(sea(lars, P0).sea[3]!.level).toBe(1);
    expect(prin(lars, P0).hand).toHaveLength(0);
    expect(lars.rivals.discardPile.at(-1)?.cardId).toBe('lars');
  });

  it('a Cannon Foundry repeats a lost roll once a turn', () => {
    let s = makeCities(pirateAt3('cimmarone'), P0, [1]);
    s = place(s, P0, 1, 'above2', 'cannonFoundry', X);
    expect(cannonPoints(prin(s, P0))).toBe(2);
    s = setRes(s, P0, {});
    s = act({ ...s, rngState: rngDice(1) }, sa(P0, 'discover', { cell: 3 }));
    expect(pendingHandler(s)).toBe('eraOfExplorers.foundry');
    const again = act({ ...s, rngState: rngDice(6) }, { type: 'rivalsChoose', playerId: P0, use: true });
    expect(sea(again, P0).sea[3]!.level).toBe(1);
    const sunk = act(s, { type: 'rivalsChoose', playerId: P0, use: false });
    expect(sea(sunk, P0).ships[0]!.sunk).toBe(true);
  });

  it('no mission to a level 2 pirate once the opponent’s is at level 3', () => {
    let s = pirateAt3('cimmarone', 1);
    s = setCell(s, P0, 3, { faceUp: true, level: 2 });
    s = cellsAs(s, P1, [{ cardId: 'cimmarone', faceUp: true, level: 3 }] as never);
    expect(missionIssue(s, P0, 3)).toMatch(/already brought/);
  });
});

describe('Era of Explorers: cards', () => {
  it('Shipyard: beside the harbor only (face-up stack), 1 cannon + 1 sail, trades 1 resource for lumber or wool', () => {
    let s = setRes(start(), P0, { wood: 1, brick: 1, sheep: 1, ore: 1 });
    s = act(s, { type: 'rivalsPlayCard', playerId: P0, cardId: 'shipyard', fromFaceUp: true, location: { at: 'region', row: 'bottom', index: 0 } });
    expect(sailPoints(prin(s, P0))).toBe(1);
    expect(cannonPoints(prin(s, P0))).toBe(1);
    const loc = { at: 'region' as const, row: 'bottom' as const, index: 0 };
    s = act(s, { type: 'rivalsUseCard', playerId: P0, location: loc, giveResources: ['ore'], resources: ['wood'] });
    expect(rivalsResourcesOf(prin(s, P0))).toMatchObject({ ore: 0, wood: 1 });
    expect(() => act(setRes(s, P0, { ore: 1 }), { type: 'rivalsUseCard', playerId: P0, location: loc, giveResources: ['ore'], resources: ['sheep'] })).toThrow(/Already/);
  });

  it('Explorer Metropolis: on the city beside the harbor, needs 6 discovered sea cards or 2 level 3 islands, +2 VP', () => {
    let s = setHand(setRes(makeCities(start(), P0, [0, 1]), P0, { brick: 2, wheat: 2, ore: 2 }), P0, [{ cardId: 'explorerMetropolis', set: X }]);
    const play = { type: 'rivalsPlayCard' as const, playerId: P0, cardId: 'explorerMetropolis', location: { at: 'metropolis' as const, settlementIndex: 0 } };
    expect(() => act(s, play)).toThrow(/6 discovered/);
    s = cellsAs(s, P0, [{ cardId: 'islandOfTheBards', faceUp: true, level: 3 }, { cardId: 'islandOfTheScholars', faceUp: true, level: 3 }] as never);
    expect(() => act(s, { ...play, location: { at: 'metropolis', settlementIndex: 1 } })).toThrow();
    const vp = calculateVictoryPoints(s, P0, true);
    s = act(s, play);
    expect(calculateVictoryPoints(s, P0, true)).toBe(vp + 2);
  });

  it('Astronomer: with fewer discovered sea cards than the opponent, 1 gold buys a second discovery', () => {
    let s = makeCities(withSail(ships(start(), P0, 2), P0, 1), P0, [0]);
    s = place(s, P0, 0, 'above2', 'astronomer', X);
    expect(sailPoints(prin(s, P0))).toBe(3);
    s = cellsAs(s, P0, [{ cardId: 'shipwreck' }, {}, {}, { cardId: 'shipwreck' }] as never);
    s = cellsAs(s, P1, [{ cardId: 'jean', faceUp: true }] as never);
    s = setRes(s, P0, { gold: 1 });
    s = act(s, sa(P0, 'discover', { cell: 3 }));
    s = act(s, { type: 'rivalsChoose', playerId: P0, resources: ['ore'] });
    expect(() => act(s, sa(P0, 'discover', { cell: 0 }))).toThrow(/1 discovery/);
    // Now 1 discovered each: no longer fewer.
    expect(() => act(s, { type: 'rivalsUseCard', playerId: P0, location: { settlementIndex: 0, slot: 'above2' } })).toThrow(/as many/);
    s = cellsAs(s, P1, [{ cardId: 'jean', faceUp: true }, { cardId: 'cimmarone', faceUp: true }] as never);
    s = act(s, { type: 'rivalsUseCard', playerId: P0, location: { settlementIndex: 0, slot: 'above2' } });
    expect(rivalsResourcesOf(prin(s, P0)).gold).toBe(0);
    s = act(s, sa(P0, 'discover', { cell: 0 }));
    expect(sea(s, P0).sea[0]!.faceUp).toBe(true);
  });

  it('Navigator: a used ship sails home and may act again — a second mission, not a second discovery', () => {
    let s = withSail(ships(start(), P0, 1), P0, 2);
    s = cellsAs(s, P0, [{ cardId: 'islandOfTheBards', faceUp: true }, {}, {}, { cardId: 'shipwreck' }] as never);
    s = setRes(s, P0, { wheat: 3 });
    s = setHand(s, P0, [{ cardId: 'navigator', set: X }]);
    expect(() => act(s, { type: 'rivalsPlayCard', playerId: P0, cardId: 'navigator' })).toThrow(/used/);
    s = act(s, sa(P0, 'mission', { cell: 0 }));
    s = setRes(s, P0, { wheat: 2 });
    s = act(s, { type: 'rivalsPlayCard', playerId: P0, cardId: 'navigator' });
    expect(sea(s, P0).ships[0]!.at).toBeNull();
    s = act(s, sa(P0, 'mission', { cell: 0 }));
    expect(sea(s, P0).sea[0]!.level).toBe(2);
  });

  it('Cartographer: look at up to 2 face-down cards and/or switch 2 sea cards (required when nothing was viewed)', () => {
    let s = withSail(start(), P0, 1);
    s = cellsAs(s, P0, [{ cardId: 'jean' }, { cardId: 'islandOfTheBards' }] as never);
    s = setHand(s, P0, [{ cardId: 'cartographer', set: X }]);
    s = act(s, { type: 'rivalsPlayCard', playerId: P0, cardId: 'cartographer' });
    expect(pendingHandler(s)).toBe('eraOfExplorers.cartographerView');
    const viewed = act(s, { type: 'rivalsChoose', playerId: P0, params: { cells: [1] } });
    expect(sea(viewed, P0).peeked).toEqual([1]);
    // Bring the Bards in front of the harbor (cell 3); the peek follows the card.
    const swapped = act(viewed, { type: 'rivalsChoose', playerId: P0, params: { swap: [1, 3] } });
    expect(sea(swapped, P0).sea[3]!.cardId).toBe('islandOfTheBards');
    expect(sea(swapped, P0).peeked).toEqual([3]);
    // Viewed nothing: a swap is required.
    const none = act(s, { type: 'rivalsChoose', playerId: P0, params: { cells: [] } });
    expect(() => act(none, { type: 'rivalsChoose', playerId: P0 })).toThrow(/Switch/);
  });

  it('Broadside: the opponent turns an island back a level or loses a ship — the attacker chooses', () => {
    let s = place(place(start(), P0, 0, 'above', 'armory', X), P0, 0, 'below', 'armory', X);
    s = cellsAs(s, P1, [{ cardId: 'islandOfTheMerchants', faceUp: true, level: 2 }, { cardId: 'jean', faceUp: true, level: 2 }] as never);
    s = setHand(s, P0, [{ cardId: 'broadside', set: X }, { cardId: 'broadside', set: X }]);
    expect(() => act(s, { type: 'rivalsPlayCard', playerId: P0, cardId: 'broadside', params: { target: 1 } })).toThrow(/island/);
    const down = act(s, { type: 'rivalsPlayCard', playerId: P0, cardId: 'broadside', params: { target: 0 } });
    expect(sea(down, P1).sea[0]!.level).toBe(1);
    const sunk = act(s, { type: 'rivalsPlayCard', playerId: P0, cardId: 'broadside', params: { target: 'ship' } });
    expect(sea(sunk, P1).ships[0]!.built).toBe(false);
  });

  it('Ambassador: the advantage of an island at level 1+ once more', () => {
    let s = cellsAs(start(), P0, [{ cardId: 'islandOfTheScholars', faceUp: true, level: 1 }, { cardId: 'islandOfTheBards', faceUp: true, level: 0 }] as never);
    s = setHand(s, P0, [{ cardId: 'ambassador', set: X }]);
    expect(() => act(s, { type: 'rivalsPlayCard', playerId: P0, cardId: 'ambassador', params: { island: 'islandOfTheBards' } })).toThrow(/level 1/);
    s = act(s, { type: 'rivalsPlayCard', playerId: P0, cardId: 'ambassador', params: { island: 'islandOfTheScholars' } });
    expect(pendingHandler(s)).toBe('eraOfExplorers.scholars');
  });
});

describe('Era of Explorers: events', () => {
  it('Friendship Between Peoples: 1 resource of choice per island at level 1 or higher', () => {
    let s = cellsAs(start(), P0, [{ cardId: 'islandOfTheBards', faceUp: true, level: 1 }, { cardId: 'islandOfTheScholars', faceUp: true, level: 3 }, { cardId: 'jean', faceUp: true, level: 2 }] as never);
    s = roll(s, P0, 1, 'eventCard', 'friendshipBetweenPeoples');
    expect(s.rivals.pending.map((p) => [p.playerId, p.kind === 'resources' ? p.count : 0])).toEqual([[P0, 2]]);
  });

  it('Most Successful Explorer: the one who discovered more draws up to 2; a tie, 1 each (turn player first)', () => {
    let s = cellsAs(start(), P0, [{ cardId: 'jean', faceUp: true }, { cardId: 'shipwreck', faceUp: true }] as never);
    s = cellsAs(s, P1, [{ cardId: 'jean', faceUp: true }] as never);
    const one = roll(s, P0, 1, 'eventCard', 'mostSuccessfulExplorer');
    expect(one.rivals.pending.map((p) => p.playerId)).toEqual([P0]);
    const st = one.rivals.drawStacks[0]!;
    const hand = prin(one, P0).hand.length;
    const drew = act(one, { type: 'rivalsChoose', playerId: P0, stackId: st.id, option: 2 });
    expect(prin(drew, P0).hand.length).toBe(hand + 2);
    expect(() => act(one, { type: 'rivalsChoose', playerId: P0, stackId: st.id, option: 3 })).toThrow();
    const tie = roll(cellsAs(s, P1, [{ cardId: 'jean', faceUp: true }, { cardId: 'shipwreck', faceUp: true }] as never), P1, 1, 'eventCard', 'mostSuccessfulExplorer');
    expect(tie.rivals.pending.map((p) => p.playerId)).toEqual([P1, P0]);
    // Nobody discovered anything: nothing happens.
    expect(roll(start(), P0, 1, 'eventCard', 'mostSuccessfulExplorer').rivals.pending).toHaveLength(0);
  });
});
