import { createContext, useContext, type CSSProperties, type ReactNode } from 'react';
import type { PlayerId, RivalsPrincipality as Principality, RivalsRegion, RivalsSlotId } from '@/game/types';
import { RIVALS_CARDS } from '@/game/modules/rivals/catalogue';
import { useRivalsUi } from './rivalsUi';
import { nodeKey, regionKey, roadEndKey, siteKey } from './rivalsRules';
import { CardPoints } from './RivalsCard';
import { RV_ICON, RV_REGION_NAME, RV_RESOURCE_NAME, RV_SLOT_NAME } from './rivalsLabels';

// One principality laid out as on the table: the middle row alternates road
// positions and settlements / cities; each region sits above (or below) a
// road position, and each settlement's building sites sit between its two
// regions. A city's 2nd building sites are one row further out.
//
// Columns: road position i at 2i, settlement i at 2i + 1 (N settlements,
// N + 1 road positions / regions per row).

function Pickable({
  pickKey,
  className,
  style,
  label,
  children,
}: {
  pickKey: string;
  className: string;
  style: CSSProperties;
  label: string;
  children: ReactNode;
}) {
  const pick = useRivalsUi((s) => s.pick);
  const owner = useOwner();
  const live = !!pick && pick.owner === owner && pick.options.includes(pickKey);
  const picked = !!pick && pick.owner === owner && pick.selected.includes(pickKey);
  const cls = `${className}${live ? ' is-pickable' : ''}${picked ? ' is-picked' : ''}`;
  if (!live && !picked) {
    return (
      <div className={cls} style={style}>
        {children}
      </div>
    );
  }
  return (
    <button
      type="button"
      className={cls}
      style={style}
      aria-pressed={picked}
      aria-label={label}
      onClick={() => pick!.onPick(pickKey)}
    >
      {children}
    </button>
  );
}

// The principality's owner, for matching a board pick.
const OwnerContext = createContext<PlayerId>('');
function useOwner(): PlayerId {
  return useContext(OwnerContext);
}

function RegionCell({ reg, row, index, col, gridRow }: { reg: RivalsRegion; row: 'top' | 'bottom'; index: number; col: number; gridRow: number }) {
  const name = RV_REGION_NAME[reg.resource];
  return (
    <Pickable
      pickKey={regionKey(row, index)}
      className={`rv-region rv-region-${reg.resource}`}
      style={{ gridColumn: col, gridRow }}
      label={`${name} ${reg.die}, ${reg.stored} ${RV_RESOURCE_NAME[reg.resource].toLowerCase()} stored`}
    >
      <span className="rv-region-die" title={`Produces on a ${reg.die}`}>
        {reg.die}
      </span>
      <span className="rv-region-name">{name}</span>
      <span
        className="rv-region-stock"
        title={`${reg.stored} of 3 ${RV_RESOURCE_NAME[reg.resource].toLowerCase()} stored`}
        aria-label={`${reg.stored} of 3 stored`}
      >
        {[0, 1, 2].map((i) => (
          <span key={i} className={i < reg.stored ? 'rv-pip is-full' : 'rv-pip'} aria-hidden>
            {i < reg.stored ? RV_ICON[reg.resource] : ''}
          </span>
        ))}
      </span>
      {reg.goldCache !== undefined && (
        <span className="rv-region-cache" title={`Gold Cache: ${reg.goldCache} of 3 gold (safe from the Brigand Attack)`}>
          Gold Cache {RV_ICON.gold} {reg.goldCache}/3
        </span>
      )}
    </Pickable>
  );
}

function SiteCell({
  p,
  settlementIndex,
  slot,
  col,
  gridRow,
}: {
  p: Principality;
  settlementIndex: number;
  slot: RivalsSlotId;
  col: number;
  gridRow: number;
}) {
  const placed = p.settlements[settlementIndex]!.slots[slot];
  const def = placed ? RIVALS_CARDS[placed.cardId] : undefined;
  const under = placed?.underneath ? RIVALS_CARDS[placed.underneath] : undefined;
  const label = def
    ? `${def.name} (settlement ${settlementIndex + 1}, ${RV_SLOT_NAME[slot]})`
    : `Empty building site (settlement ${settlementIndex + 1}, ${RV_SLOT_NAME[slot]})`;
  return (
    <Pickable
      pickKey={siteKey({ settlementIndex, slot })}
      className={`rv-site${def ? ` is-filled rv-kind-${def.kind}` : ''}`}
      style={{ gridColumn: col, gridRow }}
      label={label}
    >
      {def ? (
        <span className="rv-site-card" title={`${def.name}: ${def.text}${under ? ` (on top of a ${under.name})` : ''}`}>
          <span className="rv-site-name">{def.name}</span>
          <CardPoints def={def} />
          {placed?.fromFaceUp && <span className="rv-site-note">face-up stack</span>}
        </span>
      ) : (
        <span className="rv-site-empty">site</span>
      )}
    </Pickable>
  );
}

