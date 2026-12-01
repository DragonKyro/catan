// SVG pieces for the Starfarers space map: planets with their number discs
// (or face-down discs / obstacle tokens), colony sites with colonies and
// spaceports, and ships. They use the symbols in SpaceDefs.tsx and must be
// drawn inside an <svg> that mounts <SpaceDefs />.

import type { KeyboardEvent, MouseEvent } from 'react';
import type { PlayerColor, Resource, SfDiscIcon, SfObstacleKind, SfShipKind } from '@/game/types';
import { PLANET_BOX_SCALE, planetSymbolId } from './SpaceDefs';
import { SF_PLANET_PALETTE, isHotNumber, pieceOutline, pipsFor, playerHex } from './palette';

const FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";

// Click + keyboard props for an SVG target (only when it has a handler).
function clickProps(onClick: (() => void) | undefined, label: string) {
  if (!onClick) return {};
  return {
    role: 'button',
    tabIndex: 0,
    'aria-label': label,
    style: { cursor: 'pointer' },
    onClick: (e: MouseEvent) => {
      e.stopPropagation();
      onClick();
    },
    onKeyDown: (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onClick();
      }
    },
  } as const;
}

// ---------------------------------------------------------------------------
// Number disc
// ---------------------------------------------------------------------------

export function NumberDisc({ x, y, r, n, n2 }: { x: number; y: number; r: number; n: number; n2?: number | null }) {
  const double = n2 != null;
  const hot = isHotNumber(n) || (double && isHotNumber(n2));
  const pips = double ? 0 : pipsFor(n);
  const pipR = r * 0.085;
  const pipGap = r * 0.24;
  const ink = hot ? '#c62828' : '#141a33';
  return (
    <g pointerEvents="none">
      <circle cx={x} cy={y} r={r} fill="#f6f1e1" stroke="#0b1024" strokeWidth={r * 0.14} />
      <text
        x={x}
        y={y + r * (double ? 0.08 : 0.14)}
        textAnchor="middle"
        dominantBaseline="middle"
        fontFamily={FONT}
        fontWeight={800}
        fontSize={r * (double ? 0.72 : n >= 10 ? 0.98 : 1.1)}
        letterSpacing={double ? -r * 0.04 : undefined}
        fill={ink}
      >
        {double ? `${n}/${n2}` : n}
      </text>
      {Array.from({ length: pips }, (_, i) => (
        <circle key={i} cx={x + (i - (pips - 1) / 2) * pipGap} cy={y + r * 0.66} r={pipR} fill={ink} />
      ))}
    </g>
  );
}

// A face-down disc on an unexplored system: the number stays hidden, only
// the icon on its back shows (triangle / square / circle; the far sectors'
// starred versions add a star). Unknown icon: a question mark.
function FaceDownDisc({ x, y, r, icon }: { x: number; y: number; r: number; icon?: SfDiscIcon }) {
  const k = r * 0.5;
  const shape = (() => {
    switch (icon) {
      case 'triangle':
      case 'triangleStar':
        return <polygon points={`${x},${y - k * 1.05} ${x + k * 0.95},${y + k * 0.62} ${x - k * 0.95},${y + k * 0.62}`} />;
      case 'square':
      case 'squareStar':
        return <rect x={x - k * 0.72} y={y - k * 0.72} width={k * 1.44} height={k * 1.44} rx={k * 0.12} />;
      case 'circle':
        return <circle cx={x} cy={y} r={k * 0.8} />;
      case 'hexStar':
        return (
          <polygon
            points={Array.from({ length: 6 }, (_, i) => {
              const a = (Math.PI / 3) * i - Math.PI / 2;
              return `${(x + Math.cos(a) * k * 0.88).toFixed(2)},${(y + Math.sin(a) * k * 0.88).toFixed(2)}`;
            }).join(' ')}
          />
        );
      default:
        return null;
    }
  })();
  const starred = icon === 'triangleStar' || icon === 'squareStar' || icon === 'hexStar';
  return (
    <g pointerEvents="none">
      <circle cx={x} cy={y} r={r} fill="#16204a" stroke="#a9c2ff" strokeWidth={r * 0.12} />
      {shape ? (
        <g fill="none" stroke="#dbe6ff" strokeWidth={r * 0.13} strokeLinejoin="round">
          {shape}
          {starred && <circle cx={x} cy={y + (icon === 'triangleStar' ? k * 0.12 : 0)} r={k * 0.2} fill="#dbe6ff" stroke="none" />}
        </g>
      ) : (
        <text x={x} y={y + r * 0.06} textAnchor="middle" dominantBaseline="middle" fontFamily={FONT} fontWeight={800} fontSize={r * 1.05} fill="#dbe6ff">
          ?
        </text>
      )}
    </g>
  );
}

