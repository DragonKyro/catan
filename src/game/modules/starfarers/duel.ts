import type {
  EndTurnAction,
  GamePhase,
  GameState,
  PlayerId,
  RollDiceAction,
  SfdBuildAction,
  SfdChoice,
  SfdChooseAction,
  SfdFlight,
  SfdFlightAction,
  SfdGood,
  SfdMissionCard,
  SfdModuleId,
  SfdModuleTradeAction,
  SfdPathCard,
  SfdPirateAction,
  SfdPirateDamage,
  SfdResource,
  SfdSectorCard,
  SfdStarship,
  SfdTradeAction,
  SfdTradeOffer,
  StarfarersDuelState,
} from '../../types';
import { SFD_RESOURCES } from '../../types';
import { currentPlayerId } from '../../helpers';
import { rngInt, shuffle } from '../../rng';
import {
  SFD_COSTS,
  SFD_DIE_FACES,
  SFD_FLIGHT_ACTIONS,
  SFD_HANGAR_SLOTS,
  SFD_MAX_BOOSTERS,
  SFD_MAX_CANNONS,
  SFD_MAX_TECH,
  SFD_MISSIONS_FACE_UP,
  SFD_MODULE_NAMES,
  SFD_MODULE_NUMBERS,
  SFD_MODULE_ORDER,
  SFD_PIRATE_TOLL,
  SFD_SECTOR_COUNT,
  SFD_SECTOR_SIZE,
  SFD_SENSOR_CARDS,
  SFD_TRADE_MODULE_PRICE,
  SFD_TRADE_MODULE_USES,
} from './duelData';
import {
  isStarfarersDuel,
  patchStarfarersDuel,
  pushStarfarersDuelEvents,
  refreshSfdSpecialCards,
  sfdBoosterPower,
  sfdCannonPower,
  sfdStorageCapacity,
  type StarfarersDuelGame,
} from './state';

// Catan: Starfarers Duel (the 2-player starship game, `docs/catan starfarers
// duel.pdf`, pages cited as p. N). Its own state (`state.starfarersDuel`) and
// handlers; the Starfarers module routes rollDice / endTurn here for a Duel
// game and wires the `sfd*` actions.
//
// A turn (p. 4): roll the orange die → production for both players → the
// Flight phase (choose a sector; your opponent — here the engine — reveals its
// cards one by one; act on them, deal with pirates) → the Trade and Build
// phase ('main') → endTurn. The game ends as soon as the player whose turn it
// is has 10 VP (p. 11) — the engine's win check after every action.
//
// Decisions are `starfarersDuel.choice` (phase 'sfdChoice'); while one is open
// `currentPlayerIndex` is the player who owes it (the opponent picks their own
// producing colony), `turnHolderIndex` the player whose turn it is.

type Game = StarfarersDuelGame;
type DuelEvent = { playerId: PlayerId; text: string };
type Cost = Partial<Record<SfdGood | 'astro', number>>;

const GOOD_LABEL: Record<SfdGood, string> = {
  ore: 'ore',
  fuel: 'fuel',
  carbon: 'carbon',
  food: 'food',
  goods: 'trade goods',
  tech: 'tech',
};

// ---------------------------------------------------------------------------
// Read helpers (engine, AI and UI)
// ---------------------------------------------------------------------------

// The orange and blue dice (faces: see SFD_DIE_FACES), from the seeded RNG.
export function sfdRollDie(rng: number): [number, number] {
  const [i, next] = rngInt(rng, SFD_DIE_FACES.length);
  return [SFD_DIE_FACES[i]!, next];
}

export function sfdOpponentOf(state: GameState, playerId: PlayerId): PlayerId {
  return state.playerOrder.find((id) => id !== playerId)!;
}

// The player whose turn it is (also while the opponent answers a choice).
export function sfdTurnPlayer(state: GameState): PlayerId {
  return state.playerOrder[state.turnHolderIndex ?? state.currentPlayerIndex]!;
}

// The orange-die numbers a Production / Science module produces on (p. 5).
export function sfdModuleNumbers(ship: SfdStarship, module: 'production' | 'science'): readonly number[] {
  const level = ship.modules[module];
  if (level === 0) return [];
  const table = SFD_MODULE_NUMBERS[module];
  return level === 2 ? table.level2 : table[ship.symbol];
}

export function sfdFlightActions(ship: SfdStarship): number {
  return SFD_FLIGHT_ACTIONS[ship.modules.command];
}

export function sfdSensorCards(ship: SfdStarship): number {
  return SFD_SENSOR_CARDS[ship.modules.sensor];
}

export function sfdTradeModuleUses(ship: SfdStarship): number {
  return SFD_TRADE_MODULE_USES[ship.modules.trade];
}

// Flight speed = base speed (booster power) + the orange die (p. 5).
export function sfdFlightSpeed(ship: SfdStarship, orangeDie: number): number {
  return sfdBoosterPower(ship) + orangeDie;
}

export function sfdGoodCount(ship: SfdStarship, good: SfdGood): number {
  return good === 'tech' ? ship.tech : ship.dials[good];
}

// Free room on a dial: cargo bays hold the storage capacity, the lab 4 tech.
export function sfdGoodRoom(ship: SfdStarship, good: SfdGood): number {
  const cap = good === 'tech' ? SFD_MAX_TECH : sfdStorageCapacity(ship);
  return Math.max(0, cap - sfdGoodCount(ship, good));
}

export function sfdCanPay(ship: SfdStarship, cost: Cost): boolean {
  if ((cost.astro ?? 0) > ship.astro) return false;
  if ((cost.tech ?? 0) > ship.tech) return false;
  return SFD_RESOURCES.every((r) => (cost[r] ?? 0) <= ship.dials[r]);
}

// Which goods an offer trades, and whether it allows this trade (p. 6).
export function sfdOfferGoods(offer: SfdTradeOffer): SfdGood[] {
  return offer.good === 'anyResource' ? [...SFD_RESOURCES] : [offer.good];
}

export function sfdOfferAllows(offer: SfdTradeOffer, direction: 'buy' | 'sell', good: SfdGood): boolean {
  if (offer.direction !== 'both' && offer.direction !== direction) return false;
  return offer.good === 'anyResource' ? good !== 'tech' : offer.good === good;
}

export function sfdCanAffordMission(ship: SfdStarship, m: SfdMissionCard): boolean {
  return sfdCanPay(ship, m.cost);
}

// The missions you may complete at the current target planet this flight:
// face up, for this planet, and not turned over during this flight for the
// planet you just served (p. 8).
export function sfdMissionsHere(state: Game): SfdMissionCard[] {
  const fl = state.starfarersDuel.flight;
  const card = fl?.currentCard;
  if (!fl || !card || card.kind !== 'targetPlanet') return [];
  return state.starfarersDuel.missionsFaceUp.filter(
    (m) => m.planetName === card.name && !fl.blockedMissions.includes(m.id),
  );
}

