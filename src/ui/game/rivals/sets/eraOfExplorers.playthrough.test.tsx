import '@/test/ruleSetUi'; // the Rivals game-screen pieces (ruleSetUi.ts)
// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { render, fireEvent, cleanup, act } from '@testing-library/react';
import { createGame } from '@/game/createGame';
import { getActingPlayerId } from '@/game/helpers';
import { RIVALS_CARDS, RIVALS_EXPANSION_ID } from '@/game/modules/rivals/catalogue';
import type { RivalsGame } from '@/game/modules/rivals/state';
import { withOnlyReadySets } from '@/game/modules/rivals/testSupport';
import { discoveredCount, explorersOf, withExplorers } from '@/game/modules/rivals/sets/eraOfExplorers/sea';
import { useGameStore } from '@/store/gameStore';
import { ActionBar } from '@/ui/panels/ActionBar';
import { RivalsBoard } from '../RivalsBoard';
import { useRivalsUi } from '../rivalsUi';

// The Era of Explorers through the rendered controls only: two hot-seat
// humans roll, answer every prompt with its first legal choice, build what
// a prompt can complete, use the sea area's Discover / Mission buttons, the
// ⛵ Ship button and the cards' abilities, end the Action phase, replenish
// and pass. Plus: face-down sea cards never show their names.

function enabled(el: Element | null | undefined): el is HTMLButtonElement {
  return !!el && el instanceof HTMLButtonElement && !el.disabled;
}

function buttonByText(root: HTMLElement, re: RegExp): HTMLButtonElement | undefined {
  return [...root.querySelectorAll('button')].find((b) => re.test(b.textContent ?? '')) as HTMLButtonElement | undefined;
}

// Answer whatever prompt is open, as simply as the rules allow.
function answerPrompt(dialog: HTMLElement): boolean {
  const primary = () => [...dialog.querySelectorAll('.dialog-footer .btn-primary')].pop() as HTMLButtonElement | undefined;
  const plus = [...dialog.querySelectorAll('button[aria-label^="More "]')] as HTMLButtonElement[];
  for (let i = 0; i < 6 && !enabled(primary()); i++) {
    const b = plus.find((x) => !x.disabled);
    if (!b) break;
    fireEvent.click(b);
  }
  const options = [...dialog.querySelectorAll('.rv-option, .rv-card-pick, .rv-choice:not([role="tab"])')] as HTMLButtonElement[];
  for (const o of options) {
    if (enabled(primary())) break;
    if (!o.disabled && o.getAttribute('aria-pressed') !== 'true') fireEvent.click(o);
  }
  for (const sel of dialog.querySelectorAll('select')) {
    const opt = [...sel.options].find((o) => !o.disabled && o.value);
    if (opt) fireEvent.change(sel, { target: { value: opt.value } });
  }
  // Over the hand limit: a card, then the stack it goes under.
  const under = dialog.querySelector('.rv-stack-choice') as HTMLButtonElement | null;
  if (!enabled(primary()) && enabled(under)) {
    fireEvent.click(under);
    return true;
  }
  const look = buttonByText(dialog, /^Look through/);
  if (!enabled(primary()) && enabled(look)) {
    fireEvent.click(look);
    return true;
  }
  const p = primary();
  if (enabled(p)) {
    fireEvent.click(p);
    return true;
  }
  const take = buttonByText(dialog, /^(Take nothing|Take no card|Pay \d gold|Keep as dealt|No trade|No mission|Draw nothing)$/);
  if (enabled(take)) {
    fireEvent.click(take);
    return true;
  }
  return false;
}


const kinds: Record<string, number> = {};
const clicks: Record<string, number> = {};

function startGame(scenarioId: string, seed: number): RivalsGame {
  const game = createGame({
    playerNames: ['Ann', 'Ben'],
    playerTypes: ['human', 'human'],
    seed,
    randomizeTurnOrder: false,
    settings: { expansions: [RIVALS_EXPANSION_ID], rivalsScenarioId: scenarioId },
  }) as RivalsGame;
  useGameStore.setState({
    game,
    handoffPending: false,
    handoffAcknowledgedForPlayer: getActingPlayerId(game),
    error: null,
    uiMode: { kind: 'idle' },
  });
  useRivalsUi.setState({ compose: null, pick: null });
  return game;
}

