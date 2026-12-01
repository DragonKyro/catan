// Heuristic AI for Catan: Starfarers, 3-6 players (and, roughly, the New
// Encounters scenarios on the same board). Stateless: every call looks at
// the public state only — the board, pieces, motherships, hand sizes, the
// face-up friendship cards — never the face-down discs, the reserve pile,
// the encounter deck, the reserve discs or the RNG. Unexplored planets are
// valued from the public mix of discs under their icon. Every candidate
// move goes through the reducer before it's returned.

import type {
  Action,
  GameState,
  PlayerId,
  Resource,
  SfPending,
  SfPlanet,
  SfPlanetarySystem,
  SfShip,
  SfUpgradeKind,
  StarfarersState,
} from '@/game/types';
import { RESOURCES } from '@/game/types';
import { applyAction } from '@/game/engine';
import { getActingPlayerId } from '@/game/helpers';
import { canAfford, totalResources } from '@/game/resources';
import { calculateVictoryPoints } from '@/game/scoring/points';
import { SF_COSTS, SF_MAX_FREIGHT_PODS, SF_OUTPOST_DOCKS } from '@/game/modules/starfarers/constants';
import { SF_ENCOUNTER_CARDS, SF_FRIENDSHIP_CARDS } from '@/game/modules/starfarers/catalogue';
import { discPool } from '@/game/modules/starfarers/board';
import { canAddUpgrade } from '@/game/modules/starfarers/rules';
import {
  SF_UPGRADE_FIELD,
  sfBoosters,
  sfCanEndAt,
  sfCannons,
  sfCivilizations,
  sfColoniesInSupply,
  sfDistances,
  sfEffectCount,
  sfEstablishBlocker,
  sfFreightPods,
  sfHasEffect,
  sfOccupied,
  sfRightOf,
  sfShipyardsInSupply,
  sfSpaceportSites,
  sfStationsInSupply,
  sfSupplyRate,
  sfTransportsInSupply,
} from '@/game/modules/starfarers/queries';
import type { StarfarersGame } from '@/game/modules/starfarers/state';
import { neDecision, neGoals, neMainAction, neMissionAction, neMissionPlan, stepTowards } from './newEncounters';

type Cost = Partial<Record<Resource, number>>;

function isLegal(state: GameState, action: Action): boolean {
  try {
    applyAction(state, action);
    return true;
  } catch {
    return false;
  }
}

function first(state: GameState, actions: Array<Action | null | undefined>): Action | null {
  for (const a of actions) if (a && isLegal(state, a)) return a;
  return null;
}

const pips = (n: number | null | undefined): number => (n ? Math.max(0, 6 - Math.abs(7 - n)) : 0);

// ---------------------------------------------------------------------------
// Valuing planets and colony sites (public information only).
// ---------------------------------------------------------------------------

/** Expected pips of a face-down disc with this icon: the icon's whole public disc mix. */
function expectedIconPips(planet: SfPlanet, fiveSix: boolean): number {
  if (!planet.icon) return 2;
  const pool = discPool(fiveSix)[planet.icon] ?? [];
  if (pool.length === 0) return 2;
  let sum = 0;
  for (const d of pool) if (d.kind === 'number') sum += pips(d.numbers[0]) + pips(d.numbers[1]);
  return sum / pool.length;
}

function planetValue(state: StarfarersGame, pid: PlayerId, sys: SfPlanetarySystem, planet: SfPlanet): number {
  if (!sys.explored) return expectedIconPips(planet, state.players.length >= 5);
  if (planet.obstacle) {
    // Cleared on arrival if we're strong enough: then a reserve disc (~3 pips).
    return obstacleClearable(state, pid, planet.obstacle) ? 3 : 0;
  }
  return pips(planet.number) + pips(planet.number2);
}

function obstacleClearable(state: StarfarersGame, pid: PlayerId, obs: NonNullable<SfPlanet['obstacle']>): boolean {
  const sf = state.starfarers;
  if (obs.kind === 'pirate') return sfCannons(sf, pid) >= obs.req;
  if (obs.kind === 'ice') return sfFreightPods(sf, pid) >= obs.req;
  return sfCivilizations(sf.motherships[pid]) >= obs.req;
}

