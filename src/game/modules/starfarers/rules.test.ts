import { describe, expect, it } from 'vitest';
import { calculateVictoryPoints } from '../../scoring/points';
import { getActingPlayerId } from '../../helpers';
import { getBankTradeRate } from '../../actions/trade';
import { totalResources } from '../../resources';
import { SF_COSTS } from './constants';
import { sfCanEndAt, sfIsOthersSpaceportSite, sfNodesAdjacentToSystem, sfOccupied, sfSpaceportSites } from './queries';
import {
  act,
  EMPTY,
  freeSpaceportSite,
  hand,
  inFlight,
  inMain,
  move,
  patchSf,
  pathTo,
  putShip,
  removeShips,
  revealAs,
  roll,
  rngForShake,
  setHand,
  setHidden,
  setMothership,
  farNode,
  sfGame,
  ship,
  siteNode,
} from './testSupport';
import type { StarfarersGame } from './state';

const COLORS = ['white', 'red', 'gold', 'blue'];
const N = (x: number) => ({ kind: 'number' as const, numbers: [x] });
const vp = (s: StarfarersGame, pid: string) => calculateVictoryPoints(s, pid, true);
const cards = (s: StarfarersGame, pid: string) => totalResources(hand(s, pid));

function game4() {
  // p0 white, p1 red, p2 yellow, p3 blue (beginner slots).
  return sfGame(4, 1, COLORS);
}

describe('Production phase (Rulebook p. 4)', () => {
  it('every colony and spaceport next to a planet with the number gets 1 card; the roller draws from the reserve pile', () => {
    let s = game4();
    for (const p of s.players) s = setHand(s, p.id, {});
    s = roll(s, 'p0', 8);
    // 8: ore for White's colony (2,0); carbon for Red's colony and Yellow's spaceport (0,1); ore for Blue's colony (2,0).
    expect(hand(s, 'p1')).toEqual({ ...EMPTY, wood: 1 });
    expect(hand(s, 'p2')).toEqual({ ...EMPTY, wood: 1 });
    expect(hand(s, 'p3')).toEqual({ ...EMPTY, ore: 1 });
    // White: 1 ore + 2 reserve cards (4-7 VP).
    expect(cards(s, 'p0')).toBe(3);
    expect(hand(s, 'p0').ore).toBeGreaterThanOrEqual(1);
    expect(s.phase).toBe('main');
  });

  it('a double disc ("3/12") produces on both numbers; a spaceport produces only 1', () => {
    let s = game4();
    for (const p of s.players) s = setHand(s, p.id, {});
    s = roll(s, 'p1', 12);
    // White's colony and Red's spaceport touch the 3/12 goods planet.
    expect(hand(s, 'p0')).toEqual({ ...EMPTY, sheep: 1 });
    // Red rolled: 1 goods + 2 reserve cards.
    expect(hand(s, 'p1').sheep).toBeGreaterThanOrEqual(1);
    expect(cards(s, 'p1')).toBe(3);
    let t = game4();
    for (const p of t.players) t = setHand(t, p.id, {});
    t = roll(t, 'p1', 3);
    expect(hand(t, 'p0').sheep).toBe(1);
  });

  it('reserve pile: 2 cards at 4-7 VP, 1 at 8-9, none at 10+', () => {
    for (const [fame, want] of [
      [0, 2],
      [8, 1], // 4 + 4 = 8 VP
      [12, 0], // 4 + 6 = 10 VP
    ] as const) {
      let s = setMothership(game4(), 'p0', { fameMedalPieces: fame });
      for (const p of s.players) s = setHand(s, p.id, {});
      s = roll(s, 'p0', 2); // no 2 on the board's colonies
      expect(cards(s, 'p0')).toBe(want);
    }
  });

  it('an empty reserve pile is rebuilt with 8 cards of each resource', () => {
    let s = patchSf(game4(), { reservePile: [] });
    s = setHand(s, 'p0', {});
    s = roll(s, 'p0', 2);
    expect(cards(s, 'p0')).toBe(2);
    expect(s.starfarers.reservePile).toHaveLength(38);
  });
});

