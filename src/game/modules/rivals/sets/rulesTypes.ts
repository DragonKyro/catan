import type {
  PlayerId,
  RivalsCardRef,
  RivalsChooseAction,
  RivalsLocation,
  RivalsLogEvent,
  RivalsPending,
  RivalsPlacedCard,
  RivalsPlayCardAction,
  RivalsPrincipality,
  RivalsResource,
  RivalsSetAction,
  RivalsThemeSet,
  RivalsTradeAction,
  RivalsUseCardAction,
} from '../../../types';
import type { RivalsGame } from '../state';
import type { RivalsCardDef } from './types';

// What a Theme Set's cards DO (the behaviour layer): each set's
// `sets/<set>/rules.ts` exports one `RivalsSetRules`, registered in
// `sets/rulesRegistry.ts`. Everything is keyed by card id (or event id, or
// decision handler), so the engine never names a set's card itself. Every
// function is pure: state in, state out; dice from `state.rngState` only.

// Playing or building a card: `before` = the state when the move came in;
// `state` = after the card left the hand / face-up stack (an action card:
// already on the discard pile; a placed card: paid and placed at
// `location`). Push extra log lines to `events` (after "played X").
export interface RivalsPlayContext {
  before: RivalsGame;
  state: RivalsGame;
  playerId: PlayerId;
  opponentId: PlayerId;
  action: RivalsPlayCardAction;
  def: RivalsCardDef;
  ref: RivalsCardRef;
  location?: RivalsLocation;
  events: RivalsLogEvent[];
}

export interface RivalsActionCardRules {
  // Why it can't be played now (on top of the card's `requires…` fields), or null.
  requirement?: (state: RivalsGame, playerId: PlayerId, def: RivalsCardDef) => string | null;
  // Played before rolling the dice (Brigitta, Reiner) — and only then.
  beforeRoll?: boolean;
  play: (ctx: RivalsPlayContext) => RivalsGame;
}

export interface RivalsBuildRules {
  requirement?: (state: RivalsGame, playerId: PlayerId, def: RivalsCardDef) => string | null;
  // Throw to refuse the move before anything is paid (bad parameters).
  validate?: (ctx: RivalsPlayContext) => void;
  // The card's "when built" effect (after it's paid and placed).
  onBuild?: (ctx: RivalsPlayContext) => RivalsGame;
}

export interface RivalsEventRules {
  // Resolve the revealed event card (the deck bookkeeping is done).
  resolve: (state: RivalsGame, rollerId: PlayerId, events: RivalsLogEvent[]) => RivalsGame;
  // The decision the event raises for one player — asked again when they
  // decline an immunity (Sebastian).
  decisionFor?: (state: RivalsGame, playerId: PlayerId) => RivalsPending | null;
}

// Answering a decision: `head` is still at the front of the queue (pop it
// with core's `popDecision`). Keyed by the pending kind ('sebastian') or,
// for a `{ kind: 'set' }` decision, its `handler`.
export interface RivalsDecisionRules {
  answer: (state: RivalsGame, head: RivalsPending, action: RivalsChooseAction, events: RivalsLogEvent[]) => RivalsGame;
}

// A placed card's ability (`rivalsUseCard`): `location` is in `hostId`'s
// principality (the user's own, or the opponent's for a foreign card).
export interface RivalsUseContext {
  state: RivalsGame;
  playerId: PlayerId;
  opponentId: PlayerId;
  hostId: PlayerId;
  location: RivalsLocation;
  placed: RivalsPlacedCard;
  def: RivalsCardDef;
  action: RivalsUseCardAction;
  events: RivalsLogEvent[];
}

export interface RivalsAbilityRules {
  // Phases it may be used in (default: the user's Action phase).
  phases?: ReadonlyArray<'main' | 'rollOrPlayKnight' | 'rivalsEndOfTurn'>;
  // Why it can't be used now, or null (the UI and the AI read this).
  usable?: (ctx: Omit<RivalsUseContext, 'action' | 'events'> & { ability?: string }) => string | null;
  use: (ctx: RivalsUseContext) => RivalsGame;
}

