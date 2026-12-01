import { RIVALS_THEME_GAMES, type RivalsThemeSetId } from '@/game/modules/rivals/meta';
import { useState } from 'react';
import type { PlayerId, RivalsLocation, RivalsPending, RivalsResource, RivalsThemeSet } from '@/game/types';
import { RIVALS_RESOURCES } from '@/game/types';
import { RIVALS_CARDS } from '@/game/modules/rivals/catalogue';
import { RIVALS_SET_DATA } from '@/game/modules/rivals/sets/registry';
import { cardAtLocation, rivalsResourcesOf, type RivalsGame } from '@/game/modules/rivals/state';
import { uiDecision } from './sets';
import { DialogShell } from '@/ui/shared/DialogShell';
import { Button } from '@/ui/shared/Button';
import { sendRivals, useBoardPick } from './rivalsUi';
import {
  buildingSites,
  cardNameAt,
  locKey,
  matchingStacks,
  parseLocKey,
  regionKey,
  roomOf,
  siteLabel,
} from './rivalsRules';
import { RivalsCardBack, RivalsCardFace, RivalsResourcePicker, RvRes } from './RivalsCard';
import {
  RV_REGION_NAME,
  eventCardName,
  loseReasonName,
  loseReasonText,
  resourceReasonText,
  rvCardOrEventName,
  stackLabel,
} from './rivalsLabels';

// The prompt for the decision at the head of `rivals.pending`, shown only on
// the device of the player who owes it.

function nameOf(game: RivalsGame, pid: PlayerId): string {
  return game.players.find((p) => p.id === pid)?.name ?? pid;
}

export function RivalsDecisionPanel({ game, head }: { game: RivalsGame; head: RivalsPending }) {
  switch (head.kind) {
    case 'resources':
      return <ResourcesDecision game={game} head={head} />;
    case 'loseCard':
      return <LoseCardDecision game={game} head={head} />;
    case 'feudSelect':
      return <FeudSelectDecision game={game} head={head} />;
    case 'handPick':
      return <HandPickDecision game={game} head={head} />;
    case 'sebastian':
      return <SebastianDecision head={head} />;
    case 'startingHand':
      return <StartingHandDecision game={game} head={head} />;
    case 'arrangeRegions':
      return <ArrangeRegionsDecision game={game} head={head} />;
    case 'placeRegions':
      return <PlaceRegionsDecision game={game} head={head} />;
    case 'duelSet':
      return <DuelSetDecision game={game} head={head} />;
    default: {
      // A Theme Set's own decision: its prompt from the UI registry (./sets).
      const Prompt = uiDecision(head);
      if (Prompt) return <Prompt game={game} head={head} />;
      return (
        <DialogShell title={head.kind === 'set' ? rvCardOrEventName(head.cardId) : 'Decision'}>
          <p className="rv-prompt-text">This decision has no prompt yet.</p>
        </DialogShell>
      );
    }
  }
}

// The Duel of the Princes: choose a Theme Set (the third is drawn by lot).
function DuelSetDecision({ game, head }: { game: RivalsGame; head: Extract<RivalsPending, { kind: 'duelSet' }> }) {
  const [set, setSet] = useState<RivalsThemeSet | null>(null);
  const chosen = game.rivals.themeSets ?? [];
  return (
    <DialogShell
      title="The Duel of the Princes"
      footer={
        <Button variant="primary" disabled={!set} onClick={() => set && sendRivals({ type: 'rivalsChoose', playerId: head.playerId, set })}>
          {set ? `Choose ${RIVALS_SET_DATA[set].fullName}` : 'Choose a Theme Set'}
        </Button>
      }
    >
      <p className="rv-prompt-text">
        Choose 1 Theme Set for this Duel{chosen.length > 0 ? ` (your opponent chose ${chosen.map((c) => RIVALS_SET_DATA[c].fullName).join(', ')})` : ' — your opponent chooses another'};
        the third is drawn by lot from the rest. Their cards without a half moon join the Basic Set&rsquo;s.
      </p>
      <ul className="rv-option-list">
        {head.options.map((id) => (
          <li key={id}>
            <button type="button" className={`rv-option${set === id ? ' is-on' : ''}`} aria-pressed={set === id} onClick={() => setSet(id)}>
              <strong>{RIVALS_SET_DATA[id].fullName}</strong>
              <span className="rv-option-sub">{RIVALS_THEME_GAMES[id as RivalsThemeSetId].description}</span>
            </button>
          </li>
        ))}
      </ul>
    </DialogShell>
  );
}

