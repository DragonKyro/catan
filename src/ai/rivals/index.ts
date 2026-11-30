import type { Action, GameState, PlayerId } from '@/game/types';
import { currentPlayerId, getActingPlayerId } from '@/game/helpers';
import { isRivals } from '@/game/modules/rivals/state';
import { viewOf } from './view';
import { answerDecision } from './decisions';
import { endOfTurnAction, mainAction, preRollAction } from './turn';

// Heuristic AI for The Rivals for Catan (2-player card game; Rulebook
// `docs/catan rivals.pdf`). Pure and stateless like the rest of src/ai:
// `chooseRivalsAction(state, playerId, rollDice)` returns the next action
// for whoever `getActingPlayerId` names — a decision at the head of
// `rivals.pending` (which may belong to the player whose turn it isn't),
// the Theme Games' set-up, the roll, the Action phase or the end of the
// turn. It always returns a concrete action when the player owes one (the
// driver's fallback, `endTurn`, isn't legal in a decision), and every move
// it returns has been run through the reducer.
//
// It reads only what the player can see (see view.ts), plus what the rules
// let it look at: a Basic Set stack when choosing starting cards, a stack it
// paid to choose from when exchanging, a Library's stack, the region stack
// with a Scout, the discard pile with Guido / Gustav, and the victim's hand
// when it's the Traitor / Fraternal Feuds picker.

export function chooseRivalsAction(
  state: GameState,
  playerId: PlayerId,
  rollDice: () => [number, number],
): Action | null | undefined {
  if (!isRivals(state)) return undefined;
  if (state.phase === 'gameOver') return null;
  if (playerId !== getActingPlayerId(state)) return null;
  const v = viewOf(state, playerId);

  const head = state.rivals.pending[0];
  if (head) return head.playerId === playerId ? answerDecision(v, head) : null;

  if (playerId !== currentPlayerId(state)) return null;
  switch (state.phase) {
    case 'rollOrPlayKnight':
      return preRollAction(v, rollDice);
    case 'main':
      return mainAction(v);
    case 'rivalsEndOfTurn':
      return endOfTurnAction(v);
    default:
      return { type: 'endTurn', playerId };
  }
}
