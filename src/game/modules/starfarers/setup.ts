// Catan: Starfarers set-up (Rulebook pp. 1-4; 5-6 rules pp. 3-5): the board,
// the face-down discs, the reserve pile, the encounter deck, the motherships
// and — at 3-4 players — the beginner set-up's starting pieces. At 5-6
// players the starting pieces are placed in 4 set-up rounds (phase 'sfSetup',
// see rules.ts).

import type {
  PlayerId,
  Resource,
  SfDisc,
  SfDiscIcon,
  SfMothership,
  SfOutpost,
  SfPlanet,
  SfPlanetarySystem,
  SfShip,
  StarfarersScenarioId,
  StarfarersState,
} from '../../types';
import { RESOURCES } from '../../types';
import { shuffle } from '../../rng';
import {
  SF_ALIEN_NAMES,
  SF_FAME_TRAY,
  SF_FAME_TRAY_5_6_EXTRA,
  SF_RESERVE_PER_RESOURCE,
  SF_RESERVE_PER_RESOURCE_5_6,
  SF_RESERVE_REFILL_5_6,
  SF_UPGRADE_TRAY,
  SF_UPGRADE_TRAY_5_6_EXTRA,
  getStarfarersScenario,
} from './constants';
import { SF_ENCOUNTER_DECK_LIST, sfFriendshipCardIds } from './catalogue';
import {
  BEGINNER_START,
  buildBoardGraph,
  catanianColonies,
  deepSpaceSystems,
  discPool,
  emptySectors,
  hexKey,
  outpostDefs,
  reserveDiscPool,
  vertexOf,
  type SystemDef,
} from './board';
import { neBoardDefs } from './neBoards';
import { scenarioHooks } from './newEncounters';

type SfScenario = Exclude<StarfarersScenarioId, 'starfarersDuel'>;

// The beginner colours (white, red, yellow, blue) and the app colours that
// take them.
const SLOT_COLORS: Record<string, string[]> = {
  white: ['white'],
  red: ['red', 'maroon'],
  yellow: ['gold', 'orange'],
  blue: ['blue', 'teal'],
};

export function freshReservePile(perResource: number): Resource[] {
  const out: Resource[] = [];
  for (const r of RESOURCES) for (let i = 0; i < perResource; i++) out.push(r);
  return out;
}

function makeSystem(def: SystemDef, sectorCenter: string | undefined, nodes: StarfarersState['spaceNodes']): SfPlanetarySystem {
  const hexIds = def.planets.map((p) => hexKey(...p.hex));
  const planets = def.planets.map(
    (p, i): SfPlanet => ({
      id: `${def.id}-p${i}`,
      resource: p.resource,
      number: def.home ? p.numbers![0]! : null,
      ...(def.home ? { number2: p.numbers![1] ?? null } : {}),
      obstacle: null,
      tokens: 0,
      hexId: hexIds[i],
      ...(p.icon ? { icon: p.icon } : {}),
    }),
  ) as [SfPlanet, SfPlanet, SfPlanet];
  const sites = [0, 1, 2].map((i) => {
    const j = (i + 1) % 3;
    const k = (i + 2) % 3;
    // The corner of planets i and j away from the third planet.
    const a = def.planets[i]!.hex;
    const b = def.planets[j]!.hex;
    const node = Object.values(nodes).find(
      (n) => n.hexIds?.includes(hexIds[i]!) && n.hexIds.includes(hexIds[j]!) && !n.hexIds.includes(hexIds[k]!),
    );
    if (!node) throw new Error(`No colony site between ${a} and ${b}`);
    return {
      id: `${def.id}-s${i}`,
      planetIndices: [i, j] as [number, number],
      owner: null,
      isSpaceport: false,
      nodeId: node.id,
    };
  });
  const adjacent = Object.values(nodes)
    .filter((n) => n.kind === 'space' && n.hexIds?.some((h) => hexIds.includes(h)))
    .map((n) => n.id)
    .sort();
  const c = sectorCenter ? centerPx(sectorCenter) : undefined;
  return {
    id: def.id,
    name: def.name,
    isHome: def.home,
    explored: def.home,
    nodeId: adjacent[0]!,
    planets,
    sites,
    hexIds,
    ...(c ? { center: c } : {}),
  };
}

