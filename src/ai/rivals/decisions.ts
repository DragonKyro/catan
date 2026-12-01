import type { Action, RivalsChooseAction, RivalsPending, RivalsRegion, RivalsResource, RivalsThemeSet } from '@/game/types';
import { RIVALS_RESOURCES } from '@/game/types';
import { RIVALS_CARDS, RIVALS_THEME_DRAW_CARDS } from '@/game/modules/rivals/catalogue';
import { buildingsOf } from '@/game/modules/rivals/core';
import { expandEntries } from '@/game/modules/rivals/init';
import { isRivalsBuilding, placedCardsOf, rivalsResourcesOf } from '@/game/modules/rivals/state';
import { aiDecision } from './sets';
import { cardDef, firstLegal, type RivalsView } from './view';
import { pickResources } from './plan';
import { handValue, keepValue, meanValue, opponentView, resWeight } from './value';

// Answers to every decision the Rivals engine asks (`rivals.pending`):
// resource picks, which card to lose, Feud / Traitor / Fraternal Feuds,
// Sebastian, the Theme Games' set-up (starting hand, regions), the Duel's
// Theme Set choice, and — through the AI registry (./sets) — the
// expansions' own decisions.

function choose(v: RivalsView, fields: Omit<RivalsChooseAction, 'type' | 'playerId'>): RivalsChooseAction {
  return { type: 'rivalsChoose', playerId: v.me, ...fields };
}

export function answerDecision(v: RivalsView, head: RivalsPending): Action {
  const candidates = decisionCandidates(v, head);
  return firstLegal(v.state, candidates) ?? candidates[candidates.length - 1]!;
}

function decisionCandidates(v: RivalsView, head: RivalsPending): RivalsChooseAction[] {
  switch (head.kind) {
    case 'resources': {
      const stock = head.fromPlayer ? rivalsResourcesOf(v.state.rivals.principalities[head.fromPlayer]!) : undefined;
      const picks = pickResources(v, { count: head.count, min: head.min, allowed: head.allowed, stock, goldEach: head.goldEach });
      const out = [choose(v, { resources: picks })];
      // Fallbacks: any legal pick of the minimum size.
      const allowed = (head.allowed ?? RIVALS_RESOURCES).filter((r) => !stock || stock[r] > 0);
      for (const r of allowed) out.push(choose(v, { resources: Array<RivalsResource>(head.min).fill(r) }));
      return out;
    }
    case 'loseCard': {
      const ranked = [...head.options].sort((a, b) => keepValue(v, a) - keepValue(v, b));
      const out: RivalsChooseAction[] = [];
      if (head.payGold) {
        const cheapest = ranked[0] ? keepValue(v, ranked[0]) : 0;
        const goldCost = head.payGold * (resWeight(v, 'gold') + 0.2);
        if (goldCost <= cheapest) out.push(choose(v, { payGold: true }));
      }
      for (const site of ranked) out.push(choose(v, { site }));
      if (head.payGold) out.push(choose(v, { payGold: true }));
      return out;
    }
    case 'feudSelect': {
      // Name their 3 most valuable buildings: they'll lose the least of those.
      const ov = opponentView(v);
      const buildings = buildingsOf(ov.p).sort((a, b) => keepValue(ov, b) - keepValue(ov, a));
      return [choose(v, { sites: buildings.slice(0, 3) })];
    }
    case 'handPick': {
      // The picker may look at the victim's hand.
      const victim = v.state.rivals.principalities[head.victimId]!;
      if (head.reason === 'traitor') {
        const ranked = victim.hand.map((c, i) => ({ i, val: handValue(v, c.cardId) })).sort((a, b) => b.val - a.val || a.i - b.i);
        return [choose(v, { handIndices: ranked.length > 0 ? [ranked[0]!.i] : [] }), choose(v, { handIndices: [] })];
      }
      const ov = opponentView(v, true);
      const ranked = victim.hand.map((c, i) => ({ i, val: handValue(ov, c.cardId) })).sort((a, b) => b.val - a.val || a.i - b.i);
      const idx = ranked.slice(0, Math.min(2, victim.hand.length)).map((x) => x.i);
      const stackIds = idx.map((i) => {
        const set = victim.hand[i]!.set;
        const stacks = v.state.rivals.drawStacks.filter((st) => st.set === set);
        return (stacks[0] ?? v.state.rivals.drawStacks[0]!).id;
      });
      return [choose(v, { handIndices: idx, stackIds })];
    }
    case 'sebastian':
      return [choose(v, { use: sebastianHelps(v, head.event) }), choose(v, { use: false })];
    case 'startingHand':
      return [startingHand(v)];
    case 'arrangeRegions':
      return [arrangeRegions(v), choose(v, {})];
    case 'placeRegions':
      return [choose(v, { use: swapNewRegions(v, head.regionIndex) }), choose(v, { use: false })];
    case 'duelSet':
      return duelSetChoice(v, head.options);
    case 'set':
      // The expansions' decisions: their set's AI; else an empty answer.
      return [...(aiDecision(v, head) ?? []), choose(v, {})];
  }
}

