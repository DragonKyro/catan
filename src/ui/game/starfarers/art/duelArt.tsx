// Starfarers Duel art: the starship (engines with their boosters, the six
// module bays, the hangar, the cargo dials and the lab, cannons on the nose
// cone), and the cards — sector cards face up / face down, missions and the
// two special cards. The starship is SVG (it scales with its column); cards
// are HTML so their text keeps a readable size on every screen.

import type { PlayerColor, SfdMissionCard, SfdModuleId, SfdModuleLevel, SfdResource, SfdSectorCard, SfdStarship } from '@/game/types';
import { SFD_RESOURCES } from '@/game/types';
import { SF_PLANET_PALETTE, duelKey, pieceOutline, playerHex } from './palette';
import { StationGlyph } from './outposts';
import { AstroIcon, DieFace, FameIcon, FriendshipIcon, SfResourceIcon, TechIcon } from './icons';

const FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";

export const SFD_RESOURCE_LABEL: Record<SfdResource, string> = {
  ore: 'Ore',
  fuel: 'Fuel',
  carbon: 'Carbon',
  food: 'Food',
  goods: 'Goods',
};

export const SFD_MODULE_SHORT: Record<SfdModuleId, string> = {
  command: 'Command',
  storage: 'Storage',
  production: 'Production',
  science: 'Science',
  trade: 'Trade',
  sensor: 'Sensor',
};

const MODULE_SLOTS: SfdModuleId[] = ['command', 'storage', 'production', 'science', 'trade', 'sensor'];
const TECH_COLOR = '#36c6f0';

// ---------------------------------------------------------------------------
// Module glyphs (drawn in a 24 × 24 box centred on 0, 0)
// ---------------------------------------------------------------------------