describe('A 7 (Rulebook p. 8)', () => {
  it('no production; more than 7 cards discard half; the roller draws 1 card from a player; opponents draw from the reserve pile', () => {
    let s = game4();
    s = setHand(s, 'p0', {});
    s = setHand(s, 'p1', { ore: 9 });
    s = setHand(s, 'p2', { wheat: 7 });
    s = setHand(s, 'p3', { sheep: 1 });
    s = roll(s, 'p0', 7);
    expect(s.phase).toBe('discard');
    expect(s.discardState!.required).toEqual({ p1: 4 });
    expect(getActingPlayerId(s)).toBe('p1');
    expect(() => act(s, { type: 'discard', playerId: 'p1', resources: { ore: 3 } })).toThrow();
    s = act(s, { type: 'discard', playerId: 'p1', resources: { ore: 4 } });
    expect(s.phase).toBe('stealResource');
    s = act(s, { type: 'stealResource', playerId: 'p0', stealFrom: 'p3' });
    expect(hand(s, 'p3').sheep).toBe(0);
    // Opponents: +1 reserve card each; roller: the stolen goods + 2 reserve cards.
    expect(cards(s, 'p1')).toBe(6);
    expect(cards(s, 'p2')).toBe(8);
    expect(cards(s, 'p3')).toBe(1);
    expect(cards(s, 'p0')).toBe(3);
    expect(s.phase).toBe('main');
  });

  it('Green Folk "Protection" spares the discard; Diplomats "Immunity" spares the draw', () => {
    let s = game4();
    s = setHand(s, 'p1', { ore: 10 });
    s = setMothership(s, 'p1', { friendshipCards: ['greenFolk:1', 'diplomats:1'] });
    s = setHand(s, 'p2', {});
    s = setHand(s, 'p3', {});
    s = roll(s, 'p0', 7);
    // Nobody discards, and the only player with cards can't be robbed: straight on.
    expect(s.phase).toBe('main');
    expect(cards(s, 'p1')).toBe(11);
  });
});

