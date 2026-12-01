import '@/test/ruleSetUi'; // the Rivals game-screen pieces (ruleSetUi.ts)
// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { createGame } from '@/game/createGame';
import { getActingPlayerId } from '@/game/helpers';
import { RIVALS_EXPANSION_ID } from '@/game/modules/rivals/catalogue';
import { calculateVictoryPoints } from '@/game/scoring/points';
import type { RivalsGame } from '@/game/modules/rivals/state';
import { chooseAction } from '@/ai';
import { useGameStore } from '@/store/gameStore';
import { ActionBar } from '@/ui/panels/ActionBar';
import { RivalsBoard } from '../RivalsBoard';
import { useRivalsUi } from '../rivalsUi';
import { withOnlyReadySets } from '@/game/modules/rivals/testSupport';

// The Era of Sages and the Era of Prosperity through the rendered controls
// only: roll (and pre-roll abilities), answer every prompt with its first
// legal choice, build / play / use what a prompt can complete, end the
// Action phase, replenish, pass. Two hot-seat humans for many turns, then a
// human (through the UI) against the AI until someone wins.

function enabled(el: Element | null | undefined): el is HTMLButtonElement {
  return !!el && el instanceof HTMLButtonElement && !el.disabled;
}

function buttonByText(root: HTMLElement, re: RegExp): HTMLButtonElement | undefined {
  return [...root.querySelectorAll('button')].find((b) => re.test(b.textContent ?? '')) as HTMLButtonElement | undefined;
}

function answerPrompt(dialog: HTMLElement): boolean {
  // Over the hand limit: a card, then a stack for it.
  if (/too many cards/.test(dialog.querySelector('.dialog-title')?.textContent ?? '')) {
    const card = dialog.querySelector('.rv-card-pick') as HTMLButtonElement | null;
    if (card) fireEvent.click(card);
    const st = dialog.querySelector('.rv-stack-choice') as HTMLButtonElement | null;
    if (enabled(st)) {
      fireEvent.click(st);
      return true;
    }
  }
  // Replenishing: draw from the Theme Set's stacks (their cards are what's tested).
  const themeStack = [...dialog.querySelectorAll('.rv-stack-choice')].find((b) => /Era of (Sages|Prosperity)/.test(b.textContent ?? '') && enabled(b));
  if (themeStack) {
    fireEvent.click(themeStack);
    return true;
  }
  const primary = () => [...dialog.querySelectorAll('.dialog-footer .btn-primary')].pop() as HTMLButtonElement | undefined;
  for (let round = 0; round < 3 && !enabled(primary()); round++) {
    const plus = [...dialog.querySelectorAll('button[aria-label^="More "]')] as HTMLButtonElement[];
    for (let i = 0; i < 6 && !enabled(primary()); i++) {
      const b = plus.find((x) => !x.disabled);
      if (!b) break;
      fireEvent.click(b);
    }
    // Pick lists (sites, stacks, cards, options): fresh each round (a pick may reveal more fields).
    const options = [...dialog.querySelectorAll('.rv-option, .rv-card-pick, .rv-choice:not([role="tab"])')] as HTMLButtonElement[];
    for (const o of options) {
      if (enabled(primary())) break;
      if (o.isConnected && !o.disabled && o.getAttribute('aria-pressed') !== 'true' && o.getAttribute('aria-checked') !== 'true') fireEvent.click(o);
    }
    for (const sel of dialog.querySelectorAll('select')) {
      const opt = [...sel.options].find((o) => !o.disabled && o.value);
      if (opt && !sel.value) fireEvent.change(sel, { target: { value: opt.value } });
    }
    const look = buttonByText(dialog, /^Look through/);
    if (!enabled(primary()) && enabled(look)) {
      fireEvent.click(look);
      return true;
    }
  }
  const p = primary();
  if (enabled(p)) {
    fireEvent.click(p);
    return true;
  }
  const take = buttonByText(dialog, /^(Take nothing|Take no card|Pay \d gold|Keep as dealt|Draw nothing)$/);
  if (enabled(take)) {
    fireEvent.click(take);
    return true;
  }
  return false;
}

interface Tally {
  passes: number;
  built: Record<string, number>;
  decisions: Record<string, number>;
  winner: string | null;
}

