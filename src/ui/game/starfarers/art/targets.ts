// What the acting player can click on the Starfarers map right now, and the
// action each click sends. The engine is the oracle: a target is offered only
// when the reducer accepts its action, so the board follows the rules as
// they are implemented without restating them here. Hidden information
// (`hiddenDiscs`, the decks) is never read.

import { applyAction } from '@/game/engine';
import type { Action, GameState, PlayerId, SfAmoebaId, SfShip, SfUpgradeKind, StarfarersState } from '@/game/types';
import { sfFriendshipCard } from '@/game/modules/starfarers/catalogue';
import { hogColonySites, hogPodSources } from '@/game/modules/starfarers/hogKahm';
import { AMOEBA_IDS, amoebaMoveTargets, amoebaToYouTargets } from '@/game/modules/starfarers/amoebas';
import { lpArtifactPlanets } from '@/game/modules/starfarers/lostPeople';
import { freeSpaceportSites, jumpTargets, missionShipName } from '@/game/modules/starfarers/neShared';

type SfGame = GameState & { starfarers: StarfarersState };

export function isLegal(state: GameState, action: Action): boolean {
  try {
    applyAction(state, action);
    return true;
  } catch {
    return false;
  }
}
const legal = isLegal;

export interface SfMissionOption {
  label: string;
  title: string;
  action: Action;
}

// A trade ship that can build a trade station at an outpost: on its docking
// point already (`move` null) or one step away (`move` takes it there).
export interface SfOutpostTarget {
  shipId: string;
  move: Action | null;
}

export interface SfTargets {
  // Own ships that can be picked (Flight phase).
  ships: Set<string>;
  // nodeId → the selected ship's next step there.
  nodes: Map<string, Action>;
  // siteId → found a colony there (a step onto it first if needed).
  sites: Map<string, Action>;
  // outpostId → build a trade station there (the friendship card is asked).
  outposts: Map<string, SfOutpostTarget>;
  // `${systemId}:${planetIndex}` → clear the obstacle on it.
  planets: Map<string, Action>;
  // Scenario missions and Travelers' cards the selected ship can use now.
  missions: SfMissionOption[];
}

export const NO_TARGETS: SfTargets = {
  ships: new Set(),
  nodes: new Map(),
  sites: new Map(),
  outposts: new Map(),
  planets: new Map(),
  missions: [],
};

const UPGRADE_NAME: Record<SfUpgradeKind, string> = { booster: 'booster', cannon: 'cannon', freightPod: 'freight pod' };
const RES_NAME: Record<string, string> = { wood: 'Carbon', ore: 'Ore', brick: 'Fuel', wheat: 'Food', sheep: 'Goods' };

