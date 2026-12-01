import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { PlayerId, RivalsChooseAction, RivalsLocation, RivalsResource } from '@/game/types';
import { RIVALS_RESOURCES } from '@/game/types';
import { RIVALS_CARDS } from '@/game/modules/rivals/catalogue';
import { cardAtLocation, rivalsResourcesOf, type RivalsGame } from '@/game/modules/rivals/state';
import { abilityRules } from '@/game/modules/rivals/sets/rulesRegistry';
import { DialogShell } from '@/ui/shared/DialogShell';
import { Button } from '@/ui/shared/Button';
import { sendRivals, useBoardPick } from '../rivalsUi';
import { locKey, parseLocKey, roomOf, siteLabel } from '../rivalsRules';
import { RivalsResourceChoice, RivalsResourcePicker } from '../RivalsCard';
import { stackLabel } from '../rivalsLabels';
import './darknessUi.css';

// UI pieces shared by the three Age of Darkness sets' prompts: reporting a
// form's fields, location / stack / resource choices, and the decision shell.

export function nameOf(game: RivalsGame, pid: PlayerId): string {
  return game.players.find((p) => p.id === pid)?.name ?? pid;
}

export const opponentId = (game: RivalsGame, pid: PlayerId): PlayerId => game.playerOrder.find((id) => id !== pid) ?? pid;

// Report a form's patch / missing text to the shared prompt after each change.
export function useReport<T>(onChange: (patch: T, missing: string | null) => void, patch: T, missing: string | null): void {
  const cb = useRef(onChange);
  cb.current = onChange;
  const key = JSON.stringify([patch, missing]);
  useEffect(() => {
    cb.current(patch, missing);
    // (`key` stands for both values.)
  }, [key]);
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="rv-section-field">
      <div className="rv-field-label">{label}</div>
      {children}
    </div>
  );
}

