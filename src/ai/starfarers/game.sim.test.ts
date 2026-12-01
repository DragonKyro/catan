import { describe, expect, it } from 'vitest';
import type { Action, GameState, SfDisc } from '@/game/types';
import { createGame } from '@/game/createGame';
import { applyAction } from '@/game/engine';
import { getActingPlayerId } from '@/game/helpers';
import { shuffle } from '@/game/rng';
import { calculateVictoryPoints } from '@/game/scoring/points';
import { STARFARERS_EXPANSION_ID } from '@/game/modules/starfarers/constants';
import { chooseAction } from '@/ai';

function newGame(n: number, seed: number): GameState {
  return createGame({
    playerNames: Array.from({ length: n }, (_, i) => `P${i}`),
    playerTypes: Array.from({ length: n }, () => 'ai' as const),
    seed,
    settings: { expansions: [STARFARERS_EXPANSION_ID], starfarersScenarioId: 'starfarers' },
  });
}

/** Re-deal everything the players can't see: face-down discs (within their icons), piles, decks, RNG. */
function scrambleHidden(state: GameState, seed: number): GameState {
  const sf = state.starfarers!;
  let rng = seed;
  const hidden: Record<string, SfDisc> = {};
  const byIcon = new Map<string, string[]>();
  for (const s of sf.systems) {
    for (const p of s.planets) {
      if (!sf.hiddenDiscs?.[p.id] || !p.icon) continue;
      byIcon.set(p.icon, [...(byIcon.get(p.icon) ?? []), p.id]);
    }
  }
  for (const ids of byIcon.values()) {
    let discs: SfDisc[];
    [discs, rng] = shuffle(rng, ids.map((id) => sf.hiddenDiscs![id]!));
    ids.forEach((id, i) => (hidden[id] = discs[i]!));
  }
  let reservePile = sf.reservePile ?? [];
  let encounterDeck = sf.encounterDeck ?? [];
  let reserveNumbers = sf.reserveNumbers;
  [reservePile, rng] = shuffle(rng, reservePile);
  [encounterDeck, rng] = shuffle(rng, encounterDeck);
  [reserveNumbers, rng] = shuffle(rng, reserveNumbers);
  return {
    ...state,
    rngState: rng ^ 0x5bd1e995,
    starfarers: { ...sf, hiddenDiscs: hidden, reservePile, encounterDeck, reserveNumbers },
  };
}

function key(a: Action | null): string {
  if (!a) return 'null';
  if (a.type === 'rollDice') return 'rollDice';
  return JSON.stringify(a);
}

interface Stats {
  steps: number;
  turns: number;
  winnerVp: number;
  colonies: number;
  stations: number;
  specials: number;
  explored: number;
  encounters: number;
  spaceports: number;
  upgrades: number;
  travelers: number;
  sevens: number;
}

function play(n: number, seed: number, checkHidden = false): Stats {
  let s = newGame(n, seed);
  const stats: Stats = { steps: 0, turns: 0, winnerVp: 0, colonies: 0, stations: 0, specials: 0, explored: 0, encounters: 0, spaceports: 0, upgrades: 0, travelers: 0, sevens: 0 };
  while (s.phase !== 'gameOver' && stats.steps < 6000) {
    stats.steps++;
    const pid = getActingPlayerId(s);
    const a = chooseAction(s, pid);
    expect(a, `${n}p seed ${seed}: no move for ${pid} in ${s.phase}`).not.toBeNull();
    if (checkHidden && stats.steps % 7 === 0) {
      expect(key(chooseAction(scrambleHidden(s, stats.steps * 7919 + seed), pid)), `hidden info read at step ${stats.steps}`).toBe(key(a));
    }
    const before = s;
    s = applyAction(s, a!); // an illegal AI move throws and fails the test
    if (a!.type === 'sfEstablish') {
      const sh = before.starfarers!.ships.find((x) => x.id === a!.shipId)!;
      if (sh.kind === 'colony') stats.colonies++;
      else stats.stations++;
    }
    if (a!.type === 'sfResolveEncounter') stats.encounters++;
    if (a!.type === 'sfTravelers') stats.travelers++;
    if (a!.type === 'sfBuild' && a!.item === 'spaceport') stats.spaceports++;
    if (a!.type === 'sfBuild' && ['booster', 'cannon', 'freightPod'].includes(a!.item)) stats.upgrades++;
    if (a!.type === 'rollDice' && s.lastRoll?.total === 7) stats.sevens++;
  }
  expect(s.phase, `${n}p seed ${seed} after ${stats.steps} steps`).toBe('gameOver');
  const sf = s.starfarers!;
  stats.turns = sf.turnCount ?? 0;
  stats.winnerVp = calculateVictoryPoints(s, s.winner!, true);
  stats.specials = Object.values(sf.motherships).reduce((t, m) => t + m.specialMedals, 0);
  stats.explored = sf.systems.filter((x) => !x.isHome && x.explored).length;
  expect(stats.winnerVp, `${n}p seed ${seed}`).toBeGreaterThanOrEqual(15);
  return stats;
}

describe('Starfarers all-AI games (3-6 players)', () => {
  for (const n of [3, 4, 5, 6]) {
    it(`${n} players play to 15 VP with legal moves only`, () => {
      const all: Stats[] = [];
      for (const seed of [11, 22, 33, 44]) all.push(play(n, seed));
      const sum = (k: keyof Stats) => all.reduce((t, x) => t + x[k], 0);
      if (process.env.DIAG) {
        console.log(
          `${n}p`,
          all.map((x) => `${x.turns}t/${x.steps}`).join(' '),
          `colonies ${sum('colonies')} stations ${sum('stations')} specials ${sum('specials')} explored ${sum('explored')}`,
          `encounters ${sum('encounters')} spaceports ${sum('spaceports')} upgrades ${sum('upgrades')} travelers ${sum('travelers')} 7s ${sum('sevens')}`,
        );
      }
      // The AI uses the game's mechanics.
      expect(sum('colonies')).toBeGreaterThan(0);
      expect(sum('stations')).toBeGreaterThan(0);
      expect(sum('explored')).toBeGreaterThan(0);
      expect(sum('encounters')).toBeGreaterThan(0);
      expect(sum('spaceports')).toBeGreaterThan(0);
      expect(sum('upgrades')).toBeGreaterThan(0);
      if (n >= 5) expect(sum('travelers')).toBeGreaterThan(0);
    }, 120000);
  }

  it('never reads hidden information (face-down discs, reserve pile, encounter deck, reserve discs, RNG)', () => {
    play(4, 5, true);
    play(6, 6, true);
  }, 120000);
});
