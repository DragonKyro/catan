// New Encounters Scenario 1: The Pirate Hog Kahm (New Encounters pp. 4-10).
//
// Escape pods start on the asteroid (2 per player) and appear on defeated
// pirate bases (1 per player) and next to colonies (encounter cards). A
// corvette (the mission ship, 1 ore + 1 fuel + 1 carbon) picks them up while
// flying onto / over an intersection next to them — as many as its owner's
// freight pods allow — and delivers them over the Diplomats' docking point:
// each covers a reward space of the face-up location card (its upgrade or a
// fame medal piece). A full card is removed and the next one revealed; the
// first numbered card brings Hog Kahm's base onto the hex with that location
// marker. Ships flying onto / over an intersection next to the base may
// attack it (once per location): their combat die shows their cannons, the
// reinforcement tokens add pips. He flees when a new location card is
// revealed or his base's fields are full, rewarding the attackers.

import type {
  PlayerId,
  SfDecideAction,
  SfDisc,
  SfDiscIcon,
  SfHogKahmState,
  SfHogLocationCard,
  SfMissionAction,
  SfPending,
  SfPlanetarySystem,
  SfShip,
  StarfarersState,
} from '../../types';
import { shuffle } from '../../rng';
import { HOG_ESCAPE_PODS, HOG_REINFORCEMENTS, hogLocationRewards, hogPodCapacity, neEncounterDeckList } from './neCards';
import { HOG_ASTEROID_HEX, HOG_LOCATION_MARKERS, hexCorners } from './neBoards';
import { addFame, canAddUpgrade, changeUpgrade } from './rules';
import { patchStarfarers, pushStarfarersEvents, type StarfarersGame } from './state';
import { sfCannons, sfFreightPods, sfPlanetsAt, sfSiteAt } from './queries';
import { pushPendingNe, type Events } from './neShared';
import type { SfNeOutcome } from './catalogue';

type G = StarfarersGame;

function hog(state: G): SfHogKahmState {
  const h = state.starfarers.hogKahm;
  if (!h) throw new Error('Not in The Pirate Hog Kahm scenario');
  return h;
}

function patchHog(state: G, fn: (h: SfHogKahmState) => SfHogKahmState): G {
  return patchStarfarers(state, (sf) => ({ ...sf, hogKahm: fn(sf.hogKahm!) }));
}

function locationCard(number: number | null): SfHogLocationCard {
  return {
    id: number === null ? 'asteroid' : `location-${number}`,
    number,
    spaces: hogLocationRewards(number).map((reward) => ({ reward, covered: false })),
  };
}

// ---------------------------------------------------------------------------
// Set-up (p. 7).
// ---------------------------------------------------------------------------

export function hogInit(sf: StarfarersState, playerIds: PlayerId[], rngState: number): [StarfarersState, number] {
  let rng = rngState;
  let deck: number[];
  [deck, rng] = shuffle(rng, [1, 2, 3, 4, 5, 6]);
  const pods = Math.min(HOG_ESCAPE_PODS, 2 * playerIds.length);
  const hogKahm: SfHogKahmState = {
    asteroidHexId: HOG_ASTEROID_HEX,
    asteroidNodeId: hexCorners(sf.spaceNodes, HOG_ASTEROID_HEX)[0]!,
    asteroidPods: pods,
    podSupply: HOG_ESCAPE_PODS - pods,
    colonyPods: {},
    locationMarkers: { ...HOG_LOCATION_MARKERS },
    locationCard: locationCard(null),
    locationDeck: deck,
    baseHexId: null,
    baseSystemId: null,
    baseFields: playerIds.length >= 4 ? 3 : 2,
    attackers: [],
    reinforcementSupply: { ...HOG_REINFORCEMENTS },
    reinforcements: {},
    drivenOff: false,
  };
  return [{ ...sf, hogKahm }, rng];
}

