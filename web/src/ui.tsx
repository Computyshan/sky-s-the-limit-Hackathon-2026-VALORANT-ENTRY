import type { ReactNode } from "react";
import type { Count, GameMap, Heat, Meta, Rate, Strength } from "./api";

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

/** The minimap in a 1000 x 1000 space, so a 0-1 map position is just multiplied by 1000. */
export function MapView({ map, labels = true, children, ...svg }: { map: GameMap; labels?: boolean; children?: ReactNode } & React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 1000 1000" className="map" role="img" aria-label={`${map.name} minimap`} {...svg}>
      <image href={map.img} width="1000" height="1000" opacity="0.62" />
      {labels && map.zones.map((z, i) => <text key={i} className="callout" x={z.uv[0] * 1000} y={z.uv[1] * 1000}>{z.name}</text>)}
      {children}
    </svg>
  );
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

export function Status({ loading, error, empty }: { loading: boolean; error?: string; empty?: string }) {
  if (error) return <p className="status bad" role="alert">{error}. Check that the server is running, then change a filter to retry.</p>;
  if (loading) return <p className="status">Counting rounds…</p>;
  return empty ? <p className="status">{empty}</p> : null;
}
