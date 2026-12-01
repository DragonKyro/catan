import { useState } from 'react';
import type { PlayerId, RivalsLocation, RivalsPending, RivalsResource } from '@/game/types';
import { RIVALS_RESOURCES } from '@/game/types';
import { EVENT_DIE_CHOICES, dataOf, upgradableSettlements } from '@/game/modules/rivals/sets/eraOfSages/rules';
import { STAR_COSTS } from '@/game/modules/rivals/sets/eraOfProsperity/cards';
import {
  artworksInDiscard,
  beraOptions,
  cityPalaceCards,
  monumentUnits,
  theaterMoves,
  thievesIn,
  thievesTargets,
} from '@/game/modules/rivals/sets/eraOfProsperity/rules';
import { STAR_MAX, starRoom, starsOf } from '@/game/modules/rivals/sets/eraOfProsperity/stars';
import { cardAtLocation, isSiteLocation, opponentOf, rivalsResourcesOf, rivalsThemeSetsInPlay, storageRoom, type RivalsGame } from '@/game/modules/rivals/state';
import { DialogShell } from '@/ui/shared/DialogShell';
import { Button } from '@/ui/shared/Button';
import { sendRivals, useBoardPick, useRivalsCanAct } from '../rivalsUi';
import { cardNameAt, locKey, regionKey, regionLabel, roadKey, settlementLabel } from '../rivalsRules';
import { RivalsCardFace, RivalsResourceChoice, RivalsResourcePicker } from '../RivalsCard';
import { RV_EVENT_DIE, RV_REGION_NAME, RV_RESOURCE_NAME } from '../rivalsLabels';
import './enlightenment.css';
import type { RivalsAbilityFieldsProps, RivalsComposerFieldsProps, RivalsDecisionProps, RivalsSetUi } from './types';
import { Field, OptionList, YesNoDecision, heldTypes, nameOf, useReport, type Opt } from './enlightenmentUi';

// The Era of Prosperity's UI: each player's Public Feeling with its stars
// (and the explorer ships on the cards used this turn) beside the
// principality, the forms of its action cards and abilities, a prompt for
// every decision, and the host's "pay off the Thieves" button. Prompts show
// only on the deciding seat's device; the discard pile is listed only where
// a card lets its owner take from it.

const ONCE_A_TURN: Record<string, string> = {
  publicFeeling: 'Public Feeling',
  commonLand: 'Common Land',
  smallMarketTown: 'Small Market Town',
  hospital: 'Hospital',
  prince: 'Prince',
  princess: 'Princess',
  cityPalace: 'City Palace',
  travelingTheater: 'Traveling Theater',
  thievesHideout: 'Thieves’ Hideout',
};

// ---------------------------------------------------------------------------
// Board extras: Public Feeling, the ships on used cards, the Thieves
// ---------------------------------------------------------------------------

function ProsperityExtras({ game, owner }: { game: RivalsGame; owner: PlayerId; viewer: PlayerId | null }) {
  if (!rivalsThemeSetsInPlay(game).includes('eraOfProsperity')) return null;
  const p = game.rivals.principalities[owner]!;
  const stars = starsOf(p);
  // ASSUMPTION (cards.ts): an explorer ship marks each card whose 1x ability was used this turn.
  const used = Object.entries(game.rivals.usedThisTurn ?? {})
    .filter(([k, n]) => n > 0 && k.endsWith(`#${owner}`))
    .map(([k]) => ONCE_A_TURN[k.split('#')[0]!])
    .filter((x): x is string => !!x);
  const thieves = thievesIn(game, owner);
  return (
    <div className="rv-set-extras rv-prosperity" aria-label="Public Feeling">
      <span className="rv-field-label">Era of Prosperity</span>
      <span className="rv-stat rv-stars" title="Public Feeling: contentment points (stars), 0-3 — no resources, never robbed">
        Public Feeling {'✦'.repeat(stars)}
        {'·'.repeat(Math.max(0, STAR_MAX - stars))} {stars}/{STAR_MAX}
      </span>
      {used.length > 0 && (
        <span className="rv-site-note" title="Explorer ships on the cards whose 1x ability was used this turn">
          ⛵ used this turn: {used.join(', ')}
        </span>
      )}
      {thieves && !isSiteLocation(thieves) && thieves.at === 'region' && (
        <span className="rv-site-note rv-foreign" title="A foreign card: the opponent's Thieves' Hideout">
          🗝 Thieves beside {regionLabel(p, thieves.row, thieves.index)}
        </span>
      )}
    </div>
  );
}

