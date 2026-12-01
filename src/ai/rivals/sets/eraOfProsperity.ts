import type { Action, RivalsChooseAction, RivalsLocation, RivalsPending, RivalsPlayCardAction, RivalsResource } from '@/game/types';
import { RIVALS_RESOURCES } from '@/game/types';
import { RIVALS_CARDS, type RivalsCardDef } from '@/game/modules/rivals/catalogue';
import { abilityRules } from '@/game/modules/rivals/sets/rulesRegistry';
import { EVENT_DIE_CHOICES, dataOf, upgradableSettlements } from '@/game/modules/rivals/sets/eraOfSages/rules';
import { ARTWORKS, STAR_COSTS } from '@/game/modules/rivals/sets/eraOfProsperity/cards';
import {
  artworksInDiscard,
  beraOptions,
  cityPalaceCards,
  insurrectionOptions,
  monumentUnits,
  theaterMoves,
  thievesIn,
  thievesTargets,
} from '@/game/modules/rivals/sets/eraOfProsperity/rules';
import { starRoom, starsOf } from '@/game/modules/rivals/sets/eraOfProsperity/stars';
import {
  brigandAttackOn,
  cardAtLocation,
  hasPrincipalityCard,
  isSiteLocation,
  ownCards,
  storageRoom,
  strengthPoints,
} from '@/game/modules/rivals/state';
import { isLegal, type RivalsView } from '../view';
import { desire, leastWanted, pickResources, roomLeft, wantsOf, type Wants } from '../plan';
import { VP, handValue, keepValue, opponentView, price, resWeight } from '../value';
import { faceValue } from './eraOfSages';
import type { RivalsAiPlay, RivalsSetAi } from './types';

// The heuristic AI for The Era of Prosperity. Stars (on Public Feeling, at
// most 3) are worth about STAR resource cards — more while a card we could
// build asks for them. It reads only what the player sees, and the discard
// pile only as a Prince / Princess / City Palace holder about to take from
// it (the rules let them look through it).

export const STAR = 0.6;

const choose = (v: RivalsView, fields: Omit<RivalsChooseAction, 'type' | 'playerId'>): RivalsChooseAction => ({
  type: 'rivalsChoose',
  playerId: v.me,
  ...fields,
});

const stars = (v: RivalsView) => starsOf(v.p);

// A star spent now: dearer while a card in reach needs stars.
export function starPrice(v: RivalsView): number {
  const needs = [...v.p.hand.map((c) => c.cardId), ...v.state.rivals.faceUpStack].some((id) => (STAR_COSTS[id] ?? 0) > 0 && !hasPrincipalityCard(v.p, id));
  return STAR + (needs ? 0.3 : 0);
}

// Stars we'd gain: the room left caps them.
function starGain(v: RivalsView, n: number): number {
  return Math.min(n, starRoom(v.p)) * starPrice(v);
}

const hasRoyal = (v: RivalsView) => hasPrincipalityCard(v.p, 'prince') || hasPrincipalityCard(v.p, 'princess');
const artworksInHand = (v: RivalsView) => v.p.hand.filter((c) => ARTWORKS[c.cardId]).length;

// ---------------------------------------------------------------------------
// Card values (what a placed card does beyond its printed symbols)
// ---------------------------------------------------------------------------

const CARD_VALUES: Record<string, (v: RivalsView, def: RivalsCardDef) => number> = {
  villageSchool: (v) => starGain(v, 2) + 1.0,
  theater: (v) => starGain(v, 1),
  // (The Artworks and the Court Astrologer need one of them; 1 gold brings an Artwork back.)
  prince: (v) => royalValue(v),
  princess: (v) => royalValue(v),
  aqueduct: (v) => 0.6 + aqueductRegions(v) * 0.8 + (v.p.hand.some((c) => c.cardId === 'hospital' || c.cardId === 'prosperity') ? 1.2 : 0),
  buildersHut: () => 1.0,
  cityPalace: (v) => 0.4 - 2 * starPrice(v),
  hospital: () => 1.6,
  monumentToThePrince: (v) => (monumentUnits(v.o).length > 0 ? 1.8 : 0.2) - 2 * starPrice(v),
  mercenaries: () => 0.8,
  travelingTheater: (v) => starGain(v, 1) + 0.2,
  smallMarketTown: () => 0.9,
  commonLand: () => 0.6,
  thievesHideout: (v) => 2.0 + (strengthPoints(v.o) >= 4 ? -1.5 : 0),
  publicFeeling: () => 0,
};

function royalValue(v: RivalsView): number {
  if (hasRoyal(v)) return 0;
  // (4 Artworks and the Court Astrologer in the set: a royal pays off over the game.)
  return 3.0 + 1.0 * artworksInHand(v) + (v.p.hand.some((c) => c.cardId === 'courtAstrologer') ? 0.8 : 0) - starPrice(v);
}

