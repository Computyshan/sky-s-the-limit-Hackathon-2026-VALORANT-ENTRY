import { type KeyboardEvent, type ReactNode, useState } from "react";
import type { Go, Route } from "./App";
import { type Meta, type Report, type Team, useApi } from "./api";
import { league, plain, region, LEAGUES } from "./TeamSelect";
import { day, Popover, Status, TeamLogo } from "./ui";

const FOUND = 8;

/** Arrow keys move through the list under a search box, and Enter in the box takes the first result. */
function keys(e: KeyboardEvent<HTMLElement>) {
  if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
  const all = [...e.currentTarget.querySelectorAll<HTMLElement>("input, .options button")];
  const next = all[all.indexOf(document.activeElement as HTMLElement) + (e.key === "ArrowDown" ? 1 : -1)];
  if (next) { e.preventDefault(); next.focus(); }
}

/** Another team, on the screen the coach is already looking at. */
export function TeamSwitch({ meta, team, pick, home, children }: { meta: Meta; team: Team; pick: (t: Team) => void; home: () => void; children: ReactNode }) {
  return <Popover name="Change team" button={children}>{(close) => <Teams meta={meta} team={team} pick={(t) => { close(); pick(t); }} home={home} />}</Popover>;
}
function Teams({ meta, team, pick, home }: { meta: Meta; team: Team; pick: (t: Team) => void; home: () => void }) {
  const [text, setText] = useState("");
  const q = plain(text.trim());
  const rest = meta.teams.filter((t) => t !== team);
  const shown = q ? rest.filter((t) => plain(t.name).includes(q)).sort((a, b) => Number(!plain(a.name).startsWith(q)) - Number(!plain(b.name).startsWith(q)) || b.maps - a.maps).slice(0, FOUND)
    : rest.filter((t) => t.circuit === team.circuit).sort((a, b) => b.maps - a.maps);
  return (
    <div onKeyDown={keys}>
      <input type="search" autoFocus={!matchMedia("(pointer: coarse)").matches} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && shown[0] && q) pick(shown[0]); }} placeholder="Search all teams" aria-label="Search all teams" />
      {!q && <small>Also in {LEAGUES.find(([id]) => id === league(team))![1]} {region(team)}</small>}
      <ul className="options">{shown.map((t) => (
        <li key={t.id}><button onClick={() => pick(t)}><TeamLogo team={t} size={32} /><span><b>{t.name}</b>{q && <small>{LEAGUES.find(([id]) => id === league(t))![1]} {region(t)}</small>}</span></button></li>
      ))}</ul>
      {!shown.length && <p className="note">No team matches “{text}”.</p>}
      <button className="link" onClick={home}>See all teams</button>
    </div>
  );
}

/** Another map, with how often they played it. */
export function MapSwitch({ meta, route, go, children }: { meta: Meta; route: Route; go: Go; children: ReactNode }) {
  return <Popover name="Change map" button={children}>{(close) => <Maps meta={meta} route={route} go={go} close={close} />}</Popover>;
}
function Maps({ meta, route, go, close }: { meta: Meta; route: Route; go: Go; close: () => void }) {
  return (
    <div onKeyDown={keys}>
      <MapList meta={meta} route={route} pick={(map) => { close(); go(onMap(map), true); }}>
        <button className="link" onClick={() => go({ ...onMap(""), tab: "" }, true)}>All maps and match summary</button>
      </MapList>
    </div>
  );
}
/** What a new map keeps and what it can't: places and lineups belong to the old one. */
export const onMap = (map: string): Partial<Route> => ({ map, comp: "", place: "", pick: "", habit: "", zone: "" });

/** `children` go under the list, and wait for it: a link that is already there would move away as the maps come in. */
export function MapList({ meta, route, pick, children }: { meta: Meta; route: Route; pick: (map: string) => void; children?: ReactNode }) {
  const { team, event, patch, since, until } = route;
  const { data, error, loading, retry } = useApi<Report>("report", { team, event, patch, since, until });
  return <>
    <Status loading={loading && !data} error={error} retry={retry} empty={data && !data.maps.length ? "No matches in this period." : undefined} />
    <ul className="options">{data?.maps.map((m) => (
      <li key={m.map}><button aria-current={m.map === route.map || undefined} autoFocus={m.map === route.map} onClick={() => pick(m.map)}>
        <img src={meta.maps[m.map].banner ?? meta.maps[m.map].img} alt="" /><span><b>{meta.maps[m.map].name}</b><small>Last played {day(m.last)}</small></span><strong>{m.played}<small>{m.played === 1 ? "time" : "times"}</small></strong>
      </button></li>
    ))}</ul>
    {(data || error) && children}
  </>;
}