function ModuleGlyph({ id, color }: { id: SfdModuleId; color: string }) {
  const s = { fill: 'none', stroke: color, strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  switch (id) {
    case 'command':
      // the bridge's helm
      return (
        <g {...s}>
          <circle r="8" />
          <circle r="2.4" fill={color} />
          <path d="M0 -8V-11M0 8V11M-8 0H-11M8 0H11M-5.7 -5.7L-7.8 -7.8M5.7 5.7L7.8 7.8M5.7 -5.7L7.8 -7.8M-5.7 5.7L-7.8 7.8" />
        </g>
      );
    case 'storage':
      return (
        <g {...s}>
          <rect x="-9" y="-7" width="18" height="14" rx="1.5" />
          <path d="M-9 -1H9M-3 -7V-1M3 -7V-1" />
        </g>
      );
    case 'production':
      return (
        <g {...s}>
          <path d="M-10 9V-2L-4 2V-2L2 2V-6H6V-9H9V9Z" />
          <path d="M-6 6H-3M1 6H4" />
        </g>
      );
    case 'science':
      return (
        <g {...s}>
          <path d="M-3.5 -10H3.5M-2 -10V-3L-8 7Q-9 9.5 -6.5 9.5H6.5Q9 9.5 8 7L2 -3V-10" />
          <path d="M-5.5 4H5.5" />
        </g>
      );
    case 'trade':
      return (
        <g {...s}>
          <path d="M-10 -3H8L4 -7M10 3H-8L-4 7" />
        </g>
      );
    case 'sensor':
      return (
        <g {...s}>
          <path d="M-11 0Q0 -10 11 0Q0 10 -11 0Z" />
          <circle r="3.4" fill={color} />
        </g>
      );
  }
}

// ---------------------------------------------------------------------------
// Cargo dial
// ---------------------------------------------------------------------------

function arcPath(cx: number, cy: number, r: number, a0: number, a1: number): string {
  const p0 = { x: cx + Math.cos(a0) * r, y: cy + Math.sin(a0) * r };
  const p1 = { x: cx + Math.cos(a1) * r, y: cy + Math.sin(a1) * r };
  const large = a1 - a0 > Math.PI ? 1 : 0;
  return `M${p0.x.toFixed(2)} ${p0.y.toFixed(2)}A${r} ${r} 0 ${large} 1 ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`;
}

function Dial({ cx, cy, value, cap, color, label, kind }: { cx: number; cy: number; value: number; cap: number; color: string; label: string; kind: SfdResource | 'tech' }) {
  const r = 20;
  const gap = 0.22;
  const seg = (Math.PI * 2) / Math.max(1, cap);
  return (
    <g>
      <title>{`${label}: ${value} of ${cap}`}</title>
      <circle cx={cx} cy={cy} r={r + 6} fill="#0b1124" stroke="#5c6b94" strokeWidth="1.2" />
      {Array.from({ length: cap }, (_, i) => {
        const a0 = -Math.PI / 2 + i * seg + gap / 2;
        const a1 = -Math.PI / 2 + (i + 1) * seg - gap / 2;
        return (
          <path
            key={i}
            d={arcPath(cx, cy, r, a0, a1)}
            fill="none"
            stroke={i < value ? color : '#26304f'}
            strokeWidth="6"
            strokeLinecap="butt"
          />
        );
      })}
      <text x={cx} y={cy + 1} textAnchor="middle" dominantBaseline="middle" fontFamily={FONT} fontWeight={800} fontSize="19" fill="#f4f6ff">
        {value}
      </text>
      {/* which good the bay holds */}
      {kind === 'tech' ? (
        <g transform={`translate(${cx + r + 1} ${cy - r - 1})`}>
          <circle r="7.5" fill="#0b1124" stroke={TECH_COLOR} strokeWidth="1.4" />
          <path d="M-1.6 -4.2H1.6M-0.9 -4.2V-1.2L-3.6 3Q-4 4.2 -2.8 4.2H2.8Q4 4.2 3.6 3L0.9 -1.2V-4.2" fill="none" stroke={TECH_COLOR} strokeWidth="1.2" />
        </g>
      ) : (
        <g transform={`translate(${cx + r + 1} ${cy - r - 1})`}>
          <circle r="7.5" fill={SF_PLANET_PALETTE[duelKey(kind)].mid} stroke="#0b1124" strokeWidth="1.6" />
          <ellipse cx="-2.4" cy="-2.6" rx="2.6" ry="1.6" fill="#ffffff" fillOpacity="0.45" />
        </g>
      )}
    </g>
  );
}

// ---------------------------------------------------------------------------
// The starship
// ---------------------------------------------------------------------------

export function StarshipArt({
  ship,
  color,
  cap,
  className,
  activeModules,
  onModule,
}: {
  ship: SfdStarship;
  color: PlayerColor;
  cap: number;
  className?: string;
  // Module bays that can be built / upgraded now (clickable, gold).
  activeModules?: ReadonlySet<SfdModuleId>;
  onModule?: (id: SfdModuleId) => void;
}) {
  const accent = playerHex(color);
  const edge = pieceOutline(color);
  const boosterSlots = [0, 1, 2];
  const cannonSlots = [0, 1, 2];
  const hangar: Array<'colony' | 'trade' | null> = [
    ...Array.from({ length: ship.hangar.colonyShips }, () => 'colony' as const),
    ...Array.from({ length: ship.hangar.tradeShips }, () => 'trade' as const),
  ];
  while (hangar.length < 2) hangar.push(null);
  const dialPos = [
    [432, 56],
    [490, 56],
    [548, 56],
    [432, 124],
    [490, 124],
    [548, 124],
  ] as const;
  const goods: Array<SfdResource | 'tech'> = [...SFD_RESOURCES, 'tech'];
  return (
    <svg className={`sf-starship${className ? ` ${className}` : ''}`} viewBox="0 0 668 180" role="img">
      <title>{`Starship: ${ship.boosters.length} boosters, ${ship.cannons.length} cannons, ${ship.hangar.colonyShips} colony and ${ship.hangar.tradeShips} trade ships in the hangar`}</title>
      {/* engines + boosters */}
      {boosterSlots.map((i) => {
        const y = 42 + i * 48;
        const lvl = ship.boosters[i];
        const h = lvl === 2 ? 17 : 13;
        return (
          <g key={`b${i}`}>
            <title>{lvl ? `Level ${lvl} booster (+${lvl} speed)` : 'Empty booster slot'}</title>
            {lvl ? (
              <>
                <path d={`M30 ${y - h * 0.55} L${lvl === 2 ? 6 : 12} ${y} L30 ${y + h * 0.55}Z`} fill="#ffb02e" fillOpacity="0.9" />
                <path d={`M30 ${y - h * 0.3} L${lvl === 2 ? 14 : 19} ${y} L30 ${y + h * 0.3}Z`} fill="#fff2b0" />
                <path d={`M74 ${y - 9} L74 ${y + 9} L30 ${y + h} L30 ${y - h}Z`} fill={lvl === 2 ? '#f6a11d' : '#d9822b'} stroke="#5a2a06" strokeWidth="1.5" strokeLinejoin="round" />
                <path d={`M66 ${y - 7} L36 ${y - h + 4}`} stroke="#ffe0a8" strokeOpacity="0.6" strokeWidth="2" />
                {lvl === 2 && (
                  <text x="50" y={y + 1} textAnchor="middle" dominantBaseline="middle" fontFamily={FONT} fontWeight={800} fontSize="13" fill="#3a1800">
                    2
                  </text>
                )}
              </>
            ) : (
              <path d={`M74 ${y - 9} L74 ${y + 9} L34 ${y + 12} L34 ${y - 12}Z`} fill="none" stroke="#8090b8" strokeOpacity="0.55" strokeWidth="1.5" strokeDasharray="4 3" />
            )}
          </g>
        );
      })}

      {/* hull */}
      <path d="M72 20 H572 Q640 26 664 90 Q640 154 572 160 H72 Q64 90 72 20Z" fill="#26304f" stroke="#c9a25e" strokeWidth="2.5" strokeLinejoin="round" />
      <path d="M80 28 H570 Q624 34 646 76" fill="none" stroke="#ffffff" strokeOpacity="0.12" strokeWidth="3" />
      {/* owner's band */}
      <rect x="78" y="26" width="10" height="128" rx="3" fill={accent} stroke={edge} strokeWidth="1.5" />
      <path d="M340 26 V154 M400 26 V154" stroke="#3d4a73" strokeWidth="1.5" />

      {/* module bays */}
      {MODULE_SLOTS.map((id, i) => {
        const col = i % 3;
        const row = Math.floor(i / 3);
        const x = 98 + col * 80;
        const y = 30 + row * 64;
        const lvl = (ship.modules[id] ?? 0) as SfdModuleLevel;
        const lit = lvl > 0;
        const glyph = lvl === 2 ? '#ffd35a' : lit ? '#e8f4ff' : '#6d7aa3';
        const buildable = !!onModule && !!activeModules?.has(id);
        const tip = `${SFD_MODULE_SHORT[id]} module: ${lvl === 0 ? 'not built yet' : `level ${lvl}`}${buildable ? (lvl === 0 ? ' — click to build it' : ' — click to upgrade to level 2') : ''}`;
        return (
          <g
            key={id}
            className={buildable ? 'sf-bay is-buildable' : 'sf-bay'}
            {...(buildable
              ? {
                  role: 'button',
                  tabIndex: 0,
                  'aria-label': tip,
                  style: { cursor: 'pointer' },
                  onClick: () => onModule!(id),
                  onKeyDown: (e: React.KeyboardEvent) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onModule!(id);
                    }
                  },
                }
              : {})}
          >
            <title>{tip}</title>
            {buildable && <rect x={x - 4} y={y - 4} width="82" height="64" rx="10" fill="#ffd35a" fillOpacity="0.22" stroke="#ffd35a" strokeWidth="2" />}
            <rect
              x={x}
              y={y}
              width="74"
              height="56"
              rx="7"
              fill={lvl === 2 ? '#3a2f0e' : lit ? '#1f3a72' : '#151b33'}
              stroke={lvl === 2 ? '#ffd35a' : lit ? '#7fd7ff' : '#4a5578'}
              strokeWidth={lit ? 2 : 1.5}
              strokeDasharray={lit ? undefined : '5 4'}
            />
            <g transform={`translate(${x + 37} ${y + 22}) scale(1.15)`}>
              <ModuleGlyph id={id} color={glyph} />
            </g>
            <text x={x + 37} y={y + 49} textAnchor="middle" fontFamily={FONT} fontWeight={700} fontSize="12.5" fill={lit ? '#e8eeff' : '#8f9cc4'}>
              {SFD_MODULE_SHORT[id]}
            </text>
            {lvl === 2 && (
              <g>
                <circle cx={x + 64} cy={y + 10} r="8" fill="#ffd35a" stroke="#3a2f0e" strokeWidth="1.2" />
                <text x={x + 64} y={y + 11} textAnchor="middle" dominantBaseline="middle" fontFamily={FONT} fontWeight={800} fontSize="10" fill="#3a2f0e">
                  2
                </text>
              </g>
            )}
          </g>
        );
      })}

      {/* hangar */}
      {hangar.map((kind, i) => {
        const y = 52 + i * 76;
        return (
          <g key={`h${i}`}>
            <title>{kind ? `${kind === 'colony' ? 'Colony' : 'Trade'} ship in the hangar` : 'Empty hangar slot'}</title>
            <rect x="346" y={y - 22} width="48" height="44" rx="6" fill="#121831" stroke="#4a5578" strokeWidth="1.2" />
            {kind && (
              <g transform={`translate(370 ${y}) scale(1.05)`}>
                <path d="M-11 -2.6 L-17 0 L-11 2.6Z" fill="#ffb02e" />
                <path d="M-12 -4 H5 Q12 -4 15 0 Q12 4 5 4 H-12Z" fill={accent} stroke={edge} strokeWidth="1.3" strokeLinejoin="round" />
                {kind === 'colony' ? (
                  <path d="M-7 -4 A5.5 4.6 0 0 1 4 -4Z" fill={accent} stroke={edge} strokeWidth="1.1" />
                ) : (
                  <rect x="-8" y="-10.5" width="11" height="6.5" rx="1.2" fill={accent} stroke={edge} strokeWidth="1.1" />
                )}
                <text x="0" y="17" textAnchor="middle" fontFamily={FONT} fontWeight={700} fontSize="8.5" fill="#cfd8f5">
                  {kind === 'colony' ? 'COLONY' : 'TRADE'}
                </text>
              </g>
            )}
          </g>
        );
      })}

      {/* cargo bays + lab */}
      {goods.map((g, i) => {
        const [cx, cy] = dialPos[i]!;
        return g === 'tech' ? (
          <Dial key={g} cx={cx} cy={cy} value={ship.tech} cap={4} color={TECH_COLOR} label="Tech (lab)" kind="tech" />
        ) : (
          <Dial key={g} cx={cx} cy={cy} value={ship.dials[g]} cap={cap} color={SF_PLANET_PALETTE[duelKey(g)].mid} label={SFD_RESOURCE_LABEL[g]} kind={g} />
        );
      })}

      {/* cannons on the nose cone */}
      {cannonSlots.map((i) => {
        const y = 64 + i * 26;
        const lvl = ship.cannons[i];
        return (
          <g key={`c${i}`}>
            <title>{lvl ? `Level ${lvl} cannon (+${lvl} strength)` : 'Empty cannon slot'}</title>
            {lvl ? (
              <>
                <rect x="604" y={y - 5} width={lvl === 2 ? 60 : 48} height="10" rx="4" fill="#3a8ee6" stroke="#0d2f5c" strokeWidth="1.4" />
                {lvl === 2 && <rect x="604" y={y - 2} width="64" height="4" rx="2" fill="#9ad0ff" />}
                <circle cx="606" cy={y} r="7" fill="#1f5fae" stroke="#0d2f5c" strokeWidth="1.4" />
              </>
            ) : (
              <rect x="606" y={y - 4} width="44" height="8" rx="4" fill="none" stroke="#8090b8" strokeOpacity="0.55" strokeWidth="1.3" strokeDasharray="4 3" />
            )}
          </g>
        );
      })}
    </svg>
  );
}

