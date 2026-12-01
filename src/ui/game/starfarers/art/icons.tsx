// Small self-contained SVG icons for the Starfarers HUD, hand strip, side
// panel and action bar. Flat fills only and no shared ids (gradients by id
// break inside hidden containers and across documents), so they render the
// same anywhere.

import type { PlayerColor, Resource, SfShipKind } from '@/game/types';
import { SF_PLANET_PALETTE, pieceOutline, playerHex } from './palette';

interface IconProps {
  size?: number;
  className?: string;
  title?: string;
}

function Svg({ size = 16, className, title, viewBox = '0 0 20 20', children }: IconProps & { viewBox?: string; children: React.ReactNode }) {
  return (
    <svg
      className={`sf-icon${className ? ` ${className}` : ''}`}
      width={size}
      height={size}
      viewBox={viewBox}
      aria-hidden={title ? undefined : true}
      role={title ? 'img' : undefined}
    >
      {title && <title>{title}</title>}
      {children}
    </svg>
  );
}

// A small planet in its resource colour (Carbon blue, Ore red, Fuel orange,
// Food green, Goods multicolour).
export function SfResourceIcon({ resource, ...rest }: IconProps & { resource: Resource }) {
  const p = SF_PLANET_PALETTE[resource];
  return (
    <Svg {...rest}>
      <circle cx="10" cy="10" r="8.6" fill={p.mid} />
      {resource === 'sheep' && (
        <g>
          <path d="M2.2 6.6 Q10 4.6 17.8 6.6 L17.4 5.4 Q10 3.4 2.6 5.4Z" fill="#f472b6" />
          <path d="M1.5 9.2 Q10 7.4 18.5 9.2 V11.2 Q10 9.4 1.5 11.2Z" fill="#fbbf24" />
          <path d="M1.9 13.6 Q10 11.8 18.1 13.6 L17.6 14.8 Q10 13 2.4 14.8Z" fill="#2dd4bf" />
        </g>
      )}
      {resource === 'brick' && <path d="M2 8 Q10 6.4 18 8 V9.6 Q10 8 2 9.6Z M2.4 12.6 Q10 11.2 17.6 12.6 V13.8 Q10 12.4 2.4 13.8Z" fill={p.dark} fillOpacity="0.35" />}
      {resource === 'ore' && (
        <g fill={p.dark} fillOpacity="0.42">
          <circle cx="7" cy="8" r="2.2" />
          <circle cx="12.6" cy="12.4" r="1.6" />
        </g>
      )}
      {resource === 'wheat' && <path d="M5 6.5 C7.5 5 10 6.5 9 9 C8 11 5 10.5 4.5 9Z M11 11 C13.5 10 16 12 14.5 14.5 C13 16 10.5 14.5 11 11Z" fill={p.dark} fillOpacity="0.5" />}
      {resource === 'wood' && <path d="M3 8.2 C7 6.4 12 9.6 17 7.4 M3.6 12.6 C7.6 11 12 13.6 16.4 12" fill="none" stroke="#e8f6ff" strokeOpacity="0.65" strokeWidth="1.4" strokeLinecap="round" />}
      <path d="M10 1.4 A8.6 8.6 0 0 1 18.6 10 A8.6 8.6 0 0 1 10 18.6 A6.6 8.6 0 0 0 16.4 10 A6.6 8.6 0 0 0 10 1.4Z" fill="#000016" fillOpacity="0.3" />
      <ellipse cx="7" cy="6.4" rx="2.6" ry="1.7" fill="#ffffff" fillOpacity="0.38" />
      <circle cx="10" cy="10" r="8.6" fill="none" stroke={p.dark} strokeWidth="1" />
    </Svg>
  );
}

