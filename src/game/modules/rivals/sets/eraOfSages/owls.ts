import type { PlayerId, RivalsLocation, RivalsPrincipality, RivalsRegion } from '../../../../types';
import { RIVALS_CARDS } from '../../catalogue';
import { patchPrincipality, type RivalsGame } from '../../state';

// The Era of Sages' owls (wisdom points): each sage (a region expansion of
// kind 'unitSage') holds 0-3 owls in `expansion.stored` — its rotation
// level. Owls aren't resources: no trade, no Brigand Attack.

export const OWL_MAX = 3;

export type SageLoc = { at: 'region'; row: 'top' | 'bottom'; index: number };

export interface SageInfo {
  loc: SageLoc;
  cardId: string;
  owls: number;
  region: RivalsRegion;
}

// A player's own sages, top row then bottom row.
export function sagesOf(p: RivalsPrincipality): SageInfo[] {
  const out: SageInfo[] = [];
  const scan = (row: 'top' | 'bottom', regs: RivalsRegion[]) =>
    regs.forEach((region, index) => {
      const ex = region.expansion;
      if (!ex || ex.owner !== undefined || RIVALS_CARDS[ex.cardId]?.kind !== 'unitSage') return;
      out.push({ loc: { at: 'region', row, index }, cardId: ex.cardId, owls: ex.stored ?? 0, region });
    });
  scan('top', p.topRegions);
  scan('bottom', p.bottomRegions);
  return out;
}

export function owlsOf(p: RivalsPrincipality): number {
  return sagesOf(p).reduce((n, s) => n + s.owls, 0);
}

export function owlRoom(p: RivalsPrincipality): number {
  return sagesOf(p).reduce((n, s) => n + (OWL_MAX - s.owls), 0);
}

export function isSageAt(p: RivalsPrincipality, loc: RivalsLocation): boolean {
  if ('at' in loc && loc.at === 'region') {
    const ex = (loc.row === 'top' ? p.topRegions : p.bottomRegions)[loc.index]?.expansion;
    return !!ex && ex.owner === undefined && RIVALS_CARDS[ex.cardId]?.kind === 'unitSage';
  }
  return false;
}

function withOwls(p: RivalsPrincipality, loc: SageLoc, owls: number): RivalsPrincipality {
  const upd = (regs: RivalsRegion[]) =>
    regs.map((reg, i) => (i === loc.index && reg.expansion ? { ...reg, expansion: { ...reg.expansion, stored: owls } } : reg));
  return loc.row === 'top' ? { ...p, topRegions: upd(p.topRegions) } : { ...p, bottomRegions: upd(p.bottomRegions) };
}

// Add owls to one sage (up to 3): the new state and how many it took.
export function addOwlsAt(state: RivalsGame, pid: PlayerId, loc: RivalsLocation, n: number): [RivalsGame, number] {
  const p = state.rivals.principalities[pid]!;
  if (!isSageAt(p, loc)) throw new Error('Pick one of your sages');
  const s = sagesOf(p).find((x) => x.loc.row === (loc as SageLoc).row && x.loc.index === (loc as SageLoc).index)!;
  const add = Math.max(0, Math.min(n, OWL_MAX - s.owls));
  if (add === 0) return [state, 0];
  return [patchPrincipality(state, pid, (pr) => withOwls(pr, s.loc, s.owls + add)), add];
}

// Owls handed out one at a time to `targets` (a sage may be named more
// than once); an owl with no room is forfeited. With no targets, to the
// sages with the most room first.
export function distributeOwls(state: RivalsGame, pid: PlayerId, n: number, targets?: readonly RivalsLocation[]): [RivalsGame, number] {
  let next = state;
  let got = 0;
  if (targets && targets.length > 0) {
    for (const t of targets.slice(0, n)) {
      let k: number;
      [next, k] = addOwlsAt(next, pid, t, 1);
      got += k;
    }
    return [next, got];
  }
  for (let i = 0; i < n; i++) {
    const roomiest = [...sagesOf(next.rivals.principalities[pid]!)].sort((a, b) => a.owls - b.owls)[0];
    if (!roomiest || roomiest.owls >= OWL_MAX) break;
    let k: number;
    [next, k] = addOwlsAt(next, pid, roomiest.loc, 1);
    got += k;
  }
  return [next, got];
}

// Pay `n` owls, from the sages holding the most first (throws if short).
export function payOwls(state: RivalsGame, pid: PlayerId, n: number): RivalsGame {
  if (n <= 0) return state;
  if (owlsOf(state.rivals.principalities[pid]!) < n) throw new Error(`You need ${n} owl${n === 1 ? '' : 's'}`);
  let next = state;
  for (let i = 0; i < n; i++) {
    const fullest = [...sagesOf(next.rivals.principalities[pid]!)].sort((a, b) => b.owls - a.owls)[0]!;
    next = patchPrincipality(next, pid, (pr) => withOwls(pr, fullest.loc, fullest.owls - 1));
  }
  return next;
}

export function owlWord(n: number): string {
  return `${n} owl${n === 1 ? '' : 's'}`;
}
