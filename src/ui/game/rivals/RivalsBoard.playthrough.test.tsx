import '@/test/ruleSetUi'; // the Rivals game-screen pieces (ruleSetUi.ts)
// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { render, fireEvent, cleanup, act } from '@testing-library/react';
import { createGame } from '@/game/createGame';
import { getActingPlayerId } from '@/game/helpers';
import { RIVALS_EXPANSION_ID } from '@/game/modules/rivals/catalogue';
import type { RivalsGame } from '@/game/modules/rivals/state';
import { useGameStore } from '@/store/gameStore';
import { ActionBar } from '@/ui/panels/ActionBar';
import { RivalsBoard } from './RivalsBoard';
import { useRivalsUi } from './rivalsUi';

// Two hot-seat humans play whole turns through the rendered controls only:
// roll, answer every prompt with its first legal choice, build what a
// prompt can complete, end the Action phase, replenish, pass. Catches
// prompts that can't be answered against real engine states.

function enabled(el: Element | null | undefined): el is HTMLButtonElement {
  return !!el && el instanceof HTMLButtonElement && !el.disabled;
}

function buttonByText(root: HTMLElement, re: RegExp): HTMLButtonElement | undefined {
  return [...root.querySelectorAll('button')].find((b) => re.test(b.textContent ?? '')) as HTMLButtonElement | undefined;
}

// Answer whatever prompt is open, as simply as the rules allow.
function answerPrompt(dialog: HTMLElement): boolean {
  const title = dialog.querySelector('.dialog-title')?.textContent ?? '';
  const primary = () => [...dialog.querySelectorAll('.dialog-footer .btn-primary')].pop() as HTMLButtonElement | undefined;
  // Resources: + on the first types that allow it until the primary button wakes.
  const plus = [...dialog.querySelectorAll('button[aria-label^="More "]')] as HTMLButtonElement[];
  for (let i = 0; i < 6 && !enabled(primary()); i++) {
    const b = plus.find((x) => !x.disabled);
    if (!b) break;
    fireEvent.click(b);
  }
  // Pick lists (sites, stacks): toggle options until the primary button wakes.
  const options = [...dialog.querySelectorAll('.rv-option, .rv-card-pick, .rv-choice:not([role="tab"])')] as HTMLButtonElement[];
  for (const o of options) {
    if (enabled(primary())) break;
    if (!o.disabled && o.getAttribute('aria-pressed') !== 'true') fireEvent.click(o);
  }
  for (const sel of dialog.querySelectorAll('select')) {
    const opt = [...sel.options].find((o) => !o.disabled && o.value);
    if (opt) fireEvent.change(sel, { target: { value: opt.value } });
  }
  // Two-step prompts (look through a stack first).
  const look = buttonByText(dialog, /^Look through/);
  if (!enabled(primary()) && enabled(look)) {
    fireEvent.click(look);
    return true;
  }
  if (/Sebastian/.test(title)) {
    fireEvent.click(buttonByText(dialog, /Keep Sebastian/)!);
    return true;
  }
  const p = primary();
  if (enabled(p)) {
    fireEvent.click(p);
    return true;
  }
  const take = buttonByText(dialog, /^(Take nothing|Take no card|Pay \d gold|Keep as dealt)$/);
  if (enabled(take)) {
    fireEvent.click(take);
    return true;
  }
  return false;
}

export const kinds: Record<string, number> = {};
export const builtCards: Record<string, number> = {};

