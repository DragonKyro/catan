import '@/test/ruleSetUi'; // the Rivals game-screen pieces (ruleSetUi.ts)
// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, fireEvent, cleanup, within } from '@testing-library/react';
import { createGame } from '@/game/createGame';
import type { GameState, RivalsCardRef, RivalsPending } from '@/game/types';
import { RIVALS_CARDS, RIVALS_EXPANSION_ID } from '@/game/modules/rivals/catalogue';
import type { RivalsGame } from '@/game/modules/rivals/state';
import { useGameStore } from '@/store/gameStore';
import { ActionBar } from '@/ui/panels/ActionBar';
import { RivalsBoard } from './RivalsBoard';
import { useRivalsUi } from './rivalsUi';

// p0 is the human at this device, p1 an AI.
function rivals(scenarioId = 'introductory'): RivalsGame {
  return createGame({
    playerNames: ['Ann', 'Bot'],
    playerTypes: ['human', 'ai'],
    seed: 3,
    randomizeTurnOrder: false,
    settings: { expansions: [RIVALS_EXPANSION_ID], rivalsScenarioId: scenarioId },
  }) as RivalsGame;
}

const basic = (cardId: string): RivalsCardRef => ({ cardId, set: 'basic' });

// Known hands: the opponent's cards must never be named on p0's screen.
const OPP_HAND = ['candamir', 'harald', 'oreShip'];
function withHands(g: RivalsGame, mine: string[]): RivalsGame {
  return {
    ...g,
    rivals: {
      ...g.rivals,
      principalities: {
        ...g.rivals.principalities,
        p0: { ...g.rivals.principalities.p0!, hand: mine.map(basic) },
        p1: { ...g.rivals.principalities.p1!, hand: OPP_HAND.map(basic) },
      },
      // The draw stacks hold cards nobody may see either.
      drawStacks: g.rivals.drawStacks.map((st) => ({ ...st, cards: ['siglind', 'inga', ...st.cards.slice(2)] })),
    },
  };
}

function decide(g: RivalsGame, pending: RivalsPending[]): RivalsGame {
  return {
    ...g,
    phase: 'rivalsDecision',
    hasRolledThisTurn: true,
    rivals: { ...g.rivals, pending, resumePhase: 'main' },
  };
}

function show(game: GameState) {
  useGameStore.setState({ game, handoffPending: false, handoffAcknowledgedForPlayer: 'p0', error: null });
  return render(
    <div className="gameview-board">
      <RivalsBoard />
    </div>,
  );
}

function expectNoHiddenNames(text: string) {
  for (const id of [...OPP_HAND, 'siglind', 'inga']) {
    expect(text).not.toContain(RIVALS_CARDS[id]!.name);
  }
}

