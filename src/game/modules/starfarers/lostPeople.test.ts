import { describe, expect, it } from 'vitest';
import { calculateVictoryPoints } from '../../scoring/points';
import { act, inFlight, patchSf, putShip, revealAs, setHand, setHidden, setMothership, ship } from './testSupport';
import { encounter, neGame, pendingHead } from './neTestSupport';
import { sfEstablishBlocker } from './queries';
import { lpScientistsDock } from './lostPeople';
import type { StarfarersGame } from './state';

const N = (x: number) => ({ kind: 'number' as const, numbers: [x] });
const ms = (s: StarfarersGame, pid: string) => s.starfarers.motherships[pid]!;

/** `pid`'s ship flies from next to `target` onto it this flight. */
function flyOnto(s: StarfarersGame, pid: string, kind: 'colony' | 'trade' | 'mission', id: string, target: string, cargo = 0): StarfarersGame {
  const from = s.starfarers.spaceNodes[target]!.neighbors.find(
    (x) => !s.starfarers.ships.some((sh) => sh.nodeId === x) && s.starfarers.spaceNodes[x]!.kind === 'space',
  )!;
  let t = putShip(s, pid, kind, from, id);
  if (cargo) t = patchSf(t, { ships: t.starfarers.ships.map((x) => (x.id === id ? { ...x, cargo } : x)) });
  t = inFlight(t, pid, 5);
  return act(t, { type: 'sfMoveShip', playerId: pid, shipId: id, toNodeId: target });
}

/** A research vessel carrying an artifact delivers it at the Scientists' docking point. */
function deliverOne(s: StarfarersGame, pid: string): StarfarersGame {
  const t = flyOnto(s, pid, 'mission', `rv-${pid}`, lpScientistsDock(s.starfarers)!, 1);
  return act(t, { type: 'sfMission', playerId: pid, kind: 'deliverArtifact', shipId: `rv-${pid}` });
}

describe('The Lost People: set-up (p. 22)', () => {
  it("the Scientists' outpost above the nebula field, the Diplomats' and two systems moved, artifact discs", () => {
    const sf = neGame('lostPeople').starfarers;
    const hexes = (id: string) => [...(sf.outposts.find((o) => o.id === id)?.hexIds ?? sf.systems.find((x) => x.id === id)!.hexIds!)].sort();
    expect(hexes('scientists')).toEqual(['4,-10', '5,-10', '5,-11']);
    expect(hexes('diplomats')).toEqual(['3,-11', '3,-12', '4,-12']);
    expect(hexes('sys-2')).toEqual(['6,-13', '6,-14', '7,-14']);
    expect(hexes('sys-3')).toEqual(['0,-10', '1,-10', '1,-11']);
    for (const h of ['0,-13', '8,-16', '5,-8']) expect(sf.hexes![h]!.sector?.kind).toBe('empty');
    const specials = Object.values(sf.hiddenDiscs!).filter((d) => d.kind !== 'number');
    expect(specials).toHaveLength(5);
    expect(specials.every((d) => d.kind === 'artifact')).toBe(true);
    expect(sf.lostPeople).toMatchObject({ outpostDiscovered: false, artifactSupply: 25, finished: [] });
  });

  it('friendship markers are worth only 1 VP', () => {
    let s = neGame('lostPeople');
    const base = calculateVictoryPoints(s, 'p0', true);
    s = patchSf(s, { outposts: s.starfarers.outposts.map((o) => (o.id === 'merchants' ? { ...o, stations: ['p0'], friendshipHolder: 'p0' } : o)) });
    expect(calculateVictoryPoints(s, 'p0', true)).toBe(base + 1);
  });
});