// Mothership upgrades: a booster (orange), a cannon (blue) and a freight
// pod (red), as the plastic pieces are coloured.
export function UpgradeIcon({ kind, ...rest }: IconProps & { kind: 'booster' | 'cannon' | 'pod' }) {
  if (kind === 'booster') {
    return (
      <Svg {...rest}>
        <path d="M7 2.5 H13 V12.5 L11.6 14.4 H8.4 L7 12.5Z" fill="#f28c28" stroke="#6a2f05" strokeWidth="1" strokeLinejoin="round" />
        <path d="M8.4 14.4 L10 18.6 L11.6 14.4Z" fill="#ffd34d" />
        <path d="M8.6 4.2 V11.4" stroke="#ffd6a0" strokeWidth="1" strokeLinecap="round" />
      </Svg>
    );
  }
  if (kind === 'cannon') {
    return (
      <Svg {...rest}>
        <path d="M4 12 L12.5 4.5 L15.5 7.5 L8 16Z" fill="#3a8ee6" stroke="#0d2f5c" strokeWidth="1" strokeLinejoin="round" />
        <path d="M12.5 4.5 L14.8 2.2 L17.8 5.2 L15.5 7.5Z" fill="#1f5fae" stroke="#0d2f5c" strokeWidth="1" strokeLinejoin="round" />
        <circle cx="5.6" cy="14.4" r="2.6" fill="#1f5fae" stroke="#0d2f5c" strokeWidth="1" />
      </Svg>
    );
  }
  return (
    <Svg {...rest}>
      <path d="M10 2.2 C14.6 4 15.6 9 13.8 14 L10 17.8 L6.2 14 C4.4 9 5.4 4 10 2.2Z" fill="#c93a32" stroke="#4d0d09" strokeWidth="1" strokeLinejoin="round" />
      <path d="M7.4 8.4 C7.6 6.4 8.6 4.8 10 4.2" fill="none" stroke="#ffb1a8" strokeWidth="1" strokeLinecap="round" />
    </Svg>
  );
}

export function ShipIcon({ kind, color, ...rest }: IconProps & { kind: SfShipKind; color: PlayerColor }) {
  const fill = playerHex(color);
  const stroke = pieceOutline(color);
  return (
    <Svg {...rest} viewBox="0 0 30 20">
      {kind === 'mission' ? (
        <path d="M27 10 L5 2 L9 10 L5 18Z" fill={fill} stroke={stroke} strokeWidth="1.4" strokeLinejoin="round" />
      ) : (
        <g strokeLinejoin="round">
          <path d="M5 8.2 L1 10 L5 11.8Z" fill="#ffb02e" />
          <path d="M6 7 L2.6 2.6 L10 7Z M6 13 L2.6 17.4 L10 13Z" fill={fill} stroke={stroke} strokeWidth="1.1" />
          <path d="M4.5 7 H19 Q25 7 28 10 Q25 13 19 13 H4.5Z" fill={fill} stroke={stroke} strokeWidth="1.3" />
          {kind === 'colony' ? (
            <path d="M8.5 7 A4.6 4 0 0 1 17.5 7Z" fill={fill} stroke={stroke} strokeWidth="1.1" />
          ) : (
            <rect x="8" y="2" width="9" height="5" rx="1" fill={fill} stroke={stroke} strokeWidth="1.1" />
          )}
          <circle cx="21.5" cy="10" r="1.4" fill="#dff6ff" />
        </g>
      )}
    </Svg>
  );
}

export function ColonyIcon({ color, spaceport, ...rest }: IconProps & { color: PlayerColor; spaceport?: boolean }) {
  const fill = playerHex(color);
  const stroke = pieceOutline(color);
  return (
    <Svg {...rest}>
      {spaceport ? (
        <g strokeLinejoin="round">
          <ellipse cx="10" cy="15.2" rx="8.4" ry="3" fill={fill} stroke={stroke} strokeWidth="1.1" />
          <path d="M4.6 14.6 A5.4 6.2 0 0 1 15.4 14.6Z" fill={fill} stroke={stroke} strokeWidth="1.1" />
          <path d="M13.4 9.6 V2.6 H15.6 V9.6" fill={fill} stroke={stroke} strokeWidth="1" />
        </g>
      ) : (
        <g strokeLinejoin="round">
          <path d="M3 13.4 H17 V16.2 H3Z" fill={fill} stroke={stroke} strokeWidth="1.1" />
          <path d="M4.6 13.4 A5.4 5.4 0 0 1 15.4 13.4Z" fill={fill} stroke={stroke} strokeWidth="1.1" />
          <path d="M10 8 V3.6" stroke={stroke} strokeWidth="1.3" strokeLinecap="round" />
        </g>
      )}
    </Svg>
  );
}

export function StationIcon({ color, ...rest }: IconProps & { color: PlayerColor }) {
  return (
    <Svg {...rest}>
      <path d="M2.4 10 H17.6" stroke={pieceOutline(color)} strokeWidth="2.6" strokeLinecap="round" />
      <circle cx="10" cy="10" r="5.2" fill={playerHex(color)} stroke={pieceOutline(color)} strokeWidth="1.2" />
      <circle cx="10" cy="10" r="1.8" fill="#ffffff" fillOpacity="0.7" />
    </Svg>
  );
}