// ---------------------------------------------------------------------------
// Cards
// ---------------------------------------------------------------------------

const TARGET_COLORS: Record<string, [string, string]> = {
  Andromeda: ['#9b7bff', '#3a2a7a'],
  Kassiopeia: ['#36d6c3', '#0f5a52'],
  Perseus: ['#ffb84d', '#7a4a10'],
  Mestor: ['#ff7aa8', '#7a1f45'],
};

function goodColor(good: string): string {
  if (good === 'tech') return TECH_COLOR;
  if (good === 'anyResource') return '#c9cfe6';
  return SF_PLANET_PALETTE[duelKey(good as SfdResource)].mid;
}

// A planet disc for card art (flat, self-contained).
function CardPlanet({ color, ring, cx = 40, cy = 32, r = 21 }: { color: string; ring?: string; cx?: number; cy?: number; r?: number }) {
  return (
    <g>
      <circle cx={cx} cy={cy} r={r + 5} fill={color} fillOpacity="0.18" />
      <circle cx={cx} cy={cy} r={r} fill={color} />
      <path d={`M${cx} ${cy - r} A${r} ${r} 0 0 1 ${cx} ${cy + r} A${r * 0.72} ${r} 0 0 0 ${cx} ${cy - r}Z`} fill="#000016" fillOpacity="0.32" />
      <ellipse cx={cx - r * 0.35} cy={cy - r * 0.38} rx={r * 0.32} ry={r * 0.2} fill="#ffffff" fillOpacity="0.4" />
      {ring && <ellipse cx={cx} cy={cy + 2} rx={r * 1.55} ry={r * 0.36} fill="none" stroke={ring} strokeWidth="3" strokeOpacity="0.9" />}
    </g>
  );
}

