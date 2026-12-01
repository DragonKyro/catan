import type { Topic } from '../../topics';

// The Era of Merchant Princes (Rivals for Catan: Age of Darkness pp. 6,
// 12-15), as this game plays it.

export const ERA_OF_MERCHANT_PRINCES_TOPICS: Topic[] = [
  {
    id: 'rivals-eraOfMerchantPrinces-overview',
    title: 'Rivals: The Era of Merchant Princes',
    body: (
      <>
        <p>
          Trade and trade ships. The Theme Game uses the Basic Set plus this set&rsquo;s 24 cards in 2 draw stacks of 12,
          the 2 <strong>Commercial Harbors</strong> face up, and 4 event cards; <strong>12 VP</strong> wins.
        </p>
        <ul>
          <li>
            <strong>Residences</strong> (region expansions, free, need a city): the Cloth Merchant&rsquo;s beside a
            pasture, the Paper Merchant&rsquo;s beside a forest. Built at level 0 (no symbols); pay 2 wool / 2 lumber from
            that region to rotate one level up — Cloth: 1, 2, 3 commerce; Paper: 1 commerce, + 1 progress, + 1 VP.
          </li>
          <li>
            <strong>Commercial Harbor</strong> (1x city): 1 VP, 1 commerce; once a turn turn a Residence back 1 level for
            any 2 resources. <strong>Craft Guild</strong>: when built every Residence rotates up (none can: 2 resources).
          </li>
          <li>
            <strong>Commercial Metropolis</strong>: a center card on a city (never removed), 2 VP on top of the city&rsquo;s
            2; needs a level 3 Residence or 6 commerce points.
          </li>
          <li>
            <strong>Brigand Camp</strong> (foreign, on your opponent&rsquo;s free road): their commerce −1; their Marketplace
            pays you 1 gold. <strong>Trading Station</strong> (foreign, on a site of their city; needs a Commercial
            Harbor): once a turn 1 gold buys 1 of their resources (the gold goes to them).
          </li>
          <li>
            <strong>Trading Post</strong> (on your free road): once a turn move 1 resource between the two regions beside
            the road at 1:1. <strong>Wainwright</strong>: once a turn move resources between 2 regions of one type, or 3
            resources of your choice for 1 other.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: 'rivals-eraOfMerchantPrinces-cards',
    title: 'Rivals: Era of Merchant Princes cards',
    body: (
      <>
        <ul>
          <li>
            <strong>Gero</strong> (2 trade ships): take 1-2 resources. <strong>Guild Master</strong> (Craft Guild): up
            to 2. <strong>Hergild</strong> (Commercial Harbor or 2 trade ships): this turn trade each resource you have a
            trade ship for at 1:1, as often as you like (the ActionBar&rsquo;s ⇄ Hergild).
          </li>
          <li>
            <strong>Maritime Trade Monopoly</strong>: 1 resource per trade ship you have more than your opponent, at most
            2. <strong>Mendicants</strong> (they hold the Trade Advantage): 1, or 2 if they also lead in VP.{' '}
            <strong>Trade Monopoly</strong> (Commercial Harbor): 1-3 of one type, giving 1 back.{' '}
            <strong>Tactical Retreat</strong>: remove a building of yours in their principality for 2 resources, 1 of them
            from your opponent.
          </li>
          <li>
            <strong>Olaf</strong>: in a later turn demand 1-2 resources and give 1 back; then Olaf leaves.{' '}
            <strong>Ship Builder</strong>: ships cost 1 lumber or 1 wool less; 1 gold takes a trade ship from the discard
            pile into your hand.
          </li>
          <li>
            <strong>Lighthouse</strong>: once a turn the trade ship on the site right beside it (same city, same side)
            trades 1:1 — the Large Trade Ship with its left or right region; no trade ship lost to a Storm.{' '}
            <strong>Master Merchants&rsquo; Alliance</strong>: each 2:1 / 3:1 trade of your opponent brings you 1 of what
            they paid.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: 'rivals-eraOfMerchantPrinces-events',
    title: 'Rivals: Capricious Sea, Fortunate Trade Voyage, Hour of the Master Merchants',
    body: (
      <>
        <p>
          <strong>Capricious Sea</strong> reads the production die: 1-4 Calm Sea — 1 resource of choice per trade ship;
          5-6 Storm — each player puts 1 trade ship under a matching stack (not with a Lighthouse).{' '}
          <strong>Fortunate Trade Voyage</strong>: for 1 trade ship each player receives up to 2 of the resource it trades.{' '}
          <strong>Hour of the Master Merchants</strong>: every Residence rotates up; one already at level 3 gives each
          region beside it 1 resource instead.
        </p>
        <p className="rv-muted">
          Assumptions: the Lighthouse&rsquo;s neighbour is the other site of its column; the Trading Station&rsquo;s gold
          goes to the opponent; of the cards with 2 copies, one has the half moon.
        </p>
      </>
    ),
  },
];