export function RivalsPrincipalityView({ owner, p }: { owner: PlayerId; p: Principality }) {
  const n = p.settlements.length;
  const hasCity = p.settlements.some((s) => s.isCity);
  // Rows: [above2], top regions + above sites, middle, bottom regions + below sites, [below2].
  const rTopOuter = 1;
  const rTop = hasCity ? 2 : 1;
  const rMid = rTop + 1;
  const rBot = rMid + 1;
  const rBotOuter = rBot + 1;
  const cells: ReactNode[] = [];

  p.topRegions.forEach((reg, i) =>
    cells.push(<RegionCell key={reg.id} reg={reg} row="top" index={i} col={2 * i + 1} gridRow={rTop} />),
  );
  p.bottomRegions.forEach((reg, i) =>
    cells.push(<RegionCell key={reg.id} reg={reg} row="bottom" index={i} col={2 * i + 1} gridRow={rBot} />),
  );
  for (let i = 0; i <= n; i++) {
    const col = 2 * i + 1;
    if (i === 0 || i === n) {
      const side = i === 0 ? 'left' : 'right';
      const built = side === 'left' ? p.roadLeft : p.roadRight;
      cells.push(
        <Pickable
          key={`road-${side}`}
          pickKey={roadEndKey(side)}
          className={`rv-road rv-road-end${built ? ' is-built' : ''}`}
          style={{ gridColumn: col, gridRow: rMid }}
          label={built ? `Open road at the ${side} end` : `The ${side} end (no road)`}
        >
          {built ? <span title="An open road: a settlement can be built at its end">Road ▭</span> : <span className="rv-site-empty">{side} end</span>}
        </Pickable>,
      );
    } else {
      cells.push(
        <div key={`road-${i}`} className="rv-road is-built" style={{ gridColumn: col, gridRow: rMid }} title="Road">
          <span aria-hidden>━━</span>
          <span className="rv-sr">Road</span>
        </div>,
      );
    }
  }
  p.settlements.forEach((s, i) => {
    const col = 2 * i + 2;
    cells.push(
      <Pickable
        key={s.id}
        pickKey={nodeKey(i)}
        className={`rv-node${s.isCity ? ' is-city' : ''}`}
        style={{ gridColumn: col, gridRow: rMid }}
        label={`${s.isCity ? 'City' : 'Settlement'} ${i + 1}`}
      >
        <span className="rv-node-icon" aria-hidden>
          {s.isCity ? '🏰' : '🏠'}
        </span>
        <span className="rv-node-name">
          {s.isCity ? 'City' : 'Settlement'} {i + 1}
        </span>
        <span className="rv-node-vp">{s.isCity ? '2 VP' : '1 VP'}</span>
      </Pickable>,
    );
    cells.push(<SiteCell key={`${s.id}-above`} p={p} settlementIndex={i} slot="above" col={col} gridRow={rTop} />);
    cells.push(<SiteCell key={`${s.id}-below`} p={p} settlementIndex={i} slot="below" col={col} gridRow={rBot} />);
    if (s.isCity) {
      cells.push(<SiteCell key={`${s.id}-above2`} p={p} settlementIndex={i} slot="above2" col={col} gridRow={rTopOuter} />);
      cells.push(<SiteCell key={`${s.id}-below2`} p={p} settlementIndex={i} slot="below2" col={col} gridRow={rBotOuter} />);
    }
  });

  const columns = Array.from({ length: 2 * n + 1 }, (_, c) => (c % 2 === 0 ? 'var(--rv-region-w)' : 'var(--rv-node-w)')).join(' ');
  return (
    <OwnerContext.Provider value={owner}>
      <div className="rv-principality-scroll">
        <div className="rv-principality" style={{ gridTemplateColumns: columns }}>
          {cells}
        </div>
      </div>
    </OwnerContext.Provider>
  );
}