// The colonies that may produce on this roll (only one of them produces, p. 5):
// their resources that still have room.
export function sfdColonyOptions(ship: SfdStarship, die: number): SfdResource[] {
  const cap = sfdStorageCapacity(ship);
  return SFD_RESOURCES.filter(
    (r) => ship.dials[r] < cap && ship.colonies.some((c) => c.die === die && c.resource === r),
  );
}

// What a pirate's damage can hit (p. 9): a level 1 or a level 2 booster /
// cannon (a level 2 becomes a level 1), or any active module (a level 2 is
// removed, exposing its level 1; a level 1 is turned face down).
export interface SfdDamageOption {
  level?: 1 | 2;
  moduleId?: SfdModuleId;
}

export function sfdDamageOptions(ship: SfdStarship, part: SfdPirateDamage): SfdDamageOption[] {
  if (part === 'module') return SFD_MODULE_ORDER.filter((m) => ship.modules[m] > 0).map((moduleId) => ({ moduleId }));
  const parts = part === 'booster' ? ship.boosters : ship.cannons;
  const out: SfdDamageOption[] = [];
  if (parts.includes(1)) out.push({ level: 1 });
  if (parts.includes(2)) out.push({ level: 2 });
  return out;
}

// Can the trade continue on the current flight card (an outpost's 1x / 2x)?
export function sfdFlightTradeUsesLeft(fl: SfdFlight): number {
  const offer = fl.currentCard?.trade;
  if (!offer) return 0;
  return offer.uses === undefined ? Infinity : Math.max(0, offer.uses - fl.tradeUses);
}

// ---------------------------------------------------------------------------
// State helpers
// ---------------------------------------------------------------------------

function requireDuel(state: GameState): Game {
  if (!isStarfarersDuel(state)) throw new Error('Not a Starfarers Duel game');
  return state;
}

function shipOf(state: Game, pid: PlayerId): SfdStarship {
  const ship = state.starfarersDuel.starships[pid];
  if (!ship) throw new Error(`No starship for ${pid}`);
  return ship;
}

function withShip(sfd: StarfarersDuelState, pid: PlayerId, ship: SfdStarship): StarfarersDuelState {
  return { ...sfd, starships: { ...sfd.starships, [pid]: ship } };
}

function addGood(ship: SfdStarship, good: SfdGood, n: number): SfdStarship {
  if (good === 'tech') return { ...ship, tech: Math.max(0, Math.min(SFD_MAX_TECH, ship.tech + n)) };
  const cap = sfdStorageCapacity(ship);
  return { ...ship, dials: { ...ship.dials, [good]: Math.max(0, Math.min(cap, ship.dials[good] + n)) } };
}

function payCost(ship: SfdStarship, cost: Cost): SfdStarship {
  if (!sfdCanPay(ship, cost)) throw new Error('You cannot pay for that');
  const dials = { ...ship.dials };
  for (const r of SFD_RESOURCES) dials[r] -= cost[r] ?? 0;
  return { ...ship, dials, tech: ship.tech - (cost.tech ?? 0), astro: ship.astro - (cost.astro ?? 0) };
}

function setParts(ship: SfdStarship, key: 'boosters' | 'cannons', parts: Array<1 | 2>): SfdStarship {
  return key === 'boosters' ? { ...ship, boosters: parts } : { ...ship, cannons: parts };
}

// Extra resources may not be stored (p. 5): after storage shrinks.
function clampToStorage(ship: SfdStarship): SfdStarship {
  const cap = sfdStorageCapacity(ship);
  const dials = { ...ship.dials };
  for (const r of SFD_RESOURCES) dials[r] = Math.min(cap, dials[r]);
  return { ...ship, dials };
}

function refreshSpecial(state: Game): Game {
  return patchStarfarersDuel(state, (sfd) => refreshSfdSpecialCards(sfd, state.playerOrder));
}

// Log lines: every line one action produces goes into one `lastEvents` batch
// (logStore reads the batch when its seq changes), opened by `batched`.
function events(state: Game, list: DuelEvent[]): Game {
  if (list.length === 0) return state;
  const cur = state.starfarersDuel.lastEvents;
  if (!cur) return pushStarfarersDuelEvents(state, list);
  return patchStarfarersDuel(state, (sfd) => ({ ...sfd, lastEvents: { seq: cur.seq, events: [...cur.events, ...list] } }));
}

function batched<A>(fn: (state: Game, action: A) => GameState): (state: GameState, action: A) => GameState {
  return (state, action) => {
    const game = requireDuel(state);
    const before = game.starfarersDuel.lastEvents;
    const seq = (before?.seq ?? 0) + 1;
    const after = fn({ ...game, starfarersDuel: { ...game.starfarersDuel, lastEvents: { seq, events: [] } } }, action);
    if (!isStarfarersDuel(after)) return after;
    const batch = after.starfarersDuel.lastEvents;
    if (batch?.seq !== seq || batch.events.length > 0) return after;
    // Nothing to log: leave the previous batch in place.
    const { lastEvents: _empty, ...rest } = after.starfarersDuel;
    return { ...after, starfarersDuel: before ? { ...rest, lastEvents: before } : rest };
  };
}

function holderIndex(state: GameState): number {
  return state.turnHolderIndex ?? state.currentPlayerIndex;
}

function openChoice(state: Game, choice: SfdChoice): Game {
  const idx = state.playerOrder.indexOf(choice.playerId);
  return patchStarfarersDuel({ ...state, phase: 'sfdChoice', currentPlayerIndex: idx }, (sfd) => ({ ...sfd, choice }));
}

function closeChoice(state: Game, phase: GamePhase): Game {
  return patchStarfarersDuel({ ...state, phase, currentPlayerIndex: holderIndex(state) }, (sfd) => ({
    ...sfd,
    choice: undefined,
  }));
}

function describeCard(card: SfdSectorCard): string {
  switch (card.kind) {
    case 'colonyPlanet':
      return `the colony planet ${card.name} (${card.die}: ${GOOD_LABEL[card.resource!]})`;
    case 'tradePlanet':
      return `the trade planet ${card.name}`;
    case 'outpost':
      return `the ${card.name}`;
    case 'targetPlanet':
      return `the target planet ${card.name}`;
    case 'asteroid':
      return 'an asteroid field';
    case 'pirate':
      return `a pirate (${card.pirateCannons ?? 0} cannons)`;
  }
}

function moduleList(mods: readonly SfdModuleId[]): string {
  return mods.map((m) => SFD_MODULE_NAMES[m]).join(' and ');
}

// ---------------------------------------------------------------------------
// Set-up (p. 2): each player secretly chooses two modules to start active.
// ---------------------------------------------------------------------------

