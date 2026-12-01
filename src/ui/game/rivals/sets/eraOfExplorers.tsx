import { useEffect, useState, type CSSProperties } from 'react';
import type { PlayerId, RivalsPending, RivalsResource } from '@/game/types';
import { RIVALS_RESOURCES } from '@/game/types';
import { currentPlayerId } from '@/game/helpers';
import { RIVALS_CARDS, type RivalsPointKind } from '@/game/modules/rivals/catalogue';
import { opponentOf, rivalsResourcesOf, storageRoom, type RivalsGame } from '@/game/modules/rivals/state';
import {
  ambassadorOptions,
  bardsPickable,
  broadsideTargets,
  buildShipIssue,
  canPayPirate,
  canPlayLars,
  cannonPoints,
  discoverIssue,
  explorersFor,
  landingStageUsable,
  missionCells,
  missionIssue,
  pirateDemand,
  pirateWinChance,
  returnableShips,
  sailPoints,
  shipCostWords,
} from '@/game/modules/rivals/sets/eraOfExplorers/logic';
import {
  SEA_CARD_META,
  cellCol,
  cellDistance,
  cellRow,
  discoveredCount,
  turnOf,
  type ExplorersCell,
  type ExplorersPlayer,
} from '@/game/modules/rivals/sets/eraOfExplorers/sea';
import { DialogShell } from '@/ui/shared/DialogShell';
import { Button } from '@/ui/shared/Button';
import { sendRivals, useBoardPick, useRivalsCanAct, useRivalsUi } from '../rivalsUi';
import { RivalsCardFace, RivalsResourceChoice, RivalsResourcePicker } from '../RivalsCard';
import { RV_RESOURCE_NAME, stackLabel } from '../rivalsLabels';
import type { RivalsAbilityFieldsProps, RivalsComposerFieldsProps, RivalsDecisionProps, RivalsSetUi } from './types';
import './eraOfExplorers.css';

// The Era of Explorers on the Rivals table: each player's sea area (the
// Explorer Harbor with its 3 explorer ships and the 3 × 3 — Duel 3 × 2 —
// sea cards, face down or face up with their level and the ships on them),
// the ship moves (discover / mission buttons on the cards, "⛵ Ship" in the
// ActionBar), the card forms (Ambassador, Broadside, Navigator, Shipyard)
// and every decision the set raises. A face-down card is drawn as a back —
// its id is never rendered, except to its owner for a card they looked at
// with the Cartographer.

const SET = 'eraOfExplorers' as const;
const H = (name: string) => `${SET}.${name}`;
const seaKey = (cell: number) => `sea:${cell}`;
const nameOf = (cardId: string) => RIVALS_CARDS[cardId]?.name ?? cardId;

const POINT_ICON: Array<[RivalsPointKind, string, string]> = [
  ['vp', '★', 'victory point'],
  ['strength', '🪓', 'strength point'],
  ['commerce', '⚖️', 'commerce point'],
  ['skill', '🎵', 'skill point'],
  ['progress', '📖', 'progress point'],
];

function playerName(game: RivalsGame, pid: PlayerId): string {
  return game.players.find((p) => p.id === pid)?.name ?? pid;
}

function dataOf(head: RivalsPending): Record<string, unknown> {
  return head.kind === 'set' && head.data && typeof head.data === 'object' ? (head.data as Record<string, unknown>) : {};
}

function setAction(pid: PlayerId, action: string, params: Record<string, unknown> = {}) {
  return sendRivals({ type: 'rivalsSetAction', playerId: pid, set: SET, action, params });
}

// What a face-up card shows at a level: its points, or the bounty.
function levelWords(cardId: string, level: number): string {
  const meta = SEA_CARD_META[cardId];
  if (!meta || level <= 0) return '';
  const pts = meta.levelPoints?.[level - 1] ?? {};
  const parts = POINT_ICON.filter(([k]) => (pts[k] ?? 0) > 0).map(([k, icon]) => `${icon}${pts[k]! > 1 ? pts[k] : ''}`);
  return parts.join(' ');
}

function missionWords(cardId: string): string {
  const meta = SEA_CARD_META[cardId];
  if (!meta) return '';
  if (meta.missionPay) return `pay 2 ${RV_RESOURCE_NAME[meta.missionPay].toLowerCase()}`;
  if (meta.kind === 'pirate') return `fight (strength ${meta.pirate!.strength})`;
  if (cardId === 'islandOfTheForgottenTribe') return 'roll the die';
  return '';
}

// ---------------------------------------------------------------------------
// The sea area (beside each principality)
// ---------------------------------------------------------------------------

