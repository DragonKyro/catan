import type {
  Action,
  RivalsChooseAction,
  RivalsEventDieFace,
  RivalsLocation,
  RivalsPending,
  RivalsPlayCardAction,
  RivalsResource,
} from '@/game/types';
import { RIVALS_RESOURCES } from '@/game/types';
import { RIVALS_CARDS, type RivalsCardDef } from '@/game/modules/rivals/catalogue';
import { abilityRules } from '@/game/modules/rivals/sets/rulesRegistry';
import { GROVE_OWLS } from '@/game/modules/rivals/sets/eraOfSages/cards';
import { OWL_MAX, owlRoom, owlsOf, sagesOf } from '@/game/modules/rivals/sets/eraOfSages/owls';
import {
  EVENT_DIE_CHOICES,
  coleTargets,
  dataOf,
  manifestoLocation,
  manifestoVpOf,
  upgradableSettlements,
  winsTies,
} from '@/game/modules/rivals/sets/eraOfSages/rules';
import {
  cardAtLocation,
  hasPrincipalityCard,
  isRivalsBuilding,
  ownCards,
  rivalsResourcesOf,
  skillPoints,
  storageRoom,
  tradeShipCount,
} from '@/game/modules/rivals/state';
import { brigandLoss, isLegal, type RivalsView } from '../view';
import { desire, leastWanted, pickResources, roomLeft, wantsOf, type Wants } from '../plan';
import { VP, handValue, keepValue, price, resWeight } from '../value';
import { bestDrawStack } from '../turn';
import type { RivalsAiPlay, RivalsSetAi } from './types';

// The heuristic AI for The Era of Sages. Owls are a currency worth about
// OWL resource cards; a sage brings one when its region's number is rolled
// (1 in 3 per round). It reads only what the player sees (both
// principalities, the token holders, stack sizes) — the event stack only in
// the decisions that let it look (Great Foresight, the Grove of Great
// Foresight), a draw stack only after the Grove of Freedom chose it.

export const OWL = 0.75;

const choose = (v: RivalsView, fields: Omit<RivalsChooseAction, 'type' | 'playerId'>): RivalsChooseAction => ({
  type: 'rivalsChoose',
  playerId: v.me,
  ...fields,
});

function owls(v: RivalsView): number {
  return owlsOf(v.p);
}

// What an owl spent now costs us: more when we're saving for an owl price.
export function owlPrice(v: RivalsView): number {
  const saving = v.p.hand.some((c) => ['wiseCompensation', 'cole', 'robert'].includes(c.cardId)) || !!manifestoLocation(v.p);
  return OWL + (saving ? 0.3 : 0);
}

// ---------------------------------------------------------------------------
// Events: what one is worth to us (public information only)
// ---------------------------------------------------------------------------

export function faceValue(v: RivalsView, face: RivalsEventDieFace): number {
  switch (face) {
    case 'brigand':
      return -brigandLoss(v.p) * resWeight(v, 'sheep') + 0.6 * brigandLoss(v.o) * resWeight(v, 'sheep');
    case 'trade':
      return v.state.rivals.tradeHolder === v.me ? 1.3 : v.state.rivals.tradeHolder === v.opp ? -1.3 : 0;
    case 'celebration': {
      const a = skillPoints(v.p);
      const b = skillPoints(v.o);
      return a > b ? 1.3 : a === b ? 0.5 : -0.8;
    }
    case 'plentifulHarvest':
      return 0.5;
    case 'eventCard':
      return 0;
  }
}

