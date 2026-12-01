import type { RivalsPlayCardAction, RivalsResource } from '@/game/types';
import { RIVALS_RESOURCES } from '@/game/types';
import { calculateVictoryPoints } from '@/game/scoring/points';
import { RIVALS_CARDS } from '@/game/modules/rivals/catalogue';
import { hasPrincipalityCard, ownCards, principalityCards, rivalsResourcesOf } from '@/game/modules/rivals/state';
import {
  foreignBuildings,
  hergildIssue,
  lighthouseShip,
  merchantExt,
  residencesOf,
  shipResources,
  tradeShips,
} from '@/game/modules/rivals/sets/eraOfMerchantPrinces/rules';
import { levelOf, regionAt } from '@/game/modules/rivals/sets/eraOfIntrigue/darkness';
import type { RivalsView } from '../view';
import { desire, leastWanted, pickResources, roomLeft, type Wants } from '../plan';
import { VP, handValue, price, resWeight, tokenDelta } from '../value';
import type { RivalsAiPlay, RivalsSetAi } from './types';
import { abilityMove, choose, sumDesire } from './eraOfIntrigue';

// The heuristic AI for The Era of Merchant Princes: Residences rotated for
// the Trade Advantage and VP, the trades its cards open (Hergild, Trading
// Posts, Lighthouses, the Wainwright, Reiner-like region trades), the
// demands (Maritime Trade Monopoly, Mendicants, Trade Monopoly, Olaf).

const inHand = (v: RivalsView, id: string) => v.p.hand.some((c) => c.cardId === id);
const has = (v: RivalsView, id: string) => hasPrincipalityCard(v.p, id);

// The most wanted resource other than `not`, and how much it's worth.
function mostWanted(v: RivalsView, wants: Wants, not: readonly RivalsResource[] = []): { r: RivalsResource; d: number } | null {
  const left = roomLeft(v);
  let best: { r: RivalsResource; d: number } | null = null;
  for (const r of RIVALS_RESOURCES) {
    if (not.includes(r)) continue;
    const d = desire(v, r, v.have, left, wants);
    if (d > 0 && (!best || d > best.d)) best = { r, d };
  }
  return best;
}

// A resource we can spare (beyond the goal) of type `r`.
function spare(v: RivalsView, r: RivalsResource, wants: Wants): number {
  const keep = wants.goal ? Math.min(v.have[r], wants.goal.full[r] ?? 0) : 0;
  return Math.max(0, v.have[r] - keep);
}

function demandPlay(v: RivalsView, base: RivalsPlayCardAction, max: number, wants: Wants): RivalsAiPlay[] {
  const stock = rivalsResourcesOf(v.o);
  const picks = pickResources(v, { count: max, min: 1, stock }, wants);
  if (picks.length === 0) return [];
  return [{ action: { ...base, resources: picks }, value: sumDesire(v, picks, wants) + 0.5 * picks.length }];
}

function residenceGain(v: RivalsView, id: string, level: number): number {
  // What rotating from `level` (book 0-2) to the next adds.
  if (id === 'clothMerchantsResidence') return tokenDelta(v, 'commerce', 1) + 0.4;
  if (level === 0) return tokenDelta(v, 'commerce', 1) + 0.4;
  if (level === 1) return 1.2; // a progress point
  return VP;
}

