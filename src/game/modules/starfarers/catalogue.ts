// Catan: Starfarers card data: friendship cards and encounter cards.

import type { Resource, SfAlienId } from '../../types';
import { NE_ENCOUNTER_CARDS } from './neCards';

// ---------------------------------------------------------------------------
// Friendship cards (Rulebook p. 7; 5-6 rules p. 8).
// ---------------------------------------------------------------------------

export type SfFriendshipEffect =
  // Trade this resource (or any one resource) with the supply 2:1 in your trade & build phase.
  | { kind: 'supply2'; resource: Resource | 'any' }
  // Boosters / cannons / freight pods depicted on the card count like mothership upgrades.
  | { kind: 'upgrades'; boosters?: number; cannons?: number; freightPods?: number }
  // A 7: you never discard.
  | { kind: 'noDiscard' }
  // A 7: the roller may not draw a card from your hand.
  | { kind: 'noSteal' }
  // +1 card whenever you draw from the reserve pile on your turn (while you still draw).
  | { kind: 'reserveBonus' }
  // +1 to your mothership strength in an encounter's fight.
  | { kind: 'encounterStrength' }
  // The Travelers (5-6 rules p. 8).
  | { kind: 'spaceJump' }
  | { kind: 'targetedEncounter' }
  | { kind: 'donation' }
  | { kind: 'shipExchange' };

export interface SfFriendshipCard {
  id: string;
  alien: SfAlienId;
  name: string;
  text: string;
  effect: SfFriendshipEffect;
}

type CardRow = [string, SfAlienId, string, string, SfFriendshipEffect];

/**
 * Each civilization's 5 friendship cards (ids `alien:n`). Printed in the
 * docs: the Travelers' five (5-6 rules p. 8) and one Merchants card (Rulebook
 * p. 7: "Exchange rate 2:1 food", Orzel); the rules also say Scientists cards
 * depict boosters and cannons (pp. 6-7) and that some cards protect against
 * discarding on a 7 (p. 8).
 * ASSUMPTION: the other cards are described in the Almanac, which isn't in
 * docs/. Ours: Merchants — a 2:1 rate for each other resource and one for any
 * resource; Scientists — boosters / cannons; Green Folk — no discard on a 7
 * (2) and a reserve-pile bonus (3); Diplomats — no robbing on a 7 (2), a
 * freight pod (2) and encounter strength (1).
 */
const ROWS: CardRow[] = [
  ['merchants:1', 'merchants', 'Orzel', 'Exchange rate 2:1 food: trade food with the supply 2:1.', { kind: 'supply2', resource: 'wheat' }],
  ['merchants:2', 'merchants', 'Exchange rate 2:1 ore', 'Trade ore with the supply 2:1.', { kind: 'supply2', resource: 'ore' }],
  ['merchants:3', 'merchants', 'Exchange rate 2:1 fuel', 'Trade fuel with the supply 2:1.', { kind: 'supply2', resource: 'brick' }],
  ['merchants:4', 'merchants', 'Exchange rate 2:1 carbon', 'Trade carbon with the supply 2:1.', { kind: 'supply2', resource: 'wood' }],
  ['merchants:5', 'merchants', 'Exchange rate 2:1', 'Trade any one resource with the supply 2:1.', { kind: 'supply2', resource: 'any' }],
  ['scientists:1', 'scientists', 'Booster', '+1 booster for all your ships.', { kind: 'upgrades', boosters: 1 }],
  ['scientists:2', 'scientists', 'Booster', '+1 booster for all your ships.', { kind: 'upgrades', boosters: 1 }],
  ['scientists:3', 'scientists', 'Cannon', '+1 cannon for all your ships.', { kind: 'upgrades', cannons: 1 }],
  ['scientists:4', 'scientists', 'Cannon', '+1 cannon for all your ships.', { kind: 'upgrades', cannons: 1 }],
  ['scientists:5', 'scientists', 'Booster & cannon', '+1 booster and +1 cannon for all your ships.', { kind: 'upgrades', boosters: 1, cannons: 1 }],
  ['greenFolk:1', 'greenFolk', 'Protection', 'A 7: you never discard.', { kind: 'noDiscard' }],
  ['greenFolk:2', 'greenFolk', 'Protection', 'A 7: you never discard.', { kind: 'noDiscard' }],
  ['greenFolk:3', 'greenFolk', 'Harvest', 'Take 1 more card whenever you draw from the reserve pile.', { kind: 'reserveBonus' }],
  ['greenFolk:4', 'greenFolk', 'Harvest', 'Take 1 more card whenever you draw from the reserve pile.', { kind: 'reserveBonus' }],
  ['greenFolk:5', 'greenFolk', 'Harvest', 'Take 1 more card whenever you draw from the reserve pile.', { kind: 'reserveBonus' }],
  ['diplomats:1', 'diplomats', 'Immunity', 'A 7: nobody may draw a card from your hand.', { kind: 'noSteal' }],
  ['diplomats:2', 'diplomats', 'Immunity', 'A 7: nobody may draw a card from your hand.', { kind: 'noSteal' }],
  ['diplomats:3', 'diplomats', 'Freight pod', '+1 freight pod for all your ships.', { kind: 'upgrades', freightPods: 1 }],
  ['diplomats:4', 'diplomats', 'Freight pod', '+1 freight pod for all your ships.', { kind: 'upgrades', freightPods: 1 }],
  ['diplomats:5', 'diplomats', 'Negotiator', '+1 mothership strength in an encounter fight.', { kind: 'encounterStrength' }],
  ['travelers:1', 'travelers', 'Tro-Towar', "Space Jump: if you didn't have an encounter (black ball) and your mothership has 3 or more boosters, you may perform a space jump with 1 of your ships during your flight phase.", { kind: 'spaceJump' }],
  ['travelers:2', 'travelers', 'Tro-Theran', "Space Jump: if you didn't have an encounter (black ball) and your mothership has 3 or more boosters, you may perform a space jump with 1 of your ships during your flight phase.", { kind: 'spaceJump' }],
  ['travelers:3', 'travelers', 'Tro-Thel', 'Targeted Encounter: if the mothership result is an encounter, you may ignore it (your base speed is still 3). If not, you may opt to have an encounter if you wish (your base speed is unchanged).', { kind: 'targetedEncounter' }],
  ['travelers:4', 'travelers', 'Tro-Therum', 'Glorious Donation: once during your turn, you may request 1 resource of your choice from another player. If that player agrees to give you the resource, both of you receive 1 fame medal piece each.', { kind: 'donation' }],
  ['travelers:5', 'travelers', 'Tro-Taphon', 'Ship Exchange: once during your turn, you may exchange one of your colony ships with a trade ship from your supply or vice versa.', { kind: 'shipExchange' }],
];

