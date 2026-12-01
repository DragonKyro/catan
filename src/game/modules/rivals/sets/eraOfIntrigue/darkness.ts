import type {
  PlayerId,
  RivalsCardRef,
  RivalsLocation,
  RivalsLogEvent,
  RivalsPending,
  RivalsPlacedCard,
  RivalsPrincipality,
  RivalsRegion,
  RivalsResource,
  RivalsThemeSet,
} from '../../../../types';
import { RIVALS_CARDS, type RivalsCardDef } from '../../catalogue';
import { enqueue } from '../../core';
import {
  cardAtLocation,
  gainRivalsResource,
  handLimit,
  hasPrincipalityCard,
  isSiteLocation,
  opponentOf,
  patchPrincipality,
  patchRivals,
  refreshRivalsAdvantages,
  type RivalsGame,
} from '../../state';
import { rivalsFlowHooks } from '../rulesRegistry';

// Helpers shared by the three Age of Darkness Theme Sets (The Era of
// Intrigue, The Era of Merchant Princes, The Era of Barbarians): their
// shared state slots, moving a placed card from one principality to another
// (Missionary, Marie, Wolfgang), drawing / choosing cards from the draw
// stacks, rotating cards with levels, region payments and the Pilgrimage
// Site. Pure and deterministic like the rest of the engine.

// ---------------------------------------------------------------------------
// The sets' own state (`rivals.ext[set]`)
// ---------------------------------------------------------------------------

export function extOf<T extends object>(state: RivalsGame, set: RivalsThemeSet): Partial<T> {
  return (state.rivals.ext?.[set] as Partial<T> | undefined) ?? {};
}

export function patchExt<T extends object>(state: RivalsGame, set: RivalsThemeSet, fn: (prev: Partial<T>) => Partial<T>): RivalsGame {
  return patchRivals(state, (r) => ({ ...r, ext: { ...r.ext, [set]: fn((r.ext?.[set] as Partial<T> | undefined) ?? {}) } }));
}

// ---------------------------------------------------------------------------
// Cards
// ---------------------------------------------------------------------------

export const prin = (state: RivalsGame, pid: PlayerId): RivalsPrincipality => state.rivals.principalities[pid]!;

export function hasCity(p: RivalsPrincipality): boolean {
  return p.settlements.some((s) => s.isCity);
}

// Ships: trade ships and the other "Unit - Ship" cards (Pirate Ship, Caravel).
// ASSUMPTION: the books' ships are exactly these (the Ship Builder's discount
// and the Caravel's doubling read this).
export const OTHER_SHIPS: readonly string[] = ['pirateShip', 'caravel'];
export function isShip(def: RivalsCardDef): boolean {
  return def.kind === 'unitTradeShip' || OTHER_SHIPS.includes(def.id);
}

// The heroines (Red Light Tavern: removed once its host has 3). ASSUMPTION:
// Inga, Siglind and Judith, plus — in the Duel — Irmgard and Marie (the
// book's list); other sets' heroines aren't named there.
export const HEROINES: readonly string[] = ['inga', 'siglind', 'judith', 'irmgard', 'marie'];

// A card's level (rotation), 1-based; the level the book calls "0" (the
// upright card, no symbols) is our level 1 for the Residences, the Abbey
// Brewery, the Border Fortress and the Triumph Card.
export function levelOf(placed: RivalsPlacedCard, def: RivalsCardDef | undefined = RIVALS_CARDS[placed.cardId]): number {
  return placed.level ?? def?.levels?.start ?? 1;
}

// Set the level of the card at `loc` of `pid`'s principality.
export function setLevelAt(state: RivalsGame, pid: PlayerId, loc: RivalsLocation, level: number): RivalsGame {
  const next = patchPrincipality(state, pid, (p) => {
    const placed = cardAtLocation(p, loc);
    if (!placed) throw new Error('No card there');
    return putCard(p, loc, { ...placed, level }, true);
  });
  return refreshRivalsAdvantages(next);
}

// Take the card at `loc` out of `hostId`'s principality without sending it
// anywhere (a card underneath stays); the sets' `afterCardLost` hooks run
// (Irmgard). Returns the card itself.
export function liftCard(state: RivalsGame, hostId: PlayerId, loc: RivalsLocation, byOpponentOrEvent: boolean): [RivalsGame, RivalsPlacedCard] {
  const p = prin(state, hostId);
  const placed = cardAtLocation(p, loc);
  if (!placed) throw new Error('No card there');
  let next = patchPrincipality(state, hostId, (pr) => withoutCard(pr, loc, placed));
  next = refreshRivalsAdvantages(next);
  const ownerId = placed.owner ?? hostId;
  for (const h of rivalsFlowHooks('afterCardLost')) next = h(next, ownerId, placed, byOpponentOrEvent);
  const { underneath: _u, underneathSet: _us, ...card } = placed;
  return [next, card];
}