function producedResources(sf: StarfarersState, pid: PlayerId): Set<Resource> {
  const out = new Set<Resource>();
  for (const s of sf.systems) {
    for (const site of s.sites) {
      if (site.owner !== pid) continue;
      for (const i of site.planetIndices) out.add(s.planets[i]!.resource);
    }
  }
  return out;
}

/** Value of founding a colony on this site (0 = can't / not worth it). */
function siteValue(state: StarfarersGame, pid: PlayerId, sys: SfPlanetarySystem, siteIdx: number): number {
  const sf = state.starfarers;
  const site = sys.sites[siteIdx]!;
  if (sys.isHome || site.owner || site.blockedByNeutral || !site.nodeId) return 0;
  if (state.players.length === 3 && sys.sites.filter((s) => s.owner || s.blockedByNeutral).length >= 2) return 0;
  const have = producedResources(sf, pid);
  let v = 1.5; // the colony's victory point
  for (const i of site.planetIndices) {
    const p = sys.planets[i]!;
    if (sys.explored && p.obstacle && !obstacleClearable(state, pid, p.obstacle)) return 0;
    v += planetValue(state, pid, sys, p) * 0.6;
    if (!have.has(p.resource)) v += 0.8;
  }
  return v;
}

// ---------------------------------------------------------------------------
// Ship planning.
// ---------------------------------------------------------------------------

interface Plan {
  target: string;
  establish: boolean; // found / dock on arrival
}

function expectedSpeed(sf: StarfarersState, pid: PlayerId): number {
  return 3.6 + sfBoosters(sf, pid);
}

function colonyPlan(state: StarfarersGame, pid: PlayerId, ship: SfShip): Plan | null {
  const sf = state.starfarers;
  const dist = sfDistances(sf, ship.nodeId);
  const speed = expectedSpeed(sf, pid);
  let best: { score: number; plan: Plan } | null = null;
  const claimed = new Set(sf.ships.filter((s) => s.id !== ship.id && s.owner === pid && s.kind === 'colony').map((s) => s.nodeId));
  for (const sys of sf.systems) {
    sys.sites.forEach((site, i) => {
      if (!site.nodeId) return;
      const d = dist.get(site.nodeId);
      if (d === undefined) return;
      if (claimed.has(site.nodeId)) return;
      if (sf.ships.some((s) => s.id !== ship.id && s.nodeId === site.nodeId)) return;
      if (ship.parkedAt === site.nodeId && site.nodeId === ship.nodeId) {
        // Parked here last turn: found it now or leave.
        if (sfEstablishBlocker(state, ship) !== null) return;
      }
      const v = siteValue(state, pid, sys, i);
      if (v <= 0) return;
      const score = v - 1.1 * Math.ceil(d / speed);
      if (!best || score > best.score) best = { score, plan: { target: site.nodeId, establish: true } };
    });
  }
  return best ? (best as { score: number; plan: Plan }).plan : null;
}

function tradePlan(state: StarfarersGame, pid: PlayerId, ship: SfShip): Plan | null {
  const sf = state.starfarers;
  const dist = sfDistances(sf, ship.nodeId);
  const pods = sfFreightPods(sf, pid);
  let best: { score: number; plan: Plan } | null = null;
  for (const out of sf.outposts) {
    if (out.stations.length >= SF_OUTPOST_DOCKS) continue;
    if ((out.id === 'lostPeople' && out.stations.includes(pid)) || pods <= out.stations.length) continue;
    const d = dist.get(out.nodeId);
    if (d === undefined) continue;
    const mine = out.stations.filter((p) => p === pid).length;
    const counts = new Map<PlayerId, number>();
    for (const p of out.stations) counts.set(p, (counts.get(p) ?? 0) + 1);
    let maxOther = 0;
    for (const [p, c] of counts) if (p !== pid) maxOther = Math.max(maxOther, c);
    const takesMarker = out.friendshipHolder !== pid && mine + 1 > maxOther;
    const score = 3 + (takesMarker ? 4 : 0) + (out.friendshipHolder === pid ? 0.5 : 0) - 0.9 * Math.ceil(d / expectedSpeed(sf, pid));
    if (!best || score > best.score) best = { score, plan: { target: out.nodeId, establish: true } };
  }
  return best ? (best as { score: number; plan: Plan }).plan : null;
}

