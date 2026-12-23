import { useState } from "react";
import { type Operator, useApi } from "./api";
import MapStage from "./MapStage";
import type { Screen } from "./Scout";
import { AddToPlan, AgentIcon, HeatKey, HeatLayer, More, pct, Pin, Segments, SIDES, Status } from "./ui";

const TIMES: [string, string][] = [["0-20s", "First 20s"], ["20-40s", "20-40s"], ["40s+", "After 40s"]];
const FEW = 15;   // the same line the server draws between thin and fair evidence

export default function OperatorView({ meta, route, go, scope, send }: Screen) {
  const [shots, setShots] = useState(false);
  const [lit, light] = useState<string>();
  const weapon = route.weapon || "operator", phase = route.time || "0-20s";
  const f = { weapon, player: route.player, agent: route.agent };
  const here = useApi<Operator>("operator", { ...scope, ...f });
  const all = useApi<Operator>("operator", { ...scope, map: undefined, comp: undefined, ...f });
  const map = meta.maps[route.map], side = SIDES[route.side].toLowerCase(), gun = weapon === "odin" ? "Odin" : "Operator";
  const o = here.data, heat = o?.heat?.[phase], now = o?.windows?.find((w) => w.id === phase);
  const zones = (now?.zones ?? []).slice(0, 3).flatMap((z) => { const at = map.zones.find((x) => x.name === z.zone); return at ? [{ ...z, u: at.uv[0], v: at.uv[1] }] : []; });
  const picked = zones.find((z) => z.zone === route.zone) ?? zones[0];
  const raised = zones.find((z) => z.zone === lit);
  const few = o && o.held.k > 0 && o.held.k < FEW;
  return (
    <div className="work">
      <MapStage map={map} tagged={zones.map((z) => z.zone)} focus={o && (picked ? [picked.u, picked.v] : null)} under={heat && heat.max > 0 && <HeatLayer heat={heat} />} toolbar={<Segments label="Time in round" value={phase} onChange={(time) => go({ time, zone: "" })} items={TIMES} />}
        caption={picked && <p><b>{gun} at {picked.zone}</b><br />{picked.k} of {picked.n} rounds ({pct(picked)}) at {phase}</p>}>
        {shots && o?.shots?.map(([u, v, x, y, t, p], i) => <g key={i} className="shot"><title>{`${p}, ${Math.round(t)}s into the round`}</title><line x1={u * 1000} y1={v * 1000} x2={x * 1000} y2={y * 1000} /><circle cx={x * 1000} cy={y * 1000} r="6" /></g>)}
        {zones.map((z) => <Pin key={z.zone} u={z.u} v={z.v} size={9} tag={z === picked || z === raised ? undefined : z.zone} label={`${gun} at ${z.zone}: ${z.k} of ${z.n} rounds`} onClick={() => go({ zone: z.zone })} onHover={(on) => light(on ? z.zone : undefined)} />)}
        {picked && <Pin key="open" u={picked.u} v={picked.v} hot tag={`${picked.zone} ${pct(picked)}`} size={9} />}
        {raised && raised !== picked && <Pin key="lit" u={raised.u} v={raised.v} lit tag={`${raised.zone} ${pct(raised)}`} size={9} />}
      </MapStage>
      <section className={`panel ${here.loading ? "busy" : ""}`}>
        <div className="headline"><h2>Who holds the {gun} on {side}</h2><Segments label="Weapon" value={weapon} onChange={(weapon) => go({ weapon, zone: "" })} items={[["operator", "Operator"], ["odin", "Odin"]]} /></div>
        <Status loading={here.loading && !o} error={here.error} retry={here.retry} />
        {o && (o.held.k === 0 ? <p className="status">No {gun} rounds here on {side}. Try the other side, or a longer period.</p> : <>
          <p className="lead"><strong>{pct(o.held)}</strong> of rounds start with one <small>{o.held.k} of {o.held.n}</small></p>
          {few && <Few n={o.held.k} what={o.held.k === 1 ? `round with the ${gun}` : `rounds with the ${gun}`} />}
          <ul className="plain">{o.players.slice(0, 3).map((p) => <li key={p.id}><b>{p.id}</b><span>{p.kills} {p.kills === 1 ? "kill" : "kills"} with it</span><strong>{pct(p)}</strong></li>)}</ul>
          <h3>Where, {phase === "0-20s" ? "in the first 20 seconds" : phase === "40s+" ? "after 40 seconds" : "from 20 to 40 seconds"}</h3>
          {!few && !!now?.n && now.n < FEW && <Few n={now.n} what={now.n === 1 ? "round with a known position" : "rounds with a known position"} />}
          {zones.length ? <ul className="places">{zones.map((z) => (
            <li key={z.zone}><button aria-pressed={z === picked} className={z.zone === lit ? "lit" : ""} onClick={() => go({ zone: z.zone })} onPointerEnter={() => light(z.zone)} onPointerLeave={() => light(undefined)}><b>{z.zone}</b><small>{z.k} of {z.n} rounds</small><strong>{pct(z)}</strong></button></li>
          ))}</ul> : <p className="note">No position recorded at this time.</p>}
          {picked && <AddToPlan onClick={() => send(picked, `${gun} at ${picked.zone}, ${phase}: ${picked.k}/${picked.n} rounds.`)} />}
          {heat && heat.max > 0 && <HeatKey max={heat.max} unit="seconds held" />}
          <More name="Show the numbers">
            <label className="check"><input type="checkbox" checked={shots} onChange={(e) => setShots(e.target.checked)} /> Draw kill lines on the map</label>
            <dl>
              {side === "defense" && now && now.forward.n > 0 && <div title="Forward: ground where at least a quarter of the players standing there early in the round, across all matches, are attackers"><dt>Playing forward</dt><dd>{pct(now.forward)} ({now.forward.k} of {now.forward.n})</dd></div>}
              <div><dt>Agents</dt><dd className="comp">{o.agents.map((a) => <span key={a.id}><AgentIcon meta={meta} id={a.id} /><small>{a.k}</small></span>)}</dd></div>
              <div><dt>Newly bought</dt><dd>{pct(o.bought)} ({o.bought.k} of {o.bought.n}), the rest carried over</dd></div>
              <div><dt>Team loadout with it</dt><dd>{o.eco?.toLocaleString()} credits on average</dd></div>
              <div><dt>First kill of the round</dt><dd>{pct(o.firstKill)} ({o.firstKill.k} of {o.firstKill.n})</dd></div>
            </dl>
          </More>
        </>)}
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

function Few({ n, what }: { n: number; what: string }) {
  return <p className="few"><b>Few rounds</b> Only {n} {what}, so treat these percentages as a hint.</p>;
}
