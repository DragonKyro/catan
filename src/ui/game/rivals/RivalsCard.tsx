import type { ReactNode } from 'react';
import type { RivalsResource, RivalsThemeSet } from '@/game/types';
import { RIVALS_RESOURCES } from '@/game/types';
import { RIVALS_CARDS, placementOf, type RivalsCardDef } from '@/game/modules/rivals/catalogue';
import { RV_ICON, RV_KIND_NAME, RV_PLACEMENT_NAME, RV_RESOURCE_NAME, RV_SET_NAME, costParts, costWords } from './rivalsLabels';

// A resource with its count: "🌲 2".
export function RvRes({
  resource,
  count,
  dim,
  title,
}: {
  resource: RivalsResource;
  count?: number;
  dim?: boolean;
  title?: string;
}) {
  return (
    <span
      className={`rv-res rv-res-${resource}${dim ? ' is-dim' : ''}`}
      title={title ?? (count !== undefined ? `${count} ${RV_RESOURCE_NAME[resource].toLowerCase()}` : RV_RESOURCE_NAME[resource])}
    >
      <span aria-hidden>{RV_ICON[resource]}</span>
      {count !== undefined && <span className="rv-res-count">{count}</span>}
      <span className="rv-sr">{RV_RESOURCE_NAME[resource]}</span>
    </span>
  );
}

// The symbols printed on a card: VP, strength, commerce, skill, progress,
// sail and cannon points (the Era of Explorers).
export function CardPoints({ def }: { def: RivalsCardDef }) {
  const items: Array<[string, number | undefined, string]> = [
    ['★', def.vp, 'victory point'],
    ['🪓', def.strength, 'strength point'],
    ['⚖️', def.commerce, 'commerce point'],
    ['🎵', def.skill, 'skill point'],
    ['📖', def.progress, 'progress point'],
    ['⛵', def.sail, 'sail point'],
    ['💣', def.cannon, 'cannon point'],
  ];
  const shown = items.filter(([, n]) => (n ?? 0) > 0);
  if (shown.length === 0) return null;
  return (
    <span className="rv-points">
      {shown.map(([icon, n, label]) => (
        <span key={label} className="rv-point" title={`${n} ${label}${n === 1 ? '' : 's'}`}>
          {icon}
          {n! > 1 ? n : ''}
        </span>
      ))}
    </span>
  );
}

export function CostLine({ cost }: { cost: Partial<Record<RivalsResource, number>> }) {
  const any = RIVALS_RESOURCES.some((r) => (cost[r] ?? 0) > 0);
  return (
    <span className="rv-cost" title={`Cost: ${costWords(cost)}`}>
      {any ? costParts(cost) : 'free'}
    </span>
  );
}

// A card face (hand, face-up stack, a stack the rules let you look through,
// the discard pile).
export function RivalsCardFace({
  cardId,
  set,
  cost,
  status,
  selected,
  onClick,
  children,
  compact,
}: {
  cardId: string;
  set?: RivalsThemeSet;
  // The cost to show (the effective one for the viewer); the printed one by default.
  cost?: Partial<Record<RivalsResource, number>>;
  // A line under the text: why it can't be played, a note.
  status?: string | null;
  selected?: boolean;
  onClick?: () => void;
  children?: ReactNode;
  compact?: boolean;
}) {
  const def = RIVALS_CARDS[cardId];
  if (!def) return <div className="rv-card">{cardId}</div>;
  const body = (
    <>
      <div className="rv-card-head">
        <span className="rv-card-name">{def.name}</span>
        {def.kind !== 'action' && <CostLine cost={cost ?? def.cost} />}
        {def.extraCost && <span className="rv-cost rv-cost-extra" title={`Also costs ${def.extraCost}`}>+ {def.extraCost}</span>}
      </div>
      <div className="rv-card-meta">
        <span>
          {RV_KIND_NAME[def.kind]}
          {def.unique ? ' (1x)' : ''}
        </span>
        {/* The second tab (where it goes), on the expansions' cards. */}
        {def.placement && RV_PLACEMENT_NAME[placementOf(def)] && (
          <span className="rv-card-tab" title="Where the card goes">
            {RV_PLACEMENT_NAME[placementOf(def)]}
            {def.foreign ? ' (foreign)' : ''}
          </span>
        )}
        <CardPoints def={def} />
        {set && <span className={`rv-card-set rv-set-${set}`}>{RV_SET_NAME[set]}</span>}
      </div>
      {!compact && <div className="rv-card-text">{def.text}</div>}
      {status && <div className="rv-card-status">{status}</div>}
    </>
  );
  const cls = `rv-card rv-kind-${def.kind}${selected ? ' is-selected' : ''}${onClick ? ' is-clickable' : ''}${compact ? ' is-compact' : ''}`;
  return onClick ? (
    <div className={cls}>
      <button type="button" className="rv-card-pick" onClick={onClick} aria-pressed={!!selected} title={def.text}>
        {body}
      </button>
      {children && <div className="rv-card-actions">{children}</div>}
    </div>
  ) : (
    <div className={cls} title={compact ? def.text : undefined}>
      {body}
      {children && <div className="rv-card-actions">{children}</div>}
    </div>
  );
}

