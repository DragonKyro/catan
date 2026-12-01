import type { PlayerId, Resource, StarfarersState } from '../../types';
import { buildStarfarersState } from './setup';

// Catan: Starfarers 3-6 players (and the New Encounters scenarios): the
// board, the face-down discs, the reserve pile, the encounter deck, the
// motherships and the beginner set-up's starting pieces (setup.ts).
// `colors` (seat → app colour) lets seats take the beginner slot of their
// own colour.
export function initialStarfarersState(
  scenarioId: string | undefined,
  playerIds: PlayerId[],
  rngState: number,
  colors: Partial<Record<PlayerId, string>> = {},
): [StarfarersState, Record<PlayerId, Record<Resource, number>>, number] {
  return buildStarfarersState(scenarioId, playerIds, rngState, colors);
}

// Catan: Starfarers Duel (2-Player Starship Game): its set-up lives in duelSetup.ts.
export { initialStarfarersDuelState } from './duelSetup';
