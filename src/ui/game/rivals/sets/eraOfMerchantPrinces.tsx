import { useState } from 'react';
import type { PlayerId, RivalsPending, RivalsResource } from '@/game/types';
import { RIVALS_RESOURCES } from '@/game/types';
import { RIVALS_CARDS } from '@/game/modules/rivals/catalogue';
import { calculateVictoryPoints } from '@/game/scoring/points';
import { isSiteLocation, rivalsResourcesOf, type RivalsGame } from '@/game/modules/rivals/state';
import {
  foreignBuildings,
  lighthouseShip,
  merchantExt,
  residencesOf,
  shipResources,
  tradeShips,
} from '@/game/modules/rivals/sets/eraOfMerchantPrinces/rules';
import { regionAt } from '@/game/modules/rivals/sets/eraOfIntrigue/darkness';
import { Button } from '@/ui/shared/Button';
import { sendRivals } from '../rivalsUi';
import { locKey } from '../rivalsRules';
import { RivalsCardFace } from '../RivalsCard';
import { RV_REGION_NAME, RV_RESOURCE_NAME } from '../rivalsLabels';
import type { RivalsAbilityFieldsProps, RivalsComposerFieldsProps, RivalsDecisionProps, RivalsSetUi } from './types';
import { DecisionShell, Field, LocationPicker, OneResource, ResourceGives, ResourcePicks, nameOf, opponentId, receivable, toLoc, useReport } from './darknessUi';

// The Era of Merchant Princes' UI: the demands and gifts of its action
// cards, the abilities (Residences, Trading Post, Wainwright, Olaf, Ship
// Builder, Commercial Harbor, Lighthouse, Trading Station), the Fortunate
// Trade Voyage, and Hergild's 1:1 trades in the ActionBar.

type SetHead = Extract<RivalsPending, { kind: 'set' }>;

// ---------------------------------------------------------------------------
// Action cards
// ---------------------------------------------------------------------------

function TakeFields({ min, max }: { min: number; max: number }) {
  return function Fields({ game, pid, onChange }: RivalsComposerFieldsProps) {
    const [res, setRes] = useState<RivalsResource[]>([]);
    useReport(onChange, { resources: res }, res.length < min ? `Choose ${min === max ? max : `${min}-${max}`} resources` : null);
    return (
      <Field label={`Take ${min === max ? max : min === 0 ? `up to ${max}` : `${min} or ${max}`} resources of your choice`}>
        <ResourcePicks game={game} pid={pid} value={res} onChange={setRes} max={max} />
      </Field>
    );
  };
}

function DemandFields(maxFor: (game: RivalsGame, pid: PlayerId) => number) {
  return function Fields({ game, pid, onChange }: RivalsComposerFieldsProps) {
    const oppId = opponentId(game, pid);
    const max = Math.max(1, maxFor(game, pid));
    const [res, setRes] = useState<RivalsResource[]>([]);
    useReport(onChange, { resources: res }, res.length === 0 ? 'Choose what you demand' : null);
    return (
      <Field label={`Demand up to ${max} resource${max === 1 ? '' : 's'} from ${nameOf(game, oppId)}`}>
        <ResourcePicks game={game} pid={pid} value={res} onChange={setRes} max={max} from={oppId} />
      </Field>
    );
  };
}

const vp = (game: RivalsGame, pid: PlayerId) => calculateVictoryPoints(game, pid, true);

