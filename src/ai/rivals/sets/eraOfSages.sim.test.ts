import { describe, expect, it } from 'vitest';
import { ERA_OF_SAGES } from '@/game/modules/rivals/sets/eraOfSages/cards';
import { withOnlyReadySets } from '@/game/modules/rivals/testSupport';
import { playAndCheck, summarize, type EnlightenmentRun } from './enlightenmentSim';

// The Era of Sages, all-AI: its Theme Game ends with a winner at 12 VP over
// several seeds, the AI never makes a move the engine refuses, and with the
// hidden facts scrambled it decides the same; plus Duels with the set.

const SEEDS = [1, 2, 3, 4, 5, 6];
const runs: EnlightenmentRun[] = [];
const duels: EnlightenmentRun[] = [];

describe('The Era of Sages, all-AI', () => {
  for (const seed of SEEDS) {
    it(`the Theme Game, seed ${seed}, ends with a winner at 12 VP`, () => {
      const r = playAndCheck('eraOfSages', seed);
      expect(r.checks).toBeGreaterThan(10);
      runs.push(r);
    });
  }

  for (const seed of [1, 2, 3]) {
    it(`a Duel with the Era of Sages, seed ${seed}, ends at 13 VP`, () => {
      const undo = withOnlyReadySets(['eraOfTurmoil', 'eraOfProgress', 'eraOfSages']);
      try {
        duels.push(playAndCheck('duelOfThePrinces', seed));
      } finally {
        undo();
      }
    });
  }

  it('used the set’s cards across the runs', () => {
    const ids = Object.keys(ERA_OF_SAGES.cards);
    const { played, uses, decisions } = summarize('Era of Sages', runs, ids);
    summarize('Duel with the Era of Sages', duels, ids);
    const builtSages = ['principalSageWoman', 'barbara', 'frederich', 'michaela', 'peter', 'piet', 'walther'].reduce((n, id) => n + (played[id] ?? 0), 0);
    expect(builtSages).toBeGreaterThan(5);
    expect(runs.reduce((n, r) => n + r.owlsEarned, 0)).toBeGreaterThan(20);
    expect(runs.reduce((n, r) => n + r.owlsSpent, 0)).toBeGreaterThan(5);
    const groves = Object.keys(played).filter((id) => id.startsWith('groveOf')).reduce((n, id) => n + played[id]!, 0);
    expect(groves).toBeGreaterThan(0);
    expect(Object.values(uses).reduce((a, b) => a + b, 0)).toBeGreaterThan(0);
    expect(Object.keys(decisions).some((k) => k.startsWith('eraOfSages.') || k === 'set')).toBe(true);
  });
});
