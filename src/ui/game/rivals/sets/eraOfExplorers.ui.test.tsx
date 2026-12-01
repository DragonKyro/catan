import '@/test/ruleSetUi'; // the Rivals game-screen pieces (ruleSetUi.ts)
// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { render, fireEvent, cleanup, act } from '@testing-library/react';
import type { PlayerId } from '@/game/types';
import type { RivalsGame } from '@/game/modules/rivals/state';
import { explorersOf, withExplorers, type ExplorersCell, type ExplorersPlayer } from '@/game/modules/rivals/sets/eraOfExplorers/sea';
import { P0, P1, afterSetup, game, inMain, makeCities, patchP, place, rngFor, setHand, setRes, type G } from '@/game/modules/rivals/testSupport';
import { rollDie } from '@/game/rng';
import { useGameStore } from '@/store/gameStore';
import { ActionBar } from '@/ui/panels/ActionBar';
import { RivalsBoard } from '../RivalsBoard';
import { useRivalsUi } from '../rivalsUi';

// Every Era of Explorers card and decision through the rendered controls,
// from crafted positions: the action cards' forms (Ambassador, Broadside,
// Navigator, Cartographer), the Shipyard's ability, the sea area's buttons
// and each prompt the discoveries and missions raise.

const X = 'eraOfExplorers' as const;
const setX = (s: G, pid: PlayerId, fn: (x: ExplorersPlayer) => ExplorersPlayer): G => patchP(s, pid, (p) => withExplorers(p, fn(explorersOf(p)!)));
const cellsAs = (s: G, pid: PlayerId, cells: Array<(Partial<ExplorersCell> & { cardId: string }) | null>): G =>
  setX(s, pid, (x) => ({ ...x, sea: x.sea.map((c, i) => (cells[i] ? { faceUp: false, level: 0, ...cells[i] } : c)) }));
const sea = (pid: PlayerId) => explorersOf((useGameStore.getState().game as RivalsGame).rivals.principalities[pid])!;
const now = () => useGameStore.getState().game as RivalsGame;
function withSail(s: G, pid: PlayerId, n: number): G {
  const sites = [[0, 'above'], [0, 'below'], [1, 'above'], [1, 'below']] as const;
  for (let i = 0; i < n; i++) s = place(s, pid, sites[i]![0], sites[i]![1], 'sailmakersShop', X);
  return s;
}
const rngDie = (d: number) => rngFor((st) => rollDie(st)[0] === d);

function mount(s: G) {
  useGameStore.setState({ game: s, handoffPending: false, handoffAcknowledgedForPlayer: P0, error: null, uiMode: { kind: 'idle' } });
  useRivalsUi.setState({ compose: null, pick: null });
  return render(
    <div className="gameview-board">
      <RivalsBoard />
      <ActionBar />
    </div>,
  ).container;
}

const buttons = (root: Element, re: RegExp) => [...root.querySelectorAll('button')].filter((b) => re.test(b.textContent ?? '')) as HTMLButtonElement[];
const dialog = (root: Element) => root.querySelector('[role="dialog"]') as HTMLElement;
const primary = (root: Element) => [...dialog(root).querySelectorAll('.dialog-footer .btn-primary')].pop() as HTMLButtonElement;
const option = (root: Element, re: RegExp) => [...dialog(root).querySelectorAll('.rv-option')].find((b) => re.test(b.textContent ?? '')) as HTMLButtonElement;
// The Play… / Build… button on a hand card.
function playFromHand(root: Element, name: string) {
  const card = [...root.querySelectorAll('.rv-hand .rv-card')].find((c) => c.querySelector('.rv-card-name')?.textContent === name)!;
  fireEvent.click(card.querySelector('.btn-primary')!);
}
function seaButton(root: Element, owner: PlayerId, cell: number, re: RegExp) {
  const el = root.querySelector(`[data-rv-owner="${owner}"] [data-rv-sea-cell="${cell}"]`)!;
  return [...el.querySelectorAll('button')].find((b) => re.test(b.textContent ?? '')) as HTMLButtonElement | undefined;
}
const noError = () => expect(useGameStore.getState().error).toBeNull();

