// ============================================================================
// Resources
// ============================================================================

export type Resource = 'wood' | 'brick' | 'sheep' | 'wheat' | 'ore';

export const RESOURCES: readonly Resource[] = [
  'wood',
  'brick',
  'sheep',
  'wheat',
  'ore',
] as const;

export type ResourceBank = Record<Resource, number>;

// ============================================================================
// Cities & Knights commodities
// ============================================================================

// Cities & Knights adds three commodities. Cities adjacent to wood/sheep/ore
// hexes produce both their resource and the matching commodity on a roll.
// Commodities are spendable on city improvements / progress card abilities,
// counted toward the 7-roll discard threshold, and stealable by the robber.
export type Commodity = 'paper' | 'cloth' | 'coin';

export const COMMODITIES: readonly Commodity[] = ['paper', 'cloth', 'coin'] as const;

export type CommodityBank = Record<Commodity, number>;

// Anything that can change hands with the supply under Cities & Knights.
export type TradeGood = Resource | Commodity;

// Maps the base-game terrain to the commodity its cities produce. Wheat and
// brick fields don't produce a commodity — their cities just yield 2 of the
// base resource (per the rulebook).
export const TERRAIN_TO_COMMODITY: Partial<Record<Resource, Commodity>> = {
  wood: 'paper',
  sheep: 'cloth',
  ore: 'coin',
};

// The third die rolled in Cities & Knights. Three faces are barbarian-ship
// (advance the track / trigger an attack) and the other three are the city
// improvement icons that determine which progress-card deck draws this turn.
export type EventDieFace = 'barbarian' | 'science' | 'trade' | 'politics';

export const EVENT_DIE_FACES: readonly EventDieFace[] = [
  'barbarian',
  'barbarian',
  'barbarian',
  'science',
  'trade',
  'politics',
] as const;

export interface BarbarianState {
  // Track position. Starts at 0; rulebook track has 7 spaces — the ship
  // attacks when `position` first reaches `BARBARIAN_TRACK_LENGTH`.
  position: number;
  // How many attacks have resolved so far. Useful for UI + log derivation
  // (the very first attack also activates the robber).
  attacksResolved: number;
}

// ============================================================================
// Cities & Knights — knights, improvements, progress cards
// ============================================================================

// Knight strength. 1=basic, 2=strong, 3=mighty.
export type KnightStrength = 1 | 2 | 3;

export interface KnightRecord {
  playerId: PlayerId;
  strength: KnightStrength;
  active: boolean;
  // Set when this knight was stood up this turn (Activate, Encouragement, an
  // active Treason placement). Rulebook p.9: only knights that were active
  // at the start of the Action phase may take a knight action. Cleared at
  // endTurn. Read through `knightCanAct` (knights/legal.ts).
  activatedThisTurn?: true;
  // Set when this knight was promoted this turn: a knight may only be
  // promoted once per turn (p.9, Smithing p.14). Cleared at endTurn.
  promotedThisTurn?: true;
}

// Per-player supply of knight tokens by strength. Rulebook ships 2 of each.
export type KnightSupply = Record<PlayerId, Record<KnightStrength, number>>;

// Three city-improvement tracks. Each player has a level 0..5 on each track.
export type ImprovementTrack = 'science' | 'trade' | 'politics';

export const IMPROVEMENT_TRACKS: readonly ImprovementTrack[] = [
  'science',
  'trade',
  'politics',
] as const;

export type ImprovementLevels = Record<ImprovementTrack, number>;

// Which commodity feeds which improvement track.
export const TRACK_COMMODITY: Record<ImprovementTrack, Commodity> = {
  science: 'paper',
  trade: 'cloth',
  politics: 'coin',
};

export interface MetropolisRecord {
  playerId: PlayerId;
  // City vertex hosting the metropolis.
  vertex: VertexId;
  // True once the owner has reached level 5 — locked, can no longer be
  // taken by another player.
  permanent: boolean;
}

// Progress card kinds (rulebook p.13-16). 18 per deck × 3 decks = 54 cards.
// The two VP cards (printing, constitution) are auto-revealed when drawn
// (they don't count toward the 4-card hand limit).
export type ProgressCardKind =
  // Science (18 = 2+2+1+2+2+2+2+2+2+1)
  | 'alchemy'
  | 'crane'
  | 'engineering'
  | 'invention'
  | 'irrigation'
  | 'medicine'
  | 'mining'
  | 'progressRoadBuilding'
  | 'smithing'
  | 'printing'
  // Trade (18 = 2+2+6+2+4+2)
  | 'commercialHarborCard'
  | 'guildDues'
  | 'merchantCard'
  | 'merchantFleet'
  | 'resourceMonopoly'
  | 'tradeMonopoly'
  // Politics (18 = 2+2+3+2+2+2+2+1+2)
  | 'diplomacy'
  | 'encouragement'
  | 'espionage'
  | 'intrigue'
  | 'sabotage'
  | 'taxation'
  | 'treason'
  | 'constitution'
  | 'wedding';

export interface ProgressCardHand {
  science: ProgressCardKind[];
  trade: ProgressCardKind[];
  politics: ProgressCardKind[];
}

// ============================================================================
// Terrain & hexes
// ============================================================================

export type Terrain =
  | Resource
  | 'desert'
  | 'sea'
  | 'gold'
  | 'swamp'
  | 'lake'
  | 'wateringHole'
  | 'castle'
  // Traders & Barbarians scenario: the quarry / castle / glassworks
  // commodity hexes (non-producing, no number). Which location a hex is
  // lives in `state.tradersBarbarians.locations`.
  | 'commodity'
  // Explorers & Pirates: a spice farm (land, no number). Its advantage
  // lives in `state.explorersPirates.farms`.
  | 'spice';

export interface HexCoord {
  q: number;
  r: number;
}

export type HexId = string;

export interface Hex {
  id: HexId;
  coord: HexCoord;
  terrain: Terrain;
  numberToken: number | null;
  // Further numbers this hex also produces on, beyond `numberToken`. Absent
  // on ordinary hexes. Traders & Barbarians uses it for the Rivers of Catan
  // hex that carries both the 12 and the 2 disc, and for Fishing on Catan's
  // lake (printed 2 / 3 / 11 / 12). Read a hex's numbers through
  // `hexNumbers` / `hexRollsOn` in src/game/board/hexNumbers.ts.
  extraNumbers?: number[];
  corners: VertexId[]; // 6 vertex IDs in clockwise order, for SVG polygon rendering
  center: { x: number; y: number }; // pixel center of the hex
}

// ============================================================================
// Vertices & edges (graph derived from hex corners)
// ============================================================================

export type VertexId = string;
export type EdgeId = string;

export interface Vertex {
  id: VertexId;
  position: { x: number; y: number };
  hexes: HexId[];
  edges: EdgeId[];
  neighborVertices: VertexId[];
}

export interface Edge {
  id: EdgeId;
  vertices: [VertexId, VertexId];
  hexes: HexId[];
  neighborEdges: EdgeId[];
}

// ============================================================================
// Ports
// ============================================================================

export type PortType = 'generic' | Resource;

export interface Port {
  edge: EdgeId;
  type: PortType;
}

// ============================================================================
// Board
// ============================================================================

export interface BoardState {
  hexes: Record<HexId, Hex>;
  vertices: Record<VertexId, Vertex>;
  edges: Record<EdgeId, Edge>;
  ports: Port[];
  robberHex: HexId;
  hexIds: HexId[];
  vertexIds: VertexId[];
  edgeIds: EdgeId[];
  // Seafarers extension: present when the 'seafarers' expansion is active.
  pirateHex?: HexId;
  islandOfHex?: Record<HexId, string>;
  // Base-game Volcano scenario: the hex that erupts on its number roll.
  // When set, setup placement is blocked on any vertex adjacent to this hex
  // and the dice handler destroys a random adjacent building inline when
  // the volcano's number is rolled (settlements vanish, cities downgrade).
  volcanoHex?: HexId;
}

// ============================================================================
// Players & dev cards
// ============================================================================

export type PlayerId = string;
export type PlayerColor =
  | 'red'
  | 'blue'
  | 'orange'
  | 'white'
  | 'purple'
  | 'pink'
  | 'teal'
  | 'gold'
  | 'lime'
  | 'brown'
  | 'black'
  | 'forest'
  | 'lavender'
  | 'maroon';

export type DevCardType =
  | 'knight'
  | 'roadBuilding'
  | 'yearOfPlenty'
  | 'monopoly'
  | 'victoryPoint';

export interface DevCardHand {
  unplayed: DevCardType[];
  boughtThisTurn: DevCardType[];
  playedKnights: number;
  victoryPoints: number;
}

export interface Player {
  id: PlayerId;
  name: string;
  color: PlayerColor;
  isAI: boolean;
  resources: ResourceBank;
  devCards: DevCardHand;
  settlements: VertexId[];
  cities: VertexId[];
  roads: EdgeId[];
  ports: PortType[];
  hasLongestRoad: boolean;
  hasLargestArmy: boolean;
  // Seafarers extension. `ships` is always initialised to []; only ever
  // non-empty when the 'seafarers' expansion is active.
  ships: EdgeId[];
  movedShipThisTurn?: boolean;
  // Seafarers: ships built during the current turn. They may not be moved
  // this turn (rulebook p.2). Cleared when the turn advances.
  builtShipsThisTurn?: EdgeId[];
  // Seafarers / Forgotten Tribe: ports picked up from the tribe that the
  // player has not placed yet (no valid coastal-settlement edge at pickup
  // time). Placed as soon as a valid edge exists.
  heldPorts?: PortType[];
  // Seafarers / Forgotten Tribe: VP tokens picked up by ships (1 VP each).
  tribeVp?: number;
  // Seafarers / Cloth for Catan: cloth tokens collected from villages. Not a
  // resource — can't be traded or spent. Each pair is worth 1 VP.
  cloth?: number;
  // Seafarers / Pirate Islands: ships converted to warships with Knight
  // cards. Subset of `ships`. Strength against the pirates = count.
  warships?: EdgeId[];
  // Cities & Knights commodity hand (paper / cloth / coin). Empty bank when
  // the expansion isn't active. Note: `Player.cloth` (Seafarers cloth tokens)
  // and `commodities.cloth` (C&K commodity) are distinct — the two
  // expansions are mutually exclusive in Phase 1, so collisions can't happen.
  commodities?: CommodityBank;
  // Cities & Knights: number of city walls built (0-3). Each wall adds 2 to
  // the player's 7-roll hand-limit; a city wall comes off if a wall'd city is
  // pillaged.
  cityWalls?: number;
  // Cities & Knights: improvement track levels (0..5 each). Only populated
  // under C&K.
  improvements?: ImprovementLevels;
  // Cities & Knights: progress card hand by track. Secret, counted toward
  // the 4-card hand limit. Victory Point cards never sit here.
  progressCards?: ProgressCardHand;
  // Cities & Knights: Victory Point progress cards (Printing, Constitution)
  // placed face up in the player area as soon as they're drawn (p.10). Not
  // part of the hand: no limit, no Espionage, worth 1 VP each.
  progressVpCards?: ProgressCardKind[];
  // Cities & Knights: number of "Defender of Catan" VP tokens earned by
  // contributing the most defender strength when the barbarians lost. 1 VP
  // each.
  defenderTokens?: number;
  // Traders & Barbarians: coins / gold pieces. Earned by building on river
  // tiles (1/build) and bridges (3/build), or by trading resources to the
  // supply at the player's normal bank trade rate. Spent 2-for-1 to buy any
  // resource (max twice per turn). Not part of the resource hand — does not
  // count toward the 7-roll discard threshold and can't be stolen.
  gold?: number;
  // Traders & Barbarians / Rivers of Catan: edges where this player has built
  // a bridge. Bridges count as roads for Longest Road but are separate
  // pieces with their own placement rule (must sit on a river edge).
  bridges?: EdgeId[];
  // Traders & Barbarians / Fishing on Catan: drawn fish tokens. Each entry
  // is a value token ('one' | 'two' | 'three' fish). The old boot is NOT a
  // fish token — it lives in `state.oldBootHolder`. Capped at 7 tokens per
  // the rulebook. Not a resource — doesn't count toward 7-roll discard,
  // can't be stolen by robber, can't be traded.
  fishTokens?: Array<'one' | 'two' | 'three'>;
}

// ----- Traders & Barbarians / Fishing on Catan -----

// Pool of fish tokens shipped with the scenario. 11 ones + 10 twos + 8
// threes = 29 fish tokens, plus a single 'oldBoot' acquired by whoever
// draws it (then visible to all). Discarded fish go to a face-up pile and
// the pile reshuffles into a fresh pool when the pool empties.
export type FishTokenType = 'one' | 'two' | 'three' | 'oldBoot';

// Fishing ground tile: a frame piece filling one of the six coastal "V"
// notches. It touches two coastal edges and so three corners of the island;
// when its number is rolled every settlement (1 fish) / city (2 fish) on one
// of those corners draws fish tokens. Not a hex: the robber never sits here.
export interface FishingGround {
  // The three coastal corners the tile touches (the notch's inner corner
  // is the middle one).
  vertices: VertexId[];
  // The two coastal edges the tile lies against.
  edges: EdgeId[];
  token: number;
}

// ----- Traders & Barbarians / Rivers of Catan -----

// One river tile: the hexes it runs through, from its source (inside the
// first hex, a mountain) downstream, plus the coastal edge where it meets
// the sea (null if it ends inland). Every edge the river crosses or meets is
// a bridge site (`state.riverEdges`).
export interface RiverPath {
  hexes: HexId[];
  mouth: EdgeId | null;
}

// ----- Traders & Barbarians / Merchant Trains -----

// A placed trade wagon. Neutral pieces — they're not owned by any player,
// but they extend the road of whichever player owns a road on the same
// edge. Wagons form merchant trains starting at the watering hole hex.
export interface TradeWagon {
  edge: EdgeId;
  // The intersection the wagon faces (the train's front when it was
  // placed). Wagons sit nose-to-tail, so this is what shows which way a
  // train runs. Optional for snapshots from before trains were modelled.
  front?: VertexId;
  // Id of the merchant train the wagon was added to.
  train?: number;
}

// One of the watering hole's three train start points (rulebook: its NW,
// NE and S corners). A new train's first wagon goes on `edge`, the edge
// leaving `corner` away from the watering hole, facing `head`.
export interface WagonStartPoint {
  label: 'NW' | 'NE' | 'S';
  corner: VertexId;
  edge: EdgeId;
  head: VertexId;
}

// A merchant train: a string of wagons from a watering-hole corner. Only
// the front (`head`) can be extended — trains never branch.
export interface MerchantTrain {
  id: number;
  start: VertexId;
  head: VertexId;
  // No more wagons can be added: it ran into another train's middle, was
  // merged into another train, or its front has no free edge left.
  ended: boolean;
  // The train this one merged into (its head met that train's head; the
  // merged train continues from there).
  mergedInto?: number;
}

// Where a wagon can go: the edge, plus the train it extends (null = start a
// new train on a start edge). The same edge can extend two different
// trains when their fronts face each other, so the pair is the identity.
export interface WagonPlacement {
  edge: EdgeId;
  train: number | null;
}

// A player's public bid in the voting round: wool and wheat cards laid face
// up (both 0 = the player passed).
export interface WagonVoteBid {
  sheep: number;
  wheat: number;
}

// State for the Merchant Trains voting round (end of a turn in which the
// active player built a settlement or city). Bids go round once, starting
// with the active player clockwise. With no absolute majority, every bidder
// then names one location for all of their votes (stage 'assign').
export interface WagonVoteState {
  // Player who acquired the wagon (the active player).
  acquirerId: PlayerId;
  // Everyone, starting with the active player, clockwise.
  order: PlayerId[];
  stage: 'bid' | 'assign';
  // Index of the next player to act: into `order` while bidding, into the
  // bidders (players with a bid of 1+, in `order`) while assigning.
  turn: number;
  // Bids placed so far (public).
  bids: Record<PlayerId, WagonVoteBid>;
  // Assign stage: the location each bidder gave their votes to.
  assignments: Record<PlayerId, WagonPlacement>;
}

// Mid-resolution: the voting closed and a player must choose where the
// wagon goes. `reason` is for the prompt / log.
export interface PendingWagonPlacement {
  placerId: PlayerId;
  reason?: 'majority' | 'mostVotes' | 'activePlayer' | 'noVotes';
}

// Outcome of the latest voting round, for the Scenario panel and the log.
export interface WagonVoteResult {
  acquirerId: PlayerId;
  bids: Record<PlayerId, WagonVoteBid>;
  assignments: Record<PlayerId, WagonPlacement>;
  // How the location was decided.
  decidedBy: 'majority' | 'location' | 'mostVotes' | 'activePlayer' | 'noVotes' | 'onlyOption';
  chooser: PlayerId | null;
  placement: WagonPlacement;
}

// ----- Traders & Barbarians / Catan Event Cards -----

export type EventCardKind =
  | 'beautifulDay'
  | 'calmSeas'
  | 'conflict'
  | 'earthquake'
  | 'epidemic'
  | 'goodNeighbors'
  | 'helpfulNeighbor'
  | 'newYear'
  | 'plentifulYear'
  | 'robberAttacks'
  | 'robberFlees'
  | 'tournament'
  | 'tradeAdvantage';

export interface EventCard {
  id: number;
  kind: EventCardKind;
  // Production number on the card's disc. null only for New Year.
  number: number | null;
}

// One answer an event is waiting for, from one player.
export interface EventChoice {
  playerId: PlayerId;
  // takeResource: pick 1 resource from the supply (Plentiful Year, Calm
  // Seas, Tournament). giveResource: give 1 card of your choice (Good
  // Neighbors: to `recipients[0]`, the player on your left; Helpful
  // Neighbor: to any of `recipients`). steal: take 1 random card from a
  // player of your choice, or pass (Conflict, Trade Advantage). damageRoad:
  // turn one of your roads sideways (Earthquake).
  kind: 'takeResource' | 'giveResource' | 'steal' | 'damageRoad';
  recipients?: PlayerId[];
}