describe('The Lost People: artifacts (p. 23)', () => {
  it('an artifact disc: a random reserve disc goes face up on the planet and 1 artifact per player on it; colonies may be founded', () => {
    let s = setHidden(neGame('lostPeople'), 'sys-7', 0, { kind: 'artifact', req: 0 });
    const disc = s.starfarers.reserveNumbers[0];
    const sys = s.starfarers.systems.find((x) => x.id === 'sys-7')!;
    const site = sys.sites[0]!.nodeId!; // planets 0 and 1
    s = flyOnto(s, 'p0', 'colony', 'c', site);
    const planet = s.starfarers.systems.find((x) => x.id === 'sys-7')!.planets[0]!;
    expect(planet).toMatchObject({ obstacle: null, number: disc, tokens: 4 });
    expect(s.starfarers.lostPeople!.artifactSupply).toBe(21);
    expect(sfEstablishBlocker(s, ship(s, 'c')!)).toBeNull();
  });

  it('a research vessel recovers 1 artifact at a time, flying onto or over an intersection next to the planet', () => {
    let s = revealAs(neGame('lostPeople'), 'sys-7', [N(5), N(6), N(9)]);
    s = patchSf(s, {
      systems: s.starfarers.systems.map((x) => (x.id === 'sys-7' ? { ...x, planets: x.planets.map((p, i) => (i === 0 ? { ...p, tokens: 2 } : p)) as typeof x.planets } : x)),
    });
    const sys = s.starfarers.systems.find((x) => x.id === 'sys-7')!;
    const corner = s.starfarers.spaceNodes[sys.sites[0]!.nodeId!]!.neighbors.find((n) => s.starfarers.spaceNodes[n]!.hexIds!.includes(sys.planets[0]!.hexId!))!;
    s = flyOnto(s, 'p0', 'mission', 'rv', corner);
    s = act(s, { type: 'sfMission', playerId: 'p0', kind: 'pickupArtifact', shipId: 'rv' });
    expect(ship(s, 'rv')!.cargo).toBe(1);
    expect(s.starfarers.systems.find((x) => x.id === 'sys-7')!.planets[0]!.tokens).toBe(1);
    expect(() => act(s, { type: 'sfMission', playerId: 'p0', kind: 'pickupArtifact', shipId: 'rv' })).toThrow(/1 artifact at a time/);
  });

  it("delivering over the Scientists' docking point stores it; the marker goes to friendship cards × artifacts (p. 24 example)", () => {
    // Blue's example: 2 friendship cards, the third artifact: space 4 → 6, 1 fame medal piece.
    let s = setMothership(neGame('lostPeople'), 'p0', { friendshipCards: ['merchants:1', 'greenFolk:1'], storedArtifacts: 2, researchTrackPos: 4 });
    const fame = ms(s, 'p0').fameMedalPieces;
    s = deliverOne(s, 'p0');
    expect(ms(s, 'p0')).toMatchObject({ storedArtifacts: 3, researchTrackPos: 6, fameMedalPieces: fame + 1 });
    expect(ship(s, 'rv-p0')!.cargo).toBe(0);
  });

  it('without a friendship card the marker does not move; space 1 pays a freight pod', () => {
    let s = deliverOne(neGame('lostPeople'), 'p0');
    expect(ms(s, 'p0')).toMatchObject({ storedArtifacts: 1, researchTrackPos: 0 });
    // A friendship card (a trade station) moves it: 1 × 1 = space 1.
    const pods = ms(s, 'p0').freightPods;
    s = setMothership(s, 'p0', { freightPods: pods + 1 });
    s = flyOnto(s, 'p0', 'trade', 'tr', s.starfarers.outposts.find((o) => o.id === 'merchants')!.nodeId);
    s = act(s, { type: 'sfEstablish', playerId: 'p0', shipId: 'tr', friendshipCardId: 'merchants:2' });
    expect(ms(s, 'p0')).toMatchObject({ researchTrackPos: 1, freightPods: pods + 2 });
  });
});

