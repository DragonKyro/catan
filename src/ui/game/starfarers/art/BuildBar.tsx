// The action bar's Trade & Build buttons for Starfarers and the Duel, with
// each cost drawn as planet pips (Carbon blue, Ore red, Fuel orange, Food
// green, Goods multicolour; tech and astro for the Duel). Grid children for
// the ActionBar's slots. Whether a button is enabled comes from the engine
// (`isLegal`), so it follows the rules as implemented.

import { useMemo } from 'react';
import type { Action, GameState, PlayerId, Resource, SfdGood, StarfarersDuelState, StarfarersState } from '@/game/types';
import { useGameStore } from '@/store/gameStore';
import { Button } from '@/ui/shared/Button';
import { SF_COSTS } from '@/game/modules/starfarers/constants';
import { SFD_COSTS } from '@/game/modules/starfarers/duelData';
import { sfFriendshipCard } from '@/game/modules/starfarers/catalogue';
import { missionShipName } from '@/game/modules/starfarers/neShared';
import { SF_PLANET_PALETTE, SF_RESOURCE_ORDER, duelKey } from './palette';
import { SfResourceIcon, ShipIcon, TechIcon, UpgradeIcon, ColonyIcon } from './icons';
import { computeSfBuildTargets, isLegal } from './targets';
import { useSfUi, type SfPlaceBuild } from './sfUi';
import { DUEL_BUILDS, DUEL_BUILD_LABEL } from './duelTargets';
import './starfarers.css';

// Cost as pips, one small planet per card.
export function SfCost({ cost }: { cost: Partial<Record<Resource, number>> }) {
  const pips: Resource[] = [];
  for (const r of SF_RESOURCE_ORDER) for (let i = 0; i < (cost[r] ?? 0); i++) pips.push(r);
  return (
    <span className="sf-cost" aria-label={SF_RESOURCE_ORDER.filter((r) => cost[r]).map((r) => `${cost[r]} ${SF_PLANET_PALETTE[r].label}`).join(', ')}>
      {pips.map((r, i) => (
        <SfResourceIcon key={i} resource={r} size={12} />
      ))}
    </span>
  );
}

function SfdCost({ cost }: { cost: Partial<Record<SfdGood, number>> }) {
  const order: SfdGood[] = ['ore', 'fuel', 'carbon', 'food', 'goods', 'tech'];
  const pips: SfdGood[] = [];
  for (const g of order) for (let i = 0; i < (cost[g] ?? 0); i++) pips.push(g);
  return (
    <span className="sf-cost">
      {pips.map((g, i) => (g === 'tech' ? <TechIcon key={i} size={12} /> : <SfResourceIcon key={i} resource={duelKey(g)} size={12} />))}
    </span>
  );
}

type SfGame = GameState & { starfarers: StarfarersState };

const MISSION_COST: Record<string, Partial<Record<Resource, number>> | undefined> = {
  hogKahm: SF_COSTS.corvette,
  spaceAmoebas: SF_COSTS.droneShip,
  lostPeople: SF_COSTS.researchVessel,
};
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

