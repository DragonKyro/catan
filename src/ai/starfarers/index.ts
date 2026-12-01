import type { Action, GameState, PlayerId } from '@/game/types';
import { isStarfarers, isStarfarersDuel } from '@/game/modules/starfarers/state';
import { chooseStarfarersDuelAction } from './duel';
import { chooseStarfarersGameAction } from './game';

// Catan: Starfarers AIs: the 3-6 player game (game.ts) and the Duel (duel.ts).
// `undefined` = not a Starfarers game (the caller falls through).
export function chooseStarfarersAction(
  state: GameState,
  playerId: PlayerId,
  rollDice: () => [number, number],
): Action | null | undefined {
  if (isStarfarersDuel(state)) return chooseStarfarersDuelAction(state, playerId, rollDice);
  if (!isStarfarers(state)) return undefined;
  return chooseStarfarersGameAction(state, playerId, rollDice);
}
