import type {
  PlayerId,
  RivalsLocation,
  RivalsPending,
  RivalsPlayCardAction,
  RivalsPrincipality,
  RivalsRegion,
} from '../../../../types';
import { RIVALS_RESOURCES } from '../../../../types';
import { RIVALS_CARDS, placementOf } from '../../catalogue';
import {
  compact,
  buildingsOf,
  enqueue,
  eventImmunityDecision,
  gainEach,
  holds,
  inTurnOrder,
  resourceChoice,
} from '../../core';
import {
  cardAtLocation,
  hasPrincipalityCard,
  isRivalsBuilding,
  isSiteLocation,
  opponentOf,
  ownCards,
  patchPrincipality,
  patchRivals,
  payRivalsResources,
  regionsBesideLocation,
  rivalsCardQuery,
  rivalsResourcesOf,
  tradeShipCount,
  type RivalsGame,
} from '../../state';
import type { RivalsSetRules } from '../rulesTypes';

// The Basic Set's card effects and event cards (Rulebook pp. 8-14, 18-20).

// ---------------------------------------------------------------------------
// Relocation (p. 18): swap 2 of your regions (with what they store, and
// their region expansions) or 2 of your expansion cards of one kind (2 on
// building sites, 2 region expansions or 2 road complements); the placement
// rules still apply.
// ---------------------------------------------------------------------------

function placementStillLegal(p: RivalsPrincipality, loc: RivalsLocation): boolean {
  const placed = cardAtLocation(p, loc);
  const def = placed ? RIVALS_CARDS[placed.cardId] : undefined;
  if (!def) return true;
  if (!isSiteLocation(loc) && loc.at === 'region') {
    const reg = (loc.row === 'top' ? p.topRegions : p.bottomRegions)[loc.index];
    if (def.regionType && reg?.resource !== def.regionType) return false;
  }
  if (!def.canPlaceAt) return true;
  const q = rivalsCardQuery(p);
  return def.canPlaceAt({ host: q, builder: q }, loc);
}

export function applyRelocation(state: RivalsGame, pid: PlayerId, action: RivalsPlayCardAction): RivalsGame {
  if (action.swapRegions) {
    const [a, b] = action.swapRegions;
    return patchPrincipality(state, pid, (pr) => {
      const rows = { top: [...pr.topRegions], bottom: [...pr.bottomRegions] };
      const ra = rows[a.row][a.index];
      const rb = rows[b.row][b.index];
      if (!ra || !rb || ra === rb) throw new Error('Pick 2 of your regions');
      rows[a.row][a.index] = rb;
      rows[b.row][b.index] = ra;
      const next = { ...pr, topRegions: rows.top, bottomRegions: rows.bottom };
      for (const at of [a, b]) {
        if (rows[at.row][at.index]!.expansion && !placementStillLegal(next, { at: 'region', row: at.row, index: at.index })) {
          throw new Error('A region expansion there would break its placement rules');
        }
      }
      return next;
    });
  }
  const s1 = action.targetSlot;
  const s2 = action.secondSlot;
  if (!s1 || !s2) throw new Error('Pick 2 of your regions or 2 of your expansion cards');
  if (isSiteLocation(s1) && isSiteLocation(s2)) {
    if (s1.settlementIndex === s2.settlementIndex && s1.slot === s2.slot) throw new Error('Pick 2 of your regions or 2 of your expansion cards');
    return patchPrincipality(state, pid, (pr) => {
      const c1 = pr.settlements[s1.settlementIndex]?.slots[s1.slot];
      const c2 = pr.settlements[s2.settlementIndex]?.slots[s2.slot];
      if (!c1 || !c2 || c1.owner !== undefined || c2.owner !== undefined) throw new Error('Pick 2 of your expansion cards');
      for (const [card, to] of [[c1, s2], [c2, s1]] as const) {
        const def = RIVALS_CARDS[card.cardId];
        if (def && placementOf(def) === 'city' && !pr.settlements[to.settlementIndex]!.isCity) {
          throw new Error('A city expansion must stay next to a city');
        }
      }
      const settlements = pr.settlements.map((s) => ({ ...s, slots: { ...s.slots } }));
      settlements[s1.settlementIndex]!.slots[s1.slot] = c2;
      settlements[s2.settlementIndex]!.slots[s2.slot] = c1;
      const next = { ...pr, settlements };
      if (!placementStillLegal(next, s1) || !placementStillLegal(next, s2)) throw new Error('That swap breaks a placement rule');
      return next;
    });
  }
  if (isSiteLocation(s1) || isSiteLocation(s2) || s1.at !== s2.at || (s1.at !== 'region' && s1.at !== 'road')) {
    throw new Error('Swap 2 expansion cards of the same kind');
  }
  return patchPrincipality(state, pid, (pr) => {
    const c1 = cardAtLocation(pr, s1);
    const c2 = cardAtLocation(pr, s2);
    if (!c1 || !c2 || c1 === c2 || c1.owner !== undefined || c2.owner !== undefined) throw new Error('Pick 2 of your expansion cards');
    let next: RivalsPrincipality;
    if (s1.at === 'region' && s2.at === 'region') {
      const rows = { top: [...pr.topRegions], bottom: [...pr.bottomRegions] };
      rows[s1.row][s1.index] = { ...rows[s1.row][s1.index]!, expansion: c2 };
      rows[s2.row][s2.index] = { ...rows[s2.row][s2.index]!, expansion: c1 };
      next = { ...pr, topRegions: rows.top, bottomRegions: rows.bottom };
    } else if (s1.at === 'road' && s2.at === 'road') {
      next = { ...pr, roadCards: { ...pr.roadCards, [s1.index]: c2, [s2.index]: c1 } };
    } else {
      throw new Error('Swap 2 expansion cards of the same kind');
    }
    if (!placementStillLegal(next, s1) || !placementStillLegal(next, s2)) throw new Error('That swap breaks a placement rule');
    return next;
  });
}

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------

