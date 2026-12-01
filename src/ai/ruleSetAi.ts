// The AIs of the rule sets that load on demand (src/game/ruleSets.ts: The
// Rivals for Catan and Catan: Starfarers). `chooseAction` reaches them only
// through `ruleSetAi(id)`, so the game screen's AI doesn't carry them for
// other games; the game screen loads them with the rule set's UI
// (src/ui/game/ruleSetUi.ts) before it draws such a game. Tests register
// them up front (src/test/registerRuleSets.ts).
import type { LazyRuleSetId } from '@/game/ruleSets';

export interface RuleSetAis {
  rivals: typeof import('./rivals');
  starfarers: typeof import('./starfarers');
}

const LOADERS: { [K in LazyRuleSetId]: () => Promise<RuleSetAis[K]> } = {
  rivals: () => import('./rivals'),
  starfarers: () => import('./starfarers'),
};

const loaded: { [K in LazyRuleSetId]?: RuleSetAis[K] } = {};

export function registerRuleSetAi<K extends LazyRuleSetId>(id: K, api: RuleSetAis[K]): void {
  (loaded as Record<K, RuleSetAis[K]>)[id] = api;
}

export function isRuleSetAiLoaded(id: LazyRuleSetId): boolean {
  return loaded[id] !== undefined;
}

export async function loadRuleSetAi(id: LazyRuleSetId): Promise<void> {
  if (loaded[id]) return;
  registerRuleSetAi(id, (await LOADERS[id]()) as RuleSetAis[typeof id]);
}

export function ruleSetAi<K extends LazyRuleSetId>(id: K): RuleSetAis[K] {
  const api = loaded[id] as RuleSetAis[K] | undefined;
  if (!api) throw new Error(`The ${id} AI hasn't loaded: await loadRuleSetAi('${id}') first.`);
  return api;
}