// The Duel of the Princes: the Theme Set whose (plain, no half moon) cards
// are worth most to us, judged from the card lists alone.
function duelSetChoice(v: RivalsView, options: readonly RivalsThemeSet[]): RivalsChooseAction[] {
  const ranked = options
    .map((set, i) => {
      const entries = RIVALS_THEME_DRAW_CARDS[set as keyof typeof RIVALS_THEME_DRAW_CARDS] ?? [];
      const cards = expandEntries(entries, { halfMoon: false, faceUp: true });
      return { set, i, value: meanValue(cards.map((c) => handValue(v, c))) };
    })
    .sort((a, b) => b.value - a.value || a.i - b.i);
  return ranked.map((r) => choose(v, { set: r.set }));
}

// A new settlement's 2 regions: put each beside a region of the same type in
// its row when that's possible (one production booster then covers both).
function swapNewRegions(v: RivalsView, i: number): boolean {
  const top = v.p.topRegions;
  const bottom = v.p.bottomRegions;
  const neighbor = i === 0 ? 1 : i - 1;
  const score = (t: RivalsRegion, b: RivalsRegion) =>
    (t.resource === top[neighbor]?.resource ? 1 : 0) + (b.resource === bottom[neighbor]?.resource ? 1 : 0);
  const t = top[i];
  const b = bottom[i];
  if (!t || !b) return false;
  return score(b, t) > score(t, b);
}

// Play Sebastian when the event would hurt.
function sebastianHelps(v: RivalsView, event: 'riots' | 'feud' | 'fraternalFeuds'): boolean {
  if (event === 'feud') return placedCardsOf(v.p).some((x) => isRivalsBuilding(x.def));
  if (event === 'fraternalFeuds') return v.p.hand.filter((c) => c.cardId !== 'sebastian').some((c) => handValue(v, c.cardId) >= 0.8);
  // Riots: worth it when we'd lose a unit or pay 2 gold.
  const units = placedCardsOf(v.p).filter(
    (x) => (x.def.kind === 'unitHero' || x.def.kind === 'unitTradeShip' || x.def.kind === 'unitOther') && ((x.def.strength ?? 0) > 0 || (x.def.commerce ?? 0) > 0),
  ).length;
  const gold = units > 2 ? 2 : 1;
  return v.have.gold < gold || gold >= 2;
}

// Theme Games: pick the 3 best cards of a Basic Set stack (keeping its
// order). The rulebook doesn't stop a player looking at each Basic Set stack
// before choosing one (the UI shows a human every stack too), so we compare
// the stacks' best 3.
function startingHand(v: RivalsView): RivalsChooseAction {
  const best3 = (cards: readonly string[]) => {
    const ranked = cards.map((cardId, i) => ({ i, cardId, val: handValue(v, cardId) })).sort((a, b) => b.val - a.val || a.i - b.i);
    const picked: Array<{ i: number; val: number }> = [];
    const ids = new Set<string>();
    for (const c of ranked) {
      if (picked.length >= 3) break;
      // One copy of a (1x) card is enough.
      if (RIVALS_CARDS[c.cardId]?.unique && ids.has(c.cardId)) continue;
      picked.push(c);
      ids.add(c.cardId);
    }
    for (const c of ranked) {
      if (picked.length >= Math.min(3, cards.length)) break;
      if (!picked.some((x) => x.i === c.i)) picked.push(c);
    }
    return { indices: picked.map((x) => x.i).sort((a, b) => a - b), value: picked.reduce((n, x) => n + x.val, 0) };
  };
  let best: { stackId: string; indices: number[]; value: number } | null = null;
  for (const st of v.state.rivals.drawStacks) {
    if (st.set !== 'basic' || st.cards.length === 0) continue;
    const pick = best3(st.cards);
    if (!best || pick.value > best.value + 1e-9) best = { stackId: st.id, ...pick };
  }
  const fallback = v.state.rivals.drawStacks.find((st) => st.set === 'basic')!;
  return choose(v, { stackId: best?.stackId ?? fallback.id, cardIndices: best?.indices ?? [0, 1, 2] });
}

// Theme Games: a production booster in hand wants its region in the middle
// of its row (beside both settlements), so it can go above or below either.
function arrangeRegions(v: RivalsView): RivalsChooseAction {
  const top = [...v.p.topRegions];
  const bottom = [...v.p.bottomRegions];
  const boosts = v.p.hand.map((c) => cardDef(c.cardId)?.boostResource).filter((r): r is RivalsResource => !!r);
  let changed = false;
  const middleTaken = { top: false, bottom: false };
  for (const r of boosts) {
    for (const [name, row] of [['top', top], ['bottom', bottom]] as const) {
      const i = row.findIndex((reg) => reg.resource === r);
      if (i < 0 || middleTaken[name]) continue;
      if (i !== 1) {
        const tmp: RivalsRegion = row[1]!;
        row[1] = row[i]!;
        row[i] = tmp;
        changed = true;
      }
      middleTaken[name] = true;
    }
  }
  if (!changed) return choose(v, {});
  return choose(v, { top: top.map((r) => r.id), bottom: bottom.map((r) => r.id) });
}

