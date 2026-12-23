import { useMemo, useState } from "react";
import { type Utility, useApi } from "./api";
import MapStage from "./MapStage";
import type { Screen } from "./Scout";
import { Evidence, HeatKey, HeatLayer, More, pct, Pin, Row, Segments, Select, SIDES, Status } from "./ui";

const TIMES: [string, string][] = [["", "Whole round"], ["Setup", "Before the round"], ["0-20s", "First 20 seconds"], ["20-40s", "20 to 40 seconds"], ["40s+", "After 40 seconds"]];
const FIRST = 8;

export default function UtilityView({ meta, route, options, send, self }: Screen) {
  const [f, setF] = useState({ cls: "placeable", ability: "", player: "", agent: "", phase: "" });
  const [show, setShow] = useState("spots");
  const [picked, pick] = useState<string>();
  const [all, setAll] = useState(false);
  const { us: _, tab: __, ...scope } = route;
  const { data, error, loading } = useApi<Utility>("utility", { ...scope, ...f });
  const set = (p: Partial<typeof f>) => { setF((x) => ({ ...x, ...p })); pick(undefined); };
  const spots = useMemo(() => (data?.spots ?? []).slice(0, all ? undefined : FIRST), [data, all]);
  const avoid = useMemo(() => (show === "spots" ? spots.map((s): [number, number] => [s.u, s.v]) : []), [spots, show]);
  const spot = show === "spots" ? spots.find((s) => s.id === picked) : undefined;
  const side = SIDES[route.side].toLowerCase();
  const layers: [string, string][] = [["spots", "Spots"], ["heat", "Heatmap"], ...(route.side === "attacker" ? [["plants", "Spike plants"] as [string, string]] : [])];
  const narrowed = [f.ability, f.player, f.agent, f.phase].filter(Boolean).length;
  return (
    <div className="work">
      <MapStage map={meta.maps[route.map]} under={data && show === "heat" && <HeatLayer heat={data.heat} />} avoid={avoid} tagged={spot?.zone} toolbar={<Segments label="Map layer" value={show} onChange={setShow} items={layers} />}
        caption={spot && <p><b>{spot.name} from {spot.zone}</b><br />{spot.used.k} of {spot.used.n} rounds ({pct(spot.used)}), mostly {spot.players[0]?.name}</p>}>
        {data && show === "plants" && data.plants.points.map(([u, v, won], i) => <circle key={i} className={won ? "plant won" : "plant"} cx={u * 1000} cy={v * 1000} r="8" />)}
        {show === "spots" && [...spots].reverse().sort((a, b) => Number(a === spot) - Number(b === spot)).map((s) => (
          <Pin key={s.id} u={s.u} v={s.v} img={s.img} aim={s.aim} hot={s === spot} dim={!!spot && s !== spot} tag={s === spot ? s.zone : undefined} size={12 + 7 * Math.min(1, (s.used.pct ?? 0) / 60)}
            label={`${s.name}, ${s.zone}: ${s.used.k} of ${s.used.n} rounds`} onClick={() => pick(s.id)} />
        ))}
      </MapStage>
      <section className={`panel ${loading ? "busy" : ""}`}>
        {show === "plants" ? <>
          <h2>Where {self ? "we" : "they"} plant</h2>
          <ul className="plain">{data?.plants.sites.map((s) => <li key={s.site}><b>{s.site} site</b><span>{s.k} of {s.n} plants</span><strong>{pct(s)}</strong></li>)}</ul>
          <p className="note"><i className="swatch won" /> round won <i className="swatch" /> round lost</p>
        </> : <>
          <h2>Where {self ? "we" : "they"} use utility on {side}</h2>
          <Select label="Type of utility" value={f.cls} onChange={(cls) => set({ cls, ability: "" })} items={data?.classes ?? []} all="All utility" name={(id) => meta.classes[id]} />
          <More name={`Player, agent, ability or time${narrowed ? ` (${narrowed})` : ""}`}>
            <div className="row">
              <Select label="Player" value={f.player} onChange={(player) => set({ player })} items={options?.players ?? []} all="Anyone" />
              <Select label="Agent" value={f.agent} onChange={(agent) => set({ agent, ability: "" })} items={options?.agents ?? []} all="Any agent" name={(id) => meta.agents[id]?.name ?? id} />
              <Select label="Ability" value={f.ability} onChange={(ability) => set({ ability })} items={(data?.abilities ?? []).map((a) => ({ id: a.ability, n: a.n }))} all="Any ability" name={(id) => data?.abilities.find((a) => a.ability === id)?.name ?? id} />
              <label className="field"><span>Time in round</span><select value={f.phase} onChange={(e) => set({ phase: e.target.value })}>{TIMES.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select></label>
            </div>
          </More>
          <Status loading={loading && !data} error={error} empty={data && !spots.length ? "No repeated spots here. Try another type of utility or a longer period." : undefined} />
          {data && show === "heat" && <HeatKey max={data.heat.max} unit="rounds" />}
          <ol className="items">{spots.map((s) => (
            <Row key={s.id} open={s === spot} onToggle={() => { setShow("spots"); pick(s === spot ? undefined : s.id); }} lead={s.img && <img src={s.img} alt="" width="26" height="26" />} title={s.name} note={s.zone} rate={s.used}>
              <p>{s.used.k} of {s.used.n} rounds with {meta.agents[s.agent]?.name ?? s.agent}, mostly {s.players[0]?.name}.</p>
              <Evidence level={s.strength} />
              <More name="Show the numbers">
                <dl>
                  <div><dt>Who</dt><dd>{s.players.map((p) => `${p.name} (${p.n})`).join(", ")}</dd></div>
                  <div><dt>When</dt><dd>{s.when.filter((w) => w.n).map((w) => `${w.id === "Setup" ? "Before the round" : w.id}: ${w.n}`).join(", ")}</dd></div>
                  <div><dt>Rounds won with it</dt><dd>{pct(s.won)} ({s.won.k} of {s.won.n})</dd></div>
                  <div><dt>Rounds won without</dt><dd>{pct(s.wonWithout)} ({s.wonWithout.k} of {s.wonWithout.n})</dd></div>
                </dl>
              </More>
              <div className="actions"><button className="primary" onClick={() => send(s, route.map, route.side, `${s.name} from ${s.zone}: ${s.used.k}/${s.used.n} rounds.`)}>Add to plan board</button></div>
            </Row>
          ))}</ol>
          {!all && (data?.spots.length ?? 0) > FIRST && <button onClick={() => setAll(true)}>Show {data!.spots.length - FIRST} more spots</button>}
          <p className="note">Icons show where the player stood and faced. The match data doesn't record where thrown utility lands.</p>
        </>}
      </section>
    </div>
  );
}
