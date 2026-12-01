import { useState } from 'react';
import type { RivalsPending, RivalsResource } from '@/game/types';
import { RIVALS_RESOURCES } from '@/game/types';
import { RIVALS_CARDS } from '@/game/modules/rivals/catalogue';
import { unitsOf } from '@/game/modules/rivals/core';
import { cardAtLocation, exchangePickCost, legalLocationsIn, rivalsResourcesOf, type RivalsGame } from '@/game/modules/rivals/state';
import {
  actionOrUnit,
  fountainExchangeIssue,
  heroLocations,
  intrigueExt,
  revealedTop,
} from '@/game/modules/rivals/sets/eraOfIntrigue/rules';
import { levelOf, stacksFor, type ChooseStackData, type PickFromStackData } from '@/game/modules/rivals/sets/eraOfIntrigue/darkness';
import { Button } from '@/ui/shared/Button';
import { sendRivals, useRivalsCanAct } from '../rivalsUi';
import { RivalsCardFace } from '../RivalsCard';
import { listWords, rvCardOrEventName, stackLabel } from '../rivalsLabels';
import type { RivalsAbilityFieldsProps, RivalsComposerFieldsProps, RivalsDecisionProps, RivalsSetUi } from './types';
import {
  DecisionShell,
  Field,
  abilityIssue,
  receivable,
  LocationPicker,
  OneResource,
  ResourceGives,
  StackPicker,
  StackSelect,
  nameOf,
  opponentId,
  toLoc,
  useReport,
  useToggleList,
} from './darknessUi';

// The Era of Intrigue's UI: Michael's gold, the abilities (Abbey Brewery,
// Reiner the Miller, Judith, Godfrey), every decision (draws, stack picks,
// Missionary, Odin's Priest, Godfrey, Bishop's See, Good Neighbors, the
// Religious Dispute) and Odin's Fountain's second exchange; plus the
// Age of Darkness decisions its sets share.

type SetHead = Extract<RivalsPending, { kind: 'set' }>;

// ---------------------------------------------------------------------------
// Composer / ability fields
// ---------------------------------------------------------------------------

function MichaelFields({ game, pid, onChange }: RivalsComposerFieldsProps) {
  const [res, setRes] = useState<RivalsResource[]>([]);
  const gold = rivalsResourcesOf(game.rivals.principalities[pid]!).gold;
  useReport(onChange, { resources: res }, res.length === 0 ? 'Choose 1-3 resources to pay with gold' : res.length > gold ? `You have only ${gold} gold` : null);
  return (
    <Field label={`The next building's resources you pay with 1 gold each (you have ${gold} gold)`}>
      <ResourceGives game={game} pid={pid} value={res} onChange={setRes} max={3} allowed={RIVALS_RESOURCES.filter((r) => r !== 'gold')} />
    </Field>
  );
}

const ABBEY_SIDES = [
  { level: 2, label: '2 commerce' },
  { level: 3, label: '1 strength + 1 commerce' },
  { level: 4, label: '2 strength' },
];

function AbbeyBreweryFields({ game, pid, location, onChange }: RivalsAbilityFieldsProps) {
  const placed = cardAtLocation(game.rivals.principalities[pid]!, location)!;
  const cur = levelOf(placed);
  const [side, setSide] = useState<number | null>(null);
  useReport(onChange, side ? { option: side } : {}, side ? null : 'Choose a side');
  return (
    <Field label="Turn it to (pays 2 grain from its fields region)">
      <div className="rv-choice-row">
        {ABBEY_SIDES.map((s) => (
          <button key={s.level} type="button" className={`rv-choice${side === s.level ? ' is-on' : ''}`} aria-pressed={side === s.level} disabled={s.level === cur} onClick={() => setSide(s.level)}>
            {s.label}
          </button>
        ))}
      </div>
    </Field>
  );
}

function ReinerFields({ game, pid, location, onChange }: RivalsAbilityFieldsProps) {
  const why = { trade2: abilityIssue(game, pid, location, 'trade2'), trade1: abilityIssue(game, pid, location, 'trade1') };
  const [mode, setMode] = useState<'trade2' | 'trade1'>(why.trade2 && !why.trade1 ? 'trade1' : 'trade2');
  const [r, setR] = useState<RivalsResource | null>(null);
  useReport(onChange, { ability: mode, ...(r ? { resources: [r] } : {}) }, r ? null : 'Choose the resource you receive');
  return (
    <>
      <Field label="Rate">
        <div className="rv-choice-row">
          {(['trade2', 'trade1'] as const).map((m) => (
            <button key={m} type="button" className={`rv-choice${mode === m ? ' is-on' : ''}`} aria-pressed={mode === m} disabled={!!why[m]} title={why[m] ?? undefined} onClick={() => setMode(m)}>
              {m === 'trade2' ? '2 grain : 1' : '1 grain : 1 (Grain Mill, once a turn)'}
            </button>
          ))}
        </div>
      </Field>
      <Field label="Receive">
        <OneResource value={r} onChange={setR} options={RIVALS_RESOURCES.filter((x) => x !== 'wheat')} disabled={receivable(game, pid)} />
      </Field>
    </>
  );
}

