// Alien outposts on the space map (one drawing per civilisation), their five
// docks with the trade stations in their owners' colours, and the friendship
// marker's holder; plus the New Encounters markers (Hog Kahm's asteroid and
// base, the space amoebas, location numbers).

import type { KeyboardEvent, MouseEvent, ReactNode } from 'react';
import type { PlayerColor, SfAlienId } from '@/game/types';
import { pieceOutline, playerHex } from './palette';
import type { Pt } from './layout';

const FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";

export const ALIEN_ACCENT: Record<SfAlienId, string> = {
  merchants: '#f0b44a',
  greenFolk: '#62d46e',
  scientists: '#ff6a55',
  diplomats: '#9cc8ff',
  travelers: '#36d6c3',
  lostPeople: '#f5c26b',
};

export const ALIEN_SHORT: Record<SfAlienId, string> = {
  merchants: 'Merchants',
  greenFolk: 'Green Folk',
  scientists: 'Scientists',
  diplomats: 'Diplomats',
  travelers: 'Travelers',
  lostPeople: 'Lost People',
};

// Each station is drawn in a box of radius 1 around (0, 0), then scaled.
export function StationGlyph({ id }: { id: SfAlienId }) {
  switch (id) {
    case 'merchants':
      // A wheel station hung with cargo containers.
      return (
        <g>
          <circle r="0.82" fill="none" stroke="#7a4a12" strokeWidth="0.26" />
          <circle r="0.82" fill="none" stroke="#e8b04a" strokeWidth="0.12" />
          <path d="M-0.82 0H0.82M0 -0.82V0.82" stroke="#e8b04a" strokeWidth="0.1" />
          {[45, 135, 225, 315].map((a) => (
            <rect
              key={a}
              x="-0.2"
              y="-0.14"
              width="0.4"
              height="0.28"
              rx="0.05"
              fill="#c9782a"
              stroke="#ffd98a"
              strokeWidth="0.05"
              transform={`rotate(${a}) translate(0.82 0) rotate(${-a})`}
            />
          ))}
          <circle r="0.32" fill="#8a5a1c" stroke="#ffd98a" strokeWidth="0.08" />
          <circle r="0.12" fill="#fff1c2" />
        </g>
      );
    case 'greenFolk':
      // Living bubble pods joined by tubes.
      return (
        <g stroke="#c6f7b0" strokeWidth="0.06">
          <path d="M-0.42 -0.2 L0.36 -0.36 M-0.42 -0.2 L0.1 0.48 M0.36 -0.36 L0.1 0.48" stroke="#8fe08a" strokeWidth="0.12" />
          <circle cx="-0.42" cy="-0.2" r="0.46" fill="#2f9a43" />
          <circle cx="0.4" cy="-0.38" r="0.34" fill="#3fb24f" />
          <circle cx="0.12" cy="0.5" r="0.32" fill="#2a8a3c" />
          <circle cx="-0.56" cy="-0.36" r="0.12" fill="#e6ffd8" stroke="none" opacity="0.8" />
          <circle cx="0.3" cy="-0.5" r="0.08" fill="#e6ffd8" stroke="none" opacity="0.8" />
          <circle cx="0.02" cy="0.4" r="0.07" fill="#e6ffd8" stroke="none" opacity="0.8" />
        </g>
      );
    case 'scientists':
      // The red research ship: a long hull with swept wings and a lab dome.
      return (
        <g strokeLinejoin="round">
          <path d="M-0.95 0.32 L-0.2 -0.12 L0.62 -0.86 L0.4 -0.08 L0.95 0.38 L0.1 0.3 L-0.3 0.62Z" fill="#b8261c" stroke="#ffb3a6" strokeWidth="0.07" />
          <path d="M-0.55 0.28 L0.62 -0.6 M-0.2 0.45 L0.75 0.36" stroke="#ff8a6e" strokeWidth="0.06" />
          <ellipse cx="0.05" cy="0.08" rx="0.3" ry="0.22" fill="#e9433a" stroke="#ffd2c8" strokeWidth="0.06" />
          <circle cx="0.02" cy="0.04" r="0.11" fill="#ffe7a8" />
          <path d="M-0.95 0.32 L-1.05 0.5 L-0.72 0.42Z" fill="#ffb02e" />
        </g>
      );
    case 'diplomats':
      // The blue-white three-pointed star ship.
      return (
        <g>
          <path
            d="M0 -1 L0.26 -0.18 L0.92 0.52 L0.06 0.3 L-0.88 0.56 L-0.24 -0.16Z"
            fill="#e6efff"
            stroke="#5f8fe6"
            strokeWidth="0.08"
            strokeLinejoin="round"
          />
          <path d="M0 -0.7V0.1M0.62 0.36L0 0.1M-0.6 0.38L0 0.1" stroke="#6f9ae8" strokeWidth="0.06" />
          <circle cx="0" cy="0.08" r="0.2" fill="#7fb2ff" stroke="#f1f6ff" strokeWidth="0.05" />
        </g>
      );
    case 'travelers':
      // A ring gate with two sails.
      return (
        <g>
          <circle r="0.8" fill="none" stroke="#1c8f84" strokeWidth="0.22" />
          <circle r="0.8" fill="none" stroke="#5ff2df" strokeWidth="0.08" strokeDasharray="0.3 0.18" />
          <path d="M-0.1 -0.62 C0.5 -0.4 0.5 0.4 -0.1 0.62 C0.2 0.2 0.2 -0.2 -0.1 -0.62Z" fill="#b4fff4" stroke="#36d6c3" strokeWidth="0.05" />
          <path d="M-0.18 -0.5 C-0.62 -0.3 -0.62 0.3 -0.18 0.5 C-0.38 0.18 -0.38 -0.18 -0.18 -0.5Z" fill="#7fe9dc" stroke="#36d6c3" strokeWidth="0.05" />
        </g>
      );
    case 'lostPeople':
      // An ancient obelisk inside a ring of glyph lights.
      return (
        <g>
          {Array.from({ length: 8 }, (_, i) => {
            const a = (i / 8) * Math.PI * 2;
            return <circle key={i} cx={Math.cos(a) * 0.82} cy={Math.sin(a) * 0.82} r="0.09" fill="#ffd98a" />;
          })}
          <path d="M-0.26 0.7 L-0.16 -0.56 L0 -0.86 L0.16 -0.56 L0.26 0.7Z" fill="#6b4a1a" stroke="#f5c26b" strokeWidth="0.08" strokeLinejoin="round" />
          <path d="M-0.08 -0.3H0.08M-0.1 0H0.1M-0.12 0.3H0.12" stroke="#ffe7a8" strokeWidth="0.06" />
        </g>
      );
  }
}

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

