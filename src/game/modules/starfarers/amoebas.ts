// New Encounters Scenario 2: The Space Amoebas (New Encounters pp. 12-18).
//
// Two amoebas wander the amoeba zone (everything above the boundary
// markers). Every production roll moves the pink one 1 intersection in the
// direction its figure shows for the black die and the green one for the
// white die, before production; an amoeba that would leave the zone goes to
// a starting point (yellow die: 1-3 pink, 4-6 green), two that collide both
// go home. An amoeba destroys what's on its intersection: ships, colonies,
// a colony's shipyard (then it goes to a starting point), the trade station
// on an outpost's single dock. Losing anything but a drone ship makes every
// player discard a card (or an upgrade), and the Galactic Council gives the
// owner a free colony / trade ship. Drone ships (the mission ship, 1 ore + 1
// fuel) end their movement within 3 intersections of an amoeba to "Scan!":
// the amoeba jumps onto the drone and destroys it, and its owner takes a
// face-up research card's items. When no research card is face up, the
// amoebas leave. No ship may move onto or over an amoeba.

import type {
  GameState,
  PlayerId,
  SfAmoebaId,
  SfAmoebasState,
  SfDecideAction,
  SfMissionAction,
  SfPending,
  SfShip,
  StarfarersState,
} from '../../types';
import { rollDie, shuffle } from '../../rng';
import { SF_RESEARCH_CARD_BY_ID, SF_RESEARCH_CARDS, neEncounterDeckList } from './neCards';
import { AMOEBA_DIRECTIONS, AMOEBA_FACING, AMOEBA_STARTS, AMOEBA_ZONE_MAX_Y, nodeLattice } from './neBoards';
import { BOARD_BOUNDS } from './board';
import { addFame, canAddUpgrade, changeUpgrade, takeCards } from './rules';
import { patchStarfarers, pushStarfarersEvents, refreshOutpostHolders, type StarfarersGame } from './state';
import { sfCanEndAt, sfDistances, sfSiteAt } from './queries';
import { SF_FRIENDSHIP_CARDS } from './catalogue';
import { grantFreeShip, pushPendingNe, type Events } from './neShared';
import type { SfNeOutcome } from './catalogue';
import { totalResources } from '../../resources';

type G = StarfarersGame;
export const AMOEBA_IDS: readonly SfAmoebaId[] = ['pink', 'green'];

function am(sf: StarfarersState): SfAmoebasState {
  if (!sf.amoebas) throw new Error('Not in The Space Amoebas scenario');
  return sf.amoebas;
}

export function amoebaAt(sf: StarfarersState, id: SfAmoebaId): string {
  const a = am(sf);
  return id === 'pink' ? a.pinkNodeId : a.greenNodeId;
}

function setAmoeba(sf: StarfarersState, id: SfAmoebaId, nodeId: string): StarfarersState {
  const a = am(sf);
  const amoebas = id === 'pink' ? { ...a, pinkNodeId: nodeId } : { ...a, greenNodeId: nodeId };
  return { ...sf, amoebas, blockedNodes: amoebas.removed ? [] : [amoebas.pinkNodeId, amoebas.greenNodeId].filter(Boolean) };
}

export function amoebasActive(sf: StarfarersState): boolean {
  return !!sf.amoebas && !sf.amoebas.removed;
}

/** Is this intersection inside the amoeba zone (on or above the boundary markers' line)? */
export function inAmoebaZone(sf: StarfarersState, nodeId: string): boolean {
  const p = nodeLattice(nodeId);
  return !!p && !!sf.spaceNodes[nodeId] && p.Y <= (sf.amoebas?.zoneMaxY ?? AMOEBA_ZONE_MAX_Y);
}

// ---------------------------------------------------------------------------
// Set-up (pp. 14-15).
// ---------------------------------------------------------------------------

/**
 * The research deck: 3 players use the 3-ship cards only; 1-star cards on
 * top, then 2-star, the 3-star card(s) at the bottom; the top 2 face up.
 */
