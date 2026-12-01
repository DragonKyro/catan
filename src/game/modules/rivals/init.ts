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
  RIVALS_START_REGIONS_BLUE,
  RIVALS_START_REGIONS_RED,
  RIVALS_THEME_DRAW_CARDS,
  getRivalsScenario,
  type RivalsDeckCardEntry,
} from './catalogue';
import { RIVALS_SET_DATA, RIVALS_THEME_SET_IDS, readyRivalsThemeSets, type RivalsThemeSetId } from './sets/registry';

// Cards of a deck list: without the half-moon cards for The Duel of the
// Princes, and without the face-up expansion stack's cards when that stack
// is in play (single Theme Games).
export function expandEntries(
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

// ---------------------------------------------------------------------------
// The event card stack
// ---------------------------------------------------------------------------

// The event cards in play (Yule left out: every stack has exactly one).
// A Theme Game: the Basic Set's and the Theme Set's. The Duel of the
// Princes (both books, p. 7 / p. 12): the Basic Set's cards without a half
// moon (Invention, Year of Plenty, Traveling Merchant — and Yule), each
// chosen set's listed cards (`duelEvents`), then cards drawn at random from
// the rest of those sets' event cards until the stack holds 12.
export function rivalsEventPool(
  scenarioId: RivalsScenarioId,
  sets: readonly RivalsThemeSet[],
  rngState: number,
): [string[], number] {
  let rng = rngState;
  const sc = getRivalsScenario(scenarioId);
  const all: RivalsThemeSet[] = ['basic', ...sets.filter((s) => s !== 'basic')];
  if (!sc.duel) {
    return [all.flatMap((t) => expandEntries(RIVALS_SET_DATA[t].events, { halfMoon: true, faceUp: true })), rng];
  }
  const base: string[] = [];
  const rest: string[] = [];
  for (const t of all) {
    const set = RIVALS_SET_DATA[t];
    // Take each listed card from the set's entries, plain (no half moon) copies first.
    const left = set.events.map((e) => e.count);
    for (const id of set.duelEvents) {
      const plain = set.events.findIndex((e, k) => e.cardId === id && !e.halfMoon && left[k]! > 0);
      const i = plain >= 0 ? plain : set.events.findIndex((e, k) => e.cardId === id && left[k]! > 0);
      if (i >= 0) left[i]! -= 1;
      base.push(id);
    }
    set.events.forEach((e, k) => {
      for (let n = 0; n < left[k]!; n++) rest.push(e.cardId);
    });
  }
  let picked: string[];
  [picked, rng] = shuffle(rng, rest);
  return [[...base, ...picked.slice(0, Math.max(0, 11 - base.length))], rng];
}

// Assemble an event stack from its cards: Yule on top of the bottom 3
// (Rulebook pp. 5, 12, 14, 17); cards a set sets aside (`eventStack.aboveYule`:
// Barbarian Attack, Insurrection) are shuffled into the part above Yule.
// The top of the deck is the last element.
export function assembleRivalsEventDeck(
  pool: readonly string[],
  sets: readonly RivalsThemeSet[],
  rngState: number,
): [string[], number] {
  let rng = rngState;
  const above = new Set<string>(['basic', ...sets].flatMap((t) => RIVALS_SET_DATA[t as RivalsThemeSet]?.eventStack?.aboveYule ?? []));
  const aside = pool.filter((c) => above.has(c));
  const others = pool.filter((c) => !above.has(c) && c !== 'yule');
  let shuffled: string[];
  [shuffled, rng] = shuffle(rng, others);
  let top = shuffled.slice(3);
  if (aside.length > 0) [top, rng] = shuffle(rng, [...top, ...aside]);
  return [[...shuffled.slice(0, 3), 'yule', ...top], rng];
}

// A fresh event stack for a scenario (its sets; the Duel: `sets` or, by
// default, the first three ready Theme Sets).
export function buildRivalsEventDeck(
  scenarioId: RivalsScenarioId,
  rngState: number,
  sets?: readonly RivalsThemeSet[],
): [string[], number] {
  const sc = getRivalsScenario(scenarioId);
  const inPlay = sets ?? (sc.duel ? readyRivalsThemeSets().slice(0, 3) : sc.themeSets);
  const [pool, rng] = rivalsEventPool(scenarioId, inPlay, rngState);
  return assembleRivalsEventDeck(pool, inPlay, rng);
}

// ---------------------------------------------------------------------------
// Set-up
// ---------------------------------------------------------------------------

// The face-up expansion stack of a single Theme Game: its (1x) cards.
export function faceUpCardsFor(scenarioId: RivalsScenarioId): string[] {
  const sc = getRivalsScenario(scenarioId);
  if (sc.themeSets.length !== 1) return [];
  const theme = sc.themeSets[0] as RivalsThemeSetId;
  return expandEntries(
    RIVALS_THEME_DRAW_CARDS[theme].filter((e) => e.faceUp),
    { halfMoon: true, faceUp: true },
  );
}

// The Duel's Theme Sets in registry order (= its draw stacks' order).
export function sortRivalsSets(sets: readonly RivalsThemeSet[]): RivalsThemeSetId[] {
  return RIVALS_THEME_SET_IDS.filter((id) => sets.includes(id));
}

// Once the Duel's three Theme Sets are known: one draw stack per set
// (without its half-moon cards; no face-up stack, so its (1x) cards are in
// the stacks too), the 12-card event stack, and each set's own set-up.
export function completeRivalsDuelSetup(r: RivalsState, players: readonly [PlayerId, PlayerId], rngState: number, sets: readonly RivalsThemeSet[]): [RivalsState, number] {
  let rng = rngState;
  const chosen = sortRivalsSets(sets);
  const stacks: RivalsDrawStack[] = [...r.drawStacks];
  for (const theme of chosen) {
    let themeCards: string[];
    [themeCards, rng] = shuffle(rng, expandEntries(RIVALS_THEME_DRAW_CARDS[theme], { halfMoon: false, faceUp: true }));
    stacks.push({ id: theme, set: theme, cards: themeCards });
  }
  let pool: string[];
  [pool, rng] = rivalsEventPool('duelOfThePrinces', chosen, rng);
  let eventDeck: string[];
  [eventDeck, rng] = assembleRivalsEventDeck(pool, chosen, rng);
  let next: RivalsState = { ...r, drawStacks: stacks, themeSets: chosen, eventPool: ['yule', ...pool], eventDeck };
  [next, rng] = runRivalsSetSetup(next, players, true, rng);
  return [next, rng];
}

// Each set in play's own set-up hook (registry order).
export function runRivalsSetSetup(r: RivalsState, players: readonly [PlayerId, PlayerId], duel: boolean, rngState: number): [RivalsState, number] {
  let rng = rngState;
  let next = r;
  const inPlay = next.themeSets ?? getRivalsScenario(next.scenarioId).themeSets;
  for (const id of ['basic', ...sortRivalsSets(inPlay)] as RivalsThemeSet[]) {
    const setup = RIVALS_SET_DATA[id].setup;
    if (setup) [next, rng] = setup(next, { players, duel, rng });
  }
  return [next, rng];
}

export function initialRivalsState(
  scenarioId: string | undefined,
  playerIds: PlayerId[],
  rngState: number,
  opts: { duelRandomSets?: boolean } = {},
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
  // The Duel's sets when they're fixed now (no choice to make).
  let duelSets: RivalsThemeSetId[] | null = null;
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
    if (sc.duel) {
      // Each player chooses a Theme Set (the starting player first) and the
      // third is drawn by lot — unless there's nothing to choose (3 sets
      // ready) or the game draws all three at random.
      const ready = readyRivalsThemeSets();
      if (ready.length <= 3) duelSets = ready;
      else if (opts.duelRandomSets) {
        let drawn: RivalsThemeSetId[];
        [drawn, rng] = shuffle(rng, ready);
        duelSets = sortRivalsSets(drawn.slice(0, 3));
      } else {
        pending.push({ kind: 'duelSet', playerId: p0, options: ready });
      }
    } else {
      // A single Theme Game: its cards other than the face-up stack's, in 2
      // equal draw stacks (p. 15; 11 / 11 / 12 cards each).
      const theme = sc.themeSets[0] as RivalsThemeSetId;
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

  let state: RivalsState = {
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
    eventDeck: [],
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
  };

  if (sc.duel) {
    // (With a choice pending, the stacks and the event stack wait for it.)
    if (duelSets) [state, rng] = completeRivalsDuelSetup(state, [p0, p1], rng, duelSets);
  } else {
    let eventDeck: string[];
    [eventDeck, rng] = buildRivalsEventDeck(sc.id, rng);
    state = { ...state, eventDeck };
    [state, rng] = runRivalsSetSetup(state, [p0, p1], false, rng);
  }
  return [state, rng];
}