// Pirate base (hexagon, cannons to beat), ice planet (frost, freight pods to
// terraform) and artifact (violet crystal). The number is what it takes.
export function ObstacleToken({ x, y, r, kind, req }: { x: number; y: number; r: number; kind: SfObstacleKind; req: number }) {
  const text = (fill: string) => (
    <text
      x={x}
      y={y + r * 0.08}
      textAnchor="middle"
      dominantBaseline="middle"
      fontFamily={FONT}
      fontWeight={800}
      fontSize={r * 1.05}
      fill={fill}
      stroke={fill === '#ffffff' ? '#3b0b12' : 'none'}
      strokeWidth={r * 0.06}
      paintOrder="stroke"
    >
      {req}
    </text>
  );
  if (kind === 'pirate') {
    const hex = Array.from({ length: 6 }, (_, i) => {
      const a = (Math.PI / 3) * i - Math.PI / 2;
      return `${(x + Math.cos(a) * r * 1.12).toFixed(2)},${(y + Math.sin(a) * r * 1.12).toFixed(2)}`;
    }).join(' ');
    return (
      <g pointerEvents="none">
        <polygon points={hex} fill="#3d0a12" stroke="#ff6a55" strokeWidth={r * 0.13} strokeLinejoin="round" />
        {/* crossed bones behind the number */}
        <path
          d={`M${x - r * 0.6} ${y - r * 0.6} L${x + r * 0.6} ${y + r * 0.6} M${x + r * 0.6} ${y - r * 0.6} L${x - r * 0.6} ${y + r * 0.6}`}
          stroke="#ffffff"
          strokeOpacity="0.22"
          strokeWidth={r * 0.22}
          strokeLinecap="round"
        />
        {text('#ffffff')}
      </g>
    );
  }
  if (kind === 'ice') {
    return (
      <g pointerEvents="none">
        <circle cx={x} cy={y} r={r * 1.06} fill="#e2f6ff" stroke="#5cc3f5" strokeWidth={r * 0.13} />
        <path
          d={[0, 60, 120]
            .map((deg) => {
              const a = (deg * Math.PI) / 180;
              const dx = Math.cos(a) * r * 0.85;
              const dy = Math.sin(a) * r * 0.85;
              return `M${x - dx} ${y - dy} L${x + dx} ${y + dy}`;
            })
            .join(' ')}
          stroke="#8fd6f7"
          strokeWidth={r * 0.1}
          strokeLinecap="round"
        />
        {text('#0b3a66')}
      </g>
    );
  }
  const d = r * 1.18;
  return (
    <g pointerEvents="none">
      <polygon
        points={`${x},${y - d} ${x + d * 0.8},${y} ${x},${y + d} ${x - d * 0.8},${y}`}
        fill="#3a1660"
        stroke="#d59bff"
        strokeWidth={r * 0.13}
        strokeLinejoin="round"
      />
      {text('#f6ebff')}
    </g>
  );
}

const OBSTACLE_TITLE: Record<SfObstacleKind, (req: number) => string> = {
  pirate: (n) => `Pirate base: needs ${n} cannons to defeat`,
  ice: (n) => `Ice planet: needs ${n} freight pods to terraform`,
  artifact: (n) => `Artifact (${n})`,
};

// ---------------------------------------------------------------------------
// Planet
// ---------------------------------------------------------------------------

export interface PlanetProps {
  x: number;
  y: number;
  r: number;
  resource: Resource;
  number: number | null;
  number2?: number | null;
  // The icon on its face-down disc (public, printed on the planet).
  icon?: SfDiscIcon;
  explored: boolean;
  obstacle: { kind: SfObstacleKind; req: number } | null;
  // Escape pods / artifacts sitting on the planet (New Encounters).
  tokens?: number;
  tokenLabel?: string;
  // The last roll hit this planet.
  produced?: boolean;
  active?: boolean;
  onClick?: () => void;
}