export function amoebaInit(sf: StarfarersState, playerIds: PlayerId[], rngState: number): [StarfarersState, number] {
  let rng = rngState;
  const cards = SF_RESEARCH_CARDS.filter((c) => playerIds.length >= 4 || c.ships === 3);
  const deck: string[] = [];
  for (const stars of [3, 2, 1] as const) {
    let pile: string[];
    [pile, rng] = shuffle(
      rng,
      cards.filter((c) => c.stars === stars).map((c) => c.id),
    );
    deck.push(...pile);
  }
  const faceUp = [deck.pop()!, deck.pop()!];
  const amoebas: SfAmoebasState = {
    pinkNodeId: AMOEBA_STARTS.pink,
    greenNodeId: AMOEBA_STARTS.green,
    starts: { ...AMOEBA_STARTS },
    facing: { ...AMOEBA_FACING },
    zoneMaxY: AMOEBA_ZONE_MAX_Y,
    researchFaceUp: faceUp,
    researchDeck: deck,
    researchCardsLeft: cards.length,
    removed: false,
  };
  return [{ ...sf, amoebas, blockedNodes: [AMOEBA_STARTS.pink, AMOEBA_STARTS.green] }, rng];
}

export function amoebaEncounterDeck(): string[] {
  return neEncounterDeckList('spaceAmoebas');
}

/** Drone ships may not capture pirate bases or terraform ice planets (p. 15). */
export function amoebaCanClear(ship: SfShip): boolean {
  return ship.kind !== 'mission';
}

// ---------------------------------------------------------------------------
// Movement (p. 16).
// ---------------------------------------------------------------------------

/**
 * The intersection an amoeba lands on moving in a direction: the closest
 * intersection along that line, across planets and systems (which aren't
 * intersections); null when the line leaves the board first.
 */
export function amoebaRay(sf: StarfarersState, from: string, dir: number): string | null {
  const p = nodeLattice(from);
  if (!p) return null;
  const [dx, dy] = AMOEBA_DIRECTIONS[((dir % 6) + 6) % 6]!;
  let X = p.X;
  let Y = p.Y;
  for (let k = 0; k < 40; k++) {
    X += dx;
    Y += dy;
    if (X < BOARD_BOUNDS.minX || X > BOARD_BOUNDS.maxX || Y < BOARD_BOUNDS.minY || Y > BOARD_BOUNDS.maxY) return null;
    const id = `v${X}_${Y}`;
    if (sf.spaceNodes[id]) return id;
  }
  return null;
}

/**
 * The direction for a die: the '1' on the figure points to `facing`, the
 * other numbers follow round the figure.
 * ASSUMPTION: the book doesn't print the order of the numbers on top of the
 * figure; they run clockwise from the '1' in 60° steps.
 */
export function amoebaDirection(sf: StarfarersState, id: SfAmoebaId, die: number): number {
  return (am(sf).facing[id] + die - 1) % 6;
}

function yellowDie(state: G): [SfAmoebaId, G] {
  const [d, rng] = rollDie(state.rngState);
  return [d <= 3 ? 'pink' : 'green', { ...state, rngState: rng }];
}

function activePlayer(state: GameState): PlayerId {
  return state.playerOrder[state.starfarers?.pilot1Index ?? state.currentPlayerIndex]!;
}

/**
 * Failing infrastructure (p. 17): every player, in turn order from the
 * active player, discards 1 resource card (or, with none, an upgrade).
 * ASSUMPTION: once per destroyed piece.
 */
function failingInfrastructure(state: G): G {
  const start = state.playerOrder.indexOf(activePlayer(state));
  const order = state.playerOrder.map((_, i) => state.playerOrder[(start + i) % state.playerOrder.length]!);
  return pushPendingNe(
    state,
    order.map((p): SfPending => ({ kind: 'neInfrastructure', playerId: p })),
  );
}