/**
 * p. 7: "Replace the 2 ice planet number discs with the 2 new pirate base
 * number discs" ('2' and '3').
 * ASSUMPTION: the new discs' backs (a plain and a hexagon icon) are matched
 * to our two ice discs: the plain-icon one becomes the '2', the starred one
 * (the far sectors) the '3'.
 */
export function hogDisc(disc: SfDisc, icon: SfDiscIcon): SfDisc {
  if (disc.kind !== 'ice') return disc;
  return { kind: 'pirate', req: icon.endsWith('Star') ? 3 : 2 };
}

export function hogEncounterDeck(): string[] {
  return neEncounterDeckList('hogKahm');
}

// ---------------------------------------------------------------------------
// Defeating a pirate base (p. 7): lose 1 cannon, then 1 escape pod per player on the planet.
// ---------------------------------------------------------------------------

export function hogPirateDefeated(state: G, pid: PlayerId, systemId: string, planetIndex: number, kind: string): G {
  if (kind !== 'pirate') return state;
  let next = state;
  const events: Events = [];
  if (next.starfarers.motherships[pid]!.cannons > 0) {
    next = changeUpgrade(next, pid, 'cannon', -1);
    events.push({ playerId: pid, text: 'lost 1 cannon in the fight with the pirate base' });
  }
  const h = hog(next);
  const pods = Math.min(h.podSupply, next.players.length);
  if (pods > 0) {
    next = patchStarfarers(next, (sf) => ({
      ...sf,
      hogKahm: { ...sf.hogKahm!, podSupply: sf.hogKahm!.podSupply - pods },
      systems: sf.systems.map((s) =>
        s.id === systemId
          ? { ...s, planets: s.planets.map((p, i) => (i === planetIndex ? { ...p, tokens: p.tokens + pods } : p)) as SfPlanetarySystem['planets'] }
          : s,
      ),
    }));
    events.push({ playerId: pid, text: `${pods} escape pod${pods === 1 ? '' : 's'} fled the pirate base` });
  }
  return pushStarfarersEvents(next, events);
}

// ---------------------------------------------------------------------------
// Picking up and delivering escape pods (pp. 3, 8).
// ---------------------------------------------------------------------------

/** Escape pods this corvette can still take aboard. */
export function hogRoomOn(sf: StarfarersState, ship: SfShip): number {
  if (ship.kind !== 'mission') return 0;
  return Math.max(0, hogPodCapacity(sfFreightPods(sf, ship.owner)) - ship.cargo);
}

export type HogPodSource = { from: 'asteroid' } | { from: 'planet'; systemId: string; planetIndex: number } | { from: 'colony'; siteId: string };

/** Escape pods within reach of a ship standing on `nodeId` (its owner's colony pods only). */
export function hogPodSources(sf: StarfarersState, owner: PlayerId, nodeId: string): HogPodSource[] {
  const h = sf.hogKahm;
  if (!h) return [];
  const out: HogPodSource[] = [];
  if (h.asteroidPods > 0 && (sf.spaceNodes[nodeId]?.hexIds ?? []).includes(h.asteroidHexId)) out.push({ from: 'asteroid' });
  for (const { system, index } of sfPlanetsAt(sf, nodeId)) {
    if (system.planets[index]!.tokens > 0) out.push({ from: 'planet', systemId: system.id, planetIndex: index });
  }
  const at = sfSiteAt(sf, nodeId);
  if (at && at.site.owner === owner && (h.colonyPods[at.site.id] ?? 0) > 0) out.push({ from: 'colony', siteId: at.site.id });
  return out;
}

