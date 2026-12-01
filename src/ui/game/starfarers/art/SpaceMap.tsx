// The Starfarers space map: a static starfield, the flight lanes between
// intersections (on the hex board: its grid lines, with the three-hex
// sectors cut out), planetary systems (planets with number discs, colony
// sites with colonies and spaceports), alien outposts with their docks, the
// New Encounters markers and every ship. Purely presentational: the caller
// decides what is clickable (the `active*` sets) and what a click does.

import { memo } from 'react';
import type { GameState, PlayerColor, StarfarersState } from '@/game/types';
import { SpaceDefs } from './SpaceDefs';
import type { Pt, SpaceLayout } from './layout';
import { ColonySiteArt, NodeArt, PlanetArt, ShipArt } from './mapPieces';
import { ALIEN_ACCENT, OutpostArt } from './outposts';
import { ScenarioLayer } from './ScenarioLayer';

const FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";

export interface SpaceMapProps {
  game: GameState & { starfarers: StarfarersState };
  layout: SpaceLayout;
  selectedShipId?: string | null;
  // Planets showing this number glow (the production roll just made).
  producedNumber?: number | null;
  activeSites?: ReadonlySet<string>;
  activeOutposts?: ReadonlySet<string>;
  // `${systemId}:${planetIndex}`
  activePlanets?: ReadonlySet<string>;
  activeShips?: ReadonlySet<string>;
  activeNodes?: ReadonlySet<string>;
  onSite?: (systemId: string, siteId: string) => void;
  onOutpost?: (outpostId: string) => void;
  onPlanet?: (systemId: string, planetIndex: number) => void;
  onShip?: (shipId: string) => void;
  onNode?: (nodeId: string) => void;
  onBackground?: () => void;
}

const SHIP_NAMES = { colony: 'Colony ship', trade: 'Trade ship', mission: 'Mission ship' } as const;

function hexPath(centres: Pt[], r: number, rotated: boolean): string {
  return centres
    .map((c) => {
      const pts = Array.from({ length: 6 }, (_, i) => {
        const a = ((rotated ? 90 : 0) + 60 * i) * (Math.PI / 180);
        return `${(c.x + Math.cos(a) * r).toFixed(1)} ${(c.y + Math.sin(a) * r).toFixed(1)}`;
      });
      return `M${pts.join('L')}Z`;
    })
    .join('');
}

// The sky and stars never change during a game: drawn once per layout.
const Sky = memo(function Sky({ box }: { box: SpaceLayout['box'] }) {
  // Oversized so letterbox bands and a zoomed-out view are still space.
  const big = { x: box.x - box.w, y: box.y - box.h, w: box.w * 3, h: box.h * 3 };
  return (
    <g pointerEvents="none">
      <rect x={big.x} y={big.y} width={big.w} height={big.h} fill="#070b1c" />
      <rect x={box.x - box.w * 0.25} y={box.y - box.h * 0.25} width={box.w * 1.5} height={box.h * 1.5} fill="url(#sfm-sky)" />
      <ellipse cx={box.x + box.w * 0.72} cy={box.y + box.h * 0.3} rx={box.w * 0.34} ry={box.h * 0.3} fill="url(#sfm-nebula-violet)" />
      <ellipse cx={box.x + box.w * 0.3} cy={box.y + box.h * 0.78} rx={box.w * 0.3} ry={box.h * 0.26} fill="url(#sfm-nebula-teal)" />
      <rect x={big.x} y={big.y} width={big.w} height={big.h} fill="url(#sfm-stars-fine)" />
      <rect x={big.x} y={big.y} width={big.w} height={big.h} fill="url(#sfm-stars-bright)" />
    </g>
  );
});

// Sector backdrops (hex mode): planetary systems a dark window, outposts
// tinted with the civilisation's colour, empty sectors a faint outline.
const Sectors = memo(function Sectors({ layout }: { layout: SpaceLayout }) {
  if (layout.sectors.length === 0) return null;
  const r = layout.hexR * 1.01;
  return (
    <g pointerEvents="none">
      {layout.sectors.map((s) => {
        const d = hexPath(s.hexes, r, layout.rotated);
        if (s.kind === 'system') return <path key={s.id} d={d} fill="#030716" fillOpacity="0.55" />;
        if (s.kind === 'outpost') {
          const accent = ALIEN_ACCENT[s.id as keyof typeof ALIEN_ACCENT] ?? '#9cc0ff';
          return <path key={s.id} d={d} fill={accent} fillOpacity="0.1" />;
        }
        return <path key={s.id} d={d} fill="#9cc0ff" fillOpacity="0.035" />;
      })}
    </g>
  );
});