describe('Trade & build phase (Rulebook pp. 5-6)', () => {
  it('the shared bank rate (getBankTradeRate, read by the trade dialogs) gives the Starfarers supply rates', () => {
    let s = inMain(game4(), 'p0');
    expect(['ore', 'sheep', 'wheat'].map((r) => getBankTradeRate(s, 'p0', r as never))).toEqual([3, 2, 3]);
    s = setMothership(s, 'p0', { friendshipCards: ['merchants:1'] }); // Orzel: food 2:1
    expect(getBankTradeRate(s, 'p0', 'wheat')).toBe(2);
  });

  it('supply trades: 3:1, goods 2:1, a Merchants card 2:1; only on your turn', () => {
    let s = inMain(game4(), 'p0');
    s = setHand(s, 'p0', { ore: 3, sheep: 2, wheat: 2 });
    expect(() => act(s, { type: 'bankTrade', playerId: 'p0', give: 'wheat', receive: 'ore' })).toThrow();
    s = act(s, { type: 'bankTrade', playerId: 'p0', give: 'ore', receive: 'wood' });
    s = act(s, { type: 'bankTrade', playerId: 'p0', give: 'sheep', receive: 'wood' });
    expect(hand(s, 'p0')).toMatchObject({ ore: 0, sheep: 0, wood: 2 });
    s = setMothership(s, 'p0', { friendshipCards: ['merchants:1'] }); // Orzel: food 2:1
    s = act(s, { type: 'bankTrade', playerId: 'p0', give: 'wheat', receive: 'ore' });
    expect(hand(s, 'p0')).toMatchObject({ wheat: 0, ore: 1 });
    expect(() => act(setHand(s, 'p1', { ore: 3 }), { type: 'bankTrade', playerId: 'p1', give: 'ore', receive: 'wood' })).toThrow();
  });

  it('player trades: the active player offers to everyone, only they finalise', () => {
    let s = inMain(game4(), 'p0');
    s = setHand(s, 'p0', { ore: 2 });
    s = setHand(s, 'p1', { wood: 1 });
    expect(() => act(s, { type: 'proposeTrade', playerId: 'p1', give: { wood: 1 }, receive: { ore: 1 } })).toThrow();
    s = act(s, { type: 'proposeTrade', playerId: 'p0', give: { ore: 1 }, receive: { wood: 1 } });
    s = act(s, { type: 'acceptTrade', playerId: 'p1' });
    s = act(s, { type: 'confirmTrade', playerId: 'p0', with: 'p1' } as never);
    expect(hand(s, 'p0')).toMatchObject({ ore: 1, wood: 1 });
    expect(hand(s, 'p1')).toMatchObject({ ore: 1, wood: 0 });
  });

  it('a spaceport (3 carbon + 2 food) upgrades a colony: +1 VP; at most 3', () => {
    let s = inMain(game4(), 'p0');
    s = setHand(s, 'p0', { wood: 9, wheat: 6 });
    const colony = s.starfarers.systems.flatMap((x) => x.sites).find((x) => x.owner === 'p0' && !x.isSpaceport)!;
    s = act(s, { type: 'sfBuild', playerId: 'p0', item: 'spaceport', siteId: colony.id });
    expect(vp(s, 'p0')).toBe(5);
    expect(hand(s, 'p0')).toMatchObject({ wood: 6, wheat: 4 });
    s = act(s, { type: 'sfBuild', playerId: 'p0', item: 'spaceport' });
    expect(vp(s, 'p0')).toBe(6);
    // Every colony is a spaceport now (3 shipyards used).
    expect(() => act(s, { type: 'sfBuild', playerId: 'p0', item: 'spaceport' })).toThrow();
  });

  it('ships are built on an unoccupied spaceport site of yours; 3 transport ships at most', () => {
    let s = inMain(game4(), 'p0');
    s = setHand(s, 'p0', { ore: 9, brick: 9, wood: 9, wheat: 9, sheep: 9 });
    const site = freeSpaceportSite(s, 'p0');
    expect(() => act(s, { type: 'sfBuild', playerId: 'p0', item: 'colonyShip', nodeId: 'v0_-20' })).toThrow();
    s = act(s, { type: 'sfBuild', playerId: 'p0', item: 'tradeShip', nodeId: site });
    expect(s.starfarers.ships.filter((x) => x.owner === 'p0')).toHaveLength(2);
    expect(hand(s, 'p0')).toMatchObject({ ore: 8, brick: 8, sheep: 7 });
    // Both spaceport sites are taken now.
    expect(() => act(s, { type: 'sfBuild', playerId: 'p0', item: 'colonyShip' })).toThrow(/unoccupied spaceport site/);
    // A second spaceport gives room for a third ship, but not a fourth.
    s = act(s, { type: 'sfBuild', playerId: 'p0', item: 'spaceport' });
    s = act(s, { type: 'sfBuild', playerId: 'p0', item: 'colonyShip' });
    expect(s.starfarers.ships.filter((x) => x.owner === 'p0')).toHaveLength(3);
    expect(() => act(s, { type: 'sfBuild', playerId: 'p0', item: 'colonyShip' })).toThrow(/3 transport ships/);
  });

  it('mothership upgrades: cannon 2 carbon (max 6), freight pod 2 ore (max 5), booster 2 fuel (max 6)', () => {
    let s = inMain(game4(), 'p0');
    s = setHand(s, 'p0', { wood: 20, ore: 20, brick: 20 });
    for (let i = 0; i < 6; i++) s = act(s, { type: 'sfBuild', playerId: 'p0', item: 'cannon' });
    expect(() => act(s, { type: 'sfBuild', playerId: 'p0', item: 'cannon' })).toThrow();
    for (let i = 0; i < 5; i++) s = act(s, { type: 'sfBuild', playerId: 'p0', item: 'freightPod' });
    expect(() => act(s, { type: 'sfBuild', playerId: 'p0', item: 'freightPod' })).toThrow();
    for (let i = 0; i < 5; i++) s = act(s, { type: 'sfBuild', playerId: 'p0', item: 'booster' });
    expect(() => act(s, { type: 'sfBuild', playerId: 'p0', item: 'booster' })).toThrow();
    expect(s.starfarers.motherships.p0).toMatchObject({ cannons: 6, freightPods: 5, boosters: 6 });
    expect(hand(s, 'p0')).toMatchObject({ wood: 8, ore: 10, brick: 10 });
    expect(SF_COSTS.cannon).toEqual({ wood: 2 });
  });

  it("an empty upgrades tray can't supply an upgrade", () => {
    let s = inMain(game4(), 'p0');
    s = setHand(s, 'p0', { wood: 2 });
    s = patchSf(s, { upgradeTray: { ...s.starfarers.upgradeTray!, cannon: 0 } });
    expect(() => act(s, { type: 'sfBuild', playerId: 'p0', item: 'cannon' })).toThrow();
  });

  it("at 3 players only the colonies of the 3 colours' supplies count (9 colonies each)", () => {
    let s = inMain(game4(), 'p0');
    s = setHand(s, 'p0', { ore: 9, brick: 9, wood: 9, wheat: 9 });
    // 9 colonies in all: 3 on the board + 6 more under colony ships / colonies.
    s = patchSf(s, {
      systems: s.starfarers.systems.map((sys) =>
        sys.id === 'sys-1' || sys.id === 'sys-2'
          ? { ...sys, sites: sys.sites.map((x) => ({ ...x, owner: 'p0' })) }
          : sys,
      ),
    });
    expect(() => act(s, { type: 'sfBuild', playerId: 'p0', item: 'colonyShip' })).toThrow(/No colonies left/);
  });
});

