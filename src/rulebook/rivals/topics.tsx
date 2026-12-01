import type { Topic } from '../topics';
import { RIVALS_SET_TOPICS } from './sets';

// The Rivals for Catan (2020 4th Edition Rulebook), as this game plays it.

export const RIVALS_TOPICS: Topic[] = [
  {
    id: 'rivals-overview',
    title: 'The Rivals for Catan — your principality',
    body: (
      <>
        <p>
          <strong>The Rivals for Catan</strong> is the two-player Catan card game. Each player governs a{' '}
          <strong>principality</strong>: two settlements (1 VP each) joined by a road, with six regions — forest, gold
          field, fields above; hills, pasture, mountains below. Each region has a production number (1–6).
        </p>
        <p>
          Resources are stored on the region cards: 0 to 3 per region (a resource that doesn&rsquo;t fit is lost).
          Every starting region holds 1, except the gold field (0).
        </p>
        <ul>
          <li>
            <strong>Road</strong> (2 brick, 1 lumber): at the open left or right end. A <strong>settlement</strong> (brick,
            grain, wool, lumber) goes at a road&rsquo;s open end and brings the 2 top regions of the region stack (empty);
            you choose which goes above and which below. A <strong>Scout</strong> from your hand lets you pick those 2
            from the stack instead.
          </li>
          <li>
            <strong>City</strong> (3 ore, 2 grain) on a settlement: 2 VP and 2 more building sites (2 above, 2 below).
          </li>
          <li>
            Each settlement / city has building sites above and below it for <strong>expansions</strong> (buildings,
            heroes, trade ships). A card above touches the two regions above, a card below the two below — that matters
            for production boosters, the Storehouse and the Large Trade Ship. Cards marked <em>(1x)</em> once per
            principality.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: 'rivals-turn',
    title: 'Your turn and the event die',
    body: (
      <>
        <ol>
          <li>
            <strong>Roll</strong> the production die and the event die (Brigitta the Wise Woman before rolling lets you
            choose the production number; Reiner the Herald makes the event a Celebration). The red{' '}
            <strong>Brigand Attack</strong> comes first: a player with more than 7 resources (not counting the regions
            beside a Storehouse or the gold in a Gold Cache) loses all the gold and wool in their regions. Then every region with the number produces
            1 (plus 1 per production booster beside it). Then the black symbols:
            <ul>
              <li>
                <strong>Trade:</strong> the Trade token&rsquo;s holder takes 1 resource of their choice from their opponent
                (up to 2 with a Moneylender).
              </li>
              <li>
                <strong>Celebration:</strong> the player with the most skill points takes 1 resource of choice; on a tie
                both do.
              </li>
              <li>
                <strong>Plentiful Harvest:</strong> each player takes 1 resource of choice (+2 gold per Toll Bridge, +1 per
                Pirate Ship).
              </li>
              <li>
                <strong>Event card:</strong> draw the top event card and resolve it; it goes to the bottom. Yule rebuilds
                the event deck and you draw again.
              </li>
            </ul>
          </li>
          <li>
            <strong>Action phase</strong>, in any order: build center cards, play cards from your hand (expansions cost
            the resources shown; action cards are free), trade 3:1 with the supply (2:1 with a matching trade ship, 1 gold
            for 1 with each Mint once a turn).
          </li>
          <li>
            <strong>Replenish your hand</strong> to 3 cards, +1 per progress point (book). Over the limit, put cards of
            your choice under draw stacks.
          </li>
          <li>
            <strong>Exchange</strong> one card (optional): put it under a draw stack, then take the top card of any stack,
            or pay 2 resources (1 with a Parish Hall, 0 with a Town Hall) to look through a stack and take the card you
            want. Cards you draw or exchange now can&rsquo;t be played until your next turn.
          </li>
        </ol>
      </>
    ),
  },
  {
    id: 'rivals-advantages',
    title: 'Strength, commerce, skill, progress',
    body: (
      <>
        <ul>
          <li>
            <strong>Strength (axe):</strong> with 3 or more and more than your opponent you take the{' '}
            <strong>hero token</strong> (1 VP). You keep it on a tie; you lose it below 3 or below your opponent, who takes
            it if they have 3 or more.
          </li>
          <li>
            <strong>Commerce (scale):</strong> the same for the <strong>trade token</strong> (1 VP).
          </li>
          <li>
            <strong>Skill (harp):</strong> wins the Celebration. <strong>Progress (book):</strong> +1 hand card each.
          </li>
        </ul>
        <p>
          <strong>Winning:</strong> the Introductory Game ends when a player has 7 VP at the end of their turn. The Theme
          Games (12 VP) and The Duel of the Princes (13 VP) end as soon as a player reaches the target on their turn —
          including at its start, before rolling. Settlements 1, cities 2, each token 1, and the VP printed on city
          expansions.
        </p>
      </>
    ),
  },
  {
    id: 'rivals-theme-rules',
    title: 'Theme Game rules',
    body: (
      <>
        <ul>
          <li>
            3 Basic Set draw stacks of 12 and 2 Theme Set stacks; each player picks their 3 starting cards from a Basic
            Set stack (starting player first), then may rearrange their 6 regions.
          </li>
          <li>
            A <strong>face-up expansion stack</strong> both players build from: 2 Merchant Guilds (Era of Gold), 2 Hedge
            Taverns (Era of Turmoil) or 2 Universities (Era of Progress).
          </li>
          <li>
            <strong>City expansions</strong> (red text) only beside a city; <strong>region expansions</strong> (the Gold
            Cache) above or below a region.
          </li>
          <li>
            In your Action phase you may remove one of your buildings or units to free its site (to the discard pile, or
            back to the face-up stack).
          </li>
          <li>
            A card&rsquo;s <strong>requirements</strong> must be met by you and your opponent (an Archer needs an opponent
            unit with strength). A card put under a draw stack goes under one with the same back.
          </li>
          <li>
            Attacks (Archer, Arsonist, Traitor) are fended off by a Lookout Tower on a 1–2 and Heinrich the Sentinel on a
            3–5 (one roll for both); a Fire Brigade protects its city&rsquo;s buildings from the Arsonist. Irmgard pays a
            resource when you lose a card to an attack or an event.
          </li>
          <li>
            Event cards needing a choice let the affected player choose: <strong>Feud</strong> (the strength holder names 3
            of your buildings, you lose one), <strong>Fraternal Feuds</strong> (the strength holder puts 2 of your hand
            cards under draw stacks; hit on your own turn, you don&rsquo;t replenish at its end), <strong>Riots</strong>{' '}
            (1–2 units with strength or commerce pay 1 gold, more pay 2, or lose one; each Chapel protects on half the
            production numbers), <strong>Plague</strong> (regions beside a city lose 1 unless a Bath House protects them;
            a Pharmacy pays 1). <strong>Sebastian</strong> cancels Riots, Feud or Fraternal Feuds for you.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: 'rivals-scenarios',
    title: 'Introductory Game, Theme Games and The Duel of the Princes',
    body: (
      <>
        <ul>
          <li>
            <strong>The First Catanians</strong> (Introductory Game, 7 VP): the Basic Set, 4 draw stacks of 9; each player
            draws 3 starting cards.
          </li>
          <li>
            <strong>The Era of Gold</strong> (12 VP): Merchant Guilds, the Gold Cache, Mints, the Harbor, Salt Silo,
            Moneylender, Trading Base, Staple Houses, Pirate Ships and Gudrun, Merchants, Trade Masters, Brigands.
          </li>
          <li>
            <strong>The Era of Turmoil</strong> (12 VP): Hedge Taverns, Archers, Arsonists, Traitors, Voyages of Plunder,
            Sebastian, Carl Forkbeard, Heinrich, Irmgard, the Lookout Tower, Drill Ground, Chapels, Fire Brigades,
            Fairgrounds, Large Festival Hall, Tithe Barn, and the Riots event.
          </li>
          <li>
            <strong>The Era of Progress</strong> (12 VP): Universities, Bath Houses and the Doctor, Pharmacies, Libraries,
            the Building Crane, Town Halls, Parliament, Chief Cannoneers, Benjamin, Guido, Gustav, Mineral Mining,
            Three-Field System, and the Plague event.
          </li>
          <li>
            <strong>The Duel of the Princes</strong> (13 VP): the Basic Set and three Theme Sets without their
            half-moon cards, one draw stack each, no face-up stack. Each player chooses a Theme Set (the starting player
            first) and the third is drawn by lot from the others — or, as a game option, all three are drawn at random.
            Any of the nine Theme Sets may be chosen: the base game&rsquo;s three and the six of Age of Darkness and Age
            of Enlightenment. The event deck holds 12 cards: the Basic Set&rsquo;s Yule, Invention, Year of Plenty and
            Traveling Merchant, each chosen set&rsquo;s own cards without a half moon (Era of Turmoil: Riots; Era of
            Progress: Plague; Era of Intrigue: Good Neighbors, Religious Dispute; Era of Merchant Princes: Capricious
            Sea, Fortunate Trade Voyage; Era of Barbarians: 2 Barbarian Attacks; Era of Explorers: Most Successful
            Explorer, Friendship Between Peoples; Era of Sages: Famine, Council of the Sages; Era of Prosperity:
            Insurrection, Taxation), filled up at random from the rest of these sets&rsquo; event cards. Yule
            reassembles the same 12. With the Era of Explorers each player&rsquo;s sea area is 6 cards in 2 columns; with
            the Era of Prosperity each player places a Public Feeling card.
          </li>
        </ul>
      </>
    ),
  },
  // The expansions' Theme Sets (src/rulebook/rivals/sets/).
  ...RIVALS_SET_TOPICS,
];
