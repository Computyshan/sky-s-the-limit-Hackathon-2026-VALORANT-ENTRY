import { useEffect, useMemo, useState } from "react";
import { type Meta, type Team, useApi } from "./api";
import MapSelect from "./MapSelect";
import Scout from "./Scout";
import Summary from "./Summary";
import TeamSelect from "./TeamSelect";
import { TeamLogo } from "./ui";

export type Scope = { team: string; us: string; map: string; side: string; event: string; patch: string; comp: string; since: string; until: string };
/** `maps` narrows the match summary, and `habit` is the card it was opened from.
 * Team, then map, then analysis. An empty team or map means that step hasn't been answered yet. */
export type Route = Scope & { tab: string; maps: string; habit: string };
export type Go = (change: Partial<Route>, step?: boolean) => void;
const EMPTY: Route = { team: "", us: "", map: "", side: "", event: "", patch: "", comp: "", since: "", until: "", tab: "", maps: "", habit: "" };

export const PERIODS = [["3", "Last 3 months"], ["6", "Last 6 months"], ["12", "Last 12 months"]];
/** Counted back from the team's latest match, because rosters change and old habits mislead. */
export function monthsBack(last: string, months: number) {
  const d = new Date(`${last}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - months);
  return d.toISOString().slice(0, 10);
}
const women = (t: Team) => t.circuit.startsWith("Game Changers");

export default function App() {
  const { data: meta, error } = useApi<Meta>("meta", {});
  if (error) return <p className="status page" role="alert">{error}. Start the server, then reload this page.</p>;
  return meta ? <Steps meta={meta} /> : <p className="status page">Loading teams…</p>;
}

function Steps({ meta }: { meta: Meta }) {
  const ours = useMemo(() => meta.teams.filter((t) => /cloud9/i.test(t.name)).sort((a, b) => b.maps - a.maps), [meta]);
  const read = (): Route => {
    const url = { ...EMPTY, ...Object.fromEntries(new URLSearchParams(location.hash.slice(1))) };
    if (!meta.teams.some((t) => t.id === url.team)) return EMPTY;
    return { ...url, map: url.map in meta.maps ? url.map : "" };
  };
  const [route, setRoute] = useState(read);
  useEffect(() => {
    const back = () => setRoute(read());
    addEventListener("popstate", back);
    return () => removeEventListener("popstate", back);
  }, []);
  const team = meta.teams.find((t) => t.id === route.team);
  // Compare an opponent with the Cloud9 roster that plays in the same league.
  const us = !team ? undefined : ours.find((t) => t.id === team.id) ?? ours.find((t) => women(t) === women(team)) ?? ours[0];

  /** A new step gets its own entry in the browser history, so Back returns to the previous choice. */
  const go: Go = (change, step = false) => {
    const next = { ...route, ...change };
    const { us: _, ...kept } = next;
    history[step ? "pushState" : "replaceState"](null, "", `#${new URLSearchParams(Object.entries(kept).filter(([, v]) => v))}`);
    setRoute(next);
    if (step) scrollTo(0, 0);
  };
  const pickTeam = (t: Team) => go({ ...EMPTY, team: t.id, since: monthsBack(t.last, 6) }, true);

  if (!team) return <><TeamSelect meta={meta} ours={ours} pick={pickTeam} /><Credit meta={meta} /></>;
  const scope = { ...route, us: us?.id ?? "" };
  if (!route.map && route.tab === "summary") return <><Summary meta={meta} team={team} us={us} route={scope} go={go} /><Credit meta={meta} /></>;
  if (!route.map) return <><MapSelect meta={meta} team={team} self={team.id === us?.id} route={scope} go={go} /><Credit meta={meta} /></>;
  return <Scout key={team.id} meta={meta} team={team} us={us} route={scope} go={go} />;
}

/** Says who is being scouted. On screen in every step after the team is picked. */
export function TeamBanner({ team, self, size, onChange }: { team: Team; self: boolean; size: number; onChange: () => void }) {
  return (
    <div className="banner">
      <TeamLogo key={team.id} team={team} size={size} />
      <div><small>{self ? "Scouting ourselves" : "Scouting"}</small><h1>{team.name}</h1></div>
      <button onClick={onChange}>Change team</button>
    </div>
  );
}

function Credit({ meta }: { meta: Meta }) {
  return <footer>Counted from {meta.totals.rounds.toLocaleString()} rounds on {meta.totals.maps.toLocaleString()} maps. Match data © GRID eSports GmbH and Riot Games. Map, agent and ability images © Riot Games. Logos belong to their teams. Not endorsed by Riot Games.</footer>;
}