// The New Encounters missions the selected ship can carry out where it is.
function missionOptions(game: SfGame, acting: PlayerId, ship: SfShip): SfMissionOption[] {
  const sf = game.starfarers;
  const out: SfMissionOption[] = [];
  const base = { type: 'sfMission' as const, playerId: acting, shipId: ship.id };
  const add = (label: string, title: string, action: Action) => {
    if (legal(game, action)) out.push({ label, title, action });
  };
  const h = sf.hogKahm;
  if (h && ship.kind === 'mission') {
    for (const src of hogPodSources(sf, ship.owner, ship.nodeId)) {
      if (src.from === 'asteroid') add('Pick up pod: asteroid', 'Take an escape pod from the asteroid aboard', { ...base, kind: 'pickupPod', from: 'asteroid' });
      else if (src.from === 'planet') {
        const pl = sf.systems.find((x) => x.id === src.systemId)?.planets[src.planetIndex];
        add(`Pick up pod: ${RES_NAME[pl?.resource ?? ''] ?? ''} planet`, 'Take an escape pod from the planet aboard', {
          ...base,
          kind: 'pickupPod',
          from: 'planet',
          systemId: src.systemId,
          planetIndex: src.planetIndex,
        });
      } else add('Pick up pod: your colony', 'Take the escape pod next to your colony aboard', { ...base, kind: 'pickupPod', from: 'colony', siteId: src.siteId });
    }
    const card = h.locationCard;
    if (card) {
      const seen = new Set<SfUpgradeKind>();
      card.spaces.forEach((sp, i) => {
        if (sp.covered || seen.has(sp.reward)) return;
        seen.add(sp.reward);
        add(`Deliver pod → ${UPGRADE_NAME[sp.reward]}`, `Cover reward space ${i + 1} of the location card and take a ${UPGRADE_NAME[sp.reward]}`, {
          ...base,
          kind: 'deliverPods',
          space: i,
          reward: true,
        });
      });
      const first = card.spaces.findIndex((sp) => !sp.covered);
      if (first >= 0) add('Deliver pod → fame', 'Cover a reward space and take a fame medal piece instead', { ...base, kind: 'deliverPods', space: first, reward: false });
    }
    add("Attack Hog Kahm's base", 'Set your combat die to your cannons on one of his fields', { ...base, kind: 'attackHogKahm' });
  }
  if (sf.amoebas && ship.kind === 'mission') add('Scan!', 'Scan an amoeba within 3 intersections: it jumps onto your drone ship; take a research card', { ...base, kind: 'scanAmoeba' });
  if (sf.lostPeople && ship.kind === 'mission') {
    for (const p of lpArtifactPlanets(sf, ship.nodeId)) {
      const pl = sf.systems.find((x) => x.id === p.systemId)?.planets[p.planetIndex];
      add(`Pick up artifact: ${RES_NAME[pl?.resource ?? ''] ?? ''} planet`, 'Load an artifact aboard your research vessel', {
        ...base,
        kind: 'pickupArtifact',
        systemId: p.systemId,
        planetIndex: p.planetIndex,
      });
    }
    add('Deliver artifact', "Store the artifact with the Scientists (research track)", { ...base, kind: 'deliverArtifact' });
  }
  return out;
}

function neighbours(sf: StarfarersState, nodeId: string): string[] {
  return sf.spaceNodes[nodeId]?.neighbors ?? [];
}

