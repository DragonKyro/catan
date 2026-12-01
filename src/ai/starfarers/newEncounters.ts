// Heuristic AI for the Catan: Starfarers – New Encounters scenarios (The
// Pirate Hog Kahm, The Space Amoebas, The Lost People), hooked into the base
// AI (game.ts): mission ship plans and actions, the scenario decisions, the
// mission ship and ship tokens in the trade & build phase. Public
// information only: never the location card pile, the research deck, the
// face-down discs, the decks or the RNG. Every action goes through the
// reducer before it's returned.

import type { Action, GameState, PlayerId, Resource, SfAmoebaId, SfPending, SfShip, SfUpgradeKind, StarfarersState } from '@/game/types';
import { RESOURCES } from '@/game/types';
import { applyAction } from '@/game/engine';
import { SF_FRIENDSHIP_CARDS } from '@/game/modules/starfarers/catalogue';
import { SF_RESEARCH_CARD_BY_ID, hogPodCapacity } from '@/game/modules/starfarers/neCards';
import { sfScenarioHooks } from '@/game/modules/starfarers/newEncounters';
import { canAddUpgrade } from '@/game/modules/starfarers/rules';
import { exchangeableTokens, freeSpaceportSites, jumpTargets } from '@/game/modules/starfarers/neShared';
import { hogAttackBlocker, hogBaseCorners, hogColonySites, hogDiplomatsDock, hogPodSources, hogRoomOn } from '@/game/modules/starfarers/hogKahm';
import { AMOEBA_IDS, amoebaAt, amoebaMoveTargets, amoebaToYouTargets, amoebasActive, inAmoebaZone, scanBlocker } from '@/game/modules/starfarers/amoebas';
import { lpArtifactPlanets, lpPickupBlocker, lpScientistsDock } from '@/game/modules/starfarers/lostPeople';
import { hexCorners } from '@/game/modules/starfarers/neBoards';
import { sfCanEndAt, sfDistances, sfFreightPods, sfNodesAdjacentToSystem, sfSiteAt } from '@/game/modules/starfarers/queries';
import type { StarfarersGame } from '@/game/modules/starfarers/state';

type G = StarfarersGame;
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

export function isNewEncounters(sf: StarfarersState): boolean {
  return sf.scenarioId === 'hogKahm' || sf.scenarioId === 'spaceAmoebas' || sf.scenarioId === 'lostPeople';
}

const mineMission = (sf: StarfarersState, pid: PlayerId) => sf.ships.find((s) => s.owner === pid && s.kind === 'mission');

// ---------------------------------------------------------------------------
// Mission ship plans (Flight phase).
// ---------------------------------------------------------------------------

export interface NePlan {
  target: string;
  // The target is a spot to fly onto or over (a docking point, a colony);
  // the ship acts there and flies on.
  passOver: boolean;
}

function nearest(sf: StarfarersState, from: string, targets: Iterable<string>): { node: string; d: number } | null {
  const dist = sfDistances(sf, from);
  let best: { node: string; d: number } | null = null;
  for (const t of targets) {
    const d = dist.get(t);
    if (d === undefined) continue;
    if (!best || d < best.d || (d === best.d && t < best.node)) best = { node: t, d };
  }
  return best;
}

function podSourceNodes(sf: StarfarersState, pid: PlayerId): string[] {
  const h = sf.hogKahm!;
  const out = new Set<string>();
  if (h.asteroidPods > 0) for (const n of hexCorners(sf.spaceNodes, h.asteroidHexId)) out.add(n);
  for (const s of sf.systems) {
    if (!s.planets.some((p) => p.tokens > 0)) continue;
    for (const n of sfNodesAdjacentToSystem(sf, s)) {
      if (hogPodSources(sf, pid, n).some((x) => x.from === 'planet')) out.add(n);
    }
  }
  for (const [siteId, n] of Object.entries(h.colonyPods)) {
    if (n <= 0) continue;
    const site = sf.systems.flatMap((s) => s.sites).find((x) => x.id === siteId);
    if (site?.owner === pid && site.nodeId) out.add(site.nodeId);
  }
  return [...out];
}

function hogPlan(state: G, pid: PlayerId, ship: SfShip): NePlan | null {
  const sf = state.starfarers;
  const h = sf.hogKahm!;
  const dock = hogDiplomatsDock(sf);
  const room = hogRoomOn(sf, ship);
  const sources = room > 0 ? podSourceNodes(sf, pid) : [];
  const near = nearest(sf, ship.nodeId, sources);
  if (ship.cargo > 0 && dock && h.locationCard && (room === 0 || !near || near.d > 4)) return { target: dock, passOver: true };
  if (near) return { target: near.node, passOver: true };
  if (ship.cargo > 0 && dock && h.locationCard) return { target: dock, passOver: true };
  // Nothing to carry: attack Hog Kahm's base.
  if (h.baseHexId && hogAttackBlocker(sf, { ...ship, nodeId: hogBaseCorners(sf)[0] ?? ship.nodeId, moved: true }) === null) {
    const n = nearest(sf, ship.nodeId, hogBaseCorners(sf));
    if (n) return { target: n.node, passOver: true };
  }
  return null;
}