export function StarfarersBuildButtons({ game, acting }: { game: SfGame; acting: PlayerId }) {
  const dispatch = useGameStore((s) => s.dispatch);
  const openDialog = useGameStore((s) => s.openDialog);
  const placing = useSfUi((s) => s.placing);
  const setPlacing = useSfUi((s) => s.setPlacing);
  const panel = useSfUi((s) => s.panel);
  const setPanel = useSfUi((s) => s.setPanel);
  const player = game.players.find((p) => p.id === acting);
  const sf = game.starfarers;
  const ms = sf.motherships[acting];
  const items = useMemo(() => {
    const mk = (item: Action & { type: 'sfBuild' }) => isLegal(game, item);
    const base = { type: 'sfBuild' as const, playerId: acting };
    return {
      spaceport: mk({ ...base, item: 'spaceport' }),
      colonyShip: mk({ ...base, item: 'colonyShip' }),
      tradeShip: mk({ ...base, item: 'tradeShip' }),
      missionShip: MISSION_COST[sf.scenarioId] ? mk({ ...base, item: 'missionShip' }) : null,
      booster: mk({ ...base, item: 'booster' }),
      cannon: mk({ ...base, item: 'cannon' }),
      freightPod: mk({ ...base, item: 'freightPod' }),
    };
  }, [game, acting, sf.scenarioId]);
  // New Encounters: ship tokens to exchange, and ships built from the mission ship.
  const extras = useMemo(() => {
    const base = { type: 'sfBuild' as const, playerId: acting };
    const tokens = [...new Set(sf.shipTokens?.[acting] ?? [])];
    const itemOf = (k: string) => (k === 'colony' ? 'colonyShip' : k === 'trade' ? 'tradeShip' : 'missionShip') as SfPlaceBuild;
    const tokenItems = tokens
      .map((k) => ({ kind: k, item: itemOf(k) }))
      .filter((t) => isLegal(game, { ...base, item: t.item, fromToken: true } as Action));
    const hasMission = sf.ships.some((s) => s.owner === acting && s.kind === 'mission');
    const rebuild = hasMission
      ? (['colonyShip', 'tradeShip'] as const).filter((item) => isLegal(game, { ...base, item, fromMissionShip: true } as Action))
      : [];
    return { tokenItems, rebuild };
  }, [game, acting, sf.shipTokens, sf.ships]);
  if (!player) return null;
  const missionName = cap(missionShipName(sf));

  if (placing) {
    const what =
      placing.item === 'spaceport'
        ? 'Pick one of your glowing colonies to turn into a spaceport.'
        : `Pick a glowing spaceport site for the ${placing.fromToken ? 'ship from your token' : 'new ship'}.`;
    return (
      <>
        <div className="actionbar-hint actionbar-slot-wide">{what}</div>
        <div className="actionbar-slot actionbar-slot-end">
          <Button fullWidth onClick={() => setPlacing(null)}>
            Cancel
          </Button>
        </div>
      </>
    );
  }

  // A build with a choice of spot opens the map; a single spot builds at once.
  const build = (item: SfPlaceBuild, via?: { fromToken?: boolean; fromMissionShip?: boolean }) => {
    const t = computeSfBuildTargets(game, acting, item, via);
    const spots = [...t.sites.values(), ...t.nodes.values()];
    if (spots.length > 1) setPlacing({ item, ...(via ?? {}) });
    else dispatch(spots[0] ?? ({ type: 'sfBuild', playerId: acting, item, ...(via ?? {}) } as Action));
  };
  const shipName = (item: SfPlaceBuild) => (item === 'colonyShip' ? 'Colony ship' : item === 'tradeShip' ? 'Trade ship' : missionName);
  const upgrade = (item: 'booster' | 'cannon' | 'freightPod') => dispatch({ type: 'sfBuild', playerId: acting, item });

  // 5-6 players: Pilot 2 trades with the supply only.
  const pilot2 = sf.pilot2Index !== null && sf.activePilot === 2;
  const donation = (ms?.friendshipCards ?? []).some((c) => sfFriendshipCard(c)?.effect.kind === 'donation');
  return (
    <>
      {extras.tokenItems.map((t) => (
        <Button
          key={`token-${t.item}`}
          variant="primary"
          onClick={() => build(t.item, { fromToken: true })}
          title="A ship token is exchanged for its ship for free as soon as you can: your Flight phase waits until you do"
        >
          <span className="sf-bb-label">
            <ShipIcon kind={t.kind} color={player.color} size={20} /> Token → {shipName(t.item)}
          </span>
          <span className="sf-bb-sub">free</span>
        </Button>
      ))}
      {extras.rebuild.map((item) => (
        <Button key={`rebuild-${item}`} onClick={() => build(item, { fromMissionShip: true })} title={`Take your ${missionShipName(sf)} off the board and build a ${shipName(item).toLowerCase()} with it`}>
          <span className="sf-bb-label">
            <ShipIcon kind={item === 'colonyShip' ? 'colony' : 'trade'} color={player.color} size={20} /> {shipName(item)}
          </span>
          <span className="sf-bb-sub">↺ from {missionShipName(sf)}</span>
        </Button>
      ))}
      {!pilot2 && (
        <Button onClick={() => openDialog('playerTrade')} title="Offer a trade to the other players">
          <span className="sf-bb-label">⇄ Trade</span>
          <span className="sf-bb-sub">players</span>
        </Button>
      )}
      <Button onClick={() => setPanel(panel === 'supply' ? null : 'supply')} title="Trade with the supply: 3:1, Goods 2:1, friendship cards 2:1">
        <span className="sf-bb-label">⇄ Supply</span>
        <span className="sf-bb-sub">3:1 · Goods 2:1</span>
      </Button>
      {donation && (
        <Button onClick={() => setPanel(panel === 'donation' ? null : 'donation')} title="The Travelers' Glorious Donation: ask another player for 1 resource">
          <span className="sf-bb-label">Donation</span>
          <span className="sf-bb-sub">Travelers</span>
        </Button>
      )}
      <Button disabled={!items.spaceport} onClick={() => build('spaceport')} title="Spaceport: upgrade a colony (2 VP)">
        <span className="sf-bb-label"><ColonyIcon color={player.color} spaceport size={16} /> Spaceport</span>
        <SfCost cost={SF_COSTS.spaceport} />
      </Button>
      <Button disabled={!items.colonyShip} onClick={() => build('colonyShip')} title="Colony ship: founds a colony where it lands">
        <span className="sf-bb-label"><ShipIcon kind="colony" color={player.color} size={20} /> Colony ship</span>
        <SfCost cost={SF_COSTS.colonyShip} />
      </Button>
      <Button disabled={!items.tradeShip} onClick={() => build('tradeShip')} title="Trade ship: builds a trade station at an outpost">
        <span className="sf-bb-label"><ShipIcon kind="trade" color={player.color} size={20} /> Trade ship</span>
        <SfCost cost={SF_COSTS.tradeShip} />
      </Button>
      {items.missionShip !== null && (
        <Button disabled={!items.missionShip} onClick={() => build('missionShip')} title="The scenario's mission ship (+2 speed)">
          <span className="sf-bb-label"><ShipIcon kind="mission" color={player.color} size={20} /> {missionName}</span>
          <SfCost cost={MISSION_COST[sf.scenarioId]!} />
        </Button>
      )}
      <Button disabled={!items.booster} onClick={() => upgrade('booster')} title="Booster: +1 speed for all your ships">
        <span className="sf-bb-label"><UpgradeIcon kind="booster" size={16} /> Booster{ms ? ` ${ms.boosters}/6` : ''}</span>
        <SfCost cost={SF_COSTS.booster} />
      </Button>
      <Button disabled={!items.cannon} onClick={() => upgrade('cannon')} title="Cannon: +1 combat strength">
        <span className="sf-bb-label"><UpgradeIcon kind="cannon" size={16} /> Cannon{ms ? ` ${ms.cannons}/6` : ''}</span>
        <SfCost cost={SF_COSTS.cannon} />
      </Button>
      <Button disabled={!items.freightPod} onClick={() => upgrade('freightPod')} title="Freight pod: +1 freight capacity">
        <span className="sf-bb-label"><UpgradeIcon kind="pod" size={16} /> Freight pod{ms ? ` ${ms.freightPods}/5` : ''}</span>
        <SfCost cost={SF_COSTS.freightPod} />
      </Button>
    </>
  );
}

