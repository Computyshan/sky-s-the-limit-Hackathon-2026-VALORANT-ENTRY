import { type ReactNode, useState } from "react";
import type { Count, Heat, Meta, Rate, Strength, Team } from "./api";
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

export function Segments({ label, value, onChange, items }: { label: string; value: string; onChange: (v: string) => void; items: [string, string][] }) {
  return (
    <div className="segments" role="group" aria-label={label}>
      {items.map(([id, name]) => <button key={id} aria-pressed={value === id} onClick={() => onChange(id)}>{name}</button>)}
    </div>
  );
}

export function AgentIcon({ meta, id, size = 24 }: { meta: Meta; id: string; size?: number }) {
  const a = meta.agents[id];
  return a ? <img className="agent" src={a.img} alt={a.name} title={a.name} width={size} height={size} /> : <span>{id}</span>;
}

const RAMP = ["#2b5f8c", "#2f86b5", "#3fb0c9", "#8fd3b0", "#f2e29b"];
export function HeatLayer({ heat }: { heat: Heat }) {
  const s = heat.size * 1000;
  return <g>{heat.cells.map(([u, v, n], i) => {
    const t = Math.sqrt(n / heat.max);
    return <rect key={i} x={u * 1000 - s / 2} y={v * 1000 - s / 2} width={s} height={s} rx={s / 5} fill={RAMP[Math.min(4, Math.floor(t * 5))]} opacity={0.3 + 0.65 * t} />;
  })}</g>;
}

export function HeatKey({ max, unit }: { max: number; unit: string }) {
  return <div className="key"><span>Fewer</span>{RAMP.map((c) => <i key={c} style={{ background: c }} />)}<span>More (up to {Math.round(max)} {unit})</span></div>;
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

/** A marker on the map. `aim` is the way the player faced, so it turns with the map while the icon stays upright. */
export function Pin({ u, v, img, aim, n, tag, hot, dim, size = 15, onClick, label }: {
  u: number; v: number; img?: string | null; aim?: number | null; n?: number; tag?: string; hot?: boolean; dim?: boolean; size?: number; onClick?: () => void; label?: string;
}) {
  const { rot } = useLens();
  const r = hot ? size + 4 : size;
  return (
    <At u={u} v={v} className={`pin ${hot ? "hot" : ""} ${dim ? "dim" : ""} ${onClick ? "hit" : ""}`} onClick={onClick}>
      {label && <title>{label}</title>}
      {hot && <circle className="pulse" r={r + 14} />}
      {aim != null && <path className="aim" d={`M${r + 2} -7 L${r + 15} 0 L${r + 2} 7 Z`} transform={`rotate(${aim + rot})`} />}
      <circle className="disc" r={r} />
      {img ? <image href={img} x={-r * 0.68} y={-r * 0.68} width={r * 1.36} height={r * 1.36} /> : <circle className="dot" r={r / 3} />}
      {n !== undefined && <g className="num" transform={`translate(${-r * 0.8} ${-r * 0.8})`}><circle r="9" /><text dy="4">{n}</text></g>}
      {tag && <text className="tag" y={r + 18}>{tag}</text>}
    </At>
  );
}

/** One line in a list that opens to show the rest. Only one is open at a time. */
export function Row({ open, onToggle, lead, title, note, rate, against, children }: { open: boolean; onToggle: () => void; lead?: ReactNode; title: string; note?: string; rate: Rate; against?: string; children: ReactNode }) {
  return (
    <li className={open ? "item open" : "item"}>
      <button aria-expanded={open} onClick={onToggle}>
        {lead}<span><b>{title}</b>{note && <small>{note}</small>}</span><strong>{pct(rate)}{against && <small>{against}</small>}</strong>
      </button>
      {open && <div className="inside">{children}</div>}
    </li>
  );
}

export function More({ name, children }: { name: string; children: ReactNode }) {
  return <details className="fold"><summary>{name}</summary><div>{children}</div></details>;
}

export function Status({ loading, error, empty }: { loading: boolean; error?: string; empty?: ReactNode }) {
  if (error) return <p className="status bad" role="alert">{error}. Check that the server is running, then change a filter to retry.</p>;
  if (loading) return <p className="status">Counting rounds…</p>;
  return empty ? <div className="status">{empty}</div> : null;
}
