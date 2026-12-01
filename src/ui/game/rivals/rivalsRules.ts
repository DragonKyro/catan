import type {
  GameState,
  PlayerId,
  RivalsCardRef,
  RivalsDrawStack,
  RivalsLocation,
  RivalsPrincipality,
  RivalsResource,
  RivalsSiteRef,
  RivalsSlotId,
  RivalsThemeSet,
  RivalsTradeAction,
} from '@/game/types';
import { RIVALS_RESOURCES } from '@/game/types';
import { currentPlayerId } from '@/game/helpers';
import { RIVALS_CARDS, placementOf, type RivalsCardDef } from '@/game/modules/rivals/catalogue';
import { rivalsCardCost, rivalsCenterBuildIssue, rivalsRequirementIssue } from '@/game/modules/rivals';
import { buildingsOf, locationKey, unitsOf } from '@/game/modules/rivals/core';
import { abilityRules } from '@/game/modules/rivals/sets/rulesRegistry';
import { arsonistTargets as engineArsonistTargets } from '@/game/modules/rivals/sets/eraOfTurmoil/rules';
import {
  canAffordRivals,
  cardAtLocation,
  countPrincipalityCard,
  discountResources,
  effectiveCardCost,
  hasPrincipalityCard,
  isRivalsBuilding,
  isRivalsUnit,
  isSiteLocation,
  legalLocationsForCard,
  opponentOf,
  ownCards,
  placedCardsOf,
  principalityCards,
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

// Any card location (building sites keep their `siteKey`): region
// expansion `x:row:i`, road complement `rd:i`, metropolis `m:i`, marker `k:i`.
export const locKey = (loc: RivalsLocation): string => locationKey(loc);
export const roadKey = (index: number): string => `rd:${index}`;
export const metropolisKey = (index: number): string => `m:${index}`;
export const regionExpansionKey = (row: 'top' | 'bottom', index: number): string => `x:${row}:${index}`;
export const markerKey = (index: number): string => `k:${index}`;

export function parseSiteKey(key: string): RivalsSiteRef {
  const [, i, slot] = key.split(':');
  return { settlementIndex: Number(i), slot: slot as RivalsSlotId };
}

export function parseLocKey(key: string): RivalsLocation {
  const parts = key.split(':');
  switch (parts[0]) {
    case 'x':
      return { at: 'region', row: parts[1] as 'top' | 'bottom', index: Number(parts[2]) };
    case 'rd':
      return { at: 'road', index: Number(parts[1]) };
    case 'm':
      return { at: 'metropolis', settlementIndex: Number(parts[1]) };
    case 'k':
      return { at: 'marker', index: Number(parts[1]) };
    default:
      return parseSiteKey(key);
  }
}
export function parseRegionKey(key: string): { row: 'top' | 'bottom'; index: number } {
  const [, row, i] = key.split(':');
  return { row: row as 'top' | 'bottom', index: Number(i) };
}

export function sameSite(a: RivalsSiteRef, b: RivalsSiteRef): boolean {
  return a.settlementIndex === b.settlementIndex && a.slot === b.slot;
}

export function cardAt(p: RivalsPrincipality, site: RivalsLocation): RivalsCardDef | undefined {
  const placed = cardAtLocation(p, site);
  return placed ? RIVALS_CARDS[placed.cardId] : undefined;
}

export function cardNameAt(p: RivalsPrincipality, site: RivalsLocation): string {
  return cardAt(p, site)?.name ?? 'a card';
}

// "Settlement 2, above — between Forest 4 and Gold Field 1"; for the other
// locations "Beside Hills 3 (top) — region expansion", "Road 2 (between
// settlements 1 and 2)", "City 1 — metropolis", "Marker card".
export function siteLabel(p: RivalsPrincipality, loc: RivalsLocation): string {
  if (!isSiteLocation(loc)) {
    switch (loc.at) {
      case 'region': {
        const r = (loc.row === 'top' ? p.topRegions : p.bottomRegions)[loc.index];
        return r ? `Beside ${RV_REGION_NAME[r.resource]} ${r.die} (${loc.row}) — region expansion` : 'Region expansion';
      }
      case 'road': {
        const n = p.settlements.length;
        const where = loc.index === 0 ? 'the left end' : loc.index === n ? 'the right end' : `between settlements ${loc.index} and ${loc.index + 1}`;
        return `Road at ${where} — road complement`;
      }
      case 'metropolis':
        return `City ${loc.settlementIndex + 1} — metropolis`;
      case 'marker':
        return 'Marker card (beside the principality)';
    }
  }
  const site = loc;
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

// The buildings an Arsonist of `pid` may burn (the engine's list: the
// opponent's buildings in settlements / cities without a Fire Brigade, and
// the opponent's foreign buildings in `pid`'s own, `in` = pid).
export function arsonistTargets(game: RivalsGame, pid: PlayerId): RivalsLocation[] {
  return engineArsonistTargets(game, pid);
}

// Buildings wherever they lie (Feud), as locations.
export function buildingSites(p: RivalsPrincipality): RivalsLocation[] {
  return buildingsOf(p);
}

// Your expansion cards on building sites (Relocation's "2 expansion cards").
export function placedSites(p: RivalsPrincipality): RivalsLocation[] {
  return placedCardsOf(p).map((x) => ({ settlementIndex: x.settlementIndex, slot: x.slot }));
}

// Your cards Relocation may swap: on building sites, region expansions and
// road complements (2 of one kind).
export function relocatableSites(p: RivalsPrincipality): RivalsLocation[] {
  return ownCards(p)
    .filter((x) => isSiteLocation(x.loc) || x.loc.at === 'region' || x.loc.at === 'road')
    .map((x) => x.loc);
}

// The cards `pid` may remove (Theme Games): own buildings and units in the
// own principality, and own foreign ones in the opponent's (`in` = the
// opponent). Never extraordinary sites, metropolises or marker cards.
export function removableSites(game: RivalsGame, pid: PlayerId): RivalsLocation[] {
  const removable = (def: RivalsCardDef) => isRivalsBuilding(def) || isRivalsUnit(def);
  const mine = ownCards(game.rivals.principalities[pid]!)
    .filter((x) => removable(x.def))
    .map((x) => x.loc);
  const oppId = opponentOf(game, pid);
  const foreign = principalityCards(game.rivals.principalities[oppId]!)
    .filter((x) => x.placed.owner === pid && removable(x.def))
    .map((x): RivalsLocation => ({ ...x.loc, in: oppId }));
  return [...mine, ...foreign];
}

// Your placed cards with an ability (`rivalsUseCard`) and whether it may be
// used now (null = yes, else why not).
export function usableCards(game: RivalsGame, pid: PlayerId): Array<{ location: RivalsLocation; def: RivalsCardDef; reason: string | null }> {
  const oppId = opponentOf(game, pid);
  const out: Array<{ location: RivalsLocation; def: RivalsCardDef; reason: string | null }> = [];
  const consider = (hostId: PlayerId, loc: RivalsLocation, def: RivalsCardDef) => {
    const ab = abilityRules(def.id);
    if (!ab) return;
    const placed = cardAtLocation(game.rivals.principalities[hostId]!, loc)!;
    const phases = ab.phases ?? ['main'];
    const reason = !(phases as readonly string[]).includes(game.phase)
      ? 'Not now'
      : ab.usable?.({ state: game, playerId: pid, opponentId: oppId, hostId, location: loc, placed, def }) ?? null;
    out.push({ location: loc, def, reason });
  };
  for (const x of ownCards(game.rivals.principalities[pid]!)) consider(pid, x.loc, x.def);
  for (const x of principalityCards(game.rivals.principalities[oppId]!)) {
    if (x.placed.owner === pid) consider(oppId, { ...x.loc, in: oppId }, x.def);
  }
  return out;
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
  return discountResources(p, def);
}

export function canAffordCard(p: RivalsPrincipality, def: RivalsCardDef, game?: RivalsGame, pid?: PlayerId): boolean {
  // (With the game: the sets' price changes too — Michael the Master Builder.)
  const costOf = (r?: RivalsResource) => (game && pid ? rivalsCardCost(game, pid, def, r) : effectiveCardCost(p, def, r));
  const opts = discountOptions(p, def);
  if (!opts) return canAffordRivals(p, costOf());
  return opts.some((r) => canAffordRivals(p, costOf(r)));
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
  const cost = rivalsCardCost(game, pid, def);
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
  const placement = placementOf(def);
  if (placement === 'none' || placement === 'sea') return fail('Not built from the hand');
  if (legalLocationsForCard(game, pid, def).length === 0) {
    if (def.unique && hasPrincipalityCard(p, def.id)) return fail('You already have one (1x)');
    if (def.onCard) {
      const names = def.onCard.map((id) => RIVALS_CARDS[id]?.name ?? id).join(' or ');
      return fail(`Needs a ${names} in a ${placement === 'city' ? 'city' : 'settlement or city'}`);
    }
    const host = def.foreign ? 'your opponent\u2019s ' : '';
    if (placement === 'region') {
      return fail(def.regionType ? `No free ${host}${RV_REGION_NAME[def.regionType].toLowerCase()} region for it` : `Every ${host}region already has a region expansion`);
    }
    if (placement === 'road') return fail(`No free ${host}road (without a road complement)`);
    if (placement === 'metropolis') return fail('Needs a city without a metropolis');
    if (placement === 'city') {
      return p.settlements.some((s) => s.isCity) ? fail('No free building site at a city') : fail('Needs a city');
    }
    return fail('No free building site');
  }
  if (!canAffordCard(p, def, game, pid)) return fail(`Costs ${costShort(cost)}`);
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
export function strengthUnits(p: RivalsPrincipality): RivalsLocation[] {
  return unitsOf(p, (x) => (x.def.strength ?? 0) >= 1);
}

// The ends of `pid`'s principality a road may go at now: no road there yet,
// and no set's rule against it (the Era of Explorers' harbor side).
export function openRoadSides(game: RivalsGame, pid: PlayerId): Array<'left' | 'right'> {
  const p = game.rivals.principalities[pid]!;
  return (['left', 'right'] as const).filter(
    (side) => !(side === 'left' ? p.roadLeft : p.roadRight) && !rivalsCenterBuildIssue(game, pid, { kind: 'road', side }),
  );
}

export function cardRefName(ref: RivalsCardRef): string {
  return RIVALS_CARDS[ref.cardId]?.name ?? ref.cardId;
}

export function opponent(game: GameState, pid: PlayerId): PlayerId {
  return opponentOf(game, pid);
}