export interface EventCardsState {
  // Face-down deck; index 0 is the top card.
  deck: EventCard[];
  // The card flipped this turn (shown in place of the dice). Kept until the
  // next flip.
  current: EventCard | null;
  // True when this turn's flip hit New Year and the deck was rebuilt.
  newYear?: boolean;
  // An event waiting on answers (phase 'eventResolution'); production for
  // `card.number` follows once `choices` is empty.
  pending?: {
    card: EventCard;
    choices: EventChoice[];
    // Good Neighbors: gifts are handed over together once everyone chose,
    // so nobody passes on a card they just received.
    gifts: Array<{ from: PlayerId; to: PlayerId; resource: Resource }>;
  };
}

// ----- Traders & Barbarians / Barbarian Attack -----

// The scenario's own 26-card development deck (rulebook p.15). A bought card
// is played at once.
export type BarbarianCardType = 'capture' | 'knighthood' | 'swiftKnight' | 'treason';

// Treason moves one barbarian. `from: null` = from the supply (only when the
// coastal hexes don't hold enough barbarians to move).
export interface BarbarianTreasonMove {
  from: HexId | null;
  to: HexId;
}

// Knight-loss die faces → the castle tile's three edge colours. Purple = the
// edges parallel to a hex's NW and SE edges ("/"), green = parallel to NE and
// SW ("\"), brown = the vertical W / E edges.
export type BarbarianEdgeColor = 'purple' | 'green' | 'brown';

// One victory over the barbarians on a coastal hex (expel step), kept for
// the log and the scenario panel.
export interface BarbarianExpelResult {
  hex: HexId;
  barbarians: number;
  // Knights on the hex's edges, per involved player.
  knights: Record<PlayerId, number>;
  prisoners: Record<PlayerId, number>;
  // Involved players who got no prisoner (3 gold each instead).
  consolation: PlayerId[];
  // Tie-break dice (2d6 sums), in the order rolled, when any were needed.
  rolls?: Record<PlayerId, number[]>;
  // The hex was conquered and is now liberated.
  liberated: boolean;
  lossDie: number;
  lossColor: BarbarianEdgeColor;
  knightsLost: Record<PlayerId, number>;
}

export type BarbarianAttackEvent =
  | {
      kind: 'landing';
      playerId: PlayerId;
      // The accepted rolls (7s and repeats were re-rolled), in order.
      rolls: Array<{ dice: [number, number]; hex: HexId; placed: boolean; conquered: boolean }>;
      // The supply ran out before the third roll.
      supplyEmpty: boolean;
    }
  | {
      kind: 'cardDrawn';
      playerId: PlayerId;
      card: BarbarianCardType;
      // Capture cards drawn first and discarded (no barbarian to capture).
      skippedCaptures: number;
      // The card could not be used (no knight left / no free castle edge /
      // no legal Treason move) and was discarded.
      wasted: boolean;
    }
  | { kind: 'expel'; playerId: PlayerId; results: BarbarianExpelResult[] };

export interface BarbarianAttackState {
  // Barbarians standing on each coastal hex (0-3). Missing key = 0. Three
  // barbarians = the hex is conquered.
  barbarians: Record<HexId, number>;
  // Barbarians next to the board. 36 total = supply + on hexes + prisoners.
  supply: number;
  // The 12 coastal hexes in expel order: clockwise from the 4 next to the
  // castle, ending with the castle hex.
  coastalHexes: HexId[];
  castleHex: HexId;
  // 5-6 players: both castle hexes (`castleHex` is the first). Absent with
  // one castle — read castles through `castleHexes(ba)` (barbarianAttack/state.ts).
  castleHexes?: HexId[];
  // Knights on edges. One knight per edge.
  knights: Record<EdgeId, PlayerId>;
  // Barbarians taken prisoner, per player. Every 2 = 1 VP.
  prisoners: Record<PlayerId, number>;
  // Face-down development deck (drawn from the end) and the discard pile
  // (reshuffled with the seeded RNG when the deck runs out).
  deck: BarbarianCardType[];
  discard: BarbarianCardType[];
  // A bought card waiting for its choice (phase 'barbarianCard').
  pendingCard?: { playerId: PlayerId; card: BarbarianCardType };
  // End-of-turn knight movement (phase 'barbarianKnightMoves'): edges where
  // a knight already moved this turn sits.
  movedKnights?: EdgeId[];
  // Events produced by the most recent action that produced any (landing
  // rolls, card draws, expel results). `seq` increments each time so the log
  // can tell a new batch from an old one.
  lastEvents?: { seq: number; events: BarbarianAttackEvent[] };
}

// ----------------------------------------------------------------------------
// Traders & Barbarians scenario (2025 rulebook pp. 20-24)
// ----------------------------------------------------------------------------

export type CommodityLocationId = 'quarry' | 'castle' | 'glassworks';
export type CommodityGood = 'sand' | 'marble' | 'tools' | 'glass';
// The scenario's 25-card development deck. Knight / Road Building / VP go
// into `player.devCards` like base cards; Swift Journey is held in
// `TradersBarbariansState.swiftJourney` (it isn't a base DevCardType).
export type TbDevCard = 'knight' | 'roadBuilding' | 'swiftJourney' | 'victoryPoint';

export interface CommodityLocation {
  id: CommodityLocationId;
  hex: HexId;
  // The centre plaza: an extra board vertex at the hex centre (no
  // settlement; a wagon entering it ends its move, delivers, picks up).
  plaza: VertexId;
  // The 4 interior paths (corner -> plaza), ordinary road-buildable edges.
  paths: EdgeId[];
  // The 3 frame-side edges with an "X" marker (no roads).
  xEdges: EdgeId[];
  // Face-down token stack, drawn from the END (top = last element).
  stack: CommodityGood[];
  // Goods this location buys.
  needs: CommodityGood[];
}

export interface TbWagon {
  vertex: VertexId;
  // Wagon board column, 1..5.
  level: number;
  // The token on the wagon board (face up), with the location it came from.
  cargo: { good: CommodityGood; from: CommodityLocationId } | null;
  // Tokens delivered (kept face down, 1 VP each).
  delivered: number;
}

// The End of Turn phase ('wagonMoves'): the active player's movement.
export interface TbWagonTurn {
  // Movement points left in the current "Move your wagon" action.
  mp: number;
  // 1 = the normal move; 2 = the extra move a Swift Journey grants.
  moveAction: 1 | 2;
  // Wheat already spent for +2 MP in this move action.
  boosted: boolean;
  // The wagon entered a plaza: this move action is over.
  ended: boolean;
  // Edges moved this turn (both move actions).
  steps: number;
  // Barbarians (indices into `barbarians`) already driven at this turn.
  triedBarbarians: number[];
  // A Swift Journey was played this turn.
  swiftJourney: boolean;
}

export type TbEvent =
  | { kind: 'reroll'; playerId: PlayerId; dice: [number, number]; rerolled: Array<[number, number]> }
  | {
      kind: 'barbarianMoved';
      playerId: PlayerId;
      reason: 'seven' | 'knight' | 'driveOff';
      barbarian: number;
      from: EdgeId;
      to: EdgeId;
      // Road owner robbed (7 / Knight on a road), and whether a card was taken.
      victim?: PlayerId;
      stole?: boolean;
    }
  | { kind: 'driveOff'; playerId: PlayerId; barbarian: number; die: number; success: boolean }
  | { kind: 'toll'; playerId: PlayerId; owner: PlayerId }
  | { kind: 'deliver'; playerId: PlayerId; good: CommodityGood; location: CommodityLocationId; gold: number }
  | { kind: 'pickUp'; playerId: PlayerId; good: CommodityGood; location: CommodityLocationId }
  | { kind: 'stackEmpty'; playerId: PlayerId; location: CommodityLocationId }
  | { kind: 'upgrade'; playerId: PlayerId; level: number }
  | { kind: 'boost'; playerId: PlayerId }
  | { kind: 'swiftJourney'; playerId: PlayerId }
  | { kind: 'wagonDone'; playerId: PlayerId; steps: number };

export interface TradersBarbariansState {
  locations: CommodityLocation[];
  // The 3 barbarians, each on an edge. Index = the barbarian's identity
  // (drive-offs are once per barbarian per turn).
  barbarians: EdgeId[];
  wagons: Record<PlayerId, TbWagon>;
  // The scenario's face-down development deck (drawn from the end).
  deck: TbDevCard[];
  // Swift Journey cards held (bought this turn = not yet playable).
  swiftJourney: Record<PlayerId, { unplayed: number; boughtThisTurn: number }>;
  // Present iff phase is 'wagonMoves'.
  wagonTurn?: TbWagonTurn;
  // Present iff phase is 'moveBarbarian': who moves which barbarian, why,
  // and the phase play resumes in.
  pendingBarbarian?: {
    playerId: PlayerId;
    reason: 'seven' | 'knight' | 'driveOff';
    // Drive-off: the barbarian that must move. Otherwise any of the 3.
    barbarian?: number;
    returnTo: 'rollOrPlayKnight' | 'main' | 'wagonMoves';
  };
  // Events of the most recent action that produced any (log). `seq`
  // increments each time.
  lastEvents?: { seq: number; events: TbEvent[] };
}

// ----- Explorers & Pirates -----

// The two unexplored regions: parrot hexes (green, north) and goose hexes
// (orange, south). Each has its own face-down number disc stack.
export type EpRegion = 'parrot' | 'goose';

// Pieces carried by ships and stored on harbor settlements. Settlers and
// fish hauls are large (fill both slots); crews and spice sacks are small.
export type EpCargo = 'settler' | 'crew' | 'fish' | 'spice';

// Spice farm advantages (rulebook p. 15).
export type EpSpiceAbility = 'swiftVoyage' | 'fastGold' | 'pirateBonus';

export type EpMission = 'pirateLairs' | 'fish' | 'spice';

// What lies under a face-down hex. The board shows sea until it's explored.
export interface EpHiddenTile {
  region: EpRegion;
  terrain: Terrain;
  // Fish shoal (terrain 'sea'): its die number 1-6.
  shoal?: number;
  // Spice farm (terrain 'spice'): its advantage (+ the Pirate Bonus number).
  ability?: EpSpiceAbility;
  pirateNumber?: number;
}

export interface EpShip {
  id: string;
  owner: PlayerId;
  edge: EdgeId;
  cargo: EpCargo[];
}

// A gold field found by exploring. Pirates hold it until the third crew
// lands; `number` is the lair token's face-down number disc.
export interface EpLair {
  hex: HexId;
  number: number;
  crews: PlayerId[];
  captured: boolean;
}

export interface EpSpiceFarm {
  hex: HexId;
  ability: EpSpiceAbility;
  pirateNumber?: number;
  // Players whose spice sack is still on the farm (one each).
  sacks: PlayerId[];
  // Players with a crew on the farm (permanent, one each).
  crews: PlayerId[];
}

export interface EpShoal {
  hex: HexId;
  number: number;
  haul: boolean;
}

// Where a piece sits: on a harbor settlement or on a ship.
export type EpLocation = { harbor: VertexId } | { ship: string };

export interface EpMovementState {
  // The ship whose move is under way and its movement points left.
  moving: string | null;
  mp: number;
  // Ships that have moved (or started moving) this turn — never battle-ready
  // again this turn, and their move can't be resumed once another starts.
  moved: string[];
  // Ships boosted with 1 wool this turn (+2 MP, once per ship).
  boosted: string[];
  // Ships that already paid the pirate's tribute this turn.
  paidTribute: string[];
  // Ships that already tried to chase the pirate away this turn.
  chased: string[];
  // The once-per-turn fish roll.
  fishRolled: boolean;
}

export type EpEvent =
  | { kind: 'explore'; playerId: PlayerId; hex: HexId; terrain: Terrain; number?: number; reward: Resource | 'gold' | null }
  | { kind: 'production'; total: number; gold: Record<PlayerId, number> }
  | { kind: 'tribute'; playerId: PlayerId; to: PlayerId }
  | { kind: 'chase'; playerId: PlayerId; die: number; success: boolean }
  | { kind: 'pirate'; playerId: PlayerId; hex: HexId; stoleFrom: PlayerId | null; stoleGold: boolean; haulLost: boolean }
  | { kind: 'fishRoll'; playerId: PlayerId; die: number; hex: HexId | null }
  | { kind: 'loadFish'; playerId: PlayerId; hex: HexId }
  | { kind: 'loadSpice'; playerId: PlayerId; hex: HexId }
  | { kind: 'crewToFarm'; playerId: PlayerId; hex: HexId; ability: EpSpiceAbility }
  | { kind: 'crewToLair'; playerId: PlayerId; hex: HexId; crews: number }
  | { kind: 'deliver'; playerId: PlayerId; fish: number; spice: number }
  | { kind: 'found'; playerId: PlayerId; vertex: VertexId }
  | {
      kind: 'lairCaptured';
      hex: HexId;
      number: number;
      involved: PlayerId[];
      rolls: Array<{ playerId: PlayerId; die: number; crews: number }>;
      hero: PlayerId;
    }
  | { kind: 'track'; playerId: PlayerId; mission: EpMission; from: number; to: number }
  | { kind: 'fastGold'; playerId: PlayerId; give: Resource };

export interface ExplorersPiratesState {
  // Face-down hexes and what lies under each (removed when explored).
  hidden: Record<HexId, EpHiddenTile>;
  // Region of every hex from the two unexplored areas (art for the backs).
  regionOf: Record<HexId, EpRegion>;
  // Face-down number disc stacks per region and the pirate lair tokens
  // (drawn from the end).
  discs: Record<EpRegion, number[]>;
  lairTokens: number[];
  // The Council of Catan hex and its two anchors (deliveries).
  councilHex: HexId;
  councilAnchors: VertexId[];
  // Hexes of the starting island; the pirate may not go next to it.
  startIsland: HexId[];
  // Sea printed on the frame (ships sail there, the pirate may not).
  frameHexes: HexId[];
  // Setup intersections for the starting harbor settlements.
  harborSites: VertexId[];
  // Harbor settlements → the pieces stored on them. The owner is whoever
  // has the vertex in `player.settlements` (a harbor settlement produces
  // like a settlement and is worth 2 VP).
  harbors: Record<VertexId, EpCargo[]>;
  ships: EpShip[];
  nextShipId: number;
  // The pirate ship on the board (at most one at a time).
  pirate: { owner: PlayerId; hex: HexId } | null;
  lairs: EpLair[];
  farms: EpSpiceFarm[];
  shoals: EpShoal[];
  fishSupply: number;
  // Crews returned from captured lairs to the supply are just "not on the
  // board"; crews on board are counted from ships / harbors / lairs / farms.
  // Mission tracks: position per player (0 = start) and when the marker
  // arrived on its space (lower = deeper in the stack, keeps the tile).
  tracks: Record<EpMission, Record<PlayerId, number>>;
  arrivals: Record<EpMission, Record<PlayerId, number>>;
  trackSeq: number;
  // Present iff phase is 'epMovement'.
  movement?: EpMovementState;
  // Lairs captured during this Movement phase; resolved when it ends.
  pendingLairs: HexId[];
  // Present iff phase is 'epPlacePirate'.
  pendingPirate?: { playerId: PlayerId; reason: 'seven' | 'chase'; returnTo: 'main' | 'epMovement' };
  // Fast Gold trades made this turn (once per Fast Gold farm with a crew).
  fastGoldUsed: number;
  // 5-6 players: the Special Building Phase after a turn. The builder is the
  // seat at `currentPlayerIndex` (phase 'main'); the turn's player stays at
  // `turnHolderIndex`; `queue` = the players still to come, in turn order.
  specialBuild?: { queue: PlayerId[] };
  lastEvents?: { seq: number; events: EpEvent[] };
}

// ============================================================================
// Game phase & state
// ============================================================================

export type GamePhase =
  | 'setupRound1'
  | 'setupRound2'
  // Seafarers / Cloth for Catan: a third starting settlement, placed in
  // normal turn order after the snake rounds.
  | 'setupRound3'
  | 'rollOrPlayKnight'
  | 'discard'
  | 'moveRobber'
  | 'main'
  | 'gameOver'
  // Traders & Barbarians / Merchant Trains: end-of-turn voting + placement.
  | 'wagonVoting'
  | 'placeWagon'
  // Traders & Barbarians / Barbarian Attack: the choice for a development
  // card played on purchase, and the end-of-turn knight movement step.
  | 'barbarianCard'
  | 'barbarianKnightMoves'
  // Traders & Barbarians scenario: placing a barbarian (after a 7, a Knight
  // or a successful drive-off), and the End of Turn wagon movement.
  | 'moveBarbarian'
  | 'wagonMoves'
  // Traders & Barbarians / Catan Event Cards: players answer the flipped
  // event (pick / give / steal / damage a road) before production.
  | 'eventResolution'
  // Traders & Barbarians / Fishing on Catan: players whose fish draws hit
  // the 7-token cap this production decide (in turn order) whether to swap
  // one token for a fresh draw (`swapFish`).
  | 'fishSwap'
  // Seafarers extension phases.
  | 'chooseRobberOrPirate'
  | 'movePirate'
  | 'chooseGoldResource'
  // Seafarers / Forgotten Tribe: place a port picked up from the tribe.
  | 'placeTribePort'
  // Seafarers / Pirate Islands: there is no robber; on a 7 the roller
  // steals one random card from any player.
  | 'stealResource'
  // Cities & Knights sub-phases. All transitions live on the C&K module.
  | 'displacedKnightMove'
  | 'placeMetropolis'
  | 'chooseProgressCardPick'
  | 'progressCardDiscard'
  | 'placeMerchant'
  | 'removeRoad'
  | 'treasonRemoveKnight'
  | 'treasonPlaceKnight'
  | 'commercialHarborOffer'
  | 'weddingGive'
  | 'aqueductPick'
  // Barbarians driven off with a tie at the top: each tied player draws a
  // progress card from the deck of their choice (pendingDefenderTieDraw).
  | 'defenderTieDraw'
  // Barbarians won: a losing player with 2+ pillageable cities picks which
  // one is reduced to a settlement (pendingPillage).
  | 'choosePillage'
  // Explorers & Pirates: the Movement phase after the Action phase, and
  // placing your pirate ship (after a 7 or a successful chase).
  | 'epMovement'
  | 'epPlacePirate'
  // The Rivals for Catan: the Theme Games' set-up (starting hands, region
  // arrangement), a decision someone owes (`rivals.pending`), and the end of
  // your turn (replenish your hand, exchange a card).
  | 'rivalsSetup'
  | 'rivalsDecision'
  | 'rivalsEndOfTurn'
  // Catan: Starfarers phases (Flight phase and Encounter card resolution) and
  // Starfarers Duel phases (Sector Flight and Pirate encounter).
  | 'sfFlight'
  | 'sfEncounter'
  // Catan: Starfarers 5-6 player set-up rounds and decisions someone owes
  // (`starfarers.pending`: encounter answers and results, Travelers' cards).
  | 'sfSetup'
  | 'sfDecision'
  | 'sfdFlight'
  | 'sfdPirate'
  // Starfarers Duel: a decision someone owes (`starfarersDuel.choice`: the
  // starting modules, a production pick, a pirate's reward / damage, the
  // Sensor module) and choosing the sector to explore.
  | 'sfdChoice'
  | 'sfdChooseSector';

