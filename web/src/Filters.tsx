import type { ReactNode } from "react";
import type { Go, Route } from "./App";
import type { Meta, Options, Team } from "./api";
import { Period } from "./MapSelect";
import { AgentIcon, day, Popover, Segments, Select, SIDES } from "./ui";

const NONE = { player: "", agent: "", place: "", event: "", patch: "", comp: "" };

/** The one place to narrow what is counted. Whatever is on shows as a chip that turns it off again. */
export default function Filters({ meta, team, route, go, options }: { meta: Meta; team: Team; route: Route; go: Go; options?: Options }) {
  const { tab } = route;
  const people = tab === "utility" || tab === "operator", places = tab === "utility", lineups = tab !== "stats";
  const agent = (id: string) => meta.agents[id]?.name ?? id;
  const five = (id: string) => id.split(",").map(agent).join(", ");
  const on = ([
    ["player", people, route.player], ["agent", people, agent(route.agent)], ["place", places, route.place],
    ["event", true, route.event], ["patch", true, `Patch ${route.patch}`], ["comp", lineups, five(route.comp)],
  ] as [keyof typeof NONE, boolean, string][]).filter(([key, applies]) => applies && route[key]);
  const names = [...new Set(meta.maps[route.map].zones.map((z) => z.name))].sort();
  return (
    <div className="filters">
      {tab !== "stats" && <Segments label="Side" value={route.side} onChange={(side) => go({ side, habit: "", pick: "", zone: "" })} items={[["defender", `On ${SIDES.defender.toLowerCase()}`], ["attacker", `On ${SIDES.attacker.toLowerCase()}`]]} />}
      <Period team={team} route={route} go={go} />
      {on.map(([key, , text]) => <Chip key={key} off={() => go({ [key]: "" })} name={text}>{key === "agent" && <AgentIcon meta={meta} id={route.agent} size={20} />}{key === "comp" ? route.comp.split(",").map((a) => <AgentIcon key={a} meta={meta} id={a} size={20} />) : text}</Chip>)}
      {on.length > 1 && <button className="link" onClick={() => go(NONE)}>Clear all</button>}
      <Popover name="Filters" button={on.length ? "Filters" : "Add filter"} end>{() => <>
        <Period team={team} route={route} go={go} />
        {people && <>
          <Pick label="Player">{options?.players.map((p) => <button key={p.id} aria-pressed={p.id === route.player} onClick={() => go({ player: p.id === route.player ? "" : p.id })}>{p.id}</button>)}</Pick>
          <Pick label="Agent">{options?.agents.map((a) => <button key={a.id} className="icon" aria-pressed={a.id === route.agent} onClick={() => go({ agent: a.id === route.agent ? "" : a.id })}><AgentIcon meta={meta} id={a.id} size={32} /></button>)}</Pick>
        </>}
        <div className="row">
          {places && <label className="field"><span>Place</span><select value={route.place} onChange={(e) => go({ place: e.target.value, pick: "" })}><option value="">Anywhere</option>{names.map((n) => <option key={n}>{n}</option>)}</select></label>}
          <Select label="Patch" value={route.patch} onChange={(patch) => go({ patch })} items={options?.patches ?? []} all="All patches" />
        </div>
        <Select label="Event" value={route.event} onChange={(event) => go({ event })} items={options?.events ?? []} all="All events" />
        {lineups && <Select label="Composition" value={route.comp} onChange={(comp) => go({ comp })} items={options?.comps ?? []} all="Any five" name={five} />}
        <div className="row">
          <label className="field"><span>From</span><input type="date" value={route.since} onChange={(e) => go({ since: e.target.value })} /></label>
          <label className="field"><span>To</span><input type="date" value={route.until} onChange={(e) => go({ until: e.target.value })} /></label>
        </div>
      </>}</Popover>
    </div>
  );
}

function Pick({ label, children }: { label: string; children: ReactNode }) {
  return <div className="field" role="group" aria-label={label}><span>{label}</span><div className="chips">{children}</div></div>;
}
function Chip({ off, name, children }: { off: () => void; name: string; children: ReactNode }) {
  return <button className="chip" onClick={off} aria-label={`Remove filter: ${name}`} title={`Remove filter: ${name}`}>{children}<i aria-hidden="true">×</i></button>;
}
/** The dates a period covers. It counts back from the team's latest match, which can be months ago. */
export const dates = (team: Team, route: Route) => `${route.since ? `${day(route.since)} to` : "Up to"} ${day(route.until || team.last)}`;