describe('Flight phase (Rulebook pp. 6-8)', () => {
  it('without a ship on the board the flight phase is skipped', () => {
    let s = removeShips(inMain(game4(), 'p0'), 'p0');
    s = act(s, { type: 'endTurn', playerId: 'p0' });
    expect(s.phase).toBe('rollOrPlayKnight');
    expect(s.playerOrder[s.currentPlayerIndex]).toBe('p1');
  });

  it('shake: two coloured balls give the base speed; speed = base + boosters; one intersection per step', () => {
    let s = inMain(game4(), 'p0');
    s = { ...s, rngState: rngForShake([2, 3]) };
    s = act(s, { type: 'endTurn', playerId: 'p0' });
    expect(s.phase).toBe('sfFlight');
    expect(s.starfarers.lastShake).toMatchObject({ baseSpeed: 5, encounter: false });
    const sh = s.starfarers.ships.find((x) => x.owner === 'p0')!;
    expect(sh.mpLeft).toBe(6); // 5 + 1 booster
    // Not an intersection next to the ship: refused.
    const far = pathTo(s, sh.nodeId, farNode(s));
    expect(() => act(s, { type: 'sfMoveShip', playerId: 'p0', shipId: sh.id, toNodeId: far[1]! })).toThrow();
    s = move(s, 'p0', sh.id, far.slice(0, 6));
    expect(ship(s, sh.id)!.mpLeft).toBe(0);
    expect(() => act(s, { type: 'sfMoveShip', playerId: 'p0', shipId: sh.id, toNodeId: far[6]! })).toThrow();
  });

  it('a black ball: base speed 3 and an encounter', () => {
    let s = inMain(game4(), 'p0');
    s = { ...s, rngState: rngForShake([0, 2]) };
    s = act(s, { type: 'endTurn', playerId: 'p0' });
    expect(s.starfarers.lastShake).toMatchObject({ baseSpeed: 3, encounter: true });
    expect(s.phase).toBe('sfDecision');
    expect(s.starfarers.pending![0]).toMatchObject({ kind: 'encounter', playerId: 'p0' });
  });

  it('ships may turn back and pass occupied intersections, but not end on one', () => {
    let s = inFlight(game4(), 'p0', 4);
    const sh = s.starfarers.ships.find((x) => x.owner === 'p0')!;
    const path = pathTo(s, sh.nodeId, farNode(s));
    // Another ship two steps ahead.
    s = putShip(s, 'p1', 'colony', path[1]!, 'blocker');
    s = move(s, 'p0', sh.id, [path[0]!, path[1]!]);
    expect(() => act(s, { type: 'endTurn', playerId: 'p0' })).toThrow();
    s = move(s, 'p0', sh.id, [path[0]!]); // turn back
    s = act(s, { type: 'endTurn', playerId: 'p0' });
    expect(s.phase).not.toBe('sfFlight');
  });

  it("a ship can't end on another player's spaceport site; a step that would leave it stranded is refused", () => {
    const s0 = inFlight(game4(), 'p0', 3);
    const redSites = sfSpaceportSites(s0.starfarers, 'p1');
    const target = redSites.find((n) => !sfOccupied(s0.starfarers, n))!;
    expect(sfIsOthersSpaceportSite(s0.starfarers, target, 'p0')).toBe(true);
    const sh = putShip(s0, 'p0', 'colony', s0.starfarers.spaceNodes[target]!.neighbors.find((n) => !sfOccupied(s0.starfarers, n))!, 'x');
    const st = inFlight(sh, 'p0', 3);
    const x = ship(st, 'x')!;
    expect(sfCanEndAt(st.starfarers, x, target)).toBe(false);
    const m = move(st, 'p0', 'x', [target]);
    expect(() => act(m, { type: 'endTurn', playerId: 'p0' })).toThrow();
    // With no speed left, the step onto it is refused outright.
    const last = { ...st, starfarers: { ...st.starfarers, ships: st.starfarers.ships.map((y) => (y.id === 'x' ? { ...y, mpLeft: 1 } : y)) } };
    expect(() => act(last, { type: 'sfMoveShip', playerId: 'p0', shipId: 'x', toNodeId: target })).toThrow();
  });

  it("a trade ship never ends on a colony site, a colony ship never on a docking point", () => {
    const s = game4();
    const site = siteNode(s, 'sys-6', 0);
    const dock = s.starfarers.outposts[0]!.nodeId;
    const t = { id: 't', owner: 'p0', kind: 'trade' as const, nodeId: 'v0_0', mpLeft: 3, cargo: 0, startNodeId: 'v0_0' };
    const c = { ...t, id: 'c', kind: 'colony' as const };
    expect(sfCanEndAt(s.starfarers, t, site)).toBe(false);
    expect(sfCanEndAt(s.starfarers, c, site)).toBe(true);
    expect(sfCanEndAt(s.starfarers, c, dock)).toBe(false);
    expect(sfCanEndAt(s.starfarers, t, dock)).toBe(false);
  });

  it('ships move one by one: a ship that stopped may not move again', () => {
    let s = inMain(game4(), 'p0');
    s = setHand(s, 'p0', { ore: 1, brick: 1, wood: 1, wheat: 1 });
    s = act(s, { type: 'sfBuild', playerId: 'p0', item: 'colonyShip' });
    s = inFlight(s, 'p0', 3);
    const [a, b] = s.starfarers.ships.filter((x) => x.owner === 'p0');
    const pa = pathTo(s, a!.nodeId, farNode(s));
    s = move(s, 'p0', a!.id, [pa[0]!]);
    const pb = pathTo(s, b!.nodeId, farNode(s, 'scientists'));
    s = move(s, 'p0', b!.id, [pb[0]!]);
    expect(ship(s, a!.id)!.done).toBe(true);
    expect(() => act(s, { type: 'sfMoveShip', playerId: 'p0', shipId: a!.id, toNodeId: pa[1]! })).toThrow();
  });
});

