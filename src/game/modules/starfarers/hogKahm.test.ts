import { describe, expect, it } from 'vitest';
import { act, inFlight, inMain, patchSf, putShip, revealAs, setHand, setMothership, ship } from './testSupport';
import { encounter, neGame, pendingHead } from './neTestSupport';
import { HOG_LOCATION_MARKERS, hexCorners } from './neBoards';
import { hexKey } from './board';
import { sfCanEndAt } from './queries';
import { hogDiplomatsDock } from './hogKahm';
import type { StarfarersGame } from './state';
import type { SfHogKahmState } from '../../types';

const N = (x: number) => ({ kind: 'number' as const, numbers: [x] });
const fame = (s: StarfarersGame, pid: string) => s.starfarers.motherships[pid]!.fameMedalPieces;

function patchHog(s: StarfarersGame, patch: Partial<SfHogKahmState>): StarfarersGame {
  return patchSf(s, { hogKahm: { ...s.starfarers.hogKahm!, ...patch } });
}

/** A free intersection next to `target` from which a ship may step onto it. */
function approach(s: StarfarersGame, target: string): string {
  const n = s.starfarers.spaceNodes[target]!.neighbors.find(
    (x) => !s.starfarers.ships.some((sh) => sh.nodeId === x) && s.starfarers.spaceNodes[x]!.kind === 'space',
  );
  if (!n) throw new Error(`no approach to ${target}`);
  return n;
}

/** `pid`'s ship `id` (of `kind`) flies from next to `target` onto it this flight. */
function flyOnto(s: StarfarersGame, pid: string, kind: 'colony' | 'trade' | 'mission', id: string, target: string, cargo = 0): StarfarersGame {
  let t = putShip(s, pid, kind, approach(s, target), id);
  if (cargo) t = patchSf(t, { ships: t.starfarers.ships.map((x) => (x.id === id ? { ...x, cargo } : x)) });
  t = inFlight(t, pid, 5);
  return act(t, { type: 'sfMoveShip', playerId: pid, shipId: id, toNodeId: target });
}

describe('The Pirate Hog Kahm: set-up (pp. 6-7)', () => {
  it("moves the Diplomats' outpost above the nebula field; markers, the asteroid and its escape pods", () => {
    for (const n of [3, 4]) {
      const s = neGame('hogKahm', n);
      const sf = s.starfarers;
      expect(sf.outposts.find((o) => o.id === 'diplomats')!.hexIds!.sort()).toEqual(['4,-10', '5,-10', '5,-11']);
      expect(sf.hexes!['8,-16']!.sector?.kind).toBe('empty');
      const h = sf.hogKahm!;
      expect(h.locationMarkers).toEqual(HOG_LOCATION_MARKERS);
      expect(h.asteroidHexId).toBe(hexKey(4, -6));
      expect(h.asteroidPods).toBe(2 * n);
      expect(h.podSupply).toBe(18 - 2 * n);
      expect(h.locationCard).toMatchObject({ number: null, spaces: [{ reward: 'freightPod' }, { reward: 'booster' }, { reward: 'cannon' }] });
      expect([...h.locationDeck].sort()).toEqual([1, 2, 3, 4, 5, 6]);
      expect(h.baseHexId).toBeNull();
      expect(h.baseFields).toBe(n === 3 ? 2 : 3);
      expect(h.reinforcementSupply).toEqual({ two: 7, four: 3 });
      // The 2 ice planet discs are replaced by the '2' and '3' pirate bases.
      const specials = Object.values(sf.hiddenDiscs!).flatMap((d) => (d.kind === 'number' ? [] : [`${d.kind}${d.req}`]));
      expect(specials.sort()).toEqual(['pirate2', 'pirate3', 'pirate4', 'pirate5', 'pirate6']);
    }
  });
});

