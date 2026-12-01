// The action bar's Flight phase controls: the acting player's ships (pick
// the one to fly; the map then shows where it can go) and the scenario
// missions the picked ship can carry out where it is. Grid children for the
// ActionBar's slots; kept off the board so the map stays clear.

import { useMemo } from 'react';
import type { GameState, PlayerId, StarfarersState } from '@/game/types';
import { useGameStore } from '@/store/gameStore';
import { Button } from '@/ui/shared/Button';
import { ShipIcon } from './icons';
import { computeSfTargets, mightSpaceJump } from './targets';
import { missionShipName } from '@/game/modules/starfarers/neShared';
import { scanBlocker } from '@/game/modules/starfarers/amoebas';
import { lpPickupBlocker } from '@/game/modules/starfarers/lostPeople';
import { hogRoomOn } from '@/game/modules/starfarers/hogKahm';
import { selectedShipFor, useSfUi } from './sfUi';
import './starfarers.css';


export function StarfarersShipPicker({ game, acting }: { game: GameState & { starfarers: StarfarersState }; acting: PlayerId }) {
  const dispatch = useGameStore((s) => s.dispatch);
  const picked = useSfUi((s) => s.pickedShipId);
  const pickShip = useSfUi((s) => s.pickShip);
  const jumping = useSfUi((s) => s.jumping);
  const setJumping = useSfUi((s) => s.setJumping);
  const me = game.players.find((p) => p.id === acting);
  const ships = game.starfarers.ships.filter((s) => s.owner === acting);
  const selectedId = selectedShipFor(game, acting, true, picked);
  const missions = useMemo(
    () => (selectedId ? computeSfTargets(game, acting, selectedId).missions : []),
    [game, acting, selectedId],
  );
  if (!me) return null;
  const sf = game.starfarers;
  const mission = missionShipName(sf);
  const label = (k: string) => (k === 'colony' ? 'Colony ship' : k === 'trade' ? 'Trade ship' : mission.charAt(0).toUpperCase() + mission.slice(1));
  if (ships.length === 0) {
    return <div className="actionbar-hint actionbar-slot-wide">No ships in space: build one in your next Trade &amp; Build phase.</div>;
  }
  const selected = ships.find((s) => s.id === selectedId);
  const cargoLabel = (n: number) => (sf.hogKahm ? `${n} pod${n === 1 ? '' : 's'}` : sf.lostPeople ? 'artifact' : `${n}`);
  // Why the picked mission ship can't do its scenario's job here (when it can't).
  const missionHint =
    selected && selected.kind === 'mission' && missions.length === 0
      ? sf.amoebas
        ? scanBlocker(sf, selected)
        : sf.lostPeople && selected.cargo === 0
          ? lpPickupBlocker(sf, selected)
          : sf.lostPeople
            ? "Fly over the Scientists' docking point to deliver the artifact."
            : sf.hogKahm
              ? selected.cargo > 0
                ? `Carrying ${cargoLabel(selected.cargo)} (room for ${hogRoomOn(sf, selected)} more): fly over the Diplomats' docking point to deliver.`
                : `Room for ${hogRoomOn(sf, selected)} escape pod${hogRoomOn(sf, selected) === 1 ? '' : 's'}: fly next to the asteroid, a planet with pods or your colony's pod.`
              : null
      : null;
  return (
    <>
      <div className="actionbar-slot actionbar-slot-wide sf-shippicker" role="group" aria-label="Your ships">
        {ships.map((s) => {
          const on = s.id === selectedId;
          return (
            <button
              key={s.id}
              type="button"
              className={`sf-pick-ship${on ? ' is-selected' : ''}`}
              aria-pressed={on}
              onClick={() => pickShip(on && ships.length > 1 ? null : s.id)}
              title={`${label(s.kind)}: ${s.mpLeft} movement points left${s.cargo ? ` · carrying ${s.cargo}` : ''}`}
            >
              <ShipIcon kind={s.kind} color={me.color} size={26} />
              <span className="sf-pick-ship-label">{label(s.kind)}</span>
              <span className="sf-pick-ship-mp">{s.mpLeft} MP</span>
              {s.kind === 'mission' && s.cargo > 0 && <span className="sf-pick-ship-cargo">{cargoLabel(s.cargo)}</span>}
            </button>
          );
        })}
      </div>
      {(missions.length === 0 || jumping) && (
      <div className="actionbar-hint actionbar-slot-wide">
        {missionHint && !jumping
          ? missionHint
          : jumping
          ? 'Space Jump: pick any glowing intersection.'
          : selected
            ? selected.mpLeft > 0
              ? 'Fly one intersection at a time to a glowing one, or land on a glowing colony site, outpost or obstacle.'
              : 'This ship has no movement left this turn.'
            : 'Pick a ship to fly.'}
      </div>
      )}
      {mightSpaceJump(game, acting, selectedId) && (
        <div className="actionbar-slot">
          <Button fullWidth variant={jumping ? 'primary' : 'secondary'} onClick={() => setJumping(!jumping)} title="The Travelers' Space Jump: the ship's whole move in one jump">
            {jumping ? 'Cancel jump' : 'Space Jump'}
          </Button>
        </div>
      )}
      {missions.map((m) => (
        <div key={m.label} className="actionbar-slot sf-mission-slot">
          <Button fullWidth title={m.title} onClick={() => dispatch(m.action)}>
            {m.label}
          </Button>
        </div>
      ))}
    </>
  );
}
