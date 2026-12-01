import { describe, expect, it } from 'vitest';
import type { Action, GameState, SfdModuleId, SfdSectorCard, SfdStarship, StarfarersDuelState } from '../../types';
import { createGame } from '../../createGame';
import { applyAction } from '../../engine';
import { currentPlayerId } from '../../helpers';
import { calculateVictoryPoints } from '../../scoring/points';
import {
  SFD_BASE_SECTOR_CARDS,
  SFD_MISSIONS,
  SFD_RESERVE_CARDS,
} from './duelData';
import { sfdColonyOptions, sfdRollDie } from './duel';
import { sfdStorageCapacity, type StarfarersDuelGame } from './state';

// Rule tests for Catan: Starfarers Duel (`docs/catan starfarers duel.pdf`).

type G = StarfarersDuelGame;

function newDuel(seed = 1): G {
  return createGame({
    playerNames: ['Sun', 'Moon'],
    playerTypes: ['human', 'human'],
    seed,
    settings: { expansions: ['starfarers'], starfarersScenarioId: 'starfarersDuel' },
    randomizeTurnOrder: false,
  }) as G;
}

function act(state: GameState, action: Action): G {
  return applyAction(state, action) as G;
}

function setup(state: G, p0: SfdModuleId[] = ['command', 'production'], p1: SfdModuleId[] = ['storage', 'science']): G {
  let s = act(state, { type: 'sfdChoose', playerId: 'p0', modules: p0 });
  s = act(s, { type: 'sfdChoose', playerId: 'p1', modules: p1 });
  return s;
}

function patchSfd(state: G, fn: (sfd: StarfarersDuelState) => StarfarersDuelState): G {
  return { ...state, starfarersDuel: fn(state.starfarersDuel) };
}

function patchShip(state: G, pid: string, fn: (s: SfdStarship) => SfdStarship): G {
  return patchSfd(state, (sfd) => ({ ...sfd, starships: { ...sfd.starships, [pid]: fn(sfd.starships[pid]!) } }));
}

function ship(state: G, pid: string): SfdStarship {
  return state.starfarersDuel.starships[pid]!;
}

// An RNG state whose next blue / orange dice show these faces.
function rngFor(faces: number[]): number {
  for (let seed = 1; seed < 1_000_000; seed++) {
    let r = seed;
    let ok = true;
    for (const f of faces) {
      const [d, n] = sfdRollDie(r);
      r = n;
      if (d !== f) {
        ok = false;
        break;
      }
    }
    if (ok) return seed;
  }
  throw new Error('no rng');
}

function withDice(state: G, faces: number[]): G {
  return { ...state, rngState: rngFor(faces) };
}

const C = (kind: SfdSectorCard['kind'], id: string, extra: Partial<SfdSectorCard> = {}): SfdSectorCard => ({
  id,
  kind,
  name: extra.name ?? id,
  stack: 'base',
  ...extra,
});
const asteroid = (id: string) => C('asteroid', id, { name: 'Asteroid field' });
const colony = (id: string, resource: SfdSectorCard['resource'], die: number) => C('colonyPlanet', id, { resource, die });
const pirate = (id: string, cannons: number, extra: Partial<SfdSectorCard> = {}) =>
  C('pirate', id, { pirateCannons: cannons, fameReward: 1, ...extra });

// Sector 0 starts with these cards (the rest of its 9 are asteroids).
function stackSector(state: G, cards: SfdSectorCard[]): G {
  const filler = Array.from({ length: Math.max(0, 9 - cards.length) }, (_, i) => asteroid(`fill-${i}`));
  return patchSfd(state, (sfd) => {
    const sectors = [...sfd.sectors] as StarfarersDuelState['sectors'];
    sectors[0] = [...cards, ...filler];
    return { ...sfd, sectors };
  });
}

// Roll `die` for p0 and fly into sector 0 holding `cards` (production picks
// answered with the first option).
function fly(state: G, cards: SfdSectorCard[], die = 1): G {
  let s = withDice(stackSector(state, cards), [die]);
  s = act(s, { type: 'rollDice', playerId: currentPlayerId(s), dice: [1, 1] });
  while (s.phase === 'sfdChoice' && s.starfarersDuel.choice?.kind === 'production') {
    const ch = s.starfarersDuel.choice;
    s = act(s, { type: 'sfdChoose', playerId: ch.playerId, resource: ch.options[0] });
  }
  expect(s.phase).toBe('sfdChooseSector');
  return act(s, { type: 'sfdFlight', playerId: currentPlayerId(s), step: 'chooseSector', sectorIndex: 0 });
}

const step = (s: G, stepName: Extract<Action, { type: 'sfdFlight' }>['step'], extra: object = {}) =>
  act(s, { type: 'sfdFlight', playerId: currentPlayerId(s), step: stepName, ...extra } as Action);

