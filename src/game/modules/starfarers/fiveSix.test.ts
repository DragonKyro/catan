import { describe, expect, it } from 'vitest';
import { calculateVictoryPoints } from '../../scoring/points';
import { getActingPlayerId } from '../../helpers';
import { totalResources } from '../../resources';
import { sfSpaceportSites } from './queries';
import {
  act,
  farNode,
  hand,
  inFlight,
  inMain,
  move,
  patchSf,
  putShip,
  removeShips,
  revealAs,
  rngForRoll,
  rngForShake,
  setHand,
  setMothership,
  sfGame,
  ship,
} from './testSupport';
import type { StarfarersGame } from './state';

const N = (x: number) => ({ kind: 'number' as const, numbers: [x] });
const vp = (s: StarfarersGame, pid: string) => calculateVictoryPoints(s, pid, true);

/** Play the 5-6 set-up rounds with the first legal choice each time. */
function setUp(n: number): StarfarersGame {
  let s = sfGame(n);
  while (s.phase === 'sfSetup') {
    const sf = s.starfarers;
    const setup = sf.setup!;
    const pid = setup.order[setup.index]!;
    if (setup.round <= 2) {
      const site = sf.systems.filter((x) => x.isHome).flatMap((x) => x.sites).find((x) => !x.owner && !x.blockedByNeutral)!;
      s = act(s, { type: 'sfSetup', playerId: pid, nodeId: site.nodeId! });
    } else if (setup.round === 3) {
      const site = sf.systems.flatMap((x) => x.sites).find((x) => {
        if (x.owner !== pid) return false;
        return sf.spaceNodes[x.nodeId!]!.neighbors.some((m) => !sf.ships.some((y) => y.nodeId === m));
      })!;
      const shipNode = sf.spaceNodes[site.nodeId!]!.neighbors.find((m) => !sf.ships.some((y) => y.nodeId === m))!;
      s = act(s, { type: 'sfSetup', playerId: pid, nodeId: site.nodeId!, shipNodeId: shipNode, shipKind: 'colony' });
    } else {
      const u = (['booster', 'cannon', 'freightPod'] as const).find((k) => setup.upgradePool[k] > 0)!;
      s = act(s, { type: 'sfSetup', playerId: pid, upgrade: u });
    }
  }
  return s;
}

describe('5-6 set-up (5-6 rules pp. 4-5)', () => {
  it('rounds 1-2 place colonies (snake order), round 3 a spaceport + ship (from the starter), round 4 upgrades (from the starter’s right)', () => {
    let s = sfGame(6);
    const orders: string[][] = [];
    let last = 0;
    const seen: string[] = [];
    while (s.phase === 'sfSetup') {
      const setup = s.starfarers.setup!;
      if (setup.round !== last) {
        orders.push([...setup.order]);
        last = setup.round;
      }
      expect(getActingPlayerId(s)).toBe(setup.order[setup.index]);
      seen.push(setup.order[setup.index]!);
      s = setUpStep(s);
    }
    const p = ['p0', 'p1', 'p2', 'p3', 'p4', 'p5'];
    expect(orders).toEqual([p, [...p].reverse(), p, [...p].reverse()]);
    expect(s.phase).toBe('rollOrPlayKnight');
    expect(s.playerOrder[s.currentPlayerIndex]).toBe('p0');
    for (const pid of p) {
      // 1 colony + 1 spaceport + 3 fame medal pieces = 4 VP; 1 ship; 1 upgrade.
      expect(vp(s, pid)).toBe(4);
      expect(s.starfarers.ships.filter((x) => x.owner === pid)).toHaveLength(1);
      const ms = s.starfarers.motherships[pid]!;
      expect(ms.boosters + ms.cannons + ms.freightPods).toBe(1);
    }
    // All 12 Catanian sites are taken at 6 players.
    expect(s.starfarers.systems.filter((x) => x.isHome).flatMap((x) => x.sites).every((x) => x.owner)).toBe(true);
  });

  it('5 players: the 6th colour blocks the 2 free Catanian sites; one upgrade stays unpicked', () => {
    const s = setUp(5);
    const home = s.starfarers.systems.filter((x) => x.isHome).flatMap((x) => x.sites);
    expect(home.filter((x) => x.blockedByNeutral)).toHaveLength(2);
    const picked = s.players.reduce((n, p) => {
      const ms = s.starfarers.motherships[p.id]!;
      return n + ms.boosters + ms.cannons + ms.freightPods;
    }, 0);
    expect(picked).toBe(5);
  });

  it('only set-up placements during the set-up', () => {
    const s = sfGame(6);
    expect(() => act(s, { type: 'rollDice', playerId: 'p0', dice: [1, 1] })).toThrow();
  });
});