export function computeSfTargets(game: SfGame, acting: PlayerId, selectedShipId: string | null): SfTargets {
  if (game.phase !== 'sfFlight') return NO_TARGETS;
  const sf = game.starfarers;
  const mine = sf.ships.filter((s) => s.owner === acting);
  if (mine.length === 0) return NO_TARGETS;
  const selected = mine.find((s) => s.id === selectedShipId) ?? null;
  // The selected ship is tried first, then the rest.
  const order = selected ? [selected, ...mine.filter((s) => s !== selected)] : mine;
  const ships = new Set(mine.map((s) => s.id));

  const nodes = new Map<string, Action>();
  if (selected && selected.mpLeft > 0) {
    for (const id of neighbours(sf, selected.nodeId)) {
      const a: Action = { type: 'sfMoveShip', playerId: acting, shipId: selected.id, toNodeId: id };
      if (legal(game, a)) nodes.set(id, a);
    }
  }

  const sites = new Map<string, Action>();
  for (const sys of sf.systems) {
    for (const site of sys.sites) {
      if (site.owner || site.blockedByNeutral) continue;
      for (const sh of order) {
        if (sh.kind !== 'colony') continue;
        let a: Action | null = null;
        if (site.nodeId) {
          if (sh.nodeId === site.nodeId) a = { type: 'sfEstablish', playerId: acting, shipId: sh.id };
          else if (neighbours(sf, sh.nodeId).includes(site.nodeId))
            a = { type: 'sfMoveShip', playerId: acting, shipId: sh.id, toNodeId: site.nodeId, establishColonySiteId: site.id };
        } else {
          a = { type: 'sfMoveShip', playerId: acting, shipId: sh.id, toNodeId: sys.nodeId, establishColonySiteId: site.id };
        }
        if (a && legal(game, a)) {
          sites.set(site.id, a);
          break;
        }
      }
    }
  }

  const outposts = new Map<string, SfOutpostTarget>();
  for (const out of sf.outposts) {
    for (const sh of order) {
      if (sh.kind !== 'trade') continue;
      if (sh.nodeId === out.nodeId) {
        if (legal(game, { type: 'sfEstablish', playerId: acting, shipId: sh.id, friendshipCardId: out.cardsLeft[0] })) {
          outposts.set(out.id, { shipId: sh.id, move: null });
          break;
        }
      } else if (neighbours(sf, sh.nodeId).includes(out.nodeId)) {
        const move: Action = { type: 'sfMoveShip', playerId: acting, shipId: sh.id, toNodeId: out.nodeId };
        if (legal(game, { ...move, establishOutpostId: out.id } as Action)) {
          outposts.set(out.id, { shipId: sh.id, move });
          break;
        }
      }
    }
  }

  const planets = new Map<string, Action>();
  for (const sys of sf.systems) {
    sys.planets.forEach((pl, i) => {
      if (!pl.obstacle) return;
      for (const sh of order) {
        const a: Action = { type: 'sfMission', playerId: acting, kind: 'clearObstacle', shipId: sh.id, systemId: sys.id, planetIndex: i };
        if (legal(game, a)) {
          planets.set(`${sys.id}:${i}`, a);
          break;
        }
      }
    });
  }

  const missions: SfMissionOption[] = selected ? missionOptions(game, acting, selected) : [];
  if (selected) {
    if (selected.kind !== 'mission') {
      const swap: Action = { type: 'sfTravelers', playerId: acting, card: 'shipExchange', shipId: selected.id };
      if (legal(game, swap)) {
        missions.push({
          label: selected.kind === 'colony' ? 'Ship Exchange → trade ship' : 'Ship Exchange → colony ship',
          title: "The Travelers' Ship Exchange: turn this ship into the other kind (once a turn)",
          action: swap,
        });
      }
    }
  }

  return { ships, nodes, sites, outposts, planets, missions };
}

// The Travelers' Space Jump: where the selected ship can jump (any
// intersection the engine accepts).
export function computeSfJumpTargets(game: SfGame, acting: PlayerId, shipId: string | null): Map<string, Action> {
  const nodes = new Map<string, Action>();
  if (game.phase !== 'sfFlight' || !shipId) return nodes;
  const ship = game.starfarers.ships.find((s) => s.id === shipId);
  if (!ship) return nodes;
  for (const id of Object.keys(game.starfarers.spaceNodes)) {
    if (id === ship.nodeId) continue;
    const a: Action = { type: 'sfTravelers', playerId: acting, card: 'spaceJump', shipId, toNodeId: id };
    if (legal(game, a)) nodes.set(id, a);
  }
  return nodes;
}

// Might the selected ship Space Jump (a Travelers' Space Jump card, the ship
// not moved yet)? The destinations come from computeSfJumpTargets.
export function mightSpaceJump(game: SfGame, acting: PlayerId, shipId: string | null): boolean {
  if (game.phase !== 'sfFlight' || !shipId) return false;
  const sf = game.starfarers;
  const ship = sf.ships.find((s) => s.id === shipId);
  if (!ship || ship.moved || ship.jumped || ship.done || sf.flight?.black) return false;
  const cards = sf.motherships[acting]?.friendshipCards ?? [];
  return cards.some((c) => sfFriendshipCard(c)?.effect.kind === 'spaceJump');
}

