import { useGameStore, getActingPlayerId } from '@/store/gameStore';
import { useNetworkStore } from '@/store/networkStore';
import { calculateVictoryPoints } from '@/game/scoring/points';
import {
  commercePoints,
  handLimit,
  isRivals,
  strengthPoints,
  totalRivalsResources,
} from '@/game/modules/rivals/state';
import { playerColorVar } from '@/ui/shared/playerColors';
import { useRivalsViewer } from './rivalsUi';
import '@/ui/panels/OpponentPanel.css';

// The side panel's player rows in a Rivals game (in place of the
// OpponentPanel, whose pieces / dev-card counts are the board game's): turn
// order, VP, hand size (a count only), resources stored and the advantages.
export function RivalsPlayersPanel() {
  const game = useGameStore((s) => s.game);
  const role = useNetworkStore((s) => s.role);
  const onlineUuids = useNetworkStore((s) => s.onlineUuids);
  const uuidForPlayer = useNetworkStore((s) => s.uuidForPlayer);
  const viewer = useRivalsViewer(game);
  if (!game || !isRivals(game)) return null;
  const acting = getActingPlayerId(game);
  return (
    <section className="opps">
      {game.playerOrder.map((pid) => {
        const p = game.players.find((x) => x.id === pid)!;
        const pr = game.rivals.principalities[pid]!;
        const uuid = uuidForPlayer(pid);
        const online = role === 'solo' || p.isAI ? null : !!uuid && onlineUuids.has(uuid);
        return (
          <div key={pid} className={`opp ${pid === acting && game.phase !== 'gameOver' ? 'opp-acting' : ''}`} data-anim-player={pid}>
            <div className="opp-head">
              <span className="opp-swatch" style={{ background: playerColorVar(p.color) }} />
              <span className="opp-name">
                {p.name}
                {pid === viewer && <span className="opp-tag">YOU</span>}
                {p.isAI && <span className="opp-tag">AI</span>}
                {online !== null && <span className={`opp-dot ${online ? 'online' : 'offline'}`} />}
              </span>
              <span className="opp-vp" title={`Victory points (first to ${game.settings.victoryPointsToWin} wins)`}>
                {calculateVictoryPoints(game, pid, true)}/{game.settings.victoryPointsToWin} VP
              </span>
            </div>
            <div className="opp-stats">
              <span title="Cards in hand / hand limit">🂠 {pr.hand.length}/{handLimit(pr)}</span>
              <span title="Resources stored in their regions">📦 {totalRivalsResources(pr)}</span>
              <span title="Strength points">🪓 {strengthPoints(pr)}</span>
              <span title="Commerce points">⚖️ {commercePoints(pr)}</span>
              {game.rivals.strengthHolder === pid && <span title="Strength Advantage (+1 VP)">★ Strength</span>}
              {game.rivals.tradeHolder === pid && <span title="Trade Advantage (+1 VP)">★ Trade</span>}
            </div>
          </div>
        );
      })}
    </section>
  );
}
