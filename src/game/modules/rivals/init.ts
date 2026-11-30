import type {
  PlayerId,
  RivalsCardRef,
  RivalsDrawStack,
  RivalsPending,
  RivalsPrincipality,
  RivalsScenarioId,
  RivalsState,
  RivalsThemeSet,
} from '../../types';
import { shuffle } from '../../rng';
import {
  RIVALS_BASIC_DRAW_CARDS,
  RIVALS_CENTER_REGIONS,
  RIVALS_EVENT_CARDS,
  RIVALS_START_REGIONS_BLUE,
  RIVALS_START_REGIONS_RED,
  RIVALS_THEME_DRAW_CARDS,
  getRivalsScenario,
  type RivalsDeckCardEntry,
} from './catalogue';

// Cards of a deck list: without the half-moon cards for The Duel of the
// Princes, and without the face-up expansion stack's cards when that stack
// is in play (single Theme Games).
function expandEntries(
  entries: readonly RivalsDeckCardEntry[],
  opts: { halfMoon: boolean; faceUp: boolean },
): string[] {
  const out: string[] = [];
  for (const e of entries) {
    if (!opts.halfMoon && e.halfMoon) continue;
    if (!opts.faceUp && e.faceUp) continue;
    for (let i = 0; i < e.count; i++) out.push(e.cardId);
  }
  return out;
}

function buildPrincipality(playerId: PlayerId, index: number, hand: RivalsCardRef[]): RivalsPrincipality {
  const spec = index === 0 ? RIVALS_START_REGIONS_RED : RIVALS_START_REGIONS_BLUE;
  return {
    settlements: [
      { id: `${playerId}-s0`, isCity: false, slots: {} },
      { id: `${playerId}-s1`, isCity: false, slots: {} },
    ],
    topRegions: spec.top.map((r, i) => ({
      id: `${playerId}-rt${i}`,
      resource: r.resource,
      die: r.die,
      stored: r.stored,
    })),
    bottomRegions: spec.bottom.map((r, i) => ({
      id: `${playerId}-rb${i}`,
      resource: r.resource,
      die: r.die,
      stored: r.stored,
    })),
    roadLeft: false,
    roadRight: false,
    hand,
  };
}

// Assemble the event card deck with Yule on top of the bottom 3 cards
// (Rulebook pp. 5, 12, 14, 17). The top of the deck is the last element.
export function buildRivalsEventDeck(
  scenarioId: RivalsScenarioId,
  rngState: number,
): [string[], number] {
  let rng = rngState;
  const sc = getRivalsScenario(scenarioId);
  let pool: string[];
  const all: RivalsThemeSet[] = ['basic', 'eraOfGold', 'eraOfTurmoil', 'eraOfProgress'];
  if (sc.id === 'duelOfThePrinces') {
    // Every event card without a half moon, plus 6 of the 15 half-moon ones.
    const plain = all.flatMap((t) => expandEntries(RIVALS_EVENT_CARDS[t], { halfMoon: false, faceUp: true }));
    const halfMoon = all.flatMap((t) =>
      RIVALS_EVENT_CARDS[t].filter((e) => e.halfMoon).flatMap((e) => Array<string>(e.count).fill(e.cardId)),
    );
    let picked: string[];
    [picked, rng] = shuffle(rng, halfMoon);
    pool = [...plain, ...picked.slice(0, 6)];
  } else {
    pool = [
      ...expandEntries(RIVALS_EVENT_CARDS.basic, { halfMoon: true, faceUp: true }),
      ...sc.themeSets.flatMap((t) => expandEntries(RIVALS_EVENT_CARDS[t], { halfMoon: true, faceUp: true })),
    ];
  }
  let shuffled: string[];
  [shuffled, rng] = shuffle(rng, pool);
  return [[...shuffled.slice(0, 3), 'yule', ...shuffled.slice(3)], rng];
}

// The face-up expansion stack of a single Theme Game: its two (1x) cards.
export function faceUpCardsFor(scenarioId: RivalsScenarioId): string[] {
  const sc = getRivalsScenario(scenarioId);
  if (sc.themeSets.length !== 1) return [];
  const theme = sc.themeSets[0] as Exclude<RivalsThemeSet, 'basic'>;
  return expandEntries(
    RIVALS_THEME_DRAW_CARDS[theme].filter((e) => e.faceUp),
    { halfMoon: true, faceUp: true },
  );
}

