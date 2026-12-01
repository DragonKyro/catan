import { describe, expect, it } from 'vitest';
import { SF_COSTS } from './constants';
import { SF_ENCOUNTER_CARDS } from './catalogue';
import { act, freeSpaceportSite, hand, inFlight, inMain, patchSf, putShip, setHand, setMothership, ship } from './testSupport';
import { encounter, neGame, pendingHead, type NeScenario } from './neTestSupport';
import { freeSpaceportSites, jumpTargets } from './neShared';

const SCENARIOS: NeScenario[] = ['hogKahm', 'spaceAmoebas', 'lostPeople'];
const PREFIX: Record<NeScenario, string> = { hogKahm: 'hog-', spaceAmoebas: 'am-', lostPeople: 'lp-' };

describe('New Encounters: encounter cards (pp. 2-3)', () => {
  it('each scenario plays the base deck minus 13 cards plus its own 13 (HOG1-13, AM1-13, LP1-13)', () => {
    for (const sc of SCENARIOS) {
      const deck = neGame(sc).starfarers.encounterDeck!;
      expect(deck).toHaveLength(32);
      const own = deck.filter((c) => c.startsWith(PREFIX[sc]));
      expect(new Set(own).size).toBe(13);
      expect(deck.filter((c) => c === 'merchantGift')).toHaveLength(10);
      expect(deck.filter((c) => c === 'spacePirate')).toHaveLength(9);
      // No other scenario's cards.
      for (const other of SCENARIOS.filter((x) => x !== sc)) expect(deck.some((c) => c.startsWith(PREFIX[other]))).toBe(false);
    }
  });

  it('card 1 of each set is the printed Merchant card', () => {
    const hog = SF_ENCOUNTER_CARDS['hog-1']!;
    expect(hog.answer).toBe('number');
    expect(hog.gift).toBe(true);
    expect(hog.results.map((r) => (r as { text: string }).text)).toEqual([
      'The Merchant tells everyone about your poverty. Each player must give you 1 resource of their choice. Lose 2 fame medal pieces.',
      'The Merchant takes pity on your poverty and gives you 1 food resource. Lose 1 fame medal piece.',
      'The Merchant has captured a pirate. Place 1 escape pod next to 1 of your colonies.',
      'Make a Space Jump with your corvette. If you do not have one, build 1 corvette for free.',
    ]);
    expect(SF_ENCOUNTER_CARDS['am-1']!.results[2]).toMatchObject({ ne: { kind: 'moveAmoeba', min: 1, max: 5 } });
    expect(SF_ENCOUNTER_CARDS['am-1']!.results[3]).toMatchObject({ ne: { kind: 'researchReward' } });
    expect(SF_ENCOUNTER_CARDS['lp-1']!.results[2]).toMatchObject({ fame: 1, ne: { kind: 'fewestResearchUpgradeOrFame' } });
    expect(SF_ENCOUNTER_CARDS['lp-1']!.results[3]).toMatchObject({ ne: { kind: 'jumpOrBuild', ship: 'mission' } });
  });
});

describe('New Encounters: mission ships (p. 2)', () => {
  it("costs the scenario's resources, one on the board at a time", () => {
    const costs: Record<NeScenario, Partial<Record<string, number>>> = {
      hogKahm: SF_COSTS.corvette,
      spaceAmoebas: SF_COSTS.droneShip,
      lostPeople: SF_COSTS.researchVessel,
    };
    expect(SF_COSTS.corvette).toEqual({ ore: 1, brick: 1, wood: 1 });
    expect(SF_COSTS.droneShip).toEqual({ ore: 1, brick: 1 });
    expect(SF_COSTS.researchVessel).toEqual({ ore: 1, brick: 1, wood: 1 });
    for (const sc of SCENARIOS) {
      let s = inMain(neGame(sc), 'p0');
      s = setHand(s, 'p0', { ...costs[sc], sheep: 0 });
      s = act(s, { type: 'sfBuild', playerId: 'p0', item: 'missionShip' });
      expect(s.starfarers.ships.filter((x) => x.owner === 'p0' && x.kind === 'mission')).toHaveLength(1);
      expect(Object.values(hand(s, 'p0')).every((v) => v === 0)).toBe(true);
      s = setHand(s, 'p0', { ore: 5, brick: 5, wood: 5 });
      expect(() => act(s, { type: 'sfBuild', playerId: 'p0', item: 'missionShip' })).toThrow(/only have 1 mission ship/);
    }
  });

  it('flies at base speed + boosters + 2', () => {
    let s = inMain(neGame('hogKahm'), 'p0');
    s = setHand(s, 'p0', SF_COSTS.corvette);
    s = act(s, { type: 'sfBuild', playerId: 'p0', item: 'missionShip' });
    s = encounter(s, 'p0', 'hog-13', [2, 3]); // no black ball: no encounter, base speed 5
    expect(s.phase).toBe('sfFlight');
    const mine = s.starfarers.ships.filter((x) => x.owner === 'p0');
    expect(mine.find((x) => x.kind === 'colony')!.mpLeft).toBe(5 + 1);
    expect(mine.find((x) => x.kind === 'mission')!.mpLeft).toBe(5 + 1 + 2);
  });

  it('may be taken off the board to build another ship (its cargo goes back)', () => {
    let s = inMain(neGame('hogKahm'), 'p0');
    s = putShip(s, 'p0', 'mission', freeSpaceportSite(s, 'p0'), 'cv');
    s = putShip(s, 'p0', 'trade', 'v10_-8', 'tr');
    s = patchSf(s, { ships: s.starfarers.ships.map((x) => (x.id === 'cv' ? { ...x, cargo: 2 } : x)) });
    const supply = s.starfarers.hogKahm!.podSupply;
    s = setHand(s, 'p0', SF_COSTS.colonyShip);
    expect(() => act(s, { type: 'sfBuild', playerId: 'p0', item: 'colonyShip' })).toThrow(/All 3 transport ships/);
    s = act(s, { type: 'sfBuild', playerId: 'p0', item: 'colonyShip', fromMissionShip: true });
    expect(ship(s, 'cv')).toBeUndefined();
    expect(s.starfarers.ships.filter((x) => x.owner === 'p0' && x.kind === 'colony')).toHaveLength(2);
    expect(s.starfarers.hogKahm!.podSupply).toBe(supply + 2);
  });
});