/** What an amoeba destroys on `nodeId` (p. 17). Returns whether a shipyard was hit (the amoeba then goes home). */
function damageAt(state: G, nodeId: string): [G, boolean] {
  let next = state;
  const events: Events = [];
  let shipyard = false;
  const sf = next.starfarers;
  // Ships.
  for (const ship of sf.ships.filter((s) => s.nodeId === nodeId)) {
    next = patchStarfarers(next, (cur) => ({
      ...cur,
      ships: cur.ships.filter((s) => s.id !== ship.id),
      flight: cur.flight && cur.flight.movingShipId === ship.id ? { ...cur.flight, movingShipId: null } : cur.flight,
    }));
    if (ship.kind === 'mission') {
      events.push({ playerId: ship.owner, text: 'lost their drone ship to an amoeba' });
      next = droneDestroyed(next, ship.owner);
    } else {
      events.push({ playerId: ship.owner, text: `lost a ${ship.kind} ship to an amoeba` });
      next = failingInfrastructure(next);
      next = grantFreeShip(next, ship.owner, ship.kind, false);
    }
  }
  // A colony or a spaceport's shipyard.
  const at = sfSiteAt(next.starfarers, nodeId);
  if (at && at.site.owner) {
    const owner = at.site.owner;
    const spaceport = at.site.isSpaceport;
    next = patchStarfarers(next, (cur) => ({
      ...cur,
      systems: cur.systems.map((s) =>
        s.id === at.system.id
          ? { ...s, sites: s.sites.map((x) => (x.id === at.site.id ? (spaceport ? { ...x, isSpaceport: false } : { ...x, owner: null }) : x)) }
          : s,
      ),
    }));
    events.push({ playerId: owner, text: spaceport ? `lost the shipyard of a spaceport in ${at.system.name} to an amoeba` : `lost a colony in ${at.system.name} to an amoeba` });
    next = failingInfrastructure(next);
    next = grantFreeShip(next, owner, 'colony', false);
    shipyard = spaceport;
  }
  // An outpost's docking point: the trade station on the single dock.
  const out = next.starfarers.outposts.find((o) => o.nodeId === nodeId);
  if (out && out.stations.length > 0) {
    const victim = out.stations[0]!;
    next = patchStarfarers(next, (cur) =>
      refreshOutpostHolders({
        ...cur,
        // The other stations move counterclockwise so the single dock is occupied again.
        outposts: cur.outposts.map((o) => (o.id === out.id ? { ...o, stations: o.stations.slice(1) } : o)),
      }),
    );
    events.push({ playerId: victim, text: `lost a trade station at ${out.name} to an amoeba` });
    const ms = next.starfarers.motherships[victim]!;
    if (ms.friendshipCards.some((c) => SF_FRIENDSHIP_CARDS[c]?.alien === out.id)) {
      next = pushPendingNe(next, [{ kind: 'neReturnFriendship', playerId: victim, alien: out.id }]);
    }
    next = failingInfrastructure(next);
    next = grantFreeShip(next, victim, 'trade', false);
  }
  return [pushStarfarersEvents(next, events), shipyard];
}

/** The amoeba `id` lands on `nodeId` ("placed directly", p. 16), with every consequence. */
export function amoebaLands(state: G, id: SfAmoebaId, nodeId: string, depth = 0): G {
  if (!amoebasActive(state.starfarers)) return state;
  const other: SfAmoebaId = id === 'pink' ? 'green' : 'pink';
  const a = am(state.starfarers);
  if (depth > 6) return patchStarfarers(state, (sf) => setAmoeba(sf, id, a.starts[id]));
  if (amoebaAt(state.starfarers, other) === nodeId) {
    // A collision: both go back to their own starting points.
    let next = patchStarfarers(state, (sf) => setAmoeba(setAmoeba(sf, id, a.starts[id]), other, a.starts[other]));
    next = pushStarfarersEvents(next, [{ playerId: activePlayer(state), text: 'the amoebas collided and went back to their starting points' }]);
    [next] = damageAt(next, a.starts[id]);
    [next] = damageAt(next, a.starts[other]);
    return next;
  }
  let next = patchStarfarers(state, (sf) => setAmoeba(sf, id, nodeId));
  let shipyard: boolean;
  [next, shipyard] = damageAt(next, nodeId);
  if (shipyard) {
    let start: SfAmoebaId;
    [start, next] = yellowDie(next);
    next = pushStarfarersEvents(next, [{ playerId: activePlayer(state), text: `the ${id} amoeba went to the ${start} starting point` }]);
    next = amoebaLands(next, id, am(next.starfarers).starts[start], depth + 1);
  }
  return next;
}

/**
 * Production phase (p. 17): pink by the black die, green by the white die,
 * before production.
 * ASSUMPTION: the engine's first die is the black one, and pink moves first.
 */
export function amoebaOnRoll(state: G, d1: number, d2: number): G {
  let next = state;
  for (const [id, die] of [
    ['pink', d1],
    ['green', d2],
  ] as Array<[SfAmoebaId, number]>) {
    if (!amoebasActive(next.starfarers)) break;
    const sf = next.starfarers;
    const target = amoebaRay(sf, amoebaAt(sf, id), amoebaDirection(sf, id, die));
    if (target && inAmoebaZone(sf, target)) {
      next = pushStarfarersEvents(next, [{ playerId: activePlayer(next), text: `the ${id} amoeba moved (${die})` }]);
      next = amoebaLands(next, id, target);
    } else {
      let start: SfAmoebaId;
      [start, next] = yellowDie(next);
      next = pushStarfarersEvents(next, [{ playerId: activePlayer(next), text: `the ${id} amoeba would leave the zone (${die}): it goes to the ${start} starting point` }]);
      next = amoebaLands(next, id, am(next.starfarers).starts[start]);
    }
  }
  return next;
}

