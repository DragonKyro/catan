import { useEffect, useRef } from 'react';
import { useGameStore } from '@/store/gameStore';
import type { GameState, PlayerId } from '@/game/types';
import { RIVALS_RESOURCES } from '@/game/types';
import { calculateVictoryPoints } from '@/game/scoring/points';
import { RIVALS_CARDS, getRivalsScenario } from '@/game/modules/rivals/catalogue';
import {
  commercePoints,
  handLimit,
  isRivals,
  opponentOf,
  progressPoints,
  rivalsResourcesOf,
  skillPoints,
  strengthPoints,
  type RivalsGame,
} from '@/game/modules/rivals/state';
import { Button } from '@/ui/shared/Button';
import { playerColorVar } from '@/ui/shared/playerColors';
import { useRivalsCanAct, useRivalsUi, useRivalsViewer } from './rivalsUi';
import { playStatus } from './rivalsRules';
import { RivalsPrincipalityView } from './RivalsPrincipality';
import { RivalsCardBack, RivalsCardFace, RvRes } from './RivalsCard';
import { RivalsPrompt } from './RivalsPrompt';
import { rivalsSetUis } from './sets';
import { RV_EVENT_CARD_TEXT, RV_EVENT_DIE, eventCardName, pendingSummary, stackLabel } from './rivalsLabels';
import './RivalsBoard.css';

// The Rivals for Catan table: the opponent's principality, the center
// (stacks, dice, event card, discard pile), your principality and your hand.
// Hidden: the opponent's hand, every draw stack and the region stack (the
// prompts show a stack only where the rules let you look through it).

function nameOf(game: GameState, pid: PlayerId | null): string {
  return game.players.find((p) => p.id === pid)?.name ?? '—';
}

function Swatch({ game, pid }: { game: GameState; pid: PlayerId }) {
  const color = game.players.find((p) => p.id === pid)?.color;
  return <span className="rv-swatch" style={{ background: color ? playerColorVar(color) : undefined }} aria-hidden />;
}

function StatusLine({ game, viewer }: { game: RivalsGame; viewer: PlayerId | null }) {
  const head = game.rivals.pending[0];
  const turn = game.playerOrder[game.currentPlayerIndex]!;
  let text: string;
  if (game.phase === 'gameOver') {
    text = game.winner ? `${nameOf(game, game.winner)} wins!` : 'Game over';
  } else if (head) {
    text =
      head.playerId === viewer
        ? `Your decision: ${pendingSummary(head)}.`
        : `${nameOf(game, head.playerId)} is ${pendingSummary(head)}…`;
  } else if (game.phase === 'rollOrPlayKnight') {
    text = turn === viewer ? 'Your turn: roll the dice.' : `${nameOf(game, turn)}'s turn: rolling the dice…`;
  } else if (game.phase === 'main') {
    text = turn === viewer ? 'Your Action phase: build, play cards and trade.' : `${nameOf(game, turn)}'s Action phase.`;
  } else if (game.phase === 'rivalsEndOfTurn') {
    text =
      turn === viewer
        ? 'End of your turn: replenish your hand, then you may exchange a card.'
        : `${nameOf(game, turn)} is replenishing their hand.`;
  } else {
    text = `${nameOf(game, turn)}'s turn.`;
  }
  const forced: string[] = [];
  if (game.phase === 'rollOrPlayKnight' && game.rivals.forcedProductionDie !== undefined) {
    forced.push(`Brigitta: the production die will show ${game.rivals.forcedProductionDie}`);
  }
  if (game.phase === 'rollOrPlayKnight' && game.rivals.forcedCelebration) forced.push('Reiner: the event will be a Celebration');
  return (
    <div className="rv-status-bar">
      <div className="rv-status" role="status" aria-live="polite">
        <span>{text}</span>
        {forced.map((f) => (
          <span key={f} className="rv-status-note">
            {f}
          </span>
        ))}
      </div>
    </div>
  );
}

