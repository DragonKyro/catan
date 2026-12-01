// Test-only helpers for The Rivals for Catan: a real game, then edited
// (resources, placed cards, hands), with the dice and the event die pinned by
// choosing the RNG state. Not imported by production code.
import type {
  Action,
  PlayerId,
  RivalsCardRef,
  RivalsEventDieFace,
  RivalsPrincipality,
  RivalsResource,
  RivalsScenarioId,
  RivalsSlotId,
  RivalsState,
  RivalsThemeSet,
} from '../../types';
import { RIVALS_RESOURCES } from '../../types';
import { createGame } from '../../createGame';
import { applyAction } from '../../engine';
import { rngInt, rollDie } from '../../rng';
import { RIVALS_CARDS, RIVALS_EVENT_DEFS, RIVALS_EVENT_DIE_FACES, RIVALS_EXPANSION_ID, type RivalsCardDef, type RivalsEventDef } from './catalogue';
import { RIVALS_SET_DATA } from './sets/registry';
import type { RivalsGame } from './state';

export type G = RivalsGame;
export const P0: PlayerId = 'p0';
export const P1: PlayerId = 'p1';

export function game(scenarioId: RivalsScenarioId = 'introductory', seed = 1): G {
  return createGame({
    playerNames: ['Red', 'Blue'],
    seed,
    settings: { expansions: [RIVALS_EXPANSION_ID], rivalsScenarioId: scenarioId },
    randomizeTurnOrder: false,
  }) as G;
}

export function act(s: G, a: Action): G {
  return applyAction(s, a) as G;
}

export function patchR(s: G, fn: (r: RivalsState) => RivalsState): G {
  return { ...s, rivals: fn(s.rivals) };
}

export function patchP(s: G, pid: PlayerId, fn: (p: RivalsPrincipality) => RivalsPrincipality): G {
  return patchR(s, (r) => ({ ...r, principalities: { ...r.principalities, [pid]: fn(r.principalities[pid]!) } }));
}

export const prin = (s: G, pid: PlayerId) => s.rivals.principalities[pid]!;
export const idx = (pid: PlayerId) => (pid === P0 ? 0 : 1);

// Theme Games: the set-up decisions (top 3 of a Basic stack each, regions kept).
export function afterSetup(s: G): G {
  if (s.phase !== 'rivalsSetup') return s;
  s = act(s, { type: 'rivalsChoose', playerId: P0, stackId: 'basic-1', cardIndices: [0, 1, 2] });
  s = act(s, { type: 'rivalsChoose', playerId: P1, stackId: 'basic-2', cardIndices: [0, 1, 2] });
  s = act(s, { type: 'rivalsChoose', playerId: P0 });
  return act(s, { type: 'rivalsChoose', playerId: P1 });
}

export function onTurn(s: G, pid: PlayerId, phase: G['phase']): G {
  return patchR(
    { ...s, phase, currentPlayerIndex: idx(pid), turnHolderIndex: idx(pid), hasRolledThisTurn: phase !== 'rollOrPlayKnight' },
    (r) => {
      const { resumePhase: _drop, ...rest } = r;
      return { ...rest, pending: [] };
    },
  );
}

export const inMain = (s: G, pid: PlayerId = P0) => onTurn(s, pid, 'main');

// Exactly these resources (everything else 0).
export function setRes(s: G, pid: PlayerId, res: Partial<Record<RivalsResource, number>>): G {
  return patchP(s, pid, (p) => {
    const left: Record<RivalsResource, number> = { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 0, gold: 0, ...res };
    const fill = (regs: RivalsPrincipality['topRegions']) =>
      regs.map((reg) => {
        const n = Math.min(3, left[reg.resource]);
        left[reg.resource] -= n;
        return { ...reg, stored: n };
      });
    const out = { ...p, topRegions: fill(p.topRegions), bottomRegions: fill(p.bottomRegions) };
    for (const r of RIVALS_RESOURCES) if (left[r] > 0) throw new Error(`No room for ${left[r]} ${r}`);
    return out;
  });
}

