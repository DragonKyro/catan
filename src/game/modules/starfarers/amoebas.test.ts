import { describe, expect, it } from 'vitest';
import { act, EMPTY, hand, inFlight, patchSf, putShip, revealAs, setHand, setMothership, ship } from './testSupport';
import { encounter, neGame, pendingHead, rollDice } from './neTestSupport';
import { AMOEBA_DIRECTIONS, nodeLattice } from './neBoards';
import { amoebaDirection, amoebaRay, amoebasInRange, inAmoebaZone } from './amoebas';
import { sfDistances } from './queries';
import { SF_RESEARCH_CARD_BY_ID } from './neCards';
import type { StarfarersGame } from './state';
import type { SfAmoebaId, SfAmoebasState } from '../../types';

const PINK = 'v7_-15';
const GREEN = 'v19_-15';
const N = (x: number) => ({ kind: 'number' as const, numbers: [x] });

function patchAm(s: StarfarersGame, patch: Partial<SfAmoebasState>): StarfarersGame {
  const amoebas = { ...s.starfarers.amoebas!, ...patch };
  return patchSf(s, { amoebas, blockedNodes: amoebas.removed ? [] : [amoebas.pinkNodeId, amoebas.greenNodeId] });
}

/** The die that moves amoeba `id` from `from` onto `to` (a lattice line), with the move checked. */
function dieFor(s: StarfarersGame, id: SfAmoebaId, from: string, to: string): number {
  for (let d = 1; d <= 6; d++) if (amoebaRay(s.starfarers, from, amoebaDirection(s.starfarers, id, d)) === to) return d;
  throw new Error(`no die moves ${id} from ${from} to ${to}`);
}

/** A die for the green amoeba that moves it somewhere empty inside the zone. */
function quietGreenDie(s: StarfarersGame): number {
  const sf = s.starfarers;
  for (let d = 1; d <= 6; d++) {
    const t = amoebaRay(sf, sf.amoebas!.greenNodeId, amoebaDirection(sf, 'green', d));
    if (t && inAmoebaZone(sf, t) && !sf.ships.some((x) => x.nodeId === t) && t !== sf.amoebas!.pinkNodeId && sf.spaceNodes[t]!.kind === 'space') return d;
  }
  throw new Error('no quiet die');
}

function allHands(s: StarfarersGame, cards: Partial<Record<string, number>>): StarfarersGame {
  for (const p of s.players) s = setHand(s, p.id, cards);
  return s;
}

describe('The Space Amoebas: set-up (pp. 14-15)', () => {
  it('the beginner board, the amoebas on their starting points, the research deck by player count', () => {
    for (const n of [3, 4]) {
      const sf = neGame('spaceAmoebas', n).starfarers;
      expect(sf.outposts.find((o) => o.id === 'diplomats')!.hexIds!.sort()).toEqual(['7,-16', '8,-16', '8,-17']);
      const a = sf.amoebas!;
      expect([a.pinkNodeId, a.greenNodeId]).toEqual([PINK, GREEN]);
      expect(sf.blockedNodes).toEqual([PINK, GREEN]);
      expect(a.researchFaceUp).toHaveLength(2);
      expect(a.researchCardsLeft).toBe(n === 3 ? 7 : 10);
      const all = [...a.researchDeck, ...a.researchFaceUp].map((c) => SF_RESEARCH_CARD_BY_ID[c]!);
      if (n === 3) expect(all.every((c) => c.ships === 3)).toBe(true);
      // 1-star cards on top (the end of the array), the 3-star at the bottom.
      const stars = [...a.researchDeck.map((c) => SF_RESEARCH_CARD_BY_ID[c]!.stars), ...a.researchFaceUp.map((c) => SF_RESEARCH_CARD_BY_ID[c]!.stars)];
      expect([...stars].sort((x, y) => y - x)).toEqual(stars);
      expect(SF_RESEARCH_CARD_BY_ID[a.researchFaceUp[0]!]!.stars).toBe(1);
    }
  });

  it('the amoeba zone lies above the boundary markers (Y <= -2): the Catanian Colonies and their ships are outside', () => {
    const s = neGame('spaceAmoebas');
    expect(inAmoebaZone(s.starfarers, 'v-4_-2')).toBe(true);
    expect(inAmoebaZone(s.starfarers, 'v28_-2')).toBe(true);
    for (const sh of s.starfarers.ships) expect(inAmoebaZone(s.starfarers, sh.nodeId)).toBe(false);
    expect(inAmoebaZone(s.starfarers, PINK)).toBe(true);
  });
});

