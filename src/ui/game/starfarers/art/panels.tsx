// The game screen's panels for Catan: Starfarers and the Starfarers Duel, in
// place of the island game's hand, player rows and bank (whose wood / brick
// icons and settlement / road counts don't apply). They keep the app's
// parchment cards, for legibility, with Starfarers' resources (planet
// icons: Carbon, Ore, Fuel, Food, Goods) and pieces.

import { useGameStore, getActingPlayerId } from '@/store/gameStore';
import { useNetworkStore, getMyPlayerId } from '@/store/networkStore';
import type { GameState, Player, PlayerId, Resource, SfdResource } from '@/game/types';
import { SFD_RESOURCES } from '@/game/types';
import { calculateVictoryPoints } from '@/game/scoring/points';
import { isStarfarers, isStarfarersDuel, sfdStorageCapacity } from '@/game/modules/starfarers/state';
import { playerColorVar } from '@/ui/shared/playerColors';
import { SF_PLANET_PALETTE, SF_RESOURCE_ORDER, duelKey } from './palette';
import { SFD_RESOURCE_LABEL } from './duelArt';
import { ScenarioTracker } from './ScenarioTracker';
import { shipLabel } from '@/game/modules/starfarers/neShared';
import {
  ArtifactIcon,
  AstroIcon,
  ColonyIcon,
  FameIcon,
  FriendshipIcon,
  MothershipArt,
  SfResourceIcon,
  ShipIcon,
  StationIcon,
  TechIcon,
  UpgradeIcon,
} from './icons';
import '@/ui/panels/HandPanel.css';
import '@/ui/panels/OpponentPanel.css';
import '@/ui/panels/BankPanel.css';
import './starfarers.css';

// Whose hand this device shows (as HandPanel): online the local seat; solo
// the human the device was handed to (all-AI: whoever acts); spectators none.
export function useSfViewer(game: GameState | null): PlayerId | null {
  const role = useNetworkStore((s) => s.role);
  const acked = useGameStore((s) => s.handoffAcknowledgedForPlayer);
  if (!game || role === 'spectator') return null;
  if (role !== 'solo') return getMyPlayerId(game);
  const humans = game.players.filter((p) => !p.isAI);
  if (humans.length === 0) return getActingPlayerId(game);
  return (humans.find((p) => p.id === acked) ?? humans[0]!).id;
}

export function SfResourceChip({ resource, count, cap, size = 'md' }: { resource: Resource; count: number; cap?: number; size?: 'sm' | 'md' }) {
  const p = SF_PLANET_PALETTE[resource];
  return (
    <span
      className={`sf-rchip sf-rchip-${size}${count === 0 ? ' is-zero' : ''}`}
      style={{ ['--sf-res' as string]: p.swatch }}
      title={`${p.label}: ${count}${cap !== undefined ? ` of ${cap}` : ''}`}
    >
      <SfResourceIcon resource={resource} size={size === 'sm' ? 14 : 17} />
      {size === 'md' && <span className="sf-rchip-label">{p.label}</span>}
      <span className="sf-rchip-count">
        {count}
        {cap !== undefined && <span className="sf-rchip-cap">/{cap}</span>}
      </span>
    </span>
  );
}

