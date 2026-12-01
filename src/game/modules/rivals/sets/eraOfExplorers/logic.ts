import type { PlayerId, RivalsPrincipality, RivalsResource } from '../../../../types';
import { RIVALS_RESOURCES } from '../../../../types';
import { currentPlayerId } from '../../../../helpers';
import { RIVALS_CARDS } from '../../catalogue';
import { usedThisTurn } from '../../core';
import {
  hasPrincipalityCard,
  isRivalsUnit,
  opponentOf,
  principalityPoints,
  rivalsResourcesOf,
  storageRoom,
  type RivalsGame,
} from '../../state';
import {
  AMBASSADOR_ISLANDS,
  SEA_CARD_META,
  SHIP_COST,
  cellDistance,
  discoveredCount,
  explorersOf,
  isIsland,
  turnOf,
  type ExplorersPlayer,
} from './sea';

// The Era of Explorers' rules as questions (what may be done now, and why
// not) — shared by the engine (rules.ts), the AI and the UI, so all three
// agree. Never reads a face-down card's id: what's legal never depends on it.

export function sailPoints(p: RivalsPrincipality): number {
  return principalityPoints(p, 'sail');
}

export function cannonPoints(p: RivalsPrincipality): number {
  return principalityPoints(p, 'cannon');
}

export function explorersFor(state: RivalsGame, pid: PlayerId): ExplorersPlayer | undefined {
  return explorersOf(state.rivals.principalities[pid]);
}

export function inRange(p: RivalsPrincipality, x: ExplorersPlayer, cell: number): boolean {
  return cellDistance(x, cell) <= sailPoints(p);
}

// A built ship waiting in the harbor (not used this turn), or -1.
export function availableShip(x: ExplorersPlayer): number {
  return x.ships.findIndex((s) => s.built && s.at === null && !s.spent);
}

// A ship to build: lying on its side in the harbor (a ship lost this turn
// is still on its card and comes back at the end of the turn), or -1.
export function buildableShip(x: ExplorersPlayer): number {
  return x.ships.findIndex((s) => !s.built && s.at === null);
}

// A used ship the Navigator may send back (not a sunk one), or -1.
export function returnableShips(x: ExplorersPlayer): number[] {
  return x.ships.flatMap((s, i) => (s.built && !s.sunk && (s.at !== null || s.spent) ? [i] : []));
}

export function discoveriesLeft(x: ExplorersPlayer): number {
  const t = turnOf(x);
  return Math.max(0, 1 + t.extra - t.discoveries);
}

// Your explorer actions happen in your Action phase, with nothing pending.
export function explorerTurnIssue(state: RivalsGame, pid: PlayerId): string | null {
  if (state.phase !== 'main') return 'Use your explorer ships in your Action phase';
  if (currentPlayerId(state) !== pid) return 'Not your turn';
  if (state.rivals.pending.length > 0) return 'Answer the open decision first';
  if (!explorersFor(state, pid)) return 'You have no sea area';
  return null;
}

export function buildShipIssue(state: RivalsGame, pid: PlayerId): string | null {
  const turn = explorerTurnIssue(state, pid);
  if (turn) return turn;
  const x = explorersFor(state, pid)!;
  if (buildableShip(x) < 0) {
    return x.ships.some((s) => !s.built) ? 'Your lost ship comes back to the harbor at the end of the turn' : 'All 3 explorer ships are built';
  }
  const have = rivalsResourcesOf(state.rivals.principalities[pid]!);
  if (have.wood < 1 || have.sheep < 1) return 'An explorer ship costs 1 lumber and 1 wool';
  return null;
}

export function discoverIssue(state: RivalsGame, pid: PlayerId, cell: number): string | null {
  const turn = explorerTurnIssue(state, pid);
  if (turn) return turn;
  const p = state.rivals.principalities[pid]!;
  const x = explorersOf(p)!;
  const c = x.sea[cell];
  if (!c) return 'No such sea card';
  if (c.faceUp) return 'That sea card is already discovered';
  if (discoveriesLeft(x) <= 0) return 'You may only make 1 discovery during each of your turns';
  if (!inRange(p, x, cell)) return `Out of range: it takes ${cellDistance(x, cell)} sail points (you have ${sailPoints(p)})`;
  if (availableShip(x) < 0) return 'No explorer ship is free';
  return null;
}

// The level of the opponent's card of the same name (-1: not discovered).
export function opponentLevel(state: RivalsGame, pid: PlayerId, cardId: string): number {
  const ox = explorersFor(state, opponentOf(state, pid));
  if (!ox) return -1;
  let best = -1;
  for (const c of ox.sea) if (c.faceUp && c.cardId === cardId) best = Math.max(best, c.level);
  return best;
}

