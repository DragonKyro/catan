import type { RivalsLocation, RivalsResource, RivalsSiteRef } from '@/game/types';
import { RIVALS_RESOURCES } from '@/game/types';
import { RIVALS_CARDS } from '@/game/modules/rivals/catalogue';
import {
  cardPoints,
  hasPrincipalityCard,
  heroCount,
  ownCards,
  principalityCards,
  regionsBesideLocation,
  rivalsResourcesOf,
  sameLocation,
} from '@/game/modules/rivals/state';
import {
  barbarianStrength,
  barbarianUnits,
  canRotateTriumph,
  marieCandidates,
  sellable,
  triumphOf,
  unitCount,
  wolfgangSites,
} from '@/game/modules/rivals/sets/eraOfBarbarians/rules';
import { levelOf, regionAt } from '@/game/modules/rivals/sets/eraOfIntrigue/darkness';
import { cardDef, room, scenarioHas, type RivalsView } from '../view';
import { desire, leastWanted, pickResources, roomLeft, type Wants } from '../plan';
import { VP, handValue, keepValue, opponentView, placeValue, price, tokenDelta } from '../value';
import type { RivalsAiPlay, RivalsSetAi } from './types';
import { abilityMove, blindStack, bestOwnSite, choose, sumDesire } from './eraOfIntrigue';

// The heuristic AI for The Era of Barbarians: enough units against the
// barbarians (heroes, ships, the Border Fortress with a Castle), the
// Triumph Card raised when a Barbarian Attack is won, and the heroes'
// abilities.

const inHand = (v: RivalsView, id: string) => v.p.hand.some((c) => c.cardId === id);
const has = (v: RivalsView, id: string) => hasPrincipalityCard(v.p, id);

const BASIC_UNITS = ['austin', 'candamir', 'harald', 'inga', 'osmund', 'siglind', 'largeTradeShip', 'brickShip', 'goldShip', 'grainShip', 'lumberShip', 'oreShip', 'woolShip'];

// How much one more unit is worth against the barbarians now.
function unitWorth(v: RivalsView): number {
  if (!scenarioHas(v, 'eraOfBarbarians')) return 0;
  const gap = barbarianUnits(v.state, v.me) - barbarianStrength(v.state, v.me);
  return gap < 0 ? 1.4 : gap === 0 ? 1.0 : gap === 1 ? 0.4 : 0.1;
}

// P(our total beats theirs) with ties rolled again, one die each.
function contestOdds(a: number, b: number): number {
  let win = 0;
  let lose = 0;
  for (let x = 1; x <= 6; x++) for (let y = 1; y <= 6; y++) (x + a > y + b ? win++ : x + a < y + b ? lose++ : 0);
  return win + lose === 0 ? 0.5 : win / (win + lose);
}

function heroInfo(v: RivalsView, mine: boolean) {
  const p = mine ? v.p : v.o;
  return principalityCards(p)
    .filter((x) => !x.foreign && x.def.kind === 'unitHero')
    .map((x) => ({ loc: x.loc, strength: cardPoints(p, x, 'strength') }));
}

function barbarianMainMoves(v: RivalsView, wants: Wants): RivalsAiPlay[] {
  const out: RivalsAiPlay[] = [];
  const left = roomLeft(v);
  for (const x of ownCards(v.p)) {
    switch (x.def.id) {
      case 'borderFortress': {
        const level = levelOf(x.placed, x.def);
        if (level >= 4) break;
        const add = [0, 1, 2, 4][level]! - [0, 1, 2, 4][level - 1]!;
        const gain = tokenDelta(v, 'strength', add) + 0.4 * add + (has(v, 'castle') ? add * unitWorth(v) : 0);
        const move = abilityMove(v, x.loc, {}, gain - price(v, 'ore') - price(v, 'sheep'));
        if (move) out.push(move);
        break;
      }
      case 'whiteRavenTavern': {
        const goalGold = wants.goal?.full.gold ?? 0;
        if (v.have.gold <= goalGold) break;
        const move = abilityMove(v, x.loc, {}, (0.5 + 2 / 6) * 1.6 - price(v, 'gold'));
        if (move) out.push(move);
        break;
      }
      case 'marie': {
        if (!('settlementIndex' in x.loc)) break;
        if (marieCandidates(v.state, v.me, x.loc as RivalsSiteRef).length === 0) break;
        const move = abilityMove(v, x.loc, {}, 2.2);
        if (move) out.push(move);
        break;
      }
      case 'bailiwick': {
        const stackId = blindStack(v);
        if (!stackId) break;
        const move = abilityMove(v, x.loc, { params: { stackId } }, 1.3);
        if (move) out.push(move);
        break;
      }
      case 'secretBrotherhood': {
        const worst = v.p.hand
          .map((c, i) => ({ i, ok: sellable(c.cardId), val: handValue(v, c.cardId) }))
          .filter((c) => c.ok)
          .sort((a, b) => a.val - b.val)[0];
        if (!worst) break;
        let bestR: RivalsResource | null = null;
        let bestD = -Infinity;
        for (const r of RIVALS_RESOURCES) {
          const d = desire(v, r, v.have, left, wants);
          if (d > bestD) {
            bestD = d;
            bestR = r;
          }
        }
        if (!bestR || bestD <= 0) break;
        const move = abilityMove(v, x.loc, { option: worst.i, resources: [bestR] }, bestD - worst.val);
        if (move) out.push(move);
        break;
      }
      default:
        break;
    }
  }
  return out;
}

