import { type ReactNode, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { Count, Heat, Meta, Rate, Spot, Strength, Team } from "./api";
import { type Gap, spread } from "./gaps";
import { At, useLens } from "./MapStage";

export const SIDES: Record<string, string> = { defender: "Defense", attacker: "Attack" };
const STRENGTH: Record<Strength, [string, string]> = {
  strong: ["Strong evidence", "At least 30 rounds, and true at least 40% of the time even allowing for luck"],
  fair: ["Fair evidence", "At least 15 rounds, and true at least 20% of the time even allowing for luck"],
  thin: ["Thin evidence", "Few rounds or a weak pattern. Check the footage before relying on it"],
};

export const pct = (r: Rate) => (r.pct === null ? "–" : `${r.pct}%`);

export function Evidence({ level }: { level: Strength }) {
  const [name, why] = STRENGTH[level];
  return <span className={`evidence ${level}`} title={why}><i /><i /><i />{name}</span>;
}

const LASTS: Record<Strength, string> = { strong: "Likely to last", fair: "May last", thin: "Early sign" };
/** How likely a habit is to still be there, from the backtest. */
export function Lasts({ level }: { level: Strength }) {
  return <span className={`evidence ${level}`}><i /><i /><i />{LASTS[level]}</span>;
}

export const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

export function Bar({ rate, tone }: { rate: Rate; tone?: "us" }) {
  return (
    <span className={`bar ${tone ?? ""}`} title={`${rate.k} of ${rate.n}`}>
      <span className="track"><span style={{ width: `${rate.pct ?? 0}%` }} /></span>
      <b>{pct(rate)}</b><small>{rate.k}/{rate.n}</small>
    </span>
  );
}

export function Select({ label, value, onChange, items, all, name }: {
  label: string; value: string; onChange: (v: string) => void; items: Count[]; all?: string; name?: (id: string) => string;
}) {
  const missing = value && !items.some((i) => i.id === value);
  return (
    <label className="field"><span>{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {all !== undefined && <option value="">{all}</option>}
        {missing && <option value={value}>{name?.(value) ?? value} (0)</option>}
        {items.map((i) => <option key={i.id} value={i.id}>{name?.(i.id) ?? i.id} ({i.n})</option>)}
      </select>
    </label>
  );
}

export function Segments({ label, value, onChange, items }: { label: string; value: string; onChange: (v: string) => void; /** Id, name, and the key that picks it if there is one. */ items: [string, string, string?][] }) {
  return (
    <div className="segments" role="group" aria-label={label}>
      {items.map(([id, name, hint]) => <button key={id} title={hint && `${name} (${hint})`} aria-keyshortcuts={hint} aria-pressed={value === id} onClick={() => onChange(id)}>{name}</button>)}
    </div>
  );
}

export function AgentIcon({ meta, id, size = 24 }: { meta: Meta; id: string; size?: number }) {
  const a = meta.agents[id];
  return a ? <img className="agent" src={a.img} alt={a.name} title={a.name} width={size} height={size} /> : <span>{id}</span>;
}

/** From a haze to white. It only gets lighter, so it reads on a floor of any colour. */
const RAMP = [0.14, 0.3, 0.5, 0.74, 0.97];
export function HeatLayer({ heat }: { heat: Heat }) {
  const s = heat.size * 1000;
  return <g fill="#fff">{heat.cells.map(([u, v, n], i) =>
    <rect key={i} x={u * 1000 - s / 2} y={v * 1000 - s / 2} width={s} height={s} opacity={RAMP[Math.min(4, Math.floor(Math.sqrt(n / heat.max) * 5))]} />)}</g>;
}

export function HeatKey({ max, unit }: { max: number; unit: string }) {
  return <div className="key"><span>Fewer</span>{RAMP.map((o) => <i key={o} style={{ opacity: o }} />)}<span>More (up to {Math.round(max)} {unit})</span></div>;
}

/** The coach asked their system for less movement. */
export const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Gives the whole app a colour. It fades there by the shortest way round, so it never passes through all the others. */
export function paint(hue: number) {
  painted += ((((hue - painted) % 360) + 540) % 360) - 180;
  document.documentElement.style.setProperty("--hue", `${painted}`);
}
let painted = 240;

/** The picture that was pressed grows into the next step's header. `as` is the name styles.css gives it there. */
export function morph(from: HTMLElement, as: "logo" | "scene", change: () => void) {
  const picture = from.querySelector<HTMLElement>("img, svg");
  if (!picture || !document.startViewTransition || still()) return change();
  picture.style.viewTransitionName = as;
  // Pressing something else halfway cuts the movement short, which is fine.
  document.startViewTransition(() => flushSync(change)).ready.catch(() => {});
}

/** The team's own logo, or the same shield with initials when there isn't one or it won't load. */
export function TeamLogo({ team, size = 48 }: { team: Team; size?: number }) {
  const [broken, setBroken] = useState<string>();
  if (team.logo && broken !== team.logo) return <img className="logo" src={team.logo} alt="" width={size} height={size} loading="lazy" onError={() => setBroken(team.logo!)} />;
  const words = team.name.match(/[\p{L}\p{N}]+/gu) ?? ["?"];
  const initials = (words.length > 1 ? words[0][0] + words[1][0] : words[0].slice(0, 2)).toUpperCase();
  return (
    <svg className="logo default" viewBox="0 0 48 48" width={size} height={size} aria-hidden="true">
      <path d="M24 3 42 9v15c0 11-7.5 17.5-18 21C13.5 41.5 6 35 6 24V9Z" /><text x="24" y="29.5">{initials}</text>
    </svg>
  );
}

/** A marker on the map. `aim` is the way the player faced, so it turns with the map while the icon stays upright.
 * Screens draw the open (`hot`) and pointed-at (`lit`) pin a second time on top, without onClick, so the ones below never change order and keep keyboard focus. */
export function Pin({ u, v, img, aim, n, tag, hot, lit, dim, away, top, dot, loose, by, size = 15, onClick, onHover, label }: {
  u: number; v: number; img?: string | null; aim?: number | null; n?: number; tag?: string; hot?: boolean; lit?: boolean; dim?: boolean; /** Not one of the ability that is pointed at. */ away?: boolean; /** The most used of everything on the map. */ top?: boolean; /** Another place, without its details. */ dot?: boolean; /** Not where the utility is, only where it was used from. */ loose?: boolean; /** The agent who used it. A loose pin shows them, with the ability as a badge, because only they were there. */ by?: string; size?: number; onClick?: () => void; onHover?: (on: boolean) => void; label?: string;
}) {
  const { rot } = useLens();
  const r = hot || lit ? size + 4 : size;
  const press = onClick && {
    role: "button", tabIndex: 0, "aria-label": label, onClick,
    onKeyDown: (e: React.KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onClick(); } },
    onPointerEnter: () => onHover?.(true), onPointerLeave: () => onHover?.(false), onFocus: () => onHover?.(true), onBlur: () => onHover?.(false),
  };
  return (
    <At u={u} v={v} className={`pin ${hot ? "hot" : ""} ${lit ? "lit" : ""} ${dim ? "dim" : ""} ${away ? "away" : ""} ${dot ? "other" : ""} ${loose ? "loose" : ""} ${onClick ? "hit" : ""}`} {...press}>
      {onClick && <circle className="ring" r={r + 9} />}
      {hot && <circle className="pulse" r={r + 14} />}
      {aim != null && <path className="aim" d={`M${r + 2} -7 L${r + 15} 0 L${r + 2} 7 Z`} transform={`rotate(${aim + rot})`} />}
      <circle className="disc" r={r} />
      {loose && by ? <>
        <image className="face" href={by} x={-r * 0.8} y={-r * 0.8} width={r * 1.6} height={r * 1.6} />
        {img && <g className="with" transform={`translate(${r * 0.85} ${r * 0.85})`}><circle r="9" /><image href={img} x="-6.5" y="-6.5" width="13" height="13" /></g>}
      </> : img ? <image href={img} x={-r * 0.68} y={-r * 0.68} width={r * 1.36} height={r * 1.36} /> : <circle className="dot" r={r / 3} />}
      {n !== undefined && <g className="num" transform={`translate(${-r * 0.8} ${-r * 0.8})`}><circle r="9" /><text dy="4">{n}</text></g>}
      {top && <g className="top" transform={`translate(${-r * 0.75} ${-r * 0.85})`}><title>Most used</title><circle r="9.5" /><path d="M0 -6.5 1.9 -2.2 6.5 -1.8 3 1.3 4.1 5.8 0 3.4 -4.1 5.8 -3 1.3 -6.5 -1.8 -1.9 -2.2Z" /></g>}
      {tag && <text className="tag" y={r + 18}>{tag}</text>}
    </At>
  );
}

/** One line in a list that opens to show the rest. Only one is open at a time, and it scrolls into view when it was opened from the map. */
export function Row({ open, lit, onToggle, onHover, lead, title, note, rate, others, art, children }: {
  open: boolean; lit?: boolean; onToggle: () => void; onHover?: (on: boolean) => void; lead?: ReactNode; title: string; note?: ReactNode; rate: Rate; /** The same number for other teams, in percent. */ others?: number; /** Who does it, shown while the row is open. */ art?: string; children: ReactNode;
}) {
  const row = useRef<HTMLLIElement>(null), before = useRef<boolean>(undefined);
  useEffect(() => {
    // On arrival only the title has to be on screen, or a phone would scroll straight past the map.
    if (open && !before.current) {
      const box = row.current!, { scrollMarginTop, scrollMarginBottom } = getComputedStyle(box);
      const room = Math.min(innerHeight, box.closest(".panel")!.clientHeight) - parseFloat(scrollMarginTop) - parseFloat(scrollMarginBottom);
      // One that is too tall to fit shows its top, not its end.
      if (before.current === undefined) box.firstElementChild!.scrollIntoView({ block: "nearest" });
      else box.scrollIntoView({ block: box.offsetHeight > room ? "start" : "nearest" });
    }
    before.current = open;
  }, [open]);
  return (
    <li ref={row} className={`item ${open ? "open" : ""} ${lit ? "lit" : ""}`}>
      <button aria-expanded={open} onClick={onToggle} onPointerEnter={() => onHover?.(true)} onPointerLeave={() => onHover?.(false)} onFocus={() => onHover?.(true)} onBlur={() => onHover?.(false)}>
        {lead}<span><b>{title}</b>{note && <small>{note}</small>}</span><strong>{pct(rate)}{others !== undefined && <small>others {others}%</small>}</strong>
        {open && art && <img className="art" src={art} alt="" />}
        <i className="gauge" aria-hidden="true"><i style={{ width: `${rate.pct ?? 0}%` }} />{others !== undefined && <u style={{ left: `${others}%` }} />}</i>
      </button>
      {open && <div className="inside">{children}</div>}
    </li>
  );
}

export function More({ name, children }: { name: string; children: ReactNode }) {
  return <details className="fold"><summary>{name}</summary><div>{children}</div></details>;
}

export function Status({ loading, error, retry, empty }: { loading: boolean; error?: string; retry?: () => void; empty?: ReactNode }) {
  if (error) return <div className="status bad" role="alert"><p>{error}.</p>{retry && <button onClick={retry}>Try again</button>}</div>;
  if (loading) return <p className="status">Counting rounds…</p>;
  return empty ? <div className="status">{empty}</div> : null;
}

export const Caret = () => <svg className="caret" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M2 4l4 4 4-4" /></svg>;

/** A button with a panel under it. It closes on Escape, or when the coach clicks or tabs somewhere else. */
export function Popover({ name, button, end, children }: { name: string; button: ReactNode; /** Line it up with the button's right edge. */ end?: boolean; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const close = () => { setOpen(false); box.current?.querySelector("button")?.focus(); };
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => { if (!box.current!.contains(e.target as Node)) setOpen(false); };
    addEventListener("pointerdown", away);
    addEventListener("focusin", away);
    return () => { removeEventListener("pointerdown", away); removeEventListener("focusin", away); };
  }, [open]);
  return (
    <div className="pop" ref={box} onKeyDown={(e) => { if (open && e.key === "Escape") { e.stopPropagation(); close(); } }}>
      <button className="popbtn" aria-expanded={open} aria-haspopup="dialog" title={name} onClick={() => setOpen(!open)}>{button}<Caret /></button>
      {open && <div className={end ? "popbox end" : "popbox"} role="dialog" aria-label={name}>{children(close)}</div>}
    </div>
  );
}

