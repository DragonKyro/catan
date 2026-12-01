// @vitest-environment jsdom
// The Starfarers art: every piece of the space map lands on the board
// without overlapping another, and what the board draws never depends on
// hidden information (face-down discs, decks, the Duel's stacks and an
// unanswered pirate) — scrambling it leaves the markup unchanged.
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createGame } from '@/game/createGame';
import type { GameState, StarfarersDuelState, StarfarersState } from '@/game/types';
import { computeSpaceLayout, hasHexBoard } from './layout';
import { SpaceMap } from './SpaceMap';
import { DuelBoard } from './DuelBoard';
import { NO_DUEL_TARGETS } from './duelTargets';
import { ScenarioTracker } from './ScenarioTracker';
import { DecisionPrompt } from './flowCards';
import { computeSfDecisionTargets } from './targets';

function sfGame(scenario: string, players: number, seed = 5): GameState & { starfarers: StarfarersState } {
  const names = ['Ada', 'Bo', 'Cy', 'Di', 'Ed', 'Flo'].slice(0, players);
  return createGame({
    playerNames: names,
    playerColors: (['red', 'blue', 'white', 'orange', 'teal', 'purple'] as const).slice(0, players),
    seed,
    settings: { expansions: ['starfarers'], starfarersScenarioId: scenario },
  }) as GameState & { starfarers: StarfarersState };
}

const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

describe('Starfarers space map layout', () => {
  const cases: Array<[string, number]> = [
    ['starfarers', 3],
    ['starfarers', 4],
    ['starfarers', 5],
    ['starfarers', 6],
    ['hogKahm', 4],
    ['spaceAmoebas', 4],
    ['lostPeople', 4],
  ];
  for (const [scenario, n] of cases) {
    for (const rotated of [false, true]) {
      it(`${scenario} at ${n} players${rotated ? ', turned for a landscape window' : ''}`, () => {
        const g = sfGame(scenario, n);
        const sf = g.starfarers;
        const l = computeSpaceLayout(sf, rotated);
        if (hasHexBoard(sf)) expect(l.mode).toBe('hex');
        const inBox = (p: { x: number; y: number }) =>
          p.x >= l.box.x && p.x <= l.box.x + l.box.w && p.y >= l.box.y && p.y <= l.box.y + l.box.h;
        const planets = sf.systems.flatMap((s) => l.systems[s.id]!.planets);
        expect(planets).toHaveLength(sf.systems.length * 3);
        for (const p of planets) expect(inBox(p)).toBe(true);
        for (const o of sf.outposts) expect(inBox(l.outposts[o.id]!.c)).toBe(true);
        // Planets never overlap each other.
        const r = l.systems[sf.systems[0]!.id]!.planetR;
        for (let i = 0; i < planets.length; i++) {
          for (let j = i + 1; j < planets.length; j++) expect(dist(planets[i]!, planets[j]!)).toBeGreaterThan(r * 1.9);
        }
        // Each colony site sits off its planets.
        for (const s of sf.systems) {
          const sl = l.systems[s.id]!;
          for (const site of sl.sites) for (const p of sl.planets) expect(dist(site, p)).toBeGreaterThan(sl.planetR);
        }
        if (rotated && l.mode === 'hex') expect(l.box.w).toBeGreaterThan(l.box.h);
      });
    }
  }
});

describe('Starfarers art never shows hidden information', () => {
  it('the space map is the same whatever the face-down discs and decks hold', () => {
    const g = sfGame('starfarers', 4);
    const layout = computeSpaceLayout(g.starfarers);
    const draw = (game: typeof g) => renderToStaticMarkup(<SpaceMap game={game} layout={layout} />);
    const before = draw(g);
    const hidden = g.starfarers.hiddenDiscs ?? {};
    const scrambled: typeof g = {
      ...g,
      starfarers: {
        ...g.starfarers,
        hiddenDiscs: Object.fromEntries(Object.keys(hidden).map((k) => [k, { kind: 'number', numbers: [12] }])),
        reserveNumbers: [...g.starfarers.reserveNumbers].reverse(),
        ...(g.starfarers.encounterDeck ? { encounterDeck: [...g.starfarers.encounterDeck].reverse() } : {}),
        ...(g.starfarers.reservePile ? { reservePile: [...g.starfarers.reservePile].reverse() } : {}),
      },
    };
    expect(Object.keys(hidden).length).toBeGreaterThan(0);
    expect(draw(scrambled)).toBe(before);
  });

  it('the Duel table is the same whatever the stacks, decks and a waiting pirate hold', () => {
    const g = createGame({
      playerNames: ['Ada', 'Bo'],
      playerColors: ['red', 'blue'],
      seed: 9,
      settings: { expansions: ['starfarers'], starfarersScenarioId: 'starfarersDuel' },
    }) as GameState & { starfarersDuel: StarfarersDuelState };
    const viewer = g.playerOrder[0]!;
    const draw = (game: typeof g) =>
      renderToStaticMarkup(
        <DuelBoard game={game} viewer={viewer} acting={viewer} canAct targets={NO_DUEL_TARGETS} onPick={() => {}} />,
      );
    const sfd = g.starfarersDuel;
    const before = draw(g);
    const other = sfd.reserveDeck[0] ?? sfd.sectors[0][0]!;
    const scrambled: typeof g = {
      ...g,
      starfarersDuel: {
        ...sfd,
        sectors: sfd.sectors.map((s) => s.map(() => other)) as StarfarersDuelState['sectors'],
        reserveDeck: [...sfd.reserveDeck].reverse(),
        missionDeck: [...sfd.missionDeck].reverse(),
        setupPicks: { [g.playerOrder[1]!]: ['trade', 'sensor'] },
        ...(sfd.flight ? { flight: { ...sfd.flight, pendingPirate: other } } : {}),
      },
    };
    expect(draw(scrambled)).toBe(before);
  });
});

