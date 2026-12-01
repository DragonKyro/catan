import { useEffect, useMemo, type ReactNode } from 'react';
import { useGameStore, getActingPlayerId } from '@/store/gameStore';
import { useNetworkStore, getMyPlayerId } from '@/store/networkStore';
import type { Action, GameState, PlayerId } from '@/game/types';
import { getStarfarersScenario } from '@/game/modules/starfarers/constants';
import { isStarfarers, isStarfarersDuel } from '@/game/modules/starfarers/state';
import { SpaceBoard } from './art/SpaceBoard';
import type { SpaceMapProps } from './art/SpaceMap';
import { selectedShipFor, useSfUi } from './art/sfUi';
import {
  NO_TARGETS,
  computeSfBuildTargets,
  computeSfDecisionTargets,
  computeSfJumpTargets,
  computeSfSetupTargets,
  computeSfTargets,
} from './art/targets';
import {
  DecisionPrompt,
  DonationCard,
  EncounterPrompt,
  FriendshipPicker,
  SetupPrompt,
  SupplyTradeCard,
} from './art/flowCards';
import { DuelBoard, DuelPrompt, SensorPrompt, StartingModulesPrompt } from './art/DuelBoard';
import { NO_DUEL_TARGETS, computeDuelTargets, startingModulesAction, type DuelOption } from './art/duelTargets';