export interface SetupState {
  // 'ship': Explorers & Pirates' third setup round places a ship (with a
  // settler) next to the starting harbor settlement after the road.
  step: 'settlement' | 'road' | 'ship';
  lastPlacedSettlement: VertexId | null;
}

export interface DiscardState {
  required: Record<PlayerId, number>;
}

export interface RobberMoveContext {
  // 'knight' covers BOTH the legacy dev-card knight (base/Seafarers) and
  // the C&K "chase the robber" knight action. 'taxation' is C&K only.
  reason: 'sevenRoll' | 'knight' | 'taxation';
  returnTo: 'main' | 'rollOrPlayKnight';
}

/**
 * The trained network that plays a base game's AI seats. One level now: Hard.
 * (Older builds also offered 'easy' / 'normal'; rooms, replays and settings
 * that still carry them play Hard — see `neuralLevel` in src/ai/nn.)
 */
export type AiLevel = 'hard';

export interface GameSettings {
  numPlayers: number;
  victoryPointsToWin: number;
  expansions: string[];
  // Optional scenario identifier. Currently used by the Seafarers expansion
  // to pick between 'headingForNewShores' / 'fourIslands' / 'fogIsland'.
  scenarioId?: string;
  // Optional base-game scenario identifier. Picks between the colonist.io-
  // style Fun Maps ('standard' / 'goldRush' / 'volcano' / 'blackForest' /
  // 'diamond' / 'gear' / 'lakes' / 'pond' / 'twirl'). Ignored when the
  // Seafarers expansion is active. Defaults to 'standard'.
  baseScenarioId?: string;
  // Per-turn time limit for human players, in seconds. 0/undefined = no
  // limit. Resets on every turn change. When the timer hits zero the UI
  // auto-finishes any committed sub-phase (discard / robber / etc.) using
  // AI defaults, then ends the turn. AI seats ignore this — they pace
  // themselves via AIDriver.
  turnTimerSec?: number;
  // Set (to 'hard') when a base game (standard board, no expansions) plays
  // its AI seats with the trained network from src/ai/nn. Other rule sets —
  // and a base game without it — use the heuristic AI.
  aiLevel?: AiLevel;
  // Traders & Barbarians: scenario picker (currently only 'riversOfCatan').
  // Only consulted when expansions includes the T&B id. Mutually exclusive
  // with `scenarioId` (Seafarers) and `baseScenarioId` (Fun Maps).
  tradersScenarioId?: string;
  // Traders & Barbarians: opt-in variants layered on top of any game.
  // Variants are tiny rule modifiers shipped with the T&B box but composable
  // with base / Seafarers / Fun Map games.
  tradersVariants?: {
    // "Friendly Robber" — the robber may not go to a hex with a building of
    // a player who has only 2 (public) VPs. With no valid hex it goes to
    // the desert, stealing only from a neighbour with more than 2 VPs.
    // Variants work with any rule set (base, Seafarers, T&B scenarios).
    friendlyRobber?: boolean;
    // "Strongest Ports / Harbors of Catan" — the first player with 3 VPs
    // in buildings on harbors takes a 2 VP tile; a player with more takes
    // it over. Target VP bumps by 1 when on.
    strongestPorts?: boolean;
    // "Catan Event Cards" — an event deck replaces the dice: each turn
    // flips a card, resolves its event, then produces for its number.
    eventCards?: boolean;
  };
  // User-authored custom map. When set, overrides every other board source
  // (Seafarers scenario, Fun Map, base) — createGame routes through
  // `generateCustomMapBoard`. The map's `seafarers` flag determines whether
  // island chips / fog state are populated.
  customMap?: import('./customMap/types').CustomMap;
  // Number of starting-settlement rounds. 3 = Cloth for Catan (a third
  // settlement in normal order; only the third collects resources).
  // Set by createGame from the scenario; undefined = 2.
  setupRounds?: 2 | 3;
  // Explorers & Pirates: scenario id (`EpScenarioId`: the Mission Guide's
  // four scenarios or the Rulebook's complete one; unset = the complete one).
  explorersPiratesScenarioId?: string;
  // Rivals for Catan (2-player card game): scenario id (`RivalsScenarioId`).
  rivalsScenarioId?: string;
  // The Duel of the Princes: draw all three Theme Sets at random instead of
  // each player choosing one.
  rivalsDuelRandomSets?: boolean;
  // Catan: Starfarers scenario id (`StarfarersScenarioId`).
  starfarersScenarioId?: string;
  // 5+ players without the paired-player rule: after each turn the other
  // players may build in turn order (the Special Building Phase of the
  // Explorers & Pirates 5-6 rules). Set by createGame; `usesPairedRules`
  // reads it.
  specialBuildingPhase?: boolean;
  // Balanced dice (any rule set): the rolls so far bias the next one
  // (modules/balancedDice). The engine draws the dice from the seeded RNG and
  // ignores the action's own.
  balancedDice?: boolean;
  // A 7 makes everyone holding MORE than this many resource cards discard
  // half. Undefined = 7 (the rulebook); 2-player games use 9 (createGame).
  discardLimit?: number;
}

/** Balanced dice's memory of the rolls so far (`settings.balancedDice`). */
export interface BalancedDiceState {
  /** Rolls of each total, index = total (0 and 1 unused). */
  counts: number[];
  /** The last few totals, newest last. */
  recent: number[];
  /** 7s each player has rolled. */
  sevens: Record<PlayerId, number>;
}

export interface PendingTrade {
  proposerId: PlayerId;
  give: Partial<ResourceBank>;
  receive: Partial<ResourceBank>;
  // Traders & Barbarians coins (only when `state.coinsInPlay`): gold the
  // proposer offers / asks for alongside (or instead of) cards.
  giveGold?: number;
  receiveGold?: number;
  // Cities & Knights: commodities on either side of the offer (p.7 "you may
  // trade any combination of resources and commodities").
  giveCommodities?: Partial<CommodityBank>;
  receiveCommodities?: Partial<CommodityBank>;
  // Players who have explicitly rejected this offer. Purely informational —
  // a rejection does not cancel the trade; the proposer can still wait for
  // another player to accept or for the timer/end-turn auto-cancel.
  rejectedBy: PlayerId[];
  // Players who said yes to the active player's offer. A yes moves nothing:
  // the proposer then picks one of them (`confirmTrade`) or walks away, so
  // they choose when several accept, and can refuse to deal with, say, the
  // leader.
  acceptedBy?: PlayerId[];
  // Counter-offers, one per player at most. They sit beside the offer, which
  // stays open to everyone else; the proposer may take one instead
  // (`confirmTrade { with, counter: true }`). Countering is that player's
  // answer to the offer (it drops their yes / no; a no withdraws it).
  counters?: CounterOffer[];
}

/** A counter-offer to the pending trade, from its maker's side. */
export interface CounterOffer {
  by: PlayerId;
  /** What the counterer gives / wants. */
  give: Partial<ResourceBank>;
  receive: Partial<ResourceBank>;
  giveGold?: number;
  receiveGold?: number;
  giveCommodities?: Partial<CommodityBank>;
  receiveCommodities?: Partial<CommodityBank>;
}

