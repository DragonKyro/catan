import type { Topic } from '../../topics';

// The Era of Explorers (Rivals for Catan: Age of Enlightenment pp. 7-10,
// 12, 13-16), as this game plays it.

export const ERA_OF_EXPLORERS_TOPICS: Topic[] = [
  {
    id: 'rivals-eraOfExplorers-overview',
    title: 'The Era of Explorers — the sea area',
    body: (
      <>
        <p>
          <strong>The Era of Explorers</strong> adds a sea beside your principality. Your <strong>Explorer Harbor</strong> lies at the
          left end, beside your first settlement, in place of a road — new roads and settlements go on the right. Beside it lie your{' '}
          <strong>9 sea cards</strong>, face down in 3 rows of 3 (the Duel: the 6 without a half moon, in 2 columns): the Islands of the
          Bards, the Forgotten Tribe, the Merchants and the Scholars, the pirates Cimmarone, Jean and Haidao Chang, and 2 Shipwrecks. Both
          players have the same set. The Theme Game is played to <strong>12 VP</strong>; its 2 draw stacks hold 12 cards each, and the 2
          Shipyards are the face-up expansion stack.
        </p>
        <p>
          You have <strong>3 explorer ships</strong>: 1 starts built, the other 2 cost <strong>1 lumber + 1 wool</strong> each (the ⛵
          Ship button). A lost ship lies on its side and may be rebuilt on a later turn.
        </p>
      </>
    ),
  },
  {
    id: 'rivals-eraOfExplorers-ships',
    title: 'Explorer ships: range, discovery and missions',
    body: (
      <>
        <p>
          In your Action phase each built ship may perform <strong>one action a turn</strong>, between your other moves, and each sea card
          takes one action a turn. A ship that acted stays on its card until the turn ends.
        </p>
        <ul>
          <li>
            <strong>Range:</strong> your <strong>sail points</strong> (⛵: Sailmakers&rsquo; Shop 1, Shipyard 1, Astronomer 2) are how far
            each ship sails from the harbor, one card at a time, never diagonally. The card in front of the harbor is 1 away, the farthest
            corners 4 (the number in each card&rsquo;s corner). With no sail points your ships stay home.
          </li>
          <li>
            <strong>Discovery</strong> (1 a turn): turn a face-down card in range face up and do what it says under
            &ldquo;Discovery&rdquo;. No mission goes to a card discovered this turn.
          </li>
          <li>
            <strong>Mission</strong>: a ship visits a discovered card in range. Succeed and the card turns 90° to its next level (3 at
            most). Its symbols at that level count as yours — strength, commerce, skill, progress — and level 3 is worth 1 VP. Only one of
            the two players can bring a card of a name to level 3: once your opponent has, yours stops at level 2 (and a level 2 pirate
            takes no more missions).
          </li>
        </ul>
      </>
    ),
  },
  {
    id: 'rivals-eraOfExplorers-cards',
    title: 'The sea cards',
    body: (
      <>
        <ul>
          <li>
            <strong>Island of the Bards</strong> — discovery: your opponent shows you their hand; take 1 action card or unit. Mission: 2
            grain. Levels: 2 skill · 1 commerce + 2 skill · 1 VP + 1 commerce + 2 skill.
          </li>
          <li>
            <strong>Island of the Merchants</strong> — discovery: trade any 1 resource for any 2 others. Mission: 2 wool. Levels: 1
            commerce · 2 commerce · 1 VP + 2 commerce.
          </li>
          <li>
            <strong>Island of the Scholars</strong> — discovery: choose up to 2 cards from 1 draw stack. Mission: 2 lumber. Levels: 1
            strength · 1 progress + 1 strength · 1 VP + 1 progress + 1 strength.
          </li>
          <li>
            <strong>Island of the Forgotten Tribe</strong> — discovery: the ship sails home and may at once carry out 1 more mission (to
            the Tribe again, too). Mission: roll the production die — 1 a reef (the ship is lost), 2-4 roll the event die (it applies to
            both players), 5-6 a treasure: the card turns. Levels: 2 resources of your choice · 2 more · 1 VP.
          </li>
          <li>
            <strong>Pirates</strong> (Haidao Chang 5, Cimmarone 6, Jean 8) — on discovery and on each mission pay them off (1 gold; Jean 2
            resources) or fight: the production die plus your <strong>cannon points</strong> (💣 Armory 1, Shipyard 1, Cannon Foundry
            2). More than the pirate&rsquo;s strength wins — the card turns and you take its bounty (1 resource · 2 resources · 1 VP); less
            loses the ship; a tie is rolled again.
          </li>
          <li>
            <strong>Shipwreck</strong> — discovery: 1 resource of your choice. No missions.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: 'rivals-eraOfExplorers-deck',
    title: 'The Era of Explorers’ cards',
    body: (
      <>
        <ul>
          <li>
            <strong>Sailmakers&rsquo; Shop</strong> (brick, grain; ×3): 1 commerce, 1 sail. <strong>Armory</strong> (brick, ore; ×3): 1
            strength, 1 cannon.
          </li>
          <li>
            <strong>Shipyard</strong> (lumber, brick, wool; 1x, face up) and <strong>Landing Stage</strong> (brick, grain; 1x): region
            expansions beside a region next to the Explorer Harbor (the first column). Shipyard: 1 cannon, 1 sail; once a turn trade any 1
            resource for 1 lumber or 1 wool. Landing Stage: 1 commerce; once a turn, on a mission to the Bards, Scholars or Merchants pay 1
            gold instead of 1 of the 2 resources.
          </li>
          <li>
            <strong>Cannon Foundry</strong> (2 ore, lumber, brick; city, 1x): 1 VP, 1 strength, 2 cannons; once a turn repeat a lost fight
            roll. <strong>Astronomer</strong> (2 grain, brick, wool; city, 1x): 1 VP, 2 sail; once a turn, with fewer discovered sea cards
            than your opponent, pay 1 gold for a second discovery.
          </li>
          <li>
            <strong>Explorer Metropolis</strong> (2 brick, 2 grain, 2 ore; 1x): on the city beside the harbor — 2 VP on top of the city&rsquo;s
            2. Needs 6 discovered sea cards or 2 level 3 islands.
          </li>
          <li>
            Action cards: <strong>Ambassador</strong> (an island at level 1+: its discovery advantage once more), <strong>Broadside</strong>{' '}
            (2 cannons: your opponent turns an island back a level or loses a ship — you choose), <strong>Cartographer</strong> (1 sail:
            look at up to 2 of your face-down sea cards and/or switch 2 sea cards; with none looked at you must switch),{' '}
            <strong>Lars the Naval Hero</strong> (1 cannon: played when you fight a pirate — no roll, it&rsquo;s defeated) and{' '}
            <strong>Navigator</strong> (2 sail: a used ship sails home and may act again — a second mission, but not a second discovery
            unless the Astronomer allows one).
          </li>
        </ul>
      </>
    ),
  },
  {
    id: 'rivals-eraOfExplorers-events',
    title: 'The Era of Explorers’ events and the Duel',
    body: (
      <>
        <ul>
          <li>
            <strong>Friendship Between Peoples</strong>: each player takes 1 resource of choice per island at level 1 or higher (what
            doesn&rsquo;t fit is lost).
          </li>
          <li>
            <strong>Most Successful Explorer</strong>: whoever discovered more sea cards (at least 1) draws up to 2 cards from 1 draw stack;
            on a tie each draws 1, the player whose turn it is first.
          </li>
        </ul>
        <p>
          In <strong>The Duel of the Princes</strong> each player&rsquo;s sea area is the 6 sea cards without a half moon, in 2 columns of
          3, and both events above are always in the event stack.
        </p>
        <p className="rv-muted">
          Where the book is silent this game assumes: the Forgotten Tribe&rsquo;s resource symbols are a treasure taken as the card turns;
          a mission to the Tribe is possible at any level (only its reef and event results matter at level 3); declining its extra mission
          spends the ship; a Navigator&rsquo;s ship leaves its card, so a second mission may go there; the Explorer Metropolis needs level 3
          islands as its card says (the index says level 2); which copies carry a half moon where the pictures don&rsquo;t show it.
        </p>
      </>
    ),
  },
];