function PlayerHeader({ game, pid, viewer }: { game: RivalsGame; pid: PlayerId; viewer: PlayerId | null }) {
  const p = game.rivals.principalities[pid]!;
  const res = rivalsResourcesOf(p);
  const vp = calculateVictoryPoints(game, pid, true);
  const isTurn = game.playerOrder[game.currentPlayerIndex] === pid && game.phase !== 'gameOver';
  const mine = pid === viewer;
  const strength = game.rivals.strengthHolder === pid;
  const trade = game.rivals.tradeHolder === pid;
  return (
    <header className="rv-player-head">
      <span className="rv-player-name">
        <Swatch game={game} pid={pid} />
        <strong>{nameOf(game, pid)}</strong>
        <span className="rv-muted">{mine ? '(you)' : viewer ? '(opponent)' : ''}</span>
        {isTurn && <span className="rv-turn-pill">turn</span>}
      </span>
      <span className="rv-vp" title={`Victory points (${game.settings.victoryPointsToWin} to win)`}>
        {vp}/{game.settings.victoryPointsToWin} VP
      </span>
      <span className="rv-stats">
        <span className={`rv-stat${strength ? ' is-token' : ''}`} title={strength ? 'Strength points — holds the Strength Advantage (hero token, +1 VP)' : 'Strength points (the Strength Advantage needs 3 and more than the opponent)'}>
          🪓 {strengthPoints(p)}
          {strength && ' · hero token +1 VP'}
        </span>
        <span className={`rv-stat${trade ? ' is-token' : ''}`} title={trade ? 'Commerce points — holds the Trade Advantage (trade token, +1 VP)' : 'Commerce points (the Trade Advantage needs 3 and more than the opponent)'}>
          ⚖️ {commercePoints(p)}
          {trade && ' · trade token +1 VP'}
        </span>
        <span className="rv-stat" title="Skill points (Celebration)">
          🎵 {skillPoints(p)}
        </span>
        <span className="rv-stat" title="Progress points (+1 hand limit each)">
          📖 {progressPoints(p)}
        </span>
      </span>
      <span className="rv-stock" aria-label="Resources">
        {RIVALS_RESOURCES.map((r) => (
          <RvRes key={r} resource={r} count={res[r]} dim={res[r] === 0} />
        ))}
      </span>
      {!mine && (
        <span className="rv-opp-hand" title="Cards in hand (face down)">
          {p.hand.map((ref, i) => (
            <RivalsCardBack key={i} set={ref.set} />
          ))}
          <span>
            {p.hand.length} card{p.hand.length === 1 ? '' : 's'} (limit {handLimit(p)})
          </span>
        </span>
      )}
    </header>
  );
}

function PlayerSection({
  game,
  pid,
  viewer,
  area,
}: {
  game: RivalsGame;
  pid: PlayerId;
  viewer: PlayerId | null;
  area: 'top' | 'bottom';
}) {
  return (
    <section
      className={`rv-section rv-player rv-area-${area}${pid === viewer ? ' is-mine' : ''}`}
      aria-label={`${nameOf(game, pid)}'s principality`}
      data-rv-owner={pid}
    >
      <PlayerHeader game={game} pid={pid} viewer={viewer} />
      <RivalsPrincipalityView owner={pid} p={game.rivals.principalities[pid]!} />
      {rivalsSetUis().map((ui) => (ui.principalityExtras ? <ui.principalityExtras key={ui.set} game={game} owner={pid} viewer={viewer} /> : null))}
    </section>
  );
}

