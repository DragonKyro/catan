// Catan: Starfarers – New Encounters card data: the three scenario sets of
// 13 encounter cards (HOG1-13, AM1-13, LP1-13), the Hog Kahm location
// cards, the Space Amoebas research cards and the Lost People research
// track. The rules that use them live in newEncounters.ts and the scenario
// files (hogKahm.ts, amoebas.ts, lostPeople.ts).

import type { SfUpgradeKind } from '../../types';
import type { SfEncounterCard, SfEncounterStep, SfNeOutcome } from './catalogue';

type NeScenario = 'hogKahm' | 'spaceAmoebas' | 'lostPeople';

// ---------------------------------------------------------------------------
// Encounter cards (New Encounters pp. 2-3).
// ---------------------------------------------------------------------------

const POVERTY: SfEncounterStep = {
  kind: 'outcome',
  text: 'The Merchant tells everyone about your poverty. Each player must give you 1 resource of their choice. Lose 2 fame medal pieces.',
  othersGive: true,
  fame: -2,
};
const PITY: SfEncounterStep = {
  kind: 'outcome',
  text: 'The Merchant takes pity on your poverty and gives you 1 food resource. Lose 1 fame medal piece.',
  take: { count: 1, only: 'wheat' },
  fame: -1,
};
const ne = (text: string, outcome: SfNeOutcome, extra: Partial<Extract<SfEncounterStep, { kind: 'outcome' }>> = {}): SfEncounterStep => ({
  kind: 'outcome',
  text,
  ne: outcome,
  ...extra,
});

function merchant(id: string, label: string, r2: SfEncounterStep, r3: SfEncounterStep): SfEncounterCard {
  return {
    id,
    title: `The Merchant (${label})`,
    prompt: 'You encounter a Merchant. Offer 0-3 resources as a gift. Pay your offering to the supply before continuing.',
    answer: 'number',
    gift: true,
    options: ['Offer nothing', 'Offer 1 resource', 'Offer 2 resources', 'Offer 3 resources'],
    results: [POVERTY, PITY, r2, r3],
  };
}

function single(id: string, label: string, title: string, step: SfEncounterStep): SfEncounterCard {
  return {
    id,
    title: `${title} (${label})`,
    prompt: (step as { text: string }).text,
    answer: 'ok',
    options: ['Continue'],
    results: [step],
  };
}

const JUMP_TEXT = (ship: string) => `Make a Space Jump with your ${ship}. If you do not have one, build 1 ${ship} for free.`;
const IGNORE_BOOSTERS = ne('Ignore boosters when determining speed.', { kind: 'ignoreBoosters' });

/**
 * The 39 scenario cards. Printed in full in the book: one card of each set,
 * the Merchant cards HOG-1, AM-1 and LP-1 (components, pp. 6, 14, 22); p. 3
 * quotes the other results the sets use and how they're resolved, and p. 2
 * shows fragments of AM-12 ("…unoccupied intersection 1 to 3 intersections
 * away.") and LP-11 ("…one, remove 1 upgrade from your mothership.").
 * ASSUMPTION: the other 12 cards of each set aren't printed. Cards 2-3 repeat
 * card 1 (the sets replace the base game's three Merchant cards 1-3); the
 * rest each carry one of the results quoted on p. 3, word for word, in the
 * mix below (AM-10..12 move an amoeba 1-3 intersections, after AM-12's
 * fragment). LP-11's own text can't be recovered from its fragment; it's
 * "Ignore boosters" here.
 */