describe('Starfarers Duel — set-up (pp. 2-3)', () => {
  it('starts each starship as printed: 1 trade good, 1 tech, 22 / 25 astro, a ship of each kind, 2 boosters, 2 cannons', () => {
    const s = newDuel();
    const sun = ship(s, 'p0');
    const moon = ship(s, 'p1');
    expect(sun.symbol).toBe('sun');
    expect(moon.symbol).toBe('moon');
    for (const sh of [sun, moon]) {
      expect(sh.dials).toEqual({ ore: 0, fuel: 0, carbon: 0, food: 0, goods: 1 });
      expect(sh.tech).toBe(1);
      expect(sh.hangar).toEqual({ colonyShips: 1, tradeShips: 1 });
      expect(sh.boosters).toEqual([1, 1]);
      expect(sh.cannons).toEqual([1, 1]);
      expect(Object.values(sh.modules).every((l) => l === 0)).toBe(true);
    }
    expect(sun.astro).toBe(22);
    expect(moon.astro).toBe(25);
    // Starting colonies: Megrez VII (1: fuel) and Alioth VIII (1: carbon), 1 VP each.
    expect(sun.colonies[0]).toMatchObject({ name: 'Megrez VII', die: 1, resource: 'fuel' });
    expect(moon.colonies[0]).toMatchObject({ name: 'Alioth VIII', die: 1, resource: 'carbon' });
    expect(calculateVictoryPoints(s, 'p0', true)).toBe(1);
  });

  it('deals the 36 cards without a symbol into 4 sectors of 9 and piles the reserve I (top) to IV', () => {
    const s = newDuel(3);
    const sfd = s.starfarersDuel;
    expect(SFD_BASE_SECTOR_CARDS).toHaveLength(36);
    expect(sfd.sectors.map((x) => x.length)).toEqual([9, 9, 9, 9]);
    expect(sfd.sectors.flat().every((c) => c.stack === 'base')).toBe(true);
    expect(new Set(sfd.sectors.flat().map((c) => c.id)).size).toBe(36);
    const order = ['I', 'II', 'III', 'IV'];
    const stacks = sfd.reserveDeck.map((c) => order.indexOf(c.stack));
    expect(stacks).toEqual([...stacks].sort((a, b) => a - b));
    expect(sfd.reserveDeck).toHaveLength(Object.values(SFD_RESERVE_CARDS).flat().length);
    // Missions 1-15: 3 face up, 12 face down.
    expect(SFD_MISSIONS.map((m) => m.number).sort((a, b) => a - b)).toEqual(Array.from({ length: 15 }, (_, i) => i + 1));
    expect(sfd.missionsFaceUp).toHaveLength(3);
    expect(sfd.missionDeck).toHaveLength(12);
  });

  it('has each player secretly choose two starting modules, revealed together before the first roll', () => {
    let s = newDuel();
    expect(s.phase).toBe('sfdChoice');
    expect(currentPlayerId(s)).toBe('p0');
    expect(() => act(s, { type: 'sfdChoose', playerId: 'p0', modules: ['command'] })).toThrow();
    expect(() => act(s, { type: 'sfdChoose', playerId: 'p0', modules: ['command', 'command'] })).toThrow();
    s = act(s, { type: 'sfdChoose', playerId: 'p0', modules: ['command', 'sensor'] });
    // The moon player chooses next; nothing is turned over yet.
    expect(currentPlayerId(s)).toBe('p1');
    expect(ship(s, 'p0').modules.command).toBe(0);
    s = act(s, { type: 'sfdChoose', playerId: 'p1', modules: ['storage', 'trade'] });
    expect(s.phase).toBe('rollOrPlayKnight');
    expect(currentPlayerId(s)).toBe('p0');
    expect(ship(s, 'p0').modules).toMatchObject({ command: 1, sensor: 1, storage: 0 });
    expect(ship(s, 'p1').modules).toMatchObject({ storage: 1, trade: 1, command: 0 });
    expect(s.starfarersDuel.setupPicks).toBeUndefined();
  });
});

