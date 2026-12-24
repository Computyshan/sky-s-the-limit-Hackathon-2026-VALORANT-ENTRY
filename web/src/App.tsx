import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { type Meta, type Team, useApi } from "./api";
import Home from "./Home";
import MapSelect from "./MapSelect";
import { travel } from "./move";
import { Exits, Ways } from "./Nav";
import Scout from "./Scout";
import Summary from "./Summary";
import TeamSelect from "./TeamSelect";
import { onMap, TeamSwitch } from "./Switch";
import { paint, TeamLogo, Toasts } from "./ui";

export type Scope = { team: string; us: string; map: string; side: string; event: string; patch: string; comp: string; since: string; until: string };
/** `maps` narrows the match summary, and `habit` is the card it was opened from.
 * Home, then team, then map, then analysis. An empty team or map means that step hasn't been answered yet, and without a team `tab` is "teams" on the team page and empty at home. */
export type Route = Scope & { tab: string; maps: string; habit: string } & Focus;
/** What the screens are narrowed to and which row is open. In the address like the rest, so it survives a change of tab and can be shared.
 * `pick` is an open ability in Utility ("agent|ability|place"), and `zone` an open position in Operator. */
type Focus = { player: string; agent: string; cls: string; phase: string; place: string; pick: string; show: string; weapon: string; time: string; zone: string };
/** `true` is a new step. "open" shows something on top of the same screen, and "close" goes back to how it was before that. */
export type Go = (change: Partial<Route>, step?: boolean | "open" | "close") => void;
const EMPTY: Route = { team: "", us: "", map: "", side: "", event: "", patch: "", comp: "", since: "", until: "", tab: "", maps: "", habit: "", player: "", agent: "", cls: "", phase: "", place: "", pick: "", show: "", weapon: "", time: "", zone: "" };