function CardArt({ card }: { card: SfdSectorCard }) {
  switch (card.kind) {
    case 'colonyPlanet':
      return <CardPlanet color={card.resource ? SF_PLANET_PALETTE[duelKey(card.resource)].mid : '#888'} />;
    case 'tradePlanet':
      return <CardPlanet color={goodColor(card.trade?.good ?? 'anyResource')} ring="#e8eeff" />;
    case 'outpost':
      return (
        <g transform="translate(40 32) scale(22)">
          <StationGlyph id="merchants" />
        </g>
      );
    case 'targetPlanet': {
      const [c, d] = TARGET_COLORS[card.name] ?? ['#c9cfe6', '#3a4060'];
      return (
        <g>
          <CardPlanet color={c} ring={d} />
          <path d="M40 4 L43 11 L50 11 L44.5 15.5 L46.5 22.5 L40 18.5 L33.5 22.5 L35.5 15.5 L30 11 L37 11Z" fill="#fff3c4" stroke="#7a4f0a" strokeWidth="1" transform="translate(22 -2) scale(0.6)" />
        </g>
      );
    }
    case 'asteroid':
      return (
        <g fill="#6b7080" stroke="#c3c8d6" strokeWidth="1.2">
          <path d="M18 30 C16 20 26 14 34 18 C42 14 50 22 46 32 C48 42 36 46 28 42 C20 44 16 38 18 30Z" />
          <path d="M52 18 C52 12 60 10 63 15 C68 16 67 24 62 25 C58 28 52 24 52 18Z" />
          <path d="M54 42 C54 37 60 36 62 40 C64 44 58 48 54 42Z" />
        </g>
      );
    case 'pirate':
      return (
        <g>
          <path d="M8 34 L30 22 H58 L72 32 L58 42 H30Z" fill="#1a0a0e" stroke="#ff5a4a" strokeWidth="1.6" strokeLinejoin="round" />
          <path d="M30 22 L38 10 H48 L44 22Z" fill="#2a0d12" stroke="#ff5a4a" strokeWidth="1.4" strokeLinejoin="round" />
          <circle cx="46" cy="32" r="6" fill="#f4ecdf" />
          <circle cx="44" cy="31" r="1.5" fill="#1a0a0e" />
          <circle cx="48" cy="31" r="1.5" fill="#1a0a0e" />
        </g>
      );
  }
}

