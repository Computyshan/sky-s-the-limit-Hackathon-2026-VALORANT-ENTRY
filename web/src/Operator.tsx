import { useState } from "react";
import type { Scope, Send } from "./App";
import { type Meta, type Operator, type Options, useApi } from "./api";
import { AgentIcon, Bar, HeatKey, HeatLayer, MapView, pct, Segments, Select, Status } from "./ui";

export default function OperatorView({ meta, scope, options, send }: { meta: Meta; scope: Scope; options?: Options; send: Send }) {
  const [f, setF] = useState({ weapon: "operator", player: "", agent: "" });
  const [phase, setPhase] = useState("0-20s");
  const [shots, setShots] = useState(false);
  const { us: _, ...rest } = { ...scope, side: scope.side || "defender" };
  const here = useApi<Operator>("operator", { ...rest, ...f });
  const all = useApi<Operator>("operator", { ...rest, map: undefined, comp: undefined, ...f });
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const o = here.data, gun = f.weapon === "odin" ? "Odin" : "Operator";
  const heat = o?.heat?.[phase];
  const side = rest.side === "defender" ? "defense" : "attack";
  return (
    <div className="split wide">
      <section className="mapside">
        <div className="toolbar">
          <Segments label="Weapon" value={f.weapon} onChange={(weapon) => set({ weapon })} items={[["operator", "Operator"], ["odin", "Odin"]]} />
          <Segments label="Time in round" value={phase} onChange={setPhase} items={["All", "0-20s", "20-40s", "40s+"].map((p) => [p, p === "All" ? "Whole round" : p])} />
          <label className="check"><input type="checkbox" checked={shots} onChange={(e) => setShots(e.target.checked)} /> Kill lines</label>
        </div>
        <MapView map={meta.maps[scope.map]}>
          {heat && heat.max > 0 && <HeatLayer heat={heat} />}
          {shots && o?.shots?.map(([u, v, x, y, t, p], i) => <g key={i} className="shot"><title>{`${p}, ${Math.round(t)}s into the round`}</title><line x1={u * 1000} y1={v * 1000} x2={x * 1000} y2={y * 1000} /><circle cx={x * 1000} cy={y * 1000} r="6" /></g>)}
        </MapView>
        {heat && heat.max > 0 && <HeatKey max={heat.max} unit="seconds held" />}
        <p className="note">Shows where the holder stood on {side}{scope.side ? "" : " (choose Attack above to switch)"}. Holding means having the weapon when the round started. Mid-round pickups aren't in the feed.</p>
      </section>
      <section className={here.loading ? "busy" : ""}>
        <div className="row">
          <Select label="Player" value={f.player} onChange={(player) => set({ player })} items={options?.players ?? []} all="Anyone" />
          <Select label="Agent" value={f.agent} onChange={(agent) => set({ agent })} items={options?.agents ?? []} all="Any agent" name={(id) => meta.agents[id]?.name ?? id} />
        </div>
        <Status loading={here.loading && !o} error={here.error} />
        {o && (o.held.k === 0 ? <p className="status">No {gun} rounds on {meta.maps[scope.map].name} {side} with these filters. Other maps are listed below.</p> : <>
          <p><strong className="big">{pct(o.held)}</strong> of {side} rounds on {meta.maps[scope.map].name} start with an {gun} ({o.held.k} of {o.held.n})</p>
          <h3>Who has it</h3>
          <ul className="list bars">{o.players.map((p) => <li key={p.id}><b>{p.id}</b><Bar rate={p} /><small>{p.kills} kills</small></li>)}</ul>
          <h3>Where they hold</h3>
          <div className="windows">{o.windows?.map((w) => (
            <div key={w.id}><h4>{w.id} <small>{w.n} rounds</small></h4>
              <ul>{w.zones.slice(0, 3).map((z) => <li key={z.zone}><span>{z.zone}</span><b>{pct(z)}</b><small>{z.k}/{z.n}</small></li>)}</ul>
              {side === "defense" && w.forward.n > 0 && <p title="Forward: ground where at least a quarter of the players standing there early in the round, across all matches, are attackers">Forward {pct(w.forward)} <small>{w.forward.k}/{w.forward.n}</small></p>}
              {w.zones[0] && <button onClick={() => { const z = meta.maps[scope.map].zones.find((q) => q.name === w.zones[0].zone)!; send({ u: z.uv[0], v: z.uv[1] }, scope.map, rest.side, `${gun} at ${z.name}, ${w.id}: ${w.zones[0].k}/${w.zones[0].n} rounds.`); }}>Add to the board</button>}
            </div>
          ))}</div>
          <dl>
            <div><dt>Agents holding it</dt><dd className="comp">{o.agents.map((a) => <span key={a.id}><AgentIcon meta={meta} id={a.id} /><small>{a.k}</small></span>)}</dd></div>
            <div><dt>Newly bought</dt><dd>{pct(o.bought)} ({o.bought.k}/{o.bought.n}), the rest carried over</dd></div>
            <div><dt>Team loadout with it</dt><dd>{o.eco?.toLocaleString()} credits on average</dd></div>
            <div><dt>Rounds won with it</dt><dd>{pct(o.won)} ({o.won.k}/{o.won.n}), without {pct(o.wonWithout)}</dd></div>
            <div><dt>First kill of the round</dt><dd>{pct(o.firstKill)} ({o.firstKill.k}/{o.firstKill.n})</dd></div>
          </dl>
        </>)}
        {all.data && <>
          <h3>Does it change hands?</h3>
          <div className="scroll"><table><thead><tr><th>Map or event</th><th>Rounds with it</th><th>Holders</th></tr></thead>
            <tbody>{[...all.data.byMap.map((m) => ({ ...m, id: meta.maps[m.id]?.name ?? m.id })), ...all.data.byEvent].map((m) => (
              <tr key={m.id}><th scope="row">{m.id}</th><td>{pct(m)} <small>{m.k}/{m.n}</small></td><td>{m.holders.map((h) => `${h.id} (${h.n})`).join(", ") || <small>Nobody</small>}</td></tr>
            ))}</tbody></table></div>
        </>}
      </section>
    </div>
  );
}