function SeaCell({
  game,
  owner,
  viewer,
  x,
  cell,
  live,
}: {
  game: RivalsGame;
  owner: PlayerId;
  viewer: PlayerId | null;
  x: ExplorersPlayer;
  cell: number;
  live: boolean;
}) {
  const pick = useRivalsUi((s) => s.pick);
  const c: ExplorersCell = x.sea[cell]!;
  const dist = cellDistance(x, cell);
  const p = game.rivals.principalities[owner]!;
  const reach = dist <= sailPoints(p);
  const t = turnOf(x);
  const acted = t.acted.includes(cell);
  const shipsHere = x.ships.filter((s) => s.at === cell);
  const key = seaKey(cell);
  const pickable = !!pick && pick.owner === owner && pick.options.includes(key);
  const picked = !!pick && pick.owner === owner && pick.selected.includes(key);
  // Only the owner sees a face-down card they looked at.
  const peeked = !c.faceUp && viewer === owner && x.peeked?.includes(cell) ? c.cardId : null;
  const meta = c.faceUp ? SEA_CARD_META[c.cardId] : undefined;
  const style = { gridRow: cellRow(x, cell) + 1, gridColumn: x.cols - cellCol(x, cell) };
  const cls = [
    'rv-ex-cell',
    c.faceUp ? `is-up rv-ex-${meta?.kind ?? 'island'}` : 'is-down',
    reach ? 'in-range' : '',
    acted ? 'is-acted' : '',
    pickable ? 'is-pickable' : '',
    picked ? 'is-picked' : '',
  ]
    .filter(Boolean)
    .join(' ');
  const label = c.faceUp
    ? `${nameOf(c.cardId)}, level ${c.level} (sea card ${cell + 1}, ${dist} sail points away)`
    : `Face-down sea card ${cell + 1} (${dist} sail points away)`;
  // The moves this card offers the acting owner (the engine's own checks).
  const canDiscover = live && !c.faceUp && discoverIssue(game, owner, cell) === null;
  const canMission = live && c.faceUp && missionIssue(game, owner, cell) === null;
  const canLanding =
    live && c.faceUp && !!SEA_CARD_META[c.cardId]?.missionPay && landingStageUsable(game, owner) && missionIssue(game, owner, cell, { landingStage: true }) === null;
  return (
    <div className={cls} style={style} aria-label={label} data-rv-sea-cell={cell}>
      {c.faceUp ? (
        <>
          <span className="rv-ex-name" title={RIVALS_CARDS[c.cardId]?.text}>
            {nameOf(c.cardId)}
          </span>
          {meta?.kind !== 'shipwreck' && (
            <span className="rv-ex-level" title="Each successful mission turns the card one level (3 at most)">
              {[1, 2, 3].map((l) => (
                <span key={l} className={`rv-ex-pip${c.level >= l ? ' is-on' : ''}`} aria-hidden />
              ))}
              <span className="rv-ex-level-text">level {c.level}</span>
              {levelWords(c.cardId, c.level) && <span className="rv-ex-points">{levelWords(c.cardId, c.level)}</span>}
            </span>
          )}
          {meta?.kind === 'pirate' && <span className="rv-ex-note">strength {meta.pirate!.strength}</span>}
        </>
      ) : (
        <>
          <span className="rv-ex-back" aria-hidden>
            〰
          </span>
          {peeked && <span className="rv-ex-note rv-ex-peek">you looked: {nameOf(peeked)}</span>}
        </>
      )}
      <span className={`rv-ex-dist${reach ? ' is-reach' : ''}`} title={`${dist} sail point${dist === 1 ? '' : 's'} from the Explorer Harbor`}>
        ⛵{dist}
      </span>
      {shipsHere.map((s, k) => (
        <span key={k} className={`rv-ex-ship-on${s.sunk ? ' is-sunk' : ''}`} title={s.sunk ? 'A lost explorer ship (back to the harbor, on its side, at the end of the turn)' : 'An explorer ship: an action was performed with this card this turn'}>
          {s.sunk ? '💥 lost ship' : '⛵ ship'}
        </span>
      ))}
      {!shipsHere.length && acted && <span className="rv-ex-note">used this turn</span>}
      <div className="rv-ex-cell-actions">
        {canDiscover && (
          <Button size="sm" variant="primary" onClick={() => setAction(owner, 'discover', { cell })}>
            Discover
          </Button>
        )}
        {canMission && (
          <Button size="sm" variant="primary" title={missionWords(c.cardId)} onClick={() => setAction(owner, 'mission', { cell })}>
            Mission
          </Button>
        )}
        {canLanding && (
          <Button size="sm" title="Landing Stage: pay 1 gold instead of 1 of the resources" onClick={() => setAction(owner, 'mission', { cell, landingStage: true })}>
            Mission (1 gold)
          </Button>
        )}
        {(pickable || picked) && (
          <Button size="sm" aria-pressed={picked} onClick={() => pick!.onPick(key)}>
            {picked ? 'Chosen ✓' : 'Choose'}
          </Button>
        )}
      </div>
    </div>
  );
}

