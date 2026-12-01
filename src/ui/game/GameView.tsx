import { useState } from 'react';
import { useGameStore } from '@/store/gameStore';
import { useNetworkStore } from '@/store/networkStore';
import { DialogShell } from '@/ui/shared/DialogShell';
import { Board } from './Board';
import { ruleSetUi, useGameScreenReady } from './ruleSetUi';
import { LoadingScreen } from '@/ui/shared/lazyScreens';
import { AIDriver } from './AIDriver';
import { TurnTimer } from './TurnTimer';
import { ConnectionStatusOverlay } from './ConnectionStatusOverlay';
import { HandPanel } from '@/ui/panels/HandPanel';
import { OpponentPanel } from '@/ui/panels/OpponentPanel';
import { ActionBar } from '@/ui/panels/ActionBar';
import { DiceDisplay } from '@/ui/panels/DiceDisplay';
import { GameClock } from '@/ui/panels/GameClock';
import { BankPanel } from '@/ui/panels/BankPanel';
import { PendingTradeBanner } from '@/ui/panels/PendingTradeBanner';
import { SidePanelTabs } from '@/ui/panels/SidePanelTabs';
import { BankTradeDialog } from '@/ui/dialogs/BankTradeDialog';
import { PlayerTradeDialog } from '@/ui/dialogs/PlayerTradeDialog';
import { DiscardDialog } from '@/ui/dialogs/DiscardDialog';
import { RobberStealDialog } from '@/ui/dialogs/RobberStealDialog';
import { YearOfPlentyDialog } from '@/ui/dialogs/YearOfPlentyDialog';
import { MonopolyDialog } from '@/ui/dialogs/MonopolyDialog';
import { WondersDialog } from '@/ui/dialogs/WondersDialog';
import { SpendFishDialog } from '@/ui/dialogs/SpendFishDialog';
import { PassBootDialog } from '@/ui/dialogs/PassBootDialog';
import { CoinsDialog } from '@/ui/dialogs/CoinsDialog';
import { FishSwapDialog } from '@/ui/dialogs/FishSwapDialog';
import { WagonVoteDialog } from '@/ui/dialogs/WagonVoteDialog';
import { EventChoiceDialog } from '@/ui/dialogs/EventChoiceDialog';
import { GoldResourceDialog } from '@/ui/dialogs/GoldResourceDialog';
import { RobberOrPirateDialog } from '@/ui/dialogs/RobberOrPirateDialog';
import { CitiesKnightsDialogs } from '@/ui/dialogs/citiesAndKnights/CKDialogs';
import { CITIES_AND_KNIGHTS_EXPANSION_ID } from '@/game/modules/citiesAndKnights/constants';
import { AlchemyDialog } from '@/ui/dialogs/AlchemyDialog';
import { EpFastGoldDialog, EpTransferDialog } from '@/ui/dialogs/explorersPirates/EpDialogs';
import { GameOverDialog } from '@/ui/dialogs/GameOverDialog';
import { PassDeviceScreen } from '@/ui/handoff/PassDeviceScreen';
import { Rulebook } from '@/rulebook/Rulebook';
import { Button } from '@/ui/shared/Button';
import { CostCheatsheet } from '@/ui/panels/CostCheatsheet';
import { DevCardCheatsheet } from '@/ui/panels/DevCardCheatsheet';
import { CKCardCheatsheet } from '@/ui/panels/citiesAndKnights/CKCardCheatsheet';
import { BoardAnimations } from './animations/BoardAnimations';
import './GameView.css';

// The Rivals for Catan and Starfarers draw their own boards and panels,
// loaded with their rules when such a game opens (ruleSetUi.ts).
export function GameView() {
  const expansions = useGameStore((s) => s.game!.settings.expansions);
  const screen = useGameScreenReady(expansions);
  if (!screen.ready) {
    return screen.error ? (
      <div className="lazy-loading" role="alert">
        Couldn&rsquo;t load this game ({screen.error}). Check the connection and reload the page.
      </div>
    ) : (
      <LoadingScreen />
    );
  }
  return <GameScreen />;
}