export function StarfarersDuelBuildButtons({ game, acting }: { game: GameState & { starfarersDuel: StarfarersDuelState }; acting: PlayerId }) {
  const dispatch = useGameStore((s) => s.dispatch);
  const player = game.players.find((p) => p.id === acting);
  const legal = useMemo(
    () => Object.fromEntries(DUEL_BUILDS.map((item) => [item, isLegal(game, { type: 'sfdBuild', playerId: acting, item })])) as Record<(typeof DUEL_BUILDS)[number], boolean>,
    [game, acting],
  );
  if (!player) return null;
  return (
    <>
      {DUEL_BUILDS.map((item) => (
        <Button key={item} disabled={!legal[item]} onClick={() => dispatch({ type: 'sfdBuild', playerId: acting, item })} title={DUEL_BUILD_LABEL[item]}>
          <span className="sf-bb-label">
            {item === 'colonyShip' || item === 'tradeShip' ? (
              <ShipIcon kind={item === 'colonyShip' ? 'colony' : 'trade'} color={player.color} size={20} />
            ) : (
              <UpgradeIcon kind={item.startsWith('booster') ? 'booster' : 'cannon'} size={16} />
            )}
            {DUEL_BUILD_LABEL[item]}
          </span>
          <SfdCost cost={SFD_COSTS[item]} />
        </Button>
      ))}
    </>
  );
}
