import type {
  Action,
  GameState,
  PlayerId,
  SfdBuildAction,
  SfdGood,
  SfdMissionCard,
  SfdModuleId,
  SfdResource,
  SfdSectorCard,
  SfdStarship,
} from '@/game/types';
import { SFD_RESOURCES } from '@/game/types';
import { applyAction } from '@/game/engine';
import { isStarfarersDuel, sfdCannonPower, sfdStorageCapacity, type StarfarersDuelGame } from '@/game/modules/starfarers/state';
import {
  SFD_COSTS,
  SFD_HANGAR_SLOTS,
  SFD_MAX_BOOSTERS,
  SFD_MAX_CANNONS,
  SFD_PIRATE_TOLL,
  SFD_SECTOR_COUNT,
  SFD_TRADE_MODULE_PRICE,
} from '@/game/modules/starfarers/duelData';
import {
  sfdCanAffordMission,
  sfdCanPay,
  sfdCanVisitStation,
  sfdDamageOptions,
  sfdFlightTradeUsesLeft,
  sfdGoodCount,
  sfdGoodRoom,
  sfdMissionsHere,
  sfdOfferAllows,
  sfdOfferGoods,
  sfdOpponentOf,
  sfdSensorCards,
  sfdTradeModuleUses,
} from '@/game/modules/starfarers/duel';

// Heuristic AI for Starfarers Duel (the 2-player starship game). Stateless;
// every candidate action is run through the reducer before it's returned.
//
// It sees only what a player sees: its own starship, the opponent's (public)
// starship, the face-up missions, the flight path, and the cards its own
// Sensor module shows it. It never reads the sector stacks, the reserve deck,
// the mission deck, a pirate before it's answered, or the opponent's secret
// starting modules (`duel.sim.test.ts` scrambles those and checks).

type Cost = Partial<Record<SfdGood | 'astro', number>>;

// Astro per unit, roughly what the trade planets and outposts charge (p. 6).
const GOOD_VALUE: Record<SfdGood, number> = { ore: 3, fuel: 3, carbon: 3, food: 3, goods: 3, tech: 4 };

function isLegal(state: GameState, action: Action): boolean {
  try {
    applyAction(state, action);
    return true;
  } catch {
    return false;
  }
}

function firstLegal(state: GameState, actions: Action[]): Action | null {
  for (const a of actions) if (isLegal(state, a)) return a;
  return null;
}

// ---------------------------------------------------------------------------
// Goals: what to build next, in priority order.
// ---------------------------------------------------------------------------

interface Goal {
  item: SfdBuildAction['item'];
  moduleId?: SfdModuleId;
  cost: Cost;
}

// Which modules to turn over / upgrade first.
const MODULE_PRIORITY: readonly SfdModuleId[] = ['command', 'production', 'storage', 'science', 'trade', 'sensor'];

function goals(state: StarfarersDuelGame, ship: SfdStarship): Goal[] {
  const out: Goal[] = [];
  const sfd = state.starfarersDuel;
  const hangarUsed = ship.hangar.colonyShips + ship.hangar.tradeShips;
  // Level 2 modules: +1 VP each (p. 10).
  for (const m of MODULE_PRIORITY) {
    if (ship.modules[m] === 1 && sfd.level2Available[m]) out.push({ item: 'module2', moduleId: m, cost: SFD_COSTS.module2 });
  }
  // A colony ship ready for the next colony planet (+1 VP each).
  if (ship.hangar.colonyShips === 0 && hangarUsed < SFD_HANGAR_SLOTS) out.push({ item: 'colonyShip', cost: SFD_COSTS.colonyShip });
  // More active modules.
  const faceDown = MODULE_PRIORITY.filter((m) => ship.modules[m] === 0);
  if (faceDown.length > 0) out.push({ item: 'module1', moduleId: faceDown[0], cost: SFD_COSTS.module1 });
  if (ship.hangar.tradeShips === 0 && hangarUsed < SFD_HANGAR_SLOTS) out.push({ item: 'tradeShip', cost: SFD_COSTS.tradeShip });
  if (ship.cannons.length < 2) out.push({ item: 'cannon1', cost: SFD_COSTS.cannon1 });
  if (ship.boosters.length < SFD_MAX_BOOSTERS) out.push({ item: 'booster1', cost: SFD_COSTS.booster1 });
  if (ship.cannons.length < SFD_MAX_CANNONS) out.push({ item: 'cannon1', cost: SFD_COSTS.cannon1 });
  if (hangarUsed < SFD_HANGAR_SLOTS) out.push({ item: 'colonyShip', cost: SFD_COSTS.colonyShip });
  if (ship.boosters.includes(1)) out.push({ item: 'booster2', cost: SFD_COSTS.booster2 });
  if (ship.cannons.includes(1)) out.push({ item: 'cannon2', cost: SFD_COSTS.cannon2 });
  return out;
}