// The host's own move: 3 stars to remove the opponent's Thieves' Hideout.
function ProsperityActions({ game, pid }: { game: RivalsGame; pid: PlayerId }) {
  const canAct = useRivalsCanAct(game, pid);
  if (!canAct || !thievesIn(game, pid)) return null;
  const stars = starsOf(game.rivals.principalities[pid]!);
  return (
    <Button
      disabled={stars < 3}
      title={stars < 3 ? 'Costs 3 stars' : "Pay 3 stars: the opponent's Thieves' Hideout is removed"}
      onClick={() => sendRivals({ type: 'rivalsSetAction', playerId: pid, set: 'eraOfProsperity', action: 'payOffThieves' })}
    >
      🗝 Pay off the Thieves (3 ✦)
    </Button>
  );
}

// ---------------------------------------------------------------------------
// Composer fields
// ---------------------------------------------------------------------------

function StarNote({ game, pid, n, gain }: { game: RivalsGame; pid: PlayerId; n?: number; gain?: number }) {
  const p = game.rivals.principalities[pid]!;
  return (
    <p className="rv-prompt-sub">
      {n ? `Costs ${n} star${n === 1 ? '' : 's'}. ` : ''}
      {gain ? `Brings up to ${gain} star${gain === 1 ? '' : 's'} (room for ${starRoom(p)}). ` : ''}You have {starsOf(p)} of {STAR_MAX} stars.
    </p>
  );
}

const starNoteFields =
  (opts: { n?: number; gain?: number }) =>
  ({ game, pid, onChange }: RivalsComposerFieldsProps) => {
    useReport(onChange, {}, null);
    return <StarNote game={game} pid={pid} {...opts} />;
  };

function ProsperityFields({ game, pid, onChange }: RivalsComposerFieldsProps) {
  const p = game.rivals.principalities[pid]!;
  const options = upgradableSettlements(p);
  const [pick, setPick] = useState<number | null>(options.length === 1 ? options[0]! : null);
  useReport(onChange, pick !== null ? { settlementIndex: pick } : {}, pick !== null ? null : 'Choose the settlement to upgrade');
  useBoardPick(pid, options.map((i) => `n:${i}`), pick !== null ? [`n:${pick}`] : [], (k) => setPick(Number(k.split(':')[1])));
  return (
    <Field label="The settlement that becomes a city (for the card's 1 ore and 2 grain)">
      <OptionList options={options.map((i) => ({ key: i, label: settlementLabel(p, i) }))} value={pick} onChange={setPick} />
    </Field>
  );
}

function BeraFields({ game, pid, onChange }: RivalsComposerFieldsProps) {
  const o = beraOptions(game, pid);
  const opp = nameOf(game, opponentOf(game, pid));
  const [opt, setOpt] = useState<number | null>(o.stars > 0 && o.resources === 0 ? 0 : o.resources > 0 && o.stars === 0 ? 1 : null);
  useReport(onChange, opt !== null ? { option: opt } : {}, opt === null ? 'Choose what you demand' : null);
  return (
    <Field label="You choose">
      <OptionList
        options={[
          { key: 0, label: `${opp} gives you up to 2 stars`, sub: `${o.stars} star${o.stars === 1 ? '' : 's'}`, disabled: o.stars > 0 ? null : 'No star to take (or no room)' },
          { key: 1, label: `${opp} gives you 1 resource of their choice per VP ahead of you`, sub: `${o.resources}`, disabled: o.resources > 0 ? null : `${opp} isn't ahead of you` },
        ]}
        value={opt}
        onChange={setOpt}
      />
    </Field>
  );
}

