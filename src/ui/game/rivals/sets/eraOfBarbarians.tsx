import { useState } from 'react';
import type { PlayerId, RivalsLocation, RivalsPending, RivalsResource, RivalsSiteRef } from '@/game/types';
import { RIVALS_CARDS } from '@/game/modules/rivals/catalogue';
import { unitsOf } from '@/game/modules/rivals/core';
import { regionsBesideLocation, rivalsResourcesOf, totalRivalsResources, type RivalsGame } from '@/game/modules/rivals/state';
import {
  barbarianStrength,
  barbarianUnits,
  canRotateTriumph,
  marieCandidates,
  sellable,
  triumphOf,
  wolfgangSites,
} from '@/game/modules/rivals/sets/eraOfBarbarians/rules';
import { regionAt } from '@/game/modules/rivals/sets/eraOfIntrigue/darkness';
import { RivalsCardFace } from '../RivalsCard';
import { sendRivals, useRivalsCanAct } from '../rivalsUi';
import { RV_REGION_NAME, eventCardName, stackLabel } from '../rivalsLabels';
import type { RivalsAbilityFieldsProps, RivalsComposerFieldsProps, RivalsDecisionProps, RivalsSetUi } from './types';
import {
  DecisionShell,
  Field,
  LocationPicker,
  OneResource,
  ResourceGives,
  ResourcePicks,
  StackPicker,
  nameOf,
  opponentId,
  receivable,
  toLoc,
  useReport,
  useToggleList,
} from './darknessUi';

// The Era of Barbarians' UI: the Contest of the Heroes and Siegfried, the
// abilities (Border Fortress, White Raven Tavern, Marie, Siward, Bailiwick,
// Secret Brotherhood), every decision (ransack, victory, Marie, Siward,
// Wolfgang) and each player's standing against the barbarians.

type SetHead = Extract<RivalsPending, { kind: 'set' }>;

const heroes = (game: RivalsGame, pid: PlayerId): RivalsLocation[] => unitsOf(game.rivals.principalities[pid]!, (x) => x.def.kind === 'unitHero');

// ---------------------------------------------------------------------------
// Action cards
// ---------------------------------------------------------------------------

function ContestFields({ game, pid, onChange }: RivalsComposerFieldsProps) {
  const oppId = opponentId(game, pid);
  const mine = heroes(game, pid);
  const theirs = heroes(game, oppId);
  const [a, setA] = useState<string | null>(null);
  const [b, setB] = useState<string | null>(null);
  const missing = !a ? 'Name one of your heroes' : theirs.length > 0 && !b ? 'Name one of your opponent’s heroes' : null;
  useReport(onChange, { ...(a ? { targetSlot: toLoc(a) } : {}), ...(b ? { secondSlot: toLoc(b, oppId) } : {}) }, missing);
  return (
    <>
      <Field label="Your hero">
        <LocationPicker game={game} owner={pid} options={mine} selected={a ? [a] : []} onToggle={setA} />
      </Field>
      {theirs.length > 0 ? (
        <Field label={`${nameOf(game, oppId)}’s hero`}>
          <LocationPicker game={game} owner={oppId} options={theirs} selected={b ? [b] : []} onToggle={setB} board={false} />
        </Field>
      ) : (
        <p className="rv-prompt-sub">{nameOf(game, oppId)} has no hero: only their die roll counts.</p>
      )}
    </>
  );
}

function SiegfriedFields({ game, pid, onChange }: RivalsComposerFieldsProps) {
  const canRotate = canRotateTriumph(game, pid);
  const [mode, setMode] = useState<'take' | 'rotate'>('take');
  const [res, setRes] = useState<RivalsResource[]>([]);
  useReport(onChange, mode === 'rotate' ? { option: 1 } : { resources: res }, mode === 'take' && res.length === 0 ? 'Choose 1 or 2 resources' : null);
  return (
    <>
      <Field label="Siegfried">
        <div className="rv-choice-row">
          <button type="button" className={`rv-choice${mode === 'take' ? ' is-on' : ''}`} aria-pressed={mode === 'take'} onClick={() => setMode('take')}>
            Take 1 or 2 resources
          </button>
          <button type="button" className={`rv-choice${mode === 'rotate' ? ' is-on' : ''}`} aria-pressed={mode === 'rotate'} disabled={!canRotate} onClick={() => setMode('rotate')}>
            Rotate the Triumph Card
          </button>
        </div>
      </Field>
      {mode === 'take' && <ResourcePicks game={game} pid={pid} value={res} onChange={setRes} max={2} />}
    </>
  );
}

// ---------------------------------------------------------------------------
// Abilities
// ---------------------------------------------------------------------------