function JudithFields({ game, pid, onChange }: RivalsAbilityFieldsProps) {
  const have = rivalsResourcesOf(game.rivals.principalities[pid]!);
  const [r, setR] = useState<RivalsResource | null>(null);
  useReport(onChange, r ? { giveResources: [r] } : {}, r ? null : 'Choose the resource you pay');
  return (
    <Field label="Pay 1 resource (not gold) for up to 2 gold">
      <OneResource value={r} onChange={setR} options={RIVALS_RESOURCES.filter((x) => x !== 'gold')} disabled={(x) => (have[x] > 0 ? null : 'You have none')} />
    </Field>
  );
}

// ---------------------------------------------------------------------------
// Decisions
// ---------------------------------------------------------------------------

function DrawDecision({ game, head }: RivalsDecisionProps) {
  const h = head as SetHead;
  const want = Math.min((h.data as { count: number }).count, game.rivals.drawStacks.reduce((n, st) => n + st.cards.length, 0));
  const first = game.rivals.drawStacks.find((st) => st.cards.length > 0)?.id ?? '';
  const [ids, setIds] = useState<string[]>(Array<string>(want).fill(first));
  return (
    <DecisionShell title={rvCardOrEventName(h.cardId)} playerId={h.playerId} answer={{ stackIds: ids }} ready={ids.length === want} primary={`Draw ${want}`}>
      <p className="rv-prompt-text">
        Draw {want} card{want === 1 ? '' : 's'} into your hand: choose the draw stack for each (you take its top card).
      </p>
      {ids.map((id, k) => (
        <StackSelect key={k} game={game} label={`Card ${k + 1}`} value={id} onChange={(v) => setIds((cur) => cur.map((x, i) => (i === k ? v : x)))} />
      ))}
    </DecisionShell>
  );
}

function ChooseStackDecision({ game, head }: RivalsDecisionProps) {
  const h = head as SetHead;
  const data = h.data as ChooseStackData;
  const [id, setId] = useState<string | null>(null);
  return (
    <DecisionShell title={rvCardOrEventName(h.cardId)} playerId={h.playerId} answer={{ stackId: id ?? undefined }} ready={!!id} primary="Look through it">
      <p className="rv-prompt-text">
        Choose 1 draw stack; then look through it and take {data.min === data.max ? data.max : `up to ${data.max}`} card{data.max === 1 ? '' : 's'}.
        {data.exclude?.length ? ' (Not the stack your opponent chose.)' : ''}
      </p>
      <StackPicker game={game} value={id} onChange={setId} exclude={data.exclude} />
    </DecisionShell>
  );
}

function PickFromStackDecision({ game, head }: RivalsDecisionProps) {
  const h = head as SetHead;
  const data = h.data as PickFromStackData;
  const st = game.rivals.drawStacks.find((x) => x.id === data.stackId)!;
  const max = Math.min(data.max, st.cards.length);
  const min = Math.min(data.min, max);
  const [picked, toggle] = useToggleList(max);
  const idx = picked.map(Number).sort((a, b) => a - b);
  return (
    <DecisionShell
      title={`${rvCardOrEventName(h.cardId)} — ${stackLabel(st)}`}
      playerId={h.playerId}
      answer={{ cardIndices: idx }}
      ready={idx.length >= Math.max(1, min) && idx.length <= max}
      primary={`Take ${idx.length || ''}`.trim()}
      others={min === 0 ? [{ label: 'Take no card', answer: { cardIndices: [] } }] : []}
    >
      <p className="rv-prompt-text">Take {min === max ? max : `up to ${max}`} of these cards into your hand (usable this turn).</p>
      <div className="rv-card-grid">
        {st.cards.map((c, i) => (
          <RivalsCardFace key={i} cardId={c} set={st.set} compact selected={picked.includes(String(i))} onClick={() => toggle(String(i))} />
        ))}
      </div>
    </DecisionShell>
  );
}

