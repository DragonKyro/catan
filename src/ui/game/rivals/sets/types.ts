import type { ComponentType } from 'react';
import type { PlayerId, RivalsLocation, RivalsPending, RivalsPlayCardAction, RivalsUseCardAction, RivalsThemeSet } from '@/game/types';
import type { RivalsCardDef } from '@/game/modules/rivals/catalogue';
import type { RivalsGame } from '@/game/modules/rivals/state';

// A Theme Set's UI pieces (one file per set under src/ui/game/rivals/sets/,
// registered in ./index.ts). The shared screens look them up by card id /
// decision handler, so a set's cards get their forms, prompts and board
// pieces without touching the shared components. Controls render only on
// the deciding seat's device (the shared components gate with
// `useRivalsCanAct`); never show hidden cards unless the rules let the
// player look.

// Extra fields in the "Play / Build <card>" prompt: report the action
// fields they fill in (`patch`) and what's still missing (null = ready).
export interface RivalsComposerFieldsProps {
  game: RivalsGame;
  pid: PlayerId;
  def: RivalsCardDef;
  fromFaceUp: boolean;
  onChange: (patch: Partial<RivalsPlayCardAction>, missing: string | null) => void;
}

// The fields of a "Use <card>" prompt (a placed card's ability).
export interface RivalsAbilityFieldsProps {
  game: RivalsGame;
  pid: PlayerId;
  def: RivalsCardDef;
  location: RivalsLocation;
  onChange: (patch: Partial<RivalsUseCardAction>, missing: string | null) => void;
}

export interface RivalsDecisionProps {
  game: RivalsGame;
  head: RivalsPending;
}

export interface RivalsSetUi {
  set: RivalsThemeSet;
  composerFields?: Record<string, ComponentType<RivalsComposerFieldsProps>>;
  abilityFields?: Record<string, ComponentType<RivalsAbilityFieldsProps>>;
  // Prompts for the set's decisions (keyed like the engine: the pending
  // kind, or a `{ kind: 'set' }` decision's handler) and their one-line
  // summaries for the status bar ("choosing …").
  decisions?: Record<string, ComponentType<RivalsDecisionProps>>;
  decisionSummary?: Record<string, (head: RivalsPending) => string>;
  // Drawn beside a principality (the Era of Explorers' sea area, a set's
  // counters…), for both players.
  principalityExtras?: ComponentType<{ game: RivalsGame; owner: PlayerId; viewer: PlayerId | null }>;
  // Extra Action-phase buttons for the acting seat (the set's own moves).
  actionBarExtras?: ComponentType<{ game: RivalsGame; pid: PlayerId }>;
}
