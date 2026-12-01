import { Suspense, lazy, useMemo } from 'react';
import { createGame } from '@/game/createGame';
import { BoardSVG } from '@/ui/game/BoardSVG';
import { useRuleSets } from '@/ui/shared/useRuleSets';
import type { CustomMap } from '@/game/customMap/types';
import { EXPLORERS_PIRATES_EXPANSION_ID } from '@/game/modules/explorersPirates/constants';
import { RIVALS_EXPANSION_ID } from '@/game/modules/rivals/meta';
import { STARFARERS_EXPANSION_ID } from '@/game/modules/starfarers/constants';
import './ScenarioPreview.css';

// The Rivals and Starfarers previews draw those games' own boards, loaded
// with their rules (src/game/ruleSets.ts) only when one is picked.
const RivalsBoard = lazy(() => import('@/ui/game/rivals/RivalsBoard').then((m) => ({ default: m.RivalsBoard })));
const StarfarersBoard = lazy(() =>
  import('@/ui/game/starfarers/StarfarersBoard').then((m) => ({ default: m.StarfarersBoard })),
);

interface Props {
  numPlayers: number;
  expansions: string[];
  scenarioId?: string;
  baseScenarioId?: string;
  tradersScenarioId?: string;
  explorersPiratesScenarioId?: string;
  rivalsScenarioId?: string;
  starfarersScenarioId?: string;
  // When set, the preview renders this custom map instead of any
  // scenario / expansion selection.
  customMap?: CustomMap;
  // Optional caption shown under the preview. Defaults to "<scenario name>
  // (<n> players)" when a scenario is selected, otherwise "Base game
  // (<n> players)".
  caption?: string;
  // Optional fixed seed for the preview generator — keeps the rendered board
  // stable so users compare layouts across player counts / scenarios without
  // the contents jumping around. Defaults to a hard-coded value.
  seed?: number;
}

// Small read-only board preview shown during scenario setup. Generates a
// deterministic GameState with the chosen player count + scenario + a fixed
// seed and renders it via the same BoardSVG the live game uses.
//
// Visible for every player-count / expansion combination — including base
// game — so the same component can power a future custom-map browser.
export function ScenarioPreview({
  numPlayers,
  expansions,
  scenarioId,
  baseScenarioId,
  tradersScenarioId,
  explorersPiratesScenarioId,
  rivalsScenarioId,
  starfarersScenarioId,
  customMap,
  caption,
  seed = 12345,
}: Props) {
  // Generate the preview state. Wrapped in try/catch because `createGame`
  // throws for invalid combinations (e.g. Seafarers + >6 players) — we'd
  // rather show a friendly placeholder than crash the picker.
  const rules = useRuleSets(customMap ? [] : expansions);
  const result = useMemo(() => {
    if (!rules.ready) {
      return { game: null, error: rules.error ? `Couldn't load these rules (${rules.error}).` : 'Loading…' };
    }
    try {
      const game = createGame({
        playerNames: Array.from({ length: numPlayers }, (_, i) => `P${i + 1}`),
        seed,
        settings: customMap
          ? {
              expansions: customMap.seafarers ? ['seafarers'] : [],
              customMap,
            }
          : {
              expansions,
              scenarioId,
              baseScenarioId,
              tradersScenarioId,
              explorersPiratesScenarioId,
              rivalsScenarioId,
              starfarersScenarioId,
            },
        randomizeTurnOrder: false,
      });
      return { game, error: null as string | null };
    } catch (e) {
      return { game: null, error: e instanceof Error ? e.message : String(e) };
    }
  }, [rules.ready, rules.error, numPlayers, expansions, scenarioId, baseScenarioId, tradersScenarioId, explorersPiratesScenarioId, rivalsScenarioId, starfarersScenarioId, customMap, seed]);

  const defaultCaption = expansions.includes(STARFARERS_EXPANSION_ID)
    ? `Starfarers (${numPlayers}p)`
    : expansions.includes(RIVALS_EXPANSION_ID)
    ? `Rivals for Catan (${numPlayers}p)`
    : expansions.includes(EXPLORERS_PIRATES_EXPANSION_ID)
    ? `Explorers & Pirates (${numPlayers}p)`
    : scenarioId
    ? `${scenarioId} (${numPlayers}p)`
    : tradersScenarioId
      ? `${tradersScenarioId} (${numPlayers}p)`
      : baseScenarioId && baseScenarioId !== 'standard'
        ? `${baseScenarioId} (${numPlayers}p)`
        : `Base game (${numPlayers}p)`;

  return (
    <div className="scenario-preview">
      <div className="scenario-preview-frame">
        {result.error ? (
          <div className="scenario-preview-error">{result.error}</div>
        ) : result.game!.rivals ? (
          <Suspense fallback={<div className="scenario-preview-error">Loading…</div>}>
            <RivalsBoard game={result.game!} />
          </Suspense>
        ) : result.game!.starfarers || result.game!.starfarersDuel ? (
          <Suspense fallback={<div className="scenario-preview-error">Loading…</div>}>
            <StarfarersBoard game={result.game!} />
          </Suspense>
        ) : (
          <BoardSVG game={result.game!} className="scenario-preview-board" />
        )}
      </div>
      <div className="scenario-preview-caption">{caption ?? defaultCaption}</div>
    </div>
  );
}