// Turn-flow hooks: every set's hook runs (registry order) wherever the
// engine reaches that point, so a card works in any game it's in. Hooks
// log through the `events` they're given (never `pushRivalsEvents`: the
// move's own log push would replace theirs).
export interface RivalsFlowHooks {
  // After production (the boosters included): Marketplace, sages' owls, …
  afterProduction?: (state: RivalsGame, die: number, events: RivalsLogEvent[]) => RivalsGame;
  // After a Brigand Attack resolved (before production).
  afterBrigandAttack?: (state: RivalsGame, events: RivalsLogEvent[]) => RivalsGame;
  // The Trade event's choice for the Trade Advantage holder: return a
  // decision (or null for none) to replace the plain one; undefined = no say.
  tradeEvent?: (state: RivalsGame, holderId: PlayerId) => RivalsPending | null | undefined;
  // A decision that lets `playerId` escape event `eventId` (Sebastian), or null.
  eventImmunity?: (state: RivalsGame, playerId: PlayerId, eventId: string) => RivalsPending | null;
  // Does a defence stop the attack card `def` (dice from the RNG)?
  defendAttack?: (state: RivalsGame, attackerId: PlayerId, victimId: PlayerId, def: RivalsCardDef) => [RivalsGame, boolean];
  // A card left `ownerId`'s principality (`byOpponentOrEvent`: to an attack or event).
  afterCardLost?: (state: RivalsGame, ownerId: PlayerId, placed: RivalsPlacedCard, byOpponentOrEvent: boolean) => RivalsGame;
  // A further requirement on any card (e.g. no attack cards while X lies), or null.
  cardRequirement?: (state: RivalsGame, playerId: PlayerId, def: RivalsCardDef) => string | null;
  // After a road / settlement / city was built (Triumph Card with the first city, …).
  afterCenterBuild?: (
    state: RivalsGame,
    playerId: PlayerId,
    kind: 'road' | 'settlement' | 'city',
    settlementIndex: number | undefined,
    events: RivalsLogEvent[],
  ) => RivalsGame;
  // After a trade in the Action phase (Master Merchants' Alliance, …).
  afterTrade?: (state: RivalsGame, playerId: PlayerId, action: RivalsTradeAction, events: RivalsLogEvent[]) => RivalsGame;
  // When `playerId`'s turn passes to the opponent / when a turn begins.
  onTurnEnd?: (state: RivalsGame, playerId: PlayerId, events: RivalsLogEvent[]) => RivalsGame;
  onTurnStart?: (state: RivalsGame, playerId: PlayerId, events: RivalsLogEvent[]) => RivalsGame;
  // Era of Intrigue: the price of playing / building a card (after any
  // discount; action cards start from nothing) — Michael the Master
  // Builder's gold for resources, the Master of the Brotherhood's tax. The
  // returned state is what paying it changes (only when the card is really
  // played); read-only callers (`rivalsCardCost`) ignore it.
  cardCost?: (
    state: RivalsGame,
    playerId: PlayerId,
    def: RivalsCardDef,
    cost: Partial<Record<RivalsResource, number>>,
  ) => [RivalsGame, Partial<Record<RivalsResource, number>>];
  // Era of Intrigue: `playerId` lost `count` hand cards to an opponent's
  // card or an event (Traitor, Fraternal Feuds…): the Pilgrimage Site.
  afterHandLoss?: (state: RivalsGame, playerId: PlayerId, count: number, events: RivalsLogEvent[]) => RivalsGame;
  // Era of Explorers: why a road / settlement / city can't be built there
  // (nothing goes on the Explorer Harbor's side), or null. `side` = the end
  // the road / settlement goes at.
  centerBuildIssue?: (
    state: RivalsGame,
    playerId: PlayerId,
    build: { kind: 'road' | 'settlement' | 'city'; side?: 'left' | 'right'; settlementIndex?: number },
  ) => string | null;
  // Era of Sages: once both dice are rolled, before they count — a set may
  // change the event die's result in `rivals.eventDie` (Grove of Justice).
  eventDie?: (state: RivalsGame, rollerId: PlayerId, events: RivalsLogEvent[]) => RivalsGame;
  // Era of Sages / Prosperity: a decision to ask before the roll resolves
  // (Grove of Vigilance, Mercenaries), or null. Asked again after every
  // answer until every set returns null: the answer calls index.ts's
  // `continueRivalsRoll`.
  rollInterrupt?: (state: RivalsGame) => RivalsPending | null;
  // Era of Prosperity: what a Brigand Attack leaves `playerId` (`after`,
  // from `before`) — a set may give part of the loss back (Mercenaries).
  brigandLoss?: (state: RivalsGame, playerId: PlayerId, before: RivalsPrincipality, after: RivalsPrincipality) => RivalsPrincipality;
  // Era of Prosperity: who to ask before a Brigand Attack that a card (not
  // the roll) brings about — the Court Astrologer, the Era of Explorers'
  // Forgotten Tribe — is resolved (the Mercenaries' star); [] = nobody. The
  // last answer resolves the attack (index.ts's `rivalsCardBrigandAttack`).
  brigandAsk?: (state: RivalsGame, causedBy: PlayerId) => RivalsPending[];
  // Era of Sages: a decision the victim answers before an attack card takes
  // effect (Grove of Peace), or null; the answer calls index.ts's
  // `resolveRivalsActionCard` (or not, when it stopped the card).
  attackInterrupt?: (state: RivalsGame, attackerId: PlayerId, victimId: PlayerId, def: RivalsCardDef, action: RivalsPlayCardAction) => RivalsPending | null;
}

export interface RivalsSetRules {
  set: RivalsThemeSet;
  actions?: Record<string, RivalsActionCardRules>;
  builds?: Record<string, RivalsBuildRules>;
  events?: Record<string, RivalsEventRules>;
  decisions?: Record<string, RivalsDecisionRules>;
  abilities?: Record<string, RivalsAbilityRules>;
  // `rivalsSetAction` moves of this set (keyed by `action`).
  setActions?: Record<string, (state: RivalsGame, action: RivalsSetAction, events: RivalsLogEvent[]) => RivalsGame>;
  hooks?: RivalsFlowHooks;
}