function HarborCard({ x, style }: { x: ExplorersPlayer; style: CSSProperties }) {
  const def = RIVALS_CARDS.explorerHarbor!;
  return (
    <div className="rv-ex-harbor" style={style} title={def.text} aria-label="Explorer Harbor">
      <strong className="rv-ex-name">⚓ Explorer Harbor</strong>
      <span className="rv-ex-ships" aria-label="Explorer ships">
        {x.ships.map((s, k) => {
          const text = !s.built ? (s.sunk ? 'lost' : 'to build') : s.at !== null ? 'at sea' : s.spent ? 'used' : 'ready';
          return (
            <span key={k} className={`rv-ex-ship is-${text.replace(' ', '-')}`} title={`Explorer ship ${k + 1}: ${text}`}>
              {s.built ? '⛵' : '▱'} <span className="rv-ex-ship-text">{text}</span>
            </span>
          );
        })}
      </span>
      <span className="rv-ex-note">ship: {shipCostWords()}</span>
    </div>
  );
}

function SeaArea({ game, owner, viewer }: { game: RivalsGame; owner: PlayerId; viewer: PlayerId | null }) {
  const canAct = useRivalsCanAct(game, owner);
  const x = explorersFor(game, owner);
  if (!x) return null;
  const p = game.rivals.principalities[owner]!;
  const isTurn = currentPlayerId(game) === owner && game.phase !== 'gameOver';
  const live = canAct && viewer === owner && isTurn && game.phase === 'main' && game.rivals.pending.length === 0;
  const t = turnOf(x);
  return (
    <div className="rv-ex-sea" aria-label={`${playerName(game, owner)}'s sea area`}>
      <div className="rv-ex-head">
        <strong>Sea area</strong>
        <span className="rv-muted">beside settlement 1 (the harbor takes the left road; build to the right)</span>
        <span className="rv-ex-stat" title="Sail points: how far each explorer ship sails from the Explorer Harbor this turn">
          ⛵ {sailPoints(p)} sail
        </span>
        <span className="rv-ex-stat" title="Cannon points: added to the production die against pirates">
          💣 {cannonPoints(p)} cannon
        </span>
        <span className="rv-ex-stat">
          {discoveredCount(x)}/{x.sea.length} discovered
        </span>
        {isTurn && (
          <span className="rv-ex-stat" title="1 discovery a turn (2 with the Astronomer)">
            discoveries {t.discoveries}/{1 + t.extra}
          </span>
        )}
      </div>
      <div className="rv-ex-scroll">
        <div className="rv-ex-grid" style={{ gridTemplateColumns: `repeat(${x.cols}, var(--rv-ex-cell-w)) var(--rv-ex-harbor-w)` }}>
          {x.sea.map((_, cell) => (
            <SeaCell key={cell} game={game} owner={owner} viewer={viewer} x={x} cell={cell} live={live} />
          ))}
          <HarborCard x={x} style={{ gridRow: 2, gridColumn: x.cols + 1 }} />
        </div>
      </div>
    </div>
  );
}

// The ActionBar's "⛵ Ship" (build an explorer ship).
function ExplorerActionBar({ game, pid }: { game: RivalsGame; pid: PlayerId }) {
  if (!explorersFor(game, pid)) return null;
  const why = buildShipIssue(game, pid);
  return (
    <Button disabled={!!why} title={why ?? `Build an explorer ship (${shipCostWords()})`} onClick={() => setAction(pid, 'buildShip')}>
      ⛵ Ship
    </Button>
  );
}

// ---------------------------------------------------------------------------
// Card forms
// ---------------------------------------------------------------------------

function OptionList({ options, value, onPick }: { options: Array<{ key: string; label: string; sub?: string }>; value: string | null; onPick: (k: string) => void }) {
  return (
    <ul className="rv-option-list">
      {options.map((o) => (
        <li key={o.key}>
          <button type="button" className={`rv-option${value === o.key ? ' is-on' : ''}`} aria-pressed={value === o.key} onClick={() => onPick(o.key)}>
            <strong>{o.label}</strong>
            {o.sub && <span className="rv-option-sub">{o.sub}</span>}
          </button>
        </li>
      ))}
    </ul>
  );
}