describe('Starfarers Duel — production (p. 5)', () => {
  it('rolls an orange die of 1-3', () => {
    const faces = new Set<number>();
    let r = 7;
    for (let i = 0; i < 300; i++) {
      const [d, n] = sfdRollDie(r);
      r = n;
      faces.add(d);
    }
    expect([...faces].sort()).toEqual([1, 2, 3]);
  });

  it("produces for both players' colonies on the roll, only one colony each, asking the opponent too", () => {
    let s = setup(newDuel());
    s = patchShip(s, 'p0', (sh) => ({
      ...sh,
      colonies: [...sh.colonies, { id: 'x', name: 'Heka II', die: 2, resource: 'ore' }, { id: 'y', name: 'Dubhe IV', die: 2, resource: 'carbon' }],
    }));
    s = patchShip(s, 'p1', (sh) => ({
      ...sh,
      colonies: [...sh.colonies, { id: 'z', name: 'Phekda VI', die: 2, resource: 'food' }, { id: 'w', name: 'Ore', die: 2, resource: 'ore' }],
    }));
    s = act(withDice(s, [2]), { type: 'rollDice', playerId: 'p0', dice: [1, 1] });
    // The active player picks first…
    expect(s.phase).toBe('sfdChoice');
    expect(s.starfarersDuel.choice).toMatchObject({ kind: 'production', playerId: 'p0', options: ['ore', 'carbon'] });
    expect(() => act(s, { type: 'sfdChoose', playerId: 'p0', resource: 'food' })).toThrow();
    s = act(s, { type: 'sfdChoose', playerId: 'p0', resource: 'carbon' });
    // …then the opponent picks on the active player's turn.
    expect(currentPlayerId(s)).toBe('p1');
    expect(s.turnHolderIndex).toBe(0);
    s = act(s, { type: 'sfdChoose', playerId: 'p1', resource: 'food' });
    expect(s.phase).toBe('sfdChooseSector');
    expect(currentPlayerId(s)).toBe('p0');
    expect(ship(s, 'p0').dials).toMatchObject({ ore: 0, carbon: 1 });
    expect(ship(s, 'p1').dials).toMatchObject({ ore: 0, food: 1 });
  });

  it('stores at most 2 per cargo bay without a Storage module (3 at level 1, 4 at level 2)', () => {
    let s = setup(newDuel());
    s = patchShip(s, 'p0', (sh) => ({ ...sh, dials: { ...sh.dials, fuel: 2 } }));
    expect(sfdColonyOptions(ship(s, 'p0'), 1)).toEqual([]);
    s = act(withDice(s, [1]), { type: 'rollDice', playerId: 'p0', dice: [1, 1] });
    expect(ship(s, 'p0').dials.fuel).toBe(2);
    expect(sfdStorageCapacity({ ...ship(s, 'p0'), modules: { ...ship(s, 'p0').modules, storage: 1 } })).toBe(3);
    expect(sfdStorageCapacity({ ...ship(s, 'p0'), modules: { ...ship(s, 'p0').modules, storage: 2 } })).toBe(4);
  });

  it('pays 1 trade good / 1 tech from the Production / Science modules on their numbers (sun 2 / 3, moon 3 / 2, level 2 on 2-3)', () => {
    const base = setup(newDuel(), ['production', 'science'], ['production', 'science']);
    const after = (die: number, s: G = base) => act(withDice(s, [die]), { type: 'rollDice', playerId: 'p0', dice: [1, 1] });
    let s = after(2);
    expect(ship(s, 'p0').dials.goods).toBe(2); // sun Production on 2
    expect(ship(s, 'p1').tech).toBe(2); // moon Science on 2
    expect(ship(s, 'p0').tech).toBe(1);
    s = after(3);
    expect(ship(s, 'p0').tech).toBe(2); // sun Science on 3
    expect(ship(s, 'p1').dials.goods).toBe(2); // moon Production on 3
    // Level 2 Science: 2 or 3; the lab holds 4 tech at most.
    const l2 = patchShip(base, 'p0', (sh) => ({ ...sh, tech: 4, modules: { ...sh.modules, science: 2 } }));
    expect(ship(after(2, l2), 'p0').tech).toBe(4);
    const l2b = patchShip(base, 'p0', (sh) => ({ ...sh, modules: { ...sh.modules, science: 2 } }));
    expect(ship(after(2, l2b), 'p0').tech).toBe(2);
    expect(ship(after(3, l2b), 'p0').tech).toBe(2);
    expect(ship(after(1, l2b), 'p0').tech).toBe(1);
  });
});

