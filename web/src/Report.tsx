import type { Scope } from "./App";
import { type Meta, type Report, useApi } from "./api";
import { AgentIcon, Bar, pct, Status } from "./ui";

export default function ReportView({ meta, scope, open }: { meta: Meta; scope: Scope; open: (map: string) => void }) {
  const { event, patch, since, until } = scope;
  const them = useApi<Report>("report", { team: scope.team, event, patch, since, until });
  const us = useApi<Report>("report", scope.us && scope.us !== scope.team ? { team: scope.us, since, until } : null);
  const r = them.data;
  if (!r || !r.games) return <Status {...them} empty="No maps match these filters." />;
  const ours = scope.us !== scope.team ? us.data : undefined;
  return (
    <div className={them.loading ? "busy" : ""}>
      <h2>Maps <small>{r.games} maps, {r.rounds} rounds</small></h2>
      <div className="scroll"><table>
        <thead><tr><th>Map</th><th>Maps won</th>{ours && <th>{ours.name}</th>}<th>Attack rounds</th><th>Defense rounds</th><th>Pistols</th><th>Most played five</th><th>Last played</th><th /></tr></thead>
        <tbody>{r.maps.map((m) => {
          const mine = ours?.maps.find((x) => x.map === m.map);
          return (
            <tr key={m.map}>
              <th scope="row">{meta.maps[m.map]?.name ?? m.map}</th><td><Bar rate={m.won} /></td>
              {ours && <td>{mine ? <Bar rate={mine.won} tone="us" /> : <small>Not played</small>}</td>}
              <td><Bar rate={m.attack} /></td><td><Bar rate={m.defense} /></td><td>{pct(m.pistol)} <small>{m.pistol.k}/{m.pistol.n}</small></td>
              <td className="comp">{m.comps[0]?.agents.map((a) => <AgentIcon key={a} meta={meta} id={a} />)}<small>{m.comps[0]?.n} of {m.played}</small></td>
              <td><small>{m.last}</small></td><td><button onClick={() => open(m.map)}>Utility</button></td>
            </tr>
          );
        })}</tbody>
      </table></div>
      <h2>Round habits</h2>
      <dl className="facts">{r.facts.map((f) => <div key={f.label}><dt>{f.label}</dt><dd>{pct(f)}</dd><small>{f.k} of {f.n}{(() => { const o = ours?.facts.find((x) => x.label === f.label); return o ? `, us ${pct(o)}` : ""; })()}</small></div>)}</dl>
      <h2>Players</h2>
      <div className="scroll"><table>
        <thead><tr><th>Player</th><th>Maps</th><th>Agents</th><th>Kills per death</th><th>Kills per round</th><th>Damage per round</th><th>First kills per round</th></tr></thead>
        <tbody>{r.players.map((p) => (
          <tr key={p.name}><th scope="row">{p.name}</th><td>{p.maps}</td><td className="comp">{p.agents.map((a) => <span key={a.id}><AgentIcon meta={meta} id={a.id} /><small>{a.n}</small></span>)}</td>
            <td>{p.kd.toFixed(2)}</td><td>{p.kpr.toFixed(2)}</td><td>{p.dpr}</td><td>{pct(p.fk)} <small>{p.fk.k}/{p.fk.n}</small></td></tr>
        ))}</tbody>
      </table></div>
    </div>
  );
}