// A new settlement's 2 regions are face up in their column: keep them as
// drawn, or swap which one is above and which below.
function PlaceRegionsDecision({ game, head }: { game: RivalsGame; head: Extract<RivalsPending, { kind: 'placeRegions' }> }) {
  const p = game.rivals.principalities[head.playerId]!;
  const top = p.topRegions[head.regionIndex];
  const bottom = p.bottomRegions[head.regionIndex];
  // Mark the two cells on the board (nothing to click there).
  useBoardPick(head.playerId, [], [regionKey('top', head.regionIndex), regionKey('bottom', head.regionIndex)], () => {});
  const tile = (r: typeof top, where: string) =>
    r ? (
      <div className="rv-place-region">
        <span className="rv-field-label">{where}</span>
        <span className={`rv-region rv-region-${r.resource} rv-region-mini`}>
          <span className="rv-region-die">{r.die}</span>
          <span className="rv-region-name">{RV_REGION_NAME[r.resource]}</span>
        </span>
      </div>
    ) : null;
  return (
    <DialogShell
      title="Place your new regions"
      footer={
        <>
          <Button onClick={() => sendRivals({ type: 'rivalsChoose', playerId: head.playerId, use: true })}>⇅ Swap them</Button>
          <Button variant="primary" onClick={() => sendRivals({ type: 'rivalsChoose', playerId: head.playerId, use: false })}>
            Keep
          </Button>
        </>
      }
    >
      <p className="rv-prompt-text">
        Your new settlement brings these 2 regions (empty). Keep them as they are, or swap which one goes above and
        which below — that decides which building sites border them.
      </p>
      <div className="rv-choice-row">
        {tile(top, 'Above')}
        {tile(bottom, 'Below')}
      </div>
    </DialogShell>
  );
}

// ---------------------------------------------------------------------------

function ResourcesDecision({ game, head }: { game: RivalsGame; head: Extract<RivalsPending, { kind: 'resources' }> }) {
  const [picks, setPicks] = useState<RivalsResource[]>([]);
  const me = game.rivals.principalities[head.playerId]!;
  const room = roomOf(me);
  const theirs = head.fromPlayer ? rivalsResourcesOf(game.rivals.principalities[head.fromPlayer]!) : null;
  const types = head.allowed ?? RIVALS_RESOURCES;
  const caps = Object.fromEntries(
    types.map((r) => [r, theirs ? Math.min(theirs[r], room[r]) : room[r]]),
  ) as Partial<Record<RivalsResource, number>>;
  const reason = resourceReasonText(head);
  const range = head.min === head.count ? `${head.count}` : `${head.min}–${head.count}`;
  const ok = picks.length >= head.min && picks.length <= head.count;
  // (Room can run out before the decision comes up — e.g. an event filled the
  // regions: nothing can be stored, so it's simply lost.)
  const noRoom = !head.fromPlayer && types.every((r) => (caps[r] ?? 0) === 0);
  const gold = rivalsResourcesOf(me).gold;
  const send = (resources: RivalsResource[]) =>
    sendRivals({ type: 'rivalsChoose', playerId: head.playerId, resources });
  return (
    <DialogShell
      title={reason.title}
      footer={
        <>
          {(head.min === 0 || noRoom) && (
            <Button
              onClick={() => send(head.min > 0 ? Array<RivalsResource>(head.min).fill(types[0]!) : [])}
              title={head.min > 0 ? 'None of your regions has room left: the resource is lost' : 'Take nothing'}
            >
              Take nothing
            </Button>
          )}
          <Button variant="primary" disabled={!ok || picks.length === 0} onClick={() => send(picks)}>
            {head.goldEach ? `Pay ${picks.length} gold, take ${picks.length}` : `Take ${picks.length || ''}`.trim()}
          </Button>
        </>
      }
    >
      <p className="rv-prompt-text">{reason.text}</p>
      <p className="rv-prompt-sub">
        Choose {range} resource{head.count === 1 ? '' : 's'}
        {head.fromPlayer ? ` from ${nameOf(game, head.fromPlayer)}'s regions` : ''}
        {head.goldEach ? ` — 1 gold each (you have ${gold})` : ''}. A resource only counts if one of your regions has
        room for it.
      </p>
      <RivalsResourcePicker
        value={picks}
        onChange={setPicks}
        max={head.count}
        allowed={types}
        caps={caps}
        capLabel={theirs ? 'can take' : 'room'}
      />
    </DialogShell>
  );
}

