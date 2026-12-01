import type { PlayerId, RivalsLogEvent, RivalsPending, RivalsResource } from '../../../../types';
import { RIVALS_RESOURCES } from '../../../../types';
import { rngInt, rollDie } from '../../../../rng';
import { RIVALS_CARDS, RIVALS_EVENT_DIE_FACES, RIVALS_EVENT_DIE_LABEL } from '../../catalogue';
import { enqueue, gainEach, holds, inTurnOrder, markUsedThisTurn, popDecision, resourceChoice, stackName, toDiscard, usedThisTurn } from '../../core';
import { resolveRivalsEventSymbol, rivalsCardBrigandAttack } from '../../index';
import {
  hasPrincipalityCard,
  opponentOf,
  patchPrincipality,
  patchRivals,
  payRivalsResources,
  rivalsResourcesOf,
  storageRoom,
  type RivalsGame,
} from '../../state';
import { rivalsFlowHooks } from '../rulesRegistry';
import type { RivalsSetRules } from '../rulesTypes';
import { explorerMetropolisAllowed } from './cards';
import {
  advantageIssue,
  ambassadorOptions,
  astronomerIssue,
  availableShip,
  bardsPickable,
  broadsideTargets,
  buildShipIssue,
  buildableShip,
  canPayPirate,
  canPlayLars,
  cannonPoints,
  discoverCells,
  discoverIssue,
  explorersFor,
  missionCells,
  missionCost,
  missionIssue,
  pirateDemand,
  returnableShips,
  rotateIssue,
  sailPoints,
  type MissionOptions,
} from './logic';
import {
  AMBASSADOR_ISLANDS,
  EXPLORERS,
  SEA_CARD_META,
  SHIP_COST,
  discoveredCount,
  explorersOf,
  islandsAtLeast,
  turnOf,
  withExplorers,
  type ExplorersPlayer,
} from './sea';

// The Era of Explorers' engine (Age of Enlightenment pp. 7-10, 13-16): the
// explorer ships' moves (`rivalsSetAction` buildShip / discover / mission),
// the sea cards' discovery and mission texts, the pirate fights, the cards'
// effects, the two events and the decisions they raise. Dice come from the
// seeded RNG only.

const H = (name: string) => `${EXPLORERS}.${name}`;
const nameOf = (cardId: string): string => RIVALS_CARDS[cardId]?.name ?? cardId;

function patchX(state: RivalsGame, pid: PlayerId, fn: (x: ExplorersPlayer) => ExplorersPlayer): RivalsGame {
  return patchPrincipality(state, pid, (p) => withExplorers(p, fn(explorersOf(p)!)));
}

function totalRoom(state: RivalsGame, pid: PlayerId): number {
  const p = state.rivals.principalities[pid]!;
  return RIVALS_RESOURCES.reduce((n, r) => n + storageRoom(p, r), 0);
}

// `n` resources of choice for `pid` (as many as fit: the rest are lost).
function resourcesOfChoice(state: RivalsGame, pid: PlayerId, n: number, cardId: string): RivalsPending | null {
  const count = Math.min(n, totalRoom(state, pid));
  return count > 0 ? resourceChoice(state, pid, 'card', count, { cardId }) : null;
}

function setDecision(pid: PlayerId, name: string, cardId: string, data?: Record<string, unknown>): RivalsPending {
  return { kind: 'set', handler: H(name), playerId: pid, cardId, ...(data ? { data } : {}) };
}

function dataOf(head: RivalsPending): Record<string, unknown> {
  return head.kind === 'set' && head.data && typeof head.data === 'object' ? (head.data as Record<string, unknown>) : {};
}

// ---------------------------------------------------------------------------
// Rotating, fighting, losing ships
// ---------------------------------------------------------------------------

// Turn a card to its next level (the first to level 3 of a name only) and
// take what that level brings: a bounty / treasure of resources of choice;
// its points (VP included) count from now on.
function rotate(state: RivalsGame, pid: PlayerId, cell: number, events: RivalsLogEvent[]): RivalsGame {
  const cardId = explorersFor(state, pid)!.sea[cell]!.cardId;
  const why = rotateIssue(state, pid, cell);
  if (why) {
    events.push({ kind: 'choice', playerId: pid, text: `${nameOf(cardId)} can't turn further (${why.toLowerCase()})` });
    return state;
  }
  const next = patchX(state, pid, (x) => ({ ...x, sea: x.sea.map((c, i) => (i === cell ? { ...c, level: c.level + 1 } : c)) }));
  const level = explorersFor(next, pid)!.sea[cell]!.level;
  events.push({ kind: 'choice', playerId: pid, text: `${nameOf(cardId)} turned to level ${level}${level === 3 ? ' (+1 VP)' : ''}` });
  const bounty = SEA_CARD_META[cardId]?.levelBounty?.[level - 1] ?? 0;
  const d = bounty > 0 ? resourcesOfChoice(next, pid, bounty, cardId) : null;
  return d ? enqueue(next, [d], true) : next;
}