function EventFaceField({ onChange, label }: { onChange: (patch: { option?: number }, missing: string | null) => void; label: string }) {
  const [face, setFace] = useState<number | null>(null);
  useReport(onChange, face !== null ? { option: face } : {}, face === null ? 'Choose the event' : null);
  return (
    <Field label={label}>
      <div className="rv-choice-row">
        {EVENT_DIE_CHOICES.map((f, i) => (
          <button key={f} type="button" className={`rv-choice${face === i ? ' is-on' : ''}`} aria-pressed={face === i} title={RV_EVENT_DIE[f].text} onClick={() => setFace(i)}>
            {RV_EVENT_DIE[f].icon} {RV_EVENT_DIE[f].name}
          </button>
        ))}
      </div>
    </Field>
  );
}

function CourtAstrologerFields({ game, pid, onChange }: RivalsComposerFieldsProps) {
  return (
    <>
      <StarNote game={game} pid={pid} n={1} />
      <EventFaceField onChange={onChange} label="The event die result that applies now (to both players)" />
    </>
  );
}

// ---------------------------------------------------------------------------
// Ability fields
// ---------------------------------------------------------------------------

function ReceiveField({ game, pid, value, onChange, exclude, label = 'You receive' }: { game: RivalsGame; pid: PlayerId; value: RivalsResource | null; onChange: (r: RivalsResource) => void; exclude?: RivalsResource | null; label?: string }) {
  const p = game.rivals.principalities[pid]!;
  return (
    <Field label={label}>
      <RivalsResourceChoice
        value={value}
        onChange={onChange}
        options={RIVALS_RESOURCES}
        disabledReason={(r) => (r === exclude ? 'A different resource' : storageRoom(p, r) <= 0 ? 'No room' : null)}
      />
    </Field>
  );
}

function PublicFeelingFields({ game, pid, onChange }: RivalsAbilityFieldsProps) {
  const [r, setR] = useState<RivalsResource | null>(null);
  useReport(onChange, r ? { resources: [r] } : {}, r ? null : 'Choose the resource');
  return (
    <>
      <StarNote game={game} pid={pid} n={2} />
      <ReceiveField game={game} pid={pid} value={r} onChange={setR} />
    </>
  );
}

function TradeOneFields({ game, pid, onChange, full }: RivalsAbilityFieldsProps & { full: boolean }) {
  const p = game.rivals.principalities[pid]!;
  const have = rivalsResourcesOf(p);
  const fullTypes = new Set([...p.topRegions, ...p.bottomRegions].filter((x) => x.stored >= 3).map((x) => x.resource));
  const gives = full ? heldTypes(have).filter((r) => fullTypes.has(r)) : heldTypes(have);
  const [give, setGive] = useState<RivalsResource | null>(gives.length === 1 ? gives[0]! : null);
  const [get, setGet] = useState<RivalsResource | null>(null);
  useReport(onChange, give && get ? { giveResources: [give], resources: [get] } : {}, !give ? 'Choose what you give' : !get ? 'Choose what you receive' : null);
  return (
    <>
      {!full && <StarNote game={game} pid={pid} n={1} />}
      <Field label={full ? 'Give 1 resource of a region that holds 3' : 'Give 1 resource'}>
        <RivalsResourceChoice value={give} onChange={setGive} options={gives} />
      </Field>
      <ReceiveField game={game} pid={pid} value={get} onChange={setGet} exclude={give} label="For 1 different resource" />
    </>
  );
}

function HospitalFields({ game, pid, onChange }: RivalsAbilityFieldsProps) {
  const p = game.rivals.principalities[pid]!;
  const [opt, setOpt] = useState<number | null>(starRoom(p) > 0 ? 0 : starsOf(p) > 0 ? 1 : null);
  const [r, setR] = useState<RivalsResource | null>(null);
  useReport(onChange, opt === 0 ? { option: 0 } : opt === 1 && r ? { option: 1, resources: [r] } : {}, opt === null ? 'Choose' : opt === 1 && !r ? 'Choose the resource' : null);
  return (
    <>
      <Field label="Hospital">
        <OptionList
          options={[
            { key: 0, label: 'Receive 1 star', disabled: starRoom(p) > 0 ? null : 'No room for a star' },
            { key: 1, label: 'Pay 1 star for any 1 resource', disabled: starsOf(p) > 0 ? null : 'You have no star' },
          ]}
          value={opt}
          onChange={setOpt}
        />
      </Field>
      {opt === 1 && <ReceiveField game={game} pid={pid} value={r} onChange={setR} />}
    </>
  );
}

