// The Starfarers Duel table: your opponent's starship across the table, the
// sector board between you (four face-down stacks and the flight path the
// opponent turns over), the Galactic Council's missions and the two special
// cards, and your own starship. Presentational: options arrive ready-made
// (duelTargets.ts) and every click goes out through a callback.

import { useState, type ReactNode } from 'react';
import type { GameState, PlayerColor, PlayerId, SfdModuleId, SfdSectorCard, SfdStarship, StarfarersDuelState } from '@/game/types';
import { playerColorVar } from '@/ui/shared/playerColors';
import { sfdStorageCapacity } from '@/game/modules/starfarers/state';
import { calculateVictoryPoints } from '@/game/scoring/points';
import { CardBack, MissionCardView, SFD_MODULE_SHORT, SFD_RESOURCE_LABEL, SectorCardView, SpecialCardView, StarshipArt, cardSummary } from './duelArt';
import type { DuelOption, DuelTargets } from './duelTargets';
import { AstroIcon, DieFace, FameIcon, FriendshipIcon, SfResourceIcon } from './icons';
import { duelKey } from './palette';
import { phaseLabel } from './SpaceBoard';
import './starfarers.css';

type DuelGame = GameState & { starfarersDuel: StarfarersDuelState };

function OptionButtons({ options, onPick }: { options: DuelOption[]; onPick: (o: DuelOption) => void }) {
  if (options.length === 0) return null;
  return (
    <div className="sf-card-actions">
      {options.map((o) => (
        <button key={o.key} type="button" className={`sf-btn${o.primary ? ' sf-btn-primary' : ''}`} title={o.title} onClick={() => onPick(o)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

function ShipPanel({
  ship,
  name,
  color,
  vp,
  vpToWin,
  isTurn,
  mine,
  stationOptions,
  moduleTrade,
  modules,
  onPick,
}: {
  ship: SfdStarship;
  name: string;
  color: PlayerColor;
  vp: number;
  vpToWin: number;
  isTurn: boolean;
  mine: boolean;
  stationOptions?: Map<string, DuelOption[]>;
  moduleTrade?: DuelOption[];
  modules?: DuelTargets['modules'];
  onPick: (o: DuelOption) => void;
}) {
  const cap = sfdStorageCapacity(ship);
  return (
    <section className={`sf-shippanel${mine ? ' is-mine' : ''}${isTurn ? ' is-turn' : ''}`} aria-label={`${name}'s starship`}>
      <header className="sf-shippanel-head">
        <span className="sf-swatch" style={{ background: playerColorVar(color) }} aria-hidden />
        <span className="sf-shippanel-name">{name}</span>
        {isTurn && <span className="sf-turn-pill">turn</span>}
        <span className="sf-shippanel-vp" title={`Victory points (first to ${vpToWin} wins)`}>
          {vp}/{vpToWin} VP
        </span>
        <span className="sf-chip" title="Astro (coins)">
          <AstroIcon size={14} /> {ship.astro}
        </span>
        <span className="sf-chip" title="Friendship icons">
          <FriendshipIcon size={14} /> {ship.friendshipIcons}
        </span>
        <span className="sf-chip" title="Fame icons">
          <FameIcon size={14} /> {ship.fameIcons}
        </span>
      </header>
      <StarshipArt
        ship={ship}
        color={color}
        cap={cap}
        activeModules={modules ? new Set(modules.keys()) : undefined}
        onModule={
          modules
            ? (id) => {
                const a = modules.get(id);
                if (a) onPick({ key: `mod-${id}`, label: SFD_MODULE_SHORT[id], action: a });
              }
            : undefined
        }
      />
      {mine && modules && modules.size > 0 && (
        <p className="sf-duel-hint-line">Gold module bays can be built: click one on your starship.</p>
      )}
      <div className="sf-shippanel-row sf-shippanel-colonies">
        {ship.colonies.map((c) => (
          <span key={c.id} className="sf-chip" title={`Colony ${c.name}: ${SFD_RESOURCE_LABEL[c.resource]} on ${c.die} (1 VP)`}>
            <SfResourceIcon resource={duelKey(c.resource)} size={14} />
            {c.name}
            <DieFace value={c.die} size={14} />
          </span>
        ))}
        {ship.pirates.length > 0 && (
          <span className="sf-chip" title="Pirates defeated">
            ⚔ {ship.pirates.length}
          </span>
        )}
        {ship.missions.length > 0 && (
          <span className="sf-chip" title="Missions completed">
            Missions {ship.missions.length}
          </span>
        )}
        {(Object.keys(ship.modules) as SfdModuleId[])
          .filter((m) => ship.modules[m] === 2)
          .map((m) => (
            <span key={m} className="sf-chip" title={`Level 2 ${SFD_MODULE_SHORT[m]} module (+1 VP)`}>
              <strong>★</strong> {SFD_MODULE_SHORT[m]}
            </span>
          ))}
      </div>
      {ship.tradeStations.length > 0 && (
        <div className="sf-shippanel-stations">
          {ship.tradeStations.map((st) => (
            <div key={st.id} className="sf-station">
              <SectorCardView card={st} title={`Your trade station: ${cardSummary(st)}`} />
              {mine && stationOptions?.get(st.id) && <OptionButtons options={stationOptions.get(st.id)!} onPick={onPick} />}
            </div>
          ))}
        </div>
      )}
      {mine && moduleTrade && moduleTrade.length > 0 && (
        <div className="sf-shippanel-row">
          <span className="sf-card-wait">Trade module:</span>
          <OptionButtons options={moduleTrade} onPick={onPick} />
        </div>
      )}
    </section>
  );
}

// A decision the Duel waits for (production pick, pirate reward / damage,
// the Sensor's look at the stack).
export function DuelPrompt({
  title,
  text,
  options,
  onPick,
  cards,
}: {
  title: string;
  text?: string;
  options: DuelOption[];
  onPick: (o: DuelOption) => void;
  cards?: ReactNode;
}) {
  return (
    <section className="sf-card sf-encounter">
      <header className="sf-card-head">{title}</header>
      {text && <p className="sf-card-text">{text}</p>}
      {cards && <div className="sf-duel-path">{cards}</div>}
      <OptionButtons options={options} onPick={onPick} />
    </section>
  );
}

// The Sensor module: you alone see the next cards of the sector; send each
// back on top (in the order shown, first = top) or under the stack.
export function SensorPrompt({ cards, onConfirm }: { cards: SfdSectorCard[]; onConfirm: (topIds: string[]) => void }) {
  const [bottom, setBottom] = useState<string[]>([]);
  return (
    <section className="sf-card sf-encounter">
      <header className="sf-card-head">Sensor: the next cards of this sector</header>
      <p className="sf-card-text">Only you see them. Leave each on top (first card = next to be turned over) or put it under the stack.</p>
      <div className="sf-duel-path">
        {cards.map((c) => {
          const under = bottom.includes(c.id);
          return (
            <div key={c.id} className="sf-sensor-card">
              <SectorCardView card={c} />
              <button
                type="button"
                className={`sf-btn${under ? '' : ' sf-btn-primary'}`}
                aria-pressed={!under}
                onClick={() => setBottom((b) => (under ? b.filter((x) => x !== c.id) : [...b, c.id]))}
              >
                {under ? 'Under' : 'On top'}
              </button>
            </div>
          );
        })}
      </div>
      <div className="sf-card-actions">
        <button type="button" className="sf-btn sf-btn-primary" onClick={() => onConfirm(cards.map((c) => c.id).filter((id) => !bottom.includes(id)))}>
          Done
        </button>
      </div>
    </section>
  );
}

// Set-up: secretly choose the two modules that start active.
export function StartingModulesPrompt({ onConfirm }: { onConfirm: (modules: SfdModuleId[]) => void }) {
  const [picked, setPicked] = useState<SfdModuleId[]>([]);
  const all = Object.keys(SFD_MODULE_SHORT) as SfdModuleId[];
  return (
    <section className="sf-card sf-encounter">
      <header className="sf-card-head">Choose your two starting modules</header>
      <p className="sf-card-text">They start active; the other four must be built later.</p>
      <div className="sf-card-actions">
        {all.map((m) => {
          const on = picked.includes(m);
          return (
            <button
              key={m}
              type="button"
              className={`sf-btn${on ? ' sf-btn-primary' : ''}`}
              aria-pressed={on}
              onClick={() => setPicked((p) => (on ? p.filter((x) => x !== m) : p.length < 2 ? [...p, m] : [p[1]!, m]))}
            >
              {SFD_MODULE_SHORT[m]}
            </button>
          );
        })}
      </div>
      <div className="sf-card-actions" style={{ marginTop: 8 }}>
        <button type="button" className="sf-btn sf-btn-primary" disabled={picked.length !== 2} onClick={() => onConfirm(picked)}>
          Start with these
        </button>
      </div>
    </section>
  );
}

export function DuelBoard({
  game,
  viewer,
  acting,
  canAct,
  targets,
  onPick,
  prompt,
}: {
  game: DuelGame;
  viewer: PlayerId;
  acting: PlayerId;
  canAct: boolean;
  targets: DuelTargets;
  onPick: (o: DuelOption) => void;
  prompt?: ReactNode;
}) {
  const sfd = game.starfarersDuel;
  const fl = sfd.flight;
  const order = game.playerOrder.length === 2 ? game.playerOrder : game.players.map((p) => p.id);
  const opponent = order.find((p) => p !== viewer) ?? order[1]!;
  const player = (id: PlayerId) => game.players.find((p) => p.id === id)!;
  const turnPlayer = game.playerOrder[game.currentPlayerIndex] ?? acting;
  const vpOf = (id: PlayerId) => calculateVictoryPoints(game, id, true);
  const actor = player(acting);
  const holder = (id: PlayerId | null) => (id ? { name: player(id).name, color: player(id).color } : null);
  const vpToWin = game.settings.victoryPointsToWin;
  const flying = fl && (game.phase === 'sfdFlight' || game.phase === 'sfdPirate' || game.phase === 'sfdChoice' || game.phase === 'sfdChooseSector');

  return (
    <div className="sf-board sf-duel">
      <div className="sf-duel-scroll">
        <div className="sf-duel-status" role="status">
          <span className="sf-status-title">Starfarers Duel</span>
          <span className="sf-status-vp">{vpToWin} VP</span>
          {actor && game.phase !== 'gameOver' && (
            <span className="sf-duel-actor">
              <span className="sf-swatch" style={{ background: playerColorVar(actor.color) }} aria-hidden />
              <strong>{actor.name}</strong>
              <span className="sf-status-phase">{phaseLabel(game.phase)}</span>
            </span>
          )}
          <span className="sf-chip" title="The orange die: production and flight speed">
            <DieFace value={sfd.orangeDie} size={16} /> {sfd.orangeDie ?? '–'}
          </span>
          {fl && (
            <span className="sf-chip" title="Flight speed: cards still to reveal · flight actions left">
              speed {fl.speedLeft}/{fl.speed} · actions {fl.actionsLeft}
            </span>
          )}
          <SpecialCardView kind="friend" holder={holder(sfd.friendOfThePeopleHolder)} />
          <SpecialCardView kind="hero" holder={holder(sfd.heroOfThePeopleHolder)} />
        </div>

        <section className="sf-duel-table" aria-label="Sector board">
          {/* The flight under way comes first: it is what the pilot acts on. */}
          {flying && (
            <div className="sf-duel-flight">
              <h4 className="sf-duel-h">
                Flight path · sector {fl!.sectorIndex + 1}
              </h4>
              <div className="sf-duel-path">
                {fl!.path.map((pc, i) => (
                  <SectorCardView
                    key={`${pc.card.id}-${i}`}
                    card={pc.card}
                    acted={pc.acted}
                    current={fl!.currentCard?.id === pc.card.id && i === fl!.path.length - 1}
                  />
                ))}
                {game.phase === 'sfdPirate' && (
                  <CardBack label="Pirate!" warn title="A pirate blocks the way: pay 3 astro or fight it (its strength shows once you answer)" />
                )}
                {fl!.path.length === 0 && game.phase !== 'sfdPirate' && <span className="sf-card-wait">No cards turned over yet.</span>}
              </div>
              {canAct && targets.flight.length > 0 && <OptionButtons options={targets.flight} onPick={onPick} />}
              {!canAct && <p className="sf-card-wait">{actor?.name ?? 'The pilot'} is flying…</p>}
            </div>
          )}
          <div className="sf-duel-row">
            <div className="sf-duel-group">
              <h4 className="sf-duel-h">
                Sectors
                {canAct && targets.sectors.size > 0 && <span className="sf-duel-hint"> · pick one to fly into</span>}
              </h4>
              <div className="sf-duel-cards">
                {sfd.sectors.map((stack, i) => {
                  const a = targets.sectors.get(i);
                  return (
                    <CardBack
                      key={i}
                      label={`Sector ${i + 1}`}
                      count={stack.length}
                      active={!!fl && fl.sectorIndex === i}
                      onClick={a && canAct ? () => onPick({ key: `sec-${i}`, label: `Sector ${i + 1}`, action: a }) : undefined}
                      title={a && canAct ? `Fly into sector ${i + 1}` : `Sector ${i + 1}: ${stack.length} cards, face down`}
                    />
                  );
                })}
              </div>
            </div>
            <div className="sf-duel-group">
              <h4 className="sf-duel-h">Council missions</h4>
              <div className="sf-duel-cards">
                {sfd.missionsFaceUp.map((m) => {
                  const a = targets.missions.get(m.id);
                  return (
                    <MissionCardView
                      key={m.id}
                      mission={m}
                      highlight={!!a}
                      onClick={a && canAct ? () => onPick({ key: m.id, label: `Mission ${m.number}`, action: a }) : undefined}
                    />
                  );
                })}
              </div>
            </div>
          </div>

          {sfd.lastCombat && (flying || game.phase === 'main') && (
            <p className="sf-duel-combat">
              Last fight: pirate {sfd.lastCombat.pirateCannons} + {sfd.lastCombat.pirateRoll} against {sfd.lastCombat.cannons} +{' '}
              {sfd.lastCombat.roll} — {sfd.lastCombat.won ? 'won' : 'lost'}
            </p>
          )}
          {prompt}
        </section>

        <div className="sf-duel-ships">
          {sfd.starships[viewer] && (
            <ShipPanel
              ship={sfd.starships[viewer]!}
              name={player(viewer).name}
              color={player(viewer).color}
              vp={vpOf(viewer)}
              vpToWin={vpToWin}
              isTurn={turnPlayer === viewer && game.phase !== 'gameOver'}
              mine
              stationOptions={canAct ? targets.stations : undefined}
              moduleTrade={canAct ? targets.moduleTrade : undefined}
              modules={canAct ? targets.modules : undefined}
              onPick={onPick}
            />
          )}
          {opponent && sfd.starships[opponent] && (
            <ShipPanel
              ship={sfd.starships[opponent]!}
              name={player(opponent).name}
              color={player(opponent).color}
              vp={vpOf(opponent)}
              vpToWin={vpToWin}
              isTurn={turnPlayer === opponent && game.phase !== 'gameOver'}
              mine={false}
              onPick={onPick}
            />
          )}

        </div>
      </div>
    </div>
  );
}
