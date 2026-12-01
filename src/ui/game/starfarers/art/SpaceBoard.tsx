// The Starfarers 3-6 player board: the pan / zoom space map with a legible
// HUD over it — the whose-turn line (scenario, VP target, phase, the
// mothership shake, scenario counters), and docked at the bottom the
// HUD cards (flowCards.tsx; the ship picker lives in the action bar). Presentational: every
// click goes out through a callback; StarfarersBoard.tsx decides what it does.

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { GameState, PlayerId, StarfarersState } from '@/game/types';
import { playerColorVar } from '@/ui/shared/playerColors';
import { computeSpaceLayout, hasHexBoard, hexBoardIsTall } from './layout';
import { SpaceMap, type SpaceMapProps } from './SpaceMap';
import { SpacePanZoom } from './SpacePanZoom';
import { ShakeBall } from './icons';
import './starfarers.css';

type SfGame = GameState & { starfarers: StarfarersState };

// A signature of everything the layout depends on, so it is recomputed only
// when the map itself changes (not on every move).
function layoutKey(sf: StarfarersState): string {
  const nodes = Object.values(sf.spaceNodes)
    .map((n) => `${n.id}@${n.x},${n.y}>${n.neighbors.join('.')}`)
    .join(';');
  const hexes = Object.values(sf.hexes ?? {})
    .map((h) => `${h.id}@${h.x},${h.y}:${h.sector?.id ?? ''}`)
    .join(';');
  const systems = sf.systems
    .map((s) => `${s.id}@${s.nodeId}/${s.planets.map((p) => p.hexId ?? '').join('.')}/${s.sites.map((x) => x.nodeId ?? '').join('.')}/${Number(s.isHome)}`)
    .join(';');
  const outposts = sf.outposts.map((o) => `${o.id}@${o.nodeId}`).join(';');
  return `${nodes}|${hexes}|${systems}|${outposts}`;
}

export function useSpaceLayout(sf: StarfarersState, rotated: boolean) {
  const key = layoutKey(sf);
  // `key` stands in for `sf`: recompute only when the map itself changes.
  return useMemo(() => computeSpaceLayout(sf, rotated), [key, rotated]);
}

// Turn the long hex board a quarter on a landscape screen (colonies on the
// left, deep space to the right), keep it upright on a portrait one. Keyed
// to the screen, not the board's box: the box changes shape with the hand
// strip from phase to phase, and the map shouldn't flip with it.
function useLandscape(): boolean {
  const query = '(orientation: landscape)';
  const [landscape, setLandscape] = useState(() =>
    typeof window === 'undefined' || !window.matchMedia ? true : window.matchMedia(query).matches,
  );
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia(query);
    const on = () => setLandscape(mq.matches);
    on();
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, []);
  return landscape;
}

const PHASE_LABEL: Record<string, string> = {
  rollOrPlayKnight: 'production roll',
  main: 'trade & build',
  sfFlight: 'flight phase',
  sfEncounter: 'encounter',
  discard: 'discarding',
  gameOver: 'game over',
};

export function phaseLabel(phase: string): string {
  return PHASE_LABEL[phase] ?? phase.replace(/^sfd?/, '').replace(/([A-Z])/g, ' $1').trim().toLowerCase();
}

export function SpaceStatus({ game, acting, scenarioName }: { game: SfGame; acting: PlayerId; scenarioName: string }) {
  const sf = game.starfarers;
  const actor = game.players.find((p) => p.id === acting);
  // 5-6 players: two pilots fly each turn.
  const pilots = sf.flight?.pilots ?? null;
  const pilotNo = pilots && pilots.length > 1 ? sf.flight!.index + 1 : sf.pilot2Index !== null ? sf.activePilot : null;
  // The shake belongs to the Flight phase it was made for.
  const inFlight = game.phase === 'sfFlight' || game.phase === 'sfEncounter' || game.phase === 'sfDecision';
  const shake = inFlight ? sf.lastShake : null;
  return (
    <div className="sf-status" role="status">
      <div className="sf-status-line">
        <span className="sf-status-title">{scenarioName}</span>
        <span className="sf-status-sep" aria-hidden>
          ·
        </span>
        <span className="sf-status-vp">{game.settings.victoryPointsToWin} VP</span>
      </div>
      {actor && game.phase !== 'gameOver' && (
        <div className="sf-status-line">
          <span className="sf-swatch" style={{ background: playerColorVar(actor.color) }} aria-hidden />
          <span className="sf-status-actor">{actor.name}</span>
          <span className="sf-status-phase">{phaseLabel(game.phase)}</span>
          {pilotNo !== null && inFlight && (
            <span className="sf-chip" title="5-6 players: Pilot 1 and Pilot 2 fly in each turn">
              Pilot {pilotNo}
            </span>
          )}
        </div>
      )}
      {(shake || sf.hogKahm || sf.amoebas || sf.lostPeople) && (
        <div className="sf-status-line sf-status-extras">
          {shake && (
            <span
              className="sf-chip"
              title={shake.encounter ? 'A black ball: base speed 3 and an encounter' : 'Mothership shake: the two balls add up to the base speed'}
            >
              {shake.balls.map((b, i) => (
                <ShakeBall key={i} value={b} size={14} />
              ))}
              <span>speed {shake.baseSpeed}</span>
              {shake.encounter && <strong>encounter</strong>}
            </span>
          )}
          {sf.hogKahm && (
            <span className="sf-chip" title="Escape pods left on the asteroid · where Hog Kahm's base is">
              Asteroid pods {sf.hogKahm.asteroidPods} · {sf.hogKahm.drivenOff ? 'Hog Kahm driven off' : sf.hogKahm.baseHexId ? 'base on the board' : 'base beside the board'}
            </span>
          )}
          {sf.amoebas && (
            <span className="sf-chip" title="Research cards left to complete">
              {sf.amoebas.removed ? 'Amoebas gone' : `Research cards ${sf.amoebas.researchCardsLeft}`}
            </span>
          )}
          {sf.lostPeople && (
            <span className="sf-chip" title="The Lost People's outpost appears at space 12 of the research track">
              Lost People {sf.lostPeople.outpostDiscovered ? 'found' : 'hidden'}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

export function SpaceBoard({
  game,
  acting,
  scenarioName,
  mapProps,
  bottom,
}: {
  game: SfGame;
  acting: PlayerId;
  scenarioName: string;
  mapProps: Omit<SpaceMapProps, 'game' | 'layout'>;
  bottom?: ReactNode;
}) {
  const landscape = useLandscape();
  const sf = game.starfarers;
  const rotated = landscape && hasHexBoard(sf) && hexBoardIsTall(sf);
  const layout = useSpaceLayout(sf, rotated);
  return (
    <div className="sf-board sf-space">
      <SpacePanZoom>
        <SpaceMap game={game} layout={layout} {...mapProps} />
      </SpacePanZoom>
      <SpaceStatus game={game} acting={acting} scenarioName={scenarioName} />
      {bottom && <div className="sf-hud-bottom">{bottom}</div>}
    </div>
  );
}
