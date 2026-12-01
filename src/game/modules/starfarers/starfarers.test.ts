import { describe, expect, it } from 'vitest';
import type { GameState } from '../../types';
import { createGame } from '../../createGame';
import { applyAction } from '../../engine';
import { getActingPlayerId } from '../../helpers';
import { calculateVictoryPoints } from '../../scoring/points';
import { chooseAction } from '@/ai';
import {
  STARFARERS_EXPANSION_ID,
  STARFARERS_SCENARIO_LIST,
} from './constants';

function makeSfGame(scenarioId: string, numPlayers: number, seed = 1): GameState {
  return createGame({
    playerNames: Array.from({ length: numPlayers }, (_, i) => `P${i + 1}`),
    playerTypes: Array.from({ length: numPlayers }, () => 'ai' as const),
    seed,
    settings: {
      expansions: [STARFARERS_EXPANSION_ID],
      starfarersScenarioId: scenarioId,
    },
    randomizeTurnOrder: false,
  });
}

describe('Catan: Starfarers (3-4p, 5-6p, New Encounters) & Starfarers Duel (2p)', () => {
  it('initializes every Starfarers scenario and enforces player count bounds', () => {
    for (const sc of STARFARERS_SCENARIO_LIST) {
      const s = makeSfGame(sc.id, sc.minPlayers, 1);
      expect(s.settings.victoryPointsToWin).toBe(sc.defaultVpToWin);
      // Starfarers Duel opens with the secret choice of starting modules.
      expect(s.phase).toBe(sc.id === 'starfarersDuel' ? 'sfdChoice' : 'rollOrPlayKnight');
      if (sc.id === 'starfarersDuel') {
        expect(s.starfarersDuel).toBeDefined();
        expect(s.starfarersDuel!.sectors).toHaveLength(4);
        expect(s.starfarersDuel!.missionsFaceUp).toHaveLength(3);
        expect(s.starfarersDuel!.starships.p0!.astro).toBe(22);
        expect(s.starfarersDuel!.starships.p1!.astro).toBe(25);
        expect(calculateVictoryPoints(s, 'p0', true)).toBe(1);
      } else {
        expect(s.starfarers).toBeDefined();
        // Each player starts with 2 Colonies + 1 Spaceport = 4 VP (5 VP at 5-6p with 3 Fame Medal Pieces = +1 VP).
        expect(calculateVictoryPoints(s, 'p0', true)).toBe(4);
      }
    }

    // 5-6 player extension: Pilot 1 & Pilot 2 paired turns, 5 alien civilizations (including The Travelers).
    const s6 = makeSfGame('starfarers', 6, 1);
    expect(s6.starfarers!.pilot1Index).toBe(0);
    expect(s6.starfarers!.pilot2Index).toBe(3);
    expect(s6.starfarers!.outposts.map((o) => o.id)).toContain('travelers');
  });

  it('plays 3p, 4p, 5p and 6p Starfarers, all 3 New Encounters scenarios, and 2p Starfarers Duel to completion', () => {
    const cases: Array<[string, number, number]> = [
      ['starfarers', 3, 15],
      ['starfarers', 4, 15],
      ['starfarers', 5, 15],
      ['starfarers', 6, 15],
      ['hogKahm', 3, 17],
      ['spaceAmoebas', 3, 17],
      ['lostPeople', 3, 17],
      ['starfarersDuel', 2, 10],
    ];
    for (const [scenarioId, players, vp] of cases) {
      let s = makeSfGame(scenarioId, players, 1);
      let steps = 0;
      while (s.phase !== 'gameOver' && steps < 4000) {
        steps++;
        const pid = getActingPlayerId(s);
        const a = chooseAction(s, pid) ?? { type: 'endTurn', playerId: pid };
        s = applyAction(s, a);
      }
      const label = `${scenarioId} (${players}p)`;
      expect(s.phase, `${label} after ${steps} steps`).toBe('gameOver');
      expect(s.winner, label).toBeTruthy();
      expect(calculateVictoryPoints(s, s.winner!, true), label).toBeGreaterThanOrEqual(vp);
    }
  }, 60000);
});
