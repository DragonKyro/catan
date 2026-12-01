import { describe, expect, it } from 'vitest';
import { calculateVictoryPoints } from '../../scoring/points';
import { BEGINNER_START, discPool, hexKey, reserveDiscPool, vertexHexes, vertexOf } from './board';
import { SF_MOTHERSHIP_BALLS } from './constants';
import { sfGame } from './testSupport';
import { sfSiteAt, sfSpaceportSites } from './queries';

// The beginner board, measured from the Rulebook's pp. 2-3 picture.
describe('Starfarers board (Rulebook pp. 1-3)', () => {
  it('has 4 Catanian Colonies, 8 planetary systems, 4 outposts and 3 empty sectors', () => {
    const s = sfGame(4);
    const sf = s.starfarers;
    expect(sf.systems.filter((x) => x.isHome)).toHaveLength(4);
    expect(sf.systems.filter((x) => !x.isHome)).toHaveLength(8);
    expect(sf.outposts.map((o) => o.id).sort()).toEqual(['diplomats', 'greenFolk', 'merchants', 'scientists']);
    const empty = new Set(Object.values(sf.hexes!).filter((h) => h.sector?.kind === 'empty').map((h) => h.sector!.id));
    expect(empty.size).toBe(3);
  });

  it('at 5-6 players the 3 new sectors (2 systems + the Travelers) replace the empty ones', () => {
    const s = sfGame(5);
    const sf = s.starfarers;
    expect(sf.systems.filter((x) => !x.isHome)).toHaveLength(10);
    expect(sf.outposts.map((o) => o.id)).toContain('travelers');
    expect(Object.values(sf.hexes!).some((h) => h.sector?.kind === 'empty')).toBe(false);
  });

  it('a colony site is the intersection between two planets of a system; the centre is no intersection', () => {
    const sf = sfGame(4).starfarers;
    for (const sys of sf.systems) {
      expect(sys.sites).toHaveLength(3);
      for (const site of sys.sites) {
        const node = sf.spaceNodes[site.nodeId!]!;
        expect(node.kind).toBe('colonySite');
        const hexes = site.planetIndices.map((i) => sys.planets[i]!.hexId!);
        for (const h of hexes) expect(node.hexIds).toContain(h);
        // Two flight paths lead away from a colony site (none into the system).
        expect(node.neighbors).toHaveLength(2);
      }
      // The three planets' common corner isn't on the flight graph.
      const centre = Object.keys(sf.spaceNodes).find((id) => sys.hexIds!.every((h) => sf.spaceNodes[id]!.hexIds!.includes(h)));
      expect(centre).toBeUndefined();
    }
  });

  it("an outpost's docking point is reached from its three notches", () => {
    const sf = sfGame(4).starfarers;
    for (const out of sf.outposts) {
      const dock = sf.spaceNodes[out.nodeId]!;
      expect(dock.kind).toBe('dock');
      expect(dock.neighbors).toHaveLength(3);
      for (const n of dock.neighbors) expect(sf.spaceNodes[n]!.neighbors).toContain(out.nodeId);
    }
  });

  it('the Catanian Colonies carry the printed discs (3-4) and the 5-6 chart (α 10/11, β 9/12, γ 3/4, δ 2/5)', () => {
    const nums = (n: number) =>
      sfGame(n)
        .starfarers.systems.filter((s) => s.isHome)
        .map((s) => s.planets.map((p) => [p.number, p.number2 ?? null].filter((x) => x !== null).join('/')));
    expect(nums(4)).toEqual([
      ['4', '11', '8'],
      ['10', '8', '3/12'],
      ['5', '6', '3'],
      ['2/11', '9', '6'],
    ]);
    expect(nums(6)).toEqual([
      ['10/11', '4', '8'],
      ['9/12', '8', '10'],
      ['5', '3/4', '6'],
      ['9', '2/5', '6'],
    ]);
  });

  it("deep space starts face down: planets show only their disc's icon", () => {
    const sf = sfGame(4).starfarers;
    for (const sys of sf.systems.filter((s) => !s.isHome)) {
      expect(sys.explored).toBe(false);
      for (const p of sys.planets) {
        expect(p.number).toBeNull();
        expect(p.obstacle).toBeNull();
        expect(p.icon).toBeDefined();
        expect(sf.hiddenDiscs![p.id]).toBeDefined();
      }
    }
  });

  it('face-down discs are dealt among the planets with the same icon; 5 special tokens at 3-4, 7 at 5-6', () => {
    for (const n of [4, 6]) {
      const sf = sfGame(n, 3).starfarers;
      const pool = discPool(n >= 5);
      for (const icon of Object.keys(pool) as Array<keyof typeof pool>) {
        const planets = sf.systems.flatMap((s) => s.planets).filter((p) => p.icon === icon);
        const dealt = planets.map((p) => JSON.stringify(sf.hiddenDiscs![p.id]));
        expect(dealt.sort()).toEqual(pool[icon].map((d) => JSON.stringify(d)).sort());
      }
      const specials = Object.values(sf.hiddenDiscs!).filter((d) => d.kind !== 'number');
      expect(specials).toHaveLength(n >= 5 ? 7 : 5);
      expect(sf.reserveNumbers.slice().sort()).toEqual(reserveDiscPool(n >= 5).slice().sort());
    }
  });
});