describe('The Era of Explorers UI — cards and decisions', () => {
  afterEach(() => cleanup());

  it('discovering from the sea area: the Bards (take a unit), then a mission to it next turn', () => {
    let s = withSail(inMain(afterSetup(game(X, 2))), P0, 1);
    s = cellsAs(s, P0, [null, null, null, { cardId: 'islandOfTheBards' }]);
    s = setHand(s, P1, ['candamir', 'marketplace']);
    const root = mount(s);
    expect(seaButton(root, P1, 3, /Discover/)).toBeUndefined();
    fireEvent.click(seaButton(root, P0, 3, /Discover/)!);
    noError();
    expect(dialog(root).querySelector('.dialog-title')?.textContent).toBe('Island of the Bards');
    fireEvent.click(dialog(root).querySelector('.rv-card-pick')!);
    fireEvent.click(primary(root));
    noError();
    expect(now().rivals.principalities[P0]!.hand.map((c) => c.cardId)).toContain('candamir');
  });

  it('a pirate: the prompt pays, fights or plays Lars', () => {
    let s = withSail(inMain(afterSetup(game(X, 2))), P0, 1);
    s = place(s, P0, 1, 'above', 'armory', X);
    s = cellsAs(s, P0, [null, null, null, { cardId: 'cimmarone' }]);
    s = setHand(setRes(s, P0, { gold: 1 }), P0, [{ cardId: 'lars', set: X }]);
    const root = mount(s);
    fireEvent.click(seaButton(root, P0, 3, /Discover/)!);
    expect(dialog(root).querySelector('.dialog-title')?.textContent).toMatch(/Cimmarone/);
    fireEvent.click(buttons(dialog(root), /Play Lars/)[0]!);
    noError();
    expect(sea(P0).sea[3]!.level).toBe(1);
    // The bounty: 1 resource of choice.
    fireEvent.click(dialog(root).querySelector('button[aria-label="More ore"]')!);
    fireEvent.click(primary(root));
    noError();
  });

  it('the Merchants trade and the Forgotten Tribe’s extra mission', () => {
    let s = withSail(inMain(afterSetup(game(X, 4))), P0, 2);
    s = cellsAs(s, P0, [{ cardId: 'islandOfTheBards', faceUp: true }, null, null, { cardId: 'islandOfTheForgottenTribe' }, { cardId: 'islandOfTheMerchants' }]);
    s = setRes(s, P0, { wheat: 2, ore: 1 });
    s = setX(s, P0, (x) => ({ ...x, ships: x.ships.map(() => ({ built: true, at: null })) }));
    const root = mount(s);
    fireEvent.click(seaButton(root, P0, 3, /Discover/)!);
    expect(dialog(root).querySelector('.dialog-title')?.textContent).toBe('Island of the Forgotten Tribe');
    fireEvent.click(option(root, /Island of the Bards/));
    fireEvent.click(primary(root));
    noError();
    expect(sea(P0).sea[0]!.level).toBe(1);
    // Next turn: the Merchants.
    act(() => useGameStore.setState({ game: setX(inMain(now(), P0), P0, (x) => ({ ...x, turn: undefined, ships: x.ships.map(() => ({ built: true, at: null })) })) }));
    fireEvent.click(seaButton(root, P0, 4, /Discover/)!);
    expect(dialog(root).querySelector('.dialog-title')?.textContent).toBe('Island of the Merchants');
    fireEvent.click(dialog(root).querySelector('button[aria-label="More brick"]')!);
    fireEvent.click(dialog(root).querySelector('button[aria-label="More lumber"]')!);
    fireEvent.click(primary(root));
    noError();
  });

  it('a lost fight with a Cannon Foundry offers the repeat', () => {
    let s = makeCities(withSail(inMain(afterSetup(game(X, 5))), P0, 1), P0, [1]);
    s = place(s, P0, 1, 'above2', 'cannonFoundry', X);
    s = cellsAs(setRes(s, P0, {}), P0, [null, null, null, { cardId: 'jean' }]);
    s = { ...s, rngState: rngDie(1) };
    const root = mount(s);
    fireEvent.click(seaButton(root, P0, 3, /Discover/)!);
    expect(dialog(root).querySelector('.dialog-title')?.textContent).toBe('Cannon Foundry');
    fireEvent.click(primary(root));
    noError();
  });

  it('Broadside, Ambassador, Navigator and Cartographer through their forms', () => {
    let s = inMain(afterSetup(game(X, 6)));
    s = withSail(s, P0, 2);
    s = place(place(s, P0, 1, 'above', 'armory', X), P0, 1, 'below', 'armory', X);
    s = cellsAs(s, P0, [{ cardId: 'islandOfTheScholars', faceUp: true, level: 1 }, null, null, { cardId: 'islandOfTheBards', faceUp: true }]);
    s = cellsAs(s, P1, [{ cardId: 'islandOfTheMerchants', faceUp: true, level: 2 }]);
    s = setRes(s, P0, { wheat: 3 });
    s = setHand(s, P0, ['broadside', 'ambassador', 'navigator', 'cartographer'].map((cardId) => ({ cardId, set: X })));
    const root = mount(s);
    // Broadside: turn the opponent's Merchants back.
    playFromHand(root, 'Broadside');
    fireEvent.click(option(root, /Turn back Island of the Merchants/));
    fireEvent.click(primary(root));
    noError();
    expect(sea(P1).sea[0]!.level).toBe(1);
    // Ambassador: the Scholars' advantage again, then its prompt.
    playFromHand(root, 'Ambassador');
    fireEvent.click(primary(root));
    noError();
    expect(dialog(root).querySelector('.dialog-title')?.textContent).toBe('Island of the Scholars');
    fireEvent.click(dialog(root).querySelector('.rv-option')!);
    fireEvent.click(buttons(dialog(root), /^Look through/)[0]!);
    fireEvent.click(dialog(root).querySelector('.rv-card-pick')!);
    fireEvent.click(primary(root));
    noError();
    // A mission to the Bards, then the Navigator sends the ship home for a second one.
    fireEvent.click(seaButton(root, P0, 3, /^Mission$/)!);
    noError();
    playFromHand(root, 'Navigator');
    fireEvent.click(primary(root));
    noError();
    expect(sea(P0).ships[0]!.at).toBeNull();
    act(() => useGameStore.setState({ game: setRes(now(), P0, { wheat: 2 }) }));
    fireEvent.click(seaButton(root, P0, 3, /^Mission$/)!);
    noError();
    expect(sea(P0).sea[3]!.level).toBe(2);
    // Cartographer: look at 1 card, then don't switch.
    playFromHand(root, 'Cartographer');
    fireEvent.click(primary(root));
    noError();
    fireEvent.click(dialog(root).querySelector('.rv-option')!);
    fireEvent.click(primary(root));
    noError();
    expect(dialog(root).querySelector('.dialog-title')?.textContent).toBe('Cartographer');
    fireEvent.click(buttons(dialog(root), /Don.t switch/)[0]!);
    noError();
    expect(sea(P0).peeked).toHaveLength(1);
  });

  it('the ⛵ Ship button and the Shipyard’s ability', () => {
    let s = setRes(inMain(afterSetup(game(X, 7))), P0, { wood: 2, sheep: 1, brick: 1, ore: 1 });
    s = { ...s, rivals: { ...s.rivals, principalities: { ...s.rivals.principalities, [P0]: { ...s.rivals.principalities[P0]!, bottomRegions: s.rivals.principalities[P0]!.bottomRegions.map((r, i) => (i === 0 ? { ...r, expansion: { cardId: 'shipyard', set: X, fromFaceUp: true } } : r)) } } } };
    const root = mount(s);
    fireEvent.click(buttons(root.querySelector('.actionbar')!, /Ship$/)[0]!);
    noError();
    expect(sea(P0).ships.filter((x) => x.built)).toHaveLength(2);
    fireEvent.click(buttons(root.querySelector('.actionbar')!, /^⚙ Shipyard/)[0]!);
    const d = dialog(root);
    fireEvent.click([...d.querySelectorAll('.rv-choice')].find((b) => /Ore/.test(b.textContent ?? ''))!);
    fireEvent.click([...d.querySelectorAll('.rv-choice')].filter((b) => /Wool/.test(b.textContent ?? '')).pop()!);
    fireEvent.click(primary(root));
    noError();
    expect(now().rivals.usedThisTurn?.shipyard).toBe(1);
  });
});