function chooseStartingModules(state: Game, pid: PlayerId, mods: SfdModuleId[] | undefined): GameState {
  if (
    !mods ||
    mods.length !== 2 ||
    mods[0] === mods[1] ||
    !mods.every((m) => SFD_MODULE_ORDER.includes(m))
  ) {
    throw new Error('Choose two different modules to start active');
  }
  const picks = { ...(state.starfarersDuel.setupPicks ?? {}), [pid]: [...mods] };
  const waiting = state.playerOrder.find((id) => !picks[id]);
  if (waiting) {
    return patchStarfarersDuel(
      { ...state, currentPlayerIndex: state.playerOrder.indexOf(waiting), turnHolderIndex: 0 },
      (sfd) => ({ ...sfd, setupPicks: picks, choice: { kind: 'startingModules', playerId: waiting } }),
    );
  }
  // Both have chosen: the modules are turned active side up together.
  let sfd: StarfarersDuelState = { ...state.starfarersDuel, setupPicks: undefined, choice: undefined };
  const lines: DuelEvent[] = [];
  for (const id of state.playerOrder) {
    const ship = sfd.starships[id]!;
    const modules = { ...ship.modules };
    for (const m of picks[id]!) modules[m] = 1;
    sfd = withShip(sfd, id, { ...ship, modules });
    lines.push({ playerId: id, text: `starts with the ${moduleList(picks[id]!)} active` });
  }
  return events({ ...state, starfarersDuel: sfd, phase: 'rollOrPlayKnight', currentPlayerIndex: 0, turnHolderIndex: 0 }, lines);
}

// ---------------------------------------------------------------------------
// Start of turn + Production phase (p. 5)
// ---------------------------------------------------------------------------

function sfdRollDiceImpl(state: StarfarersDuelGame, action: RollDiceAction): GameState {
  if (state.phase !== 'rollOrPlayKnight') throw new Error(`Cannot roll dice in phase ${state.phase}`);
  if (action.playerId !== currentPlayerId(state)) throw new Error('Not your turn');

  // The action's dice are ignored: the orange die comes from the seeded RNG.
  const [die, rng] = sfdRollDie(state.rngState);
  const active = action.playerId;
  const order = [active, sfdOpponentOf(state, active)];
  const lines: DuelEvent[] = [
    {
      playerId: active,
      text: `rolled ${die} on the orange die (flight speed ${sfdFlightSpeed(shipOf(state, active), die)})`,
    },
  ];

  let sfd: StarfarersDuelState = {
    ...state.starfarersDuel,
    orangeDie: die,
    flight: undefined,
    tradeStationsVisitedThisTurn: [],
    tradeVisit: undefined,
    tradeModuleUses: 0,
  };
  const queue: PlayerId[] = [];
  for (const pid of order) {
    let ship = sfd.starships[pid]!;
    // Production module: 1 trade good; Science module: 1 tech (p. 5).
    if (sfdModuleNumbers(ship, 'production').includes(die) && sfdGoodRoom(ship, 'goods') > 0) {
      ship = addGood(ship, 'goods', 1);
      lines.push({ playerId: pid, text: 'produced 1 trade good (Production module)' });
    }
    if (sfdModuleNumbers(ship, 'science').includes(die) && sfdGoodRoom(ship, 'tech') > 0) {
      ship = addGood(ship, 'tech', 1);
      lines.push({ playerId: pid, text: 'gained 1 tech (Science module)' });
    }
    // Colonies: only one of yours produces; choose when they'd differ (p. 5).
    const options = sfdColonyOptions(ship, die);
    if (options.length === 1) {
      ship = addGood(ship, options[0]!, 1);
      lines.push({ playerId: pid, text: `produced 1 ${GOOD_LABEL[options[0]!]}` });
    } else if (options.length > 1) {
      queue.push(pid);
    }
    sfd = withShip(sfd, pid, ship);
  }

  const next = events(
    {
      ...state,
      rngState: rng,
      hasRolledThisTurn: true,
      lastRoll: { dice: [die, 1], total: die, player: active },
      turnHolderIndex: state.currentPlayerIndex,
      starfarersDuel: sfd,
    },
    lines,
  );
  return continueProduction(next, queue);
}

function continueProduction(state: Game, queue: PlayerId[]): Game {
  const die = state.starfarersDuel.orangeDie ?? 0;
  for (let i = 0; i < queue.length; i++) {
    const pid = queue[i]!;
    const options = sfdColonyOptions(shipOf(state, pid), die);
    if (options.length > 1) {
      return openChoice(state, { kind: 'production', playerId: pid, options, queue: queue.slice(i + 1) });
    }
  }
  return closeChoice(state, 'sfdChooseSector');
}

// ---------------------------------------------------------------------------
// Flight phase (pp. 5-9)
// ---------------------------------------------------------------------------

function newFlight(sectorIndex: number, speed: number, actions: number): SfdFlight {
  return {
    sectorIndex,
    speed,
    speedLeft: speed,
    revealed: 0,
    actionsLeft: actions,
    path: [],
    revealedCards: [],
    currentCard: null,
    tradeUses: 0,
    scanned: false,
    blockedMissions: [],
  };
}

function setFlight(state: Game, flight: SfdFlight, phase: GamePhase = state.phase): Game {
  return patchStarfarersDuel({ ...state, phase }, (sfd) => ({ ...sfd, flight }));
}

function withPath(fl: SfdFlight, path: SfdPathCard[]): SfdFlight {
  return { ...fl, path, revealedCards: path.map((p) => p.card) };
}

function chooseSector(state: Game, action: SfdFlightAction): GameState {
  if (state.phase !== 'sfdChooseSector') throw new Error('Choose a sector at the start of your Flight phase');
  const idx = action.sectorIndex;
  if (idx === undefined || !Number.isInteger(idx) || idx < 0 || idx >= SFD_SECTOR_COUNT) {
    throw new Error('Choose one of the four sectors (0-3)');
  }
  const ship = shipOf(state, action.playerId);
  const speed = sfdFlightSpeed(ship, state.starfarersDuel.orangeDie ?? 0);
  let next = setFlight(state, newFlight(idx, speed, sfdFlightActions(ship)), 'sfdFlight');
  next = events(next, [{ playerId: action.playerId, text: `flies into sector ${idx + 1} (speed ${speed})` }]);
  // With a Sensor module the first card waits, so you may scan the stack first.
  if (sfdSensorCards(ship) > 0 && next.starfarersDuel.sectors[idx]!.length > 0) return next;
  return revealNext(next);
}

