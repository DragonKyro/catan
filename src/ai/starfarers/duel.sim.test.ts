import { describe, expect, it } from 'vitest';
import type { Action, GameState, SfdModuleId, SfdSectorCard, StarfarersDuelState } from '@/game/types';
import { createGame } from '@/game/createGame';
import { applyAction } from '@/game/engine';
import { currentPlayerId } from '@/game/helpers';
import { shuffle } from '@/game/rng';
import { calculateVictoryPoints } from '@/game/scoring/points';
import type { StarfarersDuelGame } from '@/game/modules/starfarers/state';
import { chooseStarfarersDuelAction } from './duel';

// All-AI games of Catan: Starfarers Duel: every game reaches a winner at the
// target VP within a step cap, the AI never makes an illegal move, every
// mechanic gets used, and the AI's decisions never depend on hidden
// information (face-down sector stacks, the reserve and mission decks, a pirate
// it hasn't answered yet, the opponent's secret starting modules, the RNG).

const STEP_CAP = 4000;
const fixedDice = (): [number, number] => [1, 1];

function newDuel(seed: number): StarfarersDuelGame {
  return createGame({
    playerNames: ['Sun', 'Moon'],
    playerTypes: ['ai', 'ai'],
    seed,
    settings: { expansions: ['starfarers'], starfarersScenarioId: 'starfarersDuel' },
  }) as StarfarersDuelGame;
}

// Everything a player can't see, re-dealt: the sector stacks (sizes kept; the
// cards a Sensor scan is showing stay on top), the reserve and mission decks,
// an unanswered pirate, the opponent's secret module picks and the RNG.
function scrambleHidden(state: StarfarersDuelGame, seed: number): StarfarersDuelGame {
  const sfd = state.starfarersDuel;
  let rng = seed * 7919 + 13;
  const scan = sfd.choice?.kind === 'sensor' ? sfd.choice.cards.length : 0;
  const scanSector = sfd.flight?.sectorIndex ?? -1;
  const keep = sfd.sectors.map((s, i) => (i === scanSector ? s.slice(0, scan) : []));
  const pool = sfd.sectors.flatMap((s, i) => s.slice(keep[i]!.length));
  let cards: SfdSectorCard[];
  [cards, rng] = shuffle(rng, [...pool, ...sfd.reserveDeck]);
  const sectors = sfd.sectors.map((s, i) => {
    const n = s.length - keep[i]!.length;
    const out = [...keep[i]!, ...cards.slice(0, n)];
    cards = cards.slice(n);
    return out;
  }) as StarfarersDuelState['sectors'];
  const reserveDeck = cards;
  let missionDeck: typeof sfd.missionDeck;
  [missionDeck, rng] = shuffle(rng, sfd.missionDeck);
  const fakePirate: SfdSectorCard = {
    id: 'scrambled-pirate',
    kind: 'pirate',
    name: 'Pirate',
    stack: 'IV',
    pirateCannons: 1 + (seed % 5),
    fameReward: 1 + (seed % 2),
    ...(seed % 3 === 0 ? { damage: 'module' as const } : {}),
  };
  const flight = sfd.flight?.pendingPirate ? { ...sfd.flight, pendingPirate: fakePirate } : sfd.flight;
  const actor = currentPlayerId(state);
  const setupPicks = sfd.setupPicks
    ? Object.fromEntries(
        Object.entries(sfd.setupPicks).map(([pid, picks]) => [pid, pid === actor ? picks : (['sensor', 'trade'] as SfdModuleId[])]),
      )
    : undefined;
  return {
    ...state,
    rngState: rng,
    starfarersDuel: { ...sfd, sectors, reserveDeck, missionDeck, flight, ...(setupPicks ? { setupPicks } : {}) },
  };
}

interface Stats {
  [key: string]: number;
}