export function PlanetArt(p: PlanetProps) {
  const label = SF_PLANET_PALETTE[p.resource].label;
  const side = p.r * PLANET_BOX_SCALE;
  const discR = p.r * 0.6;
  const title = !p.explored
    ? `${label} planet · number face down until explored`
    : p.obstacle
      ? `${label} planet · ${OBSTACLE_TITLE[p.obstacle.kind](p.obstacle.req)}`
      : p.number != null
        ? `${label} planet · produces on ${p.number}${p.number2 != null ? ` and ${p.number2}` : ''}`
        : `${label} planet`;
  return (
    <g className={`sf-planet${p.active ? ' is-active' : ''}`} {...clickProps(p.onClick, title)}>
      <title>{title}</title>
      {(p.produced || p.active) && (
        <circle
          className={p.produced ? 'sf-produced' : undefined}
          cx={p.x}
          cy={p.y}
          r={p.r * 1.62}
          fill={p.active ? 'url(#sfm-halo-cyan)' : 'url(#sfm-halo-gold)'}
        />
      )}
      <use href={`#${planetSymbolId(p.resource)}`} x={p.x - side / 2} y={p.y - side / 2} width={side} height={side} />
      {!p.explored || (p.number == null && !p.obstacle) ? (
        <FaceDownDisc x={p.x} y={p.y} r={discR} icon={p.icon} />
      ) : p.obstacle ? (
        <ObstacleToken x={p.x} y={p.y} r={discR} kind={p.obstacle.kind} req={p.obstacle.req} />
      ) : p.number != null ? (
        <NumberDisc x={p.x} y={p.y} r={discR} n={p.number} n2={p.number2} />
      ) : null}
      {(p.tokens ?? 0) > 0 && (
        <g pointerEvents="none">
          <title>{`${p.tokens} ${p.tokenLabel ?? 'tokens'}`}</title>
          <circle cx={p.x + p.r * 0.78} cy={p.y - p.r * 0.78} r={p.r * 0.36} fill="#0b1230" stroke="#ffd35a" strokeWidth={p.r * 0.07} />
          <text
            x={p.x + p.r * 0.78}
            y={p.y - p.r * 0.76}
            textAnchor="middle"
            dominantBaseline="middle"
            fontFamily={FONT}
            fontWeight={800}
            fontSize={p.r * 0.46}
            fill="#ffe9a8"
          >
            {p.tokens}
          </text>
        </g>
      )}
    </g>
  );
}

// ---------------------------------------------------------------------------
// Colony site
// ---------------------------------------------------------------------------

export interface ColonySiteProps {
  x: number;
  y: number;
  r: number;
  owner: { color: PlayerColor; name: string } | null;
  isSpaceport: boolean;
  blocked?: boolean;
  active?: boolean;
  onClick?: () => void;
}

export function ColonySiteArt(s: ColonySiteProps) {
  const hex = Array.from({ length: 6 }, (_, i) => {
    const a = (Math.PI / 3) * i;
    return `${(s.x + Math.cos(a) * s.r).toFixed(2)},${(s.y + Math.sin(a) * s.r).toFixed(2)}`;
  }).join(' ');
  const title = s.owner
    ? `${s.owner.name}'s ${s.isSpaceport ? 'spaceport (2 VP)' : 'colony (1 VP)'}`
    : s.blocked
      ? 'Colony site (blocked)'
      : s.active
        ? 'Open colony site: land your colony ship here'
        : 'Open colony site';
  if (!s.owner && !s.blocked) {
    return (
      <g className={`sf-site${s.active ? ' is-active' : ''}`} {...clickProps(s.onClick, title)}>
        <title>{title}</title>
        {s.active && <circle cx={s.x} cy={s.y} r={s.r * 2.1} fill="url(#sfm-halo-gold)" />}
        <polygon
          points={hex}
          fill="#0a1230"
          fillOpacity="0.85"
          stroke={s.active ? '#ffd35a' : '#b9cdf5'}
          strokeOpacity={s.active ? 1 : 0.7}
          strokeWidth={s.r * (s.active ? 0.24 : 0.16)}
          strokeDasharray={s.active ? undefined : `${s.r * 0.42} ${s.r * 0.3}`}
          strokeLinejoin="round"
        />
        {/* a generous invisible hit area for touch */}
        {s.onClick && <circle cx={s.x} cy={s.y} r={s.r * 1.6} fill="transparent" />}
      </g>
    );
  }
  const color = s.owner ? playerHex(s.owner.color) : '#8b93a8';
  const outline = s.owner ? pieceOutline(s.owner.color) : '#070b1a';
  const size = s.r * (s.isSpaceport ? 3.3 : 2.6);
  return (
    <g className="sf-site is-built" {...clickProps(s.onClick, title)}>
      <title>{s.active ? `${title} — click to choose it` : title}</title>
      {s.active && <circle cx={s.x} cy={s.y} r={s.r * 2.4} fill="url(#sfm-halo-gold)" />}
      {s.active && <circle cx={s.x} cy={s.y} r={s.r * 1.75} fill="none" stroke="#ffd35a" strokeWidth={s.r * 0.22} />}
      <circle cx={s.x} cy={s.y} r={s.r * (s.isSpaceport ? 1.45 : 1.2)} fill="#050816" fillOpacity="0.72" />
      <use
        href={s.isSpaceport ? '#sfm-spaceport' : '#sfm-colony'}
        x={s.x - size / 2}
        y={s.y - size / 2}
        width={size}
        height={size}
        fill={color}
        stroke={outline}
      />
    </g>
  );
}

// ---------------------------------------------------------------------------
// Ship
// ---------------------------------------------------------------------------