function pickup(state: G, action: SfMissionAction, ship: SfShip): G {
  const sf = state.starfarers;
  if (ship.kind !== 'mission') throw new Error('Escape pods may only be transported on a corvette');
  if (!ship.moved) throw new Error('Move your corvette onto or over an intersection next to the escape pods');
  if (hogRoomOn(sf, ship) <= 0) throw new Error('Your freight pods are not enough to carry another escape pod');
  const sources = hogPodSources(sf, ship.owner, ship.nodeId).filter((s) => {
    if (action.from && s.from !== action.from) return false;
    if (s.from === 'planet' && action.systemId && (s.systemId !== action.systemId || (action.planetIndex !== undefined && s.planetIndex !== action.planetIndex))) return false;
    if (s.from === 'colony' && action.siteId && s.siteId !== action.siteId) return false;
    if (action.systemId && s.from !== 'planet') return false;
    return true;
  });
  const src = sources[0];
  if (!src) throw new Error('No escape pods next to your corvette');
  let next = patchStarfarers(state, (cur) => {
    const h = cur.hogKahm!;
    return {
      ...cur,
      ships: cur.ships.map((s) => (s.id === ship.id ? { ...s, cargo: s.cargo + 1 } : s)),
      hogKahm:
        src.from === 'asteroid'
          ? { ...h, asteroidPods: h.asteroidPods - 1 }
          : src.from === 'colony'
            ? { ...h, colonyPods: { ...h.colonyPods, [src.siteId]: (h.colonyPods[src.siteId] ?? 0) - 1 } }
            : h,
      systems:
        src.from === 'planet'
          ? cur.systems.map((s) =>
              s.id === src.systemId
                ? { ...s, planets: s.planets.map((p, i) => (i === src.planetIndex ? { ...p, tokens: p.tokens - 1 } : p)) as SfPlanetarySystem['planets'] }
                : s,
            )
          : cur.systems,
    };
  });
  const where = src.from === 'asteroid' ? 'the asteroid' : src.from === 'colony' ? 'their colony' : 'a planet';
  next = pushStarfarersEvents(next, [{ playerId: ship.owner, text: `picked up an escape pod at ${where}` }]);
  return next;
}

export function hogDiplomatsDock(sf: StarfarersState): string | undefined {
  return sf.outposts.find((o) => o.id === 'diplomats')?.nodeId;
}

function deliver(state: G, action: SfMissionAction, ship: SfShip): G {
  const sf = state.starfarers;
  const h = hog(state);
  if (ship.kind !== 'mission' || ship.cargo <= 0) throw new Error('Your corvette carries no escape pods');
  if (ship.nodeId !== hogDiplomatsDock(sf) || !ship.moved) throw new Error("Fly your corvette over the Diplomats' docking point to deliver");
  const card = h.locationCard;
  if (!card) throw new Error('There is no location card left');
  const free = card.spaces.map((s, i) => (s.covered ? -1 : i)).filter((i) => i >= 0);
  const space = action.space ?? free[0]!;
  if (!free.includes(space)) throw new Error('Cover a free reward space of the location card');
  const pid = ship.owner;
  const reward = card.spaces[space]!.reward;
  const takeItem = action.reward !== false;
  if (takeItem && !canAddUpgrade(sf, pid, reward)) throw new Error(`Your mothership can't take another ${reward}: take a fame medal piece`);
  let next = patchStarfarers(state, (cur) => ({
    ...cur,
    ships: cur.ships.map((s) => (s.id === ship.id ? { ...s, cargo: s.cargo - 1 } : s)),
    hogKahm: {
      ...cur.hogKahm!,
      locationCard: { ...card, spaces: card.spaces.map((s, i) => (i === space ? { ...s, covered: true } : s)) },
    },
  }));
  next = takeItem ? changeUpgrade(next, pid, reward, 1) : addFame(next, pid, 1);
  next = pushStarfarersEvents(next, [
    { playerId: pid, text: `delivered an escape pod to the Diplomats and took ${takeItem ? `a ${reward}` : 'a fame medal piece'}` },
  ]);
  if (next.starfarers.hogKahm!.locationCard!.spaces.every((s) => s.covered)) next = nextLocation(next);
  return next;
}