function Stat({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <span className="sf-stat" title={title}>
      {children}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Hand strip
// ---------------------------------------------------------------------------

export function StarfarersHandStrip() {
  const game = useGameStore((s) => s.game);
  const viewer = useSfViewer(game);
  const role = useNetworkStore((s) => s.role);
  if (!game) return null;
  if (role === 'spectator' || !viewer) {
    return (
      <section className="hand sf-hand">
        <header className="hand-header">
          <h3>Spectating</h3>
        </header>
        <div className="hand-empty">You are watching this game.</div>
      </section>
    );
  }
  const player = game.players.find((p) => p.id === viewer);
  if (!player) return null;
  const vp = calculateVictoryPoints(game, player.id, true);
  const target = game.settings.victoryPointsToWin;

  const header = (
    <header className="hand-header">
      <h3>
        <span className="hand-swatch" style={{ background: playerColorVar(player.color) }} />
        {player.name}
      </h3>
      <span className="hand-vp" title={`Victory points (first to ${target} wins)`}>
        {vp}/{target} VP
      </span>
    </header>
  );

  if (isStarfarersDuel(game)) {
    const ship = game.starfarersDuel.starships[player.id];
    if (!ship) return null;
    const cap = sfdStorageCapacity(ship);
    return (
      <section className="hand sf-hand">
        {header}
        <div className="hand-resources">
          {SFD_RESOURCES.map((r: SfdResource) => (
            <SfResourceChip key={r} resource={duelKey(r)} count={ship.dials[r]} cap={cap} />
          ))}
        </div>
        <div className="sf-hand-row">
          <Stat title="Astro (coins)">
            <AstroIcon size={16} /> {ship.astro} astro
          </Stat>
          <Stat title="Tech in your lab (up to 4)">
            <TechIcon size={16} /> {ship.tech}/4 tech
          </Stat>
          <Stat title="Ships in your hangar">
            <ShipIcon kind="colony" color={player.color} size={20} /> {ship.hangar.colonyShips}
            <ShipIcon kind="trade" color={player.color} size={20} /> {ship.hangar.tradeShips}
          </Stat>
          <Stat title="Friendship icons">
            <FriendshipIcon size={15} /> {ship.friendshipIcons}
          </Stat>
          <Stat title="Fame icons">
            <FameIcon size={15} /> {ship.fameIcons}
          </Stat>
        </div>
      </section>
    );
  }

  if (!isStarfarers(game)) return null;
  const sf = game.starfarers;
  const ms = sf.motherships[player.id];
  const ships = sf.ships.filter((s) => s.owner === player.id);
  return (
    <section className="hand sf-hand">
      {header}
      <div className="hand-resources">
        {SF_RESOURCE_ORDER.map((r) => (
          <SfResourceChip key={r} resource={r} count={player.resources[r]} />
        ))}
      </div>
      {ms && (
        <div className="sf-hand-row">
          <span className="sf-hand-mothership">
            <MothershipArt color={player.color} boosters={ms.boosters} cannons={ms.cannons} pods={ms.freightPods} height={40} />
          </span>
          <Stat title="Boosters: +1 speed each (up to 6)">
            <UpgradeIcon kind="booster" size={16} /> {ms.boosters}
          </Stat>
          <Stat title="Cannons: +1 combat strength each (up to 6)">
            <UpgradeIcon kind="cannon" size={16} /> {ms.cannons}
          </Stat>
          <Stat title="Freight pods: +1 freight capacity each (up to 5)">
            <UpgradeIcon kind="pod" size={16} /> {ms.freightPods}
          </Stat>
          <Stat title={`Fame medal pieces: ${ms.fameMedalPieces} (every 2 = 1 VP)`}>
            <FameIcon size={16} /> {ms.fameMedalPieces}
          </Stat>
          <Stat title="Friendship cards">
            <FriendshipIcon size={16} /> {ms.friendshipCards.length}
          </Stat>
          {ms.specialMedals > 0 && (
            <Stat title="Special tokens won (pirate bases, ice planets, artifacts): 1 VP each">
              ★ {ms.specialMedals}
            </Stat>
          )}
          <Stat title={`Ships in space: ${ships.length} of 3`}>
            <ShipIcon kind="colony" color={player.color} size={20} /> {ships.length}/3
          </Stat>
          {(sf.shipTokens?.[player.id]?.length ?? 0) > 0 && (
            <Stat title="Ship tokens: exchanged for ships for free in your trade & build phase">
              <ShipIcon kind={sf.shipTokens![player.id]![0]!} color={player.color} size={20} /> token ×{sf.shipTokens![player.id]!.length}
            </Stat>
          )}
          {sf.hogKahm && ms.reinforcementPips > 0 && <Stat title="Reinforcement pips under your combat die">⚔ +{ms.reinforcementPips}</Stat>}
          {sf.scenarioId === 'lostPeople' && (
            <Stat title={`Artifacts stored · research track ${ms.researchTrackPos}/16`}>
              <ArtifactIcon size={16} /> {ms.storedArtifacts} · track {ms.researchTrackPos}
            </Stat>
          )}
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Players (side panel)
// ---------------------------------------------------------------------------

function countSites(game: GameState, pid: PlayerId) {
  if (!isStarfarers(game)) return { colonies: 0, spaceports: 0, stations: 0 };
  let colonies = 0;
  let spaceports = 0;
  for (const sys of game.starfarers.systems) {
    for (const site of sys.sites) {
      if (site.owner !== pid) continue;
      if (site.isSpaceport) spaceports++;
      else colonies++;
    }
  }
  const stations = game.starfarers.outposts.reduce((n, o) => n + o.stations.filter((s) => s === pid).length, 0);
  return { colonies, spaceports, stations };
}

function totalCards(p: Player): number {
  return Object.values(p.resources).reduce((a, b) => a + b, 0);
}

export function StarfarersPlayersPanel() {
  const game = useGameStore((s) => s.game);
  const role = useNetworkStore((s) => s.role);
  const onlineUuids = useNetworkStore((s) => s.onlineUuids);
  const uuidForPlayer = useNetworkStore((s) => s.uuidForPlayer);
  const viewer = useSfViewer(game);
  if (!game) return null;
  const acting = getActingPlayerId(game);
  const target = game.settings.victoryPointsToWin;
  return (
    <section className="opps sf-opps">
      {game.playerOrder.map((pid) => {
        const p = game.players.find((x) => x.id === pid);
        if (!p) return null;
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
              <span className="opp-vp" title={`Victory points (first to ${target} wins)`}>
                {calculateVictoryPoints(game, pid, true)}/{target} VP
              </span>
            </div>
            {isStarfarersDuel(game) ? <DuelStats game={game} pid={pid} /> : <MainStats game={game} player={p} />}
          </div>
        );
      })}
    </section>
  );
}

function MainStats({ game, player }: { game: GameState; player: Player }) {
  if (!isStarfarers(game)) return null;
  const sf = game.starfarers;
  const ms = sf.motherships[player.id];
  const { colonies, spaceports, stations } = countSites(game, player.id);
  const ships = sf.ships.filter((s) => s.owner === player.id);
  const markers = sf.outposts.filter((o) => o.friendshipHolder === player.id);
  return (
    <>
      <div className="opp-stats">
        <span title="Resource cards in hand">🂠 {totalCards(player)}</span>
        {ms && (
          <>
            <span className="opp-icon" title="Boosters (+1 speed each)">
              <UpgradeIcon kind="booster" size={14} /> {ms.boosters}
            </span>
            <span className="opp-icon" title="Cannons (+1 combat strength each)">
              <UpgradeIcon kind="cannon" size={14} /> {ms.cannons}
            </span>
            <span className="opp-icon" title="Freight pods (+1 freight capacity each)">
              <UpgradeIcon kind="pod" size={14} /> {ms.freightPods}
            </span>
            <span className="opp-icon" title={`Fame medal pieces (every 2 = 1 VP)`}>
              <FameIcon size={14} /> {ms.fameMedalPieces}
            </span>
            <span className="opp-icon" title="Friendship cards">
              <FriendshipIcon size={14} /> {ms.friendshipCards.length}
            </span>
            {ms.specialMedals > 0 && <span title="Special tokens (1 VP each)">★ {ms.specialMedals}</span>}
          </>
        )}
        {markers.length > 0 && (
          <span title={`Friendship markers: ${markers.map((m) => m.name).join(', ')}`}>⚑ {markers.length}</span>
        )}
        {(sf.shipTokens?.[player.id]?.length ?? 0) > 0 && (
          <span className="opp-icon" title={`Ship tokens to exchange for ships: ${sf.shipTokens![player.id]!.map((k) => shipLabel(sf, k)).join(', ')}`}>
            <ShipIcon kind={sf.shipTokens![player.id]![0]!} color={player.color} size={16} /> token ×{sf.shipTokens![player.id]!.length}
          </span>
        )}
        {sf.hogKahm && (ms?.reinforcementPips ?? 0) > 0 && <span title="Reinforcement pips under their combat die">⚔ +{ms!.reinforcementPips}</span>}
        {sf.lostPeople && ms && (
          <span className="opp-icon" title={`Stored artifacts ${ms.storedArtifacts} · research track ${ms.researchTrackPos}/16`}>
            <ArtifactIcon size={14} /> {ms.storedArtifacts} · {ms.researchTrackPos}
          </span>
        )}
      </div>
      <div className="opp-pieces" title="Colonies, spaceports and trade stations built; ships in space">
        <span className="opp-icon" title={`Colonies: ${colonies}`}>
          <ColonyIcon color={player.color} size={14} /> {colonies}
        </span>
        <span className="opp-icon" title={`Spaceports: ${spaceports}`}>
          <ColonyIcon color={player.color} spaceport size={14} /> {spaceports}
        </span>
        <span className="opp-icon" title={`Trade stations: ${stations}`}>
          <StationIcon color={player.color} size={14} /> {stations}
        </span>
        <span className="opp-icon" title={`Ships in space: ${ships.length} of 3`}>
          <ShipIcon kind="colony" color={player.color} size={18} /> {ships.length}
        </span>
      </div>
    </>
  );
}

function DuelStats({ game, pid }: { game: GameState; pid: PlayerId }) {
  if (!isStarfarersDuel(game)) return null;
  const ship = game.starfarersDuel.starships[pid];
  if (!ship) return null;
  const cargo = SFD_RESOURCES.reduce((n, r) => n + ship.dials[r], 0);
  return (
    <div className="opp-stats">
      <span className="opp-icon" title="Astro (coins)">
        <AstroIcon size={14} /> {ship.astro}
      </span>
      <span title={`Resources in the cargo bays: ${SFD_RESOURCES.map((r) => `${SFD_RESOURCE_LABEL[r]} ${ship.dials[r]}`).join(', ')}`}>
        📦 {cargo}
      </span>
      <span className="opp-icon" title="Tech in the lab">
        <TechIcon size={14} /> {ship.tech}
      </span>
      <span className="opp-icon" title="Colonies (1 VP each)">
        <SfResourceIcon resource="wheat" size={14} /> {ship.colonies.length}
      </span>
      <span className="opp-icon" title="Friendship icons">
        <FriendshipIcon size={14} /> {ship.friendshipIcons}
      </span>
      <span className="opp-icon" title="Fame icons">
        <FameIcon size={14} /> {ship.fameIcons}
      </span>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Supply (bank)
// ---------------------------------------------------------------------------

export function StarfarersSupplyPanel() {
  const game = useGameStore((s) => s.game);
  if (!game || !isStarfarers(game)) return null;
  const reserve = game.starfarers.reservePile?.length;
  return (
    <>
      <section className="bank sf-bank">
        <header className="bank-header">
          <span>Supply</span>
          {reserve !== undefined && <span title="Cards left in the face-down reserve pile">Reserve pile {reserve}</span>}
        </header>
        <div className="bank-resources">
          {SF_RESOURCE_ORDER.map((r) => (
            <SfResourceChip key={r} resource={r} count={game.bank[r]} size="sm" />
          ))}
        </div>
      </section>
      <ScenarioTracker game={game} />
    </>
  );
}