function setUpStep(s: StarfarersGame): StarfarersGame {
  const sf = s.starfarers;
  const setup = sf.setup!;
  const pid = setup.order[setup.index]!;
  if (setup.round <= 2) {
    const site = sf.systems.filter((x) => x.isHome).flatMap((x) => x.sites).find((x) => !x.owner && !x.blockedByNeutral)!;
    return act(s, { type: 'sfSetup', playerId: pid, nodeId: site.nodeId! });
  }
  if (setup.round === 3) {
    const site = sf.systems.flatMap((x) => x.sites).find((x) => {
      if (x.owner !== pid) return false;
      return sf.spaceNodes[x.nodeId!]!.neighbors.some((m) => !sf.ships.some((y) => y.nodeId === m));
    })!;
    const shipNode = sf.spaceNodes[site.nodeId!]!.neighbors.find((m) => !sf.ships.some((y) => y.nodeId === m))!;
    return act(s, { type: 'sfSetup', playerId: pid, nodeId: site.nodeId!, shipNodeId: shipNode, shipKind: 'colony' });
  }
  const u = (['booster', 'cannon', 'freightPod'] as const).find((k) => setup.upgradePool[k] > 0)!;
  return act(s, { type: 'sfSetup', playerId: pid, upgrade: u });
}