function StarfarersMainView({ game, canAct, acting }: { game: GameState; canAct: boolean; acting: PlayerId }) {
  const dispatch = useGameStore((s) => s.dispatch);
  // UI state shared with the action bar (art/sfUi.ts).
  const ui = useSfUi();
  const reset = useSfUi((s) => s.reset);
  const sfGame = isStarfarers(game) ? game : null;
  const myShips = sfGame ? sfGame.starfarers.ships.filter((sh) => sh.owner === acting) : [];
  const selectedShipId = sfGame ? selectedShipFor(sfGame, acting, canAct, ui.pickedShipId) : null;
  // A new turn / phase starts with nothing picked or open.
  useEffect(() => reset(), [acting, game.phase, reset]);
  // What can be clicked: the engine decides (art/targets.ts).
  const targets = useMemo(
    () => (sfGame && canAct ? computeSfTargets(sfGame, acting, selectedShipId) : NO_TARGETS),
    [sfGame, canAct, acting, selectedShipId],
  );
  const spots = useMemo(
    () =>
      sfGame && canAct && ui.placing
        ? computeSfBuildTargets(sfGame, acting, ui.placing.item, {
            ...(ui.placing.fromToken ? { fromToken: true } : {}),
            ...(ui.placing.fromMissionShip ? { fromMissionShip: true } : {}),
          })
        : null,
    [sfGame, canAct, acting, ui.placing],
  );
  // A New Encounters decision answered on the map (a site, an intersection).
  const head = sfGame?.starfarers.pending?.[0];
  const headKey = head ? JSON.stringify(head) : '';
  const setDecisionPick = useSfUi((s) => s.setDecisionPick);
  useEffect(() => setDecisionPick({}), [headKey, setDecisionPick]);
  const decision = useMemo(
    () => (sfGame && canAct && game.phase === 'sfDecision' ? computeSfDecisionTargets(sfGame, acting, ui.decisionPick) : null),
    [sfGame, canAct, acting, game.phase, ui.decisionPick],
  );
  const decisionOnMap = !!decision && (decision.sites.size > 0 || decision.nodes.size > 0);
  const jumps = useMemo(
    () => (sfGame && canAct && ui.jumping ? computeSfJumpTargets(sfGame, acting, selectedShipId) : null),
    [sfGame, canAct, acting, ui.jumping, selectedShipId],
  );
  const setup = useMemo(
    () => (sfGame && canAct && game.phase === 'sfSetup' ? computeSfSetupTargets(sfGame, acting, ui.setupPick) : null),
    [sfGame, canAct, acting, game.phase, ui.setupPick],
  );
  if (!sfGame) return null;
  const sf = sfGame.starfarers;
  const sc = getStarfarersScenario(sf.scenarioId);
  const send = (a: Action | undefined) => {
    if (a) dispatch(a);
  };
  const siteNode = (siteId: string) => sf.systems.flatMap((s) => s.sites).find((x) => x.id === siteId)?.nodeId;

  let mapProps: Omit<SpaceMapProps, 'game' | 'layout'>;
  if (decision && decisionOnMap) {
    mapProps = {
      selectedShipId: decision.ship?.id ?? null,
      activeSites: new Set(decision.sites.keys()),
      activeNodes: new Set(decision.nodes.keys()),
      onSite: (_sys, siteId) => send(decision.sites.get(siteId)),
      onNode: (id) => send(decision.nodes.get(id)),
    };
  } else if (setup) {
    mapProps = {
      activeSites: new Set(setup.sites.keys()),
      activeNodes: setup.nodes,
      onSite: (_sys, siteId) => {
        const a = setup.sites.get(siteId);
        if (a) send(a);
        else {
          const node = siteNode(siteId);
          if (node) ui.setSetupPick({ spaceport: node });
        }
      },
      onNode: (id) => ui.setSetupPick({ ...ui.setupPick, ship: id }),
    };
  } else if (spots) {
    mapProps = {
      activeSites: new Set(spots.sites.keys()),
      activeNodes: new Set(spots.nodes.keys()),
      onSite: (_sys, siteId) => {
        ui.setPlacing(null);
        send(spots.sites.get(siteId));
      },
      onNode: (id) => {
        ui.setPlacing(null);
        send(spots.nodes.get(id));
      },
      onBackground: () => ui.setPlacing(null),
    };
  } else if (jumps) {
    mapProps = {
      selectedShipId,
      activeNodes: new Set(jumps.keys()),
      onNode: (id) => {
        ui.setJumping(false);
        send(jumps.get(id));
      },
      onBackground: () => ui.setJumping(false),
    };
  } else {
    mapProps = {
      selectedShipId,
      producedNumber: game.hasRolledThisTurn && game.lastRoll ? game.lastRoll.total : null,
      activeSites: new Set(targets.sites.keys()),
      activeOutposts: new Set(targets.outposts.keys()),
      activePlanets: new Set(targets.planets.keys()),
      activeShips: targets.ships,
      activeNodes: new Set(targets.nodes.keys()),
      onSite: (_sys, siteId) => send(targets.sites.get(siteId)),
      onOutpost: (id) => {
        const t = targets.outposts.get(id);
        if (t) ui.setFriendship({ outpostId: id, shipId: t.shipId, move: t.move });
      },
      onPlanet: (sysId, i) => send(targets.planets.get(`${sysId}:${i}`)),
      onShip: (id) => ui.pickShip(id === selectedShipId && myShips.length > 1 ? null : id),
      onNode: (id) => send(targets.nodes.get(id)),
      onBackground: () => ui.pickShip(null),
    };
  }

  const friendship = ui.friendship;
  const hud = (
    <>
      {setup && sf.setup && (
        <SetupPrompt
          game={sfGame}
          acting={acting}
          canAct={canAct}
          targets={setup}
          hasSpaceport={!!ui.setupPick.spaceport}
          hasShipSpot={!!ui.setupPick.ship}
          onBack={() => ui.setSetupPick({})}
          send={send}
        />
      )}
      {!setup && game.phase === 'sfSetup' && <p className="sf-card sf-card-wait">Set-up: waiting for the other pilots…</p>}
      {sf.pendingEncounter && <EncounterPrompt game={sfGame} acting={acting} canAct={canAct} send={send} />}
      {game.phase === 'sfDecision' && (
        <DecisionPrompt
          game={sfGame}
          acting={acting}
          canAct={canAct}
          send={send}
          targets={decision}
          pick={ui.decisionPick}
          onPick={setDecisionPick}
        />
      )}
      {friendship && canAct && (
        <FriendshipPicker
          game={sfGame}
          outpostId={friendship.outpostId}
          onCancel={() => ui.setFriendship(null)}
          onPick={(cardId) => {
            ui.setFriendship(null);
            if (friendship.move) dispatch(friendship.move);
            dispatch({ type: 'sfEstablish', playerId: acting, shipId: friendship.shipId, friendshipCardId: cardId });
          }}
        />
      )}
      {ui.panel === 'supply' && canAct && game.phase === 'main' && (
        <SupplyTradeCard game={sfGame} acting={acting} send={send} onClose={() => ui.setPanel(null)} />
      )}
      {ui.panel === 'donation' && canAct && (
        <DonationCard
          game={sfGame}
          acting={acting}
          send={(a) => {
            ui.setPanel(null);
            send(a);
          }}
          onClose={() => ui.setPanel(null)}
        />
      )}
    </>
  );

  return <SpaceBoard game={sfGame} acting={acting} scenarioName={sc.name} mapProps={mapProps} bottom={hud} />;
}

