// Test-only: all-AI games for The Era of Sages / The Era of Prosperity with
// the hidden-information check and owl / star accounting. Not imported by
// production code.
import { expect } from 'vitest';
import type { Action, PlayerId, RivalsCardRef, RivalsScenarioId, RivalsThemeSet } from '@/game/types';
import { getRivalsScenario } from '@/game/modules/rivals/catalogue';
import { hasPrincipalityCard, opponentOf, type RivalsGame } from '@/game/modules/rivals/state';
import { owlsOf } from '@/game/modules/rivals/sets/eraOfSages/owls';
import { starsOf } from '@/game/modules/rivals/sets/eraOfProsperity/stars';
import { chooseAction } from '@/ai';
import { simulateRivals, type RivalsSimStats } from '../simSupport';

// Everything the acting player may not see, rewritten (like
// rivals.sim.test.ts): the opponent's hand and the draw stacks (cards
// swapped among the same backs), the region stack, the event stack, the RNG
// and the discard pile below its top — except what the rules let them look
// at now: the Basic stacks for the starting hand, the victim's hand for the
// Traitor / Fraternal Feuds picker, the discard pile for a Guido / Gustav /
// Prince / Princess / City Palace holder, the stack the Grove of Freedom
// chose, the event stack for Great Foresight / the Grove of Great Foresight.
export function scrambleHidden(s: RivalsGame, actor: PlayerId): RivalsGame {
  const r = s.rivals;
  const opp = opponentOf(s, actor);
  const head = r.pending[0];
  const mine = head?.playerId === actor;
  const handler = head?.kind === 'set' ? head.handler : '';
  const seesOppHand = mine && head?.kind === 'handPick';
  const seesStacks = mine && (head?.kind === 'startingHand' || handler === 'eraOfSages.freedomPick');
  const seesEvents = mine && (handler === 'eraOfSages.greatForesight' || handler === 'eraOfSages.groveForesight');
  const me = r.principalities[actor]!;
  const seesDiscards =
    me.hand.some((c) => c.cardId === 'guido' || c.cardId === 'gustav') ||
    ['prince', 'princess', 'cityPalace'].some((id) => hasPrincipalityCard(me, id));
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
      eventDeck: seesEvents ? r.eventDeck : [...r.eventDeck].reverse(),
      discardPile,
    },
  };
}

// Leave out what a player fills in only after looking (allowed).
function normalize(a: Action | null): unknown {
  if (!a) return a;
  const out = JSON.parse(JSON.stringify(a)) as Record<string, unknown>;
  delete out.dice;
  delete out.pickIndex;
  delete out.scoutPicks;
  if (out.libraryPick) delete (out.libraryPick as Record<string, unknown>).index;
  return out;
}

export interface EnlightenmentRun {
  stats: RivalsSimStats;
  turns: number;
  winnerVp: number;
  loserVp: number;
  owlsEarned: number;
  owlsSpent: number;
  starsEarned: number;
  starsSpent: number;
  // Card abilities used (rivalsUseCard), by card name; the sets' decisions by handler.
  uses: Record<string, number>;
  handlers: Record<string, number>;
  checks: number;
}

