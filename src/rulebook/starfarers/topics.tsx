import type { Topic } from '../topics';

// Catan: Starfarers (3-6 players, the New Encounters scenarios) and the
// Starfarers Duel, as the game plays them (src/game/modules/starfarers).

export const STARFARERS_TOPICS: Topic[] = [
  {
    id: 'starfarers-overview',
    title: 'Catan: Starfarers — overview & set-up',
    body: (
      <>
        <p>
          In <strong>Catan: Starfarers</strong> you fly colony ships and trade ships from the{' '}
          <strong>Catanian Colonies</strong> at the near end of the board into deep space, found colonies on the
          planets of planetary systems and build trade stations at the alien outposts. First to{' '}
          <strong>15 victory points</strong> on their own turn wins (17 in the New Encounters scenarios).
        </p>
        <h4>The board</h4>
        <ul>
          <li>
            A grid of hexes. Ships fly along the grid lines from <strong>intersection</strong> to intersection. A
            sector covers three hexes: a <strong>planetary system</strong> (three planets), an{' '}
            <strong>alien outpost</strong> (its docking point in the centre, 5 docks around it) or an empty sector.
          </li>
          <li>
            Planets produce by colour: <strong>Carbon</strong> (blue), <strong>Ore</strong> (red),{' '}
            <strong>Fuel</strong> (orange), <strong>Food</strong> (green) and <strong>Goods</strong> (multicolour).
          </li>
          <li>
            The deep-space systems' number discs lie <strong>face down</strong>: only the icon on the back (triangle,
            square, circle; the far sectors' starred versions) shows until a ship explores the system. A disc may turn
            out to be a <strong>pirate base</strong> or an <strong>ice planet</strong> instead of a number.
          </li>
          <li>
            The outposts: the Merchants, the Green Folk, the Scientists (red) and the Diplomats (blue-white); at 5–6
            players also the Travelers.
          </li>
        </ul>
        <h4>Starting pieces (3–4 players)</h4>
        <p>
          Each player starts with 2 colonies and 1 spaceport in the Catanian Colonies (4 VP), a colony ship on one of
          the spaceport's sites, 1 booster and 1 fame medal piece. With 3 players the unused colour's pieces only block
          their sites. (5–6 players: see their set-up rounds.)
        </p>
        <h4>Your mothership</h4>
        <p>
          Your mothership holds your upgrades and applies to all your ships: up to 6 <strong>boosters</strong>{' '}
          (+1 speed each), 6 <strong>cannons</strong> (+1 strength each) and 5 <strong>freight pods</strong> (+1
          freight capacity each). Five balls inside it set your base speed each flight.
        </p>
      </>
    ),
  },
  {
    id: 'starfarers-turn',
    title: 'Starfarers — the turn: production, trade & build',
    body: (
      <>
        <h4>1. Production</h4>
        <ul>
          <li>
            Roll both dice. Every colony and spaceport next to a planet with that number produces <strong>1</strong>{' '}
            resource (a spaceport too: it is a colony with a shipyard).
          </li>
          <li>
            Then the turn's pilot (both pilots at 5–6) draws from the face-down <strong>reserve pile</strong> by their
            victory points: 4–7 VP 2 cards, 8–9 VP 1 card, 10+ VP none (+1 with a Green Folk Harvest card). The pile is
            rebuilt when it runs out.
          </li>
          <li>
            A <strong>7</strong>: no production. Everyone with more than 7 resource cards discards half (rounded down);
            the roller draws 1 card from another player's hand, and every other player takes 1 card from the reserve
            pile. Green Folk "Protection" cards keep you from discarding, Diplomats "Immunity" cards from being
            drawn from.
          </li>
        </ul>
        <h4>2. Trade &amp; build</h4>
        <ul>
          <li>
            Trade with the other players, and with the supply: <strong>3:1</strong>, Goods <strong>2:1</strong>, and
            2:1 for the resource a Merchants friendship card names.
          </li>
          <li>
            Build:
            <ul>
              <li>Spaceport (a colony gets a shipyard, +1 VP): 3 Carbon + 2 Food — at most 3.</li>
              <li>Colony ship: 1 Ore + 1 Fuel + 1 Carbon + 1 Food.</li>
              <li>Trade ship: 1 Ore + 1 Fuel + 2 Goods.</li>
              <li>Booster: 2 Fuel. Cannon: 2 Carbon. Freight pod: 2 Ore.</li>
            </ul>
            A new ship starts on a free <strong>spaceport site</strong> of yours (the intersections next to your
            spaceports). At most 3 of your ships are on the board.
          </li>
        </ul>
        <h4>Victory points</h4>
        <p>
          Colony 1, spaceport 2, friendship marker 2, each special token (a freed pirate base, a terraformed ice
          planet, an artifact) 1, and every 2 fame medal pieces 1.
        </p>
      </>
    ),
  },
  {
    id: 'starfarers-flight',
    title: 'Starfarers — the flight phase',
    body: (
      <>
        <h4>Speed</h4>
        <p>
          Shake your mothership: two balls fall into the cone. Blue = 1, yellow = 2, red = 3; their sum is your{' '}
          <strong>base speed</strong>. A <strong>black</strong> ball means base speed 3 and an{' '}
          <strong>encounter</strong> card, answered before anyone flies. Add your boosters (and the boosters on
          Scientists friendship cards): that is how many intersections each of your ships may fly this turn.
        </p>
        <h4>Moving</h4>
        <ul>
          <li>Ships move one by one, one intersection per point of speed; starting another ship ends the one before.</li>
          <li>
            A ship may pass occupied intersections but must end on a free one — never on another player's spaceport
            site; a trade ship never on a colony site, a colony ship never on a docking point.
          </li>
          <li>
            A ship reaching an intersection next to an <strong>unexplored</strong> planetary system turns its discs
            face up.
          </li>
        </ul>
        <h4>What ships do</h4>
        <ul>
          <li>
            <strong>Found a colony:</strong> a colony ship on a free colony site (the intersection between two planets)
            becomes a colony (+1 VP). With 3 players at most 2 colonies per deep-space system.
          </li>
          <li>
            <strong>Build a trade station:</strong> a trade ship on an outpost's docking point, if your freight pods
            exceed the stations already there, docks and you choose one of that civilization's{' '}
            <strong>friendship cards</strong>. The player with the most stations there holds its{' '}
            <strong>friendship marker</strong> (+2 VP).
          </li>
          <li>
            <strong>Pirate bases &amp; ice planets:</strong> no colony next to them until a ship beside them has enough
            cannons (pirate base) or freight pods (ice planet) for the number shown; you take the special token (+1
            VP) and a number disc from the reserve goes on the planet.
          </li>
        </ul>
        <h4>Encounters</h4>
        <p>
          The card asks a question (how much to give a Merchant, whether to help, fight or flee…) and its answer
          decides the result: resources, upgrades, fame medal pieces, or losses. Some ask other players too.
        </p>
      </>
    ),
  },
  {
    id: 'starfarers-56',
    title: 'Starfarers 5–6 players: set-up, Pilot 1 & Pilot 2, the Travelers',
    body: (
      <>
        <h4>Set-up rounds</h4>
        <ol>
          <li>Each player places a colony on a colony site of the Catanian Colonies.</li>
          <li>In reverse order, a second colony.</li>
          <li>Each player turns one of their colonies into a spaceport and puts a colony ship or trade ship on one of its spaceport sites.</li>
          <li>In reverse order, each player takes one of the upgrades laid out (2 of each).</li>
        </ol>
        <h4>Pilot 1 and Pilot 2</h4>
        <p>
          Two players play each turn. <strong>Pilot 1</strong> rolls for production and takes their trade &amp; build
          phase; then <strong>Pilot 2</strong> (three seats on) takes theirs, trading with the supply only. Both then
          fly with the same mothership shake, Pilot 1 first. Each player starts with 3 fame medal pieces and no
          booster: the upgrade comes from set-up round 4.
        </p>
        <h4>The Travelers</h4>
        <ul>
          <li><strong>Space Jump:</strong> with 3+ boosters and no black ball, one ship's whole move may be a jump to any intersection it may end on.</li>
          <li><strong>Targeted Encounter:</strong> skip a black ball's encounter (base speed stays 3), or have one without it.</li>
          <li><strong>Glorious Donation:</strong> once a turn ask another player for 1 resource; if they give it, you both get a fame medal piece.</li>
          <li><strong>Ship Exchange:</strong> once a turn turn a colony ship into a trade ship or back.</li>
        </ul>
        <p>
          The 5–6 board adds two planetary systems and the Travelers' outpost, the supply holds 24 of each resource,
          and some discs are <strong>artifacts</strong>: a special token (1 VP), found with friendship cards of as many
          civilizations as its number.
        </p>
      </>
    ),
  },
  {
    id: 'starfarers-new-encounters',
    title: 'New Encounters: mission ships, ship tokens & free ships',
    body: (
      <>
        <p>
          The three New Encounters scenarios play to <strong>17 VP</strong> on their own boards, with their own
          encounter cards. Each adds a <strong>mission ship</strong> (+2 speed, one per player): the corvette, the drone
          ship or the research vessel.
        </p>
        <ul>
          <li>You may take your mission ship off the board to build another ship (you still pay for it).</li>
          <li>
            Some results give you a <strong>free ship</strong>. If it can't be placed, you take a{' '}
            <strong>ship token</strong> instead, exchanged for that ship for free in your trade &amp; build phase as
            soon as you can — the phase doesn't end while a token could be exchanged.
          </li>
          <li>
            "Make a space jump with your … ship" encounters: jump that ship to any intersection it may end its flight
            on (its flight this turn); without one, you may build one for free.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: 'starfarers-hog-kahm',
    title: 'New Encounters 1: The Pirate Hog Kahm',
    body: (
      <>
        <ul>
          <li>
            <strong>Corvette</strong> (1 Ore + 1 Fuel + 1 Carbon). It picks up <strong>escape pods</strong> when it flies
            onto or over an intersection next to them: on the asteroid (2 per player at the start), on a freed pirate
            base's planet (1 per player; freeing it costs you a cannon), or next to your own colony (from encounters). It
            carries 1 pod with 1 freight pod, 2 with 2–3, 3 with 4–5.
          </li>
          <li>
            Fly over the <strong>Diplomats' docking point</strong> to deliver, one pod per action: each covers a reward
            space of the face-up <strong>location card</strong> — take its pictured upgrade or a fame medal piece.
          </li>
          <li>
            A full card is removed and the next revealed. The first numbered card brings{' '}
            <strong>Hog Kahm's base</strong> onto the hex with that location marker.
          </li>
          <li>
            A ship flying onto or over an intersection next to the base may <strong>attack</strong>, once per location:
            your combat die shows your cannons, plus your <strong>reinforcement tokens</strong> (+2 / +4). His base has
            2 fields (3 players) or 3 (4 players).
          </li>
          <li>
            He <strong>flees</strong> when a new location card is revealed or all his fields are taken: the attackers
            get fame medal pieces by strength (and, when his fields were full, the strongest a resource). When no card
            is left he is driven off for good.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: 'starfarers-amoebas',
    title: 'New Encounters 2: The Space Amoebas',
    body: (
      <>
        <ul>
          <li>
            Two amoebas live in the <strong>amoeba zone</strong> (everything beyond the boundary markers). On every
            production roll, before production, the pink one moves 1 intersection by the <strong>black</strong> die
            and the green one by the <strong>white</strong> die — in the direction that number points to round the
            figure, the '1' where it faces. One leaving the zone goes to a starting point (yellow die 1–3 pink, 4–6
            green); two that meet both go home.
          </li>
          <li>
            An amoeba destroys what's on its intersection: ships, colonies, a spaceport's shipyard (then it goes home),
            the trade station on an outpost's single dock. Losing anything but a drone ship is{' '}
            <strong>failing infrastructure</strong>: every player discards a card (or, with none, an upgrade), and the
            owner gets a free colony or trade ship. No ship may fly onto or over an amoeba.
          </li>
          <li>
            <strong>Drone ship</strong> (1 Ore + 1 Fuel). End its movement in the zone within 3 intersections of an
            amoeba to <strong>Scan!</strong>: the amoeba jumps onto it and destroys it, and you take the upgrades and
            fame of one face-up <strong>research card</strong>. Drone ships can't free pirate bases or terraform ice
            planets.
          </li>
          <li>When no research card is left face up, the amoebas leave the quadrant.</li>
        </ul>
      </>
    ),
  },
  {
    id: 'starfarers-lost-people',
    title: 'New Encounters 3: The Lost People',
    body: (
      <>
        <ul>
          <li>
            <strong>Research vessel</strong> (1 Ore + 1 Fuel + 1 Carbon). The pirate base and ice planet discs are{' '}
            <strong>artifacts</strong> here: when a system is explored, the planet gets 1 artifact per player.
          </li>
          <li>
            The vessel carries 1 artifact: it picks one up flying onto or over an intersection next to the planet, and
            stores it with the Scientists by flying over their <strong>docking point</strong>.
          </li>
          <li>
            Your <strong>research track</strong> space is your friendship cards × your stored artifacts (up to 16):
            space 1 a freight pod, 3 and 6 a fame medal piece, 8 two, 14 one. Reaching <strong>12</strong> first brings
            the <strong>Lost People's outpost</strong> onto the empty sector farthest from the Catanian Colonies (one
            trade station per player there; each of their friendship cards is worth 1 VP).
          </li>
          <li>
            Space <strong>16</strong>: 4 fame medal pieces for the first, 2 for the others — and no more artifacts for
            you. Friendship markers are worth 1 VP in this scenario.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: 'starfarers-duel',
    title: 'Catan: Starfarers Duel (2-player starship game)',
    body: (
      <>
        <p>
          <strong>Catan: Starfarers Duel</strong> is the two-player Starfarers game (10 VP). Each player commands a
          starship: cargo bays for the 5 resources (2 each, 3 / 4 with the Storage module), a lab for up to 4 tech,
          a hangar for 2 ships, 3 booster and 3 cannon slots and 6 modules. The starting player has 22 astro, the
          other 25. Before the first turn each player secretly picks the 2 modules that start active.
        </p>
        <ol>
          <li>
            <strong>Roll the orange die (1–3):</strong> only one of your colonies with that number produces (you choose
            when they'd differ), plus a Production module (1 goods) or Science module (1 tech) showing it. Your flight
            speed is your booster power + the die.
          </li>
          <li>
            <strong>Flight:</strong> pick one of the 4 sector stacks; your opponent turns its cards over one at a time,
            up to your speed. You have 2 flight actions (3 / 4 with the Command module); after each, fly on or stop.
            <ul>
              <li>Trade planets and outposts: buy or sell — one action however much you trade (outposts 1× / 2×).</li>
              <li>Colony planets: land a colony ship (+1 VP). Station icons: land a trade ship (+1 friendship icon).</li>
              <li>Target planets: complete a Galactic Council mission there.</li>
              <li>The Sensor module lets you look at the next cards and put each on top or underneath.</li>
              <li>
                <strong>Pirates</strong> stay secret until you answer: pay 3 astro, or fight — your cannons + the blue
                die (1–3) against theirs. Win: their fame icons and 1 resource of your choice. Lose: the flight ends and
                they destroy a booster, cannon or module.
              </li>
            </ul>
          </li>
          <li>
            <strong>Trade &amp; build:</strong> trade at up to 2 of your trade stations (each once), use the Trade module
            (3 astro for 1 resource from your opponent's cargo), and build colony ships, trade ships, boosters and
            cannons (level 1, or level 2 for 1 tech more) and modules (level 2 modules are worth 1 VP each).
          </li>
        </ol>
        <p>
          VP: colonies, level 2 modules, missions' VP icons, and <strong>Friend of the People</strong> /{' '}
          <strong>Hero of the People</strong> (+1 each: the most friendship / fame icons, at least 3).
        </p>
      </>
    ),
  },
];
