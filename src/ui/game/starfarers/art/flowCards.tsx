// HUD cards for the Starfarers decisions and side actions, docked over the
// bottom of the board: an encounter card (with the Merchant's gift), the
// other decisions the engine queues (`starfarers.pending`), the 5-6 set-up
// rounds, the friendship card a new trade station takes, supply trades and
// the Travelers' Glorious Donation. Dark glass with light text, like the
// rest of the space HUD. Every button's action is checked with the engine
// first (`isLegal`), and only the deciding seat gets live buttons.

import { useState } from 'react';
import type { Action, GameState, PlayerId, Resource, SfUpgradeKind, StarfarersState } from '@/game/types';
import { sfFriendshipCard } from '@/game/modules/starfarers/catalogue';
import { sfSupplyRate } from '@/game/modules/starfarers/queries';
import { SF_PLANET_PALETTE, SF_RESOURCE_ORDER } from './palette';
import { FameIcon, FriendshipIcon, ShakeBall, SfResourceIcon, ShipIcon, UpgradeIcon } from './icons';
import { isLegal, type SfDecisionPick, type SfDecisionTargets, type SfSetupTargets } from './targets';
import { SF_RESEARCH_CARD_BY_ID } from '@/game/modules/starfarers/neCards';
import { shipLabel } from '@/game/modules/starfarers/neShared';
import { SF_ALIEN_NAMES } from '@/game/modules/starfarers/constants';
import './starfarers.css';

type SfGame = GameState & { starfarers: StarfarersState };
type Send = (a: Action) => void;

const UPGRADE_LABEL: Record<SfUpgradeKind, string> = { booster: 'Booster', cannon: 'Cannon', freightPod: 'Freight pod' };
const resName = (r: Resource) => SF_PLANET_PALETTE[r].label;
const nameOf = (game: GameState, pid: PlayerId | undefined) => game.players.find((p) => p.id === pid)?.name ?? 'A player';

function Card({ title, children, accent }: { title: React.ReactNode; children: React.ReactNode; accent?: boolean }) {
  return (
    <section className={`sf-card${accent ? ' sf-encounter' : ''}`}>
      <header className="sf-card-head">{title}</header>
      {children}
    </section>
  );
}

function Wait({ who }: { who: string }) {
  return <p className="sf-card-wait">{who} is deciding…</p>;
}