function amoebaPlan(state: G, ship: SfShip): NePlan | null {
  const sf = state.starfarers;
  if (!amoebasActive(sf)) return null;
  // A legal stop inside the zone within 1-3 intersections of an amoeba.
  const goals = new Set<string>();
  for (const id of AMOEBA_IDS) {
    for (const [node, d] of sfDistances({ ...sf, blockedNodes: [] }, amoebaAt(sf, id), 3)) {
      if (d < 1 || node === ship.nodeId) continue;
      if (!inAmoebaZone(sf, node) || !sfCanEndAt(sf, { ...ship, startNodeId: undefined }, node)) continue;
      goals.add(node);
    }
  }
  const n = nearest(sf, ship.nodeId, goals);
  return n ? { target: n.node, passOver: false } : null;
}

function lpPlan(state: G, pid: PlayerId, ship: SfShip): NePlan | null {
  const sf = state.starfarers;
  if (sf.lostPeople!.finished.includes(pid)) return null;
  const dock = lpScientistsDock(sf);
  if (ship.cargo > 0) return dock ? { target: dock, passOver: true } : null;
  const goals = new Set<string>();
  for (const s of sf.systems) {
    if (!s.planets.some((p) => p.tokens > 0)) continue;
    for (const n of sfNodesAdjacentToSystem(sf, s)) if (lpArtifactPlanets(sf, n).length > 0) goals.add(n);
  }
  const n = nearest(sf, ship.nodeId, goals);
  return n ? { target: n.node, passOver: true } : null;
}

/** Where this player's mission ship should fly (null: explore, like the other ships). */
export function neMissionPlan(state: G, pid: PlayerId, ship: SfShip): NePlan | null {
  const sf = state.starfarers;
  if (sf.hogKahm) return hogPlan(state, pid, ship);
  if (sf.amoebas) return amoebaPlan(state, ship);
  if (sf.lostPeople) return lpPlan(state, pid, ship);
  return null;
}

/**
 * The next step toward a fly-over target: along a shortest path when the
 * ship can get there and on this flight (with a step to spare off a spot it
 * can't stop on); null to fall back to the base planner.
 */