// Fields / pasture regions beside our best city for an Aqueduct.
function aqueductRegions(v: RivalsView): number {
  let best = 0;
  v.p.settlements.forEach((s, i) => {
    if (!s.isCity) return;
    const n = [v.p.topRegions[i], v.p.topRegions[i + 1], v.p.bottomRegions[i], v.p.bottomRegions[i + 1]].filter((r) => r && (r.resource === 'wheat' || r.resource === 'sheep')).length;
    best = Math.max(best, n);
  });
  return best;
}

// The Aqueduct beside fields / pasture; the rest by the generic site value.
function aqueductLocation(v: RivalsView, _def: RivalsCardDef, loc: RivalsLocation): number {
  if (!isSiteLocation(loc)) return 0;
  const i = loc.settlementIndex;
  const n = [v.p.topRegions[i], v.p.topRegions[i + 1], v.p.bottomRegions[i], v.p.bottomRegions[i + 1]].filter((r) => r && (r.resource === 'wheat' || r.resource === 'sheep')).length;
  return 0.5 * n;
}

// The Thieves beside the opponent's fullest region (they move later anyway).
function thievesLocation(v: RivalsView, _def: RivalsCardDef, loc: RivalsLocation): number {
  if (isSiteLocation(loc) || loc.at !== 'region') return 0;
  const reg = (loc.row === 'top' ? v.o.topRegions : v.o.bottomRegions)[loc.index];
  return reg ? 0.1 * reg.stored : 0;
}

const ACTION_VALUES: Record<string, (v: RivalsView) => number> = {
  artworkEpic: (v) => (hasRoyal(v) ? 1.0 : 0.4),
  artworkFountain: (v) => (hasRoyal(v) ? 1.0 : 0.4),
  artworkRelief: (v) => (hasRoyal(v) ? 1.0 : 0.4),
  artworkSculpture: (v) => (hasRoyal(v) ? 1.0 : 0.4),
  bera: () => 1.1,
  courtAstrologer: (v) => (hasRoyal(v) ? 1.0 : 0.4),
  feedingThePoor: () => 0.7,
  prosperity: (v) => (hasPrincipalityCard(v.p, 'aqueduct') ? 3.0 : 1.2),
};

// ---------------------------------------------------------------------------
// Action plays
// ---------------------------------------------------------------------------

function bestCitySite(v: RivalsView): number | undefined {
  return upgradableSettlements(v.p).sort((a, b) => Object.keys(v.p.settlements[b]!.slots).length - Object.keys(v.p.settlements[a]!.slots).length || a - b)[0];
}

const ARTWORK_PLAY = (id: string) => (v: RivalsView, _w: Wants, base: RivalsPlayCardAction): RivalsAiPlay[] => {
  const n = 1 + (hasPrincipalityCard(v.p, ARTWORKS[id]!) ? 1 : 0);
  // (Playing it also frees a hand slot.)
  return [{ action: base, value: starGain(v, n) + 0.5 }];
};

const ACTION_PLAYS: Record<string, (v: RivalsView, wants: Wants, base: RivalsPlayCardAction) => RivalsAiPlay[]> = {
  ...Object.fromEntries(Object.keys(ARTWORKS).map((id) => [id, ARTWORK_PLAY(id)])),
  feedingThePoor: (v, _w, base) => [{ action: base, value: starGain(v, 2) + 0.3 - price(v, 'wheat') }],
  prosperity: (v, _w, base) => {
    const i = bestCitySite(v);
    if (i === undefined) return [];
    return [{ action: { ...base, settlementIndex: i }, value: VP + 2 }];
  },
  bera: (v, _w, base) => {
    const o = beraOptions(v.state, v.me);
    const out: RivalsAiPlay[] = [];
    if (o.stars > 0) out.push({ action: { ...base, option: 0 }, value: o.stars * (starPrice(v) + 0.4) });
    if (o.resources > 0) {
      const room = RIVALS_RESOURCES.reduce((n, r) => n + Math.min(v.o.topRegions.concat(v.o.bottomRegions).filter((x) => x.resource === r).reduce((a, x) => a + x.stored, 0), storageRoom(v.p, r)), 0);
      const n = Math.min(o.resources, room);
      // The victim gives what they want least: about a plain resource each.
      if (n > 0) out.push({ action: { ...base, option: 1 }, value: n * 1.0 + 0.4 * n });
    }
    return out;
  },
  courtAstrologer: (v, _w, base) => {
    const best = EVENT_DIE_CHOICES.map((f, i) => ({ i, val: faceValue(v, f) })).sort((a, b) => b.val - a.val)[0]!;
    return [{ action: { ...base, option: best.i }, value: best.val + 0.4 - starPrice(v) }];
  },
};

