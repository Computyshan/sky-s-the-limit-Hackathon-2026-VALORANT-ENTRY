import { useState } from "react";
import { type Rate, type Report, type Team, useApi } from "./api";
import type { Screen } from "./Scout";
import { AgentIcon, More, pct, Segments, Status } from "./ui";

export default function StatsView({ meta, route, us, self }: Screen & { us?: Team }) {
  const [every, setEvery] = useState("");
  const { event, patch, since, until } = route;
  const map = every ? undefined : route.map;
  const them = useApi<Report>("report", { team: route.team, map, event, patch, since, until });
  const mine = useApi<Report>("report", us && us.id !== route.team ? { team: us.id, map } : null);
  const name = meta.maps[route.map].name;
  const r = them.data, ours = us && us.id !== route.team && mine.data?.games ? mine.data : undefined;
  const add = (x: Report | undefined, k: "won" | "attack" | "defense" | "pistol"): Rate => {
    const [a, n] = (x?.maps ?? []).reduce(([p, q], m) => [p + m[k].k, q + m[k].n], [0, 0]);
    return { k: a, n, pct: n ? Math.round((100 * a) / n) : null };
  };
  const rows = [["won", "Maps won"], ["attack", "Attack rounds won"], ["defense", "Defense rounds won"], ["pistol", "Pistol rounds won"]] as const;
  return (
    <main className={`stats ${them.loading ? "busy" : ""}`}>
      <Segments label="Maps counted" value={every} onChange={setEvery} items={[["", `${name} only`], ["all", "All maps"]]} />
      {!r?.games ? <Status loading={them.loading} error={them.error} retry={them.retry} empty="No matches with these filters. Choose a longer period." /> : <>
        <section>
          <h2>Results <small>{r.games} {r.games === 1 ? "map" : "maps"}, {r.rounds} rounds</small></h2>
          <div className="compare">{rows.map(([k, label]) => <Versus key={k} label={label} them={add(r, k)} us={ours && add(ours, k)} />)}</div>
          {ours && <p className="note"><i className="swatch" /> {r.name} <i className="swatch us" /> {ours.name}, all our matches on record</p>}
          <More name="More round numbers"><div className="compare">{r.facts.map((f) => <Versus key={f.label} label={f.label} them={f} us={ours?.facts.find((x) => x.label === f.label)} />)}</div></More>
        </section>
        {!every && <section>
          <h2>Agents {self ? "we" : "they"} pick on {name}</h2>
          <ul className="plain comps">{r.maps[0]?.comps.map((c) => <li key={c.agents.join()}><span className="comp">{c.agents.map((a) => <AgentIcon key={a} meta={meta} id={a} size={40} />)}</span><strong>{c.n} of {r.maps[0].played}</strong></li>)}</ul>
        </section>}
        <section>
          <h2>Players</h2>
          <div className="scroll"><table>
            <thead><tr><th>Player</th><th>Agents</th><th>Kills per death</th><th>Damage per round</th><th>Rounds with first kill</th><th>Maps</th></tr></thead>
            <tbody>{r.players.map((p) => (
              <tr key={p.name}><th scope="row">{p.name}</th><td className="comp">{p.agents.map((a) => <AgentIcon key={a.id} meta={meta} id={a.id} size={28} />)}</td><td>{p.kd.toFixed(2)}</td><td>{p.dpr}</td><td>{pct(p.fk)}</td><td>{p.maps}</td></tr>
            ))}</tbody>
          </table></div>
        </section>
      </>}
    </main>
  );
}

function Versus({ label, them, us }: { label: string; them: Rate; us?: Rate }) {
  const line = (r: Rate, c: string) => <div className={`versus ${c}`} title={`${r.k} of ${r.n}`}><span className="track"><span style={{ width: `${r.pct ?? 0}%` }} /></span><b>{pct(r)}</b><small>{r.k} of {r.n}</small></div>;
  return <div><h3>{label}</h3>{line(them, "")}{us && line(us, "us")}</div>;
}