// Your opponent reveals the next card of the sector stack (p. 5).
function revealNext(state: Game): GameState {
  const sfd = state.starfarersDuel;
  const fl = sfd.flight!;
  const stack = sfd.sectors[fl.sectorIndex]!;
  if (fl.revealed >= fl.speed || stack.length === 0) return endSfdFlight(state);
  const [card, ...rest] = stack as [SfdSectorCard, ...SfdSectorCard[]];
  const sectors = sfd.sectors.map((s, i) => (i === fl.sectorIndex ? rest : s)) as StarfarersDuelState['sectors'];
  const base: SfdFlight = {
    ...fl,
    revealed: fl.revealed + 1,
    speedLeft: fl.speed - fl.revealed - 1,
    tradeUses: 0,
    currentAction: undefined,
  };
  const pid = sfdTurnPlayer(state);
  if (card.kind === 'pirate') {
    // Kept secret until you answer (p. 8).
    const next = patchStarfarersDuel({ ...state, phase: 'sfdPirate' }, (cur) => ({
      ...cur,
      sectors,
      flight: { ...base, currentCard: null, pendingPirate: card },
    }));
    return events(next, [{ playerId: pid, text: 'meets a pirate demanding 3 astro' }]);
  }
  const flight: SfdFlight = {
    ...withPath(base, [...fl.path, { card, acted: false, fromReserve: false }]),
    currentCard: card,
    // No action may be taken on an asteroid field (p. 7).
    currentAction: card.kind === 'asteroid' ? 'done' : undefined,
  };
  const next = patchStarfarersDuel({ ...state, phase: 'sfdFlight' }, (cur) => ({ ...cur, sectors, flight }));
  return maybeEndFlight(events(next, [{ playerId: pid, text: `discovers ${describeCard(card)}` }]));
}

// The flight ends by itself when nothing more can happen (p. 6): all actions
// used (unless a trade on this card may go on), or the last card revealed and
// done with.
function maybeEndFlight(state: Game): GameState {
  if (state.phase !== 'sfdFlight') return state;
  const fl = state.starfarersDuel.flight;
  if (!fl) return state;
  const tradeOpen = fl.currentAction === 'trade' && sfdFlightTradeUsesLeft(fl) > 0;
  if (fl.actionsLeft <= 0 && !tradeOpen) return endSfdFlight(state);
  const noMoreCards = fl.revealed >= fl.speed || state.starfarersDuel.sectors[fl.sectorIndex]!.length === 0;
  if (noMoreCards && fl.currentAction === 'done') return endSfdFlight(state);
  return state;
}

// The flight path goes back into its sector stack with the cards left there,
// topped up to 9 from the reserve deck, and is shuffled (pp. 6, 11).
function endSfdFlight(state: Game): Game {
  const sfd = state.starfarersDuel;
  const fl = sfd.flight;
  if (!fl) return { ...state, phase: 'main' };
  let reserveDeck = sfd.reserveDeck;
  let cards = [...sfd.sectors[fl.sectorIndex]!, ...fl.path.map((p) => p.card)];
  // ASSUMPTION: once the reserve deck is empty, a stack simply stays short.
  while (cards.length < SFD_SECTOR_SIZE && reserveDeck.length > 0) {
    cards = [...cards, reserveDeck[0]!];
    reserveDeck = reserveDeck.slice(1);
  }
  const [shuffled, rng] = shuffle(state.rngState, cards);
  const sectors = sfd.sectors.map((s, i) => (i === fl.sectorIndex ? shuffled : s)) as StarfarersDuelState['sectors'];
  return {
    ...state,
    rngState: rng,
    phase: 'main',
    currentPlayerIndex: holderIndex(state),
    starfarersDuel: { ...sfd, sectors, reserveDeck, flight: undefined },
  };
}

// A card leaves the flight path for a player's area: the top card of the
// reserve deck takes its place, rotated when that was an action (p. 7).
function replaceCurrentCard(sfd: StarfarersDuelState, fl: SfdFlight, acted: boolean): [StarfarersDuelState, SfdFlight] {
  const path = fl.path.slice(0, -1);
  const [top, ...reserve] = sfd.reserveDeck;
  const newPath = top ? [...path, { card: top, acted, fromReserve: true }] : path;
  return [
    { ...sfd, reserveDeck: top ? reserve : sfd.reserveDeck },
    { ...withPath(fl, newPath), currentCard: top ?? null, currentAction: 'done' },
  ];
}

function markCurrentActed(fl: SfdFlight): SfdPathCard[] {
  return fl.path.map((p, i) => (i === fl.path.length - 1 ? { ...p, acted: true } : p));
}

function requireCard(fl: SfdFlight): SfdSectorCard {
  if (fl.pendingPirate) throw new Error('Answer the pirate first');
  if (!fl.currentCard) throw new Error('No card to act on');
  return fl.currentCard;
}

function requireNewAction(fl: SfdFlight): void {
  if (fl.currentAction !== undefined) throw new Error('You already moved on from or used this card');
  if (fl.actionsLeft <= 0) throw new Error('No flight actions left');
}

