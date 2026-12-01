import type { Topic } from '../../topics';

// The Era of Prosperity (Rivals for Catan: Age of Enlightenment pp. 11-12,
// 20-23), as this game plays it.
export const ERA_OF_PROSPERITY_TOPICS: Topic[] = [
  {
    id: 'rivals-eraOfProsperity-stars',
    title: 'The Era of Prosperity — Public Feeling and stars',
    body: (
      <>
        <p>
          The <strong>Era of Prosperity</strong> Theme Game: 2 draw stacks of 12 cards; face up the 2 Builders&rsquo; Huts,
          the Prince and the Princess; 4 event cards (2 Insurrection, 2 Taxation). 12 VP wins.
        </p>
        <ul>
          <li>
            Each player starts with a <strong>Public Feeling</strong> marker card beside a region (move it any time; it
            never blocks a region expansion and can&rsquo;t be removed). It records your <strong>stars</strong>
            (contentment points): 0 to 3, like the resources on a region. A star that doesn&rsquo;t fit is lost.
          </li>
          <li>
            Stars are <strong>not resources</strong>: no trading for them, and the Brigand Attack never counts them. Once a
            turn, pay <strong>2 stars for any 1 resource</strong> (use Public Feeling); pay <strong>1 star</strong> and the
            events Riots and Insurrection don&rsquo;t affect you.
          </li>
          <li>
            Stars come from the Village School (2 when built, 1 per Trade event), Theater and Traveling Theater (1 when
            built), the Artworks, Feeding the Poor, the Hospital, the Builders&rsquo; Hut (1 per Celebration) and Taxation.
            They pay for the Prince / Princess (1), City Palace and Monument to the Prince (2), the Court Astrologer (1)
            — shown as &ldquo;+ stars&rdquo; beside the cost.
          </li>
          <li>
            ASSUMPTION: the set&rsquo;s contents mention 6 explorer ships but no rule says what for. Here a ship (⛵) marks
            the cards whose &ldquo;1x during your turn&rdquo; ability you used this turn, as the explorer ships mark the
            sea cards visited.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: 'rivals-eraOfProsperity-cards',
    title: 'The Era of Prosperity — cards',
    body: (
      <>
        <ul>
          <li>
            <strong>Prince</strong> (1 strength) / <strong>Princess</strong> (1 skill) — city units (1x each, never both;
            1 star + 2 resources). 1x a turn: 1 gold to take an Artwork back from the discard pile. They never go to the
            opponent&rsquo;s principality or hand. The 4 <strong>Artworks</strong> need one of them: 1 star, 1 more with the
            Theater (Epic), Aqueduct (Fountain), City Palace (Relief) or Builders&rsquo; Hut (Sculpture).
          </li>
          <li>
            <strong>Aqueduct</strong> (1x, 1 VP; 2 lumber, 2 brick, 2 ore): a rolled fields or pasture region beside its
            city (all 4) produces 1 more. Needed for the Hospital and Prosperity.
          </li>
          <li>
            <strong>Builders&rsquo; Hut</strong> (1x, 1 VP): 1 star per Celebration; a building costing 6+ resources costs 1
            less (with the Building Crane, 2 less). <strong>City Palace</strong> (1x, 1 VP): 1x a turn, 3 stars for an action
            card without a requirement, or a unit, from the discard pile. <strong>Hospital</strong> (1x, 1 VP, needs the
            Aqueduct): 1x a turn, +1 star or 1 star for 1 resource. <strong>Monument to the Prince</strong> (1 VP): your
            opponent names 2 of their units (not the Prince / Princess); you take 1 into your hand. <strong>Theater</strong>{' '}
            (1 VP, 2 skill): +1 star.
          </li>
          <li>
            <strong>Village School</strong> (1x): +2 stars, and 1 per Trade event. <strong>Common Land</strong>{' '}
            (extraordinary site): 1x a turn, 1 star to trade 1 resource for a different one.
          </li>
          <li>
            Road complements: <strong>Mercenaries</strong> (1 strength) — in a Brigand Attack you keep 1 gold and 1 wool, or
            everything for 1 star; <strong>Traveling Theater</strong> — +1 star; 1x a turn (not the turn you build it) move it
            to another free road and trade 1 resource of a region beside it for 1 star; <strong>Small Market Town</strong>{' '}
            (1 commerce) — 1x a turn, trade 1 resource of a region holding 3 for any different one.
          </li>
          <li>
            <strong>Thieves&rsquo; Hideout</strong> (foreign card, 1 wool): beside a free region of your opponent. 1x a turn,
            for 1 wool, move it beside another free region holding a resource and take 1 resource from it. It leaves when
            your opponent has 5 strength points, or pays 3 stars (their &ldquo;Pay off the Thieves&rdquo; button).
          </li>
          <li>
            Action cards: <strong>Bera</strong> (attack) — up to 2 stars from your opponent, or 1 resource of their choice
            per VP they&rsquo;re ahead (up to 3); <strong>Court Astrologer</strong> (attack, 1 star, Prince / Princess) —
            choose an event die result that applies once more to both players; <strong>Feeding the Poor</strong> — 1 grain
            for up to 2 stars; <strong>Prosperity</strong> (needs the Aqueduct) — a city for 1 ore and 2 grain.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: 'rivals-eraOfProsperity-events',
    title: 'The Era of Prosperity — events and the Duel',
    body: (
      <>
        <ul>
          <li>
            <strong>Insurrection</strong>: each player puts 1 of their buildings that costs at least 2 resources under a
            matching draw stack (1 star on Public Feeling avoids it). Both Insurrections are shuffled into the part of the
            event stack above the Yule; a drawn one goes back under the 4 topmost cards.
          </li>
          <li>
            <strong>Taxation</strong>: each player who pays 1 star receives any 1 resource of their choice and 1 gold.
          </li>
        </ul>
        <p>
          <strong>The Duel of the Princes:</strong> each player starts with a Public Feeling card; the set adds Insurrection
          (above the Yule) and Taxation to the event stack, and its cards without a half moon (the Prince, a Builders&rsquo;
          Hut…) to a draw stack. ASSUMPTION: only one copy of each two-copy card is pictured; we give one copy the half moon.
        </p>
      </>
    ),
  },
];