/** A short confirmation at the bottom of the screen. It goes away by itself. */
type Note = { text: string; action?: [string, () => void] };
export const toast = (text: string, action?: Note["action"]) => { dispatchEvent(new CustomEvent<Note>("toast", { detail: { text, action } })); };
export function Toasts() {
  const [note, setNote] = useState<Note>();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let timer = 0;
    const show = (e: Event) => { setNote((e as CustomEvent<Note>).detail); clearTimeout(timer); timer = window.setTimeout(() => setNote(undefined), 6000); };
    addEventListener("toast", show);
    return () => { removeEventListener("toast", show); clearTimeout(timer); };
  }, []);
  // Shown as a popover so it stays above a map in full screen.
  useEffect(() => { box.current?.hidePopover?.(); if (note) box.current?.showPopover?.(); }, [note]);
  return <div className="toast" role="status" popover="manual" ref={box}>{note?.text}{note?.action && <button onClick={() => { setNote(undefined); note.action![1](); }}>{note.action[0]}</button>}</div>;
}

/** Where a wall runs. The usual setup is always the highlight, with a shaded area for how much the throws differ. `setup` is one to compare it with,
 * `every` adds all the others, and `gaps` are the openings to point out. */
export function Wall({ of, setup = 0, every, gaps = [] }: { of?: Pick<Spot, "wall"> | null; setup?: number; every?: boolean; gaps?: Gap[] }) {
  if (!of?.wall) return null;
  const { setups, of: all } = of.wall;
  const shown = setups.map((w, i) => ({ ...w, i })).filter(({ i }) => !i || i === setup || every).reverse();
  const area = setups[setup] && spread(setups[setup].line, setups[setup].throws);
  return (
    <g className="walls">
      {area && <polygon className="spread" points={area.map(([u, v]) => `${u * 1000},${v * 1000}`).join(" ")} />}
      {gaps.map(({ line, metres, end }) => {
        const [x1, y1, x2, y2] = line.map((v) => v * 1000);
        return <g key={end} className="gap"><line x1={x1} y1={y1} x2={x2} y2={y2} /><At u={line[2]} v={line[3]}><text {...(end === "far" ? { dy: -14, textAnchor: "middle" } : { x: x2 < x1 ? -24 : 24, dy: 5, textAnchor: x2 < x1 ? "end" : "start" })}>Gap {Math.round(metres)} m</text></At></g>;
      })}
      {shown.map(({ line, n, i }) => {
        const [x1, y1, x2, y2] = line.map((v) => v * 1000), at = { x1, y1, x2, y2 };
        return (
          <g key={i} className={`wall ${!i ? "" : i === setup ? "chosen" : "rare"}`}>
            <line className="edge" {...at} /><line {...at} />
            {shown.length > 1 && <At u={line[2]} v={line[3]}><text className="share" x={x2 < x1 ? -10 : 10} dy={5} textAnchor={x2 < x1 ? "end" : "start"}>{Math.round((100 * n) / all)}%</text></At>}
          </g>
        );
      })}
    </g>
  );
}

/** Sits on the map wherever the position isn't the utility's own, so nobody reads the player's position as the smoke's. */
export function NotExact({ of, heat }: { /** What is drawn on the map. */ of: { exact: boolean; cls?: string }[]; heat?: boolean }) {
  const off = of.filter((s) => !s.exact);
  if (!off.length) return null;
  const what = off.every((s) => s.cls === "smoke") ? "smoke" : "utility";
  return (
    <p className="notexact" role="note">
      {heat ? <><b>Not {off.length < of.length ? "always " : ""}the actual {what} location.</b> The heatmap shows where the player stood.</> : <><b>Dashed icon: the player, not the {what}.</b> It shows where they stood when they used it.</>}
    </p>
  );
}

export function AddToPlan({ onClick }: { onClick: () => void }) {
  return <div className="actions"><button className="primary" onClick={onClick}>Add to plan board</button></div>;
}