function TradeMonopolyFields({ game, pid, onChange }: RivalsComposerFieldsProps) {
  const oppId = opponentId(game, pid);
  const stock = rivalsResourcesOf(game.rivals.principalities[oppId]!);
  const [type, setType] = useState<RivalsResource | null>(null);
  const [n, setN] = useState(1);
  const [back, setBack] = useState<RivalsResource | null>(null);
  const max = type ? Math.min(3, stock[type]) : 0;
  const missing = !type ? 'Choose the resource you demand' : n > max ? `${nameOf(game, oppId)} has only ${max}` : !back ? 'Choose the resource you give back' : null;
  useReport(onChange, { ...(type ? { resources: Array<RivalsResource>(n).fill(type) } : {}), ...(back ? { giveResources: [back] } : {}) }, missing);
  return (
    <>
      <Field label={`Demand 1-3 of one type from ${nameOf(game, oppId)}`}>
        <OneResource value={type} onChange={setType} disabled={receivable(game, pid, oppId)} />
        <div className="rv-choice-row">
          {[1, 2, 3].map((k) => (
            <button key={k} type="button" className={`rv-choice${n === k ? ' is-on' : ''}`} aria-pressed={n === k} disabled={k > max} onClick={() => setN(k)}>
              {k}
            </button>
          ))}
        </div>
      </Field>
      <Field label="Give them 1 resource of your choice in return (it may be one you just took)">
        <OneResource value={back} onChange={setBack} />
      </Field>
    </>
  );
}

function TacticalRetreatFields({ game, pid, onChange }: RivalsComposerFieldsProps) {
  const oppId = opponentId(game, pid);
  const targets = foreignBuildings(game, pid);
  const [sel, setSel] = useState<string | null>(targets.length === 1 ? locKey(targets[0]!) : null);
  const [fromOpp, setFromOpp] = useState<RivalsResource | null>(null);
  const [fromSupply, setFromSupply] = useState<RivalsResource | null>(null);
  const missing = !sel ? 'Choose your building to remove' : !fromOpp ? 'Choose the resource your opponent gives you' : !fromSupply ? 'Choose the second resource' : null;
  useReport(onChange, { ...(sel ? { targetSlot: toLoc(sel, oppId) } : {}), resources: [fromOpp, fromSupply].filter((r): r is RivalsResource => !!r) }, missing);
  return (
    <>
      <Field label={`Your building in ${nameOf(game, oppId)}'s principality to remove`}>
        <LocationPicker game={game} owner={oppId} options={targets.map((t) => ({ ...t, in: undefined }))} selected={sel ? [sel] : []} onToggle={setSel} />
      </Field>
      <Field label={`1 resource from ${nameOf(game, oppId)}`}>
        <OneResource value={fromOpp} onChange={setFromOpp} disabled={receivable(game, pid, oppId)} />
      </Field>
      <Field label="1 resource of your choice">
        <OneResource value={fromSupply} onChange={setFromSupply} disabled={receivable(game, pid)} />
      </Field>
    </>
  );
}

// ---------------------------------------------------------------------------
// Abilities
// ---------------------------------------------------------------------------

function TradingPostFields({ game, pid, location, onChange }: RivalsAbilityFieldsProps) {
  const p = game.rivals.principalities[pid]!;
  const index = !isSiteLocation(location) && location.at === 'road' ? location.index : 0;
  const top = p.topRegions[index];
  const bottom = p.bottomRegions[index];
  const [dir, setDir] = useState<'down' | 'up' | null>(null);
  useReport(onChange, dir ? { ability: dir } : {}, dir ? null : 'Choose the direction');
  const label = (a?: { resource: RivalsResource; die: number }, b?: { resource: RivalsResource; die: number }) =>
    a && b ? `1 ${RV_RESOURCE_NAME[a.resource].toLowerCase()} (${RV_REGION_NAME[a.resource]} ${a.die}) → 1 ${RV_RESOURCE_NAME[b.resource].toLowerCase()} (${RV_REGION_NAME[b.resource]} ${b.die})` : '—';
  return (
    <Field label="Trade 1:1 between the regions beside the road">
      <div className="rv-choice-row">
        <button type="button" className={`rv-choice${dir === 'down' ? ' is-on' : ''}`} aria-pressed={dir === 'down'} disabled={!top || !bottom || top.stored === 0 || bottom.stored >= 3} onClick={() => setDir('down')}>
          {label(top, bottom)}
        </button>
        <button type="button" className={`rv-choice${dir === 'up' ? ' is-on' : ''}`} aria-pressed={dir === 'up'} disabled={!top || !bottom || bottom.stored === 0 || top.stored >= 3} onClick={() => setDir('up')}>
          {label(bottom, top)}
        </button>
      </div>
    </Field>
  );
}

