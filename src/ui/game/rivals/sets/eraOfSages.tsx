import { useState } from 'react';
import type { PlayerId, RivalsLocation, RivalsPending, RivalsResource } from '@/game/types';
import { RIVALS_RESOURCES } from '@/game/types';
import { RIVALS_CARDS } from '@/game/modules/rivals/catalogue';
import { GROVE_OWLS } from '@/game/modules/rivals/sets/eraOfSages/cards';
import { OWL_MAX, owlsOf, sagesOf } from '@/game/modules/rivals/sets/eraOfSages/owls';
import {
  EVENT_DIE_CHOICES,
  coleTargets,
  dataOf,
  manifestoLocation,
  manifestoVpOf,
  upgradableSettlements,
} from '@/game/modules/rivals/sets/eraOfSages/rules';
import { cardAtLocation, opponentOf, ownCards, rivalsResourcesOf, rivalsThemeSetsInPlay, storageRoom, type RivalsGame } from '@/game/modules/rivals/state';
import { DialogShell } from '@/ui/shared/DialogShell';
import { Button } from '@/ui/shared/Button';
import { sendRivals, useBoardPick } from '../rivalsUi';
import { matchingStacks, regionExpansionKey, regionKey, regionLabel, settlementLabel } from '../rivalsRules';
import { RivalsCardFace, RivalsResourceChoice, RivalsResourcePicker } from '../RivalsCard';
import { RV_EVENT_CARD_TEXT, RV_EVENT_DIE, RV_REGION_NAME, eventCardName, stackLabel } from '../rivalsLabels';
import './enlightenment.css';
import type { RivalsAbilityFieldsProps, RivalsComposerFieldsProps, RivalsDecisionProps, RivalsSetUi } from './types';
import { Field, OptionList, YesNoDecision, heldTypes, nameOf, stackOptions, useReport, type Opt } from './enlightenmentUi';

// The Era of Sages' UI: the owls on each principality's sages and the
// Manifesto (drawn beside the principality), the forms of its action cards
// and abilities, and a prompt for every decision. The shared prompt dock
// shows a decision only on the deciding seat's device; the event stack and
// a draw stack are shown only where a card lets the player look.

const sageName = (cardId: string) => RIVALS_CARDS[cardId]?.name.split(',')[0] ?? cardId;

function sageOptions(game: RivalsGame, pid: PlayerId, roomOnly: boolean): Array<Opt<string>> {
  const p = game.rivals.principalities[pid]!;
  return sagesOf(p).map((s) => ({
    key: regionExpansionKey(s.loc.row, s.loc.index),
    label: `${sageName(s.cardId)} — beside ${regionLabel(p, s.loc.row, s.loc.index)}`,
    sub: `🦉 ${s.owls}/${OWL_MAX}`,
    disabled: roomOnly && s.owls >= OWL_MAX ? 'No room for an owl' : null,
  }));
}

const locOf = (key: string): RivalsLocation => {
  const [, row, i] = key.split(':');
  return { at: 'region', row: row as 'top' | 'bottom', index: Number(i) };
};

// ---------------------------------------------------------------------------
// Board extras: owls and the Manifesto
// ---------------------------------------------------------------------------

