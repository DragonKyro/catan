import type {
  PlayerId,
  RivalsEventDieFace,
  RivalsLocation,
  RivalsLogEvent,
  RivalsPending,
  RivalsPrincipality,
  RivalsRegion,
  RivalsResource,
} from '../../../../types';
import { RIVALS_RESOURCES } from '../../../../types';
import { currentPlayerId } from '../../../../helpers';
import { calculateVictoryPoints } from '../../../../scoring/points';
import { RIVALS_CARDS, RIVALS_EVENT_DIE_LABEL, type RivalsCardDef } from '../../catalogue';
import {
  buildingsOf,
  compact,
  enqueue,
  eventImmunityDecision,
  gainEach,
  holds,
  inTurnOrder,
  markUsedThisTurn,
  namesOf,
  popDecision,
  sendPlacedCardAway,
  transfer,
  usedThisTurn,
  withoutCardAt,
} from '../../core';
import { continueRivalsRoll, resolveRivalsEventSymbol, rivalsCardBrigandAttack } from '../../index';
import {
  brigandAttackOn,
  brigandCounted,
  builtRoadPositions,
  cardAtLocation,
  gainRivalsResource,
  hasPrincipalityCard,
  isRivalsUnit,
  isSiteLocation,
  opponentOf,
  ownCards,
  patchPrincipality,
  patchRivals,
  payRivalsResources,
  principalityCards,
  refreshRivalsAdvantages,
  rivalsResourcesOf,
  sameLocation,
  storageRoom,
  totalRivalsResources,
  type RivalsGame,
} from '../../state';
import { eventRules, rivalsFlowHooks } from '../rulesRegistry';
import type { RivalsSetRules } from '../rulesTypes';
import { buildCityFor, dataOf, EVENT_DIE_CHOICES, upgradableSettlements } from '../eraOfSages/rules';
import { ARTWORKS, STAR_COSTS } from './cards';
import { addStars, hasPublicFeeling, payStars, starRoom, starWord, starsOf } from './stars';

// The Era of Prosperity's card effects, events and decisions (Age of
// Enlightenment pp. 11-12, 20-23). Stars live on the Public Feeling card
// (stars.ts); star prices are paid through the `cardCost` hook (with the
// play, before any defence) and checked by each card's requirement.

// ---------------------------------------------------------------------------
// Shared state (`rivals.ext.eraOfProsperity`)
// ---------------------------------------------------------------------------

interface ProsperityExt {
  // Mercenaries: asked for the Brigand Attack being resolved; paid 1 star to keep all.
  mercenariesAsked?: PlayerId[];
  keepAll?: PlayerId[];
  // Monument to the Prince: the builder waiting for the opponent's 2 units.
  monument?: { builder: PlayerId };
}

function ext(state: RivalsGame): ProsperityExt {
  return (state.rivals.ext?.eraOfProsperity as ProsperityExt | undefined) ?? {};
}