// One all-AI game to its end: no illegal move (simulateRivals throws), a
// winner at the target, and every 4th state the same decision with the
// hidden facts scrambled.
export function playAndCheck(scenarioId: RivalsScenarioId, seed: number): EnlightenmentRun {
  let checks = 0;
  let sampled = 0;
  let prev: RivalsGame | null = null;
  const acc = { owlsEarned: 0, owlsSpent: 0, starsEarned: 0, starsSpent: 0, uses: {} as Record<string, number>, handlers: {} as Record<string, number> };
  const tally = (a: RivalsGame, b: RivalsGame) => {
    const log = b.rivals.lastEvents;
    if (log && log.seq !== a.rivals.lastEvents?.seq) {
      for (const e of log.events) {
        const m = /^used (.+)$/.exec(e.text);
        if (m) acc.uses[m[1]!] = (acc.uses[m[1]!] ?? 0) + 1;
      }
    }
    for (const pid of a.playerOrder) {
      const dOwl = owlsOf(b.rivals.principalities[pid]!) - owlsOf(a.rivals.principalities[pid]!);
      const dStar = starsOf(b.rivals.principalities[pid]!) - starsOf(a.rivals.principalities[pid]!);
      if (dOwl > 0) acc.owlsEarned += dOwl;
      else acc.owlsSpent -= dOwl;
      if (dStar > 0) acc.starsEarned += dStar;
      else acc.starsSpent -= dStar;
    }
  };
  const r = simulateRivals(scenarioId, seed, 8000, (before, actor) => {
    if (prev) tally(prev, before);
    prev = before;
    const head = before.rivals.pending[0];
    if (head?.kind === 'set' && head.playerId === actor) acc.handlers[head.handler] = (acc.handlers[head.handler] ?? 0) + 1;
    sampled++;
    if (sampled % 4 !== 0) return;
    expect(normalize(chooseAction(scrambleHidden(before, actor), actor)), `${scenarioId} seed ${seed} step ${sampled} (${before.phase} ${before.rivals.pending[0]?.kind ?? ''})`).toEqual(
      normalize(chooseAction(before, actor)),
    );
    checks++;
  });
  if (prev) tally(prev, r.final);
  const target = scenarioId === 'duelOfThePrinces' ? 13 : getRivalsScenario(scenarioId).defaultVpToWin;
  expect(r.final.phase, `${scenarioId} seed ${seed}`).toBe('gameOver');
  expect(r.final.winner).toBeTruthy();
  expect(r.vp[r.final.winner!]).toBeGreaterThanOrEqual(target);
  const loser = r.final.playerOrder.find((p) => p !== r.final.winner)!;
  return { stats: r.stats, turns: r.stats.turns, winnerVp: r.vp[r.final.winner!]!, loserVp: r.vp[loser]!, checks, ...acc };
}

export function summarize(label: string, runs: EnlightenmentRun[], ids: readonly string[]): { played: Record<string, number>; uses: Record<string, number>; decisions: Record<string, number> } {
  const played: Record<string, number> = {};
  const decisions: Record<string, number> = {};
  for (const run of runs) {
    for (const [k, n] of Object.entries(run.stats.played)) played[k] = (played[k] ?? 0) + n;
    for (const [k, n] of Object.entries(run.stats.decisions)) decisions[k] = (decisions[k] ?? 0) + n;
  }
  const avg = (f: (x: EnlightenmentRun) => number) => (runs.reduce((n, x) => n + f(x), 0) / runs.length).toFixed(1);
  const setPlayed = Object.fromEntries(ids.map((id) => [id, played[id] ?? 0]));
  const uses: Record<string, number> = {};
  for (const run of runs) for (const [k, n] of Object.entries(run.uses)) uses[k] = (uses[k] ?? 0) + n;
  const handlers: Record<string, number> = {};
  for (const run of runs) for (const [k, n] of Object.entries(run.handlers)) handlers[k] = (handlers[k] ?? 0) + n;
  // eslint-disable-next-line no-console
  console.log(
    `${label}: ${runs.length} games, avg ${avg((x) => x.turns)} turns, winner ${avg((x) => x.winnerVp)} VP, loser ${avg((x) => x.loserVp)} VP; ` +
      `owls earned ${runs.reduce((n, x) => n + x.owlsEarned, 0)} / spent ${runs.reduce((n, x) => n + x.owlsSpent, 0)}, ` +
      `stars earned ${runs.reduce((n, x) => n + x.starsEarned, 0)} / spent ${runs.reduce((n, x) => n + x.starsSpent, 0)}\n` +
      `  played: ${JSON.stringify(setPlayed)}\n  used: ${JSON.stringify(uses)}\n  set decisions: ${JSON.stringify(handlers)}`,
  );
  return { played, uses, decisions: { ...decisions, ...handlers } };
}
