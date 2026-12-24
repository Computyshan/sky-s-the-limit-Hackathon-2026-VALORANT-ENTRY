import { type CSSProperties, useContext, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { Go, Route } from "./App";
import { type Meta, type Report, useApi } from "./api";
import { morph } from "./move";
import { Ways } from "./Nav";
import { onMap } from "./Switch";
import { day, nearest, Status } from "./ui";

/** From this many maps on, the row goes round. With fewer, a poster would be seen crossing from one end to the other. */
const ROUND = 6;
/** How far apart posters are, as a share of their width. The same number is in styles.css. */
const GAP = 0.6;

/** The maps as posters. The one in the middle is the one Enter or a click opens, and the row takes on its colour. */
export default function Carousel({ meta, route, go, close }: { meta: Meta; route: Route; go: Go; close: () => void }) {
  const { team, event, patch, since, until } = route;
  const { data, error, loading, retry } = useApi<Report>("report", { team, event, patch, since, until });
  const maps = useMemo(() => {
    const played = data?.maps.map((m) => ({ id: m.map, played: m.played, last: m.last })) ?? [];
    // The plan board can be on a map they never played.
    return !data || played.some((m) => m.id === route.map) ? played : [{ id: route.map, played: 0, last: "" }, ...played];
  }, [data, route.map]);
  const all = useContext(Ways).maps;
  const count = maps.length, round = count >= ROUND;
  const [moved, setMoved] = useState<number>();
  const [drag, setDrag] = useState(0);
  const box = useRef<HTMLDialogElement>(null), row = useRef<HTMLUListElement>(null);
  const pos = moved ?? Math.max(0, maps.findIndex((m) => m.id === route.map));
  const active = count ? ((pos % count) + count) % count : 0;
  const step = (by: number) => setMoved(round ? pos + by : Math.max(0, Math.min(count - 1, pos + by)));
  /** How many posters away from the middle, by the shortest way. */
  const away = (i: number, from: number) => (round ? ((((i - from + count / 2) % count) + count) % count) - count / 2 : i - from);

  useEffect(() => { box.current!.showModal(); }, []);
  const middle = () => row.current?.querySelector<HTMLElement>('[tabindex="0"]');
  useEffect(() => { if (count) middle()?.focus({ preventScroll: true }); }, [count]);

  // Only the carousel takes on the colour while browsing. The whole app behind it would have to be drawn again for every step of the fade.
  const now = meta.maps[count ? maps[active].id : route.map].hue ?? 240, hue = useRef(now);
  hue.current = nearest(hue.current, now);

  const open = (from: HTMLElement, map: string) => {
    if (map === route.map) return box.current!.close();
    // The header's painting has this name too, and only one picture can have it at a time.
    const scene = document.querySelector<HTMLElement>(".scout > header .scene");
    if (scene) scene.style.viewTransitionName = "none";
    morph(from, "scene", () => {
      if (scene) scene.style.viewTransitionName = "";
      flushSync(() => { close(); go(onMap(map), true); });
      document.querySelector<HTMLElement>(".mapbtn")?.focus();
    });
  };

  const keys = (e: React.KeyboardEvent) => {
    // The plan board listens for keys on the whole window.
    e.stopPropagation();
    const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!by || e.ctrlKey || e.metaKey || e.altKey || !count) return;
    e.preventDefault();
    flushSync(() => step(by));
    middle()?.focus({ preventScroll: true });
  };

  // ---- swipe, and the wheel one poster at a time
  const held = useRef<{ id: number; x: number; at: number; wide: number; moved: boolean } | null>(null);
  const dragged = useRef(false);
  const down = (e: React.PointerEvent) => {
    dragged.current = false;
    if (e.button || count < 2 || held.current) return;
    held.current = { id: e.pointerId, x: e.clientX, at: e.timeStamp, wide: row.current!.querySelector("li")!.offsetWidth * GAP, moved: false };
  };
  const slide = (e: React.PointerEvent) => {
    const h = held.current;
    if (!h || h.id !== e.pointerId) return;
    if (!h.moved && Math.abs(e.clientX - h.x) < 6) return;
    if (!h.moved) { h.moved = dragged.current = true; row.current!.setPointerCapture(e.pointerId); }
    setDrag((h.x - e.clientX) / h.wide);
  };
  const drop = (e: React.PointerEvent) => {
    const h = held.current;
    if (!h || h.id !== e.pointerId) return;
    held.current = null;
    setDrag(0);
    if (!h.moved || e.type === "pointercancel") return;
    const far = (h.x - e.clientX) / h.wide, flick = e.timeStamp - h.at < 260 && Math.abs(far) > 0.12;
    step(Math.round(far) || (flick ? Math.sign(far) : 0));
  };
  useEffect(() => {
    const el = row.current;
    // Added by hand because React's touch listener can't stop the page from scrolling. A quick flick would otherwise be taken over by the browser halfway.
    const stay = (e: TouchEvent) => { if (e.cancelable) e.preventDefault(); };
    el?.addEventListener("touchmove", stay, { passive: false });
    return () => el?.removeEventListener("touchmove", stay);
  }, [count]);
  const wheel = useRef({ sum: 0, at: 0, last: 0 });
  const roll = (e: React.WheelEvent) => {
    const w = wheel.current, d = (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) * (e.deltaMode === 1 ? 24 : 1);
    if (e.timeStamp - w.last > 200) w.sum = 0;
    w.last = e.timeStamp;
    w.sum += d;
    if (Math.abs(w.sum) < 50 || e.timeStamp - w.at < 240) return;
    step(Math.sign(w.sum));
    w.sum = 0; w.at = e.timeStamp;
  };

  const end = (dir: -1 | 1) => count < 2 || (!round && (dir < 0 ? pos <= 0 : pos >= count - 1));
  return (
    <dialog ref={box} className="carousel" style={{ "--hue": hue.current } as CSSProperties} aria-labelledby="carousel" onClose={close} onKeyDown={keys} onClick={(e) => { if (e.target === e.currentTarget) box.current!.close(); }}>
      <div>
        <div className="reelhead"><h2 id="carousel">Change map</h2><button onClick={() => box.current!.close()}>Close</button></div>
        <Status loading={loading && !data} error={error} retry={retry} />
        {!!count && <>
          <div className="reel">
            <ul ref={row} className={drag ? "held" : undefined} onPointerDown={down} onPointerMove={slide} onPointerUp={drop} onPointerCancel={drop} onWheel={roll} onClickCapture={(e) => { if (dragged.current) { e.stopPropagation(); dragged.current = false; } }}>
              {maps.map((m, i) => {
                const map = meta.maps[m.id], o = away(i, pos + drag), here = i === active;
                return (
                  <li key={m.id} className={Math.abs(o) > 2.4 ? "far" : undefined} style={{ "--hue": map.hue ?? 240, "--o": o, "--d": Math.abs(o), zIndex: 50 - Math.round(Math.abs(o) * 10) } as CSSProperties}>
                    <button className="mapcard" tabIndex={here ? 0 : -1} aria-current={m.id === route.map || undefined} onClick={(e) => (here ? open(e.currentTarget, m.id) : setMoved(pos + away(i, pos)))}>
                      <img src={map.scene ?? map.banner ?? map.img} alt="" draggable={false} />
                      <span><b>{map.name}</b><small>{m.id === route.map ? "Open now" : `Last played ${day(m.last)}`}</small></span>
                      <strong>{m.played}<small>{m.played === 1 ? "time" : "times"}</small></strong>
                    </button>
                  </li>
                );
              })}
            </ul>
            <button className="turn" aria-label="Previous map" disabled={end(-1)} onClick={() => step(-1)}><svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg></button>
            <button className="turn" aria-label="Next map" disabled={end(1)} onClick={() => step(1)}><svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg></button>
          </div>
          <p className="unseen" aria-live="polite">{meta.maps[maps[active].id].name}, {active + 1} of {count}</p>
        </>}
        {(data || error) && <div className="reelfoot"><button className="link" onClick={all}>All maps and match summary</button></div>}
      </div>
    </dialog>
  );
}