describe('Starfarers Duel — the Flight phase (pp. 5-7)', () => {
  it('must choose a sector, then reveals at most booster power + orange die cards', () => {
    let s = setup(newDuel());
    s = act(withDice(stackSector(s, []), [2]), { type: 'rollDice', playerId: 'p0', dice: [1, 1] });
    expect(s.phase).toBe('sfdChooseSector');
    expect(() => step(s, 'nextCard')).toThrow();
    expect(() => step(s, 'chooseSector', { sectorIndex: 4 })).toThrow();
    s = step(s, 'chooseSector', { sectorIndex: 0 });
    const fl = s.starfarersDuel.flight!;
    expect(fl.speed).toBe(4); // 2 level 1 boosters + 2
    expect(fl.revealed).toBe(1);
    // Asteroid fields: no action, but they count toward the speed.
    expect(fl.currentCard?.kind).toBe('asteroid');
    expect(() => step(s, 'colonize')).toThrow();
    s = step(s, 'nextCard');
    s = step(s, 'nextCard');
    expect(s.phase).toBe('sfdFlight');
    s = step(s, 'nextCard'); // the 4th card is the last; it's an asteroid, so the flight ends
    expect(s.phase).toBe('main');
    expect(s.starfarersDuel.sectors[0]).toHaveLength(9);
  });

  it('ends the flight after 2 actions (3 with the level 1 Command module, 4 at level 2)', () => {
    const cards = [colony('c1', 'ore', 2), colony('c2', 'food', 3), colony('c3', 'fuel', 2), colony('c4', 'ore', 3)];
    const withShips = (g: G) => patchShip(g, 'p0', (sh) => ({ ...sh, hangar: { colonyShips: 2, tradeShips: 0 } }));
    // No Command module: 2 actions.
    let s = fly(withShips(setup(newDuel(), ['storage', 'production'])), cards, 3);
    expect(s.starfarersDuel.flight!.actionsLeft).toBe(2);
    s = step(s, 'colonize');
    s = step(s, 'nextCard');
    s = step(s, 'colonize');
    expect(s.phase).toBe('main');
    // Level 1 Command: 3 actions.
    s = fly(withShips(setup(newDuel())), cards, 3);
    expect(s.starfarersDuel.flight!.actionsLeft).toBe(3);
    // Level 2 Command: 4.
    const l2 = patchShip(setup(newDuel()), 'p0', (sh) => ({ ...sh, modules: { ...sh.modules, command: 2 } }));
    expect(fly(l2, cards, 3).starfarersDuel.flight!.actionsLeft).toBe(4);
  });

  it('may end the flight voluntarily; a card moved on from takes no action', () => {
    let s = fly(setup(newDuel()), [colony('c1', 'ore', 2), colony('c2', 'food', 3)], 3);
    s = step(s, 'nextCard');
    expect(s.starfarersDuel.flight!.currentCard?.id).toBe('c2');
    s = step(s, 'endFlight');
    expect(s.phase).toBe('main');
    expect(ship(s, 'p0').colonies).toHaveLength(1);
  });

  it('founds a colony with a colony ship: +1 VP, the reserve card replaces it rotated, and it produces from the next roll', () => {
    let s = fly(setup(newDuel()), [colony('heka', 'ore', 2)], 3);
    const reserveTop = s.starfarersDuel.reserveDeck[0]!;
    s = step(s, 'colonize');
    expect(ship(s, 'p0').hangar.colonyShips).toBe(0);
    expect(ship(s, 'p0').colonies.map((c) => c.id)).toContain('heka');
    expect(calculateVictoryPoints(s, 'p0', true)).toBe(2);
    const fl = s.starfarersDuel.flight!;
    expect(fl.path[0]).toMatchObject({ card: { id: reserveTop.id }, acted: true, fromReserve: true });
    expect(fl.actionsLeft).toBe(2);
    expect(() => step(s, 'colonize')).toThrow(); // one action per card
    s = step(s, 'endFlight');
    // The sector is back to 9 cards: the colony left, the reserve card stayed.
    expect(s.starfarersDuel.sectors[0]).toHaveLength(9);
    expect(s.starfarersDuel.sectors[0]!.some((c) => c.id === reserveTop.id)).toBe(true);
    // Without a colony ship there's no colony.
    const noShip = fly(patchShip(setup(newDuel()), 'p0', (sh) => ({ ...sh, hangar: { colonyShips: 0, tradeShips: 1 } })), [colony('heka', 'ore', 2)], 3);
    expect(() => step(noShip, 'colonize')).toThrow();
  });

  it('establishes a trade station only where the trade-station icon is, for a trade ship: +1 friendship', () => {
    const saiph = C('tradePlanet', 'saiph', { trade: { good: 'food', price: 3, direction: 'both' }, station: true });
    const kopernikus = C('tradePlanet', 'kop', { trade: { good: 'tech', price: 3, direction: 'both' }, station: false });
    let s = fly(setup(newDuel()), [kopernikus, saiph], 3);
    expect(() => step(s, 'establishStation')).toThrow();
    s = step(s, 'nextCard');
    s = step(s, 'establishStation');
    expect(ship(s, 'p0').tradeStations.map((c) => c.id)).toEqual(['saiph']);
    expect(ship(s, 'p0').hangar.tradeShips).toBe(0);
    expect(ship(s, 'p0').friendshipIcons).toBe(1);
    expect(s.starfarersDuel.flight!.path.at(-1)).toMatchObject({ acted: true, fromReserve: true });
    // The station trades in this turn's Trade and Build phase.
    s = step(s, 'endFlight');
    s = act(s, { type: 'sfdTrade', playerId: 'p0', stationId: 'saiph', direction: 'buy', resource: 'food' });
    expect(ship(s, 'p0').dials.food).toBe(1);
  });

  it('buys / sells at a trade planet as one action, however many units', () => {
    const algol = C('tradePlanet', 'algol', { trade: { good: 'ore', price: 3, direction: 'both' }, station: true });
    let s = fly(setup(newDuel()), [algol, colony('c', 'ore', 2)], 3);
    s = step(s, 'buyResource', { resource: 'ore' });
    s = step(s, 'buyResource', { resource: 'ore' });
    expect(ship(s, 'p0').dials.ore).toBe(2);
    expect(ship(s, 'p0').astro).toBe(22 - 6);
    expect(s.starfarersDuel.flight!.actionsLeft).toBe(2); // one action used
    expect(() => step(s, 'buyResource', { resource: 'ore' })).toThrow(); // cargo bay full (2)
    expect(() => step(s, 'buyResource', { resource: 'fuel' })).toThrow(); // this planet trades ore only
    expect(() => step(s, 'establishStation')).toThrow(); // already traded here
    s = step(s, 'sellResource', { resource: 'ore', count: 2 });
    expect(ship(s, 'p0').astro).toBe(22);
  });

  it("follows an outpost's arrow and its 1x / 2x limit", () => {
    const merchant = C('outpost', 'merchant', { trade: { good: 'anyResource', price: 3, direction: 'sell', uses: 2 }, station: true });
    const scientists = C('outpost', 'sci', { trade: { good: 'tech', price: 4, direction: 'sell', uses: 1 }, station: true });
    let s = patchShip(setup(newDuel()), 'p0', (sh) => ({ ...sh, dials: { ...sh.dials, carbon: 2, ore: 1 }, tech: 2 }));
    s = fly(s, [merchant, scientists], 3);
    expect(() => step(s, 'buyResource', { resource: 'ore' })).toThrow(); // sell only
    expect(() => step(s, 'sellResource', { resource: 'tech' })).toThrow(); // any resource — tech isn't one
    s = step(s, 'sellResource', { resource: 'carbon', count: 2 });
    expect(ship(s, 'p0').astro).toBe(28);
    expect(() => step(s, 'sellResource', { resource: 'ore' })).toThrow(); // 2x used
    s = step(s, 'nextCard');
    s = step(s, 'sellResource', { resource: 'tech' });
    expect(ship(s, 'p0').astro).toBe(32);
    expect(() => step(s, 'sellResource', { resource: 'tech' })).toThrow(); // 1x
  });
});

