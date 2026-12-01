import { describe, expect, it } from 'vitest';
import type { Action, PlayerId, RivalsCardRef, RivalsScenarioId, RivalsThemeSet } from '@/game/types';
import { getRivalsScenario } from '@/game/modules/rivals/catalogue';
import { opponentOf, type RivalsGame } from '@/game/modules/rivals/state';
import { chooseAction } from '@/ai';
import { simulateRivals, type RivalsSimStats } from './simSupport';
import { aiMayLook } from './sets';

// All-heuristic Rivals for Catan games in every scenario: each one ends
// with a winner at the target, the AI never makes a move the engine
// refuses (simulateRivals throws), and on sampled states the AI decides
// the same thing when everything it may not look at is scrambled.

const SCENARIOS: RivalsScenarioId[] = ['introductory', 'eraOfGold', 'eraOfTurmoil', 'eraOfProgress', 'duelOfThePrinces'];
const SEEDS = [1, 2, 3, 4];
const runs: Record<string, RivalsSimStats[]> = {};
const lengths: Record<string, Array<{ turns: number; winnerVp: number; loserVp: number }>> = {};

// Rewrite every fact the acting player may not see: the opponent's hand and
// the draw stacks (their cards swapped around among cards with the same
// back, so the backs and sizes stay), the region stack, the event deck, the
// RNG and the discard pile below its top card. What the rules let the player
// look at right now stays: the Basic stacks while choosing the starting
// hand, the victim's hand for the Traitor / Fraternal Feuds picker, the
// discard pile for a Guido / Gustav holder.
function scrambleHidden(s: RivalsGame, actor: PlayerId): RivalsGame {
  const r = s.rivals;
  const opp = opponentOf(s, actor);
  const head = r.pending[0];
  // (And what a Theme Set lets the actor look at now: `aiMayLook`.)
  const looks = aiMayLook(s, actor);
  const seesOppHand = (head?.kind === 'handPick' && head.playerId === actor) || !!looks.oppHand;
  // Choosing the starting hand: the Basic stacks may be looked through.
  const seesStacks = head?.kind === 'startingHand' && head.playerId === actor;
  const seesDiscards = !!looks.discardPile || r.principalities[actor]!.hand.some((c) => c.cardId === 'guido' || c.cardId === 'gustav');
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
      if (st.set !== set || looks.stacks?.includes(st.id)) continue;
      st.cards.forEach((_, i) => {
        if (i === 0 && looks.tops?.includes(st.id)) return;
        places.push({ get: () => st.cards[i]!, put: (id) => (st.cards[i] = id) });
      });
    }
    const ids = places.map((pl) => pl.get()).reverse();
    places.forEach((pl, i) => pl.put(ids[i]!));
  }
  const pile = r.discardPile;
  const discardPile = seesDiscards || pile.length < 2 ? pile : [...pile.slice(0, -1).reverse(), pile[pile.length - 1]!];
  return {
    ...s,
    rngState: (s.rngState ^ 0x5bd1e995) >>> 0,
    rivals: {
      ...r,
      principalities: { ...r.principalities, [opp]: { ...r.principalities[opp]!, hand: oppHand } },
      drawStacks: stacks,
      regionDeck: [...r.regionDeck].reverse(),
      eventDeck: [...r.eventDeck].reverse(),
      discardPile,
    },
  };
}

// Leave out the parts a player fills in only after looking (allowed): the
// cards picked from a stack, the regions a Scout picks, the dice.
function normalize(a: Action | null): unknown {
  if (!a) return a;
  const out = JSON.parse(JSON.stringify(a)) as Record<string, unknown>;
  delete out.dice;
  delete out.pickIndex;
  delete out.scoutPicks;
  if (out.libraryPick) delete (out.libraryPick as Record<string, unknown>).index;
  return out;
}

