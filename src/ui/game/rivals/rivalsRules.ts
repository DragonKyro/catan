import type {
  GameState,
  PlayerId,
  RivalsCardRef,
  RivalsDrawStack,
  RivalsPrincipality,
  RivalsResource,
  RivalsSiteRef,
  RivalsSlotId,
  RivalsThemeSet,
  RivalsTradeAction,
} from '@/game/types';
import { RIVALS_RESOURCES } from '@/game/types';
import { currentPlayerId } from '@/game/helpers';
import { RIVALS_CARDS, type RivalsCardDef } from '@/game/modules/rivals/catalogue';
import { rivalsRequirementIssue } from '@/game/modules/rivals';
import {
  canAffordRivals,
  countPrincipalityCard,
  effectiveCardCost,
  hasPrincipalityCard,
  isRivalsBuilding,
  isRivalsUnit,
  legalSlotsForCard,
  opponentOf,
  placedCardsOf,
  rivalsResourcesOf,
  storageRoom,
  type RivalsGame,
} from '@/game/modules/rivals/state';
import { RV_RESOURCE_NAME, RV_REGION_NAME } from './rivalsLabels';

// UI-side reads of the Rivals engine state: what the player may do now and
// with which parameters. Mirrors the engine's checks so the UI offers only
// legal choices; the engine stays the judge.

export const siteKey = (s: RivalsSiteRef): string => `s:${s.settlementIndex}:${s.slot}`;
export const regionKey = (row: 'top' | 'bottom', index: number): string => `r:${row}:${index}`;
export const nodeKey = (index: number): string => `n:${index}`;
export const roadEndKey = (side: 'left' | 'right'): string => `e:${side}`;

export function parseSiteKey(key: string): RivalsSiteRef {
  const [, i, slot] = key.split(':');
  return { settlementIndex: Number(i), slot: slot as RivalsSlotId };
}
export function parseRegionKey(key: string): { row: 'top' | 'bottom'; index: number } {
  const [, row, i] = key.split(':');
  return { row: row as 'top' | 'bottom', index: Number(i) };
}

export function sameSite(a: RivalsSiteRef, b: RivalsSiteRef): boolean {
  return a.settlementIndex === b.settlementIndex && a.slot === b.slot;
}

export function cardAt(p: RivalsPrincipality, site: RivalsSiteRef): RivalsCardDef | undefined {
  const placed = p.settlements[site.settlementIndex]?.slots[site.slot];
  return placed ? RIVALS_CARDS[placed.cardId] : undefined;
}

export function cardNameAt(p: RivalsPrincipality, site: RivalsSiteRef): string {
  return cardAt(p, site)?.name ?? 'a card';
}

// "Settlement 2, above — between Forest 4 and Gold Field 1".
export function siteLabel(p: RivalsPrincipality, site: RivalsSiteRef): string {
  const node = p.settlements[site.settlementIndex];
  const kind = node?.isCity ? 'City' : 'Settlement';
  const top = site.slot === 'above' || site.slot === 'above2';
  const regs = top ? p.topRegions : p.bottomRegions;
  const beside = [regs[site.settlementIndex], regs[site.settlementIndex + 1]]
    .filter((r) => r !== undefined)
    .map((r) => `${RV_REGION_NAME[r!.resource]} ${r!.die}`)
    .join(' / ');
  const second = site.slot === 'above2' || site.slot === 'below2' ? ' (2nd site)' : '';
  return `${kind} ${site.settlementIndex + 1}, ${top ? 'above' : 'below'}${second} — beside ${beside}`;
}

export function regionLabel(p: RivalsPrincipality, row: 'top' | 'bottom', index: number): string {
  const r = (row === 'top' ? p.topRegions : p.bottomRegions)[index];
  return r ? `${RV_REGION_NAME[r.resource]} ${r.die} (${row}, ${r.stored} stored)` : 'region';
}

export function settlementLabel(p: RivalsPrincipality, index: number): string {
  const node = p.settlements[index];
  const regs = [p.topRegions[index], p.topRegions[index + 1], p.bottomRegions[index], p.bottomRegions[index + 1]]
    .filter((r) => r !== undefined)
    .map((r) => `${RV_REGION_NAME[r!.resource]} ${r!.die}`);
  return `${node?.isCity ? 'City' : 'Settlement'} ${index + 1} (${regs.join(', ')})`;
}