const DUEL_CHOICE_TITLE: Record<string, string> = {
  production: 'Production: which colony produces?',
  pirateReward: 'You beat the pirate: take 1 resource',
  pirateDamage: 'The pirate won and damages your starship',
  sensor: 'Sensor: the next cards of this sector',
};

function StarfarersDuelView({ game, canAct, acting }: { game: GameState; canAct: boolean; acting: PlayerId }) {
  const dispatch = useGameStore((s) => s.dispatch);
  const acked = useGameStore((s) => s.handoffAcknowledgedForPlayer);
  const role = useNetworkStore((s) => s.role);
  const duel = isStarfarersDuel(game) ? game : null;
  // What can be done now: the engine decides (see art/duelTargets.ts).
  const targets = useMemo(
    () => (duel && canAct ? computeDuelTargets(duel, acting) : NO_DUEL_TARGETS),
    [duel, canAct, acting],
  );
  if (!duel) return null;
  const sfd = duel.starfarersDuel;
  // Your own starship sits at the bottom: this device's seat (hot-seat: the
  // seat the device was handed to).
  const humans = game.players.filter((p) => !p.isAI);
  const viewer =
    role !== 'solo'
      ? (getMyPlayerId(game) ?? acting)
      : humans.length === 0
        ? acting
        : (humans.find((p) => p.id === acked) ?? humans[0]!).id;
  const pick = (o: DuelOption) => dispatch(o.action);

  const ch = sfd.choice;
  let prompt: ReactNode = null;
  if (game.phase === 'sfdChoice' && ch) {
    const chooser = game.players.find((p) => p.id === ch.playerId);
    if (!canAct || ch.playerId !== acting) {
      prompt = <p className="sf-card-wait">{chooser?.name ?? 'Your opponent'} is choosing…</p>;
    } else if (ch.kind === 'startingModules') {
      prompt = <StartingModulesPrompt onConfirm={(m) => dispatch(startingModulesAction(acting, m))} />;
    } else if (ch.kind === 'sensor') {
      prompt = (
        <SensorPrompt cards={ch.cards} onConfirm={(top) => dispatch({ type: 'sfdChoose', playerId: acting, top })} />
      );
    } else {
      prompt = (
        <DuelPrompt
          title={DUEL_CHOICE_TITLE[ch.kind] ?? 'Choose'}
          text={ch.kind === 'pirateDamage' ? `It destroys a ${ch.part}: which one?` : undefined}
          options={targets.choice}
          onPick={pick}
        />
      );
    }
  }

  return (
    <DuelBoard game={duel} viewer={viewer} acting={acting} canAct={canAct} targets={targets} onPick={pick} prompt={prompt} />
  );
}

export function StarfarersBoard({ game: propGame }: { game?: GameState } = {}) {
  const storeGame = useGameStore((s) => s.game);
  const role = useNetworkStore((s) => s.role);
  const game = propGame ?? storeGame;
  if (!game) return null;
  const acting = getActingPlayerId(game);
  const myPid = role !== 'solo' ? getMyPlayerId(game) ?? acting : acting;
  const canAct =
    myPid === acting && !game.players.find((p) => p.id === acting)?.isAI && role !== 'spectator';

  if (isStarfarersDuel(game)) {
    return <StarfarersDuelView game={game} canAct={canAct} acting={acting} />;
  }
  if (isStarfarers(game)) {
    return <StarfarersMainView game={game} canAct={canAct} acting={acting} />;
  }
  return null;
}