export function eventCardValue(v: RivalsView, id: string): number {
  const r = v.state.rivals;
  const buildings = ownCards(v.p).filter((x) => isRivalsBuilding(x.def)).length;
  const oppBuildings = ownCards(v.o).filter((x) => isRivalsBuilding(x.def)).length;
  switch (id) {
    case 'feud':
      return r.strengthHolder === v.me ? (oppBuildings > 0 ? 2 : 0) : r.strengthHolder === v.opp && buildings > 0 ? -3 : 0;
    case 'fraternalFeuds':
      return r.strengthHolder === v.me ? 1.5 : r.strengthHolder === v.opp && v.p.hand.length > 0 ? -2 : 0;
    case 'famine':
      return (hasPrincipalityCard(v.p, 'granary') ? 0 : -1.2) + (hasPrincipalityCard(v.o, 'granary') ? 0 : 0.7);
    case 'councilOfTheSages':
      return (sagesOf(v.p).length > 0 ? 1.6 : 0) - (sagesOf(v.o).length > 0 ? 1.0 : 0);
    case 'insurrection':
      return (buildings > 0 ? -2 : 0) + (oppBuildings > 0 ? 1.2 : 0);
    case 'taxation':
      return 0.6;
    case 'riots':
      return -1;
    case 'yearOfPlenty':
    case 'travelingMerchant':
    case 'invention':
      return 0.4;
    case 'tradeShipsRace':
      return tradeShipCount(v.p) > tradeShipCount(v.o) ? 1 : tradeShipCount(v.p) < tradeShipCount(v.o) ? -0.6 : 0;
    default:
      return 0;
  }
}

// ---------------------------------------------------------------------------
// Card values
// ---------------------------------------------------------------------------

const groveWorth = (v: RivalsView, base: number) => (sagesOf(v.p).length > 0 ? base : base * 0.4);

const CARD_VALUES: Record<string, (v: RivalsView, def: RivalsCardDef) => number> = {
  // Sages: about 2-3 owls over a game, more with owl cards in hand.
  principalSageWoman: (v) => 2.2 + 0.4 * ownedOwlCards(v),
  barbara: (v) => 2.2 + 0.4 * ownedOwlCards(v),
  frederich: (v) => 2.2 + 0.4 * ownedOwlCards(v),
  michaela: (v) => 2.2 + 0.4 * ownedOwlCards(v),
  peter: (v) => 2.2 + 0.4 * ownedOwlCards(v),
  piet: (v) => 2.2 + 0.4 * ownedOwlCards(v),
  walther: (v) => 2.2 + 0.4 * ownedOwlCards(v),
  groveOfFraternity: (v) => groveWorth(v, 3.2),
  groveOfFreedom: (v) => groveWorth(v, 2.6),
  groveOfGreatForesight: (v) => groveWorth(v, 1.0),
  groveOfJustice: (v) => groveWorth(v, 1.6),
  groveOfPeace: (v) => groveWorth(v, 1.2),
  groveOfVigilance: (v) => groveWorth(v, 1.2),
  groveOfCourage: (v) => groveWorth(v, 1.0),
  cole: (v) => 0.4 - 3 * owlPrice(v),
  robert: (v) => 0.4 - 2 * owlPrice(v),
  academyOfSages: (v) => 0.8 - owlPrice(v),
  courthouse: (v) => 0.4 - owlPrice(v),
  granary: () => 1.4,
  manifesto: () => 1.5,
};

function ownedOwlCards(v: RivalsView): number {
  return v.p.hand.filter((c) => ['wiseCompensation', 'ageOfEnlightenment', 'disputeOfTheSages', 'cole', 'robert'].includes(c.cardId)).length;
}

// A sage pays 1 of its region's resources: from a fuller region it hurts less.
function sageLocationValue(v: RivalsView, _def: RivalsCardDef, loc: RivalsLocation): number {
  if (!('at' in loc) || loc.at !== 'region') return 0;
  const reg = (loc.row === 'top' ? v.p.topRegions : v.p.bottomRegions)[loc.index];
  if (!reg) return 0;
  return -price(v, reg.resource) + (reg.stored >= 3 ? 0.4 : 0);
}

