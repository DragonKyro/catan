import { describe, expect, it } from 'vitest';
import type { Action, GameState, SfDisc } from '@/game/types';
import { createGame } from '@/game/createGame';
import { applyAction } from '@/game/engine';
import { getActingPlayerId } from '@/game/helpers';
import { shuffle } from '@/game/rng';
import { calculateVictoryPoints } from '@/game/scoring/points';
import { STARFARERS_EXPANSION_ID } from '@/game/modules/starfarers/constants';
import { SF_RESEARCH_CARD_BY_ID } from '@/game/modules/starfarers/neCards';
import { chooseAction } from '@/ai';

type Scenario = 'hogKahm' | 'spaceAmoebas' | 'lostPeople';

function newGame(scenario: Scenario, n: number, seed: number): GameState {
  return createGame({
    playerNames: Array.from({ length: n }, (_, i) => `P${i}`),
    playerTypes: Array.from({ length: n }, () => 'ai' as const),
    seed,
    settings: { expansions: [STARFARERS_EXPANSION_ID], starfarersScenarioId: scenario },
  });
}

/**
 * Re-deal everything the players can't see: face-down discs (within their
 * icons), the reserve pile, the encounter deck, the reserve discs, the
 * location card pile, the research deck (within its star tiers) and the RNG.
 */
function scrambleHidden(state: GameState, seed: number): GameState {
  const sf = state.starfarers!;
  let rng = seed;
  const hidden: Record<string, SfDisc> = {};
  const byIcon = new Map<string, string[]>();
  for (const s of sf.systems) {
    for (const p of s.planets) {
      if (!sf.hiddenDiscs?.[p.id] || !p.icon) continue;
      byIcon.set(p.icon, [...(byIcon.get(p.icon) ?? []), p.id]);
    }
  }
  for (const ids of byIcon.values()) {
    let discs: SfDisc[];
    [discs, rng] = shuffle(rng, ids.map((id) => sf.hiddenDiscs![id]!));
    ids.forEach((id, i) => (hidden[id] = discs[i]!));
  }
  let reservePile = sf.reservePile ?? [];
  let encounterDeck = sf.encounterDeck ?? [];
  let reserveNumbers = sf.reserveNumbers;
  [reservePile, rng] = shuffle(rng, reservePile);
  [encounterDeck, rng] = shuffle(rng, encounterDeck);
  [reserveNumbers, rng] = shuffle(rng, reserveNumbers);
  let next = { ...sf, hiddenDiscs: hidden, reservePile, encounterDeck, reserveNumbers };
  if (sf.hogKahm) {
    let deck: number[];
    [deck, rng] = shuffle(rng, sf.hogKahm.locationDeck);
    next = { ...next, hogKahm: { ...sf.hogKahm, locationDeck: deck } };
  }
  if (sf.amoebas) {
    const deck = [...sf.amoebas.researchDeck];
    for (const stars of [1, 2, 3]) {
      const idx = deck.map((c, i) => (SF_RESEARCH_CARD_BY_ID[c]!.stars === stars ? i : -1)).filter((i) => i >= 0);
      let cards: string[];
      [cards, rng] = shuffle(rng, idx.map((i) => deck[i]!));
      idx.forEach((i, k) => (deck[i] = cards[k]!));
    }
    next = { ...next, amoebas: { ...sf.amoebas, researchDeck: deck } };
  }
  return { ...state, rngState: rng ^ 0x5bd1e995, starfarers: next };
}

function key(a: Action | null): string {
  if (!a) return 'null';
  if (a.type === 'rollDice') return 'rollDice';
  return JSON.stringify(a);
}

interface Stats {
  steps: number;
  turns: number;
  winnerVp: number;
  missionShips: number;
  missions: Record<string, number>;
  decisions: Record<string, number>;
  ne: Record<string, number>;
}

