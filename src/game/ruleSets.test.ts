import { readFileSync, existsSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createGame } from './createGame';
import { lazyRuleSetsOf, loadRuleSetsFor, ruleSet, ruleSetsReady } from './ruleSets';
import * as rivals from './modules/rivals/ruleSet';
import * as starfarers from './modules/starfarers/ruleSet';
import { RIVALS_THEME_GAMES, RIVALS_THEME_SET_ORDER } from './modules/rivals/meta';
import { RIVALS_SET_DATA, RIVALS_THEME_SET_IDS } from './modules/rivals/sets/registry';

// The Rivals for Catan and Starfarers load on demand (ruleSets.ts). Tests
// register both up front (src/test/registerRuleSets.ts).

describe('rule sets loaded on demand', () => {
  it('a game names the rule sets it needs by its expansions', () => {
    expect(lazyRuleSetsOf(['rivals'])).toEqual(['rivals']);
    expect(lazyRuleSetsOf(['starfarers'])).toEqual(['starfarers']);
    expect(lazyRuleSetsOf(['seafarers'])).toEqual([]);
    expect(lazyRuleSetsOf(undefined)).toEqual([]);
    expect(ruleSetsReady([])).toBe(true);
  });

  it('the engine reaches each rule set through its entry file', async () => {
    await loadRuleSetsFor({ expansions: ['rivals', 'starfarers'] });
    expect(ruleSet('rivals')).toBe(rivals);
    expect(ruleSet('starfarers')).toBe(starfarers);
    const r = createGame({ playerNames: ['A', 'B'], seed: 1, settings: { expansions: ['rivals'], rivalsScenarioId: 'eraOfGold' } });
    expect(r.rivals).toBeDefined();
    const s = createGame({ playerNames: ['A', 'B', 'C'], seed: 1, settings: { expansions: ['starfarers'] } });
    expect(s.starfarers).toBeDefined();
  });

  it("the menus' Rivals facts (meta.ts) match the set registry", () => {
    expect(RIVALS_THEME_SET_ORDER).toEqual(RIVALS_THEME_SET_IDS);
    for (const id of RIVALS_THEME_SET_IDS) expect(RIVALS_THEME_GAMES[id].name).toBe(RIVALS_SET_DATA[id].fullName);
  });
});

// What a screen loads: the static import graph from its file (lazy screens
// and the rule-set loaders are dynamic imports, so they're not in it).
describe('Rivals / Starfarers code loads only for their games', () => {
  const SRC = resolve(__dirname, '..');
  const LIGHT = new Set(['game/modules/rivals/meta.ts', 'game/modules/starfarers/constants.ts']);
  const HEAVY = [/^game\/modules\/(rivals|starfarers)\//, /^ai\/(rivals|starfarers)\//, /^ui\/game\/(rivals|starfarers)\//];
  const rel = (f: string) => relative(SRC, f).replace(/\\/g, '/');

  function resolveImport(from: string, spec: string): string | null {
    let base: string;
    if (spec.startsWith('@/')) base = join(SRC, spec.slice(2));
    else if (spec.startsWith('.')) base = resolve(dirname(from), spec);
    else return null; // a package
    if (/\.(css|svg|png|bin|json)$/.test(spec) || spec.includes('?')) return null;
    for (const c of [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts'), join(base, 'index.tsx')]) {
      if (existsSync(c) && /\.tsx?$/.test(c)) return c;
    }
    return null;
  }

  // Value imports / re-exports of a file (type-only ones are erased).
  function staticImports(file: string): string[] {
    const text = readFileSync(file, 'utf-8');
    const out: string[] = [];
    const re = /(?:^|\n)\s*(import|export)\s+(type\s+)?(?:([^'";]*?)\s+from\s+)?['"]([^'"]+)['"]/g;
    for (let m = re.exec(text); m; m = re.exec(text)) {
      if (m[2]) continue; // `import type` / `export type`
      if (m[1] === 'export' && !m[3]) continue;
      out.push(m[4]!);
    }
    return out;
  }

  // Every file `entry` reaches through static imports → the file that imported it.
  function reach(entry: string): Map<string, string> {
    const seen = new Map<string, string>();
    const queue = [join(SRC, entry)];
    seen.set(queue[0]!, '(entry)');
    while (queue.length) {
      const f = queue.shift()!;
      for (const spec of staticImports(f)) {
        const r = resolveImport(f, spec);
        if (r && !seen.has(r)) {
          seen.set(r, f);
          queue.push(r);
        }
      }
    }
    return seen;
  }

  function heavyIn(seen: Map<string, string>, allowed: (f: string) => boolean = () => false): string[] {
    return [...seen.keys()]
      .map(rel)
      .filter((f) => !LIGHT.has(f) && !allowed(f) && HEAVY.some((h) => h.test(f)))
      .map((f) => `${f} (imported by ${rel(seen.get(join(SRC, f))!)})`);
  }

  it('the first page (everything src/main.tsx imports) carries none of it', () => {
    const seen = reach('main.tsx');
    expect(heavyIn(seen)).toEqual([]);
    // The walk itself works: it reaches the engine and the stores.
    expect(seen.has(join(SRC, 'game/engine.ts'))).toBe(true);
    expect(seen.has(join(SRC, 'store/gameStore.ts'))).toBe(true);
  });

  it('the game screen (GameView) loads it only for those games', () => {
    // Except the planet icons the shared trade / discard chips draw in a Starfarers game.
    const icons = (f: string) => /^ui\/game\/starfarers\/art\/(icons|palette)\.tsx?$/.test(f);
    const seen = reach('ui/game/GameView.tsx');
    expect(heavyIn(seen, icons)).toEqual([]);
    expect(seen.has(join(SRC, 'ai/index.ts'))).toBe(true);
  });
});