// ---------------------------------------------------------------------------
// New Encounters
// ---------------------------------------------------------------------------

type SfG = GameState & { starfarers: StarfarersState };

// Seat 1 owes this decision now (as the engine queues it).
function owing(g: SfG, head: Record<string, unknown>): SfG {
  const pid = g.playerOrder[0]!;
  return {
    ...g,
    currentPlayerIndex: 0,
    phase: 'sfDecision',
    starfarers: { ...g.starfarers, pending: [{ ...head, playerId: pid } as never], resumePhase: g.phase },
  };
}

describe('New Encounters art never shows hidden piles', () => {
  it('Hog Kahm: the map and tracker ignore the face-down location deck', () => {
    const g = sfGame('hogKahm', 4);
    const layout = computeSpaceLayout(g.starfarers);
    const draw = (game: SfG) => renderToStaticMarkup(<><SpaceMap game={game} layout={layout} /><ScenarioTracker game={game} /></>);
    const h = g.starfarers.hogKahm!;
    const scrambled: SfG = { ...g, starfarers: { ...g.starfarers, hogKahm: { ...h, locationDeck: [...h.locationDeck].reverse() } } };
    expect(h.locationDeck.length).toBeGreaterThan(1);
    expect(draw(scrambled)).toBe(draw(g));
  });

  it('Space Amoebas: the map and tracker ignore the research deck order', () => {
    const g = sfGame('spaceAmoebas', 4);
    const layout = computeSpaceLayout(g.starfarers);
    const draw = (game: SfG) => renderToStaticMarkup(<><SpaceMap game={game} layout={layout} /><ScenarioTracker game={game} /></>);
    const a = g.starfarers.amoebas!;
    const scrambled: SfG = { ...g, starfarers: { ...g.starfarers, amoebas: { ...a, researchDeck: [...a.researchDeck].reverse() } } };
    expect(a.researchDeck.length).toBeGreaterThan(1);
    expect(draw(scrambled)).toBe(draw(g));
  });

  it('draws the scenario pieces: location markers, asteroid, amoebas and their starts', () => {
    const hog = sfGame('hogKahm', 4);
    const hm = renderToStaticMarkup(<SpaceMap game={hog} layout={computeSpaceLayout(hog.starfarers)} />);
    expect(hm).toContain('Asteroid:');
    for (const n of Object.keys(hog.starfarers.hogKahm!.locationMarkers)) expect(hm).toContain(`Location ${n}`);
    const am = sfGame('spaceAmoebas', 4);
    const amm = renderToStaticMarkup(<SpaceMap game={am} layout={computeSpaceLayout(am.starfarers)} />);
    expect(amm).toContain('Pink space amoeba');
    expect(amm).toContain('Green space amoeba');
    expect(amm).toContain('starting point');
    expect(amm).toContain('amoeba zone');
  });
});

describe('New Encounters decisions a human can answer', () => {
  it('map decisions get targets from the engine', () => {
    const hog = sfGame('hogKahm', 4);
    const me = hog.playerOrder[0]!;
    expect(computeSfDecisionTargets(owing(hog, { kind: 'neFreeShip', shipKind: 'trade', optional: true }), me, {}).nodes.size).toBeGreaterThan(0);
    expect(computeSfDecisionTargets(owing(hog, { kind: 'hogPodAtColony' }), me, {}).sites.size).toBeGreaterThan(0);
    const jump = computeSfDecisionTargets(owing(hog, { kind: 'neJump', shipKind: 'colony' }), me, {});
    expect(jump.ship).not.toBeNull();
    expect(jump.nodes.size).toBeGreaterThan(0);
    const am = sfGame('spaceAmoebas', 4);
    const move = computeSfDecisionTargets(owing(am, { kind: 'amoebaMove', min: 1, max: 3 }), me, {});
    expect(move.amoebas.length).toBeGreaterThan(0);
    const picked = computeSfDecisionTargets(owing(am, { kind: 'amoebaMove', min: 1, max: 3 }), me, { amoeba: move.amoebas[0]! });
    expect(picked.nodes.size).toBeGreaterThan(0);
  });

  it('button decisions offer live answers', () => {
    const am = sfGame('spaceAmoebas', 4);
    const me = am.playerOrder[0]!;
    const research = renderToStaticMarkup(
      <DecisionPrompt game={owing(am, { kind: 'amoebaResearch', keep: true })} acting={me} canAct send={() => {}} />,
    );
    expect((research.match(/class="sf-friend-card"/g) ?? []).length).toBe(am.starfarers.amoebas!.researchFaceUp.length);
    const lp = sfGame('lostPeople', 4);
    const upgrade = renderToStaticMarkup(<DecisionPrompt game={owing(lp, { kind: 'lpUpgradeOrFame' })} acting={me} canAct send={() => {}} />);
    expect(upgrade).toContain('Booster');
    expect(upgrade).toContain('1 fame medal piece');
    const infra = renderToStaticMarkup(<DecisionPrompt game={owing(am, { kind: 'neInfrastructure' })} acting={me} canAct send={() => {}} />);
    expect(infra).toContain('Failing infrastructure');
    expect(infra).toMatch(/sf-btn/);
  });

  it('another seat sees who is deciding, not the buttons', () => {
    const am = sfGame('spaceAmoebas', 4);
    const other = am.playerOrder[1]!;
    const html = renderToStaticMarkup(<DecisionPrompt game={owing(am, { kind: 'lpUpgradeOrFame' })} acting={other} canAct={false} send={() => {}} />);
    expect(html).toContain('is deciding');
    expect(html).not.toContain('sf-btn');
  });
});
