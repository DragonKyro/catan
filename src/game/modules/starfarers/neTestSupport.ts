// Test helpers for the New Encounters scenarios (on top of testSupport.ts).

import type { GameState, PlayerId } from '../../types';
import { createGame } from '../../createGame';
import { rollDie } from '../../rng';
import { STARFARERS_EXPANSION_ID } from './constants';
import type { StarfarersGame } from './state';
import { act, inMain, patchSf, rngForShake } from './testSupport';

export type NeScenario = 'hogKahm' | 'spaceAmoebas' | 'lostPeople';

/** p0 white, p1 red, p2 yellow, p3 blue (the beginner slots), p0 starts. */
export function neGame(scenario: NeScenario, n = 4, seed = 1): StarfarersGame {
  return createGame({
    playerNames: Array.from({ length: n }, (_, i) => `P${i}`),
    playerTypes: Array.from({ length: n }, () => 'human' as const),
    playerColors: ['white', 'red', 'gold', 'blue'].slice(0, n) as never,
    seed,
    settings: { expansions: [STARFARERS_EXPANSION_ID], starfarersScenarioId: scenario },
    randomizeTurnOrder: false,
  }) as StarfarersGame;
}

/** An RNG state whose next two dice are `d1` (black) and `d2` (white). */
export function rngForDice(d1: number, d2: number, from = 1): number {
  for (let seed = from; seed < from + 200000; seed++) {
    const [a, r1] = rollDie(seed);
    const [b] = rollDie(r1);
    if (a === d1 && b === d2) return seed;
  }
  throw new Error('no seed');
}

/** `pid` rolls exactly these dice (as the turn's player). */
export function rollDice(state: StarfarersGame, pid: PlayerId, d1: number, d2: number): StarfarersGame {
  const idx = state.playerOrder.indexOf(pid);
  const ready: StarfarersGame = {
    ...state,
    phase: 'rollOrPlayKnight',
    hasRolledThisTurn: false,
    currentPlayerIndex: idx,
    turnHolderIndex: idx,
    rngState: rngForDice(d1, d2),
    starfarers: { ...state.starfarers, pilot1Index: idx },
  };
  return act(ready, { type: 'rollDice', playerId: pid, dice: [1, 1] });
}

/** Put `cardId` on top of the encounter deck. */
export function topEncounter(state: StarfarersGame, cardId: string): StarfarersGame {
  return patchSf(state, { encounterDeck: [...(state.starfarers.encounterDeck ?? []), cardId] });
}

/**
 * `pid` ends the trade & build phase with a black ball shaken (base speed 3,
 * an encounter): the encounter card `cardId` is drawn and waits for an answer.
 */
export function encounter(state: StarfarersGame, pid: PlayerId, cardId: string, balls: [number, number] = [0, 2]): StarfarersGame {
  const s = topEncounter(inMain(state, pid), cardId);
  return act({ ...s, rngState: rngForShake(balls) }, { type: 'endTurn', playerId: pid });
}

export function pendingHead(state: GameState) {
  return state.starfarers?.pending?.[0];
}