/** A location card is full: remove it, the pods go back, reveal the next (p. 8); Hog Kahm appears / flees (pp. 9-10). */
function nextLocation(state: G): G {
  const h = hog(state);
  const done = h.locationCard!;
  let next = patchHog(state, (x) => ({ ...x, podSupply: x.podSupply + done.spaces.length, locationCard: null }));
  const events: Events = [];
  const deck = [...h.locationDeck];
  const n = deck.pop();
  if (n === undefined) {
    // No card left: Hog Kahm is driven off for good.
    // ASSUMPTION: the book doesn't say when; it's when the last location card
    // is full (he flees from it as in case a), with nothing left to deliver to.
    if (h.baseHexId) next = flee(next, false);
    next = patchHog(next, (x) => ({ ...x, baseHexId: null, drivenOff: true, locationDeck: [] }));
    return pushStarfarersEvents(next, [{ playerId: state.playerOrder[state.currentPlayerIndex]!, text: 'Hog Kahm is driven out of the quadrant!' }]);
  }
  // a) A new location card is revealed: he flees from where he is.
  if (h.baseHexId) next = flee(next, false);
  const hex = h.locationMarkers[n] ?? null;
  const markers = { ...h.locationMarkers };
  delete markers[n];
  next = patchHog(next, (x) => ({ ...x, locationDeck: deck, locationCard: locationCard(n), baseHexId: hex, locationMarkers: markers, attackers: [] }));
  events.push({
    playerId: state.playerOrder[state.currentPlayerIndex]!,
    text: `location card ${n} revealed: Hog Kahm's base appears at location ${n}`,
  });
  return pushStarfarersEvents(next, events);
}

export function hogStrength(h: SfHogKahmState, pid: PlayerId, die: number): number {
  return die + (h.reinforcements[pid] ?? []).reduce((t, x) => t + x, 0);
}

/**
 * Hog Kahm flees (p. 10): the attackers are rewarded (3 players: the
 * strongest 2 fame medal pieces, a second attacker 1, a tie 1 each; 4
 * players: the strongest — or both of a two-way tie — 2, everyone else 1, a
 * three-way tie 1 each); when his base's fields are full (`full`), the
 * strongest may also take 1 resource from the supply. Dice come back, the
 * attackers' reinforcement tokens go back to the supply.
 * ASSUMPTION: "Return all reinforcement tokens to the supply" is read as the
 * tokens under the attackers' dice; a player who didn't attack keeps theirs.
 */
function flee(state: G, full: boolean): G {
  const h = hog(state);
  let next = state;
  const events: Events = [];
  const ranked = h.attackers.map((a) => ({ pid: a.playerId, s: hogStrength(h, a.playerId, a.die) })).sort((a, b) => b.s - a.s);
  if (ranked.length > 0) {
    const top = ranked[0]!.s;
    const topGroup = ranked.filter((r) => r.s === top).map((r) => r.pid);
    const fame = new Map<PlayerId, number>();
    if (state.players.length <= 3) {
      if (ranked.length === 1) fame.set(ranked[0]!.pid, 2);
      else if (topGroup.length >= 2) for (const r of ranked) fame.set(r.pid, 1);
      else {
        fame.set(ranked[0]!.pid, 2);
        for (const r of ranked.slice(1)) fame.set(r.pid, 1);
      }
    } else if (topGroup.length >= 3) {
      for (const r of ranked) fame.set(r.pid, 1);
    } else {
      for (const r of ranked) fame.set(r.pid, topGroup.includes(r.pid) ? 2 : 1);
    }
    for (const [pid, f] of fame) {
      next = addFame(next, pid, f);
      events.push({ playerId: pid, text: `attack strength ${ranked.find((r) => r.pid === pid)!.s} against Hog Kahm: +${f} fame medal piece${f === 1 ? '' : 's'}` });
    }
    if (full) {
      const takers = state.playerOrder.filter((p) => topGroup.includes(p));
      next = pushPendingNe(next, takers.map((p): SfPending => ({ kind: 'takeResources', playerId: p, count: 1 })));
    }
  }
  // Reinforcement tokens under the attackers' dice go back to the supply.
  const supply = { ...h.reinforcementSupply };
  const reinforcements = { ...h.reinforcements };
  for (const a of h.attackers) {
    for (const t of reinforcements[a.playerId] ?? []) {
      if (t === 4) supply.four += 1;
      else supply.two += 1;
    }
    reinforcements[a.playerId] = [];
  }
  next = patchHog(next, (x) => ({ ...x, attackers: [], baseHexId: null, reinforcementSupply: supply, reinforcements }));
  events.push({ playerId: state.playerOrder[state.currentPlayerIndex]!, text: 'Hog Kahm flees with his base!' });
  return pushStarfarersEvents(next, events);
}