const ACTION_VALUES: Record<string, (v: RivalsView) => number> = {
  ageOfEnlightenment: (v) => (manifestoLocation(v.p) || hasPrincipalityCard(v.p, 'manifesto') ? 1.4 : 0.6),
  disputeOfTheSages: (v) => (sagesOf(v.p).length > 0 ? 1.0 : 0.3),
  greatForesight: () => 0.5,
  powerOfTheGroves: (v) => (sagesOf(v.p).length >= 2 ? 1.2 : 0.4),
  wiseProtection: () => 0.7,
  wiseCompensation: (v) => (sagesOf(v.p).length > 0 ? 2.5 : 1.0),
};

// ---------------------------------------------------------------------------
// Action plays
// ---------------------------------------------------------------------------

function sumDesire(v: RivalsView, list: RivalsResource[], wants: Wants): number {
  const have = { ...v.have };
  const left = roomLeft(v);
  let s = 0;
  for (const r of list) {
    s += Math.max(0, desire(v, r, have, left, wants));
    have[r] += 1;
    left[r] = Math.max(0, left[r] - 1);
  }
  return s;
}

function bestCitySite(v: RivalsView): number | undefined {
  return upgradableSettlements(v.p).sort((a, b) => Object.keys(v.p.settlements[b]!.slots).length - Object.keys(v.p.settlements[a]!.slots).length || a - b)[0];
}

const ACTION_PLAYS: Record<string, (v: RivalsView, wants: Wants, base: RivalsPlayCardAction) => RivalsAiPlay[]> = {
  ageOfEnlightenment: (v, wants, base) => {
    const n = manifestoVpOf(v.p);
    const picks = pickResources(v, { count: n, min: 0 }, wants);
    return [{ action: base, value: sumDesire(v, picks, wants) - owlPrice(v) }];
  },
  disputeOfTheSages: (v, _w, base) => {
    // P(our die + owls − 1 beats theirs): from the owls alone.
    const diff = owls(v) - 1 - owlsOf(v.o);
    let win = 0;
    let tie = 0;
    for (let a = 1; a <= 6; a++)
      for (let b = 1; b <= 6; b++) {
        if (a + diff > b) win++;
        else if (a + diff === b) tie++;
      }
    const robert = winsTies(v.state, v.me) && !winsTies(v.state, v.opp);
    if (robert) {
      win += tie;
      tie = 0;
    }
    const lose = 36 - win - tie;
    const value = (win * 2 * 1.1 + tie * 1.1 - lose * 0.4 * 2) / 36 - owlPrice(v);
    return [{ action: base, value: value + 0.3 }];
  },
  greatForesight: (v, _w, base) => [{ action: base, value: owls(v) >= 2 ? 1.0 : 0.6 }],
  powerOfTheGroves: (v, _w, base) => {
    const groves = ownCards(v.p).filter((x) => GROVE_OWLS[x.def.id] !== undefined).length;
    const got = Math.min(groves, owlRoom(v.p));
    return [{ action: base, value: got * OWL + 0.3 }];
  },
  wiseProtection: (v, _w, base) => [{ action: base, value: v.o.hand.length >= 3 ? 1.1 : 0.5 }],
  wiseCompensation: (v, _w, base) => {
    const i = bestCitySite(v);
    if (i === undefined) return [];
    return [{ action: { ...base, settlementIndex: i }, value: VP + 3 - 3 * owlPrice(v) }];
  },
};

// ---------------------------------------------------------------------------
// Abilities and pre-roll moves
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

// Three blind draws for the Grove of Fraternity: the best backs, fullest first.
function fraternityStacks(v: RivalsView): string[] {
  const out: string[] = [];
  const counts = new Map(v.state.rivals.drawStacks.map((st) => [st.id, st.cards.length]));
  const total = [...counts.values()].reduce((a, b) => a + b, 0);
  for (let k = 0; k < Math.min(3, total); k++) {
    const best = bestDrawStack({ ...v, state: { ...v.state, rivals: { ...v.state.rivals, drawStacks: v.state.rivals.drawStacks.map((st) => ({ ...st, cards: st.cards.slice(0, counts.get(st.id)) })) } } });
    if (!best) break;
    out.push(best);
    counts.set(best, (counts.get(best) ?? 1) - 1);
  }
  return out;
}