/** Head for the nearest intersection next to an unexplored planetary system. */
function explorePlan(state: StarfarersGame, ship: SfShip): Plan | null {
  const sf = state.starfarers;
  const dist = sfDistances(sf, ship.nodeId);
  let best: { d: number; node: string } | null = null;
  for (const sys of sf.systems) {
    if (sys.explored || !sys.hexIds) continue;
    for (const [node, d] of dist) {
      const hexes = sf.spaceNodes[node]?.hexIds ?? [];
      if (!hexes.some((h) => sys.hexIds!.includes(h))) continue;
      if (!best || d < best.d) best = { d, node };
    }
  }
  return best ? { target: (best as { d: number; node: string }).node, establish: false } : null;
}

/** A New Encounters mission ship: its scenario's plan (newEncounters.ts), else exploring. */
function missionPlan(state: StarfarersGame, pid: PlayerId, ship: SfShip): Plan | null {
  const ne = neMissionPlan(state, pid, ship);
  if (ne) return { target: ne.target, establish: false };
  return explorePlan(state, ship);
}

function planFor(state: StarfarersGame, pid: PlayerId, ship: SfShip): Plan | null {
  if (ship.kind === 'colony') return colonyPlan(state, pid, ship) ?? explorePlan(state, ship);
  if (ship.kind === 'trade') return tradePlan(state, pid, ship) ?? explorePlan(state, ship);
  return missionPlan(state, pid, ship);
}

/** The next step for a ship: toward the reachable legal stop closest to its target. */
function nextStep(state: StarfarersGame, ship: SfShip, plan: Plan | null): string | null {
  const sf = state.starfarers;
  if (ship.mpLeft <= 0) return null;
  const fromShip = sfDistances(sf, ship.nodeId, ship.mpLeft);
  const toTarget = plan ? sfDistances(sf, plan.target) : null;
  const establishAt = (node: string) =>
    plan?.establish && node === plan.target && sfEstablishBlocker(state, { ...ship, nodeId: node }) === null;
  let best: { node: string; rem: number; d: number } | null = null;
  for (const [node, d] of fromShip) {
    const okEnd = sfCanEndAt(sf, ship, node) || (ship.kind === 'trade' && establishAt(node));
    if (!okEnd) continue;
    const rem = toTarget ? (toTarget.get(node) ?? 999) : 0;
    if (!best || rem < best.rem || (rem === best.rem && d < best.d)) best = { node, rem, d };
  }
  if (!best || best.node === ship.nodeId) return null;
  // First step of a shortest path to that stop.
  const back = sfDistances(sf, best.node);
  const here = back.get(ship.nodeId)!;
  for (const n of sf.spaceNodes[ship.nodeId]!.neighbors) {
    if (back.get(n) === here - 1) return n;
  }
  return null;
}

function bestFriendshipCard(state: StarfarersGame, pid: PlayerId, cards: string[]): string | undefined {
  const sf = state.starfarers;
  const produced = producedResources(sf, pid);
  const score = (id: string): number => {
    const c = SF_FRIENDSHIP_CARDS[id];
    if (!c) return 0;
    const e = c.effect;
    switch (e.kind) {
      case 'upgrades':
        return 3 + (e.boosters ?? 0) + (e.cannons ?? 0) + (e.freightPods ?? 0) * 1.5;
      case 'supply2':
        return e.resource === 'any' ? 3.5 : produced.has(e.resource) ? 3 : 1.5;
      case 'reserveBonus':
        return calculateVictoryPoints(state, pid, true) < 9 ? 3 : 0.5;
      case 'noDiscard':
      case 'noSteal':
        return 2;
      case 'encounterStrength':
        return 1.5;
      case 'spaceJump':
        return sfBoosters(sf, pid) >= 3 ? 3.5 : 2;
      case 'donation':
        return 2.5;
      case 'shipExchange':
        return 1.5;
      case 'targetedEncounter':
        return 1.5;
    }
    return 0;
  };
  return [...cards].sort((a, b) => score(b) - score(a))[0];
}