export interface GameState {
  settings: GameSettings;
  rngState: number;
  board: BoardState;
  players: Player[];
  playerOrder: PlayerId[];
  currentPlayerIndex: number;
  phase: GamePhase;
  setupState?: SetupState;
  discardState?: DiscardState;
  pendingRobberMove?: RobberMoveContext;
  pendingTrade?: PendingTrade;
  bank: ResourceBank;
  devCardDeck: DevCardType[];
  hasRolledThisTurn: boolean;
  hasPlayedDevCardThisTurn: boolean;
  tradesProposedThisTurn: number;
  // Counter-offers each player has made this turn (absent = none); the AI
  // limits itself with it (src/ai/counterLimits.ts), humans are unlimited.
  countersThisTurn?: Partial<Record<PlayerId, number>>;
  largestArmy: { holder: PlayerId; size: number } | null;
  longestRoad: { holder: PlayerId; length: number } | null;
  lastRoll: { dice: [number, number]; total: number; player: PlayerId } | null;
  // Balanced dice's roll history (only with `settings.balancedDice`).
  balancedDice?: BalancedDiceState;
  winner: PlayerId | null;
  // Which board layout this game uses. '5-6' = 5-6 player expansion (30 hexes,
  // 11 ports, 28 number tokens). '7-8' = unofficial 7-8 player extension
  // (37 hexes, 13 ports, 35 number tokens, scaled bank + dev deck). Both
  // 5+ player layouts use the 2022 paired-player turn rule.
  // Optional for backwards-compat with snapshots from before the expansion.
  boardVariant?: '3-4' | '5-6' | '7-8';
  // 5+ player paired-player rule: index of Player 1 (the dice-roller and full
  // trader) within `playerOrder`. Player 2 is derived as
  // `(turnHolderIndex + 3) % players.length`. During a paired turn,
  // `currentPlayerIndex` rotates between the two — equal to turnHolderIndex
  // when Player 1 is acting, equal to Player 2's index when Player 2 is acting.
  // Optional only for backwards-compat with snapshots that pre-date it;
  // 5+ player games always set it.
  turnHolderIndex?: number;
  // Per-player log of which resources they've given/received via TRADES
  // (bank trades + accepted player trades) during the current real turn.
  // Used by the AI to skip reverse / roundabout trade proposals — if you
  // just RECEIVED ore, you shouldn't immediately propose to GIVE ore. Cleared
  // when the turn-holder advances; entries are arrays-as-sets for wire
  // serialization (Sets don't survive JSON round-trips).
  tradeResourcesThisTurn?: Record<
    PlayerId,
    { given: Resource[]; received: Resource[] }
  >;
  // Per-player log of trade SHAPES already proposed this turn (whether
  // they were accepted, cancelled, or rejected). The AI consults this to
  // avoid re-proposing the exact same {give, receive} when opponents'
  // hands haven't changed since the last attempt — that's the loop that
  // drags games out. Cleared on real turn advance.
  proposedTradesThisTurn?: Record<
    PlayerId,
    Array<{ give: Partial<ResourceBank>; receive: Partial<ResourceBank> }>
  >;
  // Seafarers extension. All optional, only populated when expansion is active.
  pendingPirateMove?: RobberMoveContext;
  // `returnTo` records what phase to resume once every pending player has
  // picked. Defaults to 'main' (the gold-roll case). 'setupRound2' is used
  // when a gold-adjacent settlement was placed during setup round 2 — after
  // the pick is made we drop back into setup road placement.
  goldChoiceState?: {
    pending: Record<PlayerId, number>;
    returnTo?: 'main' | 'setupRound1' | 'setupRound2' | 'setupRound3' | 'rollOrPlayKnight';
    // Pirate Islands: the picks came from beating the pirate fleet on a 7;
    // once they're made, "Resolve a 7" starts (discards, then the steal).
    afterPicks?: 'resolveSeven';
  };
  islandChips?: IslandChip[];
  // Seafarers: island ids (see board.islandOfHex) that starting settlements
  // must touch. Undefined = anywhere.
  startingIslands?: string[];
  // Seafarers: land hexes that don't count as land for settlement placement
  // (Forgotten Tribe: hexes without a number disc; Cloth for Catan: the
  // small village islands). A settlement needs at least one adjacent land
  // hex outside this list.
  settlementBlockedHexes?: HexId[];
  // Seafarers: land hexes the robber may not be moved to (Forgotten Tribe:
  // hexes without a number disc; Cloth for Catan: the small islands).
  robberBlockedHexes?: HexId[];
  // Seafarers: vertices where starting settlements may not go (Wonders of
  // Catan: Great Wall / Great Bridge / "X" markers).
  setupBlockedVertices?: VertexId[];
  // Settlements nobody owns (the 5-player beginner set-up leaves the unused
  // color's settlements on the board). They count like an opponent's
  // building for the distance rule and stop roads and Longest Road passing
  // through, but produce nothing and score nothing.
  inactiveSettlements?: VertexId[];
  // Seafarers: the Longest Route / Largest Army tiles are returned to the box
  // in some scenarios (Cloth for Catan, Pirate Islands).
  noLongestRoad?: boolean;
  noLargestArmy?: boolean;
  // Seafarers / Forgotten Tribe: VP tokens, development cards and ports
  // placed on edges around the tribe's islands. Picked up by building or
  // moving a ship onto the edge.
  tribeTokens?: TribeToken[];
  // Seafarers / Forgotten Tribe: port being placed in the 'placeTribePort'
  // phase (taken from the placing player's `heldPorts`).
  pendingTribePort?: { playerId: PlayerId; portType: PortType };
  // Seafarers / Wonders of Catan: marker vertices that gate wonder claims
  // (Great Wall, Great Bridge, Lighthouse).
  wonderSites?: Partial<Record<WonderId, VertexId[]>>;
  // Seafarers / Cloth for Catan: the villages on the small islands, plus
  // the general cloth supply.
  clothVillages?: ClothVillage[];
  clothSupply?: number;
  // Seafarers / Pirate Islands state (fleet path, fortresses, last attack).
  pirateIslands?: PirateIslandsState;
  // Seafarers / Fog Island: hexes that start hidden under fog. Removed
  // from this list as players build settlements / roads / ships adjacent
  // to them. Empty / undefined when no fog is active. The terrain on the
  // hex itself is still set; we just gate the UI on this list and grant
  // the reveal bonus at the moment of unveiling.
  unrevealedFogHexes?: HexId[];
  // Seafarers / Wonders of Catan: one entry per wonder tile in play. A
  // player claims one wonder (meeting its requirement), then builds its
  // four levels. Completing level 4 wins; so does reaching the VP target
  // with a strictly higher wonder level than everyone else.
  wonders?: WonderState[];
  // ----- Cities & Knights extension -----
  // Commodity bank (paper / cloth / coin). Mirrors `bank` but for the three
  // C&K commodities. Decrements when cities produce commodities; refunds on
  // spend.
  commodityBank?: CommodityBank;
  // Barbarian track state — present iff C&K is active. Cleared back to {0,n}
  // when the barbarians attack.
  barbarian?: BarbarianState;
  // Last event-die face rolled this game. Stored for the UI to render the
  // event die alongside the production dice.
  lastEventDie?: EventDieFace;
  // Whether the robber is "active". In C&K the robber starts offshore — it
  // doesn't move or steal on 7s until the first barbarian attack resolves,
  // at which point it activates on the desert. Always considered true in
  // base / Seafarers games (the flag is just absent there).
  robberActive?: boolean;
  // Which city-vertices currently have a city wall built. Keyed by vertex
  // so the board renderer can find walls without scanning players. Walls
  // come off when the city is pillaged.
  cityWalls?: Record<VertexId, PlayerId>;
  // Knights placed on the board, keyed by vertex. Each knight tracks its
  // owner, strength (1/2/3), and active/inactive status. Vertices not in
  // the map have no knight.
  knights?: Record<VertexId, KnightRecord>;
  // Per-player supply of knight tokens remaining. Rulebook: 2 of each
  // strength per player.
  knightSupply?: KnightSupply;
  // Per-track metropolis owner. `null` means no one has reached level 4
  // yet. `permanent: true` means the holder reached level 5 first; no
  // other player can take it.
  metropolises?: Record<ImprovementTrack, MetropolisRecord | null>;
  // Three face-down progress card decks (drawn on the event die). Shuffled
  // at game start. Each draws from the top.
  progressDecks?: Record<ImprovementTrack, ProgressCardKind[]>;
  // The merchant piece (C&K progress card "Merchant"). Owner gets +1 VP
  // and a 2:1 trade rate on the hex's resource (not commodity).
  merchant?: { ownerId: PlayerId; hexId: HexId };
  // Per-turn flags reset on endTurn:
  // Deprecated: promotion is once per KNIGHT per turn
  // (KnightRecord.promotedThisTurn). Never set any more.
  promotedKnightThisTurn?: boolean;
  // Vertices of knights activated this turn (they can't take an action this
  // same turn, p.9). Kept for readers; the source of truth is
  // KnightRecord.activatedThisTurn (see knightCanAct).
  activatedKnightsThisTurn?: VertexId[];
  // Commercial Harbor played this turn: the active player may offer each
  // other player one resource (once each) for a commodity of their choice.
  commercialHarbor?: { offererId: PlayerId; offeredTo: PlayerId[] };
  // Set when endTurn found the active player over the 4-card progress limit:
  // once they've discarded down, the turn ends by itself.
  endTurnAfterProgressDiscard?: boolean;
  hasPlayedProgressCardThisTurn?: boolean;
  // Merchant Fleet card flag (this turn only): 2:1 on this resource/commodity.
  merchantFleetActive?: {
    kind: 'resource' | 'commodity';
    which: Resource | Commodity;
  };
  // Crane: next buildCityImprovement costs 1 fewer commodity.
  craneActive?: boolean;
  // Engineering: next buildCityWall is free.
  engineeringActive?: boolean;
  // Medicine: next buildCity costs 1 wheat + 2 ore (instead of 2+3).
  medicineActive?: boolean;
  // Diplomacy "remove own road" follow-up — true when the next buildRoad
  // is free because we just diplomatically removed one of our own roads.
  diplomacyFreeRoad?: boolean;
  // Alchemy pre-roll override. When set, the next rollDice uses these
  // values instead of the action payload.
  pendingAlchemy?: [number, number];
  // Sub-phase containers:
  pendingMetropolis?: { track: ImprovementTrack };
  pendingKnightMove?: {
    playerId: PlayerId;
    sourceVertex: VertexId;
    // Carried for the displaced-knight-move sub-phase so the engine knows
    // what strength piece to drop back on the board after the owner picks
    // their destination. Optional — only set when the knight is currently
    // off-board (post-displacement).
    knightStrength?: KnightStrength;
    knightActive?: boolean;
    returnTo: GamePhase;
  };
  // Progress-card pick state (Espionage, Guild Dues).
  progressPickState?: {
    kind: 'espionage' | 'guildDues';
    picker: PlayerId;
    targetId: PlayerId;
    remaining: number;
  };
  pendingTreason?: {
    attackerId: PlayerId;
    targetId: PlayerId;
    removedStrength?: KnightStrength;
    // Status of the removed knight: the attacker's replacement takes it.
    removedActive?: boolean;
  };
  pendingWedding?: { collector: PlayerId; remaining: PlayerId[] };
  // One Commercial Harbor offer in flight: `targetId` must answer with one of
  // their commodities in exchange for `resource`.
  pendingCommercialHarbor?: {
    offererId: PlayerId;
    targetId: PlayerId;
    resource: Resource;
  };
  // Barbarians won: players (in turn order from the active player) who must
  // pick which of their cities is pillaged.
  pendingPillage?: PlayerId[];
  // Progress card discard required after a draw pushed someone over the
  // 4-card cap. Same shape as `discardState.required` but for progress
  // cards.
  progressCardDiscardRequired?: Record<PlayerId, number>;
  // Aqueduct (science L3) free-pick state: after a production that gave
  // the player nothing, they get one free resource.
  pendingAqueduct?: PlayerId[];
  // Defender-of-Catan tie: when a barbarian attack is won but the top
  // contribution is tied across multiple players, each tied player draws
  // a progress card of their choice. Queued here in turn order.
  pendingDefenderTieDraw?: PlayerId[];
  // Production dice total held back while a barbarian attack still needs
  // answers (tie draws, pillage choices): cities pillaged by the attack
  // produce as settlements on the same roll (p.6: the event die resolves
  // before production). Set and consumed by the C&K roll flow.
  pendingProduction?: number;
  // Outcome of the most recent barbarian attack, for the tracker and log.
  lastBarbarianAttack?: {
    barbarianStrength: number;
    defenderStrength: number;
    outcome: 'defended' | 'pillaged';
    // Defended: the unique top contributor (VP token), or the tied players
    // who each draw a progress card.
    defender?: PlayerId;
    tied?: PlayerId[];
    // Pillaged: players who lose a city (filled in as choices resolve).
    losers?: PlayerId[];
  };
  // ----- Traders & Barbarians extension -----
  // Edges flagged as "river edges" by the active T&B scenario. Roads are
  // forbidden on these edges; bridges are the only structure that can
  // occupy them. Empty / undefined when T&B is inactive.
  riverEdges?: EdgeId[];
  // Rivers of Catan: the two river tiles (hexes source → mouth). Every
  // corner / edge of these hexes pays gold on build; the renderer draws the
  // water along them.
  rivers?: RiverPath[];
  // Traders & Barbarians scenarios that use coins (Rivers of Catan,
  // Barbarian Attack, Traders & Barbarians): enables `spendGold` (2 gold → 1
  // resource of choice, at most twice per turn) and `buyGold` (resources →
  // 1 gold at your bank trade rate). Set by createGame from the scenario.
  coinsInPlay?: boolean;
  // How many times the acting player has spent gold this turn (the
  // 2-per-turn cap). Cleared when a new turn starts.
  goldSpendsThisTurn?: number;
  // Wealthiest / Poor Catanian bonus tiles. Recalculated after every gold
  // change. `wealthiest` = unique max-gold player (≥ 1 gold; ties leave it
  // null). `poor` = all players strictly below the min — i.e. everyone tied
  // at the lowest gold count (which can be everyone at 0). Each Poor entry
  // is worth -2 VP; Wealthiest is +1 VP.
  wealthTiles?: {
    wealthiest: PlayerId | null;
    poor: PlayerId[];
  };
  // Strongest Ports variant: holder of the 2 VP "Strongest Ports" tile.
  // Recalculated after every settlement/city build. Holder must have ≥ 3 VPs
  // worth of buildings on ports (1 per port settlement, 2 per port city) and
  // strictly more than every other player. Ties leave it null.
  strongestPorts?: {
    holder: PlayerId | null;
  };
  // Traders & Barbarians / Fishing on Catan: face-down draw pile of fish
  // tokens (the 30-token bag: 11/10/8 fish + 1 old boot). Drawn one at a
  // time when settlements/cities on fishing grounds or the lake produce.
  // When empty, `fishTokenDiscard` is shuffled in to make a new pool.
  fishTokenPool?: FishTokenType[];
  // Face-up pile of discarded fish tokens (spent on actions, or from the
  // 7-token discard-and-replace rule). The boot never lands here — once
  // drawn it stays on a player until passed or game-end.
  fishTokenDiscard?: FishTokenType[];
  // Fishing ground tiles (anchor vertex + number token). 6 in the 3-4p
  // scenario, placed at the rulebook's coastal "V" notches.
  fishingGrounds?: FishingGround[];
  // Hex id of the lake (a non-resource hex with a number that produces fish
  // on roll). Robber may sit on the lake to block its production.
  lakeHexId?: HexId;
  // 5-6 players: every lake (two; `lakeHexId` is the first). Absent with one
  // lake — read lakes through `lakeHexes(state)` (traders/fishing/lakes.ts).
  lakeHexIds?: HexId[];
  // Fishing on Catan: present iff phase is 'fishSwap'. Players (turn order)
  // whose draws were cut off by the 7-token cap and may still swap one token.
  // `returnTo` is the phase play resumes in afterwards.
  fishSwap?: { queue: PlayerId[]; returnTo: GamePhase };
  // Holder of the old boot (≥1 extra VP needed to win). Drawn from the fish
  // pool. Players may pass it during their turn to any player with ≥ their
  // VPs. null when in the supply.
  oldBootHolder?: PlayerId | null;
  // Merchant Trains: hex id of the watering hole (non-producing centre hex,
  // origin of every merchant train).
  wateringHoleHexId?: HexId;
  // 5-6 players: both watering holes (`wateringHoleHexId` is the first).
  // Absent with one — read them through `wateringHoles(state)` (trains.ts).
  wateringHoleHexIds?: HexId[];
  // All placed trade wagons in the scenario. Neutral pieces — they extend
  // the road network of whichever player owns a road on the same edge.
  wagons?: TradeWagon[];
  // Remaining trade wagons in the supply. Starts at 22 (rulebook); decrements
  // each placement. When 0, no more wagons can be placed (and the voting
  // phase still runs but resolves to a no-op).
  wagonSupply?: number;
  // Did the active player build a building (settlement or city) in their
  // Action phase this turn? Earns the turn's wagon, placed in the voting
  // round when the turn ends. Roads and bridges don't count. Cleared when
  // the turn ends.
  builtThisTurn?: boolean;
  // The watering hole's three train start points (NW, NE, S corners).
  wagonStarts?: WagonStartPoint[];
  // Every merchant train on the board, in the order they were started.
  merchantTrains?: MerchantTrain[];
  // Voting state — present iff phase is 'wagonVoting'.
  wagonVote?: WagonVoteState;
  // Pending placement — present iff phase is 'placeWagon'. Resolved by a
  // `placeWagon` action.
  pendingWagonPlacement?: PendingWagonPlacement;
  // Traders & Barbarians / Barbarian Attack: barbarians on the coast, knights
  // on edges, prisoners and the scenario's development deck. Undefined in
  // every other game.
  barbarianAttack?: BarbarianAttackState;
  // Traders & Barbarians scenario: commodity locations, barbarians on edges,
  // wagons, the scenario deck. Undefined in every other game.
  tradersBarbarians?: TradersBarbariansState;
  // Edges where no road may be built (T&B scenario "X" markers).
  roadBlockedEdges?: EdgeId[];
  // The latest voting round's outcome (Scenario panel / log).
  lastWagonVote?: WagonVoteResult;
  // ----- Traders & Barbarians variant: Catan Event Cards -----
  // The event deck that replaces the dice (`tradersVariants.eventCards`).
  eventCards?: EventCardsState;
  // Earthquake: roads turned sideways. Their owners can't build roads until
  // they repair them all, and nobody may build a settlement at either end.
  // They still count for the Longest Route.
  damagedRoads?: EdgeId[];
  // ----- Explorers & Pirates -----
  explorersPirates?: ExplorersPiratesState;
  // Rate for trades with the supply when the player has no harbor
  // (undefined = 4). Explorers & Pirates trades 3:1.
  supplyTradeRate?: number;
  // ----- The Rivals for Catan (2-player card game) -----
  rivals?: RivalsState;
  // ----- Catan: Starfarers (3-6p + New Encounters) & Starfarers Duel (2p) -----
  starfarers?: StarfarersState;
  starfarersDuel?: StarfarersDuelState;
}

// Seafarers island bonus. Every player earns an island's bonus once, on
// their first settlement there — it does not matter whether other players
// settled it first (rulebook). Islands a player started on are that
// player's home islands and never pay them a bonus.
export interface IslandChip {
  islandId: string;
  vp: number;
  // Players who have earned this island's bonus.
  claimedBy: PlayerId[];
  // Players for whom this is a home island (a starting settlement is here).
  homeOf: PlayerId[];
}

export type TribeTokenType = 'victoryPoint' | 'devCard' | 'port';

export interface TribeToken {
  edge: EdgeId;
  type: TribeTokenType;
  // type 'port': which port the tribe hands over.
  portType?: PortType;
  // type 'devCard': the face-down card (drawn from the deck at setup).
  devCard?: DevCardType;
  claimedBy: PlayerId | null;
}

export type WonderId =
  | 'grandCastle'
  | 'grandMonument'
  | 'greatBridge'
  | 'grandTheater'
  | 'greatWall'
  // Seafarers 5-6 player extension.
  | 'lighthouse'
  | 'greatLibrary';

export interface WonderState {
  id: WonderId;
  // The player who claimed this wonder (each player may claim one). Locked
  // for the rest of the game.
  claimedBy: PlayerId | null;
  // Levels built, 0..4. Level 4 = complete.
  level: number;
}

// Cloth for Catan village: a number disc on a small-island intersection.
export interface ClothVillage {
  vertex: VertexId;
  number: number;
  // Cloth tokens left next to this village. 0 = exhausted (no production).
  supply: number;
  // Players who established trade relations (a route from one of their
  // buildings to this village).
  partners: PlayerId[];
}

// Pirate Islands fortress: a pirate-held settlement in one player's color.
export interface PirateFortress {
  playerId: PlayerId;
  vertex: VertexId;
  // The player's beachhead marker: their western line of ships must pass
  // here, and they may build a settlement here once it arrives.
  beachhead: VertexId;
  // Pirate lair tokens left (3 → 0). 0 = recaptured (becomes a settlement).
  lairs: number;
}

export interface PirateIslandsState {
  // Island id (board.islandOfHex) of the eastern main island. Everything
  // else is a pirate island.
  mainIsland: string;
  // The pirate fleet's loop of sea hexes, in travel order.
  path: HexId[];
  // Seafarers 5-6: the fleet doesn't attack from this hex.
  noAttackHex?: HexId;
  // Index into `path` of the fleet's hex. -1 once every fortress is
  // recaptured and the pirate ship is removed.
  fleetIndex: number;
  fortresses: PirateFortress[];
  // Most recent fleet attack, for the log / UI.
  lastFleetAttack?: {
    hex: HexId;
    strength: number;
    results: Array<{
      playerId: PlayerId;
      warships: number;
      outcome: 'lost' | 'won' | 'tied';
      discarded: number;
    }>;
  };
  // Most recent fortress attack, for the log / UI.
  lastFortressAttack?: {
    playerId: PlayerId;
    die: number;
    warships: number;
    outcome: 'won' | 'lost' | 'tied';
    shipsLost: number;
    captured: boolean;
  };
}

// ============================================================================
// Actions (discriminated union)
// ============================================================================

interface ActionBase {
  type: string;
  playerId: PlayerId;
}

export interface PlaceInitialSettlementAction extends ActionBase {
  type: 'placeInitialSettlement';
  vertex: VertexId;
}

export interface PlaceInitialRoadAction extends ActionBase {
  type: 'placeInitialRoad';
  edge: EdgeId;
}

export interface RollDiceAction extends ActionBase {
  type: 'rollDice';
  // [red, yellow]. In the base game both dice are interchangeable and only
  // the sum matters. Under Cities & Knights they're distinct: the RED die
  // alone determines whether a progress card draws this turn (it must be
  // <= your level on the matching city-improvement track), while the sum
  // still drives normal production. Roll order is therefore semantic, not
  // just visual: keep dice[0] = red, dice[1] = yellow everywhere.
  dice: [number, number];
}


export interface DiscardAction extends ActionBase {
  type: 'discard';
  resources: Partial<ResourceBank>;
}

export interface MoveRobberAction extends ActionBase {
  type: 'moveRobber';
  hex: HexId;
  stealFrom: PlayerId | null;
}

export interface BuildSettlementAction extends ActionBase {
  type: 'buildSettlement';
  vertex: VertexId;
}

export interface BuildCityAction extends ActionBase {
  type: 'buildCity';
  vertex: VertexId;
}

export interface BuildRoadAction extends ActionBase {
  type: 'buildRoad';
  edge: EdgeId;
}

export interface BuyDevCardAction extends ActionBase {
  type: 'buyDevCard';
}

export interface PlayKnightAction extends ActionBase {
  type: 'playKnight';
}

export interface PlayRoadBuildingAction extends ActionBase {
  type: 'playRoadBuilding';
  // Free roads, placed in order.
  edges: EdgeId[];
  // Seafarers: free ships, placed after the roads. Roads + ships <= 2.
  ships?: EdgeId[];
}

export interface PlayYearOfPlentyAction extends ActionBase {
  type: 'playYearOfPlenty';
  resources: [Resource, Resource];
}

export interface PlayMonopolyAction extends ActionBase {
  type: 'playMonopoly';
  resource: Resource;
}

export interface BankTradeAction extends ActionBase {
  type: 'bankTrade';
  give: Resource;
  receive: Resource;
  // How many `receive` cards to trade for. Player gives `rate * count` of
  // `give`. Defaults to 1 when omitted (back-compat with single-trade flow).
  count?: number;
}

export interface ProposeTradeAction extends ActionBase {
  type: 'proposeTrade';
  give: Partial<ResourceBank>;
  receive: Partial<ResourceBank>;
  // T&B coins: gold offered / asked (see PendingTrade).
  giveGold?: number;
  receiveGold?: number;
  // Cities & Knights: commodities in the offer.
  giveCommodities?: Partial<CommodityBank>;
  receiveCommodities?: Partial<CommodityBank>;
}

export interface AcceptTradeAction extends ActionBase {
  type: 'acceptTrade';
}

/** The proposer completes their pending offer with one of the players who accepted it. */
export interface ConfirmTradeAction extends ActionBase {
  type: 'confirmTrade';
  with: PlayerId;
  /** Take `with`'s counter-offer (its terms) instead of the offer they said yes to. */
  counter?: boolean;
}

export interface CancelTradeAction extends ActionBase {
  type: 'cancelTrade';
}

export interface RejectTradeAction extends ActionBase {
  type: 'rejectTrade';
}

export interface CounterTradeAction extends ActionBase {
  type: 'counterTrade';
  give: Partial<ResourceBank>;
  receive: Partial<ResourceBank>;
  // T&B coins: gold offered / asked (see PendingTrade).
  giveGold?: number;
  receiveGold?: number;
  // Cities & Knights: commodities in the counter-offer.
  giveCommodities?: Partial<CommodityBank>;
  receiveCommodities?: Partial<CommodityBank>;
}

export interface EndTurnAction extends ActionBase {
  type: 'endTurn';
}

// ----------------------------------------------------------------------------
// Seafarers expansion actions
// ----------------------------------------------------------------------------

export interface BuildShipAction extends ActionBase {
  type: 'buildShip';
  edge: EdgeId;
}

export interface MoveShipAction extends ActionBase {
  type: 'moveShip';
  from: EdgeId;
  to: EdgeId;
}

export interface ChooseRobberAction extends ActionBase {
  type: 'chooseRobber';
}

export interface ChoosePirateAction extends ActionBase {
  type: 'choosePirate';
}

export interface MovePirateAction extends ActionBase {
  type: 'movePirate';
  hex: HexId;
  stealFrom: PlayerId | null;
  // Cloth for Catan: steal a cloth token instead of a resource card.
  stealCloth?: boolean;
}