// ---------------------------------------------------------------------------
// Research (p. 18).
// ---------------------------------------------------------------------------

/** A drone ship was destroyed: its owner chooses a face-up research card. */
function droneDestroyed(state: G, owner: PlayerId): G {
  if (am(state.starfarers).researchFaceUp.length === 0) return state;
  return pushPendingNe(state, [{ kind: 'amoebaResearch', playerId: owner, keep: false }]);
}

/** Amoebas within 1-3 intersections of `nodeId` (a drone ship's "Scan!" range). */
export function amoebasInRange(sf: StarfarersState, nodeId: string): SfAmoebaId[] {
  if (!amoebasActive(sf)) return [];
  const out: SfAmoebaId[] = [];
  for (const id of AMOEBA_IDS) {
    const at = amoebaAt(sf, id);
    const d = sfDistances({ ...sf, blockedNodes: [] }, at, 3).get(nodeId);
    if (d !== undefined && d >= 1 && d <= 3) out.push(id);
  }
  return out;
}

/** Why this drone ship can't scan now (null = it can). */
export function scanBlocker(sf: StarfarersState, ship: SfShip): string | null {
  if (!amoebasActive(sf)) return 'The amoebas are gone';
  if (ship.kind !== 'mission') return 'Only a drone ship can scan an amoeba';
  if (!ship.moved) return 'End your drone ship movement within 3 intersections of an amoeba';
  if (!inAmoebaZone(sf, ship.nodeId)) return 'Your drone ship must be inside the amoeba zone';
  if (!sfCanEndAt(sf, ship, ship.nodeId)) return 'Your drone ship may not end its movement here';
  if (amoebasInRange(sf, ship.nodeId).length === 0) return 'No amoeba within 3 intersections';
  return null;
}

function scan(state: G, ship: SfShip): G {
  const blocker = scanBlocker(state.starfarers, ship);
  if (blocker) throw new Error(blocker);
  const ids = amoebasInRange(state.starfarers, ship.nodeId);
  const node = ship.nodeId;
  const pid = ship.owner;
  // The drone's movement ends; the amoeba(s) jump onto it and destroy it.
  let next = patchStarfarers(state, (sf) => {
    let cur: StarfarersState = {
      ...sf,
      ships: sf.ships.filter((s) => s.id !== ship.id),
      flight: sf.flight && sf.flight.movingShipId === ship.id ? { ...sf.flight, movingShipId: null } : sf.flight,
    };
    for (const id of ids) cur = setAmoeba(cur, id, node);
    return cur;
  });
  next = pushStarfarersEvents(next, [{ playerId: pid, text: `Scan! The ${ids.join(' and ')} amoeba${ids.length > 1 ? 's' : ''} jumped onto the drone ship` }]);
  next = droneDestroyed(next, pid);
  if (ids.length === 2) {
    const a = am(next.starfarers);
    next = patchStarfarers(next, (sf) => setAmoeba(setAmoeba(sf, 'pink', a.starts.pink), 'green', a.starts.green));
    [next] = damageAt(next, a.starts.pink);
    [next] = damageAt(next, a.starts.green);
  }
  return next;
}

export function handleAmoebaMission(state: G, action: SfMissionAction, ship: SfShip): G {
  am(state.starfarers);
  if (action.kind === 'scanAmoeba') return scan(state, ship);
  throw new Error('Not a mission of The Space Amoebas');
}

function takeResearch(state: G, pid: PlayerId, cardId: string, keep: boolean, events: Events): G {
  const a = am(state.starfarers);
  if (!a.researchFaceUp.includes(cardId)) throw new Error('Choose one of the face-up research cards');
  const card = SF_RESEARCH_CARD_BY_ID[cardId]!;
  let next = state;
  for (const u of card.upgrades) if (canAddUpgrade(next.starfarers, pid, u)) next = changeUpgrade(next, pid, u, 1);
  next = addFame(next, pid, card.fame);
  events.push({ playerId: pid, text: `took research card "${card.text ?? card.id}": ${[...card.upgrades, `${card.fame} fame`].join(', ')}` });
  if (keep) return next;
  const deck = [...a.researchDeck];
  const top = deck.pop();
  const faceUp = [...a.researchFaceUp.filter((c) => c !== cardId), ...(top ? [top] : [])];
  next = patchStarfarers(next, (sf) => ({
    ...sf,
    amoebas: { ...sf.amoebas!, researchFaceUp: faceUp, researchDeck: deck, researchCardsLeft: faceUp.length + deck.length },
  }));
  if (faceUp.length === 0) {
    // Fully researched: the amoebas leave the board.
    next = patchStarfarers(next, (sf) => ({
      ...sf,
      amoebas: { ...sf.amoebas!, removed: true, pinkNodeId: '', greenNodeId: '' },
      blockedNodes: [],
    }));
    events.push({ playerId: pid, text: 'the space amoebas are fully researched and leave the quadrant!' });
  }
  return next;
}