function flightAction(state: StarfarersGame, pid: PlayerId): Action {
  const sf = state.starfarers;
  const end: Action = { type: 'endTurn', playerId: pid };
  const flight = sf.flight;
  const mine = sf.ships.filter((s) => s.owner === pid);
  // The moving ship first (ships move one by one), then the rest.
  const order = [...mine].sort((a, b) => Number(b.id === flight?.movingShipId) - Number(a.id === flight?.movingShipId));
  for (const ship of order) {
    // Found / dock where we stand.
    if (sfEstablishBlocker(state, ship) === null && (ship.kind === 'colony' || ship.kind === 'trade')) {
      const plan = planFor(state, pid, ship);
      const here = ship.kind === 'trade' || plan?.target === ship.nodeId || ship.parkedAt === ship.nodeId;
      if (here) {
        const out = sf.outposts.find((o) => o.nodeId === ship.nodeId);
        const card = out ? bestFriendshipCard(state, pid, out.cardsLeft) : undefined;
        const a: Action = { type: 'sfEstablish', playerId: pid, shipId: ship.id, ...(card ? { friendshipCardId: card } : {}) };
        if (isLegal(state, a)) return a;
      }
    }
    // New Encounters mission actions where the ship stands (newEncounters.ts).
    const m = neMissionAction(state, pid, ship);
    if (m) return m;
    if (ship.done || ship.jumped) continue;
    const plan = planFor(state, pid, ship);
    // A mission ship flies onto / over its target (a docking point, escape pods, artifacts).
    if (ship.kind === 'mission') {
      const ne = neMissionPlan(state, pid, ship);
      const step = ne ? stepTowards(state, ship, ne) : null;
      if (step) return step;
    }
    // Space jump straight to a far target.
    if (!ship.moved && plan && sfEffectCount(sf.motherships[pid], 'spaceJump') > (flight?.jumps ?? 0)) {
      const d = sfDistances(sf, ship.nodeId).get(plan.target) ?? 0;
      if (d > ship.mpLeft) {
        const jump: Action = { type: 'sfTravelers', playerId: pid, card: 'spaceJump', shipId: ship.id, toNodeId: plan.target };
        if (isLegal(state, jump)) return jump;
      }
    }
    const step = nextStep(state, ship, plan);
    if (step) {
      const a: Action = { type: 'sfMoveShip', playerId: pid, shipId: ship.id, toNodeId: step };
      if (isLegal(state, a)) return a;
    }
  }
  if (isLegal(state, end)) return end;
  // Fallback: any legal single step that lets the flight end (e.g. a parked ship).
  for (const ship of order) {
    for (const n of sf.spaceNodes[ship.nodeId]?.neighbors ?? []) {
      const a: Action = { type: 'sfMoveShip', playerId: pid, shipId: ship.id, toNodeId: n };
      if (isLegal(state, a)) return a;
    }
  }
  return end;
}

// ---------------------------------------------------------------------------
// Trade & build.
// ---------------------------------------------------------------------------

function anyColonyTarget(state: StarfarersGame, pid: PlayerId): boolean {
  return state.starfarers.systems.some((s) => s.sites.some((_, i) => siteValue(state, pid, s, i) > 2.5));
}

function podsNeeded(sf: StarfarersState, pid: PlayerId): number {
  let need = Infinity;
  for (const o of sf.outposts) {
    if (o.id === 'lostPeople' || o.stations.length >= SF_OUTPOST_DOCKS) continue;
    need = Math.min(need, o.stations.length + 1);
  }
  void pid;
  return Number.isFinite(need) ? Math.min(need, SF_MAX_FREIGHT_PODS) : 0;
}

/** Pirate bases / ice planets our ships could clear with one more upgrade. */
function upgradeTargets(sf: StarfarersState, pid: PlayerId): { cannon: boolean; freightPod: boolean } {
  let cannon = false;
  let freightPod = false;
  for (const s of sf.systems) {
    for (const p of s.planets) {
      if (!p.obstacle) continue;
      if (p.obstacle.kind === 'pirate' && sfCannons(sf, pid) < p.obstacle.req && p.obstacle.req - sfCannons(sf, pid) <= 2) cannon = true;
      if (p.obstacle.kind === 'ice' && sfFreightPods(sf, pid) < p.obstacle.req && p.obstacle.req - sfFreightPods(sf, pid) <= 2) freightPod = true;
    }
  }
  return { cannon, freightPod };
}

