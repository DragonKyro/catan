import { describe, expect, it } from 'vitest';
import type { Action, GameState, PlayerId, RivalsCardRef, RivalsThemeSet } from '@/game/types';
import { createGame } from '@/game/createGame';
import { applyAction } from '@/game/engine';
import { getActingPlayerId } from '@/game/helpers';
import { calculateVictoryPoints } from '@/game/scoring/points';
import { RIVALS_EXPANSION_ID } from '@/game/modules/rivals/catalogue';
import { opponentOf, type RivalsGame } from '@/game/modules/rivals/state';
import { explorersOf, withExplorers } from '@/game/modules/rivals/sets/eraOfExplorers/sea';
import { withOnlyReadySets } from '@/game/modules/rivals/testSupport';
import { chooseAction } from '@/ai';

// All-heuristic games of The Era of Explorers (the Theme Game, and a Duel
// of the Princes with the Explorers in it): each ends with a winner at the
// target, the AI never makes a move the engine refuses, its ships discover
// and go on missions, and on sampled states it decides the same when
// everything it may not look at is scrambled — the face-down sea cards
// included (both areas; its own cards it looked at with the Cartographer
// stay put).

const X = 'eraOfExplorers' as const;

interface Stats {
  turns: number;
  discoveries: number;
  missions: number;
  shipsBuilt: number;
  fights: number;
  shipsLost: number;
  levelThree: number;
  played: Record<string, number>;
  decisions: Record<string, number>;
}

function newGame(scenarioId: 'eraOfExplorers' | 'duelOfThePrinces', seed: number): RivalsGame {
  return createGame({
    playerNames: ['Red', 'Blue'],
    playerTypes: ['ai', 'ai'],
    seed,
    settings: { expansions: [RIVALS_EXPANSION_ID], rivalsScenarioId: scenarioId },
  }) as RivalsGame;
}

// Rewrite what the actor may not see: the opponent's hand and the draw
// stacks (cards swapped among the same back), the region stack, the event
// deck, the RNG, the discard pile below its top card, and every face-down
// sea card (the actor's own looked-at ones aside). What the rules let the
// actor look at right now stays (the opponent's hand for the Bards / a
// Traitor, the Basic stacks while choosing the starting hand).
function scrambleHidden(s: RivalsGame, actor: PlayerId): RivalsGame {
  const r = s.rivals;
  const opp = opponentOf(s, actor);
  const head = r.pending[0];
  const seesOppHand = (head?.kind === 'handPick' || (head?.kind === 'set' && head.handler === `${X}.bards`)) && head.playerId === actor;
  const seesStacks = head?.kind === 'startingHand' && head.playerId === actor;
  const seesDiscards = r.principalities[actor]!.hand.some((c) => c.cardId === 'guido' || c.cardId === 'gustav');
  const oppHand = r.principalities[opp]!.hand.map((c) => ({ ...c }));
  const stacks = r.drawStacks.map((st) => ({ ...st, cards: [...st.cards] }));
  const sets = new Set<RivalsThemeSet>([...stacks.map((st) => st.set), ...oppHand.map((c) => c.set)]);
  for (const set of sets) {
    if (seesStacks) break;
    const places: Array<{ get: () => string; put: (id: string) => void }> = [];
    if (!seesOppHand) {
      oppHand.forEach((c: RivalsCardRef) => {
        if (c.set === set) places.push({ get: () => c.cardId, put: (id) => (c.cardId = id) });
      });
    }
    for (const st of stacks) {
      if (st.set !== set) continue;
      st.cards.forEach((_, i) => places.push({ get: () => st.cards[i]!, put: (id) => (st.cards[i] = id) }));
    }
    const ids = places.map((pl) => pl.get()).reverse();
    places.forEach((pl, i) => pl.put(ids[i]!));
  }
  const principalities = { ...r.principalities, [opp]: { ...r.principalities[opp]!, hand: oppHand } };
  for (const pid of s.playerOrder) {
    const x = explorersOf(principalities[pid]);
    if (!x) continue;
    const known = pid === actor ? new Set(x.peeked ?? []) : new Set<number>();
    const hidden = x.sea.flatMap((c, i) => (!c.faceUp && !known.has(i) ? [i] : []));
    const ids = hidden.map((i) => x.sea[i]!.cardId).reverse();
    const sea = x.sea.map((c, i) => (hidden.includes(i) ? { ...c, cardId: ids[hidden.indexOf(i)]! } : c));
    principalities[pid] = withExplorers(principalities[pid]!, { ...x, sea });
  }
  const pile = r.discardPile;
  const discardPile = seesDiscards || pile.length < 2 ? pile : [...pile.slice(0, -1).reverse(), pile[pile.length - 1]!];
  return {
    ...s,
    rngState: (s.rngState ^ 0x5bd1e995) >>> 0,
    rivals: {
      ...r,
      principalities,
      drawStacks: stacks,
      regionDeck: [...r.regionDeck].reverse(),
      eventDeck: [...r.eventDeck].reverse(),
      discardPile,
    },
  };
}