function playthrough(scenarioId: string, seed: number, turns: number, vsAi: boolean): Tally {
  const game = createGame({
    playerNames: ['Ann', 'Ben'],
    playerTypes: vsAi ? ['human', 'ai'] : ['human', 'human'],
    seed,
    randomizeTurnOrder: false,
    settings: { expansions: [RIVALS_EXPANSION_ID], rivalsScenarioId: scenarioId },
  });
  useGameStore.setState({ game, handoffPending: false, handoffAcknowledgedForPlayer: getActingPlayerId(game), error: null, uiMode: { kind: 'idle' } });
  useRivalsUi.setState({ compose: null, pick: null });
  const view = render(
    <div className="gameview-board">
      <RivalsBoard />
      <ActionBar />
    </div>,
  );
  const root = view.container;
  const tally: Tally = { passes: 0, built: {}, decisions: {}, winner: null };
  const handOver = () =>
    act(() => {
      const g = useGameStore.getState().game!;
      if (!vsAi) useGameStore.setState({ handoffPending: false, handoffAcknowledgedForPlayer: getActingPlayerId(g) });
      else useGameStore.setState({ handoffPending: false });
    });
  const noError = (what: string) => {
    const err = useGameStore.getState().error;
    expect(err, `engine refused (${what}): ${err}`).toBeNull();
  };
  let guard = 0;
  let last = (useGameStore.getState().game as RivalsGame).currentPlayerIndex;
  const tried = new Set<string>();
  while (tally.passes < turns && guard++ < turns * 80) {
    handOver();
    const g = useGameStore.getState().game as RivalsGame;
    if (g.phase === 'gameOver') {
      tally.winner = g.winner;
      break;
    }
    const actor = getActingPlayerId(g);
    if (vsAi && actor === 'p1') {
      const a = chooseAction(g, 'p1');
      expect(a, `an AI move in ${g.phase}`).toBeTruthy();
      act(() => useGameStore.getState().dispatch(a!));
      noError(`AI ${a!.type}`);
    } else {
      const dialog = root.querySelector('[role="dialog"]') as HTMLElement | null;
      if (g.rivals.pending.length > 0 || g.phase === 'rivalsEndOfTurn' || g.phase === 'rivalsSetup') {
        expect(dialog, `a prompt for ${g.phase} / ${g.rivals.pending[0]?.kind}`).not.toBeNull();
        const head = g.rivals.pending[0];
        if (head) {
          const tag = head.kind === 'set' ? head.handler : head.kind + ('reason' in head ? `:${head.reason}` : '');
          tally.decisions[tag] = (tally.decisions[tag] ?? 0) + 1;
        }
        const before = useGameStore.getState().game;
        const title = dialog!.querySelector('.dialog-title')?.textContent;
        const answered = answerPrompt(dialog!) || useGameStore.getState().game !== before;
        expect(answered, `answered ${title}`).toBe(true);
        noError(String(title));
      } else if (g.phase === 'rollOrPlayKnight') {
        const pre = [...(root.querySelector('.actionbar')?.querySelectorAll('button') ?? [])].filter((b) => /^⚙/.test(b.textContent ?? '') && enabled(b));
        const k = `${tally.passes}:pre`;
        if (pre[0] && !tried.has(k)) {
          tried.add(k);
          fireEvent.click(pre[0]);
          const prompt = root.querySelector('[role="dialog"]') as HTMLElement;
          answerPrompt(prompt);
          const still = root.querySelector('[role="dialog"]') as HTMLElement | null;
          const cancel = still ? buttonByText(still, /^Cancel$/) : undefined;
          if (cancel) fireEvent.click(cancel);
          noError('pre-roll ability');
          continue;
        }
        fireEvent.click(buttonByText(root, /Roll dice/)!);
      } else if (g.phase === 'main') {
        const bar = root.querySelector('.actionbar') as HTMLElement;
        const candidates: Array<[string, HTMLButtonElement]> = [];
        for (const label of [/City$/, /Settle$/, /Road$/]) {
          const b = buttonByText(bar, label);
          if (enabled(b)) candidates.push([label.source, b]);
        }
        root.querySelectorAll('.rv-hand .rv-card, .rv-faceup .rv-card').forEach((card, i) => {
          const b = card.querySelector('.btn-primary');
          if (enabled(b)) candidates.push([`card${i}:${card.querySelector('.rv-card-name')?.textContent}`, b]);
        });
        bar.querySelectorAll('button').forEach((b) => {
          if ((/^⚙/.test(b.textContent ?? '') || /Pay off the Thieves/.test(b.textContent ?? '')) && enabled(b)) candidates.push([`use:${b.textContent}`, b]);
        });
        const next = candidates.find(([k]) => !tried.has(`${tally.passes}:${k}`));
        if (next) {
          tried.add(`${tally.passes}:${next[0]}`);
          const before = useGameStore.getState().game;
          fireEvent.click(next[1]);
          const prompt = root.querySelector('[role="dialog"]') as HTMLElement | null;
          if (prompt) answerPrompt(prompt);
          if (useGameStore.getState().game !== before) {
            const t = prompt?.querySelector('.dialog-title')?.textContent ?? next[0];
            tally.built[t] = (tally.built[t] ?? 0) + 1;
          }
          const still = root.querySelector('[role="dialog"]') as HTMLElement | null;
          const cancel = still ? buttonByText(still, /^Cancel$/) : undefined;
          if (cancel && useGameStore.getState().game?.phase === 'main') fireEvent.click(cancel);
          noError(next[0]);
          continue;
        }
        fireEvent.click(buttonByText(root, /End Action phase/)!);
      }
    }
    const now = (useGameStore.getState().game as RivalsGame).currentPlayerIndex;
    if (now !== last) {
      tally.passes++;
      last = now;
    }
  }
  const end = useGameStore.getState().game as RivalsGame;
  if (end.phase === 'gameOver') tally.winner = end.winner;
  view.unmount();
  return tally;
}

