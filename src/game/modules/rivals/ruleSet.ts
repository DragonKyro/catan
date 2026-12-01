// The Rivals for Catan's code the engine reaches through `ruleSet('rivals')`
// (src/game/ruleSets.ts): its own chunk, loaded when a Rivals game is created
// or replayed. The menus read meta.ts instead.

export { rivalsModule } from './index';
export { initialRivalsState } from './init';
export { calculateRivalsVp, syncPlayerFromPrincipality } from './state';