export const PERIODS = [["3", "Last 3 months"], ["6", "Last 6 months"], ["12", "Last 12 months"]];
/** Counted back from the team's latest match, because rosters change and old habits mislead. */
export function monthsBack(last: string, months: number) {
  const d = new Date(`${last}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - months);
  return d.toISOString().slice(0, 10);
}
/** How far in a page is: home, teams, maps, analysis. */
const depth = (r: Route) => (r.map ? 3 : r.team ? 2 : r.tab ? 1 : 0);
const women = (t: Team) => t.circuit.startsWith("Game Changers");

export default function App() {
  const { data: meta, error } = useApi<Meta>("meta", {});
  if (error) return <p className="status page" role="alert">{error}, then reload this page.</p>;
  return meta ? <Steps meta={meta} /> : <p className="status page">Loading teams…</p>;
}

function Steps({ meta }: { meta: Meta }) {
  const ours = useMemo(() => meta.teams.filter((t) => /cloud9/i.test(t.name)).sort((a, b) => b.maps - a.maps), [meta]);
  const read = (): Route => {
    const url = { ...EMPTY, ...Object.fromEntries(new URLSearchParams(location.hash.slice(1))) };
    // A link to a team that isn't in the data any more still gets the coach to the other teams.
    if (!meta.teams.some((t) => t.id === url.team)) return { ...EMPTY, tab: url.team || url.tab === "teams" ? "teams" : "" };
    return { ...url, map: url.map in meta.maps ? url.map : "" };
  };
  const [route, setRoute] = useState(read);
  /** The address to write once the browser is back at the entry from before something was opened. */
  const closing = useRef<string>(undefined);
  /** The team that was open last, so the team page can go back to it. */
  const left = useRef(route.team);
  if (route.team) left.current = route.team;
  useEffect(() => {
    const back = (e: PopStateEvent) => {
      if (closing.current !== undefined) history.replaceState(history.state, "", closing.current);
      closing.current = undefined;
      const next = read();
      const was = latest.current, by = depth(next) - depth(was);
      // Phones animate a swipe back themselves.
      if (!by || e.hasUAVisualTransition) setRoute(next);
      else travel(by < 0 ? "back" : "on", () => setRoute(next), by > 0 ? undefined : next.team ? { map: was.map } : { team: was.team });
    };
    addEventListener("popstate", back);
    return () => removeEventListener("popstate", back);
  }, []);
  const team = meta.teams.find((t) => t.id === route.team);
  const title = [team?.name, route.map && meta.maps[route.map].name].filter(Boolean).join(" on ");
  useEffect(() => { document.title = title ? `${title} | OppCipher` : "OppCipher"; }, [title]);
  // Compare an opponent with the Cloud9 roster that plays in the same league.
  const us = !team ? undefined : ours.find((t) => t.id === team.id) ?? ours.find((t) => women(t) === women(team)) ?? ours[0];

  // The whole app takes on the colour of the map. Before there is one: blue for us, red for an opponent.
  const hue = route.map ? meta.maps[route.map].hue ?? 240 : !team || team.id === us?.id ? 240 : 15;
  const front = !team && !route.tab;
  useLayoutEffect(() => { if (!front) paint(hue); }, [hue, front]);

  // The latest route, because a confirmation can still be pressed after the coach has moved on.
  const latest = useRef(route);
  latest.current = route;
  /** A new step gets its own entry in the browser history, so Back returns to the previous choice. */
  const go: Go = (change, step = false) => {
    const next = { ...latest.current, ...change };
    latest.current = next;
    const { us: _, ...kept } = next;
    const address = `#${new URLSearchParams(Object.entries(kept).filter(([, v]) => v))}`;
    // Closing leaves no extra entry behind. A shared link opens without one before it, so there it is only rewritten.
    if (step === "close" && history.state?.opened) { closing.current = address; history.back(); }
    else if (step && step !== "close") history.pushState(step === "open" ? { opened: true } : null, "", address);
    else history.replaceState(history.state, "", address);
    setRoute(next);
    if (step === true) scrollTo(0, 0);
  };
  /** Same screen, map, side and length of time for another team. The rest belongs to the old one. */
  const swapTeam = (t: Team) => {
    const months = PERIODS.find(([m]) => monthsBack(team!.last, +m) === route.since)?.[0] ?? "6";
    go({ ...EMPTY, team: t.id, map: route.map, tab: route.tab, side: route.side, since: route.since || route.until ? monthsBack(t.last, +months) : "" }, true);
  };
  const pickTeam = (t: Team) => go({ ...EMPTY, team: t.id, since: monthsBack(t.last, 6) }, true);

  const ways = {
    maps: () => travel("back", () => go({ ...onMap(""), tab: "" }, true), { map: route.map }),
    home: () => travel("back", () => go(EMPTY, true)),
    teams: () => travel(team ? "back" : "on", () => go({ ...EMPTY, tab: "teams" }, true), { team: team?.id }),
  };
  return <Ways value={ways}>{screen()}</Ways>;

  function screen() {
    if (front) return <div className="cover"><Home meta={meta} teams={ways.teams} ours={ours} pick={(t) => travel("on", () => pickTeam(t))} /><Credit meta={meta} /></div>;
    if (!team) return <><TeamSelect meta={meta} ours={ours} last={meta.teams.find((t) => t.id === left.current)} pick={pickTeam} /><Credit meta={meta} /></>;
    const scope = { ...route, us: us?.id ?? "" };
    if (!route.map && route.tab === "summary") return <><Summary meta={meta} team={team} us={us} route={scope} go={go} pickTeam={swapTeam} /><Credit meta={meta} /></>;
    if (!route.map) return <><MapSelect meta={meta} team={team} self={team.id === us?.id} route={scope} go={go} pickTeam={swapTeam} /><Credit meta={meta} /></>;
    return <><Scout key={team.id} meta={meta} team={team} us={us} route={scope} go={go} pickTeam={swapTeam} /><Toasts /></>;
  }
}

/** Says who is being scouted. On screen in every step after the team is picked. */
export function TeamBanner({ meta, team, self, size, pick, backdrop, children }: { meta: Meta; team: Team; self: boolean; size: number; pick: (t: Team) => void; /** Moving pictures behind the whole coloured area. */ backdrop?: ReactNode; children?: ReactNode }) {
  return <div className="teamhead">
    {backdrop}
    <div className="topbar band"><Exits /></div>
    <div className="banner band">
      <TeamLogo key={team.id} team={team} size={size} />
      <div className="who">
        <small>{self ? "Scouting ourselves" : "Scouting"}</small><h1>{team.name}</h1>
        <TeamSwitch meta={meta} team={team} pick={pick} >Change team</TeamSwitch>
      </div>
      {children}
    </div>
  </div>;
}

function Credit({ meta }: { meta: Meta }) {
  return <footer>Counted from {meta.totals.rounds.toLocaleString()} rounds on {meta.totals.maps.toLocaleString()} maps. Match data © GRID eSports GmbH and Riot Games. Map, agent and ability images © Riot Games. Logos belong to their teams. OppCipher isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games, and all associated properties are trademarks or registered trademarks of Riot Games, Inc.</footer>;
}