export interface ChooseGoldResourceAction extends ActionBase {
  type: 'chooseGoldResource';
  resources: Resource[];
}

// Wonders of Catan: claim a wonder tile (requirements must be met).
export interface ClaimWonderAction extends ActionBase {
  type: 'claimWonder';
  wonderId: WonderId;
}

// Wonders of Catan: build the next level of the player's claimed wonder.
export interface BuildWonderAction extends ActionBase {
  type: 'buildWonder';
  wonderId: WonderId;
}

// Seafarers setup: a coastal starting settlement may take a ship instead
// of a road.
export interface PlaceInitialShipAction extends ActionBase {
  type: 'placeInitialShip';
  edge: EdgeId;
}

// Forgotten Tribe: place a port picked up from the tribe.
export interface PlaceTribePortAction extends ActionBase {
  type: 'placeTribePort';
  edge: EdgeId;
}

// Pirate Islands: steal one random resource card from any player on a 7.
export interface StealResourceAction extends ActionBase {
  type: 'stealResource';
  stealFrom: PlayerId | null;
}

// ----------------------------------------------------------------------------
// Traders & Barbarians expansion actions
// ----------------------------------------------------------------------------

export interface BuildBridgeAction extends ActionBase {
  type: 'buildBridge';
  edge: EdgeId;
}

// Spend fish tokens for one of five effects. `tokens` lists which fish
// tokens are discarded — their summed face value must be ≥ the effect's
// cost (2/3/4/5/7). Excess fish is lost to the discard pile (rulebook:
// "you lose the excess fish"). `effect.kind` discriminates the action.
export type FishSpendEffect =
  | { kind: 'removeRobber' }
  // The stolen card is picked from the victim's hand with the seeded RNG
  // (same as a robber steal) so every peer reduces the same card.
  | { kind: 'steal'; target: PlayerId }
  | { kind: 'takeFromBank'; resource: Resource }
  | { kind: 'buildRoad'; edge: EdgeId }
  // Takes the top card of the development deck, free.
  | { kind: 'buyDevCard' };

export interface SpendFishAction extends ActionBase {
  type: 'spendFish';
  // Subset of fish-token TYPES (not full hand) being discarded. The values
  // must sum to ≥ the effect's cost; excess is forfeit. Only 'one' / 'two'
  // / 'three' tokens may be spent — the old boot is never spent.
  tokens: Array<'one' | 'two' | 'three'>;
  effect: FishSpendEffect;
}

// Fishing on Catan, 'fishSwap' phase: the player at the head of the queue
// discards one fish token and draws a replacement (`token`), or declines
// (`token: null`).
export interface SwapFishAction extends ActionBase {
  type: 'swapFish';
  token: 'one' | 'two' | 'three' | null;
}

// Coins (Rivers of Catan / Barbarian Attack): pay 2 gold for 1 resource
// card of your choice from the supply. At most twice per turn.
export interface SpendGoldAction extends ActionBase {
  type: 'spendGold';
  resource: Resource;
}

// Coins: trade resource cards to the supply for 1 gold, at your bank rate
// for that resource (4:1, 3:1 with a generic port, 2:1 with its port).
export interface BuyGoldAction extends ActionBase {
  type: 'buyGold';
  give: Resource;
}

// Hand the old boot to another player. Legal target: any other player whose
// total VP ≥ yours. The recipient now needs +1 VP to win.
export interface PassOldBootAction extends ActionBase {
  type: 'passOldBoot';
  to: PlayerId;
}

// Merchant Trains voting round, bid stage: the player whose turn it is lays
// any number of wool / wheat cards face up (none = pass). Only `sheep` and
// `wheat` may be set.
export interface SubmitWagonVoteAction extends ActionBase {
  type: 'submitWagonVote';
  cards: Partial<ResourceBank>;
}

// Merchant Trains voting round, assign stage (no absolute majority): a
// bidder gives all of their votes to one wagon location.
export interface AssignWagonVotesAction extends ActionBase {
  type: 'assignWagonVotes';
  location: WagonPlacement;
}

// Merchant Trains: the chosen player places the wagon. `train` names the
// train extended (null = start a new train); omitted, the engine picks the
// only placement on `edge` (the first, if two trains' fronts share it).
export interface PlaceWagonAction extends ActionBase {
  type: 'placeWagon';
  edge: EdgeId;
  train?: number | null;
}

// Catan Event Cards: answer the oldest open choice of this player in the
// current event. `resource` for take / give; `target` for give (Helpful
// Neighbor) and steal (null = don't steal); `edge` for Earthquake.
export interface ResolveEventAction extends ActionBase {
  type: 'resolveEvent';
  resource?: Resource | null;
  target?: PlayerId | null;
  edge?: EdgeId | null;
}

// Catan Event Cards / Earthquake: repair one of your damaged roads.
export interface RepairRoadAction extends ActionBase {
  type: 'repairRoad';
  edge: EdgeId;
}

// Barbarian Attack: the choice for the development card just bought
// (phase 'barbarianCard'). Capture names a coastal hex with a barbarian;
// Knighthood a free castle edge; Swift Knight any edge without a knight;
// Treason the two barbarian moves.
export interface ResolveBarbarianCardAction extends ActionBase {
  type: 'resolveBarbarianCard';
  hex?: HexId;
  edge?: EdgeId;
  moves?: BarbarianTreasonMove[];
}

// Barbarian Attack, end of turn (phase 'barbarianKnightMoves'): move one of
// your knights up to 3 edges, or up to 5 when `boost` pays 1 wheat. Each
// knight moves at most once a turn. `endTurn` finishes the step and expels
// the barbarians.
export interface MoveBarbarianKnightAction extends ActionBase {
  type: 'moveBarbarianKnight';
  from: EdgeId;
  to: EdgeId;
  boost?: boolean;
}

// Traders & Barbarians scenario.
// Move a barbarian (phase 'moveBarbarian'): `barbarian` indexes
// `tradersBarbarians.barbarians`; `edge` must hold no barbarian.
export interface MoveTbBarbarianAction extends ActionBase {
  type: 'moveTbBarbarian';
  barbarian: number;
  edge: EdgeId;
}

// One step of the wagon along an edge (phase 'wagonMoves').
export interface MoveWagonAction extends ActionBase {
  type: 'moveWagon';
  to: VertexId;
}

// Spend 1 wheat for +2 MP (once per move action).
export interface BoostWagonAction extends ActionBase {
  type: 'boostWagon';
}

// Try to drive off a barbarian whose edge touches the wagon's intersection.
export interface DriveOffBarbarianAction extends ActionBase {
  type: 'driveOffBarbarian';
  barbarian: number;
}

// Move the wagon-board cube one column right (Action phase).
export interface UpgradeWagonAction extends ActionBase {
  type: 'upgradeWagon';
}

// Swift Journey: a second "Move your wagon" action this turn.
export interface PlaySwiftJourneyAction extends ActionBase {
  type: 'playSwiftJourney';
}

// ----------------------------------------------------------------------------
// Cities & Knights expansion actions
// ----------------------------------------------------------------------------

export interface BuildCityWallAction extends ActionBase {
  type: 'buildCityWall';
  vertex: VertexId;
}

// Discard action that may include both resources and commodities.
// Note: the existing `DiscardAction` only handles resources; Cities & Knights
// discards are routed through the C&K discard handler which accepts this
// extended payload. We don't merge them onto the same action shape because
// the base discard validation logic is simpler when it only sees resources.
export interface DiscardCKAction extends ActionBase {
  type: 'discardCK';
  resources: Partial<ResourceBank>;
  commodities: Partial<CommodityBank>;
}

// ----- Knights -----

export interface RecruitKnightAction extends ActionBase {
  type: 'recruitKnight';
  vertex: VertexId;
}

export interface ActivateKnightAction extends ActionBase {
  type: 'activateKnight';
  vertex: VertexId;
}

export interface PromoteKnightAction extends ActionBase {
  type: 'promoteKnight';
  vertex: VertexId;
}

export interface MoveKnightAction extends ActionBase {
  type: 'moveKnight';
  from: VertexId;
  to: VertexId;
}

export interface DisplaceKnightAction extends ActionBase {
  type: 'displaceKnight';
  from: VertexId;
  to: VertexId;
}

// Forced follow-up move dispatched by the displaced knight's owner.
export interface DisplacedKnightMoveAction extends ActionBase {
  type: 'displacedKnightMove';
  to: VertexId;
}

// "Chase the Robber" — own active knight adjacent to the robber initiates
// a robber move (followed by a standard moveRobber action).
export interface ChaseRobberAction extends ActionBase {
  type: 'chaseRobber';
  vertex: VertexId;
}

// ----- Improvements + metropolis -----

export interface BuildCityImprovementAction extends ActionBase {
  type: 'buildCityImprovement';
  track: ImprovementTrack;
}

export interface PlaceMetropolisAction extends ActionBase {
  type: 'placeMetropolis';
  track: ImprovementTrack;
  vertex: VertexId;
}

// Aqueduct (Science L3) free-resource pick — same shape as the Seafarers
// gold-resource pick.
export interface AqueductPickAction extends ActionBase {
  type: 'aqueductPick';
  resource: Resource;
}

// ----- Progress cards -----

export interface PlayProgressCardAction extends ActionBase {
  type: 'playProgressCard';
  card: ProgressCardKind;
  // Per-card payload — flat to keep the union simple. Handlers read only
  // the fields they care about.
  dice?: [number, number]; // alchemy
  fromHex?: HexId; // invention
  toHex?: HexId; // invention
  vertex?: VertexId; // medicine / engineering target, intrigue victim
  toVertex?: VertexId; // intrigue dest
  edges?: EdgeId[]; // progressRoadBuilding (0-2 roads)
  resource?: Resource; // resourceMonopoly, merchantFleet (if resource), guildDues target
  commodity?: Commodity; // tradeMonopoly, merchantFleet (if commodity)
  targetId?: PlayerId; // espionage, guildDues, treason, intrigue, taxation
  knightVertices?: VertexId[]; // smithing — which knights to promote
}

// Generic "pick a card from this hand" follow-up used by Espionage + Guild Dues.
// Espionage: omit `card` to take nothing ("you MAY choose to take 1 card").
export interface ChooseProgressCardPickAction extends ActionBase {
  type: 'chooseProgressCardPick';
  // For Espionage: which deck the picked card came from.
  deck?: ImprovementTrack;
  // The actual card kind taken (Espionage) or a resource/commodity (Guild Dues).
  card?: ProgressCardKind;
  resources?: Partial<ResourceBank>;
  commodities?: Partial<CommodityBank>;
}

// Open-road removal (Diplomacy).
export interface RemoveRoadAction extends ActionBase {
  type: 'removeRoad';
  edge: EdgeId;
}

// 4-card-limit follow-up: discard a progress card.
export interface DiscardProgressCardAction extends ActionBase {
  type: 'discardProgressCard';
  card: ProgressCardKind;
  deck: ImprovementTrack;
}

// Place the merchant on a land hex (Merchant progress card).
export interface PlaceMerchantAction extends ActionBase {
  type: 'placeMerchant';
  hex: HexId;
}

// Treason multi-step.
export interface TreasonRemoveKnightAction extends ActionBase {
  type: 'treasonRemoveKnight';
  vertex: VertexId;
}

// Omit vertex + strength to decline the placement ("you MAY then place").
export interface TreasonPlaceKnightAction extends ActionBase {
  type: 'treasonPlaceKnight';
  vertex?: VertexId;
  strength?: KnightStrength;
}

// Commercial Harbor (C&K card): the active player offers one opponent one
// of their resources (once per opponent per card).
export interface CommercialHarborProposeAction extends ActionBase {
  type: 'commercialHarborPropose';
  targetId: PlayerId;
  resource: Resource;
}

// Commercial Harbor reply: the offered player hands over a commodity of
// their choice and takes the resource. `null` is only accepted when they
// hold no commodity at all (the resource then goes back).
export interface CommercialHarborOfferAction extends ActionBase {
  type: 'commercialHarborOffer';
  commodity: Commodity | null;
}

// Cities & Knights bank trade with a commodity on either side (p.7):
// 4:1, 3:1 at a generic harbor, 2:1 with the Merchant Guild (trade level 3)
// or a Merchant Fleet naming the given good; resource 2:1 harbors only
// apply to their resource. Resource-for-resource trades stay `bankTrade`.
export interface BankTradeCKAction extends ActionBase {
  type: 'bankTradeCK';
  give: TradeGood;
  receive: TradeGood;
  count?: number;
}

// Barbarians won: pick which of your (non-metropolis) cities is pillaged.
export interface ChoosePillagedCityAction extends ActionBase {
  type: 'choosePillagedCity';
  vertex: VertexId;
}

// Wedding opponent give-back.
export interface WeddingGiveAction extends ActionBase {
  type: 'weddingGive';
  resources: Partial<ResourceBank>;
  commodities: Partial<CommodityBank>;
}

// Defender-of-Catan tie draw: pick which deck to take a card from.
export interface DefenderTieDrawAction extends ActionBase {
  type: 'defenderTieDraw';
  deck: ImprovementTrack;
}

// ----------------------------------------------------------------------------
// Explorers & Pirates actions
// ----------------------------------------------------------------------------

// Action phase: replace one of your coastal settlements with a harbor
// settlement (2 wheat + 2 ore, 2 VP).
export interface EpBuildHarborAction extends ActionBase {
  type: 'epBuildHarbor';
  vertex: VertexId;
}

// Action phase: a ship on an empty sea edge next to your harbor settlement.
// With all 3 ships on the board, `recycle` names the one (and its cargo)
// returned to your supply first.
export interface EpBuildShipAction extends ActionBase {
  type: 'epBuildShip';
  edge: EdgeId;
  recycle?: string;
}

// Action phase: a settler / crew onto a harbor settlement or a ship next to
// one. `evict` returns a piece from that spot to the supply to make room.
export interface EpBuildSettlerAction extends ActionBase {
  type: 'epBuildSettler';
  at: EpLocation;
  evict?: EpCargo[];
}

export interface EpBuildCrewAction extends ActionBase {
  type: 'epBuildCrew';
  at: EpLocation;
  evict?: EpCargo[];
}

// Fast Gold spice farm: trade 1 resource card for 1 gold (Action phase).
export interface EpFastGoldAction extends ActionBase {
  type: 'epFastGold';
  give: Resource;
}

// Movement phase: move a ship one edge.
export interface EpMoveShipAction extends ActionBase {
  type: 'epMoveShip';
  ship: string;
  to: EdgeId;
}

// Movement phase: pay 1 wool for +2 MP on one ship (once per ship a turn).
export interface EpBoostShipAction extends ActionBase {
  type: 'epBoostShip';
  ship: string;
}

// Movement phase: move pieces between a ship and an adjacent harbor
// settlement (`load` harbor → ship, `unload` ship → harbor, at once).
export interface EpTransferAction extends ActionBase {
  type: 'epTransfer';
  ship: string;
  harbor: VertexId;
  load: EpCargo[];
  unload: EpCargo[];
}

// Movement phase: a ship with a settler builds a settlement at one of its
// ends (ship and settler return to the supply).
export interface EpFoundSettlementAction extends ActionBase {
  type: 'epFoundSettlement';
  ship: string;
  vertex: VertexId;
}

// Movement phase: unload a crew onto a pirate lair (gold field).
export interface EpCrewToLairAction extends ActionBase {
  type: 'epCrewToLair';
  ship: string;
  hex: HexId;
}

// Movement phase: load one of your crews left on a captured gold field.
export interface EpCrewFromLairAction extends ActionBase {
  type: 'epCrewFromLair';
  ship: string;
  hex: HexId;
}

// Movement phase: unload a crew onto a spice farm (stays for the game).
export interface EpCrewToFarmAction extends ActionBase {
  type: 'epCrewToFarm';
  ship: string;
  hex: HexId;
}

// Movement phase: load your spice sack from a farm with your crew on it.
export interface EpLoadSpiceAction extends ActionBase {
  type: 'epLoadSpice';
  ship: string;
  hex: HexId;
}

// Movement phase: load the fish haul from a shoal next to the ship.
export interface EpLoadFishAction extends ActionBase {
  type: 'epLoadFish';
  ship: string;
  hex: HexId;
}

// Movement phase: unload fish hauls and spice sacks at the Council of Catan.
export interface EpDeliverAction extends ActionBase {
  type: 'epDeliver';
  ship: string;
}

// Movement phase: a battle-ready ship tries to chase away the pirate ship.
export interface EpChasePirateAction extends ActionBase {
  type: 'epChasePirate';
  ship: string;
}

// Movement phase: the once-per-turn fish roll.
export interface EpFishRollAction extends ActionBase {
  type: 'epFishRoll';
}

// Place your pirate ship (after a 7 or a chase) and rob a ship owner there.
export interface EpPlacePirateAction extends ActionBase {
  type: 'epPlacePirate';
  hex: HexId;
  stealFrom: PlayerId | null;
}