function SiwardFields({ game, onChange }: RivalsAbilityFieldsProps) {
  const [what, setWhat] = useState<0 | 1 | 2>(0);
  const [stack, setStack] = useState<string | null>(null);
  useReport(onChange, { option: what, ...(what === 1 && stack ? { params: { stackId: stack } } : {}) }, what === 1 && !stack ? 'Choose a draw stack' : null);
  return (
    <>
      <Field label="Look at">
        <div className="rv-choice-row">
          {(['The top 3 event cards', 'The top 3 cards of a draw stack', 'Your opponent’s hand (1 gold)'] as const).map((l, i) => (
            <button key={l} type="button" className={`rv-choice${what === i ? ' is-on' : ''}`} aria-pressed={what === i} onClick={() => setWhat(i as 0 | 1 | 2)}>
              {l}
            </button>
          ))}
        </div>
      </Field>
      {what === 1 && <StackPicker game={game} value={stack} onChange={setStack} />}
    </>
  );
}

function BailiwickFields({ game, onChange }: RivalsAbilityFieldsProps) {
  const [stack, setStack] = useState<string | null>(null);
  useReport(onChange, stack ? { params: { stackId: stack } } : {}, stack ? null : 'Choose a draw stack');
  return (
    <Field label="Draw the top card of">
      <StackPicker game={game} value={stack} onChange={setStack} />
    </Field>
  );
}

function SecretBrotherhoodFields({ game, pid, onChange }: RivalsAbilityFieldsProps) {
  const hand = game.rivals.principalities[pid]!.hand;
  const [sel, setSel] = useState<number | null>(null);
  const [r, setR] = useState<RivalsResource | null>(null);
  useReport(onChange, { ...(sel !== null ? { option: sel } : {}), ...(r ? { resources: [r] } : {}) }, sel === null ? 'Choose the card you discard' : !r ? 'Choose the resource you receive' : null);
  return (
    <>
      <Field label="Discard an unplayed unit or action card">
        <div className="rv-card-grid">
          {hand.map((c, i) => (
            <RivalsCardFace key={i} cardId={c.cardId} set={c.set} compact selected={sel === i} status={sellable(c.cardId) ? null : 'Not a unit or action card'} onClick={sellable(c.cardId) ? () => setSel(i) : undefined} />
          ))}
        </div>
      </Field>
      <Field label="Receive">
        <OneResource value={r} onChange={setR} disabled={receivable(game, pid)} />
      </Field>
    </>
  );
}

// ---------------------------------------------------------------------------
// Decisions
// ---------------------------------------------------------------------------

function RansackDecision({ game, head }: RivalsDecisionProps) {
  const h = head as SetHead;
  const n = Math.min((h.data as { count: number }).count, totalRivalsResources(game.rivals.principalities[h.playerId]!));
  const [res, setRes] = useState<RivalsResource[]>([]);
  return (
    <DecisionShell title="Barbarian Attack" playerId={h.playerId} answer={{ resources: res }} ready={res.length === n} primary={`Discard ${res.length}/${n}`}>
      <p className="rv-prompt-text">
        The barbarians are stronger than your units: discard {n} resource{n === 1 ? '' : 's'} of your choice.
      </p>
      <ResourceGives game={game} pid={h.playerId} value={res} onChange={setRes} max={n} />
    </DecisionShell>
  );
}

function VictoryDecision({ game, head }: RivalsDecisionProps) {
  const h = head as SetHead;
  const [res, setRes] = useState<RivalsResource[]>([]);
  const t = triumphOf(game, h.playerId);
  return (
    <DecisionShell
      title="Barbarian Attack — victory"
      playerId={h.playerId}
      answer={{ resources: res }}
      ready={res.length > 0}
      primary={`Take ${res.length}`}
      others={[{ label: `Rotate the Triumph Card (to ${(t?.vp ?? 0) + 1} VP)`, answer: { option: 1 } }]}
    >
      <p className="rv-prompt-text">You fend off the barbarians: take 2 resources of your choice — or rotate your Triumph Card to the next level instead.</p>
      <ResourcePicks game={game} pid={h.playerId} value={res} onChange={setRes} max={2} />
    </DecisionShell>
  );
}

function MarieOfferDecision({ game, head }: RivalsDecisionProps) {
  const h = head as SetHead;
  const { taker, site } = h.data as { taker: PlayerId; site: RivalsSiteRef };
  const cands = marieCandidates(game, taker, site);
  const want = Math.min(2, cands.length);
  const [sel, toggle] = useToggleList(want);
  return (
    <DecisionShell title="Marie the Shieldmaiden" playerId={h.playerId} answer={{ sites: sel.map((k) => toLoc(k)) }} ready={sel.length === want} primary={`Offer ${sel.length}/${want}`}>
      <p className="rv-prompt-text">{nameOf(game, taker)}&rsquo;s Marie: offer {want} of your heroes that fit her building site; they take 1 of them.</p>
      <LocationPicker game={game} owner={h.playerId} options={cands} selected={sel} onToggle={toggle} />
    </DecisionShell>
  );
}