describe('The Pirate Hog Kahm: escape pods (pp. 7-8)', () => {
  it('defeating a pirate base costs 1 cannon and leaves 1 escape pod per player on the planet', () => {
    let s = revealAs(neGame('hogKahm', 4), 'sys-7', [{ kind: 'pirate', req: 2 }, N(5), N(9)]);
    s = setMothership(s, 'p0', { cannons: 2 });
    const corner = hexCorners(s.starfarers.spaceNodes, '3,-5').find((n) => s.starfarers.spaceNodes[n]!.kind === 'space' && !s.starfarers.spaceNodes[n]!.hexIds!.includes('3,-4'))!;
    s = flyOnto(s, 'p0', 'colony', 'c', corner);
    const planet = s.starfarers.systems.find((x) => x.id === 'sys-7')!.planets[0]!;
    expect(planet.obstacle).toBeNull();
    expect(planet.tokens).toBe(4);
    expect(s.starfarers.motherships.p0!.cannons).toBe(1);
    expect(s.starfarers.motherships.p0!.specialMedals).toBe(1);
    expect(s.starfarers.hogKahm!.podSupply).toBe(18 - 8 - 4);
  });

  it('a corvette picks up as many as its freight pods allow (1 → 1, 2-3 → 2, 4-5 → 3), flying onto or over the spot', () => {
    const corner = 'v10_-8';
    for (const [pods, carry] of [
      [0, 0],
      [1, 1],
      [3, 2],
      [4, 3],
    ] as const) {
      let s = setMothership(neGame('hogKahm'), 'p0', { freightPods: pods });
      s = flyOnto(s, 'p0', 'mission', 'cv', corner);
      for (let i = 0; i < carry; i++) s = act(s, { type: 'sfMission', playerId: 'p0', kind: 'pickupPod', shipId: 'cv' });
      expect(ship(s, 'cv')!.cargo).toBe(carry);
      expect(s.starfarers.hogKahm!.asteroidPods).toBe(8 - carry);
      expect(() => act(s, { type: 'sfMission', playerId: 'p0', kind: 'pickupPod', shipId: 'cv' })).toThrow(/freight pods/);
    }
    // Only a corvette, and only after moving there.
    let s = setMothership(neGame('hogKahm'), 'p0', { freightPods: 2 });
    s = flyOnto(s, 'p0', 'colony', 'col', corner);
    expect(() => act(s, { type: 'sfMission', playerId: 'p0', kind: 'pickupPod', shipId: 'col' })).toThrow(/only be transported on a corvette/);
    s = putShip(setMothership(neGame('hogKahm'), 'p0', { freightPods: 2 }), 'p0', 'mission', corner, 'cv');
    s = inFlight(s, 'p0');
    expect(() => act(s, { type: 'sfMission', playerId: 'p0', kind: 'pickupPod', shipId: 'cv' })).toThrow(/onto or over/);
  });

  it('surplus escape pods go back to the supply when freight pods are lost', () => {
    let s = setMothership(neGame('hogKahm'), 'p0', { freightPods: 4 });
    s = putShip(s, 'p0', 'mission', 'v10_-8', 'cv');
    s = patchSf(s, { ships: s.starfarers.ships.map((x) => (x.id === 'cv' ? { ...x, cargo: 3 } : x)) });
    s = setMothership(inMain(s, 'p0'), 'p0', { freightPods: 1 });
    s = act(setHand(s, 'p0', { sheep: 2 }), { type: 'bankTrade', playerId: 'p0', give: 'sheep', receive: 'ore' });
    expect(ship(s, 'cv')!.cargo).toBe(1);
    expect(s.starfarers.hogKahm!.podSupply).toBe(10 + 2);
  });

  it("delivering over the Diplomats' docking point covers reward spaces; a full card reveals the next and Hog Kahm's base", () => {
    let s = setMothership(neGame('hogKahm'), 'p0', { freightPods: 4 });
    s = patchHog(s, { locationDeck: [1, 2, 3, 4, 6, 5] });
    const dock = hogDiplomatsDock(s.starfarers)!;
    s = flyOnto(s, 'p0', 'mission', 'cv', dock, 3);
    expect(sfCanEndAt(s.starfarers, ship(s, 'cv')!, dock)).toBe(false); // passing over only
    const before = s.starfarers.motherships.p0!;
    s = act(s, { type: 'sfMission', playerId: 'p0', kind: 'deliverPods', shipId: 'cv', space: 1 }); // booster
    s = act(s, { type: 'sfMission', playerId: 'p0', kind: 'deliverPods', shipId: 'cv', space: 2, reward: false }); // fame instead of the cannon
    expect(() => act(s, { type: 'sfMission', playerId: 'p0', kind: 'deliverPods', shipId: 'cv', space: 1 })).toThrow(/free reward space/);
    expect(s.starfarers.motherships.p0!.boosters).toBe(before.boosters + 1);
    expect(s.starfarers.motherships.p0!.cannons).toBe(before.cannons);
    expect(fame(s, 'p0')).toBe(before.fameMedalPieces + 1);
    s = act(s, { type: 'sfMission', playerId: 'p0', kind: 'deliverPods', shipId: 'cv' }); // the freight pod
    const h = s.starfarers.hogKahm!;
    expect(h.locationCard).toMatchObject({ number: 5 });
    expect(h.locationCard!.spaces.every((x) => !x.covered)).toBe(true);
    expect(h.baseHexId).toBe(HOG_LOCATION_MARKERS[5]);
    expect(h.locationMarkers[5]).toBeUndefined();
    expect(h.podSupply).toBe(10 + 3);
    expect(ship(s, 'cv')!.cargo).toBe(0);
    // The corvette flies on off the docking point.
    s = act(s, { type: 'sfMoveShip', playerId: 'p0', shipId: 'cv', toNodeId: s.starfarers.spaceNodes[dock]!.neighbors.find((n) => n !== ship(s, 'cv')!.startNodeId)! });
    expect(s.phase).toBe('sfFlight');
  });
});