/** Ships on these intersections may attack Hog Kahm's base (its hex's corners). */
export function hogBaseCorners(sf: StarfarersState): string[] {
  const hex = sf.hogKahm?.baseHexId;
  return hex ? hexCorners(sf.spaceNodes, hex) : [];
}

/** Why `ship` can't attack Hog Kahm's base now (null = it can). */
export function hogAttackBlocker(sf: StarfarersState, ship: SfShip): string | null {
  const h = sf.hogKahm;
  if (!h || !h.baseHexId) return "Hog Kahm's base is not on the board";
  if (!hogBaseCorners(sf).includes(ship.nodeId) || !ship.moved) return "Fly onto or over an intersection next to Hog Kahm's base";
  if (h.attackers.some((a) => a.playerId === ship.owner)) return 'You may attack Hog Kahm only once in each location';
  if (h.attackers.length >= h.baseFields) return "All fields of Hog Kahm's base are taken";
  // ASSUMPTION: a combat die can't show 0, so attacking takes at least 1 cannon.
  if (sfCannons(sf, ship.owner) < 1) return 'You need at least 1 cannon to set your combat die';
  return null;
}

function attack(state: G, ship: SfShip): G {
  const blocker = hogAttackBlocker(state.starfarers, ship);
  if (blocker) throw new Error(blocker);
  const pid = ship.owner;
  // The combat die (and the full damage token above 6) shows the cannons, fixed from now on.
  const die = sfCannons(state.starfarers, pid);
  let next = patchHog(state, (h) => ({ ...h, attackers: [...h.attackers, { playerId: pid, die }] }));
  next = pushStarfarersEvents(next, [{ playerId: pid, text: `attacked Hog Kahm's base with ${die} cannon${die === 1 ? '' : 's'}` }]);
  const h = hog(next);
  if (h.attackers.length >= h.baseFields) next = flee(next, true);
  return next;
}

export function handleHogMission(state: G, action: SfMissionAction, ship: SfShip): G {
  hog(state);
  if (action.kind === 'pickupPod') return pickup(state, action, ship);
  if (action.kind === 'deliverPods') return deliver(state, action, ship);
  if (action.kind === 'attackHogKahm') return attack(state, ship);
  throw new Error('Not a mission of The Pirate Hog Kahm');
}

// ---------------------------------------------------------------------------
// Encounter results (p. 3) and decisions.
// ---------------------------------------------------------------------------

export function hogOutcome(state: G, pid: PlayerId, outcome: SfNeOutcome): G | null {
  if (outcome.kind === 'podAtColony') {
    if (hog(state).podSupply <= 0) return pushStarfarersEvents(state, [{ playerId: pid, text: 'no escape pod is left in the supply' }]);
    return pushPendingNe(state, [{ kind: 'hogPodAtColony', playerId: pid }]);
  }
  if (outcome.kind === 'reinforcement') {
    const h = hog(state);
    const key = outcome.pips === 4 ? 'four' : 'two';
    if (h.reinforcementSupply[key] <= 0) return pushStarfarersEvents(state, [{ playerId: pid, text: `no ${outcome.pips}-pip reinforcement token is left` }]);
    const next = patchHog(state, (x) => ({
      ...x,
      reinforcementSupply: { ...x.reinforcementSupply, [key]: x.reinforcementSupply[key] - 1 },
      reinforcements: { ...x.reinforcements, [pid]: [...(x.reinforcements[pid] ?? []), outcome.pips] },
    }));
    return pushStarfarersEvents(next, [{ playerId: pid, text: `took a ${outcome.pips}-pip reinforcement token` }]);
  }
  return null;
}