// Where a build that needs a spot can go: your colonies (spaceport) or your
// free spaceport sites (a new ship).
export function computeSfBuildTargets(
  game: SfGame,
  acting: PlayerId,
  item: 'spaceport' | 'colonyShip' | 'tradeShip' | 'missionShip',
  // New Encounters: exchange a ship token / take the mission ship off for it.
  via?: { fromToken?: boolean; fromMissionShip?: boolean },
): { sites: Map<string, Action>; nodes: Map<string, Action> } {
  const sites = new Map<string, Action>();
  const nodes = new Map<string, Action>();
  if (game.phase !== 'main') return { sites, nodes };
  const sf = game.starfarers;
  if (item === 'spaceport') {
    for (const sys of sf.systems) {
      for (const site of sys.sites) {
        if (site.owner !== acting || site.isSpaceport) continue;
        const a: Action = { type: 'sfBuild', playerId: acting, item, siteId: site.id };
        if (legal(game, a)) sites.set(site.id, a);
      }
    }
  } else {
    // A new ship starts next to one of your spaceports.
    const candidates = new Set<string>();
    for (const sys of sf.systems) {
      for (const site of sys.sites) {
        if (site.owner === acting && site.isSpaceport && site.nodeId) for (const n of neighbours(sf, site.nodeId)) candidates.add(n);
      }
    }
    // A mission ship taken off may free the site it stood on.
    if (via?.fromMissionShip) for (const sh of sf.ships) if (sh.owner === acting && sh.kind === 'mission') candidates.add(sh.nodeId);
    for (const id of candidates.size ? candidates : Object.keys(sf.spaceNodes)) {
      const a: Action = { type: 'sfBuild', playerId: acting, item, nodeId: id, ...(via ?? {}) };
      if (legal(game, a)) nodes.set(id, a);
    }
  }
  return { sites, nodes };
}

// ---------------------------------------------------------------------------
// 5-6 player set-up (rounds 1-2 a colony, round 3 a spaceport and a ship,
// round 4 an upgrade).
// ---------------------------------------------------------------------------

export interface SfSetupPick {
  spaceport?: string; // node of the colony becoming the spaceport
  ship?: string; // node of the ship's spaceport site
}

export interface SfSetupTargets {
  round: number;
  // siteId → the action (rounds 1-2) or null (round 3: picks the spaceport).
  sites: Map<string, Action | null>;
  // Round 3: spaceport sites for the ship.
  nodes: Set<string>;
  // Round 3, both picked: the ship kinds that work.
  kinds: Array<{ kind: 'colony' | 'trade'; action: Action }>;
  // Round 4: the upgrades laid out.
  upgrades: Array<{ kind: SfUpgradeKind; action: Action }>;
}