function WainwrightFields({ game, pid, onChange }: RivalsAbilityFieldsProps) {
  const p = game.rivals.principalities[pid]!;
  const [mode, setMode] = useState<'trade' | 'move'>('trade');
  const [give, setGive] = useState<RivalsResource[]>([]);
  const [r, setR] = useState<RivalsResource | null>(null);
  const regions = [...p.topRegions.map((reg, index) => ({ reg, row: 'top' as const, index })), ...p.bottomRegions.map((reg, index) => ({ reg, row: 'bottom' as const, index }))];
  const [from, setFrom] = useState<number | null>(null);
  const [to, setTo] = useState<number | null>(null);
  const a = from !== null ? regions[from] : undefined;
  const b = to !== null ? regions[to] : undefined;
  const n = a && b ? Math.min(a.reg.stored, 3 - b.reg.stored) : 0;
  const missing =
    mode === 'trade'
      ? give.length !== 3
        ? 'Choose the 3 resources you give'
        : !r
          ? 'Choose the resource you receive'
          : give.includes(r)
            ? 'Receive a different resource'
            : null
      : !a || !b
        ? 'Choose 2 regions of the same type'
        : a.reg.resource !== b.reg.resource || from === to
          ? 'Choose 2 regions of the same type'
          : n <= 0
            ? 'Nothing to move'
            : null;
  const patch =
    mode === 'trade'
      ? { ability: 'trade', giveResources: give, ...(r ? { resources: [r] } : {}) }
      : { ability: 'move', params: { from: a ? { row: a.row, index: a.index } : undefined, to: b ? { row: b.row, index: b.index } : undefined, count: n } };
  useReport(onChange, patch, missing);
  return (
    <>
      <Field label="Use">
        <div className="rv-choice-row">
          {(['trade', 'move'] as const).map((m) => (
            <button key={m} type="button" className={`rv-choice${mode === m ? ' is-on' : ''}`} aria-pressed={mode === m} onClick={() => setMode(m)}>
              {m === 'trade' ? '3 resources → 1' : 'Move between regions of one type'}
            </button>
          ))}
        </div>
      </Field>
      {mode === 'trade' ? (
        <>
          <Field label="Give 3 resources of your choice">
            <ResourceGives game={game} pid={pid} value={give} onChange={setGive} max={3} />
          </Field>
          <Field label="Receive">
            <OneResource value={r} onChange={setR} disabled={receivable(game, pid)} />
          </Field>
        </>
      ) : (
        <>
          {(['From', 'To'] as const).map((which) => (
            <Field key={which} label={which}>
              <div className="rv-choice-row">
                {regions.map((x, i) => (
                  <button
                    key={i}
                    type="button"
                    className={`rv-choice${(which === 'From' ? from : to) === i ? ' is-on' : ''}`}
                    aria-pressed={(which === 'From' ? from : to) === i}
                    onClick={() => (which === 'From' ? setFrom(i) : setTo(i))}
                  >
                    {RV_REGION_NAME[x.reg.resource]} {x.reg.die} ({x.reg.stored})
                  </button>
                ))}
              </div>
            </Field>
          ))}
        </>
      )}
    </>
  );
}

function OlafFields({ game, pid, onChange }: RivalsAbilityFieldsProps) {
  const oppId = opponentId(game, pid);
  const [res, setRes] = useState<RivalsResource[]>([]);
  const [back, setBack] = useState<RivalsResource | null>(null);
  useReport(onChange, { resources: res, ...(back ? { giveResources: [back] } : {}) }, res.length === 0 ? 'Choose what you demand' : !back ? 'Choose the resource you give back' : null);
  return (
    <>
      <Field label={`Demand 1 or 2 resources from ${nameOf(game, oppId)}`}>
        <ResourcePicks game={game} pid={pid} value={res} onChange={setRes} max={2} from={oppId} />
      </Field>
      <Field label="Give them 1 resource of your choice">
        <OneResource value={back} onChange={setBack} />
      </Field>
    </>
  );
}