// The opponent's buildings an Arsonist may burn: not in a city with a Fire Brigade.
export function arsonistTargets(opp: RivalsPrincipality): RivalsSiteRef[] {
  return placedCardsOf(opp)
    .filter((x) => {
      if (!isRivalsBuilding(x.def)) return false;
      const node = opp.settlements[x.settlementIndex]!;
      return !Object.values(node.slots).some((pl) => pl?.cardId === 'fireBrigade');
    })
    .map((x) => ({ settlementIndex: x.settlementIndex, slot: x.slot }));
}

export function buildingSites(p: RivalsPrincipality): RivalsSiteRef[] {
  return placedCardsOf(p)
    .filter((x) => isRivalsBuilding(x.def))
    .map((x) => ({ settlementIndex: x.settlementIndex, slot: x.slot }));
}

export function placedSites(p: RivalsPrincipality): RivalsSiteRef[] {
  return placedCardsOf(p).map((x) => ({ settlementIndex: x.settlementIndex, slot: x.slot }));
}

// The draw stacks a card may go under: the ones with the same back (p. 16);
// any stack when no stack has that back.
export function matchingStacks(game: RivalsGame, set: RivalsThemeSet): RivalsDrawStack[] {
  const same = game.rivals.drawStacks.filter((st) => st.set === set);
  return same.length > 0 ? same : game.rivals.drawStacks;
}

// The resource a Drill Ground / Building Crane discount may save, or null
// when no discount applies.
export function discountOptions(p: RivalsPrincipality, def: RivalsCardDef): RivalsResource[] | null {
  const total = RIVALS_RESOURCES.reduce((s, r) => s + (def.cost[r] ?? 0), 0);
  const applies =
    (def.kind === 'unitHero' && hasPrincipalityCard(p, 'drillGround')) ||
    (def.kind === 'cityBuilding' && total > 4 && hasPrincipalityCard(p, 'buildingCrane'));
  if (!applies) return null;
  return RIVALS_RESOURCES.filter((r) => (def.cost[r] ?? 0) > 0);
}

export function canAffordCard(p: RivalsPrincipality, def: RivalsCardDef): boolean {
  const opts = discountOptions(p, def);
  if (!opts) return canAffordRivals(p, effectiveCardCost(p, def));
  return opts.some((r) => canAffordRivals(p, effectiveCardCost(p, def, r)));
}

export interface PlayStatus {
  ok: boolean;
  reason: string | null;
  cost: Partial<Record<RivalsResource, number>>;
}

// May `pid` play / build this card now (from the hand, or the face-up stack)?
export function playStatus(game: RivalsGame, pid: PlayerId, cardId: string, fromFaceUp = false): PlayStatus {
  const def = RIVALS_CARDS[cardId];
  const p = game.rivals.principalities[pid]!;
  if (!def) return { ok: false, reason: 'Unknown card', cost: {} };
  const cost = def.kind === 'action' || def.kind === 'regionExpansion' ? def.cost : effectiveCardCost(p, def);
  const fail = (reason: string): PlayStatus => ({ ok: false, reason, cost });
  const preRoll = def.id === 'brigitta' || def.id === 'reiner';
  if (fromFaceUp ? !game.rivals.faceUpStack.includes(cardId) : !p.hand.some((c) => c.cardId === cardId)) {
    return fail(fromFaceUp ? 'Not in the face-up stack' : 'Not in your hand');
  }
  if (game.rivals.pending.length > 0) return fail('Wait until the open decision is answered');
  if (currentPlayerId(game) !== pid) return fail('Not your turn');
  if (game.phase === 'rollOrPlayKnight' && !preRoll) return fail('Roll the dice first');
  if (game.phase !== 'main' && game.phase !== 'rollOrPlayKnight') {
    return fail(game.phase === 'rivalsEndOfTurn' ? 'Your Action phase is over' : 'Not now');
  }
  const issue = rivalsRequirementIssue(game, pid, def);
  if (issue) return fail(issue);
  if (def.kind === 'action') return { ok: true, reason: null, cost };
  if (def.kind === 'regionExpansion') {
    const free = [...p.topRegions, ...p.bottomRegions].some((r) => r.goldCache === undefined);
    if (!free) return fail('Every region already has a Gold Cache');
    return canAffordRivals(p, def.cost) ? { ok: true, reason: null, cost } : fail(`Costs ${costShort(def.cost)}`);
  }
  if (legalSlotsForCard(p, def).length === 0) {
    if (def.unique && hasPrincipalityCard(p, def.id)) return fail('You already have one (1x)');
    if (def.id === 'townHall') return fail('Needs a Parish Hall in a city');
    if (def.kind === 'cityBuilding') {
      return p.settlements.some((s) => s.isCity) ? fail('No free building site at a city') : fail('Needs a city');
    }
    return fail('No free building site');
  }
  if (!canAffordCard(p, def)) return fail(`Costs ${costShort(cost)}`);
  return { ok: true, reason: null, cost };
}