export const SF_FRIENDSHIP_CARDS: Readonly<Record<string, SfFriendshipCard>> = Object.fromEntries(
  ROWS.map(([id, alien, name, text, effect]) => [id, { id, alien, name, text, effect }]),
);

export function sfFriendshipCardIds(alien: SfAlienId): string[] {
  return ROWS.filter((r) => r[1] === alien).map((r) => r[0]);
}

export function sfFriendshipCard(id: string): SfFriendshipCard | undefined {
  return SF_FRIENDSHIP_CARDS[id];
}

// ---------------------------------------------------------------------------
// Encounter cards (Rulebook p. 8; 5-6 rules p. 7).
// ---------------------------------------------------------------------------

/** One box of an encounter card: a result, or a check that leads to one. */
export type SfEncounterStep =
  | {
      kind: 'outcome';
      text: string;
      // Fame medal pieces won (+) or lost (-).
      fame?: number;
      // Every other player gives you 1 resource of their choice.
      othersGive?: boolean;
      // Take resources of your choice from the supply (`only` = of that type).
      take?: { count: number; only?: Resource };
      addUpgrade?: boolean;
      removeUpgrade?: boolean;
      // New Encounters results (newEncounters.ts).
      ne?: SfNeOutcome;
    }
  | {
      kind: 'check';
      // boostersVsRight: your mothership's boosters >= those of the player to
      // your right; strengthVsRight: both shake their motherships, your
      // mothership strength >= theirs.
      test: 'boostersVsRight' | 'strengthVsRight';
      text: string;
      pass: SfEncounterStep;
      fail: SfEncounterStep;
    };

/**
 * The New Encounters card results (New Encounters pp. 3, 6, 14, 22): see
 * `applyNeOutcome` in newEncounters.ts.
 */
export type SfNeOutcome =
  // "Make a Space Jump with your mission ship / trade ship. If you do not have one, build 1 for free."
  | { kind: 'jumpOrBuild'; ship: 'mission' | 'trade' }
  // "Ignore boosters when determining speed."
  | { kind: 'ignoreBoosters' }
  // Hog Kahm: "Place 1 escape pod next to 1 of your colonies."
  | { kind: 'podAtColony' }
  // Hog Kahm: "Take a 2-pip / 4-pip reinforcement token."
  | { kind: 'reinforcement'; pips: 2 | 4 }
  // Space Amoebas: "You may move 1 amoeba to any unoccupied intersection min to max intersections away."
  | { kind: 'moveAmoeba'; min: number; max: number }
  // Space Amoebas: "An amoeba moves to an intersection next to one of your colonies, spaceports, or colony ships."
  | { kind: 'amoebaToYou' }
  // Space Amoebas: "Take the reward depicted on 1 of the faceup research cards. That card remains faceup."
  | { kind: 'researchReward' }
  // Lost People: "The player with the fewest research points adds any 1 upgrade to their mothership OR receives 1 fame medal piece."
  | { kind: 'fewestResearchUpgradeOrFame' }
  // Lost People: "The player with the fewest VPs receives 1 trade ship."
  | { kind: 'fewestVpTradeShip' };

