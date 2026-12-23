import { useState } from "react";
import type { Scope, Send } from "./App";
import { type Meta, type Options, type Utility, useApi } from "./api";
import { Pin } from "./Insights";
import { Evidence, HeatKey, HeatLayer, MapView, pct, Segments, Select, SIDES, Status } from "./ui";

const PHASES: [string, string][] = [["", "Whole round"], ["Setup", "Before round"], ["0-20s", "0-20s"], ["20-40s", "20-40s"], ["40s+", "40s+"]];

export default function UtilityView({ meta, scope, options, send }: { meta: Meta; scope: Scope; options?: Options; send: Send }) {
  const [f, setF] = useState({ cls: "placeable", ability: "", player: "", agent: "", phase: "" });
  const [show, setShow] = useState("spots");
  const [picked, pick] = useState<string>();
  const { us: _, ...rest } = scope;
  const { data, error, loading } = useApi<Utility>("utility", { ...rest, ...f });
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const spot = data?.spots.find((s) => s.id === picked);
  const side = scope.side ? SIDES[scope.side].toLowerCase() : "all";
  return (
    <div className="split wide">
      <section className="mapside">
        <div className="toolbar">
          <Segments label="Map layer" value={show} onChange={setShow} items={[["spots", "Spots"], ["heat", "Heatmap"], ["plants", "Plants"]]} />
          <Segments label="Time in round" value={f.phase} onChange={(phase) => set({ phase })} items={PHASES} />
        </div>
        <MapView map={meta.maps[scope.map]}>
          {data && show === "heat" && <HeatLayer heat={data.heat} />}
          {data && show === "plants" && data.plants.points.map(([u, v, won], i) => <circle key={i} className={won ? "plant won" : "plant"} cx={u * 1000} cy={v * 1000} r="8" />)}
          {data && show === "spots" && [...data.spots].reverse().map((s) => (
            <g key={s.id} className="hit" onClick={() => pick(s.id)} opacity={0.45 + 0.55 * Math.min(1, (s.used.pct ?? 0) / 50)}>
              <title>{`${s.name}, ${s.zone}: ${s.used.k}/${s.used.n} rounds`}</title>
              <Pin u={s.u} v={s.v} img={s.img} aim={s.aim} hot={s.id === picked} r={13 + 14 * Math.min(1, (s.used.pct ?? 0) / 70)} />
            </g>
          ))}
        </MapView>
        {data && show === "heat" && <HeatKey max={data.heat.max} unit="rounds" />}
        {show === "plants" && <p className="note"><i className="swatch won" /> round won <i className="swatch" /> round lost. Their plants on attack.</p>}
        {show !== "plants" && <p className="note">Icons show where the player stood and aimed when using the ability. The feed doesn't record where thrown utility lands.</p>}
      </section>
      <section className={loading ? "busy" : ""}>
        <div className="row">
          <Select label="Type" value={f.cls} onChange={(cls) => set({ cls, ability: "" })} items={data?.classes ?? []} all="All utility" name={(id) => meta.classes[id]} />
          <Select label="Player" value={f.player} onChange={(player) => set({ player })} items={options?.players ?? []} all="Anyone" />
          <Select label="Agent" value={f.agent} onChange={(agent) => set({ agent, ability: "" })} items={options?.agents ?? []} all="Any agent" name={(id) => meta.agents[id]?.name ?? id} />
        </div>
        <Status loading={loading && !data} error={error} />
        {data && <>
          <div className="chips" role="group" aria-label="Ability">
            {(f.ability ? data.abilities : data.abilities.slice(0, 14)).map((a) => (
              <button key={a.agent + a.ability} aria-pressed={f.ability === a.ability} onClick={() => set({ ability: f.ability === a.ability ? "" : a.ability })}>
                {a.img && <img src={a.img} alt="" width="18" height="18" />}{a.name} <small>{a.n}</small>
              </button>
            ))}
            {f.ability && <button onClick={() => set({ ability: "" })}>Show all abilities</button>}
          </div>
          {show === "plants" ? (
            <ul className="list">{data.plants.sites.map((s) => <li key={s.site}><b>{s.site}</b><span>{pct(s)} of plants ({s.k}/{s.n}), won {pct(s.won)}</span></li>)}</ul>
          ) : spot ? (
            <article className="spot">
              <button className="back" onClick={() => pick(undefined)}>All spots</button>
              <h2>{spot.name} from {spot.zone}</h2>
              <p><strong className="big">{pct(spot.used)}</strong> {spot.used.k} of {spot.used.n} {side} rounds with {meta.agents[spot.agent]?.name ?? spot.agent}, over {spot.maps} maps</p>
              <Evidence level={spot.strength} />
              <dl>
                <div><dt>Who</dt><dd>{spot.players.map((p) => `${p.name} (${p.n})`).join(", ")}</dd></div>
                <div><dt>When</dt><dd>{spot.when.filter((w) => w.n).map((w) => `${w.id === "Setup" ? "Before the round" : w.id}: ${w.n}`).join(", ")}</dd></div>
                <div><dt>Rounds won with it</dt><dd>{pct(spot.won)} ({spot.won.k}/{spot.won.n})</dd></div>
                <div><dt>Rounds won without</dt><dd>{pct(spot.wonWithout)} ({spot.wonWithout.k}/{spot.wonWithout.n})</dd></div>
              </dl>
              <button className="primary" onClick={() => send(spot, scope.map, scope.side || "defender", `${spot.name} from ${spot.zone}: ${spot.used.k}/${spot.used.n} rounds.`)}>Add to the board</button>
            </article>
          ) : (
            <ol className="list spots">
              {data.spots.slice(0, 14).map((s) => (
                <li key={s.id}><button onClick={() => pick(s.id)}>
                  {s.img && <img src={s.img} alt="" width="26" height="26" />}<span><b>{s.name}</b><small>{s.zone}, {s.players[0].name}</small></span><strong>{s.used.k}/{s.used.n}</strong><em>{pct(s.used)}</em>
                </button></li>
              ))}
              {!data.spots.length && <p className="status">No repeated spots with these filters. Try another type or both sides.</p>}
            </ol>
          )}
          <p className="note">{data.rounds} rounds on {data.maps} maps. Percentages count only rounds where that agent was played.</p>
        </>}
      </section>
    </div>
  );
}