// Prince / Princess / City Palace: their owner may look through the discard pile.
function DiscardPickFields({ game, onChange, indices, label }: { game: RivalsGame; onChange: RivalsAbilityFieldsProps['onChange']; indices: number[]; label: string }) {
  const [i, setI] = useState<number | null>(indices.length === 1 ? indices[0]! : null);
  useReport(onChange, i !== null ? { params: { discardIndex: i } } : {}, i === null ? 'Choose the card' : null);
  return (
    <Field label={label}>
      <div className="rv-card-grid">
        {indices.map((k) => {
          const c = game.rivals.discardPile[k]!;
          return <RivalsCardFace key={k} cardId={c.cardId} set={c.set} compact selected={i === k} onClick={() => setI(i === k ? null : k)} />;
        })}
      </div>
    </Field>
  );
}

function RoyalFields({ game, onChange }: RivalsAbilityFieldsProps) {
  return <DiscardPickFields game={game} onChange={onChange} indices={artworksInDiscard(game)} label="For 1 gold, take this Artwork from the discard pile" />;
}

function CityPalaceFields({ game, onChange }: RivalsAbilityFieldsProps) {
  return (
    <DiscardPickFields
      game={game}
      onChange={onChange}
      indices={cityPalaceCards(game)}
      label="For 3 stars, take this card from the discard pile (an action card without a requirement, or a unit)"
    />
  );
}

function TravelingTheaterFields({ game, pid, location, onChange }: RivalsAbilityFieldsProps) {
  const p = game.rivals.principalities[pid]!;
  const from = !isSiteLocation(location) && location.at === 'road' ? location.index : -1;
  const moves = theaterMoves(p, from);
  const key = (m: { road: number; row: 'top' | 'bottom' }) => `${m.road}:${m.row}`;
  const [pick, setPick] = useState<string | null>(moves.length === 1 ? key(moves[0]!) : null);
  const m = moves.find((x) => key(x) === pick);
  useReport(onChange, m ? { params: { road: m.road, row: m.row } } : {}, m ? null : 'Choose the road and the region that pays');
  useBoardPick(pid, [...new Set(moves.map((x) => roadKey(x.road)))], m ? [roadKey(m.road)] : [], (k) => {
    const road = Number(k.split(':')[1]);
    const first = moves.find((x) => x.road === road);
    if (first) setPick(key(first));
  });
  return (
    <Field label="Move it to another free road, and pay 1 resource of a region beside it for 1 star">
      <OptionList
        options={moves.map((x) => {
          const reg = (x.row === 'top' ? p.topRegions : p.bottomRegions)[x.road]!;
          return { key: key(x), label: `Road ${x.road} — pay 1 ${RV_RESOURCE_NAME[reg.resource].toLowerCase()} from ${RV_REGION_NAME[reg.resource]} ${reg.die} (${x.row})` };
        })}
        value={pick}
        onChange={setPick}
      />
    </Field>
  );
}

function ThievesFields({ game, pid, onChange }: RivalsAbilityFieldsProps) {
  const opp = opponentOf(game, pid);
  const op = game.rivals.principalities[opp]!;
  const targets = thievesTargets(game, opp);
  const [t, setT] = useState<string | null>(null);
  useBoardPick(opp, targets.map((x) => regionKey(x.row, x.index)), t ? [t] : [], setT);
  const at = targets.find((x) => regionKey(x.row, x.index) === t);
  useReport(onChange, at ? { target: { at: 'region', row: at.row, index: at.index } } : {}, at ? null : "Choose your opponent's region");
  return (
    <Field label={`For 1 wool, move the Thieves beside another of ${nameOf(game, opp)}'s regions and take 1 resource from it`}>
      <OptionList options={targets.map((x) => ({ key: regionKey(x.row, x.index), label: regionLabel(op, x.row, x.index) }))} value={t} onChange={setT} />
    </Field>
  );
}

// ---------------------------------------------------------------------------
// Decisions
// ---------------------------------------------------------------------------