function MissionaryPickDecision({ game, head }: RivalsDecisionProps) {
  const h = head as SetHead;
  const heroes = heroLocations(game, h.playerId);
  const [sel, setSel] = useState<string | null>(null);
  return (
    <DecisionShell title="Missionary" playerId={h.playerId} answer={{ site: sel ? toLoc(sel) : undefined }} ready={!!sel} primary="Give up this hero">
      <p className="rv-prompt-text">Your opponent's Missionary: choose one of your heroes to give up — they place it in their principality or discard it.</p>
      <LocationPicker game={game} owner={h.playerId} options={heroes} selected={sel ? [sel] : []} onToggle={setSel} />
    </DecisionShell>
  );
}

function MissionaryPlaceDecision({ game, head }: RivalsDecisionProps) {
  const h = head as SetHead;
  const card = h.data as { cardId: string };
  const def = RIVALS_CARDS[card.cardId]!;
  const me = game.rivals.principalities[h.playerId]!;
  const spots = legalLocationsIn(me, me, def);
  const [sel, setSel] = useState<string | null>(null);
  return (
    <DecisionShell
      title={`Missionary — ${def.name}`}
      playerId={h.playerId}
      answer={{ site: sel ? toLoc(sel) : undefined }}
      ready={!!sel}
      primary="Place it here"
      others={[{ label: 'Discard it', answer: {} }]}
    >
      <p className="rv-prompt-text">Place {def.name} in your principality, or put it on the discard pile.</p>
      <RivalsCardFace cardId={def.id} compact />
      <LocationPicker game={game} owner={h.playerId} options={spots} selected={sel ? [sel] : []} onToggle={setSel} />
    </DecisionShell>
  );
}

function UnderStacksDecision({ game, head }: RivalsDecisionProps) {
  const h = head as SetHead;
  const indices = (h.data as { indices: number[] }).indices;
  const hand = game.rivals.principalities[h.playerId]!.hand;
  const [ids, setIds] = useState<string[]>(indices.map((i) => stacksFor(game, hand[i]!.set)[0]!));
  return (
    <DecisionShell title={rvCardOrEventName(h.cardId)} playerId={h.playerId} answer={{ stackIds: ids }} ready primary="Put them away">
      <p className="rv-prompt-text">These action cards and units go under draw stacks with the same back: choose the stack for each.</p>
      {indices.map((i, k) => (
        <StackSelect key={k} game={game} label={RIVALS_CARDS[hand[i]!.cardId]?.name ?? 'card'} only={stacksFor(game, hand[i]!.set)} value={ids[k]!} onChange={(v) => setIds((cur) => cur.map((x, j) => (j === k ? v : x)))} />
      ))}
    </DecisionShell>
  );
}

function GodfreyDecision({ game, head }: RivalsDecisionProps) {
  const h = head as SetHead;
  const oppId = opponentId(game, h.playerId);
  const hand = game.rivals.principalities[oppId]!.hand;
  const [sel, setSel] = useState<number | null>(null);
  return (
    <DecisionShell
      title="Godfrey the Intriguer"
      playerId={h.playerId}
      answer={{ handIndices: sel === null ? [] : [sel] }}
      ready={sel !== null}
      primary="Take this card"
      others={[{ label: 'Take no card', answer: { handIndices: [] } }]}
    >
      <p className="rv-prompt-text">{nameOf(game, oppId)}&rsquo;s hand: you may take 1 unit or action card (then Godfrey goes to the discard pile).</p>
      <div className="rv-card-grid">
        {hand.map((c, i) => (
          <RivalsCardFace key={i} cardId={c.cardId} set={c.set} compact selected={sel === i} status={actionOrUnit(c.cardId) ? null : 'Not a unit or action card'} onClick={actionOrUnit(c.cardId) ? () => setSel(i) : undefined} />
        ))}
      </div>
    </DecisionShell>
  );
}

function BishopsSeeDecision({ game, head }: RivalsDecisionProps) {
  const h = head as SetHead;
  const oppId = opponentId(game, h.playerId);
  const units = unitsOf(game.rivals.principalities[oppId]!);
  const want = Math.min(3, units.length);
  const [sel, toggle] = useToggleList(want);
  return (
    <DecisionShell
      title="Bishop’s See"
      playerId={h.playerId}
      answer={{ sites: sel.map((k) => toLoc(k)) }}
      ready={sel.length === want}
      primary={`Name ${sel.length}/${want}`}
      others={[{ label: 'Name none', answer: { use: false } }]}
    >
      <p className="rv-prompt-text">You may name {want} of {nameOf(game, oppId)}&rsquo;s units; they discard one of them.</p>
      <LocationPicker game={game} owner={oppId} options={units} selected={sel} onToggle={toggle} />
    </DecisionShell>
  );
}

