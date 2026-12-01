import { useState, type ReactNode } from 'react';
import type { PlayerId, RivalsLocation, RivalsPlayCardAction, RivalsResource, RivalsThemeSet, RivalsUseCardAction } from '@/game/types';
import { RIVALS_RESOURCES } from '@/game/types';
import { RIVALS_CARDS, RIVALS_CENTER_COSTS, placementOf } from '@/game/modules/rivals/catalogue';
import {
  canAffordRivals,
  countPrincipalityCard,
  effectiveCardCost,
  hasPrincipalityCard,
  heroCount,
  cardAtLocation,
  discountSource,
  isSiteLocation,
  largestRegionRoom,
  legalLocationsForCard,
  opponentOf,
  rivalsResourcesOf,
  skillPoints,
  type RivalsGame,
} from '@/game/modules/rivals/state';
import { calculateVictoryPoints } from '@/game/scoring/points';
import { rivalsCardCost } from '@/game/modules/rivals';
import { DialogShell } from '@/ui/shared/DialogShell';
import { Button } from '@/ui/shared/Button';
import { sendRivals, useBoardPick, useRivalsUi, type RivalsCompose } from './rivalsUi';
import {
  arsonistTargets,
  cardAt,
  cardNameAt,
  discountOptions,
  locKey,
  nodeKey,
  parseLocKey,
  parseRegionKey,
  parseSiteKey,
  playStatus,
  relocatableSites,
  removableSites,
  roadKey,
  receivableFor,
  regionKey,
  regionLabel,
  roadEndKey,
  roomOf,
  settlementLabel,
  siteKey,
  siteLabel,
  strengthUnits,
  tradeOffers,
  usableCards,
  openRoadSides,
} from './rivalsRules';
import { uiAbilityFields, uiComposerFields } from './sets';
import { CostLine, RivalsCardFace, RivalsResourceChoice, RivalsResourcePicker, RvRes } from './RivalsCard';
import { RV_REGION_NAME, RV_RESOURCE_NAME, costWords, listWords, stackLabel } from './rivalsLabels';

// Prompts the player opens in their own turn: playing / building a card,
// building a center card, trading, removing a card.

export function RivalsComposer({ game, pid, compose }: { game: RivalsGame; pid: PlayerId; compose: RivalsCompose }) {
  switch (compose.kind) {
    case 'play':
      return (
        <PlayCardComposer
          key={`${compose.cardId}-${compose.fromFaceUp}`}
          game={game}
          pid={pid}
          cardId={compose.cardId}
          fromFaceUp={compose.fromFaceUp}
        />
      );
    case 'road':
      return <RoadComposer game={game} pid={pid} />;
    case 'settlement':
      return <SettlementComposer game={game} pid={pid} />;
    case 'city':
      return <CityComposer game={game} pid={pid} />;
    case 'trade':
      return <TradeComposer game={game} pid={pid} />;
    case 'remove':
      return <RemoveComposer game={game} pid={pid} />;
    case 'use':
      return <UseCardComposer key={locKey(compose.location)} game={game} pid={pid} location={compose.location} />;
  }
}

function Section({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="rv-section-field">
      <div className="rv-field-label">{label}</div>
      {children}
    </div>
  );
}

function Missing({ text }: { text: string | null }) {
  return text ? <p className="rv-prompt-missing">{text}</p> : null;
}

const toggleIn = (list: string[], k: string, max: number): string[] =>
  list.includes(k) ? list.filter((x) => x !== k) : list.length >= max ? [...list.slice(1), k] : [...list, k];

// ---------------------------------------------------------------------------
// Playing / building a card

