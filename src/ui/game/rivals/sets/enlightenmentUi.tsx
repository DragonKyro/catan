import { useEffect, type ReactNode } from 'react';
import type { PlayerId, RivalsPending, RivalsResource } from '@/game/types';
import { RIVALS_RESOURCES } from '@/game/types';
import type { RivalsGame } from '@/game/modules/rivals/state';
import { DialogShell } from '@/ui/shared/DialogShell';
import { Button } from '@/ui/shared/Button';
import { sendRivals } from '../rivalsUi';
import { stackLabel } from '../rivalsLabels';

// Small pieces shared by the Age of Enlightenment sets' prompts (the Era of
// Sages, the Era of Prosperity): option lists, yes / no decisions, a draw
// stack picker. Markup follows the shared prompts (.rv-option, .rv-choice).

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="rv-section-field">
      <div className="rv-field-label">{label}</div>
      {children}
    </div>
  );
}

export interface Opt<K extends string | number> {
  key: K;
  label: ReactNode;
  sub?: ReactNode;
  disabled?: string | null;
}

// One choice from a list (aria-pressed buttons).
export function OptionList<K extends string | number>({
  options,
  value,
  onChange,
}: {
  options: Array<Opt<K>>;
  value: K | null;
  onChange: (k: K) => void;
}) {
  return (
    <ul className="rv-option-list">
      {options.map((o) => (
        <li key={String(o.key)}>
          <button
            type="button"
            className={`rv-option${value === o.key ? ' is-on' : ''}`}
            aria-pressed={value === o.key}
            disabled={!!o.disabled}
            title={o.disabled ?? undefined}
            onClick={() => onChange(o.key)}
          >
            {o.label}
            {o.sub && <span className="rv-option-sub">{o.sub}</span>}
          </button>
        </li>
      ))}
    </ul>
  );
}

// Report a composer / ability form's patch whenever it changes.
export function useReport<P>(onChange: (patch: P, missing: string | null) => void, patch: P, missing: string | null): void {
  const key = JSON.stringify(patch) + '|' + (missing ?? '');
  useEffect(() => onChange(patch, missing), [key]); // eslint-disable-line react-hooks/exhaustive-deps
}

// A yes / no decision (`use`): the primary button says yes.
export function YesNoDecision({
  head,
  title,
  yes,
  no,
  children,
  yesDisabled,
}: {
  head: RivalsPending;
  title: string;
  yes: string;
  no: string;
  children: ReactNode;
  yesDisabled?: string | null;
}) {
  return (
    <DialogShell
      title={title}
      footer={
        <>
          <Button onClick={() => sendRivals({ type: 'rivalsChoose', playerId: head.playerId, use: false })}>{no}</Button>
          <Button
            variant="primary"
            disabled={!!yesDisabled}
            title={yesDisabled ?? undefined}
            onClick={() => sendRivals({ type: 'rivalsChoose', playerId: head.playerId, use: true })}
          >
            {yes}
          </Button>
        </>
      }
    >
      {children}
    </DialogShell>
  );
}

// The draw stacks with cards, as options ("Basic Set 2 (9)").
export function stackOptions(game: RivalsGame, counts?: Map<string, number>): Array<Opt<string>> {
  return game.rivals.drawStacks.map((st) => {
    const left = counts?.get(st.id) ?? st.cards.length;
    return { key: st.id, label: `${stackLabel(st)} (${left})`, disabled: left > 0 ? null : 'Empty' };
  });
}

export function nameOf(game: RivalsGame, pid: PlayerId): string {
  return game.players.find((p) => p.id === pid)?.name ?? pid;
}

// Resource types with something in them (for "give" pickers).
export function heldTypes(have: Record<RivalsResource, number>): RivalsResource[] {
  return RIVALS_RESOURCES.filter((r) => have[r] > 0);
}