describe('The Space Amoebas: movement (pp. 16-17)', () => {
  it('pink moves by the black die, green by the white, in the direction their figure shows (the "1" up-right / down-left)', () => {
    let s = rollDice(neGame('spaceAmoebas'), 'p0', 1, 1);
    expect(s.starfarers.amoebas!.pinkNodeId).toBe('v8_-16'); // 1: up the line to the top right
    expect(s.starfarers.amoebas!.greenNodeId).toBe('v17_-13'); // 1: to the bottom left
    s = rollDice(neGame('spaceAmoebas'), 'p0', 2, 4);
    expect(s.starfarers.amoebas!.pinkNodeId).toBe('v11_-15'); // across the hex to the right
    expect(s.starfarers.blockedNodes).toContain('v11_-15');
  });

  it('planets and planetary systems do not stop the move: the amoeba lands on the next intersection beyond', () => {
    const sf = neGame('spaceAmoebas').starfarers;
    const site = sf.systems.find((x) => x.id === 'sys-5')!.sites[0]!.nodeId!;
    const p = nodeLattice(site)!;
    let checked = 0;
    AMOEBA_DIRECTIONS.forEach(([dx, dy], dir) => {
      const first = `v${p.X + dx}_${p.Y + dy}`;
      if (sf.spaceNodes[first]) return;
      // A non-intersection right next to it (the system's centre or a planet's): the amoeba goes on.
      const landed = amoebaRay(sf, site, dir);
      if (!landed) return;
      const q = nodeLattice(landed)!;
      expect(Math.abs(q.X - p.X) + Math.abs(q.Y - p.Y)).toBeGreaterThan(Math.abs(dx) + Math.abs(dy));
      checked++;
    });
    expect(checked).toBeGreaterThan(0);
  });

  it('an amoeba that would leave the zone goes to a starting point instead', () => {
    let s = neGame('spaceAmoebas');
    const sf = s.starfarers;
    // A zone intersection on the boundary line whose move (die 3: down to the right) leaves the zone.
    const from = Object.keys(sf.spaceNodes).find((id) => {
      const p = nodeLattice(id)!;
      if (p.Y !== -2 || sf.ships.some((x) => x.nodeId === id)) return false;
      const t = amoebaRay(sf, id, amoebaDirection(sf, 'pink', 3));
      return !t || !inAmoebaZone(sf, t);
    })!;
    expect(from).toBeDefined();
    s = patchAm(s, { pinkNodeId: from });
    s = rollDice(s, 'p0', 3, quietGreenDie(s));
    expect([PINK, GREEN]).toContain(s.starfarers.amoebas!.pinkNodeId);
  });

  it('two amoebas that collide both go back to their own starting points', () => {
    let s = patchAm(neGame('spaceAmoebas'), { pinkNodeId: 'v17_-15' });
    const d = dieFor(s, 'pink', 'v17_-15', GREEN);
    s = rollDice(s, 'p0', d, 1);
    // Both went home; then green moved by its die from there.
    expect(s.starfarers.amoebas!.pinkNodeId).toBe(PINK);
    expect(s.starfarers.amoebas!.greenNodeId).toBe('v17_-13');
  });
});