function PlayCardComposer({
  game,
  pid,
  cardId,
  fromFaceUp,
}: {
  game: RivalsGame;
  pid: PlayerId;
  cardId: string;
  fromFaceUp: boolean;
}) {
  const close = useRivalsUi((s) => s.close);
  const def = RIVALS_CARDS[cardId]!;
  const me = game.rivals.principalities[pid]!;
  const oppId = opponentOf(game, pid);
  const opp = game.rivals.principalities[oppId]!;
  const oppName = game.players.find((p) => p.id === oppId)?.name ?? 'Your opponent';
  const myRes = rivalsResourcesOf(me);
  const oppRes = rivalsResourcesOf(opp);
  const room = roomOf(me);
  const status = playStatus(game, pid, cardId, fromFaceUp);
  // Where the card goes (its second tab): building sites, a region (region
  // expansions), a road (road complements), a city (metropolises) — in the
  // opponent's principality for a foreign card. Marker cards need no spot.
  const placement = placementOf(def);
  const locations = def.kind !== 'action' ? legalLocationsForCard(game, pid, def) : [];
  const placeable = def.kind !== 'action' && (placement === 'settlementCity' || placement === 'city');
  const sites = placeable ? locations.filter(isSiteLocation) : [];
  const elsewhere = def.kind !== 'action' && !placeable && placement !== 'marker' ? locations : [];
  const elsewhereKey = (l: RivalsLocation): string =>
    isSiteLocation(l) ? siteKey(l) : l.at === 'region' ? regionKey(l.row, l.index) : l.at === 'road' ? roadKey(l.index) : l.at === 'metropolis' ? nodeKey(l.settlementIndex) : locKey(l);
  const disc = def.kind !== 'action' ? discountOptions(me, def) : null;
  const SetFields = uiComposerFields(cardId);
  const [setPatch, setSetPatch] = useState<{ patch: Partial<RivalsPlayCardAction>; missing: string | null }>({ patch: {}, missing: null });

  const [site, setSite] = useState<string | null>(sites.length === 1 ? siteKey(sites[0]!) : null);
  const [discount, setDiscount] = useState<RivalsResource | null>(
    () => disc?.find((r) => canAffordRivals(me, effectiveCardCost(me, def, r))) ?? disc?.[0] ?? null,
  );
  const [res, setRes] = useState<RivalsResource[]>([]);
  const [give, setGive] = useState<RivalsResource[]>([]);
  const [one, setOne] = useState<RivalsResource | null>(def.id === 'titheBarn' ? 'wheat' : null);
  const [count, setCount] = useState(1);
  const [die, setDie] = useState<number | null>(null);
  const [target, setTarget] = useState<string | null>(null);
  const [reloc, setReloc] = useState<'regions' | 'cards'>('regions');
  const [relocPicks, setRelocPicks] = useState<string[]>([]);
  const [region, setRegion] = useState<string | null>(elsewhere.length === 1 ? elsewhereKey(elsewhere[0]!) : null);
  const [discardIndex, setDiscardIndex] = useState<number | null>(null);
  const bathCities = me.settlements
    .map((s, i) => ({ s, i }))
    .filter(({ s }) => Object.values(s.slots).some((pl) => pl?.cardId === 'bathHouse'))
    .map(({ i }) => i);
  const [bath, setBath] = useState<number | null>(bathCities.length === 1 ? bathCities[0]! : null);
  const [libStack, setLibStack] = useState<string | null>(null);
  const [libLooking, setLibLooking] = useState(false);
  const [libIndex, setLibIndex] = useState<number | null>(null);

  // What the board lets the player click for this card.
  const allRegionKeys = [
    ...me.topRegions.map((_, i) => regionKey('top', i)),
    ...me.bottomRegions.map((_, i) => regionKey('bottom', i)),
  ];
  let pickOwner: PlayerId | null = null;
  let pickOptions: string[] = [];
  let pickSelected: string[] = [];
  let onPick: (k: string) => void = () => {};
  if (placeable) {
    pickOwner = def.foreign ? oppId : pid;
    pickOptions = sites.map(siteKey);
    pickSelected = site ? [site] : [];
    onPick = setSite;
  } else if (elsewhere.length > 0) {
    pickOwner = def.foreign ? oppId : pid;
    pickOptions = elsewhere.map(elsewhereKey);
    pickSelected = region ? [region] : [];
    onPick = setRegion;
  } else if (def.id === 'relocation') {
    pickOwner = pid;
    pickOptions = reloc === 'regions' ? allRegionKeys : relocatableSites(me).map(locKey);
    pickSelected = relocPicks;
    onPick = (k) => setRelocPicks((cur) => toggleIn(cur, k, 2));
  } else if (def.id === 'arsonist') {
    pickOwner = oppId;
    pickOptions = arsonistTargets(game, pid).filter((t) => !t.in).map(locKey);
    pickSelected = target ? [target] : [];
    onPick = setTarget;
  } else if (def.id === 'doctor' && bathCities.length > 1) {
    pickOwner = pid;
    pickOptions = bathCities.map(nodeKey);
    pickSelected = bath !== null ? [nodeKey(bath)] : [];
    onPick = (k) => setBath(Number(k.split(':')[1]));
  }
  useBoardPick(status.ok ? pickOwner : null, pickOptions, pickSelected, onPick);

  // (With the sets' price changes: Michael the Master Builder, the Master of the Brotherhood.)
  const cost = rivalsCardCost(game, pid, def, discount ?? undefined);
  const host = def.foreign ? opp : me;
  const fields: ReactNode[] = [];
  const missingList: string[] = [];
  const base: RivalsPlayCardAction = {
    type: 'rivalsPlayCard',
    playerId: pid,
    cardId,
    ...(fromFaceUp ? { fromFaceUp: true } : {}),
  };
  let action: RivalsPlayCardAction = base;
  const need = (cond: boolean, why: string) => {
    if (!cond) missingList.push(why);
  };

  if (placeable) {
    fields.push(
      <Section key="site" label="Building site (or click one on your principality)">
        <ul className="rv-option-list">
          {sites.map((s) => {
            const k = siteKey(s);
            return (
              <li key={k}>
                <button
                  type="button"
                  className={`rv-option${site === k ? ' is-on' : ''}`}
                  aria-pressed={site === k}
                  onClick={() => setSite(k)}
                >
                  {siteLabel(host, s)}
                  {def.onCard && cardAtLocation(host, s) && (
                    <span className="rv-option-sub">on your {RIVALS_CARDS[cardAtLocation(host, s)!.cardId]?.name}</span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      </Section>,
    );
    need(!!site, 'Pick a building site');
    if (site) action = { ...action, ...parseSiteKey(site) };
    if (disc) {
      fields.push(
        <Section
          key="discount"
          label={`${discountSource(me, def)?.name ?? 'Discount'}: the resource you save`}
        >
          <RivalsResourceChoice
            value={discount}
            onChange={setDiscount}
            options={disc}
            disabledReason={(r) => (canAffordRivals(me, effectiveCardCost(me, def, r)) ? null : "You still couldn't pay the rest")}
          />
        </Section>,
      );
      if (discount) action = { ...action, giveResources: [discount] };
    }
    need(canAffordRivals(me, cost), `You can't pay ${costWords(cost)}`);
  } else if (def.kind !== 'action') {
    // Region expansions, road complements, metropolises, marker cards.
    if (elsewhere.length > 0) {
      fields.push(
        <Section key="where" label={`Where (or click it on ${def.foreign ? `${oppName}'s` : 'your'} principality)`}>
          <ul className="rv-option-list">
            {elsewhere.map((l) => {
              const k = elsewhereKey(l);
              const label = !isSiteLocation(l) && l.at === 'region' ? regionLabel(host, l.row, l.index) : !isSiteLocation(l) && l.at === 'metropolis' ? settlementLabel(host, l.settlementIndex) : siteLabel(host, l);
              return (
                <li key={k}>
                  <button type="button" className={`rv-option${region === k ? ' is-on' : ''}`} aria-pressed={region === k} onClick={() => setRegion(k)}>
                    {label}
                  </button>
                </li>
              );
            })}
          </ul>
        </Section>,
      );
      need(!!region, 'Choose where it goes');
      const chosen = elsewhere.find((l) => elsewhereKey(l) === region);
      if (chosen) {
        action =
          !isSiteLocation(chosen) && chosen.at === 'region'
            ? { ...action, regionRow: chosen.row, regionIndex: chosen.index }
            : { ...action, location: chosen };
      }
    }
    if (disc) {
      fields.push(
        <Section key="discount" label={`${discountSource(me, def)?.name ?? 'Discount'}: the resource you save`}>
          <RivalsResourceChoice
            value={discount}
            onChange={setDiscount}
            options={disc}
            disabledReason={(r) => (canAffordRivals(me, effectiveCardCost(me, def, r)) ? null : "You still couldn't pay the rest")}
          />
        </Section>,
      );
      if (discount) action = { ...action, giveResources: [discount] };
    }
    need(canAffordRivals(me, cost), `You can't pay ${costWords(cost)}`);
  }

  // The expansions' own fields for this card (the set's UI module).
  if (SetFields) {
    fields.push(
      <SetFields
        key="set-fields"
        game={game}
        pid={pid}
        def={def}
        fromFaceUp={fromFaceUp}
        onChange={(patch, missing) => setSetPatch({ patch, missing })}
      />,
    );
    action = { ...action, ...setPatch.patch };
    if (setPatch.missing) missingList.push(setPatch.missing);
  }

  switch (def.id) {
    case 'brigitta':
      fields.push(
        <Section key="die" label="The production die will show">
          <div className="rv-choice-row">
            {[1, 2, 3, 4, 5, 6].map((d) => (
              <button
                key={d}
                type="button"
                className={`rv-choice rv-die-choice${die === d ? ' is-on' : ''}`}
                aria-pressed={die === d}
                onClick={() => setDie(d)}
              >
                {d}
              </button>
            ))}
          </div>
        </Section>,
      );
      need(die !== null, 'Choose the production number');
      if (die !== null) action = { ...action, die };
      break;
    case 'goldsmith':
    case 'stapleHouse':
    case 'fairgrounds': {
      const gains = def.id !== 'fairgrounds' || skillPoints(me) + (def.skill ?? 0) > skillPoints(opp);
      if (!gains) {
        fields.push(
          <p key="fair" className="rv-prompt-sub">
            You won&rsquo;t have more skill points than {oppName}, so the Fairgrounds bring no resources now.
          </p>,
        );
        break;
      }
      const freed = def.id === 'goldsmith' ? { gold: 3 } : cost;
      const caps = Object.fromEntries(RIVALS_RESOURCES.map((r) => [r, room[r] + (freed[r] ?? 0)]));
      fields.push(
        <Section key="take" label="Take 2 resources of your choice">
          <RivalsResourcePicker value={res} onChange={setRes} max={2} caps={caps} />
        </Section>,
      );
      need(res.length === 2, 'Choose 2 resources');
      action = { ...action, resources: res };
      break;
    }
    case 'merchantCaravan': {
      const caps = Object.fromEntries(
        RIVALS_RESOURCES.map((r) => [r, room[r] + give.filter((g) => g === r).length]),
      );
      fields.push(
        <Section key="give" label="Discard 2 of your resources">
          <RivalsResourcePicker value={give} onChange={setGive} max={2} caps={myRes} capLabel="have" />
        </Section>,
        <Section key="take" label="Take 2 resources of your choice">
          <RivalsResourcePicker value={res} onChange={setRes} max={2} caps={caps} />
        </Section>,
      );
      need(give.length === 2, 'Choose the 2 resources you discard');
      need(res.length === 2, 'Choose the 2 resources you take');
      action = { ...action, giveResources: give, resources: res };
      break;
    }
    case 'relocation': {
      fields.push(
        <Section key="mode" label="Swap">
          <div className="rv-choice-row">
            {(['regions', 'cards'] as const).map((m) => (
              <button
                key={m}
                type="button"
                className={`rv-choice${reloc === m ? ' is-on' : ''}`}
                aria-pressed={reloc === m}
                onClick={() => {
                  setReloc(m);
                  setRelocPicks([]);
                }}
              >
                {m === 'regions' ? '2 of your regions' : '2 of your expansion cards'}
              </button>
            ))}
          </div>
        </Section>,
        <Section key="picks" label={`Pick 2 (${relocPicks.length}/2) — or click them on your principality`}>
          <ul className="rv-option-list">
            {pickOptions.map((k) => (
              <li key={k}>
                <button
                  type="button"
                  className={`rv-option${relocPicks.includes(k) ? ' is-on' : ''}`}
                  aria-pressed={relocPicks.includes(k)}
                  onClick={() => setRelocPicks((cur) => toggleIn(cur, k, 2))}
                >
                  {reloc === 'regions'
                    ? regionLabel(me, parseRegionKey(k).row, parseRegionKey(k).index)
                    : `${cardNameAt(me, parseLocKey(k))} — ${siteLabel(me, parseLocKey(k))}`}
                </button>
              </li>
            ))}
          </ul>
        </Section>,
      );
      need(relocPicks.length === 2, 'Pick 2 to swap');
      if (relocPicks.length === 2) {
        if (reloc === 'regions') {
          const [a, b] = relocPicks.map(parseRegionKey) as [ReturnType<typeof parseRegionKey>, ReturnType<typeof parseRegionKey>];
          action = { ...action, swapRegions: [a, b] };
        } else {
          const [a, b] = relocPicks.map(parseLocKey) as [RivalsLocation, RivalsLocation];
          const badMove = [
            [a, b],
            [b, a],
          ].some(([from, to]) => {
            const d = cardAt(me, from!);
            return !!d && placementOf(d) === 'city' && isSiteLocation(to!) && !me.settlements[to!.settlementIndex]!.isCity;
          });
          need(!badMove, 'A city expansion must stay beside a city');
          need(isSiteLocation(a) === isSiteLocation(b) && (isSiteLocation(a) || (!isSiteLocation(b) && a.at === b.at)), 'Swap 2 cards of the same kind');
          action = { ...action, targetSlot: a, secondSlot: b };
        }
      }
      break;
    }
    case 'brigands': {
      const opts = RIVALS_RESOURCES;
      const max = one ? Math.min(3, largestRegionRoom(me, one)) : 0;
      fields.push(
        <Section key="type" label={`Demand one type from ${oppName}`}>
          <RivalsResourceChoice
            value={one}
            onChange={(r) => {
              setOne(r);
              setCount(1);
            }}
            options={opts}
            disabledReason={(r) => (largestRegionRoom(me, r) === 0 ? 'None of your regions has room for it' : null)}
          />
        </Section>,
      );
      if (one) {
        fields.push(
          <Section
            key="count"
            label={`How many (up to ${max}: what fits in 1 of your regions; ${oppName} has ${oppRes[one]}, and gives only what they have)`}
          >
            <div className="rv-choice-row">
              {[1, 2, 3].map((n) => (
                <button
                  key={n}
                  type="button"
                  className={`rv-choice${count === n ? ' is-on' : ''}`}
                  aria-pressed={count === n}
                  disabled={n > max}
                  onClick={() => setCount(n)}
                >
                  {n}
                </button>
              ))}
            </div>
          </Section>,
        );
      }
      need(!!one, 'Choose the resource you demand');
      need(count >= 1 && count <= max, 'Choose how many');
      if (one) action = { ...action, resources: [one], count };
      break;
    }
    case 'gudrun': {
      const max = 2 * countPrincipalityCard(me, 'pirateShip');
      fields.push(
        <Section key="count" label={`Demand gold (up to 2 per Pirate Ship; ${oppName} has ${oppRes.gold})`}>
          <div className="rv-choice-row">
            {Array.from({ length: max }, (_, i) => i + 1).map((n) => (
              <button
                key={n}
                type="button"
                className={`rv-choice${count === n ? ' is-on' : ''}`}
                aria-pressed={count === n}
                onClick={() => setCount(n)}
              >
                {n}
              </button>
            ))}
          </div>
        </Section>,
      );
      action = { ...action, count };
      break;
    }
    case 'merchant':
    case 'tradeMaster':
    case 'voyageOfPlunder': {
      const max =
        def.id === 'voyageOfPlunder'
          ? calculateVictoryPoints(game, oppId, true) > calculateVictoryPoints(game, pid, true)
            ? 2
            : 1
          : 2;
      const caps = Object.fromEntries(RIVALS_RESOURCES.map((r) => [r, Math.min(oppRes[r], room[r])]));
      fields.push(
        <Section key="demand" label={`Demand ${max === 1 ? '1 resource' : '1 or 2 resources'} from ${oppName}'s regions`}>
          <RivalsResourcePicker value={res} onChange={setRes} max={max} caps={caps} capLabel="can take" />
        </Section>,
      );
      need(res.length >= 1 && res.length <= max, 'Choose what you demand');
      action = { ...action, resources: res };
      if (def.id === 'merchant') {
        const backOpts = RIVALS_RESOURCES.filter((r) => myRes[r] > 0 || res.includes(r));
        fields.push(
          <Section key="back" label={`Give 1 resource back to ${oppName}`}>
            <RivalsResourceChoice value={one} onChange={setOne} options={backOpts} />
          </Section>,
        );
        need(!!one, 'Choose the resource you give back');
        if (one) action = { ...action, giveResources: [one] };
      }
      break;
    }
    case 'arsonist': {
      const targets = arsonistTargets(game, pid);
      fields.push(
        <Section key="target" label={`Burn one of ${oppName}'s buildings (or click it on their principality)`}>
          <ul className="rv-option-list">
            {targets.map((t) => {
              const k = `${t.in ? 'own:' : ''}${locKey(t)}`;
              const where = t.in ? me : opp;
              return (
                <li key={k}>
                  <button
                    type="button"
                    className={`rv-option${target === k ? ' is-on' : ''}`}
                    aria-pressed={target === k}
                    onClick={() => setTarget(k)}
                  >
                    <strong>{cardNameAt(where, t)}</strong>
                    <span className="rv-option-sub">{t.in ? `their foreign card in your principality — ${siteLabel(me, t)}` : siteLabel(opp, t)}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </Section>,
      );
      need(!!target, 'Choose the building');
      if (target) {
        const own = target.startsWith('own:');
        const loc = parseLocKey(own ? target.slice(4) : target);
        action = { ...action, targetSlot: own ? { ...loc, in: pid } : loc };
      }
      break;
    }
    case 'doctor':
      if (bathCities.length > 1) {
        fields.push(
          <Section key="bath" label="Which city with a Bath House">
            <div className="rv-choice-row">
              {bathCities.map((i) => (
                <button
                  key={i}
                  type="button"
                  className={`rv-choice${bath === i ? ' is-on' : ''}`}
                  aria-pressed={bath === i}
                  onClick={() => setBath(i)}
                >
                  {settlementLabel(me, i)}
                </button>
              ))}
            </div>
          </Section>,
        );
      }
      need(bath !== null, 'Choose the city');
      if (bath !== null) action = { ...action, bathCity: bath };
      break;
    case 'guido':
    case 'gustav': {
      const pile = game.rivals.discardPile;
      fields.push(
        <Section key="pile" label="Take a card from the discard pile (top first)">
          <div className="rv-card-grid">
            {pile
              .map((ref, i) => ({ ref, i }))
              .reverse()
              .map(({ ref, i }) => (
                <RivalsCardFace
                  key={`${ref.cardId}-${i}`}
                  cardId={ref.cardId}
                  set={ref.set}
                  compact
                  selected={discardIndex === i}
                  onClick={() => setDiscardIndex(i)}
                />
              ))}
          </div>
        </Section>,
      );
      need(discardIndex !== null, 'Choose a card');
      if (discardIndex !== null) action = { ...action, discardIndex };
      break;
    }
    case 'titheBarn':
      fields.push(
        <Section key="tithe" label={`Receive 1 per hero (${heroCount(me)})`}>
          <RivalsResourceChoice value={one} onChange={setOne} options={['wheat', 'sheep']} />
        </Section>,
      );
      if (one) action = { ...action, resources: [one] };
      break;
    case 'library': {
      const stacks = game.rivals.drawStacks.filter((st) => st.cards.length > 0);
      const stack = stacks.find((st) => st.id === libStack);
      fields.push(
        <Section key="lib" label="Library: take 1 card from a draw stack (optional)">
          {!libLooking ? (
            <div className="rv-choice-row">
              {stacks.map((st) => (
                <button
                  key={st.id}
                  type="button"
                  className={`rv-choice${libStack === st.id ? ' is-on' : ''}`}
                  aria-pressed={libStack === st.id}
                  onClick={() => setLibStack(st.id)}
                >
                  {stackLabel(st)} ({st.cards.length})
                </button>
              ))}
              <Button size="sm" disabled={!stack} onClick={() => setLibLooking(true)}>
                Look through it
              </Button>
            </div>
          ) : (
            stack && (
              <div className="rv-card-grid">
                {stack.cards.map((cid, i) => (
                  <RivalsCardFace
                    key={`${cid}-${i}`}
                    cardId={cid}
                    set={stack.set}
                    compact
                    selected={libIndex === i}
                    onClick={() => setLibIndex(libIndex === i ? null : i)}
                  />
                ))}
              </div>
            )
          )}
        </Section>,
      );
      if (libLooking && stack && libIndex !== null) action = { ...action, libraryPick: { stackId: stack.id, index: libIndex } };
      break;
    }
    default:
      break;
  }

  // What happens next that the player should know about.
  const notes: string[] = [];
  if (def.id === 'archer' || def.id === 'arsonist' || def.id === 'traitor') {
    const defence = [
      hasPrincipalityCard(opp, 'lookoutTower') ? 'a Lookout Tower (1–2)' : null,
      hasPrincipalityCard(opp, 'heinrich') ? 'Heinrich the Sentinel (3–5)' : null,
    ].filter(Boolean);
    if (defence.length) notes.push(`${oppName} rolls a die against it: ${defence.join(' and ')} fend${defence.length === 1 ? 's' : ''} it off.`);
  }
  if (def.id === 'archer') notes.push(`${oppName} chooses which of their ${strengthUnits(opp).length} unit(s) with strength to give up.`);
  if (def.id === 'traitor') notes.push(`You'll see ${oppName}'s hand and may take 1 card.`);
  if (def.id === 'pirateShip') notes.push(`${oppName} sinks one of their trade ships (if they have any).`);
  if (def.id === 'reiner') notes.push('The event die will show Celebration, and you get 1 resource more.');
  if (def.id === 'benjamin') notes.push(`Each of your regions with this turn's number (${game.rivals.productionDie ?? '—'}) produces once more.`);
  if (def.id === 'mineralMining' || def.id === 'threeFieldSystem') {
    const r: RivalsResource = def.id === 'mineralMining' ? 'ore' : 'wheat';
    notes.push(`Room for ${Math.min(2, room[r])} ${RV_RESOURCE_NAME[r].toLowerCase()} in your regions.`);
  }
  if (def.id === 'guido' || def.id === 'gustav') notes.push('You may play the card you take this turn.');

  const verb = def.kind === 'action' ? 'Play' : 'Build';
  const missing = missingList[0] ?? null;
  const ready = status.ok && !missing;
  const send = () => {
    if (ready && sendRivals(action)) close();
  };
  return (
    <DialogShell
      title={`${verb} ${def.name}`}
      onClose={close}
      footer={
        <>
          <Button onClick={close}>Cancel</Button>
          <Button variant="primary" disabled={!ready} onClick={send}>
            {verb}
            {def.kind !== 'action' ? ` (${costWords(cost)})` : ''}
          </Button>
        </>
      }
    >
      <RivalsCardFace cardId={cardId} set={fromFaceUp ? (game.rivals.scenarioId as RivalsThemeSet) : undefined} cost={cost} compact />
      <p className="rv-prompt-sub">{def.text}</p>
      {!status.ok && <p className="rv-prompt-missing">{status.reason}</p>}
      {status.ok && fields}
      {status.ok && notes.map((n) => <p key={n} className="rv-prompt-sub">{n}</p>)}
      {status.ok && <Missing text={missing} />}
    </DialogShell>
  );
}

// ---------------------------------------------------------------------------
// Center cards

function sideName(side: 'left' | 'right'): string {
  return side === 'left' ? 'Left end' : 'Right end';
}

function RoadComposer({ game, pid }: { game: RivalsGame; pid: PlayerId }) {
  const close = useRivalsUi((s) => s.close);
  const me = game.rivals.principalities[pid]!;
  const free = openRoadSides(game, pid);
  const [side, setSide] = useState<'left' | 'right' | null>(free.length === 1 ? free[0]! : null);
  useBoardPick(pid, free.map(roadEndKey), side ? [roadEndKey(side)] : [], (k) => setSide(k.endsWith('left') ? 'left' : 'right'));
  const cost = RIVALS_CENTER_COSTS.road;
  const why =
    game.rivals.roadsLeft <= 0
      ? 'No road cards left'
      : free.length === 0
        ? me.roadLeft && me.roadRight
          ? 'Both ends already have an open road'
          : 'No end is open for another road'
        : !canAffordRivals(me, cost)
          ? `You can't pay ${costWords(cost)}`
          : !side
            ? 'Choose an end'
            : null;
  return (
    <DialogShell
      title="Build a road"
      onClose={close}
      footer={
        <>
          <Button onClick={close}>Cancel</Button>
          <Button
            variant="primary"
            disabled={!!why}
            onClick={() => side && sendRivals({ type: 'rivalsBuildCenter', playerId: pid, kind: 'road', side }) && close()}
          >
            Build road (<CostLine cost={cost} />)
          </Button>
        </>
      }
    >
      <p className="rv-prompt-text">A road goes at the open left or right end of your principality. A settlement can then be built beyond it.</p>
      <div className="rv-choice-row">
        {(['left', 'right'] as const).map((s) => (
          <button
            key={s}
            type="button"
            className={`rv-choice${side === s ? ' is-on' : ''}`}
            aria-pressed={side === s}
            disabled={!free.includes(s)}
            onClick={() => setSide(s)}
          >
            {sideName(s)}
          </button>
        ))}
      </div>
      <Missing text={why} />
    </DialogShell>
  );
}

function SettlementComposer({ game, pid }: { game: RivalsGame; pid: PlayerId }) {
  const close = useRivalsUi((s) => s.close);
  const me = game.rivals.principalities[pid]!;
  const open = (['left', 'right'] as const).filter((s) => (s === 'left' ? me.roadLeft : me.roadRight));
  const [side, setSide] = useState<'left' | 'right' | null>(open.length === 1 ? open[0]! : null);
  const hasScout = me.hand.some((c) => c.cardId === 'scout');
  const [scout, setScout] = useState(false);
  const [picks, setPicks] = useState<number[]>([]);
  useBoardPick(pid, open.map(roadEndKey), side ? [roadEndKey(side)] : [], (k) => setSide(k.endsWith('left') ? 'left' : 'right'));
  const cost = RIVALS_CENTER_COSTS.settlement;
  const deck = game.rivals.regionDeck;
  const why =
    game.rivals.settlementsLeft <= 0
      ? 'No settlement cards left'
      : open.length === 0
        ? 'Build a road first: a settlement goes at the open end of a road'
        : !canAffordRivals(me, cost)
          ? `You can't pay ${costWords(cost)}`
          : !side
            ? 'Choose the road end'
            : scout && picks.length !== 2
              ? 'Pick 2 regions for your Scout'
              : !scout && deck.length < 2
                ? 'The region stack is empty'
                : null;
  const send = () => {
    if (!side) return;
    const ok = sendRivals({
      type: 'rivalsBuildCenter',
      playerId: pid,
      kind: 'settlement',
      side,
      ...(scout && picks.length === 2 ? { scoutPicks: [picks[0]!, picks[1]!] as [number, number] } : {}),
    });
    if (ok) close();
  };
  return (
    <DialogShell
      title="Build a settlement"
      onClose={close}
      footer={
        <>
          <Button onClick={close}>Cancel</Button>
          <Button variant="primary" disabled={!!why} onClick={send}>
            Build settlement (<CostLine cost={cost} />)
          </Button>
        </>
      }
    >
      <p className="rv-prompt-text">
        A settlement (1 VP) goes at the open end of a road and brings 2 new regions from the region stack, one above
        and one below it{scout ? ' — the regions you pick, the first above' : ': you draw the top two and then choose which goes above'}.
      </p>
      <div className="rv-choice-row">
        {(['left', 'right'] as const).map((s) => (
          <button
            key={s}
            type="button"
            className={`rv-choice${side === s ? ' is-on' : ''}`}
            aria-pressed={side === s}
            disabled={!open.includes(s)}
            onClick={() => setSide(s)}
          >
            {sideName(s)}
          </button>
        ))}
      </div>
      {hasScout && !scout && (
        <div className="rv-section-field">
          <Button onClick={() => setScout(true)} title="Plays the Scout from your hand with this settlement">
            🔭 Play your Scout: choose the 2 regions
          </Button>
        </div>
      )}
      {scout && (
        <Section key="scout" label={`Scout: pick 2 regions from the region stack (${picks.length}/2 — the first goes above)`}>
          <div className="rv-region-pickgrid">
            {deck.map((r, i) => {
              const at = picks.indexOf(i);
              return (
                <button
                  key={i}
                  type="button"
                  className={`rv-region rv-region-${r.resource} rv-region-mini${at >= 0 ? ' is-picked' : ' is-pickable'}`}
                  aria-pressed={at >= 0}
                  onClick={() =>
                    setPicks((cur) => (cur.includes(i) ? cur.filter((x) => x !== i) : cur.length >= 2 ? cur : [...cur, i]))
                  }
                >
                  <span className="rv-region-die">{r.die}</span>
                  <span className="rv-region-name">{RV_REGION_NAME[r.resource]}</span>
                  {at >= 0 && <span className="rv-region-cache">{at === 0 ? 'above' : 'below'}</span>}
                </button>
              );
            })}
          </div>
          <p className="rv-prompt-sub">The region stack is shuffled afterwards.</p>
        </Section>
      )}
      <Missing text={why} />
    </DialogShell>
  );
}

function CityComposer({ game, pid }: { game: RivalsGame; pid: PlayerId }) {
  const close = useRivalsUi((s) => s.close);
  const me = game.rivals.principalities[pid]!;
  const options = me.settlements.flatMap((s, i) => (s.isCity ? [] : [i]));
  const [at, setAt] = useState<number | null>(options.length === 1 ? options[0]! : null);
  useBoardPick(pid, options.map(nodeKey), at !== null ? [nodeKey(at)] : [], (k) => setAt(Number(k.split(':')[1])));
  const cost = RIVALS_CENTER_COSTS.city;
  const why =
    game.rivals.citiesLeft <= 0
      ? 'No city cards left'
      : options.length === 0
        ? 'Every settlement is already a city'
        : !canAffordRivals(me, cost)
          ? `You can't pay ${costWords(cost)}`
          : at === null
            ? 'Choose the settlement'
            : null;
  return (
    <DialogShell
      title="Build a city"
      onClose={close}
      footer={
        <>
          <Button onClick={close}>Cancel</Button>
          <Button
            variant="primary"
            disabled={!!why}
            onClick={() =>
              at !== null &&
              sendRivals({ type: 'rivalsBuildCenter', playerId: pid, kind: 'city', settlementIndex: at }) &&
              close()
            }
          >
            Build city (<CostLine cost={cost} />)
          </Button>
        </>
      }
    >
      <p className="rv-prompt-text">A city goes on one of your settlements: 2 VP instead of 1, and 2 more building sites (a second one above and below).</p>
      <ul className="rv-option-list">
        {options.map((i) => (
          <li key={i}>
            <button
              type="button"
              className={`rv-option${at === i ? ' is-on' : ''}`}
              aria-pressed={at === i}
              onClick={() => setAt(i)}
            >
              {settlementLabel(me, i)}
            </button>
          </li>
        ))}
      </ul>
      <Missing text={why} />
    </DialogShell>
  );
}

// ---------------------------------------------------------------------------
// Trades and removing a card

function TradeComposer({ game, pid }: { game: RivalsGame; pid: PlayerId }) {
  const close = useRivalsUi((s) => s.close);
  const me = game.rivals.principalities[pid]!;
  const offers = tradeOffers(game, pid);
  const [offerKey, setOfferKey] = useState<string | null>(null);
  const [receive, setReceive] = useState<RivalsResource | null>(null);
  const offer = offers.find((o) => o.key === offerKey) ?? null;
  const receivable = offer ? receivableFor(me, offer.give) : [];
  const ok = !!offer && !!receive && receivable.includes(receive);
  const send = () => {
    if (!offer || !receive) return;
    const done = sendRivals({
      type: 'rivalsTrade',
      playerId: pid,
      mode: offer.mode,
      give: offer.give,
      receive,
      ...(offer.settlementIndex !== undefined ? { settlementIndex: offer.settlementIndex, slot: offer.slot } : {}),
      ...(offer.regionSide ? { regionSide: offer.regionSide } : {}),
    });
    if (done) {
      setOfferKey(null);
      setReceive(null);
    }
  };
  return (
    <DialogShell
      title="Trade"
      onClose={close}
      footer={
        <>
          <Button onClick={close}>Done</Button>
          <Button variant="primary" disabled={!ok} onClick={send}>
            {offer && receive ? `Trade ${offer.pay} ${RV_RESOURCE_NAME[offer.give].toLowerCase()} → 1 ${RV_RESOURCE_NAME[receive].toLowerCase()}` : 'Trade'}
          </Button>
        </>
      }
    >
      <p className="rv-prompt-sub">
        Always 3:1 with the supply; 2:1 with a matching trade ship; 2 from a region beside a Large Trade Ship; 1 gold
        with each Mint once a turn. Repeat as often as you like.
      </p>
      {offers.length === 0 ? (
        <p className="rv-prompt-missing">You have nothing to trade yet (3 of a kind, or 2 with a trade ship).</p>
      ) : (
        <Section label="Pay">
          <ul className="rv-option-list">
            {offers.map((o) => (
              <li key={o.key}>
                <button
                  type="button"
                  className={`rv-option${offerKey === o.key ? ' is-on' : ''}`}
                  aria-pressed={offerKey === o.key}
                  onClick={() => {
                    setOfferKey(o.key);
                    if (receive === o.give) setReceive(null);
                  }}
                >
                  <RvRes resource={o.give} count={o.pay} /> {o.label}
                </button>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {offer && (
        <Section label="Receive 1">
          <RivalsResourceChoice
            value={receive}
            onChange={setReceive}
            options={RIVALS_RESOURCES.filter((r) => r !== offer.give)}
            disabledReason={(r) => (receivable.includes(r) ? null : 'No region has room for it')}
          />
        </Section>
      )}
      <p className="rv-prompt-sub">Your stock: {listWords(RIVALS_RESOURCES.flatMap((r) => Array<RivalsResource>(rivalsResourcesOf(me)[r]).fill(r)))}.</p>
    </DialogShell>
  );
}

function RemoveComposer({ game, pid }: { game: RivalsGame; pid: PlayerId }) {
  const close = useRivalsUi((s) => s.close);
  const me = game.rivals.principalities[pid]!;
  const oppId = opponentOf(game, pid);
  // Your cards (and your foreign cards in the opponent's principality, `in`).
  const all = removableSites(game, pid);
  const keyOf = (l: RivalsLocation) => `${l.in ? 'opp:' : ''}${locKey(l)}`;
  const sites = all;
  const [chosen, setChosen] = useState<string | null>(null);
  useBoardPick(pid, all.filter((l) => !l.in).map(locKey), chosen && !chosen.startsWith('opp:') ? [chosen] : [], setChosen);
  const site = chosen ? all.find((l) => keyOf(l) === chosen) ?? null : null;
  const placedIn = site?.in ? game.rivals.principalities[oppId]! : me;
  const placed = site ? cardAtLocation(placedIn, site) : undefined;
  return (
    <DialogShell
      title="Remove one of your cards"
      onClose={close}
      footer={
        <>
          <Button onClick={close}>Cancel</Button>
          <Button
            variant="danger"
            disabled={!site}
            onClick={() =>
              site &&
              sendRivals(
                isSiteLocation(site) && !site.in
                  ? { type: 'rivalsRemoveCard', playerId: pid, settlementIndex: site.settlementIndex, slot: site.slot }
                  : { type: 'rivalsRemoveCard', playerId: pid, location: site },
              ) &&
              close()
            }
          >
            {site ? `Remove ${cardNameAt(placedIn, site)}` : 'Remove'}
          </Button>
        </>
      }
    >
      <p className="rv-prompt-text">
        Free a building site by removing one of your buildings or units. It costs nothing; the card goes onto the
        discard pile (a card from the face-up stack goes back there).
      </p>
      {sites.length === 0 ? (
        <p className="rv-prompt-missing">You have no expansion cards in your principality.</p>
      ) : (
        <ul className="rv-option-list">
          {sites.map((s) => {
            const k = keyOf(s);
            const where = s.in ? game.rivals.principalities[oppId]! : me;
            return (
              <li key={k}>
                <button
                  type="button"
                  className={`rv-option${chosen === k ? ' is-on' : ''}`}
                  aria-pressed={chosen === k}
                  onClick={() => setChosen(k)}
                >
                  <strong>{cardNameAt(where, s)}</strong>
                  <span className="rv-option-sub">{s.in ? `your foreign card — ${siteLabel(where, s)}` : siteLabel(me, s)}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {placed?.underneath && (
        <p className="rv-prompt-sub">The {RIVALS_CARDS[placed.underneath]?.name} underneath stays.</p>
      )}
    </DialogShell>
  );
}

// ---------------------------------------------------------------------------
// Using a placed card's ability (`rivalsUseCard`)

function UseCardComposer({ game, pid, location }: { game: RivalsGame; pid: PlayerId; location: RivalsLocation }) {
  const close = useRivalsUi((s) => s.close);
  const hostId = location.in ?? pid;
  const placed = cardAtLocation(game.rivals.principalities[hostId]!, location);
  const def = placed ? RIVALS_CARDS[placed.cardId] : undefined;
  const Fields = def ? uiAbilityFields(def.id) : undefined;
  const [patch, setPatch] = useState<{ patch: Partial<RivalsUseCardAction>; missing: string | null }>({ patch: {}, missing: null });
  const status = usableCards(game, pid).find((u) => locKey(u.location) === locKey(location) && (u.location.in ?? pid) === hostId);
  if (!def) return null;
  const reason = status?.reason ?? (status ? null : 'This card has no ability to use');
  const missing = reason ?? patch.missing;
  const send = () => {
    const action: RivalsUseCardAction = { type: 'rivalsUseCard', playerId: pid, location, ...patch.patch };
    if (!missing && sendRivals(action)) close();
  };
  return (
    <DialogShell
      title={`Use ${def.name}`}
      onClose={close}
      footer={
        <>
          <Button onClick={close}>Cancel</Button>
          <Button variant="primary" disabled={!!missing} onClick={send}>
            Use
          </Button>
        </>
      }
    >
      <RivalsCardFace cardId={def.id} set={placed?.set} compact />
      <p className="rv-prompt-sub">{def.text}</p>
      {Fields && <Fields game={game} pid={pid} def={def} location={location} onChange={(p, m) => setPatch({ patch: p, missing: m })} />}
      <Missing text={missing} />
    </DialogShell>
  );
}