function merchantMainMoves(v: RivalsView, wants: Wants): RivalsAiPlay[] {
  const out: RivalsAiPlay[] = [];
  // Hergild's 1:1 trades: a spare ship resource for what we want.
  if (merchantExt(v.state).hergild === v.me) {
    for (const g of shipResources(v.state, v.me)) {
      if (spare(v, g, wants) <= 0) continue;
      const w = mostWanted(v, wants, [g]);
      if (!w) continue;
      out.push({ action: { type: 'rivalsSetAction', playerId: v.me, set: 'eraOfMerchantPrinces', action: 'hergildTrade', params: { give: g, receive: w.r } }, value: w.d - price(v, g) + 0.3 });
    }
  }
  for (const x of ownCards(v.p)) {
    switch (x.def.id) {
      case 'clothMerchantsResidence':
      case 'paperMerchantsResidence': {
        const level = levelOf(x.placed, x.def) - 1;
        if (level >= 3) break;
        const r: RivalsResource = x.def.id === 'clothMerchantsResidence' ? 'sheep' : 'wood';
        const move = abilityMove(v, x.loc, {}, residenceGain(v, x.def.id, level) - 2 * price(v, r));
        if (move) out.push(move);
        break;
      }
      case 'tradingPost': {
        if (!('at' in x.loc) || x.loc.at !== 'road') break;
        const loc = x.loc;
        const top = v.p.topRegions[loc.index];
        const bottom = v.p.bottomRegions[loc.index];
        if (!top || !bottom || top.resource === bottom.resource) break;
        const left = roomLeft(v);
        for (const [from, to, ability] of [
          [top, bottom, 'down'],
          [bottom, top, 'up'],
        ] as const) {
          if (from.stored <= 0 || to.stored >= 3) continue;
          const gain = desire(v, to.resource, v.have, left, wants) - price(v, from.resource) + (from.stored >= 3 ? 0.4 : 0);
          const move = abilityMove(v, x.loc, { ability }, gain);
          if (move) out.push(move);
        }
        break;
      }
      case 'wainwright': {
        const w = mostWanted(v, wants);
        if (!w || w.d < 2) break;
        const give = leastWanted(v, 3, wants).filter((g) => g !== w.r);
        if (give.length !== 3) break;
        const loss = give.reduce((n, g) => n + price(v, g), 0);
        const move = abilityMove(v, x.loc, { ability: 'trade', giveResources: give, resources: [w.r] }, w.d - loss + 0.4);
        if (move) out.push(move);
        break;
      }
      case 'olaf': {
        const stock = rivalsResourcesOf(v.o);
        const picks = pickResources(v, { count: 2, min: 1, stock }, wants);
        if (picks.length === 0) break;
        const have = { ...v.have };
        for (const r of picks) have[r] += 1;
        const back = leastWanted(v, 1, wants, have)[0];
        if (!back) break;
        const val = sumDesire(v, picks, wants) - price(v, back) - 1.2;
        const move = abilityMove(v, x.loc, { resources: picks, giveResources: [back] }, val);
        if (move) out.push(move);
        break;
      }
      case 'shipBuilder': {
        // The Ship Builder lets us look through the discard pile for trade ships.
        let best: { i: number; val: number } | null = null;
        v.state.rivals.discardPile.forEach((c, i) => {
          if (RIVALS_CARDS[c.cardId]?.kind !== 'unitTradeShip') return;
          const val = handValue(v, c.cardId);
          if (!best || val > best.val) best = { i, val };
        });
        const b = best as { i: number; val: number } | null;
        if (b) {
          const move = abilityMove(v, x.loc, { option: b.i }, b.val - price(v, 'gold'));
          if (move) out.push(move);
        }
        break;
      }
      case 'commercialHarbor': {
        const res = residencesOf(v.state, v.me).filter((r) => r.level >= 1).sort((a, b) => a.level - b.level)[0];
        if (!res) break;
        const picks = pickResources(v, { count: 2, min: 2 }, wants);
        const lost = res.def.id === 'paperMerchantsResidence' && res.level === 3 ? VP : res.level === 2 && res.def.id === 'paperMerchantsResidence' ? 1.2 : -tokenDelta(v, 'commerce', -1) + 0.4;
        const move = abilityMove(v, x.loc, { target: res.loc, resources: picks }, sumDesire(v, picks, wants) - lost);
        if (move) out.push(move);
        break;
      }
      case 'lighthouse': {
        const ship = lighthouseShip(v.state, v.me, x.loc);
        if (!ship) break;
        const give = RIVALS_CARDS[ship.cardId]?.tradeShipResource;
        if (!give || spare(v, give, wants) <= 0) break;
        const w = mostWanted(v, wants, [give]);
        if (!w) break;
        const move = abilityMove(v, x.loc, { resources: [w.r] }, w.d - price(v, give) + 0.2);
        if (move) out.push(move);
        break;
      }
      default:
        break;
    }
  }
  // Our Trading Station in the opponent's principality: 1 gold buys a wanted resource.
  for (const x of principalityCards(v.o)) {
    if (!x.foreign || x.placed.owner !== v.me || x.def.id !== 'tradingStation') continue;
    const stock = rivalsResourcesOf(v.o);
    const picks = pickResources(v, { count: 1, min: 1, stock, allowed: RIVALS_RESOURCES.filter((r) => r !== 'gold') }, wants);
    if (picks.length === 0) continue;
    const move = abilityMove(v, { ...x.loc, in: v.opp }, { resources: picks }, sumDesire(v, picks, wants) + 0.3 - price(v, 'gold'));
    if (move) out.push(move);
  }
  return out;
}