function withoutCard(p: RivalsPrincipality, loc: RivalsLocation, placed: RivalsPlacedCard): RivalsPrincipality {
  if (isSiteLocation(loc)) {
    return {
      ...p,
      settlements: p.settlements.map((s, i) => {
        if (i !== loc.settlementIndex) return s;
        const slots = { ...s.slots };
        if (placed.underneath) slots[loc.slot] = { cardId: placed.underneath, set: placed.underneathSet ?? 'basic' };
        else delete slots[loc.slot];
        return { ...s, slots };
      }),
    };
  }
  switch (loc.at) {
    case 'region': {
      const drop = (regs: RivalsRegion[]) =>
        regs.map((reg, i) => {
          if (i !== loc.index) return reg;
          const { expansion: _gone, ...rest } = reg;
          return rest;
        });
      return loc.row === 'top' ? { ...p, topRegions: drop(p.topRegions) } : { ...p, bottomRegions: drop(p.bottomRegions) };
    }
    case 'road': {
      const roadCards = { ...p.roadCards };
      delete roadCards[loc.index];
      return { ...p, roadCards };
    }
    default:
      throw new Error('That card is never removed');
  }
}

// Put `placed` at `loc` (a building site — on top of the card there for an
// `onCard` card —, a region expansion, a road complement, a marker card).
// `replace` = overwrite the card there (a level change).
export function putCard(p: RivalsPrincipality, loc: RivalsLocation, placed: RivalsPlacedCard, replace = false): RivalsPrincipality {
  if (isSiteLocation(loc)) {
    return {
      ...p,
      settlements: p.settlements.map((s, i) => {
        if (i !== loc.settlementIndex) return s;
        const prev = s.slots[loc.slot];
        const def = RIVALS_CARDS[placed.cardId];
        const under =
          !replace && def?.onCard && prev ? { underneath: prev.cardId, ...(prev.set !== 'basic' ? { underneathSet: prev.set } : {}) } : {};
        return { ...s, slots: { ...s.slots, [loc.slot]: { ...placed, ...under } } };
      }),
    };
  }
  switch (loc.at) {
    case 'region': {
      const put = (regs: RivalsRegion[]) => regs.map((reg, i) => (i === loc.index ? { ...reg, expansion: placed } : reg));
      return loc.row === 'top' ? { ...p, topRegions: put(p.topRegions) } : { ...p, bottomRegions: put(p.bottomRegions) };
    }
    case 'road':
      return { ...p, roadCards: { ...p.roadCards, [loc.index]: placed } };
    case 'metropolis':
      return { ...p, settlements: p.settlements.map((s, i) => (i === loc.settlementIndex ? { ...s, metropolis: placed } : s)) };
    case 'marker': {
      const markers = [...(p.markers ?? [])];
      if (replace && markers[loc.index]) markers[loc.index] = { ...markers[loc.index]!, card: placed };
      else markers.push({ card: placed });
      return { ...p, markers };
    }
  }
}

// ---------------------------------------------------------------------------
// Regions
// ---------------------------------------------------------------------------

export function regionAt(p: RivalsPrincipality, row: 'top' | 'bottom', index: number): RivalsRegion | undefined {
  return (row === 'top' ? p.topRegions : p.bottomRegions)[index];
}

// Change what one region stores (clamped to 0..3).
export function addToRegion(p: RivalsPrincipality, row: 'top' | 'bottom', index: number, delta: number): RivalsPrincipality {
  const upd = (regs: RivalsRegion[]) => regs.map((reg, i) => (i === index ? { ...reg, stored: Math.max(0, Math.min(3, reg.stored + delta)) } : reg));
  return row === 'top' ? { ...p, topRegions: upd(p.topRegions) } : { ...p, bottomRegions: upd(p.bottomRegions) };
}

// Pay `n` from one region (throws when it holds less).
export function payFromRegion(state: RivalsGame, pid: PlayerId, row: 'top' | 'bottom', index: number, n: number): RivalsGame {
  const reg = regionAt(prin(state, pid), row, index);
  if (!reg || reg.stored < n) throw new Error(`That region holds fewer than ${n}`);
  return patchPrincipality(state, pid, (p) => addToRegion(p, row, index, -n));
}

export function gain(state: RivalsGame, pid: PlayerId, r: RivalsResource, n: number): [RivalsGame, number] {
  if (n <= 0) return [state, 0];
  let got = 0;
  const next = patchPrincipality(state, pid, (p) => {
    const [after, g] = gainRivalsResource(p, r, n);
    got = g;
    return after;
  });
  return [next, got];
}

// ---------------------------------------------------------------------------
// Hand cards and the draw stacks
// ---------------------------------------------------------------------------

// Draw the top card of a stack into the hand (usable at once).
export function drawTop(state: RivalsGame, pid: PlayerId, stackId: string): RivalsGame {
  const st = state.rivals.drawStacks.find((x) => x.id === stackId);
  if (!st || st.cards.length === 0) throw new Error('That draw stack is empty');
  const card: RivalsCardRef = { cardId: st.cards[0]!, set: st.set };
  const next = patchRivals(state, (r) => ({ ...r, drawStacks: r.drawStacks.map((x) => (x.id === stackId ? { ...x, cards: x.cards.slice(1) } : x)) }));
  return patchPrincipality(next, pid, (p) => ({ ...p, hand: [...p.hand, card] }));
}