// Locations (cards) to pick from, mirrored on `owner`'s principality.
export function LocationPicker({
  game,
  owner,
  options,
  selected,
  onToggle,
  board = true,
}: {
  game: RivalsGame;
  owner: PlayerId;
  options: RivalsLocation[];
  selected: string[];
  onToggle: (key: string) => void;
  board?: boolean;
}) {
  const p = game.rivals.principalities[owner]!;
  useBoardPick(board ? owner : null, options.map(locKey), selected, onToggle);
  return (
    <ul className="rv-option-list">
      {options.map((loc) => {
        const k = locKey(loc);
        const def = RIVALS_CARDS[cardAtLocation(p, loc)?.cardId ?? ''];
        return (
          <li key={k}>
            <button type="button" className={`rv-option${selected.includes(k) ? ' is-on' : ''}`} aria-pressed={selected.includes(k)} onClick={() => onToggle(k)} title={def?.text}>
              {def && <strong>{def.name}</strong>}
              <span className="rv-option-sub">{siteLabel(p, loc)}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export const toLoc = (k: string, inId?: PlayerId): RivalsLocation => {
  const loc = parseLocKey(k);
  return inId ? ({ ...loc, in: inId } as RivalsLocation) : loc;
};

// A draw stack (blind: its back and size only).
export function StackPicker({
  game,
  value,
  onChange,
  exclude = [],
  note,
}: {
  game: RivalsGame;
  value: string | null;
  onChange: (id: string) => void;
  exclude?: readonly string[];
  note?: (stackId: string) => string | null;
}) {
  return (
    <ul className="rv-option-list">
      {game.rivals.drawStacks.map((st) => {
        const off = st.cards.length === 0 || exclude.includes(st.id);
        const extra = note?.(st.id);
        return (
          <li key={st.id}>
            <button
              type="button"
              className={`rv-option${value === st.id ? ' is-on' : ''}`}
              aria-pressed={value === st.id}
              disabled={off}
              onClick={() => onChange(st.id)}
            >
              <strong>{stackLabel(st)}</strong>
              <span className="rv-option-sub">
                {st.cards.length} card{st.cards.length === 1 ? '' : 's'}
                {extra ? ` — ${extra}` : ''}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

// A <select> of draw stacks (one per card to draw / put away).
export function StackSelect({
  game,
  value,
  onChange,
  only,
  label,
}: {
  game: RivalsGame;
  value: string;
  onChange: (id: string) => void;
  only?: readonly string[];
  label: string;
}) {
  const stacks = game.rivals.drawStacks.filter((st) => (only ? only.includes(st.id) : st.cards.length > 0));
  return (
    <label className="rv-select-row">
      <span className="rv-field-label">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {stacks.map((st) => (
          <option key={st.id} value={st.id}>
            {stackLabel(st)} ({st.cards.length})
          </option>
        ))}
      </select>
    </label>
  );
}

// Resources taken from the supply (room-capped) or a stock.
export function ResourcePicks({
  game,
  pid,
  value,
  onChange,
  max,
  allowed,
  from,
}: {
  game: RivalsGame;
  pid: PlayerId;
  value: RivalsResource[];
  onChange: (v: RivalsResource[]) => void;
  max: number;
  allowed?: readonly RivalsResource[];
  // Taken from this player's stock (else the supply).
  from?: PlayerId;
}) {
  const room = roomOf(game.rivals.principalities[pid]!);
  const stock = from ? rivalsResourcesOf(game.rivals.principalities[from]!) : null;
  const types = allowed ?? RIVALS_RESOURCES;
  const caps = Object.fromEntries(types.map((r) => [r, stock ? Math.min(stock[r], room[r]) : room[r]]));
  return <RivalsResourcePicker value={value} onChange={onChange} max={max} allowed={types} caps={caps} capLabel={stock ? 'can take' : 'room'} />;
}

// Resources given from one's own stock.
export function ResourceGives({ game, pid, value, onChange, max, allowed }: { game: RivalsGame; pid: PlayerId; value: RivalsResource[]; onChange: (v: RivalsResource[]) => void; max: number; allowed?: readonly RivalsResource[] }) {
  const have = rivalsResourcesOf(game.rivals.principalities[pid]!);
  return <RivalsResourcePicker value={value} onChange={onChange} max={max} allowed={allowed} caps={have} capLabel="have" />;
}

export function OneResource({
  value,
  onChange,
  options = RIVALS_RESOURCES,
  disabled,
}: {
  value: RivalsResource | null;
  onChange: (r: RivalsResource) => void;
  options?: readonly RivalsResource[];
  disabled?: (r: RivalsResource) => string | null;
}) {
  return <RivalsResourceChoice value={value} onChange={onChange} options={options} disabledReason={disabled} />;
}

// A decision prompt with one primary answer (and optional others).
export function DecisionShell({
  title,
  playerId,
  answer,
  ready,
  primary,
  others = [],
  children,
}: {
  title: string;
  playerId: PlayerId;
  answer: Omit<RivalsChooseAction, 'type' | 'playerId'>;
  ready: boolean;
  primary: string;
  others?: Array<{ label: string; answer: Omit<RivalsChooseAction, 'type' | 'playerId'>; disabled?: boolean }>;
  children: ReactNode;
}) {
  return (
    <DialogShell
      title={title}
      footer={
        <>
          {others.map((o) => (
            <Button key={o.label} disabled={o.disabled} onClick={() => sendRivals({ type: 'rivalsChoose', playerId, ...o.answer })}>
              {o.label}
            </Button>
          ))}
          <Button variant="primary" disabled={!ready} onClick={() => sendRivals({ type: 'rivalsChoose', playerId, ...answer })}>
            {primary}
          </Button>
        </>
      }
    >
      {children}
    </DialogShell>
  );
}

export function useToggleList(max: number): [string[], (k: string) => void, (v: string[]) => void] {
  const [list, setList] = useState<string[]>([]);
  const toggle = (k: string) => setList((cur) => (cur.includes(k) ? cur.filter((x) => x !== k) : cur.length >= max ? [...cur.slice(1), k] : [...cur, k]));
  return [list, toggle, setList];
}

// Why one mode of a placed card's ability can't be used now (null = it can).
export function abilityIssue(game: RivalsGame, pid: PlayerId, location: RivalsLocation, ability?: string): string | null {
  const hostId = location.in ?? pid;
  const placed = cardAtLocation(game.rivals.principalities[hostId]!, location);
  const def = placed ? RIVALS_CARDS[placed.cardId] : undefined;
  const ab = def ? abilityRules(def.id) : undefined;
  if (!placed || !def || !ab) return 'No ability';
  const oppId = game.playerOrder.find((id) => id !== pid) ?? pid;
  return ab.usable?.({ state: game, playerId: pid, opponentId: oppId, hostId, location, placed, def, ...(ability ? { ability } : {}) }) ?? null;
}

// A resource choice's disabled reason: no room to store it (and, with
// `stockOf`, that player doesn't have it).
export function receivable(game: RivalsGame, pid: PlayerId, stockOf?: PlayerId): (r: RivalsResource) => string | null {
  const room = roomOf(game.rivals.principalities[pid]!);
  const stock = stockOf ? rivalsResourcesOf(game.rivals.principalities[stockOf]!) : null;
  return (r) => (room[r] <= 0 ? 'No room to store it' : stock && stock[r] <= 0 ? 'They have none' : null);
}