describe('5-6 turns: Pilot 1 and Pilot 2 (5-6 rules pp. 5-7)', () => {
  it('Pilot 1 rolls; both pilots draw from the reserve pile; Pilot 2 trades only with the supply; pilots then move in turn', () => {
    let s = setUp(6);
    for (const p of s.players) s = setHand(s, p.id, {});
    // The same roll with both pilots at 10+ VP (no reserve cards) = production alone.
    let prod = setMothership(setMothership(s, 'p0', { fameMedalPieces: 20 }), 'p3', { fameMedalPieces: 20 });
    prod = act({ ...prod, rngState: rngForRoll(6) }, { type: 'rollDice', playerId: 'p0', dice: [1, 1] });
    s = act({ ...s, rngState: rngForRoll(6) }, { type: 'rollDice', playerId: 'p0', dice: [1, 1] });
    for (const pid of ['p0', 'p1', 'p2', 'p3', 'p4', 'p5']) {
      const extra = pid === 'p0' || pid === 'p3' ? 2 : 0;
      expect(totalResources(hand(s, pid))).toBe(totalResources(hand(prod, pid)) + extra);
    }
    expect(s.phase).toBe('main');
    // Pilot 1 may offer a trade to anyone.
    s = setHand(s, 'p0', { ore: 1 });
    const offered = act(s, { type: 'proposeTrade', playerId: 'p0', give: { ore: 1 }, receive: { wood: 1 } });
    expect(offered.pendingTrade).toBeDefined();
    s = act(s, { type: 'endTurn', playerId: 'p0' });
    expect(s.playerOrder[s.currentPlayerIndex]).toBe('p3');
    expect(s.starfarers.activePilot).toBe(2);
    s = setHand(s, 'p3', { ore: 3 });
    expect(() => act(s, { type: 'proposeTrade', playerId: 'p3', give: { ore: 1 }, receive: { wood: 1 } })).toThrow(/supply/);
    s = act(s, { type: 'bankTrade', playerId: 'p3', give: 'ore', receive: 'wood' });
    // Flight: Pilot 1 shakes for both, then moves; then Pilot 2.
    s = { ...s, rngState: rngForShake([2, 3]) };
    s = act(s, { type: 'endTurn', playerId: 'p3' });
    expect(s.phase).toBe('sfFlight');
    expect(s.playerOrder[s.currentPlayerIndex]).toBe('p0');
    expect(s.starfarers.ships.find((x) => x.owner === 'p0')!.mpLeft).toBe(5 + s.starfarers.motherships.p0!.boosters);
    s = act(s, { type: 'endTurn', playerId: 'p0' });
    expect(s.playerOrder[s.currentPlayerIndex]).toBe('p3');
    expect(s.starfarers.ships.find((x) => x.owner === 'p3')!.mpLeft).toBe(5 + s.starfarers.motherships.p3!.boosters);
    s = act(s, { type: 'endTurn', playerId: 'p3' });
    // Both pilot markers pass to the left.
    expect(s.phase).toBe('rollOrPlayKnight');
    expect(s.starfarers.pilot1Index).toBe(1);
    expect(s.starfarers.pilot2Index).toBe(4);
  });

  it('a black ball: both pilots answer the same card (Pilot 1 first), each against their own right neighbour', () => {
    let s = inMain(setUp(6), 'p3');
    s = patchSf(s, { encounterDeck: ['spacePirate'] });
    s = { ...s, rngState: rngForShake([0, 2]) };
    s = setMothership(s, 'p5', { boosters: 6 }); // p0's right neighbour
    s = setMothership(s, 'p2', { boosters: 0 }); // p3's right neighbour
    s = setMothership(s, 'p0', { cannons: 6 });
    s = act(s, { type: 'endTurn', playerId: 'p3' });
    expect(s.starfarers.pending!.map((x) => [x.kind, x.playerId])).toEqual([
      ['encounter', 'p0'],
      ['encounter', 'p3'],
    ]);
    s = act(s, { type: 'sfResolveEncounter', playerId: 'p0', choiceIndex: 0 }); // flee: p5 has more boosters → fight
    s = act(s, { type: 'sfResolveEncounter', playerId: 'p3', choiceIndex: 0 }); // flee: escapes
    // p0 wins the fight (6 cannons vs p5's) and picks an upgrade.
    expect(s.starfarers.pending![0]).toMatchObject({ kind: 'addUpgrade', playerId: 'p0' });
    s = act(s, { type: 'sfDecide', playerId: 'p0', upgrade: 'booster' });
    expect(s.phase).toBe('sfFlight');
    expect(s.playerOrder[s.currentPlayerIndex]).toBe('p0');
    // Base speed 3 for both.
    expect(s.starfarers.flight!.baseSpeed).toBe(3);
  });

  it("Pilot 1 without ships still shakes; Pilot 2 flies alone", () => {
    let s = removeShips(inMain(setUp(6), 'p3'), 'p0');
    s = { ...s, rngState: rngForShake([1, 3]) };
    s = act(s, { type: 'endTurn', playerId: 'p3' });
    expect(s.starfarers.flight!.pilots).toEqual(['p3']);
    expect(s.starfarers.flight!.baseSpeed).toBe(4);
    expect(s.playerOrder[s.currentPlayerIndex]).toBe('p3');
  });

  it("15 VP: Pilot 1's win ends the game before Pilot 2 plays", () => {
    let s = setUp(6);
    s = setMothership(s, 'p0', { fameMedalPieces: 23 }); // 4 + 10 = 14 VP
    s = setMothership(s, 'p3', { fameMedalPieces: 23 });
    s = inMain(s, 'p0');
    s = setHand(s, 'p0', { wood: 3, wheat: 2 });
    // Not a spaceport yet? Every player has 1 colony and 1 spaceport — upgrade the colony.
    s = act(s, { type: 'sfBuild', playerId: 'p0', item: 'spaceport' });
    expect(s.winner).toBe('p0');
  });
});