/** The player's colonies (and spaceports) an escape pod can be put next to. */
export function hogColonySites(sf: StarfarersState, pid: PlayerId): string[] {
  return sf.systems.flatMap((s) => s.sites.filter((x) => x.owner === pid).map((x) => x.id));
}

export function hogDecide(state: G, head: SfPending, action: SfDecideAction, events: Events): G | null {
  if (head.kind !== 'hogPodAtColony') return null;
  const pid = action.playerId;
  // ASSUMPTION: a spaceport is a colony with a shipyard, so it counts as "one of your colonies".
  const siteId = action.siteId ?? hogColonySites(state.starfarers, pid)[0];
  if (!siteId || !hogColonySites(state.starfarers, pid).includes(siteId)) throw new Error('Choose one of your colonies');
  if (hog(state).podSupply <= 0) throw new Error('No escape pod is left in the supply');
  events.push({ playerId: pid, text: `placed an escape pod next to their colony` });
  return patchHog(state, (h) => ({ ...h, podSupply: h.podSupply - 1, colonyPods: { ...h.colonyPods, [siteId]: (h.colonyPods[siteId] ?? 0) + 1 } }));
}

export function hogVacuous(state: G, head: SfPending): boolean {
  if (head.kind !== 'hogPodAtColony') return false;
  return hog(state).podSupply <= 0 || hogColonySites(state.starfarers, head.playerId).length === 0;
}

/**
 * After every action: a corvette carries no more escape pods than its
 * owner's freight pods allow (surplus pods go back to the supply, p. 8),
 * and the mothership shows its reinforcement pips.
 */
export function hogDerive(state: G): G {
  const sf = state.starfarers;
  const h = sf.hogKahm;
  if (!h) return state;
  let surplus = 0;
  const ships = sf.ships.map((s) => {
    if (s.kind !== 'mission' || s.cargo <= 0) return s;
    const cap = hogPodCapacity(sfFreightPods(sf, s.owner));
    if (s.cargo <= cap) return s;
    surplus += s.cargo - cap;
    return { ...s, cargo: cap };
  });
  let motherships = sf.motherships;
  for (const pid of Object.keys(sf.motherships)) {
    const pips = (h.reinforcements[pid] ?? []).reduce((t, x) => t + x, 0);
    if (motherships[pid]!.reinforcementPips !== pips) motherships = { ...motherships, [pid]: { ...motherships[pid]!, reinforcementPips: pips } };
  }
  if (surplus === 0 && motherships === sf.motherships) return state;
  let next = patchStarfarers(state, (cur) => ({ ...cur, ships, motherships, hogKahm: { ...cur.hogKahm!, podSupply: cur.hogKahm!.podSupply + surplus } }));
  if (surplus > 0) {
    const owner = sf.ships.find((s) => s.kind === 'mission' && s.cargo > hogPodCapacity(sfFreightPods(sf, s.owner)))?.owner;
    if (owner) next = pushStarfarersEvents(next, [{ playerId: owner, text: `returned ${surplus} escape pod${surplus === 1 ? '' : 's'} to the supply (not enough freight pods)` }]);
  }
  return next;
}

/** A corvette taken off the board: its escape pods go back to the supply. */
export function hogReturnCargo(state: G, ship: SfShip): G {
  return patchHog(state, (h) => ({ ...h, podSupply: h.podSupply + ship.cargo }));
}

