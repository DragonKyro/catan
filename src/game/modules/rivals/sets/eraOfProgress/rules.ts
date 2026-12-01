import type { RivalsPending, RivalsRegion } from '../../../../types';
import { calculateVictoryPoints } from '../../../../scoring/points';
import { RIVALS_CARDS } from '../../catalogue';
import { enqueue, inTurnOrder, resourceChoice } from '../../core';
import {
  countPrincipalityCard,
  gainRivalsResource,
  hasPrincipalityCard,
  opponentOf,
  patchPrincipality,
  patchRivals,
} from '../../state';
import type { RivalsActionCardRules, RivalsSetRules } from '../rulesTypes';

// The Era of Progress's card effects and event (Rulebook pp. 25-27). The
// Town Hall (placed on a Parish Hall, free card choice when exchanging) and
// the Building Crane (a discount) are passive: cards.ts.

// Guido / Gustav: requires the Town Hall / Library or fewer VP; take 1 card
// from the discard pile (it may be played at once).
function discardPileCard(building: 'townHall' | 'library'): RivalsActionCardRules {
  return {
    requirement: (state, pid) => {
      const oppId = opponentOf(state, pid);
      if (!hasPrincipalityCard(state.rivals.principalities[pid]!, building) && calculateVictoryPoints(state, pid, true) >= calculateVictoryPoints(state, oppId, true)) {
        return `Requires ${RIVALS_CARDS[building]!.name} or fewer victory points than your opponent`;
      }
      return state.rivals.discardPile.length > 0 ? null : 'The discard pile is empty';
    },
    play: ({ before, state, playerId, action, ref }) => {
      const pileBefore = before.rivals.discardPile;
      const i = action.discardIndex ?? pileBefore.length - 1;
      const card = pileBefore[i];
      if (!card) throw new Error('Choose a card from the discard pile');
      const next = patchRivals(state, (r) => ({ ...r, discardPile: [...pileBefore.filter((_, k) => k !== i), ref] }));
      return patchPrincipality(next, playerId, (pr) => ({ ...pr, hand: [...pr.hand, card] }));
    },
  };
}

export const ERA_OF_PROGRESS_RULES: RivalsSetRules = {
  set: 'eraOfProgress',
  actions: {
    // Once more 1 resource from each region with this turn's number (no boosters).
    benjamin: {
      play: ({ state, playerId }) => {
        const die = state.rivals.productionDie;
        if (die === null) return state;
        return patchPrincipality(state, playerId, (pr) => ({
          ...pr,
          topRegions: pr.topRegions.map((reg) => (reg.die === die ? { ...reg, stored: Math.min(3, reg.stored + 1) } : reg)),
          bottomRegions: pr.bottomRegions.map((reg) => (reg.die === die ? { ...reg, stored: Math.min(3, reg.stored + 1) } : reg)),
        }));
      },
    },
    doctor: {
      play: ({ before, state, playerId, action }) => {
        const p = before.rivals.principalities[playerId]!;
        const cities = p.settlements
          .map((s, i) => ({ s, i }))
          .filter(({ s }) => Object.values(s.slots).some((pl) => pl?.cardId === 'bathHouse'))
          .map(({ i }) => i);
        const city = action.bathCity ?? cities[0]!;
        if (!cities.includes(city)) throw new Error('Choose a city with your Bath House');
        return patchPrincipality(state, playerId, (pr) => {
          const grow = (regs: RivalsRegion[]) => regs.map((reg, idx) => (idx === city || idx === city + 1 ? { ...reg, stored: Math.min(3, reg.stored + 1) } : reg));
          return { ...pr, topRegions: grow(pr.topRegions), bottomRegions: grow(pr.bottomRegions) };
        });
      },
    },
    guido: discardPileCard('townHall'),
    gustav: discardPileCard('library'),
    mineralMining: {
      play: ({ state, playerId }) => patchPrincipality(state, playerId, (pr) => gainRivalsResource(pr, 'ore', 2)[0]),
    },
    threeFieldSystem: {
      play: ({ state, playerId }) => patchPrincipality(state, playerId, (pr) => gainRivalsResource(pr, 'wheat', 2)[0]),
    },
  },
  builds: {
    // Library: choose 1 card from a draw stack (optional).
    library: {
      onBuild: ({ state, playerId, action }) => {
        if (!action.libraryPick) return state;
        const { stackId, index } = action.libraryPick;
        const stack = state.rivals.drawStacks.find((st) => st.id === stackId);
        const cardId = stack?.cards[index];
        if (!stack || !cardId) throw new Error('Pick a card from a draw stack');
        const next = patchRivals(state, (r) => ({
          ...r,
          drawStacks: r.drawStacks.map((st) => (st.id === stackId ? { ...st, cards: st.cards.filter((_, i) => i !== index) } : st)),
        }));
        return patchPrincipality(next, playerId, (pr) => ({ ...pr, hand: [...pr.hand, { cardId, set: stack.set }] }));
      },
    },
  },
  events: {
    // Every region bordering a city loses 1 (once, even beside 2 cities),
    // except those bordering a city with a Bath House; each Pharmacy then
    // pays 1 resource of choice. (Region expansions such as the Gold Cache
    // aren't affected.)
    plague: {
      resolve: (state) => {
        let next = state;
        const pharmacies: RivalsPending[] = [];
        for (const pid of inTurnOrder(state)) {
          next = patchPrincipality(next, pid, (p) => {
            const lose = new Set<number>();
            const safe = new Set<number>();
            p.settlements.forEach((s, i) => {
              if (!s.isCity) return;
              const bath = Object.values(s.slots).some((pl) => pl?.cardId === 'bathHouse');
              for (const idx of [i, i + 1]) (bath ? safe : lose).add(idx);
            });
            const hit = (regs: RivalsRegion[]) =>
              regs.map((reg, idx) => (lose.has(idx) && !safe.has(idx) ? { ...reg, stored: Math.max(0, reg.stored - 1) } : reg));
            return { ...p, topRegions: hit(p.topRegions), bottomRegions: hit(p.bottomRegions) };
          });
          const n = countPrincipalityCard(next.rivals.principalities[pid]!, 'pharmacy');
          const c = n > 0 ? resourceChoice(next, pid, 'pharmacy', n) : null;
          if (c) pharmacies.push(c);
        }
        return enqueue(next, pharmacies);
      },
    },
  },
};