// Pick exactly `need` cards (of `only`, if set) from a hand.
function PickCards({
  hand,
  need,
  only,
  confirmLabel,
  onConfirm,
  fromSupply,
}: {
  hand: Record<Resource, number>;
  need: number;
  only?: Resource;
  confirmLabel: string;
  onConfirm: (picked: Partial<Record<Resource, number>>) => void;
  // Taking from the supply: no hand limit per resource.
  fromSupply?: boolean;
}) {
  const [picked, setPicked] = useState<Partial<Record<Resource, number>>>({});
  const total = Object.values(picked).reduce((a, b) => a + (b ?? 0), 0);
  const kinds = only ? [only] : SF_RESOURCE_ORDER;
  return (
    <>
      <div className="sf-pick-row">
        {kinds.map((r) => {
          const n = picked[r] ?? 0;
          const max = fromSupply ? need : hand[r];
          return (
            <span key={r} className="sf-pick-res" title={resName(r)}>
              <SfResourceIcon resource={r} size={18} />
              <button type="button" className="sf-step" disabled={n <= 0} onClick={() => setPicked({ ...picked, [r]: n - 1 })} aria-label={`One less ${resName(r)}`}>
                −
              </button>
              <span className="sf-step-n">{n}</span>
              <button
                type="button"
                className="sf-step"
                disabled={total >= need || n >= max}
                onClick={() => setPicked({ ...picked, [r]: n + 1 })}
                aria-label={`One more ${resName(r)}`}
              >
                +
              </button>
            </span>
          );
        })}
      </div>
      <div className="sf-card-actions">
        <button type="button" className="sf-btn sf-btn-primary" disabled={total !== need} onClick={() => onConfirm(picked)}>
          {confirmLabel} ({total}/{need})
        </button>
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// Encounter card
// ---------------------------------------------------------------------------

export function EncounterPrompt({ game, acting, canAct, send }: { game: SfGame; acting: PlayerId; canAct: boolean; send: Send }) {
  const enc = game.starfarers.pendingEncounter;
  const [giftFor, setGiftFor] = useState<number | null>(null);
  if (!enc) return null;
  const decider = enc.playerId ?? acting;
  const me = game.players.find((p) => p.id === acting);
  const mine = canAct && decider === acting;
  const choose = (idx: number) => {
    const plain: Action = { type: 'sfResolveEncounter', playerId: acting, choiceIndex: idx };
    if (isLegal(game, plain)) send(plain);
    else if (enc.answer === 'number' && idx > 0) setGiftFor(idx);
    else send(plain); // the engine says why not
  };
  return (
    <Card
      accent
      title={
        <>
          <ShakeBall value={0} size={16} />
          <span>Encounter · {enc.title}</span>
        </>
      }
    >
      <p className="sf-card-text">{enc.prompt}</p>
      {!mine ? (
        <Wait who={nameOf(game, decider)} />
      ) : giftFor !== null && me ? (
        <>
          <p className="sf-card-text">Choose the {giftFor} card{giftFor === 1 ? '' : 's'} you give.</p>
          <PickCards
            hand={me.resources}
            need={giftFor}
            confirmLabel="Give"
            onConfirm={(gift) => {
              setGiftFor(null);
              send({ type: 'sfResolveEncounter', playerId: acting, choiceIndex: giftFor, gift });
            }}
          />
          <div className="sf-card-actions">
            <button type="button" className="sf-btn" onClick={() => setGiftFor(null)}>
              Back
            </button>
          </div>
        </>
      ) : (
        <div className="sf-card-actions">
          {enc.options.map((label, i) => (
            <button key={i} type="button" className="sf-btn sf-btn-primary" onClick={() => choose(i)}>
              {label}
            </button>
          ))}
        </div>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Other decisions (`starfarers.pending`)
// ---------------------------------------------------------------------------

export function DecisionPrompt({
  game,
  acting,
  canAct,
  send,
  targets,
  pick,
  onPick,
}: {
  game: SfGame;
  acting: PlayerId;
  canAct: boolean;
  send: Send;
  // New Encounters decisions answered on the map (targets.ts).
  targets?: SfDecisionTargets | null;
  pick?: SfDecisionPick;
  onPick?: (p: SfDecisionPick) => void;
}) {
  const head = game.starfarers.pending?.[0];
  if (!head || head.kind === 'encounter') return null;
  const mine = canAct && head.playerId === acting;
  const me = game.players.find((p) => p.id === acting);
  const decide = (extra: Partial<Extract<Action, { type: 'sfDecide' }>>): Action => ({ type: 'sfDecide', playerId: acting, ...extra });
  const opt = (key: string, label: React.ReactNode, a: Action, primary = true) =>
    isLegal(game, a) ? (
      <button key={key} type="button" className={`sf-btn${primary ? ' sf-btn-primary' : ''}`} onClick={() => send(a)}>
        {label}
      </button>
    ) : null;

  let title = 'A decision';
  let body: React.ReactNode = null;
  switch (head.kind) {
    case 'giveResource':
      title = `Give ${nameOf(game, head.to)} 1 resource`;
      body = (
        <div className="sf-card-actions">
          {SF_RESOURCE_ORDER.map((r) =>
            opt(
              r,
              <>
                <SfResourceIcon resource={r} size={16} /> {resName(r)}
              </>,
              decide({ resource: r }),
            ),
          )}
        </div>
      );
      break;
    case 'takeResources':
      title = head.only ? `Take ${head.count} ${resName(head.only)} from the supply` : `Take ${head.count} resource${head.count === 1 ? '' : 's'} from the supply`;
      body = head.only ? (
        <div className="sf-card-actions">{opt('take', `Take ${head.count} ${resName(head.only)}`, decide({ resources: { [head.only]: head.count } }))}</div>
      ) : me ? (
        <PickCards hand={me.resources} need={head.count} fromSupply confirmLabel="Take" onConfirm={(resources) => send(decide({ resources }))} />
      ) : null;
      break;
    case 'addUpgrade':
    case 'removeUpgrade':
      title = head.kind === 'addUpgrade' ? 'Add an upgrade to your mothership' : 'Remove an upgrade from your mothership';
      body = (
        <div className="sf-card-actions">
          {(['booster', 'cannon', 'freightPod'] as const).map((u) =>
            opt(
              u,
              <>
                <UpgradeIcon kind={u === 'freightPod' ? 'pod' : u} size={16} /> {UPGRADE_LABEL[u]}
              </>,
              decide({ upgrade: u }),
            ),
          )}
        </div>
      );
      break;
    case 'targetedEncounter':
      title = head.black ? 'Targeted Encounter: skip this encounter?' : 'Targeted Encounter: have an encounter anyway?';
      body = (
        <div className="sf-card-actions">
          {opt('yes', head.black ? 'Skip it' : 'Have one', decide({ accept: true }))}
          {opt('no', head.black ? 'Have it' : 'No', decide({ accept: false }), false)}
        </div>
      );
      break;
    case 'donation':
      title = `${nameOf(game, head.from)} asks you for 1 ${resName(head.resource)}`;
      body = (
        <>
          <p className="sf-card-text">The Travelers' Glorious Donation.</p>
          <div className="sf-card-actions">
            {opt('give', `Give 1 ${resName(head.resource)}`, decide({ accept: true }))}
            {opt('no', 'Refuse', decide({ accept: false }), false)}
          </div>
        </>
      );
      break;
  }
  const sf = game.starfarers;
  const amoebaButtons = () =>
    targets && targets.amoebas.length > 1 ? (
      <div className="sf-card-actions">
        {targets.amoebas.map((a) => (
          <button
            key={a}
            type="button"
            className={`sf-res-btn${targets.amoeba === a ? ' is-on' : ''}`}
            onClick={() => onPick?.({ ...pick, amoeba: a })}
          >
            <span className="sf-swatch" style={{ background: a === 'pink' ? '#ff6fc8' : '#7cf07a' }} aria-hidden />
            {a === 'pink' ? 'Pink amoeba' : 'Green amoeba'}
          </button>
        ))}
      </div>
    ) : null;
  switch (head.kind) {
    case 'neFreeShip': {
      const ship = shipLabel(sf, head.shipKind);
      title = `Build a ${ship} for free`;
      body = (
        <>
          <p className="sf-card-text">Pick one of your glowing spaceport sites for it.</p>
          {head.optional && <div className="sf-card-actions">{opt('no', 'No, thanks', decide({ accept: false }), false)}</div>}
        </>
      );
      break;
    }
    case 'neJump': {
      const ship = shipLabel(sf, head.shipKind);
      title = `Space jump with your ${ship}`;
      body = (
        <>
          {targets && targets.ships.length > 1 && (
            <div className="sf-card-actions">
              {targets.ships.map((sh, i) => (
                <button
                  key={sh.id}
                  type="button"
                  className={`sf-res-btn${targets.ship?.id === sh.id ? ' is-on' : ''}`}
                  onClick={() => onPick?.({ ...pick, shipId: sh.id })}
                >
                  {me && <ShipIcon kind={sh.kind} color={me.color} size={20} />} {ship} {i + 1}
                </button>
              ))}
            </div>
          )}
          <p className="sf-card-text">{targets?.ship ? 'Pick any glowing intersection to jump to.' : 'Pick the ship to jump with.'}</p>
          <div className="sf-card-actions">{opt('no', 'No jump', decide({ accept: false }), false)}</div>
        </>
      );
      break;
    }
    case 'hogPodAtColony':
      title = 'Place an escape pod next to one of your colonies';
      body = <p className="sf-card-text">Pick one of your glowing colonies: only your corvette may pick the pod up there.</p>;
      break;
    case 'amoebaMove':
      title = `Move an amoeba ${head.min}-${head.max} intersections`;
      body = (
        <>
          {amoebaButtons()}
          <p className="sf-card-text">{targets?.amoeba ? `Pick a glowing intersection for the ${targets.amoeba} amoeba.` : 'Pick the amoeba to move.'}</p>
          <div className="sf-card-actions">{opt('no', "Don't move one", decide({ accept: false }), false)}</div>
        </>
      );
      break;
    case 'amoebaToYou':
      title = 'An amoeba moves next to your pieces';
      body = (
        <>
          {amoebaButtons()}
          <p className="sf-card-text">
            {targets?.amoeba
              ? `Pick a glowing intersection for the ${targets.amoeba} amoeba, next to one of your colonies, spaceports or colony ships.`
              : 'Pick the amoeba that moves.'}
          </p>
        </>
      );
      break;
    case 'amoebaResearch':
      title = head.keep ? 'Take the items of a research card' : 'Your drone ship was destroyed: take a research card';
      body = (
        <div className="sf-friend-cards">
          {(sf.amoebas?.researchFaceUp ?? []).map((id) => {
            const c = SF_RESEARCH_CARD_BY_ID[id];
            const a = decide({ cardId: id });
            return (
              <button key={id} type="button" className="sf-friend-card" disabled={!isLegal(game, a)} onClick={() => send(a)}>
                <span className="sf-friend-name">
                  {'★'.repeat(c?.stars ?? 1)} Research card
                </span>
                <span className="sf-research-items">
                  {(c?.upgrades ?? []).map((u, i) => (
                    <UpgradeIcon key={i} kind={u === 'freightPod' ? 'pod' : u} size={16} />
                  ))}
                  {c?.fame ? (
                    <span className="sf-stat">
                      <FameIcon size={15} /> {c.fame}
                    </span>
                  ) : null}
                </span>
                {c?.text && <span className="sf-friend-text">{c.text}</span>}
              </button>
            );
          })}
        </div>
      );
      break;
    case 'neInfrastructure': {
      const hand = me?.resources;
      const cards = hand ? Object.values(hand).reduce((a, b) => a + b, 0) : 0;
      title = 'Failing infrastructure';
      body = (
        <>
          <p className="sf-card-text">{cards > 0 ? 'Discard 1 resource card.' : 'You have no cards: remove 1 upgrade from your mothership.'}</p>
          <div className="sf-card-actions">
            {cards > 0
              ? SF_RESOURCE_ORDER.map((r) =>
                  opt(
                    r,
                    <>
                      <SfResourceIcon resource={r} size={16} /> {resName(r)}
                    </>,
                    decide({ resource: r }),
                  ),
                )
              : (['booster', 'cannon', 'freightPod'] as const).map((u) =>
                  opt(
                    u,
                    <>
                      <UpgradeIcon kind={u === 'freightPod' ? 'pod' : u} size={16} /> {UPGRADE_LABEL[u]}
                    </>,
                    decide({ upgrade: u }),
                  ),
                )}
          </div>
        </>
      );
      break;
    }
    case 'neReturnFriendship': {
      const own = (sf.motherships[acting]?.friendshipCards ?? []).filter((c) => sfFriendshipCard(c)?.alien === head.alien);
      title = `Return a friendship card to ${SF_ALIEN_NAMES[head.alien] ?? head.alien}`;
      body = (
        <div className="sf-friend-cards">
          {own.map((id) => {
            const c = sfFriendshipCard(id);
            const a = decide({ cardId: id });
            return (
              <button key={id} type="button" className="sf-friend-card" disabled={!isLegal(game, a)} onClick={() => send(a)}>
                <span className="sf-friend-name">{c?.name ?? id}</span>
                {c?.text && <span className="sf-friend-text">{c.text}</span>}
              </button>
            );
          })}
        </div>
      );
      break;
    }
    case 'lpUpgradeOrFame':
      title = 'Fewest research points: an upgrade or a fame medal piece';
      body = (
        <div className="sf-card-actions">
          {(['booster', 'cannon', 'freightPod'] as const).map((u) =>
            opt(
              u,
              <>
                <UpgradeIcon kind={u === 'freightPod' ? 'pod' : u} size={16} /> {UPGRADE_LABEL[u]}
              </>,
              decide({ upgrade: u }),
            ),
          )}
          {opt(
            'fame',
            <>
              <FameIcon size={15} /> 1 fame medal piece
            </>,
            decide({ accept: false }),
            false,
          )}
        </div>
      );
      break;
  }
  return <Card title={title}>{mine ? body : <Wait who={nameOf(game, head.playerId)} />}</Card>;
}

// ---------------------------------------------------------------------------
// 5-6 player set-up
// ---------------------------------------------------------------------------

const SETUP_TEXT: Record<number, string> = {
  1: 'Place a colony on a glowing colony site of the Catanian Colonies.',
  2: 'Place your second colony on a glowing colony site.',
  3: 'Turn one of your colonies into a spaceport, then put a ship on one of its spaceport sites.',
  4: 'Take one of the upgrades laid out.',
};

export function SetupPrompt({
  game,
  acting,
  canAct,
  targets,
  hasSpaceport,
  hasShipSpot,
  onBack,
  send,
}: {
  game: SfGame;
  acting: PlayerId;
  canAct: boolean;
  targets: SfSetupTargets;
  hasSpaceport: boolean;
  hasShipSpot: boolean;
  onBack: () => void;
  send: Send;
}) {
  const me = game.players.find((p) => p.id === acting);
  const round = targets.round;
  const step =
    round === 3 ? (!hasSpaceport ? 'Pick the colony that becomes your spaceport.' : !hasShipSpot ? 'Pick a glowing spaceport site for your ship.' : 'Which ship?') : SETUP_TEXT[round] ?? '';
  return (
    <Card title={`Set-up · round ${round} of 4`}>
      {!canAct ? (
        <Wait who={nameOf(game, acting)} />
      ) : (
        <>
          <p className="sf-card-text">{round === 3 ? `${SETUP_TEXT[3]} ${step}` : step}</p>
          <div className="sf-card-actions">
            {targets.kinds.map((k) => (
              <button key={k.kind} type="button" className="sf-btn sf-btn-primary" onClick={() => send(k.action)}>
                {me && <ShipIcon kind={k.kind} color={me.color} size={22} />} {k.kind === 'colony' ? 'Colony ship' : 'Trade ship'}
              </button>
            ))}
            {targets.upgrades.map((u) => (
              <button key={u.kind} type="button" className="sf-btn sf-btn-primary" onClick={() => send(u.action)}>
                <UpgradeIcon kind={u.kind === 'freightPod' ? 'pod' : u.kind} size={16} /> {UPGRADE_LABEL[u.kind]}
              </button>
            ))}
            {round === 3 && hasSpaceport && (
              <button type="button" className="sf-btn" onClick={onBack}>
                Start over
              </button>
            )}
          </div>
        </>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------------------
// The friendship card a new trade station takes
// ---------------------------------------------------------------------------

export function FriendshipPicker({
  game,
  outpostId,
  onPick,
  onCancel,
}: {
  game: SfGame;
  outpostId: string;
  onPick: (cardId: string | undefined) => void;
  onCancel: () => void;
}) {
  const out = game.starfarers.outposts.find((o) => o.id === outpostId);
  if (!out) return null;
  return (
    <Card
      title={
        <>
          <FriendshipIcon size={16} /> {out.name}: choose a friendship card
        </>
      }
    >
      <div className="sf-friend-cards">
        {out.cardsLeft.map((id) => {
          const c = sfFriendshipCard(id);
          return (
            <button key={id} type="button" className="sf-friend-card" onClick={() => onPick(id)}>
              <span className="sf-friend-name">{c?.name ?? id}</span>
              {c?.text && <span className="sf-friend-text">{c.text}</span>}
            </button>
          );
        })}
        {out.cardsLeft.length === 0 && (
          <button type="button" className="sf-btn sf-btn-primary" onClick={() => onPick(undefined)}>
            Build the trade station
          </button>
        )}
      </div>
      <div className="sf-card-actions">
        <button type="button" className="sf-btn" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Supply trade (3:1, Goods 2:1, friendship cards 2:1)
// ---------------------------------------------------------------------------

export function SupplyTradeCard({ game, acting, send, onClose }: { game: SfGame; acting: PlayerId; send: Send; onClose: () => void }) {
  const [give, setGive] = useState<Resource | null>(null);
  const [get, setGet] = useState<Resource | null>(null);
  const [count, setCount] = useState(1);
  const me = game.players.find((p) => p.id === acting);
  if (!me) return null;
  const rate = (r: Resource) => sfSupplyRate(game.starfarers, acting, r);
  const max = give ? Math.floor(me.resources[give] / rate(give)) : 0;
  const action: Action | null = give && get ? { type: 'bankTrade', playerId: acting, give, receive: get, count } : null;
  const ok = action ? isLegal(game, action) : false;
  return (
    <Card title="Trade with the supply">
      <p className="sf-card-text">Give</p>
      <div className="sf-pick-row">
        {SF_RESOURCE_ORDER.map((r) => (
          <button
            key={r}
            type="button"
            className={`sf-res-btn${give === r ? ' is-on' : ''}`}
            disabled={me.resources[r] < rate(r)}
            onClick={() => {
              setGive(r);
              setCount(1);
              if (get === r) setGet(null);
            }}
            title={`${resName(r)}: ${rate(r)} for 1`}
          >
            <SfResourceIcon resource={r} size={18} />
            <span>{rate(r)}:1</span>
          </button>
        ))}
      </div>
      <p className="sf-card-text">Receive</p>
      <div className="sf-pick-row">
        {SF_RESOURCE_ORDER.map((r) => (
          <button key={r} type="button" className={`sf-res-btn${get === r ? ' is-on' : ''}`} disabled={r === give} onClick={() => setGet(r)} title={resName(r)}>
            <SfResourceIcon resource={r} size={18} />
            <span>{resName(r)}</span>
          </button>
        ))}
      </div>
      <div className="sf-card-actions">
        <span className="sf-pick-res">
          <button type="button" className="sf-step" disabled={count <= 1} onClick={() => setCount(count - 1)} aria-label="Fewer">
            −
          </button>
          <span className="sf-step-n">×{count}</span>
          <button type="button" className="sf-step" disabled={count >= max} onClick={() => setCount(count + 1)} aria-label="More">
            +
          </button>
        </span>
        <button type="button" className="sf-btn sf-btn-primary" disabled={!ok} onClick={() => action && send(action)}>
          {give && get ? `Give ${rate(give) * count} ${resName(give)} for ${count} ${resName(get)}` : 'Trade'}
        </button>
        <button type="button" className="sf-btn" onClick={onClose}>
          Close
        </button>
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// The Travelers' Glorious Donation: ask another player for 1 resource
// ---------------------------------------------------------------------------

export function DonationCard({ game, acting, send, onClose }: { game: SfGame; acting: PlayerId; send: Send; onClose: () => void }) {
  const [target, setTarget] = useState<PlayerId | null>(null);
  const others = game.players.filter((p) => p.id !== acting);
  return (
    <Card title="Glorious Donation: ask for 1 resource">
      <div className="sf-pick-row">
        {others.map((p) => (
          <button key={p.id} type="button" className={`sf-res-btn${target === p.id ? ' is-on' : ''}`} onClick={() => setTarget(p.id)}>
            <span className="sf-swatch" style={{ background: `var(--player-${p.color})` }} aria-hidden />
            <span>{p.name}</span>
          </button>
        ))}
      </div>
      <div className="sf-card-actions">
        {target &&
          SF_RESOURCE_ORDER.map((r) => {
            const a: Action = { type: 'sfTravelers', playerId: acting, card: 'donation', target, resource: r };
            return (
              <button key={r} type="button" className="sf-btn sf-btn-primary" disabled={!isLegal(game, a)} onClick={() => send(a)}>
                <SfResourceIcon resource={r} size={16} /> {resName(r)}
              </button>
            );
          })}
        <button type="button" className="sf-btn" onClick={onClose}>
          Close
        </button>
      </div>
    </Card>
  );
}
