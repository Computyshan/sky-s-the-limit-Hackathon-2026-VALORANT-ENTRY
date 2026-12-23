import { createContext, type ReactNode, type RefObject, useCallback, useContext, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { GameMap } from "./api";

/** x and y are the map position in the middle of the stage (0-1000), rot is in degrees. */
export type View = { x: number; y: number; zoom: number; rot: number };
const HOME: View = { x: 500, y: 500, zoom: 1, rot: 0 };
const ZOOM = [0.8, 10] as const;
const NONE: [number, number][] = [];
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

/** Kept per map above the tabs, so a map stays turned the way the coach left it. */
type Shared = { views: Record<string, View>; setViews: (f: (v: Record<string, View>) => Record<string, View>) => void; labels: boolean; setLabels: (on: boolean) => void };
const SharedViews = createContext<Shared | null>(null);
export function MapViews({ children }: { children: ReactNode }) {
  const [views, setViews] = useState<Record<string, View>>({});
  const [labels, setLabels] = useState(true);
  return <SharedViews.Provider value={useMemo(() => ({ views, setViews, labels, setLabels }), [views, labels])}>{children}</SharedViews.Provider>;
}

/** `px` is how many map units one screen pixel covers before zooming. */
const Lens = createContext({ zoom: 1, rot: 0, px: 1 });
export const useLens = () => useContext(Lens);

/** Something pinned to a map position. Its children are drawn in screen pixels, and stay upright and readable while the map turns and zooms. */
export function At({ u, v, children, ...g }: { u: number; v: number; children: ReactNode } & React.SVGProps<SVGGElement>) {
  const { zoom, rot, px } = useLens();
  return <g {...g}><g className="at" data-at={`${u * 1000},${v * 1000}`} style={{ transform: `translate(${u * 1000}px, ${v * 1000}px) rotate(${-rot}deg) scale(${px * zoom ** -0.8})` }}>{children}</g></g>;
}

export type Edit = { down: (u: number, v: number, e: React.PointerEvent) => boolean; move: (u: number, v: number) => void; up: () => void; cancel: () => void; /** A right click that didn't turn the map. */ right: (on: Element) => void };
/** `look` gives how far the map is turned now, in degrees, and how much of the map one screen pixel covers. `showAll` zooms out to the whole map, without turning it, and returns a way back. */
export type StageHandle = { svg: SVGSVGElement; look: () => { rot: number; unit: number }; showAll: () => () => void };

const turn = (x: number, y: number, deg: number) => {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return [x * c - y * s, x * s + y * c] as const;
};
/** From a point in the svg's own 1000 x 1000 box to a map position, and the view that puts a map position under a point. */
const toMap = (p: readonly [number, number], w: View) => { const [dx, dy] = turn(p[0] - 500, p[1] - 500, -w.rot); return [w.x + dx / w.zoom, w.y + dy / w.zoom] as const; };
const hold = (m: readonly [number, number], p: readonly [number, number], zoom: number, rot: number): View => {
  const [dx, dy] = turn(p[0] - 500, p[1] - 500, -rot);
  return { x: clamp(m[0] - dx / zoom, 0, 1000), y: clamp(m[1] - dy / zoom, 0, 1000), zoom, rot };
};

export default function MapStage({ map, under, children, toolbar, caption, avoid = NONE, tagged = [], focus, place, onPlace, edit, cursor, full: fullTarget, handle }: {
  map: GameMap; under?: ReactNode; children?: ReactNode; toolbar?: ReactNode; caption?: ReactNode; avoid?: [number, number][]; /** Places already named by a pin. */ tagged?: (string | undefined)[];
  /** The open pin, null when none is, undefined while that isn't known yet. When it changes and is out of sight, the map moves to it. */ focus?: [number, number] | null; /** Makes place names clickable. */ onPlace?: (name: string) => void; place?: string;
  edit?: Edit; cursor?: string; full?: RefObject<HTMLElement | null>; handle?: RefObject<StageHandle | null>;
}) {
  const shared = useContext(SharedViews)!;
  const view = shared.views[map.name] ?? HOME;
  const latest = useRef(view);
  latest.current = view;
  const box = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const [glide, setGlide] = useState(false);
  const [grab, setGrab] = useState(false);
  const [full, setFull] = useState(false);
  const [px, setPx] = useState(1.4);

  const { setViews } = shared;
  const set = useCallback((next: View, smooth = false) => {
    latest.current = next;
    setGlide(smooth);
    setViews((all) => ({ ...all, [map.name]: next }));
  }, [map.name, setViews]);
  useImperativeHandle(handle, () => ({
    svg: svg.current!,
    look: () => ({ rot: latest.current.rot, unit: px / latest.current.zoom / 1000 }),
    showAll: () => { const was = latest.current; flushSync(() => set({ ...HOME, rot: was.rot })); return () => set(was); },
  }), [set, px]);

  useEffect(() => {
    const seen = new ResizeObserver(([e]) => { const size = Math.min(e.contentRect.width, e.contentRect.height); if (size) setPx(1000 / size); });
    seen.observe(svg.current!);
    return () => seen.disconnect();
  }, []);

  const [fu, fv] = focus ?? [];
  const known = focus !== undefined, arrived = useRef(false);
  useEffect(() => {
    // Not on arrival: the coach may have left the map where it is on purpose.
    if (!known) return;
    if (!arrived.current) { arrived.current = true; return; }
    if (fu === undefined) return;
    const w = latest.current, r = svg.current!.getBoundingClientRect(), unit = 1000 / Math.min(r.width, r.height);
    const [x, y] = turn((fu * 1000 - w.x) * w.zoom, (fv! * 1000 - w.y) * w.zoom, w.rot);
    if (r.width && (Math.abs(x) > (r.width / 2 - 40) * unit || Math.abs(y) > (r.height / 2 - 40) * unit)) set({ ...w, x: fu * 1000, y: fv! * 1000 }, true);
  }, [known, fu, fv, set]);

  // ---- pointer: drag to move, Shift or right button to turn, two fingers for everything
  const local = (e: { clientX: number; clientY: number }) => {
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.current!.getScreenCTM()!.inverse());
    return [p.x, p.y] as const;
  };
  const uv = (e: { clientX: number; clientY: number }) => { const [x, y] = toMap(local(e), latest.current); return [clamp(x / 1000, 0, 1), clamp(y / 1000, 0, 1)] as const; };
  const fingers = useRef(new Map<number, readonly [number, number]>());
  const act = useRef<{ mode: "pan" | "turn" | "edit" | "pinch"; from: readonly [number, number]; view: View; moved: boolean; dist?: number; angle?: number } | null>(null);
  const dragged = useRef(false);
  const pair = () => {
    const [a, b] = [...fingers.current.values()];
    return { mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as const, dist: Math.hypot(b[0] - a[0], b[1] - a[1]), angle: (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI };
  };

  const down = (e: React.PointerEvent) => {
    const p = local(e);
    fingers.current.set(e.pointerId, p);
    dragged.current = false;
    if (fingers.current.size === 2) {
      if (act.current?.mode === "edit") edit?.cancel();
      const { mid, dist, angle } = pair();
      act.current = { mode: "pinch", from: mid, view: latest.current, moved: true, dist, angle };
      fingers.current.forEach((_, id) => svg.current!.setPointerCapture(id));
    } else if (fingers.current.size === 1) {
      const base = { from: p, view: latest.current, moved: false };
      if (e.button === 2 || (e.button === 0 && e.shiftKey)) act.current = { mode: "turn", ...base };
      else if (e.button === 0 && edit?.down(...uv(e), e)) { act.current = { mode: "edit", ...base }; svg.current!.setPointerCapture(e.pointerId); }
      else act.current = { mode: "pan", ...base };
    }
  };
  const move = (e: React.PointerEvent) => {
    const a = act.current;
    if (!a || !fingers.current.has(e.pointerId)) return;
    const p = local(e);
    fingers.current.set(e.pointerId, p);
    if (a.mode === "edit") return edit?.move(...uv(e));
    if (a.mode === "pinch") {
      if (fingers.current.size < 2) return;
      const { mid, dist, angle } = pair();
      const twist = ((angle - a.angle! + 540) % 360) - 180;
      const zoom = clamp(a.view.zoom * (dist / a.dist!), ...ZOOM);
      return set(hold(toMap(a.from, a.view), mid, zoom, a.view.rot + (Math.abs(twist) > 8 ? twist - Math.sign(twist) * 8 : 0)));
    }
    if (!a.moved && Math.hypot(p[0] - a.from[0], p[1] - a.from[1]) < 5 * px) return;
    if (!a.moved) { a.moved = dragged.current = true; setGrab(true); svg.current!.setPointerCapture(e.pointerId); }
    if (a.mode === "pan") return set(hold(toMap(a.from, a.view), p, a.view.zoom, a.view.rot));
    const angle = (q: readonly [number, number]) => (Math.atan2(q[1] - 500, q[0] - 500) * 180) / Math.PI;
    set({ ...a.view, rot: a.view.rot + angle(p) - angle(a.from) });
  };
  const up = (e: React.PointerEvent) => {
    if (!fingers.current.delete(e.pointerId)) return;
    if (act.current?.mode === "edit") edit?.up();
    if (act.current?.mode === "turn" && !act.current.moved && e.button === 2) edit?.right(e.target as Element);
    // Lifting one of two fingers carries on as a drag with the other.
    const [left] = fingers.current.values();
    act.current = left ? { mode: "pan", from: left, view: latest.current, moved: true } : null;
    if (!left) setGrab(false);
  };

  // ---- wheel, buttons and keys
  const zoomBy = useCallback((by: number, at: readonly [number, number] = [500, 500], smooth = true) => {
    const w = latest.current, zoom = clamp(w.zoom * by, ...ZOOM);
    set(hold(toMap(at, w), at, zoom, w.rot), smooth);
  }, [set]);
  useEffect(() => {
    const el = svg.current!;
    // Added by hand because React's wheel listener can't stop the page from scrolling.
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const by = e.deltaY * (e.deltaMode === 1 ? 24 : 1) * (e.ctrlKey ? 4 : 1);
      zoomBy(Math.exp(-clamp(by, -240, 240) * 0.0016), local(e), false);
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [zoomBy]);
  const rotate = (dir: 1 | -1) => { const w = latest.current; set({ ...w, rot: (dir > 0 ? Math.floor(w.rot / 90 + 1.001) : Math.ceil(w.rot / 90 - 1.001)) * 90 }, true); };
  const reset = () => set({ ...HOME, rot: Math.round(latest.current.rot / 360) * 360 }, true);

  const target = () => fullTarget?.current ?? box.current!;
  useEffect(() => {
    const changed = () => setFull(document.fullscreenElement === target());
    document.addEventListener("fullscreenchange", changed);
    return () => document.removeEventListener("fullscreenchange", changed);
  }, []);
  // Safari on iPhone can't make a page element full screen, so there the map covers the page instead.
  useEffect(() => { const el = target(); el.classList.toggle("covers", full && document.fullscreenElement !== el); return () => el.classList.remove("covers"); }, [full]);
  const toggleFull = async () => {
    if (full) { if (document.fullscreenElement) await document.exitFullscreen(); setFull(false); return; }
    try { await target().requestFullscreen(); } catch { setFull(true); }
  };
  const key = (e: React.KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const w = latest.current, step = 80 / w.zoom;
    const pan = (dx: number, dy: number) => { const [x, y] = turn(dx * step, dy * step, -w.rot); set({ ...w, x: clamp(w.x + x, 0, 1000), y: clamp(w.y + y, 0, 1000) }, true); };
    const keys: Record<string, () => void> = {
      "+": () => zoomBy(1.5), "=": () => zoomBy(1.5), "-": () => zoomBy(1 / 1.5), "0": reset, "[": () => rotate(-1), "]": () => rotate(1), f: toggleFull,
      ArrowLeft: () => pan(-1, 0), ArrowRight: () => pan(1, 0), ArrowUp: () => pan(0, -1), ArrowDown: () => pan(0, 1),
    };
    if (e.key === "Escape" && full && !document.fullscreenElement) return setFull(false);
    if (keys[e.key]) { e.preventDefault(); keys[e.key](); }
  };

  const lens = useMemo(() => ({ zoom: view.zoom, rot: view.rot, px }), [view.zoom, view.rot, px]);
  const names = useMemo(() => (shared.labels ? fitLabels(map, lens, avoid) : []), [shared.labels, map, lens, avoid]);
  const moved = view.zoom !== 1 || view.rot % 360 !== 0 || view.x !== 500 || view.y !== 500;
  return (
    <div className="stage" ref={box} style={map.scene ? { "--scene": `url(${map.scene})` } as React.CSSProperties : undefined}>
      <svg ref={svg} viewBox="0 0 1000 1000" className={`map ${glide ? "glide" : ""} ${grab ? "grab" : ""}`} tabIndex={0} role="group" style={{ cursor: grab ? undefined : cursor, touchAction: edit || full || view.zoom > 1 ? "none" : "pan-y" }}
        aria-label={`${map.name} map. Plus and minus zoom, square brackets turn, arrow keys move, 0 resets, F is full screen.`}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={key}
        onClickCapture={(e) => { if (dragged.current) { e.stopPropagation(); dragged.current = false; } }} onContextMenu={(e) => e.preventDefault()}>
        <g className="world" style={{ transform: `translate(500px, 500px) rotate(${view.rot}deg) scale(${view.zoom}) translate(${-view.x}px, ${-view.y}px)` }}>
          <image href={map.floor ?? map.img} width="1000" height="1000" className="ground" />
          {under}
          <Lens.Provider value={lens}>
            {names.map((z) => (z.name === place || !tagged.includes(z.name)) && (
              <At key={z.name + z.uv[0]} u={z.uv[0]} v={z.uv[1]} className={`callout ${z.name.endsWith(" Site") ? "site" : ""} ${onPlace ? "hit" : ""} ${z.name === place ? "on" : ""}`} onClick={onPlace && (() => onPlace(z.name))}>
                {onPlace && <><title>{z.name === place ? "Show every place" : `Show only ${z.name}`}</title><rect x={-z.name.length * 3.6 - 8} y="-12" width={z.name.length * 7.2 + 16} height="24" rx="5" /></>}<text dy="4">{z.name}</text>
              </At>
            ))}
            {children}
          </Lens.Provider>
        </g>
      </svg>
      {toolbar && <div className="stagebar">{toolbar}</div>}
      <div className="controls" role="group" aria-label="Map view">
        <Control name="Zoom in" onClick={() => zoomBy(1.5)} d="M12 5v14M5 12h14" />
        <Control name="Zoom out" onClick={() => zoomBy(1 / 1.5)} d="M5 12h14" />
        <Control name="Rotate left" onClick={() => rotate(-1)} d="M4 4v5h5M4.6 9A8 8 0 1 1 4 13" />
        <Control name="Rotate right" onClick={() => rotate(1)} d="M20 4v5h-5M19.4 9A8 8 0 1 0 20 13" />
        <Control name="Reset view" onClick={reset} disabled={!moved} d="M12 3v4M12 17v4M3 12h4M17 12h4M12 12h.01" />
        <Control name={shared.labels ? "Hide place names" : "Show place names"} pressed={shared.labels} onClick={() => shared.setLabels(!shared.labels)} d="M5 6V5h14v1M12 5v14M9 19h6" />
        <Control name={full ? "Exit full screen" : "Full screen"} onClick={toggleFull} d={full ? "M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" : "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"} />
      </div>
      {full && !fullTarget && caption && <div className="caption">{caption}</div>}
    </div>
  );
}

function Control({ name, d, onClick, disabled, pressed }: { name: string; d: string; onClick: () => void; disabled?: boolean; pressed?: boolean }) {
  return (
    <button aria-label={name} title={name} onClick={onClick} disabled={disabled} aria-pressed={pressed}>
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
    </button>
  );
}

/** Only the place names that fit without touching each other: sites first, then spawns. Zooming in makes room for the rest. */
function fitLabels(map: GameMap, { zoom, rot, px }: { zoom: number; rot: number; px: number }, avoid: [number, number][]) {
  const spot = ([u, v]: [number, number]) => { const [x, y] = turn(u * 1000, v * 1000, rot); return [(x * zoom) / px, (y * zoom) / px] as const; };
  const grow = zoom ** 0.2;
  const taken = avoid.map((p) => ({ at: spot(p), w: 36 * grow, h: 36 * grow }));
  const rank = (n: string) => (n.endsWith(" Site") ? 0 : n.endsWith("Spawn") ? 1 : 2);
  return [...map.zones].sort((a, b) => rank(a.name) - rank(b.name)).filter((z) => {
    const at = spot(z.uv), w = (z.name.length * 6.6 + 12) * grow, h = 20 * grow;
    if (rank(z.name) && taken.some((t) => Math.abs(t.at[0] - at[0]) < (t.w + w) / 2 && Math.abs(t.at[1] - at[1]) < (t.h + h) / 2)) return false;
    taken.push({ at, w, h });
    return true;
  });
}
