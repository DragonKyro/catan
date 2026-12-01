import type { Action, PlayerId, RivalsChooseAction, RivalsLocation, RivalsPending, RivalsPlayCardAction, RivalsThemeSet } from '@/game/types';
import type { RivalsCardDef } from '@/game/modules/rivals/catalogue';
import type { RivalsGame } from '@/game/modules/rivals/state';
import type { RivalsView } from '../view';
import type { Wants } from '../plan';

// A Theme Set's heuristic AI (one file per set under src/ai/rivals/sets/,
// registered in ./index.ts). Every hook reads the game only through the
// `RivalsView` helpers — never the opponent's hand, a draw stack, the region
// stack, the event deck or the RNG (rivals.sim.test.ts scrambles them) —
// and everything it returns must be run through the reducer before use
// (`isLegal` / `firstLegal` in view.ts; the shared code does that for the
// plays and moves returned here). Values are in "resource cards": 1 VP = `VP`
// (value.ts).

export interface RivalsAiPlay {
  action: Action;
  value: number;
}

export interface RivalsSetAi {
  set: RivalsThemeSet;
  // What a placed card does for us beyond its symbols (VP, strength,
  // commerce… are counted already) — the `abilityValue` of value.ts.
  cardValue?: Record<string, (v: RivalsView, def: RivalsCardDef) => number>;
  // What a location is worth for a card (beside its regions, …), added to
  // the generic site value.
  locationValue?: Record<string, (v: RivalsView, def: RivalsCardDef, loc: RivalsLocation) => number>;
  // What holding an action card is worth (default 0.3).
  actionValue?: Record<string, (v: RivalsView) => number>;
  // An action card worth playing now: the plays (with their parameters)
  // and what each is worth; those worth 1+ are tried, best first.
  actionPlays?: Record<string, (v: RivalsView, wants: Wants, base: RivalsPlayCardAction) => RivalsAiPlay[]>;
  // Answers to the set's decisions (keyed like the engine's: the pending
  // kind, or a `{ kind: 'set' }` decision's handler), best first.
  decisions?: Record<string, (v: RivalsView, head: RivalsPending) => RivalsChooseAction[]>;
  // Other Action-phase moves (card abilities, the set's own moves): tried
  // after the action cards, those worth 1+, best first.
  mainMoves?: (v: RivalsView, wants: Wants) => RivalsAiPlay[];
  // A move before rolling the dice (null = none).
  preRoll?: (v: RivalsView) => Action | null;
  // Age of Darkness: a move at the end of the turn, after replenishing and
  // the usual exchange (Odin's Fountain's second exchange); null = none.
  endOfTurn?: (v: RivalsView) => Action | null;
  // Age of Darkness: what the rules let `actor` look at right now because
  // of this set (a stack chosen to pick from, the opponent's hand, the
  // discard pile, face-up top cards) — the sim tests keep these when they
  // scramble the hidden fields.
  mayLook?: (state: RivalsGame, actor: PlayerId) => RivalsLooks | null;
}

export interface RivalsLooks {
  oppHand?: boolean;
  // Draw stacks the actor may look through (whole), and stacks whose top card lies face up.
  stacks?: string[];
  tops?: string[];
  discardPile?: boolean;
}