describe('Starfarers Duel — missions (pp. 7-8)', () => {
  const kass1 = SFD_MISSIONS.find((m) => m.number === 1)!; // 1 carbon + 5 astro → 1 VP
  const perseus13 = SFD_MISSIONS.find((m) => m.number === 13)!; // 2 ore + 1 tech → 7 astro + 1 fame

  function withMissions(s: G, faceUp: number[], deck: number[]): G {
    const byNum = (n: number) => SFD_MISSIONS.find((m) => m.number === n)!;
    return patchSfd(s, (sfd) => ({ ...sfd, missionsFaceUp: faceUp.map(byNum), missionDeck: deck.map(byNum) }));
  }

  it('pays the requirements at the target planet and takes the rewards; a new mission is turned over', () => {
    expect(kass1).toMatchObject({ planetName: 'Kassiopeia', cost: { carbon: 1, astro: 5 }, vpIcon: 1 });
    expect(perseus13).toMatchObject({ planetName: 'Perseus', cost: { ore: 2, tech: 1 }, rewardAstro: 7, fameIcon: 1 });
    let s = withMissions(setup(newDuel()), [13, 1, 2], [3, 4]);
    s = patchShip(s, 'p0', (sh) => ({ ...sh, dials: { ...sh.dials, ore: 2 } }));
    s = fly(s, [C('targetPlanet', 'per', { name: 'Perseus' })], 3);
    s = step(s, 'completeMission', { missionId: 'm13' });
    const sh = ship(s, 'p0');
    expect(sh.dials.ore).toBe(0);
    expect(sh.tech).toBe(0);
    expect(sh.astro).toBe(29);
    expect(sh.fameIcons).toBe(1);
    expect(sh.missions.map((m) => m.number)).toEqual([13]);
    expect(s.starfarersDuel.missionsFaceUp.map((m) => m.number)).toEqual([1, 2, 3]);
    // Missions need their own planet.
    const elsewhere = fly(patchShip(withMissions(setup(newDuel()), [1, 2, 3], []), 'p0', (x) => ({ ...x, dials: { ...x.dials, carbon: 1 } })), [C('targetPlanet', 'mes', { name: 'Mestor' })], 3);
    expect(() => step(elsewhere, 'completeMission', { missionId: 'm1' })).toThrow();
  });

  it('completes several missions for one planet as separate actions — but not one turned over for that planet this flight', () => {
    // Missions 1 and 6 (both Kassiopeia) are up; the next card is 10 (Kassiopeia too).
    let s = withMissions(setup(newDuel()), [1, 6, 2], [10, 3]);
    s = patchShip(s, 'p0', (sh) => ({ ...sh, dials: { ...sh.dials, carbon: 1, food: 2, goods: 1, fuel: 1 }, tech: 2 }));
    s = fly(s, [C('targetPlanet', 'kas', { name: 'Kassiopeia' })], 3);
    s = step(s, 'completeMission', { missionId: 'm1' });
    expect(s.starfarersDuel.missionsFaceUp.map((m) => m.number)).toEqual([6, 2, 10]);
    expect(s.starfarersDuel.flight!.blockedMissions).toEqual(['m10']);
    expect(() => step(s, 'completeMission', { missionId: 'm10' })).toThrow();
    s = step(s, 'completeMission', { missionId: 'm6' });
    expect(ship(s, 'p0').missions.map((m) => m.number)).toEqual([1, 6]);
    expect(s.starfarersDuel.flight!.actionsLeft).toBe(1);
    expect(calculateVictoryPoints(s, 'p0', true)).toBe(2);
  });
});