function SpaceMapImpl(props: SpaceMapProps) {
  const { game, layout } = props;
  const sf = game.starfarers;
  const sz = layout.sizes;
  const colorOf = (pid: string | null | undefined): PlayerColor | null =>
    pid ? (game.players.find((p) => p.id === pid)?.color ?? null) : null;
  const nameOf = (pid: string | null | undefined) => (pid ? (game.players.find((p) => p.id === pid)?.name ?? '?') : '');

  const laneD = layout.lanes
    .map(([a, b]) => {
      const p = layout.nodes[a]!;
      const q = layout.nodes[b]!;
      return `M${p.x.toFixed(1)} ${p.y.toFixed(1)}L${q.x.toFixed(1)} ${q.y.toFixed(1)}`;
    })
    .join('');
  // Graph mode: tethers from each system / outpost to its node.
  const tetherD = [...Object.values(layout.systems), ...Object.values(layout.outposts)]
    .filter((it) => it.anchor)
    .map((it) => `M${it.anchor!.x.toFixed(1)} ${it.anchor!.y.toFixed(1)}L${it.c.x.toFixed(1)} ${it.c.y.toFixed(1)}`)
    .join('');

  // The Catanian Colonies: a soft band behind the home systems.
  const homes = sf.systems.filter((s) => s.isHome).map((s) => layout.systems[s.id]).filter((h): h is NonNullable<typeof h> => !!h);
  let homeBand: { x: number; y: number; w: number; h: number } | null = null;
  if (homes.length > 0) {
    const pts = homes.flatMap((h) => h.planets);
    const pad = homes[0]!.planetR * 1.6;
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    homeBand = {
      x: Math.min(...xs) - pad,
      y: Math.min(...ys) - pad,
      w: Math.max(...xs) - Math.min(...xs) + pad * 2,
      h: Math.max(...ys) - Math.min(...ys) + pad * 2,
    };
  }

  const shipsByNode = new Map<string, typeof sf.ships>();
  for (const sh of sf.ships) {
    const list = shipsByNode.get(sh.nodeId) ?? [];
    list.push(sh);
    shipsByNode.set(sh.nodeId, list);
  }

  const box = layout.box;
  return (
    <svg
      className="sf-map-svg"
      viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`}
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-label="Starfarers space map"
      onClick={props.onBackground}
    >
      <SpaceDefs />
      <Sky box={box} />

      {homeBand && (
        <g pointerEvents="none">
          <rect
            x={homeBand.x}
            y={homeBand.y}
            width={homeBand.w}
            height={homeBand.h}
            rx={layout.hexR * 0.8}
            fill="#2a4a9a"
            fillOpacity="0.14"
            stroke="#7fa6e8"
            strokeOpacity="0.32"
            strokeWidth={sz.lane}
            strokeDasharray={`${sz.lane * 4} ${sz.lane * 3}`}
          />
          {layout.rotated || layout.mode === 'graph' ? (
            <text
              x={homeBand.x + homeBand.w / 2}
              y={homeBand.y + homeBand.h + sz.label * 1.1}
              textAnchor="middle"
              fontFamily={FONT}
              fontWeight={700}
              fontSize={sz.label * 0.9}
              letterSpacing={sz.label * 0.1}
              fill="#a9c2ff"
            >
              CATANIAN COLONIES
            </text>
          ) : (
            <text
              x={homeBand.x + homeBand.w / 2}
              y={homeBand.y - sz.label * 0.5}
              textAnchor="middle"
              fontFamily={FONT}
              fontWeight={700}
              fontSize={sz.label * 0.9}
              letterSpacing={sz.label * 0.1}
              fill="#a9c2ff"
            >
              CATANIAN COLONIES
            </text>
          )}
        </g>
      )}

      <Sectors layout={layout} />
      <path d={laneD} fill="none" stroke="#86acec" strokeOpacity="0.3" strokeWidth={sz.lane} strokeLinecap="round" pointerEvents="none" />
      {tetherD && (
        <path d={tetherD} fill="none" stroke="#a9c8ff" strokeOpacity="0.45" strokeWidth={sz.lane} strokeDasharray={`${sz.lane * 2.5} ${sz.lane * 2}`} pointerEvents="none" />
      )}

      {sf.systems.map((sys) => {
        const l = layout.systems[sys.id];
        if (!l) return null;
        return (
          <g key={sys.id} className={`sf-system${sys.explored ? '' : ' is-unexplored'}`}>
            {layout.mode === 'graph' && (
              <circle cx={l.c.x} cy={l.c.y} r={l.planetR * 2.45} fill="#040818" fillOpacity="0.42" pointerEvents="none" />
            )}
            {sys.planets.map((pl, i) => {
              const pos = l.planets[i];
              if (!pos) return null;
              const key = `${sys.id}:${i}`;
              const active = props.activePlanets?.has(key);
              const roll = props.producedNumber;
              return (
                <PlanetArt
                  key={pl.id}
                  x={pos.x}
                  y={pos.y}
                  r={l.planetR}
                  resource={pl.resource}
                  number={pl.number}
                  number2={pl.number2}
                  icon={pl.icon}
                  explored={sys.explored}
                  obstacle={pl.obstacle}
                  tokens={pl.tokens}
                  tokenLabel={sf.scenarioId === 'lostPeople' ? 'artifacts' : 'escape pods'}
                  produced={roll != null && sys.explored && !pl.obstacle && (pl.number === roll || pl.number2 === roll)}
                  active={active}
                  onClick={active && props.onPlanet ? () => props.onPlanet!(sys.id, i) : undefined}
                />
              );
            })}
            {sys.sites.map((site, i) => {
              const pos = l.sites[i];
              if (!pos) return null;
              const owner = site.owner ? { color: colorOf(site.owner) ?? 'white', name: nameOf(site.owner) } : null;
              const active = props.activeSites?.has(site.id);
              return (
                <ColonySiteArt
                  key={site.id}
                  x={pos.x}
                  y={pos.y}
                  r={l.siteR}
                  owner={owner}
                  isSpaceport={site.isSpaceport}
                  blocked={site.blockedByNeutral}
                  active={active}
                  onClick={active && props.onSite ? () => props.onSite!(sys.id, site.id) : undefined}
                />
              );
            })}
          </g>
        );
      })}

      {sf.outposts.map((out) => {
        const l = layout.outposts[out.id];
        if (!l) return null;
        const holder = out.friendshipHolder ? { color: colorOf(out.friendshipHolder) ?? 'white', name: nameOf(out.friendshipHolder) } : null;
        const active = props.activeOutposts?.has(out.id);
        return (
          <OutpostArt
            key={out.id}
            id={out.id}
            name={out.name}
            c={l.c}
            bodyR={layout.mode === 'hex' ? layout.hexR * 0.72 : l.r * 0.5}
            docks={l.docks}
            dockR={l.dockR}
            labelY={l.labelY}
            zoneR={layout.mode === 'graph' ? l.r * 0.98 : undefined}
            stations={out.stations.map((pid) => colorOf(pid) ?? 'white')}
            holder={holder}
            active={active}
            fontSize={sz.label}
            onClick={active && props.onOutpost ? () => props.onOutpost!(out.id) : undefined}
          />
        );
      })}

      <ScenarioLayer game={game} layout={layout} selectedShipId={props.selectedShipId} />

      {Object.entries(layout.nodes).map(([id, p]) => {
        const active = props.activeNodes?.has(id);
        const dense = (props.activeNodes?.size ?? 0) > 40;
        if (!active && layout.siteNodes.has(id)) return null;
        return (
          <NodeArt
            key={id}
            x={p.x}
            y={p.y}
            r={sz.node}
            active={active}
            dense={dense}
            label="Fly here"
            onClick={active && props.onNode ? () => props.onNode!(id) : undefined}
          />
        );
      })}

      {[...shipsByNode.entries()].map(([nodeId, ships]) => {
        const spots = layout.shipSpots(nodeId, ships.length);
        return ships.map((sh, i) => {
          const pos = spots[i]!;
          const color = colorOf(sh.owner) ?? 'white';
          const selected = props.selectedShipId === sh.id;
          const active = props.activeShips?.has(sh.id);
          return (
            <ShipArt
              key={sh.id}
              x={pos.x}
              y={pos.y}
              size={sz.ship * (ships.length > 1 ? 0.82 : 1)}
              kind={sh.kind}
              color={color}
              title={`${nameOf(sh.owner)}'s ${SHIP_NAMES[sh.kind] ?? 'ship'}${sh.mpLeft > 0 ? ` · ${sh.mpLeft} MP left` : ''}${sh.cargo > 0 ? ` · carrying ${sh.cargo}` : ''}`}
              selected={selected}
              active={!selected && active}
              mp={sh.mpLeft}
              cargo={sh.cargo}
              onClick={active && props.onShip ? () => props.onShip!(sh.id) : undefined}
            />
          );
        });
      })}
    </svg>
  );
}

export const SpaceMap = memo(SpaceMapImpl);
