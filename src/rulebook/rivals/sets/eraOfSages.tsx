import type { Topic } from '../../topics';

// The Era of Sages (Rivals for Catan: Age of Enlightenment pp. 10-11,
// 16-19), as this game plays it.
export const ERA_OF_SAGES_TOPICS: Topic[] = [
  {
    id: 'rivals-eraOfSages-owls',
    title: 'The Era of Sages — sages and owls',
    body: (
      <>
        <p>
          The <strong>Era of Sages</strong> Theme Game: 2 draw stacks (18 and 17 cards), the 2{' '}
          <em>Manifesto of Humane Conduct</em> cards face up, 4 event cards (2 Famine, 2 Council of the Sages). 12 VP wins.
        </p>
        <ul>
          <li>
            <strong>Sages</strong> are units and region expansions: one beside a region (1 per region). Each specialized sage
            goes only beside its region type (Barbara fields, Frederich hills, Michaela pasture, Peter forest, Piet mountains,
            Walther gold field); the <em>Principal Sage Woman</em> (1x) beside any region. The region must hold at least 1
            resource, and you pay that resource from it.
          </li>
          <li>
            A sage starts with 0 <strong>owls</strong> (wisdom points). Whenever its region&rsquo;s number is rolled for
            production, it gains 1 owl (production boosters add none), up to 3. The board shows each sage&rsquo;s owls (🦉).
          </li>
          <li>
            Owls are <strong>not resources</strong>: you can&rsquo;t trade for them, and the Brigand Attack never counts them.
            When a card costs owls, they&rsquo;re taken from the sages holding the most.
          </li>
          <li>
            Most of the set&rsquo;s action cards cost owls to play (Age of Enlightenment, Dispute of the Sages, Great
            Foresight, Wise Protection 1 owl; Wise Compensation 3), and so do some expansions (Cole 3, Robert 2, Academy of
            Sages and Courthouse 1) — shown as &ldquo;+ owls&rdquo; beside the cost.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: 'rivals-eraOfSages-groves',
    title: 'The Era of Sages — groves',
    body: (
      <>
        <p>
          The 7 <strong>groves</strong> are extraordinary sites on a settlement / city building site: not buildings, so
          Feud and the Arsonist can&rsquo;t touch them. Using one costs the owls printed on it.
        </p>
        <ul>
          <li>
            <strong>Grove of Fraternity</strong> (1 owl, 1x a turn): draw 3 cards from any draw stacks; then your opponent may
            draw 1. Use the cards at once; extra cards go back only at the end of the turn (your opponent&rsquo;s at the end
            of their next turn).
          </li>
          <li>
            <strong>Grove of Freedom</strong> (1 owl, 1x a turn): look through a draw stack and take any 1 card.
          </li>
          <li>
            <strong>Grove of Great Foresight</strong> (2 owls, 1x a turn): look at the 3 top event cards and put any of them
            (not the Yule) under the stack, in the order you choose.
          </li>
          <li>
            <strong>Grove of Justice</strong> (2 owls): before your roll, choose what the event die will show (with Brigitta,
            no die is rolled at all).
          </li>
          <li>
            <strong>Grove of Peace</strong> (1 owl): when your opponent plays an action attack card (after they paid for it),
            roll the production die — more than 3 (3 too with Robert) and the card has no effect.
          </li>
          <li>
            <strong>Grove of Vigilance</strong> (1 owl): when Trade, Celebration or the Brigand Attack is rolled (on either
            turn), declare it void — an event card is revealed instead (after a voided Brigand Attack, production first).
          </li>
          <li>
            <strong>Grove of Courage</strong> (2 owls): a Feud or Fraternal Feuds that would cost you cards (on either turn)
            doesn&rsquo;t apply to you.
          </li>
        </ul>
        <p>
          <strong>Cole, Paladin of the Sages</strong> (city, 3 strength, 1 VP; 3 owls, 2 grain, 1 ore): 1x a turn, use one of
          your opponent&rsquo;s groves with a function for your turn (Fraternity, Freedom, Great Foresight, Justice before
          your roll; Vigilance on your own roll), paying its owls. <strong>Robert, Herald of the Sages</strong> (city, 2
          strength, 1 VP; 2 owls, 1 grain, 1 ore): whenever you must roll to beat a number or your opponent&rsquo;s roll, a
          tie wins too (Grove of Peace, Dispute of the Sages).
        </p>
      </>
    ),
  },
  {
    id: 'rivals-eraOfSages-cards',
    title: 'The Era of Sages — cards and events',
    body: (
      <>
        <ul>
          <li>
            <strong>Manifesto of Humane Conduct</strong> (marker card, 1x): with your first city you take one from the
            face-up stack (in the Duel: from your hand, as soon as you have a city). Pay 1 lumber, 2 gold and 3 owls to
            rotate it one level (+1 VP, up to 3); for 2 of those owls you may instead discard an action attack card from
            your hand. Requires a city.
          </li>
          <li>
            <strong>Age of Enlightenment</strong> (1 owl): 1 resource of your choice per VP on your Manifesto (needs level 1).
          </li>
          <li>
            <strong>Dispute of the Sages</strong> (1 owl; both players need a sage): each rolls the production die and adds
            their sages&rsquo; owls; the winner takes 2 resources of choice, a tie 1 each.
          </li>
          <li>
            <strong>Great Foresight</strong> (1 owl): look through the event stack and remove 1 event (not the Yule) from the
            game, without changing the order of the rest.
          </li>
          <li>
            <strong>Power of the Groves</strong> (2+ sages): 1 owl per grove you have, shared among your sages as you like.
          </li>
          <li>
            <strong>Wise Protection</strong> (attack, 1 owl): your opponent shows you their hand; if it holds an action attack
            card, they put every card of it under draw stacks with the same backs (they choose which).
          </li>
          <li>
            <strong>Wise Compensation</strong> (3 owls): build a city for free — only with fewer cities, or fewer VP, than your
            opponent.
          </li>
          <li>
            City buildings: <strong>Academy of Sages</strong> (1 VP; 1 owl, 2 brick, 1 gold — 1x a turn each: pay any 1
            resource, +1 owl on a sage), <strong>Courthouse</strong> (1x, 1 VP; 1 owl, 2 lumber, 1 brick — on the Trade event
            you choose what you give), <strong>Granary</strong> (1x, 1 VP, 1 commerce; 2 brick, 2 wool, 1 grain — 1x a turn:
            put 1 of your grain into an empty fields region of your opponent, then demand 1 resource of another type).
          </li>
          <li>
            <strong>Famine</strong>: each player without a Granary discards 1 grain; without grain, 2 resources of their
            choice. <strong>Council of the Sages</strong>: each player may take up to 2 owls for their sages, or up to 2
            resources for the regions beside their sages (not 1 of each).
          </li>
        </ul>
        <p>
          <strong>The Duel of the Princes:</strong> the set adds Famine and Council of the Sages to the event stack, and its
          cards without a half moon (one Manifesto among them) to a draw stack. ASSUMPTION: only one copy of each two-copy
          card is pictured; we give one copy the half moon.
        </p>
      </>
    ),
  },
];
