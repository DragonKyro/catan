// Catan: Starfarers' code the engine reaches through `ruleSet('starfarers')`
// (src/game/ruleSets.ts): its own chunk, loaded when a Starfarers game (or
// the Duel) is created or replayed. The menus read constants.ts instead.

export { starfarersModule } from './index';
export { initialStarfarersDuelState, initialStarfarersState } from './init';
export { calculateStarfarersDuelVp, calculateStarfarersVp } from './state';
