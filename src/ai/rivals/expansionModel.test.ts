import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { RivalsPlayCardAction } from '@/game/types';
import { getActingPlayerId } from '@/game/helpers';
import type { RivalsCardDef } from '@/game/modules/rivals/catalogue';
import {
  P0,
  act,
  addFakeCards,
  afterSetup,
  game,
  inMain,
  setHand,
  setRes,
  withReadySets,
} from '@/game/modules/rivals/testSupport';
import { chooseAction } from '@/ai';
import { simulateRivals } from './simSupport';
import { viewOf } from './view';
import { bestSite } from './value';

// The Rivals AI with the expansions' shared model: the Duel's Theme Set
// choice, and cards of the new placement classes (built through the
// generic location model, no set-specific AI needed).

const FAKE: Record<string, RivalsCardDef> = {
  tShrine: { id: 'tShrine', name: 'Test Shrine', kind: 'building', placement: 'region', cost: {}, vp: 1, unique: true, text: 'Test: 1 VP beside a region.' },
  tTollRoad: { id: 'tTollRoad', name: 'Test Toll Road', kind: 'building', placement: 'road', cost: {}, vp: 1, unique: true, text: 'Test: 1 VP on a road.' },
};

let undo: () => void;
beforeAll(() => {
  undo = addFakeCards(FAKE);
});
afterAll(() => undo());

describe('Rivals AI: the expansions’ card types', () => {
  it('finds a region / road location for a card and builds it there', () => {
    let s = setRes(inMain(afterSetup(game('eraOfGold', 3))), P0, {});
    const v = viewOf(s, P0);
    expect(bestSite(v, FAKE.tShrine!)?.site).toMatchObject({ at: 'region' });
    expect(bestSite(v, FAKE.tTollRoad!)?.site).toEqual({ at: 'road', index: 1 });
    s = setHand(s, P0, ['tShrine', 'tTollRoad']);
    for (const id of ['tShrine', 'tTollRoad']) {
      const a = chooseAction(s, P0) as RivalsPlayCardAction;
      expect(a.type).toBe('rivalsPlayCard');
      expect(a.location).toBeDefined();
      s = act(s, a);
      expect(s.rivals.principalities[P0]!.hand.map((c) => c.cardId)).not.toContain(a.cardId);
      expect(['tShrine', 'tTollRoad']).toContain(id);
    }
  });
});

describe('Rivals AI: the Duel of the Princes with more than 3 Theme Sets ready', () => {
  it('answers the set choices and plays the game to 13 VP', () => {
    const undoReady = withReadySets(['eraOfIntrigue', 'eraOfExplorers']);
    try {
      let s = game('duelOfThePrinces', 7);
      expect(s.rivals.pending[0]?.kind).toBe('duelSet');
      for (let i = 0; i < 2; i++) {
        const pid = getActingPlayerId(s);
        const a = chooseAction(s, pid)!;
        expect(a).toMatchObject({ type: 'rivalsChoose' });
        s = act(s, a);
      }
      expect(s.rivals.themeSets).toHaveLength(3);
      const r = simulateRivals('duelOfThePrinces', 7, 6000);
      expect(r.final.phase).toBe('gameOver');
      expect(r.vp[r.final.winner!]).toBeGreaterThanOrEqual(13);
      expect(r.stats.decisions['duelSet']).toBe(2);
    } finally {
      undoReady();
    }
  });
});
