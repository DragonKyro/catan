import type { RivalsLocation, RivalsPending, RivalsChooseAction, RivalsPlayCardAction } from '@/game/types';
import type { RivalsCardDef } from '@/game/modules/rivals/catalogue';
import type { RivalsView } from '../view';
import { isLegal } from '../view';
import type { Wants } from '../plan';
import type { PlayerId } from '@/game/types';
import type { RivalsGame } from '@/game/modules/rivals/state';
import type { RivalsAiPlay, RivalsLooks, RivalsSetAi } from './types';
import { ERA_OF_INTRIGUE_AI } from './eraOfIntrigue';
import { ERA_OF_MERCHANT_PRINCES_AI } from './eraOfMerchantPrinces';
import { ERA_OF_BARBARIANS_AI } from './eraOfBarbarians';
import { ERA_OF_EXPLORERS_AI } from './eraOfExplorers';
import { ERA_OF_SAGES_AI } from './eraOfSages';
import { ERA_OF_PROSPERITY_AI } from './eraOfProsperity';

// The AI registry: one module per Theme Set (the Basic Set and the first
// three Theme Sets are valued in value.ts / turn.ts directly). Read lazily
// — the set files import value.ts / plan.ts, which import this file back.

let cache: readonly RivalsSetAi[] | null = null;

export function rivalsSetAis(): readonly RivalsSetAi[] {
  return (cache ??= [
    ERA_OF_INTRIGUE_AI,
    ERA_OF_MERCHANT_PRINCES_AI,
    ERA_OF_BARBARIANS_AI,
    ERA_OF_EXPLORERS_AI,
    ERA_OF_SAGES_AI,
    ERA_OF_PROSPERITY_AI,
  ]);
}

function find<T>(pick: (ai: RivalsSetAi) => Record<string, T> | undefined, id: string): T | undefined {
  for (const ai of rivalsSetAis()) {
    const fn = pick(ai)?.[id];
    if (fn) return fn;
  }
  return undefined;
}

export function aiCardValue(v: RivalsView, def: RivalsCardDef): number {
  return find((ai) => ai.cardValue, def.id)?.(v, def) ?? 0;
}

export function aiLocationValue(v: RivalsView, def: RivalsCardDef, loc: RivalsLocation): number {
  return find((ai) => ai.locationValue, def.id)?.(v, def, loc) ?? 0;
}

export function aiActionValue(v: RivalsView, cardId: string): number | undefined {
  return find((ai) => ai.actionValue, cardId)?.(v);
}

export function aiActionPlays(v: RivalsView, cardId: string, wants: Wants, base: RivalsPlayCardAction): RivalsAiPlay[] | undefined {
  return find((ai) => ai.actionPlays, cardId)?.(v, wants, base);
}

export function aiDecision(v: RivalsView, head: RivalsPending): RivalsChooseAction[] | undefined {
  const key = head.kind === 'set' ? head.handler : head.kind;
  return find((ai) => ai.decisions, key)?.(v, head);
}

export function aiMainMoves(v: RivalsView, wants: Wants): RivalsAiPlay[] {
  return rivalsSetAis().flatMap((ai) => ai.mainMoves?.(v, wants) ?? []);
}

// A set's move at the end of the turn, before passing (checked by the reducer).
export function aiEndOfTurnMove(v: RivalsView) {
  for (const ai of rivalsSetAis()) {
    const a = ai.endOfTurn?.(v);
    if (a && isLegal(v.state, a)) return a;
  }
  return null;
}

export function aiPreRoll(v: RivalsView) {
  for (const ai of rivalsSetAis()) {
    const a = ai.preRoll?.(v);
    if (a) return a;
  }
  return null;
}

// What the sets let `actor` look at now (merged; tests only use it to keep
// those facts when scrambling the hidden ones).
export function aiMayLook(state: RivalsGame, actor: PlayerId): RivalsLooks {
  const out: RivalsLooks = {};
  for (const ai of rivalsSetAis()) {
    const l = ai.mayLook?.(state, actor);
    if (!l) continue;
    if (l.oppHand) out.oppHand = true;
    if (l.discardPile) out.discardPile = true;
    if (l.stacks) out.stacks = [...(out.stacks ?? []), ...l.stacks];
    if (l.tops) out.tops = [...(out.tops ?? []), ...l.tops];
  }
  return out;
}