// Feud (p. 20): the Strength Advantage holder names 3 of the opponent's
// buildings (all of them when there are 3 or fewer); the opponent loses one.
export function feudDecision(state: RivalsGame, holder: PlayerId, victimId: PlayerId): RivalsPending | null {
  const buildings = buildingsOf(state.rivals.principalities[victimId]!);
  if (buildings.length === 0) return null;
  if (buildings.length <= 3) return { kind: 'loseCard', playerId: victimId, reason: 'feud', options: buildings };
  return { kind: 'feudSelect', playerId: holder, victimId };
}

export function fraternalFeudsDecision(state: RivalsGame, holder: PlayerId, victimId: PlayerId): RivalsPending | null {
  if (state.rivals.principalities[victimId]!.hand.length === 0) return null;
  return { kind: 'handPick', playerId: holder, victimId, reason: 'fraternalFeuds' };
}

// Feud / Fraternal Feuds hit the opponent of the Strength Advantage holder
// (who may escape with Sebastian).
function strengthEvent(eventId: 'feud' | 'fraternalFeuds') {
  const decide = eventId === 'feud' ? feudDecision : fraternalFeudsDecision;
  return {
    resolve: (state: RivalsGame) => {
      const holder = state.rivals.strengthHolder;
      if (!holder) return state;
      const victimId = opponentOf(state, holder);
      const escape = eventImmunityDecision(state, victimId, eventId);
      if (escape) return enqueue(state, [escape]);
      return enqueue(state, compact([decide(state, holder, victimId)]));
    },
    decisionFor: (state: RivalsGame, pid: PlayerId) => {
      const holder = state.rivals.strengthHolder;
      return holder && holder !== pid ? decide(state, holder, pid) : null;
    },
  };
}

// Year of Plenty: each region gains 1 per card beside it that says so
// (Storehouse, Abbey), as storage allows.
function yearOfPlenty(state: RivalsGame): RivalsGame {
  let next = state;
  for (const pid of next.playerOrder) {
    next = patchPrincipality(next, pid, (p) => {
      const top = new Map<number, number>();
      const bottom = new Map<number, number>();
      for (const x of ownCards(p)) {
        if (!x.def.yearOfPlentyBonus) continue;
        const beside = regionsBesideLocation(p, x.loc);
        for (const { row, index } of beside) {
          const map = row === 'top' ? top : bottom;
          map.set(index, (map.get(index) ?? 0) + 1);
        }
      }
      const grow = (regs: RivalsRegion[], map: Map<number, number>) =>
        regs.map((reg, idx) => ({ ...reg, stored: Math.min(3, reg.stored + (map.get(idx) ?? 0)) }));
      return { ...p, topRegions: grow(p.topRegions, top), bottomRegions: grow(p.bottomRegions, bottom) };
    });
  }
  return next;
}

