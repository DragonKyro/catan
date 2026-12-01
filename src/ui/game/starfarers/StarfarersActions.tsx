import { useGameStore } from '@/store/gameStore';
import { Button } from '@/ui/shared/Button';
import type { GameState, PlayerId } from '@/game/types';
import { isStarfarers, isStarfarersDuel } from '@/game/modules/starfarers/state';
import { StarfarersShipPicker } from './art/ShipPicker';
import { StarfarersBuildButtons, StarfarersDuelBuildButtons } from './art/BuildBar';
import { tokenBlocker } from '@/game/modules/starfarers/neShared';

export function StarfarersActionBar({ game, acting }: { game: GameState; acting: PlayerId }) {
  const dispatch = useGameStore((s) => s.dispatch);

  if (game.phase === 'rollOrPlayKnight') {
    return (
      <div className="actionbar">
        <div className="actionbar-slot actionbar-slot-wide">
          <Button
            variant="primary"
            size="lg"
            fullWidth
            onClick={() => {
              const d1 = 1 + Math.floor(Math.random() * 6);
              const d2 = 1 + Math.floor(Math.random() * 6);
              dispatch({ type: 'rollDice', playerId: acting, dice: [d1, d2] });
            }}
          >
            🎲 Roll production dice
          </Button>
        </div>
      </div>
    );
  }

  if (isStarfarersDuel(game)) {
    if (game.phase === 'sfdFlight' || game.phase === 'sfdPirate') {
      return (
        <div className="actionbar">
          <div className="actionbar-hint actionbar-slot-wide">
            Starfarers Duel Flight phase: explore the sector card on the board or end flight.
          </div>
          {game.phase === 'sfdFlight' && (
            <div className="actionbar-slot actionbar-slot-end">
              <Button
                variant="primary"
                fullWidth
                onClick={() => dispatch({ type: 'sfdFlight', playerId: acting, step: 'endFlight' })}
              >
                End Flight ▸
              </Button>
            </div>
          )}
        </div>
      );
    }
    if (game.phase === 'main') {
      return (
        <div className="actionbar sf-actionbar">
          <StarfarersDuelBuildButtons game={game} acting={acting} />
          <div className="actionbar-slot actionbar-slot-end">
            <Button
              variant="primary"
              fullWidth
              onClick={() => dispatch({ type: 'endTurn', playerId: acting })}
            >
              End turn ▸
            </Button>
          </div>
        </div>
      );
    }
    const duelHint = STARFARERS_BOARD_HINT[game.phase];
    return duelHint ? <div className="actionbar actionbar-hint">{duelHint}</div> : null;
  }

  if (!isStarfarers(game)) return null;

  if (game.phase === 'sfEncounter') {
    return (
      <div className="actionbar actionbar-hint">
        Resolve the Encounter Card on the board before moving your ships.
      </div>
    );
  }

  if (game.phase === 'sfFlight') {
    return (
      <div className="actionbar sf-actionbar">
        <StarfarersShipPicker game={game} acting={acting} />
        <div className="actionbar-slot actionbar-slot-end">
          <Button
            variant="primary"
            fullWidth
            onClick={() => dispatch({ type: 'endTurn', playerId: acting })}
          >
            Done flying ▸
          </Button>
        </div>
      </div>
    );
  }

  if (game.phase === 'main') {
    return (
      <div className="actionbar sf-actionbar">
        <StarfarersBuildButtons game={game} acting={acting} />
        <div className="actionbar-slot actionbar-slot-end">
          <Button
            variant="primary"
            fullWidth
            disabled={!!tokenBlocker(game, acting)}
            title={tokenBlocker(game, acting) ?? 'End trade & build and fly'}
            onClick={() => dispatch({ type: 'endTurn', playerId: acting })}
          >
            {tokenBlocker(game, acting) ? 'Exchange your token first' : '🚀 Flight Phase ▸'}
          </Button>
        </div>
      </div>
    );
  }

  // Decided on the board (set-up, encounter answers and other decisions).
  const boardHint = STARFARERS_BOARD_HINT[game.phase];
  return boardHint ? <div className="actionbar actionbar-hint">{boardHint}</div> : null;
}

const STARFARERS_BOARD_HINT: Partial<Record<string, string>> = {
  sfSetup: 'Set-up: place your pieces on the map (glowing spots).',
  sfDecision: 'Answer the card shown over the map.',
  sfdChoice: 'Answer the choice shown on the table.',
  sfdChooseSector: 'Pick a sector to fly into on the table.',
};
