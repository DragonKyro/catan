import type {
  Action,
  GameState,
  PlayerId,
  RivalsLocation,
  RivalsPrincipality,
  RivalsRegion,
  RivalsResource,
  RivalsSlotId,
  RivalsThemeSet,
} from '@/game/types';
import { RIVALS_RESOURCES } from '@/game/types';
import { applyAction } from '@/game/engine';
import { RIVALS_CARDS, type RivalsCardDef } from '@/game/modules/rivals/catalogue';
import {
  brigandAttackOn,
  brigandCounted,
  canAffordRivals,
  hasPrincipalityCard,
  opponentOf,
  ownCards,
  regionsBesideLocation,
  rivalsResourcesOf,
  rivalsThemeSetsInPlay,
  storageCapacity,
  storageRoom,
  type RivalsGame,
} from '@/game/modules/rivals/state';

// What one Rivals player can see: both principalities (regions, stored
// resources, expansions — all face up on the table), the center stacks'
// sizes, the draw stacks' sizes and backs, the face-up expansion stack, the
// top of the discard pile, their own hand and the backs of the opponent's.
// Everything in this folder reads the game through these helpers and the
// fields listed above — never the opponent's hand, a draw stack's or the
// region stack's contents, the event deck or the RNG (except where the
// rules let the player look; see the callers of `lookAt…`).

export type Res = Record<RivalsResource, number>;
export type Cost = Partial<Record<RivalsResource, number>>;

export interface RivalsView {
  state: RivalsGame;
  me: PlayerId;
  opp: PlayerId;
  p: RivalsPrincipality;
  o: RivalsPrincipality;
  have: Res;
  theme: boolean;
}

export function viewOf(state: RivalsGame, me: PlayerId): RivalsView {
  const opp = opponentOf(state, me);
  const p = state.rivals.principalities[me]!;
  const o = state.rivals.principalities[opp]!;
  return { state, me, opp, p, o, have: rivalsResourcesOf(p), theme: state.rivals.scenarioId !== 'introductory' };
}

export function emptyRes(): Res {
  return { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 0, gold: 0 };
}

export function missingFor(have: Res, cost: Cost): Res {
  const out = emptyRes();
  for (const r of RIVALS_RESOURCES) out[r] = Math.max(0, (cost[r] ?? 0) - have[r]);
  return out;
}

export function canPay(p: RivalsPrincipality, cost: Cost): boolean {
  return canAffordRivals(p, cost);
}

export function isTopSlot(slot: RivalsSlotId): boolean {
  return slot === 'above' || slot === 'above2';
}

// Regions a card at `loc` touches (Rulebook p. 9: a city's extra sites
// touch the same two regions; a region expansion its own region; a road
// complement the two beside its road).
export function regionsAt(p: RivalsPrincipality, loc: RivalsLocation): RivalsRegion[] {
  return regionsBesideLocation(p, loc)
    .map(({ row, index }) => (row === 'top' ? p.topRegions : p.bottomRegions)[index])
    .filter((r): r is RivalsRegion => !!r);
}

// Production boosters beside each region (by row and index).
export function boostCounts(p: RivalsPrincipality): { top: number[]; bottom: number[] } {
  const top = p.topRegions.map(() => 0);
  const bottom = p.bottomRegions.map(() => 0);
  for (const x of ownCards(p)) {
    const boost = x.def.boostResource;
    if (!boost) continue;
    for (const { row: name, index } of regionsBesideLocation(p, x.loc)) {
      const row = name === 'top' ? top : bottom;
      const regs = name === 'top' ? p.topRegions : p.bottomRegions;
      if (regs[index]?.resource === boost) row[index] = (row[index] ?? 0) + 1;
    }
  }
  return { top, bottom };
}

// Expected income of each resource per round (both players' rolls), with
// production boosters.
export function productionRates(p: RivalsPrincipality): Res {
  const rates = emptyRes();
  const b = boostCounts(p);
  p.topRegions.forEach((reg, i) => {
    rates[reg.resource] += (2 / 6) * (1 + (b.top[i] ?? 0));
  });
  p.bottomRegions.forEach((reg, i) => {
    rates[reg.resource] += (2 / 6) * (1 + (b.bottom[i] ?? 0));
  });
  return rates;
}

export function capacity(p: RivalsPrincipality, r: RivalsResource): number {
  return storageCapacity(p, r);
}

export function room(p: RivalsPrincipality, r: RivalsResource): number {
  return storageRoom(p, r);
}

// Resources the Brigand Attack would count (the engine's rule).
export function brigandCount(p: RivalsPrincipality): number {
  return brigandCounted(p);
}

// Gold and wool the Brigand Attack would take now.
export function brigandLoss(p: RivalsPrincipality): number {
  return brigandAttackOn(p)[1];
}

export function cardDef(cardId: string): RivalsCardDef | undefined {
  return RIVALS_CARDS[cardId];
}

export function scenarioHas(v: RivalsView, set: RivalsThemeSet): boolean {
  return rivalsThemeSetsInPlay(v.state).includes(set);
}

export function hasCard(p: RivalsPrincipality, cardId: string): boolean {
  return hasPrincipalityCard(p, cardId);
}

export function handHas(p: RivalsPrincipality, cardId: string): boolean {
  return p.hand.some((c) => c.cardId === cardId);
}

// Every move is run through the reducer before it's returned.
export function isLegal(state: GameState, action: Action): boolean {
  try {
    applyAction(state, action);
    return true;
  } catch {
    return false;
  }
}

export function firstLegal(state: GameState, actions: Array<Action | null | undefined>): Action | null {
  for (const a of actions) if (a && isLegal(state, a)) return a;
  return null;
}
