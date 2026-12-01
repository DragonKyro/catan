import { describe, expect, it } from 'vitest';
import type { Action, RivalsChooseAction } from '@/game/types';
import { getActingPlayerId } from '@/game/helpers';
import { refreshRivalsAdvantages, rivalsResourcesOf } from '@/game/modules/rivals/state';
import {
  P0,
  P1,
  act,
  afterSetup,
  game,
  inMain,
  makeCities,
  onTurn,
  patchP,
  place,
  prin,
  roll,
  setHand,
  setRes,
  type G,
} from '@/game/modules/rivals/testSupport';
import { chooseAction } from '@/ai';

// The Rivals AI's answers to single decisions, on hand-built tables.

const choice = (s: G) => chooseAction(s, getActingPlayerId(s)) as RivalsChooseAction;

describe('Rivals AI decisions', () => {
  it('answers whoever owes the decision, even off its turn', () => {
    let s = inMain(afterSetup(game('eraOfGold')));
    s = setHand(s, P0, [{ cardId: 'pirateShip', set: 'eraOfGold' }]);
    s = setRes(s, P0, { wood: 1, sheep: 1 });
    s = place(s, P1, 0, 'above', 'brickShip');
    s = place(s, P1, 1, 'above', 'goldShip');
    s = act(s, { type: 'rivalsPlayCard', playerId: P0, cardId: 'pirateShip', settlementIndex: 0, slot: 'above' });
    expect(getActingPlayerId(s)).toBe(P1);
    expect(chooseAction(s, P0)).toBe(null);
    const a = chooseAction(s, P1)!;
    expect(a).toMatchObject({ type: 'rivalsChoose', playerId: P1 });
    expect(() => act(s, a)).not.toThrow();
  });

  it('picks the resource its next build lacks, never into a full region', () => {
    let s = inMain(game('introductory'));
    s = patchP(s, P0, (p) => ({ ...p, roadRight: true }));
    // A settlement needs wood, brick, wool and grain: grain is missing.
    s = setRes(s, P0, { wood: 1, brick: 1, sheep: 1, ore: 3 });
    const oreDie = prin(s, P0).bottomRegions.find((r) => r.resource === 'ore')!.die;
    s = roll(s, P0, oreDie, 'plentifulHarvest');
    expect(s.rivals.pending[0]).toMatchObject({ kind: 'resources', playerId: P0, reason: 'plentifulHarvest' });
    expect(choice(s).resources).toEqual(['wheat']);
  });

  it('Riots: pays the gold when it can, else gives up its least valuable unit', () => {
    const table = (gold: number) => {
      let s = afterSetup(game('eraOfTurmoil'));
      s = place(s, P0, 0, 'above', 'candamir');
      s = place(s, P0, 1, 'above', 'woolShip');
      s = setRes(s, P0, { gold, wheat: 1 });
      return roll(refreshRivalsAdvantages(s), P0, 6, 'eventCard', 'riots');
    };
    expect(choice(table(1))).toMatchObject({ playerId: P0, payGold: true });
    // Without gold: the Wool Ship goes, not the hero holding the Strength Advantage.
    expect(choice(table(0)).site).toEqual({ settlementIndex: 1, slot: 'above' });
  });

  it('Feud: names the opponent’s most valuable buildings (their victory points among them)', () => {
    let s = afterSetup(game('eraOfTurmoil'));
    s = refreshRivalsAdvantages(place(s, P0, 0, 'above', 'candamir'));
    s = makeCities(s, P1, [0]);
    s = place(s, P1, 0, 'above', 'storehouse');
    s = place(s, P1, 0, 'below', 'parishHall');
    s = place(s, P1, 0, 'above2', 'chapel', 'eraOfTurmoil');
    s = place(s, P1, 1, 'above', 'marketplace');
    s = roll(s, P0, 6, 'eventCard', 'feud');
    expect(s.rivals.pending[0]).toMatchObject({ kind: 'feudSelect', playerId: P0 });
    const sites = choice(s).sites!;
    expect(sites).toHaveLength(3);
    expect(sites).toContainEqual({ settlementIndex: 0, slot: 'above2' });
    expect(() => act(s, choice(s))).not.toThrow();
  });

  it('Sebastian: played when Feud would cost it a building', () => {
    let s = afterSetup(game('eraOfTurmoil'));
    s = refreshRivalsAdvantages(place(s, P0, 0, 'above', 'candamir'));
    s = place(s, P1, 0, 'above', 'marketplace');
    s = setHand(s, P1, [{ cardId: 'sebastian', set: 'eraOfTurmoil' }, 'abbey', 'austin']);
    s = roll(s, P0, 6, 'eventCard', 'feud');
    expect(s.rivals.pending[0]).toMatchObject({ kind: 'sebastian', playerId: P1 });
    expect(choice(s)).toMatchObject({ playerId: P1, use: true });
  });

  it('Traitor: takes the card most useful to it', () => {
    let s = inMain(afterSetup(game('eraOfTurmoil')));
    s = makeCities(s, P0, [0]);
    s = place(s, P0, 0, 'above2', 'hedgeTavern', 'eraOfTurmoil', { fromFaceUp: true });
    s = setHand(s, P0, [{ cardId: 'traitor', set: 'eraOfTurmoil' }]);
    s = setHand(s, P1, ['relocation', { cardId: 'largeFestivalHall', set: 'eraOfTurmoil' }, 'storehouse']);
    s = act(s, { type: 'rivalsPlayCard', playerId: P0, cardId: 'traitor' });
    expect(s.rivals.pending[0]).toMatchObject({ kind: 'handPick', playerId: P0, reason: 'traitor' });
    expect(choice(s).handIndices).toEqual([1]);
  });

  it('Brigitta: chooses the number that fills its own empty regions', () => {
    let s = onTurn(game('introductory'), P0, 'rollOrPlayKnight');
    s = setHand(s, P0, ['brigitta', 'abbey', 'austin']);
    s = setRes(s, P0, { gold: 0 });
    // Two of our regions on a 4; the opponent has nothing on it.
    s = patchP(s, P0, (p) => ({
      ...p,
      topRegions: p.topRegions.map((r) => (r.resource === 'wheat' ? { ...r, die: 4 } : r.die === 4 ? { ...r, die: 6 } : r)),
      bottomRegions: p.bottomRegions.map((r) => (r.resource === 'ore' ? { ...r, die: 4 } : r.die === 4 ? { ...r, die: 5 } : r)),
    }));
    s = patchP(s, P1, (p) => ({
      ...p,
      topRegions: p.topRegions.map((r) => (r.die === 4 ? { ...r, die: 2 } : r)),
      bottomRegions: p.bottomRegions.map((r) => (r.die === 4 ? { ...r, die: 2 } : r)),
    }));
    const a = chooseAction(s, P0) as Action;
    expect(a).toMatchObject({ type: 'rivalsPlayCard', cardId: 'brigitta', die: 4 });
    s = act(s, a);
    s = act(s, chooseAction(s, P0)!);
    expect(s.rivals.productionDie).toBe(4);
    expect(rivalsResourcesOf(prin(s, P0))).toMatchObject({ wheat: 1, ore: 1 });
  });

  it('end of the turn: draws up to the limit, then passes the turn', () => {
    let s = inMain(afterSetup(game('eraOfGold')));
    s = setHand(s, P0, []);
    s = setRes(s, P0, {});
    s = act(s, chooseAction(s, P0)!);
    expect(s.phase).toBe('rivalsEndOfTurn');
    for (let i = 0; i < 5 && s.currentPlayerIndex === 0; i++) s = act(s, chooseAction(s, P0)!);
    expect(s.currentPlayerIndex).toBe(1);
    expect(prin(s, P0).hand).toHaveLength(3);
  });
});
