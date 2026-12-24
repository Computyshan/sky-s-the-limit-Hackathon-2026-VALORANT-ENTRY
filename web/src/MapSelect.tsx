import type { CSSProperties } from "react";
import { type Go, monthsBack, PERIODS, type Route, TeamBanner } from "./App";
import { type Meta, type Report, type Team, useApi } from "./api";
import Broll from "./Broll";
import { dates } from "./Filters";
import { morph } from "./move";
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
  const poster = (m: Report["maps"][number]) => {
    const map = meta.maps[m.map];
    return (
      <li key={m.map} style={{ "--hue": map.hue ?? 240 } as CSSProperties}><button data-map={m.map} className="mapcard" onClick={(e) => morph(e.currentTarget, "scene", () => go({ map: m.map, tab: "insights", side: "defender", habit: "" }, true))}>
        <img src={map.scene ?? map.banner ?? map.img} alt="" />
        <span><b>{map.name}</b><small>Last played {day(m.last)}</small></span>
        <strong>{m.played}<small>{m.played === 1 ? "time" : "times"}</small></strong>
      </button></li>
    );
  };
  return (
    <main className={self ? "self" : undefined}>
      <TeamBanner meta={meta} team={team} self={self} size={132} pick={pickTeam} backdrop={<Broll key={team.id} team={team} />}><Five meta={meta} players={data?.players ?? []} /></TeamBanner>
      <div className="page">
        <div className="askline"><h2 className="ask">Which map?</h2><Period team={team} route={route} go={go} /></div>
        {!data && <Status loading={loading} error={error} retry={retry} />}
        {data && !played.length && <p className="status">No matches in this period. Choose a longer one above.</p>}
        <ul className={`maps ${loading ? "busy" : ""}`}>
          {played.slice(0, 1).map(poster)}
          {!!played.length && <li><button className="sumcard" onClick={() => go({ tab: "summary", maps: "" }, true)}><b>Match summary</b><small>Every map on one page, to print or keep open on match day</small><i aria-hidden="true">→</i></button></li>}
          {played.slice(1).map(poster)}
        </ul>
        {data && !!played.length && !!rest.length && <p className="note">Not played in this period: {rest.join(", ")}.</p>}
      </div>
    </main>
  );
}

/** The five players seen most in these matches, each standing as the agent they pick most. */
function Five({ meta, players }: { meta: Meta; players: Report["players"] }) {
  return (
    <div className="lineup"><ul aria-label="Players">{players.slice(0, 5).map((p) => {
      const agent = meta.agents[p.agents[0]?.id];
      return <li key={p.name}><div>{agent && <img src={agent.portrait ?? agent.img} alt="" />}</div><b>{p.name}</b><small>{agent?.name}</small></li>;
    })}</ul>{!!players.length && <p>Seen most in these matches, with their main agent</p>}</div>
  );
}