function CenterSection({ game, viewer, canTurn }: { game: RivalsGame; viewer: PlayerId | null; canTurn: boolean }) {
  const open = useRivalsUi((s) => s.open);
  const r = game.rivals;
  const sc = getRivalsScenario(r.scenarioId);
  const face = r.eventDie ? RV_EVENT_DIE[r.eventDie] : null;
  const top = r.discardPile[r.discardPile.length - 1];
  const turn = game.playerOrder[game.currentPlayerIndex]!;
  const faceUp = [...new Set(r.faceUpStack)];
  return (
    <section className="rv-section rv-center rv-area-center" aria-label="The center">
      <div className="rv-center-row">
        <span className="rv-center-title">
          {sc.name} · {game.settings.victoryPointsToWin} VP to win
        </span>
        <span className="rv-tokens">
          <span className="rv-token" title="Strength Advantage: 3+ strength points and more than the opponent (+1 VP)">
            🪓 Strength: {r.strengthHolder ? nameOf(game, r.strengthHolder) : 'nobody'}
          </span>
          <span className="rv-token" title="Trade Advantage: 3+ commerce points and more than the opponent (+1 VP)">
            ⚖️ Trade: {r.tradeHolder ? nameOf(game, r.tradeHolder) : 'nobody'}
          </span>
        </span>
      </div>
      <div className="rv-center-row">
        <span className="rv-roll" aria-label="Last roll">
          <span className="rv-field-label">Last roll</span>
          {r.productionDie !== null && face ? (
            <>
              <span className="rv-die" title="Production die">
                {r.productionDie}
              </span>
              <span className={`rv-event-face rv-event-${r.eventDie}`} title={face.text}>
                <span aria-hidden>{face.icon}</span> {face.name}
              </span>
            </>
          ) : (
            <span className="rv-muted">not rolled yet</span>
          )}
        </span>
        {r.lastEventCard && (
          <span className="rv-event-card" title={RV_EVENT_CARD_TEXT[r.lastEventCard] ?? ''}>
            <span className="rv-field-label">Last event card</span>
            <strong>{eventCardName(r.lastEventCard)}</strong>
            <span className="rv-muted rv-event-text">{RV_EVENT_CARD_TEXT[r.lastEventCard]}</span>
          </span>
        )}
      </div>
      <div className="rv-center-row rv-piles">
        <span className="rv-pile" title="Center cards left">
          🛣 Roads <strong>{r.roadsLeft}</strong>
        </span>
        <span className="rv-pile" title="Center cards left">
          🏠 Settlements <strong>{r.settlementsLeft}</strong>
        </span>
        <span className="rv-pile" title="Center cards left">
          🏰 Cities <strong>{r.citiesLeft}</strong>
        </span>
        <span className="rv-pile" title="The region stack (face down)">
          <RivalsCardBack label="region stack" /> Regions <strong>{r.regionDeck.length}</strong>
        </span>
        <span className="rv-pile" title="Event cards (face down)">
          <RivalsCardBack label="event deck" /> Events <strong>{r.eventDeck.length}</strong>
        </span>
        {r.drawStacks.map((st) => (
          <span key={st.id} className="rv-pile" title={`${stackLabel(st)} draw stack (face down)`}>
            <RivalsCardBack set={st.set} label={`${stackLabel(st)} draw stack`} /> {stackLabel(st)} <strong>{st.cards.length}</strong>
          </span>
        ))}
      </div>
      {(faceUp.length > 0 || top) && (
        <div className="rv-center-row rv-faceup-row">
          {faceUp.map((cid) => {
            const n = r.faceUpStack.filter((x) => x === cid).length;
            const status = viewer ? playStatus(game, viewer, cid, true) : null;
            const live = canTurn && viewer === turn && game.phase === 'main';
            return (
              <div key={cid} className="rv-faceup">
                <span className="rv-field-label">Face-up expansion stack ×{n}</span>
                <RivalsCardFace
                  cardId={cid}
                  set={r.scenarioId === 'duelOfThePrinces' || r.scenarioId === 'introductory' ? undefined : r.scenarioId}
                  cost={status?.cost}
                  compact
                  status={live && status && !status.ok ? status.reason : null}
                >
                  {live && (
                    <Button
                      size="sm"
                      variant="primary"
                      disabled={!status?.ok}
                      title={status?.reason ?? `Build ${RIVALS_CARDS[cid]?.name}`}
                      onClick={() => open({ kind: 'play', cardId: cid, fromFaceUp: true })}
                    >
                      Build…
                    </Button>
                  )}
                </RivalsCardFace>
              </div>
            );
          })}
          <div className="rv-discard">
            <span className="rv-field-label">Discard pile ({r.discardPile.length})</span>
            {top ? <RivalsCardFace cardId={top.cardId} set={top.set} compact /> : <span className="rv-muted">empty</span>}
          </div>
        </div>
      )}
    </section>
  );
}

