import type { Topic } from '../../topics';

// The Era of Intrigue (Rivals for Catan: Age of Darkness pp. 6, 8-11), as
// this game plays it.

export const ERA_OF_INTRIGUE_TOPICS: Topic[] = [
  {
    id: 'rivals-eraOfIntrigue-overview',
    title: 'Rivals: The Era of Intrigue',
    body: (
      <>
        <p>
          The Christian and the Odinist faiths clash on Catan. The Theme Game uses the Basic Set plus this set&rsquo;s 24
          cards in 2 draw stacks of 12 (no face-up stack) and its 4 event cards; <strong>12 VP</strong> wins.
        </p>
        <ul>
          <li>
            <strong>Church</strong> (1x, city): 1 VP; when built take up to 2 gold. It enables the <strong>Bishop</strong>{' '}
            (take 1 gold from your opponent, then fill one of your gold fields), the <strong>Missionary</strong> (your
            opponent gives up a hero, which you place in your principality or discard) and <strong>Judith</strong>.
          </li>
          <li>
            <strong>Odin&rsquo;s Temple</strong> (1x, city): 1 VP; when built draw 1 card from a draw stack of your
            choice. It enables <strong>Odin&rsquo;s Priest</strong> (your opponent puts every action card and unit in
            their hand under matching stacks), the <strong>Priestess of the Norns</strong> (choose a draw stack, take up to
            2 of its cards), the <strong>Sacrificial Site</strong> and <strong>Bran</strong>.
          </li>
          <li>
            <strong>Great Thingstead</strong> (extraordinary site, 2 VP; needs a Church and an Odin&rsquo;s Temple):
            neither player may play attack cards any more, and the Religious Dispute affects nobody.
          </li>
          <li>
            <strong>Bran</strong> (on your Temple) and <strong>Judith</strong> (on your Church) are worth 2 VP together
            with the card underneath and protect it. Bran draws 2 cards when built; Judith turns 1 resource (not gold)
            into up to 2 gold once a turn.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: 'rivals-eraOfIntrigue-cards',
    title: 'Rivals: Era of Intrigue cards',
    body: (
      <>
        <ul>
          <li>
            <strong>Michael the Master Builder</strong>: play him, choose 1-3 resources: the next building whose price
            includes them costs 1 gold instead of each (one building, this turn).
          </li>
          <li>
            <strong>Red Light Tavern</strong> (foreign road complement on a free road of your opponent): their units in
            the settlements / cities beside it have only 1 strength each. It leaves once they have 3 heroines (Inga,
            Siglind, Judith — in the Duel also Irmgard and Marie).
          </li>
          <li>
            <strong>Abbey Brewery</strong> (beside a fields region, needs a city, free): built upright with no symbols;
            pay 2 grain from its fields region to turn it to any side — 2 commerce, 1 strength + 1 commerce, or 2
            strength.
          </li>
          <li>
            <strong>Reiner the Miller</strong> (hero beside a fields region): trade its grain 2:1; with a Grain Mill beside
            that region also 1:1 once a turn.
          </li>
          <li>
            <strong>Odin&rsquo;s Fountain</strong>: exchange 2 cards at the end of your turn (pay each time you choose).{' '}
            <strong>Pilgrimage Site</strong>: when an event or your opponent&rsquo;s card costs you hand cards, draw back
            to your hand limit at once.
          </li>
          <li>
            <strong>Godfrey the Intriguer</strong>: in a later turn pay 1 gold to look at your opponent&rsquo;s hand; take 1
            unit or action card and Godfrey goes to the discard pile.
          </li>
          <li>
            <strong>Master of the Brotherhood</strong> (not with an Abbey): before your opponent plays an action card that
            could cost you a card (Archer, Arsonist, Traitor, Missionary, Odin&rsquo;s Priest) they pay 2 gold per VP they
            lead by; you receive 1 gold of it.
          </li>
          <li>
            <strong>Bishop&rsquo;s See</strong> (needs a Church, Abbey or Chapel): when built you may name 3 of your
            opponent&rsquo;s units; they discard one of them.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: 'rivals-eraOfIntrigue-events',
    title: 'Rivals: Religious Dispute and Good Neighbors',
    body: (
      <>
        <p>
          <strong>Religious Dispute</strong>: every player with at least 1 city puts their whole hand under matching draw
          stacks — a Church keeps 2 cards, an Odin&rsquo;s Temple 2 more. A Sacrificial Site brings up to 3 wool, a
          Bishop&rsquo;s See up to 3 gold. (The Great Thingstead stops it.)
        </p>
        <p>
          <strong>Good Neighbors</strong>: the top card of every draw stack is turned face up (it stays face up while it
          is on top). The owner of the Pilgrimage Site takes 1 resource of choice; the owner of Odin&rsquo;s Fountain may
          draw 1 of the face-up cards.
        </p>
        <p className="rv-muted">
          Assumptions where the book is silent: of the cards with 2 copies, one has the half moon; the Master of the
          Brotherhood pays its 1 gold only when the opponent paid something.
        </p>
      </>
    ),
  },
];