describe('Exploring, pirate bases and ice planets (Rulebook pp. 7-8)', () => {
  function nearSystem(sysId: string, discs: Array<ReturnType<typeof N> | { kind: 'pirate' | 'ice'; req: number }>) {
    let s = game4();
    discs.forEach((d, i) => (s = setHidden(s, sysId, i, d)));
    const sys = s.starfarers.systems.find((x) => x.id === sysId)!;
    // A ship two steps from an intersection next to planet 0 only.
    const target = sfNodesAdjacentToSystem(s.starfarers, sys).find((n) => {
      const hx = s.starfarers.spaceNodes[n]!.hexIds!;
      return s.starfarers.spaceNodes[n]!.kind === 'space' && hx.includes(sys.planets[0]!.hexId!) && !hx.some((h) => sys.hexIds!.includes(h) && h !== sys.planets[0]!.hexId);
    })!;
    const before = Object.keys(s.starfarers.spaceNodes).find((n) => {
      const p = (() => {
        try {
          return pathTo(s, n, target);
        } catch {
          return null;
        }
      })();
      return p?.length === 2 && !sfNodesAdjacentToSystem(s.starfarers, sys).includes(n) && !sfNodesAdjacentToSystem(s.starfarers, sys).includes(p[0]!) && s.starfarers.spaceNodes[n]!.kind === 'space';
    })!;
    s = putShip(s, 'p0', 'colony', before, 'x');
    return { s: inFlight(s, 'p0', 3), sys, target, path: pathTo(s, before, target) };
  }

  it('reaching an intersection next to an unexplored system reveals all its discs; the ship flies on', () => {
    const { s: s0, path } = nearSystem('sys-6', [N(5), N(9), N(10)]);
    let s = move(s0, 'p0', 'x', [path[0]!]);
    expect(s.starfarers.systems.find((x) => x.id === 'sys-6')!.explored).toBe(false);
    s = move(s, 'p0', 'x', [path[1]!]);
    const sys = s.starfarers.systems.find((x) => x.id === 'sys-6')!;
    expect(sys.explored).toBe(true);
    expect(sys.planets.map((p) => p.number)).toEqual([5, 9, 10]);
    expect(Object.keys(s.starfarers.hiddenDiscs!).some((k) => k.startsWith('sys-6-'))).toBe(false);
    expect(ship(s, 'x')!.mpLeft).toBe(2);
  });

  it('a pirate base is freed at once with enough cannons: a fame medal (1 VP, never lost) and a reserve disc', () => {
    const { s: s0, path } = nearSystem('sys-6', [{ kind: 'pirate', req: 4 }, N(9), N(10)]);
    const reserve = s0.starfarers.reserveNumbers[0];
    // 3 cannons: not enough.
    let weak = setMothership(s0, 'p0', { cannons: 3 });
    weak = move(weak, 'p0', 'x', path);
    expect(weak.starfarers.systems.find((x) => x.id === 'sys-6')!.planets[0]!.obstacle).toMatchObject({ kind: 'pirate', req: 4 });
    // 3 cannons + a Scientists cannon card: freed.
    let strong = setMothership(s0, 'p0', { cannons: 3, friendshipCards: ['scientists:3'] });
    strong = move(strong, 'p0', 'x', path);
    const pl = strong.starfarers.systems.find((x) => x.id === 'sys-6')!.planets[0]!;
    expect(pl.obstacle).toBeNull();
    expect(pl.number).toBe(reserve);
    expect(strong.starfarers.motherships.p0!.specialMedals).toBe(1);
    expect(vp(strong, 'p0')).toBe(5);
  });

  it('an ice planet is terraformed with enough freight pods', () => {
    const { s: s0, path } = nearSystem('sys-6', [{ kind: 'ice', req: 3 }, N(9), N(10)]);
    const s = move(setMothership(s0, 'p0', { freightPods: 3 }), 'p0', 'x', path);
    expect(s.starfarers.systems.find((x) => x.id === 'sys-6')!.planets[0]!.obstacle).toBeNull();
    expect(s.starfarers.motherships.p0!.specialMedals).toBe(1);
  });

  it("no colony next to a pirate base / ice planet; the system's other site is fine", () => {
    let s = revealAs(game4(), 'sys-6', [{ kind: 'pirate', req: 6 }, N(9), N(10)]);
    const sys = s.starfarers.systems.find((x) => x.id === 'sys-6')!;
    const blocked = sys.sites.find((x) => x.planetIndices.includes(0))!;
    const free = sys.sites.find((x) => !x.planetIndices.includes(0))!;
    s = putShip(s, 'p0', 'colony', blocked.nodeId!, 'a');
    s = putShip(s, 'p0', 'colony', free.nodeId!, 'b');
    s = inFlight(s, 'p0', 3);
    expect(() => act(s, { type: 'sfEstablish', playerId: 'p0', shipId: 'a' })).toThrow(/pirate base/);
    s = act(s, { type: 'sfEstablish', playerId: 'p0', shipId: 'b' });
    expect(vp(s, 'p0')).toBe(5);
    expect(ship(s, 'b')).toBeUndefined();
  });
});