const KIND_LABEL: Record<SfdSectorCard['kind'], string> = {
  colonyPlanet: 'Colony planet',
  tradePlanet: 'Trade planet',
  outpost: 'Outpost',
  targetPlanet: 'Mission target',
  asteroid: 'Asteroid field',
  pirate: 'Pirate',
};

function goodName(good: string): string {
  if (good === 'tech') return 'tech';
  if (good === 'anyResource') return 'any resource';
  return SFD_RESOURCE_LABEL[good as SfdResource]?.toLowerCase() ?? good;
}

export function cardSummary(card: SfdSectorCard): string {
  switch (card.kind) {
    case 'colonyPlanet':
      return `Colony planet: ${card.resource ? SFD_RESOURCE_LABEL[card.resource] : ''} on ${card.die ?? '?'}`;
    case 'tradePlanet':
    case 'outpost': {
      const t = card.trade;
      if (!t) return KIND_LABEL[card.kind];
      const dir = t.direction === 'both' ? 'Buy or sell' : t.direction === 'buy' ? 'Buy' : 'Sell';
      return `${dir} ${goodName(t.good)} for ${t.price} astro${t.uses ? ` (${t.uses}×)` : ''}${card.station ? ' · trade station site' : ''}`;
    }
    case 'targetPlanet':
      return `Mission target: ${card.name}`;
    case 'pirate':
      return `Pirate: ${card.pirateCannons ?? '?'} cannons${card.fameReward ? `, ${card.fameReward} fame` : ''}`;
    case 'asteroid':
      return 'Asteroid field';
  }
}

