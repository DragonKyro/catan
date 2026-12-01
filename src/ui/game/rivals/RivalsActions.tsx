import type { GameState, PlayerId } from '@/game/types';
import { RIVALS_CENTER_COSTS } from '@/game/modules/rivals/catalogue';
import { canAffordRivals, isRivals, type RivalsGame } from '@/game/modules/rivals/state';
import { Button } from '@/ui/shared/Button';
import { sendRivals, useRivalsUi } from './rivalsUi';
import { locKey, openRoadSides, playStatus, removableSites, tradeOffers, usableCards } from './rivalsRules';
import { rivalsSetUis } from './sets';
import { canFinishTurn } from './RivalsEndOfTurn';
import { costWords, pendingSummary } from './rivalsLabels';

// The Rivals for Catan's row in the ActionBar (the acting seat's own device):
// roll (Brigitta / Reiner first), the Action phase's center builds, trades
// and "End Action phase", and the end of the turn's Done. Card plays and
// every choice happen in the prompt over the board.

export function RivalsActionBar({ game, acting }: { game: GameState; acting: PlayerId }) {
  const open = useRivalsUi((s) => s.open);
  if (!isRivals(game)) return null;
  const head = game.rivals.pending[0];
  if (head || game.phase === 'rivalsSetup' || game.phase === 'rivalsDecision') {
    return (
      <div className="actionbar actionbar-hint">
        {head ? `Your decision (see the board): ${pendingSummary(head)}.` : 'Answer the prompt on the board.'}
      </div>
    );
  }
  if (game.phase === 'rollOrPlayKnight') return <RollRow game={game} acting={acting} open={open} />;
  if (game.phase === 'main') return <MainRow game={game} acting={acting} open={open} />;
  if (game.phase === 'rivalsEndOfTurn') {
    const ok = canFinishTurn(game, acting);
    return (
      <div className="actionbar">
        <div className="actionbar-hint actionbar-slot-wide">
          End of turn: replenish your hand{ok ? ' (you may still exchange a card)' : ''} in the prompt on the board.
        </div>
        <div className="actionbar-slot actionbar-slot-end">
          <Button
            variant="primary"
            fullWidth
            disabled={!ok}
            title={ok ? 'Pass the turn' : 'Replenish your hand first'}
            onClick={() => sendRivals({ type: 'endTurn', playerId: acting })}
          >
            Done ▸
          </Button>
        </div>
      </div>
    );
  }
  return null;
}

type Open = ReturnType<typeof useRivalsUi.getState>['open'];

function RollRow({ game, acting, open }: { game: RivalsGame; acting: PlayerId; open: Open }) {
  const hand = game.rivals.principalities[acting]!.hand;
  const pre = (['brigitta', 'reiner'] as const).filter((id) => hand.some((c) => c.cardId === id));
  const forced = game.rivals.forcedProductionDie;
  return (
    <div className="actionbar">
      <div className="actionbar-slot actionbar-slot-wide">
        <Button
          variant="primary"
          size="lg"
          fullWidth
          title="Roll the production die and the event die"
          onClick={() => {
            const d1 = 1 + Math.floor(Math.random() * 6);
            const d2 = 1 + Math.floor(Math.random() * 6);
            sendRivals({ type: 'rollDice', playerId: acting, dice: [d1, d2] });
          }}
        >
          🎲 Roll dice{forced !== undefined ? ` (production ${forced})` : ''}
        </Button>
      </div>
      {pre.map((id) => {
        const st = playStatus(game, acting, id);
        return (
          <div key={id} className="actionbar-slot actionbar-slot-end">
            <Button
              fullWidth
              disabled={!st.ok}
              title={
                st.reason ??
                (id === 'brigitta' ? 'Brigitta the Wise Woman: choose the production die result' : 'Reiner the Herald: the event die shows Celebration')
              }
              onClick={() => open({ kind: 'play', cardId: id, fromFaceUp: false })}
            >
              {id === 'brigitta' ? '🔮 Brigitta…' : '📯 Reiner…'}
            </Button>
          </div>
        );
      })}
      {/* Placed cards used before the roll (the Era of Sages' Grove of Justice). */}
      {usableCards(game, acting)
        .filter((u) => !u.reason)
        .map((u) => (
          <div key={`${u.location.in ?? ''}${locKey(u.location)}`} className="actionbar-slot actionbar-slot-end">
            <Button fullWidth title={`${u.def.name}: ${u.def.text}`} onClick={() => open({ kind: 'use', location: u.location })}>
              <span className="rv-ability-label">⚙ {u.def.name}…</span>
            </Button>
          </div>
        ))}
    </div>
  );
}

