import { useEffect, useReducer, useState } from 'react';
import { loadRuleSetsFor, ruleSetsReady } from '@/game/ruleSets';

// Whether the rule sets a game with these expansions needs have loaded
// (src/game/ruleSets.ts: The Rivals for Catan and Starfarers load on demand),
// starting the download when they haven't. `error` is a failed download.
export function useRuleSets(expansions: readonly string[] | undefined): { ready: boolean; error: string | null } {
  const ready = ruleSetsReady(expansions);
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const [error, setError] = useState<string | null>(null);
  const key = (expansions ?? []).join(',');
  useEffect(() => {
    if (ready) return;
    let live = true;
    setError(null);
    loadRuleSetsFor({ expansions: key ? key.split(',') : [] }).then(
      () => live && rerender(),
      (e: unknown) => live && setError(e instanceof Error ? e.message : String(e)),
    );
    return () => {
      live = false;
    };
  }, [ready, key]);
  return { ready, error };
}