function play(scenario: Scenario, n: number, seed: number, checkHidden = false): Stats {
  let s = newGame(scenario, n, seed);
  const stats: Stats = { steps: 0, turns: 0, winnerVp: 0, missionShips: 0, missions: {}, decisions: {}, ne: {} };
  const inc = (m: Record<string, number>, k: string) => (m[k] = (m[k] ?? 0) + 1);
  while (s.phase !== 'gameOver' && stats.steps < 9000) {
    stats.steps++;
    const pid = getActingPlayerId(s);
    const a = chooseAction(s, pid);
    expect(a, `${scenario} ${n}p seed ${seed}: no move for ${pid} in ${s.phase}`).not.toBeNull();
    if (checkHidden && stats.steps % 5 === 0) {
      expect(key(chooseAction(scrambleHidden(s, stats.steps * 7919 + seed), pid)), `hidden info read at step ${stats.steps} (${s.phase})`).toBe(key(a));
    }
    const head = s.phase === 'sfDecision' ? s.starfarers!.pending?.[0] : undefined;
    if (head && a!.type === 'sfDecide') inc(stats.decisions, head.kind);
    if (a!.type === 'sfMission') inc(stats.missions, a!.kind);
    if (a!.type === 'sfBuild' && a!.item === 'missionShip') stats.missionShips++;
    if (a!.type === 'sfBuild' && a!.fromToken) inc(stats.ne, 'tokenExchanged');
    s = applyAction(s, a!); // an illegal AI move throws and fails the test
  }
  expect(s.phase, `${scenario} ${n}p seed ${seed} after ${stats.steps} steps`).toBe('gameOver');
  const sf = s.starfarers!;
  stats.turns = sf.turnCount ?? 0;
  stats.winnerVp = calculateVictoryPoints(s, s.winner!, true);
  expect(stats.winnerVp, `${scenario} ${n}p seed ${seed}`).toBeGreaterThanOrEqual(17);
  if (sf.hogKahm) {
    stats.ne.locationsRevealed = 6 - sf.hogKahm.locationDeck.length;
    stats.ne.drivenOff = sf.hogKahm.drivenOff ? 1 : 0;
  }
  if (sf.amoebas) {
    stats.ne.researchLeft = sf.amoebas.researchCardsLeft;
    stats.ne.removed = sf.amoebas.removed ? 1 : 0;
  }
  if (sf.lostPeople) {
    stats.ne.found = sf.lostPeople.outpostDiscovered ? 1 : 0;
    stats.ne.lpStations = sf.outposts.find((o) => o.id === 'lostPeople')?.stations.length ?? 0;
    stats.ne.stored = Object.values(sf.motherships).reduce((t, m) => t + m.storedArtifacts, 0);
    stats.ne.maxTrack = Math.max(...Object.values(sf.motherships).map((m) => m.researchTrackPos));
  }
  return stats;
}

const SEEDS = [1, 2, 3];
const sum = (all: Stats[], f: (s: Stats) => number) => all.reduce((t, x) => t + f(x), 0);
const merge = (all: Stats[], f: (s: Stats) => Record<string, number>) => {
  const out: Record<string, number> = {};
  for (const x of all) for (const [k, v] of Object.entries(f(x))) out[k] = (out[k] ?? 0) + v;
  return out;
};

describe('New Encounters all-AI games (3-4 players, 17 VP)', () => {
  for (const scenario of ['hogKahm', 'spaceAmoebas', 'lostPeople'] as const) {
    for (const n of [3, 4]) {
      it(`${scenario}: ${n} players play to 17 VP with legal moves only`, () => {
        const all = SEEDS.map((seed) => play(scenario, n, seed));
        const missions = merge(all, (x) => x.missions);
        const decisions = merge(all, (x) => x.decisions);
        const ne = merge(all, (x) => x.ne);
        if (process.env.DIAG) {
          console.log(
            `${scenario} ${n}p`,
            all.map((x) => `${x.turns}t/${x.steps}`).join(' '),
            `mission ships ${sum(all, (x) => x.missionShips)}`,
            JSON.stringify(missions),
            JSON.stringify(decisions),
            JSON.stringify(ne),
          );
        }
        // The AI uses the scenario's mechanics.
        expect(sum(all, (x) => x.missionShips)).toBeGreaterThan(0);
        if (scenario === 'hogKahm') {
          expect(missions.pickupPod ?? 0).toBeGreaterThan(0);
          expect(missions.deliverPods ?? 0).toBeGreaterThan(0);
          expect(missions.attackHogKahm ?? 0).toBeGreaterThan(0);
        }
        if (scenario === 'spaceAmoebas') {
          expect((missions.scanAmoeba ?? 0) + (decisions.amoebaResearch ?? 0)).toBeGreaterThan(0);
          expect(decisions.amoebaResearch ?? 0).toBeGreaterThan(0);
        }
        if (scenario === 'lostPeople') {
          expect(missions.pickupArtifact ?? 0).toBeGreaterThan(0);
          expect(missions.deliverArtifact ?? 0).toBeGreaterThan(0);
        }
      }, 180000);
    }
  }

  it('never reads hidden information (discs, piles, decks, location cards, research deck, RNG)', () => {
    play('hogKahm', 4, 7, true);
    play('spaceAmoebas', 4, 8, true);
    play('lostPeople', 4, 9, true);
  }, 300000);
});