describe('Starfarers set-up (Rulebook pp. 3-4)', () => {
  it('beginner set-up: each colour 2 colonies + 1 spaceport + a colony ship on a spaceport site → 4 VP', () => {
    const s = sfGame(4, 1, ['white', 'red', 'gold', 'blue']);
    const sf = s.starfarers;
    BEGINNER_START.forEach((slot, i) => {
      const pid = s.playerOrder[i]!;
      for (const c of slot.colonies) expect(sfSiteAt(sf, vertexOf(...c))!.site).toMatchObject({ owner: pid, isSpaceport: false });
      expect(sfSiteAt(sf, vertexOf(...slot.spaceport))!.site).toMatchObject({ owner: pid, isSpaceport: true });
      const ships = sf.ships.filter((x) => x.owner === pid);
      expect(ships).toHaveLength(1);
      expect(ships[0]!.kind).toBe('colony');
      expect(ships[0]!.nodeId).toBe(vertexOf(...slot.ship));
      expect(sfSpaceportSites(sf, pid)).toContain(ships[0]!.nodeId);
      expect(calculateVictoryPoints(s, pid, true)).toBe(4);
    });
  });

  it('seats take the slot of their own colour', () => {
    const s = sfGame(4, 1, ['blue', 'white', 'red', 'gold']);
    const white = s.playerOrder[1]!;
    expect(sfSiteAt(s.starfarers, vertexOf(...BEGINNER_START[0]!.spaceport))!.site.owner).toBe(white);
  });

  it("3 players: the 4th colour's pieces only block their colony sites", () => {
    const s = sfGame(3, 1, ['white', 'red', 'gold']);
    const blue = BEGINNER_START[3]!;
    for (const c of [...blue.colonies, blue.spaceport]) {
      const site = sfSiteAt(s.starfarers, vertexOf(...c))!.site;
      expect(site.owner).toBeNull();
      expect(site.blockedByNeutral).toBe(true);
    }
    expect(s.starfarers.ships).toHaveLength(3);
  });

  it('each player starts with 3 cards from the reserve pile, 1 booster, 1 fame medal piece', () => {
    const s = sfGame(4);
    for (const p of s.players) {
      expect(Object.values(p.resources).reduce((a, b) => a + b, 0)).toBe(3);
      expect(s.starfarers.motherships[p.id]).toMatchObject({ boosters: 1, cannons: 0, freightPods: 0, fameMedalPieces: 1 });
    }
    // 8 of each resource in the reserve pile, 12 drawn.
    expect(s.starfarers.reservePile).toHaveLength(40 - 12);
    expect(s.phase).toBe('rollOrPlayKnight');
  });

  it('5-6 players: set-up rounds, 3 fame medal pieces, 12 of each resource in the reserve pile', () => {
    const s = sfGame(6);
    expect(s.phase).toBe('sfSetup');
    expect(s.starfarers.ships).toHaveLength(0);
    expect(s.starfarers.reservePile).toHaveLength(60 - 18);
    for (const p of s.players) expect(s.starfarers.motherships[p.id]).toMatchObject({ boosters: 0, fameMedalPieces: 3 });
    expect(s.starfarers.pilot2Index).toBe(3);
  });

  it('the mothership holds 2 yellow (2), 1 red (3), 1 blue (1), 1 black (0): base speed 3-5', () => {
    expect([...SF_MOTHERSHIP_BALLS].sort()).toEqual([0, 1, 2, 2, 3]);
    const sums = new Set<number>();
    for (let i = 0; i < 5; i++) {
      for (let j = i + 1; j < 5; j++) {
        const a = SF_MOTHERSHIP_BALLS[i]!;
        const b = SF_MOTHERSHIP_BALLS[j]!;
        if (a !== 0 && b !== 0) sums.add(a + b);
      }
    }
    expect([...sums].sort()).toEqual([3, 4, 5]);
  });

  it('hex helpers: a corner touches 3 hexes', () => {
    expect(vertexHexes(2, 0)).toEqual([hexKey(0, 0), hexKey(1, -1), hexKey(1, 0)].sort());
  });
});
