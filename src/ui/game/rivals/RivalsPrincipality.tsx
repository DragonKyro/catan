import { createContext, useContext, type CSSProperties, type ReactNode } from 'react';
import type { PlayerId, RivalsPlacedCard, RivalsPrincipality as Principality, RivalsRegion, RivalsSlotId } from '@/game/types';
import { RIVALS_CARDS } from '@/game/modules/rivals/catalogue';
import { useRivalsUi } from './rivalsUi';
import { markerKey, metropolisKey, nodeKey, regionExpansionKey, regionKey, roadEndKey, roadKey, siteKey } from './rivalsRules';
import { CardPoints } from './RivalsCard';
import { RV_ICON, RV_REGION_NAME, RV_RESOURCE_NAME, RV_SLOT_NAME } from './rivalsLabels';

// One principality laid out as on the table: the middle row alternates road
// positions and settlements / cities; each region sits above (or below) a
// road position, and each settlement's building sites sit between its two
// regions. A city's 2nd building sites are one row further out — and so are
// region expansions, above a top region / below a bottom one. Road
// complements lie on their road, a metropolis on its city, marker cards in
// a strip under the principality. A foreign card (built here by the
// opponent) is marked as such.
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
  // One key, or several (a cell that more than one kind of pick may want:
  // a road end, a city with a metropolis…); a click sends the first live one.
  pickKey: string | string[];
  className: string;
  style?: CSSProperties;
  label: string;
  children: ReactNode;
}) {
  const pick = useRivalsUi((s) => s.pick);
  const owner = useOwner();
  const keys = Array.isArray(pickKey) ? pickKey : [pickKey];
  const mine = !!pick && pick.owner === owner;
  const liveKey = mine ? keys.find((k) => pick!.options.includes(k)) : undefined;
  const picked = mine && keys.some((k) => pick!.selected.includes(k));
  const cls = `${className}${liveKey ? ' is-pickable' : ''}${picked ? ' is-picked' : ''}`;
  if (!liveKey && !picked) {
    return (
      <div className={cls} style={style}>
        {children}
      </div>
    );
  }
  const clickKey = liveKey ?? keys.find((k) => pick!.selected.includes(k))!;
  return (
    <button
      type="button"
      className={cls}
      style={style}
      aria-pressed={picked}
      aria-label={label}
      onClick={() => pick!.onPick(clickKey)}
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

// "foreign card" note when the card's builder isn't the principality's owner.
function ForeignNote({ placed }: { placed: RivalsPlacedCard }) {
  const owner = useOwner();
  if (!placed.owner || placed.owner === owner) return null;
  return (
    <span className="rv-site-note rv-foreign" title="A foreign card: built here by the opponent, who owns it">
      foreign card
    </span>
  );
}

// Level / stored counters of a card that has them.
function CardCounters({ placed }: { placed: RivalsPlacedCard }) {
  const def = RIVALS_CARDS[placed.cardId];
  const parts: string[] = [];
  if (def?.levels && placed.level !== undefined) parts.push(def.levels.names?.[placed.level - 1] ?? `level ${placed.level}/${def.levels.max}`);
  if (def?.storage && placed.stored !== undefined) parts.push(`${RV_ICON[def.storage.resource]} ${placed.stored}/${def.storage.capacity}`);
  else if (def?.counter) parts.push(`${def.counter.icon} ${placed.stored ?? 0}/${def.counter.max} ${def.counter.name}`);
  else if (placed.stored !== undefined) parts.push(`${placed.stored} stored`);
  if (parts.length === 0) return null;
  return <span className="rv-site-note">{parts.join(' · ')}</span>;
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
    </Pickable>
  );
}

// A region expansion (Gold Cache, …) beside its region, one row further out.
function RegionExpansionCell({ reg, row, index, col, gridRow }: { reg: RivalsRegion; row: 'top' | 'bottom'; index: number; col: number; gridRow: number }) {
  const placed = reg.expansion!;
  const def = RIVALS_CARDS[placed.cardId];
  return (
    <Pickable
      pickKey={regionExpansionKey(row, index)}
      className={`rv-site is-filled rv-region-expansion${def ? ` rv-kind-${def.kind}` : ''}`}
      style={{ gridColumn: col, gridRow }}
      label={`${def?.name ?? placed.cardId} beside ${RV_REGION_NAME[reg.resource]} ${reg.die}`}
    >
      <span className="rv-site-card" title={def ? `${def.name}: ${def.text}` : placed.cardId}>
        <span className="rv-site-name">{def?.name ?? placed.cardId}</span>
        {def && <CardPoints def={def} />}
        <CardCounters placed={placed} />
        <ForeignNote placed={placed} />
      </span>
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
          {placed && <CardCounters placed={placed} />}
          {placed && <ForeignNote placed={placed} />}
        </span>
      ) : (
        <span className="rv-site-empty">site</span>
      )}
    </Pickable>
  );
}

function RoadComplement({ placed }: { placed: RivalsPlacedCard }) {
  const def = RIVALS_CARDS[placed.cardId];
  return (
    <span className="rv-road-card" title={def ? `${def.name} (road complement): ${def.text}` : placed.cardId}>
      <span className="rv-site-name">{def?.name ?? placed.cardId}</span>
      <CardCounters placed={placed} />
      <ForeignNote placed={placed} />
    </span>
  );
}

