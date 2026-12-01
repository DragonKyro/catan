import type { PlayerId, RivalsPrincipality } from '../../../../types';
import { patchPrincipality, type RivalsGame } from '../../state';

// The Era of Prosperity's stars (contentment points): kept on the player's
// own Public Feeling marker card, 0-3 (`card.stored`, its rotation, "like
// the resources on the regions"). Stars aren't resources: no trade, no
// Brigand Attack.

export const STAR_MAX = 3;

export function publicFeelingIndex(p: RivalsPrincipality): number {
  return (p.markers ?? []).findIndex((m) => m.card.cardId === 'publicFeeling' && m.card.owner === undefined);
}

export function hasPublicFeeling(p: RivalsPrincipality): boolean {
  return publicFeelingIndex(p) >= 0;
}

export function starsOf(p: RivalsPrincipality): number {
  const i = publicFeelingIndex(p);
  return i < 0 ? 0 : (p.markers![i]!.card.stored ?? 0);
}

export function starRoom(p: RivalsPrincipality): number {
  return hasPublicFeeling(p) ? STAR_MAX - starsOf(p) : 0;
}

function withStars(p: RivalsPrincipality, stars: number): RivalsPrincipality {
  const i = publicFeelingIndex(p);
  if (i < 0) return p;
  return { ...p, markers: p.markers!.map((m, k) => (k === i ? { ...m, card: { ...m.card, stored: stars } } : m)) };
}

// Add up to `n` stars (what doesn't fit is forfeited): the state and how many.
export function addStars(state: RivalsGame, pid: PlayerId, n: number): [RivalsGame, number] {
  const p = state.rivals.principalities[pid]!;
  const add = Math.max(0, Math.min(n, starRoom(p)));
  if (add === 0) return [state, 0];
  return [patchPrincipality(state, pid, (pr) => withStars(pr, starsOf(pr) + add)), add];
}

export function payStars(state: RivalsGame, pid: PlayerId, n: number): RivalsGame {
  if (n <= 0) return state;
  if (starsOf(state.rivals.principalities[pid]!) < n) throw new Error(`You need ${starWord(n)}`);
  return patchPrincipality(state, pid, (pr) => withStars(pr, starsOf(pr) - n));
}

export function starWord(n: number): string {
  return `${n} star${n === 1 ? '' : 's'}`;
}