export function place(s: G, pid: PlayerId, settlementIndex: number, slot: RivalsSlotId, cardId: string, set: RivalsThemeSet = 'basic', extra: { fromFaceUp?: boolean; underneath?: string } = {}): G {
  return patchP(s, pid, (p) => ({
    ...p,
    settlements: p.settlements.map((n, i) => (i === settlementIndex ? { ...n, slots: { ...n.slots, [slot]: { cardId, set, ...extra } } } : n)),
  }));
}

export function makeCities(s: G, pid: PlayerId, indices: number[]): G {
  return patchP(s, pid, (p) => ({ ...p, settlements: p.settlements.map((n, i) => (indices.includes(i) ? { ...n, isCity: true } : n)) }));
}

// Another settlement on the right with two empty regions.
export function addSettlement(s: G, pid: PlayerId): G {
  return patchP(s, pid, (p) => {
    const n = p.settlements.length;
    return {
      ...p,
      settlements: [...p.settlements, { id: `${pid}-x${n}`, isCity: false, slots: {} }],
      topRegions: [...p.topRegions, { id: `${pid}-xt${n}`, resource: 'wood', die: 1, stored: 0 }],
      bottomRegions: [...p.bottomRegions, { id: `${pid}-xb${n}`, resource: 'brick', die: 1, stored: 0 }],
    };
  });
}

export function setHand(s: G, pid: PlayerId, cards: Array<string | RivalsCardRef>): G {
  return patchP(s, pid, (p) => ({ ...p, hand: cards.map((c) => (typeof c === 'string' ? { cardId: c, set: 'basic' as const } : c)) }));
}

export function rngFor(test: (state: number) => boolean): number {
  for (let st = 1; st < 1_000_000; st++) if (test(st)) return st;
  throw new Error('No RNG state found');
}

export const rngForFace = (face: RivalsEventDieFace) => rngFor((st) => RIVALS_EVENT_DIE_FACES[rngInt(st, 6)[0]] === face);
export const rngForDefenceDie = (die: number) => rngFor((st) => rollDie(st)[0] === die);

// Roll for `pid` with the production die and the event die pinned (and,
// for an event card, that card on top of the event deck).
export function roll(s: G, pid: PlayerId, die: number, face: RivalsEventDieFace, eventCard?: string): G {
  s = onTurn({ ...s, rngState: rngForFace(face) }, pid, 'rollOrPlayKnight');
  s = patchR(s, (r) => ({ ...r, forcedProductionDie: die, ...(eventCard ? { eventDeck: [...r.eventDeck, eventCard] } : {}) }));
  return act(s, { type: 'rollDice', playerId: pid, dice: [die, 1] });
}

// Test-only card definitions (and event faces), added to the merged
// catalogue for the duration of a test file; returns the undo.
export function addFakeCards(defs: Record<string, RivalsCardDef>, events: Record<string, RivalsEventDef> = {}): () => void {
  Object.assign(RIVALS_CARDS, defs);
  Object.assign(RIVALS_EVENT_DEFS, events);
  return () => {
    for (const id of Object.keys(defs)) delete RIVALS_CARDS[id];
    for (const id of Object.keys(events)) delete RIVALS_EVENT_DEFS[id];
  };
}

// Mark Theme Sets ready (their cards may be empty) for a test; returns the undo.
export function withReadySets(ids: RivalsThemeSet[]): () => void {
  const was = ids.map((id) => [id, RIVALS_SET_DATA[id].ready] as const);
  for (const id of ids) (RIVALS_SET_DATA[id] as { ready: boolean }).ready = true;
  return () => {
    for (const [id, r] of was) (RIVALS_SET_DATA[id] as { ready: boolean }).ready = r;
  };
}

// Exactly these Theme Sets ready (default: the base game's three), whichever
// sets are finished — for tests of the Duel's set choice; returns the undo.
export function withOnlyReadySets(ids: RivalsThemeSet[] = ['eraOfGold', 'eraOfTurmoil', 'eraOfProgress']): () => void {
  const all = Object.keys(RIVALS_SET_DATA).filter((id) => id !== 'basic') as RivalsThemeSet[];
  const was = all.map((id) => [id, RIVALS_SET_DATA[id].ready] as const);
  for (const id of all) (RIVALS_SET_DATA[id] as { ready: boolean }).ready = ids.includes(id);
  return () => {
    for (const [id, r] of was) (RIVALS_SET_DATA[id] as { ready: boolean }).ready = r;
  };
}