export const BASIC_RULES: RivalsSetRules = {
  set: 'basic',
  actions: {
    brigitta: {
      beforeRoll: true,
      play: ({ state, action }) => {
        if (!action.die || action.die < 1 || action.die > 6) throw new Error('Choose the production die result (1-6)');
        return patchRivals(state, (r) => ({ ...r, forcedProductionDie: action.die }));
      },
    },
    goldsmith: {
      requirement: (state, pid) => (rivalsResourcesOf(state.rivals.principalities[pid]!).gold >= 3 ? null : 'Requires 3 gold'),
      play: ({ state, playerId, action }) => {
        const picks = action.resources ?? [];
        if (picks.length !== 2) throw new Error('Choose 2 resources');
        const next = patchPrincipality(state, playerId, (pr) => payRivalsResources(pr, { gold: 3 }));
        return gainEach(next, playerId, picks);
      },
    },
    merchantCaravan: {
      requirement: (state, pid) => {
        const have = rivalsResourcesOf(state.rivals.principalities[pid]!);
        return RIVALS_RESOURCES.reduce((s, r) => s + have[r], 0) >= 2 ? null : 'Requires 2 resources';
      },
      play: ({ before, state, playerId, action }) => {
        const give = action.giveResources ?? [];
        const take = action.resources ?? [];
        if (give.length !== 2 || take.length !== 2) throw new Error('Discard exactly 2 resources and take 2');
        if (!holds(rivalsResourcesOf(before.rivals.principalities[playerId]!), give)) throw new Error('You do not have those resources');
        let next = state;
        for (const g of give) next = patchPrincipality(next, playerId, (pr) => payRivalsResources(pr, { [g]: 1 }));
        return gainEach(next, playerId, take);
      },
    },
    relocation: {
      play: ({ state, playerId, action }) => applyRelocation(state, playerId, action),
    },
    scout: {
      requirement: () => 'Play the Scout when you build a settlement',
      play: ({ state }) => state,
    },
  },
  events: {
    invention: {
      // 1 resource of choice per building with a progress point, at most 2.
      resolve: (state) =>
        enqueue(
          state,
          compact(
            inTurnOrder(state).map((pid) => {
              const n = ownCards(state.rivals.principalities[pid]!).filter((x) => isRivalsBuilding(x.def) && (x.def.progress ?? 0) > 0).length;
              return n > 0 ? resourceChoice(state, pid, 'invention', Math.min(2, n)) : null;
            }),
          ),
        ),
    },
    yearOfPlenty: { resolve: yearOfPlenty },
    tradeShipsRace: {
      resolve: (state) => {
        const order = inTurnOrder(state);
        const ships = Object.fromEntries(order.map((pid) => [pid, tradeShipCount(state.rivals.principalities[pid]!)]));
        const best = Math.max(...Object.values(ships));
        if (best <= 0) return state;
        return enqueue(state, compact(order.filter((pid) => ships[pid] === best).map((pid) => resourceChoice(state, pid, 'tradeShipsRace', 1))));
      },
    },
    travelingMerchant: {
      resolve: (state) =>
        enqueue(state, compact(inTurnOrder(state).map((pid) => resourceChoice(state, pid, 'travelingMerchant', 2, { min: 0, goldEach: true })))),
    },
    feud: strengthEvent('feud'),
    fraternalFeuds: strengthEvent('fraternalFeuds'),
  },
  hooks: {
    // Marketplace: the number appears on more of your opponent's regions
    // than yours → 1 resource of a type their matching regions produce.
    afterProduction: (state, die) => {
      const choices: RivalsPending[] = [];
      for (const pid of inTurnOrder(state)) {
        const me = state.rivals.principalities[pid]!;
        if (!hasPrincipalityCard(me, 'marketplace')) continue;
        const opp = state.rivals.principalities[opponentOf(state, pid)]!;
        const mine = [...me.topRegions, ...me.bottomRegions].filter((r) => r.die === die).length;
        const theirs = [...opp.topRegions, ...opp.bottomRegions].filter((r) => r.die === die);
        if (theirs.length <= mine) continue;
        const allowed = [...new Set(theirs.map((r) => r.resource))];
        const c = resourceChoice(state, pid, 'marketplace', 1, { allowed });
        if (c) choices.push(c);
      }
      return enqueue(state, choices);
    },
  },
};