function shortfall(ship: SfdStarship, cost: Cost): Partial<Record<SfdGood, number>> {
  const out: Partial<Record<SfdGood, number>> = {};
  for (const g of [...SFD_RESOURCES, 'tech'] as SfdGood[]) {
    const need = (cost[g] ?? 0) - sfdGoodCount(ship, g);
    if (need > 0) out[g] = need;
  }
  return out;
}

// The goals it buys for (and so never sells for): the next three.
const BUY_GOALS = 3;

// What the AI wants to keep: the next goals' costs plus the cheapest face-up
// VP mission. Everything it buys is wanted, so it never sells it back.
function wanted(state: StarfarersDuelGame, ship: SfdStarship): Partial<Record<SfdGood, number>> {
  const want: Partial<Record<SfdGood, number>> = {};
  const gs = goals(state, ship).slice(0, BUY_GOALS);
  for (const g of gs) {
    for (const k of [...SFD_RESOURCES, 'tech'] as SfdGood[]) want[k] = Math.max(want[k] ?? 0, g.cost[k] ?? 0);
  }
  const units = (m: SfdMissionCard) => ([...SFD_RESOURCES, 'tech'] as SfdGood[]).reduce((s, k) => s + (m.cost[k] ?? 0), 0);
  const vpMission = state.starfarersDuel.missionsFaceUp
    .filter((m) => m.vpIcon > 0)
    .sort((a, b) => units(a) - units(b))[0];
  if (vpMission) {
    for (const k of [...SFD_RESOURCES, 'tech'] as SfdGood[]) want[k] = Math.max(want[k] ?? 0, vpMission.cost[k] ?? 0);
  }
  return want;
}

// How much the AI would like one more unit of a resource (for production,
// pirate rewards and picks): what its goals lack, then what it holds least of.
function resourceNeed(state: StarfarersDuelGame, ship: SfdStarship, r: SfdResource): number {
  if (sfdGoodRoom(ship, r) <= 0) return -10;
  const want = wanted(state, ship)[r] ?? 0;
  const have = ship.dials[r];
  return (want - have) * 2 + (sfdStorageCapacity(ship) - have) * 0.3 + (r === 'goods' ? -0.2 : 0);
}

function missionValue(ship: SfdStarship, m: SfdMissionCard): number {
  let cost = m.cost.astro ?? 0;
  for (const g of [...SFD_RESOURCES, 'tech'] as SfdGood[]) cost += (m.cost[g] ?? 0) * GOOD_VALUE[g];
  let gain = m.rewardAstro + (m.rewardTech ?? 0) * GOOD_VALUE.tech;
  for (const r of SFD_RESOURCES) gain += Math.min(m.rewardResources?.[r] ?? 0, sfdGoodRoom(ship, r)) * GOOD_VALUE[r];
  gain += m.vpIcon * 15 + m.fameIcon * 5 + m.friendshipIcon * 5;
  return gain - cost;
}

// ---------------------------------------------------------------------------
// Decisions (sfdChoice)
// ---------------------------------------------------------------------------

