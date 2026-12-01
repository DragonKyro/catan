import type { Action, EndTurnAction, GameState, RollDiceAction } from '../../types';
import type { RuleModule } from '../types';
import { STARFARERS_EXPANSION_ID } from './constants';
import { isStarfarers, isStarfarersDuel } from './state';
import { sfSupplyRate } from './queries';
import { applyNextModuleHandler } from '../../engine';
import {
  handleSfdBuild,
  handleSfdChoose,
  handleSfdEndTurn,
  handleSfdFlight,
  handleSfdModuleTrade,
  handleSfdPirate,
  handleSfdRollDice,
  handleSfdTrade
} from './duel';
import {
  handleSfBankTrade,
  handleSfBuild,
  handleSfDecide,
  handleSfDiscard,
  handleSfEndTurn,
  handleSfEstablish,
  handleSfMission,
  handleSfMoveShip,
  handleSfResolveEncounter,
  handleSfRollDice,
  handleSfSetup,
  handleSfSteal,
  handleSfTravelers,
  sfDerive,
} from './rules';

// The Starfarers game (3-6 players, rules.ts) and the Duel (2 players,
// duel.ts) share the roll and the end of the turn.
function rollDice(state: GameState, action: RollDiceAction): GameState {
  if (isStarfarersDuel(state)) return handleSfdRollDice(state, action);
  return handleSfRollDice(state, action);
}

// Supply trades, discards and the 7's draw are Starfarers' own; any other
// game (the Duel) hands them on to the next module.
function onlyStarfarers<A extends Action>(handler: (s: GameState, a: A) => GameState) {
  return (state: GameState, action: A): GameState =>
    isStarfarers(state) ? handler(state, action) : applyNextModuleHandler(state, action, STARFARERS_EXPANSION_ID);
}

function endTurn(state: GameState, action: EndTurnAction): GameState {
  if (isStarfarersDuel(state)) return handleSfdEndTurn(state, action);
  return handleSfEndTurn(state, action);
}

// Base-game actions Starfarers has no use for (no roads, settlements, cities,
// development cards or robber). Player trades, the roll, discards and the
// end of the turn go through.
const SF_BLOCKED_ACTIONS = new Set<Action['type']>([
  'buildRoad',
  'buildSettlement',
  'buildCity',
  'buyDevCard',
  'playKnight',
  'playRoadBuilding',
  'playYearOfPlenty',
  'playMonopoly',
  'moveRobber',
  'placeInitialSettlement',
  'placeInitialRoad',
]);

function validateAction(state: GameState, action: Action): string | null {
  if (!isStarfarers(state)) return null;
  if (SF_BLOCKED_ACTIONS.has(action.type)) return `Catan: Starfarers has no ${action.type}`;
  // 5-6 set-up: only the set-up placements.
  if (state.phase === 'sfSetup' && action.type !== 'sfSetup') return 'Place your starting pieces first';
  return null;
}

export const starfarersModule: RuleModule = {
  id: STARFARERS_EXPANSION_ID,
  name: 'Catan: Starfarers',
  handlers: {
    rollDice: rollDice as never,
    bankTrade: onlyStarfarers(handleSfBankTrade) as never,
    discard: onlyStarfarers(handleSfDiscard) as never,
    stealResource: onlyStarfarers(handleSfSteal) as never,
    sfBuild: handleSfBuild as never,
    sfMoveShip: handleSfMoveShip as never,
    sfEstablish: handleSfEstablish as never,
    sfResolveEncounter: handleSfResolveEncounter as never,
    sfDecide: handleSfDecide as never,
    sfSetup: handleSfSetup as never,
    sfTravelers: handleSfTravelers as never,
    sfMission: handleSfMission as never,
    sfdFlight: handleSfdFlight as never,
    sfdPirate: handleSfdPirate as never,
    sfdBuild: handleSfdBuild as never,
    sfdTrade: handleSfdTrade as never,
    sfdChoose: handleSfdChoose as never,
    sfdModuleTrade: handleSfdModuleTrade as never,
    endTurn: endTurn as never,
  },
  validators: { action: validateAction },
  derive: sfDerive,
  // Supply trades: 3:1, Goods 2:1, a friendship card's 2:1 (the shared trade
  // dialog reads this through getBankTradeRate).
  bankTradeRate: (state, playerId, give) => (isStarfarers(state) ? sfSupplyRate(state.starfarers, playerId, give) : undefined),
};
