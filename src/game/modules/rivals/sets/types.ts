import type {
  PlayerId,
  RivalsLocation,
  RivalsPending,
  RivalsPlacedCard,
  RivalsPrincipality,
  RivalsResource,
  RivalsState,
  RivalsThemeSet,
} from '../../../types';

// The Rivals for Catan card model and the Theme Set descriptor (the data
// layer: card definitions, deck lists, event lists, set-up). Data files
// (`sets/<set>/cards.ts`) import only types; the engine supplies the query
// objects below when it calls a card's hooks, so the data registry has no
// import cycle with the engine. What a card DOES (on build, when played, on
// events) lives in `sets/<set>/rules.ts` (see `rulesTypes.ts`).

// What a card is ("Unit - Hero", "Building", "Extraordinary Site", …). The
// first seven are the Basic Set / Theme Set kinds: 'cityBuilding' = a
// building whose second tab says "City"; 'regionExpansion' = the Gold Cache
// (an extraordinary site placed beside a region).
export type RivalsCardKind =
  | 'action'
  | 'building'
  | 'cityBuilding'
  | 'unitHero'
  | 'unitTradeShip'
  | 'unitOther'
  | 'regionExpansion'
  // Age of Darkness / Age of Enlightenment:
  | 'unitSage' // "Unit - Sage" (Era of Sages)
  | 'extraordinarySite' // neither a building nor a unit: immune to building attacks (Feud, Arsonist)
  | 'metropolis' // a center card built on a city (never removed or attacked)
  | 'marker'; // abstract, beside a region, immune to every effect but its own

// The "second tab": where a card goes.
//   settlementCity — a building site of a settlement or a city
//   city — a building site of a city (city expansions)
//   region — beside (above the top row / below the bottom row) a region, 1 per region
//   road — on a free road (no road complement yet): a road complement
//   metropolis — on a city (without a metropolis)
//   marker — a marker card (beside any region; never blocks anything)
//   sea — the Era of Explorers' sea area (managed by that set)
//   none — not placed (action cards)
export type RivalsPlacement = 'settlementCity' | 'city' | 'region' | 'road' | 'metropolis' | 'marker' | 'sea' | 'none';

// The symbols printed on cards that add up across a principality.
export type RivalsPointKind = 'vp' | 'strength' | 'commerce' | 'skill' | 'progress' | 'cannon' | 'sail';

// One placed card as the engine sees it: where it is, the card, its
// definition, and whether it's a foreign card (owned by the other player).
export interface RivalsPlacedInfo {
  loc: RivalsLocation;
  placed: RivalsPlacedCard;
  def: RivalsCardDef;
  foreign: boolean;
}

// What a card's hooks may ask about the principality it lies in. `count` /
// `has` look at the principality owner's own cards (underneath ones
// included); `cards` lists every card there, foreign ones too.
export interface RivalsCardQuery {
  p: RivalsPrincipality;
  count(cardId: string): number;
  has(cardId: string): boolean;
  cards(): RivalsPlacedInfo[];
  tradeShips(): number;
  heroes(): number;
}

// Placement test: `host` is the principality the card would go into (the
// opponent's for a foreign card), `builder` the builder's own.
export interface RivalsPlaceQuery {
  host: RivalsCardQuery;
  builder: RivalsCardQuery;
}

export interface RivalsCardDef {
  id: string;
  name: string;
  kind: RivalsCardKind;
  cost: Partial<Record<RivalsResource, number>>;
  // Max 1 copy in your principality ("(1x)").
  unique?: boolean;
  // Points / symbols on the card.
  vp?: number;
  strength?: number;
  commerce?: number;
  skill?: number;
  progress?: number;
  cannon?: number;
  sail?: number;
  // Production booster resource (doubles neighboring regions of this resource on a production roll).
  boostResource?: RivalsResource;
  // 2:1 trade ship resource.
  tradeShipResource?: RivalsResource;
  // Prerequisite building id(s) required in your principality (any one satisfies if array).
  requiresBuilding?: string[];
  requiresStrengthAdvantage?: boolean;
  requiresCommerceOrCity?: boolean;
  requiresProgressPoints?: number;
  requiresHero?: boolean;
  // Chapel: production die results on which Riots doesn't apply to you.
  riotsProtection?: number[];
  // "Action - Attack" (attack cards; a defence such as the Lookout Tower may stop some of them).
  attack?: boolean;
  text: string;

  // ----- Placement (the second tab) -----
  // Unset = from the kind (buildings / units: settlementCity; cityBuilding:
  // city; regionExpansion: region; metropolis; marker; action: none).
  placement?: RivalsPlacement;
  // Region expansions: only beside a region of this type, holding at least
  // `regionMinStored`; `payFromRegion` of its resource is paid from that
  // very region (Border Fortress: "where at least 1 brick is stored. Pay this brick").
  regionType?: RivalsResource;
  regionMinStored?: number;
  payFromRegion?: number;
  // Placed on top of one of these cards of yours (Town Hall on a Parish
  // Hall), which stays underneath.
  onCard?: readonly string[];
  // A foreign card: built into the opponent's principality; the builder owns
  // it (only they use or remove it). It isn't one of the host's cards; its
  // own printed symbols count for nobody (the books' foreign cards have none
  // — their effect on the host is `modifyTotal` / `modifyCard`).
  foreign?: boolean;
  // Further placement test (after the placement class's own rules).
  canPlaceAt?: (q: RivalsPlaceQuery, loc: RivalsLocation) => boolean;
  // A foreign card that leaves on its own when this holds (checked after
  // every move; it goes to the discard pile). `q` = its host principality.
  autoRemove?: (q: RivalsCardQuery) => boolean;