function playthrough(scenarioId: string, seed: number, turns: number) {
  startGame(scenarioId, seed);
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
  let decisions = 0;
  let guard = 0;
  let passes = 0;
  let last = (useGameStore.getState().game as RivalsGame).currentPlayerIndex;
  const tried = new Set<string>();
  let turnNo = 0;
  while (passes < turns && guard++ < turns * 80) {
    handOver();
    const g = useGameStore.getState().game as RivalsGame;
    if (g.phase === 'gameOver') break;
    const dialog = root.querySelector('[role="dialog"]') as HTMLElement | null;
    if (g.rivals.pending.length > 0 || g.phase === 'rivalsEndOfTurn' || g.phase === 'rivalsSetup') {
      expect(dialog, `a prompt for ${g.phase} / ${g.rivals.pending[0]?.kind}`).not.toBeNull();
      if (g.rivals.pending.length > 0) {
        decisions++;
        const k = g.rivals.pending[0]!;
        const tag = k.kind === 'set' ? k.handler : k.kind + ('reason' in k ? `:${k.reason}` : '');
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
      const turnPid = g.playerOrder[g.currentPlayerIndex]!;
      const candidates: Array<[string, HTMLButtonElement]> = [];
      // The sea area's own moves first (they never open a prompt).
      const mine = root.querySelector(`[data-rv-owner="${turnPid}"]`) as HTMLElement | null;
      mine?.querySelectorAll('.rv-ex-cell-actions .btn').forEach((b, i) => {
        if (enabled(b) && !/Choose/.test(b.textContent ?? '')) candidates.push([`sea${i}:${b.textContent}`, b]);
      });
      const bar = root.querySelector('.actionbar') as HTMLElement;
      for (const label of [/City$/, /Settle$/, /Road$/, /Ship$/, /^⚙/]) {
        const b = [...bar.querySelectorAll('button')].find((x) => label.test(x.textContent ?? '')) as HTMLButtonElement | undefined;
        if (enabled(b)) candidates.push([label.source + (b.textContent ?? ''), b]);
      }
      root.querySelectorAll('.rv-hand .rv-card, .rv-faceup .rv-card').forEach((card, i) => {
        const b = card.querySelector('.btn-primary');
        if (enabled(b)) candidates.push([`card${i}:${card.querySelector('.rv-card-name')?.textContent}`, b]);
      });
      const next = candidates.find(([k]) => !tried.has(`${turnNo}:${k}`));
      if (next) {
        tried.add(`${turnNo}:${next[0]}`);
        const before = useGameStore.getState().game;
        fireEvent.click(next[1]);
        const prompt = root.querySelector('[role="dialog"]') as HTMLElement | null;
        if (prompt && useGameStore.getState().game === before) answerPrompt(prompt);
        if (useGameStore.getState().game !== before) {
          const t = next[0].replace(/^sea\d+:/, 'sea:').replace(/^card\d+:/, 'card:');
          clicks[t] = (clicks[t] ?? 0) + 1;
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
  const final = useGameStore.getState().game as RivalsGame;
  view.unmount();
  const discovered = final.playerOrder.reduce((n, pid) => n + discoveredCount(explorersOf(final.rivals.principalities[pid])), 0);
  return { passes, decisions, discovered, final };
}

describe('The Era of Explorers UI — playthrough', () => {
  afterEach(() => cleanup());

  it('the Theme Game plays turn after turn through the UI, ships discovering and going on missions', () => {
    let discovered = 0;
    for (const seed of [3, 7]) {
      const r = playthrough('eraOfExplorers', seed, 40);
      expect(r.passes, `seed ${seed}`).toBeGreaterThanOrEqual(24);
      discovered += r.discovered;
    }
    expect(discovered).toBeGreaterThan(2);
    expect(Object.keys(clicks).some((k) => /Discover/.test(k))).toBe(true);
    // eslint-disable-next-line no-console
    console.log('Explorers UI:', JSON.stringify({ kinds, clicks }));
  }, 120000);

  it('a Duel of the Princes with the Explorers plays through the UI (2 columns of sea cards)', () => {
    const undo = withOnlyReadySets(['eraOfGold', 'eraOfTurmoil', 'eraOfExplorers']);
    try {
      const r = playthrough('duelOfThePrinces', 5, 16);
      expect(r.passes).toBeGreaterThanOrEqual(12);
      expect(explorersOf(r.final.rivals.principalities[r.final.playerOrder[0]!])!.cols).toBe(2);
    } finally {
      undo();
    }
  }, 120000);

  it('face-down sea cards show no names — except to their owner, for a card the Cartographer looked at', () => {
    let game = startGame('eraOfExplorers', 2);
    const [me, opp] = game.playerOrder as [string, string];
    // Me: sea card 1 looked at.
    const x = explorersOf(game.rivals.principalities[me])!;
    game = {
      ...game,
      rivals: { ...game.rivals, principalities: { ...game.rivals.principalities, [me]: withExplorers(game.rivals.principalities[me]!, { ...x, peeked: [0] }) } },
    };
    useGameStore.setState({ game, handoffAcknowledgedForPlayer: me });
    const view = render(<RivalsBoard />);
    const seaOf = (pid: string) => view.container.querySelector(`[data-rv-owner="${pid}"] .rv-ex-sea`) as HTMLElement;
    const names = (pid: string) => explorersOf(game.rivals.principalities[pid])!.sea.map((c) => RIVALS_CARDS[c.cardId]!.name);
    const oppText = seaOf(opp).textContent ?? '';
    for (const n of names(opp)) expect(oppText, n).not.toContain(n);
    const myText = seaOf(me).textContent ?? '';
    const looked = RIVALS_CARDS[x.sea[0]!.cardId]!.name;
    expect(myText).toContain(`you looked: ${looked}`);
    for (const [i, n] of names(me).entries()) {
      if (i === 0 || n === looked) continue;
      expect(myText, n).not.toContain(n);
    }
    view.unmount();
  });
});