export interface OutpostArtProps {
  id: SfAlienId;
  name: string;
  c: Pt;
  // Radius of the station drawing.
  bodyR: number;
  docks: Pt[];
  dockR: number;
  labelY: number;
  // Graph mode: a dashed zone ring of this radius around the outpost.
  zoneR?: number;
  // Owner colour of each docked station, in dock order.
  stations: PlayerColor[];
  holder: { color: PlayerColor; name: string } | null;
  active?: boolean;
  onClick?: () => void;
  fontSize: number;
}

export function OutpostArt(o: OutpostArtProps) {
  const accent = ALIEN_ACCENT[o.id] ?? '#9cc0ff';
  const title = `${o.name}: ${o.stations.length}/5 trade stations${o.holder ? ` · friendship marker: ${o.holder.name}` : ''}${o.active ? ' — dock your trade ship here' : ''}`;
  const flagX = o.c.x + o.bodyR * 0.95;
  const flagY = o.c.y - o.bodyR * 1.15;
  return (
    <g className={`sf-outpost${o.active ? ' is-active' : ''}`} {...clickProps(o.onClick, title)}>
      <title>{title}</title>
      {o.active && <circle cx={o.c.x} cy={o.c.y} r={o.bodyR * 2.1} fill="url(#sfm-halo-gold)" />}
      {o.zoneR && (
        <circle
          cx={o.c.x}
          cy={o.c.y}
          r={o.zoneR}
          fill={accent}
          fillOpacity="0.08"
          stroke={accent}
          strokeOpacity="0.4"
          strokeWidth={o.zoneR * 0.025}
          strokeDasharray={`${o.zoneR * 0.08} ${o.zoneR * 0.06}`}
        />
      )}
      <circle cx={o.c.x} cy={o.c.y} r={o.bodyR * 1.08} fill="#050816" fillOpacity="0.55" />
      <g transform={`translate(${o.c.x} ${o.c.y}) scale(${o.bodyR})`}>
        <StationGlyph id={o.id} />
      </g>
      {o.docks.map((d, i) => {
        const owner = o.stations[i];
        return owner ? (
          <use
            key={i}
            href="#sfm-station"
            x={d.x - o.dockR * 1.4}
            y={d.y - o.dockR * 1.4}
            width={o.dockR * 2.8}
            height={o.dockR * 2.8}
            fill={playerHex(owner)}
            stroke={pieceOutline(owner)}
          />
        ) : (
          <circle key={i} cx={d.x} cy={d.y} r={o.dockR * 0.75} fill="#0a1230" stroke={accent} strokeOpacity="0.8" strokeWidth={o.dockR * 0.24} />
        );
      })}
      {o.holder && (
        <g>
          <title>{`Friendship marker: ${o.holder.name}`}</title>
          <path d={`M${flagX} ${flagY} v${o.bodyR * 0.75}`} stroke="#e8eeff" strokeWidth={o.bodyR * 0.06} />
          <path
            d={`M${flagX} ${flagY} h${o.bodyR * 0.55} l${-o.bodyR * 0.14} ${o.bodyR * 0.18} l${o.bodyR * 0.14} ${o.bodyR * 0.18} h${-o.bodyR * 0.55}Z`}
            fill={playerHex(o.holder.color)}
            stroke={pieceOutline(o.holder.color)}
            strokeWidth={o.bodyR * 0.05}
            strokeLinejoin="round"
          />
        </g>
      )}
      <text
        x={o.c.x}
        y={o.labelY}
        textAnchor="middle"
        dominantBaseline="middle"
        fontFamily={FONT}
        fontWeight={700}
        fontSize={o.fontSize}
        fill="#e8eeff"
        stroke="#050816"
        strokeWidth={o.fontSize * 0.28}
        paintOrder="stroke"
        pointerEvents="none"
      >
        {ALIEN_SHORT[o.id] ?? o.name}
      </text>
      {o.onClick && <circle cx={o.c.x} cy={o.c.y} r={o.bodyR * 1.6} fill="transparent" />}
    </g>
  );
}