function scenarioSet(prefix: 'HOG' | 'AM' | 'LP'): SfEncounterCard[] {
  const id = (n: number) => `${prefix.toLowerCase()}-${n}`;
  const label = (n: number) => `${prefix}-${n}`;
  const out: SfEncounterCard[] = [];
  const add = (n: number, make: (cid: string, l: string) => SfEncounterCard) => out.push(make(id(n), label(n)));
  if (prefix === 'HOG') {
    for (const n of [1, 2, 3]) {
      add(n, (c, l) =>
        merchant(
          c,
          l,
          ne('The Merchant has captured a pirate. Place 1 escape pod next to 1 of your colonies.', { kind: 'podAtColony' }),
          ne(JUMP_TEXT('corvette'), { kind: 'jumpOrBuild', ship: 'mission' }),
        ),
      );
    }
    const pod = ne(
      'Take 1 escape pod from the supply and place it next to one of your colonies. If you fly over this colony with your corvette, you may pick it up.',
      { kind: 'podAtColony' },
    );
    for (const n of [4, 5]) add(n, (c, l) => single(c, l, 'A stranded pirate', pod));
    for (const n of [6, 7, 8]) add(n, (c, l) => single(c, l, 'Reinforcements', ne('Take a 2-pip reinforcement token.', { kind: 'reinforcement', pips: 2 })));
    add(9, (c, l) => single(c, l, 'Reinforcements', ne('Take a 4-pip reinforcement token.', { kind: 'reinforcement', pips: 4 })));
    for (const n of [10, 11]) add(n, (c, l) => single(c, l, 'A wormhole', ne(JUMP_TEXT('corvette'), { kind: 'jumpOrBuild', ship: 'mission' })));
    for (const n of [12, 13]) add(n, (c, l) => single(c, l, 'An ion storm', IGNORE_BOOSTERS));
  } else if (prefix === 'AM') {
    for (const n of [1, 2, 3]) {
      add(n, (c, l) =>
        merchant(
          c,
          l,
          ne('The Merchant is happy and supports your research. You may move 1 amoeba to any unoccupied intersection 1 to 5 intersections away.', {
            kind: 'moveAmoeba',
            min: 1,
            max: 5,
          }),
          ne('The Merchant is very generous. Take the reward depicted on 1 of the faceup research cards. That card remains faceup.', {
            kind: 'researchReward',
          }),
        ),
      );
    }
    const toYou = ne('An amoeba moves to an intersection next to one of your colonies, spaceports, or colony ships.', { kind: 'amoebaToYou' });
    for (const n of [4, 5, 6]) add(n, (c, l) => single(c, l, 'A hungry amoeba', toYou));
    for (const n of [7, 8]) add(n, (c, l) => single(c, l, 'A wormhole', ne(JUMP_TEXT('drone ship'), { kind: 'jumpOrBuild', ship: 'mission' })));
    for (const n of [9, 13]) add(n, (c, l) => single(c, l, 'An ion storm', IGNORE_BOOSTERS));
    const move3 = ne('You may move 1 amoeba to any unoccupied intersection 1 to 3 intersections away.', { kind: 'moveAmoeba', min: 1, max: 3 });
    for (const n of [10, 11, 12]) add(n, (c, l) => single(c, l, 'A radio signal', move3));
  } else {
    for (const n of [1, 2, 3]) {
      add(n, (c, l) =>
        merchant(
          c,
          l,
          ne(
            'The Merchant is pleased. You receive 1 fame medal piece. Also: The player with the fewest research points adds any 1 upgrade to their mothership OR receives 1 fame medal piece. In case of a tie, the youngest player gets it.',
            { kind: 'fewestResearchUpgradeOrFame' },
            { fame: 1 },
          ),
          ne('The Merchant is very generous. ' + JUMP_TEXT('research vessel'), { kind: 'jumpOrBuild', ship: 'mission' }),
        ),
      );
    }
    const fewest = ne('The player with the fewest VPs receives 1 trade ship. In the event of a tie, the youngest tied player gets it.', {
      kind: 'fewestVpTradeShip',
    });
    for (const n of [4, 5, 6]) add(n, (c, l) => single(c, l, 'Help for the needy', fewest));
    for (const n of [7, 8, 9]) add(n, (c, l) => single(c, l, 'A wormhole', ne(JUMP_TEXT('trade ship'), { kind: 'jumpOrBuild', ship: 'trade' })));
    for (const n of [10, 12]) add(n, (c, l) => single(c, l, 'A wormhole', ne(JUMP_TEXT('research vessel'), { kind: 'jumpOrBuild', ship: 'mission' })));
    for (const n of [11, 13]) add(n, (c, l) => single(c, l, 'An ion storm', IGNORE_BOOSTERS));
  }
  return out.sort((a, b) => Number(a.id.split('-')[1]) - Number(b.id.split('-')[1]));
}

const SETS: Record<NeScenario, SfEncounterCard[]> = {
  hogKahm: scenarioSet('HOG'),
  spaceAmoebas: scenarioSet('AM'),
  lostPeople: scenarioSet('LP'),
};

export const NE_ENCOUNTER_CARDS: Readonly<Record<string, SfEncounterCard>> = Object.fromEntries(
  Object.values(SETS).flatMap((set) => set.map((c) => [c.id, c])),
);

/**
 * The encounter deck of a New Encounters scenario (p. 2): the Starfarers
 * deck without cards 1-3 (the Merchant), 12-15 (pirates offering trades /
 * robberies), 25-27 (wormholes) and 28-30 (the Travelers), plus the
 * scenario's 13 cards.
 * ASSUMPTION: our base deck holds only the two printed cards (16 Merchant,
 * 16 Space Pirate, see SF_ENCOUNTER_DECK_LIST), so the 13 removed cards are
 * 6 Merchant (cards 1-3 and half of the 6 unmodelled 25-30) and 7 Space
 * Pirate (the pirate cards 12-15 and the other half).
 */
export function neEncounterDeckList(scenario: NeScenario): string[] {
  return [
    ...Array.from({ length: 10 }, () => 'merchantGift'),
    ...Array.from({ length: 9 }, () => 'spacePirate'),
    ...SETS[scenario].map((c) => c.id),
  ];
}

// ---------------------------------------------------------------------------
// Scenario 1: location cards (p. 5 components, p. 8).
// ---------------------------------------------------------------------------