function FountainDrawDecision({ game, head }: RivalsDecisionProps) {
  const h = head as SetHead;
  const [id, setId] = useState<string | null>(null);
  return (
    <DecisionShell title="Good Neighbors — Odin’s Fountain" playerId={h.playerId} answer={{ stackId: id ?? undefined }} ready={!!id} primary="Draw its top card" others={[{ label: 'Take no card', answer: {} }]}>
      <p className="rv-prompt-text">The top cards of the draw stacks lie face up: you may draw 1 of them.</p>
      <StackPicker game={game} value={id} onChange={setId} note={(sid) => { const t = revealedTop(game, sid); return t ? `face up: ${RIVALS_CARDS[t]?.name ?? t}` : null; }} />
    </DecisionShell>
  );
}

function ReligiousDisputeDecision({ game, head }: RivalsDecisionProps) {
  const h = head as SetHead;
  const keep = (h.data as { keep: number }).keep;
  const hand = game.rivals.principalities[h.playerId]!.hand;
  const [sel, toggle] = useToggleList(Math.max(1, keep));
  const kept = keep === 0 ? [] : sel.map(Number);
  const rest = hand.map((_, i) => i).filter((i) => !kept.includes(i));
  const [ids, setIds] = useState<Record<number, string>>({});
  const stackIds = rest.map((i) => ids[i] ?? stacksFor(game, hand[i]!.set)[0]!);
  return (
    <DecisionShell
      title="Religious Dispute"
      playerId={h.playerId}
      answer={{ handIndices: kept, stackIds }}
      ready={kept.length <= keep}
      primary={keep > 0 ? `Keep ${kept.length}, put away ${rest.length}` : `Put away ${rest.length}`}
    >
      <p className="rv-prompt-text">
        Your hand goes under matching stacks{keep > 0 ? ` — your Church / Odin's Temple let you keep up to ${keep}: pick them` : ''}.
      </p>
      <div className="rv-card-grid">
        {hand.map((c, i) => (
          <RivalsCardFace key={i} cardId={c.cardId} set={c.set} compact selected={kept.includes(i)} onClick={keep > 0 ? () => toggle(String(i)) : undefined} />
        ))}
      </div>
      {rest.map((i) => {
        const only = stacksFor(game, hand[i]!.set);
        return only.length > 1 ? (
          <StackSelect key={i} game={game} label={RIVALS_CARDS[hand[i]!.cardId]?.name ?? 'card'} only={only} value={ids[i] ?? only[0]!} onChange={(v) => setIds((cur) => ({ ...cur, [i]: v }))} />
        ) : null;
      })}
    </DecisionShell>
  );
}

// ---------------------------------------------------------------------------
// Beside the principalities: face-up tops, Michael's gold, Odin's Fountain
// ---------------------------------------------------------------------------

function IntrigueExtras({ game, owner }: { game: RivalsGame; owner: string; viewer: string | null }) {
  const canAct = useRivalsCanAct(game, owner);
  const ext = intrigueExt(game);
  const notes: string[] = [];
  if (owner === game.playerOrder[0]) {
    const tops = game.rivals.drawStacks.map((st) => ({ st, top: revealedTop(game, st.id) })).filter((x) => x.top);
    if (tops.length > 0) notes.push(`Face up on the draw stacks (Good Neighbors): ${tops.map((x) => `${stackLabel(x.st)} — ${RIVALS_CARDS[x.top!]?.name}`).join('; ')}`);
  }
  if (ext.michael?.playerId === owner) notes.push(`Michael the Master Builder: the next building costs gold instead of ${listWords(ext.michael.resources)}`);
  const fountain = canAct && !fountainExchangeIssue(game, owner);
  if (notes.length === 0 && !fountain) return null;
  return (
    <div className="rv-set-extras">
      {notes.map((n) => (
        <p key={n} className="rv-prompt-sub">
          {n}
        </p>
      ))}
      {fountain && <FountainExchange game={game} pid={owner} />}
    </div>
  );
}