// The ship on a card is lost: laid on its side, it stays there until the
// turn ends (rebuilt on a later turn).
function sinkShip(state: RivalsGame, pid: PlayerId, ship: number, events: RivalsLogEvent[], why: string): RivalsGame {
  events.push({ kind: 'choice', playerId: pid, text: `lost an explorer ship (${why})` });
  return patchX(state, pid, (x) => ({ ...x, ships: x.ships.map((s, k) => (k === ship ? { built: false, at: s.at, sunk: true } : s)) }));
}

// Fight a pirate (p. 10): the production die + your cannons against its
// strength — more wins (the card turns, the bounty is yours), less loses
// the ship, a tie is rolled again. A Cannon Foundry may repeat a lost roll
// once a turn.
function fight(state: RivalsGame, pid: PlayerId, cell: number, ship: number, events: RivalsLogEvent[]): RivalsGame {
  const p = state.rivals.principalities[pid]!;
  const cardId = explorersFor(state, pid)!.sea[cell]!.cardId;
  const strength = SEA_CARD_META[cardId]!.pirate!.strength;
  const cannons = cannonPoints(p);
  let rng = state.rngState;
  const rolls: number[] = [];
  let die = 0;
  for (let k = 0; k < 100; k++) {
    [die, rng] = rollDie(rng);
    rolls.push(die);
    if (die + cannons !== strength) break;
  }
  const total = die + cannons;
  const next: RivalsGame = { ...state, rngState: rng };
  const won = total > strength;
  events.push({
    kind: 'choice',
    playerId: pid,
    text: `fought ${nameOf(cardId)} (${strength}): rolled ${rolls.join(', tie, then ')} + ${cannons} cannon${cannons === 1 ? '' : 's'} = ${total} — ${won ? 'victory' : 'defeat'}`,
  });
  if (won) return rotate(next, pid, cell, events);
  if (hasPrincipalityCard(p, 'cannonFoundry') && usedThisTurn(next, 'cannonFoundry') === 0) {
    return enqueue(next, [setDecision(pid, 'foundry', cardId, { cell, ship })], true);
  }
  return sinkShip(next, pid, ship, events, `defeated by ${nameOf(cardId)}`);
}

// Meeting a pirate (discovery or mission): pay it off or fight (Lars the
// Naval Hero wins the fight). With only one way open, it happens at once.
function pirateEncounter(state: RivalsGame, pid: PlayerId, cell: number, ship: number, events: RivalsLogEvent[]): RivalsGame {
  const p = state.rivals.principalities[pid]!;
  const cardId = explorersFor(state, pid)!.sea[cell]!.cardId;
  if (!canPayPirate(p, cardId) && !canPlayLars(p)) return fight(state, pid, cell, ship, events);
  return enqueue(state, [setDecision(pid, 'pirate', cardId, { cell, ship })], true);
}

// ---------------------------------------------------------------------------
// Discovery and missions
// ---------------------------------------------------------------------------

// The decision an island's discovery advantage raises (also the
// Ambassador's), or null when there's nothing to choose.
function advantageDecision(state: RivalsGame, pid: PlayerId, cardId: string): RivalsPending | null {
  if (cardId === 'islandOfTheBards') {
    const victimId = opponentOf(state, pid);
    // The opponent shows their hand (if they hold any card at all).
    return state.rivals.principalities[victimId]!.hand.length > 0 ? setDecision(pid, 'bards', cardId, { victimId }) : null;
  }
  if (advantageIssue(state, pid, cardId)) return null;
  if (cardId === 'islandOfTheMerchants') return setDecision(pid, 'merchants', cardId);
  if (cardId === 'islandOfTheScholars') return setDecision(pid, 'scholars', cardId);
  return null;
}