function goals(state: StarfarersGame, pid: PlayerId): Array<{ action: Action; cost: Cost }> {
  const sf = state.starfarers;
  const out: Array<{ action: Action; cost: Cost }> = [];
  const mine = sf.ships.filter((s) => s.owner === pid);
  const colonyShips = mine.filter((s) => s.kind === 'colony').length;
  const tradeShips = mine.filter((s) => s.kind === 'trade').length;
  const freeSites = sfSpaceportSites(sf, pid).filter((n) => !sfOccupied(sf, n));
  const canShip = sfTransportsInSupply(sf, pid) > 0 && freeSites.length > 0;
  const pods = sfFreightPods(sf, pid);
  const needPods = podsNeeded(sf, pid);
  const dockable = sf.outposts.some((o) => o.stations.length < SF_OUTPOST_DOCKS && pods > o.stations.length);
  const ms = sf.motherships[pid]!;
  const up = upgradeTargets(sf, pid);
  const colonyOk = canShip && sfColoniesInSupply(sf, pid) > 0 && colonyShips < 2 && anyColonyTarget(state, pid);
  const tradeOk = canShip && sfStationsInSupply(sf, pid) > 0 && tradeShips < 1 && dockable;
  if (colonyOk && colonyShips === 0) out.push({ action: { type: 'sfBuild', playerId: pid, item: 'colonyShip' }, cost: SF_COSTS.colonyShip });
  if (sfShipyardsInSupply(sf, pid) > 0 && sf.systems.some((s) => s.sites.some((x) => x.owner === pid && !x.isSpaceport))) {
    out.push({ action: { type: 'sfBuild', playerId: pid, item: 'spaceport', ...spaceportChoice(state, pid) }, cost: SF_COSTS.spaceport });
  }
  if (tradeOk) out.push({ action: { type: 'sfBuild', playerId: pid, item: 'tradeShip' }, cost: SF_COSTS.tradeShip });
  if (pods < needPods && ms.freightPods < SF_MAX_FREIGHT_PODS) out.push({ action: { type: 'sfBuild', playerId: pid, item: 'freightPod' }, cost: SF_COSTS.freightPod });
  if (colonyOk && colonyShips > 0) out.push({ action: { type: 'sfBuild', playerId: pid, item: 'colonyShip' }, cost: SF_COSTS.colonyShip });
  if (ms.boosters < 3) out.push({ action: { type: 'sfBuild', playerId: pid, item: 'booster' }, cost: SF_COSTS.booster });
  if (up.cannon) out.push({ action: { type: 'sfBuild', playerId: pid, item: 'cannon' }, cost: SF_COSTS.cannon });
  if (up.freightPod) out.push({ action: { type: 'sfBuild', playerId: pid, item: 'freightPod' }, cost: SF_COSTS.freightPod });
  // New Encounters: the mission ship (and what it needs) right after the first ships.
  out.splice(Math.min(out.length, 2), 0, ...neGoals(state, pid));
  return out;
}

function spaceportChoice(state: StarfarersGame, pid: PlayerId): { siteId?: string } {
  const sf = state.starfarers;
  // The colony furthest out (smallest y = deeper in space) with free sites around it.
  let best: { id: string; y: number } | null = null;
  for (const s of sf.systems) {
    for (const site of s.sites) {
      if (site.owner !== pid || site.isSpaceport || !site.nodeId) continue;
      const y = sf.spaceNodes[site.nodeId]?.y ?? 0;
      if (!best || y < best.y) best = { id: site.id, y };
    }
  }
  return best ? { siteId: (best as { id: string }).id } : {};
}

function missing(have: Record<Resource, number>, cost: Cost): Cost {
  const m: Cost = {};
  for (const r of RESOURCES) {
    const d = (cost[r] ?? 0) - have[r];
    if (d > 0) m[r] = d;
  }
  return m;
}