describe('5-6 winning (5-6 rules p. 7)', () => {
  it("Pilot 2 reaching 15 VP in the encounter wins at once ('your turn' is both pilots')", () => {
    let s = inMain(setUp(6), 'p3');
    s = patchSf(s, { encounterDeck: ['merchantGift'] });
    s = setMothership(s, 'p3', { fameMedalPieces: 23 }); // 14 VP
    s = setHand(s, 'p3', { ore: 2 });
    s = setHand(s, 'p0', {});
    s = { ...s, rngState: rngForShake([0, 2]) };
    s = act(s, { type: 'endTurn', playerId: 'p3' });
    s = act(s, { type: 'sfResolveEncounter', playerId: 'p0', choiceIndex: 0 });
    s = act(s, { type: 'sfResolveEncounter', playerId: 'p3', choiceIndex: 2, gift: { ore: 2 } });
    // Pilot 1's result: everyone gives Pilot 1 a card; then Pilot 2's.
    while (s.phase === 'sfDecision' && s.starfarers.pending![0]!.kind === 'giveResource') {
      const giver = s.starfarers.pending![0]!.playerId;
      const r = (['wood', 'brick', 'sheep', 'wheat', 'ore'] as const).find((x) => hand(s, giver)[x] > 0)!;
      s = act(s, { type: 'sfDecide', playerId: giver, resource: r });
    }
    expect(s.phase).toBe('gameOver');
    expect(s.winner).toBe('p3');
  });
});

describe('Artifacts (5-6 rules p. 6)', () => {
  function artifactGame(civs: string[]) {
    let s = setUp(6);
    s = revealAs(s, 'sys-9', [{ kind: 'artifact', req: 2 }, N(9), N(10)]);
    const sys = s.starfarers.systems.find((x) => x.id === 'sys-9')!;
    const planetHex = sys.planets[0]!.hexId!;
    const next = Object.values(s.starfarers.spaceNodes).find(
      (n) => n.kind === 'space' && n.hexIds!.includes(planetHex),
    )!;
    const from = next.neighbors.find((n) => !s.starfarers.spaceNodes[n]!.hexIds!.some((h) => sys.hexIds!.includes(h)))!;
    s = putShip(s, 'p0', 'colony', from, 'x');
    s = setMothership(s, 'p0', { friendshipCards: civs });
    return { s: inFlight(s, 'p0', 3), via: next.id, sys };
  }

  it('found when a ship stops at or passes an intersection next to it, with friendship cards of N civilizations', () => {
    const one = artifactGame(['merchants:1', 'merchants:2']);
    let s = move(one.s, 'p0', 'x', [one.via]);
    expect(s.starfarers.systems.find((x) => x.id === 'sys-9')!.planets[0]!.obstacle).not.toBeNull();
    const two = artifactGame(['merchants:1', 'greenFolk:1']);
    const before = vp(two.s, 'p0');
    s = move(two.s, 'p0', 'x', [two.via]);
    const pl = s.starfarers.systems.find((x) => x.id === 'sys-9')!.planets[0]!;
    expect(pl.obstacle).toBeNull();
    expect(pl.number).not.toBeNull();
    expect(vp(s, 'p0')).toBe(before + 1);
  });

  it('no colony next to an artifact', () => {
    let s = setUp(6);
    s = revealAs(s, 'sys-9', [{ kind: 'artifact', req: 3 }, N(9), N(10)]);
    const site = s.starfarers.systems.find((x) => x.id === 'sys-9')!.sites.find((x) => x.planetIndices.includes(0))!;
    s = putShip(s, 'p0', 'colony', site.nodeId!, 'x');
    s = inFlight(s, 'p0', 3);
    expect(() => act(s, { type: 'sfEstablish', playerId: 'p0', shipId: 'x' })).toThrow(/artifact/);
  });
});