// ---------------------------------------------------------------------------
// Abilities and the set's own move
// ---------------------------------------------------------------------------

function use(v: RivalsView, location: RivalsLocation, fields: Partial<Extract<Action, { type: 'rivalsUseCard' }>> = {}): Action {
  return { type: 'rivalsUseCard', playerId: v.me, location, ...fields };
}

function usable(v: RivalsView, location: RivalsLocation): boolean {
  const hostId = location.in ?? v.me;
  const placed = cardAtLocation(v.state.rivals.principalities[hostId]!, location);
  const def = placed ? RIVALS_CARDS[placed.cardId] : undefined;
  const ab = def ? abilityRules(def.id) : undefined;
  if (!placed || !def || !ab) return false;
  if (!(ab.phases ?? ['main']).includes(v.state.phase as 'main')) return false;
  return !ab.usable?.({ state: v.state, playerId: v.me, opponentId: v.opp, hostId, location, placed, def });
}

function bestWanted(v: RivalsView, wants: Wants, exclude?: RivalsResource): { r: RivalsResource; d: number } | null {
  const left = roomLeft(v);
  let best: { r: RivalsResource; d: number } | null = null;
  for (const r of RIVALS_RESOURCES) {
    if (r === exclude) continue;
    const d = desire(v, r, v.have, left, wants);
    if (d < 0) continue;
    if (!best || d > best.d) best = { r, d };
  }
  return best;
}