// ---------------------------------------------------------------------------

function SiteList({
  game,
  owner,
  sites,
  selected,
  onToggle,
}: {
  game: RivalsGame;
  owner: PlayerId;
  sites: RivalsLocation[];
  selected: string[];
  onToggle: (key: string) => void;
}) {
  const p = game.rivals.principalities[owner]!;
  return (
    <ul className="rv-option-list">
      {sites.map((s) => {
        const k = locKey(s);
        const def = RIVALS_CARDS[cardAtLocation(p, s)?.cardId ?? ''];
        return (
          <li key={k}>
            <button
              type="button"
              className={`rv-option${selected.includes(k) ? ' is-on' : ''}`}
              aria-pressed={selected.includes(k)}
              onClick={() => onToggle(k)}
              title={def?.text}
            >
              <strong>{def?.name ?? 'card'}</strong>
              <span className="rv-option-sub">{siteLabel(p, s)}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function LoseCardDecision({ game, head }: { game: RivalsGame; head: Extract<RivalsPending, { kind: 'loseCard' }> }) {
  const [chosen, setChosen] = useState<string | null>(null);
  const keys = head.options.map(locKey);
  useBoardPick(head.playerId, keys, chosen ? [chosen] : [], (k) => setChosen(k));
  const p = game.rivals.principalities[head.playerId]!;
  const gold = rivalsResourcesOf(p).gold;
  return (
    <DialogShell
      title={loseReasonName(head)}
      footer={
        <>
          {head.payGold !== undefined && (
            <Button
              onClick={() => sendRivals({ type: 'rivalsChoose', playerId: head.playerId, payGold: true })}
              title={`You have ${gold} gold`}
            >
              Pay {head.payGold} gold
            </Button>
          )}
          <Button
            variant="primary"
            disabled={!chosen}
            onClick={() =>
              chosen && sendRivals({ type: 'rivalsChoose', playerId: head.playerId, site: parseLocKey(chosen) })
            }
          >
            {chosen ? `Give up ${cardNameAt(p, parseLocKey(chosen))}` : 'Pick a card'}
          </Button>
        </>
      }
    >
      <p className="rv-prompt-text">{loseReasonText(head)}</p>
      <SiteList game={game} owner={head.playerId} sites={head.options} selected={chosen ? [chosen] : []} onToggle={setChosen} />
    </DialogShell>
  );
}

function FeudSelectDecision({ game, head }: { game: RivalsGame; head: Extract<RivalsPending, { kind: 'feudSelect' }> }) {
  const victim = game.rivals.principalities[head.victimId]!;
  const all = buildingSites(victim);
  const want = Math.min(3, all.length);
  const [chosen, setChosen] = useState<string[]>([]);
  const toggle = (k: string) =>
    setChosen((cur) => (cur.includes(k) ? cur.filter((x) => x !== k) : cur.length >= want ? cur : [...cur, k]));
  useBoardPick(head.victimId, all.map(locKey), chosen, toggle);
  return (
    <DialogShell
      title="Feud"
      footer={
        <Button
          variant="primary"
          disabled={chosen.length !== want}
          onClick={() =>
            sendRivals({ type: 'rivalsChoose', playerId: head.playerId, sites: chosen.map(parseLocKey) })
          }
        >
          Name {chosen.length}/{want}
        </Button>
      }
    >
      <p className="rv-prompt-text">
        Feud: you hold the Strength Advantage. Name {want} of {nameOf(game, head.victimId)}&rsquo;s buildings —{' '}
        {nameOf(game, head.victimId)} then gives up one of them (under a draw stack).
      </p>
      <SiteList game={game} owner={head.victimId} sites={all} selected={chosen} onToggle={toggle} />
    </DialogShell>
  );
}

// ---------------------------------------------------------------------------

function HandPickDecision({ game, head }: { game: RivalsGame; head: Extract<RivalsPending, { kind: 'handPick' }> }) {
  const victim = game.rivals.principalities[head.victimId]!;
  const traitor = head.reason === 'traitor';
  const want = traitor ? 1 : Math.min(2, victim.hand.length);
  const [chosen, setChosen] = useState<number[]>([]);
  const [stacks, setStacks] = useState<Record<number, string>>({});
  const toggle = (i: number) =>
    setChosen((cur) =>
      cur.includes(i) ? cur.filter((x) => x !== i) : traitor ? [i] : cur.length >= want ? cur : [...cur, i],
    );
  const who = nameOf(game, head.victimId);
  const ready = traitor ? true : chosen.length === want && chosen.every((i) => !!stacks[i]);
  const send = () =>
    sendRivals(
      traitor
        ? { type: 'rivalsChoose', playerId: head.playerId, handIndices: chosen }
        : {
            type: 'rivalsChoose',
            playerId: head.playerId,
            handIndices: chosen,
            stackIds: chosen.map((i) => stacks[i]!),
          },
    );
  return (
    <DialogShell
      title={traitor ? 'Traitor' : 'Fraternal Feuds'}
      footer={
        traitor ? (
          <>
            <Button onClick={() => sendRivals({ type: 'rivalsChoose', playerId: head.playerId, handIndices: [] })}>
              Take no card
            </Button>
            <Button variant="primary" disabled={chosen.length !== 1} onClick={send}>
              Take this card
            </Button>
          </>
        ) : (
          <Button variant="primary" disabled={!ready} onClick={send}>
            Put {want === 1 ? 'it' : `these ${want}`} under the stacks
          </Button>
        )
      }
    >
      <p className="rv-prompt-text">
        {traitor
          ? `Your Traitor got through: look at ${who}'s hand and take 1 card into yours (or none).`
          : `Fraternal Feuds: look at ${who}'s hand and pick ${want} card${want === 1 ? '' : 's'}. Each goes under a draw stack with the same back.`}
      </p>
      <p className="rv-prompt-sub">Only you see these cards.</p>
      <div className="rv-card-grid">
        {victim.hand.map((ref, i) => {
          const on = chosen.includes(i);
          return (
            <RivalsCardFace key={`${ref.cardId}-${i}`} cardId={ref.cardId} set={ref.set} selected={on} onClick={() => toggle(i)}>
              {!traitor && on && (
                <label className="rv-inline-select">
                  Under
                  <select
                    value={stacks[i] ?? ''}
                    onChange={(e) => setStacks((cur) => ({ ...cur, [i]: e.target.value }))}
                  >
                    <option value="" disabled>
                      a draw stack…
                    </option>
                    {matchingStacks(game, ref.set).map((st) => (
                      <option key={st.id} value={st.id}>
                        {stackLabel(st)} ({st.cards.length})
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </RivalsCardFace>
          );
        })}
      </div>
    </DialogShell>
  );
}

function SebastianDecision({ head }: { head: Extract<RivalsPending, { kind: 'sebastian' }> }) {
  const ev = eventCardName(head.event);
  return (
    <DialogShell
      title={`${ev} — Sebastian`}
      footer={
        <>
          <Button onClick={() => sendRivals({ type: 'rivalsChoose', playerId: head.playerId, use: false })}>
            Keep Sebastian
          </Button>
          <Button variant="primary" onClick={() => sendRivals({ type: 'rivalsChoose', playerId: head.playerId, use: true })}>
            Play Sebastian
          </Button>
        </>
      }
    >
      <p className="rv-prompt-text">
        The event <strong>{ev}</strong> was revealed. Play Sebastian the Itinerant Preacher from your hand so it
        doesn&rsquo;t apply to you? (He goes to the discard pile.)
      </p>
    </DialogShell>
  );
}

// ---------------------------------------------------------------------------
// Theme Games set-up

function StartingHandDecision({ game, head }: { game: RivalsGame; head: Extract<RivalsPending, { kind: 'startingHand' }> }) {
  const basics = game.rivals.drawStacks.filter((st) => st.set === 'basic' && st.cards.length > 0);
  const [stackId, setStackId] = useState<string>(basics[0]?.id ?? '');
  const [chosen, setChosen] = useState<number[]>([]);
  const stack = basics.find((st) => st.id === stackId) ?? basics[0];
  if (!stack) return null;
  const want = Math.min(3, stack.cards.length);
  const toggle = (i: number) =>
    setChosen((cur) => (cur.includes(i) ? cur.filter((x) => x !== i) : cur.length >= want ? cur : [...cur, i]));
  return (
    <DialogShell
      title="Choose your starting cards"
      footer={
        <Button
          variant="primary"
          disabled={chosen.length !== want}
          onClick={() =>
            sendRivals({
              type: 'rivalsChoose',
              playerId: head.playerId,
              stackId: stack.id,
              cardIndices: [...chosen].sort((a, b) => a - b),
            })
          }
        >
          Take {chosen.length}/{want} from {stackLabel(stack)}
        </Button>
      }
    >
      <p className="rv-prompt-text">
        Look through the Basic Set draw stacks and take 3 cards from one of them as your starting hand (the stack
        keeps its order).
      </p>
      <div className="rv-choice-row rv-tabs" role="tablist">
        {basics.map((st) => (
          <button
            key={st.id}
            type="button"
            role="tab"
            aria-selected={st.id === stack.id}
            className={`rv-choice${st.id === stack.id ? ' is-on' : ''}`}
            onClick={() => {
              setStackId(st.id);
              setChosen([]);
            }}
          >
            <RivalsCardBack set={st.set} /> {stackLabel(st)} · {st.cards.length}
          </button>
        ))}
      </div>
      <p className="rv-prompt-sub">{stackLabel(stack)}, from top to bottom — pick {want}.</p>
      <div className="rv-card-grid">
        {stack.cards.map((cid, i) => (
          <RivalsCardFace
            key={`${stack.id}-${cid}-${i}`}
            cardId={cid}
            set="basic"
            selected={chosen.includes(i)}
            onClick={() => toggle(i)}
            status={`#${i + 1} in the stack`}
          />
        ))}
      </div>
    </DialogShell>
  );
}

function ArrangeRegionsDecision({ game, head }: { game: RivalsGame; head: Extract<RivalsPending, { kind: 'arrangeRegions' }> }) {
  const p = game.rivals.principalities[head.playerId]!;
  const all = [...p.topRegions, ...p.bottomRegions];
  const startTop = p.topRegions.map((r) => r.id);
  const startBottom = p.bottomRegions.map((r) => r.id);
  const [top, setTop] = useState<string[]>(startTop);
  const [bottom, setBottom] = useState<string[]>(startBottom);
  const [sel, setSel] = useState<string | null>(null);
  const changed = top.join() !== startTop.join() || bottom.join() !== startBottom.join();
  const click = (id: string) => {
    if (!sel) return setSel(id);
    if (sel === id) return setSel(null);
    const swap = (list: string[]) => list.map((x) => (x === sel ? id : x === id ? sel : x));
    setTop(swap(top));
    setBottom(swap(bottom));
    setSel(null);
  };
  const cell = (id: string) => {
    const r = all.find((x) => x.id === id)!;
    return (
      <button
        key={id}
        type="button"
        className={`rv-region rv-region-${r.resource} rv-region-mini${sel === id ? ' is-picked' : ' is-pickable'}`}
        aria-pressed={sel === id}
        aria-label={`${RV_REGION_NAME[r.resource]} ${r.die}`}
        onClick={() => click(id)}
      >
        <span className="rv-region-die">{r.die}</span>
        <span className="rv-region-name">{RV_REGION_NAME[r.resource]}</span>
        <span className="rv-region-stock">
          {r.stored > 0 ? <RvRes resource={r.resource} count={r.stored} /> : <span className="rv-muted">empty</span>}
        </span>
      </button>
    );
  };
  return (
    <DialogShell
      title="Arrange your regions"
      footer={
        <>
          {changed && (
            <Button
              onClick={() => {
                setTop(startTop);
                setBottom(startBottom);
                setSel(null);
              }}
            >
              Reset
            </Button>
          )}
          <Button
            variant="primary"
            onClick={() =>
              sendRivals(
                changed
                  ? { type: 'rivalsChoose', playerId: head.playerId, top, bottom }
                  : { type: 'rivalsChoose', playerId: head.playerId },
              )
            }
          >
            {changed ? 'Use this arrangement' : 'Keep as dealt'}
          </Button>
        </>
      }
    >
      <p className="rv-prompt-text">
        You may rearrange your 6 regions (their resources move with them). Click two regions to swap them — across
        the rows too. The outer regions are where new settlements will join your principality.
      </p>
      <div className="rv-arrange" aria-label="Your regions">
        {top.map((id, i) => (
          <span key={id} style={{ gridColumn: 2 * i + 1, gridRow: 1 }}>
            {cell(id)}
          </span>
        ))}
        {[0, 1].map((i) => (
          <span key={`node-${i}`} className="rv-arrange-node" style={{ gridColumn: 2 * i + 2, gridRow: 2 }} aria-hidden>
            🏠
          </span>
        ))}
        <span className="rv-arrange-road" style={{ gridColumn: 3, gridRow: 2 }} aria-hidden>
          ━━
        </span>
        {bottom.map((id, i) => (
          <span key={id} style={{ gridColumn: 2 * i + 1, gridRow: 3 }}>
            {cell(id)}
          </span>
        ))}
      </div>
    </DialogShell>
  );
}