export function SectorCardView({
  card,
  acted,
  current,
  onClick,
  title,
}: {
  card: SfdSectorCard;
  acted?: boolean;
  current?: boolean;
  onClick?: () => void;
  title?: string;
}) {
  const t = card.trade;
  const body = (
    <>
      <svg className="sf-dcard-art" viewBox="0 0 80 64" aria-hidden>
        <CardArt card={card} />
      </svg>
      <span className="sf-dcard-name">{card.kind === 'pirate' ? 'Pirate' : card.name}</span>
      <span className="sf-dcard-info">
        {card.kind === 'colonyPlanet' && (
          <>
            <DieFace value={card.die ?? null} size={15} />
            {card.resource && <SfResourceIcon resource={duelKey(card.resource)} size={14} />}
          </>
        )}
        {(card.kind === 'tradePlanet' || card.kind === 'outpost') && t && (
          <>
            <span className="sf-dcard-dir" aria-hidden>
              {t.direction === 'both' ? '⇄' : t.direction === 'buy' ? '→' : '←'}
            </span>
            {t.good === 'tech' ? (
              <TechIcon size={14} />
            ) : t.good === 'anyResource' ? (
              <span className="sf-dcard-any">any</span>
            ) : (
              <SfResourceIcon resource={duelKey(t.good)} size={14} />
            )}
            <AstroIcon size={13} />
            {t.price}
            {t.uses ? <span className="sf-dcard-uses">{t.uses}×</span> : null}
            {card.station && <FriendshipIcon size={13} title="Trade station site" />}
          </>
        )}
        {card.kind === 'targetPlanet' && <span>mission</span>}
        {card.kind === 'pirate' && (
          <>
            <span title="Pirate cannons">⚔ {card.pirateCannons ?? '?'}</span>
            {card.fameReward ? (
              <>
                <FameIcon size={13} />
                {card.fameReward}
              </>
            ) : null}
          </>
        )}
      </span>
    </>
  );
  const cls = `sf-dcard sf-dcard-${card.kind}${acted ? ' is-acted' : ''}${current ? ' is-current' : ''}`;
  const tip = title ?? cardSummary(card);
  return onClick ? (
    <button type="button" className={cls} onClick={onClick} title={tip}>
      {body}
    </button>
  ) : (
    <div className={cls} title={tip}>
      {body}
    </div>
  );
}

// A face-down card: a sector stack, the reserve deck, a hidden pirate.
export function CardBack({
  label,
  count,
  active,
  onClick,
  title,
  warn,
}: {
  label: string;
  count?: number;
  active?: boolean;
  onClick?: () => void;
  title: string;
  warn?: boolean;
}) {
  const body = (
    <>
      <svg className="sf-dcard-art" viewBox="0 0 80 64" aria-hidden>
        <circle cx="40" cy="30" r="22" fill="#2a3a8a" fillOpacity="0.45" />
        <path d="M40 8 C47 16 49 26 49 34 V44 H31 V34 C31 26 33 16 40 8Z" fill="#dfe6ff" stroke="#0b1024" strokeWidth="1.4" />
        <circle cx="40" cy="26" r="3.6" fill="#7fd7ff" />
        <path d="M31 38 L24 48 H31Z M49 38 L56 48 H49Z" fill="#9aa8d8" stroke="#0b1024" strokeWidth="1.2" />
        <path d="M35 44 L40 56 L45 44Z" fill="#ffb02e" />
      </svg>
      <span className="sf-dcard-name">{label}</span>
      {count !== undefined && <span className="sf-dcard-info">{count} cards</span>}
    </>
  );
  const cls = `sf-dcard sf-dcard-back${active ? ' is-current' : ''}${warn ? ' is-warn' : ''}`;
  return onClick ? (
    <button type="button" className={cls} onClick={onClick} title={title}>
      {body}
    </button>
  ) : (
    <div className={cls} title={title}>
      {body}
    </div>
  );
}