// Fame medal piece (half a VP) and friendship card.
export function FameIcon(rest: IconProps) {
  return (
    <Svg {...rest}>
      <path d="M6.4 1.6 L10 7 L13.6 1.6Z" fill="#3a6ec9" />
      <circle cx="10" cy="12" r="6" fill="#e9b53f" stroke="#7a4f0a" strokeWidth="1" />
      <path d="M10 8.6 L11 11 L13.4 11.2 L11.6 12.8 L12.1 15.2 L10 13.9 L7.9 15.2 L8.4 12.8 L6.6 11.2 L9 11Z" fill="#fff3c4" />
    </Svg>
  );
}

export function FriendshipIcon(rest: IconProps) {
  return (
    <Svg {...rest}>
      <rect x="3.4" y="2" width="13.2" height="16" rx="2" fill="#5b3fa8" stroke="#1f1240" strokeWidth="1" />
      <path d="M6 11.6 L8.6 9.2 L10.6 10.6 L14 8 M8.6 9.2 L11.8 12.4" fill="none" stroke="#f1e9ff" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="10" cy="5.4" r="1.2" fill="#c9b6ff" />
    </Svg>
  );
}

export function ArtifactIcon(rest: IconProps) {
  return (
    <Svg {...rest}>
      <path d="M10 1.8 L15.4 10 L10 18.2 L4.6 10Z" fill="#3a1660" stroke="#d59bff" strokeWidth="1.2" strokeLinejoin="round" />
      <path d="M10 4.6 L12.6 10 L10 15.4" fill="none" stroke="#f6ebff" strokeOpacity="0.7" strokeWidth="1" />
    </Svg>
  );
}

export function EscapePodIcon(rest: IconProps) {
  return (
    <Svg {...rest}>
      <rect x="3" y="6" width="14" height="8" rx="4" fill="#9aa3b8" stroke="#2a2f3d" strokeWidth="1.1" />
      <circle cx="7.6" cy="10" r="1.6" fill="#7fd7ff" />
      <circle cx="12.4" cy="10" r="1.6" fill="#7fd7ff" />
    </Svg>
  );
}

// The two balls shaken out of the mothership's cone: blue 1, yellow 2,
// red 3, black = an encounter (base speed 3).
const BALL_FILL: Record<number, string> = { 0: '#151515', 1: '#3a8ee6', 2: '#ffd23f', 3: '#e64a4a' };

export function ShakeBall({ value, size = 16 }: { value: number; size?: number }) {
  const fill = BALL_FILL[value] ?? '#888';
  return (
    <svg className="sf-icon" width={size} height={size} viewBox="0 0 20 20" role="img">
      <title>{value === 0 ? 'Black ball: an encounter' : `Ball worth ${value}`}</title>
      <circle cx="10" cy="10" r="8" fill={fill} stroke={value === 0 ? '#d8dcea' : '#0b1024'} strokeWidth="1.2" />
      <ellipse cx="7.4" cy="6.8" rx="2.6" ry="1.8" fill="#ffffff" fillOpacity="0.55" />
    </svg>
  );
}