export function initialRivalsState(
  scenarioId: string | undefined,
  playerIds: PlayerId[],
  rngState: number,
): [RivalsState, number] {
  let rng = rngState;
  const sc = getRivalsScenario(scenarioId);
  const [p0, p1] = playerIds as [PlayerId, PlayerId];

  let regionDeck: Array<{ resource: (typeof RIVALS_CENTER_REGIONS)[number]['resource']; die: number }>;
  [regionDeck, rng] = shuffle(rng, [...RIVALS_CENTER_REGIONS]);

  let basicCards: string[];
  [basicCards, rng] = shuffle(rng, expandEntries(RIVALS_BASIC_DRAW_CARDS, { halfMoon: true, faceUp: true }));

  const drawStacks: RivalsDrawStack[] = [];
  let hand0: RivalsCardRef[] = [];
  let hand1: RivalsCardRef[] = [];
  const pending: RivalsPending[] = [];
  if (sc.id === 'introductory') {
    // 4 Basic draw stacks of 9 cards each (Rulebook p. 4). The starting
    // player draws the top 3 of one stack, the other player of another.
    for (let i = 0; i < 4; i++) {
      drawStacks.push({ id: `basic-${i + 1}`, set: 'basic', cards: basicCards.slice(i * 9, (i + 1) * 9) });
    }
    hand0 = drawStacks[0]!.cards.slice(0, 3).map((cardId) => ({ cardId, set: 'basic' as const }));
    hand1 = drawStacks[1]!.cards.slice(0, 3).map((cardId) => ({ cardId, set: 'basic' as const }));
    drawStacks[0] = { ...drawStacks[0]!, cards: drawStacks[0]!.cards.slice(3) };
    drawStacks[1] = { ...drawStacks[1]!, cards: drawStacks[1]!.cards.slice(3) };
  } else {
    // 3 Basic draw stacks of 12 cards each (Rulebook pp. 15, 17).
    for (let i = 0; i < 3; i++) {
      drawStacks.push({ id: `basic-${i + 1}`, set: 'basic', cards: basicCards.slice(i * 12, (i + 1) * 12) });
    }
    if (sc.id === 'duelOfThePrinces') {
      // One draw stack per Theme Set, without its half-moon cards; no
      // face-up stack, so its (1x) cards are in the stacks too (p. 17).
      for (const theme of ['eraOfGold', 'eraOfTurmoil', 'eraOfProgress'] as const) {
        let themeCards: string[];
        [themeCards, rng] = shuffle(rng, expandEntries(RIVALS_THEME_DRAW_CARDS[theme], { halfMoon: false, faceUp: true }));
        drawStacks.push({ id: theme, set: theme, cards: themeCards });
      }
    } else {
      // A single Theme Game: its cards other than the face-up stack's, in 2
      // equal draw stacks (p. 15; 11 / 11 / 12 cards each).
      const theme = sc.themeSets[0] as Exclude<RivalsThemeSet, 'basic'>;
      let themeCards: string[];
      [themeCards, rng] = shuffle(rng, expandEntries(RIVALS_THEME_DRAW_CARDS[theme], { halfMoon: true, faceUp: false }));
      const mid = Math.ceil(themeCards.length / 2);
      drawStacks.push(
        { id: `${theme}-1`, set: theme, cards: themeCards.slice(0, mid) },
        { id: `${theme}-2`, set: theme, cards: themeCards.slice(mid) },
      );
    }
    // Starting hands are chosen from a Basic Set stack, then each player may
    // rearrange their regions (p. 15) — starting player first.
    pending.push(
      { kind: 'startingHand', playerId: p0 },
      { kind: 'startingHand', playerId: p1 },
      { kind: 'arrangeRegions', playerId: p0 },
      { kind: 'arrangeRegions', playerId: p1 },
    );
  }

  let eventDeck: string[];
  [eventDeck, rng] = buildRivalsEventDeck(sc.id, rng);

  return [
    {
      scenarioId: sc.id,
      principalities: {
        [p0]: buildPrincipality(p0, 0, hand0),
        [p1]: buildPrincipality(p1, 1, hand1),
      },
      // 7 roads (9 minus 2 starting), 5 settlements (9 minus 4 starting), 7 cities (Rulebook p. 18).
      roadsLeft: 7,
      settlementsLeft: 5,
      citiesLeft: 7,
      regionDeck,
      drawStacks,
      faceUpStack: faceUpCardsFor(sc.id),
      eventDeck,
      lastEventCard: null,
      discardPile: [],
      strengthHolder: null,
      tradeHolder: null,
      pending,
      ...(pending.length > 0 ? { resumePhase: 'rollOrPlayKnight' as const } : {}),
      productionDie: null,
      eventDie: null,
      mintsUsedThisTurn: 0,
      exchangedThisTurn: false,
      skipReplenishFor: null,
    },
    rng,
  ];
}