// A face-down card (an opponent's hand card, a draw stack).
export function RivalsCardBack({ set, label }: { set?: RivalsThemeSet; label?: string }) {
  return (
    <span className={`rv-card-back${set ? ` rv-set-${set}` : ''}`} aria-label={label ?? 'face-down card'} title={label}>
      <span aria-hidden>✦</span>
    </span>
  );
}

// Pick a multiset of resources (+ / − per type) up to `max` in total.
export function RivalsResourcePicker({
  value,
  onChange,
  max,
  allowed,
  caps,
  capLabel = 'room',
}: {
  value: RivalsResource[];
  onChange: (next: RivalsResource[]) => void;
  max: number;
  allowed?: readonly RivalsResource[];
  // Per-type ceiling (what fits, what the opponent has…).
  caps?: Partial<Record<RivalsResource, number>>;
  capLabel?: string;
}) {
  const types = allowed ?? RIVALS_RESOURCES;
  const count = (r: RivalsResource) => value.filter((x) => x === r).length;
  const add = (r: RivalsResource) => onChange([...value, r]);
  const remove = (r: RivalsResource) => {
    const i = value.lastIndexOf(r);
    if (i >= 0) onChange(value.filter((_, k) => k !== i));
  };
  return (
    <div className="rv-picker" role="group">
      {types.map((r) => {
        const n = count(r);
        const cap = caps?.[r];
        const full = value.length >= max || (cap !== undefined && n >= cap);
        return (
          <div key={r} className={`rv-picker-row${cap === 0 ? ' is-dim' : ''}`}>
            <RvRes resource={r} />
            <span className="rv-picker-name">{RV_RESOURCE_NAME[r]}</span>
            <button
              type="button"
              className="rv-picker-btn"
              onClick={() => remove(r)}
              disabled={n === 0}
              aria-label={`Less ${RV_RESOURCE_NAME[r].toLowerCase()}`}
            >
              −
            </button>
            <span className="rv-picker-value">{n}</span>
            <button
              type="button"
              className="rv-picker-btn"
              onClick={() => add(r)}
              disabled={full}
              aria-label={`More ${RV_RESOURCE_NAME[r].toLowerCase()}`}
            >
              +
            </button>
            {cap !== undefined && (
              <span className="rv-picker-cap">
                {capLabel} {cap}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

// One resource type from a short list (Brigands' type, Tithe Barn, trades…).
export function RivalsResourceChoice({
  value,
  onChange,
  options,
  disabledReason,
}: {
  value: RivalsResource | null;
  onChange: (r: RivalsResource) => void;
  options: readonly RivalsResource[];
  disabledReason?: (r: RivalsResource) => string | null;
}) {
  return (
    <div className="rv-choice-row" role="radiogroup">
      {options.map((r) => {
        const why = disabledReason?.(r) ?? null;
        return (
          <button
            key={r}
            type="button"
            role="radio"
            aria-checked={value === r}
            className={`rv-choice${value === r ? ' is-on' : ''}`}
            disabled={!!why}
            title={why ?? RV_RESOURCE_NAME[r]}
            onClick={() => onChange(r)}
          >
            <RvRes resource={r} /> {RV_RESOURCE_NAME[r]}
          </button>
        );
      })}
    </div>
  );
}