function ShipBuilderFields({ game, onChange }: RivalsAbilityFieldsProps) {
  const [sel, setSel] = useState<number | null>(null);
  useReport(onChange, sel !== null ? { option: sel } : {}, sel === null ? 'Choose a trade ship on the discard pile' : null);
  return (
    <Field label="Trade ships on the discard pile (1 gold each)">
      <div className="rv-card-grid">
        {game.rivals.discardPile.map((c, i) =>
          RIVALS_CARDS[c.cardId]?.kind === 'unitTradeShip' ? <RivalsCardFace key={i} cardId={c.cardId} set={c.set} compact selected={sel === i} onClick={() => setSel(i)} /> : null,
        )}
      </div>
    </Field>
  );
}

function CommercialHarborFields({ game, pid, onChange }: RivalsAbilityFieldsProps) {
  const res = residencesOf(game, pid).filter((r) => r.level >= 1);
  const [sel, setSel] = useState<string | null>(res.length === 1 ? locKey(res[0]!.loc) : null);
  const [picks, setPicks] = useState<RivalsResource[]>([]);
  useReport(onChange, { ...(sel ? { target: toLoc(sel) } : {}), resources: picks }, !sel ? 'Choose a Residence to turn back' : picks.length !== 2 ? 'Choose 2 resources' : null);
  return (
    <>
      <Field label="Turn this Residence back 1 level">
        <LocationPicker game={game} owner={pid} options={res.map((r) => r.loc)} selected={sel ? [sel] : []} onToggle={setSel} />
      </Field>
      <Field label="Take 2 resources of your choice">
        <ResourcePicks game={game} pid={pid} value={picks} onChange={setPicks} max={2} />
      </Field>
    </>
  );
}

function LighthouseFields({ game, pid, location, onChange }: RivalsAbilityFieldsProps) {
  const ship = lighthouseShip(game, pid, location);
  const p = game.rivals.principalities[pid]!;
  const [r, setR] = useState<RivalsResource | null>(null);
  const [side, setSide] = useState<'left' | 'right'>('left');
  const large = ship?.cardId === 'largeTradeShip';
  useReport(onChange, { ...(r ? { resources: [r] } : {}), ...(large ? { params: { side } } : {}) }, r ? null : 'Choose the resource you receive');
  const regs = ship && large ? (ship.site.slot === 'above' || ship.site.slot === 'above2' ? 'top' : 'bottom') : 'top';
  return (
    <>
      <p className="rv-prompt-sub">
        {ship ? `${RIVALS_CARDS[ship.cardId]?.name} beside the Lighthouse trades 1:1.` : 'No trade ship beside the Lighthouse.'}
      </p>
      {large && ship && (
        <Field label="Pay 1 from">
          <div className="rv-choice-row">
            {(['left', 'right'] as const).map((s) => {
              const reg = regionAt(p, regs, s === 'right' ? ship.site.settlementIndex + 1 : ship.site.settlementIndex);
              return (
                <button key={s} type="button" className={`rv-choice${side === s ? ' is-on' : ''}`} aria-pressed={side === s} disabled={!reg || reg.stored < 1} onClick={() => setSide(s)}>
                  {reg ? `${RV_REGION_NAME[reg.resource]} ${reg.die} (${s})` : s}
                </button>
              );
            })}
          </div>
        </Field>
      )}
      <Field label="Receive">
        <OneResource value={r} onChange={setR} disabled={receivable(game, pid)} />
      </Field>
    </>
  );
}

function TradingStationFields({ game, pid, onChange }: RivalsAbilityFieldsProps) {
  const oppId = opponentId(game, pid);
  const [r, setR] = useState<RivalsResource | null>(null);
  useReport(onChange, r ? { resources: [r] } : {}, r ? null : 'Choose the resource you buy');
  return (
    <Field label={`Buy 1 resource from ${nameOf(game, oppId)} for 1 gold`}>
      <OneResource value={r} onChange={setR} disabled={receivable(game, pid, oppId)} />
    </Field>
  );
}

// ---------------------------------------------------------------------------
// Decisions and the ActionBar
// ---------------------------------------------------------------------------