function AmbassadorFields({ game, pid, onChange }: RivalsComposerFieldsProps) {
  const opts = ambassadorOptions(game, pid);
  const [island, setIsland] = useState<string | null>(opts.length === 1 ? opts[0]! : null);
  useEffect(() => onChange(island ? { params: { island } } : {}, island ? null : 'Choose the island whose advantage you repeat'), [island]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="rv-section-field">
      <div className="rv-field-label">The discovery advantage to get again</div>
      <OptionList
        options={opts.map((id) => ({ key: id, label: nameOf(id), sub: RIVALS_CARDS[id]?.text.split(' Mission:')[0] }))}
        value={island}
        onPick={setIsland}
      />
    </div>
  );
}

function BroadsideFields({ game, pid, onChange }: RivalsComposerFieldsProps) {
  const oppId = opponentOf(game, pid);
  const ox = explorersFor(game, oppId);
  const t = broadsideTargets(game, pid);
  const [target, setTarget] = useState<string | null>(null);
  useBoardPick(oppId, t.islands.map(seaKey), target && target !== 'ship' ? [seaKey(Number(target))] : [], (k) => setTarget(k.split(':')[1]!));
  useEffect(() => {
    onChange(target ? { params: { target: target === 'ship' ? 'ship' : Number(target) } } : {}, target ? null : 'Choose an island to turn back or a ship to sink');
  }, [target]); // eslint-disable-line react-hooks/exhaustive-deps
  const options = [
    ...t.islands.map((cell) => ({ key: String(cell), label: `Turn back ${nameOf(ox!.sea[cell]!.cardId)}`, sub: `level ${ox!.sea[cell]!.level} → ${ox!.sea[cell]!.level - 1}` })),
    ...(t.ship ? [{ key: 'ship', label: `Sink one of ${playerName(game, oppId)}'s explorer ships`, sub: 'it lies on its side until rebuilt' }] : []),
  ];
  return (
    <div className="rv-section-field">
      <div className="rv-field-label">Your choice (or click an island in {playerName(game, oppId)}&rsquo;s sea area)</div>
      <OptionList options={options} value={target} onPick={setTarget} />
    </div>
  );
}

function NavigatorFields({ game, pid, onChange }: RivalsComposerFieldsProps) {
  const x = explorersFor(game, pid);
  const ships = x ? returnableShips(x) : [];
  const [ship, setShip] = useState<string | null>(ships.length >= 1 ? String(ships[0]) : null);
  useEffect(() => onChange(ship !== null ? { params: { ship: Number(ship) } } : {}, ship !== null ? null : 'Choose the ship to send back'), [ship]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!x) return null;
  return (
    <div className="rv-section-field">
      <div className="rv-field-label">The used ship that sails back to the harbor</div>
      <OptionList
        options={ships.map((i) => {
          const at = x.ships[i]!.at;
          return { key: String(i), label: `Explorer ship ${i + 1}`, sub: at !== null ? `on ${x.sea[at]!.faceUp ? nameOf(x.sea[at]!.cardId) : `sea card ${at + 1}`}` : 'used, in the harbor' };
        })}
        value={ship}
        onPick={setShip}
      />
    </div>
  );
}