export const ERA_OF_MERCHANT_PRINCES_AI: RivalsSetAi = {
  set: 'eraOfMerchantPrinces',
  cardValue: {
    clothMerchantsResidence: (v) => 2.0 + (has(v, 'commercialHarbor') || inHand(v, 'commercialHarbor') ? 0.8 : 0),
    paperMerchantsResidence: (v) => 2.4 + (has(v, 'commercialHarbor') || inHand(v, 'commercialHarbor') ? 0.8 : 0),
    tradingPost: () => 0.8,
    brigandCamp: (v) => Math.max(0, tokenDelta(v, 'commerce', 0, -1)) + (hasPrincipalityCard(v.o, 'marketplace') ? 0.8 : 0.2),
    wainwright: () => 1.0,
    olaf: () => 1.4,
    shipBuilder: (v) => 0.4 + 0.5 * v.p.hand.filter((c) => RIVALS_CARDS[c.cardId]?.kind === 'unitTradeShip').length,
    commercialHarbor: (v) => 0.8 + 0.8 * residencesOf(v.state, v.me).length + (inHand(v, 'tradeMonopoly') || inHand(v, 'hergild') ? 0.8 : 0),
    craftGuild: (v) => {
      const res = residencesOf(v.state, v.me).filter((r) => r.level < 3).length;
      return res > 0 ? 1.2 * res : 2.0;
    },
    lighthouse: () => 0.8,
    masterMerchantsAlliance: () => 1.2,
    tradingStation: (v) => (Object.values(rivalsResourcesOf(v.o)).some((n) => n > 0) ? 1.6 : 0.6),
    commercialMetropolis: () => 0.5,
  },
  locationValue: {
    // A Residence wants a region that can pay its first rotation.
    clothMerchantsResidence: (v, _d, loc) => regionBonus(v, loc),
    paperMerchantsResidence: (v, _d, loc) => regionBonus(v, loc),
  },
  actionValue: {
    gero: (v) => (tradeShips(v.state, v.me).length >= 2 ? 1.6 : 0.4),
    guildMaster: (v) => (has(v, 'craftGuild') ? 1.6 : 0.4),
    hergild: (v) => (hergildIssue(v.state, v.me) ? 0.3 : 1.0),
    maritimeTradeMonopoly: (v) => (tradeShips(v.state, v.me).length > tradeShips(v.state, v.opp).length ? 1.6 : 0.4),
    mendicants: (v) => (v.state.rivals.tradeHolder === v.opp ? 1.4 : 0.4),
    tacticalRetreat: (v) => (foreignBuildings(v.state, v.me).length > 0 ? 1.2 : 0.3),
    tradeMonopoly: (v) => (has(v, 'commercialHarbor') ? 1.6 : 0.5),
  },
  actionPlays: {
    gero: (v, wants, base) => {
      const picks = pickResources(v, { count: 2, min: 1 }, wants);
      return picks.length > 0 ? [{ action: { ...base, resources: picks }, value: sumDesire(v, picks, wants) }] : [];
    },
    guildMaster: (v, wants, base) => {
      const picks = pickResources(v, { count: 2, min: 1 }, wants);
      return picks.length > 0 ? [{ action: { ...base, resources: picks }, value: sumDesire(v, picks, wants) }] : [];
    },
    hergild: (v, wants, base) => {
      let n = 0;
      for (const g of shipResources(v.state, v.me)) n += Math.min(2, spare(v, g, wants));
      return n > 0 ? [{ action: base, value: 0.9 * n }] : [];
    },
    maritimeTradeMonopoly: (v, wants, base) => demandPlay(v, base, Math.min(2, tradeShips(v.state, v.me).length - tradeShips(v.state, v.opp).length), wants),
    mendicants: (v, wants, base) =>
      demandPlay(v, base, calculateVictoryPoints(v.state, v.opp, true) > calculateVictoryPoints(v.state, v.me, true) ? 2 : 1, wants),
    tacticalRetreat: (v, wants, base) => {
      const target = foreignBuildings(v.state, v.me)[0];
      if (!target) return [];
      const stock = rivalsResourcesOf(v.o);
      const fromOpp = pickResources(v, { count: 1, min: 1, stock }, wants)[0];
      if (!fromOpp) return [];
      const after = { ...v, have: { ...v.have, [fromOpp]: v.have[fromOpp] + 1 } };
      const fromSupply = pickResources(after, { count: 1, min: 1 }, wants)[0] ?? fromOpp;
      return [{ action: { ...base, targetSlot: target, resources: [fromOpp, fromSupply] }, value: sumDesire(v, [fromOpp, fromSupply], wants) - 1.8 }];
    },
    tradeMonopoly: (v, wants, base) => {
      const stock = rivalsResourcesOf(v.o);
      const left = roomLeft(v);
      let best: { r: RivalsResource; n: number; val: number } | null = null;
      for (const r of RIVALS_RESOURCES) {
        const n = Math.min(3, stock[r], left[r]);
        if (n <= 0) continue;
        const val = sumDesire(v, Array<RivalsResource>(n).fill(r), wants);
        if (!best || val > best.val) best = { r, n, val };
      }
      if (!best) return [];
      const have = { ...v.have, [best.r]: v.have[best.r] + best.n };
      const back = leastWanted(v, 1, wants, have)[0];
      if (!back) return [];
      return [{ action: { ...base, resources: Array<RivalsResource>(best.n).fill(best.r), giveResources: [back] }, value: best.val + 0.5 * best.n - price(v, back) }];
    },
  },
  decisions: {
    'eraOfMerchantPrinces.voyage': (v, head) => {
      const choices = (head as { data: { choices: RivalsResource[] } }).data.choices;
      const ranked = [...choices].sort((a, b) => sumDesire(v, [b, b]) - sumDesire(v, [a, a]) || resWeight(v, b) - resWeight(v, a));
      return ranked.map((r) => choose(v, { resources: [r] }));
    },
  },
  mainMoves: (v, wants) => merchantMainMoves(v, wants),
  mayLook: (state, actor) => (hasPrincipalityCard(state.rivals.principalities[actor]!, 'shipBuilder') ? { discardPile: true } : null),
};

function regionBonus(v: RivalsView, loc: Parameters<NonNullable<RivalsSetAi['locationValue']>[string]>[2]): number {
  if (!('at' in loc) || loc.at !== 'region') return 0;
  const reg = regionAt(v.p, loc.row, loc.index);
  return reg ? 0.3 * reg.stored : 0;
}