// The answers to try, best first (the caller takes the first legal one).
function decisionCandidates(state: StarfarersDuelGame, pid: PlayerId): Action[] {
  const choice = state.starfarersDuel.choice;
  if (!choice || choice.playerId !== pid) return [];
  const ship = state.starfarersDuel.starships[pid]!;
  const pick = (resource: SfdResource): Action => ({ type: 'sfdChoose', playerId: pid, resource });
  const byNeed = (options: readonly SfdResource[]) =>
    [...options].sort((a, b) => resourceNeed(state, ship, b) - resourceNeed(state, ship, a));
  switch (choice.kind) {
    case 'startingModules': {
      // More actions per flight and a steady trade-goods income first.
      const preferred: SfdModuleId[] = ['command', 'production'];
      const others = MODULE_PRIORITY.flatMap((a, i) =>
        MODULE_PRIORITY.slice(i + 1).map((b) => [a, b] as SfdModuleId[]),
      );
      return [preferred, ...others].map((modules) => ({ type: 'sfdChoose', playerId: pid, modules }));
    }
    case 'production':
      return byNeed(choice.options).map(pick);
    case 'pirateReward':
      return byNeed(SFD_RESOURCES.filter((r) => sfdGoodRoom(ship, r) > 0)).map(pick);
    case 'pirateDamage': {
      const options = sfdDamageOptions(ship, choice.part);
      if (choice.part === 'module') {
        // Lose the least useful level 1 module; a level 2 (1 VP) only if nothing else.
        const order = [...MODULE_PRIORITY].reverse();
        const ranked = [
          ...order.filter((m) => ship.modules[m] === 1),
          ...order.filter((m) => ship.modules[m] === 2),
        ].filter((m) => options.some((o) => o.moduleId === m));
        return ranked.map((moduleId) => ({ type: 'sfdChoose', playerId: pid, moduleId }));
      }
      // A level 1 is cheaper to replace than a level 2's upgrade.
      return ([1, 2] as const)
        .filter((level) => options.some((o) => o.level === level))
        .map((level) => ({ type: 'sfdChoose', playerId: pid, level }));
    }
    case 'sensor': {
      // Keep the cards it can use on top, best first; the rest go under.
      const scored = choice.cards
        .map((c) => ({ c, v: cardUsefulness(state, ship, c) }))
        .filter((x) => x.v > 0)
        .sort((a, b) => b.v - a.v);
      return [
        { type: 'sfdChoose', playerId: pid, top: scored.map((x) => x.c.id) },
        { type: 'sfdChoose', playerId: pid, top: choice.cards.map((c) => c.id) },
      ];
    }
  }
  return [];
}

function cardUsefulness(state: StarfarersDuelGame, ship: SfdStarship, card: SfdSectorCard): number {
  switch (card.kind) {
    case 'colonyPlanet':
      return ship.hangar.colonyShips > 0 ? 10 : 1;
    case 'targetPlanet': {
      const ms = state.starfarersDuel.missionsFaceUp.filter((m) => m.planetName === card.name);
      if (ms.some((m) => sfdCanAffordMission(ship, m))) return 9;
      return ms.length > 0 ? 2 : 0.5;
    }
    case 'tradePlanet':
    case 'outpost':
      return card.station && ship.hangar.tradeShips > 0 ? 7 : 3;
    case 'asteroid':
      return 0;
    case 'pirate':
      return sfdCannonPower(ship) >= (card.pirateCannons ?? 0) + 2 ? 4 : -1;
  }
}

// ---------------------------------------------------------------------------
// Flight phase
// ---------------------------------------------------------------------------

function chooseSectorIndex(state: StarfarersDuelGame, pid: PlayerId): number {
  // No public knowledge separates the four shuffled stacks: spread the visits
  // over all four by public numbers only (the log's running count changes
  // every turn, so a stalled position doesn't keep flying into the same stacks).
  const sfd = state.starfarersDuel;
  const me = sfd.starships[pid]!;
  const opp = sfd.starships[sfdOpponentOf(state, pid)]!;
  const seed = (sfd.lastEvents?.seq ?? 0) * 5 + me.astro * 7 + opp.astro * 3 + (sfd.orangeDie ?? 0);
  return seed % SFD_SECTOR_COUNT;
}