function centerPx(vertex: string): { x: number; y: number } {
  const m = /^v(-?\d+)_(-?\d+)$/.exec(vertex)!;
  const X = Number(m[1]);
  const Y = Number(m[2]);
  return { x: Math.round((X + 6) * 15 * 100) / 100, y: Math.round((Y + 28) * 25.98 * 100) / 100 };
}

/**
 * The Starfarers state for 3-6 players (and the New Encounters scenarios, on
 * the same board for now). Returns the state, each player's starting hand (3
 * cards from the reserve pile, Rulebook p. 4 / 5-6 rules p. 5) and the RNG.
 */
export function buildStarfarersState(
  scenarioId: string | undefined,
  playerIds: PlayerId[],
  rngState: number,
  colors: Partial<Record<PlayerId, string>> = {},
): [StarfarersState, Record<PlayerId, Record<Resource, number>>, number] {
  let rng = rngState;
  const sc = getStarfarersScenario(scenarioId);
  const sfScenarioId = (sc.id === 'starfarersDuel' ? 'starfarers' : sc.id) as SfScenario;
  const fiveSix = playerIds.length >= 5;

  // The New Encounters scenarios (3-4 players) have their own boards (neBoards.ts).
  const ne = sfScenarioId !== 'starfarers' ? neBoardDefs(sfScenarioId) : null;
  const hooks = scenarioHooks(sfScenarioId);
  const systemDefs = ne ? ne.systems : [...catanianColonies(fiveSix), ...deepSpaceSystems(fiveSix)];
  const outDefs = ne ? ne.outposts : outpostDefs(fiveSix);
  const board = buildBoardGraph(systemDefs, outDefs, ne ? ne.empties : emptySectors(fiveSix));
  const nodes = board.nodes;

  const systems = systemDefs.map((d) => makeSystem(d, board.centers[d.id], nodes));

  // Face-down discs, dealt at random among the planets with the same icon.
  const pool = discPool(fiveSix);
  const hiddenDiscs: Record<string, SfDisc> = {};
  for (const icon of Object.keys(pool) as SfDiscIcon[]) {
    let discs: SfDisc[];
    [discs, rng] = shuffle(rng, pool[icon]);
    const planets = systems.flatMap((s) => s.planets.filter((p) => !s.isHome && p.icon === icon));
    if (planets.length !== discs.length) throw new Error(`${icon}: ${planets.length} planets, ${discs.length} discs`);
    planets.forEach((p, i) => {
      const d = discs[i]!;
      hiddenDiscs[p.id] = hooks.scenarioDisc ? hooks.scenarioDisc(d, icon) : d;
    });
  }
  let reserveNumbers: number[];
  [reserveNumbers, rng] = shuffle(rng, reserveDiscPool(fiveSix));

  const outposts: SfOutpost[] = outDefs.map((o) => ({
    id: o.id,
    name: SF_ALIEN_NAMES[o.id],
    nodeId: board.centers[o.id]!,
    stations: [],
    friendshipHolder: null,
    cardsLeft: sfFriendshipCardIds(o.id),
    hexIds: o.hexes.map((h) => hexKey(...h)),
  }));

  // Starting pieces: the beginner set-up at 3-4 players (Rulebook pp. 2-4).
  const ships: SfShip[] = [];
  if (!fiveSix) {
    const slots: Array<PlayerId | null> = BEGINNER_START.map(() => null);
    // Seats take the slot of their own colour, the rest fill free slots in turn order.
    for (const pid of playerIds) {
      const c = colors[pid];
      const idx = BEGINNER_START.findIndex((s, i) => slots[i] === null && c !== undefined && SLOT_COLORS[s.color]!.includes(c));
      if (idx >= 0) slots[idx] = pid;
    }
    for (const pid of playerIds) {
      if (slots.includes(pid)) continue;
      const idx = slots.indexOf(null);
      slots[idx] = pid;
    }
    const setSite = (nodeId: string, patch: Partial<SfPlanetarySystem['sites'][number]>) => {
      for (const s of systems) {
        for (let i = 0; i < s.sites.length; i++) {
          if (s.sites[i]!.nodeId === nodeId) s.sites[i] = { ...s.sites[i]!, ...patch };
        }
      }
    };
    BEGINNER_START.forEach((slot, i) => {
      const pid = slots[i] ?? null;
      for (const col of slot.colonies) {
        const v = vertexOf(...col);
        setSite(v, pid ? { owner: pid } : { blockedByNeutral: true });
      }
      const sp = vertexOf(...slot.spaceport);
      setSite(sp, pid ? { owner: pid, isSpaceport: true } : { blockedByNeutral: true });
      if (pid) {
        const shipNode = vertexOf(...slot.ship);
        ships.push({ id: `${pid}-ship-1`, owner: pid, kind: 'colony', nodeId: shipNode, mpLeft: 0, cargo: 0 });
      }
    });
  }

  // Motherships: 1 booster and 1 fame medal piece each at 3-4 (Rulebook p. 4);
  // at 5-6 the upgrade is picked in set-up round 4 and each takes 3 fame
  // medal pieces (5-6 rules p. 5).
  const upgradeTray = {
    freightPod: SF_UPGRADE_TRAY.freightPod + (fiveSix ? SF_UPGRADE_TRAY_5_6_EXTRA : 0),
    cannon: SF_UPGRADE_TRAY.cannon + (fiveSix ? SF_UPGRADE_TRAY_5_6_EXTRA : 0),
    booster: SF_UPGRADE_TRAY.booster + (fiveSix ? SF_UPGRADE_TRAY_5_6_EXTRA : 0),
  };
  let fameTray = SF_FAME_TRAY + (fiveSix ? SF_FAME_TRAY_5_6_EXTRA : 0);
  const motherships: Record<PlayerId, SfMothership> = {};
  for (const pid of playerIds) {
    const fame = fiveSix ? 3 : 1;
    motherships[pid] = {
      boosters: fiveSix ? 0 : 1,
      cannons: 0,
      freightPods: 0,
      fameMedalPieces: fame,
      specialMedals: 0,
      specialTokens: [],
      friendshipCards: [],
      reinforcementPips: 0,
      storedArtifacts: 0,
      researchTrackPos: 0,
    };
    fameTray -= fame;
    if (!fiveSix) upgradeTray.booster -= 1;
  }

  // The reserve pile; every player draws 3 cards from it.
  let reservePile: Resource[];
  [reservePile, rng] = shuffle(rng, freshReservePile(fiveSix ? SF_RESERVE_PER_RESOURCE_5_6 : SF_RESERVE_PER_RESOURCE));
  const startingHands: Record<PlayerId, Record<Resource, number>> = {};
  for (const pid of playerIds) {
    const hand: Record<Resource, number> = { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 0 };
    for (let c = 0; c < 3; c++) hand[reservePile.pop()!] += 1;
    startingHands[pid] = hand;
  }

  let encounterDeck: string[];
  [encounterDeck, rng] = shuffle(rng, hooks.encounterDeck ? hooks.encounterDeck() : [...SF_ENCOUNTER_DECK_LIST]);

  let state: StarfarersState = {
    scenarioId: sfScenarioId,
    spaceNodes: nodes,
    hexes: board.hexes,
    systems,
    outposts,
    ships,
    motherships,
    reserveNumbers,
    hiddenDiscs,
    reservePile,
    reserveRefill: fiveSix ? SF_RESERVE_REFILL_5_6 : SF_RESERVE_PER_RESOURCE,
    encounterDeck,
    encounterDiscard: [],
    upgradeTray,
    fameTray,
    pilot1Index: 0,
    // 5-6: Pilot 2 is the 3rd player to the starting player's left (5-6 rules p. 4).
    pilot2Index: fiveSix ? 3 % playerIds.length : null,
    activePilot: 1,
    lastShake: null,
    pendingEncounter: null,
    flight: null,
    pending: [],
    setup: fiveSix
      ? { round: 1, order: [...playerIds], index: 0, upgradePool: { booster: 2, freightPod: 2, cannon: 2 } }
      : null,
    usedThisTurn: {},
    turnCount: 0,
  };
  // The scenario's own set-up (location cards, amoebas, research deck, …).
  if (hooks.init) [state, rng] = hooks.init(state, playerIds, rng);

  return [state, startingHands, rng];
}