// The parts a player fills in only after looking (allowed): dice, the cards
// picked from a stack it looked through (exchange, Library, Scholars), a
// Scout's regions.
function normalize(s: RivalsGame, a: Action | null): unknown {
  if (!a) return a;
  const out = JSON.parse(JSON.stringify(a)) as Record<string, unknown>;
  delete out.dice;
  delete out.pickIndex;
  delete out.scoutPicks;
  if (out.libraryPick) delete (out.libraryPick as Record<string, unknown>).index;
  const head = s.rivals.pending[0];
  if (a.type === 'rivalsChoose' && head?.kind === 'set' && head.handler === `${X}.scholars`) delete out.cardIndices;
  return out;
}

const bump = (m: Record<string, number>, k: string) => {
  m[k] = (m[k] ?? 0) + 1;
};

function record(st: Stats, before: RivalsGame, action: Action, after: RivalsGame): void {
  if (action.type === 'rivalsSetAction' && action.set === X) {
    if (action.action === 'discover') st.discoveries++;
    if (action.action === 'mission') st.missions++;
    if (action.action === 'buildShip') st.shipsBuilt++;
  }
  if (action.type === 'rivalsPlayCard') bump(st.played, action.cardId);
  if (action.type === 'rivalsChoose') {
    const head = before.rivals.pending[0]!;
    bump(st.decisions, head.kind === 'set' ? head.handler : head.kind);
    if (head.kind === 'set' && head.handler === `${X}.tribeMission` && action.params?.cell !== undefined) st.missions++;
  }
  if (action.type === 'endTurn' && before.phase === 'rivalsEndOfTurn') st.turns++;
  // Fights and lost ships, from the log.
  if (after.rivals.lastEvents && after.rivals.lastEvents !== before.rivals.lastEvents) {
    for (const e of after.rivals.lastEvents.events) {
      if (/^fought /.test(e.text)) st.fights++;
      if (/^lost an explorer ship/.test(e.text)) st.shipsLost++;
      if (/turned to level 3/.test(e.text)) st.levelThree++;
    }
  }
}

function play(s0: RivalsGame, onState?: (s: RivalsGame, actor: PlayerId) => void, maxSteps = 8000) {
  let s = s0;
  const st: Stats = { turns: 0, discoveries: 0, missions: 0, shipsBuilt: 0, fights: 0, shipsLost: 0, levelThree: 0, played: {}, decisions: {} };
  let steps = 0;
  while (s.phase !== 'gameOver' && steps < maxSteps) {
    steps++;
    const actor = getActingPlayerId(s);
    onState?.(s, actor);
    const action = chooseAction(s, actor);
    if (!action) throw new Error(`No AI move for ${actor} in phase ${s.phase} (step ${steps})`);
    let next: GameState;
    try {
      next = applyAction(s, action);
    } catch (e) {
      throw new Error(`Illegal AI move at step ${steps} (${s.phase}): ${JSON.stringify(action)} — ${(e as Error).message}`);
    }
    record(st, s, action, next as RivalsGame);
    s = next as RivalsGame;
  }
  const vp: Record<PlayerId, number> = {};
  for (const pid of s.playerOrder) vp[pid] = calculateVictoryPoints(s, pid, true);
  return { final: s, st, vp };
}