// ---------------------------------------------------------------------------
// New Encounters markers
// ---------------------------------------------------------------------------

function Badge({ x, y, r, children, title }: { x: number; y: number; r: number; children: ReactNode; title: string }) {
  return (
    <g pointerEvents="none">
      <title>{title}</title>
      <circle cx={x} cy={y} r={r} fill="#0b1230" stroke="#ffd35a" strokeWidth={r * 0.18} />
      <text x={x} y={y + r * 0.06} textAnchor="middle" dominantBaseline="middle" fontFamily={FONT} fontWeight={800} fontSize={r * 1.15} fill="#ffe9a8">
        {children}
      </text>
    </g>
  );
}

// Hog Kahm scenario: the asteroid the escape pods drift from.
export function AsteroidArt({ x, y, r, pods }: { x: number; y: number; r: number; pods: number }) {
  return (
    <g>
      <title>{`Asteroid: ${pods} escape pods left`}</title>
      <g transform={`translate(${x} ${y}) scale(${r})`}>
        <path
          d="M-0.9 -0.2 C-0.85 -0.7 -0.3 -0.95 0.15 -0.85 C0.6 -0.9 0.95 -0.45 0.9 0.05 C0.95 0.5 0.55 0.9 0.05 0.85 C-0.45 0.95 -0.95 0.5 -0.9 -0.2Z"
          fill="#5f6475"
          stroke="#c3c8d6"
          strokeWidth="0.07"
        />
        <circle cx="-0.3" cy="-0.25" r="0.2" fill="#3f4352" />
        <circle cx="0.35" cy="0.2" r="0.14" fill="#3f4352" />
        <circle cx="-0.05" cy="0.5" r="0.1" fill="#3f4352" />
      </g>
      {pods > 0 && <Badge x={x + r * 0.85} y={y - r * 0.75} r={r * 0.42} title={`${pods} escape pods`}>{pods}</Badge>}
    </g>
  );
}