export interface ShipProps {
  x: number;
  y: number;
  // Length of the ship along its axis.
  size: number;
  kind: SfShipKind;
  color: PlayerColor;
  title: string;
  selected?: boolean;
  active?: boolean;
  // Movement points left (shown while selected).
  mp?: number;
  cargo?: number;
  onClick?: () => void;
}

const SHIP_SYMBOL: Record<SfShipKind, string> = {
  colony: '#sfm-ship-colony',
  trade: '#sfm-ship-trade',
  mission: '#sfm-ship-mission',
};

export function ShipArt(s: ShipProps) {
  const w = s.size;
  const h = (s.size * 24) / 36;
  return (
    <g className={`sf-ship${s.selected ? ' is-selected' : ''}`} {...clickProps(s.onClick, s.title)}>
      <title>{s.title}</title>
      {(s.selected || s.active) && (
        <circle cx={s.x} cy={s.y} r={w * 0.72} fill={s.selected ? 'url(#sfm-halo-cyan)' : 'url(#sfm-halo-gold)'} />
      )}
      {s.selected && (
        <circle cx={s.x} cy={s.y} r={w * 0.6} fill="none" stroke="#7fe8ff" strokeWidth={w * 0.06} />
      )}
      <use
        href={SHIP_SYMBOL[s.kind]}
        x={s.x - w / 2}
        y={s.y - h / 2}
        width={w}
        height={h}
        fill={playerHex(s.color)}
        stroke={pieceOutline(s.color)}
      />
      {(s.cargo ?? 0) > 0 && (
        <g pointerEvents="none">
          <circle cx={s.x - w * 0.32} cy={s.y + h * 0.55} r={w * 0.17} fill="#0b1230" stroke="#ffd35a" strokeWidth={w * 0.04} />
          <text
            x={s.x - w * 0.32}
            y={s.y + h * 0.57}
            textAnchor="middle"
            dominantBaseline="middle"
            fontFamily={FONT}
            fontWeight={800}
            fontSize={w * 0.22}
            fill="#ffe9a8"
          >
            {s.cargo}
          </text>
        </g>
      )}
      {s.selected && s.mp !== undefined && (
        <g pointerEvents="none">
          <rect x={s.x + w * 0.2} y={s.y - h * 1.25} width={w * 0.62} height={w * 0.32} rx={w * 0.1} fill="#0b1230" stroke="#7fe8ff" strokeWidth={w * 0.035} />
          <text
            x={s.x + w * 0.51}
            y={s.y - h * 1.25 + w * 0.17}
            textAnchor="middle"
            dominantBaseline="middle"
            fontFamily={FONT}
            fontWeight={800}
            fontSize={w * 0.22}
            fill="#dff9ff"
          >
            {s.mp} MP
          </text>
        </g>
      )}
      {s.onClick && <circle cx={s.x} cy={s.y} r={w * 0.6} fill="transparent" />}
    </g>
  );
}

// ---------------------------------------------------------------------------
// Space node (an intersection ships fly between)
// ---------------------------------------------------------------------------

export function NodeArt({
  x,
  y,
  r,
  active,
  dense,
  label,
  onClick,
}: {
  x: number;
  y: number;
  r: number;
  active?: boolean;
  // Many targets at once (a space jump): a lighter mark, no glow.
  dense?: boolean;
  label: string;
  onClick?: () => void;
}) {
  if (active && dense) {
    return (
      <g className="sf-node is-active" {...clickProps(onClick, label)}>
        <title>{label}</title>
        <circle cx={x} cy={y} r={r * 1.7} fill="#0a1433" stroke="#7fe8ff" strokeWidth={r * 0.5} />
        {onClick && <circle cx={x} cy={y} r={r * 3.2} fill="transparent" />}
      </g>
    );
  }
  if (active) {
    return (
      <g className="sf-node is-active" {...clickProps(onClick, label)}>
        <title>{label}</title>
        <circle cx={x} cy={y} r={r * 5.5} fill="url(#sfm-halo-cyan)" />
        <circle cx={x} cy={y} r={r * 2.7} fill="#0a1433" stroke="#7fe8ff" strokeWidth={r * 0.75} />
        <circle cx={x} cy={y} r={r * 1.05} fill="#dff9ff" />
        {onClick && <circle cx={x} cy={y} r={r * 5} fill="transparent" />}
      </g>
    );
  }
  return (
    <g className="sf-node" pointerEvents="none">
      <circle cx={x} cy={y} r={r} fill="#0a1433" stroke="#7fa6e8" strokeOpacity="0.55" strokeWidth={r * 0.35} />
      <circle cx={x} cy={y} r={r * 0.32} fill="#9cc0ff" fillOpacity="0.6" />
    </g>
  );
}