function mainMoves(v: RivalsView, wants: Wants): RivalsAiPlay[] {
  const out: RivalsAiPlay[] = [];
  for (const x of ownCards(v.p)) {
    const loc = x.loc;
    if (!abilityRules(x.def.id) || !usable(v, loc)) continue;
    switch (x.def.id) {
      case 'publicFeeling': {
        const w = bestWanted(v, wants);
        if (w) out.push({ action: use(v, loc, { resources: [w.r] }), value: w.d - 2 * starPrice(v) + 0.2 });
        break;
      }
      case 'hospital': {
        if (starRoom(v.p) > 0) out.push({ action: use(v, loc, { option: 0 }), value: 1.0 });
        else {
          const w = bestWanted(v, wants);
          if (w) out.push({ action: use(v, loc, { option: 1, resources: [w.r] }), value: w.d - starPrice(v) + 0.3 });
        }
        break;
      }
      case 'commonLand':
      case 'smallMarketTown': {
        // Give the least wanted (from a full region for the Market Town).
        const full = x.def.id === 'smallMarketTown' ? new Set([...v.p.topRegions, ...v.p.bottomRegions].filter((r) => r.stored >= 3).map((r) => r.resource)) : null;
        const give = full ? [...full].sort((a, b) => price(v, a) - price(v, b))[0] : leastWanted(v, 1, wants)[0];
        if (!give) break;
        const w = bestWanted(v, wants, give);
        if (!w) break;
        const cost = x.def.id === 'commonLand' ? starPrice(v) : 0;
        out.push({ action: use(v, loc, { giveResources: [give], resources: [w.r] }), value: w.d - price(v, give) * (full ? 0.6 : 1) - cost + 0.2 });
        break;
      }
      case 'prince':
      case 'princess': {
        // A holder may look through the discard pile.
        const i = artworksInDiscard(v.state)[0];
        if (i === undefined) break;
        out.push({ action: use(v, loc, { params: { discardIndex: i } }), value: 1.4 - price(v, 'gold') });
        break;
      }
      case 'cityPalace': {
        const ranked = cityPalaceCards(v.state)
          .map((i) => ({ i, val: handValue(v, v.state.rivals.discardPile[i]!.cardId) }))
          .sort((a, b) => b.val - a.val || a.i - b.i);
        if (ranked[0]) out.push({ action: use(v, loc, { params: { discardIndex: ranked[0].i } }), value: ranked[0].val - 3 * starPrice(v) });
        break;
      }
      case 'travelingTheater': {
        if (isSiteLocation(loc) || loc.at !== 'road' || starRoom(v.p) === 0) break;
        // Pay from a full region (its production is wasted anyway).
        const moves = theaterMoves(v.p, loc.index).map((m) => {
          const reg = (m.row === 'top' ? v.p.topRegions : v.p.bottomRegions)[m.road]!;
          return { m, val: starPrice(v) - price(v, reg.resource) * (reg.stored >= 3 ? 0.5 : 1) };
        });
        const best = moves.sort((a, b) => b.val - a.val)[0];
        if (best) out.push({ action: use(v, loc, { params: { road: best.m.road, row: best.m.row } }), value: best.val + 0.3 });
        break;
      }
      default:
        break;
    }
  }
  // Our Thieves' Hideout in the opponent's principality.
  const t = thievesIn(v.state, v.opp);
  if (t) {
    const at = { ...t, in: v.opp };
    if (usable(v, at)) {
      const targets = thievesTargets(v.state, v.opp)
        .map((x) => {
          const reg = (x.row === 'top' ? v.o.topRegions : v.o.bottomRegions)[x.index]!;
          return { x, val: Math.max(0, desire(v, reg.resource, v.have, roomLeft(v), wants)) + 0.4 };
        })
        .sort((a, b) => b.val - a.val);
      if (targets[0]) {
        out.push({
          action: use(v, at, { target: { at: 'region', row: targets[0].x.row, index: targets[0].x.index } }),
          value: targets[0].val - price(v, 'sheep'),
        });
      }
    }
  }
  // The opponent's Thieves in ours: 3 stars to be rid of them.
  if (thievesIn(v.state, v.me) && stars(v) >= 3) {
    const a: Action = { type: 'rivalsSetAction', playerId: v.me, set: 'eraOfProsperity', action: 'payOffThieves' };
    if (isLegal(v.state, a)) out.push({ action: a, value: 2.4 - 3 * starPrice(v) + 0.6 });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Decisions
// ---------------------------------------------------------------------------

const DECISIONS: Record<string, (v: RivalsView, head: RivalsPending) => RivalsChooseAction[]> = {
  // Riots / Insurrection for 1 star: when we'd lose a card.
  'eraOfProsperity.publicFeeling': (v, head) => {
    const event = dataOf<{ event: string }>(head).event;
    const opts = event === 'insurrection' ? insurrectionOptions(v.p) : [];
    const loss = event === 'insurrection' ? Math.min(...opts.map((o) => keepValue(v, o)), 99) : 1.5;
    const yes = loss > starPrice(v);
    return [choose(v, { use: yes }), choose(v, { use: !yes })];
  },
  'eraOfProsperity.taxation': (v) => {
    const r = pickResources(v, { count: 1, min: 0 })[0];
    const gain = (r ? desire(v, r, v.have, roomLeft(v), wantsOf(v)) : 0) + (storageRoom(v.p, 'gold') > 0 ? resWeight(v, 'gold') : 0);
    const yes = gain > starPrice(v);
    return yes ? [choose(v, { use: true, resources: r ? [r] : [] }), choose(v, { use: false })] : [choose(v, { use: false })];
  },
  'eraOfProsperity.mercenaries': (v) => {
    const [after] = brigandAttackOn(v.p);
    const lost = (v.have.gold - (after.topRegions.concat(after.bottomRegions).filter((r) => r.resource === 'gold').reduce((n, r) => n + r.stored, 0) + 1)) * resWeight(v, 'gold');
    const yes = lost + 0.8 > starPrice(v);
    return [choose(v, { use: yes }), choose(v, { use: !yes })];
  },
  // Bera's victim: what the attacker can store, least valuable to us first.
  'eraOfProsperity.beraGive': (v, head) => {
    const d = dataOf<{ to: string; count: number }>(head);
    const to = v.state.rivals.principalities[d.to]!;
    const have = { ...v.have };
    const room = Object.fromEntries(RIVALS_RESOURCES.map((r) => [r, storageRoom(to, r)])) as Record<RivalsResource, number>;
    const picks: RivalsResource[] = [];
    for (let k = 0; k < d.count; k++) {
      const r = RIVALS_RESOURCES.filter((x) => have[x] > 0 && room[x] > 0).sort((a, b) => price(v, a) - price(v, b))[0];
      if (!r) break;
      picks.push(r);
      have[r] -= 1;
      room[r] -= 1;
    }
    return [choose(v, { resources: picks })];
  },
  // Monument: name our 2 least valuable units.
  'eraOfProsperity.monumentName': (v) => {
    const units = monumentUnits(v.p).sort((a, b) => keepValue(v, a) - keepValue(v, b));
    return [choose(v, { sites: units.slice(0, 2) })];
  },
  'eraOfProsperity.monumentTake': (v, head) => {
    const d = dataOf<{ from: string; sites: RivalsLocation[] }>(head);
    const host = v.state.rivals.principalities[d.from]!;
    const ranked = d.sites
      .map((s) => ({ s, val: handValue(v, cardAtLocation(host, s)?.cardId ?? '') + 0.5 * keepValue(opponentView(v), s) }))
      .sort((a, b) => b.val - a.val);
    return ranked.map((x) => choose(v, { site: x.s }));
  },
};

// (The Insurrection's loseCard falls to the generic answer: the least valuable card.)

export const ERA_OF_PROSPERITY_AI: RivalsSetAi = {
  set: 'eraOfProsperity',
  cardValue: CARD_VALUES,
  locationValue: { aqueduct: aqueductLocation, thievesHideout: thievesLocation },
  actionValue: ACTION_VALUES,
  actionPlays: ACTION_PLAYS,
  decisions: DECISIONS,
  mainMoves,
};