function MarieTakeDecision({ game, head }: RivalsDecisionProps) {
  const h = head as SetHead;
  const { offered } = h.data as { offered: RivalsLocation[] };
  const oppId = opponentId(game, h.playerId);
  const [sel, setSel] = useState<string | null>(null);
  return (
    <DecisionShell title="Marie the Shieldmaiden" playerId={h.playerId} answer={{ site: sel ? toLoc(sel) : undefined }} ready={!!sel} primary="Take this hero">
      <p className="rv-prompt-text">{nameOf(game, oppId)} offers these heroes: take 1 onto Marie&rsquo;s site (Marie goes to the discard pile).</p>
      <LocationPicker game={game} owner={oppId} options={offered} selected={sel ? [sel] : []} onToggle={setSel} />
    </DecisionShell>
  );
}

function SiwardDecision({ game, head }: RivalsDecisionProps) {
  const h = head as SetHead;
  const { what, stackId } = h.data as { what: number; stackId?: string };
  let cards: Array<{ cardId: string; set?: Parameters<typeof RivalsCardFace>[0]['set'] }> = [];
  let title = '';
  if (what === 0) {
    title = 'The top 3 event cards (top first)';
    cards = [...game.rivals.eventDeck].reverse().slice(0, 3).map((cardId) => ({ cardId }));
  } else if (what === 1) {
    const st = game.rivals.drawStacks.find((x) => x.id === stackId);
    title = st ? `The top 3 cards of the ${stackLabel(st)}` : 'Draw stack';
    cards = (st?.cards ?? []).slice(0, 3).map((cardId) => ({ cardId, set: st!.set }));
  } else {
    const oppId = opponentId(game, h.playerId);
    title = `${nameOf(game, oppId)}’s hand`;
    cards = game.rivals.principalities[oppId]!.hand.map((c) => ({ cardId: c.cardId, set: c.set }));
  }
  return (
    <DecisionShell title="Siward the Scout" playerId={h.playerId} answer={{}} ready primary="Done looking">
      <p className="rv-prompt-text">{title} (the order stays as it is):</p>
      <div className="rv-card-grid">
        {cards.map((c, i) =>
          RIVALS_CARDS[c.cardId] ? (
            <RivalsCardFace key={i} cardId={c.cardId} set={c.set} compact />
          ) : (
            <div key={i} className="rv-card is-compact">
              <span className="rv-card-name">{eventCardName(c.cardId)}</span>
            </div>
          ),
        )}
      </div>
    </DecisionShell>
  );
}

function WolfgangDecision({ game, head }: RivalsDecisionProps) {
  const h = head as SetHead;
  const loc = (h.data as { loc: RivalsLocation }).loc;
  const p = game.rivals.principalities[h.playerId]!;
  const regs = regionsBesideLocation(p, loc).map(({ row, index }) => regionAt(p, row, index)!);
  const [mask, setMask] = useState(regs.reduce((m, r, k) => (r.stored < 3 ? m | (1 << k) : m), 0));
  const oppId = opponentId(game, h.playerId);
  const oppGold = rivalsResourcesOf(game.rivals.principalities[oppId]!).gold;
  return (
    <DecisionShell title="Celebration — Wolfgang the Street Performer" playerId={h.playerId} answer={{ option: mask }} ready primary={mask === 0 ? 'Take nothing' : 'Take them'}>
      <p className="rv-prompt-text">
        You may add 1 resource to each region beside Wolfgang. If you take something, {nameOf(game, oppId)} may take Wolfgang over for 2 gold (they have {oppGold}).
      </p>
      <div className="rv-choice-row">
        {regs.map((r, k) => (
          <button key={k} type="button" className={`rv-choice${mask & (1 << k) ? ' is-on' : ''}`} aria-pressed={!!(mask & (1 << k))} disabled={r.stored >= 3} onClick={() => setMask((m) => m ^ (1 << k))}>
            +1 {RV_REGION_NAME[r.resource]} {r.die}
          </button>
        ))}
      </div>
    </DecisionShell>
  );
}

