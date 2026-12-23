import { useState } from "react";
import { type Operator, useApi } from "./api";
import MapStage from "./MapStage";
import type { Screen } from "./Scout";
import { AgentIcon, HeatKey, HeatLayer, More, pct, Pin, Segments, Select, SIDES, Status } from "./ui";

const TIMES: [string, string][] = [["0-20s", "First 20s"], ["20-40s", "20-40s"], ["40s+", "After 40s"]];

export default function OperatorView({ meta, route, options, send }: Screen) {
  const [f, setF] = useState({ weapon: "operator", player: "", agent: "" });
  const [phase, setPhase] = useState("0-20s");
  const [shots, setShots] = useState(false);
  const { us: _, tab: __, ...scope } = route;
  const here = useApi<Operator>("operator", { ...scope, ...f });
  const all = useApi<Operator>("operator", { ...scope, map: undefined, comp: undefined, ...f });
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const map = meta.maps[route.map], side = SIDES[route.side].toLowerCase(), gun = f.weapon === "odin" ? "Odin" : "Operator";
  const o = here.data, heat = o?.heat?.[phase], now = o?.windows?.find((w) => w.id === phase), top = now?.zones[0];
  const spot = top && map.zones.find((z) => z.name === top.zone);
  return (
    <div className="work">
      <MapStage map={map} tagged={spot?.name} under={heat && heat.max > 0 && <HeatLayer heat={heat} />} toolbar={<Segments label="Time in round" value={phase} onChange={setPhase} items={TIMES} />}
        caption={top && <p><b>{gun} at {top.zone}</b><br />{top.k} of {top.n} rounds ({pct(top)}) at {phase}</p>}>
        {shots && o?.shots?.map(([u, v, x, y, t, p], i) => <g key={i} className="shot"><title>{`${p}, ${Math.round(t)}s into the round`}</title><line x1={u * 1000} y1={v * 1000} x2={x * 1000} y2={y * 1000} /><circle cx={x * 1000} cy={y * 1000} r="6" /></g>)}
        {spot && <Pin u={spot.uv[0]} v={spot.uv[1]} hot tag={`${spot.name} ${pct(top)}`} size={9} />}
      </MapStage>
      <section className={`panel ${here.loading ? "busy" : ""}`}>
        <div className="headline"><h2>Who holds the {gun} on {side}</h2><Segments label="Weapon" value={f.weapon} onChange={(weapon) => set({ weapon })} items={[["operator", "Operator"], ["odin", "Odin"]]} /></div>
        <Status loading={here.loading && !o} error={here.error} />
        {o && (o.held.k === 0 ? <p className="status">No {gun} rounds here on {side}. Try the other side, or a longer period.</p> : <>
          <p className="lead"><strong>{pct(o.held)}</strong> of rounds start with one <small>{o.held.k} of {o.held.n}</small></p>
          <ul className="plain">{o.players.slice(0, 3).map((p) => <li key={p.id}><b>{p.id}</b><span>{p.kills} {p.kills === 1 ? "kill" : "kills"} with it</span><strong>{pct(p)}</strong></li>)}</ul>
          <h3>Where, {phase === "0-20s" ? "in the first 20 seconds" : phase === "40s+" ? "after 40 seconds" : "from 20 to 40 seconds"}</h3>
          {now?.zones.length ? <ul className="plain">{now.zones.slice(0, 3).map((z) => <li key={z.zone}><b>{z.zone}</b><span>{z.k} of {z.n} rounds</span><strong>{pct(z)}</strong></li>)}</ul> : <p className="note">No position recorded at this time.</p>}
          {spot && top && <div className="actions"><button className="primary" onClick={() => send({ u: spot.uv[0], v: spot.uv[1] }, route.map, route.side, `${gun} at ${spot.name}, ${phase}: ${top.k}/${top.n} rounds.`)}>Add to plan board</button></div>}
          {heat && heat.max > 0 && <HeatKey max={heat.max} unit="seconds held" />}
          <More name="Show the numbers">
            <label className="check"><input type="checkbox" checked={shots} onChange={(e) => setShots(e.target.checked)} /> Draw kill lines on the map</label>
            <dl>
              {side === "defense" && now && now.forward.n > 0 && <div title="Forward: ground where at least a quarter of the players standing there early in the round, across all matches, are attackers"><dt>Playing forward</dt><dd>{pct(now.forward)} ({now.forward.k} of {now.forward.n})</dd></div>}
              <div><dt>Agents</dt><dd className="comp">{o.agents.map((a) => <span key={a.id}><AgentIcon meta={meta} id={a.id} /><small>{a.k}</small></span>)}</dd></div>
              <div><dt>Newly bought</dt><dd>{pct(o.bought)} ({o.bought.k} of {o.bought.n}), the rest carried over</dd></div>
              <div><dt>Team loadout with it</dt><dd>{o.eco?.toLocaleString()} credits on average</dd></div>
              <div><dt>Rounds won with it</dt><dd>{pct(o.won)} ({o.won.k} of {o.won.n}), {pct(o.wonWithout)} without</dd></div>
              <div><dt>First kill of the round</dt><dd>{pct(o.firstKill)} ({o.firstKill.k} of {o.firstKill.n})</dd></div>
            </dl>
          </More>
        </>)}
        <More name={`Player or agent${f.player || f.agent ? " (on)" : ""}`}>
          <div className="row">
            <Select label="Player" value={f.player} onChange={(player) => set({ player })} items={options?.players ?? []} all="Anyone" />
            <Select label="Agent" value={f.agent} onChange={(agent) => set({ agent })} items={options?.agents ?? []} all="Any agent" name={(id) => meta.agents[id]?.name ?? id} />
          </div>
        </More>
        {all.data && <More name="Compare maps and events">
          <div className="scroll"><table><thead><tr><th>Map or event</th><th>Rounds with it</th><th>Holders</th></tr></thead>
            <tbody>{[...all.data.byMap.map((m) => ({ ...m, id: meta.maps[m.id]?.name ?? m.id })), ...all.data.byEvent].map((m) => (
              <tr key={m.id}><th scope="row">{m.id}</th><td>{pct(m)} <small>{m.k}/{m.n}</small></td><td>{m.holders.map((h) => `${h.id} (${h.n})`).join(", ") || <small>Nobody</small>}</td></tr>
            ))}</tbody></table></div>
        </More>}
        <p className="note">Counts who has the weapon when the round starts. Mid-round pickups aren't in the match data.</p>
      </section>
    </div>
  );
}