function discover(state: RivalsGame, pid: PlayerId, cell: number, events: RivalsLogEvent[]): RivalsGame {
  const why = discoverIssue(state, pid, cell);
  if (why) throw new Error(why);
  const x0 = explorersFor(state, pid)!;
  const ship = availableShip(x0);
  const cardId = x0.sea[cell]!.cardId;
  let next = patchX(state, pid, (x) => {
    const t = turnOf(x);
    return {
      ...x,
      sea: x.sea.map((c, i) => (i === cell ? { ...c, faceUp: true } : c)),
      ships: x.ships.map((s, k) => (k === ship ? { ...s, at: cell } : s)),
      ...(x.peeked ? { peeked: x.peeked.filter((i) => i !== cell) } : {}),
      turn: { ...t, discoveries: t.discoveries + 1, acted: [...t.acted, cell], found: [...t.found, cell] },
    };
  });
  events.push({ kind: 'choice', playerId: pid, text: `discovered ${nameOf(cardId)}` });
  const meta = SEA_CARD_META[cardId]!;
  if (meta.kind === 'shipwreck') {
    const d = resourcesOfChoice(next, pid, 1, cardId);
    return d ? enqueue(next, [d], true) : next;
  }
  if (meta.kind === 'pirate') return pirateEncounter(next, pid, cell, ship, events);
  if (cardId === 'islandOfTheForgottenTribe') {
    // The ship sails home and may carry out 1 additional mission at once
    // (the Tribe itself may be its destination again). ASSUMPTION: declined,
    // the ship stays used for this turn.
    next = patchX(next, pid, (x) => ({ ...x, ships: x.ships.map((s, k) => (k === ship ? { built: s.built, at: null, spent: true } : s)) }));
    return missionCells(next, pid, { tribeShip: ship }).length > 0
      ? enqueue(next, [setDecision(pid, 'tribeMission', cardId, { ship })], true)
      : next;
  }
  const d = advantageDecision(next, pid, cardId);
  return d ? enqueue(next, [d], true) : next;
}

// The Forgotten Tribe's mission: roll the production die — 1 a reef (the
// ship is lost), 2-4 the event die (for both players), 5-6 a treasure (the
// card turns).
function tribeMission(state: RivalsGame, pid: PlayerId, cell: number, ship: number, events: RivalsLogEvent[]): RivalsGame {
  let rng = state.rngState;
  let die: number;
  [die, rng] = rollDie(rng);
  let next: RivalsGame = { ...state, rngState: rng };
  if (die === 1) {
    events.push({ kind: 'choice', playerId: pid, text: 'rolled 1 at the Island of the Forgotten Tribe: a reef' });
    return sinkShip(next, pid, ship, events, 'ran aground on a reef');
  }
  if (die >= 5) {
    events.push({ kind: 'choice', playerId: pid, text: `rolled ${die} at the Island of the Forgotten Tribe: a treasure` });
    return rotate(next, pid, cell, events);
  }
  let faceIdx: number;
  [faceIdx, rng] = rngInt(rng, RIVALS_EVENT_DIE_FACES.length);
  const face = RIVALS_EVENT_DIE_FACES[faceIdx]!;
  next = { ...next, rngState: rng };
  events.push({ kind: 'choice', playerId: pid, text: `rolled ${die} at the Island of the Forgotten Tribe: the event die shows ${RIVALS_EVENT_DIE_LABEL[face]}` });
  // A Brigand Attack lets other sets ask first (the Mercenaries' star).
  if (face === 'brigand') return rivalsCardBrigandAttack(next, pid, events);
  return resolveRivalsEventSymbol(next, face, pid, events);
}

function mission(state: RivalsGame, pid: PlayerId, cell: number, opts: MissionOptions, events: RivalsLogEvent[]): RivalsGame {
  const why = missionIssue(state, pid, cell, opts);
  if (why) throw new Error(why);
  const x0 = explorersFor(state, pid)!;
  const ship = opts.tribeShip ?? availableShip(x0);
  const cardId = x0.sea[cell]!.cardId;
  let next = patchX(state, pid, (x) => {
    const t = turnOf(x);
    return {
      ...x,
      ships: x.ships.map((s, k) => (k === ship ? { built: s.built, at: cell } : s)),
      turn: { ...t, acted: t.acted.includes(cell) ? t.acted : [...t.acted, cell] },
    };
  });
  events.push({ kind: 'choice', playerId: pid, text: `went on a mission to ${nameOf(cardId)}` });
  const meta = SEA_CARD_META[cardId]!;
  if (meta.kind === 'pirate') return pirateEncounter(next, pid, cell, ship, events);
  if (cardId === 'islandOfTheForgottenTribe') return tribeMission(next, pid, cell, ship, events);
  // Bards, Merchants, Scholars: pay 2 of the island's resource (the Landing
  // Stage: 1 of them and 1 gold), then the card turns.
  next = patchPrincipality(next, pid, (p) => payRivalsResources(p, missionCost(cardId, !!opts.landingStage)));
  if (opts.landingStage) next = markUsedThisTurn(next, 'landingStage');
  return rotate(next, pid, cell, events);
}

function cellParam(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isInteger(n)) throw new Error('Choose a sea card');
  return n;
}