// Odin's Fountain: the second exchange at the end of the turn.
function FountainExchange({ game, pid }: { game: RivalsGame; pid: string }) {
  const p = game.rivals.principalities[pid]!;
  const [put, setPut] = useState(0);
  const card = p.hand[put];
  const putStacks = card ? stacksFor(game, card.set) : [];
  const [putStack, setPutStack] = useState<string>(putStacks[0] ?? '');
  const firstTake = game.rivals.drawStacks.find((st) => st.cards.length > 0)?.id ?? '';
  const [take, setTake] = useState(firstTake);
  const [choose, setChoose] = useState(false);
  const [pickIndex, setPickIndex] = useState<number | null>(null);
  const [pay, setPay] = useState<RivalsResource[]>([]);
  const cost = exchangePickCost(p);
  const stack = game.rivals.drawStacks.find((st) => st.id === take);
  const ok = !!card && !!take && (!choose || (pickIndex !== null && pay.length === cost));
  const send = () =>
    sendRivals({
      type: 'rivalsSetAction',
      playerId: pid,
      set: 'eraOfIntrigue',
      action: 'exchange2',
      params: { putHandIndex: put, putStackId: putStacks.includes(putStack) ? putStack : putStacks[0], takeStackId: take, ...(choose ? { pickIndex, payResources: pay } : {}) },
    });
  return (
    <div className="rv-fountain">
      <div className="rv-field-label">Odin’s Fountain: exchange a second card</div>
      <label className="rv-select-row">
        <span className="rv-field-label">Put back</span>
        <select value={put} onChange={(e) => setPut(Number(e.target.value))}>
          {p.hand.map((c, i) => (
            <option key={i} value={i}>
              {RIVALS_CARDS[c.cardId]?.name ?? c.cardId}
            </option>
          ))}
        </select>
      </label>
      {putStacks.length > 1 && <StackSelect game={game} label="under" only={putStacks} value={putStack} onChange={setPutStack} />}
      <StackSelect game={game} label="Take from" value={take} onChange={(v) => { setTake(v); setPickIndex(null); }} />
      <label className="rv-select-row">
        <input type="checkbox" checked={choose} onChange={(e) => setChoose(e.target.checked)} /> Choose the card (pay {cost} resource{cost === 1 ? '' : 's'})
      </label>
      {choose && cost > 0 && <ResourceGives game={game} pid={pid} value={pay} onChange={setPay} max={cost} />}
      {choose && stack && (
        <div className="rv-card-grid">
          {stack.cards.map((c, i) => (
            <RivalsCardFace key={i} cardId={c} set={stack.set} compact selected={pickIndex === i} onClick={() => setPickIndex(i)} />
          ))}
        </div>
      )}
      <Button disabled={!ok} onClick={send}>
        ⇄ Exchange (Odin’s Fountain)
      </Button>
    </div>
  );
}

export const ERA_OF_INTRIGUE_UI: RivalsSetUi = {
  set: 'eraOfIntrigue',
  composerFields: { michael: MichaelFields },
  abilityFields: { abbeyBrewery: AbbeyBreweryFields, reinerTheMiller: ReinerFields, judith: JudithFields },
  decisions: {
    'eraOfIntrigue.draw': DrawDecision,
    'eraOfIntrigue.chooseStack': ChooseStackDecision,
    'eraOfIntrigue.pickFromStack': PickFromStackDecision,
    'eraOfIntrigue.missionaryPick': MissionaryPickDecision,
    'eraOfIntrigue.missionaryPlace': MissionaryPlaceDecision,
    'eraOfIntrigue.underStacks': UnderStacksDecision,
    'eraOfIntrigue.godfrey': GodfreyDecision,
    'eraOfIntrigue.bishopsSee': BishopsSeeDecision,
    'eraOfIntrigue.fountainDraw': FountainDrawDecision,
    'eraOfIntrigue.religiousDispute': ReligiousDisputeDecision,
  },
  decisionSummary: {
    'eraOfIntrigue.draw': (h) => `drawing cards (${rvCardOrEventName((h as SetHead).cardId)})`,
    'eraOfIntrigue.chooseStack': (h) => `choosing a draw stack (${rvCardOrEventName((h as SetHead).cardId)})`,
    'eraOfIntrigue.pickFromStack': (h) => `picking cards from a draw stack (${rvCardOrEventName((h as SetHead).cardId)})`,
    'eraOfIntrigue.missionaryPick': () => 'choosing a hero to give up (Missionary)',
    'eraOfIntrigue.missionaryPlace': () => 'placing a hero they took (Missionary)',
    'eraOfIntrigue.underStacks': () => 'putting cards under the draw stacks (Odin’s Priest)',
    'eraOfIntrigue.godfrey': () => 'looking at the opponent’s hand (Godfrey the Intriguer)',
    'eraOfIntrigue.bishopsSee': () => 'naming the opponent’s units (Bishop’s See)',
    'eraOfIntrigue.fountainDraw': () => 'deciding whether to draw a face-up card (Good Neighbors)',
    'eraOfIntrigue.religiousDispute': () => 'choosing the cards to keep (Religious Dispute)',
  },
  principalityExtras: IntrigueExtras,
};