describe('Founding colonies and trade stations (Rulebook p. 7)', () => {
  it('3 players: only 2 colonies per planetary system', () => {
    let s = revealAs(sfGame(3, 1, COLORS.slice(0, 3)), 'sys-6', [N(5), N(9), N(10)]);
    const sites = s.starfarers.systems.find((x) => x.id === 'sys-6')!.sites;
    s = putShip(s, 'p0', 'colony', sites[0]!.nodeId!, 'a');
    s = putShip(s, 'p0', 'colony', sites[1]!.nodeId!, 'b');
    s = putShip(s, 'p0', 'colony', sites[2]!.nodeId!, 'c');
    s = inFlight(s, 'p0', 3);
    s = act(s, { type: 'sfEstablish', playerId: 'p0', shipId: 'a' });
    s = act(s, { type: 'sfEstablish', playerId: 'p0', shipId: 'b' });
    expect(() => act(s, { type: 'sfEstablish', playerId: 'p0', shipId: 'c' })).toThrow(/3-player/);
  });

  it('a trade station needs more freight pods than stations there; first station takes the friendship marker (2 VP); more stations take it over', () => {
    let s = game4();
    const out = s.starfarers.outposts.find((o) => o.id === 'merchants')!;
    const notch = s.starfarers.spaceNodes[out.nodeId]!.neighbors[0]!;
    s = putShip(s, 'p0', 'trade', notch, 'w');
    s = inFlight(s, 'p0', 3);
    // No freight pod: can't dock (and may not end on the docking point).
    expect(() => act(move(s, 'p0', 'w', [out.nodeId]), { type: 'sfEstablish', playerId: 'p0', shipId: 'w' })).toThrow(/freight pod/);
    s = setMothership(s, 'p0', { freightPods: 1 });
    s = move(s, 'p0', 'w', [out.nodeId]);
    s = act(s, { type: 'sfEstablish', playerId: 'p0', shipId: 'w', friendshipCardId: 'merchants:3' });
    expect(s.starfarers.outposts.find((o) => o.id === 'merchants')!).toMatchObject({ stations: ['p0'], friendshipHolder: 'p0' });
    expect(s.starfarers.motherships.p0!.friendshipCards).toEqual(['merchants:3']);
    expect(vp(s, 'p0')).toBe(6);
    // Red: 2 pods, 2 stations → more than White → takes the marker.
    s = setMothership(s, 'p1', { freightPods: 3 });
    for (const id of ['r1', 'r2']) {
      s = putShip(s, 'p1', 'trade', notch, id);
      s = inFlight(s, 'p1', 3);
      s = move(s, 'p1', id, [out.nodeId]);
      s = act(s, { type: 'sfEstablish', playerId: 'p1', shipId: id });
      const holder = s.starfarers.outposts.find((o) => o.id === 'merchants')!.friendshipHolder;
      // A tie keeps the marker with White.
      expect(holder).toBe(id === 'r1' ? 'p0' : 'p1');
    }
    expect(vp(s, 'p0')).toBe(4);
    expect(vp(s, 'p1')).toBe(6);
  });

  it('a colony ship parked on a colony site must leave or found the colony on its next flight', () => {
    let s = revealAs(game4(), 'sys-6', [{ kind: 'pirate', req: 6 }, N(9), N(10)]);
    const blocked = s.starfarers.systems.find((x) => x.id === 'sys-6')!.sites.find((x) => x.planetIndices.includes(0))!;
    const nb = s.starfarers.spaceNodes[blocked.nodeId!]!.neighbors[0]!;
    s = putShip(s, 'p0', 'colony', nb, 'x');
    s = inFlight(s, 'p0', 3);
    s = move(s, 'p0', 'x', [blocked.nodeId!]);
    s = act(s, { type: 'endTurn', playerId: 'p0' });
    expect(ship(s, 'x')!.parkedAt).toBe(blocked.nodeId);
    // Next flight: staying is refused; moving away is fine.
    let t = inFlight(s, 'p0', 3);
    expect(() => act(t, { type: 'endTurn', playerId: 'p0' })).toThrow(/colony site/);
    t = move(t, 'p0', 'x', [nb]);
    t = act(t, { type: 'endTurn', playerId: 'p0' });
    expect(ship(t, 'x')!.parkedAt).toBeUndefined();
  });
});

