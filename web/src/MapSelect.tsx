import { type Go, monthsBack, PERIODS, type Route, TeamBanner } from "./App";
import { type Meta, type Report, type Team, useApi } from "./api";
import { dates } from "./Filters";
import { day, Status } from "./ui";

export function Period({ team, route, go }: { team: Team; route: Route; go: Go }) {
  const value = route.until ? "custom" : route.since ? PERIODS.find(([m]) => monthsBack(team.last, +m) === route.since)?.[0] ?? "custom" : "";
  return (
    <label className="period"><span>Matches from</span>
      <select value={value} onChange={(e) => go({ since: e.target.value ? monthsBack(team.last, +e.target.value) : "", until: "" })}>
        {PERIODS.map(([m, name]) => <option key={m} value={m}>{name}</option>)}
        <option value="">All matches</option>{value === "custom" && <option value="custom" disabled>Custom dates</option>}
      </select>
      <small>{dates(team, route)}</small>
    </label>
  );
}

export default function MapSelect({ meta, team, self, route, go, pickTeam }: { meta: Meta; team: Team; self: boolean; route: Route; go: Go; pickTeam: (t: Team) => void }) {
  const { data, error, loading, retry } = useApi<Report>("report", { team: team.id, since: route.since, until: route.until });
  const played = data?.maps ?? [];
  const rest = Object.entries(meta.maps).filter(([id]) => !played.some((m) => m.map === id)).map(([, m]) => m.name);
  return (
    <main className="page">
      <TeamBanner meta={meta} team={team} self={self} size={88} pick={pickTeam} go={go} />
      <div className="askline"><h2 className="ask">Which map?</h2><Period team={team} route={route} go={go} /></div>
      {!!played.length && <button className="sumcard" onClick={() => go({ tab: "summary", maps: "" }, true)}><span><b>Match summary</b><small>Every map on one page, to print or keep open on match day</small></span><i aria-hidden="true">→</i></button>}
      {!data && <Status loading={loading} error={error} retry={retry} />}
      {data && !played.length && <p className="status">No matches in this period. Choose a longer one above.</p>}
      <ul className={`maps ${loading ? "busy" : ""}`}>{played.map((m) => (
        <li key={m.map}><button className="mapcard" onClick={() => go({ map: m.map, tab: "insights", side: "defender", habit: "" }, true)}>
          <img src={meta.maps[m.map].banner ?? meta.maps[m.map].img} alt="" />
          <span><b>{meta.maps[m.map].name}</b><small>Last played {day(m.last)}</small></span>
          <strong>{m.played}<small>{m.played === 1 ? "time" : "times"}</small></strong>
          <i style={{ width: `${(100 * m.played) / played[0].played}%` }} />
        </button></li>
      ))}</ul>
      {data && !!played.length && !!rest.length && <p className="note">Not played in this period: {rest.join(", ")}.</p>}
    </main>
  );
}