export const ERA_OF_BARBARIANS_AI: RivalsSetAi = {
  set: 'eraOfBarbarians',
  cardValue: {
    borderFortress: (v) => 1.2 + (has(v, 'castle') || inHand(v, 'castle') ? 1.2 : 0.3),
    whiteRavenTavern: () => 0.5,
    arnd: (v) => unitWorth(v) + 0.4 * v.p.hand.filter((c) => RIVALS_CARDS[c.cardId]?.kind === 'unitHero').length,
    baroc: (v) => unitWorth(v) + 0.8,
    caravel: (v) => unitWorth(v),
    marie: (v) => unitWorth(v) + (heroCount(v.o) > 0 ? 1.0 : 0.2),
    siward: (v) => unitWorth(v),
    wolfgang: (v) => unitWorth(v) + 0.6,
    arsenal: () => 0.8,
    bailiwick: () => 1.8,
    castle: (v) => 0.6 + (inHand(v, 'castellan') || inHand(v, 'siegfried') ? 0.8 : 0) + (has(v, 'borderFortress') ? 1.0 : 0),
    secretBrotherhood: () => 1.0,
    triumphCard: () => 2.5,
    barbarianStronghold: (v) => 1.0 + (has(v, 'baroc') ? 0.8 : 0) + (scenarioHas(v, 'eraOfBarbarians') ? 0.6 : 0),
    // The Basic Set's units (no ability of their own) count against the
    // barbarians too (0 outside a game with this set).
    ...Object.fromEntries(BASIC_UNITS.map((id) => [id, (v: RivalsView) => unitWorth(v)])),
  },
  actionValue: {
    allianceAgainstTheBarbarians: (v) => ((triumphOf(v.state, v.me)?.vp ?? 0) >= 1 ? 1.4 : 0.5),
    castellan: (v) => (has(v, 'castle') ? 1.6 : 0.4),
    contestOfTheHeroes: (v) => (heroCount(v.p) > 0 ? 1.0 : 0.3),
    siegfried: (v) => (has(v, 'castle') && heroCount(v.p) >= 2 ? 2.0 : 0.4),
  },
  actionPlays: {
    allianceAgainstTheBarbarians: (v, _w, base) => {
      const mine = unitCount(v.state, v.me);
      const theirs = unitCount(v.state, v.opp);
      return [{ action: base, value: 1.2 + (mine > theirs ? 1.0 : 0) - (theirs > 0 ? 0.6 : 0) - (theirs > mine ? 0.5 : 0) }];
    },
    castellan: (v, wants, base) => {
      const castle = ownCards(v.p).find((x) => x.def.id === 'castle');
      if (!castle) return [];
      const gains = regionsBesideLocation(v.p, castle.loc)
        .map(({ row, index }) => regionAt(v.p, row, index)!)
        .filter((r) => r.stored < 3)
        .map((r) => r.resource);
      return gains.length > 0 ? [{ action: base, value: sumDesire(v, gains, wants) }] : [];
    },
    contestOfTheHeroes: (v, _w, base) => {
      const mine = heroInfo(v, true).sort((a, b) => b.strength - a.strength)[0];
      if (!mine) return [];
      const theirs = heroInfo(v, false).sort((a, b) => a.strength - b.strength)[0];
      const p = contestOdds(mine.strength, theirs?.strength ?? 0);
      const value = p * 2.4 - (1 - p) * 2.2;
      return [
        {
          action: { ...base, targetSlot: mine.loc, ...(theirs ? { secondSlot: { ...theirs.loc, in: v.opp } as RivalsLocation } : {}) },
          value,
        },
      ];
    },
    siegfried: (v, wants, base) => {
      const out: RivalsAiPlay[] = [];
      if (canRotateTriumph(v.state, v.me)) out.push({ action: { ...base, option: 1 }, value: VP });
      const picks = pickResources(v, { count: 2, min: 1 }, wants);
      if (picks.length > 0) out.push({ action: { ...base, resources: picks }, value: sumDesire(v, picks, wants) });
      return out;
    },
  },
  decisions: {
    'eraOfBarbarians.ransack': (v, head) => {
      const n = (head as { data: { count: number } }).data.count;
      const total = RIVALS_RESOURCES.reduce((s, r) => s + v.have[r], 0);
      return [choose(v, { resources: leastWanted(v, Math.min(n, total)) })];
    },
    'eraOfBarbarians.victory': (v) => {
      const picks = pickResources(v, { count: Math.min(2, RIVALS_RESOURCES.reduce((s, r) => s + room(v.p, r), 0)), min: 0 });
      const res = sumDesire(v, picks);
      return res > VP ? [choose(v, { resources: picks }), choose(v, { option: 1 })] : [choose(v, { option: 1 }), choose(v, { resources: picks })];
    },
    // Offer the 2 eligible heroes we'd miss least.
    'eraOfBarbarians.marieOffer': (v, head) => {
      const { taker, site } = (head as { data: { taker: string; site: RivalsSiteRef } }).data;
      const cands = marieCandidates(v.state, taker, site).sort((a, b) => keepValue(v, a) - keepValue(v, b));
      return [choose(v, { sites: cands.slice(0, 2) })];
    },
    // Take the offered hero worth most to us.
    'eraOfBarbarians.marieTake': (v, head) => {
      const { offered } = (head as { data: { offered: RivalsLocation[] } }).data;
      const ov = opponentView(v);
      const ranked = [...offered].sort((a, b) => {
        const da = principalityCards(v.o).find((x) => sameLocation(x.loc, a))?.def;
        const db = principalityCards(v.o).find((x) => sameLocation(x.loc, b))?.def;
        return (db ? placeValue(v, db, null) : 0) + keepValue(ov, b) - ((da ? placeValue(v, da, null) : 0) + keepValue(ov, a));
      });
      return ranked.map((site) => choose(v, { site }));
    },
    'eraOfBarbarians.siward': (v) => [choose(v, {})],
    // Fill the regions beside Wolfgang unless the opponent would take him over and that hurts more.
    'eraOfBarbarians.wolfgang': (v, head) => {
      const loc = (head as { data: { loc: RivalsLocation } }).data.loc;
      const regs = regionsBesideLocation(v.p, loc);
      let mask = 0;
      const gains: RivalsResource[] = [];
      regs.forEach(({ row, index }, k) => {
        const reg = regionAt(v.p, row, index);
        if (reg && reg.stored < 3) {
          mask |= 1 << k;
          gains.push(reg.resource);
        }
      });
      // The opponent may take Wolfgang over for 2 gold once we take something.
      const risk = rivalsResourcesOf(v.o).gold >= 2;
      const keep = 1.2 + unitWorth(v);
      return risk && sumDesire(v, gains) < keep ? [choose(v, { option: 0 }), choose(v, { option: mask })] : [choose(v, { option: mask }), choose(v, { option: 0 })];
    },
    'eraOfBarbarians.wolfgangTakeover': (v) => {
      const sites = wolfgangSites(v.state, v.me);
      const site = bestOwnSite(v, 'wolfgang') ?? sites[0];
      const def = cardDef('wolfgang')!;
      const worth = placeValue(v, def, site ?? null) - 2 * price(v, 'gold');
      return site && worth > 0.5 ? [choose(v, { use: true, site }), choose(v, { use: false })] : [choose(v, { use: false })];
    },
  },
  mainMoves: (v, wants) => barbarianMainMoves(v, wants),
};