function supplyTradeToward(state: StarfarersGame, pid: PlayerId, cost: Cost): Action | null {
  const have = state.players.find((p) => p.id === pid)!.resources;
  const need = missing(have, cost);
  const needR = RESOURCES.filter((r) => (need[r] ?? 0) > 0);
  const total = needR.reduce((n, r) => n + need[r]!, 0);
  if (total === 0 || total > 2) return null;
  // Can we pay for every missing card from spares?
  const spare: Record<Resource, number> = { ...have };
  for (const r of RESOURCES) spare[r] -= cost[r] ?? 0;
  let budget = 0;
  for (const r of RESOURCES) if (spare[r] > 0) budget += Math.floor(spare[r] / sfSupplyRate(state.starfarers, pid, r));
  if (budget < total) return null;
  const want = needR[0]!;
  const gives = RESOURCES.filter((r) => r !== want && spare[r] >= sfSupplyRate(state.starfarers, pid, r)).sort(
    (a, b) => spare[b] / sfSupplyRate(state.starfarers, pid, b) - spare[a] / sfSupplyRate(state.starfarers, pid, a),
  );
  for (const give of gives) {
    const a: Action = { type: 'bankTrade', playerId: pid, give, receive: want };
    if (isLegal(state, a)) return a;
  }
  return null;
}

function mainAction(state: StarfarersGame, pid: PlayerId): Action {
  const sf = state.starfarers;
  const end: Action = { type: 'endTurn', playerId: pid };
  const have = state.players.find((p) => p.id === pid)!.resources;
  // New Encounters: ship tokens are exchanged first.
  const token = neMainAction(state, pid);
  if (token) return token;
  const list = goals(state, pid);
  // Glorious Donation: ask the richest opponent for what the top goal lacks.
  if (sfHasEffect(sf.motherships[pid], 'donation') && !(sf.usedThisTurn?.[pid] ?? []).includes('donation') && list[0]) {
    const need = RESOURCES.find((r) => (missing(have, list[0]!.cost)[r] ?? 0) > 0);
    const target = state.players
      .filter((p) => p.id !== pid)
      .sort((a, b) => totalResources(b.resources) - totalResources(a.resources))[0];
    if (need && target && totalResources(target.resources) > 0) {
      const a: Action = { type: 'sfTravelers', playerId: pid, card: 'donation', target: target.id, resource: need };
      if (isLegal(state, a)) return a;
    }
  }
  // Ship Exchange: a ship with nothing to do as its kind becomes the other kind.
  if (sfHasEffect(sf.motherships[pid], 'shipExchange') && !(sf.usedThisTurn?.[pid] ?? []).includes('shipExchange')) {
    for (const ship of sf.ships.filter((s) => s.owner === pid && s.kind !== 'mission')) {
      const asOther: SfShip = { ...ship, kind: ship.kind === 'colony' ? 'trade' : 'colony' };
      const idle = ship.kind === 'colony' ? !colonyPlan(state, pid, ship) : !tradePlan(state, pid, ship);
      const useful = asOther.kind === 'colony' ? !!colonyPlan(state, pid, asOther) : !!tradePlan(state, pid, asOther);
      if (!idle || !useful) continue;
      const a: Action = { type: 'sfTravelers', playerId: pid, card: 'shipExchange', shipId: ship.id };
      if (isLegal(state, a)) return a;
    }
  }
  for (const g of list) {
    if (canAfford(have, g.cost) && isLegal(state, g.action)) return g.action;
  }
  // Trade toward the first goal that 1-2 supply trades would finish.
  for (const g of list.slice(0, 3)) {
    const t = supplyTradeToward(state, pid, g.cost);
    if (t) return t;
  }
  // Too many cards for the next 7: spend on any upgrade.
  if (totalResources(have) > 7) {
    const any = first(
      state,
      (['booster', 'freightPod', 'cannon'] as const).map((item) => ({ type: 'sfBuild' as const, playerId: pid, item })),
    );
    if (any) return any;
  }
  return end;
}

// ---------------------------------------------------------------------------
// Decisions.
// ---------------------------------------------------------------------------

/** Resources the player wants most (for picks), from its goals' shortfalls. */
function wanted(state: StarfarersGame, pid: PlayerId): Resource[] {
  const have = state.players.find((p) => p.id === pid)!.resources;
  const score: Record<Resource, number> = { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 0 };
  goals(state, pid).forEach((g, i) => {
    const m = missing(have, g.cost);
    for (const r of RESOURCES) score[r] += (m[r] ?? 0) * (4 - Math.min(3, i));
  });
  return [...RESOURCES].sort((a, b) => score[b] - score[a] || have[a] - have[b]);
}