  // ----- Passive abilities (always on while the card lies in a principality) -----
  // Rotation levels 1..max (`start` when built, default 1) and the points
  // each level shows (index 0 = level 1).
  // `names`: how the book calls each level (Age of Darkness: "level 0" for
  // the upright card), shown on the card.
  levels?: { max: number; start?: number; points?: Partial<Record<RivalsPointKind, readonly number[]>>; names?: readonly string[] };
  // The card stores resources of one type on itself (Gold Cache: 3 gold).
  // Stored resources count as yours but never for the Brigand Attack.
  storage?: { resource: RivalsResource; capacity: number };
  // Points that depend on the rest of the principality (Salt Silo, Trading
  // Base, the Harbor's VP).
  bonus?: (q: RivalsCardQuery, kind: RivalsPointKind) => number;
  // Changes another card's points in the principality it lies in (Red Light
  // Tavern), or the principality's total (Brigand Camp).
  modifyCard?: (q: RivalsCardQuery, self: RivalsPlacedInfo, target: RivalsPlacedInfo, kind: RivalsPointKind, value: number) => number;
  modifyTotal?: (q: RivalsCardQuery, self: RivalsPlacedInfo, kind: RivalsPointKind, total: number) => number;
  // A building discount the card gives: 1 resource of your choice (among
  // `resources`, if set) less for every card `applies` accepts.
  discount?: { applies: (target: RivalsCardDef) => boolean; resources?: readonly RivalsResource[] };
  // Cost of choosing a card when exchanging while you have this card.
  exchangePickCost?: number;
  // On a Brigand Attack the regions beside the card aren't counted
  // (Storehouse) — and, with `notRobbed`, lose nothing either (Arsenal);
  // `resources` limits it to those types (Sacrificial Site: wool).
  brigandShelter?: { resources?: readonly RivalsResource[]; notRobbed?: boolean };
  // Extra gold on the event Plentiful Harvest (Toll Bridge 2, Pirate Ship 1).
  plentifulHarvestGold?: number;
  // Each region beside the card gains 1 on Year of Plenty (Storehouse, Abbey).
  yearOfPlentyBonus?: boolean;

  // ----- Display (Era of Sages / Era of Prosperity) -----
  // What `placed.stored` counts on a card that holds no resources (a sage's
  // owls, Public Feeling's stars, the Manifesto's VP), for the board.
  counter?: { icon: string; name: string; max: number };
  // A price that isn't resources ("3 owls", "2 stars"), shown beside the cost
  // (the card's rules check and pay it).
  extraCost?: string;
}

export interface RivalsDeckCardEntry {
  cardId: string;
  count: number;
  // Marked with a half moon: left out of The Duel of the Princes.
  halfMoon?: boolean;
  // In a single Theme Game this card is in the face-up expansion stack, not
  // a draw stack (e.g. 2 Merchant Guilds / 2 Hedge Taverns / 2 Universities).
  faceUp?: boolean;
}

// An event card's face (name and rules text) and where it goes once resolved.
export interface RivalsEventDef {
  name: string;
  text: string;
  // Goes back under the top `returnUnderTop` cards of the event stack
  // instead of to its bottom (Barbarian Attack, Insurrection: 4).
  returnUnderTop?: number;
}

export interface RivalsSetupContext {
  // In turn order: the starting player first.
  players: readonly [PlayerId, PlayerId];
  duel: boolean;
  rng: number;
}

// One Theme Set (or the Basic Set): its cards, decks, events and set-up.
export interface RivalsSetData {
  id: RivalsThemeSet;
  // "Era of Gold" (labels) and "The Era of Gold" (headings).
  name: string;
  fullName: string;
  book: 'base' | 'ageOfDarkness' | 'ageOfEnlightenment';
  // Its cards exist: its Theme Game is offered and it can join the Duel.
  ready: boolean;
  // Card definitions this set introduces (ids are unique across sets; a
  // set's deck may list other sets' cards, e.g. a second Pirate Ship).
  cards: Record<string, RivalsCardDef>;
  // Draw-stack cards (with the face-up expansion stack's, `faceUp`).
  drawCards: readonly RivalsDeckCardEntry[];
  // Event cards with their half-moon flags, and their faces.
  events: readonly RivalsDeckCardEntry[];
  eventDefs: Record<string, RivalsEventDef>;
  // The Duel of the Princes: the event cards this set always adds (the
  // books' "cards that do not depict a half moon").
  duelEvents: readonly string[];
  // Event stack assembly: these cards (every copy) are shuffled into the
  // part above Yule (Barbarian Attack, Insurrection).
  eventStack?: { aboveYule?: readonly string[] };
  // The set's Theme Game (not for the Basic Set).
  themeGame?: { description: string; vp: number };
  // Extra set-up once the sets in play are known (sea area, Public
  // Feeling, …): edit the state, add pending decisions (they run after the
  // starting hands), draw from `ctx.rng` and return the new RNG state.
  setup?: (r: RivalsState, ctx: RivalsSetupContext) => [RivalsState, number];
  // Victory points the set awards outside the cards' own (sea missions, a
  // bonus tile, …), from the shared state.
  vp?: (r: RivalsState, playerId: PlayerId) => number;
  // Points other than VP (strength, commerce, skill, progress, sail,
  // cannon) the set's own per-player state adds to a principality's totals
  // (the Era of Explorers: its sea cards at their level). VP: `vp`.
  points?: (p: RivalsPrincipality, kind: Exclude<RivalsPointKind, 'vp'>) => number;
}

// Helper for set files: a decision to append in `setup`.
export type RivalsSetupDecision = RivalsPending;