describe("The Lost People: the Lost People's outpost (p. 24)", () => {
  it('space 12: their outpost replaces the empty sector furthest away (the rightmost of the two top ones)', () => {
    let s = setMothership(neGame('lostPeople'), 'p0', { friendshipCards: ['merchants:1', 'greenFolk:1', 'diplomats:1'], storedArtifacts: 3, researchTrackPos: 9 });
    s = deliverOne(s, 'p0');
    expect(ms(s, 'p0').researchTrackPos).toBe(12);
    const out = s.starfarers.outposts.find((o) => o.id === 'lostPeople')!;
    expect(s.starfarers.lostPeople!.outpostDiscovered).toBe(true);
    expect([...out.hexIds!].sort()).toEqual(['7,-16', '8,-16', '8,-17']);
    const dock = s.starfarers.spaceNodes[out.nodeId]!;
    expect(dock.kind).toBe('dock');
    expect(dock.neighbors).toHaveLength(3);
    for (const n of dock.neighbors) expect(s.starfarers.spaceNodes[n]!.neighbors).toContain(out.nodeId);
    expect(s.starfarers.hexes!['8,-16']!.sector).toEqual({ kind: 'outpost', id: 'lostPeople' });
    expect(out.cardsLeft).toHaveLength(4);
  });

  it('one trade station each (freight pods as usual); its friendship card is worth 1 VP and there is no marker', () => {
    let s = setMothership(neGame('lostPeople'), 'p0', { friendshipCards: ['merchants:1', 'greenFolk:1', 'diplomats:1'], storedArtifacts: 3, researchTrackPos: 9 });
    s = deliverOne(s, 'p0');
    const dock = s.starfarers.outposts.find((o) => o.id === 'lostPeople')!.nodeId;
    s = setMothership(s, 'p0', { freightPods: 1 });
    const vp = calculateVictoryPoints(s, 'p0', true);
    const fame = ms(s, 'p0').fameMedalPieces;
    s = flyOnto(s, 'p0', 'trade', 'tr', dock);
    s = act(s, { type: 'sfEstablish', playerId: 'p0', shipId: 'tr' });
    const out = s.starfarers.outposts.find((o) => o.id === 'lostPeople')!;
    expect(out.stations).toEqual(['p0']);
    expect(out.friendshipHolder).toBeNull();
    expect(ms(s, 'p0').friendshipCards).toContain('lostPeople:1');
    // The card is 1 VP; as a friendship card it also moved the marker (4 × 4 = 16: spaces 14 and 16 pay fame).
    expect(ms(s, 'p0').researchTrackPos).toBe(16);
    const fameVp = Math.floor(ms(s, 'p0').fameMedalPieces / 2) - Math.floor(fame / 2);
    expect(calculateVictoryPoints(s, 'p0', true)).toBe(vp + 1 + fameVp);
    // A second one: refused.
    const t = putShip(s, 'p0', 'trade', dock, 'tr2');
    expect(sfEstablishBlocker(t, ship(t, 'tr2')!)).toMatch(/Only 1 trade station each/);
    // Another player needs more freight pods than the stations already there.
    const u = putShip(setMothership(s, 'p1', { freightPods: 1 }), 'p1', 'trade', dock, 'tr3');
    expect(sfEstablishBlocker(u, ship(u, 'tr3')!)).toMatch(/freight pod/);
  });

  it('space 16: the first player takes 4 fame medal pieces, later ones 2; they collect no more artifacts', () => {
    let s = setMothership(neGame('lostPeople'), 'p0', { friendshipCards: ['merchants:1', 'greenFolk:1', 'diplomats:1', 'scientists:1'], storedArtifacts: 3, researchTrackPos: 12 });
    s = patchSf(s, { lostPeople: { ...s.starfarers.lostPeople!, outpostDiscovered: true } });
    const f0 = ms(s, 'p0').fameMedalPieces;
    s = deliverOne(s, 'p0');
    expect(ms(s, 'p0').researchTrackPos).toBe(16);
    expect(ms(s, 'p0').fameMedalPieces).toBe(f0 + 1 + 4); // space 14 and space 16
    expect(s.starfarers.lostPeople!.finished).toEqual(['p0']);
    s = setMothership(s, 'p1', { friendshipCards: ['merchants:2', 'greenFolk:2', 'diplomats:2', 'scientists:2'], storedArtifacts: 3, researchTrackPos: 12 });
    const f1 = ms(s, 'p1').fameMedalPieces;
    s = deliverOne(s, 'p1');
    expect(ms(s, 'p1').fameMedalPieces).toBe(f1 + 1 + 2);
    // p0 may no longer collect artifacts.
    let t = revealAs(s, 'sys-7', [N(5), N(6), N(9)]);
    t = patchSf(t, {
      systems: t.starfarers.systems.map((x) => (x.id === 'sys-7' ? { ...x, planets: x.planets.map((p) => ({ ...p, tokens: 1 })) as typeof x.planets } : x)),
    });
    const sys = t.starfarers.systems.find((x) => x.id === 'sys-7')!;
    t = flyOnto(t, 'p0', 'mission', 'rv2', sys.sites[0]!.nodeId!);
    expect(() => act(t, { type: 'sfMission', playerId: 'p0', kind: 'pickupArtifact', shipId: 'rv2' })).toThrow(/space 16/);
  });
});

describe('The Lost People: encounter results (p. 3, LP-1)', () => {
  it('LP-1 offering 2: +1 fame; the player with the fewest research points adds an upgrade or takes 1 fame', () => {
    let s = setHand(neGame('lostPeople'), 'p0', { ore: 2 });
    s = setMothership(setMothership(s, 'p0', { researchTrackPos: 5 }), 'p3', { researchTrackPos: 3 });
    const f0 = ms(s, 'p0').fameMedalPieces;
    s = encounter(s, 'p0', 'lp-1');
    s = act(s, { type: 'sfResolveEncounter', playerId: 'p0', choiceIndex: 2, gift: { ore: 2 } });
    expect(ms(s, 'p0').fameMedalPieces).toBe(f0 + 1);
    // p1 and p2 are tied at 0: the first of them in turn order from p0.
    expect(pendingHead(s)).toMatchObject({ kind: 'lpUpgradeOrFame', playerId: 'p1' });
    const b = ms(s, 'p1').boosters;
    s = act(s, { type: 'sfDecide', playerId: 'p1', upgrade: 'booster' });
    expect(ms(s, 'p1').boosters).toBe(b + 1);
  });

  it('"The player with the fewest VPs receives 1 trade ship"', () => {
    let s = neGame('lostPeople');
    // p2 loses a colony: the fewest VPs.
    const site = s.starfarers.systems.flatMap((x) => x.sites).find((x) => x.owner === 'p2' && !x.isSpaceport)!;
    s = patchSf(s, { systems: s.starfarers.systems.map((x) => ({ ...x, sites: x.sites.map((y) => (y.id === site.id ? { ...y, owner: null } : y)) })) });
    s = encounter(s, 'p0', 'lp-4');
    s = act(s, { type: 'sfResolveEncounter', playerId: 'p0', choiceIndex: 0 });
    expect(pendingHead(s)).toMatchObject({ kind: 'neFreeShip', playerId: 'p2', shipKind: 'trade', optional: true });
    s = act(s, { type: 'sfDecide', playerId: 'p2' });
    expect(s.starfarers.ships.filter((x) => x.owner === 'p2' && x.kind === 'trade')).toHaveLength(1);
  });
});