// Space amoeba (pink / green) on the intersection it occupies, with the die
// numbers round it: on a production roll it moves one intersection the way
// its die's number points (the '1' is where the figure faces).
export function AmoebaArt({
  x,
  y,
  r,
  tint,
  facingDeg,
  inRange,
}: {
  x: number;
  y: number;
  r: number;
  tint: 'pink' | 'green';
  // Screen angle of the '1' (0 = right, clockwise).
  facingDeg?: number;
  // A selected drone ship could scan it from where it is.
  inRange?: boolean;
}) {
  const fill = tint === 'pink' ? '#ff6fc8' : '#7cf07a';
  const core = tint === 'pink' ? '#b0127a' : '#1f8a2a';
  const die = tint === 'pink' ? 'black' : 'white';
  const title = `${tint === 'pink' ? 'Pink' : 'Green'} space amoeba: moves by the ${die} die${inRange ? " (in your drone ship's scan range)" : ''}`;
  return (
    <g pointerEvents="none">
      <title>{title}</title>
      {inRange && <circle cx={x} cy={y} r={r * 1.7} fill="url(#sfm-halo-cyan)" />}
      <g transform={`translate(${x} ${y}) scale(${r})`}>
        <path
          d="M0 -1 C0.45 -1.05 0.62 -0.6 0.95 -0.35 C1.2 0.05 0.85 0.4 0.7 0.7 C0.45 1.05 0 0.85 -0.35 0.98 C-0.8 1.02 -0.95 0.55 -1 0.2 C-1.05 -0.25 -0.75 -0.5 -0.55 -0.8 C-0.4 -1 -0.2 -0.98 0 -1Z"
          fill={fill}
          fillOpacity="0.38"
          stroke={fill}
          strokeOpacity="0.9"
          strokeWidth="0.07"
        />
        <circle cx="0.12" cy="-0.05" r="0.32" fill={core} fillOpacity="0.75" />
        <circle cx="-0.42" cy="0.38" r="0.12" fill={fill} fillOpacity="0.8" />
        <circle cx="0.48" cy="0.42" r="0.09" fill={fill} fillOpacity="0.8" />
      </g>
      {facingDeg !== undefined &&
        Array.from({ length: 6 }, (_, i) => {
          const a = ((facingDeg + i * 60) * Math.PI) / 180;
          const px = x + Math.cos(a) * r * 1.32;
          const py = y + Math.sin(a) * r * 1.32;
          return (
            <g key={i}>
              <circle cx={px} cy={py} r={r * 0.27} fill={i === 0 ? fill : '#0b1230'} stroke={fill} strokeWidth={r * 0.05} />
              <text x={px} y={py + r * 0.02} textAnchor="middle" dominantBaseline="middle" fontFamily={FONT} fontWeight={800} fontSize={r * 0.34} fill={i === 0 ? '#0b1024' : '#f4f6ff'}>
                {i + 1}
              </text>
            </g>
          );
        })}
    </g>
  );
}

// Hog Kahm's base on its hex, with its combat-die fields: each attacker's
// die (their colour, the cannons it shows plus reinforcement pips) on a
// field, the free fields empty.
export function HogKahmBaseArt({
  x,
  y,
  r,
  fields,
  attackers,
}: {
  x: number;
  y: number;
  r: number;
  fields: number;
  attackers: Array<{ color: PlayerColor; name: string; die: number; bonus: number }>;
}) {
  const hex = Array.from({ length: 6 }, (_, i) => {
    const a = (Math.PI / 3) * i - Math.PI / 2;
    return `${Math.cos(a).toFixed(3)},${Math.sin(a).toFixed(3)}`;
  }).join(' ');
  const s = r * 0.72;
  const gap = s * 1.16;
  const x0 = x - ((fields - 1) * gap) / 2;
  return (
    <g pointerEvents="none">
      <title>{`Hog Kahm's base: ${attackers.length}/${fields} fields taken`}</title>
      <g transform={`translate(${x} ${y}) scale(${r})`}>
        <polygon points={hex} fill="#14030a" stroke="#ff4d3d" strokeWidth="0.12" strokeLinejoin="round" />
        <path d="M-0.42 0.05 C-0.46 -0.45 0.46 -0.45 0.42 0.05 C0.4 0.22 0.26 0.28 0.24 0.42 H-0.24 C-0.26 0.28 -0.4 0.22 -0.42 0.05Z" fill="#f4ecdf" />
        <circle cx="-0.16" cy="-0.04" r="0.11" fill="#14030a" />
        <circle cx="0.16" cy="-0.04" r="0.11" fill="#14030a" />
        <path d="M-0.12 0.42V0.3M0 0.42V0.3M0.12 0.42V0.3" stroke="#14030a" strokeWidth="0.05" />
      </g>
      {Array.from({ length: fields }, (_, i) => {
        const a = attackers[i];
        const cx = x0 + i * gap;
        const cy = y - r * 1.55;
        const ink = a && pieceOutline(a.color) === '#eef2ff' ? '#ffffff' : '#0b1024';
        return (
          <g key={i}>
            {a && <title>{`${a.name}: ${a.die} cannons${a.bonus ? ` + ${a.bonus} reinforcement` : ''}`}</title>}
            <rect
              x={cx - s / 2}
              y={cy - s / 2}
              width={s}
              height={s}
              rx={s * 0.2}
              fill={a ? playerHex(a.color) : '#1a0a12'}
              stroke={a ? pieceOutline(a.color) : '#ff8a7a'}
              strokeWidth={s * 0.1}
              strokeDasharray={a ? undefined : `${s * 0.16} ${s * 0.12}`}
            />
            {a && (
              <text x={cx} y={cy + s * 0.04} textAnchor="middle" dominantBaseline="middle" fontFamily={FONT} fontWeight={800} fontSize={s * 0.66} fill={ink}>
                {a.die + a.bonus}
              </text>
            )}
          </g>
        );
      })}
    </g>
  );
}