function play(seed: number, startingModules?: SfdModuleId[]): { state: GameState; steps: number; stats: Stats } {
  let s: GameState = newDuel(seed);
  const stats: Stats = {};
  const bump = (k: string) => (stats[k] = (stats[k] ?? 0) + 1);
  let steps = 0;
  while (s.phase !== 'gameOver' && steps < STEP_CAP) {
    steps++;
    const pid = currentPlayerId(s);
    let action: Action | null;
    if (startingModules && s.phase === 'sfdChoice' && (s as StarfarersDuelGame).starfarersDuel.choice?.kind === 'startingModules') {
      action = { type: 'sfdChoose', playerId: pid, modules: startingModules };
    } else {
      action = chooseStarfarersDuelAction(s, pid, fixedDice);
      // Sampled states: the same decision with every hidden field re-dealt.
      if (steps % 7 === 0) {
        const again = chooseStarfarersDuelAction(scrambleHidden(s as StarfarersDuelGame, steps), pid, fixedDice);
        expect(again, `seed ${seed} step ${steps} (${s.phase})`).toEqual(action);
      }
    }
    if (!action) {
      expect(s.phase, `seed ${seed}: null outside the Trade and Build phase`).toBe('main');
      action = { type: 'endTurn', playerId: pid };
    }
    const before = s as StarfarersDuelGame;
    // Any illegal AI move throws here and fails the test.
    s = applyAction(s, action);
    const after = s as StarfarersDuelGame;
    const kind = action.type === 'sfdFlight' ? `flight:${action.step}` : action.type === 'sfdBuild' ? `build:${action.item}` : action.type === 'sfdPirate' ? `pirate:${action.decision}` : action.type === 'sfdChoose' ? `choose:${before.starfarersDuel.choice?.kind}` : action.type;
    bump(kind);
    const lastCombat = after.starfarersDuel.lastCombat ?? null;
    if (action.type === 'sfdPirate' && action.decision === 'fight') {
      bump(lastCombat?.won ? 'fight:won' : 'fight:lost');
    }
  }
  return { state: s, steps, stats };
}

describe('Starfarers Duel — all-AI games', () => {
  it('plays every game to a winner at 10 VP with only legal moves and no peeking at hidden cards', () => {
    const total: Stats = {};
    const lengths: number[] = [];
    const wins: Record<string, number> = {};
    for (let seed = 1; seed <= 16; seed++) {
      // A few games start with the Trade and Sensor modules, so the AI plays those too.
      const { state, steps, stats } = play(seed, seed % 4 === 0 ? ['trade', 'sensor'] : undefined);
      expect(state.phase, `seed ${seed} after ${steps} steps`).toBe('gameOver');
      expect(state.winner, `seed ${seed}`).toBeTruthy();
      expect(calculateVictoryPoints(state, state.winner!, true)).toBeGreaterThanOrEqual(10);
      for (const [k, v] of Object.entries(stats)) total[k] = (total[k] ?? 0) + v;
      lengths.push(stats.endTurn ?? 0);
      const seat = state.playerOrder.indexOf(state.winner!) === 0 ? 'first' : 'second';
      wins[seat] = (wins[seat] ?? 0) + 1;
    }
    if (process.env.DIAG) {
      console.log('turns per game', lengths.join(' '), 'wins', JSON.stringify(wins));
      console.log(JSON.stringify(total, null, 1));
    }
    // Every mechanic shows up across the games.
    for (const k of [
      'choose:startingModules',
      'choose:production',
      'choose:pirateReward',
      'flight:chooseSector',
      'flight:colonize',
      'flight:establishStation',
      'flight:buyResource',
      'flight:sellResource',
      'flight:completeMission',
      'flight:scan',
      'choose:sensor',
      'pirate:pay3Astro',
      'pirate:fight',
      'fight:won',
      'fight:lost',
      'sfdTrade',
      'sfdModuleTrade',
      'build:colonyShip',
      'build:tradeShip',
      'build:module1',
      'build:module2',
      'build:booster1',
      'build:cannon1',
    ]) {
      expect(total[k] ?? 0, k).toBeGreaterThan(0);
    }
  }, 120000);
});