// Swap two cells' cards, and everything that follows the card (its ship,
// this turn's marks, what the owner has looked at).
function swapCells(x: ExplorersPlayer, a: number, b: number): ExplorersPlayer {
  const map = (i: number) => (i === a ? b : i === b ? a : i);
  const t = x.turn;
  return {
    ...x,
    sea: x.sea.map((c, i) => (i === a ? x.sea[b]! : i === b ? x.sea[a]! : c)),
    ships: x.ships.map((s) => (s.at === null ? s : { ...s, at: map(s.at) })),
    ...(x.peeked ? { peeked: x.peeked.map(map) } : {}),
    ...(t ? { turn: { ...t, acted: t.acted.map(map), found: t.found.map(map) } } : {}),
  };
}

// Is there something a returned ship could do (the Navigator's condition)?
function anotherActionWith(state: RivalsGame, pid: PlayerId, ship: number): boolean {
  const back = patchX(state, pid, (x) => {
    const at = x.ships[ship]!.at;
    const t = turnOf(x);
    return {
      ...x,
      ships: x.ships.map((s, k) => (k === ship ? { built: s.built, at: null } : s)),
      turn: { ...t, acted: t.acted.filter((c) => c !== at) },
    };
  });
  return discoverCells(back, pid).length > 0 || missionCells(back, pid).length > 0;
}

// ---------------------------------------------------------------------------
// The set
// ---------------------------------------------------------------------------