const runs: Stats[] = [];


describe('The Era of Explorers, all-AI', () => {
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    it(`Theme Game seed ${seed} ends with a winner at 12 VP`, () => {
      let sampled = 0;
      let checks = 0;
      const r = play(newGame('eraOfExplorers', seed), (before, actor) => {
        sampled++;
        if (sampled % 3 !== 0) return;
        expect(normalize(before, chooseAction(scrambleHidden(before, actor), actor)), `step ${sampled} (${before.phase})`).toEqual(
          normalize(before, chooseAction(before, actor)),
        );
        checks++;
      });
      expect(r.final.phase).toBe('gameOver');
      expect(r.final.winner).toBeTruthy();
      expect(r.vp[r.final.winner!]).toBeGreaterThanOrEqual(12);
      expect(checks).toBeGreaterThan(10);
      expect(r.st.discoveries).toBeGreaterThan(0);
      runs.push(r.st);
    });
  }

  it('a Duel of the Princes with the Explorers in it plays to 13 VP', () => {
    const undo = withOnlyReadySets(['eraOfGold', 'eraOfTurmoil', X]);
    try {
      for (const seed of [3, 8]) {
        const s = newGame('duelOfThePrinces', seed);
        expect(s.rivals.themeSets).toEqual(['eraOfGold', 'eraOfTurmoil', X]);
        let checks = 0;
        let sampled = 0;
        const r = play(s, (before, actor) => {
          sampled++;
          if (sampled % 5 !== 0) return;
          expect(normalize(before, chooseAction(scrambleHidden(before, actor), actor))).toEqual(normalize(before, chooseAction(before, actor)));
          checks++;
        });
        expect(r.final.rivals.themeSets).toContain(X);
        expect(explorersOf(r.final.rivals.principalities[r.final.playerOrder[0]!]!)!.cols).toBe(2);
        expect(r.final.phase).toBe('gameOver');
        expect(r.vp[r.final.winner!]).toBeGreaterThanOrEqual(13);
        expect(r.st.discoveries).toBeGreaterThan(0);
        expect(checks).toBeGreaterThan(5);
      }
    } finally {
      undo();
    }
  });

  it('used the ships and the cards across the Theme Games', () => {
    expect(runs).toHaveLength(6);
    const sum = (k: 'turns' | 'discoveries' | 'missions' | 'shipsBuilt' | 'fights' | 'shipsLost' | 'levelThree') => runs.reduce((n, t) => n + t[k], 0);
    const played: Record<string, number> = {};
    const decisions: Record<string, number> = {};
    for (const t of runs) {
      for (const [k, n] of Object.entries(t.played)) played[k] = (played[k] ?? 0) + n;
      for (const [k, n] of Object.entries(t.decisions)) decisions[k] = (decisions[k] ?? 0) + n;
    }
    expect(sum('discoveries')).toBeGreaterThan(20);
    expect(sum('missions')).toBeGreaterThan(10);
    expect(sum('shipsBuilt')).toBeGreaterThan(0);
    expect(sum('fights')).toBeGreaterThan(0);
    for (const id of ['sailmakersShop', 'armory']) expect(played[id] ?? 0, id).toBeGreaterThan(0);
    const n = runs.length;
    // eslint-disable-next-line no-console
    console.log(
      `Era of Explorers: ${n} games, avg ${(sum('turns') / n).toFixed(1)} turns, ${(sum('discoveries') / n).toFixed(1)} discoveries, ` +
        `${(sum('missions') / n).toFixed(1)} missions, ${(sum('fights') / n).toFixed(1)} fights, ${(sum('shipsLost') / n).toFixed(1)} ships lost, ` +
        `${(sum('levelThree') / n).toFixed(1)} level-3 cards, ${(sum('shipsBuilt') / n).toFixed(1)} ships built a game`,
    );
    // eslint-disable-next-line no-console
    console.log('Era of Explorers totals:', JSON.stringify({ played, decisions }));
  });
});