export type Action =
  | PlaceInitialSettlementAction
  | PlaceInitialRoadAction
  | RollDiceAction
  | DiscardAction
  | MoveRobberAction
  | BuildSettlementAction
  | BuildCityAction
  | BuildRoadAction
  | BuyDevCardAction
  | PlayKnightAction
  | PlayRoadBuildingAction
  | PlayYearOfPlentyAction
  | PlayMonopolyAction
  | BankTradeAction
  | ProposeTradeAction
  | AcceptTradeAction
  | ConfirmTradeAction
  | CancelTradeAction
  | RejectTradeAction
  | CounterTradeAction
  | EndTurnAction
  | BuildShipAction
  | MoveShipAction
  | ChooseRobberAction
  | ChoosePirateAction
  | MovePirateAction
  | ChooseGoldResourceAction
  | BuildWonderAction
  | ClaimWonderAction
  | PlaceInitialShipAction
  | PlaceTribePortAction
  | StealResourceAction
  | BuildBridgeAction
  | SpendFishAction
  | PassOldBootAction
  | SwapFishAction
  | SpendGoldAction
  | BuyGoldAction
  | SubmitWagonVoteAction
  | AssignWagonVotesAction
  | PlaceWagonAction
  | ResolveBarbarianCardAction
  | MoveBarbarianKnightAction
  | MoveTbBarbarianAction
  | MoveWagonAction
  | BoostWagonAction
  | DriveOffBarbarianAction
  | UpgradeWagonAction
  | PlaySwiftJourneyAction
  | ResolveEventAction
  | RepairRoadAction
  | BuildCityWallAction
  | DiscardCKAction
  | RecruitKnightAction
  | ActivateKnightAction
  | PromoteKnightAction
  | MoveKnightAction
  | DisplaceKnightAction
  | DisplacedKnightMoveAction
  | ChaseRobberAction
  | BuildCityImprovementAction
  | PlaceMetropolisAction
  | AqueductPickAction
  | PlayProgressCardAction
  | ChooseProgressCardPickAction
  | RemoveRoadAction
  | DiscardProgressCardAction
  | PlaceMerchantAction
  | TreasonRemoveKnightAction
  | TreasonPlaceKnightAction
  | CommercialHarborProposeAction
  | CommercialHarborOfferAction
  | BankTradeCKAction
  | ChoosePillagedCityAction
  | WeddingGiveAction
  | DefenderTieDrawAction
  | EpBuildHarborAction
  | EpBuildShipAction
  | EpBuildSettlerAction
  | EpBuildCrewAction
  | EpFastGoldAction
  | EpMoveShipAction
  | EpBoostShipAction
  | EpTransferAction
  | EpFoundSettlementAction
  | EpCrewToLairAction
  | EpCrewFromLairAction
  | EpCrewToFarmAction
  | EpLoadSpiceAction
  | EpLoadFishAction
  | EpDeliverAction
  | EpChasePirateAction
  | EpFishRollAction
  | EpPlacePirateAction
  | RivalsBuildCenterAction
  | RivalsPlayCardAction
  | RivalsRemoveCardAction
  | RivalsTradeAction
  | RivalsReplenishAction
  | RivalsExchangeAction
  | RivalsChooseAction
  | RivalsMoveMarkerAction
  | RivalsUseCardAction
  | RivalsSetAction
  | SfBuildAction
  | SfMoveShipAction
  | SfResolveEncounterAction
  | SfMissionAction
  | SfEstablishAction
  | SfDecideAction
  | SfSetupAction
  | SfTravelersAction
  | SfdFlightAction
  | SfdPirateAction
  | SfdChooseAction
  | SfdBuildAction
  | SfdTradeAction
  | SfdModuleTradeAction;

// ============================================================================
// The Rivals for Catan (2-player card game)
// ============================================================================

export type RivalsResource = Resource | 'gold';
export const RIVALS_RESOURCES: readonly RivalsResource[] = ['wood', 'brick', 'sheep', 'wheat', 'ore', 'gold'];

export type RivalsScenarioId =
  | 'introductory'
  | 'eraOfGold'
  | 'eraOfTurmoil'
  | 'eraOfProgress'
  // Age of Darkness / Age of Enlightenment Theme Games (scenario id = set id).
  | 'eraOfIntrigue'
  | 'eraOfMerchantPrinces'
  | 'eraOfBarbarians'
  | 'eraOfExplorers'
  | 'eraOfSages'
  | 'eraOfProsperity'
  | 'duelOfThePrinces';

// The Basic Set and the Theme Sets (the registry: modules/rivals/sets/registry.ts).
export type RivalsThemeSet =
  | 'basic'
  | 'eraOfGold'
  | 'eraOfTurmoil'
  | 'eraOfProgress'
  | 'eraOfIntrigue'
  | 'eraOfMerchantPrinces'
  | 'eraOfBarbarians'
  | 'eraOfExplorers'
  | 'eraOfSages'
  | 'eraOfProsperity';

export type RivalsEventDieFace =
  | 'brigand'
  | 'trade'
  | 'celebration'
  | 'plentifulHarvest'
  | 'eventCard';

export type RivalsSlotId = 'above' | 'below' | 'above2' | 'below2';

export interface RivalsRegion {
  id: string;
  resource: RivalsResource;
  die: number;
  // 0..3 resources stored on this region card (its rotation).
  stored: number;
  // The region expansion above (top row) / below (bottom row) this region —
  // at most 1 per region (e.g. the Gold Cache, its gold in `stored`). It
  // moves with the region on Relocation.
  expansion?: RivalsPlacedCard;
}

// A card together with the back it was drawn with: a card put under a draw
// stack must go under a stack with the same back (Rulebook p. 16), and
// several cards exist in more than one set (e.g. the Era of Gold's Goldsmith).
export interface RivalsCardRef {
  cardId: string;
  set: RivalsThemeSet;
  // Drawn or exchanged at the end of your turn: not usable until your next
  // turn begins (only matters for Sebastian, played on the opponent's turn).
  fresh?: boolean;
}

export interface RivalsPlacedCard {
  // Catalogue id (e.g. 'abbey', 'marketplace', 'candamir', …).
  cardId: string;
  // Theme set back, so removed cards return to a matching draw stack.
  set: RivalsThemeSet;
  // Built from the face-up expansion stack: goes back there when removed.
  fromFaceUp?: boolean;
  // A card placed on top of another (Town Hall on a Parish Hall; the card's
  // `onCard`) keeps that card underneath; `underneathSet` is its back
  // (unset = the Basic Set).
  underneath?: string;
  underneathSet?: RivalsThemeSet;
  // Rotation level of a card with levels (Residences, Triumph Card, …).
  level?: number;
  // Resources (or owls, stars…) stored on the card (Gold Cache: its gold).
  stored?: number;
  // Foreign card: the player who built it into this principality (its owner).
  owner?: PlayerId;
  // Anything else a Theme Set keeps on one card (JSON values only).
  data?: Record<string, number | string | boolean>;
}

export interface RivalsSettlementNode {
  id: string;
  isCity: boolean;
  slots: Partial<Record<RivalsSlotId, RivalsPlacedCard>>;
  // A metropolis on this city (a center card: never removed or attacked;
  // the city underneath keeps its sites and still counts as a city).
  metropolis?: RivalsPlacedCard;
}

// A marker card (abstract, beside a region; never blocks a region
// expansion; immune to every effect but its own). `row` / `index` = the
// region it lies beside, or none (beside the principality).
export interface RivalsMarker {
  card: RivalsPlacedCard;
  row?: 'top' | 'bottom';
  index?: number;
}

export interface RivalsPrincipality {
  // Length N (starts at 2). Settlements/cities in left-to-right order.
  settlements: RivalsSettlementNode[];
  // Length N + 1 (starts at 3): region i sits above the road position left
  // of settlement i, so settlement i borders top/bottom regions i and i + 1.
  topRegions: RivalsRegion[];
  bottomRegions: RivalsRegion[];
  // Open road built to the left of settlements[0] or right of settlements[N-1].
  roadLeft: boolean;
  roadRight: boolean;
  hand: RivalsCardRef[];
  // Road complements by road position (0 = the left end, i = between
  // settlements i - 1 and i, N = the right end; a road position touches
  // top / bottom region i).
  roadCards?: Record<number, RivalsPlacedCard>;
  // Marker cards (Triumph Card, Public Feeling, …).
  markers?: RivalsMarker[];
  // A Theme Set's own per-player state (sea area, owls, stars…), keyed by set.
  ext?: Partial<Record<RivalsThemeSet, unknown>>;
}

export interface RivalsDrawStack {
  id: string;
  // Every card in the stack has this back.
  set: RivalsThemeSet;
  // Top of the stack first.
  cards: string[];
}

export interface RivalsSiteRef {
  settlementIndex: number;
  slot: RivalsSlotId;
  // The principality it is in, when not the one the context implies
  // (a foreign card).
  in?: PlayerId;
}

// Where a card lies ("second tab" placement): a building site of a
// settlement / city (a `RivalsSiteRef`, no `at`), a region expansion beside
// region `index` of a row, a road complement on road position `index`, a
// metropolis on settlement `settlementIndex`, or marker card `index`.
export type RivalsLocation =
  | RivalsSiteRef
  | { at: 'region'; row: 'top' | 'bottom'; index: number; in?: PlayerId }
  | { at: 'road'; index: number; in?: PlayerId }
  | { at: 'metropolis'; settlementIndex: number; in?: PlayerId }
  | { at: 'marker'; index: number; in?: PlayerId };

export interface RivalsLogEvent {
  kind:
    | 'roll'
    | 'buildCenter'
    | 'playCard'
    | 'removeCard'
    | 'trade'
    | 'replenish'
    | 'exchange'
    | 'eventCard'
    | 'choice';
  playerId: PlayerId;
  text: string;
}

// Why a player is choosing resources (labels the prompt and the log line).
export type RivalsResourceReason =
  | 'trade' // Trade event: 1 of your choice from your opponent
  | 'moneylender' // Trade event with a Moneylender: up to 2 from your opponent
  | 'celebration'
  | 'reiner' // Reiner the Herald's extra Celebration resource
  | 'plentifulHarvest'
  | 'tradeShipsRace'
  | 'invention'
  | 'travelingMerchant' // up to 2, paying 1 gold each
  | 'pharmacy'
  | 'irmgard'
  | 'marketplace' // one of the resources the opponent's matching regions produce
  | 'card'; // a Theme Set card / event says so: `cardId` names it

// One decision a player owes before play goes on (Rivals `pending` queue).
// The head of the queue is asked; `playerId` answers with `rivalsChoose`.
export type RivalsPending =
  // Pick resources: `resources` in the answer (length min..count). From the
  // supply, or from `fromPlayer`'s stock; `allowed` limits the types;
  // `goldEach` = pay 1 gold per resource taken.
  | {
      kind: 'resources';
      playerId: PlayerId;
      reason: RivalsResourceReason;
      count: number;
      min: number;
      allowed?: RivalsResource[];
      fromPlayer?: PlayerId;
      goldEach?: boolean;
      // reason 'card': the card or event card behind the choice.
      cardId?: string;
    }
  // Give up one of your cards: `site` in the answer (one of `options`). With
  // `payGold` (Riots) the answer may be `payGold: true` instead. The card
  // goes under a matching draw stack, or to the discard pile (`toDiscard`).
  | {
      kind: 'loseCard';
      playerId: PlayerId;
      reason: 'archer' | 'pirateShip' | 'feud' | 'riots' | 'card';
      // Building sites, or (with the expansions' card types) any location.
      options: RivalsLocation[];
      payGold?: number;
      toDiscard?: boolean;
      cardId?: string;
    }
  // Feud: the Strength Advantage holder names up to 3 of `victimId`'s
  // buildings (`sites` in the answer); the victim then picks one to lose.
  | { kind: 'feudSelect'; playerId: PlayerId; victimId: PlayerId }
  // Look at `victimId`'s hand. Traitor: take 0 or 1 card (`handIndices`).
  // Fraternal Feuds: put 2 of them under draw stacks with matching backs
  // (`handIndices` + `stackIds`).
  | { kind: 'handPick'; playerId: PlayerId; victimId: PlayerId; reason: 'traitor' | 'fraternalFeuds' }
  // The Duel of the Princes: choose 1 of the `options` Theme Sets
  // (`set` in the answer); the starting player first.
  | { kind: 'duelSet'; playerId: PlayerId; options: RivalsThemeSet[] }
  // A Theme Set's own decision, answered by the set's registered decision
  // `handler` (modules/rivals/sets/*/rules.ts) with any `rivalsChoose`
  // fields; `data` = JSON values the handler stored with it.
  | { kind: 'set'; playerId: PlayerId; handler: string; cardId?: string; data?: unknown }
  // Sebastian the Itinerant Preacher: play it (`use: true`) so the revealed
  // event doesn't apply to you.
  | { kind: 'sebastian'; playerId: PlayerId; event: 'riots' | 'feud' | 'fraternalFeuds' }
  // Theme Games set-up: pick 3 cards (`cardIndices`) from one Basic Set
  // draw stack (`stackId`), keeping the stack's order.
  | { kind: 'startingHand'; playerId: PlayerId }
  // Theme Games set-up: rearrange your 6 starting regions (`top` / `bottom`
  // = region ids; omit both to keep them).
  | { kind: 'arrangeRegions'; playerId: PlayerId }
  // A new settlement's 2 regions, drawn face up: `use: true` swaps which one
  // is above and which below (`regionIndex` = their column in both rows).
  | { kind: 'placeRegions'; playerId: PlayerId; regionIndex: number };

export interface RivalsState {
  scenarioId: RivalsScenarioId;
  principalities: Record<PlayerId, RivalsPrincipality>;
  // Center card stacks.
  roadsLeft: number;
  settlementsLeft: number;
  citiesLeft: number;
  regionDeck: Array<{ resource: RivalsResource; die: number }>;
  // Draw stacks (Basic + Theme sets).
  drawStacks: RivalsDrawStack[];
  // Face-up expansion stack (Merchant Guild / Hedge Tavern / University in single-Theme games).
  faceUpStack: string[];
  // Event card deck ('yule' sits 4th from the bottom).
  eventDeck: string[];
  lastEventCard?: string | null;
  // Played action cards etc.; the last entry is the visible top card.
  discardPile: RivalsCardRef[];
  // Advantage tokens (+1 VP each). Taken with >= 3 points and strictly more
  // than the opponent; kept on a tie (Rulebook p. 11).
  strengthHolder: PlayerId | null;
  tradeHolder: PlayerId | null;
  // Decisions owed before play continues (head = the one being asked), and
  // the phase play returns to once they're answered.
  pending: RivalsPending[];
  resumePhase?: 'main' | 'rollOrPlayKnight';
  // Turn state.
  productionDie: number | null;
  eventDie: RivalsEventDieFace | null;
  forcedProductionDie?: number;
  forcedCelebration?: boolean;
  mintsUsedThisTurn: number;
  exchangedThisTurn: boolean;
  // Fraternal Feuds during your own turn: you don't replenish at its end.
  skipReplenishFor?: PlayerId | null;
  lastEvents?: { seq: number; events: RivalsLogEvent[] };
  // The Theme Sets in play (unset = the scenario's own; the Duel's chosen
  // three once both players have chosen).
  themeSets?: RivalsThemeSet[];
  // The Duel's 12 event cards (Yule included): Yule reassembles these.
  eventPool?: string[];
  // "1x during your turn" uses, by key (cleared when the turn passes).
  usedThisTurn?: Record<string, number>;
  // A Theme Set's own shared state, keyed by set.
  ext?: Partial<Record<RivalsThemeSet, unknown>>;
}

export interface RivalsBuildCenterAction extends ActionBase {
  type: 'rivalsBuildCenter';
  kind: 'road' | 'settlement' | 'city';
  side?: 'left' | 'right';
  settlementIndex?: number;
  // Settlement: put the first of the 2 new regions at the bottom instead of the top.
  swapRegions?: boolean;
  // Settlement with a Scout from your hand: the 2 regions you take from the
  // region stack (indices into `regionDeck`; the first goes on top).
  scoutPicks?: [number, number];
}

export interface RivalsPlayCardAction extends ActionBase {
  type: 'rivalsPlayCard';
  cardId: string;
  fromFaceUp?: boolean;
  // Placement target for Settlement/City or City expansions.
  settlementIndex?: number;
  slot?: RivalsSlotId;
  // Placement target for Region expansions (Gold Cache).
  regionRow?: 'top' | 'bottom';
  regionIndex?: number;
  // Optional parameters for Action cards / on-build effects:
  die?: number; // Brigitta (1..6)
  // Resources received / demanded: Goldsmith, Merchant Caravan, Staple House,
  // Fairgrounds, Brigands (its one type), Merchant, Trade Master, Voyage of
  // Plunder; Tithe Barn ('wheat' or 'sheep').
  resources?: RivalsResource[];
  // Brigands / Gudrun: how many to demand.
  count?: number;
  // Merchant Caravan: the 2 you discard. Merchant: the 1 you give back.
  // Drill Ground / Building Crane: [the resource you save].
  giveResources?: RivalsResource[];
  // Arsonist target / Relocation's 2 cards (building sites, or — with the
  // expansions — 2 region expansions or 2 road complements).
  targetSlot?: RivalsLocation;
  secondSlot?: RivalsLocation;
  swapRegions?: [{ row: 'top' | 'bottom'; index: number }, { row: 'top' | 'bottom'; index: number }]; // Relocation
  // Library: take this card from a draw stack (optional).
  libraryPick?: { stackId: string; index: number };
  // Guido / Gustav: the discard pile card to take (index into `discardPile`).
  discardIndex?: number;
  // Doctor: the city whose Bath House you use (settlement index).
  bathCity?: number;
  // Where to build the card (any placement class; the legacy fields above —
  // settlementIndex / slot, regionRow / regionIndex — still work). A foreign
  // card's location is in the opponent's principality.
  location?: RivalsLocation;
  // A Theme Set card's own parameters (JSON values).
  option?: number;
  params?: Record<string, unknown>;
}

export interface RivalsRemoveCardAction extends ActionBase {
  type: 'rivalsRemoveCard';
  settlementIndex?: number;
  slot?: RivalsSlotId;
  // Any other card of yours: a region expansion, a road complement, or (with
  // `in` = the opponent) one of your foreign cards.
  location?: RivalsLocation;
}

// Move one of your marker cards beside another region (or none) — allowed
// at any time; it changes nothing else.
export interface RivalsMoveMarkerAction extends ActionBase {
  type: 'rivalsMoveMarker';
  index: number;
  row?: 'top' | 'bottom';
  regionIndex?: number;
}