function playthrough(scenarioId: string, seed: number, turns: number) {
  const game = createGame({
    playerNames: ['Ann', 'Ben'],
    playerTypes: ['human', 'human'],
    seed,
    randomizeTurnOrder: false,
    settings: { expansions: [RIVALS_EXPANSION_ID], rivalsScenarioId: scenarioId },
  });
  useGameStore.setState({
    game,
    handoffPending: false,
    handoffAcknowledgedForPlayer: getActingPlayerId(game),
    error: null,
    uiMode: { kind: 'idle' },
  });
  useRivalsUi.setState({ compose: null, pick: null });
  const view = render(
    <div className="gameview-board">
      <RivalsBoard />
      <ActionBar />
    </div>,
  );
  const root = view.container;
  const handOver = () =>
    act(() => {
      const g = useGameStore.getState().game!;
      useGameStore.setState({ handoffPending: false, handoffAcknowledgedForPlayer: getActingPlayerId(g) });
    });
  let built = 0;
  let decisions = 0;
  let guard = 0;
  const startTurns = () => (useGameStore.getState().game as RivalsGame).currentPlayerIndex;
  let passes = 0;
  let last = startTurns();
  const tried = new Set<string>();
  let turnNo = 0;
  while (passes < turns && guard++ < turns * 60) {
    handOver();
    const g = useGameStore.getState().game as RivalsGame;
    if (g.phase === 'gameOver') break;
    const dialog = root.querySelector('[role="dialog"]') as HTMLElement | null;
    if (g.rivals.pending.length > 0 || g.phase === 'rivalsEndOfTurn' || g.phase === 'rivalsSetup') {
      expect(dialog, `a prompt for ${g.phase} / ${g.rivals.pending[0]?.kind}`).not.toBeNull();
      if (g.rivals.pending.length > 0) {
        decisions++;
        const k = g.rivals.pending[0]!;
        const tag = k.kind + ('reason' in k ? `:${k.reason}` : '');
        kinds[tag] = (kinds[tag] ?? 0) + 1;
      }
      const before = useGameStore.getState().game;
      const title = dialog!.querySelector('.dialog-title')?.textContent;
      const answered = answerPrompt(dialog!) || useGameStore.getState().game !== before;
      expect(answered, `answered ${title}`).toBe(true);
      const err = useGameStore.getState().error;
      expect(err, `engine refused (${title}): ${err}`).toBeNull();
    } else if (g.phase === 'rollOrPlayKnight') {
      fireEvent.click(buttonByText(root, /Roll dice/)!);
    } else if (g.phase === 'main') {
      // Try each build (center cards, hand cards, the face-up stack) once a
      // turn, completing its prompt with the first legal choices.
      const candidates: Array<[string, HTMLButtonElement]> = [];
      for (const label of [/City$/, /Settle$/, /Road$/]) {
        const b = buttonByText(root.querySelector('.actionbar') as HTMLElement, label);
        if (enabled(b)) candidates.push([label.source, b]);
      }
      root.querySelectorAll('.rv-hand .rv-card, .rv-faceup .rv-card').forEach((card, i) => {
        const b = card.querySelector('.btn-primary');
        if (enabled(b)) candidates.push([`card${i}:${card.querySelector('.rv-card-name')?.textContent}`, b]);
      });
      const next = candidates.find(([k]) => !tried.has(`${turnNo}:${k}`));
      if (next) {
        tried.add(`${turnNo}:${next[0]}`);
        fireEvent.click(next[1]);
        const prompt = root.querySelector('[role="dialog"]') as HTMLElement;
        const before = useGameStore.getState().game;
        answerPrompt(prompt);
        if (useGameStore.getState().game !== before) {
          built++;
          const t = prompt.querySelector('.dialog-title')?.textContent ?? '?';
          builtCards[t] = (builtCards[t] ?? 0) + 1;
        }
        const still = root.querySelector('[role="dialog"]') as HTMLElement | null;
        const cancel = still ? buttonByText(still, /^Cancel$/) : undefined;
        if (cancel && useGameStore.getState().game?.phase === 'main') fireEvent.click(cancel);
        const err = useGameStore.getState().error;
        expect(err, `engine refused (${next[0]}): ${err}`).toBeNull();
        continue;
      }
      fireEvent.click(buttonByText(root, /End Action phase/)!);
    }
    const now = (useGameStore.getState().game as RivalsGame).currentPlayerIndex;
    if (now !== last) {
      passes++;
      turnNo++;
      last = now;
    }
  }
  view.unmount();
  return { passes, built, decisions };
}

describe('Rivals for Catan UI — playthrough', () => {
  afterEach(() => cleanup());

  it.runIf(!!process.env.DIAG)('diagnostics: many seeds', () => {
    for (const sc of ['introductory', 'eraOfGold', 'eraOfTurmoil', 'eraOfProgress', 'duelOfThePrinces']) {
      for (let seed = 1; seed <= 8; seed++) playthrough(sc, seed, 40);
    }
    console.log(JSON.stringify({ kinds, builtCards }, null, 1));
  }, 600000);

  it('the Introductory Game plays turn after turn through the UI', () => {
    const r = playthrough('introductory', 11, 24);
    expect(r.passes).toBeGreaterThanOrEqual(20);
    expect(r.decisions).toBeGreaterThan(0);
  });

  it('a Theme Game (set-up, events, attacks) plays through the UI', () => {
    for (const [sc, seed] of [
      ['eraOfTurmoil', 5],
      ['eraOfGold', 8],
      ['eraOfProgress', 2],
    ] as const) {
      const r = playthrough(sc, seed, 16);
      expect(r.passes, sc).toBeGreaterThanOrEqual(12);
    }
  });
});