function HandSection({ game, pid, canAct }: { game: RivalsGame; pid: PlayerId; canAct: boolean }) {
  const open = useRivalsUi((s) => s.open);
  const p = game.rivals.principalities[pid]!;
  const turn = game.playerOrder[game.currentPlayerIndex] === pid;
  const live = canAct && turn && (game.phase === 'main' || game.phase === 'rollOrPlayKnight') && game.rivals.pending.length === 0;
  return (
    <section className="rv-section rv-hand rv-area-hand" aria-label="Your hand">
      <header className="rv-player-head">
        <strong>
          Your hand · {p.hand.length}/{handLimit(p)} cards
        </strong>
        <span className="rv-muted">3 + 1 per progress point</span>
        {game.phase === 'rivalsEndOfTurn' && turn && (
          <span className="rv-muted">Cards drawn now can&rsquo;t be played until your next turn.</span>
        )}
      </header>
      {p.hand.length === 0 ? (
        <p className="rv-muted">No cards in hand.</p>
      ) : (
        <div className="rv-card-grid rv-hand-grid">
          {p.hand.map((ref, i) => {
            const def = RIVALS_CARDS[ref.cardId];
            const status = playStatus(game, pid, ref.cardId);
            return (
              <RivalsCardFace
                key={`${ref.cardId}-${i}`}
                cardId={ref.cardId}
                set={ref.set}
                cost={status.cost}
                status={live && !status.ok ? status.reason : null}
              >
                {live && (
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={!status.ok}
                    title={status.reason ?? undefined}
                    onClick={() => open({ kind: 'play', cardId: ref.cardId, fromFaceUp: false })}
                  >
                    {def?.kind === 'action' ? 'Play…' : 'Build…'}
                  </Button>
                )}
              </RivalsCardFace>
            );
          })}
        </div>
      )}
    </section>
  );
}

// With a `game` prop (the New Game screen's preview) the table is a
// read-only picture: nobody's hand, no prompts.
export function RivalsBoard({ game: propGame }: { game?: GameState } = {}) {
  const storeGame = useGameStore((s) => s.game);
  const game = propGame ?? storeGame;
  const readOnly = !!propGame;
  const dismiss = useRivalsUi((s) => s.dismiss);
  const pickOwner = useRivalsUi((s) => s.pick?.owner ?? null);
  const boardRef = useRef<HTMLDivElement>(null);
  const liveViewer = useRivalsViewer(game);
  const viewer = readOnly ? null : liveViewer;
  const turn = game ? game.playerOrder[game.currentPlayerIndex] ?? null : null;
  const canTurn = useRivalsCanAct(game, turn) && !readOnly;
  const viewerCanAct = useRivalsCanAct(game, viewer) && !readOnly;
  const phaseKey = game ? `${game.phase}-${game.currentPlayerIndex}-${game.rivals?.pending.length ?? 0}` : '';
  // A prompt opened in one phase doesn't outlive it (its board pick goes
  // with it when it unmounts).
  useEffect(() => {
    if (!readOnly) dismiss();
  }, [phaseKey, dismiss, readOnly]);
  // A prompt asking for cells of a principality brings it into view above
  // the prompt (the board has room to scroll while a prompt is open).
  useEffect(() => {
    if (!pickOwner) return;
    const el = boardRef.current?.querySelector(`[data-rv-owner="${pickOwner}"]`);
    if (el && 'scrollIntoView' in el) (el as HTMLElement).scrollIntoView({ block: 'start' });
  }, [pickOwner]);
  if (!game || !isRivals(game)) return null;
  const top = viewer ? opponentOf(game, viewer) : game.playerOrder[1]!;
  const bottom = viewer ?? game.playerOrder[0]!;
  return (
    <>
      <div className={`rivals-board${readOnly ? ' is-preview' : ''}${viewer ? ' has-hand' : ''}`} ref={boardRef}>
        {!readOnly && <StatusLine game={game} viewer={viewer} />}
        <PlayerSection game={game} pid={top} viewer={viewer} area="top" />
        <CenterSection game={game} viewer={viewer} canTurn={canTurn} />
        <PlayerSection game={game} pid={bottom} viewer={viewer} area="bottom" />
        {viewer && <HandSection game={game} pid={viewer} canAct={viewerCanAct} />}
      </div>
      {!readOnly && (
        <div className="gameview-dialog-overlay rv-prompt-dock">
          <RivalsPrompt game={game} />
        </div>
      )}
    </>
  );
}