// Take the cards at `indices` of a stack into the hand (usable at once).
export function takeFromStack(state: RivalsGame, pid: PlayerId, stackId: string, indices: readonly number[]): RivalsGame {
  const st = state.rivals.drawStacks.find((x) => x.id === stackId);
  if (!st) throw new Error('No such draw stack');
  if (!indices.every((i, k) => i >= 0 && i < st.cards.length && indices.indexOf(i) === k)) throw new Error('Pick cards from that stack');
  const cards: RivalsCardRef[] = indices.map((i) => ({ cardId: st.cards[i]!, set: st.set }));
  const next = patchRivals(state, (r) => ({
    ...r,
    drawStacks: r.drawStacks.map((x) => (x.id === stackId ? { ...x, cards: x.cards.filter((_, i) => !indices.includes(i)) } : x)),
  }));
  return patchPrincipality(next, pid, (p) => ({ ...p, hand: [...p.hand, ...cards] }));
}

export function cardsInStacks(state: RivalsGame): number {
  return state.rivals.drawStacks.reduce((n, st) => n + st.cards.length, 0);
}

// The draw stacks a hand card may go under: those with its back (any stack
// when none has it).
export function stacksFor(state: RivalsGame, set: RivalsThemeSet): string[] {
  const same = state.rivals.drawStacks.filter((st) => st.set === set).map((st) => st.id);
  return same.length > 0 ? same : state.rivals.drawStacks.map((st) => st.id);
}

// A player lost `count` hand cards to the opponent or an event: every set's
// `afterHandLoss` hook (the Pilgrimage Site).
export function handLost(state: RivalsGame, pid: PlayerId, count: number, events: RivalsLogEvent[]): RivalsGame {
  if (count <= 0) return state;
  let next = state;
  for (const h of rivalsFlowHooks('afterHandLoss')) next = h(next, pid, count, events);
  return next;
}

// The Pilgrimage Site: draw back up to the hand limit at once, from the
// draw stacks of your choice (after the decisions already queued — "hold off
// until your opponent has discarded").
export function pilgrimageRefill(state: RivalsGame, pid: PlayerId): RivalsGame {
  const p = prin(state, pid);
  if (!hasPrincipalityCard(p, 'pilgrimageSite')) return state;
  const count = Math.min(handLimit(p) - p.hand.length, cardsInStacks(state));
  if (count <= 0) return state;
  const already = state.rivals.pending.some((d) => d.kind === 'set' && d.handler === 'eraOfIntrigue.draw' && d.playerId === pid && d.cardId === 'pilgrimageSite');
  if (already) return state;
  return enqueue(state, [drawDecision(pid, count, 'pilgrimageSite')]);
}

// "Draw N cards from the draw stacks of your choice" (top cards).
export function drawDecision(pid: PlayerId, count: number, cardId: string): RivalsPending {
  return { kind: 'set', playerId: pid, handler: 'eraOfIntrigue.draw', cardId, data: { count } };
}

// "Choose 1 draw stack, then select up to `max` cards from it" (the player
// looks through the stack once it's chosen). `exclude`: stacks not allowed;
// `next`: players who choose after this one (a different stack each).
export interface ChooseStackData {
  max: number;
  min: number;
  exclude?: string[];
  next?: Array<{ playerId: PlayerId; max: number; min: number }>;
}

export function chooseStackDecision(pid: PlayerId, cardId: string, data: ChooseStackData): RivalsPending {
  return { kind: 'set', playerId: pid, handler: 'eraOfIntrigue.chooseStack', cardId, data };
}

export interface PickFromStackData extends ChooseStackData {
  stackId: string;
}

export function opponent(state: RivalsGame, pid: PlayerId): PlayerId {
  return opponentOf(state, pid);
}

// ---------------------------------------------------------------------------
// The Master Merchants' Alliance (Era of Merchant Princes): the opponent of
// whoever traded 2 or 3 resources of one type for 1 different resource gets
// 1 of the type paid. Called by the shared trade hook and by the Age of
// Darkness sets' own trades.
// ---------------------------------------------------------------------------

export function masterMerchantsAlliance(state: RivalsGame, traderId: PlayerId, give: RivalsResource, n: number, events: RivalsLogEvent[]): RivalsGame {
  if (n < 2 || n > 3) return state;
  const oppId = opponentOf(state, traderId);
  if (countAlliance(prin(state, oppId)) <= 0) return state;
  const [next, got] = gain(state, oppId, give, 1);
  if (got > 0) events.push({ kind: 'choice', playerId: oppId, text: `Master Merchants' Alliance: took ${got} ${give}` });
  return next;
}

function countAlliance(p: RivalsPrincipality): number {
  let n = 0;
  for (const s of p.settlements) for (const c of Object.values(s.slots)) if (c?.cardId === 'masterMerchantsAlliance' && c.owner === undefined) n++;
  return n;
}
