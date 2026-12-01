import type { RivalsThemeSet } from '../../../types';
import type {
  RivalsAbilityRules,
  RivalsActionCardRules,
  RivalsBuildRules,
  RivalsDecisionRules,
  RivalsEventRules,
  RivalsFlowHooks,
  RivalsSetRules,
} from './rulesTypes';
import { BASIC_RULES } from './basic/rules';
import { ERA_OF_GOLD_RULES } from './eraOfGold/rules';
import { ERA_OF_TURMOIL_RULES } from './eraOfTurmoil/rules';
import { ERA_OF_PROGRESS_RULES } from './eraOfProgress/rules';
import { ERA_OF_INTRIGUE_RULES } from './eraOfIntrigue/rules';
import { ERA_OF_MERCHANT_PRINCES_RULES } from './eraOfMerchantPrinces/rules';
import { ERA_OF_BARBARIANS_RULES } from './eraOfBarbarians/rules';
import { ERA_OF_EXPLORERS_RULES } from './eraOfExplorers/rules';
import { ERA_OF_SAGES_RULES } from './eraOfSages/rules';
import { ERA_OF_PROSPERITY_RULES } from './eraOfProsperity/rules';

// The behaviour registry: every set's rules (see the guide in registry.ts).
// Read lazily — the set files import the engine helpers (core.ts), which
// import this file back, so nothing here is touched while modules load.

let cache: readonly RivalsSetRules[] | null = null;

export function rivalsSetRules(): readonly RivalsSetRules[] {
  return (cache ??= [
    BASIC_RULES,
    ERA_OF_GOLD_RULES,
    ERA_OF_TURMOIL_RULES,
    ERA_OF_PROGRESS_RULES,
    ERA_OF_INTRIGUE_RULES,
    ERA_OF_MERCHANT_PRINCES_RULES,
    ERA_OF_BARBARIANS_RULES,
    ERA_OF_EXPLORERS_RULES,
    ERA_OF_SAGES_RULES,
    ERA_OF_PROSPERITY_RULES,
  ]);
}

type Tables = {
  actions: Map<string, RivalsActionCardRules>;
  builds: Map<string, RivalsBuildRules>;
  events: Map<string, RivalsEventRules>;
  decisions: Map<string, RivalsDecisionRules>;
  abilities: Map<string, RivalsAbilityRules>;
};

let tables: Tables | null = null;

function index(): Tables {
  if (tables) return tables;
  const t: Tables = { actions: new Map(), builds: new Map(), events: new Map(), decisions: new Map(), abilities: new Map() };
  for (const rules of rivalsSetRules()) {
    for (const key of ['actions', 'builds', 'events', 'decisions', 'abilities'] as const) {
      const table = rules[key] as Record<string, never> | undefined;
      if (!table) continue;
      for (const [id, entry] of Object.entries(table)) {
        if (t[key].has(id)) throw new Error(`Rivals ${key} "${id}" is registered twice (${rules.set})`);
        (t[key] as Map<string, unknown>).set(id, entry);
      }
    }
  }
  return (tables = t);
}

export const actionRules = (cardId: string): RivalsActionCardRules | undefined => index().actions.get(cardId);
export const buildRules = (cardId: string): RivalsBuildRules | undefined => index().builds.get(cardId);
export const eventRules = (eventId: string): RivalsEventRules | undefined => index().events.get(eventId);
export const decisionRules = (key: string): RivalsDecisionRules | undefined => index().decisions.get(key);
export const abilityRules = (cardId: string): RivalsAbilityRules | undefined => index().abilities.get(cardId);

export function setActionRules(set: RivalsThemeSet, action: string) {
  return rivalsSetRules().find((r) => r.set === set)?.setActions?.[action];
}

// Every set's hook of one kind, registry order.
export function rivalsFlowHooks<K extends keyof RivalsFlowHooks>(name: K): Array<NonNullable<RivalsFlowHooks[K]>> {
  const out: Array<NonNullable<RivalsFlowHooks[K]>> = [];
  for (const r of rivalsSetRules()) {
    const h = r.hooks?.[name];
    if (h) out.push(h as NonNullable<RivalsFlowHooks[K]>);
  }
  return out;
}

// Tests only: add rules for test-only cards; returns the undo.
export function registerRivalsRulesForTests(rules: RivalsSetRules): () => void {
  const before = rivalsSetRules();
  cache = [...before, rules];
  tables = null;
  return () => {
    cache = before;
    tables = null;
  };
}