function SagesExtras({ game, owner }: { game: RivalsGame; owner: PlayerId; viewer: PlayerId | null }) {
  if (!rivalsThemeSetsInPlay(game).includes('eraOfSages')) return null;
  const p = game.rivals.principalities[owner]!;
  const sages = sagesOf(p);
  const manifesto = manifestoLocation(p);
  if (sages.length === 0 && !manifesto) return null;
  return (
    <div className="rv-set-extras rv-sages" aria-label="Owls and the Manifesto">
      <span className="rv-field-label">Era of Sages</span>
      <span className="rv-stat" title="Owls (wisdom points) on the sages: no resources, never robbed">
        🦉 {owlsOf(p)} owl{owlsOf(p) === 1 ? '' : 's'}
      </span>
      {sages.map((s) => (
        <span key={`${s.loc.row}${s.loc.index}`} className="rv-site-note" title={`${RIVALS_CARDS[s.cardId]?.name}: ${s.owls} of ${OWL_MAX} owls`}>
          {sageName(s.cardId)} {'🦉'.repeat(s.owls)}
          {'·'.repeat(OWL_MAX - s.owls)}
        </span>
      ))}
      {manifesto && (
        <span className="rv-stat" title="Manifesto of Humane Conduct: its level is its victory points">
          📜 Manifesto ★ {manifestoVpOf(p)}/3
        </span>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Composer fields (action cards)
// ---------------------------------------------------------------------------

function CityField({ game, pid, onChange, why }: { game: RivalsGame; pid: PlayerId; onChange: RivalsComposerFieldsProps['onChange']; why: string }) {
  const p = game.rivals.principalities[pid]!;
  const options = upgradableSettlements(p);
  const [pick, setPick] = useState<number | null>(options.length === 1 ? options[0]! : null);
  useReport(onChange, pick !== null ? { settlementIndex: pick } : {}, pick !== null ? null : 'Choose the settlement to upgrade');
  useBoardPick(pid, options.map((i) => `n:${i}`), pick !== null ? [`n:${pick}`] : [], (k) => setPick(Number(k.split(':')[1])));
  return (
    <Field label={why}>
      <OptionList options={options.map((i) => ({ key: i, label: settlementLabel(p, i) }))} value={pick} onChange={setPick} />
    </Field>
  );
}

function WiseCompensationFields({ game, pid, onChange }: RivalsComposerFieldsProps) {
  return <CityField game={game} pid={pid} onChange={onChange} why="The settlement that becomes a city (free of resources; 3 owls)" />;
}

function PowerOfTheGrovesFields({ game, pid, onChange }: RivalsComposerFieldsProps) {
  const p = game.rivals.principalities[pid]!;
  const groves = ownCards(p).filter((x) => GROVE_OWLS[x.def.id] !== undefined).length;
  const [picks, setPicks] = useState<string[]>([]);
  const opts = sageOptions(game, pid, true);
  useReport(onChange, picks.length > 0 ? { params: { sages: picks.map(locOf) } } : {}, null);
  useBoardPick(pid, opts.filter((o) => !o.disabled).map((o) => o.key), picks, (k) => setPicks((cur) => (cur.length >= groves ? [...cur.slice(1), k] : [...cur, k])));
  return (
    <Field label={`${groves} owl${groves === 1 ? '' : 's'} (1 per grove): pick a sage for each, or leave it to the sages with the most room`}>
      <OptionList options={opts} value={null} onChange={(k) => setPicks((cur) => (cur.length >= groves ? [...cur.slice(1), k] : [...cur, k]))} />
      {picks.length > 0 && (
        <p className="rv-prompt-sub">
          Owls to: {picks.map((k) => opts.find((o) => o.key === k)?.label).join('; ')}{' '}
          <Button size="sm" onClick={() => setPicks([])}>
            Clear
          </Button>
        </p>
      )}
    </Field>
  );
}

function OwlNote({ game, pid, n }: { game: RivalsGame; pid: PlayerId; n: number }) {
  const have = owlsOf(game.rivals.principalities[pid]!);
  return (
    <p className="rv-prompt-sub">
      Costs {n} owl{n === 1 ? '' : 's'} (you have {have}); owls are paid from the sages holding the most.
    </p>
  );
}

const owlNoteFields =
  (n: number) =>
  ({ game, pid, onChange }: RivalsComposerFieldsProps) => {
    useReport(onChange, {}, null);
    return <OwlNote game={game} pid={pid} n={n} />;
  };

// ---------------------------------------------------------------------------
// Ability fields
// ---------------------------------------------------------------------------

function StacksField({ game, count, onChange }: { game: RivalsGame; count: number; onChange: (ids: string[]) => void }) {
  const [ids, setIds] = useState<string[]>([]);
  const counts = new Map(game.rivals.drawStacks.map((st) => [st.id, st.cards.length]));
  for (const id of ids) counts.set(id, (counts.get(id) ?? 0) - 1);
  const add = (id: string) => {
    const next = ids.length >= count ? ids : [...ids, id];
    setIds(next);
    onChange(next);
  };
  return (
    <Field label={`Draw ${count} card${count === 1 ? '' : 's'}: pick the stack for each (${ids.length}/${count})`}>
      <OptionList options={stackOptions(game, counts).map((o) => ({ ...o, disabled: o.disabled ?? (ids.length >= count ? 'All chosen' : null) }))} value={null} onChange={add} />
      {ids.length > 0 && (
        <p className="rv-prompt-sub">
          {ids.map((id) => stackLabel(game.rivals.drawStacks.find((s) => s.id === id)!)).join(', ')}{' '}
          <Button
            size="sm"
            onClick={() => {
              setIds([]);
              onChange([]);
            }}
          >
            Clear
          </Button>
        </p>
      )}
    </Field>
  );
}

// The forms of the groves you can use during your turn (also through Cole).
function GroveForm({ game, groveId, onChange }: { game: RivalsGame; groveId: string; onChange: (patch: Record<string, unknown>, missing: string | null) => void }) {
  const total = game.rivals.drawStacks.reduce((n, st) => n + st.cards.length, 0);
  const want = Math.min(3, total);
  const [ids, setIds] = useState<string[]>([]);
  const [stack, setStack] = useState<string | null>(null);
  const [face, setFace] = useState<number | null>(null);
  if (groveId === 'groveOfFraternity') {
    return (
      <>
        <StacksField
          game={game}
          count={want}
          onChange={(next) => {
            setIds(next);
            onChange({ params: { stackIds: next } }, next.length === want ? null : `Pick ${want - next.length} more`);
          }}
        />
        {ids.length === 0 && <MissingInit onChange={onChange} text={`Pick the stacks for ${want} cards`} />}
        <p className="rv-prompt-sub">Then your opponent may draw 1 card. You may play the cards you drew at once.</p>
      </>
    );
  }
  if (groveId === 'groveOfFreedom') {
    return (
      <Field label="The draw stack to look through (you take 1 card of your choice from it)">
        <OptionList
          options={stackOptions(game)}
          value={stack}
          onChange={(k) => {
            setStack(k);
            onChange({ params: { stackId: k } }, null);
          }}
        />
        {!stack && <MissingInit onChange={onChange} text="Choose a draw stack" />}
      </Field>
    );
  }
  if (groveId === 'groveOfJustice') {
    return (
      <Field label="The event die will show">
        <div className="rv-choice-row">
          {EVENT_DIE_CHOICES.map((f, i) => (
            <button
              key={f}
              type="button"
              className={`rv-choice${face === i ? ' is-on' : ''}`}
              aria-pressed={face === i}
              onClick={() => {
                setFace(i);
                onChange({ option: i }, null);
              }}
            >
              {RV_EVENT_DIE[f].icon} {RV_EVENT_DIE[f].name}
            </button>
          ))}
        </div>
        {face === null && <MissingInit onChange={onChange} text="Choose the event die result" />}
      </Field>
    );
  }
  return <MissingInit onChange={onChange} text={null} note="You'll see the 3 topmost event cards and choose which go under the stack." />;
}

// Report an initial "missing" once (before the player picks anything).
function MissingInit({ onChange, text, note }: { onChange: (patch: Record<string, unknown>, missing: string | null) => void; text: string | null; note?: string }) {
  useReport(onChange, {}, text);
  return note ? <p className="rv-prompt-sub">{note}</p> : null;
}

function GroveAbilityFields({ game, def, onChange }: RivalsAbilityFieldsProps) {
  return (
    <>
      <p className="rv-prompt-sub">Costs {GROVE_OWLS[def.id]} owl{GROVE_OWLS[def.id] === 1 ? '' : 's'}.</p>
      <GroveForm game={game} groveId={def.id} onChange={onChange} />
    </>
  );
}

function ColeFields({ game, pid, onChange }: RivalsAbilityFieldsProps) {
  const opp = opponentOf(game, pid);
  const targets = coleTargets(game, pid);
  const [t, setT] = useState<number | null>(targets.length === 1 ? 0 : null);
  const groveId = t !== null ? cardAtLocation(game.rivals.principalities[opp]!, targets[t]!)?.cardId : undefined;
  const target = t !== null ? targets[t] : undefined;
  return (
    <>
      <Field label={`One of ${nameOf(game, opp)}'s groves (you pay its owls)`}>
        <OptionList
          options={targets.map((loc, i) => {
            const id = cardAtLocation(game.rivals.principalities[opp]!, loc)?.cardId ?? '';
            return { key: i, label: RIVALS_CARDS[id]?.name ?? id, sub: `${GROVE_OWLS[id]} owl${GROVE_OWLS[id] === 1 ? '' : 's'}` };
          })}
          value={t}
          onChange={setT}
        />
      </Field>
      {groveId && target ? (
        <GroveForm key={groveId} game={game} groveId={groveId} onChange={(patch, missing) => onChange({ target, ...patch }, missing)} />
      ) : (
        <MissingInit onChange={onChange} text="Choose a grove" />
      )}
    </>
  );
}

function AcademyFields({ game, pid, onChange }: RivalsAbilityFieldsProps) {
  const have = rivalsResourcesOf(game.rivals.principalities[pid]!);
  const [give, setGive] = useState<RivalsResource | null>(null);
  const opts = sageOptions(game, pid, true);
  const [sage, setSage] = useState<string | null>(opts.filter((o) => !o.disabled).length === 1 ? opts.find((o) => !o.disabled)!.key : null);
  useBoardPick(pid, opts.filter((o) => !o.disabled).map((o) => o.key), sage ? [sage] : [], setSage);
  useReport(
    onChange,
    give && sage ? { giveResources: [give], target: locOf(sage) } : {},
    !give ? 'Choose the resource you pay' : !sage ? 'Choose the sage' : null,
  );
  return (
    <>
      <Field label="Pay 1 resource">
        <RivalsResourceChoice value={give} onChange={setGive} options={heldTypes(have)} />
      </Field>
      <Field label="The sage that gains an owl">
        <OptionList options={opts} value={sage} onChange={setSage} />
      </Field>
    </>
  );
}

function GranaryFields({ game, pid, onChange }: RivalsAbilityFieldsProps) {
  const opp = opponentOf(game, pid);
  const op = game.rivals.principalities[opp]!;
  const me = game.rivals.principalities[pid]!;
  const fields = [
    ...op.topRegions.map((r, i) => ({ r, row: 'top' as const, i })),
    ...op.bottomRegions.map((r, i) => ({ r, row: 'bottom' as const, i })),
  ].filter((x) => x.r.resource === 'wheat' && x.r.stored === 0);
  const [f, setF] = useState<string | null>(fields.length === 1 ? regionKey(fields[0]!.row, fields[0]!.i) : null);
  const theirs = rivalsResourcesOf(op);
  const [want, setWant] = useState<RivalsResource | null>(null);
  useBoardPick(opp, fields.map((x) => regionKey(x.row, x.i)), f ? [f] : [], setF);
  const at = f ? fields.find((x) => regionKey(x.row, x.i) === f) : undefined;
  useReport(
    onChange,
    at && want ? { target: { at: 'region', row: at.row, index: at.i }, resources: [want] } : {},
    !at ? "Choose your opponent's empty fields region" : !want ? 'Choose the resource you demand' : null,
  );
  return (
    <>
      <Field label={`${nameOf(game, opp)}'s fields region without grain (it gets your 1 grain)`}>
        <OptionList options={fields.map((x) => ({ key: regionKey(x.row, x.i), label: regionLabel(op, x.row, x.i) }))} value={f} onChange={setF} />
      </Field>
      <Field label="Then demand 1 resource of another type">
        <RivalsResourceChoice
          value={want}
          onChange={setWant}
          options={RIVALS_RESOURCES.filter((r) => r !== 'wheat')}
          disabledReason={(r) => (theirs[r] <= 0 ? 'They have none' : storageRoom(me, r) <= 0 ? 'No room' : null)}
        />
      </Field>
    </>
  );
}

function ManifestoFields({ game, pid, onChange }: RivalsAbilityFieldsProps) {
  const p = game.rivals.principalities[pid]!;
  const attacks = p.hand.map((c, i) => ({ c, i })).filter((x) => RIVALS_CARDS[x.c.cardId]?.kind === 'action' && RIVALS_CARDS[x.c.cardId]?.attack && !x.c.fresh);
  const owls = owlsOf(p);
  const [card, setCard] = useState<number | null>(owls < 3 && attacks.length > 0 ? attacks[0]!.i : null);
  useReport(onChange, card !== null ? { params: { attackCard: card } } : {}, owls < 3 && card === null ? 'Needs 3 owls, or an attack card for 2 of them' : null);
  return (
    <>
      <p className="rv-prompt-sub">
        Level {manifestoVpOf(p)} → {manifestoVpOf(p) + 1} (+1 VP): 1 lumber, 2 gold and 3 owls (you have {owls}).
      </p>
      {attacks.length > 0 && (
        <Field label="Instead of 2 owls, put an action attack card from your hand on the discard pile (optional)">
          <OptionList
            options={[{ key: -1, label: 'No — pay all 3 owls', disabled: owls < 3 ? 'You have fewer than 3 owls' : null }, ...attacks.map((x) => ({ key: x.i, label: RIVALS_CARDS[x.c.cardId]!.name }))]}
            value={card ?? -1}
            onChange={(k) => setCard(k === -1 ? null : k)}
          />
        </Field>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Decisions
// ---------------------------------------------------------------------------

function CourageDecision({ head }: RivalsDecisionProps) {
  const event = dataOf<{ event: string }>(head).event;
  return (
    <YesNoDecision head={head} title={`${eventCardName(event)} — Grove of Courage`} yes="Pay 2 owls" no="Let it apply">
      <p className="rv-prompt-text">
        <strong>{eventCardName(event)}</strong> would cost you cards. Pay 2 owls from your sages so it has no effect on you?
      </p>
    </YesNoDecision>
  );
}

function PeaceDecision({ game, head }: RivalsDecisionProps) {
  const played = dataOf<{ action: { cardId: string; playerId: PlayerId } }>(head).action;
  const robert = ownCards(game.rivals.principalities[head.playerId]!).some((x) => x.def.id === 'robert');
  return (
    <YesNoDecision head={head} title={`${RIVALS_CARDS[played.cardId]?.name} — Grove of Peace`} yes="Pay 1 owl and roll" no="Let it happen">
      <p className="rv-prompt-text">
        {nameOf(game, played.playerId)} played the attack card <strong>{RIVALS_CARDS[played.cardId]?.name}</strong>. Pay 1 owl
        and roll the production die: {robert ? '3 or more (Robert)' : 'more than 3'} and it has no effect.
      </p>
    </YesNoDecision>
  );
}

function VigilanceDecision({ head }: RivalsDecisionProps) {
  const d = dataOf<{ face: keyof typeof RV_EVENT_DIE; cole?: string }>(head);
  return (
    <YesNoDecision head={head} title="Grove of Vigilance" yes="Pay 1 owl: event card instead" no={`Keep ${RV_EVENT_DIE[d.face].name}`}>
      <p className="rv-prompt-text">
        The event die shows <strong>{RV_EVENT_DIE[d.face].name}</strong>. Pay 1 owl to declare it void{d.cole ? " (Cole uses your opponent's grove)" : ''}: an
        event card is revealed instead{d.face === 'brigand' ? ' (after production)' : ''}.
      </p>
    </YesNoDecision>
  );
}

function FraternityDrawDecision({ game, head }: RivalsDecisionProps) {
  const [stack, setStack] = useState<string | null>(null);
  return (
    <DialogShell
      title="Grove of Fraternity"
      footer={
        <>
          <Button onClick={() => sendRivals({ type: 'rivalsChoose', playerId: head.playerId })}>Draw nothing</Button>
          <Button variant="primary" disabled={!stack} onClick={() => stack && sendRivals({ type: 'rivalsChoose', playerId: head.playerId, stackId: stack })}>
            Draw 1 card
          </Button>
        </>
      }
    >
      <p className="rv-prompt-text">Your opponent used the Grove of Fraternity: you may draw 1 card from a draw stack of your choice.</p>
      <OptionList options={stackOptions(game)} value={stack} onChange={setStack} />
    </DialogShell>
  );
}

// The Grove of Freedom lets the player look through the chosen stack.
function FreedomPickDecision({ game, head }: RivalsDecisionProps) {
  const stackId = dataOf<{ stackId: string }>(head).stackId;
  const st = game.rivals.drawStacks.find((x) => x.id === stackId);
  const [i, setI] = useState<number | null>(null);
  return (
    <DialogShell
      title={`Grove of Freedom — ${st ? stackLabel(st) : ''}`}
      footer={
        <Button variant="primary" disabled={i === null} onClick={() => i !== null && sendRivals({ type: 'rivalsChoose', playerId: head.playerId, option: i })}>
          Take it
        </Button>
      }
    >
      <p className="rv-prompt-text">Choose 1 card from this stack (the others stay in their order).</p>
      <div className="rv-card-grid">
        {(st?.cards ?? []).map((c, k) => (
          <RivalsCardFace key={`${c}-${k}`} cardId={c} set={st!.set} compact selected={i === k} onClick={() => setI(i === k ? null : k)} />
        ))}
      </div>
    </DialogShell>
  );
}

function EventCardLine({ id }: { id: string }) {
  return (
    <>
      <strong>{eventCardName(id)}</strong> <span className="rv-muted">{RV_EVENT_CARD_TEXT[id] ?? ''}</span>
    </>
  );
}

function GroveForesightDecision({ game, head }: RivalsDecisionProps) {
  const top = game.rivals.eventDeck.slice(-3).reverse();
  const [under, setUnder] = useState<number[]>([]);
  const toggle = (k: number) => setUnder((cur) => (cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k]));
  return (
    <DialogShell
      title="Grove of Great Foresight"
      footer={
        <Button variant="primary" onClick={() => sendRivals({ type: 'rivalsChoose', playerId: head.playerId, params: { under } })}>
          {under.length > 0 ? `Put ${under.length} under the stack` : 'Leave them'}
        </Button>
      }
    >
      <p className="rv-prompt-text">The 3 topmost event cards (top first). Click the ones to put under the stack, in that order (the Yule stays).</p>
      <ul className="rv-option-list">
        {top.map((c, k) => (
          <li key={`${c}-${k}`}>
            <button
              type="button"
              className={`rv-option${under.includes(k) ? ' is-on' : ''}`}
              aria-pressed={under.includes(k)}
              disabled={c === 'yule'}
              onClick={() => toggle(k)}
            >
              {k + 1}. <EventCardLine id={c} />
              {under.includes(k) && <span className="rv-option-sub">under, #{under.indexOf(k) + 1}</span>}
            </button>
          </li>
        ))}
      </ul>
    </DialogShell>
  );
}

// Great Foresight lets the player look through the whole event stack.
function GreatForesightDecision({ game, head }: RivalsDecisionProps) {
  const deck = game.rivals.eventDeck;
  const [i, setI] = useState<number | null>(null);
  return (
    <DialogShell
      title="Great Foresight"
      footer={
        <Button variant="primary" disabled={i === null} onClick={() => i !== null && sendRivals({ type: 'rivalsChoose', playerId: head.playerId, option: i })}>
          Remove it from the game
        </Button>
      }
    >
      <p className="rv-prompt-text">The event stack, top first. Remove 1 event (not the Yule); the others keep their order.</p>
      <OptionList
        options={deck
          .map((c, k) => ({ c, k }))
          .reverse()
          .map(({ c, k }, n) => ({ key: k, label: <>{n + 1}. <EventCardLine id={c} /></>, disabled: c === 'yule' ? 'The Yule stays' : null }))}
        value={i}
        onChange={setI}
      />
    </DialogShell>
  );
}

function WiseProtectionDecision({ game, head }: RivalsDecisionProps) {
  const hand = game.rivals.principalities[head.playerId]!.hand;
  const [ids, setIds] = useState<string[]>(hand.map((c) => matchingStacks(game, c.set)[0]!.id));
  return (
    <DialogShell
      title="Wise Protection"
      footer={
        <Button variant="primary" onClick={() => sendRivals({ type: 'rivalsChoose', playerId: head.playerId, stackIds: ids })}>
          Put them under
        </Button>
      }
    >
      <p className="rv-prompt-text">Your hand holds an action attack card: every card in it goes under a draw stack with the same back. Choose the stacks.</p>
      {hand.map((c, k) => (
        <Field key={`${c.cardId}-${k}`} label={RIVALS_CARDS[c.cardId]?.name ?? c.cardId}>
          <select value={ids[k]} onChange={(e) => setIds((cur) => cur.map((x, j) => (j === k ? e.target.value : x)))}>
            {matchingStacks(game, c.set).map((st) => (
              <option key={st.id} value={st.id}>
                {stackLabel(st)}
              </option>
            ))}
          </select>
        </Field>
      ))}
    </DialogShell>
  );
}

function FamineDecision({ game, head }: RivalsDecisionProps) {
  const n = dataOf<{ count: number }>(head).count;
  const have = rivalsResourcesOf(game.rivals.principalities[head.playerId]!);
  const [picks, setPicks] = useState<RivalsResource[]>([]);
  return (
    <DialogShell
      title="Famine"
      footer={
        <Button variant="primary" disabled={picks.length !== n} onClick={() => sendRivals({ type: 'rivalsChoose', playerId: head.playerId, resources: picks })}>
          Discard {n}
        </Button>
      }
    >
      <p className="rv-prompt-text">You have no grain (and no Granary): discard {n} resource{n === 1 ? '' : 's'} of your choice.</p>
      <RivalsResourcePicker value={picks} onChange={setPicks} max={n} caps={have} capLabel="have" />
    </DialogShell>
  );
}

function CouncilDecision({ game, head }: RivalsDecisionProps) {
  const pid = head.playerId;
  const p = game.rivals.principalities[pid]!;
  const [mode, setMode] = useState<0 | 1>(0);
  const [picks, setPicks] = useState<string[]>([]);
  const sages = sagesOf(p);
  const opts: Array<Opt<string>> = sages.map((s) => ({
    key: regionExpansionKey(s.loc.row, s.loc.index),
    label: mode === 0 ? `${sageName(s.cardId)} (🦉 ${s.owls}/${OWL_MAX})` : `${RV_REGION_NAME[s.region.resource]} ${s.region.die} beside ${sageName(s.cardId)} (${s.region.stored}/3)`,
  }));
  const add = (k: string) => setPicks((cur) => (cur.length >= 2 ? [...cur.slice(1), k] : [...cur, k]));
  useBoardPick(pid, opts.map((o) => o.key), picks, add);
  return (
    <DialogShell
      title="Council of the Sages"
      footer={
        <>
          <Button onClick={() => sendRivals({ type: 'rivalsChoose', playerId: pid, option: mode, sites: [] })}>Take nothing</Button>
          <Button variant="primary" disabled={picks.length === 0} onClick={() => sendRivals({ type: 'rivalsChoose', playerId: pid, option: mode, sites: picks.map(locOf) })}>
            Take {picks.length} {mode === 0 ? `owl${picks.length === 1 ? '' : 's'}` : `resource${picks.length === 1 ? '' : 's'}`}
          </Button>
        </>
      }
    >
      <p className="rv-prompt-text">Either up to 2 owls for your sages, or up to 2 resources for the regions beside your sages (not 1 of each).</p>
      <div className="rv-choice-row" role="tablist">
        {(['Owls', 'Resources'] as const).map((label, k) => (
          <button
            key={label}
            type="button"
            role="tab"
            className={`rv-choice${mode === k ? ' is-on' : ''}`}
            aria-selected={mode === k}
            onClick={() => {
              setMode(k as 0 | 1);
              setPicks([]);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <OptionList options={opts} value={null} onChange={add} />
      {picks.length > 0 && <p className="rv-prompt-sub">Chosen: {picks.map((k) => opts.find((o) => o.key === k)?.label).join('; ')}</p>}
    </DialogShell>
  );
}

function CourthouseDecision({ game, head }: RivalsDecisionProps) {
  // `count` is 2 against the Era of Gold's Moneylender (the Duel), else 1.
  const { holder, count } = dataOf<{ holder: PlayerId; count: number }>(head);
  const have = rivalsResourcesOf(game.rivals.principalities[head.playerId]!);
  const hp = game.rivals.principalities[holder]!;
  const caps = Object.fromEntries(RIVALS_RESOURCES.map((r) => [r, Math.min(have[r], storageRoom(hp, r))])) as Partial<Record<RivalsResource, number>>;
  const [picks, setPicks] = useState<RivalsResource[]>([]);
  return (
    <DialogShell
      title="Trade — Courthouse"
      footer={
        <Button variant="primary" disabled={picks.length !== count} onClick={() => sendRivals({ type: 'rivalsChoose', playerId: head.playerId, resources: picks })}>
          {count === 1 ? 'Give it' : `Give ${count}`}
        </Button>
      }
    >
      <p className="rv-prompt-text">
        {nameOf(game, holder)} holds the Trade Advantage. Your Courthouse lets you choose the {count === 1 ? 'resource' : `${count} resources`} you give.
      </p>
      <RivalsResourcePicker value={picks} onChange={setPicks} max={count} caps={caps} capLabel="can give" />
    </DialogShell>
  );
}

const SUMMARY: Record<string, (head: RivalsPending) => string> = {
  'eraOfSages.courage': () => 'deciding on the Grove of Courage',
  'eraOfSages.peace': () => 'deciding on the Grove of Peace',
  'eraOfSages.vigilance': () => 'deciding on the Grove of Vigilance',
  'eraOfSages.fraternityDraw': () => 'drawing a card (Grove of Fraternity)',
  'eraOfSages.freedomPick': () => 'choosing a card from a draw stack (Grove of Freedom)',
  'eraOfSages.groveForesight': () => 'looking at the top event cards (Grove of Great Foresight)',
  'eraOfSages.greatForesight': () => 'looking through the event stack (Great Foresight)',
  'eraOfSages.wiseProtection': () => 'putting their hand under the draw stacks (Wise Protection)',
  'eraOfSages.famine': () => 'discarding resources (Famine)',
  'eraOfSages.council': () => 'taking owls or resources (Council of the Sages)',
  'eraOfSages.courthouse': () => 'choosing the resource to give (Courthouse)',
};

export const ERA_OF_SAGES_UI: RivalsSetUi = {
  set: 'eraOfSages',
  composerFields: {
    wiseCompensation: WiseCompensationFields,
    powerOfTheGroves: PowerOfTheGrovesFields,
    ageOfEnlightenment: owlNoteFields(1),
    disputeOfTheSages: owlNoteFields(1),
    greatForesight: owlNoteFields(1),
    wiseProtection: owlNoteFields(1),
    cole: owlNoteFields(3),
    robert: owlNoteFields(2),
    academyOfSages: owlNoteFields(1),
    courthouse: owlNoteFields(1),
  },
  abilityFields: {
    groveOfFraternity: GroveAbilityFields,
    groveOfFreedom: GroveAbilityFields,
    groveOfGreatForesight: GroveAbilityFields,
    groveOfJustice: GroveAbilityFields,
    cole: ColeFields,
    academyOfSages: AcademyFields,
    granary: GranaryFields,
    manifesto: ManifestoFields,
  },
  decisions: {
    'eraOfSages.courage': CourageDecision,
    'eraOfSages.peace': PeaceDecision,
    'eraOfSages.vigilance': VigilanceDecision,
    'eraOfSages.fraternityDraw': FraternityDrawDecision,
    'eraOfSages.freedomPick': FreedomPickDecision,
    'eraOfSages.groveForesight': GroveForesightDecision,
    'eraOfSages.greatForesight': GreatForesightDecision,
    'eraOfSages.wiseProtection': WiseProtectionDecision,
    'eraOfSages.famine': FamineDecision,
    'eraOfSages.council': CouncilDecision,
    'eraOfSages.courthouse': CourthouseDecision,
  },
  decisionSummary: SUMMARY,
  principalityExtras: SagesExtras,
};
