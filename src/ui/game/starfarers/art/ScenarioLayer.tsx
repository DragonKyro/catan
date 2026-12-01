// The New Encounters pieces on the space map: Hog Kahm's location markers,
// the asteroid with its escape pods, his base with the attackers' combat
// dice and the pods waiting next to colonies; the space amoebas with their
// die directions, their starting points and the amoeba zone's boundary.
// (Artifacts and pods on planets are drawn by the planets themselves.)
// Hidden piles (the location deck, the research deck) are never read.

import type { GameState, PlayerColor, StarfarersState } from '@/game/types';
import { amoebasInRange } from '@/game/modules/starfarers/amoebas';
import type { Pt, SpaceLayout } from './layout';
import { AmoebaArt, AmoebaStart, AmoebaZoneLine, AsteroidArt, HogKahmBaseArt, LocationMarker, PodBadge } from './outposts';

type SfGame = GameState & { starfarers: StarfarersState };

function lattice(id: string): { X: number; Y: number } | null {
  const m = /^v(-?\d+)_(-?\d+)$/.exec(id);
  return m ? { X: Number(m[1]), Y: Number(m[2]) } : null;
}

const mean = (ps: Pt[]): Pt => ({ x: ps.reduce((a, p) => a + p.x, 0) / ps.length, y: ps.reduce((a, p) => a + p.y, 0) / ps.length });

export function ScenarioLayer({ game, layout, selectedShipId }: { game: SfGame; layout: SpaceLayout; selectedShipId?: string | null }) {
  const sf = game.starfarers;
  const sz = layout.sizes;
  const hexAt = (id: string | null | undefined): Pt | null => (id ? (layout.hexCenters[id] ?? null) : null);
  const colorOf = (pid: string): PlayerColor => game.players.find((p) => p.id === pid)?.color ?? 'white';
  const nameOf = (pid: string) => game.players.find((p) => p.id === pid)?.name ?? '?';
  const out: React.ReactNode[] = [];

  const h = sf.hogKahm;
  if (h) {
    for (const [n, hexId] of Object.entries(h.locationMarkers ?? {})) {
      const p = hexAt(hexId);
      if (p) out.push(<LocationMarker key={`loc-${n}`} x={p.x} y={p.y} r={layout.hexR * 0.32} n={Number(n)} />);
    }
    const ast = hexAt(h.asteroidHexId) ?? layout.nodes[h.asteroidNodeId] ?? null;
    if (ast) out.push(<AsteroidArt key="asteroid" x={ast.x} y={ast.y} r={layout.hexR * 0.62} pods={h.asteroidPods} />);
    const base = hexAt(h.baseHexId);
    if (base) {
      out.push(
        <HogKahmBaseArt
          key="base"
          x={base.x}
          y={base.y}
          r={layout.hexR * 0.6}
          fields={h.baseFields}
          attackers={h.attackers.map((a) => ({
            color: colorOf(a.playerId),
            name: nameOf(a.playerId),
            die: a.die,
            bonus: (h.reinforcements[a.playerId] ?? []).reduce((t, x) => t + x, 0),
          }))}
        />,
      );
    }
    // Pods next to colonies, set just outside the colony site.
    for (const [siteId, n] of Object.entries(h.colonyPods ?? {})) {
      if (!n) continue;
      for (const sys of sf.systems) {
        const i = sys.sites.findIndex((s) => s.id === siteId);
        const l = layout.systems[sys.id];
        const at = i >= 0 ? l?.sites[i] : undefined;
        if (!l || !at) continue;
        const dx = at.x - l.c.x;
        const dy = at.y - l.c.y;
        const len = Math.hypot(dx, dy) || 1;
        const r = l.siteR * 0.85;
        out.push(<PodBadge key={`pod-${siteId}`} x={at.x + (dx / len) * l.siteR * 2.2} y={at.y + (dy / len) * l.siteR * 2.2} r={r} n={n} />);
      }
    }
  }

  const am = sf.amoebas;
  if (am && !am.removed) {
    // The boundary: between the zone's last row of intersections and the next.
    const rows = Object.keys(layout.nodes).map((id) => ({ id, l: lattice(id) }));
    const at = rows.filter((r) => r.l?.Y === am.zoneMaxY).map((r) => layout.nodes[r.id]!);
    const below = rows.filter((r) => r.l?.Y === am.zoneMaxY + 1).map((r) => layout.nodes[r.id]!);
    if (at.length && below.length) {
      const a = mean(at);
      const b = mean(below);
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      // Along the row: perpendicular to the step from the zone's row to the next.
      const nx = -(b.y - a.y);
      const ny = b.x - a.x;
      const len = Math.hypot(nx, ny) || 1;
      const span = Math.hypot(layout.box.w, layout.box.h);
      const ux = nx / len;
      const uy = ny / len;
      // The label sits just inside the zone at the row's screen-top / left end.
      const along = at.map((p) => (p.x - mid.x) * ux + (p.y - mid.y) * uy);
      const endA = { x: mid.x + ux * Math.min(...along), y: mid.y + uy * Math.min(...along) };
      const endB = { x: mid.x + ux * Math.max(...along), y: mid.y + uy * Math.max(...along) };
      const end = endA.x + endA.y <= endB.x + endB.y ? endA : endB;
      const toward = end === endA ? 1 : -1;
      const inward = { x: a.x - b.x, y: a.y - b.y };
      const il = Math.hypot(inward.x, inward.y) || 1;
      const labelAt = {
        x: end.x + ux * toward * layout.hexR * 1.4 + (inward.x / il) * layout.hexR * 0.6,
        y: end.y + uy * toward * layout.hexR * 1.4 + (inward.y / il) * layout.hexR * 0.6,
      };
      out.push(
        <AmoebaZoneLine
          key="zone"
          a={{ x: mid.x - ux * span, y: mid.y - uy * span }}
          b={{ x: mid.x + ux * span, y: mid.y + uy * span }}
          label={layout.rotated ? 'amoeba zone →' : '↑ amoeba zone'}
          labelAt={labelAt}
          size={sz.label * 0.95}
        />,
      );
    }
    for (const tint of ['pink', 'green'] as const) {
      const p = layout.nodes[am.starts[tint]];
      if (p) out.push(<AmoebaStart key={`start-${tint}`} x={p.x} y={p.y} r={layout.hexR * 0.5} tint={tint} />);
    }
    const drone = sf.ships.find((s) => s.id === selectedShipId && s.kind === 'mission');
    const inRange = drone ? amoebasInRange(sf, drone.nodeId) : [];
    for (const tint of ['pink', 'green'] as const) {
      const node = tint === 'pink' ? am.pinkNodeId : am.greenNodeId;
      const p = node ? layout.nodes[node] : undefined;
      if (!p) continue;
      out.push(
        <AmoebaArt
          key={`amoeba-${tint}`}
          x={p.x}
          y={p.y}
          r={sz.marker * 0.62}
          tint={tint}
          facingDeg={(am.facing[tint] ?? 0) * 60 + (layout.rotated ? 90 : 0)}
          inRange={inRange.includes(tint)}
        />,
      );
    }
  }
  return <g className="sf-scenario-layer">{out}</g>;
}
