import { describe, expect, it } from 'vitest';
import type { Action, GameState, PlayerId, RivalsCardRef, RivalsScenarioId, RivalsThemeSet } from '@/game/types';
import { createGame } from '@/game/createGame';
import { applyAction } from '@/game/engine';
import { getActingPlayerId } from '@/game/helpers';
import { calculateVictoryPoints } from '@/game/scoring/points';
import { RIVALS_EXPANSION_ID, getRivalsScenario } from '@/game/modules/rivals/catalogue';
import { opponentOf, type RivalsGame } from '@/game/modules/rivals/state';
import { chooseAction } from '@/ai';
import { RIVALS_SET_DATA, RIVALS_THEME_SET_IDS } from '@/game/modules/rivals/sets/registry';
import { aiMayLook } from './index';

// All-heuristic games of the three Age of Darkness Theme Games (The Era of
// Intrigue, The Era of Merchant Princes, The Era of Barbarians) and a Duel
// of the Princes with them: each ends with a winner at the target, the AI
// never makes a move the engine refuses, and on sampled states it decides
// the same thing when everything it may not look at is scrambled (what the
// rules let it look at right now stays — `aiMayLook`).

type Stats = { turns: number; played: Record<string, number>; decisions: Record<string, number>; used: Record<string, number>; events: Record<string, number> };