function WolfgangTakeoverDecision({ game, head }: RivalsDecisionProps) {
  const h = head as SetHead;
  const spots = wolfgangSites(game, h.playerId);
  const [sel, setSel] = useState<string | null>(null);
  return (
    <DecisionShell
      title="Take Wolfgang over?"
      playerId={h.playerId}
      answer={{ use: true, site: sel ? toLoc(sel) : undefined }}
      ready={!!sel}
      primary="Pay 2 gold, place him here"
      others={[{ label: 'Leave him', answer: { use: false } }]}
    >
      <p className="rv-prompt-text">Your opponent&rsquo;s Wolfgang took resources: pay 2 gold to place him in your principality.</p>
      <LocationPicker game={game} owner={h.playerId} options={spots} selected={sel ? [sel] : []} onToggle={setSel} />
    </DecisionShell>
  );
}

// ---------------------------------------------------------------------------
// Beside each principality: units against the barbarians, the Triumph Card
// ---------------------------------------------------------------------------

function BarbarianExtras({ game, owner }: { game: RivalsGame; owner: PlayerId; viewer: PlayerId | null }) {
  const canAct = useRivalsCanAct(game, owner);
  const sets = game.rivals.themeSets ?? [game.rivals.scenarioId];
  if (!sets.includes('eraOfBarbarians')) return null;
  const units = barbarianUnits(game, owner);
  const strength = barbarianStrength(game, owner);
  const t = triumphOf(game, owner);
  const status = units > strength ? 'would win' : units < strength ? 'would be ransacked' : 'a draw';
  return (
    <div className="rv-set-extras">
      <p className="rv-prompt-sub" title="A Barbarian Attack compares your units with the VP of your cities, Metropolises and city expansions (+1 per Barbarian Stronghold)">
        ⚔ Barbarians: {units} unit{units === 1 ? '' : 's'} against strength {strength} — {status}
        {t ? ` · Triumph Card ${t.vp} VP` : ''}
      </p>
      {t && canAct && <MoveTriumph game={game} pid={owner} />}
    </div>
  );
}

// The Triumph Card may lie beside any region (moved at any time; it blocks nothing).
function MoveTriumph({ game, pid }: { game: RivalsGame; pid: PlayerId }) {
  const p = game.rivals.principalities[pid]!;
  const index = (p.markers ?? []).findIndex((m) => m.card.cardId === 'triumphCard');
  const m = p.markers?.[index];
  if (!m) return null;
  const regions = [...p.topRegions.map((r, i) => ({ r, row: 'top' as const, i })), ...p.bottomRegions.map((r, i) => ({ r, row: 'bottom' as const, i }))];
  const value = m.row !== undefined && m.index !== undefined ? `${m.row}:${m.index}` : '';
  return (
    <label className="rv-select-row">
      <span className="rv-field-label">Triumph Card beside</span>
      <select
        value={value}
        onChange={(e) => {
          const [row, i] = e.target.value.split(':');
          sendRivals({ type: 'rivalsMoveMarker', playerId: pid, index, row: row as 'top' | 'bottom', regionIndex: Number(i) });
        }}
      >
        {regions.map((x) => (
          <option key={`${x.row}:${x.i}`} value={`${x.row}:${x.i}`}>
            {RV_REGION_NAME[x.r.resource]} {x.r.die} ({x.row})
          </option>
        ))}
      </select>
    </label>
  );
}

export const ERA_OF_BARBARIANS_UI: RivalsSetUi = {
  set: 'eraOfBarbarians',
  composerFields: { contestOfTheHeroes: ContestFields, siegfried: SiegfriedFields },
  abilityFields: { siward: SiwardFields, bailiwick: BailiwickFields, secretBrotherhood: SecretBrotherhoodFields },
  decisions: {
    'eraOfBarbarians.ransack': RansackDecision,
    'eraOfBarbarians.victory': VictoryDecision,
    'eraOfBarbarians.marieOffer': MarieOfferDecision,
    'eraOfBarbarians.marieTake': MarieTakeDecision,
    'eraOfBarbarians.siward': SiwardDecision,
    'eraOfBarbarians.wolfgang': WolfgangDecision,
    'eraOfBarbarians.wolfgangTakeover': WolfgangTakeoverDecision,
  },
  decisionSummary: {
    'eraOfBarbarians.ransack': () => 'discarding resources (Barbarian Attack)',
    'eraOfBarbarians.victory': () => 'choosing their reward (Barbarian Attack)',
    'eraOfBarbarians.marieOffer': () => 'offering heroes (Marie the Shieldmaiden)',
    'eraOfBarbarians.marieTake': () => 'taking a hero (Marie the Shieldmaiden)',
    'eraOfBarbarians.siward': () => 'looking at cards (Siward the Scout)',
    'eraOfBarbarians.wolfgang': () => 'filling regions (Wolfgang the Street Performer)',
    'eraOfBarbarians.wolfgangTakeover': () => 'deciding whether to take Wolfgang over',
  },
  principalityExtras: BarbarianExtras,
};