describe('Starfarers Duel — pirates (pp. 8-9)', () => {
  it('keeps the pirate secret until you pay 3 astro (and keep flying) or fight; no action is used', () => {
    let s = fly(setup(newDuel()), [pirate('pir', 2), colony('c', 'ore', 2)], 3);
    expect(s.phase).toBe('sfdPirate');
    const fl = s.starfarersDuel.flight!;
    expect(fl.currentCard).toBeNull();
    expect(fl.pendingPirate?.id).toBe('pir');
    expect(() => step(s, 'nextCard')).toThrow();
    expect(() => step(s, 'endFlight')).toThrow();
    s = act(s, { type: 'sfdPirate', playerId: 'p0', decision: 'pay3Astro' });
    expect(ship(s, 'p0').astro).toBe(19);
    expect(s.phase).toBe('sfdFlight');
    expect(s.starfarersDuel.flight!.path[0]!.card.id).toBe('pir');
    expect(s.starfarersDuel.flight!.actionsLeft).toBe(3);
    // Without 3 astro you must fight.
    const broke = fly(patchShip(setup(newDuel()), 'p0', (sh) => ({ ...sh, astro: 2 })), [pirate('pir', 2)], 3);
    expect(() => act(broke, { type: 'sfdPirate', playerId: 'p0', decision: 'pay3Astro' })).toThrow();
  });

  it('wins on a strength >= the pirate: a resource of your choice, its fame, and an unplayable reserve card in its place', () => {
    let s = fly(setup(newDuel()), [pirate('pir', 2)], 3);
    const top = s.starfarersDuel.reserveDeck[0]!;
    // You roll 1 (2 cannons + 1 = 3), the pirate rolls 1 (2 + 1 = 3): a tie goes to you.
    s = act(withDice(s, [1, 1]), { type: 'sfdPirate', playerId: 'p0', decision: 'fight' });
    expect(s.starfarersDuel.lastCombat).toMatchObject({ cannons: 2, roll: 1, pirateRoll: 1, won: true });
    expect(s.starfarersDuel.choice).toMatchObject({ kind: 'pirateReward', playerId: 'p0' });
    s = act(s, { type: 'sfdChoose', playerId: 'p0', resource: 'food' });
    const sh = ship(s, 'p0');
    expect(sh.dials.food).toBe(1);
    expect(sh.fameIcons).toBe(1);
    expect(sh.pirates.map((c) => c.id)).toEqual(['pir']);
    const fl = s.starfarersDuel.flight!;
    expect(fl.path.at(-1)).toMatchObject({ card: { id: top.id }, acted: false, fromReserve: true });
    expect(fl.currentAction).toBe('done');
  });

  it('loses: the flight ends at once, the pirate stays in the path, and it destroys what the card shows', () => {
    const s0 = patchShip(setup(newDuel()), 'p0', (sh) => ({ ...sh, boosters: [1, 2] }));
    let s = fly(s0, [pirate('pir', 4, { damage: 'booster' })], 3);
    s = act(withDice(s, [1, 3]), { type: 'sfdPirate', playerId: 'p0', decision: 'fight' });
    // The flight is over; the pirate went back into the sector stack.
    expect(s.starfarersDuel.lastCombat).toMatchObject({ cannons: 2, roll: 1, pirateCannons: 4, pirateRoll: 3, won: false });
    expect(s.starfarersDuel.flight).toBeUndefined();
    expect(s.starfarersDuel.sectors[0]!.some((c) => c.id === 'pir')).toBe(true);
    // Booster: remove a level 1 or knock a level 2 down to level 1.
    expect(s.starfarersDuel.choice).toMatchObject({ kind: 'pirateDamage', part: 'booster' });
    const a = act(s, { type: 'sfdChoose', playerId: 'p0', level: 2 });
    expect(ship(a, 'p0').boosters).toEqual([1, 1]);
    const b = act(s, { type: 'sfdChoose', playerId: 'p0', level: 1 });
    expect(ship(b, 'p0').boosters).toEqual([2]);
    expect(b.phase).toBe('main');
  });

  it('destroys a module: a level 2 returns to its stack (its level 1 shows), a level 1 turns face down; storage shrinks', () => {
    let s0 = setup(newDuel(), ['command', 'storage'], ['production', 'science']);
    s0 = patchShip(s0, 'p0', (sh) => ({ ...sh, modules: { ...sh.modules, storage: 2 }, dials: { ...sh.dials, ore: 4 } }));
    s0 = patchSfd(s0, (sfd) => ({ ...sfd, level2Available: { ...sfd.level2Available, storage: false } }));
    let s = fly(s0, [pirate('pir', 5, { damage: 'module' })], 3);
    s = act(withDice(s, [1, 3]), { type: 'sfdPirate', playerId: 'p0', decision: 'fight' });
    expect(s.starfarersDuel.choice).toMatchObject({ kind: 'pirateDamage', part: 'module' });
    const l2 = act(s, { type: 'sfdChoose', playerId: 'p0', moduleId: 'storage' });
    expect(ship(l2, 'p0').modules.storage).toBe(1);
    expect(ship(l2, 'p0').dials.ore).toBe(3);
    expect(l2.starfarersDuel.level2Available.storage).toBe(true);
    const l1 = act(s, { type: 'sfdChoose', playerId: 'p0', moduleId: 'command' });
    expect(ship(l1, 'p0').modules.command).toBe(0);
    expect(() => act(s, { type: 'sfdChoose', playerId: 'p0', moduleId: 'sensor' })).toThrow();
  });
});