describe('The Space Amoebas: destruction (p. 17)', () => {
  it('a colony ship is destroyed: every player discards 1 card, the owner gets a free colony ship — all before production', () => {
    let s = allHands(neGame('spaceAmoebas'), { sheep: 1 });
    s = putShip(s, 'p1', 'colony', 'v8_-16', 'victim');
    const g = quietGreenDie(s);
    s = rollDice(s, 'p0', 1, g);
    expect(ship(s, 'victim')).toBeUndefined();
    expect(s.phase).toBe('sfDecision');
    expect(s.starfarers.deferredRoll).toBe(1 + g);
    expect(s.starfarers.pending!.map((p) => `${p.kind}:${p.playerId}`)).toEqual([
      'neInfrastructure:p0',
      'neInfrastructure:p1',
      'neInfrastructure:p2',
      'neInfrastructure:p3',
      'neFreeShip:p1',
    ]);
    // Nothing produced yet.
    for (const p of s.players) expect(hand(s, p.id)).toEqual({ ...EMPTY, sheep: 1 });
    expect(() => act(s, { type: 'sfDecide', playerId: 'p0', resource: 'ore' })).toThrow(/Discard 1 resource card you hold/);
    for (const p of ['p0', 'p1', 'p2', 'p3']) s = act(s, { type: 'sfDecide', playerId: p, resource: 'sheep' });
    expect(pendingHead(s)).toMatchObject({ kind: 'neFreeShip', shipKind: 'colony', optional: false });
    expect(() => act(s, { type: 'sfDecide', playerId: 'p1', accept: false })).toThrow(/must be built/);
    s = act(s, { type: 'sfDecide', playerId: 'p1' });
    expect(s.starfarers.ships.filter((x) => x.owner === 'p1' && x.kind === 'colony')).toHaveLength(2);
    // Now the roll's production (and the reserve pile) happen.
    expect(s.phase).toBe('main');
    expect(s.starfarers.deferredRoll).toBeUndefined();
    expect(Object.values(hand(s, 'p0')).reduce((a, b) => a + b, 0)).toBeGreaterThanOrEqual(2);
  });

  it('players without a resource card remove an upgrade instead', () => {
    let s = allHands(neGame('spaceAmoebas'), {});
    s = putShip(s, 'p1', 'trade', 'v8_-16', 'victim');
    s = rollDice(s, 'p0', 1, quietGreenDie(s));
    expect(pendingHead(s)).toMatchObject({ kind: 'neInfrastructure', playerId: 'p0' });
    expect(() => act(s, { type: 'sfDecide', playerId: 'p0', resource: 'sheep' })).toThrow(/upgrade/);
    s = act(s, { type: 'sfDecide', playerId: 'p0', upgrade: 'booster' });
    expect(s.starfarers.motherships.p0!.boosters).toBe(0);
  });

  it("a spaceport loses its shipyard (the colony stays) and the amoeba goes to a starting point", () => {
    let s = revealAs(neGame('spaceAmoebas'), 'sys-5', [N(5), N(6), N(8)]);
    const site = s.starfarers.systems.find((x) => x.id === 'sys-5')!.sites[0]!;
    s = patchSf(s, {
      systems: s.starfarers.systems.map((x) =>
        x.id === 'sys-5' ? { ...x, sites: x.sites.map((y) => (y.id === site.id ? { ...y, owner: 'p2', isSpaceport: true } : y)) } : x,
      ),
    });
    const from = s.starfarers.spaceNodes[site.nodeId!]!.neighbors[0]!;
    s = patchAm(s, { pinkNodeId: from });
    s = allHands(s, { sheep: 1 });
    s = rollDice(s, 'p0', dieFor(s, 'pink', from, site.nodeId!), quietGreenDie(s));
    const after = s.starfarers.systems.find((x) => x.id === 'sys-5')!.sites[0]!;
    expect(after).toMatchObject({ owner: 'p2', isSpaceport: false });
    expect([PINK, GREEN]).toContain(s.starfarers.amoebas!.pinkNodeId);
    expect(s.starfarers.pending!.some((p) => p.kind === 'neFreeShip' && p.playerId === 'p2')).toBe(true);
  });

  it("an outpost's docking point: the trade station on the single dock is lost, the others move up, the marker may change hands", () => {
    let s = neGame('spaceAmoebas');
    const dock = s.starfarers.outposts.find((o) => o.id === 'greenFolk')!.nodeId;
    s = patchSf(s, {
      outposts: s.starfarers.outposts.map((o) =>
        o.id === 'greenFolk' ? { ...o, stations: ['p1', 'p2'], friendshipHolder: 'p1', cardsLeft: o.cardsLeft.filter((c) => c !== 'greenFolk:1' && c !== 'greenFolk:2') } : o,
      ),
    });
    s = setMothership(setMothership(s, 'p1', { friendshipCards: ['greenFolk:1'] }), 'p2', { friendshipCards: ['greenFolk:2'] });
    const from = s.starfarers.spaceNodes[dock]!.neighbors[0]!;
    s = patchAm(s, { pinkNodeId: from });
    s = allHands(s, { sheep: 1 });
    s = rollDice(s, 'p0', dieFor(s, 'pink', from, dock), quietGreenDie(s));
    const out = s.starfarers.outposts.find((o) => o.id === 'greenFolk')!;
    expect(out.stations).toEqual(['p2']);
    expect(out.friendshipHolder).toBe('p2');
    expect(pendingHead(s)).toMatchObject({ kind: 'neReturnFriendship', playerId: 'p1', alien: 'greenFolk' });
    s = act(s, { type: 'sfDecide', playerId: 'p1', cardId: 'greenFolk:1' });
    expect(s.starfarers.motherships.p1!.friendshipCards).toEqual([]);
    expect(s.starfarers.outposts.find((o) => o.id === 'greenFolk')!.cardsLeft).toContain('greenFolk:1');
    expect(s.starfarers.pending!.some((p) => p.kind === 'neFreeShip' && p.playerId === 'p1' && p.shipKind === 'trade')).toBe(true);
  });

  it('a drone ship hit by an amoeba pays its owner a research card (no failing infrastructure)', () => {
    let s = putShip(neGame('spaceAmoebas'), 'p2', 'mission', 'v8_-16', 'drone');
    s = rollDice(s, 'p0', 1, quietGreenDie(s));
    expect(ship(s, 'drone')).toBeUndefined();
    expect(s.starfarers.pending!.map((p) => p.kind)).toEqual(['amoebaResearch']);
    expect(pendingHead(s)!.playerId).toBe('p2');
  });
});