function PublicFeelingDecision({ head }: RivalsDecisionProps) {
  const event = dataOf<{ event: string }>(head).event;
  const name = event === 'riots' ? 'Riots' : 'Insurrection';
  return (
    <YesNoDecision head={head} title={`${name} — Public Feeling`} yes="Pay 1 star" no={`Let ${name} apply`}>
      <p className="rv-prompt-text">
        The event <strong>{name}</strong> would hit you. Pay 1 star from your Public Feeling so it doesn&rsquo;t affect you?
      </p>
    </YesNoDecision>
  );
}

function TaxationDecision({ game, head }: RivalsDecisionProps) {
  const p = game.rivals.principalities[head.playerId]!;
  const [r, setR] = useState<RivalsResource | null>(null);
  const anyRoom = RIVALS_RESOURCES.some((x) => storageRoom(p, x) > 0);
  return (
    <DialogShell
      title="Taxation"
      footer={
        <>
          <Button onClick={() => sendRivals({ type: 'rivalsChoose', playerId: head.playerId, use: false })}>Don&rsquo;t pay</Button>
          <Button
            variant="primary"
            disabled={anyRoom && !r}
            onClick={() => sendRivals({ type: 'rivalsChoose', playerId: head.playerId, use: true, resources: r ? [r] : [] })}
          >
            Pay 1 star
          </Button>
        </>
      }
    >
      <p className="rv-prompt-text">Pay 1 star to receive any 1 resource of your choice and 1 gold (only what you have room for).</p>
      <ReceiveField game={game} pid={head.playerId} value={r} onChange={setR} />
    </DialogShell>
  );
}

function MercenariesDecision({ head }: RivalsDecisionProps) {
  return (
    <YesNoDecision head={head} title="Brigand Attack — Mercenaries" yes="Pay 1 star: keep all" no="Keep 1 gold and 1 wool">
      <p className="rv-prompt-text">The brigands attack. Your Mercenaries keep 1 gold and 1 wool — or, for 1 star, all your resources.</p>
    </YesNoDecision>
  );
}

function BeraGiveDecision({ game, head }: RivalsDecisionProps) {
  const d = dataOf<{ to: PlayerId; count: number }>(head);
  const have = rivalsResourcesOf(game.rivals.principalities[head.playerId]!);
  const to = game.rivals.principalities[d.to]!;
  const caps = Object.fromEntries(RIVALS_RESOURCES.map((r) => [r, Math.min(have[r], storageRoom(to, r))])) as Partial<Record<RivalsResource, number>>;
  const [picks, setPicks] = useState<RivalsResource[]>([]);
  return (
    <DialogShell
      title="Bera the Insurrectionist"
      footer={
        <Button variant="primary" disabled={picks.length !== d.count} onClick={() => sendRivals({ type: 'rivalsChoose', playerId: head.playerId, resources: picks })}>
          Give {d.count}
        </Button>
      }
    >
      <p className="rv-prompt-text">
        Give {nameOf(game, d.to)} {d.count} resource{d.count === 1 ? '' : 's'} of your choice (1 per victory point you&rsquo;re ahead).
      </p>
      <RivalsResourcePicker value={picks} onChange={setPicks} max={d.count} caps={caps} capLabel="can give" />
    </DialogShell>
  );
}

function MonumentNameDecision({ game, head }: RivalsDecisionProps) {
  const p = game.rivals.principalities[head.playerId]!;
  const units = monumentUnits(p);
  const [picks, setPicks] = useState<string[]>([]);
  const add = (k: string) => setPicks((cur) => (cur.includes(k) ? cur.filter((x) => x !== k) : cur.length >= 2 ? [...cur.slice(1), k] : [...cur, k]));
  useBoardPick(head.playerId, units.map(locKey), picks, add);
  const opts: Array<Opt<string>> = units.map((u) => ({ key: locKey(u), label: cardNameAt(p, u) }));
  const builder = dataOf<{ builder: PlayerId }>(head).builder;
  return (
    <DialogShell
      title="Monument to the Prince"
      footer={
        <Button
          variant="primary"
          disabled={picks.length !== 2}
          onClick={() => sendRivals({ type: 'rivalsChoose', playerId: head.playerId, sites: picks.map((k) => units.find((u) => locKey(u) === k)!) })}
        >
          Name these 2
        </Button>
      }
    >
      <p className="rv-prompt-text">{nameOf(game, builder)} built the Monument to the Prince: name 2 of your units. They take 1 of them into their hand.</p>
      <ul className="rv-option-list">
        {opts.map((o) => (
          <li key={o.key}>
            <button type="button" className={`rv-option${picks.includes(o.key) ? ' is-on' : ''}`} aria-pressed={picks.includes(o.key)} onClick={() => add(o.key)}>
              {o.label}
            </button>
          </li>
        ))}
      </ul>
    </DialogShell>
  );
}