export const ERA_OF_EXPLORERS_RULES: RivalsSetRules = {
  set: 'eraOfExplorers',
  setActions: {
    // Build an explorer ship: 1 lumber + 1 wool (stand it up).
    buildShip: (state, action, events) => {
      const pid = action.playerId;
      const why = buildShipIssue(state, pid);
      if (why) throw new Error(why);
      let next = patchPrincipality(state, pid, (p) => payRivalsResources(p, SHIP_COST));
      const i = buildableShip(explorersFor(next, pid)!);
      next = patchX(next, pid, (x) => ({ ...x, ships: x.ships.map((s, k) => (k === i ? { built: true, at: null } : s)) }));
      events.push({ kind: 'choice', playerId: pid, text: 'built an explorer ship' });
      return next;
    },
    // Discover a face-down sea card in range (1 a turn).
    discover: (state, action, events) => discover(state, action.playerId, cellParam(action.params?.cell), events),
    // A mission to a discovered sea card in range (`landingStage`: pay 1 of
    // the island's resources with 1 gold instead).
    mission: (state, action, events) =>
      mission(state, action.playerId, cellParam(action.params?.cell), { landingStage: !!action.params?.landingStage }, events),
  },
  actions: {
    ambassador: {
      requirement: (state, pid) =>
        ambassadorOptions(state, pid).length > 0
          ? null
          : 'Requires the Island of the Bards, Scholars or Merchants at level 1 or higher, with an advantage you can use',
      play: ({ state, playerId, action }) => {
        const id = typeof action.params?.island === 'string' ? action.params.island : AMBASSADOR_ISLANDS[action.option ?? -1];
        if (!id || !ambassadorOptions(state, playerId).includes(id)) throw new Error('Choose one of your islands at level 1 or higher');
        const d = advantageDecision(state, playerId, id);
        return d ? enqueue(state, [d], true) : state;
      },
    },
    broadside: {
      requirement: (state, pid) => {
        if (cannonPoints(state.rivals.principalities[pid]!) < 2) return 'Requires at least 2 cannon points';
        const t = broadsideTargets(state, pid);
        return t.ship || t.islands.length > 0 ? null : 'Your opponent has no explorer ship and no island at level 1 or higher';
      },
      play: ({ state, playerId, opponentId, action, events }) => {
        const target = action.params?.target;
        const t = broadsideTargets(state, playerId);
        if (target === 'ship') {
          if (!t.ship) throw new Error('Your opponent has no explorer ship');
          const ox = explorersFor(state, opponentId)!;
          const i = ox.ships.findIndex((s) => s.built);
          events.push({ kind: 'choice', playerId: opponentId, text: 'lost an explorer ship (Broadside)' });
          return patchX(state, opponentId, (x) => ({ ...x, ships: x.ships.map((s, k) => (k === i ? { built: false, at: null } : s)) }));
        }
        const cell = Number(target);
        if (!t.islands.includes(cell)) throw new Error('Choose an island of your opponent at level 1 or higher, or one of their ships');
        const cardId = explorersFor(state, opponentId)!.sea[cell]!.cardId;
        events.push({ kind: 'choice', playerId: opponentId, text: `${nameOf(cardId)} turned back a level (Broadside)` });
        return patchX(state, opponentId, (x) => ({ ...x, sea: x.sea.map((c, i) => (i === cell ? { ...c, level: c.level - 1 } : c)) }));
      },
    },
    cartographer: {
      requirement: (state, pid) => (sailPoints(state.rivals.principalities[pid]!) >= 1 ? null : 'Requires at least 1 sail point'),
      play: ({ state, playerId }) => {
        const x = explorersFor(state, playerId);
        if (!x) throw new Error('You have no sea area');
        const anyDown = x.sea.some((c) => !c.faceUp);
        return enqueue(state, [setDecision(playerId, anyDown ? 'cartographerView' : 'cartographerSwap', 'cartographer', { viewed: [] })], true);
      },
    },
    // Played while fighting a pirate (the pirate decision offers it).
    lars: {
      requirement: () => 'Play Lars when you fight against a pirate',
      play: ({ state }) => state,
    },
    navigator: {
      requirement: (state, pid) => {
        if (sailPoints(state.rivals.principalities[pid]!) < 2) return 'Requires 2 sail points';
        const x = explorersFor(state, pid);
        if (!x) return 'You have no sea area';
        const ships = returnableShips(x);
        if (ships.length === 0) return 'None of your explorer ships has been used for an action this turn (a lost ship can’t return)';
        if (state.phase !== 'main' || !ships.some((i) => anotherActionWith(state, pid, i))) return 'No ship could perform another action';
        return null;
      },
      play: ({ state, playerId, action, events }) => {
        const x = explorersFor(state, playerId)!;
        const wanted = action.params?.ship;
        const ships = returnableShips(x).filter((i) => anotherActionWith(state, playerId, i));
        const ship = wanted === undefined ? ships[0] : ships.find((i) => i === Number(wanted));
        if (ship === undefined) throw new Error('Choose one of your used ships that could act again');
        // ASSUMPTION: the ship leaves its card, so a second mission may go
        // there (the book: "you may go on a second mission to a card"); a
        // card discovered this turn still waits for a later turn.
        events.push({ kind: 'choice', playerId, text: 'sent an explorer ship back to the harbor (Navigator)' });
        return patchX(state, playerId, (px) => {
          const at = px.ships[ship]!.at;
          const t = turnOf(px);
          return {
            ...px,
            ships: px.ships.map((s, k) => (k === ship ? { built: s.built, at: null } : s)),
            turn: { ...t, acted: t.acted.filter((c) => c !== at) },
          };
        });
      },
    },
  },
  builds: {
    explorerMetropolis: {
      requirement: (state, pid) => {
        const p = state.rivals.principalities[pid]!;
        if (!explorerMetropolisAllowed({ p })) return 'Requires at least 6 discovered sea cards or at least 2 level 3 islands';
        if (!p.settlements[0]?.isCity) return 'Goes on the city beside your Explorer Harbor (settlement 1)';
        return null;
      },
    },
    landingStage: { requirement: (state, pid) => harborRegionIssue(state, pid) },
    shipyard: { requirement: (state, pid) => harborRegionIssue(state, pid) },
  },
  abilities: {
    // 1x during your turn: with fewer discovered sea cards than the
    // opponent, 1 gold for a second discovery this turn.
    astronomer: {
      usable: ({ state, playerId }) => astronomerIssue(state, playerId),
      use: ({ state, playerId, events }) => {
        let next = markUsedThisTurn(state, 'astronomer');
        next = patchPrincipality(next, playerId, (p) => payRivalsResources(p, { gold: 1 }));
        next = patchX(next, playerId, (x) => {
          const t = turnOf(x);
          return { ...x, turn: { ...t, extra: t.extra + 1 } };
        });
        events.push({ kind: 'choice', playerId, text: 'paid 1 gold for a second journey of exploration (Astronomer)' });
        return next;
      },
    },
    // 1x during your turn: any 1 resource for 1 lumber or 1 wool.
    shipyard: {
      usable: ({ state, playerId }) => {
        if (usedThisTurn(state, 'shipyard') > 0) return 'Already used this turn';
        const p = state.rivals.principalities[playerId]!;
        const have = rivalsResourcesOf(p);
        const ok = RIVALS_RESOURCES.some((g) => have[g] > 0 && (['wood', 'sheep'] as const).some((r) => r !== g && storageRoom(p, r) > 0));
        return ok ? null : 'Nothing to trade for lumber or wool';
      },
      use: ({ state, playerId, action, events }) => {
        const give = action.giveResources?.[0];
        const take = action.resources?.[0];
        if (!give || (take !== 'wood' && take !== 'sheep') || give === take) throw new Error('Trade 1 resource for 1 lumber or 1 wool');
        const p = state.rivals.principalities[playerId]!;
        if (rivalsResourcesOf(p)[give] < 1) throw new Error(`You have no ${give}`);
        if (storageRoom(p, take) < 1) throw new Error(`No room to store ${take}`);
        let next = markUsedThisTurn(state, 'shipyard');
        next = patchPrincipality(next, playerId, (pr) => payRivalsResources(pr, { [give]: 1 }));
        next = gainEach(next, playerId, [take]);
        events.push({ kind: 'trade', playerId, text: `traded ${give} → ${take} (Shipyard)` });
        return next;
      },
    },
  },
  events: {
    // Each player: 1 resource of choice per island at level 1 or higher
    // (what doesn't fit is lost) — in turn order.
    friendshipBetweenPeoples: {
      resolve: (state) => {
        const items: RivalsPending[] = [];
        for (const pid of inTurnOrder(state)) {
          const n = islandsAtLeast(explorersFor(state, pid), 1);
          const d = n > 0 ? resourcesOfChoice(state, pid, n, 'friendshipBetweenPeoples') : null;
          if (d) items.push(d);
        }
        return enqueue(state, items);
      },
    },
    // The player who discovered more sea cards (at least 1) may draw up to 2
    // cards from 1 draw stack; on a tie each may draw 1, the player whose
    // turn it is first (both may pick the same stack).
    mostSuccessfulExplorer: {
      resolve: (state, _roller, events) => {
        if (!state.rivals.drawStacks.some((st) => st.cards.length > 0)) return state;
        const order = inTurnOrder(state);
        const counts = order.map((pid) => discoveredCount(explorersFor(state, pid)));
        const best = Math.max(...counts);
        if (best < 1) {
          events.push({ kind: 'eventCard', playerId: order[0]!, text: 'Most Successful Explorer: nobody has discovered a sea card yet' });
          return state;
        }
        const winners = order.filter((_, i) => counts[i] === best);
        const max = winners.length > 1 ? 1 : 2;
        return enqueue(state, winners.map((pid) => setDecision(pid, 'mse', 'mostSuccessfulExplorer', { max })));
      },
    },
  },
  decisions: {
    // A pirate: option 0 = pay it off (Jean: `resources`, 2 of your choice),
    // 1 = fight, 2 = fight with Lars the Naval Hero (no roll: it's defeated).
    [H('pirate')]: {
      answer: (state, head, action, events) => {
        const pid = head.playerId;
        const { cell, ship } = dataOf(head) as { cell: number; ship: number };
        const cardId = explorersFor(state, pid)!.sea[cell]!.cardId;
        let next = popDecision(state);
        const p = next.rivals.principalities[pid]!;
        const choice = action.option ?? 1;
        if (choice === 0) {
          if (!canPayPirate(p, cardId)) throw new Error('You can’t pay the pirate');
          const d = pirateDemand(cardId);
          let pay: RivalsResource[];
          if (d.gold) pay = Array<RivalsResource>(d.gold).fill('gold');
          else {
            pay = action.resources ?? [];
            if (pay.length !== d.resources || !holds(rivalsResourcesOf(p), pay)) throw new Error(`Pay ${d.resources} of your resources`);
          }
          for (const r of pay) next = patchPrincipality(next, pid, (pr) => payRivalsResources(pr, { [r]: 1 }));
          events.push({ kind: 'choice', playerId: pid, text: `paid off ${nameOf(cardId)} (${pay.join(', ')})` });
          return next;
        }
        if (choice === 2) {
          if (!canPlayLars(p)) throw new Error('Lars needs at least 1 cannon point (and to be in your hand)');
          const i = p.hand.findIndex((c) => c.cardId === 'lars');
          const card = p.hand[i]!;
          next = patchPrincipality(next, pid, (pr) => ({ ...pr, hand: pr.hand.filter((_, k) => k !== i) }));
          next = toDiscard(next, card);
          events.push({ kind: 'playCard', playerId: pid, text: `played Lars the Naval Hero: ${nameOf(cardId)} is defeated` });
          return rotate(next, pid, cell, events);
        }
        return fight(next, pid, cell, ship, events);
      },
    },
    // Lost against a pirate with a Cannon Foundry: `use` = repeat the roll.
    [H('foundry')]: {
      answer: (state, head, action, events) => {
        const pid = head.playerId;
        const { cell, ship } = dataOf(head) as { cell: number; ship: number };
        let next = popDecision(state);
        if (!action.use) return sinkShip(next, pid, ship, events, `defeated by ${nameOf(head.kind === 'set' ? head.cardId ?? '' : '')}`);
        next = markUsedThisTurn(next, 'cannonFoundry');
        events.push({ kind: 'choice', playerId: pid, text: 'repeated the die roll (Cannon Foundry)' });
        return fight(next, pid, cell, ship, events);
      },
    },
    // Island of the Bards: take 0 or 1 action card / unit from the opponent's
    // hand (`handIndices`).
    [H('bards')]: {
      answer: (state, head, action, events) => {
        const pid = head.playerId;
        const victimId = (dataOf(head).victimId as PlayerId | undefined) ?? opponentOf(state, pid);
        const idx = action.handIndices ?? [];
        const allowed = bardsPickable(state, pid);
        if (idx.length > 1 || !idx.every((i) => allowed.includes(i))) throw new Error('Take 1 action card or unit (or none)');
        let next = popDecision(state);
        if (idx.length === 0) {
          events.push({ kind: 'choice', playerId: pid, text: 'looked at the opponent’s hand and took nothing (Island of the Bards)' });
          return next;
        }
        const { fresh: _f, ...card } = next.rivals.principalities[victimId]!.hand[idx[0]!]!;
        next = patchPrincipality(next, victimId, (pr) => ({ ...pr, hand: pr.hand.filter((_, i) => i !== idx[0]) }));
        next = patchPrincipality(next, pid, (pr) => ({ ...pr, hand: [...pr.hand, card] }));
        events.push({ kind: 'choice', playerId: pid, text: 'took a card from the opponent’s hand (Island of the Bards)' });
        for (const h of rivalsFlowHooks('afterHandLoss')) next = h(next, victimId, 1, events);
        return next;
      },
    },
    // Island of the Merchants: trade 1 resource (`params.give`) for 2 other
    // resources (`resources`); no `give` = no trade.
    [H('merchants')]: {
      answer: (state, head, action, events) => {
        const pid = head.playerId;
        const give = action.params?.give as RivalsResource | undefined;
        let next = popDecision(state);
        if (!give) return next;
        const take = action.resources ?? [];
        if (!RIVALS_RESOURCES.includes(give) || take.length !== 2 || take.some((r) => r === give || !RIVALS_RESOURCES.includes(r))) {
          throw new Error('Trade 1 resource for 2 other resources');
        }
        if (rivalsResourcesOf(next.rivals.principalities[pid]!)[give] < 1) throw new Error(`You have no ${give}`);
        next = patchPrincipality(next, pid, (pr) => payRivalsResources(pr, { [give]: 1 }));
        next = gainEach(next, pid, take);
        events.push({ kind: 'trade', playerId: pid, text: `traded ${give} → ${take.join(', ')} (Island of the Merchants)` });
        return next;
      },
    },
    // Island of the Scholars: choose up to 2 cards (`cardIndices`) from 1
    // draw stack (`stackId`) into your hand; no stack = none.
    [H('scholars')]: {
      answer: (state, head, action, events) => {
        const pid = head.playerId;
        let next = popDecision(state);
        if (!action.stackId) return next;
        const stack = next.rivals.drawStacks.find((st) => st.id === action.stackId);
        if (!stack || stack.cards.length === 0) throw new Error('Choose a draw stack with cards');
        const idx = action.cardIndices ?? [];
        if (idx.length > 2 || !idx.every((i, k) => i >= 0 && i < stack.cards.length && idx.indexOf(i) === k)) {
          throw new Error('Choose up to 2 cards of that stack');
        }
        const taken = idx.map((i) => ({ cardId: stack.cards[i]!, set: stack.set }));
        next = patchRivals(next, (r) => ({
          ...r,
          drawStacks: r.drawStacks.map((st) => (st.id === stack.id ? { ...st, cards: st.cards.filter((_, i) => !idx.includes(i)) } : st)),
        }));
        next = patchPrincipality(next, pid, (pr) => ({ ...pr, hand: [...pr.hand, ...taken] }));
        events.push({ kind: 'choice', playerId: pid, text: `chose ${taken.length} card${taken.length === 1 ? '' : 's'} from the ${stackName(next)(stack.id)} (Island of the Scholars)` });
        return next;
      },
    },
    // The Forgotten Tribe's extra mission: `params.cell` (+ `landingStage`),
    // or nothing to decline.
    [H('tribeMission')]: {
      answer: (state, head, action, events) => {
        const pid = head.playerId;
        const ship = Number(dataOf(head).ship);
        const next = popDecision(state);
        if (action.params?.cell === undefined) return next;
        return mission(next, pid, cellParam(action.params.cell), { tribeShip: ship, landingStage: !!action.params.landingStage }, events);
      },
    },
    // Most Successful Explorer: draw `option` (0..max) cards from the top of
    // draw stack `stackId`.
    [H('mse')]: {
      answer: (state, head, action, events) => {
        const pid = head.playerId;
        const max = Number(dataOf(head).max ?? 1);
        let next = popDecision(state);
        const n = action.option ?? 0;
        if (n === 0 || !action.stackId) return next;
        const stack = next.rivals.drawStacks.find((st) => st.id === action.stackId);
        if (!stack || stack.cards.length === 0) throw new Error('Choose a draw stack with cards');
        if (n < 0 || n > max) throw new Error(`Draw up to ${max} card${max === 1 ? '' : 's'}`);
        const k = Math.min(n, stack.cards.length);
        const taken = stack.cards.slice(0, k).map((cardId) => ({ cardId, set: stack.set }));
        next = patchRivals(next, (r) => ({ ...r, drawStacks: r.drawStacks.map((st) => (st.id === stack.id ? { ...st, cards: st.cards.slice(k) } : st)) }));
        next = patchPrincipality(next, pid, (pr) => ({ ...pr, hand: [...pr.hand, ...taken] }));
        events.push({ kind: 'choice', playerId: pid, text: `drew ${k} card${k === 1 ? '' : 's'} from the ${stackName(next)(stack.id)} (Most Successful Explorer)` });
        return next;
      },
    },
    // Cartographer, step 1: look at up to 2 of your face-down sea cards
    // (`params.cells`).
    [H('cartographerView')]: {
      answer: (state, head, action, events) => {
        const pid = head.playerId;
        const x = explorersFor(state, pid)!;
        const raw = action.params?.cells;
        const cells = Array.isArray(raw) ? raw.map(Number) : [];
        if (cells.length > 2 || !cells.every((c, k) => x.sea[c] && !x.sea[c]!.faceUp && cells.indexOf(c) === k)) {
          throw new Error('Look at up to 2 of your face-down sea cards');
        }
        let next = popDecision(state);
        if (cells.length > 0) {
          next = patchX(next, pid, (px) => ({ ...px, peeked: [...new Set([...(px.peeked ?? []), ...cells])] }));
          events.push({ kind: 'choice', playerId: pid, text: `looked at ${cells.length} face-down sea card${cells.length === 1 ? '' : 's'} (Cartographer)` });
        }
        return enqueue(next, [setDecision(pid, 'cartographerSwap', 'cartographer', { viewed: cells })], true);
      },
    },
    // Cartographer, step 2: switch 2 sea cards (`params.swap`: [a, b]) —
    // optional once you looked at a face-down card, else required.
    [H('cartographerSwap')]: {
      answer: (state, head, action, events) => {
        const pid = head.playerId;
        const viewed = (dataOf(head).viewed as number[] | undefined) ?? [];
        const raw = action.params?.swap;
        const x = explorersFor(state, pid)!;
        let next = popDecision(state);
        if (!Array.isArray(raw)) {
          if (viewed.length === 0) throw new Error('Switch 2 of your sea cards');
          return next;
        }
        const [a, b] = raw.map(Number) as [number, number];
        if (raw.length !== 2 || a === b || !x.sea[a] || !x.sea[b]) throw new Error('Choose 2 different sea cards');
        next = patchX(next, pid, (px) => swapCells(px, a, b));
        events.push({ kind: 'choice', playerId: pid, text: 'switched the positions of 2 sea cards (Cartographer)' });
        return next;
      },
    },
  },
  hooks: {
    // The end of your turn: your ships come home (a lost one stays on its
    // side), and this turn's marks are cleared.
    onTurnEnd: (state, pid) => {
      const x = explorersFor(state, pid);
      if (!x) return state;
      return patchX(state, pid, (px) => {
        const { turn: _done, ...rest } = px;
        return { ...rest, ships: px.ships.map((s) => ({ built: s.built, at: null })) };
      });
    },
    // Nothing is built on the Explorer Harbor's side (p. 7).
    centerBuildIssue: (state, pid, build) =>
      explorersFor(state, pid) && build.kind !== 'city' && build.side === 'left'
        ? 'Your Explorer Harbor lies at the left end: new roads and settlements go on the right'
        : null,
  },
};

// The Landing Stage / Shipyard need a free region beside the harbor.
function harborRegionIssue(state: RivalsGame, pid: PlayerId): string | null {
  const p = state.rivals.principalities[pid]!;
  if (!explorersOf(p)) return 'Needs an Explorer Harbor';
  return !p.topRegions[0]?.expansion || !p.bottomRegions[0]?.expansion
    ? null
    : 'Needs a free region beside your Explorer Harbor (the first column)';
}