function groveMove(v: RivalsView, groveId: string, location: RivalsLocation, via?: RivalsLocation): RivalsAiPlay | null {
  const cost = GROVE_OWLS[groveId]! * owlPrice(v);
  const room = v.p.hand.length < 3 + 3 ? 1 : 0.6;
  const fields = (extra: Record<string, unknown>) => (via ? { target: location, ...extra } : extra);
  const at = via ?? location;
  switch (groveId) {
    case 'groveOfFraternity': {
      const stackIds = fraternityStacks(v);
      if (stackIds.length === 0) return null;
      return { action: use(v, at, fields({ params: { stackIds } })), value: 2.4 * room - cost };
    }
    case 'groveOfFreedom': {
      const stackId = bestDrawStack(v);
      if (!stackId) return null;
      return { action: use(v, at, fields({ params: { stackId } })), value: 1.9 * room - cost };
    }
    case 'groveOfGreatForesight':
      return owls(v) >= 4 ? { action: use(v, at, fields({})), value: 1.0 } : null;
    default:
      return null;
  }
}

function mainMoves(v: RivalsView, wants: Wants): RivalsAiPlay[] {
  const out: RivalsAiPlay[] = [];
  for (const x of ownCards(v.p)) {
    const loc = x.loc;
    if (!abilityRules(x.def.id) || !usable(v, loc)) continue;
    if (GROVE_OWLS[x.def.id] !== undefined) {
      const m = groveMove(v, x.def.id, loc);
      if (m) out.push(m);
      continue;
    }
    switch (x.def.id) {
      case 'cole': {
        for (const t of coleTargets(v.state, v.me)) {
          const id = cardAtLocation(v.o, t)?.cardId;
          if (!id) continue;
          const m = groveMove(v, id, t, loc);
          if (m) out.push(m);
        }
        break;
      }
      case 'academyOfSages': {
        // A resource for an owl when we save for an owl price, or the resource is surplus.
        const sage = [...sagesOf(v.p)].sort((a, b) => a.owls - b.owls)[0];
        const give = leastWanted(v, 1, wants)[0];
        if (!sage || sage.owls >= OWL_MAX || !give) break;
        const value = owlPrice(v) + 0.5 - price(v, give);
        out.push({ action: use(v, loc, { giveResources: [give], target: sage.loc }), value });
        break;
      }
      case 'granary': {
        const fields = [...v.o.topRegions.map((r, i) => ({ r, row: 'top' as const, i })), ...v.o.bottomRegions.map((r, i) => ({ r, row: 'bottom' as const, i }))].find(
          (x2) => x2.r.resource === 'wheat' && x2.r.stored === 0,
        );
        if (!fields) break;
        const theirs = rivalsResourcesOf(v.o);
        const want = pickResources(v, { count: 1, min: 0, allowed: RIVALS_RESOURCES.filter((r) => r !== 'wheat' && theirs[r] > 0) }, wants)[0];
        if (!want) break;
        const value = desire(v, want, v.have, roomLeft(v), wants) + 0.3 - price(v, 'wheat');
        out.push({ action: use(v, loc, { target: { at: 'region', row: fields.row, index: fields.i }, resources: [want] }), value });
        break;
      }
      case 'manifesto': {
        const attack = v.p.hand.findIndex((c) => RIVALS_CARDS[c.cardId]?.kind === 'action' && RIVALS_CARDS[c.cardId]?.attack && !c.fresh);
        const owlCost = owls(v) >= 3 ? 3 : 1;
        const params = owls(v) >= 3 ? {} : { params: { attackCard: attack } };
        // (A victory point now: the move the priority tree wants most.)
        const value = VP + 1 - price(v, 'wood') - 2 * price(v, 'gold') - owlCost * OWL - (owlCost === 1 ? 0.8 : 0);
        out.push({ action: use(v, loc, params), value });
        break;
      }
      default:
        break;
    }
  }
  return out;
}

