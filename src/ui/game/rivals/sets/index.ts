import type { ComponentType } from 'react';
import type { RivalsPending } from '@/game/types';
import type { RivalsAbilityFieldsProps, RivalsComposerFieldsProps, RivalsDecisionProps, RivalsSetUi } from './types';
import { ERA_OF_INTRIGUE_UI } from './eraOfIntrigue';
import { ERA_OF_MERCHANT_PRINCES_UI } from './eraOfMerchantPrinces';
import { ERA_OF_BARBARIANS_UI } from './eraOfBarbarians';
import { ERA_OF_EXPLORERS_UI } from './eraOfExplorers';
import { ERA_OF_SAGES_UI } from './eraOfSages';
import { ERA_OF_PROSPERITY_UI } from './eraOfProsperity';

// The UI registry: one module per Theme Set (the Basic Set's and the first
// three Theme Sets' forms live in the shared components). Read lazily — the
// set files import the shared components, which import this file back.

let cache: readonly RivalsSetUi[] | null = null;

export function rivalsSetUis(): readonly RivalsSetUi[] {
  return (cache ??= [
    ERA_OF_INTRIGUE_UI,
    ERA_OF_MERCHANT_PRINCES_UI,
    ERA_OF_BARBARIANS_UI,
    ERA_OF_EXPLORERS_UI,
    ERA_OF_SAGES_UI,
    ERA_OF_PROSPERITY_UI,
  ]);
}

function find<T>(pick: (ui: RivalsSetUi) => Record<string, T> | undefined, id: string): T | undefined {
  for (const ui of rivalsSetUis()) {
    const x = pick(ui)?.[id];
    if (x) return x;
  }
  return undefined;
}

const decisionKey = (head: RivalsPending) => (head.kind === 'set' ? head.handler : head.kind);

export const uiComposerFields = (cardId: string): ComponentType<RivalsComposerFieldsProps> | undefined =>
  find((ui) => ui.composerFields, cardId);
export const uiAbilityFields = (cardId: string): ComponentType<RivalsAbilityFieldsProps> | undefined =>
  find((ui) => ui.abilityFields, cardId);
export const uiDecision = (head: RivalsPending): ComponentType<RivalsDecisionProps> | undefined =>
  find((ui) => ui.decisions, decisionKey(head));
export const uiDecisionSummary = (head: RivalsPending): string | undefined =>
  find((ui) => ui.decisionSummary, decisionKey(head))?.(head);