function patchExt(state: RivalsGame, fn: (e: ProsperityExt) => ProsperityExt): RivalsGame {
  return patchRivals(state, (r) => ({ ...r, ext: { ...r.ext, eraOfProsperity: fn((r.ext?.eraOfProsperity as ProsperityExt | undefined) ?? {}) } }));
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const prin = (state: RivalsGame, pid: PlayerId) => state.rivals.principalities[pid]!;

function log(events: RivalsLogEvent[], pid: PlayerId, text: string): void {
  events.push({ kind: 'choice', playerId: pid, text });
}

function starIssue(state: RivalsGame, pid: PlayerId, n: number): string | null {
  const p = prin(state, pid);
  if (!hasPublicFeeling(p)) return 'Requires your Public Feeling card';
  return starsOf(p) >= n ? null : `Needs ${starWord(n)} on your Public Feeling`;
}

function gainStars(state: RivalsGame, pid: PlayerId, n: number, events: RivalsLogEvent[], why: string): RivalsGame {
  const [next, got] = addStars(state, pid, n);
  if (n > 0) log(events, pid, `${why}: +${starWord(got)}${got < n ? ` (${n - got} forfeited: no room)` : ''}`);
  return next;
}

function key(cardId: string, pid: PlayerId): string {
  return `${cardId}#${pid}`;
}

const isArtwork = (id: string) => ARTWORKS[id] !== undefined;

// A printed requirement ("Requires: …") on a card (City Palace may not take those action cards).
export function hasPrintedRequirement(def: RivalsCardDef): boolean {
  return (
    !!def.requiresBuilding ||
    !!def.requiresStrengthAdvantage ||
    !!def.requiresCommerceOrCity ||
    !!def.requiresProgressPoints ||
    !!def.requiresHero ||
    /\brequires?\b/i.test(def.text)
  );
}

// City Palace: action cards without a requirement, and units.
export function cityPalaceCards(state: RivalsGame): number[] {
  return state.rivals.discardPile
    .map((c, i) => ({ def: RIVALS_CARDS[c.cardId], i }))
    .filter(({ def }) => !!def && ((def.kind === 'action' && !hasPrintedRequirement(def)) || isRivalsUnit(def)))
    .map(({ i }) => i);
}

export function artworksInDiscard(state: RivalsGame): number[] {
  return state.rivals.discardPile.map((c, i) => (isArtwork(c.cardId) ? i : -1)).filter((i) => i >= 0);
}

// Take discard pile card `i` into a hand (the rest keep their order).
function fromDiscard(state: RivalsGame, pid: PlayerId, i: number): RivalsGame {
  const card = state.rivals.discardPile[i]!;
  const next = patchRivals(state, (r) => ({ ...r, discardPile: r.discardPile.filter((_, k) => k !== i) }));
  return patchPrincipality(next, pid, (pr) => ({ ...pr, hand: [...pr.hand, { cardId: card.cardId, set: card.set }] }));
}

// The Thieves' Hideout in `host`'s principality (a foreign card), if any.
export function thievesIn(state: RivalsGame, host: PlayerId): RivalsLocation | null {
  const x = principalityCards(prin(state, host)).find((c) => c.foreign && c.def.id === 'thievesHideout');
  return x ? x.loc : null;
}

// Regions of `host` the Thieves may move to: free (no region expansion),
// holding at least 1 resource, not the one it's at.
export function thievesTargets(state: RivalsGame, host: PlayerId): Array<{ row: 'top' | 'bottom'; index: number }> {
  const p = prin(state, host);
  const at = thievesIn(state, host);
  const out: Array<{ row: 'top' | 'bottom'; index: number }> = [];
  const scan = (row: 'top' | 'bottom', regs: RivalsRegion[]) =>
    regs.forEach((r, index) => {
      if (r.expansion || r.stored < 1) return;
      if (at && !isSiteLocation(at) && at.at === 'region' && at.row === row && at.index === index) return;
      out.push({ row, index });
    });
  scan('top', p.topRegions);
  scan('bottom', p.bottomRegions);
  return out;
}

// Your free roads (no road complement) a road complement may move to.
export function freeRoads(p: RivalsPrincipality): number[] {
  return builtRoadPositions(p).filter((i) => !p.roadCards?.[i]);
}

function regionAt(p: RivalsPrincipality, row: 'top' | 'bottom', index: number): RivalsRegion | undefined {
  return (row === 'top' ? p.topRegions : p.bottomRegions)[index];
}

function withRegionStored(p: RivalsPrincipality, row: 'top' | 'bottom', index: number, stored: number): RivalsPrincipality {
  const upd = (regs: RivalsRegion[]) => regs.map((r, i) => (i === index ? { ...r, stored } : r));
  return row === 'top' ? { ...p, topRegions: upd(p.topRegions) } : { ...p, bottomRegions: upd(p.bottomRegions) };
}

// Traveling Theater: free roads to move to, each with a region beside it that holds a resource.
export function theaterMoves(p: RivalsPrincipality, from: number): Array<{ road: number; row: 'top' | 'bottom' }> {
  const out: Array<{ road: number; row: 'top' | 'bottom' }> = [];
  for (const road of freeRoads(p)) {
    if (road === from) continue;
    for (const row of ['top', 'bottom'] as const) {
      if ((regionAt(p, row, road)?.stored ?? 0) > 0) out.push({ road, row });
    }
  }
  return out;
}

// Monument to the Prince: units the opponent may name (Prince / Princess never go to a hand).
export function monumentUnits(p: RivalsPrincipality): RivalsLocation[] {
  return ownCards(p)
    .filter((x) => isRivalsUnit(x.def) && x.def.id !== 'prince' && x.def.id !== 'princess')
    .map((x) => x.loc);
}

// A placed unit into a hand (Monument to the Prince).
function unitToHand(state: RivalsGame, fromId: PlayerId, loc: RivalsLocation, toId: PlayerId, events: RivalsLogEvent[]): RivalsGame {
  const placed = cardAtLocation(prin(state, fromId), loc);
  if (!placed) throw new Error('No card there');
  let next = patchPrincipality(state, fromId, (pr) => withoutCardAt(pr, loc, placed));
  next = patchPrincipality(next, toId, (pr) => ({ ...pr, hand: [...pr.hand, { cardId: placed.cardId, set: placed.set }] }));
  next = refreshRivalsAdvantages(next);
  for (const h of rivalsFlowHooks('afterCardLost')) next = h(next, fromId, placed, true);
  log(events, toId, `took ${RIVALS_CARDS[placed.cardId]?.name ?? placed.cardId} into their hand (Monument to the Prince)`);
  return next;
}

// Insurrection for one player: their buildings that cost 2+ resources.
export function insurrectionOptions(p: RivalsPrincipality): RivalsLocation[] {
  return buildingsOf(p).filter((loc) => {
    const placed = cardAtLocation(p, loc);
    const def = placed ? RIVALS_CARDS[placed.cardId] : undefined;
    return !!def && Object.values(def.cost).reduce((a, b) => a + (b ?? 0), 0) >= 2;
  });
}

function insurrectionDecision(state: RivalsGame, pid: PlayerId): RivalsPending | null {
  const options = insurrectionOptions(prin(state, pid));
  if (options.length === 0) return null;
  return { kind: 'loseCard', playerId: pid, reason: 'card', cardId: 'insurrection', options };
}

// The stars the event die's Trade / Celebration bring (Village School, Builders' Hut).
function eventStars(state: RivalsGame, face: RivalsEventDieFace | null, events: RivalsLogEvent[]): RivalsGame {
  let next = state;
  for (const pid of next.playerOrder) {
    const p = prin(next, pid);
    if (face === 'trade' && hasPrincipalityCard(p, 'villageSchool')) next = gainStars(next, pid, 1, events, 'Village School (Trade)');
    if (face === 'celebration' && hasPrincipalityCard(p, 'buildersHut')) next = gainStars(next, pid, 1, events, 'Builders’ Hut (Celebration)');
  }
  return next;
}

// The Aqueduct: fields / pasture regions beside its city produce 1 more.
function aqueductProduction(state: RivalsGame, die: number): RivalsGame {
  let next = state;
  for (const pid of next.playerOrder) {
    const x = ownCards(prin(next, pid)).find((c) => c.def.id === 'aqueduct' && isSiteLocation(c.loc));
    if (!x || !isSiteLocation(x.loc)) continue;
    const i = x.loc.settlementIndex;
    next = patchPrincipality(next, pid, (pr) => {
      let out = pr;
      for (const row of ['top', 'bottom'] as const) {
        for (const k of [i, i + 1]) {
          const reg = regionAt(out, row, k);
          if (!reg || reg.die !== die || (reg.resource !== 'wheat' && reg.resource !== 'sheep') || reg.stored >= 3) continue;
          out = withRegionStored(out, row, k, reg.stored + 1);
        }
      }
      return out;
    });
  }
  return next;
}

// Mercenaries: what the Brigand Attack leaves when 1 gold and 1 wool are kept.
function mercenariesKeep(before: RivalsPrincipality, after: RivalsPrincipality): RivalsPrincipality {
  let out = after;
  for (const res of ['gold', 'sheep'] as const) {
    for (const row of ['top', 'bottom'] as const) {
      const regs = row === 'top' ? before.topRegions : before.bottomRegions;
      const k = regs.findIndex((r, i) => r.resource === res && r.stored > (regionAt(out, row, i)?.stored ?? 0));
      if (k < 0) continue;
      out = withRegionStored(out, row, k, regionAt(out, row, k)!.stored + 1);
      break;
    }
  }
  return out;
}

function hasMercenaries(p: RivalsPrincipality): boolean {
  return ownCards(p).some((x) => x.def.id === 'mercenaries');
}

// Mercenaries: a star would save more than the 1 gold and 1 wool they keep.
function mercenariesWorthAsking(state: RivalsGame, pid: PlayerId): boolean {
  const p = prin(state, pid);
  if (!hasMercenaries(p) || starsOf(p) < 1 || brigandCounted(p) <= 7) return false;
  const [after] = brigandAttackOn(p);
  const kept = mercenariesKeep(p, after);
  const left = (q: RivalsPrincipality) => rivalsResourcesOf(q).gold + rivalsResourcesOf(q).sheep;
  return left(kept) < left(p);
}

function mercenariesDecision(state: RivalsGame): RivalsPending | null {
  if (state.rivals.eventDie !== 'brigand') return null;
  const asked = ext(state).mercenariesAsked ?? [];
  for (const pid of inTurnOrder(state)) {
    if (asked.includes(pid) || !mercenariesWorthAsking(state, pid)) continue;
    return { kind: 'set', playerId: pid, handler: 'eraOfProsperity.mercenaries', cardId: 'mercenaries' };
  }
  return null;
}

// Public Feeling: escape Riots / Insurrection for 1 star (when it would hit).
function publicFeelingDecision(state: RivalsGame, pid: PlayerId, eventId: string): RivalsPending | null {
  if (eventId !== 'riots' && eventId !== 'insurrection') return null;
  if (starsOf(prin(state, pid)) < 1) return null;
  const hit = eventId === 'insurrection' ? insurrectionDecision(state, pid) : eventRules(eventId)?.decisionFor?.(state, pid) ?? null;
  if (!hit) return null;
  return { kind: 'set', playerId: pid, handler: 'eraOfProsperity.publicFeeling', cardId: 'publicFeeling', data: { event: eventId } };
}

// Bera: what each choice would get. Stars: up to 2 (as many as they have and
// you can hold). Resources: 1 per VP they're ahead, up to 3.
export function beraOptions(state: RivalsGame, pid: PlayerId): { stars: number; resources: number } {
  const opp = opponentOf(state, pid);
  const stars = Math.min(2, starsOf(prin(state, opp)), starRoom(prin(state, pid)));
  const lead = calculateVictoryPoints(state, opp, true) - calculateVictoryPoints(state, pid, true);
  const resources = lead > 0 ? Math.min(3, lead, totalRivalsResources(prin(state, opp))) : 0;
  return { stars, resources };
}

function useOf(action: { use?: boolean }): boolean {
  return !!action.use;
}

export const ERA_OF_PROSPERITY_RULES: RivalsSetRules = {
  set: 'eraOfProsperity',
  actions: {
    ...Object.fromEntries(
      Object.keys(ARTWORKS).map((id) => [
        id,
        {
          requirement: (state: RivalsGame, pid: PlayerId) => {
            const issue = starIssue(state, pid, 0);
            if (issue) return issue;
            return starRoom(prin(state, pid)) > 0 ? null : 'Your Public Feeling has no room for a star';
          },
          play: ({ state, playerId, events }: { state: RivalsGame; playerId: PlayerId; events: RivalsLogEvent[] }) => {
            const bonus = hasPrincipalityCard(prin(state, playerId), ARTWORKS[id]!) ? 1 : 0;
            return gainStars(state, playerId, 1 + bonus, events, RIVALS_CARDS[id]!.name);
          },
        },
      ]),
    ),
    bera: {
      requirement: (state, pid) => {
        if (!hasPublicFeeling(prin(state, pid))) return 'Requires Public Feeling';
        const opp = opponentOf(state, pid);
        const theirStars = starsOf(prin(state, opp));
        if (theirStars === 0 && totalRivalsResources(prin(state, opp)) === 0) return 'Your opponent has neither stars nor resources';
        const ahead = calculateVictoryPoints(state, opp, true) > calculateVictoryPoints(state, pid, true);
        if (!ahead && theirStars === 0) return 'Your opponent has no star (and no more victory points than you)';
        return null;
      },
      // `option` 0 = up to 2 stars, 1 = resources for their VP lead.
      play: ({ before, state, playerId, opponentId, action, events }) => {
        const o = beraOptions(before, playerId);
        if (action.option === 1) {
          if (o.resources <= 0) throw new Error('Your opponent has no more victory points than you');
          const room = RIVALS_RESOURCES.reduce((n, r) => n + Math.min(rivalsResourcesOf(prin(state, opponentId))[r], storageRoom(prin(state, playerId), r)), 0);
          const n = Math.min(o.resources, room);
          if (n === 0) return state;
          return enqueue(state, [{ kind: 'set', playerId: opponentId, handler: 'eraOfProsperity.beraGive', cardId: 'bera', data: { to: playerId, count: n } }]);
        }
        const n = Math.min(2, starsOf(prin(state, opponentId)), starRoom(prin(state, playerId)));
        let next = payStars(state, opponentId, n);
        next = addStars(next, playerId, n)[0];
        log(events, playerId, `Bera: took ${starWord(n)} from the opponent`);
        return next;
      },
    },
    courtAstrologer: {
      requirement: (state, pid) => starIssue(state, pid, 1),
      // `option` = the event die result (EVENT_DIE_CHOICES index).
      play: ({ state, playerId, action, events }) => {
        const face = EVENT_DIE_CHOICES[action.option ?? -1];
        if (!face) throw new Error('Choose the event die result');
        log(events, playerId, `Court Astrologer: the event ${RIVALS_EVENT_DIE_LABEL[face]}`);
        let next = eventStars(state, face, events);
        // A Brigand Attack: the Mercenaries' owners may pay a star first (`brigandAsk`).
        if (face === 'brigand') return rivalsCardBrigandAttack(next, playerId, events);
        next = resolveRivalsEventSymbol(next, face, playerId, events);
        return next;
      },
    },
    feedingThePoor: {
      requirement: (state, pid) => {
        const issue = starIssue(state, pid, 0);
        if (issue) return issue;
        return rivalsResourcesOf(prin(state, pid)).wheat >= 1 ? null : 'Pay 1 grain';
      },
      play: ({ state, playerId, events }) => gainStars(state, playerId, 2, events, 'Feeding the Poor'),
    },
    prosperity: {
      requirement: (state, pid) => {
        const p = prin(state, pid);
        if (upgradableSettlements(p).length === 0) return 'You have no settlement to upgrade';
        if (state.rivals.citiesLeft <= 0) return 'No city cards left';
        const have = rivalsResourcesOf(p);
        return have.ore >= 1 && have.wheat >= 2 ? null : 'Pay 1 ore and 2 grain';
      },
      // The card's price (1 ore, 2 grain) is the city's: `settlementIndex` = where.
      play: ({ state, playerId, action, events }) => buildCityFor(state, playerId, action.settlementIndex, events, 'built a city for 1 ore and 2 grain (Prosperity, +1 VP)'),
    },
  },
  builds: {
    prince: {
      requirement: (state, pid) => (hasPrincipalityCard(prin(state, pid), 'princess') ? 'Not with a Princess' : starIssue(state, pid, STAR_COSTS.prince!)),
    },
    princess: {
      requirement: (state, pid) => (hasPrincipalityCard(prin(state, pid), 'prince') ? 'Not with a Prince' : starIssue(state, pid, STAR_COSTS.princess!)),
    },
    cityPalace: { requirement: (state, pid) => starIssue(state, pid, STAR_COSTS.cityPalace!) },
    monumentToThePrince: {
      requirement: (state, pid) => starIssue(state, pid, STAR_COSTS.monumentToThePrince!),
      // The opponent names 2 of their units (1: you get it; none: nothing).
      onBuild: ({ state, playerId, opponentId, events }) => {
        const units = monumentUnits(prin(state, opponentId));
        if (units.length === 0) return state;
        if (units.length === 1) return unitToHand(state, opponentId, units[0]!, playerId, events);
        return enqueue(state, [{ kind: 'set', playerId: opponentId, handler: 'eraOfProsperity.monumentName', cardId: 'monumentToThePrince', data: { builder: playerId } }]);
      },
    },
    villageSchool: { onBuild: ({ state, playerId, events }) => gainStars(state, playerId, 2, events, 'Village School') },
    theater: { onBuild: ({ state, playerId, events }) => gainStars(state, playerId, 1, events, 'Theater') },
    travelingTheater: {
      onBuild: ({ state, playerId, events }) =>
        markUsedThisTurn(gainStars(state, playerId, 1, events, 'Traveling Theater'), key('travelingTheater', playerId)),
    },
  },
  events: {
    insurrection: {
      resolve: (state) =>
        enqueue(
          state,
          compact(
            inTurnOrder(state).map((pid) => {
              const d = insurrectionDecision(state, pid);
              if (!d) return null;
              return eventImmunityDecision(state, pid, 'insurrection') ?? d;
            }),
          ),
        ),
      decisionFor: insurrectionDecision,
    },
    taxation: {
      resolve: (state) =>
        enqueue(
          state,
          inTurnOrder(state)
            .filter((pid) => starsOf(prin(state, pid)) >= 1)
            .map((pid): RivalsPending => ({ kind: 'set', playerId: pid, handler: 'eraOfProsperity.taxation', cardId: 'taxation' })),
        ),
    },
  },
  abilities: {
    // Public Feeling: 2 stars → 1 resource of your choice.
    publicFeeling: {
      usable: ({ state, playerId }) =>
        usedThisTurn(state, key('publicFeeling', playerId)) > 0 ? 'Already used this turn' : starIssue(state, playerId, 2),
      use: (ctx) => {
        const r = ctx.action.resources?.[0];
        if (!r || storageRoom(prin(ctx.state, ctx.playerId), r) <= 0) throw new Error('Choose a resource you can store');
        let next = markUsedThisTurn(ctx.state, key('publicFeeling', ctx.playerId));
        next = payStars(next, ctx.playerId, 2);
        next = gainEach(next, ctx.playerId, [r]);
        log(ctx.events, ctx.playerId, `paid 2 stars for 1 ${r}`);
        return next;
      },
    },
    // Common Land: 1 star, trade 1 resource for 1 different one.
    commonLand: {
      usable: ({ state, playerId }) => {
        if (usedThisTurn(state, key('commonLand', playerId)) > 0) return 'Already used this turn';
        if (totalRivalsResources(prin(state, playerId)) === 0) return 'You have no resource to trade';
        return starIssue(state, playerId, 1);
      },
      use: (ctx) => tradeOne(ctx.state, ctx.playerId, ctx.action.giveResources?.[0], ctx.action.resources?.[0], ctx.events, 'Common Land', (s) => payStars(markUsedThisTurn(s, key('commonLand', ctx.playerId)), ctx.playerId, 1)),
    },
    // Small Market Town: 1 of a region holding 3 for any 1 different resource.
    smallMarketTown: {
      usable: ({ state, playerId }) => {
        if (usedThisTurn(state, key('smallMarketTown', playerId)) > 0) return 'Already used this turn';
        const p = prin(state, playerId);
        return [...p.topRegions, ...p.bottomRegions].some((r) => r.stored >= 3) ? null : 'None of your regions holds 3 resources';
      },
      use: (ctx) => {
        const give = ctx.action.giveResources?.[0];
        const p = prin(ctx.state, ctx.playerId);
        if (!give || ![...p.topRegions, ...p.bottomRegions].some((r) => r.resource === give && r.stored >= 3)) {
          throw new Error('Trade the resource of a region that holds 3');
        }
        return tradeOne(ctx.state, ctx.playerId, give, ctx.action.resources?.[0], ctx.events, 'Small Market Town', (s) => markUsedThisTurn(s, key('smallMarketTown', ctx.playerId)));
      },
    },
    // Hospital: +1 star (`option` 0), or 1 star → 1 resource (`option` 1, `resources`).
    hospital: {
      usable: ({ state, playerId }) => {
        if (usedThisTurn(state, key('hospital', playerId)) > 0) return 'Already used this turn';
        const p = prin(state, playerId);
        return starRoom(p) > 0 || starsOf(p) > 0 ? null : 'Your Public Feeling is missing';
      },
      use: (ctx) => {
        let next = markUsedThisTurn(ctx.state, key('hospital', ctx.playerId));
        if (ctx.action.option === 1) {
          const r = ctx.action.resources?.[0];
          if (!r || storageRoom(prin(next, ctx.playerId), r) <= 0) throw new Error('Choose a resource you can store');
          next = payStars(next, ctx.playerId, 1);
          log(ctx.events, ctx.playerId, `Hospital: paid 1 star for 1 ${r}`);
          return gainEach(next, ctx.playerId, [r]);
        }
        if (starRoom(prin(next, ctx.playerId)) <= 0) throw new Error('Your Public Feeling has no room for a star');
        return gainStars(next, ctx.playerId, 1, ctx.events, 'Hospital');
      },
    },
    // Prince / Princess: 1 gold → an Artwork from the discard pile (`params.discardIndex`).
    ...Object.fromEntries(
      (['prince', 'princess'] as const).map((id) => [
        id,
        {
          usable: ({ state, playerId }: { state: RivalsGame; playerId: PlayerId }) => {
            if (usedThisTurn(state, key(id, playerId)) > 0) return 'Already used this turn';
            if (rivalsResourcesOf(prin(state, playerId)).gold < 1) return 'Costs 1 gold';
            return artworksInDiscard(state).length > 0 ? null : 'No Artwork in the discard pile';
          },
          use: (ctx: { state: RivalsGame; playerId: PlayerId; action: { params?: Record<string, unknown> }; events: RivalsLogEvent[] }) => {
            const i = ctx.action.params?.discardIndex as number | undefined;
            if (i === undefined || !artworksInDiscard(ctx.state).includes(i)) throw new Error('Pick an Artwork from the discard pile');
            let next = markUsedThisTurn(ctx.state, key(id, ctx.playerId));
            next = patchPrincipality(next, ctx.playerId, (pr) => payRivalsResources(pr, { gold: 1 }));
            log(ctx.events, ctx.playerId, `retrieved ${RIVALS_CARDS[ctx.state.rivals.discardPile[i]!.cardId]?.name} from the discard pile`);
            return fromDiscard(next, ctx.playerId, i);
          },
        },
      ]),
    ),
    // City Palace: 3 stars → an action card without a requirement, or a unit, from the discard pile.
    cityPalace: {
      usable: ({ state, playerId }) => {
        if (usedThisTurn(state, key('cityPalace', playerId)) > 0) return 'Already used this turn';
        const issue = starIssue(state, playerId, 3);
        if (issue) return issue;
        return cityPalaceCards(state).length > 0 ? null : 'No such card in the discard pile';
      },
      use: (ctx) => {
        const i = ctx.action.params?.discardIndex as number | undefined;
        if (i === undefined || !cityPalaceCards(ctx.state).includes(i)) throw new Error('Pick an action card without a requirement, or a unit');
        let next = markUsedThisTurn(ctx.state, key('cityPalace', ctx.playerId));
        next = payStars(next, ctx.playerId, 3);
        log(ctx.events, ctx.playerId, `took ${RIVALS_CARDS[ctx.state.rivals.discardPile[i]!.cardId]?.name} from the discard pile (City Palace)`);
        return fromDiscard(next, ctx.playerId, i);
      },
    },
    // Traveling Theater: move to another free road (`params.road`) and trade 1
    // resource of the region beside it (`params.row`) for 1 star.
    travelingTheater: {
      usable: ({ state, playerId, location }) => {
        if (usedThisTurn(state, key('travelingTheater', playerId)) > 0) return 'Not this turn';
        if (isSiteLocation(location) || location.at !== 'road') return 'Not on a road';
        return theaterMoves(prin(state, playerId), location.index).length > 0 ? null : 'No other free road with a resource beside it';
      },
      use: (ctx) => {
        const road = ctx.action.params?.road as number | undefined;
        const row = ctx.action.params?.row as 'top' | 'bottom' | undefined;
        const from = (ctx.location as { index: number }).index;
        const p = prin(ctx.state, ctx.playerId);
        if (road === undefined || !row || !theaterMoves(p, from).some((m) => m.road === road && m.row === row)) {
          throw new Error('Pick a free road and a region beside it with a resource');
        }
        const card = p.roadCards![from]!;
        let next = markUsedThisTurn(ctx.state, key('travelingTheater', ctx.playerId));
        next = patchPrincipality(next, ctx.playerId, (pr) => {
          const roadCards = { ...pr.roadCards };
          delete roadCards[from];
          roadCards[road] = card;
          const reg = regionAt(pr, row, road)!;
          return withRegionStored({ ...pr, roadCards }, row, road, reg.stored - 1);
        });
        const reg = regionAt(p, row, road)!;
        return gainStars(next, ctx.playerId, 1, ctx.events, `Traveling Theater (paid 1 ${reg.resource})`);
      },
    },
    // Thieves' Hideout (the owner's, in the opponent's principality): 1 wool →
    // beside another free region (`target`) and 1 resource from it.
    thievesHideout: {
      usable: ({ state, playerId, hostId }) => {
        if (usedThisTurn(state, key('thievesHideout', playerId)) > 0) return 'Already used this turn';
        if (rivalsResourcesOf(prin(state, playerId)).sheep < 1) return 'Costs 1 wool';
        return thievesTargets(state, hostId).length > 0 ? null : 'Your opponent has no other free region with a resource';
      },
      use: (ctx) => {
        const t = ctx.action.target;
        const host = ctx.hostId;
        if (!t || isSiteLocation(t) || t.at !== 'region' || !thievesTargets(ctx.state, host).some((x) => x.row === t.row && x.index === t.index)) {
          throw new Error('Pick another free region of your opponent with a resource');
        }
        const from = ctx.location as { at: 'region'; row: 'top' | 'bottom'; index: number };
        const card = cardAtLocation(prin(ctx.state, host), from)!;
        let next = markUsedThisTurn(ctx.state, key('thievesHideout', ctx.playerId));
        next = patchPrincipality(next, ctx.playerId, (pr) => payRivalsResources(pr, { sheep: 1 }));
        next = patchPrincipality(next, host, (pr) => {
          const drop = (regs: RivalsRegion[], row: 'top' | 'bottom') =>
            regs.map((r, i) => {
              if (row === from.row && i === from.index) {
                const { expansion: _x, ...rest } = r;
                return rest;
              }
              if (row === t.row && i === t.index) return { ...r, expansion: card };
              return r;
            });
          return { ...pr, topRegions: drop(pr.topRegions, 'top'), bottomRegions: drop(pr.bottomRegions, 'bottom') };
        });
        const reg = regionAt(prin(next, host), t.row, t.index)!;
        if (storageRoom(prin(next, ctx.playerId), reg.resource) > 0) {
          next = patchPrincipality(next, host, (pr) => withRegionStored(pr, t.row, t.index, reg.stored - 1));
          next = patchPrincipality(next, ctx.playerId, (pr) => gainRivalsResource(pr, reg.resource, 1)[0]);
          log(ctx.events, ctx.playerId, `the Thieves moved and took 1 ${reg.resource}`);
        } else {
          log(ctx.events, ctx.playerId, `the Thieves moved (no room for the ${reg.resource})`);
        }
        return next;
      },
    },
  },
  setActions: {
    // The host pays 3 stars to remove the Thieves' Hideout (Action phase).
    payOffThieves: (state, action, events) => {
      const pid = action.playerId;
      if (state.phase !== 'main' || pid !== currentPlayerId(state) || state.rivals.pending.length > 0) throw new Error('Do that in your Action phase');
      const loc = thievesIn(state, pid);
      if (!loc) throw new Error('There is no Thieves’ Hideout in your principality');
      let next = payStars(state, pid, 3);
      next = sendPlacedCardAway(next, pid, loc, 'discard', false);
      log(events, pid, 'paid 3 stars: the Thieves’ Hideout is removed');
      return next;
    },
  },
  decisions: {
    // Public Feeling: `use` = pay 1 star so Riots / Insurrection doesn't apply.
    'eraOfProsperity.publicFeeling': {
      answer: (state, head, action, events) => {
        const event = dataOf<{ event: string }>(head).event;
        let next = popDecision(state);
        if (useOf(action)) {
          next = payStars(next, head.playerId, 1);
          log(events, head.playerId, `paid 1 star (Public Feeling): ${event === 'riots' ? 'Riots' : 'Insurrection'} does not apply`);
          return next;
        }
        const d = event === 'insurrection' ? insurrectionDecision(next, head.playerId) : eventRules(event)?.decisionFor?.(next, head.playerId) ?? null;
        return enqueue(next, compact([d]), true);
      },
    },
    // Taxation: `use` = pay 1 star for 1 gold and `resources[0]` (when there's room).
    'eraOfProsperity.taxation': {
      answer: (state, head, action, events) => {
        let next = popDecision(state);
        if (!useOf(action)) return next;
        const pid = head.playerId;
        next = payStars(next, pid, 1);
        const r = action.resources?.[0];
        const got: RivalsResource[] = [];
        if (r) {
          if (storageRoom(prin(next, pid), r) <= 0) throw new Error('No room for that resource');
          next = gainEach(next, pid, [r]);
          got.push(r);
        }
        const [after, g] = gainRivalsResource(prin(next, pid), 'gold', 1);
        next = patchPrincipality(next, pid, () => after);
        if (g > 0) got.push('gold');
        log(events, pid, `Taxation: paid 1 star for ${namesOf(got)}`);
        return next;
      },
    },
    // Mercenaries: `use` = pay 1 star to keep everything in the Brigand Attack.
    'eraOfProsperity.mercenaries': {
      answer: (state, head, action, events) => {
        let next = patchExt(popDecision(state), (e) => ({ ...e, mercenariesAsked: [...(e.mercenariesAsked ?? []), head.playerId] }));
        if (useOf(action)) {
          next = payStars(next, head.playerId, 1);
          next = patchExt(next, (e) => ({ ...e, keepAll: [...(e.keepAll ?? []), head.playerId] }));
          log(events, head.playerId, 'paid 1 star: the Mercenaries keep all resources from the brigands');
        }
        // A card's Brigand Attack (Court Astrologer, Forgotten Tribe), once every owner answered; else the roll goes on.
        const causedBy = dataOf<{ causedBy?: PlayerId } | undefined>(head)?.causedBy;
        if (causedBy) {
          const more = next.rivals.pending[0];
          if (more?.kind === 'set' && more.handler === 'eraOfProsperity.mercenaries') return next;
          return patchExt(resolveRivalsEventSymbol(next, 'brigand', causedBy, events), (e) => ({ ...e, mercenariesAsked: [] }));
        }
        return continueRivalsRoll(next, events);
      },
    },
    // Bera, the victim: `resources` = what they give (1 per VP they're ahead).
    'eraOfProsperity.beraGive': {
      answer: (state, head, action, events) => {
        const d = dataOf<{ to: PlayerId; count: number }>(head);
        const picks = action.resources ?? [];
        if (picks.length !== d.count) throw new Error(`Give ${d.count} resource${d.count === 1 ? '' : 's'}`);
        if (!holds(rivalsResourcesOf(prin(state, head.playerId)), picks)) throw new Error('You do not have those resources');
        let next = popDecision(state);
        let moved: RivalsResource[];
        [next, moved] = transfer(next, head.playerId, d.to, picks);
        if (moved.length < picks.length) throw new Error('Your opponent can’t store that resource');
        log(events, head.playerId, `Bera: gave ${namesOf(moved)}`);
        return next;
      },
    },
    // Monument to the Prince, the opponent: `sites` = 2 of their units.
    'eraOfProsperity.monumentName': {
      answer: (state, head, action) => {
        const builder = dataOf<{ builder: PlayerId }>(head).builder;
        const units = monumentUnits(prin(state, head.playerId));
        const sites = (action.sites ?? []).filter((s, i, a) => a.findIndex((t) => sameLocation(s, t)) === i);
        if (sites.length !== 2 || !sites.every((s) => units.some((u) => sameLocation(u, s)))) throw new Error('Name 2 of your units');
        return enqueue(popDecision(state), [{ kind: 'set', playerId: builder, handler: 'eraOfProsperity.monumentTake', cardId: 'monumentToThePrince', data: { from: head.playerId, sites } }], true);
      },
    },
    // Monument to the Prince, the builder: `site` = the unit taken into the hand.
    'eraOfProsperity.monumentTake': {
      answer: (state, head, action, events) => {
        const d = dataOf<{ from: PlayerId; sites: RivalsLocation[] }>(head);
        const site = action.site;
        if (!site || !d.sites.some((s) => sameLocation(s, site))) throw new Error('Choose one of the 2 named units');
        return unitToHand(popDecision(state), d.from, site, head.playerId, events);
      },
    },
  },
  hooks: {
    // Stars pay with the card, before any defence.
    cardCost: (state, pid, def, cost) => {
      const n = STAR_COSTS[def.id] ?? 0;
      if (n === 0 || starsOf(prin(state, pid)) < n) return [state, cost];
      return [payStars(state, pid, n), cost];
    },
    afterProduction: (state, die, events) => {
      let next = state.rivals.ext?.eraOfProsperity ? patchExt(state, (e) => ({ ...e, mercenariesAsked: [] })) : state;
      next = aqueductProduction(next, die);
      return eventStars(next, next.rivals.eventDie, events);
    },
    brigandLoss: (state, pid, before, after) => {
      if (!hasMercenaries(before)) return after;
      if ((ext(state).keepAll ?? []).includes(pid)) return before;
      return mercenariesKeep(before, after);
    },
    afterBrigandAttack: (state) => (ext(state).keepAll?.length ? patchExt(state, (e) => ({ ...e, keepAll: [] })) : state),
    rollInterrupt: (state) => mercenariesDecision(state),
    // Before a card's Brigand Attack: every Mercenaries owner who'd keep more for a star.
    brigandAsk: (state, causedBy) =>
      inTurnOrder(state)
        .filter((pid) => mercenariesWorthAsking(state, pid))
        .map((pid): RivalsPending => ({ kind: 'set', playerId: pid, handler: 'eraOfProsperity.mercenaries', cardId: 'mercenaries', data: { causedBy } })),
    eventImmunity: (state, pid, eventId) => publicFeelingDecision(state, pid, eventId),
  },
};

// One resource for another (Common Land, Small Market Town); `pay` = the price.
function tradeOne(
  state: RivalsGame,
  pid: PlayerId,
  give: RivalsResource | undefined,
  receive: RivalsResource | undefined,
  events: RivalsLogEvent[],
  name: string,
  pay: (s: RivalsGame) => RivalsGame,
): RivalsGame {
  if (!give || !receive || give === receive) throw new Error('Trade 1 resource for 1 different resource');
  const p = prin(state, pid);
  if (rivalsResourcesOf(p)[give] <= 0) throw new Error(`You have no ${give}`);
  let next = pay(state);
  next = patchPrincipality(next, pid, (pr) => payRivalsResources(pr, { [give]: 1 }));
  if (storageRoom(prin(next, pid), receive) <= 0) throw new Error(`No room for ${receive}`);
  next = gainEach(next, pid, [receive]);
  log(events, pid, `${name}: traded ${give} → ${receive}`);
  return next;
}