function ShipyardFields({ game, pid, onChange }: RivalsAbilityFieldsProps) {
  const p = game.rivals.principalities[pid]!;
  const have = rivalsResourcesOf(p);
  const [give, setGive] = useState<RivalsResource | null>(null);
  const [take, setTake] = useState<RivalsResource | null>(null);
  useEffect(() => {
    const ok = give && take && give !== take;
    onChange(ok ? { giveResources: [give!], resources: [take!] } : {}, ok ? null : 'Choose what you give and whether you take lumber or wool');
  }, [give, take]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <div className="rv-section-field">
        <div className="rv-field-label">You give</div>
        <RivalsResourceChoice value={give} onChange={setGive} options={RIVALS_RESOURCES} disabledReason={(r) => (have[r] > 0 ? null : `You have no ${RV_RESOURCE_NAME[r].toLowerCase()}`)} />
      </div>
      <div className="rv-section-field">
        <div className="rv-field-label">You take</div>
        <RivalsResourceChoice
          value={take}
          onChange={setTake}
          options={['wood', 'sheep']}
          disabledReason={(r) => (storageRoom(p, r) > 0 ? (r === give ? 'Take something else' : null) : 'No room')}
        />
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// Decisions
// ---------------------------------------------------------------------------

function PirateDecision({ game, head }: RivalsDecisionProps) {
  const pid = head.playerId;
  const cell = Number(dataOf(head).cell);
  const x = explorersFor(game, pid)!;
  const c = x.sea[cell]!;
  const meta = SEA_CARD_META[c.cardId]!;
  const p = game.rivals.principalities[pid]!;
  const demand = pirateDemand(c.cardId);
  const canPay = canPayPirate(p, c.cardId);
  const lars = canPlayLars(p);
  const cannons = cannonPoints(p);
  const strength = meta.pirate!.strength;
  const chance = Math.round(100 * pirateWinChance(cannons, strength));
  const bounty = meta.levelBounty?.[c.level] ?? 0;
  const prize = c.level >= 2 ? '1 VP (level 3)' : `${bounty} resource${bounty === 1 ? '' : 's'} of your choice (level ${c.level + 1})`;
  const [pay, setPay] = useState<RivalsResource[]>([]);
  const have = rivalsResourcesOf(p);
  const choose = (option: number, resources?: RivalsResource[]) => sendRivals({ type: 'rivalsChoose', playerId: pid, option, ...(resources ? { resources } : {}) });
  return (
    <DialogShell
      title={`${nameOf(c.cardId)} — pirate`}
      footer={
        <>
          {canPay && (
            <Button disabled={!!demand.resources && pay.length !== demand.resources} onClick={() => choose(0, demand.resources ? pay : undefined)}>
              {demand.gold ? `Pay ${demand.gold} gold` : `Pay ${pay.length}/${demand.resources}`}
            </Button>
          )}
          {lars && <Button onClick={() => choose(2)}>Play Lars the Naval Hero</Button>}
          <Button variant="primary" onClick={() => choose(1)}>
            Fight ({chance}%)
          </Button>
        </>
      }
    >
      <p className="rv-prompt-text">
        {nameOf(c.cardId)} (strength {strength}) blocks your ship.{' '}
        {demand.gold ? `Pay ${demand.gold} gold` : `Pay ${demand.resources} resources of your choice`}, or fight: roll the production die and add your{' '}
        {cannons} cannon point{cannons === 1 ? '' : 's'}. More than {strength} wins — the card turns and you take {prize}; less loses your
        ship; a tie is rolled again. Your chance: {chance}%.
      </p>
      {!canPay && <p className="rv-prompt-sub">You can&rsquo;t pay.</p>}
      {lars && <p className="rv-prompt-sub">Lars the Naval Hero (from your hand): no roll, the pirate is defeated.</p>}
      {canPay && demand.resources && (
        <RivalsResourcePicker value={pay} onChange={setPay} max={demand.resources} caps={have} capLabel="have" />
      )}
    </DialogShell>
  );
}

function FoundryDecision({ head }: RivalsDecisionProps) {
  const send = (use: boolean) => sendRivals({ type: 'rivalsChoose', playerId: head.playerId, use });
  return (
    <DialogShell
      title="Cannon Foundry"
      footer={
        <>
          <Button onClick={() => send(false)}>Accept the defeat</Button>
          <Button variant="primary" onClick={() => send(true)}>
            Repeat the roll
          </Button>
        </>
      }
    >
      <p className="rv-prompt-text">
        You lost against {nameOf(head.kind === 'set' ? head.cardId ?? '' : '')}. Your Cannon Foundry lets you repeat the die roll once this
        turn — or the ship is lost.
      </p>
    </DialogShell>
  );
}

function BardsDecision({ game, head }: RivalsDecisionProps) {
  const pid = head.playerId;
  const victim = game.rivals.principalities[opponentOf(game, pid)]!;
  const allowed = bardsPickable(game, pid);
  const [chosen, setChosen] = useState<number | null>(null);
  const send = (handIndices: number[]) => sendRivals({ type: 'rivalsChoose', playerId: pid, handIndices });
  return (
    <DialogShell
      title="Island of the Bards"
      footer={
        <>
          <Button onClick={() => send([])}>Take no card</Button>
          <Button variant="primary" disabled={chosen === null} onClick={() => chosen !== null && send([chosen])}>
            Take this card
          </Button>
        </>
      }
    >
      <p className="rv-prompt-text">
        {playerName(game, opponentOf(game, pid))} shows you their hand: draw 1 action card or unit into yours (or none).
      </p>
      <p className="rv-prompt-sub">Only you see these cards.{allowed.length === 0 ? ' None of them is an action card or a unit.' : ''}</p>
      <div className="rv-card-grid">
        {victim.hand.map((ref, i) =>
          allowed.includes(i) ? (
            <RivalsCardFace key={`${ref.cardId}-${i}`} cardId={ref.cardId} set={ref.set} selected={chosen === i} onClick={() => setChosen(i)} />
          ) : (
            <RivalsCardFace key={`${ref.cardId}-${i}`} cardId={ref.cardId} set={ref.set} status="not an action card or unit" compact />
          ),
        )}
      </div>
    </DialogShell>
  );
}

function MerchantsDecision({ game, head }: RivalsDecisionProps) {
  const pid = head.playerId;
  const p = game.rivals.principalities[pid]!;
  const have = rivalsResourcesOf(p);
  const held = RIVALS_RESOURCES.filter((r) => have[r] > 0);
  const [give, setGive] = useState<RivalsResource | null>(held.length > 0 ? [...held].sort((a, b) => have[b] - have[a])[0]! : null);
  const [take, setTake] = useState<RivalsResource[]>([]);
  const others = RIVALS_RESOURCES.filter((r) => r !== give);
  const ok = !!give && take.length === 2 && !take.includes(give);
  return (
    <DialogShell
      title="Island of the Merchants"
      footer={
        <>
          <Button onClick={() => sendRivals({ type: 'rivalsChoose', playerId: pid })}>No trade</Button>
          <Button variant="primary" disabled={!ok} onClick={() => ok && sendRivals({ type: 'rivalsChoose', playerId: pid, params: { give }, resources: take })}>
            Trade 1 for 2
          </Button>
        </>
      }
    >
      <p className="rv-prompt-text">Trade any 1 of your resources for any 2 other resources (a resource with no room is lost).</p>
      <div className="rv-section-field">
        <div className="rv-field-label">You give</div>
        <RivalsResourceChoice
          value={give}
          onChange={(r) => {
            setGive(r);
            setTake((cur) => cur.filter((x) => x !== r));
          }}
          options={RIVALS_RESOURCES}
          disabledReason={(r) => (have[r] > 0 ? null : 'You have none')}
        />
      </div>
      <div className="rv-section-field">
        <div className="rv-field-label">You take 2</div>
        {/* No caps: with room for only 1, the second is simply lost (p. 14). */}
        <RivalsResourcePicker value={take} onChange={setTake} max={2} allowed={others} />
      </div>
    </DialogShell>
  );
}

function ScholarsDecision({ game, head }: RivalsDecisionProps) {
  const pid = head.playerId;
  const stacks = game.rivals.drawStacks.filter((st) => st.cards.length > 0);
  const [stackId, setStackId] = useState<string | null>(null);
  const [looking, setLooking] = useState(false);
  const [chosen, setChosen] = useState<number[]>([]);
  const stack = stacks.find((st) => st.id === stackId);
  const toggle = (i: number) => setChosen((cur) => (cur.includes(i) ? cur.filter((x) => x !== i) : cur.length >= 2 ? [cur[1]!, i] : [...cur, i]));
  const send = (cardIndices: number[]) => sendRivals({ type: 'rivalsChoose', playerId: pid, stackId: stackId ?? undefined, cardIndices });
  return (
    <DialogShell
      title="Island of the Scholars"
      footer={
        looking ? (
          <>
            <Button onClick={() => send([])}>Take nothing</Button>
            <Button variant="primary" disabled={chosen.length === 0} onClick={() => send(chosen)}>
              Take {chosen.length} card{chosen.length === 1 ? '' : 's'}
            </Button>
          </>
        ) : (
          <>
            <Button onClick={() => sendRivals({ type: 'rivalsChoose', playerId: pid })}>Take nothing</Button>
            <Button disabled={!stack} onClick={() => setLooking(true)}>
              Look through ▸
            </Button>
          </>
        )
      }
    >
      <p className="rv-prompt-text">Choose up to 2 cards from any 1 draw stack and draw them into your hand. First choose the stack.</p>
      {!looking ? (
        <OptionList
          options={stacks.map((st) => ({ key: st.id, label: stackLabel(st), sub: `${st.cards.length} cards` }))}
          value={stackId}
          onPick={setStackId}
        />
      ) : (
        <div className="rv-card-grid">
          {stack!.cards.map((cid, i) => (
            <RivalsCardFace key={`${cid}-${i}`} cardId={cid} set={stack!.set} selected={chosen.includes(i)} onClick={() => toggle(i)} />
          ))}
        </div>
      )}
    </DialogShell>
  );
}

function TribeMissionDecision({ game, head }: RivalsDecisionProps) {
  const pid = head.playerId;
  const ship = Number(dataOf(head).ship);
  const x = explorersFor(game, pid)!;
  const cells = missionCells(game, pid, { tribeShip: ship });
  const [cell, setCell] = useState<number | null>(cells.length === 1 ? cells[0]! : null);
  const landingOk = cell !== null && landingStageUsable(game, pid) && missionIssue(game, pid, cell, { tribeShip: ship, landingStage: true }) === null;
  const plainOk = cell !== null && missionIssue(game, pid, cell, { tribeShip: ship }) === null;
  const [landing, setLanding] = useState(false);
  useBoardPick(pid, cells.map(seaKey), cell !== null ? [seaKey(cell)] : [], (k) => setCell(Number(k.split(':')[1])));
  const useLanding = landing ? landingOk : !plainOk && landingOk;
  return (
    <DialogShell
      title="Island of the Forgotten Tribe"
      footer={
        <>
          <Button onClick={() => sendRivals({ type: 'rivalsChoose', playerId: pid })}>No mission</Button>
          <Button
            variant="primary"
            disabled={cell === null || (!plainOk && !landingOk)}
            onClick={() => cell !== null && sendRivals({ type: 'rivalsChoose', playerId: pid, params: { cell, ...(useLanding ? { landingStage: true } : {}) } })}
          >
            Go on the mission
          </Button>
        </>
      }
    >
      <p className="rv-prompt-text">
        Your ship sails home from the Forgotten Tribe and may carry out 1 more mission right away — to the Tribe itself again, or another
        discovered card in range.
      </p>
      <OptionList
        options={cells.map((i) => ({ key: String(i), label: nameOf(x.sea[i]!.cardId), sub: `level ${x.sea[i]!.level} — ${missionWords(x.sea[i]!.cardId)}` }))}
        value={cell === null ? null : String(cell)}
        onPick={(k) => setCell(Number(k))}
      />
      {landingOk && plainOk && (
        <label className="rv-inline-select">
          <input type="checkbox" checked={landing} onChange={(e) => setLanding(e.target.checked)} /> Landing Stage: pay 1 gold instead of 1 resource
        </label>
      )}
    </DialogShell>
  );
}

function MseDecision({ game, head }: RivalsDecisionProps) {
  const pid = head.playerId;
  const max = Number(dataOf(head).max ?? 1);
  const stacks = game.rivals.drawStacks.filter((st) => st.cards.length > 0);
  const [stackId, setStackId] = useState<string | null>(null);
  const [count, setCount] = useState(max);
  const stack = stacks.find((st) => st.id === stackId);
  const n = stack ? Math.min(count, stack.cards.length) : count;
  return (
    <DialogShell
      title="Most Successful Explorer"
      footer={
        <>
          <Button onClick={() => sendRivals({ type: 'rivalsChoose', playerId: pid, option: 0 })}>Draw nothing</Button>
          <Button variant="primary" disabled={!stack} onClick={() => stack && sendRivals({ type: 'rivalsChoose', playerId: pid, stackId: stack.id, option: n })}>
            Draw {n}
          </Button>
        </>
      }
    >
      <p className="rv-prompt-text">
        {max === 2
          ? 'You discovered the most sea cards: draw up to 2 cards from the top of 1 draw stack.'
          : 'A tie: each player may draw 1 card (the player whose turn it is first).'}
      </p>
      <OptionList
        options={stacks.map((st) => ({ key: st.id, label: stackLabel(st), sub: `${st.cards.length} cards (face down)` }))}
        value={stackId}
        onPick={setStackId}
      />
      {max === 2 && (
        <div className="rv-choice-row" role="radiogroup">
          {[1, 2].map((k) => (
            <button key={k} type="button" role="radio" aria-checked={count === k} className={`rv-choice${count === k ? ' is-on' : ''}`} onClick={() => setCount(k)}>
              {k} card{k === 1 ? '' : 's'}
            </button>
          ))}
        </div>
      )}
    </DialogShell>
  );
}

function CartographerViewDecision({ game, head }: RivalsDecisionProps) {
  const pid = head.playerId;
  const x = explorersFor(game, pid)!;
  const down = x.sea.flatMap((c, i) => (!c.faceUp ? [i] : []));
  const [cells, setCells] = useState<number[]>([]);
  const toggle = (i: number) => setCells((cur) => (cur.includes(i) ? cur.filter((c) => c !== i) : cur.length >= 2 ? [cur[1]!, i] : [...cur, i]));
  useBoardPick(pid, down.map(seaKey), cells.map(seaKey), (k) => toggle(Number(k.split(':')[1])));
  return (
    <DialogShell
      title="Cartographer"
      footer={
        <Button variant="primary" onClick={() => sendRivals({ type: 'rivalsChoose', playerId: pid, params: { cells } })}>
          {cells.length === 0 ? 'Look at none (then switch 2)' : `Look at ${cells.length}`}
        </Button>
      }
    >
      <p className="rv-prompt-text">
        Look at up to 2 of your face-down sea cards (only you will see them), then you may switch the positions of any 2 sea cards. If you look
        at none, you must switch 2.
      </p>
      <ul className="rv-option-list">
        {down.map((i) => (
          <li key={i}>
            <button type="button" className={`rv-option${cells.includes(i) ? ' is-on' : ''}`} aria-pressed={cells.includes(i)} onClick={() => toggle(i)}>
              <strong>Sea card {i + 1}</strong>
              <span className="rv-option-sub">{cellDistance(x, i)} sail points from the harbor{x.peeked?.includes(i) ? ` — you looked: ${nameOf(x.sea[i]!.cardId)}` : ''}</span>
            </button>
          </li>
        ))}
      </ul>
    </DialogShell>
  );
}

function CartographerSwapDecision({ game, head }: RivalsDecisionProps) {
  const pid = head.playerId;
  const x = explorersFor(game, pid)!;
  const viewed = (dataOf(head).viewed as number[] | undefined) ?? [];
  const [cells, setCells] = useState<number[]>([]);
  const toggle = (i: number) => setCells((cur) => (cur.includes(i) ? cur.filter((c) => c !== i) : cur.length >= 2 ? [cur[1]!, i] : [...cur, i]));
  useBoardPick(pid, x.sea.map((_, i) => seaKey(i)), cells.map(seaKey), (k) => toggle(Number(k.split(':')[1])));
  const describe = (i: number) => {
    const c = x.sea[i]!;
    if (c.faceUp) return `${nameOf(c.cardId)} (face up, level ${c.level})`;
    return x.peeked?.includes(i) ? `face down — you looked: ${nameOf(c.cardId)}` : 'face down';
  };
  return (
    <DialogShell
      title="Cartographer"
      footer={
        <>
          {viewed.length > 0 && <Button onClick={() => sendRivals({ type: 'rivalsChoose', playerId: pid })}>Don&rsquo;t switch</Button>}
          <Button variant="primary" disabled={cells.length !== 2} onClick={() => sendRivals({ type: 'rivalsChoose', playerId: pid, params: { swap: cells } })}>
            Switch {cells.length}/2
          </Button>
        </>
      }
    >
      {viewed.length > 0 && (
        <div className="rv-card-grid">
          {viewed.map((i) => (
            <div key={i} className="rv-ex-viewed">
              <span className="rv-field-label">Sea card {i + 1} (only you see it)</span>
              <RivalsCardFace cardId={x.sea[i]!.cardId} compact />
            </div>
          ))}
        </div>
      )}
      <p className="rv-prompt-text">
        Switch the positions of any 2 sea cards of yours{viewed.length > 0 ? ' — or leave them' : ' (you looked at none, so you must)'}.
      </p>
      <ul className="rv-option-list">
        {x.sea.map((_, i) => (
          <li key={i}>
            <button type="button" className={`rv-option${cells.includes(i) ? ' is-on' : ''}`} aria-pressed={cells.includes(i)} onClick={() => toggle(i)}>
              <strong>Sea card {i + 1}</strong>
              <span className="rv-option-sub">
                {describe(i)} · {cellDistance(x, i)} sail points away
              </span>
            </button>
          </li>
        ))}
      </ul>
    </DialogShell>
  );
}

export const ERA_OF_EXPLORERS_UI: RivalsSetUi = {
  set: SET,
  principalityExtras: SeaArea,
  actionBarExtras: ExplorerActionBar,
  composerFields: {
    ambassador: AmbassadorFields,
    broadside: BroadsideFields,
    navigator: NavigatorFields,
  },
  abilityFields: {
    shipyard: ShipyardFields,
  },
  decisions: {
    [H('pirate')]: PirateDecision,
    [H('foundry')]: FoundryDecision,
    [H('bards')]: BardsDecision,
    [H('merchants')]: MerchantsDecision,
    [H('scholars')]: ScholarsDecision,
    [H('tribeMission')]: TribeMissionDecision,
    [H('mse')]: MseDecision,
    [H('cartographerView')]: CartographerViewDecision,
    [H('cartographerSwap')]: CartographerSwapDecision,
  },
  decisionSummary: {
    [H('pirate')]: (h) => `facing a pirate (${nameOf(h.kind === 'set' ? h.cardId ?? '' : '')})`,
    [H('foundry')]: () => 'deciding whether to repeat the roll (Cannon Foundry)',
    [H('bards')]: () => "looking at the opponent's hand (Island of the Bards)",
    [H('merchants')]: () => 'trading with the Island of the Merchants',
    [H('scholars')]: () => 'choosing cards from a draw stack (Island of the Scholars)',
    [H('tribeMission')]: () => 'choosing an extra mission (Island of the Forgotten Tribe)',
    [H('mse')]: () => 'drawing cards (Most Successful Explorer)',
    [H('cartographerView')]: () => 'looking at sea cards (Cartographer)',
    [H('cartographerSwap')]: () => 'switching sea cards (Cartographer)',
  },
};
