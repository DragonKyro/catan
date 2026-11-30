import { useState, type ReactNode } from 'react';
import type { PlayerId, RivalsResource } from '@/game/types';
import { RIVALS_RESOURCES } from '@/game/types';
import { rivalsMustReplenish } from '@/game/modules/rivals';
import { exchangePickCost, handLimit, rivalsResourcesOf, type RivalsGame } from '@/game/modules/rivals/state';
import { DialogShell } from '@/ui/shared/DialogShell';
import { Button } from '@/ui/shared/Button';
import { sendRivals } from './rivalsUi';
import { cardRefName, matchingStacks } from './rivalsRules';
import { RivalsCardBack, RivalsCardFace, RivalsResourcePicker } from './RivalsCard';
import { stackLabel } from './rivalsLabels';

// The end of your turn (Rulebook p. 10): replenish your hand to its limit
// (or put cards under the draw stacks down to it), then you may exchange one
// card. Cards you get now wait for your next turn.

export function canFinishTurn(game: RivalsGame, pid: PlayerId): boolean {
  const p = game.rivals.principalities[pid]!;
  return p.hand.length <= handLimit(p) && !rivalsMustReplenish(game, pid);
}

export function RivalsEndOfTurnPanel({ game, pid }: { game: RivalsGame; pid: PlayerId }) {
  const p = game.rivals.principalities[pid]!;
  const limit = handLimit(p);
  const over = p.hand.length - limit;
  const mustDraw = rivalsMustReplenish(game, pid);
  const done = () => sendRivals({ type: 'endTurn', playerId: pid });
  const footer = (
    <Button variant="primary" disabled={!canFinishTurn(game, pid)} onClick={done} title="Pass the turn to your opponent">
      Done — pass the turn ▸
    </Button>
  );
  const note = (
    <p className="rv-prompt-sub">Cards you draw or exchange now can&rsquo;t be played until your next turn.</p>
  );

  if (over > 0) return <OverLimit game={game} pid={pid} over={over} footer={footer} />;
  if (mustDraw) {
    const stacks = game.rivals.drawStacks;
    return (
      <DialogShell title="End of turn — replenish your hand" footer={footer}>
        <p className="rv-prompt-text">
          You hold {p.hand.length} of {limit} cards. Draw the top card of a stack of your choice until your hand is
          full ({limit - p.hand.length} more).
        </p>
        {note}
        <div className="rv-choice-row">
          {stacks.map((st) => (
            <button
              key={st.id}
              type="button"
              className="rv-choice rv-stack-choice"
              disabled={st.cards.length === 0}
              onClick={() => sendRivals({ type: 'rivalsReplenish', playerId: pid, stackId: st.id })}
            >
              <RivalsCardBack set={st.set} /> Draw from {stackLabel(st)} ({st.cards.length})
            </button>
          ))}
        </div>
      </DialogShell>
    );
  }
  return <ExchangeStep game={game} pid={pid} footer={footer} note={note} />;
}

function OverLimit({ game, pid, over, footer }: { game: RivalsGame; pid: PlayerId; over: number; footer: ReactNode }) {
  const p = game.rivals.principalities[pid]!;
  const [chosen, setChosen] = useState<number | null>(null);
  const card = chosen !== null ? p.hand[chosen] : undefined;
  return (
    <DialogShell title="End of turn — too many cards" footer={footer}>
      <p className="rv-prompt-text">
        Your hand limit is {handLimit(p)} (3 + 1 per progress point). Put {over} card{over === 1 ? '' : 's'} of your
        choice under a draw stack with the same back.
      </p>
      <div className="rv-card-grid">
        {p.hand.map((ref, i) => (
          <RivalsCardFace
            key={`${ref.cardId}-${i}`}
            cardId={ref.cardId}
            set={ref.set}
            compact
            selected={chosen === i}
            onClick={() => setChosen(i)}
          />
        ))}
      </div>
      {card && (
        <div className="rv-choice-row">
          {matchingStacks(game, card.set).map((st) => (
            <button
              key={st.id}
              type="button"
              className="rv-choice rv-stack-choice"
              onClick={() => {
                if (sendRivals({ type: 'rivalsReplenish', playerId: pid, stackId: st.id, discardHandIndex: chosen! })) setChosen(null);
              }}
            >
              Put {cardRefName(card)} under {stackLabel(st)}
            </button>
          ))}
        </div>
      )}
    </DialogShell>
  );
}

