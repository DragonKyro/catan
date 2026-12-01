import type { Resource } from '@/game/types';
import { useGameStore } from '@/store/gameStore';
import { SfResourceIcon } from '@/ui/game/starfarers/art/icons';
import { SF_PLANET_PALETTE } from '@/ui/game/starfarers/art/palette';
import './ResourceChip.css';

export const RESOURCE_ICON: Record<Resource, string> = {
  wood: '🌲',
  brick: '🧱',
  sheep: '🐑',
  wheat: '🌾',
  ore: '🪨',
};

export const RESOURCE_LABEL: Record<Resource, string> = {
  wood: 'Wood',
  brick: 'Brick',
  sheep: 'Sheep',
  wheat: 'Wheat',
  ore: 'Ore',
};

// Is the game on screen Catan: Starfarers (its resources are planets:
// Carbon, Ore, Fuel, Food, Goods)? Read at render time.
function starfarersOnScreen(): boolean {
  const g = useGameStore.getState().game;
  return !!(g?.starfarers || g?.starfarersDuel);
}

// The resource's name in the game on screen.
export function resourceLabel(r: Resource): string {
  return starfarersOnScreen() ? SF_PLANET_PALETTE[r].label : RESOURCE_LABEL[r];
}

// The resource's small icon in the game on screen (inline, text-sized).
export function ResourceGlyph({ resource, size = 14 }: { resource: Resource; size?: number }) {
  const starfarers = useGameStore((s) => !!(s.game?.starfarers || s.game?.starfarersDuel));
  return starfarers ? (
    <SfResourceIcon resource={resource} size={size} title={SF_PLANET_PALETTE[resource].label} />
  ) : (
    <>{RESOURCE_ICON[resource]}</>
  );
}

interface Props {
  resource: Resource;
  count?: number;
  size?: 'sm' | 'md' | 'lg';
  dimmed?: boolean;
}

export function ResourceChip({ resource, count, size = 'md', dimmed }: Props) {
  // Catan: Starfarers draws the five resources as planets (Carbon, Ore, Fuel,
  // Food, Goods), so its dialogs and offers match the board.
  const starfarers = useGameStore((s) => !!(s.game?.starfarers || s.game?.starfarersDuel));
  if (starfarers) {
    const p = SF_PLANET_PALETTE[resource];
    return (
      <span
        className={`rchip rchip-sf rchip-${size}${dimmed ? ' rchip-dim' : ''}`}
        style={{ ['--sf-res' as string]: p.swatch }}
        title={p.label}
      >
        <SfResourceIcon resource={resource} size={size === 'sm' ? 13 : size === 'lg' ? 20 : 16} />
        {count !== undefined && <span className="rchip-count">{count}</span>}
      </span>
    );
  }
  return (
    <span className={`rchip rchip-${resource} rchip-${size}${dimmed ? ' rchip-dim' : ''}`}>
      <span className="rchip-icon" aria-hidden>{RESOURCE_ICON[resource]}</span>
      {count !== undefined && <span className="rchip-count">{count}</span>}
    </span>
  );
}