const COST_ORDER: Array<SfdResource | 'tech' | 'astro'> = ['ore', 'fuel', 'carbon', 'food', 'goods', 'tech', 'astro'];

function CostIcon({ k }: { k: SfdResource | 'tech' | 'astro' }) {
  if (k === 'tech') return <TechIcon size={14} />;
  if (k === 'astro') return <AstroIcon size={14} />;
  return <SfResourceIcon resource={duelKey(k)} size={14} />;
}

export function MissionCardView({ mission, onClick, highlight }: { mission: SfdMissionCard; onClick?: () => void; highlight?: boolean }) {
  const [c, d] = TARGET_COLORS[mission.planetName] ?? ['#c9cfe6', '#3a4060'];
  const cost = mission.cost as Partial<Record<SfdResource | 'tech' | 'astro', number>>;
  const rewards = mission.rewardResources ?? {};
  const body = (
    <>
      <span className="sf-mcard-head">
        <svg width="26" height="20" viewBox="14 10 52 44" aria-hidden>
          <CardPlanet color={c} ring={d} r={14} />
        </svg>
        <span className="sf-mcard-name">{mission.planetName}</span>
        <span className="sf-mcard-no">#{mission.number}</span>
      </span>
      <span className="sf-mcard-row" title="Deliver">
        <span className="sf-mcard-tag">Needs</span>
        {COST_ORDER.filter((k) => (cost[k] ?? 0) > 0).map((k) => (
          <span key={k} className="sf-mcard-pip">
            <CostIcon k={k} />
            {cost[k]}
          </span>
        ))}
      </span>
      <span className="sf-mcard-row" title="Rewards">
        <span className="sf-mcard-tag">Gives</span>
        {mission.rewardAstro > 0 && (
          <span className="sf-mcard-pip">
            <AstroIcon size={14} />
            {mission.rewardAstro}
          </span>
        )}
        {(Object.entries(rewards) as Array<[SfdResource, number]>).map(([k, n]) =>
          n > 0 ? (
            <span key={k} className="sf-mcard-pip">
              <SfResourceIcon resource={duelKey(k)} size={14} />
              {n}
            </span>
          ) : null,
        )}
        {(mission.rewardTech ?? 0) > 0 && (
          <span className="sf-mcard-pip">
            <TechIcon size={14} />
            {mission.rewardTech}
          </span>
        )}
        {mission.vpIcon > 0 && <span className="sf-mcard-pip sf-mcard-vp">{mission.vpIcon} VP</span>}
        {mission.friendshipIcon > 0 && (
          <span className="sf-mcard-pip">
            <FriendshipIcon size={14} />
            {mission.friendshipIcon}
          </span>
        )}
        {mission.fameIcon > 0 && (
          <span className="sf-mcard-pip">
            <FameIcon size={14} />
            {mission.fameIcon}
          </span>
        )}
      </span>
    </>
  );
  const cls = `sf-mcard${highlight ? ' is-ready' : ''}`;
  const tip = `Mission #${mission.number} at ${mission.planetName}`;
  return onClick ? (
    <button type="button" className={cls} onClick={onClick} title={`${tip}: complete it`}>
      {body}
    </button>
  ) : (
    <div className={cls} title={tip}>
      {body}
    </div>
  );
}

export function SpecialCardView({ kind, holder }: { kind: 'friend' | 'hero'; holder: { name: string; color: PlayerColor } | null }) {
  const name = kind === 'friend' ? 'Friend of the People' : 'Hero of the People';
  return (
    <span
      className={`sf-chip sf-special${holder ? ' is-held' : ''}`}
      title={`${name}: ${kind === 'friend' ? 'most friendship icons' : 'most fame icons'} (at least 3), +1 VP — ${holder ? holder.name : 'unclaimed'}`}
    >
      {kind === 'friend' ? <FriendshipIcon size={15} /> : <FameIcon size={15} />}
      <span className="sf-special-name">{kind === 'friend' ? 'Friend' : 'Hero'}</span>
      {holder ? (
        <>
          <span className="sf-swatch" style={{ background: playerHex(holder.color) }} aria-hidden />
          {holder.name}
        </>
      ) : (
        <span className="sf-special-holder">—</span>
      )}
    </span>
  );
}