describe('Rivals for Catan UI', () => {
  beforeEach(() => {
    useRivalsUi.setState({ compose: null, pick: null });
  });
  afterEach(() => cleanup());

  it('shows both principalities but never the opponent’s hand or the draw stacks', () => {
    const g = withHands(rivals(), ['abbey', 'storehouse', 'goldsmith']);
    const { container } = show(g);
    const text = container.textContent ?? '';
    expect(text).toContain('Abbey');
    expect(text).toContain('Storehouse');
    expect(text).toContain('3 cards (limit 3)');
    // Regions with their die numbers on both sides.
    expect(container.querySelectorAll('.rv-region').length).toBe(12);
    expectNoHiddenNames(text);
  });

  it('a resource decision: explains why, lets the decider pick, and sends rivalsChoose', () => {
    const g = decide(withHands(rivals(), ['abbey', 'storehouse', 'goldsmith']), [
      { kind: 'resources', playerId: 'p0', reason: 'plentifulHarvest', count: 1, min: 1 },
    ]);
    const { container, getByRole, getAllByLabelText } = show(g);
    const dialog = getByRole('dialog');
    expect(dialog.textContent).toContain('Plentiful Harvest');
    expectNoHiddenNames(container.textContent ?? '');
    fireEvent.click(getAllByLabelText('More ore')[0]!);
    fireEvent.click(within(dialog).getByText('Take 1'));
    const after = useGameStore.getState().game as RivalsGame;
    expect(after.rivals.pending).toHaveLength(0);
    expect(after.phase).toBe('main');
  });

  it("the opponent's decision: tells who is deciding, with no controls here", () => {
    const g = decide(withHands(rivals(), ['abbey']), [
      { kind: 'resources', playerId: 'p1', reason: 'celebration', count: 1, min: 1 },
    ]);
    const { container, queryByRole } = show(g);
    expect(queryByRole('dialog')).toBeNull();
    expect(container.querySelector('.rv-status')!.textContent).toContain('Bot is choosing resources (Celebration)');
  });

  it("Traitor's hand pick shows the victim's hand to the picker only", () => {
    const g = decide(withHands(rivals(), ['abbey']), [
      { kind: 'handPick', playerId: 'p0', victimId: 'p1', reason: 'traitor' },
    ]);
    const { getByRole } = show(g);
    const dialog = getByRole('dialog');
    expect(dialog.textContent).toContain('Candamir');
    fireEvent.click(within(dialog).getByText('Candamir'));
    fireEvent.click(within(dialog).getByText('Take this card'));
    const after = useGameStore.getState().game as RivalsGame;
    expect(after.rivals.principalities.p0!.hand.map((c) => c.cardId)).toContain('candamir');
  });

  it('a loseCard decision offers the listed sites (and the board cells) plus paying gold', () => {
    let g = withHands(rivals(), ['abbey']);
    const p0 = g.rivals.principalities.p0!;
    g = {
      ...g,
      rivals: {
        ...g.rivals,
        principalities: {
          ...g.rivals.principalities,
          p0: {
            ...p0,
            settlements: p0.settlements.map((s, i) =>
              i === 0 ? { ...s, slots: { above: { cardId: 'austin', set: 'basic' as const } } } : s,
            ),
          },
        },
      },
    };
    g = decide(g, [
      { kind: 'loseCard', playerId: 'p0', reason: 'riots', options: [{ settlementIndex: 0, slot: 'above' }], payGold: 1 },
    ]);
    const { getByRole, container } = show(g);
    const dialog = getByRole('dialog');
    expect(dialog.textContent).toContain('Pay 1 gold');
    // The site is clickable on the board too.
    const cell = container.querySelector('.rv-site.is-pickable') as HTMLElement;
    expect(cell).not.toBeNull();
    fireEvent.click(cell);
    fireEvent.click(within(dialog).getByText('Give up Austin'));
    const after = useGameStore.getState().game as RivalsGame;
    expect(after.rivals.principalities.p0!.settlements[0]!.slots.above).toBeUndefined();
  });

  it('end of turn: draw from a chosen stack, then the exchange step; Done passes the turn', () => {
    const base = withHands(rivals(), ['abbey', 'storehouse']);
    const g: RivalsGame = { ...base, phase: 'rivalsEndOfTurn', hasRolledThisTurn: true };
    const { getByRole, container } = show(g);
    const dialog = getByRole('dialog');
    expect(dialog.textContent).toContain('replenish your hand');
    expect(dialog.textContent).toContain("can’t be played until your next turn");
    expectNoHiddenNames(container.textContent ?? '');
    fireEvent.click(within(dialog).getByText(/Draw from Basic Set 1/));
    const after = useGameStore.getState().game as RivalsGame;
    expect(after.rivals.principalities.p0!.hand).toHaveLength(3);
    // At the limit: the exchange offer and Done.
    const dialog2 = getByRole('dialog');
    expect(dialog2.textContent).toContain('Exchange a card');
    fireEvent.click(within(dialog2).getByText(/Done — pass the turn/));
    const passed = useGameStore.getState().game as RivalsGame;
    expect(passed.currentPlayerIndex).toBe(1);
    expect(passed.phase).toBe('rollOrPlayKnight');
  });

  it('the action bar ends the Action phase and offers center builds', () => {
    const g: GameState = { ...withHands(rivals(), ['abbey']), phase: 'main', hasRolledThisTurn: true };
    useGameStore.setState({ game: g, handoffPending: false, handoffAcknowledgedForPlayer: 'p0', error: null });
    const { getByText, queryByText } = render(<ActionBar />);
    expect(getByText('🛣 Road')).toBeTruthy();
    // Introductory Game: no removing cards.
    expect(queryByText('✕ Remove')).toBeNull();
    fireEvent.click(getByText('End Action phase ▸'));
    expect(useGameStore.getState().game!.phase).toBe('rivalsEndOfTurn');
  });

  it('Theme Game set-up: look through each Basic Set stack, then take 3 cards from one', () => {
    const g = rivals('eraOfGold');
    expect(g.phase).toBe('rivalsSetup');
    const { getByRole } = show(g);
    const dialog = getByRole('dialog');
    const basics = g.rivals.drawStacks.filter((st) => st.set === 'basic');
    expect(dialog.textContent).toContain('Choose your starting cards');
    expect(within(dialog).getAllByRole('tab')).toHaveLength(basics.length);
    // The first stack is open; the second one can be looked at too.
    expect(dialog.querySelectorAll('.rv-card-pick').length).toBe(basics[0]!.cards.length);
    fireEvent.click(within(dialog).getAllByRole('tab')[1]!);
    const cards = getByRole('dialog').querySelectorAll('.rv-card-pick');
    expect(cards.length).toBe(basics[1]!.cards.length);
    expect(getByRole('dialog').textContent).toContain(RIVALS_CARDS[basics[1]!.cards[0]!]!.name);
    [0, 1, 2].forEach((i) => fireEvent.click(cards[i]!));
    fireEvent.click(within(getByRole('dialog')).getByText(/Take 3\/3 from Basic Set 2/));
    const after = useGameStore.getState().game as RivalsGame;
    expect(after.rivals.principalities.p0!.hand.map((c) => c.cardId)).toEqual(basics[1]!.cards.slice(0, 3));
    expect(after.rivals.pending[0]?.playerId).toBe('p1');
  });

  it('a new settlement: the 2 drawn regions show face up, Keep or Swap', () => {
    // Make the top two regions of the stack differ so the engine asks.
    let g: GameState = withHands(rivals(), []);
    const deck = [...(g as RivalsGame).rivals.regionDeck];
    const a = deck.findIndex((r) => r.resource === 'ore');
    const b = deck.findIndex((r) => r.resource === 'wood');
    const rest = deck.filter((_, i) => i !== a && i !== b);
    const p0 = (g as RivalsGame).rivals.principalities.p0!;
    g = {
      ...g,
      phase: 'main',
      hasRolledThisTurn: true,
      rivals: {
        ...(g as RivalsGame).rivals,
        // The top of the stack is the end of the list: wood drawn first.
        regionDeck: [...rest, deck[a]!, deck[b]!],
        principalities: {
          ...(g as RivalsGame).rivals.principalities,
          p0: {
            ...p0,
            roadRight: true,
            topRegions: p0.topRegions.map((r) => ({ ...r, stored: 2 })),
            bottomRegions: p0.bottomRegions.map((r) => ({ ...r, stored: 2 })),
          },
        },
      },
    } as RivalsGame;
    useGameStore.setState({ game: g, handoffPending: false, handoffAcknowledgedForPlayer: 'p0', error: null });
    const view = render(
      <div className="gameview-board">
        <RivalsBoard />
        <ActionBar />
      </div>,
    );
    fireEvent.click(view.getByText(/Settle$/));
    fireEvent.click(within(view.getByRole('dialog')).getByText(/Build settlement/));
    expect(useGameStore.getState().error).toBeNull();
    const asked = useGameStore.getState().game as RivalsGame;
    expect(asked.rivals.pending[0]?.kind).toBe('placeRegions');
    const dialog = view.getByRole('dialog');
    expect(dialog.textContent).toContain('Place your new regions');
    expect(dialog.textContent).toContain('Forest');
    expect(dialog.textContent).toContain('Mountains');
    // Both new cells are marked on the board.
    expect(view.container.querySelectorAll('[data-rv-owner="p0"] .rv-region.is-picked').length).toBe(2);
    const col = asked.rivals.principalities.p0!.topRegions.length - 1;
    const topBefore = asked.rivals.principalities.p0!.topRegions[col]!.resource;
    fireEvent.click(within(dialog).getByText(/Swap them/));
    const after = (useGameStore.getState().game as RivalsGame).rivals.principalities.p0!;
    expect(after.bottomRegions[col]!.resource).toBe(topBefore);
    expect((useGameStore.getState().game as RivalsGame).rivals.pending).toHaveLength(0);
  });

  it('playing a hand card opens its prompt with the legal building sites', () => {
    let g: GameState = withHands(rivals(), ['storehouse']);
    // Pay for it, in the Action phase.
    g = {
      ...g,
      phase: 'main',
      hasRolledThisTurn: true,
    };
    const { getByText, getByRole, container } = show(g);
    fireEvent.click(getByText('Build…'));
    const dialog = getByRole('dialog');
    expect(dialog.textContent).toContain('Build Storehouse');
    // 2 settlements × above / below.
    expect(container.querySelectorAll('.rv-site.is-pickable').length).toBe(4);
    fireEvent.click(container.querySelectorAll('.rv-site.is-pickable')[0]!);
    fireEvent.click(within(dialog).getByText(/^Build \(/));
    const after = useGameStore.getState().game as RivalsGame;
    const placed = after.rivals.principalities.p0!.settlements.flatMap((s) => Object.values(s.slots));
    expect(placed.map((x) => x?.cardId)).toContain('storehouse');
  });
});

// ---------------------------------------------------------------------------
// Card prompts the random playthrough rarely reaches.

type Patch = (g: RivalsGame) => RivalsGame;

// Every region full (3 each, gold included), in p0's Action phase.
function rich(g: RivalsGame): RivalsGame {
  const fill = (pid: string) => {
    const p = g.rivals.principalities[pid]!;
    return {
      ...p,
      topRegions: p.topRegions.map((r) => ({ ...r, stored: 3 })),
      bottomRegions: p.bottomRegions.map((r) => ({ ...r, stored: 3 })),
    };
  };
  return {
    ...g,
    phase: 'main',
    hasRolledThisTurn: true,
    rivals: { ...g.rivals, pending: [], principalities: { ...g.rivals.principalities, p0: fill('p0'), p1: fill('p1') } },
  };
}

function place(
  pid: string,
  settlementIndex: number,
  slot: 'above' | 'below' | 'above2' | 'below2',
  cardId: string,
  city = false,
): Patch {
  return (g) => {
    const p = g.rivals.principalities[pid]!;
    return {
      ...g,
      rivals: {
        ...g.rivals,
        principalities: {
          ...g.rivals.principalities,
          [pid]: {
            ...p,
            settlements: p.settlements.map((s, i) =>
              i === settlementIndex
                ? { ...s, isCity: s.isCity || city, slots: { ...s.slots, [slot]: { cardId, set: 'basic' as const } } }
                : s,
            ),
          },
        },
      },
    };
  };
}

function hand(pid: string, cards: string[]): Patch {
  return (g) => ({
    ...g,
    rivals: {
      ...g.rivals,
      principalities: {
        ...g.rivals.principalities,
        [pid]: { ...g.rivals.principalities[pid]!, hand: cards.map(basic) },
      },
    },
  });
}

const build = (...patches: Patch[]): RivalsGame => patches.reduce((g, f) => f(g), rich(rivals('duelOfThePrinces')));

function openCard(view: ReturnType<typeof show>, name: string): HTMLElement {
  const card = [...view.container.querySelectorAll('.rv-hand .rv-card')].find((c) => c.textContent?.includes(name))!;
  fireEvent.click(card.querySelector('.btn-primary')!);
  return view.getByRole('dialog');
}

const current = () => useGameStore.getState().game as RivalsGame;

function showWithBar(g: GameState) {
  useGameStore.setState({ game: g, handoffPending: false, handoffAcknowledgedForPlayer: 'p0', error: null });
  return render(
    <div className="gameview-board">
      <RivalsBoard />
      <ActionBar />
    </div>,
  );
}

describe('Rivals for Catan UI — card prompts', () => {
  beforeEach(() => {
    useRivalsUi.setState({ compose: null, pick: null });
  });
  afterEach(() => cleanup());

  it('trade: 3:1 with the supply', () => {
    const g = build(hand('p0', []), (x) => {
      const p0 = x.rivals.principalities.p0!;
      return {
        ...x,
        rivals: {
          ...x.rivals,
          principalities: {
            ...x.rivals.principalities,
            p0: { ...p0, topRegions: p0.topRegions.map((r) => (r.resource === 'wood' ? { ...r, stored: 0 } : r)) },
          },
        },
      };
    });
    const view = showWithBar(g);
    fireEvent.click(view.getByText(/⇄ Trade/));
    const dialog = view.getByRole('dialog');
    fireEvent.click(within(dialog).getByText(/3 ore \(3:1\)/));
    // Only lumber has room (every other region is full).
    const radios = within(dialog).getAllByRole('radio') as HTMLButtonElement[];
    expect(radios.filter((r) => !r.disabled).map((r) => r.textContent)).toEqual([expect.stringContaining('Lumber')]);
    fireEvent.click(within(dialog).getByRole('radio', { name: /Lumber/ }));
    fireEvent.click(within(dialog).getByText(/Trade 3 ore → 1 lumber/));
    expect(useGameStore.getState().error).toBeNull();
    const p0 = current().rivals.principalities.p0!;
    const total = (r: string) => [...p0.topRegions, ...p0.bottomRegions].filter((x) => x.resource === r).reduce((n, x) => n + x.stored, 0);
    expect(total('ore')).toBe(0);
    expect(total('wood')).toBe(1);
    // The trade window stays open for the next trade.
    expect(view.getByRole('dialog').textContent).toContain('Trade');
  });

  it('settlement with a Scout: the region stack shows only once the Scout is played', () => {
    const g = build(hand('p0', ['scout']), (x) => ({
      ...x,
      rivals: {
        ...x.rivals,
        principalities: { ...x.rivals.principalities, p0: { ...x.rivals.principalities.p0!, roadRight: true } },
      },
    }));
    const view = showWithBar(g);
    fireEvent.click(view.getByText(/Settle$/));
    const dialog = view.getByRole('dialog');
    expect(dialog.querySelectorAll('.rv-region-pickgrid').length).toBe(0);
    fireEvent.click(within(dialog).getByText(/Play your Scout/));
    const regions = dialog.querySelectorAll('.rv-region-pickgrid button');
    expect(regions.length).toBe(g.rivals.regionDeck.length);
    fireEvent.click(regions[4]!);
    fireEvent.click(regions[7]!);
    fireEvent.click(within(dialog).getByText(/Build settlement/));
    expect(useGameStore.getState().error).toBeNull();
    const p0 = current().rivals.principalities.p0!;
    expect(p0.settlements).toHaveLength(3);
    expect(p0.topRegions[3]!.resource).toBe(g.rivals.regionDeck[4]!.resource);
    expect(p0.bottomRegions[3]!.resource).toBe(g.rivals.regionDeck[7]!.resource);
    expect(p0.hand.some((c) => c.cardId === 'scout')).toBe(false);
  });

  it("Arsonist: pick the opponent's building on their principality", () => {
    const g = build(
      hand('p0', ['arsonist']),
      place('p0', 0, 'above', 'hedgeTavern', true),
      place('p1', 1, 'below', 'storehouse'),
    );
    const view = show(g);
    const dialog = openCard(view, 'Arsonist');
    const target = view.container.querySelector('[data-rv-owner="p1"] .rv-site.is-pickable') as HTMLElement;
    expect(target).not.toBeNull();
    fireEvent.click(target);
    fireEvent.click(within(dialog).getByText(/^Play$/));
    expect(useGameStore.getState().error).toBeNull();
    expect(current().rivals.principalities.p1!.settlements[1]!.slots.below).toBeUndefined();
  });

  it('Brigands: one type and a count no larger than one region can hold', () => {
    const g = build(hand('p0', ['brigands']), (x) => {
      const p0 = x.rivals.principalities.p0!;
      return {
        ...x,
        rivals: {
          ...x.rivals,
          strengthHolder: 'p0',
          principalities: {
            ...x.rivals.principalities,
            p0: { ...p0, topRegions: p0.topRegions.map((r) => (r.resource === 'gold' ? { ...r, stored: 1 } : r)) },
          },
        },
      };
    });
    const view = show(g);
    const dialog = openCard(view, 'Brigands');
    fireEvent.click(within(dialog).getByRole('radio', { name: /Gold/ }));
    // The Gold Field holds 1, so 2 more fit; 3 is too many.
    expect((within(dialog).getByText('3') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(dialog).getByText('2'));
    fireEvent.click(within(dialog).getByText(/^Play$/));
    expect(useGameStore.getState().error).toBeNull();
  });

  it('Relocation: swap 2 regions picked on the board', () => {
    const g = build(hand('p0', ['relocation']));
    const before = g.rivals.principalities.p0!;
    const view = show(g);
    const dialog = openCard(view, 'Relocation');
    const cells = view.container.querySelectorAll('[data-rv-owner="p0"] .rv-region.is-pickable');
    expect(cells.length).toBe(6);
    fireEvent.click(cells[0]!);
    fireEvent.click(cells[cells.length - 1]!);
    fireEvent.click(within(dialog).getByText(/^Play$/));
    expect(useGameStore.getState().error).toBeNull();
    const after = current().rivals.principalities.p0!;
    const ids = (p: typeof after) => [...p.topRegions, ...p.bottomRegions].map((r) => r.id);
    expect(ids(after)).not.toEqual(ids(before));
    expect([...ids(after)].sort()).toEqual([...ids(before)].sort());
  });

  it('Guido: the whole discard pile to choose from', () => {
    const g = build(hand('p0', ['guido']), place('p1', 0, 'above', 'abbey', true), (x) => ({
      ...x,
      rivals: { ...x.rivals, discardPile: [basic('goldsmith'), basic('relocation')] },
    }));
    const view = show(g);
    const dialog = openCard(view, 'Guido');
    fireEvent.click(within(dialog).getByText('Goldsmith'));
    fireEvent.click(within(dialog).getByText(/^Play$/));
    expect(useGameStore.getState().error).toBeNull();
    expect(current().rivals.principalities.p0!.hand.map((c) => c.cardId)).toEqual(['goldsmith']);
  });

  it('end of turn: pay to choose a card from a stack you look through', () => {
    const g: RivalsGame = { ...build(hand('p0', ['abbey', 'scout', 'goldsmith'])), phase: 'rivalsEndOfTurn' };
    const view = show(g);
    let dialog = view.getByRole('dialog');
    fireEvent.click(within(dialog).getByText(/Exchange a card/));
    dialog = view.getByRole('dialog');
    fireEvent.click(within(dialog).getByText('Scout'));
    const putButtons = [...dialog.querySelectorAll('.rv-choice')].filter((b) => b.textContent === 'Basic Set 1');
    fireEvent.click(putButtons[0]!);
    fireEvent.click(within(dialog).getByText(/Pay 2 resources and choose a card/));
    fireEvent.click(within(dialog).getByText(/Basic Set 2 \(/));
    fireEvent.click(within(dialog).getAllByLabelText('More ore')[0]!);
    fireEvent.click(within(dialog).getAllByLabelText('More ore')[0]!);
    expect(dialog.querySelectorAll('.rv-card-grid').length).toBe(1); // only the hand so far
    fireEvent.click(within(dialog).getByText(/Look through Basic Set 2/));
    const stack2 = g.rivals.drawStacks.find((st) => st.id === 'basic-2')!;
    const grids = dialog.querySelectorAll('.rv-card-grid');
    const picks = grids[grids.length - 1]!.querySelectorAll('.rv-card-pick');
    expect(picks.length).toBe(stack2.cards.length);
    fireEvent.click(picks[2]!);
    fireEvent.click(within(dialog).getByText(/^Exchange$/));
    expect(useGameStore.getState().error).toBeNull();
    const after = current();
    expect(after.rivals.exchangedThisTurn).toBe(true);
    expect(after.rivals.principalities.p0!.hand.map((c) => c.cardId)).toContain(stack2.cards[2]);
  });
});

describe('Rivals for Catan UI — set-up and preview', () => {
  beforeEach(() => {
    useRivalsUi.setState({ compose: null, pick: null });
  });
  afterEach(() => cleanup());

  it('arranging regions: two clicks swap two regions, then the new rows are sent', () => {
    let g = rivals('eraOfProgress');
    // Skip both starting-hand picks.
    g = { ...g, rivals: { ...g.rivals, pending: g.rivals.pending.filter((p) => p.kind === 'arrangeRegions') } };
    const before = g.rivals.principalities.p0!;
    const { getByRole } = show(g);
    const dialog = getByRole('dialog');
    expect(dialog.textContent).toContain('Keep as dealt');
    const cells = dialog.querySelectorAll('.rv-arrange button');
    expect(cells.length).toBe(6);
    fireEvent.click(cells[0]!);
    fireEvent.click(cells[3]!);
    fireEvent.click(within(dialog).getByText('Use this arrangement'));
    const after = (useGameStore.getState().game as RivalsGame).rivals.principalities.p0!;
    expect(after.topRegions[0]!.id).toBe(before.bottomRegions[0]!.id);
    expect(after.bottomRegions[0]!.id).toBe(before.topRegions[0]!.id);
    expect((useGameStore.getState().game as RivalsGame).rivals.pending[0]?.playerId).toBe('p1');
  });

  it('the New Game preview is a read-only picture: no hands, no prompts', () => {
    const g = rivals('eraOfGold');
    useGameStore.setState({ game: null });
    const { container, queryByRole } = render(<RivalsBoard game={g} />);
    expect(queryByRole('dialog')).toBeNull();
    expect(container.querySelector('.rv-hand')).toBeNull();
    expect(container.querySelectorAll('.rv-region').length).toBe(12);
    expect(container.querySelector('.btn')).toBeNull();
  });
});