export function stepTowards(state: G, ship: SfShip, plan: NePlan): Action | null {
  const sf = state.starfarers;
  if (ship.mpLeft <= 0 || ship.nodeId === plan.target) return null;
  const back = sfDistances(sf, plan.target);
  const d = back.get(ship.nodeId);
  if (d === undefined) return null;
  const spare = plan.passOver && !sfCanEndAt(sf, { ...ship, startNodeId: undefined }, plan.target) ? 1 : 0;
  if (d + spare > ship.mpLeft) return null;
  for (const n of [...(sf.spaceNodes[ship.nodeId]?.neighbors ?? [])].sort()) {
    if (back.get(n) !== d - 1) continue;
    const a: Action = { type: 'sfMoveShip', playerId: ship.owner, shipId: ship.id, toNodeId: n };
    if (isLegal(state, a)) return a;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Mission actions where a ship stands.
// ---------------------------------------------------------------------------

function deliverAction(state: G, pid: PlayerId, ship: SfShip): Action | null {
  const card = state.starfarers.hogKahm?.locationCard;
  if (!card) return null;
  const want = upgradeOrder(state, pid);
  const free = card.spaces.map((s, i) => ({ s, i })).filter((x) => !x.s.covered);
  free.sort((a, b) => want.indexOf(a.s.reward) - want.indexOf(b.s.reward));
  for (const { s, i } of free) {
    const take = canAddUpgrade(state.starfarers, pid, s.reward);
    const a: Action = { type: 'sfMission', playerId: pid, kind: 'deliverPods', shipId: ship.id, space: i, reward: take };
    if (isLegal(state, a)) return a;
  }
  return null;
}

/** A scenario mission the ship can carry out where it stands now. */
export function neMissionAction(state: G, pid: PlayerId, ship: SfShip): Action | null {
  const sf = state.starfarers;
  const m = (kind: Extract<Action, { type: 'sfMission' }>['kind']): Action => ({ type: 'sfMission', playerId: pid, kind, shipId: ship.id });
  if (sf.hogKahm) {
    if (ship.moved && hogAttackBlocker(sf, ship) === null) {
      const a = m('attackHogKahm');
      if (isLegal(state, a)) return a;
    }
    if (ship.kind !== 'mission') return null;
    if (ship.cargo > 0 && ship.nodeId === hogDiplomatsDock(sf)) {
      const d = deliverAction(state, pid, ship);
      if (d) return d;
    }
    return first(state, [m('pickupPod')]);
  }
  if (ship.kind !== 'mission') return null;
  if (sf.amoebas) {
    if (!ship.moved || scanBlocker(sf, ship) !== null) return null;
    // Scan where the drone stands: it's a legal end within range.
    return first(state, [m('scanAmoeba')]);
  }
  if (sf.lostPeople) {
    if (ship.cargo > 0 && ship.nodeId === lpScientistsDock(sf)) return first(state, [m('deliverArtifact')]);
    if (lpPickupBlocker(sf, ship) === null) return first(state, [m('pickupArtifact')]);
  }
  return null;
}

// ---------------------------------------------------------------------------
// Trade & build.
// ---------------------------------------------------------------------------

/** Ship tokens are exchanged as soon as possible (the phase can't end before). */
export function neMainAction(state: G, pid: PlayerId): Action | null {
  const sf = state.starfarers;
  for (const kind of exchangeableTokens(sf, pid)) {
    const item = kind === 'colony' ? 'colonyShip' : kind === 'trade' ? 'tradeShip' : 'missionShip';
    const nodeId = bestSpaceportSite(sf, pid);
    const a: Action = { type: 'sfBuild', playerId: pid, item, fromToken: true, ...(nodeId ? { nodeId } : {}) };
    if (isLegal(state, a)) return a;
  }
  return null;
}

/** Extra trade & build goals of the scenario (in priority order, after the base AI's first colony ship). */
export function neGoals(state: G, pid: PlayerId): Array<{ action: Action; cost: Cost }> {
  const sf = state.starfarers;
  const out: Array<{ action: Action; cost: Cost }> = [];
  const cost = sfScenarioHooks(sf).missionShipCost;
  if (!cost) return out;
  const mission = mineMission(sf, pid);
  const useful =
    sf.hogKahm !== undefined ? !sf.hogKahm.drivenOff : sf.amoebas !== undefined ? amoebasActive(sf) : !sf.lostPeople!.finished.includes(pid);
  if (!mission && useful && freeSpaceportSites(sf, pid).length > 0) {
    out.push({ action: { type: 'sfBuild', playerId: pid, item: 'missionShip', nodeId: bestSpaceportSite(sf, pid) }, cost });
  }
  // A corvette needs freight pods to carry escape pods.
  if (sf.hogKahm && mission && sfFreightPods(sf, pid) < 2 && canAddUpgrade(sf, pid, 'freightPod')) {
    out.push({ action: { type: 'sfBuild', playerId: pid, item: 'freightPod' }, cost: { ore: 2 } });
  }
  return out;
}

function bestSpaceportSite(sf: StarfarersState, pid: PlayerId): string | undefined {
  return [...freeSpaceportSites(sf, pid)].sort((a, b) => (sf.spaceNodes[a]?.y ?? 0) - (sf.spaceNodes[b]?.y ?? 0) || (a < b ? -1 : 1))[0];
}

// ---------------------------------------------------------------------------
// Decisions.
// ---------------------------------------------------------------------------

function upgradeOrder(state: G, pid: PlayerId): SfUpgradeKind[] {
  const sf = state.starfarers;
  const ms = sf.motherships[pid]!;
  const order: SfUpgradeKind[] = [];
  if (sf.hogKahm && hogPodCapacity(sfFreightPods(sf, pid)) < 3) order.push('freightPod');
  if (ms.boosters < 3) order.push('booster');
  if (sf.hogKahm && ms.cannons < 4) order.push('cannon');
  order.push('freightPod', 'booster', 'cannon');
  return [...new Set(order)];
}

function researchScore(state: G, pid: PlayerId, cardId: string): number {
  const c = SF_RESEARCH_CARD_BY_ID[cardId];
  if (!c) return 0;
  return c.fame + c.upgrades.filter((u) => canAddUpgrade(state.starfarers, pid, u)).length * 1.5;
}

/** Our pieces whose loss an amoeba on `nodeId` would cost us (and an opponent's). */
function amoebaHarm(sf: StarfarersState, pid: PlayerId, nodeId: string): number {
  let v = 0;
  for (const s of sf.ships) if (s.nodeId === nodeId) v += s.owner === pid ? -3 : 1;
  const at = sfSiteAt(sf, nodeId);
  if (at?.site.owner) v += at.site.owner === pid ? -4 : 1.5;
  const out = sf.outposts.find((o) => o.nodeId === nodeId);
  if (out && out.stations.length > 0) v += out.stations[0] === pid ? -4 : 1.5;
  return v;
}

export function neDecision(
  state: G,
  pid: PlayerId,
  head: SfPending,
  helpers: { spare: () => Resource | undefined; removeUpgrade: () => SfUpgradeKind | null; addUpgrade: () => SfUpgradeKind | null },
): Action | null {
  const sf = state.starfarers;
  const decide = (extra: Omit<Extract<Action, { type: 'sfDecide' }>, 'type' | 'playerId'>): Action => ({ type: 'sfDecide', playerId: pid, ...extra });
  switch (head.kind) {
    case 'neFreeShip': {
      const nodeId = bestSpaceportSite(sf, pid);
      const want = head.shipKind !== 'trade' || sf.outposts.some((o) => o.stations.length < 5 && sfFreightPods(sf, pid) > o.stations.length);
      return first(state, [want && nodeId ? decide({ nodeId }) : null, decide({ accept: false })]);
    }
    case 'neJump': {
      const ships = sf.ships.filter((s) => s.owner === pid && s.kind === head.shipKind);
      for (const ship of ships) {
        const targets = jumpTargets(state, ship);
        if (targets.length === 0) continue;
        const plan = ship.kind === 'mission' ? neMissionPlan(state, pid, ship) : null;
        let goal: string | undefined;
        if (plan) goal = plan.target;
        else if (ship.kind === 'trade') {
          goal = sf.outposts.find((o) => o.stations.length < 5 && sfFreightPods(sf, pid) > o.stations.length && !(o.id === 'lostPeople' && o.stations.includes(pid)))?.nodeId;
        }
        if (!goal) continue;
        const dist = sfDistances({ ...sf, blockedNodes: [] }, goal);
        const best = [...targets].sort((a, b) => (dist.get(a) ?? 99) - (dist.get(b) ?? 99) || (a < b ? -1 : 1))[0]!;
        const here = dist.get(ship.nodeId) ?? 99;
        if ((dist.get(best) ?? 99) >= here) continue;
        const a = decide({ shipId: ship.id, nodeId: best });
        if (isLegal(state, a)) return a;
      }
      return decide({ accept: false });
    }
    case 'hogPodAtColony': {
      const mission = mineMission(sf, pid);
      const sites = hogColonySites(sf, pid);
      const byNode = (siteId: string) => sf.systems.flatMap((s) => s.sites).find((x) => x.id === siteId)?.nodeId;
      const dist = mission ? sfDistances(sf, mission.nodeId) : null;
      const sorted = [...sites].sort((a, b) => (dist?.get(byNode(a) ?? '') ?? 99) - (dist?.get(byNode(b) ?? '') ?? 99) || (a < b ? -1 : 1));
      return first(state, sorted.map((siteId) => decide({ siteId })));
    }
    case 'amoebaMove': {
      // Bring an amoeba within scanning range of our drone ship; otherwise leave them.
      const drone = mineMission(sf, pid);
      if (drone) {
        const dist = sfDistances({ ...sf, blockedNodes: [] }, drone.nodeId, 3);
        for (const id of AMOEBA_IDS) {
          for (const n of amoebaMoveTargets(sf, id, head.min, head.max)) {
            const d = dist.get(n);
            if (d === undefined || d < 2 || amoebaHarm(sf, pid, n) < 0) continue;
            const a = decide({ amoeba: id, nodeId: n });
            if (isLegal(state, a)) return a;
          }
        }
      }
      return decide({ accept: false });
    }
    case 'amoebaToYou': {
      const options = amoebaToYouTargets(sf, pid)
        .map((t) => ({ ...t, v: amoebaHarm(sf, pid, t.nodeId) }))
        .sort((a, b) => b.v - a.v || (a.nodeId < b.nodeId ? -1 : 1));
      return first(state, options.map((t) => decide({ amoeba: t.amoeba as SfAmoebaId, nodeId: t.nodeId })));
    }
    case 'amoebaResearch': {
      const cards = [...(sf.amoebas?.researchFaceUp ?? [])].sort((a, b) => researchScore(state, pid, b) - researchScore(state, pid, a));
      return first(state, cards.map((cardId) => decide({ cardId })));
    }
    case 'neInfrastructure': {
      const r = helpers.spare();
      const u = helpers.removeUpgrade();
      return first(state, [r ? decide({ resource: r }) : null, u ? decide({ upgrade: u }) : null, ...RESOURCES.map((x) => decide({ resource: x }))]);
    }
    case 'neReturnFriendship': {
      const own = sf.motherships[pid]!.friendshipCards.filter((c) => SF_FRIENDSHIP_CARDS[c]?.alien === head.alien);
      return first(state, [...own].reverse().map((cardId) => decide({ cardId })));
    }
    case 'lpUpgradeOrFame': {
      const u = helpers.addUpgrade();
      return first(state, [u ? decide({ upgrade: u }) : null, decide({ accept: false })]);
    }
    default:
      return null;
  }
}