function sfdFlightImpl(state: GameState, action: SfdFlightAction): GameState {
  const game = requireDuel(state);
  if (action.playerId !== currentPlayerId(game)) throw new Error('Not your turn');
  if (action.step === 'chooseSector') return chooseSector(game, action);
  if (game.phase !== 'sfdFlight') throw new Error('Not in the Flight phase');
  const fl = game.starfarersDuel.flight;
  if (!fl) throw new Error('No active flight');
  const pid = action.playerId;
  const ship = shipOf(game, pid);

  switch (action.step) {
    case 'endFlight':
      if (fl.pendingPirate) throw new Error('Answer the pirate first');
      return events(endSfdFlight(game), [{ playerId: pid, text: 'ends the flight' }]);

    case 'nextCard': {
      if (fl.pendingPirate) throw new Error('Answer the pirate first');
      if (fl.actionsLeft <= 0) return endSfdFlight(game);
      // Moving on: no action on that card this turn (p. 5).
      return revealNext(setFlight(game, { ...fl, currentAction: fl.currentCard ? 'done' : fl.currentAction }));
    }

    case 'scan': {
      if (fl.pendingPirate) throw new Error('Answer the pirate first');
      const n = sfdSensorCards(ship);
      if (n <= 0) throw new Error('You need an active Sensor module');
      if (fl.scanned) throw new Error('The Sensor module was already used this flight');
      const stack = game.starfarersDuel.sectors[fl.sectorIndex]!;
      if (stack.length === 0) throw new Error('The sector stack is empty');
      const scanned = setFlight(game, { ...fl, scanned: true });
      return events(openChoice(scanned, { kind: 'sensor', playerId: pid, cards: stack.slice(0, n) }), [
        { playerId: pid, text: `scans the top ${Math.min(n, stack.length)} cards of sector ${fl.sectorIndex + 1}` },
      ]);
    }

    case 'colonize': {
      const card = requireCard(fl);
      requireNewAction(fl);
      if (card.kind !== 'colonyPlanet' || card.die === undefined || !card.resource) {
        throw new Error('A colony needs a planet with the production icon');
      }
      if (ship.hangar.colonyShips <= 0) throw new Error('You need a colony ship in your hangar');
      const colonist: SfdStarship = {
        ...ship,
        hangar: { ...ship.hangar, colonyShips: ship.hangar.colonyShips - 1 },
        colonies: [...ship.colonies, { id: card.id, name: card.name, die: card.die, resource: card.resource }],
      };
      const [sfd, flight] = replaceCurrentCard(withShip(game.starfarersDuel, pid, colonist), fl, true);
      const next = { ...game, starfarersDuel: { ...sfd, flight: { ...flight, actionsLeft: fl.actionsLeft - 1 } } };
      return maybeEndFlight(events(next, [{ playerId: pid, text: `founds a colony on ${card.name} (+1 VP)` }]));
    }

    case 'establishStation': {
      const card = requireCard(fl);
      requireNewAction(fl);
      if ((card.kind !== 'tradePlanet' && card.kind !== 'outpost') || !card.station) {
        throw new Error('A trade station needs a planet or outpost with the trade-station icon');
      }
      if (ship.hangar.tradeShips <= 0) throw new Error('You need a trade ship in your hangar');
      const trader: SfdStarship = {
        ...ship,
        hangar: { ...ship.hangar, tradeShips: ship.hangar.tradeShips - 1 },
        tradeStations: [...ship.tradeStations, card],
        friendshipIcons: ship.friendshipIcons + 1,
      };
      const [sfd, flight] = replaceCurrentCard(withShip(game.starfarersDuel, pid, trader), fl, true);
      const next = refreshSpecial({
        ...game,
        starfarersDuel: { ...sfd, flight: { ...flight, actionsLeft: fl.actionsLeft - 1 } },
      });
      return maybeEndFlight(events(next, [{ playerId: pid, text: `establishes a trade station at ${card.name} (+1 friendship)` }]));
    }

    case 'buyResource':
    case 'sellResource': {
      const card = requireCard(fl);
      const offer = card.trade;
      if (!offer || (card.kind !== 'tradePlanet' && card.kind !== 'outpost')) {
        throw new Error('You can only trade at trade planets and outposts');
      }
      const direction = action.step === 'buyResource' ? 'buy' : 'sell';
      const good = action.resource ?? (offer.good === 'anyResource' ? undefined : offer.good);
      if (!good) throw new Error('Choose what to trade');
      const count = action.count ?? 1;
      // Buying and selling there is one action, however many you trade (p. 6).
      let actionsLeft = fl.actionsLeft;
      let path = fl.path;
      if (fl.currentAction === undefined) {
        requireNewAction(fl);
        actionsLeft -= 1;
        path = markCurrentActed(fl);
      } else if (fl.currentAction !== 'trade') {
        throw new Error('You already moved on from or used this card');
      }
      const traded = applyTrade(ship, offer, direction, good, count, fl.tradeUses);
      const flight: SfdFlight = {
        ...withPath(fl, path),
        actionsLeft,
        currentAction: 'trade',
        tradeUses: fl.tradeUses + count,
      };
      const next = setFlight({ ...game, starfarersDuel: withShip(game.starfarersDuel, pid, traded) }, flight);
      return maybeEndFlight(events(next, [{ playerId: pid, text: tradeText(direction, good, count, offer.price, card.name) }]));
    }

    case 'completeMission': {
      const card = requireCard(fl);
      if (card.kind !== 'targetPlanet') throw new Error('Missions are completed at their target planet');
      if (fl.currentAction !== undefined && fl.currentAction !== 'mission') {
        throw new Error('You already moved on from this card');
      }
      if (fl.actionsLeft <= 0) throw new Error('No flight actions left');
      const here = sfdMissionsHere(game);
      const mission = action.missionId
        ? here.find((m) => m.id === action.missionId)
        : here.find((m) => sfdCanAffordMission(ship, m));
      if (!mission) throw new Error(`No mission for ${card.name} you may complete now`);
      return completeMission(game, pid, fl, mission);
    }
  }
  throw new Error('Unknown flight step');
}

function tradeText(direction: 'buy' | 'sell', good: SfdGood, count: number, price: number, where: string): string {
  return `${direction === 'buy' ? 'buys' : 'sells'} ${count} ${GOOD_LABEL[good]} for ${count * price} astro at ${where}`;
}

// Buy or sell `count` units under an offer (p. 6 flights, p. 9 trade stations).
function applyTrade(
  ship: SfdStarship,
  offer: SfdTradeOffer,
  direction: 'buy' | 'sell',
  good: SfdGood,
  count: number,
  usedSoFar: number,
): SfdStarship {
  if (!Number.isInteger(count) || count < 1) throw new Error('Trade at least one unit');
  if (!sfdOfferAllows(offer, direction, good)) throw new Error(`This trade doesn't ${direction} ${GOOD_LABEL[good]}`);
  if (offer.uses !== undefined && usedSoFar + count > offer.uses) {
    throw new Error(`This trade may be used only ${offer.uses}x`);
  }
  if (direction === 'buy') {
    if (ship.astro < offer.price * count) throw new Error('Not enough astro');
    if (sfdGoodRoom(ship, good) < count) throw new Error('No room to store that');
    return { ...addGood(ship, good, count), astro: ship.astro - offer.price * count };
  }
  if (sfdGoodCount(ship, good) < count) throw new Error(`You don't have ${count} ${GOOD_LABEL[good]}`);
  return { ...addGood(ship, good, -count), astro: ship.astro + offer.price * count };
}