describe('Encounters (Rulebook p. 8)', () => {
  function encounter(cardId: string, pid = 'p0') {
    let s = inMain(game4(), pid);
    s = patchSf(s, { encounterDeck: [cardId] });
    s = { ...s, rngState: rngForShake([0, 3]) };
    return act(s, { type: 'endTurn', playerId: pid });
  }

  it('the Merchant: offer 2 → 1 resource of your choice + 1 fame medal piece', () => {
    let s = encounter('merchantGift');
    s = setHand(s, 'p0', { ore: 2, wood: 1 });
    expect(s.starfarers.pendingEncounter).toMatchObject({ cardId: 'merchantGift', answer: 'number' });
    expect(() => act(s, { type: 'sfResolveEncounter', playerId: 'p0', choiceIndex: 2, gift: { ore: 1 } })).toThrow();
    s = act(s, { type: 'sfResolveEncounter', playerId: 'p0', choiceIndex: 2, gift: { ore: 2 } });
    expect(s.starfarers.pending![0]).toMatchObject({ kind: 'takeResources', count: 1 });
    s = act(s, { type: 'sfDecide', playerId: 'p0', resource: 'wheat' });
    expect(hand(s, 'p0')).toMatchObject({ ore: 0, wood: 1, wheat: 1 });
    expect(s.starfarers.motherships.p0!.fameMedalPieces).toBe(2);
    expect(s.phase).toBe('sfFlight');
    expect(ship(s, s.starfarers.ships.find((x) => x.owner === 'p0')!.id)!.mpLeft).toBe(4); // base 3 + 1 booster
  });

  it('the Merchant: offer nothing → every player gives you 1 resource of their choice, you lose 2 fame medal pieces', () => {
    let s = encounter('merchantGift');
    s = setMothership(s, 'p0', { fameMedalPieces: 3 });
    s = setHand(s, 'p0', {});
    s = setHand(s, 'p2', {});
    s = act(s, { type: 'sfResolveEncounter', playerId: 'p0', choiceIndex: 0 });
    // p1 and p3 hold cards (p2 has none).
    expect(s.starfarers.pending!.map((x) => [x.kind, x.playerId])).toEqual([
      ['giveResource', 'p1'],
      ['giveResource', 'p3'],
    ]);
    expect(getActingPlayerId(s)).toBe('p1');
    const r1 = (Object.keys(hand(s, 'p1')) as Array<keyof typeof EMPTY>).find((r) => hand(s, 'p1')[r] > 0)!;
    s = act(s, { type: 'sfDecide', playerId: 'p1', resource: r1 });
    const r3 = (Object.keys(hand(s, 'p3')) as Array<keyof typeof EMPTY>).find((r) => hand(s, 'p3')[r] > 0)!;
    s = act(s, { type: 'sfDecide', playerId: 'p3', resource: r3 });
    expect(cards(s, 'p0')).toBe(2);
    expect(s.starfarers.motherships.p0!.fameMedalPieces).toBe(1);
  });

  it('the Merchant: offer 1 → 1 food, lose 1 fame medal piece (never below 0); offer 3 → any 2 + 1 piece', () => {
    let s = encounter('merchantGift');
    s = setMothership(s, 'p0', { fameMedalPieces: 0 });
    s = setHand(s, 'p0', { ore: 1 });
    s = act(s, { type: 'sfResolveEncounter', playerId: 'p0', choiceIndex: 1, gift: { ore: 1 } });
    expect(hand(s, 'p0')).toMatchObject({ ore: 0, wheat: 1 });
    expect(s.starfarers.motherships.p0!.fameMedalPieces).toBe(0);
    let t = encounter('merchantGift');
    t = setHand(t, 'p0', { ore: 3 });
    t = act(t, { type: 'sfResolveEncounter', playerId: 'p0', choiceIndex: 3, gift: { ore: 3 } });
    t = act(t, { type: 'sfDecide', playerId: 'p0', resources: { wood: 1, brick: 1 } });
    expect(hand(t, 'p0')).toMatchObject({ ore: 0, wood: 1, brick: 1 });
    expect(t.starfarers.motherships.p0!.fameMedalPieces).toBe(2);
  });

  it('the space pirate: flee with boosters >= the right neighbour’s → escape', () => {
    let s = encounter('spacePirate');
    s = setMothership(s, 'p3', { boosters: 1 }); // p0's right neighbour
    const before = s.starfarers.motherships.p0;
    s = act(s, { type: 'sfResolveEncounter', playerId: 'p0', choiceIndex: 0 });
    expect(s.phase).toBe('sfFlight');
    expect(s.starfarers.motherships.p0).toEqual(before);
  });

  it('the space pirate: a fight won adds an upgrade + 1 fame piece; lost removes an upgrade', () => {
    let s = encounter('spacePirate');
    s = setMothership(s, 'p0', { cannons: 6 });
    s = setMothership(s, 'p3', { cannons: 0, boosters: 5 });
    s = act(s, { type: 'sfResolveEncounter', playerId: 'p0', choiceIndex: 0 }); // flee fails → fight
    expect(s.starfarers.pending![0]).toMatchObject({ kind: 'addUpgrade', playerId: 'p0' });
    s = act(s, { type: 'sfDecide', playerId: 'p0', upgrade: 'freightPod' });
    expect(s.starfarers.motherships.p0).toMatchObject({ freightPods: 1, fameMedalPieces: 2 });
    let t = encounter('spacePirate');
    t = setMothership(t, 'p0', { cannons: 0 });
    t = setMothership(t, 'p3', { cannons: 6 });
    t = act(t, { type: 'sfResolveEncounter', playerId: 'p0', choiceIndex: 1 }); // fight
    expect(t.starfarers.pending![0]).toMatchObject({ kind: 'removeUpgrade' });
    expect(() => act(t, { type: 'sfDecide', playerId: 'p0', upgrade: 'cannon' })).toThrow();
    t = act(t, { type: 'sfDecide', playerId: 'p0', upgrade: 'booster' });
    expect(t.starfarers.motherships.p0!.boosters).toBe(0);
    expect(t.starfarers.motherships.p0!.fameMedalPieces).toBe(1);
  });

  it('fame medal pieces: 2 = 1 VP; won special tokens are kept', () => {
    let s = setMothership(game4(), 'p0', { fameMedalPieces: 5, specialMedals: 2 });
    expect(vp(s, 'p0')).toBe(4 + 2 + 2);
    s = setMothership(s, 'p0', { fameMedalPieces: 0 });
    expect(vp(s, 'p0')).toBe(6);
  });
});