describe('The Travelers (5-6 rules p. 8)', () => {
  it('Space Jump: no black ball, 3+ boosters; it replaces the ship’s move; one jump per card', () => {
    let s = setUp(6);
    s = setMothership(s, 'p0', { boosters: 2, friendshipCards: ['travelers:1'] });
    let t = inFlight(s, 'p0', 3);
    const x = t.starfarers.ships.find((y) => y.owner === 'p0')!;
    const to = farNode(t);
    expect(() => act(t, { type: 'sfTravelers', playerId: 'p0', card: 'spaceJump', shipId: x.id, toNodeId: to })).toThrow(/3 or more boosters/);
    // A Scientists booster card counts.
    s = setMothership(s, 'p0', { boosters: 2, friendshipCards: ['travelers:1', 'scientists:1'] });
    t = inFlight(s, 'p0', 3);
    t = act(t, { type: 'sfTravelers', playerId: 'p0', card: 'spaceJump', shipId: x.id, toNodeId: to });
    expect(ship(t, x.id)!.nodeId).toBe(to);
    expect(() => act(t, { type: 'sfMoveShip', playerId: 'p0', shipId: x.id, toNodeId: t.starfarers.spaceNodes[to]!.neighbors[1]! })).toThrow();
    // A black ball rules it out.
    const b = inFlight(s, 'p0', 3, true);
    expect(() => act(b, { type: 'sfTravelers', playerId: 'p0', card: 'spaceJump', shipId: x.id, toNodeId: to })).toThrow(/black ball/);
  });

  it('Space Jump with both cards: two ships jump, one each', () => {
    let s = setUp(6);
    s = setMothership(s, 'p0', { boosters: 3, friendshipCards: ['travelers:1', 'travelers:2'] });
    s = putShip(s, 'p0', 'colony', farNode(s, 'greenFolk'), 'y');
    s = inFlight(s, 'p0', 3);
    const x = s.starfarers.ships.find((y) => y.owner === 'p0' && y.id !== 'y')!;
    s = act(s, { type: 'sfTravelers', playerId: 'p0', card: 'spaceJump', shipId: x.id, toNodeId: farNode(s) });
    expect(() => act(s, { type: 'sfTravelers', playerId: 'p0', card: 'spaceJump', shipId: x.id, toNodeId: farNode(s, 'scientists') })).toThrow();
    s = act(s, { type: 'sfTravelers', playerId: 'p0', card: 'spaceJump', shipId: 'y', toNodeId: farNode(s, 'scientists') });
    expect(ship(s, 'y')!.jumped).toBe(true);
  });

  it('Targeted Encounter: ignore a black ball (base speed still 3), or have an encounter without one', () => {
    let s = inMain(setUp(6), 'p3');
    s = setMothership(s, 'p0', { friendshipCards: ['travelers:3'] });
    s = { ...s, rngState: rngForShake([0, 1]) };
    s = act(s, { type: 'endTurn', playerId: 'p3' });
    expect(s.starfarers.pending![0]).toMatchObject({ kind: 'targetedEncounter', playerId: 'p0', black: true });
    s = act(s, { type: 'sfDecide', playerId: 'p0', accept: false });
    // Only Pilot 2 faces the card now.
    expect(s.starfarers.pending!.map((x) => x.playerId)).toEqual(['p3']);
    // Without a black ball, the card holder may opt in.
    let t = inMain(setUp(6), 'p3');
    t = setMothership(t, 'p0', { friendshipCards: ['travelers:3'] });
    t = patchSf(t, { encounterDeck: ['spacePirate'] });
    t = { ...t, rngState: rngForShake([2, 3]) };
    t = act(t, { type: 'endTurn', playerId: 'p3' });
    t = act(t, { type: 'sfDecide', playerId: 'p0', accept: true });
    expect(t.starfarers.pending!.map((x) => [x.kind, x.playerId])).toEqual([['encounter', 'p0']]);
    expect(t.starfarers.flight!.baseSpeed).toBe(5);
  });

  it('Glorious Donation: once a turn; if the player gives the resource both get 1 fame medal piece', () => {
    let s = inMain(setUp(6), 'p0');
    s = setMothership(s, 'p0', { friendshipCards: ['travelers:4'] });
    s = setHand(s, 'p0', {});
    s = setHand(s, 'p1', { ore: 1 });
    s = act(s, { type: 'sfTravelers', playerId: 'p0', card: 'donation', target: 'p1', resource: 'ore' });
    expect(getActingPlayerId(s)).toBe('p1');
    s = act(s, { type: 'sfDecide', playerId: 'p1', accept: true });
    expect(hand(s, 'p0').ore).toBe(1);
    expect(s.starfarers.motherships.p0!.fameMedalPieces).toBe(4);
    expect(s.starfarers.motherships.p1!.fameMedalPieces).toBe(4);
    expect(s.phase).toBe('main');
    expect(() => act(s, { type: 'sfTravelers', playerId: 'p0', card: 'donation', target: 'p2', resource: 'ore' })).toThrow(/once/);
    // A refusal: nothing happens.
    let t = inMain(setUp(6), 'p0');
    t = setMothership(t, 'p0', { friendshipCards: ['travelers:4'] });
    t = setHand(t, 'p1', { ore: 1 });
    t = act(t, { type: 'sfTravelers', playerId: 'p0', card: 'donation', target: 'p1', resource: 'ore' });
    t = act(t, { type: 'sfDecide', playerId: 'p1', accept: false });
    expect(hand(t, 'p1').ore).toBe(1);
    expect(t.starfarers.motherships.p0!.fameMedalPieces).toBe(3);
  });

  it('Ship Exchange: once a turn turn a colony ship into a trade ship (or back)', () => {
    let s = inMain(setUp(6), 'p0');
    s = setMothership(s, 'p0', { friendshipCards: ['travelers:5'] });
    const x = s.starfarers.ships.find((y) => y.owner === 'p0')!;
    s = act(s, { type: 'sfTravelers', playerId: 'p0', card: 'shipExchange', shipId: x.id });
    expect(ship(s, x.id)!.kind).toBe('trade');
    expect(ship(s, x.id)!.nodeId).toBe(x.nodeId);
    expect(() => act(s, { type: 'sfTravelers', playerId: 'p0', card: 'shipExchange', shipId: x.id })).toThrow(/once/);
  });

  it("Ship Exchange can't leave a ship where (or mid-move) its new kind may not end its flight", () => {
    let s = setUp(6);
    s = setMothership(s, 'p0', { friendshipCards: ['travelers:5'] });
    s = revealAs(s, 'sys-9', [N(5), N(9), N(10)]);
    const site = s.starfarers.systems.find((x) => x.id === 'sys-9')!.sites[0]!.nodeId!;
    const from = s.starfarers.spaceNodes[site]!.neighbors[0]!;
    s = putShip(s, 'p0', 'colony', from, 'c');
    s = inFlight(s, 'p0', 1);
    // Base 1 + its booster(s): use all its speed to reach the colony site.
    while (ship(s, 'c')!.mpLeft > 1) {
      const n = s.starfarers.spaceNodes[from]!.neighbors.find((m) => m !== site)!;
      s = move(s, 'p0', 'c', [n, from]);
    }
    s = move(s, 'p0', 'c', [site]);
    // As a trade ship it couldn't end on the colony site.
    expect(() => act(s, { type: 'sfTravelers', playerId: 'p0', card: 'shipExchange', shipId: 'c' })).toThrow();
  });

  it('a Space Jump destination must be a legal end of flight', () => {
    let s = setUp(6);
    s = setMothership(s, 'p0', { boosters: 3, friendshipCards: ['travelers:1'] });
    s = inFlight(s, 'p0', 3);
    const x = s.starfarers.ships.find((y) => y.owner === 'p0')!;
    const other = sfSpaceportSites(s.starfarers, 'p1')[0]!;
    expect(() => act(s, { type: 'sfTravelers', playerId: 'p0', card: 'spaceJump', shipId: x.id, toNodeId: other })).toThrow();
  });
});
