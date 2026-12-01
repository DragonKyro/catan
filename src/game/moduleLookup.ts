import type { GameState } from './types';
import type { RuleModule } from './modules/types';

// The active rule modules for a state, for low-level action helpers that
// can't import engine.ts: engine.ts imports every module and the modules
// import those helpers, so the cycle would leave a module's handler table
// holding `undefined` whenever the helper's file happens to load first.
// engine.ts registers `getActiveModules` here as it loads; until then
// (nothing has applied an action yet) the list is empty and the helpers
// fall back to the plain rules.
let lookup: (state: GameState) => RuleModule[] = () => [];

export function registerActiveModules(fn: (state: GameState) => RuleModule[]): void {
  lookup = fn;
}

export function activeModulesFor(state: GameState): RuleModule[] {
  return lookup(state);
}
