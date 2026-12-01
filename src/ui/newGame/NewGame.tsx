import { useEffect, useRef, useState } from 'react';
import { Button } from '@/ui/shared/Button';
import { useGameStore } from '@/store/gameStore';
import type { PlayerKind } from '@/game/createGame';
import type { PlayerColor } from '@/game/types';
import { supportsNeuralAi } from '@/ai/nn/support';
import { loadRuleSetsFor } from '@/game/ruleSets';
import type { CustomMap } from '@/game/customMap/types';
import { parseCustomMap } from '@/game/customMap/parse';
import { PLAYER_COLOR_HEX, PLAYER_COLOR_LABEL } from '@/ui/shared/playerColors';
import { ColorPicker } from '@/ui/shared/ColorPicker';
import {
  ExpansionPicker,
  DEFAULT_EXPANSIONS,
  expansionListFrom,
  activeScenario,
  activeVariants,
  type ExpansionPickerValue,
} from './ExpansionPicker';
import { ScenarioPreview } from './ScenarioPreview';
import { RuleOptions, type RuleOptionsValue } from './RuleOptions';
import { InfoTip } from '@/ui/shared/InfoTip';
import { TWO_PLAYER_INFO } from '@/ui/shared/ruleOptions';
import { TWO_PLAYER_VP_TO_WIN } from '@/game/createGame';
import { ScreenTitle } from '@/ui/menu/ScreenTitle';
import './NewGame.css';

const DEFAULT_NAMES = ['You', 'AI 1', 'AI 2', 'AI 3', 'AI 4', 'AI 5', 'AI 6', 'AI 7'];
const DEFAULT_TYPES: PlayerKind[] = ['human', 'ai', 'ai', 'ai', 'ai', 'ai', 'ai', 'ai'];
const DEFAULT_COLORS: PlayerColor[] = ['red', 'blue', 'orange', 'white', 'purple', 'pink', 'teal', 'gold'];

// Recommended VP target. Base game uses 10 VP for 3+ players (the official
// rule — more players don't change the goal, only the wait time) and 15 for
// two (colonist.io's 1v1). Seafarers scenarios override this via their own
// defaultVpToWin, with a separate defaultVpToWin5_6 for the larger 5-6
// player layout.
function recommendedVp(numPlayers: number, expansions: ExpansionPickerValue): number {
  const scenario = activeScenario(expansions);
  if (numPlayers === 2 && scenario.kind === 'base' && !expansions.citiesKnights) return TWO_PLAYER_VP_TO_WIN;
  if (numPlayers >= 5 && scenario.defaultVpToWin5_6 != null) {
    return scenario.defaultVpToWin5_6;
  }
  return scenario.defaultVpToWin;
}

interface Props {
  onBack?: () => void;
}