function MainRow({ game, acting, open }: { game: RivalsGame; acting: PlayerId; open: Open }) {
  const r = game.rivals;
  const p = r.principalities[acting]!;
  const roadWhy =
    r.roadsLeft <= 0
      ? 'No road cards left'
      : openRoadSides(game, acting).length === 0
        ? p.roadLeft && p.roadRight
          ? 'Both ends already have an open road'
          : 'No end is open for another road'
        : !canAffordRivals(p, RIVALS_CENTER_COSTS.road)
          ? `Costs ${costWords(RIVALS_CENTER_COSTS.road)}`
          : null;
  const settleWhy =
    r.settlementsLeft <= 0
      ? 'No settlement cards left'
      : !p.roadLeft && !p.roadRight
        ? 'Build a road first: a settlement goes at the open end of a road'
        : !canAffordRivals(p, RIVALS_CENTER_COSTS.settlement)
          ? `Costs ${costWords(RIVALS_CENTER_COSTS.settlement)}`
          : null;
  const cityWhy =
    r.citiesLeft <= 0
      ? 'No city cards left'
      : p.settlements.every((s) => s.isCity)
        ? 'Every settlement is already a city'
        : !canAffordRivals(p, RIVALS_CENTER_COSTS.city)
          ? `Costs ${costWords(RIVALS_CENTER_COSTS.city)}`
          : null;
  const offers = tradeOffers(game, acting);
  const theme = r.scenarioId !== 'introductory';
  const hasPlaced = removableSites(game, acting).length > 0;
  // Placed cards with an ability ("1x during your turn: …").
  const usable = usableCards(game, acting);
  return (
    <div className="actionbar">
      <Button
        disabled={!!roadWhy}
        title={roadWhy ?? `Road (${costWords(RIVALS_CENTER_COSTS.road)}) — ${r.roadsLeft} left`}
        onClick={() => open({ kind: 'road' })}
      >
        🛣 Road
      </Button>
      <Button
        disabled={!!settleWhy}
        title={settleWhy ?? `Settlement (${costWords(RIVALS_CENTER_COSTS.settlement)}): +1 VP, 2 regions, 2 building sites — ${r.settlementsLeft} left`}
        onClick={() => open({ kind: 'settlement' })}
      >
        🏠 Settle
      </Button>
      <Button
        disabled={!!cityWhy}
        title={cityWhy ?? `City (${costWords(RIVALS_CENTER_COSTS.city)}): +1 VP, 2 more building sites — ${r.citiesLeft} left`}
        onClick={() => open({ kind: 'city' })}
      >
        🏰 City
      </Button>
      <Button
        disabled={offers.length === 0}
        title={offers.length === 0 ? 'Nothing to trade: 3 of one resource (2 with a trade ship, 1 gold with a Mint)' : 'Trade with the supply'}
        onClick={() => open({ kind: 'trade' })}
      >
        ⇄ Trade
      </Button>
      {theme && (
        <Button
          disabled={!hasPlaced}
          title={hasPlaced ? 'Remove one of your buildings or units to free its building site' : 'You have no expansion cards to remove'}
          onClick={() => open({ kind: 'remove' })}
        >
          ✕ Remove
        </Button>
      )}
      {usable.map((u) => (
        <Button
          key={`${u.location.in ?? ''}${locKey(u.location)}`}
          disabled={!!u.reason}
          title={u.reason ?? `${u.def.name}: ${u.def.text}`}
          onClick={() => open({ kind: 'use', location: u.location })}
        >
          <span className="rv-ability-label">⚙ {u.def.name}</span>
        </Button>
      ))}
      {rivalsSetUis().map((ui) => (ui.actionBarExtras ? <ui.actionBarExtras key={ui.set} game={game} pid={acting} /> : null))}
      <div className={`actionbar-slot actionbar-slot-end${theme ? '' : ' rv-end-wide'}`}>
        <Button
          variant="primary"
          fullWidth
          title="End your Action phase: then replenish your hand and maybe exchange a card"
          onClick={() => sendRivals({ type: 'endTurn', playerId: acting })}
        >
          End Action phase ▸
        </Button>
      </div>
    </div>
  );
}