describe('The Space Amoebas: research (p. 18)', () => {
  /** An intersection 2 steps from `amoeba` where a drone may end its movement. */
  function scanSpot(s: StarfarersGame, from: string, avoid: string[] = []): string {
    const sf = s.starfarers;
    for (const [n, d] of sfDistances({ ...sf, blockedNodes: [] }, from, 2)) {
      if (d !== 2 || avoid.includes(n) || sf.spaceNodes[n]!.kind !== 'space' || !inAmoebaZone(sf, n)) continue;
      if (sf.ships.some((x) => x.nodeId === n)) continue;
      return n;
    }
    throw new Error('no scan spot');
  }

  it('"Scan!": the amoeba jumps onto the drone ship and destroys it; its owner takes a face-up research card', () => {
    let s = setMothership(neGame('spaceAmoebas'), 'p0', { freightPods: 0, boosters: 1, cannons: 0 });
    const spot = scanSpot(s, PINK);
    const startOfDrone = s.starfarers.spaceNodes[spot]!.neighbors.find((n) => n !== PINK && inAmoebaZone(s.starfarers, n) && !s.starfarers.blockedNodes!.includes(n))!;
    s = putShip(s, 'p0', 'mission', startOfDrone, 'drone');
    s = inFlight(s, 'p0', 4);
    expect(() => act(s, { type: 'sfMission', playerId: 'p0', kind: 'scanAmoeba', shipId: 'drone' })).toThrow(/End your drone ship movement/);
    s = act(s, { type: 'sfMoveShip', playerId: 'p0', shipId: 'drone', toNodeId: spot });
    expect(amoebasInRange(s.starfarers, spot)).toContain('pink');
    const faceUp = s.starfarers.amoebas!.researchFaceUp;
    const top = s.starfarers.amoebas!.researchDeck.at(-1)!;
    s = act(s, { type: 'sfMission', playerId: 'p0', kind: 'scanAmoeba', shipId: 'drone' });
    expect(ship(s, 'drone')).toBeUndefined();
    expect(s.starfarers.amoebas!.pinkNodeId).toBe(spot);
    expect(s.phase).toBe('sfDecision');
    expect(pendingHead(s)).toMatchObject({ kind: 'amoebaResearch', playerId: 'p0', keep: false });
    const card = SF_RESEARCH_CARD_BY_ID[faceUp[1]!]!;
    const fame0 = s.starfarers.motherships.p0!.fameMedalPieces;
    s = act(s, { type: 'sfDecide', playerId: 'p0', cardId: card.id });
    expect(s.starfarers.motherships.p0!.fameMedalPieces).toBe(fame0 + card.fame);
    expect(s.starfarers.amoebas!.researchFaceUp).toEqual([faceUp[0], top]);
    expect(s.phase).toBe('sfFlight');
  });

  it('a drone within range of both amoebas: both jump onto it, then go home; one reward', () => {
    let s = neGame('spaceAmoebas');
    const spot = scanSpot(s, PINK);
    // Green within 1-3 of the spot too.
    const greenAt = [...sfDistances({ ...s.starfarers, blockedNodes: [] }, spot, 3)].find(
      ([n, d]) => d >= 1 && n !== PINK && n !== spot && inAmoebaZone(s.starfarers, n) && s.starfarers.spaceNodes[n]!.kind === 'space' && !s.starfarers.ships.some((x) => x.nodeId === n),
    )![0];
    s = patchAm(s, { greenNodeId: greenAt });
    const from = s.starfarers.spaceNodes[spot]!.neighbors.find((n) => !s.starfarers.blockedNodes!.includes(n) && inAmoebaZone(s.starfarers, n))!;
    s = putShip(s, 'p0', 'mission', from, 'drone');
    s = inFlight(s, 'p0', 4);
    s = act(s, { type: 'sfMoveShip', playerId: 'p0', shipId: 'drone', toNodeId: spot });
    expect(amoebasInRange(s.starfarers, spot).sort()).toEqual(['green', 'pink']);
    s = act(s, { type: 'sfMission', playerId: 'p0', kind: 'scanAmoeba', shipId: 'drone' });
    expect([s.starfarers.amoebas!.pinkNodeId, s.starfarers.amoebas!.greenNodeId]).toEqual([PINK, GREEN]);
    expect(s.starfarers.pending!.map((p) => p.kind)).toEqual(['amoebaResearch']);
  });

  it('when no research card is left face up, the amoebas leave the board', () => {
    let s = patchAm(neGame('spaceAmoebas'), { researchFaceUp: ['research-1'], researchDeck: [], researchCardsLeft: 1 });
    s = putShip(s, 'p0', 'mission', 'v8_-16', 'drone');
    s = rollDice(s, 'p0', 1, 1);
    s = act(s, { type: 'sfDecide', playerId: 'p0', cardId: 'research-1' });
    expect(s.starfarers.amoebas).toMatchObject({ removed: true, pinkNodeId: '', greenNodeId: '', researchCardsLeft: 0 });
    expect(s.starfarers.blockedNodes).toEqual([]);
    // They no longer move.
    const after = rollDice(s, 'p1', 2, 2);
    expect(after.starfarers.amoebas!.pinkNodeId).toBe('');
  });

  it('no ship may move onto or over an amoeba', () => {
    let s = putShip(neGame('spaceAmoebas'), 'p0', 'colony', 'v8_-16', 'c');
    s = inFlight(s, 'p0', 4);
    expect(() => act(s, { type: 'sfMoveShip', playerId: 'p0', shipId: 'c', toNodeId: PINK })).toThrow(/amoeba/);
  });

  it('drone ships may not capture pirate bases or terraform ice planets', () => {
    let s = revealAs(neGame('spaceAmoebas'), 'sys-7', [{ kind: 'pirate', req: 2 }, N(5), N(9)]);
    s = setMothership(s, 'p0', { cannons: 6 });
    const sys = s.starfarers.systems.find((x) => x.id === 'sys-7')!;
    const node = sys.sites[0]!.nodeId!;
    const corner = s.starfarers.spaceNodes[node]!.neighbors.find((n) => s.starfarers.spaceNodes[n]!.hexIds!.includes(sys.planets[0]!.hexId!))!;
    const from = s.starfarers.spaceNodes[corner]!.neighbors.find((n) => n !== node)!;
    let d = putShip(s, 'p0', 'mission', from, 'drone');
    d = inFlight(d, 'p0', 4);
    d = act(d, { type: 'sfMoveShip', playerId: 'p0', shipId: 'drone', toNodeId: corner });
    expect(d.starfarers.systems.find((x) => x.id === 'sys-7')!.planets[0]!.obstacle).not.toBeNull();
    expect(() => act(d, { type: 'sfMission', playerId: 'p0', kind: 'clearObstacle', shipId: 'drone', systemId: 'sys-7', planetIndex: 0 })).toThrow(/drone ship/);
    let c = putShip(s, 'p0', 'colony', from, 'col');
    c = inFlight(c, 'p0', 4);
    c = act(c, { type: 'sfMoveShip', playerId: 'p0', shipId: 'col', toNodeId: corner });
    expect(c.starfarers.systems.find((x) => x.id === 'sys-7')!.planets[0]!.obstacle).toBeNull();
  });
});