function ExchangeStep({
  game,
  pid,
  footer,
  note,
}: {
  game: RivalsGame;
  pid: PlayerId;
  footer: ReactNode;
  note: ReactNode;
}) {
  const p = game.rivals.principalities[pid]!;
  const limit = handLimit(p);
  const [open, setOpen] = useState(false);
  const [putIndex, setPutIndex] = useState<number | null>(null);
  const [putStack, setPutStack] = useState<string | null>(null);
  const [takeMode, setTakeMode] = useState<'top' | 'pick'>('top');
  const [takeStack, setTakeStack] = useState<string | null>(null);
  const [looking, setLooking] = useState(false);
  const [pay, setPay] = useState<RivalsResource[]>([]);
  const [pickIndex, setPickIndex] = useState<number | null>(null);
  const skip = game.rivals.skipReplenishFor === pid;
  const canExchange =
    !game.rivals.exchangedThisTurn && p.hand.length === limit && p.hand.length > 0 && game.rivals.drawStacks.some((st) => st.cards.length > 0);
  const status = game.rivals.exchangedThisTurn
    ? 'You exchanged a card this turn.'
    : skip
      ? 'Fraternal Feuds: you don’t replenish your hand this turn.'
      : p.hand.length < limit
        ? 'The draw stacks are empty.'
        : `Your hand is full (${p.hand.length}/${limit}).`;

  if (!open || !canExchange) {
    return (
      <DialogShell title="End of turn" footer={footer}>
        <p className="rv-prompt-text">{status}</p>
        {canExchange && (
          <>
            <p className="rv-prompt-sub">
              You may exchange 1 card: put a card from your hand under a draw stack, then take the top card of a stack —
              or pay {exchangePickCost(p)} resource{exchangePickCost(p) === 1 ? '' : 's'} to look through a stack and
              choose a card.
            </p>
            <Button onClick={() => setOpen(true)}>⇄ Exchange a card</Button>
          </>
        )}
        {note}
      </DialogShell>
    );
  }

  const card = putIndex !== null ? p.hand[putIndex] : undefined;
  const cost = exchangePickCost(p);
  const have = rivalsResourcesOf(p);
  // The take stack after the card went under its stack (the card sits at the bottom).
  const takeSt = game.rivals.drawStacks.find((st) => st.id === takeStack);
  const takeCards = takeSt ? (takeSt.id === putStack && card ? [...takeSt.cards, card.cardId] : takeSt.cards) : [];
  const ready =
    !!card &&
    !!putStack &&
    !!takeSt &&
    takeCards.length > 0 &&
    (takeMode === 'top' || (looking && pickIndex !== null && pay.length === cost));
  const send = () => {
    if (!ready || putIndex === null || !putStack || !takeSt) return;
    sendRivals({
      type: 'rivalsExchange',
      playerId: pid,
      putHandIndex: putIndex,
      putStackId: putStack,
      takeStackId: takeSt.id,
      ...(takeMode === 'pick' ? { pickIndex: pickIndex!, payResources: pay } : {}),
    });
  };
  return (
    <DialogShell
      title="Exchange a card"
      onClose={() => setOpen(false)}
      footer={
        <>
          <Button onClick={() => setOpen(false)}>Back</Button>
          <Button variant="primary" disabled={!ready} onClick={send}>
            Exchange
          </Button>
        </>
      }
    >
      <div className="rv-section-field">
        <div className="rv-field-label">1. The card you put back</div>
        <div className="rv-card-grid">
          {p.hand.map((ref, i) => (
            <RivalsCardFace
              key={`${ref.cardId}-${i}`}
              cardId={ref.cardId}
              set={ref.set}
              compact
              selected={putIndex === i}
              onClick={() => {
                setPutIndex(i);
                setPutStack(null);
              }}
            />
          ))}
        </div>
      </div>
      {card && (
        <div className="rv-section-field">
          <div className="rv-field-label">2. Under which stack (same back)</div>
          <div className="rv-choice-row">
            {matchingStacks(game, card.set).map((st) => (
              <button
                key={st.id}
                type="button"
                className={`rv-choice${putStack === st.id ? ' is-on' : ''}`}
                aria-pressed={putStack === st.id}
                onClick={() => setPutStack(st.id)}
              >
                {stackLabel(st)}
              </button>
            ))}
          </div>
        </div>
      )}
      {card && putStack && (
        <div className="rv-section-field">
          <div className="rv-field-label">3. Take a card</div>
          <div className="rv-choice-row">
            <button
              type="button"
              className={`rv-choice${takeMode === 'top' ? ' is-on' : ''}`}
              aria-pressed={takeMode === 'top'}
              onClick={() => {
                setTakeMode('top');
                setLooking(false);
                setPickIndex(null);
              }}
            >
              The top card of a stack
            </button>
            <button
              type="button"
              className={`rv-choice${takeMode === 'pick' ? ' is-on' : ''}`}
              aria-pressed={takeMode === 'pick'}
              disabled={RIVALS_RESOURCES.reduce((s, r) => s + have[r], 0) < cost}
              onClick={() => setTakeMode('pick')}
            >
              {cost === 0 ? 'Choose a card (free)' : `Pay ${cost} resource${cost === 1 ? '' : 's'} and choose a card`}
            </button>
          </div>
          <div className="rv-choice-row">
            {game.rivals.drawStacks.map((st) => {
              const n = st.cards.length + (st.id === putStack ? 1 : 0);
              return (
                <button
                  key={st.id}
                  type="button"
                  className={`rv-choice${takeStack === st.id ? ' is-on' : ''}`}
                  aria-pressed={takeStack === st.id}
                  disabled={n === 0 || looking}
                  onClick={() => {
                    setTakeStack(st.id);
                    setPickIndex(null);
                  }}
                >
                  <RivalsCardBack set={st.set} /> {stackLabel(st)} ({n})
                </button>
              );
            })}
          </div>
          {takeMode === 'pick' && takeSt && (
            <>
              {cost > 0 && (
                <div className="rv-section-field">
                  <div className="rv-field-label">Pay {cost} resource{cost === 1 ? '' : 's'} of your choice</div>
                  <RivalsResourcePicker value={pay} onChange={setPay} max={cost} caps={have} capLabel="have" />
                </div>
              )}
              {!looking ? (
                <Button onClick={() => setLooking(true)}>Look through {stackLabel(takeSt)}</Button>
              ) : (
                <div className="rv-card-grid">
                  {takeCards.map((cid, i) => (
                    <RivalsCardFace
                      key={`${cid}-${i}`}
                      cardId={cid}
                      set={takeSt.set}
                      compact
                      selected={pickIndex === i}
                      onClick={() => setPickIndex(i)}
                      status={i === takeCards.length - 1 && takeSt.id === putStack ? 'the card you put back' : null}
                    />
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}
      {note}
    </DialogShell>
  );
}