function VoyageDecision({ head }: RivalsDecisionProps) {
  const h = head as SetHead;
  const choices = (h.data as { choices: RivalsResource[] }).choices;
  const [r, setR] = useState<RivalsResource | null>(null);
  return (
    <DecisionShell title="Fortunate Trade Voyage" playerId={h.playerId} answer={{ resources: r ? [r] : [] }} ready={!!r} primary="Take up to 2">
      <p className="rv-prompt-text">Choose 1 of your trade ships: you receive up to 2 resources of the type it trades.</p>
      <OneResource value={r} onChange={setR} options={choices} />
    </DecisionShell>
  );
}

function HergildBar({ game, pid }: { game: RivalsGame; pid: PlayerId }) {
  const [give, setGive] = useState<RivalsResource | ''>('');
  const [receive, setReceive] = useState<RivalsResource | ''>('');
  if (merchantExt(game).hergild !== pid) return null;
  const ships = shipResources(game, pid);
  const have = rivalsResourcesOf(game.rivals.principalities[pid]!);
  const g = give || ships.find((r) => have[r] > 0) || '';
  const rec = receive || RIVALS_RESOURCES.find((r) => r !== g) || '';
  return (
    <span className="rv-hergild">
      <select aria-label="Hergild: give" value={g} onChange={(e) => setGive(e.target.value as RivalsResource)}>
        {ships.map((r) => (
          <option key={r} value={r} disabled={have[r] === 0}>
            {RV_RESOURCE_NAME[r]}
          </option>
        ))}
      </select>
      <select aria-label="Hergild: receive" value={rec} onChange={(e) => setReceive(e.target.value as RivalsResource)}>
        {RIVALS_RESOURCES.filter((r) => r !== g).map((r) => (
          <option key={r} value={r}>
            {RV_RESOURCE_NAME[r]}
          </option>
        ))}
      </select>
      <Button
        disabled={!g || !rec || have[g as RivalsResource] === 0}
        title="Hergild the Master Merchant: trade a resource you have a trade ship for at 1:1"
        onClick={() => sendRivals({ type: 'rivalsSetAction', playerId: pid, set: 'eraOfMerchantPrinces', action: 'hergildTrade', params: { give: g, receive: rec } })}
      >
        ⇄ Hergild 1:1
      </Button>
    </span>
  );
}

function MerchantExtras({ game, owner }: { game: RivalsGame; owner: PlayerId; viewer: PlayerId | null }) {
  const notes: string[] = [];
  if (merchantExt(game).hergild === owner) notes.push('Hergild the Master Merchant: trades 1:1 with their trade ships this turn');
  const res = residencesOf(game, owner);
  if (res.length > 0) notes.push(`Residences: ${res.map((r) => `${r.def.name} level ${r.level}`).join(', ')}`);
  return notes.length > 0 ? (
    <div className="rv-set-extras">
      {notes.map((n) => (
        <p key={n} className="rv-prompt-sub">
          {n}
        </p>
      ))}
    </div>
  ) : null;
}

export const ERA_OF_MERCHANT_PRINCES_UI: RivalsSetUi = {
  set: 'eraOfMerchantPrinces',
  composerFields: {
    gero: TakeFields({ min: 1, max: 2 }),
    guildMaster: TakeFields({ min: 0, max: 2 }),
    maritimeTradeMonopoly: DemandFields((g, pid) => Math.min(2, tradeShips(g, pid).length - tradeShips(g, opponentId(g, pid)).length)),
    mendicants: DemandFields((g, pid) => (vp(g, opponentId(g, pid)) > vp(g, pid) ? 2 : 1)),
    tradeMonopoly: TradeMonopolyFields,
    tacticalRetreat: TacticalRetreatFields,
  },
  abilityFields: {
    tradingPost: TradingPostFields,
    wainwright: WainwrightFields,
    olaf: OlafFields,
    shipBuilder: ShipBuilderFields,
    commercialHarbor: CommercialHarborFields,
    lighthouse: LighthouseFields,
    tradingStation: TradingStationFields,
  },
  decisions: { 'eraOfMerchantPrinces.voyage': VoyageDecision },
  decisionSummary: { 'eraOfMerchantPrinces.voyage': () => 'choosing a trade ship (Fortunate Trade Voyage)' },
  principalityExtras: MerchantExtras,
  actionBarExtras: HergildBar,
};