function MonumentTakeDecision({ game, head }: RivalsDecisionProps) {
  const d = dataOf<{ from: PlayerId; sites: RivalsLocation[] }>(head);
  const host = game.rivals.principalities[d.from]!;
  const [k, setK] = useState<number | null>(null);
  return (
    <DialogShell
      title="Monument to the Prince"
      footer={
        <Button variant="primary" disabled={k === null} onClick={() => k !== null && sendRivals({ type: 'rivalsChoose', playerId: head.playerId, site: d.sites[k]! })}>
          Take it into your hand
        </Button>
      }
    >
      <p className="rv-prompt-text">{nameOf(game, d.from)} named these 2 units: take 1 of them into your hand.</p>
      <div className="rv-card-grid">
        {d.sites.map((s, i) => {
          const placed = cardAtLocation(host, s);
          return placed ? <RivalsCardFace key={i} cardId={placed.cardId} set={placed.set} compact selected={k === i} onClick={() => setK(i)} /> : null;
        })}
      </div>
    </DialogShell>
  );
}

const SUMMARY: Record<string, (head: RivalsPending) => string> = {
  'eraOfProsperity.publicFeeling': () => 'deciding whether to pay a star (Public Feeling)',
  'eraOfProsperity.taxation': () => 'deciding on Taxation',
  'eraOfProsperity.mercenaries': () => 'deciding on the Mercenaries',
  'eraOfProsperity.beraGive': () => 'choosing resources to give (Bera)',
  'eraOfProsperity.monumentName': () => 'naming 2 units (Monument to the Prince)',
  'eraOfProsperity.monumentTake': () => 'taking a unit (Monument to the Prince)',
};

const starCostFields = Object.fromEntries(Object.entries(STAR_COSTS).filter(([id]) => id !== 'courtAstrologer').map(([id, n]) => [id, starNoteFields({ n })]));

export const ERA_OF_PROSPERITY_UI: RivalsSetUi = {
  set: 'eraOfProsperity',
  composerFields: {
    ...starCostFields,
    artworkEpic: starNoteFields({ gain: 2 }),
    artworkFountain: starNoteFields({ gain: 2 }),
    artworkRelief: starNoteFields({ gain: 2 }),
    artworkSculpture: starNoteFields({ gain: 2 }),
    feedingThePoor: starNoteFields({ gain: 2 }),
    villageSchool: starNoteFields({ gain: 2 }),
    theater: starNoteFields({ gain: 1 }),
    travelingTheater: starNoteFields({ gain: 1 }),
    prosperity: ProsperityFields,
    bera: BeraFields,
    courtAstrologer: CourtAstrologerFields,
  },
  abilityFields: {
    publicFeeling: PublicFeelingFields,
    commonLand: (props) => <TradeOneFields {...props} full={false} />,
    smallMarketTown: (props) => <TradeOneFields {...props} full />,
    hospital: HospitalFields,
    prince: RoyalFields,
    princess: RoyalFields,
    cityPalace: CityPalaceFields,
    travelingTheater: TravelingTheaterFields,
    thievesHideout: ThievesFields,
  },
  decisions: {
    'eraOfProsperity.publicFeeling': PublicFeelingDecision,
    'eraOfProsperity.taxation': TaxationDecision,
    'eraOfProsperity.mercenaries': MercenariesDecision,
    'eraOfProsperity.beraGive': BeraGiveDecision,
    'eraOfProsperity.monumentName': MonumentNameDecision,
    'eraOfProsperity.monumentTake': MonumentTakeDecision,
  },
  decisionSummary: SUMMARY,
  principalityExtras: ProsperityExtras,
  actionBarExtras: ProsperityActions,
};