export function RivalsPrincipalityView({ owner, p }: { owner: PlayerId; p: Principality }) {
  const n = p.settlements.length;
  const hasCity = p.settlements.some((s) => s.isCity);
  const topOuter = hasCity || p.topRegions.some((r) => r.expansion);
  // Rows: [above2 + top region expansions], top regions + above sites,
  // middle, bottom regions + below sites, [below2 + bottom region expansions].
  const rTopOuter = 1;
  const rTop = topOuter ? 2 : 1;
  const rMid = rTop + 1;
  const rBot = rMid + 1;
  const rBotOuter = rBot + 1;
  const cells: ReactNode[] = [];

  p.topRegions.forEach((reg, i) => {
    cells.push(<RegionCell key={reg.id} reg={reg} row="top" index={i} col={2 * i + 1} gridRow={rTop} />);
    if (reg.expansion) cells.push(<RegionExpansionCell key={`${reg.id}-x`} reg={reg} row="top" index={i} col={2 * i + 1} gridRow={rTopOuter} />);
  });
  p.bottomRegions.forEach((reg, i) => {
    cells.push(<RegionCell key={reg.id} reg={reg} row="bottom" index={i} col={2 * i + 1} gridRow={rBot} />);
    if (reg.expansion) cells.push(<RegionExpansionCell key={`${reg.id}-x`} reg={reg} row="bottom" index={i} col={2 * i + 1} gridRow={rBotOuter} />);
  });
  for (let i = 0; i <= n; i++) {
    const col = 2 * i + 1;
    const complement = p.roadCards?.[i];
    if (i === 0 || i === n) {
      const side = i === 0 ? 'left' : 'right';
      const built = side === 'left' ? p.roadLeft : p.roadRight;
      cells.push(
        <Pickable
          key={`road-${side}`}
          pickKey={[roadEndKey(side), roadKey(i)]}
          className={`rv-road rv-road-end${built ? ' is-built' : ''}${complement ? ' has-complement' : ''}`}
          style={{ gridColumn: col, gridRow: rMid }}
          label={built ? `Open road at the ${side} end` : `The ${side} end (no road)`}
        >
          {built ? <span title="An open road: a settlement can be built at its end">Road ▭</span> : <span className="rv-site-empty">{side} end</span>}
          {complement && <RoadComplement placed={complement} />}
        </Pickable>,
      );
    } else {
      cells.push(
        <Pickable
          key={`road-${i}`}
          pickKey={roadKey(i)}
          className={`rv-road is-built${complement ? ' has-complement' : ''}`}
          style={{ gridColumn: col, gridRow: rMid }}
          label={complement ? `Road ${i} with ${RIVALS_CARDS[complement.cardId]?.name ?? complement.cardId}` : `Road ${i}`}
        >
          <span aria-hidden>━━</span>
          <span className="rv-sr">Road</span>
          {complement && <RoadComplement placed={complement} />}
        </Pickable>,
      );
    }
  }
  p.settlements.forEach((s, i) => {
    const col = 2 * i + 2;
    const metro = s.metropolis ? RIVALS_CARDS[s.metropolis.cardId] : undefined;
    cells.push(
      <Pickable
        key={s.id}
        pickKey={[nodeKey(i), metropolisKey(i)]}
        className={`rv-node${s.isCity ? ' is-city' : ''}${s.metropolis ? ' is-metropolis' : ''}`}
        style={{ gridColumn: col, gridRow: rMid }}
        label={`${s.metropolis ? `${metro?.name ?? 'Metropolis'} on city` : s.isCity ? 'City' : 'Settlement'} ${i + 1}`}
      >
        <span className="rv-node-icon" aria-hidden>
          {s.metropolis ? '🏛️' : s.isCity ? '🏰' : '🏠'}
        </span>
        <span className="rv-node-name">
          {s.isCity ? 'City' : 'Settlement'} {i + 1}
        </span>
        <span className="rv-node-vp">{s.isCity ? '2 VP' : '1 VP'}</span>
        {s.metropolis && (
          <span className="rv-site-note" title={metro ? `${metro.name}: ${metro.text}` : undefined}>
            {metro?.name ?? 'Metropolis'} (+{metro?.vp ?? 2} VP)
          </span>
        )}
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
      {(p.markers?.length ?? 0) > 0 && (
        <div className="rv-markers" aria-label="Marker cards">
          {p.markers!.map((m, i) => {
            const def = RIVALS_CARDS[m.card.cardId];
            const reg = m.row !== undefined && m.index !== undefined ? (m.row === 'top' ? p.topRegions : p.bottomRegions)[m.index] : undefined;
            return (
              <Pickable key={`marker-${i}`} pickKey={markerKey(i)} className="rv-site is-filled rv-kind-marker" label={`${def?.name ?? 'Marker card'}`}>
                <span className="rv-site-card" title={def ? `${def.name} (marker card): ${def.text}` : undefined}>
                  <span className="rv-site-name">{def?.name ?? m.card.cardId}</span>
                  {def && <CardPoints def={def} />}
                  <CardCounters placed={m.card} />
                  {reg && <span className="rv-site-note">beside {RV_REGION_NAME[reg.resource]} {reg.die}</span>}
                </span>
              </Pickable>
            );
          })}
        </div>
      )}
    </OwnerContext.Provider>
  );
}