function chooseFlightAction(state: StarfarersDuelGame, pid: PlayerId): Action {
  const sfd = state.starfarersDuel;
  const fl = sfd.flight!;
  const ship = sfd.starships[pid]!;
  const next: Action = { type: 'sfdFlight', playerId: pid, step: 'nextCard' };
  const end: Action = { type: 'sfdFlight', playerId: pid, step: 'endFlight' };
  const card = fl.currentCard;

  // The Sensor module, before the next card is revealed.
  if ((!card || fl.currentAction !== undefined) && !fl.scanned && sfdSensorCards(ship) > 0 && fl.revealed < fl.speed) {
    const scan: Action = { type: 'sfdFlight', playerId: pid, step: 'scan' };
    if (isLegal(state, scan)) return scan;
  }

  if (card && fl.actionsLeft > 0 && fl.currentAction === undefined) {
    if (card.kind === 'colonyPlanet' && ship.hangar.colonyShips > 0) {
      const a = firstLegal(state, [{ type: 'sfdFlight', playerId: pid, step: 'colonize' }]);
      if (a) return a;
    }
    if (card.station && ship.hangar.tradeShips > 0) {
      const a = firstLegal(state, [{ type: 'sfdFlight', playerId: pid, step: 'establishStation' }]);
      if (a) return a;
    }
  }
  // Missions at a target planet (another may follow on the same card, p. 8).
  if (card?.kind === 'targetPlanet' && fl.actionsLeft > 0 && (fl.currentAction === undefined || fl.currentAction === 'mission')) {
    const best = sfdMissionsHere(state)
      .filter((m) => sfdCanAffordMission(ship, m) && missionValue(ship, m) > 0)
      .sort((a, b) => missionValue(ship, b) - missionValue(ship, a))[0];
    if (best) {
      const a = firstLegal(state, [{ type: 'sfdFlight', playerId: pid, step: 'completeMission', missionId: best.id }]);
      if (a) return a;
    }
  }
  // Trade on the card: one action, however many units (p. 6).
  if (card?.trade && (fl.currentAction === 'trade' || (fl.currentAction === undefined && fl.actionsLeft > 0))) {
    if (sfdFlightTradeUsesLeft(fl) > 0) {
      const t = tradeStep(state, ship, card.trade, (direction, resource) => ({
        type: 'sfdFlight',
        playerId: pid,
        step: direction === 'buy' ? 'buyResource' : 'sellResource',
        resource,
      }));
      if (t) return t;
    }
  }

  // Stop rather than meet a pirate it can neither pay nor likely beat, once
  // nothing on the flight can still help.
  const nothingToGain =
    ship.hangar.colonyShips === 0 &&
    ship.hangar.tradeShips === 0 &&
    !sfd.missionsFaceUp.some((m) => sfdCanAffordMission(ship, m));
  if (nothingToGain && ship.astro < SFD_PIRATE_TOLL && sfdCannonPower(ship) <= 2 && isLegal(state, end)) return end;
  if (isLegal(state, next)) return next;
  return end;
}