describe("The Pirate Hog Kahm: attacking Hog Kahm's base (pp. 9-10)", () => {
  const BASE = HOG_LOCATION_MARKERS[5]!;

  it('once per location, with the cannons fixed on the die; reinforcements add; a full base (3 players: 2 fields) makes him flee', () => {
    let s = neGame('hogKahm', 3);
    s = patchHog(s, { baseHexId: BASE, reinforcementSupply: { two: 6, four: 3 }, reinforcements: { p0: [2] } });
    s = setMothership(setMothership(s, 'p0', { cannons: 3 }), 'p1', { cannons: 4 });
    const corners = hexCorners(s.starfarers.spaceNodes, BASE);
    s = flyOnto(s, 'p0', 'colony', 'a', corners[0]!);
    s = act(s, { type: 'sfMission', playerId: 'p0', kind: 'attackHogKahm', shipId: 'a' });
    expect(s.starfarers.hogKahm!.attackers).toEqual([{ playerId: 'p0', die: 3 }]);
    expect(() => act(s, { type: 'sfMission', playerId: 'p0', kind: 'attackHogKahm', shipId: 'a' })).toThrow(/once in each location/);
    // More cannons later don't change the die.
    s = setMothership(s, 'p0', { cannons: 5 });
    const f0 = fame(s, 'p0');
    const f1 = fame(s, 'p1');
    s = flyOnto(s, 'p1', 'colony', 'b', corners[3]!);
    s = act(s, { type: 'sfMission', playerId: 'p1', kind: 'attackHogKahm', shipId: 'b' });
    // p0: 3 + 2 = 5 beats p1's 4: 2 and 1 fame medal pieces; the strongest takes 1 resource.
    expect(fame(s, 'p0')).toBe(f0 + 2);
    expect(fame(s, 'p1')).toBe(f1 + 1);
    const h = s.starfarers.hogKahm!;
    expect(h.baseHexId).toBeNull();
    expect(h.attackers).toEqual([]);
    expect(h.reinforcements.p0).toEqual([]);
    expect(h.reinforcementSupply).toEqual({ two: 7, four: 3 });
    expect(s.phase).toBe('sfDecision');
    expect(pendingHead(s)).toMatchObject({ kind: 'takeResources', playerId: 'p0', count: 1 });
    s = act(s, { type: 'sfDecide', playerId: 'p0', resources: { ore: 1 } });
    expect(s.phase).toBe('sfFlight');
  });

  it('3 players: a tie gives both attackers 1', () => {
    let s = patchHog(neGame('hogKahm', 3), { baseHexId: BASE, attackers: [{ playerId: 'p1', die: 4 }] });
    s = setMothership(s, 'p0', { cannons: 4 });
    const f0 = fame(s, 'p0');
    const f1 = fame(s, 'p1');
    s = flyOnto(s, 'p0', 'colony', 'a', hexCorners(s.starfarers.spaceNodes, BASE)[0]!);
    s = act(s, { type: 'sfMission', playerId: 'p0', kind: 'attackHogKahm', shipId: 'a' });
    expect([fame(s, 'p0') - f0, fame(s, 'p1') - f1]).toEqual([1, 1]);
    expect(s.starfarers.pending!.filter((p) => p.kind === 'takeResources').map((p) => p.playerId)).toEqual(['p0', 'p1']);
  });

  it('4 players (3 fields): a two-way tie for the top gives both 2, the rest 1; a three-way tie 1 each', () => {
    for (const [cannons, want] of [
      [3, [1, 2, 2]],
      [4, [1, 1, 1]],
    ] as const) {
      let s = patchHog(neGame('hogKahm', 4), {
        baseHexId: BASE,
        attackers: [
          { playerId: 'p1', die: 4 },
          { playerId: 'p2', die: 4 },
        ],
      });
      s = setMothership(s, 'p0', { cannons });
      const before = ['p0', 'p1', 'p2'].map((p) => fame(s, p));
      s = flyOnto(s, 'p0', 'colony', 'a', hexCorners(s.starfarers.spaceNodes, BASE)[0]!);
      s = act(s, { type: 'sfMission', playerId: 'p0', kind: 'attackHogKahm', shipId: 'a' });
      expect(['p0', 'p1', 'p2'].map((p, i) => fame(s, p) - before[i]!)).toEqual(want);
    }
  });

  it('a new location card makes him flee to the new location (the attackers are rewarded, no resource)', () => {
    let s = setMothership(neGame('hogKahm', 4), 'p0', { freightPods: 4 });
    s = patchHog(s, {
      baseHexId: BASE,
      attackers: [{ playerId: 'p1', die: 3 }],
      locationCard: { id: 'location-5', number: 5, spaces: [{ reward: 'booster', covered: false }] },
      locationDeck: [2],
    });
    const f1 = fame(s, 'p1');
    s = flyOnto(s, 'p0', 'mission', 'cv', hogDiplomatsDock(s.starfarers)!, 1);
    s = act(s, { type: 'sfMission', playerId: 'p0', kind: 'deliverPods', shipId: 'cv' });
    expect(fame(s, 'p1')).toBe(f1 + 2);
    expect(s.starfarers.hogKahm!.baseHexId).toBe(HOG_LOCATION_MARKERS[2]);
    expect(s.starfarers.hogKahm!.attackers).toEqual([]);
    expect(s.starfarers.pending ?? []).toEqual([]);
    // The last card: Hog Kahm is driven off for good.
    s = patchHog(s, { locationCard: { id: 'location-2', number: 2, spaces: [{ reward: 'booster', covered: false }] } });
    s = act(patchSf(s, { ships: s.starfarers.ships.map((x) => (x.id === 'cv' ? { ...x, cargo: 1 } : x)) }), {
      type: 'sfMission',
      playerId: 'p0',
      kind: 'deliverPods',
      shipId: 'cv',
    });
    expect(s.starfarers.hogKahm).toMatchObject({ drivenOff: true, baseHexId: null, locationCard: null });
  });
});

