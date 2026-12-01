// Where everything goes on the Starfarers space map. Pure, so it can be
// tested and memoised per board.
//
// Hex mode (the engine's board grid, `starfarers.hexes`): planets sit on their
// hexes, colony sites on their intersections, outposts on their docking
// points; the flight lanes are the grid lines between intersections, so the
// sectors (three-hex trefoils) show as cut-outs as on the printed board. The
// board is long (the Catanian Colonies at the near end, deep space beyond):
// `rotated` turns it a quarter so the colonies are on the left and deep space
// runs right, for landscape windows. Rotation moves positions only, so text
// stays upright.
//
// Graph mode (older states with only `spaceNodes`): each system / outpost is
// put beside its node in the direction with the most free room and drawn
// with a short tether to it.

import type { SfAlienId, StarfarersState } from '@/game/types';

export interface Pt {
  x: number;
  y: number;
}

export interface SystemLayout {
  id: string;
  c: Pt;
  // Graph mode: the node it is tethered to.
  anchor: Pt | null;
  planetR: number;
  // One per engine planet, in planet order.
  planets: Pt[];
  // One per engine site, in site order.
  sites: Pt[];
  siteR: number;
}

export interface OutpostLayout {
  id: SfAlienId;
  c: Pt;
  anchor: Pt | null;
  r: number;
  docks: Pt[];
  dockR: number;
  labelY: number;
}

export interface SectorLayout {
  id: string;
  kind: 'system' | 'outpost' | 'empty';
  hexes: Pt[];
}

export interface SpaceSizes {
  lane: number;
  node: number;
  ship: number;
  label: number;
  marker: number;
}

export interface SpaceLayout {
  mode: 'hex' | 'graph';
  rotated: boolean;
  unit: number;
  hexR: number;
  sizes: SpaceSizes;
  nodes: Record<string, Pt>;
  // Hex centres (hex mode only).
  hexCenters: Record<string, Pt>;
  // Nodes drawn as colony sites or docking points (no plain node dot).
  siteNodes: Set<string>;
  lanes: Array<[string, string]>;
  sectors: SectorLayout[];
  systems: Record<string, SystemLayout>;
  outposts: Record<string, OutpostLayout>;
  box: { x: number; y: number; w: number; h: number };
  shipSpots: (nodeId: string, count: number) => Pt[];
}

type SpaceGraph = Pick<StarfarersState, 'spaceNodes' | 'systems' | 'outposts' | 'hexes'>;

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

function distToSegment(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return dist(p, a);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function median(xs: number[]): number {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)]!;
}

function nearestNeighbourUnit(sf: SpaceGraph, pos: (id: string) => Pt | undefined): number {
  const nearest: number[] = [];
  for (const n of Object.values(sf.spaceNodes)) {
    const p = pos(n.id);
    if (!p) continue;
    let best = Infinity;
    for (const m of n.neighbors) {
      const q = pos(m);
      if (q) best = Math.min(best, dist(p, q));
    }
    if (Number.isFinite(best) && best > 0) nearest.push(best);
  }
  return median(nearest);
}