/**
 * The 7 location cards' reward spaces: each covered space pays its pictured
 * upgrade or a fame medal piece. The asteroid card (components picture):
 * freight pod, booster, cannon. Card 5 (p. 8 example): freight pod, booster,
 * cannon, cannon.
 * ASSUMPTION: cards 1-4 and 6 aren't pictured; they're like card 5.
 */
export function hogLocationRewards(number: number | null): SfUpgradeKind[] {
  if (number === null) return ['freightPod', 'booster', 'cannon'];
  return ['freightPod', 'booster', 'cannon', 'cannon'];
}

/** Escape pods a corvette can carry by freight pods (p. 8: 1 → 1, 2-3 → 2, 4-5 → 3). */
export function hogPodCapacity(freightPods: number): number {
  if (freightPods >= 4) return 3;
  if (freightPods >= 2) return 2;
  return freightPods >= 1 ? 1 : 0;
}

/** Scenario 1 components (p. 5). */
export const HOG_ESCAPE_PODS = 18;
export const HOG_REINFORCEMENTS = { two: 7, four: 3 } as const;

// ---------------------------------------------------------------------------
// Scenario 2: research cards (pp. 13-14, 18).
// ---------------------------------------------------------------------------

export interface SfResearchCard {
  id: string;
  // Stars on the back (the deck: 1-star cards on top, then 2-star, 3-star at the bottom).
  stars: 1 | 2 | 3;
  // Ships on the back: 3 = used with 3 and 4 players, 1 = only with 4.
  ships: 1 | 3;
  upgrades: SfUpgradeKind[];
  fame: number;
  text?: string;
}

/**
 * The 10 research cards. Known (pp. 0, 13-14): 7 cards for 3 players (3
 * ships on the back) + 3 more for 4; the backs pictured are a 1-star card
 * with 3 ships and a 2-star and a 3-star card with 1 ship; two fronts show
 * a freight pod + 2 fame medal pieces ("Amoebas absorb everything that
 * enters their maws.") and an upgrade + 2 fame ("Amoebas emit a unique
 * radio signal that we can identify.").
 * ASSUMPTION: the rest isn't printed — 3-ship cards 3 × 1-star, 2 × 2-star,
 * 2 × 3-star; 1-ship cards one of each; 1-star = 1 upgrade + 2 fame,
 * 2-star = 2 upgrades + 2 fame, 3-star = 2 upgrades + 4 fame.
 */
export const SF_RESEARCH_CARDS: readonly SfResearchCard[] = [
  { id: 'research-1', stars: 1, ships: 3, upgrades: ['freightPod'], fame: 2, text: 'Amoebas absorb everything that enters their maws.' },
  { id: 'research-2', stars: 1, ships: 3, upgrades: ['booster'], fame: 2, text: 'Amoebas emit a unique radio signal that we can identify.' },
  { id: 'research-3', stars: 1, ships: 3, upgrades: ['cannon'], fame: 2 },
  { id: 'research-4', stars: 2, ships: 3, upgrades: ['booster', 'cannon'], fame: 2 },
  { id: 'research-5', stars: 2, ships: 3, upgrades: ['freightPod', 'booster'], fame: 2 },
  { id: 'research-6', stars: 3, ships: 3, upgrades: ['freightPod', 'cannon'], fame: 4 },
  { id: 'research-7', stars: 3, ships: 3, upgrades: ['booster', 'cannon'], fame: 4 },
  { id: 'research-8', stars: 1, ships: 1, upgrades: ['freightPod'], fame: 2 },
  { id: 'research-9', stars: 2, ships: 1, upgrades: ['freightPod', 'cannon'], fame: 2 },
  { id: 'research-10', stars: 3, ships: 1, upgrades: ['booster', 'freightPod'], fame: 4 },
];

export const SF_RESEARCH_CARD_BY_ID: Readonly<Record<string, SfResearchCard>> = Object.fromEntries(
  SF_RESEARCH_CARDS.map((c) => [c.id, c]),
);

// ---------------------------------------------------------------------------
// Scenario 3: the research track (pp. 22-24, the research board pictures).
// ---------------------------------------------------------------------------

/** Rewards printed beside the research track's spaces 0-16. */
export type SfResearchReward = { kind: 'upgrade'; upgrade: SfUpgradeKind } | { kind: 'fame'; pieces: number } | { kind: 'lostPeople' } | { kind: 'finish' };

export const SF_RESEARCH_TRACK_END = 16;
export const SF_RESEARCH_TRACK: Readonly<Record<number, SfResearchReward>> = {
  1: { kind: 'upgrade', upgrade: 'freightPod' },
  3: { kind: 'fame', pieces: 1 },
  6: { kind: 'fame', pieces: 1 },
  8: { kind: 'fame', pieces: 2 },
  12: { kind: 'lostPeople' },
  14: { kind: 'fame', pieces: 1 },
  16: { kind: 'finish' },
};

/** Scenario 3 components (p. 22). */
export const LP_ARTIFACTS = 25;
