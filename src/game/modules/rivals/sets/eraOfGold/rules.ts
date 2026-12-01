import type { PlayerId, RivalsResource } from '../../../../types';
import { RIVALS_RESOURCES } from '../../../../types';
import { demandFromOpponent, enqueue, gainEach, resourceChoice, sendPlacedCardAway, transfer, unitsOf } from '../../core';
import {
  countPrincipalityCard,
  gainRivalsResource,
  hasPrincipalityCard,
  isRivalsUnit,
  largestRegionRoom,
  opponentOf,
  ownCards,
  patchPrincipality,
  patchRivals,
  rivalsResourcesOf,
  type RivalsGame,
} from '../../state';
import type { RivalsSetRules } from '../rulesTypes';

// The Era of Gold's card effects and event (Rulebook pp. 21-22). The Gold
// Cache needs no rule here: it's a region expansion that stores gold
// (cards.ts `storage`), placed by the engine's generic placement.

export const ERA_OF_GOLD_RULES: RivalsSetRules = {
  set: 'eraOfGold',
  actions: {
    brigands: {
      // 1-3 of one type, no more than fits in one of your regions.
      play: ({ state, playerId, opponentId, action }) => {
        const type = action.resources?.[0];
        const count = action.count ?? 1;
        if (!type) throw new Error('Choose the resource you demand');
        if (count < 1 || count > 3) throw new Error('Demand 1, 2 or 3');
        if (count > largestRegionRoom(state.rivals.principalities[playerId]!, type)) {
          throw new Error('You may not demand more than you can store in 1 of your regions');
        }
        return transfer(state, opponentId, playerId, Array<RivalsResource>(count).fill(type))[0];
      },
    },
    gudrun: {
      requirement: (state, pid) => {
        const opp = state.rivals.principalities[opponentOf(state, pid)]!;
        return countPrincipalityCard(state.rivals.principalities[pid]!, 'pirateShip') > 0 && rivalsResourcesOf(opp).gold > 0
          ? null
          : 'Requires a Pirate Ship and an opponent with gold';
      },
      play: ({ state, playerId, opponentId, action, before }) => {
        const ships = countPrincipalityCard(before.rivals.principalities[playerId]!, 'pirateShip');
        const count = action.count ?? 2 * ships;
        if (count < 1 || count > 2 * ships) throw new Error('Up to 2 gold per Pirate Ship');
        return transfer(state, opponentId, playerId, Array<RivalsResource>(count).fill('gold'))[0];
      },
    },
    merchant: {
      requirement: (state, pid) => opponentHasResources(state, pid),
      play: ({ state, playerId, opponentId, action }) =>
        demandFromOpponent(state, playerId, opponentId, action.resources ?? [], 2, action.giveResources?.[0], true),
    },
    tradeMaster: {
      requirement: (state, pid) => opponentHasResources(state, pid),
      play: ({ state, playerId, opponentId, action }) => demandFromOpponent(state, playerId, opponentId, action.resources ?? [], 2),
    },
    reiner: {
      beforeRoll: true,
      play: ({ state }) => patchRivals(state, (r) => ({ ...r, forcedCelebration: true })),
    },
  },
  builds: {
    // The opponent sinks one trade ship of their choice.
    pirateShip: {
      onBuild: ({ state, opponentId }) => {
        const ships = unitsOf(state.rivals.principalities[opponentId]!, (x) => x.def.kind === 'unitTradeShip');
        if (ships.length === 1) return sendPlacedCardAway(state, opponentId, ships[0]!, 'discard', true);
        if (ships.length > 1) {
          return enqueue(state, [{ kind: 'loseCard', playerId: opponentId, reason: 'pirateShip', options: ships, toDiscard: true }]);
        }
        return state;
      },
    },
    stapleHouse: {
      validate: ({ action }) => {
        if (action.resources && action.resources.length !== 2) throw new Error('Choose 2 resources');
      },
      onBuild: ({ state, playerId, action }) => gainEach(state, playerId, action.resources?.slice(0, 2) ?? ['ore', 'wheat']),
    },
  },
  events: {
    giftForThePrince: {
      resolve: (state) => {
        let next = state;
        for (const pid of next.playerOrder) {
          const n = ownCards(next.rivals.principalities[pid]!).filter((x) => isRivalsUnit(x.def) && (x.def.strength ?? 0) >= 1).length;
          if (n > 0) next = patchPrincipality(next, pid, (pr) => gainRivalsResource(pr, 'gold', n)[0]);
        }
        return next;
      },
    },
  },
  hooks: {
    // Moneylender: with the Trade Advantage, the Trade event takes up to 2.
    tradeEvent: (state, holder) => {
      if (!hasPrincipalityCard(state.rivals.principalities[holder]!, 'moneylender')) return undefined;
      // The Era of Sages' Courthouse lets the victim choose instead (its hook counts the Moneylender's 2).
      if (hasPrincipalityCard(state.rivals.principalities[opponentOf(state, holder)]!, 'courthouse')) return undefined;
      return resourceChoice(state, holder, 'moneylender', 2, { fromPlayer: opponentOf(state, holder), min: 0 });
    },
  },
};

export function opponentHasResources(state: RivalsGame, pid: PlayerId): string | null {
  const have = rivalsResourcesOf(state.rivals.principalities[opponentOf(state, pid)]!);
  return RIVALS_RESOURCES.reduce((s, r) => s + have[r], 0) > 0 ? null : 'Your opponent has no resources';
}