/** The cards the player can best spare (for discards and gifts). */
function spareOrder(state: StarfarersGame, pid: PlayerId): Resource[] {
  const want = wanted(state, pid);
  const have = state.players.find((p) => p.id === pid)!.resources;
  return [...RESOURCES].filter((r) => have[r] > 0).sort((a, b) => want.indexOf(b) - want.indexOf(a) || have[b] - have[a]);
}

function pickCards(state: StarfarersGame, pid: PlayerId, n: number): Cost {
  const have = { ...state.players.find((p) => p.id === pid)!.resources };
  const out: Cost = {};
  for (let i = 0; i < n; i++) {
    const r = spareOrder({ ...state, players: state.players.map((p) => (p.id === pid ? { ...p, resources: have } : p)) }, pid)[0];
    if (!r) break;
    have[r] -= 1;
    out[r] = (out[r] ?? 0) + 1;
  }
  return out;
}

function upgradeToAdd(state: StarfarersGame, pid: PlayerId): SfUpgradeKind | null {
  const sf = state.starfarers;
  const ms = sf.motherships[pid]!;
  const up = upgradeTargets(sf, pid);
  const order: SfUpgradeKind[] = [];
  if (ms.boosters < 2) order.push('booster');
  if (sfFreightPods(sf, pid) < podsNeeded(sf, pid)) order.push('freightPod');
  if (up.cannon) order.push('cannon');
  if (up.freightPod) order.push('freightPod');
  order.push('booster', 'freightPod', 'cannon');
  return order.find((k) => canAddUpgrade(sf, pid, k)) ?? null;
}

function upgradeToRemove(state: StarfarersGame, pid: PlayerId): SfUpgradeKind | null {
  const ms = state.starfarers.motherships[pid]!;
  const up = upgradeTargets(state.starfarers, pid);
  const order: SfUpgradeKind[] = up.cannon ? ['booster', 'freightPod', 'cannon'] : ['cannon', 'booster', 'freightPod'];
  return order.find((k) => ms[SF_UPGRADE_FIELD[k]] > 0) ?? null;
}

function encounterAnswer(state: StarfarersGame, pid: PlayerId, cardId: string): Action {
  const card = SF_ENCOUNTER_CARDS[cardId]!;
  const sf = state.starfarers;
  if (card.answer === 'ok') return { type: 'sfResolveEncounter', playerId: pid, choiceIndex: 0 };
  const handN = totalResources(state.players.find((p) => p.id === pid)!.resources);
  const fame = sf.motherships[pid]!.fameMedalPieces;
  if (card.answer === 'number') {
    let n: number;
    if (fame <= 1) n = 0;
    else if (handN >= 2) n = handN > 7 ? Math.min(3, handN) : 2;
    else if (handN === 1) n = fame % 2 === 1 ? 1 : 0;
    else n = 0;
    n = Math.min(n, card.results.length - 1, handN);
    return { type: 'sfResolveEncounter', playerId: pid, choiceIndex: n, ...(card.gift ? { gift: pickCards(state, pid, n) } : {}) };
  }
  // Yes / no: the space pirate — flee unless we clearly out-gun the right neighbour.
  const right = sfRightOf(state, pid);
  const edge = sfCannons(sf, pid) + sfEffectCount(sf.motherships[pid], 'encounterStrength') - sfCannons(sf, right);
  const escape = sf.motherships[pid]!.boosters >= sf.motherships[right]!.boosters;
  return { type: 'sfResolveEncounter', playerId: pid, choiceIndex: edge >= 2 || (!escape && edge >= 0) ? 1 : 0 };
}