// Can this face-up card turn to its next level? Only 1 of the two players
// can bring a card of a name to level 3 (p. 9).
export function rotateIssue(state: RivalsGame, pid: PlayerId, cell: number): string | null {
  const c = explorersFor(state, pid)!.sea[cell]!;
  if (c.level >= 3) return 'The card is at level 3 already';
  if (c.level === 2 && opponentLevel(state, pid, c.cardId) >= 3) return 'Your opponent already brought their card to level 3';
  return null;
}

// The resources an island mission costs: 2 of its resource, or with the
// Landing Stage 1 of them and 1 gold.
export function missionCost(cardId: string, landingStage: boolean): Partial<Record<RivalsResource, number>> {
  const r = SEA_CARD_META[cardId]?.missionPay;
  if (!r) return {};
  return landingStage ? { [r]: 1, gold: 1 } : { [r]: 2 };
}

export function landingStageUsable(state: RivalsGame, pid: PlayerId): boolean {
  return hasPrincipalityCard(state.rivals.principalities[pid]!, 'landingStage') && usedThisTurn(state, 'landingStage') === 0;
}

export interface MissionOptions {
  landingStage?: boolean;
  // The Forgotten Tribe's extra mission (its ship is the one the discovery
  // sent home; the Tribe itself may be the destination again).
  tribeShip?: number;
}

export function missionIssue(state: RivalsGame, pid: PlayerId, cell: number, opts: MissionOptions = {}): string | null {
  // (The Forgotten Tribe's extra mission is part of answering its decision.)
  if (opts.tribeShip === undefined) {
    const turn = explorerTurnIssue(state, pid);
    if (turn) return turn;
  }
  const p = state.rivals.principalities[pid]!;
  const x = explorersOf(p);
  if (!x) return 'You have no sea area';
  const c = x.sea[cell];
  if (!c) return 'No such sea card';
  if (!c.faceUp) return 'Discover that sea card first';
  const meta = SEA_CARD_META[c.cardId]!;
  if (meta.kind === 'shipwreck') return 'Missions to the Shipwreck are not possible';
  const t = turnOf(x);
  const tribeAgain = opts.tribeShip !== undefined && c.cardId === 'islandOfTheForgottenTribe';
  if (!tribeAgain && t.found.includes(cell)) return 'Discovered this turn: missions to it from your next turn on';
  if (!tribeAgain && t.acted.includes(cell)) return 'You already performed an action with this sea card this turn';
  if (!inRange(p, x, cell)) return `Out of range: it takes ${cellDistance(x, cell)} sail points (you have ${sailPoints(p)})`;
  if (opts.tribeShip === undefined && availableShip(x) < 0) return 'No explorer ship is free';
  if (meta.kind === 'pirate') return rotateIssue(state, pid, cell);
  if (meta.missionPay) {
    const rot = rotateIssue(state, pid, cell);
    if (rot) return rot;
    if (opts.landingStage && !landingStageUsable(state, pid)) return 'Your Landing Stage is not available';
    const cost = missionCost(c.cardId, !!opts.landingStage);
    const have = rivalsResourcesOf(p);
    if (RIVALS_RESOURCES.some((r) => (cost[r] ?? 0) > have[r])) {
      return `The mission costs ${opts.landingStage ? `1 ${meta.missionPay} and 1 gold` : `2 ${meta.missionPay}`}`;
    }
  }
  // ASSUMPTION: a mission to the Forgotten Tribe (the die roll) is possible
  // at any level — at level 3, or blocked below it, only its reef and
  // event results matter.
  return null;
}

// Every sea card a mission may go to now — paying normally or with the
// Landing Stage (`opts.tribeShip`: the Forgotten Tribe's extra mission).
export function missionCells(state: RivalsGame, pid: PlayerId, opts: MissionOptions = {}): number[] {
  const x = explorersFor(state, pid);
  if (!x) return [];
  const ok = (i: number) =>
    missionIssue(state, pid, i, { ...opts, landingStage: false }) === null ||
    missionIssue(state, pid, i, { ...opts, landingStage: true }) === null;
  return x.sea.flatMap((_, i) => (ok(i) ? [i] : []));
}

export function discoverCells(state: RivalsGame, pid: PlayerId): number[] {
  const x = explorersFor(state, pid);
  if (!x) return [];
  return x.sea.flatMap((_, i) => (discoverIssue(state, pid, i) === null ? [i] : []));
}

// ---------------------------------------------------------------------------
// Pirates
// ---------------------------------------------------------------------------