describe('Starfarers Duel — Friend and Hero of the People (pp. 7, 9)', () => {
  it('goes to the player with the most icons (at least 3), set aside on a tie', () => {
    let s = setup(newDuel());
    const station = (id: string) => C('tradePlanet', id, { trade: { good: 'food', price: 3, direction: 'both' }, station: true });
    s = patchShip(s, 'p0', (sh) => ({ ...sh, friendshipIcons: 2, hangar: { colonyShips: 0, tradeShips: 2 } }));
    s = patchShip(s, 'p1', (sh) => ({ ...sh, friendshipIcons: 3 }));
    s = patchSfd(s, (sfd) => ({ ...sfd, friendOfThePeopleHolder: 'p1' }));
    s = fly(s, [station('a'), station('b')], 3);
    s = step(s, 'establishStation');
    // 3 : 3 — the card is set aside.
    expect(s.starfarersDuel.friendOfThePeopleHolder).toBeNull();
    s = step(s, 'nextCard');
    s = step(s, 'establishStation');
    expect(s.starfarersDuel.friendOfThePeopleHolder).toBe('p0');
    expect(calculateVictoryPoints(s, 'p0', true)).toBe(2);
  });

  it('gives Hero of the People for 3 fame icons (pirates and missions)', () => {
    let s = patchShip(setup(newDuel()), 'p0', (sh) => ({ ...sh, fameIcons: 2 }));
    s = fly(s, [pirate('pir', 1)], 3);
    s = act(withDice(s, [3, 1]), { type: 'sfdPirate', playerId: 'p0', decision: 'fight' });
    expect(ship(s, 'p0').fameIcons).toBe(3);
    expect(s.starfarersDuel.heroOfThePeopleHolder).toBe('p0');
  });
});

describe('Starfarers Duel — the log', () => {
  it('keeps every line one action produces in one batch', () => {
    let s = setup(newDuel());
    s = act(withDice(stackSector(s, [colony('heka', 'ore', 2)]), [3]), { type: 'rollDice', playerId: 'p0', dice: [1, 1] });
    const seq = s.starfarersDuel.lastEvents!.seq;
    s = step(s, 'chooseSector', { sectorIndex: 0 });
    expect(s.starfarersDuel.lastEvents!.seq).toBe(seq + 1);
    expect(s.starfarersDuel.lastEvents!.events.map((e) => e.text)).toEqual([
      'flies into sector 1 (speed 5)',
      'discovers the colony planet heka (2: ore)',
    ]);
  });
});