describe('The Era of Sages / Prosperity through the UI', () => {
  afterEach(() => cleanup());

  it.runIf(!!process.env.DIAG)('diagnostics: many seeds, both sets', () => {
    const all: Record<string, number> = {};
    for (const sc of ['eraOfSages', 'eraOfProsperity']) {
      for (let seed = 1; seed <= 8; seed++) {
        for (const vsAi of [false, true]) {
          const r = playthrough(sc, seed, vsAi ? 400 : 50, vsAi);
          if (vsAi) expect(r.winner, `${sc} seed ${seed}`).toBeTruthy();
          for (const [k, n] of Object.entries({ ...r.built, ...r.decisions })) all[k] = (all[k] ?? 0) + n;
        }
      }
    }
    // eslint-disable-next-line no-console
    console.log(JSON.stringify(all, null, 1));
  }, 1200000);

  it('a Duel of the Princes with both sets plays through the UI', () => {
    const undo = withOnlyReadySets(['eraOfTurmoil', 'eraOfSages', 'eraOfProsperity']);
    try {
      const r = playthrough('duelOfThePrinces', 3, 30, false);
      expect(r.passes).toBeGreaterThanOrEqual(24);
      const g = useGameStore.getState().game as RivalsGame;
      for (const pid of g.playerOrder) expect(g.rivals.principalities[pid]!.markers?.some((m) => m.card.cardId === 'publicFeeling')).toBe(true);
    } finally {
      undo();
    }
  }, 240000);

  for (const [sc, seed] of [
    ['eraOfSages', 4],
    ['eraOfProsperity', 7],
  ] as const) {
    it(`${sc}: two humans play turn after turn through the controls`, () => {
      const r = playthrough(sc, seed, 40, false);
      expect(r.passes).toBeGreaterThanOrEqual(30);
      expect(Object.keys(r.decisions).length).toBeGreaterThan(0);
      // eslint-disable-next-line no-console
      console.log(`${sc} (2 humans): ${r.passes} turns, built/used ${JSON.stringify(r.built)}, decisions ${JSON.stringify(r.decisions)}`);
    }, 240000);

    it(`${sc}: a human through the UI against the AI, to a winner`, () => {
      const r = playthrough(sc, seed + 1, 400, true);
      expect(r.winner, 'the game ended with a winner').toBeTruthy();
      const g = useGameStore.getState().game!;
      expect(calculateVictoryPoints(g, r.winner!, true)).toBeGreaterThanOrEqual(12);
      // eslint-disable-next-line no-console
      console.log(`${sc} (vs AI): winner ${r.winner} after ${r.passes} turns, built/used ${JSON.stringify(r.built)}, decisions ${JSON.stringify(r.decisions)}`);
    }, 240000);
  }
});