describe('The Space Amoebas: encounter results (p. 3)', () => {
  it('"You may move 1 amoeba to any unoccupied intersection 1 to 3 intersections away"', () => {
    let s = encounter(neGame('spaceAmoebas'), 'p0', 'am-10');
    s = act(s, { type: 'sfResolveEncounter', playerId: 'p0', choiceIndex: 0 });
    expect(pendingHead(s)).toMatchObject({ kind: 'amoebaMove', min: 1, max: 3 });
    const far = [...sfDistances({ ...s.starfarers, blockedNodes: [] }, PINK, 5)].find(([n, d]) => d === 5 && inAmoebaZone(s.starfarers, n))![0];
    expect(() => act(s, { type: 'sfDecide', playerId: 'p0', amoeba: 'pink', nodeId: far })).toThrow();
    const near = [...sfDistances({ ...s.starfarers, blockedNodes: [] }, PINK, 2)].find(([n, d]) => d === 2 && s.starfarers.spaceNodes[n]!.kind === 'space')![0];
    s = act(s, { type: 'sfDecide', playerId: 'p0', amoeba: 'pink', nodeId: near });
    expect(s.starfarers.amoebas!.pinkNodeId).toBe(near);
    // It's optional.
    let t = encounter(neGame('spaceAmoebas'), 'p0', 'am-11');
    t = act(t, { type: 'sfResolveEncounter', playerId: 'p0', choiceIndex: 0 });
    t = act(t, { type: 'sfDecide', playerId: 'p0', accept: false });
    expect(t.starfarers.amoebas!.pinkNodeId).toBe(PINK);
  });

  it('"An amoeba moves next to one of your colonies, spaceports, or colony ships" — not if none is in the zone', () => {
    let s = encounter(neGame('spaceAmoebas'), 'p0', 'am-4');
    s = act(s, { type: 'sfResolveEncounter', playerId: 'p0', choiceIndex: 0 });
    expect(s.phase).toBe('sfFlight'); // all of p0's pieces are by the Catanian Colonies
    let t = putShip(neGame('spaceAmoebas'), 'p0', 'colony', 'v10_-8', 'c');
    t = encounter(t, 'p0', 'am-5');
    t = act(t, { type: 'sfResolveEncounter', playerId: 'p0', choiceIndex: 0 });
    expect(pendingHead(t)).toMatchObject({ kind: 'amoebaToYou', playerId: 'p0' });
    expect(() => act(t, { type: 'sfDecide', playerId: 'p0', amoeba: 'green', nodeId: 'v8_-16' })).toThrow();
    const next = t.starfarers.spaceNodes['v10_-8']!.neighbors[0]!;
    t = act(t, { type: 'sfDecide', playerId: 'p0', amoeba: 'green', nodeId: next });
    expect(t.starfarers.amoebas!.greenNodeId).toBe(next);
  });

  it('"Take the reward depicted on 1 of the faceup research cards. That card remains faceup." (AM-1, offering 3)', () => {
    let s = setHand(neGame('spaceAmoebas'), 'p0', { ore: 3 });
    s = encounter(s, 'p0', 'am-1');
    s = act(s, { type: 'sfResolveEncounter', playerId: 'p0', choiceIndex: 3, gift: { ore: 3 } });
    expect(pendingHead(s)).toMatchObject({ kind: 'amoebaResearch', keep: true });
    const faceUp = s.starfarers.amoebas!.researchFaceUp;
    s = act(s, { type: 'sfDecide', playerId: 'p0', cardId: faceUp[0]! });
    expect(s.starfarers.amoebas!.researchFaceUp).toEqual(faceUp);
  });
});