describe('New Encounters: encounter results (p. 3)', () => {
  it("'Make a Space Jump with your corvette': without one, build it for free on a free spaceport site", () => {
    let s = encounter(neGame('hogKahm'), 'p0', 'hog-10');
    expect(s.phase).toBe('sfDecision');
    s = act(s, { type: 'sfResolveEncounter', playerId: 'p0', choiceIndex: 0 });
    expect(pendingHead(s)).toMatchObject({ kind: 'neFreeShip', playerId: 'p0', shipKind: 'mission', optional: true });
    const site = freeSpaceportSites(s.starfarers, 'p0')[0]!;
    s = act(s, { type: 'sfDecide', playerId: 'p0', nodeId: site });
    const cv = s.starfarers.ships.find((x) => x.owner === 'p0' && x.kind === 'mission')!;
    expect(cv.nodeId).toBe(site);
    // The movement starts; the new corvette flies this turn (base 3 + 1 booster + 2).
    expect(s.phase).toBe('sfFlight');
    expect(cv.mpLeft).toBe(6);
  });

  it('with a corvette on the board: a space jump, which is its flight this turn', () => {
    let s = inMain(neGame('hogKahm'), 'p0');
    s = putShip(s, 'p0', 'mission', freeSpaceportSite(s, 'p0'), 'cv');
    s = encounter(s, 'p0', 'hog-11');
    s = act(s, { type: 'sfResolveEncounter', playerId: 'p0', choiceIndex: 0 });
    expect(pendingHead(s)).toMatchObject({ kind: 'neJump', shipKind: 'mission' });
    const targets = jumpTargets(s, ship(s, 'cv')!);
    expect(targets).toContain('v10_-8');
    expect(targets).not.toContain(s.starfarers.outposts[0]!.nodeId); // never onto a docking point
    s = act(s, { type: 'sfDecide', playerId: 'p0', shipId: 'cv', nodeId: 'v10_-8' });
    expect(s.phase).toBe('sfFlight');
    expect(ship(s, 'cv')).toMatchObject({ nodeId: 'v10_-8', mpLeft: 0, done: true, moved: true });
    const n = s.starfarers.spaceNodes['v10_-8']!.neighbors[0]!;
    expect(() => act(s, { type: 'sfMoveShip', playerId: 'p0', shipId: 'cv', toNodeId: n })).toThrow();
    // The jump ended where the ship can end its flight.
    s = act(s, { type: 'endTurn', playerId: 'p0' });
    expect(ship(s, 'cv')!.neJumped).toBeUndefined();
  });

  it('a free ship that cannot be built becomes a ship token, exchanged in the next trade & build phase', () => {
    let s = inMain(neGame('hogKahm'), 'p0');
    // Every spaceport site of p0 taken.
    for (const n of freeSpaceportSites(s.starfarers, 'p0')) s = putShip(s, 'p1', 'colony', n, `blk-${n}`);
    s = encounter(s, 'p0', 'hog-10');
    s = act(s, { type: 'sfResolveEncounter', playerId: 'p0', choiceIndex: 0 });
    expect(s.starfarers.shipTokens?.p0).toEqual(['mission']);
    expect(s.phase).toBe('sfFlight');
    // Later, with a free site: the token must be exchanged before the phase ends.
    let m = inMain(patchSf(s, { ships: s.starfarers.ships.filter((x) => !x.id.startsWith('blk-')) }), 'p0');
    expect(() => act(m, { type: 'endTurn', playerId: 'p0' })).toThrow(/token/);
    m = act(m, { type: 'sfBuild', playerId: 'p0', item: 'missionShip', fromToken: true, nodeId: freeSpaceportSites(m.starfarers, 'p0')[0] });
    expect(m.starfarers.shipTokens?.p0).toEqual([]);
    expect(m.starfarers.ships.some((x) => x.owner === 'p0' && x.kind === 'mission')).toBe(true);
  });

  it("'Ignore boosters when determining speed': base speed, mission ships base + 2", () => {
    let s = inMain(neGame('hogKahm'), 'p0');
    s = setMothership(s, 'p0', { boosters: 3 });
    s = putShip(s, 'p0', 'mission', freeSpaceportSite(s, 'p0'), 'cv');
    s = encounter(s, 'p0', 'hog-12');
    s = act(s, { type: 'sfResolveEncounter', playerId: 'p0', choiceIndex: 0 });
    expect(s.phase).toBe('sfFlight');
    expect(s.starfarers.ships.find((x) => x.owner === 'p0' && x.kind === 'colony')!.mpLeft).toBe(3);
    expect(ship(s, 'cv')!.mpLeft).toBe(5);
  });

  it('(the movement helper keeps working with mission ships)', () => {
    let s = neGame('lostPeople');
    s = putShip(s, 'p0', 'mission', 'v10_-8', 'rv');
    s = inFlight(s, 'p0', 4);
    expect(ship(s, 'rv')!.mpLeft).toBe(5);
  });
});
