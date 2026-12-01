// Rule sets whose code loads only when a game of them is created or
// replayed. The Rivals for Catan and Catan: Starfarers are never combined
// with another expansion and are most of the engine's size, so the first page
// (the home menu, the stores, the engine) doesn't carry them: the engine's
// module list, createGame's set-up and the VP total reach them only through
// `ruleSet(id)`. Whatever creates or replays such a game first awaits
// `loadRuleSetsFor(settings)`: New Game, the online start (host and every
// device), a replay file, the New Game preview. Tests register both up front
// (src/test/registerRuleSets.ts). `ruleSets.test.ts` checks that nothing
// the first page loads imports them.
//
// Each rule set's entry file (modules/<id>/ruleSet.ts) exports what the
// engine calls; the menus read the light facts (ids, scenario lists, VP
// targets) from modules/rivals/meta.ts and modules/starfarers/constants.ts.

export type LazyRuleSetId = 'rivals' | 'starfarers';

export interface RuleSetApis {
  rivals: typeof import('./modules/rivals/ruleSet');
  starfarers: typeof import('./modules/starfarers/ruleSet');
}

// The rule set ids are the expansion ids in `settings.expansions`.
export const LAZY_RULE_SET_IDS: readonly LazyRuleSetId[] = ['rivals', 'starfarers'];

const LOADERS: { [K in LazyRuleSetId]: () => Promise<RuleSetApis[K]> } = {
  rivals: () => import('./modules/rivals/ruleSet'),
  starfarers: () => import('./modules/starfarers/ruleSet'),
};

const loaded: { [K in LazyRuleSetId]?: RuleSetApis[K] } = {};
const loading: { [K in LazyRuleSetId]?: Promise<void> } = {};

// The lazily loaded rule sets a game with these expansions uses.
export function lazyRuleSetsOf(expansions: readonly string[] | undefined): LazyRuleSetId[] {
  return LAZY_RULE_SET_IDS.filter((id) => expansions?.includes(id));
}

export function registerRuleSet<K extends LazyRuleSetId>(id: K, api: RuleSetApis[K]): void {
  (loaded as Record<K, RuleSetApis[K]>)[id] = api;
}

export function isRuleSetLoaded(id: LazyRuleSetId): boolean {
  return loaded[id] !== undefined;
}

// Every rule set these expansions need is loaded (a game can be created).
export function ruleSetsReady(expansions: readonly string[] | undefined): boolean {
  return lazyRuleSetsOf(expansions).every(isRuleSetLoaded);
}

export function loadRuleSet(id: LazyRuleSetId): Promise<void> {
  if (loaded[id]) return Promise.resolve();
  const p =
    loading[id] ??
    LOADERS[id]().then(
      (api) => registerRuleSet(id, api as RuleSetApis[typeof id]),
      (e: unknown) => {
        // A failed download (offline, a stale deploy) may be retried.
        delete loading[id];
        throw e;
      },
    );
  loading[id] = p;
  return p;
}

// Load what a game with these settings needs (nothing for most games).
export async function loadRuleSetsFor(settings: { expansions?: readonly string[] } | undefined): Promise<void> {
  await Promise.all(lazyRuleSetsOf(settings?.expansions).map(loadRuleSet));
}

export function ruleSet<K extends LazyRuleSetId>(id: K): RuleSetApis[K] {
  const api = loaded[id] as RuleSetApis[K] | undefined;
  if (!api) {
    throw new Error(
      `The ${id === 'rivals' ? 'Rivals for Catan' : 'Starfarers'} rules haven't loaded: ` +
        'await loadRuleSetsFor(settings) before creating or replaying the game.',
    );
  }
  return api;
}