// Escape pods waiting next to a colony (only its owner's corvette takes them).
export function PodBadge({ x, y, r, n }: { x: number; y: number; r: number; n: number }) {
  return (
    <g pointerEvents="none">
      <title>{`${n} escape pod${n === 1 ? '' : 's'} next to this colony`}</title>
      <rect x={x - r * 1.1} y={y - r * 0.62} width={r * 2.2} height={r * 1.24} rx={r * 0.62} fill="#9aa3b8" stroke="#1b1f2e" strokeWidth={r * 0.14} />
      <text x={x} y={y + r * 0.06} textAnchor="middle" dominantBaseline="middle" fontFamily={FONT} fontWeight={800} fontSize={r * 1.05} fill="#0b1024">
        {n}
      </text>
    </g>
  );
}

// Where an amoeba starts (and goes back to): a dashed ring in its colour.
export function AmoebaStart({ x, y, r, tint }: { x: number; y: number; r: number; tint: 'pink' | 'green' }) {
  const c = tint === 'pink' ? '#ff6fc8' : '#7cf07a';
  return (
    <g pointerEvents="none">
      <title>{`${tint === 'pink' ? 'Pink' : 'Green'} amoeba's starting point`}</title>
      <circle cx={x} cy={y} r={r} fill={c} fillOpacity="0.08" stroke={c} strokeOpacity="0.8" strokeWidth={r * 0.1} strokeDasharray={`${r * 0.3} ${r * 0.22}`} />
    </g>
  );
}

// The boundary markers' line: the amoeba zone is the side away from the
// Catanian Colonies.
export function AmoebaZoneLine({ a, b, label, labelAt, size }: { a: Pt; b: Pt; label: string; labelAt: Pt; size: number }) {
  return (
    <g pointerEvents="none">
      <title>The amoeba zone: the amoebas stay on the far side of this line</title>
      <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#ffd35a" strokeOpacity="0.75" strokeWidth={size * 0.12} strokeDasharray={`${size * 0.6} ${size * 0.4}`} />
      <text
        x={labelAt.x}
        y={labelAt.y}
        textAnchor="middle"
        dominantBaseline="middle"
        fontFamily={FONT}
        fontWeight={700}
        fontSize={size}
        fill="#ffe08a"
        stroke="#050816"
        strokeWidth={size * 0.28}
        paintOrder="stroke"
      >
        {label}
      </text>
    </g>
  );
}

// Hog Kahm scenario: a location number on a planetary system.
export function LocationMarker({ x, y, r, n }: { x: number; y: number; r: number; n: number }) {
  return (
    <g pointerEvents="none">
      <title>{`Location ${n}`}</title>
      <rect x={x - r} y={y - r * 0.8} width={r * 2} height={r * 1.6} rx={r * 0.35} fill="#062a3a" stroke="#36d6c3" strokeWidth={r * 0.16} />
      <text x={x} y={y + r * 0.08} textAnchor="middle" dominantBaseline="middle" fontFamily={FONT} fontWeight={800} fontSize={r * 1.2} fill="#c9fff6">
        {n}
      </text>
    </g>
  );
}
