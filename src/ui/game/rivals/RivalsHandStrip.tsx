import { useGameStore } from '@/store/gameStore';
import { RIVALS_RESOURCES } from '@/game/types';
import { calculateVictoryPoints } from '@/game/scoring/points';
import { handLimit, isRivals, rivalsResourcesOf } from '@/game/modules/rivals/state';
import { playerColorVar } from '@/ui/shared/playerColors';
import { useRivalsViewer } from './rivalsUi';
import { RvRes } from './RivalsCard';
import '@/ui/panels/HandPanel.css';
import './RivalsBoard.css';

// The bottom strip's left side in a Rivals game (in place of the HandPanel):
// this device's player, VP, resources and hand size. The hand itself is on
// the board, under the principality.
export function RivalsHandStrip() {
  const game = useGameStore((s) => s.game);
  const viewer = useRivalsViewer(game);
  if (!game || !isRivals(game)) return null;
  if (!viewer) {
    return (
      <section className="hand">
        <header className="hand-header">
          <h3>Spectating</h3>
        </header>
        <div className="hand-empty">You are watching this game.</div>
      </section>
    );
  }
  const player = game.players.find((p) => p.id === viewer)!;
  const p = game.rivals.principalities[viewer]!;
  const res = rivalsResourcesOf(p);
  const vp = calculateVictoryPoints(game, viewer, true);
  return (
    <section className="hand rv-hand-strip" data-anim-hand={viewer}>
      <header className="hand-header">
        <h3 title={player.name}>
          <span className="hand-swatch" style={{ background: playerColorVar(player.color) }} aria-hidden />
          {player.name}
          {game.rivals.strengthHolder === viewer && (
            <span className="hand-flag" title="Strength Advantage (hero token, +1 VP)">
              🪓
            </span>
          )}
          {game.rivals.tradeHolder === viewer && (
            <span className="hand-flag" title="Trade Advantage (trade token, +1 VP)">
              ⚖️
            </span>
          )}
        </h3>
        <span className="hand-vp" title={`Victory points (first to ${game.settings.victoryPointsToWin} wins)`}>
          {vp}/{game.settings.victoryPointsToWin} VP
        </span>
      </header>
      <div className="hand-resources rv-strip-res">
        {RIVALS_RESOURCES.map((r) => (
          <RvRes key={r} resource={r} count={res[r]} dim={res[r] === 0} />
        ))}
      </div>
      <div className="rv-strip-line">
        Hand {p.hand.length}/{handLimit(p)} · {p.settlements.filter((s) => !s.isCity).length} settlement
        {p.settlements.filter((s) => !s.isCity).length === 1 ? '' : 's'} · {p.settlements.filter((s) => s.isCity).length} cit
        {p.settlements.filter((s) => s.isCity).length === 1 ? 'y' : 'ies'}
      </div>
    </section>
  );
}