// Use an ability of one of your placed cards ("1x during your turn: …",
// rotating a card to its next level, …): the card at `location` (in your
// principality, or `in` = the opponent for one of your foreign cards),
// handled by the card's set (modules/rivals/sets/*/rules.ts `abilities`).
export interface RivalsUseCardAction extends ActionBase {
  type: 'rivalsUseCard';
  location: RivalsLocation;
  // Which ability, for a card with more than one.
  ability?: string;
  resources?: RivalsResource[];
  giveResources?: RivalsResource[];
  count?: number;
  target?: RivalsLocation;
  option?: number;
  params?: Record<string, unknown>;
}

// A Theme Set's own move that isn't a card (the Era of Explorers' ships,
// …), handled by that set's rules (`setActions[action]`).
export interface RivalsSetAction extends ActionBase {
  type: 'rivalsSetAction';
  set: RivalsThemeSet;
  action: string;
  params?: Record<string, unknown>;
}

export interface RivalsTradeAction extends ActionBase {
  type: 'rivalsTrade';
  mode: 'bank3to1' | 'ship2to1' | 'largeShip2to1' | 'mint1to1';
  give: RivalsResource;
  receive: RivalsResource;
  // For largeShip2to1: which neighboring region of the Large Trade Ship pays the 2 resources.
  settlementIndex?: number;
  slot?: RivalsSlotId;
  regionSide?: 'left' | 'right';
}

// End of turn ('rivalsEndOfTurn'): draw the top card of `stackId`, or (over
// the hand limit) put hand card `discardHandIndex` under `stackId`.
export interface RivalsReplenishAction extends ActionBase {
  type: 'rivalsReplenish';
  stackId: string;
  discardHandIndex?: number;
}

// End of turn, once your hand is at its limit: put hand card `putHandIndex`
// under `putStackId`, then take the top card of `takeStackId` — or pay
// `payResources` (2; 1 with a Parish Hall, 0 with a Town Hall) and take the
// card at `pickIndex` of that stack.
export interface RivalsExchangeAction extends ActionBase {
  type: 'rivalsExchange';
  putHandIndex: number;
  putStackId: string;
  takeStackId: string;
  pickIndex?: number;
  payResources?: RivalsResource[];
}

// Answer the head of `rivals.pending` (see `RivalsPending` for which fields
// each kind reads).
export interface RivalsChooseAction extends ActionBase {
  type: 'rivalsChoose';
  resources?: RivalsResource[];
  site?: RivalsLocation;
  sites?: RivalsLocation[];
  // The Duel of the Princes: the Theme Set chosen.
  set?: RivalsThemeSet;
  // A Theme Set decision's own answer.
  option?: number;
  params?: Record<string, unknown>;
  payGold?: boolean;
  handIndices?: number[];
  stackIds?: string[];
  stackId?: string;
  cardIndices?: number[];
  use?: boolean;
  top?: string[];
  bottom?: string[];
}

// ============================================================================
// Catan: Starfarers (3-6p + New Encounters) & Starfarers Duel (2p)
// ============================================================================

export type StarfarersScenarioId =
  | 'starfarers'
  | 'hogKahm'
  | 'spaceAmoebas'
  | 'lostPeople'
  | 'starfarersDuel';

export type SfAlienId =
  | 'merchants'
  | 'greenFolk'
  | 'scientists'
  | 'diplomats'
  | 'travelers'
  | 'lostPeople';

export type SfShipKind = 'colony' | 'trade' | 'mission';

export type SfObstacleKind = 'pirate' | 'ice' | 'artifact';

/** A mothership upgrade (Rulebook p. 6): +1 speed / +1 combat strength / +1 freight capacity. */
export type SfUpgradeKind = 'booster' | 'cannon' | 'freightPod';

/**
 * The icon on the back of a face-down number disc (and printed on the
 * planet it goes on): a shape, plain or with inner detail ("Star" = the
 * far sectors' style). Discs are dealt at random among the planets with the
 * same icon (Rulebook p. 1).
 */
export type SfDiscIcon = 'triangle' | 'square' | 'circle' | 'triangleStar' | 'squareStar' | 'hexStar';

/** What a face-down disc turns out to be when a planetary system is explored. */
export type SfDisc =
  | { kind: 'number'; numbers: number[] }
  | { kind: SfObstacleKind; req: number };

export interface SfPlanet {
  id: string;
  // Resource produced (carbon='wood', ore='ore', fuel='brick', food='wheat', goods='sheep').
  resource: Resource;
  // Number token (2..12; null while face down or covered by a special token).
  number: number | null;
  // Second number of a double disc (the Catanian Colonies' "3/12", "2/11", …).
  number2?: number | null;
  obstacle: { kind: SfObstacleKind; req: number } | null;
  // New Encounters: Escape Pods (Scenario 1) or Artifacts (Scenario 3) sitting on this planet.
  tokens: number;
  // The board hex the planet sits on (`starfarers.hexes`), and the icon on
  // its face-down disc (public: it's printed on the planet).
  hexId?: string;
  icon?: SfDiscIcon;
}

export interface SfColonySite {
  id: string;
  planetIndices: [number, number];
  owner: PlayerId | null;
  isSpaceport: boolean;
  blockedByNeutral?: boolean;
  // The intersection the colony site is (between the two planets).
  nodeId?: string;
}

export interface SfPlanetarySystem {
  id: string;
  name: string;
  isHome: boolean;
  explored: boolean;
  // An intersection next to the system (a ship there is adjacent to it). Use
  // `sfNodesAdjacentToSystem` for all of them.
  nodeId: string;
  // 3 planets in the system.
  planets: [SfPlanet, SfPlanet, SfPlanet];
  // 3 colony sites (site i touches planets[i] and planets[(i+1)%3]).
  sites: SfColonySite[];
  // The three board hexes (same order as `planets`) and the system's centre
  // (where the three planets meet; not an intersection).
  hexIds?: string[];
  center?: { x: number; y: number };
  // New Encounters Scenario 1: location marker number (1..6), or Hog Kahm's base if active here.
  locationNumber?: number;
}

export interface SfOutpost {
  id: SfAlienId;
  name: string;
  // The docking point (centre of the outpost sector) a trade ship lands on.
  nodeId: string;
  // Up to 5 trade stations docked at this outpost, in dock order.
  stations: PlayerId[];
  friendshipHolder: PlayerId | null;
  // The civilization's friendship cards still available (face up, public).
  cardsLeft: string[];
  // The three board hexes of the outpost sector.
  hexIds?: string[];
}

export interface SfShip {
  id: string;
  owner: PlayerId;
  kind: SfShipKind;
  nodeId: string;
  mpLeft: number;
  // Scenario 1 (Corvette): escape pods carried (0..3). Scenario 3 (Research Vessel): artifacts carried (0..1).
  cargo: number;
  // Flight phase bookkeeping: where the ship began this flight, whether it
  // moved / space-jumped / finished its move ("one by one", Rulebook p. 6).
  startNodeId?: string;
  moved?: boolean;
  jumped?: boolean;
  done?: boolean;
  // A colony ship that ended its flight on a colony site without founding a
  // colony: it must leave the site or found the colony on its next flight
  // (Rulebook p. 8, "No Blockade"). The node it parked on.
  parkedAt?: string;
  // New Encounters: the ship made an encounter card's space jump before the
  // movement started; that jump was its flight this turn.
  neJumped?: boolean;
}

export interface SfMothership {
  boosters: number; // 0..6 (cost: 2 fuel / brick)
  cannons: number; // 0..6 (cost: 2 carbon / wood)
  freightPods: number; // 0..5 (cost: 2 ore)
  fameMedalPieces: number; // every 2 pieces = 1 VP
  specialMedals: number; // permanent 1-VP tokens from defeating pirate bases / terraforming ice / 5-6p artifacts
  friendshipCards: string[];
  reinforcementPips: number; // Scenario 1: +2 / +4 combat pips
  storedArtifacts: number; // Scenario 3: artifacts delivered to Scientists
  researchTrackPos: number; // Scenario 3: 0..16 (`friendshipCards.length * storedArtifacts`)
  // The special tokens won (pirate bases freed / ice planets terraformed /
  // artifacts found): one entry per token, `specialMedals` is their count.
  specialTokens?: Array<{ kind: SfObstacleKind; req: number }>;
}

/** A board intersection (or a docking point) of the Starfarers space map. */
export interface SfSpaceNode {
  id: string;
  x: number;
  y: number;
  neighbors: string[];
  // 'colonySite' = between two planets of a system; 'dock' = an outpost's
  // docking point; 'space' = any other intersection.
  kind?: 'space' | 'colonySite' | 'dock';
  // The board hexes meeting at this intersection (ids into `hexes`).
  hexIds?: string[];
}

/** A hex of the Starfarers board grid (flat-top, axial q / r). */
export interface SfHex {
  id: string;
  q: number;
  r: number;
  x: number;
  y: number;
  // What lies on it: a planet of a system, part of an outpost sector, an
  // empty sector, or open space.
  sector?: { kind: 'system' | 'outpost' | 'empty'; id: string };
}

/** A decision someone owes before play goes on (phase 'sfDecision'). */
export type SfPending =
  // Answer an encounter card's question (`sfResolveEncounter`).
  | { kind: 'encounter'; playerId: PlayerId; cardId: string }
  // Encounter result: give the encountering player 1 resource of your choice.
  | { kind: 'giveResource'; playerId: PlayerId; to: PlayerId }
  // Encounter result: take `count` resources of your choice (`only` = that type) from the supply.
  | { kind: 'takeResources'; playerId: PlayerId; count: number; only?: Resource }
  // Encounter result: add / remove one mothership upgrade of your choice.
  | { kind: 'addUpgrade'; playerId: PlayerId }
  | { kind: 'removeUpgrade'; playerId: PlayerId }
  // Travelers' Targeted Encounter: choose to skip (black ball) or to have (no black ball) the encounter.
  | { kind: 'targetedEncounter'; playerId: PlayerId; black: boolean }
  // Travelers' Glorious Donation: `from` asked you for 1 `resource`.
  | { kind: 'donation'; playerId: PlayerId; from: PlayerId; resource: Resource }
  // ----- New Encounters (newEncounters.ts) -----
  // Build a ship of this kind for free on a free spaceport site of yours
  // (`nodeId`); `optional`: `accept: false` declines. Owed but impossible → a ship token.
  | { kind: 'neFreeShip'; playerId: PlayerId; shipKind: SfShipKind; optional: boolean }
  // Make a space jump with your ship of this kind (`shipId`, `nodeId`), or `accept: false`.
  | { kind: 'neJump'; playerId: PlayerId; shipKind: SfShipKind }
  // Hog Kahm: place 1 escape pod next to one of your colonies (`siteId`).
  | { kind: 'hogPodAtColony'; playerId: PlayerId }
  // Space Amoebas: move an amoeba (`amoeba`, `nodeId`) to an unoccupied
  // intersection `min`-`max` intersections away, or `accept: false`.
  | { kind: 'amoebaMove'; playerId: PlayerId; min: number; max: number }
  // Space Amoebas: an amoeba (`amoeba`) moves to an intersection (`nodeId`) next
  // to one of your colonies, spaceports or colony ships.
  | { kind: 'amoebaToYou'; playerId: PlayerId }
  // Space Amoebas: take the items of one of the face-up research cards
  // (`cardId`); `keep`: the card stays face up (encounter), else it's used up.
  | { kind: 'amoebaResearch'; playerId: PlayerId; keep: boolean }
  // Space Amoebas, failing infrastructure: discard 1 resource card (`resource`)
  // or, with no cards, remove an upgrade (`upgrade`).
  | { kind: 'neInfrastructure'; playerId: PlayerId }
  // Space Amoebas: return one of that civilization's friendship cards (`cardId`).
  | { kind: 'neReturnFriendship'; playerId: PlayerId; alien: SfAlienId }
  // Lost People: add any 1 upgrade (`upgrade`) or take 1 fame medal piece (`accept: false`).
  | { kind: 'lpUpgradeOrFame'; playerId: PlayerId };

/** New Encounters Scenario 1: a location card (its reward spaces, each "the pictured reward or a fame medal piece"). */
export interface SfHogLocationCard {
  id: string;
  // The location number (1-6); null on the asteroid card.
  number: number | null;
  spaces: Array<{ reward: SfUpgradeKind; covered: boolean }>;
}

/** New Encounters Scenario 1: The Pirate Hog Kahm (hogKahm.ts). */
export interface SfHogKahmState {
  // The asteroid's hex, and one of its corners (an anchor for drawing).
  asteroidHexId: string;
  asteroidNodeId: string;
  asteroidPods: number;
  // Escape pods beside the board (18 in the box).
  podSupply: number;
  // Escape pods placed next to a colony (by colony site id; only its owner's corvette picks them up).
  colonyPods: Record<string, number>;
  // Location markers still on the board: number → hex id.
  locationMarkers: Record<number, string>;
  // The face-up location card (null once the last one is gone) and the face-down pile. `locationDeck` is HIDDEN.
  locationCard: SfHogLocationCard | null;
  locationDeck: number[];
  // The hex Hog Kahm's base is on (null = beside the board).
  baseHexId: string | null;
  // Legacy (the base used to sit on a planetary system): always null.
  baseSystemId: string | null;
  // Combat die spaces on the base: 2 (3 players) or 3 (4 players).
  baseFields: number;
  // Combat dice on the base at this location: the cannons set when attacking.
  attackers: Array<{ playerId: PlayerId; die: number }>;
  // Reinforcement tokens beside the board, and under each player's combat die.
  reinforcementSupply: { two: number; four: number };
  reinforcements: Record<PlayerId, number[]>;
  // No location card left: Hog Kahm is gone for good.
  drivenOff: boolean;
}

export type SfAmoebaId = 'pink' | 'green';

/** New Encounters Scenario 2: The Space Amoebas (amoebas.ts). */
export interface SfAmoebasState {
  // Where the amoebas are ('' once they've been fully researched and left).
  pinkNodeId: string;
  greenNodeId: string;
  starts: Record<SfAmoebaId, string>;
  // The direction the "1" on top of each figure points to (0 = right, then
  // clockwise in 60° steps); the figures keep their facing when they move.
  facing: Record<SfAmoebaId, number>;
  // The amoeba zone: intersections with lattice Y <= zoneMaxY (above the boundary markers).
  zoneMaxY: number;
  // The 2 face-up research cards and the face-down deck (drawn from the end). `researchDeck` is HIDDEN.
  researchFaceUp: string[];
  researchDeck: string[];
  researchCardsLeft: number;
  removed: boolean;
}

/** New Encounters Scenario 3: The Lost People (lostPeople.ts). */
export interface SfLostPeopleState {
  outpostDiscovered: boolean;
  firstTo16Claimed: boolean;
  // Artifacts beside the board (25 in the box).
  artifactSupply: number;
  // Players who reached space 16 (they may no longer collect artifacts).
  finished: PlayerId[];
}

/** The Flight phase in progress (Rulebook pp. 6-8; 5-6 rules p. 6). */
export interface SfFlightState {
  // 'targeted': Targeted Encounter choices; 'answers': encounter answers;
  // 'results': resolving the answers one pilot at a time; 'moving': ships move.
  stage: 'targeted' | 'answers' | 'results' | 'moving';
  // Pilots flying this turn, in order (Pilot 1, then Pilot 2 at 5-6).
  pilots: PlayerId[];
  // Index into `pilots` of the one moving now.
  index: number;
  // The shaken base speed (applies to both pilots).
  baseSpeed: number;
  // A black ball was shaken.
  black: boolean;
  // Which pilots have an encounter this flight (black ball, or opted in with
  // Targeted Encounter) — a pilot who had one can't Space Jump.
  encounterFor: Record<PlayerId, boolean>;
  // Pilots who skipped the black ball with Targeted Encounter.
  skipped: Record<PlayerId, boolean>;
  // The ship currently moving (one by one).
  movingShipId: string | null;
  // Space jumps the moving pilot made this flight.
  jumps: number;
  // Encounter answers in, waiting for the other pilot before the results.
  answers: Array<{ playerId: PlayerId; cardId: string; choice: number; gift?: Partial<Record<Resource, number>> }>;
  // New Encounters "Ignore boosters when determining speed": these pilots fly without boosters this flight.
  ignoreBoosters?: PlayerId[];
}

/** 5-6 player set-up (5-6 rules p. 5): 4 rounds of placement / picks. */
export interface SfSetupState {
  round: 1 | 2 | 3 | 4;
  // Seats in this round's order and whose go it is.
  order: PlayerId[];
  index: number;
  // Round 4: the upgrades laid out (2 of each).
  upgradePool: Record<SfUpgradeKind, number>;
}