export function computeSfSetupTargets(game: SfGame, acting: PlayerId, pick: SfSetupPick): SfSetupTargets {
  const sf = game.starfarers;
  const round = sf.setup?.round ?? 0;
  const out: SfSetupTargets = { round, sites: new Map(), nodes: new Set(), kinds: [], upgrades: [] };
  if (game.phase !== 'sfSetup' || !sf.setup) return out;
  if (round === 1 || round === 2) {
    for (const sys of sf.systems) {
      for (const site of sys.sites) {
        if (!site.nodeId || site.owner) continue;
        const a: Action = { type: 'sfSetup', playerId: acting, nodeId: site.nodeId };
        if (legal(game, a)) out.sites.set(site.id, a);
      }
    }
  } else if (round === 3) {
    const shipSpots = (colonyNode: string) =>
      neighbours(sf, colonyNode).filter(
        (n) =>
          legal(game, { type: 'sfSetup', playerId: acting, nodeId: colonyNode, shipNodeId: n, shipKind: 'colony' }) ||
          legal(game, { type: 'sfSetup', playerId: acting, nodeId: colonyNode, shipNodeId: n, shipKind: 'trade' }),
      );
    if (!pick.spaceport) {
      for (const sys of sf.systems) {
        for (const site of sys.sites) {
          if (site.owner === acting && !site.isSpaceport && site.nodeId && shipSpots(site.nodeId).length > 0) out.sites.set(site.id, null);
        }
      }
    } else if (!pick.ship) {
      for (const n of shipSpots(pick.spaceport)) out.nodes.add(n);
    } else {
      for (const kind of ['colony', 'trade'] as const) {
        const a: Action = { type: 'sfSetup', playerId: acting, nodeId: pick.spaceport, shipNodeId: pick.ship, shipKind: kind };
        if (legal(game, a)) out.kinds.push({ kind, action: a });
      }
    }
  } else if (round === 4) {
    for (const kind of ['booster', 'cannon', 'freightPod'] as const) {
      const a: Action = { type: 'sfSetup', playerId: acting, upgrade: kind };
      if (legal(game, a)) out.upgrades.push({ kind, action: a });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// New Encounters decisions answered on the map
// ---------------------------------------------------------------------------

export interface SfDecisionPick {
  amoeba?: SfAmoebaId;
  shipId?: string;
}

export interface SfDecisionTargets {
  sites: Map<string, Action>;
  nodes: Map<string, Action>;
  // neJump: the ships that may jump, and the one chosen.
  ships: SfShip[];
  ship: SfShip | null;
  // amoebaMove / amoebaToYou: the amoebas that may move, and the one chosen.
  amoebas: SfAmoebaId[];
  amoeba: SfAmoebaId | null;
}

const NO_DECISION: SfDecisionTargets = { sites: new Map(), nodes: new Map(), ships: [], ship: null, amoebas: [], amoeba: null };

// Where the decision at the head of `starfarers.pending` can be answered on
// the map (the engine's own target lists).
export function computeSfDecisionTargets(game: SfGame, acting: PlayerId, pick: SfDecisionPick): SfDecisionTargets {
  const sf = game.starfarers;
  const head = sf.pending?.[0];
  if (game.phase !== 'sfDecision' || !head || head.playerId !== acting) return NO_DECISION;
  const decide = (extra: Record<string, unknown>): Action => ({ type: 'sfDecide', playerId: acting, ...extra }) as Action;
  const out: SfDecisionTargets = { sites: new Map(), nodes: new Map(), ships: [], ship: null, amoebas: [], amoeba: null };
  switch (head.kind) {
    case 'neFreeShip':
      for (const n of freeSpaceportSites(sf, acting)) out.nodes.set(n, decide({ nodeId: n }));
      return out;
    case 'neJump': {
      out.ships = sf.ships.filter((s) => s.owner === acting && s.kind === head.shipKind && jumpTargets(game, s).length > 0);
      out.ship = out.ships.find((s) => s.id === pick.shipId) ?? (out.ships.length === 1 ? out.ships[0]! : null);
      if (out.ship) for (const n of jumpTargets(game, out.ship)) out.nodes.set(n, decide({ shipId: out.ship.id, nodeId: n }));
      return out;
    }
    case 'hogPodAtColony':
      for (const id of hogColonySites(sf, acting)) out.sites.set(id, decide({ siteId: id }));
      return out;
    case 'amoebaMove': {
      out.amoebas = AMOEBA_IDS.filter((id) => amoebaMoveTargets(sf, id, head.min, head.max).length > 0);
      out.amoeba = out.amoebas.find((a) => a === pick.amoeba) ?? (out.amoebas.length === 1 ? out.amoebas[0]! : null);
      if (out.amoeba) for (const n of amoebaMoveTargets(sf, out.amoeba, head.min, head.max)) out.nodes.set(n, decide({ amoeba: out.amoeba, nodeId: n }));
      return out;
    }
    case 'amoebaToYou': {
      const all = amoebaToYouTargets(sf, acting);
      out.amoebas = AMOEBA_IDS.filter((id) => all.some((t) => t.amoeba === id));
      out.amoeba = out.amoebas.find((a) => a === pick.amoeba) ?? (out.amoebas.length === 1 ? out.amoebas[0]! : null);
      for (const t of all) if (t.amoeba === out.amoeba) out.nodes.set(t.nodeId, decide({ amoeba: t.amoeba, nodeId: t.nodeId }));
      return out;
    }
    default:
      return NO_DECISION;
  }
}

export { missionShipName };