function decide(state: StarfarersGame, pid: PlayerId, head: SfPending): Action {
  switch (head.kind) {
    case 'encounter':
      return encounterAnswer(state, pid, head.cardId);
    case 'giveResource':
      return { type: 'sfDecide', playerId: pid, resource: spareOrder(state, pid)[0] ?? 'sheep' };
    case 'takeResources': {
      const want = wanted(state, pid);
      const res: Cost = {};
      for (let i = 0; i < head.count; i++) {
        const r = want[i % 2] ?? 'ore';
        res[r] = (res[r] ?? 0) + 1;
      }
      return { type: 'sfDecide', playerId: pid, resources: head.only ? { [head.only]: head.count } : res };
    }
    case 'addUpgrade':
      return { type: 'sfDecide', playerId: pid, upgrade: upgradeToAdd(state, pid) ?? 'booster' };
    case 'removeUpgrade':
      return { type: 'sfDecide', playerId: pid, upgrade: upgradeToRemove(state, pid) ?? 'booster' };
    case 'targetedEncounter':
      // Skip a black ball's encounter (keeps Space Jump out either way): never seek one.
      return { type: 'sfDecide', playerId: pid, accept: false };
    case 'donation': {
      const from = head.from;
      const close = calculateVictoryPoints(state, from, true) >= state.settings.victoryPointsToWin - 2;
      return { type: 'sfDecide', playerId: pid, accept: !close };
    }
    default:
      // The New Encounters decisions.
      return (
        neDecision(state, pid, head, {
          spare: () => spareOrder(state, pid)[0],
          removeUpgrade: () => upgradeToRemove(state, pid),
          addUpgrade: () => upgradeToAdd(state, pid),
        }) ?? { type: 'sfDecide', playerId: pid, accept: false }
      );
  }
}

// ---------------------------------------------------------------------------
// 5-6 set-up.
// ---------------------------------------------------------------------------

function setupAction(state: StarfarersGame, pid: PlayerId): Action | null {
  const sf = state.starfarers;
  const setup = sf.setup!;
  if (setup.round === 1 || setup.round === 2) {
    const have = producedResources(sf, pid);
    let best: { node: string; v: number } | null = null;
    for (const sys of sf.systems) {
      if (!sys.isHome) continue;
      for (const site of sys.sites) {
        if (site.owner || site.blockedByNeutral || !site.nodeId) continue;
        let v = 0;
        for (const i of site.planetIndices) {
          const p = sys.planets[i]!;
          v += pips(p.number) + pips(p.number2) + (have.has(p.resource) ? 0 : 1.5);
        }
        if (!best || v > best.v) best = { node: site.nodeId, v };
      }
    }
    return best ? { type: 'sfSetup', playerId: pid, nodeId: (best as { node: string }).node } : null;
  }
  if (setup.round === 3) {
    for (const sys of sf.systems) {
      for (const site of sys.sites) {
        if (site.owner !== pid || !site.nodeId) continue;
        const free = (sf.spaceNodes[site.nodeId]?.neighbors ?? [])
          .filter((n) => !sfOccupied(sf, n))
          .sort((a, b) => sf.spaceNodes[a]!.y - sf.spaceNodes[b]!.y);
        if (free[0]) {
          const a: Action = { type: 'sfSetup', playerId: pid, nodeId: site.nodeId, shipNodeId: free[0], shipKind: 'colony' };
          if (isLegal(state, a)) return a;
        }
      }
    }
    return null;
  }
  for (const u of ['booster', 'freightPod', 'cannon'] as SfUpgradeKind[]) {
    const a: Action = { type: 'sfSetup', playerId: pid, upgrade: u };
    if (isLegal(state, a)) return a;
  }
  return null;
}

// ---------------------------------------------------------------------------

export function chooseStarfarersGameAction(
  state: StarfarersGame,
  playerId: PlayerId,
  rollDice: () => [number, number],
): Action | null {
  if (getActingPlayerId(state) !== playerId) return null;
  const sf = state.starfarers;
  switch (state.phase) {
    case 'sfSetup':
      return setupAction(state, playerId);
    case 'rollOrPlayKnight':
      return { type: 'rollDice', playerId, dice: rollDice() };
    case 'discard': {
      const need = state.discardState?.required[playerId] ?? 0;
      return { type: 'discard', playerId, resources: pickCards(state, playerId, need) };
    }
    case 'stealResource': {
      const victims = state.players
        .filter(
          (p) => p.id !== playerId && totalResources(p.resources) > 0 && !sfHasEffect(sf.motherships[p.id], 'noSteal'),
        )
        .sort(
          (a, b) =>
            calculateVictoryPoints(state, b.id, false) - calculateVictoryPoints(state, a.id, false) ||
            totalResources(b.resources) - totalResources(a.resources),
        );
      return { type: 'stealResource', playerId, stealFrom: victims[0]?.id ?? null };
    }
    case 'sfDecision': {
      const head = sf.pending?.[0];
      return head ? decide(state, playerId, head) : null;
    }
    case 'main':
      return mainAction(state, playerId);
    case 'sfFlight':
      return flightAction(state, playerId);
    default:
      return null;
  }
}

