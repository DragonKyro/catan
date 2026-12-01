import { useGameStore } from '@/store/gameStore';
import type { RivalsGame } from '@/game/modules/rivals/state';
import { useRivalsCanAct, useRivalsUi } from './rivalsUi';
import { RivalsDecisionPanel } from './RivalsDecisions';
import { RivalsEndOfTurnPanel } from './RivalsEndOfTurn';
import { RivalsComposer } from './RivalsComposers';

// The docked prompt over the Rivals board: the decision this device owes,
// the end of its turn, or what the player opened (a card, a build, a trade).
export function RivalsPrompt({ game }: { game: RivalsGame }) {
  const compose = useRivalsUi((s) => s.compose);
  const handoff = useGameStore((s) => s.handoffPending);
  const head = game.rivals.pending[0] ?? null;
  const turnPid = game.playerOrder[game.currentPlayerIndex]!;
  const canHead = useRivalsCanAct(game, head?.playerId ?? null);
  const canTurn = useRivalsCanAct(game, turnPid);
  if (handoff || game.phase === 'gameOver') return null;
  if (head) {
    if (!canHead) return null;
    // A fresh prompt for every decision (the same kind can come twice in a row).
    const key = `${game.rivals.lastEvents?.seq ?? 0}-${game.rivals.pending.length}-${JSON.stringify(head)}`;
    return <RivalsDecisionPanel key={key} game={game} head={head} />;
  }
  if (game.phase === 'rivalsEndOfTurn') return canTurn ? <RivalsEndOfTurnPanel game={game} pid={turnPid} /> : null;
  if (compose && canTurn && (game.phase === 'main' || game.phase === 'rollOrPlayKnight')) {
    return <RivalsComposer game={game} pid={turnPid} compose={compose} />;
  }
  return null;
}
