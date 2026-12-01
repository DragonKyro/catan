import { describe, expect, it } from 'vitest';
import { ERA_OF_PROSPERITY } from '@/game/modules/rivals/sets/eraOfProsperity/cards';
import { withOnlyReadySets } from '@/game/modules/rivals/testSupport';
import { playAndCheck, summarize, type EnlightenmentRun } from './enlightenmentSim';

// The Era of Prosperity, all-AI: its Theme Game ends with a winner at 12 VP
// over several seeds, the AI never makes a move the engine refuses, and with
// the hidden facts scrambled it decides the same; plus Duels with the set
// (and one with both Age of Enlightenment sets).

const SEEDS = [1, 2, 3, 4, 5, 6];
const runs: EnlightenmentRun[] = [];
const duels: EnlightenmentRun[] = [];

describe('The Era of Prosperity, all-AI', () => {
  for (const seed of SEEDS) {
    it(`the Theme Game, seed ${seed}, ends with a winner at 12 VP`, () => {
      const r = playAndCheck('eraOfProsperity', seed);
      expect(r.checks).toBeGreaterThan(10);
      runs.push(r);
    });
  }

  for (const [seed, sets] of [
    [1, ['eraOfGold', 'eraOfTurmoil', 'eraOfProsperity']],
    [2, ['eraOfGold', 'eraOfProgress', 'eraOfProsperity']],
    [3, ['eraOfTurmoil', 'eraOfSages', 'eraOfProsperity']],
    [4, ['eraOfTurmoil', 'eraOfSages', 'eraOfProsperity']],
  ] as const) {
    it(`a Duel with ${sets.join(', ')}, seed ${seed}, ends at 13 VP`, () => {
      const undo = withOnlyReadySets([...sets]);
      try {
        duels.push(playAndCheck('duelOfThePrinces', seed));
      } finally {
        undo();
      }
    });
  }

  it('used the set’s cards across the runs', () => {
    const ids = Object.keys(ERA_OF_PROSPERITY.cards);
    const { played, uses } = summarize('Era of Prosperity', runs, ids);
    summarize('Duels with the Era of Prosperity', duels, ids);
    expect(runs.reduce((n, r) => n + r.starsEarned, 0)).toBeGreaterThan(20);
    expect(runs.reduce((n, r) => n + r.starsSpent, 0)).toBeGreaterThan(5);
    const built = ids.reduce((n, id) => n + (played[id] ?? 0), 0);
    expect(built).toBeGreaterThan(20);
    expect(Object.values(uses).reduce((a, b) => a + b, 0)).toBeGreaterThan(0);
  });
});
