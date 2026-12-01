import { useEffect, useReducer, useState } from 'react';
import { lazyRuleSetsOf, loadRuleSet, type LazyRuleSetId } from '@/game/ruleSets';
import { isRuleSetAiLoaded, loadRuleSetAi } from '@/ai/ruleSetAi';

// The game-screen pieces of the rule sets that load on demand
// (src/game/ruleSets.ts: The Rivals for Catan and Catan: Starfarers): their
// boards, hand strips, player panels and action bars. GameView loads them —
// with the rule set's engine and AI — before it draws such a game
// (`useGameScreenReady`), and GameView / ActionBar then read them through
// `ruleSetUi(id)`. Every other game's screen doesn't carry them. Tests
// register them up front (src/test/registerRuleSets.ts).

export interface RuleSetUis {
  rivals: typeof import('./rivals/ui');
  starfarers: typeof import('./starfarers/ui');
}

const LOADERS: { [K in LazyRuleSetId]: () => Promise<RuleSetUis[K]> } = {
  rivals: () => import('./rivals/ui'),
  starfarers: () => import('./starfarers/ui'),
};

const loaded: { [K in LazyRuleSetId]?: RuleSetUis[K] } = {};

export function registerRuleSetUi<K extends LazyRuleSetId>(id: K, api: RuleSetUis[K]): void {
  (loaded as Record<K, RuleSetUis[K]>)[id] = api;
}

export function ruleSetUi<K extends LazyRuleSetId>(id: K): RuleSetUis[K] {
  const api = loaded[id] as RuleSetUis[K] | undefined;
  if (!api) throw new Error(`The ${id} game screen hasn't loaded: GameView loads it before drawing the game.`);
  return api;
}

// Everything a game with these expansions needs on screen: rules, AI, UI.
export async function loadGameScreenFor(expansions: readonly string[] | undefined): Promise<void> {
  await Promise.all(
    lazyRuleSetsOf(expansions).flatMap((id) => [
      loadRuleSet(id),
      loadRuleSetAi(id),
      loaded[id] ? Promise.resolve() : LOADERS[id]().then((api) => registerRuleSetUi(id, api as RuleSetUis[typeof id])),
    ]),
  );
}

function gameScreenLoaded(expansions: readonly string[] | undefined): boolean {
  return lazyRuleSetsOf(expansions).every((id) => loaded[id] !== undefined && isRuleSetAiLoaded(id));
}

// Whether the game screen can draw a game with these expansions, loading its
// pieces when it can't yet; `error` is a failed download.
export function useGameScreenReady(expansions: readonly string[] | undefined): { ready: boolean; error: string | null } {
  const ready = gameScreenLoaded(expansions);
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const [error, setError] = useState<string | null>(null);
  const key = (expansions ?? []).join(',');
  useEffect(() => {
    if (ready) return;
    let live = true;
    setError(null);
    loadGameScreenFor(key ? key.split(',') : []).then(
      () => live && rerender(),
      (e: unknown) => live && setError(e instanceof Error ? e.message : String(e)),
    );
    return () => {
      live = false;
    };
  }, [ready, key]);
  return { ready, error };
}