// What paying a pirate off takes: Cimmarone / Haidao Chang 1 gold, Jean 2
// resources of your choice.
export function pirateDemand(cardId: string): { gold?: number; resources?: number } {
  return SEA_CARD_META[cardId]?.pirate ?? {};
}

export function canPayPirate(p: RivalsPrincipality, cardId: string): boolean {
  const d = pirateDemand(cardId);
  const have = rivalsResourcesOf(p);
  if (d.gold) return have.gold >= d.gold;
  if (d.resources) return RIVALS_RESOURCES.reduce((n, r) => n + have[r], 0) >= d.resources;
  return false;
}

export function holdsLars(p: RivalsPrincipality): boolean {
  return p.hand.some((c) => c.cardId === 'lars');
}

export function canPlayLars(p: RivalsPrincipality): boolean {
  return holdsLars(p) && cannonPoints(p) >= 1;
}

// The chance to beat a pirate of strength `s` with `c` cannons (ties are
// rolled again): P(die > s − c) / P(die ≠ s − c).
export function pirateWinChance(cannons: number, strength: number): number {
  const need = strength - cannons;
  let win = 0;
  let lose = 0;
  for (let d = 1; d <= 6; d++) {
    if (d > need) win++;
    else if (d < need) lose++;
  }
  return win + lose === 0 ? 0 : win / (win + lose);
}

// ---------------------------------------------------------------------------
// Discovery advantages (also the Ambassador's)
// ---------------------------------------------------------------------------

// Island of the Bards: the opponent's hand cards one may take (action cards and units).
export function bardsPickable(state: RivalsGame, pid: PlayerId): number[] {
  const hand = state.rivals.principalities[opponentOf(state, pid)]!.hand;
  return hand.flatMap((c, i) => {
    const def = RIVALS_CARDS[c.cardId];
    return def && (def.kind === 'action' || isRivalsUnit(def)) ? [i] : [];
  });
}

// Why an island's discovery advantage can't be used now, or null.
export function advantageIssue(state: RivalsGame, pid: PlayerId, cardId: string): string | null {
  const p = state.rivals.principalities[pid]!;
  if (cardId === 'islandOfTheBards') return bardsPickable(state, pid).length > 0 ? null : 'Your opponent holds no action card or unit';
  if (cardId === 'islandOfTheMerchants') {
    const have = rivalsResourcesOf(p);
    const any = RIVALS_RESOURCES.some((g) => have[g] > 0 && RIVALS_RESOURCES.some((r) => r !== g && storageRoom(p, r) > 0));
    return any ? null : 'You have no resource to trade (or no room for another)';
  }
  if (cardId === 'islandOfTheScholars') return state.rivals.drawStacks.some((st) => st.cards.length > 0) ? null : 'The draw stacks are empty';
  return 'No advantage to repeat';
}

// The Ambassador's islands: at level 1+ with a usable advantage.
export function ambassadorOptions(state: RivalsGame, pid: PlayerId): string[] {
  const x = explorersFor(state, pid);
  if (!x) return [];
  return AMBASSADOR_ISLANDS.filter(
    (id) => x.sea.some((c) => c.faceUp && c.cardId === id && c.level >= 1) && advantageIssue(state, pid, id) === null,
  );
}

// Broadside's targets: the opponent's islands at level 1+ (by cell), and
// whether they have a built ship.
export function broadsideTargets(state: RivalsGame, pid: PlayerId): { islands: number[]; ship: boolean } {
  const ox = explorersFor(state, opponentOf(state, pid));
  if (!ox) return { islands: [], ship: false };
  return {
    islands: ox.sea.flatMap((c, i) => (c.faceUp && isIsland(c.cardId) && c.level >= 1 ? [i] : [])),
    ship: ox.ships.some((s) => s.built),
  };
}

// Astronomer: why a second discovery can't be bought now, or null.
export function astronomerIssue(state: RivalsGame, pid: PlayerId): string | null {
  const x = explorersFor(state, pid);
  if (!x) return 'You have no sea area';
  if (usedThisTurn(state, 'astronomer') > 0) return 'Already used this turn';
  const ox = explorersFor(state, opponentOf(state, pid));
  if (discoveredCount(x) >= discoveredCount(ox)) return 'You have discovered as many sea cards as your opponent';
  if (rivalsResourcesOf(state.rivals.principalities[pid]!).gold < 1) return 'Pay 1 gold';
  return null;
}

export function shipCostWords(): string {
  return `${SHIP_COST.wood} lumber and ${SHIP_COST.sheep} wool`;
}