// The mothership: a tall rocket with its upgrades shown as pieces —
// boosters on the fins, cannons on the nose, freight pods down the side.
export function MothershipArt({
  color,
  boosters,
  cannons,
  pods,
  height = 64,
}: {
  color: PlayerColor;
  boosters: number;
  cannons: number;
  pods: number;
  height?: number;
}) {
  const accent = playerHex(color);
  const edge = pieceOutline(color);
  const cannonSlots = Array.from({ length: 6 }, (_, i) => i);
  const podSlots = Array.from({ length: 5 }, (_, i) => i);
  const boosterSlots = Array.from({ length: 6 }, (_, i) => i);
  return (
    <svg className="sf-icon sf-mothership" width={(height * 44) / 80} height={height} viewBox="0 0 44 80" role="img">
      <title>{`Mothership: ${boosters} boosters, ${cannons} cannons, ${pods} freight pods`}</title>
      {/* hull (bronze) with the owner's colour band */}
      <path d="M22 3 C28 10 30 20 30 30 V58 H14 V30 C14 20 16 10 22 3Z" fill="#b8925a" stroke="#4a3418" strokeWidth="1.2" strokeLinejoin="round" />
      <rect x="14" y="44" width="16" height="5" fill={accent} stroke={edge} strokeWidth="0.8" />
      <circle cx="22" cy="24" r="3.4" fill="#7fd7ff" stroke="#4a3418" strokeWidth="1" />
      {/* fins + engine cone */}
      <path d="M14 50 L6 64 H14Z M30 50 L38 64 H30Z" fill="#9c7a46" stroke="#4a3418" strokeWidth="1" strokeLinejoin="round" />
      <path d="M16 58 H28 L26 64 H18Z" fill="#7a5c30" stroke="#4a3418" strokeWidth="1" />
      {/* cannons on the nose */}
      {cannonSlots.map((i) => {
        const y = 10 + Math.floor(i / 2) * 5;
        const hw = 2.4 + (y - 6) * 0.32;
        const on = i < cannons;
        return (
          <rect
            key={`c${i}`}
            x={i % 2 === 0 ? 22 - hw - 5 : 22 + hw}
            y={y}
            width={5}
            height={2.2}
            rx={1}
            fill={on ? '#3a8ee6' : 'none'}
            stroke={on ? '#0d2f5c' : '#e8eeff'}
            strokeOpacity={on ? 1 : 0.25}
            strokeWidth={0.7}
          />
        );
      })}
      {/* freight pods down the sides */}
      {podSlots.map((i) => {
        const on = i < pods;
        return (
          <ellipse
            key={`p${i}`}
            cx={i % 2 === 0 ? 11 : 33}
            cy={30 + Math.floor(i / 2) * 7}
            rx={2.4}
            ry={3.2}
            fill={on ? '#c93a32' : 'none'}
            stroke={on ? '#4d0d09' : '#e8eeff'}
            strokeOpacity={on ? 1 : 0.25}
            strokeWidth={0.7}
          />
        );
      })}
      {/* boosters on the fins */}
      {boosterSlots.map((i) => {
        const on = i < boosters;
        const x = i < 3 ? 3 + i * 3.4 : 29.4 + (i - 3) * 3.4;
        return (
          <rect
            key={`b${i}`}
            x={x}
            y={66}
            width={2.6}
            height={8}
            rx={1}
            fill={on ? '#f28c28' : 'none'}
            stroke={on ? '#6a2f05' : '#e8eeff'}
            strokeOpacity={on ? 1 : 0.25}
            strokeWidth={0.7}
          />
        );
      })}
    </svg>
  );
}

// ---------------------------------------------------------------------------
// Duel icons
// ---------------------------------------------------------------------------

export function AstroIcon(rest: IconProps) {
  return (
    <Svg {...rest}>
      <circle cx="10" cy="10" r="8" fill="#e9b53f" stroke="#7a4f0a" strokeWidth="1.1" />
      <circle cx="10" cy="10" r="5.4" fill="none" stroke="#fff3c4" strokeWidth="1" />
      <path d="M10 6.4 L11 9 L13.6 10 L11 11 L10 13.6 L9 11 L6.4 10 L9 9Z" fill="#7a4f0a" />
    </Svg>
  );
}

export function TechIcon(rest: IconProps) {
  return (
    <Svg {...rest}>
      <path d="M7.4 2.6 H12.6 M8.6 2.6 V8 L4 15.4 Q3.2 17.4 5.4 17.4 H14.6 Q16.8 17.4 16 15.4 L11.4 8 V2.6" fill="#dff6ff" stroke="#1f4f96" strokeWidth="1.2" strokeLinejoin="round" />
      <path d="M5.6 13.4 H14.4 L15.6 15.8 Q16 16.6 15 16.6 H5 Q4 16.6 4.4 15.8Z" fill="#36c6f0" />
    </Svg>
  );
}

export function DieFace({ value, size = 22, color = '#f28c28' }: { value: number | null; size?: number; color?: string }) {
  const pips: Record<number, Array<[number, number]>> = {
    1: [[10, 10]],
    2: [[6, 6], [14, 14]],
    3: [[6, 6], [10, 10], [14, 14]],
    4: [[6, 6], [14, 6], [6, 14], [14, 14]],
    5: [[6, 6], [14, 6], [10, 10], [6, 14], [14, 14]],
    6: [[6, 6], [14, 6], [6, 10], [14, 10], [6, 14], [14, 14]],
  };
  return (
    <svg className="sf-icon" width={size} height={size} viewBox="0 0 20 20" role="img">
      <title>{value ? `Orange die: ${value}` : 'Orange die: not rolled yet'}</title>
      <rect x="1.5" y="1.5" width="17" height="17" rx="4" fill={value ? color : '#3a3f55'} stroke="#2a1405" strokeWidth="1.1" />
      {(value ? pips[value] ?? [] : []).map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r="1.7" fill="#2a1405" />
      ))}
    </svg>
  );
}