// Grove of Justice (or Cole on the opponent's) before the roll: name the
// event when it's clearly better than the die's average.
function preRoll(v: RivalsView): Action | null {
  const faces = EVENT_DIE_CHOICES.map((f) => ({ f, val: faceValue(v, f) }));
  const avg = (faces.reduce((n, x) => n + x.val, 0) + faces.find((x) => x.f === 'eventCard')!.val) / 6;
  const best = [...faces].sort((a, b) => b.val - a.val)[0]!;
  if (best.val - avg < 2 * owlPrice(v) + 0.2) return null;
  const option = EVENT_DIE_CHOICES.indexOf(best.f);
  for (const x of ownCards(v.p)) {
    if (x.def.id === 'groveOfJustice' && usable(v, x.loc)) {
      const a = use(v, x.loc, { option });
      if (isLegal(v.state, a)) return a;
    }
    if (x.def.id === 'cole' && usable(v, x.loc)) {
      for (const t of coleTargets(v.state, v.me)) {
        const a = use(v, x.loc, { target: t, option });
        if (isLegal(v.state, a)) return a;
      }
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Decisions
// ---------------------------------------------------------------------------

function loseValue(v: RivalsView, event: string): number {
  if (event === 'feud') {
    const ranked = ownCards(v.p)
      .filter((x) => isRivalsBuilding(x.def))
      .map((x) => keepValue(v, x.loc))
      .sort((a, b) => a - b);
    // The holder names the best 3; we lose the least of those.
    return ranked.length === 0 ? 0 : ranked[Math.max(0, ranked.length - 3)]!;
  }
  // Fraternal Feuds: 2 hand cards.
  const vals = v.p.hand.map((c) => handValue(v, c.cardId)).sort((a, b) => b - a);
  return (vals[0] ?? 0) + (vals[1] ?? 0);
}

const DECISIONS: Record<string, (v: RivalsView, head: RivalsPending) => RivalsChooseAction[]> = {
  // Grove of Peace: an owl against an attack is nearly always worth it.
  'eraOfSages.peace': (v) => [choose(v, { use: owls(v) >= 1 }), choose(v, { use: false })],
  'eraOfSages.courage': (v, head) => {
    const event = dataOf<{ event: string }>(head).event;
    const yes = loseValue(v, event) > 2 * owlPrice(v);
    return [choose(v, { use: yes }), choose(v, { use: !yes })];
  },
  'eraOfSages.vigilance': (v, head) => {
    const face = dataOf<{ face: RivalsEventDieFace }>(head).face;
    const yes = faceValue(v, face) < -owlPrice(v) - 0.3;
    return [choose(v, { use: yes }), choose(v, { use: !yes })];
  },
  'eraOfSages.fraternityDraw': (v) => {
    const st = bestDrawStack(v);
    return st ? [choose(v, { stackId: st }), choose(v, {})] : [choose(v, {})];
  },
  // The player looks through the chosen stack.
  'eraOfSages.freedomPick': (v, head) => {
    const stackId = dataOf<{ stackId: string }>(head).stackId;
    const cards = v.state.rivals.drawStacks.find((st) => st.id === stackId)?.cards ?? [];
    const ranked = cards.map((c, i) => ({ i, val: handValue(v, c) })).sort((a, b) => b.val - a.val || a.i - b.i);
    return ranked.map((x) => choose(v, { option: x.i }));
  },
  // The player sees the top 3 event cards: the ones bad for us go under.
  'eraOfSages.groveForesight': (v) => {
    const top = v.state.rivals.eventDeck.slice(-3).reverse();
    const under = top.map((c, i) => ({ c, i })).filter((x) => x.c !== 'yule' && eventCardValue(v, x.c) < -0.5).map((x) => x.i);
    return [choose(v, { params: { under } }), choose(v, { params: { under: [] } })];
  },
  // The player sees the whole event stack: out goes the worst event for us.
  'eraOfSages.greatForesight': (v) => {
    const ranked = v.state.rivals.eventDeck
      .map((c, i) => ({ c, i }))
      .filter((x) => x.c !== 'yule')
      .sort((a, b) => eventCardValue(v, a.c) - eventCardValue(v, b.c) || a.i - b.i);
    return ranked.map((x) => choose(v, { option: x.i }));
  },
  'eraOfSages.wiseProtection': (v) => {
    const stacks = v.state.rivals.drawStacks;
    const ids = v.p.hand.map((c) => (stacks.find((st) => st.set === c.set) ?? stacks[0]!).id);
    return [choose(v, { stackIds: ids })];
  },
  'eraOfSages.famine': (v, head) => {
    const n = dataOf<{ count: number }>(head).count;
    return [choose(v, { resources: leastWanted(v, n) })];
  },
  'eraOfSages.council': (v) => {
    const sages = [...sagesOf(v.p)];
    const wants = wantsOf(v);
    // Resources: the 2 regions beside sages with room we'd like best.
    const regs = sages
      .filter((s) => s.region.stored < 3)
      .map((s) => ({ loc: s.loc, val: Math.max(0, desire(v, s.region.resource, v.have, roomLeft(v), wants)), room: 3 - s.region.stored }))
      .sort((a, b) => b.val - a.val);
    const resSites: RivalsLocation[] = [];
    let resVal = 0;
    for (const r of regs) {
      for (let k = 0; k < r.room && resSites.length < 2; k++) {
        resSites.push(r.loc);
        resVal += r.val;
      }
    }
    const owlSites: RivalsLocation[] = [];
    for (const s of sages.sort((a, b) => a.owls - b.owls)) {
      for (let k = s.owls; k < OWL_MAX && owlSites.length < 2; k++) owlSites.push(s.loc);
    }
    const owlVal = owlSites.length * (owlPrice(v) + 0.1);
    const res = choose(v, { option: 1, sites: resSites });
    const owl = choose(v, { option: 0, sites: owlSites });
    return resVal >= owlVal ? [res, owl] : [owl, res];
  },
  'eraOfSages.courthouse': (v, head) => {
    const { holder, count } = dataOf<{ holder: string; count: number }>(head);
    const hp = v.state.rivals.principalities[holder]!;
    // The cheapest `count` cards the holder can store (2 against a Moneylender).
    const have = { ...v.have };
    const room = Object.fromEntries(RIVALS_RESOURCES.map((r) => [r, storageRoom(hp, r)])) as Record<RivalsResource, number>;
    const picks: RivalsResource[] = [];
    for (let k = 0; k < count; k++) {
      const r = RIVALS_RESOURCES.filter((x) => have[x] > 0 && room[x] > 0).sort((a, b) => price(v, a) - price(v, b))[0];
      if (!r) break;
      picks.push(r);
      have[r] -= 1;
      room[r] -= 1;
    }
    return [choose(v, { resources: picks })];
  },
};

export const ERA_OF_SAGES_AI: RivalsSetAi = {
  set: 'eraOfSages',
  cardValue: CARD_VALUES,
  locationValue: Object.fromEntries(['principalSageWoman', 'barbara', 'frederich', 'michaela', 'peter', 'piet', 'walther'].map((id) => [id, sageLocationValue])),
  actionValue: ACTION_VALUES,
  actionPlays: ACTION_PLAYS,
  decisions: DECISIONS,
  mainMoves,
  preRoll,
};