// Complete a mission at its target planet (pp. 7-8).
function completeMission(state: Game, pid: PlayerId, fl: SfdFlight, mission: SfdMissionCard): GameState {
  const ship = shipOf(state, pid);
  if (!sfdCanAffordMission(ship, mission)) throw new Error(`You can't meet mission ${mission.number}'s requirements`);
  let done = payCost(ship, mission.cost);
  // One-time rewards (resources beyond storage may not be stored).
  done = { ...done, astro: done.astro + mission.rewardAstro };
  for (const r of SFD_RESOURCES) done = addGood(done, r, mission.rewardResources?.[r] ?? 0);
  done = addGood(done, 'tech', mission.rewardTech ?? 0);
  // Ongoing rewards: the card stays in your play area.
  done = {
    ...done,
    missions: [...done.missions, mission],
    missionVp: done.missionVp + mission.vpIcon,
    friendshipIcons: done.friendshipIcons + mission.friendshipIcon,
    fameIcons: done.fameIcons + mission.fameIcon,
  };
  // Turn over a new mission so 3 are available; one for the same planet may
  // not be completed in this Flight phase (p. 8).
  const sfd = state.starfarersDuel;
  const [replacement, ...deck] = sfd.missionDeck;
  const missionsFaceUp = sfd.missionsFaceUp.filter((m) => m.id !== mission.id);
  if (replacement && missionsFaceUp.length < SFD_MISSIONS_FACE_UP) missionsFaceUp.push(replacement);
  const blocked =
    replacement && replacement.planetName === mission.planetName ? [...fl.blockedMissions, replacement.id] : fl.blockedMissions;
  const flight: SfdFlight = {
    ...withPath(fl, markCurrentActed(fl)),
    actionsLeft: fl.actionsLeft - 1,
    currentAction: 'mission',
    blockedMissions: blocked,
  };
  const next = refreshSpecial({
    ...state,
    starfarersDuel: {
      ...withShip(sfd, pid, done),
      missionsFaceUp,
      missionDeck: replacement ? deck : sfd.missionDeck,
      flight,
    },
  });
  const rewards = [
    mission.vpIcon ? `+${mission.vpIcon} VP` : '',
    mission.friendshipIcon ? `+${mission.friendshipIcon} friendship` : '',
    mission.fameIcon ? `+${mission.fameIcon} fame` : '',
    mission.rewardAstro ? `+${mission.rewardAstro} astro` : '',
  ].filter(Boolean);
  return maybeEndFlight(
    events(next, [{ playerId: pid, text: `completes mission ${mission.number} at ${mission.planetName} (${rewards.join(', ')})` }]),
  );
}

// ---------------------------------------------------------------------------
// Pirates (pp. 8-9)
// ---------------------------------------------------------------------------

function sfdPirateImpl(state: GameState, action: SfdPirateAction): GameState {
  const game = requireDuel(state);
  const fl = game.starfarersDuel.flight;
  if (game.phase !== 'sfdPirate' || !fl?.pendingPirate) throw new Error('No pirate encounter active');
  if (action.playerId !== currentPlayerId(game)) throw new Error('Not your turn');
  const pid = action.playerId;
  const ship = shipOf(game, pid);
  const card = fl.pendingPirate;
  const path = [...fl.path, { card, acted: false, fromReserve: false }];

  if (action.decision === 'pay3Astro') {
    // Pay and continue; the pirate is placed face up in your flight path.
    if (ship.astro < SFD_PIRATE_TOLL) throw new Error('You need 3 astro to pay the pirate — you must fight');
    const paid = { ...ship, astro: ship.astro - SFD_PIRATE_TOLL };
    const flight: SfdFlight = {
      ...withPath(fl, path),
      pendingPirate: undefined,
      currentCard: card,
      currentAction: 'done',
    };
    const next = patchStarfarersDuel({ ...game, phase: 'sfdFlight' }, (sfd) => ({ ...withShip(sfd, pid, paid), flight }));
    return maybeEndFlight(events(next, [{ playerId: pid, text: `pays 3 astro to ${describeCard(card)}` }]));
  }
  if (action.decision !== 'fight') throw new Error('Pay 3 astro or fight the pirate');

  // Combat (p. 8): you roll the blue die first, then the pirate (your opponent).
  let rng = game.rngState;
  let roll: number;
  let pirateRoll: number;
  [roll, rng] = sfdRollDie(rng);
  [pirateRoll, rng] = sfdRollDie(rng);
  const cannons = sfdCannonPower(ship);
  const pirateCannons = card.pirateCannons ?? 0;
  const won = cannons + roll >= pirateCannons + pirateRoll;
  const lastCombat = { pirateName: card.name, pirateCannons, cannons, roll, pirateRoll, won };
  const fightText = `fights ${describeCard(card)}: ${cannons}+${roll} vs ${pirateCannons}+${pirateRoll}`;

  if (won) {
    // The pirate card goes to your play area (its fame icons count); the top
    // reserve card takes its place, not rotated, and allows no action (p. 9).
    const fame = card.fameReward ?? 0;
    const hero: SfdStarship = { ...ship, pirates: [...ship.pirates, card], fameIcons: ship.fameIcons + fame };
    const [top, ...reserve] = game.starfarersDuel.reserveDeck;
    const newPath = top ? [...fl.path, { card: top, acted: false, fromReserve: true }] : fl.path;
    const flight: SfdFlight = {
      ...withPath(fl, newPath),
      pendingPirate: undefined,
      currentCard: top ?? null,
      currentAction: 'done',
    };
    let next: Game = refreshSpecial({
      ...game,
      rngState: rng,
      phase: 'sfdFlight',
      starfarersDuel: {
        ...withShip(game.starfarersDuel, pid, hero),
        reserveDeck: top ? reserve : game.starfarersDuel.reserveDeck,
        flight,
        lastCombat,
      },
    });
    next = events(next, [{ playerId: pid, text: `${fightText} — wins (+${fame} fame)` }]);
    // One resource of your choice as a one-time reward.
    const room = SFD_RESOURCES.filter((r) => sfdGoodRoom(hero, r) > 0);
    if (room.length === 1) {
      next = patchStarfarersDuel(next, (sfd) => withShip(sfd, pid, addGood(hero, room[0]!, 1)));
      return maybeEndFlight(events(next, [{ playerId: pid, text: `takes 1 ${GOOD_LABEL[room[0]!]} as the reward` }]));
    }
    if (room.length > 1) return openChoice(next, { kind: 'pirateReward', playerId: pid });
    return maybeEndFlight(next);
  }

  // The pirate wins: the flight ends at once, the pirate stays in the flight
  // path, and you suffer what the card shows (p. 9).
  const lostFlight: SfdFlight = { ...withPath(fl, path), pendingPirate: undefined, currentCard: card, currentAction: 'done' };
  let next: Game = {
    ...game,
    rngState: rng,
    starfarersDuel: { ...game.starfarersDuel, flight: lostFlight, lastCombat },
  };
  next = events(endSfdFlight(next), [{ playerId: pid, text: `${fightText} — loses; the flight ends` }]);
  if (!card.damage) return next;
  const options = sfdDamageOptions(shipOf(next, pid), card.damage);
  if (options.length === 1) return applyDamage(next, pid, card.damage, options[0]!);
  if (options.length > 1) return openChoice(next, { kind: 'pirateDamage', playerId: pid, part: card.damage });
  return next;
}