// Everything the actor may not see, rewritten (cards swapped among the same
// backs): the opponent's hand, the draw stacks, the region stack, the event
// deck, the RNG, the discard pile below its top card.
export function scrambleHidden(s: RivalsGame, actor: PlayerId): RivalsGame {
  const r = s.rivals;
  const opp = opponentOf(s, actor);
  const head = r.pending[0];
  const looks = aiMayLook(s, actor);
  const seesOppHand = (head?.kind === 'handPick' && head.playerId === actor) || !!looks.oppHand;
  const seesAllStacks = head?.kind === 'startingHand' && head.playerId === actor;
  const seesDiscards = !!looks.discardPile || r.principalities[actor]!.hand.some((c) => c.cardId === 'guido' || c.cardId === 'gustav');
  const oppHand = r.principalities[opp]!.hand.map((c) => ({ ...c }));
  const stacks = r.drawStacks.map((st) => ({ ...st, cards: [...st.cards] }));
  const sets = new Set<RivalsThemeSet>([...stacks.map((st) => st.set), ...oppHand.map((c) => c.set)]);
  for (const set of sets) {
    if (seesAllStacks) break;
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

// Leave out what a player fills in only after looking (allowed).
export function normalize(a: Action | null): unknown {
  if (!a) return a;
  const out = JSON.parse(JSON.stringify(a)) as Record<string, unknown>;
  delete out.dice;
  delete out.pickIndex;
  delete out.scoutPicks;
  if (out.libraryPick) delete (out.libraryPick as Record<string, unknown>).index;
  return out;
}

function newGame(scenarioId: RivalsScenarioId, seed: number): RivalsGame {
  return createGame({
    playerNames: ['Red', 'Blue'],
    playerTypes: ['ai', 'ai'],
    seed,
    settings: { expansions: [RIVALS_EXPANSION_ID], rivalsScenarioId: scenarioId },
  }) as RivalsGame;
}

const bump = (m: Record<string, number>, k: string) => {
  m[k] = (m[k] ?? 0) + 1;
};

// Play to the end; `pickSets` answers the Duel's set choices.
export function play(
  scenarioId: RivalsScenarioId,
  seed: number,
  opts: { check?: boolean; maxSteps?: number; duelSets?: RivalsThemeSet[] } = {},
): { final: RivalsGame; vp: Record<PlayerId, number>; stats: Stats; checks: number } {
  let s = newGame(scenarioId, seed);
  const stats: Stats = { turns: 0, played: {}, decisions: {}, used: {}, events: {} };
  let steps = 0;
  let checks = 0;
  const duelSets = [...(opts.duelSets ?? [])];
  while (s.phase !== 'gameOver' && steps < (opts.maxSteps ?? 8000)) {
    steps++;
    const actor = getActingPlayerId(s);
    const head = s.rivals.pending[0];
    let action: Action | null;
    if (head?.kind === 'duelSet' && duelSets.length > 0) {
      const set = duelSets.find((x) => head.options.includes(x))!;
      duelSets.splice(duelSets.indexOf(set), 1);
      action = { type: 'rivalsChoose', playerId: actor, set };
    } else {
      action = chooseAction(s, actor) as Action | null;
      if (opts.check && steps % 3 === 0) {
        expect(normalize(chooseAction(scrambleHidden(s, actor), actor) as Action | null), `step ${steps} (${s.phase} ${head?.kind === 'set' ? head.handler : head?.kind ?? ''})`).toEqual(normalize(action));
        checks++;
      }
    }
    if (!action) throw new Error(`No AI move for ${actor} in phase ${s.phase} (step ${steps})`);
    let next: GameState;
    try {
      next = applyAction(s, action);
    } catch (e) {
      throw new Error(`Illegal AI move at step ${steps} (${s.phase}): ${JSON.stringify(action)} — ${(e as Error).message}`);
    }
    if (action.type === 'rivalsPlayCard') bump(stats.played, action.cardId);
    if (action.type === 'rivalsUseCard') bump(stats.used, cardIdAt(s, action));
    if (action.type === 'rivalsSetAction') bump(stats.used, `${action.set}.${action.action}`);
    if (action.type === 'rivalsChoose' && head) bump(stats.decisions, head.kind === 'set' ? head.handler : head.kind === 'resources' ? `resources:${head.reason}${head.cardId ? `:${head.cardId}` : ''}` : head.kind);
    if (action.type === 'rollDice') {
      const n = next as RivalsGame;
      if (n.rivals.eventDie === 'eventCard' && n.rivals.lastEventCard) bump(stats.events, n.rivals.lastEventCard);
    }
    if (action.type === 'endTurn' && s.phase === 'rivalsEndOfTurn') stats.turns++;
    s = next as RivalsGame;
  }
  const vp: Record<PlayerId, number> = {};
  for (const pid of s.playerOrder) vp[pid] = calculateVictoryPoints(s, pid, true);
  return { final: s, vp, stats, checks };
}

function cardIdAt(s: RivalsGame, a: Extract<Action, { type: 'rivalsUseCard' }>): string {
  const p = s.rivals.principalities[a.location.in ?? a.playerId]!;
  const loc = a.location;
  if (!('at' in loc)) return p.settlements[loc.settlementIndex]?.slots[loc.slot]?.cardId ?? '?';
  if (loc.at === 'region') return (loc.row === 'top' ? p.topRegions : p.bottomRegions)[loc.index]?.expansion?.cardId ?? '?';
  if (loc.at === 'road') return p.roadCards?.[loc.index]?.cardId ?? '?';
  if (loc.at === 'marker') return p.markers?.[loc.index]?.card.cardId ?? '?';
  return p.settlements[loc.settlementIndex]?.metropolis?.cardId ?? '?';
}

// Exactly these Theme Sets ready (for a test); returns the undo.
function onlyReadySets(ids: RivalsThemeSet[]): () => void {
  const was = RIVALS_THEME_SET_IDS.map((id) => [id, RIVALS_SET_DATA[id].ready] as const);
  for (const id of RIVALS_THEME_SET_IDS) (RIVALS_SET_DATA[id] as { ready: boolean }).ready = ids.includes(id);
  return () => {
    for (const [id, r] of was) (RIVALS_SET_DATA[id] as { ready: boolean }).ready = r;
  };
}

const SETS: RivalsScenarioId[] = ['eraOfIntrigue', 'eraOfMerchantPrinces', 'eraOfBarbarians'];
const SEEDS = [1, 2, 3, 4];
const totals: Record<string, Stats & { games: number }> = {};

function add(sc: string, st: Stats) {
  const t = (totals[sc] ??= { games: 0, turns: 0, played: {}, decisions: {}, used: {}, events: {} });
  t.games++;
  t.turns += st.turns;
  for (const k of ['played', 'decisions', 'used', 'events'] as const) for (const [id, n] of Object.entries(st[k])) t[k][id] = (t[k][id] ?? 0) + n;
}

describe('Age of Darkness Theme Games, all-AI', () => {
  for (const sc of SETS) {
    for (const seed of SEEDS) {
      it(`${sc} seed ${seed} ends with a winner at the target`, () => {
        const r = play(sc, seed, { check: true });
        const target = getRivalsScenario(sc).defaultVpToWin;
        expect(r.final.phase).toBe('gameOver');
        expect(r.vp[r.final.winner!]).toBeGreaterThanOrEqual(target);
        expect(r.checks).toBeGreaterThan(10);
        add(sc, r.stats);
      });
    }
  }

  it('a Duel of the Princes with the Age of Darkness sets ends at 13 VP', () => {
    // Only the Age of Darkness sets are ready: the third set drawn by lot is
    // the remaining one of them (the other agents' sets can't sneak in).
    const undo = onlyReadySets(['eraOfIntrigue', 'eraOfMerchantPrinces', 'eraOfBarbarians']);
    try {
    for (const seed of [5, 6]) {
      const r = play('duelOfThePrinces', seed, { check: true, duelSets: ['eraOfIntrigue', 'eraOfMerchantPrinces'] });
      expect(r.final.rivals.themeSets).toEqual(['eraOfIntrigue', 'eraOfMerchantPrinces', 'eraOfBarbarians']);
      expect(r.final.phase).toBe('gameOver');
      expect(r.vp[r.final.winner!]).toBeGreaterThanOrEqual(13);
      add('duel', r.stats);
    }
    const r = play('duelOfThePrinces', 9, { check: true, duelSets: ['eraOfBarbarians', 'eraOfIntrigue'] });
    expect(r.final.rivals.themeSets).toHaveLength(3);
    expect(r.final.phase).toBe('gameOver');
    expect(r.vp[r.final.winner!]).toBeGreaterThanOrEqual(13);
    add('duel', r.stats);
    } finally {
      undo();
    }
  });

  it('used the sets’ mechanics', () => {
    const sum = (sc: string, k: 'played' | 'used' | 'decisions' | 'events', id: string) => totals[sc]?.[k][id] ?? 0;
    // Intrigue
    expect(sum('eraOfIntrigue', 'played', 'church') + sum('eraOfIntrigue', 'played', 'odinsTemple')).toBeGreaterThan(0);
    expect(sum('eraOfIntrigue', 'events', 'religiousDispute')).toBeGreaterThan(0);
    // Merchant Princes
    expect(sum('eraOfMerchantPrinces', 'played', 'commercialHarbor')).toBeGreaterThan(0);
    expect(sum('eraOfMerchantPrinces', 'used', 'clothMerchantsResidence') + sum('eraOfMerchantPrinces', 'used', 'paperMerchantsResidence')).toBeGreaterThan(0);
    // Barbarians
    expect(sum('eraOfBarbarians', 'events', 'barbarianAttack')).toBeGreaterThan(0);
    for (const [sc, t] of Object.entries(totals)) {
      // eslint-disable-next-line no-console
      console.log(`Rivals ${sc}: ${t.games} games, avg ${(t.turns / t.games).toFixed(1)} turns`, JSON.stringify({ played: t.played, used: t.used, decisions: t.decisions, events: t.events }));
    }
  });
});