// ---------------------------------------------------------------------------
// Encounter results (p. 3) and decisions.
// ---------------------------------------------------------------------------

function occupiedByPiece(sf: StarfarersState, nodeId: string): boolean {
  if (sf.ships.some((s) => s.nodeId === nodeId)) return true;
  const at = sfSiteAt(sf, nodeId);
  return !!at && (at.site.owner !== null || !!at.site.blockedByNeutral);
}

/**
 * "You may move 1 amoeba to any unoccupied intersection `min`-`max`
 * intersections away" (inside the zone; a starting point may be chosen
 * even with a ship on it, which the amoeba destroys, p. 3).
 * ASSUMPTION: distances count steps along the flight paths; an outpost's
 * docking point (no piece stands on it) counts as unoccupied, the other
 * amoeba's intersection doesn't.
 */
export function amoebaMoveTargets(sf: StarfarersState, id: SfAmoebaId, min: number, max: number): string[] {
  if (!amoebasActive(sf)) return [];
  const at = amoebaAt(sf, id);
  const other = amoebaAt(sf, id === 'pink' ? 'green' : 'pink');
  const a = am(sf);
  const out: string[] = [];
  for (const [node, d] of sfDistances({ ...sf, blockedNodes: [] }, at, max)) {
    if (d < min || node === other || !inAmoebaZone(sf, node)) continue;
    const start = node === a.starts.pink || node === a.starts.green;
    if (!start && occupiedByPiece(sf, node)) continue;
    out.push(node);
  }
  return out.sort();
}

/** The player's colonies, spaceports and colony ships inside the zone. */
function piecesInZone(sf: StarfarersState, pid: PlayerId): string[] {
  const out: string[] = [];
  for (const s of sf.systems) for (const site of s.sites) if (site.owner === pid && site.nodeId && inAmoebaZone(sf, site.nodeId)) out.push(site.nodeId);
  for (const sh of sf.ships) if (sh.owner === pid && sh.kind === 'colony' && inAmoebaZone(sf, sh.nodeId)) out.push(sh.nodeId);
  return out;
}

/**
 * "An amoeba moves to an intersection next to one of your colonies,
 * spaceports, or colony ships" (inside the zone; none in the zone: no move).
 * ASSUMPTION: the encountering player chooses the amoeba and the intersection.
 */
export function amoebaToYouTargets(sf: StarfarersState, pid: PlayerId): Array<{ amoeba: SfAmoebaId; nodeId: string }> {
  if (!amoebasActive(sf)) return [];
  const near = new Set<string>();
  for (const n of piecesInZone(sf, pid)) for (const m of sf.spaceNodes[n]?.neighbors ?? []) if (inAmoebaZone(sf, m)) near.add(m);
  const out: Array<{ amoeba: SfAmoebaId; nodeId: string }> = [];
  for (const id of AMOEBA_IDS) for (const n of [...near].sort()) if (n !== amoebaAt(sf, id)) out.push({ amoeba: id, nodeId: n });
  return out;
}

export function amoebaOutcome(state: G, pid: PlayerId, outcome: SfNeOutcome): G | null {
  const sf = state.starfarers;
  if (outcome.kind === 'moveAmoeba') {
    if (!AMOEBA_IDS.some((id) => amoebaMoveTargets(sf, id, outcome.min, outcome.max).length > 0)) return state;
    return pushPendingNe(state, [{ kind: 'amoebaMove', playerId: pid, min: outcome.min, max: outcome.max }]);
  }
  if (outcome.kind === 'amoebaToYou') {
    if (amoebaToYouTargets(sf, pid).length === 0) {
      return pushStarfarersEvents(state, [{ playerId: pid, text: 'no piece of theirs in the amoeba zone: no amoeba moves' }]);
    }
    return pushPendingNe(state, [{ kind: 'amoebaToYou', playerId: pid }]);
  }
  if (outcome.kind === 'researchReward') {
    if (!amoebasActive(sf) || am(sf).researchFaceUp.length === 0) return state;
    return pushPendingNe(state, [{ kind: 'amoebaResearch', playerId: pid, keep: true }]);
  }
  return null;
}

