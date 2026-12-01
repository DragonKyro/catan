// Test-only: seeded all-heuristic-AI Rivals for Catan games with counters
// for every mechanic. Not imported by production code.
import type { Action, GameState, PlayerId, RivalsScenarioId } from '@/game/types';
import { createGame } from '@/game/createGame';
import { applyAction } from '@/game/engine';
import { getActingPlayerId } from '@/game/helpers';
import { calculateVictoryPoints } from '@/game/scoring/points';
import { RIVALS_CARDS, RIVALS_EXPANSION_ID } from '@/game/modules/rivals/catalogue';
import type { RivalsGame } from '@/game/modules/rivals/state';
import { chooseAction } from '@/ai';

export interface RivalsSimStats {
  steps: number;
  turns: number;
  roads: number;
  settlements: number;
  cities: number;
  scouts: number;
  // Cards played / built, by card id.
  played: Record<string, number>;
  fromFaceUp: number;
  removed: number;
  trades: Record<string, number>;
  draws: number;
  discards: number;
  exchangesBlind: number;
  exchangesPicked: number;
  decisions: Record<string, number>;
  riotsPaid: number;
  sebastianUsed: number;
  brigittaPlays: number;
  reinerPlays: number;
  eventCards: Record<string, number>;
  strengthTokenTurns: number;
  tradeTokenTurns: number;
}

export interface RivalsSimResult {
  final: RivalsGame;
  stats: RivalsSimStats;
  vp: Record<PlayerId, number>;
}

export function emptyRivalsStats(): RivalsSimStats {
  return {
    steps: 0,
    turns: 0,
    roads: 0,
    settlements: 0,
    cities: 0,
    scouts: 0,
    played: {},
    fromFaceUp: 0,
    removed: 0,
    trades: {},
    draws: 0,
    discards: 0,
    exchangesBlind: 0,
    exchangesPicked: 0,
    decisions: {},
    riotsPaid: 0,
    sebastianUsed: 0,
    brigittaPlays: 0,
    reinerPlays: 0,
    eventCards: {},
    strengthTokenTurns: 0,
    tradeTokenTurns: 0,
  };
}

export function rivalsSimGame(scenarioId: RivalsScenarioId, seed: number): RivalsGame {
  return createGame({
    playerNames: ['Red', 'Blue'],
    playerTypes: ['ai', 'ai'],
    seed,
    settings: { expansions: [RIVALS_EXPANSION_ID], rivalsScenarioId: scenarioId },
  }) as RivalsGame;
}

const bump = (m: Record<string, number>, k: string) => {
  m[k] = (m[k] ?? 0) + 1;
};

function record(stats: RivalsSimStats, before: RivalsGame, action: Action, after: RivalsGame): void {
  switch (action.type) {
    case 'rivalsBuildCenter':
      if (action.kind === 'road') stats.roads++;
      if (action.kind === 'settlement') stats.settlements++;
      if (action.kind === 'city') stats.cities++;
      if (action.scoutPicks) stats.scouts++;
      break;
    case 'rivalsPlayCard':
      bump(stats.played, action.cardId);
      if (action.fromFaceUp) stats.fromFaceUp++;
      if (action.cardId === 'brigitta') stats.brigittaPlays++;
      if (action.cardId === 'reiner') stats.reinerPlays++;
      break;
    case 'rivalsRemoveCard':
      stats.removed++;
      break;
    case 'rivalsTrade':
      bump(stats.trades, action.mode);
      break;
    case 'rivalsReplenish':
      if (action.discardHandIndex !== undefined) stats.discards++;
      else stats.draws++;
      break;
    case 'rivalsExchange':
      if (action.pickIndex !== undefined) stats.exchangesPicked++;
      else stats.exchangesBlind++;
      break;
    case 'rivalsChoose': {
      const head = before.rivals.pending[0]!;
      bump(stats.decisions, head.kind === 'resources' ? `resources:${head.reason}` : head.kind === 'loseCard' ? `loseCard:${head.reason}` : head.kind);
      if (head.kind === 'loseCard' && action.payGold) stats.riotsPaid++;
      if (head.kind === 'sebastian' && action.use) stats.sebastianUsed++;
      break;
    }
    case 'rollDice': {
      const card = after.rivals.lastEventCard;
      if (after.rivals.eventDie === 'eventCard' && card) bump(stats.eventCards, card);
      break;
    }
    case 'endTurn':
      if (before.phase === 'rivalsEndOfTurn') {
        stats.turns++;
        if (after.rivals.strengthHolder) stats.strengthTokenTurns++;
        if (after.rivals.tradeHolder) stats.tradeTokenTurns++;
      }
      break;
    default:
      break;
  }
}

// Play a game to the end with the heuristic on both seats. `onState` sees
// every state before the acting player's move. Throws on an AI move the
// engine refuses or a missing move.
export function simulateRivals(
  scenarioId: RivalsScenarioId,
  seed: number,
  maxSteps = 6000,
  onState?: (state: RivalsGame, actor: PlayerId) => void,
): RivalsSimResult {
  let s: RivalsGame = rivalsSimGame(scenarioId, seed);
  const stats = emptyRivalsStats();
  while (s.phase !== 'gameOver' && stats.steps < maxSteps) {
    stats.steps++;
    const actor = getActingPlayerId(s);
    onState?.(s, actor);
    const action = chooseAction(s, actor);
    if (!action) throw new Error(`No AI move for ${actor} in phase ${s.phase} (step ${stats.steps})`);
    let next: GameState;
    try {
      next = applyAction(s, action);
    } catch (e) {
      throw new Error(`Illegal AI move at step ${stats.steps} (${s.phase}): ${JSON.stringify(action)} — ${(e as Error).message}`);
    }
    record(stats, s, action, next as RivalsGame);
    s = next as RivalsGame;
  }
  const vp: Record<PlayerId, number> = {};
  for (const pid of s.playerOrder) vp[pid] = calculateVictoryPoints(s, pid, true);
  return { final: s, stats, vp };
}

export function cardName(id: string): string {
  return RIVALS_CARDS[id]?.name ?? id;
}
