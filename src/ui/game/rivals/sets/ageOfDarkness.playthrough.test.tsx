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
import { RivalsBoard } from '../RivalsBoard';
import { useRivalsUi } from '../rivalsUi';

// The Age of Darkness Theme Games played by two hot-seat humans through the
// rendered controls only (the RivalsBoard.playthrough pattern): roll, answer
// every prompt with its first legal choice, build what a prompt can
// complete, use the placed cards' abilities, end the Action phase,
// replenish, pass. Catches prompts that can't be answered against real
// engine states — the sets' own decisions included.

function enabled(el: Element | null | undefined): el is HTMLButtonElement {
  return !!el && el instanceof HTMLButtonElement && !el.disabled;
}

function buttonByText(root: HTMLElement, re: RegExp): HTMLButtonElement | undefined {
  return [...root.querySelectorAll('button')].find((b) => re.test(b.textContent ?? '')) as HTMLButtonElement | undefined;
}

function answerPrompt(dialog: HTMLElement): boolean {
  const title = dialog.querySelector('.dialog-title')?.textContent ?? '';
  const primary = () => [...dialog.querySelectorAll('.dialog-footer .btn-primary')].pop() as HTMLButtonElement | undefined;
  const plus = [...dialog.querySelectorAll('button[aria-label^="More "]')] as HTMLButtonElement[];
  for (let i = 0; i < 6 && !enabled(primary()); i++) {
    const b = plus.find((x) => !x.disabled);
    if (!b) break;
    fireEvent.click(b);
  }
  // Pick lists (sites, stacks, cards): click options — re-reading the
  // dialog after each click, since a click may re-render it — until the
  // primary button wakes (or a click itself answered the prompt).
  const before = useGameStore.getState().game;
  const clicked = new Set<string>();
  for (let n = 0; n < 40 && !enabled(primary()); n++) {
    if (useGameStore.getState().game !== before) return true;
    const all = [...dialog.querySelectorAll('.rv-option, .rv-card-pick, .rv-choice:not([role="tab"])')] as HTMLButtonElement[];
    const o = all.find((x, i) => !x.disabled && x.getAttribute('aria-pressed') !== 'true' && x.getAttribute('aria-checked') !== 'true' && !clicked.has(`${i}:${x.textContent}`));
    if (!o) break;
    clicked.add(`${all.indexOf(o)}:${o.textContent}`);
    fireEvent.click(o);
  }
  if (useGameStore.getState().game !== before) return true;
  for (let i = 0; i < 6 && !enabled(primary()); i++) {
    const b = [...dialog.querySelectorAll('button[aria-label^="More "]')].find((x) => !(x as HTMLButtonElement).disabled) as HTMLButtonElement | undefined;
    if (!b) break;
    fireEvent.click(b);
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
  if (/Sebastian/.test(title)) {
    fireEvent.click(buttonByText(dialog, /Keep Sebastian/)!);
    return true;
  }
  const p = primary();
  if (enabled(p)) {
    fireEvent.click(p);
    return true;
  }
  const take = buttonByText(dialog, /^(Take nothing|Take no card|Pay \d gold|Keep as dealt|Discard it|Name none|Leave him)$/);
  if (enabled(take)) {
    fireEvent.click(take);
    return true;
  }
  return false;
}

const kinds: Record<string, number> = {};
const builtCards: Record<string, number> = {};

function playthrough(scenarioId: string, seed: number, turns: number) {
  const game = createGame({
    playerNames: ['Ann', 'Ben'],
    playerTypes: ['human', 'human'],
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
  const handOver = () =>
    act(() => {
      const g = useGameStore.getState().game!;
      useGameStore.setState({ handoffPending: false, handoffAcknowledgedForPlayer: getActingPlayerId(g) });
    });
  let built = 0;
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
      if (!answered && process.env.DIAG) {
        const gg = useGameStore.getState().game as RivalsGame;
        const hd = gg.rivals.pending[0];
        const pr = gg.rivals.principalities[hd?.playerId ?? gg.playerOrder[gg.currentPlayerIndex]!]!;
        console.log('STUCK', gg.phase, JSON.stringify(hd), JSON.stringify(pr.hand), JSON.stringify([...pr.topRegions, ...pr.bottomRegions].map((r) => [r.resource, r.stored, r.expansion?.cardId])), dialog!.innerHTML.slice(0, 4000));
      }
      expect(answered, `answered ${title}`).toBe(true);
      const err = useGameStore.getState().error;
      expect(err, `engine refused (${title}): ${err}`).toBeNull();
    } else if (g.phase === 'rollOrPlayKnight') {
      fireEvent.click(buttonByText(root, /Roll dice/)!);
    } else if (g.phase === 'main') {
      const candidates: Array<[string, HTMLButtonElement]> = [];
      const bar = root.querySelector('.actionbar') as HTMLElement;
      for (const label of [/City$/, /Settle$/, /Road$/]) {
        const b = buttonByText(bar, label);
        if (enabled(b)) candidates.push([label.source, b]);
      }
      root.querySelectorAll('.rv-hand .rv-card, .rv-faceup .rv-card').forEach((card, i) => {
        const b = card.querySelector('.btn-primary');
        if (enabled(b)) candidates.push([`card${i}:${card.querySelector('.rv-card-name')?.textContent}`, b]);
      });
      // Placed cards' abilities (⚙ in the ActionBar).
      [...bar.querySelectorAll('button')].forEach((b, i) => {
        if (/^⚙/.test(b.textContent ?? '') && enabled(b)) candidates.push([`use${i}:${b.textContent}`, b]);
      });
      const next = candidates.find(([k]) => !tried.has(`${turnNo}:${k}`));
      if (next) {
        tried.add(`${turnNo}:${next[0]}`);
        fireEvent.click(next[1]);
        const prompt = root.querySelector('[role="dialog"]') as HTMLElement | null;
        const before = useGameStore.getState().game;
        if (prompt) answerPrompt(prompt);
        if (useGameStore.getState().game !== before) {
          built++;
          const t = prompt?.querySelector('.dialog-title')?.textContent ?? '?';
          builtCards[t] = (builtCards[t] ?? 0) + 1;
        }
        const still = root.querySelector('[role="dialog"]') as HTMLElement | null;
        const cancel = still ? buttonByText(still, /^Cancel$/) : undefined;
        if (cancel && useGameStore.getState().game?.phase === 'main') fireEvent.click(cancel);
        // A refused move is a UI bug only when the prompt said it was ready.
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
  const over = (useGameStore.getState().game as RivalsGame).phase === 'gameOver';
  view.unmount();
  return { passes, built, decisions, over };
}

describe('Age of Darkness Theme Games — UI playthrough', () => {
  afterEach(() => cleanup());

  it.runIf(!!process.env.DIAG)('diagnostics: many seeds', () => {
    for (const sc of ['eraOfIntrigue', 'eraOfMerchantPrinces', 'eraOfBarbarians']) {
      for (let seed = 1; seed <= 4; seed++) {
        const r = playthrough(sc, seed, 200);
        console.log(sc, seed, JSON.stringify(r));
      }
    }
    console.log(JSON.stringify({ kinds, builtCards }, null, 1));
  }, 600000);

  // One whole game per Theme Game (seeds where the simple first-choice
  // player reaches the target), and a stretch of another.
  for (const [sc, toEnd, other] of [
    ['eraOfIntrigue', 3, 7],
    ['eraOfMerchantPrinces', 4, 9],
    ['eraOfBarbarians', 2, 6],
  ] as const) {
    it(`${sc} plays to a winner through the UI`, () => {
      const r = playthrough(sc, toEnd, 200);
      expect(r.over, `${sc} seed ${toEnd} ends`).toBe(true);
      expect(r.decisions).toBeGreaterThan(0);
      const s = playthrough(sc, other, 24);
      expect(s.passes, `${sc} seed ${other}`).toBeGreaterThanOrEqual(20);
    }, 240000);
  }
});