describe('Starfarers Duel — Trade and Build phase (pp. 9-11)', () => {
  const station = (id: string, good: 'ore' | 'fuel' | 'food') =>
    C('tradePlanet', id, { trade: { good, price: 3, direction: 'both' }, station: true });

  function inMain(s: G): G {
    let g = fly(s, [], 3);
    g = step(g, 'endFlight');
    expect(g.phase).toBe('main');
    return g;
  }

  it('visits at most 2 trade stations a turn, never the same one twice', () => {
    let s = setup(newDuel());
    s = patchShip(s, 'p0', (sh) => ({ ...sh, tradeStations: [station('ore', 'ore'), station('fuel', 'fuel'), station('food', 'food')] }));
    s = inMain(s);
    s = act(s, { type: 'sfdTrade', playerId: 'p0', stationId: 'ore', direction: 'buy', resource: 'ore', count: 2 });
    s = act(s, { type: 'sfdTrade', playerId: 'p0', stationId: 'fuel', direction: 'buy', resource: 'fuel' });
    expect(() => act(s, { type: 'sfdTrade', playerId: 'p0', stationId: 'ore', direction: 'sell', resource: 'ore' })).toThrow(/twice/);
    expect(() => act(s, { type: 'sfdTrade', playerId: 'p0', stationId: 'food', direction: 'buy', resource: 'food' })).toThrow(/2 trade stations/);
    s = act(s, { type: 'sfdTrade', playerId: 'p0', stationId: 'fuel', direction: 'buy', resource: 'fuel' });
    expect(ship(s, 'p0').dials).toMatchObject({ ore: 2, fuel: 2 });
    // The next turn starts fresh.
    s = act(s, { type: 'endTurn', playerId: 'p0' });
    expect(s.starfarersDuel.tradeStationsVisitedThisTurn).toEqual([]);
  });

  it('builds at the printed costs and limits', () => {
    let s = inMain(setup(newDuel(), ['command', 'production'], ['production', 'science']));
    s = patchShip(s, 'p0', (sh) => ({ ...sh, dials: { ore: 4, fuel: 4, carbon: 4, food: 4, goods: 2 }, tech: 3 }));
    const build = (g: G, item: Extract<Action, { type: 'sfdBuild' }>['item'], moduleId?: SfdModuleId) =>
      act(g, { type: 'sfdBuild', playerId: 'p0', item, ...(moduleId ? { moduleId } : {}) });
    // Ships: 1 ore + 1 fuel + 1 food / trade good; never more than 2 in the hangar.
    expect(() => build(s, 'colonyShip')).toThrow(/hangar/);
    s = patchShip(s, 'p0', (sh) => ({ ...sh, hangar: { colonyShips: 0, tradeShips: 1 } }));
    s = build(s, 'colonyShip');
    expect(ship(s, 'p0').dials).toMatchObject({ ore: 3, fuel: 3, food: 3 });
    // Booster: 2 fuel, 3 slots; level 2: 2 fuel + 1 tech, replacing a level 1.
    s = build(s, 'booster1');
    expect(ship(s, 'p0').boosters).toEqual([1, 1, 1]);
    expect(() => build(s, 'booster1')).toThrow(/slots/);
    s = patchShip(s, 'p0', (sh) => ({ ...sh, dials: { ...sh.dials, fuel: 2 } }));
    s = build(s, 'booster2');
    expect(ship(s, 'p0').boosters).toEqual([2, 1, 1]);
    expect(ship(s, 'p0').tech).toBe(2);
    // Cannon: 2 carbon.
    s = build(s, 'cannon1');
    expect(ship(s, 'p0').cannons).toEqual([1, 1, 1]);
    expect(ship(s, 'p0').dials.carbon).toBe(2);
    // Module level 1: 1 ore + 1 carbon + 1 food, any face-down module.
    s = build(s, 'module1', 'sensor');
    expect(ship(s, 'p0').modules.sensor).toBe(1);
    expect(() => build(s, 'module1', 'command')).toThrow(/face-down/);
    // Module level 2: 1 ore + 1 carbon + 2 food on an active level 1; +1 VP.
    s = patchShip(s, 'p0', (sh) => ({ ...sh, dials: { ...sh.dials, ore: 2, carbon: 2, food: 4 } }));
    const vp = calculateVictoryPoints(s, 'p0', true);
    s = build(s, 'module2', 'production');
    expect(ship(s, 'p0').modules.production).toBe(2);
    expect(calculateVictoryPoints(s, 'p0', true)).toBe(vp + 1);
    expect(() => build(s, 'module2', 'storage')).toThrow(/level 1/);
  });

  it('has only one of each level 2 module', () => {
    let s = setup(newDuel(), ['command', 'production'], ['production', 'science']);
    s = patchSfd(s, (sfd) => ({ ...sfd, level2Available: { ...sfd.level2Available, production: false } }));
    s = inMain(patchShip(s, 'p0', (sh) => ({ ...sh, dials: { ...sh.dials, ore: 1, carbon: 1, food: 2 } })));
    expect(() => act(s, { type: 'sfdBuild', playerId: 'p0', item: 'module2', moduleId: 'production' })).toThrow(/other player/);
  });

  it('the Trade module buys a resource of your choice from the opponent for 3 astro, once a turn', () => {
    let s = setup(newDuel(), ['trade', 'command'], ['production', 'science']);
    s = patchShip(s, 'p1', (sh) => ({ ...sh, dials: { ...sh.dials, ore: 2 } }));
    s = inMain(s);
    expect(() => act(s, { type: 'sfdModuleTrade', playerId: 'p0', resource: 'food' })).toThrow(/no food/);
    s = act(s, { type: 'sfdModuleTrade', playerId: 'p0', resource: 'ore' });
    expect(ship(s, 'p0').dials.ore).toBe(1);
    expect(ship(s, 'p0').astro).toBe(19);
    expect(ship(s, 'p1').dials.ore).toBe(1);
    expect(ship(s, 'p1').astro).toBe(28);
    expect(() => act(s, { type: 'sfdModuleTrade', playerId: 'p0', resource: 'ore' })).toThrow(/used up/);
  });
});

describe('Starfarers Duel — the Sensor module (ASSUMPTION, see duelData.ts)', () => {
  it('looks at the top 2 cards before a reveal and puts each back on top or under, once a flight', () => {
    const s0 = setup(newDuel(), ['sensor', 'command'], ['production', 'science']);
    let s = fly(s0, [pirate('pir', 3), colony('c', 'ore', 2), colony('d', 'food', 3)], 3);
    // The first card waits so the stack can be scanned.
    expect(s.starfarersDuel.flight!.revealed).toBe(0);
    s = step(s, 'scan');
    expect(s.starfarersDuel.choice).toMatchObject({ kind: 'sensor' });
    if (s.starfarersDuel.choice?.kind !== 'sensor') throw new Error();
    expect(s.starfarersDuel.choice.cards.map((c) => c.id)).toEqual(['pir', 'c']);
    s = act(s, { type: 'sfdChoose', playerId: 'p0', top: ['c'] });
    expect(s.starfarersDuel.sectors[0]!.map((c) => c.id)[0]).toBe('c');
    expect(s.starfarersDuel.sectors[0]!.at(-1)!.id).toBe('pir');
    expect(() => step(s, 'scan')).toThrow(/already/);
    s = step(s, 'nextCard');
    expect(s.starfarersDuel.flight!.currentCard?.id).toBe('c');
  });
});

describe('Starfarers Duel — winning (p. 11)', () => {
  it('ends the game as soon as the player whose turn it is has 10 VP', () => {
    let s = setup(newDuel());
    s = patchShip(s, 'p0', (sh) => ({ ...sh, missionVp: 8 }));
    s = fly(s, [colony('c', 'ore', 2)], 3);
    expect(s.phase).toBe('sfdFlight');
    s = step(s, 'colonize');
    expect(s.phase).toBe('gameOver');
    expect(s.winner).toBe('p0');
  });
});