export function amoebaDecide(state: G, head: SfPending, action: SfDecideAction, events: Events): G | null {
  const pid = action.playerId;
  switch (head.kind) {
    case 'amoebaMove': {
      if (action.accept === false) {
        events.push({ playerId: pid, text: 'moved no amoeba' });
        return state;
      }
      const id = action.amoeba;
      if (!id || !action.nodeId || !amoebaMoveTargets(state.starfarers, id, head.min, head.max).includes(action.nodeId)) {
        throw new Error(`Move an amoeba to an unoccupied intersection ${head.min}-${head.max} intersections away in the amoeba zone`);
      }
      events.push({ playerId: pid, text: `moved the ${id} amoeba` });
      return amoebaLands(state, id, action.nodeId);
    }
    case 'amoebaToYou': {
      const ok = amoebaToYouTargets(state.starfarers, pid).some((t) => t.amoeba === action.amoeba && t.nodeId === action.nodeId);
      if (!ok) throw new Error('Move an amoeba to an intersection next to one of your colonies, spaceports or colony ships');
      events.push({ playerId: pid, text: `the ${action.amoeba} amoeba moved next to their pieces` });
      return amoebaLands(state, action.amoeba!, action.nodeId!);
    }
    case 'amoebaResearch': {
      const cardId = action.cardId ?? am(state.starfarers).researchFaceUp[0];
      if (!cardId) throw new Error('No research card is face up');
      return takeResearch(state, pid, cardId, head.keep, events);
    }
    case 'neInfrastructure': {
      const hand = state.players.find((p) => p.id === pid)!.resources;
      if (totalResources(hand) > 0) {
        const r = action.resource;
        if (!r || hand[r] <= 0) throw new Error('Discard 1 resource card you hold');
        events.push({ playerId: pid, text: 'discarded 1 card (failing infrastructure)' });
        return takeCards(state, pid, { [r]: 1 });
      }
      const u = action.upgrade;
      if (!u) throw new Error('Remove an upgrade from your mothership');
      events.push({ playerId: pid, text: `removed a ${u} (failing infrastructure)` });
      return changeUpgrade(state, pid, u, -1);
    }
    case 'neReturnFriendship': {
      const ms = state.starfarers.motherships[pid]!;
      const own = ms.friendshipCards.filter((c) => SF_FRIENDSHIP_CARDS[c]?.alien === head.alien);
      const cardId = action.cardId ?? own[0];
      if (!cardId || !own.includes(cardId)) throw new Error("Return one of that civilization's friendship cards");
      events.push({ playerId: pid, text: `returned the friendship card "${SF_FRIENDSHIP_CARDS[cardId]!.name}"` });
      return patchStarfarers(state, (sf) => ({
        ...sf,
        motherships: { ...sf.motherships, [pid]: { ...ms, friendshipCards: ms.friendshipCards.filter((c) => c !== cardId) } },
        outposts: sf.outposts.map((o) => (o.id === head.alien ? { ...o, cardsLeft: [...o.cardsLeft, cardId] } : o)),
      }));
    }
    default:
      return null;
  }
}

export function amoebaVacuous(state: G, head: SfPending): boolean {
  const sf = state.starfarers;
  switch (head.kind) {
    case 'amoebaMove':
      return !AMOEBA_IDS.some((id) => amoebaMoveTargets(sf, id, head.min, head.max).length > 0);
    case 'amoebaToYou':
      return amoebaToYouTargets(sf, head.playerId).length === 0;
    case 'amoebaResearch':
      return !sf.amoebas || sf.amoebas.researchFaceUp.length === 0;
    case 'neInfrastructure': {
      const ms = sf.motherships[head.playerId]!;
      const hand = state.players.find((p) => p.id === head.playerId)!.resources;
      return totalResources(hand) === 0 && ms.boosters + ms.cannons + ms.freightPods === 0;
    }
    case 'neReturnFriendship':
      return !sf.motherships[head.playerId]!.friendshipCards.some((c) => SF_FRIENDSHIP_CARDS[c]?.alien === head.alien);
    default:
      return false;
  }
}