function applyDamage(state: Game, pid: PlayerId, part: SfdPirateDamage, opt: SfdDamageOption): Game {
  const ship = shipOf(state, pid);
  let sfd = state.starfarersDuel;
  let damaged: SfdStarship;
  let text: string;
  if (part === 'module') {
    const m = opt.moduleId;
    if (!m || ship.modules[m] === 0) throw new Error('Choose an active module');
    const level = ship.modules[m];
    // A level 2 module goes back to the level 2 stack, exposing its level 1.
    damaged = clampToStorage({ ...ship, modules: { ...ship.modules, [m]: level === 2 ? 1 : 0 } });
    if (level === 2) sfd = { ...sfd, level2Available: { ...sfd.level2Available, [m]: true } };
    text = level === 2 ? `loses the level 2 ${SFD_MODULE_NAMES[m]}` : `loses the ${SFD_MODULE_NAMES[m]} (turned face down)`;
  } else {
    const key = part === 'booster' ? 'boosters' : 'cannons';
    const parts = [...ship[key]];
    const idx = opt.level === undefined ? -1 : parts.indexOf(opt.level);
    if (idx < 0) throw new Error(`Choose a level 1 or level 2 ${part}`);
    // A level 1 is removed; a level 2 is replaced by a level 1.
    if (opt.level === 1) parts.splice(idx, 1);
    else parts[idx] = 1;
    damaged = setParts(ship, key, parts);
    text = opt.level === 1 ? `loses a level 1 ${part}` : `has a level 2 ${part} knocked down to level 1`;
  }
  return events({ ...state, starfarersDuel: withShip(sfd, pid, damaged) }, [{ playerId: pid, text }]);
}

// ---------------------------------------------------------------------------
// Decisions
// ---------------------------------------------------------------------------

function sfdChooseImpl(state: GameState, action: SfdChooseAction): GameState {
  const game = requireDuel(state);
  const choice = game.starfarersDuel.choice;
  if (game.phase !== 'sfdChoice' || !choice) throw new Error('Nothing to decide');
  if (action.playerId !== choice.playerId) throw new Error('Not your decision');
  const pid = action.playerId;

  switch (choice.kind) {
    case 'startingModules':
      return chooseStartingModules(game, pid, action.modules);

    case 'production': {
      const r = action.resource;
      if (!r || !choice.options.includes(r)) throw new Error('Choose one of your colonies that produce on this roll');
      const next = patchStarfarersDuel(game, (sfd) => withShip(sfd, pid, addGood(shipOf(game, pid), r, 1)));
      return continueProduction(events(next, [{ playerId: pid, text: `produced 1 ${GOOD_LABEL[r]}` }]), choice.queue);
    }

    case 'pirateReward': {
      const r = action.resource;
      const ship = shipOf(game, pid);
      if (!r || !SFD_RESOURCES.includes(r) || sfdGoodRoom(ship, r) <= 0) throw new Error('Choose a resource you can store');
      const next = patchStarfarersDuel(game, (sfd) => withShip(sfd, pid, addGood(ship, r, 1)));
      return maybeEndFlight(
        events(closeChoice(next, 'sfdFlight'), [{ playerId: pid, text: `takes 1 ${GOOD_LABEL[r]} as the reward` }]),
      );
    }

    case 'pirateDamage': {
      const options = sfdDamageOptions(shipOf(game, pid), choice.part);
      const pick = options.find((o) =>
        choice.part === 'module' ? o.moduleId === action.moduleId : o.level === action.level,
      );
      if (!pick) throw new Error(`Choose which ${choice.part} the pirate destroys`);
      return applyDamage(closeChoice(game, 'main'), pid, choice.part, pick);
    }

    case 'sensor': {
      const ids = choice.cards.map((c) => c.id);
      const top = action.top ?? [];
      if (new Set(top).size !== top.length || !top.every((id) => ids.includes(id))) {
        throw new Error('Put back only the cards you looked at, each once');
      }
      const fl = game.starfarersDuel.flight!;
      const stack = game.starfarersDuel.sectors[fl.sectorIndex]!;
      const seen = stack.slice(0, choice.cards.length);
      const onTop = top.map((id) => seen.find((c) => c.id === id)!);
      const under = seen.filter((c) => !top.includes(c.id));
      const reordered = [...onTop, ...stack.slice(seen.length), ...under];
      const sectors = game.starfarersDuel.sectors.map((s, i) =>
        i === fl.sectorIndex ? reordered : s,
      ) as StarfarersDuelState['sectors'];
      const next = patchStarfarersDuel(game, (sfd) => ({ ...sfd, sectors }));
      return events(closeChoice(next, 'sfdFlight'), [
        { playerId: pid, text: `puts ${onTop.length} back on top and ${under.length} under the stack` },
      ]);
    }
  }
  throw new Error('Unknown decision');
}

// ---------------------------------------------------------------------------
// Trade and Build phase (pp. 9-11)
// ---------------------------------------------------------------------------

function requireMain(state: Game, pid: PlayerId): void {
  if (state.phase !== 'main') throw new Error('Only in the Trade and Build phase');
  if (pid !== currentPlayerId(state)) throw new Error('Not your turn');
}

// Visit up to 2 of your trade stations, each once a turn (p. 9). A visit lasts
// until you trade at another station.
export function sfdCanVisitStation(state: Game, stationId: string): boolean {
  const sfd = state.starfarersDuel;
  if (sfd.tradeVisit?.stationId === stationId) return true;
  if (sfd.tradeStationsVisitedThisTurn.includes(stationId)) return false;
  return sfd.tradeStationsVisitedThisTurn.length < 2;
}

function sfdTradeImpl(state: GameState, action: SfdTradeAction): GameState {
  const game = requireDuel(state);
  const pid = action.playerId;
  requireMain(game, pid);
  const sfd = game.starfarersDuel;
  const ship = shipOf(game, pid);
  const station = ship.tradeStations.find((s) => s.id === action.stationId);
  if (!station?.trade) throw new Error('Trade station not found');
  if (!sfdCanVisitStation(game, station.id)) {
    throw new Error(
      sfd.tradeStationsVisitedThisTurn.includes(station.id)
        ? 'You may not visit the same trade station twice in one turn'
        : 'You may visit at most 2 trade stations per turn',
    );
  }
  const count = action.count ?? 1;
  const used = sfd.tradeVisit?.stationId === station.id ? sfd.tradeVisit.uses : 0;
  const traded = applyTrade(ship, station.trade, action.direction, action.resource, count, used);
  const visited = sfd.tradeStationsVisitedThisTurn.includes(station.id)
    ? sfd.tradeStationsVisitedThisTurn
    : [...sfd.tradeStationsVisitedThisTurn, station.id];
  const next = patchStarfarersDuel(game, (cur) => ({
    ...withShip(cur, pid, traded),
    tradeStationsVisitedThisTurn: visited,
    tradeVisit: { stationId: station.id, uses: used + count },
  }));
  return events(next, [{ playerId: pid, text: tradeText(action.direction, action.resource, count, station.trade.price, station.name) }]);
}