describe('Starfarers has no base-game pieces', () => {
  it('roads, settlements, cities, development cards and the robber are refused', () => {
    const s = inMain(game4(), 'p0');
    expect(() => act(s, { type: 'buyDevCard', playerId: 'p0' })).toThrow(/Starfarers has no/);
    expect(() => act(s, { type: 'buildRoad', playerId: 'p0', edge: 'e1' } as never)).toThrow(/Starfarers has no/);
  });

  it('negative card counts are refused', () => {
    let s = game4();
    s = setHand(s, 'p1', { ore: 10 });
    s = roll(s, 'p0', 7);
    expect(() => act(s, { type: 'discard', playerId: 'p1', resources: { ore: 6, wood: -1 } })).toThrow(/Bad resource/);
  });

  it('a trade ship on a docking point must build its trade station there', () => {
    let s = setMothership(game4(), 'p0', { freightPods: 1 });
    const out = s.starfarers.outposts.find((o) => o.id === 'greenFolk')!;
    s = putShip(s, 'p0', 'trade', s.starfarers.spaceNodes[out.nodeId]!.neighbors[0]!, 'w');
    s = inFlight(s, 'p0', 3);
    s = move(s, 'p0', 'w', [out.nodeId]);
    expect(() => act(s, { type: 'endTurn', playerId: 'p0' })).toThrow();
    s = act(s, { type: 'sfEstablish', playerId: 'p0', shipId: 'w' });
    s = act(s, { type: 'endTurn', playerId: 'p0' });
    expect(s.starfarers.outposts.find((o) => o.id === 'greenFolk')!.stations).toEqual(['p0']);
  });
});

describe('Winning (Rulebook p. 8)', () => {
  it('15 VP on your turn wins at once', () => {
    let s = revealAs(game4(), 'sys-6', [N(5), N(9), N(10)]);
    s = setMothership(s, 'p0', { fameMedalPieces: 20 }); // 14 VP
    const site = s.starfarers.systems.find((x) => x.id === 'sys-6')!.sites[0]!;
    s = putShip(s, 'p0', 'colony', site.nodeId!, 'x');
    s = inFlight(s, 'p0', 3);
    s = act(s, { type: 'sfEstablish', playerId: 'p0', shipId: 'x' });
    expect(s.phase).toBe('gameOver');
    expect(s.winner).toBe('p0');
  });

  it("reaching 15 VP on someone else's turn wins only when your own turn comes", () => {
    let s = inMain(game4(), 'p0');
    s = setMothership(s, 'p0', { friendshipCards: ['travelers:4'] });
    s = setMothership(s, 'p1', { fameMedalPieces: 21 }); // 14 VP, odd piece
    s = setHand(s, 'p1', { ore: 1 });
    s = act(s, { type: 'sfTravelers', playerId: 'p0', card: 'donation', target: 'p1', resource: 'ore' });
    s = act(s, { type: 'sfDecide', playerId: 'p1', accept: true });
    expect(vp(s, 'p1')).toBe(15);
    expect(s.phase).toBe('main');
    s = removeShips(s, 'p0');
    s = act(s, { type: 'endTurn', playerId: 'p0' });
    expect(s.winner).toBe('p1');
  });
});
