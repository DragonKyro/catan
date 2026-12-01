// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, within } from '@testing-library/react';
import { createGame } from '@/game/createGame';
import type { GameState } from '@/game/types';
import { RIVALS_EXPANSION_ID, type RivalsCardDef } from '@/game/modules/rivals/catalogue';
import type { RivalsGame } from '@/game/modules/rivals/state';
import { addFakeCards, withReadySets } from '@/game/modules/rivals/testSupport';
import { useGameStore } from '@/store/gameStore';
import { RivalsBoard } from './RivalsBoard';
import { useRivalsUi } from './rivalsUi';

// The principality UI with the expansions' card types (test-only cards):
// region expansions, road complements, metropolises, marker cards, foreign
// cards — drawn and clickable — and the Duel's Theme Set choice.

const FAKE: Record<string, RivalsCardDef> = {
  tShrine: { id: 'tShrine', name: 'Test Shrine', kind: 'building', placement: 'region', cost: {}, vp: 1, text: 'Test shrine.' },
  tTollRoad: { id: 'tTollRoad', name: 'Test Toll Road', kind: 'building', placement: 'road', cost: {}, text: 'Test road complement.' },
  tMetro: { id: 'tMetro', name: 'Test Metropolis', kind: 'metropolis', cost: {}, vp: 2, text: 'Test metropolis.' },
  tMarker: { id: 'tMarker', name: 'Test Marker', kind: 'marker', cost: {}, text: 'Test marker.' },
  tCamp: { id: 'tCamp', name: 'Test Camp', kind: 'building', placement: 'road', foreign: true, cost: {}, text: 'Test foreign card.' },
};

let undo: () => void;
beforeAll(() => {
  undo = addFakeCards(FAKE);
});
afterAll(() => undo());

function rivals(scenarioId: string, seed = 3): RivalsGame {
  return createGame({
    playerNames: ['Ann', 'Bot'],
    playerTypes: ['human', 'ai'],
    seed,
    randomizeTurnOrder: false,
    settings: { expansions: [RIVALS_EXPANSION_ID], rivalsScenarioId: scenarioId },
  }) as RivalsGame;
}

function inMain(g: RivalsGame): RivalsGame {
  return { ...g, phase: 'main', hasRolledThisTurn: true, currentPlayerIndex: 0, turnHolderIndex: 0, rivals: { ...g.rivals, pending: [] } };
}

function show(game: GameState) {
  useGameStore.setState({ game, handoffPending: false, handoffAcknowledgedForPlayer: 'p0', error: null });
  return render(
    <div className="gameview-board">
      <RivalsBoard />
    </div>,
  );
}

describe('Rivals UI: the expansions’ card types', () => {
  beforeEach(() => useRivalsUi.setState({ compose: null, pick: null }));
  afterEach(() => cleanup());

  it('draws region expansions, road complements, metropolises, marker cards and foreign cards', () => {
    const g = inMain(rivals('eraOfGold'));
    const p0 = g.rivals.principalities.p0!;
    const p1 = g.rivals.principalities.p1!;
    const game: RivalsGame = {
      ...g,
      rivals: {
        ...g.rivals,
        principalities: {
          p0: {
            ...p0,
            settlements: p0.settlements.map((s, i) => (i === 0 ? { ...s, isCity: true, metropolis: { cardId: 'tMetro', set: 'eraOfIntrigue' } } : s)),
            topRegions: p0.topRegions.map((r, i) => (i === 0 ? { ...r, expansion: { cardId: 'tShrine', set: 'eraOfIntrigue' } } : r)),
            roadCards: { 1: { cardId: 'tTollRoad', set: 'eraOfIntrigue' } },
            markers: [{ card: { cardId: 'tMarker', set: 'eraOfIntrigue', level: 1 }, row: 'bottom', index: 1 }],
          },
          p1: { ...p1, roadCards: { 1: { cardId: 'tCamp', set: 'eraOfIntrigue', owner: 'p0' } } },
        },
      },
    };
    const { container } = show(game);
    const text = container.textContent ?? '';
    for (const name of ['Test Shrine', 'Test Toll Road', 'Test Metropolis', 'Test Marker', 'Test Camp']) expect(text).toContain(name);
    expect(text).toContain('foreign card');
  });

  it('builds a region expansion from the hand by clicking its region', () => {
    const g = inMain(rivals('eraOfGold'));
    const game: RivalsGame = {
      ...g,
      rivals: {
        ...g.rivals,
        principalities: { ...g.rivals.principalities, p0: { ...g.rivals.principalities.p0!, hand: [{ cardId: 'tShrine', set: 'eraOfIntrigue' }] } },
      },
    };
    const view = show(game);
    fireEvent.click(within(view.container.querySelector('.rv-hand') as HTMLElement).getByText('Build…'));
    const dialog = view.getByRole('dialog');
    expect(dialog.textContent).toContain('Build Test Shrine');
    // Every region of p0 is a spot (6), clickable on the board.
    const cells = view.container.querySelectorAll('[data-rv-owner="p0"] .rv-region.is-pickable');
    expect(cells.length).toBe(6);
    fireEvent.click(cells[0]!);
    fireEvent.click(within(dialog).getByText(/^Build \(/));
    const after = useGameStore.getState().game as RivalsGame;
    const regs = [...after.rivals.principalities.p0!.topRegions, ...after.rivals.principalities.p0!.bottomRegions];
    expect(regs.some((r) => r.expansion?.cardId === 'tShrine')).toBe(true);
  });
});

describe('Rivals UI: the Duel of the Princes set choice', () => {
  afterEach(() => cleanup());

  it('asks the player to choose a Theme Set and sends the choice', () => {
    const undoReady = withReadySets(['eraOfIntrigue']);
    try {
      const g = rivals('duelOfThePrinces');
      expect(g.rivals.pending[0]?.kind).toBe('duelSet');
      const view = show(g);
      expect(view.container.textContent).toContain('Choose 1 Theme Set');
      fireEvent.click(view.getByText('The Era of Intrigue'));
      fireEvent.click(view.getByText('Choose The Era of Intrigue'));
      const after = useGameStore.getState().game as RivalsGame;
      expect(after.rivals.themeSets).toEqual(['eraOfIntrigue']);
      expect(after.rivals.pending[0]).toMatchObject({ kind: 'duelSet', playerId: 'p1' });
    } finally {
      undoReady();
    }
  });
});