// The Trade module (ASSUMPTION, see SFD_TRADE_MODULE_PRICE): pay your opponent
// 3 astro and take 1 resource of your choice from their cargo bays.
function sfdModuleTradeImpl(state: GameState, action: SfdModuleTradeAction): GameState {
  const game = requireDuel(state);
  const pid = action.playerId;
  requireMain(game, pid);
  const ship = shipOf(game, pid);
  const opp = sfdOpponentOf(game, pid);
  const other = shipOf(game, opp);
  const r = action.resource;
  if (!SFD_RESOURCES.includes(r)) throw new Error('Choose a resource');
  if (game.starfarersDuel.tradeModuleUses >= sfdTradeModuleUses(ship)) {
    throw new Error(ship.modules.trade === 0 ? 'You need an active Trade module' : 'The Trade module is used up this turn');
  }
  if (ship.astro < SFD_TRADE_MODULE_PRICE) throw new Error('Not enough astro');
  if (other.dials[r] <= 0) throw new Error(`Your opponent has no ${GOOD_LABEL[r]}`);
  if (sfdGoodRoom(ship, r) <= 0) throw new Error('No room to store that');
  const next = patchStarfarersDuel(game, (sfd) => ({
    ...withShip(
      withShip(sfd, pid, { ...addGood(ship, r, 1), astro: ship.astro - SFD_TRADE_MODULE_PRICE }),
      opp,
      { ...addGood(other, r, -1), astro: other.astro + SFD_TRADE_MODULE_PRICE },
    ),
    tradeModuleUses: sfd.tradeModuleUses + 1,
  }));
  return events(next, [{ playerId: pid, text: `buys 1 ${GOOD_LABEL[r]} from the opponent for 3 astro (Trade module)` }]);
}

function sfdBuildImpl(state: GameState, action: SfdBuildAction): GameState {
  const game = requireDuel(state);
  const pid = action.playerId;
  requireMain(game, pid);
  let ship = shipOf(game, pid);
  let level2Available = game.starfarersDuel.level2Available;
  const cost = SFD_COSTS[action.item];
  if (!cost) throw new Error('Unknown item');
  let text: string;

  switch (action.item) {
    case 'colonyShip':
    case 'tradeShip': {
      // Max 2 ships in the hangar, of either kind (p. 10).
      if (ship.hangar.colonyShips + ship.hangar.tradeShips >= SFD_HANGAR_SLOTS) throw new Error('Your hangar is full (2 ships)');
      ship = payCost(ship, cost);
      const key = action.item === 'colonyShip' ? 'colonyShips' : 'tradeShips';
      ship = { ...ship, hangar: { ...ship.hangar, [key]: ship.hangar[key] + 1 } };
      text = `builds a ${action.item === 'colonyShip' ? 'colony' : 'trade'} ship`;
      break;
    }
    case 'booster1':
    case 'cannon1': {
      const key = action.item === 'booster1' ? 'boosters' : 'cannons';
      const max = key === 'boosters' ? SFD_MAX_BOOSTERS : SFD_MAX_CANNONS;
      if (ship[key].length >= max) throw new Error(`All ${max} ${key === 'boosters' ? 'booster' : 'cannon'} slots are full`);
      ship = payCost(ship, cost);
      ship = setParts(ship, key, [...ship[key], 1]);
      text = `builds a level 1 ${key === 'boosters' ? 'booster' : 'cannon'}`;
      break;
    }
    case 'booster2':
    case 'cannon2': {
      // Pay 2 fuel / carbon + 1 tech; a level 1 is replaced by a level 2 (p. 10).
      const key = action.item === 'booster2' ? 'boosters' : 'cannons';
      const idx = ship[key].indexOf(1);
      if (idx < 0) throw new Error(`You need a level 1 ${key === 'boosters' ? 'booster' : 'cannon'} to upgrade`);
      ship = payCost(ship, cost);
      const parts = [...ship[key]];
      parts[idx] = 2;
      ship = setParts(ship, key, parts);
      text = `upgrades a ${key === 'boosters' ? 'booster' : 'cannon'} to level 2`;
      break;
    }
    case 'module1': {
      // Turn over any face-down module; usable at once (p. 10).
      const m = action.moduleId ?? SFD_MODULE_ORDER.find((id) => ship.modules[id] === 0);
      if (!m || ship.modules[m] !== 0) throw new Error('Pick a face-down module to activate');
      ship = payCost(ship, cost);
      ship = { ...ship, modules: { ...ship.modules, [m]: 1 } };
      text = `activates the ${SFD_MODULE_NAMES[m]}`;
      break;
    }
    case 'module2': {
      // Any active level 1 module; one of each level 2 module in the game (p. 10).
      const m =
        action.moduleId ?? SFD_MODULE_ORDER.find((id) => ship.modules[id] === 1 && level2Available[id]);
      if (!m || ship.modules[m] !== 1) throw new Error('Pick an active level 1 module to upgrade');
      if (!level2Available[m]) throw new Error('The other player has that level 2 module');
      ship = payCost(ship, cost);
      ship = { ...ship, modules: { ...ship.modules, [m]: 2 } };
      level2Available = { ...level2Available, [m]: false };
      text = `upgrades the ${SFD_MODULE_NAMES[m]} to level 2 (+1 VP)`;
      break;
    }
    default:
      throw new Error('Unknown item');
  }

  const next = patchStarfarersDuel(game, (sfd) => ({ ...withShip(sfd, pid, ship), level2Available }));
  return events(next, [{ playerId: pid, text }]);
}

// End of turn (p. 11): pass the dice to your opponent.
function sfdEndTurnImpl(state: StarfarersDuelGame, action: EndTurnAction): GameState {
  if (state.phase !== 'main') throw new Error(`Cannot end turn in phase ${state.phase}`);
  if (action.playerId !== currentPlayerId(state)) throw new Error('Not your turn');
  const nextIdx = (state.currentPlayerIndex + 1) % state.players.length;
  return patchStarfarersDuel(
    {
      ...state,
      currentPlayerIndex: nextIdx,
      turnHolderIndex: nextIdx,
      phase: 'rollOrPlayKnight',
      hasRolledThisTurn: false,
      lastRoll: null,
    },
    (sfd) => ({
      ...sfd,
      flight: undefined,
      tradeStationsVisitedThisTurn: [],
      tradeVisit: undefined,
      tradeModuleUses: 0,
    }),
  );
}

// The handlers (rollDice / endTurn are routed here by the Starfarers module
// for a Duel game; the rest are wired in `starfarersModule.handlers`).
export const handleSfdRollDice = batched(sfdRollDiceImpl);
export const handleSfdFlight = batched(sfdFlightImpl);
export const handleSfdPirate = batched(sfdPirateImpl);
export const handleSfdChoose = batched(sfdChooseImpl);
export const handleSfdTrade = batched(sfdTradeImpl);
export const handleSfdModuleTrade = batched(sfdModuleTradeImpl);
export const handleSfdBuild = batched(sfdBuildImpl);
export const handleSfdEndTurn = batched(sfdEndTurnImpl);
