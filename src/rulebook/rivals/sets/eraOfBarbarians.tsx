import type { Topic } from '../../topics';

// The Era of Barbarians (Rivals for Catan: Age of Darkness pp. 6, 16-18), as
// this game plays it.

export const ERA_OF_BARBARIANS_TOPICS: Topic[] = [
  {
    id: 'rivals-eraOfBarbarians-overview',
    title: 'Rivals: The Era of Barbarians',
    body: (
      <>
        <p>
          Barbarians land on Catan. The Theme Game uses the Basic Set plus this set&rsquo;s 24 cards in 2 draw stacks of
          12, the face-up stack of 2 <strong>Castles</strong> and 2 <strong>Triumph Cards</strong>, and 4 event cards;{' '}
          <strong>13 VP</strong> wins.
        </p>
        <p>
          <strong>The event stack</strong>: the 3 Barbarian Attacks and Yule are set aside; 3 of the other cards go at the
          bottom, Yule on them, and the remaining 6 are shuffled with the 3 Barbarian Attacks on top. A resolved Barbarian
          Attack goes under the top 4 cards of the stack.
        </p>
        <p>
          <strong>Barbarian Attack</strong>: each player compares their units with the barbarians&rsquo; strength — the VP
          printed on their cities (2 each), Metropolises and city expansions, +1 for each Barbarian Stronghold in their
          principality. Fewer units: discard 2 resources (1 with a Secret Brotherhood). More units and a city: take 2
          resources, or rotate your Triumph Card one level up. Only settlements: nothing happens.
        </p>
        <p>
          Extra units in an attack: each other hero in <strong>Arnd</strong>&rsquo;s settlement / city and each other ship
          in the <strong>Caravel</strong>&rsquo;s count twice; with a <strong>Castle</strong> each strength point of your
          Border Fortress is 1 more unit.
        </p>
        <p>
          <strong>Triumph Card</strong> (marker card): it comes into play with your first city (in the Duel: build it from
          your hand once you have a city), upright at 0 VP. Each rotation adds a VP, up to 3.
        </p>
      </>
    ),
  },
  {
    id: 'rivals-eraOfBarbarians-cards',
    title: 'Rivals: Era of Barbarians cards',
    body: (
      <>
        <ul>
          <li>
            <strong>Border Fortress</strong> (1x, beside a hills region holding a brick — pay that brick): rotate it for 1
            ore + 1 wool — 1, 2, 4 strength. <strong>Barbarian Stronghold</strong> (foreign, on a free road beside your
            opponent&rsquo;s city): their barbarians +1; it leaves once their Triumph Card shows 3 VP.
          </li>
          <li>
            <strong>Alliance Against the Barbarians</strong> (Triumph Card 1+ VP and a unit): 1 resource for each player with
            a unit, 1 more for the most units. <strong>Castellan</strong> (Castle): the 2 regions beside your Castle gain 1.{' '}
            <strong>Contest of the Heroes</strong>: name a hero each; each rolls the die + strength; the winner takes 1
            resource and may demand 1 from the loser. <strong>Siegfried</strong> (Castle + 2 heroes): 1-2 resources or the
            Triumph Card up.
          </li>
          <li>
            <strong>White Raven Tavern</strong>: once a turn 1 gold and a roll — 3-5 one resource, 6 two.{' '}
            <strong>Baroc</strong>: 1 ore after a Brigand Attack (2 with your Stronghold over there).{' '}
            <strong>Siward</strong>: once a turn look at the top 3 event cards or of a draw stack, or (1 gold) your
            opponent&rsquo;s hand.
          </li>
          <li>
            <strong>Marie</strong>: in a later turn your opponent offers 2 heroes that fit her site; you take 1 onto it and
            Marie is discarded. <strong>Wolfgang</strong>: on a Celebration you may add 1 resource to each region beside him
            — then your opponent may take him over for 2 gold.
          </li>
          <li>
            <strong>Arsenal</strong>: the regions beside it are neither counted nor robbed in a Brigand Attack.{' '}
            <strong>Bailiwick</strong>: once a turn draw the top card of a draw stack. <strong>Secret Brotherhood</strong>:
            once a turn discard an unplayed unit or action card for 1 resource.
          </li>
        </ul>
        <p>
          <strong>Retreat of the Barbarians</strong>: each player with a unit chooses 1 card from a draw stack (2 with the
          Strength Advantage) — the turn player first, the other a different stack.
        </p>
        <p className="rv-muted">
          Assumptions: the Duel adds 2 Barbarian Attacks (Age of Enlightenment&rsquo;s list); Wolfgang&rsquo;s 2 gold go to
          the supply; the Alliance&rsquo;s extra resource needs a single player with the most units; of the cards with 2
          copies, one has the half moon.
        </p>
      </>
    ),
  },
];