export function NewGame({ onBack }: Props = {}) {
  const [numPlayers, setNumPlayers] = useState(4);
  const [names, setNames] = useState(DEFAULT_NAMES);
  const [types, setTypes] = useState<PlayerKind[]>(DEFAULT_TYPES);
  const [colors, setColors] = useState<PlayerColor[]>(DEFAULT_COLORS);
  const [openPicker, setOpenPicker] = useState<number | null>(null);
  // null = follow the recommended default for the current player count; a
  // number means the user explicitly chose this VP. Lets the visible default
  // track the segmented picker (10 → 12 when crossing into 7-8p) while still
  // respecting an explicit override.
  const [vpOverride, setVpOverride] = useState<number | null>(null);
  const [turnTimer, setTurnTimer] = useState(0); // seconds; 0 = off
  const [seed, setSeed] = useState('');
  const [expansions, setExpansions] = useState<ExpansionPickerValue>(DEFAULT_EXPANSIONS);
  const [customMap, setCustomMap] = useState<CustomMap | null>(null);
  const [customMapError, setCustomMapError] = useState<string | null>(null);
  // Rule options the user ticked or unticked; the rest follow the default
  // (on at 2 players, colonist.io's 1v1 rules).
  const [ruleOverrides, setRuleOverrides] = useState<Partial<RuleOptionsValue>>({});
  const customMapInputRef = useRef<HTMLInputElement | null>(null);
  const newGame = useGameStore((s) => s.newGame);
  // Rivals / Starfarers load their rules on demand (src/game/ruleSets.ts):
  // fetched as soon as one is picked, awaited by Start.
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const pickedExpansions = expansionListFrom(expansions).join(',');
  useEffect(() => {
    void loadRuleSetsFor({ expansions: pickedExpansions.split(',') }).catch(() => {
      // Start retries the download and reports a failure.
    });
  }, [pickedExpansions]);

  const scenario = activeScenario(expansions);
  // Seafarers, T&B and Explorers & Pirates bring their own boards.
  const usesBaseMap =
    !expansions.seafarers &&
    !expansions.traders &&
    !expansions.explorersPirates &&
    !expansions.rivals &&
    !expansions.starfarers;
  // Fun Maps and Cities & Knights bring their own seat limits.
  const isFunMap =
    scenario.kind === 'base' &&
    (expansions.baseScenarioId !== 'standard' || expansions.citiesKnights);
  // Custom map (when loaded) overrides the scenario for player-count + VP.
  // Each rule set / map brings its seat range (the standard base board 2-8,
  // Fun Maps and the expansions 3+; T&B scenarios 3-6, no 7-8).
  const minPlayers = customMap ? customMap.minPlayers : scenario.minPlayers;
  const maxPlayers = customMap ? customMap.maxPlayers : scenario.maxPlayers;
  const recommendedVpValue = customMap?.defaultVpToWin ?? recommendedVp(numPlayers, expansions);
  // Rule options for any game: on by default at 2 players.
  const ruleOptions: RuleOptionsValue = {
    friendlyRobber: ruleOverrides.friendlyRobber ?? numPlayers === 2,
    balancedDice: ruleOverrides.balancedDice ?? numPlayers === 2,
  };
  const tbVariants = !customMap ? activeVariants(expansions) : undefined;
  const ruleBlocked: Partial<Record<keyof RuleOptionsValue, string>> = {
    ...(expansions.explorersPirates && !customMap ? { friendlyRobber: 'Explorers & Pirates has no robber' } : {}),
    ...(expansions.rivals && !customMap
      ? {
          friendlyRobber: 'The Rivals for Catan has no robber',
          balancedDice: 'The Rivals for Catan rolls its own production and event dice',
        }
      : {}),
    ...(tbVariants?.eventCards ? { balancedDice: 'The Catan Event Cards replace the dice' } : {}),
  };
  const friendlyRobber = ruleOptions.friendlyRobber && !ruleBlocked.friendlyRobber;
  const balancedDice = ruleOptions.balancedDice && !ruleBlocked.balancedDice;
  const tradersVariants = friendlyRobber || tbVariants?.strongestPorts || tbVariants?.eventCards
    ? { friendlyRobber, strongestPorts: !!tbVariants?.strongestPorts, eventCards: !!tbVariants?.eventCards }
    : undefined;
  // Trained-network AI levels exist for the base game on the standard board only.
  const neuralAi = !customMap && supportsNeuralAi({
    expansions: expansionListFrom(expansions),
    baseScenarioId: usesBaseMap ? expansions.baseScenarioId : undefined,
    tradersVariants,
    numPlayers,
  });
  const vp = vpOverride ?? recommendedVpValue;

  // Auto-bump the seat count when the active scenario doesn't support it
  // (e.g. switching from 6-player base to a 3-4-only Seafarers scenario).
  useEffect(() => {
    if (numPlayers < minPlayers) setNumPlayers(minPlayers);
    else if (numPlayers > maxPlayers) setNumPlayers(maxPlayers);
  }, [minPlayers, maxPlayers, numPlayers]);

  const start = () => {
    const finalSeed = seed ? hashSeed(seed) : Math.floor(Math.random() * 0xffffffff);
    const opts: Parameters<typeof newGame>[0] = {
      playerNames: names.slice(0, numPlayers),
      playerTypes: types.slice(0, numPlayers),
      playerColors: colors.slice(0, numPlayers),
      seed: finalSeed,
      settings: {
        victoryPointsToWin: vp,
        // A loaded custom map overrides all scenario/expansion routing —
        // we only carry through Seafarers' expansion id when the map opted
        // into it, so the engine takes the Seafarers code path for fog/etc.
        expansions: customMap
          ? customMap.seafarers
            ? ['seafarers']
            : []
          : expansionListFrom(expansions),
        scenarioId:
          !customMap && expansions.seafarers ? expansions.scenarioId : undefined,
        baseScenarioId: !customMap && usesBaseMap ? expansions.baseScenarioId : undefined,
        tradersScenarioId:
          !customMap && expansions.traders ? expansions.tradersScenarioId : undefined,
        explorersPiratesScenarioId:
          !customMap && expansions.explorersPirates
            ? expansions.explorersPiratesScenarioId
            : undefined,
        rivalsScenarioId:
          !customMap && expansions.rivals
            ? expansions.rivalsScenarioId
            : undefined,
        rivalsDuelRandomSets:
          !customMap && expansions.rivals && expansions.rivalsDuelRandomSets ? true : undefined,
        starfarersScenarioId:
          !customMap && expansions.starfarers
            ? expansions.starfarersScenarioId
            : undefined,
        // The Friendly Robber (any game with a robber) and, with a T&B
        // scenario, its other variants; balanced dice with any game.
        tradersVariants,
        balancedDice: balancedDice || undefined,
        turnTimerSec: turnTimer > 0 ? turnTimer : undefined,
        // The base game's AI seats play the trained network (Hard).
        aiLevel: neuralAi ? 'hard' : undefined,
        customMap: customMap ?? undefined,
      },
    };
    setStarting(true);
    setStartError(null);
    const why = (e: unknown) => (e instanceof Error ? e.message : String(e));
    loadRuleSetsFor(opts.settings).then(
      () => {
        try {
          newGame(opts);
        } catch (e) {
          setStarting(false);
          setStartError(`Couldn't start this game: ${why(e)}`);
        }
      },
      (e: unknown) => {
        setStarting(false);
        setStartError(`Couldn't load this game's rules (${why(e)}). Check the connection and try again.`);
      },
    );
  };

  const onLoadCustomMap = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setCustomMapError(null);
    file
      .text()
      .then((text) => {
        const parsed = parseCustomMap(text);
        setCustomMap(parsed);
        // Clamp current numPlayers into the new map's window.
        if (numPlayers < parsed.minPlayers) setNumPlayers(parsed.minPlayers);
        else if (numPlayers > parsed.maxPlayers) setNumPlayers(parsed.maxPlayers);
        setVpOverride(null);
      })
      .catch((err: Error) => {
        setCustomMapError(err.message);
      });
  };

  const setType = (i: number, kind: PlayerKind) => {
    const next = [...types];
    next[i] = kind;
    setTypes(next);
  };

  const setColor = (i: number, color: PlayerColor) => {
    const next = [...colors];
    // If another seat already had this color, swap so all seats remain unique.
    const taker = next.findIndex((c, j) => c === color && j !== i);
    if (taker !== -1) next[taker] = next[i]!;
    next[i] = color;
    setColors(next);
    setOpenPicker(null);
  };

  // Expansions / scenario for the live preview. Computed from the current
  // form state so the preview tracks every setting change.
  const previewExpansions = expansionListFrom(expansions);
  const previewScenarioId = expansions.seafarers ? expansions.scenarioId : undefined;
  const previewBaseScenarioId = usesBaseMap ? expansions.baseScenarioId : undefined;
  const previewCaption = customMap
    ? `${customMap.name} (${numPlayers}p)`
    : scenario.kind === 'traders' ||
        scenario.kind === 'explorersPirates' ||
        scenario.kind === 'rivals' ||
        scenario.kind === 'starfarers'
      ? `${scenario.name} (${numPlayers}p)`
      : isFunMap
        ? `${scenario.name} (${numPlayers}p)`
        : scenario.kind === 'seafarers'
          ? `${scenario.name} (${numPlayers}p)`
          : numPlayers >= 7
            ? `Base game 7-8p extension (${numPlayers}p)`
            : numPlayers >= 5
              ? `Base game 5-6p extension (${numPlayers}p)`
              : `Base game (${numPlayers}p)`;

  return (
    <div className="newgame-wrap">
      <div className="newgame-card">
        {onBack && (
          <div className="newgame-back">
            <Button variant="ghost" size="sm" onClick={onBack}>← Back</Button>
          </div>
        )}
        <ScreenTitle badge="local" title="Play on this device" subtitle="Hot-seat with friends, or take on the AI" />

        <label className="newgame-field">
          <span>
            Players
            {numPlayers === 2 && (
              <span className="newgame-vp-hint">
                {' '}(colonist.io 1v1 rules)
                <InfoTip text={TWO_PLAYER_INFO} label="Two-player rules" />
              </span>
            )}
          </span>
          <div className="newgame-segmented">
            {[2, 3, 4, 5, 6, 7, 8].map((n) => {
              const disabled = n < minPlayers || n > maxPlayers;
              return (
                <button
                  key={n}
                  type="button"
                  disabled={disabled}
                  className={`newgame-seg${numPlayers === n ? ' active' : ''}`}
                  onClick={() => setNumPlayers(n)}
                  title={
                    disabled && scenario
                      ? `${scenario.name} supports ${minPlayers}-${maxPlayers} players`
                      : undefined
                  }
                >
                  {n}
                </button>
              );
            })}
          </div>
        </label>

        <div className="newgame-players">
          {Array.from({ length: numPlayers }).map((_, i) => {
            const color = colors[i] ?? DEFAULT_COLORS[i]!;
            const isPickerOpen = openPicker === i;
            return (
              <div key={i} className="newgame-player">
                <div className="newgame-swatch-wrap">
                  <button
                    type="button"
                    className="newgame-swatch newgame-swatch-btn"
                    style={{ background: PLAYER_COLOR_HEX[color] }}
                    onClick={() =>
                      setOpenPicker(isPickerOpen ? null : i)
                    }
                    aria-label={`Player ${i + 1} color (${PLAYER_COLOR_LABEL[color]})`}
                    aria-expanded={isPickerOpen}
                    title={`${PLAYER_COLOR_LABEL[color]} — click to change`}
                  />
                  {isPickerOpen && (
                    <ColorPicker
                      value={color}
                      taken={colors.slice(0, numPlayers).filter((_, j) => j !== i)}
                      onPick={(c) => setColor(i, c)}
                    />
                  )}
                </div>
                <input
                  type="text"
                  value={names[i] ?? ''}
                  onChange={(e) => {
                    const next = [...names];
                    next[i] = e.target.value;
                    setNames(next);
                  }}
                  maxLength={20}
                />
                <div className="newgame-segmented newgame-segmented-sm">
                  <button
                    type="button"
                    className={`newgame-seg${types[i] === 'human' ? ' active' : ''}`}
                    onClick={() => setType(i, 'human')}
                  >
                    Human
                  </button>
                  <button
                    type="button"
                    className={`newgame-seg${types[i] === 'ai' ? ' active' : ''}`}
                    onClick={() => setType(i, 'ai')}
                  >
                    AI
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        <label className="newgame-field">
          <span>
            Victory points to win
            <span className="newgame-vp-hint">
              {' '}(default: {recommendedVpValue}
              {numPlayers === 2 && scenario.kind === 'base' && !expansions.citiesKnights
                ? ' — 2-player rules'
                : scenario ? ` — ${scenario.name} rules` : ''})
            </span>
          </span>
          <input
            type="number"
            min={3}
            max={20}
            value={vp}
            onChange={(e) =>
              setVpOverride(
                Math.max(3, Math.min(20, Number(e.target.value) || recommendedVpValue)),
              )
            }
          />
        </label>

        <ExpansionPicker value={expansions} onChange={setExpansions} />

        <RuleOptions
          value={ruleOptions}
          blocked={ruleBlocked}
          onChange={(id, on) => setRuleOverrides((r) => ({ ...r, [id]: on }))}
        />

        <label className="newgame-field">
          <span>Turn timer</span>
          <div className="newgame-segmented">
            {[
              { v: 0, label: 'Off' },
              { v: 30, label: '30s' },
              { v: 60, label: '1m' },
              { v: 90, label: '90s' },
              { v: 180, label: '3m' },
            ].map((opt) => (
              <button
                key={opt.v}
                type="button"
                className={`newgame-seg${turnTimer === opt.v ? ' active' : ''}`}
                onClick={() => setTurnTimer(opt.v)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </label>

        <label className="newgame-field">
          <span>Seed (optional)</span>
          <input
            type="text"
            value={seed}
            onChange={(e) => setSeed(e.target.value)}
            placeholder="leave blank for random"
          />
        </label>

        <div className="newgame-field">
          <span>Custom map</span>
          {customMap ? (
            <div className="newgame-custom-map-row">
              <span>📂 {customMap.name}</span>
              <Button size="sm" variant="ghost" onClick={() => setCustomMap(null)}>
                Clear
              </Button>
            </div>
          ) : (
            <Button size="sm" onClick={() => customMapInputRef.current?.click()}>
              Load custom map…
            </Button>
          )}
          <input
            ref={customMapInputRef}
            type="file"
            accept=".json,application/json"
            style={{ display: 'none' }}
            onChange={onLoadCustomMap}
          />
          {customMapError && (
            <div className="newgame-custom-map-error" role="alert">
              {customMapError}
            </div>
          )}
        </div>

        {startError && (
          <div className="newgame-custom-map-error" role="alert">
            {startError}
          </div>
        )}
        <Button variant="primary" size="lg" fullWidth onClick={start} disabled={starting}>
          {starting ? 'Starting…' : 'Start game'}
        </Button>
      </div>
      <aside className="newgame-preview-pane">
        <h3 className="newgame-preview-heading">Map preview</h3>
        <ScenarioPreview
          numPlayers={numPlayers}
          expansions={previewExpansions}
          scenarioId={previewScenarioId}
          baseScenarioId={previewBaseScenarioId}
          tradersScenarioId={
            expansions.traders ? expansions.tradersScenarioId : undefined
          }
          explorersPiratesScenarioId={
            expansions.explorersPirates ? expansions.explorersPiratesScenarioId : undefined
          }
          rivalsScenarioId={
            expansions.rivals ? expansions.rivalsScenarioId : undefined
          }
          starfarersScenarioId={
            expansions.starfarers ? expansions.starfarersScenarioId : undefined
          }
          customMap={customMap ?? undefined}
          caption={previewCaption}
        />
        <p className="newgame-preview-note">
          Sample layout for the chosen settings. Terrain, number tokens, and
          harbor types are randomized at game start; the shape stays the same
          for a given scenario + player count.
        </p>
      </aside>
    </div>
  );
}

function hashSeed(s: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