function GameScreen() {
  const game = useGameStore((s) => s.game!);
  const rv = game.rivals ? ruleSetUi('rivals') : null;
  const sf = game.starfarers || game.starfarersDuel ? ruleSetUi('starfarers') : null;
  const dialog = useGameStore((s) => s.dialog);
  const handoffPending = useGameStore((s) => s.handoffPending);
  const error = useGameStore((s) => s.error);
  const dismissError = useGameStore((s) => s.dismissError);
  const pendingRobberHex = useGameStore((s) => s.pendingRobberHex);
  const pendingPirateHex = useGameStore((s) => s.pendingPirateHex);
  const resetGame = useGameStore((s) => s.resetGame);
  const role = useNetworkStore((s) => s.role);
  const leaveRoom = useNetworkStore((s) => s.leaveRoom);
  const isOnline = role !== 'solo';
  const [showRules, setShowRules] = useState(false);
  const [showQuit, setShowQuit] = useState(false);
  const [showCosts, setShowCosts] = useState(false);
  const [showDevCards, setShowDevCards] = useState(false);
  const [sideOpen, setSideOpen] = useState(false);

  const isGameOver = game.phase === 'gameOver';
  const hasCK = game.settings.expansions.includes(CITIES_AND_KNIGHTS_EXPANSION_ID);

  const quitToMenu = () => {
    if (isOnline) leaveRoom();
    resetGame();
  };
  // Dialogs that render as overlays docked on the board.
  const tradeDialog =
    dialog === 'playerTrade' ? <PlayerTradeDialog /> : null;
  const bankTradeDialog =
    dialog === 'bankTrade' ? <BankTradeDialog /> : null;
  const composingTrade = !!(tradeDialog || bankTradeDialog);
  const yearOfPlentyDialog =
    dialog === 'yearOfPlenty' ? <YearOfPlentyDialog /> : null;
  const monopolyDialog = dialog === 'monopoly' ? <MonopolyDialog /> : null;
  const wondersDialog = dialog === 'wonders' ? <WondersDialog /> : null;
  const spendFishDialog = dialog === 'spendFish' ? <SpendFishDialog /> : null;
  const passBootDialog = dialog === 'passBoot' ? <PassBootDialog /> : null;
  // Traders & Barbarians: coins (Rivers of Catan) and the fish swap at the
  // 7-token cap (Fishing on Catan).
  const tradersDialog =
    dialog === 'coins' ? (
      <CoinsDialog />
    ) : game.phase === 'fishSwap' && !handoffPending ? (
      <FishSwapDialog />
    ) : null;
  const wagonVoteDialog =
    (game.phase === 'wagonVoting' || game.phase === 'placeWagon') && !handoffPending ? (
      <WagonVoteDialog />
    ) : null;
  // T&B Catan Event Cards: answers an event waits for.
  const eventDialog =
    game.phase === 'eventResolution' && !handoffPending ? <EventChoiceDialog /> : null;
  const discardDialog =
    game.phase === 'discard' && !handoffPending ? <DiscardDialog /> : null;
  const goldDialog =
    game.phase === 'chooseGoldResource' && !handoffPending ? <GoldResourceDialog /> : null;
  const robberOrPirateDialog =
    game.phase === 'chooseRobberOrPirate' && !handoffPending ? <RobberOrPirateDialog /> : null;
  // Robber / pirate victim pick, and the Pirate Islands "rob anyone" on a 7.
  const robberDialog =
    (pendingRobberHex || pendingPirateHex || game.phase === 'stealResource') && !handoffPending ? (
      <RobberStealDialog />
    ) : null;
  const alchemyDialog = dialog === 'alchemy' ? <AlchemyDialog /> : null;
  // Explorers & Pirates: Fast Gold, loading / unloading a ship.
  const epDialog =
    dialog === 'epFastGold' ? <EpFastGoldDialog /> : dialog === 'epTransfer' ? <EpTransferDialog /> : null;

  return (
    <div className="gameview">
      <AIDriver />
      <BoardAnimations />

      <main className="gameview-board">
        {rv ? <rv.RivalsBoard /> : sf ? <sf.StarfarersBoard /> : <Board />}
        <div className="gameview-dice-overlay">
          <GameClock />
          {/* Rivals shows its production / event dice in the center row. */}
          {!game.rivals && <DiceDisplay />}
          <TurnTimer />
        </div>
        <div className="gameview-topctrls">
          <button
            type="button"
            className="gameview-topctrl-btn"
            onClick={() => setShowRules(true)}
            aria-label="Open rulebook"
            title="Rulebook"
          >
            ?
          </button>
          <button
            type="button"
            className="gameview-topctrl-btn"
            onClick={() => setShowQuit(true)}
            aria-label="Quit to main menu"
            title="Quit to main menu"
          >
            ⌂
          </button>
          {/* Rivals prints its costs on the cards and has no development cards. */}
          {!game.rivals && (
          <div className="gameview-topctrl-pop">
            <button
              type="button"
              className={`gameview-topctrl-btn${showCosts ? ' is-active' : ''}`}
              onClick={() => {
                setShowCosts((s) => !s);
                setShowDevCards(false);
              }}
              aria-label="Show building costs"
              aria-expanded={showCosts}
              title="Building costs"
            >
              💰
            </button>
            {showCosts &&
              (sf ? (
                <sf.StarfarersCostSheet onClose={() => setShowCosts(false)} />
              ) : (
                <CostCheatsheet onClose={() => setShowCosts(false)} />
              ))}
          </div>
          )}
          {/* Explorers & Pirates and Starfarers have no development cards. */}
          {!game.explorersPirates && !game.rivals && !game.starfarers && !game.starfarersDuel && (
          <div className="gameview-topctrl-pop">
            <button
              type="button"
              className={`gameview-topctrl-btn${showDevCards ? ' is-active' : ''}`}
              onClick={() => {
                setShowDevCards((s) => !s);
                setShowCosts(false);
              }}
              aria-label={hasCK ? 'Show progress cards' : 'Show dev cards'}
              aria-expanded={showDevCards}
              title={hasCK ? 'Progress cards: effects & deck counts' : 'Dev cards: effects & deck counts'}
            >
              🃏
            </button>
            {showDevCards &&
              (hasCK ? (
                <CKCardCheatsheet game={game} onClose={() => setShowDevCards(false)} />
              ) : (
                <DevCardCheatsheet game={game} onClose={() => setShowDevCards(false)} />
              ))}
          </div>
          )}
        </div>
        {/* Compact screens: the side panel (players, scores, log, chat) is a
            drawer, opened from here. Hidden by CSS on large screens. */}
        <button
          type="button"
          className="gameview-players-btn"
          onClick={() => setSideOpen(true)}
          aria-label="Show players, scores, log, and chat"
          aria-expanded={sideOpen}
        >
          <span aria-hidden>☰</span> Players
        </button>
        {/* The offer on the table docks at the board's bottom edge. The trade
            window itself (trade / counter / bank) opens in the bottom strip
            instead, so it never covers the board. The banner stays mounted
            while composing (it auto-rejects humans who can't pay); compact
            screens hide it then. */}
        {game.pendingTrade && (
          <div className={`gameview-trade-dock${composingTrade ? ' is-composing' : ''}`}>
            <PendingTradeBanner />
          </div>
        )}
        {/* Other prompts (discard, robber, dev-card pick) dock at the
            bottom-center of the board, above the hand strip. */}
        {(yearOfPlentyDialog || monopolyDialog || discardDialog || robberDialog || goldDialog || robberOrPirateDialog || wondersDialog || spendFishDialog || passBootDialog || tradersDialog || wagonVoteDialog || eventDialog || alchemyDialog || epDialog) && (
          <div className="gameview-dialog-overlay">
            {yearOfPlentyDialog}
            {monopolyDialog}
            {wondersDialog}
            {spendFishDialog}
            {passBootDialog}
            {tradersDialog}
            {wagonVoteDialog}
            {eventDialog}
            {discardDialog}
            {robberDialog}
            {goldDialog}
            {robberOrPirateDialog}
            {alchemyDialog}
            {epDialog}
          </div>
        )}
        {/* Cities & Knights prompts (sub-phases, cards, knights, tracks). */}
        {hasCK && (
          <div className="gameview-dialog-overlay">
            <CitiesKnightsDialogs />
          </div>
        )}
      </main>

      {/* While a trade is being written, its window takes the action bar's
          place (it has its own buttons) and the strip grows to fit it: the
          board above shrinks a little but stays in full view. */}
      <section className={`gameview-bottom${composingTrade ? ' is-trading' : ''}`}>
        {rv ? <rv.RivalsHandStrip /> : sf ? <sf.StarfarersHandStrip /> : <HandPanel />}
        {composingTrade ? (
          <div className="gameview-trade-compose">
            {tradeDialog}
            {bankTradeDialog}
          </div>
        ) : (
          <ActionBar />
        )}
      </section>

      {sideOpen && (
        <div
          className="gameview-side-scrim"
          onClick={() => setSideOpen(false)}
          aria-hidden
        />
      )}
      <aside className={`gameview-side${sideOpen ? ' is-open' : ''}`}>
        <div className="gameview-side-head">
          <span>Players</span>
          <button type="button" className="gameview-side-close" onClick={() => setSideOpen(false)}>
            ✕ Close
          </button>
        </div>
        <SidePanelTabs showChat={isOnline} />
        {rv ? <rv.RivalsPlayersPanel /> : sf ? <sf.StarfarersPlayersPanel /> : <OpponentPanel />}
        {game.starfarers && sf ? <sf.StarfarersSupplyPanel /> : !rv && !sf && <BankPanel />}
      </aside>

      {error && (
        <div className="gameview-toast" onClick={dismissError}>
          {error}
        </div>
      )}

      {isGameOver && <GameOverDialog />}
      {handoffPending && !isGameOver && <PassDeviceScreen />}
      {isOnline && <ConnectionStatusOverlay />}

      {showQuit && (
        <DialogShell
          title="Quit to main menu?"
          variant="modal"
          onClose={() => setShowQuit(false)}
          footer={
            <>
              <Button onClick={() => setShowQuit(false)}>Keep playing</Button>
              <Button variant="danger" onClick={quitToMenu}>
                Quit
              </Button>
            </>
          }
        >
          <p style={{ margin: 0, color: 'var(--text-soft)' }}>
            This game will end and you'll return to the main menu.
            {isOnline ? ' You will leave the room.' : ''} Progress is not saved.
          </p>
        </DialogShell>
      )}

      {showRules && (
        <div
          className="gameview-rulebook-overlay"
          onClick={() => setShowRules(false)}
        >
          <div
            className="gameview-rulebook"
            onClick={(e) => e.stopPropagation()}
          >
            <header className="gameview-rulebook-head">
              <h2>Rulebook</h2>
              <Button size="sm" onClick={() => setShowRules(false)}>
                Close
              </Button>
            </header>
            <div className="gameview-rulebook-body">
              <Rulebook variant="embedded" />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