describe('The Pirate Hog Kahm: encounter results (p. 3)', () => {
  it("an escape pod next to one of your colonies; only your corvette flying over the colony picks it up", () => {
    let s = encounter(neGame('hogKahm'), 'p0', 'hog-4');
    s = act(s, { type: 'sfResolveEncounter', playerId: 'p0', choiceIndex: 0 });
    expect(pendingHead(s)).toMatchObject({ kind: 'hogPodAtColony', playerId: 'p0' });
    const site = s.starfarers.systems.flatMap((x) => x.sites).find((x) => x.owner === 'p0' && !x.isSpaceport)!;
    const other = s.starfarers.systems.flatMap((x) => x.sites).find((x) => x.owner === 'p1')!;
    expect(() => act(s, { type: 'sfDecide', playerId: 'p0', siteId: other.id })).toThrow(/your colonies/);
    s = act(s, { type: 'sfDecide', playerId: 'p0', siteId: site.id });
    expect(s.starfarers.hogKahm!.colonyPods[site.id]).toBe(1);
    expect(s.starfarers.hogKahm!.podSupply).toBe(9);
    // p1's corvette can't take it; p0's can.
    let t = setMothership(s, 'p1', { freightPods: 1 });
    t = flyOnto(t, 'p1', 'mission', 'cv1', site.nodeId!);
    expect(() => act(t, { type: 'sfMission', playerId: 'p1', kind: 'pickupPod', shipId: 'cv1', from: 'colony' })).toThrow();
    let u = setMothership(s, 'p0', { freightPods: 1 });
    u = flyOnto(u, 'p0', 'mission', 'cv0', site.nodeId!);
    u = act(u, { type: 'sfMission', playerId: 'p0', kind: 'pickupPod', shipId: 'cv0', from: 'colony' });
    expect(ship(u, 'cv0')!.cargo).toBe(1);
    expect(u.starfarers.hogKahm!.colonyPods[site.id]).toBe(0);
  });

  it('a reinforcement token goes under your combat die', () => {
    let s = encounter(neGame('hogKahm'), 'p0', 'hog-9');
    s = act(s, { type: 'sfResolveEncounter', playerId: 'p0', choiceIndex: 0 });
    expect(s.starfarers.hogKahm!.reinforcements.p0).toEqual([4]);
    expect(s.starfarers.hogKahm!.reinforcementSupply.four).toBe(2);
    expect(s.starfarers.motherships.p0!.reinforcementPips).toBe(4);
  });
});
