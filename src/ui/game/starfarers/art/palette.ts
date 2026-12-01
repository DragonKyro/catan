// Colours and small helpers shared by the Starfarers art.
//
// The engine keeps Starfarers resources under the base game's keys
// (`SF_RESOURCE_LABELS` in the module's constants): wood = Carbon (blue
// planets), ore = Ore (red), brick = Fuel (orange / yellow), wheat = Food
// (green), sheep = Goods (multicolour). The Duel names them directly
// (`SfdResource`); `duelKey` maps those onto the same palette.

import type { PlayerColor, Resource, SfdResource } from '@/game/types';
import { PLAYER_COLOR_HEX } from '@/ui/shared/playerColors';

export interface PlanetPalette {
  // Gradient stops, lit side to the shadowed limb.
  light: string;
  mid: string;
  dark: string;
  // Atmosphere rim / glow.
  rim: string;
  // A flat swatch for chips and pips.
  swatch: string;
  label: string;
}

export const SF_PLANET_PALETTE: Record<Resource, PlanetPalette> = {
  wood: { light: '#9fd2ff', mid: '#2f7fe0', dark: '#0c2f78', rim: '#7cc4ff', swatch: '#2f7fe0', label: 'Carbon' },
  ore: { light: '#ff9a84', mid: '#d8402f', dark: '#5e130e', rim: '#ff7a63', swatch: '#d8402f', label: 'Ore' },
  brick: { light: '#ffe07a', mid: '#f59a1b', dark: '#8a3b05', rim: '#ffc252', swatch: '#f59a1b', label: 'Fuel' },
  wheat: { light: '#a9f08a', mid: '#3fb24f', dark: '#0f4d1f', rim: '#8fe48a', swatch: '#3fb24f', label: 'Food' },
  sheep: { light: '#ffd1f0', mid: '#c45bc0', dark: '#4a1a63', rim: '#f6a5e6', swatch: '#c45bc0', label: 'Goods' },
};

// Engine resource order for display (Carbon, Ore, Fuel, Food, Goods — the
// order of the Starfarers resource cards).
export const SF_RESOURCE_ORDER: readonly Resource[] = ['wood', 'ore', 'brick', 'wheat', 'sheep'];

const DUEL_KEY: Record<SfdResource, Resource> = {
  carbon: 'wood',
  ore: 'ore',
  fuel: 'brick',
  food: 'wheat',
  goods: 'sheep',
};

export function duelKey(r: SfdResource): Resource {
  return DUEL_KEY[r];
}

export function playerHex(c: PlayerColor): string {
  return PLAYER_COLOR_HEX[c] ?? '#cccccc';
}

function luminance(hex: string): number {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0]! + 0.7152 * ch[1]! + 0.0722 * ch[2]!;
}

// Outline for a player-coloured piece on the dark board: light pieces get a
// near-black edge, dark ones (black, brown, maroon, forest, purple) a pale
// one, so every colour stays separable from the starfield and each other.
export function pieceOutline(c: PlayerColor): string {
  return luminance(playerHex(c)) < 0.12 ? '#eef2ff' : '#070b1a';
}

// Number discs: 6 and 8 in red, the rest in ink (as on the base game's tokens).
export function isHotNumber(n: number | null | undefined): boolean {
  return n === 6 || n === 8;
}

// Two-dice ways to roll `n` (pips under a number disc).
export function pipsFor(n: number): number {
  return n >= 2 && n <= 12 ? 6 - Math.abs(7 - n) : 0;
}