// One buy or sell under an offer that moves the AI toward its goals: buy what
// the top goal lacks, or sell what it has spare when short of astro.
function tradeStep(
  state: StarfarersDuelGame,
  ship: SfdStarship,
  offer: NonNullable<SfdSectorCard['trade']>,
  make: (direction: 'buy' | 'sell', good: SfdGood) => Action,
): Action | null {
  const want = wanted(state, ship);
  // Buy what one of the next goals lacks (the first one this card can supply).
  for (const goal of goals(state, ship).slice(0, BUY_GOALS)) {
    const lack = shortfall(ship, goal.cost);
    for (const g of sfdOfferGoods(offer)) {
      if ((lack[g] ?? 0) > 0 && sfdOfferAllows(offer, 'buy', g) && ship.astro >= offer.price && sfdGoodRoom(ship, g) > 0) {
        const a = make('buy', g);
        if (isLegal(state, a)) return a;
      }
    }
  }
  // Sell spare goods when astro runs low (keep enough for a pirate's toll and a buy).
  if (ship.astro < 9) {
    for (const g of sfdOfferGoods(offer)) {
      const spare = sfdGoodCount(ship, g) - (want[g] ?? 0);
      if (spare > 0 && sfdOfferAllows(offer, 'sell', g) && offer.price >= 3) {
        const a = make('sell', g);
        if (isLegal(state, a)) return a;
      }
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Trade and Build phase
// ---------------------------------------------------------------------------

function chooseMainAction(state: StarfarersDuelGame, pid: PlayerId): Action | null {
  const sfd = state.starfarersDuel;
  const ship = sfd.starships[pid]!;
  const gs = goals(state, ship);
  const build = (g: Goal): Action => ({
    type: 'sfdBuild',
    playerId: pid,
    item: g.item,
    ...(g.moduleId ? { moduleId: g.moduleId } : {}),
  });

  const primary = gs[0];
  if (primary && sfdCanPay(ship, primary.cost) && isLegal(state, build(primary))) return build(primary);

  // Trade toward the primary goal: trade stations (2 a turn), then the Trade module.
  if (primary) {
    const lack = shortfall(ship, primary.cost);
    const astroNeeded = Object.entries(lack).reduce((s, [g, n]) => s + (n ?? 0) * GOOD_VALUE[g as SfdGood], 0);
    if (astroNeeded > 0) {
      for (const st of ship.tradeStations) {
        const offer = st.trade;
        if (!offer || !sfdCanVisitStation(state, st.id)) continue;
        for (const g of sfdOfferGoods(offer)) {
          if ((lack[g] ?? 0) > 0 && sfdOfferAllows(offer, 'buy', g) && ship.astro >= offer.price) {
            const a: Action = { type: 'sfdTrade', playerId: pid, stationId: st.id, direction: 'buy', resource: g };
            if (isLegal(state, a)) return a;
          }
        }
      }
      const opp = sfd.starships[sfdOpponentOf(state, pid)]!;
      if (sfd.tradeModuleUses < sfdTradeModuleUses(ship) && ship.astro >= SFD_TRADE_MODULE_PRICE) {
        for (const r of SFD_RESOURCES) {
          if ((lack[r] ?? 0) > 0 && opp.dials[r] > 0) {
            const a: Action = { type: 'sfdModuleTrade', playerId: pid, resource: r };
            if (isLegal(state, a)) return a;
          }
        }
      }
    }
  }

  // Other builds that don't eat into what the primary goal needs.
  const keep = primary?.cost ?? {};
  for (const g of gs.slice(1)) {
    if (!sfdCanPay(ship, g.cost)) continue;
    const clash = ([...SFD_RESOURCES, 'tech'] as SfdGood[]).some(
      (k) => (g.cost[k] ?? 0) > 0 && (keep[k] ?? 0) > 0 && sfdGoodCount(ship, k) < (g.cost[k] ?? 0) + (keep[k] ?? 0),
    );
    if (clash) continue;
    if (isLegal(state, build(g))) return build(g);
  }

  // Sell spare goods at a station when short of astro.
  if (ship.astro < 9) {
    const want = wanted(state, ship);
    for (const st of ship.tradeStations) {
      const offer = st.trade;
      if (!offer || !sfdCanVisitStation(state, st.id)) continue;
      for (const g of sfdOfferGoods(offer)) {
        const spare = sfdGoodCount(ship, g) - (want[g] ?? 0);
        if (spare > 0 && sfdOfferAllows(offer, 'sell', g) && offer.price >= 3) {
          const a: Action = { type: 'sfdTrade', playerId: pid, stationId: st.id, direction: 'sell', resource: g };
          if (isLegal(state, a)) return a;
        }
      }
    }
  }
  return null; // end the turn
}

// ---------------------------------------------------------------------------

export function chooseStarfarersDuelAction(
  state: GameState,
  playerId: PlayerId,
  rollDice: () => [number, number],
): Action | null {
  if (!isStarfarersDuel(state)) return null;
  const pid = playerId;
  const ship = state.starfarersDuel.starships[pid];
  if (!ship) return null;

  switch (state.phase) {
    case 'sfdChoice':
      return firstLegal(state, decisionCandidates(state, pid));
    case 'rollOrPlayKnight':
      return firstLegal(state, [{ type: 'rollDice', playerId: pid, dice: rollDice() }]);
    case 'sfdChooseSector': {
      const first = chooseSectorIndex(state, pid);
      return firstLegal(
        state,
        Array.from({ length: SFD_SECTOR_COUNT }, (_, i) => ({
          type: 'sfdFlight' as const,
          playerId: pid,
          step: 'chooseSector' as const,
          sectorIndex: (first + i) % SFD_SECTOR_COUNT,
        })),
      );
    }
    case 'sfdPirate': {
      // The pirate's card is secret until answered (p. 8): decide on our own
      // strength only. Fight when strong or when paying would leave us broke.
      const fight: Action = { type: 'sfdPirate', playerId: pid, decision: 'fight' };
      const pay: Action = { type: 'sfdPirate', playerId: pid, decision: 'pay3Astro' };
      const strong = sfdCannonPower(ship) >= 3;
      return firstLegal(state, !strong && ship.astro >= SFD_PIRATE_TOLL + 3 ? [pay, fight] : [fight, pay]);
    }
    case 'sfdFlight':
      return chooseFlightAction(state, pid);
    case 'main':
      return chooseMainAction(state, pid);
  }
  return null;
}