describe('The Rivals for Catan, all-AI', () => {
  for (const scenarioId of SCENARIOS) {
    for (const seed of SEEDS) {
      it(`${scenarioId} seed ${seed} ends with a winner at the target`, () => {
        let sampled = 0;
        let checks = 0;
        const r = simulateRivals(scenarioId, seed, 6000, (before, actor) => {
          sampled++;
          if (sampled % 4 !== 0) return;
          expect(normalize(chooseAction(scrambleHidden(before, actor), actor)), `step ${sampled} (${before.phase})`).toEqual(
            normalize(chooseAction(before, actor)),
          );
          checks++;
        });
        const target = getRivalsScenario(scenarioId).defaultVpToWin;
        expect(r.final.phase).toBe('gameOver');
        expect(r.final.winner).toBeTruthy();
        expect(r.vp[r.final.winner!]).toBeGreaterThanOrEqual(target);
        expect(checks).toBeGreaterThan(10);
        (runs[scenarioId] ??= []).push(r.stats);
        const loser = r.final.playerOrder.find((p) => p !== r.final.winner)!;
        (lengths[scenarioId] ??= []).push({ turns: r.stats.turns, winnerVp: r.vp[r.final.winner!]!, loserVp: r.vp[loser]! });
      });
    }
  }

  it('used the mechanics across the runs', () => {
    const all = Object.values(runs).flat();
    expect(all).toHaveLength(SCENARIOS.length * SEEDS.length);
    const sum = (k: keyof RivalsSimStats) => all.reduce((n, t) => n + (t[k] as number), 0);
    const played = (id: string) => all.reduce((n, t) => n + (t.played[id] ?? 0), 0);
    const decided = (k: string) => all.reduce((n, t) => n + (t.decisions[k] ?? 0), 0);
    const traded = (k: string) => all.reduce((n, t) => n + (t.trades[k] ?? 0), 0);
    expect(sum('roads')).toBeGreaterThan(0);
    expect(sum('settlements')).toBeGreaterThan(0);
    expect(sum('cities')).toBeGreaterThan(0);
    expect(sum('draws')).toBeGreaterThan(0);
    expect(sum('exchangesBlind') + sum('exchangesPicked')).toBeGreaterThan(0);
    expect(sum('fromFaceUp')).toBeGreaterThan(0);
    expect(sum('strengthTokenTurns')).toBeGreaterThan(0);
    expect(sum('tradeTokenTurns')).toBeGreaterThan(0);
    expect(traded('bank3to1')).toBeGreaterThan(0);
    expect(traded('mint1to1')).toBeGreaterThan(0);
    for (const id of ['brigitta', 'merchantGuild', 'mint', 'hedgeTavern', 'traitor', 'university']) {
      expect(played(id), id).toBeGreaterThan(0);
    }
    expect(decided('resources:plentifulHarvest') + decided('resources:celebration')).toBeGreaterThan(0);
    expect(decided('handPick')).toBeGreaterThan(0);
    // eslint-disable-next-line no-console
    for (const [sc, list] of Object.entries(lengths)) {
      const avg = (k: 'turns' | 'winnerVp' | 'loserVp') => (list.reduce((n, x) => n + x[k], 0) / list.length).toFixed(1);
      // eslint-disable-next-line no-console
      console.log(`Rivals ${sc}: ${list.length} games, avg ${avg('turns')} turns, winner ${avg('winnerVp')} VP, loser ${avg('loserVp')} VP`);
    }
    const playedAll: Record<string, number> = {};
    const decisionsAll: Record<string, number> = {};
    const tradesAll: Record<string, number> = {};
    for (const t of all) {
      for (const [k, n] of Object.entries(t.played)) playedAll[k] = (playedAll[k] ?? 0) + n;
      for (const [k, n] of Object.entries(t.decisions)) decisionsAll[k] = (decisionsAll[k] ?? 0) + n;
      for (const [k, n] of Object.entries(t.trades)) tradesAll[k] = (tradesAll[k] ?? 0) + n;
    }
    // eslint-disable-next-line no-console
    console.log(
      'Rivals totals:',
      JSON.stringify({
        roads: sum('roads'),
        settlements: sum('settlements'),
        cities: sum('cities'),
        scouts: sum('scouts'),
        removed: sum('removed'),
        fromFaceUp: sum('fromFaceUp'),
        draws: sum('draws'),
        discards: sum('discards'),
        exchangesBlind: sum('exchangesBlind'),
        exchangesPicked: sum('exchangesPicked'),
        riotsPaid: sum('riotsPaid'),
        sebastianUsed: sum('sebastianUsed'),
        trades: tradesAll,
        decisions: decisionsAll,
        played: playedAll,
      }),
    );
  });
});
