// Drag-to-pan, pinch / wheel zoom and +/−/recenter buttons for the space
// map, as on the island board (Board.tsx): the map claims every touch drag
// (touch-action: none), and a drag never also fires a click on the map.

import { useEffect, useRef, useState, type ReactNode } from 'react';

type Point = { x: number; y: number };
type View = { zoom: number; pan: Point };
type Gesture =
  | { kind: 'pan'; start: Point; startPan: Point; dragging: boolean }
  | { kind: 'pinch'; startDist: number; startMid: Point; startView: View; origin: Point };

const HOME: View = { zoom: 1, pan: { x: 0, y: 0 } };
const MIN_ZOOM = 0.6;
const MAX_ZOOM = 4;
const DRAG_PX = 4;

const clamp = (z: number) => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z));
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const midpoint = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

function capture(el: Element, id: number) {
  try {
    el.setPointerCapture(id);
  } catch {
    /* the pointer is already gone */
  }
}
function release(el: Element, id: number) {
  try {
    if (el.hasPointerCapture(id)) el.releasePointerCapture(id);
  } catch {
    /* ignore */
  }
}

export function SpacePanZoom({ children, className = '' }: { children: ReactNode; className?: string }) {
  const [view, setViewState] = useState<View>(HOME);
  const viewRef = useRef(view);
  const setView = (v: View) => {
    viewRef.current = v;
    setViewState(v);
  };
  const zoomBy = (f: number) => setView({ ...viewRef.current, zoom: clamp(viewRef.current.zoom * f) });

  const wrapRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, Point>());
  const gesture = useRef<Gesture | null>(null);
  const justDragged = useRef(false);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      setView({ ...viewRef.current, zoom: clamp(viewRef.current.zoom * (1 - e.deltaY * 0.0015)) });
    };
    const stop = (e: Event) => e.preventDefault();
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('gesturestart', stop);
    el.addEventListener('gesturechange', stop);
    return () => {
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('gesturestart', stop);
      el.removeEventListener('gesturechange', stop);
    };
  }, []);

  const origin = (): Point => {
    const wrap = wrapRef.current!.getBoundingClientRect();
    const inner = innerRef.current!;
    return { x: wrap.left + inner.offsetLeft + inner.offsetWidth / 2, y: wrap.top + inner.offsetTop + inner.offsetHeight / 2 };
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    // Buttons floating over the map keep their own clicks.
    if ((e.target as Element).closest('.sf-zoom-ctrls')) return;
    const ps = pointers.current;
    if (ps.size >= 2) return;
    ps.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ps.size === 1) {
      gesture.current = { kind: 'pan', start: { x: e.clientX, y: e.clientY }, startPan: viewRef.current.pan, dragging: false };
      return;
    }
    for (const id of ps.keys()) capture(e.currentTarget, id);
    const [a, b] = [...ps.values()];
    gesture.current = { kind: 'pinch', startDist: Math.max(1, distance(a!, b!)), startMid: midpoint(a!, b!), startView: viewRef.current, origin: origin() };
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const ps = pointers.current;
    const g = gesture.current;
    if (!g || !ps.has(e.pointerId)) return;
    ps.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (g.kind === 'pinch') {
      const [a, b] = [...ps.values()];
      const { startView: sv, startMid: m0, origin: o } = g;
      const zoom = clamp((sv.zoom * distance(a!, b!)) / g.startDist);
      const m = midpoint(a!, b!);
      const k = zoom / sv.zoom;
      setView({ zoom, pan: { x: m.x - o.x - k * (m0.x - o.x - sv.pan.x), y: m.y - o.y - k * (m0.y - o.y - sv.pan.y) } });
      return;
    }
    const dx = e.clientX - g.start.x;
    const dy = e.clientY - g.start.y;
    if (!g.dragging) {
      if (Math.hypot(dx, dy) < DRAG_PX) return;
      g.dragging = true;
      capture(e.currentTarget, e.pointerId);
    }
    setView({ ...viewRef.current, pan: { x: g.startPan.x + dx, y: g.startPan.y + dy } });
  };

  const endPointer = (e: React.PointerEvent<HTMLDivElement>) => {
    const ps = pointers.current;
    if (!ps.delete(e.pointerId)) return;
    release(e.currentTarget, e.pointerId);
    const g = gesture.current;
    if (ps.size === 1) {
      const [rest] = [...ps.values()];
      gesture.current = { kind: 'pan', start: rest!, startPan: viewRef.current.pan, dragging: true };
      return;
    }
    gesture.current = null;
    if (g && (g.kind === 'pinch' || g.dragging)) {
      justDragged.current = true;
      window.setTimeout(() => {
        justDragged.current = false;
      }, 0);
    }
  };

  const onClickCapture = (e: React.MouseEvent<HTMLDivElement>) => {
    if (justDragged.current) {
      e.stopPropagation();
      e.preventDefault();
    }
  };

  const g = gesture.current;
  return (
    <div
      className={`sf-pan-wrap ${className}`}
      ref={wrapRef}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endPointer}
      onPointerCancel={endPointer}
      onClickCapture={onClickCapture}
    >
      <div
        className="sf-pan-inner"
        ref={innerRef}
        style={{
          transform: `translate(${view.pan.x}px, ${view.pan.y}px) scale(${view.zoom})`,
          cursor: g && (g.kind === 'pinch' || g.dragging) ? 'grabbing' : undefined,
        }}
      >
        {children}
      </div>
      <div className="sf-zoom-ctrls" aria-label="Map view controls">
        <button type="button" className="sf-zoom-btn" onClick={() => zoomBy(1.25)} title="Zoom in" aria-label="Zoom in">
          +
        </button>
        <button type="button" className="sf-zoom-btn" onClick={() => zoomBy(0.8)} title="Zoom out" aria-label="Zoom out">
          −
        </button>
        <button type="button" className="sf-zoom-btn" onClick={() => setView(HOME)} title="Recenter the map" aria-label="Recenter the map">
          ⊙
        </button>
      </div>
    </div>
  );
}