function costShort(cost: Partial<Record<RivalsResource, number>>): string {
  const parts = RIVALS_RESOURCES.filter((r) => (cost[r] ?? 0) > 0).map(
    (r) => `${cost[r]} ${RV_RESOURCE_NAME[r].toLowerCase()}`,
  );
  return parts.length > 0 ? parts.join(', ') : 'nothing';
}

// A way to pay for a trade: 3:1 with the supply, 2:1 with a trade ship,
// 2 from a region beside a Large Trade Ship, or a Mint's 1 gold.
export interface TradeOffer {
  key: string;
  mode: RivalsTradeAction['mode'];
  give: RivalsResource;
  pay: number;
  label: string;
  settlementIndex?: number;
  slot?: RivalsSlotId;
  regionSide?: 'left' | 'right';
}

export function tradeOffers(game: RivalsGame, pid: PlayerId): TradeOffer[] {
  const p = game.rivals.principalities[pid]!;
  const have = rivalsResourcesOf(p);
  const out: TradeOffer[] = [];
  for (const r of RIVALS_RESOURCES) {
    if (have[r] >= 3) {
      out.push({ key: `3:${r}`, mode: 'bank3to1', give: r, pay: 3, label: `3 ${RV_RESOURCE_NAME[r].toLowerCase()} (3:1)` });
    }
  }
  const shipRes = new Set(placedCardsOf(p).map((x) => x.def.tradeShipResource).filter((r): r is RivalsResource => !!r));
  for (const r of RIVALS_RESOURCES) {
    if (shipRes.has(r) && have[r] >= 2) {
      out.push({
        key: `ship:${r}`,
        mode: 'ship2to1',
        give: r,
        pay: 2,
        label: `2 ${RV_RESOURCE_NAME[r].toLowerCase()} (${RV_RESOURCE_NAME[r]} ship, 2:1)`,
      });
    }
  }
  for (const x of placedCardsOf(p)) {
    if (x.def.id !== 'largeTradeShip') continue;
    const top = x.slot === 'above' || x.slot === 'above2';
    const regs = top ? p.topRegions : p.bottomRegions;
    (['left', 'right'] as const).forEach((side) => {
      const reg = regs[side === 'left' ? x.settlementIndex : x.settlementIndex + 1];
      if (!reg || reg.stored < 2) return;
      out.push({
        key: `large:${x.settlementIndex}:${x.slot}:${side}`,
        mode: 'largeShip2to1',
        give: reg.resource,
        pay: 2,
        label: `2 ${RV_RESOURCE_NAME[reg.resource].toLowerCase()} from ${RV_REGION_NAME[reg.resource]} ${reg.die} (Large Trade Ship, ${side})`,
        settlementIndex: x.settlementIndex,
        slot: x.slot,
        regionSide: side,
      });
    });
  }
  const mintsLeft = countPrincipalityCard(p, 'mint') - game.rivals.mintsUsedThisTurn;
  if (mintsLeft > 0 && have.gold >= 1) {
    out.push({
      key: 'mint',
      mode: 'mint1to1',
      give: 'gold',
      pay: 1,
      label: `1 gold (Mint, ${mintsLeft} use${mintsLeft === 1 ? '' : 's'} left this turn)`,
    });
  }
  return out;
}

// What a trade could bring in: any other resource with room to store it.
export function receivableFor(p: RivalsPrincipality, give: RivalsResource): RivalsResource[] {
  return RIVALS_RESOURCES.filter((r) => r !== give && storageRoom(p, r) > 0);
}

export function roomOf(p: RivalsPrincipality): Record<RivalsResource, number> {
  return Object.fromEntries(RIVALS_RESOURCES.map((r) => [r, storageRoom(p, r)])) as Record<RivalsResource, number>;
}

// Units with strength an Archer could hit, for the play prompt's preview.
export function strengthUnits(p: RivalsPrincipality): RivalsSiteRef[] {
  return placedCardsOf(p)
    .filter((x) => isRivalsUnit(x.def) && (x.def.strength ?? 0) >= 1)
    .map((x) => ({ settlementIndex: x.settlementIndex, slot: x.slot }));
}

export function cardRefName(ref: RivalsCardRef): string {
  return RIVALS_CARDS[ref.cardId]?.name ?? ref.cardId;
}

export function opponent(game: GameState, pid: PlayerId): PlayerId {
  return opponentOf(game, pid);
}