export interface SfEncounterCard {
  id: string;
  title: string;
  // The first text box: all the encountering player hears before answering.
  prompt: string;
  // 'number': choose 0-3; 'yesNo': 0 = yes, 1 = no; 'ok': one result, no question.
  answer: 'number' | 'yesNo' | 'ok';
  // 'number' cards with a gift: answer n first pays n resource cards to the supply.
  gift?: boolean;
  options: string[];
  // By answer: [0, 1, 2, 3] or [yes, no].
  results: SfEncounterStep[];
}

const PIRATE_FIGHT: SfEncounterStep = {
  kind: 'check',
  test: 'strengthVsRight',
  text: "You fight! The player to your right takes the role of the pirate. Shake your respective motherships and compare the Mothership Strength. Is your result equal to or greater than the other player's?",
  pass: {
    kind: 'outcome',
    text: 'VICTORY! You free a great leader of the Scientists! Add any 1 upgrade to your mothership. You also receive 1 fame medal piece.',
    addUpgrade: true,
    fame: 1,
  },
  fail: {
    kind: 'outcome',
    text: "DEFEAT! Your ship is damaged. Remove any 1 of your mothership's upgrades.",
    removeUpgrade: true,
  },
};

/** The two encounter cards printed in the rulebook (p. 8), word for word (+ the New Encounters sets, neCards.ts). */
export const SF_ENCOUNTER_CARDS: Readonly<Record<string, SfEncounterCard>> = {
  ...NE_ENCOUNTER_CARDS,
  merchantGift: {
    id: 'merchantGift',
    title: 'The Merchant',
    prompt: 'You encounter a Merchant. Offer 0-3 resources as a gift. Pay your offering to the supply before continuing.',
    answer: 'number',
    gift: true,
    options: ['Offer nothing', 'Offer 1 resource', 'Offer 2 resources', 'Offer 3 resources'],
    results: [
      {
        kind: 'outcome',
        text: 'The Merchant tells everyone about your poverty. Each player must give you 1 resource of their choice, but you lose 2 fame medal pieces.',
        othersGive: true,
        fame: -2,
      },
      {
        kind: 'outcome',
        text: 'The Merchant takes pity on your poverty and gives you 1 food resource, but you lose 1 fame medal piece.',
        take: { count: 1, only: 'wheat' },
        fame: -1,
      },
      {
        kind: 'outcome',
        text: 'The Merchant is satisfied. You receive 1 resource of your choice from the supply and 1 fame medal piece.',
        take: { count: 1 },
        fame: 1,
      },
      {
        kind: 'outcome',
        text: 'The Merchant is extremely pleased. You receive any 2 resources from the supply and 1 fame medal piece.',
        take: { count: 2 },
        fame: 1,
      },
    ],
  },
  spacePirate: {
    id: 'spacePirate',
    title: 'The Space Pirate (16)',
    prompt: 'A space pirate attacks you! Do you flee?',
    answer: 'yesNo',
    options: ['Yes, flee', 'No, fight'],
    results: [
      {
        kind: 'check',
        test: 'boostersVsRight',
        text: "Do your mothership's boosters equal or exceed those of the player to your right?",
        pass: { kind: 'outcome', text: "The pirate's ship is no match for yours. You escape!" },
        fail: PIRATE_FIGHT,
      },
      PIRATE_FIGHT,
    ],
  },
};

/**
 * The 32-card encounter deck (Rulebook p. 4). ASSUMPTION: only two cards'
 * texts are printed in the rulebook — the others (the 2 Wear and Tear cards,
 * which apply to every player, among them) are in the Almanac, which isn't
 * in docs/ — so the deck holds 16 of each printed card. To add real cards,
 * put them in SF_ENCOUNTER_CARDS and list them here.
 */
export const SF_ENCOUNTER_DECK_LIST: readonly string[] = [
  ...Array.from({ length: 16 }, () => 'merchantGift'),
  ...Array.from({ length: 16 }, () => 'spacePirate'),
];