export interface StarfarersState {
  scenarioId: Exclude<StarfarersScenarioId, 'starfarersDuel'>;
  // Space navigation graph: node id -> neighbor node ids. Nodes are the
  // board's intersections (plus the outposts' docking points); a ship moves
  // one neighbour per step.
  spaceNodes: Record<string, SfSpaceNode>;
  // The board's hex grid (planets, outposts, empty sectors, open space).
  hexes?: Record<string, SfHex>;
  systems: SfPlanetarySystem[];
  outposts: SfOutpost[];
  ships: SfShip[];
  motherships: Record<PlayerId, SfMothership>;
  // The face-down reserve number discs (drawn from the front). HIDDEN.
  reserveNumbers: number[];
  // The face-down discs of the unexplored planets, by planet id. HIDDEN —
  // the UI and the AI must never read it.
  hiddenDiscs?: Record<string, SfDisc>;
  // The face-down reserve pile of resource cards (drawn from the end) and
  // how many of each resource a new pile gets when it runs out. HIDDEN order.
  reservePile?: Resource[];
  reserveRefill?: number;
  // The face-down encounter deck (drawn from the end; HIDDEN) and its discards.
  encounterDeck?: string[];
  encounterDiscard?: string[];
  // Upgrades and fame medal pieces left in the upgrades tray.
  upgradeTray?: Record<SfUpgradeKind, number>;
  fameTray?: number;
  // 5-6p Pilot 1 & Pilot 2 turn state.
  pilot1Index: number;
  pilot2Index: number | null;
  activePilot: 1 | 2;
  // Mothership shake result for the current Flight phase.
  lastShake: { balls: [number, number]; baseSpeed: number; encounter: boolean } | null;
  // The encounter card being answered (for the UI): its question and answers.
  pendingEncounter: {
    cardId: string;
    title: string;
    prompt: string;
    options: string[];
    playerId?: PlayerId;
    // 'number': choose 0-3 (and pay that many cards as a gift); 'yesNo': 0 = yes, 1 = no;
    // 'ok': a single result, the one option just goes on.
    answer?: 'number' | 'yesNo' | 'ok';
  } | null;
  // The Flight phase in progress.
  flight?: SfFlightState | null;
  // Decisions owed (head first) and the phase to go back to afterwards.
  pending?: SfPending[];
  resumePhase?: GamePhase;
  // 5-6 player set-up rounds.
  setup?: SfSetupState | null;
  // Once-per-turn Travelers cards used this turn (by player).
  usedThisTurn?: Record<PlayerId, Array<'donation' | 'shipExchange'>>;
  // Turns started so far (for "on your next turn").
  turnCount?: number;
  // New Encounters Scenario 1: The Pirate Hog Kahm.
  hogKahm?: SfHogKahmState;
  // New Encounters Scenario 2: The Space Amoebas.
  amoebas?: SfAmoebasState;
  // New Encounters Scenario 3: The Lost People.
  lostPeople?: SfLostPeopleState;
  // New Encounters: intersections no ship may move onto or over (the amoebas' centres).
  blockedNodes?: string[];
  // New Encounters: ship tokens owed, by player (each is exchanged for that
  // kind of ship as soon as possible: `sfBuild` with `fromToken`).
  shipTokens?: Record<PlayerId, SfShipKind[]>;
  // A production roll waiting for decisions first (the amoebas move and
  // deal damage before production).
  deferredRoll?: number;
  lastEvents?: { seq: number; events: Array<{ playerId: PlayerId; text: string }> };
}

export interface SfBuildAction extends ActionBase {
  type: 'sfBuild';
  item: 'spaceport' | 'colonyShip' | 'tradeShip' | 'missionShip' | 'booster' | 'cannon' | 'freightPod';
  // For 'spaceport': colony site id to upgrade.
  siteId?: string;
  // For a ship: the unoccupied spaceport site (intersection next to one of
  // your spaceports) to place it on. Default: the first free one.
  nodeId?: string;
  // New Encounters: take your mission ship off the board and use it to build
  // this ship (New Encounters p. 2).
  fromMissionShip?: boolean;
  // New Encounters: exchange one of your ship tokens of this kind for the ship (free).
  fromToken?: boolean;
}

export interface SfMoveShipAction extends ActionBase {
  type: 'sfMoveShip';
  shipId: string;
  // A neighbouring intersection (one step = 1 of the ship's speed).
  toNodeId: string;
  // Optional landing action right after the step (same as `sfEstablish`):
  establishColonySiteId?: string;
  establishOutpostId?: SfAlienId;
}

/**
 * Found a colony (colony ship on a free colony site) or a trade station
 * (trade ship on an outpost's docking point, taking one of that
 * civilization's friendship cards).
 */
export interface SfEstablishAction extends ActionBase {
  type: 'sfEstablish';
  shipId: string;
  friendshipCardId?: string;
}

export interface SfResolveEncounterAction extends ActionBase {
  type: 'sfResolveEncounter';
  // 'number' cards: the number chosen (0-3); 'yesNo' cards: 0 = yes, 1 = no.
  choiceIndex: number;
  // The Merchant's gift: the cards paid to the supply (as many as the number).
  gift?: Partial<Record<Resource, number>>;
}

/** Answer the decision at the head of `starfarers.pending`. */
export interface SfDecideAction extends ActionBase {
  type: 'sfDecide';
  accept?: boolean;
  resource?: Resource;
  resources?: Partial<Record<Resource, number>>;
  upgrade?: SfUpgradeKind;
  // New Encounters decisions (see SfPending).
  nodeId?: string;
  shipId?: string;
  siteId?: string;
  cardId?: string;
  amoeba?: SfAmoebaId;
}

/**
 * 5-6 player set-up (5-6 rules p. 5): rounds 1-2 a colony on a Catanian
 * colony site (`nodeId`); round 3 a spaceport on one of your colonies
 * (`nodeId`) and a colony or trade ship on one of its spaceport sites
 * (`shipNodeId`, `shipKind`); round 4 an upgrade.
 */
export interface SfSetupAction extends ActionBase {
  type: 'sfSetup';
  nodeId?: string;
  shipNodeId?: string;
  shipKind?: 'colony' | 'trade';
  upgrade?: SfUpgradeKind;
}

/** The Travelers' friendship cards (5-6 rules p. 8). */
export interface SfTravelersAction extends ActionBase {
  type: 'sfTravelers';
  card: 'spaceJump' | 'donation' | 'shipExchange';
  shipId?: string;
  toNodeId?: string;
  target?: PlayerId;
  resource?: Resource;
}

export interface SfMissionAction extends ActionBase {
  type: 'sfMission';
  kind: 'clearObstacle' | 'pickupPod' | 'deliverPods' | 'attackHogKahm' | 'scanAmoeba' | 'pickupArtifact' | 'deliverArtifact';
  shipId: string;
  // A planet (pick-ups; omitted planetIndex = the first one with tokens next to the ship).
  systemId?: string;
  planetIndex?: number;
  // Hog Kahm pick-ups: 'asteroid', 'planet' (systemId) or 'colony' (siteId: one of
  // your colonies with escape pods next to it). Omitted = the first source in reach.
  from?: 'asteroid' | 'planet' | 'colony';
  siteId?: string;
  // Hog Kahm deliveries (one escape pod per action): the location card's
  // reward space to cover (default: the first free one) and whether to take
  // its pictured reward (default) or a fame medal piece (`reward: false`).
  space?: number;
  reward?: boolean;
}

// ----------------------------------------------------------------------------
// Catan: Starfarers Duel (2-Player Starship Game)
// ----------------------------------------------------------------------------

export type SfdResource = 'ore' | 'fuel' | 'carbon' | 'food' | 'goods';
export const SFD_RESOURCES: readonly SfdResource[] = ['ore', 'fuel', 'carbon', 'food', 'goods'];

// Anything a trade moves: one of the five resources or tech (tech is not a
// resource, p. 2; the lab holds up to 4).
export type SfdGood = SfdResource | 'tech';

// The six modules of a starship (pp. 2-3, 10-11; their faces are pictured on
// pp. 3-4, the Overview sheet describes them). See `SFD_MODULES` in constants.ts.
export type SfdModuleId = 'storage' | 'command' | 'production' | 'science' | 'trade' | 'sensor';
// 0 = face down (cost side up, must be built), 1 = active level 1, 2 = level 2 on top (+1 VP).
export type SfdModuleLevel = 0 | 1 | 2;
// Each player's symbol (p. 2): on the back of the starting colony and on that player's level 1 modules.
export type SfdPlayerSymbol = 'sun' | 'moon';
// Sector cards are sorted by the symbol in their lower left corner (p. 3):
// 'base' = no symbol (the four starting sectors), I-IV = the reserve deck.
export type SfdStack = 'base' | 'I' | 'II' | 'III' | 'IV';
export type SfdPirateDamage = 'booster' | 'cannon' | 'module';

// A trade planet's or outpost's trade (p. 6): the good (an outpost may take
// any resource), its price in astro per unit, the direction (⇔ buy or sell,
// ⇒ one way only) and, at outposts, the number of uses (1x / 2x).
export interface SfdTradeOffer {
  good: SfdGood | 'anyResource';
  price: number;
  direction: 'both' | 'buy' | 'sell';
  uses?: number; // per exploration / visit; absent = as many as you can store / have stored
}

export interface SfdSectorCard {
  id: string;
  kind: 'colonyPlanet' | 'tradePlanet' | 'outpost' | 'targetPlanet' | 'asteroid' | 'pirate';
  name: string;
  stack: SfdStack;
  // Colony planet: the orange-die number it produces on and its resource.
  die?: number;
  resource?: SfdResource;
  // Trade planet / outpost: its trade, and whether it shows the trade-station
  // icon (a trade ship may establish a trade station there: +1 friendship icon).
  trade?: SfdTradeOffer;
  station?: boolean;
  // Pirate: its cannons, the fame icons for beating it, and what it destroys
  // when it wins (besides ending the flight).
  pirateCannons?: number;
  fameReward?: number;
  damage?: SfdPirateDamage;
}

export interface SfdColony {
  id: string;
  name: string;
  die: number;
  resource: SfdResource;
}

export interface SfdStarship {
  symbol: SfdPlayerSymbol;
  dials: Record<SfdResource, number>; // cargo bays: 0..storage capacity
  tech: number; // the lab: 0..4
  astro: number;
  hangar: { colonyShips: number; tradeShips: number }; // sum <= 2
  boosters: Array<1 | 2>; // max 3
  cannons: Array<1 | 2>; // max 3
  modules: Record<SfdModuleId, SfdModuleLevel>;
  colonies: SfdColony[]; // the starting colony first; 1 VP each
  tradeStations: SfdSectorCard[]; // trade planets / outposts in your play area
  pirates: SfdSectorCard[]; // defeated pirates (their fame icons stay visible)
  missions: SfdMissionCard[]; // completed missions (their ongoing rewards)
  friendshipIcons: number; // from trade stations and missions
  fameIcons: number; // from pirates and missions
  missionVp: number; // VP icons on completed missions
}

export interface SfdMissionCard {
  id: string;
  number: number; // the printed mission number (the game uses cards 1-15, p. 3)
  planetName: 'Andromeda' | 'Kassiopeia' | 'Perseus' | 'Mestor';
  cost: Partial<Record<SfdResource, number>> & { tech?: number; astro?: number };
  // One-time rewards.
  rewardAstro: number;
  rewardResources?: Partial<Record<SfdResource, number>>;
  rewardTech?: number;
  // Ongoing rewards (icons that stay visible in your play area).
  vpIcon: number;
  friendshipIcon: number;
  fameIcon: number;
}

// A card in the flight path (p. 5): `acted` = rotated (an action was taken
// there), `fromReserve` = put in from the reserve deck in place of a card that
// left the path (a colony, a trade station or a defeated pirate).
export interface SfdPathCard {
  card: SfdSectorCard;
  acted: boolean;
  fromReserve: boolean;
}

export interface SfdCombat {
  pirateName: string;
  pirateCannons: number;
  cannons: number; // the player's base strength (cannon power)
  roll: number; // the player's blue die
  pirateRoll: number; // the pirate's blue die (rolled by the opponent)
  won: boolean;
}

export interface SfdFlight {
  sectorIndex: number;
  speed: number; // flight speed = booster power + orange die (p. 5)
  speedLeft: number; // cards the opponent may still reveal (speed - revealed)
  revealed: number; // cards revealed from the sector stack so far
  actionsLeft: number;
  path: SfdPathCard[];
  revealedCards: SfdSectorCard[]; // the path's cards, left to right
  // The newest card of the flight path (null before the first card and while
  // a pirate waits for your answer), and what you did on it: 'trade' = buying /
  // selling there (more units are part of the same action), 'mission' = a
  // mission (another one for that planet may follow, p. 8), 'done' = nothing
  // more can be done there (moved on, colony / station established, a pirate,
  // a card from the reserve deck).
  currentCard: SfdSectorCard | null;
  currentAction?: 'trade' | 'mission' | 'done';
  tradeUses: number; // units traded on the current card (outposts allow 1x / 2x)
  // A revealed pirate waiting for your answer. HIDDEN: your opponent keeps it
  // secret until you pay or fight (p. 8) — UI and AI must not read it.
  pendingPirate?: SfdSectorCard;
  scanned: boolean; // the Sensor module was used this flight
  // Missions turned over during this flight for the planet just served: they
  // may not be completed in this Flight phase (p. 8).
  blockedMissions: string[];
}

// A decision the Duel waits for; `playerId` is also `currentPlayerIndex`
// while it's open (the opponent answers their own production choice).
export type SfdChoice =
  // Set-up (p. 2): secretly choose the two modules that start active.
  | { kind: 'startingModules'; playerId: PlayerId }
  // Production (p. 5): only one of your colonies produces — pick which (only
  // asked when the eligible colonies give different resources with room).
  | { kind: 'production'; playerId: PlayerId; options: SfdResource[]; queue: PlayerId[] }
  // You beat a pirate (p. 9): one resource of your choice.
  | { kind: 'pirateReward'; playerId: PlayerId }
  // The pirate won and destroys a booster / cannon / module (p. 9): which one.
  | { kind: 'pirateDamage'; playerId: PlayerId; part: SfdPirateDamage }
  // The Sensor module: the top cards of the sector stack, seen only by you.
  | { kind: 'sensor'; playerId: PlayerId; cards: SfdSectorCard[] };

export interface StarfarersDuelState {
  starships: Record<PlayerId, SfdStarship>;
  // The four sector stacks, face down (index 0 = top). HIDDEN.
  sectors: [SfdSectorCard[], SfdSectorCard[], SfdSectorCard[], SfdSectorCard[]];
  // Stacks I (top) to IV (bottom), face down (index 0 = top). HIDDEN.
  reserveDeck: SfdSectorCard[];
  missionsFaceUp: SfdMissionCard[];
  missionDeck: SfdMissionCard[]; // face down (index 0 = top). HIDDEN.
  level2Available: Record<SfdModuleId, boolean>; // one of each level 2 module
  friendOfThePeopleHolder: PlayerId | null; // most friendship icons (>= 3), set aside on a tie
  heroOfThePeopleHolder: PlayerId | null; // most fame icons (>= 3), set aside on a tie
  orangeDie: number | null;
  flight?: SfdFlight;
  choice?: SfdChoice;
  // Set-up: the starting modules chosen so far. HIDDEN until both have chosen.
  setupPicks?: Partial<Record<PlayerId, SfdModuleId[]>>;
  // Trade and Build phase: trade stations visited this turn (max 2, p. 9),
  // the one you're trading at now, and uses of the Trade module.
  tradeStationsVisitedThisTurn: string[];
  tradeVisit?: { stationId: string; uses: number };
  tradeModuleUses: number;
  // The latest fight with a pirate (kept after a lost fight ends the flight).
  lastCombat?: SfdCombat;
  lastEvents?: { seq: number; events: Array<{ playerId: PlayerId; text: string }> };
}

export interface SfdFlightAction extends ActionBase {
  type: 'sfdFlight';
  step:
    | 'chooseSector'
    | 'nextCard'
    | 'colonize'
    | 'establishStation'
    | 'buyResource'
    | 'sellResource'
    | 'completeMission'
    | 'scan'
    | 'endFlight';
  sectorIndex?: number; // chooseSector: 0-3
  resource?: SfdGood; // buy / sell: the good (required at an outpost that takes any resource)
  count?: number; // buy / sell: units (default 1)
  missionId?: string; // completeMission: which mission (default: the first that fits)
}

export interface SfdPirateAction extends ActionBase {
  type: 'sfdPirate';
  decision: 'pay3Astro' | 'fight';
}

export interface SfdChooseAction extends ActionBase {
  type: 'sfdChoose';
  modules?: SfdModuleId[]; // startingModules: exactly two different modules
  resource?: SfdResource; // production / pirateReward
  level?: 1 | 2; // pirateDamage on boosters / cannons: hit a level 1 (removed) or a level 2 (becomes level 1)
  moduleId?: SfdModuleId; // pirateDamage on modules: a level 2 is removed, a level 1 turned face down
  top?: string[]; // sensor: ids put back on top (first = top card); the others go to the bottom
}

export interface SfdBuildAction extends ActionBase {
  type: 'sfdBuild';
  item: 'colonyShip' | 'tradeShip' | 'booster1' | 'booster2' | 'cannon1' | 'cannon2' | 'module1' | 'module2';
  moduleId?: SfdModuleId;
}

export interface SfdTradeAction extends ActionBase {
  type: 'sfdTrade';
  stationId: string;
  direction: 'buy' | 'sell';
  resource: SfdGood;
  count?: number; // default 1
}

// The Trade module: take a resource from your opponent's cargo for astro.
export interface SfdModuleTradeAction extends ActionBase {
  type: 'sfdModuleTrade';
  resource: SfdResource;
}

export type ActionType = Action['type'];

// ============================================================================
// Costs (base game)
// ============================================================================

export const COSTS: Record<
  | 'road'
  | 'settlement'
  | 'city'
  | 'devCard'
  | 'cityWall'
  | 'bridge'
  | 'knight'
  | 'activateKnight'
  | 'promoteKnight'
  | 'cityMedicine',
  Partial<ResourceBank>
> = {
  road: { wood: 1, brick: 1 },
  settlement: { wood: 1, brick: 1, sheep: 1, wheat: 1 },
  city: { wheat: 2, ore: 3 },
  devCard: { sheep: 1, wheat: 1, ore: 1 },
  // Cities & Knights: city wall costs 2 brick.
  cityWall: { brick: 2 },
  // Cities & Knights: knight recruit / promote = 1 sheep + 1 ore.
  knight: { sheep: 1, ore: 1 },
  promoteKnight: { sheep: 1, ore: 1 },
  // Cities & Knights: activate = 1 wheat.
  activateKnight: { wheat: 1 },
  // Cities & Knights / Medicine progress card: city upgrade cost while the
  // card's effect is live.
  cityMedicine: { wheat: 1, ore: 2 },
  // Traders & Barbarians / Rivers of Catan: 2 brick + 1 lumber (rulebook
  // building-cost box). Pays +3 gold on build.
  bridge: { brick: 2, wood: 1 },
};