function uniqueLanes(sf: SpaceGraph, nodes: Record<string, Pt>): Array<[string, string]> {
  const lanes: Array<[string, string]> = [];
  const seen = new Set<string>();
  for (const n of Object.values(sf.spaceNodes)) {
    if (!nodes[n.id]) continue;
    for (const m of n.neighbors) {
      if (!nodes[m]) continue;
      const key = n.id < m ? `${n.id}|${m}` : `${m}|${n.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      lanes.push(n.id < m ? [n.id, m] : [m, n.id]);
    }
  }
  return lanes;
}

function shipSpotsFor(nodes: Record<string, Pt>, spread: number) {
  return (nodeId: string, count: number): Pt[] => {
    const n = nodes[nodeId] ?? { x: 0, y: 0 };
    if (count <= 1) return [{ x: n.x, y: n.y }];
    return Array.from({ length: count }, (_, i) => {
      const ang = -Math.PI / 2 + (i / count) * Math.PI * 2;
      return { x: n.x + Math.cos(ang) * spread, y: n.y + Math.sin(ang) * spread };
    });
  };
}

class Bounds {
  x0 = Infinity;
  y0 = Infinity;
  x1 = -Infinity;
  y1 = -Infinity;
  grow(p: Pt, rx: number, ryTop = rx, ryBottom = rx) {
    this.x0 = Math.min(this.x0, p.x - rx);
    this.x1 = Math.max(this.x1, p.x + rx);
    this.y0 = Math.min(this.y0, p.y - ryTop);
    this.y1 = Math.max(this.y1, p.y + ryBottom);
  }
  box(margin: number) {
    if (!Number.isFinite(this.x0)) return { x: 0, y: 0, w: 100, h: 100 };
    return { x: this.x0 - margin, y: this.y0 - margin, w: this.x1 - this.x0 + 2 * margin, h: this.y1 - this.y0 + 2 * margin };
  }
}

// Is the engine state on the hex board (every planet, site and outpost
// placed)? Otherwise fall back to the graph layout.
export function hasHexBoard(sf: SpaceGraph): boolean {
  const hexes = sf.hexes;
  if (!hexes || Object.keys(hexes).length === 0) return false;
  for (const sys of sf.systems) {
    if (sys.planets.some((p) => !p.hexId || !hexes[p.hexId])) return false;
    if (sys.sites.some((s) => !s.nodeId || !sf.spaceNodes[s.nodeId])) return false;
  }
  return sf.outposts.every((o) => !!sf.spaceNodes[o.nodeId]);
}

// Is the hex board taller than wide (so a landscape window should turn it)?
export function hexBoardIsTall(sf: SpaceGraph): boolean {
  const hs = Object.values(sf.hexes ?? {});
  if (hs.length === 0) return false;
  const xs = hs.map((h) => h.x);
  const ys = hs.map((h) => h.y);
  return Math.max(...ys) - Math.min(...ys) > Math.max(...xs) - Math.min(...xs);
}

export function computeSpaceLayout(sf: SpaceGraph, rotated = false): SpaceLayout {
  return hasHexBoard(sf) ? hexLayout(sf, rotated) : graphLayout(sf);
}

// ---------------------------------------------------------------------------
// Hex mode
// ---------------------------------------------------------------------------

function hexLayout(sf: SpaceGraph, rotated: boolean): SpaceLayout {
  const rot = (p: Pt): Pt => (rotated ? { x: -p.y, y: p.x } : { x: p.x, y: p.y });
  const hexes = sf.hexes!;
  const hexPos: Record<string, Pt> = {};
  for (const h of Object.values(hexes)) hexPos[h.id] = rot({ x: h.x, y: h.y });
  const nodes: Record<string, Pt> = {};
  for (const n of Object.values(sf.spaceNodes)) nodes[n.id] = rot({ x: n.x, y: n.y });

  // The hex side equals the distance between neighbouring intersections.
  const hexR = nearestNeighbourUnit(sf, (id) => nodes[id]) || 30;
  const planetR = hexR * 0.68;
  const siteR = hexR * 0.3;

  const siteNodes = new Set<string>();
  for (const n of Object.values(sf.spaceNodes)) if (n.kind === 'dock') siteNodes.add(n.id);

  const sectorsById = new Map<string, SectorLayout>();
  for (const h of Object.values(hexes)) {
    if (!h.sector) continue;
    const s = sectorsById.get(h.sector.id) ?? { id: h.sector.id, kind: h.sector.kind, hexes: [] };
    s.hexes.push(hexPos[h.id]!);
    sectorsById.set(h.sector.id, s);
  }

  const systems: Record<string, SystemLayout> = {};
  for (const sys of sf.systems) {
    const planets = sys.planets.map((p) => hexPos[p.hexId!]!);
    const sites = sys.sites.map((s) => {
      siteNodes.add(s.nodeId!);
      return nodes[s.nodeId!]!;
    });
    const c = sys.center
      ? rot(sys.center)
      : { x: planets.reduce((a, p) => a + p.x, 0) / planets.length, y: planets.reduce((a, p) => a + p.y, 0) / planets.length };
    systems[sys.id] = { id: sys.id, c, anchor: null, planetR, planets, sites, siteR };
  }

  const outposts: Record<string, OutpostLayout> = {};
  const dockRing = hexR * 1.32;
  for (const out of sf.outposts) {
    const c = nodes[out.nodeId]!;
    const docks = Array.from({ length: 5 }, (_, i) => {
      const ang = Math.PI / 2 + ((i - 2) * Math.PI * 2) / 6;
      return { x: c.x + Math.cos(ang) * dockRing, y: c.y + Math.sin(ang) * dockRing };
    });
    outposts[out.id] = { id: out.id, c, anchor: null, r: hexR * 1.1, docks, dockR: hexR * 0.22, labelY: c.y - hexR * 1.62 };
  }

  const b = new Bounds();
  for (const p of Object.values(hexPos)) b.grow(p, hexR);
  const box = b.box(hexR * 0.15);

  return {
    mode: 'hex',
    rotated,
    unit: hexR,
    hexR,
    sizes: { lane: hexR * 0.035, node: hexR * 0.085, ship: hexR * 1.0, label: hexR * 0.36, marker: hexR },
    nodes,
    hexCenters: hexPos,
    siteNodes,
    lanes: uniqueLanes(sf, nodes),
    sectors: [...sectorsById.values()],
    systems,
    outposts,
    box,
    shipSpots: shipSpotsFor(nodes, hexR * 0.3),
  };
}

// ---------------------------------------------------------------------------
// Graph mode
// ---------------------------------------------------------------------------

interface Placed {
  c: Pt;
  r: number;
}

function graphLayout(sf: SpaceGraph): SpaceLayout {
  const nodes: Record<string, Pt> = {};
  for (const n of Object.values(sf.spaceNodes)) nodes[n.id] = { x: n.x, y: n.y };
  const nodeList = Object.entries(nodes);
  const unit = nearestNeighbourUnit(sf, (id) => nodes[id]) || 110;
  const lanes = uniqueLanes(sf, nodes);

  const xs = nodeList.map(([, p]) => p.x);
  const ys = nodeList.map(([, p]) => p.y);
  const field = { x0: Math.min(...xs, 0), x1: Math.max(...xs, 0), y0: Math.min(...ys, 0), y1: Math.max(...ys, 0) };
  const slack = unit * 0.2;
  const placed: Placed[] = [];
  const nodeClearance = unit * 0.13;

  // Beside the node, in the direction with the most free room.
  const place = (anchorId: string, r: number): Pt => {
    const anchor = nodes[anchorId] ?? { x: 0, y: 0 };
    let best: { p: Pt; score: number } | null = null;
    const minD = r + unit * 0.06 + nodeClearance * 0.6;
    for (const k of [0, 1, 2, 3]) {
      const d = minD + k * unit * 0.1;
      for (let a = 0; a < 24; a++) {
        const ang = (a / 24) * Math.PI * 2;
        const p = { x: anchor.x + Math.cos(ang) * d, y: anchor.y + Math.sin(ang) * d };
        let nodeClear = Infinity;
        for (const [id, q] of nodeList) {
          if (id !== anchorId) nodeClear = Math.min(nodeClear, dist(p, q) - r - nodeClearance);
        }
        let itemClear = Infinity;
        for (const it of placed) itemClear = Math.min(itemClear, dist(p, it.c) - r - it.r - unit * 0.03);
        let laneClear = Infinity;
        for (const [a1, b1] of lanes) {
          if (a1 !== anchorId && b1 !== anchorId) laneClear = Math.min(laneClear, distToSegment(p, nodes[a1]!, nodes[b1]!) - r);
        }
        const outside =
          Math.max(0, field.x0 - slack - (p.x - r)) +
          Math.max(0, p.x + r - (field.x1 + slack)) +
          Math.max(0, field.y0 - slack - (p.y - r)) +
          Math.max(0, p.y + r - (field.y1 + slack));
        const clear = Math.min(nodeClear, itemClear);
        const score =
          Math.min(clear, unit * 0.25) +
          Math.min(0, clear) * 2 +
          0.3 * Math.min(0, Number.isFinite(laneClear) ? laneClear : 0) -
          0.55 * outside -
          0.12 * (d - minD);
        if (!best || score > best.score + 1e-6) best = { p, score };
      }
    }
    placed.push({ c: best!.p, r });
    return best!.p;
  };

  const planetR = unit * 0.165;
  const ringD = planetR * 1.2;
  const siteR = planetR * 0.46;
  const k = planetR + siteR + unit * 0.012;
  const siteD = (ringD + Math.sqrt(Math.max(0, ringD * ringD - 4 * (ringD * ringD - k * k)))) / 2;
  const systemR = Math.max(ringD + planetR, siteD + siteR) + unit * 0.01;
  const deg = Math.PI / 180;
  const planetAng = [60, 180, 300];

  const systems: Record<string, SystemLayout> = {};
  for (const sys of [...sf.systems].sort((a, b) => Number(b.isHome) - Number(a.isHome))) {
    const anchor = nodes[sys.nodeId] ?? { x: 0, y: 0 };
    const c = place(sys.nodeId, systemR);
    const phi = Math.atan2(anchor.y - c.y, anchor.x - c.x);
    const at = (ang: number, d: number): Pt => ({ x: c.x + Math.cos(ang) * d, y: c.y + Math.sin(ang) * d });
    const planets = planetAng.map((a) => at(phi + a * deg, ringD));
    const sites = sys.sites.map((site, i) => {
      const [a, b] = site.planetIndices ?? [i % 3, (i + 1) % 3];
      let mid = (planetAng[a % 3]! + planetAng[b % 3]!) / 2;
      if (Math.abs(planetAng[a % 3]! - planetAng[b % 3]!) > 180) mid += 180;
      return at(phi + mid * deg, siteD);
    });
    systems[sys.id] = { id: sys.id, c, anchor, planetR, planets, sites, siteR };
  }

  const outpostR = unit * 0.4;
  const outposts: Record<string, OutpostLayout> = {};
  for (const out of sf.outposts) {
    const anchor = nodes[out.nodeId] ?? { x: 0, y: 0 };
    const c = place(out.nodeId, outpostR);
    const docks = Array.from({ length: 5 }, (_, i) => {
      const ang = ((150 - i * 30) * Math.PI) / 180;
      return { x: c.x + Math.cos(ang) * outpostR * 0.78, y: c.y + Math.sin(ang) * outpostR * 0.78 };
    });
    outposts[out.id] = { id: out.id, c, anchor, r: outpostR, docks, dockR: outpostR * 0.15, labelY: c.y + outpostR * 1.14 };
  }

  const b = new Bounds();
  for (const [, p] of nodeList) b.grow(p, unit * 0.2);
  for (const s of Object.values(systems)) b.grow(s.c, systemR + 4);
  for (const o of Object.values(outposts)) b.grow(o.c, outpostR + 6, outpostR + 4, outpostR + unit * 0.2);

  return {
    mode: 'graph',
    rotated: false,
    unit,
    hexR: unit * 0.3,
    sizes: { lane: unit * 0.014, node: unit * 0.04, ship: unit * 0.32, label: unit * 0.088, marker: unit * 0.3 },
    nodes,
    hexCenters: {},
    siteNodes: new Set(),
    lanes,
    sectors: [],
    systems,
    outposts,
    box: b.box(unit * 0.12),
    shipSpots: shipSpotsFor(nodes, unit * 0.11),
  };
}
